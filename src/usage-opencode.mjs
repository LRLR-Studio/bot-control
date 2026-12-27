// OpenCode usage: reads session_message and session_v2 (or session) from the same opencode.db files
// that readCredit already finds (Orca's managed OpenCode accounts and ~/.local/share/opencode).
// Read-only; never reads credential or account tables.
//
// Double-counting: OpenCode's `claude-agent` provider runs Claude Code / Claude Agent SDK, which
// writes the same calls to ~/.claude/projects/**/*.jsonl (verified empirically). Those rows are
// skipped here so they are counted once via Claude transcripts. Direct API calls (`anthropic`,
// `openai`, `google`, etc.) do not appear in Claude transcripts and are counted here.
//
// Tokens: OpenCode stores output and reasoning tokens separately (verified against data.cost and
// Claude transcript totals); output in the 4-tuple [input, output, cacheRead, cacheWrite] is
// output + reasoning, matching Claude and Antigravity.
import { existsSync, statSync } from 'node:fs'
import { dbSig, formatAgyModel, GEMINI_PLAN_SUFFIX, inferModelFamily } from './usage-agy.mjs'

const HOUR = 3600000
const defaultHourStart = ms => Math.floor(ms / HOUR) * HOUR
const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0 }
const add4 = (a, b) => { for (let i = 0; i < 4; i++) a[i] += b[i]; return a }

// Providers whose calls are already recorded in Claude Code transcripts.
export const SKIP_OPENCODE_PROVIDERS = new Set(['claude-agent'])

// Data-driven family rules: infer the AI family from provider id and/or model id without a
// hardcoded provider allowlist (so google-ai-plan, google-vertex, azure-openai, openrouter with
// "google/gemini-...", etc. all work automatically, while unknown providers are preserved verbatim).
const PROVIDER_FAMILIES = [
  { family: 'gemini', providerKey: 'antigravity', re: /google|gemini|antigravity/i },
  { family: 'claude', providerKey: 'claude', re: /anthropic|claude/i },
  { family: 'openai', providerKey: 'codex', re: /openai|codex/i }
]
const FAMILY_PROVIDER_KEY = { gemini: 'antigravity', claude: 'claude', openai: 'codex' }

export function inferProviderFamily(providerID) {
  const p = typeof providerID === 'string' ? providerID.trim().toLowerCase() : ''
  if (!p) return null
  for (const f of PROVIDER_FAMILIES) if (f.re.test(p)) return f.family
  return null
}

// Normalizes (providerID, modelID) to a display-ready model id regardless of provider:
//  - anthropic / claude-opus-5-5 -> "claude-opus-5-5" (panel renders "Opus 5.5")
//  - anthropic / anthropic/claude-opus-5-5 -> "claude-opus-5-5"
//  - openai / gpt-6.3-astra -> "gpt-6.3-astra" (panel renders "GPT-6.3 Astra")
//  - google-ai-plan / gemini-4-neon -> "Gemini 4 Neon" (merges with Antigravity "Gemini 4 Neon")
//  - openrouter / google/gemini-4-neon -> "Gemini 4 Neon"
//  - deepseek / deepseek/deepseek-r1 -> "deepseek-r1"
export function normalizeOpenCodeModel(providerID, modelID) {
  const prov = typeof providerID === 'string' ? providerID.trim().toLowerCase() : ''
  let raw = typeof modelID === 'string' ? modelID.trim() : ''
  if (!raw) return null
  for (let i = 0; i < 2 && raw.includes('/'); i++) {
    const slash = raw.indexOf('/')
    const prefix = raw.slice(0, slash).trim().toLowerCase()
    const rest = raw.slice(slash + 1).trim()
    if (!rest) break
    if (!prov || prefix === prov || inferProviderFamily(prefix)) {
      raw = rest
    } else {
      break
    }
  }
  if (!raw) return null
  if (/^gemini(?:[-_\s]|$)/i.test(raw)) {
    return formatAgyModel(raw, '')
  }
  if (/^(opus|sonnet|haiku|fable)(?:-|$)/i.test(raw)) {
    return 'claude-' + raw.toLowerCase().replace(/-(?:tiered-)?(?:low|medium|high|xhigh|minimal|thinking)$/i, '')
  }
  if (/^claude-/i.test(raw)) {
    return raw.toLowerCase().replace(/-(?:tiered-)?(?:low|medium|high|xhigh|minimal|thinking)$/i, '')
  }
  return raw
}

// Route-scoped model key: non-Gemini models called through a Google/Gemini plan provider
// (e.g. google-ai-plan calling claude-* or gpt-*) get GEMINI_PLAN_SUFFIX so they count under
// the Gemini plan's allocation and never merge into Claude or Codex totals.
export function openCodeRouteModel(providerID, modelID) {
  const model = normalizeOpenCodeModel(providerID, modelID)
  if (!model) return null
  if (inferProviderFamily(providerID) === 'gemini' && inferModelFamily(model) !== 'gemini') {
    return model.endsWith(GEMINI_PLAN_SUFFIX) ? model : model + GEMINI_PLAN_SUFFIX
  }
  return model
}

