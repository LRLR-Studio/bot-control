// 0.15.5: workers In progress whose own turn is over and that wait for a command they started ("9 Workers +2").
// The worker's part (what is read, what is never kept) is in worker.test.ts.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, item, live, openPanel, PLACES, team, unhover, withPanel, worker } from './panel-helper.ts'
import './state.js'

const S = (globalThis as any).BotState, M = 60000, DEV = 'id-harbor-boat', MGR = 'id-harbor-mgr', OTT = 'id-meadow-ott'
const NOW = Date.UTC(2026, 11, 15, 3), wait = (row: any[], since: any, more: any = {}) => [...row, { wait: since, ...more }]
const run = (bot: string, n: number, id: string, more?: any) => [bot, n, 'Run ' + id, 'In progress', NOW - 50 * M, '', null, '', id, ...(more ? [more] : [])]
const snap = (o: any = {}) => ({ bots: ['DEV', 'QA'], flows: [], items: [], workers: [], unlinked: [], ...o })
const clean = (e: string[]) => assert.deepEqual(e, [])

test('0.15.5 waiting: the words of a count', () => {
  const w = (a: number, h = 0, low = false) => { const { text, say } = S.workerWords(a, h, low); return [text, say] }
  assert.deepEqual(w(11), ['11 Workers', '11 Workers']); assert.deepEqual(w(1), ['1 Worker', '1 Worker'])
  assert.deepEqual(w(11, 2), ['9 Workers +2', 'Workers: 9 working, 2 waiting on a command'])
  assert.deepEqual(w(2, 1, true), ['1 worker +1', 'Workers: 1 working, 1 waiting on a command'])
  assert.deepEqual(w(2, 2), ['0 Workers +2', 'Workers: 2 waiting on a command'], 'all wait')
})

test('0.15.5 waiting: a bot whose workers all wait is at work, each worker counts once, and who only runs reads as before', () => {
  const at = NOW - 15 * M, s = S.deriveState(snap({ workers: [run('DEV', 1, 'a'), run('DEV', 2, 'b', { wait: at }), run('DEV', 3, 'b', { wait: at }), run('QA', 4, 'c', { wait: at })], unlinked: [['u1', 'QA', NOW, at - M]] }), NOW)
  assert.deepEqual([s.runningNow.workers, s.runningNow.held], [4, 3], 'b on two items is one worker')
  assert.equal(s.byBot.QA.active.workers, 2); assert.equal(s.byBot.QA.active.held, 2)
  assert.equal(s.byBot.QA.state, S.deriveState(snap({ workers: [run('QA', 4, 'c')] }), NOW).byBot.QA.state)
  const plain = S.deriveState(snap({ workers: [run('DEV', 1, 'a')] }), NOW); assert.deepEqual(plain.byBot.DEV.active, { chat: false, workers: 1 }); assert.equal(plain.runningNow.held, 0)
})

test('0.15.5 waiting: a value that is no time, an older snapshot and a finished worker show no wait', () => {
  const base = JSON.stringify(S.deriveState(snap({ workers: [run('DEV', 1, 'a')], unlinked: [['u1', 'DEV', NOW]] }), NOW))
  for (const v of [null, undefined, '', 'x', '1797238740000', true, {}, [], NaN, Infinity, -1, 0, 5, 1e11]) assert.equal(JSON.stringify(S.deriveState(snap({ workers: [run('DEV', 1, 'a', { wait: v })], unlinked: [['u1', 'DEV', NOW, v]] }), NOW)), base, String(v))
  for (const v of [null, 'x', 7, []]) assert.equal(JSON.stringify(S.deriveState(snap({ workers: [[...run('DEV', 1, 'a'), v]], unlinked: [['u1', 'DEV', NOW]] }), NOW)), base, JSON.stringify(v))
  const done = S.deriveState(snap({ workers: [['DEV', 1, 'Run a', 'Completed', NOW - 50 * M, '', NOW - M, 'ended', 'a', { wait: NOW - 5 * M }]] }), NOW); assert.equal(done.runningNow.held, 0); assert.ok(!done.byBot.DEV.active)
})

