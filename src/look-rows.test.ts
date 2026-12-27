// The newer rows of Look and Map in the settings, pressed with a real mouse: Clock, Open on, Lines stay, Places. Each does what it says
// at once, and back again leaves the screen as it was.
import { test, assert } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { goTab, item, OVER, team, withPanel } from './panel-helper.ts'
import './state.js'

const S = (globalThis as any).BotState, skip = { skip: !hasChrome && 'no Chrome', timeout: 120000 }, none = (e: string[]) => assert.deepEqual(e, []), H = 3600000
const rest = async (p: any) => { if (await p.evalJs('!!window.botControlMap')) await p.rest() } // opened on Work there is no map yet
const open = async (p: any) => { await p.press('#settings', 0, .5, .5); await sleep(150); await rest(p) }
const pick = async (p: any, key: string, v: string) => { const b = `[data-pref="${key}"][data-v="${v}"]`; await p.evalJs(`document.querySelector('${b}').scrollIntoView({ block: 'center' }); 0`); await p.press(b, 0, .5, .5); await sleep(100); await rest(p) }

// ---- Clock ----
const HALVES = ['until 2:30 pm', '12/28 2:30 pm', 'at 5:00 PM', 'until 12:30 am', '오후 2:30까지', '12월 28일 오후 2시 30분', '12-28 오후 2:00', 'at 9:00 a.m.', '12:15 p.m. today', 'at 14:30 pm']
test('12-hour: every way a time is written has am or pm, midnight and noon are 12; back on 24-hour all are as before', () => {
  const at = (h: number, m = 0) => Date.UTC(2026, 8, 30, h, m), all = (t: number) => [S.formatTime(t), S.formatDateTime(t), S.formatHm(t), S.formatHour(t), S.formatMdHm(t), S.formatMonthDayTime(t), S.formatChipTime(t), S.formatTz(t, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), S.formatTz(t, { month: 'short', day: 'numeric' })]
  const was = S.timeZone(); S.setTimeZone('UTC')
  try {
    const before = [0, 9, 12, 15].map(h => all(at(h, 5))); assert.deepEqual(before[3], ['15:05', '30 Sept, 15:05', '15:05', '15:05', 'Sep 30 15:05', 'Sep 30 15:05', '09-30 15:05', 'Wed 15:05', '30 Sept'])
    assert.equal(S.formatHour(at(6)), '06')
    S.setClock('12h'); assert.deepEqual(all(at(15, 5)), ['3:05 pm', '30 Sept, 3:05 pm', '3:05 pm', '3:05 pm', 'Sep 30 3:05 pm', 'Sep 30 3:05 pm', '09-30 3:05 pm', 'Wed 3:05 pm', '30 Sept'])
    assert.deepEqual([0, 6, 12, 18].map(h => S.formatHour(at(h))), ['12 am', '6 am', '12 pm', '6 pm']); assert.deepEqual([S.formatTime(at(0, 5)), S.formatTime(at(12, 5))], ['12:05 am', '12:05 pm'])
    assert.deepEqual([S.waitChip('until 12-18 14:30', 0, '', {}).when, S.waitChip('at 09:05', 0, '', {}).when], ['12-18 2:30 pm', '9:05 am'])
    assert.deepEqual(HALVES.map(n => S.waitChip(n, 0, '', {}).when), ['2:30 pm', '12-28 2:30 pm', '5:00 pm', '12:30 am', '2:30 pm', '12-28 2:30 pm', '12-28 2:00 pm', '9:00 am', '12:15 pm', '2:30 pm'])
    assert.deepEqual(S.tzParts(at(15, 5)).h, 15, 'what is worked out stays')
    S.setClock('24h'); assert.deepEqual([0, 9, 12, 15].map(h => all(at(h, 5))), before); assert.equal(S.waitChip('at 09:05', 0, '', {}).when, '09:05')
    assert.deepEqual(HALVES.map(n => S.waitChip(n, 0, '', {}).when), ['14:30', '12-28 14:30', '17:00', '00:30', '14:30', '12-28 14:30', '12-28 14:00', '09:00', '12:15', '14:30'], 'a note says am or pm on any clock')
  } finally { S.setClock('24h'); S.setTimeZone(was) }
})
test('the clock in the settings: Work, its open rows, Usage and the header follow at once without a row flashing, nothing is cut, and it is kept', skip, () => withPanel('bc-clock-', none, async p => {
  const now = Date.now(), events = [now - 2 * H, now - 30 * H, Date.UTC(2026, 8, 28, 12, 58), Date.UTC(2026, 8, 28, 22, 58)].map((at, i) => ({ at, kind: 'handoff', actor: 'id-harbor-mgr', to: 'id-harbor-boat', text: 'Step ' + i }))
  const snap = { ...team(now), items: [item('id-harbor-boat', 5, 'in_progress', 'Paint the boat', { events, at: now - 90 * H })] }, usage = { v: 1, at: now, models: [{ id: 'claude-opus-5-6', hours: [], today: [900, 900, 0, 0], week: [900, 900, 0, 0] }], agents: [], totals: { today: [900, 900, 0, 0], week: [900, 900, 0, 0] }, plans: {}, limits: [{ provider: 'claude', window: 'weekly', minutes: 10080, used: 40, left: 60, resetsAt: Date.UTC(2026, 8, 30, 22, 58), at: now, stale: false }], sources: {} }
  const words = `(({ innerText: a }, { innerText: b }, c) => [a, b, c.textContent].join('\\n'))(document.querySelector('#now'), document.querySelector('#usage'), document.querySelector('#stamp'))`
  const cut = `[...document.querySelectorAll('#now .tt, #usage .ul-r')].filter(e => e.offsetWidth && (e.scrollWidth > e.clientWidth + 1 || e.classList.contains('tt') && e.firstChild.getBoundingClientRect().right > e.nextSibling.getBoundingClientRect().left - 3)).map(e => e.textContent)`
  for (const width of [1200, 340]) {
    await p.boot(snap, { width, motion: true, usage, stored: { uiState: { v: 2, at: now, project: 'harbor', tab: 'now' } } }); await p.evalJs(`BotState.setTimeZone('UTC'); loadUsage(true); 0`); await sleep(200)
    await p.evalJs(`document.querySelector('#now .task .main').click(); 0`); await sleep(300); await p.waitFor(`document.querySelectorAll('#now .tt').length === 5`)
    const was = await p.evalJs(words); assert.doesNotMatch(was, /\d [ap]m\b/); assert.deepEqual(await p.evalJs(cut), [], '24-hour at ' + width)
    await open(p); await p.evalJs(`window.__flash = 0; new MutationObserver(l => { for (const m of l) if (m.target.matches?.('.task.changed, .task.enter')) __flash++ }).observe(document.querySelector('#now'), { subtree: true, attributes: true, attributeFilter: ['class'] }); 0`)
    await pick(p, 'clock', '12h'); await p.key('Escape'); await sleep(350)
    const then = await p.evalJs(words); assert.ok((then.match(/\d [ap]m\b/g) || []).length >= 6, then); assert.doesNotMatch(then, /\b\d\d:\d\d(?! [ap]m)/); assert.deepEqual(await p.evalJs(cut), [], '12-hour at ' + width); assert.equal(await p.evalJs('__flash'), 0)
    await open(p); await pick(p, 'clock', '24h'); await p.key('Escape'); await sleep(350); assert.equal((await p.evalJs(words)).replace(/\d\d:\d\d$/, ''), was.replace(/\d\d:\d\d$/, ''))
  }
  await p.boot(snap, { stored: { 'prefs:v1': { v: 1, clock: '12h' } } }); assert.match(await p.evalJs(`document.querySelector('#stamp').textContent`), /\d [ap]m$/, 'in the first picture')
}))

