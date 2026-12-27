// Places on the bot map for anyone's bots: no groups (scattered, or on orbits around the owner), up to four projects around
// the owner, circles for groups inside a project, bots of no project. Numbers in, numbers out: no DOM, nothing saved here.
// Reads from: window.BotOpenSeats (map-open-seats.js: the tables for a map without groups), window.BotMapLayout segHits.
// Provides: window.BotMapOpen { quick (needs no working out), SHAPES, shapeFor, sigOf, solve, run, extend, knows, place, rings }.
//
// A map is solved once for a SHAPE (a size in px, close to the window's) and saved as a plan: bot id -> its place. After that
// extend() keeps it: who is there never moves, who left keeps the place until a new bot takes it, a new bot gets a free
// place, else its circle grows into free space beside it, and a new group gets a small circle; else the whole map steps back a little. A larger window stretches the
// places and lets the cards grow by the smaller of the two factors, so nothing that was apart can touch. Only another set of
// projects, many bots of one project in other groups at once (regroup), or no room at all, asks for another solve(). The plan before that, or before the map stepped back, is kept in the new one
// (before), and is taken again once it knows everyone who is there (knows).
//
// input: { view: 'all' | a project's id, style: 'scatter' | 'orbit', projects: [{ id, title, dir: 'left|right|up|down', groups: [{ id, title }] }],
//          bots: [{ id, proj: '' | a project's id, grp: '' | a group's id, dock: '' | 'top' | 'low', every: shown with every project, lead: a manager }] }   the owner is not in it
// plan:  { v, sig, w, h, size, me: [x, y], seats: { id: [x, y, near, size, proj, grp] }, circles: { 'proj/grp': [x, y, r, near, and once it grew: where its middle was, x, y] }, areas: { proj: { p: half planes, t: [x, y], w } }, far, solved: far as it was solved, before }
//        x, y: px from the middle; near: 1 at the owner's distance, more is nearer; size: a line of SIZES; far: how much the map outgrew its shape.
;(root => {
'use strict'
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, r1 = v => Math.round(v * 10) / 10
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

const VERSION = 3
const SHAPES = { wide: [1560, 640], mid: [1060, 560], tall: [720, 1040] }
// How large a card is: [form (map-fit.js: 0 whole, 1 one line, 2 picture only), scale, width, height] in px at scale 1. A name is 14 px at scale 1,
// so .8 keeps it at 11. The first that fits everyone is taken; every seat of a size is alike, so any bot can take it, whatever its name.
const SIZES = [[0, 1, 210, 62], [0, .9, 210, 62], [0, .81, 210, 62], [1, 1, 184, 34], [1, .9, 184, 34], [1, .81, 184, 34], [1, .81, 156, 34], [1, .81, 130, 34], [1, .7, 130, 34], [2, .8, 38, 38]]
const LINE = 5, SMALL = 7, ICON = 9, // LINE: from here on there is little room; SMALL: the last with a name of 11 px
  half = (size, v = 1) => { const [, k, w, h] = SIZES[size]; return [w * k * v / 2, h * k * v / 2] }
// Half a card's width with the whole of that bot's name on it; the longest names are cut.
const nameHalf = (b, size, v = 1) => { const [form, k, w] = SIZES[size]; return (form === 1 ? Math.max(w, Math.min(b.w || 0, 240)) : w) * k * v / 2 }
const GAP = 12, APART = 22, EDGE = 10 // px between two cards at least; from a project to the line between it and the next; to the map's rim
const ME = [72, 78], DOCK = [half(4)[0], 118], SIDEWAYS = [ME[0] + 12 + half(4)[0] * 2, ME[1]], TITLE = 11 // half sizes: the owner's card; the owner with the shared bots above and below, or on both sides; half a project name's height
const tools = (X, Y, far = 1) => ({ x: X - 122 * far, y: 19 * far - Y, w: 118 * far, h: 18 * far }) // "Worker cards, Fit, +, −" at the top right: as large as ever when the map is seen from farther
const VARY = [1.1, 1, 1.05, 1, 1.12, 1.02, 1.08, 1] // nearer and farther ones, so the map keeps its depth
const wide = c => c.charCodeAt(0) > 0x10ff, textW = s => { let n = 0; for (const c of String(s)) n += wide(c) ? 14 : 8.4; return n }, titleHalf = s => Math.min(150, textW(s) / 2 + 16)
// How wide a one-line card has to be for its name (px at scale 1), told from the letters alone, so a plan never waits for a font.
const LONGEST = 240, cardW = s => { let n = 50; for (const c of String(s)) n += wide(c) ? 14 : /[iljtfrI.,:;'!|() -]/.test(c) ? 5.6 : /[mwMW@%]/.test(c) ? 13 : /[A-Z0-9&]/.test(c) ? 10 : 8.4; return Math.min(LONGEST, Math.ceil(n)) }

const gap = (a, b) => { // between two boxes { x, y, w, h (halves) } or circles { x, y, r }; below 0 they overlap
  if (a.r && b.r) return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r
  if (a.r || b.r) { const [c, q] = a.r ? [a, b] : [b, a]; return Math.hypot(Math.max(0, Math.abs(c.x - q.x) - q.w), Math.max(0, Math.abs(c.y - q.y) - q.h)) - c.r }
  const u = Math.abs(a.x - b.x) - a.w - b.w, v = Math.abs(a.y - b.y) - a.h - b.h; return u <= 0 && v <= 0 ? Math.max(u, v) : Math.hypot(Math.max(0, u), Math.max(0, v))
}
const reachOf = (s, w) => s.r ? s.r : Math.abs(w[0]) * s.w + Math.abs(w[1]) * s.h // how far it reaches toward a wall [nx, ny, d]: n.x <= d
const toWall = (s, w) => w[2] - w[0] * s.x - w[1] * s.y - reachOf(s, w)
const SOFT = 16, pot = (g, min) => g >= min ? 1 / (g + SOFT) ** 3 : 1 / (min + SOFT) ** 3 + (min - g) * .003

// ---- Spreading ----
// Moves items apart inside walls until they stand evenly, with a cooling random walk (the same seed gives the same places).
// It gives way every few steps, so whoever runs it can stop for a frame. True when all keep their distance.
function* spread(items, walls, solid, seed, steps) {
  const R = rng(seed), { p, c: [cx, cy], r: rad } = walls, scale = walls.s3, free = items.filter(s => !s.fix)
  for (const s of free) if (s.x == null) { s.x = cx + (R() - .5) * rad; s.y = cy + (R() - .5) * rad * .6 }
  const minOf = (a, b) => a.min ?? b.min ?? walls.min ?? GAP
  // Cards one right below the other read as a list: neighbours stand to the left or right of each other (walls.loose).
  const row = walls.loose ? (s, o) => s.up || o.up ? 0 : Math.max(0, 1 - Math.abs(s.x - o.x) / (s.w + o.w) / .42) * Math.max(0, 1.35 - Math.abs(s.y - o.y) / (s.h + o.h + GAP) / 1.6) * walls.loose / scale : () => 0
  const cost = s => { let e = 0; for (const o of items) if (o !== s) e += pot(gap(s, o), minOf(s, o)) + row(s, o); for (const o of solid) e += pot(gap(s, o), minOf(s, o)); for (const w of p) { const g = toWall(s, w); e += pot(g < 0 ? g : GAP + g * 1.8, GAP) } e *= scale; if (s.up) e += Math.abs(s.x - cx) / rad * 1.5 + (s.y - walls.top) / rad * 60; return e }
  for (let t = 0; t < steps && free.length; t++) {
    if (!(t & 63)) yield
    const s = free[R() * free.length | 0], x = s.x, y = s.y, was = cost(s), m = mix(.8, .015, t / steps)
    if (R() < .04 && t < steps * .6) { s.x = cx + (R() * 2 - 1) * rad; s.y = cy + (R() * 2 - 1) * rad } else { s.x += (R() - .5) * rad * m; s.y += (R() - .5) * rad * m * .7 }
    const d = cost(s) - was, T = .5 * (1 - t / steps) ** 2 + 1e-4; if (d > 0 && R() > Math.exp(-d / T)) { s.x = x; s.y = y }
  }
  for (const s of items) { for (const o of items) if (o !== s && gap(s, o) < minOf(s, o) - 1.5) return false; for (const o of solid) if (gap(s, o) < minOf(s, o) - 1.5) return false; for (const w of p) if (toWall(s, w) < -1.5) return false }
  return true
}
const ring = (x, y, r) => Array.from({ length: 24 }, (_, i) => { const u = Math.cos(i * TAU / 24), v = Math.sin(i * TAU / 24); return [u, v, u * x + v * y + r] })

// ---- A circle and the cards in it ----
// The smallest circle in which n cards of a size stand loosely under its name; places from its middle.
function* bunch(bots, size, title) {
  const n = bots.length
  const seats = Array.from({ length: n }, (_, i) => { const v = n > 1 ? VARY[(i * 3 + n) % 8] * .97 : 1.03, [, h] = half(size, Math.max(1, v)); return { v: Math.max(1, v), w: nameHalf(bots[i], size, Math.max(1, v)), h } }), area = seats.reduce((t, s) => t + (s.w * 2 + GAP) * (s.h * 2 + GAP), 0), tw = titleHalf(title) * .86
  for (let r = Math.max(Math.hypot(Math.max(...seats.map(s => s.w)), seats[0].h + 14) + 6, Math.sqrt(area / Math.PI) * 1.06); ; r *= 1.04) {
    const all = seats.map((s, i) => ({ ...s, x: ((i % 2) - .5) * 10, y: (i - (n - 1) / 2) * 26 + 8 })), name = { x: 0, y: 15 - r, w: Math.min(tw, r * .62), h: 9, min: 5 }
    if (yield* spread(all, { p: ring(0, 0, r - 3), c: [0, 0], r: r * .8, s3: (r / Math.sqrt(n) * .8) ** 3, min: n > 5 ? 8 : 10 }, [name], hash(n + '|' + size), 1200 + n * 260)) return { r, seats: all }
    if (r > 900) return null
  }
}

// ---- Sharing the map out ----
// One convex piece per site around the owner, as large as its need. Between two neighbours runs an edge from the corner of
// the owner's box to the rim, turned until both have the room they need. Where a side has nobody its neighbours go on as far
// as the middle, around the owner's box. cut: corners kept free [sx, sy, x, y].
// wheel: a tall map with all four. Left and right would be strips with one card under the other, a list; so each has a
// corner, turned like a windmill: left at the top left, up at the top right, right at the bottom right, down at the bottom left.
const DIR = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
const WHEEL = ['left', 'up', 'right', 'down']
function* pieces(sites, X, Y, me, cut, wheel) {
  const by = Object.fromEntries(sites.map(s => [s.dir, s])), Q = []; for (let i = 0; i < 80; i++) for (let j = 0; j < 50; j++) Q.push([((i + .5) / 40 - 1) * X, ((j + .5) / 25 - 1) * Y])
  const all = sites.reduce((t, s) => t + s.need, 0), K = []
  if (wheel) for (let i = 0; i < 4; i++) { const u = Math.round(Math.sin(i * TAU / 4)), v = -Math.round(Math.cos(i * TAU / 4)); K.push({ h: WHEEL[i], v: WHEEL[(i + 1) % 4], x: me.x + u * me.w, y: me.y + v * me.h, a: 0, at: i * TAU / 4, low: -.7, high: .7 }) }
  else for (const [v, sy] of [['up', -1], ['down', 1]]) for (const [h, sx] of [['left', -1], ['right', 1]]) if (by[v] && by[h]) K.push({ v, h, sx, sy, x: me.x + sx * me.w, y: me.y + sy * me.h, a: .7, low: .12, high: 1.45 })
  // The straight side toward the owner: at the owner's box, or through its middle when one of the sides next to it is free.
  const base = Object.fromEntries(sites.map(({ dir: d }) => { const [u, v] = DIR[d].map(k => -k), open = u ? !by.up || !by.down : !by.left && !by.right; return [d, [u, v, u * me.x + v * me.y - (open ? APART / 2 : Math.abs(u) * me.w + Math.abs(v) * me.h + 14)]] }))
  const edges = d => K.filter(c => c.h === d || c.v === d).map(c => { const k = c.h === d ? -1 : 1, [nx, ny] = wheel ? [-k * Math.cos(c.at + c.a), -k * Math.sin(c.at + c.a)] : [k * c.sx * Math.cos(c.a), -k * c.sy * Math.sin(c.a)]; return [nx, ny, nx * c.x + ny * c.y - APART / 2] })
  const kept = d => cut.filter(([sx, sy]) => wheel ? WHEEL[sy < 0 ? sx < 0 ? 0 : 1 : sx > 0 ? 2 : 3] === d : DIR[d][0] ? DIR[d][0] === sx : DIR[d][1] === sy).map(([sx, sy, x, y]) => DIR[d][0] ? [0, sy, y] : [sx, 0, x])
  const wallsOf = d => [...wheel ? [] : [base[d]], ...edges(d), ...kept(d)], inBox = q => Math.abs(q[0] - me.x) < me.w && Math.abs(q[1] - me.y) < me.h, free = Q.filter(q => !inBox(q)), inside = w => free.filter(q => w.every(p => p[0] * q[0] + p[1] * q[1] <= p[2]))
  for (let r = 0; r < 60 && K.length; r++) {
    if (!(r & 3)) yield
    const A = {}; for (const s of sites) A[s.dir] = inside(wallsOf(s.dir)).length
    for (const c of K) c.a = clamp(c.a - (wheel ? -1 : 1) * clamp((A[c.v] / by[c.v].need - A[c.h] / by[c.h].need) * all / Q.length, -1, 1) * .09, c.low, c.high)
  }
  for (const s of sites) {
    const w = wallsOf(s.dir), mine = inside(w); if (mine.length < 20) return false
    const xs = mine.map(q => q[0]), ys = mine.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    s.p = [[1, 0, X - EDGE], [-1, 0, X - EDGE], [0, 1, Y - EDGE], [0, -1, Y - EDGE], ...w]
    s.c = [xs.reduce((a, b) => a + b, 0) / mine.length, ys.reduce((a, b) => a + b, 0) / mine.length]; s.r = Math.max(x1 - x0, y1 - y0) / 2; s.top = y0; s.area = mine.length / Q.length * 4 * X * Y; s.hole = Math.max(...mine.map(q => Math.min(...s.p.map(p => p[2] - p[0] * q[0] - p[1] * q[1])))) // the largest circle in it
  }
  return true
}

// ---- Solving ----
// The largest shape the map can show at its own size (or nearly), else the one that has to shrink least.
// up: the shape that shows now. It stays until another one is clearly better, so a window dragged about its limit does not flip it.
const shapeFor = (W, H, up = '') => { const l = Object.entries(SHAPES).map(([k, [w, h]]) => [k, Math.min(W / w, H / h) * (!up ? 1 : k === up ? 1.06 : .975), w * h]), full = l.filter(o => o[1] >= .96).sort((a, b) => b[2] - a[2]); return (full[0] || l.sort((a, b) => b[1] - a[1])[0])[0] }
const ofView = ({ view }, p) => view === 'all' || view === p.id // a page of one project does not ask who else there is
const shownIn = ({ view, bots }) => view === 'all' || view === 'shared' ? bots : bots.filter(b => b.proj === view || b.dock || b.every)
const grouped = input => shownIn(input).some(b => b.proj && b.grp)
// A map of its own kind: with no project, or one without groups, the tables say where everyone stands.
const tabled = input => input.projects.length < 2 && !grouped(input)
// What a plan was made for. The same: extend() goes on with it.
const sigOf = (input, shape) => [VERSION, shape, input.view, tabled(input) ? 'table:' + (input.style === 'orbit' ? 'orbit' : 'scatter') : input.projects.filter(p => ofView(input, p)).map(p => p.id + '=' + p.dir).join()].join('|')

function* solve(input, shape) {
  const [w, h] = SHAPES[shape], plan = { v: VERSION, sig: sigOf(input, shape), shape, w, h, size: 0, me: [0, 0], seats: {}, circles: {}, areas: {}, far: 1 }
  if (tabled(input)) return extend(plan, input)
  // The shared bots stand above and below the owner; on a low map with projects there, on both sides when that gives more room.
  const both = w > h && input.view === 'all' && input.projects.length > 1 && input.projects.some(p => DIR[p.dir][1]) && input.bots.some(b => b.dock) ? [true, false] : [false], tries = []
  for (let size = 0; size <= SMALL; size++) for (const flat of both) tries.push({ size, flat, far: 1 })
  for (const [size, far] of [[SMALL, 1.08], [SMALL, 1.15], [SMALL + 1, 1], [SMALL + 1, 1.12], [SMALL + 1, 1.25], [SMALL + 1, 1.4], [SMALL + 1, 1.6], [SMALL + 1, 2], [SMALL + 1, 2.6], [SMALL + 1, 3.5], [SMALL + 1, 4.7], [SMALL + 1, 6.4], [SMALL + 1, 9], [SMALL + 1, 13]]) for (const flat of both) tries.push({ size, flat, far }) // no room at any size: a larger map, seen from farther
  // The largest cards that fit; when they stand one below the other like a list, smaller ones (names of 11 px still) that do not.
  let best = null
  for (const t of tries) {
    if (best && t.size > LINE) break
    const done = yield* attempt({ ...plan, ...t }, input, t.size); if (!done) continue
    const l = listed(done); if (l <= .2) return done; if (!best || l < best.l - .1) best = { l, done }
  }
  return best?.done || null
}
// Which part of the cards outside circles stands right above another one.
function listed(plan) {
  const all = Object.values(plan.seats).filter(s => s[4] && !plan.circles[s[4] + '/' + (s[5] || '-')]).map(boxOf); if (all.length < 6) return 0
  return all.filter(a => all.some(b => b.y > a.y && b.y - a.y < (a.h + b.h) * 1.7 + GAP && Math.abs(a.x - b.x) < (a.w + b.w) * .2)).length / all.length
}
function* attempt(base, input, size) {
  const plan = { ...base, size, seats: {}, circles: {}, areas: {} }, X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, bots = shownIn(input), docked = bots.filter(b => b.dock), loose = bots.filter(b => !b.dock && !b.proj), seed = hash(plan.sig.replace(/^\d+/, 2))
  const one = input.view !== 'all' ? input.view : input.projects.length === 1 ? input.projects[0].id : ''
  const me = { x: 0, y: 0, w: ME[0], h: ME[1] }; if (docked.length) [me.w, me.h] = plan.flat ? SIDEWAYS : DOCK
  if (one) { const [u, v] = DIR[input.projects.find(p => p.id === one).dir]; me.x = -u * (X - me.w - 24) || 0; me.y = -v * (Y - me.h - 18) || 0; if (loose.length) { me.x *= .45; me.y *= .45 } } // one project alone: the owner stands at the other end
  else if (plan.w > plan.h && input.projects.length === 3) me.y = Y * .16 * (input.projects.some(p => p.dir === 'down') ? -1 : 1) * +input.projects.some(p => DIR[p.dir][1]) || 0 // three: a little toward the side with nobody
  plan.me = [me.x, me.y]
  const turned = !one && plan.h > plan.w && input.projects.every(p => DIR[p.dir][0]) // a tall map: left and right would be two narrow strips, so they stand above and below
  for (const b of docked) plan.seats[b.id] = dock(plan, b.dock)
  const sites = []
  for (const p of input.projects) {
    if (one && p.id !== one) continue
    const m = bots.filter(b => b.proj === p.id && !b.dock), groups = new Map(); if (!m.length) continue
    for (const b of m) { const g = m.some(b => b.grp) ? b.grp || '-' : ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(b) }
    const s = { id: p.id, dir: turned ? p.dir === 'left' ? 'up' : 'down' : p.dir, title: p.title, m, w: titleHalf(p.title) }
    if (groups.has('')) { s.cards = groups.get('').map((b, i) => { const v = VARY[(i * 5 + 1) % 8], [, h] = half(size, v); return { b, v, w: nameHalf(b, size, v), h } }); s.need = s.cards.reduce((t, c) => t + (c.w * 2 + GAP * 2) * (c.h * 2 + GAP * 2), 0) }
    else { s.circles = []; for (const [g, l] of groups) { const q = yield* bunch(l, size, p.groups.find(o => o.id === g)?.title || ''); if (!q) return null; s.circles.push({ g, l, q, r0: q.r, r: q.r }) } s.need = s.circles.reduce((t, c) => t + (c.r * 2 + GAP) ** 2, 0) }
    s.need += s.w * 4 * TITLE * 2; sites.push(s)
  }
  // Bots of no project: on the sides that have none, else in the corners, one below the other.
  const cut = [], bar = tools(X, Y, plan.far), free = Object.keys(DIR).filter(d => !sites.some(s => s.dir === d)), at = free.some(d => DIR[d][0]) && one ? free.filter(d => DIR[d][0]) : free.some(d => DIR[d][1]) ? free.filter(d => DIR[d][1]) : free
  if (loose.length && at.length) at.forEach((d, i) => { const m = loose.filter((_, j) => j % at.length === i); if (m.length) { const s = { id: '', dir: d, m, w: 0, cards: m.map(b => { const [w, h] = half(size); return { b, v: 1, w, h } }) }; s.need = s.cards.reduce((t, c) => t + (c.w * 2 + GAP * 2) * (c.h * 2 + GAP * 2), 0); sites.push(s) } })
  else loose.forEach((b, i) => {
    const [sx, sy] = [[-1, 1], [1, 1], [-1, -1], [1, -1]][i % 4], [w, h] = half(size), y = Y - EDGE - h - (i >> 2) * (h * 2 + GAP) - (sx > 0 && sy < 0 ? 38 : 0), x = X - EDGE - w
    plan.seats[b.id] = [sx * x, sy * y, 1, size, '', '', 1]; let c = cut.find(c => c[0] === sx && c[1] === sy); if (!c) cut.push(c = [sx, sy, 0, 0]); c[2] = x - w - GAP; c[3] = y - h - GAP
  })
  if (!sites.length) { for (const b of bots) widen(plan, b); return plan }
  if (sites.reduce((t, s) => t + s.need, 0) > (4 * X * Y - 4 * me.w * me.h) * .86) return null // cannot fit: not even tried
  if (!(yield* pieces(sites, X, Y, me, cut, plan.h > plan.w && sites.filter(s => s.id).length === 4))) return null
  const solid = [bar, { x: me.x, y: me.y, w: me.w, h: me.h }, ...cut.length ? loose.map(b => ({ ...boxOf(plan.seats[b.id]), w: nameHalf(b, size) })) : []]
  for (const s of sites) {
    if (s.cards ? s.need > s.area * .92 : s.circles.some(c => c.r > s.hole + 4) || s.circles.reduce((t, c) => t + Math.PI * (c.r + 3) ** 2, 0) > s.area * .7) return null
    const n = s.cards ? s.cards.length : s.circles.length, walls = { p: s.p, c: s.c, r: s.r, top: s.top, loose: s.cards && 4, s3: (Math.sqrt(s.area / Math.max(1, n + .5)) / 2) ** 3 }, name = s.id ? { w: s.w, h: TITLE, up: true, x: s.c[0], y: s.top + 24, min: 8 } : null, extra = name ? [name] : []
    let body
    if (s.cards) { for (let q = 0; q < 2 && !body; q++) { for (const c of s.cards) c.x = null; if (yield* spread([...s.cards, ...extra], walls, solid, seed + hash(s.id + s.dir) + q, 3000 + n * 700)) body = s.cards } if (!body) return null }
    else { // the circles as large as they fit, up to a third more than their cards need
      let best = null
      for (const f of [1, 1.3, 1.15, 1.07]) {
        if (best && best.f > f) break
        const least = f > 1 ? 2 : size < LINE ? 5 : 11, near = n > 1 && s.circles.some(o => o.g === 'coordination'); let found = null // first with the coordination circle right beside the owner; of a few that fit, the one with the shortest and freest lines
        for (let q = 0; q < least && (!found || q < 3); q++) {
          const c = s.circles.map(o => ({ ...o, r: o.r0 * f, x: null, min: size < LINE ? 9 : 5})), t = { ...name }
          if (near && q < (f > 1 ? 1 : 3)) beside(c.find(o => o.g === 'coordination'), walls, solid, me, q)
          if (yield* spread([...c, t], walls, solid, seed + hash(s.id) + q * 31, size < LINE ? 2600 + n * 700 : 4000 + n * 1100)) { const bad = tangle(c, me) / s.r; if (!found || bad < found.bad) found = { f, c, t, bad } }
        }
        if (found) best = found; else if (f === 1) return null
      }
      Object.assign(name, best.t); body = best.c
      for (const c of body) { const near = VARY[hash(c.g) % 8] * .97; plan.circles[s.id + '/' + c.g] = [c.x, c.y, c.r, near]; c.l.forEach((b, i) => { const o = c.q.seats[i], f = c.r / c.r0; plan.seats[b.id] = [c.x + o.x * f, c.y + o.y * f, near * (i % 2 ? .97 : 1.04), size, s.id, c.g === '-' ? '' : c.g, o.v] }) }
    }
    if (s.cards) for (const c of body) plan.seats[c.b.id] = [c.x, c.y, c.v, size, s.id, '', c.v]
    if (name) { yield; plan.areas[s.id] = { p: s.p.map(w => w.map(v => Math.round(v * 1e4) / 1e4)), t: yield* label(name, body, s, solid), w: s.w } }
  }
  for (const p of input.projects) yield* placeLead(plan, p, bots)
  for (const b of bots) widen(plan, b)
  for (const k of ['seats', 'circles']) for (const v of Object.values(plan[k])) for (let i = 0; i < 2; i++) v[i] = r1(v[i])
  plan.solved = plan.far; return plan
}
// ---- Lines and managers ----
// Lines nobody should have to follow behind a card: the owner's lines pass no manager and no shared bot, a manager's lines to
// the shared bots pass neither the owner nor the other shared bot. Boxes { x, y, w, h }.
const ENDS = [0, -.3, .3, -.62, .62], EDGES = [[0, -1], [1, 0], [0, 1], [-1, 0]]
// The spots on a's edges from which the middle of b is in front of that edge.
const spots = (a, b) => EDGES.flatMap(([u, v]) => { const x = a.x + u * a.w, y = a.y + v * a.h, e = Math.hypot(b.x - x, b.y - y) || 1; return ((b.x - x) * u + (b.y - y) * v) / e < .04 ? [] : ENDS.map(t => u ? [x, y + t * a.h] : [x + t * a.w, y]) })
// Does every straight line from a to b pass behind one of these?
function shut(a, b, over) {
  if (!over.length) return false
  const P = spots(a, b), Q = spots(b, a); for (const p of P) for (const q of Q) if (!over.some(c => root.BotMapLayout.segHits(p[0], p[1], q[0], q[1], c.x - c.w - 4, c.y - c.h - 4, c.x + c.w + 4, c.y + c.h + 4))) return false
  return true
}
// How many of a project's bots have the owner only behind its manager or a shared bot (lines), and how many of the manager's lines are shut (own); bad
// also counts who has the manager in the straight way.
function shutLines(plan, bots, pid) {
  const box = b => { const s = plan.seats[b.id], [w, h] = half(s[3], s[6] || 1); return { x: s[0], y: s[1], w: Math.max(w, s[8] ? s[8] / SIZES[s[3]][2] * w : nameHalf(b, s[3], s[6] || 1)), h } }, me = { x: plan.me[0], y: plan.me[1], w: ME[0] - 8, h: ME[1] - 8 }
  const mine = bots.filter(b => b.proj === pid && !b.dock && plan.seats[b.id]), leads = mine.filter(b => b.lead), docks = bots.filter(b => b.dock && plan.seats[b.id]), L = leads.map(b => [b, box(b)]), T = docks.map(b => [b, box(b)]); let lines = 0, own = 0, long = 0, near = 0
  for (const b of mine) { const o = [...L, ...T].filter(x => x[0] !== b).map(x => x[1]); const q = box(b); if (shut(q, me, o)) lines++; for (const [x, c] of L) if (x !== b && root.BotMapLayout.segHits(q.x, q.y, me.x, me.y, c.x - c.w, c.y - c.h, c.x + c.w, c.y + c.h)) near++ }
  for (const [, l] of L) { long += Math.hypot(l.x - me.x, l.y - me.y); for (const [d, t] of T) if (shut(l, t, [me, ...T.filter(x => x[0] !== d).map(x => x[1])])) own++ }
  return { lines, own, bad: lines + own * 2 + near * .05 + long / 1e4 }
}
// The manager changes places with one of its own circle (or project, without circles) where that frees most lines; then the
// cards of the circle move a little together.
function* placeLead(plan, p, bots) {
  const lead = bots.find(b => b.lead && b.proj === p.id && !b.dock), s = lead && plan.seats[lead.id]; if (!s) return
  const C = plan.circles[p.id + '/' + (s[5] || '-')], mates = bots.filter(b => b !== lead && !b.dock && !b.lead && plan.seats[b.id]?.[4] === p.id && plan.seats[b.id][5] === s[5]); const now = shutLines(plan, bots, p.id), seats = plan.seats; let best = now.bad; if (!now.lines && !now.own) return
  for (const m of mates) {
    yield; const t = { ...seats, [lead.id]: seats[m.id], [m.id]: s }; if (C && [lead, m].some(b => { const q = t[b.id], [, h] = half(q[3], q[6]); return Math.hypot(Math.abs(q[0] - C[0]) + nameHalf(b, q[3], q[6]), Math.abs(q[1] - C[1]) + h) > C[2] + 2 })) continue
    const o = shutLines({ ...plan, seats: t }, bots, p.id).bad; if (o < best - .02) { best = o; plan.seats = t }
  }
  if (!C || best < 1) return
  const all = [lead, ...mates], from = plan.seats
  for (const [dx, dy] of [[0, -14], [0, 14], [-14, 0], [14, 0], [0, -28], [0, 28], [-28, 0], [28, 0], [-20, -20], [20, -20], [-20, 20], [20, 20]]) {
    yield; const t = { ...from }; let ok = true
    for (const b of all) { const q = t[b.id] = from[b.id].slice(), [, h] = half(q[3], q[6]); q[0] += dx; q[1] += dy; if (Math.hypot(Math.abs(q[0] - C[0]) + nameHalf(b, q[3], q[6]), Math.abs(q[1] - C[1]) + h) > C[2] - 3 || q[1] - h < C[1] - C[2] + 28) { ok = false; break } }
    if (!ok) continue; const o = shutLines({ ...plan, seats: t }, bots, p.id).bad; if (o < best - .5) { best = o; plan.seats = t }
  }
}
// Puts a circle where it is nearest to the owner, a little higher or lower each time (nth), and keeps it there.
function beside(c, walls, solid, me, nth) {
  let bs = 1e9; const [x0, y0, r] = [walls.c[0], walls.c[1], walls.r], lift = [0, -90, 90][nth]
  for (let x = x0 - r; x <= x0 + r; x += 8) for (let y = y0 - r; y <= y0 + r; y += 8) {
    const q = { x, y, r: c.r }, d = Math.hypot(x - me.x, y - me.y - lift); if (d >= bs || walls.p.some(w => toWall(q, w) < 2) || solid.some(o => gap(q, o) < 10)) continue
    bs = d; c.x = x; c.y = y; c.fix = true
  }
}
// How far the coordination circle is from the owner, and how much stands in the way of its lines to the owner and to the others.
function tangle(circles, me) {
  const o = circles.find(c => c.g === 'coordination'); if (!o) return 0
  let bad = Math.hypot(o.x - me.x, o.y - me.y)
  for (const t of [me, ...circles]) { if (t === o) continue; const dx = t.x - o.x, dy = t.y - o.y, l = dx * dx + dy * dy; for (const c of circles) { if (c === o || c === t) continue; const u = clamp(((c.x - o.x) * dx + (c.y - o.y) * dy) / l, 0, 1), d = Math.hypot(o.x + dx * u - c.x, o.y + dy * u - c.y); if (d < c.r) bad += (t === me ? 2 : 1) * (c.r - d) } }
  return bad
}
// The project's name: right above its cluster, near the middle of it, where nothing stands.
function* label(name, body, s, solid) {
  const top = Math.min(...body.map(c => c.y - (c.r || c.h))), mx = body.reduce((t, c) => t + c.x, 0) / body.length, lo = Math.min(...body.map(c => c.x - (c.r || c.w))), hi = Math.max(...body.map(c => c.x + (c.r || c.w))); let best = [name.x, name.y], bs = 1e9
  for (let y = s.top + TITLE + 4; y < s.c[1] + s.r; y += 5) { yield; for (let x = lo + name.w; x <= Math.max(hi - name.w, lo + name.w); x += 8) {
    const q = { x, y, w: name.w, h: TITLE }; if (s.p.some(w => toWall(q, w) < -6) || solid.some(o => gap(q, o) < 6)) continue
    let d = 1e9; for (const c of body) d = Math.min(d, gap(q, c)); if (d < 6) continue
    const e = Math.max(0, d - 10) * 1.6 + Math.abs(x - mx) * .22 + Math.max(0, y - top) * .7; if (e < bs) { bs = e; best = [x, y] }
  } }
  return best.map(r1)
}
const dock = (plan, d) => { const [w, h] = half(4), s = d === 'top' ? -1 : 1; return [plan.me[0] + (plan.flat ? s * (ME[0] + 12 + w) : 0), plan.me[1] + (plan.flat ? 0 : s * (ME[1] + 8 + h)), 1, 4, '', '', 1, d] }

// ---- Keeping ----
// The same plan with today's bots. Gives a new plan object, or null when only another solve() can place them.
function extend(old, input) {
  const sig = sigOf(input, old.shape); if (sig !== old.sig) return null
  const plan = { ...old, seats: { ...old.seats }, circles: { ...old.circles }, areas: { ...old.areas } }, bots = shownIn(input), table = tabled(input), here = new Set(bots.map(b => b.id))
  const kind = b => table ? '' : b.proj + '/' + (b.proj && b.grp || ''), kindOf = s => table ? '' : s[4] + '/' + s[5]
  if (table) return tableSeats(plan, input, bots, here)
  if (!regroup(plan, input, bots, kind, kindOf)) return null
  for (const b of bots) {
    if (plan.seats[b.id]) continue
    if (b.dock) { for (const [id, s] of Object.entries(plan.seats)) if (s[7] === b.dock) delete plan.seats[id]; const s = dock(plan, b.dock); if (!clearAt(plan, boxOf(s))) return null; plan.seats[b.id] = s; continue }
    const left = Object.entries(plan.seats).find(([id, s]) => !here.has(id) && !s[7] && kindOf(s) === kind(b)) // the place of one that left
    if (left) { plan.seats[b.id] = left[1].slice(0, 8); delete plan.seats[left[0]]; continue }
    let s = roomFor(plan, b); for (const f of STEPS) if (!s && plan.far * f <= (old.solved || old.far) * MOST) { const back = fartherBy(plan, f); s = roomFor(back, b); if (s) stepBack(plan, back, old) } if (!s) return null; plan.seats[b.id] = s
  }
  for (const p of input.projects) if (!rename(plan, p)) for (const f of STEPS) { const back = fartherBy(plan, f); if (rename(back, p)) { stepBack(plan, back, old); break } }
  for (const b of bots) widen(plan, b)
  return plan
}
// The map is seen from farther from now on. The plan as it was before the first such step is kept, with the one before that.
function stepBack(plan, back, old) { Object.assign(plan, back, plan.far === (old.solved || old.far) ? { before: { ...old, before: old.before && { ...old.before, before: undefined } } } : null) }
// The groups of the layout file came, went, or have other ids. A circle whose bots all go by the same new group goes on under its
// name; who is in another group now gives up the place; a circle nobody is in, or of a group that is gone, makes room. False when so
// many of one project changed at once that nothing is kept by going on, or when a project has circles and nobody in a group any more: solve again.
function regroup(plan, input, bots, kind, kindOf) {
  const key = k => k.endsWith('/') ? k + '-' : k, held = b => { const s = plan.seats[b.id]; return s && !s[7] && !b.dock ? s : null }, some = new Set(bots.filter(b => b.proj && b.grp).map(b => b.proj)) // some: projects with someone in a group
  for (const k of Object.keys(plan.circles)) { const p = k.split('/')[0]; if (!some.has(p) && bots.some(b => b.proj === p)) return false }
  for (const k of Object.keys(plan.circles)) {
    const to = new Set(bots.filter(b => held(b) && key(kindOf(held(b))) === k).map(kind)), [t] = to; if (to.size !== 1 || key(t) === k || plan.circles[key(t)] || t.split('/')[0] !== k.split('/')[0]) continue
    plan.circles[key(t)] = plan.circles[k]; delete plan.circles[k]
    for (const [id, s] of Object.entries(plan.seats)) if (!s[7] && key(kindOf(s)) === k) plan.seats[id] = [...s.slice(0, 5), t.slice(t.indexOf('/') + 1), ...s.slice(6)]
  }
  const left = new Set(bots.filter(b => { const s = plan.seats[b.id]; return s && ((s[7] || '') !== (b.dock || '') || !s[7] && kindOf(s) !== kind(b)) }))
  for (const p of input.projects) { const all = bots.filter(b => held(b) && (b.proj === p.id || held(b)[4] === p.id)), n = all.filter(b => left.has(b)).length; if (n >= MANY && n * 3 > all.length) return false }
  for (const b of left) delete plan.seats[b.id]
  const groups = new Set(input.projects.flatMap(p => [p.id + '/-', ...p.groups.map(g => p.id + '/' + g.id)])), here = new Set(bots.map(b => b.id))
  // Free places: of a group that is gone, and of nobody's group outside the circle its project has for those by now.
  const outside = s => { const c = plan.circles[key(kindOf(s))]; return some.has(s[4]) && !(c && Math.hypot(s[0] - c[0], s[1] - c[1]) < c[2]) }
  for (const [id, s] of Object.entries(plan.seats)) if (!here.has(id) && !s[7] && (s[5] ? !groups.has(kindOf(s)) : outside(s))) delete plan.seats[id]
  const full = new Set(Object.values(plan.seats).filter(s => !s[7]).map(s => key(kindOf(s)))); for (const k of Object.keys(plan.circles)) if (!full.has(k)) delete plan.circles[k]
  return true
}
// Does this plan have a place of its own for everyone who is there now, and room for the projects' names?
function knows(plan, input) {
  return sigOf(input, plan.shape) === plan.sig && (tabled(input) || input.projects.every(p => rename({ ...plan, areas: { ...plan.areas } }, p))) && shownIn(input).every(b => { const s = plan.seats[b.id]; return s && (tabled(input) || (s[7] || '') === (b.dock || '') && (b.dock || s[4] + '/' + s[5] === b.proj + '/' + (b.proj && b.grp || ''))) })
}
// Is this box (a shared bot's card) wholly on the map, and on nothing?
function clearAt(plan, q) {
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far
  return Math.abs(q.x) + q.w <= X - 2 && Math.abs(q.y) + q.h <= Y - 2 && [tools(X, Y, plan.far), ...Object.values(plan.seats).map(boxOf), ...Object.values(plan.circles).map(([x, y, r]) => ({ x, y, r })), ...Object.values(plan.areas).map(a => ({ x: a.t[0], y: a.t[1], w: a.w, h: TITLE }))].every(o => gap(q, o) >= 2)
}
// A project with a longer name than its label had room for: the label looks for a place again. False when there is none.
function rename(plan, p) {
  const a = plan.areas[p.id], w = titleHalf(p.title); if (!a || w <= a.w) return true
  const mine = Object.values(plan.seats).filter(s => s[4] === p.id && !s[7]), rings = Object.entries(plan.circles).filter(([k]) => k.startsWith(p.id + '/')).map(([, [x, y, r]]) => ({ x, y, r })), body = rings.length ? rings : mine.map(boxOf); if (!body.length) return true
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, others = [tools(X, Y, plan.far), { x: plan.me[0], y: plan.me[1], w: ME[0], h: ME[1] }, ...Object.values(plan.seats).filter(s => s[4] !== p.id).map(boxOf), ...Object.entries(plan.areas).filter(([id]) => id !== p.id).map(([, o]) => ({ x: o.t[0], y: o.t[1], w: o.w, h: TITLE }))]
  const t = run(label({ x: 1e6, y: 0, w }, body, { p: a.p, top: -Y, c: [0, 0], r: Y }, others)); if (t[0] === 1e6) return false
  plan.areas[p.id] = { ...a, t, w }; return true
}
const boxOf = s => { const [w, h] = half(s[3], s[6] || 1); return { x: s[0], y: s[1], w: s[8] ? s[8] / SIZES[s[3]][2] * w : w, h } }
// Room for the whole name on a one-line card: wider to both sides as far as nothing stands there, else moved a little, else a bit
// smaller (never below 11 px). Once per bot and name (s[9]), so nobody's coming or going changes it. s[8]: the width it got.
function widen(plan, b, later = []) {
  const old = plan.seats[b.id], [form, k, base] = SIZES[old?.[3] ?? 0], need = b.w || 0; if (!old || form !== 1 || (old[9] || 0) === need) return
  const s = plan.seats[b.id] = [...old.slice(0, 7), old[7] ?? '', 0, need]; if (need <= base) return
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, C = plan.circles[s[4] + '/' + (s[5] || '-')], A = plan.areas[s[4]], { w, h } = boxOf(s), g = C ? 5 : 9; let l = EDGE - X, r = X - EDGE
  const block = (x, y, bw, bh) => { if (Math.abs(y - s[1]) >= h + bh + (C ? 1 : 3)) return; if (x > s[0]) r = Math.min(r, x - bw - g); else l = Math.max(l, x + bw + g) }
  if (C) { const d = Math.sqrt(Math.max(0, (C[2] - 4) ** 2 - (Math.abs(s[1] - C[1]) + h) ** 2)); l = Math.max(l, C[0] - d); r = Math.min(r, C[0] + d); block(C[0], C[1] - C[2] + 15, 0, 7) }
  else {
    if (A) for (const [nx, ny, d] of A.p) { const at = (d - ny * s[1] - Math.abs(ny) * h) / nx; if (nx > .05) r = Math.min(r, at); else if (nx < -.05) l = Math.max(l, at) }
    for (const [x, y, q] of Object.values(plan.circles)) { const d = Math.max(0, Math.abs(y - s[1]) - h); if (d < q) block(x, s[1], Math.sqrt(q * q - d * d), 0) }
    for (const [id, a] of Object.entries(plan.areas)) block(a.t[0], a.t[1], a.w, TITLE)
    const t = tools(X, Y, plan.far); block(t.x, t.y, t.w, t.h); if (plan.flat || s[7] !== 'top' && s[7] !== 'low') block(plan.me[0], plan.me[1], ME[0], ME[1])
  }
  for (const q of later) block(...q)
  for (const [id, o] of Object.entries(plan.seats)) if (id !== b.id) { const q = boxOf(o); block(q.x, q.y, q.w, q.h) }
  if (!plan.flat && (s[7] === 'top' || s[7] === 'low')) { const m = Math.min(s[0] - l, r - s[0]); l = s[0] - m; r = s[0] + m } // above and below the owner: in the middle
  const room = (r - l) / 2, want = need / base * w; if (room <= w) return
  if (room < want) s[6] = Math.max(.84 / k, (s[6] || 1) * room / want)
  const got = Math.min(room, need * k * (s[6] || 1) / 2); s[0] = r1(clamp(s[0], l + got, r - got)); s[8] = Math.floor(got * 2 / k / (s[6] || 1))
}
// The same map seen from a little farther: every circle and card keeps its place on the screen, each a little smaller, so there is
// room between them. As place() does it on a larger window.
function fartherBy(plan, f) {
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, out = { ...plan, far: plan.far * f, me: plan.me.map(v => v * f), seats: {}, circles: {}, areas: {} }
  for (const [k, [x, y, r, near, ax = x, ay = y]] of Object.entries(plan.circles)) out.circles[k] = [r1(x + ax * (f - 1)), r1(y + ay * (f - 1)), r, near, r1(ax * f), r1(ay * f)]
  for (const [id, s] of Object.entries(plan.seats)) { const k = s[4] + '/' + (s[5] || '-'), q = plan.circles[k], [x, y] = q ? [out.circles[k][0] - q[0], out.circles[k][1] - q[1]] : (s[7] === 'top' || s[7] === 'low' ? plan.me : s).slice(0, 2).map(v => v * (f - 1)); out.seats[id] = [r1(s[0] + x), r1(s[1] + y), ...s.slice(2)] }
  for (const [id, a] of Object.entries(plan.areas)) out.areas[id] = { ...a, t: a.t.map(v => r1(v * f)), p: a.p.map((w, i) => [w[0], w[1], i < 4 ? (i < 2 ? X : Y) * f - EDGE : w[2] * f]) }
  return out
}
// A place for one more bot: a free one among its own with a name of 11 px; else its circle grows; else a smaller card; else none.
function roomFor(plan, b) {
  const g = b.proj ? b.grp || (Object.keys(plan.circles).some(k => k.startsWith(b.proj + '/')) ? '-' : '') : '', key = b.proj + '/' + g, A = plan.areas[b.proj]
  if (b.proj && !A) return null // a project nobody stood in: solve again
  const good = Math.max(plan.size, SMALL)
  for (const [from, to] of [[plan.size, good], [good + 1, good + 1], [good + 2, ICON]]) {
    if (!g || plan.circles[key]) { const s = freeSeat(plan, b, plan.circles[key], from, Math.min(to, ICON)); if (s) return s }
    if (g) for (let size = from; size <= Math.min(to, ICON); size++) { const s = plan.circles[key] ? grow(plan, b, key, size) : found(plan, b, key, size); if (s) return s }
  }
  return null
}
// The roomiest free place among its own, with the largest card that has one there: from one line of SIZES to another.
function freeSeat(plan, b, C, from, to) {
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, A = plan.areas[b.proj]
  const cards = Object.values(plan.seats).map(boxOf), solid = [tools(X, Y, plan.far), { x: plan.me[0], y: plan.me[1], w: ME[0], h: ME[1] }, ...cards]
  if (A) solid.push({ x: A.t[0], y: A.t[1], w: A.w, h: TITLE })
  if (!C) for (const [x, y, r] of Object.values(plan.circles)) solid.push({ x, y, r })
  else solid.push({ x: C[0], y: C[1] - C[2] + 15, w: C[2] * .5, h: 9 })
  const walls = C ? ring(C[0], C[1], C[2] - 3) : b.proj ? A.p : [[1, 0, X - EDGE], [-1, 0, X - EDGE], [0, 1, Y - EDGE], [0, -1, Y - EDGE]], [x0, x1, y0, y1] = C ? [C[0] - C[2], C[0] + C[2], C[1] - C[2], C[1] + C[2]] : [-X, X, -Y, Y], step = C ? 4 : 9
  if (!b.proj) for (const a of Object.values(plan.areas)) solid.push({ x: a.t[0], y: a.t[1], w: a.w, h: TITLE })
  for (let size = from; size <= to; size++) {
    const [w, h] = half(size), need = C ? 5 : 9; let best = null, bs = need - .01
    for (let y = y0 + h; y <= y1 - h; y += step) for (let x = x0 + w; x <= x1 - w; x += step) {
      const q = { x, y, w, h }; let d = 60; for (const p of walls) { d = Math.min(d, toWall(q, p) + need); if (d <= bs) break } if (d <= bs) continue
      if (!b.proj) { let out = true; for (const a of Object.values(plan.areas)) if (a.p.every(p => p[0] * x + p[1] * y <= p[2])) { out = false; break } if (!out) continue } // of no project: not in another's piece
      for (const o of solid) { d = Math.min(d, gap(q, o)); if (d <= bs) break } if (d > bs) { bs = d; best = q }
    }
    if (best) return seatAt(b, best.x, best.y, C ? C[3] : 1, size)
  }
  return null
}
const seatAt = (b, x, y, near, size) => [r1(x), r1(y), near, size, b.proj, b.proj && b.grp || '', 1]
// What a circle must keep clear of, apart from its own cards. ax, ay: what each thing goes by on a larger map (place()): it is
// asked how far apart two are there too.
const STEPS = [1.03, 1.06, 1.1, 1.15, 1.2, 1.3], MOST = 1.5, MANY = 3 // so much farther than it was solved a map may get, one bot after another; then it is solved again
const LARGER = [[1, 1], [1.4, 1], [1, 1.5]]
function others(plan, key) {
  const X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, all = [{ ...tools(X, Y, plan.far), ax: X, ay: -Y }, { x: plan.me[0], y: plan.me[1], w: ME[0], h: ME[1] }]
  for (const a of Object.values(plan.areas)) all.push({ x: a.t[0], y: a.t[1], w: a.w, h: TITLE })
  for (const [k, c] of Object.entries(plan.circles)) if (k !== key) all.push(circleOf(c))
  for (const s of Object.values(plan.seats)) if (!plan.circles[s[4] + '/' + (s[5] || '-')]) all.push(s[7] ? { ...boxOf(s), ax: plan.me[0], ay: plan.me[1] } : boxOf(s))
  return all
}
const circleOf = ([x, y, r, , ax = x, ay = y]) => ({ x, y, r, ax, ay })
const off = (a, b) => { let d = 1e9; for (const [u, v] of LARGER) { const at = o => ({ ...o, x: o.x + (o.ax ?? o.x) * (u - 1), y: o.y + (o.ay ?? o.y) * (v - 1) }); d = Math.min(d, gap(at(a), at(b))) } return d }
// The circle grows to one side by as little as makes room for one more card. The old circle stays inside, so nobody in it moves.
function grow(plan, b, key, size) {
  const C = plan.circles[key], old = circleOf(C), A = plan.areas[b.proj], rest = others(plan, key), [w, h] = half(size), mine = Object.values(plan.seats).filter(s => s[4] === b.proj && s[5] === (b.grp || '')).map(boxOf)
  for (let d = 4; d <= 150; d += 4) {
    let best = null, bs = 4.99
    for (let i = 0; i < 24; i++) {
      const u = Math.cos(i * TAU / 24), v = Math.sin(i * TAU / 24), c = { ...old, x: old.x + u * d, y: old.y + v * d, r: old.r + d }; if (A.p.some(p => toWall(c, p) < 0) || rest.some(o => off(c, o) < 5)) continue
      const name = { x: c.x, y: c.y - c.r + 15, w: c.r * .5, h: 9 }; if (mine.some(o => gap(o, name) < 3)) continue
      for (const t of [0, .25, -.25, .5, -.5, .8, -.8]) {
        const x = Math.cos(i * TAU / 24 + t), y = Math.sin(i * TAU / 24 + t); let far = c.r; while (far > 0 && Math.hypot(Math.abs(x * far) + w, Math.abs(y * far) + h) > c.r - 4) far -= 2
        if (far <= 0 && Math.hypot(w, h) > c.r - 4) continue // no room in it wherever it stands
        const q = { x: c.x + x * far, y: c.y + y * far, w, h }; let g = gap(q, name) + 2; for (const o of mine) { if (g <= bs) break; g = Math.min(g, gap(q, o)) } if (g > bs) { bs = g; best = { c, q } }
      }
    }
    if (best) { const { c, q } = best; plan.circles[key] = [r1(c.x), r1(c.y), Math.ceil(c.r * 10) / 10, C[3], old.ax, old.ay]; return seatAt(b, q.x, q.y, C[3], size) }
  }
  return null
}
// The first bot of a group: a small circle where its project has room.
function found(plan, b, key, size) {
  const A = plan.areas[b.proj], rest = others(plan, key), [w, h] = half(size), r = Math.ceil(Math.hypot(w, h + 14) + 5), X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far; let best = null, bs = 4.99
  for (let y = r - Y; y <= Y - r; y += 7) for (let x = r - X; x <= X - r; x += 7) {
    const c = { x, y, r }; let d = 40; for (const p of A.p) { d = Math.min(d, toWall(c, p) + 5); if (d <= bs) break } if (d <= bs) continue
    for (const o of rest) { d = Math.min(d, off(c, o)); if (d <= bs) break } if (d > bs) { bs = d; best = c }
  }
  if (!best) return null
  plan.circles[key] = [best.x, best.y, r, 1]; return seatAt(b, best.x, best.y + 8, 1, size)
}

// ---- Without groups ----
// Seat 1, 2, 3 .. of a table, whatever the bots are called: [x, y, near] in halves of the shape. Every beginning of a table looks even.
// How many there are decides only how large the cards are (all alike), never where anyone stands.
function tableSeats(plan, input, bots, here) {
  const T = root.BotOpenSeats[input.style === 'orbit' ? 'orbit' : 'scatter'][plan.shape], seats = plan.seats, used = new Map(); plan.seats = {}
  for (const b of bots) { const n = seats[b.id]?.[7]; if (Number.isInteger(n) && !used.has(n)) used.set(n, b.id) }
  const had = new Set(used.values()); let next = 0
  for (const b of bots) if (!had.has(b.id)) { while (used.has(next)) next++; used.set(next, b.id) }
  for (const [id, s] of Object.entries(seats)) if (!here.has(id) && Number.isInteger(s[7]) && !used.has(s[7])) used.set(s[7], id)
  const last = Math.max(0, ...used.keys()) + 1, X = plan.w / 2, Y = plan.h / 2, P = T.seats.map(([x, y, v]) => [x * X, y * Y, v])
  const level = T.sizes.find(([n]) => last <= n) || T.sizes.at(-1); plan.size = level[1]; plan.far = 1
  // More than the table has: each next one on the outside, one ring after the other; the whole view steps back.
  for (let far = 1; P.length < last;) { far *= 1.12; const [w, h] = half(plan.size), a = X * far - w - EDGE, b = Y * far - h - EDGE; for (let i = 0; i < 240 && P.length < last; i++) { const u = i * 2.39996, q = { x: clamp(Math.cos(u) * 1.42, -1, 1) * a, y: clamp(Math.sin(u) * 1.42, -1, 1) * b, w, h }; if (gap(q, tools(X * far, Y * far, far)) > 8 && P.every(p => gap(q, { x: p[0], y: p[1], w: w * p[2], h: h * p[2] }) > GAP)) { P.push([q.x, q.y, 1]); plan.far = far } } }
  const by = new Map(bots.map(b => [b.id, b])); for (const [n, id] of used) { const p = P[n], b = by.get(id); const o = seats[id]; plan.seats[id] = o && o[7] === n && o[3] === plan.size ? o : [r1(p[0]), r1(p[1]), p[2], plan.size, b?.proj || '', b?.grp || '', p[2], n] }
  const later = P.slice(0, level[0]).flatMap(([x, y, v], n) => { const [w, h] = half(plan.size, v); return used.has(n) ? [] : [[x, y, w, h]] }) // seats nobody has yet stay free
  for (const b of bots) widen(plan, b, later)
  return plan
}

// ---- For the screen ----
// The plan on a map of W x H px. Gives base (px of the map per unit: map-draw.js K) and, in units from the middle:
// { base, X, Y, me: { x, y }, seats: Map id -> { x, y, near, k, form, w, h }, circles: Map 'proj/grp' -> { x, y, r, near }, titles: Map proj -> { x, y } }.
function place(plan, W, H, ids) {
  const far = plan.far, base = Math.min(W / plan.w, H / plan.h) / far, sx = W / base / plan.w / far, sy = H / base / plan.h / far, at = (x, y) => ({ x: x * sx, y: y * sy }), circles = new Map(), seats = new Map()
  for (const [k, [x, y, r, near, ax = x, ay = y]] of Object.entries(plan.circles)) circles.set(k, { x: ax * sx + x - ax, y: ay * sy + y - ay, r, near })
  for (const id of ids || Object.keys(plan.seats)) {
    const s = plan.seats[id]; if (!s) continue
    const [form, k, w, h] = SIZES[s[3]], v = s[6] || 1, key = s[4] + '/' + (s[5] || '-'), c = s[4] && circles.get(key), q = plan.circles[key]
    // In a circle it stands as it does in the plan: the circle moves, it is not pulled wide.
    const p = c ? { x: c.x + s[0] - q[0], y: c.y + s[1] - q[1] } : s[7] === 'top' || s[7] === 'low' ? { x: plan.me[0] * sx + s[0] - plan.me[0], y: plan.me[1] * sy + s[1] - plan.me[1] } : at(s[0], s[1])
    seats.set(id, { ...p, near: s[2], k: k * v, form, w: s[8] || w, h, circle: c ? key : '' })
  }
  return { base, X: W / base / 2, Y: H / base / 2, me: at(...plan.me), seats, circles, titles: new Map(Object.entries(plan.areas).map(([id, a]) => [id, at(...a.t)])) }
}
// The orbits as lines: rings of [x, y, near] in halves of the map.
const rings = shape => root.BotOpenSeats.orbit[shape].rings.map(([a, b]) => Array.from({ length: 72 }, (_, j) => [a * Math.cos(j * TAU / 72), b * Math.sin(j * TAU / 72), 1 + .08 * Math.sin(j * TAU / 72)]))
// Runs a solve to its end at once (tests, tools). The map runs it a few milliseconds per frame.
const run = g => { let s; do s = g.next(); while (!s.done); return s.value }
root.BotMapOpen = { listed, shutLines, quick: tabled, SHAPES, SIZES, shapeFor, sigOf, solve, run, extend, knows, place, rings, half, titleHalf, cardW, tools, gap, ME }
})(globalThis)
