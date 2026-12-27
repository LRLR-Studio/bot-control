// A project's page in the settings beside its name and colour: short name, side, tab order, and removing it (setup-helper.ts). Made-up bots.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup } from './setup-helper.ts'
import { SEATS } from './two-projects.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, id = (n: string) => 'id-' + n.toLowerCase()
const P = (n: string, more: any = {}) => ({ id: n.toLowerCase(), name: n, ...more }), THREE = { v: 1, projects: [P('Harbor', { match: ['HARBOR-'] }), P('Meadow', { match: ['MEADOW-'] }), P('Orchard')], bots: { [id('LEAD')]: { project: 'orchard' } } }
const SIDES = `Object.fromEntries(layoutNow.projects.map(p => [p.title, PLACE_NAMES[p.side]]))`, TABS = `[...document.querySelectorAll('.proj-tab .logo-name')].map(e => e.textContent).join()`, WORDS = `[...document.querySelectorAll('[data-do=side]')].map(b => b.dataset.v + (b.getAttribute('aria-checked') === 'true' ? '*' : '')).join()`, TOAST = `document.querySelector('#toast').textContent`

test('removing the first of three leaves the others on their sides, says what became of its bots, and Undo brings it back', skip, () => withSetup('bc-side-gone-', { files: { 'layout.json': THREE } }, async ({ p, s, settings, settled }) => {
  await settings(); const was = s.text(); assert.deepEqual(await p.evalJs(SIDES), { Harbor: 'left', Meadow: 'right', Orchard: 'top' })
  await p.press('#p-harbor', 0, .5, .5); await p.press('#b-remove', 0, .5, .5); await p.waitFor('!setupPage'); assert.equal(await p.evalJs(TOAST), 'Harbor removed. Its 6 bots have no project now.'); assert.equal(await p.evalJs('document.activeElement.id'), 'b-add')
  await settled(); assert.deepEqual(await p.evalJs(SIDES), { Meadow: 'right', Orchard: 'top' }); assert.equal(await p.evalJs(TABS), 'All,Meadow,Orchard')
  await p.press('#s-undo', 0, .5, .5); await settled(); assert.equal(s.text(), was); assert.deepEqual(await p.evalJs(SIDES), { Harbor: 'left', Meadow: 'right', Orchard: 'top' })
  await p.press('#p-orchard', 0, .5, .5); await p.press('#b-remove', 0, .5, .5); await p.waitFor('!setupPage'); assert.equal(await p.evalJs(TOAST), 'Orchard removed. Its 1 bot has no project now.'); assert.equal(s.json().bots?.[id('LEAD')], undefined)
}))

test('a taken side changes places with the other one; a free one is just taken; with the arrows nothing is chosen until Enter', skip, () => withSetup('bc-side-swap-', { files: { 'layout.json': THREE } }, async ({ p, s, settings, settled }) => {
  await settings(); await p.press('#p-harbor', 0, .5, .5); assert.equal(await p.evalJs(WORDS), 'left*,right,top,bottom'); assert.equal(await p.evalJs(`document.querySelector('#side-right').title`), 'Changes places with Meadow')
  await p.press('#side-right', 0, .5, .5); await settled(); assert.deepEqual(await p.evalJs(SIDES), { Harbor: 'right', Meadow: 'left', Orchard: 'top' }); assert.equal(await p.evalJs(WORDS), 'left,right*,top,bottom')
  await p.key('ArrowRight'); await p.key('ArrowRight'); assert.equal(await p.evalJs('document.activeElement.id'), 'side-bottom'); assert.equal(s.json().projects[0].side, 'right'); await p.key('Enter'); await settled(); assert.deepEqual(await p.evalJs(SIDES), { Harbor: 'bottom', Meadow: 'left', Orchard: 'top' })
  const anew = `['side', 'order'].map(k => document.querySelector('#h-' + k)).map(e => e.hidden ? '' : e.textContent)`, ALL = 'The All projects tab is arranged anew.'; assert.deepEqual(await p.evalJs(anew), [ALL, ALL]); await p.evalJs(`takePrefs({ ...prefsNow, allTab: 'off' }); 0`); await settled(); assert.deepEqual(await p.evalJs(anew), ['', ''], 'not without that tab')
}))

