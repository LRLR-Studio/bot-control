import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'
import { crowd, make, bots, sent, click } from './choice-fixture.ts'

const modes = existsSync(new URL('./panel-detail.js', import.meta.url)) ? ['chats', 'tasks'] : ['tasks']
for (const mode of modes) test(mode + ' captures a choice after both detail and page scroll in the same frame', { skip: !hasChrome }, () =>
  withPanel('nested-scroll-', errors => assert.deepEqual(errors, []), async p => {
    const s = crowd(), bot = bots[0]
    s.items = [8, 9, 10, 11].map(n => make(bot, n, 8))
    const pane = 'document.querySelector("#detail .d-body")'
    const position = () => p.evalJs(`[scrollY,${pane}.scrollTop,${pane}.getBoundingClientRect().top]`)
    for (const dx of [0, 1, 12, null]) {
      await p.boot(s, { width: 1200, height: 600, stored: { 'prefs:v1': { botDetails: mode } } })
      await p.evalJs(`openDetail('${bot}');0`)
      await sleep(400)
      await p.press('#detail .mine [data-act=dexpand]')
      for (let i = 0; i < 5; i++) {
        await p.evalJs("[...document.querySelectorAll('#detail [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq'))?.click();0")
        await sleep(60)
      }
      const sel = '#detail .dq[data-task="t:u9"] .opt[data-i="2"]'
      const center = () => p.evalJs(`document.querySelector('${sel}').scrollIntoView({block:'center'});0`)
      // Measure the actual destination for this panel and font, then return
      // both scrollers to the start with the pointer outside the decisions.
      await p.mouse('mouseMoved', 3, 3)
      await center()
      await sleep(200)
      const [x, y] = await p.at(sel, .3, .5)
      await p.evalJs(`${pane}.scrollTop=0;scrollTo(0,0);0`)
      await sleep(200)
      await p.mouse('mouseMoved', x - 9, y)
      await p.mouse('mouseMoved', x, y)
      const hit = (delta: number) => p.evalJs(`document.elementFromPoint(${x + delta},${y})?.closest('.opt')===document.querySelector('${sel}')`)
      const start = await position()
      assert.equal(await hit(0), false)
      assert.equal(await p.evalJs(`document.elementFromPoint(${x},${y}).closest('button')?.dataset.act`), mode === 'tasks' ? 'fold' : 'dexpand')
      await center()
      await sleep(350)
      const end = await position()
      assert.ok(end[0] > start[0] && end[1] > start[1] && end[2] < start[2], JSON.stringify({ start, end }))
      assert.ok(await hit(0))
      if (dx === null) {
        // A valid scroll to Choice 3 must not authorize Choice 2 when
        // the layout subsequently changes without any new pointer input.
        await p.evalJs(live({ items: [make(bot, 6), ...s.items] }))
        const other = sel.replace('data-i="2"', 'data-i="1"')
        await p.evalJs(`(b=>{const r=b.getBoundingClientRect()
          b.parentElement.style.transform='translateY('+(${y}-r.top-r.height/2)+'px)'
        })(document.querySelector('${other}'))`)
        assert.ok(await p.evalJs(`document.elementFromPoint(${x},${y}).closest('.opt')===document.querySelector('${other}')`))
        await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
        await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
        await sleep(80)
        await click(p, x, y)
        assert.deepEqual(await p.evalJs(sent), [])
        assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'), /choose again/i)
        continue
      }
      if (dx) await p.mouse('mouseMoved', x + dx, y)
      assert.ok(await hit(dx))
      await click(p, x + dx, y)
      assert.deepEqual(await p.evalJs(sent), [[bot, 9, 'Choice 3']])
      console.log(mode, JSON.stringify({ start, end, dx }))
    }
  }))
