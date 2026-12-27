// 0.16.0: reading only what changed gives the same snapshot as reading everything, after every kind of change.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createReads } from './reads.mjs'
import { createChanges } from './changes.mjs'
import { createService } from './worker.mjs'

const T0 = Date.parse('2026-12-24T03:00:00Z'), H = 3600000, SEC = 1000
const sql = (ms: number | null) => ms ? new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '') : null
const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

// A small Orca: its state answers the CLI and fills the three files. sync() after every change.
function fakeOrca() {
  const dir = mkdtempSync(join(tmpdir(), 'bc-reads-')), dbs: any = {}
  const db = (f: string, ddl: string) => { const d = dbs[f] = new DatabaseSync(join(dir, f)); d.exec(ddl); return d }
  db('bot-items.sqlite', `CREATE TABLE items(uid TEXT, owner_bot_id TEXT, last_event_id INT, version INT, updated_at INT, last_activity_at INT, snoozed_until INT);
    CREATE TABLE item_links(item_uid TEXT, kind TEXT, ref TEXT)`)
  db('orchestration.db', `CREATE TABLE dispatch_contexts(id TEXT, status TEXT, dispatched_at TEXT, created_at TEXT, completed_at TEXT, follow_up_of_dispatch_id TEXT);
    CREATE TABLE worker_dispatches(dispatch_id TEXT, state TEXT, updated_at TEXT, agent_terminal_handle TEXT); CREATE TABLE messages(sequence INT); CREATE TABLE worker_presence(dispatch_id TEXT, presence TEXT)`)
  db('agent-session-domain.db', `CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT); CREATE TABLE journal_chat_state(session_id TEXT, workspace_id TEXT, last_activity_at INT);
    CREATE TABLE agent_session_tabs(session_id TEXT, workspace_id TEXT); CREATE TABLE agent_session_background(session_id TEXT)`)
  const s: any = { now: T0, bots: [], items: [], workers: [], mail: [], chats: [], autos: [], seq: 0, ev: 0, calls: [] }
  s.bot = (name: string) => { const b = { id: uuid(s.bots.length + 1), name }; s.bots.push(b); s.chats.push({ id: 'home-' + name, bot: b.id, home: true, title: name, at: T0 - H }); return b }
  s.item = (b: any, title: string, more: any = {}) => { const n = s.items.length + 1, i = { uid: 'item_' + n, number: n, owner: b.id, title, status: 'in_progress', links: [], version: 1, updatedAt: s.now, createdAt: s.now, lastActivityAt: s.now, lastEventId: ++s.ev, snoozedUntil: null, chat: null, ...more }; s.items.push(i); return i }
  s.edit = (i: any, more: any) => Object.assign(i, more, { version: i.version + 1, updatedAt: s.now, lastActivityAt: s.now, lastEventId: ++s.ev })
  s.worker = (i: any, more: any = {}) => { const w = { id: 'ctx_' + String(s.workers.length + 1).padStart(12, '0'), state: 'ready', status: 'dispatched', terminal: 'active', start: s.now, end: null, updated: s.now, follows: null, ...more }; s.workers.push(w); i.links.push({ kind: 'dispatch', ref: w.id }); return w }
  s.end = (w: any, state = 'succeeded') => { Object.assign(w, { state, status: state === 'succeeded' ? 'completed' : 'failed', terminal: 'released', end: s.now, updated: s.now }); s.send({ type: 'worker_done', subject: 'Done ' + w.id, from_handle: 'dispatch:' + w.id, to_handle: 'bot:' + s.bots[0].id, payload: JSON.stringify({ dispatchId: w.id }) }) }
  s.send = (m: any) => s.mail.push({ id: 'msg_' + ++s.seq, sequence: s.seq, type: 'status', subject: '', body: '', thread_id: null, payload: null, created_at: sql(s.now), ...m })
  // Another file with the same rows in a file's place, as after a repair; what is written from now on is in that one.
  s.swap = (f: string) => { dbs[f].close(); const p = join(dir, f); copyFileSync(p, p + '.new'); renameSync(p + '.new', p); dbs[f] = new DatabaseSync(p) }
  s.sync = () => {
    const I = dbs['bot-items.sqlite'], O = dbs['orchestration.db'], C = dbs['agent-session-domain.db']
    I.exec('DELETE FROM items; DELETE FROM item_links'); O.exec('DELETE FROM dispatch_contexts; DELETE FROM worker_dispatches; DELETE FROM messages; DELETE FROM worker_presence'); C.exec('DELETE FROM agent_session_records; DELETE FROM journal_chat_state')
    if (s.tabs !== false) C.exec('DELETE FROM agent_session_tabs')
    for (const i of s.items) { I.prepare('INSERT INTO items VALUES(?,?,?,?,?,?,?)').run(i.uid, i.owner, i.lastEventId, i.version, i.updatedAt, i.lastActivityAt, i.snoozedUntil); for (const l of i.links) I.prepare('INSERT INTO item_links VALUES(?,?,?)').run(i.uid, l.kind, l.ref) }
    for (const w of s.workers) { O.prepare('INSERT INTO dispatch_contexts VALUES(?,?,?,?,?,?)').run(w.id, w.status, sql(w.start), sql(w.start), sql(w.end), w.follows); O.prepare('INSERT INTO worker_dispatches VALUES(?,?,?,?)').run(w.id, w.state, sql(w.updated), 'term_' + w.id); O.prepare('INSERT INTO worker_presence VALUES(?,?)').run(w.id, w.wait ? 'resting' : 'working') }
    for (const m of s.mail) O.prepare('INSERT INTO messages VALUES(?)').run(m.sequence)
    for (const c of s.chats) { C.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(c.id, JSON.stringify({ conversationName: c.title, closed: !!c.closed })); C.prepare('INSERT INTO journal_chat_state VALUES(?,?,?)').run(c.id, 'ws-' + c.bot, c.at); if (s.tabs !== false && !c.closed) C.prepare('INSERT INTO agent_session_tabs VALUES(?,?)').run(c.id, 'ws-' + c.bot) }
  }
  const page = (rows: any[], args: string[], key: string) => {
    const at = args.includes('--cursor') ? Number(args[args.indexOf('--cursor') + 1].slice(1)) : 0, n = Number(args[args.indexOf('--limit') + 1]), next = at + n < rows.length ? 'c' + (at + n) : null
    return { [key]: rows.slice(at, at + n), page: { nextCursor: next } }
  }
  const link = (l: any) => {
    if (l.kind === 'automation') { const a = s.autos.find((a: any) => a.id === l.ref); return { ...l, active: !!a?.enabled, wakesAt: a?.enabled ? a.nextRunAt : null } }
    if (l.kind !== 'dispatch') return l
    let w = s.workers.find((w: any) => w.id === l.ref); if (!w) return l
    let last = w; for (let n; (n = s.workers.find((x: any) => x.follows === last.id)); last = n);
    return { ...l, state: w.end ? w.status : 'working', startedAt: w.start, settledAt: w.end, ...(last !== w ? { latest: last.id } : {}) }
  }
  s.run = async (args: string[]) => {
    const line = args.join(' '), bot = s.bots.find((b: any) => [b.id, b.name].includes(args[args.indexOf('--bot') + 1])); s.calls.push(line)
    const by = (a: any, b: any) => b.start - a.start || (a.id < b.id ? 1 : -1)
    if (line === 'bot list') return structuredClone({ bots: s.bots })
    if (line.startsWith('bot item list')) return structuredClone(page(s.items.filter((i: any) => i.owner === bot.id).map((i: any) => ({ ...i, links: i.links.map(link) })), args, 'items'))
    if (line.startsWith('bot chats')) return structuredClone({ chats: s.chats.filter((c: any) => c.bot === bot.id).map((c: any) => ({ id: c.id, home: !!c.home, closed: !!c.closed, title: c.title, lastActivityAt: c.at })) })
    if (line.startsWith('worktree ps')) return structuredClone({ worktrees: s.bots.map((b: any) => ({ bot: b.name, botHome: true, worktreeId: 'ws-' + b.id, path: '/x/.orca/bots/' + b.name.toLowerCase(), lastActivityAt: T0, agents: [] })) })
    if (line.startsWith('orchestration inbox')) return structuredClone({ messages: s.mail.slice().reverse().slice(0, Number(args.at(-1))) })
    if (line.startsWith('orchestration worker-list')) return structuredClone(page(s.workers.slice().sort(by).filter((w: any) => !args.includes('--terminal-state') || w.terminal === 'active').map((w: any) => ({ dispatchId: w.id, runId: 'run_1', workerState: w.state, terminalState: w.terminal, agentTerminalHandle: 'term_' + w.id,
      projection: { outcome: w.end ? 'done' : 'in_progress', liveness: { verdict: w.end ? 'exited' : w.lost ? 'unknown' : 'live' }, stage: w.wait ? { backgroundWait: { since: w.wait, commands: ['x'] } } : {} } })), args, 'workers'))
    if (line.startsWith('orchestration worker-show')) { const w = s.workers.find((w: any) => args.includes(w.id)); return { dispatch: { dispatchedAt: sql(w.start), createdAt: sql(w.start), completedAt: sql(w.end), followUpOf: w.follows }, worker: { updatedAt: sql(w.updated) }, handedOnTo: null } }
    if (line === 'automations list') return structuredClone({ automations: s.autos })
    if (line.startsWith('environment list')) return { environments: [] }
    throw Error('unexpected ' + line)
  }
  s.open = (p: string) => new DatabaseSync(p, { readOnly: true })
  s.changes = () => createChanges({ dir, open: s.open })
  s.db = (f: string) => dbs[f]
  s.close = () => { for (const d of Object.values(dbs) as any[]) d.close(); rmSync(dir, { recursive: true, force: true }) }
  return s
}
// The snapshot without what differs from one service to the next: times of reading, the chats' tokens, how the mail was asked for.
const bare = (o: any) => {
  const { at, inbox, ...r } = o, tokens = new Set([...Object.values(o.home), ...Object.values(o.chats).flat().map((c: any) => c[0])].filter(Boolean))
  return JSON.parse(JSON.stringify({ ...r, cut: inbox?.cut, seen: inbox?.messages?.length }, (_, v) => tokens.has(v) ? 'token' : v))
}
const service = (o: any, changes: any) => createService(o.run, () => o.now, undefined, { runInEnv: async () => ({}), ...(changes ? { changes: () => changes } : {}) } as any)

