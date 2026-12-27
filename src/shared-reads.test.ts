// One read for all who ask at the same time, and what counts as just read.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createService, createUsageRunner } from './worker.mjs'
import { madeBots } from './made-up.ts'

const T0 = Date.parse('2026-12-24T03:00:00Z'), DAY = 86400000
function orca(leaveMs = 0) {
  const o: any = { now: T0, calls: 0, stopped: 0, wait: 20 }, bots = madeBots(2)
  const run = async (args: string[], signal?: AbortSignal): Promise<any> => {
    const s = args.join(' '); o.calls++
    await new Promise<void>((ok, no) => { const t = setTimeout(ok, o.wait); signal?.addEventListener('abort', () => { o.stopped++; clearTimeout(t); no(signal.reason) }) })
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot item list')) return { items: [], page: {} }
    if (s.startsWith('bot chats')) return { chats: [] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    return s.startsWith('orchestration inbox') ? { messages: [] } : { automations: [] }
  }
  o.svc = createService(run as any, () => o.now, undefined, { leaveMs } as any); return o
}
const how = (p: Promise<any>) => p.then(() => 'read', () => 'stopped')

test('two windows wait for one read: the one that hides ends only its own wait; the read ends when nobody waits any more', async () => {
  for (const [first, second, want] of [[true, false, ['stopped', 'read']], [false, true, ['read', 'stopped']], [true, true, ['stopped', 'stopped']]] as const) {
    const o = orca(), a = new AbortController(), b = new AbortController(), both = [how(o.svc.snapshot(a.signal, true)), how(o.svc.snapshot(b.signal, true))]
    setTimeout(() => { if (first) a.abort(); if (second) b.abort() }, 5)
    assert.deepEqual(await Promise.all(both), want); await new Promise(r => setTimeout(r, 5)); assert.equal(o.stopped > 0, first && second); assert.equal(o.calls > 1, !(first && second))
    // The next one is not touched by it.
    assert.equal(await how(o.svc.snapshot(new AbortController().signal, true)), 'read')
  }
  // One who came without a way to stop waits for it to the end.
  const o = orca(), a = new AbortController(), both = [how(o.svc.snapshot(a.signal, true)), how(o.svc.snapshot())]; setTimeout(() => a.abort(), 5); assert.deepEqual(await Promise.all(both), ['stopped', 'read'])
})

test('the clock is put back a day: what was read before it counts as old, not as just read', async () => {
  const o = orca(); o.wait = 0; await o.svc.snapshot(); const n = o.calls; await o.svc.snapshot(); assert.equal(o.calls, n, 'just read')
  o.now -= DAY; const s = await o.svc.snapshot(); assert.ok(o.calls > n); assert.equal(s.at, T0 - DAY)
  // The usage, and the file other programs read.
  let now = T0, scans = 0; const svc: any = { load() {}, stop() {}, async scan() { scans++; return { done: true, bytes: 0 } }, aggregate() { return svc.last = { at: now, limits: [] } }, last: null, withCredit: (u: any) => u }
  const r: any = createUsageRunner({ createUsageImpl: async () => svc, accounts: { refresh: async () => {}, stop() {} }, storage: { get: async () => null, set: async () => {} }, clock: () => now, writeRemaining: () => {}, log() {}, warn() {} } as any)
  await r.local(4000); const once = scans; await r.local(4000); assert.equal(scans, once); now -= DAY; await r.local(4000); assert.ok(scans > once, 'usage')
  const twice = scans; assert.equal(await r.keepFresh(), false); now -= DAY; assert.equal(await r.keepFresh(), true); assert.ok(scans > twice)
})

test('a read that was stopped, because its window hid, does not count as just read', async () => {
  const o = orca(); await o.svc.snapshot(undefined, true); o.now += 7200000; const a = new AbortController(), p = how(o.svc.snapshot(a.signal)); setTimeout(() => a.abort(), 5); assert.equal(await p, 'stopped')
  o.now += 2000; assert.equal((await o.svc.snapshot()).at, o.now)
})

test('a window that hides for a moment again and again: one read, which it comes back to and gets whole; the read ends when nobody comes back in time', async () => {
  const plain = orca(300); await plain.svc.snapshot(new AbortController().signal, true)
  for (const before of [false, true]) { // a computer's first read; one with an older map at hand
    const o = orca(300); let seen: any; if (before) { await o.svc.snapshot(undefined, true); o.now += 7200000 } const from = o.calls; o.wait = 120
    for (let i = 0; i < 40 && !seen; i++) { const a = new AbortController(), p = o.svc.snapshot(a.signal).then((s: any) => { seen = s }, () => {}); setTimeout(() => a.abort(), 40); await p; o.now += 1000; await new Promise(r => setTimeout(r, 10)) }
    assert.ok(seen, 'it got to its end'); assert.ok(seen.at > T0 + (before ? 7200000 - 1 : -1), 'a new one'); assert.equal(o.calls - from, plain.calls, 'as many commands as one read'); assert.equal(o.stopped, 0)
  }
  const o = orca(60); o.wait = 400; const a = new AbortController(), p = how(o.svc.snapshot(a.signal)); setTimeout(() => a.abort(), 5); assert.equal(await p, 'stopped'); assert.equal(o.stopped, 0, 'not at once')
  await new Promise(r => setTimeout(r, 150)); assert.ok(o.stopped > 0, 'but soon'); const n = o.calls; await new Promise(r => setTimeout(r, 50)); assert.equal(o.calls, n)
})
