// Trusted plan & subscription-tier normalization, safe Grok OAuth tier recovery, and clear
// separation between provider-verified plans, unverified reasons, and user-specified fallback labels.
// Never infers a plan from model names, dollar amounts/credits, or usage percentages.
// Never logs, stores, or forwards emails, account ids, organization names/ids, tokens or paths.
import { createHash } from 'node:crypto'

export const PLAN_MAX = 40
export const PLAN_BINDINGS_KEY = 'planBindings:v1'
export const SAFE_PLAN_SOURCES = new Set(['auto', 'custom', 'configured', 'none'])
export const SAFE_PLAN_BY = new Set(['orca', 'agy', 'claudeConfig', 'grokCli', 'layout'])
export const SAFE_PLAN_REASONS = new Set([
  'notReported', 'askGeminiOff', 'noPlanTier',
  'accountSwitched', 'authFailed', 'readFailed', 'stale', 'loading'
])

const SENTINEL_PLAN = /^(?:unknown|none|null|undefined|default|unspecified|n\/a|-+)$/i
const AUTH_FAILURE_REASONS = new Set(['Sign-in expired', 'Not signed in', 'Signed out'])
const BIDI_OR_CTRL = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu
const SENSITIVE_PATTERNS = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)*/i,
  /(?:~|\/(?:Users|home|private|var|tmp|opt|Applications|Volumes|Library))\//,
  /(?:[A-Za-z]:\\|\\\\[\w.-]+\\)/,
  /\b(?:sk|org|key|tok|api|proj|sess|acct|usr|pat)[-_][A-Za-z0-9._-]{6,}/i,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  /\b[0-9a-f]{24,}\b/i
]

export function hasSensitivePlanText(raw) {
  if (typeof raw !== 'string') return false
  return SENSITIVE_PATTERNS.some(re => re.test(raw))
}

export function sanitizePlanLabel(raw) {
  if (typeof raw !== 'string') return ''
  const clean = raw.replace(BIDI_OR_CTRL, ' ').replace(/\s+/g, ' ').trim()
  if (!clean || hasSensitivePlanText(clean) || SENTINEL_PLAN.test(clean)) return ''
  return clean.slice(0, PLAN_MAX).trim()
}

