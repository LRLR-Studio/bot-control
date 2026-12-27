// What happens to an open map while it is up: the window gets another size, the details open, a card is dragged, the list comes
// and goes, a bot comes. It has to end as a map does that was opened that way. Over the stand-in page of map-rig.ts.
import assert from 'node:assert/strict'
import test from 'node:test'
import { differ, made, panel, S } from './map-rig.ts'
import { RAW, SEATED } from './two-projects.ts'
const NAMES = ['LEAD', 'HARBOR-LEAD', 'HARBOR-HELPER', 'HARBOR-DEV', 'HARBOR-TUGBOAT', 'MEADOW-LEAD', 'MEADOW-PATHS', 'HELPER'].map(name => ({ id: name, name }))
const seated = (more: any = {}) => ({ bots: NAMES, raw: RAW, seats: (SEATED as any).seats, ...more })
const shown = async (o: any) => { const p = panel(o); await p.run(); return p }, near = (d: number, most: number, say = '') => assert.ok(d <= most, `${say}: ${d}`)
const others = (p: any) => Object.keys(p.cards()).filter(k => k !== 'ME')

test('the places are read again while Work is open: back on the map it draws', async () => {
  const p = await shown(made(24, 2)), was = p.cards(); p.tab('now'); await p.run(200); p.ev('botMap').replan(); await p.run(200); p.tab('map'); await p.run()
  assert.equal(p.m.state.waiting, 0); near(differ(p.cards(), was), .5); const n = p.m.state.frames; p.m.approach('bot-002'); await p.run(500); assert.ok(p.m.state.frames > n)
})
test('without a layout, one more bot at a time: every card has the size and place of a map opened with that many', async () => {
  for (const layout of ['scatter', 'orbit']) for (const [width, height] of [[1600, 900], [1100, 800], [760, 1300]]) {
    const o = (n: number) => made(n, 0, false, { width, height, prefs: { layout } }), p = await shown(o(4)), seen = [] as any[]
    for (let n = 5; n <= 20; n++) { p.set(o(n).bots); await p.run(2500); seen.push([n, p.cards(), structuredClone(p.store)]) }
    for (const [n, now, plans] of seen) near(differ(now, (await shown({ ...o(n), plans })).cards()), .6, `${layout} ${width} ${n}`)
  }
})
test('a card dragged aside: after another window size, the details, another layout or a new reading, Fit gives the map as it was opened', async () => {
  for (const [from, to] of [[1600, 1400], [1600, 1900], [1300, 920], [2128, 2560]]) {
    const right = (await shown(made(24, 2, true, { width: to }))).cards(), p = await shown(made(24, 2, true, { width: from }))
    await p.drag('bot-005', 120, 70); p.size(to); await p.run(); p.m.whole(); await p.run(); near(differ(p.cards(), right), 1, `${from} to ${to}`)
  }
  { const p = await shown(made(24, 2)), id = 'bot-005'; await p.drag(id, 120, 70); await p.open('bot-001'); await p.run(); const aside = p.cards(); p.m.whole(); await p.run(); const f = await shown(made(24, 2)); await f.open('bot-001'); await f.run(); f.m.whole(); await f.run(); near(differ(p.cards(), f.cards()), 1, 'with the details open'); assert.ok(Math.hypot(aside[id][0] - f.cards()[id][0], aside[id][1] - f.cards()[id][1]) > 40, 'it stays where the hand put it'); }
  for (const id of ['ME', 'bot-007']) { const right = (await shown(made(24, 2, true, { prefs: { layout: 'orbit' } }))).cards(), p = await shown(made(24, 2)); await p.drag(id, 120, 70); p.prefs({ layout: 'orbit' }); await p.run(); p.m.whole(); await p.run(); near(differ(p.cards(), right), 1, 'another layout, ' + id) }
  { const p = await shown(made(24, 2)), right = p.cards(); await p.drag('bot-005', 120, 70); p.m.replan(); await p.run(); p.m.whole(); await p.run(); near(differ(p.cards(), right), 1, 'read again') }
})
test('a tab with seats: a card dragged in a tall panel is back on its place after the panel got wide and Fit', async () => {
  const right = (await shown(seated({ project: 'harbor', width: 1600 }))).cards(), p = await shown(seated({ project: 'harbor', width: 900, height: 1500 }))
  await p.drag('HARBOR-DEV', 90, 60); p.size(1600, 900); await p.run(); p.m.whole(); await p.run(); near(differ(p.cards(), right), 1)
})
test('the list in the middle of a glide and back: everyone on their place, the owner too', async () => {
  for (const frames of [4, 15, 40]) for (const back of [1600, 1590]) {
    const right = (await shown(made(24, 2, true, { width: back }))).cards(), p = await shown(made(24, 2, true, { project: 'harbor' }))
    p.go('all'); await p.run(1); p.size(1600); await p.run(frames * 17 + 900); p.go('harbor'); await p.run(); p.go('all'); await p.run(frames * 17); p.size(390); await p.run(50); p.size(back); await p.run(); near(differ(p.cards(), right), 1, frames + ' frames, back to ' + back)
  }
})
test('another tab chosen in the list opens in its whole view, wherever the map was before', async () => {
  for (const [a, b] of [['harbor', 'meadow'], ['meadow', 'harbor']]) {
    const right = (await shown(seated({ project: b }))).cards(), p = await shown(seated({ project: a })); p.m.approach(a === 'harbor' ? 'HARBOR-DEV' : 'MEADOW-PATHS'); await p.run(); p.size(390); await p.run(50); p.go(b); await p.run(50); p.size(1600); await p.run()
    assert.equal(p.m.state.orbit, true); near(differ(p.cards(), right), 1, `${a} to ${b}`)
  }
})

