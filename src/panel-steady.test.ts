// 640 is the narrowest view that has map cards and their hover controls.
// What the reader is at stays put: Work sections fold and open, a hover card does not close under a resting pointer, a line
// whose bot leaves goes quietly, a hidden panel comes back without old news flashing, and the Work tab is current at once.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, item, live, team, withPanel } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'no Chrome' }, none = (e: string[]) => assert.deepEqual(e, [])
const DEV = 'id-harbor-boat', MGR = 'id-harbor-mgr', now = Date.now(), H = 3600000
const rows = (status: string, from: number, n: number, extra: any = {}, question = '') => Array.from({ length: n }, (_, i) => item(DEV, from + i, status, status + ' ' + i, { updatedAt: now - i * 60000, ...extra }, question))
const work = () => [...rows('needs_you', 100, 53, { options: [{ prompt: 'Which?', options: ['a', 'b'], recommended: 0 }] }, 'Which?'),
  ...rows('waiting', 200, 18), ...runningIds.flatMap(i => rows('in_progress', 300 + i, 1, { links: [{ id: 'w' + i, startedAt: now - H, settledAt: null, state: 'working' }] })),
  ...rows('waiting', 600, 8, { snoozedUntil: now + 5 * H }), ...rows('todo', 400, 14), ...rows('done', 500, 7, { closedAt: now - H })]
const runningIds = Array.from({ length: 12 }, (_, i) => i)
const running = () => runningIds.map(i => [DEV, 300 + i, 'Worker ' + i, 'In progress', now - H, '', null, '', 'w' + i])
const asks = () => Array.from({ length: 8 }, (_, i) => ({ id: 'q' + i, a: DEV, b: MGR, title: 'Question ' + i, time: now - (i + 1) * 60000, body: 'Which?' }))

// Every section of the Work tab: its head, whether it is open, the rows drawn and its Show more.
const SECS = `[...nowEl.querySelectorAll('.sec')].map(s => ({ k: s.dataset.sec, open: s.querySelector('.fold').getAttribute('aria-expanded') === 'true', shut: s.querySelector('.fold-body').classList.contains('shut'), rows: s.querySelector('.fold-inner ul').children.length, more: !!s.querySelector('.more') }))`

test('steady: every Work section folds and opens by mouse, Enter and Space, stays so through news, and Show more adds rows', opt, () => withPanel('steady-sec-', none, async p => {
  const s: any = team(now); s.items = work(); s.workers = running(); s.asks = asks()
  await p.boot(s, { width: 1200, height: 900 }); await goTab(p, 'harbor'); await p.evalJs(`tabTo('now'); 0`); await sleep(200)
  const all = await p.evalJs(SECS)
  assert.deepEqual(all.map((x: any) => x.k.split(':').pop()), ['needs', 'running', 'waiting', 'scheduled', 'idle', 'closed', 'loose'], JSON.stringify(all))
  const at = async (k: string) => (await p.evalJs(SECS)).find((x: any) => x.k === k)
  const head = (k: string) => `#now .fold[data-sec="${k}"]`
  const show = (sel: string) => p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }); 0`)
  let n = 0, more = 0
  for (const { k, open } of all) {
    for (const [i, how] of ['mouse', 'mouse', 'Enter', 'Enter', 'Space', 'Space'].entries()) {
      await show(head(k))
      if (how === 'mouse') await p.press(head(k))
      else {
        await p.evalJs(`document.querySelector(${JSON.stringify(head(k))}).focus(); 0`)
        if (how === 'Enter') await p.key('Enter')
        else for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ' } : {}) })
      }
      await sleep(120)
      const want = i % 2 ? open : !open, got = await at(k)
      assert.deepEqual([got.open, got.shut], [want, !want], k + ' by ' + how + ' ' + i)
      await p.evalJs(live({ items: [...work(), ...rows('waiting', 900 + n++, 1)] })); await sleep(60)
      assert.equal((await at(k)).open, want, k + ': news keeps it ' + (want ? 'open' : 'folded'))
    }
    if (!open) { await show(head(k)); await p.press(head(k)); await sleep(120) }
    const before = await at(k)
    if (before.more) {
      await show(`#now .more[data-sec="${k}"]`); await p.press(`#now .more[data-sec="${k}"]`); await sleep(120)
      assert.ok((await at(k)).rows > before.rows, k + ': more rows, ' + before.rows)
      more++
    }
  }
  assert.equal(more, all.length, 'Show more in every section ' + JSON.stringify(all))
}))