// Two bots, 130 settled workers (more than a page) and one that has run since before all of them.
function start() {
  const o = fakeOrca(), a = o.bot('ALPHA'), b = o.bot('BETA')
  o.now = T0 - 30 * H; const long = o.item(a, 'Long work'), old = o.worker(long, { terminal: 'retained' })
  o.now = T0 - 20 * H; const many = o.item(b, 'Many workers')
  for (let i = 0; i < 130; i++) { o.now += 60 * SEC; const w = o.worker(many); o.now += 10 * SEC; o.end(w) }
  o.now = T0; const plain = o.item(b, 'Plain'); o.sync()
  return { o, a, b, long, old, many, plain }
}

test('after every kind of change the snapshot is the one a full read gives, at the first read after it', async () => {
  const { o, a, b, long, old, plain } = start(), changes = o.changes(), svc = service(o, changes)
  const step = async (name: string, change: () => void, most: number, check?: (s: any) => void) => {
    o.now += 20 * SEC; change(); o.sync(); o.calls.length = 0
    const got = await svc.snapshot(), asked = o.calls.slice()
    assert.deepEqual(bare(got), bare(await service(o, null).snapshot()), name)
    assert.ok(asked.length <= most, name + ': ' + asked.length + ' commands: ' + asked.join(' / '))
    check?.(got)
  }
  const worker = (s: any, w: any) => s.workers.find((r: any) => r[8] === w.id)?.[3], card = (s: any, i: any) => s.items.find((r: any) => r[1] === i.number)
  try {
    let w: any, w2: any, i: any, c: any
    await step('first read', () => {}, 12, s => assert.equal(worker(s, old), 'In progress'))
    // bot list, worktree ps, and the live worker's place in the lists.
    await step('nothing new', () => {}, 6)
    await step('new worker', () => { w = o.worker(plain) }, 7, s => assert.equal(worker(s, w), 'In progress'))
    await step('it waits for a command', () => { w.wait = o.now }, 6)
    await step('finished worker', () => o.end(w), 8, s => assert.equal(worker(s, w), 'Completed'))
    await step('failed worker, then handed on', () => { w = o.worker(plain); o.end(w, 'failed') }, 9)
    await step('the next one takes over', () => { w2 = o.worker(plain, { follows: w.id }) }, 9)
    await step('a worker that has run for long ends', () => o.end(old), 9, s => assert.equal(worker(s, old), 'Completed'))
    await step('new decision', () => o.edit(long, { status: 'needs_you', question: { text: 'Which one?' } }), 7, s => assert.ok(JSON.stringify(card(s, long)).includes('Which one?')))
    await step('item renamed', () => o.edit(plain, { title: 'Plainer' }), 7, s => assert.ok(JSON.stringify(card(s, plain)).includes('Plainer')))
    await step('item moved to the other bot', () => o.edit(plain, { owner: a.id }), 8)
    await step('new item', () => { i = o.item(b, 'Fresh') }, 7, s => assert.ok(card(s, i)))
    await step('item deleted', () => { o.items.splice(o.items.indexOf(i), 1) }, 7, s => assert.ok(!card(s, i)))
    await step('mail', () => o.send({ type: 'question', subject: 'Hello', to_handle: 'orca_session_id:home-BETA', payload: JSON.stringify({ botRequest: { from: 'ALPHA' } }) }), 7, s => assert.ok(JSON.stringify(s).includes('Hello')))
    await step('much mail', () => { for (let n = 0; n < 40; n++) o.send({ subject: 'M' + n, to_handle: 'orca_session_id:home-BETA', payload: JSON.stringify({ botRequest: { from: 'ALPHA' } }) }) }, 7)
    await step('an item waits for a scheduled wake', () => { o.autos.push({ id: 'auto1', enabled: true, nextRunAt: o.now + H }); o.edit(long, { status: 'waiting', links: [...long.links, { kind: 'automation', ref: 'auto1' }] }) }, 8)
    await step('the wake moves', () => { o.autos[0].nextRunAt += H }, 9, s => assert.ok(JSON.stringify(s).includes(String(o.autos[0].nextRunAt))))
    await step('new chat named by an item', () => { c = { id: 'chat-x', bot: b.id, title: 'Talk', at: o.now }; o.chats.push(c); o.item(b, 'In a chat', { chat: { id: c.id } }) }, 9)
    await step('new bot', () => { c = o.bot('GAMMA'); o.item(c, 'Its first') }, 10, s => assert.ok(JSON.stringify(s.meta).includes('GAMMA')))
    await step('bot renamed', () => { c.name = 'DELTA' }, 9, s => assert.ok(JSON.stringify(s.meta).includes('DELTA')))
    await step('worker row deleted by Orca', () => { o.workers.splice(5, 1) }, 9)
    await step('bot removed', () => { o.bots.pop(); o.items = o.items.filter((i: any) => i.owner !== c.id) }, 9)
    await step('10 minutes later all is read once more', () => { o.now += 11 * 60 * SEC }, 14)
  } finally { changes.close(); o.close() }
})

