// changes.test.ts goes on: long mixed orders in which the next change comes while the last one still moves or is worked out, and only some come to rest.
import assert from 'node:assert/strict'
import test from 'node:test'
import { rig } from './changes-rig.ts'
import { isKnown, STARTS, through, walk } from './changes.ts'

for (const [i, start] of Object.keys(STARTS).entries()) test(`changes that come while the last still moves, ${start}`, async () => {
  const { faults } = await through(rig, start, walk(STARTS[start], 71 + i, 160, new Set(), .3), isKnown); assert.deepEqual(faults, [])
})
