// Bot Control in an editor tab (tab.html) beside the side panel (panel.html): one page with both, one store and one answer book, 33 made-up bots.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { STATIC } from './web.mjs'
import { createAnswerBook } from './worker.mjs'
import { createPrefs } from './prefs.mjs'
import './layout.js'
import './prefs.js'

const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')

test('the tab opens only its own kind of file, and asks for no new permission', () => {
  const m = JSON.parse(src('../orca-plugin.json')), e = m.contributes.customEditors
  assert.deepEqual(e.map((x: any) => [x.extensions, x.filenames, x.entry, x.frame]), [[['.botcontrol'], undefined, 'src/tab.html', 'isolated']])
  assert.deepEqual(m.capabilities.map((c: any) => c.kind).sort(), ['agent:read', 'notifications:show', 'settings:own', 'storage:own', 'workspace:read'])
  assert.notEqual(m.contributes.panels[0].entry, e[0].entry)
  for (const f of ['/tab.html', '/tab.js']) assert.equal(STATIC.test(f), false, 'not for browsers: ' + f)
})

test('a tab opened first on a new install does not pass for an older one', async () => {
  const kept = new Map<string, any>([['uiState:tab', { v: 2 }]])
  const storage = { get: async (k: string) => kept.get(k) ?? null, set: async (k: string, v: any) => { kept.set(k, v) }, delete: async (k: string) => { kept.delete(k) }, keys: async () => [...kept.keys()] }
  const p = createPrefs({ storage } as any)
  await p.ready()
  assert.equal(p.view().intro, true)
})

// Both frames talk to one made-up worker in this process. asked: [surface, name, input]. touched: what a page did with orca.document.
const stub = `if (location.pathname !== '/host.html') { const surface = location.pathname.slice(1, -5)
  const ask = (name, input) => fetch('/__ask', { method: 'POST', body: JSON.stringify({ surface, name, input }) }).then(r => r.json())
  window.__errors = []; addEventListener('error', e => __errors.push(String(e.error?.stack || e.message))); addEventListener('unhandledrejection', e => __errors.push(String(e.reason)))
  window.__touched = []
  window.orca = { locale: 'en-US', on() {}, shell: {}, storage: { get: k => ask('storage.get', k), set: (k, v) => ask('storage.set', [k, v]) },
    plugin: { on(n, f) { if (n === 'live') window.__live = f }, request: ask },
    ...(surface === 'tab' ? { document: new Proxy({}, { get: (_, k) => { __touched.push(String(k)) } }) } : {}) }
  document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark')) }`
const host = '<!doctype html><body style="margin:0;display:flex;background:#000;gap:4px"><iframe id="tab" src="/tab.html" style="border:0;width:1396px;height:1000px"></iframe><iframe id="panel" src="/panel.html" style="border:0;width:400px;height:1000px"></iframe>'

