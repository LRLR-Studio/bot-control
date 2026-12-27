// Where things stand on the bot map: the home camera, the bots' seats, the groups' spheres, the spots of chats and
// workers, and which side of a card a line leaves from. Numbers in, numbers out: no DOM, no data shapes, no state
// of a bot (a card stands where it stands whatever its bot does).
// Reads from: nothing (the layout file's seats are handed over by map3d.js).
// Provides to map3d.js and map-draw.js: window.BotMapLayout.
;(root => {
'use strict'
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2
const half = s => Math.sign(s) || -1 // the half of the space of a side; the shared ones count as the left one's
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
// The same numbers for the same seed, so a map looks the same in every window.
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

// ---- The home view ----
// Unit of length: 1 px at the owner's depth on a 1600 x 640 map. The owner is the origin. A side is a page of the map: left -1,
// right 1, top -2, bottom 2, bots without a project -3 (layout.js); its sign is the half of the space it stands in, so two sides
// of one sign share that half and are never shown together. Side 0: seen from every page. F: focal length, D: camera distance, ASIDE: how far the owner stands from
// the middle of the screen, so the shown side has the room.
const F = 1100, D = 1130, YAW = -.3, PITCH = .27, ASIDE = 660, OX = ASIDE * D / F, BASE_W = 1600, BASE_H = 640
const basis = (yaw, pit) => { const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(pit), b = Math.sin(pit); return [c, 0, s, s * b, a, -c * b, -s * a, b, c * a] } // right, down, away
const rot = (B, x, y, z) => [B[0] * x + B[1] * y + B[2] * z, B[3] * x + B[4] * y + B[5] * z, B[6] * x + B[7] * y + B[8] * z]
const back = (B, x, y, z) => [B[0] * x + B[3] * y + B[6] * z, B[1] * x + B[4] * y + B[7] * z, B[2] * x + B[5] * y + B[8] * z]
const HOME = basis(YAW, PITCH)
// The frame of the home view follows the panel's shape. t: 0 a wide map (the seats as they are found) .. 1 a tall one (the
// spheres stand above and below each other: createShape); q: how far they spread when the panel is taller than that.
// Everything in between is one smooth way, a function of the size alone: the same size always shows the same map.
const TALL = { w: 860, h: 1360, from: 1.25, to: .8, spread: 1.5 }, WIDE = { t: 0, q: 1, w: BASE_W, h: BASE_H, aside: ASIDE, ox: OX, base: 1 }
let view = WIDE
function frameFor(W, H) {
  const u = clamp((TALL.from - W / H) / (TALL.from - TALL.to), 0, 1), t = u * u * (3 - 2 * u); if (!t) return { ...WIDE, base: Math.min(W / BASE_W, H / BASE_H) }
  const w = mix(BASE_W, TALL.w, t), h = mix(BASE_H, TALL.h, t), base = Math.min(W / w, H / h), aside = w / 2 - mix(BASE_W / 2 - ASIDE, 132, t)
  return { t, q: mix(1, clamp(H / base / h, 1, TALL.spread), t), w, h, aside, ox: aside * D / F, base }
}
const setView = f => { view = f }, inView = (f, fn) => (...a) => { const v = view; view = f; try { return fn(...a) } finally { view = v } }, inWide = fn => inView(WIDE, fn)
// The home view with the owner's middle in the middle of the screen (map-scene.js): what stands on it is told in units of the map's own size.
const OPEN = { t: 0, q: 1, w: BASE_W, h: BASE_H, aside: 0, ox: 0, base: 1 }
// A place as the home view shows it (the owner at 0, 0) and back again. s: the side whose view it is.
const homeAt = (p, s, o = {}) => { const v = rot(HOME, p[0], p[1], p[2]), k = F / Math.max(60, D + v[2]); s = half(s); o.x = (v[0] - s * view.ox) * k + s * view.aside; o.y = v[1] * k; o.z = v[2]; o.k = k; return o }
const fromHome = (x, y, z, s) => { const d = D + z; s = half(s); return back(HOME, (x - s * view.aside) * d / F + s * view.ox, y * d / F, z) }

// ---- Card sizes ----
// Near cards are about twice the far ones, and the smallest name stays readable. Inside a group the size goes by
// how far a card is before or behind the sphere's middle (kc: the scale there). pw: how strongly.
const soloK = k => { const a = k <= 1.5 ? .52 * k ** 2.5 : .52 * 1.5 ** 2.5 * k / 1.5; return (Math.max(.812, .812 + .33 * (k - .66)) ** 4 + a ** 4) ** .25 }
const groupK = k => { const a = k <= 1.5 ? k ** 1.2 : 1.5 ** 1.2 * k / 1.5; return (.76 ** 9 + a ** 9) ** (1 / 9) }
const cardK = (k, K, kc = 0, pw = 1.7) => (kc ? Math.max(.778, groupK(kc) * (k / kc) ** pw) : soloK(k)) * K ** .7

const discOf = S => { const o = homeAt(S.p, S.s); o.r = S.R * o.k; return o }
// A card on the home view: { x, y, w, h } with half sizes.
const homeBox = (p, side, w, h, S) => { const f = homeAt(p, side), c = cardK(f.k, 1, S ? discOf(S).k : 0); return { x: f.x, y: f.y, w: w * c / 2, h: h * c / 2, c, k: f.k } }

// ---- Lines ----
// Does the segment a-b touch the box?
const segHits = (ax, ay, bx, by, x0, y0, x1, y1) => {
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay
  const cut = (p, q) => { if (!p) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r } return true }
  return cut(-dx, ax - x0) && cut(dx, x1 - ax) && cut(-dy, ay - y0) && cut(dy, y1 - ay) && t1 > t0
}
const segGap = (x, y, [a, b, c, d]) => { const dx = c - a, dy = d - b, t = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - a - dx * t, y - b - dy * t) }
// A line runs from the middle of one side of a card to the middle of a side of the other: of the sixteen pairs the
// shortest one. A pair that passes behind another card counts as BEHIND longer, one that lies along its own side a
// little longer, and the pair in use a little shorter (no flicker while the map turns). The owner's lines keep well
// clear of a manager's card. A, B, cards: [id, x, y, half w, half h, is a manager].
// Only when every one of the sixteen runs behind a manager does the owner's line leave nearer to a corner (MID from 4 on).
const MID = [[0, -1], [1, 0], [0, 1], [-1, 0], ...[-.86, .86].flatMap(v => [[v, -1], [1, v], [v, 1], [-1, v]])], BEHIND = 420
function join(A, B, cards, last, K = 1, N = 4) {
  const me = A[0] === 'ME' || B[0] === 'ME', C = []
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const [a, b] = MID[i], [c, d] = MID[j], x = A[1] + a * A[3], y = A[2] + b * A[4], u = B[1] + c * B[3], v = B[2] + d * B[4], l = Math.hypot(u - x, v - y) || 1, p = ((u - x) * a + (v - y) * b) / l, q = ((x - u) * c + (y - v) * d) / l
    C.push([l + (Math.max(0, .22 - p) + Math.max(0, .22 - q)) * 700 * K + (p < .02 || q < .02 ? 4000 : 0) - (last && last[0] === i && last[1] === j ? l * .05 + 6 : 0), i, j, x, y, u, v])
  }
  C.sort((a, b) => a[0] - b[0])
  let best = null
  for (const c of C) {
    if (best && c[0] >= best[0]) break
    let t = c[0], hub = false
    for (const k of cards) { if (k[0] === A[0] || k[0] === B[0]) continue; const o = me && k[5] ? 14 * K : 3; if (segHits(c[3], c[4], c[5], c[6], k[1] - k[3] - o, k[2] - k[4] - o, k[1] + k[3] + o, k[2] + k[4] + o)) { if (me && k[5]) hub = true; t += (hub ? 4 : 1) * BEHIND * K } }
    if (!best || t < best[0]) best = [t, c[1], c[2], c[3], c[4], c[5], c[6], hub]
  }
  if (best[7] && N === 4) return join(A, B, cards, last, K, MID.length)
  return best.slice(1, 7)
}

