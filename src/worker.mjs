import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BOTS_DIR, LAYOUT_DIR, defaultRoots, OPEN_BIN, ORCA_BIN, orcaCliBin, PBCOPY_BIN, remainingFileAt } from './paths.mjs'
import { host, standAside } from './mac-only.mjs'
import { createPlans } from './plans.mjs'
import { createFileReader, defaultOpen, watchFiles, ORCA_DIR } from './live.mjs'
import { createDbFiles } from './db-files.mjs'
import { createBotNames, createMarks, createQuick, ALL_FILES } from './quick.mjs'
import { buildRemainingUsage, createUsage, dropUsageCache, formatUsageCacheAge, loadUsageCache, REMAINING_USAGE_FILE, saveUsageCache, writeRemainingUsage } from './usage.mjs'
import { readAgyQuotas } from './usage-agy.mjs'
import { createAccounts } from './usage-accounts.mjs'
import { localCreditFields } from './usage-codex-credits.mjs'
import { normalizeAgentKey } from './usage-agents.mjs'
import { createAgyPlan } from './usage-agy-plan.mjs'
import { createGrokPlan } from './usage-grok-plan.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { createPromptGate, createPrompts } from './prompts.mjs'
import { createChanges } from './changes.mjs'
import { DAY, SHORT, text, timestamp, utc, lately } from './words.mjs'
import { addRemoteOwners, ASK_DAYS, BODY, conversations, itemCard, mergeMessage, mergeMessages, openAsks, ownerOf, payload, senderOf, threads, withoutHost, withRequests } from './mail.mjs'
import { fitAnswer } from './fit.mjs'
import { fromFile, fromSaved, itemExtra, itemRow, shown, statusName, unknownStatus, waitAlert } from './items.mjs'
import { chainEdges, CHECK, DB_STATE, LINK_STATE, RESULT, siblingsOf, TERMINAL } from './worker-rows.mjs'
import { createPeers } from './peers.mjs'
import { createReads, pages } from './reads.mjs'
import { createSaver, warnOnce } from './saver.mjs'
import { createOutside, needsLimits } from './outside.mjs'
import { createPutOff } from './put-off.mjs'
import { installGuide } from './guide.mjs'
import { layoutPreferences } from './layout-prefs.mjs'
import { createPrefs } from './prefs.mjs'
import './layout.js'
import { createLayoutFile, LAYOUT_NAME } from './layout-file.mjs'
import { createLayoutSide } from './layout-side.mjs'
import { createWebSide, sharedHomeRank, webDeps, WEB_ADDRESS_MS, WEB_KEEP_MS } from './web-side.mjs'
export { webDeps, WEB_ADDRESS_MS, WEB_KEEP_MS }
import { chatSession, createTabReader, createWorkerOpener, validSession } from './worker-open.mjs'
import './state.js'
import {reasonKey} from './usage-agents.mjs'
const { classifyBots, EMPTY, view: viewOf } = globalThis.BotLayout, NO_LAYOUT = { read: () => ({ layout: EMPTY, view: viewOf(EMPTY), art: {}, problem: '' }) }
const { resolveWorker, ownerText, normalizeOwnerName, safePlaceName, formatMonthDayTime, tzLabel } = globalThis.BotState
const { hasPrompts, withoutPrompts } = globalThis.BotPrefs

// The plugin's version, from orca-plugin.json only (the one source of truth: a bump there shows in
// the panel header). null when the manifest cannot be read or has no version string.
export function pluginVersion(json) {
  try {
    const v = JSON.parse(json).version
    return typeof v === 'string' && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(v) ? v : null
  } catch { return null }
}
export const VERSION = (() => {
  try { return pluginVersion(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) } catch { return null }
})()

const execute = promisify(execFile)
let binary = ORCA_BIN
export { BOTS_DIR }
// A bot's name as Orca takes it: 1 to 64 characters, any script, spaces and dots too, but no control characters.
export const validBotName = name => typeof name === 'string' && !!name.trim() && name.length <= 64 && !/[\p{Cc}\u2028\u2029]/u.test(name)
// The bot in a command: its id, which holds no spaces and stays when the bot is renamed; its name only without one,
// and never a name that would read as an option.
export const botArg = (id, name) => validBotId(id) ? id : validBotName(name) && !name.startsWith('-') ? name : ''
export const validBotId = id => typeof id === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/.test(id)
const validChat = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,180}$/.test(id)
// Reads ~/.orca/bots/*/bot.json (read-only) to map home folder slugs (they keep the name a
// bot was made with) to Orca bot IDs. Directories without bot.json are skipped.
export function readBotHomes(dir = BOTS_DIR) {
  const bySlug = new Map()
  const byId = new Map()
  if (typeof dir !== 'string' || !dir || !existsSync(dir)) return { bySlug, byId }
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return { bySlug, byId } }
  for (const d of entries) {
    if (!d.isDirectory()) continue
    const slug = d.name
    const file = join(dir, slug, 'bot.json')
    if (!existsSync(file)) continue
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      const id = typeof parsed?.id === 'string' ? parsed.id.trim() : ''
      const name = typeof parsed?.name === 'string' ? parsed.name.trim() : ''
      if (!validBotId(id)) continue
      bySlug.set(slug.toLowerCase(), { id, name, slug })
      if (!byId.has(id)) byId.set(id, slug)
    } catch {}
  }
  return { bySlug, byId }
}

// A worker's name: its item's title, else the task subject, else the first line of its spec cut
// at 60 characters. Orca's link title is the task subject, or the start of the spec cut with
// "..." when the task had no subject. A subject other than the item title is kept as a second line.
export function workerTitle(itemTitle, linkTitle) {
  const item = text(itemTitle).trim(), raw = text(linkTitle).trim()
  const cut = /(?:\.\.\.|…)$/.test(raw)
  const subject = raw && !cut && !/^Feature:\s*\S+$/.test(raw) ? raw : ''
  const spec = cut ? raw.replace(/(?:\.\.\.|…)$/, '').split('\n')[0].trim() : ''
  const short = spec.length > 60 ? spec.slice(0, 60).trimEnd() + '…' : spec
  return { title: item || subject || short || 'Untitled worker', subject: item && subject !== item ? subject : '' }
}

// A saved Orca environment (`orca environment list`): another Orca whose bots show here too.
export const validEnvironment = v => typeof v === 'string' && /^[A-Za-z0-9][\w .:@-]{0,127}$/.test(v)
export const environmentArgs = env => env ? ['--environment', env] : []

// A failed CLI call, with what is safe to log and show: the command name (first words only,
// never ids), exit code, Orca's error code and the first 300 characters of its message. An answer that is no JSON may hold
// anybody's words, and Node's own "Command failed: …" repeats the whole command, an answer's text too: neither is ever quoted.
export class CliError extends Error {
  constructor(detail) { super('Orca command failed'); this.name = 'CliError'; this.detail = detail }
}
const words = args => args.filter(a => /^[a-z][a-z-]*$/.test(a)).slice(0, 3).join(' ')
export function failure(args, err) {
  let reply = null
  try { reply = JSON.parse(String(err?.stdout || '')) } catch {}
  const own = String(err?.message || ''), raw = reply?.error?.message || String(err?.stderr || '') || (/^Command failed/.test(own) ? '' : own)
  return {
    command: words(args),
    exit: typeof err?.code === 'number' ? err.code : null,
    code: typeof reply?.error?.code === 'string' ? reply.error.code : (typeof err?.code === 'string' ? err.code : err?.killed ? 'TIMEOUT' : null),
    stderr: text(raw).replace(/\s+/g, ' ').trim().slice(0, 300)
  }
}
export function describe(err) {
  const d = err?.detail
  if (d?.missing) return NO_ORCA
  if (!d) return text(err?.message || err?.name || 'Unknown error').slice(0, 300)
  return `"${d.command}" exit=${d.exit ?? '-'}${d.code ? ' code=' + d.code : ''}${d.stderr ? ' · ' + d.stderr : ''}`
}

// The names in it are those of Orca's own settings (Settings, General).
export const NO_ORCA = 'Orca’s command was not found. Move Orca to Applications, or turn on “orca in other terminals” in Orca’s settings under General.'
// No shell. Caller input is never used to construct an argv.
async function cli(args, signal, environment = '') {
  signal?.throwIfAborted()
  const env = {...process.env}
  delete env.ORCA_ENVIRONMENT
  delete env.ORCA_PAIRING_CODE
  let stdout
  try {
    ({stdout} = await execute(binary, [...args, ...environmentArgs(environment), '--json'], {
      timeout: 12000, signal, maxBuffer: 32 * 1024 * 1024, shell: false, env
    }))
  } catch (err) {
    if (signal?.aborted) throw err
    // Not there: looked for again the next time, so that putting it there is enough.
    const missing = err?.code === 'ENOENT' && /^spawn/.test(err.syscall || '')
    if (missing) binary = orcaCliBin()
    throw new CliError({ ...failure(args, err), ...(missing ? { missing } : {}) })
  }
  let reply
  try { reply = JSON.parse(stdout) } catch { throw new CliError(failure(args, {stderr: `Not JSON (${stdout.length} characters)`})) }
  if (!reply.ok) throw new CliError(failure(args, {stdout}))
  return reply.result
}

export async function savedEnvironments(run, signal) {
  try { return ((await run(['environment', 'list'], signal, '')).environments || []).map(e => e?.name || e?.id).filter(validEnvironment) }
  catch { return [] }
}
// 0.8.0: CLI reads run 8 at a time (was 3): each is its own process and mostly waits for Orca's answer.
export const POOL = 8
async function limited(list, fn, size = POOL) {
  let cursor = 0
  const results = []
  await Promise.all(Array.from({length:Math.min(size,list.length)}, async () => {
    while (cursor < list.length) {
      const index = cursor++
      results[index] = await fn(list[index])
    }
  }))
  return results
}

// 0.8.6: the mail the panel reads in one full read. Its widest window is the open questions' (7 days:
// ASK_DAYS); the map links and conversation flow use the last 24 h of it, and waiting notes, item
// timelines and settle matching use whatever of it is there. `orchestration inbox` has only --limit
// (newest first), so the limit is grown until the oldest row returned is at or before the window
// start, or Orca has no more mail (fewer rows than asked), or INBOX_MAX (about 2 MB a 1,000 rows with
// --full; the CLI's 32 MB buffer). The next read starts at the limit that covered the window last time,
// so a steady read is one call. cut: the window was not covered (the oldest row is newer than its
// start and the limit was reached): the warning says from when.
export const INBOX_WINDOW = ASK_DAYS * DAY, INBOX_FIRST = 1000, INBOX_MAX = 10000
const rowAt = m => utc(m?.created_at)
// A read of so many rows can be more than a command's answer may hold (32 MB) or take too long. Then what a smaller one brought is used, as cut,
// and `most` says how many rows work, so that the next read does not ask for more; failed: whether that was for its 'size' or for something 'else', a slow moment. most: what an earlier read said. stopped(): nobody waits any more.
export async function readInbox(read, now, first = INBOX_FIRST, clock = Date.now, { most = INBOX_MAX, stopped = () => false } = {}) {
  const from = now - INBOX_WINDOW, t0 = clock()
  let limit = Math.max(INBOX_FIRST, Math.min(most, Math.round(first) || INBOX_FIRST)), reads = 0, messages = [], oldest = 0, worked = 0, failed = ''
  for (;;) {
    let reply
    try { reply = await read(['orchestration','inbox','--full','--limit',String(limit)]) } catch (err) {
      if (stopped() || !worked && limit <= INBOX_FIRST) throw err
      failed = [err?.code, err?.detail?.code].includes('ERR_CHILD_PROCESS_STDIO_MAXBUFFER') ? 'size' : 'else'
      if (worked) { limit = most = worked; break }
      limit = most = Math.max(INBOX_FIRST, Math.floor(limit / 2)); continue
    }
    reads++; worked = limit
    messages = Array.isArray(reply?.messages) ? reply.messages : []
    oldest = messages.reduce((o, m) => { const t = rowAt(m); return t && (!o || t < o) ? t : o }, 0)
    if (messages.length < limit || !oldest || oldest <= from || limit >= most) break
    // As many rows again as the window needs at the rate seen so far, with a quarter more; at least double.
    const need = Math.ceil(messages.length * (now - from) / Math.max(60000, now - oldest) * 1.25)
    limit = Math.min(most, Math.max(limit * 2, need))
  }
  const cut = messages.length >= limit && oldest > from
  // Next time: this limit if it was needed, else room for what came back and some more mail.
  const next = cut || oldest <= from && messages.length >= limit ? limit : Math.max(INBOX_FIRST, Math.min(limit, Math.ceil(messages.length * 1.25)))
  return {messages, limit, next, most, failed, reads, oldest: oldest || null, from, cut, ms: clock() - t0}
}
// "Dec 14 10:20", in the active timezone, as the panel shows times.
export const timeLabel = ms => formatMonthDayTime(ms)
export const inboxWarning = r => r?.cut && r.oldest ? 'Messages before ' + timeLabel(r.oldest) + ' ' + tzLabel(r.oldest) + ' not loaded: map links and history older than that may be missing' : ''

// 0.10.2: an In progress worker with no activity for 30 min. Its own agent's time when the worktree
// listing shows it (matched by the Orca session id in resource.endpointIncarnation, "structured:<id>"),
// else the whole worktree's latest activity (then another busy agent there hides a quiet worker).
export const QUIET_WARNING = 'Worker quiet for 30m+'
export function workerSession(w) {
  const inc = w?.resource?.endpointIncarnation
  const m = typeof inc === 'string' ? /^[a-z-]+:([0-9a-f-]{8,64})$/i.exec(inc) : null
  return m ? m[1] : null
}
export function workerActivity(w, activity, sessionActivity) {
  const sid = workerSession(w)
  if (sid && sessionActivity?.has(sid)) return sessionActivity.get(sid) || 0
  const ws = typeof w?.projection?.workspace?.id === 'string' ? w.projection.workspace.id : typeof w?.resource?.worktreeId === 'string' ? w.resource.worktreeId : null
  return (ws && activity?.get(ws)) || 0
}

// Only the bounded list travels. Keep the Home chat, known activity and direct chats
// ahead of idle automation runs. Report any omission, without sending extra routes.
function chatRows(list, panes, items, busyChats) {
  const working = new Set([...panes.filter(p => p[2]).map(p => p[4]), ...Object.values(busyChats || {}).flat()])
  const linked = new Set(items.filter(i => i[2] === 'in_progress' || i[2] === 'needs_you').map(i => i[5]))
  const rank = c => c[2] ? 0 : working.has(c[0]) ? 1 : linked.has(c[0]) ? 2 : c[4] ? 4 : 3
  const chatSummary = {}
  const chats = Object.fromEntries(Object.entries(list).map(([bot, rows]) => {
    const shown = rows.sort((a,b) => rank(a) - rank(b) || b[3] - a[3]).slice(0,16)
    const automated = shown.flatMap((row, i) => row[4] ? [i] : [])
    if (automated.length || rows.length > shown.length) chatSummary[bot] = { total: rows.length, automated }
    return [bot, shown.map(row => row.slice(0,4))]
  }))
  return { chats, chatSummary }
}
function chatRow(token, c) {
  const home = !!c.home && (!c.homeOf || c.homeOf === 'owner')
  const automatic = !home && ['source','origin','kind','trigger'].some(k => /automation|cron|schedul/i.test(c[k] || ''))
  const title = text(c.title || '').trim()
  return [token, home ? 'Home' : title.slice(0,80) || 'Untitled chat', home, Number(c.lastActivityAt) || 0, automatic]
}

// 0.15.5: a pane row is [bot, pane, working, title, chat]. chat: the panel's token of the chat that runs in it, by the
// session Orca names. Orca gives no pane titles any more, so without it the panel took every working pane for Home's.
// Rows come with the session's id in that place; it never stays: a session with no listed chat has no fifth value.
export function linkPanes(rows, tokenOf) {
  for (const r of rows) { const token = tokenOf.get(r[4]); r.length = 4; if (token) r.push(token) }
  return rows
}

// 0.15.5: since when an In progress worker's own turn is over and it waits for a command it started (tests, a build), else
// null. Orca's worker-list says so (stage.backgroundWait: {since, commands}). The commands themselves are never kept: they
// can hold secrets. Missing or odd: null, and the worker shows as running.
export function commandWait(w, now) {
  const b = w?.projection?.stage?.backgroundWait
  return Array.isArray(b?.commands) && b.commands.length && Number.isInteger(b.since) && b.since > 1e12 && b.since <= now + 60000 ? b.since : null
}

// The most worker-show calls in one read, newest workers first (0.16.0): with no saved times a first read made one for every
// worker of the day. The ones left over have their item link's times until a next read asks.
export const SHOW_MAX = 30
// The panel asks every 12 s while things move. A read used to take longer than half of that, so every second question read again; now
// that a read is short, this keeps it so instead of doubling the reads.
// What a quick read can change for the panel.
const QUICK_KEYS = ['unread', 'items', 'workers', 'unlinked', 'flows', 'home', 'chats', 'chatSummary', 'warnings']
const READ_GAP_MS = 15000, PEER_LATER_MS = 15000
// 0.6.2 / 0.9.9: ONE resolver for a worker's outcome lives in src/state.js (BotState.resolveWorker)
// and is re-exported here so full reads, live changes, Work rows, cards, group chips and timelines
// all share the exact same decision function.
export { resolveWorker }
export * from './mail.mjs'
export * from './items.mjs'
// Opening something in the Orca window the person looks at (0.6.0). The panel runs in this
// machine's Orca, and an orca://bot/<bot id>[?botItem=<n>] link handled on this machine opens the
// bot (its Home chat) or one of its items in this window, also for a bot that lives on a paired
// computer: a client lists its server's bots under the same ids. `bot chats open --focus` makes
// the chat active in the window of the machine the bot lives on, so it is used only when that
// machine is this one. Only ids the worker read itself go into a link; nothing else is opened.
export const botLink = (botId, item) => !validBotId(botId) ? null :
  'orca://bot/' + botId + (Number.isInteger(item) && item > 0 && item < 1e10 ? '?botItem=' + item : '')
