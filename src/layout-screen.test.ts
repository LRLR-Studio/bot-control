// The panel with somebody else's layout, in a real browser: made-up bots with 0 to 4 projects, a file that changes while the
// panel is open, names and pictures that try to be code, and a map saved by an older version. No Orca, no real file.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { madeBots, madeId, madeLayout, madeSnap, SETUPS, setupName } from './made-up.ts'
import { OVER, unhover, withPanel } from './panel-helper.ts'
import './layout.js'

const L = (globalThis as any).BotLayout, opt = { skip: !hasChrome && 'Chrome is not installed', timeout: 240000 }, none = (e: string[]) => assert.deepEqual(e, [])
const snapOf = (bots: any[], raw: any, more: any = {}) => { const l = L.read(raw); return madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'r' + JSON.stringify(raw || '').length, ...more })) as any }
// What is wrong on the page shown now: names that are not in the snapshot, a name cut without a sign of it, a card out of the map, a page wider than the window.
const BAD = `(() => { const R = (map.hidden?document.querySelector('#bot-list'):map).getBoundingClientRect(), on = map.hidden?[...document.querySelectorAll('.bl-entry')]: [...map.querySelectorAll('.c3')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden')
  const t = document.body.cloneNode(true); t.querySelectorAll('script,style').forEach(e => e.remove())
  const own = window.__own = (window.__own || '') + JSON.stringify([__snap.layout, __snap.meta]).toLowerCase() // a name on the page is one of the snapshots shown so far (a name that went is kept hidden), never one the code brings along
  return { words: (t.textContent.match(/harbor|meadow|\\bsam\\b|gift cards|boat repairs|tugboat|coordinator/gi) || []).filter(w => !own.includes(w.toLowerCase())), wide: document.documentElement.scrollWidth - innerWidth,
    out: on.map(e => [e.dataset.row || e.firstElementChild.dataset.bot || 'ME', e.firstElementChild.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.right > innerWidth + 1 || r.top < R.top - 1 || r.bottom > R.bottom + 1).map(([id]) => id),
    cut: on.flatMap(e => [...e.querySelectorAll('.name,.bl-name')]).filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => e.textContent),
    ids: on.map(e => e.dataset.row || e.firstElementChild.dataset.bot).filter(id => id && id !== 'ME'), errors: __errors } })()`
const pagesOf = (p: any) => p.evalJs(`[...document.querySelectorAll('.proj-tab')].map(e => e.dataset.project)`)
async function look(p: any, name: string, want: string[]) {
  const seen = new Set<string>(), pages: string[] = await pagesOf(p)
  for (const page of pages.length ? pages : ['']) {
    if (page) { await p.press('#ptab-' + page); await sleep(150) }
    await unhover(p); const v = await p.evalJs(BAD), at = name + ' ' + page
    assert.deepEqual([v.words, v.out, v.cut, v.errors], [[], [], [], []], at); assert.ok(v.wide <= 0, at + ': wider than the window by ' + v.wide); assert.ok(await p.evalJs(OVER) <= 0, at + ': cards on each other by ' + await p.evalJs(OVER))
    for (const id of v.ids) seen.add(id)
  }
  assert.deepEqual([...seen].sort(), [...want].sort(), name + ': every bot is on some page')
  return pages
}

for (const [w, h] of [[1600, 900], [760, 1400], [340, 800]]) test(`made-up setups at ${w} px: every bot is on the map, no card on another or cut off, no name that is not theirs`, opt, () => withPanel('bc-made-' + w + '-', none, async p => {
  for (const s of [...SETUPS, { bots: 30, projects: 4, groups: true }]) {
    const bots = madeBots(s.bots), raw = madeLayout(s.bots, s.projects, s.groups)
    await p.boot(snapOf(bots, raw), { width: w, height: h })
    const pages = await look(p, `${w} ${setupName(s)}`, bots.map(b => b.id)); assert.equal(pages.length, s.projects > 1 ? s.projects + 1 : s.projects, setupName(s))
  }
}))

test('no layout: no tabs, no circle titles, no pictures, and nothing is asked for', opt, () => withPanel('bc-plain-', none, async p => {
  await p.boot(snapOf(madeBots(10), null), { width: 1200 })
  assert.deepEqual(await p.evalJs(`[document.querySelector('.proj-bar').hidden || !document.querySelector('.proj-bar').offsetHeight, [...document.querySelectorAll('.gl')].filter(e => e.offsetWidth && e.textContent).length, document.querySelectorAll('#map img').length, __reqs.filter(r => r[0] === 'art').length]`), [true, 0, 0, 0])
}))

