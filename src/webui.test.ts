// 0.11.0: the browser view in a real browser. Headless Chrome opens https://den-desktop.home.example.ts.net
// (mapped to 127.0.0.1) through a stand-in for Tailscale Serve (TLS with a throwaway certificate; it
// deletes incoming Tailscale-* headers and sets the owner's, as Serve does) in front of the real
// src/web.mjs server, whose handlers answer with a fixed snapshot. Nothing reaches Orca or Tailscale.
// Compares the page with the same snapshot in the plain panel (Orca's way: a stub `orca`), checks the
// read-only rules, live updates, what the page says when the connection breaks and comes back, and
// touch at phone width. Set BC_SHOTS_DIR to also save screenshots there.
import { VIEW } from './two-projects.ts'
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import http from 'node:http'
import https from 'node:https'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWebServer, createWebView, identityFrom } from './web.mjs'
import { createAnswerBook, questionSig } from './worker.mjs'
import { atRest, hasChrome, launchCdpChrome, sleep, startStaticServer, tempDir, withTimeout } from './chrome-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'

const skip = hasChrome && existsSync('/usr/bin/openssl') ? {} : { skip: 'Chrome or openssl not installed' }
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const SHOTS = process.env.BC_SHOTS_DIR || ''
const DNS = 'den-desktop.home.example.ts.net'
const OWNER = 'sam@example.com'
const ID = identityFrom({
  Self: { UserID: 1, DNSName: DNS + '.', TailscaleIPs: ['100.64.0.1'] },
  User: { 1: { LoginName: OWNER }, 2: { LoginName: 'friend@example.com' } },
  Peer: { a: { UserID: 1, DNSName: 'phone7.home.example.ts.net.', TailscaleIPs: ['100.64.0.2'] }, b: { UserID: 1, OS: 'macOS', DNSName: 'travel-laptop.home.example.ts.net.', TailscaleIPs: ['100.64.0.5'] }, f: { UserID: 2, DNSName: 'friend.home.example.ts.net.', TailscaleIPs: ['100.64.0.3'] } }
})
const H = 3600000

// Shared LEAD and HELPER, a Harbor and a Meadow map, two decisions, a running worker, a working chat, the owner's lines.
function makeFixture(now: number) {
  const defs: any[] = [
    ['id-lead', 'LEAD', 'LEAD', 'shared', 'shared', 'shared', 'manager', 'left', 'shield', 'lead', false, 1],
    ['id-helper', 'HELPER', 'HELPER', 'shared', 'shared', 'shared', 'ops', 'right', 'wrench', 'ops', false, 2],
    ['id-harbor-mgr', 'HARBOR-LEAD', 'Manager', 'harbor', 'coordination', 'hub', 'manager', 'center', 'compass', 'harbor-skipper', false, 1],
    ['id-harbor-helper', 'HARBOR-HELPER', 'Ops', 'harbor', 'coordination', 'ops', 'ops', 'right', 'wrench', 'harbor-helper', false, 2],
    ['id-harbor-lap', 'HARBOR-LAPTOP', 'Laptop', 'harbor', 'coordination', 'ops', 'remote', 'left', 'server', '', true, 3],
    ['id-harbor-gift', 'HARBOR-BERTH-GIFT-CARDS', 'Gift Cards', 'harbor', 'docks', 'docks', 'member', null, 'flag', 'harbor-berth-gift-cards', false, 1],
    ['id-harbor-boat', 'HARBOR-BOAT-REPAIRS', 'Boat Repairs', 'harbor', 'docks', 'docks', 'member', null, 'ticket', 'harbor-boat-repairs', false, 2],
    ['id-harbor-cargo', 'HARBOR-PIER-WEIGHER', 'Pier Weigher', 'harbor', 'cargo', 'cargo', 'member', null, 'eye', 'harbor-pier-weigher', false, 1],
    ['id-harbor-crew', 'HARBOR-CREW-ROSTERS', 'Crew Rosters', 'harbor', 'crew', 'crew', 'member', null, 'inbox', 'harbor-crew-rosters', false, 1],
    ['id-meadow-mgr', 'MEADOW-LEAD', 'Manager', 'meadow', 'coordination', 'hub', 'manager', 'center', 'compass', 'meadow-lead', false, 1],
    ['id-meadow-helper', 'MEADOW-HELPER', 'Ops', 'meadow', 'coordination', 'ops', 'ops', 'right', 'wrench', 'meadow-helper', false, 2],
    ['id-meadow-lan', 'MEADOW-LANTERN', 'Lantern', 'meadow', 'seeds', 'seeds', 'member', null, 'map', 'meadow-lantern', false, 1],
    ['id-meadow-ott', 'MEADOW-OTTER', 'Otter', 'meadow', 'seeds', 'seeds', 'member', null, 'users', 'meadow-otter', false, 2]
  ]
  const bots = defs.map(b => b[0])
  const meta: any = {}, icons: any = {}, home: any = {}, chats: any = {}
  for (const [id, name, display, project, group, place, role, side, icon, folder, remote, order] of defs) {
    meta[id] = { id, name, display, project, group, place, role, side, icon, folder, remote, order }
    icons[id] = icon
    if (!remote) { home[id] = 'tok-home-' + id; chats[id] = [['tok-home-' + id, 'Home', true, now - 0.5 * H]] }
  }
  const f = (id: string, a: string, b: string, ago: number, extra = {}) => ({ id, a, b, kind: id.startsWith('me') ? 4 : 2, time: now - ago, title: 'Message ' + id, waiting: false, inferred: false, answered: 0, body: 'Body of ' + id, ...extra })
  const flows = [f('me1', 'ME', 'id-harbor-mgr', 7 * 60000), f('me2', 'ME', 'id-meadow-mgr', 9 * 60000), f('me3', 'ME', 'id-lead', 5 * 60000),
    f('f1', 'id-lead', 'id-helper', 0.5 * H), f('f2', 'id-harbor-mgr', 'id-harbor-helper', 2 * H), f('f3', 'id-meadow-mgr', 'id-meadow-helper', 1.4 * H),
    f('f4', 'id-harbor-gift', 'id-harbor-cargo', 0.7 * H), f('f5', 'id-harbor-mgr', 'id-harbor-boat', 1.1 * H), f('f6', 'id-meadow-mgr', 'id-meadow-lan', 0.3 * H)]
  const x = (o: any) => ({ links: [], events: [], ...o })
  const items: any[] = [
    ['id-harbor-helper', 901, 'waiting', 'Check Laptop sync', '', 'tok-901', x({ uid: 'u901', waitAt: now - H, note: 'Waiting on Laptop' })],
    ['id-harbor-gift', 400, 'needs_you', '상품권 봉투 색 결정', 'Which envelope?\n- Yellow (recommended)\n- Dark blue', 'tok-400', x({ uid: 'u400', createdAt: now - 1.5 * H, options: [{ prompt: 'Which envelope?', options: ['Yellow', 'Dark blue'], recommended: 0 }] })],
    ['id-meadow-ott', 401, 'needs_you', 'Otter release date', 'Ship when?\n- Friday\n- Monday', 'tok-401', x({ uid: 'u401', createdAt: now - 2 * H, options: [{ prompt: 'Ship when?', options: ['Friday', 'Monday'], recommended: 0 }] })],
    ['id-harbor-boat', 77, 'in_progress', 'DEV-1234 crash on login', '', 'tok-77', x({ uid: 'u77', createdAt: now - 3 * H, links: [{ id: 'd-run', startedAt: now - 0.4 * H, state: 'working' }] })],
    ['id-meadow-lan', 12, 'done', 'List of seeds', '', 'tok-12', x({ uid: 'u12', createdAt: now - 9 * H, closedAt: now - 2 * H })]
  ]
  const workers = [['id-harbor-boat', 77, 'DEV-1234 crash on login', 'In progress', now - 0.4 * H, '', null, '', 'd-run']]
  return {
    schema: 2, layout: VIEW, at: now, bots, meta, icons, flows, items, workers,
    unlinked: [], home, chats, busy: ['id-meadow-mgr'], panes: [], answer: 'send',
    remoteBots: { 'id-harbor-lap': { where: 'Laptop', lastSeen: now - 4 * 24 * H } }, warnings: [], asks: [],
    source: { name: 'this Orca', origin: 'local', note: '' }, live: { mode: 'files', label: 'Live (Den Desktop files)', reason: '' }, lastError: '', version: '0.11.0'
  }
}
function makeUsage(now: number) {
  const DAY = 24 * H
  const ag = (bot: string | null, c: number) => ({ bot, today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1], chat: c * 0.3, worker: c * 0.7,
    models: { 'claude-opus-5-5': { today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1] } } })
  return {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / H) * H - 23 * H, from7d: now - 7 * DAY, today: now - DAY, day0: now - 7 * DAY, hourNow: 23, plans: { claude: 'Max' },
    models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i > 18 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i > 3 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]) }],
    agents: [ag('id-meadow-mgr', 1200000), ag('id-harbor-gift', 900000), ag('id-lead', 700000), ag('id-helper', 600000), ag(null, 4000000)],
    credit: { used: 3.5, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), calls: 100, dbs: 2, at: now },
    totals: { today: [820000, 1640000, 16400000, 5740000], week: [2500000, 5000000, 48000000, 17500000] },
    limits: [{ provider: 'claude', window: 'weekly', minutes: null, used: 3, left: 97, resetsAt: now + 5 * H, at: now - 60000, stale: false }],
    sources: { files: 100, claude: 100, codex: 0, antigravity: 0, sessions: 80, mapped: 70, unmapped: 10 }, via: 'local'
  }
}

// The plain panel, as in Orca: a stub `orca` that answers with the same snapshot.
const plainPreload = (snap: any, usage: any) => `localStorage.clear();window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message||e)));
  window.orca={on(){},storage:{async get(){return null},async set(){}},settings:{async get(){return null}},
  plugin:{on(n,f){if(n==='live')window.__live=f},async request(n){if(n==='snapshot')return JSON.parse(${JSON.stringify(JSON.stringify(snap))});if(n==='status')return {source:{name:'this Orca',origin:'local'},live:{mode:'files',label:'Live (Den Desktop files)'},lastError:'',version:'0.11.0'};if(n==='usage')return JSON.parse(${JSON.stringify(JSON.stringify(usage))});if(n==='messages')return {changed:false};return {ok:true}}},
  shell:{async openExternal(){return {opened:true}}}};`
