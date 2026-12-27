import test from 'node:test'
import assert from 'node:assert/strict'
import { createSaver } from './saver.mjs'

test('saver: the first at once, then the newest one per interval, none when nothing differs, the rest on flush; a failure is tried again with the next', async () => {
  let now = 0, timer: any = null, fail = false
  const out: any[] = [], said: any[] = []
  const s = createSaver({ every: 100, clock: () => now, later: (f: any, ms: number) => { timer = { f, ms }; return () => { timer = null } }, same: (v: any) => String(v.n), warn: (e: any) => said.push(e && e.message), save: async (v: any) => { if (fail) throw Error('no'); out.push(v.n) } })
  await s.offer(() => ({ n: 1, at: 1 })); assert.deepEqual(out, [1])
  now = 40; s.offer(() => ({ n: 2 })); s.offer(() => ({ n: 3 })); assert.equal(timer.ms, 60); assert.deepEqual(out, [1])
  now = 100; await timer.f(); assert.deepEqual(out, [1, 3], 'only the newest')
  now = 300; await s.offer(() => ({ n: 3, at: 9 })); assert.deepEqual(out, [1, 3], 'the same but for its time')
  now = 310; s.offer(() => ({ n: 4 })); await s.flush(); assert.deepEqual(out, [1, 3, 4]); await s.flush(); assert.equal(out.length, 3)
  fail = true; now = 500; await s.offer(() => ({ n: 5 })); assert.equal(said.at(-1), 'no')
  fail = false; now = 700; await s.offer(() => ({ n: 5 })); assert.deepEqual(out, [1, 3, 4, 5])
})
