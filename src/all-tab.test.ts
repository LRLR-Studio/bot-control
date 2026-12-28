// 640 is the narrowest view that has map cards and their hover controls.
// All projects on one map, the tabs around it, and what the person's four map choices do (panel-projects.js mapPrefs),
// in a real browser with real keys and presses.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { OVER, withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { metaOf, SEATED } from './two-projects.ts'
import './layout.js'
const L = (globalThis as any).BotLayout, opt = { skip: !hasChrome, timeout: 120000 }, none = (e: string[]) => assert.deepEqual(e, []), SHIFT = 8
const snap = (n: number, projects: number, groups = true) => { const bots = madeBots(n), raw = madeLayout(n, projects, groups), l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), raw ? L.view(l, { rev: [n, projects, groups].join() }) : null) as any }
const apart = (px: number, say = '') => assert.ok(px <= .5, 'cards overlap by ' + px + ' px ' + say)
const tabs = (p: any) => p.evalJs('PROJECT_LIST.slice()'), at = (p: any) => p.evalJs('ui.project')
const prefs = async (p: any, o: any) => { await p.evalJs(`useMapPrefs(${JSON.stringify(o)}); 0`); await sleep(120); await p.rest() }
const cards = (p: any) => p.evalJs(`Object.fromEntries([...map.querySelectorAll('.c3')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => { const r = e.querySelector('.node').getBoundingClientRect(); return [e.querySelector('.node').dataset.bot, [r.left, r.top, r.width].map(v => Math.round(v * 10) / 10)] }))`)

