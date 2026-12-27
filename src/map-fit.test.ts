// What stands in a group stays inside its circle, at every zoom, turn and tilt (map-fit.js).
// Also here: the wheel after Usage, the details over a card, a press that moves a little, coming to rest, worker cells of the web view.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, worker, live, PLACES, unhover, withPanel, goTab } from './panel-helper.ts'
import './map-layout.js'
import './map-fit.js'

const F = (globalThis as any).BotMapFit, opt = { skip: !hasChrome && 'Chrome not installed', timeout: 120000 }, now = Date.now(), none = (e: string[]) => assert.deepEqual(e, [])

test('fit: a card is moved into its circle by the shortest way; cards come apart, off the name, or it says they cannot', () => {
  const far = (b: number[]) => Math.hypot(Math.abs(b[0]) + b[2], Math.abs(b[1]) + b[3])
  assert.deepEqual(F.inside(10, 5, 20, 8, 100), [10, 5])
  for (const [x, y] of [[95, 0], [0, -99], [80, 80], [-300, 20]]) { const q = F.inside(x, y, 30, 10, 100); assert.ok(far([...q, 30, 10]) <= 100.01, `${x}, ${y}`); assert.ok(Math.sign(q[0]) * Math.sign(x) >= 0 && Math.sign(q[1]) * Math.sign(y) >= 0) }
  const B = [[0, 0, 40, 12], [5, 2, 40, 12], [-3, -4, 40, 12]]; assert.ok(F.settle(B, 100, [0, -85, 30, 8]))
  for (const [i, a] of B.entries()) { assert.ok(far(a) <= 100.01); assert.ok(Math.abs(a[0]) >= a[2] + 29 || a[1] - a[3] >= -78); for (const b of B.slice(i + 1)) assert.ok(Math.abs(a[0] - b[0]) >= 79 || Math.abs(a[1] - b[1]) >= 23) }
  assert.equal(F.settle([[0, 0, 60, 30], [0, 1, 60, 30], [1, 0, 60, 30]], 70, null), false)
})

// How even: how far the middle of the cards is from the middle of the free place, in radii; the smallest gap a card has (to a card, the rim, the name).
const EVEN = (B: number[][], r: number, t: number[] | null) => { const gap = (a: number[], b: number[]) => Math.hypot(Math.max(0, Math.abs(a[0] - b[0]) - a[2] - b[2]), Math.max(0, Math.abs(a[1] - b[1]) - a[3] - b[3])), m = [0, 1].map(k => B.reduce((s, b) => s + b[k], 0) / B.length)
  return { off: Math.hypot(m[0], m[1] - (t ? .03 * r : 0)) / r, gap: Math.min(...B.map((b, i) => Math.min(r - Math.hypot(Math.abs(b[0]) + b[2], Math.abs(b[1]) + b[3]), t ? gap(b, t) : r, ...B.filter((_, j) => j !== i).map(c => gap(b, c))))) / r } }

