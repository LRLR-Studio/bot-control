// The bot map: one space with the owner in the middle and the projects around. The shown project is where the camera
// stands, and only its own bots and the shared ones are seen. This file keeps the map's state and moves it: what is on the map (sync), the camera, the pointer,
// wheel and keys, hovering, messages on their way, and the one loop that draws only while something moves.
// Reads from: BotMapLayout (places), BotMapDraw (a frame), hooks of panel.js.
// Provides to panel.js: window.BotMap3D.create(host, hooks) -> { sync, layout, show, approach, whole, step, focus,
// pulse, cover, theme, still, wake, turning, state }.
//
// hooks: still() no motion wanted; hidden() nothing may be drawn; room() the map's height; full() its width without the details beside it; list() narrow: a list of
// cards instead of the space; card(id) a bot's card element; leaves(id) its chats and workers; workerButton(worker)
// HTML of a worker's card; onMove() the view starts to move; onEdge(info|null) and onEdgeClick(info) a line;
// onLand(bot) a message lands on a card; onSide(page) a swipe wants the page beside it; onBlank() empty map pressed; onBot(id) a chat or worker dot pressed.
;(root => {
'use strict'
const L = root.BotMapLayout, { F, D, YAW, PITCH, INNER, clamp, mix, half, basis, rot, back, homeAt, cardK, discOf, homeBox, join, zoneOf } = L
const ink = document.createElement('canvas').getContext('2d')
const TAU = Math.PI * 2, PLACES = root.BotLayout.NAMES
const FLY = 600, TAIL = .68, SLIDE = .55, HIT = 700, SEND = 250          // a message: its flight, its tail, the card's flash
const OPEN = 1.45                                                        // a group this much nearer than at home unfolds its workers
const FLIP = 24, QUIET = 220, REST = 700, FLICK = 2.5, SLOP = { touch: 10 }, DWELL = 120, STILL = 500, FIND_MS = 5, ALL = root.BotLayout.EVERY, EMPTY = { bots: [], edges: [], pages: [{ id: '', side: -1 }] } // ALL: the side of a page that shows every side
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2

function create(host, hooks) {
  host.innerHTML = '<canvas class="g-ground" aria-hidden="true"></canvas><div class="gb"><canvas class="g-top" aria-hidden="true"></canvas></div><div class="gt" hidden></div><div class="gz"><button type="button" data-z="cards" aria-pressed="' + !!hooks.cards?.() + '" title="Show every worker as a card">Worker cards</button><button type="button" data-z="all" title="Show the whole project (Esc)">Fit</button><button type="button" data-z="+" title="Zoom in (+)" aria-label="Zoom in">+</button><button type="button" data-z="-" title="Zoom out (−)" aria-label="Zoom out">−</button></div>'
  const [ground, box, tip, bar] = host.children, topCanvas = box.firstChild
  let frame = L.frameFor(L.BASE_W, L.BASE_H), placed = null // the home view's frame for this size, and the seats found
  let model = EMPTY, seats = L.createSeats(null), shape = L.createShape(null), spots = L.createSpots()
  const scenes = root.BotMapScene.create({ kept: hooks.plans, keep: hooks.keepPlan, ready: () => { if (model.open) { gliding ||= stood; V.unmeasured = true; sized = ''; size() } } }), places = new Map() // places: an open page's own spots for workers and chats, so each page finds its own again
  let page = '', gliding = false // which arrangement is up ('': the seats of createSeats), and are cards on their way from another one
  let stood = false, sized = '' // has this page been drawn; the page and size that places, scale and camera are right for ('': none)
  const still = () => hooks.still(), sides = () => model.pages.map(p => p.side), own = () => parts().filter(s => s !== ALL), pageOf = s => model.pages.find(p => p.side === s)?.id || ''
  const home = s => { const c = back(basis(YAW, PITCH), half(s) * frame.ox, 0, 0); return { x: c[0], y: c[1], z: c[2], d: D, yaw: YAW, pit: PITCH } }
  // ---- What the map remembers. draw.frame reads it; only this file writes it. ----
  const V = {
    ground, top: topCanvas, W: 0, H: 0, K: 1, CK: 1, dpr: 1, dt: 0, vx: 0, side: -1, shown: { 0: 1, '-1': 1 }, cam: home(-1), B: basis(YAW, PITCH), seatRev: 0, opened: [], scene: null, all: false, circles: true, o: 0, b: 1, // scene: the open map's page (map-scene.js), o: how much of its look shows, b: the frame's base, on its way
    bots: new Map(), list: [], groups: new Map(), edges: new Map(), asks: new Map(), comets: [], focus: null, rest: null, focusOn: false, focusA: 0, over: null,
    still, *lines() { yield* V.edges.values(); yield* V.asks.values() },
    nearness: () => Math.max(goalA, clamp((.95 - V.cam.d / turnAt(V.cam.yaw)[1]) / .4, 0, 1)),
    close: () => zoomed(), open: n => n.G ? n.G.un : allCards ? 1 : n.un, turned: () => orbit ? !frontal() : byHand && !ahead(), atHome: () => frontal() && !drag && !gliding && !V.list.some(n => n.moving), planned: () => !!V.scene && frontal(), leans: () => !!V.scene && orbit, column: () => [V.W - covered, V.W - past], fits: () => fitsOn(V.W), arrived: () => Object.keys(to).every(k => to[k] === V.cam[k]) && !gliding && V.o === 1,
    workerCard, signs: root.BotMapScene.createSigns(box, id => hooks.onSide(id))
  }
  const ahead = () => Math.abs(turnTo(YAW) - to.yaw) < .01 && Math.abs(((V.cam.yaw - YAW) % TAU + TAU + Math.PI) % TAU - Math.PI) < .03 && Math.abs(V.cam.pit - PITCH) < .03, frontal = () => orbit && ahead() // ahead: seen from the front, however near
  const draw = root.BotMapDraw(V), to = { ...V.cam }
  let list = false, raf = 0, last = 0, frames = 0, fresh = true
  let byHand = false // turned with the mouse or the keys since the whole view or a group was last asked for
  let orbit = true, tilt = PITCH, goal = null, goalA = 0, allCards = !!hooks.cards?.(), reach = {}, base = 1, covered = 0, past = 0, asideP = null, leant = 0 // orbit: the whole project is in view; covered, past: px of the map from the details' left side on, and from their right side on; asideP: where their bot stood when a hand took it; leant: how far left the map went last
  let aimed = null // on an open page, what the camera went to: () => where it has to be for it now
  let all = [], out = new Set(), splitFor = '', tried = new Map() // everyone, before some newcomers went to a second circle of their group (out: these), what that was worked out for, and the seats tried for it: they are the same at every size
  let near = null // with another layout: the bot whose details are open and that the map stood near, until it stands there again (stay)
  let drag = null, dragEnd = -1e9, quiet = 0, wants = []

  // ---- What is on the map ----
  // Which page shows, for each side how much: 1 the shown one (on the page of all: everyone), the others 0.
  const parts = () => [...new Set([...sides(), ...model.bots.map(b => b.side).filter(Boolean)])], due = o => +(V.side === ALL || o === V.side), settled = () => parts().every(o => Math.abs(V.shown[o] - due(o)) < .02), showAll = () => { for (const o of parts()) V.shown[o] = due(o) }
  // model: { rev, seats, pages: [{ id, side }], side: a page's id, bots: [{ id, key, name, side, grp, title, hub, top, low, free, lead, order, on, wait }], open: null or { input (map-open.js), titles, areas }, circles: are groups' circles drawn, edges: [{ key, a, b, w }] }; the owner is 'ME'.
  function sync(next) {
    const other = next.rev !== model.rev, had = parts().join(), held = document.activeElement?.closest?.('.gb>.c3')?.bot; if (other) { out = new Set(); splitFor = '' } all = next.bots; model = next.open ? next : { ...next, bots: L.overflow(all, out) }
    if (other) anew()
    const at = pageKey(), flip = page !== at; page = at; V.circles = next.circles !== false; if (V.scene && next.open) Object.assign(V.scene, look(next.open))
    if (had !== parts().join()) { const now = parts(); for (const s of Object.keys(V.shown)) if (+s && !now.includes(+s)) delete V.shown[s]; for (const s of now) V.shown[s] ??= 0; turns(); if (!sides().includes(V.side)) { V.side = (model.pages.find(p => p.id === model.side) || model.pages[0]).side; fresh = true } }
    const was = V.list.map(n => n.id + n.side + n.zone).join(), now = model.bots.map(b => b.id + b.side + zoneOf(b)).join()
    const who = was !== now || other; if (flip) { gliding = !fresh && !list; undrag() } else if (who && model.open && stood) gliding = true // another page's arrangement, or one with someone new in it: everyone goes from where they are to their new place, at the pace of the camera
    if (who) roster()
    let renamed = false
    for (const b of model.bots) { const n = V.bots.get(b.id); n.name = b.name; n.on = b.on; if (n.lineOf && n.lineOf !== b.name) renamed = true; if (n.wait !== b.wait) { n.wait = b.wait; n.el.classList.toggle('wait', b.wait) } }
    if (flip || who && model.open) { V.unmeasured = true; size(true) } else if (who || renamed) measure()
    const card = held && V.bots.get(held.id)?.el; if (card && !card.contains(document.activeElement)) { quiet = Math.max(quiet, performance.now() + 50); if (card.vi === false) { card.vi = undefined; card.style.visibility = ''; card.op = card.style.opacity = '0' } card.querySelector('.face')?.focus({ preventScroll: true }) } // its card was made anew or moved in the page: the keyboard stays on it (nothing hidden takes the focus: clear until it has its place)
    setLines(); for (const n of V.list) leavesOf(n)
    want(); show(model.side, fresh); if (list) sideClass(); fresh = false; stay(); kick()
  }
  const undrag = () => { asideP = null; for (const n of V.list) if (n.org) { n.stood = null; if (n !== drag?.n) n.org = null } } // cards put aside by hand go back to their seats; the one in the hand gets its new seat (stand) and stays in the hand
  const pageKey = () => model.open ? model.open.input.view + '|' + model.open.input.style : '', look = o => ({ titles: o.titles, areas: o.areas })
  // Another layout: other seats, places and cards. The map starts over on the same page.
  function anew() {
    if (!orbit && open) near = open
    hover(null); V.comets = []; goal = aimed = V.near = asideP = null; orbit = true; drag = null
    for (const n of V.bots.values()) { for (const l of n.leaves) l.el?.remove(); n.el.remove() } for (const G of V.groups.values()) G.el.remove()
    V.bots = new Map(); V.list = []; V.groups = new Map(); V.edges.clear(); V.asks.clear(); placed = null; fresh = true
    seats = L.createSeats(model.seats); shape = L.createShape(model.seats); spots = L.createSpots(); places.clear(); page = null; V.scene = null; stood = false; scenes.anew(); turns()
  }
  const unseen = e => { if (!list) { e.vi = false; e.style.visibility = 'hidden' } } // a new one has no place until the next frame, or until its plan is worked out (map-draw.js setv shows it)
  // Bots came, left or changed groups. Those that stay keep their node, card and seat.
  function roster() {
    const old = V.bots; V.bots = new Map(); V.list = []
    for (const b of model.bots) {
      let n = old.get(b.id)
      // On another page or with another place, a card is made anew: its look and its tag go by them.
      if (n && (n.side !== b.side || n.hub !== b.hub || n.top !== b.top || n.low !== b.low)) { for (const l of n.leaves) l.el?.remove(); n.el.remove(); n = null }
      if (!n) {
        n = { id: b.id, late: !fresh, v: [0, 0, 0], leaf: new Map(), leaves: [], bunch: new Map(), un: 0, seam: [], arr: null }
        const h = n.el = document.createElement('div'); h.className = 'c3 ' + (b.id === 'ME' ? 'me3' : b.top || b.low ? 'r3 s3' : 'r3'); h.append(hooks.card(b.id)); unseen(h)
      }
      if (n.hub !== b.hub && b.id !== 'ME') { for (const c of ['m3', 'lead']) n.el.classList.toggle(c, !!b.hub); n.el.classList.toggle('r3', !b.hub); n.w = 0 } // a manager beside the owner has a wider card
      Object.assign(n, { name: b.name, key: b.key, side: b.side, grp: b.grp, title: b.title, hub: b.hub, top: b.top, low: b.low, lead: b.lead, order: b.order, zone: zoneOf(b), solo: b.hub || b.top || b.low || b.free, guest: !!model.seats && model.seats.seats?.[b.key]?.[0] !== zoneOf(b) }); n.el.bot = n
      for (const p of ['left', 'right', 'top', 'bottom', 'rest']) n.el.classList.toggle('of-' + p, PLACES[b.side] === p) // a bot of no project has a side on some pages only
      V.bots.set(b.id, n); V.list.push(n)
    }
    for (const [id, n] of old) if (!V.bots.has(id)) { for (const l of n.leaves) l.el?.remove(); n.el.remove() }
    const groups = V.groups; V.groups = new Map()
    for (const n of V.list) if (n.id !== 'ME' && !n.solo) {
      let G = V.groups.get(n.zone)
      if (!G) { G = groups.get(n.zone) || { key: n.zone, side: n.side, grp: n.grp, un: 0, fo: 1, s: [0, 0, 0, 1e9], k: 1 }; G.m = []; if (!G.el) { const e = G.el = document.createElement('button'); e.type = 'button'; e.className = 'gl'; e.grp = G; unseen(e); e.onclick = () => approachGroup(G); e.onfocus = () => hoverGroup(G); e.onblur = () => blur() } G.title = n.title; G.el.hidden = !n.title; if (G.el.textContent !== n.title) { G.el.textContent = n.title; G.el.setAttribute('aria-label', n.title + ' group'); G.el.tw = 0 } V.groups.set(n.zone, G) }
      G.m.push(n)
    }
    for (const [k, G] of groups) if (!V.groups.has(k)) G.el.remove()
    for (const [k, G] of V.groups) G.el.classList.toggle('more', k.endsWith(L.MORE)) // in the list form both circles of a group are one
    // In the page: the owner, the shared bots, then each project's manager and groups. The list form and Tab follow it.
    const order = [...V.list.filter(n => !n.side && !n.G && (n.id === 'ME' || n.solo)).map(n => n.el)]
    for (const s of [0, ...parts()]) { for (const n of V.list) if (n.side === s && (n.hub || n.solo && s)) order.push(n.el); for (const [k, G] of V.groups) if (G.side === s && !(k.endsWith(L.MORE) && V.groups.has(k.slice(0, -1)))) for (const g of [G, V.groups.get(k + L.MORE)]) if (g) order.push(g.el, ...g.m.map(n => n.el)) }
    let at = topCanvas; for (const e of order) { if (at.nextSibling !== e) box.insertBefore(e, at.nextSibling); at = e }
  }
  // A card's own size, and with it every seat. Read once per card: its size never follows its state. Not possible now (no size, no plan yet): size() does it when it is.
  function measure() {
    V.unmeasured = list || !host.offsetWidth || !V.W; if (V.unmeasured) { sized = ''; return }
    for (const n of V.list) if (!n.w || n.id === 'ME') { const s = n.el.style, was = [s.width, s.height, n.el.dataset.step]; s.width = s.height = ''; delete n.el.dataset.step; n.w = n.el.offsetWidth; n.h = n.el.offsetHeight; n.line = 0; [s.width, s.height] = was; if (was[2]) n.el.dataset.step = was[2] } // the whole card's, whatever form it has now
    for (const n of V.list) if (!n.line || n.lineOf !== n.name) { n.lineOf = n.name; const e = n.el.querySelector('.name,.me-t b'), c = getComputedStyle(e); ink.font = `700 14px ${c.fontFamily}`; n.line = Math.ceil(ink.measureText(n.name).width) + 48 } // as one line: icon and name
    if (model.open) return measureOpen()
    split(); V.scene = null; for (const n of V.list) n.cap = 0; spots = places.get('') || spots; places.set('', spots)
    placed = seats.place(V.list.map(asSeat), own())
    for (const n of V.list) { n.G = V.groups.get(n.zone) || null; n.seat = placed.seats.get(n.id) }
    stand()
    const cards = V.list.map(n => { const q = L.inWide(homeBox)(n.seat, n.side, n.w, n.h, placed.spheres.get(n.zone)); return [n.id, q.x, q.y, q.w, q.h, n.hub, n.side] }), by = new Map(cards.map(c => [c[0], c])), lines = []
    for (const e of model.edges) { const a = by.get(e.a), b = by.get(e.b); if (!a || !b || a[6] && b[6] && a[6] !== b[6]) continue; const s = a[6] || b[6]; lines.push([...join(a, b, cards.filter(c => !c[6] || c[6] === (s || sides()[0])), null).slice(2), s]) }
    spots.setWorld(V.list.map(n => ({ id: n.id, side: n.side, zone: n.zone, w: n.w, h: n.h, p: n.seat, title: n.G?.title })), placed.spheres, lines)
    for (const n of V.list) for (const l of n.leaves) l.o = null
  }
  const asSeat = n => ({ id: n.id, key: n.key, side: n.side, grp: n.grp, hub: n.hub, top: n.top, low: n.low, w: n.w, h: n.h, order: n.order })
  // Newcomers stand in their group's circle as long as each shows its name there in the whole view, else the last ones go to a second circle.
  // It goes by the size and by who is there alone, tried on a map of its own. True: some went over, or came back.
  function split() {
    const data = model.seats, late = all.filter(b => data?.spheres?.[zoneOf(b)] && data.seats?.[b.key]?.[0] !== zoneOf(b)); if (!late.length && !out.size) return false
    const who = all.map(b => { const n = V.bots.get(b.id); return [b.id, zoneOf(b), n.w, n.h, n.line] }).join(), now = [V.W, V.H, who].join(); if (now === splitFor) return false
    const resized = splitFor.endsWith(who); if (!resized) tried.clear(); splitFor = now; const was = out, K = V.K, next = new Set(); late.sort((a, b) => was.has(a.id) - was.has(b.id) || a.order - b.order || (a.id < b.id ? -1 : 1)) // who is in the first circle stays there
    for (let full = late.length > 0; full;) {
      full = false; const bots = L.overflow(all, next).map(b => { const n = V.bots.get(b.id); return { ...asSeat({ ...b, w: n.w, h: n.h }), n } }), k0 = [...next].join(), t = tried.get(k0) || { p: L.createSeats(data).place(bots, own()), shape: L.createShape(data) }, r = t.shape.fit(t.p, bots, frame, own()); tried.set(k0, t)
      for (const z of new Set(late.map(zoneOf))) {
        const m = bots.filter(b => zoneOf(b) === z), S = r.spheres.get(z), mine = late.filter(b => zoneOf(b) === z && !next.has(b.id)); if (!mine.length || m.length < 2) continue
        const k = 1 / (r.reach[S.s] || 1), on = (p, R) => { const q = homeAt(p, S.s); return [q.x * V.K, q.y * V.K, R * q.k * V.K, 1e9, q.k] }; V.K = frame.base * k; const G = { s: on(S.p, S.R), own: on(S.p0, S.R0), el: { tw: titleWidth(z) } }
        const M = m.map(b => { const s = on(r.seats.get(b.id), 0); return { id: b.id, w: b.w, h: b.h, line: b.n.line, guest: mine.some(x => x.id === b.id), s, k0: cardK(s[4], cardScale(frame.base, k), G.s[4]) } })
        const n = draw.nameless(G, M).length; if (n) { full = true; for (const b of mine.slice(-Math.ceil(n / 2))) next.add(b.id) }
      }
    }
    V.K = K; if (next.size === was.size && [...next].every(id => was.has(id))) return false
    if (resized) { seats = L.createSeats(data); shape = L.createShape(data) } // as a fresh start at this size has them. Not when somebody came: who is there stays
    out = next; model = { ...model, bots: L.overflow(all, out) }; roster(); return true
  }
  const titleWidth = z => { const e = V.groups.get(z)?.el; return e ? e.tw ||= e.offsetWidth : 0 }
  // The same for an open page: its plan says where everyone stands. Not there yet: the map waits for it as it is (scenes.ready).
  function measureOpen() {
    const o = model.open, q = scenes.place(o.input, V.W, V.H, new Map(V.list.map(n => [n.id, n.zone])), parts(), hooks.full?.()); if (!q) { V.unmeasured = true; sized = ''; return }
    if (stood && V.scene && V.scene.shape !== q.shape) { gliding = true; undrag() }
    placed = q; frame = { ...L.OPEN, w: q.w, h: q.h, base: q.base }; L.setView(frame); V.scene = { ...look(o), shape: q.shape, flat: q.flat, names: q.names, rings: q.rings }
    for (const n of V.list) {
      n.G = V.groups.get(n.zone) || null; n.look = q.look.get(n.id) || null; n.cap = n.look?.form ? n.look.w : 0
      if (n.id === 'ME') n.look.k = Math.min(1, root.BotMapOpen.ME[0] * 2 / (n.w + 10), root.BotMapOpen.ME[1] * 2 / (n.h + 10))
      if (n.look) { n.lk ??= n.look.k; n.ln ??= n.look.near; if (!gliding) { n.lk = n.look.k; n.ln = n.look.near } }
      n.seat = q.seats.get(n.id) || n.home || [half(n.side) * 900, 0, 300]; placed.seats.set(n.id, n.seat) // of another project: unseen, and it stays where it is
    }
    for (const [k, G] of V.groups) if (!q.spheres.has(k)) q.spheres.set(k, G.S ? { ...(G.T || G.S) } : { s: G.side, p: [half(G.side) * 900, 0, 300], R: 100 })
    spots = places.get(page) || L.createSpots(L.OPEN); places.set(page, spots)
    stand(); const on = V.list.filter(n => n.look), box = n => { const [w, h] = n.look.form ? [Math.min(n.line, n.look.w), 34] : [n.w, n.h]; return [w * n.look.k / 2, h * n.look.k / 2, n.look.k] }, cards = on.map(n => [n.id, n.look.x, n.look.y, ...box(n), false]), by = new Map(cards.map(c => [c[0], c])), lines = []
    for (const e of model.edges) { const a = by.get(e.a), b = by.get(e.b); if (a && b) lines.push([...join(a, b, cards, null).slice(2), 0]) }
    const K = q.base / Math.max(1, ...Object.values(q.reach)), signs = q.names.filter(n => o.titles.has(n.id)).map(n => { const w = root.BotMapScene.signSize(ink, o.titles.get(n.id).text, K)[1] / K; return [n.x - w, n.y - 10 / K, n.x + w, n.y + 10 / K] })
    spots.setWorld(on.map(n => ({ id: n.id, side: n.side, zone: n.zone, w: n.w, h: n.h, p: n.seat, title: n.G?.title, box: box(n) })), placed.spheres, lines, { X: q.X, Y: q.Y, K, signs })
    for (const n of V.list) for (const l of n.leaves) l.o = null
  }
  // Everyone to their place in this frame (map-layout.js createShape), workers and chats with them.
  function stand() {
    const r = shape.fit(placed, V.list, frame, own())
    for (const n of V.list) { const p = r.seats.get(n.id); if (n.stood?.join() === p.join()) continue; n.stood = p; if (n.org && !fresh) { if (model.open) { n.home = p.map((v, i) => v + n.home[i] - n.org[i]); if (!n.moving && !gliding) n.p = n.home.slice() } n.org = p.slice(); continue } n.home = p.slice(); if (!n.moving && (!gliding || !n.p)) n.p = p.slice() }
    for (const [k, G] of V.groups) { G.T = r.spheres.get(k); if (!gliding || !G.S) G.S = G.T; else G.S = { ...G.T, p: G.S.p.slice(), R: G.S.R } }
    reach = r.reach; V.seatRev++
  }
  const beside = (n, o) => { if (!frame.t) return o; const p = shape.at(n.zone, n.side, n.seat.map((v, i) => v + o[i])), q = shape.at(n.zone, n.side, n.seat); return p.map((v, i) => v - q[i]) }
  // One line per pair, kept while it lives: a new one fades in, one that ended fades out. on: how much of it shows.
  function setLines() {
    const put = (map, e, dec) => { let o = map.get(e.key); if (!o) map.set(e.key, o = { key: e.key, a: e.a, b: e.b, dec, w: e.w || 0, on: fresh || still() ? 1 : 0 }); const a = V.bots.get(e.a), b = V.bots.get(e.b); o.want = 1; o.tw = e.w || 0; o.kind = e.a === 'ME' || e.b === 'ME' ? 'me' : a.solo || b.solo ? 'hub' : 'grp' }
    for (const e of V.lines()) e.want = 0
    for (const n of V.list) if (n.wait) put(V.asks, { key: ['ME', n.id].sort().join('|'), a: 'ME', b: n.id }, true)
    for (const e of model.edges) if (V.bots.has(e.a) && V.bots.has(e.b) && !V.asks.get(e.key)?.want) put(V.edges, e, false)
    for (const m of [V.edges, V.asks]) for (const [k, e] of m) if (!V.bots.has(e.a) || !V.bots.has(e.b)) m.delete(k)
    V.comets = V.comets.filter(f => V.bots.has(f.a) && V.bots.has(f.b)) // a message on its way goes with its line
  }
  // A bot's chats and workers. Slots work like name tags: who came first keeps its own, a new one takes a free one, and
  // the wide ones near the bot are for running workers. A worker hangs on its chat, else on its bot.
  function leavesOf(n) {
    if (n.id === 'ME') return
    const f = hooks.leaves(n.id), was = n.leaf, now = new Map(), chatKeys = new Set(f.chats.map(c => 'c' + c.key)), used = new Set([...was.values()].filter(l => l.kind === 'chat' && chatKeys.has(l.k)).map(l => l.n))
    const free = (set, s) => { while (set.has(s)) s++; return s }
    for (const c of f.chats) { const k = 'c' + c.key; let l = was.get(k); if (!l) { l = { k, kind: 'chat', n: free(used, 0) }; used.add(l.n) } l.on = c.on; l.name = c.name; l.sub = c.on ? 'Working' : 'Idle'; now.set(k, l) }
    const keys = new Set(f.workers.map(w => 'w' + w.key)), taken = new Map([...was.values()].filter(l => l.kind === 'work' && keys.has(l.k)).map(l => [l.n, l])), hang = new Set()
    for (const w of f.workers) { // running ones first
      const k = 'w' + w.key; let l = was.get(k)
      if (!l) {
        l = { k, kind: 'work', n: free(taken, w.on ? 0 : INNER) }
        if (w.on && l.n >= INNER) { const old = [...taken.values()].find(x => x.n < INNER && !x.on); if (old) { l.n = old.n; old.n = free(taken, INNER); old.o = null; taken.set(old.n, old) } }
        taken.set(l.n, l)
      }
      const p = w.chat == null ? null : now.get('c' + w.chat) || null, sig = w.name + '|' + w.sub + '|' + w.on + '|' + w.held
      l.on = w.on; l.held = w.held; l.bad = w.bad; l.say = w.say || w.sub; l.name = w.name; l.sub = w.sub; l.par = p; if (p) hang.add(p.k); if (l.sig !== sig) { l.sig = sig; const h = hooks.workerButton(w.w); if (l.el && l.html !== h) { l.el.remove(); l.el = null } l.html = h; if (l.el) writeWorker(l) } now.set(k, l)
    }
    for (const k of n.bunch.keys()) if (!chatKeys.has(k)) n.bunch.delete(k)
    for (const k of hang) if (!n.bunch.has(k)) n.bunch.set(k, free(new Set(n.bunch.values()), 0))
    for (const l of now.values()) { const name = l.kind === 'work' ? 'w' + l.n : hang.has(l.k) ? 'g' + n.bunch.get(l.k) : 'c' + l.n; l.knot = hang.has(l.k); if (l.spot !== name) { l.spot = name; l.o = null } }
    for (const [k, l] of was) if (!now.has(k)) l.el?.remove()
    n.leaf = now; n.leaves = [...now.values()]
  }
  // Spots still to be found: running workers of every bot first, then chats, then the workers at rest, bot by bot.
  function want() {
    wants = []; if (V.unmeasured || list) return // asked for again once everyone has a place
    for (const n of V.list) if (!model.open || n.look) for (const l of n.leaves) if (!l.o) wants.push({ l, b: n, id: n.id, name: l.spot, kind: l.kind === 'work' ? 'work' : l.knot ? 'knot' : 'chat', n: l.n, mates: l.knot ? n.leaves.filter(x => x.par === l).map(x => x.spot) : null, rank: l.kind === 'work' ? l.on ? l.n - 300 : l.n : l.knot ? 0 : l.n - 100 })
    wants.sort((a, b) => a.rank - b.rank)
  }
  // A few milliseconds of it per frame, so hundreds of workers never hold the page.
  function findSpots() {
    if (V.unmeasured) return false // the seats are being worked out: want() asks again when they are there
    const end = performance.now() + FIND_MS
    while (wants.length) {
      const w = wants.shift(), p = spots.at(w.id, w.name) || (spots.fill([w]), spots.at(w.id, w.name)); w.l.raw = p || [0, 0, 0]; w.l.o = beside(w.b, w.l.raw)
      if (!w.l.q) w.l.q = w.l.o.slice()
      if (performance.now() > end) break
    }
    return wants.length > 0
  }
  function workerCard(n, l) {
    if (l.el) return l.el
    const t = document.createElement('template'); t.innerHTML = l.html; const b = l.el = t.content.firstChild
    b.removeAttribute('title'); b.innerHTML = '<i></i><b></b><em></em>'; b.leaf = l; l.bot = n; writeWorker(l); box.append(b); return b
  }
  function writeWorker(l) { // a number at the end of a name is what tells two apart: it stays when the name is cut
    const [, q, s] = l.el.children, m = /^(.*\S)\s+(\d+)$/.exec(l.name); q.className = m ? 'no' : ''
    if (m) { const x = document.createElement('span'), y = document.createElement('span'); x.textContent = m[1]; y.textContent = '\u00a0' + m[2]; q.replaceChildren(x, y) } else q.textContent = l.name
    s.textContent = l.sub; l.el.setAttribute('aria-label', l.name + ', ' + l.say)
  }

  // ---- Size ----
  function layout() {
    const was = list; list = !!hooks.list(); host.classList.toggle('flat', list)
    host.style.height = list ? '' : hooks.room() + 'px'
    if (list && !was) { hover(null); letThrough(null); cancelAnimationFrame(raf); raf = 0; draw.plain(); V.comets = []; gliding = stood = false; left = sized && sized + '|' + V.side; sized = ''; for (const n of V.list) if (!n.moving && n.home) n.p = n.home.slice() }
    if (list) { sideClass(); return }
    if (was) reopen()
    size()
  }
  let left = '' // what the map was sized for, and the side it showed, when the list took over
  // Out of the list. Nothing shows until everyone has a place; on another page, side or size than before, the map starts from its whole view.
  function reopen() {
    V.unmeasured = true; hover(null); for (const e of [...V.list, ...V.groups.values()]) unseen(e.el)
    if (sizeNow() + '|' + V.side === left) return
    orbit = true; byHand = false; goal = aimed = V.near = null; tilt = PITCH; to.yaw = YAW; scenes.anew(); V.o = model.open ? 1 : 0; showAll()
    for (const n of V.list) { n.org = null; n.moving = false; n.stood = null }
  }
  const sizeNow = () => [page, host.clientWidth, host.clientHeight, devicePixelRatio || 1].join()
  // The one way to a picture, whatever asked for it (the page opens, comes out of the list, is shown again, has another page or
  // size, or its plan is ready): the size, everyone's place, the scale, the camera, in this order. What stops halfway, because the map has
  // no width or its plan is not there, leaves `sized` empty, so the next call does all of it.
  function size(again = false) { // again: even when nothing changed
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h || list) return
    const now = sizeNow(), d = devicePixelRatio || 1, grew = w !== V.W || h !== V.H || d !== V.dpr, was = frame; if (now === sized && again !== true && !V.unmeasured) return
    if (grew) { asideP = null; V.W = w; V.H = h; V.dpr = d; draw.resize() }
    if (!model.open) frame = L.frameFor(w, h)
    L.setView(frame); const lost = V.unmeasured; sized = ''
    if (grew && model.open && stood) scenes.moves()
    if (lost || grew && (model.open || split())) { measure(); want(); if (grew) rests(); if (V.unmeasured) return }
    base = frame.base; if (!gliding) V.b = base; turns()
    if (!model.open && !lost && placed && ['t', 'q', 'aside', ...frame.t ? ['base'] : []].some(k => frame[k] !== was[k])) { stand(); for (const n of V.list) for (const l of n.leaves) if (l.o) { l.o = beside(n, l.raw); l.q = l.o.slice() } if (!orbit && goal) Object.assign(to, { x: goal.S.p[0], y: goal.S.p[1], z: goal.S.p[2], d: fill(goal) }) }
    if (model.open && !orbit && aimed) Object.assign(to, aimed(here()))
    if (orbit) wide()
    if (!raf && orbit && !gliding) Object.assign(V.cam, to)
    sized = now; if (!fresh) stay(); paint(); kick()
  }
  // While the size changes, the arrangement that shows is favoured, so it does not flip to and fro. Once the size has been still for a
  // moment it alone decides, as for a map opened that way: one more look, and no timer after it.
  let restT = 0
  function rests() { clearTimeout(restT); restT = 0; if (!model.open || !V.scene || V.scene.shape === scenes.wants(hooks.full?.() || V.W, V.H)) return scenes.rests(); restT = setTimeout(() => { restT = 0; scenes.rests(); if (model.open) { V.unmeasured = true; size(true) } }, STILL) }
  // Cards shrink less than the space (K ** .7) until they would touch; from there on, as much as the space.
  // More bots than the frame holds: the whole view shows them all, smaller; close by, everything has its full size.
  function scale() { let a = 0, w = 0; for (const s of parts()) { a += (reach[s] || 1) * V.shown[s]; w += V.shown[s] } const r = w ? w / a : 1, z = mix(r, 1, V.nearness()); V.K = V.b * z; V.CK = cardScale(V.b, z) }
  const cardScale = (b, z) => Math.min(b ** .7, b * 1.07) ** (1 / .7) * z ** (1 / .7)
  function paint() { if (!V.W || !V.list.length || V.unmeasured || list) return false; scale(); frames++; stood = true; const more = draw.frame(); for (const e of V.opened.splice(0)) hooks.onWhole(e); return more } // V.opened: cards that have their whole form again (map-fit.js)

  // ---- The camera ----
  // The whole project at every angle: tilt, distance and aim come from the layout file's seats, so that names
  // are hidden least; without them the camera steps back in the middle of a turn.
  let TURN
  function turns() {
    const plain = s => Array.from({ length: 16 }, (_, i) => [PITCH, D + 500 * Math.sin(i * Math.PI / 16), half(s) * frame.ox * Math.cos(i * TAU / 16), 0]), T = model.open ? null : model.seats
    TURN = Object.fromEntries(sides().map(s => { const a = T?.turn?.[s] || plain(s), b = T?.tallTurn?.[s] || plain(s), at = i => frame.t ? a[i].map((v, j) => mix(v, b[i][j] * (j === 3 ? frame.q : 1), frame.t)) : a[i]; return [s, [...a.map((_, i) => [i * 22.5, ...(i ? at(i) : [PITCH, D, half(s) * frame.ox, 0])]), [360, PITCH, D, half(s) * frame.ox, 0]]] }))
  }
  turns()
  function turnAt(yaw) {
    const T = TURN[V.side], a = ((yaw - YAW) / TAU * 360 % 360 + 360) % 360; let i = 0; while (T[i + 1][0] < a) i++
    const p = T[i], q = T[i + 1], u = (a - p[0]) / (q[0] - p[0]), t = !i ? Math.sin(Math.PI / 2 * u) : i === T.length - 2 ? 1 - Math.cos(Math.PI / 2 * u) : (1 - Math.cos(Math.PI * u)) / 2
    return [1, 2, 3, 4].map(j => mix(p[j], q[j], t))
  }
  const turnTo = y => y + Math.round((to.yaw - y) / TAU) * TAU, zoomed = () => V.cam.d < turnAt(V.cam.yaw)[1] * (goal && !orbit ? .97 : .82)
  function wide() { if (!orbit) { to.pit = tilt; return } const [p, d, x, y] = turnAt(to.yaw); to.d = d; to.pit = clamp(tilt - PITCH + p, -1.2, 1.3); const c = back(basis(to.yaw, to.pit), x, y, 0); to.x = c[0]; to.y = c[1]; to.z = c[2] }
  const moved = () => { clearTimeout(lineT); lineT = 0; hooks.onMove(); if (lineOn) setLine(null) }
  function whole() { // the whole of the shown project, from the front
    if (list) return
    moved(); asideP = null; for (const n of V.list) if (n.org) { n.home = n.org; n.org = null; n.moving = true }
    orbit = true; byHand = false; goal = aimed = V.near = null; tilt = PITCH; const v = home(V.side); v.yaw = turnTo(v.yaw); Object.assign(to, v); lit(); jump(); kick()
  }
  // Is it the view it starts with: angle, place, size, and every card on its seat?
  const front = () => orbit && Math.abs(turnTo(YAW) - to.yaw) < 1e-6 && Math.abs(to.pit - PITCH) < 1e-6 && !V.list.some(n => n.org)
  // Grabbed on its way somewhere: it stops where it is and follows the hand. (Not on its way to the other project.)
  function grab() {
    if (gliding || !settled() || Object.keys(to).every(k => to[k] === V.cam[k])) return null
    const was = { to: { ...to }, orbit, goal, aimed, tilt }; Object.assign(to, V.cam); tilt = to.pit; aimed = null
    if (orbit) { const [, d, x, y] = turnAt(to.yaw), c = back(basis(to.yaw, to.pit), x, y, 0); orbit = Math.abs(to.d - d) < 20 && Math.hypot(to.x - c[0], to.y - c[1], to.z - c[2]) < 20; if (orbit) tilt = to.pit - turnAt(to.yaw)[0] + PITCH }
    return was
  }
  const jump = () => { if (still()) { Object.assign(V.cam, to); showAll() } }
  // The page to show. The camera slides over; lines stay on both of their cards all the way.
  function show(side, now = false) {
    const s = (model.pages.find(p => p.id === side) || model.pages[0]).side, was = V.side; if (s === V.side && !now) return
    const flip = s !== V.side; V.side = s; V.all = s === ALL; sideClass()
    if (list) { if (flip && !still() && !now) box.animate([{ transform: `translateX(${(sides().indexOf(s) < sides().indexOf(was) ? -1 : 1) * 28}px)`, opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' }); return }
    if (flip || now) whole()
    if (now) { Object.assign(V.cam, to); showAll(); if (!still() && !hooks.hidden()) { V.cam.yaw += .55; V.cam.d *= 1.12 } } // once, as the page opens
  }
  function sideClass() { for (const o of [...V.list, ...V.groups.values()]) { const off = list && !!o.side && !due(o.side); if (o.off !== off) { o.off = off; o.el.classList.toggle('off', off) } if (o.m) o.el.tabIndex = list ? -1 : 0 } }
  function go(spot, G, who) { moved(); hover(null); orbit = byHand = false; goal = G || null; aimed = spot; V.near = null; const v = spot(here()), [y, p] = G ? face(G, v, who) : [YAW, PITCH]; v.yaw = turnTo(y); v.pit = tilt = p; Object.assign(to, v); jump(); kick() }
  // Where things are: now, or (sees) on a map of another width.
  const here = () => ({ T: G => G.T, home: n => n.home, base, W: V.W }), fill = (G, m = here()) => Math.max(400, m.T(G).R * F * m.base / (Math.min(V.H, m.W) * .475))
  // Another layout, and the map stood near the bot whose details are open: it stands there from the first frame on.
  function stay() {
    if (!near || V.unmeasured || list) return
    const id = near; near = null; if (id !== open) return
    approach(id); if (!orbit) { Object.assign(V.cam, to); lit() }
  }
  function approachGroup(G) { if (list || !G.S) return; go(m => { const [x, y, z] = m.T(G).p; return { x, y, z, d: fill(G, m) } }, G); lit() }
  function approach(id) {
    const n = V.bots.get(id); if (!n || list || !n.home || V.unmeasured) return
    if (n.side && !due(n.side)) return
    const at = () => V.bots.get(id) || n
    if (!n.G) { go(m => { const p = m.home(at()); return { x: p[0], y: p[1], z: p[2], d: 560 } }); V.near = id; return }
    go(m => { const b = at(), G = b.G || n.G, d = fill(G, m), c = m.home(b).map((v, i) => mix(m.T(G).p[i], v, .35)); return { x: c[0], y: c[1], z: c[2], d: Math.min(d, Math.max(400, d * .9)) } }, n.G, n)
  }
  const sizeOn = w => Math.min(w / frame.w, V.H / frame.h), fitsOn = w => Math.min(1, sizeOn(w) / .96) // an open map w px wide against its shape; .96: from there on a shape counts as full (map-open.js shapeFor)
  const far = () => Math.max(1, ...Object.values(reach)) // how much farther than its shape an open map is seen from
  // The details lie over the right of an open map seen whole: how far the whole map goes left so that their bot's card is clear of them. Nothing for one that is,
  // on either side of them. A card in the hand, and one just put aside, does not pull the map along: it counts where it stood before.
  // From the front a card is as its place says. In a turned map its circle gives it another form and place, so what was drawn counts.
  function lean() {
    const n = covered && model.open && V.bots.get(V.asideId); if (!n?.look || !n.home || n.side && !due(n.side)) return 0
    const clear = (l, r) => r > V.W - covered && (l < V.W - past || r > V.W) ? r + 14 - V.W + covered : 0
    if (!frontal() && n.s?.[3] > 60 && stood) { if (!asideP) { const x = n.s[0] - V.vx, w = n.cw * (n.form ? n.k : Math.max(n.k, .82)) / 2; leant = clear(x - w, x + w) } return leant }
    const p = asideP || n.home, q = rot(basis(to.yaw, to.pit), p[0] - to.x, p[1] - to.y, p[2] - to.z), K = base / far(), w = (n.look.form ? Math.min(n.w, n.line, n.look.w) : n.w) * n.look.k / 2, x = q[0] * F / Math.max(30, q[2] + to.d)
    return leant = clear(V.W / 2 + (x - w) * K, V.W / 2 + (x + w) * K)
  }
  // Will this card be wholly in view, seen as near as now, on an open map w px wide with the details from `over` px before its right end to `past` px before it?
  function clearOn(n, w, over, past) {
    const q = scenes.place(model.open.input, w, V.H, new Map(V.list.map(o => [o.id, o.zone])), parts(), hooks.full?.()); if (!q || !n.look || !n.home) return true
    const m = { T: G => q.spheres.get(G.key) || G.T, home: o => o.org ? o.home : q.seats.get(o.id) || o.home, base: q.base, W: w }, v = aimed && w !== V.W ? { ...to, ...aimed(m) } : to, r = rot(basis(to.yaw, to.pit), ...m.home(n).map((c, i) => c - [v.x, v.y, v.z][i])), z = r[2] + v.d, k = F / Math.max(30, z)
    const K = q.base * mix(1 / far(), 1, Math.max(goalA, clamp((.95 - v.d / turnAt(to.yaw)[1]) / .4, 0, 1))), s = n.k * K * k / V.K / n.s[2] / 2, x = w / 2 - over / 2 + r[0] * k * K, y = V.H / 2 + r[1] * k * K
    return z > 100 && n.dim > .5 && x - n.cw * s >= 0 && x + n.cw * s <= (x - n.cw * s >= w - past ? w : w - over) && y - n.ch * s >= 0 && y + n.ch * s <= V.H
  }
  // From which way to look at a group: turned at most a little from the front, where names and running workers are hidden least.
  function face(G, v, who) {
    let best = [YAW, PITCH], bs = 1e9; const c = [v.x, v.y, v.z]
    for (const dy of [0, .1, -.1, .2, -.2, .3, -.3, .4, -.4, .5, -.5]) for (const dp of [0, .1, -.1, .2, -.2, .3, .4]) {
      const b = basis(YAW + dy, PITCH + dp), at = p => { const q = rot(b, p[0] - c[0], p[1] - c[1], p[2] - c[2]), z = Math.max(80, q[2] + v.d), k = F / z; return [q[0] * k * base, q[1] * k * base, z, k] }, k0 = at(G.S.p)[3], R = []
      for (const n of G.m) {
        const q = at(n.home), t = cardK(q[3], base, k0, .95) * .78; R.push([q[0] - n.w * t / 2, q[1] - n.h * t / 2, q[0] + n.w * t / 2, q[1] + n.h * t / 2, q[2], n === who ? 3 : 1, .85])
        for (const l of n.leaves) if (l.on && l.kind === 'work' && l.o) { const e = at(n.home.map((x, i) => x + l.o[i])), u = L.workK(true, n.w, t, e[3], base); R.push([e[0] - L.CARD_W * u / 2, e[1] - L.CARD_H * u / 2, e[0] + L.CARD_W * u / 2, e[1] + L.CARD_H * u / 2, 1e5 + e[2], .8, 1]) }
      }
      let s = (Math.abs(dy) + Math.abs(dp)) * .3
      for (const r of R) { const h = (r[3] - r[1]) * r[6]; let m = 0; for (const q of R) if (q !== r && q[4] < r[4]) m += Math.max(0, Math.min(r[2], q[2]) - Math.max(r[0], q[0])) * Math.max(0, Math.min(r[1] + h, q[3]) - Math.max(r[1], q[1])); s += Math.min(1, m / h / (r[2] - r[0])) * r[5] + Math.max(0, Math.abs(r[0] + r[2]) / 2 + (r[2] - r[0]) / 2 - V.W / 2 + 8, Math.abs(r[1] + r[3]) / 2 + (r[3] - r[1]) / 2 - V.H / 2 + 8) * .05 }
      if (s < bs) { bs = s; best = [YAW + dy, PITCH + dp] }
    }
    return best
  }
  const mid = () => V.W / 2 + V.vx
  // Toward what the pointer is on: it stays under the pointer, what is before it goes by.
  function zoomAt(x, y, f, p) {
    if (list) return
    const b = basis(to.yaw, to.pit); let q; if (p) { q = rot(b, p[0] - to.x, p[1] - to.y, p[2] - to.z); q[2] += to.d } else q = [(x - mid()) * to.d / F / V.K, (y - V.H / 2) * to.d / F / V.K, to.d]
    const z = q[2]; if (z < 60) return
    f = f > 1 ? Math.max(1, Math.min(f, z / 300)) : Math.max(f, z / 2600); if (f === 1) return
    if (f < 1 && to.d / f >= turnAt(to.yaw)[1]) { if (!orbit) whole(); return } // as far out as the whole view: that is what it becomes
    const m = 1 - 1 / f, v = back(b, q[0] * m, q[1] * m, q[2] * m + z / f - to.d); to.x += v[0]; to.y += v[1]; to.z += v[2]; to.d = z / f; orbit = false; aimed = null; edge(); jump(); kick()
  }
  function pan(dx, dy, now) { const v = back(basis(to.yaw, to.pit), -dx * to.d / F / V.K, -dy * to.d / F / V.K, 0); to.x += v[0]; to.y += v[1]; to.z += v[2]; edge(); if (now) for (const k of ['x', 'y', 'z']) V.cam[k] = to[k]; orbit = false; aimed = null; jump(); kick() }
  const edgeY = () => mix(420, frame.h * frame.q * .62, frame.t)
  const edge = () => { const r = Math.max(1, ...Object.values(reach)); to.x = clamp(to.x, -1900 * r, 1900 * r); to.y = clamp(to.y, -edgeY() * r, edgeY() * r); to.z = clamp(to.z, -1500, 1500) }
  // Arrow keys: turn the whole view, or move about when near.
  function step(dx, dy) { if (list) return false; moved(); if (orbit && dx) { byHand = true; to.yaw -= dx * TAU / 16; wide(); jump() } else if (!orbit) pan(-dx * 60, -dy * 60); else return false; kick(); return true }

  // ---- The loop: runs while something moves, then stops ----
  const kick = () => { if (!raf && !list && !hooks.hidden() && V.W) { last = performance.now(); raf = requestAnimationFrame(tick) } }
  function tick(now) {
    raf = 0; if (hooks.hidden() || list) return
    const dt = Math.min(.05, Math.max(0, now - last) / 1000), quick = still(); last = now; let busy = false
    const near = (o, k, v, s, eps) => { const d = v - o[k]; if (!d) return; if (Math.abs(d) < eps || quick) { o[k] = v; return } o[k] += d * (1 - Math.exp(-s * dt)); busy = true }
    const glide = (o, k, v, t) => { const d = v - o[k]; if (!d) return; o[k] = quick ? v : d > 0 ? Math.min(v, o[k] + dt / t) : Math.max(v, o[k] - dt / t); busy = true }
    const { cam } = V
    for (const k of ['x', 'y', 'z', 'd']) near(cam, k, to[k], 5.5, .05)
    near(cam, 'yaw', to.yaw, drag ? 14 : 5.5, .0004); near(cam, 'pit', to.pit, drag ? 14 : 5.5, .0004); near(V, 'vx', orbit ? -lean() : -covered / 2, 5.5, .3)
    for (const s of parts()) near(V.shown, s, due(s), 6.5, .004)
    near(V, 'o', V.scene ? 1 : 0, 5.5, .004); if (gliding && !V.unmeasured) glideOn(near) // while a plan is worked out everyone waits
    glide(V, 'focusA', V.focusOn ? 1 : 0, .16); if (!V.focusOn && !V.focusA) V.focus = null
    const close = zoomed(); glide({ get a() { return goalA }, set a(v) { goalA = v } }, 'a', goal && !orbit && close ? 1 : 0, .4)
    for (const e of V.lines()) { near(e, 'w', e.tw, 5, .01); glide(e, 'on', e.want, .3); if (!e.want && !e.on) (e.dec ? V.asks : V.edges).delete(e.key) }
    if (findSpots()) busy = true
    for (const n of V.list) for (const l of n.leaves) if (l.o && l.q !== l.o) for (let i = 0; i < 3; i++) near(l.q, i, l.o[i], 5, .05)
    // A group the reader came close to unfolds its workers; the others step back.
    const b = basis(cam.yaw, cam.pit), depthOf = G => Math.max(80, rot(b, G.S.p[0] - cam.x, G.S.p[1] - cam.y, G.S.p[2] - cam.z)[2] + cam.d), off = G => Math.hypot(G.s[0] - mid(), G.s[1] - V.H / 2); let front = null
    if (!V.unmeasured) for (const G of V.groups.values()) { const o = F / depthOf(G) / homeAt(G.S.p, G.S.s).k > OPEN && close; glide(G, 'un', allCards || o ? 1 : 0, .22); if (o && !allCards && V.shown[G.side] > .5 && off(G) < G.s[2] * .75 && (!front || off(G) < off(front))) front = G }
    for (const G of V.groups.values()) glide(G, 'fo', !front || front === G ? 1 : .16, .42)
    for (const n of V.list) if (n.solo) n.un = cam.d < 700 && n.s?.[3] < 700 ? 1 : 0
    // A card let go after a drag, or after the whole view was asked for, springs to its place.
    for (const n of V.list) { if (!n.moving || n === drag?.n) continue; let m = 0; for (let i = 0; i < 3; i++) { n.v[i] += ((n.home[i] - n.p[i]) * 90 - n.v[i] * 15) * dt; n.p[i] += n.v[i] * dt; m = Math.max(m, Math.abs(n.home[i] - n.p[i]), Math.abs(n.v[i]) * .05) } if (m > .05 && !quick) busy = true; else { n.moving = false; n.p = n.home.slice(); n.v = [0, 0, 0] } }
    const landed = []; if (stepComets(now, landed)) busy = true
    for (const id of landed) hooks.onLand(id) // before the frame is drawn: the card changes in the frame its line lands
    V.held = !!drag?.on && drag.mode === 'pan'; V.turning = !!drag?.on && drag.mode === 'turn' || Math.abs(to.yaw - cam.yaw) + Math.abs(to.pit - cam.pit) > .01; V.dt = dt; const sliding = paint(); if (through.size) letThrough(); V.dt = 0; if (covered && orbit && Math.abs(lean() + V.vx) > .3) busy = true // a turned map: what was drawn just now says how far it goes
    flying = busy && !orbit || gliding || !settled()
    if ((busy || sliding) && !raf) raf = requestAnimationFrame(tick)
  }
  let flying = false
  // Everyone on the way from one page's arrangement to another's, and the size of things with them.
  function glideOn(near) {
    near(V, 'b', base, 5.5, .0005); let left = V.b !== base || V.o !== (V.scene ? 1 : 0)
    for (const n of V.list) { if (!n.moving) for (let i = 0; i < 3; i++) near(n.p, i, n.home[i], 5.5, .05); if (n.look) { near(n, 'lk', n.look.k, 5.5, .0005); near(n, 'ln', n.look.near, 5.5, .0005) } if (n.p.some((v, i) => v !== n.home[i]) || n.look && (n.lk !== n.look.k || n.ln !== n.look.near)) left = true }
    for (const G of V.groups.values()) if (G.S !== G.T) { for (let i = 0; i < 3; i++) near(G.S.p, i, G.T.p[i], 5.5, .05); near(G.S, 'R', G.T.R, 5.5, .05); if (G.S.R === G.T.R && G.S.p.every((v, i) => v === G.T.p[i])) G.S = G.T; else left = true }
    if (!left && settled()) { gliding = false; V.seatRev++ }
  }

  // ---- Hovering ----
  // What stays strong while the rest steps back. panel.js decides it (focus); a chat, a worker dot and a group are
  // known only here.
  function hover(f, now = false) { // now: also while the hand moves something
    if (drag?.on && !now) return
    if (!f) { if (V.focusOn) { V.focusOn = false; tip.hidden = true; badges(null); kick() } return }
    if (V.focusOn && V.focus?.sig === f.sig) return
    V.focus = f; V.focusOn = true; tip.hidden = !f.leaf; if (f.leaf) leafTip(f); badges(f.steps); kick()
  }
  function botFocus(n, leaf = null) { const set = new Set([n.id]); for (const e of V.lines()) if (e.want) { if (e.a === n.id) set.add(e.b); if (e.b === n.id) set.add(e.a) } return { sig: [n.id, leaf?.k || '', ...[...set].sort()].join('|'), id: n.id, set, leaf, edge: e => e.a === n.id || e.b === n.id } }
  // f: a bot id, { bots, edges, steps }, or null. open: the bot whose details are open; what is large for it at rest is V.rest.
  let asked = null, open = null
  function focus(f, by = open) {
    asked = f || null; open = by; V.rest = by && V.bots.has(by) ? botFocus(V.bots.get(by)) : null
    if (drag?.on && drag.mode !== 'card') return hover(V.rest, true) // the hand turns or moves the map: only the open details light up, also when their bot goes or others come to belong to it
    if (!f) return V.focus?.leaf || V.focus?.grp ? undefined : hover(null)
    if (typeof f === 'string') { const n = V.bots.get(f); return n ? hover(botFocus(n)) : hover(null) }
    const ks = new Set(f.edges || []), set = new Set(f.bots || []); hover({ sig: [...ks, '', ...set, JSON.stringify(f.steps || 0)].join(), id: null, set, steps: f.steps, edge: e => ks.has(e.key) })
  }
  const blur = () => asked ? focus(asked) : hover(null)
  const lit = () => open ? focus(open) : hover(null) // the view was changed by hand and nothing is pointed at now: what the open details light up stays
  function hoverGroup(G) { const set = new Set(G.m.map(n => n.id)); hover({ sig: 'g' + G.key, id: null, grp: G, set, edge: e => set.has(e.a) && set.has(e.b) }) }
  function badges(steps) { for (const n of V.list) { const v = steps?.[n.id]; if (v == null) { if (n.badge) { n.badge.remove(); n.badge = null } continue } if (!n.badge) { n.badge = document.createElement('span'); n.badge.className = 'step-num'; n.badge.setAttribute('aria-hidden', 'true'); n.el.append(n.badge) } n.badge.textContent = v } }
  function leafTip({ id, leaf }) { tip.innerHTML = '<b></b><span></span>'; tip.firstChild.textContent = leaf.name; tip.lastChild.textContent = V.bots.get(id).name + ' · ' + (leaf.kind === 'chat' ? 'Chat' : 'Worker') + ' · ' + leaf.sub; tip.style.transform = `translate(${Math.max(6, Math.min(V.W - tip.offsetWidth - 6, leaf.s[0] + 12))}px,${Math.min(V.H - 56, leaf.s[1] + 10)}px)` }
  // A line says who and how much after a moment on it, so passing over one shows nothing.
  let lineT = 0, lineAtP = null, lineOn = null
  function setLine(e, x, y) { lineOn = e; const r = host.getBoundingClientRect(), m = host.offsetParent.getBoundingClientRect(); hooks.onEdge(e ? { key: e.key, a: e.a, b: e.b, decision: !!e.dec, x: x + r.left - m.left, y: y + r.top - m.top, inMapview: true } : null) }
  function overLine(e, x, y) {
    host.style.cursor = e ? 'pointer' : ''; lineAtP = e && [e, x, y]
    if (!e) { clearTimeout(lineT); lineT = 0; if (lineOn) setLine(null); return }
    if (lineOn) return setLine(e, x, y)
    if (!lineT) lineT = setTimeout(() => { lineT = 0; if (lineAtP && !drag) setLine(...lineAtP) }, DWELL)
  }
  function lineAt(x, y) {
    let b = null, d0 = 7
    for (const e of V.lines()) { if (!e.V || e.al < .5 || e.V.some(p => p[3] < 60)) continue; const W = e.W || e.V; for (let i = 1; i < W.length; i++) { const p = W[i - 1], q = W[i], dx = q[0] - p[0], dy = q[1] - p[1], t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t); if (d < d0) { d0 = d; b = e } } }
    return b
  }
  function leafAt(x, y) { let b = null, d0 = 9; for (const n of V.list) if (V.shown[n.side] > .5) for (const l of n.leaves) if (l.s && (l.kind === 'chat' || l.dot)) { const d = Math.hypot(l.s[0] - x, l.s[1] - y); if (d < d0) { d0 = d; b = [n, l] } } return b }
  const sphereAt = (x, y) => [...V.groups.values()].filter(G => G.title && V.shown[G.side] > .5 && G.s[3] > 160 && Math.hypot(G.s[0] - x, G.s[1] - y) < G.s[2]).sort((a, b) => (b === goal) - (a === goal) || a.s[3] - b.s[3])[0] || null
  const inFront = () => orbit || !zoomed() ? null : [...V.groups.values()].filter(G => V.shown[G.side] > .5 && G.s[3] > 100 && Math.hypot(G.s[0] - mid(), G.s[1] - V.H / 2) < G.s[2] * .75).sort((a, b) => (b === goal) - (a === goal) || a.s[3] - b.s[3])[0] || null

  // ---- The hand ----
  let px = -1, py = -1, held = null // where the pointer last moved to, anywhere on the page; a card that came under it since
  const local = e => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const cardAt = e => { const t = e.closest?.('.gb>.c3,.gwk'); return t ? t.bot || t.leaf.bot : null }
  function down(e) {
    if (list || e.target.closest('.gz,.gl,.pn') || (e.button && e.button !== 2)) return
    if (e.target.closest('.gwk,button:not(.face),a') && e.pointerType !== 'mouse') return
    const [x, y] = local(e), n = e.target.closest('.gwk') ? null : cardAt(e.target); clearTimeout(lineT); lineT = 0
    if (!orbit) tilt = to.pit
    const was = n || e.target.closest('.gwk') ? null : grab()
    drag = { was, id: e.pointerId, x, y, x0: x, y0: y, n: null, card: n || e.target.closest('.gwk')?.leaf.bot, mode: n ? 'card' : !e.shiftKey && e.button !== 2 ? 'turn' : 'pan', on: false, line: n ? null : lineOn }
  }
  const setOver = G => { if (V.over !== G) { V.over = G; kick() } } // drawn again only when it changes
  // On a turned map the card pointed at may lie on cards of other groups (map-draw.js sizes). Where it does, and does not at rest, the pointer goes through to them, so a press there is theirs.
  // It stays so while such a card still lies there, also when another one is pointed at by then: it takes a moment to get small. Off the map and in the list none is. True: another card is under the pointer now.
  const through = new Set(); let spot = null // spot: where the pointer is on the map, or null
  function letThrough(at = spot) {
    spot = at; const h = at && V.hides, on = ([a, b, w, q]) => Math.abs(at[0] - a) < w && Math.abs(at[1] - b) < q, box = (n, [x, y], k) => [x, y, n.cw * k / 2, n.ch * k / 2]
    const lies = n => n === h?.n ? !on(h.rest) && h.on.some(on) : through.has(n) && V.bots.get(n.id) === n && on(box(n, n.at, n.t)) && !on(box(n, n.s, n.k)), now = at ? [...new Set([...through, ...h ? [h.n] : []])].filter(lies) : []
    let other = false
    for (const n of through) if (!now.includes(n)) { through.delete(n); n.el.style.pointerEvents = ''; other = true }
    for (const n of now) if (!through.has(n)) { through.add(n); n.el.style.pointerEvents = 'none'; other = true }
    return other
  }
  function move(e) {
    if (list) return
    const [x, y] = local(e)
    if (!drag) {
      const other = letThrough([x, y])
      if (e.pointerType === 'touch') return
      let on = e.target; if (other) { on = document.elementFromPoint(e.clientX, e.clientY); if (!on || !host.contains(on)) return; on.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType })) } // what a press would open lights up with this very move
      const t = on.closest?.('.gl'); if (t) { overLine(null); return hoverGroup(t.grp) }
      const wk = on.closest?.('.gwk'), n = cardAt(on), free = !n && !on.closest?.('.gz,button,a'), l = free && leafAt(x, y)
      if (wk || l) { setOver(null); overLine(null); return hover(wk ? botFocus(n, wk.leaf) : botFocus(...l)) }
      if (V.focus?.leaf || V.focus?.grp) blur()
      const line = free ? lineAt(x, y) : null; overLine(line, x, y)
      const G = free && !line ? sphereAt(x, y) : null; setOver(G); if (G) host.style.cursor = 'pointer'
      return
    }
    if (drag.id !== e.pointerId) return
    if (!drag.on) {
      if (Math.hypot(x - drag.x0, y - drag.y0) <= (SLOP[e.pointerType] || 6)) return
      if (drag.mode !== 'card') { moved(); lit() } // not off and on again: the cards would get small and large
      drag.on = true; host.setPointerCapture(e.pointerId); host.classList.add('drag')
      if (drag.mode === 'card') { drag.n = drag.card; if (drag.n.id === V.asideId) asideP ||= drag.n.home.slice(); drag.n.org ||= drag.n.home.slice(); hooks.onMove() }
    }
    const dx = x - drag.x, dy = y - drag.y; drag.x = x; drag.y = y
    if (drag.mode === 'pan') pan(dx, dy, true)
    else if (drag.mode === 'turn') { byHand = true; to.yaw += dx * .0042; tilt = clamp(tilt - (e.pointerType === 'touch' ? 0 : dy) * .003, -1.2, 1.2); wide() }
    else { const n = drag.n, q = n.s[3] / F / V.K, v = back(V.B, dx * q, dy * q, 0); for (let i = 0; i < 3; i++) n.p[i] += v[i]; n.home = n.p.slice(); n.moving = true }
    kick()
  }
  let tapT = -1e9, tapX = 0, tapY = 0
  function up(e) {
    const d = drag; drag = null; host.classList.remove('drag'); if (!d) return
    const now = performance.now(), again = now - tapT < 400 && Math.hypot(d.x0 - tapX, d.y0 - tapY) < 8
    if (!d.on && d.was) { Object.assign(to, d.was.to); orbit = d.was.orbit; goal = d.was.goal; aimed = d.was.aimed; tilt = d.was.tilt } // only pressed: it goes on
    if (d.on) { dragEnd = now; if (d.mode !== 'card') lit() }
    else if (d.card && again) dragEnd = now // a card that slid under the second press of a double press is not opened
    else if (e.type === 'pointerup' && !d.card && d.mode === 'turn') {
      tapT = now; tapX = d.x0; tapY = d.y0; if (again) return kick()
      const l = leafAt(d.x0, d.y0), line = d.line || lineAt(d.x0, d.y0), G = sphereAt(d.x0, d.y0), at = inFront()
      if (l) hooks.onBot(l[0].id)
      else if (line) hooks.onEdgeClick({ key: line.key, a: line.a, b: line.b, decision: !!line.dec })
      else if (G && G !== at && (orbit || G !== goal) && !(at && Math.hypot(at.s[0] - d.x0, at.s[1] - d.y0) < at.s[2])) approachGroup(G)
      else { hooks.onBlank(); if (!front()) { quiet = now + 900; whole() } }
    }
    kick()
  }
  // The wheel. Sideways: the other project from the whole view (a weak swipe is enough; one swipe, one step), the map
  // itself when near. Up and down: nearer and farther; from the whole view, down (and back up) scrolls the page, so
  // Usage below stays within reach. Who comes up from there scrolls on to the top: nearer only after a rest (REST), and
  // one flick brings it at most FLICK times nearer.
  let wheelT = -1e9, pageT = -1e9, wheelMode = '', turned = 0, grown = 1, aim = null
  function wheel(e) {
    const f = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? V.H : 1, now = performance.now(); let dx = e.deltaX * f, dy = e.deltaY * f; if (e.shiftKey && !dx) { dx = dy; dy = 0 }
    if (now - wheelT > QUIET) { wheelMode = ''; turned = 0; grown = 1 } wheelT = now
    if (!wheelMode && Math.abs(dx) + Math.abs(dy) > 0) {
      const side = !e.ctrlKey && Math.abs(dx) > Math.abs(dy) * 1.2
      wheelMode = side ? orbit || list ? 'flip' : 'pan' : list || !e.ctrlKey && orbit && (dy > 0 || scrollY > 0 || now - pageT < REST) ? 'page' : 'zoom'
      if (wheelMode === 'zoom') { const n = cardAt(e.target), l = e.target.closest?.('.gwk')?.leaf; aim = n ? n.p.map((v, i) => v + (l ? l.q[i] : 0)) : null }
      if (wheelMode === 'pan' || wheelMode === 'zoom') moved()
    }
    if (wheelMode === 'page') { if (dy < 0) pageT = now; return }
    e.preventDefault()
    if (wheelMode === 'pan') return pan(-dx, 0)
    if (wheelMode === 'zoom') { if (dy) { const was = orbit; let k = Math.exp(-clamp(dy, -120, 120) * (e.ctrlKey ? .011 : .0022)); if (!e.ctrlKey && k > 1) { k = Math.min(k, FLICK / grown); grown *= k } zoomAt(...local(e), k, aim); if (!was && orbit) wheelMode = 'done' } return }
    if (wheelMode !== 'flip') return
    turned += dx; if (Math.abs(turned) < FLIP) return
    wheelMode = 'done'; const to = model.pages[sides().indexOf(V.side) + (turned > 0 ? 1 : -1)]; if (to) hooks.onSide(to.id)
  }
  host.addEventListener('pointerdown', down); host.addEventListener('pointermove', move); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up); host.addEventListener('wheel', wheel, { passive: false })
  host.addEventListener('pointerleave', () => { letThrough(null); if (drag) return; overLine(null); setOver(null); if (V.focus?.leaf || V.focus?.grp) blur() })
  host.addEventListener('click', e => { if (performance.now() - dragEnd < 250) { e.preventDefault(); e.stopPropagation() } }, true)
  host.addEventListener('dragstart', e => e.preventDefault()); host.addEventListener('contextmenu', e => { if (!list) e.preventDefault() })
  // A card that came under a pointer at rest, because the map moved, was not pointed at. The next real move tells it.
  host.addEventListener('focusin', e => { if (performance.now() < quiet) e.stopPropagation() }, true)
  host.addEventListener('pointerover', e => { if (!e.isTrusted || list) return; if (e.clientX === px && e.clientY === py) { held = e.target; e.stopPropagation() } else held = null }, true)
  document.addEventListener('pointermove', e => { if (e.clientX === px && e.clientY === py) return; px = e.clientX; py = e.clientY; const t = held; held = null; if (t && t.contains(e.target)) t.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: px, clientY: py, pointerType: e.pointerType })) }, true)
  bar.onclick = e => { const b = e.target.closest('button'), z = b?.dataset.z; if (z === 'all') whole(); else if (z === 'cards') { allCards = !allCards; b.setAttribute('aria-pressed', String(allCards)); hooks.onCards?.(allCards); kick() } else if (z) { moved(); zoomAt(mid(), V.H / 2, z === '+' ? 1.35 : 1 / 1.35) } }
  host.addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || list) return; const k = e.key; if (k === '0') whole(); else if (k === '+' || k === '=') { moved(); zoomAt(mid(), V.H / 2, 1.3) } else if (k === '-') { moved(); zoomAt(mid(), V.H / 2, 1 / 1.3) } else return; e.preventDefault() })

  // ---- Messages on their way ----
  function stepComets(now, landed) {
    for (const f of V.comets) { f.raw = (now - f.start) / FLY; f.head = ease(clamp(f.raw, 0, 1)); f.tail = f.raw < 1 ? Math.max(0, f.head - TAIL) : Math.min(1, 1 - TAIL + (f.raw - 1) / SLIDE * TAIL); if (f.raw >= 1 && !f.seen) { f.seen = true; arrive(f.b, f.meta); landed.push(f.b) } }
    if (V.comets.length) V.comets = V.comets.filter(f => f.tail < 1 || f.raw < 1 + HIT / FLY)
    const want = new Map(); for (const f of V.comets) if (f.raw > 1 && f.raw < 1 + HIT / FLY) want.set(f.b, [1, f.e]); else if (f.raw > 0 && f.raw < SEND / FLY && !want.has(f.a)) want.set(f.a, [.5, f.e])
    for (const n of V.list) if (!n.held) glint(n, want.get(n.id)); return V.comets.length > 0
  }
  function glint(n, w) { const v = w ? w[0] : 0; if ((n.hit || 0) === v) return; n.hit = v; if (!v) return n.el.style.removeProperty('--hit'); n.el.style.setProperty('--hit-c', draw.rgba(draw.hueOf(w[1])[0], .85)); n.el.style.setProperty('--hit', v.toFixed(2)) }
  function arrive(id, meta) { // a short label on the card it reached
    const n = V.bots.get(id); if (!n || !meta || !meta.kind && !meta.title) return
    n.arr?.remove(); const el = n.arr = document.createElement('div'); el.className = 'arrive-lbl'; el.setAttribute('aria-hidden', 'true')
    if (meta.kind) { const k = document.createElement('span'); k.className = 'ak'; k.textContent = meta.kind; el.append(k) } if (meta.kind && meta.title) el.append(' · '); if (meta.title) { const t = document.createElement('span'); t.className = 'at'; t.textContent = meta.title; el.append(t) }
    n.el.append(el); setTimeout(() => { el.classList.add('fading'); setTimeout(() => { el.remove(); if (n.arr === el) n.arr = null }, 320) }, 2500)
  }
  // Returns when it lands (performance.now), or false when there is no line. shine: no flight, only the card it reached.
  function pulse(a, b, start, meta = null, shine = false) {
    const key = [a, b].sort().join('|'), e = V.asks.get(key) || V.edges.get(key); if (!e || hooks.hidden()) return false
    if (shine || still() || list) { const n = V.bots.get(b); if (n) { n.held = true; glint(n, [1, e]); setTimeout(() => { n.held = false; glint(n) }, HIT); arrive(b, meta) } return performance.now() }
    start ||= performance.now(); V.comets.push({ a, b, e, start, raw: -1, head: 0, tail: 0, meta }); kick(); return start + FLY
  }

  new ResizeObserver(size).observe(host)
  // ---- For panel.js ----
  return {
    note(el) { if (V.note && V.note !== el) V.note.style.marginTop = V.note.down = ''; V.note = el; if (el) { el.zw = undefined; kick() } }, // the words of a page without bots
    sync, layout, approach, whole, step, focus, pulse, show: side => { if (V.list.length) { show(side); kick() } },
    // Is this bot's card in view, near enough to read, once its details are open? w, over, past: how wide an open map will be then, and how much of it from their left and from their right side on. Seen whole, such a map makes room by itself (lean).
    sees(id, w = V.W, over = covered, beyond = past) { const n = V.bots.get(id); return !n || list || !n.s || (n.side === 0 || due(n.side)) && n.s[3] > 100 && (orbit || model.open && !V.unmeasured ? orbit || clearOn(n, w, over, beyond) : n.dim > .5 && n.s[0] > 0 && n.s[0] + n.cw * n.k / 2 < V.W - covered && Math.abs(n.s[1] - V.H / 2) < V.H / 2) },
    get flies() { return !list && !still() && !hooks.hidden() && !!V.W }, // can a message fly now?
    get orbit() { return orbit }, get front() { return front() }, get list() { return list }, get height() { return V.H }, nameAt: (id, w) => { const o = model.open && V.H && V.bots.get(id)?.look; return o?.k ? 14 * Math.max(o.k * sizeOn(w) / far(), root.BotMapFit.LEAST[o.form] * fitsOn(w)) : null }, // how high a bot's name is on an open map w px wide, seen whole
    cover(px, id, beyond = 0) { if (covered !== px || past !== beyond || px && V.asideId !== id) { if (V.asideId !== id || !px) asideP = null; covered = px; past = beyond; V.asideId = px ? id : null; kick() } }, // the details of this bot lie over the right of the map from here on; beyond: this much of it shows again to their right
    theme() { draw.retheme(); if (!raf) paint() },
    still() { Object.assign(V.cam, to); V.comets = []; kick() },
    replan() { if (!model.open || list || V.unmeasured) return; gliding = stood; undrag(); V.unmeasured = true; size(true) }, // the kept plans could be read after all: everyone goes to their own place
    prepare: input => { if (V.W && !list) scenes.prepare(input, hooks.full?.() || V.W, V.H) }, // works out a page's plan ahead of time, a little at a time
    wake() { V.comets = []; if (raf) { cancelAnimationFrame(raf); raf = 0 } kick() }, // hidden or shown again
    turning: () => flying || !!drag?.on,
    // Straight to a view, turned and tilted from the front, nearer by `zoom` (1: the whole project). For tests and measuring.
    look({ yaw = 0, tilt: t = 0, zoom = 1 } = {}) { goal = aimed = null; orbit = byHand = true; to.yaw = YAW + yaw; tilt = PITCH + t; wide(); if (zoom !== 1) { orbit = false; to.d /= zoom } hover(null); Object.assign(V.cam, to); showAll(); paint(); kick() },
    // What the map shows now, in numbers (tests and measuring; reading it changes nothing).
    get state() { return { side: pageOf(V.side), orbit, front: front(), list, moving: !!raf, frames, W: V.W, H: V.H, K: V.K, frame: { ...frame }, reach: { ...reach }, waiting: wants.length + (V.unmeasured && !list ? 1 : 0) + (gliding ? 1 : 0), comets: V.comets.length, cam: { ...V.cam }, allCards,
      cards: V.list.map(n => ({ id: n.id, side: n.side, zone: n.zone, x: n.at?.[0], y: n.at?.[1], w: n.cw * n.t, h: n.ch * n.t, k: n.t, step: n.form, shown: V.shown[n.side], home: n.home, leaves: n.leaves.length, work: n.leaves.filter(l => l.kind === 'work' && l.on && l.s).map(l => ({ held: !!l.held, card: l.c, x: l.s[0], y: l.s[1] })) })), // work: running workers, card: 1 as a card .. 0 as a dot
      groups: [...V.groups.values()].map(G => ({ key: G.key, side: G.side, s: G.s?.slice(0, 3), z: G.s?.[3], open: G.un, step: G.step })), lines: [...V.lines()].map(e => ({ key: e.key, a: e.a, b: e.b, dec: !!e.dec, on: e.on, al: e.al, w: e.w, ends: e.pa && e.pb ? [e.pa.slice(0, 2), e.pb.slice(0, 2)] : null, seen: (e.W || e.V)?.map(p => p.slice(0, 2)), bow: e.C || 0 })) } }
  }
}
root.BotMap3D = { create }
})(window)
