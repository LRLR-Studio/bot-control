// 0.15.6: whose limits Usage shows. Claude and Codex are read for the account Orca has active, from
// `orca account list --json`; another account's numbers never fill in for it. The reply holds emails and
// account ids: only what is named here is taken, ids stay inside this module, and nothing is logged.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildProviderViews, hasIdentityConflict, parseAllProviders, resolveActiveAccountId, windowLabel } from './usage-agents.mjs'
import { extractOrcaGrokContext } from './usage-grok-plan.mjs'
import { formatClaudeTierValue, formatCodexPlanValue, opaquePlanAccountKey, sanitizePlanLabel } from './usage-plans.mjs'
import { codexCreditDetail } from './usage-codex-credits.mjs'
import { compareLimits, comparisonWindows, validTime, windows } from './usage-multi-account.mjs'

const DAY_MIN = 1440
export const ACCOUNTS_TTL = 30000
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const normEmail = v => typeof v === 'string' ? v.trim().toLowerCase() : ''
const normStr = v => typeof v === 'string' ? v.trim() : ''

// Internal-only SHA-256 fingerprint for a shared/system-default login (never logged or returned raw).
// Returns null when no distinguishing principal cue (subject, normalized email, org, or provider account id)
// is present so unattributed shared logins never carry prior cache across unknown switches.
const GENERIC_PROV_ID = /^(?:grok(?:\s+account)?|oauth|cli|account|default|unknown|none|null|undefined|system|user|local|anonymous|anon|guest|me|self)$/i
const cleanPrincipal = (v, { lowercase = false } = {}) => {
  const s = normStr(v)
  if (!s || GENERIC_PROV_ID.test(s)) return ''
  return lowercase || s.includes('@') ? s.toLowerCase() : s
}
function provenanceIdentityOf(meta) {
  const raw = normStr(meta?.authProvenance)
  if (!raw) return ''
  const m = /^(.+?)\s+\([^()]{1,64}\)\s*$/.exec(raw)
  const prefix = (m ? m[1] : raw).trim()
  return cleanPrincipal(prefix)
}

function sharedPrincipalKey(provider, section, fallbackReading = null) {
  const sec = isObj(section) ? section : null
  const subject = cleanPrincipal(sec?.currentAccount?.subject || sec?.systemDefault?.subject)
  const email = cleanPrincipal(sec?.currentAccount?.email || sec?.systemDefaultEmail || sec?.systemDefault?.email, { lowercase: true })
  const org = cleanPrincipal(sec?.systemDefaultOrganizationUuid || sec?.systemDefault?.organizationUuid)
  const provAcc = cleanPrincipal(sec?.systemDefault?.providerAccountId || sec?.systemDefault?.accountId)
  if (subject || email || org || provAcc) {
    return 'sys:' + createHash('sha256').update(JSON.stringify([provider, subject, email, org, provAcc])).digest('hex').slice(0, 24)
  }
  if (!sec && isObj(fallbackReading)) {
    const who = isObj(fallbackReading.usageMetadata?.readingAccount) ? fallbackReading.usageMetadata.readingAccount : null
    const acct = isObj(fallbackReading.usageMetadata?.account) ? fallbackReading.usageMetadata.account : null
    const rSub = cleanPrincipal(who?.subject || acct?.subject)
    const rEmail = cleanPrincipal(who?.email || acct?.email, { lowercase: true })
    const rOrg = cleanPrincipal(who?.organizationUuid || acct?.organizationUuid)
    const rLogin = cleanPrincipal(fallbackReading.usageMetadata?.loginIdentity)
    const rProv = cleanPrincipal(provenanceIdentityOf(fallbackReading.usageMetadata))
    if (rSub || rEmail || rOrg || rLogin || rProv) {
      return 'sys:' + createHash('sha256').update(JSON.stringify([provider, rSub, rEmail, rOrg, rLogin, rProv])).digest('hex').slice(0, 24)
    }
  }
  return null
}

export function formatClaudeTier(tier) {
  return formatClaudeTierValue(tier)
}
export function formatClaudePlan(planDisplayName, tier) {
  const name = sanitizePlanLabel(planDisplayName)
  const t = formatClaudeTier(tier)
  if (name && t && name.toLowerCase() !== t.toLowerCase()) return `${name} (${t})`
  return name || t || null
}
export function formatCodexPlan(planType) {
  return formatCodexPlanValue(planType)
}

