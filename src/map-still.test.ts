// The bot map moves for nothing a bot does: work that starts and ends, chats, decisions, news that repeats.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, worker, live, PLACES, OVER, unhover, withPanel, goTab } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }, now = Date.now(), none = (e: string[]) => assert.deepEqual(e, [])

for (const [tab, bots] of [['harbor', ['id-harbor-gift', 'id-harbor-boat', 'id-harbor-helper', 'id-harbor-cargo', 'id-helper']], ['meadow', ['id-meadow-ott', 'id-meadow-lan', 'id-meadow-helper', 'id-meadow-mgr', 'id-lead']]] as [string, string[]][])
  test(`map, ${tab}: workers, chats, decisions, done work and repeated news move nothing (340, 1200, 1600, 2128)`, opt, () => withPanel('map-still-', none, async p => {
    for (const width of [340, 1200, 1600, 2128]) {
      await p.boot(team(now), { width }); await goTab(p, tab); await unhover(p)
      const first = await p.evalJs(PLACES), many = Array.from({ length: 14 }, (_, k) => worker(bots[0], k + 1)); assert.ok(Object.keys(first).length > 6); assert.ok(await p.evalJs(OVER) <= 0, width + ': no card on another')
      for (const n of [0, 1, 2, 12]) {
        const items = Array.from({ length: n }, (_, k) => item(bots[k % 4], 800 + k, 'needs_you', 'Decision ' + k, { createdAt: now }, 'Which way?'))
        for (const [name, workers, busy] of [['idle', [], []], ['one', [worker(bots[0], 1)], []], ['five', bots.map((b, k) => worker(b, k + 1)), []], ['many', many, bots], ['done', many.map(w => { const d = [...w]; d[3] = 'Completed'; d[6] = Date.now() - 1000; return d }), []]] as [string, any[], string[]][]) {
          await p.evalJs(live({ workers, items, busy })); await sleep(30); await p.rest()
          const at = await p.evalJs(PLACES)
          for (const k of Object.keys(first)) if (at[k] || !k.startsWith('line ')) assert.deepEqual(at[k], first[k], `${width} ${name}, ${n} decisions: ${k}`)
        }
      }
      for (const gap of [0, 40, 100, 180]) for (const workers of [[worker(bots[0], 1)], []]) { await p.evalJs(live({ workers, items: [] })); if (gap) await sleep(gap); await p.evalJs(live({ workers })); assert.ok(await p.evalJs(OVER) <= 0, `${width}, again after ${gap} ms`) }
    }
  }))
