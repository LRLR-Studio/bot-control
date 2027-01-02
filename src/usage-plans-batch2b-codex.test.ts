// Selective new-boundary tests for item 1373 batch2b-plans (Cause 2):
// Strict Codex plan allow-list so internal/unregistered plan_type codes (like internal_tier_v2)
// never leak as arbitrary plan labels, while preserving supported tiers, unverified status, and
// explicit user-specified custom fallback separation.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccounts, formatCodexPlan } from './usage-accounts.mjs'
import { createPlanBindings, formatProviderPlan } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY } from './usage.mjs'
import { createWebView } from './web.mjs'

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

test('batch2b-plans cause2: formatCodexPlan rejects internal/unregistered codes while preserving all supported tiers', () => {
  const supported: Array<[string, string]> = [
    ['free', 'Free'],
    ['go', 'Go'],
    ['plus', 'Plus'],
    ['PRO', 'Pro'],
    ['ultra', 'Ultra'],
    ['prolite', 'Pro Lite'],
    ['pro_lite', 'Pro Lite'],
    ['pro-lite', 'Pro Lite'],
    ['pro_100', 'Pro 100'],
    ['pro-100', 'Pro 100'],
    ['pro_200', 'Pro 200'],
    ['pro_500', 'Pro 500'],
    ['team', 'Team'],
    ['business', 'Business'],
    ['business_premium', 'Business Premium'],
    ['business-premium', 'Business Premium'],
    ['enterprise', 'Enterprise'],
    ['edu', 'Edu'],
    ['k12', 'K12']
  ]
  for (const [raw, want] of supported) {
    assert.equal(formatCodexPlan(raw), want, `formatCodexPlan(${raw})`)
    assert.equal(formatProviderPlan('codex', raw), want, `formatProviderPlan(codex, ${raw})`)
  }

  const rejected = [
    '', '  ', null, undefined, 'unknown', 'none',
    'internal_tier_v2', 'weird_internal_tier_v9', 'beta_flag_3',
    'exp_pro_v2', 'staging_plan', 'pro_9999', 'canary', 'debug_bucket_1'
  ]
  for (const raw of rejected) {
    assert.equal(formatCodexPlan(raw as any), null, `formatCodexPlan(${String(raw)}) must be null`)
    assert.equal(formatProviderPlan('codex', raw as any), '', `formatProviderPlan(codex, ${String(raw)}) must be empty`)
  }
})

test('batch2b-plans cause2: unregistered Codex planType stays unverified, distinguishes explicit custom label, and yields to verified supported tier', async () => {
  const store = makeStorage()
  const bindings = createPlanBindings({ storage: store })
  await bindings.load()

  let planType = 'internal_tier_v2'
  const readReply = () => ({
    claude: { accounts: [{ id: 'cl-1' }], activeAccountId: 'cl-1', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'cx-1' }], activeAccountId: 'cx-1', systemDefault: { hasAuth: false } },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'cl-1' } } },
      codex: { provider: 'codex', status: 'ok', planType, updatedAt: NOW - 60000, weekly: win(25), usageMetadata: { readingAccount: { accountId: 'cx-1' } } }
    }
  })
  const acc = createAccounts({ read: async () => readReply(), clock: () => NOW })
  await acc.refresh(true)

  // 1) Internal/unregistered planType without custom plan -> Unverified (never leaks 'Internal Tier V2')
  const uUnverified = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    planBindings: bindings,
    customPlans: () => ({})
  })
  const agg0 = uUnverified.aggregate({})
  const codex0 = agg0.providers.find((p: any) => p.id === 'codex')
  assert.deepEqual([codex0.plan, codex0.planSource, codex0.planReason], ['', 'none', 'notReported'])
  assert.equal(agg0.plans.codex, '')
  assert.ok(!JSON.stringify(agg0).includes('Internal Tier V2'))
  assert.ok(!JSON.stringify(agg0).includes('internal_tier_v2'))
  const rem0 = buildRemainingUsage(agg0, { now: NOW, version: '1.3.0' })

  // 2) Bound explicit custom label while planType is internal_tier_v2 -> marked as custom locally, stripped on web, remaining-usage unchanged
  const cxKey = acc.planKey('codex')
  assert.match(cxKey, /^[0-9a-f]{24}$/)
  assert.equal(await bindings.bind('codex', cxKey), true)

  const uCustom = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    planBindings: bindings,
    customPlans: () => ({ codex: 'Pro Custom' })
  })
  const agg1 = uCustom.aggregate({})
  const codex1 = agg1.providers.find((p: any) => p.id === 'codex')
  assert.deepEqual([codex1.plan, codex1.planSource, codex1.planBy, codex1.planReason], ['Pro Custom', 'custom', 'layout', 'notReported'])
  assert.deepEqual(buildRemainingUsage(agg1, { now: NOW, version: '1.3.0' }), rem0, 'remaining-usage.json contract unchanged')

  const wv = createWebView()
  const web1 = wv.reply('usage', agg1)
  const webCodex1 = web1.providers.find((p: any) => p.id === 'codex')
  assert.deepEqual([webCodex1.plan, webCodex1.planSource, webCodex1.planBy], ['', 'custom', 'layout'])
  assert.equal(web1.plans.codex, undefined)
  assert.ok(!JSON.stringify(web1).includes('Pro Custom'))

  // 3) Supported verified tier (pro_200) always overrides custom label and exposes verified auto plan
  planType = 'pro_200'
  await acc.refresh(true)
  const agg2 = uCustom.aggregate({})
  const codex2 = agg2.providers.find((p: any) => p.id === 'codex')
  assert.deepEqual([codex2.plan, codex2.planSource, codex2.planBy, codex2.planReason], ['Pro 200', 'auto', 'orca', ''])
  assert.equal(agg2.plans.codex, 'Pro 200')
  const web2 = wv.reply('usage', agg2)
  assert.equal(web2.providers.find((p: any) => p.id === 'codex').plan, 'Pro 200')
  assert.equal(web2.plans.codex, 'Pro 200')
})
