// Token usage, read from the agents' own transcripts on this machine, and the
// rate limits Orca itself records. Nothing here calls a provider or the network.
// How much of it is read is the person's choice (prefs.js usage): 'full' is scan() and aggregate(), 'limits' is limitsOnly(),
// which opens no transcript and no database.
//
// Sources (all read-only, all local to the Orca that runs the bots):
//  - Claude Code transcripts: <CLAUDE_CONFIG_DIR>/projects/**/*.jsonl for every Orca Claude profile
//    (~/Library/Application Support/orca/claude-profiles/*/home) and the default ~/.claude. Each
//    assistant line has message.model and message.usage (input, output, cache write, cache read).
//    A message is written once per content block with the same id: counted once (the largest seen).
//  - Codex rollouts: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl: session_meta (thread id, cwd),
//    turn_context (model) and token_count events (last_token_usage per model call).
//  - Rate limits: Orca's own readings, orca-usage-readings.json (what its status bar shows):
//    series "<host>|<provider>|<account>|<window>" with points [epoch s, used %, resets at s].
//  - Who used it: Orca's agent-session-domain.db (Orca session -> provider session id),
//    orchestration.db dispatch_contexts (worker session -> dispatch) and bot-work.sqlite
//    (dispatch -> bot), plus the bots' own chats (chat id = Orca session id, from `bot chats`) and,
//    last, the transcript's cwd (~/.orca/bots/<bot> is that bot's home).
//
// Reading is incremental: per file, the byte offset read so far, so a refresh reads only what was
// appended. Files untouched for 8 days are skipped. The state is small (hour buckets per file) and
// is saved by the worker, so a restart does not read several GB again.
import { createHash } from 'node:crypto'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { AGY_QUOTA_TTL, antigravityDbs, canonicalizeGeminiModel, GEMINI_PLAN_SUFFIX, readAgyDb } from './usage-agy.mjs'
import { opencodeSig, readOpenCodeUsage } from './usage-opencode.mjs'
import { buildProviderViews, limitPool, sanitizeText } from './usage-agents.mjs'
import { defaultRoots, REMAINING_USAGE_FILE } from './paths.mjs'
import './state.js'

const { addMonthsInTz, dayStart: stateDayStart, timeZone: activeTimeZone, tzParts } = globalThis.BotState

// 0.9.6: remaining-usage snapshot written on each local usage refresh for other programs (a script that chooses a model by what is left, say).
// Lives in ~/.config/bot-control/, or where the layout file says (usage.remainingFile).
export { REMAINING_USAGE_FILE, defaultRoots }

export const MINUTE = 60000, HOUR = 3600000, DAY = 86400000
const STATE_VERSION = 2
const DB_SCHEMA = 4
// Calendar day boundary uses the active timezone (DST-safe via Intl).
// Rolling 24h/7d windows in aggregate() use UTC epoch ms directly.
export const dayStart = (ms, tz = activeTimeZone()) => stateDayStart(ms, tz)
export const hourStart = ms => Math.floor(ms / HOUR) * HOUR
export const minuteStart = ms => Math.floor(ms / MINUTE) * MINUTE
const KEEP_DAYS = 8
const CHUNK = 4 << 20, LONG = 2 << 20
const ORDER = { claude: 0, codex: 1, antigravity: 2 }
const WIN = { session: 0, 'gemini-5h': 0, weekly: 1, 'gemini-weekly': 1, fableWeekly: 2, monthly: 2, '3p-5h': 3, '3p-weekly': 4, 'gpt-5h': 5, 'gpt-weekly': 6 }

// ---- 0.8.5: the monthly API credit ----
// For somebody whose plan includes API credit: how much a month and since when stands in the layout file (layout.js
// usage.apiCredit); without it nothing is read here and there is no bar. The period runs from the time it was granted for
// one month to the same day and time; then it rolls to the next month. It does not carry over. It is
// spent through OpenCode's `anthropic` provider, so what is used is what OpenCode logged for that
// provider since the period started: session_message rows of its own database, data.cost (US dollars)
// where data.model.providerID is "anthropic". OpenCode prices the tokens at list price: an estimate, not
// the amount billed. Other providers (claude-agent: the plan itself, not this credit) are not counted.
// Read-only (no other table, no credentials); no API call.
// Where: Orca runs OpenCode workers with its own data account,
// <orca>/managed-data-accounts/opencode/<account id>/data/opencode/opencode.db, and with the "system"
// account OpenCode's own ~/.local/share/opencode/opencode.db. Every one that exists is read; a message
// in two of them (same session and message id) counts once.
export const CREDIT_PROVIDER = 'anthropic'
// The start of the period `n` months after the grant's, in the active timezone's wall time (DST-safe);
// a day the month does not have (the 31st in April) is that month's last day.
function creditMonth(grant, n, tz = activeTimeZone()) {
  return addMonthsInTz(grant, n, tz)
}
// The period `now` is in: {start, resetsAt}, resetsAt being when it expires (the next period's start).
export function creditPeriod(now, grant, tz = activeTimeZone()) {
  const a = tzParts(grant, tz), k = tzParts(now, tz)
  let n = (k.y - a.y) * 12 + k.mo - a.mo
  while (creditMonth(grant, n, tz) > now) n--
  while (creditMonth(grant, n + 1, tz) <= now) n++
  return { start: creditMonth(grant, n, tz), resetsAt: creditMonth(grant, n + 1, tz) }
}
// The OpenCode databases on this machine: Orca's managed accounts (not .pending-delete; a name that is no
// folder, accounts.json, gives a path that does not exist and is skipped), then the system one.
export function opencodeDbs(roots, list = readdirSync) {
  const out = []
  const managed = roots?.orca ? join(roots.orca, 'managed-data-accounts', 'opencode') : null
  if (managed) try { for (const id of list(managed).sort()) if (!String(id).startsWith('.')) out.push(join(managed, String(id), 'data', 'opencode', 'opencode.db')) } catch {}
  for (const p of [roots?.opencode].flat()) if (typeof p === 'string' && p) out.push(p)
  return [...new Set(out)]
}
// rows: [{session, id, provider, cost}] -> dollars spent on the credit, each message once.
export function creditUsed(rows) {
  const seen = new Set()
  let used = 0, calls = 0
  for (const r of rows || []) {
    if (!r || r.provider !== CREDIT_PROVIDER) continue
    const k = r.session != null || r.id != null ? r.session + '|' + r.id : null
    if (k) { if (seen.has(k)) continue; seen.add(k) }
    const c = Number(r.cost)
    if (Number.isFinite(c) && c > 0) used += c
    calls++
  }
  return { used, calls }
}
// credit: {monthlyUsd, since (ms)} of the layout file.
// {used, limit, start, resetsAt, calls, dbs, at} or null: no credit told, no OpenCode database here, or none could be
// read (the panel then shows no credit bar, and no error).
export function readCredit({ credit = null, paths, open, now = Date.now(), exists = existsSync } = {}) {
  if (!open || !(credit?.monthlyUsd > 0) || !Number.isFinite(credit.since)) return null
  const { start, resetsAt } = creditPeriod(now, credit.since)
  const rows = []
  let dbs = 0
  for (const path of paths || []) {
    if (!path || !exists(path)) continue
    let db
    try {
      db = open(path)
      rows.push(...db.prepare("SELECT session_id AS session, id, COALESCE(json_extract(data, '$.model.providerID'), json_extract(data, '$.providerID')) AS provider, json_extract(data, '$.cost') AS cost FROM session_message WHERE time_created >= ? AND time_created < ?").all(start, resetsAt))
      dbs++
    } catch {} finally { try { db?.close() } catch {} }
  }
  if (!dbs) return null
  return { ...creditUsed(rows), limit: credit.monthlyUsd, start, resetsAt, dbs, at: now }
}

