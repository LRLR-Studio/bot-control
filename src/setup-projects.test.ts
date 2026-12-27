// Projects made and changed in the settings, with a real mouse and real keys, on a layout file in a throwaway folder (setup-helper.ts). Made-up bots.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { BOTS, withSetup } from './setup-helper.ts'
import { SEATS } from './two-projects.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, id = (n: string) => 'id-' + n.toLowerCase()
const TWO = { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'], color: { light: '#00595a', dark: '#2fd6cf' } }, { id: 'meadow', name: 'Meadow', match: ['MEADOW-'], groups: [{ id: 'seeds', name: 'Seeds' }] }], bots: { [id('MEADOW-LAN')]: { project: 'meadow', group: 'Seeds' } } }
const TITLE = `document.querySelector('#s-title').textContent`, tick = (n: string) => `label:has(#t-${id(n)})`, bad = `[...document.querySelectorAll('.s-sw')].map(b => b.id + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))`
// Everything in the column that is cut or reaches out of it.
const CUT = `(() => { const box = document.querySelector('#s-body').getBoundingClientRect(); return [...document.querySelectorAll('#settings-menu *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && !e.closest('label.s-item .mut') && (r.right > box.right + 1 || r.left < box.left - 1) }).map(e => e.id || e.className) })()`
// The cards' own elements and what the camera sees; the same afterwards means nothing was made anew.
const MARK = `{ window.__cards = [...document.querySelectorAll('#map .c3')]; } 0`, SAME = `[...document.querySelectorAll('#map .c3')].every((e, i) => e === __cards[i]) && __cards.length === document.querySelectorAll('#map .c3').length`

test('from no file, two projects with bots are made with the mouse only', skip, () => withSetup('bc-proj-mouse-', {}, async ({ p, s, settings, settled }) => {
  await settings(); assert.equal(await p.evalJs(`document.querySelector('#set-projects').textContent.includes('A project gives its bots a colour, a tab and a place on the map.')`), true)
  for (const [name, bots] of [['Harbor', ['HARBOR-GIFT', 'HARBOR-BOAT']], ['Meadow', ['MEADOW-LAN']]] as [string, string[]][]) {
    await p.press('#b-add', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'New project'); await p.send('Input.insertText', { text: name })
    for (const b of bots) await p.press(tick(b), 0, .3, .5); assert.equal(await p.evalJs(`document.querySelector('#t-count').textContent`), bots.length + ' selected')
    await p.press('#b-done', 0, .5, .5); await p.waitFor(`!setupPage && document.activeElement.classList.contains('s-item')`); await settled()
    assert.equal(await p.evalJs(`document.activeElement.querySelector('b').textContent`), name)
  }
  const v = s.json(); assert.deepEqual(v.projects.map((x: any) => [x.name, x.side, x.color.light]), [['Harbor', 'left', '#00595a'], ['Meadow', 'right', '#00699b']]); assert.deepEqual(Object.keys(v.bots), ['HARBOR-GIFT', 'HARBOR-BOAT', 'MEADOW-LAN'].map(id))
  assert.deepEqual(await p.evalJs(`PROJECT_LIST.length + '|' + [...document.querySelectorAll('.proj-tab .logo-name')].map(e => e.textContent)`), '3|All,Harbor,Meadow'); assert.equal(await p.evalJs(`document.querySelector('.s-of').textContent`), '2 of 4')
}))

test('the same with keys only; Enter in the name keeps it, Escape goes back one page', skip, () => withSetup('bc-proj-keys-', {}, async ({ p, s, settled }) => {
  const to = async (what: string) => { for (let i = 0; i < 60; i++) { if (await p.evalJs(`!!document.activeElement?.matches(${JSON.stringify(what)})`)) return; await p.key('Tab') } throw Error('not reached with Tab: ' + what) }
  await p.evalJs(`document.querySelector('#settings').focus(); 0`); await p.key('Enter'); await sleep(200)
  for (const [name, bot, colour] of [['Harbor', 'HARBOR-CREW', 0], ['Meadow', 'MEADOW-OTT', 2]] as [string, string, number][]) {
    await to('#b-add'); await p.key('Enter'); await sleep(60); await p.send('Input.insertText', { text: name }); await p.key('Enter')
    await to('.s-sw'); for (let i = 0; i < colour; i++) await p.key('ArrowRight'); if (colour) await p.key(' ')
    await to('#t-' + id(bot)); await p.key(' '); await to('#b-done'); await p.key('Enter'); await p.waitFor('!setupPage'); await settled()
  }
  const v = s.json(); assert.deepEqual(v.projects.map((x: any) => x.name), ['Harbor', 'Meadow']); assert.notEqual(v.projects[0].color.light, v.projects[1].color.light); assert.deepEqual(Object.keys(v.bots), [id('HARBOR-CREW'), id('MEADOW-OTT')])
  await to('#b-add'); await p.key('Enter'); await sleep(60); await p.key('Escape'); await sleep(60); assert.deepEqual(await p.evalJs(`[setupPage, ui.setup, document.activeElement.id]`), [null, true, 'b-add']); await p.key('Escape'); await sleep(300); assert.equal(await p.evalJs('ui.setup'), false)
}))

test('with the map turned a new colour leaves the camera and the cards as they are, and Undo gives the file back byte for byte', skip, () => withSetup('bc-proj-colour-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  await settings(); await p.drag(...(await p.blank()), 170, 0); await p.rest(); const camera = await p.map(), was = s.text(), pick = (m: any) => m.cam; assert.equal(camera.front, false, 'turned'); await p.evalJs(MARK)
  await p.press('#p-harbor', 0, .5, .5); assert.deepEqual([await p.evalJs(TITLE), await p.evalJs(bad)], ['Harbor', ['sw-Teal*', 'sw-Sky', 'sw-Yellow', 'sw-Orange', 'sw-Pink', 'sw-Stone', 'sw-other']])
  await p.press('#sw-Pink', 0, .5, .5); await settled(); assert.equal(s.json().projects[0].color.light, '#8f1f58')
  assert.equal(await p.evalJs(`getComputedStyle(document.documentElement).getPropertyValue('--left-comet').trim()`), '#ff9cc4'); assert.deepEqual(pick(await p.map()), pick(camera)); assert.equal(await p.evalJs(SAME), true, 'the same cards')
  assert.equal(await p.evalJs(`document.querySelector('#s-undo').title`), 'Undo: Harbor given another colour'); await p.press('#s-undo', 0, .5, .5); await settled(); assert.equal(s.text(), was); assert.equal(await p.evalJs(`document.querySelector('#toast').textContent + document.querySelector('#s-undo').hidden`), 'Undone.true')
  assert.deepEqual(pick(await p.map()), pick(camera)); assert.equal(await p.evalJs(SAME), true)
}))

