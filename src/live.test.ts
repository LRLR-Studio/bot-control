// Live mode: row mapping and the fallback switch. No real Orca file is
// opened: the file reader runs on a throwaway SQLite copy of the tables it reads.
import { twoProjects } from './two-projects.ts'
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { busyFrom, createFileReader, defaultOpen, isoTime, mapItem, mapMessage, missingColumns, EXPECTED } from './live.mjs'
import { createLive, createService } from './worker.mjs'

const NOW = Date.parse('2026-12-14T09:00:00Z')
const HOUR = 3600000
const TOKEN = 'A'.repeat(43)

test('a messages row maps to the inbox shape, without the body or extra payload', () => {
  const m = mapMessage({
    sequence: 40, id: 'msg_1', type: 'question', subject: 'Close ticket?', body: 'secret details',
    from_handle: 'orca_session_id:a', to_handle: 'bot:HARBOR-SKIPPER', thread_id: null,
    payload: JSON.stringify({ botRequest: { from: 'HARBOR-BOAT-REPAIRS', text: 'long' }, requestId: 'r1', other: 1 }),
    created_at: '2026-12-14 10:20:30'
  })
  assert.deepEqual(m, {
    id: 'msg_1', sequence: 40, type: 'question', subject: 'Close ticket?', from_handle: 'orca_session_id:a',
    to_handle: 'bot:HARBOR-SKIPPER', thread_id: null, created_at: '2026-12-14T10:20:30Z', body: '',
    payload: JSON.stringify({ botRequest: { from: 'HARBOR-BOAT-REPAIRS' }, requestId: 'r1' })
  })
  const auto = mapMessage({ sequence: 1, id: 'x', type: 'status', body: 'HARBOR-SKIPPER ended its turn without answering your question', payload: 'not json', created_at: '2026-12-14 10:00:00' })
  assert.equal(auto.body, 'ended its turn without answering')
  assert.equal(auto.payload, null)
  assert.equal(isoTime('2026-12-14T10:00:00Z'), '2026-12-14T10:00:00Z')
})

test('an items row maps to the CLI status and its question or wait note', () => {
  const base = { uid: 'u1', number: 62, owner_bot_id: 'b1', chat_id: 'c1', title: 'Cleanup' }
  assert.deepEqual(mapItem({ ...base, status: 'working' }, null, null),
    { uid: 'u1', botId: 'b1', number: 62, status: 'in_progress', title: 'Cleanup', chatId: 'c1', question: '', wait: '',
      options: [], context: '', waitAt: null, snoozedUntil: null, updatedAt: null, createdAt: null, closedAt: null })
  assert.equal(mapItem({ ...base, status: 'needs_you' }, JSON.stringify({ text: 'Mark done?' }), null).question, 'Mark done?')
  // 0.6.0: a question event's context and asked options, as Orca stores them.
  const asked = mapItem({ ...base, status: 'needs_you' }, JSON.stringify({ text: 'Why.\n\nMerge?\n - Yes (recommended)\n - No',
    ask: { context: 'Why.', questions: [{ prompt: 'Merge?', options: [{ label: 'Yes' }, { label: 'No' }], recommended: 0 }] } }), null)
  assert.equal(asked.context, 'Why.')
  assert.deepEqual(asked.options, [{ prompt: 'Merge?', options: ['Yes', 'No'], recommended: 0 }])
  assert.equal(mapItem({ ...base, status: 'waiting' }, null, JSON.stringify({ from: 'working', to: 'waiting', note: 'Waiting on HARBOR-SKIPPER for m1' })).wait, 'Waiting on HARBOR-SKIPPER for m1')
  assert.equal(mapItem({ ...base, status: 'done' }, '{"text":"old"}', null).question, '')
})

test('busy: live dispatches by bot_work, and chats with a running turn', () => {
  const busy = busyFrom({
    dispatches: [{ dispatch_id: 'd1', state: 'ready', presence: 'working' }, { dispatch_id: 'd2', state: 'ready', presence: 'resting' }, { dispatch_id: 'd3', state: 'starting', presence: null }],
    work: [{ bot_id: 'b1', dispatch_id: 'd1' }, { bot_id: 'b2', dispatch_id: 'd2' }, { bot_id: 'b3', dispatch_id: 'd3' }],
    running: [{ session_id: 's1' }, { session_id: 's1' }]
  })
  assert.deepEqual(busy, { botIds: ['b1', 'b3'], sessions: ['s1'] })
})

