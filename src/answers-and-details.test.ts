// 0.10.4: lines in one layer coloured by project, decisions as gold dots with a lit
// diamond, honest progress after answering a decision, LEAD/HELPER cards that keep their height, Meadow groups by kind,
// bold text in descriptions, details beside the content on wide windows, and one worker on several items.
// Real headless Chrome over CDP against an in-process read-only HTTP server serving src/. Nothing
// touches Orca or ~/.config/bot-control.
import { metaOf, VIEW, twoProjects } from './two-projects.ts'
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import './state.js'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { atRest, hasChrome, openChromeWithServer, sleep, withTimeout } from './chrome-helper.ts'
import { createAnswerBook, createService, questionSig } from './worker.mjs'

const skip = hasChrome ? {} : { skip: 'Chrome not installed' }
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))

const H = 3600000
// Shared LEAD and HELPER, a Harbor and a Meadow map, n decisions (Harbor and Meadow bots), the owner's lines into both maps.
function makeFixture(now: number, n: number) {
  const defs: any[] = [
    ['id-lead', 'LEAD', 'LEAD', 'shared', 'shared', 'shared', 'manager', 'left', 'shield', 'lead', false, 1],
    ['id-helper', 'HELPER', 'HELPER', 'shared', 'shared', 'shared', 'ops', 'right', 'wrench', 'ops', false, 2],
    ['id-harbor-mgr', 'HARBOR-LEAD', 'Manager', 'harbor', 'coordination', 'hub', 'manager', 'center', 'compass', 'harbor-skipper', false, 1],
    ['id-harbor-helper', 'HARBOR-HELPER', 'Ops', 'harbor', 'coordination', 'ops', 'ops', 'right', 'wrench', 'harbor-helper', false, 2],
    ['id-harbor-lap', 'HARBOR-LAPTOP', 'Laptop', 'harbor', 'coordination', 'ops', 'remote', 'left', 'server', '', true, 3],
    ['id-harbor-gift', 'HARBOR-BERTH-GIFT-CARDS', 'Gift Cards', 'harbor', 'docks', 'docks', 'member', null, 'flag', 'harbor-berth-gift-cards', false, 1],
    ['id-harbor-boat', 'HARBOR-BOAT-REPAIRS', 'Boat Repairs', 'harbor', 'docks', 'docks', 'member', null, 'ticket', 'harbor-boat-repairs', false, 2],
    ['id-harbor-crew', 'HARBOR-CREW-ROSTERS', 'Crew Rosters', 'harbor', 'crew', 'crew', 'member', null, 'inbox', 'harbor-crew-rosters', false, 1],
    ['id-meadow-mgr', 'MEADOW-LEAD', 'Manager', 'meadow', 'coordination', 'hub', 'manager', 'center', 'compass', 'meadow-lead', false, 1],
    ['id-meadow-helper', 'MEADOW-HELPER', 'Ops', 'meadow', 'coordination', 'ops', 'ops', 'right', 'wrench', 'meadow-helper', false, 2],
    ['id-meadow-lan', 'MEADOW-LANTERN', 'Lantern', 'meadow', 'seeds', 'seeds', 'member', null, 'map', 'meadow-lantern', false, 1],
    ['id-meadow-ott', 'MEADOW-OTTER', 'Otter', 'meadow', 'seeds', 'seeds', 'member', null, 'users', 'meadow-otter', false, 2]
  ]
  const bots = defs.map(b => b[0])
  const meta: any = {}, places: any = {}, icons: any = {}, home: any = {}, chats: any = {}
  for (const [id, name, display, project, group, place, role, side, icon, folder, remote, order] of defs) {
    meta[id] = { id, name, display, project, group, place, role, side, icon, folder, remote, order }
    places[id] = place; icons[id] = icon
    if (!remote) { home[id] = 'tok-home-' + id; chats[id] = [['tok-home-' + id, 'Home', true, now - 0.5 * H]] }
  }
  const f = (id: string, a: string, b: string, ago: number) => ({ id, a, b, kind: id.startsWith('me') ? 4 : 2, time: now - ago, title: id, waiting: false, inferred: false, answered: 0 })
  const flows = [f('me1', 'ME', 'id-harbor-mgr', 7 * 60000), f('me2', 'ME', 'id-meadow-mgr', 9 * 60000), f('me3', 'ME', 'id-lead', 5 * 60000),
    f('f1', 'id-lead', 'id-helper', 0.5 * H), f('f2', 'id-harbor-mgr', 'id-harbor-helper', 2 * H), f('f3', 'id-meadow-mgr', 'id-meadow-helper', 1.4 * H)]
  const x = (o: any) => ({ links: [], events: [], ...o })
  const items: any[] = [['id-harbor-helper', 901, 'waiting', 'Check Laptop sync', '', 'tok-901', x({ uid: 'u901', waitAt: now - H, note: 'Waiting on Laptop' })]]
  for (let k = 0; k < n; k++) {
    const bot = k % 2 ? 'id-meadow-ott' : 'id-harbor-gift', num = 400 + k
    items.push([bot, num, 'needs_you', 'Decision ' + num, 'Pick?\n- Yes\n- No', 'tok-' + num, x({ uid: 'u' + num, createdAt: now - 1.5 * H, options: [{ prompt: 'Pick?', options: ['Yes', 'No'], recommended: 0 }] })])
  }
  return {
    schema: 2, layout: VIEW, at: now, bots, meta, places, icons, flows, relations: [], items, workers: [],
    unlinked: [], home, chats, busy: [], panes: [],
    remoteBots: { 'id-harbor-lap': { where: 'Laptop', lastSeen: now - 4 * 24 * H } }, warnings: [], asks: []
  }
}
const decisionItems = (now: number, n: number) => makeFixture(now, n).items

function makeUsage(now: number) {
  const DAY = 24 * H
  const ag = (bot: string | null, c: number) => ({
    bot, today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1], chat: c * 0.3, worker: c * 0.7,
    models: { 'claude-opus-5-5': { today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1] } }
  })
  return {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / H) * H - 23 * H, from7d: now - 7 * DAY,
    today: now - DAY, day0: now - 7 * DAY, hourNow: 23, plans: { claude: 'Max' },
    models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]) }],
    agents: [ag('id-meadow-mgr', 1200000), ag('id-harbor-gift', 900000), ag('id-lead', 700000), ag('id-helper', 600000), ag(null, 4000000)],
    credit: { used: 3.5, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), calls: 100, dbs: 2, at: now },
    totals: { today: [820000, 1640000, 16400000, 5740000], week: [2500000, 5000000, 48000000, 17500000] },
    limits: [{ provider: 'claude', window: 'weekly', minutes: null, used: 3, left: 97, resetsAt: now + 5 * H, at: now - 60000, stale: false }],
    sources: { files: 100, claude: 100, codex: 0, antigravity: 0, sessions: 80, mapped: 70, unmapped: 10 }, via: 'local'
  }
}

