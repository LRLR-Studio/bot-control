// Everything that can change on the screen while it is up, in one table, and the one question asked after each: is this the
// screen one gets by opening it that way? Test-only; never loaded by the plugin. changes*.test.ts play the table over the map's
// files without a browser (changes-rig.ts), changes-chrome*.test.ts in a real one (changes-page.ts); both bring a driver (Panel below), and the rest is here.
// Something new on the screen that can change: add a row to CHANGES.
import './layout.js'
import { madeBots, madeId, madeLayout, madeSnap } from './made-up.ts'
import { RAW, SEATS } from './two-projects.ts'
const L = (globalThis as any).BotLayout

// ---- What there is, as whoever opens the panel now would find it ----
export type State = {
  bots: { id: string, name: string }[], raw: any, seats: any, busy: Record<string, number>, asks: string[], says: string[] // busy: bot -> running workers; says: the workers' notices
  width: number, height: number, tab: 'map' | 'now', project: string, open: string | null, setup?: boolean, at: string | null // open: whose details; setup: the settings, in their place; at: who is pointed at
  prefs: Record<string, string>, cards: boolean, fails: boolean, old: boolean // cards: "Worker cards"; fails: reading does not work now; old: and has not for half an hour
  hand: boolean, put: string[] // the map was turned, moved or gone near by hand since the last Fit; the cards put aside
  unread?: string[] // bots Orca gave no answer for
  part?: Record<string, number[]> // what the worker left out of an answer that was too big
  stale?: boolean // half an hour went by, and there was no rest yet in which all was read again
}
const has = (s: State) => L.classifyBots(s.bots, L.read(s.raw))
export function snapshot(s: State, now: number): any {
  const file = L.read(s.raw), meta = L.classifyBots(s.bots, file), view = L.view(file, { rev: JSON.stringify(s.raw) || 'none', seats: s.seats && L.cleanSeats(s.seats) }), ids = s.bots.map(b => b.id)
  return { ...structuredClone(madeSnap(s.bots, meta, view, now)), busy: ids.filter(id => s.busy[id]), warnings: s.says.slice(), ...(s.unread?.length ? { unread: Object.fromEntries(s.unread.map(id => [id, ['items']])) } : {}), ...(s.part ? { part: s.part } : {}),
    workers: ids.flatMap(id => Array.from({ length: s.busy[id] || 0 }, (_, k) => [id, 400 + k, 'Worker ' + k, 'In progress', now - 60000 * (k + 1), '', null, '', 'w-' + id + k])),
    items: ids.filter(id => s.asks.includes(id)).map((id, i) => [id, 7 + i, 'needs_you', 'Item ' + (7 + i), 'Which one?', null, { uid: 'u' + id, events: [], links: [], prs: [], options: [], updatedAt: now - 36e5, createdAt: now - 72e5 }]) }
}
// The pages there are, and who is seen on the shown one (panel-projects.js syncPages, onPage).
export function page(s: State) {
  const file = L.read(s.raw), meta = has(s), a = L.arrange(L.cleanView(L.view(file)), s.bots.map(b => ({ id: b.id, meta: meta[b.id] })), { style: s.prefs.layout === 'orbit' ? 'orbit' : 'scatter', shown: '', all: s.prefs.allTab !== 'off' })
  const list: string[] = a.pages.map((p: any) => p.id), project = list.includes(s.project) ? s.project : list[0], of = (id: string) => { const side = a.bots.get(id)?.side; return side ? a.pages.find((p: any) => p.side === side)?.id || '' : '' }
  return { list, project, of, seen: s.bots.map(b => b.id).filter(id => project === 'all' || list.length < 2 || !of(id) && !a.bots.get(id)?.side || of(id) === project) }
}
export const listed = (s: State) => s.width < 640 || s.prefs.botView === 'list', covered = (s: State) => (!!s.open || !!s.setup) && s.width < 760 // the bots as a list; the details or the settings instead of the map
export const mapUp = (s: State) => s.tab === 'map' && !listed(s) && !covered(s)

