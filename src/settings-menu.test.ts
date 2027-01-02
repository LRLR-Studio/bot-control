// The settings menu, pressed with a real mouse and real keys, and what each choice does on the page: theme, motion, what is
// read, Reset, the line for new installs, and what the page remembers longer than half a day.
import { test, assert } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, item, withPanel, PLACES } from './panel-helper.ts'
import { LAYOUT } from './two-projects.ts'
import './layout.js'

const skip = { skip: !hasChrome && 'no Chrome' }, none = (e: string[]) => assert.deepEqual(e, [])
const ROWS = `[...document.querySelectorAll('#set-rows .set-row')].map(e => e.querySelector('[data-pref]')?.dataset.pref).filter(Boolean)`
const MENU = `!document.querySelector('#settings-menu').hidden`
const CHOSEN = `Object.fromEntries([...document.querySelectorAll('#set-rows [aria-checked=true]')].map(b => [b.dataset.pref, b.dataset.v]))`
const FOCUS = `(e => e.dataset.pref ? e.dataset.pref + ' ' + e.dataset.v : e.id)(document.activeElement)`
const SENT = `__reqs.filter(r => r[0] === 'setPrefs').map(r => r[1])`
const btn = (key: string, v: string) => `[data-pref="${key}"][data-v="${v}"]`
const usage = (now: number) => ({ v: 1, at: now, models: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, plans: {}, limits: [{ provider: 'claude', window: 'weekly', minutes: 10080, used: 40, left: 60, resetsAt: now + 86400000, at: now, stale: false }], sources: {} })
const pick = async (p: any, key: string, v: string) => { await p.evalJs(`document.querySelector('${btn(key, v).replace(/"/g, '\\"')}').scrollIntoView({ block: 'nearest' }); 0`); await p.evalJs('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))'); await p.press(btn(key, v), 0, .5, .5); await sleep(60) }
const bare = (now: number, projects: any[]) => { const s: any = team(now); s.layout = (globalThis as any).BotLayout.view({ ...LAYOUT, projects }, { rev: 'p' + projects.length }); return s }

