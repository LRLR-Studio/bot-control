// The places of map-open.js: nothing touches, nothing moves when bots come and go, and no step holds the page.
import test from 'node:test'
import assert from 'node:assert/strict'

;(globalThis as any).window = globalThis
await import(new URL('./map-layout.js', import.meta.url).href)
await import(new URL('./map-open-seats.js', import.meta.url).href)
await import(new URL('./map-open.js', import.meta.url).href)
const O = (globalThis as any).BotMapOpen
const WINDOWS: [number, number][] = [[1584, 640], [1084, 560], [2112, 640], [744, 1060]]
const DIRS = ['left', 'right', 'up', 'down'], GROUPS = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, title: 'Group ' + id }))

function input(counts: number[], { loose = 0, sub = false, docks = false, view = 'all', style = 'scatter' } = {}) {
  const bots: any[] = []
  counts.forEach((n, i) => { for (let j = 0; j < n; j++) bots.push({ id: `p${i}-${j}`, proj: 'p' + i, grp: sub ? GROUPS[(j * j + j) % Math.min(5, Math.ceil(n / 3))].id : '', dock: '' }) })
  for (let i = 0; i < loose; i++) bots.push({ id: 'l' + i, proj: '', grp: '', dock: '' })
  if (docks) bots.push({ id: 'top', proj: '', grp: '', dock: 'top' }, { id: 'low', proj: '', grp: '', dock: 'low' })
  return { view, style, bots, projects: counts.map((_, i) => ({ id: 'p' + i, title: 'Project ' + i, dir: DIRS[i], groups: GROUPS })) }
}
// Every card, the owner, the project names and the map's own buttons, in px.
function boxes(plan: any, inp: any, W: number, H: number) {
  const q = O.place(plan, W, H, inp.bots.map((b: any) => b.id)), K = q.base, all: any[] = []
  for (const [id, s] of q.seats) all.push({ id, x: s.x * K, y: s.y * K, w: s.w * s.k * K / 2, h: s.h * s.k * K / 2, circle: s.circle, name: s.form < 2 ? 14 * s.k * K : 0 })
  all.push({ id: 'ME', x: q.me.x * K, y: q.me.y * K, w: 62 * K, h: 68 * K }, { id: 'BUTTONS', x: W / 2 - 113, y: 18 - H / 2, w: 108, h: 14 })
  for (const [id, t] of q.titles) all.push({ id: 'name ' + id, x: t.x * K, y: t.y * K, w: (O.titleHalf(inp.projects.find((p: any) => p.id === id).title) - 10) * K, h: 9 * K })
  return { all, q, K }
}
function clear(plan: any, inp: any, W: number, H: number, what: string) {
  const { all, q, K } = boxes(plan, inp, W, H)
  for (let i = 0; i < all.length; i++) {
    const a = all[i]; assert.ok(Math.abs(a.x) + a.w <= W / 2 + .5 && Math.abs(a.y) + a.h <= H / 2 + .5, `${what}: ${a.id} is on the map`)
    for (let j = 0; j < i; j++) assert.ok(O.gap(a, all[j]) >= 0, `${what}: ${a.id} and ${all[j].id} do not touch`)
  }
  for (const [key, c] of q.circles) for (const b of all) if (b.circle !== undefined && b.circle !== key) assert.ok(O.gap({ x: c.x * K, y: c.y * K, r: c.r * K }, b) >= 0, `${what}: ${b.id} is outside the circle ${key}`)
}
const each = (inp: any, what: string) => { for (const [W, H] of WINDOWS) { const plan = O.run(O.solve(inp, O.shapeFor(W, H))); assert.ok(plan, what); assert.equal(inp.bots.filter((b: any) => !plan.seats[b.id] && (inp.view === 'all' || b.proj === inp.view)).length, 0); clear(plan, inp, W, H, `${what} ${W}x${H}`) } }

for (const style of ['scatter', 'orbit']) test(`${style}: 0 to 45 bots stand apart in every window`, () => { for (const n of [0, 1, 3, 10, 30, 45]) each(input([], { loose: n, style }), `${style} ${n}`) })
test('one to four projects, with bots of no project and shared ones', () => { for (const [l, o] of [[[10], {}], [[6, 4], { docks: true }], [[4, 3], { loose: 3 }], [[14, 9, 7], { docks: true }], [[10, 8, 6, 6], { loose: 4, docks: true }]] as any) each(input(l, o), l.join()) })
test('groups inside projects stand in circles of their own', () => { for (const [l, o] of [[[12], { sub: true, loose: 2 }], [[18, 12], { sub: true, docks: true }], [[10, 8, 6, 6], { sub: true, docks: true }]] as any) each(input(l, o), 'groups ' + l.join()) })
test('one project alone', () => { for (const view of ['p0', 'p1', 'p2', 'p3']) each(input([10, 8, 6, 6], { view, docks: true, sub: view === 'p0' }), 'only ' + view) })

