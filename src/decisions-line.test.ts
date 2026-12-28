// Owner and hover controls belong to the map, available from 640 px.
// 0.10.3: the "N decisions waiting" line under the owner keeps its room with or without decisions. In 0.10.2 it
// came and went in the flow: with decisions the maps (Manager's top edge 390 -> 412 at 1200 px in Orca),
// Usage and, at 340-480 px, LEAD and HELPER went 22 px down; at 1200-1600 px LEAD and HELPER moved 11 px down
// and sideways (the longer line widened the owner's column).
// Real headless Chrome over CDP against an in-process read-only HTTP server serving src/. Nothing
// touches Orca or ~/.config/bot-control.
import { VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { fileURLToPath } from 'node:url'
import { atRest, hasChrome, openChromeWithServer, sleep, withTimeout } from './chrome-helper.ts'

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
function makePreload({ snap, usage, theme, saved = null, gate = false }: any) {
  return `
    window.__botControlTest = true; window.__errors = [];
    window.addEventListener('error', e => window.__errors.push(String(e.message || e)));
    window.__snap = ${JSON.stringify(snap)}; window.__usage = ${JSON.stringify(usage)}; window.__saved = ${JSON.stringify(saved)};
    window.__gate = ${gate} ? new Promise(r => { window.__release = r }) : null;
    window.orca = {
      on() {}, storage: { async get(k) { return k === 'lastSnapshot' ? window.__saved : k === 'uiState' ? { v: 2, at: 0, project: 'harbor' } : null; }, async set() {} },
      plugin: {
        on(n, f) { if (n === 'live') window.__live = f; },
        async request(n) {
          const st = { source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.3' };
          if (n === 'snapshot') { if (window.__gate) await window.__gate; return { ...JSON.parse(JSON.stringify(window.__snap)), ...st }; }
          if (n === 'status') return st;
          if (n === 'messages') return { changed: false };
          if (n === 'usage') return JSON.parse(JSON.stringify(window.__usage));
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
  const { baseUrl, send, on, evalJs, close } = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-decisions-', windowSize: '1400,1000' })
  let preloadId: string | null = null
  // ready: what to wait for after load ('map' = the live map drawn; 'saved' = the saved map drawn, live held back).
  const boot = async (n: number, opts: any = {}) => {
    const now = Date.now(), snap = makeFixture(now, n)
    const saved = opts.saved == null ? null : { ...makeFixture(now - 60000, opts.saved), savedAt: now - 60000, savedSource: 'Den Desktop', v: 5 }
    await send('Emulation.setDeviceMetricsOverride', { width: opts.width || 1200, height: opts.height || 1000, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: opts.theme || 'dark' }, { name: 'prefers-reduced-motion', value: opts.motion ? 'no-preference' : 'reduce' }] })
    await send('Emulation.setScrollbarsHidden', { hidden: true })
    if (preloadId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preloadId }) } catch {} }
    preloadId = (await send('Page.addScriptToEvaluateOnNewDocument', { source: makePreload({ snap, usage: makeUsage(now), theme: opts.theme || 'dark', saved, gate: !!saved }) })).identifier
    let off = () => {}
    const loaded = new Promise<void>(res => { off = on('Page.loadEventFired', () => { off(); res() }) })
    try { await send('Page.navigate', { url: `${baseUrl}/panel.html` }); await withTimeout(loaded, 15000, 'navigate') } finally { off() }
    for (const t = Date.now(); !await evalJs(`!!document.querySelector('#map .node.me')`); await sleep(60)) if (Date.now() - t > 30000) throw Error('the map did not come up in 30 s')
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
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, modifiers, windowsVirtualKeyCode: k === 'Tab' ? 9 : 0 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, modifiers, windowsVirtualKeyCode: k === 'Tab' ? 9 : 0 })
  }
  return { send, evalJs, boot, mouse, click, key, close }
}

// Page positions (x, y, w, h) of what must stay put: Owner's box, LEAD, HELPER, the map, the Managers
// and Ops of both projects, and Usage.
const PLACES = `(() => { const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + scrollX, b.top + scrollY, b.width, b.height].map(v => +v.toFixed(2)) }, q = s => r(document.querySelector(s));
  const o = { owner: q('#map .node.me .me-box'), admin: q('#map .node[data-bot="id-lead"]'), ops: q('#map .node[data-bot="id-helper"]'), row: q('#map .node.me'),
    map: q('#map'), usage: q('#usage') };
  for (const id of ['id-harbor-mgr', 'id-harbor-helper', 'id-meadow-mgr', 'id-meadow-helper']) o[id] = q('#map .node[data-bot="' + id + '"]');
  return o })()`
const STATE = `(() => { const d = document.querySelector('#map .me-d'); return { text: d ? d.textContent : null, shown: !!d && !d.hidden && getComputedStyle(d).display !== 'none' && getComputedStyle(d).visibility !== 'hidden',
  project: document.querySelector('.proj-tab[aria-selected=true]')?.dataset.project, saved: (document.getElementById('stamp')?.textContent || '').includes('saved map'), errors: window.__errors } })()`
// Largest move (px) of any of the places between two readings.
const moves = (a: any, b: any) => {
  const o: Record<string, number> = {}
  for (const k of Object.keys(a)) {
    if (!a[k] || !b[k]) { if (a[k] !== b[k]) o[k] = 999; continue }
    const d = Math.max(...a[k].map((v: number, i: number) => Math.abs(v - b[k][i])))
    if (d > 0.01) o[k] = +d.toFixed(2)
  }
  return o
}
// Records the places every frame until __framesStop(); returns the largest move from the first frame.
const WATCH = `window.__fr = []; window.__frOn = true; (function f() { if (!window.__frOn) return; window.__fr.push(${PLACES}); requestAnimationFrame(f) })()`

let cached: Promise<any> | null = null
async function runAll() {
  if (cached) return cached
  cached = (async () => {
    const c = await openChrome()
    const { evalJs, boot } = c
    const out: any = { counts: {}, empty: {}, saved: {}, live: {} }
    try {
      // ---- 0, 1, 2 and 12 decisions at 640, 720, 1200, 1600, both tabs ----
      for (const width of [640, 720, 1200, 1600]) for (const n of [0, 1, 2, 12]) {
        await boot(n, { width })
        const harbor = { ...(await evalJs(PLACES)), state: await evalJs(STATE) }
        await evalJs(`document.getElementById('ptab-meadow').click()`); await atRest(evalJs, PLACES)
        const meadow = { ...(await evalJs(PLACES)), state: await evalJs(STATE) }
        out.counts[width + ':' + n] = { harbor, meadow }
      }
      // ---- With none: nothing shows, nothing to press or Tab to, and the owner's lines start at its box ----
      for (const width of [640, 1200]) {
        await boot(0, { width })
        const g = await evalJs(`(() => { const box = document.querySelector('#map .me-box').getBoundingClientRect(), face = document.querySelector('#map .me-face'), fr = face.getBoundingClientRect();
          // Where the line is with decisions: the 22 px under the box.
          const pts = [-40, -20, 20, 40].map(dx => [box.left + box.width / 2 + dx, box.bottom + 14]);
          const hits = pts.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest('.me-face, .me-d') });
          return { box: [box.left, box.top, box.width, box.height], face: [fr.left, fr.top, fr.width, fr.height], hits, pts } })()`)
        // A press in that room does not open Work; Tab never stops on anything but the owner there.
        await evalJs(`document.querySelector('.tabs').dataset.on`)
        for (const [x, y] of g.pts) await c.click(x, y)
        await sleep(400)
        g.afterPress = await evalJs(`document.querySelector('.tabs').dataset.on`)
        await evalJs(`document.getElementById('tab-map').click(); document.querySelector('#detail .x')?.click(); document.activeElement?.blur(); document.body.focus()`); await sleep(300)
        const stops: string[] = []
        for (let i = 0; i < 40; i++) {
          await c.key('Tab'); await sleep(15)
          const s = await evalJs(`(() => { const e = document.activeElement; if (!e || !e.closest('#map .node.me')) return ''; const r = e.getBoundingClientRect(); return (e.classList.contains('me-d') || e.closest('.me-d') ? 'me-d' : e.className) + '@' + Math.round(r.top) + ':' + Math.round(r.height) })()`)
          if (s) stops.push(s)
        }
        g.stops = stops
        g.state = await evalJs(STATE)
        out.empty[width] = g
      }
      // ---- Saved map, then live: 0 -> 2 and 2 -> 0 decisions; nothing moves on the way ----
      for (const width of [640, 1200]) for (const [sv, lv] of [[0, 2], [2, 0]]) {
        await boot(lv, { width, saved: sv, motion: true, settle: 800 })
        const before = { ...(await evalJs(PLACES)), state: await evalJs(STATE) }
        await evalJs(WATCH)
        await evalJs(`window.__release()`)
        await sleep(1500); await atRest(evalJs, PLACES)
        await evalJs(`window.__frOn = false`)
        const frames = await evalJs('window.__fr')
        out.saved[width + ':' + sv + '>' + lv] = { before, after: { ...(await evalJs(PLACES)), state: await evalJs(STATE) }, frames }
      }
      // ---- Live changes while looking: 0 -> 1 -> 12 -> 0, on each tab, motion on ----
      for (const width of [640, 1200]) for (const tab of ['harbor', 'meadow']) {
        await boot(0, { width, motion: true, settle: 1500 })
        if (tab === 'meadow') { await evalJs(`document.getElementById('ptab-meadow').click()`); await sleep(200) }
        await atRest(evalJs, PLACES)
        const steps: any[] = [{ n: 0, ...(await evalJs(PLACES)), state: await evalJs(STATE) }]
        await evalJs(WATCH)
        for (const n of [1, 12, 0]) {
          await evalJs(`window.__snap.items = ${JSON.stringify(decisionItems(Date.now(), n))}; window.__live({ items: window.__snap.items })`)
          await sleep(900); await atRest(evalJs, PLACES)
          steps.push({ n, ...(await evalJs(PLACES)), state: await evalJs(STATE) })
        }
        await evalJs(`window.__frOn = false`)
        out.live[width + ':' + tab] = { steps, frames: await evalJs('window.__fr') }
      }
    } finally {
      await c.close()
    }
    return out
  })()
  return cached
}

const strip = (p: any) => { const { state, n, ...rest } = p; return rest }

test('0.10.3 Owner decisions: 0, 1, 2 or 12 decisions move nothing (Owner, LEAD, HELPER, the map, Usage) at 640, 720, 1200 and 1600, either tab', skip, async () => {
  const { counts } = await runAll()
  for (const width of [640, 720, 1200, 1600]) for (const tab of ['harbor', 'meadow']) {
    const ref = counts[width + ':0'][tab]
    assert.equal(ref.state.shown, false, `${width} ${tab}: no line with none`)
    assert.equal(ref.state.project, tab)
    for (const n of [1, 2, 12]) {
      const p = counts[width + ':' + n][tab]
      assert.equal(p.state.shown, true, `${width} ${tab} ${n}: line shows`)
      assert.ok(p.state.text.startsWith(n + ' decision'), `${width} ${tab} ${n}: ${p.state.text}`)
      assert.deepEqual(moves(strip(ref), strip(p)), {}, `${width} ${tab}: ${n} decisions vs none`)
      assert.deepEqual(p.state.errors, [])
    }
  }
})

test('0.10.3 Owner decisions: with none the room under Owner shows nothing, takes no press and no Tab stop', skip, async () => {
  const { empty } = await runAll()
  for (const width of [640, 1200]) {
    const g = empty[width]
    assert.equal(g.state.shown, false, width + ': nothing shows')
    assert.deepEqual(g.hits, [false, false, false, false], width + ': a point in the room is not the Owner button')
    assert.ok(g.face[1] + g.face[3] <= g.box[1] + g.box[3] + 0.5, `${width}: the Owner button ends at its box (${g.face} vs ${g.box})`)
    assert.equal(g.afterPress, 'map', width + ': presses in the room do not open Work')
    assert.ok(g.stops.length > 0, width + ': Tab reaches Sam')
    const ownerStops = g.stops.filter((s: string) => /me-face/.test(s))
    assert.ok(ownerStops.length >= 1, width + ': Tab reaches Owner')
    for (const s of g.stops) assert.ok(!/^me-d/.test(s), width + ': no Tab stop on the line: ' + s)
    for (const s of ownerStops) { const [, top, h] = s.match(/@(-?\d+):(\d+)/)!.map(Number); assert.ok(Math.abs(top + h / 2 - g.box[1] - g.box[3] / 2) <= 1 && h - g.box[3] >= -1 && h - g.box[3] < 30, `${width}: Owner's focus is its box (${s} vs ${g.box})`) }
  }
})

