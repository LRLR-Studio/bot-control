// The map in a tall panel (an upright screen, with or without Orca's side bar): the space, never a list;
// the spheres stand above and below each other; a function of the size alone, with no jump on the way there; and the list
// of a really narrow panel.
import { assert, test } from 'orca/testing'
import './map-layout.js'
import { SEATS } from './two-projects.ts'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, OVER, PLACES, team, unhover, withPanel } from './panel-helper.ts'

const L = (globalThis as any).BotMapLayout
const opt = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }, none = (e: string[]) => assert.deepEqual(e, [])
const bot = (key: string, side: number, grp: string, o: any = {}) => ({ id: key, key, side, grp, w: 210, h: 62, order: 9, ...o })
const known = () => [bot('ME', 0, '', { w: 124, h: 134 }), ...Object.entries(SEATS.seats).map(([key, [z]]: any) => z === 'top' || z === 'low' ? bot(key, 0, 'shared', { [z]: true }) : z === 'hub' ? bot(key, key.startsWith('meadow') ? 1 : -1, 'coordination', { hub: true, w: 246, h: 80 }) : bot(key, +z.split(':')[0], z.split(':')[1]))]
// The map as it stands in a map of W x H: discs and the cards beside the owner, on the screen's scale of the home view.
function stand(bots: any[], W: number, H: number, data: any = SEATS, shape = L.createShape(data)) {
  const f = L.frameFor(W, H), placed = L.createSeats(data).place(bots); L.setView(f)
  try {
    const r = shape.fit(placed, bots, f), discs = [...r.spheres].map(([z, S]: any) => ({ z, side: S.s, ...L.discOf(S) })), solos = bots.filter(b => !r.spheres.has(L.zoneOf(b))).map(b => ({ ...b, ...L.homeBox(r.seats.get(b.id), b.side, b.w, b.h) }))
    return { f, placed, r, discs, solos }
  } finally { L.setView(L.frameFor(1600, 640)) }
}
function check(s: any, what: string) {
  const { f, discs, solos, r } = s
  for (const a of discs) {
    for (const b of discs) if (a.z < b.z && a.side === b.side) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r - 2, `${what}: ${a.z} and ${b.z} touch`)
    for (const c of solos) if (!c.side || c.side === a.side) assert.ok(Math.hypot(Math.max(0, Math.abs(c.x - a.x) - c.w), Math.max(0, Math.abs(c.y - a.y) - c.h)) > a.r - 2, `${what}: ${a.z} on ${c.id}`)
    const g = r.reach[a.side], more = f.w / 2 * (g - 1); assert.ok(a.side * a.x + a.r <= f.w - 140 + more && a.side * a.x - a.r >= -130 - more && Math.abs(a.y) + a.r <= f.h * f.q / 2 * g, `${what}: ${a.z} is in the frame`)
  }
}

test('tall map: a wide panel keeps its frame and its seats to the last digit; the way to the tall one has no step', () => {
  for (const [w, h] of [[1600, 830], [2128, 1200], [2560, 1250], [1200, 830], [1100, 480]]) { const s = stand(known(), w, h); assert.equal(s.f.t, 0); assert.equal(s.r, s.placed); assert.equal(s.f.base, Math.min(w / 1600, h / 640)) }
  let last: any = null
  for (let w = 2200; w >= 640; w -= 4) { const f = L.frameFor(w, 1450); if (last) for (const k of ['t', 'q', 'w', 'h', 'aside', 'base']) assert.ok(Math.abs(f[k] - last[k]) <= ({ w: 14, h: 14, aside: 7 } as any)[k] + 1 || Math.abs(f[k] - last[k]) < .03, `${w}: ${k}`); last = f }
  assert.equal(last.t, 1)
})

test('tall map: no sphere on another, on a card beside Sam or out of the frame, at any width, for bots nobody knows too', () => {
  for (const w of [640, 760, 980, 1080, 1200, 1300, 1400, 1500, 1700]) check(stand(known(), w, 1450), 'known ' + w)
  const crowd = [...known(), ...Array.from({ length: 6 }, (_, i) => bot('n' + i, -1, 'brand_new')), bot('one', -1, 'other'), bot('two', 1, 'fresh'), ...Array.from({ length: 4 }, (_, i) => bot('p' + i, 1, 'seeds'))]
  for (const w of [760, 1080, 1300]) { check(stand(crowd, w, 1450), 'crowd ' + w); check(stand(crowd, w, 1450, null), 'no seats file ' + w) }
})