test('the same bots always get the same places', () => {
  for (const inp of [input([], { loose: 12 }), input([9, 6, 4], { docks: true }), input([9, 6], { sub: true })]) assert.deepEqual(O.run(O.solve(inp, 'wide')), O.run(O.solve(inp, 'wide')))
})
const spots = (plan: any, W = 1584, H = 640) => { const q = O.place(plan, W, H); return new Map([...q.seats].map(([id, s]: any) => [id, [s.x, s.y].map(v => +v.toFixed(3)).join()])) }
test('a bot that comes or goes moves nobody', () => {
  for (const [name, inp] of [['scatter', input([], { loose: 10 })], ['orbit', input([], { loose: 10, style: 'orbit' })], ['projects', input([9, 6, 4], { docks: true })], ['groups', input([9, 6], { sub: true, docks: true })]] as any) for (const shape of ['wide', 'mid', 'tall']) {
    let plan = O.run(O.solve(inp, shape)); const [W, H] = O.SHAPES[shape], first = spots(plan, W, H), like = inp.bots[0]
    let now = inp
    for (let i = 0; i < 3; i++) { now = { ...now, bots: [...now.bots, { ...like, id: 'new' + i }] }; plan = O.extend(plan, now); assert.ok(plan, `${name} ${shape}: room for one more`); clear(plan, now, W, H, `${name} ${shape} +${i + 1}`) }
    for (const [id, p] of spots(plan, W, H)) if (first.has(id)) assert.equal(p, first.get(id), `${name} ${shape}: ${id} stays`)
    // One leaves: its place waits. It comes back to it; if another came first, that one has it.
    const gone = inp.bots[1], less = { ...now, bots: now.bots.filter((b: any) => b !== gone) }, saved = O.extend(plan, less)
    assert.equal(spots(O.extend(saved, now), W, H).get(gone.id), first.get(gone.id))
    const other = { ...less, bots: [...less.bots, { ...gone, id: 'other' }] }; assert.equal(spots(O.extend(saved, other), W, H).get('other'), first.get(gone.id))
  }
})
test('a bot that changes its group gives its place up; a new project asks for a new map', () => {
  const inp = input([9, 6], { sub: true }), plan = O.run(O.solve(inp, 'wide')), moved = { ...inp, bots: inp.bots.map((b: any) => b.id === 'p0-0' ? { ...b, grp: 'c' } : b) }, next = O.extend(plan, moved)
  assert.equal(next.seats['p0-0'][5], 'c'); clear(next, moved, 1560, 640, 'moved')
  assert.equal(O.extend(plan, input([9, 6, 2], { sub: true })), null)
})
test('scattered and orbits keep places of their own', () => { const a = O.sigOf(input([], { loose: 4 }), 'wide'), b = O.sigOf(input([], { loose: 4, style: 'orbit' }), 'wide'); assert.notEqual(a, b) })
test('a plan that was saved is the same after JSON', () => { const inp = input([9, 6], { sub: true, docks: true }), plan = O.run(O.solve(inp, 'mid')); assert.deepEqual(spots(JSON.parse(JSON.stringify(plan)), 1060, 560), spots(plan, 1060, 560)) })
test('solving gives way in small steps', () => {
  const g = O.solve(input([10, 8, 6, 6], { sub: true, docks: true }), 'wide'), took: number[] = []; let s
  do { const t = performance.now(); s = g.next(); took.push(performance.now() - t) } while (!s.done)
  took.sort((a, b) => a - b); assert.ok(took[Math.floor(took.length * .99)] < 8, 'a step is far shorter than a frame'); assert.ok(took.length > 500)
})

