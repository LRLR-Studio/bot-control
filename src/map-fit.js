// Keeps what stands in a group inside its circle on the screen, at every zoom, turn and tilt. A group's cards have three
// forms: 0 the whole card, 1 one line (icon and name), 2 the icon alone. A group takes the largest form that fits all its cards;
// then a card for which there is room on its own gets larger than that: icons get their names, and a bot at work the largest
// form it can have. No other card moves or changes for it. Small cards are spread evenly over the circle; whole ones only move a little, off each other and in from the rim.
// Reads from: window.BotMapLayout, the view object of map3d.js after map-draw.js worked out where things show.
// Provides to map-draw.js: window.BotMapFit(view) -> { fit, titleAt, nameless }, and .inside, .settle, .spread, .LEAST (how small a card of each form gets). Its own state, on the bots and groups:
// step, cw and ch (the card's size now, before its scale k), ox and oy (moved by), since (began work, in order), kept and spot (at work and seen at rest: stays), and up (the name stands above the circle).
;(root => {
'use strict'
const L = root.BotMapLayout, { clamp, mix, workK, CARD_W, CARD_H } = L
const MIN = 25.6, GAP = 1.5, MORPH = .17, DWELL = .2, AGAIN = .75, STAYS = .3, ROOM = 1.12, SPRING = 18, LAST = .45, AIR = .035 // px high, so 24 to press within the border; px between; s to change; s until the view is at rest; s before growing again on the way, and how long there has to be room for it; how much room growing needs; how fast cards slide; s until they are there; air around one that gets larger, in radii
const LIM = [.2, .8]                                             // how far a whole card may move, and one that gets larger, in radii
const hyp = Math.hypot

// The nearest middle for a box (half sizes w, h) with all four corners in a circle of radius r around 0, 0.
function inside(x, y, w, h, r) {
  const ax = Math.abs(x), ay = Math.abs(y); if (hyp(ax + w, ay + h) <= r) return [x, y]
  if (hyp(w, h) >= r) return [0, 0]
  // Toward the spot of the circle's edge nearest to the outer corner; a side already at its end stays at 0.
  const u = ax + w, v = ay + h, k = r / hyp(u, v); let nx = u * k - w, ny = v * k - h
  if (nx < 0) { nx = 0; ny = Math.min(ay, Math.sqrt(r * r - w * w) - h) } else if (ny < 0) { ny = 0; nx = Math.min(ax, Math.sqrt(r * r - h * h) - w) }
  return [Math.sign(x) * nx, Math.sign(y) * ny]
}
// Moves boxes [x, y, half w, half h, stays] apart, away from `block` and into the circle. True when all of it worked.
function settle(B, r, block, rounds = 40) {
  const O = B.map(b => [b[0], b[1]]); let bad = 0
  for (let n = 0; n <= rounds; n++) {
    bad = 0
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j], w = a[2] + b[2] + GAP - Math.abs(a[0] - b[0]), h = a[3] + b[3] + GAP - Math.abs(a[1] - b[1]); if (w <= .01 || h <= .01) continue
      bad = Math.max(bad, Math.min(w, h)); if (n === rounds || a[4] && b[4]) continue
      const k = w * a[3] < h * a[2] ? 0 : 1, d = (k ? h : w) * .55, s = Math.sign(a[k] - b[k]) || Math.sign(O[i][k] - O[j][k]) || -1, f = a[4] ? 0 : b[4] ? 1 : .5
      a[k] += s * d * f; b[k] -= s * d * (1 - f)
    }
    if (block) for (const b of B) { const w = b[2] + block[2] - Math.abs(b[0] - block[0]), h = b[3] + block[3] - Math.abs(b[1] - block[1]); if (w <= .01 || h <= .01) continue; bad = Math.max(bad, Math.min(w, h)); if (n < rounds) { if (w < h * .5) b[0] += (Math.sign(b[0] - block[0]) || 1) * w; else b[1] += h } }
    if (r) for (const b of B) { const q = inside(b[0], b[1], b[2], b[3], r); if (n < rounds || bad < .8) bad = Math.max(bad, hyp(b[0] - q[0], b[1] - q[1])); b[0] = q[0]; b[1] = q[1] }
    if (bad < .8) return true
  }
  return false
}
// For those that do not stay: the free place in the circle nearest to where each is. False when one finds none.
function seatIn(B, r, t) {
  const done = B.filter(b => b[4]); if (t) done.push([t[0], t[1], t[2] - GAP, t[3] - GAP])
  for (const b of B) {
    if (b[4]) continue
    let best = null, bs = 1e9
    for (let l = 0; l < r; l += r / 14) for (let i = 0; i < (l ? 28 : 1); i++) {
      const q = inside(Math.cos(i * Math.PI / 14) * l, Math.sin(i * Math.PI / 14) * l, b[2], b[3], r), d = hyp(q[0] - b[0], q[1] - b[1])
      if (d < bs && !done.some(o => Math.abs(q[0] - o[0]) < b[2] + o[2] + GAP && Math.abs(q[1] - o[1]) < b[3] + o[3] + GAP)) { bs = d; best = q }
    }
    if (!best) return false
    b[0] = best[0]; b[1] = best[1]; done.push(b)
  }
  return true
}
// Spreads small cards evenly in the circle: the gaps between the boxes, to the rim and to the name push as hard as they are
// narrow, and each card is held a little to where it stands in space, seen from here: that keeps left and right, above and
// below, and no rows come of it. A fixed number of small steps, so a small turn moves the cards a little and the same view
// always gives the same places. Boxes that stay (b[4]) keep theirs and the others go around them. Changes B; true when all fit.
const SOFT = .2, NARROW = .3, HOLD = .4, STEPS = 48, THIN = .04, WIDE = .36
const soft = q => { const u = q / SOFT; return u > 20 ? [q, 1] : u < -20 ? [0, 0] : [SOFT * Math.log1p(Math.exp(u)), 1 / (1 + Math.exp(-u))] }, push = g => (NARROW / (Math.max(g, -.12) + NARROW)) ** 5
function spread(B, r, t) {
  const N = B.length, some = B.some(b => b[4]), W = B.map(b => [b[2] / r, b[3] / r]), T = t && t.map(v => v / r); let mx = 0, my = 0; for (const b of B) { mx += b[0] / N / r; my += b[1] / N / r }
  // The pattern the cards make, in the middle and as large as the circle. A hair of its own for each, or two in one spot would never part.
  const A = B.map((b, i) => some ? [b[0] / r, b[1] / r] : [b[0] / r - mx + (i - (N - 1) / 2) * .004, b[1] / r - my + (i * 7 % N - (N - 1) / 2) * .004])
  // Seen from the side a group is a thin row: the pattern is widened across it (the inverse root of its spread), so it fills the circle.
  if (!some) { let p = 0, q = 0, u = 0; for (const [x, y] of A) { p += x * x / N; q += y * y / N; u += x * y / N } const e = (p + q) * THIN + 1e-5; p += e; q += e; const s = Math.sqrt(p * q - u * u), t = Math.sqrt(p + q + 2 * s), k = WIDE * t / ((p + s) * (q + s) - u * u); for (const a of A) { const [x, y] = a; a[0] = k * ((q + s) * x - u * y); a[1] = k * ((p + s) * y - u * x) + (T ? .06 : 0) } }
  const Q = A.map(a => a.slice()), P = Q.map(() => [0, 0])
  const part = (i, j, x, y, w, h) => { const [a, u] = soft(Math.abs(x) - w), [b, v] = soft(Math.abs(y) - h), d = hyp(a, b) || 1e-6, m = push(d - SOFT * .7) / d, fx = m * a * u * Math.sign(x), fy = m * b * v * Math.sign(y); P[i][0] += fx; P[i][1] += fy; if (j >= 0) { P[j][0] -= fx; P[j][1] -= fy } }
  for (let n = 0; n < STEPS; n++) {
    for (const v of P) v[0] = v[1] = 0
    for (let i = 0; i < N; i++) {
      const [x, y] = Q[i], [w, h] = W[i], X = hyp(x, .02), Y = hyp(y, .02), d = hyp(X + w, Y + h), m = push(1 - d) / d
      for (let j = i + 1; j < N; j++) part(i, j, x - Q[j][0], y - Q[j][1], w + W[j][0], h + W[j][1])
      if (T) part(i, -1, x - T[0], y - T[1], w + T[2], h + T[3])
      P[i][0] += (A[i][0] - x) * HOLD - m * (X + w) * x / X; P[i][1] += (A[i][1] - y) * HOLD - m * (Y + h) * y / Y
    }
    const e = n < STEPS * .6 ? .035 : .035 * (1.96 - 1.6 * n / STEPS)
    Q.forEach((q, i) => { if (B[i][4]) return; const s = e / (1 + hyp(...P[i]) * e * 12); q[0] += P[i][0] * s; q[1] += P[i][1] * s })
  }
  B.forEach((b, i) => { if (!b[4]) { b[0] = Q[i][0] * r; b[1] = Q[i][1] * r } }); return settle(B, r, t)
}
const forms = n => n.forms && n.formW === n.w && n.formN === n.line && n.formC === n.cap ? n.forms : (n.formW = n.w, n.formN = n.line, n.formC = n.cap, n.forms = [[n.w, n.h, 0], [Math.min(n.w, n.line, n.cap || n.w), 34, MIN / 34], n.id === 'ME' ? [44, 44, MIN / 44] : [36, 36, MIN / 36]])

