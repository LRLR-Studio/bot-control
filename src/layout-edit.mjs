// One change that a person makes in the settings, applied to the parsed content of the layout file: edit(raw, change, about) -> { raw, said } or
// { why, at }. It opens no file and knows nothing of Orca; what is given stays as it is. said: the change in words, for Undo.
// about: { bots: what classifyBots gets of the bots there are, seated: the sides ("left" ...) whose places stand in the seats file }.
// What the reader (layout.js) makes of the file before and after decides whether a change may be written: it brings no new fault.
//
//   A project or group a change names is found by its id in the reader's sense, also where the file says none.
//   Before a change of what there is, or of a name (pin): every id, side and reference that follows from a name or a place in the list is written down,
//   or a renamed project would lose its bots and a removed one would move the next to its side.
//   Who comes into a group no longer has a place beside the owner or in Coordination, or the group would not be seen; one on another computer (remote) keeps it.
//   A bot's entry is the one the reader uses for it. A new one stands under Orca's id without a name, so that its label survives a rename in Orca,
//   and says what the bot has now: its project and group (it may belong by the beginning of its name) and, with a seats file, its seat.
import './layout.js'
const { MAX_PROJECTS, STYLES, SHARED, NAMES, SIDES, GLYPHS, MAX_PLANS, PLAN_MAX, PLAN_SECRET, PLAN_SENTINEL, read, view, classifyBots, entriesOf, rowsOf, faults, madeId, text } = globalThis.BotLayout
const MAX_GROUPS = 40, MAX_MATCH = 20, MAX_NAMES = 10
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v), low = s => s.toLowerCase(), put = (o, k, v) => { if (v === '' || v === null || v === undefined || Array.isArray(v) && !v.length) delete o[k]; else o[k] = v }
const HEX = /^#[0-9a-f]{6}$/
class No extends Error { constructor(why, at = '') { super(why); this.why = why; this.at = at } }
const no = (why, at) => { throw new No(why, at) }
const texts = (v, n, max, at, clean = t => text(t, max)) => { if (!Array.isArray(v) || !v.every(t => typeof t === 'string')) no('failed', at); const l = [...new Set(v.map(clean).filter(t => t.trim()))]; return l.length > n ? no('many', at) : l }
const colour = v => isObj(v) && Object.keys(v).sort().join() === 'dark,light' && HEX.test(v.light) && HEX.test(v.dark) ? { light: v.light, dark: v.dark } : no('color', 'color')
const beginning = t => t.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').trimStart().slice(0, 64) // its end may be a space: "Rex " is not "Rexford"

// The fields each change may have; another one is refused.
const FIELDS = { owner: 'names', addProjects: 'projects', project: 'id set', removeProject: 'id', orderProjects: 'ids', addGroup: 'project name bots', group: 'project id name', removeGroup: 'project id', bots: 'ids set', shared: 'name', read: 'askGemini askGrok otherComputers webUsageDetails', plan: 'provider plan target', picture: 'key file style' }
const only = (o, fields) => { if (!isObj(o) || Object.keys(o).some(k => !fields.includes(k))) no('failed') }
// The top-level parts a change may touch.
const PARTS = { owner: ['owner'], shared: ['shared'], read: ['usage', 'otherComputers', 'web'], plan: ['usage'], bots: ['bots'], picture: ['owner', 'shared', 'projects', 'usage'] }

export function edit(given, change, about = {}) {
  try {
    if (!isObj(change) || typeof change.op !== 'string' || !Object.hasOwn(FIELDS, change.op)) no('failed'); const { op, ...c } = change; only(c, FIELDS[op].split(' '))
    const raw = structuredClone(given), said = OPS[op](raw, c, { bots: about.bots || [], seated: about.seated || [], seats: read(given).seats })
    // A number or a name in a fault may be another one after the change; a bot whose project is there now may still name no group of it.
    const had = new Map(), plain = t => t.replace(/^(project|group) \d+/, '$1').replace(/^projects\..*?\.(side|color|logo)\b/, 'projects.$1').replace(/^(bots\..*)\.(?:project|group) .*$/, '$1'); for (const f of faults(given)) had.set(plain(f), (had.get(plain(f)) || 0) + 1)
    for (const f of faults(raw)) { const n = had.get(plain(f)) || 0; if (!n) no('failed'); had.set(plain(f), n - 1) }
    const may = PARTS[op] || ['projects', 'bots']; for (const k of new Set([...Object.keys(given), ...Object.keys(raw)])) if (!may.includes(k) && JSON.stringify(given[k]) !== JSON.stringify(raw[k])) no('failed')
    return { raw, said }
  } catch (e) { if (e instanceof No) return { why: e.why, at: e.at }; throw e }
}