// The browser view gets no stub, only an error and CSP recorder.
const webPreload = `if(!sessionStorage.getItem('keep'))localStorage.clear();window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message||e)));document.addEventListener('securitypolicyviolation',e=>window.__errors.push('CSP '+e.violatedDirective+' '+e.blockedURI));`

// server: options for createWebServer, and from: the Tailscale address the browser comes from (the phone's).
async function setup(change: (snap: any, usage: any, now: number) => void = () => {}, server: any = {}) {
  const dir = tempDir('bc-webui-')
  execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=' + DNS, '-addext', 'subjectAltName=DNS:' + DNS], { stdio: 'ignore' })
  const now = Date.now()
  let snap: any = makeFixture(now), usage: any = makeUsage(now)
  change(snap, usage, now)
  const logs: string[] = []
  const calls: string[] = []
  const handlers = {
    status: async () => { calls.push('status'); return { source: snap.source, live: snap.live, lastError: '', version: '0.11.0' } },
    snapshot: async () => { calls.push('snapshot'); return JSON.parse(JSON.stringify(snap)) },
    messages: async () => { calls.push('messages'); return { changed: false } },
    usage: async () => { calls.push('usage'); return JSON.parse(JSON.stringify(usage)) },
    saved: async () => { calls.push('saved'); return null },
    plans: async () => { calls.push('plans'); return { plans: {} } }
  }
  // The worker's web server on a fixed loopback port (as WEB_PORT): stopped and started again in place.
  const backendPort = await new Promise<number>(r => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => r(p)) }) })
  let backend: any = null
  const startBackend = async () => {
    backend = createWebServer({ port: backendPort, handlers, identity: async () => ID, peer: async () => 'other', devices: () => ['phone7'], info: () => ({ version: '0.11.0', live: snap.live }), log: (m: string) => logs.push(m), ...server })
    await backend.listen()
  }
  await startBackend()
  // Tailscale Serve's stand-in.
  let login = OWNER, proxied: string[] = []
  // hole: connections stay open, nothing is passed on either way (the Mac asleep, the route gone).
  let hole = false
  // lose: path -> how many times Serve answers 502 for it.
  const lose: Record<string, number> = {}
  const proxy = https.createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (req, res) => {
    if (hole) return
    const headers: any = { ...req.headers }
    for (const k of Object.keys(headers)) if (/^tailscale[-_]/i.test(k)) delete headers[k]
    Object.assign(headers, { 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https', 'x-forwarded-for': server.from || '100.64.0.2', 'tailscale-user-login': login, 'tailscale-user-name': 'Sam', 'tailscale-headers-info': 'https://tailscale.com/s/serve-headers' })
    proxied.push(req.method + ' ' + req.url)
    if (lose[req.url || ''] > 0) { lose[req.url || '']--; res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Bad Gateway') }
    const up = http.request({ host: '127.0.0.1', port: backendPort, method: req.method, path: req.url, headers }, ur => {
      if (hole) return
      // Capture the address at the last boundary. No link reaches the OS.
      if (req.url === '/web.js' && ur.statusCode === 200) {
        let script = ''
        ur.setEncoding('utf8')
        ur.on('data', part => { script += part })
        ur.on('end', () => {
          const target = "location.href = 'orca://bot/' + id"
          assert.ok(script.includes(target))
          delete ur.headers['content-length']
          res.writeHead(200, ur.headers)
          res.end(script.replace(target, "window.captureChat('orca://bot/' + id)"))
        })
        return
      }
      res.writeHead(ur.statusCode || 502, ur.headers); ur.on('data', c => { if (!hole) res.write(c) }); ur.on('end', () => { if (!hole) res.end() }) })
    up.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Bad Gateway') } else res.end() })
    req.pipe(up)
  })
  const sockets = new Set<any>()
  proxy.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
  const proxyPort = await new Promise<number>(r => proxy.listen(0, '127.0.0.1', () => r((proxy.address() as any).port)))
  const stopProxy = () => new Promise<void>(r => { for (const s of sockets) s.destroy(); proxy.close(() => r()) })
  const startProxy = () => new Promise<void>(r => proxy.listen(proxyPort, '127.0.0.1', () => r()))
  // The plain panel's own static server.
  const plainSrv = await startStaticServer(SRC_DIR)
  const plainPort = (plainSrv.server.address() as any).port
  // Chrome.
  const cdp = await launchCdpChrome({
    profile: join(dir, 'profile'),
    flags: ['--ignore-certificate-errors', '--host-resolver-rules=MAP ' + DNS + ' 127.0.0.1'],
    windowSize: '1300,1000',
    maxTargetPolls: 150
  })
  const { send, on, evalJs } = cdp
  await send('Runtime.addBinding', { name: 'captureChat' })
  const close = async () => {
    await cdp.close()
    try { await backend?.close() } catch {}
    try { await stopProxy() } catch {}
    plainSrv.close()
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  }
  const waitFor = async (expr: string, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evalJs(expr)) return true; await sleep(60) } return false }
  let preloadId: string | null = null
  const open = async (kind: 'web' | 'plain', { width = 1200, height = 1000, mobile = false, theme = 'dark' } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 3 : 1, mobile, screenWidth: width, screenHeight: height })
    await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
    await send('Emulation.setScrollbarsHidden', { hidden: true })
    if (preloadId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preloadId }) } catch {} }
    preloadId = (await send('Page.addScriptToEvaluateOnNewDocument', { source: kind === 'web' ? webPreload : plainPreload(snap, usage) })).identifier
    let off = () => {}
    const loaded = new Promise<void>(res => { off = on('Page.loadEventFired', () => { off(); res() }) })
    const url = kind === 'web' ? `https://${DNS}:${proxyPort}/` : `http://127.0.0.1:${plainPort}/panel.html`
    try { await send('Page.navigate', { url }); await withTimeout(loaded, 20000, 'load') } finally { off() }
    if (!await waitFor(`!!((document.querySelector('.bl-home') || document.querySelector('#map .node.me') && !botControlMap.state.moving) && document.querySelector('#usage')?.children.length)`, 25000))
      throw Error('page not ready: ' + kind + ' ' + await evalJs(`location.href + ' | ' + JSON.stringify({ on: document.querySelector('.tabs')?.dataset.on, ls: Object.keys(localStorage), me: !!document.querySelector('#map .node.me'), usage: document.querySelector('#usage')?.children.length, conn: document.documentElement.dataset.webConn, errors: window.__errors })`))
    await evalJs(`Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000) })))`)
    await sleep(500)
  }
  const shot = async (name: string) => {
    if (!SHOTS) return
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true }, 30000)
    writeFileSync(join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'))
  }
  const touch = async (points: [number, number][], type: string) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
  const tap = async (x: number, y: number) => { await touch([[x, y]], 'touchStart'); await sleep(40); await touch([], 'touchEnd'); await sleep(350) }
  const swipe = async (x0: number, y0: number, x1: number, y1: number, steps = 10, mid: (() => Promise<any>) | null = null) => {
    await touch([[x0, y0]], 'touchStart')
    for (let i = 1; i <= steps; i++) { await touch([[x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps]], 'touchMove'); await sleep(16) }
    const seen = mid ? await mid() : null
    await touch([], 'touchEnd'); await sleep(700)
    return seen
  }
  const center = (sel: string) => evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
  return {
    send, on, evalJs, waitFor, open, shot, tap, swipe, center, close, calls, proxied, logs, backendPort, lose,
    get snap() { return snap }, set snap(v) { snap = v },
    get backend() { return backend }, startBackend, stopProxy, startProxy, handlers, setHole: (v: boolean) => { hole = v }, setLogin: (l: string) => { login = l }
  }
}

// Where things are: the map and every card shown on it, tabs, Usage (page coordinates).
const PLACES = `(() => { const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + scrollX, b.top + scrollY, b.width, b.height].map(v => Math.round(v * 2) / 2) };
  const o = { header: r(document.querySelector('header')), tabs: r(document.querySelector('.proj-bar')), views: r(document.querySelector('.tabs')), map: r(document.getElementById('map')),
    owner: r(document.querySelector('#map .node.me .me-box')), usage: r(document.getElementById('usage')) };
  for (const n of document.querySelectorAll('.node[data-bot]')) if (getComputedStyle(n).visibility !== 'hidden') o['bot ' + n.dataset.bot] = r(n);
  for(const n of document.querySelectorAll('.bl-project .bl-entry')) o['bot '+n.dataset.row]=r(n)
  for(const n of document.querySelectorAll('.bl-group')) o['group '+n.firstChild.dataset.group]=r(n)
  return o })()`
const diff = (a: any, b: any) => { const o: Record<string, number> = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (!a[k] || !b[k]) { if (a[k] !== b[k]) o[k] = 999; continue } const d = Math.max(...a[k].map((v: number, i: number) => Math.abs(v - b[k][i]))); if (d > 0.5) o[k] = d } return o }