test('any colour of one’s own: typed, close to purple is said, a wrong one is refused; shades set by hand are from the file', skip, () => withSetup('bc-proj-own-', { files: { 'layout.json': { ...TWO, projects: [{ ...TWO.projects[0], color: { light: { line: '#111111', head: '#222222' }, dark: '#eeeeee' } }, TWO.projects[1]] } } }, async ({ p, s, settings, type, settled }) => {
  await settings(); await p.press('#p-harbor', 0, .5, .5); assert.equal((await p.evalJs(bad)).at(-1), 'sw-file*')
  await p.press('#sw-other', 0, .5, .5); await type('#f-hex', 'teal'); await sleep(150); assert.equal(await p.evalJs(`document.querySelector('#e-hex').textContent`), 'Write a colour like #2b6cb0.')
  await type('#f-hex', '#8250df'); await settled(); assert.equal(await p.evalJs(`document.querySelector('#h-hex').textContent`), 'Close to the purple of decisions.'); assert.equal(s.json().projects[0].color.light, '#8250df'); assert.equal((await p.evalJs(bad)).at(-1), 'sw-other*')
  await p.evalJs(`{ const c = document.querySelector('#c-any'); c.value = '#f5b800'; c.dispatchEvent(new Event('change', { bubbles: true })) } 0`); await settled(); assert.equal(s.json().projects[0].color.dark, '#f5b800'); assert.equal(await p.evalJs(`document.querySelector('#h-hex').hidden`), true)
}))

