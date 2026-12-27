// The settings in a real Chrome with the worker's real side of them (layout-side.mjs, layout-write.mjs) behind it, on a layout file in a
// throwaway folder (test-only; never loaded by the plugin). The panel's requests come here over the browser's own connection.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { sleep } from './chrome-helper.ts'
import { openPanel, team } from './panel-helper.ts'
import { createLayoutFile } from './layout-file.mjs'
import { createLayoutSide } from './layout-side.mjs'
import './layout.js'
const { classifyBots } = (globalThis as any).BotLayout
export const NAMES = ['layoutForm', 'setLayout', 'setPicture', 'undoLayout', 'setOwnerName', 'art']

// Made-up bots as Orca lists them.
export const BOTS = ['LEAD', 'HELPER', 'HARBOR-MGR', 'HARBOR-HELPER', 'HARBOR-GIFT', 'HARBOR-BOAT', 'HARBOR-CARGO', 'HARBOR-CREW', 'MEADOW-MGR', 'MEADOW-HELPER', 'MEADOW-LAN', 'MEADOW-OTT'].map(name => ({ id: 'id-' + name.toLowerCase(), name, remote: false }))
export const copy = (v: any) => v === undefined ? undefined : JSON.parse(JSON.stringify(v))
// Orca's storage and settings, kept here.
export function fakeStore(first: any = {}) {
  const kept: any = { ...first }
  return { kept, get: async (k: string) => copy(kept[k]) ?? null, set: async (k: string, v: any) => { kept[k] = copy(v) }, keys: async () => Object.keys(kept) }
}
// The worker's side on a folder of the test's own. files: name -> text or bytes. The real folder is out of reach: only a new one below the temporary folder is used.
export function side(files: any = {}, o: any = {}) {
  const dir = o.dir || mkdtempSync(join(tmpdir(), 'bc-setup-')), at = (n = 'layout.json') => join(dir, n)
  if (dir.startsWith(join(homedir(), '.config') + sep)) throw Error('never the real folder')
  for (const [n, v] of Object.entries(files)) writeFileSync(at(n), typeof v === 'string' || Buffer.isBuffer(v) ? v as any : JSON.stringify(v, null, 2) + '\n')
  const storage = o.storage || fakeStore(), settings = fakeStore({ ownerName: o.ownerName || '' }), handlers: any = {}, told = { changed: 0, named: 0 }
  const file = createLayoutFile({ dir, storage, ...(o.rest ? { rest: o.rest } : {}) }), bots = o.bots === undefined ? BOTS : o.bots
  const now = () => { const { layout, view } = file.read(), meta = classifyBots(bots, layout); return { layout: view, meta, icons: Object.fromEntries((bots || []).map((b: any) => [b.id, meta[b.id].icon || 'bot'])) } }
  const s: any = { dir, at, file, storage, settings, handlers, told, now, onChange: () => {}, onNamed: () => {},
    text: (n?: string) => readFileSync(at(n), 'utf8'), json: (n?: string) => JSON.parse(readFileSync(at(n), 'utf8')), has: (n?: string) => existsSync(at(n)), list: () => readdirSync(dir).sort(),
    ask: (n: string, a: any = {}) => handlers[n](copy(a)), form: async () => (await handlers.layoutForm()).form,
    // One change on the text as it is now.
    set: async (change: any, rev?: string) => handlers.setLayout({ rev: rev ?? (await s.form()).rev, change: copy(change) }),
    remove: () => rmSync(dir, { recursive: true, force: true }) }
  createLayoutSide({ orca: { storage, settings }, handle: (n: string, f: any) => { handlers[n] = f }, dir, file, service: () => ({ entries: () => bots, relayout: now }), changed: () => { told.changed++; s.onChange() }, deps: o.deps,
    named: async () => { told.named++; const name = await settings.get('ownerName'); s.onNamed(name); return name } } as any)
  handlers.art = async () => { const r = file.read(); return { rev: r.view.rev, art: r.art } }
  return s
}
// f({ p: the panel (panel-helper.ts), s: the side above, snap }): the panel shows the bots as the layout file has them, and reads again after every change.
export async function withSetup(prefix: string, given: any, f: (o: any) => Promise<void>) {
  const { files, boot = {}, ...o } = given, s = side(files, o), p = await openPanel(prefix)
  const snap = () => { const t = team(Date.now()), n = s.now(), ids = new Set((o.bots || BOTS).map((b: any) => b.id)); return { ...t, ...n, bots: [...ids], ownerName: s.settings.kept.ownerName, home: Object.fromEntries([...ids].map(id => [id, 'tok-' + id])), chats: {}, flows: t.flows.filter((m: any) => [m.a, m.b].every(x => x === 'ME' || ids.has(x))) } }
  const tell = (v: any) => p.evalJs(`(() => { Object.assign(__snap, ${JSON.stringify(snap())}); __live(${JSON.stringify(v)}); return 0 })()`)
  let bound = false, late: Promise<any> = Promise.resolve()
  s.onChange = () => { late = late.then(() => tell({ reload: true })) }; s.onNamed = (ownerName: string) => { late = late.then(() => tell({ ownerName })) }
  const bind = async (c: any) => {
    if (bound) return; bound = true; await c.send('Runtime.addBinding', { name: '__toWorker' })
    c.on('Runtime.bindingCalled', async ({ name, payload }: any) => {
      if (name !== '__toWorker') return; const { i, n, a } = JSON.parse(payload); s.asked?.(n, a); await sleep(o.slow || 0); let r: any; try { r = await s.handlers[n](a) } catch (e: any) { r = { threw: String(e?.message || e) } }
      await c.evalJs(`(() => { __waiting[${i}]?.(${JSON.stringify(r)}); delete __waiting[${i}]; return 0 })()`).catch(() => {})
    })
  }
  const script = `window.__waiting = {}; { let i = 0; window.__side = (n, a) => new Promise((ok, no) => { i++; __waiting[i] = r => r?.threw ? no(Error(r.threw)) : ok(r); __toWorker(JSON.stringify({ i, n, a })) }); __side.names = ${JSON.stringify(NAMES)} }`
  const start = (more: any = {}) => p.boot(snap(), { width: 1200, ...boot, ...more, side: bind, script: script + (boot.script || '') })
  // As a person does: scrolled to first, clear of what stands at the foot of the page, and pressed when that is drawn (the column follows the scroll a frame later).
  const press = p.press; p.press = async (sel: string, ...a: any[]) => { await p.evalJs(`{ const e = document.querySelector(${JSON.stringify(sel)}); if (e?.closest('#s-body') && !e.closest('.s-foot')) e.scrollIntoView({ block: 'center' }) } 0`); await p.evalJs('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))'); return press(sel, ...a) }
  const settings = async () => { await p.evalJs('scrollTo(0, 0); 0'); await p.press('#settings', 0, .5, .5); await sleep(150); await p.rest() }
  const type = async (sel: string, t: string, enter = true) => { await p.press(sel, 0, .5, .5); await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).select(); 0`); if (t) await p.send('Input.insertText', { text: t }); else await p.key('Backspace'); if (enter) await p.key('Enter') }
  try {
    await start(); await f({ p, s, snap, start, settings, type, tell, settled: async () => { await sleep(60); await late; await sleep(120); await p.rest() } })
    const e = (await p.evalJs('window.__errors')).filter((t: string) => !/^ResizeObserver loop/.test(t)); if (e.length) throw Error('errors on the page: ' + e.join('\n'))
  } finally { await p.close(); s.remove() }
}