export const defaultOpener = {
  platform: process.platform,
  openUrl: url => execute(OPEN_BIN, [url], {timeout: 8000, shell: false}).then(() => true),
  // The chosen option, so it can be pasted into Orca's item if Orca shows no button for it.
  copy: value => new Promise((resolve, reject) => {
    const p = spawn(PBCOPY_BIN, [], {stdio: ['pipe', 'ignore', 'ignore'], env: {...process.env, LANG: 'en_US.UTF-8'}})
    p.on('error', reject)
    p.on('close', code => code === 0 ? resolve(true) : reject(Error('pbcopy exit ' + code)))
    p.stdin.end(String(value))
  })
}
// 0.9.1: reads which bot actually started each dispatch from Orca's local SQLite files (read-only),
// so a worker linked to another bot's item still belongs to its starter.
export function readDispatchStarters(dir = ORCA_DIR, open = null) {
  const byBotId = new Map(), byCreator = new Map(), byRun = new Map()
  if (!open || !dir) return { byBotId, byCreator, byRun }
  const conflicts = new Set()
  let w, o, workFailed = false, creatorFailed = false
  function record(map, id, owner) {
    if (map.has(id) && map.get(id) !== owner) conflicts.add(id)
    map.set(id, owner)
  }
  try {
    const wp = join(dir, 'bot-work.sqlite')
    if (existsSync(wp)) {
      w = open(wp)
      // Keep history only until an open record for this dispatch is known.
      // A handoff must be independent of SQLite row order.
      const current = new Set()
      for (const r of w.prepare('SELECT bot_id, dispatch_id, closed_at IS NULL AS is_open FROM bot_work WHERE dispatch_id IS NOT NULL').all() || []) {
        const id = String(r.dispatch_id)
        if (current.has(id)) {
          if (!r.is_open) continue
        } else if (r.is_open) {
          current.add(id)
          byBotId.delete(id)
          conflicts.delete(id)
        }
        record(byBotId, id, String(r.bot_id))
      }
    } else workFailed = true
  } catch { workFailed = true } finally { try { w?.close() } catch {} }
  try {
    const op = join(dir, 'orchestration.db')
    if (existsSync(op)) {
      o = open(op)
      for (const r of o.prepare('SELECT id, creator_orca_session_id FROM dispatch_contexts WHERE creator_orca_session_id IS NOT NULL').all() || [])
        if (!byBotId.has(String(r.id))) record(byCreator, String(r.id), String(r.creator_orca_session_id))
      try {
        for (const r of o.prepare('SELECT id, coordinator_orca_session_id FROM runs WHERE coordinator_orca_session_id IS NOT NULL').all() || [])
          byRun.set(String(r.id), String(r.coordinator_orca_session_id))
      } catch {}
    } else creatorFailed = true
  } catch { creatorFailed = true } finally { try { o?.close() } catch {} }
  return { byBotId, byCreator, byRun, conflicts, workFailed, creatorFailed }
}
// cache: {load() -> {id: info} | null, save({id: info})}, where the worker-show answers are kept
// between worker runs (the plugin's own storage); none in tests unless given.
// prompts: optional local Claude transcript reader ({read({chats, names, botOfHome, now}) -> {prompts, available}}).
// dispatchStarters: optional () -> {byBotId: Map<dispatchId, botId>, byCreator: Map<dispatchId, sessionId>, byRun?: Map<runId, sessionId>}.
// workerTab: optional (session, workspace) -> where a worker's tab stands (worker-open.mjs); only for this machine's Orca.
// savedMap(): the map stored last. Asked for only when a bot's items cannot be read and never were: its rows, decisions with them, then stand
// for that bot until a list comes, on the screen and in the map that is stored next.
// watched(): whether anybody looks. News of another computer starts a read only then; the next one who looks asks that computer anyway.
// others(): whether the Orcas on other computers may be asked (the layout file's otherComputers).
// botHomes: optional () -> {bySlug: Map<slugLower, {id, name, slug}>, byId: Map<botId, slug>} from ~/.orca/bots/*/bot.json.
// The panel's name for a chat (0.15.7): random, so no chat id reaches the panel, and the same one in every read for the same
// chat of the same bot at the same place. A new one each read left a row that is held under the pointer with a name nobody
// knew any more. begin() is one read: of() keeps or makes a name, done() forgets every chat that read did not have, so a
// closed chat's name is refused and none pile up. A read that fails calls no done(): the names before it stay.
export function createChatTokens(make = randomUUID) {
  let known = new Map()
  return {
    begin() {
      const read = new Map()
      return {
        of(t) {
          const key = JSON.stringify([t.bot, t.id, t.env || ''])
          if (!read.has(key)) read.set(key, known.get(key) || make())
          return read.get(key)
        },
        done() { known = read }
      }
    },
    get size() { return known.size }
  }
}
// A preview stays with a chat target in memory. Shared snapshots, live posts and storage never carry it.
function preview(value) {
  return typeof value === 'string' ? Array.from(text(value.split(/[\r\n\u2028\u2029]/,1)[0])).slice(0,160).join('') : ''
}
export function createService(run=cli, clock=Date.now, layoutFile=NO_LAYOUT, {opener=defaultOpener, cache=null, runInEnv=null, prompts=null, dispatchStarters=null, botHomes=null, ownerName=()=>'', watched=()=>true, workerTab=null, openLog=()=>{}, openWait=undefined, changes=()=>null, botNames=()=>null, heard=()=>{}, readDone=()=>{}, others=()=>true, notes=()=>[], savedMap=async()=>null, log=()=>{}, leaveMs=5000,quietMinutes=()=>30,structured=false}={}) {
  // Standalone service consumers before 1.2 expect English lines. Frames always receive parameters.
  const warning=(key,values={})=>structured?{key,...values}:globalThis.BotState.i18n.t('warning.'+key,values)
  let homeWorkspaces = new Map(), localKeysNow = new Set()
  // 0.16.0: the bots of another Orca answer in their own time; their answer brings a new snapshot, if it says something new.
  const peers = runInEnv && createPeers({ run: runInEnv, environments: signal => savedEnvironments(runInEnv, signal), ok: { bot: validBotName, chat: validChat, arg: b => botArg(b.id, b.name) }, isSelf: b => localKeysNow.has(botKeyOf(b)), windowMs: INBOX_WINDOW, at: rowAt, clock,
    changed: () => { if (last && watched()) read().then(() => heard(), () => {}) } })
  // A read that starts now or after the running one. The running one's callers get theirs.
  const read = (signal, force) => (inFlight || Promise.resolve()).catch(() => {}).then(() => start(signal, force))
  let startedAt = 0
  let quickFlight = null, waitFull = false // no quick read before the next full one
  const marks = createMarks({ changes: () => changes(), botNames, clock })
  // readDone: whoever does quick reads looks at what moved while this one ran.
  // Several windows may wait for one read. It has a signal of its own, and ends early only leaveMs after the last one left: one hidden for a moment, again and again, would else begin a new one each time.
  const start = (signal, force) => {
    if (inFlight && waiting.stop.signal.aborted) return read(signal, force) // one that all have left: not for who comes now
    if (!inFlight) {
      const stop = new AbortController()
      startedAt = clock(); waiting = { stop, n: 0 }
      inFlight = Promise.resolve(quickFlight).catch(() => {}).then(() => collect(stop.signal, force)).then(r => { queueMicrotask(readDone); return r }).finally(() => { inFlight = null; clearTimeout(waiting.leave) })
    }
    const all = inFlight, w = waiting
    w.n++; clearTimeout(w.leave) // whoever comes back in time goes on waiting for it
    return !signal ? all : new Promise((ok, no) => {
      const gone = () => { if (!--w.n) w.leave = setTimeout(() => { if (inFlight === all) { startedAt = 0; w.stop.abort(signal.reason) } }, leaveMs).unref?.(); no(signal.reason) } // startedAt: nothing was "just read"
      all.then(ok, no).finally(() => signal.removeEventListener('abort', gone))
      if (signal.aborted) gone(); else signal.addEventListener('abort', gone, { once: true })
    })
  }
  // What moved, asked for alone; the rest of the snapshot stays. {asked, change}: how many commands, and what the panel does
  // not have yet (reload: the whole snapshot). It never counts as a full read, so those come as often as ever.
  const quick = (want, signal) => quickFlight ||= (async () => {
    if (inFlight) { await inFlight.catch(() => {}); want = moved() }
    if (!last || !want) return { asked: 0, change: null }
    const before = last, n = { asked: 0 }
    await collect(signal, false, want, n)
    if (last === before) return { asked: n.asked, change: null }
    last = { ...last, at: before.at }
    if (want.bots) return { asked: n.asked, change: { reload: true } }
    const change = {}
    for (const k of QUICK_KEYS) if (JSON.stringify(last[k]) !== JSON.stringify(before[k])) change[k] = last[k] ?? null
    return { asked: n.asked, change: Object.keys(change).length ? change : null }
  })().finally(() => { quickFlight = null })
  // What moved since the last read began and only a read can tell, or null. ended: also what that read may have overwritten.
  const moved = (files = new Set(ALL_FILES), ended = true) => {
    if (waitFull) return null
    const m = marks.moved(files, ended), places = new Set(homeWorkspaces.keys()), late = ended ? reads.behind() : new Set()
    const items = new Set([...(m?.items || []), ...late].filter(id => botIds.has(id))), chats = new Set([...(m?.chats || [])].filter(p => places.has(p)))
    return m?.workers.size || items.size || chats.size || m?.bots ? { workers: m?.workers || new Set(), items, chats, bots: !!m?.bots } : null
  }
  let savedBy = null
  const saved = async bot => {
    if (!savedBy) {
      let v = null
      try { v = await savedMap() } catch (err) { log('Saved map not read: ' + describe(err)) }
      if (v?.schema !== globalThis.BotState.SCHEMA || !Array.isArray(v.items)) return null // asked for again at the next read
      savedBy = Map.groupBy(v.items.filter(i => Array.isArray(i) && typeof i[6]?.uid === 'string'), i => i[0])
    }
    return savedBy.get(bot)?.map(fromSaved) || null
  }
  const reads = createReads({ clock, saved, changes: () => changes(), inbox: (read, now, first, more) => readInbox(read, now, first, clock, more), at: rowAt, log: (bot, what, err) => log(`Not read: ${what} of ${bot}: ${describe(err)}`) })
  const targets = new Map(), workerTargets = new Map(), dispatchCache = new Map()
  const chatTokens=createChatTokens()
  let cacheLoaded=!cache, cacheChanged=false
  const showWorker=createWorkerOpener({run,tab:async(session,workspace)=>workerTab?workerTab(session,workspace):null,log:openLog,...(openWait?{wait:openWait}:{})})
  let last=null, lastOthers=null, noted=null, inFlight=null, waiting=null, context=null, mail=new Map(), recent='', peerRecent='', peerMark=null, peerMarkAt=0, promptSig='', inboxNext=INBOX_FIRST, mailKeep=1500
  let peerSyncInFlight=null
  const keptDispatches = () => Object.fromEntries([...dispatchCache].filter(([, i]) => i.start >= clock() - 3 * DAY).sort((a, b) => b[1].start - a[1].start).slice(0, 400))
  const dispatchSaver = createSaver({ every: 300000, clock, save: async v => cache?.save(v) })
  const botKeyOf = b => validBotId(b?.id) ? b.id : (validBotName(b?.name) ? b.name : '')
  const loadHomes = () => {
    if (!botHomes) return { bySlug: new Map(), byId: new Map() }
    try {
      const h = botHomes()
      if (h && h.bySlug instanceof Map && h.byId instanceof Map) return h
    } catch {}
    return { bySlug: new Map(), byId: new Map() }
  }
  const promptFlows = list => (Array.isArray(list) ? list : []).map(p => {
    const clean = text(p.text)
    const oneLine = clean.replace(/\s+/g, ' ').trim()
    const title = oneLine.length > 80 ? oneLine.slice(0, 80).trimEnd() + '…' : oneLine
    return { id: p.id, a: 'ME', b: p.bot, time: p.time, title, kind: 4, waiting: false, inferred: false, answered: 0, body: clean.slice(0, BODY) }
  })
  const readPrompts = (ownerChats, botKeys, botOfHomeFn, now) => {
    if (!prompts) return { flows: [], available: false }
    try {
      const pr = prompts.read({ chats: ownerChats, names: botKeys, botOfHome: botOfHomeFn, now })
      return { flows: promptFlows(pr?.prompts), available: !!pr?.available }
    } catch { return { flows: [], available: false } }
  }
  // Live state maps keyed by canonical botKey (Orca bot.id UUID).
  // orcaBotIds: botKey -> real Orca bot.id UUID (for orca://bot/<id> deep links).
  // orcaNames: botKey -> live Orca bot.name (for CLI --bot <name> / --to bot:<name>).
  let orcaBotIds=new Map()
  let orcaNames=new Map()
  let botMeta=new Map()
  let homeBySlug=new Map()
  let homeById=new Map()
  const orcaName=bot=>orcaNames.get(bot)||botMeta.get(bot)?.name||bot
  const cliBotOf=bot=>botArg(orcaBotIds.get(bot),orcaName(bot))
  let botIds=new Map(), chatBots=new Map(), routesByChat=new Map(), chatInfo=new Map(), itemsByUid=new Map(), waitingByUid=new Map(), busy=null
  let uncertainActivity = new Set()
  let dispatchLinks=new Map(),chainNext=new Map(),knownStatus=new Map(),itemStatusByKey=new Map(),itemLinksByKey=new Map(),dispatchInfoMap=new Map(),runningAgents={}
  const workChats=new Map()
  let disputedChats = new Set(), busyConflict = false

  const buildBotLookup = (metaObj, extraNames = null) => {
    const nameToKey = new Map()
    const namesMap = new Map()
    const addAlias = (k, alias, force = false) => {
      if (!alias || typeof alias !== 'string') return
      const low = alias.toLowerCase()
      if (force || !nameToKey.has(low)) nameToKey.set(low, k)
      let arr = namesMap.get(k)
      if (!arr) { arr = []; namesMap.set(k, arr) }
      if (!arr.includes(alias)) arr.push(alias)
    }
    // Pass 1: exact live bot IDs and exact live bot names always take highest priority.
    for (const m of Object.values(metaObj || {})) {
      if (!m || !m.id) continue
      nameToKey.set(m.id.toLowerCase(), m.id)
      if (m.name) addAlias(m.id, m.name, true)
    }
    // Pass 2: older names (the layout's `was`), only when no bot has them now.
    for (const m of Object.values(metaObj || {})) if (m?.id && Array.isArray(m.aliases)) for (const a of m.aliases) addAlias(m.id, a, false)
    if (extraNames) {
      for (const [alias, k] of extraNames) addAlias(k, alias, false)
    }
    const resolveBot = raw => {
      if (typeof raw !== 'string' || !raw) return null
      if (metaObj && Object.prototype.hasOwnProperty.call(metaObj, raw)) return raw
      for (const n of withoutHost(raw)) { const k = metaObj && Object.prototype.hasOwnProperty.call(metaObj, n) ? n : nameToKey.get(n.toLowerCase()); if (k) return k }
      return null
    }
    return { nameToKey, namesMap, resolveBot }
  }

  const oddStatus = new Set()
  const knownStatusName = raw => { const s = statusName(raw); if (unknownStatus(s) && !oddStatus.has(s) && oddStatus.size < 20) { oddStatus.add(s); log(`Orca has an item status this version does not know: ${s.slice(0, 40)}; shown as open under its own name`) }; return s }
  const keepMail = list => { mail=new Map(list.map(m=>[m.id,m])) }
  const chats = (bot,signal) => run(['bot','chats','--bot',cliBotOf(bot),'--all'],signal)
  const remoteLastSeen = (rk, list, map, resolveBot) => {
    let best = 0
    for (const m of list) {
      const p = payload(m), at = timestamp(m.created_at)
      if (!at) continue
      const from = senderOf(m, resolveBot(p.botRequest?.from) ? p.botRequest.from : p.botAnswer?.from, map, resolveBot)
      const to = ownerOf(map, m.to_handle)
      if (from === rk || to === rk) if (at > best) best = at
    }
    return best || null
  }
  // 1) Remote bots: discover paired client remote bots and probe their live state.
  function remoteSpecsOf({ rawBots, rawClients, layout, localMeta, localKeySet, localNameSet }) {
    const remoteSpecs = []
    const seenRemoteKey = new Set(localKeySet)
    const seenRemoteName = new Set(localNameSet)
    // 0.10.4: a client entry without an id that still carries a renamed bot's old name is that same bot.
    const oldNames = new Set(Object.values(localMeta).flatMap(m => m.aliases || []).map(a => a.toLowerCase()))
    const serverById = new Map(rawBots.filter(x => x.server && validBotId(x.id)).map(x => [x.id, x]))
    const serverByName = new Map(rawBots.filter(x => x.server && validBotName(x.name)).map(x => [x.name.toLowerCase(), x]))
    for (const client of rawClients) {
      for (const cb of Array.isArray(client?.bots) ? client.bots : []) {
        if (!validBotName(cb?.name)) continue
        const k = botKeyOf(cb)
        if (!k || seenRemoteKey.has(k) || seenRemoteName.has(cb.name.toLowerCase())) continue
        if (!validBotId(cb.id) && oldNames.has(cb.name.toLowerCase())) continue
        seenRemoteKey.add(k)
        seenRemoteName.add(cb.name.toLowerCase())
        const srv = (validBotId(cb.id) && serverById.get(cb.id)) || serverByName.get(cb.name.toLowerCase()) || null
        const where = safePlaceName(client?.name, '')
        remoteSpecs.push({ id: k, name: cb.name, realId: validBotId(cb.id) ? cb.id : (validBotId(srv?.id) ? srv.id : null), where, remote: true })
      }
    }
    // One the layout names as a bot on another computer stays on the map, as away, while that computer tells nothing.
    for (const e of layout.bots) {
      const low = e.name.toLowerCase()
      if (!e.away || !validBotName(e.name) || seenRemoteName.has(low) || seenRemoteKey.has(e.key)) continue
      const srv = serverById.get(e.key) || serverByName.get(low), name = !e.named && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(e.key) && (serverById.get(e.key)?.name || e.label) || e.name, realId = validBotId(srv?.id) ? srv.id : e.key !== e.name && validBotId(e.key) ? e.key : null, k = realId || e.name
      if (seenRemoteKey.has(k)) continue
      seenRemoteKey.add(k)
      seenRemoteName.add(low)
      remoteSpecs.push({ id: k, name, realId, where: '', remote: true })
    }
    return remoteSpecs
  }
  // What peers.mjs last heard from there, and only that: nothing here waits for the other computer.
  function collectRemoteBots({ quick, remoteSpecs, tokens, nextOrcaBotIds, nextBotIds, nextOrcaNames, panes, chatOwners, nextTargets, home, chatList }) {
    const peerMessagesList = []
    const peerEnvs = new Map()
    const remoteOnline = new Set()
    // A quick read sends the panel only its own part, so what came from there since the last full read is still news.
    const theirs = others() ? peers : null
    if (!quick) theirs?.give()
    for (const spec of remoteSpecs) {
      if (spec.realId) {
        nextOrcaBotIds.set(spec.id, spec.realId)
        nextBotIds.set(spec.realId, spec.id)
      }
      nextOrcaNames.set(spec.id, spec.name)
      const heard = theirs?.get(spec)
      if (!heard) continue
      const { bot, env } = heard
      if (validBotId(bot.id) && !spec.realId) {
        spec.realId = bot.id
        // If offline spec fell back to name key, upgrade its id to the real bot.id!
        if (spec.id === spec.name) spec.id = bot.id
      }
      if (spec.realId) {
        nextOrcaBotIds.set(spec.id, spec.realId)
        nextBotIds.set(spec.realId, spec.id)
      }
      nextOrcaNames.set(spec.id, bot.name || spec.name)
      remoteOnline.add(spec.id)
      peerEnvs.set(spec.id, env)
      const tokenOf = new Map()
      for (const c of heard.chats) {
        chatOwners.set('orca_session_id:' + c.id, spec.id)
        if (c.closed) continue
        const target = { bot: spec.id, id: c.id, env }, token = tokens.of(target)
        nextTargets.set(token, { ...target, preview: preview(c.lastSaid) }); tokenOf.set(c.id, token)
        const row = chatRow(token, c)
        if (row[2]) home[spec.id] = token
        ;(chatList[spec.id] ||= []).push(row)
      }
      panes.push(...linkPanes(heard.agents.filter(a => typeof a.paneKey === 'string' && a.paneKey.length < 300)
        .map(a => [spec.id, a.paneKey, a.state === 'working', text(a.title || '').slice(0, 80), a.orcaSessionId]), tokenOf))
      if (heard.messages.length) peerMessagesList.push(heard.messages)
    }
    return { remoteOnline, peerEnvs, peerMessagesList }
  }
  function buildOfflineRemoteBots({ remoteSpecs, remoteOnline, allMessages, owners, flowsOut, resolveBot }) {
    let remoteBots = null
    for (const spec of remoteSpecs) {
      if (remoteOnline.has(spec.id)) continue
      let seenAt = remoteLastSeen(spec.id, allMessages, owners, resolveBot)
      for (const f of flowsOut) if ((f.a === spec.id || f.b === spec.id) && f.time > (seenAt || 0)) seenAt = f.time
      ;(remoteBots ||= {})[spec.id] = { where: safePlaceName(spec.where, structured ? '' : 'the other Orca'), lastSeen: seenAt, ...(others() ? {} : { unasked: true }) }
    }
    return remoteBots
  }
  // 2) Items: map local chats, item rows, dispatch links (with starter attribution), waiting notes and alerts.
  // The lines of notes() in the last answer, as they are now. Gives all lines when that changed something, else null.
  function renote() {
    const lines=notes();if(!last||!noted||JSON.stringify(lines)===JSON.stringify(noted.lines))return null
    const warnings=[...last.warnings];warnings.splice(noted.at,noted.lines.length,...lines);noted={at:noted.at,lines};last={...last,warnings};return warnings
  }
  function collectItemLinks({ tokens, byBot, index0, chatOwners, nextBotIds, metaObj, now, nextChatBots, nextRoutes, nextChatInfo, nextTargets, home, chatList, nextItemStatus, nextItemLinks, nextItems, nextWaiting, cards, links, waiting, warnings, items }) {
    const starters = dispatchStarters ? dispatchStarters() : null
    const starterOf = ref => {
      const bid = starters?.byBotId?.get(ref)
      if (bid && nextBotIds.has(bid)) return nextBotIds.get(bid)
      const cid = starters?.byCreator?.get(ref)
      if (cid && chatOwners.has('orca_session_id:' + cid)) return chatOwners.get('orca_session_id:' + cid)
      return null
    }
    for (const {bot,records,ids} of byBot) {
      const routes = new Map()
      for (const [id,c] of ids) {
        nextChatBots.set(id, bot)
        nextChatInfo.set(id, c)
        if (c.closed) continue
        const token = tokens.of({ bot, id })
        routes.set(id, token)
        nextRoutes.set(id, token)
        nextTargets.set(token, { bot, id, preview:c.preview })
        const row = chatRow(token, c)
        if (row[2]) home[bot] = token
        ;(chatList[bot] ||= []).push(row)
      }
      for (const i of records) {
        cards.push(itemCard(bot, i))
        const status = knownStatusName(i.status)
        const itemKey = bot + '#' + i.number
        nextItemStatus.set(itemKey, status)
        for (const l of i.links || []) {
          if (l.kind !== 'dispatch') continue
          if (typeof l.ref === 'string' && l.ref) {
            let arr = nextItemLinks.get(itemKey); if (!arr) { arr = []; nextItemLinks.set(itemKey, arr) }
            arr.push({ id: l.ref, state: l.state, startedAt: timestamp(l.startedAt), settledAt: timestamp(l.settledAt), report: text(l.report?.subject).slice(0, SHORT) })
          }
          for (const ref of new Set([l.ref, l.latest].filter(Boolean))) {
            const starter = starterOf(ref), prev = links.get(ref)
            if (!prev || (starter && bot === starter && !prev.ownItem))
              links.set(ref, { bot: starter || bot, itemBot: bot, number: i.number, link: l, title: i.title, itemStatus: status, itemKey, ownItem: !starter || bot === starter })
          }
        }
        if (!shown(status, timestamp(i.closedAt), now)) continue
        const uid = typeof i.uid === 'string' ? i.uid : bot + '#' + i.number
        const extra = itemExtra(i, status, ids.get(i.chat?.id), index0, bot)
        // Only Orca's file says when a question was asked, and a CLI read without eventId may only keep the previous
        // eventId when updatedAt, text and options prove it is the exact same unchanged question (never inherit on a new one).
        const was = previousItem(uid, bot, i.number)
        const sameUnchangedQ = status === 'needs_you' && was?.[2] === status && was[6]?.updatedAt > 0 && extra.updatedAt > 0 && was[6].updatedAt === extra.updatedAt && was[4] === (extra.outside ? '' : text(i.question?.text)) && JSON.stringify(was[6].options || []) === JSON.stringify(extra.options || [])
        if (sameUnchangedQ && !extra.askedAt && was[6]?.askedAt) extra.askedAt = was[6].askedAt
        if (sameUnchangedQ && !extra.eventId && was[6]?.eventId) extra.eventId = normEventId(was[6].eventId)
        if (status === 'waiting') { waiting.push({ bot, note: extra.note }); nextWaiting.set(uid, { bot, note: extra.note }) }
        if (waitAlert(i, now)) warnings.push(warning('waiting',{bot:metaObj[bot]?.name||bot,id:i.number}))
        const row = itemRow(bot, i, status, routes.get(i.chat?.id), extra)
        // A reassignment keeps the UID and number. Separate bot reads can
        // straddle it, including when one came from the saved map.
        const prior = nextItems.get(uid)
        if (prior !== undefined) items[prior][6].unsure = extra.unsure = true
        nextItems.set(uid, items.length)
        items.push(row)
      }
    }
    return { starters, starterOf }
  }
  // 3) Workers: resolve dispatch owners, chain edges, worker-show cache, siblings, status rows, unlinked and targets.
  async function collectWorkers({ dispatches, links, chatOwners, starters, starterOf, allMessages, nextItemLinks, activity, sessionActivity, metaObj, now, read, signal, warnings, workers, nextDispatchInfo, homeOfWorkspace }) {
    const linked = dispatches.filter(w => links.has(w.dispatchId))
    const owners = new Map(chatOwners), runBots = new Map()
    for (const w of linked) {
      const bot = links.get(w.dispatchId).bot
      owners.set('dispatch:' + w.dispatchId, bot)
      if (w.runId) runBots.set(w.runId, (runBots.get(w.runId) || new Set()).add(bot))
    }
    for (const [runId, bots] of runBots) if (bots.size === 1) owners.set('run:' + runId, [...bots][0])
    if (starters?.byRun) {
      for (const [runId, sessId] of starters.byRun) {
        if (!owners.has('run:' + runId) && chatOwners.has('orca_session_id:' + sessId))
          owners.set('run:' + runId, chatOwners.get('orca_session_id:' + sessId))
      }
    }
    const statusOf = w => w.projection?.outcome === 'in_progress' && w.projection?.liveness?.verdict === 'live' ? 'In progress' : RESULT[w.workerState] || 'Unconfirmed'
    const next = new Map(), byDispatch = new Map(dispatches.map(w => [w.dispatchId, w]))
    for (const [ref, v] of links) if (v.link.latest && v.link.latest !== ref && v.link.ref === ref) next.set(ref, v.link.latest)
    for (const w of dispatches) chainEdges(next, w, dispatchCache.get(w.dispatchId)?.chain)
    const finalStatus = id => { const w = byDispatch.get(id); if (w) return statusOf(w); const l = [...links.values()].find(v => v.link.ref === id)?.link; return LINK_STATE[l?.state] || (l?.state === 'working' ? 'In progress' : '') }
    const recentEnough = w => {
      const l = links.get(w.dispatchId).link, status = statusOf(w)
      if (status === 'In progress') return true
      const ended = timestamp(l.settledAt), cached = dispatchCache.get(w.dispatchId)
      if (ended) return ended >= now - DAY
      if (cached && cached.state === w.workerState) return (cached.completed || cached.changed || cached.start) >= now - DAY
      return true
    }
    const latest = linked.filter(recentEnough)
    const needsShow = (w, link, info) => {
      if (!info?.start) return true
      const own = statusOf(w), fromLink = LINK_STATE[link.state]
      if (CHECK.has(own) || (fromLink && fromLink !== own && own !== 'In progress')) return true
      return own !== 'In progress' && !timestamp(link.settledAt)
    }
    const workerDoneReport = new Map()
    for (const m of allMessages) {
      if (m.type !== 'worker_done') continue
      const p = payload(m)
      const did = [m.from_handle, m.to_handle].map(h => /^dispatch:(.+)$/.exec(String(h || ''))?.[1]).find(Boolean) || p.dispatchId
      if (did && !workerDoneReport.has(did) && m.subject) workerDoneReport.set(did, text(m.subject).slice(0, SHORT))
    }
    let asked = 0
    const pass1 = await limited(latest, async w => {
      const meta = links.get(w.dispatchId)
      const { link } = meta
      let info = dispatchCache.get(w.dispatchId)
      if (info && info.state !== w.workerState && !needsShow(w, link, info)) { info = { ...info, state: w.workerState }; dispatchCache.set(w.dispatchId, info); cacheChanged = true }
      if ((!info || info.state !== w.workerState) && needsShow(w, link, info)) {
        // Orca's file has the same times. Only what a failed one was handed on to is Orca's to say.
        const d = CHECK.has(statusOf(w)) ? null : reads.dispatch(w.dispatchId)
        const result = d ? { dispatch: { dispatchedAt: d.dispatched_at, createdAt: d.created_at, completedAt: d.completed_at, followUpOf: d.follows }, worker: { updatedAt: d.updated_at } }
          : asked++ < SHOW_MAX ? await read(['orchestration', 'worker-show', '--dispatch', w.dispatchId, '--full']).catch(err => { if (signal?.aborted) throw err; notShown(w.dispatchId, err); return null }) : {}
        // Asked again at the next read; until then what was known, or its item link's times.
        if (!result) return { w, meta, info: info || {}, start: info?.start || timestamp(link.startedAt), unread: true }
        info = { state: w.workerState, start: utc(result.dispatch?.dispatchedAt || result.dispatch?.createdAt),
          completed: utc(result.dispatch?.completedAt), changed: utc(result.worker?.updatedAt),
          chain: { handedOnTo: typeof result.handedOnTo === 'string' ? result.handedOnTo : null, followUpOf: typeof result.dispatch?.followUpOf === 'string' ? result.dispatch.followUpOf : null } }
        if (info.start) { dispatchCache.set(w.dispatchId, info); cacheChanged = true }
      }
      info ||= {}
      if (info.chain) chainEdges(next, w, info.chain)
      const start = info.start || timestamp(link.startedAt)
      return { w, meta, info, start }
    })
    const startByDispatch = new Map(pass1.map(x => [x.w.dispatchId, x.start]))
    const endByDispatch = new Map(pass1.map(x => [x.w.dispatchId, timestamp(x.meta.link.settledAt) || x.info.completed || x.info.changed || 0]))
    const siblingsByItem = siblingsOf(nextItemLinks, linked.map(w => {
      const meta = links.get(w.dispatchId), cached = dispatchCache.get(w.dispatchId)
      return [meta.itemKey, { id: w.dispatchId, status: statusOf(w), start: startByDispatch.get(w.dispatchId) || cached?.start || timestamp(meta.link.startedAt),
        end: endByDispatch.get(w.dispatchId) || timestamp(meta.link.settledAt) || cached?.completed || cached?.changed || 0 }]
    }))
    const jobs = pass1.map(({ w, meta, info, start, unread }) => {
      const { bot, number, link, title, itemStatus, itemKey } = meta
      const own = statusOf(w)
      const ownAt = info.completed || info.changed || 0
      const settled = timestamp(link.settledAt)
      const status = resolveWorker(w.dispatchId, own, { next, statusOf: finalStatus, link, ownAt, start, end: settled || ownAt, siblings: siblingsByItem.get(itemKey) || [], itemStatus }).status
      const ended = status === 'In progress' ? 0 : settled || info.completed || info.changed || 0
      const source = status === 'In progress' ? '' : settled || info.completed ? 'ended' : info.changed ? 'changed' : 'started'
      // A wait for a command that lasts warns like any quiet worker, and says what it waits for: it may hang.
      const wait = status === 'In progress' ? commandWait(w, now) : null
      const lastSeen = Math.max(start, wait || 0, workerActivity(w, activity, sessionActivity))
      const quiet = status === 'In progress' && !!lastSeen && now - lastSeen >= quietMinutes()*60000
      if (quiet) warnings.push(warning(wait?'held':'quiet',{bot:metaObj[bot]?.name||bot,id:number,n:quietMinutes()}))
      if (unread && (!(ended || start) || (ended || start) >= now - DAY)) warnings.push(warning('details',{bot:metaObj[bot]?.name||bot,id:number}))
      const named = workerTitle(title, link.latest && link.latest !== w.dispatchId ? '' : link.title)
      const reportSubject = text(link.report?.subject).slice(0, SHORT) || workerDoneReport.get(w.dispatchId) || ''
      const subject = reportSubject || named.subject
      nextDispatchInfo.set(w.dispatchId, { ownAt, report: reportSubject })
      const row = [bot, number, named.title, status, start, subject, ended || null, source, w.dispatchId]
      if (status === 'Resolved' || status === 'Handed on') row.push({ raw: own, itemStatus, ...(reportSubject ? { report: reportSubject } : {}) })
      else if (wait || quiet) row.push({ ...(wait ? { wait } : {}), ...(quiet ? { quiet: 1, ...(quietMinutes()!==30?{quietMinutes:quietMinutes()}:{}) } : {}) })
      else if (!unread && ended && !reportSubject && ['Completed','Stopped','Abandoned','Failed'].includes(status) &&
          link.settledAt && Object.hasOwn(link,'report') && link.report===null) row.push({noReport:true})
      return row
    })
    workers.push(...jobs.filter(j => j[3] === 'In progress' || (j[6] || j[4]) >= now - DAY).sort((a, b) => (b[6] || b[4]) - (a[6] || a[4])))
    const unlinked = dispatches.filter(w => !links.has(w.dispatchId) && statusOf(w) === 'In progress').slice(0, 20)
      .map(w => {
        // A dispatch can have a known starter even without an item. Use the
        // same starter as linked rows, then the unique owner of its run.
        const id = w.dispatchId, bots = w.runId && runBots.get(w.runId)
        const bot = starters?.conflicts?.has(id) ? null : starterOf(id) || (bots?.size === 1 ? [...bots][0] : null)
        const wait = commandWait(w, now)
        return [id, bot, timestamp(w.projection?.liveness?.observedAt) || null, ...(wait ? [wait] : [])]
      })
    const nextWorkerTargets = new Map()
    for (const w of dispatches) {
      if (typeof w.dispatchId !== 'string' || !w.dispatchId) continue
      const term = [w.agentTerminalHandle, w.resource?.terminalHandle].find(validChat) || null
      const linkedItem = links.get(w.dispatchId)
      const terminalActive = statusOf(w) === 'In progress' && w.terminalState !== 'released' && !!term
      const wsId = typeof w.projection?.workspace?.id === 'string' ? w.projection.workspace.id : (typeof w.resource?.worktreeId === 'string' ? w.resource.worktreeId : null)
      const session = chatSession(w)
      if (term || linkedItem || session) {
        nextWorkerTargets.set(w.dispatchId, { terminal: term, terminalActive, worktreeId: wsId, session, home: homeOfWorkspace.get(wsId) || null, bot: linkedItem?.bot || null, number: linkedItem?.number ?? null })
      }
    }
    return { owners, statusOf, next, unlinked, nextWorkerTargets }
  }
  // Answers a quick read uses again: which bots there are, and their workspaces.
  const kept = {}
  let saidNotShown = new Set()
  function notShown(id, err) { if (saidNotShown.has(id)) return; if (saidNotShown.size > 200) saidNotShown = new Set(); saidNotShown.add(id); log(`Not read: worker ${id}: ${describe(err)}`) }
  async function collect(signal, force = false, want = null, count = null) {
    const read = args=>{if(count)count.asked++;return run(args,signal)}
    const keep = (name, args) => want && !want.bots && kept[name] ? kept[name] : read(args).then(r => kept[name] = r)
    const toldBefore = reads.told()
    const taken = marks.take(), chatsMoved = want ? new Set() : marks.chatsMoved(taken), mailHad = new Set(mail.keys())
    // Nothing to build on: the next full read brings it.
    if (!reads.begin(force, want, signal)) { waitFull = true; return last }
    if(!cacheLoaded){cacheLoaded=true;try{const kept=await cache.load();for(const [id,info] of Object.entries(kept||{}))if(info&&typeof info==='object'&&Number(info.start)>0)dispatchCache.set(id,info)}catch{}}
    const homes = loadHomes()
    const rawResult = await keep('bots',['bot','list'])
    const rawBots = rawResult?.bots || []
    const rawClients = Array.isArray(rawResult?.clients) ? rawResult.clients : []
    if (!Array.isArray(rawResult?.bots)) throw Error('Orca gave no bot list')
    const listed = rawBots.filter(x => !x.server && validBotName(x.name) && botArg(x.id, x.name)) // none at all: a new Orca, and an empty map

    // Canonical key = bot.id (UUID). Deduplicate by key; if a fixture lists two bots without ids
    // under the same name, keep the first.
    const localEntries = []
    const localKeySet = new Set()
    const localNameSet = new Set()
    const nextOrcaNames = new Map()
    const nextOrcaBotIds = new Map()
    const nextBotIds = new Map()
    for (const b of listed) {
      const k = botKeyOf(b)
      if (!k || localKeySet.has(k)) continue
      localKeySet.add(k)
      localNameSet.add(b.name.toLowerCase())
      localEntries.push({ id: k, name: b.name, realId: validBotId(b.id) ? b.id : null, agent: text(b.agent), remote: false })
      nextOrcaNames.set(k, b.name)
      if (validBotId(b.id)) {
        nextOrcaBotIds.set(k, b.id)
        nextBotIds.set(b.id, k)
      }
    }
    orcaNames = nextOrcaNames
    // 0.9.7: seed botIds right after `bot list` so parallel Usage scans can attribute
    // worker dispatches even before the rest of snapshot() completes.
    orcaBotIds = new Map([...orcaBotIds, ...nextOrcaBotIds])
    if (!botIds.size) botIds = new Map(nextBotIds)

    const { layout, view: layoutView, problem: layoutProblem } = layoutFile.read(), localMeta = classifyBots(localEntries, layout)
    localKeysNow = localKeySet
    const remoteSpecs = remoteSpecsOf({ rawBots, rawClients, layout, localMeta, localKeySet, localNameSet })
    const mayAsk = others(), asked = want || !mayAsk ? null : peers?.look(remoteSpecs)
    const nextChatBots=new Map(), nextRoutes=new Map(), nextChatInfo=new Map(), nextItems=new Map(), nextWaiting=new Map(), nextItemStatus=new Map(), nextItemLinks=new Map(), nextDispatchInfo=new Map()
    const now=clock(), tokens=chatTokens.begin(), nextTargets=new Map(), chatOwners=new Map(), waiting=[], links=new Map()
    const items=[], workers=[], warnings=[], home={}, activity=new Map(), sessionActivity=new Map(), panes=[], cards=[], chatList={}
    // 0.8.0: one pool for the whole read. The workspace, worker and mail reads start with the bots'
    // reads instead of after them, and a bot's chats (cached 5 min) are read beside its items.
    const side=[()=>keep('trees',['worktree','ps','--limit','10000']),
      ()=>reads.workerList(read),
      ()=>reads.mailbox(read,inboxNext)]
    const placeOf=new Map([...homeWorkspaces].map(([place,bot])=>[bot,place]))
    const chatIds=(bot,fresh)=>reads.botChats(bot,placeOf.get(bot),()=>loadChats(bot),fresh||chatsMoved.has(placeOf.get(bot)))
    const loadChats=async bot=>{
      const rows=(await read(['bot','chats','--bot',cliBotOf(bot),'--all'])).chats.filter(c=>validChat(c.id))
      return new Map(rows.map(c=>[c.id,{preview:preview(c.lastSaid),home:c.home,homeOf:c.homeOf??null,closed:c.closed,title:typeof c.title==='string'?c.title.slice(0,120):'',lastActivityAt:Number(c.lastActivityAt)||0,
        ...(typeof c.source==='string'?{source:c.source}:{}),...(typeof c.origin==='string'?{origin:c.origin}:{}),...(typeof c.trigger==='string'?{trigger:c.trigger}:{}),...(typeof c.connector==='string'?{connector:c.connector}:{}),...(typeof c.kind==='string'?{kind:c.kind}:{}) }]))
    }
    const localKeys = localEntries.map(e => e.id)
    const listItems=bot=>reads.botItems(bot,nextOrcaBotIds.get(bot)||bot,()=>pages('items',tail=>read(['bot','item','list','--bot',cliBotOf(bot),'--all','--limit','100',...tail])))
    const jobsAll=[...side,...localKeys.map(bot=>()=>listItems(bot)),...localKeys.map(bot=>()=>chatIds(bot)),()=>reads.automations(read)]
    const done=await limited(jobsAll,f=>f())
    const [trees,dispatches,inbox]=done, moved=new Set(reads.movedAutomations())
    // One bot that cannot be read holds nobody up: it keeps what was read last, and is said to be unread if that is nothing.
    const unread={}
    const byBot=await limited(localKeys.map((bot,i)=>({bot,records:done[side.length+i],ids:done[side.length+localKeys.length+i]})),async({bot,records,ids})=>{
      if (moved.has(bot)) records=await listItems(bot)
      // A chat the items name that the cached list does not have: read the list again.
      if (ids&&!reads.fails(bot,'chats')&&records?.some(i=>i.chat?.id&&!ids.has(i.chat.id))) ids=await chatIds(bot,true)
      for (const what of ['items','chats']) if (reads.never(bot,what)) (unread[bot]||=[]).push(what)
      return {bot,records:records||[],ids:ids||new Map()}
    })
    reads.keep(localKeySet)
    for (const bot of localKeys) for (const what of ['items','chats']) if (reads.fails(bot,what))
      warnings.push(warning(what+(!unread[bot]?.includes(what)||what==='items'&&byBot.find(b=>b.bot===bot)?.records.some(i=>i.unsure)?'Saved':''),{bot:localMeta[bot]?.name||bot}))
    if(layoutProblem)warnings.push(...(structured?layoutFile.read().issues||[warning('layout')]:layoutProblem.split('\n')))
    const said={at:warnings.length,lines:notes()};warnings.push(...said.lines)
    if(trees.truncated)warnings.push(warning('workspace'))
    inboxNext=inbox.next;mailKeep=Math.max(1500,Math.ceil(inbox.messages.length*1.25))
    if(inbox.cut&&inbox.oldest)warnings.push(structured?warning('inbox',{at:inbox.oldest}):inboxWarning(inbox))

    // Cross-supplement ~/.orca/bots/*/bot.json home folder mapping with worktree ps paths.
    const nextHomeBySlug = new Map()
    const nextHomeById = new Map()
    for (const [slug, rec] of homes.bySlug) {
      if (nextBotIds.has(rec.id)) {
        const k = nextBotIds.get(rec.id)
        nextHomeBySlug.set(slug, k)
        if (!nextHomeById.has(k)) nextHomeById.set(k, rec.slug)
      }
    }
    const localNameToKey = new Map([...Object.values(localMeta).flatMap(m => (m.aliases || []).map(a => [a.toLowerCase(), m.id])), ...localEntries.map(e => [e.name.toLowerCase(), e.id])])
    for (const t of trees.worktrees || []) {
      const m = typeof t.path === 'string' ? /\/\.orca\/bots\/([^/]+)$/.exec(t.path) : null
      if (!m || !t.bot) continue
      const k = localNameToKey.get(String(t.bot).toLowerCase())
      if (k) {
        const slug = m[1]
        if (!nextHomeBySlug.has(slug.toLowerCase())) nextHomeBySlug.set(slug.toLowerCase(), k)
        if (!nextHomeById.has(k)) nextHomeById.set(k, slug)
      }
    }

    await asked
    const { remoteOnline, peerEnvs, peerMessagesList } = collectRemoteBots({ quick: !!want,
      remoteSpecs,
      nextOrcaBotIds, nextBotIds, nextOrcaNames, panes, chatOwners, nextTargets, home, chatList, tokens
    })

    // Classify ALL bots (local + remote) into projects, groups, managers, display names, icons.
    const allBotEntries = [...localEntries, ...remoteSpecs]
    const metaObj = classifyBots(allBotEntries, layout)
    const allKeys = new Set(allBotEntries.map(e => e.id))
    const remoteKeys = new Set(remoteSpecs.map(s => s.id))
    const { namesMap, resolveBot } = buildBotLookup(metaObj)

    // Worktree activity for every worktree, a bot's home or not (0.10.2: a worker in a project repo
    // worktree has no t.bot and was left out, so it always looked quiet after 30 min). Each agent's own
    // time is kept by its Orca session id, so one quiet worker shows even when another agent in the same
    // worktree is busy. Panes stay bound to the local bots (matched by live name / alias -> botKey).
    const localPanes = []
    // 0.15.7: which bot a workspace is the home of, so a worker's chat there can be opened by that bot's name.
    const homeOfWorkspace = new Map()
    for (const t of trees.worktrees || []) {
      if (t.botHome === true && typeof t.worktreeId === 'string') { const k = resolveBot(t.bot); if (k && localKeySet.has(k)) homeOfWorkspace.set(t.worktreeId, k) }
      if (t.isArchived) continue
      const agents = Array.isArray(t.agents) ? t.agents : []
      activity.set(t.worktreeId, Math.max(t.lastActivityAt || 0, ...agents.map(a => a.updatedAt || 0)))
      for (const a of agents) {
        if (typeof a.orcaSessionId !== 'string' || !a.orcaSessionId) continue
        const at = Math.max(Number(a.updatedAt) || 0, Number(a.stateStartedAt) || 0, Number(a.activity?.sortAt) || 0)
        sessionActivity.set(a.orcaSessionId, Math.max(sessionActivity.get(a.orcaSessionId) || 0, at))
      }
      const k = resolveBot(t.bot)
      if (!k || !localKeySet.has(k)) continue
      for (const a of agents) if (typeof a.paneKey === 'string' && a.paneKey.length < 300)
        localPanes.push([k, a.paneKey, a.state === 'working', text(a.title || '').slice(0, 80), a.orcaSessionId])
    }

    const peerMessagesFlat = mergeMessages(...peerMessagesList)
    // Messages the live files brought: all of them for a quick read, which asks for none, else those that came during this read.
    const allMessages = mergeMessages([...mail.values()].filter(m => want || !mailHad.has(m.id)), inbox.messages, peerMessagesFlat)
    const duplicateChats = new Set()
    for (const {bot,ids} of byBot) for (const id of ids.keys()) {
      const key = 'orca_session_id:' + id
      if (chatOwners.has(key) && chatOwners.get(key) !== bot) duplicateChats.add(id)
      chatOwners.set(key, bot)
    }
    for (const [realId, k] of nextBotIds) chatOwners.set('bot:' + realId, k)
    for (const k of allKeys) {
      chatOwners.set('bot:' + k, k)
      for (const n of namesMap.get(k) || []) chatOwners.set('bot:' + n, k)
    }
    addRemoteOwners(chatOwners, allMessages, remoteKeys, resolveBot)

    // Requests and replies, for the waiting items' notes. Dispatch and run owners join below.
    const index0 = threads(allMessages, allKeys, chatOwners, resolveBot)
    const { starters, starterOf } = collectItemLinks({
      byBot, index0, chatOwners, nextBotIds, metaObj, now,
      nextChatBots, nextRoutes, nextChatInfo, nextTargets, home, chatList, tokens,
      nextItemStatus, nextItemLinks, nextItems, nextWaiting, cards, links, waiting, warnings, items
    })
    panes.push(...linkPanes(localPanes, nextRoutes))
    const { owners, statusOf, next, unlinked, nextWorkerTargets } = await collectWorkers({
      dispatches, links, chatOwners, starters, starterOf, allMessages, nextItemLinks,
      activity, sessionActivity, metaObj, now, read, signal, warnings, workers, nextDispatchInfo, homeOfWorkspace
    })
    // Count running chats and workers per agent provider for Usage's "Running now" column.
    const nextRunningAgents = {}, workerSessions = new Set()
    const bumpAgent = (raw, kind) => { const k = normalizeAgentKey(raw); if (!k) return; const e = nextRunningAgents[k] ||= { chats: 0, workers: 0 }; e[kind]++ }
    for (const w of dispatches) {
      if (statusOf(w) !== 'In progress') continue
      const sid = workerSession(w); if (sid) workerSessions.add(sid)
      bumpAgent(w.agent || w.agentType || '', 'workers')
    }
    for (const t of trees.worktrees || []) {
      if (t.isArchived) continue
      const k = resolveBot(t.bot)
      if (!k || !localKeySet.has(k)) continue
      for (const a of Array.isArray(t.agents) ? t.agents : []) {
        if (a?.state !== 'working') continue
        if (a.orcaSessionId && workerSessions.has(a.orcaSessionId)) continue
        bumpAgent(a.agentType || metaObj[k]?.agent || '', 'chats')
      }
    }

    const ids = [...allKeys]
    addRemoteOwners(owners, allMessages, remoteKeys, resolveBot)
    const index = threads(allMessages, allKeys, owners, resolveBot)
    const ownerChats = new Map()
    for (const {bot,ids:chatMap} of byBot) for (const [cid,c] of chatMap) ownerChats.set(cid, { ...c, bot, botId: bot })
    const botOfHomeFn = slug => {
      if (!slug) return null
      const low = String(slug).toLowerCase()
      return nextHomeBySlug.get(low) || resolveBot(slug) || null
    }
    const pr = readPrompts(ownerChats, allKeys, botOfHomeFn, now)
    promptSig = pr.flows.map(p => p.id).join()
    const flowsOut = [...conversations(allMessages, allKeys, owners, waiting, now, { resolveBot, botNamesMap: namesMap, remoteKeys }), ...pr.flows].sort((a, b) => b.time - a.time)
    const remoteBots = buildOfflineRemoteBots({ remoteSpecs, remoteOnline, allMessages, owners, flowsOut, resolveBot })

    // A full read must not erase the live session identities when busy did
    // not change. A newly listed chat might now have its first open token.
    const busyChats = busy && last?.busyChats ? Object.fromEntries(busy.filter(b => ids.includes(b)).map(b =>
      [b, [...new Set((last.busyChats[b] || []).map(k => nextChatBots.get(k) === b ? nextRoutes.get(k) || k : k))]])) : null
    const iconsOut = Object.fromEntries(ids.map(id => [id, metaObj[id]?.icon || 'bot']))
    const output = {
      schema: globalThis.BotState.SCHEMA,
      at: clock(),
      bots: ids,
      meta: metaObj,
      layout: layoutView,
      icons: iconsOut,
      ...(remoteBots ? { remoteBots } : {}),
      ...(Object.keys(unread).length ? { unread } : {}),
      promptsAvailable: pr.available,
      items: withRequests(items, index, allMessages, owners),
      workers,
      unlinked,
      home,
      ...chatRows(chatList, panes, items, busyChats),
      warnings,
      panes,
      flows: flowsOut,
      asks: openAsks(allMessages, allKeys, owners, cards, now, resolveBot),
      answer: 'send',
      inbox: { rows: inbox.messages.length, limit: inbox.limit, reads: inbox.reads, ms: inbox.ms, oldest: inbox.oldest, from: inbox.from, cut: inbox.cut }
    }
    if (busy) output.busy = busy
    if (busyChats) output.busyChats = busyChats

    context = { entries: allBotEntries, keys: allKeys, meta: metaObj, namesMap, resolveBot, owners, waiting, cards, remoteSpecs, remoteKeys, remoteOnline, peerEnvs, ownerChats, botOfHomeFn, promptsAvailable: pr.available }
    botIds = nextBotIds; orcaBotIds = nextOrcaBotIds; orcaNames = nextOrcaNames
    botMeta = new Map(Object.entries(metaObj))
    homeBySlug = nextHomeBySlug; homeById = nextHomeById
    chatBots = nextChatBots; routesByChat = nextRoutes; chatInfo = nextChatInfo; waitingByUid = nextWaiting
    itemsByUid = new Map([...nextItems].map(([uid, n]) => [uid, output.items[n]]))
    dispatchLinks = links
    disputedChats = duplicateChats
    uncertainActivity = new Set(starters?.conflicts)
    const unreadChats = Object.values(unread).some(parts => parts.includes('chats'))
    // A missing starter read also matters when the item supplies a fallback
    // owner. The creator lookup is unnecessary for an explicit dispatch owner.
    const checkStarter = (id, bot) => {
      if (starters?.workFailed || (dispatchStarters && !starters)) uncertainActivity.add(id)
      else if (!starters?.byBotId?.has(id)) {
        const creator = starters?.byCreator?.get(id)
        if (starters?.creatorFailed || disputedChats.has(creator) || (!bot && unreadChats && creator)) uncertainActivity.add(id)
      }
    }
    for (const [id, bot] of unlinked) checkStarter(id, bot)
    for (const row of workers) if (row[3] === 'In progress') checkStarter(row[8], row[0])
    chainNext = next; knownStatus = new Map(dispatches.map(w => [w.dispatchId, statusOf(w)]))
    itemStatusByKey = nextItemStatus; itemLinksByKey = nextItemLinks; dispatchInfoMap = nextDispatchInfo
    runningAgents = nextRunningAgents
    mailKeep = Math.max(mailKeep, allMessages.length + 200)
    keepMail(allMessages)
    recent = inbox.messages.slice(0, 50).map(m => m.id).join()
    peerRecent = peerMessagesFlat.slice(0, 50).map(m => m.id).join()
    tokens.done()
    targets.clear()
    for (const [token, target] of nextTargets) targets.set(token, target)
    workerTargets.clear()
    for (const [id, target] of nextWorkerTargets) workerTargets.set(id, target)
    homeWorkspaces = homeOfWorkspace
    last = output; noted = said; renote() // what changed while this was read
    if (layoutFile.read().view.rev !== layoutView.rev) relayout()
    const checked = want && reads.asked()
    if (checked) for (const [place, bot] of homeOfWorkspace) if (checked.chats.has(bot)) checked.chats.add(place)
    marks.done(taken, checked); if (!want) { waitFull = false; lastOthers = mayAsk }
    if (cache && cacheChanged) { cacheChanged = false; dispatchSaver.offer(keptDispatches) }
    // What the live files said while this was read, of bots whose list was asked for before.
    const late = reads.toldSince(toldBefore)
    if (late.length) self.apply({ items: late }, true)
    return last // not output: renote() may have changed its lines
  }
  // The bots of the last read with the layout file as it is now: after a change in the settings, without asking Orca anything.
  function relayout() {
    if (!last || !context) return null
    const { layout, view } = layoutFile.read(), meta = classifyBots(context.entries, layout)
    context = { ...context, meta, ...buildBotLookup(meta) }; botMeta = new Map(Object.entries(meta))
    return last = { ...last, layout: view, meta, icons: Object.fromEntries(last.bots.map(id => [id, meta[id]?.icon || 'bot'])) }
  }
  const recompute=now=>{
    const list=[...mail.values()].sort((a,b)=>(timestamp(b.created_at)-timestamp(a.created_at))||((b.sequence||0)-(a.sequence||0))).slice(0,mailKeep)
    keepMail(list)
    addRemoteOwners(context.owners,list,context.remoteKeys,context.resolveBot)
    const index=threads(list,context.keys,context.owners,context.resolveBot)
    const before=JSON.stringify(last.items)
    const items=withRequests(last.items,index,list,context.owners)
    for(const [uid,row] of itemsByUid){const n=last.items.indexOf(row);if(n>=0)itemsByUid.set(uid,items[n])}
    const pr=readPrompts(context.ownerChats,context.keys,context.botOfHomeFn,now)
    promptSig=pr.flows.map(p=>p.id).join()
    context.promptsAvailable=pr.available
    const flowsOut=[...conversations(list,context.keys,context.owners,context.waiting,now,{resolveBot:context.resolveBot,botNamesMap:context.namesMap,remoteKeys:context.remoteKeys}),...pr.flows].sort((a,b)=>b.time-a.time)
    if (last.remoteBots) {
      let updatedRb = null
      for (const [rk, rb] of Object.entries(last.remoteBots)) {
        let best = rb?.lastSeen || 0
        for (const f of flowsOut) if ((f.a === rk || f.b === rk) && f.time > best) best = f.time
        if (best !== (rb?.lastSeen || 0)) {
          updatedRb = updatedRb || { ...last.remoteBots }
          updatedRb[rk] = { ...rb, lastSeen: best || null }
        }
      }
      if (updatedRb) last = { ...last, remoteBots: updatedRb }
    }
    return {flows:flowsOut,asks:openAsks(list,context.keys,context.owners,context.cards||[],now,context.resolveBot),
      items,itemsChanged:JSON.stringify(items)!==before}
  }
  // 0.9.9: re-resolve every worker row through the ONE resolveWorker (chain + same-item siblings +
  // live item status), so closing an item or settling a sibling updates ✕ immediately without reload.
  function reResolveWorkers(rows){
    let changed=false
    const rawOf=r=>(r[8]&&knownStatus.get(r[8]))||(r[9]&&r[9].raw)||r[3], keyOf=r=>(r[8]&&dispatchLinks.get(r[8])?.itemKey)||(r[0]+'#'+r[1])
    const sibs=siblingsOf(itemLinksByKey,rows.map(r=>[keyOf(r),{id:r[8]||null,status:rawOf(r),start:r[4]||0,end:r[6]||0}]))
    for(let n=0;n<rows.length;n++){
      const r=rows[n], id=r[8], meta=id?dispatchLinks.get(id):null
      const raw=rawOf(r)
      if(!raw||!CHECK.has(raw))continue
      const ik=keyOf(r)
      const itemStatus=itemStatusByKey.get(ik)||meta?.itemStatus||(r[9]&&r[9].itemStatus)||''
      const dinfo=id?dispatchInfoMap.get(id):null
      const st=resolveWorker(id||'',raw,{next:chainNext,statusOf:x=>knownStatus.get(x)||'',link:meta?.link||null,ownAt:dinfo?.ownAt||0,start:r[4]||0,end:r[6]||0,siblings:sibs.get(ik)||[],itemStatus}).status
      const report=dinfo?.report||(r[9]&&r[9].report)||''
      const nextMeta=(st==='Resolved'||st==='Handed on')?{raw,itemStatus,...(report?{report}:{})}:null
      const prevMeta=r[9]||null
      if(st!==r[3]||JSON.stringify(nextMeta)!==JSON.stringify(prevMeta)){
        const base=[r[0],r[1],r[2],st,r[4],r[5],r[6],r[7],r[8]]
        rows[n]=nextMeta?[...base,nextMeta]:base
        changed=true
      }
    }
    return changed
  }
  function applyWorkers(changes){
    let changed=false
    const rows=last.workers.slice()
    for(const c of changes){
      if(!c||typeof c.dispatchId!=='string')continue
      const link=dispatchLinks.get(c.dispatchId)
      if(!DB_STATE[c.state]||!link)continue
      const raw=DB_STATE[c.state]
      knownStatus.set(c.dispatchId,raw)
      const itemStatus=itemStatusByKey.get(link.itemKey)||link.itemStatus||''
      const startGuess=rows.find(r=>r[8]===c.dispatchId)?.[4]||timestamp(link.link.startedAt)||Number(c.at)||clock()
      const status=resolveWorker(c.dispatchId,raw,{next:chainNext,statusOf:id=>knownStatus.get(id)||'',start:startGuess,itemStatus}).status
      const at=Number(c.at)||clock()
      const n=rows.findIndex(r=>r[8]===c.dispatchId)
      const ended=TERMINAL.has(status)?at:null
      if(n>=0){
        const r=rows[n]
        if(r[3]===status&&(r[6]||null)===(ended??r[6]??null))continue
        rows[n]=[r[0],r[1],r[2],status,r[4],r[5],ended?(r[3]===status&&r[6]?r[6]:ended):null,ended?(r[3]===status&&r[6]?r[7]:'changed'):'',r[8]]
      }else{
        const named=workerTitle(link.title,link.link.latest&&link.link.latest!==c.dispatchId?'':link.link.title)
        const reportSubject=text(link.link.report?.subject).slice(0,SHORT)
        rows.unshift([link.bot,link.number,named.title,status,timestamp(link.link.startedAt)||at,reportSubject||named.subject,ended,ended?'changed':'',c.dispatchId])
      }
      changed=true
    }
    if(reResolveWorkers(rows))changed=true
    if(changed)last={...last,workers:rows.sort((a,b)=>(b[6]||b[4])-(a[6]||a[4]))}
    return changed
  }
  // 0.15.4: the Orca ids of the bots, for the web view's links to a Home chat (web.mjs: Macs only).
  const chatIds=()=>Object.fromEntries([...orcaBotIds].filter(([,id])=>validBotId(id)))
  // Usage attribution context: maps chats, bot IDs, and home folders (~/.orca/bots/<slug>) to
  // canonical bot keys (bot.id UUIDs). Uses ~/.orca/bots/*/bot.json immediately at startup so
  // a renamed bot's folder counts for it too, and two bots with alike folders do not collide.
  function usageContext(){
    const owners = context?.owners || new Map()
    const knownKeys = new Set(last?.bots || [])
    const earlyHomes = (!homeBySlug.size && botHomes) ? loadHomes() : null
    const slugMap = homeBySlug.size ? homeBySlug : (earlyHomes ? new Map([...earlyHomes.bySlug].map(([s, r]) => [s, r.id])) : new Map())
    const idMap = botIds.size ? botIds : (earlyHomes ? new Map([...earlyHomes.byId.keys()].map(id => [id, id])) : new Map())
    const lookup = context?.resolveBot || null
    return {
      ready: botIds.size > 0 && (owners.size > 0 || knownKeys.size > 0),
      chatBot: s => owners.get('orca_session_id:' + s) || null,
      botOfId: b => idMap.get(b) || (knownKeys.has(b) ? b : null),
      hasBot: b => knownKeys.has(b) || idMap.has(b) || botMeta.has(b) || !!(lookup && lookup(b)),
      resolveBot: lookup,
      runningByAgent: () => runningAgents,
      chatMeta: id => {
        const c = chatInfo.get(id)
        if (!c) return null
        return { home: !!c.home, closed: !!c.closed, title: c.title || '', token: routesByChat.get(id) || null, lastActivityAt: Number(c.lastActivityAt) || 0 }
      },
      workerMeta: did => {
        const row = last?.workers?.find(r => r[8] === did)
        const dl = dispatchLinks.get(did)
        if (!row && !dl) return null
        const title = row?.[2] || (dl ? workerTitle(dl.title, dl.link?.latest && dl.link.latest !== did ? '' : dl.link?.title).title : '')
        return { title, status: row?.[3] || knownStatus.get(did) || '', bot: row?.[0] || dl?.bot || null, number: row?.[1] || dl?.number || 0 }
      },
      botOfHome: slug => {
        if (typeof slug !== 'string' || !slug) return null
        const low = slug.toLowerCase()
        if (slugMap.has(low)) return slugMap.get(low)
        if (lookup) {
          const resolved = lookup(slug)
          if (resolved) return resolved
        }
        return null
      }
    }
  }
  const self = {
    // Everything once more, whatever is kept.
    renew: () => read(undefined, true),
    chatIds, usageContext, quick, moved, owed: marks.owed,
    flush: () => dispatchSaver.flush(),
    close: () => peers?.close(),
    // Bot ids and chat sessions in a file read, as canonical bot keys.
    resolve(raw){
      const out={}
      if(raw?.messages?.length)out.messages=raw.messages
      if (raw?.chats) {
        workChats.clear()
        for (const [chat,id] of raw.chats) if (botIds.has(id)) {
          const bot = botIds.get(id)
          workChats.set(chat, workChats.has(chat) && workChats.get(chat) !== bot ? null : bot)
        }
      }
      if(raw?.items?.length)out.items=raw.items.map(({botId,...i})=>({...i,bot:botIds.get(botId)||null})).filter(i=>i.bot)
      if(raw?.workers?.length)out.workers=raw.workers
      if(raw?.busy){
        const set=new Set(), byBot=new Map()
        let conflict = !!raw.busy.conflict
        for(const id of raw.busy.botIds||[])if(botIds.has(id))set.add(botIds.get(id))
        for(const s of raw.busy.sessions||[]){
          const b=disputedChats.has(s) ? null : chatBots.get(s)||workChats.get(s)
          if (b === null) conflict = true
          if(b){
            set.add(b)
            const tok=routesByChat.get(s)||s
            if(!byBot.has(b))byBot.set(b,new Set())
            byBot.get(b).add(tok)
          }
        }
        if (conflict !== busyConflict) out.busyConflict = conflict
        out.busy=[...set].sort()
        out.busyChats=Object.fromEntries([...byBot].map(([k,v])=>[k,[...v]]))
      }
      return out
    },
    // Applies a resolved change to the last full read; returns what the panel must redraw, or null. again: a read that ended puts back what
    // was applied while it ran.
    apply(change,again=false){
      if(!last||!context||!change)return null
      const out={}
      let flows=false
      if(Array.isArray(change.messages)&&change.messages.length){
        for(const m of change.messages)if(m&&typeof m.id==='string')mail.set(m.id,mergeMessage(mail.get(m.id),m))
        recent='';flows=true
      }
      let itemsUpdated=false
      if(Array.isArray(change.items)&&change.items.length){
        const index=threads([...mail.values()],context.keys,context.owners,context.resolveBot)
        for(const raw of change.items){
          const resolvedBot = raw && typeof raw === 'object' ? (context.keys.has(raw.bot) ? raw.bot : context.resolveBot(raw.bot)) : null
          const i = raw && typeof raw === 'object' ? { ...raw, bot: resolvedBot } : raw
          if(!i||!i.bot||!context.keys.has(i.bot)||typeof i.uid!=='string')continue
          if(again&&timestamp(i.updatedAt)<(itemsByUid.get(i.uid)?.[6]?.updatedAt||0))continue
          const status=knownStatusName(i.status)
          itemStatusByKey.set(i.bot+'#'+Number(i.number),status)
          itemsUpdated=true
          const said=fromFile(i)
          if(!again)reads.tell(i.bot,said,i)
          if(context.cards){const c=itemCard(i.bot,said),n=context.cards.findIndex(x=>x.bot===c.bot&&x.number===c.number)
            if(n>=0)context.cards[n]={...context.cards[n],...c,all:context.cards[n].all.length>c.all.length?context.cards[n].all:c.all};else context.cards.push(c)}
          if(shown(status,Number(i.closedAt)||0,clock()))
            itemsByUid.set(i.uid,itemRow(i.bot,said,status,routesByChat.get(i.chatId),itemExtra(said,status,chatInfo.get(i.chatId),index,i.bot,previousItem(i.uid,i.bot,i.number)?.[6]||null)))
          else itemsByUid.delete(i.uid)
          const before=JSON.stringify(waitingByUid.get(i.uid)||null)
          if(status==='waiting')waitingByUid.set(i.uid,{bot:i.bot,note:text(i.wait)})
          else waitingByUid.delete(i.uid)
          if(before!==JSON.stringify(waitingByUid.get(i.uid)||null))flows=true
        }
        context={...context,waiting:[...waitingByUid.values()]}
        last={...last,items:[...itemsByUid.values()]}
        out.items=last.items
        flows=true
      }
      if(Array.isArray(change.workers)&&change.workers.length&&applyWorkers(change.workers))out.workers=last.workers
      // One that no item links shows only while it runs.
      if(Array.isArray(change.workers)&&last.unlinked?.length){
        const over=new Set(change.workers.filter(c=>DB_STATE[c?.state]&&DB_STATE[c.state]!=='In progress').map(c=>c.dispatchId))
        const left=last.unlinked.filter(u=>!over.has(u[0]))
        if(left.length<last.unlinked.length){last={...last,unlinked:left};out.unlinked=left}
      }
      if(itemsUpdated){
        const rows=last.workers.slice()
        if(reResolveWorkers(rows)){last={...last,workers:rows.sort((a,b)=>(b[6]||b[4])-(a[6]||a[4]))};out.workers=last.workers}
      }
      if(Array.isArray(change.busy)){
        const next=[...new Set(change.busy.map(b=>context.keys.has(b)?b:context.resolveBot(b)).filter(b=>b&&context.keys.has(b)))].sort()
        if ('busyConflict' in change) busyConflict = change.busyConflict
        if('busyConflict' in change||JSON.stringify(next)!==JSON.stringify(busy)){busy=next;last={...last,busy};out.busy=busy}
      }
      if(change.busyChats&&typeof change.busyChats==='object'){
        if(JSON.stringify(change.busyChats)!==JSON.stringify(last.busyChats||null)){last={...last,busyChats:change.busyChats};out.busyChats=change.busyChats}
      }
      if(change.checkPrompts&&prompts&&context.ownerChats){
        const pr=readPrompts(context.ownerChats,context.keys,context.botOfHomeFn,clock())
        const sig=pr.flows.map(p=>p.id).join()
        if(sig!==promptSig||pr.available!==context.promptsAvailable)flows=true
      }
      if(flows){
        const r=recompute(clock())
        last={...last,flows:r.flows,asks:r.asks,items:r.items,promptsAvailable:!!context.promptsAvailable};out.flows=last.flows;out.asks=last.asks
        if(r.itemsChanged||out.items)out.items=last.items
      }
      return Object.keys(out).length?out:null
    },
    clearBusy(){busyConflict=false;busy=null;if(last){const {busy:_,busyChats:__,...rest}=last;last=rest}},
    get busy(){return busy},
    hasUnknownThread(list){
      if(!context?.remoteKeys?.size)return false
      for(const m of Array.isArray(list)?list:[]){
        if(!m||typeof m!=='object')continue
        const p=payload(m), re=p.requestId||m.thread_id
        if(re&&!mail.has(re))return true
      }
      return false
    },
    async syncPeerMessages(signal){
      if(!last||!context?.peerEnvs?.size||!runInEnv||!others())return null
      if(peerSyncInFlight)return peerSyncInFlight
      // 0.16.0: Orca's file changes with every worker's sign of life. The other Orca is asked only when a message moved, and for
      // a while after, because its own row can come later.
      const mark=changes()?.peer()??null
      if(mark!==null&&mark===peerMark&&clock()-peerMarkAt>PEER_LATER_MS)return null
      if(mark!==peerMark){peerMark=mark;peerMarkAt=clock()}
      peerSyncInFlight=(async()=>{
        try{
          const uniqueEnvs=[...new Set(context.peerEnvs.values())]
          const allRows=[]
          for(const env of uniqueEnvs){
            try{
              const page=await runInEnv(['orchestration','inbox','--full','--limit','50'],signal,env)
              if(Array.isArray(page?.messages)){allRows.push(...page.messages);peers.learn(env,page.messages)}
            }catch{}
          }
          const rows=mergeMessages(allRows)
          const ids=rows.map(m=>m?.id).filter(Boolean).join()
          let added=false
          for(const m of rows){
            if(!m||typeof m.id!=='string'||!m.id)continue
            const prev=mail.get(m.id)
            if(!prev||(!prev.body&&m.body)||(!prev.payload&&m.payload)){
              mail.set(m.id,mergeMessage(prev,m))
              added=true
            }
          }
          if(!added&&ids===peerRecent)return null
          peerRecent=ids
          const r=recompute(clock())
          last={...last,flows:r.flows,asks:r.asks,items:r.items,promptsAvailable:!!context.promptsAvailable}
          return r.itemsChanged?{flows:last.flows,asks:last.asks,items:last.items}:{flows:last.flows,asks:last.asks}
        }catch{return null}
      })().finally(()=>{peerSyncInFlight=null})
      return peerSyncInFlight
    },
    async messages(signal){
      if(!last||!context)return {changed:false}
      const page=await run(['orchestration','inbox','--full','--limit','50'],signal)
      const ids=page.messages.map(m=>m.id).join()
      const mailChanged=ids!==recent
      let peerRows=[], peerChanged=false
      if(context.peerEnvs?.size&&runInEnv&&others()){
        try{
          const gathered=[]
          for(const env of new Set(context.peerEnvs.values())){
            try{
              const pPage=await runInEnv(['orchestration','inbox','--full','--limit','50'],signal,env)
              if(Array.isArray(pPage?.messages)){gathered.push(...pPage.messages);peers.learn(env,pPage.messages)}
            }catch{}
          }
          peerRows=mergeMessages(gathered)
          const pIds=peerRows.map(m=>m?.id).filter(Boolean).join()
          if(pIds!==peerRecent){peerRecent=pIds;peerChanged=true}
        }catch{}
      }
      let promptsChanged=false
      if(!mailChanged&&!peerChanged&&prompts&&context.ownerChats){
        const pr=readPrompts(context.ownerChats,context.keys,context.botOfHomeFn,clock())
        promptsChanged=pr.flows.map(p=>p.id).join()!==promptSig
      }
      if(!mailChanged&&!peerChanged&&!promptsChanged)return {changed:false}
      recent=ids
      for(const m of page.messages)if(m&&typeof m.id==='string')mail.set(m.id,mergeMessage(mail.get(m.id),m))
      for(const m of peerRows)if(m&&typeof m.id==='string')mail.set(m.id,mergeMessage(mail.get(m.id),m))
      const r=recompute(clock())
      last={...last,flows:r.flows,asks:r.asks,items:r.items,promptsAvailable:!!context.promptsAvailable}
      return r.itemsChanged?{changed:true,flows:last.flows,asks:last.asks,items:last.items}:{changed:true,flows:last.flows,asks:last.asks}
    },
    renote, relayout,
    entries: () => context?.entries || null,
    // Read-only hints from the latest local panel read. These never start a read.
    activitySnapshot: () => last,
    activityOwners: {
      complete: () => !!last && !Object.keys(last.unread || {}).length,
      uncertain: id => uncertainActivity.has(id),
      busyConflict: () => busyConflict,
      chat: id => disputedChats.has(id) ? null : chatBots.get(id),
      worker: id => dispatchLinks.get(id)?.bot || last?.unlinked?.find(row=>row[0]===id)?.[1]
    },
    async snapshot(signal,force=false){
      if(!force && last && lastOthers===others() && !(inFlight && !waiting.n) && (lately(clock(),last.at,9000) || lately(clock(),startedAt,READ_GAP_MS)))return last
      return start(signal,force)
    },
    lastSaid(chats){
      const lines=[]
      for(const [bot,rows] of Object.entries(chats||{})){
        const latest=rows.reduce((a,c)=>!a||c[3]>a[3]?c:a,null)
        const target=targets.get(latest?.[0])
        if(target?.bot===bot&&target.preview)lines.push([bot,target.preview])
      }
      return Object.fromEntries(lines)
    },
    async open(token,signal){
      const target=targets.get(token)
      if(!target)return {ok:false}
      const {bot,id,env}=target
      const cliBot=cliBotOf(bot)
      if(!cliBot)return {ok:false}
      if (env && runInEnv) {
        const current = await runInEnv(['bot', 'chats', '--bot', cliBot, '--all'], signal, env)
        const chat = (current?.chats || []).find(c => c.id === id && !c.closed)
        if (!chat) return { ok: false }
        await runInEnv(['bot', 'chats', 'open', id, '--bot', cliBot, '--focus'], signal, env)
        return { ok: true, where: 'remote', name: env }
      }
      const current=await chats(bot,signal)
      const chat=current.chats.find(c=>c.id===id&&!c.closed)
      if(!chat)return {ok:false}
      await run(['bot','chats','open',id,'--bot',cliBot,'--focus'],signal)
      return {ok:true,where:'here'}
    },
    // Which way, and what is said afterwards: worker-open.mjs. A worker this read does not know has only its item.
    async openWorker(input, signal) {
      const id = typeof input?.id === 'string' ? input.id : '', until = showWorker.until()
      let t = id ? workerTargets.get(id) : null
      // Started since the last full read (the live files name no chat): ask for this one. Only an id the panel was given.
      if (id && !t?.session && !(t?.terminal && t.terminalActive && !/^structworker_/.test(t.terminal)) && ((last?.workers || []).some(w => w[8] === id) || (last?.unlinked || []).some(u => u[0] === id))) {
        try {
          const s = await showWorker.within(run(['orchestration', 'worker-show', '--dispatch', id, '--full'], signal), until)
          const session = chatSession({ resource: s?.terminalResource }), workspace = s?.projection?.workspace?.id || s?.terminalResource?.worktreeId
          if (session && typeof workspace === 'string') workerTargets.set(id, t = { terminal: null, terminalActive: false, bot: null, number: null, ...t, session, worktreeId: workspace, home: homeWorkspaces.get(workspace) || null })
        } catch (err) { openLog('worker-show ' + (err?.detail?.code || 'error')) }
      }
      const bot = t?.bot || (typeof input?.bot === 'string' ? input.bot : '')
      const number = Number.isInteger(t?.number) ? t.number : Number(input?.number)
      const r = await showWorker(t ? { id, session: t.session, workspace: t.worktreeId, home: t.home ? cliBotOf(t.home) : '', terminal: t.terminal, live: t.terminalActive } : null,
        async () => bot && number > 0 ? this.openItem({ bot, number }) : { ok: false }, signal, until)
      // The item it opened may be of another number than the row's: the panel names the one that opened.
      return r.ok ? { ...r, where: 'here', name: '', ...(r.kind === 'item' ? { bot, number } : {}) } : r
    },
    async openItem(input){
      const bot = typeof input?.bot === 'string' ? input.bot : '', number = Number(input?.number)
      const copy = typeof input?.copy === 'string' ? input.copy.trim().slice(0, 8000) : ''
      const strict = copy !== '' || input?.task !== undefined || input?.q !== undefined || input?.eventId !== undefined
      const matchesRow = r => {
        if (!r || r[6]?.unsure) return false
        if (input.task !== undefined && (input.task !== taskKey(r) || r[2] !== 'needs_you')) return false
        if (typeof input.q === 'string' && questionSig(r) !== input.q) return false
        const curEv = questionEventId(r)
        if (input.eventId !== undefined) {
          if (normEventId(input.eventId) !== curEv) return false
        } else if (curEv !== '' && (input.task !== undefined || copy !== '')) {
          return false
        }
        return true
      }
      const row = currentItem(bot, number)
      if (!bot || !Number.isInteger(number) || !matchesRow(row)) return strict ? { ok: false, reason: 'not_open', copied: false } : { ok: false }
      const id = orcaBotIds.get(bot) || (validBotId(bot) && botIds.has(bot) ? bot : null)
      if (!id) return { ok: false }
      let copied = false
      if (copy && opener.copy) { try { copied = !!(await opener.copy(copy)) } catch {} }
      if (copy) {
        const current = currentItem(bot, number)
        if (!matchesRow(current) || taskKey(current) !== taskKey(row) || current[2] !== row[2]) return { ok: false, reason: 'not_open', copied }
      }
      const url = opener.platform === 'darwin' ? botLink(id, number) : null
      if (!url) return { ok: false, copied, reason: 'unsupported' }
      await opener.openUrl(url)
      return { ok: true, where: 'here', copied }
    },
    async copyAnswer(input){
      const value = typeof input?.text === 'string' ? input.text.trim().slice(0, 8000) : ''
      if (!value) return { ok: false, reason: 'empty', copied: false }
      if (!input?.stale) {
        const bot = typeof input?.bot === 'string' ? input.bot : '', number = Number(input?.number)
        if (!bot || !Number.isInteger(number) || typeof input?.task !== 'string' || !input.task || typeof input?.q !== 'string' || !input.q) return { ok: false, reason: 'not_open', copied: false }
        const row = currentItem(bot, number)
        if (!row || row[6]?.unsure || row[2] !== 'needs_you' || taskKey(row) !== input.task || questionSig(row) !== input.q) return { ok: false, reason: 'not_open', copied: false }
        const curEv = questionEventId(row)
        if (input.eventId !== undefined ? normEventId(input.eventId) !== curEv : curEv !== '') return { ok: false, reason: 'not_open', copied: false }
      }
      if (!opener.copy) return { ok: false, reason: 'unsupported', copied: false }
      try {
        const copied = !!(await opener.copy(value))
        return { ok: copied, copied }
      } catch {
        return { ok: false, reason: 'copy_failed', copied: false }
      }
    },
    // A board row as the answer book reads it: whether it waits for the owner, whether that is only what the saved map says, and its question's words.
    askRow(bot,number){
      const row = currentItem(bot, number)
      if (!row || !inlineDecision(row)) return null
      const choice = globalThis.BotState.ask({ question: row[4], options: row[6]?.options, context: row[6]?.context })
      return { task: taskKey(row), prompt: choice.text,
        open: row[2] === 'needs_you', unsure: !!row[6]?.unsure, q: questionSig(row), eventId: questionEventId(row),
        multi: !!choice.multi, bundle: !!choice.bundle, labels: choice.options.map(o => o.label) }
    },
    // Sends one answer now. The panel's answers come through createAnswerBook, which sends each question's once.
    // Only single-question single-select predefined options may use the handoff message path; multi-select and
    // multi-question bundles have no official plugin direct-answer API and must be completed in the original item.
    async answer(input,signal){
      const bot = typeof input?.bot === 'string' ? input.bot : '', number = Number(input?.number), label = typeof input?.label === 'string' ? input.label : ''
      const row = currentItem(bot, number)
      if (!bot || !row || row[2] !== 'needs_you' || !label || !inlineDecision(row)) return { ok: false, reason: 'not_open' }
      if (row[6]?.unsure) return { ok: false, reason: 'unread' }
      const curEv = questionEventId(row)
      if (input.eventId !== undefined ? normEventId(input.eventId) !== curEv : curEv !== '') return { ok: false, reason: 'not_open' }
      const choice = globalThis.BotState.ask({ question: row[4], options: row[6]?.options, context: row[6]?.context })
      if (choice.bundle || choice.multi) return { ok: false, reason: 'unsupported' }
      const asks = (row[6]?.options || []).filter(q => Array.isArray(q?.options))
      if (asks.length !== 1 || asks[0]?.multi === true) return { ok: false, reason: 'unsupported' }
      const q = asks[0]
      if (!q.options.includes(label)) return { ok: false, reason: 'no_option' }
      const option = q.options[q.options.indexOf(label)], question = text(q.prompt || row[4] || row[3]).replace(/\s+/g, ' ').trim().slice(0, 600)
      const cliBot = cliBotOf(bot)
      if (!cliBot) return { ok: false, reason: 'not_open' }
      const who = typeof ownerName === 'function' ? ownerName() : ownerName
      const send = ['orchestration', 'send', '--from', ANSWER_FROM, '--to', 'bot:' + cliBot, '--type', 'handoff', '--item', String(number),
        '--subject', answerSubject(option, number, who), '--body', answerBody(question, option, number, who)]
      const r = await run(send, signal)
      return { ok: true, messageId: typeof r?.messageId === 'string' ? r.messageId : null, to: bot, at: clock() }
    }
  }
  function previousItem(uid, bot, number) {
    const row = itemsByUid.get(uid)
    return row?.[0] === bot && row[1] === number ? row : null
  }
  function currentItem(bot, number) {
    const matches = last?.items?.filter(i => i[0] === bot && i[1] === number)
    return matches?.length === 1 ? matches[0] : null
  }
  return self
}
const taskKey = row => 't:' + (row[6]?.uid || row[0] + '#' + row[1])
function inlineDecision(row) {
  const x = row[6]
  return !x?.outside && !globalThis.BotState.unclearDecision(row[4], x?.options, x?.context)
}
// The question's own words and structure. For single non-multi questions with text, matches normalized row[4]
// for backward compatibility; for bundles or multi-select questions, encodes every prompt, option and multi flag.
const normEventId = v => globalThis.BotState.normalizeEventId(v)
export const questionEventId = row => normEventId(row?.[6]?.eventId)
export const questionSig = row => {
  const opts = Array.isArray(row?.[6]?.options) ? row[6].options.filter(q => q && Array.isArray(q.options)) : []
  const base = text(row?.[4] || opts[0]?.prompt || '').replace(/\s+/g, ' ').trim()
  if (opts.length > 1 || opts.some(q => q.multi === true)) {
    return base + '||' + JSON.stringify(opts.map(q => [text(q.prompt || '').replace(/\s+/g, ' ').trim(), !!q.multi, q.options.map(o => String(o))]))
  }
  return base
}