test('names: a new one is on the tab at once and keeps the bots; an empty one, one that is there, and a fifth project are refused in words', skip, () => withSetup('bc-proj-names-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled }) => {
  const says = (k: string) => p.evalJs(`document.querySelector('#e-${k}').textContent`), tabs = `[...document.querySelectorAll('.proj-tab .logo-name')].map(e => e.textContent).join()`
  await settings(); await p.press('#p-meadow', 0, .5, .5); await type('#f-p-name', 'Field'); await settled(); assert.equal(await p.evalJs(tabs), 'All,Harbor,Field'); assert.equal(await p.evalJs(TITLE), 'Field'); assert.equal(await p.evalJs(`botMeta('${id('MEADOW-LAN')}').group`), 'seeds')
  await type('#f-p-name', ''); await settled(); assert.equal(await says('p-name'), 'A project needs a name.'); await type('#f-p-name', 'harbor'); await settled(); assert.equal(await says('p-name'), 'There is already a project named harbor.'); assert.equal(s.json().projects[1].name, 'Field')
  await p.key('Escape'); await p.key('Escape'); await sleep(60); await p.press('#b-add', 0, .5, .5); await p.press('#b-done', 0, .5, .5); await sleep(150); assert.equal(await says('new'), 'A project needs a name.'); assert.equal(await p.evalJs('document.activeElement.id'), 'f-new')
  for (const n of ['Third', 'Fourth']) { if (!await p.evalJs('!!setupPage')) await p.press('#b-add', 0, .5, .5); await type('#f-new', n, false); await p.press('#b-done', 0, .5, .5); await p.waitFor('!setupPage'); await settled() }
  assert.deepEqual(await p.evalJs(`[document.querySelector('#b-add').disabled, document.querySelector('#h-add').textContent]`), [true, 'Four projects are the most.'])
}))

test('the tick list: find, select what is shown, a range with Shift, and a bot that leaves another project', skip, () => withSetup('bc-proj-ticks-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  const rows = `[...document.querySelectorAll('.s-ticks li:not([hidden]) b')].map(e => e.textContent)`, on = `[...setupPage.ticked].length`
  await settings(); await p.press('#b-add', 0, .5, .5); await p.send('Input.insertText', { text: 'Pier' }); await p.press('#t-find', 0, .5, .5); await p.send('Input.insertText', { text: 'harbor' }); await sleep(50); assert.equal((await p.evalJs(rows)).length, 6)
  assert.equal(await p.evalJs(`document.querySelector('#t-all').textContent`), 'Select 6 shown'); await p.press('#t-all', 0, .5, .5); assert.equal(await p.evalJs(on), 6); await p.press('#t-all', 0, .5, .5); assert.equal(await p.evalJs(on), 0)
  await p.press('.s-ticks li:not([hidden]) label', 0, .3, .5); const [x, y] = await p.at('.s-ticks li:not([hidden]) + li:not([hidden]) + li:not([hidden]) label', .3, .5); await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1, modifiers: 8 }); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1, modifiers: 8 }); assert.equal(await p.evalJs(on), 3)
  assert.equal(s.asked, undefined); const before = s.told.changed; await p.press('#b-done', 0, .5, .5); await p.waitFor('!setupPage'); await settled(); assert.equal(s.told.changed, before + 1, 'one change for all of it'); assert.equal(s.json().projects.length, 3); assert.equal(Object.keys(s.json().bots).length, 4)
}))

test('a file changed by hand, a broken one and a locked one are said in words, and the newer one is shown', skip, () => withSetup('bc-proj-hand-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled, tell }) => {
  const { writeFileSync, chmodSync } = await import('node:fs'), say = `document.querySelector('#s-say').hidden ? '' : document.querySelector('#s-say').textContent`
  await settings(); await p.press('#p-harbor', 0, .5, .5); writeFileSync(s.at(), JSON.stringify({ ...TWO, projects: [{ ...TWO.projects[0], name: 'Dock' }, TWO.projects[1]] })); await type('#f-p-name', 'Pier'); await settled()
  assert.equal(await p.evalJs(`document.querySelector('#e-p-name').textContent`), 'layout.json was changed elsewhere. The newer one is shown; your last change was not saved.'); assert.equal(await p.evalJs(`document.querySelector('#f-p-name').value`), 'Dock')
  await type('#f-p-name', 'Pier'); await settled(); assert.equal(s.json().projects[0].name, 'Pier')
  writeFileSync(s.at(), '{ "v": 1,'); await p.press('#sw-Pink', 0, .5, .5); await settled(); assert.equal(await p.evalJs(say), 'layout.json is not valid JSON. Nothing can be changed here until it is put right.'); assert.equal(await p.evalJs(`document.querySelector('#sw-Pink').disabled`), true); assert.equal(s.text(), '{ "v": 1,')
  writeFileSync(s.at(), JSON.stringify(TWO)); chmodSync(s.at(), 0o444); await tell({ reload: true }); await sleep(400); await p.press('#s-close', 0, .5, .5); await sleep(300); await settings(); await sleep(150); assert.equal(await p.evalJs(say), 'layout.json is write-protected.'); assert.equal(await p.evalJs(`document.querySelector('#b-add').disabled`), true)
  // Unlocked, or put right to the text it had: the next read is enough, with the settings left open.
  chmodSync(s.at(), 0o644); await tell({ reload: true }); await sleep(400); assert.deepEqual([await p.evalJs(say), await p.evalJs(`document.querySelector('#b-add').disabled`)], ['', false])
  writeFileSync(s.at(), '{ "v": 1,'); await tell({ reload: true }); await sleep(400); assert.match(await p.evalJs(say), /not valid JSON/); writeFileSync(s.at(), JSON.stringify(TWO)); await tell({ reload: true }); await sleep(400); assert.equal(await p.evalJs(say), '')
}))