// saved: the map in storage (shown first, as "saved map"); gate: the live snapshot waits for __release().
function makePreload({ snap, usage, theme, saved = null, gate = false, keep = false }: any) {
  return `
    if (!${keep}) sessionStorage.clear();
    window.__botControlTest = true; window.__errors = [];
    window.addEventListener('error', e => window.__errors.push(String(e.message || e)));
    window.__snap = ${JSON.stringify(snap)}; window.__usage = ${JSON.stringify(usage)}; window.__saved = ${JSON.stringify(saved)};
    window.__gate = ${gate} ? new Promise(r => { window.__release = r }) : null;
    window.orca = {
      on() {}, storage: { async get(k) { const v = sessionStorage.getItem(k); return v ? JSON.parse(v) : k === 'uiState' ? { v: 2, at: 0, project: 'harbor' } : k === 'lastSnapshot' ? window.__saved : null }, async set(k, v) { sessionStorage.setItem(k, JSON.stringify(v)) } },
      plugin: {
        on(n, f) { if (n === 'live') { window.__live = f; if (location.pathname === '/panel.html') new EventSource('/__push').onmessage = e => f(JSON.parse(e.data)) } },
        async request(n) {
          const st = { source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.4' };
          if (n === 'snapshot') { if (window.__gate) await window.__gate; return { ...JSON.parse(JSON.stringify(window.__snap)), ...st }; }
          if (n === 'status') return st;
          if (n === 'messages') return { changed: false };
          if (n === 'usage') return JSON.parse(JSON.stringify(window.__usage));
          if (n === 'answer' || n === 'answerUndo' || n === 'answers') { // the real answer book, in the test's server
            const r = await fetch('/__book', { method: 'POST', body: JSON.stringify([n, arguments[1] || {}]) }); return r.json()
          }
          return { ok: true };
        }
      },
      shell: { async openExternal() { return { opened: true }; } }
    };
    if (document.documentElement) document.documentElement.classList.add(${JSON.stringify(theme)});
    else document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add(${JSON.stringify(theme)}), { once: true });
  `
}

async function openChrome() {
  // The worker's side of answers: the real book with an Orca that only counts, shared by every window of this Chrome.
  const host: any = { items: [], sent: [], mode: 'ok', store: null, windows: new Set<http.ServerResponse>() }
  host.start = () => {
    host.book?.stop()
    host.book = createAnswerBook({
      service: () => ({
        askRow: (b: string, n: number) => { const i = host.items.find((x: any) => x[0] === b && x[1] === n); return i ? { open: i[2] === 'needs_you', q: questionSig(i), labels: i[6].options.flatMap((o: any) => o.options) } : null },
        answer: async (a: any) => { host.sent.push(a); await sleep(250); if (host.mode === 'fail') throw new Error('orca: bot is archived'); return { ok: true, messageId: 'm' } }
      }),
      load: async () => host.store, save: async (v: any) => { host.store = JSON.parse(JSON.stringify(v)) },
      post: (v: any) => { for (const w of host.windows) w.write('data: ' + JSON.stringify({ answers: v }) + '\n\n') }
    } as any)
  }
  host.start()
  const { baseUrl, send, on, evalJs, close } = await openChromeWithServer({
    rootDir: SRC_DIR,
    prefix: 'bc-answers-',
    windowSize: '1400,1000',
    extraHandler: (req, res) => {
      if (req.url === '/__book') {
        let b = ''; req.on('data', c => b += c).on('end', async () => { const [n, a] = JSON.parse(b), r = await (n === 'answer' ? host.book.pick(a) : n === 'answerUndo' ? host.book.undo(a) : host.book.list()); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)) })
        return true
      }
      if (req.url === '/__push') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); res.write(':\n\n'); host.windows.add(res); req.on('close', () => host.windows.delete(res))
        return true
      }
      if (req.url === '/__two') {
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><body style="margin:0;display:flex"><iframe src="/panel.html" style="width:50%;height:990px;border:0"></iframe><iframe src="/panel.html" style="width:50%;height:990px;border:0"></iframe>')
        return true
      }
    },
    onClose: () => host.book.stop()
  })
  let preloadId: string | null = null
  // ready: what to wait for after load ('map' = the live map drawn; 'saved' = the saved map drawn, live held back).
  const boot = async (n: number, opts: any = {}) => {
    const now = Date.now(), snap: any = makeFixture(now, n)
    opts.mutate?.(snap)
    host.items = snap.items; if (!opts.keep) { host.sent.length = 0; host.mode = 'ok'; host.store = null; host.start() }
    const saved = opts.saved == null ? null : { ...makeFixture(now - 60000, opts.saved), savedAt: now - 60000, savedSource: 'Den Desktop', v: 5 }
    await send('Emulation.setDeviceMetricsOverride', { width: opts.width || 1200, height: opts.height || 1000, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: opts.theme || 'dark' }, { name: 'prefers-reduced-motion', value: opts.motion ? 'no-preference' : 'reduce' }] })
    await send('Emulation.setScrollbarsHidden', { hidden: true })
    if (preloadId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preloadId }) } catch {} }
    preloadId = (await send('Page.addScriptToEvaluateOnNewDocument', { source: makePreload({ snap, usage: opts.usage || makeUsage(now), theme: opts.theme || 'dark', saved, gate: !!saved, keep: !!opts.keep }) })).identifier
    let off = () => {}
    const loaded = new Promise<void>(res => { off = on('Page.loadEventFired', () => { off(); res() }) })
    try { await send('Page.navigate', { url: `${baseUrl}/panel.html` }); await withTimeout(loaded, 15000, 'navigate') } finally { off() }
    for (const t = Date.now(); !await evalJs(`!!document.querySelector('#map .node.me,.bl-home')`); await sleep(60)) if (Date.now() - t > 30000) throw Error('the map did not come up in 30 s')
    await evalJs(`Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000) })))`)
    await sleep(opts.settle ?? 400)
    await atRest(evalJs)
  }
  const mouse = (type: string, x: number, y: number, extra: any = {}) => send('Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...extra })
  const click = async (x: number, y: number) => {
    await mouse('mouseMoved', x, y, { buttons: 0 })
    await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
    await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 })
  }
  const key = async (k: string, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, modifiers, windowsVirtualKeyCode: k === 'Tab' ? 9 : k === 'Enter' ? 13 : 0, ...(k === 'Enter' ? { text: '\r' } : {}) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, modifiers, windowsVirtualKeyCode: k === 'Tab' ? 9 : 0 })
  }
  return { send, evalJs, boot, mouse, click, key, close, host }
}


