// 0.11.0: the browser view's server (src/web.mjs) and its place in the worker. Every request here goes
// to 127.0.0.1 with headers made up the way Tailscale Serve sets them; nothing reaches Tailscale or
// Orca, no Tailscale setting is read or changed (the identity is a fixed `tailscale status` sample).
import { putLayout, webFor } from './no-agy.ts'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import http from 'node:http'
import net from 'node:net'
import { execFile } from 'node:child_process'
import * as main from './worker.mjs'
import { ACTION_REQUESTS, COOKIE, CSRF_HEADER, SECURITY_HEADERS, cachedIdentity, createWebServer, identityFrom, lsofPeer, parseDevices, webPage } from './web.mjs'
import { readFileSync } from 'node:fs'

const DNS = 'den-desktop.home.example.ts.net'
const OWNER = 'sam@example.com'
const STATUS = {
  Self: { UserID: 1, DNSName: DNS + '.', TailscaleIPs: ['100.64.0.1', 'fd7a:115c:a1e0::1'] },
  User: { 1: { LoginName: OWNER }, 2: { LoginName: 'friend@example.com' } },
  Peer: {
    a: { UserID: 1, DNSName: 'phone7.home.example.ts.net.', TailscaleIPs: ['100.64.0.2'] },
    b: { UserID: 1, DNSName: 'travel-laptop.home.example.ts.net.', TailscaleIPs: ['100.64.0.5'] },
    f: { UserID: 2, DNSName: 'friend-phone.home.example.ts.net.', TailscaleIPs: ['100.64.0.3'] },
    t: { UserID: 1, Tags: ['tag:server'], DNSName: 'build.home.example.ts.net.', TailscaleIPs: ['100.64.0.4'] }
  }
}
const ID = identityFrom(STATUS)
// What Serve sends for the owner's phone: the Host the browser used, https, the login, the phone's address.
const GOOD = { host: DNS, 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.2', 'x-forwarded-host': DNS, 'tailscale-user-login': OWNER, 'tailscale-user-name': 'Sam', 'sec-fetch-site': 'same-origin' }
const ORIGIN = 'https://' + DNS

type Reply = { status: number; headers: http.IncomingHttpHeaders; body: string }
function call(port: number, path: string, { method = 'GET', headers = {} as Record<string, string>, body = '' } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers, agent: false }, res => {
      let data = ''; res.setEncoding('utf8'); res.on('data', c => data += c); res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: data }))
    })
    req.on('error', reject); if (body) req.write(body); req.end()
  })
}
const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
// Also after a test that failed: a server left open keeps this file from ending.
const opened: any[] = []
test.after(() => Promise.all(opened.map(s => s.close())))
async function serve(opts: any = {}) {
  const calls: string[] = [], logs: string[] = []
  const handlers = {
    status: async () => { calls.push('status'); return { version: '0.11.0', live: { mode: 'files' } } },
    snapshot: async (_i: any, ctx: any) => { calls.push('snapshot:' + (ctx?.signal instanceof AbortSignal)); return { at: 1, bots: ['a'] } },
    messages: async () => { calls.push('messages'); return { changed: false } },
    usage: async () => { calls.push('usage'); return { v: 1 } },
    saved: async () => { calls.push('saved'); return null },
    // The worker never hands these to the web server; they are here to prove they are never called.
    answer: async () => { calls.push('answer'); return { ok: true } },
    openChat: async () => { calls.push('openChat'); return { ok: true } },
    copyAnswer: async () => { calls.push('copyAnswer'); return { ok: true, copied: true } }
  }
  const srv = createWebServer({ port: 0, handlers, identity: async () => ID, peer: async () => 'other', devices: () => ['phone7'], log: (m: string) => logs.push(m), info: () => ({ version: '0.11.0' }), ...opts })
  opened.push(srv)
  const { port } = await srv.listen() as any
  return { srv, port, calls, logs }
}
async function session(port: number, extra = {}) {
  const r = await call(port, '/api/session', { headers: { ...GOOD, ...extra } })
  assert.equal(r.status, 200, r.body)
  const cookie = String((r.headers['set-cookie'] || [])[0] || '').split(';')[0]
  return { cookie, csrf: JSON.parse(r.body).csrf as string, raw: r }
}
const post = (port: number, s: { cookie: string; csrf: string }, name: string, headers = {}) =>
  call(port, '/api/request', { method: 'POST', headers: { ...GOOD, origin: ORIGIN, cookie: s.cookie, [CSRF_HEADER]: s.csrf, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ name, input: {} }) })