test('a project without bots has its page too, and its first bot finds a place', () => {
  const O = (globalThis as any).BotMapOpen || (globalThis as any).window?.BotMapOpen, projects = ['left', 'right'].map((dir, i) => ({ id: 'p' + i, title: 'P' + i, dir, groups: [] }))
  for (const view of ['all', 'p0']) {
    const input = { view, style: 'scatter', projects, bots: [] as any[] }, plan = O.run(O.solve(input, 'wide')); assert.ok(plan); assert.deepEqual(plan.seats, {})
    const more = { ...input, bots: [{ id: 'first', proj: 'p0', grp: '', dock: '' }] }, next = O.extend(plan, more) || O.run(O.solve(more, 'wide')); assert.ok(next.seats.first)
  }
})
test('cards are as wide as their names, and longer names move nobody', () => {
  const NAMES = ['Oak', 'Translation helper', 'on-call handoff', '번역 도우미', 'Morning notes and mail']
  for (const [l, o] of [[[], { loose: 12 }], [[9, 8], {}], [[9, 8], { sub: true, docks: true }]] as any) for (const [W, H] of WINDOWS) {
    const inp = input(l, o); inp.bots.forEach((b, i) => { b.w = O.cardW(NAMES[i % 5]) }); const plan = O.run(O.solve(inp, O.shapeFor(W, H))), q = O.place(plan, W, H, inp.bots.map(b => b.id)); clear(plan, inp, W, H, 'names ' + l)
    for (const b of inp.bots) { const s = q.seats.get(b.id); assert.ok(s.form !== 1 || s.w >= b.w - 1, `${b.id}: ${s.w} of ${b.w}`) }
    const more = input(l, { ...o, loose: (o.loose || 0) + 1 }); more.bots.forEach((b, i) => { b.w = inp.bots.find(x => x.id === b.id)?.w ?? 200 }); const next = O.extend(plan, more); assert.ok(next, `room for one more: ${l} ${W}x${H}`); for (const b of inp.bots) assert.deepEqual(next.seats[b.id].slice(0, 2), plan.seats[b.id].slice(0, 2))
  }
})
test('a tall map with four projects is a map, not lists: few cards stand right below another', () => {
  for (const l of [[8, 8, 7, 7], [12, 11, 11, 11], [10, 8, 6, 6]]) assert.ok(O.listed(O.run(O.solve(input(l), 'tall'))) <= .3, l.join())
})

