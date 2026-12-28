// The bot map in a real browser: how it changes sides, when it draws, bots that come and go, the list form, and the one
// purple of a decision.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, worker, live, PLACES, OVER, unhover, withPanel, goTab } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }, now = Date.now(), none = (e: string[]) => assert.deepEqual(e, [])

test('map: a tab press glides and a weak sideways swipe goes over once; lines stay on both cards on the way; near a group the same swipe moves the map', opt, () => withPanel('map-side-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900, motion: true }); await p.rest()
  // Per frame: the camera, the shown project, and how far any line's end is from the edge of its card.
  const REC = `window.__rec = []; window.__on = true; (function f() { if (!__on) return; const s = botControlMap.state, c = new Map(s.cards.map(c => [c.id, c])); let m = 0
    for (const l of s.lines) if (l.ends) for (const [i, id] of [[0, l.a], [1, l.b]]) { const b = c.get(id), x = Math.abs(l.ends[i][0] - b.x) - b.w / 2, y = Math.abs(l.ends[i][1] - b.y) - b.h / 2; if (Math.abs(b.x) < 4000) m = Math.max(m, x > 0 || y > 0 ? Math.hypot(Math.max(0, x), Math.max(0, y)) : -Math.max(x, y)) }
    __rec.push([s.cam.x, s.side, m]); requestAnimationFrame(f) })(); 0`
  for (const tab of ['meadow', 'harbor']) {
    await p.evalJs(REC); await p.press('#ptab-' + tab); await sleep(120); await p.rest(); const rec: any[] = await p.evalJs('__on = false, __rec'), dir = tab === 'meadow' ? 1 : -1
    assert.ok(new Set(rec.map(r => r[0].toFixed(0))).size > 10, tab + ' glides'); for (let i = 1; i < rec.length; i++) assert.ok((rec[i][0] - rec[i - 1][0]) * dir > -.5, tab + ': no step back')
    assert.ok(Math.max(...rec.map(r => r[2])) < 1.5, `${tab}: lines on their cards (${Math.max(...rec.map(r => r[2])).toFixed(2)} px)`)
  }
  const [x, y] = await p.blank(), side = () => p.evalJs('ui.project')
  for (let i = 0; i < 12; i++) { await p.wheel(x, y, i < 3 ? 8 : 60); await sleep(8) } assert.equal(await side(), 'meadow'); await p.rest(); await sleep(250); assert.equal(await side(), 'meadow', 'one swipe, one step')
  await p.wheel(x, y, 10, 30); await p.wheel(x, y, 10, 30); await sleep(60); assert.equal(await side(), 'meadow', 'a wobble of a wheel that goes down is no swipe'); await p.evalJs('scrollTo(0, 0); 0'); await sleep(250)
  await p.wheel(x, y, -26); assert.equal(await side(), 'harbor'); await p.rest(); await sleep(250)
  // Near a group.
  await p.evalJs(`[...map.querySelectorAll('.gl')].find(e => e.style.visibility === 'visible').click(); 0`); await p.rest(); const a = await p.map(); assert.equal(a.orbit, false)
  await p.wheel(800, 500, 60); await p.wheel(800, 500, 60); await p.rest(); const b = await p.map(); assert.deepEqual([b.side, Math.abs(b.cam.x - a.cam.x) > 20], ['harbor', true])
  // The details narrow the map: the project and the page stay.
  await p.key('Escape'); await p.rest(); await p.press('#map .node[data-bot="id-harbor-mgr"] .face'); await p.waitFor(`ui.selected === 'id-harbor-mgr'`); await sleep(300); await p.key('Escape'); await p.waitFor('!ui.selected'); await unhover(p); assert.deepEqual([await side(), (await p.map()).front], ['harbor', true])
}))

test('map: at rest it draws nothing, hidden it stops, and hours of news leave no more elements than they show', opt, () => withPanel('map-rest-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900, motion: true }); await unhover(p)
  const frames = async () => (await p.map()).frames, a = await frames(); await sleep(700); assert.equal(await frames(), a, 'at rest')
  await p.evalJs(`tabTo('now'); 0`); await sleep(100); const b = await frames(); await p.evalJs(live({ workers: [worker('id-harbor-gift', 1)], busy: ['id-harbor-boat'] })); await sleep(300); assert.equal(await frames(), b, 'on the Work tab')
  await p.evalJs(`tabTo('map'); 0`); await p.rest(); assert.ok(await frames() > b); assert.equal(await p.evalJs(`document.querySelectorAll('#map .gwk.on').length`), 1)
  // 400 reads: workers come and go, bots talk.
  const count = `[document.querySelectorAll('#map *').length, botControlMap.state.lines.length]`
  const run = (n: number) => p.evalJs(`(async () => { const s = JSON.parse(JSON.stringify(__snap)), t = Date.now(); for (let i = 0; i < ${n}; i++) { const w = Array.from({ length: i % 9 }, (_, k) => ['id-meadow-ott', 900 + i + k, 'W' + i, 'In progress', t, '', null, '', 'x' + i + '-' + k])
    __live({ workers: w, flows: [{ ...s.flows[0], id: 'n' + i, a: 'id-harbor-mgr', b: 'id-harbor-gift', time: Date.now() }, ...s.flows] }); if (i % 8 === 0) await new Promise(r => setTimeout(r, 4)) } __live({ workers: [], flows: s.flows }); return 0 })()`)
  await run(20); await sleep(400); await p.rest(); await sleep(3200); const first = await p.evalJs(count); await run(400); await sleep(400); await p.rest(); await sleep(3200); assert.deepEqual(await p.evalJs(count), first)
}))