test('fit: small cards are spread evenly in the circle, in no rows, keep their order, and a small turn moves them a little', () => {
  const r = 150, name = [0, -138, 30, 8], seen = (n: number, a: number, wide = 30) => Array.from({ length: n }, (_, i) => { const u = i * 2.4 + 1, h = (i + .5) / n * 2 - 1, q = Math.sqrt(1 - h * h) * 80; return [Math.cos(u + a) * q + 40, h * 70 - 20, wide + i * 5 % 12, 12, false] }) // as in space, turned by a; all of it off to one side
  for (const n of [1, 2, 3, 4, 5, 6]) {
    let was: any = null
    for (let a = 0; a < 6.3; a += .02) {
      const B: any[] = seen(n, a), from = B.map(b => b.slice()); assert.ok(F.spread(B, r, name), `${n} cards at ${a}`); const e = EVEN(B, r, name); assert.ok(e.off < (n > 1 ? .2 : .1), `${n} cards at ${a.toFixed(2)}: the middle is ${e.off.toFixed(2)} r off`); assert.ok(e.gap > .015, `${n} cards at ${a.toFixed(2)}: a gap of ${e.gap.toFixed(3)} r`)
      if (n > 2) for (const k of [0, 1]) assert.ok(Math.max(...B.map(b => b[k])) - Math.min(...B.map(b => b[k])) > .3 * r, `${n} cards at ${a.toFixed(2)} stand in one row`)
      for (const [i, b] of from.entries()) for (const [j, c] of from.entries()) if (n < 4 && b[1] - c[1] > 60) assert.ok(B[i][1] > B[j][1], 'what is above stays above')
      if (was && n < 4) B.forEach((b, i) => assert.ok(Math.hypot(b[0] - was[i][0], b[1] - was[i][1]) < .2 * r, `${n} cards at ${a.toFixed(2)}: card ${i} jumps`))
      const again = seen(n, a); F.spread(again, r, name); assert.deepEqual(again, B); was = B
    }
  }
  const S: any[] = [[-60, 30, 40, 12, true], [70, 30, 40, 12, true], [0, 0, 60, 30, false]]; assert.ok(F.spread(S, r, name)); assert.deepEqual(S.slice(0, 2), [[-60, 30, 40, 12, true], [70, 30, 40, 12, true]], 'those that stay')
})

// Counts on the screen: cards with a corner outside, cards of a group on each other, names covered, cards smaller than their group's form.
// (Nearer than 100 the camera is inside a circle and none is drawn.)
const SEE = `(() => { const M = map.getBoundingClientRect(), S = botControlMap.state, box = e => { const r = e.getBoundingClientRect(); return [r.left - M.left, r.top - M.top, r.right - M.left, r.bottom - M.top] }, o = { out: [], lap: [], title: [], mixed: [], small: 99, forms: [0, 0, 0] }
  const over = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 2 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 2, out = (b, [x, y, r]) => Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => Math.hypot(b[i] - x, b[j] - y))) > r + 1
  const cards = [...map.querySelectorAll('.c3')].filter(e => e.style.visibility !== 'hidden' && S.cards.find(c => c.id === e.bot.id).shown > .5).map(e => ({ n: e.bot, step: e.dataset.step, b: box(e.firstElementChild) }))
  for (const c of cards) { o.forms[c.step]++; o.small = Math.min(o.small, c.b[2] - c.b[0], c.b[3] - c.b[1]) }
  for (const g of S.groups) if (g.z > 100) { const L = cards.filter(c => c.n.zone === g.key), t = [...map.querySelectorAll('.gl')].find(e => e.grp.key === g.key), T = t.style.visibility !== 'hidden' && box(t).map((v, i) => v + [4, 5, -4, -6][i])
    for (const c of L) if (+c.step > g.step) o.mixed.push(c.n.name) // never smaller than its group's form
    L.forEach((c, i) => { if (out(c.b, g.s)) o.out.push(c.n.name); for (const d of L.slice(i + 1)) if (over(c.b, d.b)) o.lap.push(c.n.name + '/' + d.n.name); if (T && over(T, c.b)) o.title.push(c.n.name)
      for (const l of c.n.leaves) if (l.on && l.el && l.el.style.visibility === 'visible' && out(box(l.el), g.s)) o.out.push('worker ' + l.name) }) }
  return o })()`
const views = (p: any, zooms: number[], turns: number) => p.evalJs(`(async () => { const bad = [], forms = [0, 0, 0]; let small = 99
  for (const zoom of ${JSON.stringify(zooms)}) for (let i = 0; i < ${turns}; i++) for (const tilt of [-.45, 0, .45]) { const yaw = i * 2 * Math.PI / ${turns}; botControlMap.look({ yaw, tilt, zoom }); for (let k = 0; k < 40; k++) { await new Promise(r => requestAnimationFrame(r)); if (k && !botControlMap.state.moving) break }
    const o = ${SEE}; small = Math.min(small, o.small); o.forms.forEach((n, i) => forms[i] += n); if (o.out.length || o.lap.length || o.title.length || o.mixed.length) bad.push([zoom, +yaw.toFixed(2), tilt, JSON.stringify(o)].join(' ')) } return { bad, small, forms } })()`)

