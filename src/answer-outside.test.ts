import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'

const clean = (errors: string[]) => assert.deepEqual(errors, [])
const hit = (x: number, y: number) => `(b=>b&&[+b.closest('.dq').dataset.task.slice(3),b.dataset.label])(document.elementFromPoint(${x},${y})?.closest('.opt'))`

test('Work scrolls from the header onto a visible choice by keyboard, wheel or trackpad', { skip: !hasChrome }, () => withPanel('header-scroll-', clean, async p => {
  const s = crowd()
  assert.equal(s.bots.length, 33)
  s.items = bots.map((b, i) => make(b, 8 + i, 8))
  for (const method of ['Space', 'PageDown', 'wheel', 'trackpad']) {
    await p.boot(s, { width: 1200, height: 620 })
    await p.press('#tab-now')
    await p.evalJs('document.activeElement.blur();0')
    await sleep(260)
    const move = async (x: number, y: number) => {
      if (method === 'Space') await p.key(' ')
      else if (method === 'PageDown') {
        for (const type of ['rawKeyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: method, code: method, windowsVirtualKeyCode: 34 })
      } else {
        const [count, distance] = method === 'wheel' ? [3, 100] : [80, 3]
        for (let i = 0; i < count; i++) { await p.wheel(x, y, 0, distance); await sleep(8) }
      }
      await sleep(550)
    }
    // Find a place above Work that a real choice reaches at this font size.
    const top = await p.evalJs('document.querySelector("#now").getBoundingClientRect().top')
    if (method === 'Space' || method === 'PageDown') await move(0, 0)
    else await p.evalJs('scrollTo(0,' + (method === 'wheel' ? 300 : 240) + ');0')
    const pos = await p.evalJs(`[...document.querySelectorAll('#now .opt')].map(b=>{
      const r=b.getBoundingClientRect()
      return [r.left+r.width*.3,r.top+r.height/2]
    }).find(([,y])=>y>5&&y<${top}-4)`)
    assert.ok(pos, method + ' must actually pass a header')
    const [x, y] = pos
    const expected = await p.evalJs(hit(x, y))
    await p.evalJs('scrollTo(0,0);0')
    await sleep(220)
    await p.mouse('mouseMoved', x - 9, y)
    await p.mouse('mouseMoved', x, y)
    assert.ok(await p.evalJs(`!document.elementFromPoint(${x},${y}).closest('#now')`))
    await move(x, y)
    assert.ok(await p.evalJs('scrollY > 0'))
    assert.ok(expected)
    assert.deepEqual(await p.evalJs(hit(x, y)), expected)
    await click(p, x, y)
    assert.deepEqual(await p.evalJs(sent), [[bots[expected[0] - 8], ...expected]], method)
    console.log(method, JSON.stringify({ x, y, expected }))
  }
}))

test('a wheel outside Work moves the held answer rectangles while a choice or Undo stays focused', { skip: !hasChrome }, () => withPanel('other-scroll-', clean, async p => {
  for (const focus of ['pick', 'undo']) {
    const s = crowd()
    s.items = bots.slice(0, 3).map((b, i) => make(b, i + 8))
    await p.boot(s, { width: 1200, height: 620 })
    await p.press('#tab-now')
    const origin = '#now .dq[data-task="t:u9"] .opt[data-i="1"]'
    await p.evalJs(`document.querySelector('${origin}').scrollIntoView({block:'center'});0`)
    await sleep(200)
    if (focus === 'undo') await p.press(origin)
    else await p.evalJs(`document.querySelector('${origin}').focus();0`)
    await sleep(180)
    await p.mouse('mouseMoved', 2, 300)
    assert.ok(await p.evalJs("!document.elementFromPoint(2,300).closest('#now')"))
    await p.evalJs(live({ items: [...s.items, make(bots[3], 4)] }))
    await sleep(180)
    const y0 = await p.evalJs('scrollY')
    for (let i = 0; i < 2; i++) { await p.wheel(2, 300, 0, y0 > 150 ? -60 : 60); await sleep(40) }
    await sleep(250)
    assert.equal(await p.evalJs('document.activeElement.dataset.act'), focus)
    const dy = await p.evalJs('scrollY') - y0
    assert.ok(Math.abs(dy) > 60)
    const pt = await p.evalJs(`[...document.querySelectorAll('#now .dq:not([data-task="t:u9"]) .opt:not(:disabled)')].map(b=>{
      const r=b.getBoundingClientRect()
      return [r.left+r.width*.4,r.top+r.height/2]
    }).find(([x,y])=>y>60&&y<innerHeight-60&&document.elementFromPoint(x,y)?.closest('.opt'))`)
    assert.ok(pt)
    const [x, y] = pt
    await p.mouse('mouseMoved', (2 + x) / 2, (300 + y) / 2)
    await p.mouse('mouseMoved', x, y)
    const [n, label] = await p.evalJs(hit(x, y))
    const prior = focus === 'undo' ? [[bots[1], 9, 'Choice 2']] : []
    await click(p, x, y)
    assert.deepEqual(await p.evalJs(sent), [...prior, [n === 4 ? bots[3] : bots[n - 8], n, label]])
    console.log(focus, JSON.stringify({ dy, n, label }))
  }
}))