// "Ultra" is only in the account's own .claude.json. It counts when that file is of the same
// organization and names the same tier as Orca's reading; otherwise the tier stands alone.
function claudePlan(section, id, tier, home, readText) {
  const t = formatClaudeTier(tier)
  if (!t) return { plan: '', by: '' }
  const acc = id === null ? null : section.accounts.find(a => a?.id === id)
  const file = id === null ? home : typeof acc?.home === 'string' && acc.home ? join(acc.home, '.claude.json') : ''
  const org = id === null ? section.systemDefaultOrganizationUuid : acc?.organizationUuid
  const secEmail = normEmail(id === null ? (section.currentAccount?.email || section.systemDefaultEmail || section.systemDefault?.email) : acc?.email)
  try {
    const o = JSON.parse(readText(file)).oauthAccount
    const fileEmail = normEmail(o?.emailAddress)
    if (org && o.organizationUuid === org && formatClaudeTier(o.organizationRateLimitTier) === t && (!secEmail || !fileEmail || fileEmail === secEmail)) {
      const merged = formatClaudePlan(o.planDisplayName, tier)
      if (merged && merged !== t) return { plan: merged, by: 'claudeConfig' }
      return { plan: merged || t, by: 'orca' }
    }
  } catch {}
  return { plan: t, by: 'orca' }
}

const WINDOWS = ['session', 'weekly', 'fableWeekly', 'monthly']
function entryOf(provider, section, reading, claudeConfig, readText) {
  const id = resolveActiveAccountId(section, { requireAccounts: true })
  if (id === undefined) return null
  const out = { id, plan: '', planBy: '', limits: [], mismatched: false }
  const who = reading?.usageMetadata?.readingAccount
  // Just after a switch the reading can still be of the account before.
  if (!isObj(reading) || !isObj(who) || who.accountId !== id || hasIdentityConflict(section, id, reading)) {
    if (isObj(reading)) out.mismatched = true
    return out
  }
  if (provider === 'claude') {
    const cp = claudePlan(section, id, reading.planType, claudeConfig, readText)
    out.plan = cp.plan || ''
    out.planBy = cp.by || ''
  } else {
    out.plan = formatCodexPlan(reading.planType) || ''
    out.planBy = out.plan ? 'orca' : ''
  }
  const at = reading.updatedAt
  if (!Number.isFinite(at) || at <= 0) return out
  for (const w of WINDOWS) {
    const r = reading[w]
    if (!isObj(r) || !Number.isFinite(r.usedPercent)) continue
    const minutes = Number(r.windowMinutes) || null
    // A free Codex account reports its 30 days in the 5-hour place.
    const window = w === 'session' && minutes >= 20 * DAY_MIN ? 'monthly' : w
    if (out.limits.some(l => l.window === window)) continue
    const used = Math.max(0, Math.min(100, r.usedPercent))
    out.limits.push({ provider, window, rawWindow: w, minutes, used, left: 100 - used, resetsAt: Number.isFinite(r.resetsAt) ? r.resetsAt : null, at, stale: reading.status !== 'ok' })
  }
  return out
}

// One account's last points in Orca's history file (`local|provider|account|window`).
// Only accepts entries matching the requested host (`local` by default) and skips ambiguous duplicate windows.
export function seriesLimits(series, provider, id, { host = 'local' } = {}) {
  const byWin = new Map()
  if (typeof id !== 'string' || !id || id === 'default') return []
  for (const [k, s] of Object.entries(series || {})) {
    const parts = k.split('|')
    if (parts.length !== 4) continue
    const [entryHost, p, account, window] = parts
    if (host && entryHost !== host) continue
    const last = Array.isArray(s?.points) ? s.points.at(-1) : null
    if (p !== provider || account !== id || !window || !Array.isArray(last) || !Number.isFinite(last[0]) || !Number.isFinite(last[1])) continue
    const item = { provider, window, minutes: Number(s.windowMinutes) || null, used: last[1], left: Math.max(0, 100 - last[1]), resetsAt: Number.isFinite(last[2]) ? last[2] * 1000 : null, at: last[0] * 1000 }
    byWin.set(window, byWin.has(window) ? null : item)
  }
  return [...byWin.values()].filter(Boolean)
}

