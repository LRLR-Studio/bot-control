// Antigravity (Gemini) usage: reads Orca's per-session SQLite conversation databases
// (<orca>/agy-sessions/<session>/conversations/<id>.db) and optional local Antigravity conversation
// directories, read-only. Never reads credential files.
//
// Protobuf schema (decoded from wire format with no dependencies):
//  - gen_metadata.data -> exa.cortex_pb.CortexStepGeneratorMetadata
//      #1 chat_model (ChatModelMetadata):
//         #4  usage (ModelUsageStats): #2 input_tokens, #3 output_tokens, #4 cache_write_tokens,
//             #5 cache_read_tokens, #9 thinking_output_tokens, #10 response_output_tokens
//             (output_tokens already equals thinking_output_tokens + response_output_tokens)
//         #9  chat_start_metadata (#4 created_at Timestamp)
//         #19 response_model (string, e.g. "gemini-4-neon")
//         #20 custom_metadata (map<string,string>: cascade_id, root_cascade_id, last_step_index)
//         #21 model_display_name (string, e.g. "Gemini 4 Neon (High)")
//         #22 response_model_full (string)
//      #2 step_indices (repeated uint32, packed or unpacked)
//      #4 execution_id (string)
//  - steps.metadata -> exa.cortex_pb.CortexStepMetadata (#1 created_at, #32 started_at, #7/#8 end)
//  - trajectory_metadata_blob.data -> exa.cortex_pb.CortexTrajectoryMetadata
//      #1 workspaces (#1 workspace_folder_absolute_uri, #2 git_root_absolute_uri)
//      #2 created_at (Timestamp), #5 parent_conversation_id, #6 root_conversation_id, #7 workspace_uris
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { AGY_BIN } from './paths.mjs'
import { canonicalAgyPoolGroup } from './usage-agents.mjs'

const execute = promisify(execFile)
export { AGY_BIN }
export const AGY_QUOTA_TTL = 5 * 60 * 1000
const AGY_WIN_ORDER = { 'gemini-5h': 0, 'gemini-weekly': 1, '3p-5h': 2, '3p-weekly': 3, 'gpt-5h': 4, 'gpt-weekly': 5 }
const AGY_GPT_RE = /(?:^|[^a-z0-9])gpt(?:[-_.\s]?(?:oss|\d+[a-z0-9.]*)?)?(?:[^a-z0-9]|$)/i