test('0.11.0 web: the owner on an own device gets the panel page with the bridge before the panel scripts, and strict headers', async () => {
  const { srv, port } = await serve()
  try {
    const r = await call(port, '/', { headers: { ...GOOD, 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } })
    assert.equal(r.status, 200)
    const i = r.body.indexOf('<script src="./web.js"></script>'), j = r.body.indexOf('<script src="./state.js">')
    assert.ok(i > 0 && i < j, 'web.js loads before the panel scripts')
    assert.ok(r.body.includes('<link rel="stylesheet" href="./web.css">'))
    // The page is panel.html itself, nothing else changed.
    assert.equal(r.body.replace('<link rel="stylesheet" href="./web.css"><script src="./web.js"></script>', ''), readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(r.headers[k], v, k)
    assert.ok(String(r.headers['content-security-policy']).includes("frame-ancestors 'none'"))
    assert.equal(r.headers['access-control-allow-origin'], undefined)
    assert.equal(r.headers['cache-control'], 'no-store')
  } finally { await srv.close() }
})

test('0.11.0 web: a different Host (DNS rebinding, the bare address, the short name, a look-alike) is refused', async () => {
  const { srv, port, calls } = await serve()
  try {
    for (const host of ['evil.example', 'evil.example:' + port, '127.0.0.1:' + port, 'localhost:' + port, 'den-desktop', DNS + '.evil.example', 'x' + DNS, DNS.toUpperCase() + 'x', '']) {
      const r = await call(port, '/api/session', { headers: { ...GOOD, host } })
      assert.equal(r.status, 421, host)
      assert.equal(r.headers['set-cookie'], undefined)
    }
    // The name Serve answers on, with or without a port (an https port other than 443).
    assert.equal((await call(port, '/api/session', { headers: { ...GOOD, host: DNS + ':8443' } })).status, 200)
    assert.deepEqual(calls, [])
  } finally { await srv.close() }
})

test('0.11.0 web: identity: no Tailscale headers, another user, another user\'s or a tagged or unknown device, funnel, plain http, a device off the list are refused', async () => {
  let allow: string[] = ['phone7']
  const { srv, port, logs } = await serve({ devices: () => allow })
  try {
    const cases: [string, Record<string, string | undefined>, number, string][] = [
      ['no login header', { 'tailscale-user-login': undefined }, 403, 'no_user'],
      ['another user', { 'tailscale-user-login': 'friend@example.com', 'x-forwarded-for': '100.64.0.3' }, 403, 'user'],
      ['owner login from another user\'s device', { 'x-forwarded-for': '100.64.0.3' }, 403, 'device'],
      ['a tagged device', { 'x-forwarded-for': '100.64.0.4' }, 403, 'device'],
      ['an address not in the tailnet', { 'x-forwarded-for': '203.0.113.9' }, 403, 'device'],
      ['no forwarded address', { 'x-forwarded-for': undefined }, 403, 'address'],
      ...['100.64.0.2, 1.2.3.4', '1.2.3.4, 100.64.0.2', '100.64.0.2, 100.64.0.2', '100.64.0.2,', ',100.64.0.2', '100.64.0.2 100.64.0.2', '', ' ', ',', 'unknown', '100.64.0.2:443', '100.64.0', '100.64.0.02', '[100.64.0.2]', '100.64.0.2;x', '*']
        .map((v): [string, Record<string, string>, number, string] => ['forwarded address ' + JSON.stringify(v), { 'x-forwarded-for': v }, 403, 'address']),
      ['funnel traffic', { 'tailscale-funnel-request': '?1' }, 403, 'funnel'],
      ['plain http', { 'x-forwarded-proto': 'http' }, 403, 'proto'],
      ['no forwarded proto', { 'x-forwarded-proto': undefined }, 403, 'proto']
    ]
    for (const [name, change, code, reason] of cases) {
      const h: any = { ...GOOD, ...change }; for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k]
      const r = await call(port, '/api/session', { headers: h })
      assert.equal(r.status, code, name)
      assert.equal(JSON.parse(r.body).error, reason, name)
      assert.equal(r.headers['set-cookie'], undefined, name)
    }
    // Login compares without case; only listed devices of the owner get in.
    assert.equal((await call(port, '/api/session', { headers: { ...GOOD, 'tailscale-user-login': OWNER.toUpperCase() } })).status, 200)
    allow = ['travel-laptop']
    assert.equal((await call(port, '/api/session', { headers: GOOD })).status, 403)
    assert.equal((await call(port, '/api/session', { headers: { ...GOOD, 'x-forwarded-for': '100.64.0.5' } })).status, 200)
    // Each reason is logged once, by name only: no login, address or header value.
    assert.ok(logs.length >= 5 && logs.every(l => /^Web: refused a request \([a-z_]+\) \/api\/session$/.test(l)), logs.join('\n'))
    assert.ok(!logs.join(' ').includes('friend') && !logs.join(' ').includes('100.64'))
  } finally { await srv.close() }
})

