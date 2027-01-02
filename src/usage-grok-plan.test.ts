// Selective synthetic unit, security, race-condition, web-privacy, and real-Chrome UI tests for
// optional local Grok CLI auxiliary plan lookup (`usage.askGrok`).
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAccounts } from './usage-accounts.mjs'
import { parseAllProviders } from './usage-agents.mjs'
import {
  createGrokPlan,
  execGrokJson,
  extractOrcaGrokContext,
  minimalGrokEnv,
  normalizeGrokPeriod,
  parseResetTimestampMs,
  readGrokCliPlan,
  resolveTrustedGrokBin,
  sameResetTimestamp,
  verifyGrokCliPlan
} from './usage-grok-plan.mjs'
import { createPlanBindings, formatTrustedGrokCliPlan } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage } from './usage.mjs'
import { createWebView } from './web.mjs'
import { createUsageRunner } from './worker.mjs'
import { checkLayout } from '../tools/check-layout.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { openPanel, team } from './panel-helper.ts'
import './layout.js'

const L = (globalThis as any).BotLayout
const NOW = Date.UTC(2027, 0, 2, 11, 0, 0) // 2027-01-02T11:00:00Z
const RESET_MS = Date.UTC(2027, 0, 5, 18, 47, 27, 279) // 2027-01-05T18:47:27.279Z
const RESET_ISO = '2027-01-05T18:47:27Z' // second precision (279ms diff)

function baseOrcaResult(grokReading: any, grokSection?: any) {
  return {
    claude: { activeAccountId: 'c1', accounts: [{ id: 'c1', email: 'claude@example.com' }] },
    codex: { activeAccountId: 'x1', accounts: [{ id: 'x1', email: 'codex@example.com' }] },
    ...(grokSection !== undefined ? { grok: grokSection } : {}),
    rateLimits: {
      claude: {
        status: 'ok', planType: 'pro', updatedAt: NOW - 60000,
        session: { usedPercent: 20, windowMinutes: 300, resetsAt: NOW + 3600000 },
        usageMetadata: { readingAccount: { accountId: 'c1' } }
      },
      codex: {
        status: 'ok', planType: 'plus', updatedAt: NOW - 60000,
        session: { usedPercent: 10, windowMinutes: 300, resetsAt: NOW + 3600000 },
        usageMetadata: { readingAccount: { accountId: 'x1' } }
      },
      grok: grokReading
    }
  }
}

function grokOAuthReading(overrides: Record<string, any> = {}) {
  return {
    provider: 'grok',
    status: 'ok',
    error: null,
    updatedAt: NOW - 60000,
    session: null,
    weekly: { usedPercent: 4, windowMinutes: 10080, resetsAt: RESET_MS },
    usageMetadata: {
      source: 'oauth',
      lastSuccessfulSource: 'oauth',
      authProvenance: 'alice@example.com',
      loginIdentity: '11111111-2222-4333-8444-555555555555'
    },
    ...overrides
  }
}

test('pure verification: email + period + sec/ms resetsAt precision + trusted Premium allow-list + Orca priority', () => {
  // Trusted Grok CLI tier allow-list
  assert.equal(formatTrustedGrokCliPlan('Premium'), 'Premium')
  assert.equal(formatTrustedGrokCliPlan('premium'), 'Premium')
  assert.equal(formatTrustedGrokCliPlan('SUBSCRIPTION_TIER_PREMIUM'), 'Premium')
  assert.equal(formatTrustedGrokCliPlan('SuperGrok Heavy'), 'SuperGrok Heavy')
  assert.equal(formatTrustedGrokCliPlan('Free'), 'Free')
  assert.equal(formatTrustedGrokCliPlan(''), '')
  assert.equal(formatTrustedGrokCliPlan('unknown'), '')
  assert.equal(formatTrustedGrokCliPlan('Corp Custom Workspace'), '')
  assert.equal(formatTrustedGrokCliPlan('alice@example.com'), '')

  // Reset timestamp precision: exact or sec/ms precision only, non-expired
  assert.equal(sameResetTimestamp(RESET_MS, Date.parse(RESET_ISO), NOW), true, '279ms floor precision matches')
  assert.equal(sameResetTimestamp(RESET_MS, RESET_MS, NOW), true, 'exact ms matches')
  assert.equal(sameResetTimestamp(Date.UTC(2027, 0, 5, 18, 47, 27, 850), Date.UTC(2027, 0, 5, 18, 47, 28, 0), NOW), true, 'round-to-second matches')
  assert.equal(sameResetTimestamp(Date.UTC(2027, 0, 5, 18, 47, 27, 279), Date.UTC(2027, 0, 5, 18, 47, 28, 0), NOW), false, 'non-rounding next second rejected')
  assert.equal(sameResetTimestamp(Date.UTC(2027, 0, 5, 18, 47, 27, 0), Date.UTC(2027, 0, 5, 18, 47, 28, 0), NOW), false, '1 full second apart rejected')
  assert.equal(sameResetTimestamp(Date.UTC(2027, 0, 5, 18, 47, 27, 279), Date.UTC(2027, 0, 5, 18, 47, 27, 500), NOW), false, 'distinct non-zero ms rejected')
  assert.equal(sameResetTimestamp(RESET_MS, Date.parse(RESET_ISO), RESET_MS + 10), false, 'expired reset rejected')
  assert.equal(parseResetTimestampMs('2027-01-05'), null, 'date-only rejected')
  assert.equal(normalizeGrokPeriod('weekly'), 'weekly')
  assert.equal(normalizeGrokPeriod('quarterly'), '')

  // Orca context extraction + verification
  const res = baseOrcaResult(grokOAuthReading())
  const parsed = parseAllProviders(res)
  const ctx = extractOrcaGrokContext(res, parsed.grok, 'login:abc', NOW)
  assert.equal(ctx.eligible, true)
  assert.equal(ctx.hasOrcaPlan, false)
  assert.equal(ctx.periods.weekly, RESET_MS)

  const ok = verifyGrokCliPlan({
    orcaContext: ctx,
    whoami: { status: 'authenticated', isAuthenticated: true, userInfo: { email: '  ALICE@Example.com  ', userId: 12345 } },
    usage: { status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 4.55, resetsAt: RESET_ISO, partialFailure: null },
    now: NOW
  })
  assert.deepEqual(ok, { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) })

  // Mandatory rejection combinations
  const badCases: [string, any, any, number?][] = [
    ['explicit email mismatch', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'bob@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }],
    ['CLI logged out flag', { status: 'authenticated', isAuthenticated: false, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }],
    ['CLI logged out status', { status: 'unauthenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }],
    ['empty CLI email', { status: 'authenticated', isAuthenticated: true, userInfo: { email: '' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }],
    ['usage status not ok', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'error', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }],
    ['partial failure', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO, partialFailure: 'timeout' }],
    ['empty plan', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: '', period: 'weekly', resetsAt: RESET_ISO }],
    ['untrusted plan', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Internal Beta Tier', period: 'weekly', resetsAt: RESET_ISO }],
    ['different period', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'daily', resetsAt: RESET_ISO }],
    ['different resetsAt', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: '2027-01-05T18:47:29Z' }],
    ['empty resetsAt', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: '' }],
    ['expired now', { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }, { status: 'ok', plan: 'Premium', period: 'weekly', resetsAt: RESET_ISO }, RESET_MS + 1]
  ]
  for (const [label, whoami, usage, atNow] of badCases) {
    assert.equal(verifyGrokCliPlan({ orcaContext: ctx, whoami, usage, now: atNow ?? NOW }).ok, false, label)
  }

  // Orca verified plan ALWAYS wins (ineligible for CLI lookup)
  for (const reading of [
    grokOAuthReading({ planType: 'SuperGrok' }),
    grokOAuthReading({ usageMetadata: { source: 'oauth', authProvenance: 'alice@example.com (SuperGrok)', loginIdentity: '11111111-2222-4333-8444-555555555555' } })
  ]) {
    const r = baseOrcaResult(reading)
    const p = parseAllProviders(r)
    const c = extractOrcaGrokContext(r, p.grok, 'login:abc', NOW)
    assert.equal(c.eligible, false)
    assert.equal(c.hasOrcaPlan, true)
  }
})