// 0.9.5: parses tab-separated `agy usage` output defensively into limit records matching
// orca-usage-readings.json's shape (provider: 'antigravity', windows: gemini-5h, gemini-weekly,
// 3p-5h, 3p-weekly, and dedicated gpt-5h, gpt-weekly when present). Emits ONLY trusted canonical
// pool names (never raw emails, paths, identifiers, or arbitrary strings) and proves GPT pool
// membership (dedicated vs shared vs null) from real input only.
// Unknown lines, headers, and malformed rows are ignored without crashing.
export function parseAgyUsage(stdout, now = Date.now()) {
  if (typeof stdout !== 'string' || !stdout.trim()) return []
  const byWindow = new Map()
  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine || !rawLine.includes('\t')) continue
    const cols = rawLine.split('\t')
    if (cols.length < 3) continue
    const rawGroup = cols[0]
    const group = canonicalAgyPoolGroup(rawGroup)
    const metric = cols[1].trim()
    const pctStr = cols[2].trim()
    const resetStr = (cols[3] || '').trim()
    let prefix = '', poolGroup = '', gptPool = undefined
    if (group === 'Gemini Models') {
      prefix = 'gemini'
    } else if (group === 'Claude and GPT models' || group === 'Third-party and GPT models') {
      prefix = '3p'
      poolGroup = group
      gptPool = 'shared'
    } else if (group === 'GPT' || group === 'GPT models' || group === 'GPT-OSS') {
      prefix = 'gpt'
      poolGroup = group
      gptPool = 'dedicated'
    } else if (group === 'Claude models' || group === 'Third-party models') {
      prefix = '3p'
      poolGroup = group
      gptPool = null
    } else if (AGY_GPT_RE.test(rawGroup) && /\bclaude\b|\b3p\b|third[- ]?party|\bother\b|\banthropic\b|&|\band\b|\/|\+|,/i.test(rawGroup)) {
      // Unrecognized shared partner with GPT: never echo arbitrary/sensitive partner names and
      // never claim a proven shared GPT pool without a trusted canonical pool name.
      prefix = '3p'
      poolGroup = ''
      gptPool = null
    } else {
      continue
    }
    let suffix = '', minutes = null
    if (/five\s*hour|\b5\s*h(?:our)?\b/i.test(metric)) { suffix = '5h'; minutes = 300 }
    else if (/weekly|\b7\s*d(?:ay)?\b/i.test(metric)) { suffix = 'weekly'; minutes = 10080 }
    else continue
    const pm = /^(\d+(?:\.\d+)?)%$/.exec(pctStr)
    if (!pm) continue
    const pct = Number(pm[1])
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) continue
    const isUsed = /\bused\b/i.test(metric) && !/\b(?:remaining|left)\b/i.test(metric)
    const left = isUsed ? Math.max(0, Math.min(100, 100 - pct)) : pct
    const used = Math.max(0, Math.min(100, 100 - left))
    let resetsAt = null, notStarted = false
    if (!resetStr) {
      notStarted = true
    } else {
      const ts = Date.parse(resetStr)
      if (Number.isFinite(ts)) resetsAt = ts
    }
    const window = `${prefix}-${suffix}`
    byWindow.set(window, {
      provider: 'antigravity',
      window,
      ...(poolGroup ? { poolGroup } : {}),
      ...(gptPool !== undefined ? { gptPool } : {}),
      minutes,
      used,
      left,
      resetsAt,
      ...(notStarted ? { notStarted: true } : {}),
      at: now,
      stale: !!(resetsAt && resetsAt < now),
      source: 'agy'
    })
  }
  return [...byWindow.values()].sort((a, b) => (AGY_WIN_ORDER[a.window] ?? 9) - (AGY_WIN_ORDER[b.window] ?? 9))
}

// Runs `agy usage` with execFile (no shell, timeout). Never reads credential or config files.
// Returns parsed quota records or null when agy is missing, fails, or prints no usable rows.
export async function readAgyQuotas({ bin = AGY_BIN, now = Date.now(), timeout = 10000, exec = execute, exists = existsSync } = {}) {
  if (typeof bin !== 'string' || !bin || !exists(bin)) return null
  try {
    const res = await exec(bin, ['usage'], { timeout, maxBuffer: 1024 * 1024, shell: false })
    const stdout = typeof res === 'string' ? res : String(res?.stdout || '')
    const list = parseAgyUsage(stdout, now)
    return list.length ? list : null
  } catch {
    return null
  }
}

const HOUR = 3600000
const defaultHourStart = ms => Math.floor(ms / HOUR) * HOUR

// ---- protobuf wire decoder (no dependencies) ----
export function readVarint(buf, i) {
  let val = 0n, shift = 0n
  while (i < buf.length) {
    const b = buf[i++]
    val |= BigInt(b & 0x7f) << shift
    if ((b & 0x80) === 0) return [val, i]
    shift += 7n
    if (shift > 63n) return null
  }
  return null
}