test('map: a new bot, one of a group nobody knows and one that leaves: the others stay to the pixel; narrow is a list with full names', opt, () => withPanel('map-bots-', none, async p => {
  await p.boot(team(now), { width: 1600, height: 900 }); await unhover(p); const first = await p.evalJs(PLACES)
  const s = await p.evalJs('JSON.parse(JSON.stringify(__snap))'), add = (id: string, project: string, group: string) => { s.bots.push(id); s.meta[id] = { ...s.meta['id-harbor-gift'], id, name: id, display: id, folder: id, project, group, place: group, order: 90 }; s.icons[id] = 'bot'; s.home[id] = 'tok-' + id; s.chats[id] = [] }
  add('newcomer', 'harbor', 'docks'); add('stranger', 'harbor', 'never_seen'); add('mystery', 'shared', 'ungrouped')
  const roster = () => live({ bots: s.bots, meta: s.meta, icons: s.icons, home: s.home, chats: s.chats })
  await p.evalJs(roster()); await sleep(60); await p.rest(); const at = await p.evalJs(PLACES); for (const k of Object.keys(first)) assert.deepEqual(at[k], first[k], 'new bots: ' + k)
  for (const id of ['newcomer', 'stranger', 'mystery']) assert.ok(at[id], id + ' is on the map'); assert.ok(await p.evalJs(OVER) <= 0)
  s.bots = s.bots.filter((b: string) => b !== 'newcomer' && b !== 'id-harbor-crew'); await p.evalJs(roster()); await sleep(60); await p.rest(); const left = await p.evalJs(PLACES); assert.ok(!left.newcomer && !left['id-harbor-crew']); for (const k of Object.keys(first)) if (left[k]) assert.deepEqual(left[k], first[k], 'one left: ' + k)
  for (const [width, flat] of [[600, true], [340, true], [1200, false]] as [number, boolean][]) {
    await p.size(width, 900); await sleep(250); await p.rest(); const v = await p.evalJs(`({ list: botControlMap.state.list, over: document.documentElement.scrollWidth - innerWidth, small: Math.min(...[...document.querySelectorAll('#map .node:not(.me) .name,.bl-name')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => parseFloat(getComputedStyle(e).fontSize) * e.getBoundingClientRect().width / e.offsetWidth)) })`)
    assert.equal(v.list, flat, width + ' is a list'); assert.ok(v.over <= 0, `${width}: no sideways scroll (${v.over})`); assert.ok(v.small >= (flat ? 12 : 8), `${width}: the smallest name is ${v.small.toFixed(1)} px`); assert.ok(await p.evalJs(OVER) <= 0, width + ': no card on another')
  }
}))

