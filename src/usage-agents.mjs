// Normalizes every provider returned by `orca account list --json` (all 14 rate-limit providers,
// OpenCode, and any unknown future provider) into one uniform shape for Usage.
// Never forwards emails, account ids, organization names/ids or local paths.
import { computePace } from './usage-pace.mjs'
import { customPlanFor, extractGrokOAuthPlan, formatGenericPlanValue, formatProviderPlan, formatTrustedGrokCliPlan, opaquePlanAccountKey, resolveProviderPlan } from './usage-plans.mjs'

const DAY_MIN = 1440
const HOUR = 3600000
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const normEmail = v => typeof v === 'string' ? v.trim().toLowerCase() : ''
const normStr = v => typeof v === 'string' ? v.trim() : ''

const GENERIC_PROV_IDENTITY = /^(?:grok(?:\s+account)?|oauth|cli|account|default|unknown|none|null|undefined|system|user|local|anonymous|anon|guest|me|self)$/i
const looksLikeEmail = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+$/.test(v.trim())
const sameIdentityKind = (a, b) => looksLikeEmail(a) === looksLikeEmail(b)
function provenanceIdentityOf(meta) {
  const raw = normStr(meta?.authProvenance)
  if (!raw) return ''
  const m = /^(.+?)\s+\([^()]{1,64}\)\s*$/.exec(raw)
  const prefix = (m ? m[1] : raw).trim()
  return prefix && !GENERIC_PROV_IDENTITY.test(prefix) ? prefix : ''
}
function matchesAccountCue(acc, cue) {
  if (!isObj(acc) || !cue) return false
  const cueEmail = looksLikeEmail(cue)
  const cueLow = cue.toLowerCase()
  const vals = [acc.id, acc.email, acc.subject, acc.userId, acc.providerAccountId]
  return vals.some(v => {
    const s = normStr(v)
    return s && !GENERIC_PROV_IDENTITY.test(s) && looksLikeEmail(s) === cueEmail && s.toLowerCase() === cueLow
  })
}

// In-memory-only explicit identity conflict check between an active section and a reading's
// usageMetadata (normalized email, subject, organizationUuid, loginIdentity, authProvenance prefix,
// and internal metadata conflicts). Compares only comparable same-kind identifiers (matching Orca's
// Grok contract where loginIdentity prefers userId and authProvenance prefers email), while never
// treating different kinds as the same person across sessions. Never logs, serializes, or returns any identifier.
export function hasIdentityConflict(sec, secActive, reading) {
  if (!isObj(reading)) return false
  const meta = isObj(reading.usageMetadata) ? reading.usageMetadata : null
  const who = isObj(meta?.readingAccount) ? meta.readingAccount : null
  const metaAcct = isObj(meta?.account) ? meta.account : null
  const loginId = normStr(meta?.loginIdentity)
  const concreteLoginId = loginId && !GENERIC_PROV_IDENTITY.test(loginId) ? loginId : ''
  const provId = provenanceIdentityOf(meta)
  if (!who && !metaAcct && !concreteLoginId && !provId) return false

  const whoId = who && 'accountId' in who
    ? (typeof who.accountId === 'string' && who.accountId ? who.accountId : who.accountId === null ? null : undefined)
    : undefined
  const acctId = metaAcct && 'id' in metaAcct
    ? (typeof metaAcct.id === 'string' && metaAcct.id ? metaAcct.id : metaAcct.id === null ? null : undefined)
    : undefined
  if (whoId !== undefined && acctId !== undefined && whoId !== acctId) return true
  if (concreteLoginId && provId && sameIdentityKind(concreteLoginId, provId) && concreteLoginId.toLowerCase() !== provId.toLowerCase()) return true

  const readEmails = [
    normEmail(who?.email),
    normEmail(metaAcct?.email),
    looksLikeEmail(concreteLoginId) ? normEmail(concreteLoginId) : '',
    looksLikeEmail(provId) ? normEmail(provId) : ''
  ].filter(Boolean)
  if (new Set(readEmails).size > 1) return true
  const readSubjects = [normStr(who?.subject), normStr(metaAcct?.subject)].filter(Boolean)
  if (readSubjects.length > 1 && readSubjects[0] !== readSubjects[1]) return true
  const readOrgs = [normStr(who?.organizationUuid), normStr(metaAcct?.organizationUuid)].filter(Boolean)
  if (readOrgs.length > 1 && readOrgs[0] !== readOrgs[1]) return true
  const readUserIds = [
    normStr(who?.userId),
    normStr(metaAcct?.userId),
    concreteLoginId && !looksLikeEmail(concreteLoginId) ? concreteLoginId : '',
    provId && !looksLikeEmail(provId) ? provId : ''
  ].filter(Boolean)
  if (new Set(readUserIds.map(s => s.toLowerCase())).size > 1) return true

  if (!isObj(sec)) return false
  let secEmail = '', secSubject = '', secOrg = '', secUserId = ''
  let activeAcc = null
  if (secActive === null) {
    secEmail = normEmail(sec.currentAccount?.email || sec.systemDefaultEmail || sec.systemDefault?.email)
    secSubject = normStr(sec.currentAccount?.subject || sec.systemDefault?.subject)
    secOrg = normStr(sec.systemDefaultOrganizationUuid || sec.systemDefault?.organizationUuid)
    secUserId = normStr(sec.currentAccount?.userId || sec.systemDefault?.userId)
  } else if (typeof secActive === 'string' && secActive) {
    activeAcc = Array.isArray(sec.accounts) ? sec.accounts.find(a => a?.id === secActive) : null
    secEmail = normEmail(activeAcc?.email)
    secSubject = normStr(activeAcc?.subject)
    secOrg = normStr(activeAcc?.organizationUuid)
    secUserId = normStr(activeAcc?.userId)
  }
  if (secEmail && readEmails.some(e => e !== secEmail)) return true
  if (secSubject && readSubjects.some(s => s !== secSubject)) return true
  if (secOrg && readOrgs.some(o => o !== secOrg)) return true
  if (secUserId && readUserIds.some(u => u.toLowerCase() !== secUserId.toLowerCase())) return true
  // Check each concrete cue independently: a cue that does not belong to the active account
  // must never match a DIFFERENT account in sec.accounts (prevents mixed email/userId bleed).
  if (Array.isArray(sec.accounts) && (concreteLoginId || provId)) {
    const activeTarget = activeAcc || (secActive === null ? (sec.currentAccount || sec.systemDefault || null) : null)
    for (const cue of [concreteLoginId, provId].filter(Boolean)) {
      if (activeTarget && matchesAccountCue(activeTarget, cue)) continue
      for (const a of sec.accounts) {
        if (!a || a.id === secActive) continue
        if (matchesAccountCue(a, cue)) return true
      }
    }
  }
  return false
}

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
  '3p-weekly': 'Weekly · Claude & GPT models',
  'gpt-5h': '5-hour · GPT models',
  'gpt-weekly': 'Weekly · GPT models'
}