// ---- parsing ----
// One Claude transcript line -> {ts, id, model, session, cwd, u: [input, output, cacheRead, cacheWrite]} or null.
export function claudeLine(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null
  let o
  try { o = JSON.parse(line) } catch { return null }
  const m = o?.message, u = m?.usage
  if (o?.type !== 'assistant' || !u || typeof m.model !== 'string' || m.model === '<synthetic>') return null
  const ts = Date.parse(o.timestamp)
  if (!Number.isFinite(ts)) return null
  const n = v => Number.isFinite(v) && v > 0 ? v : 0
  return { ts, id: String(m.id || o.requestId || o.uuid || ''), model: m.model, session: typeof o.sessionId === 'string' ? o.sessionId : null,
    cwd: typeof o.cwd === 'string' ? o.cwd : null, u: [n(u.input_tokens), n(u.output_tokens), n(u.cache_read_input_tokens), n(u.cache_creation_input_tokens)] }
}
// Codex lines change per-file state (thread, cwd, model, last total); token_count -> a usage record.
export function codexLine(line, st) {
  if (!(line.includes('"token_count"') || line.includes('"turn_context"') || line.includes('"session_meta"'))) return null
  let o
  try { o = JSON.parse(line) } catch { return null }
  const p = o?.payload
  if (o?.type === 'session_meta' && p) { st.session = String(p.id || p.session_id || '') || st.session; if (typeof p.cwd === 'string') st.cwd = p.cwd; return null }
  if (o?.type === 'turn_context' && p) { if (typeof p.model === 'string') st.model = p.model; if (typeof p.cwd === 'string') st.cwd ||= p.cwd; return null }
  if (o?.type !== 'event_msg' || p?.type !== 'token_count') return null
  if (!p.info) return null
  const total = Number(p.info.total_token_usage?.total_tokens) || 0
  // The same total again is the same call reported twice (a rate-limit refresh): not counted.
  if (total && total <= (st.total || 0)) return null
  st.total = total
  const l = p.info.last_token_usage || {}, n = v => Number.isFinite(v) && v > 0 ? v : 0
  const ts = Date.parse(o.timestamp)
  if (!Number.isFinite(ts)) return null
  const cached = n(l.cached_input_tokens)
  return { ts, model: st.model || 'codex (model not logged)', session: st.session || null, cwd: st.cwd || null,
    u: [Math.max(0, n(l.input_tokens) - cached), n(l.output_tokens), cached, n(l.cache_write_input_tokens)] }
}

// ---- incremental reading ----
// state: {files: {path: {kind, off, size, mt, session, cwd, model, total, ids: [[id, u]], h: {hourMs: {model: u}}}}}
const add = (a, b) => { for (let i = 0; i < 4; i++) a[i] += b[i]; return a }
function walk(dir, out, since, depth = 0, seenReal = new Set()) {
  let realDir
  try { realDir = realpathSync(dir) } catch { return }
  if (seenReal.has(realDir)) return
  seenReal.add(realDir)
  let list
  try { list = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of list) {
    const p = join(dir, e.name)
    if (e.isDirectory()) { if (depth < 5) walk(p, out, since, depth + 1, seenReal); continue }
    let s
    if (e.isSymbolicLink()) {
      try { s = statSync(p) } catch { continue }
      if (s.isDirectory()) { if (depth < 5) walk(p, out, since, depth + 1, seenReal); continue }
    }
    if (!e.name.endsWith('.jsonl')) continue
    if (!s) try { s = statSync(p) } catch { continue }
    if (s.mtimeMs < since) continue
    let rp
    try { rp = realpathSync(p) } catch { rp = p }
    if (seenReal.has(rp)) continue
    seenReal.add(rp)
    out.push([p, s])
  }
}
// Reads what was appended to one file since the last read. Returns the bytes read.
// Returns {read, more}: the bytes taken in, and whether the budget ended it before the file did.
export function readFile(path, kind, f, since, budget) {
  let fd
  try { fd = openSync(path, 'r') } catch { return { read: 0, more: false } }
  let read = 0, more = true
  try {
    const buf = Buffer.allocUnsafe(CHUNK)
    // Bytes, not text: a chunk may end inside a character. carry: the unfinished last line.
    let carry = null, skip = false
    while (read < budget) {
      const n = readSync(fd, buf, 0, CHUNK, f.off + read)
      if (n <= 0) { more = false; break }
      read += n
      let chunk = buf.subarray(0, n)
      // A line longer than LONG (an image or a file in a tool result) holds no usage: skipped whole.
      if (skip) { const i = chunk.indexOf(10); if (i < 0) continue; chunk = chunk.subarray(i + 1); skip = false }
      const data = carry ? Buffer.concat([carry, chunk]) : chunk
      const last = data.lastIndexOf(10)
      if (last < 0) { carry = Buffer.from(data); if (carry.length > LONG) { carry = null; skip = true } continue }
      carry = last + 1 < data.length ? Buffer.from(data.subarray(last + 1)) : null
      if (carry && carry.length > LONG) { carry = null; skip = true }
      for (const line of data.toString('utf8', 0, last).split('\n')) take(line, kind, f, since)
    }
    // An unfinished last line is read again next time (a skipped one is not).
    if (carry && !skip) read -= carry.length
  } finally { closeSync(fd) }
  f.off += read
  return { read, more }
}
function take(line, kind, f, since) {
  const r = kind === 'claude' ? claudeLine(line) : codexLine(line, f)
  if (!r || r.ts < since) return
  if (kind === 'claude') {
    f.session ||= r.session; f.cwd ||= r.cwd
    // One message, several lines: count its largest usage once.
    if (r.id) {
      const ids = f.ids ||= []
      const had = ids.find(x => x[0] === r.id)
      if (had) { const d = r.u.map((v, i) => Math.max(0, v - had[1][i])); had[1] = r.u.map((v, i) => Math.max(v, had[1][i])); r.u = d }
      else { ids.push([r.id, r.u.slice()]); if (ids.length > 64) ids.shift() }
    }
  }
  if (!r.u.some(Boolean)) return
  const h = f.h ||= {}, k = minuteStart(r.ts)
  const bucket = h[k] ||= {}
  add(bucket[r.model] ||= [0, 0, 0, 0], r.u)
}

function normalizeFileModels(f) {
  if (!f || typeof f !== 'object') return f
  if (f.h && typeof f.h === 'object') {
    const nh = {}
    for (const [k, byModel] of Object.entries(f.h)) {
      if (!byModel || typeof byModel !== 'object') continue
      const nb = {}
      for (const [rawMod, u] of Object.entries(byModel)) {
        if (!Array.isArray(u) || u.length < 4) continue
        const mod = canonicalizeGeminiModel(rawMod)
        add(nb[mod] ||= [0, 0, 0, 0], u)
      }
      nh[k] = nb
    }
    f.h = nh
  }
  if (f.providers && typeof f.providers === 'object') {
    const np = {}
    for (const [rawMod, prov] of Object.entries(f.providers)) {
      const mod = canonicalizeGeminiModel(rawMod)
      np[mod] ||= prov
    }
    f.providers = np
  }
  return f
}