export function iterFields(buf, fn) {
  if (!buf || !buf.length) return
  const b = buf instanceof Uint8Array ? buf : Buffer.from(buf)
  let i = 0
  while (i < b.length) {
    const k = readVarint(b, i)
    if (!k) return
    const key = k[0]; i = k[1]
    const field = Number(key >> 3n), wire = Number(key & 7n)
    if (field <= 0) return
    if (wire === 0) {
      const v = readVarint(b, i)
      if (!v) return
      i = v[1]
      fn(field, wire, v[0])
    } else if (wire === 1) {
      if (i + 8 > b.length) return
      fn(field, wire, b.subarray(i, i + 8))
      i += 8
    } else if (wire === 2) {
      const l = readVarint(b, i)
      if (!l) return
      const n = Number(l[0]); i = l[1]
      if (!Number.isSafeInteger(n) || n < 0 || i + n > b.length) return
      fn(field, wire, b.subarray(i, i + n))
      i += n
    } else if (wire === 5) {
      if (i + 4 > b.length) return
      fn(field, wire, b.subarray(i, i + 4))
      i += 4
    } else {
      return
    }
  }
}

const toUtf8 = u8 => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('utf8')
const safeNum = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0 }

// google.protobuf.Timestamp (#1 seconds, #2 nanos) -> epoch ms, or null.
export function decodeTimestamp(buf) {
  let sec = 0, ns = 0
  iterFields(buf, (f, w, v) => {
    if (w !== 0) return
    if (f === 1) sec = Number(v)
    else if (f === 2) ns = Number(v)
  })
  return Number.isFinite(sec) && sec > 1e9 ? sec * 1000 + Math.floor(Math.max(0, ns) / 1e6) : null
}

// CortexStepMetadata -> epoch ms from created_at (#1), fallback started_at (#32) / finished (#7, #8).
export function decodeStepTimestamp(buf) {
  let created = null, fallback = null
  iterFields(buf, (f, w, v) => {
    if (w !== 2) return
    if (f === 1 && created == null) created = decodeTimestamp(v)
    else if ((f === 32 || f === 7 || f === 8) && fallback == null) fallback = decodeTimestamp(v)
  })
  return created ?? fallback
}

function fileUriToPath(uri) {
  if (typeof uri !== 'string' || !uri) return null
  if (uri.startsWith('file://')) {
    try { return decodeURIComponent(uri.slice(7)) } catch { return uri.slice(7) }
  }
  return uri.startsWith('/') ? uri : null
}