const WIN_RANK = { session: 0, 'gemini-5h': 0, weekly: 1, 'gemini-weekly': 1, fableWeekly: 2, monthly: 2, '3p-5h': 3, '3p-weekly': 4, 'gpt-5h': 5, 'gpt-weekly': 6 }
const DEFAULT_WIN_MINUTES = { session: 300, 'gemini-5h': 300, '3p-5h': 300, 'gpt-5h': 300, weekly: 10080, 'gemini-weekly': 10080, fableWeekly: 10080, '3p-weekly': 10080, 'gpt-weekly': 10080 }
const STANDARD_WINDOWS = ['session', 'weekly', 'fableWeekly', 'monthly']
const PLAN_MAX = 40
const AGY_GPT_RE = /(?:^|[^a-z0-9])gpt(?:[-_.\s]?(?:oss|\d+[a-z0-9.]*)?)?(?:[^a-z0-9]|$)/i
const AGY_SHARED_RE = /\bclaude\b|\bgemini\b|\b3p\b|third[- ]?party|\bother\b|\banthropic\b|&|\band\b|\/|\+|,/i
const AGY_CANON_POOLS = [
  [/^gemini(?:\s+models?)?$/i, 'Gemini Models'],
  [/^(?:claude\s+(?:and|&)\s+gpt|gpt\s+(?:and|&)\s+claude)(?:\s+models?)?$/i, 'Claude and GPT models'],
  [/^(?:(?:third[- ]?party|3p)\s+(?:and|&)\s+gpt|gpt\s+(?:and|&)\s+(?:third[- ]?party|3p))(?:\s+models?)?$/i, 'Third-party and GPT models'],
  [/^gpt[- ]?oss(?:\s+models?)?$/i, 'GPT-OSS'],
  [/^gpt\s+models?$/i, 'GPT models'],
  [/^gpt$/i, 'GPT'],
  [/^claude(?:\s+models?)?$/i, 'Claude models'],
  [/^(?:third[- ]?party|3p)(?:\s+models?)?$/i, 'Third-party models']
]
const TRUSTED_WINDOW_KEY_RE = /^(?:bucket-\d{1,2}|limit|5h|five[-_]?hour|7d|30d|24h|1h|daily|hourly|weekly|monthly|session|(?:chat|completions|code[_-]?review|codeReview|premium[_-]?interactions|premiumInteractions|fast|slow|standard|bonus|extra|spark|agent|autocomplete|tab|composer|flash|pro|ultra|nano|lite|opus|sonnet|haiku|fable)(?:[-_](?:5h|five[-_]?hour|weekly|7d|monthly|30d|daily|24h|hourly|1h|session)|(?:Weekly|Monthly|Daily|Hourly|Session|5h))?|(?:gemini|claude|gpt|codex)(?:[-_](?:\d+(?:\.\d+)?[-_])?(?:pro|flash|ultra|nano|lite|neon|helium|hydrogen|carbon|exp|preview|thinking|image|audio|live|orchestrator|opus|sonnet|haiku|fable|oss(?:[-_]\d{1,3}b)?|mini|max|codex))+(?:[-_](?:5h|five[-_]?hour|weekly|7d|monthly|30d|daily|24h|hourly|1h|session))?)$/i
const TRUSTED_SIMPLE_LABEL_RE = /^(?:5-hour|five\s*hour|weekly|monthly|daily|hourly|\d{1,2}-hour|\d{1,3}m|\d{1,2}-day|(?:flash|pro|ultra|nano|lite|chat|completions|code\s*review|premium\s*interactions|fast|slow|standard|bonus|extra|spark|agent|autocomplete|tab|composer|limit|third-party|opus|sonnet|haiku|fable|(?:gemini|claude|gpt|codex)(?:\s+(?:\d+(?:\.\d+)?\s+)?(?:pro|flash|ultra|nano|lite|neon|helium|hydrogen|carbon|opus|sonnet|haiku|fable|oss(?:\s+\d{1,3}b)?|mini|max|models?))+)(?:\s+(?:5-hour|five\s*hour|weekly|monthly|daily|hourly))?)$/i

// Strict allow-list for Antigravity pool group names: strips control/bidi chars, emails,
// paths, keys, UUIDs and hex tokens, then permits ONLY trusted canonical pool names.
// Arbitrary/unrecognized names (tenant, user, or project strings) are never echoed.
export function canonicalAgyPoolGroup(raw, { strict = false } = {}) {
  const clean = sanitizeText(String(raw || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' '), 48)
  if (!clean) return ''
  for (const [re, canon] of AGY_CANON_POOLS) {
    if (re.test(clean)) return canon
  }
  if (strict) return ''
  const hasGem = /^gemini\b/i.test(clean) && !AGY_GPT_RE.test(clean) && !/\bclaude\b|\b3p\b|third[- ]?party/i.test(clean)
  if (hasGem) return 'Gemini Models'
  const hasGpt = AGY_GPT_RE.test(clean)
  const hasClaude = /\bclaude\b/i.test(clean)
  const has3p = /\b3p\b|third[- ]?party/i.test(clean)
  const hasSharedSep = AGY_SHARED_RE.test(clean)
  if (hasGpt && hasClaude) return 'Claude and GPT models'
  if (hasGpt && has3p) return 'Third-party and GPT models'
  if (hasGpt && !hasSharedSep) return /\bgpt[- ]?oss\b/i.test(clean) ? 'GPT-OSS' : 'GPT models'
  if (hasGpt && hasSharedSep) return ''
  if (hasClaude) return 'Claude models'
  if (has3p) return 'Third-party models'
  return ''
}

export function canonicalWindowKey(rawKey, fallback = 'limit') {
  const key = String(rawKey || '').trim()
  if (!key) return fallback
  if (Object.hasOwn(WINDOW_LABELS, key)) return key
  if (TRUSTED_WINDOW_KEY_RE.test(key)) return key
  return fallback
}