test('0.11.0 web: with no readable Tailscale identity everything is refused', async () => {
  const { srv, port } = await serve({ identity: async () => null })
  try {
    assert.equal((await call(port, '/', { headers: GOOD })).status, 503)
    assert.equal((await call(port, '/api/session', { headers: GOOD })).status, 503)
  } finally { await srv.close() }
  assert.equal(identityFrom({ Self: { UserID: 1, DNSName: DNS + '.', Tags: ['tag:x'], TailscaleIPs: [] }, User: { 1: { LoginName: OWNER } } }), null, 'a tagged Mac has no owner')
  assert.equal(identityFrom({ Self: { UserID: 1, DNSName: '', TailscaleIPs: [] }, User: { 1: { LoginName: OWNER } } }), null)
  assert.equal(identityFrom({ Self: { UserID: 1, DNSName: DNS + '.' }, User: {} }), null)
  assert.equal(identityFrom(null), null)
  assert.equal(ID!.dns, DNS); assert.equal(ID!.login, OWNER); assert.equal(ID!.nodes.get('100.64.0.2')!.label, 'phone7')
})

test('0.11.0 web: a local process forging every Tailscale header is refused: lsof finds the client end in this user\'s process', async () => {
  // The real peer check (lsof), not a stub: this test is that local process.
  const { srv, port, calls } = await serve({ peer: (p: number) => lsofPeer(p) })
  try {
    for (const path of ['/', '/api/session', '/panel.js']) {
      const r = await call(port, path, { headers: GOOD })
      assert.equal(r.status, 403, path)
      assert.equal(JSON.parse(r.body).error, 'local_client', path)
    }
    // Over one kept-alive connection too (the check is per connection, cached for it).
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    const once = () => new Promise<number>((res, rej) => http.get({ host: '127.0.0.1', port, path: '/api/session', headers: GOOD, agent }, r => { r.resume(); r.on('end', () => res(r.statusCode || 0)) }).on('error', rej))
    assert.deepEqual([await once(), await once()], [403, 403])
    agent.destroy()
    // From another process (curl), as a local program would.
    const curl = await new Promise<string>(r => execFile('/usr/bin/curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', ...Object.entries(GOOD).flatMap(([k, v]) => ['-H', k + ': ' + v]), 'http://127.0.0.1:' + port + '/api/session'], (_e, out) => r(String(out))))
    assert.equal(curl, '403')
    assert.deepEqual(calls, [])
  } finally { await srv.close() }
  // How the answer is read: a pid other than this one is "user"; none (root's socket is not listed) is "other".
  const fake = (out: string, code: number | null) => (_b: string, _a: string[], _o: any, cb: any) => cb(code == null ? null : Object.assign(Error('x'), { code }), out)
  assert.equal(await lsofPeer(5000, { self: 10, run: fake('p10\nf12\np22\nf5\n', null) as any }), 'user')
  assert.equal(await lsofPeer(5000, { self: 10, run: fake('p10\nf12\n', null) as any }), 'other')
  assert.equal(await lsofPeer(5000, { self: 10, run: fake('p10\nf12\nf13\n', null) as any }), 'user', 'both ends in this process')
  assert.equal(await lsofPeer(5000, { self: 10, run: fake('', 1) as any }), 'error', 'our own end not listed: no proof')
  assert.equal(await lsofPeer(5000, { self: 10, run: fake('', 127) as any }), 'error')
  assert.equal(await lsofPeer(0, { self: 10, run: fake('', 1) as any }), 'error')
  // Not answering is a refusal too.
  const { srv: s2, port: p2 } = await serve({ peer: async () => 'error' })
  try { assert.equal(JSON.parse((await call(p2, '/api/session', { headers: GOOD })).body).error, 'peer_unknown') } finally { await s2.close() }
})

test('0.11.0 web: the session cookie is __Host-, Secure, HttpOnly, SameSite=Strict, Path=/, with no Domain or lifetime; values never repeat', async () => {
  const { srv, port } = await serve()
  try {
    const a = await session(port), b = await session(port)
    const sc = String((a.raw.headers['set-cookie'] || [])[0])
    assert.match(sc, new RegExp('^' + COOKIE + '=[A-Za-z0-9_-]{24}\\.[A-Za-z0-9_-]{43}; Path=/; Secure; HttpOnly; SameSite=Strict$'))
    assert.ok(!/domain|max-age|expires/i.test(sc))
    assert.notEqual(a.cookie, b.cookie); assert.notEqual(a.csrf, b.csrf)
    assert.equal(JSON.parse(a.raw.body).readOnly, true)
    // A page that already has a cookie keeps it (and its CSRF value).
    const again = await call(port, '/api/session', { headers: { ...GOOD, cookie: a.cookie } })
    assert.equal(JSON.parse(again.body).csrf, a.csrf)
  } finally { await srv.close() }
})