function metadataPrincipalKey(provider, reading) {
  const meta = isObj(reading?.usageMetadata) ? reading.usageMetadata : null
  if (!meta) return null
  const acct = isObj(meta.account) ? meta.account : null
  const aid = cleanPrincipal(acct?.id)
  const sub = cleanPrincipal(acct?.subject)
  const email = cleanPrincipal(acct?.email, { lowercase: true })
  const loginId = cleanPrincipal(meta.loginIdentity)
  const provBase = cleanPrincipal(provenanceIdentityOf(meta))
  if (!aid && !sub && !email && !loginId && !provBase) return null
  return 'login:' + createHash('sha256').update(JSON.stringify([provider, aid, sub, email, loginId, provBase])).digest('hex').slice(0, 24)
}

// Internal-only account identity key per provider (never returned, serialized or logged).
// Used solely to ensure cached limits from one account never carry over to another account or after sign-out.
function accountKeysOf(result, claude, codex, agyId, agySharedKey, providers) {
  const keys = {}
  const rl = isObj(result?.rateLimits) ? result.rateLimits : {}
  keys.claude = claude ? (claude.id === null ? sharedPrincipalKey('claude', result.claude) : 'id:' + claude.id) : null
  keys.codex = codex ? (codex.id === null ? sharedPrincipalKey('codex', result.codex) : 'id:' + codex.id) : null
  keys.antigravity = agyId ? 'id:' + agyId : (agySharedKey || null)
  for (const [id, p] of Object.entries(providers || {})) {
    if (id === 'claude' || id === 'codex' || id === 'antigravity') continue
    if (!p?.connected) { keys[id] = null; continue }
    const sec = result?.[id]
    const reading = rl[id]
    const aid = resolveActiveAccountId(sec)
    if (aid !== undefined) { keys[id] = aid === null ? sharedPrincipalKey(id, sec) : 'id:' + aid; continue }
    if (p.mismatched) { keys[id] = null; continue }
    const who = reading?.usageMetadata?.readingAccount
    if (isObj(who) && typeof who.accountId === 'string' && who.accountId) { keys[id] = 'id:' + who.accountId; continue }
    if (isObj(who) && who.accountId === null) { keys[id] = sharedPrincipalKey(id, isObj(sec) ? sec : null, isObj(sec) ? null : reading); continue }
    const fk = typeof reading?.usageMetadata?.failureKind === 'string'
      ? reading.usageMetadata.failureKind.trim().toLowerCase().replace(/[\s-]+/g, '_')
      : ''
    const authLost = fk === 'signed_out' || fk === 'missing_auth' || fk === 'not_configured' || fk === 'auth_expired' || fk === 'unauthenticated'
    if (authLost) { keys[id] = null; continue }
    const metaKey = metadataPrincipalKey(id, reading) || sharedPrincipalKey(id, null, reading)
    if (metaKey) { keys[id] = metaKey; continue }
    keys[id] = (p.limits?.length || p.money || p.status === 'error' || p.fetching) ? '__single__' : null
  }
  return keys
}

function readingAccountIdOf(reading) {
  const who = reading?.usageMetadata?.readingAccount
  if (isObj(who) && 'accountId' in who) {
    if (typeof who.accountId === 'string' && who.accountId && who.accountId.trim() === who.accountId && who.accountId !== 'default' && !who.accountId.includes('|')) return who.accountId
    if (who.accountId === null) return null
  }
  const acct = reading?.usageMetadata?.account
  if (isObj(acct) && 'id' in acct) {
    if (typeof acct.id === 'string' && acct.id && acct.id.trim() === acct.id && acct.id !== 'default' && !acct.id.includes('|')) return acct.id
    if (acct.id === null) return null
  }
  return undefined
}

