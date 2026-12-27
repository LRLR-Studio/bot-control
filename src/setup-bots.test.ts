// Bots sorted in the settings: into projects and groups, many at once, on one's own layout file in a throwaway folder (setup-helper.ts). Made-up bots.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { side, withSetup } from './setup-helper.ts'
import { SEATS } from './two-projects.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, id = (n: string) => 'id-' + n.toLowerCase(), tick = (n: string) => `label:has(#t-${id(n)})`
const TWO = { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'], groups: [{ id: 'docks', name: 'Docks' }] }, { id: 'meadow', name: 'Meadow', match: ['MEADOW-'] }], bots: { [id('HARBOR-MGR')]: { project: 'harbor', role: 'manager' }, [id('HARBOR-CREW')]: { project: 'harbor', role: 'remote' } } }
const TITLE = `document.querySelector('#s-title').textContent`, TOAST = `document.querySelector('#toast').textContent`, CHOICES = `[...document.querySelectorAll('#m-list button')].map(b => b.dataset.v).join()`, meta = (n: string) => `[botMeta('${id(n)}').project, botMeta('${id(n)}').group].join()`
const PARTS = `[...document.querySelectorAll('.s-grp')].map(g => (g.querySelector('.s-gh b')?.textContent || '') + ':' + g.querySelectorAll('li').length).join()`

test('five bots moved in one press are one request and one step of Undo', skip, () => withSetup('bc-bots-five-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  const sent: any[] = []; s.asked = (n: string, a: any) => { if (n === 'setLayout') sent.push(a.change) }
  await settings(); const was = s.text(); await p.press('#b-bots', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'All bots'); assert.equal(await p.evalJs(`document.querySelector('#m-open').getAttribute('aria-disabled')`), 'true')
  const five = ['LEAD', 'HELPER', 'MEADOW-LAN', 'MEADOW-OTT', 'HARBOR-GIFT']; for (const n of five) await p.press(tick(n), 0, .3, .5); assert.equal(await p.evalJs(`document.querySelector('#t-count').textContent`), '5 selected')
  await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); assert.equal(await p.evalJs(CHOICES), 'p:harbor,p:meadow,shared,none'); await p.press('#m-list [data-v="p:meadow"]', 0, .5, .5); await settled()
  assert.deepEqual(sent, [{ op: 'bots', ids: sent[0].ids, set: { project: 'meadow' } }]); assert.deepEqual([...sent[0].ids].sort(), five.map(id).sort()); assert.equal(await p.evalJs(five.map(n => `botMeta('${id(n)}').project`).join(' + ')), 'meadow'.repeat(5)); assert.deepEqual(await p.evalJs(`[setupPage.ticked.size, document.activeElement.id, document.querySelector('#m-list').hidden]`), [0, 'm-open', true])
  await p.press('#s-undo', 0, .5, .5); await settled(); assert.equal(s.text(), was)
}))