test('details over the right of All: the map goes left by as much as the pressed bot needs, as one, and comes back', async () => {
  for (const width of [2098, 2128, 2560, 3440, 3840]) {
    const p = await shown(made(24, 2, true, { width, height: 1100 })), first = p.cards(); let moved = 0
    for (const id of others(p)) {
      await p.open(id); await p.run(); const now = p.cards(), by = now.ME[0] - first.ME[0]; assert.ok(p.inside(id) >= 0, `${width} ${id}: ${p.inside(id)}`); assert.equal(p.m.state.orbit, true)
      const [x, , w] = first[id], [l, r] = p.column(), clear = x + w / 2 <= l || x - w / 2 >= r; assert.equal(by < -.5, !clear, `${width} ${id}: moved ${by}, clear ${clear}`)
      if (by < -.5) moved++; else near(differ(now, first), .5, 'nothing moves for ' + id)
      for (const k in now) { near(Math.abs(now[k][0] - first[k][0] - by), .5, `${width} ${id} ${k}`); near(Math.abs(now[k][1] - first[k][1]) + Math.abs(now[k][2] - first[k][2]), .5) }
    }
    assert.ok(moved > (width > 3000 ? 0 : 2), width + ': ' + moved); await p.close(); await p.run(); near(differ(p.cards(), first), .5, 'closed again')
  }
})
test('from the details of one bot to those of the next, without closing: the same map as closed and opened again', async () => {
  for (const o of [made(24, 2, true), seated({ project: 'harbor' }), seated({ project: 'meadow' })]) for (const width of [2128, 2560]) {
    const p = await shown({ ...o, width, height: 1100 }), ids = others(p), alone: any = {}
    for (const id of ids) { await p.open(id); await p.run(); alone[id] = p.cards(); await p.close(); await p.run() }
    for (const step of [1, 3]) for (let i = 0; i < ids.length; i++) { const id = ids[i * step % ids.length]; if (id === p.ui.selected) continue; await p.open(id); await p.run(); near(differ(p.cards(), alone[id]), .5, `${width} ${id}`) }
  }
})
test('a card dragged while its details are open goes with the hand, alone; pressed again it is in view', async () => {
  for (const by of [-150, 150]) {
    const p = await shown(made(24, 2, true, { width: 2128, height: 1100 })), first = p.cards(), id = others(p).sort((a, b) => first[b][0] - first[a][0])[0]
    await p.open(id); await p.run(); const was = p.cards(); assert.ok(was.ME[0] < first.ME[0] - 20); await p.drag(id, by, 0); const now = p.cards()
    for (const k in was) near(Math.abs(now[k][0] - was[k][0] - (k === id ? by : 0)), 1, `${by} ${k}`)
    await p.close(); await p.run(); await p.open(id); await p.run(); assert.ok(p.inside(id) >= -.5, 'pressed again: ' + p.inside(id)); await p.close(); p.m.whole(); await p.run(); near(differ(p.cards(), first), .5, 'Fit')
  }
})
test('another arrangement while a card is in the hand: Fit brings the card to its new place', async () => {
  const o = made(30, 2, true, { width: 1560 }), p = await shown(o), w = p.m.state.frame.w; p.size(1490); await p.run(100); await p.drag('bot-005', 120, 60, 1500); assert.notEqual(p.m.state.frame.w, w); assert.equal(p.m.front, false)
  p.m.whole(); await p.run(); near(differ(p.cards(), (await shown({ ...o, width: 1490, plans: p.store })).cards()), 1)
  const q = await shown(o), was = q.cards(); await Promise.all([q.drag('bot-005', 120, 60, 1500), Promise.resolve().then(() => q.m.replan())]); q.m.whole(); await q.run(); near(differ(q.cards(), was), 1, 'the places read again')
})
test('a map turned beside open details: the pressed card is never under them', async () => {
  for (const [n, projects] of [[24, 2], [30, 3]]) {
    const p = await shown(made(n, projects, true, { width: 2128, height: 1100 })), c = p.cards(); for (const id of others(p).sort((a, b) => c[b][0] - c[a][0]).slice(0, 4)) {
      await p.open(id); await p.run(); for (let i = 1; i <= 16; i++) { p.m.step(1, 0); if (i > 3 && i < 12) { await p.run(60); continue } await p.run(5000); assert.equal(p.m.state.moving, false); const [x, , w] = p.cards()[id]; near(x + w / 2, p.column()[0] + 1, `${n} ${projects} ${id}, step ${i}`) }
      await p.close(); p.m.whole(); await p.run()
    }
  }
})
test('near a card that was put aside: who is in view and clear of the details is not gone to, who is not is', async () => {
  const o = made(20, 2, false, { width: 2128, height: 1100 }), q = await shown(o), plans = q.store, dim = (p: any, id: string) => p.map.kids[1].kids.find((k: any) => k.bot?.id === id).bot.dim; await q.open('bot-001'); const l = q.column()[0], half = (q.m.state.W - l) / 2; let clear = 0, cut = 0
  for (const dx of [-260, 0, 260]) for (const a of ['bot-003', 'bot-004', 'bot-007', 'bot-010']) for (const first of [true, false]) {
    const start = async () => { const p = await shown({ ...o, plans }); if (first) await p.drag(a, dx, 0); p.m.approach(a); await p.run(1500); if (!first) await p.drag(a, dx, 0); return p }
    const p0 = await start(), c = p0.cards(), ids = others(p0).filter(k => k !== a && p0.inside(k) >= 0 && dim(p0, k) > .5)
    for (const id of ids) { const p = await start(), was = p.m.state.cam; await p.open(id); await p.run(); const now = p.m.state.cam, gone = Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z); cut += +(p.inside(id) < -1); if (c[id][0] - c[id][2] / 2 > half + 30 && c[id][0] + c[id][2] / 2 < l + half - 30) { clear++; near(gone, 1, `${dx} ${a} ${first} ${id}`) } }
  }
  assert.ok(clear > 5, clear + ''); assert.equal(cut, 0)
})
test('near and with details to come over it, or a narrower map to come: the pressed bot is in view', async () => {
  let cut = 0
  for (const [width, height, x, notch] of [[2128, 1100, .75, 1], [2560, 1100, .75, 1], [1920, 750, .75, 2]]) {
    const o = made(30, 2, true, { width, height }), p0 = await shown(o), plans = p0.store, start = async () => { const p = await shown({ ...o, plans }); for (let i = 0; i < notch; i++) p.wheel(p.m.state.W * x, p.m.state.H * .5, -80); await p.run(2500); return p }
    const p1 = await start(), right = others(p1).filter(k => p1.inside(k) >= 0 && p1.cards()[k][0] > p1.m.state.W * .5); for (const id of right) { const p = await start(); if (p.inside(id) < 0) continue; await p.open(id); await p.run(); cut += +(p.inside(id) < -1) }
  }
  assert.equal(cut, 0)
})
const kept: any = {} // plans worked out once
test('the whole view beside open details: cards as small as their places, none on another or cut; who cannot be read is gone to', async () => {
  for (const [n, projects, width] of [[24, 2, 1000], [24, 2, 1100], [45, 2, 1000], [45, 2, 1140], [45, 2, 1180], [45, 2, 1280], [30, 0, 1000], [30, 0, 1080], [30, 0, 1100], [30, 2, 1600]]) {
    const o = made(n, projects, projects > 0, { width, height: 900, plans: kept[n + '|' + projects] }), p = await shown(o), ids = others(p).sort((a, b) => p.cards()[b][0] - p.cards()[a][0])
    for (const id of [ids[0], ids[ids.length >> 1]]) {
      await p.open(id); await p.run(); const say = `${n} bots, ${projects} projects, ${width}, ${id}`; assert.ok(p.inside(id) >= -.5, say + ': in view'); assert.ok(p.cards()[id][4] * 14 > 8.5 || p.cards()[id][2] / p.cards()[id][4] < 40, `${say}: its name can be read, ${p.cards()[id][4] * 14}`)
      p.m.whole(); await p.run(); near(p.over(), .3, say + ' on each other'); near(p.off(), .3, say + ' cut'); if (projects > 1) { p.go('harbor'); await p.run(); p.go('all'); await p.run(); near(p.over(), .3, say + ', another tab and back') }
      await p.close(); await p.run()
    }
    kept[n + '|' + projects] = structuredClone(p.store)
  }
})
test('a map turned with the hand goes from the one size of cards to the other little by little', async () => {
  const p = await shown(made(45, 2, true, { width: 1140, plans: kept['45|2'] })); await p.open('bot-003'); await p.run(); p.m.whole(); await p.run(); let was = p.cards(), most = 0
  p.m.step(1, 0); await p.run(1500, () => { const now = p.cards(); for (const k in now) if (was[k] && Math.abs(now[k][2] / now[k][4] - was[k][2] / was[k][4]) < .01) most = Math.max(most, now[k][4] / was[k][4]); was = now }); near(most, 1.12)
})

