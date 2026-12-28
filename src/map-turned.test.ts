// On a turned map near and far groups lie over each other, so a card pointed at gets large enough to read over other cards.
// What it lies on is still pressed where it shows at rest: the press goes to the card under it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'
const L = (globalThis as any).BotLayout, READ = 7.8

for (const open of [null, 'bot-002']) test(`a card pointed at on a turned map can be read, and what it covers can be pressed${open ? ', beside open details' : ''}`, { skip: !hasChrome, timeout: 120000 }, () => withPanel('bc-turned-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const bots = madeBots(12), l = L.read(madeLayout(12, 2, true)), now = Date.now(), s = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 't' })) as any, ids = bots.map(b => b.id)
  s.busy = ids.slice(0, 6); s.workers = s.busy.flatMap((id: string, i: number) => Array.from({ length: i % 3 + 1 }, (_, k) => [id, 400 + k, 'Worker ' + k, 'In progress', now - 6e4, '', null, '', 'w-' + id + k]))
  s.flows = ids.slice(1, 9).map((b, i) => ({ id: 'g' + i, a: ids[0], b, kind: 2, time: now - (i + 1) * 6e4, title: 'Hello', waiting: false, inferred: false, answered: 0, body: '' }))
  await p.boot(s, { all: true, motion: true, width: 1600, height: 900 }); await p.rest()
  const first = async () => { await p.evalJs(open ? `openDetail('${open}', null); 0` : 'closeDetail(); 0'); await sleep(450); await p.rest() }, away = async () => { await p.mouse('mouseMoved', 2, 2); await sleep(200); await p.rest() }
  if (open) await first(); for (let i = 0; i < 4; i++) { await p.evalJs('botMap.step(1, 0); 0'); await sleep(80) } await sleep(300); await away()
  // Every bot's whole card: its box, how high its name is, its group; and what one presses at a spot.
  const boxes = () => p.evalJs(`Object.fromEntries([...document.querySelectorAll('#map .node[data-bot]')].filter(n => getComputedStyle(n).visibility !== 'hidden').map(n => { const r = n.getBoundingClientRect(), s = botControlMap.state, c = s.cards.find(c => c.id === n.dataset.bot), g = s.groups.find(g => g.key === c.zone); return [c.id, { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom, name: c.step ? null : 14 * c.k, zone: c.zone, r: g?.s[2] }] }))`)
  const on = (b: any, x: number, y: number) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1, over = (x: number, y: number) => p.evalJs(`document.elementFromPoint(${x}, ${y})?.closest('.node')?.dataset.bot || null`)
  const rest = await boxes(); let grew = 0, pressed = 0
  for (const id of ids) {
    const r = rest[id]; if (!r || r.name === null || r.name >= READ) continue
    let at: number[] | null = null; for (const [u, v] of [[.5, .5], [.1, .2], [.9, .8], [.1, .8], [.9, .2]]) { const x = r.x0 + (r.x1 - r.x0) * u, y = r.y0 + (r.y1 - r.y0) * v; if (await over(x, y) === id) { at = [x, y]; break } } if (!at) continue // behind others
    const point = async () => { await p.mouse('mouseMoved', at![0] - 1, at![1]); await p.mouse('mouseMoved', at![0], at![1]); await sleep(260); await p.rest() }; await point(); const is = await boxes(), b = is[id]; assert.equal(await over(at[0], at[1]), id, 'the pointer is still on it')
    const full = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) > b.r * 1.6 // only its own circle holds it back
    assert.ok(b.name > READ - .05 || full, `${id}: ${b.name} px`); if (b.name > r.name + .5) grew++
    for (const k of Object.keys(is)) {
      if (k === 'ME') continue; const q = is[k], x0 = Math.max(b.x0, q.x0), x1 = Math.min(b.x1, q.x1), y0 = Math.max(b.y0, q.y0), y1 = Math.min(b.y1, q.y1); if (x1 - x0 < 4 || y1 - y0 < 4) continue
      const spot = [[.5, .5], [.1, .1], [.9, .9], [.1, .9], [.9, .1]].map(([u, v]) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v]).find(([x, y]) => !on(r, x, y) && !Object.keys(is).some(o => o !== k && o !== id && on(is[o], x, y))); if (!spot) continue
      await p.mouse('mouseMoved', spot[0], spot[1]); await sleep(40); if (await p.evalJs(`!!document.elementFromPoint(${spot[0]}, ${spot[1]})?.closest('.gwk,.node button:not(.face)')`)) { await away(); await point(); continue } // a worker's card lies there, or a worker's name on the card
      await p.click(spot[0], spot[1]); await sleep(60); assert.equal(await p.evalJs('ui.selected'), k, `${k} under ${id}`); pressed++; await first(); await away(); await point()
    }
    await away()
  }
  assert.ok(grew > 1 && pressed > 0, `${grew} grew, ${pressed} pressed`)
}))

