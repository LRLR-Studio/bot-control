// 0.15.6: whose limits Usage shows. Claude and Codex are read for the account Orca has active, from
// `orca account list --json`; another account's numbers never fill in for it. The reply holds emails and
// account ids: only what is named here is taken, ids stay inside this module, and nothing is logged.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildProviderViews, parseAllProviders, windowLabel } from './usage-agents.mjs'

const DAY_MIN = 1440
export const ACCOUNTS_TTL = 30000
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)

const CLAUDE_TIER_NAME = { pro: 'Pro', max: 'Max', ultra: 'Ultra', team: 'Team', enterprise: 'Enterprise', free: 'Free' }
export function formatClaudeTier(tier) {
  if (typeof tier !== 'string') return ''
  const raw = tier.trim().toLowerCase()
  if (!raw) return ''
  const maxN = /(?:^|_)max_(\d+)x$/.exec(raw)
  if (maxN) return 'Max ' + maxN[1] + 'x'
  const core = raw.replace(/^(?:default_)?claude_/, '')
  return CLAUDE_TIER_NAME[core] || ''
}
export function formatClaudePlan(planDisplayName, tier) {
  const name = typeof planDisplayName === 'string' ? planDisplayName.trim() : ''
  const t = formatClaudeTier(tier)
  if (name && t && name.toLowerCase() !== t.toLowerCase()) return `${name} (${t})`
  return name || t || null
}
// `prolite` is what Codex reports; "Pro Lite" is our spelling of it (no official one found).
const CODEX_PLAN = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro Lite', team: 'Team', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' }
export function formatCodexPlan(planType) {
  if (typeof planType !== 'string') return null
  const raw = planType.trim().toLowerCase()
  if (!raw || raw === 'unknown' || raw === 'none') return null
  if (CODEX_PLAN[raw]) return CODEX_PLAN[raw]
  if (/^[a-z][a-z0-9]*$/.test(raw)) return raw[0].toUpperCase() + raw.slice(1)
  return null
}

// The active account: its id, null for the computer's own sign-in, undefined when there is none.
function activeId(section) {
  if (!isObj(section) || !Array.isArray(section.accounts)) return undefined
  const id = section.activeAccountId
  if (typeof id === 'string' && id) return section.accounts.some(a => a?.id === id) ? id : undefined
  if (id !== null) return undefined
  return section.systemDefault?.hasAuth === true || !!section.systemDefaultEmail ? null : undefined
}

// "Ultra" is only in the account's own .claude.json. It counts when that file is of the same
// organization and names the same tier as Orca's reading; otherwise the tier stands alone.
function claudePlan(section, id, tier, home, readText) {
  const t = formatClaudeTier(tier)
  if (!t) return ''
  const acc = id === null ? null : section.accounts.find(a => a?.id === id)
  const file = id === null ? home : typeof acc?.home === 'string' && acc.home ? join(acc.home, '.claude.json') : ''
  const org = id === null ? section.systemDefaultOrganizationUuid : acc?.organizationUuid
  try {
    const o = JSON.parse(readText(file)).oauthAccount
    if (org && o.organizationUuid === org && formatClaudeTier(o.organizationRateLimitTier) === t) return formatClaudePlan(o.planDisplayName, tier) || t
  } catch {}
  return t
}

const WINDOWS = ['session', 'weekly', 'fableWeekly', 'monthly']
function entryOf(provider, section, reading, claudeConfig, readText) {
  const id = activeId(section)
  if (id === undefined) return null
  const out = { id, plan: '', limits: [] }
  const who = reading?.usageMetadata?.readingAccount
  // Just after a switch the reading can still be of the account before.
  if (!isObj(reading) || !isObj(who) || who.accountId !== id) return out
  out.plan = (provider === 'claude' ? claudePlan(section, id, reading.planType, claudeConfig, readText) : formatCodexPlan(reading.planType)) || ''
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
    out.limits.push({ provider, window, minutes, used, left: 100 - used, resetsAt: Number.isFinite(r.resetsAt) ? r.resetsAt : null, at, stale: reading.status !== 'ok' })
  }
  return out
}