let cached: Promise<any> | null = null
function runAll() {
  if (cached) return cached
  cached = (async () => {
    // A chat with no verified target is disabled. Exercise the
    // read-only boundary with a known active chat.
    const c = await setup(s=>{s.busyChats={'id-meadow-mgr':[s.home['id-meadow-mgr']]}})
    const out: any = { places: {}, ro: {}, live: {}, conn: {}, touch: {} }
    try {
      // ---- Same screen as in Orca: 1200 and 390, All and both project tabs ----
      for (const [width, mobile] of [[1200, false], [390, true]] as [number, boolean][]) {
        const height = mobile ? 844 : 1000
        const tab = async (id: string) => { await c.evalJs(`document.getElementById('ptab-${id}').click()`); await sleep(700); assert.equal(await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`), id) }
        await c.open('plain', { width, height, mobile })
        const plainA = await c.evalJs(PLACES); await tab('harbor')
        const plainT = await c.evalJs(PLACES); await tab('meadow')
        const plainL = await c.evalJs(PLACES)
        await c.open('web', { width, height, mobile })
        const webA = await c.evalJs(PLACES); await tab('harbor')
        const webT = await c.evalJs(PLACES), errT = await c.evalJs('window.__errors')
        const head = await c.evalJs(`({ lv: document.querySelector('#live .lv')?.textContent, ver: document.getElementById('ver')?.textContent || document.querySelector('.ver')?.textContent, conn: document.documentElement.dataset.webConn, bar: !document.getElementById('web-conn')?.hidden, cards: document.querySelectorAll('.node[data-bot]').length, usage: document.getElementById('usage')?.innerText.length ?? ('NOUSAGE ' + location.href + ' ' + document.body?.innerText.slice(0, 300)), overflow: document.documentElement.scrollWidth - innerWidth })`)
        await c.shot(`web-${width}-harbor-dark`)
        await c.evalJs(`document.getElementById('ptab-meadow').click()`); await sleep(700)
        const webL = await c.evalJs(PLACES)
        const selL = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
        await c.shot(`web-${width}-meadow-dark`)
        out.places[width] = { all: diff(plainA, webA), harbor: diff(plainT, webT), other: Object.keys(diff(webA, webT)).length, meadow: diff(plainL, webL), n: Object.keys(webT).length, errors: errT, head, selL }
      }
      // ---- Read-only: nothing that acts in Orca shows; a press says so and sends nothing ----
      await c.open('web', { width: 1200 })
      const before = c.proxied.length
      await c.evalJs(`document.getElementById('tab-now').click()`); await sleep(500)
      await c.evalJs(`document.querySelector('#now [data-act="texpand"], #now .main')?.click()`); await sleep(300)
      out.ro.work = await c.evalJs(`(() => { const vis = s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden').length;
        return { rows: document.querySelectorAll('#now li[data-key]').length, dq: document.querySelectorAll('#now .dq').length, opts: vis('#now .opt'), lnk: vis('#now .dq-foot .lnk'), hovItem: vis('#now .hov[data-act=item]'), ab: vis('#now .ab[data-act=item], #now .ab[data-act=chat], #now .ab[data-act=worker], #detail .ab[data-act=item], #detail .ab[data-act=chat]'), note: document.querySelector('#now .dq-foot') ? getComputedStyle(document.querySelector('#now .dq-foot'), '::after').content : '', text: document.getElementById('now').innerText.slice(0, 4000) } })()`)
      await c.shot('web-1200-work-dark')
      await c.evalJs(`document.getElementById('tab-map').click()`); await sleep(400)
      // Open a detail from the map card (press), then look at the head.
      await c.evalJs(`document.querySelector('#map .node[data-bot="id-harbor-gift"] .face')?.click()`); await sleep(600)
      out.ro.detail = await c.evalJs(`(() => { const d = document.getElementById('detail'), chat = d.querySelector('.d-head .chat'); return { open: !d.classList.contains('empty'), title: d.querySelector('#d-title')?.innerText, chatShown: !!chat && chat.getClientRects().length > 0 && getComputedStyle(chat).display !== 'none', opts: [...d.querySelectorAll('.opt')].filter(e => getComputedStyle(e).display !== 'none' && e.getClientRects().length).length, body: d.innerText.length } })()`)
      await c.shot('web-1200-detail-dark')
      await c.evalJs(`document.getElementById('back')?.click(); document.querySelector('#detail .x')?.click()`); await sleep(400)
      // Presses on a chat line and a work chip: a note, no request.
      const sl = await c.evalJs(`!!document.querySelector('.sl[data-act="chat"]:enabled, .sl[data-act="worker"]:enabled')`)
      await c.evalJs(`(document.querySelector('.sl[data-act="chat"]:enabled') || document.querySelector('.sl[data-act="worker"]:enabled'))?.click()`); await sleep(200)
      const toast1 = await c.evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`)
      await c.evalJs(`document.querySelector('.ws-chip')?.click()`); await sleep(200)
      const toast2 = await c.evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`)
      // The panel's own code path, as a press would run it: answer and openChat never leave the page.
      const shim = await c.evalJs(`Promise.all(['answer','openChat','openItem','openWorker'].map(n => orca.plugin.request(n, { bot: 'id-harbor-gift', number: 400, label: 'Yellow', token: 'tok-400' })))`)
      const sentActions = c.proxied.slice(before).filter(l => l.startsWith('POST'))
      // Straight at the server from the page (cookie and CSRF and all): refused.
      const direct = await c.evalJs(`(async () => { const s = await (await fetch('/api/session')).json(); const out = {}; for (const n of ['answer','openChat','openItem','openWorker']) { const r = await fetch('/api/request', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-control-csrf': s.csrf }, body: JSON.stringify({ name: n, input: {} }) }); out[n] = r.status + ' ' + (await r.json()).error } return out })()`)
      out.ro.press = { sl, toast1, toast2, shim, sentActions, direct, cookieVisible: await c.evalJs('document.cookie') }
      // ---- Live: a post from the worker shows up without a reload ----
      const snapsBefore = c.calls.filter(x => x === 'snapshot').length
      const item = ['id-harbor-crew', 555, 'in_progress', 'Crew board 정리 (live)', '', 'tok-555', { uid: 'u555', createdAt: Date.now(), links: [], events: [] }]
      c.backend.broadcast('live', { items: [...c.snap.items, item], busy: ['id-harbor-crew'], mode: 'files', label: 'Live (Den Desktop files)', reason: '' })
      await sleep(600)
      await c.evalJs(`document.getElementById('tab-now').click()`); await sleep(500)
      out.live.after = await c.evalJs(`({ seen: document.getElementById('now').innerText.includes('Crew board 정리 (live)'), lv: document.querySelector('#live .lv').textContent })`)
      out.live.snapshots = c.calls.filter(x => x === 'snapshot').length - snapsBefore
      await c.evalJs(`document.getElementById('tab-map').click()`); await sleep(300)
      // ---- The connection breaks and comes back ----
      const conn = () => c.evalJs(`({ state: document.documentElement.dataset.webConn, bar: document.getElementById('web-conn')?.hidden === false ? document.getElementById('web-conn').innerText : '', lv: document.querySelector('#live .lv').textContent, cards: document.querySelectorAll('#map .node[data-bot]').length })`)
      // 1. The plugin stops (a restart, or Orca quits): the page is told, keeps the data, and says so.
      await c.backend.close('stopping')
      await sleep(1200)
      out.conn.stopped = await conn()
      await c.waitFor(`document.documentElement.dataset.webConn === 'stopped'`, 6000)
      out.conn.stopped2 = await conn()
      await c.shot('web-1200-stopped-dark')
      await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
      await sleep(500); await c.shot('web-390-stopped-dark')
      out.conn.bar390 = await c.evalJs(`(() => { const r = document.getElementById('web-conn').getBoundingClientRect(); return [r.left, r.width, r.height] })()`)
      await c.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1000, deviceScaleFactor: 1, mobile: false })
      // 2. A new worker on the same address: the page reconnects by itself and reads everything again.
      const s0 = c.calls.filter(x => x === 'snapshot').length
      await c.startBackend()
      const back = await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 20000)
      await sleep(800)
      out.conn.restarted = { back, ...(await conn()), snapshots: c.calls.filter(x => x === 'snapshot').length - s0 }
      // 3. The network goes (Tailscale off, the Mac asleep): nothing answers at all.
      await c.stopProxy()
      await c.backend.broadcast('live', {})
      await c.waitFor(`document.documentElement.dataset.webConn === 'unreachable'`, 20000)
      out.conn.unreachable = await conn()
      await c.startProxy()
      const back2 = await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 25000)
      out.conn.back = { back: back2, ...(await conn()) }
      // 4. Someone else (Serve says another login): refused, and it says so.
      c.setLogin('friend@example.com')
      await c.backend.close('stopping'); await c.startBackend()
      await c.waitFor(`document.documentElement.dataset.webConn === 'refused'`, 20000)
      out.conn.refused = await conn()
      c.setLogin(OWNER)
      // ---- Touch at phone width: tabs, cards, swipes ----
      await c.open('web', { width: 390, height: 844, mobile: true })
      const t: any = {}
      const meadowTab = await c.center('#ptab-meadow')
      await c.tap(meadowTab[0], meadowTab[1]); await sleep(500)
      t.tabTap = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      const harborTab = await c.center('#ptab-harbor')
      await c.tap(harborTab[0], harborTab[1]); await sleep(500)
      t.tabBack = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      // A card: a tap opens its details (no hover on a phone).
      const card = await c.center('#bot-list [data-row="id-harbor-boat"] [data-act=bot]')
      await c.tap(card[0], card[1]); await sleep(700)
      t.cardTap = await c.evalJs(`({ open: !document.getElementById('detail').classList.contains('empty'), title: document.querySelector('#d-title')?.innerText, peek: (() => { const p = document.getElementById('peek'); return !!p && !p.hidden && getComputedStyle(p).display !== 'none' })() })`)
      await c.shot('web-390-detail-dark')
      await c.evalJs(`document.getElementById('back')?.click()`); await sleep(500)
      t.backed = await c.evalJs(`document.getElementById('detail').classList.contains('empty') || getComputedStyle(document.getElementById('detail')).display === 'none'`)
      // The list of cards at phone width: a sideways swipe goes to the other project, as over the Work list.
      await c.evalJs(`document.getElementById('bot-list').scrollIntoView({ block: 'center' })`); await sleep(300)
      const m = await c.center('#bot-list'), shown = () => c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      t.at = await c.evalJs(`!!document.elementFromPoint(${m[0] + 120}, ${m[1] + 40})?.closest('#bot-list')`)
      await c.swipe(m[0] + 120, m[1] + 40, m[0] - 120, m[1] + 40); t.mapSwipe = await shown()
      await c.swipe(m[0] - 120, m[1] + 40, m[0] + 120, m[1] + 40); t.mapSwipeBack = await shown()
      // A sideways swipe on the Work list switches projects; a vertical one scrolls.
      await c.evalJs('scrollTo(0, 0)'); await sleep(300)
      const wt = await c.center('#tab-now')
      await c.tap(wt[0], wt[1]); await sleep(500)
      t.workTab = await c.evalJs(`document.querySelector('.tabs').dataset.on`)
      const nw = await c.center('#now')
      await c.swipe(330, Math.min(700, nw[1]), 60, Math.min(700, nw[1]))
      t.workSwipe = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      await c.swipe(60, Math.min(700, nw[1]), 330, Math.min(700, nw[1]))
      t.workSwipeBack = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      await c.swipe(200, 700, 215, 450)
      t.workVertical = await c.evalJs(`document.querySelector('.proj-tab[aria-selected=true]').dataset.project`)
      // A chat line on a card, tapped: the note, nothing sent.
      t.overflow = await c.evalJs(`document.documentElement.scrollWidth - innerWidth`)
      t.errors = await c.evalJs('window.__errors')
      out.touch = t
      // ---- More widths for the eye: 360 and 430 (phones), light 1200 ----
      if (SHOTS) {
        for (const w of [360, 430]) { await c.open('web', { width: w, height: 800, mobile: true }); out.places['o' + w] = await c.evalJs(`document.documentElement.scrollWidth - innerWidth`); await c.shot(`web-${w}-harbor-dark`) }
        await c.open('web', { width: 1200, theme: 'light' }); await c.shot('web-1200-harbor-light')
        await c.open('web', { width: 390, height: 844, mobile: true, theme: 'light' }); await c.shot('web-390-harbor-light')
      }
    } finally { await c.close() }
    return out
  })()
  return cached
}

test('0.11.0 browser view: same screen as the panel in Orca at 1200 and 390, both project tabs: every card, map, tab and Usage on the same pixel; no error or CSP report', skip, async () => {
  const o = await runAll()
  for (const w of [1200, 390]) {
    const p = o.places[w]
    assert.deepEqual(p.all, {}, w + ' All: ' + JSON.stringify(p.all)); assert.ok(p.other > 0, 'the tab of one project is another picture')
    assert.deepEqual(p.harbor, {}, w + ' Harbor: ' + JSON.stringify(p.harbor))
    assert.deepEqual(p.meadow, {}, w + ' Meadow: ' + JSON.stringify(p.meadow))
    assert.ok(p.n >= 14, 'cards measured: ' + p.n)
    assert.deepEqual(p.errors, [], w + ' ' + JSON.stringify(p.errors))
    assert.equal(p.head.lv, 'Live'); assert.equal(p.head.conn, 'live'); assert.equal(p.head.bar, false)
    assert.ok(p.head.usage > 100, 'Usage drawn')
    assert.ok(p.head.overflow <= 0, 'no sideways scroll: ' + p.head.overflow)
    assert.equal(p.selL, 'meadow')
  }
})

test('0.11.0 browser view: read-only: no answer options, chat or "open in Orca" buttons; a press on a chat line or work chip says "view only"; nothing is sent; the server refuses actions even from the page', skip, async () => {
  const o = await runAll()
  const w = o.ro.work
  assert.ok(w.rows >= 3 && w.dq >= 1, JSON.stringify(w))
  assert.equal(w.opts, 0); assert.equal(w.lnk, 0); assert.equal(w.hovItem, 0); assert.equal(w.ab, 0)
  assert.match(w.note, /View only here/)
  assert.ok(w.text.includes('상품권 봉투 색 결정'), 'the decision itself shows')
  assert.equal(o.ro.detail.open, true); assert.equal(o.ro.detail.chatShown, false); assert.equal(o.ro.detail.opts, 0)
  const p = o.ro.press
  assert.equal(p.sl, true)
  assert.match(p.toast1, /^View only on the web/); assert.match(p.toast2, /^View only on the web/)
  assert.deepEqual(p.shim.map((r: any) => r.reason), ['read_only', 'read_only', 'read_only', 'read_only'])
  assert.deepEqual(p.sentActions.filter((l: string) => l !== 'POST /api/request'), [])
  for (const n of ['answer', 'openChat', 'openItem', 'openWorker']) assert.equal(p.direct[n], '403 read_only', n)
  assert.equal(p.cookieVisible, '', 'the session cookie is HttpOnly')
})

test('0.11.0 browser view: live posts update the page without a reload', skip, async () => {
  const o = await runAll()
  assert.equal(o.live.after.seen, true); assert.equal(o.live.after.lv, 'Live'); assert.equal(o.live.snapshots, 0)
})

test('0.11.0 browser view: plugin stopped, back on the same address, network gone, someone else: the page says which, keeps its data and recovers by itself', skip, async () => {
  const o = await runAll(), c = o.conn
  assert.equal(c.stopped2.state, 'stopped', JSON.stringify(c))
  assert.match(c.stopped2.bar, /isn’t running on the host/); assert.match(c.stopped2.bar, /Showing data from \d\d:\d\d UTC/)
  assert.equal(c.stopped2.lv, 'Offline'); assert.ok(c.stopped2.cards > 5, 'the map stays')
  assert.ok(c.bar390[0] >= 11 && c.bar390[1] >= 340 && c.bar390[2] <= 90, 'the bar takes the phone\'s width: ' + JSON.stringify(c.bar390))
  assert.equal(c.restarted.back, true); assert.equal(c.restarted.state, 'live'); assert.equal(c.restarted.lv, 'Live')
  assert.ok(c.restarted.snapshots >= 1, 'read again after the restart')
  assert.equal(c.unreachable.state, 'unreachable'); assert.match(c.unreachable.bar, /Can’t reach the host/)
  assert.equal(c.back.back, true); assert.equal(c.back.state, 'live')
  assert.equal(c.refused.state, 'refused'); assert.match(c.refused.bar, /Access refused \(user\)/)
})

test('0.11.0 browser view at 390 with touch: tabs and cards answer a tap, a tap opens details instead of hover, the map and the Work list swipe between projects, no sideways scroll', skip, async () => {
  const o = await runAll(), t = o.touch
  assert.equal(t.tabTap, 'meadow'); assert.equal(t.tabBack, 'harbor')
  assert.equal(t.cardTap.open, true, JSON.stringify(t.cardTap)); assert.match(t.cardTap.title, /Boat Repairs/)
  assert.equal(t.cardTap.peek, false, 'no hover card left over the page after a tap')
  assert.equal(t.backed, true)
  assert.equal(t.at, true, 'the drag starts on the map'); assert.equal(t.mapSwipe, 'meadow'); assert.equal(t.mapSwipeBack, 'harbor')
  assert.equal(t.workTab, 'now')
  assert.equal(t.workSwipe, 'meadow'); assert.equal(t.workSwipeBack, 'harbor'); assert.equal(t.workVertical, 'harbor')
  assert.ok(t.overflow <= 0)
  assert.deepEqual(t.errors, [])
})

// Its own Chrome, beside the run above. In a black hole nothing closes and nothing arrives: only the missing beat tells.
test('0.11.0 browser view: a line that goes silent without closing shows as cut off within 45 s, and comes back by itself', skip, async () => {
  const c = await setup()
  const conn = () => c.evalJs(`({ state: document.documentElement.dataset.webConn, bar: document.getElementById('web-conn')?.hidden === false ? document.getElementById('web-conn').innerText : '', lv: document.querySelector('#live .lv').textContent })`)
  try {
    await c.open('web', { width: 390, height: 844, mobile: true })
    assert.equal((await conn()).state, 'live')
    // Quiet but alive: past two beats and the limit's margin nothing changes.
    await sleep(20000)
    assert.equal((await conn()).state, 'live', 'a quiet live page stays live')
    const t0 = Date.now()
    c.setHole(true)
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'unreachable'`, 45000), true, 'cut off within 45 s: ' + JSON.stringify(await conn()))
    assert.ok(Date.now() - t0 <= 45000, String(Date.now() - t0))
    const cut = await conn()
    assert.equal(cut.lv, 'Offline'); assert.match(cut.bar, /Can’t reach the host/)
    // The route is back; the old connections stay dead (nobody closes them).
    c.setHole(false)
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 35000), true, JSON.stringify(await conn()))
  } finally { await c.close() }
})

test('0.11.0 browser view: a request that gets no answer in time counts as cut off, then the page recovers; a request no list names stays on the page', skip, async () => {
  const c = await setup()
  try {
    await c.open('web', { width: 1200 })
    const real = c.handlers.messages
    c.handlers.messages = () => new Promise(() => {}) as any
    await c.evalJs(`window.__seen = []; new MutationObserver(() => window.__seen.push(document.documentElement.dataset.webConn)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-web-conn'] })`)
    await c.evalJs(`orca.plugin.request('messages', {}, { timeoutMs: 700 }).catch(() => 0)`)
    c.handlers.messages = real
    assert.equal(await c.waitFor(`window.__seen.includes('unreachable') && document.documentElement.dataset.webConn === 'live'`, 15000), true, JSON.stringify(await c.evalJs('window.__seen')))
    // The panel giving up its own request is no cut-off.
    await c.evalJs(`window.__seen.length = 0; (() => { const a = new AbortController(); const p = orca.plugin.request('snapshot', {}, { signal: a.signal }).catch(() => 0); a.abort(); return p })()`)
    await sleep(300)
    assert.equal((await c.evalJs('window.__seen')).includes('unreachable'), false)
    const n = c.proxied.length
    const r = await c.evalJs(`Promise.all(['answerUndo', 'answers', 'anything'].map(x => orca.plugin.request(x, {})))`)
    assert.deepEqual(r.map((x: any) => x.reason), ['read_only', 'read_only', 'read_only'])
    assert.equal(await c.evalJs(`document.getElementById('toast').hidden`), true, 'no note for a request nobody pressed')
    assert.deepEqual(c.proxied.slice(n).filter((l: string) => l.startsWith('POST')), [])
  } finally { await c.close() }
})

// ---- 0.10.4 under the browser view ----
// Screenshots are taken of both views at the same moments: taking one resizes the page for an instant.
// The Meadow groups by kind, a renamed bot, Gemini models with their plan, a line between the projects.
const newer = (snap: any, usage: any, now: number) => {
  const add = (id: string, name: string, display: string, group: string, icon: string, order: number, more = {}) => {
    snap.bots.push(id); snap.meta[id] = { id, name, display, project: 'meadow', group, place: group, role: 'member', side: null, icon, folder: name.toLowerCase(), remote: false, order, ...more }
    snap.icons[id] = icon; snap.home[id] = 'tok-home-' + id; snap.chats[id] = [['tok-home-' + id, 'Home', true, now - 0.5 * H]]
  }
  for (const id of ['id-meadow-lan', 'id-meadow-ott']) snap.meta[id].group = snap.meta[id].place = 'seeds'
  add('id-meadow-paths', 'MEADOW-PATHS', 'Paths', 'paths', 'map', 1)
  add('id-meadow-fer', 'MEADOW-FERRY', 'Ferry', 'barn', 'radar', 1)
  // Its group in a map saved before 0.10.4, under a new name: only the folder tells where it belongs.
  add('id-meadow-spa', 'MEADOW-SPARK', 'Spark', 'harvest_press', 'flag', 2, { folder: 'old-spark' })
  add('id-meadow-har', 'MEADOW-HARVEST', 'Harvest', 'harvest_press', 'flag', 1, { aliases: ['MEADOW-OLD-HARVEST'] })
  snap.flows.push({ id: 'x1', a: 'id-meadow-mgr', b: 'id-harbor-mgr', kind: 2, time: now - 0.2 * H, title: 'Across', waiting: false, inferred: false, answered: 0 },
    { id: 'x2', a: 'id-helper', b: 'id-meadow-mgr', kind: 2, time: now - 0.4 * H, title: 'Ops to Meadow', waiting: false, inferred: false, answered: 0 })
  usage.plans.antigravity = 'Plus'
  const hours = Array.from({ length: 24 }, (_, i) => i > 15 ? [4e4, 9e4, 1e6, 3e5] : [0, 0, 0, 0]), days = Array.from({ length: 7 }, (_, i) => i > 2 ? [4e4, 9e4, 1e6, 3e5] : [0, 0, 0, 0])
  for (const id of ['Gemini 4 Neon', 'Gemini 4 Hydrogen', 'Gemini 4 Helium']) usage.models.push({ id, provider: 'antigravity', hours, days })
  usage.limits.push({ provider: 'antigravity', window: 'weekly', used: 41, left: 59, resetsAt: now + 30 * H, at: now - 60000, stale: false })
  // Verified automatic plan provenance so web allows trusted auto plans while continuing to block unverified/custom plans.
  usage.providers = [
    { id: 'claude', name: 'Claude', plan: 'Max', planSource: 'auto', planBy: 'orca', connected: true, unreadable: false, fetching: false, reason: '', readAt: now - 60000, source: 'orca', limits: usage.limits.filter((l: any) => l.provider === 'claude'), money: null },
    { id: 'antigravity', name: 'Antigravity', plan: 'Plus', planSource: 'auto', planBy: 'agy', connected: true, unreadable: false, fetching: false, reason: '', readAt: now - 60000, source: 'agy', limits: usage.limits.filter((l: any) => l.provider === 'antigravity'), money: null },
    { id: 'opencode', name: 'OpenCode', plan: 'Claude API credit', planSource: 'configured', planBy: 'layout', connected: true, unreadable: false, fetching: false, reason: '', readAt: now, source: 'opencode', limits: [], money: { kind: 'credit', used: 3.5, limit: 50, remaining: 46.5, currency: 'USD', start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), estimate: true } }
  ]
}
// What the page says and how its lines are drawn. The connection's own parts (header word, "ago") are left out.
const SAYS = `(() => { const t = id => (document.getElementById(id)?.innerText || '').replace(/\\d+ ?(s|sec|m|min)( ago)?\\b/g, '#'); return { map: t(map.hidden?'bot-list':'map'), usage: t('usage'),
  lines: map.hidden?[]:botControlMap.state.lines.map(l => [l.key, l.dec, l.on, +(l.al || 0).toFixed(3)].join()).sort(),
  bars: [...document.querySelectorAll('#usage [style]')].map(e => e.getAttribute('style')) } })()`
// The drawn lines, small: 40 by 24 spots of the map's canvas. (Trails fade with time, so not to the last digit.)
const LINES = `(() => { const c = document.querySelector('#map canvas'), s = Object.assign(document.createElement('canvas'), { width: 40, height: 24 }), g = s.getContext('2d'); if (!c?.width) return []; g.drawImage(c, 0, 0, 40, 24); return [...g.getImageData(0, 0, 40, 24).data] })()`
const BOTH = `(() => { const s = document.body.classList.contains('side'), d = document.getElementById('detail'), v = document.querySelector('.views').getBoundingClientRect(), r = d.getBoundingClientRect(); return { side: s, open: !d.classList.contains('empty'), title: document.getElementById('d-title')?.innerText, box: [r.left, r.top, r.width, r.height].map(Math.round), views: [v.left, v.width].map(Math.round), over: document.documentElement.scrollWidth - innerWidth } })()`

test('0.11.0 on 0.10.4: at 390, 1200 and 2128 the page says and draws what the panel in Orca does: Meadow groups, line colours, Gemini names and Plus, the details beside the content; no field is held back', skip, async () => {
  const c = await setup(newer), seen: any = {}
  try {
    for (const width of [390, 1200, 2128]) {
      const mobile = width === 390, o: any = seen[width] = {}
      for (const kind of ['plain', 'web'] as const) {
        const k: any = o[kind] = {}
        await c.open(kind, { width, height: mobile ? 844 : 1000, mobile }); k.all = await c.evalJs(PLACES)
        await c.evalJs(`document.getElementById('ptab-harbor').click()`); await sleep(800); await atRest(c.evalJs, PLACES)
        k.says = await c.evalJs(SAYS); k.drawn = await c.evalJs(LINES); k.places = await c.evalJs(PLACES)
        await c.shot(`${kind}-${width}-harbor`)
        await c.evalJs(`document.querySelector('#map .node[data-bot="id-helper"] .face,.bl-entry[data-row="id-helper"] [data-act=bot]').click()`); await sleep(700)
        k.detail = await c.evalJs(BOTH); await c.shot(`${kind}-${width}-detail`)
        await c.evalJs(`(document.querySelector('#detail .x')?.getClientRects().length ? document.querySelector('#detail .x') : document.getElementById('back')).click()`); await sleep(500)
        await c.evalJs(`document.getElementById('ptab-meadow').click()`); await sleep(800)
        await atRest(c.evalJs, PLACES)
        k.meadow = await c.evalJs(SAYS); k.meadowDrawn = await c.evalJs(LINES); k.meadowPlaces = await c.evalJs(PLACES); await c.shot(`${kind}-${width}-meadow`)
        await c.evalJs(`document.getElementById('tab-now').click()`); await sleep(500)
        k.work = await c.evalJs(`[...document.querySelectorAll('#now li[data-key]')].map(e => e.dataset.key).join()`); await c.shot(`${kind}-${width}-work`)
        // (Chrome's harmless note when a screenshot resizes the page mid-frame.)
        k.errors = (await c.evalJs('window.__errors')).filter((e: string) => !SHOTS || !/^ResizeObserver loop/.test(e))
      }
      assert.deepEqual(o.web.says, o.plain.says, width + ' Harbor'); assert.deepEqual(o.web.meadow, o.plain.meadow, width + ' Meadow')
      assert.deepEqual(diff(o.plain.all, o.web.all), {}, width + ' All'); assert.deepEqual(diff(o.plain.places, o.web.places), {}, String(width)); assert.deepEqual(diff(o.plain.meadowPlaces, o.web.meadowPlaces), {}, String(width))
      assert.deepEqual(o.web.detail, o.plain.detail); assert.equal(o.web.detail.open, true); assert.ok(o.web.detail.over <= 0)
      assert.equal(o.web.detail.side, width === 2128)
      assert.equal(o.web.work, o.plain.work); assert.ok(o.web.work.length > 5); assert.deepEqual(o.web.errors, [])
      for (const g of ['Seeds', 'Paths', 'Harvest & Press', 'Barn']) assert.match(o.web.meadow.map, new RegExp(g, 'i'), width + ' ' + g)
      for (const g of ['Neon', 'Hydrogen', 'Helium', 'Plus']) assert.ok(o.web.says.usage.includes(g), width + ' ' + g + ': ' + o.web.says.usage)
      if(mobile) assert.deepEqual(o.web.says.lines,[])
      else assert.ok(o.web.says.lines.length >= 3)
      for (const k of ['drawn', 'meadowDrawn']) { assert.equal(o.web[k].some((v: number) => v > 0), !mobile, `${width} ${k}`); const d = o.web[k].map((v: number, i: number) => Math.abs(v - o.plain[k][i])); assert.ok(Math.max(0, ...d) <= 24, `${width} ${k}: the lines look the same (${Math.max(0, ...d)})`) }
    }
    assert.deepEqual(c.logs.filter((l: string) => /held back/.test(l)), [])
    // Web plan-privacy contract: legacy payloads without providers NEVER forward unverified plans;
    // verified auto plans pass through, while custom, unverified, or forged plans are blocked.
    const wv = createWebView()
    const baseUsage = await c.handlers.usage()
    const legacyNoProviders = { ...baseUsage, plans: { claude: 'Max', antigravity: 'Plus' } }
    delete legacyNoProviders.providers
    assert.deepEqual(wv.reply('usage', legacyNoProviders).plans, {}, 'legacy payload without providers exposes no unverified plans')
    const mixed = wv.reply('usage', {
      ...baseUsage,
      plans: { claude: 'Max', antigravity: 'Plus', grok: 'Private Grok', codex: 'Forged Auto', kimi: 'Missing Src' },
      providers: [
        ...baseUsage.providers,
        { id: 'grok', name: 'Grok', plan: 'Private Grok', planSource: 'custom', planBy: 'layout', connected: true, limits: [] },
        { id: 'codex', name: 'Codex', plan: 'Forged Auto', planSource: 'auto', planBy: 'layout', connected: true, limits: [] },
        { id: 'kimi', name: 'Kimi', plan: 'Missing Src', connected: true, limits: [] }
      ]
    })
    assert.deepEqual(mixed.plans, { claude: 'Max', antigravity: 'Plus' }, 'only verified auto plans appear in web plans')
    const byId = Object.fromEntries(mixed.providers.map((p: any) => [p.id, p]))
    assert.deepEqual([byId.claude.plan, byId.claude.planSource], ['Max', 'auto'])
    assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource], ['Plus', 'auto'])
    assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['', 'custom'])
    assert.equal(byId.codex.plan, '')
    assert.equal(byId.kimi.plan, '')
  } finally { await c.close() }
})

