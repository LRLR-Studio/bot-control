// The driver of changes.ts without a browser: the map's real files over the stand-in page of map-rig.ts, and with them the parts of
// panel.js that take news in, hide and show, read, open details and say notices, cut out of the file as they are (test-only).
import { panel, T, O } from './map-rig.ts'
import { snapshot, type Layer, type Panel, type Picture, type State } from './changes.ts'
const G = globalThis as any, START = Date.now(), wall = () => START + T.now()
// The clock of the panel's own code: the rig's.
const Clock = class extends Date { constructor(...a: any[]) { a.length ? super(...a as [any]) : super(wall()) } static now() { return wall() } }
G.RigDate = Clock
// Working out a map takes a moment on the rig's clock too, and only once a run for the same bots.
const solve = O.solve, solved = new Map<string, any>()
O.solve = function* (input: any, shape: string) { const k = JSON.stringify([input, shape]); if (!solved.has(k)) solved.set(k, O.run(solve(input, shape))); for (let i = 0; i < 40; i++) { if (!O.quick(input)) T.pass(8); yield } return structuredClone(solved.get(k)) }

// Functions of a panel file, run where every name they use is looked up in `vars`; one that is not there does nothing.
function cut(file: string, names: string[], vars: any) {
  const nothing: any = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : nothing, set: () => true, apply: () => nothing, has: () => true })
  const code = names.map(n => { const m = T.src(file).match(new RegExp(`\\n(?:async )?function ${n}\\([^]*?\\n}(?=\\n)`)); if (!m) throw Error(`no ${n} in ${file}`); return m[0] }).join('\n')
  const scope = new Proxy(vars, { has: (_, k) => typeof k === 'string', get: (t, k) => k === Symbol.unscopables ? undefined : k in t ? t[k] : k in G && !['data', 'map'].includes(k as string) ? G[k] : nothing, set: (t, k, v) => (t[k] = v, true) })
  return new Function('scope', `with(scope){${code}\n;return {${names}}}`)(scope)
}

