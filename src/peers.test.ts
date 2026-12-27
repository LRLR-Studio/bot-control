// 0.16.0: another Orca's bots are read beside the main read: a computer that is slow or asleep holds nothing up, and what
// is not known now is not shown as now.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createChanges } from './changes.mjs'
import { createPeers } from './peers.mjs'
import { createService } from './worker.mjs'

const T0 = Date.parse('2026-12-24T03:00:00Z'), SEC = 1000, DESK = 'id-desk', BOOK = 'id-book'
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
function world() {
  const w: any = { others: true, watched: true, reads: 0, now: T0, up: true, hold: null, calls: [], heard: 0, name: 'HARBOR-LAPTOP', working: true, chats: [{ id: 'chat-home', home: true }], mail: [] }
  const run = async (args: string[]) => {
    const line = args.join(' ')
    if (line === 'bot list') w.reads++
    if (line === 'bot list') return { bots: [{ id: DESK, name: 'HARBOR-LEAD' }], clients: [{ name: 'Laptop', bots: [{ id: BOOK, name: w.name }] }] }
    if (line.startsWith('bot item list')) return { items: [], page: {} }
    if (line.startsWith('bot chats')) return { chats: [{ id: 'home', home: true }] }
    if (line.startsWith('worktree ps')) return { worktrees: [] }
    if (line.startsWith('orchestration inbox')) return { messages: [] }
    if (line.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    throw Error('unexpected ' + line)
  }
  const runInEnv = async (args: string[], _signal: any, env: string) => {
    const line = args.join(' '); w.calls.push((env ? env + ': ' : '') + line)
    if (line === 'environment list') return { environments: [{ name: 'laptop' }] }
    if (w.hold) await w.hold
    if (!w.up) throw Error('asleep')
    if (line === 'bot list') return { bots: [{ id: BOOK, name: w.name }] }
    if (line.startsWith('worktree ps')) return { worktrees: [{ bot: w.name, agents: [{ paneKey: 'pane-1', state: w.working ? 'working' : 'idle', title: 'T', orcaSessionId: 'chat-home' }] }] }
    if (line.startsWith('bot chats')) return { chats: w.chats }
    if (line.startsWith('orchestration inbox')) return { messages: w.mail }
    throw Error('unexpected ' + line)
  }
  w.service = createService(run, () => w.now, undefined, { runInEnv, heard: () => { w.heard++ }, watched: () => w.watched, others: () => w.others } as any)
  w.read = async (sec = 20) => { w.now += sec * SEC; w.calls.length = 0; return w.service.snapshot() }
  return w
}
const away = (s: any) => !!s.remoteBots?.[BOOK], works = (s: any) => s.panes.find((p: any) => p[0] === BOOK)?.[2]

test('a read does not wait for the other Mac, and what it says later brings a new snapshot', async () => {
  const w = world(); let s = await w.read()
  assert.equal(away(s), false); assert.equal(works(s), true, 'the first read shows the bot'); assert.equal(w.heard, 0)
  let let_go: any; w.hold = new Promise(r => { let_go = r }); w.working = false
  const t = performance.now(); s = await w.read()
  assert.ok(performance.now() - t < 1000, 'no waiting'); assert.equal(works(s), true, 'the answer of 20 s ago')
  let_go(); await wait(60)
  assert.equal(w.heard, 1, 'the panel is told'); assert.equal(works(await w.service.snapshot()), false)
  w.hold = null; await w.read(); await wait(30); assert.equal(w.heard, 1, 'the same answer brings nothing')
  w.service.close()
})

test('a Mac that falls asleep shows as away, not as working; awake again, it is back at the next round', async () => {
  const w = world(); assert.equal(away(await w.read()), false)
  w.up = false; await w.read(); await wait(60)
  let s = await w.service.snapshot()
  assert.equal(w.heard, 1); assert.equal(away(s), true); assert.equal(works(s), undefined); assert.equal(s.home[BOOK], undefined)
  await w.read(); await wait(30); assert.ok(w.calls.length <= 2, 'one try a read: ' + w.calls)
  w.up = true; await w.read(); await wait(60); s = await w.service.snapshot()
  assert.equal(away(s), false); assert.equal(works(s), true)
  w.service.close()
})

test('nobody looks: news from the other Mac starts no read, so reading and asking end by themselves', async () => {
  for (const watched of [true, false]) {
    const w = world(); await w.read(); w.watched = watched
    // A round takes longer than the time between two, and the bot there is another each time.
    let go: any; w.hold = new Promise(r => { go = r }); await w.read(); w.working = false; w.now += 12 * SEC; const was = w.reads; go(); w.hold = null; await wait(60)
    assert.equal(w.reads > was, watched); assert.equal(w.heard > 0, watched)
    w.watched = true; w.now += 20 * SEC; await w.service.snapshot(); await wait(30); assert.equal(works(await w.read()), false, 'the next one who looks gets it')
  }
})

test('paired computers turned off or on in the settings: the next read is a real one, however fresh the last is', async () => {
  const w = world(); w.others = false; let s = await w.read(); assert.equal(s.remoteBots[BOOK].unasked, true); assert.deepEqual(w.calls, [])
  await w.read(3); const was = w.reads; await w.read(3); assert.equal(w.reads, was, 'without a change the last one is given')
  w.others = true; s = await w.read(3); assert.equal(w.reads, was + 1); assert.ok(w.calls.includes('laptop: bot list'), w.calls.join()); assert.deepEqual([away(s), works(s)], [false, true])
  w.others = false; s = await w.read(3); assert.equal(s.remoteBots[BOOK].unasked, true); assert.deepEqual(w.calls, [])
  w.service.close()
})

test('the clock is put back an hour: the other Mac is asked at once, and its old answer is not shown as now', async () => {
  const w = world(); assert.equal(works(await w.read()), true); w.now -= 3600 * SEC; w.working = false; assert.notEqual(works(await w.read()), true); assert.ok(w.calls.length > 1); await wait(30); assert.equal(works(await w.read()), false)
})

test('after a pause the old answer is not shown as now, and a Mac that never answers holds the first read up 3 s at most', async () => {
  const w = world(); await w.read()
  w.hold = new Promise(() => {}); const t = performance.now(), s = await w.read(3600)
  assert.ok(performance.now() - t < 4000); assert.equal(away(s), true); assert.equal(works(s), undefined)
  w.service.close()
})

test('three commands a round; a rename, a new agent, a new chat and new mail there are seen at the next round', async () => {
  const w = world(); await w.read(); await w.read(); await wait(30)
  assert.deepEqual(w.calls.map((c: string) => c.split(' ').slice(1, 3).join(' ')), ['worktree ps', 'bot chats', 'orchestration inbox'])
  w.chats = [...w.chats, { id: 'chat-two', title: 'Two' }]; await w.read(); await wait(60)
  assert.equal((await w.service.snapshot()).chats[BOOK].length, 2)
  w.name = 'HARBOR-BOOK'; await w.read(); await wait(60)
  assert.equal((await w.service.snapshot()).meta[BOOK].name, 'HARBOR-BOOK'); assert.equal(works(await w.service.snapshot()), true)
  w.mail = [{ id: 'm1', type: 'question', subject: 'From the Laptop', created_at: new Date(w.now).toISOString(), to_handle: 'orca_session_id:home', payload: JSON.stringify({ botRequest: { from: 'HARBOR-BOOK' } }) }]
  await w.read(); await wait(60)
  assert.ok((await w.service.snapshot()).flows.some((f: any) => f.id === 'm1'))
  w.service.close()
})

test('two Macs, one slow: what the quick one said is told when the round ends, also when mail was read there in between', async () => {
  let now = 1e12, told = 0, hold: any = null; const state: any = { a: 'working', b: 'idle' }
  const run = async (args: string[], _: any, k: string) => { const l = args.join(' ')
    if (k === 'b' && hold) await hold
    return l === 'bot list' ? { bots: [{ id: 'i' + k, name: 'BOT-' + k }] } : l.startsWith('worktree') ? { worktrees: [{ bot: 'BOT-' + k, agents: [{ paneKey: k, state: state[k] }] }] } : l.startsWith('bot chats') ? { chats: [] } : { messages: [] } }
  const p = createPeers({ run, environments: async () => ['a', 'b'], ok: { bot: () => true, chat: () => true, arg: (b: any) => b.id }, isSelf: () => false, windowMs: 1e9, at: () => 0, clock: () => now, changed: () => told++ } as any)
  const specs = ['a', 'b'].map(k => ({ id: 'i' + k, realId: 'i' + k, name: 'BOT-' + k }))
  await p.look(specs); p.give(); told = 0
  let go: any; hold = new Promise(r => go = r); state.a = 'idle'; now += 24000; p.look(specs); await wait(20)
  p.learn('a', [{ id: 'm1' }]); hold = null; go(); await wait(20); assert.equal(told, 1)
  p.give(); p.learn('a', [{ id: 'm2' }]); now += 24000; p.look(specs); await wait(20); assert.equal(told, 1, 'mail the panel has is not told again')
})

test('an Orca without one message still has a mark for the mail of another Mac, so that Mac is not asked at every change', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-peer-')), db = new DatabaseSync(join(dir, 'orchestration.db'))
  db.exec('CREATE TABLE messages(sequence INT); CREATE TABLE peer_mail_messages(id); CREATE TABLE peer_questions_out(id)')
  const c = createChanges({ dir, open: (p: string) => new DatabaseSync(p, { readOnly: true }) }), was = c.peer()
  assert.equal(typeof was, 'string'); assert.equal(c.peer(), was)
  db.exec('INSERT INTO messages VALUES(1)'); assert.notEqual(c.peer(), was); db.close()
  rmSync(dir, { recursive: true, force: true })
})