// ---- Seats ----
// Bots come and go, so a seat is found once and kept: a new bot never moves another. In order of who goes first:
// bots already on the map, seats from the layout file, then the rest, one by one, by rule:
//   the first manager of a project beside the owner, the shared manager above and the shared ops below; a group without
//   a sphere gets one in the free sky (bigger groups first); a bot goes inside its group's sphere where its card
//   covers no card, and where the owner's line to it can pass the manager. No room: just outside the sphere, which grows
//   around it. A circle found by rule is in view as a whole, on nothing else: it steps aside for that, and only when the
//   frame has no free place for it does the map grow (reach), and the whole view step back.
const HUB_X = 245, HUB_Z = 76, SHARED = { top: [11.4, -139.6, 36.9], low: [-11.4, 139.6, -36.9] }, GAP = 7, SPARE = .89, GROW = 1.3 // SPARE: with this much of its size a new circle still holds its cards (one of no project has to fit on every page: createShape makes it as small, too). GROW: a sphere grows to this at most: more bots than that take smaller cards (map-fit.js)
const TIGHT = [.8, .7, .62, .55, .49, .44, .39, .35], LEAST = 122 // how much smaller a new circle may get where the frame has no free place for it otherwise, and its smallest radius then
const FRAME = { near: -128, far: 1446, y: 306 } // of the shown side on the home view, the owner at 0
const BAR = { w: 290, h: 50 } // the map's buttons in the upper right corner, as large as a panel of 1200 px shows them
const zoneOf = b => b.free ? 'free' : b.hub ? 'hub' : b.side ? b.side + ':' + b.grp : b.top ? 'top' : b.low ? 'low' : '0:' + b.grp
const overlap = (a, b, m) => { const w = a.w + b.w + m - Math.abs(a.x - b.x), h = a.h + b.h + m - Math.abs(a.y - b.y); return w > 0 && h > 0 ? Math.min(w, h) : 0 }
// A circle that has its place takes in newcomers: it grows by as much as they are more (SWELL at most), to the side where there is room, and what
// stands in it stays where it is, as its old round lies in the new one. room(x, y): how large a circle there may be.
const SWELL = 1.6, swell = ({ x, y, r }, own, all, room) => {
  const most = r * Math.min(SWELL, Math.sqrt(all / Math.max(1, own))); let best = { x, y, r }
  for (let i = 0; i < 32; i++) for (const u of i ? [.35, .7, 1] : [0]) for (let q = most; q > best.r + .5; q -= r * .02) { const l = (q - r) * u, X = x + Math.cos(i * TAU / 32) * l, Y = y + Math.sin(i * TAU / 32) * l; if (room(X, Y) >= q) { best = { x: X, y: Y, r: q }; break } }
  return best
}
const sees = (a, b) => !a || !b || a === b // two sides on one screen
// Newcomers a circle that has its place holds no more names of (map3d.js split) stand in a circle of their own beside it, by the same name: a zone that ends in MORE.
const MORE = '+', overflow = (bots, out) => out.size ? bots.map(b => out.has(b.id) ? { ...b, grp: b.grp + MORE } : b) : bots
function createSeats(data) {
  const saved = data?.seats || {}, savedS = data?.spheres || {}
  const kept = new Map() // id -> { zone, p }: also of bots that left, for when they return
  const spheres = new Map() // group zone -> { s: side, p, R, R0: without the bots it grew around }
  let shown = new Set()
  const solo = z => z === 'hub' || z === 'top' || z === 'low'
  const sphereOf = z => solo(z) ? null : spheres.get(z) || null
  // bots: [{ id, key (its lasting name), side, grp, hub, top, low, w, h, order }]. The owner is id 'ME'.
  // pages: the sides there are.
  function place(bots, pages = [-1, 1]) {
    const on = [], out = new Map(), box = b => homeBox(out.get(b.id), b.side, b.w, b.h, sphereOf(zoneOf(b)))
    const clash = (q, side, m = GAP) => { let c = 0; for (const o of on) if (sees(side, o.side)) c = Math.max(c, overlap(q, o.box, m)); return c }
    const seat = (b, p, need) => { out.set(b.id, p); if (b.id !== 'ME') kept.set(b.id, { zone: zoneOf(b), p, need: need || kept.get(b.id)?.need }); on.push({ b, side: b.side, box: box(b) }) }
    const want = [], groups = new Map()
    for (const b of bots) if (b.id !== 'ME') { const z = zoneOf(b); if (!solo(z)) { if (!groups.has(z)) groups.set(z, []); groups.get(z).push(b) } }
    for (const z of groups.keys()) if (!spheres.has(z) && savedS[z]) spheres.set(z, { s: +z.split(':')[0], p: savedS[z].slice(0, 3), p0: savedS[z].slice(0, 3), R: savedS[z][3] })
    for (const b of bots) if (b.id === 'ME') seat(b, [0, 0, 0])
    // A sphere is as big as the bots that are there need: it shrinks again when those it grew around have left.
    for (const [z, S] of spheres) if (groups.has(z)) { S.R0 ??= S.R; if (S.p0) { S.p = S.p0; S.R = S.R0 } else S.R = Math.max(S.R0, ...groups.get(z).map(b => { const k = kept.get(b.id); return k?.zone === z && k.need || 0 })) }
    // Seats that are known. A spot someone took meanwhile, or one in a group the bot left, is looked for again.
    const known = b => { const z = zoneOf(b), k = kept.get(b.id); if (k?.zone === z) return k.p; const s = saved[b.key]; return s && s[0] === z ? s.slice(1) : null }
    for (const first of [true, false]) for (const b of bots) {
      if (b.id === 'ME' || shown.has(b.id) !== first) continue
      const p = known(b), z = zoneOf(b)
      if (p && (solo(z) || spheres.has(z)) && (first || !clash(homeBox(p, b.side, b.w, b.h, sphereOf(z)), b.side, 0))) seat(b, p); else want.push(b)
    }
    want.sort((a, b) => solo(zoneOf(b)) - solo(zoneOf(a)) || a.order - b.order || (a.id < b.id ? -1 : 1))
    for (const b of want.filter(b => solo(zoneOf(b)))) seat(b, b.hub ? [half(b.side) * HUB_X, 0, -half(b.side) * HUB_Z] : (b.top ? SHARED.top : SHARED.low).slice())
    const rest = want.filter(b => !solo(zoneOf(b)))
    const fresh = [...groups].filter(([z]) => !spheres.has(z)).sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    for (const [z, m] of fresh) { const S = newSphere(z, m, on); spheres.set(z, S); stepAside(z, on, out, pages, S.R * (S.s ? SPARE : .55)) }
    for (const b of rest) seat(b, ...freeSeat(b, on, clash, fresh.some(([z]) => z === zoneOf(b)) ? null : pages))
    for (const [z] of fresh) stepAside(z, on, out, pages, spheres.get(z).R0) // once more: it may have grown around its bots
    shown = new Set(bots.map(b => b.id))
    for (const z of [...spheres.keys()]) if (!groups.has(z)) spheres.delete(z)
    // How far the cards of each side reach past the frame (1: they fit).
    const reach = Object.fromEntries(pages.map(s => [s, 1]))
    const stray = b => { const z = zoneOf(b); return z.endsWith(MORE) || spheres.get(z)?.tight || savedS[z] && saved[b.key]?.[0] !== z } // a newcomer in a circle that has its place: its card is kept inside (map-fit.js)
    for (const [z, S] of spheres) if (S.p0) {
      const m = groups.get(z), own = m.filter(b => !stray(b)).length; S.R = S.R0; if (own === m.length) continue
      const [v] = around(z, on, pages), k = homeAt(S.p0, S.s).k, d = homeAt(S.p0, S.s).z, c = swell(v.Q, own, m.length, (x, y) => roomAt(v, x, y)); S.p = fromHome(c.x, c.y, d, S.s); S.R = c.r / k
    }
    for (const { b, side, box: q } of on) if (!stray(b)) for (const s of side ? [side] : pages) reach[s] = Math.max(reach[s] || 1, (half(s) * q.x + q.w) / (FRAME.far + 6), (Math.abs(q.y) + q.h) / (FRAME.y + 12))
    // Cards spread to the rim of their circle and its name stands there, so one found by rule is in view as a whole.
    for (const [z, S] of spheres) if (!savedS[z]) for (const s of S.s ? [S.s] : pages) { const q = discOn(S, s); reach[s] = Math.max(reach[s] || 1, back1(half(s) * q.x, q.y, q.r)) }
    return { seats: out, spheres, reach, found: want.map(b => b.id) }
  }
  function newSphere(z, m, on) {
    const s = +z.split(':')[0], h = Math.sign(s), R = rng(hash(z)), r = 44 + 58 * Math.sqrt(m.length)
    const busy = [...spheres.values()].filter(q => sees(q.s, s)).map(discOf)
    const first = z.endsWith(MORE) && spheres.get(z.slice(0, -1)) // a second circle: from the middle of the first one stepAside takes it to the nearest free place
    if (first) { const q = homeAt(first.p0 || first.p, s); return { s, p: fromHome(q.x, q.y, 380, s), R: r * (D + 380) / F } }
    let best = null, bs = -1e9
    for (let i = 0; i < 1600; i++) {
      const g = 1 + Math.max(0, i - 900) / 900, x = s ? h * mix(300 + r * .3, (FRAME.far - r) * g, R()) : (R() - .5) * 60, y = (R() - .5) * 2 * Math.max(20, FRAME.y * g - r) * (s ? 1 : 1.6), d0 = s ? 240 + R() * 260 : 690 // of no project: so far behind the owner that each page shows it on its own side of them, below or above the manager
      let d = Math.min(18, ...busy.map(q => Math.hypot(q.x - x, q.y - y) - q.r - r))
      for (const o of on) if (sees(o.side, s)) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(o.box.x - x) - o.box.w), Math.max(0, Math.abs(o.box.y - y) - o.box.h)) - r)
      d -= Math.abs(x) * .012 + (g - 1) * 60
      if (d > bs) { bs = d; best = [x, y, d0] }
    }
    return { s, p: fromHome(best[0], best[1], best[2], s), R: r * (D + best[2]) / F }
  }
  // How far the view must step back to show a whole circle (1: it is in the frame). The owner stands ASIDE of the middle.
  const back1 = (x, y, r) => Math.max(1, (Math.abs(y) + r) / (BASE_H / 2), (Math.abs(x - ASIDE) + r) / (BASE_W / 2))
  // What a circle has around it on each page that shows it: the other circles, and the cards that stand in none.
  const discOn = (S, s) => { const { x, y, k } = homeAt(S.p, s); return { x, y, r: S.R * k } }, gapBox = (x, y, b) => Math.hypot(Math.max(0, Math.abs(b.x - x) - b.w), Math.max(0, Math.abs(b.y - y) - b.h))
  const around = (z, on, pages) => { const S = spheres.get(z); return (S.s ? [S.s] : pages).map(s => ({ h: half(s), Q: discOn(S, s),
    others: [...spheres].filter(([k, o]) => k !== z && sees(o.s, s)).map(([, o]) => discOn(o, s)),
    lone: on.filter(o => (o.b.id === 'ME' || solo(zoneOf(o.b))) && sees(o.side, s)).map(o => o.side ? o.box : homeBox(kept.get(o.b.id)?.p || [0, 0, 0], s, o.b.w, o.b.h)) })) }
  // A new circle that touches the owner, a manager, another circle or the map's buttons, or is out of the frame, goes as a whole
  // to the nearest free place in the frame, a little smaller (least) where that saves a long way. None: beside bots with a place, one on a side gets smaller still
  // (TIGHT) before everybody does. None even so: as large as it is to the one that needs the smallest step back. All before it is ever shown.
  function stepAside(z, on, out, pages, least) {
    const S = spheres.get(z), views = around(z, on, pages), h = Math.sign(S.s), { x, y } = views[0].Q
    // The step back a place dx, dy from here needs at u of its size; Infinity: it is not free, or not beside the owner on its own side.
    const back = (dx, dy, u, tight, gap = GAP) => { let g = 1; for (const { h, Q, others, lone } of views) {
      const x = Q.x + dx, y = Q.y + dy, r = Q.r * u, c = back1(h * x, y, r), right = h * ASIDE + BASE_W / 2 * c; g = Math.max(g, c)
      if (S.s && h * x < r || others.some(o => Math.hypot(o.x - x, o.y - y) < o.r + r) || lone.some(b => gapBox(x, y, b) < r + gap || (tight || S.tight) && Math.abs(b.x - x) < b.w + 50 && Math.abs(b.y - y + r + 19) < b.h + 19) || Math.hypot(Math.max(0, right - BAR.w * c - x), Math.max(0, y + (BASE_H / 2 - BAR.h) * c)) < r) return Infinity
    } return g }
    if (back(0, 0, 1, false, 0) === 1) return
    let best = null, bs = 1e9; const end = LEAST / views[0].Q.r // the smallest size itself is the last one looked at: a free place may be just large enough for it
    for (const u of [1, (1 + least / S.R) / 2, least / S.R, ...Object.keys(savedS).some(k => +k.split(':')[0] === S.s) && S.s ? [...TIGHT.filter(u => u > .6 || u > end), ...end < .62 ? [end] : []].filter(u => u < least / S.R) : []]) {
      const tight = u < least / S.R; if (tight && bs < 1e4 && !z.endsWith(MORE)) break // a second circle: rather small beside the first than far off
      const smaller = (1 - u) * views[0].Q.r * 5, look = (dx, dy) => { const l = Math.hypot(dx, dy) + smaller; if (l >= bs) return; const g = back(dx, dy, u, tight), c = g === 1 ? l : u === 1 ? g * 1e4 + l : Infinity; if (c < bs) { bs = c; best = [dx, dy, u] } }
      look(0, 0); for (let i = h ? 0 : -160; i < 160; i++) for (let j = -40; j <= 40; j++) look((h || 1) * i * 15 - x, j * 15 - y)
    }
    if (!best) return
    const go = p => { const q = { ...homeAt(p, S.s) }; return fromHome(q.x + best[0], q.y + best[1], q.z, S.s) }
    S.tight ||= best[2] < least / S.R; S.p = go(S.p); S.R *= best[2]; if (S.R0) S.R0 = Math.min(S.R0, S.R)
    for (const o of on) if (zoneOf(o.b) === z) { const p = go(out.get(o.b.id)), k = kept.get(o.b.id); out.set(o.b.id, p); k.p = p; k.need = Math.min(k.need || 0, S.R); o.box = homeBox(p, o.side, o.b.w, o.b.h, S) }
  }
  // How large a circle may be there: in view, and off all others.
  const roomAt = ({ h, others, lone }, x, y) => Math.min(...others.map(o => Math.hypot(o.x - x, o.y - y) - o.r), ...lone.map(b => gapBox(x, y, b) - GAP), BASE_W / 2 - Math.abs(h * x - ASIDE), BASE_H / 2 - Math.abs(y))
  const roomFor = (z, on, pages) => Math.min(...around(z, on, pages).map(v => roomAt(v, v.Q.x, v.Q.y) / v.Q.r)) * spheres.get(z).R
  function freeSeat(b, on, clash, pages) { // pages: its circle is on the map already, and shown there
    const z = zoneOf(b), S = spheres.get(z), Q = discOf(S), v = rot(HOME, ...S.p), R = rng(hash(b.id)), me = on.find(o => o.b.id === 'ME'), hubs = on.filter(o => o.b.hub && sees(o.side, b.side))
    const cards = hubs.map(o => [o.b.id, o.box.x, o.box.y, o.box.w, o.box.h, true])
    let best = null, bs = 1e9
    for (const far of [.8, 1.25, 1.9, 2.8, 4, 6, 9]) {
      for (let i = 0; i < 420; i++) {
        const a = R() * TAU, u = R() * 2 - 1, q = Math.sqrt(1 - u * u), l = Math.cbrt(R()) * far * S.R
        const p = back(HOME, v[0] + Math.cos(a) * q * l, v[1] + u * l, v[2] + Math.sin(a) * q * Math.min(l, S.R * .8)), t = homeBox(p, b.side, b.w, b.h, S)
        let c = clash(t, b.side) * 40
        const sx = half(b.side) * t.x, fx = b.side ? Math.max(0, FRAME.near - (sx - t.w), sx + t.w - FRAME.far) : 0, fy = Math.max(0, Math.abs(t.y) + t.h - FRAME.y)
        c += (fx + fy) * (far > 4 ? 1 : 30)
        c += Math.max(0, Math.hypot(Math.abs(t.x - Q.x) + t.w * .8, Math.abs(t.y - Q.y) + t.h) - Q.r) * .8
        c += Math.max(0, 24 - Math.abs(t.y - t.h - (Q.y - Q.r))) * .4 // its group's name stands there
        for (const [k, o] of spheres) if (k !== z && sees(o.s, b.side)) { const e = discOf(o); c += Math.max(0, e.r + t.w * .6 - Math.hypot(e.x - t.x, e.y - t.y)) * .3 }
        if (c >= bs) continue
        // The owner's line to it must not run behind the manager.
        if (me && cards.length) { const j = join(['ME', me.box.x, me.box.y, me.box.w, me.box.h], [b.id, t.x, t.y, t.w, t.h], cards, null); if (cards.some(k => segHits(j[2], j[3], j[4], j[5], k[1] - k[3] - 10, k[2] - k[4] - 10, k[1] + k[3] + 10, k[2] + k[4] + 10))) c += 600 }
        if (c < bs) { bs = c; best = p }
      }
      if (bs < 60 * far) break
    }
    // The sphere grows around a bot that found no room inside; its middle stays, so no card changes size.
    const t = homeBox(best, b.side, b.w, b.h, S), need = (Math.hypot(Math.abs(t.x - Q.x) + t.w, Math.abs(t.y - Q.y) + t.h) + 3) / Q.k
    S.R0 ??= S.R; const grown = Math.min(need, S.R0 * GROW, pages ? Math.max(S.R, roomFor(z, on, pages)) : 1e9); S.R = Math.max(S.R, grown)
    return [best, grown]
  }
  return { place: inWide(place) }
}

