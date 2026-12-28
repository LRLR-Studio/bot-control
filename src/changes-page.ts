// The driver of changes.ts for a real browser: the whole panel in a headless Chrome, pressed and dragged for real (test-only; never loaded
// by the plugin). Two of them: the one that stays up, and the one that is opened anew after every rest.
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { openPanel } from './panel-helper.ts'
import { isKnownInBrowser, order, play, snapshot, STARTS, tell, type Layer, type Panel, type Picture, type State } from './changes.ts'

// Before the panel's own code: reading that can fail (here and, said by sessionStorage, during the first read), a clock that can be set forward, every notice that stood there.
const early = (shift: number) => `{ let o, late = ${shift}; const now = Date.now.bind(Date); Date.now = () => now() + late; window.__later = ms => { late += ms }
  let first = sessionStorage.failFirst === '1'; window.__fails = first; delete sessionStorage.failFirst; window.__said = []
  Object.defineProperty(window, 'orca', { configurable: true, get: () => o, set(v) { const ask = v.plugin.request; v.plugin.request = async (n, a) => { if (n === 'snapshot' && window.__fails) { if (first) { first = false; setTimeout(() => { window.__fails = false; load() }, 900) } throw Error('no answer') } return ask(n, a) }; o = v } })
  setInterval(() => { try { for (const [, t] of noticeList) if (!__said.includes(t)) __said.push(t) } catch {} }, 40) }`
// What stands around the map, as words and places. The time beside "Live" and the marks of what was pressed last are no part of it.
const AROUND = `(() => { const o = {}, put = (name, sel) => { const e = document.querySelector(sel), r = e?.getBoundingClientRect(); o[name] = e && e.offsetWidth ? [e.innerText.replace(/\\s+/g, ' ').trim(), ...[r.left, r.top + scrollY, r.width, r.height].map(v => Math.round(v))].join(' | ') : 'not there' }
  put('the projects', '.proj-bar'); put('Bots and Work', '.tabs'); put('the notices', '#notices'); put('the strip', '#work-strip'); put('the Work list', '#now'); put('Usage', '#usage'); put('the details', '#detail')
  o.pressed = [...document.querySelectorAll('[role=tab][aria-selected=true]')].filter(e => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').map(e => e.id || e.dataset.project || e.textContent.trim()).join(); return o })()`
const PICTURE = `(() => { const s = window.botControlMap?.state, m = map.getBoundingClientRect(), up = ui.tab === 'map' && !!map.clientWidth && getComputedStyle(map).visibility !== 'hidden', cards = {}, of = {}
  if (ui.tab==='map' && map.hidden && document.querySelector('#bot-list').offsetWidth) {
    for(const el of document.querySelectorAll('.bl-project .bl-entry')) { const r=el.getBoundingClientRect(); cards[el.dataset.row]=[r.x,r.y+scrollY,r.width,r.height] }
    return {list:true,high:0,tab:ui.tab,project:ui.project,open:ui.selected||null,says:noticeList.map(n=>n[1]),cards,circles:{},of,whole:true}
  }
  if (up) for (const e of map.querySelectorAll('.c3')) { const n = e.querySelector('.node'); if (!n || !e.offsetWidth || getComputedStyle(e).visibility === 'hidden') continue; const id = n.dataset.bot || 'ME', b = n.getBoundingClientRect(), c = s.cards.find(c => c.id === id); if (!s.list && !(c?.shown > .5)) continue
    cards[id] = s.list ? [0, 0, 0, 0] : [b.left + b.width / 2 - m.left, b.top + b.height / 2 - m.top, b.width, b.height]; if (s.groups.some(g => g.key === c?.zone)) of[id] = c.zone }
  return { list: up && s.list, high: up && !s.list ? s.H : 0, tab: ui.tab, project: ui.project, open: ui.selected || null, says: noticeList.map(n => n[1]), cards, circles: Object.fromEntries(up && !s.list ? s.groups.map(g => [g.key, g.s]) : []), of, whole: !up || s.list || s.orbit } })()`
const USAGE = (at: number) => ({ v: 1, at, models: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, plans: {}, limits: [], sources: {}, via: 'local' })
const node = (id: string) => `#map .node[data-bot="${id}"]`