test('0.11.0 web: CSRF: another site\'s Origin or fetch site, no cookie, a forged cookie, no or a wrong CSRF header, a form post, CORS preflight are refused', async () => {
  const { srv, port, calls } = await serve()
  try {
    const s = await session(port)
    // Another site cannot even get a session (the cookie would not come back to it, and the CSRF value is in the body).
    for (const h of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }, { origin: 'http://' + DNS }])
      assert.equal((await call(port, '/api/session', { headers: { ...GOOD, ...h } })).status, 403, JSON.stringify(h))
    const cases: [string, any, number][] = [
      ['cross-site', { 'sec-fetch-site': 'cross-site' }, 403],
      ['evil origin', { origin: 'https://evil.example' }, 403],
      ['null origin', { origin: 'null' }, 403],
      ['no cookie', { cookie: '' }, 401],
      ['forged cookie', { cookie: COOKIE + '=' + 'A'.repeat(24) + '.' + 'B'.repeat(43) }, 401],
      ['no csrf', { [CSRF_HEADER]: '' }, 403],
      ['wrong csrf', { [CSRF_HEADER]: s.csrf.slice(0, -2) + 'xx' }, 403],
      ['form post', { 'content-type': 'application/x-www-form-urlencoded' }, 415],
      ['text post', { 'content-type': 'text/plain' }, 415]
    ]
    for (const [name, h, code] of cases) assert.equal((await post(port, s, 'snapshot', h)).status, code, name)
    // Another session's CSRF value does not fit this cookie.
    const other = await session(port)
    assert.equal((await post(port, { cookie: s.cookie, csrf: other.csrf }, 'snapshot')).status, 403)
    const pre = await call(port, '/api/request', { method: 'OPTIONS', headers: { ...GOOD, origin: 'https://evil.example', 'access-control-request-method': 'POST' } })
    assert.equal(pre.status, 405); assert.equal(pre.headers['access-control-allow-origin'], undefined)
    // The SSE stream wants the cookie and same origin too.
    assert.equal((await call(port, '/api/events', { headers: GOOD })).status, 401)
    assert.equal((await call(port, '/api/events', { headers: { ...GOOD, cookie: s.cookie, 'sec-fetch-site': 'cross-site' } })).status, 403)
    assert.deepEqual(calls, [])
    // The same request done right is answered, with an abort signal for the worker.
    const ok = await post(port, s, 'snapshot')
    assert.equal(ok.status, 200); assert.deepEqual(JSON.parse(ok.body), { at: 1, bots: ['a'] })
    assert.deepEqual(calls, ['snapshot:true'])
  } finally { await srv.close() }
})

test('0.11.0 web: write requests (open chat, open item, open worker, answer) are refused by the server and never reach the worker', async () => {
  const { srv, port, calls } = await serve()
  try {
    const s = await session(port)
    assert.deepEqual(ACTION_REQUESTS, ['openChat', 'openItem', 'copyAnswer', 'openWorker', 'answer', 'answerUndo', 'answers', 'webState', 'webOpen', 'prefs', 'setPrefs', 'layoutForm', 'setLayout', 'setPicture', 'undoLayout', 'setOwnerName'])
    for (const name of ACTION_REQUESTS) {
      const r = await post(port, s, name)
      assert.equal(r.status, 403, name); assert.equal(JSON.parse(r.body).error, 'read_only', name)
    }
    for (const name of ['counter.get', 'constructor', '__proto__', '']) assert.equal((await post(port, s, name)).status, 403, name)
    for (const name of ['status', 'messages', 'usage', 'saved']) assert.equal((await post(port, s, name)).status, 200, name)
    assert.deepEqual(calls, ['status', 'messages', 'usage', 'saved'])
    // Other methods on the API and the page.
    for (const m of ['PUT', 'DELETE', 'PATCH']) assert.equal((await call(port, '/api/request', { method: m, headers: { ...GOOD, cookie: s.cookie } })).status, 405, m)
    assert.equal((await call(port, '/', { method: 'POST', headers: GOOD })).status, 405)
    // A body over 64 KiB is cut off.
    const big = await call(port, '/api/request', { method: 'POST', headers: { ...GOOD, origin: ORIGIN, cookie: s.cookie, [CSRF_HEADER]: s.csrf, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'status', input: { x: 'y'.repeat(70000) } }) }).catch(() => ({ status: 0 }))
    assert.notEqual(big.status, 200)
  } finally { await srv.close() }
})