test('map: all that says a decision waits for Sam is the same purple, readable in both themes', opt, () => withPanel('map-purple-', none, async p => {
  for (const theme of ['dark', 'light']) {
    const s: any = team(now); s.items = [item('id-harbor-boat', 604, 'needs_you', 'Pick one', { createdAt: now }, 'Which way?')]
    await p.boot(s, { width: 1600, height: 900, theme }); await p.evalJs(`theme(${theme === 'dark'}); 0`); await p.rest()
    const v = await p.evalJs(`(() => { const c = (q, k = 'color') => { const e = document.querySelector(q); return e ? getComputedStyle(e)[k] : 'missing ' + q }, d = document.createElement('i'); d.style.color = 'var(--owner)'; document.body.append(d); const sam = getComputedStyle(d).color; d.style.color = 'var(--bg)'; const bg = getComputedStyle(d).color; d.remove()
      return { sam, bg, all: { card: c('.node.me .me-d'), box: c('.node.me .me-box', 'borderTopColor'), project: c('#ptab-harbor .pt-dec'), work: c('.tabs .t-s .n-att'), node: c('.node[data-bot="id-harbor-boat"]', 'borderTopColor'), mark: c('.node[data-bot="id-harbor-boat"] .att') }, dec: botControlMap.state.lines.filter(l => l.dec).length } })()`)
    const rgb = (x: any) => { const n = String(x).match(/[\d.]+/g)!.slice(0, 3).map(Number); return (String(x).startsWith('color') ? n.map(c => Math.round(c * 255)) : n).join() }
    for (const [k, x] of Object.entries(v.all)) assert.equal(rgb(x), rgb(v.sam), `${theme}: ${k}`); assert.equal(v.dec, 1)
    const lum = (s: string) => { const [r, g, b] = s.match(/[\d.]+/g)!.slice(0, 3).map(n => { const c = +n / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }, [a, b] = [lum(v.sam), lum(v.bg)].sort((x, y) => y - x)
    assert.ok((a + .05) / (b + .05) >= 4.5, `${theme}: contrast ${((a + .05) / (b + .05)).toFixed(1)}`)
  }
}))

test('map: a line wears the colour of who it belongs to: purple for Sam, blue for Harbor, orange for Meadow, grey between LEAD and HELPER; both themes', opt, () => withPanel('map-lines-', none, async p => {
  const s: any = team(now), f = (id: string, a: string, b: string) => s.flows.push({ id, a, b, kind: a === 'ME' ? 4 : 2, time: now - 60000, title: id, waiting: false, inferred: false, answered: 0 })
  f('x1', 'id-helper', 'id-meadow-mgr'); f('x2', 'id-lead', 'id-harbor-mgr'); f('x3', 'ME', 'id-harbor-mgr'); f('x4', 'id-meadow-mgr', 'id-harbor-mgr'); f('x5', 'ME', 'id-harbor-boat'); f('x6', 'ME', 'id-meadow-ott')
  for (const theme of ['dark', 'light']) {
    await p.boot(s, { width: 1600, height: 900, theme }); await p.evalJs(`theme(${theme === 'dark'}); 0`)
    for (const tab of ['harbor', 'meadow']) {
      await goTab(p, tab); await unhover(p)
      // The strongest pixel across each line, where no card and no other line is near: [key, hue, saturation].
      const seen: [string, number, number][] = await p.evalJs(`(() => { const s = botControlMap.state, cv = map.querySelector('canvas'), g = cv.getContext('2d'), d = cv.width / s.W, m = map.getBoundingClientRect(), L = s.lines.filter(l => l.ends && l.al > .9 && !l.dec), out = []
        const gap = (l, x, y) => { const [p, q] = l.ends, dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) }
        for (const l of L) for (const u of [.5, .4, .6, .3, .7, .2, .8, .12, .88]) { const [p, q] = l.ends, x = p[0] + (q[0] - p[0]) * u, y = p[1] + (q[1] - p[1]) * u
          if (x < 5 || x > s.W - 5 || document.elementFromPoint(x + m.left, y + m.top) !== map || L.some(o => o !== l && gap(o, x, y) < 14)) continue
          const i = g.getImageData(Math.round(x * d) - 4, Math.round(y * d) - 4, 9, 9).data; let b = [0, 0, 0, 0]; for (let k = 0; k < i.length; k += 4) if (i[k + 3] > b[3]) b = [...i.slice(k, k + 4)]; if (b[3] < 60) continue
          const [r, G, B] = b, hi = Math.max(r, G, B), lo = Math.min(r, G, B), c = hi - lo, h = !c ? 0 : hi === r ? 60 * ((G - B) / c) : hi === G ? 60 * (2 + (B - r) / c) : 60 * (4 + (r - G) / c); out.push([l.key, (h + 360) % 360, c / hi]); break }
        return out })()`)
      const kinds = new Set<string>()
      for (const [key, hue, sat] of seen) {
        const kind = /ME/.test(key) ? 'sam' : /meadow/.test(key) ? 'meadow' : /harbor/.test(key) ? 'harbor' : 'shared', [a, b] = { sam: [235, 285], meadow: [10, 40], harbor: [200, 230], shared: [0, 360] }[kind]!; kinds.add(kind)
        if (kind === 'shared') assert.ok(sat < .3, `${theme} ${key}: grey (${sat.toFixed(2)})`); else assert.ok((hue >= a && hue <= b) || (hue + 360 >= a && hue + 360 <= b), `${theme} ${tab} ${key}: hue ${hue.toFixed(0)} is ${kind}'s`)
      }
      assert.ok(kinds.has('sam') && kinds.has(tab), `${theme} ${tab}: read ${seen.map(x => x[0]).join()}`)
      // The two managers' line runs behind the owner: it ends before the card, so only purple touches the owner.
      const near = await p.evalJs(`(() => { const s = botControlMap.state, me = s.cards.find(c => c.id === 'ME'), mgr = s.cards.find(c => c.id === 'id-${tab}-mgr'), k = Math.sign(mgr.x - me.x), l = s.lines.find(l => l.key === 'id-harbor-mgr|id-meadow-mgr'), edge = me.x + k * me.w / 2, seen = l.seen.map(p => p[0]).sort((a, b) => k * (a - b))[0]; return k * (seen - edge) })()`)
      assert.ok(near > 20, `${theme} ${tab}: ends ${near} px before Sam`)
    }
  }
}))