export async function chrome(prefix: string): Promise<Layer & { close(): Promise<void>, pages: any[] }> {
  const pages = await Promise.all([openPanel(prefix + 'live-'), openPanel(prefix + 'anew-')]); const scripts: any[] = []; let next = 0, shift = 0 // shift: how far the clock was set forward
  const now_ = () => Date.now() + shift
  async function open(s: State, kept: any): Promise<Panel> {
    const at = next, page = pages[at]; next = 1; const before = async () => { if (scripts[at]) await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scripts[at] }); scripts[at] = (await page.send('Page.addScriptToEvaluateOnNewDocument', { source: early(shift) })).identifier }
    let now = s, usageShift = shift; const js = page.evalJs, act = (code: string) => js(`${code}; 0`)
    const away = () => { now = { ...now, at: null }; return page.mouse('mouseMoved', 3, 3) }
    const boot = async () => { await before(); await page.boot(snapshot({ ...s, fails: false }, now_()), { width: s.width, height: s.height, all: true, motion: true, plans: kept, theme: 'dark', usage: USAGE(now_()), stored: { uiState: { v: 2, at: now_(), project: s.project, workerCards: s.cards }, 'prefs:v1': { v: 1, ...s.prefs } } }) }
    const rest = async () => { for (let calm = 0, t = Date.now(); calm < 3;) { if (Date.now() - t > 15000) throw Error('it goes on drawing, or waits for something, after 15 s'); await sleep(calm ? 90 : 60); calm = await js(`!detailClosing && !loading && (map.hidden || !(botControlMap.state.moving || ui.tab === 'map' && botControlMap.state.waiting))`) ? calm + 1 : 0 } await sleep(560); await page.waitFor('map.hidden || !botControlMap.state.moving') } // .5 s: a change of shape waits that long
    const after = async (s: State) => { if (s.open) { await act(`openDetail(${JSON.stringify(s.open)}, null)`); await rest(); await act(`if (ui.project !== ${JSON.stringify(s.project)}) projectTo(${JSON.stringify(s.project)})`) } if (s.setup) { await act('openSettings()'); await rest() } if (s.at) { await rest(); await point(s.at) } if (s.tab === 'now') await act(`tabTo('now')`) }
    const point = async (id: string | null) => { now = { ...now, at: id }; if (!id) { await away(); return } const c = (await js(PICTURE)).cards[id], m = await js(`(() => { const r = map.getBoundingClientRect(); return [r.left, r.top] })()`); if (c) { await page.mouse('mouseMoved', m[0] + c[0] - 3, m[1] + c[1]); await page.mouse('mouseMoved', m[0] + c[0], m[1] + c[1]) } }
    const send = async (s: State) => { now = s; const n = snapshot(s, now_()); return js(`(() => { const n = ${JSON.stringify(n)}, o = __snap, same = JSON.stringify([o.bots, o.meta, o.layout, o.part]) === JSON.stringify([n.bots, n.meta, n.layout, n.part]); __snap = n; __live(same ? { unread: n.unread ?? null, workers: n.workers, busy: n.busy, items: n.items, part: n.part, warnings: n.warnings, flows: n.flows } : { reload: true }); return 0 })()`) }
    const spot = async () => { const r = await js(`(() => { const r = map.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] })()`); return r as number[] }
    await away(); await boot(); await after(s); now = s; if (s.fails) await act(`window.__fails = true; load()`)
    const d: Panel = {
      news: send, read: async s => { now = s; await act(`window.__fails = ${s.fails}; load()`) },
      again: async (s, saved) => {
        if (!saved) await js('localStorage.clear(); 0')
        const snap = JSON.stringify(saved ? await js('({ ...__snap })') : null), plans = await js('mapPlans || {}'); now = s; await js(`sessionStorage.failFirst = '1'; 0`)
        usageShift = shift
        await before(); await page.boot(snapshot(s, now_()), { width: s.width, height: s.height, all: true, motion: true, plans, usage: USAGE(now_()), stored: { uiState: { v: 2, at: now_(), project: s.project, workerCards: s.cards }, 'prefs:v1': { v: 1, ...s.prefs }, ...(saved ? { lastSnapshot: { ...JSON.parse(snap), savedAt: now_() } } : {}) } })
        await after(s)
      },
      // Like a turn, a resize moves the card. State.at keeps pointing to the same bot.
      size: async (w, h) => { await page.size(w, h); if (now.at) { await rest(); await point(now.at) } },
      open: async id => { await act(`if (${JSON.stringify(id)} !== ui.selected) { const e = document.querySelector(${JSON.stringify(node(id) + ' .face')}); if (e && !botControlMap.list) e.click(); if (ui.selected !== ${JSON.stringify(id)}) openDetail(${JSON.stringify(id)}, null) }`); await away() },
      close: () => act('closeDetail()'), settings: async on => { await away(); await act(on ? 'openSettings()' : 'closeDetail()') }, project: async id => { await away(); await act(`projectTo(${JSON.stringify(id)})`) }, tab: async t => { await away(); await act(`tabTo(${JSON.stringify(t)})`) },
      pref: (k, v) => act(`choosePref({ ${JSON.stringify(k)}: ${JSON.stringify(v)} })`), cards: () => act(`map.querySelector('[data-z=cards]').click()`), message: (a, b) => act(`botMap.pulse(${JSON.stringify(a)}, ${JSON.stringify(b)})`),
      hide: () => act(`frameHidden = true; visibility(); dispatchEvent(new Event('bc-pane'))`), show: () => act(`frameHidden = false; visibility(); dispatchEvent(new Event('bc-pane'))`),
      turn: async n => { for (let i = 0; i < Math.abs(n); i++) { await act(`botMap.step(${Math.sign(n)}, 0)`); await sleep(120) } if (now.at) { await rest(); await point(now.at) } }, // the card went away from under the pointer
      swing: async (dx, dy) => { const [x, y] = await page.blank(); await page.drag(x, y, dx, dy); await away() },
      wheel: async dy => { const [l, t, w, h] = await spot(); for (let i = 0; i < 3; i++) { await page.wheel(l + w * .5, t + h * .4, 0, dy / 3); await sleep(20) } await away() },
      drag: async (id, dx, dy) => { const [l, t] = await spot(), c = (await js(PICTURE)).cards[id]; if (c) await page.drag(l + c[0], t + c[1], dx, dy); await away() },
      fit: async () => { await act(`map.querySelector('[data-z=all]').click()`); await away() }, point,
      wait: async ms => { if (ms >= 60000) { shift += ms; await act(`__later(${ms})`) } else await sleep(ms) }, rest,
      picture: async () => {
        const picture: Picture = await js(`({ ...${PICTURE}, around: ${AROUND} })`)
        // Only the snapshot fails. Usage keeps the reading supplied at boot, even after
        // recovery. The comparison page boots after the jump and has a new reading.
        if (shift === 31 * 60000) {
          const age = usageShift === 0 ? 'read 31 min ago' : 'read just now'
          assert.equal(await js(`document.querySelector('#usage .u-read-age')?.textContent`), age)
          const usage = picture.around!.Usage
          assert.ok(usage.startsWith('Usage ' + age + ' '), usage)
          // Compare every other word and the panel geometry exactly as before.
          picture.around!.Usage = usage.slice(('Usage ' + age).length)
        }
        return picture
      },
      wrong: () => js(`(() => { const l = window.__errors; window.__errors = []; return l })()`), passing: () => js(`(() => { const l = window.__said; window.__said = []; return l })()`),
      out: id => js(`(() => { const e = document.querySelector(${JSON.stringify(node(id))}), m = map.getBoundingClientRect(), r = e.getBoundingClientRect(), d = document.querySelector('#detail').getBoundingClientRect(), over = ui.selected && d.width && d.left < m.right && d.right > m.left && getComputedStyle(document.querySelector('#detail')).visibility !== 'hidden'
        const under = over && r.right > d.left && r.left < d.right ? Math.min(r.right - d.left, d.right - r.left) : 0; return Math.max(0, m.left - r.left, r.right - Math.min(m.right, innerWidth), m.top - r.top, r.bottom - m.bottom, under) })()`),
      name: id => js(`(() => {
        const id = ${JSON.stringify(id)}, c = botControlMap.state.cards.find(c => c.id === id)
        if (!c || c.step) return null
        const name = cardOf(id).querySelector('.name')
        return parseFloat(getComputedStyle(name).fontSize) * name.getBoundingClientRect().height / name.offsetHeight
      })()`),
      kept: () => js('mapPlans || {}'), end() {}
    }
    return d
  }
  const partNotice = (part: NonNullable<State['part']>) => 'Too much for one view. Shown: ' + Object.entries(part).map(([name, [shown, total]]) =>
    shown.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' ' + name).join(', ')
  return { open: (s, k) => open(s, k), near: 1, partNotice, pages, close: async () => { await Promise.all(pages.map(p => p.close())) }, again() { next = 0; shift = 0 } } as any
}

// What the changes-chrome*.test.ts files play. T, B: short for two long names.
export const T = 'turned with the arrow keys', B = 'turned back with the arrow keys', opt = { skip: !hasChrome, timeout: 150000 }
export function inBrowser(orders: string[], known = isKnownInBrowser) {
  for (const text of orders) { const [start, steps] = order(text); test(`in a browser, ${start}, ${steps.length} changes: the screen is the one opened that way`, opt, async () => {
    const c = await chrome('bc-changes-'); try { const r = await play(c, STARTS[start], steps, known); assert.equal(r.fault && tell(start, steps.slice(0, r.fault.at + 1), r.fault), null); assert.equal(r.played, steps.length, 'every change could be made') } finally { await c.close() }
  }) }
}