// 0.10.4: the one place that decides about answers pressed in the panel, for every window of this Orca. One item
// has at most one answer: {id, bot, number, q, eventId, label, phase, at, reason, detail, messageId}. Phases: undo (the
// worker waits undoMs, Undo really stops it) -> sending -> sent, failed, or opened (copied & opened in Orca). A second
// press for the same question gets the first answer back, whatever window it came from. It may be answered again when
// the question changed (including a new question eventId on the same item), after a failure, or when lateMs passed with
// nothing done and the press names that late answer (again). Nothing is ever sent again by itself. The book is kept in
// storage: after a worker restart an answer still in its undo time counts as not sent, one that was going out as unknown.
export const ANSWER_UNDO = 5000, ANSWER_LATE = 180000, ANSWER_TTL = 7 * 86400000
export function createAnswerBook({ service, load = async () => null, save = async () => {}, post = () => {}, clock = Date.now, later = (f, ms) => setTimeout(f, ms), drop = t => clearTimeout(t) } = {}) {
  const book = new Map(), undone = new Set(), timers = new Map(), keyOf = (bot, number) => bot + '#' + number
  let rev = 0
  const view = () => ({ rev, list: [...book.values()] })
  const touch = () => { rev = Math.max(clock(), rev + 1); post(view()) }
  let saving = Promise.resolve()
  const keep = () => { const v = { v: 2, list: [...book.values()].slice(-50).map(e => ({ ...e })) }; saving = saving.then(() => save(v)).catch(err => console.warn('Answers not stored:', text(err?.message || err).slice(0, 200))); return saving }
  const changed = () => { touch(); return keep() }
  const stopTimer = k => { drop(timers.get(k)); timers.delete(k) }
  const sameEvent = (a, b) => normEventId(a) === normEventId(b)
  const ready = (async () => {
    let v = null
    try { v = await load() } catch {}
    for (const e of v?.v === 2 && Array.isArray(v.list) ? v.list : []) {
      if (!e || typeof e.id !== 'string' || typeof e.bot !== 'string' || !Number.isInteger(e.number) || typeof e.label !== 'string' || typeof e.q !== 'string' || !(clock() - e.at < ANSWER_TTL)) continue
      const ev = normEventId(e.eventId), normalized = ev ? { ...e, eventId: ev } : e
      const why = e.phase === 'undo' ? 'closed' : e.phase === 'sending' ? 'unknown' : null
      if (why || e.phase === 'sent' || e.phase === 'failed' || e.phase === 'opened') book.set(keyOf(e.bot, e.number), why ? { ...normalized, phase: 'failed', reason: why, at: clock() } : normalized)
    }
    rev = clock()
  })()
  // An answer is over when its item says so: it no longer waits for the owner, or asks something else (including a new eventId).
  // An item that is not in the list says nothing (a read may have missed it), nor does one only the saved map tells of.
  const over = e => { const r = service().askRow(e.bot, e.number); return !!r && !r.unsure && (!r.open || r.q !== e.q || !sameEvent(r.eventId, e.eventId)) }
  function settle() {
    let gone = false
    for (const [k, e] of [...book]) if (e.phase !== 'sending' && over(e)) { stopTimer(k); book.delete(k); gone = true }
    if (gone) changed()
  }
  async function go(k, e, original) {
    timers.delete(k)
    if (book.get(k) !== e || e.phase !== 'undo') return
    const fail = (reason, detail = '') => Object.assign(e, { phase: 'failed', at: clock(), reason, detail })
    const valid = () => {
      const r = service().askRow(e.bot, e.number)
      return r?.open && !r.unsure && !r.multi && !r.bundle && r.task === original.task && r.prompt === original.prompt &&
        r.q === e.q && sameEvent(r.eventId, e.eventId) && r.labels.includes(e.label)
    }
    if (!valid()) { fail('not_open'); await changed(); return }
    Object.assign(e, { phase: 'sending', at: clock() })
    // On disk before it goes, so a restart in between never reads as "not sent".
    await Promise.race([changed(), new Promise(res => setTimeout(res, 1000).unref?.())])
    try {
      if (!valid()) { fail('not_open'); await changed(); return }
      const s = await service().answer({ bot: e.bot, number: e.number, label: e.label, ...(e.eventId ? { eventId: e.eventId } : {}) })
      if (s?.ok) Object.assign(e, { phase: 'sent', at: clock(), messageId: s.messageId || null })
      else fail(s?.reason || 'send_failed')
    } catch (err) {
      const why = describe(err)
      console.warn(`Answer failed: ${why}`)
      // Stopped at the time limit, or a reply that cannot be read: it may have gone.
      fail(err?.detail?.code === 'TIMEOUT' || /^Not JSON/.test(err?.detail?.stderr || '') ? 'unknown' : 'send_failed', why.slice(0, 200))
    }
    await changed()
    settle()
  }
  return {
    ready, settle,
    async list() { await ready; settle(); return view() },
    async pick(input) {
      await ready
      const id = typeof input?.id === 'string' && /^[\w-]{1,64}$/.test(input.id) ? input.id : ''
      const bot = typeof input?.bot === 'string' ? input.bot : '', number = Number(input?.number), label = typeof input?.label === 'string' ? input.label : ''
      const no = reason => ({ ok: false, reason, answers: view() })
      if (!id || undone.has(id)) return no('undone')
      settle()
      const row = service().askRow(bot, number), k = keyOf(bot, number), had = book.get(k)
      if (row?.task && input.task !== undefined && (input.task !== row.task || input.prompt !== row.prompt)) return no('not_open')
      if (!row?.open || typeof input.q === 'string' && input.q !== row.q) return no('not_open')
      const rowEv = normEventId(row.eventId)
      if (input.eventId !== undefined ? normEventId(input.eventId) !== rowEv : rowEv !== '') return no('not_open')
      if (row.multi || row.bundle) return no('unsupported')
      if (had && had.phase !== 'failed' && had.phase !== 'opened' && !(had.phase === 'sent' && input.again === had.id && clock() - had.at >= ANSWER_LATE)) return { ok: true, id: had.id, answers: view() }
      if (had?.phase === 'opened' && sameEvent(had.eventId, rowEv) && had.q === row.q) return { ok: true, id: had.id, answers: view() }
      if (row.unsure) return no('unread') // it may be over, or answered: nothing is sent before Orca has said so
      if (had?.id === id) return no('undone') // the same press again: what became of it is in the book
      if (!row.labels.includes(label)) return no('no_option')
      const e = { id, bot, number, q: row.q, ...(rowEv ? { eventId: rowEv } : {}), label, phase: 'undo', at: clock() }
      book.set(k, e)
      timers.set(k, later(() => go(k, e, row), ANSWER_UNDO))
      changed()
      return { ok: true, id, answers: view() }
    },
    async noteOpened(input) {
      await ready
      settle()
      if (input?.copied !== true) return { ok: false, answers: view() }
      const bot = typeof input?.bot === 'string' ? input.bot : '', number = Number(input?.number)
      const label = typeof input?.label === 'string' ? input.label.trim().slice(0, 200) : ''
      const row = service().askRow(bot, number), k = keyOf(bot, number), had = book.get(k)
      if (!row?.open || row.unsure || !label) return { ok: false, answers: view() }
      if (input.task !== undefined && input.task !== row.task) return { ok: false, answers: view() }
      if (typeof input.q === 'string' && input.q !== row.q) return { ok: false, answers: view() }
      const rowEv = normEventId(row.eventId)
      if (input.eventId !== undefined ? normEventId(input.eventId) !== rowEv : rowEv !== '') return { ok: false, answers: view() }
      if (had && ['undo', 'sending', 'sent'].includes(had.phase)) return { ok: true, id: had.id, answers: view() }
      const id = 'o' + clock().toString(36) + Math.random().toString(36).slice(2, 7)
      book.set(k, { id, bot, number, q: row.q, ...(rowEv ? { eventId: rowEv } : {}), label, phase: 'opened', copied: true, at: clock() })
      await changed()
      return { ok: true, id, answers: view() }
    },
    async undo(input) {
      await ready
      const id = typeof input?.id === 'string' ? input.id : ''
      const [k, e] = [...book].find(([, x]) => x.id === id) || []
      if (e && e.phase !== 'undo' && e.phase !== 'opened') return { ok: e.phase === 'failed' && e.reason !== 'unknown', answers: view() }
      // Also one this worker has not seen yet: if it still arrives, it is not taken.
      undone.add(id); if (undone.size > 200) undone.delete(undone.values().next().value)
      if (e) { stopTimer(k); book.delete(k); await changed() }
      return { ok: true, answers: view() }
    },
    stop() { for (const k of [...timers.keys()]) stopTimer(k) }
  }
}
// The key Orca gives this plugin when it is installed from GitHub (the repository's owner and the id). Written out, because Orca
// tells a worker neither its key nor a way to ask, and the folder it runs from is Orca's own business.
export const ANSWER_FROM = 'plugin:lrlr-studio.bot-control'
export const answerSubject = (option, number, ownerName = '') => ownerText('answerSubject', ownerName, { option, number })
export const answerBody = (question, option, number, ownerName = '') => ownerText('answerBody', ownerName, { question, option, number })

