// The settings menu and the map together: each Map row pressed with a real mouse, what is stored before the first picture,
// Reset, the page that goes away with its tab, Calm and Off, and the kept places of the bots when the storage cannot be read.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, withPanel } from './panel-helper.ts'
import { SEATED } from './two-projects.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'
const L = (globalThis as any).BotLayout, opt = { skip: !hasChrome, timeout: 120000 }, none = (e: string[]) => assert.deepEqual(e, []), SHIFT = 8
const snap = (n: number, projects: number, groups = true) => { const bots = madeBots(n), raw = madeLayout(n, projects, groups), l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), raw ? L.view(l, { rev: [n, projects, groups].join() }) : null) as any }
const cards = (p: any) => p.evalJs(`Object.fromEntries(botControlMap.state.cards.map(c => [c.id, [Math.round(c.x), Math.round(c.y)]]))`)
const pick = async (p: any, key: string, v: string) => { const b = `[data-pref="${key}"][data-v="${v}"]`; await p.evalJs(`document.querySelector('${b}').scrollIntoView({ block: 'nearest' }); 0`); await p.press(b, 0, .5, .5); await sleep(80); await p.rest() }
const marked = (p: any, key: string) => p.evalJs(`document.querySelector('[data-pref="${key}"][aria-checked=true]').dataset.v`)
const gear = async (p: any) => { await p.evalJs('scrollTo(0, 0); 0'); await p.press('#settings', 0, .5, .5) } // reaching a row below may have scrolled the page
const open = async (p: any) => { await gear(p); await sleep(300); await p.rest() } // the settings stand beside the map, which is narrower then
const at = (p: any) => p.evalJs('ui.project'), kept = (p: any) => p.evalJs(`__reqs.filter(r => r[0] === 'keepPlan').length`)

