// How large the card pointed at gets on a turned map, by the map's own numbers (no browser): map-turned.test.ts presses it in a real one.
import assert from 'node:assert/strict'
import test from 'node:test'
import { made, panel } from './map-rig.ts'

const turned = async (bots: number, projects: number, steps: number) => { const p = panel({ ...made(bots, projects), project: projects > 1 ? 'all' : '' }); await p.run(4000); for (let i = 0; i < steps; i++) { p.m.step(1, 0); await p.run(120) } await p.run(3000); return p }
const name = (p: any, id: string) => { const c = p.m.state.cards.find((c: any) => c.id === id); return 14 * c.k }

test('zooming in on a turned map, the card pointed at stays large enough to read all the way', async () => {
  for (const dy of [-20, -50, -100]) { const p = await turned(30, 3, 3), id = 'bot-002'; p.m.focus(id); await p.run(1000); assert.ok(name(p, id) > 7.75, 'it can be read')
    for (let i = 0; i < 3; i++) { const [x, y] = p.cards()[id]; p.hand('wheel', id, x, y, { deltaX: 0, deltaY: dy, deltaMode: 0 }); await p.run(400, () => assert.ok(name(p, id) > 7.75, `wheel ${dy}: ${name(p, id)}`)) } }
})
test('a card pointed at on a turned map can be read also when another one of its own circle stands right beside it', async () => {
  for (const [steps, id] of [[7, 'bot-008'], [9, 'bot-009']] as [number, string][]) { const p = await turned(9, 1, steps); assert.ok(name(p, id) < 6, 'small at rest ' + name(p, id)); p.m.focus(id); await p.run(1000); assert.ok(name(p, id) > 7.75, `${id}: ${name(p, id)}`); assert.ok(p.inside(id) > -.5, 'in the map') }
})
for (const shiftKey of [false, true]) test(`while a hand ${shiftKey ? 'moves' : 'turns'} the map the open details keep their bot and who belongs to it large; when they close meanwhile, not any more`, async () => {
  const p = await turned(9, 1, 4), id = 'bot-001', to = (type: string, x: number) => p.hand(type, null, x, 8, { shiftKey }); await p.open(id); p.m.focus(id, id); await p.run(3000)
  const all = () => p.m.state.cards.filter((c: any) => c.shown > .5 && c.k), was = new Map<string, number>(all().map((c: any) => [c.id, c.k])), least = () => Math.min(...all().map((c: any) => c.k / was.get(c.id)!)); let low = 1; const look = () => { low = Math.min(low, least()) }
  to('pointerdown', 8); for (const x of [15, 18]) { to('pointermove', x); await p.run(20, look) }
  await p.run(1500, look); assert.ok(low > .9, 'moved a little and held: a card shrank to ' + low)
  p.m.focus(null, null); await p.run(1500); assert.ok(least() < .8, 'the details closed: ' + least()); p.m.focus(id, id); await p.run(1500); assert.ok(least() > .9, 'and open again: ' + least())
  to('pointerup', 18); await p.run(1500, look); assert.ok(least() > .9, 'let go: ' + least())
})