test('a form that did not come is asked for again, with the next read at the latest, and not without end', skip, () => withSetup('bc-proj-late-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, tell }) => {
  let n = 0; const real = s.handlers.layoutForm; s.handlers.layoutForm = async () => { if (n++ < 6) throw Error('not up yet'); return real() }
  await settings(); await sleep(300); assert.equal(await p.evalJs('setupForm'), null); const first = n; assert.ok(first >= 1 && first <= 3, first + ' times'); await sleep(500); assert.equal(n, first, 'it does not go on by itself')
  n = 6; await tell({ reload: true }); await sleep(400); assert.equal(await p.evalJs('setupForm.projects.length'), 2)
}))

test('a name that is refused after its page was left is said above, or as a toast when the settings are closed; a later change that is stored takes it away', skip, () => withSetup('bc-proj-refused-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled }) => {
  const above = `document.querySelector('#s-say').hidden ? '' : document.querySelector('#s-say').textContent`, WHY = 'There is already a project named Meadow.'
  await settings(); await p.press('#p-harbor', 0, .5, .5); await type('#f-p-name', 'Meadow', false); await p.press('#s-back', 0, .5, .5); await settled(); assert.deepEqual([await p.evalJs('setupPage'), await p.evalJs(above)], [null, WHY])
  await type('#f-names', 'Ann'); await settled(); assert.deepEqual([s.json().owner.names, await p.evalJs(above)], [['Ann'], ''])
  await p.press('#p-harbor', 0, .5, .5); await type('#f-p-name', 'Meadow', false); await p.press('#s-close', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`document.querySelector('#toast').textContent`), WHY); assert.equal(s.json().projects[0].name, 'Harbor')
}))

test('any plain colour made here stays one of one’s own, also when both halves had to be changed', skip, () => withSetup('bc-proj-other-', {}, async ({ p, settings, type }) => {
  await settings(); await p.press('#b-add', 0, .5, .5); await p.press('#sw-other', 0, .5, .5)
  for (const h of ['#0088cc', '#e53935']) { await type('#f-hex', h); await sleep(150); assert.equal((await p.evalJs(bad)).at(-1), 'sw-other*', h); assert.equal(await p.evalJs(`!!document.querySelector('#f-hex')`), true, h) }
}))

test('with fixed places a name, a colour and an added project move nothing on that project’s tab', skip, () => {
  // The seats are those of other made-up bots; here only that the project's own circles and the owner stay.
  const seat = { harbor: ['HARBOR-MGR', 'HARBOR-GIFT', 'HARBOR-BOAT'], meadow: ['MEADOW-LAN', 'MEADOW-OTT'] }, bots: any = {}; const names = Object.keys(SEATS.seats)
  for (const n of seat.harbor) bots[id(n)] = { project: 'harbor', group: 'docks', name: n, seat: names.filter(k => SEATS.seats[k][0] === '-1:docks')[seat.harbor.indexOf(n)] }; for (const n of seat.meadow) bots[id(n)] = { project: 'meadow', group: 'seeds', name: n, seat: names.filter(k => SEATS.seats[k][0] === '1:seeds')[seat.meadow.indexOf(n)] }
  const raw = { v: 1, seats: 'seats.json', projects: [{ id: 'harbor', name: 'Harbor', side: 'left', groups: [{ id: 'docks', name: 'Docks' }] }, { id: 'meadow', name: 'Meadow', side: 'right', groups: [{ id: 'seeds', name: 'Seeds' }] }], bots }
  return withSetup('bc-proj-seats-', { files: { 'layout.json': raw, 'seats.json': SEATS } }, async ({ p, s, settings, type, settled }) => {
    const places = `Object.fromEntries([...document.querySelectorAll('#map .node')].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return [e.dataset.bot || 'ME', [r.left, r.top + scrollY, r.width].map(v => +v.toFixed(2))] }))`, own = async () => { const all = await p.evalJs(places); return Object.fromEntries(Object.entries(all).filter(([k]) => k === 'ME' || seat.harbor.some(n => id(n) === k))) }
    await p.evalJs(`projectTo('harbor'); 0`); await sleep(200); await settings(); await p.rest(); const was = await own(); assert.equal(Object.keys(was).length, 4)
    await p.press('#p-harbor', 0, .5, .5); await type('#f-p-name', 'Pier'); await settled(); assert.deepEqual(await own(), was, 'a name'); await p.press('#sw-Pink', 0, .5, .5); await settled(); assert.deepEqual(await own(), was, 'a colour')
    await p.key('Escape'); await sleep(60); await p.press('#b-add', 0, .5, .5); await p.send('Input.insertText', { text: 'New' }); await p.press(tick('HELPER'), 0, .3, .5); await p.press('#b-done', 0, .5, .5); await p.waitFor('!setupPage'); await settled(); await p.evalJs(`projectTo('harbor'); 0`); await sleep(300); await p.rest(); assert.deepEqual(await own(), was, 'a third project')
  })
})