const grid = (w: number, h: number) => withPanel('map-fit-', none, async p => {
  await p.boot(team(now), { width: w, height: h })
  await p.evalJs(live({ workers: [worker('id-harbor-gift', 1), worker('id-meadow-ott', 2), worker('id-meadow-ott', 3)] })); await sleep(80); await p.rest()
  for (const tab of ['harbor', 'meadow']) {
    await goTab(p, tab); await unhover(p); const a = await p.evalJs(SEE); assert.deepEqual([a.out, a.lap, a.title, a.forms.slice(1)], [[], [], [], [0, 0]], `${w} ${tab}: from the front whole cards, all inside`)
    const v = await views(p, [1, 1.25, 1.6, 2.3], 12); assert.deepEqual(v.bad, [], `${w} ${tab}`); assert.ok(v.forms[1] > 0, 'some groups are too small for whole cards'); assert.ok(v.small >= 23.9, `the smallest card is ${v.small} px`)
    await p.evalJs('botControlMap.whole(); 0'); await p.rest()
    for (const key of (await p.map()).groups.filter((g: any) => g.side === (tab === 'harbor' ? -1 : 1)).map((g: any) => g.key)) { await p.evalJs(`[...map.querySelectorAll('.gl')].find(e => e.grp.key === '${key}').click(); 0`); await p.rest(); assert.equal((await p.map()).groups.find((g: any) => g.key === key).step, 0, key + ': near it, whole cards'); await p.evalJs('botControlMap.whole(); 0'); await p.rest() }
  }
})


test('fit at 1200: no corner outside its circle, no card on another, no name covered, however the map is turned, tilted and zoomed; both tabs', opt, () => grid(1200, 900))
test('fit at 1600: no corner outside its circle, no card on another, no name covered, however the map is turned, tilted and zoomed; both tabs', opt, () => grid(1600, 900))
test('fit at 2560: no corner outside its circle, no card on another, no name covered, however the map is turned, tilted and zoomed; both tabs', opt, () => grid(2560, 1300))