test('each Map row changes the map at once, and back again leaves everyone where they were', opt, () => withPanel('bc-rows-', none, async p => {
  await p.boot(snap(20, 0)); await p.rest(); await open(p); const first = await cards(p)
  await pick(p, 'layout', 'orbit'); assert.notDeepEqual(await cards(p), first); await pick(p, 'layout', 'scatter'); assert.deepEqual(await cards(p), first)
  await p.boot(snap(20, 3), { all: true }); await p.rest(); const alone = await cards(p); await open(p); const all = await cards(p)
  const ink = () => p.evalJs(`(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; return s })(document.querySelector('#map canvas'))`), like = (a: number, b: number) => assert.ok(Math.abs(a / b - 1) < .02, a + ' ' + b); await sleep(300); const plain = await ink() // the pointer has left the map
  await pick(p, 'projectAreas', 'on'); assert.ok(await ink() > plain * 1.05, 'areas are drawn'); assert.deepEqual(await cards(p), all); await pick(p, 'projectAreas', 'off'); like(await ink(), plain)
  await pick(p, 'groupCircles', 'off'); assert.ok(await ink() < plain, 'circles are gone'); assert.deepEqual(await cards(p), all); await pick(p, 'groupCircles', 'on'); like(await ink(), plain)
  await pick(p, 'allTab', 'first'); assert.equal(await at(p), 'all'); await pick(p, 'allTab', 'off'); assert.equal(await at(p), 'harbor'); assert.equal(await p.evalJs(`!!$('#ptab-all')`), false)
  await pick(p, 'allTab', 'on'); assert.equal(await at(p), 'harbor'); await p.key('Escape'); await p.key('ArrowLeft', SHIFT); await p.rest(); assert.equal(await at(p), 'all'); assert.deepEqual(await cards(p), alone)
}))
test('All taken away while its Work list is open: the list, the tab and the map\'s name are those of the first project', opt, () => withPanel('bc-gone-', none, async p => {
  await p.boot(snap(16, 2), { all: true }); await p.evalJs(`tabTo('now'); 0`); await sleep(100); await open(p); await pick(p, 'allTab', 'off')
  assert.equal(await at(p), 'harbor'); assert.equal(await p.evalJs(`$('#ptab-harbor').getAttribute('aria-selected')`), 'true'); assert.match(await p.evalJs(`map.getAttribute('aria-label')`), /^Harbor/)
  assert.equal(await p.evalJs(`document.querySelector('#settings-menu').hidden`), false, 'the menu stays open')
}))
test('stored choices are there with the first picture; what is not known leaves the defaults and stores nothing', opt, () => withPanel('bc-stored-', none, async p => {
  const seen = { v: 2, at: Date.now(), project: 'meadow' }
  await p.boot(snap(16, 3), { stored: { uiState: seen, 'prefs:v1': { v: 1, allTab: 'first', groupCircles: 'off' } } }); await p.rest(); assert.equal(await at(p), 'all'); assert.equal(await p.evalJs('mapPrefs.groupCircles'), 'off')
  await p.boot(snap(16, 3), { stored: { uiState: seen } }); await p.rest(); assert.equal(await at(p), 'meadow')
  await p.boot(snap(16, 0)); await p.rest(); const scattered = await cards(p); assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'setPrefs')`), [])
  await p.evalJs(`__live({ prefs: { prefs: { usage: null, prompts: null }, known: false, saved: true } }); 0`); await sleep(80); await p.rest(); assert.deepEqual(await cards(p), scattered)
  await p.evalJs(`__live({ prefs: { prefs: { ...prefsNow, layout: 'orbit' }, known: true, saved: true } }); 0`); await sleep(80); await p.rest(); assert.notDeepEqual(await cards(p), scattered, 'known after all: the map follows')
}))
test('Reset takes the look and the map back and leaves every kept place alone', opt, () => withPanel('bc-reset-', none, async p => {
  await p.boot(snap(20, 0)); await p.rest(); await open(p); const first = await cards(p); await pick(p, 'layout', 'orbit'); await pick(p, 'theme', 'light')
  const plans = await p.evalJs('JSON.stringify(mapPlans)'), n = await kept(p); assert.equal(Object.keys(JSON.parse(plans)).length, 2)
  await p.evalJs(`document.querySelector('#set-reset').scrollIntoView({ block: 'nearest' }); 0`); await p.press('#set-reset', 0, .5, .5); await sleep(80); await p.rest()
  assert.deepEqual([await marked(p, 'layout'), await marked(p, 'theme')], ['scatter', 'orca']); assert.deepEqual(await cards(p), first); assert.equal(await p.evalJs('JSON.stringify(mapPlans)'), plans); assert.equal(await kept(p), n)
}))
test('new data while the menu is open: the menu, its focus and the map stay; a row that applies now comes in', opt, () => withPanel('bc-news-', none, async p => {
  const at2 = snap(16, 2); await p.boot(at2, { all: true }); await p.rest(); await open(p); await pick(p, 'projectAreas', 'on'); const all = await cards(p), focus = `document.activeElement.dataset.pref + ' ' + document.activeElement.dataset.v`
  await p.evalJs(`__snap = ${JSON.stringify({ ...at2, at: at2.at + 5000, busy: [at2.bots[3]] })}; load(true).then(() => 0)`); await sleep(200); await p.rest()
  assert.equal(await p.evalJs(focus), 'projectAreas on'); assert.deepEqual(await cards(p), all); assert.equal(await marked(p, 'projectAreas'), 'on')
  await p.evalJs(`__snap = ${JSON.stringify(snap(16, 1, false))}; load(true).then(() => 0)`); await sleep(200); await p.rest()
  assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#set-rows [role=radiogroup]')].map(e => e.firstChild.dataset.pref).filter(k => MAP_KEYS.includes(k))`), ['layout', 'traces'])
}))
test('Off: another tab and another layout are there in the next frame; Calm: they still glide, and nothing pulses without end', opt, () => withPanel('bc-still-', none, async p => {
  const steps = (go: string) => p.evalJs(`(async () => { const c = () => JSON.stringify(botControlMap.state.cards.map(c => [Math.round(c.x), Math.round(c.y)])), l = new Set(); ${go}; for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); l.add(c()) } return l.size })()`)
  const forever = () => p.evalJs(`document.getAnimations().filter(a => a.effect.getComputedTiming().iterations === Infinity && a.playState === 'running' && a.effect.target.closest('#map')).length`)
  await p.boot(snap(16, 3), { all: true, motion: true }); await p.rest(); await p.evalJs(`projectTo('meadow'); 0`); await sleep(1500); await p.rest(); await p.evalJs(`projectTo('all'); 0`); await sleep(1500); await p.rest(); assert.ok(await forever() > 0); await open(p)
  await pick(p, 'motion', 'off'); await sleep(100); assert.equal(await forever(), 0); assert.ok(await steps(`projectTo('meadow')`) <= 2, 'Off: tab'); assert.ok(await steps(`projectTo('all')`) <= 2)
  await pick(p, 'motion', 'calm'); await sleep(100); assert.equal(await forever(), 0); assert.ok(await steps(`projectTo('meadow')`) > 10, 'Calm: the camera still goes there')
  await p.boot(snap(16, 0), { motion: true, stored: { 'prefs:v1': { v: 1, motion: 'off' } } }); await p.rest(); assert.ok(await steps(`useMapPrefs({ layout: 'orbit' })`) <= 2, 'Off: layout')
}))
test('kept places that cannot be read are not taken for none: nothing is stored over them, and then everyone is back', opt, () => withPanel('bc-lost-', none, async p => {
  const s = snap(10, 0); await p.boot(s, { all: true }); await p.rest(); const own = await cards(p), plans = await p.evalJs('mapPlans'), sig = Object.keys(plans)[0]
  // As kept from another day: two bots the other way round.
  const [a, b] = s.bots, other = structuredClone(plans); [other[sig].seats[a], other[sig].seats[b]] = [other[sig].seats[b], other[sig].seats[a]]
  await p.boot(s, { all: true, plans: other }); await p.rest(); const right = await cards(p); assert.notDeepEqual(right, own)
  await p.boot(s, { all: true, plans: null }); await p.rest(); assert.deepEqual(await cards(p), own, 'shown all the same'); assert.equal(await kept(p), 0)
  await p.evalJs(`useMapPrefs({ layout: 'orbit' }); 0`); await sleep(100); await p.rest(); await p.evalJs(`useMapPrefs({ layout: 'scatter' }); 0`); await sleep(100); await p.rest(); assert.equal(await kept(p), 0)
  await p.evalJs(`__plans = ${JSON.stringify(other)}; 0`); await p.waitFor('plansKnown', 25000); await sleep(200); await p.rest(); assert.deepEqual(await cards(p), right)
  assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'keepPlan').map(r => r[1].sig === ${JSON.stringify(sig)})`), [false], 'only the plan nobody had is stored')
}))
test('a card with the keyboard on it is made anew when its bot changes sides: the keyboard is on the new one', opt, () => withPanel('bc-focus-', none, async p => {
  const n = 10, bots = madeBots(n), one = (move: string) => { const raw = madeLayout(n, 2, true); if (move) raw.bots[bots[4].id] = { ...raw.bots[bots[4].id], project: move, group: undefined }; const l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'f' })) as any }
  await p.boot(one(''), { all: true }); await p.rest(); await p.evalJs(`window.__was = map.querySelector('.node[data-bot="${bots[4].id}"] .face'); __was.focus(); 0`)
  await p.evalJs(`__snap = ${JSON.stringify(one('meadow'))}; load(true).then(() => 0)`); await sleep(200); await p.rest()
  assert.deepEqual(await p.evalJs(`[__was.isConnected, document.activeElement.closest('.node')?.dataset.bot]`), [false, bots[4].id])
}))
test('cards small on All say the same as ever once a project\'s own page shows them whole', opt, () => withPanel('bc-fit-', none, async p => {
  const s = { ...team(Date.now()), layout: SEATED } as any, says = `Object.fromEntries([...map.querySelectorAll('.node[data-bot] .cr3')].filter(e => getComputedStyle(e).visibility === 'visible').map(e => [e.closest('.node').dataset.bot, e.dataset.fit ?? 'never']))`
  for (const [i, b] of s.bots.entries()) for (let k = 0; k < 1 + i % 3; k++) s.workers.push([b, 700 + i * 9 + k, 'Worker', 'In progress', s.at - 60000, '', null, '', 'x' + i + k])
  const go = async (id: string) => { await p.evalJs(`projectTo('${id}'); 0`); await sleep(100); await p.rest(); await sleep(100); return p.evalJs(says) }
  s.busy = s.bots.slice(); await p.boot(s, { stored: { uiState: { v: 2, at: 0, project: 'harbor' } } }); await p.rest(); const first = await go('harbor'), other = await go('meadow'); assert.ok(Object.keys(first).length > 5 && Object.keys(other).length > 3 && !('id-meadow-mgr' in first) && 'id-meadow-mgr' in other)
  await p.boot(s, { all: true }); await p.rest(); assert.deepEqual(await go('harbor'), first); assert.deepEqual(await go('meadow'), other)
}))
const loose = (n: number, projects: number, out: number) => { const bots = madeBots(n), raw = madeLayout(n, projects, true); for (const b of bots.slice(-out)) delete raw.bots[b.id]; const l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'loose' + projects })) as any }
test('the menu offers only what does something: Project areas goes with the tab All, Map layout is there for a tab of bots without a project', opt, () => withPanel('bc-offers-', none, async p => {
  const has = (k: string) => p.evalJs(`!!document.querySelector('#set-rows [data-pref="${k}"]')`)
  await p.boot(snap(16, 2), { all: true }); await p.rest(); await open(p); assert.deepEqual([await has('projectAreas'), await has('layout')], [true, false])
  await pick(p, 'allTab', 'off'); assert.equal(await has('projectAreas'), false); assert.equal(await p.evalJs(`document.activeElement.dataset.pref + ' ' + document.activeElement.dataset.v`), 'allTab off'); await pick(p, 'allTab', 'on'); assert.equal(await has('projectAreas'), true)
  await p.boot(loose(16, 2, 5), { all: true }); await p.rest(); await open(p); assert.equal(await has('layout'), false, 'on All they stand among the others'); await pick(p, 'allTab', 'off'); assert.equal(await has('layout'), true)
  await gear(p); await p.press('#ptab-shared', 0, .5, .5); await sleep(300); await p.rest(); const was = await cards(p); await open(p); await pick(p, 'layout', 'orbit'); assert.notDeepEqual(await cards(p), was, 'and it does something there')
  await p.boot(loose(16, 1, 5), { all: true }); await p.rest(); await open(p); assert.equal(await has('layout'), true)
}))