// ---- The table ----
// What a change does to those who are there: 'none' moves nobody; 'one' may move the map, as one; '' anything (what then stands there is compared).
export type Change = { name: string, then: (s: State) => State, does: (p: Panel, s: State, was: State) => any, when: (s: State) => boolean, moves: '' | 'none' | 'one', reads?: boolean } // reads: a read fails on the way
const CHANGES: Change[] = []
const row = (name: string, then: Change['then'], does: Change['does'], when: Change['when'] = () => true, moves: Change['moves'] = '') => { CHANGES.push({ name, then, does, when, moves }) }
const news: Change['does'] = (p, s) => p.news(s), with_ = (more: Partial<State>) => (s: State): State => ({ ...s, ...more }), copy = <T>(v: T): T => structuredClone(v)
// The window. 640: the map becomes available; 2098: the details stand beside the content from there on.
for (const width of [340, 630, 700, 1000, 1200, 1600, 2090, 2110, 2128, 2560]) row(`${width} px wide`, with_({ width }), (p, s) => p.size(s.width, s.height), s => s.width !== width)
for (const height of [720, 800, 900]) row(`${height} px high`, with_({ height }), (p, s) => p.size(s.width, s.height), s => s.height !== height)
row('a tall window', with_({ width: 1000, height: 1700 }), (p, s) => p.size(s.width, s.height))
// The details.
const others = (s: State) => page(s).seen.filter(id => id !== s.open), pick = (at: number) => (s: State): State => { const l = others(s); return { ...s, open: l[Math.floor(at * (l.length - 1))], setup: false, at: null, put: s.put } }
for (const [name, at] of [['the first bot is pressed', 0], ['a bot in the middle is pressed', .5], ['the last bot is pressed', 1]] as const) row(name, pick(at), (p, s) => p.open(s.open!), s => s.tab === 'map' && others(s).length > 0 && !covered(s), 'one')
row('the details are closed', with_({ open: null }), p => p.close(), s => !!s.open, 'one')
row('the settings are opened', with_({ open: null, setup: true, at: null }), p => p.settings(true), s => !s.setup && !covered(s), 'one')
row('the settings are closed', with_({ setup: false, at: null }), p => p.settings(false), s => !!s.setup, 'one')
// Bots, their names and places, the layout file. They come with a whole read, so only while reading works.
const NEW = { id: 'bot-new', name: 'Newcomer' }, SECOND = { id: 'bot-two', name: 'web.two' }, projects = (s: State): any[] => s.raw?.projects || [], entry = (s: State, id: string) => { const n = s.bots.find(b => b.id === id)!.name; return Object.keys(s.raw?.bots || {}).find(k => k === id || k === n) || id }
const goes = (s: State, id: string): State => ({ ...s, bots: s.bots.filter(b => b.id !== id), open: s.open === id ? null : s.open, at: s.at === id ? null : s.at, asks: s.asks.filter(x => x !== id), put: s.put.filter(x => x !== id) })
row('a bot comes that the file does not name', s => ({ ...s, bots: [...s.bots, NEW] }), news, s => !s.fails && !s.bots.includes(NEW), 'one')
row('a bot comes with its place in the file', s => { const raw = copy(s.raw), p = projects(s)[0]; raw.bots[SECOND.id] = { name: SECOND.name, project: p.id, ...(p.groups?.length ? { group: p.groups[0].id } : {}) }; return { ...s, raw, bots: [...s.bots, SECOND] } }, news, s => !s.fails && projects(s).length > 0 && !s.bots.some(b => b.id === SECOND.id), 'one')
row('those two leave', s => goes(goes(s, NEW.id), SECOND.id), news, s => !s.fails && (s.bots.includes(NEW) || s.bots.includes(SECOND)))
row('the last bot leaves', s => goes(s, s.bots.at(-1)!.id), news, s => !s.fails && s.bots.length > 0)
row('a bot gets a long name', s => { const id = s.bots[2].id, name = 'Release notes and the changelog', raw = copy(s.raw), k = entry(s, id); if (raw?.bots?.[k]) { raw.bots[k].label = name; if (raw.bots[k].name) raw.bots[k].name = name } return { ...s, raw, bots: s.bots.map(b => b.id === id && !(raw?.bots?.[k] && !raw.bots[k].name) ? { ...b, name } : b) } }, news, s => !s.fails && s.bots.length > 2)
const moved = (s: State, id: string, to: any) => { const raw = copy(s.raw), k = entry(s, id), { group, ...rest } = raw.bots[k] || {}; raw.bots[k] = { ...rest, ...to }; return { ...s, raw } }, member = (s: State, at: number) => { const m = has(s), l = s.bots.filter(b => m[b.id].role === 'member' && projects(s).some(p => p.id === m[b.id].project)); return l.length ? l[Math.floor(at * (l.length - 1))].id : '' }
row('a bot goes to another group', s => { const id = member(s, .3), m = has(s)[id], g = projects(s).find(p => p.id === m.project).groups; return moved(s, id, { group: g[(g.findIndex((x: any) => x.id === m.group) + 1) % g.length].id }) }, news, s => !s.fails && !!member(s, .3) && projects(s).find(p => p.id === has(s)[member(s, .3)].project).groups?.length > 1)
row('a bot goes to another project', s => { const id = member(s, .7), l = projects(s), p = l[(l.findIndex(x => x.id === has(s)[id].project) + 1) % l.length]; return moved(s, id, { project: p.id, ...(p.groups?.length ? { group: p.groups[0].id } : {}) }) }, news, s => !s.fails && projects(s).length > 1 && !!member(s, .7))
// What the bots do: it moves nothing.
const busy = (s: State, n: number) => Object.fromEntries(s.bots.slice(1, 1 + n).map((b, i) => [b.id, i % 3 + 1]))
row('a worker starts', s => ({ ...s, busy: { ...s.busy, [s.bots[1].id]: (s.busy[s.bots[1].id] || 0) + 1 } }), news, s => s.bots.length > 1 && !(s.busy[s.bots[1].id] > 3), 'none')
row('workers start at many bots', s => ({ ...s, busy: busy(s, 9) }), news, s => s.bots.length > 3, 'none')
row('all workers are done', with_({ busy: {} }), news, s => Object.keys(s.busy).length > 0, 'none')
row('decisions come', s => ({ ...s, asks: s.bots.slice(0, 3).map(b => b.id) }), news, s => s.bots.length > 0 && !s.asks.length, 'none')
row('the decisions are answered', with_({ asks: [] }), news, s => s.asks.length > 0, 'none')
row('workers say something', s => ({ ...s, says: ['The harbor list could not be read.', `${s.bots[0]?.name || 'Rex'} #7 waits for a long time.`] }), news, s => !s.says.length, 'none')
row('they have nothing more to say', with_({ says: [] }), news, s => s.says.length > 0, 'none')
row('two bots cannot be read', s => ({ ...s, unread: s.bots.slice(0, 2).map(b => b.id) }), news, s => s.bots.length > 1 && !s.unread?.length, 'none')
row('there is more than one answer holds', with_({ part: { tasks: [900, 3000] } }), news, s => !s.fails && !s.part, 'none')
row('one answer holds all again', with_({ part: undefined }), news, s => !s.fails && !!s.part, 'none')
row('they can be read again', with_({ unread: [] }), news, s => !!s.unread?.length, 'none')
row('a message flies', s => s, (p, s) => p.message(s.bots[0].id, s.bots[1].id), s => s.bots.length > 1, 'none')
// Tabs.
const tab = (at: (l: string[], now: string) => string) => (s: State): State => ({ ...s, project: at(page(s).list, page(s).project), at: null, hand: s.hand && at(page(s).list, page(s).project) === page(s).project })
for (const [name, at] of [['the first tab', l => l[0]], ['the tab beside', (l, now) => l[(l.indexOf(now) + 1) % l.length]], ['the last tab', l => l.at(-1)!]] as [string, (l: string[], now: string) => string][]) row(name, tab(at), (p, s) => p.project(s.project), s => at(page(s).list, page(s).project) !== page(s).project)
row('the Work list', s => ({ ...s, tab: 'now', at: null }), p => p.tab('now'), s => s.tab === 'map' && !covered(s))
row('back to the bots', with_({ tab: 'map' }), p => p.tab('map'), s => s.tab === 'now' && !covered(s))
// The menu.
const choice = (key: string, a: string, b: string, name: string, moves: Change['moves'] = '', when: Change['when'] = () => true) => row(name, s => ({ ...s, prefs: { ...s.prefs, [key]: s.prefs[key] === b ? a : b } }), (p, s) => p.pref(key, s.prefs[key]), when, moves)
choice('language', 'auto', 'ko', 'Language')
choice('listLook', 'compact', 'detailed', 'Detailed list')
choice('listLook', 'compact', 'first', 'Now first list')
choice('botView', 'map', 'list', 'Bot view')
choice('layout', 'scatter', 'orbit', 'Map layout'); choice('groupCircles', 'on', 'off', 'Group circles', 'none'); choice('projectAreas', 'off', 'on', 'Project areas', 'none')
choice('allTab', 'on', 'off', 'All projects tab'); choice('traces', '10h', 'day', 'Lines stay', 'none'); choice('places', 'file', 'auto', 'Places', '', s => !!s.seats); choice('motion', 'on', 'off', 'Motion', 'none'); choice('theme', 'dark', 'light', 'Theme', 'none'); choice('clock', '24h', '12h', 'Clock', 'none')
choice('botDetails', 'chats', 'tasks', 'Bot details', 'none')
choice('completedPreview', '10', '20', 'Completed workers', 'none')
choice('usageDisplay', 'left', 'used', 'Usage percentages', 'none')
choice('timeline', 'off', 'on', 'Work timeline', 'none'); choice('putOff', 'off', 'on', 'Put off decisions', 'none'); choice('answerTimes', 'off', 'on', 'Waiting times', 'none')
choice('open', 'last', 'bots', 'Open on', 'none') // not 'work': what is opened anew here is then taken to its tab by hand
row('Worker cards', s => ({ ...s, cards: !s.cards }), p => p.cards(), mapUp, 'none')
// Out of sight and back. What the panel is told meanwhile is taken in, and drawn when it shows.
const HALF = 31 * 60000, away = (ms: number, meanwhile?: Change['does']): Change['does'] => async (p, s, was) => { await p.hide(); if (meanwhile) { await p.wait(ms / 2); await meanwhile(p, s, was) } await p.wait(ms); await p.show() }
row('hidden for a moment', s => s, away(400), () => true, 'none')
row('hidden for half an hour', s => ({ ...s, old: s.fails, stale: true }), away(HALF), () => true, 'none')
row('hidden for half an hour, and a worker starts', s => ({ ...s, old: s.fails, stale: true, busy: { ...s.busy, [s.bots[0].id]: 1 } }), away(HALF, news), s => s.bots.length > 0, 'none')
row('hidden, and shown in another window', with_({ width: 1400, height: 860 }), away(400, (p, s) => p.size(s.width, s.height)))
// The hand. It leaves the map as it is until Fit; what is under it is not compared before (ON_PURPOSE).
const hand = (s: State): State => ({ ...s, hand: true, at: null }), turned = (s: State): State => ({ ...s, hand: true }), bots = (s: State) => mapUp(s) && s.bots.length > 0
row('turned with the arrow keys', turned, p => p.turn(2), bots); row('turned back with the arrow keys', turned, p => p.turn(-1), bots)
row('turned with the mouse', hand, p => p.swing(130, 40), bots)
row('gone near with the wheel', hand, p => p.wheel(-240), bots); row('and out again', hand, p => p.wheel(300), s => bots(s) && s.hand)
row('a card is put aside', s => { const id = page(s).seen[Math.min(3, page(s).seen.length - 1)]; return { ...hand(s), put: [...new Set([...s.put, id])] } }, (p, s) => p.drag(s.put.at(-1)!, 70, 50), s => bots(s) && page(s).seen.length > 0 && !s.put.length)
row('Fit', s => ({ ...s, hand: false, put: [], at: null }), p => p.fit(), mapUp)
row('a bot is pointed at', s => ({ ...s, at: page(s).seen[0] }), (p, s) => p.point(s.at), s => bots(s) && page(s).seen.length > 0 && !s.at, 'one')
row('nothing is pointed at', with_({ at: null }), p => p.point(null), s => !!s.at, 'one')
// Reading.
row('reading fails', s => ({ ...s, fails: true, old: !!s.stale }), (p, s) => p.read(s), s => !s.fails, 'none'); row('reading works again', with_({ fails: false, old: false }), (p, s) => p.read(s), s => s.fails, 'none')
for (const saved of [true, false]) row(`opened again: the first read fails, the next works, ${saved ? 'with' : 'without'} a saved map`, s => ({ ...s, fails: false, old: false, hand: false, put: [], at: null }), (p, s) => p.again(s, saved), s => s.tab === 'map')
for (const c of CHANGES.slice(-2)) c.reads = true
export { CHANGES }