test('the schema check names a missing table and a missing column', () => {
  const cols = (file: string, table: string) => {
    if (table === 'worker_presence') return []
    const want = (EXPECTED as any)[file][table] as string[]
    return table === 'items' ? want.filter(c => c !== 'wait_event') : want
  }
  assert.deepEqual(missingColumns(cols, EXPECTED), ['orchestration.db:worker_presence', 'bot-items.sqlite:items.wait_event'])
})

// A throwaway copy of the tables the reader uses, in WAL mode like Orca's.
async function fakeOrcaDir() {
  const { DatabaseSync } = await import('node:sqlite')
  const dir = mkdtempSync(join(tmpdir(), 'bot-control-live-'))
  const make = (file: string, sql: string) => { const db = new DatabaseSync(join(dir, file)); db.exec('PRAGMA journal_mode=WAL;' + sql); return db }
  const orch = make('orchestration.db', `CREATE TABLE messages (sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT, run_id TEXT, type TEXT, subject TEXT, body TEXT, from_handle TEXT, to_handle TEXT, thread_id TEXT, payload TEXT, created_at TEXT);
    CREATE TABLE worker_dispatches (dispatch_id TEXT PRIMARY KEY, state TEXT, updated_at TEXT);
    CREATE TABLE worker_presence (dispatch_id TEXT PRIMARY KEY, presence TEXT, updated_at TEXT);
    INSERT INTO messages (id, type, subject, from_handle, to_handle, created_at) VALUES ('old', 'status', 'Old', 'a', 'b', '2026-12-14 08:00:00');`)
  const items = make('bot-items.sqlite', `CREATE TABLE items (uid TEXT PRIMARY KEY, number INTEGER, owner_bot_id TEXT, chat_id TEXT, title TEXT, status TEXT, question_event INTEGER, wait_event INTEGER, last_event_id INTEGER, updated_at INTEGER, snoozed_until INTEGER, created_at INTEGER, closed_at INTEGER);
    CREATE TABLE item_events (id INTEGER PRIMARY KEY, data TEXT, created_at INTEGER);
    INSERT INTO items VALUES ('u1', 1, 'b1', 'c1', 'First', 'working', NULL, NULL, 5, 0, NULL, NULL, NULL);`)
  const work = make('bot-work.sqlite', `CREATE TABLE bot_work (bot_id TEXT, source TEXT, external_id TEXT, dispatch_id TEXT, closed_at INTEGER);`)
  const agents = make('agent-session-domain.db', `CREATE TABLE journal_items (session_id TEXT, turn_marker INTEGER, lifecycle_state TEXT, hidden INTEGER);`)
  return { dir, orch, items, work, agents, done: () => { for (const d of [orch, items, work, agents]) d.close(); rmSync(dir, { recursive: true, force: true }) } }
}

test('the file reader starts at the newest rows and then reads only what changed', async () => {
  const f = await fakeOrcaDir()
  try {
    const reader = createFileReader({ dir: f.dir, open: await defaultOpen() })
    assert.deepEqual(reader.check(), [])
    reader.start()
    const first = reader.read()
    assert.equal(first.messages, undefined)
    assert.equal(first.items, undefined)
    assert.deepEqual(first.busy, { botIds: [], sessions: [] })
    f.orch.exec(`INSERT INTO messages (id, type, subject, from_handle, to_handle, created_at, payload) VALUES ('new', 'handoff', 'Rerun', 'x', 'y', '2026-12-14 09:00:00', '{"botRequest":{"from":"HARBOR-SKIPPER"}}')`)
    f.items.exec(`INSERT INTO item_events (id, data) VALUES (6, '{"text":"Ship it?"}'); UPDATE items SET status = 'needs_you', question_event = 6, last_event_id = 6 WHERE uid = 'u1'`)
    f.agents.exec(`INSERT INTO journal_items VALUES ('c1', 1, 'running', 0)`)
    const next = reader.read()
    assert.deepEqual(next.messages!.map((m: any) => m.id), ['new'])
    assert.equal(next.items![0].question, 'Ship it?')
    assert.deepEqual(next.busy, { botIds: [], sessions: ['c1'] })
    assert.deepEqual(reader.read(), {})
    // Worker state changes arrive by their updated_at (mixed text formats), only once each.
    f.orch.exec(`INSERT INTO worker_dispatches VALUES ('d1', 'failed', '2026-12-14T09:30:00.250Z'), ('d2', 'completed', '2026-12-14 09:31:00')`)
    assert.deepEqual(reader.read().workers, [{ dispatchId: 'd1', state: 'failed', at: Date.parse('2026-12-14T09:30:00.250Z') },
      { dispatchId: 'd2', state: 'completed', at: Date.parse('2026-12-14T09:31:00Z') }])
    assert.equal(reader.read().workers, undefined)
    // A write through the reader's connection is refused: it is read-only.
    reader.close()
  } finally { f.done() }
})