function parse(result, claudeConfig, readText, now) {
  if (!isObj(result) || !isObj(result.claude) || !isObj(result.codex)) throw new Error('unexpected account list')
  const hasAgySec = isObj(result.antigravity) && (result.antigravity.accounts !== undefined || Object.hasOwn(result.antigravity, 'activeAccountId'))
  const agy = isObj(result.antigravity) ? result.antigravity : {}
  const agyReadingId = readingAccountIdOf(result.rateLimits?.antigravity)
  // When top-level `antigravity` is present, its activeAccountId is authoritative (never overridden by a stale readingAccount).
  // When top-level `antigravity` is omitted by Orca CLI, fall back to readingAccount.accountId so A -> B switches stay isolated.
  const agyActive = hasAgySec ? resolveActiveAccountId(agy) : (agyReadingId !== undefined ? agyReadingId : undefined)
  const agyId = typeof agyActive === 'string' ? agyActive : ''
  const claude = entryOf('claude', result.claude, result.rateLimits?.claude, claudeConfig, readText)
  const codex = entryOf('codex', result.codex, result.rateLimits?.codex, claudeConfig, readText)
  const providers = parseAllProviders(result, { claudeEntry: claude, codexEntry: codex, claudePlan: claude?.plan || '', codexPlan: codex?.plan || '' })
  const agyConnected = !!(providers.antigravity?.connected)
  const effectiveAgyId = agyConnected ? agyId : ''
  const agySharedKey = agyConnected && agyActive === null
    ? sharedPrincipalKey('antigravity', hasAgySec ? agy : null, hasAgySec ? null : result.rateLimits?.antigravity)
    : null
  // Active account ids stay strictly inside this module (never returned or logged); used only to match
  // the right history series for pace calculation and the local comparison.
  const accountIds = {
    ...(claude ? { claude: claude.id } : {}),
    ...(codex ? { codex: codex.id } : {}),
    ...(agyConnected && agyActive !== undefined ? { antigravity: agyActive } : {})
  }
  const rl = isObj(result.rateLimits) ? result.rateLimits : {}
  for (const [id, p] of Object.entries(providers)) {
    if (id === 'claude' || id === 'codex' || id === 'antigravity' || !p?.connected) continue
    const aid = resolveActiveAccountId(result[id])
    const rid = aid !== undefined ? aid : readingAccountIdOf(rl[id])
    if (rid !== undefined) accountIds[id] = rid
  }
  const accountKeys = accountKeysOf(result, claude, codex, effectiveAgyId, agySharedKey, providers)
  const managedRosters = {}
  for (const id of Object.keys(providers)) {
    if (Array.isArray(result[id]?.accounts)) managedRosters[id] = true
  }
  const agyKeySeed = effectiveAgyId ? 'id|' + effectiveAgyId : (agySharedKey ? 'sys|' + agySharedKey : (agyConnected && agyActive === null ? 'anon' : ''))
  const grokContext = extractOrcaGrokContext(result, providers.grok, accountKeys.grok || '', now)
  const reading = result.rateLimits?.codex
  const owner = reading?.usageMetadata?.readingAccount
  const creditDetail = codex && !codex.mismatched && (codex.id === null ? result.codex.systemDefault?.hasAuth === true : codex.id.trim()) &&
    isObj(owner) && owner.accountId === codex.id ? codexCreditDetail(reading, now) : null
  return {
    creditDetail,
    claude,
    codex,
    has: { claude: result.claude.accounts?.length > 0, codex: result.codex.accounts?.length > 0 },
    agyId: effectiveAgyId,
    agyConnected,
    agyMismatched: !!providers.antigravity?.mismatched,
    // Says only whether the Antigravity account changed; no id, email or subject can be read back from it.
    agyKey: agyKeySeed && !providers.antigravity?.mismatched ? createHash('sha256').update('agy|' + agyKeySeed).digest('hex').slice(0, 16) : '',
    grokContext,
    providers,
    accountIds,
    accountKeys,
    managedRosters
  }
}

// read: () => the `result` of `orca account list --json`. A failed read keeps the last good one: its
// limits are shown as old, its plan names are not shown. Switching accounts or signing out clears any
// cached limits from the earlier account; late-arriving older responses are discarded.
const MAX_SHARED_OBS = 120