const LONG = ['Oak', 'Translation helper', 'on-call handoff', 'Morning notes and mail', 'Bills'], named = (inp: any) => { inp.bots.forEach((b: any, i: number) => { b.w ??= O.cardW(LONG[i % 5]) }); return inp }
const px = (plan: any, W: number, H: number) => { const q = O.place(plan, W, H); return new Map([...q.seats].map(([id, s]: any) => [id, [s.x * q.base, s.y * q.base]])) as Map<string, number[]> }
test('one and two more bots in any group, or in a new one: nobody is placed anew, in no shape', () => {
  for (const l of [[9, 6], [16, 14], [9, 8, 7, 6], [14, 12], [5, 4]]) for (const shape of ['wide', 'mid', 'tall']) {
    const inp = named(input(l, { sub: true, docks: true })), base = O.run(O.solve(inp, shape)), windows = [O.SHAPES[shape], [O.SHAPES[shape][0] * 1.3, O.SHAPES[shape][1]], [O.SHAPES[shape][0], O.SHAPES[shape][1] * 1.4]]
    for (const g of new Set([...inp.bots.filter((b: any) => b.proj).map((b: any) => b.proj + '/' + b.grp), ...inp.projects.map((p: any) => p.id + '/ungrouped')])) {
      const [proj, grp] = (g as string).split('/'); let plan = base, now = inp
      for (let i = 0; i < 2; i++) {
        now = { ...now, bots: [...now.bots, { id: 'new' + i, proj, grp, dock: '', w: 130 }] }; plan = O.extend(plan, now); assert.ok(plan, `${l} ${shape} ${g}: room for ${i + 1}`)
        for (const [W, H] of windows) { clear(plan, now, W, H, `${l} ${shape} ${g} +${i + 1}`); const was = px(base, W, H); for (const [id, p] of px(plan, W, H)) if (was.has(id)) { const q = was.get(id)!; assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < (plan.far > base.far ? 30 : .2), `${l} ${shape} ${g}: ${id} stays`) } }
      }
    }
  }
})
test('four projects and bots of none in a tall window: the ones in the corners are clear of the projects, and stay on the map', () => {
  for (const [l, loose] of [[[10, 2, 3, 7], 2], [[10, 4, 3, 7], 4], [[8, 6, 5, 9], 3], [[5, 5, 10, 4], 4], [[9, 2, 2, 10], 10]] as any) for (const [W, H] of [[720, 1040], [744, 1060], [1060, 560]]) for (const by of [0, 1, 2, 3, 4]) {
    const inp = input(l, { loose }); inp.bots.forEach((b: any, i: number) => { b.w = O.cardW(LONG[(i + by) % 5]) }); const plan = O.run(O.solve(inp, O.shapeFor(W, H))); clear(plan, inp, W, H, `${l} + ${loose}, ${W}, names ${by}`); assert.deepEqual(O.extend(plan, inp), plan, 'and nothing changes when they are looked at again')
  }
})
test('a shared bot that comes later stands free, or the map is worked out anew; two that change roles are both there', () => {
  const role = (inp: any, top: string, low: string) => ({ ...inp, bots: inp.bots.map((b: any) => ({ ...b, dock: b.id === top ? 'top' : b.id === low ? 'low' : '' })) })
  for (const [l, o] of [[[9, 9], {}], [[4, 4, 4, 4], {}], [[6, 5, 4], { view: 'p2', sub: true }], [[6, 5, 4, 4], { view: 'p3' }], [[16, 14], { sub: true }]] as any) for (const shape of ['wide', 'mid', 'tall']) for (const dock of ['top', 'low']) {
    const inp = named(input(l, o)), base = O.run(O.solve(inp, shape)), more = { ...inp, bots: [...inp.bots, { id: 'owner', proj: '', grp: '', dock, w: 120 }] }, plan = O.extend(base, more) || O.run(O.solve(more, shape)); clear(plan, more, ...(O.SHAPES[shape] as [number, number]), `${l} ${shape} ${dock}`)
  }
  const inp = input([6, 5], { loose: 2 }), one = role(inp, 'l0', ''), two = role(inp, 'l1', 'l0'), plan = O.run(O.solve(one, 'wide')), next = O.extend(plan, two) || O.run(O.solve(two, 'wide'))
  assert.deepEqual([next.seats.l0[7], next.seats.l1[7]], ['low', 'top']); clear(next, two, 1560, 640, 'roles changed')
})
test('a project that gets a longer name: the name finds a free place and nobody moves', () => {
  for (const l of [[9, 8], [5, 7], [10, 6], [16, 14]]) for (const sub of [false, true]) for (const shape of ['wide', 'mid', 'tall']) {
    const inp = named(input(l, { sub, docks: true })); inp.projects.forEach((p: any) => { p.title = 'Shop' }); const plan = O.run(O.solve(inp, shape)), long = { ...inp, projects: inp.projects.map((p: any) => ({ ...p, title: 'Web shop for our customers' })) }, next = O.extend(plan, long)
    { const was = px(plan, ...(O.SHAPES[shape] as [number, number])); for (const [id, q] of px(next, ...(O.SHAPES[shape] as [number, number]))) assert.ok(Math.hypot(q[0] - was.get(id)![0], q[1] - was.get(id)![1]) < (next.far > plan.far ? 30 : .01), id) } clear(next, long, ...(O.SHAPES[shape] as [number, number]), `${l} ${sub} ${shape}`)
  }
})
test('a page of one project does not change with the projects beside it', () => { const at = (l: number[]) => O.run(O.solve(input(l, { view: 'p0', docks: true }), 'wide')); assert.deepEqual(spots(at([8, 5])), spots(at([8, 5, 4]))) })
test('the shape that shows stays until another one is clearly better', () => {
  const run = (from: number, to: number, H: number) => { let up = O.shapeFor(from, H), n = 0; for (let W = from; W !== to; W += Math.sign(to - from)) { const s = O.shapeFor(W, H, up); if (s !== up) n++; up = s } return [up, n] }
  assert.deepEqual(run(1700, 1100, 700), ['mid', 1]); assert.deepEqual(run(1100, 1700, 700), ['wide', 1])
  for (const H of [560, 640, 760, 1040]) for (let W = 700; W < 2200; W += 3) { const s = O.shapeFor(W, H); assert.equal(O.shapeFor(W + 12, H, s), O.shapeFor(W - 12, H, O.shapeFor(W + 12, H, s)), `${W}x${H}`) }
})

