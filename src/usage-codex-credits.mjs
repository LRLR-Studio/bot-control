// Only the current account response may supply a local detail. The provider
// arrays identify its snapshots without putting a balance on any shared row.
const MAX_AGE = 20 * 60000

export function codexCreditDetail(reading, now) {
  const at = reading?.updatedAt, extra = reading?.extraUsage
  if (!Number.isFinite(now) || reading?.status !== 'ok' || reading.error != null || reading.stale ||
      !Number.isSafeInteger(at) || at <= 0 || at > now || now - at >= MAX_AGE ||
      !extra || Array.isArray(extra) || extra.unit !== 'credits' || extra.enabled !== true ||
      extra.disabledReason != null || extra.stale ||
      (extra.resetsAt != null && (!Number.isSafeInteger(extra.resetsAt) || extra.resetsAt <= now))) return null
  const expiresAt = Math.min(at + MAX_AGE, extra.resetsAt ?? Infinity)
  const { unlimited, balance } = extra
  if (unlimited !== undefined && typeof unlimited !== 'boolean') return null
  if (balance != null && (!Number.isFinite(balance) || balance < 0)) return null
  if (!unlimited && balance == null) return null
  const views = new WeakSet()
  return {
    remember(providers) { views.add(providers) },
    forView(providers, time) {
      if (!views.has(providers) || !(time >= at && time < expiresAt)) return null
      return unlimited ? { unlimited: true, expiresAt } : { balance, expiresAt }
    }
  }
}

// The context comes from the host, never from the request payload.
export function localCreditFields(accounts, usage, panel, { known, prefs }) {
  if (typeof panel?.id !== 'string' || !panel.id.trim() || panel.id === 'web' ||
      known !== true || !['limits', 'full'].includes(prefs?.usage) || prefs.hideUsage !== 'off' ||
      !Array.isArray(prefs.hiddenAgents) ||
      !usage || usage.partial || usage.missing || (usage.only === 'limits') !== (prefs.usage === 'limits')) return {}
  const codexCredits = !prefs.hiddenAgents.includes('codex') && accounts.localCodexCredits?.(usage.providers)
  const details = codexCredits ? { codexCredits } : {}
  try { return { ...details, ...accounts.localComparisons?.(usage.providers, prefs.hiddenAgents) } }
  catch { return details }
}