test('a quick read of only what moved gives the snapshot a full read gives, for one to four commands', async () => {
  const { o, b, plain } = start(), changes = o.changes()
  const svc: any = createService(o.run, () => o.now, undefined, { runInEnv: async () => ({}), changes: () => changes, botNames: () => o.bots.map((b: any) => b.id + b.name).join() } as any)
  const quick = async (name: string, change: () => void, most: number, keys: string[]) => {
    o.now += 4 * SEC; change(); o.sync(); o.calls.length = 0
    const want = svc.moved(); assert.ok(want, name + ' is news')
    const r = await svc.quick(want), asked = o.calls.slice()
    assert.equal(r.asked, asked.length); assert.ok(asked.length <= most, name + ': ' + asked.join(' / '))
    assert.deepEqual(r.change.reload ? ['reload'] : Object.keys(r.change).sort(), keys, name)
    o.now += 1; const got = await svc.snapshot()
    assert.deepEqual(bare(got), bare(await service(o, null).snapshot()), name)
    assert.equal(svc.moved(), null, name + ': nothing left')
  }
  try {
    await svc.snapshot(); o.calls.length = 0; assert.equal(svc.moved(), null)
    let w: any, c: any, n: any
    await quick('new worker', () => { w = o.worker(plain) }, 2, ['workers', 'items'].sort())
    await quick('it waits for a command', () => { w.wait = o.now }, 1, ['workers'])
    await quick('it goes on', () => { w.wait = null }, 1, ['workers'])
    await quick('one no item links', () => { n = o.worker({ links: [] }) }, 1, ['unlinked'])
    await quick('that one waits', () => { n.wait = o.now }, 1, ['unlinked'])
    await quick('new chat', () => { c = { id: 'chat-q', bot: b.id, title: 'Talk', at: o.now }; o.chats.push(c); o.now += 4 * SEC }, 1, ['chats'])
    await quick('chat renamed', () => { c.title = 'Talked'; o.now += 4 * SEC }, 1, ['chats'])
    // A chat that moved just before a full read began: that read asks for it, though it keeps the other lists.
    o.now += 20 * SEC; c.title = 'Late'; o.sync(); await svc.snapshot(); assert.ok(JSON.stringify(await svc.snapshot()).includes('Late')); assert.equal(svc.moved(), null)
    await quick('new bot', () => { c = o.bot('GAMMA'); o.item(c, 'Its first') }, 4, ['reload'])
    await quick('bot renamed', () => { c.name = 'DELTA' }, 2, ['reload'])
    // Full reads come as often as ever: a quick one does not count.
    o.now += 20 * SEC; o.calls.length = 0; await svc.snapshot(); assert.ok(o.calls.includes('bot list') && o.calls.some((l: string) => l.startsWith('worktree ps')))
    // An end is not news here: the live files' rows are applied without a read (state, and the list of those no item links).
    o.end(n); o.sync(); assert.equal(svc.moved(new Set(['orchestration.db']), false), null)
    assert.deepEqual(svc.apply({ workers: [{ dispatchId: n.id, state: 'succeeded', at: o.now }] }).unlinked, [])
  } finally { changes.close(); o.close() }
})