const projectOf = (raw, id, at = 'id') => rowsOf(raw).projects.find(p => p.id === id) || no('gone', at)
const nameFor = (v, max, taken, at) => { const t = typeof v === 'string' ? text(v, max) : ''; if (!t) no('name', at); if (taken.some(n => low(n) === low(t))) no('same', at); return t }
// Writes down what now follows from names and from the order of the list. A file that says all of it stays as it is. An id that is replaced and was
// the title as well goes on as the name.
function pin(raw) {
  const t = rowsOf(raw), shown = new Map(read(raw).projects.map(p => [p.id, p])), first = (o, id, title) => { if (o.id === id) return; const rest = { ...o }, now = { id, ...(text(o.name) || title === id ? {} : { name: title }) }; for (const k in o) delete o[k]; Object.assign(o, now, rest, now) }
  for (const b of Object.values(isObj(raw.bots) ? raw.bots : {})) {
    const id = isObj(b) && b.project !== SHARED && t.by.get(text(typeof b.project === 'number' ? String(b.project) : b.project, 200)); if (!id) continue
    b.project = id; const g = t.projects.find(p => p.id === id).groupBy.get(text(typeof b.group === 'number' ? String(b.group) : b.group, 200)); if (g) b.group = g
  }
  for (const p of t.projects) { for (const g of p.groups) first(g.row, g.id, g.title); first(p.row, p.id, p.title); const s = shown.get(p.id); if (s) p.row.side = NAMES[s.side] }
}
// The bots' own entries, made where there is none. f(entry, id, meta): what is to be changed; meta: what the reader says of the bot now.
function entries(raw, ids, bots, seats, f) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.every(id => bots.some(b => b.id === id))) no('gone', 'bots')
  const layout = read(raw), got = entriesOf(bots, layout), meta = classifyBots(bots, layout)
  if (!isObj(raw.bots)) raw.bots = {}
  for (const id of ids) {
    const m = meta[id]; let e = got.has(id) ? raw.bots[got.get(id).key] : null
    if (!e) { e = {}; if (m.project !== SHARED) e.project = m.project; if (m.project !== SHARED && !['ungrouped', 'coordination'].includes(m.group)) e.group = m.group; if (seats) e.seat = m.seat; Object.defineProperty(raw.bots, id, { value: e, enumerable: true, configurable: true, writable: true }) }
    f(e, id, m)
  }
}
const joins = (e, project) => { if (project === null) { delete e.project; delete e.group } else if (e.project !== project) { delete e.group; e.project = project } }
const freeSide = raw => { const used = new Set(read(raw).projects.map(p => NAMES[p.side])); return Object.keys(SIDES).find(s => !used.has(s)) }

