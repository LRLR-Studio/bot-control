// 0.16.0: when a quick read runs (quick.mjs). What it reads is in reads.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBotNames, createMarks, createQuick, ALL_FILES, BUDGET, DEBT, FAIL_MS, GAP_MS, NAMES_MS, REFILL_MS, WAIT_MS } from './quick.mjs'

const FILES = new Set(ALL_FILES)
// A clock turned by hand, and a number that moves with every change.
function world({ asked = 1, looking = true } = {}) {
  let now = 1000, timers: { at: number, fn: () => void }[] = []
  const w: any = { looking, news: 0, read: 0, reads: [], sent: 0, hold: null, fail: false, cost: () => asked }
  w.quick = createQuick({
    moved: () => w.news !== w.read ? { n: w.news } : null,
    read: async () => { const upto = w.news; w.reads.push(now); if (w.hold) await w.hold; if (w.fail) throw Error('no'); w.read = upto; return { asked: w.cost(), change: { items: [] } } },
    send: () => { w.sent++ }, looking: () => w.looking, clock: () => now,
    setTimer: ((fn: any, ms: number) => { const t = { at: now + ms, fn }; timers.push(t); return t }) as any, clearTimer: ((t: any) => { timers = timers.filter(x => x !== t) }) as any
  })
  w.back = (ms: number) => { now -= ms }
  w.change = () => { w.news++; w.quick.check(FILES) }
  w.go = async (ms: number) => { const until = now + ms; for (;;) { await settle(); const t = timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0]; if (!t) break; timers = timers.filter(x => x !== t); now = Math.max(now, t.at); t.fn() } now = until; await settle() }
  return w
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }

test('one change is read a quarter second later, and the rows one act writes are read together', async () => {
  const w = world(); w.change(); await w.go(100); w.change(); w.change(); await w.go(WAIT_MS)
  assert.deepEqual(w.reads, [1000 + WAIT_MS]); assert.equal(w.sent, 1)
  await w.go(60000); assert.equal(w.reads.length, 1, 'nothing more to read')
})

test('a change during a read is read after it', async () => {
  const w = world(); let end = () => {}; w.hold = new Promise<void>(r => { end = r })
  w.change(); await w.go(WAIT_MS); w.change(); await w.go(500); assert.equal(w.reads.length, 1)
  w.hold = null; end(); await w.go(GAP_MS + WAIT_MS); assert.equal(w.reads.length, 2); assert.equal(w.read, w.news)
})

test('a storm: the first reads come at once, then the budget holds them, and the last change is still read', async () => {
  const w = world({ asked: 2 })
  for (let i = 0; i < 120; i++) { w.change(); await w.go(1000) }
  const most = (BUDGET + 120000 / REFILL_MS) / 2 + 1
  assert.ok(w.reads.length <= most && w.reads.length > most - 4, w.reads.length + ' reads'); await w.go(3 * REFILL_MS); assert.equal(w.read, w.news)
})

test('a read that costs far more than the budget holds the next one back for no more than eighteen seconds', async () => {
  let asked = 60; const w = world(); w.cost = () => asked
  w.change(); await w.go(WAIT_MS); assert.equal(w.reads.length, 1); asked = 1
  await w.go(1000); w.change(); await w.go((1 + DEBT) * REFILL_MS); assert.equal(w.reads.length, 2)
})

test('hidden: nothing is read; shown again it is read at once', async () => {
  const w = world({ looking: false }); w.change(); await w.go(60000); assert.equal(w.reads.length, 0)
  w.looking = true; w.quick.check(FILES, true); await w.go(WAIT_MS); assert.equal(w.reads.length, 1)
  // Hidden between the change and its turn.
  await w.go(GAP_MS); w.change(); w.looking = false; await w.go(60000); assert.equal(w.reads.length, 1)
})

test('a failed read is tried again, but not at once; stop ends it', async () => {
  const w = world(); w.fail = true; w.change(); await w.go(WAIT_MS + 5000); assert.equal(w.reads.length, 1)
  w.fail = false; await w.go(FAIL_MS + GAP_MS); assert.equal(w.reads.length, 2); assert.equal(w.read, w.news)
  w.change(); w.quick.stop(); await w.go(60000); assert.equal(w.reads.length, 2)
})

