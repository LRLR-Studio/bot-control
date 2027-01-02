// Selective new-boundary tests for item 1373 batch2b-plans (Cause 1):
// Same-kind identity comparison matching Orca 1.4.329 Grok field contract (authProvenance email
// + loginIdentity userId), per-cue roster conflict guard, cross-kind non-equivalence, identity
// loss eviction, and Grok OAuth automatic tier preservation.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccounts } from './usage-accounts.mjs'
import { hasIdentityConflict } from './usage-agents.mjs'
import { createPlanBindings, extractGrokOAuthPlan, PLAN_BINDINGS_KEY } from './usage-plans.mjs'
import { DAY } from './usage.mjs'

const NOW = Date.parse('2027-01-02T06:00:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })

function makeStorage(seed: Record<string, any> = { 'prefs:v1': { v: 1 } }) {
  const m = new Map<string, any>(Object.entries(seed))
  return {
    map: m,
    async get(k: string) { return m.has(k) ? structuredClone(m.get(k)) : null },
    async set(k: string, v: any) { m.set(k, structuredClone(v)) },
    async delete(k: string) { m.delete(k) },
    async keys() { return [...m.keys()] }
  }
}

function baseReply(grokReading: any, grokSection?: any): any {
  return {
    claude: { accounts: [{ id: 'cl-a' }], activeAccountId: 'cl-a', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'cx-a' }], activeAccountId: 'cx-a', systemDefault: { hasAuth: false } },
    ...(grokSection ? { grok: grokSection } : {}),
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'cl-a' } } },
      codex: { provider: 'codex', status: 'ok', planType: 'pro', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'cx-a' } } },
      grok: grokReading
    }
  }
}

