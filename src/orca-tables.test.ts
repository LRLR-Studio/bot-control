// The tables and columns of Orca that changes.mjs reads: a list that is whole, a check when the live source starts, and a word about it.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createChanges, NEEDS } from './changes.mjs'
import { createLive } from './worker.mjs'
import { hasChrome } from './chrome-helper.ts'
import { team, withPanel } from './panel-helper.ts'

const FILES = Object.entries(NEEDS) as [string, Record<string, string[]>][]
// Orca's files with exactly what NEEDS names, and nothing else.
function orca() {
  const dir = mkdtempSync(join(tmpdir(), 'bc-tables-')), dbs: Record<string, DatabaseSync> = {}
  for (const [file, tables] of FILES) {
    dbs[file] = new DatabaseSync(join(dir, file))
    for (const [t, cols] of Object.entries(tables)) dbs[file].exec(`CREATE TABLE ${t}(${(cols.length ? cols : ['any_name']).join(', ')})`)
  }
  const changes = createChanges({ dir, open: (p: string) => new DatabaseSync(p, { readOnly: true }) })
  return { dbs, changes, done() { changes.close(); for (const d of Object.values(dbs)) d.close(); rmSync(dir, { recursive: true, force: true }) } }
}
// Everything asked of the files, by name; null is "could not tell".
const asks = (c: any) => { c.prompts(); return { tellsClosed: c.tellsClosed() || null, prompts: c.prompts(), work: c.work(), workerMarks: c.workerMarks(), linkMarks: c.linkMarks(), chatNames: c.chatNames(), newestChat: c.newestChat(), mail: c.mail(), peer: c.peer(), mailSince: c.mailSince(0), chats: c.chats() } }
const silent = (c: any) => Object.entries(asks(c)).filter(([, v]) => v === null).map(([k]) => k)

test('the list is all that is read: with only those tables and columns every question has an answer', () => {
  const o = orca()
  try { assert.deepEqual(o.changes.missing(), []); assert.deepEqual(silent(o.changes), []) } finally { o.done() }
})

test('a column Orca renamed is named, whichever it is', () => {
  for (const [file, tables] of FILES) for (const [table, cols] of Object.entries(tables)) for (const col of cols) {
    const o = orca()
    try { o.dbs[file].exec(`ALTER TABLE ${table} RENAME COLUMN ${col} TO other_name`); assert.deepEqual(o.changes.missing(), [`${file}:${table}.${col}`]) } finally { o.done() }
  }
  const o = orca()
  try { o.dbs['orchestration.db'].exec('DROP TABLE peer_questions_out'); assert.deepEqual(o.changes.missing(), ['orchestration.db:peer_questions_out']) } finally { o.done() }
})

test('a renamed column keeps Live, says why it reads more, once in the log, and stops saying so when it is back', async () => {
  const o = orca(), log: string[] = [], posts: any[] = []
  const live = createLive({ service: () => ({ resolve: () => ({}), apply: () => null }) as any, post: (p: any) => posts.push(p), log: (m: string) => log.push(m), deps: { open: async () => () => null, reader: async () => ({ check: () => [], start() {}, read: () => ({}), close() {} }), watch: () => ({ close() {} }), missing: () => o.changes.missing() } as any })
  try {
    o.dbs['bot-items.sqlite'].exec('ALTER TABLE items RENAME COLUMN version TO edition')
    assert.equal(o.changes.work(), null, 'every read is a full one')
    for (let i = 0; i < 3; i++) await live.ensure()
    const says = 'some quick reads off: Orca files not as expected (bot-items.sqlite:items.version)'
    assert.deepEqual([live.mode, live.info().reason, posts.at(-1).reason], ['files', says, says])
    assert.equal(log.filter(l => l.includes('items.version')).length, 1)
    o.dbs['bot-items.sqlite'].exec('ALTER TABLE items RENAME COLUMN edition TO version')
    await live.ensure(); assert.equal(live.info().reason, ''); assert.equal(posts.at(-1).reason, ''); assert.ok(o.changes.work())
  } finally { live.stop(); o.done() }
})

test('the header still says Live, and its tooltip why it is slower', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-tables-', (e: string[]) => assert.deepEqual(e, []), async p => {
  await p.boot(team(Date.now()))
  await p.evalJs(`__live({ mode: 'files', label: 'Live (this Orca’s files)', reason: 'some quick reads off: because' }); 0`)
  const seen = await p.evalJs(`[document.querySelector('#live .lv').textContent, document.querySelector('#live').title]`)
  assert.equal(seen[0], 'Live'); assert.ok(seen[1].includes('Live (this Orca’s files) · some quick reads off: because'), seen[1])
}))