// Resolves the usage provider/route key:
//  - Known provider family wins (route-based attribution: google-ai-plan -> 'antigravity',
//    even when running a Claude or GPT model from the Gemini plan allocation).
//  - Otherwise (e.g. openrouter), infer from model family.
//  - Truly unknown providers keep their normalized providerID verbatim (never dropped or forced to claude).
export function openCodeProvider(providerID, modelId) {
  const p = typeof providerID === 'string' ? providerID.trim().toLowerCase() : ''
  const provFam = inferProviderFamily(p)
  if (provFam) return FAMILY_PROVIDER_KEY[provFam]
  const modFam = inferModelFamily(modelId)
  if (modFam) return FAMILY_PROVIDER_KEY[modFam]
  return p || 'other'
}

// Combined mtime/size signature across all existing OpenCode DBs (including -wal files).
export function opencodeSig(paths, stat = statSync) {
  const parts = []
  for (const p of paths || []) {
    if (!p) continue
    const s = dbSig(p, stat)
    if (s) parts.push(`${p}=${s.sig}`)
  }
  return parts.join('|')
}

function readSessionDirs(db) {
  const dirs = new Map()
  for (const table of ['session_v2', 'session']) {
    try {
      for (const r of db.prepare(`SELECT id, directory FROM ${table} WHERE directory IS NOT NULL`).all()) {
        if (r?.id && r?.directory) dirs.set(String(r.id), String(r.directory))
      }
      if (dirs.size) break
    } catch {}
  }
  return dirs
}

const MSG_SQL = `SELECT session_id, id, time_created,
  COALESCE(json_extract(data, '$.model.providerID'), json_extract(data, '$.providerID')) AS provider,
  COALESCE(json_extract(data, '$.model.modelID'), json_extract(data, '$.model.id'), json_extract(data, '$.modelID')) AS model,
  json_extract(data, '$.tokens.input') AS tok_in,
  json_extract(data, '$.tokens.output') AS tok_out,
  json_extract(data, '$.tokens.reasoning') AS tok_reason,
  json_extract(data, '$.tokens.cache.read') AS tok_cr,
  json_extract(data, '$.tokens.cache.write') AS tok_cw
FROM session_message
WHERE time_created >= ? AND json_extract(data, '$.tokens') IS NOT NULL`

// Reads token usage across OpenCode DBs since `since` (epoch ms).
// Returns { sessions: [{ session, cwd, h, providers }], dbs, calls, skipped }.
export function readOpenCodeUsage({ paths, open, since = 0, exists = existsSync, hourStart = defaultHourStart } = {}) {
  if (!open) return { sessions: [], dbs: 0, calls: 0, skipped: 0 }
  const seen = new Set()
  const bySession = new Map()
  let dbs = 0, calls = 0, skipped = 0

  for (const path of paths || []) {
    if (!path || !exists(path)) continue
    let db
    try {
      db = open(path)
      const dirs = readSessionDirs(db)
      const rows = db.prepare(MSG_SQL).all(since)
      dbs++
      for (const r of rows || []) {
        if (!r) continue
        const provRaw = typeof r.provider === 'string' ? r.provider.trim().toLowerCase() : ''
        if (SKIP_OPENCODE_PROVIDERS.has(provRaw)) { skipped++; continue }
        const sid = r.session_id != null ? String(r.session_id) : null
        const mid = r.id != null ? String(r.id) : null
        const dedupeKey = sid != null || mid != null ? `${sid}|${mid}` : null
        if (dedupeKey) {
          if (seen.has(dedupeKey)) continue
          seen.add(dedupeKey)
        }
        const ts = Number(r.time_created)
        if (!Number.isFinite(ts) || ts < since) continue
        const model = openCodeRouteModel(provRaw, r.model)
        if (!model) continue
        const u = [num(r.tok_in), num(r.tok_out) + num(r.tok_reason), num(r.tok_cr), num(r.tok_cw)]
        if (!u.some(Boolean)) continue
        const sKey = sid || 'unknown'
        let entry = bySession.get(sKey)
        if (!entry) {
          entry = { session: sid, cwd: sid ? (dirs.get(sid) || null) : null, h: {}, providers: {} }
          bySession.set(sKey, entry)
        } else if (!entry.cwd && sid && dirs.has(sid)) {
          entry.cwd = dirs.get(sid)
        }
        const k = hourStart(ts)
        const bucket = entry.h[k] ||= {}
        add4(bucket[model] ||= [0, 0, 0, 0], u)
        entry.providers[model] ||= openCodeProvider(provRaw, model)
        calls++
      }
    } catch {} finally {
      try { db?.close() } catch {}
    }
  }
  return { sessions: [...bySession.values()], dbs, calls, skipped }
}
