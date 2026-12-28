// The panel in a headless Chrome with a small made-up team, for tests that press, hover and scroll it for real
// (test-only; never loaded by the plugin). Chrome and the static server come from chrome-helper.ts.
import { SEATED } from './two-projects.ts'
import { fileURLToPath } from 'node:url'
import { openChromeWithServer, sleep, withTimeout } from './chrome-helper.ts'

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const H = 3600000

export type Row = [string, string, string, string]
// id, display name, project, group; the two managers, the shared pair and a few bots of each project.
const TEAM: Row[] = [
  ['id-lead', 'LEAD', 'shared', 'shared'], ['id-helper', 'HELPER', 'shared', 'shared'],
  ['id-harbor-mgr', 'Manager', 'harbor', 'coordination'], ['id-harbor-helper', 'Ops', 'harbor', 'coordination'],
  ['id-harbor-gift', 'Gift Cards', 'harbor', 'docks'], ['id-harbor-boat', 'Boat Repairs', 'harbor', 'docks'],
  ['id-harbor-cargo', 'Pier Weigher', 'harbor', 'cargo'], ['id-harbor-crew', 'Crew Rosters', 'harbor', 'crew'],
  ['id-meadow-mgr', 'Manager', 'meadow', 'coordination'], ['id-meadow-helper', 'Ops', 'meadow', 'coordination'],
  ['id-meadow-lan', 'Lantern', 'meadow', 'seeds'], ['id-meadow-ott', 'Otter', 'meadow', 'seeds']
]
export function team(now: number) {
  const meta: any = {}, icons: any = {}, home: any = {}, chats: any = {}
  TEAM.forEach(([id, display, project, group], i) => {
    const mgr = /-mgr$|-lead$/.test(id), ops = /-helper$/.test(id)
    meta[id] = { id, name: id.slice(3).toUpperCase(), display, project, group, role: mgr ? 'manager' : ops ? 'ops' : 'member', side: id === 'id-lead' ? 'left' : ops ? 'right' : mgr ? 'center' : null, icon: 'bot', remote: false, order: i + 1, seat: id.slice(3) }
    icons[id] = 'bot'; home[id] = 'tok-' + id; chats[id] = [['tok-' + id, 'Home', true, now - H]]
  })
  const flow = (id: string, a: string, b: string, h: number) => ({ id, a, b, kind: a === 'ME' ? 4 : 2, time: now - h * H, title: 'Message ' + id, waiting: false, inferred: false, answered: 0, body: '' })
  return { schema: 2, layout: SEATED, at: now, bots: TEAM.map(r => r[0]), meta, icons, home, chats, relations: [], items: [] as any[], workers: [] as any[], unlinked: [], busy: [], panes: [], warnings: [], asks: [],
    flows: [flow('m1', 'ME', 'id-harbor-mgr', .1), flow('m2', 'ME', 'id-meadow-mgr', .2), flow('m3', 'id-lead', 'id-helper', .5), flow('m4', 'id-harbor-mgr', 'id-harbor-boat', .6), flow('m5', 'id-harbor-gift', 'id-harbor-cargo', .7), flow('m6', 'id-meadow-mgr', 'id-meadow-lan', .3)] }
}
export const item = (bot: string, n: number, status: string, title: string, extra: any = {}, question = '') =>
  [bot, n, status, title, question, 'tok-' + n, { uid: 'u' + n, links: [], events: [], createdAt: extra.at || 0, ...extra }]