// ---- What it begins with ----
const start = (more: Partial<State>): State => ({ bots: [], raw: null, seats: null, busy: {}, asks: [], says: [], width: 1600, height: 900, tab: 'map', project: 'all', open: null, at: null, prefs: { layout: 'scatter', groupCircles: 'on', projectAreas: 'off', allTab: 'on', traces: '10h', places: 'file', motion: 'on', theme: 'dark', clock: '24h', open: 'last', botDetails: 'chats', completedPreview: '10' }, cards: false, fails: false, old: false, hand: false, put: [], ...more })
const madeStart = (n: number, projects: number, groups: boolean, more: Partial<State> = {}) => start({ bots: madeBots(n), raw: madeLayout(n, projects, groups), busy: { [madeId(1)]: 2 }, ...more })
export const STARTS: Record<string, State> = {
  'nobody': start({}), '14 bots without projects': madeStart(14, 0, false), 'one project in groups': madeStart(9, 1, true),
  'two projects': madeStart(14, 2, false), 'two projects in groups': madeStart(24, 2, true), 'four projects in groups': madeStart(30, 4, true),
  'two projects with seats': start({ bots: Object.keys(RAW.bots).map(name => ({ id: name, name })), raw: RAW, seats: SEATS, project: 'harbor' })
}

