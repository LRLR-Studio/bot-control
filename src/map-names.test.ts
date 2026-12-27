// The project names on the map: the small cards of running workers keep off them, and no name moves for a worker.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { live, openPanel, worker } from './panel-helper.ts'
import { madeBots, madeSnap, PROJECTS } from './made-up.ts'
import './layout.js'

const L = (globalThis as any).BotLayout, WIDTHS = [760, 830, 900, 1000, 1104, 1200, 1280, 1360, 1440, 1600, 1800, 2000, 2128]
// How many bots each project has, and how many belong to none.
const TEAMS: [number[], number, boolean][] = [[[5, 3, 3], 2, false], [[4, 4], 0, false], [[3, 5, 4, 4], 1, false], [[6, 4, 5], 0, true]]
const SEEN = `(() => { const r = (e, x, y) => { const b = e.getBoundingClientRect(); return [b.left + x, b.top + y, b.right - x, b.bottom - y].map(v => +v.toFixed(2)) }, on = e => !e.hidden && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  return { names: Object.fromEntries([...map.querySelectorAll('.pn')].filter(on).map(e => [e.textContent, r(e, 6, 2)])), work: [...map.querySelectorAll('.gwk')].filter(on).map(e => r(e, 0, 0)),
    cards: Object.fromEntries([...map.querySelectorAll('.c3')].filter(on).map(e => [e.querySelector('.node').dataset.bot || 'ME', r(e, 0, 0)])), circles: botControlMap.state.groups.map(g => g.s.slice(0, 3).map(v => +v.toFixed(2))) } })()`

test('project names on the All tab: no worker card covers one at any width, and names and bots stand still while workers come and go', { skip: !hasChrome, timeout: 300000 }, async () => {
  const p = await openPanel('bc-names-'), over: string[] = [], all: any = {}; let cards = 0
  // A map of another shape waits half a second for the window to stand still.
  const rest = async () => { await sleep(120); await p.rest(); await sleep(60); await p.rest(); return p.evalJs(SEEN) }
  try {
    for (const [sizes, none, groups] of TEAMS) {
      const bots = madeBots(sizes.reduce((a, b) => a + b) + none), of = sizes.flatMap((n, i) => Array.from({ length: n }, (_, k) => [i, k])), list = PROJECTS.slice(0, sizes.length)
      const file = { v: 1, projects: list.map(q => ({ id: q.id, name: q.name, color: q.color, ...(groups ? { groups: q.groups.slice(0, 2).map(name => ({ id: name.toLowerCase(), name })) } : {}) })),
        bots: Object.fromEntries(of.map(([i, k], n) => [bots[n].id, { name: bots[n].name, project: list[i].id, ...(k ? groups ? { group: list[i].groups[k % 2].toLowerCase() } : {} : { role: 'manager' }) }])) }
      const layout = L.view(L.read(file)), snap = { ...madeSnap(bots, L.classifyBots(bots, L.read(file)), layout), busy: [] }, running = bots.flatMap((b, i) => i % 5 === 4 ? [] : [worker(b.id, 0), worker(b.id, 1)])
      await p.boot({ ...snap, workers: [] }, { width: WIDTHS[0], height: 900, all: true, stored: { uiState: { v: 2, at: Date.now(), project: 'all', tab: 'map', workerCards: true } } })
      for (const width of WIDTHS) {
        const name = `${sizes.join('+')}+${none}${groups ? ' in groups' : ''} at ${width}`; await p.size(width, 900); await sleep(650); await p.evalJs(live({ workers: [] })); const still = await rest()
        await p.evalJs(live({ workers: running })); const now = await rest(); cards += now.work.length; all[name] = now
        assert.equal(Object.keys(now.names).length, sizes.length, name)
        for (const [n, a] of Object.entries<number[]>(now.names)) for (const b of now.work) { const x = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), y = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); if (x > 0 && y > 0) over.push(`${name}: ${n} by ${x.toFixed(1)} x ${y.toFixed(1)} px`) }
        for (const k of ['names', 'cards', 'circles']) assert.deepEqual(now[k], still[k], name + ': ' + k)
      }
    }
    if (process.env.BC_DUMP) writeFileSync(process.env.BC_DUMP, JSON.stringify(all))
    assert.ok(cards > 400, cards + ' worker cards'); assert.deepEqual(over, []); assert.deepEqual(await p.evalJs('__errors'), [])
  } finally { await p.close() }
})
