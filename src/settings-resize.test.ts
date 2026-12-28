// The settings column becomes the entire panel on a narrow screen.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { crowd } from './choice-fixture.ts'
import { withPanel } from './panel-helper.ts'

test('settings resize from 1200 to 340 keeps the focused row, scrolling and Back usable without observer errors',
  { skip: !hasChrome && 'no Chrome' }, () => withPanel('bc-settings-resize-', e => assert.deepEqual(e, []), async p => {
    const snap = crowd()
    assert.equal(snap.bots.length, 33)
    await p.boot(snap, { width: 1200, height: 1000 })
    await p.press('#settings')
    const row = '[data-pref="theme"][data-v="orca"]'
    await p.waitFor(`document.querySelector('${row}')?.offsetWidth && document.body.classList.contains('wide')`)
    const top = await p.evalJs(`(() => {
      const b = document.querySelector('${row}')
      b.scrollIntoView({block:'center'})
      b.focus({preventScroll:true})
      return document.querySelector('#s-body').scrollTop
    })()`)
    assert.ok(top > 0)
    await p.size(340, 1000)
    await p.waitFor("innerWidth === 340 && document.body.classList.contains('full')")
    const frames = await p.evalJs(`new Promise(resolve => {
      const out = [], pane = document.querySelector('#detail'), body = document.querySelector('#s-body')
      function read() {
        const r = document.activeElement.getBoundingClientRect(), box = body.getBoundingClientRect()
        out.push([pane.offsetWidth, pane.offsetHeight, body.scrollTop, body.scrollWidth <= body.clientWidth,
          document.activeElement.matches('${row}'), r.top >= box.top && r.bottom <= box.bottom,
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === document.activeElement])
        if (out.length === 6) resolve(out)
        else requestAnimationFrame(read)
      }
      requestAnimationFrame(read)
    })`)
    assert.deepEqual(frames, Array(6).fill([340, 1000, top, true, true, true, true]))
    await p.key('ArrowRight')
    assert.equal(await p.evalJs("document.activeElement.matches('[data-pref=theme][data-v=light]')"), true)
    await p.wheel(166, 500, 0, 185)
    await p.waitFor(`document.querySelector('#s-body').scrollTop > ${top}`)
    await p.press('#back')
    await p.waitFor("document.querySelector('#settings-menu').hidden && document.activeElement.id === 'settings'")
    await sleep(100)
  }))
