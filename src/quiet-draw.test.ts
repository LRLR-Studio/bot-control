// What nobody sees is not drawn: the Work list behind the Bots tab, a hidden panel, a circle the pointer already is on.
// And a renamed bot's card says its new name.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, item, live, team, unhover, withPanel } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'no Chrome' }, none = (e: string[]) => assert.deepEqual(e, []), now = Date.now(), DEV = 'id-harbor-boat', GIFT = 'id-harbor-gift'
const items = (n: number, title: string) => Array.from({ length: n }, (_, i) => item(DEV, i + 1, 'in_progress', title + ' ' + (i + 1), { updatedAt: now - i * 60000 }))
const COUNT = `(() => { window.D = { work: 0, state: 0, flash: 0 }; new MutationObserver(l => { if (l.some(m => m.target === nowEl)) D.work++; if (l.some(m => m.type === 'attributes' && /enter|changed|newrow|fresh/.test(m.target.className))) D.flash++ }).observe(nowEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  const f = BotState.deriveState; let s = window.botControlState; Object.defineProperty(window, 'botControlState', { configurable: true, get: () => s, set(v) { s = v; D.state++ } }); return 0 })()`

test('quiet: the Work list is drawn only while it shows, and opens without old news flashing', opt, () => withPanel('quiet-work-', none, async p => {
  await p.boot({ ...team(now), items: items(3, 'Task') }, { width: 1200, motion: true }); await goTab(p, 'harbor')
  await p.evalJs(`tabTo('now'); 0`); await sleep(400); await p.evalJs(`tabTo('map'); 0`); await sleep(400); await p.evalJs(COUNT)
  for (let i = 0; i < 5; i++) { await p.evalJs(live({ items: items(4 + i, 'Newer') })); await sleep(30) }
  assert.equal(await p.evalJs('D.work'), 0, 'not drawn behind the Bots tab'); assert.match(await p.evalJs(`document.querySelector('#sum-now').textContent`), /^8 open/, 'its count goes on')
  await p.evalJs(`tabTo('now'); 0`); await sleep(300); assert.deepEqual(await p.evalJs('[D.work, D.flash]'), [1, 0], 'drawn once as it opens, no row flashes')
  assert.equal(await p.evalJs(`nowEl.querySelectorAll('li.task').length > 0 && /Newer 1/.test(nowEl.textContent)`), true)
  await p.evalJs(live({ items: items(8, 'Newer').map((it, i) => i ? it : item(DEV, 1, 'waiting', 'Newer 1', { updatedAt: Date.now() })) })); await sleep(60); assert.ok(await p.evalJs('D.flash') > 0, 'while it shows, news flashes as before')
}))

test('quiet: a hidden panel takes news in and draws it when it shows', opt, () => withPanel('quiet-hidden-', none, async p => {
  await p.boot({ ...team(now), items: items(3, 'Task') }, { width: 1200, motion: true }); await p.evalJs(COUNT)
  await p.evalJs(`document.documentElement.style.display = 'none'; 0`); await sleep(200); await p.evalJs('D.state = 0; __hold = 1; 0')
  for (let i = 0; i < 5; i++) await p.evalJs(live({ items: items(4 + i, 'Newer'), busy: [DEV] }))
  assert.equal(await p.evalJs('D.state'), 0, 'nothing is worked out while hidden')
  // The first look on return already has it, before any new full read.
  const back = await p.evalJs(`(async () => { const ask = orca.plugin.request; orca.plugin.request = n => n === 'snapshot' ? new Promise(() => {}) : ask(n); document.documentElement.style.display = ''; await new Promise(r => setTimeout(r, 150)); return [botControlState.activeBots.join(), map.querySelector('.node[data-bot="${DEV}"]').classList.contains('active'), document.querySelector('#sum-now').textContent] })()`)
  assert.deepEqual(back.slice(0, 2), [DEV, true]); assert.match(back[2], /^8 open/)
}))