export function createAccounts({ read, claudeConfig = '', clock = Date.now, readText = p => readFileSync(p, 'utf8') }) {
  let good = null, ok = false, readAt = 0, flight = null, turn = 0, seq = 0
  let agyEpoch = 0, lastAgyState = ''
  let grokEpoch = 0, lastGrokState = ''
  let prevProviders = {}, obsHistory = {}
  const targetTokens = new Map()
  const targetOf = (provider, planKey) => {
    if (!provider || !planKey) return ''
    const k = provider + '|' + planKey
    let tok = targetTokens.get(k)
    if (!tok) {
      tok = 'pt-' + randomBytes(8).toString('hex')
      targetTokens.set(k, tok)
    }
    return tok
  }
  const comparison = createAccountComparison()
  const trackAgyState = () => {
    const next = ok ? `${good?.agyConnected ? 1 : 0}|${good?.agyMismatched ? 1 : 0}|${good?.agyKey || ''}` : 'err'
    if (next !== lastAgyState) { lastAgyState = next; agyEpoch++ }
  }
  const trackGrokState = () => {
    const gc = ok ? good?.grokContext : null
    const next = ok && gc?.eligible
      ? `1|${gc.bindingKey}|${gc.windowSig}`
      : ok ? `0|${gc?.connected ? 1 : 0}|${gc?.mismatched ? 1 : 0}|${gc?.hasOrcaPlan ? 1 : 0}` : 'err'
    if (next !== lastGrokState) { lastGrokState = next; grokEpoch++ }
  }
  return {
    refresh(force = false) {
      if (!force && flight) return flight
      if (!force && readAt && clock() - readAt < ACCOUNTS_TTL) return Promise.resolve(ok)
      const mine = turn, gen = ++seq
      const run = flight = (async () => {
        let r = null; try { r = await read() } catch {}
        if (mine !== turn || gen !== seq) return false
        try {
          good = parse(r, claudeConfig, readText, clock()); ok = true
          trackAgyState()
          trackGrokState()
          try { comparison.replace(r, good.accountIds, clock()) } catch { comparison.clear() }
          for (const id of new Set([...Object.keys(prevProviders), ...Object.keys(obsHistory), ...Object.keys(good.providers || {})])) {
            const p = good.providers?.[id]
            const ak = good.accountKeys?.[id] ?? null
            if (!p || !p.connected || !ak) { delete prevProviders[id]; delete obsHistory[id]; continue }
            if (prevProviders[id] && prevProviders[id].accountKey !== ak) delete prevProviders[id]
            if (obsHistory[id] && obsHistory[id].accountKey !== ak) delete obsHistory[id]
            if (!p.unreadable && !p.fetching && !p.mismatched && (p.limits?.length || p.money)) {
              prevProviders[id] = { provider: p, accountKey: ak }
            }
            // Record verified in-memory observations ONLY for shared logins with a concrete identity key
            // (`sys:...`) and clean ok readings, strictly isolated to the current principal.
            if (good.accountIds?.[id] === null && ak.startsWith('sys:') && p.status === 'ok' && !p.unreadable && !p.fetching && !p.mismatched && p.limits?.length) {
              const rec = obsHistory[id] ||= { accountKey: ak, windows: {} }
              for (const l of p.limits) {
                if (!l?.window || l.stale || (l.source && l.source !== 'orca')) continue
                if (!Number.isFinite(l.at) || l.at <= 0 || !Number.isFinite(l.used) || l.used < 0 || l.used > 100) continue
                if (Number.isFinite(l.resetsAt) && l.resetsAt > 0 && l.resetsAt <= l.at) continue
                const atSec = l.at / 1000
                const resetSec = Number.isFinite(l.resetsAt) && l.resetsAt > 0 ? l.resetsAt / 1000 : null
                const mins = Number(l.minutes) > 0 ? Number(l.minutes) : null
                const slot = rec.windows[l.window]
                if (!slot || (slot.windowMinutes && mins && Math.abs(slot.windowMinutes - mins) > 10)) {
                  rec.windows[l.window] = { windowMinutes: mins, points: [[atSec, l.used, resetSec]] }
                  continue
                }
                if (!slot.windowMinutes && mins) slot.windowMinutes = mins
                const lastPt = slot.points[slot.points.length - 1]
                if (lastPt && atSec <= lastPt[0]) continue
                slot.points.push([atSec, l.used, resetSec])
                if (slot.points.length > MAX_SHARED_OBS) slot.points.splice(0, slot.points.length - MAX_SHARED_OBS)
              }
            }
          }
        } catch { ok = false; trackAgyState(); trackGrokState() }
        readAt = clock()
        if (flight === run) flight = null
        return ok
      })()
      return run
    },
    // Usage was turned off: an answer still on its way opens no file and counts for nothing.
    stop() { turn++; seq++; agyEpoch++; lastAgyState = ''; grokEpoch++; lastGrokState = ''; flight = null; readAt = 0; good = null; ok = false; prevProviders = {}; obsHistory = {}; targetTokens.clear(); comparison.clear() },
    // {limits, plan}: plan is '' when the provider has an account whose plan is not known now, and
    // undefined when there is nothing to name.
    view(provider, series) {
      const e = good?.[provider], own = Object.keys(series || {}).some(k => k.split('|')[1] === provider)
      const limits = !e ? [] : e.limits.length ? e.limits.map(l => ({ ...l, stale: l.stale || !ok })) : seriesLimits(series, provider, e.id).map(l => ({ ...l, stale: true }))
      const known = ok ? good.has[provider] || !!e : !!e || own
      return { limits, plan: ok && e?.plan ? e.plan : known ? '' : undefined }
    },
    providerViews({ series = null, agyLimits = [], geminiPlan = '', grokPlan = '', credit = null, tokenProviders = new Set(), runningByAgent = {}, now = clock(), customPlans = {}, planBindings = null, askGemini = 'limits' } = {}) {
      const parsed = {}
      for (const [id, p] of Object.entries(good?.providers || {})) parsed[id] = { ...p, limits: (p.limits || []).map(l => ({ ...l })) }
      for (const p of ['claude', 'codex']) {
        const v = this.view(p, series)
        if (!v) continue
        if (parsed[p]) {
          parsed[p].limits = v.limits.map(l => ({ ...l, label: windowLabel(l.window), source: l.source || 'orca' }))
          if (v.plan !== undefined) parsed[p].plan = v.plan
          if (v.limits.length) parsed[p].connected = true
          else if (!good?.[p]) { parsed[p].connected = false; parsed[p].unreadable = false; parsed[p].reason = '' }
          if (!ok && parsed[p].connected) { parsed[p].unreadable = true; if (!parsed[p].reason) parsed[p].reason = 'Could not read' }
        } else if (v.limits.length || v.plan !== undefined) {
          parsed[p] = {
            id: p, name: p === 'claude' ? 'Claude' : 'Codex', plan: v.plan || '', planBy: v.plan ? 'orca' : '', status: ok ? 'ok' : 'error',
            connected: true, unreadable: !ok, fetching: false, reason: !ok ? 'Could not read' : '',
            readAt: v.limits[0]?.at || 0, source: 'orca', accounts: null,
            limits: v.limits.map(l => ({ ...l, label: windowLabel(l.window), source: l.source || 'orca' })), money: null
          }
        }
      }
      const planAccountKeys = ok ? Object.fromEntries(Object.entries(good?.accountKeys || {}).map(([id, ak]) => [id, opaquePlanAccountKey(id, ak)]).filter(([, k]) => !!k)) : {}
      const planTargets = ok ? Object.fromEntries(Object.entries(planAccountKeys).map(([id, pk]) => [id, targetOf(id, pk)]).filter(([, t]) => !!t)) : {}
      const views = buildProviderViews({
        parsed,
        previous: prevProviders,
        accountKeys: good?.accountKeys || {},
        sharedObs: obsHistory,
        series,
        accountIds: good?.accountIds || {},
        agyLimits,
        geminiPlan,
        grokPlan,
        credit,
        tokenProviders,
        runningByAgent,
        now,
        accountsOk: ok,
        customPlans,
        planBindings,
        planAccountKeys,
        planTargets,
        managedRosters: good?.managedRosters || {},
        askGemini
      })
      if (ok) good?.creditDetail?.remember(views.providers)
      if (ok) comparison.remember(views.providers, series)
      return views
    },
    planKey(provider) { return ok ? opaquePlanAccountKey(provider, good?.accountKeys?.[provider]) : '' },
    planKeys() { return ok ? Object.fromEntries(Object.entries(good?.accountKeys || {}).map(([id, ak]) => [id, opaquePlanAccountKey(id, ak)]).filter(([, k]) => !!k)) : {} },
    planTarget(provider) { const pk = ok ? opaquePlanAccountKey(provider, good?.accountKeys?.[provider]) : ''; return pk ? targetOf(provider, pk) : '' },
    planTargets() { return ok ? Object.fromEntries(Object.entries(good?.accountKeys || {}).map(([id, ak]) => { const pk = opaquePlanAccountKey(id, ak); return [id, pk ? targetOf(id, pk) : ''] }).filter(([, t]) => !!t)) : {} },
    hasAutoPlan(provider) {
      if (!ok || !good) return false
      const p = good.providers?.[provider]
      return !!(p && p.connected && !p.mismatched && !p.unreadable && sanitizePlanLabel(p.plan))
    },
    localComparisons: (providers, hidden) => ok && !flight ? comparison.forView(providers, hidden, clock()) : {},
    localCodexCredits: providers => ok && !flight ? good?.creditDetail?.forView(providers, clock()) ?? null : null,
    agyLimits: series => (!ok || !good?.agyConnected || good?.agyMismatched || !good?.agyKey) ? [] : seriesLimits(series, 'antigravity', good?.agyId).map(l => ({ ...l, stale: false, fromSeries: true })),
    get agySignedOut() { return ok && !good?.agyConnected },
    get agyMismatched() { return ok && !!good?.agyMismatched },
    get agyKey() { return ok ? good.agyKey : '' },
    get agyEpoch() { return agyEpoch },
    get grokContext() {
      if (!ok || !good?.grokContext) {
        return { eligible: false, hasOrcaPlan: false, connected: false, mismatched: false, bindingKey: '', windowSig: '', updatedAt: 0, email: '', periods: {}, epoch: grokEpoch }
      }
      return { ...good.grokContext, epoch: grokEpoch }
    }
  }
}