export function createUsage({ roots = defaultRoots(), clock = Date.now, open = null, readLimits = path => JSON.parse(readFileSync(path, 'utf8')), agyQuotas = null, mayAskAgy = () => true, accounts = null, remainingFile = null, notes = {}, pluginVersion = null, geminiPlan = () => '', grokPlan = () => '', credit = () => null, customPlans = () => ({}), planBindings = null, askGemini = () => 'limits' } = {}) {
  let state = { v: STATE_VERSION, files: {} }, running = null, last = null, lastScan = 0
  let agyCache = { list: null, attemptedAt: 0, key: '', epoch: 0 }, agyInFlight = null, agyInFlightKey = '', agyInFlightEpoch = 0, agyGen = 0, stopped = false
  const stats = { bytes: 0, ms: 0, files: 0 }
  function syncAgyCache() {
    const hasAccounts = !!accounts
    const curKey = accounts?.agyKey ?? ''
    const curEpoch = accounts?.agyEpoch ?? 0
    const signedOut = !!accounts?.agySignedOut
    const mismatched = !!accounts?.agyMismatched
    const blocked = signedOut || mismatched || (hasAccounts && !curKey)
    if (blocked) {
      if (agyCache.list || agyCache.attemptedAt || agyCache.key || agyCache.epoch !== curEpoch || agyInFlight) {
        agyGen++
        agyCache = { list: null, attemptedAt: 0, key: '', epoch: curEpoch }
      }
      return { blocked: true, signedOut, curKey: '', curEpoch }
    }
    if (agyCache.key !== curKey || agyCache.epoch !== curEpoch) {
      agyGen++
      agyCache = { list: null, attemptedAt: 0, key: curKey, epoch: curEpoch }
    }
    return { blocked: false, signedOut: false, curKey, curEpoch }
  }
  async function refreshAgyQuotas() {
    const { blocked, curKey, curEpoch } = syncAgyCache()
    // Signed out, mismatched/switching, unattributed (empty agyKey), or turned off in settings:
    // clear cache, bump generation to reject late replies, and do not invoke agy.
    if (blocked || !mayAskAgy()) {
      agyGen++
      agyCache = { list: null, attemptedAt: 0, key: curKey, epoch: curEpoch }
      return null
    }
    if (typeof agyQuotas !== 'function') return agyCache.list
    const now = clock()
    if (agyCache.attemptedAt && now - agyCache.attemptedAt < AGY_QUOTA_TTL) return agyCache.list
    if (!agyInFlight || agyInFlightKey !== curKey || agyInFlightEpoch !== curEpoch) {
      const reqKey = curKey
      const reqEpoch = curEpoch
      const reqGen = ++agyGen
      const run = (async () => {
        try {
          const res = await agyQuotas(now)
          const list = Array.isArray(res) && res.length ? res : null
          const validNow = !stopped
            && !accounts?.agySignedOut
            && !accounts?.agyMismatched
            && (!accounts || !!(accounts.agyKey))
            && reqGen === agyGen
            && (accounts?.agyKey ?? '') === reqKey
            && (accounts?.agyEpoch ?? 0) === reqEpoch
          if (validNow) agyCache = { list, attemptedAt: now, key: reqKey, epoch: reqEpoch }
          return validNow ? list : null
        } catch {
          const validNow = !stopped
            && !accounts?.agySignedOut
            && !accounts?.agyMismatched
            && (!accounts || !!(accounts.agyKey))
            && reqGen === agyGen
            && (accounts?.agyKey ?? '') === reqKey
            && (accounts?.agyEpoch ?? 0) === reqEpoch
          if (validNow) agyCache = { list: null, attemptedAt: now, key: reqKey, epoch: reqEpoch }
          return null
        } finally { if (agyInFlight === run) { agyInFlight = null; agyInFlightKey = ''; agyInFlightEpoch = 0 } }
      })()
      agyInFlight = run
      agyInFlightKey = reqKey
      agyInFlightEpoch = reqEpoch
    }
    return agyInFlight
  }
  function load(saved) {
    if (saved && saved.v === STATE_VERSION && saved.files && typeof saved.files === 'object') {
      for (const f of Object.values(saved.files)) normalizeFileModels(f)
      state = saved
    }
  }
  // Reads what changed. budget: the most bytes read in one call (the first read of several GB is spread
  // over several calls so other requests are not held up).
  async function scan(budget = 400 << 20) {
    const t0 = Date.now(), now = clock(), since = now - KEEP_DAYS * DAY
    await accounts?.refresh()
    if (stopped) return { bytes: 0, done: true }
    const found = [], seenClaude = new Set(), seenCodex = new Set()
    for (const r of roots.claude) walk(r, found, since, 0, seenClaude)
    const claudeSet = new Set(found.map(([p]) => p))
    for (const r of roots.codex) walk(r, found, since, 0, seenCodex)
    // Scan newest files first so a cold scan reads the last 24h in the first slice.
    found.sort((a, b) => b[1].mtimeMs - a[1].mtimeMs)
    let bytes = 0, done = true
    const seen = new Set()
    for (const [p, s] of found) {
      if (stopped) return { bytes, done: true }
      seen.add(p)
      const kind = claudeSet.has(p) ? 'claude' : 'codex'
      let f = state.files[p]
      if (!f || s.size < f.off) f = state.files[p] = { kind, off: 0 }
      f.size = s.size; f.mt = s.mtimeMs
      if (f.off >= s.size) continue
      if (bytes >= budget) { done = false; continue }
      const r = readFile(p, kind, f, since, budget - bytes)
      bytes += r.read
      // A last line without its end (its program was stopped in the middle) is no more to read: it waits until the file grows.
      if (r.more && f.off < s.size) done = false
      await new Promise(r => setImmediate(r))
    }
    let dbFiles = 0
    if (open) {
      for (const db of antigravityDbs(roots)) {
        if (stopped) return { bytes, done: true }
        if (db.mt < since) continue
        seen.add(db.path)
        dbFiles++
        const prev = state.files[db.path]
        if (prev && prev.kind === 'antigravity' && prev.sig === db.sig && prev.schema === DB_SCHEMA) continue
        const res = readAgyDb(db.path, open, { since, fallbackMt: db.mt, hourStart: minuteStart })
        if (res) {
          state.files[db.path] = { kind: 'antigravity', schema: DB_SCHEMA, sig: db.sig, mt: db.mt, source: db.source, session: res.session, cwd: res.cwd, h: res.h, providers: res.providers }
        }
        await new Promise(r => setImmediate(r))
      }
      if (stopped) return { bytes, done: true }
      const ocPaths = opencodeDbs(roots)
      const ocSig = opencodeSig(ocPaths)
      if (ocSig) {
        if (state.opencodeSig === ocSig && state.opencodeSchema === DB_SCHEMA) {
          for (const [p, f] of Object.entries(state.files)) if (f.kind === 'opencode') { seen.add(p); dbFiles++ }
        } else {
          const oc = readOpenCodeUsage({ paths: ocPaths, open, since, hourStart: minuteStart })
          for (const s of oc.sessions) {
            const k = 'opencode:' + (s.session || 'unknown')
            seen.add(k)
            dbFiles++
            state.files[k] = { kind: 'opencode', session: s.session, cwd: s.cwd, h: s.h, providers: s.providers }
          }
          state.opencodeSig = ocSig
          state.opencodeSchema = DB_SCHEMA
        }
      } else {
        state.opencodeSig = ''
        state.opencodeSchema = DB_SCHEMA
      }
    }
    // Old files and old hours go.
    for (const p of Object.keys(state.files)) if (!seen.has(p)) delete state.files[p]
    for (const f of Object.values(state.files)) for (const k of Object.keys(f.h || {})) if (+k < since) delete f.h[k]
    await refreshAgyQuotas()
    stats.bytes += bytes; stats.ms += Date.now() - t0; stats.files = found.length + dbFiles
    lastScan = now
    return { bytes, done }
  }
  // Orca session -> provider session (Claude transcript name, Codex thread, ACP nativeId), dispatch -> bot.
  // Cached in memory by DB file stat signature (including -wal) so repeated botDetail calls do not re-open SQLite DBs.
  let linksCache = null
  const dbStatSig = () => {
    const names = ['agent-session-domain.db', 'orchestration.db', 'bot-work.sqlite']
    const parts = []
    for (const n of names) {
      for (const suf of ['', '-wal']) {
        const p = join(roots.orca, n + suf)
        try { const st = statSync(p); parts.push(n + suf + ':' + st.ino + ':' + st.size + ':' + st.mtimeMs) }
        catch { parts.push(n + suf + ':0') }
      }
    }
    return parts.join('|')
  }
  function links(includeMeta = false) {
    const out = { orcaOf: new Map(), dispatchOf: new Map(), parentDispatch: new Map(), creatorOf: new Map(), creatorByDispatch: new Map(), botOfDispatch: new Map(), byFolder: new Map(), dispatchMeta: new Map(), known: false }
    if (!open) return out
    const sig = dbStatSig()
    if (linksCache && linksCache.sig === sig && (!includeMeta || linksCache.includeMeta)) return linksCache.value
    const db = name => { const p = join(roots.orca, name); return existsSync(p) ? open(p) : null }
    let a, o, w
    try {
      a = db('agent-session-domain.db')
      for (const r of a?.prepare('SELECT session_id, record_json FROM agent_session_records').all() || []) {
        let j; try { j = JSON.parse(r.record_json) } catch { continue }
        for (const h of j?.providerHandleChain || []) {
          const id = h?.handle?.sessionId || h?.handle?.threadId || h?.handle?.id || h?.handle?.nativeId
          if (typeof id === 'string') out.orcaOf.set(id, String(r.session_id))
        }
      }
      o = db('orchestration.db')
      let dRows = []
      if (o) {
        try {
          dRows = o.prepare('SELECT id, task_id, status, assignee_orca_session_id, follow_up_of_dispatch_id, retry_of_dispatch_id, creator_dispatch_id, creator_orca_session_id FROM dispatch_contexts WHERE assignee_orca_session_id IS NOT NULL').all() || []
        } catch {
          try {
            dRows = o.prepare('SELECT id, assignee_orca_session_id, follow_up_of_dispatch_id, retry_of_dispatch_id, creator_dispatch_id, creator_orca_session_id FROM dispatch_contexts WHERE assignee_orca_session_id IS NOT NULL').all() || []
          } catch {
            try {
              dRows = o.prepare('SELECT id, assignee_orca_session_id, follow_up_of_dispatch_id, retry_of_dispatch_id, creator_orca_session_id FROM dispatch_contexts WHERE assignee_orca_session_id IS NOT NULL').all() || []
            } catch {
              dRows = o.prepare('SELECT id, assignee_orca_session_id FROM dispatch_contexts WHERE assignee_orca_session_id IS NOT NULL').all() || []
            }
          }
        }
      }
      const taskTitles = new Map()
      if (includeMeta && o) {
        try {
          // Only task titles/display names, never spec or message bodies.
          for (const t of o.prepare('SELECT id, task_title, display_name FROM tasks').all() || []) {
            const title = sanitizeText(t.task_title || t.display_name || '', 80)
            if (t.id && title) taskTitles.set(String(t.id), title)
          }
        } catch {}
      }
      for (const r of dRows) {
        const sid = String(r.assignee_orca_session_id), did = String(r.id)
        const list = out.dispatchOf.get(sid) || out.dispatchOf.set(sid, []).get(sid)
        list.push(did)
        const parent = r.follow_up_of_dispatch_id || r.retry_of_dispatch_id || r.creator_dispatch_id
        if (parent) out.parentDispatch.set(did, String(parent))
        if (r.creator_orca_session_id) {
          const csid = String(r.creator_orca_session_id)
          if (!out.creatorOf.has(sid)) out.creatorOf.set(sid, csid)
          if (!out.creatorByDispatch.has(did)) out.creatorByDispatch.set(did, csid)
        }
        if (includeMeta) {
          out.dispatchMeta.set(did, {
            title: r.task_id ? (taskTitles.get(String(r.task_id)) || '') : '',
            status: typeof r.status === 'string' ? r.status : '',
            creatorSession: r.creator_orca_session_id ? String(r.creator_orca_session_id) : ''
          })
        }
      }
      // A worker's folder: "<repo id>::<path>" -> its dispatches by start, for sessions Orca no longer lists.
      let wdRows = []
      if (o) {
        try {
          wdRows = o.prepare('SELECT dispatch_id, state, worktree_id, created_at FROM worker_dispatches WHERE worktree_id IS NOT NULL').all() || []
        } catch {
          try {
            wdRows = o.prepare('SELECT dispatch_id, worktree_id, created_at FROM worker_dispatches WHERE worktree_id IS NOT NULL').all() || []
          } catch {}
        }
      }
      for (const r of wdRows) {
        const did = String(r.dispatch_id)
        const path = String(r.worktree_id).split('::').pop(), at = Date.parse(String(r.created_at).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(r.created_at)) ? '' : 'Z'))
        if (path && Number.isFinite(at)) (out.byFolder.get(path) || out.byFolder.set(path, []).get(path)).push([at, did])
        if (includeMeta && typeof r.state === 'string' && r.state) {
          const prev = out.dispatchMeta.get(did) || { title: '', status: '', creatorSession: '' }
          if (!prev.status) prev.status = r.state
          out.dispatchMeta.set(did, prev)
        }
      }
      for (const l of out.byFolder.values()) l.sort((a, b) => a[0] - b[0])
      w = db('bot-work.sqlite')
      for (const r of w?.prepare('SELECT bot_id, dispatch_id FROM bot_work WHERE dispatch_id IS NOT NULL').all() || [])
        out.botOfDispatch.set(String(r.dispatch_id), String(r.bot_id))
      out.known = true
    } catch { out.known = false }
    finally { for (const d of [a, o, w]) try { d?.close() } catch {} }
    if (out.known) linksCache = { sig, includeMeta, value: out }
    return out
  }
  const providerOfModel = (model, f) => {
    if (model.endsWith(GEMINI_PLAN_SUFFIX)) return 'antigravity'
    if (f.providers?.[model]) return f.providers[model]
    if (/^gemini\b/i.test(model)) return 'antigravity'
    if (f.kind === 'codex') return 'codex'
    if (f.kind === 'antigravity') return 'antigravity'
    return 'claude'
  }
  // Agent grouping for the agent -> model view: Antigravity's models (and google-ai-plan) belong under
  // antigravity; OpenCode's own API/direct sessions belong under opencode.
  const agentOfModel = (model, f) => {
    if (model.endsWith(GEMINI_PLAN_SUFFIX)) return 'antigravity'
    if (f.kind === 'opencode') return f.providers?.[model] === 'antigravity' ? 'antigravity' : 'opencode'
    if (f.kind === 'codex') return 'codex'
    if (f.kind === 'antigravity') return 'antigravity'
    if (f.kind === 'claude') return 'claude'
    return providerOfModel(model, f)
  }
  const resolveSessionOwner = (f, path, L, ctx) => {
    const orca = f.session ? L.orcaOf.get(f.session) : null
    if (orca) {
      const chat = ctx.chatBot?.(orca)
      if (chat) return { bot: chat, how: 'chat', kind: 'chat', orca }
      for (const d0 of L.dispatchOf.get(orca) || []) {
        for (let d = d0, hop = 0; d && hop < 10; d = L.parentDispatch.get(d), hop++) {
          const b = L.botOfDispatch.get(d), bot = b ? ctx.botOfId?.(b) : null
          if (bot) return { bot, how: 'worker', kind: 'worker', orca, dispatchId: d0, rootDispatch: d, creatorSession: L.creatorByDispatch.get(d0) || L.creatorOf.get(orca) || null }
        }
      }
      const creator = L.creatorOf.get(orca), cb = creator ? ctx.chatBot?.(creator) : null
      if (cb) {
        const d0 = (L.dispatchOf.get(orca) || [])[0] || null
        return { bot: cb, how: 'worker', kind: 'worker', orca, dispatchId: d0, rootDispatch: d0, creatorSession: creator }
      }
    }
    const home = /\/\.orca\/bots\/([^/]+)/.exec(f.cwd || '')?.[1] || /-orca-bots-([a-z0-9_-]+)/i.exec(path || '')?.[1]
    const bot = home ? ctx.botOfHome?.(home) : null
    if (bot) return { bot, how: 'chat', kind: 'unmatched', orca: orca || null }
    // A worker Orca no longer lists: the dispatch that started in its folder last before it did.
    // Skipped for sessions Orca still lists and for local non-Orca Antigravity conversations.
    const list = !orca && f.source !== 'local' && f.cwd ? L.byFolder.get(f.cwd) : null
    if (list) {
      const keys = Object.keys(f.h || {}).map(Number)
      const first = keys.length ? Math.min(...keys) : Infinity
      const d = [...list].reverse().find(([at]) => at <= first + HOUR)
      const b = d ? L.botOfDispatch.get(d[1]) : null, wb = b ? ctx.botOfId?.(b) : null
      if (wb) return { bot: wb, how: 'worker', kind: 'worker', orca: null, dispatchId: d[1], rootDispatch: d[1], creatorSession: L.creatorByDispatch.get(d[1]) || null, estimated: true }
    }
    return { bot: null, how: orca ? 'orca' : 'none', kind: 'unmatched', orca: orca || null }
  }
  // ctx: {chatBot(orcaSessionId) -> bot|null, botOfId(botId) -> bot|null, botOfHome(slug) -> bot|null, runningByAgent?() -> {}}
  // 0.9.7: rolling windows ending now — Last 24h ([now - 24h, now], 24 hourly bars ending at the
  // current partial UTC clock hour) and Last 7 days ([now - 7*24h, now], 7 x 24h slices ending now).
  function aggregate(ctx = {}, { commit = true } = {}) {
    const now = clock(), from24h = now - DAY, from7d = now - 7 * DAY
    const curHour = hourStart(now), hour0 = curHour - 23 * HOUR
    const L = links(false)
    const models = new Map(), agents = new Map(), byAgent = new Map(), totals = { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }
    const tokenProviders = new Set()
    let mapped = 0, unmapped = 0, sessions = new Set()
    const fresh = u => u[0] + u[1] + u[3]
    for (const [path, f] of Object.entries(state.files)) {
      if (!f.h || !Object.keys(f.h).length) continue
      const w = resolveSessionOwner(f, path, L, ctx)
      if (f.session) sessions.add(f.session)
      if (w.bot) mapped++; else unmapped++
      const key = w.bot || '', ag = agents.get(key) || agents.set(key, { bot: w.bot, today: [0, 0, 0, 0], week: [0, 0, 0, 0], chat: 0, worker: 0, models: {}, byAgent: {} }).get(key)
      for (const [k, byModel] of Object.entries(f.h)) {
        const t = +k
        if (t < from7d || t > now) continue
        const d = Math.min(6, Math.floor((t - from7d) / DAY))
        const in24h = t >= from24h
        const hr = in24h ? Math.max(0, Math.min(23, Math.floor((t - hour0) / HOUR))) : -1
        for (const [rawModel, u] of Object.entries(byModel)) {
          const model = canonicalizeGeminiModel(rawModel)
          const prov = providerOfModel(model, f)
          const agKey = agentOfModel(model, f)
          if (fresh(u) > 0) tokenProviders.add(agKey)
          const m = models.get(model) || models.set(model, { id: model, provider: prov, hours: Array.from({ length: 24 }, () => [0, 0, 0, 0]), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]) }).get(model)
          add(m.days[d], u); add(totals.week, u); add(ag.week, u)
          const am = ag.models[model] ||= { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }
          add(am.week, u)
          const aba = ag.byAgent[agKey] ||= { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }
          add(aba.week, u)
          const agEntry = byAgent.get(agKey) || byAgent.set(agKey, { id: agKey, today: [0, 0, 0, 0], week: [0, 0, 0, 0], hours: Array.from({ length: 24 }, () => [0, 0, 0, 0]), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]), models: new Map() }).get(agKey)
          add(agEntry.week, u); add(agEntry.days[d], u)
          const agMod = agEntry.models.get(model) || agEntry.models.set(model, { id: model, today: [0, 0, 0, 0], week: [0, 0, 0, 0], hours: Array.from({ length: 24 }, () => [0, 0, 0, 0]), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]) }).get(model)
          add(agMod.week, u); add(agMod.days[d], u)
          const fr = fresh(u)
          if (w.how === 'worker') ag.worker += fr; else ag.chat += fr
          if (in24h) {
            add(m.hours[hr], u); add(totals.today, u); add(ag.today, u); add(am.today, u); add(aba.today, u)
            add(agEntry.today, u); add(agEntry.hours[hr], u); add(agMod.today, u); add(agMod.hours[hr], u)
          }
        }
      }
    }
    const creditVal = creditNow(now)
    const lp = limitsAndPlans(now, { tokenProviders, runningByAgent: ctx.runningByAgent?.() || {}, credit: creditVal })
    const byAgentOut = [...byAgent.values()]
      .filter(a => fresh(a.week) > 0)
      .map(a => ({
        id: a.id, today: a.today, week: a.week, hours: a.hours, days: a.days,
        models: [...a.models.values()].filter(m => fresh(m.week) > 0).sort((x, y) => fresh(y.week) - fresh(x.week))
      }))
      .sort((a, b) => fresh(b.week) - fresh(a.week))
    const out = {
      v: 1, at: now, rolling: true, from24h, hour0, from7d,
      today: from24h, day0: from7d, hourNow: 23,
      models: [...models.values()].sort((a, b) => fresh(b.days.reduce(add, [0, 0, 0, 0])) - fresh(a.days.reduce(add, [0, 0, 0, 0]))),
      byAgent: byAgentOut,
      agents: [...agents.values()].filter(a => fresh(a.week) > 0).sort((a, b) => fresh(b.week) - fresh(a.week)),
      totals, ...lp, credit: creditVal,
      sources: { files: Object.keys(state.files).length, claude: Object.values(state.files).filter(f => f.kind === 'claude').length,
        codex: Object.values(state.files).filter(f => f.kind === 'codex').length,
        antigravity: Object.values(state.files).filter(f => f.kind === 'antigravity').length,
        opencode: Object.values(state.files).filter(f => f.kind === 'opencode').length,
        sessions: sessions.size, mapped, unmapped, linked: L.known,
        readMs: stats.ms, readBytes: stats.bytes }
    }
    if (commit) last = out
    return out
  }
  // On-demand breakdown for one bot (never included in the regular usage payload).
  // Exact sum invariant: chats + workers + unmatched === bot total === bot's chart total.
  function botDetail(botKey, { range = '24h', ctx = {}, includeTitles = true } = {}) {
    const h24 = range !== '7d'
    const now = clock(), from24h = now - DAY, from7d = now - 7 * DAY
    const from = h24 ? from24h : from7d
    const curHour = hourStart(now), hour0 = curHour - 23 * HOUR
    const L = links(includeTitles)
    const fresh = u => u[0] + u[1] + u[3]
    const target = botKey === null || botKey === undefined ? null : String(botKey)
    const matchesTarget = ownerBot => {
      if (target === null) return ownerBot === null
      if (ownerBot === target) return true
      if (ownerBot && ctx.resolveBot) return ctx.resolveBot(ownerBot) === target
      return false
    }

    let grandTotal = 0, matchedAny = false
    const totals = [0, 0, 0, 0]
    const hours = Array.from({ length: 24 }, () => [0, 0, 0, 0])
    const days = Array.from({ length: 7 }, () => [0, 0, 0, 0])
    const byAgent = new Map()
    const byModel = new Map()
    const chatsMap = new Map()
    const workersMap = new Map()
    const unmatched = { tokens: 0, u: [0, 0, 0, 0], sessions: 0, agents: new Set(), models: new Map(), lastAt: 0 }

    const touchEntry = (entry, agKey, model, u, ts) => {
      add(entry.u, u)
      entry.tokens += fresh(u)
      entry.agents.add(agKey)
      entry.models.set(model, (entry.models.get(model) || 0) + fresh(u))
      if (ts > entry.lastAt) entry.lastAt = ts
    }

    for (const [path, f] of Object.entries(state.files)) {
      if (!f.h || !Object.keys(f.h).length) continue
      const w = resolveSessionOwner(f, path, L, ctx)
      const isMine = matchesTarget(w.bot)
      if (isMine) matchedAny = true
      let fileTokens = 0
      for (const [k, byMod] of Object.entries(f.h)) {
        const t = +k
        if (t < from || t > now) continue
        const d = Math.min(6, Math.floor((t - from7d) / DAY))
        const in24h = t >= from24h
        const hr = in24h ? Math.max(0, Math.min(23, Math.floor((t - hour0) / HOUR))) : -1
        for (const [rawModel, u] of Object.entries(byMod)) {
          const fr = fresh(u)
          if (!fr && !u[2]) continue
          grandTotal += fr
          if (!isMine) continue
          fileTokens += fr
          const model = canonicalizeGeminiModel(rawModel)
          const agKey = agentOfModel(model, f)
          add(totals, u)
          add(days[d], u)
          if (in24h) add(hours[hr], u)
          const agEntry = byAgent.get(agKey) || byAgent.set(agKey, { id: agKey, u: [0, 0, 0, 0], hours: Array.from({ length: 24 }, () => [0, 0, 0, 0]), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]), models: new Map() }).get(agKey)
          add(agEntry.u, u); add(agEntry.days[d], u)
          if (in24h) add(agEntry.hours[hr], u)
          const agMod = agEntry.models.get(model) || agEntry.models.set(model, { id: model, u: [0, 0, 0, 0], hours: Array.from({ length: 24 }, () => [0, 0, 0, 0]), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]) }).get(model)
          add(agMod.u, u); add(agMod.days[d], u)
          if (in24h) add(agMod.hours[hr], u)

          const modKey = agKey + '|' + model
          const modRow = byModel.get(modKey) || byModel.set(modKey, { id: model, agent: agKey, u: [0, 0, 0, 0], hasKinds: true }).get(modKey)
          add(modRow.u, u)

          if (target !== null && w.kind === 'chat' && w.orca) {
            let ce = chatsMap.get(w.orca)
            if (!ce) {
              const cm = ctx.chatMeta?.(w.orca) || null
              ce = {
                id: w.orca,
                title: cm ? (cm.home ? 'Home' : (sanitizeText(cm.title || '', 80) || 'Untitled chat')) : 'Deleted chat',
                home: !!cm?.home,
                deleted: !cm || !!cm.closed,
                token: cm && !cm.closed ? (cm.token || null) : null,
                u: [0, 0, 0, 0], tokens: 0, agents: new Set(), models: new Map(), lastAt: cm?.lastActivityAt || 0
              }
              chatsMap.set(w.orca, ce)
            }
            touchEntry(ce, agKey, model, u, t)
          } else if (target !== null && w.kind === 'worker') {
            const wKey = w.dispatchId || (w.orca ? 'session:' + w.orca : 'path:' + path)
            let we = workersMap.get(wKey)
            if (!we) {
              const wm = w.dispatchId ? (ctx.workerMeta?.(w.dispatchId) || null) : null
              const dm = w.dispatchId ? (L.dispatchMeta.get(w.dispatchId) || null) : null
              const cSid = wm?.creatorSession || w.creatorSession || dm?.creatorSession || null
              const cm = cSid ? (ctx.chatMeta?.(cSid) || null) : null
              const title = sanitizeText(wm?.title || dm?.title || '', 80) || 'Untitled worker'
              const rawSt = wm?.status || dm?.status || ''
              const status = rawSt === 'in_progress' || rawSt === 'running' || rawSt === 'ready' || rawSt === 'starting' ? 'In progress'
                : rawSt === 'completed' || rawSt === 'succeeded' ? 'Completed'
                : rawSt === 'failed' ? 'Failed'
                : rawSt === 'stopped' || rawSt === 'canceled' || rawSt === 'cancelled' ? 'Stopped'
                : rawSt === 'abandoned' ? 'Abandoned'
                : sanitizeText(rawSt, 30)
              we = {
                dispatchId: w.dispatchId || null,
                bot: wm?.bot || target,
                number: wm?.number || 0,
                title,
                status,
                startedByChat: cm ? (cm.home ? 'Home' : (sanitizeText(cm.title || '', 80) || 'Untitled chat')) : '',
                estimated: !!w.estimated,
                u: [0, 0, 0, 0], tokens: 0, agents: new Set(), models: new Map(), lastAt: 0
              }
              workersMap.set(wKey, we)
            }
            touchEntry(we, agKey, model, u, t)
          } else {
            touchEntry(unmatched, agKey, model, u, t)
          }
        }
      }
      if (isMine && fileTokens > 0 && !(target !== null && (w.kind === 'chat' && w.orca || w.kind === 'worker'))) {
        unmatched.sessions++
      }
    }

    if (target !== null && !matchedAny && ctx.hasBot && !ctx.hasBot(target)) return { missing: 'not_found' }

    const fmtModels = map => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([id, tokens]) => ({ id, tokens }))
    const chats = [...chatsMap.values()]
      .filter(c => c.tokens > 0)
      .map(c => ({
        title: c.title, home: c.home, deleted: c.deleted, token: c.token,
        agents: [...c.agents], models: fmtModels(c.models),
        tokens: c.tokens, u: c.u, lastAt: c.lastAt
      }))
      .sort((a, b) => b.tokens - a.tokens || b.lastAt - a.lastAt)
    const workers = [...workersMap.values()]
      .filter(w => w.tokens > 0)
      .map(w => ({
        dispatchId: w.dispatchId, bot: w.bot, number: w.number,
        title: w.title, status: w.status, startedByChat: w.startedByChat,
        estimated: w.estimated,
        agents: [...w.agents], models: fmtModels(w.models),
        tokens: w.tokens, u: w.u, lastAt: w.lastAt
      }))
      .sort((a, b) => b.tokens - a.tokens || b.lastAt - a.lastAt)
    const chatTotal = chats.reduce((s, c) => s + c.tokens, 0)
    const workerTotal = workers.reduce((s, w) => s + w.tokens, 0)
    const unmatchedTotal = unmatched.tokens
    const total = fresh(totals)
    const byAgentOut = [...byAgent.values()]
      .filter(a => fresh(a.u) > 0)
      .map(a => ({
        id: a.id, u: a.u, hours: a.hours, days: a.days,
        models: [...a.models.values()].filter(m => fresh(m.u) > 0).sort((x, y) => fresh(y.u) - fresh(x.u))
      }))
      .sort((a, b) => fresh(b.u) - fresh(a.u))
    const modelsOut = [...byModel.values()]
      .filter(m => fresh(m.u) > 0 || m.u[2] > 0)
      .map(m => ({ id: m.id, agent: m.agent, tokens: fresh(m.u), u: m.u, hasKinds: m.hasKinds }))
      .sort((a, b) => b.tokens - a.tokens)

    return {
      bot: target,
      range: h24 ? '24h' : '7d',
      at: now,
      from24h, hour0, from7d,
      total,
      grandTotal,
      share: grandTotal > 0 ? total / grandTotal : 0,
      split: { chat: chatTotal, worker: workerTotal, unmatched: unmatchedTotal },
      totals,
      hours,
      days,
      byAgent: byAgentOut,
      models: modelsOut,
      chats,
      workers,
      unmatched: unmatchedTotal > 0 ? {
        tokens: unmatchedTotal,
        u: unmatched.u,
        sessions: unmatched.sessions,
        agents: [...unmatched.agents],
        models: fmtModels(unmatched.models),
        lastAt: unmatched.lastAt
      } : null
    }
  }
  // For remaining-usage.json: the same answer with a credit the layout file told before.
  const withCredit = (u, credit) => ({ ...u, credit: readCredit({ credit, paths: opencodeDbs(roots), open, now: u.at ?? clock() }) })
  const creditNow = now => { const c = credit(); return c ? readCredit({ credit: c, paths: opencodeDbs(roots), open, now }) : null }
  // Only what is left of each limit: Orca's account list and its readings, and agy. Same shape as aggregate(), with no tokens.
  function recomputeLimits(ctx = {}) {
    if (stopped) return null
    const now = clock(), none = [0, 0, 0, 0]
    return last = { v: 1, at: now, only: 'limits', models: [], byAgent: [], agents: [], totals: { today: none, week: none }, ...limitsAndPlans(now, { runningByAgent: ctx.runningByAgent?.() || {} }), credit: null, sources: {} }
  }
  async function limitsOnly(ctx = {}) {
    await accounts?.refresh()
    if (!stopped) await refreshAgyQuotas()
    return recomputeLimits(ctx)
  }
  // Whose limits: Claude's and Codex's active account (src/usage-accounts.mjs); Gemini's are `agy usage`,
  // and when that is missing or fails, Orca's history of the active Antigravity account; plus all other
  // providers connected in `orca account list`.
  function limitsAndPlans(now, { tokenProviders = new Set(), runningByAgent = {}, credit = null } = {}) {
    let series = null
    try { series = readLimits(join(roots.orca, 'orca-usage-readings.json'))?.series } catch {}
    const plans = {}, list = []
    for (const p of ['claude', 'codex']) {
      const v = accounts?.view(p, series)
      if (!v) continue
      if (!accounts?.providerViews) list.push(...v.limits)
      if (v.plan !== undefined) plans[p] = v.plan
    }
    const { blocked } = syncAgyCache()
    const agy = new Map((blocked ? [] : accounts?.agyLimits(series) || []).map(l => [l.window, l]))
    for (const l of (!blocked && mayAskAgy() && agyCache.list) || []) if (l?.provider && l.window) agy.set(l.window, { ...l, stale: false })
    const agyList = [...agy.values()]
    const gem = blocked ? '' : geminiPlan()
    if (gem) plans.antigravity = gem
    const grokAuto = typeof grokPlan === 'function' ? (grokPlan() || '') : (grokPlan || '')
    const customMap = typeof customPlans === 'function' ? (customPlans() || {}) : (customPlans || {})
    const askGemMode = typeof askGemini === 'function' ? askGemini() : askGemini
    const pv = accounts?.providerViews
      ? accounts.providerViews({ series, agyLimits: agyList, geminiPlan: gem, grokPlan: grokAuto, credit, tokenProviders, runningByAgent, now, customPlans: customMap, planBindings, askGemini: askGemMode })
      : buildProviderViews({ parsed: {}, series, agyLimits: agyList, geminiPlan: gem, grokPlan: grokAuto, credit, tokenProviders, runningByAgent, now, accountsOk: true, customPlans: customMap, planBindings, askGemini: askGemMode })
    // Single source of truth across panel, web, flat list, status bar and remaining-usage.json.
    // `plans` holds verified automatic plans only (never user-configured fallback labels) so
    // remaining-usage.json and worker selection remain strictly tied to verified provider data.
    if (accounts?.providerViews) {
      for (const p of pv.providers) {
        if (p.id === 'claude' || p.id === 'codex') {
          if (Object.hasOwn(plans, p.id)) plans[p.id] = p.planSource === 'auto' ? p.plan : ''
        } else if (p.id === 'antigravity') {
          if (p.planSource === 'auto' && p.plan) plans.antigravity = p.plan
          else delete plans.antigravity
        } else if (p.planSource === 'auto' && p.plan) {
          plans[p.id] = p.plan
        }
        for (const l of p.limits || []) list.push(l)
      }
    } else {
      list.push(...agyList)
      const core = new Set(['claude', 'codex', 'antigravity'])
      for (const p of pv.providers) {
        if (core.has(p.id)) continue
        if (p.planSource === 'auto' && p.plan) plans[p.id] = p.plan
        for (const l of p.limits || []) list.push(l)
      }
    }
    // A reading whose window has reset since is not current.
    const limits = list.map(l => ({ ...l, pool: l.pool || limitPool(l.provider, l.window, l.label), stale: !!l.stale || !!(l.resetsAt && l.resetsAt <= now) || (l.at > 0 && now - l.at > 12 * HOUR) }))
      .sort((a, b) => (ORDER[a.provider] ?? 9) - (ORDER[b.provider] ?? 9) || (a.pool === 'extra' ? 1 : 0) - (b.pool === 'extra' ? 1 : 0) || (WIN[a.window] ?? 9) - (WIN[b.window] ?? 9) || a.window.localeCompare(b.window))
    return { limits, plans, providers: pv.providers, unconnected: pv.unconnected }
  }
  return {
    load, scan, aggregate, botDetail, limitsOnly, recomputeLimits, withCredit,
    // The choice changed: a running scan() ends before its next file. This reader is not used again.
    stop() { stopped = true; agyGen++; agyCache = { list: null, attemptedAt: 0, key: '', epoch: 0 }; last = null; linksCache = null },
    limits: now => limitsAndPlans(now).limits, refreshAgyQuotas,
    // Refreshes at most every `every` ms; concurrent callers share one refresh.
    async refresh(ctx, { every = 60000, budget } = {}) {
      if (last && clock() - lastScan < every) return last
      if (!running) running = (async () => {
        try {
          const r = await scan(budget)
          const out = aggregate(ctx)
          out.partial = !r.done
          if (remainingFile) {
            try { writeRemainingUsage(buildRemainingUsage(out, { version: pluginVersion, credit: credit(), notes }), remainingFile) } catch {}
          }
          return out
        } finally { running = null }
      })()
      return running
    },
    get last() { return last },
    get state() { return state },
    stats
  }
}