test('fit: twice the bots and a group nobody knows; a bot at work may get larger, the others stay; when they leave the circles are as before', opt, () => withPanel('map-fit2-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900 }); await unhover(p); const first = await p.evalJs(PLACES), R = 'botControlMap.state.groups.map(g => [g.key, g.s[2].toFixed(2)])', size = await p.evalJs(R)
  const s = await p.evalJs('JSON.parse(JSON.stringify(__snap))'), was = JSON.parse(JSON.stringify(s)), roster = (s: any) => live({ bots: s.bots, meta: s.meta, icons: s.icons, home: s.home, chats: s.chats })
  const add = (id: string, of: string, group?: string) => { s.bots.push(id); s.meta[id] = { ...s.meta[of], id, name: id, display: id, folder: id, seat: id, rosterKey: undefined, teamKey: undefined, order: 90, ...(group ? { group, place: group } : {}) }; s.icons[id] = 'bot'; s.home[id] = 'tok-' + id; s.chats[id] = [] }
  for (const id of was.bots) if (was.meta[id] && !/mgr|lead|helper/.test(id)) add('twin ' + id.replace('id-', ''), id); for (let i = 0; i < 4; i++) add('stranger ' + i, 'id-harbor-gift', 'never_seen')
  await p.evalJs(roster(s)); await sleep(80); await p.rest()
  for (const tab of ['harbor', 'meadow']) { await goTab(p, tab); await unhover(p); const v = await views(p, [1, 1.6], 8); assert.deepEqual(v.bad, [], tab + ' doubled'); await p.evalJs('botControlMap.whole(); 0'); await p.rest() }
  await goTab(p, 'harbor'); await p.evalJs(roster(was)); await sleep(80); await p.rest(); assert.deepEqual(await p.evalJs(R), size, 'the circles shrink again'); await unhover(p); assert.deepEqual(await p.evalJs(PLACES), first)
  // Work comes and goes while the cards are small.
  await p.evalJs('botControlMap.look({ yaw: 3.3 }); 0'); await p.rest(); const small = await p.evalJs(PLACES); assert.ok((await p.map()).cards.some((c: any) => c.step))
  const steps = async () => Object.fromEntries((await p.map()).cards.map((c: any) => [c.id, c.step])), idle = await steps(), busy = ['id-harbor-gift', 'id-harbor-boat', 'id-harbor-mgr']
  await p.evalJs(live({ workers: [worker('id-harbor-gift', 1), worker('id-harbor-boat', 2)], busy })); await sleep(80); await p.rest(); const at = await p.evalJs(PLACES), work = await steps()
  for (const id of Object.keys(small)) if (!busy.includes(id) && small[id]?.length === 4) assert.deepEqual(at[id], small[id], id + ' stays while others work')
  for (const id of busy) assert.ok(work[id] <= idle[id], id + ' is not smaller at work'); assert.deepEqual((await p.evalJs(SEE)).out, [])
  await p.evalJs(live({ workers: [worker('id-harbor-boat', 2)], busy: ['id-harbor-boat'] })); await sleep(80); await p.rest(); assert.deepEqual((await p.evalJs(PLACES))['id-harbor-boat'], at['id-harbor-boat'], 'one ends, the other at work stays')
  await p.evalJs(live({ workers: [], busy: [] })); await sleep(80); await p.rest(); assert.deepEqual(await p.evalJs(PLACES), small, 'and back')
}))

// Turned, tilted and brought nearer again and again, wherever it stops the map comes to rest, and shows what it always shows there.
const rest = (w: number, h: number) => withPanel('map-rest-', none, async p => {
  await p.boot(team(now), { width: w, height: h, motion: true }); await unhover(p)
  const at = `JSON.stringify([...map.querySelectorAll('.gwk')].filter(e => e.style.visibility === 'visible').map(e => e.style.transform).concat(botControlMap.state.cards.filter(c => c.shown > .5).map(c => [c.id, c.step, c.x.toFixed(1), c.y.toFixed(1)])))`, end = `(async () => { const t = performance.now(); let n = 0, c = '', q = t, f = 0; while (performance.now() - t < 4000) { await new Promise(r => requestAnimationFrame(r)); n++; const s = botControlMap.state, k = JSON.stringify(s.cam); if (k !== c) { c = k; q = performance.now(); f = n } if (!s.moving) return [performance.now() - q, n - f] } return [4000, 999] })()`
  let seed = 7 * w; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647
  for (const tab of ['harbor', 'meadow']) for (const busy of [false, true]) {
    await goTab(p, tab); await p.evalJs(live({ workers: busy ? [worker('id-harbor-gift', 1), worker('id-harbor-mgr', 2), worker('id-meadow-ott', 3), worker('id-meadow-mgr', 4)] : [], busy: busy ? ['id-harbor-gift', 'id-harbor-mgr', 'id-meadow-ott', 'id-meadow-mgr'] : [] })); await sleep(80); await p.rest()
    const v = await p.evalJs(`(async () => { let s = ${seed}, y = 0, z = 1, t = 0; const rnd = () => (s = s * 48271 % 2147483647) / 2147483647, bad = []; for (let i = 0; i < 30; i++) { y += (rnd() - .5) * (rnd() < .5 ? .12 : 1.2); t = Math.max(-.7, Math.min(.8, t + (rnd() - .5) * .3)); z = rnd() < .4 ? 1 : 1 + rnd() * 1.8; botControlMap.look({ yaw: y, tilt: t, zoom: z }); const e = await ${end}; if (e[0] > 1000 && e[1] > 60) { bad.push([y, t, z, ...e]); break } } return bad })()`); assert.deepEqual(v, [], `${w} ${tab} ${busy ? 'busy' : 'idle'}: never at rest`)
    await p.evalJs('botControlMap.whole(); 0'); await p.rest()
    for (let i = 0; i < 6; i++) { await p.drag(...await p.blank(), (rnd() - .5) * 600, (rnd() - .5) * 90); const e = await p.evalJs(end); assert.ok(e[0] < 1000 || e[1] <= 60, `${w} ${tab} drag ${i}: at rest after ${e}`); const here = await p.evalJs(at); await p.evalJs('botControlMap.theme(); 0'); assert.equal(await p.evalJs(at), here, 'the same view, the same places') }
    await p.key('Escape'); await p.rest()
  }
})
test('rest at 1200: however it is turned the map comes to rest within a second, and one view always looks the same', opt, () => rest(1200, 900))
test('rest at 1600: however it is turned the map comes to rest within a second, and one view always looks the same', opt, () => rest(1600, 900))
test('rest at 2560: however it is turned the map comes to rest within a second, and one view always looks the same', opt, () => rest(2560, 1300))

