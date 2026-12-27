// 0.16.0: the person's own prompts, cheaply: a new worker reads again only the lines it knows and what was appended, and a
// change of a chat looks for prompts only when Orca's journal got one and somebody looks at the panel.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createChanges } from './changes.mjs'
import * as saver from './saver.mjs'
import { createPromptGate, createPrompts } from './prompts.mjs'

const T0 = Date.parse('2026-12-24T03:00:00Z'), MIN = 60000
const row = (n: number, text: string, at = T0) => JSON.stringify({ type: 'user', uuid: 'u' + n, sessionId: 's1', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } }) + '\n'
const noise = (n: number) => JSON.stringify({ type: 'assistant', message: { content: 'é'.repeat(n) } }) + '\n'
function files() {
  const dir = mkdtempSync(join(tmpdir(), 'bc-places-')), home = join(dir, '-x-orca-bots-helper'); mkdirSync(home)
  const make = () => createPrompts({ roots: { claude: [dir], orca: dir } as any })
  const texts = (p: any, more: any = {}) => { const r = p.read({ now: T0 + MIN, ...more }); return r.prompts.map((x: any) => x.text).sort() }
  return { dir, home, make, texts, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('a new worker knows the prompts without a text being kept, and reads only what was appended', () => {
  const f = files(), a = join(f.home, 's1.jsonl')
  try {
    writeFileSync(a, noise(50) + row(1, 'First é prompt') + noise(9) + row(2, 'Second'))
    const p = f.make(); assert.deepEqual(f.texts(p), ['First é prompt', 'Second'])
    const kept = JSON.parse(JSON.stringify(p.state()))
    assert.ok(!/First|Second/.test(JSON.stringify(kept)), 'places only')
    appendFileSync(a, noise(5) + row(3, 'Third'))
    const q = f.make(); q.restore(kept)
    assert.deepEqual(f.texts(q), ['First é prompt', 'Second', 'Third'])
    // The kept lines are read, not the rest: damage between them is not even seen.
    const same = f.make(); same.restore(q.state()); assert.deepEqual(f.texts(same), ['First é prompt', 'Second', 'Third'])
  } finally { f.done() }
})

test('kept places that no longer fit are not believed: another file, a shorter one, changed lines, another version, rubbish', () => {
  const f = files(), a = join(f.home, 's1.jsonl')
  try {
    writeFileSync(a, row(1, 'One') + row(2, 'Two'))
    const p = f.make(); f.texts(p); const kept: any = JSON.parse(JSON.stringify(p.state())), path = Object.keys(kept.files)[0]
    const from = (v: any) => { const q = f.make(); q.restore(v); return f.texts(q) }
    const edit = (x: any) => ({ v: 1, files: { [path]: { ...kept.files[path], ...x } } })
    for (const v of [null, 5, { v: 99, files: kept.files }, edit({ ino: 1 }), edit({ off: 1e9 }), edit({ off: 7 }), edit({ lines: [[3, 20]] }), edit({ lines: [[-5, 1e12]] }), edit({ lines: 'x' })]) assert.deepEqual(from(v), ['One', 'Two'], JSON.stringify(v))
    writeFileSync(a + '.new', row(3, 'Three')); renameSync(a + '.new', a)
    assert.deepEqual(from(kept), ['Three'], 'the file was replaced')
    assert.deepEqual(f.texts(p), ['Three'], 'also for a running worker')
  } finally { f.done() }
})

test('a file untouched for a day is not read, and when it grows only the new part is', () => {
  const f = files(), a = join(f.home, 's1.jsonl')
  try {
    writeFileSync(a, row(1, 'Old', T0 - 2 * 24 * 60 * MIN)); utimesSync(a, new Date(T0 - 2 * 24 * 60 * MIN), new Date(T0 - 2 * 24 * 60 * MIN))
    const p = f.make(); assert.deepEqual(f.texts(p), []); assert.equal(p.read({ now: T0 + MIN }).available, true)
    appendFileSync(a, row(2, 'New')); assert.deepEqual(f.texts(p), ['New'])
  } finally { f.done() }
})

test('places are kept only of files somebody wrote to within the day, so that thousands of old ones fit; a store that fails is said once', async () => {
  const f = files(), old = new Date(T0 - 2 * 24 * 60 * MIN), name = (n: number) => join(f.home, `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111.jsonl`)
  try {
    for (let n = 0; n < 1500; n++) { writeFileSync(name(n), row(n, 'Old ' + n, +old)); utimesSync(name(n), old, old) }
    const now = join(f.home, 'now.jsonl'); writeFileSync(now, row(1, 'New')); utimesSync(now, new Date(T0), new Date(T0))
    const p = f.make(); assert.deepEqual(f.texts(p), ['New']); const kept = p.state()
    assert.deepEqual(Object.keys(kept.files).map(k => k.split('/').at(-1)), ['now.jsonl']); assert.ok(JSON.stringify(kept).length < 1000)
    // A new worker with it: the same, and an old file that grows shows only what is new.
    const q = f.make(); q.restore(kept); assert.deepEqual(f.texts(q), ['New']); appendFileSync(name(3), row(9999, 'Again')); utimesSync(name(3), new Date(T0), new Date(T0)); assert.deepEqual(f.texts(q), ['Again', 'New'])
    // The day goes by for one that was kept: it goes.
    p.read({ now: T0 + 25 * 60 * MIN }); assert.deepEqual(Object.keys(p.state().files), [])
  } finally { f.done() }
  const log: string[] = [], warn = (saver as any).warnOnce('Not stored', (m: string) => log.push(m)); for (const e of [Error('full'), Error('full'), null, Error('full')]) warn(e); assert.deepEqual(log, ['Not stored: full', 'Not stored: full'])
})

test('a long first read goes in slices, the newest file first, and ends with the same prompts', () => {
  const f = files()
  try {
    for (const [n, name] of ['old', 'mid', 'new'].entries()) { const p = join(f.home, name + '.jsonl'); writeFileSync(p, row(n, name) + noise(3 << 20) + row(n + 10, name + ' end')); utimesSync(p, new Date(T0 + n), new Date(T0 + n)) }
    const p = f.make(); let n = 0, r: any, first: any
    do { r = p.read({ now: T0 + MIN, budgetMs: 0 }); first ??= r; n++ } while (r.more && n < 50)
    assert.ok(n > 2 && n < 50, n + ' slices'); assert.deepEqual(first.prompts.map((x: any) => x.text), ['new'])
    assert.deepEqual(r.prompts.map((x: any) => x.text).sort(), f.texts(f.make()))
  } finally { f.done() }
})

test('the gate: a new prompt in the journal looks at once and again for a while; other changes do not; hidden, nothing is read', () => {
  let now = T0, mark: any = 0, shown = true, reads = 0
  const read = createPromptGate({ read: () => ({ prompts: [], available: true, n: ++reads }), mark: () => mark, shown: () => shown, clock: () => now } as any) as any
  const chats = new Map([['a', {}]]), at = (sec: number) => { now = T0 + sec * 1000; return read({ chats }).n }
  assert.equal(at(0), 1); assert.equal(at(1), 1); assert.equal(at(10), 1, 'chats change, no prompt')
  mark = 1; assert.equal(at(11), 2, 'at once'); assert.equal(at(12), 2); assert.equal(at(12.6), 3, 'Claude\'s file may get the line later'); assert.equal(at(14.2), 4)
  assert.equal(at(26.5), 5); assert.equal(at(29), 5, 'and then rests'); assert.equal(at(47), 6, 'a look by itself after 20 s')
  chats.set('b', {}); assert.equal(at(48), 7, 'a new chat')
  shown = false; mark = 2; assert.equal(at(100), 7); assert.equal(at(4000), 7); shown = true; assert.equal(at(4001), 8)
  mark = null; assert.equal(at(4002), 9); assert.equal(at(4003), 10, 'not known: every time, as before')
})

test('the journal\'s number grows with prompts only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-mark-')), db = new DatabaseSync(join(dir, 'agent-session-domain.db'))
  try {
    db.exec('CREATE TABLE journal_items(session_id TEXT, prompt INT)'); const add = (p: number) => db.prepare('INSERT INTO journal_items VALUES(?, ?)').run('s', p)
    add(1); const c = createChanges({ dir, open: (p: string) => new DatabaseSync(p, { readOnly: true }) }), n = c.prompts() as number
    add(0); assert.equal(c.prompts(), n); add(1); add(0); assert.equal(c.prompts(), n + 1); assert.equal(c.prompts(), n + 1)
    c.close(); add(1); assert.equal(c.prompts(), n + 2, 'also after the file was opened again')
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
})
