// The first screen of a new install: the note for nobody's map in full sight, and what is read, said where nobody has to scroll for it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { PLACES, team, withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'
const L = (globalThis as any).BotLayout, none = (e: string[]) => assert.deepEqual(e, [])

// The note's own element under the map's middle card, or in the list a row of its own: its box as drawn, how much of it shows through all it stands in, and every card's box.
const NOTE = `(() => { const box = r => [r.left, r.top, r.right, r.bottom], flat = map.hidden, m = map.getBoundingClientRect(), cards = [...map.querySelectorAll('.c3')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => box(e.firstElementChild.getBoundingClientRect()))
  if (flat) { const e = document.querySelector('.bl-empty'); return { text:e.textContent, box:box(e.getBoundingClientRect()), cards, map:box(e.parentElement.getBoundingClientRect()), opacity:+getComputedStyle(e).opacity } }
  const all = map.querySelectorAll('.map-none'), e = all[0]; if (all.length !== 1) return { text: all.length + ' notes' }; let opacity = 1; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); opacity *= s.visibility === 'hidden' || s.display === 'none' ? 0 : +s.opacity }
  return { text: e.textContent, box: box(e.getBoundingClientRect()), cards, map: box(m), opacity, back: getComputedStyle(e).backgroundColor, mid: (r => r.left + r.width / 2)(e.parentElement.getBoundingClientRect()) } })()`
const clear = (o: any, what: string) => { const [l, t, r, b] = o.box; assert.ok(o.opacity > .9, what + ' can be seen: ' + o.opacity); assert.ok(r - l > 100 && b - t > 8, what + ' has a size ' + o.box); if (o.mid) assert.ok(Math.abs((l + r) / 2 - o.mid) < 1, what + ' in the middle'); assert.ok(l >= o.map[0] - 1 && r <= o.map[2] + 1 && t >= o.map[1] && b <= o.map[3] + 1, what + ' inside the map ' + o.box + ' / ' + o.map); for (const c of o.cards) assert.ok(r <= c[0] || l >= c[2] || b <= c[1] || t >= c[3], what + ' off the card ' + c + ' / ' + o.box) }

