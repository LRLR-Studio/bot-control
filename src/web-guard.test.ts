// 0.11.0: who gets in when the device list is
// missing, unreadable or mistyped, what leaves in live posts and answers, open streams checked again, a
// page that does not read, a body that never ends, unknown requests. All on 127.0.0.1 with free ports,
// made-up names and a plain fake `orca`; networkInterfaces is emptied so no real stream or scan starts.
import { VIEW } from './two-projects.ts'
import { putLayout, webFor } from './no-agy.ts'
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
os.networkInterfaces = (() => ({})) as any; syncBuiltinESMExports()
const main: any = await import('./worker.mjs')
const { COOKIE, CSRF_HEADER, createWebServer, identityFrom }: any = await import('./web.mjs')
const web: any = await import('./web.mjs')

const DNS = 'den-desktop.example.ts.net', OWNER = 'sam@example.com'
const node = (name: string, ip: string, user = 1) => ({ UserID: user, DNSName: name + '.example.ts.net.', TailscaleIPs: [ip] })
const STATUS = { Self: node('den-desktop', '100.64.0.1'), User: { 1: { LoginName: OWNER }, 2: { LoginName: 'friend@example.com' } },
  Peer: { m: node('travel-laptop', '100.64.0.5'), i: node('phone7', '100.64.0.2'), a: node('tablet', '100.64.0.4'), s: node('old-phone', '100.64.0.6') } }
const ID = identityFrom(STATUS)
const IP: Record<string, string> = { 'den-desktop': '100.64.0.1', 'travel-laptop': '100.64.0.5', phone7: '100.64.0.2', 'tablet': '100.64.0.4', 'old-phone': '100.64.0.6' }
const H = (ip: string, x = {}) => ({ host: DNS, 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, 'tailscale-user-login': OWNER, ...x })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const until = async (f: () => any, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(20) } return false }
const get = (port: number, path: string, headers: any): Promise<any> => new Promise(r => { http.get({ host: '127.0.0.1', port, path, headers, agent: false }, q => { let b = ''; q.on('data', c => b += c); q.on('end', () => r({ c: q.statusCode, h: q.headers, b })) }).on('error', (e: any) => r({ c: e.code })) })
const session = async (port: number, ip = IP.phone7) => { const r = await get(port, '/api/session', H(ip)); assert.equal(r.c, 200, r.b); return { cookie: r.h['set-cookie'][0].split(';')[0], csrf: JSON.parse(r.b).csrf } }
const post = (port: number, s: any, name: any, ip = IP.phone7): Promise<any> => new Promise((r, j) => { const q = http.request({ host: '127.0.0.1', port, path: '/api/request', method: 'POST', agent: false, headers: H(ip, { origin: 'https://' + DNS, cookie: s.cookie, [CSRF_HEADER]: s.csrf, 'content-type': 'application/json' }) }, a => { let b = ''; a.on('data', c => b += c); a.on('end', () => r({ c: a.statusCode, b })) }); q.on('error', j); q.end(JSON.stringify({ name, input: {} })) })
const events = async (port: number, s: any, ip = IP.phone7) => {
  const o = { got: '', ended: false, res: null as any }
  o.res = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/events', headers: H(ip, { cookie: s.cookie }) as any, agent: false }, r))
  o.res.setEncoding('utf8'); o.res.on('data', (c: string) => o.got += c); o.res.on('end', () => o.ended = true); o.res.on('close', () => o.ended = true); o.res.on('error', () => o.ended = true)
  return o
}
const who = async (port: number) => { const o: any = {}; for (const [n, ip] of Object.entries(IP)) o[n] = (await get(port, '/api/session', H(ip))).c; return o }
const NONE = { 'den-desktop': 403, 'travel-laptop': 403, phone7: 403, 'tablet': 403, 'old-phone': 403 }
const THREE = { 'den-desktop': 200, 'travel-laptop': 200, phone7: 200, 'tablet': 403, 'old-phone': 403 }

// ---- The worker with a fake orca; devices: who the layout file lets in ----
async function worker(devices: any, { storage = {} as any, deps = {} as any, broken = null as any } = {}) {
  const servers: any[] = [], warns: string[] = []
  let ev: any = () => {}
  broken === null ? webFor(devices) : putLayout(broken)
  const timers = new Set<any>(), handlers: any = {}
  const prev = { ...main.webDeps }, warn = console.warn
  console.warn = (...a: any[]) => { warns.push(a.join(' ')) }
  Object.assign(main.webDeps, { port: 0, identity: async () => ID, peer: async () => 'other', here: () => true, every: (f: any) => { timers.add(f); return () => timers.delete(f) }, onServer: (s: any) => servers.push(s), ...deps })
  main.default({ panels: { handle(n: string, f: any) { handlers[n] = f }, post() {} }, events: { on: (_: string, f: any) => { ev = f } },
    storage: { get: async (k: string) => storage[k] ?? null, set: async () => {}, keys: async () => ['answers', ...Object.keys(storage)] },
    settings: { get: async () => null, onDidChange() {} } })
  await wait(150)
  // put: another file, seen with the next event of a bot; list: the devices in it.
  const put = async (v: any) => { putLayout(v); ev({}); await wait(150) }
  return { servers, warns, timers, ask: (n: string) => handlers[n]({}, { signal: new AbortController().signal }), emit: (p: any) => ev(p), put, list: (d: any) => put({ web: { on: true, devices: typeof d === 'string' ? d.split(',').map(x => x.trim()) : d } }),
    get srv() { return servers.at(-1) }, get port() { return servers.at(-1)?.server.address()?.port },
    stop: async () => { await main.deactivate(); Object.assign(main.webDeps, prev); console.warn = warn; putLayout(null) } }
}

