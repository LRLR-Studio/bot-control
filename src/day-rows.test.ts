// What the timeline says of a bot's day, and what putting a decision off does to the state. No browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import './state.js'
import './prefs.js'
import './day-rows.js'
import { mapItem } from './live.mjs'
import { itemExtra, fromFile, fromSaved, itemRow } from './items.mjs'

const S = (globalThis as any).BotState, D = (globalThis as any).BotDay, H = 3600000, NOW = Date.UTC(2026, 4, 10, 12)
const worker = (bot: string, id: string, status: string, start: number, end: number | null, source = '', extra?: any) =>
  [bot, 1, 'Title ' + id, status, start, '', end, source, id, ...(extra ? [extra] : [])]
const ask = (bot: string, n: number, x: any = {}, status = 'needs_you') => [bot, n, status, 'Item ' + n, 'Which?', null, { uid: 'u' + n, events: [], links: [], options: [{ prompt: 'Which?', options: ['A', 'B'] }], updatedAt: NOW - 2 * H, ...x }]
const snap = (o: any) => ({ bots: ['a', 'b', 'c'], items: [], workers: [], flows: [], asks: [], meta: null, ...o })
const day = (o: any, more: any = {}) => { const s = snap(o); return D.rows({ bots: s.bots, st: S.deriveState(s, NOW, more.busy || []), jobs: s.workers, flows: s.flows, at: NOW, ...more }) }

test('only times somebody gave are drawn, and each kind of doubt is said', () => {
  const [a, b, c] = day({ workers: [
    worker('a', 'known', 'Completed', NOW - 5 * H, NOW - 4 * H, 'ended'), worker('a', 'changed', 'Failed', NOW - 3 * H, NOW - 2 * H, 'changed'),
    worker('a', 'noend', 'Stopped', NOW - 6 * H, null, 'started'), worker('a', 'live', 'In progress', NOW - H, null),
    worker('b', 'held', 'In progress', NOW - 3 * H, null, '', { wait: NOW - H }), worker('b', 'long', 'In progress', NOW - 40 * H, null)],
    unlinked: [['loose', 'b', NOW - 1000]],
    flows: [{ id: 'f1', a: 'a', b: 'b', kind: 2, time: NOW - H }, { id: 'f2', a: 'ME', b: 'b', kind: 4, time: NOW - H }, { id: 'f3', a: 'a', b: 'b', kind: 2, time: NOW - 25 * H }] })
  const of = (r: any, id: string) => r.work.find((p: any) => p.id === id)
  assert.deepEqual([of(a, 'known').est, of(a, 'known').to], [false, NOW - 4 * H])
  assert.equal(of(a, 'changed').est, true)
  assert.deepEqual([of(a, 'noend').noEnd, of(a, 'noend').to], [true, 0])
  assert.deepEqual([of(a, 'live').live, of(a, 'live').to], [true, NOW])
  assert.equal(a.total, 3 * H, 'one hour each, the one without an end adds nothing'); assert.equal(a.about, true)
  assert.equal(a.messages.length, 1); assert.equal(b.messages.length, 0, 'what the owner wrote is not the bot’s')
  assert.equal(of(b, 'held').held, NOW - H)
  assert.deepEqual([of(b, 'long').from, of(b, 'long').earlier], [NOW - 24 * H, NOW - 40 * H])
  assert.deepEqual([of(b, 'loose').noStart, of(b, 'loose').live], [true, true]); assert.equal(b.total, 24 * H, 'at the same time counts once')
  assert.equal(c.empty, true)
  assert.equal(day({}, { busy: ['c'] })[2].own, true, 'its own chat: now, with no start')
})
test('a wait for the owner starts at the question, or at least at the last change', () => {
  const items = [ask('a', 1, { askedAt: NOW - 5 * H }), ask('a', 2), ask('b', 3, { updatedAt: null }), ask('c', 4, { askedAt: NOW - 30 * H })]
  const [a, b, c] = day({ items }, { sent: new Map([['a#1', NOW - 4 * H]]) })
  assert.deepEqual(a.asks.map((x: any) => [x.number, x.known, x.from, x.to, x.answered]), [[1, true, NOW - 5 * H, NOW - 4 * H, true], [2, false, NOW - 2 * H, NOW, false]])
  assert.equal(b.asks[0].noStart, true)
  assert.deepEqual([c.asks[0].from, c.asks[0].earlier], [NOW - 24 * H, NOW - 30 * H])
})
test('a decision put off leaves every count of decisions, and nothing of its item changes', () => {
  const items = [ask('a', 1), ask('a', 2), ask('b', 3, {}, 'waiting')], s = snap({ items, putOff: { 'a#1': NOW + H, 'b#3': NOW + H } }), before = JSON.stringify(s)
  const st = S.deriveState(s, NOW, [])
  assert.equal(JSON.stringify(s), before)
  assert.deepEqual([st.decisions.length, st.totalDecisions, st.byBot.a.counts.decisions, st.taskCounts.open], [1, 1, 1, 3])
  assert.deepEqual(st.putOff.map((x: any) => [x.bot, x.number, x.until]), [['a', 1, NOW + H]], 'only one that waits for the owner')
  const t = st.tasks.find((t: any) => t.number === 1)
  assert.deepEqual([t.needsYou, t.putOff, t.state, t.status, t.question], [false, NOW + H, 'putoff', 'needs_you', 'Which?'])
  assert.equal(S.groups(st.tasks).some((g: any) => g.rows.includes(t)), false)
  assert.equal(S.deriveState(snap({ items }), NOW, []).totalDecisions, 2)
})
test('the time of a question comes from Orca’s file, stays on the saved map, and is left out when unknown', () => {
  const row = { uid: 'u', number: 7, owner_bot_id: 'a', title: 'T', status: 'needs-you', updated_at: NOW, created_at: NOW - H }, q = JSON.stringify({ text: 'Which?' })
  const i: any = mapItem({ ...row, status: 'needs_you' }, q, null, null, NOW - H)
  assert.equal(i.askedAt, NOW - H)
  const extra: any = itemExtra(fromFile(i), 'needs_you', null, null, 'a')
  assert.equal(extra.askedAt, NOW - H)
  const saved: any = itemExtra(fromSaved(itemRow('a', fromFile(i), 'needs_you', null, extra) as any), 'needs_you', null, null, 'a')
  assert.equal(saved.askedAt, NOW - H)
  assert.equal('askedAt' in mapItem({ ...row, status: 'needs_you' }, q, null), false)
  assert.equal('askedAt' in mapItem({ ...row, status: 'waiting' }, null, null, null, NOW - H), false)
})