test('no bots: the note stands beside the cards, never behind one, at every width and in both themes', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-nobody-', none, async p => {
  for (const [width, height] of [[340, 800], [760, 900], [1200, 900], [1600, 900], [2128, 1000]]) for (const theme of ['dark', 'light']) {
    await p.boot(madeSnap([], {}, L.view(L.EMPTY)), { width, height, theme, intro: true }); await p.rest(); const o = await p.evalJs(NOTE); assert.equal(o.text, 'No bots yet. Make one in Orca, and it appears here.'); clear(o, `${width} ${theme}`)
    assert.equal(await p.evalJs(`document.querySelector('#nt-intro').hidden`), false, 'and what is read is said there too')
  }
}))
test('a project without bots: its note can be seen whoever the shared bots are, and while one is pointed at', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-nobody-here-', none, async p => {
  for (const shared of [[], ['ops'], ['manager'], ['manager', 'ops']]) {
    const bots = madeBots(9), raw = madeLayout(9, 2, true), [one, two] = raw.projects, own = Object.fromEntries(Object.entries(raw.bots).filter(([, b]: any) => b.project !== two.id && b.project !== two.name)) as any
    for (const b of bots) own[b.id] ||= { project: one.id || one.name }
    shared.forEach((role, i) => { own[bots[i].id] = { project: 'shared', role } }); raw.bots = own
    const l = L.read(raw); for (const width of [1200, 2128]) {
      const say = `${shared.join(' and ') || 'nobody'} at ${width}`; await p.boot(madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'n' })), { width, all: true, motion: true }); await p.evalJs(`projectTo('${l.projects[1].id}'); 0`); await sleep(500); await p.rest()
      const o = await p.evalJs(NOTE); assert.match(o.text, /^No .* bots in this snapshot\.$/, say); assert.equal(o.cards.length, 1 + shared.length, say); clear(o, say)
      if (shared[0] === 'manager') { await p.hover(`#map .node[data-bot="${bots[0].id}"] .face`); await sleep(300); await p.rest(); clear(await p.evalJs(NOTE), say + ', the manager pointed at'); await p.mouse('mouseMoved', 2, 2) }
    }
  }
}))
test('a project without bots: its note lies on no worker of a shared bot, neither dot, glow, line nor card; with none it stands where it did', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-nobody-workers-', none, async p => {
  const bots = madeBots(9), raw = madeLayout(9, 2, true), [one, two] = raw.projects, own = Object.fromEntries(Object.entries(raw.bots).filter(([, b]: any) => b.project !== two.id && b.project !== two.name)) as any
  for (const b of bots) own[b.id] ||= { project: one.id || one.name }
  own[bots[0].id] = { project: 'shared', role: 'manager' }; own[bots[1].id] = { project: 'shared', role: 'ops' }; raw.bots = own
  const l = L.read(raw), now = Date.now(), rows = (n: number) => Array.from({ length: n }, (_, k) => [bots[1].id, 400 + k, 'Worker ' + k, 'In progress', now - 60000 * (k + 1), '', null, '', 'w-' + k])
  // What the canvases hold where the words are, and how far under their card the words stand (in the card's own px).
  const AT = `(() => { const e = map.querySelector('.map-none'), r = e.getBoundingClientRect(), c = e.parentElement.firstElementChild.getBoundingClientRect(), k = c.width / e.parentElement.firstElementChild.offsetWidth, m = map.getBoundingClientRect()
    const cards = [...map.querySelectorAll('.gwk, .c3')].filter(x => x.offsetWidth && getComputedStyle(x).visibility !== 'hidden' && +getComputedStyle(x).opacity > .05).map(x => (x.classList.contains('c3') ? x.firstElementChild : x).getBoundingClientRect())
    return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), under: (r.top - c.bottom) / k, out: r.left < m.left || r.right > m.right || r.top < m.top || r.bottom > m.bottom, on: cards.filter(q => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top).length, gwk: map.querySelectorAll('.gwk').length, leaves: botControlMap.state.cards.reduce((s, c) => s + c.leaves, 0) } })()`
  const PIXELS = (b: number[]) => `[...map.querySelectorAll('canvas')].map(c => { const q = c.getBoundingClientRect(); if (!c.width || !q.width) return ''; const k = c.width / q.width; return Array.from(c.getContext('2d').getImageData((${b[0]} - q.left) * k, (${b[1]} - q.top) * k, (${b[2] - b[0]}) * k, (${b[3] - b[1]}) * k).data).join() })`
  const workers = async (n: number) => { await p.evalJs(`__live(${JSON.stringify({ workers: rows(n) })}); 0`); await sleep(300); await p.rest() }
  for (const [width, height] of [[1200, 720], [1200, 900], [1600, 900], [2128, 720]]) {
    const snap: any = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'w' })); snap.workers = []; snap.busy = [bots[1].id]
    await p.boot(snap, { width, height, all: true }); await p.evalJs(`projectTo('${l.projects[1].id}'); 0`); await sleep(500); await p.rest()
    const was = await p.evalJs(AT); assert.ok(Math.abs(was.under - 16) < .6, 'no workers, 16px under the card: ' + was.under)
    for (const cards of [false, true]) {
      await p.evalJs(`(b => { if ((b.getAttribute('aria-pressed') === 'true') !== ${cards}) b.click() })([...map.querySelectorAll('button')].find(b => b.textContent === 'Worker cards')); 0`)
      for (const n of [1, 3, 6]) {
        const say = `${n} workers, ${cards ? 'worker cards, ' : ''}${width}x${height}`; await workers(n); const o = await p.evalJs(AT), with_ = await p.evalJs(PIXELS(o.box))
        assert.ok(o.leaves >= n, say + ': they are on the map ' + o.leaves); assert.equal(o.on, 0, say + ': on no card ' + o.box); assert.equal(o.out, false, say + ': inside the map ' + o.box)
        await workers(0); assert.deepEqual(with_, await p.evalJs(PIXELS(o.box)), say + ': nothing of a worker is drawn where the words are ' + o.box)
        const back = await p.evalJs(AT); assert.deepEqual(back.box, was.box, say + ': back where it was when they end')
      }
    }
  }
  // Nearer, the running ones unfold into their cards: the words are on none of them either.
  const snap: any = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'w' })); snap.workers = rows(6); snap.busy = [bots[1].id]
  await p.boot(snap, { width: 1200, height: 720, all: true }); await p.evalJs(`projectTo('${l.projects[1].id}'); 0`); await sleep(500)
  await p.evalJs(`[...map.querySelectorAll('button')].find(b => b.textContent === 'Worker cards').click(); 0`); await p.rest()
  const card = `[...map.querySelectorAll('.gwk')].some(x => getComputedStyle(x).visibility !== 'hidden')`
  for (let z = 0; z < 3 && !await p.evalJs(card); z++) { await p.evalJs(`[...map.querySelectorAll('.gz button')].find(b => b.textContent === '+').click(); 0`); await sleep(500); await p.rest() }
  assert.ok(await p.evalJs(card), 'a worker shows as its card'); const near = await p.evalJs(AT); assert.equal(near.on, 0, 'zoomed in: on no card ' + near.box)
}))
test('a project without bots: its note lies on no chat at work of the only shared bot either, though no worker is there', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-nobody-chats-', none, async p => {
  const bots = madeBots(9), raw = madeLayout(9, 2, true), [one] = raw.projects, id = bots[0].id, now = Date.now()
  raw.bots = Object.fromEntries(bots.map((b: any) => [b.id, b.id === id ? { project: 'shared', role: 'ops' } : { project: one.id || one.name }])); const l = L.read(raw)
  const BOX = `(() => { const r = map.querySelector('.map-none').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round) })()`
  // The strong green of a dot; the card's own soft glow, which reaches the words as well, is far weaker.
  const green = (b: number[]) => `[...map.querySelectorAll('canvas')].reduce((n, c) => { const q = c.getBoundingClientRect(); if (!c.width || !q.width) return n; const k = c.width / q.width, d = c.getContext('2d').getImageData((${b[0]} - q.left) * k, (${b[1]} - q.top) * k, (${b[2] - b[0]}) * k, (${b[3] - b[1]}) * k).data; for (let i = 0; i < d.length; i += 4) if ((d[i + 1] - d[i]) * d[i + 3] / 255 > 60) n++; return n }, 0)`
  for (const [width, height] of [[1200, 720], [1200, 900], [1600, 900], [2128, 900]]) {
    const snap: any = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'c' })), say = `${width}x${height}`; snap.workers = []; snap.chats[id].push(['tok-2', 'Second', false, now], ['tok-3', 'Third', false, now]); snap.panes = snap.chats[id].map(([token, name]: any, i: number) => [id, 'p-' + i, false, name, token])
    const chats = async (on: boolean) => { await p.evalJs(`for (const x of panes.values()) x.working = ${on}; render(); 0`); await sleep(350); await p.rest() }
    await p.boot(snap, { width, height, all: true }); await p.evalJs(`projectTo('${l.projects[1].id}'); 0`); await sleep(400); await p.rest(); const was = await p.evalJs(BOX)
    await chats(true); const box = await p.evalJs(BOX); assert.ok(await p.evalJs(`mapLeaves('${id}').chats.filter(c => c.on).length`) > 1, say); assert.equal(await p.evalJs(green(box)), 0, say + ': no dot of a chat where the words are ' + box)
    assert.ok(box[1] >= was[1], say + ': never up'); await chats(false); assert.deepEqual(await p.evalJs(BOX), was, say + ': back where it was')
  }
}))
test('a new install says on the first screen what is read; nothing moves for it, and closing it or choosing ends it', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-first-note-', none, async p => {
  const now = Date.now(), box = `(() => { const e = document.querySelector('#nt-intro'), r = e.getBoundingClientRect(), n = document.querySelector('#notices').getBoundingClientRect(), say = e.querySelector('.nt-say'); return { on: !e.hidden, in: r.left >= n.left - .5 && r.right <= n.right + .5 && r.top >= 0 && r.bottom <= innerHeight, cut: say.scrollWidth > say.clientWidth, say: !say.hidden, page: document.documentElement.scrollWidth <= innerWidth, more: document.querySelector('#warning').getBoundingClientRect().left >= r.right } })()`
  const places = async () => { const o = await p.evalJs(PLACES); delete o.usage; return o }
  for (const width of [340, 1200, 2128]) {
    await p.boot(team(now), { width }); await p.rest(); const was = await places(); assert.equal((await p.evalJs(box)).on, false, 'not on an update')
    await p.boot(team(now), { width, intro: true }); await p.waitFor(`!document.querySelector('#nt-intro').hidden`); await p.rest(); assert.deepEqual(await places(), was, 'nothing moved at ' + width)
    assert.deepEqual(await p.evalJs(box), { on: true, in: true, cut: false, say: true, page: true, more: true }, 'whole at ' + width)
    // Beside a notice both fit the line.
    await p.boot({ ...team(now), warnings: ['BOAT-REPAIRS #3 · Waiting 24h+ for a very long answer', 'Something else'] }, { width, intro: true }); await p.waitFor(`!document.querySelector('#nt-intro').hidden`); await p.rest(); const o = await p.evalJs(box); assert.deepEqual([o.on, o.in, o.page, o.more], [true, true, true, true]); assert.deepEqual(await places(), was)
    assert.ok(await p.evalJs(`(n => [...document.querySelectorAll('#warning, #nt-more')].every(e => e.hidden || e.getBoundingClientRect().right <= n.right + .5))(document.querySelector('#notices').getBoundingClientRect())`), 'the notices end in the line')
  }
  await p.press('#nt-intro-set', 0, .5, .5); await sleep(120); assert.deepEqual(await p.evalJs(`[document.querySelector('#settings-menu').hidden, document.activeElement.dataset.pref]`), [false, 'usage'], 'the menu at What is read')
  await p.press('[data-pref=usage][data-v=limits]', 0, .5, .5); await sleep(120); assert.equal((await p.evalJs(box)).on, false, 'a choice ends it')
  await p.boot(team(now), { intro: true }); await p.waitFor(`!document.querySelector('#nt-intro').hidden`); await p.press('#nt-intro-ok', 0, .5, .5); await sleep(120)
  assert.deepEqual([(await p.evalJs(box)).on, await p.evalJs(`!!document.querySelector('.u-intro')`), await p.evalJs(`__reqs.filter(r => r[0] === 'setPrefs').map(r => r[1])`)], [false, false, [{ seen: true }]], 'closed, both of them')
}))
test('the note about what is read closed with a key: the focus goes on to the settings button; with the mouse no ring shows', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-first-close-', none, async p => {
  const at = `(e => [e.id || e.tagName, e.matches(':focus-visible')])(document.activeElement)`, gone = `document.querySelector('#nt-intro').hidden`, boot = async () => { await p.boot(team(Date.now()), { intro: true }); await p.waitFor('!' + gone) }
  for (const k of ['Enter', ' ']) {
    await boot(); await p.evalJs(`document.querySelector('#nt-intro-set').focus(); 0`); await p.key('Tab'); assert.deepEqual(await p.evalJs(at), ['nt-intro-ok', true]); const y = await p.evalJs('scrollY')
    await p.key(k); await p.waitFor(gone); await sleep(60); assert.deepEqual(await p.evalJs(at), ['settings', true], 'closed with ' + k); assert.equal(await p.evalJs('scrollY'), y)
  }
  // Its other button opens the menu: Escape comes back to it, and to the settings button when a choice has ended the note.
  await boot(); await p.evalJs(`document.querySelector('#nt-intro-set').focus(); 0`); await p.key('Enter'); await sleep(60); assert.equal(await p.evalJs(`document.activeElement.dataset.pref`), 'usage'); await p.key('Escape'); assert.equal((await p.evalJs(at))[0], 'nt-intro-set')
  await p.key('Enter'); await sleep(60); await p.key('ArrowRight'); await p.key('Enter'); await p.waitFor(gone); await p.key('Escape'); assert.equal((await p.evalJs(at))[0], 'settings')
  await boot(); await p.press('#nt-intro-ok', 0, .5, .5); await p.waitFor(gone); await sleep(60); assert.equal((await p.evalJs(at))[1], false, 'no ring after the mouse')
  // Closed from the Usage card, whoever has the focus keeps it.
  await boot(); await p.evalJs(`document.querySelector('#reload').focus(); choosePref({ seen: true }); 0`); await p.waitFor(gone); assert.equal((await p.evalJs(at))[0], 'reload')
}))
test('a line of the worker that comes or goes changes on the screen at once, and "Sync failed" stays beside it', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-first-lines-', none, async p => {
  const LINE = 'remaining-usage.json could not be written: the disk is full', FAILED = 'Sync failed. Reload to retry.', says = () => p.evalJs(`[...document.querySelectorAll('#warning .nt')].map(e => e.textContent)`), asked = () => p.evalJs(`__reqs.filter(r => r[0] === 'snapshot').length`), post = async (x: any) => { await p.evalJs(`__live(${JSON.stringify(x)}); 0`); return says() }
  await p.boot(team(Date.now())); const n = await asked(); assert.deepEqual(await says(), [])
  assert.deepEqual(await post({ warnings: [LINE] }), [LINE]); assert.deepEqual(await post({ items: [] }), [LINE], 'other news leaves it'); assert.deepEqual(await post({ warnings: [] }), [])
  assert.deepEqual(await post({ items: [], workers: [], warnings: ['HELPER #3 · Waiting 24h+'] }), ['HELPER #3 · Waiting 24h+'], 'a quick read says it the same way'); assert.equal(await asked(), n, 'without reading everything again')
  // A read that fails, then news of the worker.
  await p.evalJs(`window.__ask = orca.plugin.request; orca.plugin.request = async (k, a) => { if (k === 'snapshot') throw Error('no'); return __ask(k, a) }; load(true).then(() => 0)`); assert.equal((await says())[0], FAILED)
  assert.deepEqual(await post({ warnings: [LINE] }), [FAILED, LINE]); assert.deepEqual(await post({ warnings: [] }), [FAILED])
  await p.evalJs(`orca.plugin.request = __ask; __snap.warnings = []; load(true).then(() => 0)`); assert.deepEqual(await says(), [], 'a read that works ends it')
  // Said while the panel is out of sight: there when it is shown again, before any read has ended.
  await p.evalJs(`orca.plugin.request = async (k, a) => k === 'snapshot' ? new Promise(() => {}) : __ask(k, a); document.documentElement.style.display = 'none'; 0`); await p.waitFor('paneHidden()'); await post({ warnings: [LINE] })
  // Out of sight nothing is read, so the data gets old meanwhile: that is no line of its own while no read has failed.
  await p.evalJs(`data.at -= 45 * 60000; document.documentElement.style.display = ''; 0`); await p.waitFor('!paneHidden()'); await sleep(60); assert.deepEqual(await says(), [LINE]); assert.ok(await p.evalJs(`document.querySelector('#warning .nt').offsetWidth > 50`))
  // A read that does fail says how old the data is.
  await p.boot(team(Date.now())); await p.evalJs(`window.__ask = orca.plugin.request; orca.plugin.request = async (k, a) => { if (k === 'snapshot') throw Error('no'); return __ask(k, a) }; data.at -= 45 * 60000; load(true).then(() => 0)`); await sleep(60)
  assert.deepEqual(await says(), [FAILED, 'Data is over 30 minutes old.'])
}))