const titleWord = w => /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w
const slugWords = raw => raw.replace(/[_-]+/g, ' ').split(/\s+/).filter(Boolean).map(titleWord).join(' ').slice(0, PLAN_MAX)
const normSlug = s => s.toLowerCase().replace(/[\s-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')

const CLAUDE_TIER_NAME = {
  pro: 'Pro', max: 'Max', ultra: 'Ultra', team: 'Team',
  team_standard: 'Team Standard', team_premium: 'Team Premium',
  enterprise: 'Enterprise', free: 'Free'
}
export function formatClaudeTierValue(tier) {
  const clean = sanitizePlanLabel(tier)
  if (!clean) return ''
  const raw = clean.toLowerCase()
  const maxN = /(?:^|_)max_(\d+)x$/.exec(raw)
  if (maxN) return 'Max ' + maxN[1] + 'x'
  const core = raw.replace(/^(?:default_)?claude_/, '')
  return CLAUDE_TIER_NAME[core] || ''
}

const CODEX_PLAN_MAP = {
  free: 'Free',
  go: 'Go',
  plus: 'Plus',
  pro: 'Pro',
  ultra: 'Ultra',
  prolite: 'Pro Lite',
  pro_lite: 'Pro Lite',
  pro_100: 'Pro 100',
  pro_200: 'Pro 200',
  pro_500: 'Pro 500',
  team: 'Team',
  business: 'Business',
  business_premium: 'Business Premium',
  enterprise: 'Enterprise',
  edu: 'Edu',
  k12: 'K12'
}
export function formatCodexPlanValue(planType) {
  const clean = sanitizePlanLabel(planType)
  if (!clean) return null
  const key = normSlug(clean)
  return Object.hasOwn(CODEX_PLAN_MAP, key) ? CODEX_PLAN_MAP[key] : null
}

const GROK_PLAN_MAP = {
  free: 'Free',
  basic: 'Basic',
  plus: 'Plus',
  pro: 'Pro',
  'pro+': 'Pro+',
  pro_plus: 'Pro+',
  premium: 'Premium',
  'premium+': 'Premium+',
  premium_plus: 'Premium+',
  x_premium: 'X Premium',
  'x_premium+': 'X Premium+',
  x_premium_plus: 'X Premium+',
  super: 'Super',
  heavy: 'Heavy',
  ultra: 'Ultra',
  supergrok: 'SuperGrok',
  super_grok: 'SuperGrok',
  supergrok_plus: 'SuperGrok Plus',
  super_grok_plus: 'SuperGrok Plus',
  supergrok_heavy: 'SuperGrok Heavy',
  super_grok_heavy: 'SuperGrok Heavy',
  supergrok_pro: 'SuperGrok Pro',
  super_grok_pro: 'SuperGrok Pro',
  supergrok_max: 'SuperGrok Max',
  super_grok_max: 'SuperGrok Max',
  team: 'Team',
  business: 'Business',
  enterprise: 'Enterprise'
}

const COPILOT_PLAN_MAP = {
  free: 'Free',
  individual_free: 'Free',
  free_limited_copilot: 'Free',
  student: 'Student',
  pro: 'Pro',
  individual: 'Pro',
  individual_pro: 'Pro',
  copilot_pro: 'Pro',
  'pro+': 'Pro+',
  pro_plus: 'Pro+',
  individual_pro_plus: 'Pro+',
  copilot_pro_plus: 'Pro+',
  max: 'Max',
  individual_max: 'Max',
  copilot_max: 'Max',
  business: 'Business',
  copilot_for_business: 'Business',
  enterprise: 'Enterprise',
  copilot_for_enterprise: 'Enterprise'
}

const CURSOR_PLAN_MAP = {
  free: 'Free',
  hobby: 'Hobby',
  plus: 'Plus',
  pro: 'Pro',
  'pro+': 'Pro+',
  pro_plus: 'Pro+',
  premium: 'Premium',
  super: 'Super',
  ultra: 'Ultra',
  team: 'Team',
  teams: 'Teams',
  enterprise: 'Enterprise'
}

const ZCODE_PLAN_MAP = { lite: 'Lite', pro: 'Pro', max: 'Max' }
const MUSE_PLAN_MAP = { everyday: 'Everyday', high: 'High', power: 'Power', maximum: 'Maximum', free: 'Free', standard: 'Standard', contributor: 'Contributor' }

export function formatGenericPlanValue(planType) {
  const raw = sanitizePlanLabel(planType)
  if (!raw) return ''
  if (/[A-Z]/.test(raw) && !/_/.test(raw)) return raw
  return slugWords(raw)
}

// Strict allow-list formatter for local Grok CLI auxiliary lookup: accepts ONLY trusted Grok tier
// names (including `Premium`) and never echoes arbitrary strings, emails, paths, ids or sentinels.
export function formatTrustedGrokCliPlan(rawPlan) {
  const clean = sanitizePlanLabel(rawPlan)
  if (!clean || /[@/\\:.]/.test(clean)) return ''
  const stripped = clean.replace(/^subscription_tier_/i, '').trim()
  if (!stripped || SENTINEL_PLAN.test(stripped)) return ''
  const key = normSlug(stripped)
  return Object.hasOwn(GROK_PLAN_MAP, key) ? GROK_PLAN_MAP[key] : ''
}

export function formatProviderPlan(provider, rawPlan) {
  const clean = sanitizePlanLabel(rawPlan)
  if (!clean) return ''
  const p = String(provider || '').trim()
  if (p === 'claude') return formatClaudeTierValue(clean)
  if (p === 'codex') return formatCodexPlanValue(clean) || ''
  if (p === 'antigravity') {
    const stripped = clean.replace(/^Google AI\s+(?=\S)/i, '').trim()
    return formatGenericPlanValue(stripped)
  }
  if (p === 'grok') {
    const stripped = clean.replace(/^subscription_tier_/i, '').trim()
    if (!stripped || SENTINEL_PLAN.test(stripped)) return ''
    const key = normSlug(stripped)
    if (Object.hasOwn(GROK_PLAN_MAP, key)) return GROK_PLAN_MAP[key]
    if (/[A-Z]/.test(stripped) && !/_/.test(stripped)) return stripped.slice(0, PLAN_MAX)
    return slugWords(stripped).replace(/\bSupergrok\b/g, 'SuperGrok')
  }
  if (p === 'copilot') {
    const key = normSlug(clean)
    if (Object.hasOwn(COPILOT_PLAN_MAP, key)) return COPILOT_PLAN_MAP[key]
    return formatGenericPlanValue(clean)
  }
  if (p === 'cursor') {
    const stripped = clean.replace(/^unified_(?=\S)/i, '').trim()
    const key = normSlug(stripped)
    if (Object.hasOwn(CURSOR_PLAN_MAP, key)) return CURSOR_PLAN_MAP[key]
    return formatGenericPlanValue(stripped)
  }
  if (p === 'zcode') {
    const key = normSlug(clean)
    if (Object.hasOwn(ZCODE_PLAN_MAP, key)) return ZCODE_PLAN_MAP[key]
    return formatGenericPlanValue(clean)
  }
  if (p === 'muse') {
    const key = normSlug(clean)
    if (Object.hasOwn(MUSE_PLAN_MAP, key)) return MUSE_PLAN_MAP[key]
    return formatGenericPlanValue(clean)
  }
  return formatGenericPlanValue(clean)
}

// Orca 1.4.329's Grok OAuth billing parser (`hx`) reads `subscriptionTier` from xAI's billing
// endpoint and embeds it at the end of `usageMetadata.authProvenance` as `<identity> (<tier>)`,
// while omitting `planType` on the returned object. Recover ONLY a strictly allow-listed tier
// token in memory; never echo, log, or forward the identity prefix or arbitrary parenthesized text.
const SAFE_GROK_PROVENANCE_TIER = /^(?:subscription_tier_[a-z0-9_+-]+|free|basic|plus|pro|pro\+|pro[_ -]plus|premium|premium\+|premium[_ -]plus|x[_ -]premium(?:[_ -]plus|\+)?|super|heavy|ultra|super[_ -]?grok(?:[_ -](?:plus|heavy|pro|max))?|team|business|enterprise)$/i
const GENERIC_PROVENANCE_ID = /^(?:grok(?:\s+account)?|oauth|cli|account|default|unknown|none|null|undefined|system|user|local|anonymous|anon|guest|me|self)$/i
const looksLikeEmail = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+$/.test(v.trim())
export function extractGrokOAuthPlan(reading) {
  if (!reading || typeof reading !== 'object' || reading.status !== 'ok') return ''
  if (typeof reading.planType === 'string' && reading.planType.trim()) return ''
  const meta = reading.usageMetadata
  if (!meta || typeof meta !== 'object' || meta.source !== 'oauth') return ''
  const prov = typeof meta.authProvenance === 'string' ? meta.authProvenance.trim() : ''
  if (!prov) return ''
  const m = /^(.+?)\s+\(([^()]{1,64})\)\s*$/.exec(prov)
  if (!m) return ''
  const prefix = m[1].trim()
  const loginId = typeof meta.loginIdentity === 'string' ? meta.loginIdentity.trim() : ''
  const concretePrefix = prefix && !GENERIC_PROVENANCE_ID.test(prefix) ? prefix : ''
  const concreteLoginId = loginId && !GENERIC_PROVENANCE_ID.test(loginId) ? loginId : ''
  // Compare only same-kind identifiers: Orca's Grok OAuth builder sets authProvenance from
  // email (falling back to userId) and loginIdentity from userId (falling back to email).
  if (concreteLoginId && concretePrefix && looksLikeEmail(concreteLoginId) === looksLikeEmail(concretePrefix) && concreteLoginId.toLowerCase() !== concretePrefix.toLowerCase()) {
    return ''
  }
  const who = meta.readingAccount && typeof meta.readingAccount === 'object' ? meta.readingAccount : null
  const acct = meta.account && typeof meta.account === 'object' ? meta.account : null
  if (who && 'accountId' in who && acct && 'id' in acct && who.accountId !== acct.id) return ''
  const emails = [
    typeof who?.email === 'string' ? who.email.trim().toLowerCase() : '',
    typeof acct?.email === 'string' ? acct.email.trim().toLowerCase() : '',
    looksLikeEmail(concreteLoginId) ? concreteLoginId.toLowerCase() : '',
    looksLikeEmail(concretePrefix) ? concretePrefix.toLowerCase() : ''
  ].filter(Boolean)
  if (new Set(emails).size > 1) return ''
  const userIds = [
    typeof who?.userId === 'string' ? who.userId.trim().toLowerCase() : '',
    typeof acct?.userId === 'string' ? acct.userId.trim().toLowerCase() : '',
    concreteLoginId && !looksLikeEmail(concreteLoginId) ? concreteLoginId.toLowerCase() : '',
    concretePrefix && !looksLikeEmail(concretePrefix) ? concretePrefix.toLowerCase() : ''
  ].filter(Boolean)
  if (new Set(userIds).size > 1) return ''
  const subjects = [
    typeof who?.subject === 'string' ? who.subject.trim() : '',
    typeof acct?.subject === 'string' ? acct.subject.trim() : ''
  ].filter(Boolean)
  if (subjects.length > 1 && subjects[0] !== subjects[1]) return ''
  const tok = m[2].trim()
  if (!tok || /[@/\\:.]/.test(tok) || hasSensitivePlanText(tok)) return ''
  if (!SAFE_GROK_PROVENANCE_TIER.test(tok)) return ''
  const stripped = tok.replace(/^subscription_tier_/i, '').trim()
  if (!stripped || SENTINEL_PLAN.test(stripped)) return ''
  return formatProviderPlan('grok', tok)
}

const PROVIDER_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/
const BINDING_KEY_RE = /^(?:__single__|[0-9a-f]{24})$/

export function opaquePlanAccountKey(provider, accountKey) {
  if (typeof provider !== 'string' || !PROVIDER_ID_RE.test(provider) || typeof accountKey !== 'string' || !accountKey) return ''
  if (accountKey === '__single__') return '__single__'
  return createHash('sha256').update('plan-acct|' + provider + '|' + accountKey).digest('hex').slice(0, 24)
}

// Tracks which opaque active-account fingerprint a user-specified fallback plan belongs to,
// stored in storage:own under PLAN_BINDINGS_KEY with zero raw emails, account ids, or plan text.
// Follows Orca's storage unreadability rule: get===null + keys===[] cannot prove "empty", so
// check() fails closed until storage is confirmed readable or written.
export function createPlanBindings({ storage = null, key = PLAN_BINDINGS_KEY } = {}) {
  let loaded = !storage, byProvider = {}, sessionKeys = {}, saving = Promise.resolve()
  const unownedBlocked = new Set()
  const cleanMap = raw => {
    const out = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const [k, v] of Object.entries(raw).slice(0, 40)) {
      if (PROVIDER_ID_RE.test(k) && !(k in {}) && typeof v === 'string' && BINDING_KEY_RE.test(v)) out[k] = v
    }
    return out
  }
  async function load() {
    if (loaded) return true
    if (!storage?.get) return false
    try {
      const raw = await storage.get(key)
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.v === 1) {
        byProvider = cleanMap(raw.byProvider)
        loaded = true
        return true
      }
      if (raw === null || raw === undefined) {
        const keys = typeof storage.keys === 'function' ? await storage.keys() : []
        if (Array.isArray(keys) && keys.length > 0 && !keys.includes(key)) {
          byProvider = {}
          loaded = true
          return true
        }
      }
    } catch {}
    return false
  }
  function persist(nextMap, { verify = false, updateOnFail = false } = {}) {
    const next = { ...nextMap }
    if (!storage?.set) {
      if (!storage) { byProvider = next; loaded = true; return Promise.resolve(true) }
      if (updateOnFail) byProvider = next
      return Promise.resolve(false)
    }
    const snap = { v: 1, byProvider: next }
    const empty = !Object.keys(next).length
    return saving = saving.then(async () => {
      try {
        if (empty && typeof storage.delete === 'function') {
          await storage.delete(key)
        } else {
          await storage.set(key, snap)
          if (verify && typeof storage.get === 'function') {
            const back = await storage.get(key)
            if (!back || typeof back !== 'object' || back.v !== 1) return false
          }
        }
        byProvider = next
        loaded = true
        return true
      } catch {
        if (updateOnFail) byProvider = next
        return false
      }
    })
  }
  return {
    load,
    get loaded() { return loaded },
    boundKey(provider) {
      if (typeof provider !== 'string' || !PROVIDER_ID_RE.test(provider) || provider in {}) return ''
      return Object.hasOwn(byProvider, provider) ? byProvider[provider] : ''
    },
    async bind(provider, accountKey) {
      if (typeof provider !== 'string' || !PROVIDER_ID_RE.test(provider) || provider in {}) return false
      const safe = typeof accountKey === 'string' && BINDING_KEY_RE.test(accountKey) ? accountKey : ''
      // Never delete an existing valid binding when given an empty or invalid account key.
      if (!safe) return false
      if (!loaded) await load()
      const next = { ...byProvider, [provider]: safe }
      const ok = await persist(next, { verify: true })
      if (ok) {
        unownedBlocked.delete(provider)
        if (safe !== '__single__') sessionKeys[provider] = safe
        else delete sessionKeys[provider]
      }
      return ok
    },
    async clear(provider) {
      if (typeof provider !== 'string' || !PROVIDER_ID_RE.test(provider) || provider in {}) return false
      if (!loaded) await load()
      const next = { ...byProvider }
      delete next[provider]
      delete sessionKeys[provider]
      unownedBlocked.delete(provider)
      return persist(next, { updateOnFail: true })
    },
    async restore(provider, prevKey) {
      if (typeof provider !== 'string' || !PROVIDER_ID_RE.test(provider) || provider in {}) return false
      if (typeof prevKey === 'string' && BINDING_KEY_RE.test(prevKey)) return this.bind(provider, prevKey)
      return this.clear(provider)
    },
    async forget() {
      byProvider = {}
      sessionKeys = {}
      unownedBlocked.clear()
      loaded = false
      if (storage?.delete) try { await storage.delete(key) } catch {}
    },
    check(provider, currentKey, { multiAccount = false, hasManagedRoster = false, hasCustom = false } = {}) {
      if (!hasCustom) { unownedBlocked.delete(provider); return 'allow' }
      if (!loaded) return 'unbound'
      const cur = typeof currentKey === 'string' && BINDING_KEY_RE.test(currentKey) ? currentKey : ''
      if (Object.hasOwn(byProvider, provider)) {
        return cur && byProvider[provider] === cur ? 'allow' : 'switched'
      }
      if (Object.hasOwn(sessionKeys, provider)) {
        return cur && cur !== '__single__' && sessionKeys[provider] === cur ? 'allow' : 'switched'
      }
      if (multiAccount || hasManagedRoster || !cur || cur === '__single__' || unownedBlocked.has(provider)) {
        unownedBlocked.add(provider)
        return 'unbound'
      }
      sessionKeys[provider] = cur
      return 'allow'
    }
  }
}