// CortexTrajectoryMetadata -> { createdAt, cwd, rootConversationId, parentConversationId, workspaces }.
export function decodeTrajectoryMeta(buf) {
  let createdAt = null, parentConversationId = null, rootConversationId = null
  const workspaces = []
  const pushUri = raw => {
    const p = fileUriToPath(raw)
    if (p && !workspaces.includes(p)) workspaces.push(p)
  }
  iterFields(buf, (f, w, v) => {
    if (w !== 2) return
    if (f === 2 && createdAt == null) createdAt = decodeTimestamp(v)
    else if (f === 5) parentConversationId = toUtf8(v) || parentConversationId
    else if (f === 6) rootConversationId = toUtf8(v) || rootConversationId
    else if (f === 7) pushUri(toUtf8(v))
    else if (f === 1) {
      iterFields(v, (wf, ww, wv) => {
        if (ww === 2 && (wf === 1 || wf === 2)) pushUri(toUtf8(wv))
      })
    }
  })
  // Orca attaches chat-scratch/<session> alongside the real repo workspace; prefer the real repo.
  const cwd = workspaces.find(p => !/\/orca\/chat-scratch\//.test(p)) || workspaces[0] || null
  return { createdAt, cwd, rootConversationId, parentConversationId, workspaces }
}

// Suffix for non-Gemini models (e.g. Claude, GPT) used through the Gemini plan (Antigravity or
// OpenCode google-ai-plan), keeping them distinct from the Claude and Codex plans' own totals while showing
// their own model name ("Opus 5.5 via Gemini plan") under Gemini.
export const GEMINI_PLAN_SUFFIX = '@gemini-plan'

// Infers the model's AI family from a raw or formatted model id (independent of billing route).
export function inferModelFamily(model) {
  const s = String(model || '').trim()
  if (!s) return null
  if (/(?:^|[/:])gemini(?:[-_.\s]|$)/i.test(s) || /^(?:gemini|orchestrator)\b/i.test(s)) return 'gemini'
  if (/(?:^|[/:])(?:claude[-_]|(?:opus|sonnet|haiku|fable)(?:[-_.\s\d]|$))/i.test(s) || /^(?:claude\s|opus\s|sonnet\s|haiku\s|fable\s)/i.test(s)) return 'claude'
  if (/(?:^|[/:])(?:gpt(?:[-_.\s\d]|$)|codex|o\d+(?:[-_.]|$))/i.test(s) || /^gpt(?:[-_.\s\d]|$)/i.test(s)) return 'openai'
  return null
}

// Known Gemini 4 element codenames whose Antigravity display names dropped "4" (e.g. "Gemini Neon (High)")
// or whose CLI alias omits "4" (e.g. "gemini-helium" for "gemini-4-helium").
const GEMINI_4_CODENAME = /^(neon|hydrogen|helium|carbon)$/i
const AGY_EFFORT_ID_RE = /-(?:tiered-)?(?:low|medium|high|xhigh|minimal|thinking)$/i
const AGY_EFFORT_DISPLAY_RE = /\s*\((?:low|medium|high|xhigh|minimal|thinking)\)\s*$/i
const GENERIC_GEMINI_WORKER_RE = /^gemini-(?:flash|pro)-worker(?:-agy)?$/i

const capWord = w => /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w
const titleWords = s => String(s || '').split(/[-_\s]+/).filter(Boolean).map(capWord).join(' ')

// Canonicalizes any Gemini/Antigravity model name (freshly parsed or loaded from a legacy usage:v1
// cache) so changing display names, CLI aliases ("gemini-helium" vs "gemini-4-helium"), and
// previously misrouted Orchestrator entries ("Orchestrator (Neon)@gemini-plan") map to one name.
export function canonicalizeGeminiModel(name) {
  const s = typeof name === 'string' ? name.trim() : ''
  if (!s) return s
  const hadSuffix = s.endsWith(GEMINI_PLAN_SUFFIX)
  const core = hadSuffix ? s.slice(0, -GEMINI_PLAN_SUFFIX.length).trim() : s

  const orchDisp = /^orchestrator\s*\(([^)]+)\)$/i.exec(core)
  if (orchDisp) {
    const inner = titleWords(orchDisp[1].replace(AGY_EFFORT_DISPLAY_RE, '').trim())
    return inner ? `Gemini Orchestrator (${inner})` : 'Gemini Orchestrator'
  }
  if (/^orchestrator$/i.test(core)) return 'Gemini Orchestrator'

  if (/^gemini[-_]/i.test(core)) {
    const clean = core.replace(AGY_EFFORT_ID_RE, '')
    const genOrch = /^gemini-(\d+(?:\.\d+)?)-orchestrator-(.+)$/i.exec(clean)
    if (genOrch) return `Gemini ${genOrch[1]} Orchestrator (${titleWords(genOrch[2])})`
    const proOrch = /^gemini-(?:pro-)?orchestrator-(.+)$/i.exec(clean)
    if (proOrch) return `Gemini Orchestrator (${titleWords(proOrch[1])})`
    const words = clean.split(/[-_]+/).filter(Boolean).map(capWord)
    if (words.length === 2 && GEMINI_4_CODENAME.test(words[1])) return `Gemini 4 ${words[1]}`
    return words.join(' ')
  }

  const gemOrch = /^gemini\s+(neon|hydrogen|helium|carbon)\s*\(([^)]+)\)$/i.exec(core)
  if (gemOrch) {
    const rest = gemOrch[2].trim()
    const codename = capWord(gemOrch[1].toLowerCase())
    if (/^(?:low|medium|high|xhigh|minimal|thinking)$/i.test(rest)) return `Gemini 4 ${codename}`
    return `Gemini 4 ${codename} (${rest})`
  }
  const gemBare = /^gemini\s+(neon|hydrogen|helium|carbon)$/i.exec(core)
  if (gemBare) return `Gemini 4 ${capWord(gemBare[1].toLowerCase())}`

  const gemGenOrch = /^gemini\s+(\d+(?:\.\d+)?)\s+([a-z]+)\s*\(([^)]+)\)$/i.exec(core)
  if (gemGenOrch) {
    const rest = gemGenOrch[3].trim()
    const codename = capWord(gemGenOrch[2].toLowerCase())
    if (/^(?:low|medium|high|xhigh|minimal|thinking)$/i.test(rest)) return `Gemini ${gemGenOrch[1]} ${codename}`
    return `Gemini ${gemGenOrch[1]} ${codename} (${rest})`
  }

  if (hadSuffix && /^gemini\b/i.test(core)) return core
  return s
}