// What is told of a card (its box, its name, its circle), and a spot where the large card of one lies on another that it does not touch at rest.
const CARDS = `Object.fromEntries([...document.querySelectorAll('#map .node[data-bot]')].filter(n => getComputedStyle(n).visibility !== 'hidden').map(n => { const r = n.getBoundingClientRect(), c = botControlMap.state.cards.find(c => c.id === n.dataset.bot); return [c.id, { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom, name: c.step ? null : 14 * c.k, zone: c.zone }] }))`
const inside = (b: any, x: number, y: number, m = 0) => x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m
const turned = (name: string, what: { bots: number, projects: number, steps: number }, f: (p: any, ids: string[], t: any) => Promise<void>) => test(name, { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-turned2-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const bots = madeBots(what.bots), l = L.read(madeLayout(what.bots, what.projects, true)), s = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'u' })) as any, ids = bots.map(b => b.id); s.workers = []; s.busy = []
  await p.boot(s, { all: true, motion: true, width: 1600, height: 900 }); await p.rest(); await p.mouse('mouseMoved', 2, 2)
  for (let i = 0; i < what.steps; i++) { await p.evalJs('botMap.step(1, 0); 0'); await sleep(80) } await sleep(300); await p.rest()
  const over = (x: number, y: number) => p.evalJs(`document.elementFromPoint(${x}, ${y})?.closest('.node')?.dataset.bot || null`), cards = () => p.evalJs(CARDS)
  const point = async (id: string, b: any) => { for (const [u, v] of [[.5, .5], [.1, .2], [.9, .8], [.1, .8], [.9, .2]]) { const x = b.x0 + (b.x1 - b.x0) * u, y = b.y0 + (b.y1 - b.y0) * v; if (await over(x, y) !== id) continue; await p.mouse('mouseMoved', x - 1, y); await p.mouse('mouseMoved', x, y); await sleep(260); await p.rest(); return [x, y] } return null }
  // The first bot that, pointed at, lies on another: [bot, the one under it, x, y]. It is pointed at then.
  const covered = async () => { const rest = await cards(); for (const id of ids) { if (!rest[id]?.name || !await point(id, rest[id])) continue; const b = (await cards())[id]
    for (const k of ids) { const q = rest[k]; if (k === id || !q) continue; const x0 = Math.max(b.x0, q.x0), x1 = Math.min(b.x1, q.x1), y0 = Math.max(b.y0, q.y0), y1 = Math.min(b.y1, q.y1); if (x1 - x0 < 6 || y1 - y0 < 6) continue
      for (const [u, v] of [[.5, .5], [.2, .2], [.8, .8], [.2, .8], [.8, .2]]) { const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v; if (!inside(rest[id], x, y, 1) && !ids.some(o => o !== k && o !== id && rest[o] && inside(rest[o], x, y, 1)) && await over(x, y) === id) return [id, k, x, y] } } } throw Error('no card lies on another') }
  await f(p, ids, { over, cards, point, covered })
}))

turned('a card that lets the pointer through can be pressed again when the pointer left the map, and in the list', { bots: 12, projects: 2, steps: 4 }, async (p, _ids, t) => {
  const none = () => p.evalJs(`[...document.querySelectorAll('#map .c3')].filter(e => getComputedStyle(e).pointerEvents === 'none').map(e => e.querySelector('.node').dataset.bot)`)
  const [id, , x, y] = await t.covered(); await p.mouse('mouseMoved', x, y); assert.deepEqual(await none(), [id], 'it lets the pointer through')
  await p.evalJs(`map.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); 0`); assert.deepEqual(await none(), [], 'the pointer left the map')
  await p.mouse('mouseMoved', 2, 2); await sleep(300); await p.rest(); const [who, , x2, y2] = await t.covered(); await p.mouse('mouseMoved', x2, y2); assert.deepEqual(await none(), [who])
  await p.size(600, 900); await p.waitFor('botControlMap.list'); await sleep(200); assert.deepEqual(await none(), [], 'the list')
  const [a, b] = await p.evalJs(`(() => { const e = document.querySelector('#bot-list [data-row="${who}"] .bl-actions [data-act=bot]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`); await p.click(a, b); assert.equal(await p.evalJs('ui.selected'), who, 'pressed in the list')
})

turned('where a card lies on another, one single move lights up the one that a press there opens', { bots: 12, projects: 2, steps: 4 }, async (p, _ids, t) => {
  const [id, under, x, y] = await t.covered(); assert.equal(await p.evalJs('hoverBot'), id); await p.mouse('mouseMoved', x, y); assert.equal(await p.evalJs('hoverBot'), under, 'at once')
  for (let i = 0; i < 12; i++) { await sleep(50); assert.deepEqual([await t.over(x, y), await p.evalJs('hoverBot')], [under, under], 'and it stays') }
  await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); assert.equal(await p.evalJs('ui.selected'), under)
})