test('a quick read counts as seen only what it asked for: a chat renamed next to a new worker is still news', async () => {
  const { o, b, plain } = start(), changes = o.changes()
  const svc: any = createService(o.run, () => o.now, undefined, { runInEnv: async () => ({}), changes: () => changes, botNames: () => 'same' } as any)
  try {
    const c: any = { id: 'chat-r', bot: b.id, title: 'Before', at: o.now }; o.chats.push(c); o.sync(); await svc.snapshot(); assert.equal(svc.moved(), null)
    o.now += 4 * SEC; c.title = 'After'; const w = o.worker(plain); o.sync()
    const some = svc.moved(new Set(['orchestration.db', 'bot-items.sqlite'])); assert.ok(some.workers.size && !some.chats.size)
    await svc.quick(some)
    const rest = svc.moved(); assert.deepEqual([rest.workers.size, rest.items.size, [...rest.chats]], [0, 0, ['ws-' + b.id]])
    await svc.quick(rest); assert.equal(svc.moved(), null); o.now += 1; assert.ok(JSON.stringify(await svc.snapshot()).includes('After'))
    // Only a rename that the look at names left out, and a worker that ended: the quick read asks for both.
    o.now += 4 * SEC; c.title = 'Again'; o.end(w); o.sync()
    assert.equal(svc.moved(new Set(['orchestration.db']), false), null, 'an end is applied without a read')
    assert.deepEqual([...svc.moved(undefined, true).workers], [w.id])
  } finally { changes.close(); o.close() }
})