test('the file reader reports a changed schema instead of reading it', async () => {
  const f = await fakeOrcaDir()
  try {
    f.items.exec('ALTER TABLE items RENAME COLUMN wait_event TO wait_note_event')
    const reader = createFileReader({ dir: f.dir, open: await defaultOpen() })
    assert.deepEqual(reader.check(), ['bot-items.sqlite:items.wait_event'])
    reader.close()
    const empty = createFileReader({ dir: join(f.dir, 'nowhere'), open: await defaultOpen() })
    assert.ok(empty.check()[0].includes('no file'))
  } finally { f.done() }
})

test('the reader opens files read-only: writes through it fail', async () => {
  const f = await fakeOrcaDir()
  try {
    const open = await defaultOpen()
    const db = open(join(f.dir, 'orchestration.db'))
    assert.throws(() => db.exec(`INSERT INTO messages (id) VALUES ('w')`))
    db.close()
  } finally { f.done() }
})

// A full read over a tiny fake CLI, so live changes have something to apply to.
function fakeCli() {
  return async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b-sam', name: 'HARBOR-SKIPPER' }, { id: 'b-dev', name: 'HARBOR-BOAT-REPAIRS' }] }
    if (cmd.startsWith('bot item list')) return { items: [], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: args[3] === 'b-sam' ? [{ id: 'chat-sam', home: true }] : [{ id: 'chat-dev', home: true }] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [] }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + cmd)
  }
}

test('live rows change flows, items and busy in the model the panel draws', async () => {
  const service = createService(fakeCli(), () => NOW, twoProjects)
  assert.equal(service.apply({ busy: ['HARBOR-SKIPPER'] }), null) // nothing before a full read
  await service.snapshot(undefined, true)
  const change = service.resolve({
    messages: [mapMessage({ sequence: 9, id: 'm9', type: 'handoff', subject: 'Rerun', from_handle: 'x', to_handle: 'orca_session_id:chat-dev', created_at: '2026-12-14 08:30:00', payload: '{"botRequest":{"from":"HARBOR-SKIPPER"}}' })],
    items: [{ uid: 'u1', botId: 'b-sam', number: 62, status: 'needs_you', title: 'Cleanup', chatId: 'chat-sam', question: 'Mark done?', wait: '' },
      { uid: 'u2', botId: 'someone-else', number: 1, status: 'needs_you', title: 'x', chatId: null, question: '', wait: '' }],
    busy: { botIds: ['b-dev'], sessions: ['chat-sam', 'unknown'] }
  })
  assert.deepEqual(change.busy, ['b-dev', 'b-sam'])
  assert.equal(change.items.length, 1)
  const out = service.apply(change)!
  assert.equal(out.flows[0].id, 'm9')
  assert.equal(out.flows[0].a, 'b-sam')
  assert.equal(out.flows[0].b, 'b-dev')
  assert.deepEqual(out.items[0].slice(0, 5), ['b-sam', 62, 'needs_you', 'Cleanup', 'Mark done?'])
  assert.equal(typeof out.items[0][5], 'string') // an Open chat token, not the chat id
  assert.deepEqual(out.busy, ['b-dev', 'b-sam'])
  assert.deepEqual((await service.snapshot()).busy, ['b-dev', 'b-sam'])
  // The item is done: it leaves the list. Same busy again: nothing to redraw for it.
  const done = service.apply({ items: [{ uid: 'u1', bot: 'b-sam', number: 62, status: 'done', title: 'Cleanup', chatId: 'chat-sam' }], busy: ['b-dev', 'b-sam'] })!
  assert.deepEqual(done.items, [])
  assert.equal(done.busy, undefined)
})