test('narrow and wide, nothing is cut or reaches out, on every page; the browser view has none of it', skip, () => withSetup('bc-proj-widths-', { files: { 'layout.json': { ...TWO, projects: [...TWO.projects, { id: 'long', name: 'A project with quite a long name that goes on and on' }] } } }, async ({ p, start, settings }) => {
  for (const width of [340, 420, 900, 1200, 2560]) {
    await start({ width }); await settings(); assert.deepEqual(await p.evalJs(CUT), [], 'settings at ' + width); await p.press('#p-long', 0, .5, .5); assert.deepEqual(await p.evalJs(CUT), [], 'a project at ' + width); await p.press('#sw-other', 0, .5, .5); assert.deepEqual(await p.evalJs(CUT), [], 'its own colour at ' + width)
    await p.evalJs(`document.querySelector('#s-title').focus(); 0`); await p.key('Escape'); await sleep(50); await p.press('#b-add', 0, .5, .5); assert.deepEqual(await p.evalJs(CUT), [], 'a new one at ' + width); await p.key('Escape'); await sleep(50); await p.press('#b-photo', 0, .5, .5); assert.deepEqual(await p.evalJs(CUT), [], 'a picture at ' + width)
  }
  assert.equal(BOTS.length, 12)
}))

test('a button pressed at a person’s pace right after typing does what it says: nothing is drawn anew under the finger', skip, () => withSetup('bc-proj-pace-', {}, async ({ p, s, settings, settled }) => {
  const slow = async (sel: string) => { const [x, y] = await p.at(sel, .5, .5); await p.mouse('mouseMoved', x, y); await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await sleep(180); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(60) }
  await settings(); await p.press('#f-name', 0, .5, .5); await p.send('Input.insertText', { text: 'Sam' }); await slow('#b-photo'); assert.equal(await p.evalJs('setupPage?.kind'), 'picture'); assert.equal(s.settings.kept.ownerName, 'Sam'); await slow('#pic-cancel')
  await p.press('#b-add', 0, .5, .5); await slow('#sw-other'); await p.press('#f-new', 0, .5, .5); await p.send('Input.insertText', { text: 'Harbor' }); await p.press('#f-hex', 0, .5, .5); await p.send('Input.insertText', { text: '#8f1f58' }); await slow('#b-done')
  await p.waitFor('!setupPage'); await settled(); assert.deepEqual([s.json().projects[0].name, s.json().projects[0].color.light], ['Harbor', '#8f1f58'])
}))

test('with motion on, a name or colour refused while the settings slide away comes as a toast, wide and narrow; a new project given up says nothing', skip, () => withSetup('bc-proj-slide-', { files: { 'layout.json': TWO }, boot: { motion: true } }, async ({ p, s, start, settings, type }) => {
  const TOAST = `document.querySelector('#toast').textContent`
  for (const [width, x] of [[1200, '#s-close'], [420, '#back']] as [number, string][]) {
    await start({ width }); await settings(); await p.press('#p-harbor', 0, .5, .5); await type('#f-p-name', 'Meadow', false); await p.press(x, 0, .5, .5); await sleep(500); assert.deepEqual(await p.evalJs(`[ui.setup, ${TOAST}]`), [false, 'There is already a project named Meadow.'], 'a name at ' + width)
    await start({ width }); await settings(); await p.press('#p-harbor', 0, .5, .5); await p.press('#sw-other', 0, .5, .5); await type('#f-hex', 'teal', false); await p.press(x, 0, .5, .5); await sleep(500); assert.equal(await p.evalJs(TOAST), 'Write a colour like #2b6cb0.', 'a colour at ' + width)
  }
  for (const [away, open] of [['#s-back', true], ['#s-close', false]] as [string, boolean][]) {
    await start(); await settings(); await p.press('#b-add', 0, .5, .5); await p.press('#sw-other', 0, .5, .5); await type('#f-hex', 'teal', false); await p.press(away, 0, .5, .5); await sleep(500)
    assert.deepEqual(await p.evalJs(`[ui.setup, document.querySelector('#s-say').textContent, ${TOAST}]`), [open, '', ''], away)
  }
  assert.deepEqual(s.json(), TWO)
}))

