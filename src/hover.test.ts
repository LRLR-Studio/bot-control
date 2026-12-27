// What the pointer is on changes in one function (setHover), and one function (emphasis) says what is strong
// first: the chip's work, the bot, the line, the bot whose details are open.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const SRC = ['panel.js', 'panel-arrival.js', 'panel-usage.js', 'panel-map.js', 'panel-tabs.js', 'panel-hover.js'].map(f => readFileSync(new URL('./' + f, import.meta.url), 'utf8')).join('\n')
test('only setHover() changes what is hovered', () => {
  const body = /\nfunction setHover\([\s\S]*?\n}\n/.exec(SRC)?.[0]
  assert.ok(body)
  const rest = SRC.replace(body!, '').replace(/^let hoverBot=null,hoverWorkKey=null,hoverEdge=null;.*$/m, '')
  assert.deepEqual(rest.match(/\bhover(Bot|WorkKey|Edge)\s*=(?!=).{0,30}/g) || [], [])
})

// Where a line can be pointed at: over no card.
const LINE = `(() => { const m = map.getBoundingClientRect(); for (const l of botControlMap.state.lines) if (l.ends && !l.dec && l.al > .9) for (let i = 4; i < 17; i++) { const [p, q] = l.ends, x = m.left + p[0] + (q[0] - p[0]) * i / 20, y = m.top + p[1] + (q[1] - p[1]) * i / 20; if (y > 0 && document.elementFromPoint(x, y) === map) return [x, y, l.key] } })()`
const STRONG = `(() => { const f = emphasis(); return { kind: f?.kind || null, who: f?.bot || f?.edges?.join() || null, dim: [...map.querySelectorAll('.c3.dim')].filter(e => e.style.visibility === 'visible').map(e => e.querySelector('.node')).map(e => e.dataset.bot || 'ME').sort(), tip: !edgeTip.hidden } })()`

test('hover: chip, card, line and open details take turns in one order, on the map, the lines and the tooltip', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('hover-')
  try {
    const snap = team(now); snap.items = [item('id-harbor-boat', 604, 'in_progress', 'Alone', { at: now - 3 * 3600000, links: [{ id: 'w1', startedAt: now - 3600000, settledAt: null, state: 'working' }] })]
    await p.boot(snap)
    const [x, y, key] = await p.evalJs(LINE), line = async () => { await p.mouse('mouseMoved', x + 1, y); await p.mouse('mouseMoved', x, y); await sleep(300) }
    await line()
    const edge = await p.evalJs(STRONG), all = await p.evalJs(`[...map.querySelectorAll('.c3')].filter(e => e.style.visibility === 'visible').map(e => e.querySelector('.node')).map(e => e.dataset.bot || 'ME').sort()`)
    assert.deepEqual([edge.kind, edge.who, edge.tip], ['edge', key, true]); assert.deepEqual(edge.dim, all.filter((id: string) => !key.split('|').includes(id)), 'all but the two ends step back')
    // The keyboard goes to a card while the pointer rests on the line: the bot is strong everywhere, no tooltip.
    await p.evalJs(`document.querySelector('#map .node[data-bot="id-harbor-boat"] .face').focus({ preventScroll: true }); 0`); await sleep(60)
    const bot = await p.evalJs(STRONG)
    assert.deepEqual([bot.kind, bot.who, bot.dim.includes('id-harbor-boat'), bot.tip], ['bot', 'id-harbor-boat', false, false])
    // A chip comes before the bot whose details are open.
    await p.mouse('mouseMoved', 3, 3); await p.evalJs(`document.activeElement.blur(); openDetail('id-harbor-boat'); 0`); await sleep(400)
    assert.deepEqual(await p.evalJs(STRONG).then(r => [r.kind, r.who]), ['bot', 'id-harbor-boat'])
    await p.hover('#work-strip .ws-chip'); await sleep(60)
    assert.equal((await p.evalJs(STRONG)).kind, 'work')
    assert.equal(await p.evalJs(`document.querySelector('.ws-crumb').hidden`), false)
    await p.mouse('mouseMoved', 3, 3); await sleep(60)
    assert.deepEqual(await p.evalJs(STRONG).then(r => [r.kind, r.who]), ['bot', 'id-harbor-boat'])
    await p.evalJs(`closeDetail(); 0`); await sleep(400)
    assert.equal((await p.evalJs(STRONG)).kind, null)
    // The hover card opens from a card, stays when the pointer moves onto it and when new data comes.
    await p.hover('#map .node[data-bot="id-harbor-gift"] .face'); await p.waitFor(`document.getElementById('peek')?.hidden === false`)
    await p.hover('#peek', .5, .7); await p.evalJs(`__live({ flows: [{ ...data.flows[0], id: 'new1', a: 'id-harbor-mgr', b: 'id-harbor-gift', time: Date.now() }, ...data.flows] }); 0`); await sleep(500)
    assert.deepEqual(await p.evalJs(`[hoverBot, document.getElementById('peek').hidden]`), ['id-harbor-gift', false])
    await p.mouse('mouseMoved', 3, 3); await p.waitFor(`document.getElementById('peek').hidden && !hoverBot`)
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover: a press on the empty map ends what the keyboard pointed at, though the pointer rests there', { skip: !hasChrome, timeout: 60000 }, async () => {
  const p = await openPanel('bc-hover-blank-')
  try {
    await p.boot(team(Date.now()), { width: 1200, height: 900 }); await p.rest(); const [x, y] = await p.blank(); await p.mouse('mouseMoved', x - 2, y); await p.mouse('mouseMoved', x, y)
    await p.evalJs(`const f = [...map.querySelectorAll('.node:not(.me) .face')].find(f => getComputedStyle(f.closest('.c3')).visibility !== 'hidden'); f.focus(); 0`); await p.waitFor('hoverBot && !peek.hidden')
    await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(500)
    assert.deepEqual(await p.evalJs('[document.activeElement.id, hoverBot, peek.hidden]'), ['map', null, true])
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})
