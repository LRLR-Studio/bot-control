// The settings stand in the column of a bot's details: beside the map, never over it, and one at a time. Pressed with a real mouse and real keys.
import { test, assert } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, withPanel, PLACES } from './panel-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, none = (e: string[]) => assert.deepEqual(e.filter(t => !/^ResizeObserver loop/.test(t)), []) // Chrome's own note when a window gets wide while something fills it, with a bot's details too
const BOT = '#map .node[data-bot="id-harbor-gift"]'
const UP = `[!document.querySelector('#settings-menu').hidden, ui.selected || '', getComputedStyle(document.querySelector('#detail')).display !== 'none', document.querySelector('#settings').getAttribute('aria-expanded')]`
const settings = async (p: any) => { await p.press('#settings', 0, .5, .5); await sleep(120); await p.rest() }

test('beside the map the settings cover no card, and from 2098 px on no card moves for them', skip, () => withPanel('bc-column-', none, async p => {
  for (const width of [1200, 2128, 2560]) {
    await p.boot(team(Date.now()), { width }); await p.rest(); const was = await p.evalJs(PLACES)
    await settings(p)
    const over = await p.evalJs(`(() => { const m = document.querySelector('#settings-menu').getBoundingClientRect(); return [...document.querySelectorAll('#map .node')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom }).map(e => e.dataset.bot) })()`)
    if (width < 2098) assert.deepEqual(over, [], 'cards under the settings at ' + width)
    assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true'])
    if (width > 2098) assert.deepEqual(await p.evalJs(PLACES), was, 'nothing moves at ' + width)
    await p.press('#s-close', 0, .5, .5); await sleep(120); await p.rest()
    assert.deepEqual(await p.evalJs(UP), [false, '', false, 'false']); assert.deepEqual(await p.evalJs(PLACES), was, 'as before at ' + width)
  }
}))

test('one at a time: a bot takes the place of the settings and the settings that of a bot, with no second slide', skip, () => withPanel('bc-column-one-', none, async p => {
  for (const width of [1200, 2128]) {
    await p.boot(team(Date.now()), { width, motion: true })
    await p.evalJs(`{ window.__slides = 0; const was = slideDetail; slideDetail = (...a) => { __slides++; return was(...a) } } 0`)
    await settings(p); await sleep(300); await p.press(BOT, 0, .5, .5); await sleep(350)
    assert.deepEqual(await p.evalJs(UP), [false, 'id-harbor-gift', true, 'false']); assert.equal(await p.evalJs('__slides'), 1)
    assert.equal(await p.evalJs(`document.querySelector('.d-body').offsetWidth > 0`), true)
    await settings(p); await sleep(300); assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true']); assert.equal(await p.evalJs('__slides'), 1)
    assert.equal(await p.evalJs(`[...document.querySelectorAll('.d-head, .d-body')].some(e => e.offsetWidth > 0)`), false, 'nothing of the bot is left')
    // Closing settings over a bot restores that bot in the same column.
    await p.press('#settings', 0, .5, .5); await sleep(300)
    assert.deepEqual(await p.evalJs(UP), [false, 'id-harbor-gift', true, 'false']); assert.equal(await p.evalJs('__slides'), 1)
    assert.equal(await p.evalJs(`document.querySelector('.d-body').offsetWidth > 0`), true)
    // Only settings opened from the map can slide shut to the empty column.
    await p.press('#detail .d-head .x', 0, .5, .5); await sleep(500)
    assert.deepEqual(await p.evalJs(UP), [false, '', false, 'false'])
    await settings(p); await sleep(300); assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true'])
    // Pressed again while it still closes: it stays.
    await p.press('#settings', 0, .5, .5); await sleep(40); await p.press('#settings', 0, .5, .5); await sleep(500); assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true'])
    await p.press('#settings', 0, .5, .5); await sleep(500); assert.deepEqual(await p.evalJs(UP), [false, '', false, 'false'])
  }
}))

test('a press on the map leaves the settings open; the gear, × and Escape close them, and the focus goes back to the gear', skip, () => withPanel('bc-column-close-', none, async p => {
  await p.boot(team(Date.now()), { width: 1200 })
  await settings(p); const [x, y] = await p.blank(); await p.click(x, y); await sleep(100); assert.equal((await p.evalJs(UP))[0], true)
  const focus = 'document.activeElement.id'
  for (const close of [() => p.press('#settings', 0, .5, .5), () => p.press('#s-close', 0, .5, .5), () => p.key('Escape')]) {
    if (!(await p.evalJs(UP))[0]) await settings(p)
    await close(); await sleep(80); assert.deepEqual([(await p.evalJs(UP))[0], await p.evalJs(focus)], [false, 'settings'])
  }
  // News of the worker while they are open takes them away as little.
  await settings(p); await p.evalJs(`__live({ busy: ['id-harbor-boat'] }); render(); 0`); await sleep(60); assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true'])
}))

test('in a narrow window the settings take the whole panel, and Back brings the page back where it was', skip, () => withPanel('bc-column-narrow-', none, async p => {
  await p.boot(team(Date.now()), { width: 340, height: 800 })
  await settings(p)
  const whole = await p.evalJs(`(r => [r.left, r.right, r.top, r.bottom, document.documentElement.scrollWidth])(document.querySelector('#detail').getBoundingClientRect())`)
  assert.deepEqual(whole, [0, 340, 0, 800, 340])
  await p.press('#back', 0, .5, .5); await sleep(80); assert.deepEqual([(await p.evalJs(UP))[0], await p.evalJs('document.activeElement.id')], [false, 'settings'])
  // The window gets wide while they are open: they stand beside the map.
  await settings(p); await p.size(1200, 900); await sleep(300); assert.deepEqual(await p.evalJs(UP), [true, '', true, 'true']); assert.ok(await p.evalJs(`document.querySelector('#map').clientWidth > 368 && !ui.full`))
}))