test('what was not saved because of a change elsewhere is said until a later change is saved', skip, () => withSetup('bc-proj-later-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  const { writeFileSync } = await import('node:fs'), says = `document.querySelector('#e-side').hidden ? '' : document.querySelector('#e-side').textContent`
  await settings(); await p.press('#p-harbor', 0, .5, .5); writeFileSync(s.at(), JSON.stringify({ ...TWO, note: 1 })); await p.press('#side-top', 0, .5, .5); await settled(); assert.match(await p.evalJs(says), /changed elsewhere/)
  await p.press('#sw-Pink', 0, .5, .5); await settled(); assert.equal(s.json().projects[0].color.light, '#8f1f58'); assert.equal(await p.evalJs(says), '')
}))

test('why a text could not be stored goes when the file is all right again or shut in another way, and the text stays', skip, () => withSetup('bc-proj-shut-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled, tell }) => {
  const { chmodSync, renameSync, symlinkSync, unlinkSync, writeFileSync } = await import('node:fs'), FIELD = `document.querySelector('#f-p-name')`, says = `document.querySelector('#e-p-name').hidden ? '' : document.querySelector('#e-p-name').textContent`, above = `document.querySelector('#s-say').hidden ? '' : document.querySelector('#s-say').textContent`
  const read = async () => { await tell({ reload: true }); await sleep(400) }
  await settings(); await p.press('#p-harbor', 0, .5, .5); await type('#f-p-name', 'Pier', false); writeFileSync(s.at(), '{ "v": 1,'); await p.key('Enter'); await settled(); assert.match(await p.evalJs(says), /not valid JSON/)
  writeFileSync(s.at(), JSON.stringify(TWO)); await read(); assert.deepEqual(await p.evalJs(`[${says}, ${above}, ${FIELD}.value, ${FIELD}.readOnly]`), ['', '', 'Pier', false])
  renameSync(s.at(), s.at('real.json')); symlinkSync(s.at('real.json'), s.at()); await p.key('Enter'); await settled(); assert.match(await p.evalJs(says), /is a link/)
  unlinkSync(s.at()); renameSync(s.at('real.json'), s.at()); chmodSync(s.at(), 0o444); await read(); assert.deepEqual(await p.evalJs(`[${says}, ${above}, ${FIELD}.value]`), ['', 'layout.json is write-protected.', 'Pier'])
  chmodSync(s.at(), 0o644); await read(); await p.key('Enter'); await settled(); assert.equal(s.json().projects[0].name, 'Pier')
}))

test('a long name of a project makes no page wider than the column; the whole of it is in the tip of the title', skip, () => {
  const name = '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허'; assert.equal(name.length, 28)
  return withSetup('bc-proj-long-', { files: { 'layout.json': { ...TWO, projects: [{ ...TWO.projects[0], name }, TWO.projects[1]] } } }, async ({ p, start, settings }) => {
    const over = `(() => { const right = e => e.getBoundingClientRect().right; return Math.round(Math.max(...['#s-body', '#s-page *'].flatMap(q => [...document.querySelectorAll(q)]).filter(e => e.offsetWidth).map(right)) - right(document.querySelector('#settings-menu'))) })()`
    for (const width of [340, 1200]) {
      await start({ width }); await settings(); await p.press('#p-harbor', 0, .5, .5); assert.ok(await p.evalJs(over) <= 0, 'the project at ' + width); assert.equal(await p.evalJs(`document.querySelector('#s-title').title`), name)
      await p.press('#b-bots-in', 0, .5, .5); assert.ok(await p.evalJs(over) <= 0, 'Add bots at ' + width); assert.equal(await p.evalJs(`document.querySelector('#s-title').title`), 'Add bots to ' + name)
    }
  })
})