test('trusted executable path, fixed args, non-shell spawn, timeout, overflow, and email mismatch short-circuit', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-grok-bin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const target = join(dir, 'agent-host-fake')
  const link = join(dir, 'grok')
  const logFile = join(dir, 'calls.log')
  const modeFile = join(dir, 'mode.txt')
  writeFileSync(target, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, args.join(' ') + '\\n');
const mode = fs.existsSync(${JSON.stringify(modeFile)}) ? fs.readFileSync(${JSON.stringify(modeFile)}, 'utf8').trim() : 'ok';
if (args[0] === 'whoami') {
  if (mode === 'timeout') { setTimeout(() => {}, 10000); return; }
  if (mode === 'overflow') { process.stdout.write('{"a":"' + 'x'.repeat(80000) + '"}'); return; }
  if (mode === 'logged_out') { process.exit(1); }
  if (mode === 'mismatch') { console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'other@example.com' } })); return; }
  console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } }));
  return;
}
if (args[0] === 'usage') {
  if (mode === 'bad_json') { process.stdout.write('{broken'); return; }
  console.log(JSON.stringify({ status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 4.55, resetsAt: ${JSON.stringify(RESET_ISO)}, partialFailure: null }));
}
`, { mode: 0o700 })
  symlinkSync(target, link)

  // Path trust checks
  assert.equal(resolveTrustedGrokBin({ bin: 'grok' }), '', 'relative path rejected')
  assert.equal(resolveTrustedGrokBin({ bin: link }), link, 'trusted symlink preserved for multi-call argv[0]')
  const worldWritable = join(dir, 'ww-grok')
  writeFileSync(worldWritable, '#!/bin/sh\necho ok\n', { mode: 0o777 })
  chmodSync(worldWritable, 0o777)
  assert.equal(resolveTrustedGrokBin({ bin: worldWritable }), '', 'world-writable binary rejected')

  // Fixed args allow-list
  const badArg = await execGrokJson(link, ['about', '--json'])
  assert.equal(badArg.ok, false)
  assert.equal(badArg.reason, 'invalid_invocation')

  const res = baseOrcaResult(grokOAuthReading())
  const ctx = extractOrcaGrokContext(res, parseAllProviders(res).grok, 'login:abc', NOW)

  // Normal success via real spawn (shell: false)
  writeFileSync(modeFile, 'ok')
  const ok = await readGrokCliPlan({ orcaContext: ctx, bin: link, clock: () => NOW })
  assert.deepEqual(ok, { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) })

  // Email mismatch must NOT call `grok usage --json`
  writeFileSync(logFile, '')
  writeFileSync(modeFile, 'mismatch')
  const mis = await readGrokCliPlan({ orcaContext: ctx, bin: link, clock: () => NOW })
  assert.equal(mis.ok, false)
  assert.equal(mis.reason, 'email_mismatch')
  assert.equal(await import('node:fs').then(m => m.readFileSync(logFile, 'utf8').trim()), 'whoami --format json')

  // Logged out, timeout, overflow, corrupt JSON
  writeFileSync(modeFile, 'logged_out')
  assert.equal((await readGrokCliPlan({ orcaContext: ctx, bin: link, clock: () => NOW })).ok, false)

  writeFileSync(modeFile, 'timeout')
  const to = await readGrokCliPlan({ orcaContext: ctx, bin: link, timeout: 250, clock: () => NOW })
  assert.equal(to.ok, false)
  assert.equal(to.reason, 'timeout')

  writeFileSync(modeFile, 'overflow')
  const ov = await readGrokCliPlan({ orcaContext: ctx, bin: link, maxBytes: 2048, clock: () => NOW })
  assert.equal(ov.ok, false)
  assert.equal(ov.reason, 'overflow')

  writeFileSync(modeFile, 'bad_json')
  assert.equal((await readGrokCliPlan({ orcaContext: ctx, bin: link, clock: () => NOW })).ok, false)
})

test('cache bounds, dedup, mid-lookup account switch, delayed response, update inversion, logout, expiry, and disable', async () => {
  let now = NOW
  let enabled = true
  let currentRes = baseOrcaResult(grokOAuthReading())
  const makeCtx = (r: any, at = now) => extractOrcaGrokContext(r, parseAllProviders(r).grok, '', at)
  let liveCtx = makeCtx(currentRes)

  // 1. Mid-lookup account switch: Account A starts, switches to Account B before resolving -> A never leaks to B.
  let releaseSwitch!: () => void
  let calls = 0
  const switchPlan = createGrokPlan({
    clock: () => now,
    getContext: () => liveCtx,
    isEnabled: () => enabled,
    read: async ({ orcaContext, isStillValid }) => {
      calls++
      if (calls === 1) await new Promise<void>(r => { releaseSwitch = r })
      if (!isStillValid()) return { ok: false, reason: 'stale_context' }
      return { ok: true, plan: orcaContext.email === 'alice@example.com' ? 'Premium' : 'Basic', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) }
    }
  })
  const pA = switchPlan.refresh(liveCtx)
  // Switch to Bob while Alice's lookup is in flight
  liveCtx = makeCtx(baseOrcaResult(grokOAuthReading({
    usageMetadata: { source: 'oauth', authProvenance: 'bob@example.com', loginIdentity: '22222222-2222-4333-8444-555555555555' }
  })))
  releaseSwitch()
  assert.equal(await pA, false, 'switched-away Account A response discarded')
  assert.equal(switchPlan.name(liveCtx), '', 'Account B never inherits Account A plan')

  // 2. Delayed response + update inversion: slow request 1 (updatedAt T1 -> Premium) superseded by fast request 2 (updatedAt T2 -> CLI logged out)
  liveCtx = makeCtx(baseOrcaResult(grokOAuthReading({ updatedAt: NOW - 60000 })))
  let releaseSlow!: () => void
  let seqCalls = 0
  const racePlan = createGrokPlan({
    clock: () => now,
    getContext: () => liveCtx,
    isEnabled: () => enabled,
    read: async () => {
      seqCalls++
      if (seqCalls === 1) {
        await new Promise<void>(r => { releaseSlow = r })
        return { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) }
      }
      return { ok: false, reason: 'cli_logged_out' }
    }
  })
  const r1 = racePlan.refresh(liveCtx, true)
  // Newer Orca reading arrives and triggers refresh (CLI logged out)
  liveCtx = makeCtx(baseOrcaResult(grokOAuthReading({ updatedAt: NOW - 10000 })))
  const r2 = racePlan.refresh(liveCtx, true)
  await r2
  releaseSlow()
  assert.equal(await r1, false, 'delayed response from earlier sequence discarded')
  assert.equal(racePlan.name(liveCtx), '', 'delayed Premium does not overwrite newer logged-out state')

  // Update inversion: older updatedAt after newer updatedAt is rejected
  let invCalls = 0
  const invPlan = createGrokPlan({
    clock: () => now,
    getContext: () => liveCtx,
    isEnabled: () => enabled,
    read: async () => { invCalls++; return { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) } }
  })
  liveCtx = makeCtx(baseOrcaResult(grokOAuthReading({ updatedAt: NOW - 10000 })))
  assert.equal(await invPlan.refresh(liveCtx), true)
  assert.equal(invPlan.name(liveCtx), 'Premium')
  assert.equal(invCalls, 1)

  // Duplicate call within TTL suppressed
  assert.equal(await invPlan.refresh(liveCtx), false)
  assert.equal(invCalls, 1, 'duplicate poll within TTL suppressed')

  // Concurrent calls coalesce to 1
  invPlan.forget()
  let concCalls = 0
  const concPlan = createGrokPlan({
    clock: () => now,
    getContext: () => liveCtx,
    isEnabled: () => enabled,
    read: async () => { concCalls++; await sleep(20); return { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) } }
  })
  await Promise.all([concPlan.refresh(liveCtx), concPlan.refresh(liveCtx), concPlan.refresh(liveCtx)])
  assert.equal(concCalls, 1, 'concurrent calls coalesced')
  assert.equal(concPlan.name(liveCtx), 'Premium')

  // Update inversion rejects older updatedAt
  const invertedCtx = makeCtx(baseOrcaResult(grokOAuthReading({ updatedAt: NOW - 50000 })))
  assert.equal(concPlan.name(invertedCtx), '', 'inverted older updatedAt rejected')
  assert.equal(await concPlan.refresh(invertedCtx), false)

  // Expiry past resetsAt immediately invalidates cached plan
  now = RESET_MS + 1000
  assert.equal(concPlan.name(liveCtx), '', 'expired resetsAt invalidates cache')
  now = NOW

  // Disabling immediately clears cache and suppresses reads
  assert.equal(concPlan.name(liveCtx), 'Premium')
  enabled = false
  assert.equal(concPlan.name(liveCtx), '', 'disabled setting clears cached plan immediately')
  assert.equal(await concPlan.refresh(liveCtx, true), false)
  assert.equal(concCalls, 1, 'no CLI call when disabled')

  // Bounded cache enforces maxEntries
  enabled = true
  let curBoundCtx = liveCtx
  const bounded = createGrokPlan({
    clock: () => now,
    getContext: () => curBoundCtx,
    isEnabled: () => true,
    maxEntries: 3,
    read: async () => ({ ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) })
  })
  for (let i = 0; i < 6; i++) {
    curBoundCtx = makeCtx(baseOrcaResult(grokOAuthReading({
      usageMetadata: { source: 'oauth', authProvenance: `u${i}@example.com`, loginIdentity: `00000000-0000-4000-8000-00000000000${i}` }
    })))
    await bounded.refresh(curBoundCtx)
  }
  assert.ok(bounded.size <= 3, `cache bounded to maxEntries (got ${bounded.size})`)
})

test('integration: precedence (Orca > Grok CLI > Custom), layout/checker, remaining-usage unchanged, web privacy', async () => {
  // Layout & schema check
  assert.equal(L.read({}).usage.askGrok, 'no', 'default askGrok is off')
  assert.equal(L.read({ usage: { askGrok: 'plan' } }).usage.askGrok, 'plan')
  const odd = L.read({ usage: { askGrok: 'yes' } })
  assert.equal(odd.usage.askGrok, 'no')
  assert.ok(odd.odd.includes('usage.askGrok'))
  assert.equal(checkLayout({ usage: { askGrok: 'plan' } }).ok, true)
  assert.equal(checkLayout({ usage: { askGrok: 'plan' } }).effective.usage.askGrok, 'plan')
  assert.equal(checkLayout({ usage: { askGrok: 'invalid' } }).ok, false)

  // End-to-end runner test with fake Orca + fake Grok CLI
  let orcaReading = grokOAuthReading()
  let askGrok: 'no' | 'plan' = 'no'
  let customPlans: Record<string, string> = { grok: 'My Manual Grok' }
  let cliReads = 0
  let cliLoggedIn = true

  const accounts = createAccounts({ read: async () => baseOrcaResult(orcaReading), clock: () => NOW })
  const bindings = createPlanBindings()
  const grokPlan = createGrokPlan({
    clock: () => NOW,
    getContext: () => accounts.grokContext,
    isEnabled: () => askGrok === 'plan',
    read: async ({ orcaContext }) => {
      cliReads++
      if (!cliLoggedIn) return { ok: false, reason: 'cli_logged_out' }
      return verifyGrokCliPlan({
        orcaContext,
        whoami: { status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com' } },
        usage: { status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 99, resetsAt: RESET_ISO, partialFailure: null },
        now: NOW
      })
    }
  })

  const runner = createUsageRunner({
    storage: null,
    how: 'limits',
    rules: () => ({ apiCredit: null, askGemini: 'no', askGrok, remainingFile: false, notes: {}, plans: customPlans }),
    accounts,
    agyPlan: { name: () => '', refresh: async () => false, forget: async () => {} },
    grokPlan,
    planBindings: bindings,
    createUsageImpl: async opts => createUsage({ open: null, readLimits: () => ({ series: {} }), ...opts }),
    inUse: () => false,
    clock: () => NOW
  })

  // Step 1: askGrok OFF -> 0 CLI calls, manual Custom plan shown
  const uOff = await runner.scan(true)
  const grokOff = uOff.providers.find((p: any) => p.id === 'grok')
  assert.equal(cliReads, 0)
  assert.deepEqual([grokOff.plan, grokOff.planSource, grokOff.planBy], ['My Manual Grok', 'custom', 'layout'])
  assert.equal(grokOff.limits[0].used, 4, 'usage limit stays Orca 4%')
  const remBefore = buildRemainingUsage(uOff, { now: NOW, version: '1.3.0' })

  // Step 2: askGrok ON -> scan(true) returns immediately without blocking on CLI, then async refreshPlans applies Premium
  askGrok = 'plan'
  await runner.scan(true)
  await sleep(20)
  const uOn = runner.last
  const grokOn = uOn.providers.find((p: any) => p.id === 'grok')
  assert.equal(cliReads, 1)
  assert.deepEqual([grokOn.plan, grokOn.planSource, grokOn.planBy, grokOn.planReason], ['Premium', 'auto', 'grokCli', ''])
  assert.equal(grokOn.limits[0].used, 4, 'Grok CLI usedPercent (99) NEVER overwrites Orca limit (4)')
  assert.equal(grokOn.limits[0].source, 'orca')
  const remAfter = buildRemainingUsage(uOn, { now: NOW, version: '1.3.0' })
  assert.deepEqual(remAfter, remBefore, 'remaining-usage.json completely unchanged')

  // Web privacy: verified grokCli auto plan allowed; forged/untrusted/custom blocked; zero PII
  const web = createWebView()
  const webUsage = web.reply('usage', uOn)
  const webGrok = webUsage.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([webGrok.plan, webGrok.planSource, webGrok.planBy], ['Premium', 'auto', 'grokCli'])
  assert.equal(JSON.stringify(webUsage).includes('alice@example.com'), false, 'no email leak')
  assert.equal(JSON.stringify(webUsage).includes('My Manual Grok'), false, 'no custom leak')

  const forgedWeb = web.reply('usage', {
    providers: [
      { id: 'grok', name: 'Grok', plan: 'Forged Corp Plan', planSource: 'auto', planBy: 'grokCli', connected: true, limits: [] },
      { id: 'codex', name: 'Codex', plan: 'Premium', planSource: 'auto', planBy: 'grokCli', connected: true, limits: [] }
    ]
  })
  assert.deepEqual(forgedWeb.providers.map((p: any) => [p.id, p.plan, p.planSource]), [['grok', '', 'none'], ['codex', '', 'none']])

  // Step 3: CLI logout on forced refresh -> clears Premium asynchronously and falls back to manual Custom
  cliLoggedIn = false
  await runner.scan(true)
  await sleep(20)
  const uLoggedOut = runner.last
  const grokLo = uLoggedOut.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grokLo.plan, grokLo.planSource, grokLo.planBy], ['My Manual Grok', 'custom', 'layout'])

  // Step 4: Orca verified plan ALWAYS wins over Grok CLI (0 extra CLI calls)
  cliLoggedIn = true
  const readsBeforeOrca = cliReads
  orcaReading = grokOAuthReading({ planType: 'SuperGrok', updatedAt: NOW })
  const uOrca = await runner.scan(true)
  const grokOrca = uOrca.providers.find((p: any) => p.id === 'grok')
  assert.equal(cliReads, readsBeforeOrca, 'CLI not called when Orca provides planType')
  assert.deepEqual([grokOrca.plan, grokOrca.planSource, grokOrca.planBy], ['SuperGrok', 'auto', 'orca'])

  // Step 5: Orca logout clears state cleanly
  orcaReading = { provider: 'grok', status: 'unavailable', usageMetadata: { failureKind: 'signed_out' } } as any
  const uSignedOut = await runner.scan(true)
  assert.equal(uSignedOut.providers.find((p: any) => p.id === 'grok'), undefined)
})

test('real Chrome UI: Grok Premium from Grok CLI displays in EN & KO, expands with provenance, blocks custom edit, 0px overflow', { skip: !hasChrome && 'no Chrome', timeout: 90000 }, async () => {
  const usagePayload = {
    v: 1, at: NOW, only: 'limits', models: [], byAgent: [], agents: [],
    totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
    plans: { grok: 'Premium' },
    limits: [{ provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 4, left: 96, resetsAt: RESET_MS, at: NOW - 60000, stale: false, source: 'orca', pace: null }],
    providers: [
      {
        id: 'grok', name: 'Grok', plan: 'Premium', planSource: 'auto', planBy: 'grokCli', planReason: '',
        planAccountScoped: true, planBindable: true, planTarget: 'pt-1111111111111111',
        connected: true, fetching: false, unreadable: false, reason: '', readAt: NOW - 60000, source: 'orca',
        accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 },
        limits: [{ provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 4, left: 96, resetsAt: RESET_MS, at: NOW - 60000, stale: false, source: 'orca', pace: null }],
        money: null
      }
    ],
    unconnected: []
  }

  const p = await openPanel('bc-grok-ui-')
  try {
    await p.boot(team(NOW), { width: 920, height: 1000, usage: usagePayload, stored: { 'prefs:v1': { v: 1, usage: 'limits', prompts: 'off', language: 'en' } } })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="grok"]')`, 12000)

    // EN table + real mouse click to expand Grok row
    const enRow = await p.evalJs(`(() => {
      const sub = document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small');
      return { text: sub?.textContent?.trim() || '', src: sub?.dataset.planSource || '', overflowX: document.documentElement.scrollWidth - window.innerWidth };
    })()`)
    assert.deepEqual(enRow, { text: 'Premium', src: 'auto', overflowX: 0 })

    await p.evalJs(`document.querySelector('#usage [data-uexpand="grok"]').scrollIntoView({ block: 'center' }); 0`)
    await p.press('#usage [data-uexpand="grok"]', 0, 0.2, 0.5)
    await p.waitFor(`!!document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-detail="auto"]')`, 5000)
    const enDetail = await p.evalJs(`({
      detail: document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-detail="auto"]')?.textContent?.trim() || '',
      hasEditBtn: !!document.querySelector('#usage [data-uplan-open="grok"]'),
      overflowX: document.documentElement.scrollWidth - window.innerWidth
    })`)
    assert.deepEqual(enDetail, { detail: 'Premium · from Grok CLI', hasEditBtn: false, overflowX: 0 })

    // Switch to KO and confirm localized provenance text
    await p.evalJs(`choosePref({ language: 'ko' }); 0`)
    await p.waitFor(`document.documentElement.lang === 'ko'`, 5000)
    const koDetail = await p.evalJs(`({
      sub: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent?.trim() || '',
      detail: document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-detail="auto"]')?.textContent?.trim() || '',
      overflowX: document.documentElement.scrollWidth - window.innerWidth
    })`)
    assert.deepEqual(koDetail, { sub: 'Premium', detail: 'Premium · Grok CLI 확인', overflowX: 0 })
  } finally {
    await p.close()
  }
})