test('a chat that was closed is asked for soon: at the next full read, or within five minutes where the files do not tell', async () => {
  for (const tabs of [true, false]) {
    const { o, b } = start(); o.tabs = tabs; if (!tabs) o.db('agent-session-domain.db').exec('DROP TABLE agent_session_tabs')
    const changes = o.changes(), svc: any = service(o, changes)
    try {
      const c: any = { id: 'chat-r', bot: b.id, title: 'Open', at: o.now }; o.chats.push(c); o.sync(); await svc.snapshot(); assert.equal(changes.tellsClosed(), tabs)
      o.now += 20 * SEC; await svc.snapshot(); c.closed = true; o.sync()
      const at = o.now; o.calls.length = 0
      while (!o.calls.some((l: string) => l.startsWith('bot chats --bot ' + b.id))) { o.now += 20 * SEC; await svc.snapshot(); assert.ok(o.now - at <= 6 * 60 * SEC) }
      assert.ok(tabs ? o.now - at === 20 * SEC : o.now - at <= 5 * 60 * SEC, tabs + ' ' + (o.now - at) / SEC)
      assert.deepEqual(bare(await svc.snapshot()), bare(await service(o, null).snapshot()))
    } finally { changes.close(); o.close() }
  }
})

test('an automation that moves while its bot\'s items are asked for: the items are asked for again at the next read', async () => {
  let clock = T0, next = 1, ask = async () => {}
  const mark = { bots: new Map([['b', 'm']]), dispatches: new Map() }, asks: string[] = []
  const reads = createReads({ clock: () => clock, changes: () => ({ work: () => mark, turn: () => 0 }) as any, inbox: null as any, at: null as any })
  const list = async () => reads.automations(async () => ({ automations: [{ id: 'a', enabled: true, nextRunAt: next }] }))
  const items = async () => reads.botItems('b', 'b', async () => { asks.push('items ' + next); const rows = [{ status: 'open', links: [{ kind: 'automation', ref: 'a' }] }]; await ask(); return rows })
  reads.begin(); await items(); await list(); if (reads.movedAutomations().length) await items()
  mark.bots.set('b', 'n'); clock += 1000; asks.length = 0
  ask = async () => { next = 2; await list() } // it moves after Orca wrote the answer, and the list is there first
  reads.begin(); await items(); ask = async () => {}; if (reads.movedAutomations().length) await items()
  clock += 1000; reads.begin(); await items(); await list(); if (reads.movedAutomations().length) await items()
  assert.equal(asks.at(-1), 'items 2', asks.join())
})