test('0.15.5 waiting: a task says so only when all of its running workers wait', () => {
  const at = NOW - 15 * M, link = (id: string) => ({ id, startedAt: NOW - 50 * M, settledAt: null, state: 'working' })
  const it = ['DEV', 1, 'in_progress', 'Fix login', '', 'tok', { uid: 'x', links: [link('a'), link('b')], events: [] }], task = (...w: any[]) => S.deriveState(snap({ items: [it], workers: w }), NOW).tasks.find((t: any) => t.title === 'Fix login')
  let t = task(run('DEV', 1, 'a', { wait: at }), run('DEV', 1, 'b')); assert.deepEqual([t.state, t.running, t.held, t.wait], ['running', 2, 1, null]); assert.notEqual(t.label, S.STRINGS.held)
  t = task(run('DEV', 1, 'a', { wait: at }), run('DEV', 1, 'b', { wait: at + M })); assert.deepEqual([t.state, t.held, t.wait, t.label], ['running', 2, at, 'Waiting on a command'])
})

// ---- On the page ----
// The card's second row: its words, its dot, how far it is shortened, whether anything is cut or meets the ✓ count.
const CARD = (id: string) => `(() => { const n = document.querySelector('#map .node[data-bot="${id}"]'), r = n.querySelector('.cr3'), v = [...r.querySelectorAll('*')].filter(e => e.offsetWidth && !e.classList.contains('sr')), box = e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect() }
  const ses = r.querySelector('.ses'), today = r.querySelector('.today'), sl = ses && [...ses.querySelectorAll('.sl')].pop()
  return { text: ses ? ses.innerText.replace(/\\s+/g, ' ').trim() : '', aria: sl?.getAttribute('aria-label') || '', tip: sl?.title || '', ring: !!ses?.querySelector('.dot.held'), fit: +(r.dataset.fit || 0), over: r.scrollWidth - r.clientWidth, gap: today && ses ? box(today).left - Math.max(...[...ses.querySelectorAll('.sl')].map(e => box(e).right)) : 99,
    size: [n.offsetWidth, n.offsetHeight], plus: ses?.querySelector('.plus') ? getComputedStyle(ses.querySelector('.plus')).color === getComputedStyle(sl).color ? 'plain' : 'faint' : '' } })()`
const busy = (n: number, held: number, o: any = {}) => { const s: any = team(Date.now()); s.workers = Array.from({ length: n }, (_, k) => k < held ? wait(worker(DEV, k + 1), Date.now() - 15 * M) : worker(DEV, k + 1)); if (o.done) s.workers.push(...Array.from({ length: o.done }, (_, k) => worker(DEV, 100 + k, 'Completed'))); return Object.assign(s, o.more) }

test('0.15.5 waiting: the bot card says "9 Workers +2", in words for a screen reader; nothing is cut and the card keeps its size', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-wait-card-', clean, async p => {
  await p.boot(busy(11, 2, { done: 12 }), { width: 1600, height: 1000 }); const c = await p.evalJs(CARD(DEV))
  assert.match(c.text, /^9 Workers ?\+2$/); assert.equal(c.aria, 'Workers: 9 working, 2 waiting on a command'); assert.match(c.tip, /9 working, 2 waiting on a command/); assert.equal(c.ring, false); assert.equal(c.plus, 'faint'); assert.deepEqual(c.size, [210, 62])
  for (const [n, h, text, ring] of [[2, 2, /^0 Workers ?\+2$/, true], [1, 1, /^0 Workers ?\+1$/, true], [2, 1, /^1 Worker ?\+1$/, false], [3, 0, /^3 Workers$/, false], [31, 12, /^19 W(or)?k(e)?rs ?\+12$/, false]] as [number, number, RegExp, boolean][]) {
    await p.evalJs(live(busy(n, h, { done: 99 }))); await sleep(150); await p.rest(); const q = await p.evalJs(CARD(DEV))
    assert.match(q.text, text); assert.equal(q.ring, ring, q.text); assert.ok(q.over <= 0, q.text + ' is cut by ' + q.over); assert.ok(q.gap >= 4, q.text + ' meets the count: ' + q.gap); assert.deepEqual(q.size, c.size, q.text) } }))