function extractPoolGroup(rawName = '', rawGroup = '') {
  const g = canonicalAgyPoolGroup(rawGroup)
  if (g) return g
  const n = sanitizeText(String(rawName || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' '), 64)
  if (!n) return ''
  // Strip window suffix/prefix from Orca's "${group} · ${window}" or "${window} · ${group}" forms.
  const parts = n.split(/\s*[·•]\s*/).map(s => s.trim()).filter(Boolean)
  const isWinPart = s => /^(?:five[-_ ]?hour|5[-_ ]?h(?:our)?|weekly|7[-_ ]?d(?:ay)?|monthly|session)(?:\s+limit(?:\s+remaining)?)?$/i.test(s)
  const nonWin = parts.filter(p => !isWinPart(p))
  const cand = nonWin.length
    ? nonWin.join(' · ').slice(0, 48).trim()
    : n.replace(/\b(?:five[-_ ]?hour|5[-_ ]?h(?:our)?|weekly|7[-_ ]?d(?:ay)?|limit\s+remaining)\b/gi, '').replace(/^[\s·•:-]+|[\s·•:-]+$/g, '').trim().slice(0, 48).trim()
  return canonicalAgyPoolGroup(cand)
}

// Classifies an Antigravity bucket for internal GPT quota proof without guessing from bare `3p-*` keys.
// Accepts ONLY trusted canonical pool names and never echoes arbitrary/sensitive text.
// Returns { poolGroup, gptPool: 'dedicated' | 'shared' | null }.
export function classifyAgyGptPool(windowKey = '', rawName = '', rawGroup = '') {
  const w = String(windowKey || '').trim()
  const poolGroup = extractPoolGroup(rawName, rawGroup)
  const isGeminiPrimary = /^gemini(?:-|$)/i.test(w) || poolGroup === 'Gemini Models'
  if (isGeminiPrimary) return { poolGroup, gptPool: null }
  if (poolGroup === 'Claude and GPT models' || poolGroup === 'Third-party and GPT models') {
    return { poolGroup, gptPool: 'shared' }
  }
  if (poolGroup === 'GPT' || poolGroup === 'GPT models' || poolGroup === 'GPT-OSS') {
    return { poolGroup, gptPool: 'dedicated' }
  }
  const hasExplicitGptKey = /^gpt(?:[-_]|$)/i.test(w)
  if (hasExplicitGptKey && !poolGroup) {
    return { poolGroup: 'GPT', gptPool: 'dedicated' }
  }
  return { poolGroup, gptPool: null }
}

// Classifies a limit window into its provider's main quota pool ('primary') vs an optional/separate
// model pool ('extra', such as Antigravity's third-party Claude & GPT 3p pool, internal GPT pool, or Claude's Fable pool).
// Primary pool includes BOTH short (5-hour) and long (weekly/monthly) windows of the provider's own models.
export function limitPool(provider, window, label = '', group = '') {
  const p = String(provider || '').trim().toLowerCase()
  const w = String(window || '').trim()
  const l = String(label || '').trim()
  const g = String(group || '').trim()
  if (p === 'antigravity' || p === 'gemini') {
    if (w === 'gemini-5h' || w === 'gemini-weekly') return 'primary'
    if (w === '3p-5h' || w === '3p-weekly' || w === 'gpt-5h' || w === 'gpt-weekly') return 'extra'
    if (/^(?:3p(?:[-_]|$)|third[-_ ]?party|claude|gpt|codex|openai|extra[-_]|additional[-_])/i.test(w)) return 'extra'
    if (/(?:\b3p\b|third[- ]?party|\bclaude\b|\bgpt\b|\bcodex\b|\bopenai\b)/i.test(l + ' ' + g)) return 'extra'
    return 'primary'
  }
  if (p === 'claude') {
    if (w === 'fableWeekly' || /^(?:fable|extra[-_]|additional[-_])/i.test(w)) return 'extra'
    return 'primary'
  }
  if (/^(?:3p[-_]|gpt[-_]|extra[-_]|additional[-_]|code[-_]?review)/i.test(w)) return 'extra'
  return 'primary'
}

// Normalizes raw Antigravity bucket keys/names/groups into canonical window ids (gemini-5h, gemini-weekly,
// 3p-5h, 3p-weekly, gpt-5h, gpt-weekly) when clearly matching pool windows, while preserving distinct
// model sub-bucket keys (e.g. gemini-pro vs gemini-flash) and keeping dedicated GPT separate from 3p.
function normalizeAgyBucketKey(rawKey, rawName, rawGroup, minutes) {
  const key = String(rawKey || '').trim()
  if (key === 'gemini-5h' || key === 'gemini-weekly' || key === '3p-5h' || key === '3p-weekly' || key === 'gpt-5h' || key === 'gpt-weekly') return key
  const hay = [key, String(rawName || ''), String(rawGroup || '')].join(' ').toLowerCase()
  const is5h = /5\s*h|five[-_ ]?hour/.test(hay) || minutes === 300
  const isWk = /week|7\s*d/.test(hay) || minutes === 10080
  const gptInfo = classifyAgyGptPool(key, rawName, rawGroup)
  if (gptInfo.gptPool === 'dedicated') {
    if (is5h) return 'gpt-5h'
    if (isWk) return 'gpt-weekly'
    return key
  }
  const is3p = /\b3p\b|third[- ]?party|\bclaude\b|\bgpt\b|\bcodex\b|\bopenai\b/.test(hay)
  const isGem = /\bgemini\b/.test(hay)
  if (is3p && is5h) return '3p-5h'
  if (is3p && isWk) return '3p-weekly'
  if (is3p) return key
  // Preserve distinct model sub-buckets (e.g. gemini-pro, gemini-flash, gemini-2.5-pro).
  if (/^gemini[-_](?!5h$|weekly$|five|week|7d$)/i.test(key)) return key
  if (Object.hasOwn(WINDOW_LABELS, key)) return key
  if (isGem && is5h) return 'gemini-5h'
  if (isGem && isWk) return 'gemini-weekly'
  return key
}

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
  return formatGenericPlanValue(planType)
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

function trustedRawLabel(rawName) {
  const clean = sanitizeText(String(rawName || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' '), 48)
  if (!clean) return ''
  const norm = clean.replace(/\bFive Hour\b/i, '5-hour').replace(/\bClaude and GPT\b/i, 'Claude & GPT')
  if (TRUSTED_SIMPLE_LABEL_RE.test(norm)) return norm
  const parts = norm.split(/\s*[·•]\s*/).map(s => s.trim()).filter(Boolean)
  if (parts.length === 2) {
    const okPart = s => TRUSTED_SIMPLE_LABEL_RE.test(s) || !!canonicalAgyPoolGroup(s, { strict: true })
    if (okPart(parts[0]) && okPart(parts[1])) return parts.join(' · ')
  }
  return ''
}