// ---- A tall panel ----
// The same seats, group by group: each sphere moves (and changes size) as a whole to its place in the tall frame, and
// what is in it goes along, so a group looks the same at every width. The owner, the shared bots and the managers stay.
// data.tall: group zone -> [x, y, scale, radius] on the tall home view, found ahead of time; other groups find a free
// place by rule and keep it. Spheres that would touch, a card of the owner's row or the frame, are pushed off.
const found = new Map() // what the search for a free place in a tall frame gave: map3d.js split tries a frame, and then the map takes it
const AIR = 9, FLAT = .45 // px between two; how much of a group's own depth is left: a tall panel is narrow, so its small names stay readable
function createShape(data) {
  const known = data?.tall || {}, seated = data?.seats || {}, kept = new Map()
  const discW = inWide(discOf), homeW = inWide((p, s) => ({ ...homeAt(p, s) }))
  let now = new Map() // zone -> { a: the disc in the wide frame, b: here, ra, rb: radii in space }, without the newcomers it grew around: they move nobody
  const gapBox = (x, y, b) => Math.hypot(Math.max(0, Math.abs(b.x - x) - b.w), Math.max(0, Math.abs(b.y - y) - b.h))
  function free(z, s, n, taken, solos) {
    const R = rng(hash(z)), k = .94 + (hash(z) % 100) / 900, r = (64 + 58 * Math.sqrt(n)) * k; let best = [0, 0], bs = -1e9
    for (let i = 0; i < 900; i++) {
      const g = 1 + Math.max(0, i - 500) / 500, x = half(s) * mix(-128 + r, (TALL.w - 142) * g - r, R()), y = (R() * 2 - 1) * Math.max(10, TALL.h * g / 2 - 14 - r)
      const d = Math.min(20, ...taken.map(o => Math.hypot(o[0] - x, o[1] - y) - o[3] - r), ...solos.map(b => gapBox(x, y, b) - r)) - (g - 1) * 80; if (d > bs) { bs = d; best = [x, y] }
    }
    return [...best, k, r]
  }
  // placed: what createSeats gave; bots: the same list; f: the frame. Gives { seats, spheres, reach } for this frame.
  function fit(placed, bots, f, pages = [-1, 1]) {
    now = new Map(); if (!f.t) return placed
    const members = new Map(), spheres = new Map(), reach = {}, seen = [] // seen: what each page shows
    for (const b of bots) { const z = zoneOf(b); if (placed.spheres.has(z)) members.set(z, (members.get(z) || 0) + 1) }
    const more = g => f.w / 2 * (g - 1), right = g => f.w - 142 + more(g), left = g => -128 - more(g), low = g => (f.h * f.q / 2 - 10) * g, high = g => low(g) - 38 * f.t / f.base // the edges as the owner sees them, stepped back by g from the middle of the screen
    const put = c => { if (now.has(c.z)) return; const k = F / (D + c.d), R = c.r / k; now.set(c.z, { a: c.a, b: { x: c.x, y: c.y, z: c.d, r: c.r }, ra: c.S.p0 ? c.S.R0 : c.S.R, rb: R, t: f.t }); spheres.set(c.z, { s: c.S.s, p: fromHome(c.x, c.y, c.d, c.S.s), R, p0: fromHome(c.x, c.y, c.d, c.S.s), R0: R }) }
    for (const z of kept.keys()) if (!placed.spheres.has(z)) kept.delete(z)
    for (const s of pages) {
      const h = half(s), solos = bots.filter(b => !placed.spheres.has(zoneOf(b)) && (!b.side || b.side === s)).map(b => homeBox(placed.seats.get(b.id), s, b.w, b.h)), all = [...placed.spheres].filter(([z, S]) => S.s === s || !S.s && known[z]), C = []
      const aim = ([z]) => known[z] || kept.get(z), some = all.some(([z]) => known[z])
      for (const [z, S] of all.sort((a, b) => !!known[b[0]] - !!known[a[0]] || members.get(b[0]) - members.get(a[0]) || (a[0] < b[0] ? -1 : 1))) {
        if (!aim([z])) kept.set(z, free(z, S.s || s, members.get(z) || 1, all.map(aim).filter(Boolean), solos))
        if (some && !known[z]) continue // it goes around those that have a place
        const a = discW(S.p0 ? { ...S, p: S.p0, R: S.R0 } : S), [x, y, k, r] = aim([z]); C.push({ z, S, a, x: mix(a.x, x, f.t), y: mix(a.y, y * f.q, f.t), d: mix(a.z, F / k - D, f.t), r: mix(a.r, r, f.t) })
      }
      // In the same order each time (those of the file first), or the same frame would end otherwise the second time.
      // Off each other, off the cards beside the owner and in from the frame (at its top the map's buttons stand); no room so: a larger frame, seen from farther.
      const m = mix(placed.reach[s], 1, f.t); let far = 1
      for (let g = m; g < 4; g *= 1.08) {
        far = g; const X0 = left(g), X1 = right(g), Y = low(g), top = high(g); let bad = 0
        for (let i = 0; i < 90; i++) {
          bad = 0
          for (const c of C) {
            for (const o of C) { if (o === c) break; const dx = c.x - o.x, dy = c.y - o.y, l = Math.hypot(dx, dy) || 1, e = c.r + o.r + AIR * f.t - l; if (e <= 0) continue; bad = Math.max(bad, e); const p = e * .52 / l; c.x += dx * p; c.y += dy * p; o.x -= dx * p; o.y -= dy * p }
            for (const b of solos) { const dx = c.x - clamp(c.x, b.x - b.w, b.x + b.w), dy = c.y - clamp(c.y, b.y - b.h, b.y + b.h), l = Math.hypot(dx, dy), e = c.r + AIR * f.t - l; if (e <= 0) continue; bad = Math.max(bad, e); if (l < 1) c.y += c.y < 0 ? -9 : 9; else { c.x += dx / l * e; c.y += dy / l * e } }
            const x = h * clamp(h * c.x, Math.min(X0 + c.r, X1 - c.r), X1 - c.r), y = clamp(c.y, Math.min(0, c.r - top), Math.max(0, Y - c.r)); bad = Math.max(bad, Math.hypot(x - c.x, y - c.y)); c.x = x; c.y = y
          }
          if (bad < .5) break
        }
        if (bad < 2) break
      }
      reach[s] = far; seen.push({ s, h, discs: C, cards: solos })
      C.forEach(put)
    }
    // Circles the file has no place for, on a page where others have one or on every page (bots of no project): each stands where each of its pages shows it, off all others, which do not move for it. No room so: smaller, and then in a larger frame.
    const pagesOf = S => seen.filter(p => !S.s || p.s === S.s)
    for (const [z, S] of placed.spheres) if (!now.has(z)) {
      const its = pagesOf(S), a = discW(S), to = S.s && kept.get(z), k = to ? to[2] : .94 + (hash(z) % 100) / 900, r0 = mix(a.r, to ? to[3] : (64 + 58 * Math.sqrt(members.get(z) || 1)) * k, f.t), ax = to ? mix(a.x, to[0], f.t) : a.x, ay = to ? mix(a.y, to[1] * f.q, f.t) : a.y * mix(1, f.q, f.t), d = mix(a.z, F / k - D, f.t), off = h => !S.s && h > 0 ? 2 * f.aside * d / (D + d) : 0, bad = to ? 1000 : 60, step = its.map(p => reach[p.s]), key = JSON.stringify([f, step, r0, ax, ay, d, !!to, its.map(p => [p.h, p.discs.map(o => [o.x, o.y, o.r]), p.cards])]); let best = null // off: x is told as the left page shows it (half); before or behind the owner, the right page shows it that much farther on
      const had = found.get(key); if (had) { best = { ...had.best, z, S, a }; its.forEach((p, i) => { reach[p.s] = had.reach[i] }) }
      else for (let g = 1, bs = 1e9; g < 4; g *= 1.08) {
        const G = step.map(v => v * g), x0 = Math.max(...its.map(({ h }, i) => (h > 0 ? left(G[i]) : -right(G[i])) - off(h))), x1 = Math.min(...its.map(({ h }, i) => (h > 0 ? right(G[i]) : -left(G[i])) - off(h))), y0 = -high(Math.min(...G)), y1 = low(Math.min(...G))
        const bars = its.map(({ h }, i) => ({ x: h > 0 ? right(G[i]) : -left(G[i]), y: -low(G[i]), w: 215 / f.base * G[i], h: 36 / f.base * G[i] })) // the map's buttons
        const e = G.map(v => f.t / f.base * v) // a circle's name stands above it when its cards are icons, 22 px high: rather not behind a card, but nobody steps back for it
        for (const u of to ? [1, .92, .85, .78, .7, .62, .55] : [1, .85, .7, .55]) {
          const r = r0 * u, less = (1 - u) * (to ? 4000 : 400); // one with a name to read: rather farther off than smaller
          if (x1 - x0 < 2 * r || y1 - y0 < 2 * r) continue
          for (let x = x0 + r; x <= x1 - r; x += 6) for (let y = y0 + r; y <= y1 - r; y += 6) {
            let on = 0, sign = 0, c = Math.hypot(x - ax, y - ay) + less; if (c >= bs) continue
            for (const [i, { h, discs, cards }] of its.entries()) { const X = x + off(h); for (const o of discs) on += Math.max(0, o.r + r + AIR * f.t - Math.hypot(o.x - X, o.y - y)); if (c + on * bad >= bs) break; on += Math.max(0, r - gapBox(X, y, bars[i])); for (const b of cards) { on += Math.max(0, r + AIR * f.t - gapBox(X, y, b)); sign += Math.max(0, Math.min(b.w + 50 * e[i] - Math.abs(b.x - X), b.h + 13 * e[i] - Math.abs(b.y - y + r + 11 * e[i]))) } }
            c += on * bad + sign * 15 + (on < 2 ? 0 : 1e6); if (c < bs) { bs = c; best = { z, S, a, x, y, d, r, on } }
          }
        }
        if (best?.on < 2) { if (g > 1) for (const p of its) reach[p.s] *= g; break }
      }
      if (!had) { if (found.size > 40) found.clear(); found.set(key, { best, reach: its.map(p => reach[p.s]) }) }
      put(best); for (const p of its) p.discs.push({ ...best, x: best.x + off(p.h) })
    }
    // Those with a place grow around their newcomers where they stand, as far as there is room.
    for (const { s, h, discs, cards } of seen) for (const c of discs) {
      const m = bots.filter(b => zoneOf(b) === c.z), own = m.filter(b => seated[b.key]?.[0] === c.z).length; if (!known[c.z] || own === m.length) continue
      const g = reach[s], q = swell(c, own, m.length, (x, y) => Math.min(right(g) - h * x, h * x - left(g), low(g) - y, high(g) + y, ...discs.map(o => o === c ? 1e9 : Math.hypot(o.x - x, o.y - y) - o.r), ...cards.map(b => gapBox(x, y, b)))), S = spheres.get(c.z); S.p = fromHome(q.x, q.y, c.d, S.s); S.R *= q.r / c.r; Object.assign(c, q)
    }
    return { seats: new Map(bots.map(b => [b.id, at(zoneOf(b), b.side, placed.seats.get(b.id))])), spheres, reach }
  }
  // Where a place of the wide map (a card, or a worker near it) is in this frame.
  function at(zone, side, p) {
    const c = now.get(zone); if (!c) return p.slice()
    const h = homeW(p, side), m = c.b.r / c.a.r; return fromHome(c.b.x + (h.x - c.a.x) * m, c.b.y + (h.y - c.a.y) * m, c.b.z + (h.z - c.a.z) * c.rb / c.ra * mix(1, FLAT, c.t), side)
  }
  return { fit, at }
}