// At narrow widths the old map still exists after resizing, but is hidden.
// Inspect the visible worker buttons in the expanded list, including every wait.
test('waiting: the narrow list shows running and waiting workers without clipping their status', { skip: !hasChrome }, () => withPanel('waiting-list-', clean, async p => {
  await p.boot(busy(11, 2), { width: 340, height: 844 })
  const row = `#bot-roster [data-row="${DEV}"]`
  await p.press(row + ' [data-expand]')
  for (const w of [340, 390]) {
    await p.size(w, 900)
    for (const [n, held, chats] of [[11, 2, 1], [31, 12, 1], [12, 2, 2]]) {
      await p.evalJs(live(busy(n, held, { done: 116, more: { busy: [DEV], busyChats: { [DEV]: Array.from({ length: chats }, (_, i) => 'k' + i) } } })))
      await sleep(250)
      const buttons = await p.evalJs(`[...document.querySelectorAll('${row} .bl-sub [data-act=worker] small')].map(e=>{
        const r=e.getBoundingClientRect(), b=e.parentElement.getBoundingClientRect()
        return { text:e.textContent, fits:r.width>0 && r.right<=b.right+1 && r.left>=b.left-1 && e.scrollWidth<=e.clientWidth+1 }
      })`)
      assert.equal(buttons.filter((b:any) => b.text === 'Running').length, n - held)
      assert.equal(buttons.filter((b:any) => b.text.startsWith('Waiting on a command')).length, held)
      assert.ok(buttons.every((b:any) => b.fits), w + ': ' + JSON.stringify(buttons.find((b:any) => !b.fits)))
    }
  }
}))

test('0.15.5 waiting: on the smallest map nothing is cut either: the row gets shorter word by word, and its buttons keep the whole words', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-wait-narrow-', clean, async p => {
  const chat = (n: number) => ({ busyChats: { [DEV]: Array.from({ length: n }, (_, i) => 'k' + i) }, busy: [DEV] }); await p.boot(busy(11, 2, { done: 91, more: chat(1) }), { width: 340, height: 844 })
  await p.size(1600, 900); await sleep(400); await p.rest(); assert.match((await p.evalJs(CARD(DEV))).text, /9 Workers/, 'wide again: the whole word, without waiting for news')
  for (const w of [640, 690, 1600]) { await p.size(w, 900); await sleep(300); for (const [n, h, c, text] of [[11, 2, 1, /^1 Chat 9 W(kr|orker)?s? ?\+2$/], [31, 12, 1, /^1 C(hat)? 19 W(kr|orker)?s? ?\+12$/], [12, 2, 2, /^2 C(hats)? 10 W(kr|orker)?s? ?\+2$/]] as [number, number, number, RegExp][]) {
    await p.evalJs(live(busy(n, h, { done: 116, more: chat(c) }))); await sleep(250); const q = await p.evalJs(CARD(DEV)); assert.match(q.text.replace(/ ?\| ?/, ' '), text, w + ''); assert.ok(q.over <= 0 && q.gap >= 3.5, `${w}: ${q.text} over ${q.over}, gap ${q.gap}`); assert.equal(q.aria, `Workers: ${n - h} working, ${h} waiting on a command`)
    assert.equal(await p.evalJs(`document.querySelector('.node[data-bot="${DEV}"] .sl[data-act="chat"]').getAttribute('aria-label')`), c === 1 ? '1 Chat' : c + ' Chats') } } }))

