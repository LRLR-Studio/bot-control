// The real map files, panel-projects.js and panel-map.js over a stand-in page (test-only; never loaded by the plugin): time, frames,
// sizes and the pointer are the test's own, so a window can be dragged, a column opened and a bot added in the middle of a glide.
// What it cannot say: fonts (8 px a letter here), CSS, focus. Those are the tests' in a real browser.
// SRC: another folder with the plugin's files, to run a test on older ones.
import { readFileSync } from 'node:fs'
import { madeBots, madeLayout } from './made-up.ts'
const SRC = process.env.SRC || new URL('./', import.meta.url).pathname, G = globalThis as any
let clock = 1000, queue: any[] = [], seq = 0, watch: any[] = []
G.window = G
Object.defineProperty(G, 'performance', { value: { now: () => clock }, configurable: true })
const later = (f: any, ms = 0) => { queue.push({ id: ++seq, at: clock + (ms || 0), f }); return seq }, drop = (id: any) => { queue = queue.filter(x => x.id !== id) }
G.requestAnimationFrame = (f: any) => later(f, 16.667); G.cancelAnimationFrame = drop
G.MessageChannel = class { port1: any = {}; port2 = { postMessage: () => later(() => this.port1.onmessage?.()) } }
G.ResizeObserver = class { cb: any; constructor(cb: any) { this.cb = cb; watch.push(this) } observe() {} }
G.IntersectionObserver = class { observe() {} }
G.devicePixelRatio = 1; G.scrollY = 0; G.PointerEvent = class {}
let lead = [246, 80] // a manager's card is larger than the others (.m3 in panel.html)
class El {
  [k: string]: any
  constructor(tag = 'div') { Object.assign(this, { tag, kids: [], dataset: {}, className: '', hidden: false, heard: {}, txt: '', style: { setProperty(k: string, v: any) { (this as any)[k] = v }, removeProperty(k: string) { delete (this as any)[k] }, getPropertyValue(k: string) { return (this as any)[k] || '' } } }) }
  get classList() { const e = this, all = () => new Set<string>(e.className.split(' ').filter(Boolean)), put = (s: Set<string>) => { e.className = [...s].join(' ') }; return { add: (c: string) => put(all().add(c)), remove: (...c: string[]) => { const s = all(); c.forEach(x => s.delete(x)); put(s) }, contains: (c: string) => all().has(c), toggle: (c: string, v?: boolean) => { const s = all(); v ??= !s.has(c); v ? s.add(c) : s.delete(c); put(s); return v } } }
  get children() { return this.kids } get firstChild() { return this.kids[0] || null } get lastChild() { return this.kids.at(-1) }
  get nextSibling() { const k = this.up?.kids; return k ? k[k.indexOf(this) + 1] || null : null }
  remove() { if (this.up) { this.up.kids.splice(this.up.kids.indexOf(this), 1); this.up = null } }
  append(...a: any[]) { for (const x of a) if (x instanceof El) { x.remove(); this.kids.push(x); x.up = this } }
  insertBefore(e: any, b: any) { e.remove(); this.kids.splice(b ? this.kids.indexOf(b) : this.kids.length, 0, e); e.up = this }
  replaceChildren(...a: any[]) { this.kids = []; this.append(...a) }
  set innerHTML(v: string) {
    this.html = v
    // Worker cards write their title and subtitle into the second and third children.
    if (this.tag === 'button' && v === '<i></i><b></b><em></em>') this.replaceChildren(new El('i'), new El('b'), new El('em'))
    if (!this.isHost) return
    const b = new El(); b.className = 'gb'; b.append(new El('canvas')); this.kids = []; this.append(new El('canvas'), b, new El(), new El()) }
  get innerHTML() { return this.html || '' }
  get textContent() { return this.txt } set textContent(v: any) { this.txt = String(v) }
  setAttribute(k: string, v: any) { this[k] = v } getAttribute(k: string) { return this[k] } removeAttribute() {}
  addEventListener(t: string, f: any) { (this.heard[t] ||= []).push(f) }
  querySelector(s: string) { return s === '.gb' ? this.kids[1] : this.one ||= new El('b') } querySelectorAll() { return [] }
  contains() { return false } closest() { return null } focus() {} animate() { return {} } setPointerCapture() {}
  getBoundingClientRect() { const t = this.top || 0; return { top: t, left: 0, right: this.clientWidth, width: this.clientWidth, height: this.clientHeight, bottom: t + this.clientHeight } }
  get offsetWidth() { return this.isHost ? this.clientWidth : /\bme3\b/.test(this.className) ? 132 : /\bgl\b/.test(this.className) ? 60 : this.tag === 'canvas' ? this.width : /\bm3\b/.test(this.className) ? lead[0] : 210 }
  get offsetHeight() { return /\bme3\b/.test(this.className) ? 140 : /\bm3\b/.test(this.className) ? lead[1] : 62 }
  getContext() { const c = this; return this.ctx ||= new Proxy({} as any, { get: (t, k) => k in t ? t[k] : k === 'canvas' ? c : k === 'measureText' ? (s: any) => ({ width: String(s).length * 8 }) : /create.*Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: (t, k, v) => (t[k] = v, true) }) }
}
G.document = Object.assign(new El('document'), { createElement: (t: string) => t === 'template' ? { set innerHTML(_v: string) { (this as any).content = { firstChild: new El('button') } } } : new El(t), documentElement: new El('html'), body: new El('body'), activeElement: null })
G.getComputedStyle = () => ({ getPropertyValue: () => '', fontFamily: 'x' })
// The plugin's files get the test's clock; node's own timers stay as they are for the test runner.
const run = (code: string, names: string[] = [], values: any[] = []) => new Function('setTimeout', 'clearTimeout', ...names, code).call(G, later, drop, ...values)
for (const f of ['i18n.js', 'lang-en.js', 'state.js', 'layout.js', 'map-layout.js', 'map-open-seats.js', 'map-open.js', 'map-scene.js', 'map-fit.js', 'map-draw.js', 'map3d.js']) run(readFileSync(SRC + f, 'utf8'))
const L = G.BotLayout
export const O = G.BotMapOpen, S = G.BotMapScene
// For whoever runs more of the panel on the same clock (changes-rig.ts): the time, a timer, a file's code, and the plans' solver.
export const T = { now: () => clock, pass: (ms: number) => { clock += ms }, later, drop, run, src: (f: string) => readFileSync(SRC + f, 'utf8') }

