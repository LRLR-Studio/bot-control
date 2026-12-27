// Seats on the bot map when bots come, go, change groups or are not known (map-layout.js; seats found ahead of time: two-projects.ts). The rules that
// always hold: the owner in the middle, the managers beside, LEAD above and HELPER below; no card on another, so no name is
// hidden; the owner's lines never behind a manager; a bot that stays keeps its seat to the last digit.
import { assert, test } from 'orca/testing'
import './map-layout.js'
import { SEATS } from './two-projects.ts'

const L = (globalThis as any).BotMapLayout

type Bot = { id: string, key: string, side: number, grp: string, hub?: boolean, top?: boolean, low?: boolean, w: number, h: number, order: number }
const bot = (key: string, side: number, grp: string, extra: any = {}): Bot => ({ id: 'id:' + key, key, side, grp, w: 166, h: 54, order: 50, ...extra })
const ME: Bot = { id: 'ME', key: 'ME', side: 0, grp: '', w: 116, h: 126, order: -1 }
// Every bot the seats file knows, as the panel would hand them over.
const known = (): Bot[] => [ME, ...Object.entries(SEATS.seats).map(([key, [zone]]: any, i) => {
  if (zone === 'top' || zone === 'low') return bot(key, 0, 'shared', { [zone]: true, order: i })
  const side = zone === 'hub' ? key.startsWith('meadow') ? 1 : -1 : +zone.split(':')[0]
  return bot(key, side, zone === 'hub' ? 'coordination' : zone.split(':')[1], zone === 'hub' ? { hub: true, w: 200, h: 70, order: i } : { order: i })
})]
const crowd = (side: number, groups: [string, number][], tag = 'x') => groups.flatMap(([g, n]) => Array.from({ length: n }, (_, i) => bot(`${tag}-${side}-${g}-${i}`, side, g)))
const place = (seats: any, bots: Bot[]) => { const t = performance.now(), r = seats.place(bots); return { ...r, ms: performance.now() - t, bots } }

function check(r: any, what: string) {
  const on = r.bots.map((b: Bot) => ({ b, q: L.homeBox(r.seats.get(b.id), b.side, b.w, b.h, r.spheres.get(L.zoneOf(b))) }))
  for (const a of on) for (const b of on) if (a.b.id < b.b.id && (!a.b.side || !b.b.side || a.b.side === b.b.side)) {
    const x = a.q.w + b.q.w - Math.abs(a.q.x - b.q.x), y = a.q.h + b.q.h - Math.abs(a.q.y - b.q.y)
    assert.ok(x <= 0 || y <= 0, `${what}: ${a.b.key} and ${b.b.key} lie on each other by ${Math.min(x, y).toFixed(1)}`)
  }
  assert.deepEqual(r.seats.get('ME'), [0, 0, 0], what + ': Sam in the middle')
  const me = on.find((o: any) => o.b.id === 'ME'), row = (o: any) => [o.b.id, o.q.x, o.q.y, o.q.w, o.q.h, !!o.b.hub]
  for (const o of on) if (o !== me) {
    const cards = on.filter((c: any) => !c.b.side || !o.b.side || c.b.side === o.b.side), [, , x, y, u, v] = L.join(row(me), row(o), cards.map(row), null)
    for (const h of cards) if (h.b.hub && h !== o) assert.ok(!L.segHits(x, y, u, v, h.q.x - h.q.w, h.q.y - h.q.h, h.q.x + h.q.w, h.q.y + h.q.h), `${what}: Sam's line to ${o.b.key} runs behind ${h.b.key}`)
    if (o.b.side) assert.ok(Math.sign(o.q.x) === o.b.side, `${what}: ${o.b.key} is on its own side`)
  }
  for (const o of on) if (o.b.hub) assert.ok(Math.abs(o.q.x) < 420, what + ': the manager is beside Sam')
  return r
}
const same = (a: any, b: any, ids: string[], what: string) => { for (const id of ids) assert.deepEqual(b.seats.get(id), a.seats.get(id), `${what}: ${id} kept its seat`) }