// ---- Who plays it ----
export type Picture = { list: boolean, high: number, tab: string, project: string, open: string | null, says: string[], cards: Record<string, number[]>, circles: Record<string, number[]>, of: Record<string, string>, whole: boolean, around?: Record<string, string> } // circles: [middle x, y, radius] of the groups; of: a card's circle; cards: [middle x, y, width, height] of all that are seen, px of the map; whole: the whole view, not near
export type Panel = {
  news(s: State): any, read(s: State): any, again(s: State, saved: boolean): any, size(w: number, h: number): any, open(id: string): any, close(): any, settings(on: boolean): any, project(id: string): any, tab(t: string): any, pref(k: string, v: string): any, cards(): any, message(a: string, b: string): any
  hide(): any, show(): any, turn(n: number): any, swing(dx: number, dy: number): any, wheel(dy: number): any, drag(id: string, dx: number, dy: number): any, fit(): any, point(id: string | null): any
  wait(ms: number): Promise<any>, rest(): Promise<any> // rest: until nothing moves and nothing is on its way
  picture(): Promise<Picture>, wrong(): Promise<string[]> // wrong: what went wrong on the way since it was asked last (errors, cards at no place, a frame that jumps, drawing that does not stop)
  passing(): Promise<string[]> // every notice that stood there since it was asked last, however short
  out(id: string): Promise<number> // px of that card out of sight, or under the details
  name(id: string): Promise<number | null> // how high that bot's name is written, px; null where its card is one line or an icon
  kept(): Promise<any>, end(): any // kept: the places the worker keeps
}
export type Layer = { open(s: State, kept: any): Promise<Panel>, partNotice(part: NonNullable<State["part"]>): string, near: number } // near: px two pictures may differ, for what is rounded