const stub = (snap: any, o: any) => `
  window.__botControlTest = true; window.__errors = []; window.__reqs = [];${o.plans === undefined ? '' : ` window.__plans = ${JSON.stringify(o.plans)};`} window.__snap = ${JSON.stringify(snap)}; window.__art = ${JSON.stringify(o.art || null)};${o.usage ? ` window.__usage = ${JSON.stringify(o.usage)};` : ''} window.__answers = ${JSON.stringify(o.answers || { rev: 0, list: [] })};
  addEventListener('error', e => __errors.push(String(e.error?.stack || e.message))); addEventListener('unhandledrejection', e => __errors.push(String(e.reason)));
  // The worker's side of the settings menu. __choices.fail: it does not answer; lost: it cannot read the stored choices; unsaved: nor store one.
  window.__choices = async a => { const P = window.BotPrefs, C = window.__choices; if (C.fail) throw Error('no worker')
    if (C.lost) return { ok: false, prefs: { usage: null, prompts: null }, intro: false, known: false, saved: true }
    C.now ??= P.check((await orca.storage.get(P.KEY)) ?? null); C.intro ??= ${!!o.intro}
    if (a.reset) for (const k of P.LOOK) C.now[k] = P.DEFAULTS[k]; if (a.seen) C.intro = false
    for (const [k, v] of Object.entries(a)) if (P.valid(k, v)) { C.now[k] = v; if (P.READS.includes(k)) C.intro = false }
    if (Object.keys(a).length) await orca.storage.set(P.KEY, { v: 1, ...C.now })
    return { ok: true, saved: !C.unsaved, prefs: { ...C.now }, intro: C.intro, known: true, remaining: ${!!o.remaining}, web: ${o.web !== false} } }
  { const st = { source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.0.0' };
    window.orca = { on(n, f) { (window.__on ??= {})[n] = f }, storage: { async get(k) { if (k === 'prefs:v1' && ${o.slow || 0}) await new Promise(r => setTimeout(r, ${o.slow || 0})); const kept = ${JSON.stringify({ ...(o.keep || o.all ? {} : { uiState: { v: 2, at: 0, project: 'harbor' } }), ...o.stored })}; // the tab seen last: one project, not all (o.all: a first start)
      if (k in kept) return kept[k]; return ${!!o.keep} ? JSON.parse(localStorage.getItem('test.' + k) || 'null') : null }, async set(k, v) { if (${!!o.keep}) localStorage.setItem('test.' + k, JSON.stringify(v)) } }, shell: {}, plugin: { on(n, f) { if (n === 'live') window.__live = f }, async request(n, a) {
      __reqs.push([n, a]);
      if (window.__side?.names.includes(n)) return window.__side(n, a); // the worker's real answers (setup-helper.ts)
      if (n === 'snapshot') window.__first ??= { cached: !!data?.cached, ids: (data?.flows || []).map(f => f.id) }; // what stood there before the first read
      if (n === 'snapshot') return { ...JSON.parse(JSON.stringify(__snap)), ...st };
      if (n === 'status') return st;
      if (n === 'art') return window.__art;
      if (n === 'messages') return window.__messages ? await window.__messages(a) : { changed: false };
      if (n === 'usage') return window.__usage || null;
      if (n === 'prefs' || n === 'setPrefs') return __choices(a);
      if (n === 'keepPlan') return { ok: window.__plans !== null };
      if (n === 'plans') return { plans: window.__plans === undefined ? {} : window.__plans };
      // Decisions put off, as put-off.mjs keeps them. __putOff.fail: it cannot store one.
      if (n === 'putOff') { const P = window.__putOff ??= { rev: 0 }, was = P.rows ?? (await orca.storage.get('putOff:v1'))?.rows ?? []; P.rows = was; const list = () => ({ ok: true, rev: P.rev, rows: P.rows })
        if (!a.put && !a.drop) return { ok: true, list: list() }; if (P.fail) return { ok: false, list: list() }
        P.rows = was.filter(r => r[0] !== a.put?.[0] && !a.drop?.some(d => d[0] === r[0] && (d[1] === undefined || d[1] === r[2]))).concat(a.put ? [a.put] : []); P.rev++; await orca.storage.set('putOff:v1', { v: 1, rows: P.rows }); return { ok: true, list: list() } }
      if (n === 'answers') return JSON.parse(JSON.stringify(__answers));
      return { ok: true } } } } }
  // Orca puts its theme on the page and says so; without the second the page keeps what this computer itself is set to.
  document.addEventListener('DOMContentLoaded', () => { document.documentElement.classList.add(${JSON.stringify(o.theme || 'dark')}); window.__on?.theme?.() })`