test('tall map: a circle nobody has a place for is in view as a whole and on nothing else on every page that shows it, in every shape on the way too', () => {
  const sizes = [[640, 1450], [900, 1400], [700, 1200], [640, 1000], [1100, 1250], [1300, 1300], [1300, 1100], [1360, 1100]]
  for (const data of [SEATS, null]) for (const side of [-1, 1, 0]) for (const n of [1, 2, 3, 5]) for (const two of [false, true]) {
    const bots = [...known(), ...Array.from({ length: n }, (_, i) => bot('n' + i, side, 'ungrouped')), ...two ? [bot('o1', side, 'orchard'), bot('o2', side, 'orchard')] : []], placed = L.createSeats(data).place(bots)
    for (const [w, h] of sizes) {
      const f = L.frameFor(w, h), what = `${w}x${h}, ${data ? 'seats' : 'no seats'}, side ${side}, ${n}${two ? ' and 2' : ''}`; assert.ok(f.t > 0, what); L.setView(f)
      try {
        const r = L.createShape(data).fit(placed, bots, f)
        for (const s of [-1, 1]) {
          const g = r.reach[s], right = s * f.aside + f.w / 2 * g, half = f.h * f.q / 2 * g, on = [...r.spheres].filter(([, S]: any) => !S.s || S.s === s).map(([z, S]: any) => { const { x, y, k } = L.homeAt(S.p, s); return { z, x, y, r: S.R * k } })
          const lone = bots.filter(b => !r.spheres.has(L.zoneOf(b)) && (!b.side || b.side === s)).map(b => ({ id: b.id, ...L.homeBox(r.seats.get(b.id), s, b.w, b.h) })), off = (c: any, x: number, y: number, w = 0, h = 0) => Math.hypot(Math.max(0, Math.abs(x - c.x) - w), Math.max(0, Math.abs(y - c.y) - h)) - c.r
          for (const c of on) if (!data?.spheres[c.z]) {
            assert.ok(c.x + c.r < right + 1 && c.x - c.r > right - f.w * g - 1 && Math.abs(c.y) + c.r < half + 1, `${what}: ${c.z} is cut on page ${s}`)
            for (const o of on) if (o !== c) assert.ok(off(c, o.x, o.y) - o.r > -2, `${what}: ${c.z} lies on ${o.z}`)
            for (const b of lone) assert.ok(off(c, b.x, b.y, b.w, b.h) > -2, `${what}: ${c.z} lies on ${b.id}`)
            assert.ok(off(c, right, -half, 215 / f.base * g, 36 / f.base * g) > -1, `${what}: ${c.z} lies under the buttons`)
          }
        }
      } finally { L.setView(L.frameFor(1600, 640)) }
    }
  }
})

test('tall map: the same bots and size give the same places; a new bot in a group moves no other group; who is at work does not count', () => {
  const a = stand(known(), 1080, 1650), b = stand([...known()].reverse().map(x => ({ ...x, on: true })), 1080, 1650); for (const [id, p] of a.r.seats) p.forEach((v: number, i: number) => assert.ok(Math.abs(v - b.r.seats.get(id)[i]) < .5, id))
  const shape = L.createShape(SEATS), one = stand([...known(), bot('x', -1, 'brand_new')], 1080, 1650, SEATS, shape), two = stand([...known(), bot('x', -1, 'brand_new'), bot('y', 1, 'later')], 1080, 1650, SEATS, shape)
  for (const [z, S] of one.r.spheres) (S as any).p.forEach((v: number, i: number) => { if ((S as any).s < 0) assert.ok(Math.abs(v - two.r.spheres.get(z).p[i]) < .5, z) })
})

const LOOK = `(() => { const S = botControlMap.state, on = S.cards.filter(c => c.shown > .5), R = map.getBoundingClientRect(), G = S.groups.filter(g => on.some(c => c.zone === g.key)), hub = on.find(c => c.zone === 'hub'), bar = document.querySelector('.gz').getBoundingClientRect()
  return { list: S.list, t: S.frame.t, over: document.documentElement.scrollWidth - innerWidth,
    small: Math.min(...on.filter(c => c.step < 2).map(c => { const e = [...map.querySelectorAll('.c3')].find(e => e.bot.id === c.id).querySelector('.name,.me-t b'); return parseFloat(getComputedStyle(e).fontSize) * c.k })), icons: on.filter(c => c.step === 2).length,
    high: (Math.max(...G.map(g => g.s[1] + g.s[2])) - Math.min(...G.map(g => g.s[1] - g.s[2]))) / S.H, out: Math.max(...G.map(g => Math.max(g.s[2] - g.s[0], g.s[0] + g.s[2] - S.W, g.s[2] - g.s[1], g.s[1] + g.s[2] - S.H))),
    away: on.filter(c => c.side && Math.sign(c.x - on.find(c => c.id === 'ME').x) !== c.side).map(c => c.id).filter(id => G.find(g => g.key === on.find(c => c.id === id).zone)?.s[0] === undefined),
    hidden: [...map.querySelectorAll('.gl')].filter(e => G.some(g => g.key === e.grp.key)).filter(e => { const r = e.getBoundingClientRect(); return r.left < bar.right && r.right > bar.left && r.top < bar.bottom && r.bottom > bar.top }).map(e => e.textContent),
    near: G.filter(g => /coordination/.test(g.key)).every(c => G.every(g => g === c || Math.hypot(g.s[0] - hub.x, g.s[1] - hub.y) - g.s[2] >= Math.hypot(c.s[0] - hub.x, c.s[1] - hub.y) - c.s[2])),
    lines: S.lines.filter(l => (l.a === 'ME' || l.b === 'ME') && l.ends && l.al > .05 && l.a !== hub.id && l.b !== hub.id && BotMapLayout.segHits(...l.ends[0], ...l.ends[1], hub.x - hub.w / 2, hub.y - hub.h / 2, hub.x + hub.w / 2, hub.y + hub.h / 2)).map(l => l.key) } })()`