// ---- Open on ----
test('Open on: Bots or Work is what is seen first, whatever was open last; Where I was, and nothing chosen, is as before', skip, () => withPanel('bc-open-', none, async p => {
  const now = Date.now(), snap = { ...team(now), items: [item('id-harbor-boat', 5, 'in_progress', 'Paint the boat')] }, seen = `[ui.tab, document.querySelector('#tab-now').getAttribute('aria-selected'), !!document.querySelector('#map').offsetWidth, !!document.querySelector('#now').offsetWidth, ui.project, ui.selected || null]`
  const left = { map: ['map', 'false', true, false], now: ['now', 'true', false, true] } as any
  for (const [open_, tab, age, want] of [[null, 'now', 0, 'now'], ['last', 'now', 0, 'now'], ['last', 'map', 0, 'map'], ['last', 'now', 13 * H, 'map'], ['bots', 'now', 0, 'map'], ['work', 'map', 0, 'now'], ['work', 'map', 13 * H, 'now'], ['work', '', 0, 'now']] as any) {
    await p.boot(snap, { all: !tab, stored: { ...(tab ? { uiState: { v: 2, at: now - age, project: 'meadow', tab, selected: 'id-meadow-lan' } } : {}), ...(open_ ? { 'prefs:v1': { v: 1, open: open_ } } : {}) } }); assert.deepEqual(await p.evalJs(seen), [...left[want], tab ? 'meadow' : 'all', tab && !age ? 'id-meadow-lan' : null], [open_, tab, age].join())
  }
  // Chosen while it is up, it changes nothing until the next time.
  await p.boot(snap, { stored: { uiState: { v: 2, at: now, project: 'harbor', tab: 'map' } } }); await open(p); await pick(p, 'open', 'work'); assert.equal(await p.evalJs('ui.tab'), 'map')
}))

