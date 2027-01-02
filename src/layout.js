// Who belongs where: projects, groups, roles, places, colours, pictures and titles, all read from one data file
// (layout-file.mjs reads it, paths.mjs says where it is). This is the only file that decides any of that; no name of a
// person, a company or a bot stands in the code. Without a file every bot stands around the owner.
// Classic script, no DOM: the panel loads it with <script>, the worker and the web server import it.
// Provides: window.BotLayout { EMPTY, read, view, classifyBots, arrange, table, cleanView, SIDES, signOf, NAMES, nice }, and for layout-edit.mjs, which
// changes the file for the settings: { MAX_PROJECTS, STYLES, text, madeId, rowsOf, entriesOf, faults }.
//
// The file (every field may be left out; what is not understood is passed over, never an error). A project or group without
// an id, or with one that is no plain word, gets one made from its name; bots may name it by either.
// { "v": 1,
//   "owner": { "names": ["Sam"], "photo": "me.jpg" },
//   "shared": { "name": "Shared", "icon": "all.png" },
//   "projects": [ { "id": "shop", "name": "Web shop", "short": "Shop", "side": "left|right|top|bottom", "match": ["SHOP-"],
//       "color": "#0a7ea4" | { "light": C, "dark": C }  (C: "#rrggbb" or { "line", "head", "tint" }),
//       "icon": "shop.png", "logo": { "file": "shop.svg", "style": "plain|tint|plate" },
//       "groups": [ { "id": "build", "name": "Build" } ] } ],
//   "bots": { "<the bot's id, or its name>": { "name", "project", "group", "role": "manager|ops|remote|member", "order",
//       "label", "icon": one of ICONS in panel.js, "was": ["an older name"], "seat": "a name in the seats file" } },
//   "seats": "seats.json",
//   "usage": { "marks": { "claude|codex|gemini": "a.svg" | { "file": "a.svg", "style": "plain|tint|plate" } },
//       "apiCredit": { "monthlyUsd": 50, "since": "2026-05-01T09:00:00+02:00" }, "askGemini": "limits|limits and plan|no", "askGrok": "no|plan",
//       "remainingFile": "auto" | true | false | "~/a folder/a name.json" (paths.mjs remainingFileAt),
//       "notes": { "my_trial": { "ends": "2026-12-31", "note": "trial" } },
//       "plans": { "grok": "SuperGrok Heavy" } },
//   "otherComputers": true | false,
//   "web": { "on": true, "devices": ["<the name Tailscale's MagicDNS gives a device>"] } }
// The seats file holds places found ahead of time: { "spheres": {}, "seats": {}, "turn": {}, "tall": {}, "tallTurn": {} }, each may be left out.
// Numbers are px on a map of 1600 x 640 with the owner at 0, 0, 0. The axes are not the screen's: the map is looked at turned by
// YAW -.3 and tilted by PITCH .27 (map-layout.js), and from that front x goes about to the right, y down, z away.
// A circle's key is "<side>:<group's id>", side -1 left, 1 right, -2 top, 2 bottom, -3 no project: "-1:docks". A manager's place is
// "hub", the shared manager's "top", the shared ops' "low".
// A project's ops, its bots on another computer and a second manager of it are in "<side>:coordination" ("-1:coordination"), a bot
// of it without a group in "<side>:ungrouped" ("-1:ungrouped").
//   spheres: { "-1:docks": [x, y, z, radius] }   seats: { "<a bot's seat>": ["-1:docks" or "hub" ..., x, y, z] }
//   turn: { "-1": 16 rows [tilt in radians, the camera's distance, x, y it looks at], one for every 22.5 degrees of a turn, from the front }
//   tall, tallTurn: the same for a panel that is taller than wide: tall { "-1:docks": [x, y, scale, radius] } as seen on 860 x 1360, tallTurn as turn.
// usage, otherComputers and web say what the worker may read, start, write and let in; there a value that is not understood means no.
;(root => {
'use strict'
const MAX_PROJECTS = 4, SHARED = 'shared', OWN = new Set([SHARED, 'coordination', 'ungrouped', 'all'])
// A place's number. Its sign is the half of the space it uses; top and bottom borrow the left and right one until they have
// a look of their own. REST: the page of bots without a project.
const SIDES = { left: -1, right: 1, top: -2, bottom: 2 }, REST = -3, NAMES = { '-1': 'left', 1: 'right', '-2': 'top', 2: 'bottom', '-3': 'rest' }
const signOf = s => Math.sign(s)
const ROLES = ['manager', 'ops', 'remote', 'member'], STYLES = ['plain', 'tint', 'plate']
// The names of ICONS in panel.js.
const GLYPHS = 'bot compass wrench shield map users globe briefcase flag code inbox lifebuoy flask radar rocket eye pull ticket translate calendar hash pen doc phone server'.split(' ')
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
// Any text of the file is only ever shown as text: no control or direction-changing characters, one line, not endless.
const text = (v, max = 60) => typeof v === 'string' ? v.replace(/[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const slug = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(v) && !(v in {}) ? v : ''
// An id for what has none that can be used: the letters of its text that can, and a number made from the whole of it, so the
// same text always gives the same id, in any order of the file and in any language.
const madeId = t => { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return (t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'x') + '-' + h.toString(36) }
const word = v => text(typeof v === 'number' ? String(v) : v, 200)
// The projects or groups of a list, each under an id of its own; by: every id and name a bot may call one by.
function named(rows, what, skipped, make) {
  const out = new Map(), by = new Map(), called = []
  rows.forEach((r, i) => {
    const said = isObj(r) ? word(r.id) || word(r.name) : '', id = slug(said) || said && madeId(said)
    if (!id) return skipped.push(what + ' ' + (i + 1) + ' has no id and no name')
    if (OWN.has(id)) return skipped.push(what + ' ' + (i + 1) + ' may not have the id ' + id)
    if (out.has(id)) return skipped.push('two ' + what + 's have the id ' + text(said, 40) + ': only the first is used')
    out.set(id, make(r, id, text(r.name) || text(said))); called.push([id, id], [said, id]); if (word(r.name)) called.push([word(r.name), id])
  })
  for (const n of [0, 1, 2]) for (const [k, id] of called) if ((n === 0) === (k === id) && !by.has(k)) by.set(k, id) // an id goes before a name
  return { out, by }
}
// A title for narrow places: whole words, and a sign that it goes on.
const brief = t => t.length <= 24 ? t : t.slice(0, 23).replace(/(\S)\s+\S*$/, '$1') + '…'
const list = (v, max) => Array.isArray(v) ? v.slice(0, max) : []
const low = s => String(s ?? '').toLowerCase()
const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : ''
function shades(v) {
  if (hex(v)) return { line: hex(v), head: hex(v), tint: hex(v) }
  const line = isObj(v) && hex(v.line); if (!line) return null
  return { line, head: hex(v.head) || line, tint: hex(v.tint) || line }
}
function color(v) { const one = shades(v); if (one) return { light: one, dark: one }; if (!isObj(v)) return null; const light = shades(v.light) || shades(v.dark), dark = shades(v.dark) || light; return light && { light, dark } }
// A file's name, as written: layout-file.mjs says whether it may be opened.
const file = v => typeof v === 'string' ? v.slice(0, 100) : ''

const drawn = v => { const p = isObj(v) ? v : { file: v }; return file(p.file) ? { file: file(p.file), style: STYLES.includes(p.style) ? p.style : 'plain' } : null } // a picture and how it is drawn

const EMPTY = Object.freeze({ projects: [], more: 0, shared: { title: 'Shared', icon: '', defaultTitle: true }, owner: { names: [], photo: '' }, bots: [], seats: '', usage: Object.freeze({ apiCredit: null, askGemini: 'limits', askGrok: 'no', remainingFile: 'auto', notes: Object.freeze({}), plans: Object.freeze({}) }), otherComputers: true, web: Object.freeze({ on: false, devices: '', usageDetails: false }), marks: Object.freeze({}), odd: [], skipped: [] })
// The part about reading. odd: the fields with a value nobody understands, told on the screen.
const isDay = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v) // 31 February is none
function readUsage(raw, skipped) {
  const has = (o, k) => isObj(o) && o[k] !== undefined, u = isObj(raw.usage) ? raw.usage : {}, odd = [], one = (o, k, name, ok, none, no) => !has(o, k) ? none : ok(o[k]) ? o[k] : (odd.push(name), no)
  if (has(raw, 'usage') && !isObj(raw.usage)) odd.push('usage')
  const bad = odd.length > 0
  const c = one(u, 'apiCredit', 'usage.apiCredit', c => isObj(c) && Number.isFinite(c.monthlyUsd) && c.monthlyUsd > 0 && typeof c.since === 'string' && Number.isFinite(Date.parse(c.since)), null, null)
  return { usage: { apiCredit: c && { monthlyUsd: c.monthlyUsd, since: Date.parse(c.since) }, askGemini: bad ? 'no' : one(u, 'askGemini', 'usage.askGemini', v => ['limits', 'limits and plan', 'no'].includes(v), 'limits', 'no'),
    askGrok: bad ? 'no' : one(u, 'askGrok', 'usage.askGrok', v => ['no', 'plan'].includes(v), 'no', 'no'),
    remainingFile: bad ? false : one(u, 'remainingFile', 'usage.remainingFile', v => typeof v === 'boolean' || v === 'auto' || typeof v === 'string' && v.length <= 1000 && /^[~/].*\.json$/.test(v), 'auto', false), notes: readNotes(u, skipped), plans: readPlans(u, skipped) },
  otherComputers: one(raw, 'otherComputers', 'otherComputers', v => typeof v === 'boolean', true, false), odd }
}
// User-specified fallback plan labels shown only when a provider's plan cannot be verified automatically.
// Always distinguished from verified plans in the UI and never written to remaining-usage.json.
const MAX_PLANS = 20, PLAN_MAX = 40
const PLAN_SENTINEL = /^(?:unknown|none|null|undefined|default|unspecified|n\/a|-+)$/i
const PLAN_SECRET = /(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)*|(?:~|\/(?:Users|home|private|var|tmp|opt|Applications|Volumes|Library))\/|(?:[A-Za-z]:\\|\\\\[\w.-]+\\)|\b(?:sk|org|key|tok|api|proj|sess|acct|usr|pat)[-_][A-Za-z0-9._-]{6,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[0-9a-f]{24,}\b)/i
function readPlans(u, skipped) {
  const p = u.plans, out = [], bad = (k, why) => skipped.push('usage.plans.' + (k.length > 40 ? text(k, 39) + '…' : text(k)) + ' ' + why)
  if (p !== undefined && !isObj(p)) skipped.push('usage.plans is not understood')
  for (const [k, v] of Object.entries(isObj(p) ? p : {}).slice(0, 40)) {
    const clean = typeof v === 'string' ? text(v, PLAN_MAX) : ''
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(k) || k in {}) bad(k, 'needs a provider id such as grok')
    else if (typeof v !== 'string' || !clean || PLAN_SENTINEL.test(clean) || Array.from(v.trim()).length > PLAN_MAX || /[\p{Cc}\p{Cf}]/u.test(v)) bad(k, 'needs a plain plan name of ' + PLAN_MAX + ' characters at most')
    else if (PLAN_SECRET.test(v)) bad(k, 'must not contain an email, path, id or key')
    else if (out.length === MAX_PLANS) bad(k, 'is one too many: ' + MAX_PLANS + ' at most')
    else out.push([k, clean])
  }
  return Object.fromEntries(out)
}
// Lines of one's own that are copied into remaining-usage.json, beside the ones Bot Control writes there itself (TAKEN).
const TAKEN = ['claude_api_credit', 'antigravity_gemini', 'antigravity_claude_gpt', 'codex', 'claude_subscription'], MAX_NOTES = 5
function readNotes(u, skipped) {
  const n = u.notes, out = [], bad = (k, why) => skipped.push('usage.notes.' + (k.length > 40 ? text(k, 39) + '…' : text(k)) + ' ' + why), none = v => v === undefined || v === null || v === ''
  if (n !== undefined && !isObj(n)) skipped.push('usage.notes is not understood')
  for (const [k, v] of Object.entries(isObj(n) ? n : {}).slice(0, 20)) {
    if (TAKEN.includes(k)) bad(k, 'is a name Bot Control uses itself')
    else if (!/^[a-z0-9_]{1,40}$/.test(k) || k in {}) bad(k, 'may have only a-z, 0-9 and _ in its name, 40 at most')
    else if (!isObj(v) || none(v.ends) && none(v.note)) bad(k, 'says nothing')
    else if (!none(v.ends) && !isDay(v.ends)) bad(k, 'needs a day such as 2026-12-31 as ends')
    else if (!none(v.note) && (typeof v.note !== 'string' || v.note.length > 80)) bad(k, 'needs a note of 80 letters at most')
    else if (out.length === MAX_NOTES) bad(k, 'is one too many: ' + MAX_NOTES + ' at most')
    else out.push([k, { ends: v.ends || '', note: text(v.note, 80) }])
  }
  return Object.fromEntries(out)
}
// The pictures a person chose for the AIs in the Usage card. The plugin brings none: their logos are not its to give.
const MARKS = ['claude', 'codex', 'gemini']
function readMarks(u, skipped) {
  const out = {}, m = isObj(u) ? u.marks : undefined
  if (m !== undefined && !isObj(m)) skipped.push('usage.marks is not understood')
  for (const [k, v] of Object.entries(isObj(m) ? m : {}).slice(0, 20)) {
    if (!MARKS.includes(k)) skipped.push('usage.marks knows claude, codex and gemini, not ' + text(k, 40))
    else if (!(out[k] = drawn(v))) { delete out[k]; skipped.push('usage.marks.' + k + ' names no picture') }
  }
  return out
}
// The browser view: off unless the file turns it on, and off when any part of it is odd. devices: as web.mjs parseDevices reads
// them; a name with a space or a comma in it stays one entry, and is none it knows. usageDetails: off by default (explicit opt-in).
function readWeb(raw) {
  const off = { on: false, devices: '', usageDetails: false }, w = raw.web
  if (w === undefined) return { web: off, odd: [] }
  if (!isObj(w)) return { web: off, odd: ['web'] }
  const odd = [], d = w.devices ?? []
  if (typeof w.on !== 'boolean') odd.push('web.on')
  if (w.devices === null || !Array.isArray(d) || d.length > 50 || !d.every(n => typeof n === 'string' && n.length <= 253)) odd.push('web.devices')
  if (w.usageDetails !== undefined && typeof w.usageDetails !== 'boolean') odd.push('web.usageDetails')
  return { web: odd.length || !w.on ? off : { on: true, devices: d.map(n => n.trim().replace(/[\s,]+/g, '?') || '?').join(','), usageDetails: w.usageDetails === true }, odd }
}
// Values that name nothing: a wrong side, colour, role, symbol or picture style, and a project or group that is not there. The bot or project then
// stands as if nothing were written, which looks like a fault of the map: so the first one is told, and how many more there are.
// Fields with a name nobody knows are passed over in silence, as a later version may have them.
function readNames(raw, all, groupOf) {
  const bad = [], said = v => v !== undefined && v !== null && v !== ''
  const tell = (at, v, why = 'is not known') => bad.push(at + ' ' + JSON.stringify(typeof v === 'string' ? text(v, 40) : text(JSON.stringify(v), 40)) + ' ' + why)
  const colours = (v, at) => { if (!isObj(v)) { if (said(v) && !hex(v)) tell(at, v); return } const n = bad.length; for (const k of ['light', 'dark', 'line', 'head', 'tint']) colours(v[k], at + '.' + k); if (n === bad.length && !color(v)) tell(at, v, 'has no colour') }
  const style = (at, v) => { if (said(v) && !STYLES.includes(v)) tell(at, v) }
  list(raw.projects, 200).forEach((p, i) => { if (!isObj(p)) return
    const at = 'projects.' + (text(p.name, 40) || text(p.id, 40) || i + 1)
    if (said(p.side) && !(typeof p.side === 'string' && Object.hasOwn(SIDES, p.side))) tell(at + '.side', p.side)
    colours(p.color, at + '.color')
    if (isObj(p.logo)) style(at + '.logo.style', p.logo.style) })
  const marks = isObj(raw.usage) && isObj(raw.usage.marks) ? raw.usage.marks : {}; for (const k of MARKS) if (isObj(marks[k])) style('usage.marks.' + k + '.style', marks[k].style)
  for (const [key, b] of Object.entries(isObj(raw.bots) ? raw.bots : {}).slice(0, 1000)) {
    if (!isObj(b)) continue
    const at = 'bots.' + text(key, 64), id = b.project === SHARED ? SHARED : all.by.get(word(b.project))
    if (said(b.role) && !ROLES.includes(b.role)) tell(at + '.role', b.role)
    if (said(b.icon) && !GLYPHS.includes(b.icon)) tell(at + '.icon', b.icon)
    if (said(b.project) && !id) tell(at + '.project', b.project, 'names no project')
    else if (said(b.group) && !OWN.has(b.group) && !groupOf.get(id)?.get(word(b.group))) tell(at + '.group', b.group, id && id !== SHARED ? 'names no group of its project' : 'needs a project that has it')
  }
  return bad
}
const brieflyTold = bad => bad.length ? [bad[0] + (bad.length > 1 ? ' (and ' + (bad.length - 1) + ' more like it)' : '')] : []
// The projects and groups as they are written: [{ row, id, title, groups: [{ row, id, title }], groupBy }], and by: every id and name one may be called by.
function rowsOf(raw) {
  const all = named(list(raw?.projects, 200), 'project', [], (row, id, title) => { const g = named(list(row.groups, 40), 'group', [], (row, id, title) => ({ row, id, title })); return { row, id, title, groups: [...g.out.values()], groupBy: g.by } })
  return { projects: [...all.out.values()], by: all.by }
}
// Every single thing in the file that is not understood.
const faults = raw => { const l = read(raw, bad => bad); return [...l.skipped, ...l.odd] }
// The file's content -> the one checked form everything else uses.
function read(raw, tell = brieflyTold) {
  if (!isObj(raw)) return EMPTY
  const skipped = [], groupOf = new Map()
  const all = named(list(raw.projects, 200), 'project', skipped, (p, id, title) => {
    const groups = named(list(p.groups, 40), 'group', skipped, (g, id, title) => ({ id, title })); groupOf.set(id, groups.by)
    return { id, title, short: text(p.short, 24) || brief(title), side: SIDES[Object.hasOwn(SIDES, p.side) ? p.side : ''] || 0, color: color(p.color),
      match: list(p.match, 20).filter(m => typeof m === 'string' && m.trim() && m.length <= 64).sort((a, b) => b.length - a.length), icon: file(p.icon), logo: drawn(p.logo), groups: [...groups.out.values()] }
  }), projects = [...all.out.values()].slice(0, MAX_PROJECTS), more = all.out.size - projects.length
  // A place of one's own: the written one when it is free, else the next free one.
  const free = new Set(Object.values(SIDES)), take = s => free.delete(s) && s
  for (const p of projects) p.side = p.side && take(p.side) || 0
  for (const p of projects) p.side ||= take([...free][0])
  const ids = new Map(projects.map(p => [p.id, p])), bots = []
  for (const [key, b] of Object.entries(isObj(raw.bots) ? raw.bots : {}).slice(0, 1000)) {
    if (!isObj(b)) continue
    // A project that is not shown, or not there: the bot stays, without a project.
    const called = all.by.get(word(b.project)), project = b.project === SHARED ? SHARED : ids.has(called) ? called : '', role = ROLES.includes(b.role) ? b.role : 'member'
    const group = project === SHARED ? SHARED : role !== 'member' && (project || !projects.length) ? 'coordination' : groupOf.get(project)?.get(word(b.group)) || 'ungrouped'
    bots.push({ key, name: text(b.name, 64) || text(key, 64), named: !!text(b.name, 64), project: project || SHARED, group, role: project || !projects.length ? role : 'member', away: role === 'remote', order: Number.isFinite(b.order) ? b.order : 99,
      label: text(b.label, 64), icon: slug(b.icon), was: list(b.was, 20).map(w => text(w, 64)).filter(Boolean), seat: text(b.seat, 80) || text(b.name, 64) || text(key, 64) })
  }
  const shared = isObj(raw.shared) ? raw.shared : {}, owner = isObj(raw.owner) ? raw.owner : {}
  const { web, odd } = readWeb(raw), rest = readUsage(raw, skipped), marks = readMarks(raw.usage, skipped); skipped.push(...tell(readNames(raw, all, groupOf)))
  return { projects, more, shared: { title: text(shared.name) || 'Shared', icon: file(shared.icon), ...(!text(shared.name) && {defaultTitle:true}) }, owner: { names: list(owner.names, 10).map(n => text(n, 40)).filter(Boolean), photo: file(owner.photo) }, bots, seats: file(raw.seats), skipped, ...rest, web, marks, odd: [...rest.odd, ...odd] }
}

// ---- One bot ----
const ACRONYM = { API: 'API', UI: 'UI', UX: 'UX', QA: 'QA', CI: 'CI', URL: 'URL', SEO: 'SEO', PDF: 'PDF', SMS: 'SMS', PR: 'PR', IOS: 'iOS', MACOS: 'macOS', MACBOOK: 'MacBook' }
const nice = s => s.split(/[-_]+/).filter(Boolean).map(w => ACRONYM[w.toUpperCase()] || w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ')
// The project a name's beginning tells (the longest one written), and what is left of the name. Only for a project that asks for it (match).
function matched(projects, name) {
  let best = null
  for (const p of projects) for (const m of p.match) if (low(name).startsWith(low(m)) && !(best?.n >= m.length)) best = { p, n: m.length, rest: name.slice(m.length) }
  return best
}
// The place among its own: a manager in the middle, who runs things on the right, one on another computer on the left.
const placeOf = (project, role) => role === 'manager' ? project === SHARED ? 'left' : 'center' : role === 'ops' ? 'right' : role === 'remote' ? 'left' : null
const asked = bots => (bots || []).map(b => ({ b, id: String(b?.id || b?.name || ''), name: String(b?.name || b?.id || '') })).filter(x => x.id)
// Which entry each bot uses, as a Map from its id: the one written under its id, else the one with its name, else with one of its older names.
function entriesOf(bots, layout = EMPTY) {
  const all = asked(bots)
  const byKey = new Map(layout.bots.map(e => [e.key, e])), got = new Map(), used = new Set()
  for (const x of all) { const e = byKey.get(x.id); if (e) { got.set(x.id, e); used.add(e) } }
  for (const names of [e => [e.name], e => e.was]) {
    const by = new Map(); for (const e of layout.bots) if (!used.has(e)) for (const n of names(e)) if (!by.has(low(n))) by.set(low(n), e)
    for (const x of all) { const e = !got.has(x.id) && by.get(low(x.name)); if (e) { got.set(x.id, e); used.add(e) } }
  }
  return got
}
// Every live bot ({ id, name, remote }) -> its project, group, role, place, order, names, picture and lasting name (seat).
// A bot's name as it is shown: a character that draws nothing or turns the direction of the text becomes "\ufffd", so that two names
// that differ look different. Joiners stay where they belong (emoji, Persian, Indic); beside these letters they do nothing.
// Only what is shown changes: commands and matching use the name as Orca has it.
const HIDDEN = /[\p{Bidi_Control}\p{Cc}\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180e\u200b\u2028\u2029\u2060-\u2064\u206a-\u206f\u3164\ufeff\uffa0]|(?<=[\p{sc=Latn}\p{sc=Hang}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Cyrl}\p{sc=Grek}\p{Nd} _-])[\u200c\u200d]/gu
const seen = name => typeof name === 'string' ? name.replace(HIDDEN, '\ufffd') : name
function classifyBots(bots, layout = EMPTY) {
  const got = entriesOf(bots, layout), meta = {}
  for (const { b, id, name } of asked(bots)) {
    const e = got.get(id), m = matched(layout.projects, name), project = e ? e.project : m?.p.id || SHARED, role = e?.role || 'member'
    const short = m?.p.id === project && nice(m.rest), byId = !!e && !e.named && e.key === id // written under the id alone: the entry says no name, so its label goes with any
    const was = (e ? [...byId ? [] : [e.name], ...e.was] : []).filter(n => low(n) !== low(name))
    meta[id] = { id, name, display: e?.label && (byId || [e.name, ...e.was].some(n => low(n) === low(name))) ? e.label : seen(short || name), project, group: e?.group || 'ungrouped', role, side: placeOf(project, role), icon: e?.icon || 'bot',
      remote: !!b.remote || role === 'remote', order: e ? e.order : 99, seat: e?.seat || name, ...(was.length ? { aliases: [...new Set(was)] } : {}),
      ...(b.agent && !b.remote && !/^claude/i.test(b.agent) ? { noPrompts: true } : {}) } // what a person says to it stands in no file that is read (prompts.mjs)
  }
  return meta
}

// ---- What the panel gets ----
// The AIs' pictures that are there: { marks: { claude: { style } } }, or nothing.
const chosen = rows => rows.length ? { marks: Object.fromEntries(rows.map(([k, m]) => [k, { style: STYLES.includes(m.style) ? m.style : 'plain' }])) } : {}
// rev: the file's version; art: which pictures there are, { name: ratio }; seats: the seats file's content.
function view(layout, { rev = '', art = {}, seats = null } = {}) {
  const has = k => k in art
  return { rev, shared: { title: layout.shared.title, icon: has('shared'), ...(layout.shared.defaultTitle && {defaultTitle:true}) }, owner: { names: layout.owner.names, photo: has('owner') }, more: layout.more,
    projects: layout.projects.map(p => ({ id: p.id, title: p.title, short: p.short, side: p.side, color: p.color, icon: has('icon-' + p.id), logo: has('logo-' + p.id) ? { style: p.logo.style, ratio: art['logo-' + p.id] } : null, groups: p.groups })), ...chosen(MARKS.filter(k => has('mark-' + k) && layout.marks[k]).map(k => [k, layout.marks[k]])), ...(seats ? { seats } : {}) }
}
const num = (v, d = 0) => Number.isFinite(v) ? v : d
// Seats found ahead of time, when they are numbers of the right shape and of a size a map can have; else none.
const near = x => Number.isFinite(x) && Math.abs(x) <= 1e5
function cleanSeats(s) {
  if (!isObj(s)) return null
  const rows = (o, n, lead = false, over = []) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).slice(0, 1000).filter(([, v]) => Array.isArray(v) && v.length === n + lead && v.every((x, i) => lead && !i ? typeof x === 'string' : near(x) && (!over.includes(i) || x > 0))).map(([k, v]) => [k.slice(0, 80), v]))
  const turns = o => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([k, v]) => k in NAMES && Array.isArray(v) && v.length === 16 && v.every(r => Array.isArray(r) && r.length === 4 && r.every(near) && r[1] > 0)))
  return { spheres: rows(s.spheres, 4, false, [3]), seats: rows(s.seats, 3, true), turn: turns(s.turn), tall: rows(s.tall, 4, false, [2, 3]), tallTurn: turns(s.tallTurn) }
}
// A view that came over a wire or out of the saved map, made whole again.
function cleanView(v) {
  if (!isObj(v)) return view(EMPTY)
  const l = read({ projects: list(v.projects, MAX_PROJECTS).map(p => isObj(p) ? { ...p, name: p.title, side: NAMES[p.side], logo: null, icon: '', groups: list(p.groups, 40).map(g => isObj(g) ? { id: g.id, name: g.title } : g) } : p), shared: { name: v.shared?.defaultTitle === true ? '' : v.shared?.title }, owner: { names: v.owner?.names } })
  const out = view(l, { rev: text(v.rev, 80), seats: cleanSeats(v.seats) }); out.more = num(v.more); out.owner.photo = !!v.owner?.photo; out.shared.icon = !!v.shared?.icon
  for (const p of out.projects) { const q = v.projects.find(q => isObj(q) && q.id === p.id); p.icon = !!q?.icon; p.logo = isObj(q?.logo) ? { style: STYLES.includes(q.logo.style) ? q.logo.style : 'plain', ratio: num(q.logo.ratio) } : null }
  return Object.assign(out, chosen(MARKS.filter(k => isObj(v.marks?.[k])).map(k => [k, v.marks[k]])))
}
// The projects and their groups in the order they are shown, with the two every project has. tier: how state.js counts them.
function table(v) {
  // Older views carry only a title. Treat that as user data, even if it spells “Shared”.
  const shared = v.shared.defaultTitle ? globalThis.BotState?.i18n?.t('ui.shared') || v.shared.title : v.shared.title
  const out = [{ id: SHARED, title: shared, short: shared, groups: [{ id: SHARED, title: shared, tier: 'shared' }, { id: 'ungrouped', title: (globalThis.BotState?.i18n?.t('ui.ungrouped') || 'Ungrouped'), tier: 'shared' }] }]
  // A project without groups is one circle under its own name.
  for (const p of v.projects) out.push({ id: p.id, title: p.title, short: p.short, groups: [{ id: 'coordination', title: (globalThis.BotState?.i18n?.t('ui.coordination') || 'Coordination'), tier: 'management' }, ...p.groups.map(g => ({ ...g, tier: 'ring' })), { id: 'ungrouped', title: p.groups.length ? (globalThis.BotState?.i18n?.t('ui.ungrouped') || 'Ungrouped') : p.title, tier: 'ring' }] })
  return out
}