// Which way changes reach the panel. 'files': this machine's Orca files are watched and read. 'polling': the CLI every 5 s.
// Any problem falls back to polling; the 60 s full read runs in every mode. deps are injectable for tests.
export const MODE_LABEL = {files: 'Live (this Orca’s files)', polling: 'Polling (CLI)'}
export const defaultDeps = {
  open: defaultOpen,
  reader: open => createFileReader({dir: ORCA_DIR, open}),
  watch: o => watchFiles({dir: ORCA_DIR, ...o}),
  looking: () => true,
  // Also a browser page that is open but does not ask: what is new still goes there. Not given: as looking.
  watched: null,
  botNames: () => null,
  // What changes.mjs does not find in Orca's files: every read asks for everything then.
  missing: () => [],
  files: createDbFiles(),
  clock: Date.now
}
// 0.6.3: orca.panels.post drops a payload over 256 KiB, and live changes were dropped: each one
// carried every flow of the last 24 h with its message body (message bodies are most of it). Live rows from Orca's files carry no new body (apply() keeps the
// full read's), so a live post sends each flow without its body (keep: 1) and the panel keeps the
// body it has for that id; the next full read brings new ones. Asks are left out (the panel takes
// them from the snapshot only). Still over the limit: the lists are left out and the panel reads
// the snapshot instead (reload: true).
export const LIVE_LIMIT = 240 * 1024
export function livePayload(change, limit = LIVE_LIMIT) {
  if (!change || typeof change !== 'object') return change
  const {asks, ...out} = change
  if (Array.isArray(out.flows)) out.flows = out.flows.map(f => f && typeof f === 'object' && 'body' in f ? (({body, ...rest}) => ({...rest, keep: 1}))(f) : f)
  if (Buffer.byteLength(JSON.stringify(out)) <= limit) return out
  const {items, flows, workers, unlinked, chats, home, warnings, ...rest} = out
  return {...rest, reload: true}
}