// Fakes for the live controller.
function deps(over: Record<string, unknown> = {}) {
  const calls: string[] = []
  let onChange: ((s: Set<string>) => void) | null = null, lost: ((why: string, other?: boolean) => void) | null = null
  const reader = {
    missing: [] as string[], fail: false, rows: {} as any,
    check() { calls.push('check'); return this.missing },
    start() { calls.push('start') },
    read() { calls.push('read'); if (this.fail) throw Error('disk I/O error'); const r = this.rows; this.rows = {}; return r },
    close() { calls.push('close') }
  }
  let now = NOW
  const d = {
    reader: async () => reader,
    open: async () => () => { throw Error('no file is opened') },
    watch: (o: any) => { onChange = o.onChange; lost = o.onLost; return { close() { calls.push('unwatch') } } },
    clock: () => now,
    ...over
  }
  return { d, reader, calls, change: (s: string[]) => onChange!(new Set(s)), lose: (why: string, other = false) => lost!(why, other), later: (ms: number) => { now += ms } }
}
const settled = () => new Promise(r => setTimeout(r, 20))
async function liveOver(fake: ReturnType<typeof deps>) {
  const service = createService(fakeCli(), () => NOW, twoProjects)
  await service.snapshot(undefined, true)
  const posts: any[] = []
  const live = createLive({ service: () => service, post: p => posts.push(p), deps: fake.d as any })
  return { live, posts, service }
}

test('fallback: files are used when they check out, and a failed read switches to polling', async () => {
  const fake = deps()
  const { live, posts } = await liveOver(fake)
  await live.ensure()
  assert.equal(live.mode, 'files')
  assert.equal(live.info().label, 'Live (this Orca’s files)')
  fake.reader.rows = { busy: { botIds: ['b-sam'], sessions: [] } }
  fake.change(['bot-work.sqlite'])
  assert.deepEqual(posts.at(-1).busy, ['b-sam'])
  fake.reader.fail = true
  fake.change(['orchestration.db'])
  assert.equal(live.mode, 'polling')
  assert.ok(posts.at(-1).reason.includes('file read failed'))
  assert.ok(fake.calls.includes('unwatch') && fake.calls.includes('close'))
  // Retried on a full read after 60 s, not before.
  fake.reader.fail = false
  await live.ensure()
  assert.equal(live.mode, 'polling')
  fake.later(61000)
  await live.ensure()
  assert.equal(live.mode, 'files')
})