export async function openPanel(prefix: string) {
  const c = await openChromeWithServer({ rootDir: SRC_DIR, prefix, windowSize: '1400,1000' }), { send, on, evalJs } = c
  let preload = ''
  const size = (width: number, height = 1000) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const waitFor = async (expr: string, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await evalJs(`!!(${expr})`)) return true; throw Error('never: ' + expr) }
  const load = async () => {
    let off = () => {}
    const loaded = new Promise<void>(r => { off = on('Page.loadEventFired', () => { off(); r() }) as any })
    await send('Page.navigate', { url: c.baseUrl + '/panel.html' }); await withTimeout(loaded, 15000, 'load')
    await waitFor(`window.__bcBoot && data && !data.cached && (ui.tab === 'now' || !document.querySelector('#bot-list').hidden || window.botControlMap && document.querySelector('#map .node.me') && !botControlMap.state.moving)`).catch(async e => { throw Error(e.message + '\non the page: ' + await evalJs('JSON.stringify(window.__errors)')) })
    await sleep(400)
  }
  const boot = async (snap: any, o: any = {}) => {
    await size(o.width || 1200, o.height)
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: o.motion ? 'no-preference' : 'reduce' }] })
    await send('Emulation.setScrollbarsHidden', { hidden: true })
    if (o.side) await o.side(c)
    if (preload) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preload })
    preload = (await send('Page.addScriptToEvaluateOnNewDocument', { source: stub(snap, o) + ';' + (o.script || '') })).identifier
    await load()
  }
  const mouse = (type: string, x: number, y: number, extra: any = {}) => send('Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...extra })
  const at = async (sel: string, fx = .3, fy = .25): Promise<[number, number]> => { const p = await evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width * ${fx}, r.top + r.height * ${fy}] : null })()`); if (!p) throw Error('not shown: ' + sel); return p }
  const hover = async (sel: string, fx?: number, fy?: number) => { const [x, y] = await at(sel, fx, fy); await mouse('mouseMoved', x - 4, y); await mouse('mouseMoved', x, y); return [x, y] }
  const press = async (sel: string, hold = 0, fx?: number, fy?: number) => { const [x, y] = await hover(sel, fx, fy); if (hold) await sleep(hold); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }) }
  const wheel = (x: number, y: number, deltaX: number, deltaY = 0) => mouse('mouseWheel', x, y, { deltaX, deltaY })
  const key = async (k: string, modifiers = 0) => {
    const code = ({ Enter: 13, Escape: 27, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, Tab: 9, ' ': 32 } as any)[k] || 0
    await send('Input.dispatchKeyEvent', { type: k === 'Enter' || k === ' ' ? 'keyDown' : 'rawKeyDown', key: k, code: k === ' ' ? 'Space' : k, modifiers, windowsVirtualKeyCode: code, ...(k === 'Enter' ? { text: '\r' } : k === ' ' ? { text: ' ' } : {}) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k === ' ' ? 'Space' : k, modifiers, windowsVirtualKeyCode: code })
  }
  // The map at rest, and what it shows in numbers (map3d.js state).
  const rest = () => waitFor('map.hidden || !botControlMap.state.moving && !botControlMap.state.waiting'), map = () => evalJs('botControlMap.state')
  // A spot on the map with nothing on it: no card, sphere or line of the shown project. inside: in that group's sphere.
  const blank = (inside = ''): Promise<[number, number]> => evalJs(`(() => { const m = map.getBoundingClientRect(), s = botControlMap.state, k = s.side === 'harbor' ? -1 : 1, G = s.groups.find(g => g.key === ${JSON.stringify(inside)})?.s
    const lineGap = (x, y) => Math.min(99, ...s.lines.filter(l => l.ends).map(({ ends: [p, q] }) => { const dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) }))
    for (let y = 24; y < Math.min(m.height, innerHeight - m.top) - 12; y += 9) for (let x = 24; x < m.width - 24; x += 9) {
      if (document.elementFromPoint(x + m.left, y + m.top) !== map || lineGap(x, y) < 14) continue
      if (G ? Math.hypot(G[0] - x, G[1] - y) > G[2] * .85 : s.groups.some(g => g.side === k && Math.hypot(g.s[0] - x, g.s[1] - y) < g.s[2] + 12)) continue
      return [x + m.left, y + m.top] } throw Error('no empty spot') })()`)
  const click = async (x: number, y: number) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }) }
  const drag = async (x: number, y: number, dx: number, dy: number, extra: any = {}) => {
    await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1, ...extra })
    for (let i = 1; i <= 10; i++) { await mouse('mouseMoved', x + dx * i / 10, y + dy * i / 10, { buttons: 1, ...extra }); await sleep(10) }
    await mouse('mouseReleased', x + dx, y + dy, { button: 'left', clickCount: 1, ...extra })
  }
  return { rest, map, blank, click, drag, send, on, evalJs, boot, load, size, waitFor, mouse, at, hover, press, wheel, key, close: c.close }
}

// ---- For the map's tests ----
export const worker = (bot: string, k: number, status = 'In progress') => [bot, 400 + k, 'Worker ' + k, status, Date.now() - 60000 * k, '', status === 'Completed' ? Date.now() - 1000 : null, '', 'w-' + bot + k]
// News as the worker sends it; a later full read says the same.
export const live = (x: any) => `(() => { const p = ${JSON.stringify(x)}; Object.assign(__snap, p); __live(p); return 0 })()`
// Where everything stands on the page: cards, line ends, what is under the map. In the list form the cards' own boxes.
export const PLACES = `(() => { const o = {}, s = window.botControlMap?.state, r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top + scrollY, b.width, b.height].map(v => +v.toFixed(2)) }
  if(map.hidden){for(const e of document.querySelectorAll('.bl-entry'))o[e.dataset.row]=r(e);o.list=r(document.querySelector('#bot-list'));o.usage=r(document.querySelector('#usage'));return o}
  for (const e of map.querySelectorAll('.c3')) if (e.offsetWidth && getComputedStyle(e).visibility !== 'hidden') o[e.querySelector('.node').dataset.bot || 'ME'] = r(e)
  for (const l of s.lines) if (l.ends && !l.dec) o['line ' + l.key] = l.ends.map(p => p.map(v => +v.toFixed(2)))
  o.map = r(map); o.strip = r(document.getElementById('work-strip')); o.usage = r(document.getElementById('usage')); return o })()`
export const OVER = `(() => { const c = [...document.querySelectorAll('#map .c3,.bl-entry')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => e.firstElementChild.getBoundingClientRect()); let m = 0
  for (const [i, a] of c.entries()) for (const b of c.slice(i + 1)) m = Math.max(m, Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))); return +m.toFixed(1) })()`
export const unhover = async (p: any) => { await p.mouse('mouseMoved', 3, 3); await p.evalJs('document.activeElement?.blur(); 0'); await sleep(250); await p.rest() }
export const withPanel = async (name: string, assertNoErrors: (e: string[]) => void, f: (p: any) => Promise<void>) => { const p = await openPanel(name); try { await f(p); assertNoErrors(await p.evalJs('window.__errors')) } finally { await p.close() } }
export const goTab = async (p: any, tab: string) => { await p.evalJs(`projectTo('${tab}'); 0`); await sleep(80); await p.rest() }
