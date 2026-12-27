// "Open web view" in the panel's settings menu: the browser view (web.mjs) in Orca's own browser, in a window of its own.
// Orca has no one command for that, so a press makes a browser tab behind the visible one and moves it to a new window at
// once. A window that already shows the web view comes to the front instead. Closing that window closes the tab too.
// Only the panel in Orca may ask (never READ_REQUESTS), and it sends no address: the address is the one `tailscale serve`
// publishes for this plugin's port.
// Reads from: the Orca CLI (through run), `tailscale serve status`, blocked() of worker.mjs.
// Provides to worker.mjs: createWebOpener({ run, address, blocked, saved, log }) -> { state, open }, readServedAddress.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { TAILSCALE_BINS } from './paths.mjs'

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)

// The HTTPS address whose "/" goes to 127.0.0.1:port, from `tailscale serve status --json`. '' when there is none.
export function servedAddress(status, port) {
  if (!isObj(status?.Web)) return ''
  for (const [at, site] of Object.entries(status.Web)) {
    const m = /^((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net):(\d{1,5})$/.exec(at)
    if (!m || status.TCP?.[m[2]]?.HTTPS !== true) continue
    if (!new RegExp(`^http://(?:127\\.0\\.0\\.1|localhost):${port}/?$`).test(String(site?.Handlers?.['/']?.Proxy || ''))) continue
    return `https://${m[1]}${m[2] === '443' ? '' : ':' + m[2]}/`
  }
  return ''
}
// Fixed argv, no shell; it only reads.
export function readServedAddress(port, { run = execFile, bins = TAILSCALE_BINS } = {}) {
  const bin = bins.find(b => existsSync(b))
  if (!bin) return Promise.resolve('')
  return new Promise(resolve => {
    run(bin, ['serve', 'status', '--json'], { timeout: 5000, maxBuffer: 1024 * 1024 }, (err, out) => {
      if (err) return resolve('')
      try { resolve(servedAddress(JSON.parse(String(out)), port)) } catch { resolve('') }
    })
  })
}

const originOf = u => { try { return new URL(u).origin } catch { return '' } }
// A workspace as a CLI selector: Orca's keys are "folder:<id>" and "worktree:<id>".
const selectorOf = w => {
  const k = w?.hostId === 'local' && typeof w.workspaceKey === 'string' ? w.workspaceKey : ''
  return /^folder:./.test(k) ? k : /^worktree:./.test(k) ? 'id:' + k.slice(9) : ''
}

// run(args): one Orca CLI command's result. address(): the served address or ''. blocked(): why the view cannot open
// here ('elsewhere', 'off', 'device') or ''. saved: { get, set } keeps the ids of the tabs it opened: `tab list` can leave
// out a tab that has its own window, `window list` never does. shared(worktree): its rank when it is a shared bot's own
// workspace (lower first), else null.
export function createWebOpener({ run, address, blocked, saved, shared = () => null, log = () => {} }) {
  let opening = null, mine = []
  const known = async () => { try { const v = await saved?.get(); if (Array.isArray(v)) mine = [...new Set([...mine, ...v.filter(x => typeof x === 'string')])].slice(-9) } catch {} return mine }
  async function state() {
    const why = await blocked()
    if (why) return { ok: false, reason: why }
    return await address() ? { ok: true } : { ok: false, reason: 'address' }
  }
  async function go() {
    const why = await blocked()
    if (why) return { ok: false, reason: why }
    const url = await address()
    if (!url) return { ok: false, reason: 'address' }
    const windows = (await run(['window', 'list']))?.windows || []
    const tabs = (await run(['tab', 'list', '--worktree', 'all']))?.tabs || []
    const ours = new Set(tabs.filter(t => originOf(t?.url) === originOf(url)).flatMap(t => [t.unifiedTabId, t.browserPageId]).filter(Boolean).concat(await known()))
    const open = windows.find(w => w?.kind === 'tab' && w.live !== false && ours.has(w.view?.split?.activeTabId))
    if (open) { await run(['window', 'focus', open.windowKey]); return { ok: true, how: 'focused' } }
    // The tab lives in a shared bot's workspace until it moves, so that no other bot's gets it; with none, in the one on
    // screen, and with none on screen, in the latest local one.
    const local = ((await run(['worktree', 'ps', '--limit', '200']).catch(() => null))?.worktrees || []).filter(w => w?.hostId === 'local' && w.worktreeId)
    const select = w => String(w.worktreeId).startsWith('folder:') ? w.worktreeId : 'id:' + w.worktreeId
    const home = local.map(w => ({ w, rank: shared(w) })).filter(x => x.rank != null).sort((a, b) => a.rank - b.rank)[0]?.w
    const at = home && select(home)
      || [windows.find(w => w?.focused), windows.find(w => w?.kind === 'main')].map(w => selectorOf(w?.view?.activeWorkspace)).find(Boolean)
      || local.map(select)[0]
    if (!at) return { ok: false, reason: 'failed' }
    // Every tab there is now: also the ones only `window list` tells of, a tab the person moved to its own window.
    const before = new Set([...tabs.flatMap(t => [t?.browserPageId, t?.unifiedTabId]), ...windows.flatMap(w => [w?.view?.split?.activeTabId, w?.view?.split?.activeBrowserTabId]), ...await known()].filter(Boolean))
    let page, asked = false
    try {
      page = (await run(['tab', 'create', '--url', url, '--worktree', at]))?.browserPageId; asked = true
      if (!page) { await drop(url, at, before); return { ok: false, reason: 'failed' } }
      const tab = (await run(['tab', 'show', '--page', page]))?.tab?.unifiedTabId || page
      await run(['tab', 'move', '--tab', tab, '--new-window', '--focus'])
      mine = [...mine, tab].slice(-9); await Promise.resolve(saved?.set(mine)).catch(() => {})
    } catch (err) {
      // Not a window: leave no tab behind among the person's own. When making it failed, none is looked for: whether one
      // came of it is not known, and a tab with this address may be the person's. Better one tab too many than theirs closed.
      if (asked) await drop(url, at, before, page)
      throw err
    }
    return { ok: true, how: 'opened' }
  }
  // Closes the tab this press made. By its id; when that fails or there is none, by the address it was opened with, and
  // then only a tab that was not there before, in that workspace (with no id, only when there is exactly one).
  async function drop(url, at, before, page) {
    const close = id => run(['tab', 'close', '--page', id]).then(() => true, () => false)
    if (page && await close(page)) return
    const made = ((await run(['tab', 'list', '--worktree', 'all']).catch(() => null))?.tabs || []).filter(t => t?.browserPageId
      && t.url === url && t.worktreeId === at.replace(/^id:/, '') && !before.has(t.browserPageId) && !before.has(t.unifiedTabId)
      && (!page || t.browserPageId === page))
    if (made.length === 1) await close(made[0].browserPageId)
  }
  return {
    state,
    // Presses while one is under way get its answer.
    open: () => (opening ??= go().catch(err => { log(err); return { ok: false, reason: 'failed' } }).finally(() => { opening = null }))
  }
}