test('the file changes while the panel is open: projects come, get other names and places and go; the shown page stays when it can', opt, () => withPanel('bc-change-', none, async p => {
  const bots = madeBots(10), show = async (raw: any) => { await p.evalJs(`(async () => { window.__snap = ${JSON.stringify(snapOf(bots, raw))}; await load(true) })()`); await sleep(200); await p.rest() }
  await p.boot(snapOf(bots, null), { width: 1200 }); await look(p, 'no file', bots.map(b => b.id))
  const two = madeLayout(10, 2, true); await show(two); await look(p, 'two projects', bots.map(b => b.id))
  await p.press('#ptab-meadow'); await p.rest()
  const other = { ...two, projects: [...two.projects].reverse().map((q: any) => ({ ...q, name: q.name + ' 2' })) }; await show(other)
  assert.deepEqual(await p.evalJs(`[ui.project, [...document.querySelectorAll('.proj-tab')].map(e => e.querySelector('.logo-lockup').textContent)]`), ['meadow', ['All', 'Meadow 2', 'Harbor 2']])
  await show(madeLayout(10, 1, false)); assert.equal(await p.evalJs('ui.project'), 'harbor'); await look(p, 'one project', bots.map(b => b.id))
  await show(null); assert.deepEqual(await pagesOf(p), []); await look(p, 'no file again', bots.map(b => b.id))
}))

test('six projects: the bots of the two left out are still there, with everyone on All, and the line about it is shown', opt, () => withPanel('bc-six-', none, async p => {
  const bots = madeBots(18), projects = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'Project ' + i })), raw = { projects, bots: Object.fromEntries(bots.map((b, i) => [b.id, { project: 'p' + i % 6 }])) }, s = snapOf(bots, raw), line = 'layout.json: only the first 4 projects are shown; the bots of 2 more projects stand without one'
  s.warnings = [line]; await p.boot(s, { width: 1600, height: 900 })
  assert.deepEqual(await look(p, 'six', bots.map(b => b.id)), ['all', 'p0', 'p1', 'p2', 'p3']); assert.ok((await p.evalJs('document.body.textContent')).includes(line))
}))

test('names, titles and pictures of the file are never code: nothing runs, nothing is fetched, long ones are cut', opt, () => withPanel('bc-hostile-', none, async p => {
  const X = (n: number) => `<img src="http://203.0.113.9/${n}" onerror="window.__pwn=${n}">`, long = 'Very long name '.repeat(30)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 300 100" onload="parent.__pwn=9;window.__pwn=9"><script>parent.__pwn=8;fetch('http://203.0.113.9/s')</script><style>@import url(http://203.0.113.9/c.css);rect{fill:url(http://203.0.113.9/f#x)}</style><image href="http://203.0.113.9/i.png" width="9" height="9"/><foreignObject width="9" height="9"><iframe xmlns="http://www.w3.org/1999/xhtml" src="http://203.0.113.9/h"></iframe></foreignObject><rect width="300" height="100"/></svg>`
  const bots = [{ id: madeId(0), name: X(1) }, { id: madeId(1), name: '"><script>window.__pwn=2</script>' }, { id: madeId(2), name: long.slice(0, 64) }, { id: madeId(3), name: 'x' }]
  const raw = { owner: { names: [X(3)], photo: 'a' }, shared: { name: X(4), icon: 'a' }, projects: [{ id: 'a', name: X(5), short: X(6), color: 'red;}*{background:url(http://203.0.113.9/k)', icon: 'a', logo: { file: 'a', style: 'tint' }, groups: [{ id: 'g', name: X(7) }, { id: 'h', name: long }] }, { id: 'b', name: long, logo: 'a', icon: 'a' }, { id: 'c', name: long }],
    bots: { [madeId(0)]: { project: 'a', group: 'g', label: X(8), icon: X(9) }, [madeId(1)]: { project: 'a', group: 'h' }, [madeId(2)]: { project: 'b', role: 'manager' }, [madeId(3)]: { project: 'c', label: long } } }
  const keys = ['owner', 'shared', 'icon-a', 'icon-b', 'logo-a', 'logo-b'], s = snapOf(bots, raw, { rev: 'evil', art: Object.fromEntries(keys.map(k => [k, 3])) }), asked: string[] = []
  p.on('Network.requestWillBeSent', (e: any) => asked.push(e.request.url)); await p.send('Network.enable')
  await p.boot(s, { width: 1200, art: { rev: 'evil', art: { ...Object.fromEntries(keys.map(k => [k, { type: 'image/svg+xml', data: Buffer.from(svg).toString('base64') }])), 'icon-c': { type: 'text/html', data: Buffer.from('<script>parent.__pwn=7</script>').toString('base64') } } } })
  for (const tab of ['a', 'b', 'c']) { await p.press('#ptab-' + tab); await sleep(200); await p.rest(); await p.hover('#map .node[data-bot]:not([data-bot=ME])').catch(() => {}); await sleep(300); await unhover(p) }
  const v = await p.evalJs(`({ pwn: window.__pwn ?? null, bad: document.querySelectorAll('img[src^="http"],script:not([src]):not([type]),[onerror]').length, wide: document.documentElement.scrollWidth - innerWidth, text: document.querySelector('#ptab-c').textContent, pics: [...document.querySelectorAll('img[data-art]')].filter(e => e.src.startsWith('blob:')).length })`)
  assert.equal(v.pwn, null); assert.equal(v.bad, 0); assert.ok(v.wide <= 0, 'page ' + v.wide); assert.ok(v.text.length < 200); assert.ok(v.pics > 0, 'the pictures are shown')
  assert.deepEqual(asked.filter(u => u.includes('203.0.113.9')), [])
}))

