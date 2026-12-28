// A press (mouse, touch or Space) in the Work list, the details and the map's work chips counts although live data
// comes before the release; however the press ends, the area is drawn again. A chip keeps the keyboard focus. A press on
// a decision's option never answers another question, an answered one or one that waits no more.
// (The hover card's own press test is in hover-card.test.ts.)
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const M = 60000, H = 3600000, DEV = 'id-harbor-boat'
const opt = { skip: !hasChrome, timeout: 90000 }

// n running items of one bot, each with one worker; order turned round on request
function work(now: number, n = 3, back = false) {
  const snap: any = { ...team(now), answer: 'send', busy: [DEV] }
  const ns = Array.from({ length: n }, (_, i) => 700 + i)
  for (const k of back ? ns.reverse() : ns) {
    snap.items.push(item(DEV, k, 'in_progress', 'Item ' + k, { updatedAt: now, links: [{ id: 'w' + k, startedAt: now - 5 * M, settledAt: null, state: 'working' }] }))
    snap.workers.push([DEV, k, 'Worker ' + k, 'In progress', now - 5 * M, '', null, '', 'w' + k])
  }
  return snap
}
const live = (p: any, s: any, more: any = {}) => p.evalJs(`__live(${JSON.stringify({ items: s.items, workers: s.workers, busy: s.busy, ...more })});0`)
const sent = (p: any, re: string) => p.evalJs(`__reqs.filter(r => /${re}/.test(r[0])).map(r => r[0] + ':' + JSON.stringify(r[1])).join('|')`)
const clear = (p: any) => p.evalJs('__reqs.length = 0;0')
const down = async (p: any, sel: string, fx = .5, fy = .5) => { const [x, y] = await p.hover(sel, fx, fy); await sleep(40); await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); return [x, y] }
const up = (p: any, x: number, y: number) => p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
const space = (p: any, type: string) => p.send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ' } : {}) })