// One account's last points in Orca's history file (`local|provider|account|window`).
export function seriesLimits(series, provider, id) {
  const out = []
  if (typeof id !== 'string' || !id) return out
  for (const [k, s] of Object.entries(series || {})) {
    const [, p, account, window] = k.split('|')
    const last = Array.isArray(s?.points) ? s.points.at(-1) : null
    if (p !== provider || account !== id || !window || !Array.isArray(last) || !Number.isFinite(last[0]) || !Number.isFinite(last[1])) continue
    out.push({ provider, window, minutes: Number(s.windowMinutes) || null, used: last[1], left: Math.max(0, 100 - last[1]), resetsAt: Number.isFinite(last[2]) ? last[2] * 1000 : null, at: last[0] * 1000 })
  }
  return out
}

// Internal-only account identity key per provider (never returned, serialized or logged).
// Used solely to ensure cached limits from one account never carry over to another account or after sign-out.
function accountKeysOf(result, claude, codex, agyId, subject, providers) {
  const keys = {}
  const rl = isObj(result?.rateLimits) ? result.rateLimits : {}
  keys.claude = claude ? (claude.id === null ? '__system__' : 'id:' + claude.id) : null
  keys.codex = codex ? (codex.id === null ? '__system__' : 'id:' + codex.id) : null
  keys.antigravity = agyId ? 'id:' + agyId : (subject ? 'sub:' + subject : null)
  for (const [id, p] of Object.entries(providers || {})) {
    if (id === 'claude' || id === 'codex' || id === 'antigravity') continue
    if (!p?.connected) { keys[id] = null; continue }
    const sec = result?.[id]
    const reading = rl[id]
    const aid = activeId(sec)
    if (aid !== undefined) { keys[id] = aid === null ? '__system__' : 'id:' + aid; continue }
    const who = reading?.usageMetadata?.readingAccount
    if (isObj(who) && typeof who.accountId === 'string' && who.accountId) { keys[id] = 'id:' + who.accountId; continue }
    if (isObj(who) && who.accountId === null) { keys[id] = '__system__'; continue }
    const fk = typeof reading?.usageMetadata?.failureKind === 'string'
      ? reading.usageMetadata.failureKind.trim().toLowerCase().replace(/[\s-]+/g, '_')
      : ''
    const authLost = fk === 'signed_out' || fk === 'missing_auth' || fk === 'not_configured' || fk === 'auth_expired' || fk === 'unauthenticated'
    keys[id] = (!authLost && (p.limits?.length || p.money || p.status === 'error' || p.fetching)) ? '__single__' : null
  }
  return keys
}

function parse(result, claudeConfig, readText) {
  if (!isObj(result) || !isObj(result.claude) || !isObj(result.codex)) throw new Error('unexpected account list')
  const agy = isObj(result.antigravity) ? result.antigravity : {}
  const agyId = typeof agy.activeAccountId === 'string' ? agy.activeAccountId : ''
  const subject = typeof agy.currentAccount?.subject === 'string' ? agy.currentAccount.subject : ''
  const claude = entryOf('claude', result.claude, result.rateLimits?.claude, claudeConfig, readText)
  const codex = entryOf('codex', result.codex, result.rateLimits?.codex, claudeConfig, readText)
  const providers = parseAllProviders(result, { claudeEntry: claude, codexEntry: codex, claudePlan: claude?.plan || '', codexPlan: codex?.plan || '' })
  // Active account ids stay strictly inside this module (never returned or logged); used only to match
  // the active account's own history series for pace calculation.
  const accountIds = {
    ...(claude ? { claude: claude.id } : {}),
    ...(codex ? { codex: codex.id } : {}),
    ...(agyId ? { antigravity: agyId } : {})
  }
  const accountKeys = accountKeysOf(result, claude, codex, agyId, subject, providers)
  return {
    claude,
    codex,
    has: { claude: result.claude.accounts?.length > 0, codex: result.codex.accounts?.length > 0 },
    agyId,
    // Says only whether the Antigravity account changed; no id can be read back from it.
    agyKey: agyId || subject ? createHash('sha256').update('agy|' + agyId + '|' + subject).digest('hex').slice(0, 16) : '',
    providers,
    accountIds,
    accountKeys
  }
}

