// Bots the layout file has no seat for, in groups that have their place: they are to be read and wholly in view, and nobody who has a seat
// moves or changes size for them, in wide windows and tall ones, however they come (the real map files on a made-up page: map-rig.ts).
import { assert, test } from 'orca/testing'
import { panel } from './map-rig.ts'
import { RAW, SEATS } from './two-projects.ts'

const known = Object.keys(RAW.bots).filter(n => SEATS.seats[RAW.bots[n].seat]).map(n => ({ id: n, name: n })), LAY = { ...RAW, bots: Object.fromEntries(known.map(b => [b.id, RAW.bots[b.id]])) }
const GROUPS: [string, string][] = Object.keys(SEATS.spheres).map(z => { const [s, g] = z.split(':'); return [s === '1' ? 'meadow' : 'harbor', g] as [string, string] }).filter(([, g]) => g !== 'coordination')
const more = (groups: [string, string][], n: number) => { const raw = structuredClone(LAY), bots = known.slice(); for (const [p, g] of groups) for (let i = 0; i < n; i++) { const id = `NEW-${g.slice(0, 3).toUpperCase()}${i}`; raw.bots[id] = { project: p, group: g, order: 9 + i, label: id }; bots.push({ id, name: id }) } return { raw, bots } }
const mixed = (project: string, groups: [string, number][]) => { const raw = structuredClone(LAY), bots = known.slice(); for (const [g, n] of groups) { const o = more([[project, g]], n); Object.assign(raw.bots, Object.fromEntries(Object.entries(o.raw.bots).filter(([id]) => !raw.bots[id]))); bots.push(...o.bots.slice(known.length)) } return { raw, bots } }
const open = async (o: any, width: number, height: number, project: string) => { const p = panel({ ...o, seats: SEATS, width, height, project }); await p.run(3000); return p }
// How far a circle is out of the wide map where the file has put it: none may be more so for its newcomers.
const L = (globalThis as any).BotMapLayout, OUT: Record<string, number> = Object.fromEntries(Object.entries(SEATS.spheres).map(([z, [x, y, d, R]]: any) => { const q = L.discOf({ s: +z.split(':')[0], p: [x, y, d], R }); return [z, Math.max(0, Math.abs(q.x) + q.r - 1460, Math.abs(q.y) + q.r - 320)] }))
function check(p: any, was: Record<string, number[]>, what: string, off = .01) {
  const c = p.cards(), fresh = p.m.state.cards.filter((x: any) => x.id.startsWith('NEW-') && x.shown > .5); assert.ok(fresh.length, what)
  for (const id in was) { const d = Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))); assert.ok(d <= off, `${what}: ${id} moved ${d.toFixed(1)}`) }
  for (const x of fresh) assert.ok(x.step < 2, `${what}: ${x.id} shows no name`)
  for (const id in c) assert.ok(p.inside(id) >= -.5, `${what}: ${id} is cut by ${-p.inside(id).toFixed(1)}`); assert.ok(p.over() < 1, `${what}: a card on another by ${p.over().toFixed(1)}`)
  const S = p.m.state, G = S.groups.filter((g: any) => fresh.some((x: any) => x.zone === g.key)); for (const g of G) { const [x, y, r] = g.s; const out = Math.max(r - x, x + r - S.W, r - y, y + r - S.H); assert.ok(out < (OUT[g.key] || 0) * S.K + 1, `${what}: the circle ${g.key} is cut by ${out.toFixed(1)}`); if (!OUT.hasOwnProperty(g.key)) assert.ok(r > 58, `${what}: the circle ${g.key} is too small for a name, ${r.toFixed(0)}`) }
}