export const RENEW_MS = 10000, NEWS_MS = 30
export function createLive({service, post, log = () => {}, deps: given = defaultDeps, structured = false}) {
  const deps = {...defaultDeps, ...given}
  const watched = () => (deps.watched || deps.looking)(), skipped = new Set() // skipped: the files that changed while nobody watched
  let mode = 'polling', reason = '', started = false, reader = null, watcher = null
  let newsAt = -Infinity, newsLater = null, failedAt = 0, failedTurn = 0, renewedAt = -Infinity, starting = null, promptTimer = null, peerTimer = null
  // Preserve the diagnostic in the local log. Only send mode/reason keys to current panels.
  // The unstructured form remains available for standalone readers of the pre-1.2 interface.
  const info = () => structured ? {mode,reason:reason ? (mode==='polling'?'slow':'partial') : ''} : {mode,label:MODE_LABEL[mode],reason}
  const announce = () => post(info())
  // Live all the same, only slower: said in the tooltip of 'Live', and once in the log.
  function noteMissing() {
    if (mode !== 'files') return false
    const list = deps.missing(), why = list.length ? `some quick reads off: Orca files not as expected (${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''})` : ''
    if (why === reason) return false
    reason = why; if (why) log('Live: ' + why)
    return true
  }
  const send = change => { if (change) post(livePayload({...change,...info()})) }
  // News that needs a read of its own (quick.mjs).
  let quick = null
  function stop() {
    quick?.stop(); quick = null
    if (promptTimer) { clearTimeout(promptTimer); promptTimer = null }
    if (peerTimer) { clearTimeout(peerTimer); peerTimer = null }
    watcher?.close(); watcher = null
    reader?.close(); reader = null
    service().clearBusy?.()
  }
  function fallback(why) {
    stop()
    failedAt = deps.clock(); failedTurn = deps.files.turn()
    if (mode !== 'polling' || reason !== why) { mode = 'polling'; reason = why; log(`Live: ${why}; polling the CLI`); announce() }
  }
  // Orca put another file in a file's place. The new ones are opened at once, and everything is read once more: what was
  // read from the old one says nothing now, and what was written meanwhile no file tells. Again within RENEW_MS: the slow way.
  const read = () => { if (started && deps.looking()) Promise.resolve(service().renew?.()).then(r => { if (r && started) post({reload: true}) }, () => {}) }
  function replaced(why) {
    const again = deps.clock() - renewedAt < RENEW_MS
    renewedAt = deps.clock()
    if (again) { fallback(why); return read() }
    log(`Live: ${why}; opening Orca files again`)
    stop()
    starting = startFiles().finally(() => { starting = null; read() })
  }
  // With nobody there, a change is only taken note of: no message is read, no other computer asked. The next one who looks (wake) gets
  // all of it from the files at once, before the read of their own request.
  function tick(files) {
    if (!reader) return
    if (!watched()) { for (const f of files) skipped.add(f); return }
    if (skipped.size) { files = new Set([...skipped, ...files]); skipped.clear() }
    let raw
    try { raw = reader.read(files) } catch (err) { fallback('file read failed (' + text(err?.message || err).slice(0, 120) + ')'); return }
    const change = service().resolve(raw)
    const sessionChanged = !!(files && files.has('agent-session-domain.db'))
    const orchChanged = !!(files && files.has('orchestration.db'))
    const urgentPeer = !!(change.messages?.length && service().hasUnknownThread?.(change.messages))
    const out = service().apply(sessionChanged ? {...change, checkPrompts: true} : change)
    send(out)
    quick?.check(files)
    // 0.9.5: cross-host sends touch the orchestration.db here (peer_questions_out / receipts)
    // while writing the message row on the other computer; sync that inbox shortly after so traces and
    // comets appear in real time on both dashboards.
    if (orchChanged && service().syncPeerMessages) {
      const runPeerSync = () => {
        if (!reader) return
        Promise.resolve(service().syncPeerMessages()).then(pOut => {
          if (!reader || !pOut) return
          send(pOut)
        }).catch(() => {})
      }
      if (urgentPeer) {
        if (peerTimer) { clearTimeout(peerTimer); peerTimer = null }
        runPeerSync()
      } else {
        if (peerTimer) clearTimeout(peerTimer)
        peerTimer = setTimeout(() => { peerTimer = null; runPeerSync() }, 1200)
        peerTimer.unref?.()
      }
    }
    // Claude writes the JSONL prompt row right as a turn starts; re-check once shortly after.
    if (sessionChanged) {
      if (promptTimer) clearTimeout(promptTimer)
      promptTimer = setTimeout(() => {
        promptTimer = null
        if (!reader) return
        const pOut = service().apply({checkPrompts: true})
        send(pOut)
      }, 1500)
      promptTimer.unref?.()
    }
  }
  async function startFiles() {
    let r, open
    const turn = deps.files.turn()
    try { open = await deps.open(); r = await deps.reader(open) } catch (err) { return fallback('node:sqlite unavailable') }
    if (!started) return r.close()
    let missing
    try { missing = r.check() } catch (err) { missing = [text(err?.message || err).slice(0, 120)] }
    if (missing.length) { r.close(); return fallback(`Orca files not as expected (${missing.slice(0, 3).join(', ')})`) }
    try { r.start() } catch (err) { r.close(); return fallback('file read failed') }
    reader = r
    mode = 'files'; reason = ''; noteMissing()
    try { watcher = deps.watch({open, onChange: tick, onLost: (why, other) => { if (reader === r) (other ? replaced : fallback)(why) }, files: deps.files, turn, looking: deps.looking, also: {name: 'bots', mark: deps.botNames}}) } catch { return fallback('cannot watch Orca files') }
    quick = createQuick({looking: deps.looking, clock: deps.clock, moved: (files, ended) => service().moved?.(files, ended) ?? null, owed: () => service().owed?.() ?? 0, read: want => service().quick(want, AbortSignal.timeout(30000)), send,
      log: err => log('Quick read failed: ' + text(err?.message || err).slice(0, 120))})
    log('Live: reading Orca files')
    announce()
    tick(new Set(['orchestration.db', 'bot-items.sqlite', 'bot-work.sqlite', 'agent-session-domain.db']))
  }
  return {
    // After each good full read: starts the live source, and again a minute after it failed (or once another file is there).
    async ensure() {
      if (starting) return starting
      if (started && noteMissing()) announce()
      if (started && (mode !== 'polling' || deps.clock() - failedAt < 60000 && deps.files.turn() === failedTurn)) return
      // Live again after polling: what changed since the last read was in no look, so everything is read once.
      const back = failedAt > 0
      started = true
      stop()
      return starting = startFiles().finally(() => { starting = null; if (back && reader) { failedAt = 0; read() } })
    },
    // Looks for new prompts now.
    checkPrompts() { if (reader) send(service().apply({checkPrompts: true})) },
    stop() { stop(); started = false; mode = 'polling'; reason = '' },
    // Someone looks again: what the slower watch has not seen yet is read now.
    wake() { watcher?.wake?.(); if (skipped.size) tick(new Set()); quick?.check(new Set(ALL_FILES), true) },
    // 0.15.8: Orca said a chat works. The message that woke it is in the file already: the next look (at most 150 ms away)
    // is taken now, and what it finds is posted before the panel gets its answer. No program is started.
    // Requests within NEWS_MS of a look share the next one (a promise then), so many of them cost no more than a few.
    news() {
      if (mode !== 'files') return
      const look = () => { newsAt = performance.now(); watcher?.wake?.() }, left = newsAt + NEWS_MS - performance.now()
      if (left > 0) return newsLater ??= new Promise(done => setTimeout(() => { newsLater = null; look(); done() }, left))
      look()
    },
    // A full read is done: what moved while it ran.
    readDone() { quick?.check(new Set(ALL_FILES), true) },
    get mode() { return mode },
    info
  }
}