test('translated first-run notice fits at 340px and partial counts survive language changes', { skip: !hasChrome, timeout: 30000 }, () => withPanel('bc-intro-counts-', none, async p => {
  await p.boot(team(Date.now()), { width: 340, intro: true })
  const raw = '<b>{list} & $&</b>'
  for (const lang of ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ru', 'tr']) {
    const result = await p.evalJs(`(() => {
      takePrefs({language:${JSON.stringify(lang)}})
      const say = document.querySelector('.nt-say'), button = document.querySelector('#nt-intro-set')
      const brief = say.innerText, full = button.title, fits = say.clientWidth > 0 && say.scrollWidth <= say.clientWidth
      __live({part:{tasks:[17,12345], messages:[26,34567]}, warnings:[${JSON.stringify(raw)}]})
      const lines = [...document.querySelectorAll('#nt-list .nt-i')].map(e=>e.textContent)
      const escaped = !document.querySelector('#nt-list .nt-i b')
      __live({items:data.items,flows:data.flows,warnings:[]})
      return {language:I18.lang,brief,full,fits,lines,escaped}
    })()`)
    assert.equal(result.language, lang)
    assert.ok(result.fits && result.brief.trim() && result.full.trim(), lang + ' ' + result.brief)
    assert.equal(result.lines[1], raw)
    assert.equal(result.escaped, true)
    assert.doesNotMatch(result.lines[0], /[{}]/)
    const format = new Intl.NumberFormat(lang)
    for (const n of [17, 12345, 26, 34567]) assert.ok(result.lines[0].includes(format.format(n)), lang + ' ' + result.lines[0])
  }
}))