test('seats: the bots of the seats file stand where it says, by the rules', () => {
  const r = check(place(L.createSeats(SEATS), known()), 'known')
  for (const b of r.bots) if (b.id !== 'ME') assert.deepEqual(r.seats.get(b.id), SEATS.seats[b.key].slice(1), b.key)
  assert.deepEqual(r.reach, { '-1': 1, 1: 1 }); assert.deepEqual(r.found, [])
})

test('seats: bots come, one by one and many at once; who was there stays to the last digit', () => {
  const s = L.createSeats(SEATS); let r = place(s, known())
  for (const more of [[bot('new-a', -1, 'docks')], [bot('new-b', 1, 'seeds'), bot('new-c', 1, 'harvest_press')], crowd(-1, [['cargo', 2], ['lights', 3]]), [bot('new-d', -1, 'coordination')]]) {
    const next = check(place(s, [...r.bots, ...more]), 'plus ' + more.map(b => b.key).join()); same(r, next, r.bots.map((b: Bot) => b.id), 'a new bot'); r = next
    assert.ok(next.ms < 250, `found in ${next.ms.toFixed(0)} ms`)
  }
})

test('seats: a bot that leaves moves nobody, and finds its seat again when it returns; a new name changes nothing', () => {
  const s = L.createSeats(SEATS), all = [...known(), bot('guest', 1, 'paths')], a = place(s, all), gone = ['id:guest', a.bots[6].id, a.bots[20].id]
  const b = check(place(s, all.filter(x => !gone.includes(x.id))), 'three left'); same(a, b, b.bots.map((x: Bot) => x.id), 'one left')
  const c = check(place(s, all.map(x => ({ ...x, order: 99 - x.order }))), 'back, in another order'); same(a, c, all.map(x => x.id), 'back again')
})

test('seats: a group nobody knows gets its own sphere in free sky; a bot that changes groups moves alone', () => {
  const s = L.createSeats(SEATS), a = place(s, known())
  const b = check(place(s, [...known(), ...crowd(1, [['never_seen', 3]]), ...crowd(-1, [['ungrouped', 1]]), bot('mystery', 0, 'ungrouped')]), 'unknown groups')
  same(a, b, a.bots.map((x: Bot) => x.id), 'unknown groups'); assert.ok(b.spheres.has('1:never_seen') && b.spheres.has('-1:ungrouped') && b.spheres.has('0:ungrouped'))
  const mover = b.bots.find((x: Bot) => x.side === 1 && x.grp === 'seeds')!, c = check(place(s, b.bots.map((x: Bot) => x === mover ? { ...x, grp: 'paths' } : x)), 'another group')
  assert.notDeepEqual(c.seats.get(mover.id), b.seats.get(mover.id)); same(b, c, b.bots.filter((x: Bot) => x !== mover).map((x: Bot) => x.id), 'another group')
})

test('seats: twice the bots fit by the rules; the view steps back, nobody who was there moves', () => {
  const s = L.createSeats(SEATS), a = place(s, known()), twins = known().filter(b => b.id !== 'ME' && !b.hub && !b.top && !b.low).map(b => ({ ...b, id: b.id + '2', key: b.key + '-2' }))
  const b = check(place(s, [...a.bots, ...twins]), 'doubled'); same(a, b, a.bots.map((x: Bot) => x.id), 'doubled')
  for (const k of ['-1', '1']) assert.ok(b.reach[k] >= 1 && b.reach[k] < 2, `side ${k} reaches ${b.reach[k].toFixed(2)}`)
  assert.ok(b.ms < 1500, `${twins.length} seats found in ${b.ms.toFixed(0)} ms`)
})

test('seats: without a seats file, any team stands by the same rules, the same in every window', () => {
  const teams: [string, Bot[]][] = [
    ['one manager', [ME, bot('m', -1, 'coordination', { hub: true, w: 200, h: 70 })]],
    ['nobody but Sam', [ME]],
    ['the known team', known()],
    ['no manager, one big group', [ME, ...crowd(-1, [['all', 14]])]],
    ['many small groups', [ME, bot('m', 1, 'c', { hub: true, w: 200, h: 70 }), ...crowd(1, Array.from({ length: 11 }, (_, i) => ['g' + i, 1 + i % 3] as [string, number]))]],
    ['two managers on a side', [ME, bot('m', -1, 'c', { hub: true, w: 200, h: 70 }), bot('m2', -1, 'c'), ...crowd(-1, [['c', 2], ['d', 4]])]]
  ]
  for (const [name, bots] of teams) {
    const a = check(place(L.createSeats(null), bots), name), b = place(L.createSeats(undefined), bots.slice())
    same(a, b, bots.map(x => x.id), name + ', another window'); assert.ok(a.ms < 1500, `${name}: ${a.ms.toFixed(0)} ms`)
  }
})

