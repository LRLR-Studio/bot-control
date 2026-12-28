import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel } from './panel-helper.ts'
import { crowd, make, bots, click, sent } from './choice-fixture.ts'

test('Space from a bot title can toggle the decision it reaches, never a replacement', { skip: !hasChrome }, () =>
  withPanel('decision-title-', errors => assert.deepEqual(errors, []), async p => {
    const s = crowd(), bot = bots[0]
    s.items = [8,9,10,11,12].map(n => make(bot,n))
    const row = '#detail .mine [data-key="d:' + bot + '#8"] [data-act=dexpand]'
    const open = async () => {
      await p.boot(s, { width: 1200, height: 600, stored: { 'prefs:v1': { botDetails: 'tasks' } } })
      await p.evalJs(`openDetail('${bot}');0`)
      await sleep(350)
      for (let i = 0; i < 6; i++) {
        await p.evalJs("[...document.querySelectorAll('#detail [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq'))?.click();0")
        await sleep(50)
      }
      await sleep(200)
    }
    for (const replace of [false, true]) {
      await open()
      const [x] = await p.at('#detail .dq[data-task="t:u8"] .opt[data-i="0"]', .3, .5)
      const y = 216
      const at = `document.elementFromPoint(${x},${y})?.closest('button')`
      const target = `document.querySelector('${row}')`
      await p.mouse('mouseMoved', x - 9, y)
      await p.mouse('mouseMoved', x, y)
      assert.ok(await p.evalJs(`${at}?.matches('.d-open')`))
      await p.evalJs('document.activeElement.blur();0')
      const start = await p.evalJs('scrollY')
      await p.key(' ')
      await sleep(550)
      assert.ok(await p.evalJs('scrollY') > start)
      assert.ok(await p.evalJs(`${at}===${target}`))
      assert.equal(await p.evalJs(`${target}.getAttribute('aria-expanded')`), 'true')
      if (replace) {
        await p.evalJs(`(b=>b.replaceWith(b.cloneNode(true)))(${target});0`)
        assert.ok(await p.evalJs(`${at}===${target}`))
      }
      await click(p, x, y)
      await sleep(300)
      assert.equal(await p.evalJs(`${target}.getAttribute('aria-expanded')`), String(replace))
      if (replace) assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'), /choose again/i)
      assert.deepEqual(await p.evalJs(sent), [])
      assert.equal(await p.evalJs("__reqs.filter(([k])=>/^open(Chat|Worker|Item)$/.test(k)).length"), 0)
    }
  }))