test('a bot\'s name and its label with tags in them are words everywhere: details, hover card, Work, notices', opt, () => withPanel('bc-tags-', none, async p => {
  const X = (n: number) => `<img src=x onerror="window.__pwn=${n}">`, bots = madeBots(4).map((b, i) => ({ ...b, name: 'N' + i + X(i) })), [a, b, c, d] = bots.map(x => x.id), now = Date.now(), H = 3600000
  const s = snapOf(bots, { projects: [{ id: 'p', name: 'P' + X(10), groups: [{ id: 'g', name: 'G' + X(11) }] }], bots: { [a]: { project: 'p', group: 'g', label: 'L' + X(12) }, [b]: { project: 'p', group: 'g', label: 'L' + X(13) }, [c]: { project: 'p', role: 'manager' } } })
  const flow = (id: string, from: string, to: string, more: any = {}) => ({ id, a: from, b: to, kind: 1, time: now - H, title: 'T' + X(20), waiting: false, answered: 0, body: 'B' + X(21), ...more }), it = (bot: string, n: number, st: string, more: any = {}) => [bot, n, st, 'I' + X(22), st === 'needs_you' ? 'Q' + X(23) : '', 'tok', { events: [], links: [], prs: [], options: [], note: 'note' + X(24), updatedAt: now - H, createdAt: now - 2 * H, ...more }]
  Object.assign(s, { flows: [flow('f1', a, b, { waiting: true }), flow('f2', b, a, { kind: 3, re: 'f1' }), flow('f3', c, a), flow('f4', a, d, { inferred: true }), flow('f5', 'ME', a, { kind: 4 })], items: [it(a, 1, 'in_progress', { links: [{ id: 'w1', state: 'working', startedAt: now - H }] }), it(a, 2, 'needs_you'), it(b, 3, 'waiting'), it(a, 4, 'blocked')], warnings: [`${bots[0].name} #1 · Worker quiet for 30m`, X(25)], home: { [a]: 'tok-h', [b]: 'tok-i' }, ownerName: 'O' + X(26),
    workers: [[a, 1, 'W' + X(27), 'In progress', now - H, 'S' + X(28), null, '', 'w1'], [b, 3, 'W' + X(29), 'Completed', now - H, 'S' + X(30), now - 60000, '', 'w2'], [a, 9, 'W' + X(31), 'Failed', now - H, '', now - 60000, '', 'w3']], asks: [flow('q1', a, b), flow('q2', c, a), flow('q3', b, a, { settled: { how: 'reply', bot: b, at: now - 60000 } })] })
  await p.boot(s, { width: 1500, height: 950 }); await sleep(300); const bad: string[] = [], look = async (say: string) => { const v = await p.evalJs(`[window.__pwn ?? '', [...document.querySelectorAll('[onerror],img[src="x"]')].map(e => e.parentElement.className || e.parentElement.id).join()]`); if (v[0] !== '' || v[1]) bad.push(say + ': ' + v) }
  await look('the map'); let said = ''
  for (const id of [a, b, c, d]) {
    await p.evalJs(`openDetail('${id}', null); 0`); await sleep(250); await look('details of ' + id); await p.evalJs(`document.querySelectorAll('#detail [aria-expanded="false"]').forEach(e => e.click()); 0`); await sleep(250); await look('all rows of ' + id); said += await p.evalJs(`document.querySelector('#detail').textContent`)
    await p.evalJs(`closeDetail(); 0`); await sleep(300); await p.evalJs(`showPeek('${id}'); 0`).catch(() => {}); await p.hover(`#map .node[data-bot="${id}"]`).catch(() => {}); await sleep(500); await look('hover card of ' + id); await unhover(p)
  }
  for (const [x, y] of [[a, b], ['ME', a]]) { await p.evalJs(`openEdgeActivity({ key: '${[x, y].sort().join('|')}', a: '${x}', b: '${y}' }); 0`); await sleep(250); await look('line ' + x); await p.evalJs(`closeDetail(); 0`); await sleep(250) }
  await p.evalJs(`tabTo('now'); 0`); await sleep(250); await p.evalJs(`document.querySelectorAll('#now [aria-expanded="false"]').forEach(e => e.click()); 0`); await sleep(300); await look('Work'); await p.evalJs(`document.querySelector('#nt-more')?.click(); document.querySelector('#settings').click(); 0`); await sleep(200); await look('notices and settings')
  assert.deepEqual(bad, []); assert.match(said, /→ L<img[^>]*> · no reply/, 'who has not answered'); assert.match(said, /← L<img[^>]*> · /, 'who wrote')
}))
test('pictures: asked for once per version of the file, again when it changed; one that is broken becomes the bot\'s glyph', opt, () => withPanel('bc-pics-', none, async p => {
  const pic = (d: string) => ({ type: 'image/svg+xml', data: Buffer.from(d).toString('base64') }), good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9"/></svg>', raw = { projects: [{ id: 'a', name: 'A', icon: 'x' }, { id: 'b', name: 'B', icon: 'x' }], bots: { [madeId(0)]: { project: 'a' }, [madeId(1)]: { project: 'b' } } }
  const s = (rev: string) => snapOf(madeBots(2), raw, { rev, art: { 'icon-a': 1, 'icon-b': 1 } }), asks = () => p.evalJs(`__reqs.filter(r => r[0] === 'art').length`), read = `(async () => { await load(true) })()`
  await p.boot(s('one'), { width: 1200, art: { rev: 'one', art: { 'icon-a': pic(good), 'icon-b': pic('no picture') } } })
  for (let i = 0; i < 3; i++) await p.evalJs(read); assert.equal(await asks(), 1); await p.waitFor(`document.querySelector('.node[data-bot="${madeId(0)}"] img.bav')?.naturalWidth > 0`)
  await p.waitFor(`document.querySelector('.node[data-bot="${madeId(1)}"] svg.ico')`)
  await p.evalJs(`__snap = ${JSON.stringify(s('two'))}; __art = ${JSON.stringify({ rev: 'two', art: { 'icon-a': pic(good) } })}; 0`); await p.evalJs(read); await p.evalJs(read); assert.equal(await asks(), 2)
}))