const S = (globalThis as any).BotState
S.useLayout((globalThis as any).BotLayout.table(VIEW))
const iso = (at: number) => new Date(at).toISOString()
const Meadow = [['a', 'MEADOW-LEAD', 'meadow-lead'], ['b', 'MEADOW-HELPER', 'meadow-helper'], ['c', 'MEADOW-LANTERN', 'meadow-lantern'], ['d', 'MEADOW-OTTER', 'meadow-otter'], ['e', 'MEADOW-JUNIPER', 'meadow-juniper'],
  ['g', 'MEADOW-PATHS', 'meadow-paths'], ['i', 'MEADOW-SPARROW', 'old-sparrow'], ['j', 'MEADOW-OLD-HARVEST', 'meadow-harvest'], ['k', 'MEADOW-APPLE-PRESS', 'meadow-press']]
  .map(([id, name, folder]) => ({ id, name, folder }))
const byGroup = (meta: any) => { const o: any = {}; for (const m of Object.values<any>(meta)) (o[m.group] ||= []).push(m.display); return o }

// ---- Meadow groups ----
test('0.10.4 Meadow groups: Seeds, Paths, Harvest & Press; Barn only once its bots exist; a renamed bot keeps its place', () => {
  const g = byGroup(metaOf(Meadow))
  assert.deepEqual(g.seeds.sort(), ['Juniper', 'Lantern', 'Otter'])
  assert.deepEqual([g.paths, g.harvest_press.sort()], [['Paths'], ['Apple Press', 'Harvest', 'Sparrow']])
  assert.equal(g.coordination.length, 2)
  assert.equal(g.barn, undefined); assert.equal(g.ungrouped, undefined)
  const more = byGroup(metaOf([...Meadow, { id: 's', name: 'MEADOW-VISITORS' }, { id: 'z', name: 'MEADOW-MARKET' }] as any))
  assert.equal(more.barn.length, 2)
  // Under an older name the entry knows (was): same group, and the entry's label.
  const re: any = metaOf([{ id: 'j', name: 'MEADOW-HARVEST', folder: 'meadow-harvest' }, { id: 'k', name: 'MEADOW-PRESS', folder: 'meadow-press' }] as any)
  assert.deepEqual([re.j.group, re.j.display, re.k.group, re.k.display], ['harvest_press', 'Harvest', 'harvest_press', 'Apple Press'])
  assert.deepEqual(S.PROJECT_GROUPS.meadow.filter((x: any) => x.id !== 'ungrouped').map((x: any) => x.title), ['Coordination', 'Seeds', 'Paths', 'Harvest & Press', 'Barn'])
  assert.deepEqual(S.PROJECT_GROUPS.harbor.map((x: any) => x.id), ['coordination', 'docks', 'cargo', 'crew', 'lights', 'slipway', 'ungrouped'], 'Harbor groups unchanged')
})

// MEADOW-OLD-HARVEST became MEADOW-HARVEST in Orca (same bot id); mail, usage and a client list may still say the old name.
test('0.10.4 rename: MEADOW-HARVEST and old MEADOW-OLD-HARVEST data are one card in Harvest & Press', async () => {
  const REL = '99999999-0000-4000-8000-000000000001', MGR = '44444444-0000-4000-8000-000000000001', t = Date.UTC(2026, 11, 21)
  const ask = (id: string, name: string, at: number) => ({ id, type: 'question', from_handle: 'x', to_handle: 'bot:' + MGR, subject: 'Ship ' + id + '?', body: 'b', created_at: iso(at), payload: JSON.stringify({ botRequest: { from: name, to: 'MEADOW-LEAD' } }) })
  const snapOf = async (clientBots: any[], now = 'MEADOW-HARVEST') => createService((async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: MGR, name: 'MEADOW-LEAD' }, { id: REL, name: now }], clients: [{ name: 'Laptop', bots: clientBots }] }
    if (cmd.startsWith('orchestration inbox')) return { messages: [ask('m-old', 'MEADOW-OLD-HARVEST', t - 2 * H), ask('m-new', 'MEADOW-HARVEST', t - H)] }
    return { bots: [], workers: [], messages: [], items: [], chats: [], worktrees: [], page: {} }
  }) as any, () => t, twoProjects).snapshot(undefined, true) as any
  const FAR = 'HARBOR-LAPTOP' // only the layout file names it, on another computer: it always has a card, as away
  for (const now of ['MEADOW-HARVEST', 'MEADOW-OLD-HARVEST']) {
    const s = await snapOf([{ name: 'MEADOW-OLD-HARVEST' }, { name: 'MEADOW-HARVEST' }], now)
    assert.deepEqual([...s.bots].sort(), [MGR, REL, FAR].sort(), 'no second card (' + now + ')')
    assert.deepEqual([s.meta[REL].group, s.meta[REL].display], ['harvest_press', 'Harvest'])
    assert.deepEqual(s.flows.filter((f: any) => f.a === REL).map((f: any) => f.id).sort(), ['m-new', 'm-old'], 'both names draw the one line')
    const use = (bot: string) => ({ bot, today: [1, 0, 0, 0], week: [2, 0, 0, 0], models: {} })
    const rows = S.usageAgents([use('MEADOW-OLD-HARVEST'), use('MEADOW-HARVEST'), use(REL)], s.meta)
    assert.equal(rows.length, 1); assert.deepEqual([rows[0].bot, rows[0].today[0], rows[0].week[0]], [REL, 3, 6])
  }
  // A different bot that really has the old name (its own id) stays its own bot.
  const other = '99999999-0000-4000-8000-000000000002', s2 = await snapOf([{ id: other, name: 'MEADOW-OLD-HARVEST' }])
  assert.deepEqual([...s2.bots].sort(), [MGR, REL, other, FAR].sort()); assert.equal(S.usageAgents([{ bot: 'MEADOW-OLD-HARVEST', today: [1, 0, 0, 0], week: [1, 0, 0, 0] }], s2.meta)[0].bot, other)
})