// 0.9.10: usage scan + persistent cache controller (extracted from activate() so tests can run
// two workers back-to-back against a limit-enforcing storage stub without touching ~/.config).
export const REMAINING_MS = 480000, REMAINING_LOOK_MS = 60000, REMAINING_AGAIN_MS = 120000
// how: the person's choice (prefs.js usage), which choose() changes while it runs. 'full' reads everything; 'limits' opens no
// transcript and no database; 'off' reads nothing at all. Every way in (a request, Reload, the first event, the timer) goes
// through scan(), so the choice is asked in one place. Until choose() is called, what `how` says holds.
export function createUsageRunner({
  storage,
  how = 'full',
  // What the layout file says of reading usage (layout.js readUsage).
  rules = () => EMPTY.usage,
  // The same for remaining-usage.json: what the layout file said last also while it is gone.
  fileRules = rules,
  accounts = createAccounts({ read: () => cli(['account', 'list']), claudeConfig: defaultRoots().claudeConfig }),
  agyPlan = createAgyPlan({ storage }),
  grokPlan = null,
  planBindings = createPlanBindings({ storage }),
  createUsageImpl = async opts => {
    let open = null
    try { open = await defaultOpen() } catch {}
    return createUsage({ open, agyQuotas: now => readAgyQuotas({ now }), ...opts })
  },
  usageCtx = () => ({}),
  onUpdate = () => {},
  // Whether other programs read remaining-usage.json here: only then is it written, and kept fresh with nobody looking.
  inUse = () => true,
  // Where it is written now, or '': asked for each write.
  remainingPlace = () => REMAINING_USAGE_FILE,
  // Told after each try to write it: the place, and the error or null.
  onWrite = () => {},
  writeRemaining = u => { const r = fileRules(), file = remainingPlace(); if (!file) return false; try { writeRemainingUsage(buildRemainingUsage(u, { version: VERSION, credit: r.apiCredit, notes: r.notes }), file); onWrite(file, null) } catch (e) { onWrite(file, e); return false } },
  log = m => console.info(m),
  warn = (...a) => console.warn(...a),
  clock = Date.now,
  key = 'usage:v1',
  // The state only saves reading again what was appended since: ten minutes of it is a few MB.
  saveInterval = 600000
} = {}) {
  let usageSvc = null, usageInit = null, usageRun = null, usageSavedAt = 0, usageAggReady = false, usageUnsaved = false, usageSaveWarned = ''
  // turn: grows with every change of the choice; what an older turn still brings is thrown away.
  // planGen: grows with every account refresh or choice change so stale async plan completions are ignored.
  let turn = 0, planGen = 0, refreshingPlans = false, planFallbackRun = null, chosen = false, saving = Promise.resolve(), clearing = Promise.resolve()
  // When remaining-usage.json was last written, and when keepFresh last tried.
  let writtenAt = -Infinity, triedAt = -Infinity
  const asksPlan = () => rules().askGemini === 'limits and plan'
  const asksGrokPlan = () => rules().askGrok === 'plan'
  const grokPlanSvc = grokPlan || createGrokPlan({ clock, getContext: () => accounts.grokContext, isEnabled: asksGrokPlan })
  // A credit the panel does not show, as its layout file is gone, is read for that file alone.
  const writeOut = u => { if (inUse() && writeRemaining(how === 'full' && !rules().apiCredit && fileRules().apiCredit && usageSvc?.withCredit ? usageSvc.withCredit(u, fileRules().apiCredit) : u) !== false) writtenAt = clock() }
  async function ensureSvc() {
    if (usageSvc) return usageSvc
    if (usageInit) return usageInit
    const mine = turn, full = how === 'full'
    const init = usageInit = (async () => {
      await clearing
      await planBindings.load?.().catch(() => {})
      const svc = await createUsageImpl({
        accounts,
        mayAskAgy: () => rules().askGemini !== 'no',
        geminiPlan: () => asksPlan() ? agyPlan.name(accounts.agyKey) : '',
        grokPlan: () => asksGrokPlan() ? grokPlanSvc.name(accounts.grokContext) : (grokPlanSvc.forget?.(), ''),
        credit: () => rules().apiCredit,
        customPlans: () => rules().plans || {},
        planBindings,
        askGemini: () => rules().askGemini
      })
      if (full) try {
        const loaded = await loadUsageCache(storage, { key })
        if (loaded?.state && mine === turn) {
          svc.load(loaded.state)
          if (loaded.savedAt && loaded.savedAt <= clock()) usageSavedAt = loaded.savedAt
          const age = loaded.savedAt ? formatUsageCacheAge(Math.max(0, clock() - loaded.savedAt)) : 'age unknown'
          const chunksNote = loaded.chunks > 1 ? `, ${loaded.chunks} chunks` : ''
          log(`Usage cache loaded: ${loaded.files} files (${age}${chunksNote})`)
        }
      } catch {}
      if (mine === turn) usageSvc = svc; else svc.stop?.()
      return svc
    })().finally(() => { if (usageInit === init) usageInit = null })
    return init
  }
  function refreshAttribution() {
    if (how !== 'full' || !usageSvc?.last || usageAggReady) return
    const ctx = usageCtx()
    if (!ctx.ready) return
    const u = usageSvc.aggregate(ctx)
    usageAggReady = true
    writeOut(u)
    onUpdate(u)
  }
  // Not waited for on background scans; on force=true scan() awaits ONLY accounts.refresh(true) so
  // account switches or sign-outs immediately invalidate stale plans and update limits, panel, and
  // remaining-usage.json without blocking on slow CLI plan lookups. Each CLI plan refresh completes
  // independently and triggers a generation- and re-entry-guarded refreshPlans().
  function readAccounts(force) {
    const mine = turn
    const gen = ++planGen
    return accounts.refresh(force).then(ok => {
      if (mine !== turn || gen !== planGen) return false
      const grokCtx = accounts.grokContext
      if (asksGrokPlan()) grokPlanSvc.sync?.(grokCtx)
      else grokPlanSvc.forget?.()
      if (ok && !force && usageSvc?.last && !usageRun) safeRefreshPlans(mine, gen)
      const onPlanDone = changed => {
        if (changed && mine === turn && gen === planGen && usageSvc?.last && !usageRun) {
          safeRefreshPlans(mine, gen)
        }
      }
      if (asksPlan()) {
        Promise.resolve(agyPlan.refresh(accounts.agyKey, force)).then(onPlanDone, () => {})
      }
      if (asksGrokPlan()) {
        Promise.resolve(grokPlanSvc.refresh(grokCtx, force)).then(onPlanDone, () => {})
      }
      return ok
    }).catch(() => false)
  }
  async function save() {
    if (how !== 'full' || !usageUnsaved || !usageSvc || !storage?.set) return
    usageUnsaved = false
    const now = usageSavedAt = clock(), mine = turn
    try {
      await (saving = saveUsageCache(storage, usageSvc.state, { key, now, wanted: () => mine === turn }))
      usageSaveWarned = ''
    } catch (err) {
      const m = text(err?.message || err).slice(0, 200)
      if (usageSaveWarned !== m) {
        usageSaveWarned = m
        warn('Usage cache not stored:', m)
      }
    }
  }
  async function scan(force = false) {
    if (how !== 'full' && how !== 'limits') return null
    const mine = turn, svc = await ensureSvc()
    if (mine !== turn) return null
    const accP = readAccounts(force)
    if (force) await accP
    if (mine !== turn) return null
    if (!usageRun) {
      const run = usageRun = (async () => {
        try {
          if (how === 'limits') {
            const u = await svc.limitsOnly(usageCtx())
            if (mine !== turn || !u) return null
            writeOut(u)
            onUpdate(u)
            return u
          }
          for (let i = 0; i < 60 && mine === turn; i++) { const r = await svc.scan(600 << 20); if (r.done) break }
        } finally { if (usageRun === run) usageRun = null }
        if (mine !== turn) return null
        usageUnsaved = true
        if (!usageSavedAt || clock() - usageSavedAt >= saveInterval) await save()
        if (mine !== turn) return null
        const ctx = usageCtx()
        const u = svc.aggregate(ctx)
        usageAggReady = !!ctx.ready
        writeOut(u)
        onUpdate(u)
        return u
      })()
    }
    return usageRun
  }
  // Other programs read remaining-usage.json, also while nobody looks at the panel, so it is kept fresh.
  // Called every REMAINING_LOOK_MS; reads only when nothing else wrote the file for REMAINING_MS.
  // The accounts come first, so that their numbers are in this file and not in the next. Each number keeps the time it was read
  // at: one that could not be read stays as old as it is, and when the read fails nothing is written.
  async function keepFresh() {
    const now = clock(), mine = turn
    if (how !== 'full' && how !== 'limits' || !inUse()) return false
    if (usageRun || lately(now, writtenAt, REMAINING_MS) || lately(now, triedAt, REMAINING_AGAIN_MS)) return false
    triedAt = now
    await accounts.refresh().catch(() => {})
    if (mine !== turn) return false
    await scan()
    return true
  }
  // Read just the account limits for an explicitly enabled background field.
  // Do not initialize the transcript cache or touch the remaining file.
  let quota=null, quotaRun=null, quotaAt=-Infinity
  function backgroundLimits(wanted) {
    if (!wanted || how==='off') {
      quota=null; quotaAt=-Infinity
      return
    }
    if (inUse() || usageRun || lately(clock(),usageSvc?.last?.at??-Infinity,60000) || lately(clock(),quotaAt,60000)) return
    if (quotaRun) return quotaRun
    const mine=turn,at=quotaAt=clock()
    quotaRun=(async()=>{
      await accounts.refresh()
      if (mine!==turn || at!==quotaAt) return
      const view=await createUsageImpl({accounts,mayAskAgy:()=>false,geminiPlan:()=>'',grokPlan:()=>'',credit:()=>null})
      try {
        if (mine===turn && at===quotaAt) quota={at,limits:view.limits(at)}
      } finally { view.stop?.() }
    })().catch(()=>{if(mine===turn)quota=null}).finally(()=>{quotaRun=null})
    return quotaRun
  }
  async function local(wait = 4000, force = false) {
    const mine = turn, full = how === 'full'
    const ctx = usageCtx()
    const fresh = !force && !usageRun && usageSvc?.last && lately(clock(), usageSvc.last.at, 60000)
    if (fresh) {
      if (full && !usageAggReady && ctx.ready) {
        const u = usageSvc.aggregate(ctx)
        usageAggReady = true
        onUpdate(u)
        return u
      }
      return usageSvc.last
    }
    const run = scan(force)
    const done = await Promise.race([run.then(() => true, () => true), new Promise(r => setTimeout(() => r(false), wait))])
    if (mine !== turn) return null
    if (done) {
      const c = usageCtx()
      if (full && usageSvc?.last && !usageAggReady && c.ready) {
        const u = usageSvc.aggregate(c)
        usageAggReady = true
        onUpdate(u)
        return u
      }
      return usageSvc?.last || null
    }
    if (!full) return usageSvc?.last || { missing: 'reading' }
    const u = usageSvc ? usageSvc.aggregate(usageCtx(), { commit: false }) : null
    return u ? { ...u, partial: true } : null
  }
  function safeRefreshPlans(expectedTurn = turn, expectedGen = planGen) {
    if (refreshingPlans || !usageSvc?.last || usageRun) return
    if (expectedTurn !== turn || expectedGen !== planGen) return
    refreshingPlans = true
    try {
      if (how === 'limits') {
        if (typeof usageSvc.recomputeLimits === 'function') {
          const u = usageSvc.recomputeLimits(usageCtx())
          if (u && expectedTurn === turn && expectedGen === planGen) onUpdate(u)
          return
        }
        if (planFallbackRun) return
        const run = planFallbackRun = Promise.resolve(usageSvc.limitsOnly(usageCtx()))
          .then(u => {
            if (u && expectedTurn === turn && expectedGen === planGen && !usageRun && !refreshingPlans) {
              refreshingPlans = true
              try { onUpdate(u) } finally { refreshingPlans = false }
            }
          })
          .catch(() => {})
          .finally(() => { if (planFallbackRun === run) planFallbackRun = null })
        return
      }
      const u = usageSvc.aggregate(usageCtx())
      if (u && expectedTurn === turn && expectedGen === planGen) onUpdate(u)
    } finally {
      refreshingPlans = false
    }
  }
  function refreshPlans() {
    safeRefreshPlans(turn, planGen)
  }
  function planTargetInfo(provider) {
    const planKey = accounts?.planKey?.(provider) || ''
    const target = accounts?.planTarget?.(provider) || ''
    const cur = usageSvc?.last?.providers?.find?.(p => p?.id === provider) || null
    const hasAuto = !!(cur && cur.planSource === 'auto') || !!(accounts?.hasAutoPlan?.(provider))
      || !!(provider === 'grok' && asksGrokPlan() && grokPlanSvc.name(accounts.grokContext))
    const boundKey = planBindings?.boundKey?.(provider) || ''
    return { planKey, target, hasAuto, boundKey }
  }
  async function bindPlan(provider, keyOverride = null) {
    await planBindings.load?.().catch(() => {})
    const key = typeof keyOverride === 'string' ? keyOverride : (accounts?.planKey?.(provider) || '')
    if (!key) return false
    return !!(await planBindings.bind?.(provider, key))
  }
  async function restorePlanBinding(provider, prevKey) {
    return !!(await planBindings.restore?.(provider, prevKey))
  }
  async function clearPlanBinding(provider) {
    return !!(await planBindings.clear?.(provider))
  }
  function botDetail(botKey, range = '24h', opts = {}) {
    if (how !== 'full' || !usageSvc?.botDetail) return null
    return usageSvc.botDetail(botKey, { range: range === '7d' ? '7d' : '24h', ctx: usageCtx(), includeTitles: opts.includeTitles !== false })
  }
  // The person chose. A running scan ends between two files, what it had is dropped, and what was stored of the
  // transcripts goes (with 'off' the Gemini plan too), after a save on its way has ended.
  function choose(next) {
    if (chosen && next === how) return clearing
    chosen = true; how = next; quota=null; quotaAt=-Infinity
    const mine = ++turn, late = saving
    planGen++; planFallbackRun = null; refreshingPlans = false
    usageSvc?.stop?.(); if (next === 'off') accounts.stop?.()
    usageSvc = usageInit = usageRun = null; usageAggReady = usageUnsaved = false; usageSavedAt = 0; triedAt = writtenAt = -Infinity
    if (next === 'full') return clearing
    return clearing = clearing.then(async () => {
      await Promise.resolve(late).catch(() => {})
      if (mine !== turn) return
      try { await dropUsageCache(storage, { key }) } catch (err) { warn('Stored usage not deleted:', text(err?.message || err).slice(0, 200)) }
      if (next === 'off') { await agyPlan.forget?.(); grokPlanSvc.forget?.(); await planBindings.forget?.() }
    })
  }
  return {
    scan, local, choose, botDetail, backgroundLimits, planTargetInfo, bindPlan, restorePlanBinding, clearPlanBinding, refreshPlans,
    forgetGrokPlan: () => grokPlanSvc.forget?.(),
    localDetails: (usage, panel, view) => localCreditFields(accounts, usage, panel, view),
    get outsideLimits() {
      const latest=usageSvc?.last
      return (quota && (!latest || quota.at>latest.at) ? quota : latest)?.limits || []
    },
    // What may be read changed: a scan that began before does not count.
    async again() { await usageRun?.catch(() => {}); return scan() },
    // The worker stops: what the interval still held back.
    flush: () => Promise.all([save(), clearing]),
    refreshAttribution,
    keepFresh,
    resetAttribution() { usageAggReady = false },
    get last() { return usageSvc?.last || null },
    get service() { return usageSvc }
  }
}