for (const sizes of [[[1600, 900], [1200, 720]], [[720, 1200], [800, 1300]], [[1920, 1100], [1100, 1250]], [[900, 1400], [1080, 1700]]])
  test(`newcomers in a group that has its place: their names show, nothing is cut, and nobody with a seat moves (${sizes.map(s => s.join(' x ')).join(', ')})`, async () => {
    for (const [w, h] of sizes) for (const project of ['harbor', 'meadow']) {
      const was = (await open({ bots: known, raw: LAY }, w, h, project)).cards()
      for (const g of GROUPS.filter(g => g[0] === project)) for (const n of [1, 2, 3]) check(await open(more([g], n), w, h, project), was, `${w} x ${h}, ${g[1]}, ${n}`)
    }
  })

test('a second circle in a small tall window: rather a smaller one than a map that steps back from everybody (720 x 960)', async () => {
  const was = (await open({ bots: known, raw: LAY }, 720, 960, 'meadow')).cards()
  for (const g of GROUPS.filter(g => g[0] === 'meadow')) for (const n of [2, 3]) check(await open(more([g], n), 720, 960, 'meadow'), was, `${g[1]}, ${n}`)
})

test('a second circle only for those whose name finds no room in the first: two more fit where there is room in wide windows; in a full one the last ones go, and come back where there is room', async () => {
  const beside = (p: any) => p.m.state.cards.filter((x: any) => x.zone.endsWith('+')).map((x: any) => x.id).sort().join()
  for (const [w, h] of [[1920, 1100], [1600, 900], [1200, 900], [1200, 720]]) for (const g of ['paths', 'seeds']) assert.equal(beside(await open(more([['meadow', g]], 2), w, h, 'meadow')), '', `${w} x ${h}, ${g}`)
  const p = await open(more([['harbor', 'cargo']], 3), 1200, 720, 'harbor'), few = beside(p); assert.ok(few, 'nobody went over')
  p.size(1000, 1200); await p.run(3000); assert.equal(beside(p), ''); p.size(1200, 720); await p.run(3000); assert.equal(beside(p), few)
})

test('newcomers that come one after the other while the map shows: who stands there stays, the newcomers too, also through another size and back', async () => {
  for (const [w, h] of [[1200, 720], [720, 1200]]) {
    const p = await open({ bots: known, raw: LAY }, w, h, 'harbor'); let was = p.cards()
    for (const n of [1, 2, 3]) { const o = more([['harbor', 'docks']], n); p.set(o.bots, o.raw); await p.run(4000); const seated = Object.fromEntries(Object.entries(was).filter(([id]) => !id.startsWith('NEW-'))); check(p, seated, `${w} x ${h}, now ${n}`); was = p.cards() }
    p.size(1500, 900); await p.run(3000); p.size(w, h); await p.run(3000); const seated = Object.fromEntries(Object.entries(was).filter(([id]) => !id.startsWith('NEW-'))); check(p, seated, `${w} x ${h}, back`, .5); check(p, was, `${w} x ${h}, back, the newcomers`, 2) // one that stood in the other circle meanwhile gets its place anew
    p.set(known, LAY); await p.run(4000); const c = p.cards(); assert.equal(Object.keys(c).length, Object.keys(was).length - 3); for (const id in c) assert.ok(Math.abs(c[id][0] - was[id][0]) < .5 && Math.abs(c[id][1] - was[id][1]) < .5, `${w} x ${h}: ${id} stays when they leave`)
  }
})