test('chats and workers: a place found once is kept while its bot stands still; 120 workers of one bot find theirs', () => {
  const s = L.createSeats(SEATS), r = place(s, known()), world = () => r.bots.map((b: Bot) => ({ id: b.id, side: b.side, zone: L.zoneOf(b), w: b.w, h: b.h, p: r.seats.get(b.id), title: b.grp })), spots = L.createSpots(), id = 'id:meadow-otter'
  spots.setWorld(world(), r.spheres, [])
  const want = (n: number) => Array.from({ length: n }, (_, i) => ({ id, name: 'w' + i, kind: 'work', n: i })), t = performance.now()
  assert.equal(spots.fill(want(120)), 0); assert.ok(performance.now() - t < 3000)
  const first = want(120).map(w => spots.at(id, w.name)); assert.ok(first.every(p => p.every(Number.isFinite)))
  spots.setWorld(world(), r.spheres, []); spots.fill(want(126)); const kept = want(120).filter((w, i) => JSON.stringify(spots.at(id, w.name)) === JSON.stringify(first[i])).length
  assert.equal(kept, 120)
  // Out of time: it says how many are left instead of holding the page.
  assert.equal(spots.fill(want(140), -1), 14)
})

test('a crowd without seats comes to a page with seats found ahead of time, or to one without any: its whole circle is in view, and only its own page steps back', () => {
  const lone = crowd(-2, [['ungrouped', 9]]), many = crowd(-1, [['ungrouped', 9]]), pages = [-1, 1, -2]
  const r = whole(place(L.createSeats(SEATS), [...known(), ...many]), 'nine more'); assert.equal(r.reach[1], 1); assert.ok(r.reach[-1] < 1.7)
  whole({ ...L.createSeats(SEATS).place([...known(), ...many, ...lone], pages), bots: [...known(), ...many, ...lone] }, 'on a page of their own', SEATS, pages)
  const thirty = [ME, ...crowd(-1, [['ungrouped', 30]])]; whole(place(L.createSeats(null), thirty), 'thirty', null)
})

// A circle found by rule, with its name at its top, is wholly in view on every page that shows it, on no other circle, no card
// that stands in none, and not under the map's buttons (upper right corner; their size in a panel of 1200 px).
function whole(r: any, what: string, data: any = SEATS, pages = [-1, 1]) {
  for (const s of pages) {
    const h = Math.sign(s), disc = (S: any) => { const { x, y, k } = L.homeAt(S.p, s); return { x, y, r: S.R * k } }, g = r.reach[s], right = h * L.ASIDE + L.BASE_W / 2 * g, top = -L.BASE_H / 2 * g
    const on = [...r.spheres].filter(([, S]: any) => !S.s || S.s === s), lone = r.bots.filter((b: Bot) => !r.spheres.has(L.zoneOf(b)) && (!b.side || b.side === s)).map((b: Bot) => ({ key: b.key, ...L.homeBox(r.seats.get(b.id), s, b.w, b.h) }))
    for (const [z, S] of on) if (!data?.spheres[z]) {
      const c = disc(S), out = Math.max(c.x + c.r - right, right - L.BASE_W * g - c.x + c.r, Math.abs(c.y) + c.r + top); assert.ok(out < .01, `${what}: ${z} is cut by ${out.toFixed(0)} on page ${s}`)
      for (const [k, o] of on) if (k !== z) { const q = disc(o), gap = Math.hypot(q.x - c.x, q.y - c.y) - q.r - c.r; assert.ok(gap > -.01, `${what}: ${z} lies ${(-gap).toFixed(0)} on ${k}`) }
      for (const b of lone) assert.ok(Math.hypot(Math.max(0, Math.abs(b.x - c.x) - b.w), Math.max(0, Math.abs(b.y - c.y) - b.h)) >= c.r, `${what}: ${z} lies on ${b.key}`)
      assert.ok(Math.hypot(Math.max(0, right - 287 * g - c.x), Math.max(0, c.y - top - 48 * g)) >= c.r, `${what}: ${z} lies under the buttons`)
    }
  }
  return r
}
const TEAMS: [string, [string, number][]][] = [1, 2, 3, 5].flatMap(n => [[`${n}`, [['ungrouped', n]]], [`${n} and 2`, [['ungrouped', n], ['orchard', 2]]]] as [string, [string, number][]][])
const large = (bots: Bot[]) => bots.map(b => b.id === 'ME' ? { ...b, w: 124, h: 134 } : b.hub ? { ...b, w: 246, h: 80 } : { ...b, w: 210, h: 62 }) // as large as the panel's cards are