test('a window made narrow and wide again ends as it was opened, slides there, and then nothing waits', async () => {
  for (const [a, b, h] of [[1512, 1100, 860], [1440, 1700, 860], [1200, 760, 1140]]) {
    const o = made(30, 2, true, { width: a, height: h }), p = await shown(o), first = p.cards(); p.size(b); await p.run(); const other = p.cards(); assert.ok(differ(other, first) > 50, 'another arrangement'); p.size(a); await p.run(); near(differ(p.cards(), first), 1, `${a}, ${b}, ${a}`); assert.equal(p.waits(), 0)
  }
})
test('a window dragged about the limit of two shapes keeps its arrangement until it rests', async () => {
  const p = await shown(made(30, 2, true, { width: 1560 })), wide = p.m.state.frame.w; p.size(1100); await p.run(); p.size(1560); await p.run(); assert.equal(p.m.state.frame.w, wide)
  for (const w of [1540, 1520, 1500, 1490, 1480, 1500, 1480, 1490]) { p.size(w); await p.run(100); assert.equal(p.m.state.frame.w, wide, w + '') }
  await p.run(); const f = await shown(made(30, 2, true, { width: 1490 })); assert.notEqual(f.m.state.frame.w, wide); near(differ(p.cards(), f.cards()), 1)
})
test('another shape: the cards slide to their new places and do not jump', async () => {
  const p = await shown(made(24, 2, true, { width: 1540 })); p.size(1100); await p.run(); p.size(1540); await p.run(); let was = p.cards(), most = 0, far = 0; 
  p.size(1300); await p.run(10); was = p.cards(); const first = was; await p.run(4000, () => { const now = p.cards(); for (const k in now) { most = Math.max(most, Math.hypot(now[k][0] - was[k][0], now[k][1] - was[k][1])); far = Math.max(far, Math.hypot(now[k][0] - first[k][0], now[k][1] - first[k][1])) } was = now })
  assert.ok(far > 150, 'they go far: ' + far); near(most, far * .4, 'in one frame')
})
test('orbits: with more bots than the table has places the cards still stand on the lines', async () => {
  const off = async (n: number) => {
    const p = await shown({ bots: Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Bot ' + i })), width: 1100, height: 720, prefs: { layout: 'orbit' } }), o = p.ev("openInput('shared')"), q = S.create({ kept: () => p.store, keep() {}, ready() {} }).place(o, 1100, 552, new Map(), [9]), l = o.bots.map((b: any) => { const s = q.seats.get(b.id); return Math.min(...q.rings.flat().map((r: any) => Math.hypot(r[0] - s[0], r[1] - s[1]))) }).sort((a: number, b: number) => a - b); return l[l.length >> 1]
  }
  const few = await off(27); near(await off(29), few + 8)
})

test('places that are refused are not sent again and again; a storage that cannot be read is asked again', async () => {
  const p = panel(made(16, 2)); p.at.refuse = true; await p.run(60000); const n = p.asked.length; assert.equal(p.asked.filter(([k]: any) => k === 'keepPlan').length, 1); await p.run(60000); assert.equal(p.asked.length, n); assert.equal(p.waits(), 0)
  const q = panel(made(16, 2)); q.at.lost = true; await q.run(40000); assert.ok(q.asked.filter(([k]: any) => k === 'plans').length > 1); q.at.lost = false; await q.run(40000); assert.equal(Object.keys(q.store).length, 1); assert.equal(q.waits(), 0)
})
test('a plan too heavy for one message to Orca goes without the plans before it', async () => {
  const p = await shown(made(16, 2)), sig = Object.keys(p.store)[0], id = (i: number) => '66666666-0000-4000-8000-' + String(i).padStart(12, '0'), seats = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [id(i), [i + .5, 2, 1, 0, 'harbor', 'docks', 1, '', 210, 210]])), one = { ...p.store[sig], seats }
  p.asked.length = 0; p.ev('keepPlan')(sig, { ...one, before: { ...one, before: one } }); await p.run(100); const [, sent] = p.asked.find(([k]: any) => k === 'keepPlan')
  const weigh = (v: any): number => typeof v === 'string' ? v.length : typeof v === 'number' ? 8 : v && typeof v === 'object' ? Object.entries(v).reduce((t, [k, x]) => t + 4 + (Array.isArray(v) ? 0 : k.length) + weigh(x), 0) : 4
  assert.ok(weigh(sent) < 65536, weigh(sent) + ''); assert.equal(Object.keys(sent.plan.seats).length, 150); assert.ok(sent.plan.before && !sent.plan.before.before)
})
test('the browser view gives its places to its own keeping', async () => {
  const p = await shown(made(24, 2, true, { web: true })); assert.equal(p.asked.filter(([k]: any) => k === 'keepPlan').length, 1)
})
test('a kept plan that breaks the map is worked out again, once', async () => {
  const a = await shown(made(16, 2)), right = a.cards(), sig = Object.keys(a.store)[0], bad = structuredClone(a.store); bad[sig].circles[Object.keys(bad[sig].circles)[0]] = null
  const p = await shown(made(16, 2, true, { plans: bad })); assert.equal(p.m.state.waiting, 0); near(differ(p.cards(), right), 1); assert.equal(p.waits(), 0)
})