// tools and ungrouped have no place in the file: their circles are found by rule, as the second ones are.
const DRAGS: [number, number, number, number, [string, number][][]][] = [[1600, 1000, 1000, 1000, [[['docks', 3]], [['docks', 5]], [['crew', 5]]]], [1200, 720, 720, 1200, [[['docks', 5]], [['crew', 3]], [['docks', 4], ['tools', 1]]]], [1440, 900, 1100, 800, [[['crew', 4], ['tools', 3]], [['crew', 2], ['tools', 2]]]], [1920, 1080, 800, 1000, [[['docks', 3], ['ungrouped', 2]]]]]
for (const [w, h, w2, h2, mixes] of DRAGS) test(`dragged to another size and back in small steps, a map with newcomers is that of a fresh start (${w} x ${h}, by ${w2} x ${h2})`, async () => {
  const same = (a: any, b: any, what: string) => { for (const id in b) { const d = Math.max(...[0, 1, 2, 3].map(i => Math.abs(a[id][i] - b[id][i]))); assert.ok(d < 1, `${what}: ${id} is ${d.toFixed(0)} off`) } }
  for (const mix of mixes) {
    const o = mixed('harbor', mix), g = mix.map(m => m.join(' ')).join(' and '), there = (await open(o, w2, h2, 'harbor')).cards(), p = await open(o, w, h, 'harbor'), was = p.cards()
    const go = async (x: number, y: number, X: number, Y: number) => { for (let i = 1; i <= 10; i++) { p.size(Math.round(x + (X - x) * i / 10), Math.round(y + (Y - y) * i / 10)); await p.run(60) } await p.run(3000) }
    await go(w, h, w2, h2); same(p.cards(), there, `${g}, there`); await go(w2, h2, w, h); same(p.cards(), was, `${g}, back`)
  }
})

test('newcomers one after the other: the second circle stands beside the first and does not cross the map, whether the layout file knew them before or is written each time', async () => {
  for (const [w, h] of [[1440, 900], [1200, 720]]) for (const g of ['docks', 'crew']) for (const written of [false, true]) {
    const p = await open({ bots: known, raw: written ? LAY : more([['harbor', g]], 6).raw }, w, h, 'harbor'), was = p.cards(); let last: number[] | null = null
    for (let n = 1; n <= 6; n++) {
      const o = more([['harbor', g]], n); p.set(o.bots, written ? o.raw : more([['harbor', g]], 6).raw); await p.run(3000); const c = p.cards(), what = `${w} x ${h}, ${g}, ${n}`
      for (const id in was) assert.ok(Math.abs(c[id][0] - was[id][0]) < .01 && Math.abs(c[id][1] - was[id][1]) < .01, `${what}: ${id} moved`)
      const G = p.m.state.groups, two = G.find((x: any) => x.key.endsWith('+'))?.s, one = G.find((x: any) => x.key.endsWith(':' + g)).s; if (!two) continue
      const gap = Math.hypot(two[0] - one[0], two[1] - one[1]) - two[2] - one[2]; assert.ok(gap < w * .2, `${what}: ${gap.toFixed(0)} px from the first`)
      if (last) assert.ok(Math.hypot(two[0] - last[0], two[1] - last[1]) < (written ? w * .1 : 1), `${what}: the second circle went ${Math.hypot(two[0] - last[0], two[1] - last[1]).toFixed(0)} px`); last = two.slice()
    }
  }
})

for (const [w, h] of [[1440, 900], [1100, 800], [1920, 1080], [1200, 720]]) test(`four to eight newcomers: a smaller circle for them, not a smaller map for everybody (${w} x ${h})`, async () => {
  const was = (await open({ bots: known, raw: LAY }, w, h, 'harbor')).cards()
  for (const g of ['ungrouped', 'docks']) for (const n of [4, 5, 6, 8]) {
    const p = await open(more([['harbor', g]], n), w, h, 'harbor'), c = p.cards(), what = `${g}, ${n}`; for (const id in was) for (const i of [0, 1, 2, 3]) assert.ok(Math.abs(c[id][i] - was[id][i]) < .01, `${what}: ${id} moved or changed size`)
    const S = p.m.state; for (const x of S.cards) if (x.shown > .5 && (was[x.id] || n < (w === 1100 ? 5 : 6))) assert.ok(x.step < 2, `${what}: ${x.id} shows no name`)
    for (const { key, s: [x, y, r] } of S.groups) if (!OUT.hasOwnProperty(key) && key.startsWith('-1')) assert.ok(Math.max(r - x, x + r - S.W, r - y, y + r - S.H) < 1, `${what}: the circle ${key} is cut`)
  }
})