test('batch2b-plans cause1: Orca Grok email authProvenance + userId loginIdentity preserves auto plan without false conflict, while rejecting same-kind & cross-account mismatches', async () => {
  // 1) Real Orca 1.4.329 Grok OAuth contract: authProvenance prefers email + (tier), loginIdentity prefers userId
  const realGrokAuto = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(25),
    usageMetadata: {
      source: 'oauth',
      authProvenance: 'grok-a@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-grok-a-secret'
    }
  }
  assert.equal(hasIdentityConflict(null, undefined, realGrokAuto), false)
  assert.equal(extractGrokOAuthPlan(realGrokAuto), 'SuperGrok Heavy')

  const acc = createAccounts({ read: async () => baseReply(realGrokAuto), clock: () => NOW })
  await acc.refresh(true)
  const pv = acc.providerViews({ now: NOW, customPlans: { grok: 'Wrong Manual' } })
  const grok = pv.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource, grok.planBy, grok.planReason], ['SuperGrok Heavy', 'auto', 'orca', ''])
  assert.equal(grok.planAccountScoped, true)
  assert.ok(!JSON.stringify(pv).includes('grok-a@secret.example'))
  assert.ok(!JSON.stringify(pv).includes('usr-grok-a-secret'))

  // 2) Same-kind mismatch: email vs different email -> rejected everywhere
  const emailConflict = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(20),
    usageMetadata: {
      source: 'oauth',
      authProvenance: 'alice@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'bob@secret.example'
    }
  }
  assert.equal(hasIdentityConflict(null, undefined, emailConflict), true)
  assert.equal(extractGrokOAuthPlan(emailConflict), '')

  // 3) Same-kind mismatch: non-email userId vs different non-email userId -> rejected everywhere
  const idConflict = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(20),
    usageMetadata: {
      source: 'oauth',
      authProvenance: 'usr-alice (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-bob'
    }
  }
  assert.equal(hasIdentityConflict(null, undefined, idConflict), true)
  assert.equal(extractGrokOAuthPlan(idConflict), '')

  const accIdConflict = createAccounts({ read: async () => baseReply(idConflict), clock: () => NOW })
  await accIdConflict.refresh(true)
  assert.equal(accIdConflict.planKey('grok'), '', 'conflicted reading must never produce a bindable planKey')
  const pvIdConflict = accIdConflict.providerViews({ now: NOW, customPlans: { grok: 'Custom' } })
  const grokIdConflict = pvIdConflict.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grokIdConflict.plan, grokIdConflict.planSource, grokIdConflict.planReason], ['', 'none', 'accountSwitched'])
  assert.equal(grokIdConflict.planBindable, false)
  assert.equal(grokIdConflict.limits.length, 0)

  // 4) Mixed-kind with conflicting readingAccount.email or account.userId -> rejected in both helpers
  const metaEmailConflict = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(20),
    usageMetadata: {
      source: 'oauth',
      readingAccount: { email: 'bob@secret.example' },
      authProvenance: 'alice@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-alice'
    }
  }
  assert.equal(hasIdentityConflict(null, undefined, metaEmailConflict), true)
  assert.equal(extractGrokOAuthPlan(metaEmailConflict), '')

  const metaUserIdConflict = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(20),
    usageMetadata: {
      source: 'oauth',
      account: { userId: 'usr-alice' },
      authProvenance: 'alice@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-bob'
    }
  }
  assert.equal(hasIdentityConflict(null, undefined, metaUserIdConflict), true)
  assert.equal(extractGrokOAuthPlan(metaUserIdConflict), '')

  // 5) Per-cue roster conflict guard (prevents activeMatched bypass when email matches g1 but userId belongs to g2)
  const grokSec = {
    accounts: [
      { id: 'g1', email: 'alice@secret.example', subject: 'usr-alice' },
      { id: 'g2', email: 'bob@secret.example', subject: 'usr-bob' }
    ],
    activeAccountId: 'g1'
  }
  const mixedRosterBleed = {
    provider: 'grok',
    status: 'ok',
    updatedAt: NOW - 60000,
    weekly: win(30),
    usageMetadata: {
      source: 'oauth',
      readingAccount: { accountId: 'g1' },
      authProvenance: 'alice@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-bob'
    }
  }
  assert.equal(hasIdentityConflict(grokSec, 'g1', mixedRosterBleed), true, 'userId belonging to inactive g2 must conflict even when email matches active g1')
  const accBleed = createAccounts({ read: async () => baseReply(mixedRosterBleed, grokSec), clock: () => NOW })
  await accBleed.refresh(true)
  const grokBleed = accBleed.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grokBleed.plan, grokBleed.planSource, grokBleed.planReason], ['', 'none', 'accountSwitched'])
  assert.equal(grokBleed.limits.length, 0)

  // Matching active account g1 (email + matching subject/userId) passes cleanly and preserves Grok auto plan
  const matchedRoster = {
    ...mixedRosterBleed,
    usageMetadata: {
      source: 'oauth',
      readingAccount: { accountId: 'g1' },
      authProvenance: 'alice@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)',
      loginIdentity: 'usr-alice'
    }
  }
  assert.equal(hasIdentityConflict(grokSec, 'g1', matchedRoster), false)
  const accMatched = createAccounts({ read: async () => baseReply(matchedRoster, grokSec), clock: () => NOW })
  await accMatched.refresh(true)
  const grokMatched = accMatched.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grokMatched.plan, grokMatched.planSource, grokMatched.planReason], ['SuperGrok Heavy', 'auto', ''])

  // Single-account roster with explicit userId still catches same-kind userId mismatch
  const singleSec = { accounts: [{ id: 'g1', email: 'alice@secret.example', userId: 'usr-alice' }], activeAccountId: 'g1' }
  assert.equal(hasIdentityConflict(singleSec, 'g1', mixedRosterBleed), true)
})