// Its circle holds no newcomer (only this bot, with a place of its own), so all six workers find room for their card.
const placed = (n: number, held: number) => { const s = busy(n, held); Object.assign(s.meta[DEV], { seat: 'harbor-signal-watcher', group: 'lights' }); return s }
test('0.15.5 waiting: a worker that goes to waiting and back moves nothing: cards, lines, the map and what is under it stay to 0 px', { skip: !hasChrome, timeout: 90000 }, async () => {
  await Promise.all([1080, 1600].map(w => withPanel('bc-wait-still-' + w + '-', clean, async p => {
    await p.boot(placed(6, 0), { width: w, height: w === 1080 ? 1800 : 1000, motion: true }); await p.rest(); await unhover(p); const was = await p.evalJs(PLACES)
    const small = `[...map.querySelectorAll('.gwk.on')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => +v.toFixed(1)).join() }).sort().join(' ')`, cards = await p.evalJs(small); assert.ok(cards)
    for (const [i, h] of [1, 6, 3, 0, 6, 0].entries()) { const s = placed(6, h); await p.evalJs(live(s)); await sleep([0, 40, 100, 180][i % 4]); await p.evalJs(live(s)); await sleep(150); await p.rest()
      assert.deepEqual(await p.evalJs(PLACES), was, h + ' wait, ' + w); assert.equal(await p.evalJs(small), cards, 'small cards, ' + h + ' wait, ' + w)
      assert.equal(await p.evalJs(`map.querySelectorAll('.gwk.on.held').length`), h) }
  })))
})

// Bots without a place of their own fill their circle: a worker there may have no room for a card and is a dot, one that waits a ring (drawn, no element).
test('waiting: in a circle with newcomers every worker shows, as a card or as a dot that no bot covers, and nothing moves when one waits', { skip: !hasChrome, timeout: 90000 }, async () => {
  await Promise.all([1080, 1200, 1600].map(w => withPanel('bc-wait-new-' + w + '-', clean, async p => {
    await p.boot(busy(6, 0), { width: w, height: w === 1080 ? 1800 : 1000, motion: true }); await p.rest(); await unhover(p); const was = await p.evalJs(PLACES)
    const seen = () => p.evalJs(`(() => { const S = botControlMap.state; return { K: S.K, work: S.cards.find(c => c.id === '${DEV}').work, cards: S.cards.filter(c => c.shown > .5).map(c => [c.x, c.y, c.w / 2, c.h / 2]), els: [...map.querySelectorAll('.gwk.on')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => e.classList.contains('held')) } })()`), at = (s: any) => s.work.map((l: any) => [l.card, +l.x.toFixed(1), +l.y.toFixed(1)]), first = at(await seen())
    for (const h of [0, 1, 6, 3, 0]) {
      await p.evalJs(live(busy(6, h))); await sleep(150); await p.rest(); const s = await seen(), what = `${h} wait, ${w}`; assert.deepEqual(await p.evalJs(PLACES), was, what); assert.deepEqual(at(s), first, 'workers, ' + what)
      assert.equal(s.work.length, 6, what); assert.equal(s.work.filter((l: any) => l.held).length, h, what); assert.ok(s.work.every((l: any) => l.card === 0 || l.card === 1), what)
      assert.equal(s.els.length, s.work.filter((l: any) => l.card).length, what); assert.equal(s.els.filter(Boolean).length, s.work.filter((l: any) => l.card && l.held).length, what)
      for (const l of s.work) if (!l.card) for (const [x, y, a, b] of s.cards) assert.ok(Math.abs(l.x - x) > a + 3 * s.K || Math.abs(l.y - y) > b + 3 * s.K, `${what}: a dot at ${l.x.toFixed(0)}, ${l.y.toFixed(0)} is under a bot`)
    }
  })))
})