test('0.11.0 on 0.10.4: an answer given in another window shows, to read only: the option, sending, sent, late, not sent; Undo, Open chat and Answer again are hidden; it goes when the item moves on', skip, async () => {
  const c = await setup()
  let fail = false, store: any = null, book: any
  const start = () => { book?.stop(); book = createAnswerBook({
    service: () => ({ askRow: (b: string, n: number) => { const i = c.snap.items.find((x: any) => x[0] === b && x[1] === n); return i ? { open: i[2] === 'needs_you', q: questionSig(i), labels: i[6].options.flatMap((o: any) => o.options) } : null },
      answer: async () => { await sleep(300); if (fail) throw Error('orca: tok-raw-secret at /Users/x/private'); return { ok: true, messageId: 'msg-raw-1' } } }),
    load: async () => store, save: async (v: any) => { store = JSON.parse(JSON.stringify(v)) }, post: (v: any) => c.backend.broadcast('live', { answers: v }) } as any) }
  const plainSnap = c.handlers.snapshot
  c.handlers.snapshot = async () => ({ ...await plainSnap(), answers: await book.list() })
  const look = () => c.evalJs(`(() => { const q = document.querySelector('#now [data-key$="400"] .dq') || [...document.querySelectorAll('#now .dq')].find(e => /Which envelope/.test(e.innerText)); if (!q) return null; const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none', f = q.querySelector('.dq-foot');
    return { opts: [...q.querySelectorAll('.opt')].filter(vis).map(e => e.querySelector('.ol').innerText + (e.classList.contains('going') ? ' going' : '') + (e.classList.contains('late') ? ' late' : '') + (e.querySelector('.spin') ? ' spin' : '')), line: f.querySelector('.answered')?.innerText || '', buttons: [...f.querySelectorAll('button')].filter(vis).length, note: getComputedStyle(f, '::after').content, fits: f.scrollWidth <= f.clientWidth + 1, owner: document.querySelector('.me-d')?.innerText || '' } })()`)
  const work = async (width: number) => { await c.open('web', { width, height: width === 390 ? 844 : 1000, mobile: width === 390 }); await c.evalJs(`document.getElementById('tab-now').click()`); await sleep(400) }
  try {
    start(); await work(1200)
    const none = await look()
    assert.deepEqual(none.opts, []); assert.equal(none.buttons, 0); assert.match(none.note, /View only here/)
    // Pressed in Orca: this page follows, and offers no Undo.
    assert.equal((await book.pick({ id: 'a-raw-id', bot: 'id-harbor-gift', number: 400, label: 'Dark blue' })).ok, true)
    assert.equal(await c.waitFor(`/Sending to/.test(document.getElementById('now').innerText)`, 3000), true)
    const undo = await look()
    assert.deepEqual(undo.opts, ['Dark blue going spin']); assert.match(undo.line, /Sending to Gift Cards in \d s/); assert.equal(undo.buttons, 0); assert.equal(undo.note, 'none')
    await c.shot('answer-1200-sending')
    // Nothing on the page can call it back: a press on the hidden button, the panel's own request, the server.
    await c.evalJs(`document.querySelector('#now [data-act="undo"]').click()`)
    assert.match(await c.evalJs(`document.getElementById('toast').textContent`), /^View only on the web/)
    assert.deepEqual(await c.evalJs(`(async () => { const s = await (await fetch('/api/session')).json(); const out = []; for (const n of ['answer','answerUndo','answers']) { out.push((await orca.plugin.request(n, { id: 'a-raw-id' })).reason); const r = await fetch('/api/request', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-control-csrf': s.csrf }, body: JSON.stringify({ name: n, input: { id: 'a-raw-id' } }) }); out.push(r.status) } return out })()`), ['read_only', 403, 'read_only', 403, 'read_only', 403])
    assert.equal(await c.waitFor(`/Sent, waiting for/.test(document.getElementById('now').innerText)`, 9000), true)
    const sent = await look()
    assert.deepEqual(sent.opts, ['Dark blue going spin']); assert.match(sent.line, /Sent, waiting for Gift Cards/); assert.equal(sent.buttons, 0); assert.equal(sent.note, 'none')
    await c.shot('answer-1200-sent')
    // A page opened now, a phone: the same, from the snapshot.
    await work(390)
    const phone = await look()
    assert.deepEqual(phone.opts, ['Dark blue going spin']); assert.match(phone.line, /Sent, waiting for Gift Cards/); assert.equal(phone.buttons, 0); assert.equal(phone.fits, true)
    await c.shot('answer-390-sent')
    // What came over the wire: no message id, no raw answer id.
    const wire = await c.evalJs(`orca.plugin.request('snapshot', {}).then(s => JSON.stringify(s.answers))`)
    assert.match(wire, /"phase":"sent"/); assert.ok(!/msg-raw-1|a-raw-id|messageId|detail/.test(wire), wire)
    // The item moves on: the row leaves the decisions.
    const it = c.snap.items.find((x: any) => x[1] === 400); it[2] = 'in_progress'
    c.backend.broadcast('live', { items: c.snap.items }); book.settle()
    assert.equal(await c.waitFor(`!/Sent, waiting for/.test(document.getElementById('now').innerText)`, 3000), true)
    it[2] = 'needs_you'
    // Not handled for over three minutes.
    store = { v: 2, list: [{ ...JSON.parse(wire).list[0], id: 'late-raw', phase: 'sent', at: Date.now() - 200000 }] }; start()
    await work(390)
    const late = await look()
    assert.deepEqual(late.opts, ['Dark blue late']); assert.match(late.line, /Not handled yet/); assert.equal(late.buttons, 0); assert.equal(late.fits, true)
    await c.shot('answer-390-late')
    // Not sent: why, without the CLI's words.
    store = null; fail = true; start(); await work(390)
    await book.pick({ id: 'b-raw-id', bot: 'id-harbor-gift', number: 400, label: 'Yellow' })
    assert.equal(await c.waitFor(`/Not sent/.test(document.getElementById('now').innerText)`, 9000), true)
    const bad = await look()
    assert.deepEqual(bad.opts, []); assert.match(bad.line, /Not sent/); assert.ok(!/tok-raw|Users/.test(bad.line), bad.line); assert.equal(bad.buttons, 0); assert.match(bad.note, /View only here/); assert.equal(bad.fits, true)
    await c.shot('answer-390-failed')
    assert.deepEqual(await c.evalJs('window.__errors'), []); assert.deepEqual(c.logs.filter((l: string) => /held back/.test(l)), [])
  } finally { book?.stop(); await c.close() }
})