test('batch2b-plans cause1: different identifier kinds are never assumed to be the same person, and partial/complete identity loss evicts cache and custom plans', async () => {
  const store = makeStorage()
  const bindings = createPlanBindings({ storage: store })
  await bindings.load()
  const customPlans = { grok: 'SuperGrok Heavy' }

  // 1) Cross-kind non-equivalence: email-only reading -> userId-only reading must NOT inherit binding or prevProviders limits
  let reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(15),
    usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example' }
  })
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  const emailOnlyKey = acc.planKey('grok')
  assert.match(emailOnlyKey, /^[0-9a-f]{24}$/)
  assert.equal(await bindings.bind('grok', emailOnlyKey), true)

  let grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource], ['SuperGrok Heavy', 'custom'])

  // Switch to userId-only reading (different kind, no email) -> different key, custom plan withheld
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 30000, weekly: win(40),
    usageMetadata: { source: 'oauth', loginIdentity: 'usr-grok-a-secret' }
  })
  await acc.refresh(true)
  const uidOnlyKey = acc.planKey('grok')
  assert.match(uidOnlyKey, /^[0-9a-f]{24}$/)
  assert.notEqual(uidOnlyKey, emailOnlyKey, 'email-only and userId-only readings must never map to the same principal key')
  grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource, grok.planReason], ['', 'none', 'accountSwitched'])

  // Error under email-only after userId-only -> prevProviders evicted (no 40% carry-over)
  reply = baseReply({
    provider: 'grok', status: 'error', updatedAt: NOW, error: 'rate limited',
    usageMetadata: { source: 'oauth', failureKind: 'rate_limited', authProvenance: 'grok-a@secret.example' }
  })
  await acc.refresh(true)
  grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.equal(grok.limits.length, 0, 'cross-kind transition must evict previous provider limits')

  // 2) Identity loss from full (email + userId) -> partial (email only / userId only) -> complete (generic Grok account)
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 20000, weekly: win(12),
    usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example', loginIdentity: 'usr-grok-a-secret' }
  })
  await acc.refresh(true)
  const fullKey = acc.planKey('grok')
  assert.notEqual(fullKey, emailOnlyKey)
  assert.notEqual(fullKey, uidOnlyKey)
  assert.equal(await bindings.bind('grok', fullKey), true)

  // Same session with tier suffix keeps identical key and shows verified auto plan
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 15000, weekly: win(12),
    usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)', loginIdentity: 'usr-grok-a-secret' }
  })
  await acc.refresh(true)
  assert.equal(acc.planKey('grok'), fullKey, 'adding OAuth tier suffix for same email+userId keeps same principal key')
  grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource], ['SuperGrok Heavy', 'auto'])

  // Partial identity loss: loginIdentity dropped -> key changes, custom plan withheld
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 10000, weekly: win(18),
    usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example' }
  })
  await acc.refresh(true)
  assert.notEqual(acc.planKey('grok'), fullKey)
  grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource, grok.planReason], ['', 'none', 'accountSwitched'])

  // Complete identity loss: generic 'Grok account' & no loginIdentity -> __single__, custom plan withheld & prev limits evicted on error
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 5000, weekly: win(22),
    usageMetadata: { source: 'oauth', authProvenance: 'Grok account' }
  })
  await acc.refresh(true)
  assert.equal(acc.planKey('grok'), '__single__')
  grok = acc.providerViews({ now: NOW, customPlans, planBindings: bindings }).providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grok.plan, grok.planSource, grok.planReason, grok.planAccountScoped], ['', 'none', 'accountSwitched', false])

  // 3) Shared login fallback (readingAccount.accountId === null): losing or changing authProvenance while keeping loginIdentity changes sharedPrincipalKey
  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 4000, weekly: win(20),
    usageMetadata: { source: 'oauth', readingAccount: { accountId: null }, authProvenance: 'grok-a@secret.example', loginIdentity: 'usr-grok-a-secret' }
  })
  await acc.refresh(true)
  const sharedFullKey = acc.planKey('grok')
  assert.match(sharedFullKey, /^[0-9a-f]{24}$/)

  reply = baseReply({
    provider: 'grok', status: 'ok', updatedAt: NOW - 2000, weekly: win(20),
    usageMetadata: { source: 'oauth', readingAccount: { accountId: null }, loginIdentity: 'usr-grok-a-secret' }
  })
  await acc.refresh(true)
  assert.notEqual(acc.planKey('grok'), sharedFullKey, 'sharedPrincipalKey must include both loginIdentity and authProvenance')

  // Verify zero raw identifiers ever written to storage
  const rawStore = JSON.stringify(store.map.get(PLAN_BINDINGS_KEY))
  for (const leak of ['grok-a@secret.example', 'usr-grok-a-secret', 'SuperGrok Heavy']) {
    assert.ok(!rawStore.includes(leak), `storage leaked ${leak}`)
  }
})