// ---- 0.15.4: a bot's Home chat opens in the Mac that looks at the page, by a link; the server only names the bots ----
const MACS = identityFrom({ ...STATUS, Self: { ...STATUS.Self, OS: 'macOS' }, Peer: { ...STATUS.Peer, a: { ...STATUS.Peer.a, OS: 'iOS' }, b: { ...STATUS.Peer.b, OS: 'macOS' }, t: { ...STATUS.Peer.t, OS: 'macOS' } } })
test('0.15.4 web: a listed Mac gets the ids of the bots with a Home chat; a phone, an unlisted device and another site get none; opening stays refused', async () => {
  const snap = { at: 1, bots: ['a', 'b', 'c'], home: { a: 'orca-token-a', b: null, c: 'orca-token-c' }, chats: { a: [['orca-token-a', 'Home', true, 1], ['orca-token-x', 'Secret plan', false, 2]] } }
  let asked = 0
  const handlers = { status: async () => ({}), snapshot: async () => JSON.parse(JSON.stringify(snap)), saved: async () => JSON.parse(JSON.stringify(snap)), messages: async () => ({ changed: false }), usage: async () => null, openChat: async () => { throw Error('never') } }
  const { srv, port } = await serve({ identity: async () => MACS, devices: () => ['phone7', 'travel-laptop', 'den-desktop'], handlers, chatIds: () => { asked++; return { a: 'bot-id-a', b: 'bot-id-b', c: 'bad id/../', d: 'bot-id-d' } } })
  const from = (ip: string) => ({ 'x-forwarded-for': ip })
  try {
    for (const ip of ['100.64.0.1', '100.64.0.5']) {
      const s = await session(port, from(ip))
      const r = await post(port, s, 'snapshot', from(ip)), j = JSON.parse(r.body)
      assert.deepEqual(j.chatIds, { a: 'bot-id-a' }, 'only a bot with a Home chat and a sound id: ' + ip)
      assert.ok(!r.body.includes('orca-token'), 'no chat token of Orca')
      for (const name of ['saved', 'messages', 'status']) assert.ok(!(await post(port, s, name, from(ip))).body.includes('chatIds'), name)
      for (const name of ACTION_REQUESTS) assert.equal((await post(port, s, name, from(ip))).status, 403, name)
      const other = await post(port, s, 'snapshot', { ...from(ip), origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })
      assert.equal(other.status, 403); assert.ok(!other.body.includes('bot-id'))
    }
    const n = asked, s = await session(port)
    const phone = await post(port, s, 'snapshot')
    assert.equal(phone.status, 200); assert.equal(JSON.parse(phone.body).chatIds, undefined, 'a phone gets none')
    assert.equal(asked, n, 'and the worker is not even asked')
    assert.equal((await post(port, s, 'snapshot', from('100.64.0.4'))).status, 403, 'a Mac off the list')
  } finally { await srv.close() }
  // A device whose system Tailscale does not name counts as no Mac.
  assert.equal(ID!.nodes.get('100.64.0.5')!.mac, false); assert.equal(MACS!.nodes.get('100.64.0.5')!.mac, true)
})

test('0.11.0 web: only the page\'s own files are served: never the worker, tests, the layout file, manifest or anything outside src/', async () => {
  const { srv, port } = await serve()
  try {
    for (const p of ['/panel.js', '/panel-arrival.js', '/panel-usage.js', '/panel-map.js', '/panel-list.js', '/list-looks.js', '/list-rows.js', '/layout.js', '/panel-projects.js', '/map-layout.js', '/map-open-seats.js', '/map-open.js', '/map-scene.js', '/map-fit.js', '/map-draw.js', '/panel-tabs.js', '/panel-hover.js', '/state.js', '/prefs.js', '/panel-settings.js', '/map3d.js', '/web.js', '/web.css', '/assets/icon.svg']) {
      const r = await call(port, p, { headers: GOOD })
      assert.equal(r.status, 200, p)
      assert.ok(r.headers.etag, p)
      assert.equal((await call(port, p, { headers: { ...GOOD, 'if-none-match': String(r.headers.etag) } })).status, 304, p)
    }
    for (const p of ['/worker.mjs', '/web.mjs', '/peers.mjs', '/usage.mjs', '/web.test.ts', '/layout-file.mjs', '/layout.json', '/paths.mjs', '/panel.html', '/AGENTS.md', '/../AGENTS.md', '/../orca-plugin.json', '/%2e%2e/orca-plugin.json',
      '/assets/../worker.mjs', '/vendor/three-map.js', '/assets/x.js', '//etc/passwd', '/assets/icon.svg/', '/.gitignore'])
      assert.equal((await call(port, p, { headers: GOOD })).status, 404, p)
    // Assets for another site's page (hotlinking, XS-leaks) are refused.
    assert.equal((await call(port, '/panel.js', { headers: { ...GOOD, 'sec-fetch-site': 'cross-site' } })).status, 403)
    // The page itself may be opened from a link on another site (it reads nothing until its own same-origin calls).
    assert.equal((await call(port, '/', { headers: { ...GOOD, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } })).status, 200)
    assert.equal((await call(port, '/', { headers: { ...GOOD, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'iframe' } })).status, 403)
  } finally { await srv.close() }
  assert.throws(() => webPage('<html></html>'))
})