// ---- Spots for chats and workers ----
// Around its bot inside the group's sphere, covering no card, name or line. INNER wide spots per bot are for running
// workers (shown as cards), the rest are small. A spot is found once and kept; found for the running ones first.
const CARD_W = 62, CARD_H = 21, INNER = 6, IDLE_W = .25, LAY = [-.5, .3, .7, -.2, .5, -.7, .1, .85, -.05, .6]
const workK = (on, w, k, s, K) => on ? Math.min(Math.max(.98 * s * K, 1.12), w * k * .52 / CARD_W) : Math.min(.6 * s * K, w * k * IDLE_W / CARD_W)
const lap = (x, y, w, h, r, m) => Math.max(0, Math.min(x + w, r[2] + m) - Math.max(x - w, r[0] - m)) * Math.max(0, Math.min(y + h, r[3] + m) - Math.max(y - h, r[1] - m))
function createSpots(home = WIDE) { // home: the view whose places it works in (WIDE, or OPEN)
  const inHome = fn => inView(home, fn)
  const spots = new Map() // bot id -> Map(spot name -> { x, y, z, w, h })
  let rooms = new Map(), world = null
  // bots: [{ id, side, zone, w, h, p, title (its group's) }], spheres, lines: [[x, y, x, y, side]] on the home view.
  // area (only on the open map): { X, Y } halves of the map; its bots carry their own box, [half w, half h, scale]. K: px per unit; signs:
  // the project names, [x0, y0, x1, y1]. In a small window names and worker cards get no smaller, so there they are larger in units.
  function setWorld(bots, spheres, lines, area) {
    world = { bots: new Map(bots.map(b => [b.id, b])), list: bots, spheres, lines, area }; rooms = new Map()
    for (const [id, S] of spots) {
      const b = world.bots.get(id); if (!b) { spots.delete(id); continue }
      const O = room(b), o = O.P.get(id)
      if (S.at !== b.p.join()) { S.clear(); S.at = b.p.join(); continue }
      for (const [k, p] of S) if (!p.under && (hidden(O, p.x, p.y, p.w, p.h) || onSign(p.x, p.y, ...seenAs(b, O, p.run, p.w, p.h)))) S.delete(k); else O.T.push([p.x - p.w, p.y - p.h, p.x + p.w, p.y + p.h, p.big])
    }
  }
  // What stands around a bot: its group's cards and name, the lines, the spots taken.
  function room(b) {
    const S = world.spheres.get(b.zone) || null, key = S ? b.zone : b.id; let O = rooms.get(key); if (O) return O
    const Q = S ? discOf(S) : null, near = S ? world.list.filter(o => o.zone === b.zone) : world.list.filter(o => (!b.side || !o.side || o.side === b.side) && !world.spheres.has(o.zone))
    O = { S, Q, z: Q ? Q.z : homeAt(b.p, b.side).z, R: [], T: [], L: [], C: [], P: new Map() }
    for (const o of near) { const q = homeBox(o.p, o.side, o.w, o.h, world.spheres.get(o.zone)); if (o.box) [q.w, q.h, q.c] = o.box; O.P.set(o.id, q); O.R.push([q.x - q.w, q.y - q.h, q.x + q.w, q.y + q.h]) }
    if (Q) { const f = clamp(Q.r / 100, 1, 1.35), t = (b.title || '').length * 3.8 * f + 7; O.R.push([Q.x - t, Q.y - Q.r, Q.x + t, Q.y - Q.r + 5 + 18 * f]) } else for (const q of world.spheres.values()) if (!b.side || q.s === b.side) O.C.push(discOf(q))
    for (const l of world.lines) if (!b.side || !l[4] || l[4] === b.side) O.L.push(l)
    rooms.set(key, O); return O
  }
  // Mostly behind a card. A spot a new card came to cover is looked for again; one found there (no room left) stays.
  const hidden = (O, x, y, w, h) => O.R.some(r => lap(x, y, w, h, r, 0) > w * h * .6)
  const onSign = (x, y, w, h) => !!world.area?.signs?.some(r => lap(x, y, w, h, r, 3) > 0)
  const seenAs = (b, O, run, w, h) => { const K = world.area?.K, o = O.P.get(b.id); if (!K || !run || !o.c) return [w, h]; const t = workK(true, b.w, o.c * K, o.k, K) / K / 2; return [Math.max(w, CARD_W * t), Math.max(h, CARD_H * t)] } // a running worker's card
  function find(b, w, h, R, big, goal) {
    const O = room(b), as = seenAs(b, O, big, w, h), o = O.P.get(b.id), Q = O.Q, N = big ? 1200 : 420; let best = [o.x, o.y + o.h + h + 4], bs = 1e9
    for (let i = 0; i < N; i++) {
      let x, y; const a = R() * TAU
      if (Q && i > N * .4) { const l = Math.sqrt(R()) * Q.r; x = Q.x + Math.cos(a) * l; y = Q.y + Math.sin(a) * l } else { const l = 6 + Math.sqrt(R()) * (Q ? 80 : 60); x = o.x + Math.cos(a) * (o.w + w + l); y = o.y + Math.sin(a) * (o.h + h + l * .8) }
      let s = Math.hypot(Math.max(0, Math.abs(x - o.x) - o.w), Math.max(0, Math.abs(y - o.y) - o.h) * 1.1) * (big ? 1 : .7) + R() * (big ? 4 : 22); if (goal) s = s * .3 + Math.hypot(x - goal[0], y - goal[1]); if (s >= bs) continue
      if (Q) { if (Math.hypot(x - Q.x, y - Q.y) > Q.r * .93) s += 900; const f = Math.hypot(Math.abs(x - Q.x) + w * .8, Math.abs(y - Q.y) + h * .8) - Q.r * .95; if (f > 0) s += 60 + f * 22 }
      else { if (world.area) s += (Math.max(0, Math.abs(x) + w - world.area.X + 6) + Math.max(0, Math.abs(y) + h - world.area.Y + 6)) * 40; else s += (b.side ? Math.max(0, -half(b.side) * x + w - 130, half(b.side) * x + w - 1450) : Math.max(0, Math.abs(x) + w - 120)) * 40 + Math.max(0, Math.abs(y) + h - 312) * 40; for (const c of O.C) if (Math.hypot(Math.max(0, Math.abs(x - c.x) - w), Math.max(0, Math.abs(y - c.y) - h)) < c.r + 3) s += 200 }
      if (s >= bs) continue
      for (const r of O.R) { const c = lap(x, y, w, h, r, 3); if (c) s += (big ? 900 : 200) + c / w / h * (big ? 100 : 200) } if (s >= bs) continue
      for (const t of O.T) { const c = lap(x, y, w, h, t, big ? 3 : 1.5); if (c) s += (t[4] ? 160 : 300) + c / w / h * 400; else if (Math.abs((t[1] + t[3]) / 2 - y) < 1.4 && Math.abs((t[0] + t[2]) / 2 - x) < 70) s += 6; if (s >= bs) break } if (s >= bs) continue
      for (const l of O.L) if (big ? segHits(l[0], l[1], l[2], l[3], x - w - 2, y - h - 2, x + w + 2, y + h + 2) : segGap(x, y, l) < 4) s += big ? 700 : 8
      if (onSign(x, y, ...as)) s += 3000
      if (s < bs) { bs = s; best = [x, y] }
    }
    return best
  }
  function depth(b, x, y, u) { const O = room(b); if (!O.Q) return O.z + u * 30; const q = Math.hypot(x - O.Q.x, y - O.Q.y) / O.Q.r; let z = O.z + u * O.S.R * .6 * Math.sqrt(Math.max(0, 1 - q * q)); for (let i = 0; i < 12; i++) { const p = fromHome(x, y, z, b.side); if (Math.hypot(p[0] - O.S.p[0], p[1] - O.S.p[1], p[2] - O.S.p[2]) < O.S.R * .95) break; z = mix(z, O.z, .3) } return z }
  const of = id => spots.get(id) || spots.set(id, Object.assign(new Map(), { at: world.bots.get(id).p.join() })).get(id)
  // want: [{ id, kind: 'work' | 'chat' | 'knot', n, urgent, mates: [spot names] }] in the order they should appear.
  // Works until `until` (a clock value) and says how many are left, so a page with hundreds of workers never stops.
  function fill(want, until = Infinity, clock = () => 0) {
    let left = 0
    for (const w of want) {
      const S = of(w.id); if (S.has(w.name)) continue
      if (clock() > until) { left++; continue }
      const b = world.bots.get(w.id), O = room(b), o = O.P.get(b.id), R = rng(hash(b.id + w.name)), work = w.kind === 'work', big = work && w.n < INNER, knot = w.kind === 'knot'
      let goal = null
      if (knot) { const m = w.mates.map(k => S.get(k)).filter(Boolean); if (!m.length) { left++; continue } goal = ['x', 'y'].map(i => mix(o[i], m.reduce((t, p) => t + p[i], 0) / m.length, .8)) }
      const t = work ? big ? workK(true, b.w, o.c, o.k, 1) : b.w * o.c * IDLE_W / CARD_W : 0, // an idle one: as big beside its bot as it gets up close
        hw = work ? CARD_W * t / 2 : knot ? 4.5 : 4, hh = work ? CARD_H * t / 2 : hw, [x, y] = find(b, hw, hh, R, big, goal)
      S.set(w.name, { x, y, z: depth(b, x, y, big ? -.3 : knot ? -.15 : LAY[(w.n * 3 + hash(b.id) + (work ? 0 : 5)) % 10]), w: hw, h: hh, run: big, big: big || knot, under: hidden(O, x, y, hw, hh) })
      O.T.push([x - hw, y - hh, x + hw, y + hh, big || knot])
    }
    return left
  }
  // The spot as a step from its bot, in the map's own space.
  const at = (id, name) => { const p = spots.get(id)?.get(name), b = world.bots.get(id); return p ? fromHome(p.x, p.y, p.z, b.side).map((v, i) => v - b.p[i]) : null }
  return { setWorld: inHome(setWorld), fill: inHome(fill), at: inHome(at) } // always in the wide map's places; createShape takes them along
}
root.BotMapLayout = { F, D, YAW, PITCH, ASIDE, OX, BASE_W, BASE_H, FRAME, TALL, OPEN, frameFor, setView, inWide, createShape, CARD_W, CARD_H, INNER, MID, clamp, mix, half, basis, rot, back, homeAt, fromHome, cardK, workK, discOf, homeBox, segHits, join, zoneOf, MORE, overflow, createSeats, createSpots }
})(globalThis)