// ---- Lines stay ----
const shownFor = (n = 1) => { let h = 0; for (; h < 24; h += .1) if (!S.mapEdges(['A', 'B'], Array.from({ length: n }, (_, i) => ({ id: 'm' + i, a: 'A', b: 'B', kind: 2, time: 1e12 - h * H })), [], 1e12).some((e: any) => e.w >= S.TRACE_MIN)) break; return +h.toFixed(1) }
test('Lines stay: a single message is seen for about 3 hours, 10 hours or a day, and nothing older than a day comes back', () => {
  try {
    assert.equal(shownFor(), 9.7); S.setTraces('3h'); assert.equal(shownFor(), 2.9); assert.ok(shownFor(8) < 6); S.setTraces('day'); assert.ok(shownFor() >= 23.9, String(shownFor()))
    assert.deepEqual(S.mapEdges(['A', 'B'], [{ id: 'm', a: 'A', b: 'B', kind: 2, time: 1e12 - 24.1 * H }], [], 1e12), [])
    S.setTraces('what?'); assert.equal(shownFor(), 9.7, 'a value nobody knows is the usual time')
  } finally { S.setTraces('10h') }
})
test('Lines stay on the map: lines come and go with the choice, no card moves, and Reset takes it back', skip, () => withPanel('bc-traces-', none, async p => {
  const now = Date.now(), snap: any = team(now), at = (id: string, h: number) => { snap.flows.find((f: any) => f.id === id).time = now - h * H }; at('m3', 1); at('m4', 6); at('m5', 20)
  const lines = `botControlMap.state.lines.filter(l => !l.dec).map(l => l.key).sort()`, cards = `botControlMap.state.cards.map(c => [c.id, Math.round(c.x), Math.round(c.y), Math.round(c.w)])`
  await p.boot(snap); await open(p); const was = await p.evalJs(cards), usual = await p.evalJs(lines), has = (l: string[], a: string, b: string) => l.includes([a, b].sort().join('|'))
  const seen = (l: string[]) => [has(l, 'id-lead', 'id-helper'), has(l, 'id-harbor-mgr', 'id-harbor-boat'), has(l, 'id-harbor-gift', 'id-harbor-cargo')]; assert.deepEqual(seen(usual), [true, true, false])
  for (const [v, want] of [['3h', [true, false, false]], ['day', [true, true, true]], ['10h', [true, true, false]], ['day', [true, true, true]]] as any) { await pick(p, 'traces', v); await sleep(400); assert.deepEqual(seen(await p.evalJs(lines)), want, v); assert.deepEqual(await p.evalJs(cards), was) }
  await p.evalJs(`document.querySelector('#set-reset').scrollIntoView({ block: 'center' }); 0`); await p.press('#set-reset', 0, .5, .5); await sleep(500); assert.deepEqual(await p.evalJs(lines), usual); assert.deepEqual(await p.evalJs(cards), was)
}))

// ---- Places ----
test('Places: Automatic lays the projects’ tabs out anew, as a panel opened that way does; back on Fixed every card is where it was, to the pixel', skip, () => withPanel('bc-places-', none, async p => {
  const snap = team(Date.now()), cards = `Object.fromEntries(botControlMap.state.cards.filter(c => c.shown > .5).map(c => [c.id, [c.x, c.y, c.w].map(v => +v.toFixed(2))]))`, at = async () => { await sleep(300); await p.rest(); return p.evalJs(cards) }
  for (const [width, height] of [[1200, 900], [2128, 1000], [860, 1360]]) {
    await p.boot(snap, { all: true, width, height }); await goTab(p, 'harbor'); await open(p); const harbor = await at(); await goTab(p, 'meadow'); const meadow = await at(); await goTab(p, 'all'); const all = await at(); await goTab(p, 'harbor')
    const fixed = await at(); assert.deepEqual(fixed, harbor, 'the way there and back')
    await pick(p, 'places', 'auto'); const auto = await at(); assert.notDeepEqual(auto, harbor); assert.deepEqual(Object.keys(auto).sort(), Object.keys(harbor).sort(), 'the same bots'); assert.ok(await p.evalJs(OVER) <= 1, 'no card on another')
    assert.equal(await p.evalJs(`!!document.querySelector('[data-pref=places]')`), true, 'the way back stays there')
    await goTab(p, 'all'); assert.deepEqual(await at(), all, 'the tab All has no fixed places'); await goTab(p, 'harbor'); assert.deepEqual(await at(), auto)
    await pick(p, 'places', 'file'); assert.deepEqual(await at(), harbor, 'back at ' + width); await goTab(p, 'meadow'); assert.deepEqual(await at(), meadow)
    const plans = await p.evalJs('mapPlans'); await p.boot(snap, { all: true, width, height, plans, stored: { 'prefs:v1': { v: 1, places: 'auto' } } }); await goTab(p, 'harbor'); await open(p); assert.deepEqual(await at(), auto, 'opened that way at ' + width)
  }
}))
test('Places stands there only when the file names places', skip, () => withPanel('bc-places-none-', none, async p => {
  const snap: any = team(Date.now()); snap.layout = { ...snap.layout, seats: undefined, rev: 'plain' }; await p.boot(snap); await open(p); assert.equal(await p.evalJs(`!!document.querySelector('[data-pref=places]')`), false)
}))
