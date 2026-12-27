// A card under the pointer gets larger, and so do those it writes with: never away from the pointer, never over another card.
// With the details open beside the map the cards are small, so there it shows most.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'
const L = (globalThis as any).BotLayout

for (const [projects, width, open] of [[0, 1200, 1], [2, 1200, 1], [2, 1600, 1], [2, 2128, 1], [2, 2560, 1]]) test(`a card stays under the pointer ${width < 2098 ? 'as it gets larger' : 'and keeps its size'}, in its circle and off the others: ${projects} projects, ${width} px`, { skip: !hasChrome, timeout: 120000 }, () => withPanel('bc-hover-grow-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const bots = madeBots(12), l = L.read(madeLayout(12, projects, true)), s = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'g' })) as any, ids = bots.map(b => b.id), now = Date.now()
  s.flows = ids.slice(1, 9).map((b, i) => ({ id: 'g' + i, a: ids[0], b, kind: 2, time: now - (i + 1) * 6e4, title: 'Hello', waiting: false, inferred: false, answered: 0, body: '' }))
  await p.boot(s, { all: true, motion: true, width, height: 900 }); await p.rest()
  const sel = (id: string) => `#map .node[data-bot="${id}"]`, away = async () => { await p.mouse('mouseMoved', 2, 2); await sleep(220); await p.rest() }
  const boxes = () => p.evalJs(`Object.fromEntries([...document.querySelectorAll('#map .node[data-bot]')].filter(c => getComputedStyle(c).visibility !== 'hidden').map(c => { const r = c.getBoundingClientRect(); return [c.dataset.bot, [r.left, r.top, r.right, r.bottom]] }))`)
  const circles = () => p.evalJs(`(m => botControlMap.state.groups.map(g => [g.s[0] + m.left, g.s[1] + m.top, g.s[2]]))(map.getBoundingClientRect())`)
  await p.press(sel(ids[open]) + ' .face', 0, .5, .5); await sleep(700); await away()
  const jobs = () => p.evalJs(`[...document.querySelectorAll('#map .gwk.on')].filter(c => getComputedStyle(c).visibility !== 'hidden').map(c => { const r = c.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] })`) // running workers' cards: they stay where they are
  const work = await jobs(), rest = await boxes(), G = await circles(), out = (b: number[]) => Math.max(0, Math.min(...G.map((g: number[]) => Math.max(...[[0, 1], [2, 1], [0, 3], [2, 3]].map(([x, y]) => Math.hypot(b[x] - g[0], b[y] - g[1]))) - g[2])))
  const over = (a: number[], b: number[]) => Math.min(Math.min(a[2], b[2]) - Math.max(a[0], b[0]), Math.min(a[3], b[3]) - Math.max(a[1], b[1])); let grew = 0, seen = 0
  for (const id of ids) {
    if (id === ids[open] || !rest[id]) continue
    const [x0, y0, x1, y1] = rest[id]
    for (const [x, y] of [[x0 + 4, y0 + 4], [x1 - 4, y1 - 4]]) {
      if (await p.evalJs(`document.elementFromPoint(${x}, ${y})?.closest('.node')?.dataset.bot`) !== id) continue
      await p.mouse('mouseMoved', x - 1, y); await p.mouse('mouseMoved', x, y); await sleep(230)
      const is = await boxes(), b = is[id]; assert.equal(await p.evalJs(`document.elementFromPoint(${x}, ${y})?.closest('.node')?.dataset.bot + ' ' + hoverBot`), id + ' ' + id, 'the pointer is still on it'); seen++
      const r = rest[id]; assert.ok(b[0] < r[0] + .6 && b[1] < r[1] + .6 && b[2] > r[2] - .6 && b[3] > r[3] - .6, 'all of the place it had before: ' + [id, ...r, ...b]); grew = Math.max(grew, (b[2] - b[0]) / (r[2] - r[0]))
      for (const [i, k] of Object.keys(is).entries()) for (const j of Object.keys(is).slice(i + 1)) assert.ok(over(is[k], is[j]) <= Math.max(.6, over(rest[k], rest[j]) + .1), `${k} and ${j} lie on each other`)
      for (const w of work) assert.ok(over(b, w) <= Math.max(0, over(r, w)) + .3, `${id} covers more of a worker's card than at rest: ${over(r, w)} -> ${over(b, w)}`)
      if (out(rest[id]) < .5) assert.ok(out(b) < 1, 'in its circle: ' + out(b))
      await away()
    }
  }
  // From 2098 px the map keeps its size beside the details and cards are whole at rest: there none changes its size.
  assert.ok(work.length > 0 && seen > 12 && (width < 2098 ? grew > 1.03 : Math.abs(grew - 1) < .01), `${seen} looked at, the largest ${grew}`)
}))