// ---- The comparison ----
// Where the screen is meant to be another than one opened now. Each with its reason; nothing else is let through.
export const ON_PURPOSE = [
  { what: 'the map after a hand moved it', why: 'whoever turns it, goes near or puts a card aside keeps what they made until Fit: compared after Fit', when: (s: State) => s.hand },
  { what: 'near a pressed bot', why: 'a press goes to a bot that could not be seen or read, and the map stays there while its details are open, also when the window would now have room: compared after Fit', when: (_: State, a: Picture, b: Picture) => a.whole !== b.whole || !a.whole },
  { what: 'the notice "Data is over 30 minutes old."', why: 'said when reading has not worked for that long; a panel opened now shows the saved map and says that beside its name instead', when: (s: State) => s.old }
] as const
// The same for single cards. In a tab with seats a full circle makes room as it comes: a bot at work gets its whole card there, who began first
// keeps it, and who came later goes around the others (map-fit.js grow, fits). So the cards of such a circle depend on what came first.
// It also follows the window's shape little by little and folds the cards of a circle that gets small, so there the details move more than the whole; what then stands is compared.
const seated = (s: State) => !!s.seats && s.prefs.places !== 'auto' && page(s).project !== 'all'
function unlike(s: State): Set<string> {
  if (!seated(s)) return new Set(); const m = has(s), of = (id: string) => m[id].project + '/' + m[id].group, full = new Set(s.bots.filter(b => s.busy[b.id] || b === NEW || b === SECOND).map(b => of(b.id)))
  return new Set(s.bots.filter(b => full.has(of(b.id))).map(b => b.id))
}
const OLD = 'Data is over 30 minutes old.', FAILED = 'Sync failed. Reload to retry.', but = (p: Picture, out: Set<string>, old = false): Picture => ({ ...p, around: old && p.around ? { ...p.around, 'the notices': '' } : p.around, says: old ? p.says.filter(t => t !== OLD) : p.says, cards: Object.fromEntries(Object.entries(p.cards).filter(([k]) => !out.has(k))) })
const say = (n: number) => +n.toFixed(1)
export function differences(a: Picture, b: Picture, near: number): string[] {
  const out: string[] = []; for (const k of ['list', 'tab', 'project', 'open'] as const) if (a[k] !== b[k]) out.push(`${k}: ${a[k]}, opened that way ${b[k]}`)
  if (a.says.join('|') !== b.says.join('|')) out.push(`notices: ${JSON.stringify(a.says)}, opened that way ${JSON.stringify(b.says)}`)
  if (Math.abs(a.high - b.high) > near) out.push(`the map is ${say(a.high)} px high, opened that way ${say(b.high)}`)
  const gone = Object.keys(b.cards).filter(k => !a.cards[k]), more = Object.keys(a.cards).filter(k => !b.cards[k]); if (gone.length) out.push(`cards not seen: ${gone.slice(0, 4)}`); if (more.length) out.push(`cards too many: ${more.slice(0, 4)}`)
  // Elsewhere, or only of another size where it stands: the smaller one lies in the larger (one at the edge grows inwards).
  const off = Object.keys(a.cards).filter(k => b.cards[k]).map(k => [k, Math.max(...a.cards[k].map((v, i) => Math.abs(v - b.cards[k][i])))] as const).filter(([, d]) => !(d <= near)).sort((x, y) => y[1] - x[1])
  const inside = ([k]: readonly [string, number]) => { const [p, q] = [a.cards[k], b.cards[k]].sort((x, y) => x[2] - y[2]); return Math.abs(p[2] - q[2]) > near && [0, 1].every(i => Math.abs(p[i] - q[i]) <= Math.abs(q[i + 2] - p[i + 2]) / 2 + near) }
  for (const [l, how] of [[off.filter(x => !inside(x)), 'elsewhere'], [off.filter(inside), 'of another size']] as const) if (l.length) out.push(`${l.length} cards ${how}, ${l[0][0]} by ${say(l[0][1])} px`)
  for (const k in a.around || {}) if (b.around && a.around![k] !== b.around[k]) out.push(`${k}: ${a.around![k].slice(0, 300)}, opened that way ${b.around[k].slice(0, 300)}`)
  return out
}
// How far is a card, at most, from where it would be if the map had only been made wider, higher or smaller? The circles go to their share of the
// width and the height (each its own), and in a circle everything has one size: that is what the details do to a map (map-open.js place).
// Or it stays while its circle grows for a newcomer, or it stands beside the owner and keeps to that card. A card that gets larger than the others do (its bot is
// pressed or pointed at) may move inwards by half of that.
function apart(a: Picture, b: Picture): [number, string] {
  const spot = (p: Picture, k: string) => p.circles[p.of[k]] || p.cards[k], l = Object.keys(a.cards).filter(k => b.cards[k] && a.of[k] === b.of[k]); if (l.length < 3) return [0, '']
  // Where the map as a whole went, along one side: the middle one of all slopes between two spots, so that no single circle that grew bends it.
  const middle = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1], fit = (i: number) => {
    const at = [...new Map(l.map(k => [spot(a, k)[i].toFixed(1), [spot(a, k)[i], spot(b, k)[i]]])).values()], f = middle(at.flatMap(([u, v], n) => at.slice(n + 1).filter(([w]) => Math.abs(w - u) > 1).map(([w, z]) => (z - v) / (w - u)))) ?? 1, m = middle(at.map(([u, v]) => v - u * f)); return (v: number) => m + v * f
  }, X = fit(0), Y = fit(1)
  const usual = Math.min(...l.map(k => b.cards[k][2] / a.cards[k][2]))
  return l.map(k => {
    const s = spot(a, k), t = spot(b, k), p = a.cards[k], q = b.cards[k], own = q[2] / p[2], from = (c: number[], d: number[], f: number) => Math.hypot(q[0] - d[0] - (p[0] - c[0]) * f, q[1] - d[1] - (p[1] - c[1]) * f)
    const inside = a.of[k] ? Math.min(from(s, t, own), from(s, t, t[2] / s[2])) : 0 // in its circle: as the card grew, or as the circle did (a card of one line has a least size)
    const shift = Math.hypot(t[0] - X(s[0]), t[1] - Y(s[1])) - (a.of[k] ? Math.abs(t[2] - s[2]) * .05 : 0) // a circle that grew for a newcomer has its middle a little beside its place, and that is drawn as large as the map
    const d = Math.min(Math.max(shift, inside), Math.hypot(q[0] - X(p[0]), q[1] - Y(p[1])), from(a.cards.ME, b.cards.ME, own))
    return [d - Math.max(0, q[2] - p[2] * usual) / 2, k] as [number, string]
  }).sort((x, y) => y[0] - x[0])[0]
}