// Each place: how to get there, what to press, what the press has done, how many items it shows
const PLACES: Record<string, { go: string, sel: string, did: string, n: string }> = {
  work: { go: `tabTo('now')`, sel: '#now li[data-number="701"] > .main', did: `!!document.querySelector('#now li[data-number="701"].open')`, n: `document.querySelectorAll('#now li.task').length` },
  detail: { go: `tabTo('map');openDetail('${DEV}')`, sel: `#detail li[data-key="i:${DEV}#701"] > .drow`, did: `document.querySelector('#detail li[data-key="i:${DEV}#701"] > .drow')?.getAttribute('aria-expanded') === 'true'`, n: `+document.querySelector('#detail .s-now .cnt')?.textContent` },
  chip: { go: `tabTo('map')`, sel: '#work-strip .ws-chip[data-number="701"]', did: `__reqs.some(r => r[0] === 'openItem' && r[1].number === 701) && !__reqs.some(r => r[0] === 'openItem' && r[1].number !== 701)`, n: `document.querySelectorAll('#work-strip .ws-chip').length` }
}
for (const [place, o] of Object.entries(PLACES)) test('press: ' + place + ': a press during which live data comes counts, by mouse and Space; however it ends, the last data is drawn', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-press-' + place + '-')
  const begin = async (width: number) => { await p.boot(work(now), { width }); await p.evalJs(o.go + ';0'); await p.waitFor(`document.querySelector(${JSON.stringify(o.sel)})`); await sleep(500); await clear(p) }
  const count = () => p.evalJs(o.n)
  try {
    for (const width of [place === 'chip' ? 640 : 340, 1200]) for (const [name, next] of [['same data', work(now)], ['one more item, another order', work(now, 4, true)]] as [string, any][]) for (const by of ['mouse', 'Space']) {
      const at = [width, name, by].join(', ')
      await begin(width)
      if (by === 'mouse') { const [x, y] = await down(p, o.sel); await live(p, next); await sleep(40); await up(p, x, y) }
      else { await p.evalJs(`document.querySelector(${JSON.stringify(o.sel)}).focus();0`); await space(p, 'keyDown'); await live(p, next); await sleep(40); await space(p, 'keyUp') }
      await sleep(400)
      assert.equal(await p.evalJs(o.did), true, at + ': the press was lost')
      assert.equal(await count(), next.items.length, at + ': the last data')
    }
    // Let go elsewhere, cancelled, the window or tab left, a release that never came: nothing is pressed, drawn again
    await begin(1200)
    for (const [name, end] of [
      ['let go elsewhere', async () => { await p.mouse('mouseMoved', 3, 3, { button: 'left', buttons: 1 }); await up(p, 3, 3) }],
      ['pointercancel', () => p.evalJs(`document.querySelector(${JSON.stringify(o.sel)}).dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));0`)],
      ['blur', () => p.evalJs(`dispatchEvent(new Event('blur'));0`)],
      ['visibilitychange', () => p.evalJs(`document.dispatchEvent(new Event('visibilitychange'));0`)],
      ['no release, then a move', () => p.mouse('mouseMoved', 4, 4)]
    ] as [string, () => Promise<any>][]) {
      await live(p, work(now)); await sleep(80); assert.equal(await count(), 3, name)
      await down(p, o.sel); await live(p, work(now, 5)); await live(p, work(now, 4)); await sleep(120)
      assert.equal(await count(), 3, name + ': drawn under a press')
      await end(); await sleep(200)
      assert.equal(await count(), 4, name + ': still held back'); assert.equal(await p.evalJs(o.did), false, name + ': pressed')
      await live(p, work(now, 5)); await sleep(80); assert.equal(await count(), 5, name + ': follows again')
      await up(p, 3, 3); await p.mouse('mouseMoved', 3, 3); await clear(p)
    }
    // The other button does not hold
    const [x, y] = await p.hover(o.sel, .5, .5); await p.mouse('mousePressed', x, y, { button: 'right', buttons: 2, clickCount: 1 })
    await live(p, work(now, 4)); await sleep(80); assert.equal(await count(), 4, 'the right button holds'); await p.mouse('mouseReleased', x, y, { button: 'right', clickCount: 1 })
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('press: the keyboard focus stays on the same work chip when the strip is drawn again; its item gone: on the strip, Enter opens nothing', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-press-focus-')
  const on = () => p.evalJs(`document.activeElement?.dataset?.number || document.activeElement?.id || 'lost'`), CHIP = PLACES.chip.sel
  try {
    for (const width of [640, 1200]) { // chips belong to the map
      await p.boot(work(now), { width }); await p.evalJs(`document.querySelector('${CHIP}').focus();0`); await sleep(100)
      const card = await p.evalJs(`hoverWorkKey`)
      for (const [name, s] of [['one more', work(now, 4)], ['another order', work(now, 4, true)], ['fewer', work(now, 2)]] as [string, any][]) {
        await live(p, s); await sleep(120); assert.equal(await on(), '701', width + ': ' + name); assert.equal(await p.evalJs('hoverWorkKey'), card, width + ': its line on the map')
      }
      await live(p, work(now, 1)); await sleep(120); assert.equal(await on(), 'work-strip', width + ': its item is gone')
      await clear(p); await p.key('Enter'); await sleep(100); assert.equal(await sent(p, '^open'), '')
      await p.key('Tab'); await sleep(60); assert.equal(await on(), '700', width + ': Tab goes on from there')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

function asks(now: number, prompt = 'Merge the branch?', options = ['Yes', 'No'], status = 'needs_you') {
  const snap: any = { ...team(now), answer: 'send' }
  snap.items = [item(DEV, 900, status, 'Decision', { updatedAt: now, options: [{ prompt, options, recommended: 0 }] }, status === 'needs_you' ? prompt : '')]
  return snap
}
for (const place of ['work', 'detail']) test('press: ' + place + ': an option answers only the question it was pressed on, once; a new question, a closed one or an answer from another window sends nothing', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-press-answer-' + place + '-'), area = place === 'work' ? '#now' : '#detail'
  const YES = area + ' .opt[data-i="0"]', toast = () => p.evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`)
  const theirs = (id: string, phase: string) => ({ answers: { rev: 5, list: [{ id, bot: DEV, number: 900, q: 'Merge the branch?', label: 'No', phase, at: Date.now() }] } })
  try {
    for (const [name, s, more, want, says] of [
      ['same data', asks(now), {}, 'Yes', ''],
      ['the options in another order', asks(now, undefined, ['No', 'Yes']), {}, 'Yes', ''],
      ['another question', asks(now, 'Delete the branch?'), {}, '', 'just changed'],
      ['the option is gone', asks(now, undefined, ['Later', 'No']), {}, '', 'just changed'],
      ['waits no more', asks(now, undefined, undefined, 'in_progress'), {}, '', 'just changed'],
      ['answered in another window', asks(now), theirs('other1', 'undo'), '', 'Already answered'],
      ['answered and sent in another window', asks(now), theirs('other1', 'sent'), '', 'Already answered']
    ] as [string, any, any, string, string][]) for (const by of ['mouse', 'Space']) {
      const at = name + ', ' + by
      await p.boot(asks(now), { width: 1200 }); await p.evalJs(place === 'work' ? `tabTo('now');0` : `openDetail('${DEV}');document.querySelector('#detail li[data-key="d:${DEV}#900"] > .drow').click();0`); await p.waitFor(`document.querySelector('${YES}:not(:disabled)')`); await sleep(400); await clear(p)
      let x = 0, y = 0
      if (by === 'mouse') [x, y] = await down(p, YES); else { await p.evalJs(`document.querySelector('${YES}').focus();0`); await space(p, 'keyDown') }
      await live(p, s); if (more.answers) await p.evalJs(`__live(${JSON.stringify(more)});0`); await sleep(40)
      if (by === 'mouse') await up(p, x, y); else await space(p, 'keyUp')
      await sleep(300)
      const got = await p.evalJs(`__reqs.filter(r => r[0] === 'answer').map(r => r[1].label + '/' + r[1].q)`)
      assert.deepEqual(got, want ? [want + '/Merge the branch?'] : [], at)
      if (says) assert.ok((await toast()).includes(says), at + ': says ' + await toast())
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('press: option labels containing CR still match and send verbatim; changed question or option still sends nothing', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-press-cr-')
  const crAsks = (prompt = 'Ship build?', options = ['Yes\r\nnow', 'No\rlater']) => asks(now, prompt, options)
  try {
    for (const place of ['work', 'detail']) {
      const area = place === 'work' ? '#now' : '#detail'
      const open = async (s: any) => {
        await p.boot(s, { width: 1200 })
        await p.evalJs(place === 'work' ? `tabTo('now');0` : `openDetail('${DEV}');document.querySelector('#detail li[data-key="d:${DEV}#900"] > .drow').click();0`)
        await p.waitFor(`document.querySelector('${area} .opt[data-i="0"]:not(:disabled)')`)
        await sleep(350); await clear(p)
      }
      // CRLF option sends exact CRLF string
      await open(crAsks())
      await p.press(`${area} .opt[data-i="0"]`)
      await sleep(250)
      assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'answer').map(r => r[1].label)`), ['Yes\r\nnow'], place + ': CRLF verbatim')

      // CR option sends exact CR string
      await open(crAsks())
      await p.press(`${area} .opt[data-i="1"]`)
      await sleep(250)
      assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'answer').map(r => r[1].label)`), ['No\rlater'], place + ': CR verbatim')

      // Changed question during press still blocked
      await open(crAsks())
      const [x, y] = await down(p, `${area} .opt[data-i="0"]`)
      await live(p, crAsks('Delete build?')); await sleep(40); await up(p, x, y); await sleep(250)
      assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'answer')`), [], place + ': changed question blocked')

      // Changed option during press still blocked
      await open(crAsks())
      const [x2, y2] = await down(p, `${area} .opt[data-i="0"]`)
      await live(p, crAsks('Ship build?', ['Yes\r\nnever', 'No\rlater'])); await sleep(40); await up(p, x2, y2); await sleep(250)
      assert.deepEqual(await p.evalJs(`__reqs.filter(r => r[0] === 'answer')`), [], place + ': changed option blocked')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('press: holding Enter on an answer button (event.repeat) does not immediately trigger Undo; a fresh Enter still undoes', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-press-repeat-')
  try {
    for (const place of ['work', 'detail']) {
      const area = place === 'work' ? '#now' : '#detail'
      await p.boot(asks(now), { width: 1200 })
      await p.evalJs(place === 'work' ? `tabTo('now');0` : `openDetail('${DEV}');document.querySelector('#detail li[data-key="d:${DEV}#900"] > .drow').click();0`)
      await p.waitFor(`document.querySelector('${area} .opt[data-i="0"]:not(:disabled)')`)
      await sleep(300); await clear(p)
      await p.evalJs(`document.querySelector('${area} .opt[data-i="0"]').focus();0`)
      // Initial Enter keyDown activates pick and focuses [data-act="undo"]
      await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: false })
      await sleep(80)
      // Held Enter emits autoRepeat keyDown events on the newly focused Undo button
      for (let i = 0; i < 3; i++) {
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: true })
        await sleep(50)
      }
      await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
      await sleep(200)
      assert.equal(await p.evalJs(`__reqs.filter(r => r[0] === 'answer').length`), 1, place + ': answer sent once')
      assert.equal(await p.evalJs(`__reqs.filter(r => r[0] === 'answerUndo').length`), 0, place + ': repeat must not undo')
      assert.ok(await p.evalJs(`!!document.querySelector('${area} [data-act="undo"]')`), place + ': undo button still shown')
      // Fresh non-repeat Enter on Undo DOES undo
      await p.evalJs(`document.querySelector('${area} [data-act="undo"]').focus();0`)
      await p.key('Enter')
      await sleep(200)
      assert.equal(await p.evalJs(`__reqs.filter(r => r[0] === 'answerUndo').length`), 1, place + ': fresh Enter undoes')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})