function durationFallbackLabel(minutes) {
  const mins = Number(minutes)
  if (!Number.isFinite(mins) || mins <= 0) return 'Limit'
  if (mins === 300) return '5-hour'
  if (mins === 10080) return 'Weekly'
  if (mins === 43200) return 'Monthly'
  if (mins % 1440 === 0) return `${mins / 1440}-day`
  if (mins % 60 === 0) return `${mins / 60}-hour`
  return `${mins}m`
}

export function windowLabel(window, rawName = '', minutes = null) {
  if (window === 'session' && Number(minutes) > 0 && Number(minutes) !== 300) {
    const mins = Number(minutes)
    if (mins % 60 === 0) return `${mins / 60}-hour`
    return `${mins}m`
  }
  if (typeof window === 'string' && Object.hasOwn(WINDOW_LABELS, window)) return WINDOW_LABELS[window]
  const safeRaw = trustedRawLabel(rawName)
  if (safeRaw) return safeRaw
  const w = typeof window === 'string' ? canonicalWindowKey(window, '') : ''
  if (!w || w === 'limit' || /^bucket-\d{1,2}$/.test(w)) return durationFallbackLabel(minutes)
  if (/^5h$/i.test(w)) return '5-hour'
  if (/^7d$/i.test(w)) return 'Weekly'
  if (/^30d$/i.test(w)) return 'Monthly'
  if (/^24h$/i.test(w) || /^daily$/i.test(w)) return 'Daily'
  if (/^1h$/i.test(w) || /^hourly$/i.test(w)) return 'Hourly'
  return w.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase()) || durationFallbackLabel(minutes)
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

function hasSystemDefaultAuth(sec) {
  if (!isObj(sec)) return false
  if (sec.systemDefault?.hasAuth === true) return true
  if (sec.systemDefault?.hasAuth === false) return false
  return !!sec.systemDefaultEmail && !sec.systemDefaultNeedsSignIn
}

function hasSharedAuth(sec) {
  if (!isObj(sec)) return false
  if (hasSystemDefaultAuth(sec)) return true
  const cur = sec.currentAccount
  if (!isObj(cur)) return false
  return cur.identityKnown === true
    || (typeof cur.subject === 'string' && !!cur.subject.trim())
    || (typeof cur.email === 'string' && !!cur.email.trim())
    || (typeof cur.authMethod === 'string' && !!cur.authMethod.trim())
}

// Resolves a provider section's active account id consistently across usage-accounts.mjs and
// usage-agents.mjs: returns a validated managed id string, null for a verified shared/system-default
// sign-in, or undefined when signed out, malformed, or absent from an explicit accounts array.
export function resolveActiveAccountId(section, { requireAccounts = false } = {}) {
  if (!isObj(section)) return undefined
  const hasAccounts = section.accounts !== undefined
  if (hasAccounts && !Array.isArray(section.accounts)) return undefined
  if (requireAccounts && !hasAccounts) return undefined
  const id = section.activeAccountId
  if (typeof id === 'string') {
    if (!id || id.trim() !== id || id === 'default' || id.includes('|')) return undefined
    if (hasAccounts) return section.accounts.some(a => a?.id === id) ? id : undefined
    return id
  }
  if (id === null) return hasSharedAuth(section) ? null : undefined
  return undefined
}

function accountSummary(section) {
  if (!isObj(section)) return null
  const list = Array.isArray(section.accounts) ? section.accounts : []
  const hasSys = hasSharedAuth(section)
  const hasSysDef = hasSystemDefaultAuth(section)
  const id = section.activeAccountId
  if (!list.length) return hasSys ? { count: 1, active: 1 } : null
  const total = list.length + (hasSysDef ? 1 : 0)
  const idx = typeof id === 'string' && id ? list.findIndex(a => a?.id === id) : -1
  if (idx >= 0) return { count: total, active: idx + 1 }
  if (id === null && hasSys) return { count: list.length + 1, active: 1 }
  return { count: total, active: 0 }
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

function sanitizeWindowKey(rawKey, fallback = 'limit') {
  const key = String(rawKey || '').trim()
  if (!key) return fallback
  if (Object.hasOwn(WINDOW_LABELS, key)) return key
  const cleaned = sanitizeText(key, 48)
  if (!cleaned || cleaned !== key.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 48).trim()) {
    return fallback
  }
  return cleaned
}

const isGeminiModelSubBucket = w => /^gemini[-_](?!5h$|weekly$|five|week|7d$)/i.test(String(w || '').trim())
const agyCycleOf = l => {
  if (l.window === 'gemini-5h') return '5h'
  if (l.window === 'gemini-weekly') return 'weekly'
  const mins = Number(l.minutes) || 0
  if (mins > 0 && mins <= 360) return '5h'
  if (mins >= 1440) return 'weekly'
  const text = `${l.window || ''} ${l.label || ''}`
  if (/5\s*h|five[-_ ]?hour/i.test(text)) return '5h'
  if (/week|7\s*d/i.test(text)) return 'weekly'
  return null
}

function agyWindowLabel(window, poolGroup, gptPool, rawName = '', minutes = null) {
  const safePool = canonicalAgyPoolGroup(poolGroup, { strict: true })
  if (window === '3p-5h' || window === '3p-weekly') {
    const winPart = window === '3p-5h' ? '5-hour' : 'Weekly'
    if (gptPool === 'shared' && safePool === 'Claude and GPT models') return WINDOW_LABELS[window]
    if (safePool) return `${winPart} · ${safePool}`
    return `${winPart} · Third-party`
  }
  if (window === 'gpt-5h' || window === 'gpt-weekly') {
    const winPart = window === 'gpt-5h' ? '5-hour' : 'Weekly'
    if (safePool && !/^gpt(?:\s+models)?$/i.test(safePool)) return `${winPart} · ${safePool}`
    return WINDOW_LABELS[window]
  }
  return windowLabel(window, rawName, minutes)
}

export function canonicalLimitLabel(provider, window, poolGroup = '', gptPool = null, rawLabel = '', minutes = null) {
  if (provider === 'antigravity') return agyWindowLabel(window, poolGroup, gptPool, rawLabel, minutes)
  return windowLabel(window, rawLabel, minutes)
}