test('0.11.0 web: live posts reach open pages over SSE; a stop says goodbye; a restart takes the same port at once', async () => {
  // A fixed free port, as WEB_PORT is in Orca.
  const port = await new Promise<number>(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => r(p)) }) })
  let clients: number[] = []
  const { srv } = await serve({ port })
  srv.onClients = (n: number) => clients.push(n)
  const s = await session(port)
  const got: string[] = []
  const req = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { ...GOOD, cookie: s.cookie, accept: 'text/event-stream' } })
  const res: http.IncomingMessage = await new Promise(r => req.on('response', r))
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8')
  res.setEncoding('utf8'); res.on('data', c => got.push(c))
  await new Promise(r => setTimeout(r, 50))
  assert.equal(srv.clients, 1); assert.deepEqual(clients, [1])
  srv.broadcast('live', { items: [], mode: 'files' })
  await new Promise(r => setTimeout(r, 50))
  const closed = srv.close('stopping')
  // The next worker binds the same port while the old one is still closing.
  const next = await serve({ port })
  await closed
  await new Promise(r => setTimeout(r, 50))
  const all = got.join('')
  assert.match(all, /event: hello\ndata: \{"boot":"[0-9a-f]{16}","readOnly":true,"version":"0.11.0"\}/)
  assert.match(all, /event: live\ndata: \{"mode":"files","items":\[\]\}/)
  assert.match(all, /event: bye\ndata: \{"reason":"stopping"\}/)
  assert.ok(!all.includes(s.csrf) && !all.includes(s.cookie.split('=')[1]))
  assert.notEqual(next.srv.boot, srv.boot, 'a new worker has a new boot id (pages reload their data)')
  // The old session does not carry over (the secret is in memory): the page asks for a new one.
  assert.equal((await post(port, s, 'status')).status, 401)
  await next.srv.close()
})

test('0.11.0 web: a changed device list ends open live streams, and a device no longer listed cannot come back', async () => {
  let allowed: string[] = ['phone7']
  const { srv, port } = await serve({ devices: () => allowed })
  try {
    const s = await session(port)
    const open = () => new Promise<http.IncomingMessage>(r => http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { ...GOOD, cookie: s.cookie } }, r))
    const a = await open()
    let got = ''; a.setEncoding('utf8'); a.on('data', c => got += c)
    const ended = new Promise(r => a.on('end', r))
    allowed = ['travel-laptop']; srv.drop('devices changed'); await ended
    assert.match(got, /event: bye\ndata: \{"reason":"devices changed"\}/)
    assert.equal(srv.clients, 0)
    const b = await open(); b.resume()
    assert.equal(b.statusCode, 403)
  } finally { await srv.close() }
})

test('0.11.0 web: at most 8 open pages; parseDevices and the identity cache', async () => {
  const { srv, port } = await serve({ maxClients: 2 })
  const s = await session(port)
  const open = () => new Promise<http.IncomingMessage>(r => http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { ...GOOD, cookie: s.cookie } }, r))
  // A third page of the same device takes the place of its oldest (web-guard.test.ts has the other devices).
  const a = await open(), b = await open(), c = await open()
  assert.deepEqual([a.statusCode, b.statusCode, c.statusCode, srv.clients], [200, 200, 200, 2])
  await srv.close()
  const list = parseDevices(' Phone7, travel-laptop den-desktop,,bad name!, phone7')
  assert.deepEqual([list.names, list.bad, list.problem], [['phone7', 'travel-laptop', 'den-desktop', 'bad'], [5], ''])
  assert.equal(parseDevices('').problem, 'empty'); assert.equal(parseDevices(null).problem, 'empty')
  let n = 0, t = 0
  const get = cachedIdentity(async () => { n++; return ID }, { now: () => t })
  await get(); await get(); assert.equal(n, 1)
  t = 30000; await get.refresh(); assert.equal(n, 1, 'no re-read within a minute')
  t = 61000; await get.refresh(); assert.equal(n, 2)
  t = 61000 + 60001; await get(); assert.equal(n, 3)
})

