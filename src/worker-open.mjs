// Opening a worker in Orca (0.15.7): every press on a worker ends here, and only here is it decided how.
// Workers are chats now, not terminals, and `orca terminal switch` refuses a chat. What Orca 1.4.320 can do for one:
//   a chat in a bot's own workspace: `bot chats open <session> --bot <name> --focus` shows that very chat, also an ended one;
//   a chat in a project folder: no command picks its tab (`tab move` looks a chat tab up under two different names and always
//   refuses). `worktree activate` shows the folder in the window, on the tab that was in front there.
// When Orca can open a chat tab of a project folder, showProject() is the only thing to change.
// A command that answers "ok" may still have shown nothing, so what is said comes from a look afterwards; what cannot be
// checked is said as such. Logs name the kind, the reason and Orca's code: never a title, a path or a chat's words.
// Reads from: the Orca CLI (through run), Orca's saved tab layout (createTabReader, read-only).
// Provides to worker.mjs: chatSession, createTabReader, createWorkerOpener.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ORCA_DIR } from './paths.mjs'

const SESSION = /^[0-9a-f-]{8,64}$/i
const PROFILE = /^[\w-]{1,128}$/
export const validSession = v => typeof v === 'string' && SESSION.test(v)
// The chat a worker runs in: "structured:<session>" in worker-list. A terminal worker has none.
export function chatSession(w) {
  const m = /^structured:(.+)$/.exec(typeof w?.resource?.endpointIncarnation === 'string' ? w.resource.endpointIncarnation : '')
  return m && validSession(m[1]) ? m[1] : null
}
export const isHome = ws => typeof ws === 'string' && ws.startsWith('folder:')
// "Otter" of "<repo id>::/Users/me/Projects/Otter".
export const folderName = ws => typeof ws === 'string' && ws.includes('::') ? ws.split('::').slice(1).join('::').split('/').filter(Boolean).pop() || '' : ''

// Where a worker's tab stands in Orca's saved layout of its workspace: {open, front}, or null when that cannot be read
// (another Orca's workers, a changed file). front: it is the tab its folder shows.
export function createTabReader({ dir = ORCA_DIR, open }) {
  return async (session, workspace) => {
    if (!validSession(session) || !workspace) return null
    let chats, layout
    try {
      const profile = JSON.parse(readFileSync(join(dir, 'orca-profile-index.json'), 'utf8')).activeProfileId
      const at = [join(dir, 'agent-session-domain.db'), join(dir, 'profiles', PROFILE.test(profile) ? profile : '-', 'profile-state.db')]
      if (!at.every(p => existsSync(p))) return null
      const db = await open()
      chats = db(at[0]); layout = db(at[1])
      const ids = new Set(chats.prepare('SELECT tab_id FROM agent_session_tabs WHERE session_id = ?').all(session).map(r => r.tab_id))
      const row = layout.prepare("SELECT payload FROM profile_state_document_parts WHERE domain = 'workspaceSession' AND part_key = ?").get(JSON.stringify(['tabGroups', workspace]))
      if (!row) {
        // No layout for this folder: no tabs, as long as others are found under that name at all.
        const any = layout.prepare("SELECT 1 AS n FROM profile_state_document_parts WHERE domain = 'workspaceSession' AND part_key LIKE '[\"tabGroups\",%' LIMIT 1").get()
        return any && !ids.size ? { open: false, front: false } : null
      }
      const parsed = JSON.parse(row.payload), groups = Array.isArray(parsed) ? parsed : [parsed]
      if (!groups.every(g => Array.isArray(g?.tabOrder))) return null
      const has = g => g.tabOrder.some(t => ids.has(t))
      return { open: groups.some(has), front: groups.some(g => has(g) && ids.has(g.activeTabId)) }
    } catch { return null } finally { for (const d of [chats, layout]) { try { d?.close() } catch {} } }
  }
}

const codeOf = err => err?.detail?.code || (err?.name === 'AbortError' ? 'aborted' : 'error')
// Orca's words for a folder it no longer has.
const GONE = /not_found|unknown_worktree|archived/i
// A chat worker's handle: `terminal switch` refuses it.
const CHAT_HANDLE = /^structworker_/
// Two seconds; four before a home chat's tab counts as missing: Orca saves a tab it just made a moment later, and calling it
// closed too soon would put the item over the chat that just came up.
const LOOKS = 8, LOOKS_MISSING = 16, LOOK_MS = 250
// All of it together, from the press on: the panel waits 20 seconds and then says it could not be opened, and opening the
// item may take 8 more. When Orca is slower than this, what it was asked for may still come up: "asked", never "failed".
export const OPEN_MS = 11000
const LATE = Object.assign(Error('late'), { detail: { code: 'late' } })
// The command was given up on, not refused: it may have been done.
const maybe = err => err === LATE || /^(late|timeout|timed_out|command_timeout)$/i.test(codeOf(err)) || !!err?.detail?.timedOut