const OPS = {
  owner(raw, { names }) {
    const o = isObj(raw.owner) ? raw.owner : {}; put(o, 'names', texts(names, MAX_NAMES, 40, 'names')); put(raw, 'owner', Object.keys(o).length ? o : null); return 'your other names changed'
  },
  shared(raw, { name }) {
    if (typeof name !== 'string') no('failed'); const s = isObj(raw.shared) ? raw.shared : {}; put(s, 'name', text(name)); put(raw, 'shared', Object.keys(s).length ? s : null); return 'title of the shared bots changed'
  },
  addProjects(raw, { projects }, { bots, seats }) {
    if (!Array.isArray(projects) || !projects.length || projects.length > MAX_PROJECTS) no('failed')
    if (rowsOf(raw).projects.length + projects.length > MAX_PROJECTS) no('four')
    if (!Array.isArray(raw.projects)) raw.projects = []; else pin(raw)
    const names = []
    for (const p of projects) {
      only(p, ['name', 'color', 'match', 'bots']); const t = rowsOf(raw), name = nameFor(p.name, 60, t.projects.map(x => x.title), 'name'); names.push(name)
      let id = madeId(name); for (let n = 2; t.by.has(id); n++) id = madeId(name + ' ' + n)
      const row = { id, name, side: freeSide(raw), ...(p.color === undefined ? {} : { color: colour(p.color) }) }; if (p.match !== undefined) put(row, 'match', texts(p.match, MAX_MATCH, 64, 'match', beginning))
      raw.projects.push(row); if (p.bots?.length) entries(raw, p.bots, bots, seats, e => joins(e, id)); else if (p.bots !== undefined && !Array.isArray(p.bots)) no('failed')
    }
    return names.length > 1 ? names.length + ' projects added' : names[0] + ' added'
  },
  project(raw, { id, set }, { seated }) {
    only(set, ['name', 'short', 'color', 'match', 'side', 'logoStyle']); if (!Object.keys(set).length) no('failed')
    if ('name' in set || 'side' in set) { projectOf(raw, id); pin(raw) }
    const t = rowsOf(raw), p = projectOf(raw, id), row = p.row; let what = 'changed'
    if ('name' in set) { row.name = nameFor(set.name, 60, t.projects.filter(x => x !== p).map(x => x.title), 'name'); what = 'renamed' }
    if ('short' in set) { if (typeof set.short !== 'string') no('failed', 'short'); put(row, 'short', text(set.short, 24)) }
    if ('color' in set) { row.color = colour(set.color); what = 'given another colour' }
    if ('match' in set) put(row, 'match', texts(set.match, MAX_MATCH, 64, 'match', beginning))
    if ('logoStyle' in set) { if (!row.logo || !STYLES.includes(set.logoStyle)) no('failed', 'logoStyle'); row.logo = isObj(row.logo) ? { ...row.logo, style: set.logoStyle } : { file: row.logo, style: set.logoStyle } }
    if ('side' in set) {
      if (typeof set.side !== 'string' || !Object.hasOwn(SIDES, set.side)) no('failed', 'side'); const other = t.projects.find(x => x !== p && x.row.side === set.side)
      if (set.side !== row.side) { if (seated.includes(row.side) || other && seated.includes(set.side)) no('seated', 'side'); if (other) other.row.side = row.side; row.side = set.side; what = 'moved' }
    }
    return p.title + ' ' + (Object.keys(set).length > 1 ? 'changed' : what)
  },
  // An entry that says nothing any more goes too, so that its bot can join by its name again. It stays where the reader would then see the bot
  // elsewhere: by another entry with its name, in a project that is left, or with another seat; and where Orca does not list the bot now.
  removeProject(raw, { id }, { bots, seats }) {
    projectOf(raw, id); pin(raw); const p = projectOf(raw, id), botOf = new Map([...entriesOf(bots, read(raw))].map(([b, e]) => [e.key, b])), empty = []
    for (const [key, b] of Object.entries(isObj(raw.bots) ? raw.bots : {})) if (isObj(b) && b.project === id) { delete b.project; delete b.group; if (b.role !== 'remote') delete b.role; if (Object.keys(b).every(k => k === 'seat')) empty.push(key) }
    raw.projects = raw.projects.filter(r => r !== p.row)
    for (const key of empty) {
      const b = botOf.get(key); if (!b) continue
      const rest = { ...raw, bots: Object.fromEntries(Object.entries(raw.bots).filter(([k]) => k !== key)) }, l = read(rest), now = classifyBots(bots, l)[b]
      if (!entriesOf(bots, l).has(b) && now.project === SHARED && (!seats || now.seat === classifyBots(bots, read(raw))[b].seat)) raw.bots = rest.bots
    }
    if (empty.length && !Object.keys(raw.bots).length) delete raw.bots; return p.title + ' removed'
  },
  orderProjects(raw, { ids }) {
    const shown = read(raw).projects.map(p => p.id); if (!Array.isArray(ids) || ids.length !== shown.length || new Set(ids).size !== ids.length || !ids.every(i => shown.includes(i))) no('gone', 'ids')
    pin(raw); const t = rowsOf(raw), rows = ids.map(i => t.projects.find(p => p.id === i).row); raw.projects = [...rows, ...raw.projects.filter(r => !rows.includes(r))]; return 'order of the projects changed'
  },
  addGroup(raw, { project, name, bots: ids }, { bots, seats }) {
    projectOf(raw, project, 'project'); pin(raw); const p = projectOf(raw, project); if (p.groups.length >= MAX_GROUPS) no('forty')
    const title = nameFor(name, 60, p.groups.map(g => g.title), 'name'); let id = madeId(title); for (let n = 2; p.groupBy.has(id); n++) id = madeId(title + ' ' + n)
    if (!Array.isArray(p.row.groups)) p.row.groups = []; p.row.groups.push({ id, name: title })
    if (ids?.length) entries(raw, ids, bots, seats, e => { joins(e, project); e.group = id; if (e.role !== 'remote') delete e.role }); else if (ids !== undefined && !Array.isArray(ids)) no('failed'); return title + ' added'
  },
  group(raw, { project, id, name }) {
    projectOf(raw, project, 'project'); pin(raw); const p = projectOf(raw, project), g = p.groups.find(g => g.id === id) || no('gone', 'id'); g.row.name = nameFor(name, 60, p.groups.filter(x => x !== g).map(x => x.title), 'name'); return g.title + ' renamed'
  },
  removeGroup(raw, { project, id }) {
    projectOf(raw, project, 'project'); pin(raw); const p = projectOf(raw, project), g = p.groups.find(g => g.id === id) || no('gone', 'id')
    for (const b of Object.values(isObj(raw.bots) ? raw.bots : {})) if (isObj(b) && b.project === project && b.group === id) delete b.group
    p.row.groups = p.row.groups.filter(r => r !== g.row); if (!p.row.groups.length) delete p.row.groups; return g.title + ' removed'
  },
  bots(raw, { ids, set }, { bots, seats }) {
    only(set, ['project', 'group', 'role', 'label', 'icon']); if (!Object.keys(set).length) no('failed'); const to = set.project
    if (to !== undefined && to !== null && to !== SHARED) projectOf(raw, to, 'project')
    if (set.role !== undefined && ![null, 'manager', 'ops', 'member'].includes(set.role)) no('failed', 'role'); if (set.label !== undefined && typeof set.label !== 'string') no('failed', 'label')
    if (set.icon !== undefined && set.icon !== null && !GLYPHS.includes(set.icon)) no('failed', 'icon')
    const t = rowsOf(raw)
    entries(raw, ids, bots, seats, (e, id, m) => {
      if (to !== undefined && (to === null ? e.project !== undefined : (e.project === SHARED ? SHARED : t.by.get(text(e.project, 200))) !== to)) joins(e, to)
      if (set.group !== undefined) { const p = t.projects.find(p => p.id === (to ?? m.project)); if (set.group !== null && !p?.groups.some(g => g.id === set.group)) no('gone', 'group'); put(e, 'group', set.group) }
      if (set.role !== undefined && e.role === 'remote') { if (to === undefined && set.group === undefined) no('remote', 'role') } else if (set.role !== undefined) { put(e, 'role', set.role === 'member' ? null : set.role) }
      if (set.label !== undefined) {
        put(e, 'label', text(set.label, 64)); const old = text(e.name, 64), was = Array.isArray(e.was) ? e.was : []
        // The reader shows a label only with a name the bot has or had here: one that was renamed in Orca since gets its new name written, and keeps its seat.
        if (e.label && old && ![old, ...was].some(n => typeof n === 'string' && low(text(n, 64)) === low(m.name))) { if (seats && !e.seat) e.seat = m.seat; e.was = [e.name, ...was].slice(0, 20); e.name = m.name }
      }
      if (set.icon !== undefined) put(e, 'icon', set.icon)
    })
    const meta = classifyBots(bots, read(raw)); return ids.length > 1 ? ids.length + ' bots changed' : meta[ids[0]].display + ' changed'
  },
  read(raw, c) {
    if (!Object.keys(c).length) no('failed')
    if ('askGemini' in c) { if (!['limits', 'limits and plan', 'no'].includes(c.askGemini) || raw.usage !== undefined && !isObj(raw.usage)) no('failed', 'askGemini'); raw.usage = { ...raw.usage, askGemini: c.askGemini } }
    if ('askGrok' in c) { if (!['no', 'plan'].includes(c.askGrok) || raw.usage !== undefined && !isObj(raw.usage)) no('failed', 'askGrok'); raw.usage = { ...raw.usage, askGrok: c.askGrok } }
    if ('otherComputers' in c) { if (typeof c.otherComputers !== 'boolean') no('failed', 'otherComputers'); raw.otherComputers = c.otherComputers }
    if ('webUsageDetails' in c) {
      if (typeof c.webUsageDetails !== 'boolean' || !isObj(raw.web) || raw.web.on !== true) no('failed', 'webUsageDetails')
      raw.web = { ...raw.web, usageDetails: c.webUsageDetails }
    }
    return 'what is read changed'
  },
  plan(raw, { provider, plan, target }) {
    if (typeof provider !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(provider) || provider in {}) no('failed', 'provider')
    if (target !== undefined && (typeof target !== 'string' || !/^pt-[0-9a-f]{16}$/.test(target))) no('failed', 'target')
    if (typeof plan !== 'string' || raw.usage !== undefined && !isObj(raw.usage)) no('failed', 'plan')
    const u = isObj(raw.usage) ? { ...raw.usage } : {}
    if (u.plans !== undefined && !isObj(u.plans)) no('failed', 'plan')
    const plans = isObj(u.plans) ? { ...u.plans } : {}, trimmed = plan.trim()
    if (!trimmed) {
      delete plans[provider]
      put(u, 'plans', Object.keys(plans).length ? plans : null)
      put(raw, 'usage', Object.keys(u).length ? u : null)
      return 'custom plan removed'
    }
    if (/[\p{Cc}\p{Cf}]/u.test(plan)) no('planBad', 'plan')
    if (Array.from(trimmed).length > PLAN_MAX) no('planLong', 'plan')
    if (PLAN_SECRET.test(plan)) no('planSecret', 'plan')
    const clean = text(plan, PLAN_MAX)
    if (!clean || PLAN_SENTINEL.test(clean)) no('planBad', 'plan')
    if (!Object.hasOwn(plans, provider) && Object.keys(plans).length >= MAX_PLANS) no('planMany', 'plan')
    plans[provider] = clean; u.plans = plans; raw.usage = u
    return 'custom plan changed'
  },
  // Only from layout-write.mjs, which has put the file there: file '' takes the picture away.
  picture(raw, { key, file, style }) {
    if (style !== undefined && !STYLES.includes(style)) no('failed', 'style'); const [, kind, id] = /^(owner|shared|(?:icon|logo|mark)(?=-))(?:(?<!owner|shared)-(.+))?$/.exec(key) || no('failed', 'key'), drawn = was => file ? { file, style: style || (isObj(was) && STYLES.includes(was.style) ? was.style : 'plain') } : null
    if (kind === 'owner' || kind === 'shared') { const o = isObj(raw[kind]) ? raw[kind] : {}; put(o, kind === 'owner' ? 'photo' : 'icon', file); put(raw, kind, Object.keys(o).length ? o : null); return kind === 'owner' ? 'your picture changed' : 'picture of the shared bots changed' }
    if (kind === 'mark') { if (!['claude', 'codex', 'gemini'].includes(id) || raw.usage !== undefined && !isObj(raw.usage)) no('failed', 'key'); const u = { ...raw.usage }, m = isObj(u.marks) ? { ...u.marks } : {}; put(m, id, drawn(m[id])); put(u, 'marks', Object.keys(m).length ? m : null); put(raw, 'usage', Object.keys(u).length ? u : null); return 'picture of an AI changed' }
    const p = projectOf(raw, id, 'key'); put(p.row, kind, kind === 'icon' ? file : drawn(p.row.logo)); return 'picture of ' + p.title + ' changed'
  }
}
// Whether pinning changes nothing that is seen; for the tests.
export const pinned = raw => { const r = structuredClone(raw); if (Array.isArray(r.projects)) pin(r); return r }
export const seen = (raw, bots) => { const l = read(raw); return JSON.stringify([view(l), classifyBots(bots, l)]) }