// ---- 0.9.6: remaining-usage JSON snapshot ----
const isoOrNull = ms => Number.isFinite(ms) ? new Date(ms).toISOString() : null
const roundUsd = v => Math.round(v * 1e4) / 1e4
const roundPct = v => Math.round(v * 100) / 100
function remainingSource(src) {
  if (typeof src !== 'string' || !src.trim()) return 'orca-usage-readings.json'
  const parts = [...new Set(src.split('+').map(s => s.trim()).filter(Boolean).map(s =>
    s === 'orca' ? 'orca-usage-readings.json' : s === 'agy' ? 'agy usage' : s
  ))]
  return parts.length ? parts.join('+') : 'orca-usage-readings.json'
}

function agyRemainingGroup(limits, w5h, wWk, fallbackNow) {
  const l5 = limits.find(l => l.provider === 'antigravity' && l.window === w5h) || null
  const lW = limits.find(l => l.provider === 'antigravity' && l.window === wWk) || null
  const fmt = l => ({
    remaining_percent: roundPct(l.left),
    resets_at: isoOrNull(l.resetsAt),
    not_started: !!l.notStarted,
    read_at: isoOrNull(l.at),
    source: l.source === 'agy' ? 'agy usage' : 'orca-usage-readings.json'
  })
  const present = [l5, lW].filter(Boolean)
  if (!present.length) {
    return {
      readable: false,
      five_hour: null,
      weekly: null,
      remaining_percent: null,
      read_at: isoOrNull(fallbackNow),
      source: 'agy usage'
    }
  }
  const times = present.map(l => l.at).filter(Number.isFinite)
  const sources = [...new Set(present.map(l => l.source === 'agy' ? 'agy usage' : 'orca-usage-readings.json'))]
  return {
    readable: true,
    five_hour: l5 ? fmt(l5) : null,
    weekly: lW ? fmt(lW) : null,
    remaining_percent: roundPct(Math.min(...present.map(l => l.left))),
    read_at: isoOrNull(times.length ? Math.min(...times) : fallbackNow),
    source: sources.length === 1 ? sources[0] : sources.join('+')
  }
}