test('All is there from two projects on, comes first and holds everyone; a first start opens it', opt, () => withPanel('bc-all-', none, async p => {
  for (const n of [0, 1, 2, 3, 4]) {
    await p.boot(snap(12, n), { all: true }); await p.rest()
    const list = await tabs(p); assert.equal(list[0] === 'all', n > 1, n + ' projects: ' + list); assert.equal(list.length, n > 1 ? n + 1 : 1)
    if (n > 1) assert.equal(await at(p), 'all')
    assert.equal(Object.keys(await cards(p)).length, 13, n + ' projects: everyone and the owner'); apart(await p.evalJs(OVER), n + ' projects')
  }
}))
test('the tab seen last opens again however long ago, with lines to bots of projects not seen yet; one that is gone gives way to All', opt, () => withPanel('bc-last-', none, async p => {
  const open = async (project: string) => { await p.boot(snap(12, 3), { stored: { uiState: { v: 2, at: Date.now() - 90 * 86400000, project } } }); await p.rest(); none(await p.evalJs('window.__errors')); return at(p) }
  assert.equal(await open('meadow'), 'meadow'); assert.equal(await open('sold'), 'all')
}))
test('All off takes the tab away and opens the first project; on brings it back', opt, () => withPanel('bc-off-', none, async p => {
  await p.boot(snap(12, 2), { all: true }); await p.rest()
  await prefs(p, { allTab: 'off' }); assert.equal(await at(p), (await tabs(p))[0]); assert.equal((await tabs(p)).includes('all'), false); apart(await p.evalJs(OVER))
  await prefs(p, { allTab: 'on' }); assert.equal((await tabs(p))[0], 'all'); assert.notEqual(await at(p), 'all')
}))
test('with All there is no tab of its own for bots of no project: they stand in All and their work is in its list', opt, () => withPanel('bc-loose-', none, async p => {
  const loose = (projects: number) => { const bots = madeBots(14), raw = madeLayout(14, projects, true); for (const b of bots.slice(8)) raw.bots[b.id] = { name: b.name }; const l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'loose' + projects })) as any }
  await p.boot(loose(2), { all: true }); await p.rest(); assert.deepEqual(await tabs(p), ['all', 'harbor', 'meadow']); assert.equal(Object.keys(await cards(p)).length, 15); assert.equal(await p.evalJs('scopedBotSet().size'), 14); apart(await p.evalJs(OVER))
  await prefs(p, { allTab: 'off' }); assert.deepEqual(await tabs(p), ['harbor', 'meadow', 'shared'])
  await p.boot(loose(1), { all: true }); await p.rest(); assert.deepEqual(await tabs(p), ['harbor', 'shared'])
}))
test('keys, a press on a tab and a press on a project\'s name change the page; up and down lead there and back', opt, () => withPanel('bc-keys-', none, async p => {
  await p.boot(snap(16, 4), { all: true }); await p.rest(); const list = await tabs(p), side = (s: number) => p.evalJs(`mapPages.find(x => x.side === ${s}).id`)
  await p.key('ArrowRight', SHIFT); await p.rest(); assert.equal(await at(p), list[1]); await p.key('ArrowLeft', SHIFT); await p.rest(); assert.equal(await at(p), 'all')
  for (const [k, s] of [['ArrowUp', -2], ['ArrowDown', 2]] as const) { await p.key(k, SHIFT); await p.rest(); assert.equal(await at(p), await side(s)); await p.key(k === 'ArrowUp' ? 'ArrowDown' : 'ArrowUp', SHIFT); await p.rest(); assert.equal(await at(p), 'all') }
  await p.press('.pn.of-right', 0, .5, .5); await p.rest(); assert.equal(await at(p), await side(1))
  await p.press('#ptab-all', 0, .5, .5); await p.rest(); assert.equal(await at(p), 'all')
  apart(await p.evalJs(OVER))
}))
test('another layout and back: everyone on the same place; circles and areas move nobody', opt, () => withPanel('bc-prefs-', none, async p => {
  await p.boot(snap(20, 0)); await p.rest(); const first = await cards(p)
  await prefs(p, { layout: 'orbit' }); const orbit = await cards(p); assert.notDeepEqual(orbit, first); apart(await p.evalJs(OVER))
  await prefs(p, { layout: 'scatter' }); assert.deepEqual(await cards(p), first); await prefs(p, { layout: 'orbit' }); assert.deepEqual(await cards(p), orbit)
  await p.boot(snap(20, 3), { all: true }); await p.rest(); const all = await cards(p)
  await prefs(p, { groupCircles: 'off' }); assert.deepEqual(await cards(p), all); await prefs(p, { projectAreas: 'on' }); assert.deepEqual(await cards(p), all)
  await prefs(p, { layout: 'orbit' }); assert.deepEqual(await cards(p), all, 'with projects the layout choice changes nothing')
}))
test('the tab of All counts every project, and its Work list holds everyone\'s work', opt, () => withPanel('bc-count-', none, async p => {
  await p.boot(snap(16, 3), { all: true }); await p.rest()
  const sum = await p.evalJs(`Object.values(st.projects).reduce((s, x) => s + x.workingCount, 0)`); assert.ok(sum > 0); assert.match(await p.evalJs(`$('#pmeta-all').textContent`), new RegExp('^' + sum + ' working'))
  assert.equal(await p.evalJs('scopedBotSet().size'), 16); assert.equal(await p.evalJs('otherProjects().length'), 0)
}))
test('while the first plan is still being worked out no card lies about without a place; another tab meanwhile: the map comes, whole and without an error', opt, () => withPanel('bc-early-', none, async p => {
  await p.boot(snap(30, 4), { all: true })
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__heap = 0; (function look() { for (const e of document.querySelectorAll('#map .c3,#map .gl')) if (e.offsetWidth && !e.style.transform && getComputedStyle(e).visibility !== 'hidden') window.__heap++; requestAnimationFrame(look) })()` })
  for (const from of ['meadow', 'quarry']) {
    await p.evalJs('window.__old = 1; location.reload(); 0').catch(() => {}); await p.waitFor(`!window.__old && window.botControlMap && data && !data.cached && PROJECT_LIST.length === 5`); await p.evalJs(`projectTo('${from}'); 0`); await p.rest()
    assert.equal(await at(p), from); assert.ok(Object.keys(await cards(p)).length > 6); apart(await p.evalJs(OVER)); none(await p.evalJs('window.__errors')); assert.equal(await p.evalJs('window.__heap'), 0, 'cards seen without a place')
  }
}))
test('from All to a page with seats found ahead of time and back, with a decision waiting at each manager: no card without a size on the way', opt, () => withPanel('bc-seated-', none, async p => {
  const bots = ['LEAD', 'HARBOR-LEAD', 'HARBOR-HELPER', 'MEADOW-LEAD', 'MEADOW-PATHS', 'HELPER'].map(name => ({ id: 'id-' + name, name })), s = madeSnap(bots, metaOf(bots), SEATED) as any
  s.items = [1, 3, 4].map(i => [bots[i].id, 7 + i, 'needs_you', 'Item ' + i, 'Which one?', ...s.items[0].slice(5)])
  for (const motion of [false, true]) { await p.boot(s, { all: true, motion }); for (const to of ['harbor', 'all', 'meadow', 'harbor', 'all']) { await p.evalJs(`projectTo('${to}'); 0`); await p.rest(); none(await p.evalJs('window.__errors')) } }
}))
test('on All a real pointer works as on the other pages: a card under it tells about itself, a press opens it and stays on All, a drag turns the map and a press on nothing brings it back', opt, () => withPanel('bc-hand-', none, async p => {
  await p.boot(snap(16, 4), { all: true, motion: true, width: 1600, height: 900 }); await p.rest(); const first = await cards(p), one = '#map .node[data-bot="bot-006"] .face'
  await p.hover(one); await p.waitFor(`document.querySelector('#peek')?.hidden === false`); await p.mouse('mouseMoved', 3, 3); await p.waitFor(`document.querySelector('#peek').hidden`)
  await p.press(one); await p.waitFor(`ui.selected === 'bot-006'`); assert.equal(await at(p), 'all'); await p.key('Escape'); await p.waitFor('!ui.selected'); await p.mouse('mouseMoved', 3, 3); await sleep(400); await p.rest(); assert.deepEqual(await cards(p), first)
  const [x, y] = await p.blank(); await p.drag(x, y, x > 800 ? -260 : 260, 0); await p.rest(); const m = await p.map(); assert.equal(m.front, false); assert.notDeepEqual(await cards(p), first)
  await p.click(...await p.blank() as [number, number]); await p.mouse('mouseMoved', 3, 3); await sleep(400); await p.rest(); assert.equal((await p.map()).front, true); assert.deepEqual(await cards(p), first)
}))
test('the first start on All: while the places are worked out no card shows, and none is ever seen on top of another', opt, () => withPanel('bc-first-', none, async p => {
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { window.__piles = []; window.__early = 0; const look = () => { const st = window.botControlMap?.state, seen = [...document.querySelectorAll('#map .c3')].filter(e => +getComputedStyle(e).opacity > 0 && getComputedStyle(e).visibility === 'visible'), at = new Set(seen.map(e => (r => Math.round(r.left) + ',' + Math.round(r.top))(e.getBoundingClientRect()))); if (st && !st.list && seen.length > at.size) __piles.push([seen.length, at.size, st.frames]); if (st && !st.frames && document.querySelector('#map .c3')) __early++; requestAnimationFrame(look) }; requestAnimationFrame(look) })()` })
  for (const o of [{ all: true, width: 1600, height: 900 }, { all: true, width: 640, height: 800 }]) { await p.boot(snap(30, 2), { ...o, motion: true }); await p.rest(); assert.ok(await p.evalJs('__early') > 0, 'there was a moment without places'); assert.deepEqual(await p.evalJs('__piles'), []); assert.equal(await p.evalJs(`[...document.querySelectorAll('#map .c3')].filter(e => +getComputedStyle(e).opacity < .3).length`), 0) }
}))