test('Earlier and Later move the tab, and the focus stays on one that can be pressed; the short name is kept and can be taken back', skip, () => withSetup('bc-side-order-', { files: { 'layout.json': THREE } }, async ({ p, s, settings, type, settled }) => {
  await settings(); await p.press('#p-meadow', 0, .5, .5); await p.press('#b-later', 0, .5, .5); await settled(); assert.equal(await p.evalJs(TABS), 'All,Harbor,Orchard,Meadow'); assert.deepEqual(await p.evalJs(`[document.querySelector('#b-later').disabled, document.activeElement.id]`), [true, 'b-earlier'])
  await p.key('Enter'); await settled(); await p.key('Enter'); await settled(); assert.equal(await p.evalJs(TABS), 'All,Meadow,Harbor,Orchard'); assert.equal(await p.evalJs('document.activeElement.id'), 'b-later'); assert.deepEqual(await p.evalJs(SIDES), { Harbor: 'left', Meadow: 'right', Orchard: 'top' }, 'sides stay')
  assert.equal(await p.evalJs(`document.querySelector('#f-p-short').placeholder`), 'Meadow'); await type('#f-p-short', 'Mdw'); await settled(); assert.equal(await p.evalJs(`PROJECT_META.meadow.short`), 'Mdw'); await type('#f-p-short', ''); await settled(); assert.equal(s.json().projects.find((x: any) => x.id === 'meadow').short, undefined)
}))

test('with fixed places a project has no Side row, its side is offered to no other, and the order of the tabs moves no card', skip, () => {
  const names = Object.keys(SEATS.seats), on = (k: string) => names.filter(n => SEATS.seats[n][0] === k), bots: any = {}
  ;['HARBOR-MGR', 'HARBOR-GIFT'].forEach((n, i) => { bots[id(n)] = { project: 'harbor', group: 'docks', seat: on('-1:docks')[i] } }); bots[id('MEADOW-LAN')] = { project: 'meadow', group: 'seeds', seat: on('1:seeds')[0] }
  const raw = { v: 1, seats: 'seats.json', projects: [P('Harbor', { side: 'left', groups: [P('Docks')] }), P('Meadow', { side: 'right', groups: [P('Seeds')] }), P('Orchard', { side: 'top' })], bots }
  return withSetup('bc-side-seats-', { files: { 'layout.json': raw, 'seats.json': SEATS } }, async ({ p, s, settings, settled }) => {
    const places = () => p.evalJs(`Object.fromEntries([...document.querySelectorAll('#map .node')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => { const r = e.getBoundingClientRect(); return [e.dataset.bot || 'ME', [r.left, r.top + scrollY, r.width].map(v => +v.toFixed(2))] }))`)
    await p.evalJs(`projectTo('harbor'); 0`); await sleep(200); await settings(); await p.rest(); const was = await places(); assert.ok(Object.keys(was).length >= 3)
    await p.press('#p-harbor', 0, .5, .5); assert.equal(await p.evalJs(WORDS), ''); await p.press('#b-later', 0, .5, .5); await settled(); assert.deepEqual(s.json().projects.map((x: any) => x.id), ['meadow', 'harbor', 'orchard']); assert.deepEqual(await places(), was)
    await p.key('Escape'); await sleep(60); await p.press('#p-orchard', 0, .5, .5); assert.equal(await p.evalJs(WORDS), 'top*,bottom'); await p.press('#side-bottom', 0, .5, .5); await settled(); assert.deepEqual(await places(), was)
  })
})

test('a text taken back before the first one was stored is stored too', skip, () => withSetup('bc-side-quick-', { slow: 400, files: { 'layout.json': THREE } }, async ({ p, s, settings, type, settled }) => {
  await settings(); await sleep(900); await p.press('#p-meadow', 0, .5, .5); await type('#f-p-short', 'Mdw'); await type('#f-p-short', ''); await sleep(2500); await settled(); assert.equal(s.json().projects[1].short, undefined); assert.equal(await p.evalJs(`document.querySelector('#f-p-short').value`), '')
}))