const frames = 4000, JUMP = 1.25 // JUMP: turned with the keys the largest step of a card in one frame is 1.2; it was 1.3 to 2.1 when sizes jumped
let up: { aside(): () => void } | null = null // the panel that has the page now; each driver takes it before it does something
async function open(s: State, kept: any, more: { saved?: boolean, cold?: boolean } = {}): Promise<Panel> {
  let now = s, faults: string[] = [], said: string[] = [], last: Record<string, number[]> = {}, p: any, vars: any, at: any
  const fault = (e: any) => { const t = String(e?.message || e); if (!faults.includes(t)) faults.push(t) }
  const console_ = { ...console, warn() {}, error: fault }
  function make(kept: any) {
    p = panel({ bots: [], width: now.width, height: now.height, prefs: now.prefs, plans: kept, project: now.project, wait: true }); at = p.at; at.still = now.prefs.motion === 'off'; p.ui.workerCards = now.cards; const ui = p.ui, body = G.document.body
    const drop = (id: any) => T.drop(id)
    vars = {
      I18: G.BotState.i18n, ui, booted: true, wasHidden: false, hiddenAt: 0, AWAY_MS: 60000, liveInfo: null, loading: false, lateRender: false, syncFailed: false, noticeList: [], data: null, lastStart: 0, detailAnim: null, detailClosing: false, panes: new Map(), Date: Clock, console: console_, setTimeout: T.later, clearTimeout: drop, setInterval() {}, clearInterval() {},
      get botMap() { return p.ev('botMap') }, paneHidden: () => at.shut, still: () => at.still, orca: { plugin: { request: (n: string) => new Promise((ok, no) => T.later(() => n !== 'snapshot' ? ok({}) : now.fails ? no(Error('no answer')) : ok(snapshot(now, wall())), 250)) } },
      setOwnerName() {}, drawSettings() {}, sourceLine() {}, pendingUiRestore: null, cachedRows: null, rowSigs: () => null, reloadSoon: false, forSaving: () => null, eventTimer: 0, mailTimer: 0, mailSoon: 0, interval: 0, usageTimer: 0,
      takeLayout: (v: any) => { p.know({ ids: vars.data.bots, meta: vars.data.meta, names: new Map(vars.data.bots.map((id: string) => [id, vars.data.meta[id]?.display || id])) }); p.ev('v=>{data=v}')(vars.data); p.ev('takeLayout')(v) }, setupShown: (on: boolean) => { ui.setup = on }, syncPages: () => p.ev('syncPages')(),
      nameOf: (id: string) => vars.data?.meta[id]?.display || id, onPage: (id: string) => p.ev('onPage')(id), pageOf: (id: string) => p.ev('pageOf')(id), get PROJECT_LIST() { return p.ev('PROJECT_LIST') }, projectShort: (id: string) => id, formatTime: String, dateLabel: String, tzLabel: () => '', fill: String,
      drawMap: () => p.ev('drawMap')(), fitMap: () => p.ev('fitMap')(), trace, hidePeek() {}, setHover() {}, saveUi() {}, saveUiNow() {}, drawTabs() {}, drawSelf() {}, absorb() {}, settleLines() {}, linesShown() {}, keep: (f: any) => f(), derive() {}, $: () => ({ textContent: '', dataset: {}, style: {}, focus() {}, classList: { add() {}, remove() {}, toggle() {} } }),
      render, drawNotices: () => { if (!at.shut) said.push(...notices()) }, map: { contains: () => false },
      wide: () => p.ev('wide')(), onMap: true, beside: () => p.ev('sideRoom')(), mapGo: (id: string) => p.ev('mapGo')(id), mapReturn: () => p.ev('mapReturn')(), projectTo: (id: string, o: any) => real.projectTo(id, o), syncBleed: () => p.ev('syncBleed')(), layoutMode: () => body.classList.toggle('picked', !!ui.selected || !!ui.setup || vars.detailClosing), slideDetail: () => { slides = true }, scrollTo() {}, dBody: {}, drawDetail() {}, paintSelection: trace, animateDetail() {}
    }
    G.scrollTo ||= () => {}; body.className = ''
    vars.partLine = (part: any) => 'Shown: ' + JSON.stringify(part); const real: any = { ...cut('panel.js', ['visibility', 'freshness', 'load', 'apply', 'onLive', 'takePart', 'openDetail'], vars), ...cut('panel-tabs.js', ['projectTo'], vars) }; for (const k in real) vars[k] = real[k]
    p.go = real.projectTo; last = {}
  }
  let slides = false, back: (() => void) | null = null
  const me = { aside() { back = p.aside() } }, take = () => { if (up === me) return; up?.aside(); up = me; back?.() }
  const notices = () => vars.noticeList.map(([, t]: any) => t)
  // state.js makes the bots' state of the news; panel.js render, without the parts of the page that are not here.
  function render() { const d = vars.data; if (!d) return; if (!p.ui.selected && !p.ui.setup && !vars.detailClosing && at.e) { at.e = 0; vars.layoutMode(); p.tell() } // the bot whose details were open left: the column goes at once
    form = p.ev('wide')(); p.ev('v=>{data=v}')(d); const st = G.BotState.deriveState(d, wall(), new Set(d.busy || [])); p.ev('(d,s)=>{st=s;jobs=d.workers;flows=d.flows||[]}')(d, st); vars.st = st; if (p.ui.tab === 'map') p.ev('drawMap')(); trace() }
  function trace() { if (p.ui.tab === 'map') vars.botMap?.focus(now.at || p.ui.selected || null, p.ui.selected || null) } // emphasis() and trace() of panel.js
  // The page has another form (one column or two): panel.js draws all of it again, when it is shown.
  let form: boolean | null = null; const wider = () => { if (at.shut) return; const w = p.ev('wide')(), other = form !== null && form !== w; form = w; if (other) render() }
  const map = () => p.ui.tab === 'map' && !p.map.hidden && p.map.clientWidth > 0
  // Every frame: each card at a place, and none that gets much larger or smaller at once.
  let sizes: Record<string, number> | null = null, turnedAs = 1 // sizes: while the arrow keys turn it, how wide each card was a frame ago (its scale also changes as it unfolds); turnedAs: the largest step of one
  const look = () => { const m = vars.botMap; if (!m || !map() || m.list) return; for (const c of m.state.cards) if (c.shown > .5 && c.x !== undefined && ![c.x, c.y, c.w, c.h, c.k].every(Number.isFinite)) fault(`${c.id} is at no place`); if (sizes) { const l = m.state.cards.filter((c: any) => c.shown > .5 && !c.step), was = sizes; for (const c of l) if (was[c.id]) turnedAs = Math.max(turnedAs, c.w / was[c.id], was[c.id] / c.w); sizes = Object.fromEntries(l.map((c: any) => [c.id, c.w])) } }
  const run = async (ms: number) => { try { await p.run(ms, look) } catch (e) { fault(e); await p.run(ms) } }
  const slide = async (from: number, to: number) => { const side = p.ev('sideRoom')(); if (side || at.still) { at.e = to; p.ev('syncBleed')(); if (!side) { p.ev('fitMap')(); p.tell() } return } for (let i = 1; i <= 13; i++) { at.e = from + (to - from) * i / 13; p.ev('fitMap')(); p.tell(); await run(17) } }
  const safely = (f: (...a: any[]) => any) => async (...a: any[]) => { take(); try { return await f(...a) } catch (e) { fault(e) } }
  take(); make(kept)
  const press = async (id: string) => { slides = false; const had = at.e; vars.openDetail(id); if (slides && !had) await slide(0, 1); else if (!had) { at.e = 1; vars.syncBleed(); p.tell() } } // from one bot's details to another's nothing slides: only what openDetail does itself
  // openSettings (panel-settings.js) and closeDetail: the same column, without a bot in it.
  const settings = async (on: boolean) => { const had = at.e; if (on) { if (p.ui.selected) p.ev('mapReturn')(); p.ui.selected = null; p.ui.setup = true; vars.layoutMode(); trace(); if (!had) await slide(0, 1); else { vars.syncBleed(); p.tell() } } else { vars.detailClosing = true; await slide(1, 0); p.ui.setup = vars.detailClosing = false; vars.layoutMode(); trace(); render() } }
  const begin = async (saved: any) => { if (saved) vars.apply(structuredClone(saved), true); await vars.load() }
  const boot = async (saved: any, s: State) => { const l = begin(saved); await run(400); await l; if (s.fails) return; await after(s) }
  const after = async (s: State) => { if (s.open) { await run(frames); if (s.project !== p.ui.project && !p.ev('onPage')(s.open)) p.go(s.project); await press(s.open); await run(frames); if (p.ui.project !== s.project) p.go(s.project) } if (s.setup) { await run(frames); await settings(true) } if (s.at) { await run(frames); trace() } if (s.tab === 'now') p.tab('now') }
  const d: Panel = {
    news: async s => { now = s; const x = vars.data; if (!x) return; const n = snapshot(s, wall()), same = x.bots.join() === n.bots.join() && JSON.stringify(x.meta) === JSON.stringify(n.meta) && JSON.stringify(x.layout) === JSON.stringify(n.layout) && JSON.stringify(x.part) === JSON.stringify(n.part); vars.onLive(same ? { unread: n.unread ?? null, workers: n.workers, busy: n.busy, items: n.items, part: n.part, warnings: n.warnings, flows: n.flows } : { reload: true }); if (!same && !at.shut) await run(300) }, // bots that came or went, or another file: the worker has all read anew
    read: async s => { now = s; const l = vars.load(); await run(300); await l },
    again: async (s, saved) => { const kept = structuredClone(p.store), map = saved && vars.data; const was = said; make(kept); said = was; now = { ...s, fails: true }; const l = begin(map); await run(300); await l; await run(900); now = s; const again = vars.load(); await run(300); await again; await after(s) },
    size: (w, h) => { now = { ...now, width: w, height: h }; p.size(w, h); wider() },
    open: id => { now = { ...now, at: null }; return press(id) },
    close: async () => { if (!p.ui.selected) return; vars.detailClosing = true; p.ev('mapReturn')(); await slide(1, 0); p.ui.selected = null; vars.detailClosing = false; vars.layoutMode(); trace(); render() },
    settings: on => { now = { ...now, at: null }; return settings(on) },
    project: id => { now = { ...now, at: null, project: id }; vars.projectTo(id); trace() }, tab: t => { p.tab(t); vars.botMap?.wake(); trace() },
    pref: (k, v) => { now = { ...now, prefs: { ...now.prefs, [k]: v } }; if (k === 'motion') { at.still = v === 'off'; if (at.still) vars.botMap?.still() } else if (k === 'theme') vars.botMap?.theme(); else if (k === 'botView' || k === 'listLook') { p.ev('prefsNow')[k] = v; render() } else p.ev('useMapPrefs')({ [k]: v }) },
    cards: () => p.map.kids[3].onclick({ target: { closest: () => ({ dataset: { z: 'cards' }, setAttribute() {} }) } }),
    message: (a, b) => { vars.botMap?.pulse(a, b) },
    hide: () => { at.shut = true; p.tell(); vars.visibility() }, show: () => { at.shut = false; vars.visibility(); p.tell(); wider() },
    turn: async n => { sizes = {}; turnedAs = 1; for (let i = 0; i < Math.abs(n); i++) { vars.botMap.step(Math.sign(n), 0); await run(120) } await run(900); sizes = null; if (turnedAs > JUMP && !at.still) fault(`a card gets ${turnedAs.toFixed(2)} times larger or smaller in one frame while the map turns`) },
    swing: async (dx, dy) => { p.hand('pointerdown', null, 8, 8); for (let i = 1; i <= 8; i++) { p.hand('pointermove', null, 8 + dx * i / 8, 8 + dy * i / 8); await run(20) } p.hand('pointerup', null, 8 + dx, 8 + dy) },
    wheel: async dy => { for (let i = 0; i < 3; i++) { p.wheel(p.m.state.W * .5, p.m.state.H * .4, dy / 3); await run(20) } },
    drag: async (id, dx, dy) => { const c = p.cards()[id]; if (!c) return; p.hand('pointerdown', id, c[0], c[1]); for (let i = 1; i <= 8; i++) { p.hand('pointermove', id, c[0] + dx * i / 8, c[1] + dy * i / 8); await run(20) } p.hand('pointerup', id, c[0] + dx, c[1] + dy) },
    fit: () => { now = { ...now, at: null }; trace(); vars.botMap?.whole() }, point: id => { now = { ...now, at: id }; trace() },
    wait: async ms => { await run(ms) },
    rest: async () => { for (let i = 0; i < 12; i++) { await run(1000); if (!vars.botMap?.state.moving && !vars.botMap?.state.waiting && p.waits() === 0) break } const m = vars.botMap; if (m && map()) { if (m.state.moving || p.waits()) fault('it goes on drawing, or waits for something, after 12 s'); if (m.state.waiting) fault('the map still waits for its places') } },
    picture: async () => {
      if(p.map.hidden && p.ui.tab==='map' && p.map.clientWidth) return {list:true,high:0,tab:p.ui.tab,project:p.ui.project,open:p.ui.selected,says:notices(),cards:Object.fromEntries(vars.data.bots.filter(vars.onPage).map((id:string)=>[id,[0,0,0,0]])),circles:{},of:{},whole:true}
      const m = vars.botMap, up = m && map(), st = m?.state, seen = !up ? [] : m.list ? st.cards.filter((c: any) => !cardOf(c.id)?.off).map((c: any) => ({ id: c.id, x: 0, y: 0, w: 0, h: 0 })) : st.cards.filter((c: any) => c.shown > .5 && cardOf(c.id)?.el.style.visibility !== 'hidden')
      return { list: !!up && m.list, high: up && !m.list ? st.H : 0, tab: p.ui.tab, project: p.ui.project, open: p.ui.selected, says: notices(), cards: Object.fromEntries(seen.map((c: any) => [c.id, [c.x, c.y, c.w, c.h]])), circles: Object.fromEntries(!up || m.list ? [] : st.groups.map((g: any) => [g.key, g.s])), of: Object.fromEntries(seen.filter((c: any) => st.groups.some((g: any) => g.key === c.zone)).map((c: any) => [c.id, c.zone])), whole: !up || m.list || m.orbit } as Picture
    },
    wrong: async () => { const l = faults; faults = []; return l }, passing: async () => { const l = said; said = []; return l },
    out: async id => -Math.min(0, p.inside(id)),
    name: async id => {
      const c = vars.botMap.state.cards.find((c: any) => c.id === id)
      if (!c || c.step) return null
      const n = cardOf(id)
      // The full card's CSS font, including the inline size when only its name grows.
      const px = parseFloat(n.el.querySelector('.name').style.fontSize) || (n.hub ? 16 : 13)
      return px * Number(c.k.toFixed(4))
    },
    kept: async () => structuredClone(p.store), end() {}
  }
  const cardOf = (id: string) => p.map.kids[1].kids.find((k: any) => k.bot?.id === id)?.bot
  for (const k of Object.keys(d) as (keyof Panel)[]) if (!['wrong', 'passing', 'kept', 'end'].includes(k)) (d as any)[k] = safely(d[k] as any)
  await safely(async () => boot(s.fails ? snapshot({ ...s, fails: false }, wall()) : null, s))()
  if (s.fails) await safely(() => after(s))()
  return d
}
export const rig: Layer = { open, near: 1, partNotice: part => 'Shown: ' + JSON.stringify(part) }