const EVERY = Object.keys(RAW.bots).map(name => ({ id: name, name })), every = (more: any) => ({ bots: EVERY, raw: RAW, seats: (SEATED as any).seats, ...more })
test('a map turned a little with a bot open: its card does not stand out of the window on the right, and the drawing stops', async () => {
  for (const [width, height, names] of [[2128, 700, ['MEADOW-PATHS', 'MEADOW-MARKET']], [2128, 1100, ['MEADOW-PATHS']], [2560, 800, ['MEADOW-VISITORS', 'MEADOW-SPARROW']], [3440, 1000, ['MEADOW-VISITORS', 'MEADOW-MARKET']], [3440, 1300, ['MEADOW-SPARROW', 'MEADOW-MARKET']]] as const) {
    const o = every({ project: 'all', width, height }), kept = (await shown(o)).store
    for (const name of names) for (const turn of [1, -1]) {
      const p = await shown({ ...o, plans: kept }); await p.open(name); await p.run(2500)
      for (const times of [1, 2]) {
        p.m.step(turn, 0); await p.run(4000); const [x, , w] = p.cards()[name], say = `${width}x${height} ${name} turned ${turn * times}`
        near(x + w / 2 - p.m.state.W, .5, say + ' out on the right'); assert.equal(p.waits(), 0, say + ' still drawing')
      }
    }
  }
})
test('the window gets 2560 or 2128 wide with the details open on a tab with seats: every card as on a map opened that wide', async () => {
  for (const [from, to] of [[2560, 2128], [2128, 2560]]) for (const name of ['HARBOR-LEAD', 'MEADOW-LANTERN', 'MEADOW-OTTER']) {
    const o = (width: number) => every({ project: name.startsWith('HARBOR') ? 'harbor' : 'meadow', width, height: 1100 })
    const a = await shown(o(to)); await a.open(name); a.ev('drawMap')(); await a.run(3000); assert.ok(a.cards()[name], name + ' stands on the page that is opened')
    const p = await shown(o(from)); await p.open(name); await p.run(2000); p.size(to); await p.run(3000); near(differ(p.cards(), a.cards()), .5, `${name} ${from} to ${to}`); assert.equal(p.waits(), 0)
  }
})