test('0.10.3 Owner decisions: from the saved map to live (0 to 2 and 2 to 0 decisions) nothing moves, frame by frame', skip, async () => {
  const { saved } = await runAll()
  for (const k of Object.keys(saved)) {
    const { before, after, frames } = saved[k]
    const [sv, lv] = k.split(':')[1].split('>').map(Number)
    assert.equal(before.state.saved, true, k + ': the saved map shows first')
    assert.equal(before.state.shown, sv > 0, k + ': saved line'); assert.equal(after.state.shown, lv > 0, k + ': live line')
    assert.equal(after.state.saved, false, k + ': live after')
    assert.deepEqual(moves(strip(before), strip(after)), {}, k)
    assert.ok(frames.length > 20, k + ': frames ' + frames.length)
    const worst: Record<string, number> = {}
    for (const f of frames) for (const [m, v] of Object.entries(moves(strip(before), f))) worst[m] = Math.max(worst[m] || 0, v as number)
    assert.deepEqual(worst, {}, k + ': largest move in any frame')
    assert.deepEqual(after.state.errors, [])
  }
})

test('0.10.3 Owner decisions: decisions that come and go while the map shows (0, 1, 12, 0) move nothing in any frame, either tab', skip, async () => {
  const { live } = await runAll()
  for (const k of Object.keys(live)) {
    const { steps, frames } = live[k]
    assert.deepEqual(steps.map((s: any) => s.state.shown), [false, true, true, false], k)
    assert.ok(steps[2].state.text.startsWith('12 decisions'), k + ': ' + steps[2].state.text)
    assert.equal(steps[3].state.project, k.split(':')[1])
    for (const s of steps.slice(1)) assert.deepEqual(moves(strip(steps[0]), strip(s)), {}, `${k}: ${s.n} decisions`)
    assert.ok(frames.length > 40, k + ': frames ' + frames.length)
    const worst: Record<string, number> = {}
    for (const f of frames) for (const [m, v] of Object.entries(moves(strip(steps[0]), f))) worst[m] = Math.max(worst[m] || 0, v as number)
    assert.deepEqual(worst, {}, k + ': largest move in any frame')
    assert.deepEqual(steps[3].state.errors, [])
  }
})