// Only the local Usage reply receives these comparisons. Never add them to
// provider rows, the token cache, exports, or the account-selection inputs.
const local = x => (x?.runtime == null || x.runtime === 'host') && !x?.wslDistro &&
  (x?.hostId == null || x.hostId === 'local')
const address = v => typeof v === 'string' ? v.trim().toLowerCase() : ''
const safeKey = s => typeof s === 'string' && s.trim() === s && !!s && !s.includes('|')
const array = x => Array.isArray(x) ? x : []

// Only roster members get rows. A selected launch account may differ from the
// current agy login. Leave the active decision to the common account parser.
function roster(provider, section, active) {
  if (!Array.isArray(section?.accounts) || active === undefined || section.activeAccountId !== active ||
      (section.activeAccountIdsByRuntime && section.activeAccountIdsByRuntime.host !== active)) return []
  const rows = new Map()
  for (const a of section.accounts) {
    if (!safeKey(a?.id) || ['default','claude-system-default','codex-system-default'].includes(a.id) || rows.has(a.id)) return []
    if (a.wslDistro || (a.managedAuthRuntime && a.managedAuthRuntime !== 'host') ||
        (a.managedHomeRuntime && a.managedHomeRuntime !== 'host')) continue
    rows.set(a.id, a)
  }
  const system = provider === 'codex' ? section.systemDefault?.hasAuth === true
    : provider === 'claude' ? !!section.systemDefaultEmail && !section.systemDefaultNeedsSignIn && !section.systemDefaultMayBeCopied
    : provider === 'antigravity' && active === null
  if (system) rows.set(null, { id: null })
  if (rows.size < 2 || !rows.has(active)) return []
  if (provider === 'antigravity' && (section.currentAccount?.unread || section.chatAgySignedOut ||
      section.currentAccount === null || section.currentAccount?.identityKnown === false)) return []
  return [...rows.values()]
}