// ---- 0.15.2: who is at the other end, asked again when lsof could not answer ----
// Several requests on one kept-alive connection, as Tailscale Serve sends them.
const onOne = (port: number) => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  return { get: (path: string) => new Promise<number>((res, rej) => http.get({ host: '127.0.0.1', port, path, headers: GOOD, agent }, r => { r.resume(); r.on('end', () => res(r.statusCode || 0)) }).on('error', rej)), end: () => agent.destroy() }
}
test('0.15.2 web: a peer check that could not answer is asked again within the request, and a failure is not kept for the connection', async () => {
  let answers: any[] = [], asked = 0
  const { srv, port } = await serve({ peer: async () => { asked++; const a = answers.length ? answers.shift() : 'other'; if (a instanceof Error) throw a; return a } })
  try {
    for (const first of [['error'], ['error', 'error'], [Error('x')]]) {
      const c = onOne(port); answers = [...first]; asked = 0
      assert.deepEqual([await c.get('/map3d.js'), await c.get('/state.js')], [200, 200], String(first))
      assert.equal(asked, first.length + 1, 'and once it answered, not again on this connection'); c.end()
    }
    // Three in a row: refused, and the same connection's next request gets a check of its own.
    const c = onOne(port); answers = ['error', 'error', 'error']; asked = 0
    assert.deepEqual([await c.get('/map3d.js'), await c.get('/map3d.js')], [403, 200]); assert.equal(asked, 4); c.end()
    // Always closed: a local process (asked once, never again), and anything that is not an answer.
    for (const [a, times] of [['user', 1], ['', 1], [null, 1], [undefined, 1], [{ who: 'other' }, 1], ['Other', 1], ['error', 6]] as any) {
      const c = onOne(port); answers = Array(9).fill(a); asked = 0
      assert.deepEqual([await c.get('/state.js'), await c.get('/state.js')], [403, 403], String(a)); assert.equal(asked, times, String(a)); c.end()
    }
  } finally { await srv.close() }
})
test('0.15.2 web: many connections at once: a few checks at a time, all answered; the log counts what was refused and names the files', async () => {
  let now = 1000, running = 0, most = 0, bad = false
  const { srv, port, logs } = await serve({ now: () => now, peer: async () => { running++; most = Math.max(most, running); await new Promise(r => setTimeout(r, 15)); running--; return bad ? 'user' : 'other' } })
  try {
    const all = await Promise.all(Array.from({ length: 40 }, () => call(port, '/state.js', { headers: GOOD })))
    assert.ok(all.every(r => r.status === 200)); assert.ok(most <= 6, 'at once: ' + most)
    bad = true
    for (const p of ['/map3d.js?secret=1', '/map3d.js', '/map3d.js', '/api/session', '/private/thing']) assert.equal((await call(port, p, { headers: GOOD })).status, 403)
    assert.deepEqual(logs, ['Web: refused a request (local_client) /map3d.js'])
    now += 600001; await call(port, '/state.js', { headers: GOOD })
    assert.deepEqual(logs.slice(1), ['Web: refused 4 more (local_client): /map3d.js x2, /api/session, other', 'Web: refused a request (local_client) /state.js'])
  } finally { await srv.close() }
})

test('0.15.3 web: the refused log stays short: made-up names are "other", and only a few files are named', async () => {
  let now = 1000
  const { srv, port, logs } = await serve({ now: () => now, peer: async () => 'user' })
  try {
    const files = ['state.js', 'prefs.js', 'panel.js', 'panel-settings.js', 'map3d.js', 'map-open-seats.js', 'map-open.js', 'map-scene.js', 'map-fit.js', 'map-draw.js', 'layout.js', 'panel-projects.js', 'map-layout.js', 'panel-map.js', 'panel-list.js', 'list-looks.js', 'list-rows.js', 'panel-tabs.js', 'panel-hover.js', 'panel-arrival.js', 'panel-usage.js', 'web.js', 'web.css']
    const made = Array.from({ length: 200 }, (_, i) => `/assets/${'x'.repeat(300)}${i}.png`)
    for (const p of ['/state.js', ...made, ...files.map(f => '/' + f)]) await call(port, p, { headers: GOOD })
    now += 600001; await call(port, made[0], { headers: GOOD })
    assert.ok(logs.every(l => l.length < 600 && !l.includes('xxx')), logs.join('\n'))
    assert.match(logs[1], /other x\d+/); assert.ok(logs[1].split(', ').length <= 11, logs[1])
    assert.match(logs[2], / other$/)
  } finally { await srv.close() }
})

