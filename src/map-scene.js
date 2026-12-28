// The map with everyone on it, whatever the bots are called: takes the places of map-open.js into the space of the map,
// keeps the plans (who stands where) and has a new one worked out a few milliseconds at a time, and draws what only this
// map has: project names, project areas, orbits.
// Reads from: window.BotMapOpen, window.BotMapLayout.
// Provides to map3d.js and map-draw.js: window.BotMapScene { create, createSigns, drawGround, tidy }.
;(root => {
'use strict'
if (!root.BotMapOpen) throw Error('map-open.js is not here') // so this file is asked for again with it (panel-map.js askMapFiles)
const O = root.BotMapOpen, L = root.BotMapLayout, { F, D, YAW, PITCH, basis, back } = L, HOME = basis(YAW, PITCH), TAU = Math.PI * 2, mix = L.mix, clamp = v => Math.min(1, Math.max(0, v))
const SLICE = 7 // ms of working out a plan before the page gets its turn
const toSpace = (x, y, near) => { const d = F / near; return back(HOME, x * d / F, y * d / F, d - D) }
const FONT = '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'

// kept(): the saved plans { sig: plan }, null until they are known; keep(sig, plan): saves one; ready(): a plan that was waited for is here, or never will be.
function create({ kept, keep, ready }) {
  const plans = new Map(), never = new Map(); let job = null, turn = null, from = null, up = '', calm = true, broken = null // never: signature -> the bots no map could be worked out for; up: the shape that shows; calm: the window rests, so its size alone says the shape; broken: a kept plan that cannot be drawn
  const later = new MessageChannel(); later.port1.onmessage = () => turn?.()
  const who = input => JSON.stringify(input.bots), save = (sig, p) => { plans.set(sig, p); try { keep(sig, p) } catch (e) { console.error(e) } } // the map goes on without the saving
  // Works a plan out: one at a time, the newest wish first. The page stays free between the slices. old: the plan that had no room, kept in the new one.
  function work(input, shape, sig, old, urgent) {
    if (job?.sig === sig) { job.urgent ||= urgent; return }
    if (job && !urgent) return
    const mine = job = { sig, urgent, from: kept(), steps: O.solve(input, shape) }
    turn = () => {
      if (job !== mine) return
      const end = performance.now() + (mine.urgent ? SLICE : 2); let s
      do { try { s = mine.steps.next() } catch (e) { console.error(e); s = { done: true } } } while (!s.done && performance.now() <= end)
      if (!s.done) { if (mine.urgent) later.port2.postMessage(0); else setTimeout(() => turn?.(), 30); return }
      job = null
      if (!s.value) never.set(sig, who(input)); else if (mine.from === kept() || !kept()?.[sig]) save(sig, old ? { ...s.value, before: { ...old, before: old.before && { ...old.before, before: undefined } } } : s.value)
      if (mine.urgent) ready()
    }
    if (urgent) later.port2.postMessage(0); else setTimeout(() => turn?.(), 30)
  }
  // The plan for these bots in this shape; null while it is being worked out.
  function plan(input, shape, urgent = true) {
    if (from !== kept()) { from = kept(); plans.clear() } // read again: what was kept goes before what was worked out here
    const sig = O.sigOf(input, shape), old = [plans.get(sig), kept()?.[sig]].find(p => p && p !== broken), extend = p => { try { return O.extend(p, input) } catch { return null } } // a saved plan that is not whole: worked out again
    const earlier = [old?.before?.before, old?.before].find(p => p && O.knows(p, input)) // the bots it had no room for are gone: everyone back to their old place
    let next = earlier && extend(earlier) || old && extend(old)
    if (!next && O.quick(input)) next = O.run(O.solve(input, shape))
    if (!next) { if (never.get(sig) !== who(input)) work(input, shape, sig, old, urgent); return null }
    if (JSON.stringify(next) !== JSON.stringify(old)) save(sig, next); else plans.set(sig, next)
    return next
  }
  // The shape for a map of W x H, and its plan; none before the saved plans are known. While that is worked out, the shape that shows goes on.
  function planFor(input, W, H) { if (!kept()) return null; const shape = O.shapeFor(W, H, calm ? '' : up), p = plan(input, shape) || up && up !== shape && plan(input, up, false) || null; if (p) up = p.shape; return p }
  // What map3d.js measure() needs, as createSeats().place gives it, and look: how each card is seen from the front.
  // zones: bot id -> its circle's key on the map (map-layout.js zoneOf); sides: every side there is; full: how wide the map is without the details beside it, for they only make it smaller.
  function place(input, W, H, zones, sides, full = W) {
    const p = planFor(input, full, H); if (!p) return null
    let q; try { q = O.place(p, W, H, input.bots.map(b => b.id)) } catch (e) { const bad = kept()?.[p.sig]; if (!bad || bad === broken) throw e; console.error(e); broken = bad; plans.delete(p.sig); return place(input, W, H, zones, sides, full) }
    const seats = new Map([['ME', toSpace(q.me.x, q.me.y, 1)]]), look = new Map([['ME', { ...q.me, near: 1, form: 0, k: 0 }]]), spheres = new Map()
    for (const [id, s] of q.seats) { seats.set(id, toSpace(s.x, s.y, s.near)); look.set(id, s); const c = s.circle && q.circles.get(s.circle), z = zones.get(id); if (c && !spheres.has(z)) spheres.set(z, { s: +z.split(':')[0], p: toSpace(c.x, c.y, c.near), R: c.r / c.near }) }
    return { seats, spheres, look, found: [], reach: Object.fromEntries(sides.map(s => [s, p.far])), base: q.base * p.far, w: p.w, h: p.h, shape: p.shape, flat: !!p.flat, names: [...q.titles].map(([id, t]) => ({ id, x: t.x, y: t.y, p: toSpace(t.x, t.y, 1) })), me: q.me, X: q.X, Y: q.Y, rings: input.style === 'orbit' && O.quick(input) ? O.rings(p.shape).map(r => r.map(([x, y, n]) => toSpace(x * q.X / p.far, y * q.Y / p.far, n))) : [] }
  }
  return { place, prepare: (input, full, H) => { if (!job && kept()) plan(input, O.shapeFor(full, H, calm ? '' : up), false) }, anew() { up = ''; calm = true }, moves() { calm = false }, rests() { calm = true }, wants: (full, H) => O.shapeFor(full, H) } // anew: the next map is seen for the first time; moves, rests: the window's size
}

// ---- Under the lines ----
// How large a project's name is drawn, seen K px per unit: [the letters, half its width], in px.
function signSize(g, text, K) { const size = Math.min(17, Math.max(12, 14 * K ** .7)); g.font = `700 ${size.toFixed(1)}px ${FONT}`; return [size, g.measureText(text).width / 2] }
// g: the canvas; s: { names, rings, titles: project id -> { text, side }, areas: is the plane on }; how: { al, K, list, shown, proj, colour, rgba, blend, fg, bg, grey, dim }.
function drawGround(g, s, how) {
  const { al, K, proj, rgba } = how; how.signs.begin(); if (al < .01) return how.signs.end()
  for (const r of s.rings) { g.strokeStyle = rgba(how.grey, .2 * al); g.lineWidth = 1; g.beginPath(); r.forEach((p, i) => { const o = proj(p, []); g[i ? 'lineTo' : 'moveTo'](o[0], o[1]) }); g.closePath(); g.stroke() }
  for (const n of s.names) {
    const t = s.titles.get(n.id), v = t ? how.shown(t.side) * al : 0; if (v < .02) continue
    const o = proj(n.p, []), [size, w] = signSize(g, t.text, K), hue = how.colour(t.side); if (o[3] < 100) continue
    if (s.areas) { const P = outline(how.list.filter(b => b.side === t.side && b.s?.[3] > 100), o, w, K); if (P.length > 2) { g.fillStyle = rgba(hue, .1 * v); g.beginPath(); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); g.fill() } }
    how.signs.put(n.id, t, o, size, v * how.dim(t.side))
  }
  how.signs.end()
}
// A soft outline around all that belongs to a project, as it is seen now.
function outline(cards, name, w, K) {
  const P = [], pad = 16 * K, round = (x, y, r) => { for (let i = 0; i < 24; i++) P.push([x + Math.cos(i * TAU / 24) * r, y + Math.sin(i * TAU / 24) * r]) }, box = (x, y, a, b) => { for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) round(x + u * a, y + v * b, pad) }, seen = new Set()
  box(name[0], name[1], w, 7); for (const n of cards) if (!n.G) box(n.s[0], n.s[1], n.cw * n.k / 2, n.ch * n.k / 2); else if (!seen.has(n.G)) { seen.add(n.G); round(n.G.s[0], n.G.s[1], n.G.s[2] + 7 * K) }
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const side = Q => { const H = []; for (const p of Q) { while (H.length > 1 && (H.at(-1)[0] - H.at(-2)[0]) * (p[1] - H.at(-2)[1]) - (H.at(-1)[1] - H.at(-2)[1]) * (p[0] - H.at(-2)[0]) <= 0) H.pop(); H.push(p) } H.pop(); return H }
  return [...side(P), ...side(P.reverse())]
}
// The project names, over their projects: a press goes to that project's page. host: where they live; press(id).
function createSigns(host, press) {
  const all = new Map(); let seen = new Set()
  return {
    begin() { seen = new Set() },
    put(id, t, o, size, al) {
      let e = all.get(id); if (!e) { all.set(id, e = document.createElement('button')); e.type = 'button'; e.onclick = () => press(id); host.append(e) }
      const cls = 'pn of-' + root.BotLayout.NAMES[t.side]; if (e.className !== cls) e.className = cls; if (e.textContent !== t.text) e.textContent = t.text
      const tip = root.BotState.i18n.t('ui.showOnly', {a:t.text})
      if (e.title !== tip) e.title = tip
      e.hidden = false; e.style.fontSize = size.toFixed(1) + 'px'; e.style.opacity = al.toFixed(3); e.style.transform = `translate(${o[0].toFixed(1)}px,${o[1].toFixed(1)}px) translate(-50%,-50%)`; seen.add(id)
    },
    end() { for (const [id, e] of all) if (!seen.has(id)) e.hidden = true },
    clear() { for (const e of all.values()) e.remove(); all.clear() }
  }
}
// ---- Lines at rest ----
// More ways for a line that no two spots take past a card it must not pass: C gets bowed ones, the flattest that do come cheapest.
// It ends where no larger bow can be among the KEEP cheapest any more.
const STEPS = 12, PARTS = [.025, .05, .09, .14, .2, .28, .4]
function bows(C, P, Q, own, cards, must, K) {
  const ways = [], X = new Float64Array(STEPS + 1), Y = new Float64Array(STEPS + 1), price = b => b * 3 + b * b / 40 / K, first = cards.slice().sort((a, b) => must(b) - must(a)), found = []
  for (const p of P) for (const q of Q) { const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1; ways.push([p, q, dx, dy, l]) }
  const least = Math.min(...ways.map(w => w[4] + w[0].bad + w[1].bad)), short = Math.min(...ways.map(w => w[4]))
  for (const part of PARTS) {
    if (found.length >= KEEP && least + price(part * short) > found.sort((a, b) => a.s - b.s)[KEEP - 1].s) break
    for (const [p, q, dx, dy, l] of ways) for (const bow of [part * l, -part * l]) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, s = l + p.bad + q.bad + price(Math.abs(bow)), ok = true
      for (let i = 0; i <= STEPS; i++) { const u = i / STEPS, c = 4 * u * (1 - u) * bow, x = X[i] = p.x + dx * u - dy / l * c, y = Y[i] = p.y + dy * u + dx / l * c; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      const meets = (c, o, a, z) => { const l = c[1] - c[3] - o, r = c[1] + c[3] + o, t = c[2] - c[4] - o, b = c[2] + c[4] + o; if (r < x0 || l > x1 || b < y0 || t > y1) return false; for (let i = a; i <= z; i++) if (L.segHits(X[i], Y[i], X[i + 1], Y[i + 1], l, t, r, b)) return true; return false }
      for (const c of first) { const m = must(c); if (meets(c, m ? 7 : 3, 0, STEPS - 1)) { if (m) { ok = false; break } s += 260 * K } }
      if (ok && !own.some(c => meets(c, -2, 1, STEPS - 2))) found.push({ p, q, s, bow })
    }
  }
  C.push(...found)
}
// Where each line meets its two cards when the map is seen from the front, all lines together: short, not behind another
// card (a dotted one least of all), and never two so close that they look like one. Once per arrangement, not per frame.
// cards: [id, x, y, half w, half h, hub, unseen, 1 a manager | 2 the owner or a shared bot]; lines: [{ key, a, b, dec }]. Gives Map key -> [spot on a's edge, on b's edge, bow].
// The owner's lines pass no manager, and no line passes the owner or a shared bot: where no two spots allow that, the line bows around them.
const NEAR = 9, KEEP = 36, SPOTS = [0, -.3, .3, -.62, .62], SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]]
function tidy(cards, lines, K) {
  const by = new Map(cards.map(c => [c[0], c])), all = []
  for (const l of lines) {
    const A = by.get(l.a), B = by.get(l.b), C = []; if (!A || !B) continue
    const ends = (c, o, least = .04) => SIDES.flatMap(([u, v]) => { const x = c[1] + u * c[3], y = c[2] + v * c[4], e = Math.hypot(o[1] - x, o[2] - y) || 1, p = ((o[1] - x) * u + (o[2] - y) * v) / e; return p < least ? [] : SPOTS.map(t => ({ f: u ? [u, t] : [t, v], x: u ? x : x + t * c[3], y: u ? y + t * c[4] : y, bad: Math.max(0, .25 - p) * (least < 0 ? 90 : 500) * K + Math.abs(t) * 5 * K })) })
    const mine = l.a === 'ME' || l.b === 'ME', P = ends(A, B), Q = ends(B, A), x0 = Math.min(A[1] - A[3], B[1] - B[3]), x1 = Math.max(A[1] + A[3], B[1] + B[3]), y0 = Math.min(A[2] - A[4], B[2] - B[4]), y1 = Math.max(A[2] + A[4], B[2] + B[4]), way = cards.filter(c => c !== A && c !== B && !c[6] && c[1] + c[3] > x0 && c[1] - c[3] < x1 && c[2] + c[4] > y0 && c[2] - c[4] < y1), must = c => c[7] === 2 || mine && c[7] === 1
    for (const p of P) for (const q of Q) { let s = Math.hypot(p.x - q.x, p.y - q.y) + p.bad + q.bad; for (const c of way) if (L.segHits(p.x, p.y, q.x, q.y, c[1] - c[3] - 3, c[2] - c[4] - 3, c[1] + c[3] + 3, c[2] + c[4] + 3)) s += must(c) ? 9000 : (l.dec ? 420 : 260) * K; C.push({ p, q, s, bow: 0 }) }
    if (C.every(o => o.s >= 9000)) bows(C, ends(A, B, -.6), ends(B, A, -.6), [A, B], cards.filter(c => c !== A && c !== B && !c[6]), must, K)
    if (C.length) { C.sort((a, b) => a.s - b.s); all.push({ l, C: C.slice(0, KEEP), at: C[0] }) }
  }
  // How long two lines run side by side as one.
  const dist = (x, y, o) => { const u = o.q.x - o.p.x, v = o.q.y - o.p.y, t = clamp(((x - o.p.x) * u + (y - o.p.y) * v) / (u * u + v * v || 1)); return Math.hypot(x - o.p.x - u * t, y - o.p.y - v * t) }
  const twin = (a, b) => {
    if (Math.max(a.p.x, a.q.x) + NEAR < Math.min(b.p.x, b.q.x) || Math.max(b.p.x, b.q.x) + NEAR < Math.min(a.p.x, a.q.x) || Math.max(a.p.y, a.q.y) + NEAR < Math.min(b.p.y, b.q.y) || Math.max(b.p.y, b.q.y) + NEAR < Math.min(a.p.y, a.q.y)) return 0
    const l = Math.hypot(a.q.x - a.p.x, a.q.y - a.p.y), n = Math.min(40, Math.ceil(l / 12)); let k = 0; for (let i = 0; i <= n; i++) if (dist(mix(a.p.x, a.q.x, i / n), mix(a.p.y, a.q.y, i / n), b) < NEAR) k++
    return k * l / n
  }
  const cost = (o, c) => { let s = c.s; for (const m of all) if (m !== o) { const t = twin(c, m.at); if (t > 36) s += (120 + t * 3) * K } return s }
  for (let pass = 0; pass < 3; pass++) { let moved = false; for (const o of all) { let best = o.at, bs = cost(o, best); for (const c of o.C) { if (c.s >= bs) break; const s = cost(o, c); if (s < bs - .5) { bs = s; best = c } } if (best !== o.at) { o.at = best; moved = true } } if (!moved) break }
  return new Map(all.map(o => [o.l.key, [o.at.p.f, o.at.q.f, o.at.bow]]))
}
root.BotMapScene = { create, createSigns, drawGround, signSize, tidy }
})(window)