test('the tab and the side panel together, 33 bots', { skip: !hasChrome }, async () => {
  const L = (globalThis as any).BotLayout, bots = madeBots(33), cfg = L.read(madeLayout(33, 3, true)), now = Date.now()
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'one' }), now), [bot, number] = snap.items[0]
  snap.items[0][6] = { ...snap.items[0][6], uid: 'u7', options: [{ prompt: 'Which one?', options: ['Red', 'Blue'] }] }
  const asked: [string, string, any][] = [], store = new Map<string, any>(), sent: any[] = [], timers = new Set<Function>()
  let shut = false, commands: any[] = []
  const book = createAnswerBook({
    service: () => ({ askRow: () => ({ open: true, task: 't:u7', prompt: 'Which one?', q: 'Which one?', labels: ['Red', 'Blue'] }), answer: async (v: any) => { sent.push([v.bot, v.number, v.label]); return { ok: true } } }),
    later: (f: Function) => { timers.add(f); return f }, drop: (f: Function) => timers.delete(f)
  } as any)
  const P = (globalThis as any).BotPrefs
  const reply = async (name: string, input: any): Promise<any> => {
    if (name === 'storage.get') return store.get(input) ?? null
    if (name === 'storage.set') { store.set(input[0], input[1]); return null }
    if (name === 'snapshot') return { ...snap, answers: await book.list(), panelCommands: true, source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' } }
    if (name === 'answer') return book.pick(input)
    if (name === 'answerUndo') return book.undo(input)
    if (name === 'answers') return book.list()
    if (name === 'panelCommand') return commands.shift() ?? null
    if (name === 'prefs' || name === 'setPrefs') return { ok: true, saved: true, prefs: P.check(null), intro: false, known: true, web: false }
    if (name === 'messages') return { changed: false, live: true }
    if (name === 'plans') return { plans: {} }
    return name === 'usage' || name === 'art' ? null : { ok: true }
  }
  const c = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-tab-', windowSize: '1800,1000',
    extraHandler: async (req: any, res: any) => {
      if (req.url === '/host.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(host); return true }
      if (shut && req.url === '/panel.html') { res.writeHead(404); res.end(); return true }
      if (req.url !== '/__ask') return
      let body = ''; for await (const part of req) body += part
      const { surface, name, input } = JSON.parse(body)
      if (!name.startsWith('storage.')) asked.push([surface, name, input])
      const out = await reply(name, input); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out ?? null)); return true
    } } as any)
  const { send, evalJs } = c
  // In a frame: its scripts' names are not on window, so it runs there as a script would.
  const inside = (f: string, js: string) => evalJs(`document.getElementById('${f}').contentWindow.eval(${JSON.stringify(js)})`)
  const until = async (what: string, f: () => any, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await f()) return; throw Error('never: ' + what) }
  const up = (f: string) => until(f + ' is up', () => inside(f, `!!(window.__bcBoot && data && !data.cached && document.documentElement.dataset.theme) && (!document.querySelector('#bot-list').hidden || !!window.botControlMap && !botControlMap.state.moving && !botControlMap.state.waiting)`).catch(() => false))
  const shot = async (name: string) => { if (!process.env.BC_TAB_SHOTS) return; const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(process.env.BC_TAB_SHOTS, name + '.png'), Buffer.from(s.data, 'base64')) }
  const spot = (f: string, sel: string) => evalJs(`(() => { const w = document.getElementById('${f}'), e = w.contentDocument.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const a = w.getBoundingClientRect(), b = e.getBoundingClientRect(); return b.width ? [a.left + b.left + b.width / 2, a.top + b.top + b.height / 2] : null })()`)
  const press = async (f: string, sel: string) => {
    const at = await spot(f, sel); assert.ok(at, f + ' shows ' + sel); const [x, y] = at
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(30)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
  const live = async (p: any) => { for (const f of ['tab', 'panel']) await inside(f, `__live(${JSON.stringify(p)}); 0`) }
  const clean = async () => { for (const f of ['tab', 'panel']) assert.deepEqual(await inside(f, 'window.__errors'), [], f) }
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1800, height: 1000, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: stub })
    await send('Page.navigate', { url: c.baseUrl + '/host.html' })
    await up('tab'); await up('panel')
    // Both show everybody: the map in the wide tab, the list in the narrow panel. The tab looks as panel.html does at its size.
    assert.deepEqual([await inside('tab', 'st && data.bots.length'), await inside('panel', 'data.bots.length')], [33, 33])
    assert.deepEqual([await inside('tab', `document.querySelector('#bot-list').hidden`), await inside('panel', `document.querySelector('#bot-list').hidden`)], [true, false])
    const same = `JSON.stringify([...document.querySelectorAll('body script[src]')].map(s => s.getAttribute('src')))`
    assert.equal(await inside('tab', same), await inside('panel', same))
    await clean(); await shot('both')

    // Each keeps its own view.
    await inside('tab', `openDetail('${bots[4].id}'); saveUiNow(); 0`); await inside('panel', `tabTo('now'); saveUiNow(); 0`)
    await until('both views are stored', () => store.get('uiState')?.tab === 'now' && store.get('uiState:tab')?.selected === bots[4].id)
    assert.equal(store.get('uiState').selected, null); assert.equal(store.get('uiState:tab').tab, 'map')
    // Orca unloads the tab's frame when another tab shows: it comes back to its own view, and the panel stays where it is.
    await evalJs(`document.getElementById('tab').contentWindow.location.reload(); 0`); await sleep(200); await up('tab')
    await until('the tab has its bot again', () => inside('tab', `ui.selected === '${bots[4].id}' && ui.tab === 'map'`))
    assert.equal(await inside('panel', `ui.tab === 'now' && !ui.selected`), true)

    // A command is for the side panel, which the worker shows for it; it is claimed once, and Usage works on Work without switching tabs.
    asked.length = 0; commands = [{ id: 1, action: 'usage' }]
    await live({ command: 1 }); await until('the panel took it', () => inside('panel', `document.activeElement?.id === 'usage'`)); await sleep(150)
    assert.equal(await inside('panel', `ui.tab`), 'now')
    assert.deepEqual(asked.filter(a => a[1] === 'panelCommand').map(a => a[0]), ['panel'])
    assert.equal(await inside('tab', `ui.selected`), bots[4].id)

    // One decision on both. Pressed in the tab and, before the panel heard of it, in the panel: one answer goes out, the first.
    for (const f of ['tab', 'panel']) {
      await inside(f, `openDetail('${bot}'); 0`); await sleep(300)
      await inside(f, `(() => { const e = document.querySelector('#detail .mine [data-act=dexpand]'); if (e && !document.querySelector('#detail .dq .opt')) e.click() })(); 0`)
    }
    await sleep(300); await shot('decision')
    const opt = (i: number) => `#detail .dq .opt[data-i="${i}"]`
    asked.length = 0
    await press('tab', opt(0)); await press('panel', opt(1))
    await until('both asked', () => asked.filter(a => a[1] === 'answer').length === 2)
    assert.deepEqual(asked.filter(a => a[1] === 'answer').map(a => [a[0], a[2].label]), [['tab', 'Red'], ['panel', 'Blue']])
    await live({ answers: await book.list() })
    assert.deepEqual([timers.size, sent.length], [1, 0])
    await until('both say Red', async () => (await Promise.all(['tab', 'panel'].map(f => inside(f, `[...answers.values()].map(a => a.label).join()`)))).join() === 'Red,Red')
    await shot('answered')
    // Taken back in the panel: nothing goes out and both can choose again. Then once more, and it goes out once.
    await press('panel', '#detail [data-act=undo]'); await until('undone', () => timers.size === 0)
    await live({ answers: await book.list() })
    await until('both can choose again', async () => await spot('tab', opt(0)) && await spot('panel', opt(1)))
    await sleep(600)
    await press('panel', opt(1)); await until('one waits', () => timers.size === 1)
    for (const f of [...timers]) { timers.delete(f); await f() }
    await live({ answers: await book.list() }); await sleep(200)
    assert.deepEqual(sent, [[bot, number, 'Blue']])

    // The way in is told in the panel, in every language, without anything cut; not in the tab, which is there already.
    await inside('panel', `closeDetail(); openSettings(); 0`); await inside('tab', `openSettings(); 0`); await sleep(300)
    assert.deepEqual([await inside('panel', `document.querySelector('#center-tab').hidden`), await inside('tab', `document.querySelector('#center-tab').hidden`)], [false, true])
    const said = new Set<string>()
    for (const lang of P.LIST.find((p: any) => p.key === 'language').values.slice(1)) {
      const v = await inside('panel', `(() => { prefsNow.language = '${lang}'; localize(); const e = document.querySelector('#center-tab'); e.scrollIntoView({ block: 'center' }); return { text: e.innerText, cut: [e, ...e.children].filter(x => !x.offsetHeight || x.scrollWidth > x.clientWidth + 1).length } })()`)
      assert.match(v.text, /view\.botcontrol/, lang); assert.equal(v.cut, 0, lang); said.add(v.text)
      if (lang === 'ko') await shot('guide-ko')
    }
    assert.equal(said.size, 11)
    assert.deepEqual(await inside('tab', '__touched'), [], 'orca.document was not used')
    await clean()

    // Its page cannot be read: it says what to do.
    shut = true; await evalJs(`document.getElementById('tab').contentWindow.location.reload(); 0`)
    await until('it says so', () => inside('tab', `/right sidebar/.test(document.body?.textContent || '')`).catch(() => false))
  } finally { book.stop(); await c.close() }
})