// ---- In the worker ----
function webWorkerDeps(t: any) {
  const prev = { ...main.webDeps }
  const timers: (() => Promise<void> | void)[] = []
  let server: any = null
  Object.assign(main.webDeps, {
    port: 0, identity: async () => ID, peer: async () => 'other', here: () => true,
    every: (fn: any) => { timers.push(fn); return () => { const i = timers.indexOf(fn); if (i >= 0) timers.splice(i, 1) } },
    onServer: (s: any) => { server = s; opened.push(s) }, ...t
  })
  return { timers, get server() { return server }, restore: () => Object.assign(main.webDeps, prev) }
}
const settle = () => new Promise(r => setTimeout(r, 80))

test('0.11.0 worker: off by default; on where the layout file turns it on, and only on a Mac with a Tailscale address', async () => {
  for (const [web, here, serves] of [[undefined, true, false], [{ on: false }, true, false], [{ on: true }, true, true],
    [{ on: true }, false, false]] as [any, boolean, boolean][]) {
    const d = webWorkerDeps({ here: () => here }); putLayout({ web })
    try {
      const worker = await mountWorker(main, { host: mockHost({}) })
      await settle()
      assert.equal(!!d.server, serves, JSON.stringify(web) + ' address=' + here)
      assert.deepEqual(worker.refusals, [])
      await worker.deactivate()
    } finally { d.restore() }
  }
})

test('0.11.0 worker: while it serves, a host call a minute keeps it from being reaped; the page reads the saved map; actions are refused; deactivate says goodbye', async () => {
  const d = webWorkerDeps({})
  try {
    const saved = { at: 5, bots: ['x'], savedAt: 5, v: 5 }
    webFor('phone7')
    const worker = await mountWorker(main, { host: mockHost({ storage: { lastSnapshot: saved } }) })
    await settle()
    const srv = d.server
    assert.ok(srv, 'serving')
    assert.equal(d.timers.length, 1)
    const before = worker.host.callsOf('settings.get').length
    await d.timers[0](); await d.timers[0]()
    assert.equal(worker.host.callsOf('settings.get').length, before + 2)
    const port = srv.server.address().port
    const s = await session(port)
    const r = await post(port, s, 'saved')
    assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.body), saved)
    const calls = worker.host.calls.length
    for (const name of ACTION_REQUESTS) assert.equal((await post(port, s, name)).status, 403, name)
    assert.equal(worker.host.calls.length, calls, 'no host call for a refused action')
    const got: string[] = []
    const res: http.IncomingMessage = await new Promise(rs => http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { ...GOOD, cookie: s.cookie } }, rs))
    res.setEncoding('utf8'); res.on('data', c => got.push(c))
    await settle()
    assert.match(got.join(''), /"live":\{"mode":"polling"/); assert.ok(got.join('').includes(`"version":"${manifest.version}"`))
    await worker.deactivate()
    await settle()
    assert.match(got.join(''), /event: bye/)
    assert.equal(d.timers.length, 0, 'keep-alive stopped')
    assert.equal(srv.server.listening, false)
    assert.deepEqual(worker.refusals, [])
  } finally { d.restore() }
})

test('0.11.0: the web view binds 127.0.0.1 only, on its own port; remaining-usage.json stays where it was, and the settings and permissions are the ones named here', async () => {
  for (const host of ['0.0.0.0', '::', '100.64.0.20', 'localhost']) assert.throws(() => createWebServer({ host, port: 0, identity: async () => ID }), host)
  const usage = await import('./usage.mjs'), web = await import('./web.mjs')
  assert.equal(web.WEB_PORT, 47632); assert.equal(web.WEB_HOST, '127.0.0.1')
  assert.ok(usage.REMAINING_USAGE_FILE.endsWith('/.config/bot-control/remaining-usage.json'))
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.capabilities.map((c: any) => c.kind), ['workspace:read', 'agent:read', 'settings:own', 'storage:own', 'notifications:show'])
  assert.equal(manifest.execution, 'trusted-worker')
  assert.deepEqual(manifest.contributes.events, [{ on: 'agent.status.changed' }])
  assert.deepEqual(manifest.contributes.commands.map((x: any) => x.id), ['botControl.open','botControl.next','botControl.find','botControl.usage'])
  assert.deepEqual(manifest.contributes.keybindings.map((x: any) => x.command), ['botControl.open','botControl.next'])
  assert.deepEqual(manifest.contributes.statusBarItems.map((x: any) => [x.id,x.command]), [['activity','botControl.next']])
  assert.deepEqual(manifest.contributes.settings.map((x: any) => x.key), ['ownerName'])
})
