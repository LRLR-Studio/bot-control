// Fit after a deep zoom, with workers around a seated group with two guests.
// Use a fixed clock so the return crosses the same edges on every run.
import assert from 'node:assert/strict'
import test from 'node:test'
import { panel } from './map-rig.ts'
import { RAW, SEATS } from './two-projects.ts'

for (const width of [1200, 1570, 2128, 2560]) test('worker dots return smoothly to their original places at '+width, async () => {
  const raw = structuredClone(RAW)
  for (let i = 0; i < 2; i++) raw.bots['Guest'+i] = { project: 'harbor', group: 'docks', order: 15+i }
  const bots = Object.keys(raw.bots).map(id => ({ id, name: id }))
  const ids = bots.filter(b => raw.bots[b.id].group === 'docks').map(b => b.id)
  const counts = Object.fromEntries(ids.map((id, i) => [id, [4,3,5,2,4][i]]))
  const p = panel({ bots, raw, seats: SEATS, width, height: 900, project: 'harbor', wait: true })
  p.ev(`data={bots:${JSON.stringify(bots.map(b=>b.id))}}
    mapLeaves=id=>({chats:[],workers:Array.from({length:${JSON.stringify(counts)}[id]||0},
      (_,i)=>({key:'w'+i,name:'Test',sub:'',w:{},on:true}))})`)
  p.set(bots, raw)
  await p.run()
  const pos = (): number[][] => {
    const { cards, W, H } = p.m.state
    return cards.filter((c: any) => ids.includes(c.id)).flatMap((c: any) =>
      c.work.map((w: any) => [(w.x-c.x)/c.k, (w.y-c.y)/c.k, w.card,
        Number(c.shown > .5 && c.x > 0 && c.x < W && c.y > 0 && c.y < H)]))
  }
  const initial = pos(), cards = p.cards()
  assert.equal(initial.length, 18)
  p.m.look({ zoom: 3.5 })
  await p.run()
  p.m.whole()
  let before: number[][] | undefined, worst = 0, samples = 0
  await p.run(3000, () => {
    const now = pos()
    if (before) for (let i = 0; i < now.length; i++) {
      // Relative motion is comparable while the parent card is on screen in both frames.
      if (now[i][2] || before[i][2] || !now[i][3] || !before[i][3]) continue
      samples++
      worst = Math.max(worst, Math.hypot(now[i][0]-before[i][0], now[i][1]-before[i][1]))
    }
    before = now
  })
  assert.ok(samples > 0)
  assert.ok(worst < 30, 'dot jumped '+worst+' at '+width)
  assert.deepEqual(pos(), initial)
  assert.deepEqual(p.cards(), cards)
  assert.equal(p.waits(), 0)
})