// Formats an Antigravity model id cleanly for panel.js (where modelLabel leaves "Gemini 4 Neon"
// untouched and formats "claude-opus-5-5" as "Opus 5.5"). Model ID takes priority so display-name
// changes never split one model into two rows; generic shared worker IDs (gemini-flash-worker-agy)
// fall back to displayName so Helium and Hydrogen orchestrators stay separate.
export function formatAgyModel(responseModel, displayName) {
  const rm = typeof responseModel === 'string' ? responseModel.trim() : ''
  const dn = typeof displayName === 'string' ? displayName.trim() : ''
  const cleanDisplay = dn ? dn.replace(AGY_EFFORT_DISPLAY_RE, '').trim() : ''

  if (rm) {
    if (GENERIC_GEMINI_WORKER_RE.test(rm)) {
      return cleanDisplay ? canonicalizeGeminiModel(cleanDisplay) : canonicalizeGeminiModel(rm)
    }
    if (/^claude-/i.test(rm)) {
      return rm.replace(AGY_EFFORT_ID_RE, '').toLowerCase()
    }
    if (/^gemini(?:[-_\s]|$)/i.test(rm)) {
      return canonicalizeGeminiModel(rm)
    }
    const clean = rm.replace(AGY_EFFORT_ID_RE, '')
    const oss = /^gpt-oss-(\d+[a-z]*)$/i.exec(clean)
    if (oss) return `GPT-OSS ${oss[1].toUpperCase()}`
    if (/^gpt-/i.test(clean)) return clean.toLowerCase()
    return clean.split(/[-_]+/).filter(Boolean).map(capWord).join(' ')
  }
  if (cleanDisplay) return canonicalizeGeminiModel(cleanDisplay)
  return 'Gemini (model not logged)'
}

// Every call inside an Antigravity conversation DB runs through the Antigravity (Gemini plan)
// route, including allocated Claude/GPT models. Non-Gemini models are scoped with
// GEMINI_PLAN_SUFFIX so they count under Gemini's allocation and never merge into Claude or Codex.
export function agyRouteModel(model, rawModel = '') {
  const m = canonicalizeGeminiModel(String(model || '').trim())
  if (!m) return 'Gemini (model not logged)'
  const fam = inferModelFamily(m) || (rawModel ? inferModelFamily(rawModel) : null)
  if (fam === 'gemini' || /^gemini\b/i.test(m)) return m
  return m.endsWith(GEMINI_PLAN_SUFFIX) ? m : m + GEMINI_PLAN_SUFFIX
}

export function agyModelProvider(_model) {
  return 'antigravity'
}