function parseWindowObj(provider, windowKey, obj, at, stale, rawName = '', fallbackKey = 'limit', rawGroup = '') {
  if (!isObj(obj) || typeof obj.usedPercent !== 'number' || !Number.isFinite(obj.usedPercent)) return null
  if (obj.usedPercent < 0 || obj.usedPercent > 100) return null
  const minutes = Number(obj.windowMinutes) > 0 ? Number(obj.windowMinutes) : null
  const safeKey = sanitizeWindowKey(windowKey, fallbackKey)
  const normKey = provider === 'antigravity' ? normalizeAgyBucketKey(safeKey, rawName, rawGroup, minutes) : safeKey
  const window = canonicalWindowKey(provider === 'codex' && normKey === 'session' && minutes >= 20 * DAY_MIN ? 'monthly' : normKey, fallbackKey)
  const used = obj.usedPercent
  const resetsAt = typeof obj.resetsAt === 'number' && Number.isFinite(obj.resetsAt) && obj.resetsAt > 0 ? obj.resetsAt : null
  const pool = limitPool(provider, window, rawName || '', rawGroup)
  const gptMeta = provider === 'antigravity' && pool === 'extra' ? classifyAgyGptPool(safeKey, rawName, rawGroup) : null
  const label = canonicalLimitLabel(provider, window, gptMeta?.poolGroup || '', gptMeta?.gptPool ?? null, rawName, minutes)
  return {
    provider,
    window,
    rawWindow: safeKey,
    pool,
    ...(gptMeta?.poolGroup ? { poolGroup: gptMeta.poolGroup } : {}),
    ...(gptMeta ? { gptPool: gptMeta.gptPool } : {}),
    label,
    minutes,
    used,
    left: 100 - used,
    resetsAt,
    at,
    stale: !!stale || !(at > 0),
    source: 'orca'
  }
}