test('a map saved by 0.15.x is not drawn in its old form; the page waits for the new one, keeps its place and shows it', opt, () => withPanel('bc-saved-', none, async p => {
  const bots = madeBots(10), raw = madeLayout(10, 2, true), s = snapOf(bots, raw), now = Date.now()
  await p.boot(s, { width: 1200 })
  // As 0.15.x left it: short names, places, no meta and no layout; and one of its last versions, with the meta of that time.
  const short = { bots: ['ONE', 'TWO'], places: { ONE: 'hub', TWO: 'docks' }, icons: { ONE: 'compass' }, flows: [], relations: [['ONE', 'TWO', 2, 'x']], items: [['ONE', 1, 'in_progress', 'Old', '', null, {}]], workers: [], unlinked: [], home: {}, chats: {}, panes: [], warnings: [], at: now - 6e4, savedAt: now - 6e4, savedSource: 'this Orca', v: 5 }
  const late = { ...short, v: 6, schema: 2, bots: ['a', 'b'], meta: { a: { id: 'a', name: 'ONE', display: 'One', project: 'old', group: 'coordination', place: 'hub', role: 'manager', folder: 'one', teamKey: 'one' }, b: { id: 'b', name: 'TWO', project: 'gone', group: 'docks' } }, places: { a: 'hub' } }
  for (const saved of [short, late, { v: 6 }, 'x']) {
    const ui = { v: 2, at: now - 6e4, tab: 'map', project: 'old', filter: 'open', selected: 'ONE', target: null, open: [], shown: [] }
    await p.boot(s, { width: 1200, stored: { lastSnapshot: saved, uiState: ui } })
    assert.deepEqual(await look(p, 'after ' + JSON.stringify(saved).slice(0, 30), bots.map(b => b.id)), ['all', 'harbor', 'meadow'])
  }
}))