// Coordinates custom-plan writes (`setLayout` op:'plan' and `undoLayout`) between `layout.json` and
// `planBindings:v1`: verifies active target identity and storage persistence BEFORE writing
// `layout.json`, rolls back on file write failure, and restores the original owner's binding on Undo.
export function createPlanLayoutHooks({ usageRunner, fileRules }) {
  const planUndoMeta = new Map()
  const rememberPlanUndo = (rev, entry) => {
    if (!rev || !entry) return
    planUndoMeta.set(rev, entry)
    if (planUndoMeta.size > 24) planUndoMeta.delete(planUndoMeta.keys().next().value)
  }
  return {
    clearUndo() { planUndoMeta.clear() },
    async beforeWrite({ op, rev, change }) {
      if (op === 'plan' && change?.provider) {
        const prov = change.provider, trimmed = typeof change.plan === 'string' ? change.plan.trim() : ''
        const expectedTarget = typeof change.target === 'string' ? change.target : ''
        const info = usageRunner.planTargetInfo(prov)
        if (expectedTarget && expectedTarget !== info.target) {
          usageRunner.refreshPlans()
          return { ok: false, why: 'planSwitched', at: 'plan' }
        }
        if (!trimmed) return { ok: true, provider: prov, prevKey: info.boundKey, nextKey: '' }
        if (info.hasAuto) {
          usageRunner.refreshPlans()
          return { ok: false, why: 'planAuto', at: 'plan' }
        }
        if (!info.planKey) return { ok: false, why: 'planUnscoped', at: 'plan' }
        const ok = await usageRunner.bindPlan(prov, info.planKey)
        if (!ok) return { ok: false, why: 'planStorage', at: 'plan' }
        return { ok: true, provider: prov, prevKey: info.boundKey, nextKey: info.planKey, rollback: () => usageRunner.restorePlanBinding(prov, info.boundKey) }
      }
      if (op === 'undo') {
        const saved = planUndoMeta.get(rev)
        if (saved && saved.prevKey) {
          const ok = await usageRunner.restorePlanBinding(saved.provider, saved.prevKey)
          if (!ok) return { ok: false, why: 'planStorage', at: 'plan' }
          return { ok: true, undoSaved: saved, rollback: () => usageRunner.restorePlanBinding(saved.provider, saved.nextKey) }
        }
        if (saved) return { ok: true, undoSaved: saved }
      }
      return { ok: true }
    },
    async afterWrite(asked, meta = {}) {
      const nowUsage = fileRules().usage
      if (meta.op === 'plan' && meta.change?.provider) {
        const prov = meta.change.provider
        if (!nowUsage.plans?.[prov]) await usageRunner.clearPlanBinding(prov)
        if (meta.prep && meta.nextRev && meta.nextRev !== meta.rev) {
          rememberPlanUndo(meta.nextRev, { provider: prov, prevKey: meta.prep.prevKey || '', nextKey: nowUsage.plans?.[prov] ? (meta.prep.nextKey || '') : '' })
        }
      } else if (meta.op === 'undo') {
        const saved = meta.prep?.undoSaved || planUndoMeta.get(meta.rev)
        planUndoMeta.delete(meta.rev)
        const prevPlans = meta.prevPlans || {}, nextPlans = nowUsage.plans || {}
        for (const prov of new Set([...Object.keys(prevPlans), ...Object.keys(nextPlans)])) {
          if (prevPlans[prov] === nextPlans[prov]) continue
          if (!nextPlans[prov] || !saved || saved.provider !== prov) await usageRunner.clearPlanBinding(prov)
        }
      }
      const askGrokChanged = meta.prevAskGrok !== undefined && nowUsage.askGrok !== meta.prevAskGrok
      if (nowUsage.askGrok !== 'plan') usageRunner.forgetGrokPlan?.()
      if (nowUsage.askGemini !== asked || askGrokChanged) usageRunner.again().catch(() => {})
      else if (meta.op === 'plan' || JSON.stringify(nowUsage.plans || {}) !== JSON.stringify(meta.prevPlans || {})) usageRunner.refreshPlans()
    }
  }
}

// For tests: what createUsageRunner gets besides, and whether a file is there.
export const usageDeps = { exists: existsSync }
// For tests: the folder of the layout file.
export const layoutDeps = { dir: LAYOUT_DIR }
export const CLEAN_AGAIN_MS = 3000
const NO_RULES = { usage: { apiCredit: null, askGemini: 'no', askGrok: 'no', remainingFile: false, notes: {}, plans: {} }, otherComputers: false }
export const MAP_SAVE_MS = 120000
export const LOOKING_MS = 75000
let stopLive=()=>{}
export function deactivate(){return stopLive()}