test('tall map: from 700 to 1440 px on an upright screen it is the space, readable, uses the height, and nothing covers anything', opt, async () => {
  await Promise.all([[[700, 1500], [980, 1700]], [[1080, 1920], [760, 1700]], [[1200, 1920], [1440, 2560]]].map(sizes => withPanel('map-tall-', none, async p => {
    await p.boot(team(Date.now()), { width: sizes[0][0], height: sizes[0][1] })
    for (const [w, h] of sizes) { await p.size(w, h); await sleep(250); for (const tab of ['harbor', 'meadow']) {
      await goTab(p, tab); await unhover(p); const v = await p.evalJs(LOOK), what = `${w} ${tab} `
      assert.deepEqual([v.list, v.icons, v.lines, v.hidden, v.near, v.away], [false, 0, [], [], true, []], what + JSON.stringify(v)); assert.ok(v.t > .9 && v.over <= 0 && v.out <= .5, what + JSON.stringify(v))
      assert.ok(v.small >= (w < 760 ? 9 : 10), `${what}smallest name ${v.small.toFixed(1)}`); assert.ok(v.high > .65, `${what}height used ${v.high.toFixed(2)}`); assert.ok(await p.evalJs(OVER) <= 0, what + 'no card on another')
    } }
  })))
})

test('tall map: another width and back is the same map; work that starts and ends moves no seat; the edge to the list does not flicker', opt, () => withPanel('map-tall-b-', none, async p => {
  const busy = team(Date.now()); await p.boot(busy, { width: 1080, height: 1700 }); await unhover(p)
  const first = await p.evalJs(PLACES), homes = `JSON.stringify([botControlMap.state.H, botControlMap.state.cards.map(c => [c.id, c.home])])`, home = await p.evalJs(homes)
  for (const w of [1300, 900, 720, 1080]) { await p.size(w, 1700); await sleep(200); await p.rest() } await unhover(p); assert.deepEqual(await p.evalJs(PLACES), first)
  await p.evalJs(`__live({ busy: [] }); 0`); await sleep(250); await p.rest(); assert.equal(await p.evalJs(homes), home)
  const list = async (w: number) => { await p.size(w, 1700); await sleep(200); await p.rest(); return p.evalJs('botControlMap.state.list') }
  assert.deepEqual([await list(720), await list(675), await list(625), await list(650), await list(675), await list(720), await list(675)], [false, false, true, true, true, false, false])
}))

test('tall map: the list of a narrow panel: Sam, LEAD and HELPER, the manager, the groups, all from the same left edge to the same right edge', opt, () => withPanel('map-tall-c-', none, async p => {
  await p.boot(team(Date.now()), { width: 600, height: 900 })
  for (const w of [600, 420]) for (const tab of ['harbor', 'meadow']) {
    await p.size(w, 900); await goTab(p, tab)
    const v = await p.evalJs(`(() => { const q = s => [...map.querySelectorAll(s)].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top].map(Math.round) }); return { me: q('.me3 .me-box'), shared: q('.s3'), hub: q('.m3'), groups: q('.gl'), rest: q('.r3:not(.s3)') } })()`), what = `${w} ${tab} ${JSON.stringify(v)}`
    const [me] = v.me, [a, b] = v.shared, [hub] = v.hub, first = Math.min(...v.groups.map((g: any) => g[2]))
    assert.ok(me[2] < a[2] && a[2] === b[2] && b[2] < hub[2] && hub[2] < first, what); assert.deepEqual([a[0], b[1], hub[0], hub[1]], [me[0], me[1], me[0], me[1]], what); assert.equal(Math.min(...v.rest.map((r: any) => r[0])), me[0], what)
  }
}))

test('tall map: details at a width where the page scrollbar decides whether they fit beside the map do not open and close for ever', opt, () => withPanel('map-tall-d-', none, async p => {
  await p.boot(team(Date.now()), { width: 760, height: 1700 })
  for (const w of [745, 752, 760, 768]) {
    await p.size(w, 1700); await sleep(200); await p.rest(); const id = await p.evalJs(`botControlMap.state.cards.find(c => c.shown > .5 && c.zone.includes('cargo') || c.shown > .5 && c.side).id`)
    await p.evalJs(`openDetail('${id}', null, 'bot:${id}'); 0`); await sleep(500)
    await p.evalJs(`window.__n = 0; window.__mo = new MutationObserver(() => __n++); __mo.observe(document.body, { attributes: true, attributeFilter: ['class'] }); 0`); await sleep(350); assert.ok(await p.evalJs('__mo.disconnect(), __n') <= 1, w + ': the form changes over and over')
    await p.evalJs(`closeDetail(); 0`); await sleep(400)
  }
}))
