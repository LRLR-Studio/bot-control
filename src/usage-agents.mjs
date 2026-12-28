// Normalizes every provider returned by `orca account list --json` (all 14 rate-limit providers,
// OpenCode, and any unknown future provider) into one uniform shape for Usage.
// Never forwards emails, account ids, organization names/ids or local paths.
import { computePace } from './usage-pace.mjs'

const DAY_MIN = 1440
const HOUR = 3600000
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)

export const PRIMARY_ORDER = ['claude', 'codex', 'antigravity', 'opencode']
export const KNOWN_PROVIDERS = [
  'claude', 'codex', 'antigravity', 'opencode',
  'copilot', 'cursor', 'deepseek', 'gemini', 'grok',
  'kimi', 'minimax', 'mistralVibe', 'muse', 'opencodeGo', 'zcode'
]

export const PROVIDER_NAMES = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  opencodeGo: 'OpenCode Go',
  gemini: 'Gemini',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  grok: 'Grok',
  cursor: 'Cursor',
  copilot: 'Copilot',
  zcode: 'ZCode',
  muse: 'Muse',
  deepseek: 'DeepSeek',
  mistralVibe: 'Mistral Vibe'
}

export const WINDOW_LABELS = {
  session: '5-hour',
  weekly: 'Weekly',
  fableWeekly: 'Weekly, Fable',
  monthly: 'Monthly',
  'gemini-5h': '5-hour · Gemini models',
  'gemini-weekly': 'Weekly · Gemini models',
  '3p-5h': '5-hour · Claude & GPT models',
  '3p-weekly': 'Weekly · Claude & GPT models'
}

const WIN_RANK = { session: 0, 'gemini-5h': 0, weekly: 1, 'gemini-weekly': 1, fableWeekly: 2, monthly: 2, '3p-5h': 3, '3p-weekly': 4 }
const STANDARD_WINDOWS = ['session', 'weekly', 'fableWeekly', 'monthly']
const PLAN_MAX = 40