test('device list: the three on it get in, two others of the same user do not; an empty list lets nobody in', async () => {
  const w = await worker('den-desktop, travel-laptop, phone7')
  try {
    assert.deepEqual(await who(w.port), THREE)
    for (const empty of ['', '  , ', undefined, []]) { await w.list(empty); assert.deepEqual(await who(w.port), NONE, JSON.stringify(empty)) }
    assert.match(w.warns.join('\n'), /no device is listed/)
  } finally { await w.stop() }
})

const ON = (devices: string[]) => ({ v: 1, web: { on: true, devices } })
test('a layout file that cannot be read, or an odd web in it, closes the view at once and is on again when it is put right', async () => {
  const w = await worker('phone7')
  try {
    for (const bad of ['{ "web": { "on": true, "devices": ["phone7"]', '[]', '', { web: true }, { web: null }, { web: [] }, { web: {} }, { web: { on: 'true', devices: ['phone7'] } }, { web: { on: 1, devices: ['phone7'] } },
      { web: { on: true, devices: 'phone7' } }, { web: { on: true, devices: null } }, { web: { on: true, devices: ['phone7', 7] } }, { web: { on: false, devices: ['phone7'] } }, { v: 1 }, null]) {
      const name = JSON.stringify(bad), srv = w.srv, s = await session(w.port), e = await events(w.port, s)
      assert.equal(e.res.statusCode, 200, name); await w.put(bad)
      assert.equal(await until(() => e.ended), true, name + ': the open page is ended'); assert.equal(srv.server.listening, false, name)
      await w.put(ON(['phone7'])); assert.equal((await who(w.port)).phone7, 200, name)
    }
  } finally { await w.stop() }
})

test('a device taken out of the file, or the whole of web, is refused by the very next request, before anything else looked', async () => {
  const w = await worker('phone7, den-desktop')
  try {
    const gone = await events(w.port, await session(w.port))
    putLayout(ON(['den-desktop']))
    assert.equal((await get(w.port, '/api/session', H(IP.phone7))).c, 403); assert.equal((await get(w.port, '/api/session', H(IP['den-desktop']))).c, 200)
    assert.equal(await until(() => gone.ended), true, 'its open page is ended')
    const port = w.port, srv = w.srv; putLayout('{')
    const r = await get(port, '/api/session', H(IP['den-desktop'])); assert.notEqual(r.c, 200)
    assert.equal(await until(() => !srv.server.listening), true, 'and with a file that is broken the view stops')
  } finally { await w.stop() }
})

test('a new worker with a broken file starts no view, though the last good text it kept turns it on; the map keeps that text', async () => {
  const text = JSON.stringify({ projects: [{ id: 'shop', name: 'Shop' }], ...ON(['phone7']) }), asked: string[] = []
  const w = await worker('phone7', { broken: '{ "web"', storage: { lastLayout: { text, from: '', seats: '' } }, deps: { identity: async () => { asked.push('tailscale'); return ID }, peer: async () => { asked.push('lsof'); return 'other' }, address: async () => { asked.push('serve'); return '' } } })
  try {
    assert.deepEqual([w.servers.length, w.timers.size, asked], [0, 0, []])
    assert.deepEqual(await w.ask('webState'), { ok: false, reason: 'off' }); assert.deepEqual((await w.ask('prefs')).web, false); assert.deepEqual(asked, [])
    assert.deepEqual((await w.ask('art')).rev.length, 12, 'the kept text is in use for the map')
    await w.put(text); assert.equal((await who(w.port)).phone7, 200); assert.equal((await w.ask('prefs')).web, true)
  } finally { await w.stop() }
})

test('device list: mistyped names let nobody in; beside good ones they are ignored and reported by place, not by text', async () => {
  const w = await worker('100.64.0.2')
  try {
    for (const bad of ['100.64.0.2', '샘전화기', 'phone_7', 'phone7.example-other.ts.net', 'phone7.example.ts.net.evil.example', 'phone9', '*', 'fd7a:115c::1', 'phone 7']) {
      await w.list([bad]); assert.deepEqual(await who(w.port), NONE, String(bad))
    }
    w.warns.length = 0
    await w.list('phone7, 샘전화기, 100.64.0.4, phone9, tablet.example-other.ts.net')
    assert.deepEqual(await who(w.port), { ...NONE, phone7: 200 })
    const log = w.warns.join('\n')
    assert.match(log, /entry 2, 3 of .* not a device name/); assert.match(log, /entry 4 of .* matches no device/); assert.match(log, /entry 5 of .* matches no device/)
    assert.ok(!/샘|100\.64|example/.test(log), log)
    // The full name in this tailnet is fine, with or without its last dot and in any case.
    for (const ok of ['Phone7.example.ts.net', 'phone7.example.ts.net.', 'PHONE7']) { await w.list(ok); assert.deepEqual(await who(w.port), { ...NONE, phone7: 200 }, ok) }
  } finally { await w.stop() }
  // No list given to the server at all: closed too.
  const srv = createWebServer({ port: 0, identity: async () => ID, peer: async () => 'other' }), { port } = await srv.listen()
  try { assert.deepEqual(await who(port), NONE) } finally { await srv.close() }
})