test('0.15.5 waiting: the hover card says what a worker waits for and how long, keeps its place, and gold stays for a quiet one', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-wait-hover-', clean, async p => {
  const since = Date.now() - 15 * M, rows = (h: boolean) => { const s = team(Date.now()); s.workers = [worker(DEV, 1), h ? wait(worker(DEV, 2), since) : worker(DEV, 2), wait(worker(DEV, 3), Date.now() - 45 * M, { quiet: 1 })]; s.warnings = ['HARBOR-DEV #403 · Worker quiet for 30m+ (waiting on a command)']; return s }
  await p.boot(rows(true), { width: 1600, height: 1000 }); await p.hover(`#map .node[data-bot="${DEV}"] .face`); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(300)
  const read = () => p.evalJs(`[...document.querySelectorAll('#peek .pk-wdot')].map(e => { const r = e.closest('[data-id],.pk-wk,button'); return [r.innerText.replace(/\\s+/g, ' '), [...e.classList].find(c => /^st-/.test(c)), Math.round(r.getBoundingClientRect().top)] })`)
  const a = await read(); assert.equal(a.length, 3); const by = (l: any[], n: number) => l.find(x => x[0].includes('Worker ' + n))
  assert.match(by(a, 1)[0], /Running/); assert.match(by(a, 2)[0], /Waiting on a command · 15 min/); assert.equal(by(a, 2)[1], 'st-held'); assert.match(by(a, 3)[0], /Waiting on a command · 45 min/); assert.equal(by(a, 3)[1], 'st-quiet', 'a long wait is not hidden')
  assert.match(await p.evalJs(`document.querySelector('#peek').innerText.replace(/\\s+/g, ' ')`), /1 Worker ?\+2/)
  await p.evalJs(live(rows(false))); await sleep(250); const b = await read(); assert.match(by(b, 2)[0], /Running/); assert.deepEqual(b.map((x: any) => x[2]), a.map((x: any) => x[2]), 'no row moves'); assert.equal(await p.evalJs(`document.getElementById('peek').hidden`), false)
}))

test('0.15.5 waiting: details, Work, the summary, the tabs, the narrow list and the browser view count the same', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-wait-all-', clean, async p => {
  const now = Date.now(), s: any = team(now), since = now - 15 * M; s.workers = [worker(DEV, 1), wait(worker(DEV, 2), since), wait(worker(MGR, 3), since), wait(worker(OTT, 4), since)]; s.unlinked = [['u9', OTT, now - M, since]]
  s.items = [1, 2, 3, 4].map(k => { const b = [DEV, DEV, MGR, OTT][k - 1]; return item(b, 400 + k, 'in_progress', 'Item ' + k, { updatedAt: now, links: [{ id: 'w-' + b + k, startedAt: now - M * k, settledAt: null, state: 'working' }] }) })
  await p.boot(s, { width: 1600, height: 1000 }); const all = () => p.evalJs(`document.body.innerText.replace(/\\s+/g, ' ')`)
  const strip = () => p.evalJs(`[...document.querySelectorAll('#work-strip button')].map(e => [e.innerText.trim(), !!e.querySelector('.held'), e.getAttribute('aria-label') || e.title])`)
  const of = async (t: string) => (await strip()).find((x: any) => x[0].endsWith(t))
  assert.equal((await of('Item 1'))[1], false); const h = await of('Item 2'); assert.equal(h[1], true); assert.match(h[2], /waiting on a command/i)
  assert.match(await p.evalJs(`document.querySelector('#bots-tab,[data-tab="map"],.sw')?.closest('nav,div')?.innerText.replace(/\\s+/g, ' ')`), /2 working/, 'a bot whose workers only wait is working')
  await p.evalJs(`openDetail('${MGR}');0`); await sleep(400)
  const row = await p.evalJs(`(() => { const w=document.querySelector('#detail .branch.child[data-id="w-${MGR}3"]');return [w.querySelector('.branch-held').innerText,w.querySelector('.duration').innerText,w.title,w.offsetHeight] })()`)
  assert.deepEqual(row.slice(0,2), ['Waiting on a command', '15 min'])
  assert.match(row[2], /Waiting on a command · 15 min/)
  assert.ok(row[3] > 0, 'waiting worker is visible')
  assert.match(await all(), /Worker · Waiting on a command · 15 min/)
  assert.ok(!/Running since/.test(await p.evalJs(`document.querySelector('#detail')?.innerText || ''`)))
  await p.evalJs(`closeDetail();0`); await sleep(300); await goTab(p, 'meadow'); assert.match((await p.evalJs(CARD(OTT))).text, /^0 Workers ?\+2$/)
  await p.size(340, 844); await sleep(400); const n = await p.evalJs(`(() => { const e = document.querySelector('.node[data-bot="${OTT}"]'), b = e.getBoundingClientRect(); return [e.innerText.replace(/\\s+/g, ' '), document.documentElement.scrollWidth, b.right] })()`); assert.match(n[0], /0 W(or)?k(e)?rs ?\+2/); assert.ok(n[1] <= 340 && n[2] <= 340)
}))