// ---- Answers: the worker decides, one per question ----
function bookOf() {
  const o: any = { t: Date.UTC(2026, 11, 21), row: { open: true, q: 'Resolve?', labels: ['Yes', 'No'] }, sent: [], fail: null, store: null, timers: [] as any[], posts: [] as any[] }
  o.start = () => createAnswerBook({
    service: () => ({ askRow: () => o.row, answer: async (a: any) => { o.sent.push(a.label); if (o.fail) throw o.fail; return { ok: true, messageId: 'm' } } }),
    load: async () => o.store, save: async (v: any) => { o.store = JSON.parse(JSON.stringify(v)) }, post: (v: any) => o.posts.push(v), clock: () => o.t,
    later: (f: any) => { const x = { f, on: true }; o.timers.push(x); return x }, drop: (x: any) => { if (x) x.on = false }
  } as any)
  o.book = o.start()
  o.run = async () => { for (const x of o.timers.splice(0)) if (x.on) await x.f() }
  o.pick = (id: string, label = 'Yes', more: any = {}) => o.book.pick({ id, bot: 'b', number: 62, label, q: 'Resolve?', ...more })
  o.now = async () => (await o.book.list()).list.map((e: any) => [e.id, e.label, e.phase, e.reason].filter(Boolean).join(' '))
  return o
}
test('0.10.4 answers: one question, one message, whatever the window, the time or a changed updatedAt; sent again only when Sam asks after 3 minutes', async () => {
  const o = bookOf()
  const [a, b] = await Promise.all([o.pick('a1'), o.pick('b1', 'No')]); assert.deepEqual([a.id, b.id], ['a1', 'a1'], 'the first press stands')
  assert.deepEqual(o.sent, [], 'nothing goes in the undo time'); await o.run(); assert.deepEqual([o.sent, await o.now()], [['Yes'], ['a1 Yes sent']])
  await o.pick('b2', 'No'); await o.pick('b2x', 'No', { again: 'a1' }); await o.run(); assert.equal(o.sent.length, 1)
  o.t += 181000; await o.pick('b3', 'No'); await o.run(); assert.equal(o.sent.length, 1, 'late, but nobody chose to answer again')
  await o.pick('b4', 'No', { again: 'a1' }); await o.pick('b5', 'Yes', { again: 'a1' }); await o.run(); assert.deepEqual(o.sent, ['Yes', 'No'])
  // A new question on the item is free at once; the old one's window cannot answer it by mistake.
  o.row = { open: true, q: 'Second?', labels: ['Yes', 'Stop'] }; assert.deepEqual(await o.now(), [])
  assert.equal((await o.pick('c1')).reason, 'not_open'); assert.equal((await o.pick('c2', 'Stop', { q: 'Second?' })).ok, true)
  // The question changes in the undo time: that choice does not go.
  o.row = { open: true, q: 'Third?', labels: ['Yes', 'Stop'] }; await o.run(); assert.equal(o.sent.length, 2)
  // An item missing from a read says nothing.
  await o.pick('d1', 'Stop', { q: 'Third?' }); await o.run(); const r = o.row; o.row = null; assert.equal((await o.now()).length, 1); o.row = r; assert.equal((await o.now()).length, 1)
})
test('0.10.4 answers: Undo really stops it, also before the press arrives; a failure can be answered again', async () => {
  const o = bookOf()
  await o.pick('a1'); assert.equal((await o.book.undo({ id: 'a1' })).ok, true); await o.run(); assert.deepEqual([o.sent, await o.now()], [[], []])
  await o.book.undo({ id: 'a2' }); assert.equal((await o.pick('a2')).ok, false); await o.run(); assert.equal(o.sent.length, 0)
  o.fail = new Error('bot is archived'); await o.pick('a3'); await o.run(); assert.match((await o.now())[0], /^a3 Yes failed send_failed/)
  o.fail = Object.assign(new Error('x'), { detail: { command: 'orchestration send', code: 'TIMEOUT', stderr: '' } }); await o.pick('a4'); await o.run(); assert.match((await o.now())[0], /unknown/)
  o.fail = null; await o.pick('a5', 'No'); await o.run(); assert.deepEqual(await o.now(), ['a5 No sent']); assert.equal((await o.book.undo({ id: 'a5' })).ok, false)
})
test('0.10.4 answers: a restarted worker keeps what was sent and sends nothing by itself', async () => {
  const o = bookOf(); await o.pick('a1'); await o.run(); o.book = o.start(); assert.deepEqual(await o.now(), ['a1 Yes sent']); await o.pick('b1', 'No'); await o.run(); assert.equal(o.sent.length, 1)
  o.store.list[0].phase = 'undo'; o.book = o.start(); assert.deepEqual(await o.now(), ['a1 Yes failed closed'])
  o.store.list[0].phase = 'sending'; o.book = o.start(); assert.deepEqual(await o.now(), ['a1 Yes failed unknown']); await o.run(); assert.equal(o.sent.length, 1)
})
test('0.10.4 answers in state: a sent answer leaves "waiting" and counts beside it; three minutes later it counts again', () => {
  const now = Date.now(), snap: any = makeFixture(now, 3)
  const of = (answering: any) => { const s = S.deriveState({ ...snap, answering }, now, new Set()); return [s.decisions.length, s.totalHanded, s.projects.harbor.handedCount] }
  assert.deepEqual(of({}), [3, 0, 0])
  assert.deepEqual(of({ 'id-harbor-gift#400': 'sending' }), [3, 0, 0], 'pressed is not yet handed over')
  assert.deepEqual(of({ 'id-harbor-gift#400': 'sent' }), [3, 1, 1])
  assert.deepEqual(of({ 'id-harbor-gift#400': 'late' }), [3, 0, 0])
})

// ---- In Chrome ----
const both = (s: any) => { const f = (id: string, a: string, b: string, ago: number) => ({ id, a, b, kind: 2, time: s.at - ago, title: id, waiting: false, inferred: false, answered: 0 })
  s.flows.push(f('x1', 'id-helper', 'id-meadow-mgr', 6e5), f('x2', 'id-lead', 'id-harbor-mgr', 6e5), f('x3', 'id-harbor-mgr', 'id-meadow-mgr', 9e5), f('x4', 'id-meadow-mgr', 'id-harbor-mgr', 3e5)); s.answer = 'send' }
const BOX = `(() => { const o = {}; const q = (k, e) => { if (!e) return; const r = e.getBoundingClientRect(); o[k] = [r.left + scrollX, r.top + scrollY, r.width, r.height].map(v => +v.toFixed(1)) };
  for (const s of ['.top', '.tabs', '#work-strip', '#map', '#usage', '.views']) q(s, document.querySelector(s));
  // A card may stand out (larger) while its bot is looked at; its place is its middle.
  for (const e of document.querySelectorAll('#map .node[data-bot]')) if (getComputedStyle(e.parentNode).visibility !== 'hidden') { q(e.dataset.bot, e); const [x, y, w, h] = o[e.dataset.bot]; o[e.dataset.bot] = [x + w / 2, y + h / 2] } return o })()`
const far = (a: any, b: any) => Object.keys({ ...a, ...b }).map(k => [k, a[k] && b[k] ? Math.max(...a[k].map((v: number, i: number) => Math.abs(v - b[k][i]))) : 999] as [string, number]).filter(x => x[1] > 0.05)
const COUNT_LAYOUTS = `(() => { window.__lay = 0; const f = botControlMap.layout; botControlMap.layout = (...a) => { const w = botControlMap.state.W; f(...a); if (botControlMap.state.W !== w) window.__lay++ } })()`