// The other pages, held open straight at the server.
const hold = async (port: number, ip: string) => {
  const headers: any = { host: DNS, 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, 'tailscale-user-login': OWNER }
  const s: http.IncomingMessage = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/session', headers, agent: false }, r)); s.resume()
  const q: any = {}; await new Promise<void>(r => { q.req = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { ...headers, cookie: s.headers['set-cookie']![0].split(';')[0] }, agent: false }, a => { q.status = a.statusCode; a.on('error', () => {}); a.resume(); r() }) }); q.req.on('error', () => {}); return q
}
const CONN = `({ state: document.documentElement.dataset.webConn, bar: document.getElementById('web-conn')?.hidden === false ? document.getElementById('web-conn').innerText : '', lv: document.querySelector('#live .lv').textContent, over: document.documentElement.scrollWidth - innerWidth })`

test('0.11.0 browser view: all places taken by another device: it says why, never "Live", and asks about every 10 s; it goes live by itself when one is free', skip, async () => {
  const c = await setup(undefined, { maxClients: 2, devices: () => ['phone7', 'den-desktop'] })
  try {
    const held = [await hold(c.backendPort, '100.64.0.1'), await hold(c.backendPort, '100.64.0.1')]
    await c.open('web', { width: 390, height: 844, mobile: true })
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'busy'`, 5000), true, JSON.stringify(await c.evalJs(CONN)))
    await sleep(500)
    const n = c.proxied.length; await sleep(11000)
    const asked = c.proxied.length - n; assert.ok(asked <= 6, 'requests in 11 s: ' + asked)
    await c.evalJs(`document.getElementById('reload').click()`); await sleep(500)
    const b = await c.evalJs(CONN)
    assert.match(b.bar, /Too many Bot Control pages are open/); assert.equal(b.lv, 'Offline'); assert.ok(b.over <= 0)
    await c.shot('busy-390')
    held[0].req.destroy()
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 12000), true, JSON.stringify(await c.evalJs(CONN)))
    await sleep(500); assert.equal((await c.evalJs(CONN)).lv, 'Live')
  } finally { await c.close() }
})

test('0.11.0 browser view: dead lines of the same device give way at once; a page put out by a newer one waits, says so, and goes on after a press', skip, async () => {
  const c = await setup(undefined, { maxClients: 2 })
  try {
    for (let i = 0; i < 2; i++) await hold(c.backendPort, '100.64.0.2')
    await c.open('web', { width: 1200 })
    assert.equal((await c.evalJs(CONN)).state, 'live', 'no wait for its own dead lines')
    for (let i = 0; i < 2; i++) await hold(c.backendPort, '100.64.0.2')
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'busy'`, 5000), true)
    const n = c.proxied.length; await sleep(4000)
    const p = await c.evalJs(CONN); assert.match(p.bar, /Paused: .* another window on this device/); assert.equal(p.lv, 'Offline')
    assert.ok(!c.proxied.slice(n).includes('GET /api/events'), 'it does not push the newer page out')
    await c.shot('replaced-1200')
    await c.evalJs(`document.querySelector('.wc-retry').click()`)
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 5000), true)
  } finally { await c.close() }
})