// Faults of the plugin that are known and not mended yet. order: the shortest one that shows it; is: what is let through elsewhere because of it, only
// where `when` says so; browser: only the measures of a real one show it. Each is played by changes.test.ts or changes-chrome-known.test.ts, which fails as soon as it is mended, so that its line goes.
export const KNOWN: { what: string, order: string, is: RegExp, when: (s: State) => boolean, browser?: boolean }[] = [
  // Whoever stays keeps its place when another leaves (map-layout.test.ts); a map opened now has only the smaller group to go by and may find
  // its circle another place. Looked for again at each leaving, a circle would jump, at times across the whole map: that is worse than what one sees now.
  { what: 'in a tab with seats, a group the file has no place for stays where it was when one of its bots leaves; opened anew its circle stands elsewhere', order: 'two projects with seats: the tab beside > the last bot leaves',
    is: /^1 cards elsewhere, MEADOW-VISITORS by /, when: s => seated(s) && s.bots.some(b => b.name === 'MEADOW-VISITORS') && !s.bots.some(b => b.name === 'MEADOW-MARKET') },
  // A circle that grew to one side goes by its old middle in a stretched window (map-open.js place), so that nobody in it moved as it grew; how far its new
  // middle is off that one goes by the size of the map. The details make a tall map smaller, but not lower, so this one circle comes nearer to its old middle than the others move.
  { what: 'in a tall window, a circle that grew for more bots moves a few px of its own when the details open', order: 'one project in groups: a tall window > a bot goes to another group > the last bot leaves > a bot goes to another group > a bot goes to another group > the first bot is pressed',
    is: /^not moved as one: bot-\d+ by \d(\.\d)? px$/, when: s => s.height > s.width && !s.seats && projects(s).some(p => p.groups?.length) }
]
const known = (browser: boolean): Known => (what, _change, s) => KNOWN.some(k => (browser || !k.browser) && k.is.test(what) && k.when(s))
export const isKnown = known(false), isKnownInBrowser = known(true)
// Does it still go wrong? For the tests of KNOWN: what they say when it does not.
export async function mended(layer: Layer, k: typeof KNOWN[number]) { const [from, steps] = order(k.order), { fault } = await play(layer, STARTS[from], steps); return fault?.what.some(w => k.is.test(w)) ? '' : `mended? Then take it out of KNOWN in changes.ts: ${k.order} => ${fault?.what || 'as it should be'}` }