test('quiet: shown again after a long while it does not say Live before the worker has said so', opt, () => withPanel('quiet-away-', none, async p => {
  await p.boot(team(now), { width: 1200 }); const says = () => p.evalJs(`document.querySelector('#live .lv').textContent`); assert.equal(await says(), 'Live')
  // The worker does not answer yet. s: for how long it was hidden.
  const back = async (s: number) => { await p.evalJs(`document.documentElement.style.display = 'none'; 0`); await sleep(150); await p.evalJs(`(() => { hiddenAt -= ${s * 1000}; const ask = window.__ask ??= orca.plugin.request; orca.plugin.request = (n, ...a) => n === 'snapshot' || n === 'status' ? new Promise(() => {}) : ask(n, ...a); document.documentElement.style.display = ''; return 0 })()`); await sleep(150); return says() }
  assert.equal(await back(5), 'Live', 'for a moment: news came all the while'); await p.evalJs('loading = false; 0')
  assert.equal(await back(90), 'Checking…'); await p.evalJs(live({ mode: 'files', label: 'Live', busy: [DEV] })); assert.equal(await says(), 'Live', 'with the first news')
  // A browser page: its worker did not rest, and web.js says itself when the line is gone.
  await p.evalJs(`orca.web = {}; loading = false; 0`); assert.equal(await back(90), 'Live')
}))

test('quiet: the pointer moving inside one circle draws nothing again', opt, () => withPanel('quiet-circle-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900, motion: true }); await unhover(p)
  const key = (await p.map()).groups.find((g: any) => g.side === -1).key, [x, y] = await p.blank(key)
  await p.mouse('mouseMoved', x, y); await sleep(200); await p.rest(); const n = (await p.map()).frames
  for (let i = 0; i < 40; i++) await p.mouse('mouseMoved', x + (i % 2), y)
  await sleep(100); assert.equal((await p.map()).frames, n); assert.equal(await p.evalJs('map.style.cursor'), 'pointer')
  await p.mouse('mouseMoved', 3, 3); await sleep(200); assert.ok((await p.map()).frames > n, 'leaving it draws it as before')
}))

test('a renamed bot: its card says the new name, nothing else moves', opt, () => withPanel('quiet-name-', none, async p => {
  const s = team(now); await p.boot(s, { width: 1600, height: 900 }); await unhover(p)
  const at = () => p.evalJs(`botControlMap.state.cards.map(c => [c.id, c.x.toFixed(1), c.y.toFixed(1)].join())`), was = await at()
  const meta = { ...s.meta, [GIFT]: { ...s.meta[GIFT], display: 'Gift Two', name: 'HARBOR-GIFT-TWO' } }
  await p.evalJs(live({ meta })); await p.rest()
  assert.deepEqual(await p.evalJs(`(() => { const e = map.querySelector('.node[data-bot="${GIFT}"]'); return [e.querySelector('.name').textContent, e.querySelector('.face').title, e.querySelector('.face').getAttribute('aria-label').split(',')[0]] })()`), ['Gift Two', 'HARBOR-GIFT-TWO', 'Gift Two'])
  assert.deepEqual((await at()).filter((c: string, i: number) => c !== was[i] && !c.startsWith(GIFT)), [])
}))

test('live: a list of its own (unlinked, home, chats) is taken in, and a reload said while a read runs is done after it', opt, () => withPanel('quiet-reload-', none, async p => {
  await p.boot({ ...team(now), items: items(3, 'Task') }, { width: 1200, motion: true })
  const taken = await p.evalJs(`(() => { __live({ unlinked: [['d-x', '${DEV}', Date.now(), null]], home: { '${DEV}': 'tok-1' }, chats: { '${DEV}': [['tok-1', 'Talk', true, Date.now()]] } }); return [botControlState.loose.workers.map(w => w.id).join(), data.home['${DEV}'], data.chats['${DEV}'][0][1]] })()`)
  assert.deepEqual(taken, ['d-x', 'tok-1', 'Talk'])
  const r = await p.evalJs(`(async () => { const ask = orca.plugin.request; let n = 0, go; const gate = new Promise(r => go = r)
    orca.plugin.request = async (name, ...a) => { if (name !== 'snapshot') return ask(name, ...a); if (++n === 1) await gate; return ask(name, ...a) }
    load(); await 0; __live({ reload: true }); __live({ reload: true }); const during = n; go(); await new Promise(r => setTimeout(r, 400)); orca.plugin.request = ask; return [during, n] })()`)
  assert.deepEqual(r, [1, 2], 'one more read, after the one under way')
}))