// ---- Retry and offline ----
const pressRetry = async (c: any) => { const [x, y] = await c.center('.wc-retry'); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }) }

test('0.11.0 browser view: Retry now asks again whether there is room, also when a request has just been told there is none', skip, async () => {
  const c = await setup(undefined, { maxClients: 2, devices: () => ['phone7', 'den-desktop'] })
  try {
    const held = [await hold(c.backendPort, '100.64.0.1'), await hold(c.backendPort, '100.64.0.1')]
    await c.open('web', { width: 1200 })
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'busy'`, 5000), true)
    await c.evalJs(`orca.plugin.request('status', {}).then(() => 1)`) // its session says: no room
    held[0].req.destroy(); await sleep(200)
    await pressRetry(c)
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 2500), true, JSON.stringify(await c.evalJs(CONN)))
  } finally { await c.close() }
})

test('0.11.0 browser view: a paused page stays paused when a request is late or fails or the network returns, and goes on after Retry now', skip, async () => {
  const c = await setup(undefined, { maxClients: 2 })
  try {
    await c.open('web', { width: 1200 })
    for (let i = 0; i < 2; i++) await hold(c.backendPort, '100.64.0.2')
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'busy'`, 5000), true)
    const n = c.proxied.length, late = c.handlers.messages
    c.handlers.messages = async () => { await sleep(2500); return late() }
    assert.equal(await c.evalJs(`orca.plugin.request('messages', {}, { timeoutMs: 400 }).then(() => 'answered', () => 'late')`), 'late')
    await sleep(2500); await c.evalJs(`dispatchEvent(new Event('online')); 0`); await sleep(1500)
    const p = await c.evalJs(CONN)
    assert.match(p.bar, /Paused: /); assert.equal(p.state, 'busy')
    assert.ok(!c.proxied.slice(n).includes('GET /api/events'), 'it does not push the newer page out')
    c.handlers.messages = late; await pressRetry(c)
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live'`, 4000), true)
  } finally { await c.close() }
})

