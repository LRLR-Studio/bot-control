import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'

const clean = (errors: string[]) => assert.deepEqual(errors, [])
const hit = (x: number, y: number) => `(b => b && [b.closest('.dq').dataset.owner.split('#')[0], b.closest('.dq').dataset.task, b.dataset.label])(document.elementFromPoint(${x},${y})?.closest('.opt'))`

for (const key of ['Space', 'PageDown']) test(key + ' scrolls Work to another decision under a resting pointer', { skip: !hasChrome }, () => withPanel('keys-', clean, async p => {
  const s = crowd()
  assert.equal(s.bots.length, 33)
  s.items = bots.map((b, i) => make(b, i + 8, 8))
  const page = async () => {
    if (key === 'Space') await p.key(' ')
    else for (const type of ['rawKeyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: 34 })
    await sleep(650)
  }
  const boot = async () => {
    await p.boot(s, { width: 1200, height: 600 })
    await p.press('#tab-now')
    await p.evalJs('document.activeElement.blur();0')
    await sleep(250)
  }
  // Find an answer that actually lands on screen with this font and page size.
  await boot()
  await page()
  const spots = await p.evalJs(`[...document.querySelectorAll('#now .opt')].map(o=>{
    const r=o.getBoundingClientRect()
    return [r.left+r.width*.3,r.top+r.height/2]
  }).filter(([,y])=>y>120&&y<560)`)
  assert.ok(spots.length)
  for (const dx of [0, 40]) {
    await boot()
    const [x, y] = spots[0]
    await p.mouse('mouseMoved', x - 9, y)
    await p.mouse('mouseMoved', x, y)
    const before = await p.evalJs(hit(x, y))
    await page()
    assert.ok(await p.evalJs('scrollY > 0'))
    const after = await p.evalJs(hit(x, y))
    assert.ok(after)
    assert.notDeepEqual(before, after)
    if (dx) await p.mouse('mouseMoved', x + dx, y)
    assert.deepEqual(await p.evalJs(hit(x + dx, y)), after)
    await click(p, x + dx, y)
    const n = Number(after[1].slice(3))
    assert.deepEqual(await p.evalJs(sent), [[bots[n - 8], n, after[2]]])
    console.log(key, JSON.stringify({ dx, before, after }))
  }
}))

const forms = ['work', 'detail']
if (existsSync(new URL('./panel-detail.js', import.meta.url))) forms.push('tasks')
if (existsSync(new URL('./panel-list.js', import.meta.url))) forms.push('compact', 'first', 'detailed')
for (const look of forms) test(look + ' distinguishes a scrolled choice from a replacement between two small wheel ticks', { skip: !hasChrome }, () => withPanel('travel-', clean, async p => {
  const work = look === 'work', detail = look === 'detail' || look === 'tasks', list = !work && !detail, first = look === 'first'
  const area = work ? '#now' : detail ? '#detail' : first ? '#bot-now' : '.bl-project'
  const owner = bots[0], s = crowd()
  s.items = [make(owner, 8, 16)]
  const option = (i: number) => JSON.stringify(area + ' .dq[data-task="t:u8"] .opt[data-i="' + i + '"]')
  const center = async (i: number) => {
    await p.evalJs(`document.querySelector(${option(i)}).scrollIntoView({block:"center"});0`)
    await sleep(180)
  }
  for (const shift of [false, true]) {
    await p.boot(s, { width: list ? 700 : 1200, height: first ? 950 : 620, stored: { 'prefs:v1': {
      botView: list ? 'list' : 'map', listLook: look, botDetails: look === 'tasks' ? 'tasks' : 'chats' } } })
    if (work) await p.press('#tab-now')
    else if (detail) {
      await p.evalJs("openDetail('" + owner + "');0")
      await sleep(350)
      await p.press('#detail .mine [data-act=dexpand]')
    } else if (!first) await p.press('.bl-project [data-row=' + owner + '] [data-answer-toggle]')
    await sleep(160)
    await center(3)
    const [x, y] = await p.hover(JSON.parse(option(3)), .3, .5)
    const from = await p.evalJs(hit(x, y))
    assert.equal(from?.[2], 'Choice 4')
    await center(5)
    const aimed = await p.evalJs(hit(x, y))
    assert.equal(aimed?.[2], 'Choice 6')
    if (!shift) {
      await click(p, x, y)
      assert.deepEqual(await p.evalJs(sent), [[owner, 8, 'Choice 6']])
      continue
    }
    await p.wheel(x, y, 0, 3)
    await sleep(12)
    assert.deepEqual(await p.evalJs(hit(x, y)), aimed)
    await p.evalJs(live({ items: [make(owner, 6), ...s.items] }))
    // Make the overlap mandatory even where pinning absorbed the insertion.
    // Move the preceding button onto the old target in the rendered layout.
    await p.evalJs(`(()=>{const b=document.querySelector(${option(4)}), r=b.getBoundingClientRect()
      b.parentElement.style.transform='translateY('+(${y}-r.top-r.height/2)+'px)'})()`)
    const displaced = await p.evalJs(hit(x, y))
    assert.equal(displaced?.[2], 'Choice 5')
    await p.wheel(x, y, 0, 3)
    await sleep(60)
    assert.deepEqual(await p.evalJs(hit(x, y)), displaced)
    for (const delay of [0, 80]) {
      await sleep(delay)
      await p.mouse('mousePressed', x, y, {button:'left', buttons:1, clickCount:1})
      await p.mouse('mouseReleased', x, y, {button:'left', clickCount:1})
    }
    await sleep(100)
    assert.deepEqual(await p.evalJs(sent), [])
    assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'), /choose again/i)
    console.log(look, JSON.stringify({ from, aimed, displaced }))
  }
}))
