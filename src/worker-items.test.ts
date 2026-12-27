// One worker linked to several items: every view says the same about each of them. The relation is worked out
// once, in state.js (linkWorkers); the panel and the browser view only read it.
import { assert, test } from 'orca/testing'
import './state.js'
import { createWebView } from './web.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const S = (globalThis as any).BotState, H = 3600000
// Worker w1 (its row names #601) works on 601, 602 and 603 of Boat Repairs and on #610 of Pier Weigher. 604 has none.
function shared(now: number, state = 'working', status = 'In progress') {
  const snap = team(now), link = () => ({ id: 'w1', startedAt: now - H, settledAt: status === 'In progress' ? null : now - H / 2, state })
  snap.items = [...[602, 603, 601].map(n => item('id-harbor-boat', n, 'in_progress', 'Part ' + n, { links: [link()], updatedAt: now })),
    item('id-harbor-boat', 604, 'in_progress', 'Alone', { updatedAt: now }), item('id-harbor-cargo', 610, 'in_progress', 'Other bot', { links: [link()], updatedAt: now })]
  snap.workers = [['id-harbor-boat', 601, 'Build it', status, now - H, '', status === 'In progress' ? null : now - H / 2, 'ended', 'w1']]
  return snap
}

test('a worker row lists every item it works on, its own first; each item lists the worker', () => {
  const now = Date.now(), s = S.deriveState(shared(now), now, [])
  assert.equal(s.active.length, 1)
  assert.deepEqual(s.active[0].items.map((i: any) => i.number), [601, 602, 603, 610])
  for (const n of [601, 602, 603]) assert.deepEqual(s.tasks.find((t: any) => t.number === n).live.map((w: any) => w.key), ['w:w1'], '#' + n)
  assert.deepEqual(s.tasks.find((t: any) => t.number === 604).live, [])
  // Another bot's item shows it too, said to be the starter's.
  assert.deepEqual(s.tasks.find((t: any) => t.number === 610).live.map((w: any) => [w.id, w.by]), [['w1', 'id-harbor-boat']])
  assert.equal(s.byBot['id-harbor-boat'].active.workers, 1)
  assert.equal(s.byBot['id-harbor-cargo'].active, null)
})

test('what is newest about a worker holds on every item it is linked to, also where the link is behind', () => {
  // w1 finished, but the links still say failed; w0 failed earlier on #602 only, so w1 took over there.
  const now = Date.now(), snap = shared(now, 'failed', 'Completed')
  snap.items[0][6].links.push({ id: 'w0', startedAt: now - 3 * H, settledAt: now - 2 * H, state: 'failed' })
  snap.workers.push(['id-harbor-boat', 602, 'First try', 'Failed', now - 3 * H, '', now - 2 * H, 'ended', 'w0'])
  const s = S.deriveState(snap, now, [])
  for (const n of [601, 602, 603]) assert.equal(s.tasks.find((t: any) => t.number === n).runs.find((r: any) => r.id === 'w1').status, 'Completed', '#' + n)
  assert.equal(s.tasks.find((t: any) => t.number === 602).runs.find((r: any) => r.id === 'w0').status, 'Handed on')
  assert.equal(s.byBot['id-harbor-boat'].counts.attention, 0)
})

test('details, hover card, map card, Work and the strip agree on a worker with three items, in Orca and in the browser view', { skip: !hasChrome && 'Chrome not installed' }, async () => {
  const p = await openPanel('bc-worker-items-')
  try {
    const now = Date.now(), snap = shared(now)
    for (const [where, given] of Object.entries({ orca: snap, web: createWebView().reply('snapshot', snap) })) {
      await p.boot(given)
      const node = '#map .node[data-bot="id-harbor-boat"]'
      assert.match(await p.evalJs(`document.querySelector('${node} .cr3').textContent`), /1 Worker(?!s)/, where + ' card')
      assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#work-strip .ws-chip')].map(c => c.dataset.number + (c.querySelector('.s-running') ? ' running' : '')).sort()`), ['601 running', '602 running', '603 running'], where + ' strip')
      await p.hover(node + ' .face'); await p.waitFor(`document.getElementById('peek')?.hidden === false`)
      const peek = await p.evalJs(`[...document.querySelectorAll('#peek li')].map(l => l.innerText.replace(/\\s+/g, ' '))`)
      assert.equal(peek.filter((t: string) => t.includes('Build it')).length, 1, where + ': the hover card shows the worker once')
      for (const n of [601, 602, 603]) assert.ok(peek.some((t: string) => t.includes('#' + n + ' Part') && t.includes('Running')), where + ' hover #' + n + ': ' + peek.join(' / '))
      assert.ok(peek.some((t: string) => t.includes('#604') && t.includes('In progress')), where + ' hover #604')
      await p.mouse('mouseMoved', 4, 4); await p.waitFor(`document.getElementById('peek').hidden`)
      await p.press(node + ' .face'); await sleep(500)
      const now2 = await p.evalJs(`[...document.querySelectorAll('#detail .s-now [data-key^="i:"]')].map(l => l.innerText.replace(/\\s+/g, ' ')).sort()`)
      assert.equal(now2.length, 4)
      for (const t of now2) assert.ok(t.includes('#604') ? t.includes('no worker') : t.includes('Worker running'), where + ' details: ' + t)
      await p.press('#detail .x'); await p.press('#tab-now'); await sleep(300)
      assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#now .task[data-bot="id-harbor-boat"]')].map(l => l.dataset.number + ' ' + /k-(\\w+)/.exec(l.className)[1] + ' ' + (l.querySelector('.chip.shared')?.textContent || '')).filter(t => !t.startsWith('604')).sort()`),
        [601, 602, 603].map(n => n + ' running Worker shared with 2 items'), where + ' Work')
      assert.deepEqual(await p.evalJs('window.__errors'), [], where)
    }
  } finally { await p.close() }
})