// ---- What leaves ----
// Names as Orca makes them: a pane's key holds the ids of the session it shows; a prompt without an id of its own
// is named after its session (prompts.mjs).
const SESSION_IDS = ['11111111-aaaa-4bbb-8ccc-000000000001', '11111111-aaaa-4bbb-8ccc-000000000002', '11111111-aaaa-4bbb-8ccc-000000000003', '11111111-aaaa-4bbb-8ccc-000000000004', '11111111-aaaa-4bbb-8ccc-000000000005']
const paneOf = (i: number, j = i) => `structured-agent-session-${SESSION_IDS[i]}:${SESSION_IDS[j]}`
const PANE = paneOf(0, 3), OTHER_PANE = paneOf(4)
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const SECRET = ['PRIVATE TERMINAL TITLE', 'sess-123', '/Users/x', 'private/project', 'tok-home-raw', 'tok-chat-raw', 'sess-raw-9', 'folder-slug', 'roster-key', 'team-key', 'SECRET EXTRA', 'inbox-from']
const SNAP = () => ({
  schema: 2, layout: VIEW, at: 5, bots: ['b1'], meta: { b1: { id: 'b1', name: 'HARBOR-BOAT-REPAIRS', display: 'Boat Repairs', project: 'harbor', group: 'docks', place: 'docks', role: 'member', side: null, icon: 'ticket', remote: false, order: 1, folder: 'folder-slug', teamKey: 'team-key', rosterKey: 'roster-key' } },
  icons: { b1: 'ticket' }, inbox: { from: 'inbox-from' }, somethingNew: 'SECRET EXTRA',
  home: { b1: 'tok-home-raw' }, chats: { b1: [['tok-home-raw', 'Home', true, 1], ['tok-chat-raw', 'Crash fix', false, 2]] }, busyChats: { b1: ['tok-chat-raw', 'sess-raw-9'] },
  panes: [['b1', PANE, true, 'Crash fix', 'tok-chat-raw'], ['b1', paneOf(1), true, 'PRIVATE TERMINAL TITLE'], ['b1', paneOf(2), false, '']],
  items: [['b1', 7, 'needs_you', 'Title', 'Q?', 'tok-chat-raw', { uid: 'u7' }]], flows: [{ id: 'p:' + SESSION_IDS[0] + ':1760000000000', a: 'ME', b: 'b1', kind: 4, time: 1, title: 'Prompt' }, { id: 'msg_1', a: 'b1', b: 'b2', kind: 2, time: 2, title: 'Handoff' }], workers: [], warnings: [], answer: 'send',
  source: { name: 'this Orca', origin: 'local', note: '', secret: 'SECRET EXTRA' }, live: { mode: 'files', label: 'Live', reason: 'watch failed: /Users/x/Library/Application Support/orca/a.db: gone', extra: 'SECRET EXTRA' },
  lastError: '"orca worktree ps" exit=1 · cannot open \'/Users/x/Library/Application Support/private/project\'', version: '0.11.0'
})
async function serve(opts: any = {}) {
  const calls: string[] = [], snap = SNAP(), logs: string[] = []
  const handlers: any = { status: async () => ({ source: snap.source, lastError: snap.lastError, live: snap.live, version: '0.11.0', extra: 'SECRET EXTRA' }), snapshot: async () => snap, saved: async () => ({ ...snap, savedAt: 5, v: 6 }), messages: async () => ({ changed: true, flows: snap.flows, items: snap.items, asks: [{ body: 'SECRET EXTRA' }] }),
    usage: async () => ({ v: 1, at: 1, from24h: 1, hour0: 1, from7d: 1, models: [{ id: 'm', provider: 'claude', hours: [], days: [], path: '/Users/x' }], agents: [{ bot: 'b1', today: [], week: [], chat: 1, worker: 1, models: {}, session: 'sess-123' }], totals: {}, plans: {}, limits: [{ provider: 'claude', window: 'weekly', used: 1, left: 99, at: 1, stale: false, account: 'SECRET EXTRA' }], credit: { used: 1, limit: 2, dbs: 'SECRET EXTRA' }, sources: { claude: 1, files: 'SECRET EXTRA' } }) }
  handlers.art = async () => ({ rev: 'r1', art: { shared: { type: 'image/png', data: 'AAAA', file: '/Users/x/all.png', extra: 'SECRET EXTRA' } }, dir: '/Users/x' })
  for (const n of ['answer', 'answerUndo', 'answers', 'openChat', 'openItem', 'openWorker', 'settings', 'setPrefs', 'setLayout', 'copyGuide', 'panelCommand', 'notifications.show', 'statusBar.update', 'anythingNew']) handlers[n] = async () => { calls.push(n); return { ok: true } }
  const srv = createWebServer({ port: 0, handlers, identity: async () => ID, peer: async () => 'other', devices: () => ['phone7'], info: () => ({ version: '0.11.0', live: snap.live }), log: (m: string) => logs.push(m), ...opts })
  const { port } = await srv.listen()
  return { srv, port, calls, snap, logs }
}