test('fit: while it moves too: every frame of a turn, the wheel, a pan and a tab change keeps the corners inside, and it comes to rest', opt, () => withPanel('map-fit3-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900, motion: true }); await unhover(p)
  await p.evalJs(`window.__bad = []; window.__n = 0; window.__on = true; (function f() { if (!__on) return; if (botControlMap.state.moving) { __n++; const o = ${SEE}; if (o.out.length) __bad.push(o.out.join()) } requestAnimationFrame(f) })(); 0`)
  await p.drag(...await p.blank(), 600, -60); await p.rest(); const at = await p.blank(); for (let i = 0; i < 16; i++) { await p.wheel(...at, 0, i < 8 ? -70 : 60); await sleep(i === 7 ? 260 : 20) } await p.rest()
  await p.drag(...await p.blank(), -200, 40, { modifiers: 8 }); await p.rest(); await p.key('Escape'); await p.rest(); await goTab(p, 'meadow'); await p.rest(); await goTab(p, 'harbor'); await p.rest()
  const v = await p.evalJs('__on = false, [__n, __bad]'); assert.ok(v[0] > 100, v[0] + ' frames'); assert.deepEqual(v[1], [])
}))

test('fit: a small card is still a button with its name: a press opens it, a hover tells about it, Tab reaches it, and it is 24 px', opt, () => withPanel('map-fit4-', none, async p => {
  await p.boot(team(now), { width: 1200, height: 900 }); await unhover(p); const names = await p.evalJs(`[...map.querySelectorAll('.node[data-bot] .face')].map(e => e.getAttribute('aria-label') || e.innerText)`)
  let seen = 0
  for (const step of [1, 2]) {
    const id = await p.evalJs(`(() => { for (const zoom of [1, 1.12, 1.25, 1.5, .8]) for (let i = 0; i < 24; i++) { botControlMap.look({ yaw: i * .26, zoom }); const c = botControlMap.state.cards.find(c => { if (c.step !== ${step} || c.side !== -1 || !c.zone.includes(':')) return false; const m = map.getBoundingClientRect(), e = document.elementFromPoint(c.x + m.left, c.y + m.top)?.closest('.c3'); return e?.bot.id === c.id }); if (c) return c.id } return null })()`)
    if (!id) continue; seen++; await p.rest()
    const f = `#map .node[data-bot="${id}"] .face`, r = await p.evalJs(`(() => { const r = document.querySelector('${f}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, Math.min(r.width, r.height)] })()`); assert.ok(r[2] >= 23, `form ${step}: ${r[2]} px to press`)
    await p.mouse('mouseMoved', r[0] - 40, r[1] - 40); await p.mouse('mouseMoved', r[0], r[1]); await p.waitFor('!peek.hidden'); await p.click(r[0], r[1]); await p.waitFor(`ui.selected === '${id}'`); await p.key('Escape'); await p.waitFor('!ui.selected')
    await p.evalJs(`document.querySelector('${f}').focus(); 0`); assert.equal(await p.evalJs(`document.activeElement === document.querySelector('${f}')`), true); await p.evalJs('document.activeElement.blur(); 0')
  }
  assert.equal(seen, 2, 'both small forms were tried'); assert.deepEqual(await p.evalJs(`[...map.querySelectorAll('.node[data-bot] .face')].map(e => e.getAttribute('aria-label') || e.innerText)`), names)
}))

