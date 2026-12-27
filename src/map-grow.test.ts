// The open map's plan while the layout file is being written: groups that come, go or get another name, and names that get longer.
import assert from 'node:assert/strict'
import test from 'node:test'
import { made, O, panel } from './map-rig.ts'
const copy = (o: any) => structuredClone(o), WINDOWS = [[1600, 900], [1100, 800], [760, 1300]]
const shown = async (o: any) => { const p = panel(o); await p.run(); return p }, planOf = (p: any) => { const w = p.m.state.frame.w; return Object.values(p.ev('mapPlans')).find((x: any) => x.w === w && x.sig === O.sigOf(p.ev('openInput(ui.project)'), x.shape)) as any }
const box = (s: any) => { const [w, h] = O.half(s[3], s[6] || 1); return { x: s[0], y: s[1], w: s[8] ? s[8] / O.SIZES[s[3]][2] * w : w, h } }
// Nothing lies on anything, everyone is in the circle of their group, circles that hold nobody are gone.
function sound(p: any, say: string) {
  const plan = planOf(p), input = p.ev('openInput(ui.project)'), X = plan.w / 2 * plan.far, Y = plan.h / 2 * plan.far, all = input.bots.map((b: any) => [b, plan.seats[b.id]])
  for (const [b, s] of all) { assert.ok(s, `${say}: ${b.id} has a place`); const q = box(s); assert.ok(Math.abs(q.x) + q.w <= X + 1 && Math.abs(q.y) + q.h <= Y + 1, `${say}: ${b.id} is on the map`); const c = plan.circles[b.proj + '/' + (b.grp || '-')]; if (c) assert.ok(Math.hypot(Math.abs(q.x - c[0]) + q.w, Math.abs(q.y - c[1]) + q.h) <= c[2] + 1.5, `${say}: ${b.id} in its circle`); for (const [d, t] of all) if (d.id < b.id) assert.ok(O.gap(q, box(t)) > -.6, `${say}: ${b.id} on ${d.id}`) }
  for (const k of Object.keys(plan.circles)) assert.ok(Object.values(plan.seats).some((s: any) => s[4] + '/' + (s[5] || '-') === k), `${say}: circle ${k} is empty`)
}
const small = (p: any) => { const plan = planOf(p), l = p.ev('openInput(ui.project)').bots.map((b: any) => plan.seats[b.id]); return { icons: l.filter((s: any) => O.SIZES[s[3]][0] === 2).length, far: plan.far, name: Math.min(...l.filter((s: any) => O.SIZES[s[3]][0] < 2).map((s: any) => 14 * O.SIZES[s[3]][1] * (s[6] || 1) / plan.far)) } }

