// The map gets its places, scale and camera in one go, whatever it comes from (map3d.js size()): the list, another tab, the
// details opening beside it, a bot that comes. In a real browser, with real presses.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, live, OVER, withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { metaOf, SEATED } from './two-projects.ts'
import './layout.js'
const L = (globalThis as any).BotLayout, opt = { skip: !hasChrome, timeout: 150000 }, none = (e: string[]) => assert.deepEqual(e, [])
const make = (bots: any[], raw: any, rev = 'r') => { const l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), raw ? L.view(l, { rev }) : null) as any }
const snap = (n: number, projects: number, groups = true) => make(madeBots(n), madeLayout(n, projects, groups), [n, projects, groups].join())
const cards = (p: any) => p.evalJs(`Object.fromEntries([...map.querySelectorAll('.c3')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => { const r = e.querySelector('.node').getBoundingClientRect(); return [e.querySelector('.node').dataset.bot || 'ME', [r.left, r.top, r.width].map(v => Math.round(v))] }))`)
const same = (a: any, b: any, say: string) => { assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), say); for (const id in a) for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[id][i] - b[id][i]) <= 1, `${say}: ${id} at ${a[id]}, not ${b[id]}`) }
const settle = async (p: any) => { await sleep(150); await p.rest(); none(await p.evalJs('window.__errors')) }