// One chat with nine running and twelve ended workers: its "+N done" fold, at the bottom of the card's scroll.
function many() {
  const s: any = team(now), at = now - 9 * H
  s.chats[DEV] = [['tok-A', 'Chat A', false, now - 60000]]; s.busyChats = { [DEV]: ['tok-A'] }
  for (let i = 0; i < 21; i++) {
    const run = i < 9, end = run ? null : now - i * 600000
    const it: any = item(DEV, 500 + i, 'in_progress', 'Item ' + i, { updatedAt: now, links: [{ id: 'k' + i, startedAt: at, settledAt: end, state: run ? 'working' : 'completed', report: '' }] })
    it[5] = 'tok-A'; s.items.push(it)
    s.workers.push([DEV, 500 + i, 'Item ' + i, run ? 'In progress' : 'Completed', at, 'Task ' + i, end, run ? '' : 'ended', 'k' + i])
  }
  return s
}
const FOLD = '#peek details.pk-done-fold > summary'
const PEEK = `(() => { const d = document.querySelector('#peek details.pk-done-fold'), r = peek.getBoundingClientRect(); return { hidden: peek.hidden, open: !!d?.open, onSummary: document.activeElement === d?.firstElementChild, at: [r.left, r.top].map(Math.round).join() } })()`

test('steady: a fold pressed twice at one spot closes and the hover card stays, the focus on the fold line; leaving it still closes it', opt, () => withPanel('steady-peek-', none, async p => {
  const click = async (x: number, y: number) => { for (const type of ['mousePressed', 'mouseReleased']) await p.mouse(type, x, y, { button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }) }
  const openTwice = async (width: number, height: number) => {
    await p.boot(many(), { width, height })
    await p.hover(`#map .node[data-bot="${DEV}"] .face`); await p.waitFor('!peek.hidden'); await sleep(200)
    const [x, y] = await p.evalJs(`(() => { const s = document.querySelector('${FOLD}'), sc = document.querySelector('#peek .pk-scroll'), over = s.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom; if (over > -2) sc.scrollTop += over + 4; const r = s.getBoundingClientRect(); return [r.left + r.width * .3, r.top + r.height / 2] })()`)
    await p.mouse('mouseMoved', x, y); await click(x, y); await sleep(800)
    const first = await p.evalJs(PEEK); assert.equal(first.open, true, width + ': opens')
    await click(x, y); await sleep(700)
    const second = await p.evalJs(PEEK)
    assert.deepEqual(second, { hidden: false, open: false, onSummary: true, at: first.at }, width + ': closed, card still there')
    return [x, y]
  }
  for (const [w, h] of [[640, 844], [1200, 1000], [2128, 1400]]) {
    await openTwice(w, h)
    await p.mouse('mouseMoved', 2, 2); await sleep(700); assert.equal(await p.evalJs('peek.hidden'), true, w + ': the pointer left')
  }
  await openTwice(640, 844); await p.key('Escape'); await sleep(600); assert.equal(await p.evalJs('peek.hidden'), true, 'Esc')
  await openTwice(1200, 1000); await p.mouse('mouseMoved', 2, 2)
  for (let i = 0; i < 60 && await p.evalJs(`document.getElementById('mapview').contains(document.activeElement)`); i++) await p.key('Tab')
  await sleep(700); assert.equal(await p.evalJs('peek.hidden'), true, 'Tab away')
}))

