// One bot's page in the settings, reached from the list and from its details, and the bots of all projects (setup-helper.ts). Made-up bots.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { BOTS, withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, id = (n: string) => 'id-' + n.toLowerCase()
const TWO = { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'], groups: [{ id: 'docks', name: 'Docks' }] }, { id: 'meadow', name: 'Meadow', match: ['MEADOW-'] }], bots: { [id('HARBOR-CREW')]: { project: 'harbor', role: 'remote' } } }
const TITLE = `document.querySelector('#s-title').textContent`, on = (act: string) => `[...document.querySelectorAll('[data-do=${act}]')].find(b => b.getAttribute('aria-checked') === 'true')?.textContent`

test('a name on the card leaves a bot that belongs by its name where it is, and survives a new name in Orca', skip, () => {
  const bots = BOTS.map(b => ({ ...b }))
  return withSetup('bc-bot-label-', { files: { 'layout.json': TWO }, bots }, async ({ p, s, settings, type, settled, tell }) => {
    const me = id('HARBOR-GIFT'), seen = `[nameOf('${me}'), botMeta('${me}').project]`; await settings(); await p.press('#b-bots', 0, .5, .5); await p.press('#o-' + me, 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'Gift'); assert.equal(await p.evalJs(`document.querySelector('#f-label').placeholder`), 'Gift')
    await type('#f-label', 'Presents'); await settled(); assert.deepEqual(await p.evalJs(seen), ['Presents', 'harbor']); assert.equal(await p.evalJs(TITLE), 'Presents'); assert.deepEqual(s.json().bots[me], { project: 'harbor', label: 'Presents' })
    bots.find(b => b.id === me)!.name = 'SOMETHING-ELSE'; await tell({ reload: true }); await p.waitFor(`botMeta('${me}').name === 'SOMETHING-ELSE'`); assert.deepEqual(await p.evalJs(seen), ['Presents', 'harbor'])
    await type('#f-label', ''); await settled(); assert.equal(await p.evalJs(`nameOf('${me}')`), 'SOMETHING-ELSE')
  })
})

test('Edit in the details opens the bot’s page; place, group and symbol are chosen there; one on another computer keeps its place', skip, () => withSetup('bc-bot-edit-', { files: { 'layout.json': TWO }, boot: { width: 1600 } }, async ({ p, s, settled }) => {
  const me = id('HARBOR-BOAT'); await p.evalJs(`projectTo('harbor'); 0`); await sleep(200); await p.rest(); await p.press(`#map [data-bot="${me}"]`, 0, .5, .3); await sleep(300); await p.rest(); await p.press('#d-edit', 0, .5, .5); await sleep(200)
  assert.deepEqual(await p.evalJs(`[${TITLE}, ui.setup, ui.selected, document.querySelector('.s-at').textContent, ${on('place')}]`), ['Boat', true, null, 'Harbor', 'In its group'])
  await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v="g:docks"]', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`document.querySelector('.s-at').textContent`), 'Harbor · Docks')
  await p.press('#place-manager', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`isHub('${me}')`), true); assert.equal(await p.evalJs(on('place')), 'Beside you')
  await p.press('#gl-rocket', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`data.icons['${me}']`), 'rocket'); assert.equal(await p.evalJs(`document.querySelector('#h-glyph').hidden`), true); await p.key('ArrowLeft'); assert.equal(await p.evalJs('document.activeElement.id'), 'gl-radar'); await p.press('#gl-bot', 0, .5, .5); await settled(); assert.equal(s.json().bots[me].icon, undefined)
  await p.press('#m-open', 0, .5, .5); await p.press('#m-list [data-v=new]', 0, .5, .5); await p.send('Input.insertText', { text: 'Sails' }); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'bot'`); await settled(); assert.equal(await p.evalJs(`document.querySelector('.s-at').textContent`), 'Harbor · Sails'); await p.press('#m-open', 0, .5, .5); assert.equal(await p.evalJs(`document.querySelectorAll('#m-list button').length > 0`), true, 'it can be moved again'); await p.key('Escape')
  await p.key('Escape'); await sleep(60); assert.deepEqual(await p.evalJs(`[setupPage, ui.setup]`), [null, true]); await p.press('#p-harbor', 0, .5, .5); await p.press('#o-' + id('HARBOR-CREW'), 0, .5, .5); assert.equal(await p.evalJs(`document.querySelectorAll('[data-do=place]').length`), 0); assert.match(await p.evalJs(`document.querySelector('#s-page').textContent`), /On another computer, from your file/)
  await p.press('#s-back', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'Harbor', 'one page back, not all the way')
}))

test('the shared bots: their title, who stands above and below you, and more of them', skip, () => withSetup('bc-bot-shared-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, type, settled }) => {
  await settings(); assert.equal(await p.evalJs(`document.querySelector('#l-shared b').textContent`), 'Shared (in every project)'); await p.press('#l-shared', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'Shared bots'); assert.equal(await p.evalJs(`document.querySelectorAll('#b-shared').length`), 1); await p.press('#b-shared', 0, .5, .5); await p.press('#pic-cancel', 0, .5, .5); assert.equal(await p.evalJs('document.activeElement.id'), 'b-shared', 'back at the button'); await p.press('#b-bots-in', 0, .5, .5); assert.equal(await p.evalJs(TITLE), 'Add bots to Shared (in every project)'); for (const n of ['LEAD', 'HELPER']) await p.press(`label:has(#t-${id(n)})`, 0, .3, .5); await p.press('#b-done', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'shared'`); await settled()
  assert.equal(await p.evalJs(`document.querySelectorAll('#s-page li').length`), 2); await type('#f-s-name', 'Everywhere'); await settled(); assert.equal(await p.evalJs(`layoutNow.shared.title`), 'Everywhere'); await p.press('#o-' + id('LEAD'), 0, .5, .5); await p.press('#place-manager', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`arranged.bots.get('${id('LEAD')}').top`), true); assert.equal(await p.evalJs(on('place')), 'Above you'); assert.deepEqual(s.json().bots[id('LEAD')], { project: 'shared', role: 'manager' })
}))

test('narrow and wide, nothing of these pages is cut or reaches out', skip, () => withSetup('bc-bot-widths-', { files: { 'layout.json': TWO } }, async ({ p, start, settings }) => {
  const cut = `(() => { const box = document.querySelector('#s-body').getBoundingClientRect(); return [...document.querySelectorAll('#settings-menu *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1) }).map(e => e.id || e.className) })()`
  for (const width of [340, 1000, 2560]) { await start({ width }); await settings(); for (const [press, back] of [['#b-bots', 0], ['#o-' + id('HARBOR-GIFT'), 0], ['#m-open', 3], ['#l-shared', 1], ['#p-harbor', 0], ['#b-group', 2]] as [string, number][]) { await p.press(press, 0, .5, .5); await sleep(40); assert.deepEqual(await p.evalJs(cut), [], press + ' at ' + width); for (let i = 0; i < back; i++) { await p.key('Escape'); await sleep(50) } } }
}))
