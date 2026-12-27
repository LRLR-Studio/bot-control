import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanPlan, cleanPlans, createPlans, PLANS_KEY } from './plans.mjs'

const plan = (sig: string, x = 1) => ({ v: 1, sig, shape: 'wide', w: 1560, h: 640, size: 0, me: [0, 0], seats: { a: [x, 2, 1, 0, 'p', '', 1, 0] }, circles: {}, areas: {}, far: 1 })
// As Orca's: when its file cannot be read (lost), get gives null, keys gives [], and only set throws. Another key is always there.
const store = () => { const kept = new Map<string, any>([['prefs:v1', {}]]), s = { kept, lost: false, get: async (k: string) => s.lost ? null : structuredClone(kept.get(k)) ?? null, keys: async () => s.lost ? [] : [...kept.keys()], set: async (k: string, v: any) => { if (s.lost) throw Error('storage'); kept.set(k, structuredClone(v)) } }; return s }

test('a plan is kept and is there after a restart, each layout and window shape by itself', async () => {
  const s = store(), a = createPlans({ storage: s })
  assert.deepEqual(await a.list(), { plans: {} })
  assert.deepEqual(await a.keep({ sig: 'scatter', plan: plan('scatter', 5) }), { ok: true })
  await a.keep({ sig: 'orbit', plan: plan('orbit', 7) })
  const { plans } = await createPlans({ storage: s }).list()
  assert.equal(plans.scatter.seats.a[0], 5); assert.equal(plans.orbit.seats.a[0], 7)
})
test('what is no plan is refused, and only a plan\'s own fields are kept', async () => {
  const s = store(), a = createPlans({ storage: s })
  for (const bad of [null, {}, { sig: 'x', plan: { ...plan('x'), seats: { a: ['1', 2, 3, 4] } } }, { sig: 'x', plan: plan('y') }, { sig: 'x', plan: { ...plan('x'), circles: { big: 'x'.repeat(70000) } } }]) assert.deepEqual(await a.keep(bad as any), { ok: false, refused: true }, 'not a storage that could not be read: nobody sends it again')
  assert.equal(s.kept.has(PLANS_KEY), false)
  assert.equal('token' in cleanPlan({ ...plan('x'), token: 'secret' })!, false)
  assert.deepEqual(Object.keys(cleanPlans({ x: plan('x'), y: plan('z'), z: 3 })), ['x'])
})
test('a plan that is not whole is refused: it would stop the map at every draw', () => {
  const area = { t: [0, 0], w: 100, p: [[1, 0, 90], [0, 1, 80]] }, good = { ...plan('x'), circles: { 'p/g': [1, 2, 30, 0] }, areas: { p: area } }
  assert.deepEqual(cleanPlan(good), good)
  for (const bad of [{ far: 0 }, { w: 0 }, { h: -1 }, { me: [0] }, { me: [0, null] }, { circles: { 'p/g': null } }, { circles: { 'p/g': [1, 2] } }, { circles: { 'p/g': [1, 2, 'x', 0] } }, { circles: [] },
    { areas: { p: null } }, { areas: { p: { ...area, t: [0] } } }, { areas: { p: { ...area, w: null } } }, { areas: { p: { t: [0, 0], w: 100 } } }, { areas: { p: { ...area, p: [[1, 0]] } } }]) assert.equal(cleanPlan({ ...good, ...bad }), null, JSON.stringify(bad))
  assert.equal('before' in cleanPlan({ ...good, before: { ...good, far: 0 } })!, false, 'a damaged one before it is left out')
})
test('the oldest plans go when there are too many', async () => {
  const s = store(), a = createPlans({ storage: s })
  for (let i = 0; i < 70; i++) await a.keep({ sig: 's' + i, plan: plan('s' + i) })
  const kept = Object.keys(s.kept.get(PLANS_KEY)); assert.equal(kept.length, 60); assert.equal(kept[0], 's10')
})
test('a storage that cannot be read is not taken for an empty one: nobody is told "no plans", and the kept ones stay', async () => {
  const s = store(); await createPlans({ storage: s }).keep({ sig: 'all', plan: plan('all', 5) })
  s.lost = true; const a = createPlans({ storage: s })
  assert.deepEqual(await a.list(), { plans: null })
  assert.deepEqual(await a.keep({ sig: 'other', plan: plan('other') }), { ok: false })
  s.lost = false
  assert.equal((await a.list()).plans!.all.seats.a[0], 5)
  await a.keep({ sig: 'other', plan: plan('other') })
  assert.deepEqual(Object.keys(s.kept.get(PLANS_KEY)), ['all', 'other'])
})
test('nothing at all in the storage proves nothing', async () => {
  const s = store(); s.kept.clear(); const a = createPlans({ storage: s })
  assert.deepEqual(await a.list(), { plans: null }); s.kept.set('prefs:v1', {}); assert.deepEqual(await a.list(), { plans: {} })
})
test('a plan that could not be stored holds, and is stored with the next question', async () => {
  const s = store(), a = createPlans({ storage: s }); await a.list(); s.lost = true
  assert.deepEqual(await a.keep({ sig: 'all', plan: plan('all', 7) }), { ok: true }); assert.equal(s.kept.has(PLANS_KEY), false)
  assert.equal((await a.list()).plans!.all.seats.a[0], 7); s.lost = false; await a.list()
  assert.equal(s.kept.get(PLANS_KEY).all.seats.a[0], 7)
})

test('when they are too long together the oldest go too, the ones in use last, and the newest is always kept', async () => {
  const s = store(), set = s.set; let refused = 0; s.set = async (k: string, v: any) => { if (JSON.stringify(v).length > 262144) { refused++; throw Error('too large') } return set(k, v) }
  const a = createPlans({ storage: s }), big = (sig: string) => ({ ...plan(sig), seats: Object.fromEntries(Array.from({ length: 80 }, (_, i) => ['66666666-0000-4000-8000-' + sig + i, [i, 2, 1, 0, 'project', 'group', 1, '', 210, 210]])) })
  for (let i = 0; i < 60; i++) assert.deepEqual(await a.keep({ sig: 's' + i, plan: big('s' + i), used: ['s3'] }), { ok: true })
  const kept = Object.keys((await createPlans({ storage: s }).list()).plans!); assert.equal(refused, 0); assert.ok(kept.includes('s59') && kept.includes('s3') && !kept.includes('s2') && !kept.includes('s4'), kept.join())
})
test('the plan that had to give way is kept inside the new one, two deep', () => {
  const p = cleanPlan({ ...plan('x', 1), solved: 1.2, before: { ...plan('x', 2), before: { ...plan('x', 3), before: plan('x', 4) }, token: 1 } })!; assert.equal(p.solved, 1.2); assert.equal(p.before.seats.a[0], 2); assert.equal(p.before.before.seats.a[0], 3); assert.equal('before' in p.before.before || 'token' in p.before, false)
  assert.equal('before' in cleanPlan({ ...plan('x'), before: plan('y') })!, false); assert.equal('before' in cleanPlan({ ...plan('x'), before: 'no' })!, false)
})