// ---- Who stands where on the map ----
// The one place that chooses the arrangement. v: a view(); bots: [{ id, meta }] in their order; style: which arrangement
// (a name in ARRANGE; an unknown one is the first); shown: what is looked at, 'all' or a project's id. 'space' gives every page
// at once and so does not look at it. 'scatter' and 'orbit' are the open map (map-open.js): with all, a first page 'all' (side
// EVERY) from two projects on, and everyone of the shown page gets a place of its own there; shown '' asks for the pages only. A
// layout with seats keeps them on its projects' pages.
// Gives { pages: [{ id: a project's id or 'shared', side }], bots: Map id -> { side, grp, title, hub, top, low } }:
//   pages   what can be shown, in the order of the tabs (no project: no tabs).
//   side    the page a bot stands on (0: on every one); grp, title: its circle ('' : no circle is drawn, no title);
//   hub     beside the owner; top, low: above and below the owner.
// and for an open page open: true, and with each bot proj, dock ('top', 'low', ''), free (no circle), every (on all pages).
// No projects: one page with everyone. Bots without a project beside projects: up to LOOSE of them stand near the owner on
// every page, more have a page of their own, so none is ever left out.
const LOOSE = 2, ALL = 'all', EVERY = 9
const ARRANGE = { space, scatter: open, orbit: open }
const arrange = (v, bots, { style = 'space', shown = ALL, all = false } = {}) => (Object.hasOwn(ARRANGE, style) ? ARRANGE[style] : space)(v, bots, shown, all)
function space(v, bots) {
  const projects = new Map(v.projects.map(p => [p.id, p])), defs = new Map(table(v).map(p => [p.id, new Map(p.groups.map(g => [g.id, g.title]))])), taken = new Set(), out = new Map()
  const only = (k, yes) => !!yes && !taken.has(k) && !!taken.add(k)
  for (const { id, meta: m } of bots) {
    const p = projects.get(m?.project), side = p ? p.side : 0, shared = !p && m?.group === SHARED, grp = m?.group || 'ungrouped'
    out.set(id, { side, grp, title: defs.get(p ? p.id : SHARED).get(grp) || (grp === 'coordination' ? (globalThis.BotState?.i18n?.t('ui.coordination') || 'Coordination') : (globalThis.BotState?.i18n?.t('ui.ungrouped') || 'Ungrouped')), hub: only('hub' + side, p && m.role === 'manager'), top: only('top', shared && m.side === 'left'), low: only('low', shared && m.side === 'right') })
  }
  const rest = [...out.values()].filter(b => !b.side && !b.top && !b.low), pages = v.projects.map(p => ({ id: p.id, side: p.side }))
  if (!projects.size) { for (const b of rest) Object.assign(b, { side: REST, grp: 'all', title: '' }); let hub = false; for (const { id, meta: m } of bots) { const b = out.get(id); if (b.side && !hub && m?.role === 'manager') hub = b.hub = true } }
  else if (rest.length > LOOSE) for (const b of rest) b.side = REST
  if (!projects.size || rest.length > LOOSE) pages.push({ id: SHARED, side: REST })
  return { pages, bots: out }
}
function open(v, bots, shown, all) {
  const out = space(v, bots), many = all && v.projects.length > 1
  const pages = many ? [{ id: ALL, side: EVERY }, ...out.pages.filter(p => p.id !== SHARED)] : out.pages.length < 2 && !v.seats ? out.pages.map(p => ({ ...p, side: EVERY })) : out.pages // one page: everyone is on it
  if (!shown || v.seats && shown !== ALL) return { pages, bots: out.bots, open: false }
  const known = new Map(v.projects.map(p => [p.id, p.groups.length > 0]))
  return { pages, open: true, bots: new Map(bots.map(({ id, meta: m }) => {
    const b = out.bots.get(id), proj = known.has(m?.project) ? m.project : '', dock = b.top ? 'top' : b.low ? 'low' : '', free = !dock && !known.get(proj), every = !proj && !many && !b.side
    return [id, { ...b, proj, dock, free, every, hub: false, side: b.side || (dock || every ? 0 : REST), title: free ? '' : b.title }]
  })) }
}
root.BotLayout = { ALL, EVERY, EMPTY, SHARED, SIDES, NAMES, REST, GLYPHS, signOf, read, view, cleanView, cleanSeats, table, classifyBots, arrange, MAX_PROJECTS, MAX_PLANS, PLAN_MAX, PLAN_SECRET, PLAN_SENTINEL, STYLES, text, madeId, nice, rowsOf, entriesOf, faults }
})(globalThis)