// Strips control chars, emails (including TLD-less), Unix & Windows paths, UUIDs, API/org keys and
// long hex tokens from any provider text before it can leave.
export function sanitizeText(raw, max = 80) {
  if (typeof raw !== 'string') return ''
  let s = raw.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/gi, '')
  s = s.replace(/(?:~|\/(?:Users|home|private|var|tmp|opt|Applications|Volumes|Library))\/[^\s"'`,;)]+/g, '')
  s = s.replace(/(?:[A-Za-z]:\\|\\\\[\w.-]+\\)[^\s"'`,;)]+/g, '')
  s = s.replace(/\b(?:sk|org|key|tok|api|proj|sess|acct|usr|pat)[-_][A-Za-z0-9._-]{6,}/gi, '')
  s = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
  s = s.replace(/\b[0-9a-f]{24,}\b/gi, '')
  s = s.replace(/\s+/g, ' ').trim()
  return s.slice(0, max).trim()
}

export function providerDisplayName(id) {
  if (typeof id !== 'string') return 'Unknown'
  const raw = id.trim()
  if (!raw) return 'Unknown'
  if (Object.hasOwn(PROVIDER_NAMES, raw)) return PROVIDER_NAMES[raw]
  const split = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
  const clean = sanitizeText(split, 40)
  if (!clean) return 'Unknown'
  return clean.split(' ').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
}

export function formatGenericPlan(planType) {
  if (typeof planType !== 'string') return ''
  const raw = sanitizeText(planType, PLAN_MAX)
  if (!raw || /^(?:unknown|none|null|undefined|default)$/i.test(raw)) return ''
  if (/[A-Z]/.test(raw) && !/_/.test(raw)) return raw
  return raw.replace(/[_-]+/g, ' ').split(/\s+/).filter(Boolean)
    .map(w => /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w).join(' ').slice(0, PLAN_MAX)
}

export function normalizeAgentKey(raw) {
  if (typeof raw !== 'string') return ''
  const base = raw.trim().split('/')[0].trim()
  if (!base) return ''
  const low = base.toLowerCase()
  const aliases = {
    claude: 'claude', 'claude-code': 'claude', claude_code: 'claude', anthropic: 'claude',
    codex: 'codex', openai: 'codex',
    antigravity: 'antigravity', agy: 'antigravity',
    opencode: 'opencode', 'open-code': 'opencode',
    opencodego: 'opencodeGo', 'opencode-go': 'opencodeGo', opencode_go: 'opencodeGo',
    gemini: 'gemini', 'gemini-cli': 'gemini',
    kimi: 'kimi', moonshot: 'kimi',
    minimax: 'minimax',
    grok: 'grok', xai: 'grok',
    cursor: 'cursor',
    copilot: 'copilot', 'github-copilot': 'copilot', githubcopilot: 'copilot',
    zcode: 'zcode', 'z-code': 'zcode',
    muse: 'muse',
    deepseek: 'deepseek',
    mistral: 'mistralVibe', mistralvibe: 'mistralVibe', 'mistral-vibe': 'mistralVibe', mistral_vibe: 'mistralVibe'
  }
  if (Object.hasOwn(aliases, low)) return aliases[low]
  for (const k of KNOWN_PROVIDERS) if (k.toLowerCase() === low) return k
  return base.replace(/[^\w-]/g, '').slice(0, 32)
}

export function windowLabel(window, rawName = '') {
  if (typeof window === 'string' && Object.hasOwn(WINDOW_LABELS, window)) return WINDOW_LABELS[window]
  const clean = sanitizeText(rawName || '', 48)
  if (clean) return clean.replace(/\bFive Hour\b/i, '5-hour').replace(/\bClaude and GPT\b/i, 'Claude & GPT')
  if (typeof window !== 'string' || !window) return 'Limit'
  const w = window.trim()
  if (/^5h$/i.test(w) || /five[_-]?hour/i.test(w)) return '5-hour'
  if (/^7d$/i.test(w) || /^weekly$/i.test(w)) return 'Weekly'
  if (/^30d$/i.test(w) || /^monthly$/i.test(w)) return 'Monthly'
  return sanitizeText(w.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '), 40) || 'Limit'
}

const FAILURE_REASONS = {
  signed_out: 'Signed out',
  not_signed_in: 'Signed out',
  unauthenticated: 'Signed out',
  not_configured: 'Not configured',
  no_auth: 'Not signed in',
  no_credentials: 'Not signed in',
  missing_credentials: 'Not signed in',
  auth_expired: 'Sign-in expired',
  token_expired: 'Sign-in expired',
  unauthorized: 'Sign-in expired',
  rate_limited: 'Rate limited',
  too_many_requests: 'Rate limited',
  network: 'Network error',
  network_error: 'Network error',
  timeout: 'Timed out',
  timed_out: 'Timed out',
  unavailable: 'Unavailable',
  service_unavailable: 'Unavailable',
  fetching: 'Loading…',
  loading: 'Loading…',
  parse_error: 'Could not read'
}
const REASON_KEYS = new Map([["Signed out", "signedOut"], ["Not configured", "notConfigured"], ["Not signed in", "notSignedIn"], ["Sign-in expired", "expired"], ["Rate limited", "rateLimited"], ["Network error", "network"], ["Timed out", "timeout"], ["Unavailable", "unavailable"], ["Loading…", "loading"], ["Could not read", "unreadable"]])
export const ALLOWED_REASONS = new Set(REASON_KEYS.keys())
export const SAFE_REASONS = new Set(REASON_KEYS.values())
export const reasonKey = value => REASON_KEYS.get(value) || 'unreadable'
const DISCONNECTED_KINDS = new Set(['signed_out', 'not_signed_in', 'unauthenticated', 'not_configured', 'no_auth', 'no_credentials', 'missing_credentials'])
const normalizeKind = k => typeof k === 'string' ? k.trim().toLowerCase().replace(/[-\s]+/g, '_') : ''

// Strict allow-list: only known safe phrases ever leave to app, web or logs. Raw provider error strings
// (which may carry keys, org names, ids or local paths) are never forwarded verbatim.
export function sanitizeReason(reading) {
  if (!isObj(reading)) return 'Could not read'
  if (reading.status === 'fetching') return 'Loading…'
  const kind = normalizeKind(reading.usageMetadata?.failureKind)
  if (kind && Object.hasOwn(FAILURE_REASONS, kind)) return FAILURE_REASONS[kind]
  const rawErr = typeof reading.error === 'string' ? reading.error.toLowerCase() : ''
  if (rawErr) {
    if (/rate[\s_-]*limit|429|too many requests/.test(rawErr)) return 'Rate limited'
    if (/timeout|timed[\s_-]*out|etimedout/.test(rawErr)) return 'Timed out'
    if (/network|econnrefused|enotfound|fetch failed|offline/.test(rawErr)) return 'Network error'
    if (/expired|401|unauthorized/.test(rawErr)) return 'Sign-in expired'
    if (/not signed in|signed out|no credentials|unauthenticated/.test(rawErr)) return 'Signed out'
    if (/not configured/.test(rawErr)) return 'Not configured'
    if (/unavailable|503/.test(rawErr)) return 'Unavailable'
  }
  if (reading.status && reading.status !== 'ok') return 'Could not read'
  return ''
}

export function isRateLimitEntry(key, val) {
  if (!key || /Target$/.test(key) || !isObj(val)) return false
  return typeof val.status === 'string' || typeof val.provider === 'string' ||
    'session' in val || 'weekly' in val || 'monthly' in val ||
    Array.isArray(val.buckets) || 'prepaidBalance' in val || 'apiSpend' in val
}

function accountSummary(section) {
  if (!isObj(section)) return null
  const list = Array.isArray(section.accounts) ? section.accounts : []
  const hasSys = section.systemDefault?.hasAuth === true || !!section.systemDefaultEmail
  const id = section.activeAccountId
  if (!list.length) return hasSys ? { count: 1, active: 1 } : null
  const idx = typeof id === 'string' && id ? list.findIndex(a => a?.id === id) : -1
  if (idx >= 0) return { count: list.length, active: idx + 1 }
  if (id === null && hasSys) return { count: list.length + 1, active: 1 }
  return { count: list.length, active: 0 }
}

function extractMoney(id, reading) {
  if (!isObj(reading)) return null
  if (reading.prepaidBalance != null) {
    const b = reading.prepaidBalance
    if (typeof b === 'number' && Number.isFinite(b)) {
      return { kind: 'balance', remaining: Math.max(0, b), currency: 'USD', estimate: false, label: 'Prepaid balance' }
    }
    if (isObj(b)) {
      // Orca 1.4.324 DeepSeek shape: { available, entries: [{ currencyCode, total, ... }] }
      if (Array.isArray(b.entries) && b.entries.length) {
        const valid = b.entries.filter(isObj).map(e => {
          const val = [e.total, e.remainingUsd, e.balanceUsd, e.balance, e.amount, e.remaining, e.totalBalance].find(v => typeof v === 'number' && Number.isFinite(v))
          const curRaw = typeof e.currencyCode === 'string' ? e.currencyCode : (typeof e.currency === 'string' ? e.currency : '')
          const currency = /^[A-Z]{3}$/.test(curRaw.trim().toUpperCase()) ? curRaw.trim().toUpperCase() : 'USD'
          return val !== undefined ? { remaining: Math.max(0, val), currency } : null
        }).filter(Boolean)
        const pickEntry = valid.find(e => e.currency === 'USD' && e.remaining > 0) || valid.find(e => e.remaining > 0) || valid.find(e => e.currency === 'USD') || valid[0]
        if (pickEntry) {
          return { kind: 'balance', remaining: pickEntry.remaining, currency: pickEntry.currency, estimate: false, label: 'Prepaid balance' }
        }
      }
      const rem = [b.remainingUsd, b.balanceUsd, b.balance, b.amount, b.remaining, b.totalBalance, b.total].find(v => typeof v === 'number' && Number.isFinite(v))
      if (rem !== undefined) {
        const curRaw = typeof b.currencyCode === 'string' ? b.currencyCode : (typeof b.currency === 'string' ? b.currency : '')
        const currency = /^[A-Z]{3}$/.test(curRaw.trim().toUpperCase()) ? curRaw.trim().toUpperCase() : 'USD'
        return { kind: 'balance', remaining: Math.max(0, rem), currency, estimate: false, label: 'Prepaid balance' }
      }
      if (b.available === false) {
        return { kind: 'balance', remaining: 0, currency: 'USD', estimate: false, label: 'Prepaid balance' }
      }
    }
  }
  if (isObj(reading.apiSpend) && typeof reading.apiSpend.costUsd === 'number' && Number.isFinite(reading.apiSpend.costUsd)) {
    return {
      kind: 'spend',
      used: Math.max(0, reading.apiSpend.costUsd),
      currency: 'USD',
      day: typeof reading.apiSpend.day === 'string' ? sanitizeText(reading.apiSpend.day, 20) : '',
      estimate: !!reading.apiSpend.partlyUnpriced || reading.apiSpend.pricesKnown === false,
      label: 'API spend'
    }
  }
  return null
}

function parseWindowObj(provider, windowKey, obj, at, stale, rawName = '') {
  if (!isObj(obj) || !Number.isFinite(obj.usedPercent)) return null
  const minutes = Number(obj.windowMinutes) > 0 ? Number(obj.windowMinutes) : null
  const window = provider === 'codex' && windowKey === 'session' && minutes >= 20 * DAY_MIN ? 'monthly' : windowKey
  const used = Math.max(0, Math.min(100, Number(obj.usedPercent)))
  const resetsAt = Number.isFinite(obj.resetsAt) && obj.resetsAt > 0 ? Number(obj.resetsAt) : null
  return {
    provider,
    window,
    label: windowLabel(window, rawName),
    minutes,
    used,
    left: 100 - used,
    resetsAt,
    at,
    stale: !!stale,
    source: 'orca'
  }
}

export function extractReadingLimits(provider, reading) {
  if (!isObj(reading)) return []
  const at = Number.isFinite(reading.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : 0
  const stale = reading.status !== 'ok'
  const out = [], seen = new Set()
  const push = item => {
    if (!item || seen.has(item.window)) return
    seen.add(item.window)
    out.push(item)
  }

  // Buckets first when present and populated (e.g. Antigravity 4 buckets, Copilot buckets).
  if (Array.isArray(reading.buckets) && reading.buckets.length) {
    for (let i = 0; i < reading.buckets.length; i++) {
      const b = reading.buckets[i]
      if (!isObj(b) || !Number.isFinite(b.usedPercent)) continue
      const key = typeof b.id === 'string' && b.id.trim() ? b.id.trim()
        : typeof b.windowName === 'string' && b.windowName.trim() ? b.windowName.trim()
        : `bucket-${i + 1}`
      push(parseWindowObj(provider, key, b, at, stale, typeof b.name === 'string' ? b.name : (typeof b.windowName === 'string' ? b.windowName : '')))
    }
  }

  // Standard windows (skip top-level antigravity summary windows when buckets already provided all breakdown rows).
  if (!(provider === 'antigravity' && out.length)) {
    for (const w of STANDARD_WINDOWS) {
      if (isObj(reading[w])) push(parseWindowObj(provider, w, reading[w], at, stale))
    }
  }

  // Unknown window keys on an unfamiliar provider: any object field with numeric usedPercent.
  if (!out.length) {
    for (const [k, v] of Object.entries(reading)) {
      if (STANDARD_WINDOWS.includes(k) || k === 'usageMetadata' || k === 'extraUsage' || k === 'prepaidBalance' || k === 'apiSpend') continue
      if (isObj(v) && Number.isFinite(v.usedPercent)) push(parseWindowObj(provider, k, v, at, stale))
    }
  }
  return out
}

// Parses all providers from `orca account list --json` (excluding Claude & Codex's active-account
// resolution which stays in usage-accounts.mjs, and combining all 14 + OpenCode + unknown providers).
export function parseAllProviders(result, { claudeEntry, codexEntry, claudePlan, codexPlan } = {}) {
  const out = {}
  const rl = isObj(result?.rateLimits) ? result.rateLimits : {}
  const keys = new Set(KNOWN_PROVIDERS)
  for (const [k, v] of Object.entries(rl)) if (isRateLimitEntry(k, v)) keys.add(k)

  for (const id of keys) {
    if (id === 'opencode') {
      const sec = result?.opencode
      const acc = accountSummary(sec)
      out[id] = {
        id,
        name: providerDisplayName(id),
        plan: '',
        status: acc?.count ? 'ok' : 'unavailable',
        connected: false, // becomes connected when credit, tokens, or active sessions exist
        unreadable: false,
        reason: '',
        readAt: 0,
        source: 'opencode',
        accounts: acc,
        limits: [],
        money: null
      }
      continue
    }
    const reading = rl[id]
    if (id === 'claude' || id === 'codex') {
      const entry = id === 'claude' ? claudeEntry : codexEntry
      const sec = result?.[id]
      const acc = accountSummary(sec)
      const limits = entry ? entry.limits.map(l => ({ ...l, label: windowLabel(l.window), source: l.source || 'orca' })) : []
      const at = Number.isFinite(reading?.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : (limits[0]?.at || 0)
      const okStatus = reading?.status === 'ok'
      const fetching = reading?.status === 'fetching'
      const connected = !!entry
      out[id] = {
        id,
        name: providerDisplayName(id),
        plan: connected ? ((id === 'claude' ? claudePlan : codexPlan) || entry?.plan || '') : '',
        status: typeof reading?.status === 'string' ? reading.status : (connected ? 'ok' : 'unavailable'),
        connected,
        fetching: connected && fetching && !limits.length,
        unreadable: connected && !okStatus && !fetching,
        reason: connected && !okStatus ? sanitizeReason(reading) : '',
        readAt: connected ? at : 0,
        source: 'orca',
        accounts: acc,
        limits,
        money: null
      }
      continue
    }

    // Generic provider (antigravity + 11 others + any unknown new provider).
    try {
      const sec = result?.[id]
      const acc = accountSummary(sec)
      if (!isObj(reading)) {
        const hasAuth = !!acc?.count || (id === 'antigravity' && !!result?.antigravity?.activeAccountId)
        out[id] = {
          id, name: providerDisplayName(id), plan: '', status: 'unavailable',
          connected: hasAuth, fetching: false, unreadable: false, reason: '', readAt: 0, source: 'orca',
          accounts: acc, limits: [], money: null
        }
        continue
      }
      const status = typeof reading.status === 'string' ? reading.status : 'unavailable'
      const limits = extractReadingLimits(id, reading)
      const money = extractMoney(id, reading)
      const at = Number.isFinite(reading.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : 0
      const failKind = normalizeKind(reading.usageMetadata?.failureKind)
      const cfgFlag = rl[id + 'AuthConfigured'] === true || rl[id + 'ApiKeyConfigured'] === true || rl[id + 'CookieConfigured'] === true || rl[id + 'PlanApiKeyConfigured'] === true
      const hasAuth = cfgFlag || !!acc?.count || (id === 'antigravity' && !!result?.antigravity?.activeAccountId)
      const isFetching = status === 'fetching'
      const signedOut = (status === 'unavailable' && (DISCONNECTED_KINDS.has(failKind) || (!hasAuth && !limits.length && !money)))
        || (isFetching && !hasAuth && !limits.length && !money)
      const connected = status === 'ok' || limits.length > 0 || !!money || !signedOut
      const fetching = connected && isFetching && !limits.length && !money
      const unreadable = connected && status !== 'ok' && !isFetching
      out[id] = {
        id,
        name: providerDisplayName(id),
        plan: formatGenericPlan(reading.planType),
        status,
        connected,
        fetching,
        unreadable,
        reason: fetching ? 'Loading…' : unreadable ? sanitizeReason(reading) : '',
        readAt: at,
        source: 'orca',
        accounts: acc,
        limits,
        money
      }
    } catch {
      out[id] = {
        id, name: providerDisplayName(id), plan: '', status: 'error',
        connected: true, fetching: false, unreadable: true, reason: 'Could not read',
        readAt: 0, source: 'orca', accounts: null, limits: [], money: null
      }
    }
  }
  return out
}

export function sortProviders(list) {
  const rank = id => { const i = PRIMARY_ORDER.indexOf(id); return i >= 0 ? i : PRIMARY_ORDER.length }
  return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
}

// Finds the matching points array in `orca-usage-readings.json` series for (provider, accountId, window).
// Normalizes Orca kebab-case provider keys (e.g. `opencode-go`, `mistral-vibe`) to match camelCase provider ids.
export function seriesPointsFor(series, provider, accountId, window) {
  if (!isObj(series) || !provider || !window) return null
  const wantProv = normalizeAgentKey(provider) || provider
  // When an active accountId is known (string or null -> 'default'), match strictly that account only.
  const targetAccount = typeof accountId === 'string' && accountId ? accountId : (accountId === null ? 'default' : '')
  if (targetAccount) {
    for (const [k, s] of Object.entries(series)) {
      const [, p, acc, w] = k.split('|')
      if ((p === provider || normalizeAgentKey(p) === wantProv) && acc === targetAccount && w === window && Array.isArray(s?.points)) return s.points
    }
    return null
  }
  // For providers without an account selector in Orca, only use a series if there is unambiguously one account.
  const matches = []
  for (const [k, s] of Object.entries(series)) {
    const [, p, , w] = k.split('|')
    if ((p === provider || normalizeAgentKey(p) === wantProv) && w === window && Array.isArray(s?.points)) matches.push(s.points)
  }
  return matches.length === 1 ? matches[0] : null
}

// Builds the final connected providers list + unconnected summary list, attaching pace, agy quotas,
// OpenCode credit, token presence and running counts.
export function buildProviderViews({
  parsed = {},
  previous = {},
  accountKeys = {},
  series = null,
  accountIds = {},
  agyLimits = [],
  geminiPlan = '',
  credit = null,
  tokenProviders = new Set(),
  runningByAgent = {},
  now = Date.now(),
  accountsOk = true
} = {}) {
  const allIds = new Set([...KNOWN_PROVIDERS, ...Object.keys(parsed), ...Object.keys(previous)])
  for (const p of tokenProviders) if (p && p !== 'other') allIds.add(p)

  const connected = []
  const unconnected = []

  for (const id of allIds) {
    const cur = parsed[id] || null
    const rawPrev = previous[id] || null
    const prevWrap = rawPrev && isObj(rawPrev) && 'provider' in rawPrev ? rawPrev : (rawPrev ? { provider: rawPrev, accountKey: null } : null)
    const curKey = Object.hasOwn(accountKeys, id) ? accountKeys[id] : undefined
    // Only recover cached values from `previous` when the current read is confirmed to be the SAME
    // active account (or when the whole account list read failed and `cur` was not signed out).
    const sameAccountPrev = prevWrap && (
      (!accountsOk && (!cur || cur.connected)) ||
      (cur?.connected && curKey && prevWrap.accountKey && prevWrap.accountKey === curKey) ||
      (cur?.connected && curKey === undefined && prevWrap.accountKey === null)
    ) ? prevWrap.provider : null
    const run = runningByAgent[id] || { chats: 0, workers: 0 }
    const hasRun = (run.chats || 0) + (run.workers || 0) > 0
    const hasTok = tokenProviders.has(id)

    let limits = cur?.limits ? cur.limits.map(l => ({ ...l })) : []
    let source = cur?.source || 'orca'
    let plan = cur?.plan || ''
    let money = cur?.money ? { ...cur.money } : null
    let readAt = cur?.readAt || 0
    let fetching = !!cur?.fetching
    let unreadable = !!cur?.unreadable
    let reason = cur?.reason || ''
    const accounts = cur?.accounts || sameAccountPrev?.accounts || null

    if (id === 'antigravity') {
      const byWin = new Map(limits.map(l => [l.window, l]))
      for (const l of agyLimits || []) {
        if (!l?.window) continue
        byWin.set(l.window, { ...l, label: windowLabel(l.window), stale: !!l.stale })
      }
      limits = [...byWin.values()]
      const srcs = new Set(limits.map(l => l.source || 'orca'))
      if (srcs.has('agy') && srcs.has('orca')) source = 'orca+agy'
      else if (srcs.has('agy')) source = 'agy'
      if (geminiPlan) plan = geminiPlan
      const maxAt = Math.max(readAt, ...limits.map(l => l.at || 0))
      if (maxAt > 0) readAt = maxAt
    }

    if (id === 'opencode' && credit && Number.isFinite(credit.used) && credit.limit > 0) {
      money = {
        kind: 'credit',
        used: Math.max(0, credit.used),
        limit: credit.limit,
        remaining: Math.max(0, credit.limit - credit.used),
        currency: 'USD',
        start: credit.start || null,
        resetsAt: credit.resetsAt || null,
        estimate: true,
        label: 'Claude API credit'
      }
      if (!plan) plan = 'Claude API credit'
      if (credit.at) readAt = Math.max(readAt, credit.at)
      source = 'opencode'
    }

    // If a previously working provider of the SAME account cannot be read now, keep its last known values dimmed with reason & readAt.
    if (!limits.length && !money && sameAccountPrev && (sameAccountPrev.limits?.length || sameAccountPrev.money)) {
      limits = (sameAccountPrev.limits || []).map(l => ({ ...l, stale: true }))
      if (sameAccountPrev.money) money = { ...sameAccountPrev.money, stale: true }
      readAt = sameAccountPrev.readAt || readAt
      if (!fetching) {
        unreadable = true
        if (!reason) reason = accountsOk ? (cur?.reason || 'Could not read') : 'Could not read'
      }
      if (!accountsOk) plan = ''
    } else if (!accountsOk && cur) {
      limits = limits.map(l => ({ ...l, stale: true }))
      if (id === 'claude' || id === 'codex') plan = ''
    }

    // Mark stale limits and attach pace from series history.
    const acctId = Object.hasOwn(accountIds, id) ? accountIds[id] : undefined
    limits = limits.map(l => {
      const stale = !!l.stale || !!(l.resetsAt && l.resetsAt < now) || (l.at > 0 && now - l.at > 12 * HOUR)
      const pts = seriesPointsFor(series, id, acctId, l.window)
      const pace = computePace(pts, { now, resetsAt: l.resetsAt, left: l.left, stale })
      return {
        provider: id,
        window: l.window,
        label: l.label || windowLabel(l.window),
        minutes: l.minutes || null,
        used: l.used,
        left: l.left,
        resetsAt: l.resetsAt || null,
        notStarted: !!l.notStarted,
        at: l.at || readAt || 0,
        stale,
        source: l.source || 'orca',
        pace
      }
    }).sort((a, b) => (WIN_RANK[a.window] ?? 9) - (WIN_RANK[b.window] ?? 9) || a.window.localeCompare(b.window))

    const isConnected = !!(cur?.connected || limits.length || money || hasTok || hasRun || (sameAccountPrev && sameAccountPrev.connected))
    const name = cur?.name || sameAccountPrev?.name || providerDisplayName(id)
    const safeReason = fetching ? 'Loading…' : unreadable ? (ALLOWED_REASONS.has(reason) ? reason : 'Could not read') : ''
    if (isConnected) {
      connected.push({
        id,
        name,
        plan,
        connected: true,
        fetching,
        unreadable,
        reason: safeReason,
        readAt: readAt || Math.max(0, ...limits.map(l => l.at || 0)) || 0,
        source,
        accounts,
        running: { chats: run.chats || 0, workers: run.workers || 0 },
        limits,
        money
      })
    } else if (id !== 'opencode') {
      // Unconnected rate-limit provider: hidden, counted in footer ("N more agents... Which ones").
      unconnected.push({ id, name })
    }
  }

  return {
    providers: sortProviders(connected),
    unconnected: unconnected.sort((a, b) => a.name.localeCompare(b.name))
  }
}