test('a project in which nobody has a place gets circles as large as without a seats file', () => {
  const groups: [string, number][] = [['a', 9], ['b', 7], ['c', 5], ['d', 4]], bots = large([ME, ...crowd(-2, groups)]), size = (data: any) => Object.fromEntries([...L.createSeats(data).place(bots, [-1, 1, -2]).spheres].map(([z, S]: any) => [z, S.R]))
  assert.deepEqual(size(SEATS), size(null))
})

test('a circle without a place in the seats file is wholly in view with its name, on nothing else, and moves nobody', () => {
  const was = place(L.createSeats(SEATS), large(known()))
  for (const side of [-1, 1, 0]) for (const [n, groups] of TEAMS) for (const tag of ['x', 'other']) {
    const what = `${tag}, side ${side}, ${n}`, bots = large([...known(), ...crowd(side, groups, tag)]), r = whole(place(L.createSeats(SEATS), bots), what); same(was, r, was.bots.map((b: Bot) => b.id), what)
    for (const [z] of Object.entries(SEATS.spheres)) assert.deepEqual(r.spheres.get(z), was.spheres.get(z), `${what}: ${z}`)
    if (side && groups.length === 1 && groups[0][1] < 3) assert.equal(r.reach[side], 1, what + ': there is a free place, so the map keeps its size')
    same(r, place(L.createSeats(SEATS), bots.slice().reverse()), bots.map(b => b.id), what + ', another window'); assert.ok(r.ms < 250, `${what}: ${r.ms.toFixed(0)} ms`)
  }
})

test('without a seats file every circle is wholly in view, on nothing else, whatever the size of its group', () => {
  const hub = (side: number) => bot('m' + side, side, 'c', { hub: true, order: 1 }), top = bot('top', 0, 'shared', { top: true }), low = bot('low', 0, 'shared', { low: true })
  for (const [n, groups] of TEAMS) for (const tag of ['x', 'other']) for (const more of [[], [['a', 4], ['b', 3], ['c', 1]], [['a', 9], ['b', 6]], [['a', 1], ['b', 1], ['c', 2], ['d', 3], ['e', 3], ['f', 1]]] as [string, number][][])
    whole(place(L.createSeats(null), large([ME, top, low, hub(-1), hub(1), ...crowd(1, [...groups, ...more], tag), ...crowd(-1, groups, tag)])), `${tag}, ${n}, beside ${JSON.stringify(more)}`, null)
  for (const n of [9, 14, 30]) whole(place(L.createSeats(null), large([ME, hub(-1), ...crowd(-1, [['ungrouped', n]])])), n + ' in one', null)
})

test('a circle found by rule stays in view and off the others while its group grows and shrinks, and no other circle moves', () => {
  for (const data of [SEATS, null]) for (const side of [-1, 1]) {
    const s = L.createSeats(data), base = large([...known(), ...crowd(side, [['orchard', 1]])]); let last: any = null
    for (const n of [1, 2, 3, 4, 6, 5, 3, 1]) {
      const r = whole(place(s, [...base, ...large(crowd(side, [['ungrouped', n]]))]), `${data ? 'seats' : 'none'}, side ${side}, now ${n}`, data)
      if (last) for (const [z, S] of last.spheres) assert.deepEqual(r.spheres.get(z).p, S.p, `${z} at ${n}`); last = { spheres: new Map([...r.spheres].map(([z, S]: any) => [z, structuredClone(S)])) }
    }
  }
})