test('0.15.5 waiting: turned away the small cards are dots; one that waits is a ring', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-wait-dot-', clean, async p => {
  await p.boot(busy(6, 3), { width: 1600, height: 1000 })
  const seen = await p.evalJs(`(async () => { const C = CanvasRenderingContext2D.prototype, arc = C.arc, stroke = C.stroke, fill = C.fill; let last = null; C.arc = function (x, y, r, a, b) { last = [x, y, r]; return arc.apply(this, arguments) }
    const on = []; C.stroke = function () { if (last) on.push(['ring', ...last]); last = null; return stroke.apply(this, arguments) }; C.fill = function () { if (last) on.push(['dot', ...last]); last = null; return fill.apply(this, arguments) }
    for (const y of [.6, 1.2, 2, 2.8]) { botControlMap.look({ yaw: y, zoom: 1 }); for (let i = 0; i < 90; i++) { await new Promise(r => requestAnimationFrame(r)); if (i > 2 && !botControlMap.state.moving) break } } C.arc = arc; C.stroke = stroke; C.fill = fill
    return on.filter(o => o[0] === 'ring').length })()`)
  assert.ok(seen > 0, 'a ring is drawn')
}))

// ---- Which chat works (0.15.5: a bot's second chat worked and the hover card said "Home chat · Working") ----
test('0.15.5 which chat works: the one its pane names, not Home; the hover card shows it and Home is among the idle ones', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-which-chat-', clean, async p => {
  const now = Date.now(), with_ = (panes: any[], busyChats?: any, chats = 3) => { const s: any = team(now); s.chats[DEV] = [['tok-home', 'Home', true, now - 90 * M], ['tok-b', 'Second chat', false, now - M], ['tok-c', 'Old report', false, now - 900 * M]].slice(0, chats); s.home[DEV] = 'tok-home'; s.panes = panes.map((x, i) => [DEV, 'pane-' + i, ...x]); if (busyChats) s.busyChats = { [DEV]: busyChats }; return s }
  const at = () => p.evalJs(`chatsOf('${DEV}').filter(c => c.working).map(c => c.title)`)
  await p.boot(with_([[false, '', 'tok-home'], [true, '', 'tok-b']]), { width: 1600, height: 1000 }); assert.deepEqual(await at(), ['Second chat']); assert.match((await p.evalJs(CARD(DEV))).text, /^1 Chat$/)
  await p.hover(`#map .node[data-bot="${DEV}"] .face`); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(250); const t = await p.evalJs(`document.getElementById('peek').innerText.replace(/\\s+/g, ' ')`)
  assert.match(t, /Second chat.*(Answering|Working)/); assert.match(t, /2 idle chats/); assert.ok(!/Home chat ↗? ?(Working|Answering)/.test(t), t); await unhover(p)
  for (const [name, s, want] of [
    ['the live list says the same', with_([[true, '', 'tok-b']], ['tok-b']), ['Second chat']], ['the live list alone, a pane that names none', with_([[true, '']], ['tok-b']), ['Second chat']],
    ['two work', with_([[true, '', 'tok-home'], [true, '', 'tok-b']]), ['Second chat', 'Home']], ['Home works', with_([[true, '', 'tok-home']]), ['Home']],
    ['nobody says which', with_([[true, '']]), ['A chat']], ['a chat that is not listed', with_([[true, '', 'tok-gone']]), ['A chat']], ['the only chat', with_([[true, '']], undefined, 1), ['Home']],
    ['older snapshot, by title', with_([[true, 'Second chat']]), ['Second chat']], ['older snapshot, Home by title', with_([[true, 'Home']]), ['Home']], ['nothing works', with_([[false, '', 'tok-b']]), []]
  ] as [string, any, string[]][]) { await p.evalJs(`apply(${JSON.stringify(s)});0`); assert.deepEqual(await at(), want, name) }
}))
