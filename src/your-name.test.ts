// The person's name, set in the settings: on the card and in every window, stored in Orca's setting. Typed with real keys.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { side, withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }
const CARD = `document.querySelector('.me-t b').textContent + '|' + document.querySelector('.me .av em').textContent`, FIELD = `document.querySelector('#f-name')`

test('the worker cleans the name, stores it in Orca’s setting and tells the windows; anything but a text is refused', async () => {
  const s = side({}, { ownerName: 'Ann' })
  try {
    assert.deepEqual(await s.ask('setOwnerName', { name: '  Sam\u0000  Vale ' }), { ok: true, ownerName: 'Sam Vale' }); assert.equal(s.settings.kept.ownerName, 'Sam Vale'); assert.equal(s.told.named, 1)
    for (const bad of [{}, { name: 7 }, { name: null }, undefined]) assert.equal((await s.handlers.setOwnerName(bad)).ok, false)
    assert.deepEqual(await s.ask('setOwnerName', { name: '' }), { ok: true, ownerName: '' }); assert.deepEqual(s.list(), [], 'the layout file is not made for it')
    s.settings.set = async () => { throw Error('no') }; assert.deepEqual(await s.ask('setOwnerName', { name: 'Kim' }), { ok: false, why: 'failed' })
  } finally { s.remove() }
})

test('a name typed and Enter pressed stands on the card; empty gives You; a second window follows', skip, () => withSetup('bc-name-', {}, async ({ p, s, settings, type, settled, tell }) => {
  assert.equal(await p.evalJs(CARD), 'You|Y'); await settings()
  await type('#f-name', 'Sam', false); await sleep(200); assert.equal(s.settings.kept.ownerName, '', 'not per key'); assert.equal(await p.evalJs(CARD), 'You|Y')
  await p.key('Enter'); await settled(); assert.equal(await p.evalJs(CARD), 'Sam|S'); assert.equal(s.settings.kept.ownerName, 'Sam')
  await type('#f-name', ''); await settled(); assert.equal(await p.evalJs(CARD), 'You|Y')
  await type('#f-name', 'Kim', false); await p.press('#s-title', 0, .5, .5); await settled(); assert.equal(await p.evalJs(CARD), 'Kim|K', 'leaving the field stores it too')
  // What another window stored comes as news, into the field as well.
  s.settings.kept.ownerName = 'Lee'; await tell({ ownerName: 'Lee' }); await sleep(100); assert.equal(await p.evalJs(CARD), 'Lee|L'); assert.equal(await p.evalJs(FIELD + '.value'), 'Lee')
}))

test('a field with the focus is not drawn again when a read comes in, and Escape brings the old text back before it closes anything', skip, () => withSetup('bc-name-focus-', { ownerName: 'Ann' }, async ({ p, s, settings, type, tell }) => {
  await settings(); await type('#f-name', 'Annika', false); await p.evalJs(`window.__field = ${FIELD}; 0`)
  await tell({ reload: true }); await tell({ ownerName: 'Ann' }); await sleep(400)
  assert.deepEqual(await p.evalJs(`[${FIELD} === __field, document.activeElement === __field, __field.value]`), [true, true, 'Annika'])
  await p.key('Escape'); assert.deepEqual(await p.evalJs(`[__field.value, ui.setup, document.activeElement === __field]`), ['Ann', true, true]); assert.equal(s.settings.kept.ownerName, 'Ann')
  await p.key('Escape'); await sleep(300); assert.equal(await p.evalJs('ui.setup'), false)
}))

test('keys in a field are the field’s: Shift+arrow changes no tab, typing stores no view, a letter being put together is not cut', skip, () => withSetup('bc-name-keys-', { files: { 'layout.json': { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'] }, { id: 'meadow', name: 'Meadow', match: ['MEADOW-'] }] } } }, async ({ p, s, settings }) => {
  await settings(); await p.press('#f-name', 0, .5, .5); await sleep(600) // the click's own save
  const tab = await p.evalJs('ui.project')
  await p.evalJs(`{ window.__stored = 0; const was = orca.storage.set; orca.storage.set = (...a) => { if (a[0] === 'uiState') __stored++; return was(...a) } } 0`)
  await p.key('ArrowRight', 8); await p.key('ArrowLeft', 8); await p.send('Input.insertText', { text: 'Mi' }); await p.key('a'); await sleep(900)
  assert.deepEqual(await p.evalJs('[ui.project, __stored]'), [tab, 0])
  await p.evalJs(`${FIELD}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); 0`); await sleep(150); assert.equal(s.settings.kept.ownerName, '')
  const esc = (more: string) => p.evalJs(`${FIELD}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ${more} })); 0`), typed = await p.evalJs(FIELD + '.value')
  for (const more of ['isComposing: true', 'keyCode: 229']) { await esc(more); await sleep(200); assert.deepEqual([await p.evalJs(`[ui.setup, document.activeElement.id, ${FIELD}.value]`), s.settings.kept.ownerName], [[true, 'f-name', typed], ''], more) }
}))

test('the pencil on the owner’s card opens the settings at the name, stays out of the card’s own button, and the focus returns to it', skip, () => withSetup('bc-name-pencil-', {}, async ({ p }) => {
  assert.equal(await p.evalJs(`getComputedStyle(document.querySelector('.me-edit')).opacity`), '0'); await p.hover('.me-face', .5, .5); await sleep(250); assert.equal(await p.evalJs(`getComputedStyle(document.querySelector('.me-edit')).opacity`), '1')
  assert.equal(await p.evalJs(`!!document.querySelector('.me-edit').closest('.me-face')`), false)
  // Another card pointed at: the owner's steps back, and its pencil stays away.
  await p.hover('.node:not(.me)', .5, .5); await sleep(400); assert.deepEqual(await p.evalJs(`[document.querySelector('.me-edit').closest('.c3').classList.contains('dim'), getComputedStyle(document.querySelector('.me-edit')).opacity]`), [true, '0'])
  await p.press('.me-edit', 0, .5, .5); await sleep(300); assert.deepEqual(await p.evalJs(`[ui.setup, document.activeElement.id]`), [true, 'f-name'])
  await p.key('Escape'); await sleep(400); assert.deepEqual(await p.evalJs(`[ui.setup, document.activeElement.className]`), [false, 'me-edit'])
}))