// Every pair used has talked before, so its line is there; Orca's say and the worker's post are played here.
const talking = () => {
  const s: any = team(now)
  s.panes = s.bots.map((b: string) => [b, 'pane-' + b, false, 'Home', 'tok-' + b]); s.busy = []; s.busyChats = {}
  return s
}
const SEND = `(() => { window.__messages = async () => { const m = window.__new; window.__new = null; if (m) live(m); return { changed: false, live: true } }
  const live = m => { const x = { flows: [m, ...__snap.flows] }; Object.assign(__snap, x); __live({ mode: 'files', label: 'Live', ...x }) }
  window.__send = (a, b) => { window.__new = { id: 'n1', a, b, kind: 2, time: Date.now() - 1000, title: 'News', waiting: false, inferred: false, answered: 0 }
    const pane = __snap.panes.find(p => p[0] === b); pane[2] = true; __on['agent.status.changed']({ paneKey: pane[1], state: 'working' }) }; return 0 })()`

test('steady: a bot that leaves while its line flies takes the line with it, without an error, and the map goes on', opt, () => withPanel('steady-gone-', none, async p => {
  for (const gone of [DEV, MGR]) {
    await p.boot(talking(), { width: 1600, height: 900, motion: true }); await goTab(p, 'harbor'); await p.evalJs(SEND)
    await p.evalJs(`__send('${MGR}', '${DEV}'); 0`); await p.waitFor('botControlMap.state.comets > 0'); await sleep(200)
    await p.evalJs(`(() => { const x = { bots: __snap.bots.filter(b => b !== '${gone}') }; Object.assign(__snap, x); __live(x); return 0 })()`)
    await sleep(100)
    assert.equal(await p.evalJs('botControlMap.state.comets'), 0, 'its line is gone')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
    const n = (await p.map()).frames; await p.evalJs(`document.querySelector('#map .gz [data-z="+"]').click(); 0`); await sleep(300)
    assert.ok((await p.map()).frames > n, 'the map still draws')
    await sleep(900)
    assert.equal(await p.evalJs(`!!map.querySelector('.node[data-bot="${gone === DEV ? MGR : DEV}"]')`), true)
  }
}))

test('steady: rows that changed while the panel was hidden do not flash when it shows; later news does', opt, () => withPanel('steady-back-', none, async p => {
  const tasks = (title: string) => Array.from({ length: 12 }, (_, i) => item(DEV, i + 1, 'in_progress', title + ' ' + i, { updatedAt: now - i * 60000 }))
  await p.boot({ ...team(now), items: tasks('Task') }, { width: 1200, motion: true }); await goTab(p, 'harbor')
  await p.evalJs(`tabTo('now'); 0`); await sleep(1600)
  await p.evalJs(`window.FLASH = 0; new MutationObserver(l => { for (const m of l) for (const e of [m.target, ...m.addedNodes]) if (/\\b(enter|changed)\\b/.test(e.className)) FLASH++ }).observe(nowEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); 0`)
  // Hidden and back a few times: whichever of the panel's two size watchers runs first on the way back.
  for (const title of ['Other', 'Third', 'Fourth']) {
    await p.evalJs(`document.documentElement.style.display = 'none'; 0`); await sleep(200)
    await p.evalJs(live({ items: tasks(title).map((it, i) => i % 2 ? it : item(DEV, i + 1, 'waiting', title + ' ' + i, { updatedAt: Date.now() })) }))
    await p.evalJs(`document.documentElement.style.display = ''; 0`); await sleep(500)
    assert.match(await p.evalJs('nowEl.textContent'), new RegExp(title + ' 1'), 'drawn')
    assert.equal(await p.evalJs('FLASH'), 0, title + ': no row flashes for old news')
  }
  await p.evalJs(live({ items: tasks('Newer') })); await sleep(100)
  assert.ok(await p.evalJs('FLASH') > 0, 'news while it shows flashes as before')
}))

test('steady: the Work tab opened while a line flies says at once who works', opt, () => withPanel('steady-tab-', none, async p => {
  await p.boot(talking(), { width: 1600, height: 900, motion: true }); await goTab(p, 'harbor'); await p.evalJs(SEND)
  await p.evalJs(`__send('${MGR}', '${DEV}'); 0`); await p.waitFor('botControlMap.state.comets > 0')
  assert.equal(await p.evalJs(`botControlState.activeBots.includes('${DEV}')`), false, 'still on its way')
  await p.press('#tab-now')
  assert.deepEqual(await p.evalJs(`[ui.tab, botControlState.activeBots.includes('${DEV}'), document.querySelector('#sum-map').textContent]`), ['now', true, '1 working'])
}))