export function customPlanFor(customPlans, providerId) {
  if (!customPlans || typeof customPlans !== 'object' || Array.isArray(customPlans)) return ''
  if (typeof providerId !== 'string' || !providerId || !Object.hasOwn(customPlans, providerId)) return ''
  return sanitizePlanLabel(customPlans[providerId])
}

// Single source of truth for a connected provider's displayed plan, provenance, and unverified reason.
// Priority:
//   1. Account mismatch, loading, auth/read failure, or all-stale reading -> empty plan + exact reason
//      (never carry over an old account's plan or mask a failure/stale state with a custom label).
//   2. Verified automatic plan -> planSource: 'auto' (always wins over any custom fallback).
//   3. OpenCode configured credit -> planSource: 'configured'.
//   4. Fresh ok reading with no automatic plan -> custom fallback only when bound to the active
//      account (planSource: 'custom'), withheld on account switch (planReason: 'accountSwitched',
//      planBy: 'layout'), or unverified (planSource: 'none').
export function resolveProviderPlan({
  id = '',
  autoPlan = '',
  autoBy = '',
  customPlan = '',
  customBinding = 'allow',
  accountsOk = true,
  mismatched = false,
  fetching = false,
  unreadable = false,
  reason = '',
  isOldReading = false,
  limits = [],
  money = null,
  askGemini = 'limits',
  hasCredit = false
} = {}) {
  if (mismatched) return { plan: '', planSource: 'none', planBy: '', planReason: 'accountSwitched' }
  if (fetching) return { plan: '', planSource: 'none', planBy: '', planReason: 'loading' }
  if (unreadable && AUTH_FAILURE_REASONS.has(reason)) return { plan: '', planSource: 'none', planBy: '', planReason: 'authFailed' }
  if (!accountsOk) return { plan: '', planSource: 'none', planBy: '', planReason: 'readFailed' }
  const hasFreshLimit = Array.isArray(limits) && limits.some(l => l && !l.stale)
  const hasAnyLimit = Array.isArray(limits) && limits.length > 0
  const hasFreshMoney = !!money && !money.stale
  const allStale = isOldReading || (!unreadable && ((hasAnyLimit && !hasFreshLimit && !hasFreshMoney) || (!!money && !!money.stale && !hasFreshLimit)))
  if (allStale) return { plan: '', planSource: 'none', planBy: '', planReason: 'stale' }

  const cleanAuto = sanitizePlanLabel(autoPlan)
  const safeAutoBy = autoBy === 'orca' || autoBy === 'agy' || autoBy === 'claudeConfig' || autoBy === 'grokCli' ? autoBy : 'orca'
  if (unreadable) {
    if (cleanAuto) {
      return { plan: cleanAuto, planSource: 'auto', planBy: safeAutoBy, planReason: 'readFailed' }
    }
    return { plan: '', planSource: 'none', planBy: '', planReason: 'readFailed' }
  }
  if (cleanAuto) {
    return { plan: cleanAuto, planSource: 'auto', planBy: safeAutoBy, planReason: '' }
  }
  if (id === 'opencode' && hasCredit) {
    return { plan: 'Claude API credit', planSource: 'configured', planBy: 'layout', planReason: '' }
  }

  const autoReason = id === 'antigravity' && askGemini !== 'limits and plan' ? 'askGeminiOff'
    : (id === 'deepseek' && money?.kind === 'balance') || id === 'opencode' ? 'noPlanTier'
    : 'notReported'
  const cleanCustom = sanitizePlanLabel(customPlan)
  if (cleanCustom) {
    if (customBinding === 'switched') return { plan: '', planSource: 'none', planBy: 'layout', planReason: 'accountSwitched' }
    if (customBinding === 'unbound') return { plan: '', planSource: 'none', planBy: 'layout', planReason: autoReason }
    if (customBinding === 'allow') return { plan: cleanCustom, planSource: 'custom', planBy: 'layout', planReason: autoReason }
  }
  return { plan: '', planSource: 'none', planBy: '', planReason: autoReason }
}