const PIC = (d: string) => ({ type: 'image/svg+xml', data: Buffer.from(d).toString('base64') }), BOX = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 10"><rect width="30" height="10"/></svg>'
test('pictures are there at the next start without asking; a logo that is not there, or cannot be drawn, leaves the name', opt, () => withPanel('bc-kept-', none, async p => {
  const raw = { projects: [{ id: 'a', name: 'Alpha', icon: 'x', logo: { file: 'x', style: 'tint' } }, { id: 'b', name: 'Beta', logo: { file: 'x', style: 'tint' } }], bots: { [madeId(0)]: { project: 'a' }, [madeId(1)]: { project: 'b' } } }
  const s = (rev: string) => snapOf(madeBots(2), raw, { rev, art: { 'icon-a': 1, 'logo-a': 3, 'logo-b': 3 } }), asks = () => p.evalJs(`__reqs.filter(r => r[0] === 'art').length`), tabs = `[...document.querySelectorAll('.proj-tab')].map(e => e.querySelector('.logo-tint')?.style.maskImage.startsWith('url("blob:') || e.querySelector('.logo-lockup').textContent)`
  const art = (rev: string) => ({ rev, art: { 'icon-a': PIC(BOX), 'logo-a': PIC(BOX), 'logo-b': PIC(BOX.replace('</svg>', '<path')) } })
  await p.boot(s('one'), { art: art('one') }); await p.waitFor(`document.querySelector('.logo-tint')`); assert.deepEqual(await p.evalJs(tabs), ['All', true, 'Beta'])
  // The next start, from the saved map: no answer is needed.
  await p.boot(s('one'), { art: null, stored: { lastSnapshot: { ...s('one'), savedSource: 'test', savedAt: Date.now() } } })
  assert.deepEqual([await p.evalJs(tabs), await asks(), await p.evalJs(`document.querySelector('.node[data-bot="${madeId(0)}"] img.bav').src.slice(0, 5)`)], [['All', true, 'Beta'], 0, 'blob:'])
  // Another version: the names until they come; no answer at first, asked again with the next read.
  await p.boot(s('two'), { art: null }); assert.deepEqual(await p.evalJs(tabs), ['All', 'Alpha', 'Beta'])
  await p.evalJs(`(async () => { __art = ${JSON.stringify(art('two'))}; await load(true) })()`); await p.waitFor(`document.querySelector('.logo-tint')`); assert.deepEqual([await p.evalJs(tabs), await asks()], [['All', true, 'Beta'], 2])
}))

