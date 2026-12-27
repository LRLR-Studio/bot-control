import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createChanges } from './changes.mjs'
import { createDbFiles } from './db-files.mjs'
import { createFileReader, defaultOpen, watchFiles, FILES, WATCH_MS, WATCH_IDLE_MS } from './live.mjs'

const RUNNING_INDEX = `CREATE INDEX journal_items_unsettled ON journal_items(session_id, epoch, ordinal, item_id) WHERE hidden=0 AND (lifecycle_state IN ('running','pending') OR live_work=1)`

// Four real WAL files with a writer each, and a clock the test turns by hand.
async function files() {
  const dir = mkdtempSync(join(tmpdir(), 'bc-watch-')), writers = new Map<string, DatabaseSync>()
  for (const f of FILES) {
    const db = new DatabaseSync(join(dir, f))
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (0)')
    writers.set(f, db)
  }
  const timers: { fn: () => void, ms: number }[] = []
  const seen: string[][] = [], lost: string[] = []
  let looking = true
  const watch = watchFiles({ dir, open: await defaultOpen(), looking: () => looking, onChange: (s: Set<string>) => seen.push([...s]), onLost: (w: string) => lost.push(w),
    setTimer: ((fn: any, ms: number) => { const t = { fn, ms }; timers.push(t); return t }) as any, clearTimer: ((t: any) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1) }) as any })
  return {
    dir, writers, seen, lost, timers, watch, look: (v: boolean) => { looking = v },
    turn() { const t = timers.shift()!; t.fn(); return t.ms },
    done() { watch.close(); for (const w of writers.values()) w.close(); rmSync(dir, { recursive: true, force: true }) }
  }
}

test('watch: every commit is seen at the next look, however small, and a quiet file is not', async () => {
  const f = await files()
  try {
    f.turn(); assert.deepEqual(f.seen, [])
    for (let i = 0; i < 200; i++) {
      const name = FILES[i % FILES.length]
      f.writers.get(name)!.exec('UPDATE t SET n = n + 1')
      f.turn()
      assert.deepEqual(f.seen.at(-1), [name], 'commit ' + i)
    }
    assert.equal(f.seen.length, 200)
    // Several commits between two looks are one change; a checkpoint alone changes nothing that matters and loses nothing.
    f.writers.get(FILES[0])!.exec('UPDATE t SET n = 1'); f.writers.get(FILES[0])!.exec('UPDATE t SET n = 2'); f.writers.get(FILES[2])!.exec('UPDATE t SET n = 2')
    f.turn(); assert.deepEqual(f.seen.at(-1), [FILES[0], FILES[2]])
    f.writers.get(FILES[0])!.exec('PRAGMA wal_checkpoint(TRUNCATE)'); f.turn()
    f.writers.get(FILES[0])!.exec('UPDATE t SET n = 3'); f.turn()
    assert.ok(f.seen.at(-1)!.includes(FILES[0]))
  } finally { f.done() }
})

test('watch: slow while nobody looks, and at once when someone does', async () => {
  const f = await files()
  try {
    assert.equal(f.turn(), WATCH_MS)
    f.look(false); f.turn()
    assert.equal(f.timers[0].ms, WATCH_IDLE_MS)
    f.writers.get(FILES[0])!.exec('UPDATE t SET n = 1')
    f.look(true); f.watch.wake()
    assert.deepEqual(f.seen, [[FILES[0]]])
    assert.deepEqual(f.timers.map(t => t.ms), [WATCH_MS], 'one timer, the quick one')
    f.watch.close(); assert.equal(f.timers.length, 0); f.watch.wake(); assert.equal(f.timers.length, 0)
  } finally { f.done() }
})

