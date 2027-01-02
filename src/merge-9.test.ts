// merge-9 integration test: batch2b-plans (Grok heterogeneous identity + Codex strict allow-list) + web/remaining-usage touchpoints.
// Reuses prior passing tests; checks ONLY the new merged touchpoint of auto/unverified/custom plans and Web exposure.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccounts } from './usage-accounts.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY } from './usage.mjs'
import { createWebView } from './web.mjs'

const NOW = Date.parse('2027-01-02T07:45:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })

function makeStorage(seed: Record<string, any> = { 'prefs:v1': { v: 1 } }) {
  const m = new Map<string, any>(Object.entries(seed))
  return {
    async get(k: string) { return m.has(k) ? structuredClone(m.get(k)) : null },
    async set(k: string, v: any) { m.set(k, structuredClone(v)) },
    async delete(k: string) { m.delete(k) },
    async keys() { return [...m.keys()] }
  }
}

test('merge-9 touchpoint: Grok email+userId auto/conflict + Codex unknown-slug/custom/allow-listed auto vs Web privacy and remaining-usage contract', async () => {
  let reply: any = {
    claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'x1', email: 'codex-a@secret.example' }], activeAccountId: 'x1', systemDefault: { hasAuth: false } },
    grok: {
      accounts: [
        { id: 'g1', email: 'grok-a@secret.example', userId: 'usr-grok-a' },
        { id: 'g2', email: 'grok-b@secret.example', userId: 'usr-grok-b' }
      ],
      activeAccountId: 'g1'
    },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { readingAccount: { accountId: 'c1' } } },
      // Codex internal/unregistered slug -> must stay unverified (not exposed as 'Internal Tier V2'), custom label allowed locally when bound, blocked on Web.
      codex: { provider: 'codex', status: 'ok', planType: 'internal_tier_v2', updatedAt: NOW - 60000, weekly: win(30), usageMetadata: { readingAccount: { accountId: 'x1' } } },
      // Normal Orca Grok OAuth shape: authProvenance has email + tier, loginIdentity has userId -> auto 'Pro' locally AND on Web without leaking PII.
      grok: {
        provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(25),
        usageMetadata: {
          source: 'oauth',
          readingAccount: { accountId: 'g1' },
          loginIdentity: 'usr-grok-a',
          authProvenance: 'grok-a@secret.example (SUBSCRIPTION_TIER_PRO)'
        }
      }
    }
  }

  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  const bindings = createPlanBindings({ storage: makeStorage() })
  await acc.refresh(true)
  await bindings.load()

  // Bind a custom label to Codex active account x1 while Codex reports unregistered internal_tier_v2
  assert.equal(await bindings.bind('codex', acc.planKey('codex')), true)
  const u = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    planBindings: bindings,
    customPlans: () => ({ codex: 'Codex Custom Label', grok: 'Custom Over Auto' })
  })

  const snap1 = await u.limitsOnly()
  const local1 = Object.fromEntries(snap1.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([local1.grok.plan, local1.grok.planSource, local1.grok.planBy], ['Pro', 'auto', 'orca'])
  assert.deepEqual([local1.codex.plan, local1.codex.planSource, local1.codex.planBy], ['Codex Custom Label', 'custom', 'layout'])

  const wv = createWebView()
  const web1 = wv.reply('usage', snap1)
  const web1ById = Object.fromEntries(web1.providers.map((p: any) => [p.id, p]))
  assert.deepEqual(web1.plans, { claude: 'Max 5x', grok: 'Pro' }, 'Web forwards verified auto plans only')
  assert.deepEqual([web1ById.grok.plan, web1ById.grok.planSource], ['Pro', 'auto'])
  assert.deepEqual([web1ById.codex.plan, web1ById.codex.planSource], ['', 'custom'])
  const web1Dump = JSON.stringify(web1)
  for (const secret of ['Codex Custom Label', 'Custom Over Auto', 'Internal Tier V2', 'internal_tier_v2', 'grok-a@secret.example', 'usr-grok-a', 'codex-a@secret.example']) {
    assert.ok(!web1Dump.includes(secret), `web1 leaked ${secret}`)
  }

  // Legacy payload without providers still emits plans: {}
  const legacyNoProv = { ...snap1, providers: undefined }
  assert.deepEqual(wv.reply('usage', legacyNoProv).plans, {})

  // remaining-usage.json contract: codex.plan is null (never internal_tier_v2 or custom label), zero PII
  const rem1 = buildRemainingUsage(snap1, { now: NOW, version: '1.3.0' })
  assert.equal(rem1.sources.codex.plan, null)
  assert.equal(rem1.sources.claude_subscription.plan, 'Max 5x')
  const rem1Dump = JSON.stringify(rem1)
  for (const secret of ['Codex Custom Label', 'Internal Tier V2', 'grok-a@secret.example', 'usr-grok-a']) {
    assert.ok(!rem1Dump.includes(secret), `rem1 leaked ${secret}`)
  }

  // Cross-account conflict on Grok (g1 email + g2 userId) + valid Codex allow-listed plan (pro_200)
  reply.rateLimits.grok.usageMetadata.loginIdentity = 'usr-grok-b'
  reply.rateLimits.codex.planType = 'pro_200'
  await acc.refresh(true)
  const snap2 = await u.limitsOnly()
  const local2 = Object.fromEntries(snap2.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([local2.grok.plan, local2.grok.planSource, local2.grok.planReason], ['', 'none', 'accountSwitched'])
  assert.equal(local2.grok.limits.length, 0)
  assert.deepEqual([local2.codex.plan, local2.codex.planSource, local2.codex.planBy], ['Pro 200', 'auto', 'orca'])

  const web2 = wv.reply('usage', snap2)
  assert.deepEqual(web2.plans, { claude: 'Max 5x', codex: 'Pro 200' })
  const web2ById = Object.fromEntries(web2.providers.map((p: any) => [p.id, p]))
  assert.equal(web2ById.grok.plan, '')
  assert.equal(web2ById.codex.plan, 'Pro 200')
  assert.equal(buildRemainingUsage(snap2, { now: NOW, version: '1.3.0' }).sources.codex.plan, 'Pro 200')

  // Non-roster Grok conflict (same-kind email conflict) sets planBindable: false as well
  delete reply.grok
  reply.rateLimits.grok.usageMetadata = { source: 'oauth', loginIdentity: 'grok-b@secret.example', authProvenance: 'grok-a@secret.example (SUBSCRIPTION_TIER_PRO)' }
  await acc.refresh(true)
  const snap3 = await u.limitsOnly()
  const local3Grok = snap3.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([local3Grok.plan, local3Grok.planSource, local3Grok.planReason], ['', 'none', 'accountSwitched'])
  assert.equal(local3Grok.limits.length, 0)
  assert.equal(local3Grok.planBindable, false)
})