test('the clock is put back an hour: the next change is read within seconds, and so is the one after it', async () => {
  const w = world()
  w.change(); await w.go(300); assert.equal(w.reads.length, 1)
  w.back(3600000)
  w.change(); await w.go(12000); assert.equal(w.reads.length, 2)
  w.change(); await w.go(2000); assert.equal(w.reads.length, 3)
})
test('marks count from the read that took them; with no files there is no news', () => {
  let workers = new Map([['a', 'ready|']]), names = 'x'
  const c = { workerMarks: () => workers, linkMarks: () => new Map(), chatNames: () => new Map(), newestChat: () => '1|1' }
  const m = createMarks({ changes: () => c as any, botNames: () => names })
  assert.equal(m.moved(FILES), null, 'nothing read yet')
  m.done(m.take()); assert.equal(m.moved(FILES), null)
  const t = m.take(); workers = new Map([['a', 'ready|resting'], ['b', 'starting|'], ['c', 'succeeded|']]); m.done(t)
  assert.deepEqual([...m.moved(FILES)!.workers], ['a', 'b'], 'moved while it was read'); assert.deepEqual([...m.moved(FILES, true)!.workers], ['a', 'b', 'c'])
  assert.equal(m.moved(new Set(['bots'])), null); names = 'y'; assert.equal(m.moved(new Set(['bots']))!.bots, true)
  const none = createMarks({ changes: () => null, botNames: () => null }); none.done(none.take()); assert.equal(none.moved(FILES), null)
})

test('a chat that was only renamed is news at the look and at the read after it, also when names were looked at just before', () => {
  let now = 10000, name = 'Talk', looks = 0
  const c = { workerMarks: () => new Map(), linkMarks: () => new Map(), chatNames: () => { looks++; return new Map([['home', name]]) }, newestChat: () => '1|1' }, chat = new Set(['agent-session-domain.db'])
  const m = createMarks({ changes: () => c as any, botNames: () => null, clock: () => now })
  m.done(m.take()); now += 10; assert.equal(m.moved(chat), null); const n = looks
  name = 'Renamed'; now += 100; assert.equal(m.moved(chat), null); assert.equal(m.owed(), NAMES_MS - 100, 'left out, and said so')
  now += m.owed(); assert.deepEqual([...m.moved(chat)!.chats], ['home']); now += WAIT_MS; assert.deepEqual([...m.moved(chat)!.chats], ['home'], 'the read sees it too')
  assert.equal(looks, n + 1, 'looked once in that time')
  const t = m.take(); assert.deepEqual([...m.chatsMoved(t)], ['home'], 'a full read asks for that list'); m.done(t); assert.equal(m.moved(chat), null)
})

test('what a look left out is looked at again when its time comes, with nothing else going on', async () => {
  let now = 0, news = false, timers: any[] = []; const reads: number[] = []
  const q = createQuick({ moved: () => news && now >= 3000 ? { x: 1 } : null, owed: () => news ? Math.max(0, 3000 - now) : 0, read: async () => { reads.push(now); news = false; return { asked: 1, change: {} } }, send: () => {}, clock: () => now,
    setTimer: ((fn: any, ms: number) => { const t = { at: now + ms, fn }; timers.push(t); return t }) as any, clearTimer: ((t: any) => { timers = timers.filter(x => x !== t) }) as any })
  news = true; q.check(FILES); q.check(FILES); assert.equal(timers.length, 1)
  while (timers.length) { timers.sort((a, b) => a.at - b.at); const t = timers.shift(); now = t.at; t.fn(); await settle() }
  assert.deepEqual(reads, [3000 + WAIT_MS])
})

test('the bots\' names come from their folders, and an unreadable one says nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-names-'))
  try {
    const put = (f: string, t: string) => { mkdirSync(join(dir, f), { recursive: true }); writeFileSync(join(dir, f, 'bot.json'), t) }
    put('a', '{"id":"1","name":"A"}'); mkdirSync(join(dir, 'empty')); const names = createBotNames(dir)
    assert.equal(names(), '1|A'); put('b', '{"id":"2","name":"B"}'); assert.equal(names(), '1|A\n2|B'); put('a', '{"id":"1","name":"Other"}'); assert.equal(names(), '1|Other\n2|B')
    put('a', '{'); assert.equal(names(), null); assert.equal(createBotNames(join(dir, 'gone'))(), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