test('live posts: a bot\'s pane gives its key and state only; any other pane an empty signal', async () => {
  const t = await serve()
  try {
    const s = await session(t.port), e = await events(t.port, s)
    await post(t.port, s, 'snapshot')
    const full = (paneKey: string) => ({ workspaceId: 'w1', workspaceListId: 'repo1::/Users/x/private/project', paneKey, title: 'PRIVATE TERMINAL TITLE', state: 'working', receivedAt: 1, sessionId: 'sess-123' })
    const name = JSON.parse((await post(t.port, s, 'snapshot')).b).panes[0][1]
    e.got = ''
    t.srv.broadcast('orca', { event: 'agent.status.changed', payload: full(PANE) })
    t.srv.broadcast('orca', { event: 'agent.status.changed', payload: full(OTHER_PANE) })
    t.srv.broadcast('orca', { event: 'agent.status.changed', payload: { ...full(PANE), state: '/Users/x' } })
    t.srv.broadcast('orca', { event: 'something.else', payload: full(PANE) })
    t.srv.broadcast('other', full(PANE))
    await wait(100)
    const seen = e.got.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)))
    assert.deepEqual(seen, [{ event: 'agent.status.changed', payload: { paneKey: name, state: 'working' } }, { event: 'agent.status.changed', payload: null }, { event: 'agent.status.changed', payload: { paneKey: name, state: '' } }])
  } finally { await t.srv.close() }
})

test('live posts: the worker\'s own agent event leaves no title, session or folder', async () => {
  const w = await worker('phone7')
  try {
    const s = await session(w.port), e = await events(w.port, s)
    w.emit({ workspaceId: 'w1', workspaceListId: 'repo1::/Users/x/private/project', paneKey: OTHER_PANE, title: 'PRIVATE TERMINAL TITLE', state: 'working', receivedAt: 1, sessionId: 'sess-123' })
    assert.equal(await until(() => e.got.includes('event: orca')), true)
    for (const x of [...SECRET, OTHER_PANE, 'w1']) assert.ok(!e.got.includes(x), x)
  } finally { await w.stop() }
})

test('answers: fields the page does not use, raw chat tokens, session ids, terminal titles and folders stay here; the worker\'s data is not changed', async () => {
  const t = await serve()
  try {
    const s = await session(t.port), before = JSON.stringify(t.snap), e = await events(t.port, s), out: any = {}
    for (const n of ['status', 'snapshot', 'saved', 'messages', 'usage']) { const r = await post(t.port, s, n); assert.equal(r.c, 200, n); for (const x of SECRET) assert.ok(!r.b.includes(x), n + ' leaks ' + x); out[n] = JSON.parse(r.b) }
    t.srv.broadcast('live', { items: t.snap.items, busyChats: t.snap.busyChats, home: t.snap.home, chats: t.snap.chats, unlinked: [['ctx_1', 'b1', 1]], mode: 'files', label: 'Live', reason: 'x /Users/x/private/project', somethingNew: 'SECRET EXTRA' })
    await wait(80)
    for (const x of SECRET) assert.ok(!e.got.includes(x), 'live leaks ' + x)
    assert.equal(JSON.stringify(t.snap), before)
    // What the page draws from is still there, and tokens still match each other.
    const p = out.snapshot
    assert.deepEqual(p.panes.map((x: any) => [x[0], ...x.slice(2, 4)]), [['b1', true, 'Crash fix'], ['b1', true, 'Agent'], ['b1', false, '']]); assert.equal(new Set(p.panes.map((x: any) => x[1])).size, 3)
    assert.equal(p.panes[0][4], p.chats.b1[1][0], 'the pane names its chat by the page\'s own name for it'); assert.equal(p.panes[1].length, 4)
    assert.equal(p.home.b1, p.chats.b1[0][0]); assert.equal(p.busyChats.b1[0], p.chats.b1[1][0]); assert.equal(p.items[0][5], p.chats.b1[1][0]); assert.equal(p.busyChats.b1.length, 2)
    const live = JSON.parse(e.got.split('event: live\ndata: ')[1].split('\n')[0])
    assert.deepEqual(live.busyChats, p.busyChats); assert.deepEqual(live.items, p.items); assert.deepEqual([live.home, live.chats, live.unlinked], [p.home, p.chats, [['ctx_1', 'b1', 1]]])
    assert.equal(p.meta.b1.display, 'Boat Repairs'); assert.match(p.lastError, /orca worktree ps/); assert.deepEqual(out.messages.changed, true)
    assert.deepEqual(t.logs.filter(l => /held back/.test(l)).sort(), ['Web: a new live field is held back (somethingNew)', 'Web: a new snapshot field is held back (somethingNew)'])
  } finally { await t.srv.close() }
})