test("0.11.0 browser view: after the plugin restarts Sam's earlier prompts are no new lines; one that came meanwhile is", skip, async () => {
  const prompt = (i: number, time: number) => ({ id: 'p:line-' + i, a: 'ME', b: 'id-harbor-mgr', kind: 4, time, title: 'Prompt ' + i, body: 'b' + i, waiting: false, inferred: false, answered: 0 })
  const c = await setup((s, _u, now) => { for (let i = 0; i < 6; i++) s.flows.push(prompt(i, now - 5000 - i * 900)) })
  try {
    await c.open('web', { width: 1600 })
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    await c.evalJs(`openDetail('id-harbor-mgr'); 0`); await sleep(700)
    const KEYS = `[...document.querySelectorAll('#detail [data-key^="m:p:"]')].map(e => e.dataset.key)`, keys: string[] = await c.evalJs(KEYS)
    assert.ok(keys.length >= 3, 'prompts shown: ' + keys.length)
    await c.evalJs(`window.__new = new Set(); new MutationObserver(l => { for (const m of l) if (m.target.classList?.contains('newrow')) __new.add(m.target.dataset.key) }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] }); 0`)
    await c.backend.close('stopping')
    c.snap = { ...c.snap, flows: [prompt(99, Date.now()), ...c.snap.flows] }
    await c.startBackend()
    assert.equal(await c.waitFor(`document.documentElement.dataset.webConn === 'live' && document.querySelector('#detail').innerText.includes('Prompt 99')`, 15000), true); await sleep(400)
    const after: string[] = await c.evalJs(KEYS), flashed: string[] = await c.evalJs('[...__new]')
    assert.equal(flashed.filter(k => k.startsWith('m:p:')).length, 1, 'only the new one: ' + flashed.length)
    assert.ok(!keys.includes(flashed[0]) && after.includes(flashed[0]))
    assert.deepEqual(await c.evalJs('window.__errors'), [])
  } finally { await c.close() }
})

test('0.15.1 browser view: a file of the map that Serve lost is asked for again, and the map shows without a reload', { skip: !hasChrome && 'Chrome not installed' }, async () => {
  const c = await setup()
  try {
    Object.assign(c.lose, { '/map-draw.js': 2 })
    await c.open('web') // waits for the map
    // 0.15.2: "Open web view" is the panel's in Orca only.
    assert.deepEqual(await c.evalJs(`(async () => { document.querySelector('#settings').click(); await new Promise(r => setTimeout(r, 200)); const b = document.querySelector('#web-open'); b.click(); return [document.querySelector('#settings-menu').hidden, b.getClientRects().length, (await orca.plugin.request('webOpen', {})).reason] })()`), [false, 0, 'read_only'])
    // Its look is this browser's own; what is read cannot be chosen here.
    assert.deepEqual(await c.evalJs(`(async () => { const has = k => !!document.querySelector('[data-pref=' + k + ']'); document.querySelector('[data-pref=theme][data-v=light]').click(); await new Promise(r => setTimeout(r, 100)); return [has('theme'), has('motion'), has('usage'), has('prompts'), document.documentElement.dataset.theme, JSON.parse(localStorage.getItem('bc-web.prefs:v1')).theme, (await orca.plugin.request('setPrefs', { usage: 'off' })).reason] })()`), [true, true, false, false, 'light', 'light', 'read_only'])
    assert.equal(c.lose['/map-draw.js'], 0)
    assert.deepEqual(await c.evalJs(`[/Sync failed/.test(document.querySelector('#warning').textContent), map.classList.contains('loading'), performance.getEntriesByType('navigation').length]`), [false, false, 1])
    assert.equal(c.proxied.filter((x: string) => x === 'GET /').length, 1, 'the page itself loaded once')
  } finally { await c.close() }
})

// ---- 0.15.4: a bot's Home chat opens in the Orca of the Mac that shows the page ----
const chatServer = { devices: () => ['phone7', 'travel-laptop'], chatIds: () => ({ 'id-helper': 'bot-ops', 'id-lead': 'bot-lead', 'id-harbor-mgr': 'bot-mgr' }) }
const withSideChat = (snap: any, _u: any, now: number) => { snap.chats['id-helper'].push(['tok-side', 'Side talk', false, now]) }
// A real press and the addresses captured in the fake proxy above.
async function presser(t: any) {
  const went: string[] = []
  await t.send('Page.enable')
  t.on('Runtime.bindingCalled', (p: any) => { if (p.name === 'captureChat') went.push(p.payload) })
  const at = async (sel: string) => { await t.evalJs(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center' })`); await sleep(250); return t.center(sel) }
  const press = async (sel: string, times = 1) => {
    const p = await at(sel); assert.ok(p, 'on the page: ' + sel)
    for (let i = 1; i <= times; i++) for (const type of ['mousePressed', 'mouseReleased']) await t.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: i })
    await sleep(350)
    return t.evalJs(`(() => { const e = document.querySelector('#toast'); return e && !e.hidden ? e.textContent : '' })()`)
  }
  const again = async (bot: string) => { await t.open('web'); await t.evalJs(`openDetail(${JSON.stringify(bot)})`); await sleep(500) }
  const click = async (sel: string) => { await t.evalJs(`window.__botControlTest = true; document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(350); return t.evalJs(`document.querySelector('#toast').textContent`) }
  return { went, press, click, again }
}
const shows = (sel: string) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && getComputedStyle(e).display !== 'none' && !e.disabled })()`

test('0.15.4 browser view on a Mac: Open chat makes one orca://bot link per press, twice quickly too; another chat, a bot without an id and every other action open nothing; the page stays live', skip, async () => {
  const t = await setup(withSideChat, { ...chatServer, from: '100.64.0.5' })
  try {
    await t.open('web')
    const { went, press, click, again } = await presser(t)
    // The hover card: Open chat for a bot whose Home chat opens, none for another.
    await t.open('web')
    const card = async (bot: string) => {
      await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(500)
      const p = await t.center(`#map .node[data-bot="${bot}"]`); assert.ok(p, 'card of ' + bot)
      await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] }); assert.equal(await t.waitFor(shows(`#peek .pk-det[data-bot="${bot}"]`), 4000), true, 'hover card of ' + bot); await sleep(300)
      return t.evalJs(shows('#peek .pk-chat'))
    }
    assert.equal(await card('id-harbor-mgr'), true); await t.shot('mac-hover')
    assert.equal(await card('id-harbor-helper'), false)
    await again('id-helper'); await t.shot('mac-detail')
    assert.equal(await t.evalJs(shows('#detail .branch.parent')), true, 'Home opens from the chat tree')
    assert.equal(await press('#detail .branch.parent', 2), "Asked Orca on this computer to open HELPER's Home chat")
    assert.deepEqual(went, ['orca://bot/bot-ops'], 'pressed twice, one link')
    // Going to the link does not take the page away or cut its live line.
    assert.equal(await t.evalJs(`document.documentElement.dataset.webConn`), 'live')
    t.backend.broadcast('live', { mode: 'files', busy: ['id-helper'], busyChats: {} })
    assert.equal(await t.waitFor(`data.busy.includes('id-helper')`, 4000), true, 'live posts still come')
    await sleep(1600); await click('#detail .d-open')
    assert.deepEqual(went, ['orca://bot/bot-ops', 'orca://bot/bot-ops'], 'the title opens it too')
    await again('id-helper')
    // A chat the link cannot name: it says so instead of opening the Home chat in its place.
    await t.evalJs(`(() => { const b = document.createElement('button'); b.id = 'side'; b.textContent = 'side'; b.dataset.act = 'chat'; b.dataset.token = data.chats['id-helper'].find(c => c[1] === 'Side talk')[0]; b.dataset.who = 'id-helper'; document.querySelector('#detail').append(b) })()`)
    assert.match(await click('#side'), /^Only a bot’s Home chat opens from the web/)
    await t.evalJs(`openDetail('id-meadow-mgr')`); await sleep(500)
    assert.equal(await t.evalJs(shows('#detail .branch.parent')), false, 'no id for this bot: off')
    // Without a press nothing opens, and an unknown name never does.
    await sleep(1600)
    assert.deepEqual(await t.evalJs(`Promise.all([orca.plugin.request('openChat', { token: data.home['id-helper'] }), orca.plugin.request('openChat', { token: 'made-up' }), orca.plugin.request('openItem', { bot: 'id-helper', number: 1 }), orca.plugin.request('answer', {})]).then(l => l.map(r => r.reason))`), ['read_only', 'read_only', 'read_only', 'read_only'])
    assert.equal(went.length, 2)
    await t.evalJs(`tabTo('now'); 0`); await sleep(400) // the Work list is drawn when it shows
    assert.equal(await t.evalJs(`document.querySelectorAll('.bc-web .dq .opt:not(.on)').length && [...document.querySelectorAll('.dq .opt:not(.on)')].some(e => getComputedStyle(e).display !== 'none')`), false, 'answers stay off')
    assert.deepEqual(await t.evalJs(`window.__errors`), [])
    assert.equal(t.proxied.filter((l: string) => l.startsWith('POST') && l !== 'POST /api/request').length, 0)
    // The worker stopped (Orca closed on the host): the link is this computer's own and still works.
    await again('id-lead'); await t.backend.close(); await sleep(1600)
    await click('#detail .branch.parent')
    assert.equal(went.at(-1), 'orca://bot/bot-lead')
  } finally { await t.close() }
})

test('0.15.4 browser view on the phone: no Open chat, no id on the page, and a press says view only', skip, async () => {
  const t = await setup(withSideChat, chatServer)
  try {
    await t.open('web', { width: 390, height: 844, mobile: true })
    const went: string[] = []; await t.send('Page.enable'); t.on('Page.frameRequestedNavigation', (p: any) => went.push(p.url))
    await t.evalJs(`openDetail('id-helper')`); await sleep(500)
    assert.equal(await t.evalJs(`document.documentElement.classList.contains('bc-chats')`), false)
    assert.equal(await t.evalJs(`getComputedStyle(document.querySelector('#detail .d-head .chat')).display`), 'none')
    const p = await t.center('#detail .d-open'); await t.tap(p[0], p[1])
    assert.match(await t.evalJs(`document.querySelector('#toast').textContent`), /^View only on the web/)
    assert.deepEqual(went, []); assert.equal(await t.evalJs(`document.documentElement.outerHTML.includes('bot-ops')`), false)
  } finally { await t.close() }
})