test('fix1: scan(true) does not block on slow CLI, immediately invalidates switched account, updates limits/remaining-usage/panel, guards stale gen & recursion, preserves Gemini, and enforces shared 8s deadline with child cleanup', async t => {
  const RESET_B_MS = RESET_MS + 86400000
  const RESET_B_ISO = '2027-01-06T18:47:27Z'
  let claudeUsed = 20
  let activeEmail = 'alice@example.com'
  let activeLoginId = '11111111-2222-4333-8444-555555555555'
  let activeResetMs = RESET_MS
  let grokDelayMs = 0
  let grokCliPlanOut = 'Premium'
  let agyDelayMs = 0
  let agyPlanOut = ''
  let askGemini: 'no' | 'limits and plan' = 'no'
  let recurseOnUpdate = false
  const updates: { at: number; claudeUsed: number; grokPlan: string; grokReset: number | null; agyPlan: string }[] = []
  const remWrites: { at: number; claudeUsed: number }[] = []
  const t0 = Date.now()

  const accounts = createAccounts({
    read: async () => {
      const r = baseOrcaResult(grokOAuthReading({
        updatedAt: NOW - 10000,
        weekly: { usedPercent: 4, windowMinutes: 10080, resetsAt: activeResetMs },
        usageMetadata: { source: 'oauth', lastSuccessfulSource: 'oauth', authProvenance: activeEmail, loginIdentity: activeLoginId }
      }))
      r.rateLimits.claude.session.usedPercent = claudeUsed
      ;(r as any).antigravity = { activeAccountId: 'a1', accounts: [{ id: 'a1', email: 'agy@example.com' }] }
      ;(r.rateLimits as any).antigravity = {
        status: 'ok', updatedAt: NOW - 10000,
        buckets: [{ id: 'gemini-5h', usedPercent: 10, windowMinutes: 300, resetsAt: NOW + 3600000 }],
        usageMetadata: { readingAccount: { accountId: 'a1' } }
      }
      return r
    },
    clock: () => NOW
  })

  const grokPlan = createGrokPlan({
    clock: () => NOW,
    getContext: () => accounts.grokContext,
    isEnabled: () => true,
    read: async ({ orcaContext, signal, isStillValid }) => {
      if (grokDelayMs > 0) await sleep(grokDelayMs)
      if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale_context' }
      return verifyGrokCliPlan({
        orcaContext,
        whoami: { status: 'authenticated', isAuthenticated: true, userInfo: { email: activeEmail, userId: 1 } },
        whoamiAfter: { status: 'authenticated', isAuthenticated: true, userInfo: { email: activeEmail, userId: 1 } },
        usage: { status: 'ok', plan: grokCliPlanOut, period: 'weekly', usedPercent: 4, resetsAt: activeResetMs === RESET_MS ? RESET_ISO : RESET_B_ISO, partialFailure: null },
        now: NOW
      })
    }
  })

  const agyPlan = {
    name: () => agyPlanOut,
    refresh: async () => {
      if (agyDelayMs > 0) await sleep(agyDelayMs)
      agyPlanOut = 'Ultra'
      return true
    },
    forget: async () => { agyPlanOut = '' }
  }

  let runner!: ReturnType<typeof createUsageRunner>
  runner = createUsageRunner({
    storage: null,
    how: 'limits',
    rules: () => ({ apiCredit: null, askGemini, askGrok: 'plan', remainingFile: false, notes: {}, plans: {} }),
    accounts,
    agyPlan,
    grokPlan,
    planBindings: createPlanBindings(),
    createUsageImpl: async opts => createUsage({ open: null, readLimits: () => ({ series: {} }), ...opts }),
    inUse: () => true,
    writeRemaining: (u: any) => {
      const c = u.providers.find((p: any) => p.id === 'claude')
      remWrites.push({ at: Date.now() - t0, claudeUsed: c?.limits?.[0]?.used ?? -1 })
    },
    onUpdate: (u: any) => {
      const c = u.providers.find((p: any) => p.id === 'claude')
      const g = u.providers.find((p: any) => p.id === 'grok')
      const a = u.providers.find((p: any) => p.id === 'antigravity')
      updates.push({ at: Date.now() - t0, claudeUsed: c?.limits?.[0]?.used ?? -1, grokPlan: g?.plan || '', grokReset: g?.limits?.[0]?.resetsAt ?? null, agyPlan: a?.plan || '' })
      // Verify re-entrant refreshPlans inside onUpdate never recurses infinitely
      if (recurseOnUpdate) runner.refreshPlans()
    },
    clock: () => NOW
  })

  // Seed Account A = Premium
  await runner.scan(true)
  await sleep(30)
  assert.equal(runner.last.providers.find((p: any) => p.id === 'grok')?.plan, 'Premium')

  // Switch to Account B + update Claude usage 20 -> 55 while Grok CLI is slow (500ms > local wait 150ms)
  claudeUsed = 55
  activeEmail = 'bob@example.com'
  activeLoginId = '22222222-2222-4333-8444-555555555555'
  activeResetMs = RESET_B_MS
  grokDelayMs = 500
  grokCliPlanOut = 'Basic'
  askGemini = 'limits and plan'
  agyDelayMs = 40
  recurseOnUpdate = true
  const beforeSwitch = Date.now()
  const remCountBefore = remWrites.length
  const updCountBefore = updates.length

  const immediate = await runner.local(150, true)
  const elapsedImmediate = Date.now() - beforeSwitch
  assert.ok(elapsedImmediate < 250, `scan(true)/local(150, true) must not wait for 500ms CLI (took ${elapsedImmediate}ms)`)
  const immGrok = immediate.providers.find((p: any) => p.id === 'grok')
  const immClaude = immediate.providers.find((p: any) => p.id === 'claude')
  assert.equal(immGrok.plan, '', 'old Account A Premium immediately invalidated')
  assert.equal(immGrok.limits[0].resetsAt, RESET_B_MS, 'new Account B reset immediately reflected')
  assert.equal(immClaude.limits[0].used, 55, 'new Claude usage immediately reflected')
  assert.ok(remWrites.length > remCountBefore && remWrites.at(-1)!.claudeUsed === 55, 'remaining-usage.json updated immediately without waiting for CLI')

  // Fast Gemini (40ms) completes independently BEFORE slow Grok (500ms)
  await sleep(100)
  assert.equal(runner.last.providers.find((p: any) => p.id === 'antigravity')?.plan, 'Ultra', 'Gemini plan applied independently before slow Grok finishes')
  assert.equal(runner.last.providers.find((p: any) => p.id === 'grok')?.plan, '', 'Grok still waiting cleanly')

  // After slow Grok completes (500ms total), async refreshPlans applies Account B Basic
  await sleep(480)
  assert.equal(runner.last.providers.find((p: any) => p.id === 'grok')?.plan, 'Basic', 'Account B plan applied asynchronously via refreshPlans')
  assert.ok(updates.length >= updCountBefore + 3 && updates.length < updCountBefore + 10, `recursion guarded (updates=${updates.length - updCountBefore})`)

  // Stale-generation guard: slow Scan 1 CLI result cannot trigger refreshPlans after Scan 2 supersedes it
  let releaseStaleAgy!: () => void
  let staleFired = 0
  const staleRunner = createUsageRunner({
    storage: null,
    how: 'limits',
    rules: () => ({ apiCredit: null, askGemini: 'limits and plan', askGrok: 'no', remainingFile: false, notes: {}, plans: {} }),
    accounts: { refresh: async () => true, agyKey: 'k1', agyEpoch: 1, agySignedOut: false, agyMismatched: false, agyLimits: () => [], view: () => ({ limits: [] }), providerViews: () => ({ providers: [], unconnected: [] }), grokContext: { eligible: false } } as any,
    agyPlan: {
      name: () => '',
      refresh: async () => {
        if (staleFired++ === 0) { await new Promise<void>(r => { releaseStaleAgy = r }); return true }
        return false
      },
      forget: async () => {}
    },
    grokPlan: { name: () => '', refresh: async () => false, sync: () => false, forget: () => {} } as any,
    planBindings: createPlanBindings(),
    createUsageImpl: async opts => createUsage({ open: null, readLimits: () => ({ series: {} }), ...opts }),
    inUse: () => false,
    onUpdate: () => { staleUpdates++ },
    clock: () => NOW
  })
  let staleUpdates = 0
  await staleRunner.scan(true) // gen 1 starts slow agyPlan
  await staleRunner.scan(true) // gen 2 supersedes gen 1
  const updatesAfterGen2 = staleUpdates
  releaseStaleAgy()
  await sleep(30)
  assert.equal(staleUpdates, updatesAfterGen2, 'stale generation async plan completion must not trigger refreshPlans')

  // Shared real-time deadline across all 3 subcommands (whoami #1 + usage + whoami #2) + child cleanup
  const dir = mkdtempSync(join(tmpdir(), 'bc-grok-budget-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const pidFile = join(dir, 'pids.log')
  const script = join(dir, 'grok')
  writeFileSync(script, `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n');
const args = process.argv.slice(2);
setTimeout(() => {
  if (args[0] === 'whoami') console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com', userId: 1 } }));
  else console.log(JSON.stringify({ status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 4, resetsAt: ${JSON.stringify(RESET_ISO)}, partialFailure: null }));
}, 350);
`, { mode: 0o700 })
  const res = baseOrcaResult(grokOAuthReading())
  const ctx = extractOrcaGrokContext(res, parseAllProviders(res).grok, '', NOW)
  const startWall = Date.now()
  // 3 subcommands x 350ms = 1050ms > 700ms shared budget; frozen synthetic clock proves real wall time is enforced
  const timed = await readGrokCliPlan({ orcaContext: ctx, bin: script, timeout: 700, clock: () => NOW })
  const totalElapsed = Date.now() - startWall
  assert.equal(timed.ok, false)
  assert.equal(timed.reason, 'timeout')
  assert.ok(totalElapsed < 1100, `shared budget must cap total elapsed across subcommands (took ${totalElapsed}ms)`)
  await sleep(120)
  const pids = (await import('node:fs')).readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
  assert.ok(pids.length >= 2, 'ran at least whoami + usage before shared deadline')
  for (const pid of pids) {
    let alive = false
    try { process.kill(pid, 0); alive = true } catch {}
    assert.equal(alive, false, `spawned child pid ${pid} must be cleaned up`)
  }
})

test('fix2: blocks CLI account switch between whoami and usage even with identical second-precision resetsAt, plus post-usage Orca active account re-check', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-grok-toctou-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const countFile = join(dir, 'whoami-count.txt')
  const modeFile = join(dir, 'mode.txt')
  const script = join(dir, 'grok')
  writeFileSync(script, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const mode = fs.readFileSync(${JSON.stringify(modeFile)}, 'utf8').trim();
if (args[0] === 'whoami') {
  const n = (fs.existsSync(${JSON.stringify(countFile)}) ? Number(fs.readFileSync(${JSON.stringify(countFile)}, 'utf8').trim()) : 0) + 1;
  fs.writeFileSync(${JSON.stringify(countFile)}, String(n));
  if (n === 1) {
    console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com', userId: 101 } }));
    return;
  }
  if (mode === 'switch_email') {
    console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'bob@example.com', userId: 202 } }));
    return;
  }
  if (mode === 'switch_uid') {
    console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com', userId: 202 } }));
    return;
  }
  if (mode === 'logout_after') {
    console.log(JSON.stringify({ status: 'unauthenticated', isAuthenticated: false }));
    return;
  }
  console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com', userId: 101 } }));
  return;
}
if (args[0] === 'usage') {
  // Exact same period & exact same second-precision resetsAt as Alice!
  console.log(JSON.stringify({ status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 4, resetsAt: ${JSON.stringify(RESET_ISO)}, partialFailure: null }));
}
`, { mode: 0o700 })

  const res = baseOrcaResult(grokOAuthReading())
  const ctx = extractOrcaGrokContext(res, parseAllProviders(res).grok, '', NOW)

  // 1. CLI switches from Alice to Bob between whoami #1 and usage, with identical resetsAt second -> REJECTED
  writeFileSync(countFile, '0')
  writeFileSync(modeFile, 'switch_email')
  const switched = await readGrokCliPlan({ orcaContext: ctx, bin: script, clock: () => NOW })
  assert.equal(switched.ok, false)
  assert.equal(switched.reason, 'cli_switched')
  assert.equal((await import('node:fs')).readFileSync(countFile, 'utf8').trim(), '2', 'whoami ran before and after usage')

  // 2. CLI userId changes with same email -> REJECTED
  writeFileSync(countFile, '0')
  writeFileSync(modeFile, 'switch_uid')
  const uidSwitched = await readGrokCliPlan({ orcaContext: ctx, bin: script, clock: () => NOW })
  assert.equal(uidSwitched.ok, false)
  assert.equal(uidSwitched.reason, 'cli_switched')

  // 3. CLI logs out between whoami #1 and whoami #2 -> REJECTED
  writeFileSync(countFile, '0')
  writeFileSync(modeFile, 'logout_after')
  const loggedOut = await readGrokCliPlan({ orcaContext: ctx, bin: script, clock: () => NOW })
  assert.equal(loggedOut.ok, false)
  assert.equal(loggedOut.reason, 'cli_logged_out')

  // 4. Normal consistent identity before and after -> ACCEPTED
  writeFileSync(countFile, '0')
  writeFileSync(modeFile, 'ok')
  const valid = await readGrokCliPlan({ orcaContext: ctx, bin: script, clock: () => NOW })
  assert.deepEqual(valid, { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) })
  assert.equal((await import('node:fs')).readFileSync(countFile, 'utf8').trim(), '2')

  // 5. Orca active account switches right before committing verified CLI result -> REJECTED
  let liveCtx = ctx
  const bobRes = baseOrcaResult(grokOAuthReading({
    usageMetadata: { source: 'oauth', authProvenance: 'bob@example.com', loginIdentity: '22222222-2222-4333-8444-555555555555' }
  }))
  const bobCtx = extractOrcaGrokContext(bobRes, parseAllProviders(bobRes).grok, '', NOW)
  const gp = createGrokPlan({
    clock: () => NOW,
    getContext: () => liveCtx,
    isEnabled: () => true,
    read: async ({ orcaContext, clock, isStillValid }) => {
      const r = await readGrokCliPlan({ orcaContext, bin: script, clock, isStillValid })
      // Orca switches active account right after CLI finishes, before commit
      liveCtx = bobCtx
      return r
    }
  })
  writeFileSync(countFile, '0')
  assert.equal(await gp.refresh(ctx, true), false, 'post-CLI Orca account switch blocks commit')
  assert.equal(gp.name(bobCtx), '', 'Bob never receives Alice verified plan')
})

test('fix3: per-(account, period-window) dedup and retry prevents W1 rollover from blocking or overwriting W2 for 10 minutes', async () => {
  const W2_RESET_MS = RESET_MS + 7 * 86400000
  const W2_RESET_ISO = '2027-01-12T18:47:27Z'
  const mkCtx = (resetMs: number, updatedAt: number) => {
    const r = baseOrcaResult(grokOAuthReading({
      updatedAt,
      weekly: { usedPercent: 4, windowMinutes: 10080, resetsAt: resetMs }
    }))
    return extractOrcaGrokContext(r, parseAllProviders(r).grok, '', NOW)
  }

  // Case A: W1 in flight when Orca rolls to W2 -> W1 returns W1 reset (or fails) -> W2 is NOT blocked by 10m cooldown
  let liveCtx = mkCtx(RESET_MS, NOW - 60000)
  const w2Ctx = mkCtx(W2_RESET_MS, NOW - 10000)
  let releaseW1!: () => void
  let callCount = 0
  const planA = createGrokPlan({
    clock: () => NOW,
    getContext: () => liveCtx,
    isEnabled: () => true,
    read: async ({ orcaContext }) => {
      callCount++
      if (callCount === 1) {
        await new Promise<void>(r => { releaseW1 = r })
        return { ok: true, plan: 'Basic', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) }
      }
      return { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: orcaContext.periods.weekly === W2_RESET_MS ? Date.parse(W2_RESET_ISO) : Date.parse(RESET_ISO) }
    }
  })

  const w1Promise = planA.refresh(liveCtx, false)
  // Roll over to W2 before W1 finishes
  liveCtx = w2Ctx
  releaseW1()
  assert.equal(await w1Promise, false, 'stale W1 result discarded after rollover to W2')
  assert.equal(planA.name(w2Ctx), '', 'W1 Basic never leaks into W2')

  // Immediate non-forced refresh for W2 MUST NOT be blocked by 10m retry cooldown
  assert.equal(await planA.refresh(w2Ctx, false), true, 'W2 runs immediately without 10-minute cooldown')
  assert.equal(callCount, 2)
  assert.equal(planA.name(w2Ctx), 'Premium')

  // Case B: W1 fails while still on W1 -> W1 gets 10m cooldown, then rollover to W2 runs immediately
  let liveCtxB = mkCtx(RESET_MS, NOW - 60000)
  let callsB = 0
  let shouldFail = true
  const planB = createGrokPlan({
    clock: () => NOW,
    getContext: () => liveCtxB,
    isEnabled: () => true,
    read: async () => {
      callsB++
      if (shouldFail) return { ok: false, reason: 'usage_error' }
      return { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(W2_RESET_ISO) }
    }
  })
  await planB.refresh(liveCtxB, false)
  assert.equal(callsB, 1)
  // Same W1 retries are suppressed within 10m
  await planB.refresh(liveCtxB, false)
  assert.equal(callsB, 1, 'W1 failure cooldown suppresses duplicate W1 poll')
  // Rollover to W2 is independent of W1 cooldown
  shouldFail = false
  liveCtxB = w2Ctx
  assert.equal(await planB.refresh(w2Ctx, false), true, 'W2 is not blocked by W1 failure cooldown')
  assert.equal(callsB, 2)
  assert.equal(planB.name(w2Ctx), 'Premium')
})

test('fix4: minimalGrokEnv and real child spawn strip ORCA_PAIRING_CODE, ORCA_ENVIRONMENT, and unrelated secrets', async t => {
  const clean = minimalGrokEnv({
    HOME: '/tmp/home',
    USER: 'tester',
    LANG: 'en_US.UTF-8',
    ORCA_PAIRING_CODE: 'secret-code',
    ORCA_ENVIRONMENT: 'paired-host',
    ORCA_CLI_COMMAND: '/custom/orca',
    XAI_API_KEY: 'sk-secret',
    ANTHROPIC_API_KEY: 'sk-ant-secret',
    DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
    NODE_OPTIONS: '--require=/tmp/evil.js'
  })
  assert.equal(clean.HOME, '/tmp/home')
  assert.equal(clean.USER, 'tester')
  assert.equal(clean.LANG, 'en_US.UTF-8')
  assert.equal(clean.PATH, '/usr/bin:/bin:/usr/sbin:/sbin')
  for (const forbidden of ['ORCA_PAIRING_CODE', 'ORCA_ENVIRONMENT', 'ORCA_CLI_COMMAND', 'XAI_API_KEY', 'ANTHROPIC_API_KEY', 'DYLD_INSERT_LIBRARIES', 'NODE_OPTIONS']) {
    assert.equal(Object.hasOwn(clean, forbidden), false, `must not include ${forbidden}`)
  }

  // Real subprocess verification
  const dir = mkdtempSync(join(tmpdir(), 'bc-grok-env-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const envDump = join(dir, 'child-env.json')
  const script = join(dir, 'grok')
  writeFileSync(script, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(envDump)}, JSON.stringify(Object.keys(process.env).sort()));
if (args[0] === 'whoami') console.log(JSON.stringify({ status: 'authenticated', isAuthenticated: true, userInfo: { email: 'alice@example.com', userId: 1 } }));
else console.log(JSON.stringify({ status: 'ok', plan: 'Premium', period: 'weekly', usedPercent: 4, resetsAt: ${JSON.stringify(RESET_ISO)}, partialFailure: null }));
`, { mode: 0o700 })

  const prevPair = process.env.ORCA_PAIRING_CODE
  const prevEnv = process.env.ORCA_ENVIRONMENT
  const prevKey = process.env.XAI_API_KEY
  process.env.ORCA_PAIRING_CODE = 'test-pairing-secret'
  process.env.ORCA_ENVIRONMENT = 'test-env'
  process.env.XAI_API_KEY = 'sk-test-secret'
  try {
    const res = baseOrcaResult(grokOAuthReading())
    const ctx = extractOrcaGrokContext(res, parseAllProviders(res).grok, '', NOW)
    const out = await readGrokCliPlan({ orcaContext: ctx, bin: script, clock: () => NOW })
    assert.deepEqual(out, { ok: true, plan: 'Premium', period: 'weekly', resetsAtMs: Date.parse(RESET_ISO) })
    const childKeys: string[] = JSON.parse((await import('node:fs')).readFileSync(envDump, 'utf8'))
    assert.equal(childKeys.includes('ORCA_PAIRING_CODE'), false)
    assert.equal(childKeys.includes('ORCA_ENVIRONMENT'), false)
    assert.equal(childKeys.includes('XAI_API_KEY'), false)
    assert.ok(childKeys.includes('HOME'))
  } finally {
    if (prevPair === undefined) delete process.env.ORCA_PAIRING_CODE; else process.env.ORCA_PAIRING_CODE = prevPair
    if (prevEnv === undefined) delete process.env.ORCA_ENVIRONMENT; else process.env.ORCA_ENVIRONMENT = prevEnv
    if (prevKey === undefined) delete process.env.XAI_API_KEY; else process.env.XAI_API_KEY = prevKey
  }
})
