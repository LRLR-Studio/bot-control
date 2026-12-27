// What another version left or says: a map or a view saved in another shape is not used, and an item status nobody here knows is still seen.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createService } from './worker.mjs'
import { loadUsageCache } from './usage.mjs'
import { hasChrome } from './chrome-helper.ts'
import { item, team, withPanel } from './panel-helper.ts'
import { madeBots, madeId } from './made-up.ts'
import './state.js'

const { SCHEMA, deriveState } = (globalThis as any).BotState, T0 = Date.parse('2026-12-24T03:00:00Z')

test('a saved map is used only when its rows have the shape of today; a view of another version starts anew', { skip: !hasChrome, timeout: 120000 }, () => withPanel('bc-versions-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), snap = { ...team(now), items: [item('id-harbor-boat', 3, 'in_progress', 'Paint')], answer: 'send', busy: [], busyChats: {} } as any, saved = { ...snap, v: 6, savedAt: now - 60000, savedSource: null }
  const first = async (stored: any) => { await p.boot(snap, { stored }); await p.rest(); return p.evalJs('__first.cached') }
  assert.equal(await first({ lastSnapshot: saved }), true, 'today’s: at once on the screen')
  assert.equal(await first({ lastSnapshot: { ...saved, schema: SCHEMA + 1 } }), false); assert.equal(await first({ lastSnapshot: { ...saved, schema: undefined } }), false)
  const view = (v: number) => ({ v, at: now, tab: 'map', project: 'harbor', workerCards: true, usage: { range: '7d' } })
  await first({ uiState: view(2) }); assert.deepEqual(await p.evalJs('[ui.usage?.range ?? null, ui.project, !!ui.workerCards]'), ['7d', 'harbor', true])
  for (const v of [1, 3]) { await first({ uiState: view(v) }); assert.deepEqual(await p.evalJs('[ui.usage?.range ?? null, ui.project, !!ui.workerCards]'), [null, 'all', false], 'v ' + v) }
}))

test('usage kept in the old, unpacked form is read anew', async () => {
  assert.equal(await loadUsageCache({ get: async () => ({ v: 2, savedAt: 1, files: { a: {} } }) } as any), null)
})

test('an item status this version does not know: on the board among the open ones, under its own name, and logged once', async () => {
  const log: string[] = [], bots = madeBots(1), id = madeId(0); let status = 'on-hold', closedAt: any = null, now = T0
  const run = async (args: string[]): Promise<any> => {
    const s = args.join(' ')
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot item list')) return { items: [{ uid: 'u1', number: 1, status, title: 'Paint', closedAt, links: [] }], page: {} }
    if (s.startsWith('bot chats')) return { chats: [] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    return s.startsWith('orchestration inbox') ? { messages: [] } : { automations: [] }
  }
  const svc: any = createService(run as any, () => now, undefined, { log: (m: string) => log.push(m) } as any), read = () => { now += 60000; return svc.snapshot(undefined, true) }
  const s = await read(); await read(); const [t] = deriveState(s, now).tasks
  assert.deepEqual([t.status, t.state, t.label], ['on_hold', 'open', 'On hold']); assert.equal(log.filter(l => l.includes('on_hold')).length, 1)
  // As news from Orca's file, the same.
  svc.apply({ items: [{ uid: 'u1', bot: id, number: 1, status: 'in_review', title: 'Paint' }] }); const live = await svc.snapshot()
  assert.equal(deriveState(live, now).tasks[0].label, 'In review'); assert.equal(log.length, 2)
  // Closed long ago, whatever it is called: gone, as every closed one. Orca's other spelling is no unknown one.
  closedAt = new Date(T0 - 3 * 86400000).toISOString(); assert.equal((await read()).items.length, 0)
  status = 'cancelled'; closedAt = new Date(T0).toISOString(); assert.equal((await read()).items[0][2], 'canceled'); assert.equal(log.length, 2)
})