test('the settings open beside the map or, in a narrow window, over it; every row can be reached with the mouse, and nothing is cut', skip, () => withPanel('bc-menu-', none, async p => {
  for (const [width, height] of [[1200, 900], [340, 800], [340, 420]]) {
    await p.boot(team(Date.now()), { width, height, remaining: true })
    await p.press('#settings', 0, .5, .5); await sleep(80)
    assert.deepEqual(await p.evalJs(ROWS), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'groupCircles', 'projectAreas', 'allTab', 'traces', 'places', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers'], 'two projects with groups: no Map layout')
    assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#set-rows .set-g')].map(e => e.textContent)`), ['Look', 'Map', 'Outside the panel', 'What is read'])
    const cut = await p.evalJs(`(() => { const m = document.querySelector('#settings-menu'), b = m.getBoundingClientRect(), bad = []
      if (b.left < 0 || b.right > innerWidth || innerWidth < 600 && b.bottom > innerHeight || m.scrollWidth > m.clientWidth) bad.push('menu ' + [b.left, b.right, b.bottom, m.scrollWidth, m.clientWidth])
      for (const e of m.querySelectorAll('button, p, h3, .set-n')) { if (!e.getClientRects().length) continue; const r = e.getBoundingClientRect(); if (r.left < b.left - .5 || r.right > b.right + .5 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') bad.push(e.textContent) }
      if (document.documentElement.scrollWidth > innerWidth) bad.push('page'); return bad })()`)
    assert.deepEqual(cut, [], width + 'x' + height)
    // The browser view stands first; a line of help is two lines at most.
    if (width === 1200) assert.deepEqual(await p.evalJs(`(m => [m.querySelector('#s-main').firstElementChild.id, Math.max(...[...m.querySelectorAll('.set-h:not([hidden])')].map(e => e.clientHeight / 16))])(document.querySelector('#s-body'))`), ['web-open', 2])
    assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#set-rows .set-h:not([hidden])')].map(e => e.id).filter(Boolean)`), ['set-h-motion', 'set-h-usage', 'set-h-prompts'])
    assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#set-rows [role=radiogroup]')].map(e => [...e.children].map(b => b.dataset.v).join(' ')).filter(t => /\\boff\\b/.test(t) && !/off$/.test(t))`), [], 'Off is the last word of every row that has it')
    for (const [key, v] of [['motion', 'calm'], ['completedPreview', '20'], ['otherReply', 'off'], ['allTab', 'first'], ['prompts', 'off'], ['usage', 'limits']]) { await pick(p, key, v); assert.equal((await p.evalJs(CHOSEN))[key], key === 'motion' ? 'off' : v, `${key} at ${width}`) }
    assert.match(await p.evalJs(`document.querySelector('#set-h-usage').textContent`), /remaining-usage\.json/)
    await p.key('Escape'); await sleep(60); assert.equal(await p.evalJs(MENU), false)
  }
}))

test('the menu with keys only: Tab from row to row, arrows along a row, Enter or Space to choose, Escape back to the button', skip, () => withPanel('bc-menu-keys-', none, async p => {
  await p.boot(team(Date.now()), { motion: true, width: 340, height: 800 })
  await p.evalJs(`document.querySelector('#settings').focus(); 0`); await p.key('Enter'); await sleep(60)
  assert.deepEqual([await p.evalJs(MENU), await p.evalJs(FOCUS)], [true, 's-title'])
  await p.key('Tab'); assert.equal(await p.evalJs(FOCUS), 'web-open'); for (let i = 0; i < 36 && await p.evalJs(FOCUS) !== 'theme orca'; i++) await p.key('Tab'); assert.equal(await p.evalJs(FOCUS), 'theme orca', 'behind you, the projects and the bots')
  await p.key('ArrowRight'); await p.key('ArrowRight'); assert.equal(await p.evalJs(FOCUS), 'theme dark'); assert.deepEqual(await p.evalJs(SENT), [], 'an arrow chooses nothing')
  await p.key('Enter'); await sleep(60); assert.equal((await p.evalJs(CHOSEN)).theme, 'dark'); assert.equal(await p.evalJs(FOCUS), 'theme dark', 'the focus stays')
  const seen: string[] = []
  for (let i = 0; i < 40; i++) { await p.key('Tab'); seen.push(await p.evalJs(FOCUS)); if (seen.at(-1) === 'set-reset') break
    assert.ok(await p.evalJs(`(() => { const r = document.activeElement.getBoundingClientRect(), m = document.querySelector('#settings-menu').getBoundingClientRect(); return r.top >= m.top && r.bottom <= m.bottom + 1 })()`), 'scrolled into view: ' + seen.at(-1)) }
  assert.deepEqual(seen, ['motion on', 'listLook compact', 'clock 24h', 'open last', 'botDetails chats', 'completedPreview 10', 'usageView table', 'usageDisplay left', 'paceGuide off', 'timeline off', 'putOff off', 'answerTimes off', 'otherReply on', 'fontSize normal', 'density normal', 'listSort layout', 'hideIdle off', 'b-mark-claude', 'b-mark-codex', 'b-mark-gemini', 'section-Map', 'groupCircles on', 'projectAreas off', 'allTab on', 'traces 10h', 'places file', 'section-Outside', 'statusBar on', 'notifications off', 'section-What', 'usage full', 'prompts on', 'askGemini limits', 'otherComputers true', 'set-reset'])
  await p.key('Enter'); await sleep(60)
  assert.equal((await p.evalJs(CHOSEN)).theme, 'orca'); assert.deepEqual(await p.evalJs(SENT), [{ theme: 'dark' }, { reset: true }])
  for (let i = 0; i < 14 && await p.evalJs(FOCUS) !== 'prompts on'; i++) await p.key('Tab', 8); await p.key('ArrowRight'); await p.key(' '); await sleep(60); assert.equal((await p.evalJs(CHOSEN)).prompts, 'off')
  await p.key('Escape'); await sleep(250); assert.deepEqual([await p.evalJs(MENU), await p.evalJs(FOCUS)], [false, 'settings'])
}))

test('rows that cannot apply are not there; Reset leaves what is read; a choice that could not be passed on goes back', skip, () => withPanel('bc-menu-rows-', none, async p => {
  const open = async (snap: any, o = {}) => { await p.boot(snap, o); await p.press('#settings', 0, .5, .5); await sleep(80); return p.evalJs(ROWS) }
  const [a] = LAYOUT.projects
  assert.deepEqual(await open(bare(Date.now(), [])), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'layout', 'traces', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers'])
  assert.deepEqual(await open(bare(Date.now(), [{ ...a, groups: [] }])), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'layout', 'traces', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers'])
  assert.deepEqual(await open(bare(Date.now(), [a])), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'layout', 'groupCircles', 'traces', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers']); assert.deepEqual(await p.evalJs('PROJECT_LIST'), ['harbor', 'shared'], 'Map layout is for the second tab: bots of no project')
  // A layout with seats, All off, and bots of no project: their tab has seats too, so Map layout would change nothing.
  const now = Date.now(), seated: any = team(now), loose = ['Oak', 'Moss', 'Finch']; seated.bots = [...seated.bots, ...loose]; for (const id of loose) { seated.icons[id] = 'bot'; seated.meta[id] = { id, name: id, display: id, project: 'shared' } }
  assert.deepEqual(await open(seated, { stored: { 'prefs:v1': { v: 1, allTab: 'off' } } }), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'groupCircles', 'allTab', 'traces', 'places', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers']); assert.equal(await p.evalJs(`PROJECT_LIST.includes('shared')`), true)
  await open(team(Date.now()), { stored: { 'prefs:v1': { v: 1, theme: 'light', motion: 'calm', completedPreview: '5', usageDisplay: 'used', otherReply: 'off', allTab: 'off', usage: 'limits', prompts: 'off' } } })
  await p.evalJs(`document.querySelector('#set-reset').scrollIntoView({ block: 'center' }); 0`); await sleep(80); await p.press('#set-reset', 0, .5, .5); await sleep(80)
  assert.deepEqual(await p.evalJs('({ ...prefsNow })'), { ...await p.evalJs('PREF_DEFAULTS'), theme: 'orca', motion: 'on', listLook: 'compact', botView: 'map', listFolded: [], clock: '24h', open: 'last', botDetails: 'chats', usageView: 'table', otherReply: 'on', layout: 'scatter', groupCircles: 'on', projectAreas: 'off', allTab: 'on', traces: '10h', places: 'file', usage: 'limits', prompts: 'off' })
  assert.equal(await p.evalJs(`document.querySelector('#set-reset').getAttribute('aria-disabled')`), 'true')
  await p.evalJs('__choices.fail = true; 0'); await pick(p, 'usage', 'full'); await sleep(100)
  assert.equal((await p.evalJs(CHOSEN)).usage, 'limits'); assert.match(await p.evalJs(`document.querySelector('#toast').textContent`), /Couldn’t change the setting/)
}))

test('theme: kept after a reload without a flash of the other one, and Orca’s own change matters only with Follow Orca', skip, () => withPanel('bc-theme-', none, async p => {
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__themes = []; new MutationObserver(() => { const t = document.documentElement?.dataset.theme; if (t && t !== __themes.at(-1)) __themes.push(t) }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-theme'] })` })
  const shots: string[] = [], flip = (to: string) => p.evalJs(`document.documentElement.classList.remove('light', 'dark'); document.documentElement.classList.add('${to}'); __on.theme?.('${to}'); document.documentElement.dataset.theme`)
  for (const [mine, other] of [['light', 'dark'], ['dark', 'light']]) {
    await p.boot(team(Date.now()), { keep: true, theme: other }); await p.press('#settings', 0, .5, .5); await sleep(60); await pick(p, 'theme', mine); await p.key('Escape')
    assert.equal(await p.evalJs('document.documentElement.dataset.theme'), mine)
    await p.load(); assert.deepEqual(await p.evalJs('__themes'), [mine], 'only this one from the start')
    for (const t of ['light', 'dark']) assert.equal(await flip(t), mine)
    shots.push((await p.send('Page.captureScreenshot', { format: 'png' })).data)
  }
  assert.notEqual(shots[0], shots[1])
  await p.press('#settings', 0, .5, .5); await sleep(60); await pick(p, 'theme', 'orca'); assert.equal(await flip('light'), 'light'); assert.equal(await flip('dark'), 'dark')
}))

test('motion: Calm rests the endless pulses but not the rest, Off stops everything, a computer set to less motion decides', skip, () => withPanel('bc-calm-', none, async p => {
  const now = Date.now(), snap = { ...team(now), busy: ['id-harbor-boat'], panes: [['id-harbor-boat', 'pane-1', true, '', null]], items: [item('id-harbor-boat', 1, 'in_progress', 'Busy')], workers: [['id-harbor-boat', 1, 'W', 'In progress', now - 60000, '', null, '', 'w1']] }
  const endless = `document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity && a.playState === 'running').length`, look = `[still(), document.documentElement.classList.contains('calm')]`
  await p.boot(snap, { motion: true, keep: true }); assert.ok(await p.evalJs(endless) > 0, 'On: a working card breathes')
  await p.press('#settings', 0, .5, .5); await sleep(300); await pick(p, 'motion', 'calm'); await p.key('Escape')
  for (const tab of ['now', 'map']) { await p.press('#tab-' + tab, 0, .5, .5); await sleep(300); assert.equal(await p.evalJs(endless), 0, 'Calm on ' + tab) }
  assert.deepEqual(await p.evalJs(look), [false, true], 'messages still fly')
  await p.load(); assert.deepEqual(await p.evalJs(look), [false, true], 'kept after a reload'); assert.equal(await p.evalJs(endless), 0)
  await p.press('#settings', 0, .5, .5); await sleep(300); await pick(p, 'motion', 'off'); await p.load(); assert.deepEqual(await p.evalJs(look), [true, false]); assert.equal(await p.evalJs('document.getAnimations().length'), 0)
  await p.boot(snap, { keep: true }); await p.press('#settings', 0, .5, .5); await sleep(60)
  assert.deepEqual([await p.evalJs(`[...document.querySelectorAll('[data-pref=motion]')].map(b => b.getAttribute('aria-disabled')).join()`), (await p.evalJs(CHOSEN)).motion], ['true,true,true', 'off'])
  assert.match(await p.evalJs(`document.querySelector('#set-h-motion').textContent`), /set to reduce motion/)
}))

test('usage: Off takes its area away and moves nothing on the map; Limits only shows the bars and no tokens; back on it returns', skip, () => withPanel('bc-usage-off-', none, async p => {
  const now = Date.now()
  for (const width of [1200, 340]) {
    await p.boot(team(now), { width }); await p.evalJs(`__usage = ${JSON.stringify(usage(now))}; loadUsage(true); 0`); await sleep(200); await p.rest()
    const places = async () => { const o = await p.evalJs(PLACES); delete o.usage; return o }, area = `[document.querySelector('#usage').hidden, document.querySelector('#usage').textContent.includes('By bot'), document.querySelector('#usage').textContent.includes('Weekly')]`
    const was = await places(); assert.deepEqual(await p.evalJs(area), [false, true, true])
    await p.press('#settings', 0, .5, .5); await sleep(60); await pick(p, 'usage', 'off'); await p.key('Escape'); await sleep(200)
    assert.deepEqual(await p.evalJs(area), [true, false, false]); assert.deepEqual(await places(), was, 'the map at ' + width)
    await p.evalJs(`__usage = ${JSON.stringify({ ...usage(now), only: 'limits' })}; 0`); await p.press('#settings', 0, .5, .5); await sleep(60); await pick(p, 'usage', 'limits'); await p.key('Escape'); await sleep(300)
    assert.deepEqual(await p.evalJs(area), [false, false, true]); assert.deepEqual(await places(), was)
  }
}))

test('prompts: Off takes them out of the page and out of its own copy of the map, at once and at the next start', skip, () => withPanel('bc-prompts-off-', none, async p => {
  const now = Date.now(), SECRET = 'water the plants', s: any = team(now)
  s.promptsAvailable = true; s.flows.push({ id: 'p:1', a: 'ME', b: 'id-harbor-mgr', kind: 4, time: now - 60000, title: SECRET, waiting: false, inferred: false, answered: 0, body: SECRET })
  await p.boot(s, { keep: true }); await p.evalJs(`localStorage.setItem('bot-control.lastSnapshot', JSON.stringify(__snap)); 0`)
  const left = `[document.body.textContent.includes('${SECRET}') || JSON.stringify([data, flows]).includes('${SECRET}'), Object.keys(localStorage).some(k => !k.startsWith('test.') && localStorage[k].includes('${SECRET}'))]` // test.: the plugin's storage, which the worker cleans (what-is-read.test.ts)
  assert.deepEqual(await p.evalJs(left), [true, true])
  // As the worker does: it says so at once, and what is read next has none.
  await p.press('#settings', 0, .5, .5); await sleep(60); await p.evalJs(`__snap = BotPrefs.withoutPrompts(__snap); 0`); await pick(p, 'prompts', 'off'); await p.evalJs(`__live({ promptsOff: true }); 0`); await p.key('Escape'); await sleep(150)
  assert.deepEqual(await p.evalJs(left), [false, false]); assert.ok(await p.evalJs(`flows.some(f => f.id === 'm3')`), 'messages of bots stay')
  // A copy from before is not shown and not kept.
  await p.evalJs(`localStorage.setItem('bot-control.lastSnapshot', JSON.stringify(${JSON.stringify(s)})); 0`); await p.boot(BotPrefsOff(s), { keep: true }); assert.deepEqual(await p.evalJs(left), [false, false])
}))
const BotPrefsOff = (s: any) => ({ ...s, flows: s.flows.filter((f: any) => !f.id.startsWith('p:')), promptsAvailable: false, promptsOff: true })

test('a new install gets one line about what is read, with the way to change it; anybody else does not', skip, () => withPanel('bc-intro-', none, async p => {
  const now = Date.now(), line = `document.querySelector('.u-intro')?.textContent || ''`
  await p.boot(team(now)); await sleep(100); assert.equal(await p.evalJs(line), '')
  await p.boot(team(now), { intro: true, width: 340, height: 500 }); await p.waitFor(`document.querySelector('.u-intro')`)
  assert.match(await p.evalJs(line), /sessions on this computer\. The files stay on this computer\. Limits come from .* agy, which asks Google/)
  await p.evalJs(`document.querySelector('.u-intro').scrollIntoView({ block: 'center' }); 0`); await p.press('[data-uintro=set]', 0, .5, .5); await sleep(100)
  assert.deepEqual([await p.evalJs(MENU), await p.evalJs(FOCUS)], [true, 'usage full'])
  assert.ok(await p.evalJs(`(r => r.top >= 0 && r.bottom <= innerHeight)(document.querySelector('#settings-menu').getBoundingClientRect())`), 'the menu fits the window it was opened in'); await p.key('Escape')
  await p.evalJs(`document.querySelector('.u-intro').scrollIntoView({ block: 'center' }); 0`); await p.press('[data-uintro=ok]', 0, .5, .5); await sleep(100); assert.equal(await p.evalJs(line), ''); assert.deepEqual(await p.evalJs(SENT), [{ seen: true }])
  // The keyboard stays in the card when the note goes, also when the card is drawn again.
  const focus = `document.activeElement?.id || document.activeElement?.tagName`; assert.equal(await p.evalJs(focus), 'u-title'); await p.evalJs('drawUsage(); 0'); assert.equal(await p.evalJs(focus), 'u-title')
}))

test('choices the worker cannot read take neither theme nor motion with them, and the menu follows as soon as they are known', skip, () => withPanel('bc-menu-lost-', none, async p => {
  await p.boot(team(Date.now()), { motion: true, keep: true, stored: { 'prefs:v1': { v: 1, theme: 'light', motion: 'off', usage: 'full', prompts: 'on' } } })
  const look = `[document.documentElement.dataset.theme, still(), JSON.parse(localStorage.getItem('bot-control.look'))]`, was = await p.evalJs(look); assert.deepEqual(was, ['light', true, { theme: 'light', motion: 'off' }])
  await p.evalJs(`__choices.lost = true; askPrefs(); 0`); await sleep(80); assert.deepEqual(await p.evalJs(look), was)
  await p.press('#settings', 0, .5, .5); await sleep(80); const help = `[...document.querySelectorAll('#set-h-usage, #set-h-prompts')].map(e => /could not be read/.test(e.textContent))`
  assert.deepEqual(await p.evalJs(help), [true, true]); await p.evalJs(`__live({ prefs: { prefs: { theme: 'light', motion: 'off', usage: 'limits', prompts: 'off' }, known: true, saved: true } }); 0`)
  assert.deepEqual(await p.evalJs(help), [false, false]); const c = await p.evalJs(CHOSEN); assert.deepEqual([c.usage, c.prompts], ['limits', 'off'])
}))

test('an Off that could not be stored: said so, can be pressed again, and the choices are asked for when the panel is shown again', skip, () => withPanel('bc-menu-unsaved-', none, async p => {
  await p.boot(team(Date.now())); await p.press('#settings', 0, .5, .5); await sleep(60); await p.evalJs('__choices.unsaved = true; 0')
  await pick(p, 'usage', 'off'); assert.match(await p.evalJs(`document.querySelector('#toast').textContent`), /Couldn’t save this yet\. It is off for now; trying again\./)
  await p.evalJs('__choices.unsaved = false; 0'); await pick(p, 'usage', 'off'); await pick(p, 'usage', 'off'); assert.deepEqual(await p.evalJs(SENT), [{ usage: 'off' }, { usage: 'off' }], 'and once stored a third press sends nothing')
  const n = `__reqs.filter(r => r[0] === 'prefs').length`, had = await p.evalJs(n)
  await p.evalJs(`{ let h = true; Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); h = false; document.dispatchEvent(new Event('visibilitychange')) } 0`)
  await sleep(100); assert.equal(await p.evalJs(n), had + 1)
}))

test('rows that come or go while the menu is open: drawn at once, the focus stays, and the next press does not close it', skip, () => withPanel('bc-menu-late-', none, async p => {
  await p.boot(bare(Date.now(), [])); await p.press('#settings', 0, .5, .5); await sleep(60); await p.evalJs(`document.querySelector('[data-pref=usage][data-v=full]').focus(); 0`)
  await p.evalJs(`apply({ ...data, cached: false, layout: ${JSON.stringify(team(Date.now()).layout)} }); 0`); await sleep(60); await p.rest(); await sleep(60) // the tabs appear and move what is under them
  assert.deepEqual(await p.evalJs(ROWS), ['language', 'theme', 'motion', 'listLook', 'clock', 'open', 'botDetails', 'completedPreview', 'usageView', 'usageDisplay', 'paceGuide', 'timeline', 'putOff', 'answerTimes', 'otherReply', 'fontSize', 'density', 'listSort', 'hideIdle', 'groupCircles', 'projectAreas', 'allTab', 'traces', 'places', 'statusBar', 'notifications', 'usage', 'prompts', 'askGemini', 'otherComputers']); assert.equal(await p.evalJs(FOCUS), 'usage full')
  // A press that itself draws other rows.
  await p.evalJs(`document.querySelector('[data-pref=usage][data-v=limits]').addEventListener('click', () => { setSig = '' }); 0`); await pick(p, 'usage', 'limits')
  assert.deepEqual([await p.evalJs(MENU), (await p.evalJs(CHOSEN)).usage, await p.evalJs(FOCUS)], [true, 'limits', 'usage limits'])
}))

test('a store that takes half a second: the saved map still has its prompts in the first picture, and usage is asked for once', skip, () => withPanel('bc-slow-', none, async p => {
  const now = Date.now(), s: any = team(now); s.promptsAvailable = true; s.flows.push({ id: 'p:1', a: 'ME', b: 'id-harbor-mgr', kind: 4, time: now - 60000, title: 'hello', waiting: false, inferred: false, answered: 0, body: '' })
  await p.boot(s, { slow: 500, stored: { lastSnapshot: { ...s, savedAt: now }, 'prefs:v1': { v: 1, usage: 'full', prompts: 'on' } } })
  const first = await p.evalJs('__first'); assert.equal(first.cached, true); assert.ok(first.ids.includes('p:1')); assert.equal(await p.evalJs(`__reqs.filter(r => r[0] === 'usage').length`), 1)
}))

test('a page in a browser keeps no map of its own, and takes away one an older version left', skip, () => withPanel('bc-web-copy-', none, async p => {
  await p.boot(team(Date.now())); const copy = `localStorage.getItem('bot-control.lastSnapshot')`, big = `{ savedAt: 1, flows: [{ id: 'p:1', title: 'x'.repeat(70000) }] }`
  await p.evalJs(`saved.set(${big}); 0`); await sleep(60); assert.ok(await p.evalJs(copy), 'the panel in Orca does')
  await p.evalJs(`orca.web = { readOnly: true }; 0`); assert.equal(await p.evalJs('saved.get()'), null); assert.equal(await p.evalJs(copy), null)
  await p.evalJs(`saved.set(${big}); 0`); await sleep(60); assert.equal(await p.evalJs(copy), null)
}))

test('kept for longer than half a day: the project, Worker cards, folded Work, the usage range; not the open bot or the scroll', skip, () => withPanel('bc-remember-', none, async p => {
  const now = Date.now(), snap = { ...team(now), items: Array.from({ length: 6 }, (_, i) => item('id-meadow-lan', i + 1, 'in_progress', 'Task ' + i)) }
  await p.boot(snap, { keep: true }); await p.press('#ptab-meadow', 0, .5, .5); await sleep(500)
  await p.evalJs(`__usage = ${JSON.stringify(usage(now))}; loadUsage(true); 0`); await sleep(150)
  await p.press('#tab-now', 0, .5, .5); await sleep(300)
  const FOLD = `document.querySelector('#now .fold').getAttribute('aria-expanded')`, before = await p.evalJs(FOLD); await p.press('#now .fold', 0, .5, .5); await sleep(300)
  const fold = await p.evalJs(FOLD); assert.notEqual(fold, before)
  await p.press('#tab-map', 0, .5, .5); await sleep(300); await p.evalJs(`document.querySelector('[data-urange="7d"]').click(); 0`)
  await p.press('[data-z=cards]', 0, .5, .5)
  await p.press('#map .node[data-bot="id-meadow-lan"]', 0, .5, .5); await sleep(300); await p.evalJs('saveUiNow(); 0'); await sleep(50)
  const see = `({ project: ui.project, cards: ui.workerCards, range: ui.usage?.range, selected: ui.selected || null, fold: (() => { drawWork?.(); document.querySelector('#tab-now').click(); return document.querySelector('#now .fold').getAttribute('aria-expanded') })() })`
  assert.equal(await p.evalJs('ui.selected'), 'id-meadow-lan')
  // Another page of the same place, so that nothing of the panel writes while its view is made older.
  await p.send('Page.navigate', { url: await p.evalJs(`location.origin + '/web.css'`) }); await sleep(200)
  await p.evalJs(`{ const v = JSON.parse(localStorage.getItem('test.uiState')); v.at -= 30 * 3600000; localStorage.setItem('test.uiState', JSON.stringify(v)) } 0`); await p.load()
  assert.equal(await p.evalJs(`document.querySelector('[data-z=cards]').getAttribute('aria-pressed')`), 'true')
  assert.deepEqual(await p.evalJs(see), { project: 'meadow', cards: true, range: '7d', selected: null, fold })
}))
