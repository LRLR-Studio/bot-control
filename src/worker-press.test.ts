// Owner and hover controls belong to the map, available from 640 px.
// 0.15.7: every worker a person can press in the panel asks for that worker (openWorker with its id), running or ended, by mouse
// and Enter; what the toast says follows the answer; and no row of the open hover card moves under a resting pointer.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const M = 60000, DEV = 'id-harbor-boat', opt = { skip: !hasChrome, timeout: 90000 }
const FACE = `#map .node[data-bot="${DEV}"] .face`, ROW = (id: string) => `#peek .pk-btn[data-k="worker ${id}"]`
type R = [string, 'run' | 'done' | 'fail' | 'hold']
const BASE: R[] = [['wR0', 'run'], ['wR1', 'run'], ['wH', 'hold'], ['wF', 'fail'], ['wD', 'done']]
function snap(now: number, rows: R[] = BASE) {
  const s: any = team(now); s.chats[DEV] = [['tok-A', 'Chat A', false, now - M]]; s.busyChats = { [DEV]: ['tok-A'] }
  for (const [id, k] of rows) {
    const n = 610 + [...'wR0wR1wHwFwDwN'.matchAll(/w[A-Z]\d?/g)].map(m => m[0]).indexOf(id), live = k === 'run' || k === 'hold', at = now - (id === 'wN' ? 1 : 20) * M, end = live ? null : now - 9 * M
    const it: any = item(DEV, n, 'in_progress', 'Item ' + n, { updatedAt: now, links: [{ id, startedAt: at, settledAt: end, state: live ? 'working' : k === 'fail' ? 'failed' : 'completed' }] }); it[5] = 'tok-A'; s.items.push(it)
    const r: any[] = [DEV, n, 'Task ' + id, live ? 'In progress' : k === 'fail' ? 'Failed' : 'Completed', at, '', end, live ? '' : 'ended', id]; if (k === 'hold') r.push({ wait: now - 3 * M }); s.workers.push(r)
  }
  return s
}
const live = (p: any, s: any) => p.evalJs(`__live(${JSON.stringify({ busyChats: s.busyChats, items: s.items, workers: s.workers })});0`)
const answer = (p: any, r: any) => p.evalJs(`{ window.__was ||= orca.plugin.request; orca.plugin.request = async (n, a, o) => { const r = await __was(n, a, o); return n === 'openWorker' ? ${JSON.stringify(r)} : r } } 0`)
const asked = (p: any) => p.evalJs(`__reqs.filter(r => /^open/.test(r[0])).map(r => r[0] + ' ' + (r[1].id || '')).join()`)
const toast = (p: any) => p.evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`)
const tops = (p: any) => p.evalJs(`Object.fromEntries([...document.querySelectorAll('#peek [data-k]')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return [e.dataset.k, [b.left, b.top, b.width, b.height].map(v => +v.toFixed(2)).join()] }))`)
const open = async (p: any, s: any) => {
  await p.mouse('mouseMoved', 3, 3); await sleep(500); await live(p, s); await sleep(80); await p.evalJs(`document.getElementById('toast').hidden = true; __reqs.length = 0; 0`)
  await p.hover(FACE); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(300)
}

for (const [w, h] of [[1600, 1100], [900, 800], [640, 900]]) test('worker press, ' + w + ': a worker that starts, ends or leaves just before the press moves no row; the pressed one opens; the new one shows after', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-wpress-' + w + '-')
  try {
    {
      await p.boot(snap(now), { width: w, height: h }); await answer(p, { ok: true, kind: 'chat', where: 'here' })
      for (const [name, rows] of [
        ['one starts', [['wN', 'run'], ...BASE]], ['one starts, the first ends', [['wN', 'run'], ['wR0', 'done'], ...BASE.slice(1)]], ['the first is gone', BASE.slice(1)]
      ] as [string, R[]][]) for (const [id, by] of [['wR0', '0.1s'], ['wR1', 'during'], ['wR1', '0.4s'], ['wD', '0.1s']]) {
        const at = [w, name, id, by].join(', ')
        await open(p, snap(now)); await p.evalJs(`document.querySelector('${ROW(id).replace(/'/g, "\\'")}').scrollIntoView({ block: 'nearest' }); 0`)
        const [x, y] = await p.hover(ROW(id)); await sleep(60); const was = await tops(p)
        if (by !== 'during') { await live(p, snap(now, rows)); await live(p, snap(now, rows)) }
        assert.deepEqual(await tops(p), was, at + ': a row moved')
        await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); if (by === 'during') await live(p, snap(now, rows))
        await sleep(by === '0.4s' ? 400 : 100); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(150)
        assert.equal(await asked(p), 'openWorker ' + id, at)
      }
      // While it rests there the words go on, and the heading says one is new; away and back, the card is as new.
      await open(p, snap(now)); await p.hover(ROW('wR1')); await sleep(60); await live(p, snap(now, [['wN', 'run'], ['wR0', 'fail'], ['wR1', 'hold'], ...BASE.slice(2)])); await sleep(60)
      const said = await p.evalJs(`[${['wR0', 'wR1'].map(i => `document.querySelector('${ROW(i)} .pk-wk-st').textContent`).join()}, document.querySelector('#peek .pk-rel-heads>span:last-child,#peek .pk-sec-lbl>span:last-child').textContent, !!document.querySelector('${ROW('wN')}')]`)
      assert.equal(said[0], 'Failed'); assert.match(said[1], /^Waiting/); assert.match(said[2], /· 1 new$/); assert.equal(said[3], false)
      const f = await p.at(FACE); await p.mouse('mouseMoved', f[0], f[1]); await sleep(250)
      assert.equal(await p.evalJs(`!!document.querySelector('${ROW('wN')}') && !/ new$/.test(document.querySelector('#peek .pk-rel-heads>span:last-child,#peek .pk-sec-lbl>span:last-child').textContent)`), true, w + ': shown once the pointer left')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('worker press: hover card, bot card, details and map ask for the same worker, by mouse and Enter; ended ones too', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-wplaces-')
  try {
    await p.boot(snap(now), { width: 1600, height: 1100 }); await answer(p, { ok: true, kind: 'chat', where: 'here' })
    for (const [id] of BASE) {
      await open(p, snap(now)); await p.evalJs(`document.querySelector('${ROW(id)}').focus(); 0`); await p.key('Enter'); await sleep(150)
      assert.equal(await asked(p), 'openWorker ' + id, 'Enter ' + id); assert.equal(await toast(p), 'Opened “Task ' + id + '”')
    }
    const clear = () => p.evalJs('__reqs.length = 0; 0')
    await p.mouse('mouseMoved', 3, 3); await sleep(500); await clear()
    await p.evalJs(`document.querySelector('#map .node[data-bot="${DEV}"] [data-act="worker"]').click(); 0`); await sleep(100); assert.match(await asked(p), /^openWorker w/, 'N Workers')
    if (await p.evalJs(`!!document.querySelector('.gwk[data-act]')`)) { await clear(); const id = await p.evalJs(`(() => { const e = document.querySelector('.gwk[data-act]'); e.click(); return e.dataset.id })()`); await sleep(100); assert.equal(await asked(p), 'openWorker ' + id, 'map card') }
    await p.evalJs(`openDetail('${DEV}'); 0`); await sleep(700)
    const activity = '#detail .s-activity .fold'
    assert.equal(await p.evalJs(`document.querySelector('${activity}').ariaExpanded`), 'false')
    await p.evalJs(`document.querySelector('${activity}').scrollIntoView({block:'center'});0`)
    await p.press(activity)
    await p.waitFor(`document.querySelector('${activity}').ariaExpanded === 'true'`)
    for (let i = 0; i < 3; i++) await p.evalJs(`[...document.querySelectorAll('#detail button')].filter(b => /^Show \\d+ more|^Show more/.test(b.textContent.trim())).forEach(b => b.click()); 0`), await sleep(350)
    const rows = await p.evalJs(`[...document.querySelectorAll('#detail .drow[data-act="worker"]')].map(e => 'worker ' + e.dataset.id)`)
    assert.deepEqual([...rows].sort(), BASE.map(([id]) => 'worker ' + id).sort(), 'details: worker rows')
    for (const by of ['mouse', 'Enter']) { await clear(); const sel = '#detail .drow[data-id="wD"]'
      if (by === 'mouse') { await p.evalJs(`document.querySelector('${sel}').scrollIntoView({ block: 'center' }); 0`); await p.click(...(await p.at(sel) as [number, number])) } else { await p.evalJs(`document.querySelector('${sel}').focus(); 0`); await p.key('Enter') }
      await sleep(150); assert.equal(await asked(p), 'openWorker wD', 'details, ' + by)
      assert.deepEqual(await p.evalJs(`__reqs.filter(r=>r[0]==='openWorker').map(r=>r[1])`), [{id:'wD',bot:DEV,number:614}], by) }
    // an open item of the details names its workers: each is a button of the same height as before
    await p.evalJs(`document.querySelector('#detail li[data-key="i:${DEV}#610"] > .drow').click(); 0`); await sleep(400); await clear()
    const line = await p.evalJs(`(() => { const e = document.querySelector('#detail .wk-b'); const h = e.offsetHeight; e.click(); return [h, e.dataset.id] })()`); await sleep(100)
    assert.deepEqual(line, [18, 'wR0']); assert.equal(await asked(p), 'openWorker wR0')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('worker press: the toast says what happened', opt, async () => {
  const now = Date.now(), p = await openPanel('bc-wsaid-')
  try {
    await p.boot(snap(now), { width: 900, height: 900 })
    for (const [r, want] of [
      [{ ok: true, kind: 'chat', where: 'here', folder: 'Otter' }, 'Opened “Task wR0”'],
      [{ ok: true, kind: 'behind', where: 'here', folder: 'Otter' }, 'Opened the Otter folder. “Task wR0” is in another tab there.'],
      [{ ok: true, kind: 'folder', where: 'remote', name: 'Den Desktop', folder: 'Otter' }, 'Opened the Otter folder on Den Desktop. Look for “Task wR0” in its tabs.'],
      [{ ok: true, kind: 'asked', where: 'here' }, 'Asked Orca to open “Task wR0”. Not confirmed yet.'],
      [{ ok: true, kind: 'item', why: 'closed', where: 'here', bot: DEV, number: 610 }, /^The tab of “Task wR0” is closed, so .+ #610 opened instead$/],
      [{ ok: false, why: 'gone' }, 'Orca no longer has the chat or folder of “Task wR0”, and it has no item to open.'],
      [{ ok: false }, 'The worker could not be opened.']
    ] as [any, any][]) {
      await answer(p, r); await p.evalJs(`openWorker(document.createElement('button'), 'wR0', '${DEV}', 610); 0`); await sleep(60)
      const got = await toast(p); if (want instanceof RegExp) assert.match(got, want); else assert.equal(got, want)
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})