// The panel's own widths (panel.html, panel.js layoutMode, panel-tabs.js syncBleed) without a scrollbar. e: how far the details' column is open, 0..1.
function widths(w: number, e: number) {
  const app = Math.min(w, Math.max(1410, Math.min(w - 752, 1960))), pad = w < 600 ? 12 : 24, content = app - 2 * pad, column = content >= 1000 ? 360 : 320, wide = content - column - 24 >= 368, side = wide && w >= 1362 + 720 + 16, l = (w - app) / 2 + pad
  if (!wide && e) return { app, content, column, wide, side, map: 0, over: 0, past: 0 }
  const over = side && e ? w - Math.round(l + content + 24) : 0 // past: what shows of the map to the right of the column
  if (side || !e) return { app, content, column, wide, side, map: w, over, past: over && Math.max(0, over - Math.round(Math.min(420, Math.max(320, w - l - content - 40)))) }
  return { app, content, column, wide, side, map: Math.floor(l) + content - (column + 24) * e + Math.max(0, Math.floor(e * 24 - 8)), over: 0, past: 0 }
}
export const made = (n: number, projects: number, groups = true, more: any = {}) => ({ bots: madeBots(n), raw: madeLayout(n, projects, groups), ...more })
// One panel; a new one takes the place of the one before. web: it says it is the browser view. manager: the size of a manager's card.
export function panel({ bots, raw = null, seats = null, width = 1600, height = 900, project = '', prefs = {}, plans = {}, web = false, wait = false, manager = [246, 80] }: any) {
  lead = manager; queue = []; watch = []; clock += 1e5; G.document.heard = {} // nobody presses on the document here, and what listens there would keep every panel there was
  const map = new El() as any, app = new El(), at = { width, height, e: 0, shut: false, lost: false, refuse: false, still: false }; map.isHost = true; map.top = 150
  Object.defineProperty(app, 'clientWidth', { get: () => at.shut ? 0 : widths(at.width, 0).app })
  Object.defineProperty(map, 'clientWidth', { get: () => at.shut || ui.tab !== 'map' ? 0 : Math.round(widths(at.width, at.e).map) })
  Object.defineProperty(map, 'clientHeight', { get: () => at.shut || ui.tab !== 'map' ? 0 : parseInt(map.style.height) || 600 })
  const front = () => { Object.defineProperty(G.document.documentElement, 'clientWidth', { get: () => at.shut ? 0 : at.width, configurable: true }); Object.defineProperty(G, 'innerHeight', { get: () => at.height, configurable: true }); Object.defineProperty(G, 'innerWidth', { get: () => at.width, configurable: true }) }
  front()
  const ui: any = { tab: 'map', project, selected: null, workerCards: false }, store = structuredClone(plans), asked: any[] = []
  const orca = { plugin: { request: async (n: string, a: any) => {
    asked.push([n, a]); if (n === 'plans') return { plans: at.lost ? null : structuredClone(store) }
    if (n !== 'keepPlan') return {}
    if (at.refuse) return { ok: false, refused: true }
    if (at.lost) return { ok: false }
    store[a.sig] = JSON.parse(JSON.stringify(a.plan)); return { ok: true }
  } } }
  const take = (bs: any[], r: any) => { const l = L.read(r), meta = L.classifyBots(bs, l); return { ids: bs.map(b => b.id), meta, view: L.view(l, { rev: JSON.stringify(r) || 'none', seats: seats ? L.cleanSeats(seats) : null }), names: new Map(bs.map(b => [b.id, b.name])) } }
  let now = take(bots, raw), here: any, ev: any
  const none = () => {}, body = G.document.body, cover = () => { const c = widths(at.width, at.e); ev?.('botMap')?.cover(ui.selected ? c.over : 0, ui.selected, ui.selected ? c.past : 0) }, env: any = {
    $: (s: string) => s === '#app' ? app : s === '#mapview' ? map : new El(), map, prefsNow: { ...prefs }, choosePref: (patch: any) => Object.assign(env.prefsNow, patch),
    botList: { show() { const list = ev('mapListOn')(); if (list && !map.hidden) ev('botMap')?.suspend(); return map.hidden = list } }, ui, data: { bots: now.ids, meta: now.meta }, st: { byBot: {}, decisions: [] }, flows: [], jobs: [], orca, still: () => at.still, paneHidden: () => at.shut, card: () => new El('node'),
    nameOf: (id: string) => now.names.get(id), meName: () => 'Me', botMeta: (id: string) => now.meta[id], TRACE_MIN: .1, content: () => widths(at.width, 0).content, detailW: () => widths(at.width, 0).column, wide: () => widths(at.width, 0).wide, sideRoom: () => widths(at.width, 0).side,
    peekFacts: () => ({ activeChats: [], idleChats: [], unlinked: [] }), peekReadOnly: () => web, liveNow: () => false, pkBtnAttrs: () => '', T: {}, projectOfBot: (id: string) => now.meta[id]?.project || 'shared', projInd: new El(), safe: (s: any) => s, icon: () => '', root: G.document.documentElement, barSeen: '', detailClosing: false,
    syncBleed: cover, projectTo: (pid: string, o: any = {}) => o.quiet ? void (ui.project = pid) : here.go(pid), Date: G.RigDate || Date
  }
  for (const k of ['paintCard', 'drawWorkStrip', 'paintSelection', 'drawEdgeTip', 'trace', 'openEdgeActivity', 'openDetail', 'closeDetail', 'setHover', 'hidePeek', 'saveUi', 'lineLanded', 'drawProjectTabs', 'tabKeys', 'drawTabs', 'mapThemeChanged']) env[k] = none
  const code = readFileSync(SRC + 'panel-projects.js', 'utf8') + '\n' + readFileSync(SRC + 'panel-map.js', 'utf8').replace(/function fitCards\(host\)\{/, '$&return;') + '\n;drawTabBar=()=>{};askPictures=()=>{};let botMap;return s=>eval(s)' // the row of tabs and the cards' insides need the page
  ev = run(code, Object.keys(env), Object.values(env))
  // The real openDetail of panel.js, so that what it does not do is not done here either. slid: it opened the column.
  let slid = false; body.className = ''; G.scrollTo ||= none
  const own = { ui, data: env.data, hidePeek: none, setHover: none, wide: env.wide, onPage: () => true, projectTo: none, pageOf: none, mapGo: (id: string) => ev('mapGo')(id), detailClosing: false, detailAnim: null, layoutMode: () => body.classList.add('picked'), drawDetail: none, paintSelection: none, animateDetail: none, slideDetail: () => { slid = true }, dBody: {}, still: env.still, $: env.$, syncBleed: cover, beside: () => widths(at.width, 0).side }
  const openDetail = run(readFileSync(SRC + 'panel.js', 'utf8').match(/\nfunction openDetail\([^]*?\n}\n/)![0] + 'return openDetail', Object.keys(own), Object.values(own))
  const tell = () => { for (const r of watch) r.cb() }, quiet = async () => { for (let i = 0; i < 9; i++) await null }
  const hand = (type: string, id: string | null, x: number, y: number, more: any = {}) => { const e = id && map.kids[1].kids.find((k: any) => k.bot?.id === id); for (const f of map.heard[type]) f({ type, clientX: x, clientY: y + map.top, pointerId: 1, pointerType: 'mouse', button: 0, preventDefault() {}, stopPropagation() {}, target: { closest: (s: string) => e && s.includes('.c3') ? e : null }, ...more }) }
  here = {
    at, ui, store, asked, ev, map, get m() { return ev('botMap') },
    // Lets time go by, frame by frame; each: after every step.
    async run(ms = 4000, each?: () => void) { const end = clock + ms; for (;;) { await quiet(); const n = queue.filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0]; if (!n) break; queue = queue.filter(x => x !== n); clock = Math.max(clock, n.at); n.f(clock); each?.() } clock = end; await quiet() },
    // Puts this panel aside for another one, as it is; the answer brings it back: its window, time and timers, and what the files keep for the page they are on.
    aside() { const was = [queue, watch, clock, body.className] as const; return () => { [queue, watch, clock, body.className] = was as any; front(); if (ev('data')) G.BotState.useLayout(ev('layoutTable(layoutNow)'), ev('layoutNow').owner.names); if (here.m) G.BotMapLayout.setView(here.m.state.frame) } },
    waits: () => queue.length, know: (x: any) => { now = x }, tell, hand, // know: what is known of the bots, when the news comes another way than set()
    set(bs: any[], r: any = raw) { now = take(bs, r); env.data.bots = now.ids; env.data.meta = now.meta; ev('takeLayout')(now.view); ev('syncPages')(); ev('drawMap')() },
    size(w: number, h = at.height) { at.width = w; at.height = h; if (!at.shut && ui.tab === 'map') ev('fitMap')(); tell() },
    tab(t: string) { ui.tab = t; if (t === 'map') ev('drawMap')(); tell() },
    go(pid: string) { ui.project = pid; ev('drawMap')() }, prefs: (p: any) => { ev('useMapPrefs')(p); ev('drawMap')() },
    // A press on a bot. The column slides for 13 frames, and only when it was not there; nothing is drawn again after it (that comes with the next news).
    async open(id: string) { slid = false; const first = !ui.selected; openDetail(id); if (slid || first) for (let i = 1; i <= 13; i++) { at.e = i / 13; ev('fitMap')(); tell(); await here.run(17) } },
    async close() { ev('mapReturn')(); for (let i = 12; i >= 0; i--) { at.e = i / 13; ev('fitMap')(); tell(); await here.run(17) } ui.selected = null; body.classList.remove('picked'); ev('drawMap')() },
    async drag(id: string, dx: number, dy: number, hold = 0) { const [x, y] = here.cards()[id]; hand('pointerdown', id, x, y); for (let i = 1; i <= 8; i++) { hand('pointermove', id, x + dx * i / 8, y + dy * i / 8); await here.run(20) } await here.run(hold); hand('pointerup', id, x + dx, y + dy); await here.run(2500) },
    wheel: (x: number, y: number, dy: number) => hand('wheel', null, x, y, { deltaX: 0, deltaY: dy, deltaMode: 0 }),
    // Every card that shows: [middle x, y, width, height, scale] in px of the map.
    cards: (): Record<string, number[]> => Object.fromEntries(here.m.state.cards.filter((c: any) => c.shown > .5 && c.x != null).map((c: any) => [c.id, [c.x, c.y, c.w, c.h, c.k]])),
    column() { const c = widths(at.width, at.e), W = here.m.state.W; return [W - c.over, W - c.past] }, // the details' left and right side on the map
    // How far a card is inside what one sees of the map; below 0 it is cut, or under the details.
    inside(id: string) { const [x, y, w, h] = here.cards()[id], s = here.m.state; return Math.min(x - w / 2, (x - w / 2 >= here.column()[1] ? s.W : here.column()[0]) - x - w / 2, y - h / 2, s.H - y - h / 2) },
    // How deep two cards lie on each other at most, px; and how far one is outside the map.
    over() { const l = Object.entries(here.cards()) as any; let m = 0; for (const [i, a] of l) for (const [j, b] of l) if (i < j) m = Math.max(m, Math.min((a[2] + b[2]) / 2 - Math.abs(a[0] - b[0]), (a[3] + b[3]) / 2 - Math.abs(a[1] - b[1]))); return m },
    off() { const s = here.m.state; return Math.max(...Object.values(here.cards()).map(([x, y, w, h]: any) => Math.max(w / 2 - x, x + w / 2 - s.W, h / 2 - y, y + h / 2 - s.H))) }
  }
  if (wait) { ev('data=null'); ev('useMapPrefs')(prefs); return here } // nothing read yet
  ev('useMapPrefs')(prefs); ev('takeLayout')(now.view); ev('syncPages')(); if (!ui.project) ui.project = ev('PROJECT_LIST')[0]; ev('drawMap')()
  return here
}
// The largest difference between two pictures, px: places, and sizes too.
export function differ(a: Record<string, number[]>, b: Record<string, number[]>) { if (Object.keys(a).sort().join() !== Object.keys(b).sort().join()) return Infinity; return Math.max(...Object.keys(a).map(k => Math.max(...[0, 1, 2, 3].map(i => Math.abs(a[k][i] - b[k][i]))))) }
