// changes.test.ts goes on: long mixed orders in which the next change comes while the last one still moves or is worked out, and only some come to rest.
import assert from 'node:assert/strict'
import test from 'node:test'
import { rig } from './changes-rig.ts'
import { isKnown, STARTS, through, walk, order, play, type Layer } from './changes.ts'

for (const [i, start] of Object.keys(STARTS).entries()) test(`changes that come while the last still moves, ${start}`, async () => {
  const { faults } = await through(rig, start, walk(STARTS[start], 71 + i, 160, new Set(), .3), isKnown); assert.deepEqual(faults, [])
})

test('the partial notice appears, clears, and cannot excuse an unrelated notice', async () => {
  const [from, steps] = order('two projects: there is more than one answer holds (700 ms) > one answer holds all again')
  for (const extra of ['', 'Wrong: Shown: {"tasks":[900,3000]}', 'Shown: {"tasks":[899,3000]}']) {
    const seen: string[] = []
    const layer: Layer = { ...rig, async open(s, kept) {
      const p = await rig.open(s, kept)
      const passing = p.passing.bind(p)
      p.passing = async () => {
        const actual = await passing()
        seen.push(...actual)
        return extra ? actual.concat(extra) : actual
      }
      return p
    } }
    const { fault, state } = await play(layer, STARTS[from], steps)
    assert.ok(seen.includes('Shown: {"tasks":[900,3000]}'))
    assert.equal(state.part, undefined)
    if (extra) assert.deepEqual(fault?.what, ['a notice that was never true: ' + extra])
    else assert.equal(fault, null)
  }
})