export function extractReadingLimits(provider, reading) {
  if (!isObj(reading)) return []
  const at = Number.isFinite(reading.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : 0
  const stale = reading.status !== 'ok'
  const byWin = new Map()
  // Deterministic merge on duplicate identical window keys: keep fresher, else tighter (higher used / lower left)
  // so output never depends on input array order.
  const push = item => {
    if (!item) return
    const prev = byWin.get(item.window)
    if (!prev) { byWin.set(item.window, item); return }
    if (prev.stale && !item.stale) { byWin.set(item.window, item); return }
    if (!prev.stale && item.stale) return
    if (item.used > prev.used) byWin.set(item.window, item)
  }

  // Buckets first when present and populated (e.g. Antigravity buckets, Gemini CLI Flash/Pro buckets, Copilot buckets).
  if (Array.isArray(reading.buckets) && reading.buckets.length) {
    for (let i = 0; i < reading.buckets.length; i++) {
      const b = reading.buckets[i]
      if (!isObj(b) || typeof b.usedPercent !== 'number' || !Number.isFinite(b.usedPercent)) continue
      const key = typeof b.id === 'string' && b.id.trim() ? b.id.trim()
        : typeof b.windowName === 'string' && b.windowName.trim() ? b.windowName.trim()
        : `bucket-${i + 1}`
      const rawName = typeof b.name === 'string' && b.name.trim() ? b.name : (typeof b.windowName === 'string' ? b.windowName : '')
      const rawGroup = typeof b.group === 'string' ? b.group : ''
      push(parseWindowObj(provider, key, b, at, stale, rawName, `bucket-${i + 1}`, rawGroup))
    }
  }

  // Standard windows (skip top-level antigravity/gemini summary windows when buckets already provided breakdown rows).
  if (!((provider === 'antigravity' || provider === 'gemini') && byWin.size)) {
    for (const w of STANDARD_WINDOWS) {
      if (isObj(reading[w])) push(parseWindowObj(provider, w, reading[w], at, stale))
    }
  }

  // Unknown window keys on an unfamiliar provider: any object field with numeric usedPercent.
  if (!byWin.size) {
    let unkIdx = 0
    for (const [k, v] of Object.entries(reading)) {
      if (STANDARD_WINDOWS.includes(k) || k === 'usageMetadata' || k === 'extraUsage' || k === 'prepaidBalance' || k === 'apiSpend') continue
      if (isObj(v) && typeof v.usedPercent === 'number' && Number.isFinite(v.usedPercent)) {
        unkIdx++
        push(parseWindowObj(provider, k, v, at, stale, '', `bucket-${unkIdx}`))
      }
    }
  }
  return [...byWin.values()]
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
      const mismatched = !!(connected && entry?.mismatched)
      out[id] = {
        id,
        name: providerDisplayName(id),
        plan: connected && !mismatched ? ((id === 'claude' ? claudePlan : codexPlan) || entry?.plan || '') : '',
        planBy: connected && !mismatched ? (entry?.planBy || 'orca') : '',
        status: typeof reading?.status === 'string' ? reading.status : (connected ? 'ok' : 'unavailable'),
        connected,
        fetching: connected && fetching && !limits.length,
        unreadable: connected && !mismatched && !okStatus && !fetching,
        mismatched,
        reason: connected && !mismatched && !okStatus ? sanitizeReason(reading) : (connected && fetching ? 'Loading…' : ''),
        readAt: connected && !mismatched ? at : 0,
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
      const hasSec = isObj(sec) && (sec.accounts !== undefined || Object.hasOwn(sec, 'activeAccountId'))
      const secActive = hasSec ? resolveActiveAccountId(sec) : undefined
      if (!isObj(reading)) {
        const hasAuth = hasSec ? secActive !== undefined : !!acc?.count
        out[id] = {
          id, name: providerDisplayName(id), plan: '', status: 'unavailable',
          connected: hasAuth, fetching: false, unreadable: false, mismatched: false, reason: '', readAt: 0, source: 'orca',
          accounts: acc, limits: [], money: null
        }
        continue
      }
      const status = typeof reading.status === 'string' ? reading.status : 'unavailable'
      const failKind = normalizeKind(reading.usageMetadata?.failureKind)
      const cfgFlag = rl[id + 'AuthConfigured'] === true || rl[id + 'ApiKeyConfigured'] === true || rl[id + 'CookieConfigured'] === true || rl[id + 'PlanApiKeyConfigured'] === true
      const hasAuth = cfgFlag || (hasSec ? secActive !== undefined : !!acc?.count)
      const isFetching = status === 'fetching'
      const explicitSignedOut = (status === 'unavailable' && DISCONNECTED_KINDS.has(failKind)) || (hasSec && secActive === undefined && !cfgFlag)

      // Reject readings belonging to a different account than the active one (including shared null vs individual id).
      // For shared logins (secActive === null), require explicit null account metadata on the reading instead of guessing.
      const who = reading.usageMetadata?.readingAccount
      const metaAcct = reading.usageMetadata?.account
      const readingAccId = isObj(who) && 'accountId' in who
        ? (typeof who.accountId === 'string' && who.accountId ? who.accountId : who.accountId === null ? null : undefined)
        : (isObj(metaAcct) && 'id' in metaAcct
          ? (typeof metaAcct.id === 'string' && metaAcct.id ? metaAcct.id : metaAcct.id === null ? null : undefined)
          : undefined)
      const multiAccounts = (acc?.count || 0) > 1
      const idMismatch = secActive === null
        ? readingAccId !== null
        : (readingAccId !== undefined ? readingAccId !== secActive : multiAccounts)
      const mismatched = !explicitSignedOut && (
        (hasSec && secActive !== undefined && idMismatch)
        || hasIdentityConflict(hasSec ? sec : null, secActive, reading)
      )

      if (explicitSignedOut) {
        out[id] = {
          id, name: providerDisplayName(id), plan: '', status,
          connected: false, fetching: false, unreadable: false, mismatched: false, reason: '', readAt: 0, source: 'orca',
          accounts: acc, limits: [], money: null
        }
        continue
      }
      if (mismatched) {
        out[id] = {
          id, name: providerDisplayName(id), plan: '', status,
          connected: true, fetching: isFetching, unreadable: false, mismatched: true, reason: isFetching ? 'Loading…' : '', readAt: 0, source: 'orca',
          accounts: acc, limits: [], money: null
        }
        continue
      }

      const limits = extractReadingLimits(id, reading)
      const money = extractMoney(id, reading)
      const at = Number.isFinite(reading.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : 0
      const signedOut = (status === 'unavailable' && (!hasAuth && !limits.length && !money))
        || (isFetching && !hasAuth && !limits.length && !money)
      const connected = status === 'ok' || limits.length > 0 || !!money || !signedOut
      const fetching = connected && isFetching && !limits.length && !money
      const unreadable = connected && status !== 'ok' && !isFetching
      const autoPlan = formatProviderPlan(id, reading.planType) || (id === 'grok' ? extractGrokOAuthPlan(reading) : '')
      out[id] = {
        id,
        name: providerDisplayName(id),
        plan: autoPlan,
        planBy: autoPlan ? 'orca' : '',
        status,
        connected,
        fetching,
        unreadable,
        mismatched: false,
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
        connected: true, fetching: false, unreadable: true, mismatched: false, reason: 'Could not read',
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

const MULTI_ACCOUNT_PROVIDERS = new Set(['claude', 'codex', 'antigravity'])

function seriesEntryFor(series, provider, accountId, window, { host = 'local', source = 'orca', pool } = {}) {
  if (!isObj(series) || !provider || !window) return null
  if (source && source !== 'orca') return null
  const wantProv = normalizeAgentKey(provider) || provider
  // Unattributed `default` history entries in `orca-usage-readings.json` carry no principal id,
  // so shared/system-default logins (`accountId === null`) must NEVER adopt on-disk `default` series
  // to overwrite current readings or compute pace. Only stable non-default managed account ids match.
  if (accountId === null) return null
  const targetAccount = typeof accountId === 'string' && accountId ? accountId : ''
  if (targetAccount === 'default') return null
  if (!targetAccount && MULTI_ACCOUNT_PROVIDERS.has(wantProv)) return null
  const matches = []
  for (const [k, s] of Object.entries(series)) {
    const parts = k.split('|')
    if (parts.length !== 4) continue
    const [entryHost, p, acc, w] = parts
    if (host && entryHost !== host) continue
    if (acc === 'default' || (s?.source && s.source !== source) || (pool && s?.pool && s.pool !== pool)) continue
    if (!(p === provider || normalizeAgentKey(p) === wantProv) || w !== window || !Array.isArray(s?.points)) continue
    if (targetAccount && acc !== targetAccount) continue
    matches.push({ points: s.points, windowMinutes: Number(s?.windowMinutes) > 0 ? Number(s.windowMinutes) : null })
  }
  return matches.length === 1 ? matches[0] : null
}

// Finds the matching points array in `orca-usage-readings.json` series for (host, provider, accountId, window).
// Normalizes Orca kebab-case provider keys (e.g. `opencode-go`, `mistral-vibe`) to match camelCase provider ids.
// Never mixes histories across different hosts or reading sources (e.g. `agy` vs `orca`), and withholds pace
// (returns null) whenever the host/source match is missing or ambiguous.
export function seriesPointsFor(series, provider, accountId, window, opts = {}) {
  return seriesEntryFor(series, provider, accountId, window, opts)?.points || null
}

// Decide the cycle before applying the reset tolerance. A nearby reset may
// already have passed, and the newest reading may belong to the next window.
// null withholds a disputed window from all consumers, including alerts.
function reconcileCycle(l, entry, minutes, now) {
  if (!entry?.points.length || !l.at || l.stale || !l.resetsAt || now - l.at > 12 * HOUR ||
      (entry.windowMinutes && minutes && entry.windowMinutes !== minutes)) return l
  const tolerance = 10 * 60000
  let newest = null, ended = 0, conflict = false
  for (const point of entry.points) {
    if (!Array.isArray(point)) continue
    const [time, used, reset] = point
    if (!Number.isFinite(time) || !Number.isFinite(used) || !Number.isFinite(reset) || used < 0 || used > 100) continue
    const at = time > 1e12 ? time : time * 1000
    const resetsAt = reset > 1e12 ? reset : reset * 1000
    if (at <= l.at || at > now || resetsAt <= at || (minutes && resetsAt - at > minutes * 60000 + tolerance)) continue
    if (resetsAt <= now && Math.abs(resetsAt - l.resetsAt) <= tolerance) ended = Math.max(ended, resetsAt)
    if (!newest || at > newest.at) {
      newest = { at, used, resetsAt }
      conflict = false
    } else if (at === newest.at && (used !== newest.used || resetsAt !== newest.resetsAt)) conflict = true
  }
  if (!newest) return l
  if (conflict) return null
  const { at, used, resetsAt } = newest
  const close = Math.abs(resetsAt - l.resetsAt) <= tolerance
  if (resetsAt <= now) return null
  if (ended || l.resetsAt <= now) {
    // Only a complete new window observed after the previous reset can
    // replace the old reading. Never carry its deadline or burn rate over.
    const boundary = ended || l.resetsAt
    const start = resetsAt - minutes * 60000
    if (!minutes || !entry.windowMinutes || close || start < boundary || start > at) return null
    return { ...l, at, used, left: 100 - used, resetsAt }
  }
  if (!close) {
    // A full window starting near the pending reset is not proof that it
    // already happened. Wait for another reading rather than alerting.
    const start = resetsAt - minutes * 60000
    return minutes && Math.abs(start - l.resetsAt) <= tolerance ? null : l
  }
  // Keep non-exhausted live readings authoritative within the same cycle.
  return used === 100 ? { ...l, used, left: 0, at, resetsAt } : l
}

// Builds the final connected providers list + unconnected summary list, attaching pace, agy quotas,
// OpenCode credit, token presence and running counts.
export function buildProviderViews({
  parsed = {},
  previous = {},
  accountKeys = {},
  sharedObs = {},
  series = null,
  accountIds = {},
  agyLimits = [],
  geminiPlan = '',
  grokPlan = '',
  credit = null,
  tokenProviders = new Set(),
  runningByAgent = {},
  now = Date.now(),
  accountsOk = true,
  customPlans = {},
  planBindings = null,
  planAccountKeys = {},
  planTargets = {},
  managedRosters = {},
  askGemini = 'limits'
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
    const accountFailNoCarry = !accountsOk && id !== 'claude' && id !== 'codex'
    const wasConnectedOnFail = accountFailNoCarry && !!(cur?.connected || prevWrap?.provider?.connected)
    // Only recover cached values from `previous` when the current read is confirmed to be the SAME
    // active account (or for Claude/Codex on a failed list read where view() preserves stale limits).
    const sameAccountPrev = !accountFailNoCarry && prevWrap && (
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
    let planBy = cur?.planBy || ''
    let money = cur?.money ? { ...cur.money } : null
    let readAt = cur?.readAt || 0
    let fetching = !!cur?.fetching
    let unreadable = !!cur?.unreadable
    let reason = cur?.reason || ''
    const accounts = accountsOk ? (cur?.accounts || sameAccountPrev?.accounts || null) : null

    if (id === 'antigravity') {
      const signedOut = accountsOk && cur && !cur.connected && !cur.limits?.length
      const agyBlocked = signedOut || !!cur?.mismatched || !accountsOk
      if (!agyBlocked) {
        const byWin = new Map(limits.map(l => [l.window, l]))
        // Preserve original raw bucket key -> normalized live limit mapping so a raw-key series entry
        // (e.g. `slot-x` whose live bucket normalized to `3p-5h` extra) never resurrects as a primary limit.
        const byRawWin = new Map()
        for (const l of limits) if (l.rawWindow) byRawWin.set(l.rawWindow, l)
        const hasLiveOk = cur?.status === 'ok' && limits.length > 0
        let agyFallbackIdx = 0
        for (const l of agyLimits || []) {
          if (!l?.window) continue
          const prevLim = byWin.get(l.window) || byRawWin.get(l.window)
          // Never overwrite a non-stale Orca account-list reading with an older or series-file fallback.
          if (prevLim && !prevLim.stale && (l.fromSeries || l.stale || (prevLim.at > 0 && l.at > 0 && l.at < prevLim.at))) continue
          // Do not inject already-expired series-file ghosts for absent windows when live Orca returned ok buckets.
          if (l.fromSeries && hasLiveOk && !prevLim && l.resetsAt && l.resetsAt <= now) continue
          let fallbackWin = 'limit'
          if (!prevLim && !canonicalWindowKey(l.window, '')) {
            do { agyFallbackIdx++; fallbackWin = `bucket-${agyFallbackIdx}` } while (byWin.has(fallbackWin))
          }
          const targetWin = prevLim ? prevLim.window : canonicalWindowKey(l.window, fallbackWin)
          const pool = prevLim ? prevLim.pool : limitPool(id, targetWin, l.label || '', l.poolGroup || '')
          const rawPoolGroup = l.poolGroup !== undefined ? l.poolGroup : (prevLim?.poolGroup || '')
          const poolGroup = canonicalAgyPoolGroup(rawPoolGroup, { strict: true }) || canonicalAgyPoolGroup(rawPoolGroup)
          const gptPool = pool === 'extra'
            ? (l.gptPool !== undefined
              ? (l.gptPool === 'shared' ? (poolGroup === 'Claude and GPT models' || poolGroup === 'Third-party and GPT models' ? 'shared' : null)
                : l.gptPool === 'dedicated' ? 'dedicated' : null)
              : (prevLim?.gptPool !== undefined ? prevLim.gptPool : (l.fromSeries ? null : classifyAgyGptPool(targetWin, l.label || '', poolGroup).gptPool)))
            : undefined
          const label = l.fromSeries && !prevLim && (targetWin === '3p-5h' || targetWin === '3p-weekly')
            ? agyWindowLabel(targetWin, '', null)
            : (prevLim?.label || agyWindowLabel(targetWin, poolGroup, gptPool ?? null, l.label || '', l.minutes))
          const markStale = !!l.stale || ((!!cur?.unreadable || !!cur?.fetching || (hasLiveOk && !prevLim)) && !!l.fromSeries)
          byWin.set(targetWin, {
            ...l,
            window: targetWin,
            rawWindow: prevLim?.rawWindow || l.rawWindow || l.window,
            label,
            pool,
            ...(poolGroup ? { poolGroup } : {}),
            ...(gptPool !== undefined ? { gptPool } : {}),
            stale: markStale
          })
        }
        limits = [...byWin.values()]
        const srcs = new Set(limits.map(l => l.source || 'orca'))
        if (srcs.has('agy') && srcs.has('orca')) source = 'orca+agy'
        else if (srcs.has('agy')) source = 'agy'
        if (!plan && geminiPlan) { plan = geminiPlan; planBy = 'agy' }
        const maxAt = Math.max(readAt, ...limits.map(l => l.at || 0))
        if (maxAt > 0) readAt = maxAt
      }
    }

    if (id === 'grok' && !plan && grokPlan && accountsOk && cur?.connected && !cur?.mismatched && !cur?.unreadable && !cur?.fetching && cur?.status === 'ok') {
      const trustedGrok = formatTrustedGrokCliPlan(grokPlan)
      if (trustedGrok) { plan = trustedGrok; planBy = 'grokCli' }
    }

    const hasCredit = !!(id === 'opencode' && credit && Number.isFinite(credit.used) && credit.limit > 0)
    if (hasCredit) {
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
      if (credit.at) readAt = Math.max(readAt, credit.at)
      source = 'opencode'
    }

    // When `orca account list` fails, never carry over unverified limits, balances, or plan names for
    // providers whose active account cannot be verified; keep connected rows in a safe unreadable state
    // so the layout does not collapse or jump.
    if (accountFailNoCarry) {
      limits = []
      plan = ''
      planBy = ''
      if (!hasCredit) {
        money = null
        readAt = 0
        fetching = false
        if (wasConnectedOnFail || hasTok || hasRun) {
          unreadable = true
          reason = 'Could not read'
        }
      }
    } else if (!limits.length && !money && !cur?.mismatched && (!accountsOk || cur?.unreadable || cur?.fetching) && sameAccountPrev && (sameAccountPrev.limits?.length || sameAccountPrev.money)) {
      limits = (sameAccountPrev.limits || []).map(l => ({ ...l, stale: true }))
      if (sameAccountPrev.money) money = { ...sameAccountPrev.money, stale: true }
      readAt = sameAccountPrev.readAt || readAt
      if (!fetching) {
        unreadable = true
        if (!reason) reason = accountsOk ? (cur?.reason || 'Could not read') : 'Could not read'
      }
      if (!accountsOk) { plan = ''; planBy = '' }
    } else if (!accountsOk && cur) {
      limits = limits.map(l => ({ ...l, stale: true }))
      plan = ''
      planBy = ''
      if (cur.connected && !fetching) {
        unreadable = true
        if (!reason) reason = 'Could not read'
      }
    }

    // Mark stale limits, reconcile strictly newer valid same-cycle local history observations, and attach pace.
    const acctId = Object.hasOwn(accountIds, id) ? accountIds[id] : undefined
    limits = limits.map(raw => {
      const limSource = raw.source || 'orca'
      const limMinutes = Number(raw.minutes) > 0 ? Number(raw.minutes) : (DEFAULT_WIN_MINUTES[raw.window] || null)
      const pool = raw.pool || limitPool(id, raw.window, raw.label)
      const entry = seriesEntryFor(series, id, acctId, raw.rawWindow || raw.window, { host: 'local', source: limSource, pool })
      const l = reconcileCycle(raw, entry, limMinutes, now)
      if (!l) return null
      const { used, left } = l, at = l.at || readAt || 0
      const stale = !!l.stale || !!(l.resetsAt && l.resetsAt <= now) || (at > 0 && now - at > 12 * HOUR)
      let paceEntry = entry
      // For shared logins (`accountId === null`), use ONLY verified in-memory observations recorded
      // for the same concrete principal key (`sys:...`) once >= 2 observations exist; never adopt
      // unattributed on-disk `default` history or cross-principal observations.
      if (!paceEntry && acctId === null && limSource === 'orca' && typeof curKey === 'string' && curKey.startsWith('sys:')) {
        const obsWrap = sharedObs[id]
        const obsWin = obsWrap && obsWrap.accountKey === curKey ? obsWrap.windows?.[l.window] : null
        if (obsWin?.points?.length >= 2) paceEntry = obsWin
      }
      const pace = computePace(paceEntry?.points || null, { now, resetsAt: l.resetsAt, left, stale, windowMinutes: limMinutes, seriesWindowMinutes: paceEntry?.windowMinutes || null, at: at || null })
      const label = l.label || (id === 'antigravity' ? agyWindowLabel(l.window, l.poolGroup || '', l.gptPool ?? null, '', limMinutes) : windowLabel(l.window, '', limMinutes))
      const gptPoolOut = id === 'antigravity' && pool === 'extra'
        ? (l.gptPool !== undefined ? l.gptPool : classifyAgyGptPool(l.window, l.label || '', l.poolGroup || '').gptPool)
        : undefined
      return {
        provider: id,
        window: l.window,
        pool,
        ...(l.poolGroup ? { poolGroup: l.poolGroup } : {}),
        ...(gptPoolOut !== undefined ? { gptPool: gptPoolOut } : {}),
        label,
        minutes: l.minutes || null,
        used,
        left,
        resetsAt: l.resetsAt || null,
        notStarted: !!l.notStarted,
        at,
        stale,
        source: limSource,
        pace
      }
    }).filter(Boolean)

    // A disputed core may have disappeared during cycle reconciliation.
    // Only demote Gemini models covered by a surviving, fresh core.
    if (id === 'antigravity') {
      const core5h = limits.some(l => l.window === 'gemini-5h' && !l.stale)
      const coreWeekly = limits.some(l => l.window === 'gemini-weekly' && !l.stale)
      for (const l of limits) {
        if (!isGeminiModelSubBucket(l.window)) continue
        const cycle = agyCycleOf(l)
        if (cycle === '5h' ? core5h : cycle === 'weekly' ? coreWeekly : core5h || coreWeekly) l.pool = 'extra'
      }
    }
    limits.sort((a, b) => (a.pool === 'extra' ? 1 : 0) - (b.pool === 'extra' ? 1 : 0) || (WIN_RANK[a.window] ?? 9) - (WIN_RANK[b.window] ?? 9) || a.window.localeCompare(b.window))

    const isConnected = !!(cur?.connected || limits.length || money || hasTok || hasRun || (sameAccountPrev && sameAccountPrev.connected) || wasConnectedOnFail)
    const name = cur?.name || sameAccountPrev?.name || providerDisplayName(id)
    const safeReason = fetching ? 'Loading…' : unreadable ? (ALLOWED_REASONS.has(reason) ? reason : 'Could not read') : ''
    if (isConnected) {
      const effectiveReadAt = readAt || Math.max(0, ...limits.map(l => l.at || 0)) || 0
      const allExpiredOrOld = limits.length > 0 && limits.every(l => (l.resetsAt && l.resetsAt <= now) || (l.at > 0 && now - l.at > 12 * HOUR))
      const isOldReading = (effectiveReadAt > 0 && now - effectiveReadAt > 12 * HOUR) || allExpiredOrOld
      const customVal = customPlanFor(customPlans, id)
      const planKey = Object.hasOwn(planAccountKeys, id) ? planAccountKeys[id] : (typeof curKey === 'string' && curKey ? opaquePlanAccountKey(id, curKey) : '')
      const planTarget = typeof planTargets?.[id] === 'string' ? planTargets[id] : ''
      const customBinding = planBindings && typeof planBindings.check === 'function'
        ? planBindings.check(id, planKey, { multiAccount: !!(accounts && accounts.count > 1), hasManagedRoster: !!managedRosters?.[id], hasCustom: !!customVal })
        : 'allow'
      const planInfo = resolveProviderPlan({
        id,
        autoPlan: plan,
        autoBy: planBy,
        customPlan: customVal,
        customBinding,
        accountsOk,
        mismatched: !!cur?.mismatched,
        fetching,
        unreadable,
        reason: safeReason,
        isOldReading,
        limits,
        money,
        askGemini,
        hasCredit
      })
      connected.push({
        id,
        name,
        plan: planInfo.plan,
        planSource: planInfo.planSource,
        planBy: planInfo.planBy,
        planReason: planInfo.planReason,
        planAccountScoped: !!(planKey && planKey !== '__single__'),
        planBindable: !!planKey,
        ...(planTarget ? { planTarget } : {}),
        connected: true,
        fetching,
        unreadable,
        reason: safeReason,
        readAt: effectiveReadAt,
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
