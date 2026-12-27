// Lines at rest (map-scene.js tidy): each one can be told from the others.
import test from 'node:test'
import assert from 'node:assert/strict'

;(globalThis as any).window = globalThis
for (const f of ['map-layout', 'map-open-seats', 'map-open', 'map-scene']) await import(new URL(`./${f}.js`, import.meta.url).href)
const { tidy } = (globalThis as any).BotMapScene
const card = (id: string, x: number, y: number, w = 60, h = 17) => [id, x, y, w, h, false], line = (a: string, b: string, dec = false) => ({ key: a + '|' + b, a, b, dec })
const point = (c: any, f: number[]) => [c[1] + f[0] * c[3], c[2] + f[1] * c[4]]
// px along which line a stays within 9 px of line b
function together(a: number[][], b: number[][]) {
  const [p, q] = a, [r, s] = b, l = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [s[0] - r[0], s[1] - r[1]]; let n = 0
  for (let i = 0; i <= 200; i++) { const x = p[0] + (q[0] - p[0]) * i / 200, y = p[1] + (q[1] - p[1]) * i / 200, t = Math.max(0, Math.min(1, ((x - r[0]) * u[0] + (y - r[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2))); if (Math.hypot(x - r[0] - u[0] * t, y - r[1] - u[1] * t) < 9) n++ }
  return n * l / 200
}
test('two bots one behind the other: their lines to the owner stay two lines', () => {
  const cards = [card('ME', 0, 0, 62, 68), card('near', 8, -230), card('far', 20, -480), card('side', 300, -60)], lines = [line('near', 'ME'), line('far', 'ME', true), line('far', 'near'), line('side', 'ME')], m = tidy(cards, lines, 1), by = new Map(cards.map(c => [c[0], c]))
  const at = lines.map(l => { const f = m.get(l.key); return [point(by.get(l.a), f[0]), point(by.get(l.b), f[1])] })
  for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) assert.ok(together(at[i], at[j]) < 80, lines[i].key + ' and ' + lines[j].key + ': ' + together(at[i], at[j]))
})
// Every bot's line to the owner, one at a time, and each manager's lines to the shared bots.
test('no line of the owner passes a manager, and none passes the owner or a shared bot, whoever it comes from', () => {
  const O = (globalThis as any).BotMapOpen, L = (globalThis as any).BotMapLayout; let all = 0, bent = 0
  for (const counts of [[9, 8], [9, 8, 7, 6], [12, 11, 10]]) for (const sub of [false, true]) for (const [W, H] of [[1584, 640], [1084, 560], [744, 1060]]) {
    const bots: any[] = [{ id: 'top', proj: '', grp: '', dock: 'top', w: 100 }, { id: 'low', proj: '', grp: '', dock: 'low', w: 100 }]
    counts.forEach((n, p) => { for (let j = 0; j < n; j++) bots.push({ id: `p${p}-${j}`, proj: 'p' + p, grp: sub ? ['coordination', 'b', 'c'][j % 3] : '', dock: '', lead: j === 0, w: 90 + j * 13 % 90 }) })
    const inp = { view: 'all', style: 'scatter', bots, projects: counts.map((_, p) => ({ id: 'p' + p, title: 'Project ' + p, dir: ['left', 'right', 'up', 'down'][p], groups: ['coordination', 'b', 'c'].map(id => ({ id, title: id })) })) }
    const q = O.place(O.run(O.solve(inp, O.shapeFor(W, H))), W, H, bots.map(b => b.id)), K = q.base, kind = new Map(bots.map(b => [b.id, b.dock ? 2 : b.lead ? 1 : 0]))
    const cards = [['ME', q.me.x * K, q.me.y * K, 62 * K, 68 * K, false, false, 2], ...[...q.seats].map(([id, s]: any) => [id, s.x * K, s.y * K, s.w * s.k * K / 2, s.h * s.k * K / 2, false, false, kind.get(id)])], by = new Map(cards.map(c => [c[0], c]))
    for (const l of [...bots.map(b => line(b.id, 'ME', true)), ...bots.filter(b => b.lead).flatMap(b => [line(b.id, 'top'), line(b.id, 'low')])]) {
      const [f, g, bow] = tidy(cards, [l], K).get(l.key), a = point(by.get(l.a), f), b = point(by.get(l.b), g), d = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(d[0], d[1]); all++; if (bow) bent++
      let p = a; for (let i = 1; i <= 24; i++) { const u = i / 24, o = 4 * u * (1 - u) * bow, r = [a[0] + d[0] * u - d[1] / n * o, a[1] + d[1] * u + d[0] / n * o]
        for (const c of cards as any[]) if (c[0] !== l.a && c[0] !== l.b && (c[7] === 2 || c[7] === 1 && l.b === 'ME')) assert.ok(!L.segHits(...p, ...r, c[1] - c[3], c[2] - c[4], c[1] + c[3], c[2] + c[4]), `${counts} ${sub} ${W}: ${l.key} passes ${c[0]}`); p = r }
    }
  }
  console.log(`lines: ${all}, bent ${bent}`); assert.ok(bent < all * .15)
})
test('45 bots and 45 lines are done within a frame', () => {
  const cards = [card('ME', 0, 0, 62, 68), ...Array.from({ length: 45 }, (_, i) => card('b' + i, (i % 9 - 4) * 170, (Math.floor(i / 9) - 2) * 120 + 60))], lines = Array.from({ length: 45 }, (_, i) => line('b' + i, i % 3 ? 'b' + (i * 7 + 5) % 45 : 'ME', i % 6 === 0)).filter(l => l.a !== l.b)
  tidy(cards, lines, 1); const t = performance.now(); tidy(cards, lines, 1); const ms = performance.now() - t; console.log('tidy: ' + ms.toFixed(1) + ' ms'); assert.ok(ms < 60, ms + ' ms')
})