// Decodes one gen_metadata.data blob (CortexStepGeneratorMetadata) -> usage record or null.
export function decodeGenMetadata(buf) {
  const stepIndices = []
  let executionId = null
  let responseModel = null, displayName = null, startTs = null
  let cascadeId = null, rootCascadeId = null, lastStepIndex = null
  let hasUsage = false, input = 0, output = 0, cacheWrite = 0, cacheRead = 0, thinking = 0, response = 0

  iterFields(buf, (f, w, v) => {
    if (f === 2 && w === 2) {
      let i = 0
      while (i < v.length) {
        const x = readVarint(v, i)
        if (!x) break
        stepIndices.push(Number(x[0]))
        i = x[1]
      }
    } else if (f === 2 && w === 0) {
      stepIndices.push(Number(v))
    } else if (f === 4 && w === 2) {
      executionId = toUtf8(v) || null
    } else if (f === 1 && w === 2) {
      iterFields(v, (cf, cw, cv) => {
        if (cw !== 2) return
        if (cf === 19) responseModel = toUtf8(cv) || responseModel
        else if (cf === 21) displayName = toUtf8(cv) || displayName
        else if (cf === 22 && !responseModel) responseModel = toUtf8(cv) || responseModel
        else if (cf === 9 && startTs == null) {
          iterFields(cv, (sf, sw, sv) => {
            if (sf === 4 && sw === 2 && startTs == null) startTs = decodeTimestamp(sv)
          })
        } else if (cf === 20) {
          let mk = null, mv = null
          iterFields(cv, (mf, mw, mval) => {
            if (mw !== 2) return
            if (mf === 1) mk = toUtf8(mval)
            else if (mf === 2) mv = toUtf8(mval)
          })
          if (mk === 'cascade_id' && mv) cascadeId = mv
          else if (mk === 'root_cascade_id' && mv) rootCascadeId = mv
          else if (mk === 'last_step_index' && mv != null) {
            const n = Number(mv)
            if (Number.isInteger(n) && n >= 0) lastStepIndex = n
          }
        } else if (cf === 4) {
          hasUsage = true
          iterFields(cv, (uf, uw, uv) => {
            if (uw !== 0) return
            if (uf === 2) input = safeNum(uv)
            else if (uf === 3) output = safeNum(uv)
            else if (uf === 4) cacheWrite = safeNum(uv)
            else if (uf === 5) cacheRead = safeNum(uv)
            else if (uf === 9) thinking = safeNum(uv)
            else if (uf === 10) response = safeNum(uv)
          })
        }
      })
    }
  })

  if (!hasUsage) return null
  const outTok = output || (thinking + response)
  const u = [input, outTok, cacheRead, cacheWrite]
  if (!u.some(Boolean)) return null
  const baseModel = formatAgyModel(responseModel, displayName)
  const model = agyRouteModel(baseModel, responseModel)
  return {
    model, baseModel, rawModel: responseModel, displayName, provider: agyModelProvider(model),
    u, thinking, response, stepIndices, lastStepIndex, startTs,
    executionId, cascadeId, rootCascadeId
  }
}

// ---- discovery & SQLite reading ----
export function dbSig(path, stat = statSync) {
  let s
  try { s = stat(path) } catch { return null }
  let wal = null
  try { wal = stat(path + '-wal') } catch {}
  const mt = Math.max(s.mtimeMs, wal ? wal.mtimeMs : 0)
  return { mt, size: s.size + (wal ? wal.size : 0), sig: `${s.mtimeMs}:${s.size}:${wal ? wal.mtimeMs : 0}:${wal ? wal.size : 0}` }
}

// Discovers Antigravity conversation DBs:
//  1. Orca's dynamic per-session folders: <roots.orca>/agy-sessions/<session>/conversations/*.db
//  2. Optional local Antigravity conversation folders in roots.antigravity
export function antigravityDbs(roots, { readdir = readdirSync, stat = statSync } = {}) {
  const byId = new Map()
  const addDir = (dir, source) => {
    let entries
    try { entries = readdir(dir) } catch { return }
    for (const name of entries) {
      const f = String(name)
      if (!f.endsWith('.db') || f.startsWith('.')) continue
      const p = join(dir, f)
      const info = dbSig(p, stat)
      if (!info) continue
      const id = basename(f, '.db')
      const prev = byId.get(id)
      // Prefer Orca's copy if the same conversation id somehow existed in both places.
      if (!prev || (prev.source !== 'orca' && source === 'orca')) {
        byId.set(id, { path: p, id, source, ...info })
      }
    }
  }
  if (roots?.orca) {
    const sessDir = join(roots.orca, 'agy-sessions')
    let sessions
    try { sessions = readdir(sessDir) } catch { sessions = [] }
    for (const s of sessions) {
      const name = String(s)
      if (name.startsWith('.')) continue
      addDir(join(sessDir, name, 'conversations'), 'orca')
    }
  }
  for (const dir of [roots?.antigravity].flat()) {
    if (typeof dir === 'string' && dir) addDir(dir, 'local')
  }
  return [...byId.values()]
}