function create(V) {
  const front = () => V.atHome(), quickly = dt => !dt || V.still() || front() || calm >= DWELL, at = (n, s, m = 1) => { const f = forms(n)[s], t = Math.max(n.k0, f[2]) * m / 2; return [f[0] * t, f[1] * t] }
  // A group's name: [middle x, top, half width, height] on the screen; up: 0 in the circle .. 1 above it.
  function titleAt(G, up = G.up || 0, D = G.s) { const [x, y, r] = D, f = clamp(.9 + V.K * .12, 1, 1.15) * clamp(r / V.K / 100, 1, 1.35); return [x, y - r + mix(3, -22, up) * f, (G.el.tw || 60) * f / 2, 22 * f, f] }
  const nameBox = (G, D) => { const T = titleAt(G, 0, D); return [0, T[1] + T[3] / 2 - D[1], T[2], T[3] * .41] }
  // Bots the layout file has no seat for (n.guest) stand around those it has one for: these are where, and as large as, they are without them.
  const apartIn = M => { const own = M.filter(n => !n.guest); return own.length && own.length < M.length ? [own, M.filter(n => n.guest)] : [M] }
  const discFor = (G, parts, n) => parts.length > 1 && !n.guest ? G.own : G.s // G.own: the circle without them (map-draw.js)
  // Do these cards of the group fit in form s, around those that have their place (fixed)? Fills P.want with how far each moves.
  function fits(G, P, M, s, m, D, fixed) { // D: the circle they stand in
    const r = D[2] - 1; let B = M.map(n => { const [w, h] = at(n, s, m); return [n.s[0] - D[0], n.s[1] - D[1], w, h] }); for (const b of B) { const d = hyp(b[2], b[3]); if (d <= r) continue; if (s < 2 && (d > r * 1.04 || b[3] * 2 * r / d < MIN - .01)) return false; b[2] *= r / d; b[3] *= r / d }
    const t = s < 2 && (P === G || G.step < 2) ? nameBox(G, D) : null; let ok = false
    if (fixed.length) { for (const f of s ? [spread, settle, seatIn] : [settle, seatIn]) { const C = [...B.map(b => [...b, false]), ...fixed.map(b => b.slice())]; if (f(C, r, t)) { P.want = M.map((n, i) => [C[i][0] - n.s[0] + D[0], C[i][1] - n.s[1] + D[1]]); return true } } if (s < 2) return false }
    if (M.some(n => n.late) && !M.every(n => n.late)) { // bots that came later go around those that were there; no room so: everyone moves
      const C = B.map((b, i) => [...b, !M[i].late]), old = C.filter(b => b[4]); if (s) for (const b of old) b[4] = false
      if ((s ? spread : settle)(old, r, t)) { for (const b of old) b[4] = true; if (s && spread(C, r, t) || settle(C, r, t) || seatIn(C, r, t)) { ok = true; B = C } } }
    ok ||= (s ? spread : settle)(B, r, t); if (s === 2 || ok && s || ok && B.every((b, i) => hyp(b[0] - M[i].s[0] + D[0], b[1] - M[i].s[1] + D[1]) <= LIM[0] * r + 1)) { P.want = B.map((b, i) => [b[0] - M[i].s[0] + D[0], b[1] - M[i].s[1] + D[1]]); return true }
    return false
  }
  // The form to take: down at once, up only with room to spare and a moment later. From the front, and once
  // the view has come to rest, nothing of the way there counts: the same view always shows the same.
  // However it comes to rest, it ends: once places have not changed for LAST, cards still on their way are there.
  let turn = 0, later = false, calm = 1, rest = 1; const over = () => calm >= DWELL && rest > LAST
  function choose(o, can, dt) {
    const quick = quickly(dt); let s = quick ? 0 : o.step ?? 0; o.age = (o.age || 0) + dt
    while (s < 2 && !can(s, 1)) s++
    const wide = !quick && s && s === o.step && can(s - 1, ROOM) && can(s - 1, 1); o.wide = wide ? (o.wide || 0) + dt : 0; if (wide) { if (o.wide > STAYS && o.age > AGAIN) s--; else later = true }
    can(s, 1)
    if (s !== o.step) { o.age = 0; o.step = s; return true }
    return false
  }
  // Everyone's form and place in the circle: a form for all of a part (parts: apartIn), then larger than that where there is
  // room beside the others: names first (whoever works), then the bots at work.
  function grow(G, parts, dt) {
    const quick = quickly(dt), M = parts.flat(), B = [], next = [], ample = new Set(); let D = G.s, r = 0, t = null // D: the circle whose middle the places are told from
    const from = to => { for (const b of B) { b[0] += D[0] - to[0]; b[1] += D[1] - to[1] } D = to; r = D[2] - 1; t = G.step < 2 ? nameBox(G, D) : null }
    let small = null // the places before anyone at work got larger: a card finds its own among these, so it stays where it is as others begin and end
    const clear = (i, q) => !B.some((c, j) => j !== i && Math.abs(c[0] - q[0]) < c[2] + q[2] + GAP && Math.abs(c[1] - q[1]) < c[3] + q[3] + GAP)
    const room = (i, s, m) => {
      const b = B[i], [w, h] = at(M[i], s, m), pad = s ? 0 : r * AIR; if (hyp(w, h) > r) return null
      if (small) { const C = small.map((c, j) => j === i ? [c[0], c[1], w + pad, h + pad, false] : c.slice()), q = C[i]; if (spread(C, r, t) && hyp(q[0] - b[0], q[1] - b[1]) <= LIM[1] * r && clear(i, q)) return q }
      for (const f of low[i] ? [spread, settle, seatIn] : [settle, seatIn]) { const C = B.map((c, j) => j === i ? [b[0], b[1], w + pad, h + pad, false] : c.slice()); if (f(C, r, t) && hyp(C[i][0] - b[0], C[i][1] - b[1]) <= LIM[1] * r) return C[i] }
      return null
    }
    const widen = (i, to) => { const n = M[i]; if (n.kept && !to && !n.step) { const b = [n.spot[0] + G.s[0] - D[0], n.spot[1] + G.s[1] - D[1], ...at(n, 0), true]; if (clear(i, b)) { B[i] = b; next[i] = 0; return } } for (let s = n.kept ? Math.max(to, n.step) : to; s < next[i]; s++) { const more = !quick && (n.step ?? 2) > s, c = room(i, s, 1); if (!c || more && !room(i, s, ROOM)) continue; if (more) { n.wide = (n.wide || 0) + dt; ample.add(n); if (n.wide <= STAYS || (n.age || 0) <= AGAIN) { later = true; continue } } B[i] = [c[0], c[1], ...at(n, s), true]; next[i] = s; return } }
    const low = [] // the form of each one's part
    for (const m of parts) {
      const P = m === parts[0] ? G : G.rest ||= {}, first = B.length, E = discFor(G, parts, m[0] || {}); from(E); const fixed = B.map(b => b.slice())
      choose(P, (s, x) => fits(G, P, m, s, x, E, fixed), dt); from(E)
      m.forEach((n, i) => { B.push([n.s[0] - D[0] + P.want[i][0], n.s[1] - D[1] + P.want[i][1], ...at(n, P.step), true]); next.push(P.step); low.push(P.step) })
      if (P.step === 2) { m.forEach((n, i) => widen(first + i, 1)); if (next.includes(1, first) && !m.some(n => n.late)) { const C = B.map((b, i) => i < first ? b.slice() : [M[i].s[0] - D[0], M[i].s[1] - D[1], b[2], b[3], false]); if (spread(C, r, t)) C.forEach((c, i) => { B[i] = [...c.slice(0, 4), true] }) } }
    }
    small = B.map(b => b.slice()); for (const n of M.filter((n, i) => n.on && low[i]).sort((a, b) => a.since - b.since)) widen(M.indexOf(n), 0) // who began first keeps its size
    G.want = []
    M.forEach((n, i) => { if (!ample.has(n)) n.wide = 0; n.age = n.step === next[i] ? (n.age || 0) + dt : 0; n.step = next[i]; n.spot = B[i].slice(0, 2); G.want[i] = [B[i][0] - n.s[0] + G.s[0], B[i][1] - n.s[1] + G.s[1]] })
  }
  function morph(n, s, dt) {
    const f = forms(n)[s]; if (!dt) n.mt = 1
    if (n.form !== s) { const now = n.form == null || !dt || V.still(); n.form = s; n.el.dataset.step = s; n.was = now ? null : [n.cw, n.ch, n.tm]; n.mt = 0; n.el.classList.toggle('mid', !now); if (now) [n.cw, n.ch, n.tm] = f }
    if (n.was) {
      n.mt += dt / MORPH; const u = clamp(n.mt, 0, 1), e = u * u * (3 - 2 * u), least = n.k0 / (n.floor ?? 1) // least: a form with no least size of its own ends there, so the scale goes there evenly; toward 0 it would pass it in a few frames
      n.cw = mix(n.was[0], f[0], e); n.ch = mix(n.was[1], f[1], e); n.tm = mix(Math.max(n.was[2], least), Math.max(f[2], least), e); if (u >= 1) { n.was = null; n.tm = f[2]; n.el.classList.remove('mid') }
    } else [n.cw, n.ch, n.tm] = f
    if (s || n.was) n.whole = false; else if (!n.whole) { n.whole = true; V.opened.push(n.el) }
    n.k = Math.max(n.k0, n.tm * (n.floor ?? 1)); return !!n.was
  }
  // May a card be smaller than MIN? On a plan, yes: on a map smaller than its shape (the details stand beside it) MIN shrinks with it, or cards would lie on each other. Little by little. n.floor: how much of MIN holds.
  function floor(n, to, dt) { const d = to - (n.floor ?? 1); n.floor = !d || !dt || V.still() || Math.abs(d) < .01 ? to : n.floor ?? 1; if (n.floor === to) return false; n.floor += d * (1 - Math.exp(-12 * dt)); return true }
  // To where it is moved, smoothly while the map moves: it starts and ends softly and follows a place that moves.
  function slide(n, w, dt) {
    if (!n.to || hyp(w[0] - n.to[0], w[1] - n.to[1]) > .5) rest = 0; n.to = w; if (!dt || V.still() || n.ox == null || over()) { [n.ox, n.oy] = w; n.ux = n.uy = 0; return false }
    const e = Math.exp(-SPRING * dt); for (const [o, u, a] of [['ox', 'ux', 0], ['oy', 'uy', 1]]) { const x = n[o] - w[a], v = ((n[u] || 0) + SPRING * x) * dt; n[u] = ((n[u] || 0) - SPRING * v) * e; n[o] = w[a] + (x + v) * e }
    const left = hyp(n.ox - w[0], n.oy - w[1]) > .05 || hyp(n.ux, n.uy) > 2; if (!left) { [n.ox, n.oy] = w; n.ux = n.uy = 0 } return left
  }
  const hold = (n, G, D = G.s) => { const r = D[2] - 1, d = hyp(n.cw, n.ch) / 2; n.k = Math.min(n.k, r / d); const q = inside(n.s[0] - D[0], n.s[1] - D[1], n.cw * n.k / 2, n.ch * n.k / 2, r); n.s[0] = D[0] + q[0]; n.s[1] = D[1] + q[1] }

  // On the way to where they go cards keep off each other too: from where they are now, only as far as needed.
  // Two that would have to go around each other and stand still over it (o.pass) go through instead.
  function apart(o, M, was, left, x, y, r, T) {
    if (over()) return
    if (!left) o.pass = o.held = 0; const hurry = () => M.forEach((n, i) => { for (const [k, a] of [['ox', 0], ['oy', 1]]) { const d = (n.to[a] - n[k]) * .35; n[k] += d; n.s[a] += d } }); if (o.pass > 0) { o.pass -= V.dt; return hurry() }
    const B = M.map(n => [n.s[0] - x, n.s[1] - y, n.cw * n.k / 2 - .5, n.ch * n.k / 2 - .5, n.id === 'ME']), t = T && [0, T[1] + T[3] / 2 - y, T[2], T[3] * .41]; if (settle(B.map(b => b.slice()), r, t, 0)) return
    if (!settle(B, r, t, 24)) return hurry()
    M.forEach((n, i) => { const dx = B[i][0] + x - n.s[0], dy = B[i][1] + y - n.s[1]; n.ox += dx; n.oy += dy; n.s[0] += dx; n.s[1] += dy })
    o.held = left && M.some((n, i) => hyp(n.to[0] - n.ox, n.to[1] - n.oy) > 3 && hyp(n.ox - was[i][0], n.oy - was[i][1]) < .3) ? (o.held || 0) + 1 : 0; if (o.held > 3) { o.pass = .25; o.held = 0 }
  }

  // The open map from the front: every card has the place and the form of its plan (map-open.js), nothing is moved here.
  function planned(dt) {
    let busy = false
    for (const G of V.groups.values()) { G.el.tw ||= G.el.offsetWidth; G.step = Math.max(0, ...G.m.map(n => n.look?.form || 0)); G.up = !dt || V.still() || !G.up ? 0 : Math.max(0, G.up - dt / MORPH); if (G.up) busy = true }
    for (const n of V.list) { n.k0 = n.k; n.rx = n.s[0]; n.ry = n.s[1]; n.step = n.look?.form || 0; if (floor(n, V.fits(), dt)) busy = true; if (morph(n, n.step, dt)) busy = true; if (slide(n, [0, 0], dt)) busy = true; n.s[0] += n.ox; n.s[1] += n.oy }
    if (step(dt)) busy = true
    if (workers(dt)) busy = true
    return busy
  }
  function fit(dt) {
    if (V.planned()) return planned(dt)
    let busy = later = false
    let far = 0; for (const n of V.list) { n.k0 = n.k; if (floor(n, 1, dt)) busy = true; n.since = n.on ? n.since || ++turn : 0; if (n.s[3] > 60 && V.shown[n.side] > .02) far = Math.max(far, hyp(n.s[0] - n.rx, n.s[1] - n.ry) || 0); n.rx = n.s[0]; n.ry = n.s[1] } calm = !dt || far < .05 ? calm + dt : 0; rest += dt; for (const n of V.list) if (!n.on || !(far < .05)) n.kept = false; if (calm < DWELL) later = true
    for (const G of V.groups.values()) {
      const seen = V.shown[G.side] > .02 && G.s[3] > 60, parts = apartIn(G.m.filter(n => n.s[3] > 60)), M = parts.flat()
      if (!seen) { G.step ??= 0; for (const n of G.m) morph(n, n.step ?? G.step, 0); continue }
      G.el.tw ||= G.el.offsetWidth
      grow(G, parts, dt)
      const up = G.step === 2 ? 1 : 0; G.up = !dt || V.still() || G.up == null ? up : clamp(G.up + Math.sign(up - G.up) * dt / MORPH, 0, 1); if (G.up !== up) busy = true
      const was = M.map(n => [n.ox || 0, n.oy || 0]); let left = false
      for (const n of G.m) { if (morph(n, M.includes(n) ? n.step : G.step, dt)) busy = true; const i = M.indexOf(n); if (i < 0) continue; if (slide(n, G.want[i], dt)) busy = left = true; n.s[0] += n.ox; n.s[1] += n.oy; hold(n, G, discFor(G, parts, n)) }
      if (busy) apart(G, M, was, left, G.s[0], G.s[1], G.s[2] - 1, G.up < .5 ? titleAt(G, 0) : null)
      if (left) for (const n of M) hold(n, G, discFor(G, parts, n))
    }
    if (alone(dt)) busy = true
    if (step(dt)) busy = true
    if (workers(dt)) busy = true
    if (!busy && !later) for (const n of V.list) if (n.on && n.spot) n.kept = true // seen at rest: it neither moves nor gets larger because another ends
    return busy || later
  }

  // The owner, the shared bots and the managers have no circle: they get smaller before they touch one or each other, the shared bots first and the owner last.
  const lone = {}
  function alone(dt) {
    let busy = false; const C = [...V.groups.values()].filter(G => V.shown[G.side] > .5 && G.s[3] > 60).map(G => G.s), seen = n => n.s[3] > 60 && V.shown[n.side] > .5, N = V.list.filter(n => n.solo && !n.G).sort((a, b) => !a.side - !b.side), done = new Set(), me = V.bots.get('ME'), on = [...N, me].filter(n => n && seen(n))
    const free = (n, s, m) => { const [w, h] = at(n, s, m), [x, y] = n.s; return (front() || !C.some(c => hyp(Math.max(0, Math.abs(c[0] - x) - w), Math.max(0, Math.abs(c[1] - y) - h)) < c[2])) && !on.some(o => { if (o === n) return false; const [a, b] = at(o, done.has(o) ? o.step : 2); return Math.abs(o.s[0] - x) < w + a + GAP && Math.abs(o.s[1] - y) < h + b + GAP }) }
    const close = ([a, b], s) => { if (!b) return false; const p = at(a, s), q = at(b, s); return Math.abs(a.s[0] - b.s[0]) < p[0] + q[0] + GAP && Math.abs(a.s[1] - b.s[1]) < p[1] + q[1] + GAP }
    const pair = N.filter(n => !n.side && seen(n)) // the shared bots change together
    // One after the other, the owner first, then the managers: each looks only at those already decided now, never at a size from before, or they would answer each other for ever.
    for (const n of [me, ...N]) { if (!n) continue; if (n === pair[1]) { n.step = pair[0].step; n.age = 0 } else if (seen(n)) choose(n, (s, m) => s === 2 || (n === pair[0] ? pair.every(o => free(o, s, m)) && !close(pair, s) : n.id === V.near && V.cam.d < 700 || free(n, s, m)), dt); done.add(n); if (morph(n, n.step ??= 0, seen(n) ? dt : 0)) busy = true }
    const B = on.map(n => [n.s[0], n.s[1], ...at(n, n.step), n.id === 'ME']); settle(B, 0, null)
    const was = on.map(n => [n.ox || 0, n.oy || 0]); let left = false
    on.forEach((n, i) => { if (slide(n, [B[i][0] - n.s[0], B[i][1] - n.s[1]], dt)) busy = left = true; n.s[0] += n.ox; n.s[1] += n.oy }); if (busy) apart(lone, on, was, left, 0, 0, 0, null)
    return busy
  }

  // The card whose details lie over the right of the map steps out from under them, alone, as far as its circle lets it; one that the layout file has no seat for (n.guest) also out of its circle. (An open map seen whole goes aside itself: map3d.js lean.)
  function step(dt) {
    let busy = false; const [l, r] = V.scene ? V.column() : [V.column()[0], Infinity]
    for (const n of V.list) {
      const on = n.id === V.asideId && !V.leans() && n.s[3] > 60 && V.shown[n.side] > .5, k = on && !n.form ? Math.max(n.k, .82) : n.k, d = on && n.s[0] - n.cw * k / 2 < r ? Math.max(0, n.s[0] + n.cw * k / 2 + 14 - l) : 0; if (!d && !n.by) continue
      n.by = !dt || V.still() ? d : mix(n.by || 0, d, 1 - Math.exp(-14 * dt)); if (Math.abs(n.by - d) < .05) n.by = d; else busy = true
      n.s[0] -= n.by; n.out = !!n.by && n.guest && !V.scene; if (n.G && !n.out) hold(n, n.G)
    }
    return busy
  }

  // A card that is small and moved takes its chats and workers along: as far off it as before, nearer together toward the rim, and all around the cards rather than under them.
  function follow(n, l, T, r, dt) {
    const G = n.G, s = l.s; let x = 0, y = 0
    if (G && G.step) {
      x = s[0] - n.rx + n.s[0] - G.s[0]; y = s[1] - n.ry + n.s[1] - G.s[1]; const d = hyp(x, y), a = r * .6, b = r * .34, k = d > a ? (a + b * Math.tanh((d - a) / b)) / d : 1; x *= k; y *= k
      for (let i = 0; i < 4; i++) for (const o of T) { const p = x + G.s[0] - o[0], q = y + G.s[1] - o[1], w = o[2] + 6, h = o[3] + 6, m = Math.max(Math.abs(p) / w, Math.abs(q) / h) / (i ? 1 : 1.8); if (m >= 1) continue; const u = Math.min(w / (Math.abs(p) || .01), h / (Math.abs(q) || .01)) * (i ? 1 : 1 + .8 * m); x = o[0] - G.s[0] + p * u; y = o[1] - G.s[1] + q * u }
      x += G.s[0] - s[0]; y += G.s[1] - s[1]
    }
    const e = !dt || V.still() || l.ox == null ? 1 : 1 - Math.exp(-14 * dt), a = x - (l.ox || 0), b = y - (l.oy || 0), left = e < 1 && hyp(a, b) > .1; l.ox = left ? l.ox + a * e : x; l.oy = left ? l.oy + b * e : y; s[0] += l.ox; s[1] += l.oy; return left
  }

  // The place nearest to a point that is off all cards by m px; none so near: the point itself.
  function beside([x, y], cards, m) {
    const off = (a, b) => !cards.some(o => Math.abs(a - o[0]) < o[2] + m - .01 && Math.abs(b - o[1]) < o[3] + m - .01); if (off(x, y)) return [x, y]
    const X = cards.flatMap(o => [o[0] - o[2] - m, o[0] + o[2] + m]), Y = cards.flatMap(o => [o[1] - o[3] - m, o[1] + o[3] + m]); let best = [x, y], bs = 1e9
    for (const a of [x, ...X]) for (const b of [y, ...Y]) { const d = hyp(a - x, b - y); if (d < bs && off(a, b)) { bs = d; best = [a, b] } }
    return best
  }

  // Workers and chats stay in the circle too. A running worker shows as a card where one fits, else as a green dot (l.c: 1 card .. 0 dot).
  // A circle with newcomers is fuller, and a dot could lie under a bot's card there, seen as neither: it is drawn at that card's edge.
  function workers(dt) {
    let busy = false; const quick = quickly(dt), hit = (a, b, m) => Math.abs(a[0] - b[0]) < a[2] * m + b[2] - 1 && Math.abs(a[1] - b[1]) < a[3] * m + b[3] - 1, by = new Map()
    for (const n of V.list) {
      if (!(V.shown[n.side] > .02) || !n.leaves.length) continue
      const G = n.G, r = G ? G.s[2] - 1 : 0, key = G || n; let T = by.get(key)
      if (!T) { T = (G ? G.m : V.list.filter(o => !o.G && (V.all || !o.side || !n.side || o.side === n.side))).filter(o => o.s[3] > 60).map(o => [o.s[0], o.s[1], o.cw * o.k / 2, o.ch * o.k / 2]); if (G) { const t = titleAt(G); T.push([t[0], t[1] + t[3] / 2, t[2], t[3] * .36]) } by.set(key, T) }
      for (const l of n.leaves) {
        if (!l.s || l.s[3] < 60) continue
        const s = l.s; if (follow(n, l, T, r, dt)) busy = true; const work = l.kind === 'work', u = work ? workK(l.on, n.w, n.k0, s[2], V.K) / 2 : 0; let w = CARD_W * u, h = CARD_H * u
        if (work && l.on) {
          const dx = s[0] - (G ? G.s[0] : 0), dy = s[1] - (G ? G.s[1] : 0), q = G ? inside(dx, dy, w, h, r) : [dx, dy], b = [q[0] + (G ? G.s[0] : 0), q[1] + (G ? G.s[1] : 0), w, h]
          const ok = (n.form || 0) === 0 && (!G || hyp(w, h) < r) && hyp(q[0] - dx, q[1] - dy) < 12 * V.K && !T.some(o => hit(b, o, l.card || quick ? 1 : ROOM)); if (ok) T.push(b)
          l.card = ok; const c = ok ? 1 : 0; l.c = !dt || V.still() || l.c == null ? c : clamp(l.c + Math.sign(c - l.c) * dt / MORPH, 0, 1); if (l.c !== c) busy = true
          if (l.c < 1 && G && !V.scene && G.m.some(o => o.guest)) {
            const p = front() ? beside(s, T.slice(0, G.m.length), 6 * V.K) : s
            // Fit can switch nearest edges in one frame. Ease the dot in its
            // own card's coordinates so zoom and the card's travel still apply.
            const x = (mix(p[0], s[0], l.c) - n.s[0]) / n.k, y = (mix(p[1], s[1], l.c) - n.s[1]) / n.k
            const d = l.edgeX == null ? 0 : hyp(l.edgeX - x, l.edgeY - y)
            if (front() && dt && !V.still() && d > .1) {
              const step = Math.min(1 - Math.exp(-SPRING * dt), 1200 * dt / d) // up to 20 card pixels per 60 Hz frame
              l.edgeX = mix(l.edgeX, x, step); l.edgeY = mix(l.edgeY, y, step)
              s[0] = n.s[0] + l.edgeX * n.k; s[1] = n.s[1] + l.edgeY * n.k
              busy = true
            } else {
              l.edgeX = x; l.edgeY = y
              s[0] = mix(p[0], s[0], l.c); s[1] = mix(p[1], s[1], l.c)
            }
          } else l.edgeX = l.edgeY = undefined
          if (!l.c) w = h = 5 * V.K; else { w *= mix(.35, 1, l.c); h *= mix(.35, 1, l.c) }
        } else if (!work || V.open(n) < .5) w = h = 3 * V.K
        if (G) { const q = inside(s[0] - G.s[0], s[1] - G.s[1], w, h, r); s[0] = G.s[0] + q[0]; s[1] = G.s[1] + q[1] }
      }
    }
    return busy
  }
  // Which newcomers of a group would show no name at home (V.K: the scale there)? G, M: not the map's own, only s, own, el and s, k0, w, h, line, guest of them.
  const nameless = (G, M) => { grow(G, apartIn(M), 0); return M.filter(n => n.guest && n.step === 2) }
  return { fit, titleAt, nameless }
}
create.LEAST = [0, MIN / 34, MIN / 36]; create.inside = inside; create.settle = settle; create.spread = spread
root.BotMapFit = create
})(globalThis)