function providerRemaining(limits, provider, plan, primaryWindows, fallbackNow) {
  const rows = limits.filter(l => l.provider === provider)
  if (!rows.length) {
    return {
      readable: false,
      plan: plan || null,
      windows: {},
      remaining_percent: null,
      read_at: isoOrNull(fallbackNow),
      source: 'orca-usage-readings.json'
    }
  }
  const windows = {}
  for (const l of rows) {
    windows[l.window] = {
      remaining_percent: roundPct(l.left),
      resets_at: isoOrNull(l.resetsAt),
      stale: !!l.stale,
      read_at: isoOrNull(l.at),
      source: remainingSource(l.source)
    }
  }
  const primary = rows.filter(l => primaryWindows.includes(l.window))
  const chosen = primary.length ? primary : rows
  const nonReset = chosen.filter(l => !l.resetsAt || l.resetsAt > fallbackNow)
  const active = nonReset.length ? nonReset : chosen
  const times = active.map(l => l.at).filter(Number.isFinite)
  const sources = [...new Set(active.map(l => remainingSource(l.source)))]
  return {
    readable: true,
    plan: plan || null,
    windows,
    remaining_percent: roundPct(Math.min(...active.map(l => l.left))),
    read_at: isoOrNull(times.length ? Math.min(...times) : fallbackNow),
    source: sources.length === 1 ? sources[0] : sources.join('+')
  }
}