test('pictures of one\'s own for the AIs: drawn in the place and size of the plugin\'s marks when they come, in the text\'s colour when asked; one that cannot be drawn, or is taken away, leaves the plugin\'s', opt, () => withPanel('bc-marks-', none, async p => {
  const now = Date.now(), lim = (provider: string) => ({ provider, window: 'weekly', minutes: 10080, used: 20, left: 80, resetsAt: now + 864e5, at: now, stale: false })
  const usage = { v: 1, at: now, models: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, plans: {}, limits: ['claude', 'codex', 'antigravity'].map(lim), sources: {}, via: 'local' }
  const s = (rev: string, marks: any) => snapOf(madeBots(2), marks && { usage: { marks } }, { rev, art: { 'mark-claude': 1, 'mark-codex': 1, 'mark-gemini': 1 } })
  const marks = { claude: 'x', codex: { file: 'x', style: 'tint' }, gemini: 'x' }, art = { rev: 'one', art: { 'mark-claude': PIC(BOX), 'mark-codex': PIC(BOX), 'mark-gemini': PIC(BOX.replace('</svg>', '<path')) } }
  const seen = `[...document.querySelectorAll('#usage .u-ag-cell .ai-mark')].map(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return [e.tagName.toLowerCase(), e.tagName === 'IMG' ? e.naturalWidth > 0 : c.maskImage.startsWith('url("blob:') && c.backgroundColor === getComputedStyle(document.body).color, Math.round(r.width), Math.round(r.height)] })`, ours = ['svg', false, 11, 11]
  const at = () => p.evalJs(`[...document.querySelectorAll('#usage .u-ag-cell .ai-mark')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)] })`), next = async (v: any, a: any) => p.evalJs(`(async () => { __snap = ${JSON.stringify(v)}; __art = ${JSON.stringify(a)}; await load(true) })()`)
  await p.boot(s('none', null), { art: null, usage }); await p.waitFor(`document.querySelectorAll('#usage .u-ag-cell .ai-mark').length >= 3`); assert.deepEqual(await p.evalJs(seen), [ours, ours, ours]); const places = await at()
  await next(s('one', marks), art); await p.waitFor(`document.querySelector('#usage img.ai-mark')?.naturalWidth > 0`)
  assert.deepEqual(await p.evalJs(seen), [['img', true, 11, 11], ['span', true, 11, 11], ours]); assert.deepEqual(await at(), places, 'nothing moved')
  await next(s('two', null), { rev: 'two', art: {} }); await p.waitFor(`!document.querySelector('#usage img.ai-mark')`); assert.deepEqual(await p.evalJs(seen), [ours, ours, ours])
}))

test('work of bots that have a page of their own is on that page only, and a decision waiting there is told on the others', opt, () => withPanel('bc-own-', none, async p => {
  const bots = madeBots(6), raw = (loose: number[]) => ({ projects: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }], bots: Object.fromEntries(bots.flatMap((b, i) => loose.includes(i) ? [] : [[b.id, { project: i % 2 ? 'a' : 'b' }]])) })
  const seen = `[projectScope(st, 'a').taskCounts.decisions, projectScope(st, 'shared').taskCounts.decisions, otherProjects('a').filter(x => x.waiting).map(x => x.id + x.waiting).join()]`
  await p.boot(snapOf(bots, raw([0, 2, 4]))); assert.deepEqual(await pagesOf(p), ['all', 'a', 'b']) // with All, they stand there
  await p.evalJs(`useMapPrefs({ allTab: 'off' }); 0`); await p.rest(); assert.deepEqual([await pagesOf(p), await p.evalJs(seen)], [['a', 'b', 'shared'], [0, 1, 'shared1']])
  await p.evalJs(`tabTo('now'); 0`); assert.match(await p.evalJs(`document.querySelector('.scope-bar').textContent`), /1 decision waiting in No project/)
  await p.boot(snapOf(bots, raw([0]))); assert.deepEqual([await pagesOf(p), await p.evalJs(seen)], [['all', 'a', 'b'], [1, 1, '']], 'one seen beside every project is in each list, as before')
}))

test('without a layout nobody is in a circle: no group name, no circle to point at', opt, () => withPanel('bc-bunch-', none, async p => {
  await p.boot(snapOf(madeBots(10), null))
  assert.deepEqual(await p.evalJs(`[document.querySelectorAll('#map .gl').length, botControlMap.state.groups.length]`), [0, 0])
}))

test('a third bot without a project: all three cards are made anew for their own page, and back again', opt, () => withPanel('bc-third-', none, async p => {
  const raw = { projects: [{ id: 'a', name: 'Alpha' }], bots: { [madeId(0)]: { project: 'a' } } }, looks = `[...map.querySelectorAll('.c3')].filter(e => e.firstElementChild.dataset.bot !== 'ME' && e.firstElementChild.dataset.bot !== '${madeId(0)}').map(e => [e.classList.contains('of-rest'), !!e.querySelector('.shared-tag')])`
  const show = async (n: number) => { await p.evalJs(`(async () => { window.__snap = ${JSON.stringify(snapOf(madeBots(n), raw))}; await load(true) })()`); await p.rest(); return p.evalJs(looks) }
  await p.boot(snapOf(madeBots(3), raw)); assert.deepEqual(await p.evalJs(looks), [[false, true], [false, true]])
  assert.deepEqual(await show(4), [[true, false], [true, false], [true, false]]); assert.deepEqual(await show(3), [[false, true], [false, true]])
}))