test('0.15.6 browser view: Orca failing to read the limits for a moment (error, the numbers and the plan kept) dims the unused bars and moves nothing, at 390 and 1200', skip, async () => {
  let now = 0
  const c = await setup((_s, u, t) => {
    now = t
    const l = (provider: string, window: string, used: number) => ({ provider, window, minutes: null, used, left: 100 - used, resetsAt: t + 50 * H, at: t - 60000, stale: false })
    u.plans = { claude: 'Pro', codex: 'Plus', antigravity: 'Pro' }
    u.limits = [l('claude', 'weekly', 9), l('claude', 'fableWeekly', 0), l('codex', 'weekly', 0), l('antigravity', 'gemini-5h', 0), l('antigravity', 'gemini-weekly', 5)]
  })
  try {
    const good = await c.handlers.usage()
    let cur: any = good; c.handlers.usage = async () => structuredClone(cur)
    for (const width of [390, 1200]) {
      cur = good; await c.open('web', { width, height: 1000, mobile: width === 390 })
      // Timeline exposes each individual window, including unused limits.
      await c.evalJs('document.querySelector(\'[data-uview="timeline"]\').click();0')
      const seen: any[] = []
      for (const [i, stale] of [false, true, false].entries()) {
        const at = now + width * 10 + i + 1
        cur = { ...good, at, limits: good.limits.map((l: any) => ({ ...l, stale })) }
        await c.evalJs(`(async()=>{for(let i=0;i<60;i++){await loadUsage(true);if(usageData?.at===${at})break;await new Promise(r=>setTimeout(r,50))}})()`)
        seen.push(await c.evalJs(`({
          at:usageData.at-${at},
          dim:document.querySelectorAll('.u-ln[data-ulane]:has(.u-lane).stale').length,
          bars:document.querySelectorAll('.u-ln[data-ulane]:has(.u-lane)').length,
          gptNone:[...document.querySelectorAll('.u-ln[data-ulane="antigravity:gpt-none"]')].map(e=>({ugpt:e.dataset.ugpt||'',text:e.textContent.replace(/\\s+/g,' ').trim(),hasLane:!!e.querySelector('.u-lane'),stale:e.classList.contains('stale')})),
          places:${PLACES},
          cards:[...document.querySelectorAll('.u-tile')].flatMap(e=>{const r=e.getBoundingClientRect();return [r.top+scrollY,r.height]})
        })`))
      }
      assert.equal(seen[0].bars, 5, String(width) + ' five actual limit-bar lanes')
      assert.equal(seen[0].gptNone.length, 1, String(width) + ' antigravity:gpt-none informational row shown when Gemini limits exist without GPT pool')
      assert.equal(seen[0].gptNone[0].ugpt, 'none')
      assert.equal(seen[0].gptNone[0].hasLane, false, 'gpt-none row has no fabricated limit bar')
      assert.match(seen[0].gptNone[0].text, /Internal GPT.*Not reported/)
      for (const s of seen) assert.deepEqual([s.places, s.cards, s.bars, s.gptNone], [seen[0].places, seen[0].cards, seen[0].bars, seen[0].gptNone], String(width))
      assert.deepEqual(seen.map(s => [s.at, s.dim]), [[0, 0], [0, 5], [0, 0]], String(width))
      if (width === 1200) {
        // Distinguish no-limits vs unreported/shared/dedicated Antigravity GPT in Timeline:
        // 1) No Antigravity limits at all -> antigravity:none only, never antigravity:gpt-none.
        const atNoLim = now + 90001
        const mkProv = (id: string, name: string, limits: any[]) => ({ id, name, plan: '', planSource: 'none', connected: true, unreadable: false, fetching: false, reason: '', readAt: now - 60000, source: 'orca', limits, money: null })
        cur = { ...good, at: atNoLim, limits: good.limits.filter((l: any) => l.provider !== 'antigravity'), providers: [mkProv('claude', 'Claude', good.limits.filter((l: any) => l.provider === 'claude')), mkProv('codex', 'Codex', good.limits.filter((l: any) => l.provider === 'codex')), mkProv('antigravity', 'Antigravity', [])] }
        await c.evalJs(`(async()=>{for(let i=0;i<60;i++){await loadUsage(true);if(usageData?.at===${atNoLim})break;await new Promise(r=>setTimeout(r,50))}})()`)
        const noLim = await c.evalJs(`({gptNone:document.querySelectorAll('[data-ulane="antigravity:gpt-none"]').length,agyNone:document.querySelectorAll('[data-ulane="antigravity:none"]').length,bars:document.querySelectorAll('.u-ln[data-ulane]:has(.u-lane)').length})`)
        assert.deepEqual(noLim, { gptNone: 0, agyNone: 1, bars: 3 }, 'no Antigravity limits omits gpt-none')
        // 2) Shared GPT pool (3p-5h) -> replaces gpt-none with real shared pool lane.
        const atShared = now + 90002
        const sharedLim = { provider: 'antigravity', window: '3p-5h', pool: 'extra', poolGroup: 'Claude and GPT models', gptPool: 'shared', label: 'Claude and GPT models · 5-hour', minutes: 300, used: 20, left: 80, resetsAt: now + 5 * H, at: now - 60000, stale: false }
        cur = { ...good, at: atShared, limits: [...good.limits, sharedLim], providers: undefined }
        await c.evalJs(`(async()=>{for(let i=0;i<60;i++){await loadUsage(true);if(usageData?.at===${atShared})break;await new Promise(r=>setTimeout(r,50))}})()`)
        const shared = await c.evalJs(`({gptNone:document.querySelectorAll('[data-ulane="antigravity:gpt-none"]').length,hasShared:!!document.querySelector('.u-ln[data-ulane="antigravity:3p-5h"]:has(.u-lane)'),bars:document.querySelectorAll('.u-ln[data-ulane]:has(.u-lane)').length})`)
        assert.deepEqual(shared, { gptNone: 0, hasShared: true, bars: 6 }, 'shared GPT pool replaces gpt-none')
        // 3) Dedicated GPT pool (gpt-5h) -> replaces gpt-none with real dedicated GPT lane.
        const atDed = now + 90003
        const dedLim = { provider: 'antigravity', window: 'gpt-5h', pool: 'extra', poolGroup: 'GPT-OSS', gptPool: 'dedicated', label: '5-hour · GPT', minutes: 300, used: 10, left: 90, resetsAt: now + 5 * H, at: now - 60000, stale: false }
        cur = { ...good, at: atDed, limits: [...good.limits, dedLim], providers: undefined }
        await c.evalJs(`(async()=>{for(let i=0;i<60;i++){await loadUsage(true);if(usageData?.at===${atDed})break;await new Promise(r=>setTimeout(r,50))}})()`)
        const ded = await c.evalJs(`({gptNone:document.querySelectorAll('[data-ulane="antigravity:gpt-none"]').length,hasDed:!!document.querySelector('.u-ln[data-ulane="antigravity:gpt-5h"]:has(.u-lane)'),bars:document.querySelectorAll('.u-ln[data-ulane]:has(.u-lane)').length})`)
        assert.deepEqual(ded, { gptNone: 0, hasDed: true, bars: 6 }, 'dedicated GPT pool replaces gpt-none')
      }
      assert.deepEqual(await c.evalJs('window.__errors'), [])
    }
  } finally { await c.close() }
})

test('0.17.0 browser view: it keeps the places it works out, takes the worker\'s when they are new, sends none, and draws without a storage', skip, async () => {
  const L = (globalThis as any).BotLayout, t = await setup(), base = t.snap, raw = L.read(madeLayout(25, 2, true)); let told: any = {}
  t.handlers.plans = async () => ({ plans: told })
  try {
    const CARDS = `Object.fromEntries([...document.querySelectorAll('#map .c3 .node[data-bot^="bot-"]')].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return [e.dataset.bot, [r.left, r.top, r.width].map(Math.round)] }))`
    // Bots in two projects with groups, loaded anew. The page's own storage stays from one load to the next.
    const open = async (n: number) => {
      const bots = madeBots(n); t.snap = { ...base, ...madeSnap(bots, L.classifyBots(bots, raw), L.view(raw, { rev: 'made' })), flows: [], busy: [] }
      await t.open('web'); await t.evalJs(`sessionStorage.setItem('keep', '1')`)
      assert.ok(await t.waitFor(`mapPlans && Object.keys(mapPlans).length && document.querySelectorAll('#map .node[data-bot^="bot-"]').length === ${n} && !botControlMap.state.waiting`)); await sleep(300)
      assert.deepEqual(await t.evalJs('window.__errors'), []); return t.evalJs(CARDS)
    }
    const KEY = 'bc-web.mapPlans:v1', keep = (v: any) => t.evalJs(`localStorage.setItem('${KEY}', ${JSON.stringify(JSON.stringify(v))})`)
    const first = await open(24); assert.equal(Object.keys(first).length, 24)
    const { 'bot-025': added, ...rest } = await open(25); assert.ok(added); assert.deepEqual(rest, first, 'loaded again with one more bot: nobody moved')
    const kept = JSON.parse(await t.evalJs(`localStorage.getItem('${KEY}')`)), [sig] = Object.keys(kept), ids = Object.keys(kept[sig].seats); assert.equal(ids.length, 25)
    const other = structuredClone(kept[sig]), own = (id: string) => other.seats[id].slice(4, 6).join(), one = ids.find(id => other.seats[id][5] && ids.filter(o => own(o) === own(id)).length > 1)!, [a, b] = ids.filter(id => own(id) === own(one)); delete other.before; [other.seats[a], other.seats[b]] = [other.seats[b], other.seats[a]]
    told = { [sig]: other }; const right = await open(25); assert.notDeepEqual(right[a], first[a], 'the worker has places too: they are the ones shown')
    told = {}; await keep({ [sig]: other }); assert.deepEqual(await open(25), right, 'the same places, kept here')
    // The worker's are from before the groups: what this browser makes of them stays, until the worker has others.
    const plain = structuredClone(other); plain.circles = {}; for (const s of Object.values(plain.seats) as any[]) s[5] = ''
    told = { [sig]: plain }; const made = await open(25); await open(24); assert.deepEqual(await open(25), made, 'worked out from the old ones once, not at every load'); const { 'bot-026': more, ...stay } = await open(26); assert.ok(more); assert.deepEqual(stay, made, 'one more bot: nobody moved')
    told = { [sig]: other }; assert.deepEqual(await open(25), right, 'the worker has new ones: they are shown'); told = {}
    await keep({ [sig]: { v: 1 } }); assert.equal(Object.keys(await open(24)).length, 24, 'damaged: worked out anew')
    const off = (await t.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError') } })` })).identifier
    assert.equal(Object.keys(await open(24)).length, 24, 'a blocked storage: drawn all the same'); await t.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: off })
    assert.equal(t.proxied.some((l: string) => l.startsWith('POST') && /keepPlan/.test(l)), false); assert.equal(t.logs.some(l => /keepPlan/.test(l)), false, 'the worker was asked to keep nothing')
  } finally { await t.close() }
})