// The arrow keys keep what is pointed at, or open. Cards pass each other meanwhile: a card's size goes there little by little, and does not swing.
test('turned with the keys while a bot is pointed at or open, no card jumps in size', async () => {
  // most: a little over what is counted now (31, 17, 40, 30). If cards also got larger while the map turns, it would be 67, 36, 56, 59.
  for (const [width, lines, open, most] of [[1600, 8, false, 33], [1600, 2, false, 19], [1200, 8, true, 42], [2128, 8, true, 32]] as [number, number, boolean, number][]) {
    const o = made(12, 2, true, { width }), ids = o.bots.map((b: any) => b.id), p = await shown(o); p.ev(`flows.push(...${JSON.stringify(ids.slice(1, lines + 1).map((b: string, i: number) => ({ id: 'f' + i, a: ids[0], b, kind: 2, time: Date.now() - i * 6e4, title: 'x' })))}); drawMap()`); p.go('all'); await p.run(9000)
    if (open) { p.ui.selected = ids[0]; await p.open(ids[0]); await p.run() } p.m.focus(ids[0], open ? ids[0] : null); await p.run(1500); const large = p.cards()
    let was = large, jumps = 0, swings = 0; const way: any = {}
    // Four presses in a row, then it stands: smaller and larger again is one way there and one back.
    for (let i = 0; i < 16; i++) { p.m.step(1, 0); await p.run(i % 4 === 3 ? 2500 : 250, () => { const now = p.cards(); for (const k in now) { if (!was[k]) continue; const r = now[k][4] / was[k][4], d = r > 1.03 ? 1 : r < .97 ? -1 : 0; if (r > 1.1 || r < 1 / 1.1) jumps++; if (d && way[k] && d !== way[k]) swings++; if (d) way[k] = d } was = now }) }
    const say = `${width} px, ${lines} lines, ${open ? 'open' : 'pointed at'}`; near(jumps, open && width < 1600 ? 11 : 2, say + ', jumps'); near(swings, most, say + ', swings'); near(differ(p.cards(), large), .5, say + ', all the way round')
  }
})
// Near and far groups lie over each other on a turned map: that is no reason for a far card to stay small under the pointer.
test('a map turned a quarter that stands: a card pointed at gets a name that can be read, in one go', async () => {
  const o = made(12, 2, true, { width: 1600 }), ids = o.bots.map((b: any) => b.id), p = await shown(o); p.ev(`flows.push(...${JSON.stringify(ids.slice(1, 9).map((b: string, i: number) => ({ id: 'f' + i, a: ids[0], b, kind: 2, time: Date.now() - i * 6e4, title: 'x' })))}); drawMap()`); p.go('all'); await p.run(9000)
  for (let i = 0; i < 4; i++) { p.m.step(1, 0); await p.run(250) } await p.run(4000)
  const px = (c: number[]) => 14 * c[4], rest = p.cards(); let small = 0 // a name is 14 px high at scale 1
  for (const id of ids) {
    let was = rest[id][4], back = 0; p.m.focus(id, null); await p.run(1500, () => { const k = p.cards()[id][4]; if (k < was - 1e-4) back++; was = k })
    assert.ok(px(p.cards()[id]) >= 9, `${id}: ${px(rest[id])} px, pointed at ${px(p.cards()[id])}`); assert.equal(back, 0, id + ' only gets larger'); assert.equal(p.waits(), 0, id + ' stands'); if (px(rest[id]) < 8) small++
    p.m.focus(null, null); await p.run(1500); near(differ(p.cards(), rest), .5, id + ' and back')
  }
  assert.ok(small >= 5, small + ' names were small')
})