test('a row of tabs scrolled by hand stays there while news comes, and lines up again for another project', opt, () => withPanel('bc-row-', none, async p => {
  const raw = { projects: ['Harbor office', 'Meadow garden', 'Quarry works', 'Orchard house'].map((name, i) => ({ id: 'p' + i, name })), bots: Object.fromEntries(madeBots(4).map((b, i) => [b.id, { project: 'p' + i }])) }
  await p.boot(snapOf(madeBots(4), raw), { width: 340, height: 800 }); const at = `Math.round(document.querySelector('.proj-tabs').scrollLeft)`
  await p.evalJs(`document.querySelector('.proj-tabs').scrollLeft = 120; 0`); const was = await p.evalJs(at); assert.ok(was > 50); await p.evalJs(`(async () => { render(); await load(true); render() })()`); assert.equal(await p.evalJs(at), was)
  await p.evalJs(`projectTo('p3'); 0`); assert.ok(await p.evalJs(at) > was); await p.evalJs(`projectTo('p0'); 0`); assert.equal(await p.evalJs(at), 0)
}))

test('each icon name draws a picture of its own, and the map says from the start which project it shows', opt, () => withPanel('bc-icons-', none, async p => {
  const names = await (async () => { await p.boot(snapOf(madeBots(1), null)); return p.evalJs('Object.keys(ICONS)') })(), bots = names.map((n: string, i: number) => ({ id: 'i' + i, name: n }))
  const raw = { projects: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }], bots: Object.fromEntries(names.map((n: string, i: number) => ['i' + i, { project: 'b', icon: n }])) }
  await p.boot(snapOf(bots, raw), { stored: { uiState: { v: 2, at: Date.now(), tab: 'map', project: 'b', filter: 'open', open: [], shown: [] } } })
  const drawn = await p.evalJs(`[...map.querySelectorAll('.node:not(.me) .face svg.ico')].map(e => e.innerHTML)`)
  assert.ok(names.length > 20); assert.equal(drawn.length, names.length); assert.equal(new Set(drawn).size, names.length)
  assert.deepEqual(await p.evalJs(`[ui.project, map.getAttribute('aria-label')]`), ['b', 'Beta bot map'])
}))

test('only shared bots and no project: the map says nothing is missing; their words go by their role; the letter in the circle follows the name', opt, () => withPanel('bc-pair-', none, async p => {
  const raw = { bots: Object.fromEntries(['manager', 'ops', 'member'].map((role, i) => [madeId(i), { project: 'shared', role }])) }
  await p.boot(snapOf(madeBots(2), raw)); assert.equal(await p.evalJs(`map.classList.contains('map-empty') || map.querySelector('.map-none')?.textContent || ''`), '')
  await p.boot(snapOf(madeBots(3), raw)); assert.deepEqual(await p.evalJs(`data.bots.map(family)`), ['Shared · Admin', 'Shared · Ops', 'Shared'])
  await p.evalJs(`__live({ ownerName: 'Mina' }); 0`); await p.waitFor(`map.querySelector('.me-t b').textContent === 'Mina'`); assert.equal(await p.evalJs(`map.querySelector('.me .av em').textContent`), 'M')
}))

test('a logo whose file does not tell its shape is measured, not stretched', opt, () => withPanel('bc-shape-', none, async p => {
  const raw = { projects: [{ id: 'a', name: 'Alpha', logo: { file: 'x', style: 'tint' } }], bots: { [madeId(0)]: { project: 'a' } } }, s = snapOf(madeBots(1), raw, { rev: 'one', art: { 'logo-a': 0 } })
  const size = `(() => { const r = document.querySelector('.logo-tint').getBoundingClientRect(); return +(r.width / r.height).toFixed(1) })()`
  await p.boot(s, { art: { rev: 'one', art: { 'logo-a': PIC('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><rect width="60" height="30"/></svg>') } } }); await p.waitFor(`document.querySelector('.logo-tint')`); assert.equal(await p.evalJs(size), 2)
  await p.boot(s, { art: null }); assert.equal(await p.evalJs(size), 2, 'at the next start too')
}))