// read: () => the `result` of `orca account list --json`. A failed read keeps the last good one: its
// limits are shown as old, its plan names are not shown. Switching accounts or signing out clears any
// cached limits from the earlier account; late-arriving older responses are discarded.
export function createAccounts({ read, claudeConfig = '', clock = Date.now, readText = p => readFileSync(p, 'utf8') }) {
  let good = null, ok = false, readAt = 0, flight = null, turn = 0, seq = 0
  let prevProviders = {}
  return {
    refresh(force = false) {
      if (!force && flight) return flight
      if (!force && readAt && clock() - readAt < ACCOUNTS_TTL) return Promise.resolve(ok)
      const mine = turn, gen = ++seq
      const run = flight = (async () => {
        let r = null; try { r = await read() } catch {}
        if (mine !== turn || gen !== seq) return false
        try {
          good = parse(r, claudeConfig, readText); ok = true
          for (const id of new Set([...Object.keys(prevProviders), ...Object.keys(good.providers || {})])) {
            const p = good.providers?.[id]
            const ak = good.accountKeys?.[id] ?? null
            if (!p || !p.connected || !ak) { delete prevProviders[id]; continue }
            if (prevProviders[id] && prevProviders[id].accountKey !== ak) delete prevProviders[id]
            if (!p.unreadable && !p.fetching && (p.limits?.length || p.money)) {
              prevProviders[id] = { provider: p, accountKey: ak }
            }
          }
        } catch { ok = false }
        readAt = clock()
        if (flight === run) flight = null
        return ok
      })()
      return run
    },
    // Usage was turned off: an answer still on its way opens no file and counts for nothing.
    stop() { turn++; seq++; flight = null; readAt = 0; good = null; ok = false; prevProviders = {} },
    // {limits, plan}: plan is '' when the provider has an account whose plan is not known now, and
    // undefined when there is nothing to name.
    view(provider, series) {
      const e = good?.[provider], own = Object.keys(series || {}).some(k => k.split('|')[1] === provider)
      const limits = !e ? [] : e.limits.length ? e.limits.map(l => ({ ...l, stale: l.stale || !ok })) : seriesLimits(series, provider, e.id).map(l => ({ ...l, stale: true }))
      const known = ok ? good.has[provider] || !!e : !!e || own
      return { limits, plan: ok && e?.plan ? e.plan : known ? '' : undefined }
    },
    providerViews({ series = null, agyLimits = [], geminiPlan = '', credit = null, tokenProviders = new Set(), runningByAgent = {}, now = clock() } = {}) {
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
            id: p, name: p === 'claude' ? 'Claude' : 'Codex', plan: v.plan || '', status: ok ? 'ok' : 'error',
            connected: true, unreadable: !ok, fetching: false, reason: !ok ? 'Could not read' : '',
            readAt: v.limits[0]?.at || 0, source: 'orca', accounts: null,
            limits: v.limits.map(l => ({ ...l, label: windowLabel(l.window), source: l.source || 'orca' })), money: null
          }
        }
      }
      return buildProviderViews({
        parsed,
        previous: prevProviders,
        accountKeys: good?.accountKeys || {},
        series,
        accountIds: good?.accountIds || {},
        agyLimits,
        geminiPlan,
        credit,
        tokenProviders,
        runningByAgent,
        now,
        accountsOk: ok
      })
    },
    agyLimits: series => seriesLimits(series, 'antigravity', good?.agyId).map(l => ({ ...l, stale: !ok })),
    get agyKey() { return ok ? good.agyKey : '' }
  }
}