test('map: who scrolls up from below stops at the top; the wheel then brings it nearer at once, one flick only so far; a press may slip a little', opt, () => withPanel('map-wheel-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900, motion: true }); await p.evalJs(`document.querySelector('#app').style.paddingBottom = '1500px'; 0`); await unhover(p); const [x, y] = await p.blank(), d = async () => (await p.map()).cam.d, home = await d()
  const flick = async (dy: number, rest: number) => { for (let i = 0; i < 14; i++) { await p.wheel(x, y, 0, dy * .85 ** i); await sleep(8) } await sleep(rest) }
  for (let i = 0; i < 3; i++) await flick(90, 60); assert.ok(await p.evalJs('scrollY') > 300)
  for (let i = 0; i < 7; i++) await flick(-90, 280); assert.equal(await p.evalJs('scrollY'), 0); assert.equal(await d(), home, 'still the whole view')
  await sleep(800); await p.wheel(x, y, 0, -60); await sleep(120); assert.ok(await d() < home - 5, 'meant: at once'); await flick(-110, 0); await flick(-110, 0); await p.rest(); assert.ok(await d() > home / 2.6, `one flick: ${await d()}`)
  await p.key('Escape'); await p.rest(); await p.drag(...await p.blank(), 300, 0); await p.rest(); assert.equal((await p.map()).front, false); await sleep(420)
  await p.drag(...await p.blank(), 5, 1); await p.rest(); assert.equal((await p.map()).front, true, 'a press that slipped 5 px')
}))

test('map: details beside the content leave their own card in view, and closing them puts the map back', opt, () => withPanel('map-cover-', none, async p => {
  await p.boot(team(now), { width: 2560, height: 1300 }); await goTab(p, 'meadow'); await unhover(p); const first = await p.evalJs(PLACES)
  for (const id of (await p.map()).cards.filter((c: any) => c.side === 1).map((c: any) => c.id)) {
    await p.evalJs(`openDetail('${id}'); 0`); await sleep(60); await p.rest(); const v = await p.evalJs(`[[...map.querySelectorAll('.c3')].find(e => e.bot.id === '${id}').getBoundingClientRect().right, document.querySelector('#detail').getBoundingClientRect().left]`); assert.ok(v[0] <= v[1], `${id}: ${v}`)
    await p.evalJs('closeDetail(); 0'); await p.waitFor('!ui.selected'); await unhover(p); assert.deepEqual(await p.evalJs(PLACES), first)
  }
}))

test('map: the web view opens nothing, so its workers are no buttons', opt, () => withPanel('map-webwork-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900 }); const tags = `[...new Set([...document.querySelectorAll('#map .gwk')].map(e => e.tagName + (e.getAttribute('aria-label') ? '' : ' unnamed')))]`
  await p.evalJs(live({ workers: [worker('id-harbor-gift', 1)] })); await sleep(80); await p.rest(); assert.deepEqual(await p.evalJs(tags), ['BUTTON'])
  await p.evalJs(`document.documentElement.classList.add('bc-web'); 0`); await p.evalJs(live({ workers: [worker('id-harbor-gift', 2)] })); await sleep(80); await p.rest(); assert.deepEqual(await p.evalJs(tags), ['DIV'])
}))