test('watch: a replaced or missing file ends the watch and says so', async () => {
  const f = await files()
  try {
    f.look(false)
    renameSync(join(f.dir, FILES[1]), join(f.dir, 'old'))
    const other = new DatabaseSync(join(f.dir, FILES[1])); other.exec('CREATE TABLE t (n INTEGER)'); other.close()
    f.turn()
    assert.deepEqual(f.lost, [`${FILES[1]} was replaced`]); assert.equal(f.timers.length, 0)
  } finally { f.done() }
  const g = await files()
  try {
    g.look(false); rmSync(join(g.dir, FILES[3]))
    g.turn(); assert.deepEqual(g.lost, [`${FILES[3]} is gone`])
  } finally { g.done() }
  const open = await defaultOpen()
  assert.throws(() => watchFiles({ dir: join(tmpdir(), 'nowhere-at-all'), open, onChange() {} }))
})

test('running chats: the same with Orca\'s index of unsettled rows and without it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-run-'))
  try {
    const mk = (f: string, sql: string) => { const d = new DatabaseSync(join(dir, f)); d.exec(sql); d.close() }
    mk('orchestration.db', "CREATE TABLE messages (sequence INTEGER, id, run_id, type, subject, body, from_handle, to_handle, thread_id, payload, created_at); CREATE TABLE worker_dispatches (dispatch_id, state, updated_at); CREATE TABLE worker_presence (dispatch_id, presence, updated_at)")
    mk('bot-work.sqlite', 'CREATE TABLE bot_work (bot_id, source, external_id, dispatch_id, closed_at)')
    const states = ['running', 'pending', 'done', null], rows: string[] = []
    let n = 0
    for (const s of states) for (const hidden of [0, 1]) for (const marker of [0, 1]) for (const live of [0, 1]) rows.push(`('s${n++}', ${marker}, ${s ? `'${s}'` : 'NULL'}, ${hidden}, ${live}, 1, ${n}, 'i${n}')`)
    mk('agent-session-domain.db', `CREATE TABLE journal_items (session_id, turn_marker, lifecycle_state, hidden, live_work, epoch, ordinal, item_id); INSERT INTO journal_items VALUES ${rows.join(',')}`)
    const read = async () => { const r = createFileReader({ dir, open: await defaultOpen() }); try { return r.read(new Set(['agent-session-domain.db'])).busy } finally { r.close() } }
    // read() starts from the newest rows, which asks the items file too.
    mk('bot-items.sqlite', 'CREATE TABLE items (uid, number, owner_bot_id, chat_id, title, status, question_event, wait_event, last_event_id, snoozed_until, updated_at, created_at, closed_at)')
    const plain = await read()
    assert.equal(plain!.sessions.length, 2)
    mk('agent-session-domain.db', RUNNING_INDEX)
    assert.deepEqual(await read(), plain)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('files: one place says that a file is another one, and the marks are taken from the new file from then on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-files-')), open = await defaultOpen()
  const put = (f: string, n: number) => { const db = new DatabaseSync(join(dir, f + '.new')); db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE messages (sequence INTEGER); INSERT INTO messages VALUES (${n})`); db.close(); renameSync(join(dir, f + '.new'), join(dir, f)) }
  for (const f of FILES) put(f, 1)
  const disk = createDbFiles({ dir }), marks = createChanges({ dir, open, files: disk })
  try {
    assert.equal(marks.mail(), 1); const was = marks.turn()
    for (const [i, f] of FILES.entries()) {
      put(f, i + 2); assert.equal(marks.turn(), was + i + 1, f); assert.equal(disk.why, f + ' was replaced')
      assert.equal(marks.mail(), 2, 'read from the new file')
    }
    const gone = marks.turn(); renameSync(join(dir, FILES[0]), join(dir, 'away')); assert.equal(marks.mail(), null); assert.equal(marks.turn(), gone + 1); assert.equal(disk.why, FILES[0] + ' is gone')
    renameSync(join(dir, 'away'), join(dir, FILES[0])); assert.equal(marks.mail(), 2); assert.equal(marks.turn(), gone + 2, 'also when the same one comes back')
  } finally { marks.close(); rmSync(dir, { recursive: true, force: true }) }
})