test('news: a chat that begins to work has its message read at once, posted before the answer, and no program is started', async () => {
  const fake = deps(), runs: string[] = [], cli = fakeCli(), asked: string[][] = []
  const service = createService(async (args: string[]) => { runs.push(args.join(' ')); return cli(args) }, () => NOW)
  await service.snapshot(undefined, true)
  const seen = { ...service, get busy() { return service.busy }, syncPeerMessages: async () => null }
  const read = fake.reader.read.bind(fake.reader) as any
  ;(fake.reader as any).read = (which: Set<string>) => { asked.push([...which].sort()); return read(which) }
  // The watch: a look finds what Orca wrote since the last one.
  const written = new Set<string>(), watch = fake.d.watch
  ;(fake.d as any).watch = (o: any) => ({ ...watch(o), wake() { const s = new Set(written); written.clear(); if (s.size) o.onChange(s) } })
  const posts: any[] = [], live = createLive({ service: () => seen as any, post: p => posts.push(p), deps: fake.d as any })
  live.news(); assert.equal(asked.length, 0, 'polling: nothing to read here')
  await live.ensure()
  const n = runs.length, row = (id: string) => mapMessage({ sequence: 9, id, type: 'handoff', subject: 'Go', from_handle: 'x', to_handle: 'orca_session_id:chat-dev', created_at: '2026-12-14 08:30:00', payload: '{"botRequest":{"from":"HARBOR-SKIPPER"}}' })
  asked.length = 0; fake.reader.rows = { messages: [row('m1')] }; written.add('orchestration.db')
  live.news()
  assert.deepEqual(asked, [['orchestration.db']]); assert.equal(posts.at(-1).flows[0].id, 'm1', 'posted before the answer')
  const said = posts.length; await live.news(); assert.equal(posts.length, said, 'nothing new: nothing is sent')
  // Message and session file in one look: one post, with who works.
  asked.length = 0; fake.reader.rows = { messages: [row('m2')], busy: { botIds: ['b-dev'], sessions: [] } }
  written.add('orchestration.db').add('agent-session-domain.db'); await live.news()
  assert.equal(asked.length, 1); assert.ok(posts.at(-1).flows.some((f: any) => f.id === 'm2'), 'in the same post'); assert.deepEqual(posts.at(-1).busy, ['b-dev'])
  // A thousand requests at once: two looks at most, and each answer comes after a look that is later than its request.
  asked.length = 0; let looks = 0; const wake = written.clear.bind(written); (written as any).clear = () => { looks++; wake() }
  await Promise.all(Array.from({ length: 1000 }, (_, i) => { if (i === 999) { fake.reader.rows = { messages: [row('m3')] }; written.add('orchestration.db') } return live.news() }))
  assert.ok(looks <= 2, looks + ' looks'); assert.ok(posts.at(-1).flows.some((f: any) => f.id === 'm3'), 'also what came with the last one')
  assert.deepEqual(runs.slice(n), [], 'no program')
  live.stop()
})

test('a replaced file: the new ones are opened at once, everything is read once more, and the panel is told', async () => {
  const fake = deps(), { live, posts, service } = await liveOver(fake); let turn = 0, renewed = 0
  ;(fake.d as any).files = { turn: () => turn }
  const again = createLive({ service: () => ({ ...service, renew: async () => { renewed++; return {} } }) as any, post: p => posts.push(p), deps: fake.d as any })
  live.stop(); await again.ensure(); posts.length = 0; const reads = fake.calls.filter(c => c === 'start').length
  turn++; fake.lose('bot-items.sqlite was replaced', true); await settled()
  assert.equal(again.mode, 'files'); assert.equal(fake.calls.filter(c => c === 'start').length, reads + 1); assert.equal(renewed, 1); assert.ok(posts.some(p => p.reload)); assert.ok(!posts.some(p => p.mode === 'polling'), 'never said to be polling')
  // Again right after: no loop, the slow way, and it says so. Still read once more.
  turn++; fake.lose('bot-items.sqlite was replaced', true); await settled(); assert.equal(again.mode, 'polling'); assert.equal(renewed, 2)
  // The next full read tries the new file without waiting a minute, but only when it is another one.
  await again.ensure(); assert.equal(again.mode, 'polling'); turn++; await again.ensure(); assert.equal(again.mode, 'files'); assert.equal(renewed, 3, 'and what changed while it polled is read')
  again.stop()
})

test('nobody looks: changes are taken note of, no message is read and no other computer asked; the next one who looks has it all at once', async () => {
  let looks = true, page = false, asked = 0; const fake = deps({ looking: () => looks, watched: () => looks || page }), read: string[][] = [], rows = fake.reader.read.bind(fake.reader) as any
  ;(fake.reader as any).read = (which: Set<string>) => { read.push([...which].sort()); return rows(which) }
  const { service } = await liveOver(fake), posts: any[] = []
  const live = createLive({ service: () => ({ ...service, syncPeerMessages: async () => { asked++; return null }, hasUnknownThread: () => true }) as any, post: p => posts.push(p), deps: fake.d as any })
  await live.ensure(); const row = (id: string) => mapMessage({ sequence: 9, id, type: 'handoff', subject: 'Go', from_handle: 'x', to_handle: 'orca_session_id:chat-dev', created_at: '2026-12-14 08:30:00', payload: '{"botRequest":{"from":"HARBOR-SKIPPER"}}' })
  read.length = posts.length = 0; looks = false; fake.reader.rows = { messages: [row('m1')] }
  for (let i = 0; i < 50; i++) { fake.change(['orchestration.db']); fake.change(['bot-items.sqlite']) }
  await settled(); assert.deepEqual([read.length, posts.length, asked], [0, 0, 0])
  // Someone looks: one read of all that changed, posted before anything else is done.
  looks = true; live.wake(); assert.deepEqual(read, [['bot-items.sqlite', 'orchestration.db']]); assert.ok(posts.at(-1).flows.some((f: any) => f.id === 'm1')); assert.equal(asked, 1)
  live.wake(); assert.equal(read.length, 1, 'nothing left')
  // A page in a browser counts as one who looks, also when the panel is closed.
  looks = false; page = true; fake.reader.rows = { messages: [row('m2')] }; fake.change(['orchestration.db']); assert.ok(posts.at(-1).flows.some((f: any) => f.id === 'm2'))
  live.stop()
})