// Builds the remaining-usage snapshot written on each local usage refresh. Every source carries its
// own ISO read_at timestamp and source name so a program that reads it can judge how fresh each is.
// credit and notes: the layout file's usage.apiCredit and usage.notes (a person's own lines, copied as they are).
export function buildRemainingUsage(agg, { now = agg?.at ?? Date.now(), version = null, credit = null, notes = {} } = {}) {
  const ts = Number.isFinite(now) ? now : Date.now()
  const limits = Array.isArray(agg?.limits) ? agg.limits : []
  const c = agg?.credit || null
  let claudeApiCredit
  if (c && Number.isFinite(c.used)) {
    const budget = Number.isFinite(c.limit) ? c.limit : credit?.monthlyUsd ?? 0
    const used = roundUsd(Math.max(0, c.used))
    claudeApiCredit = {
      readable: true,
      remaining_usd: roundUsd(Math.max(0, budget - used)),
      used_usd: used,
      budget_usd: budget,
      period_start: isoOrNull(c.start),
      expires_at: isoOrNull(c.resetsAt),
      read_at: isoOrNull(Number.isFinite(c.at) ? c.at : ts),
      source: 'opencode.db'
    }
  } else {
    const p = credit ? creditPeriod(ts, credit.since) : null
    claudeApiCredit = {
      readable: false,
      remaining_usd: null,
      used_usd: null,
      budget_usd: credit?.monthlyUsd ?? null,
      period_start: isoOrNull(p?.start),
      expires_at: isoOrNull(p?.resetsAt),
      read_at: isoOrNull(ts),
      source: 'opencode.db'
    }
  }
  return {
    version: 1,
    plugin_version: version || null,
    updated_at: isoOrNull(ts),
    sources: {
      claude_api_credit: claudeApiCredit,
      antigravity_gemini: agyRemainingGroup(limits, 'gemini-5h', 'gemini-weekly', ts),
      antigravity_claude_gpt: agyRemainingGroup(limits, '3p-5h', '3p-weekly', ts),
      ...Object.fromEntries(Object.entries(notes).map(([k, n]) => [k, { readable: false, ends: n.ends || null, note: n.note || null, read_at: isoOrNull(ts), source: 'static' }])),
      codex: providerRemaining(limits, 'codex', agg?.plans?.codex || null, ['session', 'weekly'], ts),
      claude_subscription: providerRemaining(limits, 'claude', agg?.plans?.claude || null, ['session', 'weekly'], ts)
    }
  }
}