// Four Chromes side by side; each part stands alone, so one that cannot run fails only its own test.
type Part = (c: any, out: any) => Promise<void>
const PARTS: Record<string, Part>[] = [{}, {}, {}, {}], runs: Promise<any>[] = []
async function part(name: string) {
  const k = PARTS.findIndex(p => name in p)
  if (!runs.length) for (let i = 0; i < PARTS.length; i++) runs.push(runPart(i))
  const o = await runs[k]
  if (o[name].failed) throw o[name].failed
  assert.deepEqual(o[name].errors, []); return o[name]
}
async function runPart(k: number) {
    const c = await openChrome(), all: any = {}
    try { for (const [n, f] of Object.entries(PARTS[k])) { const out: any = all[n] = {}; try { await f(c, out); out.errors = await c.evalJs('window.__errors') } catch (e: any) { out.failed = e } } } finally { await c.close() }
    return all
}
PARTS[0].heights = async ({ evalJs, boot }, out) => {
    // LEAD / HELPER height, every state at the widths that moved in 0.10.3.
    out.heights = {}
    for (const width of [340, 390, 480, 1200]) {
      await boot(0, { width }); const read = `(() => { const q = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top + scrollY, r.height].map(v => +v.toFixed(1)) }; return map.hidden?[q('[data-row="id-lead"]'),q('[data-row="id-helper"]'),q('#bot-list')]:[q('#map .node[data-bot="id-lead"]'), q('#map .node[data-bot="id-helper"]'), q('#map')] })()`
      const base = await evalJs(read), moved: any = {}
      for (const [name, o] of Object.entries<any>({ chat: { chat: 1 }, workers: { w: 2 }, both: { chat: 1, w: 2 }, done: { done: 16 }, 'done 9': { done: 9 }, all: { chat: 1, w: 2, done: 16, wait: 1 }, decision: { chat: 1, w: 1, dec: 1 } })) {
        await evalJs(`(() => { const now = Date.now(), H = 3600000, items = [], workers = []; const add = (n, st, k) => { for (let i = 0; i < n; i++) { const num = 700 + items.length; items.push(['id-helper', num, 'in_progress', k + i, '', 't' + num, { uid: 'u' + num, createdAt: now - H, links: [], events: [] }]); workers.push(['id-helper', num, k + i, st, now - 2 * H, 'r', st === 'In progress' ? null : now - H, 'ended', k + i]) } };
          add(${o.w || 0}, 'In progress', 'run'); add(${o.done || 0}, 'Completed', 'done'); ${o.wait ? `items.push(['id-helper', 990, 'waiting', 'W', '', 't', { uid: 'w', waitAt: now - H, note: 'Waiting', links: [], events: [] }]);` : ''} ${o.dec ? `items.push(['id-helper', 991, 'needs_you', 'D', 'Pick?', 't', { uid: 'd', createdAt: now - H, options: [{ prompt: 'Pick?', options: ['Yes', 'No'] }], links: [], events: [] }]);` : ''}
          window.__live({ items, workers, busy: ${o.chat ? "['id-helper']" : '[]'} }) })()`); await sleep(130)
        const r = await evalJs(read); moved[name] = Math.max(...r.flatMap((x: number[], i: number) => x.map((v, j) => Math.abs(v - base[i][j]))))
      }
      out.heights[width] = moved
    }

}
PARTS[1].answers = async ({ evalJs, boot, host }, out) => {
    // Answers: 100 ms, once, everywhere, across a reload, late, moved on, failed.
    const row = `document.querySelector('#now .task[data-number="400"]')`
    const ANS = `(() => { const t = ${row}; return t && { h: t.getBoundingClientRect().height, on: t.querySelector('.opt.on .ol')?.textContent, spin: !!t.querySelector('.opt.on .spin'), off: [...t.querySelectorAll('.opt')].every(b => b.disabled), foot: t.querySelector('.answered .an-t')?.textContent || t.querySelector('.answered')?.textContent || '', chat: !!t.querySelector('.dq-foot [data-act=chat]'), owner: document.querySelector('.me-d').textContent, sent: 0 } })()`
    const ansOf = async () => ({ ...(await evalJs(ANS)), sent: host.sent.length })
    await boot(2, { mutate: both, motion: true }); await evalJs(`document.getElementById('tab-now').click()`); await sleep(300)
    const A: any = out.ans = { before: await ansOf() }
    A.press = await evalJs(`(async () => { const t0 = performance.now(); ${row}.querySelector('.opt').click(); await new Promise(r => requestAnimationFrame(r)); return { ms: performance.now() - t0, ...${ANS} } })()`)
    await evalJs(`${row}.querySelectorAll('.opt').forEach(b => b.click())`); await sleep(5600)
    A.sent = await ansOf(); A.delivered = [...host.sent]; A.say = await evalJs(`document.getElementById('ans-live').textContent`)
    await evalJs(`document.getElementById('tab-map').click()`); await sleep(400)
    A.owner = await evalJs(`document.querySelector('.me-d').textContent`)
    A.card = await evalJs(`document.querySelector('.node[data-bot="id-harbor-gift"] .att')?.textContent`)
    await boot(2, { mutate: both, keep: true }); await evalJs(`document.getElementById('tab-now').click()`); await sleep(300)
    A.again = await ansOf(); A.stillSpin = await evalJs(`${row}.querySelector('.spin').getAnimations().length`)
    await evalJs(`(() => { for (const p of answers.values()) p.at = Date.now() - 185000; render(); tickAnswers() })()`); await sleep(150); A.late = await ansOf()
    await evalJs(`document.getElementById('tab-map').click()`); await sleep(400); A.lateOwner = await evalJs(`document.querySelector('.me-d').textContent`); await evalJs(`document.getElementById('tab-now').click()`); await sleep(200)
    // The bot asks something new on the same item: the old mark goes, the new options are free.
    await evalJs(`(() => { const items = JSON.parse(JSON.stringify(window.__snap.items)), i = items.find(x => x[1] === 400); i[4] = 'Second?'; i[6].options = [{ prompt: 'Second?', options: ['Go', 'Stop'], recommended: 0 }]; i[6].updatedAt = Date.now(); window.__live({ items }) })()`); { const i = host.items.find((x: any) => x[1] === 400); i[4] = 'Second?'; i[6].options = [{ prompt: 'Second?', options: ['Go', 'Stop'], recommended: 0 }]; await host.book.list() }; await sleep(300); A.fresh = await ansOf()
    host.mode = 'fail'; await evalJs(`(() => { ${row}.querySelector('.opt').click() })()`); await sleep(5600); A.failed = await ansOf()

}
// Two windows of one Orca (two frames of one page), one book.
PARTS[2].windows = async ({ send, evalJs, boot, host }, out) => {
  await boot(3, { mutate: both, width: 1800 }); await send('Page.navigate', { url: (await evalJs('location.origin')) + '/__two' }); await sleep(2500)
  const w = (i: number, js: string) => evalJs(`frames[${i}].eval(${JSON.stringify(js)})`), row = (n: number) => `document.querySelector('#now .task[data-number="${n}"]')`
  const see = (i: number, n: number) => w(i, `(() => { const t = ${row(n)}; return [t.querySelector('.opt.on .ol')?.textContent || '', [...t.querySelectorAll('.opt')].every(b => b.disabled), t.querySelector('.answered')?.innerText.replace(/\\s+/g, ' ') || ''] })()`)
  const press = (i: number, n: number, k: number) => w(i, `${row(n)}.querySelector('.opt[data-i="${k}"]').click()`), sends = (n: number) => host.sent.filter((x: any) => x.number === n).map((x: any) => x.label)
  for (const i of [0, 1]) await w(i, `tabTo('now');document.querySelector('[data-filter="decisions"]')?.click()`); await sleep(400)
  const nums = [400, 402]
  await press(0, 400, 0); await sleep(300); out.undoSeen = await see(1, 400)
  await press(1, 402, 1); await press(1, 400, 1); await sleep(5700)
  out.sent = [await see(0, 400), await see(1, 400), await see(0, 402)]; out.sends = nums.map(sends); out.stored = host.store?.list.map((e: any) => [e.number, e.phase])
  // A note on the item (updatedAt) is not a new question; a window opened now knows it too.
  for (const i of host.items) i[6].updatedAt = Date.now()
  await evalJs(`frames[0].location.reload()`); await sleep(1800); await w(0, `tabTo('now');document.querySelector('[data-filter="decisions"]')?.click()`); await sleep(300)
  out.reopened = [await see(0, 400), await see(0, 402)]; await press(0, 402, 0); await sleep(5400); out.sends2 = nums.map(sends)
  // Late: nothing goes by itself; "Answer again", then a choice, sends one more.
  for (const e of host.store.list) e.at -= 185000; host.start(); await host.book.list()
  await evalJs(`(() => { for (const f of [0, 1]) frames[f].eval('orca.plugin.request("answers").then(v=>{v.rev+=1e6;syncAnswers(v)})') })()`); await sleep(500)
  out.late = await see(1, 400); out.lateButton = await w(1, `(() => { const b = ${row(400)}.querySelector('[data-act=again]'); b?.click(); return !!b })()`); await sleep(200); out.lateOpen = await see(1, 400); out.sends3 = nums.map(sends)
}
// Undo in one window while another opens in the 5 s.
PARTS[3].undo = async ({ send, evalJs, boot, host }, out) => {
  await boot(3, { mutate: both, width: 1800 }); await send('Page.navigate', { url: (await evalJs('location.origin')) + '/__two' })
  const waitFrame = async (i: number, expr: string, ms = 12000) => {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      try { if (await evalJs(`!!(frames[${i}] && (${expr}))`)) return } catch {}
      await sleep(60)
    }
    throw new Error(`frame ${i} did not become ready: ${expr}`)
  }
  const ready = (i: number) => `frames[${i}].document?.readyState === 'complete' && typeof frames[${i}].tabTo === 'function' && frames[${i}].document?.querySelector('#map .node.me') && frames[${i}].eval('!!st?.tasks.some(t => t.number === 400)')` // the Work list itself is drawn when its tab opens
  await waitFrame(0, ready(0)); await waitFrame(1, ready(1))
  const w = (i: number, js: string) => evalJs(`frames[${i}].eval(${JSON.stringify(js)})`), row = `document.querySelector('#now .task[data-number="400"]')`
  await w(0, `tabTo('now')`); await waitFrame(0, `frames[0].document?.querySelector('#now .task[data-number="400"] .opt')`)
  await w(0, `${row}.querySelector('.opt').click()`); await waitFrame(0, `frames[0].document?.querySelector('#now .task[data-number="400"] [data-act=undo]')`)
  // The old page answers until the new one replaces it: a mark on it tells them apart.
  await evalJs(`frames[1].__before = true; frames[1].location.reload()`)
  await waitFrame(1, `!frames[1].__before && ${ready(1)}`); await w(1, `tabTo('now')`)
  await waitFrame(1, `frames[1].document?.querySelector('#now .task[data-number="400"] .answered')?.innerText?.trim()`)
  out.other = await w(1, `${row}.querySelector('.answered')?.innerText || ''`)
  await w(0, `${row}.querySelector('[data-act=undo]').click()`); await sleep(5500)
  out.sent = host.sent.length; out.free = [await w(0, `[...${row}.querySelectorAll('.opt')].some(b => b.disabled)`), await w(1, `[...${row}.querySelectorAll('.opt')].some(b => b.disabled)`)]
}
// Opening the details with a quick press or Enter keeps the project, closing too (real input).
PARTS[3].flip = async ({ evalJs, boot, mouse, click, key }, out) => {
  const at = (sel: string) => evalJs(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width * .3, r.top + Math.min(20, r.height / 2)] })()`)
  out.flip = {}
  for (const width of [1200, 1512]) for (const [how, pid, id] of [['mouse', 'meadow', 'id-meadow-mgr'], ['Enter', 'meadow', 'id-meadow-mgr'], ['mouse', 'harbor', 'id-harbor-mgr']]) {
    await boot(1, { mutate: both, motion: true, width }); await click(...(await at('#ptab-' + pid)) as [number, number]); await sleep(900)
    const f = `#map .node[data-bot="${id}"] .face`, seen: any[] = [], look = async () => seen.push(await evalJs(`[ui.project, botControlMap.state.side === ui.project, !!ui.selected]`))
    if (how === 'Enter') { await evalJs(`document.querySelector('${f}').focus({ preventScroll: true })`); await key('Enter') } else { const p = await at(f) as [number, number]; await mouse('mouseMoved', p[0], p[1] + 15); await sleep(60); await click(...p) }
    await sleep(900); await look(); await click(...(await at('#detail .x')) as [number, number]); await sleep(900); await look()
    seen.push(await evalJs(`[document.activeElement.closest('.node')?.dataset.bot, peek.hidden, hoverBot]`), id)
    out.flip[[width, how, pid].join(' ')] = seen
  }
}
// The saved map has a bot's old name; once the live names arrive, Usage shows it as one row.
PARTS[3].alias = async ({ evalJs, boot }, out) => {
  const u = makeUsage(Date.now()), one = u.agents[1]
  u.agents.push({ ...one, bot: 'MEADOW-APP-OTTER' }, { ...one, bot: 'MEADOW-OTTER' }, { ...one, bot: 'id-meadow-ott' })
  const name = (s: any) => { Object.assign(s.meta['id-meadow-ott'], { name: 'MEADOW-OTTER', aliases: ['MEADOW-APP-OTTER'] }) }
  await boot(0, { mutate: name, usage: u, saved: 0 }); const rows = `[...document.querySelectorAll('#usage .u-ag')].map(e => e.innerText.replace(/\\s+/g, ' ')).filter(t => /otter/i.test(t)).length`
  await sleep(300); out.saved = await evalJs(rows); await evalJs('window.__release()'); await sleep(700); out.live = await evalJs(rows)
}
PARTS[1].bold = async ({ evalJs, boot }, out) => {
    // Descriptions: bold and lists, nothing else.
    await boot(1, { mutate: (s: any) => { both(s); s.items.find((i: any) => i[1] === 400)[6].context = '**What you see:** red at 5 s\n- **Recommended:** 30 s\n2 ** 3 <img src=x onerror="window.__pwn=1"> **<i>x</i>**' } })
    await evalJs(`document.getElementById('tab-now').click()`); await sleep(300)
    out.bold = await evalJs(`(() => { const c = document.querySelector('.ctx'); return { b: [...c.querySelectorAll('b')].map(x => x.textContent), text: c.textContent, other: c.querySelectorAll(':not(b)').length, pwn: window.__pwn || 0, h: c.clientHeight, lh: parseFloat(getComputedStyle(c).lineHeight) } })()`)

}
PARTS[1].worker = async ({ evalJs, boot }, out) => {
    // One worker linked to four items of one bot.
    await boot(0, { mutate: (s: any) => { const l = { id: 'w9', state: 'working', startedAt: s.at - H }; for (const n of [101, 102, 103, 104]) s.items.push(['id-helper', n, 'in_progress', 'Item ' + n, '', 't' + n, { uid: 'u' + n, createdAt: s.at - 2 * H, links: [l], events: [] }]); s.items.push(['id-helper', 105, 'in_progress', 'Alone', '', 't105', { uid: 'u105', createdAt: s.at, links: [], events: [] }]); s.workers.push(['id-helper', 104, 'Bot Control', 'In progress', s.at - H, '', null, '', 'w9']) } })
    await evalJs(`document.querySelector('#map .node[data-bot="id-helper"] .face').click()`); await sleep(400)
    out.now = await evalJs(`({ rows: [...document.querySelectorAll('#detail .s-now li')].map(l => l.textContent.match(/#1\\d\\d · [A-Za-z ,]+/)?.[0]), sub: document.querySelector('#detail .d-act').textContent })`)

}
PARTS[0].wide = async ({ evalJs, boot, send }, out) => {
    // Wide windows: the details beside the content.
    out.wide = {}
    for (const width of [1200, 2128, 2560, 3440]) {
      await boot(2, { width, height: 1300, mutate: both, motion: true }); await evalJs(COUNT_LAYOUTS)
      const o: any = out.wide[width] = { content: await evalJs(`document.querySelector('.views').getBoundingClientRect().width`), opens: {} }, a = await evalJs(BOX)
      for (const [name, js] of Object.entries({ card: `document.querySelector('#map .node[data-bot="id-helper"] .face').click()`, line: `openEdgeActivity({ key: 'ME|id-harbor-mgr', a: 'ME', b: 'id-harbor-mgr' })`, chip: `openDetail('id-harbor-crew', null)` })) {
        const box = `(() => { const r = document.querySelector('#map .node[data-bot="${({ card: 'id-helper', line: 'id-harbor-mgr', chip: 'id-harbor-crew' } as any)[name]}"]').getBoundingClientRect(); return [r.left, r.right] })()`, was = await evalJs(box)
        await evalJs(js); let mid = 0; for (let i = 0; i < 4; i++) { await sleep(40); mid = Math.max(mid, ...far(a, await evalJs(BOX)).map(x => x[1]), 0) }
        await sleep(400)
        const p = await evalJs(`(() => { const r = document.getElementById('detail').getBoundingClientRect(), v = document.querySelector('.views').getBoundingClientRect(); return { l: r.left - v.right, w: r.width, r: document.documentElement.clientWidth - r.right, title: document.querySelector('.d-name').textContent, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth } })()`)
        await atRest(evalJs, BOX)
        const b = await evalJs(BOX), moved = far(a, b), bots = Object.keys(a).filter(k => a[k].length === 2), seen = { was, now: await evalJs(box), col: await evalJs(`(() => { const r = document.getElementById('detail').getBoundingClientRect(); return [r.left, r.right] })()`), count: bots.length, by: bots.map(k => +(b[k][0] - a[k][0]).toFixed(1)).filter(Boolean) }; await evalJs(`document.querySelector('#detail > * .x, #detail .x').click()`); await sleep(400); await atRest(evalJs, BOX)
        o.opens[name] = { mid, moved, seen, p, back: far(a, await evalJs(BOX)), closed: await evalJs(`!document.body.classList.contains('picked')`) }
      }
      o.layouts = await evalJs('window.__lay')
      if (width === 2128) { await evalJs(`document.querySelector('#map .node[data-bot="id-helper"] .face').click()`); await sleep(400); const t = `document.getElementById('detail').getBoundingClientRect().top`; const y0 = await evalJs(t); await evalJs('scrollTo(0, 300)'); await sleep(120); o.scroll = [y0, await evalJs(t)]; await evalJs('scrollTo(0, 0)')
        // Resized over the edge with the details open: one form or the other, no flicker between them.
        o.resize = []; for (const w of [2110, 2098, 2097, 2090, 2098, 2128]) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: 1300, deviceScaleFactor: 1, mobile: false }); await sleep(250); const s = []; for (let i = 0; i < 4; i++) { s.push(await evalJs(`[document.body.classList.contains('side'), Math.round(document.querySelector('.views').getBoundingClientRect().width)].join()`)); await sleep(30) } o.resize.push([w, [...new Set(s)]]) } }
    }
}