test('fallback: unexpected tables or columns keep CLI polling', async () => {
  const fake = deps()
  fake.reader.missing = ['orchestration.db:messages.sequence']
  const { live, posts } = await liveOver(fake)
  await live.ensure()
  assert.equal(live.mode, 'polling')
  assert.equal(posts.at(-1).label, 'Polling (CLI)')
  assert.ok(posts.at(-1).reason.includes('messages.sequence'))
  assert.ok(!fake.calls.includes('start'))
})

test('fallback: no node:sqlite keeps CLI polling', async () => {
  const fake = deps({ reader: async () => { throw Error('No such built-in module: node:sqlite') } })
  const { live } = await liveOver(fake)
  await live.ensure()
  assert.equal(live.mode, 'polling')
  assert.ok(live.info().reason.includes('node:sqlite'))
})

const get = (port: number, headers: Record<string, string>, path = '/v1/bot-control/stream?v=3') => new Promise<{ status: number, body: string }>((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path, headers }, res => {
    let body = ''
    res.setEncoding('utf8')
    res.on('data', c => { body += c; if (res.statusCode === 200 && body.includes('\n\n', body.indexOf('event: hello'))) { req.destroy(); resolve({ status: 200, body }) } })
    res.on('end', () => resolve({ status: res.statusCode!, body }))
  })
  req.on('error', e => { if (!String(e).includes('socket hang up')) reject(e) })
  req.end()
})

void HOUR

test('0.9.5 live peer sync: unseen cross-host reply thread triggers immediate syncPeerMessages and pushes merged flows to the panel', async () => {
  const stateOut = { flows: [{ id: 'msg_000000000001', a: 'SAM', b: 'LAPTOP', kind: 1, time: NOW, title: '등대 불 켜는 시간', body: '' }] }
  let peerCalls = 0
  const fake = deps()
  const posts: any[] = []
  const fakeService = {
    resolve: (r: any) => ({ messages: r.messages || [] }),
    hasUnknownThread: (ms: any[]) => ms.some((m: any) => m.thread_id === 'msg_000000000001'),
    apply: () => null,
    syncPeerMessages: async () => { peerCalls++; return stateOut },
    clearBusy: () => {},
    busy: null
  }
  const live = createLive({ service: () => fakeService, post: (p: any) => posts.push(p), deps: fake.d as any })
  await live.ensure()
  fake.reader.rows = {
    messages: [{
      id: 'msg_000000000002',
      type: 'status',
      thread_id: 'msg_000000000001',
      from_handle: 'orca_session_id:ffffffff-0000-4000-8000-000000000001 on Sam’s Travel Laptop',
      to_handle: 'run:run_000000000001',
      payload: JSON.stringify({ requestId: 'msg_000000000001', botAnswer: { from: 'HARBOR-LAPTOP' } })
    }]
  }
  fake.change(['orchestration.db'])
  await new Promise(r => setTimeout(r, 20))
  assert.equal(peerCalls, 1, 'unseen cross-host reply thread triggers immediate syncPeerMessages')
  assert.ok(posts.some(p => Array.isArray(p.flows) && p.flows[0]?.id === 'msg_000000000001'), 'synced cross-host flow posted to local panel')
  live.stop()
})
