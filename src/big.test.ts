// More than one answer holds: Orca refuses one over 1 MiB or with more than 10,000 objects, and the panel would get nothing at all.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as worker from './worker.mjs'
import * as fit from './fit.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, withPanel } from './panel-helper.ts'
import { madeBots, madeId } from './made-up.ts'

const T0 = Date.parse('2026-12-24T03:00:00Z'), H = 3600000, iso = (t: number) => new Date(t).toISOString()
const objects = (v: any): number => v && typeof v === 'object' ? 1 + Object.values(v).reduce((n: number, x) => n + objects(x), 0) : 0
const inOrca = (v: any) => { const b = Buffer.byteLength(JSON.stringify(v)), n = objects(v); assert.ok(b < 1048576 && n <= 10000, `Orca would refuse it: ${b} bytes, ${n} objects`) }
// The panel's request, as Orca passes it on: the whole worker with a made-up command behind it.
async function answer(count: number, links: number, status = (n: number) => 'in-progress') {
  const bots = madeBots(30), each = count / 30
  const run = async (args: string[]): Promise<any> => {
    const s = args.join(' '), n = bots.findIndex(b => b.id === args[args.indexOf('--bot') + 1])
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot item list')) return { items: Array.from({ length: each }, (_, k) => { const num = n * each + k; return { uid: 'i' + num, number: k + 1, status: status(num), title: 'Count the crates on pier ' + num, updatedAt: iso(T0 - num * 1000), createdAt: iso(T0 - num * 2000), closedAt: iso(T0 - H),
      question: status(num) === 'needs-you' ? { text: 'Which pier?', decisions: [{ question: 'Which pier?', replies: [{ label: 'North' }, { label: 'South' }] }] } : null, links: Array.from({ length: links }, (_, l) => ({ kind: 'dispatch', ref: `d${num}-${l}`, startedAt: iso(T0 - H), state: 'active' })) } }), page: {} }
    if (s.startsWith('bot chats')) return { chats: [] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: Array.from({ length: count * links }, (_, k) => ({ dispatchId: `d${Math.floor(k / links)}-${k % links}`, runId: 'r' + k, workerState: 'running', projection: { outcome: 'running' } })), page: {} }
    if (s.startsWith('orchestration inbox')) return { messages: Array.from({ length: 40 }, (_, k) => ({ id: 'm' + k, type: 'handoff', subject: 'Crates ' + k, body: 'x'.repeat(900), from_handle: 'bot:' + madeId(0), to_handle: 'bot:' + madeId(1), created_at: iso(T0 - k * 60000), payload: '{}' })) }
    if (s === 'automations list') return { automations: [] }
    if (s.startsWith('orchestration worker-show')) return { dispatch: { dispatchedAt: iso(T0 - H) } }
    throw Error('unexpected ' + s)
  }
  const svc: any = worker.createService(run as any, () => T0), whole = await svc.snapshot(undefined, true)
  return { svc, whole, out: (fit as any).fitAnswer(whole, { now: T0 }) }
}

test('1,200 tasks with two workers each, and 1,800 without any: what leaves is what Orca takes', { timeout: 120000 }, async () => {
  for (const [n, links] of [[1200, 2], [1800, 0], [990, 2], [3000, 0], [3000, 2]]) {
    const { out, whole } = await answer(n, links); inOrca(out)
    assert.equal(whole.items.length, n, 'the worker itself knows them all')
    if (out.items.length < n) assert.deepEqual(out.part.tasks, [out.items.length, n]); else assert.equal(out.part, undefined)
    assert.ok(out.items.length >= Math.min(n, 700), `${out.items.length} of ${n} with ${links}`); assert.equal(out.bots.length, 30); assert.equal(out.flows.length, whole.flows.length)
  }
})

test('decisions are the last to go: all of them with every choice, however old, and one that is not shown can still be answered', async () => {
  const says = (n: number) => n % 10 === 9 ? 'needs-you' : ['in-progress', 'planned', 'done'][n % 3], { out, whole, svc } = await answer(3000, 1, says)
  inOrca(out)
  const of = (s: any, st: string) => s.items.filter((i: any) => i[2] === st).length
  assert.equal(of(out, 'needs_you'), 300); assert.ok(out.items.filter((i: any) => i[2] === 'needs_you').every((i: any) => i[6].options[0].options.length === 2 && i[4] === 'Which pier?'))
  assert.ok(of(out, 'done') < of(whole, 'done')); assert.ok(of(out, 'done') === 0 || of(out, 'planned') === of(whole, 'planned'), 'closed ones go before planned ones')
  assert.ok(of(out, 'planned') === 0 || of(out, 'in_progress') === of(whole, 'in_progress'), 'and those before the ones at work')
  assert.equal(svc.askRow(madeId(0), 10).open, true)
})