test('a panel that was too narrow for the map and is widened in one step shows the map it would have started with', opt, () => withPanel('bc-wider-', none, async p => {
  const bots = ['LEAD', 'HARBOR-LEAD', 'HARBOR-HELPER', 'HARBOR-DEV', 'MEADOW-LEAD', 'MEADOW-PATHS', 'HELPER'].map(name => ({ id: 'id-' + name, name })), seated = madeSnap(bots, metaOf(bots), SEATED) as any
  for (const [say, s, from, to] of [['no layout file', snap(12, 0), '', ''], ['All', snap(16, 2), '', ''], ['from a tab with seats to All in the list', seated, 'harbor', 'all'], ['from All to a tab with seats in the list', seated, 'all', 'harbor']] as any) for (const width of [844, 1400]) {
    const start = async (w: number, project: string) => { await p.boot(s, { width: w, all: true, ...(project ? { stored: { uiState: { v: 2, at: Date.now(), project } } } : {}) }); await settle(p) }
    await start(width, to); const right = await cards(p); assert.ok(Object.keys(right).length > 3)
    await start(390, from); if (to) await p.evalJs(`projectTo('${to}'); 0`); await sleep(60); assert.equal(await p.evalJs("!document.querySelector('#bot-list').hidden && !!document.querySelector('.bl-home')"), true); await p.size(width); await settle(p); same(await cards(p), right, `${say}, ${width}`)
    if (from) { await start(width, from); await p.size(390); await sleep(120); await p.evalJs(`projectTo('${to}'); 0`); await p.size(width); await settle(p); same(await cards(p), right, `${say}, back to ${width}`) }
  }
}))
test('Work opened while the first plan is worked out, and back when it is there: the same map as for one who waits', opt, () => withPanel('bc-away-', none, async p => {
  await p.boot(snap(30, 2), { all: true, width: 1400 }); await settle(p); const right = await cards(p)
  await p.evalJs('window.__old = 1; location.reload(); 0').catch(() => {}); await p.waitFor(`!window.__old && window.botControlMap && data && !data.cached && mapPlans && botControlMap.state.waiting`)
  assert.equal(await p.evalJs(`tabTo('now'); botControlMap.state.waiting`), 1, 'still being worked out'); await p.waitFor('Object.keys(mapPlans).length'); await sleep(200)
  await p.evalJs(`tabTo('map'); 0`); await settle(p); same(await cards(p), right, 'back from Work')
}))
// Everyone as the home view shows them, whatever the camera does: pairs that are clearly beside or above each other stay so.
const HOMES = `(() => { const H = BotMapLayout.homeAt; return Object.fromEntries(botControlMap.state.cards.filter(c => c.home).map(c => { const o = H(c.home, -3); return [c.id, [o.x, o.y]] })) })()`
const swapped = (a: any, b: any) => { let n = 0; const ids = Object.keys(a); for (const x of ids) for (const y of ids) if (x < y) for (const i of [0, 1]) { const d = a[x][i] - a[y][i], e = b[x][i] - b[y][i]; if (Math.abs(d) > 40 && d * e < 0) n++ } return n }
const inView = (p: any, id: string) => p.evalJs(`(() => { const r = map.querySelector('.node[data-bot="${id}"]').getBoundingClientRect(), m = map.getBoundingClientRect(), d = document.querySelector('#detail'), over = ui.selected && d.offsetWidth ? d.getBoundingClientRect().left : m.right; return r.left >= m.left - 1 && r.right <= Math.min(m.right, over) + 1 && r.top >= m.top - 1 && r.bottom <= Math.min(m.bottom, innerHeight) + 1 })()`)
test('the details opening beside All keep its arrangement, the pressed bot stays in view, and closing gives the same map back', opt, () => withPanel('bc-aside-', none, async p => {
  for (const width of [1000, 1100, 1600, 1728, 1920, 2128, 2560]) for (const near of [false, true]) {
    if (near && ![1100, 1600, 2128].includes(width)) continue
    await p.boot(snap(24, 2), { all: true, motion: true, width, height: 900 }); await settle(p); const first = await cards(p), was = await p.evalJs(HOMES), say = width + (near ? ' near a group' : '')
    if (near) { await p.press('#map .gl:not([hidden])', 0, .5, .5); await sleep(300); await p.rest() }
    const id = await p.evalJs(`botControlMap.state.cards.filter(c => c.id !== 'ME' && ${near ? `c.zone === botControlMap.state.groups[0].key` : 'true'}).sort((a, b) => ${near ? 0 : 'b.x - a.x'})[0].id`)
    await p.press(`#map .node[data-bot="${id}"] .face`, 0, .5, .5); await p.waitFor(`ui.selected === '${id}'`); await sleep(350); await settle(p)
    assert.ok(await inView(p, id), say + ': the pressed bot is in view'); assert.equal(swapped(was, await p.evalJs(HOMES)), 0, say + ': pairs that changed sides'); assert.ok(await p.evalJs(OVER) <= .5, say)
    await p.key('Escape'); await p.waitFor(`!ui.selected`); await p.mouse('mouseMoved', 3, 3); await sleep(300); await p.rest(); if (near) { await p.key('Escape'); await settle(p) }
    same(await cards(p), first, say + ': closed again')
  }
}))
test('from the details of one bot to the next without closing them: the map is as when closed and opened again', opt, () => withPanel('bc-next-', none, async p => {
  for (const width of [2128, 2560]) {
    await p.boot(snap(24, 2), { all: true, motion: true, width, height: 1100 }); await settle(p); const first = await cards(p), ids = Object.keys(first).filter(k => k !== 'ME').sort((a, b) => first[b][0] - first[a][0]), some = [...ids.slice(0, 3), ids.at(-1)!], alone: any = {}
    const open = async (id: string) => { await p.press(`#map .node[data-bot="${id}"] .face`, 0, .1, .5).catch(() => {}); if (await p.evalJs(`ui.selected !== '${id}'`)) await p.evalJs(`openDetail('${id}', null); 0`); await sleep(300); await p.mouse('mouseMoved', 3, 3); await settle(p); return cards(p) } // one under the details cannot be pressed: as from a line or a chip
    for (const id of some) { alone[id] = await open(id); assert.ok(await inView(p, id), `${width} ${id}`); await p.key('Escape'); await p.waitFor('!ui.selected'); await settle(p) }
    assert.ok(some.some(id => Math.abs(alone[id].ME[0] - first.ME[0]) > 20), 'the map moved for one of them')
    for (const id of [some[3], some[0], some[1], some[3], some[2]]) { same(await open(id), alone[id], `${width} on to ${id}`); assert.ok(await inView(p, id)) }
  }
}))
test('one more bot on All: nobody else moves, and it stands on nothing', opt, () => withPanel('bc-more-', none, async p => {
  for (const width of [1600, 760]) {
    const raw = madeLayout(24, 2, true), bots = madeBots(25), now = (n: number) => make(bots.slice(0, n), raw, 'more')
    raw.projects[0].match = ['Pepper']; await p.boot(now(24), { all: true, motion: true, width, height: width < 800 ? 1400 : 900 }); await settle(p); const first = await cards(p)
    await p.evalJs(live(now(25))); await p.evalJs('load(); 0'); await p.waitFor(`map.querySelector('.node[data-bot="bot-025"]')`); await sleep(300); await settle(p); const { 'bot-025': added, ...rest } = await cards(p)
    assert.ok(added); same(rest, first, width + ''); assert.ok(await p.evalJs(OVER) <= .5)
  }
}))
const loose = (n: number, own: number, projects: number, groups: boolean, match = false) => { const bots = madeBots(n), raw = madeLayout(n, projects, groups); bots.forEach((b, i) => { if (i >= own) delete raw.bots[b.id] }); if (match) raw.projects[0].match = ['Harbor']; return { bots, raw } }
test('one project and bots of none: the project shows its own bots and nobody says it has none, each tab has places of its own', opt, () => withPanel('bc-one-', none, async p => {
  for (const groups of [true, false]) {
    const { bots, raw } = loose(12, 7, 1, groups), now = (n: number) => make(bots.slice(0, n), raw, 'one' + groups), ids = (o: any) => Object.keys(o).filter(k => k !== 'ME').sort()
    await p.boot(now(8), { all: true }); await settle(p); assert.equal(ids(await cards(p)).length, 8); assert.equal(await p.evalJs(`map.classList.contains('map-empty')`), false, 'its bots stand there')
    await p.boot(now(11), { all: true, stored: { uiState: { v: 2, at: Date.now(), project: 'shared' } } }); await settle(p); assert.equal(ids(await cards(p)).length, 4)
    await goTab(p, 'harbor'); const shop = await cards(p); assert.deepEqual(ids(shop), bots.slice(0, 7).map(b => b.id)); assert.ok(await p.evalJs(OVER) <= .5); assert.equal(await p.evalJs(`map.classList.contains('map-empty')`), false)
    assert.deepEqual(await p.evalJs(`Object.values(mapPlans).map(x => Object.keys(x.seats).length).sort()`), [4, 7], 'each page places the bots it shows')
    await goTab(p, 'shared'); await p.evalJs(live(now(12))); await p.evalJs('load(); 0'); await p.waitFor(`map.querySelector('.node[data-bot="bot-012"]')`); await settle(p); await goTab(p, 'harbor'); same(await cards(p), shop, 'a bot that came on the other tab')
  }
}))
test('three bots of no project beside pages with seats, in a tall window: the pages draw without them', opt, () => withPanel('bc-tall-', none, async p => {
  const bots = ['LEAD', 'HARBOR-LEAD', 'HARBOR-HELPER', 'HARBOR-DEV', 'MEADOW-LEAD', 'MEADOW-PATHS', 'HELPER', 'Oak', 'Moss', 'Finch'].map(name => ({ id: 'id-' + name, name })), s = madeSnap(bots, metaOf(bots), SEATED) as any
  for (const [width, height] of [[1100, 1300], [900, 1500]]) for (const project of ['all', 'harbor']) {
    await p.boot(s, { all: true, width, height, stored: { uiState: { v: 2, at: Date.now(), project } } }); await settle(p)
    for (const tab of ['harbor', 'meadow', 'all', 'harbor']) { await goTab(p, tab); none(await p.evalJs('window.__errors')); const ids = Object.keys(await cards(p)); assert.equal(ids.includes('id-Oak'), tab === 'all', tab); assert.ok(ids.includes(tab === 'meadow' ? 'id-MEADOW-PATHS' : 'id-HARBOR-DEV')) }
  }
}))
test('a bot that gets its project by a new name stands on that project\'s tab at once', opt, () => withPanel('bc-renamed-', none, async p => {
  const { bots, raw } = loose(14, 9, 2, false, true), now = (name: string) => make(bots.map(b => b.id === 'bot-012' ? { ...b, name } : b), raw, 'named')
  await p.boot(now('Ferry'), { all: true }); await settle(p); await p.evalJs(live(now('Harbor ferry'))); await p.evalJs('load(); 0'); await p.waitFor(`pageOf('bot-012') === 'harbor'`); await settle(p)
  await goTab(p, 'harbor'); assert.ok((await cards(p))['bot-012']); await goTab(p, 'meadow'); assert.equal((await cards(p))['bot-012'], undefined)
}))