// A shared slot has no permanent owner. Compare only within this response,
// never retaining an address or using it as an alias, lookup or history key.
function matchesLogin(provider, section, account, active, meta) {
  const shared = account.id === null
  const current = provider === 'antigravity' && active ? section.currentAccount : null
  const system = provider === 'claude' ? section.systemDefaultEmail : section.systemDefault?.email
  const expected = address(shared ? current?.email ?? system : account.email)
  const actual = address(meta?.account?.email)
  if (shared && (!expected || expected !== actual || meta?.account?.id != null)) return false
  if (current?.subject && account.subject && current.subject !== account.subject) return false
  return new Set([expected, actual, address(current?.email)].filter(Boolean)).size <= 1
}

function accountReading(provider, section, rl, account, active, now) {
  const id = account.id, agy = provider === 'antigravity'
  if (provider === 'opencode' || account.needsSignIn || account.signedOutAt || account.runsOnSystemDefault ||
      account.mismatchedLogin) return null
  const target = rl[provider + 'Target']
  const list = agy ? rl.antigravityAccounts : provider === 'claude' ? rl.inactiveClaudeAccounts : rl.inactiveCodexAccounts
  const matches = array(list).filter(a => a?.accountId === (id ?? provider + '-system-default'))
  const cached = matches[0]
  if (matches.length > 1 || (agy && cached && cached.active !== active)) return null
  const reading = active ? rl[provider] ?? (agy && cached?.active ? cached.rateLimits : null) : cached?.rateLimits
  const meta = reading?.usageMetadata, owner = meta?.readingAccount
  const accountRef = agy ? meta?.account : null
  const since = Math.max(account.createdAt || 0, account.lastAuthenticatedAt || 0)
  if (hasIdentityConflict(section, id, reading) || !matchesLogin(provider, section, account, active, meta) ||
      !local(target) || !local(owner) ||
      !local(cached) || !local(reading) || !local(account) || (owner && owner.accountId !== id) ||
      (accountRef && accountRef.id !== id) || (reading?.provider != null && reading.provider !== provider) ||
      meta?.failureKind || meta?.unverifiableOwner || meta?.ownerNotSetUp || meta?.apiKeyBilling ||
      meta?.chatBilledMethod || meta?.signedOutAt || !Number.isFinite(since)) return null
  const pending = !active && agy && array(rl.inactiveAntigravityReads).find(x => x?.accountId === id)
  if (pending && !['reading', 'not-read', 'failed'].includes(pending.status)) return null
  // A host-scoped inactive entry is itself keyed by account. A top-level
  // reading or a system default requires an explicit identity on the reading.
  if (reading && !owner && !accountRef && (active || id === null || target?.runtime !== 'host')) return null
  const at = reading?.updatedAt
  if (reading && (!validTime(at, now) || at < since ||
      (!active && cached?.updatedAt != null && cached.updatedAt !== at))) return null
  if (reading?.status !== 'ok' || reading.error != null) return { since, limits: [], historyOnly: true }
  const { session, weekly, monthly, fableWeekly, buckets } = reading
  const limits = comparisonWindows(provider, { session, weekly, monthly, fableWeekly, buckets, updatedAt: at, status: 'ok' })
  return { since, limits, observed: !!(pending || reading.stale || (!active && cached?.isFetching)) }
}