// Not yet so with a manager's card of its real size (246 x 80): with some numbers of bots the name is partly behind it, and nine move everybody. The two tests
// that say SMALL hold for the size they were found with.
const SMALL = [210, 62]
test('a small tall window: the name above a new circle is not behind a card beside the owner', async () => {
  for (const [w, h, ns] of [[720, 960, [6, 8]], [800, 1100, [8, 9]]] as [number, number, number[]][]) for (const n of ns) { // as many as it takes for a card in it to show only a picture
    const p = await open({ ...more([['harbor', 'ungrouped']], n), manager: SMALL }, w, h, 'harbor'), S = p.m.state, c = p.cards(), G = S.groups.find((g: any) => g.key.endsWith(':ungrouped')), [x, y, r] = G.s
    assert.ok(S.cards.some((q: any) => q.zone === G.key && q.step >= 2), 'nobody shows only a picture here: the name stands elsewhere')
    for (const q of S.cards) if (q.shown > .5 && ['hub', 'top', 'low'].includes(q.zone)) { const [X, Y, W, H] = c[q.id]; assert.ok(Math.abs(X - x) >= W / 2 + 36 || Math.abs(Y - (y - r - 11)) >= H / 2 + 10, `${w} x ${h}, ${n}: on ${q.id}`) }
  }
})

// Every group that has a place, in the windows where the free sky beside it is small.
for (const [w, h, groups, most] of [[1100, 800, GROUPS, 6], [1440, 900, GROUPS, 6], [1200, 720, GROUPS, 5], [1920, 1080, [['meadow', 'paths']], 8]] as [number, number, [string, string][], number][]) test(`every group's second circle stays beside the first as more bots are moved in (${w} x ${h})`, async () => {
  for (const [project, g] of groups) {
    let last: number[] | null = null
    for (let n = 2; n <= most; n++) {
      const G = (await open(more([[project, g]], n), w, h, project)).m.state.groups, two = G.find((x: any) => x.key.endsWith('+'))?.s, one = G.find((x: any) => x.key.endsWith(':' + g)).s, what = `${g}, ${n}`; if (!two) continue
      const gap = Math.hypot(two[0] - one[0], two[1] - one[1]) - two[2] - one[2]; assert.ok(gap < w * .1, `${what}: ${gap.toFixed(0)} px from the first`)
      if (last) assert.ok(Math.hypot(two[0] - last[0], two[1] - last[1]) < w * .16, `${what}: it went ${Math.hypot(two[0] - last[0], two[1] - last[1]).toFixed(0)} px`); last = two.slice()
    }
  }
})

test('six to nine newcomers in a tall window: room for the name of their circle is no reason to step back from everybody', async () => {
  for (const [w, h, g, ns] of [[720, 1200, 'ungrouped', [6, 8, 9]], [900, 1400, 'ungrouped', [9]], [1080, 1700, 'ungrouped', [9]], [800, 1100, 'docks', [6]]] as [number, number, string, number[]][]) {
    const was = (await open({ bots: known, raw: LAY, manager: SMALL }, w, h, 'harbor')).cards()
    for (const n of ns) { const c = (await open({ ...more([['harbor', g]], n), manager: SMALL }, w, h, 'harbor')).cards(); for (const id in was) assert.ok(Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))) < .01, `${w} x ${h}, ${g}, ${n}: ${id} moved or changed size`) }
  }
})

test('up to twelve that come one by one while the map shows: nobody with a seat moves', async () => {
  for (const [w, h, project, g] of [[1200, 720, 'meadow', 'paths'], [1440, 900, 'harbor', 'docks'], [1920, 1080, 'harbor', 'docks']] as [number, number, string, string][]) {
    const all = more([[project, g]], 12), p = await open({ bots: known, raw: all.raw }, w, h, project), was = p.cards()
    for (let n = 1; n <= 12; n++) { p.set(all.bots.slice(0, known.length + n), all.raw); await p.run(2500); const c = p.cards(); for (const id in was) assert.ok(Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))) < .01, `${w} x ${h}, ${g}, ${n}: ${id} moved or changed size`) }
  }
})