test('0.10.4 LEAD and HELPER keep their height in every state (0.10.3: up to 38 px), so the maps stay put', skip, async () => {
  const { heights } = await part('heights')
  for (const [w, m] of Object.entries<any>(heights)) for (const [k, v] of Object.entries<any>(m)) assert.equal(v, 0, `${w} px ${k}: moved ${v} px`)
})
test('0.10.4 answering: spinner within 100 ms, sent once, the same after a reload, honest when late, options back on failure', skip, async () => {
  const { ans: a } = await part('answers')
  assert.ok(a.press.ms < 100, a.press.ms + ' ms'); assert.deepEqual([a.press.on, a.press.spin, a.press.off], ['Yes', true, true]); assert.match(a.press.foot, /^Sending to Gift Cards in [45] s$/)
  assert.equal(a.before.owner, '2 decisions waiting ›')
  assert.deepEqual([a.sent.on, a.sent.spin, a.sent.off, a.sent.sent, a.sent.foot], ['Yes', true, true, 1, 'Sent, waiting for Gift Cards to update #400'])
  assert.deepEqual(a.delivered, [{ bot: 'id-harbor-gift', number: 400, label: 'Yes' }])
  assert.equal(a.owner, '1 decision waiting · 1 sent ›'); assert.ok(a.say.includes('Gift Cards'), a.say); assert.match(a.card, /1 Answered/)
  assert.deepEqual([a.again.on, a.again.foot, a.again.sent, a.stillSpin], ['Yes', a.sent.foot, 1, 0])
  assert.deepEqual([a.late.spin, a.late.chat, a.late.foot, a.lateOwner], [false, true, 'Not handled yet by Gift Cards', a.before.owner])
  for (const k of ['press', 'sent', 'again', 'late']) assert.equal(a[k].h, a.before.h, k + ' keeps the row height')
  assert.deepEqual([a.fresh.on, a.fresh.off, a.fresh.foot], [undefined, false, '']);
  assert.equal(a.failed.off, false); assert.ok(a.failed.foot.includes('archived') || /could not|not sent|failed/i.test(a.failed.foot), a.failed.foot)
})
test('0.10.4 two windows: both show the one answer, a second choice sends nothing, late answers wait for "Answer again"', skip, async () => {
  const o = await part('windows')
  assert.equal(o.undoSeen[0], 'Yes'); assert.equal(o.undoSeen[1], true); assert.match(o.undoSeen[2], /^Sending to/)
  for (const s of o.sent) { assert.equal(s[1], true); assert.match(s[2], /^Sent, waiting for/) }
  assert.deepEqual(o.sent.map((s: any) => s[0]), ['Yes', 'Yes', 'No']); assert.deepEqual([o.sends, o.sends2, o.sends3], [[['Yes'], ['No']], [['Yes'], ['No']], [['Yes'], ['No']]])
  assert.deepEqual(o.stored.sort(), [[400, 'sent'], [402, 'sent']]); assert.deepEqual(o.reopened.map((s: any) => [s[0], s[1]]), [['Yes', true], ['No', true]])
  assert.match(o.late[2], /^Not handled yet/); assert.equal(o.late[1], true); assert.equal(o.lateButton, true); assert.equal(o.lateOpen[1], false)
})
test('0.10.4 undo: it stops the answer also when another window opened meanwhile', skip, async () => {
  const o = await part('undo'); assert.match(o.other, /^Sending to/); assert.deepEqual([o.sent, o.free], [0, [false, false]])
})
test('0.10.4 details: opened by a quick press or Enter and closed, the project stays and the map with it', skip, async () => {
  const { flip } = await part('flip')
  for (const [k, v] of Object.entries<any>(flip)) { const p = k.split(' ')[2], id = v.pop(); assert.deepEqual(v, [[p, true, true], [p, true, false], [id, true, null]], k + ': the focus is back on the card, no hover card opens by itself') }
})
test('0.10.4 usage: names that arrive after the saved map join a renamed bot in one row', skip, async () => {
  const o = await part('alias'); assert.ok(o.saved > 1, 'the saved map does not know the old name'); assert.equal(o.live, 1)
})
test('0.10.4 descriptions: **bold** and "- " lists only; other markup stays text', skip, async () => {
  const { bold } = await part('bold')
  assert.deepEqual(bold.b, ['What you see:', 'Recommended:', '<i>x</i>']); assert.ok(bold.text.includes('• Recommended: 30 s') && bold.text.includes('2 ** 3 <img src=x'), bold.text)
  assert.deepEqual([bold.other, bold.pwn], [0, 0]); assert.ok(bold.h <= bold.lh * 2 + 1, 'still two lines')
})
test('0.10.4 one worker linked to several items: each says Worker running, the bot still has one worker', skip, async () => {
  const { now } = await part('worker')
  assert.deepEqual(now.rows.filter(Boolean).sort(), ['#101 · Worker running', '#102 · Worker running', '#103 · Worker running', '#104 · Worker running', '#105 · In progress, no worker'])
  assert.match(now.sub, /1 Worker(?!s)/)
})
test('0.10.4 wide windows: the details open beside the content; the map moves only for a bot they would cover, all of it by the same, and that card is seen whole; it keeps its size; under 2098 px as before', skip, async () => {
  const { wide } = await part('wide')
  assert.equal(wide[2128].content, 1362); assert.ok(wide[2560].content > 1700 && wide[3440].content > wide[2560].content && wide[3440].content <= 1912, 'content grows to its limit')
  for (const w of [2128, 2560, 3440]) {
    for (const [k, o] of Object.entries<any>(wide[w].opens)) {
      // A bot they would cover: every card goes left by as much, and that one shows whole, clear of the column on one side. Else nothing moves at all.
      const own = ({ card: 'id-helper', line: 'id-harbor-mgr', chip: 'id-harbor-crew' } as any)[k], say = `${w} ${k}: ${JSON.stringify(o.seen)}`, { was, now, col, by } = o.seen, hid = was[1] > col[0] && was[0] < col[1]
      assert.deepEqual([o.back, o.closed], [[], true], say); assert.equal(by.length > 0, hid, say); assert.ok(now[0] >= 0 && now[1] <= w && (now[1] <= col[0] || now[0] >= col[1]), say + ' ' + own)
      if (hid) assert.ok(by.every((v: number) => v < 0 && Math.abs(v - by[0]) < .5) && by.length === o.seen.count, say); else assert.deepEqual([o.mid, o.moved], [0, []], say)
      assert.ok(o.p.l === 24 && o.p.w >= 320 && o.p.w <= 420 && o.p.r >= 15 && o.p.sx <= 0, `${w} ${k}: ${JSON.stringify(o.p)}`)
    }
    assert.equal(wide[w].layouts, 0, w + ': the map keeps its size')
  }
  assert.ok(wide[1200].opens.card.moved.length > 0 && wide[1200].opens.card.back.length === 0, '1200: the 0.10.3 form')
  assert.equal(wide[2128].scroll[0], wide[2128].scroll[1], 'the panel stays while the page scrolls')
  assert.deepEqual(wide[2128].resize, [[2110, ['true,1362']], [2098, ['true,1362']], [2097, ['false,978']], [2090, ['false,978']], [2098, ['true,1362']], [2128, ['true,1362']]])
})