function createAccountComparison() {
  let aliases = new Map(), serial = 0, groups = [], snapshots = new WeakMap()
  function clear() { aliases.clear(); groups = []; snapshots = new WeakMap() }
  function replace(result, ids, now) {
    const next = new Map(), rl = result.rateLimits || {}
    snapshots = new WeakMap()
    groups = []
    for (const provider of Object.keys(windows)) {
      const section = result[provider]
      const active = provider === 'opencode' ? section?.activeAccountId : ids[provider]
      const accounts = roster(provider, section, active)
      if (!accounts.length || !local(rl[provider + 'Target'])) continue
      const rows = accounts.map(a => {
        const key = provider + '|' + a.id
        const number = a.id === null ? 0 : (aliases.get(key) ?? ++serial)
        if (a.id !== null) next.set(key, number)
        return { number, id: a.id, active: a.id === active, input: accountReading(provider, section, rl, a, a.id === active, now) }
      })
      groups.push({ provider, rows })
    }
    aliases = next
  }
  return {
    replace, clear,
    remember(providers, series) {
      if (groups.length) snapshots.set(providers, series || {})
    },
    forView(providers, hidden, now) {
      const series = snapshots.get(providers)
      if (!series) return {}
      const comparisons = {}
      for (const { provider, rows } of groups) {
        const current = providers.find(p => p.id === provider)
        if (hidden.includes(provider) || !current) continue
        comparisons[provider] = rows.map(r => ({ number: r.number, active: r.active,
          limits: compareLimits(provider, r.input,
            r.id === null ? null : key => series['local|' + provider + '|' + r.id + '|' + key], now,
            r.active && r.id !== null ? current.limits : null) }))
          .sort((a, b) => Number(b.active) - Number(a.active) || a.number - b.number)
      }
      return Object.keys(comparisons).length ? { comparisons } : {}
    }
  }
}