// ---- Read-only ----
test('read-only: every request that is not on the read list is 403 and never reaches the worker, known or not', async () => {
  const t = await serve()
  try {
    const s = await session(t.port)
    for (const n of ['answer', 'answerUndo', 'answers', 'openChat', 'openItem', 'openWorker', 'settings', 'setPrefs', 'setLayout', 'copyGuide', 'panelCommand', 'notifications.show', 'statusBar.update', 'anythingNew', 'Snapshot', 'snapshot ', 'constructor', '__proto__', 'toString', '', 5, null, ['snapshot'], { a: 1 }])
      { const r = await post(t.port, s, n); assert.equal(r.c, 403, JSON.stringify(n)); assert.equal(JSON.parse(r.b).error, 'read_only') }
    assert.deepEqual(t.calls, [])
    assert.deepEqual(web.READ_REQUESTS, ['status', 'snapshot', 'messages', 'usage', 'usageBot', 'saved', 'art', 'plans'], 'a new one is a decision: see AGENTS.md')
    const page = readFileSync(new URL('./web.js', import.meta.url), 'utf8').match(/READS = new Set\((\[[^\]]+\])\)/)![1]
    assert.deepEqual(JSON.parse(page.replace(/'/g, '"')), web.READ_REQUESTS, 'the page asks for just these')
  } finally { await t.srv.close() }
})

test('the pictures of the layout: their kind and bytes go out, not where they lie', async () => {
  const t = await serve()
  try { const r = await post(t.port, await session(t.port), 'art'); assert.deepEqual(JSON.parse(r.b), { rev: 'r1', art: { shared: { type: 'image/png', data: 'AAAA' } } }) } finally { await t.srv.close() }
})

// ---- Open streams ----
test('open streams: a beat the page can see; a device, user or session that no longer passes is ended at the beat', async () => {
  let id: any = ID
  const t = await serve({ beatMs: 150, identity: async () => id, devices: () => ['phone7', 'den-desktop'] })
  try {
    const s = await session(t.port), phone = await events(t.port, s), mac = await events(t.port, s, IP['den-desktop'])
    assert.equal(await until(() => phone.got.split('event: ping').length > 3, 2000), true, 'beats arrive')
    assert.equal(phone.ended, false)
    const { i: _gone, ...Peer } = STATUS.Peer
    id = identityFrom({ ...STATUS, Peer })
    assert.equal(await until(() => phone.ended, 2000), true, 'the removed phone is ended')
    assert.match(phone.got, /event: bye\ndata: \{"reason":"access"\}/)
    assert.equal(mac.ended, false); assert.equal(t.srv.clients, 1)
    id = null
    assert.equal(await until(() => mac.ended, 2000), true, 'no identity: nobody stays')
  } finally { await t.srv.close() }
})

test('open streams: a page that does not read is ended once too much waits for it; one that reads stays', async () => {
  const t = await serve({ maxBacklog: 1024 * 1024 })
  try {
    const s = await session(t.port), ok = await events(t.port, s)
    const sock = net.connect(t.port, '127.0.0.1'); sock.on('error', () => {})
    sock.write(['GET /api/events HTTP/1.1', ...Object.entries(H(IP.phone7, { cookie: s.cookie })).map(([k, v]) => k + ': ' + v), '', ''].join('\r\n'))
    assert.equal(await until(() => t.srv.clients === 2), true)
    sock.pause()
    const mode = 'x'.repeat(200000)
    for (let i = 0; i < 60; i++) { t.srv.broadcast('live', { mode }); await wait(5) }
    assert.equal(t.srv.clients, 1); assert.equal(ok.ended, false)
    sock.destroy()
  } finally { await t.srv.close() }
})

test('a body that never ends is cut off', async () => {
  const t = await serve({ bodyMs: 300 })
  try {
    const s = await session(t.port), sock = net.connect(t.port, '127.0.0.1')
    let got = '', closed = false
    sock.on('data', d => got += d); sock.on('close', () => closed = true); sock.on('error', () => {})
    sock.write(['POST /api/request HTTP/1.1', ...Object.entries(H(IP.phone7, { cookie: s.cookie, [CSRF_HEADER]: s.csrf, 'content-type': 'application/json', 'content-length': '500' })).map(([k, v]) => k + ': ' + v), '', '{"name":'].join('\r\n'))
    const cut = await until(() => closed, 2500); sock.destroy()
    assert.equal(cut, true); assert.match(got, /^HTTP\/1\.1 408/)
    assert.equal((await post(t.port, s, 'status')).c, 200)
  } finally { await t.srv.close() }
})

// ---- Answers given in Orca (0.10.4) ----
test('answers in the snapshot and in live posts: phase and choice only; no message id, CLI words, raw answer id or anything new; a wrong shape sends nothing', async () => {
  const t = await serve()
  const row = { id: 'raw-answer-id', bot: 'b1', number: 7, q: 'Q?', label: 'Yes', phase: 'failed', at: 9, reason: 'send_failed', detail: 'SECRET EXTRA /Users/x', messageId: 'sess-123', extra: 'SECRET EXTRA' }
  const list = [row, { ...row, id: 'raw-2', number: 8, phase: 'sent', reason: 'SECRET EXTRA' }, { ...row, phase: 'SECRET EXTRA' }, null, 'x']
  ;(t.snap as any).answers = { rev: 5, list, extra: 'SECRET EXTRA' }
  try {
    const s = await session(t.port), e = await events(t.port, s), r = await post(t.port, s, 'snapshot')
    const a = JSON.parse(r.b).answers
    assert.deepEqual(a.list.map((x: any) => Object.keys(x).sort()), [0, 1].map(() => ['at', 'bot', 'id', 'label', 'number', 'phase', 'q', 'reason']))
    assert.equal(a.rev, 5); assert.equal(a.list[1].reason, 'send_failed'); assert.notEqual(a.list[0].id, a.list[1].id)
    t.srv.broadcast('live', { answers: { rev: 5, list } }); t.srv.broadcast('live', { answers: 'SECRET EXTRA' }); await wait(80)
    assert.deepEqual(JSON.parse(e.got.split('event: live\ndata: ')[1].split('\n')[0]).answers, a, 'the same names in both')
    for (const x of [...SECRET, 'raw-answer-id', 'raw-2']) assert.ok(!r.b.includes(x) && !e.got.includes(x), x)
  } finally { await t.srv.close() }
})

test('the worker sends the state of answers to open pages as to the panel; the page gets a renamed bot\'s old name', async () => {
  const w = await worker('phone7')
  try {
    const s = await session(w.port), e = await events(w.port, s)
    for (const n of ['answer', 'answerUndo', 'answers']) assert.equal((await post(w.port, s, n)).c, 403, n)
    w.srv.broadcast('live', { meta: { b1: { id: 'b1', name: 'MEADOW-HARVEST', project: 'meadow', group: 'seeds', folder: 'harvest-home', aliases: ['MEADOW-OLD-HARVEST'] } } }); await wait(80)
    const m = JSON.parse(e.got.split('event: live\ndata: ').at(-1)!.split('\n')[0]).meta.b1
    assert.deepEqual(m, { id: 'b1', name: 'MEADOW-HARVEST', project: 'meadow', group: 'seeds', aliases: ['MEADOW-OLD-HARVEST'] })
  } finally { await w.stop() }
})

// ---- The second check ----
test('session ids: none in any answer or live post, in pane keys, prompt ids or events; the names still match each other', async () => {
  const t = await serve()
  try {
    const s = await session(t.port), e = await events(t.port, s), out: any = {}, before = JSON.stringify(t.snap)
    for (const n of ['status', 'snapshot', 'saved', 'messages', 'usage']) { const r = await post(t.port, s, n); out[n] = JSON.parse(r.b); assert.deepEqual(r.b.match(UUID), null, n) }
    t.srv.broadcast('live', { items: t.snap.items, flows: t.snap.flows, busyChats: t.snap.busyChats, mode: 'files', label: 'Live' })
    for (const k of [PANE, OTHER_PANE]) t.srv.broadcast('orca', { event: 'agent.status.changed', payload: { paneKey: k, state: 'working', sessionId: SESSION_IDS[0] } })
    assert.equal(await until(() => e.got.split('event: orca').length === 3), true)
    assert.deepEqual(e.got.match(UUID), null, 'live')
    const got = e.got.split('\n\n').map(f => [/^event: (.*)$/m.exec(f)?.[1], JSON.parse(/^data: (.*)$/m.exec(f)?.[1] || 'null')])
    assert.equal(got.find(g => g[0] === 'orca')![1].payload.paneKey, out.snapshot.panes[0][1], 'the event names the pane the page has')
    assert.equal(got.filter(g => g[0] === 'orca')[1][1].payload, null)
    assert.deepEqual(out.saved.panes, out.snapshot.panes)
    assert.deepEqual(got.find(g => g[0] === 'live')![1].flows, out.snapshot.flows); assert.deepEqual(out.messages.flows, out.snapshot.flows)
    assert.match(out.snapshot.flows[0].id, /^p:w/); assert.equal(out.snapshot.flows[1].id, 'msg_1')
    assert.equal(JSON.stringify(t.snap), before, 'the worker\'s own data is not changed')
  } finally { await t.srv.close() }
})

test('all places taken: a device\'s new page ends its own oldest one and no other device\'s; a device with none is told "busy"', async () => {
  const t = await serve({ maxClients: 3, devices: () => ['phone7', 'den-desktop', 'travel-laptop'] })
  try {
    const M = IP['den-desktop'], B = IP['travel-laptop'], phone = await session(t.port), mac = await session(t.port, M), book = await session(t.port, B)
    const m1 = await events(t.port, mac, M), p1 = await events(t.port, phone), p2 = await events(t.port, phone)
    const p3 = await events(t.port, phone)
    assert.equal(p3.res.statusCode, 200)
    assert.equal(await until(() => p1.ended), true); assert.match(p1.got, /event: bye\ndata: \{"reason":"replaced"\}/)
    assert.deepEqual([m1.ended, p2.ended, p3.ended, t.srv.clients], [false, false, false, 3])
    const no = await events(t.port, book, B)
    assert.equal(no.res.statusCode, 503); assert.deepEqual([m1.ended, p2.ended, p3.ended], [false, false, false])
    const busy = async (ip: string) => JSON.parse((await get(t.port, '/api/session', H(ip))).b).busy
    assert.deepEqual([await busy(B), await busy(M), await busy(IP.phone7)], [true, undefined, undefined])
    m1.res.destroy(); await wait(50)
    assert.equal(await busy(B), undefined); assert.equal((await events(t.port, book, B)).res.statusCode, 200)
  } finally { await t.srv.close() }
})

test('switched off while it still waits for the port: no server and no keep-alive timer is left; the same when Orca stops the plugin', async () => {
  for (const how of ['off', 'deactivate']) {
    const hold = net.createServer(); await new Promise<void>(r => hold.listen(0, '127.0.0.1', () => r()))
    const port = (hold.address() as any).port, prev = { ...main.webDeps }, timers = new Set<any>()
    const w = await worker('phone7', { deps: { port, every: (f: any) => { timers.add(f); return () => timers.delete(f) } } })
    try {
      assert.equal(w.servers.length, 0, 'still waiting')
      const done = how === 'off' ? w.put(null) : main.deactivate()
      await wait(30); await new Promise<void>(r => hold.close(() => r()))
      await done; await wait(500)
      assert.equal(timers.size, 0, how); for (const s of w.servers) assert.equal(s.server.listening, false)
    } finally { await w.stop(); Object.assign(main.webDeps, prev) }
  }
})

test('no strict-transport-security: the browser keeps no rule about this name after the view is gone', async () => {
  const t = await serve()
  try { for (const p of ['/', '/web.js', '/api/session', '/nothing']) assert.equal((await get(t.port, p, H(IP.phone7))).h['strict-transport-security'], undefined, p) } finally { await t.srv.close() }
})

test('prompts turned off: the browser view gets none, also not out of a map saved before; unreadable choices count as off', async () => {
  const SECRET = 'water the plants', map = { schema: 2, layout: VIEW, at: 1, bots: ['b1'], meta: {}, items: [], workers: [], flows: [{ id: 'p:1', a: 'ME', b: 'b1', kind: 4, time: 1, title: SECRET, body: SECRET }, { id: 'msg_1', a: 'b1', b: 'b1', kind: 2, time: 1, title: 'Hello' }], promptsAvailable: true }
  for (const [prompts, seen] of [['on', true], ['off', false], ['maybe', false]] as any) {
    const w = await worker('phone7', { storage: { lastSnapshot: map, 'prefs:v1': { v: 1, usage: 'off', prompts } } })
    try {
      const s = await session(w.port), r = await post(w.port, s, 'saved'); assert.equal(r.c, 200); assert.equal(r.b.includes(SECRET), seen, prompts); assert.ok(r.b.includes('Hello'))
      assert.equal((await post(w.port, s, 'setPrefs')).c, 403)
    } finally { await w.stop() }
  }
})

const postInput = (port: number, s: any, name: any, input: any = {}, ip = IP.phone7): Promise<any> => new Promise((r, j) => { const q = http.request({ host: '127.0.0.1', port, path: '/api/request', method: 'POST', agent: false, headers: H(ip, { origin: 'https://' + DNS, cookie: s.cookie, [CSRF_HEADER]: s.csrf, 'content-type': 'application/json' }) }, a => { let b = ''; a.on('data', c => b += c); a.on('end', () => r({ c: a.statusCode, b })) }); q.on('error', j); q.end(JSON.stringify({ name, input })) })

test('web usageBot: off by default (403 before handler), opt-in minimizes to anonymous labels and rate-limits', async () => {
  let called = 0
  const rawDetail = {
    bot: 'b1', range: '24h', at: 1, from24h: 0, hour0: 0, from7d: 0,
    total: 300, grandTotal: 600, share: 0.5,
    split: { chat: 150, worker: 100, unmatched: 50 },
    totals: [200, 100, 0, 0], hours: [], days: [], byAgent: [], models: [],
    chats: [
      { title: 'Home', home: true, deleted: false, token: 'raw-home-tok', agents: ['claude'], models: [{ id: 'claude-opus-5-6', tokens: 100 }], tokens: 100, u: [70, 30, 0, 0], lastAt: 10 },
      { title: 'Secret past chat title', home: false, deleted: true, token: 'raw-side-tok', agents: ['claude'], models: [{ id: 'claude-opus-5-6', tokens: 50 }], tokens: 50, u: [30, 20, 0, 0], lastAt: 9 }
    ],
    workers: [
      { dispatchId: 'ctx_secret_999', bot: 'b1', number: 7, title: 'Private task title', status: 'Completed', startedByChat: 'Secret side chat', estimated: false, agents: ['codex'], models: [{ id: 'gpt-6', tokens: 100 }], tokens: 100, u: [60, 40, 0, 0], lastAt: 8 }
    ],
    unmatched: { tokens: 50, u: [40, 10, 0, 0], sessions: 1, agents: ['claude'], models: [], lastAt: 7 }
  }
  let enabled = false
  const t = await serve({
    allowUsageBot: () => enabled,
    usageBotLimit: 3,
    usageBotWindowMs: 10000,
    handlers: { usageBot: async () => { called++; return structuredClone(rawDetail) } }
  })
  try {
    const s = await session(t.port)
    // Default off: refused at server before worker handler runs!
    const offR = await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '24h' })
    assert.equal(offR.c, 403)
    assert.equal(JSON.parse(offR.b).error, 'usage_details_off')
    assert.equal(called, 0, 'handler never invoked when web.usageDetails is off')

    // Explicitly enabled: minimized to anonymous labels + numbers, no titles, no raw dispatchId, Home alias only
    enabled = true
    const onR = await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '24h' })
    assert.equal(onR.c, 200)
    assert.equal(called, 1)
    for (const leak of ['Secret past chat title', 'Private task title', 'Secret side chat', 'ctx_secret_999', 'raw-home-tok', 'raw-side-tok']) {
      assert.ok(!onR.b.includes(leak), 'web usageBot must not leak ' + leak)
    }
    const j = JSON.parse(onR.b)
    assert.equal(j.chats[0].title, 'Home')
    assert.ok(String(j.chats[0].token).startsWith('w'), 'Home chat keeps aliased token')
    assert.equal(j.chats[1].title, 'Chat 1')
    assert.equal(j.chats[1].token, null, 'side/deleted chat has no token')
    assert.equal(j.workers[0].title, 'Worker 1')
    assert.equal(j.workers[0].dispatchId, null)
    assert.equal(j.workers[0].startedByChat, '')
    assert.equal(j.split.chat + j.split.worker + j.split.unmatched, j.total)

    // Rate limit enforced (#23): limit=3 -> 2nd and 3rd pass, 4th returns 429 rate_limited
    assert.equal((await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '24h' })).c, 200)
    assert.equal((await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '24h' })).c, 200)
    const limR = await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '24h' })
    assert.equal(limR.c, 429)
    assert.equal(JSON.parse(limR.b).error, 'rate_limited')
    assert.equal(called, 3)
  } finally { await t.srv.close() }
})

