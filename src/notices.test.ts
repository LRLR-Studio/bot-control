// The notice line and the bots a warning is about: a project's tab says its own, All says everyone's and whose they are.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'
const L = (globalThis as any).BotLayout

test('warnings about bots of every project show on All, each with its project; a tab of one project shows only its own, without', { skip: !hasChrome, timeout: 60000 }, () => withPanel('bc-notices-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const bots = madeBots(9), raw = madeLayout(9, 2, true); delete raw.bots[bots[8].id]; const l = L.read(raw), s = madeSnap(bots, L.classifyBots(bots, l), L.view(l, { rev: 'n' })) as any, [a, b] = bots, free = bots[8]
  s.warnings = [`${a.name} #3 · Waiting 24h+`, `${b.name} #4 · Worker quiet for 30m+`, `${free.name} #5 · Waiting 24h+`, 'Something else']
  const says = () => p.evalJs(`[...document.querySelectorAll('#nt-list .nt-i')].map(e => e.textContent)`), go = async (id: string) => { await p.press('#ptab-' + id, 0, .5, .5); await sleep(200); await p.rest() }
  const own = [`${a.name} #3 · Waiting 24h+`, `${b.name} #4 · Worker quiet for 30m+`], rest = [`${free.name} #5 · Waiting 24h+`, 'Something else']
  await p.boot(s, { all: true }); await p.rest(); assert.deepEqual(await says(), ['Harbor ' + own[0], 'Meadow ' + own[1], ...rest])
  await go('meadow'); assert.deepEqual(await says(), [own[1], ...rest]); await go('all'); assert.equal((await says()).length, 4)
}))