// ---- Working plans out and keeping them (map-scene.js) ----
;(globalThis as any).MessageChannel = class { port1: any = {}; port2 = { postMessage: () => setTimeout(() => this.port1.onmessage()) } }
const M = () => (globalThis as any).BotMapScene, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
await import(new URL('./map-scene.js', import.meta.url).href)
function scenes(o: any = {}) { const kept: any = o.kept === undefined ? {} : o.kept, s: any = { kept, ready: 0, saved: 0 }; s.it = M().create({ kept: () => s.kept, keep: (sig: string, p: any) => { s.saved++; if (o.full) throw Error('no'); s.kept[sig] = JSON.parse(JSON.stringify(p)) }, ready: () => s.ready++ }); s.at = (inp: any, W = 1560, H = 640) => s.it.place(inp, W, H, new Map(inp.bots.map((b: any) => [b.id, '1:' + b.grp])), [-1, 1, 9]); s.until = async (n: number) => { for (const t = Date.now(); s.ready < n && Date.now() - t < 9000;) await wait(5); assert.ok(s.ready >= n, 'ready is told') }; return s }
const quietly = async (f: () => Promise<void>) => { const was = console.error; console.error = () => {}; try { await f() } finally { console.error = was } }
test('the map is told when a plan is there, also when it could not be saved or worked out, and the same is not tried for ever', () => quietly(async () => {
  const inp = named(input([6, 5])), a = scenes({ full: true }); assert.equal(a.at(inp), null); await a.until(1); assert.ok(a.at(inp), 'not saved, and yet there')
  const b = scenes({ kept: null }); assert.equal(b.at(inp), null); await wait(80); assert.equal(b.ready, 0, 'nothing is worked out before the kept ones are known'); b.kept = {}; b.at(inp); await b.until(1); assert.ok(b.at(inp))
  const solve = O.solve; let n = 0; O.solve = function* () { n++; yield; throw Error('broken') }
  try { const c = scenes(); c.at(inp); await c.until(1); for (let i = 0; i < 5; i++) { assert.equal(c.at(inp), null); await wait(10) } assert.equal(n, 1, 'once for the same bots'); c.at({ ...inp, bots: inp.bots.slice(1) }); await c.until(2); assert.equal(n, 2) } finally { O.solve = solve }
}))
test('far more bots than any map is made for still get one', { timeout: 60000 }, () => { const inp = input([5, 5, 5, 5], { loose: 130 }), plan = O.run(O.solve(inp, 'mid')); assert.ok(plan); assert.equal(Object.keys(plan.seats).length, 150) })
test('while another shape is worked out the one that shows goes on; when a plan had to be made anew the old one comes back with the bots it was for', async () => {
  const s = scenes(), inp = named(input([9, 6], { sub: true, docks: true })); s.at(inp); await s.until(1); const wide = s.at(inp); assert.equal(wide.shape, 'wide'); assert.equal(s.at(inp, 1060, 560).shape, 'wide'); await s.until(2); assert.equal(s.at(inp, 1060, 560).shape, 'mid'); s.it.anew()
  let now = inp, i = 0; const px = (q: any) => new Map([...q.look].map(([id, l]: any) => [id, [l.x * q.base / q.reach[1], l.y * q.base / q.reach[1]]])) as Map<string, number[]>, first = px(wide)
  while (s.at(now)) { now = { ...now, bots: [...now.bots, { id: 'x' + i++, proj: '', grp: '', dock: '', w: 200 }] }; assert.ok(i < 80, 'at some time there is no room') }
  await s.until(3); const full = s.at(now); assert.ok(full); const saved = s.kept; const t = scenes({ kept: saved }) // after a restart too
  const less = { ...now, bots: now.bots.slice(0, -1) }, near = px(t.at(less)); for (const [id, p] of first) assert.ok(Math.hypot(near.get(id)![0] - p[0], near.get(id)![1] - p[1]) < 90, id + ' is back when the last one leaves: ' + [p, near.get(id)])
  const back = px(t.at(inp)); for (const [id, p] of first) assert.ok(Math.hypot(back.get(id)![0] - p[0], back.get(id)![1] - p[1]) < .2, id + ' is back when all have left')
})
test('map-scene.js without map-open.js counts as lost too, so both are asked for again', async () => { const was = O; delete (globalThis as any).BotMapOpen; try { const { readFileSync } = await import('node:fs'); assert.throws(() => new Function('window', readFileSync(new URL('./map-scene.js', import.meta.url), 'utf8'))(globalThis)) } finally { (globalThis as any).BotMapOpen = was } })
test('the map\'s own buttons stay free, also when a large map is seen from farther', () => {
  for (const [l, o] of [[[1, 40, 1], {}], [[1, 40, 1, 1], {}], [[1, 40], {}], [[], { loose: 75 }], [[], { loose: 80 }], [[], { loose: 64, style: 'orbit' }]] as any) for (const [W, H] of [[1060, 560], [984, 560], [1560, 640]]) { const inp = named(input(l, o)); clear(O.run(O.solve(inp, O.shapeFor(W, H))), inp, W, H, `${l} ${o.loose || ''} ${W}`) }
})