test('web usageBot mid-flight off, on->off->on generation discard, multi-tab SSE push, and usage read reduction', async () => {
  let enabled = true, gen = 1, delayMs = 200, abortedCount = 0
  const rawDetail = {
    bot: 'b1', range: '7d', at: 1, from24h: 0, hour0: 0, from7d: 0,
    total: 500, grandTotal: 1000, share: 0.5,
    split: { chat: 300, worker: 200, unmatched: 0 },
    totals: [300, 200, 0, 0], hours: [], days: [], byAgent: [], models: [],
    chats: [{ title: 'Home', home: true, deleted: false, token: 'raw-home', agents: ['claude'], models: [], tokens: 300, u: [200, 100, 0, 0], lastAt: 10 }],
    workers: [{ dispatchId: 'ctx_1', bot: 'b1', number: 1, title: 'Secret Task', status: 'Completed', startedByChat: 'Home', estimated: false, agents: ['codex'], models: [], tokens: 200, u: [100, 100, 0, 0], lastAt: 9 }],
    unmatched: { tokens: 0, u: [0, 0, 0, 0], sessions: 0, agents: [], models: [], lastAt: 0 }
  }
  const t = await serve({
    devices: () => ['phone7', 'den-desktop'],
    allowUsageBot: () => enabled,
    usageDetailsGen: () => gen,
    usageBotLimit: 50,
    handlers: {
      usageBot: async (_input: any, { signal }: any) => {
        if (signal) signal.addEventListener('abort', () => { abortedCount++ }, { once: true })
        if (delayMs) await wait(delayMs)
        return structuredClone(rawDetail)
      }
    }
  })
  try {
    const s = await session(t.port)
    // Two open SSE tabs receive immediate usageDetails push when toggled
    const tab1 = await events(t.port, s)
    const tab2 = await events(t.port, s, IP['den-desktop'])
    assert.equal(await until(() => tab1.got.includes('event: hello') && tab2.got.includes('event: hello')), true)

    // 1. Mid-flight ON -> OFF: response MUST be refused with 403 usage_details_off (0 detail bytes sent)
    const req1 = postInput(t.port, s, 'usageBot', { bot: 'b1', range: '7d' })
    await wait(50)
    enabled = false; gen++; t.srv.syncUsageDetails(false)
    const r1 = await req1
    assert.equal(r1.c, 403)
    assert.equal(JSON.parse(r1.b).error, 'usage_details_off')
    assert.ok(!/"total":\d/.test(r1.b), 'mid-flight off must not leak detail body')
    assert.equal(abortedCount, 1, 'in-flight AbortSignal fired immediately')
    assert.equal(await until(() => tab1.got.includes('event: usageDetails') && tab2.got.includes('event: usageDetails')), true, 'both tabs receive immediate SSE invalidation')
    assert.match(tab1.got, /event: usageDetails\ndata: \{"on":false,"gen":\d+\}/)
    assert.match(tab2.got, /event: usageDetails\ndata: \{"on":false,"gen":\d+\}/)

    // 2. Mid-flight ON -> OFF -> ON: first response MUST be discarded even though usageDetails is ON again when it finishes
    enabled = true; gen++; t.srv.syncUsageDetails(true)
    const req2 = postInput(t.port, s, 'usageBot', { bot: 'b1', range: '7d' })
    await wait(50)
    enabled = false; gen++; t.srv.syncUsageDetails(false)
    enabled = true; gen++; t.srv.syncUsageDetails(true)
    const r2 = await req2
    assert.equal(r2.c, 403, 'first response across on->off->on must be discarded')
    assert.equal(JSON.parse(r2.b).error, 'usage_details_off')
    assert.ok(!/"total":\d/.test(r2.b))

    // 3. New request in the fresh ON generation succeeds with minimized payload
    delayMs = 0
    const r3 = await postInput(t.port, s, 'usageBot', { bot: 'b1', range: '7d' })
    assert.equal(r3.c, 200)
    assert.equal(JSON.parse(r3.b).total, 500)
    assert.ok(!r3.b.includes('Secret Task'))

    // 4. Re-fetching /api/session reflects latest usageDetails and usageDetailsGen (for reconnect)
    enabled = false; gen++; t.srv.syncUsageDetails(false)
    const sesAfter = await get(t.port, '/api/session', H(IP.phone7))
    assert.equal(sesAfter.c, 200)
    const sj = JSON.parse(sesAfter.b)
    assert.equal(sj.usageDetails, false)
    assert.ok(Number.isFinite(sj.usageDetailsGen) && sj.usageDetailsGen > 0)
  } finally { await t.srv.close() }
})
