// Only the local Usage reply receives these comparisons. Never add them to
// provider rows, the token cache, exports, or the account-selection inputs.
import { buildProviderViews, extractReadingLimits } from './usage-agents.mjs'

const FRESH = 20 * 60000, RETENTION = 14 * 86400000
export const windows = {
  claude: ['session', 'weekly', 'fableWeekly', 'monthly'],
  codex: ['session', 'weekly', 'monthly'],
  antigravity: ['gemini-5h', 'gemini-weekly', '3p-5h', '3p-weekly', 'gpt-5h', 'gpt-weekly', 'gemini-pro', 'gemini-flash'],
  opencode: []
}
export const validTime = (at, now) => Number.isSafeInteger(at) && at > 0 && at <= now && now - at <= RETENTION
const pct = v => Number.isFinite(v) && v >= 0 && v <= 100
const array = x => Array.isArray(x) ? x : []

export function comparisonWindows(provider, reading) {
  // Copy only numeric window data. No provider text, credentials, or balances.
  const limits = []
  const ids = array(reading.buckets).map(b => b?.id)
  if (new Set(ids).size !== ids.length) return []
  const found = extractReadingLimits(provider, reading)
  if (ids.length && found.length !== ids.length) return []
  for (const l of found) {
    if (!windows[provider].includes(l.window)) continue
    if (l.resetsAt != null && (!Number.isSafeInteger(l.resetsAt) || l.resetsAt > reading.updatedAt + 31 * 86400000)) continue
    const raw = l.rawWindow || (provider === 'codex' && l.window === 'monthly' && !reading.monthly ? 'session' : l.window)
    if (typeof raw !== 'string' || !raw || raw.includes('|')) continue
    // An alias without its original bucket key cannot borrow canonical history.
    if (ids.length && !ids.includes(raw)) continue
    limits.push({ window: l.window, rawWindow: raw, minutes: l.minutes, used: l.used, left: l.left,
      at: reading.updatedAt, resetsAt: l.resetsAt, pool: l.pool, source: 'orca' })
  }
  return limits
}

function correctDuration(key, minutes) {
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return false
  if (key === 'session' || key.endsWith('-5h')) return minutes === 300
  if (/weekly$/i.test(key)) return minutes === 10080
  return key === 'monthly' ? minutes >= 20 * 1440 && minutes <= 31 * 1440 : [300, 10080].includes(minutes)
}

// Never attach a shared slot's history to a login. It can be replaced without
// changing the "default" key. Reject wrong cycles before calling common pace.
export function compareLimits(provider, input, historyFor, now, activeLimits = null) {
  if (!input) return []
  const { limits, since, historyOnly } = input
  // Only this account's validated series can enter this one-row view.
  const selected = {}, prefix = 'local|' + provider + '|comparison|'
  const past = []
  for (const key of historyOnly ? windows[provider] : input.observed ? [] : limits.map(l => l.rawWindow)) {
    const entry = historyFor?.(key)
    const points = array(entry?.points)
    if (!points.length || (entry.source && entry.source !== 'orca')) continue
    const last = points.at(-1)
    if (!Array.isArray(last) || !Number.isSafeInteger(last[0]) || !validTime(last[0] * 1000, now) ||
        last[0] * 1000 < since || !pct(last[1]) || (last[2] != null && !Number.isSafeInteger(last[2]))) continue
    const minutes = entry.windowMinutes
    const reset = last[2] == null ? null : last[2] * 1000
    if (historyOnly) {
      const window = provider === 'codex' && key === 'session' && minutes >= 20 * 1440 ? 'monthly' : key
      if (!correctDuration(window, minutes) || (reset !== null &&
          (reset <= last[0] * 1000 || reset > last[0] * 1000 + minutes * 60000))) continue
      past.push({ window, minutes, at: last[0] * 1000, left: 100 - last[1], resetsAt: reset, observed: true })
      continue
    }
    const l = limits.find(x => x.rawWindow === key)
    if ((entry.pool && entry.pool !== l.pool) || !l.resetsAt || minutes !== l.minutes || Math.floor(l.resetsAt / 1000) !== last[2]) continue
    const valid = points.filter(pt => Array.isArray(pt) && pct(pt[1]) && Number.isSafeInteger(pt[0]) &&
      pt[0] * 1000 >= Math.max(since, l.resetsAt - minutes * 60000) && pt[0] * 1000 <= now && pt[2] === last[2])
    if (valid.length) selected[prefix + key] = { points: valid, windowMinutes: minutes }
  }
  if (historyOnly) return past.filter(l => past.filter(x => x.window === l.window).length === 1)
  // Carry the primary reader's cycle decision into the verified active
  // managed row only. Exact-reset history for pace must not resurrect a
  // suppressed window or mix old points into a newly confirmed cycle.
  const reconciled = activeLimits ? limits.flatMap(l => {
    const current = activeLimits.find(x => x.window === l.window && x.minutes === l.minutes)
    if (!current) return []
    if (current.source !== 'orca' || current.stale) return [l]
    const history = selected[prefix + l.rawWindow]
    if (history) history.points = history.points.filter(pt => pt[0] * 1000 <= current.at)
    if (current.at <= l.at) return [l]
    if (current.resetsAt !== l.resetsAt) delete selected[prefix + l.rawWindow]
    return [{ ...l, used: current.used, left: current.left, at: current.at, resetsAt: current.resetsAt }]
  }) : limits
  // Same normalizer, reconciliation and forecasting as the primary view,
  // but no previous provider, token estimates, CLI data or other accounts.
  const out = buildProviderViews({ parsed: { [provider]: { connected: true, limits: reconciled } },
    accountIds: { [provider]: 'comparison' }, series: selected, now }).providers.find(p => p.id === provider)
  return (out?.limits || []).filter(l => correctDuration(l.window, l.minutes) && validTime(l.at, now)).map(l => {
    const expiresAt = Math.min(l.at + FRESH, l.resetsAt ?? Infinity)
    const observed = input.observed || l.stale || expiresAt <= now || !l.resetsAt || l.resetsAt > l.at + l.minutes * 60000
    const p = observed || !historyFor ? null : l.pace
    return { window: l.window, minutes: l.minutes, at: l.at, left: l.left, resetsAt: l.resetsAt, observed, expiresAt,
      pace: p ? { basis: p.basis, runsOut: p.runsOut, hoursLeft: p.hoursLeft, beforeResetHours: p.beforeResetHours } : null }
  })
}