test('a bot the file does not name yet, then given its group, then the next: no card is larger than its circle', async () => {
  for (const [width, height] of WINDOWS.slice(1)) for (const n of [16, 24]) for (const g of ['docks', 'crew']) {
    const { bots, raw } = made(n + 2, 2), [a, b] = [bots[n], bots[n + 1]], first = copy(raw); delete first.bots[a.id]; delete first.bots[b.id]
    const p = await shown({ bots: bots.slice(0, n), raw: first, width, height }), say = `${width} ${n} ${g}`; const r1 = copy(first); r1.bots[a.id] = { name: a.name, project: 'harbor' }; p.set(bots.slice(0, n + 1), r1); await p.run(); sound(p, say + ' one')
    const r2 = copy(r1); r2.bots[a.id].group = g; p.set(bots.slice(0, n + 1), r2); await p.run(); sound(p, say + ' grouped'); const r3 = copy(r2); r3.bots[b.id] = { name: b.name, project: 'harbor' }; p.set(bots, r3); await p.run(); sound(p, say + ' next')
  }
})
test('groups written for the first time, or taken away: about as good as a map made new', async () => {
  for (const [width, height] of WINDOWS) for (const n of width === 1600 ? [17, 30] : [17]) for (const first of [true, false]) {
    const o = (g: boolean) => made(n, 2, g, { width, height }), fresh = small(await shown(o(!first))), p = await shown(o(first)); p.set(o(!first).bots, o(!first).raw); await p.run(6000); const now = small(p), say = `${width} ${n} ${first ? 'taken away' : 'written'}: ${JSON.stringify([now, fresh])}`
    sound(p, say); assert.ok(now.icons <= fresh.icons && now.name > fresh.name - 1.5, say)
  }
})
// One group per project that holds all, or all but the manager; and one project that never had a group. Worker cards stand by their own bots.
test('all groups of a project taken away: no unseen circle stays, and the workers are with their own bots', async () => {
  for (const lead of [-1, 0, 5]) for (const from of [['a', 'b'], ['a']]) for (const to of [[], ['b']]) for (const width of [1600, 1920]) {
    if (to.length && from.length < 2) continue
    const mk = (g: string[]) => { const bots: any[] = [], raw: any = { projects: ['a', 'b'].map(id => ({ id, name: id === 'a' ? 'Shop' : 'Harbor', groups: g.includes(id) ? [{ id: 'g', name: 'Build' }] : [] })), bots: {} }; for (const p of ['a', 'b']) for (let i = 0; i < 6; i++) { const id = p + i; bots.push({ id, name: 'Bot ' + id }); raw.bots[id] = { name: 'Bot ' + id, project: p, ...(i === lead ? { role: 'manager' } : g.includes(p) ? { group: 'g' } : {}) } } return { bots, raw } }
    const p = await shown({ ...mk(from), width, height: 900 }), m = mk(to), say = `${lead} ${from} to ${to} ${width}`; p.set(m.bots, m.raw); await p.run(6000); sound(p, say)
    assert.deepEqual([...new Set(Object.keys(planOf(p).circles).map(k => k[0]))], to, say); p.set(mk(from).bots, mk(from).raw); await p.run(6000); sound(p, say + ' and back')
  }
})
test('the place of a bot that left before the first group is not taken for one in a circle', async () => {
  for (const n of [3, 4]) {
    const bots = [...Array.from({ length: 6 }, (_, i) => 'a' + i), ...Array.from({ length: n }, (_, i) => 'b' + i), 'b9'].map(id => ({ id, name: 'Bot ' + id })), raw = (g: string[]) => ({ projects: [{ id: 'a', name: 'Shop' }, { id: 'b', name: 'Harbor', groups: g.length ? [{ id: 'g', name: 'Build' }] : [] }], bots: Object.fromEntries(bots.map(b => [b.id, { name: b.name, project: b.id[0], ...(g.includes(b.id) ? { group: 'g' } : {}) }])) }), but = (...x: string[]) => bots.filter(b => !x.includes(b.id))
    const p = await shown({ bots: but('b9'), raw: raw([]), width: 1920, height: 1000 }), gone = Array.from({ length: n - 2 }, (_, i) => 'b' + (i + 2)); p.set(but('b9', ...gone), raw([])); await p.run(); p.set(but('b9', ...gone), raw(['b0', 'b1'])); await p.run(); sound(p, n + ' first group'); p.set(but(...gone), raw(['b0', 'b1'])); await p.run(); sound(p, n + ' next bot'); p.set(but('b9', ...gone), raw([])); await p.run(); p.set(but(...gone), raw([])); await p.run(); sound(p, n + ' no group, next bot')
  }
})
test('a group with another id keeps its circle: nobody moves', async () => {
  for (const [width, height] of WINDOWS) { const o = made(24, 2, true, { width, height }), p = await shown(o), was = p.cards(), raw = copy(o.raw); raw.projects[0].groups[0].id = 'piers'; for (const b of Object.values(raw.bots) as any[]) if (b.group === 'docks') b.group = 'piers'; p.set(o.bots, raw); await p.run(); sound(p, width + ''); assert.deepEqual(Object.entries(p.cards()).filter(([k, c]: any) => Math.hypot(c[0] - was[k][0], c[1] - was[k][1]) > .5), []) }
})
test('a project name made longer and short again gives the old map back', async () => {
  let back = 0; for (const [width, height] of WINDOWS) for (const n of [24, 30]) { const o = made(n, 3, true, { width, height }), p = await shown(o), was = p.cards(), far = planOf(p).far, raw = copy(o.raw); for (const x of raw.projects) x.name = 'Web shop for our customers'; p.set(o.bots, raw); await p.run(); if (planOf(p).far > far) back++; p.set(o.bots, o.raw); await p.run(); for (const [k, c] of Object.entries(p.cards()) as any) assert.ok(Math.hypot(c[0] - was[k][0], c[1] - was[k][1]) < 1, `${width} ${n} ${k}`) }
  assert.ok(back, 'the map stepped back at least once')
})
test('worked out anew and then stepped back: when those who came have left, the first map is back', async () => {
  for (const [width, height] of WINDOWS) {
    const { bots, raw } = made(30, 2, true), third = { id: 'quarry', name: 'Quarry', color: '#db6d28' }, r = copy(raw); r.projects.push(third); for (const b of bots.slice(17)) r.bots[b.id] = { name: b.name, project: 'quarry' }
    const p = await shown({ bots: bots.slice(0, 17), raw: r, width, height }), was = p.cards(), far = planOf(p).far; let n = 17; do { p.set(bots.slice(0, ++n), r); await p.run() } while (n < 30 && planOf(p).far <= (planOf(p).solved || far)); assert.ok(n > 18 && planOf(p).before?.before, `${width}: ${n}`)
    p.set(bots.slice(0, 17), r); await p.run(); for (const [k, c] of Object.entries(p.cards()) as any) assert.ok(Math.hypot(c[0] - was[k][0], c[1] - was[k][1]) < 1, `${width} ${k}`)
  }
})