export default function activate(orca){
  if(host.platform!=='darwin')return standAside(orca,VERSION)
  let lastError='', ownerName=''
  const service=()=>current
  // worker-show answers.
  const DISPATCH_KEY='dispatches:local'
  const cache={load:async()=>(await orca.storage?.get?.(DISPATCH_KEY))||null,save:v=>orca.storage?.set?.(DISPATCH_KEY,v)}
  const runInEnv=(args,signal,env)=>cli(args,signal,env)
  // The database reader is also what live updates need; only the prompts themselves follow the choice.
  let promptsSvc=null, promptsOn=false, dbOpen=null
  const ensurePrompts=async()=>{
    if(!dbOpen){try{dbOpen=await defaultOpen()}catch{}}
    if(promptsOn&&!promptsSvc){
      const svc=createPrompts({open:dbOpen})
      try{svc.restore(await orca.storage?.get?.(PROMPT_LINES_KEY))}catch{}
      if(promptsOn)promptsSvc??=svc
    }
    return promptsSvc
  }
  // Where the prompts are in the transcripts (no text), so the next worker need not read several GB for them.
  const PROMPT_LINES_KEY='promptLines:v1',promptSaver=createSaver({every:600000,save:async v=>orca.storage?.set?.(PROMPT_LINES_KEY,v),warn:warnOnce('Prompt places not stored')})
  // Whether a panel or a browser page is looking: a visible one asks every minute.
  let askedAt=0
  const looking=()=>Date.now()-askedAt<LOOKING_MS, watched=()=>looking()||webSide.clients>0
  const newPromptGate=()=>createPromptGate({mark:()=>changes()?.prompts()??null,shown:looking,read:opts=>{
    const svc=promptsSvc,r=svc.read({...opts,budgetMs:400})
    if(r.more)setTimeout(()=>{if(!deactivated)live.checkPrompts()},50).unref?.();else promptSaver.offer(()=>svc.state())
    return r
  }})
  let promptGate=newPromptGate()
  const promptsProxy={read:opts=>promptsOn&&promptsSvc?promptGate(opts):{prompts:[],available:false}}
  let changesSvc=null
  const dbFiles=createDbFiles()
  const changes=()=>dbOpen?changesSvc??=createChanges({open:dbOpen,files:dbFiles}):null
  const dispatchStarters=()=>dbOpen?readDispatchStarters(ORCA_DIR,dbOpen):null
  const botHomes=()=>readBotHomes(),botNames=createBotNames(BOTS_DIR)
  const workerTab=createTabReader({open:async()=>dbOpen||=await defaultOpen()}),openLog=m=>console.warn('Open worker: '+m)
  // Every live post goes to Orca's panels and, when the browser view serves, to its pages.
  const guide=installGuide(layoutDeps.dir,VERSION)
  const layoutFile=createLayoutFile({dir:layoutDeps.dir,storage:orca.storage,rest:2000})
  // What the file says of reading. One that could not be read, now or ever, says no to everything it could have forbidden.
  const fileRules=()=>{const r=layoutFile.read();return r.unread&&r.layout===EMPTY?NO_RULES:r.layout}
  // With prompts turned off none leaves the worker, also not from a read that began before.
  const allowed=v=>promptsOn?v:withoutPrompts(v)
  // The browser view: it turns itself on and off by what the layout file says (web-side.mjs).
  let usageFullNow=false
  const webSide=createWebSide({orca,layoutFile,run:args=>cli(args),handlers:()=>handlers,changed:()=>tellPrefs(),live:()=>live.info(),chatIds:()=>service().chatIds?.()||{},version:VERSION,shared:sharedHomeRank(readBotHomes,BOTS_DIR,layoutFile),describe,usageAllowed:()=>usageFullNow})
  const postLive=given=>{const payload=allowed(given);outside?.live(payload);try{orca.panels.post('live',payload)}catch{};webSide.broadcast('live',payload)}
  const current=createService((args,signal)=>cli(args,signal),Date.now,layoutFile,{cache,runInEnv,prompts:promptsProxy,dispatchStarters,botHomes,ownerName:()=>ownerName,structured:true,quietMinutes:()=>prefs.view().prefs.quietMinutes||30,watched,workerTab,openLog,changes,botNames,heard:()=>postLive({reload:true}),readDone:()=>live.readDone(),others:()=>fileRules().otherComputers,notes:()=>remainingNotes(),savedMap:async()=>await orca.storage?.get?.('lastSnapshot'),log:m=>console.warn(m)})
  // 0.9.10: usage, read on the Orca that runs the bots (src/usage.mjs). The first
  // read of the transcripts (several GB) runs in the background in slices; its packed+compressed
  // state is saved in storage:own, so a new worker reads only what was appended since.
  // Other programs read remaining-usage.json where the layout file says so, or where the file is already there.
  const remainingRules=()=>{const now=fileRules();return layoutFile.missing()&&layoutFile.lastUsage()||now.usage}
  // { file: where it is written, '' for nowhere; problem }. true and "auto": the usual place; a text: the place it names.
  const remainingAt=()=>{
    const w=remainingRules().remainingFile
    if(typeof w==='string'&&w!=='auto')return remainingFileAt(w,undefined,{structured:true})
    return {file:w===true||w==='auto'&&usageDeps.exists(REMAINING_USAGE_FILE)?REMAINING_USAGE_FILE:'',problem:''}
  }
  const remainingInUse=()=>!!remainingAt().file
  // The last try to write it failed: said until one works, or until it is written elsewhere or not at all.
  let unwritten=null, usageOff=false // { file, why }; with Usage off nothing is written, so nothing is said either
  const remainingNotes=()=>{
    const {file,problem}=remainingAt(),named=remainingRules().remainingFile
    if(problem)return [{key:'remaining',code:problem}]
    return unwritten&&!usageOff&&file===unwritten.file?[{key:'write',file:typeof named==='string'&&named!=='auto'?'usage.remainingFile':'remaining-usage.json',code:unwritten.why}]:[]
  }
  const tellNotes=()=>{const warnings=current.renote();if(warnings)postLive({warnings})} // at once: the next read may be a minute away
  const remainingWritten=(file,err)=>{
    const was=unwritten,why=err&&({EACCES:'denied',EPERM:'denied',EROFS:'denied',ENOSPC:'full',EDQUOT:'full'}[err.code]||'disk')
    unwritten=why?{file,why}:null
    if(was?.why!==unwritten?.why||was?.file!==unwritten?.file)tellNotes()
  }
  const usageRunner=createUsageRunner({
    storage:orca.storage,
    how:'off',
    rules:()=>fileRules().usage,
    fileRules:()=>remainingRules(),
    inUse:remainingInUse,
    remainingPlace:()=>remainingAt().file,
    onWrite:remainingWritten,
    usageCtx:()=>service().usageContext?.()||{},
    onUpdate:()=>{postLive({usage:true});outside?.render()},
    ...usageDeps
  })
  // The settings menu's choices (prefs.mjs). What may be read follows them at once.
  const layoutOptions=layoutPreferences({file:layoutFile, writer:()=>layoutWriter})
  const prefs=createPrefs({storage:orca.storage||{},layout:layoutOptions,changed:(now,was)=>{
    usageFullNow=now.usage==='full'
    if(usageOff!==(now.usage==='off')){usageOff=!usageOff;unwritten=null;tellNotes()} // between the other two choices the next write decides
    usageRunner.choose(now.usage).catch(()=>{})
    if(!was||was.usage!==now.usage)webSide.check()
    if(was&&was.usage!==now.usage)postLive({usage:'chosen'})
    if(!was||was.prompts!==now.prompts)choosePrompts(now.prompts,!!was)
  },news:()=>tellPrefs()})
  let outside=null
  // Decisions put off, for every window and the status bar. Not through postLive: the browser view is not told.
  const putOff=createPutOff({storage:{get:async k=>orca.storage.get(k),set:async(k,v)=>orca.storage.set(k,v)},
    changed:list=>{try{orca.panels.post('live',{putOff:list})}catch{};outside?.render()}})
  const refreshOutsideLimits=()=>{
    if(!outside||deactivated)return
    const read=usageRunner.backgroundLimits(needsLimits(prefs.view().prefs))
    read?.then(()=>outside?.render()).catch(()=>{})
  }
  const updateOutside=()=>{
    const v=prefs.view()
    if(!deactivated&&outside&&v.known&&v.prefs.statusBar)outside.configure(v.prefs).then(refreshOutsideLimits).catch(()=>{})
  }
  const prefsView=()=>({...prefs.view(),remaining:remainingInUse(),web:webSide.on,webUsageDetails:webSide.usageDetails})
  const tellPrefs=()=>{syncName();updateOutside();try{orca.panels.post('live',{prefs:prefsView()})}catch{}}
  const refreshUsageAttribution=()=>usageRunner.refreshAttribution()
  const usageScan=()=>usageRunner.scan()
  const localUsage=(wait=4000,force=false)=>usageRunner.local(wait,force)
  // The answers pressed in any window: kept here, apart from what is read.
  const answers=createAnswerBook({service,load:()=>orca.storage?.get?.('answers'),save:v=>orca.storage?.set?.('answers',v),
    post:v=>postLive({answers:v})})
  const live=createLive({service,structured:true,post:payload=>{if(payload?.items||payload?.reload)answers.settle();postLive(payload)},log:m=>console.info(m),deps:{looking,watched,botNames,files:dbFiles,missing:()=>changes()?.missing()??[]}})
  let deactivated=false
  const usageLook=setInterval(()=>{ready.then(webSide.check).catch(()=>{});prefs.ready().then(()=>{refreshOutsideLimits();return usageRunner.keepFresh()}).catch(()=>{})},REMAINING_LOOK_MS);usageLook.unref?.()
  stopLive=()=>{deactivated=true;outside?.stop();usageRunner.backgroundLimits(false);clearInterval(usageLook);answers.stop();live.stop()
    return Promise.all([webSide.stop(),promptsTurn.then(()=>{if(prefs.view().prefs.prompts==='off')return cleanSaved()}),prefs.ready(),mapSaver.flush(),promptSaver.flush(),usageRunner.flush(),service().flush?.()]).then(()=>{service().close?.();changesSvc?.close()})}
  let originalName=''
  const syncName=()=>{const next=normalizeOwnerName(prefs.view().prefs.displayName||originalName);if(next!==ownerName){ownerName=next;postLive({ownerName})}}
  const readOwnerName=async()=>{
    try{originalName=normalizeOwnerName((await orca.settings.get('ownerName'))??'');syncName()}catch{}
  }
  const ready=Promise.all([readOwnerName(),layoutFile.start()]).then(()=>prefs.ready()).then(syncName)
  // Orca started this worker for an event, maybe with no panel open: the usage is read once, for other programs that read
  // remaining-usage.json. Everything else waits for a panel or a browser page.
  let warmed=false
  orca.events?.on?.('agent.status.changed',payload=>{
    outside?.agent(payload)
    if(!warmed&&!deactivated&&remainingInUse()){warmed=true;prefs.ready().then(()=>{if(!deactivated&&!usageRunner.last)return usageScan()}).catch(()=>{})}
    ready.then(webSide.check).catch(()=>{})
    webSide.broadcast('orca',{event:'agent.status.changed',payload:payload??null})
  })
  const ownerNamed=()=>readOwnerName().then(()=>{postLive({ownerName});return ownerName})
  orca.settings.onDidChange?.(change=>{if(!change?.key||change.key==='ownerName')ownerNamed()})
  // source: panels since 0.6 show it; one Orca is read now, this one.
  const info=()=>({source:{name:'this Orca',origin:'local',note:''},lastError:lastError===NO_ORCA?'missingCommand':lastError,live:live.info(),version:VERSION,ownerName})
  // 0.8.3: the saved map the panel opens on is stored here. A panel's message to Orca has a 64 KiB
  // budget, and a real map is larger than that, so the panel's own save never reached Orca's storage:
  // it could still hold a small map from the day before. The worker's write has only
  // the 256 KiB value cap, which forSaving fits under. 0.16.0: every MAP_SAVE_MS at most, the newest one always
  // in the end, and none when only its times differ. A refusal is logged once.
  const mapSaver=createSaver({every:MAP_SAVE_MS,save:async v=>orca.storage?.set?.('lastSnapshot',v),
    same:({at,savedAt,...rest})=>createHash('sha1').update(JSON.stringify(rest)).digest('hex'),
    warn:warnOnce('Saved map not stored')})
  const saveMap=snap=>mapSaver.offer(()=>{
    const v=globalThis.BotState.forSaving(snap,Date.now())
    if(!v)throw Error('too big to store even without message bodies')
    return v
  })
  // A map stored while prompts were on, made clean. Read back from the store: a panel saves a small one itself.
  const cleanSaved=async()=>{
    if(promptsOn)return
    try{const v=await orca.storage?.get?.('lastSnapshot');if(!promptsOn&&hasPrompts(v))await orca.storage.set('lastSnapshot',withoutPrompts(v))}catch(err){console.warn('Saved map not cleaned: '+text(err?.message||err).slice(0,200))}
  }
  // Prompts on or off. Off: the reader and all it knew go, then what was stored: the places in the transcripts and the prompts in
  // the saved map (once more after a moment, for a panel that was just saving). The panels are told to read again.
  let promptsTurn=Promise.resolve()
  function choosePrompts(on,tell){
    promptsOn=on;promptGate=newPromptGate()
    if(!on)promptsSvc=null
    promptsTurn=promptsTurn.then(async()=>{
      if(on!==promptsOn)return
      if(!on){
        await Promise.all([promptSaver.drop(),mapSaver.drop()])
        try{await orca.storage?.delete?.(PROMPT_LINES_KEY)}catch(err){console.warn('Stored prompt places not deleted: '+text(err?.message||err).slice(0,200))}
        await cleanSaved();setTimeout(()=>{if(!deactivated)cleanSaved()},CLEAN_AGAIN_MS).unref?.()
      }else if(tell)await ensurePrompts()
      if(tell){live.checkPrompts();postLive({promptsOff:!on,reload:true})}
    }).catch(()=>{})
    if(tell&&!on)postLive({promptsOff:true})
  }
  // The panel's requests, by name; the browser view answers the read ones from the same table.
  const handlers={}
  const handle=(name,given)=>{const fn=(...a)=>{if(name==='status'||name==='snapshot'||name==='usage'||name==='usageBot'||name==='messages'){const was=looking();askedAt=Date.now();if(!was)live.wake()};return given(...a)};handlers[name]=fn;return orca.panels.handle(name,fn)}
  handle('snapshot',async(input,{signal,panel})=>{
    await ready;await prefs.ready()
    try{
      try{await ensurePrompts()}catch{}
      const result=await service().snapshot(signal,input?.force===true)
      lastError=''
      refreshUsageAttribution()
      // Start (or keep) the live source once there is a full read to apply changes to.
      live.ensure().catch(err=>console.warn('Live start failed:',text(err?.message||err).slice(0,200)))
      const out=fitAnswer(allowed({...result,...info()}))
      // Use the existing worker list before transport limits drop rows.
      outside?.snapshot(out.workers === result.workers ? out : {...out, workers:result.workers, part:undefined})
      if(layoutFile.fits(out))saveMap(out)
      layoutFile.keep().catch(()=>{})
      webSide.check()
      const book=await answers.list()
      // Previews stay in the local panel. Check the current look after the last await.
      const detailed=panel?.id!=='web'&&input?.listLook==='detailed'&&prefs.view().prefs.listLook==='detailed'
      const reply=detailed&&promptsOn?fitAnswer({...out,lastSaid:service().lastSaid(out.chats)}):out
      return {...reply,answers:book,...(outside&&panel?.id!=='web'?{panelCommands:true}:{}),...(panel?.id==='web'?{}:{putOff:await putOff.list()})}
    }catch(err){
      outside?.snapshot(null)
      lastError=describe(err)
      console.warn(`Snapshot failed: ${lastError}`)
      return {error:true,...info()}
    }
  })
  // The layout's pictures, apart from the snapshot: the panel asks once per version of the file (panel-projects.js).
  handle('art',async()=>{await ready;const r=layoutFile.read();return {rev:r.view.rev,art:r.art}})
  // Cheap: the worker's last error, for the panel's loading screen.
  handle('status',async()=>{await ready;return info()})
  handle('messages',async(input,{signal})=>{
    await ready
    // Live: changes are pushed, so there is nothing to poll.
    if(live.mode!=='polling'){if(input?.now===true)await live.news();return {changed:false,live:true}}
    try{const r=await service().messages(signal);if(r?.changed)answers.settle();return fitAnswer(allowed(r))}
    catch(err){lastError=describe(err);console.warn(`Messages failed: ${lastError}`);return {error:true}}
  })
  // Hook for checking whether Orca keeps the plugin panel visible after a chat opens.
  function afterChatOpen(result){return result}
  handle('openChat',async(input,{signal})=>{
    await ready
    try{return afterChatOpen(await service().open(input?.token,signal))}catch{return {ok:false}}
  })
  handle('openItem',async(input,{panel}={})=>{
    await ready
    if(panel?.id==='web')return {ok:false,reason:'read_only'}
    try{
      const r=await service().openItem(input)
      if(r?.ok&&r?.copied===true&&input?.copy&&input?.task)await answers.noteOpened({bot:input.bot,number:Number(input.number),task:input.task,q:input.q,eventId:input.eventId,label:String(input.copy).split('\n')[0],copied:true})
      return r
    }catch{return {ok:false}}
  })
  handle('copyAnswer',async(input,{panel}={})=>{
    await ready
    if(panel?.id==='web')return {ok:false,reason:'read_only',copied:false}
    try{return await service().copyAnswer(input)}catch{return {ok:false,copied:false}}
  })
  handle('openWorker',async(input,{signal})=>{
    await ready
    try{return await service().openWorker(input,signal)}catch(err){console.warn('Open worker: '+(err?.detail?.code||err?.name||'error'));return {ok:false,why:'failed'}}
  })
  // 0.8.0: token usage by model and by bot, and Orca's rate-limit readings.
  // 0.9.1: force=true bypasses the 60 s cache and re-reads all local usage sources on demand.
  handle('usage',async(input,{panel}={})=>{
    await ready
    const known=await prefs.ready(),now=prefs.view().prefs.usage
    if(!known||now===null)return {missing:'unsure'}
    if(now==='off')return {missing:'off'}
    try{const u=await localUsage(4000,input?.force===true);return u?{...u,...usageRunner.localDetails(u,panel,prefs.view()),...(Array.isArray(u.providers)?{providers:u.providers.map(p=>p.reason?{...p,reason:reasonKey(p.reason)}:p)}:{}),via:'local'}:{missing:'unavailable'}}
    catch(err){console.warn('Usage failed:',err?.code||err?.name||'error');return {missing:'failed'}}
  })
  handle('usageBot',async(input,{panel,signal}={})=>{
    await ready
    const isWeb=panel?.id==='web'
    let startGen=0
    if(isWeb){
      webSide.check()
      if(!webSide.usageDetails||signal?.aborted)return {missing:'disabled'}
      startGen=webSide.usageDetailsGen
    }
    const known=await prefs.ready(),now=prefs.view().prefs.usage
    if(!known||now===null)return {missing:'unsure'}
    if(now!=='full')return {missing:now==='off'?'off':'limits'}
    const hasBotArg=!!input&&typeof input==='object'&&'bot' in input
    let bot=null
    if(hasBotArg&&input.bot!==null&&input.bot!==undefined){
      if(typeof input.bot!=='string'||!input.bot.length||input.bot.length>128||/[\p{Cc}]/u.test(input.bot))return {missing:'invalid'}
      bot=input.bot
    }
    const range=input?.range==='7d'?'7d':'24h'
    try{
      if(!usageRunner.last)await localUsage(4000,false)
      if(signal?.aborted)return {missing:'disabled'}
      const d=usageRunner.botDetail(bot,range,{includeTitles:!isWeb})
      const after=prefs.view()
      if(!after.known||after.prefs.usage!=='full')return {missing:after.prefs.usage==='off'?'off':after.prefs.usage==='limits'?'limits':'unsure'}
      if(isWeb){
        webSide.check()
        if(!webSide.usageDetails||webSide.usageDetailsGen!==startGen||signal?.aborted)return {missing:'disabled'}
      }
      return d||{missing:'unavailable'}
    }catch(err){console.warn('Usage bot detail failed:',err?.code||err?.name||'error');return {missing:'failed'}}
  })
  // The settings menu. Not in READ_REQUESTS: the browser view keeps its own look and cannot change what is read.
  handle('copyGuide',async()=>{if(!await guide)return {ok:false};try{return {ok:!!await defaultOpener.copy('Read ~/.config/bot-control/for-ai.md. Ask me what I want to change in Bot Control, then update only those settings and validate the result.')}}catch{return {ok:false}}})
  handle('prefs',async input=>{
    await ready;await prefs.ready()
    if(typeof input?.locale==='string')outside?.locale?.(input.locale)
    webSide.check();return prefsView()
  })
  handle('setPrefs',async input=>{const r=await prefs.set(input);if(r.ok)postLive({reload:true});else if(r.why==='changed')await prefs.ready();tellPrefs();return {...r,...prefsView()}})
  // 0.8.0: a decision option, sent to the item's bot. 0.10.4: through the answer book (createAnswerBook).
  handle('answer',async input=>{await ready;return answers.pick(input)})
  handle('answerUndo',async input=>{await ready;return answers.undo(input)})
  // Decisions put off (put-off.mjs): the list, or one change of it. Not in READ_REQUESTS. Nothing goes to Orca's items or to a bot.
  handle('putOff',async(input,{panel}={})=>{await ready;if(panel?.id==='web')return {ok:false};return input?.put||input?.drop?putOff.change(input):{ok:true,list:await putOff.list()}})
  handle('answers',async()=>{await ready;return answers.list()})
  // Which bot stands where on the open map (plans.mjs). The browser view may read them, not write them.
  // The choices first: on a new install they are the other key that proves the storage was read.
  const plans=createPlans({storage:orca.storage||{}})
  handle('plans',async()=>{await prefs.ready();return plans.list()})
  handle('keepPlan',async input=>{await prefs.ready();return plans.keep(input)})
  // The browser view: the worker's saved map for a page's first paint (what the panel gets from storage).
  handlers.saved=async()=>{try{await prefs.ready();return allowed((await orca.storage?.get?.('lastSnapshot'))??null)}catch{return null}}
  const planHooks=createPlanLayoutHooks({usageRunner,fileRules})
  const layoutWriter=createLayoutSide({orca,handle,named:ownerNamed,saveName:async(name,revision)=>{
    const r=await prefs.set({displayName:name,revision});tellPrefs();if(r.ok)postLive({reload:true});return {...r,ownerName}
  },dir:layoutDeps.dir,file:layoutFile,ready,service,beforeWrite:planHooks.beforeWrite,changed:async(asked,meta={})=>{
    prefs.ready().then(tellPrefs)
    postLive({reload:true})
    await planHooks.afterWrite(asked,meta)
    layoutFile.keep().catch(()=>{})
  }})
  handle('webState',async()=>{await ready;webSide.check();return webSide.opener.state()})
  handle('webOpen',async()=>{await ready;webSide.check();return webSide.opener.open()})
  if(orca.host?.call&&orca.commands?.register){
    outside=createOutside({orca,known:current.activityOwners,latest:current.activitySnapshot,panelMs:LOOKING_MS,
      openPanel:async signal=>{
        const env={...process.env};delete env.ORCA_ENVIRONMENT;delete env.ORCA_PAIRING_CODE
        await execute(binary,['plugin','open',ANSWER_FROM.slice('plugin:'.length),'--panel','bot-control'],{timeout:8000,signal,shell:false,env})
      },
      meta:ids=>{
        const known=new Map((service().entries()||[]).map(b=>[b.id,b]))
        const entries=ids.map(id=>known.get(id)||{id,name:id})
        const meta=classifyBots(entries,fileRules())
        for(const id of ids)if(!known.has(id)&&meta[id]?.name===id){
          meta[id].name=''
          if(meta[id].display===id)meta[id].display=''
          if(!fileRules().bots.some(b=>b.key===id))meta[id].project=''
        }
        return meta
      },
      limits:()=>usageRunner.outsideLimits,
      putOff
    })
    handle('panelCommand',async()=>outside.take())
    ready.then(updateOutside).catch(()=>{})
  }
  ready.then(webSide.check).catch(()=>{})
}