export type Step = [name: string, wait: number] // wait: ms until the next change; REST: until everything stands
export const REST = Infinity
export type Known = (what: string, change: string, s: State) => boolean
export type Fault = { at: number, change: string, what: string[] }
export const BY = new Map(CHANGES.map(c => [c.name, c]))
export const settle = (s: State): State => { const project = page(s).project; return project === s.project ? s : { ...s, project } }

const TURNED_MIN = 7.8 // px: how high a name pointed at on a turned map is at least; it grows less there so as not to cover its neighbours, and the hover card says it too

// Plays the steps and looks after every rest. mind: the known faults are left out (KNOWN).
export async function play(layer: Layer, from: State, steps: Step[], known: Known = () => false): Promise<{ fault: Fault | null, state: State, looks: number, played: number }> {
  let s = settle(from), looks = 0, played = 0, rested = true; const p = await layer.open(s, {}); let was: Picture | null = await rest(p), says = new Set((was as Picture).says)
  // A partial read can be superseded before the next rest. Only the exact
  // notice of an intermediate snapshot is allowed, and only until that rest.
  const partial = new Set<string>()
  async function rest(p: Panel) { await p.rest(); return p.picture() }
  try {
    for (const [at, [name, wait]] of steps.entries()) {
      const c = BY.get(name); if (!c) throw Error('no such change: ' + name); if (!c.when(s)) continue
      const before = s, turned = s.hand; s = settle(c.then(s))
      if (s.part) partial.add(layer.partNotice(s.part))
      played++; for (const t of s.says) says.add(t); if (s.fails || c.reads) says.add(FAILED); if (s.old) says.add(OLD); await c.does(p, s, before)
      const found = (what: string[]): Fault | null => { const left = what.filter(w => !known(w, name, { ...s, hand: s.hand || turned })); return left.length ? { at, change: name, what: left } : null }
      if (wait !== REST && at < steps.length - 1) { await p.wait(wait); rested = false; continue }
      looks++; let now = await rest(p); const what = await p.wrong()
      // Notices of neither the state before nor this one, however short they stood there.
      const due = new Set([...says, ...now.says]), odd = (await p.passing()).filter(t => !partial.has(t) && ![...due].some(d => t.endsWith(d.slice(-20)))); if (odd.length) what.push(`a notice that was never true: ${[...new Set(odd)].join(' / ')}`)
      const loose = unlike(s); for (const id of unlike(before)) loose.add(id)
      if (rested && was && c.moves && !(c.moves === 'one' && seated(s)) && mapUp(before) && mapUp(s) && !before.hand && !s.hand && was.whole && now.whole) {
        const owes = (s.at || s.open) && /decisions/.test(name) // a decision ties the owner to that bot, or no longer: the owner's card gets larger or smaller where it stands
        if (c.moves === 'none') { const d = differences(but({ ...was, says: now.says, high: now.high, around: undefined }, loose), but(now, loose), layer.near).filter(x => !(owes && /^\d+ cards of another size, /.test(x))); if (d.length) what.push(...d.map(x => 'moved by it: ' + x)) } else { const x = but(was, loose), y = but(now, loose), [d, id] = [apart(x, y), apart(y, x)].sort((p, q) => p[0] - q[0])[0]; // closing is opening, backwards
          if (d > 2) what.push(`not moved as one: ${id} by ${say(d)} px`) }
      }
      if (s.open && mapUp(s) && !s.hand && now.cards[s.open]) { const d = await p.out(s.open); if (d > 1) what.push(`the pressed bot ${s.open} is out of sight by ${say(d)} px`) }
      if (s.hand && s.at && !s.open && mapUp(s) && now.whole) { const px = await p.name(s.at); if (px !== null && px < TURNED_MIN) what.push(`the name of ${s.at}, pointed at on a turned map, is ${say(px)} px high`) }
      if (s.hand && mapUp(s)) { await p.fit(); s = { ...s, hand: false, put: [], at: null }; now = await rest(p) }
      const q = await layer.open(s, await p.kept())
      try { let then = await rest(q); if (mapUp(s) && ON_PURPOSE[1].when(s, now, then)) { await p.fit(); await q.fit(); s = { ...s, at: null }; now = await rest(p); then = await rest(q) } what.push(...differences(but(now, loose, s.old), but(then, loose, s.old), layer.near), ...(await p.wrong())) } finally { await q.end() }
      const f = found(what); if (f) return { fault: f, state: s, looks, played }
      partial.clear()
      was = now; rested = true; if (!s.fails) s = { ...s, stale: false }; says = new Set(now.says)
    }
    return { fault: null, state: s, looks, played }
  } finally { await p.end() }
}