const add4 = (a, b) => { for (let i = 0; i < 4; i++) a[i] += b[i]; return a }

// Reads one Antigravity conversation SQLite DB read-only via `open(path)`.
// Returns { session, cwd, h, providers, calls } or null if unreadable.
export function readAgyDb(path, open, { since = 0, fallbackMt = 0, hourStart = defaultHourStart } = {}) {
  if (!open) return null
  let db
  try {
    db = open(path)
    let cascadeId = null
    try {
      const row = db.prepare('SELECT cascade_id FROM trajectory_meta LIMIT 1').get()
      if (row?.cascade_id) cascadeId = String(row.cascade_id)
    } catch {}

    let tmeta = { createdAt: null, cwd: null, rootConversationId: null }
    try {
      const row = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1').get()
      if (row?.data) tmeta = decodeTrajectoryMeta(row.data)
    } catch {}

    let genRows
    try {
      genRows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all()
    } catch { return null }

    const parsed = []
    for (const r of genRows) {
      if (!r?.data) continue
      const d = decodeGenMetadata(r.data)
      if (d) parsed.push(d)
    }
    if (!parsed.length) {
      return { session: tmeta.rootConversationId || cascadeId || basename(path, '.db'), cwd: tmeta.cwd, h: {}, providers: {}, calls: 0 }
    }

    const stepTimes = new Map()
    try {
      for (const s of db.prepare('SELECT idx, metadata FROM steps WHERE metadata IS NOT NULL').all()) {
        const ts = decodeStepTimestamp(s.metadata)
        if (ts != null) stepTimes.set(Number(s.idx), ts)
      }
    } catch {}

    const stepIdxsSorted = stepTimes.size ? [...stepTimes.keys()].sort((a, b) => a - b) : []
    const nearestStepTime = target => {
      if (!stepIdxsSorted.length || target == null) return null
      let best = null
      for (const idx of stepIdxsSorted) {
        if (idx <= target) best = idx
        else break
      }
      return best != null ? stepTimes.get(best) : stepTimes.get(stepIdxsSorted[0])
    }

    const h = {}, providers = {}
    let rootCascade = null, calls = 0
    for (const d of parsed) {
      if (!rootCascade && (d.rootCascadeId || d.cascadeId)) rootCascade = d.rootCascadeId || d.cascadeId
      let ts = d.startTs
      if (ts == null) {
        for (const si of d.stepIndices) {
          if (stepTimes.has(si)) { ts = stepTimes.get(si); break }
        }
      }
      if (ts == null && d.lastStepIndex != null) ts = stepTimes.get(d.lastStepIndex) ?? nearestStepTime(d.lastStepIndex)
      if (ts == null && d.stepIndices.length) ts = nearestStepTime(d.stepIndices[0])
      if (ts == null) ts = tmeta.createdAt ?? (fallbackMt || null)
      if (ts == null || !Number.isFinite(ts) || ts < since) continue
      const k = hourStart(ts)
      const bucket = h[k] ||= {}
      add4(bucket[d.model] ||= [0, 0, 0, 0], d.u)
      providers[d.model] ||= d.provider
      calls++
    }
    const session = rootCascade || tmeta.rootConversationId || cascadeId || basename(path, '.db')
    return { session, cwd: tmeta.cwd, h, providers, calls }
  } catch {
    return null
  } finally {
    try { db?.close() } catch {}
  }
}
