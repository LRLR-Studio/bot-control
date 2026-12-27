// changes.test.ts goes on: every change after every other on maps with two and four projects, with groups and with seats.
import assert from 'node:assert/strict'
import test from 'node:test'
import { rig } from './changes-rig.ts'
import { isKnown, through, WALKS } from './changes.ts'

for (const start of ['two projects', 'two projects in groups', 'two projects with seats', 'four projects in groups']) test(`one change after another, ${start}: the screen is the one opened that way`, async () => {
  const steps = WALKS.get(start)!, { faults, looks } = await through(rig, start, steps, isKnown); assert.deepEqual(faults, []); assert.ok(looks > steps.length * .8, looks + ' looks')
})