test('a decision that is made shorter keeps its whole question, so that it can be answered', () => {
  const q = 'q'.repeat(600), items = Array.from({ length: 300 }, (_, k) => ['a', k, 'needs_you', 'T', q, null, { uid: 'u' + k, updatedAt: T0 - k, events: [], links: [], prs: [], options: [{ prompt: 'p', options: ['A', 'B'] }], context: 'c'.repeat(4000), note: 'n'.repeat(400) }])
  const out = (fit as any).fitAnswer({ items, workers: [], flows: [], bots: ['a'] }, { now: T0 }), cut = out.items.filter((i: any) => !i[6].context); inOrca(out)
  assert.ok(cut.length > 0 && out.items.length < 300); assert.ok(out.items.every((i: any) => i[4] === q && i[6].options[0].options.length === 2))
})

test('the order things get shorter in: message texts, closed ones, later ones, the open ones’ long texts; then nothing is left out', () => {
  const extra = (o: any = {}) => ({ uid: 'u', events: [{ kind: 'report', text: 'e'.repeat(300) }], links: [], prs: [], options: [], context: 'c'.repeat(900), note: 'n'.repeat(400), wakesAt: null, ...o })
  const rows = (st: string, o?: any) => Array.from({ length: 20 }, (_, k) => ['a', k, st, 'T', 'q'.repeat(400), null, extra(o)])
  const all = { items: [...rows('done'), ...rows('waiting', { wakesAt: T0 + H }), ...rows('in_progress'), ...rows('needs_you')], workers: [], flows: [{ id: 'f', time: T0, body: 'b'.repeat(5000) }], bots: ['a'] }
  const len = (v: any) => Buffer.byteLength(JSON.stringify(v)), cut = (max: number) => (fit as any).fitAnswer(all, { now: T0, maxBytes: max }), full = len(all)
  const long = (v: any) => [v.flows[0].body.length, ...[0, 20, 40, 60].map(n => v.items[n][6].context.length)]
  assert.equal(cut(full), all)
  assert.deepEqual(long(cut(full - 1000)), [401, 900, 900, 900, 900]); assert.deepEqual(long(cut(full - 6000)), [0, 0, 900, 900, 900])
  let last = 0; const seen = new Set<string>(); for (let max = full; max > full * .3; max -= 2000) { const v = cut(max); assert.ok(len(v) <= max); if (v.part) break; seen.add(long(v).map(n => n ? 1 : 0).join('')); last = v.items.length }
  assert.equal(last, 80); assert.deepEqual([...seen].slice(0, 4), ['11111', '00111', '00011', '00001'])
})

test('on the screen: how much of it is shown, until the whole list of that kind comes', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-big-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), id = 'id-harbor-boat', sent = { id: 'a1', bot: id, number: 62, q: 'Go?', label: 'Yes', phase: 'sent', at: now - 60000, messageId: null }, items = [item('id-harbor-cargo', 3, 'in_progress', 'Weigh')]
  await p.boot({ ...team(now), items, part: { tasks: [1, 3000], messages: [6, 1200] }, answer: 'send', busy: [], busyChats: {} } as any, { answers: { rev: now, list: [sent] } }); await p.rest()
  const says = () => p.evalJs(`document.querySelector('#warning').textContent`)
  assert.match(await says(), /Shown: 1 of 3,000 tasks, 6 of 1,200 messages/)
  assert.equal(await p.evalJs(`answers.has('${id}#62')`), true, 'a task that is not shown says nothing about its answer')
  await p.evalJs(`__live({ busy: [] }); 0`); await sleep(100); assert.match(await says(), /tasks, .* messages/)
  await p.evalJs(`__live({ items: ${JSON.stringify(items)} }); 0`); await sleep(200); assert.match(await says(), /Shown: 6 of 1,200 messages/); assert.doesNotMatch(await says(), /tasks/)
  assert.equal(await p.evalJs(`answers.has('${id}#62')`), false, 'every task is there now, and that one is not: it is over')
  await p.evalJs(`__live({ flows: [] }); 0`); await sleep(200); assert.equal(await says(), '')
}))