test('a file that was replaced: the next read asks for everything once, and what is written to the new file is seen as before', async () => {
  for (const f of ['bot-items.sqlite', 'orchestration.db', 'agent-session-domain.db']) {
    const { o, plain, b } = start(), changes = o.changes(), svc: any = service(o, changes)
    try {
      await svc.snapshot(); o.now += 20 * SEC; await svc.snapshot()
      o.swap(f); const w = o.worker(plain); o.edit(plain, { title: 'After' }); o.end(w); o.chats.push({ id: 'chat-z', bot: b.id, title: 'Talk', at: o.now }); o.sync()
      assert.deepEqual(await svc.quick({ workers: new Set(), items: new Set(), chats: new Set(), bots: false }), { asked: 0, change: null }, 'a quick read has nothing to build on')
      assert.equal(svc.moved(), null, 'so it waits for the full one')
      o.now += 20 * SEC; o.calls.length = 0; const got = await svc.snapshot()
      assert.deepEqual(bare(got), bare(await service(o, null).snapshot()), f); assert.ok(JSON.stringify(got).includes('After'))
      o.now += 20 * SEC; o.calls.length = 0; await svc.snapshot(); assert.ok(o.calls.length <= 7, f + ': only once, ' + o.calls.join(' / '))
      o.edit(plain, { title: 'Later' }); o.sync(); o.now += 20 * SEC; assert.ok(JSON.stringify(await svc.snapshot()).includes('Later'), f)
    } finally { changes.close(); o.close() }
  }
})

test('a change the marks do not show is seen within 10 minutes, and at once with Reload', async () => {
  const { o, plain } = start(), changes = o.changes(), svc = service(o, changes)
  try {
    await svc.snapshot(); o.now += 20 * SEC; await svc.snapshot()
    plain.title = 'Silent'; o.now += 20 * SEC
    assert.ok(!JSON.stringify(await svc.snapshot()).includes('Silent'))
    assert.ok(JSON.stringify(await svc.snapshot(undefined, true)).includes('Silent'), 'Reload')
    plain.title = 'Hushed'; o.now += 10 * 60 * SEC
    assert.ok(JSON.stringify(await svc.snapshot()).includes('Hushed'))
  } finally { changes.close(); o.close() }
})

test('without the files, or with other tables in them, everything is read as before', async () => {
  const { o, plain } = start()
  const odd = { work: () => null, mail: () => null, mailSince: () => null, chats: () => null, workerMarks: () => null, linkMarks: () => null, chatNames: () => null, newestChat: () => null, close() {} }
  const wrong = createChanges({ dir: '/nonexistent', open: o.open }), svc = service(o, odd)
  try {
    assert.equal(wrong.work(), null); assert.equal(wrong.mail(), null); assert.equal(wrong.chats(), null)
    await svc.snapshot(); o.now += 20 * SEC; plain.title = 'Silent'
    assert.ok(JSON.stringify(await svc.snapshot()).includes('Silent'))
    o.calls.length = 0; o.now += 20 * SEC; await svc.snapshot()
    assert.ok(o.calls.filter((c: string) => c.startsWith('orchestration worker-show')).length <= 30)
  } finally { o.close() }
})