// Atomically writes the remaining-usage snapshot as owner-only JSON (0600; a folder made for it gets 0700).
export function writeRemainingUsage(snapshot, file = REMAINING_USAGE_FILE) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`
  try {
    writeFileSync(tmp, JSON.stringify(snapshot, null, 2) + '\n', { mode: 0o600 })
    chmodSync(tmp, 0o600)
    renameSync(tmp, file)
  } catch (e) { rmSync(tmp, { force: true }); throw e } // nothing half written stays behind
  return file
}

// ---- 0.9.10: compact, compressed, chunked usage cache for Orca plugin storage ----
// Orca's storage:own enforces 262,144 bytes per value, 1,024 keys, and 5,242,880 bytes total
// (pretty-printed storage.json). The uncompressed state of a busy computer can be several times larger than one value may be.
// Packed, gzipped and in base64 it usually fits in one key, and is cut into chunks of 200 KiB if not, capped at 3 MiB total to
// leave headroom for lastSnapshot, uiState, and dispatches:local.
export const USAGE_VALUE_LIMIT = 262144
export const USAGE_CHUNK_BYTES = 200 * 1024
export const USAGE_TOTAL_BUDGET = 3 * 1024 * 1024
const USAGE_CACHE_FMT = 'gz-v1'
const IDS_KEEP_WINDOW = 6 * HOUR
const KIND_TO_CODE = { claude: 0, codex: 1, antigravity: 2, opencode: 3 }
const CODE_TO_KIND = ['claude', 'codex', 'antigravity', 'opencode']

export function packUsageState(st, now = Date.now()) {
  const models = [], modelIdx = new Map()
  const mid = m => {
    let i = modelIdx.get(m)
    if (i == null) { i = models.length; modelIdx.set(m, i); models.push(m) }
    return i
  }
  const dirs = [], dirIdx = new Map()
  const did = d => {
    let i = dirIdx.get(d)
    if (i == null) { i = dirs.length; dirIdx.set(d, i); dirs.push(d) }
    return i
  }
  let minMin = Infinity
  for (const f of Object.values(st?.files || {})) {
    for (const k of Object.keys(f?.h || {})) {
      const m = Math.floor(+k / MINUTE)
      if (Number.isFinite(m) && m < minMin) minMin = m
    }
  }
  if (!Number.isFinite(minMin)) minMin = 0

  const files = []
  for (const [p, f] of Object.entries(st?.files || {})) {
    if (!f || typeof f !== 'object') continue
    const kc = KIND_TO_CODE[f.kind]
    if (kc == null) continue
    const slash = p.lastIndexOf('/')
    const dir = slash >= 0 ? p.slice(0, slash + 1) : ''
    const base = slash >= 0 ? p.slice(slash + 1) : p
    const hFlat = []
    let prevM = minMin
    const ks = Object.keys(f.h || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
    for (const k of ks) {
      const m = Math.floor(k / MINUTE)
      for (const [mod, u] of Object.entries(f.h[k] || {})) {
        if (!Array.isArray(u) || u.length < 4) continue
        hFlat.push(m - prevM, mid(mod), u[0] || 0, u[1] || 0, u[2] || 0, u[3] || 0)
        prevM = m
      }
    }
    const prov = f.providers && typeof f.providers === 'object'
      ? Object.fromEntries(Object.entries(f.providers).map(([m, pr]) => [mid(m), pr]))
      : 0
    // Streaming chunk dedup IDs are only needed for Claude transcripts modified recently.
    const keepIds = f.kind === 'claude' && Array.isArray(f.ids) && f.ids.length && (!f.mt || now - f.mt < IDS_KEEP_WINDOW)
    const ids = keepIds ? f.ids.slice(-8) : 0
    const sess = f.session
      ? (f.session + '.jsonl' === base ? 1 : ('opencode:' + f.session === p ? 2 : f.session))
      : 0
    files.push([
      did(dir), base, kc, f.off || 0, f.size || 0, f.mt || 0,
      sess, f.cwd ? did(f.cwd) : -1,
      f.model ? mid(f.model) : -1, f.total || 0,
      '', 0, // were Codex's plan and its time (until 0.15.5); the places stay so a saved cache still reads
      f.sig || '', f.schema || 0, f.source || '',
      prov, ids, hFlat
    ])
  }
  return {
    v: st?.v ?? STATE_VERSION,
    opencodeSig: st?.opencodeSig || '',
    opencodeSchema: st?.opencodeSchema || 0,
    minMin, models, dirs, files
  }
}

export function unpackUsageState(packed) {
  if (!packed || typeof packed !== 'object' || packed.v !== STATE_VERSION || !Array.isArray(packed.files)) return null
  const { v, opencodeSig, opencodeSchema, minMin = 0, models = [], dirs = [], files: rows } = packed
  if (!Array.isArray(models) || !Array.isArray(dirs)) return null
  const files = {}
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 18) continue
    const [di, base, kc, off, size, mt, sess, ci, mi, total, , , sig, schema, source, prov, ids, hFlat] = r
    const kind = CODE_TO_KIND[kc]
    if (!kind || typeof base !== 'string') continue
    const dir = typeof dirs[di] === 'string' ? dirs[di] : ''
    const p = dir + base
    const f = { kind }
    if (off || kind === 'claude' || kind === 'codex') f.off = Number(off) || 0
    if (size) f.size = Number(size) || 0
    if (mt) f.mt = Number(mt) || 0
    if (sess === 1) f.session = base.endsWith('.jsonl') ? base.slice(0, -6) : base
    else if (sess === 2) f.session = p.startsWith('opencode:') ? p.slice(9) : p
    else if (typeof sess === 'string' && sess) f.session = sess
    if (ci >= 0 && typeof dirs[ci] === 'string') f.cwd = dirs[ci]
    if (mi >= 0 && typeof models[mi] === 'string') f.model = models[mi]
    if (total) f.total = Number(total) || 0
    if (typeof sig === 'string' && sig) f.sig = sig
    if (schema) f.schema = Number(schema) || 0
    if (typeof source === 'string' && source) f.source = source
    if (prov && typeof prov === 'object') {
      f.providers = Object.fromEntries(Object.entries(prov).map(([k, pr]) => [models[+k], pr]).filter(([m]) => typeof m === 'string' && m))
    }
    if (Array.isArray(ids) && ids.length) f.ids = ids
    if (Array.isArray(hFlat) && hFlat.length) {
      const h = {}
      let m = Number(minMin) || 0
      for (let i = 0; i + 5 < hFlat.length; i += 6) {
        m += Number(hFlat[i]) || 0
        const k = m * MINUTE
        const mod = models[hFlat[i + 1]]
        if (typeof mod !== 'string' || !mod) continue
        ;(h[k] ||= {})[mod] = [Number(hFlat[i + 2]) || 0, Number(hFlat[i + 3]) || 0, Number(hFlat[i + 4]) || 0, Number(hFlat[i + 5]) || 0]
      }
      f.h = h
    }
    files[p] = f
  }
  const out = { v, files }
  if (typeof opencodeSig === 'string' && (opencodeSig || opencodeSchema)) out.opencodeSig = opencodeSig
  if (opencodeSchema) out.opencodeSchema = Number(opencodeSchema) || 0
  return out
}

const chunkKey = (key, i) => `${key}:${i}`
const hashPayload = s => createHash('sha256').update(s).digest('hex').slice(0, 16)

async function cleanupExtraChunks(storage, key, keepCount) {
  if (!storage?.delete || !storage?.keys) return
  let allKeys
  try { allKeys = await storage.keys() } catch { return }
  if (!Array.isArray(allKeys)) return
  const prefix = key + ':'
  for (const k of allKeys) {
    if (typeof k !== 'string' || !k.startsWith(prefix)) continue
    const n = Number(k.slice(prefix.length))
    if (Number.isInteger(n) && n >= keepCount) {
      try { await storage.delete(k) } catch {}
    }
  }
}

// Takes away everything stored under the key: the parts first, whatever the head says of them.
export async function dropUsageCache(storage, { key = 'usage:v1' } = {}) {
  if (!storage?.delete) return
  await cleanupExtraChunks(storage, key, 0)
  if (!storage.keys) { const n = (await storage.get(key))?.chunks; for (let i = 0; i < (Number.isInteger(n) ? Math.min(n, 64) : 0); i++) await storage.delete(chunkKey(key, i)) }
  await storage.delete(key)
}

// wanted(): asked before each write; false (the choice changed meanwhile) stores nothing more.
export async function saveUsageCache(storage, st, { key = 'usage:v1', now = Date.now(), chunkBytes = USAGE_CHUNK_BYTES, maxBytes = USAGE_TOTAL_BUDGET, wanted = () => true } = {}) {
  if (!storage?.set) throw Error('storage unavailable')
  const packed = packUsageState(st, now)
  const files = packed.files.length
  const b64 = gzipSync(Buffer.from(JSON.stringify(packed), 'utf8'), { level: 6 }).toString('base64')
  if (b64.length > maxBytes) {
    throw Error(`usage cache exceeds ${maxBytes}-byte budget (${b64.length} bytes)`)
  }
  const inline = { fmt: USAGE_CACHE_FMT, v: STATE_VERSION, savedAt: now, files, data: b64 }
  if (!wanted()) return null
  if (Buffer.byteLength(JSON.stringify(inline), 'utf8') <= chunkBytes) {
    await storage.set(key, inline)
    await cleanupExtraChunks(storage, key, 0)
    return { files, chunks: 1, inline: true, bytes: b64.length, savedAt: now }
  }
  const chunks = []
  for (let i = 0; i < b64.length; i += chunkBytes) chunks.push(b64.slice(i, i + chunkBytes))
  const sha = hashPayload(b64)
  for (let i = 0; i < chunks.length; i++) {
    if (!wanted()) return null
    await storage.set(chunkKey(key, i), chunks[i])
  }
  if (!wanted()) return null
  await storage.set(key, { fmt: USAGE_CACHE_FMT, v: STATE_VERSION, savedAt: now, files, chunks: chunks.length, sha })
  await cleanupExtraChunks(storage, key, chunks.length)
  return { files, chunks: chunks.length, inline: false, bytes: b64.length, savedAt: now }
}

export async function loadUsageCache(storage, { key = 'usage:v1' } = {}) {
  if (!storage?.get) return null
  let raw
  try { raw = await storage.get(key) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  if (raw.fmt !== USAGE_CACHE_FMT || raw.v !== STATE_VERSION) return null
  let b64 = null, chunks = 1
  if (typeof raw.data === 'string') {
    b64 = raw.data
  } else if (Number.isInteger(raw.chunks) && raw.chunks > 0 && raw.chunks <= 64) {
    chunks = raw.chunks
    const parts = []
    for (let i = 0; i < chunks; i++) {
      let part
      try { part = await storage.get(chunkKey(key, i)) } catch { return null }
      if (typeof part !== 'string') return null
      parts.push(part)
    }
    b64 = parts.join('')
    if (typeof raw.sha === 'string' && raw.sha && hashPayload(b64) !== raw.sha) return null
  } else {
    return null
  }
  try {
    const packed = JSON.parse(gunzipSync(Buffer.from(b64, 'base64')).toString('utf8'))
    const state = unpackUsageState(packed)
    if (!state) return null
    return { state, files: Object.keys(state.files).length, savedAt: Number(raw.savedAt) || null, chunks, bytes: b64.length }
  } catch {
    return null
  }
}

export function formatUsageCacheAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'age unknown'
  if (ms < 5000) return 'just now'
  if (ms < MINUTE) return `${Math.round(ms / 1000)}s ago`
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m ago`
  if (ms < DAY) return `${Math.round(ms / HOUR)}h ago`
  return `${Math.round(ms / DAY)}d ago`
}
