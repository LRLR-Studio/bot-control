// Bots whose names begin alike become projects in one press, and the field of a project that says how names begin (setup-helper.ts). Made-up bots.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, B = (name: string) => ({ id: 'id-' + name.toLowerCase().replace(/\W/g, '-'), name, remote: false })
const TWELVE = [...['SEARCH', 'CART', 'STOCK', 'MAIL', 'PHOTOS', 'PRICES', 'RETURNS'].map(n => B('SHOP-' + n)), ...['POSTS', 'IMAGES', 'TAGS', 'NEWS', 'FEED'].map(n => B('BLOG-' + n))]
const OFFER = `[...document.querySelectorAll('.s-offer li')].map(l => [l.querySelector('b').textContent, l.querySelector('.mut').textContent, l.querySelector('input').checked].join('|'))`, HELP = `document.querySelector('#h-alike').textContent`

test('twelve bots with two beginnings become two projects with the gear and two more presses; a later one joins by itself', skip, () => {
  const bots = [...TWELVE]
  return withSetup('bc-alike-', { bots }, async ({ p, s, settings, settled, tell }) => {
    await settings(); await p.press('#b-add', 0, .5, .5); assert.deepEqual(await p.evalJs(OFFER), ['Shop|7 bots · SHOP-|true', 'Blog|5 bots · BLOG-|true']); assert.equal(await p.evalJs(HELP), 'New bots with these names join by themselves. Cards leave the beginning out: SHOP-SEARCH shows as Search.'); assert.equal(await p.evalJs(`document.querySelector('#b-alike').textContent`), 'Make 2 projects')
    await p.press('#b-alike', 0, .5, .5); await p.waitFor('!setupPage'); await settled()
    const v = s.json(); assert.equal(v.bots, undefined, 'no bot is written down'); assert.deepEqual(v.projects.map((x: any) => [x.name, x.match, x.color.light]), [['Shop', ['SHOP-'], '#00595a'], ['Blog', ['BLOG-'], '#00699b']])
    assert.deepEqual(await p.evalJs(`[nameOf('id-shop-search'), botMeta('id-shop-search').project, botsIn(layoutNow.projects[0].id).length]`), ['Search', v.projects[0].id, 7])
    bots.push(B('SHOP-GIFTS')); await tell({ reload: true }); await p.waitFor(`botMeta('id-shop-gifts')`); assert.equal(await p.evalJs(`botMeta('id-shop-gifts').project`), v.projects[0].id)
  })
})

test('one of them left out, or none of it: Add my own; bots of a project, bots the file speaks of and names without a like are not counted', skip, () => withSetup('bc-alike-own-', { bots: [...TWELVE, B('DOCS-ONE'), B('DOCS-TWO'), B('LONELY-BOT'), B('Rex mail'), B('Rex cart'), B('Rexford')], files: { 'layout.json': { v: 1, projects: [{ id: 'blog', name: 'Blog', match: ['BLOG-'] }], bots: { 'id-docs-one': { label: 'One' } } } } }, async ({ p, s, settings, settled }) => {
  await settings(); await p.press('#b-add', 0, .5, .5); assert.deepEqual(await p.evalJs(OFFER), ['Shop|7 bots · SHOP-|true', 'Rex|2 bots · Rex |true'])
  await p.press('label:has(#al-0)', 0, .3, .5); await sleep(60); assert.equal(await p.evalJs(`document.querySelector('#b-alike').textContent`), 'Make 1 project'); await p.press('label:has(#al-1)', 0, .3, .5); await sleep(60); assert.equal(await p.evalJs(`document.querySelector('#b-alike').disabled`), true)
  await p.press('#b-own', 0, .5, .5); assert.deepEqual(await p.evalJs(`[!!document.querySelector('.s-offer'), document.activeElement.id]`), [false, 'f-new']); await p.key('Escape'); await sleep(60)
  await p.press('#b-add', 0, .5, .5); await p.press('label:has(#al-0)', 0, .3, .5); await sleep(60); await p.press('#b-alike', 0, .5, .5); await p.waitFor('!setupPage'); await settled(); assert.deepEqual(s.json().projects[1].match, ['Rex ']); assert.deepEqual(await p.evalJs(`['id-rex-mail', 'id-rexford'].map(b => botMeta(b).project === layoutNow.projects[1].id)`), [true, false])
}))

test('New bots join by name: beginnings are typed with commas, and bots come and go with them', skip, () => withSetup('bc-alike-field-', { bots: TWELVE, files: { 'layout.json': { v: 1, projects: [{ id: 'shop', name: 'Shop' }] } } }, async ({ p, s, settings, type, settled }) => {
  const n = `botsIn('shop').length`; await settings(); await p.press('#p-shop', 0, .5, .5); await type('#f-p-match', 'SHOP-, blog-'); await settled(); assert.deepEqual(s.json().projects[0].match, ['SHOP-', 'blog-']); assert.equal(await p.evalJs(n), 12); assert.equal(await p.evalJs(`document.querySelector('#f-p-match').value`), 'SHOP-, blog-')
  await type('#f-p-match', Array.from({ length: 21 }, (_, i) => 'X' + i).join()); await settled(); assert.equal(await p.evalJs(`document.querySelector('#e-p-match').textContent`), 'Twenty are the most.'); await type('#f-p-match', ''); await settled(); assert.equal(s.json().projects[0].match, undefined); assert.equal(await p.evalJs(n), 0)
}))