test('on a project’s page: into a group, a new group for what is ticked, renamed, and removed with its bots staying in the project', skip, () => withSetup('bc-bots-groups-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled }) => {
  await settings(); await p.press('#p-harbor', 0, .5, .5); assert.equal(await p.evalJs(PARTS), 'Coordination:2,Docks:0,Ungrouped:4')
  for (const n of ['HARBOR-MGR', 'HARBOR-GIFT']) await p.press(tick(n), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); assert.equal(await p.evalJs(CHOICES), 'g:docks,g:,new,p:meadow,shared,none')
  await p.press('#m-list [data-v="g:docks"]', 0, .5, .5); await settled(); assert.equal(await p.evalJs(PARTS), 'Coordination:1,Docks:2,Ungrouped:3', 'who had a place beside the owner is seen in the group'); assert.equal(s.json().bots[id('HARBOR-MGR')].role, undefined)
  await p.press(tick('HARBOR-CREW'), 0, .3, .5); await p.press(tick('HARBOR-BOAT'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v="new"]', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'New group'); assert.deepEqual(await p.evalJs(`[document.querySelector('#t-count').textContent, !!document.querySelector('#t-${id('HARBOR-CREW')}')]`), ['1 selected', false], 'one on another computer is not offered')
  await p.press('#b-done', 0, .5, .5); await sleep(150); assert.equal(await p.evalJs(`document.querySelector('#e-g-new').textContent`), 'A group needs a name.'); await type('#f-g-new', 'docks', false); await p.press('#b-done', 0, .5, .5); await sleep(150); assert.equal(await p.evalJs(`document.querySelector('#e-g-new').textContent`), 'There is already a group named docks.')
  await type('#f-g-new', 'Crews', false); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'project'`); await settled(); assert.equal(await p.evalJs(PARTS), 'Coordination:1,Docks:2,Crews:1,Ungrouped:2', 'one on another computer keeps its place'); assert.equal(s.json().bots[id('HARBOR-CREW')].role, 'remote')
  await p.press('#gr-docks', 0, .5, .5); assert.deepEqual(await p.evalJs(`[document.activeElement.id, document.activeElement.value]`), ['f-g-name', 'Docks']); await p.key('Escape'); await sleep(60); assert.deepEqual(await p.evalJs(`[!!document.querySelector('#f-g-name'), setupPage.kind, document.activeElement.id]`), [false, 'project', 'gr-docks'])
  await p.press('#gr-docks', 0, .5, .5); await type('#f-g-name', 'Piers'); await settled(); assert.equal(await p.evalJs(PARTS), 'Coordination:1,Piers:2,Crews:1,Ungrouped:2'); assert.equal(await p.evalJs(meta('HARBOR-GIFT')), 'harbor,docks')
  await p.press('#gx-docks', 0, .5, .5); await settled(); assert.equal(await p.evalJs(PARTS), 'Coordination:1,Crews:1,Ungrouped:4'); assert.equal(await p.evalJs(TOAST), 'Piers removed. Its 2 bots stay in Harbor.')
}))

test('Add bots brings others in; Shared and No project; without a project there is nothing to move to', skip, () => withSetup('bc-bots-add-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled, start }) => {
  await settings(); await p.press('#p-meadow', 0, .5, .5); await p.press('#b-bots-in', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'Add bots to Meadow'); await p.press(tick('LEAD'), 0, .3, .5); await p.press(tick('HELPER'), 0, .3, .5); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'project'`); await settled(); assert.equal(await p.evalJs(PARTS), ':6')
  await p.press(tick('LEAD'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.key('Escape'); await sleep(50); assert.deepEqual(await p.evalJs(`[setupPage.kind, setupPage.moving, document.activeElement.id]`), ['project', false, 'm-open']); await p.key('Enter'); await sleep(50); await p.press('#m-shared', 0, .5, .5); await settled(); assert.equal(await p.evalJs(meta('LEAD')), 'shared,shared')
  await p.press(tick('MEADOW-LAN'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.press('#m-none', 0, .5, .5); await settled(); assert.equal(await p.evalJs(meta('MEADOW-LAN')), 'shared,ungrouped'); assert.deepEqual(s.json().bots[id('MEADOW-LAN')], {})
  const { writeFileSync } = await import('node:fs'); writeFileSync(s.at(), '{ "v": 1 }'); await start(); await settings(); await p.press('#b-bots', 0, .5, .5); assert.deepEqual(await p.evalJs(`[document.querySelectorAll('#s-page li').length, document.querySelectorAll('#s-page [data-tick]').length, !!document.querySelector('#m-open')]`), [12, 0, false])
}))

test('with fixed places a moved bot takes a free one, is said to have none of its own, and no other circle moves, nor a card in one', skip, () => {
  const names = Object.keys(SEATS.seats), on = (k: string) => names.filter(n => SEATS.seats[n][0] === k), bots: any = {}
  ;['HARBOR-MGR', 'HARBOR-GIFT', 'HARBOR-BOAT'].forEach((n, i) => { bots[id(n)] = { project: 'harbor', group: 'docks', seat: on('-1:docks')[i] } }); bots[id('HARBOR-CARGO')] = { project: 'harbor', group: 'cargo', seat: on('-1:cargo')[0] }; bots[id('MEADOW-LAN')] = { project: 'meadow', group: 'seeds', seat: on('1:seeds')[0] }
  const raw = { v: 1, seats: 'seats.json', projects: [{ id: 'harbor', name: 'Harbor', side: 'left', groups: [{ id: 'docks', name: 'Docks' }, { id: 'cargo', name: 'Cargo' }] }, { id: 'meadow', name: 'Meadow', side: 'right', groups: [{ id: 'seeds', name: 'Seeds' }] }], bots }
  return withSetup('bc-bots-seats-', { files: { 'layout.json': raw, 'seats.json': SEATS } }, async ({ p, settings, settled }) => {
    const places = () => p.evalJs(`Object.fromEntries([...document.querySelectorAll('#map .node')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => { const r = e.getBoundingClientRect(); return [e.dataset.bot || 'ME', [r.left, r.top + scrollY, r.width].map(v => +v.toFixed(2))] }))`), circles = () => p.evalJs(`Object.fromEntries(botControlMap.state.groups.filter(g => g.side === -1).map(g => [g.key, g.s.map(v => +v.toFixed(2))]))`)
    await p.evalJs(`projectTo('harbor'); 0`); await sleep(200); await settings(); await p.rest(); const was = await places(), round = await circles(); assert.equal(was[id('HELPER')], undefined)
    await p.press('#b-bots', 0, .5, .5); await p.press(tick('HARBOR-CREW'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v="p:harbor"]', 0, .5, .5); await settled(); await p.press(tick('HARBOR-CREW'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v="g:docks"]', 0, .5, .5); await settled()
    const now = await places(); assert.ok(now[id('HARBOR-CREW')], 'it stands there'); for (const k of ['ME', id('HARBOR-CARGO')]) assert.deepEqual(now[k], was[k], k); const r2 = await circles(); for (const [k, v] of Object.entries(round)) if (k !== '-1:docks') assert.deepEqual(r2[k], v, k)
    await p.key('Escape'); await sleep(60); await p.press('#p-harbor', 0, .5, .5); assert.match(await p.evalJs(`document.querySelector('${tick('HARBOR-CREW')} .mut').textContent`), /no fixed place/); assert.equal(await p.evalJs(`document.querySelector('${tick('HARBOR-GIFT')} .mut').textContent`), '')
    await p.evalJs(`takePrefs({ ...prefsNow, places: 'auto' }); 0`); await settled(); assert.equal(await p.evalJs(`document.querySelector('#s-page').textContent.includes('no fixed place')`), false, 'with automatic places nobody lacks one')
  })
})

test('45 bots in a column of 340 px: found, all shown ones ticked and moved, nothing cut, and the button always in sight', skip, () => {
  const bots = Array.from({ length: 45 }, (_, i) => ({ id: 'n' + i, name: ['PLANT', 'STONE', 'CLOUD'][i % 3] + '-WITH-A-LONG-NAME-' + i, remote: false }))
  return withSetup('bc-bots-many-', { files: { 'layout.json': { v: 1, projects: [{ id: 'a', name: 'A project with a long name of its own', match: ['PLANT-'], groups: [{ id: 'g', name: 'A group with a long name of its own' }] }] } }, bots, boot: { width: 340, height: 700 } }, async ({ p, s, settings, settled }) => {
    const cut = `(() => { const box = document.querySelector('#s-body').getBoundingClientRect(); return [...document.querySelectorAll('#settings-menu *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1) }).map(e => e.id || e.className) })()`
    await settings(); await p.press('#b-bots', 0, .5, .5); assert.deepEqual(await p.evalJs(cut), []); await p.press('#t-find', 0, .5, .5); await p.send('Input.insertText', { text: 'stone' }); await sleep(50); assert.equal(await p.evalJs(`document.querySelector('#t-all').textContent`), 'Select 15 shown'); await p.press('#t-all', 0, .5, .5)
    const [x, y] = await p.at('#m-open', .5, .5); assert.ok(y < 700 && x < 340); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); assert.deepEqual(await p.evalJs(cut), []); await p.press('#m-list [data-v="p:a"]', 0, .5, .5); await settled(); assert.equal(Object.keys(s.json().bots).length, 15)
    await p.key('Escape'); await sleep(60); await p.evalJs(`document.querySelector('#s-title').focus(); 0`); if (await p.evalJs('!!setupPage')) { await p.key('Escape'); await sleep(60) } await p.press('#p-a', 0, .5, .5); assert.equal(await p.evalJs(PARTS), 'A group with a long name of its own:0,Ungrouped:30'); assert.deepEqual(await p.evalJs(cut), [])
  })
})

test('the worker: a role goes with a move into a group, but not that of a bot on another computer; what the form says of the bots’ own entries', async () => {
  const s = side({ 'layout.json': { ...TWO, bots: { ...TWO.bots, [id('LEAD')]: { label: 'Boss' } } } })
  try {
    assert.deepEqual((await s.form()).own, { [id('HARBOR-MGR')]: '', [id('HARBOR-CREW')]: '', [id('LEAD')]: 'Boss' })
    const both = [id('HARBOR-MGR'), id('HARBOR-CREW')]; assert.equal((await s.set({ op: 'bots', ids: both, set: { group: 'docks', role: 'member' } })).ok, true); assert.deepEqual(both.map(b => s.json().bots[b]), [{ project: 'harbor', group: 'docks' }, { project: 'harbor', role: 'remote', group: 'docks' }])
    assert.deepEqual((({ ok, why }) => [ok, why])(await s.set({ op: 'bots', ids: [both[1]], set: { role: 'ops' } })), [false, 'remote'])
  } finally { s.remove() }
})

test('a bot moved away on its own page is ticked no more on the page below, and does not go along with the next', skip, () => withSetup('bc-bots-away-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  const count = `document.querySelector('#t-count').textContent`, open = async () => { await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5) }
  await settings(); await p.press('#p-harbor', 0, .5, .5); await p.press(tick('HARBOR-GIFT'), 0, .3, .5); await p.press('#o-' + id('HARBOR-GIFT'), 0, .5, .5); await open(); await p.press('#m-list [data-v="p:meadow"]', 0, .5, .5); await settled(); await p.press('#s-back', 0, .5, .5); await settled()
  assert.deepEqual([await p.evalJs(TITLE), await p.evalJs(count)], ['Harbor', '']); await p.press(tick('HARBOR-BOAT'), 0, .3, .5); assert.equal(await p.evalJs(count), '1 selected'); await open(); assert.equal(await p.evalJs(CHOICES), 'g:docks,new,p:meadow,shared,none')
  await p.press('#m-none', 0, .5, .5); await settled(); assert.deepEqual([await p.evalJs(meta('HARBOR-GIFT')), await p.evalJs(meta('HARBOR-BOAT'))], ['meadow,ungrouped', 'shared,ungrouped'])
}))

test('renaming groups: Enter without a change closes the field; a second one stays open while the first is stored, and a refusal is not said of the wrong one', skip, () => withSetup('bc-bots-rename-', { slow: 150, files: { 'layout.json': { ...TWO, projects: [{ ...TWO.projects[0], groups: [{ id: 'docks', name: 'Docks' }, { id: 'cranes', name: 'Cranes' }] }, TWO.projects[1]] } } }, async ({ p, s, settings, type, settled }) => {
  const at = `[setupPage.rename, document.activeElement.id, document.querySelector('#f-g-name')?.value ?? null]`
  await settings(); await sleep(200); await p.press('#p-harbor', 0, .5, .5); await p.press('#gr-docks', 0, .5, .5); await p.key('Enter'); await sleep(80); assert.deepEqual(await p.evalJs(at), ['', 'gr-docks', null])
  await p.press('#gr-docks', 0, .5, .5); await type('#f-g-name', 'Piers', false); await p.press('#gr-cranes', 0, .5, .5); await sleep(700); await settled(); assert.equal(s.json().projects[0].groups[0].name, 'Piers'); assert.deepEqual(await p.evalJs(at), ['cranes', 'f-g-name', 'Cranes'])
  await type('#f-g-name', 'Piers', false); await p.press('#gr-docks', 0, .5, .5); await sleep(700); await settled(); assert.deepEqual(await p.evalJs(at), ['docks', 'f-g-name', 'Piers']); assert.deepEqual(await p.evalJs(`[document.querySelector('#e-g-name').textContent, document.querySelector('#s-say').textContent]`), ['', 'There is already a group named Piers.'])
  // Said under the first field already, then the second one is opened: its own field has nothing to say.
  await p.key('Escape'); await sleep(80); await p.press('#gr-cranes', 0, .5, .5); await type('#f-g-name', 'Piers'); await sleep(700); await settled(); assert.equal(await p.evalJs(`document.querySelector('#e-g-name').textContent`), 'There is already a group named Piers.')
  await p.press('#gr-docks', 0, .5, .5); await sleep(700); await settled(); assert.deepEqual(await p.evalJs(at), ['docks', 'f-g-name', 'Piers']); assert.deepEqual(await p.evalJs(`[document.querySelector('#e-g-name').hidden, document.querySelector('#f-g-name').getAttribute('aria-invalid') === 'true']`), [true, false])
}))

test('bots on another computer: groups are not offered to them alone, and with others it is said that they stay', skip, () => withSetup('bc-bots-remote-', { files: { 'layout.json': TWO } }, async ({ p, settings }) => {
  const help = `document.querySelector('#h-move').hidden ? '' : document.querySelector('#h-move').textContent`, SAYS = 'Bots on another computer stay in Coordination.'
  await settings(); await p.press('#p-harbor', 0, .5, .5); await p.press(tick('HARBOR-CREW'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); assert.equal(await p.evalJs(help), ''); await p.press('#m-open', 0, .5, .5); assert.deepEqual([await p.evalJs(CHOICES), await p.evalJs(help)], ['p:meadow,shared,none', SAYS])
  await p.press(tick('HARBOR-BOAT'), 0, .3, .5); await sleep(80); assert.deepEqual([await p.evalJs(CHOICES), await p.evalJs(help)], ['g:docks,g:,new,p:meadow,shared,none', SAYS]); await p.press(tick('HARBOR-CREW'), 0, .3, .5); await sleep(80); assert.equal(await p.evalJs(help), '')
}))

test('on the page of a new group a bot that Undo moved out of the project is ticked no more, and Done leaves it where it is', skip, () => withSetup('bc-bots-undo-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled }) => {
  await settings(); await p.press('#p-harbor', 0, .5, .5); await p.press('#b-bots-in', 0, .5, .5); await p.press(tick('MEADOW-LAN'), 0, .3, .5); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'project'`); await settled()
  await p.press(tick('MEADOW-LAN'), 0, .3, .5); await p.waitFor(`document.querySelector('#m-open').offsetWidth`); await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v="new"]', 0, .5, .5); await p.press('#s-undo', 0, .5, .5); await settled()
  const count = `document.querySelector('#t-count').textContent`; assert.equal(await p.evalJs(count), ''); await p.press(tick('HARBOR-GIFT'), 0, .3, .5); await sleep(80); assert.equal(await p.evalJs(count), '1 selected'); await type('#f-g-new', 'Crews', false); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'project'`); await settled()
  assert.equal(await p.evalJs(meta('MEADOW-LAN')), 'meadow,ungrouped'); assert.equal(s.json().bots[id('MEADOW-LAN')], undefined)
}))
