// Draws one frame of the bot map: spheres, lines, decision lines, comets, dots on two canvases, and the places of the
// cards (DOM). It changes nothing the map remembers except what a frame works out (screen places, line ends).
// Reads from: window.BotMapLayout, window.BotMapFit (map-fit.js), window.BotState (traceWidth, cometStyle, COMET_HEAD), the view object of map3d.js.
// Provides to map3d.js: window.BotMapDraw(view) -> { frame, resize, plain, hueOf, rgba, retheme }.
;(root => {
'use strict'
const L = root.BotMapLayout, { F, D, MID, clamp, mix, basis, homeAt, cardK, workK, discOf, join, CARD_W, CARD_H } = L, TAU = Math.PI * 2
const STUB = 128 // how far a line to the side not shown runs before it is gone
const FONT = '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`, blend = (a, b, t) => a.map((x, i) => mix(x, b[i], t))
const depth = k => clamp((k - .7) / .72, 0, 1)   // 0 far .. 1 near
const near = z => clamp((z - 90) / 120, 0, 1)    // what stands right before the camera fades out
const lerp = (a, b, t) => [0, 1, 2, 3].map(i => mix(a[i], b[i], t))
const rimU = (f, w, h) => { const [x, y] = f; return Math.abs(y) >= 1 ? y < 0 ? w * (1 + x) : w * 3 + h * 2 - x * w : x > 0 ? w * 2 + h * (1 + y) : w * 4 + h * 3 - y * h }
const setz = (e, z) => { if (e.zi !== z) { e.zi = z; e.style.zIndex = z } }, setv = (e, v) => { if (e.vi !== v) { e.vi = v; e.style.visibility = v ? 'visible' : 'hidden' } }, seto = (e, o) => { o = o > .995 ? '' : o.toFixed(2); if (e.op !== o) { e.op = o; e.style.opacity = o } }
const sett = (e, t) => { if (e.tf !== t) { e.tf = t; e.style.transform = t } }

root.BotMapDraw = V => {
  const fit = root.BotMapFit(V), TS = root.BotState, HEAD = TS.COMET_HEAD
  // g draws now: the ground canvas, the line layer (its own, so a crossing neither darkens nor blots), the top canvas.
  const ground = V.ground.getContext('2d'), top = V.top.getContext('2d'), layer = document.createElement('canvas').getContext('2d')
  let g = ground, KW = 1, C = null, sliding = false
  const sa = o => V.shown[o.side], still = () => V.still(), bots = id => V.bots.get(id)
  function colors() {
    if (C) return C
    const cs = getComputedStyle(document.documentElement), v = (n, d) => { const x = cs.getPropertyValue(n).trim(); return hex(/^#[0-9a-f]{6}$/i.test(x) ? x : d) }
    const each = f => Object.fromEntries(Object.entries(root.BotLayout.NAMES).map(([s, n]) => [s, f(n)]))
    return C = { line: each(n => v('--' + n + '-comet', '#79a7d8')), head: each(n => v('--' + n + '-head', '#a9c8ea')), owner: v('--owner', '#a970ff'), mint: v('--mint', '#3fb950'), bg: v('--bg', '#0d1117'), fg: v('--fg', '#e6edf3'),
      grey: v('--map-grey', '#8b94a0'), fog: v('--map-fog', '#364254'), dot: v('--map-dot', '#96a6bc'), bad: v('--red', '#f85149'), tint: { ...each(n => v('--map-tint-' + n, '#8ca0be')), 0: v('--map-tint-shared', '#8ca0be') } }
  }
  const orgOf = e => { const a = bots(e.a), b = bots(e.b); return V.scene && a.side && b.side && a.side !== b.side ? 0 : a.side || b.side }
  // A trace is always calm: its colour mixed with grey. Its own colour shows on a passing message and under the pointer.
  const trail = (hue, v = 0) => blend(colors().grey, hue, mix(.4, 1, v))
  // Whose line it is: purple when it touches the owner, else its project's colour, grey between shared bots. [line, comet's head]
  const hueOf = e => { const c = colors(), o = orgOf(e); return e.kind === 'me' ? [c.owner, blend(c.owner, c.fg, .35)] : o ? [c.line[o], c.head[o]] : [c.grey, c.fg] }

  // ---- The camera ----
  const cx = () => V.W / 2 + V.vx
  function proj(p, o) {
    const c = V.cam, B = V.B, x = p[0] - c.x, y = p[1] - c.y, z = p[2] - c.z, X = B[0] * x + B[1] * y + B[2] * z, Y = B[3] * x + B[4] * y + B[5] * z, Z = c.d + B[6] * x + B[7] * y + B[8] * z, k = F / Math.max(30, Z)
    o[0] = cx() + X * k * V.K; o[1] = V.H / 2 + Y * k * V.K; o[2] = k; o[3] = Z; o[4] = X; o[5] = Y; return o
  }
  // A straight wire between two places in space, thick and strong where near; clipped before the camera.
  const ca = [0, 0, 0], cb = [0, 0, 0]
  function clip(a, b) { if (a[3] < 60 && b[3] < 60) return false; for (const [p, q, o] of [[a, b, ca], [b, a, cb]]) if (p[3] >= 60) { o[0] = p[0]; o[1] = p[1]; o[2] = p[2] } else { const t = (60 - p[3]) / (q[3] - p[3]), k = F / 60; o[0] = cx() + mix(p[4], q[4], t) * k * V.K; o[1] = V.H / 2 + mix(p[5], q[5], t) * k * V.K; o[2] = k } return true }
  function wire(a, b, hue, al, w) {
    if (al < .01 || !clip(a, b)) return
    const dx = cb[0] - ca[0], dy = cb[1] - ca[1], l = Math.hypot(dx, dy); if (l < 1) return
    const nx = -dy / l / 2, ny = dx / l / 2, A = depth(ca[2]), Z = depth(cb[2]), wa = w * mix(.45, 2.1, A), wb = w * mix(.45, 2.1, Z), G = g.createLinearGradient(ca[0], ca[1], cb[0], cb[1])
    G.addColorStop(0, rgba(hue, al * mix(.3, 1, A))); G.addColorStop(1, rgba(hue, al * mix(.3, 1, Z))); g.fillStyle = G; g.beginPath(); g.moveTo(ca[0] + nx * wa, ca[1] + ny * wa); g.lineTo(cb[0] + nx * wb, cb[1] + ny * wb); g.lineTo(cb[0] - nx * wb, cb[1] - ny * wb); g.lineTo(ca[0] - nx * wa, ca[1] - ny * wa); g.fill()
  }

  // ---- Where a line meets its cards ----
  const wrap = (x, T) => { x %= T; return x > T / 2 ? x - T : x < -T / 2 ? x + T : x }
  // The spot f (middle 0, side 1) on the edge of n's card. When the side changes the line slides along the edge.
  function pin(n, e, key, f) {
    const w = n.cw * n.k / 2, h = n.ch * n.k / 2, T = 4 * (w + h), w2 = w * 2, h2 = h * 2, J = e.jg ||= {}, t = rimU(f, w, h) / T, j = J[key] ||= { t, r: 0 }, d = wrap((t - j.t) * T, T); let u = t * T
    if (Math.abs(d) > 5 && !still()) j.r = wrap(j.r * T - d, T) / T
    j.t = t; j.r *= Math.exp(-14 * V.dt); if (Math.abs(j.r) * T < .3 || still() || !V.dt) j.r = 0; else { sliding = true; u = ((u + j.r * T) % T + T) % T }
    const q = u < w2 ? [u - w, -h] : u < w2 + h2 ? [w, u - w2 - h] : u < w2 * 2 + h2 ? [w - (u - w2 - h2), h] : [-w, h - (u - w2 * 2 - h2)], cr = Math.min(8 * n.k, w, h), ax = w - cr, ay = h - cr, sx = Math.sign(q[0]), sy = Math.sign(q[1]); let m = Math.abs(q[0]) >= w - .01 ? [sx, 0] : [0, sy]
    if (Math.abs(q[0]) > ax && Math.abs(q[1]) > ay) { const x = q[0] - sx * ax, y = q[1] - sy * ay, l = Math.hypot(x, y) || 1; m = [x / l, y / l]; q[0] = sx * ax + m[0] * cr; q[1] = sy * ay + m[1] * cr }
    const v = e[key] = [n.s[0] + q[0], n.s[1] + q[1], n.s[2], n.s[3]]; v.m = m; v.n = n; v.cr = cr; v.room = m[0] && m[1] ? [0, 0] : m[0] ? [ay - sx * q[1], ay + sx * q[1]] : [ax + sy * q[0], ax - sy * q[0]]
  }
  const box = n => [n.id, n.s[0], n.s[1], n.cw * n.k / 2, n.ch * n.k / 2, n.hub || n.lead]
  // One card is behind the camera: the line leaves the card in view toward it, off the screen.
  function beyond(e, a, b, behindA, cards) {
    const [n, m] = behindA ? [b, a] : [a, b], p = n.s, q = m.s, t = (61 - p[3]) / (q[3] - p[3]), k = F / 61, v = [cx() + mix(p[4], q[4], t) * k * V.K, V.H / 2 + mix(p[5], q[5], t) * k * V.K, k, 61], j = join(box(n), [m.id, v[0], v[1], 1, 1], cards, null, V.K)
    e.pk = null; pin(n, e, behindA ? 'pb' : 'pa', MID[j[0]]); e[behindA ? 'pa' : 'pb'] = v
  }
  // The shared manager and ops stand above and below the owner: their one line passes beside the owner, not behind.
  const poles = (a, b) => a.solo && b.solo && !a.side && !b.side
  // The pair a line has in the home view. Changing tabs only slides the camera, so it holds on the way too.
  let pairs = { key: '', m: new Map() }
  function homePair(a, b, s) {
    const at = V.K + '|' + V.seatRev; if (pairs.key !== at) pairs = { key: at, m: new Map(), box: {} }
    const B = n => pairs.box[n.id] ||= (() => { const f = homeAt(n.home, n.side), c = cardK(f.k, V.CK, n.G ? discOf(n.G.S).k : 0); return [n.id, f.x * V.K, f.y * V.K, n.w * c / 2, n.h * c / 2, n.hub] })()
    const key = a.id + '>' + b.id; if (!pairs.m.has(key)) pairs.m.set(key, join(B(a), B(b), V.list.filter(n => !n.side || n.side === s).map(B), null, V.K).slice(0, 2)); return pairs.m.get(key)
  }
  // The same on a map of anyone's bots (map-scene.js): all lines together, once per arrangement.
  let tidied = { key: '', m: new Map() }
  function tidyPairs() {
    const seen = [...V.lines()].filter(o => o.want && bots(o.a) && bots(o.b) && Math.max(sa(bots(o.a)), sa(bots(o.b))) > .5 && Math.min(bots(o.a).s[3], bots(o.b).s[3]) > 60), at = [...seen.map(o => o.key + +o.dec), [V.side, V.W, V.H, V.seatRev, V.K.toFixed(4)], ...V.list.map(n => [n.cw, n.ch, n.org ? n.p.map(Math.round) : '', sa(n) < .5])].join('|') // the arrangement, not where the camera is just now
    if (tidied.key !== at && !V.arrived()) return null // told apart where they will stand, not on the way there
    if (tidied.key !== at) tidied = { key: at, m: root.BotMapScene.tidy(V.list.filter(n => n.s[3] > 60).map(n => [...box(n), sa(n) < .5, n.id === 'ME' || n.top || n.low ? 2 : +!!n.lead]), seen, V.K) }
    return tidied.m
  }
  // Lines that leave one side of a card in nearly the same direction would look like one: they part along that side, in the
  // order of where they go. all: [card, side 0-3 (MID), the other card, set(offset -1..1)].
  const FAN = .5, PART = 30
  function fan(all) {
    const by = new Map(); for (const o of all) { const k = o[0].id + o[1]; if (by.has(k)) by.get(k).push(o); else by.set(k, [o]) }
    for (const l of by.values()) {
      if (l.length < 2) continue
      const [n, i] = l[0], [u, v] = MID[i], flat = !u, reach = (flat ? n.cw : n.ch) * n.k / 2 * .82
      for (const o of l) { const x = o[2].s[0] - n.s[0] - u * n.cw * n.k / 2, y = o[2].s[1] - n.s[1] - v * n.ch * n.k / 2; o[4] = Math.atan2(flat ? x : y, Math.max(1, x * u + y * v)) }
      l.sort((a, b) => a[4] - b[4]); let at = 0; const X = l.map((o, j) => at += j ? PART * V.K * Math.max(0, 1 - (o[4] - l[j - 1][4]) / FAN) : 0), f = Math.min(1, reach * 2 / (at || 1))
      l.forEach((o, j) => o[3]((X[j] - at / 2) * f / reach * .82))
    }
  }
  // Which half shows: -1 the left one .. 1 the right one.
  const lean = () => { let n = 0; for (const s in V.shown) n += Math.sign(s) * V.shown[s]; return n }
  function ends() {
    const pages = Object.keys(V.shown).filter(s => +s), tilt = lean()
    sliding = false; const cards = Object.fromEntries(pages.map(s => [s, []])), off = p => p[3] < 60, home = V.atHome()
    for (const n of V.list) { n.seam = []; if (!off(n.s)) for (const s of n.side && !V.all ? [n.side] : pages) cards[s]?.push(box(n)) }
    const rest = home && V.scene ? tidyPairs() : null, parted = V.scene ? [] : null, shift = (i, o) => MID[i][0] ? [MID[i][0], o] : [o, MID[i][1]]
    const tie = (e, a, b, s) => {
      if (off(a.s) || off(b.s)) return void beyond(e, a, b, off(a.s), cards[s])
      let f
      if (rest?.has(e.key)) { f = rest.get(e.key).slice(0, 2); e.pk = f.map(([x, y]) => y === -1 ? 0 : x === 1 ? 1 : y === 1 ? 2 : 3) }
      else if (poles(a, b) && V.scene?.flat) { const x = Math.sign(b.s[0] - a.s[0]) || 1; if (e.px !== 2) { e.px = 2; e.jg = null } f = [[x, .8], [-x, .8]] }
      else if (poles(a, b)) { const y = Math.sign(b.s[1] - a.s[1]) || 1, x = tilt <= 0 ? .8 : -.8; if (e.px !== x) { e.px = x; e.jg = null } f = [[x, y], [x, -y]] }
      else { const q = home && !V.scene ? homePair(a, b, s) : join(box(a), box(b), cards[s], e.pk, V.K); e.pk = q; f = [MID[q[0]], MID[q[1]]]; if (parted) { if (q[0] < 4) parted.push([a, q[0], b, o => { f[0] = shift(q[0], o) }]); if (q[1] < 4) parted.push([b, q[1], a, o => { f[1] = shift(q[1], o) }]) } }
      return f
    }
    const tied = []
    for (const e of V.lines()) {
      const a = bots(e.a), b = bots(e.b); e.pa = e.pb = e.P = e.V = null
      if (!a || !b || e.on < .004 || off(a.s) && off(b.s) || sa(a) < .02 && sa(b) < .02) continue
      tied.push([e, a, b, tie(e, a, b, V.all ? V.side : a.side || b.side || V.side)])
    }
    if (parted) fan(parted)
    for (const [e, a, b, f] of tied) { if (f) { pin(a, e, 'pa', f[0]); pin(b, e, 'pb', f[1]) } e.P = [e.pa, e.pb]; bow(e, rest?.get(e.key)?.[2] || 0); cutTo(e, a, b) }
  }
  // A line that no side of its cards can take past a manager or the owner bows around them: e.C px at its middle, to the left
  // of the way from a to b. It grows and goes little by little. bent(e, u, p, q): the point of the line at u from p to q; e.W: the line in steps.
  function bow(e, to) { e.C = still() || !V.dt || e.C == null ? to : e.C + (to - e.C) * (1 - Math.exp(-9 * V.dt)); if (Math.abs(e.C - to) < .3) e.C = to; else sliding = true; e.W = e.C ? Array.from({ length: 17 }, (_, i) => bent(e, i / 16, e.pa, e.pb)) : null }
  const side = (e, p) => p === e.pa ? e.C : -e.C
  function bent(e, u, p, q) { const o = lerp(p, q, u); if (e.C) { const c = 4 * u * (1 - u) * side(e, p), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; o[0] -= (q[1] - p[1]) / l * c; o[1] += (q[0] - p[0]) / l * c } return o }
  // Where the segment p-q first enters a box (0..1); 1: never.
  function enter(p, q, x, y, w, h) { let a = 0, b = 1; for (const [d, o, c, r] of [[q[0] - p[0], p[0], x, w], [q[1] - p[1], p[1], y, h]]) { if (Math.abs(d) < 1e-6) { if (Math.abs(o - c) > r) return 1; continue } const u = (c - r - o) / d, v = (c + r - o) / d; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)) } return a < b && b > 0 ? a : 1 }
  // A line always reaches both cards. With one card on the side not shown it fades out after STUB and the rest is as
  // faint as that card. One that would run behind the owner ends well before the card: only purple lines touch the owner. D: the ends, the shown one first; cut: where it has faded; vis: how much of the rest shows;
  // V: the part one can see (pressing and hovering use it).
  function cutTo(e, a, b) {
    const x = sa(a), y = sa(b), hi = Math.max(x, y), m = hi ? Math.min(x, y) / hi : 0, l = Math.hypot(e.pa[0] - e.pb[0], e.pa[1] - e.pb[1]) || 1, [p, q] = x >= y ? [e.pa, e.pb] : [e.pb, e.pa]; let t = Math.min(1, STUB * V.K / l)
    if (m < .98) for (const n of V.list) if (((n.solo || n.id === 'ME') && !n.side || V.scene && n.lead && sa(n) > .5 && (e.a === 'ME' || e.b === 'ME')) && n.id !== e.a && n.id !== e.b) t = Math.min(t, enter(p, q, n.s[0], n.s[1], n.cw * n.k / 2 + 7 * V.K, n.ch * n.k / 2 + 7 * V.K) * (n.id === 'ME' ? .5 : 1))
    e.cut = clamp(t, .001, .999); e.vis = m > .98 ? 1 : m; e.al = (e.px ? Math.max(Math.abs(lean()), V.o) : hi) * e.on; e.from = x >= y ? 0 : 1; e.D = [p, q]; e.V = m > .5 ? e.P : e.from ? [lerp(e.pb, e.pa, t), e.pb] : [e.pa, lerp(e.pa, e.pb, t)]
  }
  const seen = (e, u) => u < e.cut ? mix(1, e.vis, u / e.cut) : e.vis
  function along(e, f) { const [a, z] = e.D; if (Math.hypot(a[0] - z[0], a[1] - z[1]) < 1) return f(0, 1); const G = g.createLinearGradient(a[0], a[1], z[0], z[1]); for (const u of e.vis < 1 ? [0, e.cut, 1] : [0, 1]) G.addColorStop(u, f(u, seen(e, u))); return G }

  // ---- One line ----
  const air = k => clamp((k * V.cam.d / D - .62) / .8, 0, 1) // 0 farthest .. 1 front
  const half = k => clamp(k, .55, 1.9) ** 1.55 * 1.12 * KW, thick = w => 1 + Math.log2(1 + w) * .34
  const RIM = { me: (t, h) => Math.min(.8 + t * .45, 1.75) + h * .25, hub: (t, h) => .675 * t + h * .25, grp: (t, h) => .5 * t + h * .25 }
  const halfAt = (e, s) => e.dec ? 1.8 * KW : RIM[e.kind](thick(e.w), 0) * half(s[2] || 1)
  const inkOn = (k, hue, al, lo) => { const d = air(k), c = colors(); return rgba(blend(c.bg, blend(c.fog, hue, mix(lo, 1, d ** .7)), al * mix(lo, 1, d ** .6)), 1) } // mixed into the page: for a card's edge
  const ink = (k, hue, al, lo) => { const d = air(k); return rgba(blend(colors().fog, hue, mix(lo, 1, d ** .7)), clamp(al * mix(lo, 1, d ** .6), 0, 1)) }
  // Clear the place first, then fill it by exactly as much: a crossing gets no darker and shows no ring.
  const wipe = (st, path) => { g.globalCompositeOperation = 'destination-out'; g.fillStyle = st; g.beginPath(); path(); g.fill(); g.globalCompositeOperation = 'source-over' }
  const lay = (er, st, path) => { wipe(er, path); g.globalCompositeOperation = 'lighter'; g.fillStyle = st; g.beginPath(); path(); g.fill(); g.globalCompositeOperation = 'source-over' }
  // A line's end is cut along the card's edge, so it never runs into the card and leaves no gap.
  function foot(p, q, r, o) {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l
    if (!p.m) return [-1, 1].map(k => ({ k, at: [[p[0] - uy * k * r, p[1] + ux * k * r]] }))
    const [mx, my] = p.m, tx = -my, ty = mx, sn = Math.max(.34, ux * mx + uy * my), cs = ux * tx + uy * ty, x = p[0] - mx * .9, y = p[1] - my * .9
    return [-1, 1].map(k => {
      const b = Math.min((r + o) / sn, Math.max(1, p.room[k > 0 ? 0 : 1] + p.cr * .2)), side = (tx * -uy + ty * ux) * k > 0 ? 1 : -1, h = b * Math.max(0, cs * k)
      return { k: side, at: [[x + tx * k * b, y + ty * k * b], [p[0] + ux * h - uy * side * (r + o), p[1] + uy * h + ux * side * (r + o)]] }
    })
  }
  function body(A, Z, ra, rz, o, e) {
    if (e?.C) return bowed(A, Z, ra, rz, o, e)
    const a = foot(A, Z, ra, o), z = foot(Z, A, rz, o), at = (l, k) => (l.find(e => e.k === k) || l[0]).at
    for (const [i, p] of [...at(a, 1), ...at(z, -1).toReversed(), ...at(z, 1), ...at(a, -1).toReversed()].entries()) g[i ? 'lineTo' : 'moveTo'](p[0], p[1])
    g.closePath()
  }
  // The same for a line that bows. to: where its end points.
  function bowed(A, Z, ra, rz, o, e) {
    const l = Math.hypot(Z[0] - A[0], Z[1] - A[1]) || 1, c = 4 * side(e, A), x = -(Z[1] - A[1]) / l * c, y = (Z[0] - A[0]) / l * c, a = foot(A, [Z[0] + x, Z[1] + y], ra, o), z = foot(Z, [A[0] + x, A[1] + y], rz, o), at = (l, k) => (l.find(e => e.k === k) || l[0]).at
    const M = Array.from({ length: 15 }, (_, i) => { const u = (i + 1) / 16, p = bent(e, u, A, Z), r = bent(e, u + .02, A, Z), m = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1, w = mix(ra, rz, u) + o; return [p, -(r[1] - p[1]) / m * w, (r[0] - p[0]) / m * w] }), row = k => M.map(([p, x, y]) => [p[0] + x * k, p[1] + y * k])
    for (const [i, p] of [...at(a, 1), ...row(1), ...at(z, -1).toReversed(), ...at(z, 1), ...row(-1).toReversed(), ...at(a, -1).toReversed()].entries()) g[i ? 'lineTo' : 'moveTo'](p[0], p[1])
    g.closePath()
  }
  // The card's edge takes a little of the line's colour where they meet (not on a working card: its edge is its own).
  const stain = (p, r, c, d) => { if (p.m && d > .3 && !p.n.on) p.n.seam.unshift([(p[0] - p.n.s[0]) / p.n.k + p.n.cw / 2, (p[1] - p.n.s[1]) / p.n.k + p.n.ch / 2, (r + 1) / p.n.k, c]) }
  const seep = (c, d) => d > .99 ? c : c.replace(/rgba?\(([^)]*)\)/, (_, v) => { const q = v.split(','); return `rgba(${q.slice(0, 3)},${((q[3] ?? 1) * clamp((d - .3) / .7, 0, 1)).toFixed(3)})` })
  const halo = (e, al) => { const [a, z] = e.D, l = Math.hypot(a[0] - z[0], a[1] - z[1]); if (l < 1) return 'transparent'; const G = g.createLinearGradient(a[0], a[1], z[0], z[1]), p = Math.min(.45, 26 * V.K / l), q = Math.min(.49, 60 * V.K / l); for (const [t, x] of [[0, 0], [p, 0], [q, 1], [1 - q, 1], [1 - p, 0], [1, 0]]) G.addColorStop(t, `rgba(0,0,0,${(al * x * seen(e, t)).toFixed(3)})`); return G }
  const knot = (p, r) => g.arc(p[0], p[1], r * 1.15 + 1.6 * KW * clamp(p[2], .7, 1.3), 0, TAU)
  const lit = id => !V.focus || V.focus.set.has(id), hot = e => !!V.focus && V.focus.edge(e)
  const dimOf = e => { const a = bots(e.a), b = bots(e.b), f = a.G || b.G ? mix(.25, 1, Math.max(a.G?.fo ?? 0, b.G?.fo ?? 0)) : 1; return (V.focus && !hot(e) ? mix(1, e.dec ? .12 : .22, V.focusA) : 1) * f * e.al }
  function stroke(e) {
    const on = hot(e), hue = trail(hueOf(e)[0], on ? V.focusA : 0), d = dimOf(e), h = on ? V.focusA * .9 : 0, t = thick(e.w), [a, z] = e.D, k = u => mix(a[2], z[2], u)
    const al = mix(e.kind === 'grp' ? .6 : .66, 1, h) * d, lo = e.kind === 'grp' ? .8 : .62, R = [a, z].map(v => RIM[e.kind](t, h) * half(v[2])), path = () => body(a, z, ...R, 0, e)
    wipe(halo(e, .92 * d), () => body(a, z, ...R, 1.5 * KW, e))
    lay(along(e, (u, v) => `rgba(0,0,0,${v.toFixed(3)})`), along(e, (u, v) => ink(k(u), hue, al * v, lo)), path)
    if (a.m) lay('#000', ink(a[2], hue, al, lo), () => knot(a, R[0])); if (z.m && e.vis > .02) lay(`rgba(0,0,0,${e.vis.toFixed(3)})`, ink(z[2], hue, al * e.vis, lo), () => knot(z, R[1]))
    const sm = (p, r, v) => v > .3 && stain(p, r, seep(inkOn(p[2], hue, al / (d || 1), lo), v), v); sm(a, R[0], d); sm(z, R[1], Math.min(d, e.vis))
  }
  // The band cleared around a decision's dots starts where the lines that leave the card beside it have parted.
  function clearFrom(P, Q, card, r) {
    const l = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1, ux = (Q[0] - P[0]) / l, uy = (Q[1] - P[1]) / l; let s = 0
    for (const e of V.edges.values()) {
      if (!e.V || e.a !== card && e.b !== card) continue
      const [p, q] = e.a === card ? [e.pa, e.pb] : [e.pb, e.pa], h = halfAt(e, p); if (Math.hypot(p[0] - P[0], p[1] - P[1]) > r + h + 4) continue
      const m = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, vx = (q[0] - p[0]) / m, vy = (q[1] - p[1]) / m, sin = ux * vx + uy * vy > 0 ? Math.abs(ux * vy - uy * vx) : 1
      s = Math.max(s, 14 * V.K, (r + h + 1 + Math.hypot(p[0] - P[0], p[1] - P[1])) / Math.max(.02, sin))
    }
    return Math.min(s, 96 * V.K, l * .45)
  }
  const dotW = () => 3.2 * KW ** .4
  function bandFor(e) {
    const [A, Z] = e.D, r = dotW() / 2 + 1.8, l = Math.hypot(Z[0] - A[0], Z[1] - A[1]) || 1, ux = (Z[0] - A[0]) / l, uy = (Z[1] - A[1]) / l, x = -uy * r, y = ux * r, [ia, iz] = A === e.pa ? [e.a, e.b] : [e.b, e.a], sa0 = clearFrom(A, Z, ia, r), sz = clearFrom(Z, A, iz, r), a = [A[0] + ux * sa0, A[1] + uy * sa0], z = [Z[0] - ux * sz, Z[1] - uy * sz], d = dimOf(e)
    if (sa0 + sz < l) wipe(along(e, (u, v) => `rgba(0,0,0,${(v * d).toFixed(3)})`), () => {
      if (e.C) { const M = Array.from({ length: 17 }, (_, i) => bent(e, mix(sa0 / l, 1 - sz / l, i / 16), A, Z)); for (const [i, p] of [...M.map(p => [p[0] + x, p[1] + y]), ...M.toReversed().map(p => [p[0] - x, p[1] - y])].entries()) g[i ? 'lineTo' : 'moveTo'](p[0], p[1]); return g.closePath() }
      g.moveTo(a[0] + x, a[1] + y); g.lineTo(z[0] + x, z[1] + y); g.lineTo(z[0] - x, z[1] - y); g.lineTo(a[0] - x, a[1] - y) })
  }
  function drawLines() {
    const o = { grp: 0, hub: 1, me: 5 }, ord = e => e.kind === 'hub' ? bots(e.a).solo && bots(e.b).solo ? 4 : 3 : o[e.kind], z = e => e.P[0][3] + e.P[1][3], q = new Map()
    g = layer; g.setTransform(V.dpr, 0, 0, V.dpr, 0, 0); g.clearRect(0, 0, V.W, V.H)
    for (const e of V.edges.values()) if (e.V) q.set(e, Math.round(dimOf(e) * 50))
    for (const e of [...q.keys()].sort((a, b) => q.get(a) - q.get(b) || (b.vis < .98) - (a.vis < .98) || ord(a) - ord(b) || z(b) - z(a))) stroke(e)
    for (const e of V.asks.values()) if (e.V) bandFor(e)
    g = ground; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(layer.canvas, 0, 0); g.setTransform(V.dpr, 0, 0, V.dpr, 0, 0)
  }
  // A decision that waits for the owner: a dotted purple line with glowing diamonds, bigger where nearer.
  function drawAsks() {
    const c = colors(), dots = trail(c.owner, .6), glow = blend(c.owner, c.fg, .3), w = dotW()
    for (const e of V.asks.values()) {
      if (!e.V) continue
      const [A, Z] = e.D, dim = dimOf(e), l = Math.hypot(Z[0] - A[0], Z[1] - A[1]) || 1, m = Math.max(1, Math.round(l / 150)), gap = l / Math.max(1, Math.round(l / 7)) // dots land on both ends
      g.strokeStyle = along(e, (u, v) => rgba(dots, dim * v)); g.lineWidth = w; g.lineCap = 'round'; g.setLineDash([.01, gap - .01]); g.beginPath(); g.moveTo(A[0], A[1]); if (e.C) for (let i = 1; i <= 32; i++) { const p = bent(e, i / 32, A, Z); g.lineTo(p[0], p[1]) } else g.lineTo(Z[0], Z[1]); g.stroke(); g.setLineDash([])
      for (const [p, v] of [[A, 1], [Z, e.vis]]) if (v > .02) { g.fillStyle = rgba(dots, dim * v); g.beginPath(); knot(p, w / 2); g.fill(); stain(p, w / 2, seep(rgba(blend(c.bg, dots, dim), 1), v), 1) }
      for (let i = 0; i < m; i++) {
        const u = (i + .5) / m, [x, y, k, z] = bent(e, u, A, Z), r = clamp(4 * k, 2.8, 10), v = near(z) * dim * seen(e, u); if (!v) continue
        const H = g.createRadialGradient(x, y, 0, x, y, r * 4); H.addColorStop(0, rgba(c.owner, .75 * v)); H.addColorStop(.4, rgba(c.owner, .28 * v)); H.addColorStop(1, rgba(c.owner, 0)); g.fillStyle = H; g.beginPath(); g.arc(x, y, r * 4, 0, TAU); g.fill()
        g.fillStyle = rgba(glow, v); g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.fill()
      }
    }
  }
  // Messages on their way, as everywhere in the panel (BotState.cometStyle).
  const STEPS = 40
  function drawComets() {
    for (const f of V.comets) {
      const e = f.e, P = e.V && e.P; if (!P || !(f.raw > 0) || f.tail >= 1) continue
      const [hue, tip] = hueOf(e), op = (V.focus && !hot(e) ? mix(1, .16, V.focusA) : 1) * e.al, calm = trail(hue), fwd = f.a === e.a, at = t => bent(e, fwd ? t : 1 - t, P[0], P[1]), sees = t => seen(e, fwd === !e.from ? t : 1 - t), base = Math.min(3.4, TS.traceWidth(e.w))
      g.lineCap = 'butt'
      for (let i = 0; i < STEPS; i++) { const v = (i + 1) / STEPS, a = at(mix(f.tail, f.head, i / STEPS)), b = at(mix(f.tail, f.head, v)), cs = TS.cometStyle(v, base); g.strokeStyle = rgba(blend(calm, hue, cs.mix), cs.alpha * op * sees(mix(f.tail, f.head, v))); g.lineWidth = cs.width; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0] + (b[0] - a[0]) * .04, b[1] + (b[1] - a[1]) * .04); g.stroke() }
      if (f.raw >= 1) continue
      const [x, y] = at(f.head), o = op * sees(f.head); if (o < .01) continue
      const G = g.createRadialGradient(x, y, 0, x, y, HEAD.haloR); G.addColorStop(0, rgba(hue, HEAD.haloAlpha * o)); G.addColorStop(1, rgba(hue, 0)); g.fillStyle = G; g.beginPath(); g.arc(x, y, HEAD.haloR, 0, TAU); g.fill(); g.fillStyle = rgba(tip, HEAD.dotAlpha * o); g.beginPath(); g.arc(x, y, HEAD.dotR, 0, TAU); g.fill()
    }
  }

  // ---- Spheres, glows, dots ----
  // A sphere only says "these belong together": one faint colour and a thin edge.
  function drawSpheres() {
    const t = colors().tint, all = [...V.groups.values()]
    for (const G of all) G.dim = V.focus ? V.focus.grp ? V.focus.grp === G ? 1 : mix(1, .4, V.focusA) : G.m.some(n => n.id === V.focus.id) ? 1 : mix(1, .4, V.focusA) : 1
    for (const G of all.sort((a, b) => b.s[3] - a.s[3])) {
      if (!G.title) continue // one bunch of bots in no group: no circle
      const [x, y, r, z] = G.s; if (z < 100 || x + r < 0 || x - r > V.W || y + r < 0 || y - r > V.H) continue
      const on = V.over === G || V.focus?.grp === G, hue = V.scene ? colors().grey : t[G.side], o = sa(G) * G.fo * clamp((z - 100) / 160, 0, 1) * clamp(1.25 - (z - V.cam.d) / 1500, .62, 1.15) * (V.focus && !on ? mix(1, G.m.some(n => lit(n.id)) ? 1 : .45, V.focusA) : 1)
      if (!V.circles && !on) continue
      g.globalAlpha = clamp(o, 0, 1); g.fillStyle = rgba(hue, on ? .085 : V.scene ? .035 : .05); g.strokeStyle = rgba(hue, on ? .42 : V.scene ? .26 : .2); g.lineWidth = 1; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.stroke()
    }
    g.globalAlpha = 1
  }
  function drawGlows() {
    const c = colors()
    for (const n of V.list) { if (!n.on || n.s[3] < 60 || sa(n) < .01) continue; const v = near(n.s[3]) * n.dim, w = n.cw * n.k, h = n.ch * n.k, hue = runHue(n); g.save(); g.shadowColor = rgba(hue, .85 * v); g.shadowBlur = 38 * n.k ** .5 * V.dpr; g.fillStyle = rgba(hue, .5 * v); g.beginPath(); g.roundRect(n.s[0] - w / 2, n.s[1] - h / 2, w, h, 9 * n.k); g.fill(); g.restore() }
    function runHue(n) { return n.side ? c.line[n.side] : c.mint }
  }
  function drawLeaves() {
    const c = colors()
    for (const n of V.list) { if (sa(n) < .02) continue; for (const l of n.leaves) { if (!l.s) continue; const work = l.kind === 'work', branch = !work && l.knot, p = l.par?.s || n.s; wire(p, l.s, l.on ? trail(n.side ? c.line[n.side] : c.mint) : c.grey, (l.on ? .6 : branch ? .34 : work ? .17 : .2) * n.dim, l.on ? .9 : branch ? .8 : .5) } }
  }
  function drawDots() {
    const c = colors(), pick = V.focus?.leaf
    for (const n of V.list) {
      if (sa(n) < .02) continue
      for (const l of n.leaves) {
        const s = l.s; if (!s) continue
        if (l.kind === 'work') { // a worker at rest: a small bar; near by it unfolds into its card
          const u = l.on ? l.c : V.open(n); l.dot = u < .5; const v = near(s[3]) * n.dim * (1 - u); if (v <= 0) continue
          const r = clamp(2.1 * (s[2] * V.K) ** .8, 1.5, 6)
          if (l.held) { g.strokeStyle = pick === l ? rgba(c.fg, 1) : rgba(c.mint, .8 * v); g.lineWidth = Math.max(1, r * .5); g.beginPath(); g.arc(s[0], s[1], r * 1.2 - g.lineWidth / 2, 0, TAU); g.stroke(); continue } // waits for a command: a ring as large as the dot
          if (l.on) { g.fillStyle = rgba(c.mint, .22 * v); g.beginPath(); g.arc(s[0], s[1], r * 2.1, 0, TAU); g.fill(); g.fillStyle = pick === l ? rgba(c.fg, 1) : rgba(c.mint, v); g.beginPath(); g.arc(s[0], s[1], r * 1.2, 0, TAU); g.fill(); continue }
          g.fillStyle = pick === l ? rgba(c.fg, 1) : rgba(l.bad ? c.bad : c.dot, mix(.62, .95, air(s[2])) * v); g.beginPath(); g.roundRect(s[0] - r * 1.5, s[1] - r * .8, r * 3, r * 1.6, r * .5); g.fill(); continue
        }
        const v = near(s[3]) * n.dim, d = depth(s[2]), r = (l.knot ? 3.4 : 2.5) * Math.pow(s[2] * V.K, .9); if (!v) continue
        if (l.on) { g.fillStyle = rgba(c.mint, .2 * v); g.beginPath(); g.arc(s[0], s[1], r * 2.1, 0, TAU); g.fill() }
        g.fillStyle = l.on ? rgba(c.mint, v * mix(.6, 1, d)) : pick === l ? rgba(c.fg, 1) : rgba(c.dot, mix(.35, .95, d) * v); g.beginPath(); g.arc(s[0], s[1], r, 0, TAU); g.fill()
        const a = clamp((s[2] * V.K - 2.7) / .5, 0, 1); if (!a || s[0] < 0 || s[0] > V.W || s[1] < 0 || s[1] > V.H) continue
        const t = l.name.length > 24 ? l.name.slice(0, 23) + '…' : l.name, left = s[0] < n.s[0]; g.font = '11px ' + FONT; g.textBaseline = 'middle'; g.textAlign = left ? 'right' : 'left'; g.fillStyle = rgba(l.on ? blend(c.mint, c.fg, .45) : blend(c.fg, c.bg, .3), a * v * .9); g.fillText(t, s[0] + (left ? -1 : 1) * (r + 6), s[1]); g.textAlign = 'left'
      }
    }
  }

  // ---- Cards ----
  function stains(n) {
    if (!n.sm) { n.sm = document.createElement('i'); n.sm.className = 'seam'; n.sm.setAttribute('aria-hidden', 'true'); n.el.append(n.sm) }
    if (n.so !== n.on) { n.so = n.on; n.sm.classList.toggle('on', !!n.on) }
    const o = n.on ? 1 : 0, v = n.seam.map(([x, y, r, c]) => `radial-gradient(circle at ${(x + o).toFixed(1)}px ${(y + o).toFixed(1)}px,${c} ${(r * .5).toFixed(1)}px,transparent ${(r * 1.1 + 1).toFixed(1)}px)`).join(); if (n.sv !== v) { n.sv = v; n.sm.style.backgroundImage = v || 'none' }
  }
  // ---- A card pointed at, and those it writes with, get larger ----
  // Whatever its size, a card covers all of the place it has at rest, so what the pointer is on stays under it: it grows where it
  // is until its outer corner meets the circle, then that corner stays and it grows inward. [middle x, y, half width, height, scale]
  const FULL = .82, READ = 7.8 / 14 // READ: a name is 7.8 px high
  function grown(n, t) {
    const w = n.cw / 2, h = n.ch / 2; let [x, y] = n.s; if (t <= n.k) return [x, y, w * n.k, h * n.k, n.k]
    if (n.G && !n.out) { // one that stepped out from under the details may be out of its circle (map-fit.js step)
      const [gx, gy, R] = n.G.s, r = R - 1, X = Math.abs(x - gx) + w * n.k, Y = Math.abs(y - gy) + h * n.k, a = w * w + h * h, b = X * w + Y * h, c = X * X + Y * Y - r * r, u = c < 0 ? (Math.sqrt(b * b - a * c) - b) / a : 0
      t = Math.min(t, Math.max(n.k + u, Math.min(X / w, Y / h) + u)); const more = t - n.k - u // past that it would leave the circle on the other side
      if (more > 0) { x -= (x < gx ? -1 : 1) * w * more; y -= (y < gy ? -1 : 1) * h * more }
    }
    // Nor does it leave the map: at its edge it grows inward too.
    const into = (v, half, rest, end) => { const lo = Math.min(0, rest[0]), hi = Math.max(end, rest[1]); return half * 2 > hi - lo ? v : clamp(v, lo + half, hi - half) }
    return [into(x, w * t, [n.s[0] - w * n.k, n.s[0] + w * n.k], V.W), into(y, h * t, [n.s[1] - h * n.k, n.s[1] + h * n.k], V.H), w * t, h * t, t]
  }
  // How deep two boxes lie on each other; below 0 it is the room between them. Never more than at rest, where a few touch.
  const deep = (a, b) => Math.min(a[2] + b[2] - Math.abs(a[0] - b[0]), a[3] + b[3] - Math.abs(a[1] - b[1]))
  // How large each of them gets: it covers no more of another card, a running worker's card or its group's name than at rest. The one pointed at goes
  // first, the others share the room: so a card gets no smaller when the pointer goes from one of them to it.
  // With details open and nothing pointed at, those of the open bot (V.rest) are large, also over workers' cards; a card pointed at then
  // starts from the size it has there. On a turned map near and far groups lie over each other: a card of another group that touches this one at
  // rest is then no reason to stay small. Where that is not enough to read the name of the one pointed at, it gets as large as READ over other cards:
  // those of other groups behind it first, then nearer ones, then its own group's. Only its group's name and its own workers' cards stay free. T.hides: what it lies on now; map3d.js lets the pointer through to that (letThrough).
  function sizes(now, then = now, by = V.focus, was = V.rest && by && by.id !== V.rest.id ? sizes(now, then, V.rest) : null) {
    const T = new Map(); if (!by) return T
    const all = V.list.filter(n => n.s[3] > 60 && sa(n) > .02), L = all.filter(n => by.set.has(n.id) && !n.form && n.k < FULL); if (!L.length) return T
    const seen = was || !V.rest, W = seen ? then : []
    const first = L.find(n => n.id === by.id)
    for (const n of first ? [first, ...L.filter(o => o !== first)] : L) {
      const rest = grown(n, 0), fixed = [], share = [], add = (to, b, gap, o) => to.push([b, Math.max(-gap, deep(rest, b)) + .01, o]); for (const [b, o] of W) add(fixed, b, 0, o); if (n.G) { const [x, y, hw, h] = fit.titleAt(n.G); add(fixed, [x, y + h / 2, hw, h * .4], 0, n) }
      for (const o of all) { if (o !== n && (o.G === n.G || deep(rest, grown(o, 0)) <= -1)) add(n !== first && o !== first && L.includes(o) ? share : fixed, o === first && T.get(o) || grown(o, 0), 1, o) }
      const free = t => { const q = grown(n, t); return !fixed.some(([b, most]) => deep(q, b) > most) && !share.some(([, most, o]) => deep(q, grown(o, t)) > most) }
      let lo = n === first && was?.get(n)?.[4] || n.k, hi = FULL; if (free(hi)) lo = hi; else if (free(lo)) for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (free(m)) lo = m; else hi = m }
      if (n === first && V.turned()) {
        for (const block of [o => o.G === n.G || o.s[3] < n.s[3], o => o.G === n.G, o => o === n]) { if (lo >= READ) break; const may = t => { const q = grown(n, t); return !fixed.some(([b, most, o]) => block(o) && deep(q, b) > most) }; let hi = READ; if (may(hi)) lo = hi; else for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (may(m)) lo = m; else hi = m } }
        const q = grown(n, lo); T.hides = { n, rest, on: [...seen ? now : [], ...all.map(o => [grown(o, 0), o])].filter(([b, o]) => o !== n && deep(q, b) > 0).map(([b]) => b) }
      }
      T.set(n, grown(n, lo))
    }
    return T
  }
  // The size shown goes to that one little by little, twice as large in .2 s. While the view turns, cards pass each other: then one only
  // gets smaller, and larger again when the view stands or the hand lets go, so none swings between the two. While the hand moves the map aside it keeps its size.
  const PACE = 3.5
  function sizeOf(n, T) {
    const all = V.focusOn && T ? T[4] : n.k, to = n.of !== V.focus ? all : V.held && T ? Math.max(n.k, n.goal) : V.turning ? Math.max(n.k, Math.min(all, n.goal)) : all; n.goal = to; n.of = V.focus
    if (T && V.focusOn) n.up = true; if (!n.up) return n.big = n.k // never larger than at rest: nothing to ease
    const was = Math.max(n.k, n.big ?? 0), s = Math.exp(PACE * V.dt); n.big = still() ? to : clamp(to, was / s, was * s); if (n.big !== to) sliding = true; else if (to === n.k) n.up = false
    return n.big
  }
  // The cards of running workers now: [box, their bot].
  const workCards = () => V.list.filter(n => n.s[3] > 60 && sa(n) > .02).flatMap(n => n.leaves.filter(l => l.kind === 'work' && l.on && l.c && l.s?.[3] > 60).map(l => { const t = workK(true, n.w, n.k0, l.s[2], V.K) * mix(.35, 1, l.c); return [[l.s[0], l.s[1], CARD_W * t / 2, CARD_H * t / 2], n] }))
  // While a card stays pointed at in the same view, a worker that starts or ends changes no size: a card that shrank would move, and its hover
  // card with it, away from the pointer. Until the pointer leaves, the workers' cards count as they were when it came.
  let stood = null
  function standing(now) {
    const n = V.focusOn && V.focus?.id && V.list.find(o => o.id === V.focus.id), view = n && [n.id, V.rest?.id, n.s, n.k, V.cam.yaw, V.cam.pit, V.W, V.H].join()
    if (!n) stood = null; else if (stood?.view !== view) stood = { view, cards: now }
    return stood?.cards || now
  }
  function placeCards() {
    const now = V.focus ? workCards() : [], T = sizes(now, standing(now)); V.hides = T.hides || null
    for (const n of V.list) {
      const up = V.focus && V.focusOn && lit(n.id), [x, y, , , t] = grown(n, sizeOf(n, T.get(n))), v = near(n.s[3]), gone = !v || sa(n) < .02 || n.s[0] < -400 || n.s[0] > V.W + 400 || n.s[1] < -300 || n.s[1] > V.H + 300
      n.t = t; n.at = [x, y]; if (n.zw !== n.cw || n.zh !== n.ch) { n.zw = n.cw; n.zh = n.ch; const own = n.cw === n.w && n.ch === n.h; n.el.style.width = own ? '' : n.cw.toFixed(1) + 'px'; n.el.style.height = own ? '' : n.ch.toFixed(1) + 'px' }
      setv(n.el, !gone); if (gone) { for (const l of n.leaves) if (l.el) setv(l.el, false); continue }
      sett(n.el, `translate(${(x - n.cw * t / 2).toFixed(2)}px,${(y - n.ch * t / 2).toFixed(2)}px) scale(${t.toFixed(4)})`)
      setz(n.el, up ? V.focus.id === n.id ? 4500 : 4000 : 200 + Math.round(3e5 / Math.max(80, n.s[3] - (n.id === 'ME' ? V.close() ? 150 : 2600 : 0)))); const fade = V.focus && !lit(n.id) ? .38 * V.focusA : 0; seto(n.el, v * n.dim / (1 - fade)); if (n.fd !== fade) { n.fd = fade; n.el.classList.toggle('fade', fade > 0); n.el.style.setProperty('--fade', fade.toFixed(2)) }
      const dim = V.focusOn && !lit(n.id); if (n.dm !== dim) { n.dm = dim; n.el.classList.toggle('dim', dim) }
      const air = clamp((V.cam.d + 560 - n.s[3]) / 900, .22, 1), z = (V.focus && lit(n.id) ? mix(air, 1, V.focusA) : air).toFixed(2); if (n.zq !== z) { n.zq = z; n.el.style.setProperty('--z', z) }
      stains(n); for (const l of n.leaves) if (l.kind === 'work') placeWorker(n, l, up)
    }
    if (V.note) placeNote(V.note)
  }
  // The words of a page without bots hang under a card, and that card's neighbours may have workers there. Words that would lie on a
  // worker or a chat at work (its dot and the glow of it, its card, its line) go down until they are clear; with none of them they stay where CSS has them.
  // From the numbers this frame drew; the words are measured only when the card under them has another width.
  function placeNote(e) {
    const n = V.list.find(o => o.el === e.parentNode); if (!n || !(n.t > 0)) return
    if (e.zw !== n.cw) { e.nw = e.offsetWidth; e.nh = e.offsetHeight; if (!e.nw) return; e.zw = n.cw }
    const t = n.t, [x, y] = grown(n, t), hw = e.nw * t / 2, h = e.nh * t, rest = y + n.ch * t / 2 + 16 * t, GAP = 4, seen = V.list.filter(o => sa(o) > .02)
    let top = rest
    if (seen.some(o => o.leaves.some(l => l.s && (l.kind === 'work' || l.on)))) {
      const marks = [] // [x, y, x, y, half width, half height]: a box is a line of no length with a size
      for (const o of seen) for (const l of o.leaves) {
        const s = l.s; if (!s) continue
        const from = l.par?.s || o.s, K = s[2] * V.K; let w, q
        if (l.kind === 'work') {
          const u = l.on ? l.c : V.open(o), c = u ? workK(l.on, o.w, o.k0, s[2], V.K) * mix(.35, 1, u) : 0, r = clamp(2.1 * K ** .8, 1.5, 6) * (l.on ? l.held ? 1.2 : 2.1 : 1.5)
          w = Math.max(r, c * (CARD_W / 2 + 6)); q = Math.max(r, c * (CARD_H / 2 + 6))
        } else w = q = (l.knot ? 3.4 : 2.5) * K ** .9 * (l.on ? 2.1 : 1)
        marks.push([s[0], s[1], s[0], s[1], w, q], [from[0], from[1], s[0], s[1], 1, 1])
      }
      for (const o of seen) if (o !== n) marks.push([o.s[0], o.s[1], o.s[0], o.s[1], o.cw * o.t / 2, o.ch * o.t / 2])
      for (let moved = true; moved;) {
        moved = false
        for (const [ax, ay, bx, by, w, q] of marks) { // the part of it beside the words, from left to right: how high and how low it goes
          const l = x - hw - w - GAP, r = x + hw + w + GAP, dx = bx - ax; if (Math.max(ax, bx) <= l || Math.min(ax, bx) >= r) continue
          const a = dx ? clamp((l - ax) / dx, 0, 1) : 0, b = dx ? clamp((r - ax) / dx, 0, 1) : 1, p = ay + (by - ay) * a, z = ay + (by - ay) * b, low = Math.max(p, z) + q + GAP
          if (low > top + .5 && Math.min(p, z) - q - GAP < top + h) { top = low; moved = true }
        }
      }
    }
    const down = top > rest ? ((top - rest) / t).toFixed(1) + 'px' : ''; if (e.down !== down) { e.down = down; e.style.marginTop = down }
  }
  function placeWorker(n, l, up) {
    const s = l.s, u = l.on ? l.c : V.open(n), v = s ? near(s[3]) * u : 0, gone = !v || sa(n) < .02 || s[0] < -200 || s[0] > V.W + 200 || s[1] < -100 || s[1] > V.H + 100
    if (gone) { if (l.el) setv(l.el, false); return }
    const e = V.workerCard(n, l), t = workK(l.on, n.w, n.k0, s[2], V.K) * mix(.35, 1, u), w = CARD_W * t, lod = (w > 76 || l.on ? 1 : 0) + (w > 118 ? 1 : 0), cls = 'gwk ' + (n.side ? 'of-' + root.BotLayout.NAMES[n.side] + ' ' : '') + 'l' + lod + (l.on ? l.held ? ' on held' : ' on' : l.bad ? ' bad' : '')
    setv(e, true); if (e.cl !== cls) { e.cl = cls; e.className = cls }
    sett(e, `translate(${(s[0] - w / 2).toFixed(2)}px,${(s[1] - CARD_H * t / 2).toFixed(2)}px) scale(${t.toFixed(4)})`); setz(e, (up ? 3600 : 0) + Math.round((l.on ? 9000 : 6000) / Math.max(90, s[3]))); seto(e, v * n.dim); const f = l.on ? 1 : +mix(.5, 1, air(s[2])).toFixed(1); if (e.fz !== f) { e.fz = f; e.style.setProperty('--f', f) }
  }
  function placeTitles() {
    for (const G of V.groups.values()) {
      const [x, y, r, z] = G.s, e = G.el, [, ty0, hw, h, f] = fit.titleAt(G), on = sa(G) > .02 && x > -20 && x < V.W + 20 && Math.max(ty0, 6) < V.H && y + r > 30 && z > 180
      setv(e, on); if (!on) continue
      let ty = Math.max(ty0, 6) // the circle's top is off the screen: the name waits at the edge, above the cards
      if (ty > ty0) for (const n of G.m.slice().sort((a, b) => b.s[1] - b.ch * b.k / 2 - a.s[1] + a.ch * a.k / 2)) { const w = n.cw * n.k / 2, t = n.s[1] - n.ch * n.k / 2; if (n.s[3] > 60 && Math.abs(n.s[0] - x) < w + hw && t < ty + h && n.s[1] + n.ch * n.k / 2 > ty) ty = Math.max(ty0, t - h) }
      sett(e, `translate(${(x - hw).toFixed(1)}px,${ty.toFixed(1)}px) scale(${f.toFixed(3)})`); setz(e, V.focus?.grp === G ? 4600 : 190); seto(e, mix(.7, 1, air(G.k)) * G.dim * G.fo * sa(G))
    }
  }

  // ---- A frame ----
  // Returns true while a line's end still slides along a card.
  function frame() {
    V.B = basis(V.cam.yaw, V.cam.pit); KW = V.K ** .6
    ground.setTransform(V.dpr, 0, 0, V.dpr, 0, 0); ground.clearRect(0, 0, V.W, V.H); g = ground; g.lineCap = g.lineJoin = 'round'
    for (const G of V.groups.values()) { G.s = proj(G.S.p, G.s || []); G.k = G.s[2]; G.s[2] = G.S.R * G.k * V.K; G.own = proj(G.S.p0 || G.S.p, G.own || []); G.own[2] *= (G.S.R0 || G.S.R) * V.K } // own: without its newcomers
    // Close by, perspective spreads and cards would touch: they grow a little less the nearer the camera is.
    const a = V.nearness(), thin = 1 - .22 * a * a * (3 - 2 * a), pw = mix(1.7, .95, a)
    for (const n of V.list) { // n.lk: its size on an open page; one that never stood on one (another project's, a card just made anew) goes by the space alone
      n.s = proj(n.p, n.s || []); n.k = V.o < 1 || !n.lk ? cardK(n.s[2], V.CK, n.G ? n.G.k : 0, pw) * (n.G ? thin : 1) : 0; if (V.o && n.lk) n.k = mix(n.k, n.lk * V.K * (n.s[2] / n.ln) ** pw * (n.G ? thin : 1), V.o); n.dim = (V.focus && !lit(n.id) ? mix(1, .62, V.focusA) : 1) * (n.G?.fo ?? 1) * sa(n)
      for (const l of n.leaves) l.s = l.q ? proj([n.p[0] + l.q[0], n.p[1] + l.q[1], n.p[2] + l.q[2]], l.s || []) : null
    }
    const busy = fit.fit(V.dt), c = colors()
    if (V.scene) root.BotMapScene.drawGround(g, V.scene, { signs: V.signs, al: V.o, K: V.K, list: V.list, shown: s => V.shown[s] ?? 0, proj, colour: s => c.line[s] || c.grey, rgba, blend, fg: c.fg, grey: c.grey, dim: s => V.focus && !V.list.some(n => n.side === s && lit(n.id)) ? mix(1, .4, V.focusA) : 1 })
    else V.signs.clear()
    drawSpheres(); drawGlows(); drawLeaves(); ends(); drawLines(); drawDots()
    g = top; g.setTransform(V.dpr, 0, 0, V.dpr, 0, 0); g.clearRect(0, 0, V.W, V.H); drawAsks(); g = ground
    drawComets(); placeTitles(); placeCards()
    return sliding || busy
  }
  // The list form places the cards itself: take off all a frame has written on them.
  function plain() {
    const off = e => { for (const k of ['transform', 'zIndex', 'opacity', 'visibility', 'width', 'height']) e.style[k] = ''; e.tf = e.zi = e.op = e.vi = undefined }
    for (const n of V.list) { off(n.el); n.el.dataset.step = 0; n.el.classList.remove('mid', 'fade'); n.was = null; n.fd = 0; n.form = n.step = n.zw = undefined; n.el.style.removeProperty('--z'); n.zq = undefined; if (n.sm) { n.sm.style.backgroundImage = 'none'; n.sv = '' } for (const l of n.leaves) if (l.el) setv(l.el, false) }
    for (const G of V.groups.values()) off(G.el)
  }
  const resize = () => { for (const c of [V.ground, V.top, layer.canvas]) { c.width = Math.round(V.W * V.dpr); c.height = Math.round(V.H * V.dpr) } }
  return { frame, resize, plain, nameless: fit.nameless, hueOf, rgba, retheme: () => { C = null } }
}
})(window)