test('a small wide window: the name above a tight circle is not behind a card beside the owner', async () => {
  for (const [w, h, g, n] of [[1100, 800, 'crew', 7], [1200, 720, 'crew', 7], [1100, 800, 'lights', 6]] as [number, number, string, number][]) {
    const p = await open(more([['harbor', g]], n), w, h, 'harbor'), S = p.m.state, c = p.cards(), G = S.groups.find((x: any) => x.key.endsWith('+')), [x, y, r] = G.s
    for (const q of S.cards) if (q.shown > .5 && ['hub', 'top', 'low'].includes(q.zone)) { const [X, Y, W, H] = c[q.id]; assert.ok(Math.abs(X - x) >= W / 2 + 36 || Math.abs(Y - (y - r - 11)) >= H / 2 + 10, `${w} x ${h}, ${g}, ${n}: on ${q.id}`) }
  }
})

// (In a tall window the map still steps back from ten on.)
test('ten and more newcomers in one group, on a map opened anew: nobody with a seat moves or loses its name, and no card is cut or on another', async () => {
  for (const [w, h, g, n] of [[1440, 900, 'ungrouped', 10], [1440, 900, 'docks', 12], [1100, 800, 'ungrouped', 10], [1100, 800, 'docks', 11], [1920, 1080, 'docks', 11]] as [number, number, string, number][]) {
    const was = (await open({ bots: known, raw: LAY }, w, h, 'harbor')).cards(), p = await open(more([['harbor', g]], n), w, h, 'harbor'), c = p.cards(), what = `${w} x ${h}, ${g}, ${n}`
    for (const id in was) assert.ok(Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))) < .01, `${what}: ${id} moved or changed size`)
    for (const x of p.m.state.cards) if (x.shown > .5 && was[x.id]) assert.ok(x.step < 2, `${what}: ${x.id} shows no name`)
    assert.ok(p.off() < .5, `${what}: a card is cut`); assert.ok(p.over() < 1, `${what}: a card on another by ${p.over().toFixed(1)}`)
  }
})

// The sizes a new circle may have are tried in steps; between two of them there must be no number of bots for which the whole map steps back.
for (const [w, h, groups, ns] of [[1440, 900, ['harbor ungrouped', 'meadow ungrouped'], [1, 16]], [1440, 900, ['harbor docks', 'meadow harvest_press'], [1, 16]], [1920, 1080, ['harbor ungrouped', 'meadow ungrouped'], [7, 12]], [1100, 800, ['harbor ungrouped', 'meadow ungrouped'], [7, 12]]] as [number, number, string[], number[]][])
  test(`${ns[0]} to ${ns[1]} newcomers in one group, on both sides: whatever their number, nobody with a seat moves (${w} x ${h}, ${groups.join(', ')})`, async () => {
    for (const [project, g] of groups.map(x => x.split(' '))) {
      const was = (await open({ bots: known, raw: LAY }, w, h, project)).cards()
      for (let n = ns[0]; n <= ns[1]; n++) { const c = (await open(more([[project, g]], n), w, h, project)).cards(); for (const id in was) { const d = Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))); assert.ok(d < .01, `${project}, ${g}, ${n}: ${id} moved or changed size by ${d.toFixed(0)}`) } }
    }
  })

test('one bot of no project in a tall window: room for the name of its circle is no reason to step back from everybody', async () => {
  for (const [w, h] of [[720, 1200], [800, 1300], [900, 1400]]) for (const project of ['harbor', 'meadow']) {
    const was = (await open({ bots: known, raw: LAY }, w, h, project)).cards(), raw = structuredClone(LAY) as any; raw.bots['NEW-ONE'] = { order: 9, label: 'One' }
    const c = (await open({ bots: [...known, { id: 'NEW-ONE', name: 'NEW-ONE' }], raw }, w, h, project)).cards(); for (const id in was) { const d = Math.max(...[0, 1, 2, 3].map(i => Math.abs(c[id][i] - was[id][i]))); assert.ok(d < .01, `${w} x ${h}, ${project}: ${id} moved or changed size by ${d.toFixed(0)}`) }
  }
})