// run(args, signal): one CLI command's result. tab(session, workspace): createTabReader's answer. item(): opens the
// worker's item ({ok}). A worker: { id, session, workspace, home (the CLI name of the bot whose workspace it is), terminal, live }.
// The answer: { ok, kind, why, folder }.
//   kind  chat    its chat is in front            behind  its folder is open, its chat is another tab there
//         folder  its folder is open, its tab could not be checked      asked  Orca took the request, nothing seen yet
//         item    its item instead, and why       terminal
//   why   closed (its tab), gone (its folder or chat), window (no Orca window), place (a folder the CLI cannot open),
//         unknown (Orca names no chat for it), failed
export function createWorkerOpener({ run, tab = async () => null, wait = ms => new Promise(r => setTimeout(r, ms)), log = () => {}, now = () => performance.now() }) {
  const busy = new Map(), until = () => now() + OPEN_MS
  const within = (p, end) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(no, Math.max(0, end - now()), LATE) })]).finally(() => clearTimeout(t)) }
  // Looks until the workspace is what a window shows and its tab stands as wanted. late: the time was up before that was
  // settled, so a tab not seen proves nothing.
  async function look(w, signal, end, done) {
    let shown = false, at = null
    for (let i = 0; i < (shown && at && !at.open ? LOOKS_MISSING : LOOKS); i++) {
      if (now() + (i ? LOOK_MS : 0) >= end) return { shown, at, late: true }
      if (i) await wait(LOOK_MS)
      try { shown = ((await within(run(['window', 'list'], signal), end))?.windows || []).some(x => x?.view?.activeWorkspace?.workspaceKey === w.workspace) } catch (err) { if (signal?.aborted) throw signal.reason; if (err === LATE) return { shown, at, late: true } }
      if (!shown) continue
      at = await tab(w.session, w.workspace)
      if (!at || done(at)) break
    }
    return { shown, at }
  }
  async function showHome(w, signal, end) {
    if (!w.home) return { why: 'place' }
    try { await within(run(['bot', 'chats', 'open', w.session, '--bot', w.home, '--focus'], signal), end) }
    catch (err) { log('chat ' + codeOf(err)); if (maybe(err)) return { kind: 'asked' }; return { why: /no chat/i.test(err?.detail?.stderr || '') || GONE.test(codeOf(err)) ? 'gone' : 'failed' } }
    const { shown, at, late } = await look(w, signal, end, t => t.front)
    if (!shown || (late && !at?.front)) return { kind: 'asked' }
    if (at && !at.open) { log('chat answered ok, no tab'); return { why: 'closed' } }
    return { kind: at && !at.front ? 'asked' : 'chat' }
  }
  async function showProject(w, signal, end) {
    const before = await tab(w.session, w.workspace), folder = folderName(w.workspace)
    if (before && !before.open) return { why: 'closed' }
    let r
    try { r = await within(run(['worktree', 'activate', '--worktree', 'id:' + w.workspace], signal), end) }
    catch (err) { log('folder ' + codeOf(err)); if (maybe(err)) return { kind: 'asked', folder }; return { why: GONE.test(codeOf(err)) ? 'gone' : 'failed' } }
    if (r?.hostWindow && r.hostWindow !== 'requested') { log('folder window ' + r.hostWindow); return { why: 'window' } }
    const { shown, at } = await look(w, signal, end, () => true)
    if (!shown) return { kind: 'asked', folder }
    if (at && !at.open) return { why: 'closed' }
    return { kind: !at ? 'folder' : at.front ? 'chat' : 'behind', folder }
  }
  // Orca says whether a window went there (navigated); an answer that does not say so is not proof.
  async function showTerminal(w, signal, end) {
    try {
      const r = await within(run(['terminal', 'switch', '--terminal', w.terminal], signal), end)
      if (r?.focus?.navigated === true) return { kind: 'terminal' }
      if (r?.focus?.navigated !== false) { log('terminal unsure'); return { kind: 'asked' } }
      log('terminal not shown')
    } catch (err) { log('terminal ' + codeOf(err)); if (maybe(err)) return { kind: 'asked' } }
    return { why: 'failed' }
  }
  async function go(w, item, signal, end) {
    let r = { why: 'unknown' }
    if (w?.session && w.workspace) r = await (isHome(w.workspace) ? showHome : showProject)(w, signal, end)
    else if (w?.terminal && w.live && !CHAT_HANDLE.test(w.terminal)) r = await showTerminal(w, signal, end)
    if (r.kind) return { ok: true, ...r }
    if (signal?.aborted) throw signal.reason
    let opened = false
    try { opened = !!(await item())?.ok } catch (err) { log('item ' + codeOf(err)) }
    if (opened) return { ok: true, kind: 'item', why: r.why }
    if (w?.terminal && !w.session && !w.live && !CHAT_HANDLE.test(w.terminal)) { const t = await showTerminal(w, signal, end); if (t.kind) return { ok: true, ...t } }
    log('nothing opened: ' + r.why)
    return { ok: false, why: r.why }
  }
  // Pressed again while it opens: the same opening.
  const open = (w, item, signal, end = until()) => {
    const key = w?.id || ''
    if (key && busy.has(key)) return busy.get(key)
    const p = go(w, item, signal, end).finally(() => busy.delete(key))
    if (key) busy.set(key, p)
    return p
  }
  return Object.assign(open, { until, within })
}