// ---- The orders ----
// The same numbers for the same seed.
export const dice = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const WAITS = [0, 20, 60, 140, 300, 700]
// One long walk through the table in which as many as can be of "A, then B" come up, each once; done: the pairs that came up before, in this walk or another.
export function walk(from: State, seed: number, length: number, done: Set<string>, rests = 1): Step[] {
  const r = dice(seed), out: Step[] = []; let s = settle(from), last = '', dry = 0
  while (out.length < length && dry < 200) {
    const can = CHANGES.filter(c => c.when(s)), fresh = can.filter(c => !done.has(last + ' > ' + c.name)), l = fresh.length ? fresh : can, c = l[Math.floor(r() * l.length)]; dry = fresh.length ? 0 : dry + 1
    done.add(last + ' > ' + c.name); last = c.name; s = settle(c.then(s)); out.push([c.name, r() < rests ? REST : WAITS[Math.floor(r() * WAITS.length)]])
  }
  return out
}
// The shortest order from that start that still shows a fault of that kind: the fewest last steps that do, then without what it does not need, many
// steps at once first. It gives up after so many steps played, with the shortest one it has by then.
export const kind = (what: string) => what.replace(/(seen|many|high): .*/, '$1').replace(/[\d.]+|bot-\w+|[A-Z]+-[A-Z-]+|\bME\b/g, '#').replace(/[#,\s]+/g, ' ')
export async function shortest(layer: Layer, from: State, steps: Step[], fault: Fault, known?: Known, most = 1500): Promise<{ steps: Step[], fault: Fault } | null> {
  const it = kind(fault.what[0]); let played = 0
  const fails = async (l: Step[]) => { if (played > most) return null; const r = await play(layer, from, l, (w, c, s) => kind(w) !== it || !!known?.(w, c, s)); played += r.played; return r.fault }
  let best: Step[] = [], last: Fault | null = null
  for (const n of [1, 2, 3, 4, 6, 9, 14, 25, 50, 100, 400]) { best = steps.slice(-n); last = await fails(best); if (last || n >= steps.length) break } if (!last) return null
  best = best.slice(0, last.at + 1)
  for (let size = Math.max(1, best.length >> 1), again = true; again; size = Math.max(1, size >> 1)) {
    again = size > 1; for (let i = 0; i < best.length && best.length > 1;) { const l = best.toSpliced(i, size), f = l.length ? await fails(l) : null; if (f) { best = l.slice(0, f.at + 1); last = f } else i += size }
  }
  for (const [i, [name, wait]] of best.entries()) if (wait !== REST && i < best.length - 1) { const l = best.with(i, [name, REST]), f = await fails(l); if (f && f.at === l.length - 1) { best = l; last = f } } // a hurry it does not need
  return { steps: best, fault: last }
}
// 'start: change (60 ms) > change', as tell() writes it -> what play() takes.
export function order(text: string): [string, Step[]] { const at = text.indexOf(': '); return [text.slice(0, at), text.slice(at + 2).split(' => ')[0].split(' > ').map(t => { const m = /^(.*) \((\d+) ms\)$/.exec(t); return m ? [m[1], +m[2]] : [t, REST] })] }
export const tell = (start: string, steps: Step[], f: Fault) => `${start}: ${steps.map(([n, w], i) => n + (i === steps.length - 1 || w === REST ? '' : ` (${w} ms)`)).join(' > ')} => ${f.what.join('; ')}`
// Plays a long order to its end: after a fault it goes on from there, opened anew. Every kind of fault once, with its shortest order.
export async function through(layer: Layer, start: string, steps: Step[], known?: Known, most = 6) {
  const faults = new Map<string, string>(); let from = STARTS[start], at = 0, looks = 0, played = 0
  while (at < steps.length && faults.size < most) {
    const r = await play(layer, from, steps.slice(at), known); looks += r.looks; played += r.played; if (!r.fault) break
    const f = r.fault, key = kind(f.what[0]); if (!faults.has(key)) { faults.set(key, ''); const s = await shortest(layer, STARTS[start], steps.slice(0, at + f.at + 1), f, known); faults.set(key, s ? tell(start, s.steps, s.fault) : `${start}: .. ${steps.slice(Math.max(0, at + f.at - 5), at + f.at + 1).map(x => x[0]).join(' > ')} (step ${at + f.at + 1} of ${steps.length}, not with less before it) => ${f.what.join('; ')}`) }
    from = r.state; at += f.at + 1
  }
  return { faults: [...faults.values()], looks, played }
}

// ---- What the tests without a browser play ----
// Every change after every other. The pairs are shared out: a cheap map takes most, and what only a map with groups, projects or seats has is left for
// those. Worked out the same in each file, so that each can play its part.
const SHARE: [start: string, length: number][] = [['14 bots without projects', 1500], ['one project in groups', 1300], ['nobody', 200], ['two projects', 700], ['two projects in groups', 350], ['two projects with seats', 250], ['four projects in groups', 120]]
export const PAIRS = new Set<string>(), WALKS = new Map(SHARE.map(([start, length], i) => [start, walk(STARTS[start], 11 + i, length, PAIRS)]))
