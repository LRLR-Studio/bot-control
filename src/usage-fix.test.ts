import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createAccounts } from './usage-accounts.mjs'
import { buildProviderViews, canonicalAgyPoolGroup, canonicalWindowKey, classifyAgyGptPool, extractReadingLimits, parseAllProviders } from './usage-agents.mjs'
import { parseAgyUsage } from './usage-agy.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createOutside } from './outside.mjs'
import { createWebView, webPage } from './web.mjs'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'

const NOW = Date.parse('2027-01-02T06:00:00Z')
const MIN = 60000
const skipBrowser = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }

test('usage-fix M3-1: empty agyKey, accountSwitched mismatch, sign-out, and late agy replies never leak Gemini or 3p limits while valid managed and shared logins stay intact', async () => {
  const mkAgy = (t: number, gemUsed: number, p3Used: number) => [
    { provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: gemUsed, left: 100 - gemUsed, resetsAt: t + 2 * HOUR, at: t, stale: false, source: 'agy' },
    { provider: 'antigravity', window: 'gemini-weekly', minutes: 10080, used: gemUsed, left: 100 - gemUsed, resetsAt: t + 5 * DAY, at: t, stale: false, source: 'agy' },
    { provider: 'antigravity', window: '3p-5h', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300, used: p3Used, left: 100 - p3Used, resetsAt: t + 2 * HOUR, at: t, stale: false, source: 'agy' },
    { provider: 'antigravity', window: '3p-weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 10080, used: p3Used, left: 100 - p3Used, resetsAt: t + 5 * DAY, at: t, stale: false, source: 'agy' }
  ]
  const pts = (used: number) => [[Math.floor((NOW - 10 * MIN) / 1000), used, Math.floor((NOW + 2 * HOUR) / 1000)]]
  const seriesFile = {
    series: {
      'local|antigravity|agy-1|gemini-5h': { windowMinutes: 300, points: pts(85) },
      'local|antigravity|agy-1|3p-5h': { windowMinutes: 300, points: pts(90) },
      'local|antigravity|agy-2|gemini-5h': { windowMinutes: 300, points: pts(95) },
      'local|antigravity|agy-2|3p-5h': { windowMinutes: 300, points: pts(96) }
    }
  }

  let now = NOW
  let state: any = {
    claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    antigravity: { accounts: [{ id: 'agy-1' }, { id: 'agy-2' }], activeAccountId: 'agy-1' },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - MIN, session: { usedPercent: 30, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }, usageMetadata: { readingAccount: { accountId: 'c1' } } },
      antigravity: {
        provider: 'antigravity', status: 'ok', updatedAt: NOW - MIN,
        usageMetadata: { readingAccount: { accountId: 'agy-1' } },
        buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 25, windowMinutes: 300, resetsAt: NOW + 2 * HOUR }]
      }
    }
  }

  let agyCalls = 0
  let agyReply = (t: number) => Promise.resolve(mkAgy(t, 92, 80))
  const acc = createAccounts({ clock: () => now, readText: () => '', read: async () => structuredClone(state) })
  const usage = createUsage({
    roots: { orca: '/tmp/nonexistent-bc-m31', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => now,
    readLimits: () => seriesFile,
    accounts: acc,
    agyQuotas: (t: number) => { agyCalls++; return agyReply(t) },
    mayAskAgy: () => true,
    geminiPlan: () => 'Ultra',
    askGemini: () => 'limits and plan'
  })

  // 1. Healthy managed agy-1 populates agyCache (Gemini 8% left, shared 3p 20% left)
  const u1 = await usage.limitsOnly()
  assert.equal(agyCalls, 1)
  assert.ok(acc.agyKey.length > 0)
  assert.equal(u1.providers.find((p: any) => p.id === 'antigravity').limits.length, 4)

  // Track outside.mjs status bar + notifications with this usage.last
  const calls: [string, any][] = []
  let onChange: ((s: any) => void) | null = null
  const outside = createOutside({
    orca: {
      grantedCapabilities: ['notifications:show'],
      host: { call: async (m: string, p: any) => { calls.push([m, p]) } },
      storage: { get: async () => [], set: async () => {} }
    } as any,
    openPanel: async () => {},
    known: () => [],
    source: async (opts: any) => { onChange = opts.onChange; return { close() {}, refresh() {} } },
    limits: () => usage.last?.limits || [],
    clock: () => now
  })
  await outside.configure({
    usage: 'limits', language: 'en', statusBar: 'on', statusFields: ['limit'], statusZero: 'off',
    notifications: 'on', notifyEvents: ['limit'], notifyBelow: 15, notifyQuiet: '', notifyTitles: 'on',
    mutedBots: [], mutedProjects: [], putOff: 'off'
  })
  onChange!({ active: [], waiting: [], events: [], incomplete: false })
  await outside.flush()
  calls.length = 0

  // 2. Switch activeAccountId to agy-2 while rateLimits.antigravity still belongs to agy-1 (mismatched -> agyKey === '')
  now += 2 * MIN
  state.antigravity.activeAccountId = 'agy-2'
  await acc.refresh(true)
  assert.equal(acc.agyKey, '')
  assert.equal(acc.agyMismatched, true)

  const uMismatch = await usage.limitsOnly()
  assert.equal(agyCalls, 1, 'mismatched switch must NOT invoke agyQuotas')
  const agyMis = uMismatch.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agyMis.limits, [], 'mismatched Antigravity must have zero limits (no agyCache, no history)')
  assert.equal(agyMis.plan, '')
  assert.equal(agyMis.planSource, 'none')
  assert.equal(agyMis.planReason, 'accountSwitched')
  assert.equal(uMismatch.limits.filter((l: any) => l.provider === 'antigravity').length, 0)
  assert.equal(uMismatch.plans.antigravity, undefined)
  const remMis = buildRemainingUsage(uMismatch, { now }).sources
  assert.equal(remMis.antigravity_gemini.readable, false)
  assert.equal(remMis.antigravity_gemini.remaining_percent, null)
  assert.equal(remMis.antigravity_claude_gpt.readable, false)
  assert.equal(remMis.antigravity_claude_gpt.remaining_percent, null)

  // Outside sees ONLY Claude 70% (never leaked 8% Gemini) and emits zero Antigravity notifications
  outside.render()
  await outside.flush()
  const statusCalls = calls.filter(([m]) => m === 'statusBar.update').map(([, p]) => p.text)
  assert.ok(statusCalls.at(-1)?.includes('70%'), `outside status bar must reflect Claude 70%, got ${statusCalls.at(-1)}`)
  assert.equal(calls.filter(([m]) => m === 'notifications.show').length, 0, 'no low-limit alert from mismatched Antigravity')

  // 3. Direct buildProviderViews defense-in-depth rejects agyLimits/geminiPlan when cur.mismatched === true
  const pvMis = buildProviderViews({
    parsed: parseAllProviders(state),
    agyLimits: mkAgy(now, 99, 99),
    geminiPlan: 'Ultra',
    now
  })
  const pvAgyMis = pvMis.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(pvAgyMis.limits, [])
  assert.equal(pvAgyMis.plan, '')

  // 4. Late in-flight agyQuotas across agy-2 -> mismatched -> agy-2 (A -> mismatch -> A via agyEpoch) is discarded
  now += 2 * MIN
  state.rateLimits.antigravity = {
    provider: 'antigravity', status: 'ok', updatedAt: now - 1000,
    usageMetadata: { readingAccount: { accountId: 'agy-2' } },
    buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 15, windowMinutes: 300, resetsAt: now + 2 * HOUR }]
  }
  await acc.refresh(true)
  assert.ok(acc.agyKey.length > 0)
  let resolveLate: ((v: any) => void) | null = null
  agyReply = () => new Promise(r => { resolveLate = r })
  const lateP = usage.refreshAgyQuotas()
  assert.equal(agyCalls, 2)
  // Transient mismatch then return to agy-2 WITHOUT calling syncAgyCache in between
  state.rateLimits.antigravity.usageMetadata = { readingAccount: { accountId: 'agy-1' } }
  await acc.refresh(true)
  assert.equal(acc.agyKey, '')
  state.rateLimits.antigravity.usageMetadata = { readingAccount: { accountId: 'agy-2' } }
  await acc.refresh(true)
  assert.ok(acc.agyKey.length > 0)
  // Late reply from before the mismatch resolves with 99% used (1% left, source='agy') — MUST be discarded via agyEpoch!
  resolveLate!(mkAgy(now, 99, 99))
  await lateP
  const uAfterLate = usage.recomputeLimits()
  const agyAfterLate = uAfterLate.providers.find((p: any) => p.id === 'antigravity')
  assert.equal(agyAfterLate.limits.some((l: any) => l.source === 'agy'), false, 'late agy reply must be discarded via agyEpoch')
  assert.deepEqual(agyAfterLate.limits.map((l: any) => [l.window, l.left, l.source, l.stale]), [
    ['gemini-5h', 85, 'orca', false],
    ['3p-5h', 4, 'orca', true]
  ])

  // 5. Unattributed reading (no antigravity section, no readingAccount -> agyKey === '') blocks agyQuotas & history
  now += 6 * MIN
  agyReply = (t: number) => Promise.resolve(mkAgy(t, 97, 98))
  const unattrState = {
    claude: state.claude,
    codex: state.codex,
    rateLimits: {
      claude: state.rateLimits.claude,
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: now - 1000, buckets: [] }
    }
  }
  const accUnattr = createAccounts({ clock: () => now, readText: () => '', read: async () => structuredClone(unattrState) })
  let unattrCalls = 0
  const uUnattr = await createUsage({
    roots: { orca: '/tmp/nonexistent-bc-m31-u', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => now,
    readLimits: () => seriesFile,
    accounts: accUnattr,
    agyQuotas: async (t: number) => { unattrCalls++; return mkAgy(t, 97, 98) },
    geminiPlan: () => 'Ultra'
  }).limitsOnly()
  assert.equal(accUnattr.agyKey, '')
  assert.equal(unattrCalls, 0, 'unattributed empty agyKey must not call agyQuotas')
  assert.equal(uUnattr.limits.filter((l: any) => l.provider === 'antigravity').length, 0)

  // 6. Sign-out clears cache and blocks agyQuotas
  now += 6 * MIN
  state.antigravity = { accounts: [], activeAccountId: null }
  state.rateLimits.antigravity = { provider: 'antigravity', status: 'unavailable', updatedAt: now, buckets: [], usageMetadata: { failureKind: 'signed_out' } }
  await acc.refresh(true)
  assert.equal(acc.agySignedOut, true)
  const callsBeforeOut = agyCalls
  const uSignedOut = await usage.limitsOnly()
  assert.equal(agyCalls, callsBeforeOut)
  assert.equal(uSignedOut.providers.find((p: any) => p.id === 'antigravity'), undefined)
  assert.equal(buildRemainingUsage(uSignedOut, { now }).sources.antigravity_gemini.readable, false)
  assert.equal(buildRemainingUsage(uSignedOut, { now }).sources.antigravity_claude_gpt.readable, false)

  // 7. Valid shared login (activeAccountId: null + currentAccount + matching readingAccount) still works cleanly
  now += 6 * MIN
  state.antigravity = { accounts: [], activeAccountId: null, currentAccount: { email: 'shared@example.invalid', identityKnown: true } }
  state.rateLimits.antigravity = {
    provider: 'antigravity', status: 'ok', updatedAt: now - 1000,
    usageMetadata: { account: { id: null, email: 'shared@example.invalid' } },
    buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 20, windowMinutes: 300, resetsAt: now + 2 * HOUR }]
  }
  await acc.refresh(true)
  assert.ok(acc.agyKey.length > 0, 'valid shared login must keep non-empty agyKey')
  agyReply = (t: number) => Promise.resolve(mkAgy(t, 20, 35))
  const uShared = await usage.limitsOnly()
  assert.equal(agyCalls, callsBeforeOut + 1, 'valid shared login must still invoke agyQuotas')
  const agyShared = uShared.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agyShared.limits.map((l: any) => [l.window, l.left, l.gptPool ?? null]), [
    ['gemini-5h', 80, null],
    ['gemini-weekly', 80, null],
    ['3p-5h', 65, 'shared'],
    ['3p-weekly', 65, 'shared']
  ])
  outside.stop()
})

test('usage-fix M3-2: parseAgyUsage, buildProviderViews, and web cleanLimit allow only trusted canonical names and keep dedicated vs shared GPT distinct', () => {
  const dirtyTsv = [
    'Gemini Models\tFive Hour Limit Remaining\t80%\t2027-01-02T10:00:00Z',
    'GPT-OSS alice@secret.example\tFive Hour Limit Remaining\t40%\t2027-01-02T10:00:00Z',
    'GPT-OSS AcmeSecretTenant\tWeekly Limit Remaining\t60%\t2027-01-08T10:00:00Z',
    'Claude /Users/sam/private\tFive Hour Limit Remaining\t50%\t2027-01-02T10:00:00Z',
    'Claude and GPT models sam@secret.example sk-proj-abcdef123456\tWeekly Limit Remaining\t25%\t2027-01-08T10:00:00Z'
  ].join('\n')
  const parsedAgy = parseAgyUsage(dirtyTsv, NOW)
  assert.deepEqual(parsedAgy.map((l: any) => [l.window, l.poolGroup ?? '', l.gptPool ?? null, l.left]), [
    ['gemini-5h', '', null, 80],
    ['3p-5h', 'Claude models', null, 50],
    ['3p-weekly', 'Claude and GPT models', 'shared', 25],
    ['gpt-5h', 'GPT-OSS', 'dedicated', 40],
    ['gpt-weekly', 'GPT-OSS', 'dedicated', 60]
  ])

  // Unrecognized shared partner with GPT must never echo partner name or claim shared pool proof
  const unknownPartner = parseAgyUsage('SecretOrg and GPT\tFive Hour Limit Remaining\t10%\t2027-01-02T10:00:00Z', NOW)
  assert.deepEqual(unknownPartner.map((l: any) => [l.window, l.poolGroup ?? '', l.gptPool ?? null]), [['3p-5h', '', null]])
  assert.deepEqual(classifyAgyGptPool('3p-5h', 'SecretOrg and GPT · Five Hour', 'SecretOrg and GPT'), { poolGroup: '', gptPool: null })

  // buildProviderViews + extractReadingLimits strip emails, paths, identifiers, and arbitrary names
  const ext = extractReadingLimits('antigravity', {
    provider: 'antigravity', status: 'ok', updatedAt: NOW - MIN,
    buckets: [
      { id: 'secret-tenant-bucket', name: 'Secret Customer Quota bob@corp.example', group: 'AcmePrivateGroup', usedPercent: 30, windowMinutes: 300, resetsAt: NOW + 2 * HOUR },
      { id: 'gpt-5h', name: 'GPT-OSS /Users/sam/private · Five Hour', group: 'GPT-OSS /Users/sam/private', usedPercent: 40, windowMinutes: 300, resetsAt: NOW + 2 * HOUR }
    ]
  })
  const pv = buildProviderViews({
    parsed: {
      antigravity: {
        id: 'antigravity', name: 'Antigravity', plan: '', status: 'ok', connected: true, fetching: false, unreadable: false, reason: '', readAt: NOW - MIN, source: 'orca', accounts: null, limits: ext, money: null
      }
    },
    agyLimits: parsedAgy,
    now: NOW
  })
  const pvDump = JSON.stringify(pv)
  for (const leak of ['alice@secret.example', 'AcmeSecretTenant', '/Users/sam/private', 'sam@secret.example', 'sk-proj-abcdef123456', 'SecretOrg', 'secret-tenant-bucket', 'Secret Customer Quota', 'bob@corp.example', 'AcmePrivateGroup']) {
    assert.ok(!pvDump.includes(leak), `buildProviderViews leaked ${leak}`)
  }

  // Defense-in-depth: direct raw forged limit objects sent to web cleanLimit are strictly canonicalized
  const wv = createWebView()
  const webOut = wv.reply('usage', {
    at: NOW,
    providers: [
      {
        id: 'antigravity', name: 'Antigravity', connected: true, planSource: 'auto', planBy: 'orca', plan: 'Ultra',
        limits: [
          { provider: 'antigravity', window: 'gpt-5h', pool: 'extra', poolGroup: 'GPT-OSS alice@secret.example', gptPool: 'dedicated', label: '5-hour · GPT-OSS alice@secret.example', minutes: 300, used: 40, left: 60, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'agy' },
          { provider: 'antigravity', window: '3p-5h', pool: 'extra', poolGroup: 'Claude /Users/sam/private', gptPool: null, label: '5-hour · Claude /Users/sam/private', minutes: 300, used: 50, left: 50, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'agy' },
          { provider: 'antigravity', window: '3p-weekly', pool: 'extra', poolGroup: 'AcmeSecretCorp and GPT', gptPool: 'shared', label: 'Weekly · AcmeSecretCorp and GPT', minutes: 10080, used: 20, left: 80, resetsAt: NOW + DAY, at: NOW, stale: false, source: 'orca' },
          { provider: 'antigravity', window: 'custom-tenant-key', pool: 'extra', poolGroup: 'SecretTenant', gptPool: 'dedicated', label: 'SecretTenant Quota /Users/sam/x', minutes: 300, used: 10, left: 90, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'orca' }
        ]
      },
      {
        id: 'codex', name: 'Codex', connected: true, planSource: 'auto', planBy: 'orca', plan: 'Pro',
        limits: [
          { provider: 'codex', window: 'session', pool: 'primary', label: '5-hour · Injected bob@corp.example', minutes: 300, used: 10, left: 90, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'orca' }
        ]
      }
    ]
  })
  const webDump = JSON.stringify(webOut)
  for (const leak of ['alice@secret.example', '/Users/sam/private', 'AcmeSecretCorp', 'custom-tenant-key', 'SecretTenant', 'Injected', 'bob@corp.example']) {
    assert.ok(!webDump.includes(leak), `web JSON leaked ${leak}`)
  }
  const webAgyLims = webOut.providers[0].limits
  assert.deepEqual(webAgyLims.map((l: any) => [l.window, l.poolGroup ?? '', l.gptPool ?? null, l.label]), [
    ['gpt-5h', 'GPT-OSS', 'dedicated', '5-hour · GPT-OSS'],
    ['3p-5h', 'Claude models', null, '5-hour · Claude models'],
    ['3p-weekly', '', null, 'Weekly · Third-party'],
    ['limit', '', null, '5-hour']
  ])
  assert.equal(webOut.providers[1].limits[0].label, '5-hour')
  assert.equal(canonicalAgyPoolGroup('GPT-OSS SecretTenant', { strict: true }), '')
})

test('usage-fix M3-3: accountSummary counts 1 managed account plus authenticated systemDefault as 2 and rejects unattributed readings', async () => {
  const base = {
    claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } }
  }

  // 1. 1 managed grok account + authenticated systemDefault -> count=2, unattributed reading rejected
  const unattr = parseAllProviders({
    ...base,
    grok: { accounts: [{ id: 'g-1' }], activeAccountId: 'g-1', systemDefault: { hasAuth: true } },
    rateLimits: {
      grok: { provider: 'grok', status: 'ok', planType: 'supergrok_heavy', updatedAt: NOW - MIN, weekly: { usedPercent: 40, windowMinutes: 10080, resetsAt: NOW + 3 * DAY } }
    }
  })
  assert.deepEqual(unattr.grok.accounts, { count: 2, active: 1 })
  assert.equal(unattr.grok.mismatched, true, 'unattributed reading must be rejected when 1 managed + systemDefault coexist')
  assert.equal(unattr.grok.plan, '')
  assert.deepEqual(unattr.grok.limits, [])

  // 2. Same setup WITH explicit matching readingAccount -> accepted cleanly
  const attr = parseAllProviders({
    ...base,
    grok: { accounts: [{ id: 'g-1' }], activeAccountId: 'g-1', systemDefault: { hasAuth: true } },
    rateLimits: {
      grok: {
        provider: 'grok', status: 'ok', planType: 'supergrok_heavy', updatedAt: NOW - MIN,
        usageMetadata: { readingAccount: { accountId: 'g-1' } },
        weekly: { usedPercent: 40, windowMinutes: 10080, resetsAt: NOW + 3 * DAY }
      }
    }
  })
  assert.deepEqual(attr.grok.accounts, { count: 2, active: 1 })
  assert.equal(attr.grok.mismatched, false)
  assert.equal(attr.grok.plan, 'SuperGrok Heavy')
  assert.equal(attr.grok.limits.length, 1)

  // 3. Control: 1 managed account with systemDefault.hasAuth === false -> count=1, unattributed accepted
  const single = parseAllProviders({
    ...base,
    grok: { accounts: [{ id: 'g-1' }], activeAccountId: 'g-1', systemDefault: { hasAuth: false } },
    rateLimits: {
      grok: { provider: 'grok', status: 'ok', planType: 'supergrok_heavy', updatedAt: NOW - MIN, weekly: { usedPercent: 40, windowMinutes: 10080, resetsAt: NOW + 3 * DAY } }
    }
  })
  assert.deepEqual(single.grok.accounts, { count: 1, active: 1 })
  assert.equal(single.grok.mismatched, false)
  assert.equal(single.grok.limits.length, 1)

  // 4. Control: Antigravity 1 managed account with currentAccount mirroring it (NO systemDefault) -> count=1 (no double-count)
  const agySingle = parseAllProviders({
    ...base,
    antigravity: { accounts: [{ id: 'agy-1', email: 'a@example.invalid' }], activeAccountId: 'agy-1', currentAccount: { email: 'a@example.invalid', identityKnown: true } },
    rateLimits: {
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - MIN, buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 20, windowMinutes: 300, resetsAt: NOW + 2 * HOUR }] }
    }
  })
  assert.deepEqual(agySingle.antigravity.accounts, { count: 1, active: 1 })
  assert.equal(agySingle.antigravity.mismatched, false)

  // 5. Antigravity 1 managed + authenticated systemDefault + unattributed reading -> mismatched + empty agyKey
  const accAgy2 = createAccounts({
    clock: () => NOW, readText: () => '',
    read: async () => ({
      ...base,
      antigravity: { accounts: [{ id: 'agy-1' }], activeAccountId: 'agy-1', systemDefault: { hasAuth: true } },
      rateLimits: {
        antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - MIN, buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 20, windowMinutes: 300, resetsAt: NOW + 2 * HOUR }] }
      }
    })
  })
  await accAgy2.refresh(true)
  assert.equal(accAgy2.agyMismatched, true)
  assert.equal(accAgy2.agyKey, '')
})

test('usage-fix M3-5: web cleanProvider and u.plans allow only verified auto plans while blocking missing planSource, unsupported keys, and custom strings without breaking local editing', async () => {
  const wv = createWebView()
  const webOut = wv.reply('usage', {
    at: NOW,
    plans: {
      claude: 'Team (Max 20x)',
      codex: 'Tampered Plan',
      grok: 'Missing Source Plan',
      kimi: 'Custom Local Plan',
      ghost: 'Unsupported Key Plan'
    },
    providers: [
      { id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', connected: true, limits: [] },
      { id: 'codex', name: 'Codex', plan: 'Pro', planSource: 'auto', planBy: 'orca', connected: true, limits: [] },
      { id: 'grok', name: 'Grok', plan: 'Missing Source Plan', connected: true, limits: [] }, // planSource missing!
      { id: 'kimi', name: 'Kimi', plan: 'Custom Local Plan', planSource: 'custom', planBy: 'layout', planReason: 'notReported', connected: true, limits: [] },
      { id: 'cursor', name: 'Cursor', plan: 'Auto Layout Forged', planSource: 'auto', planBy: 'layout', connected: true, limits: [] },
      { id: 'copilot', name: 'Copilot', plan: 'Auto No Provenance', planSource: 'auto', connected: true, limits: [] },
      { id: 'opencode', name: 'OpenCode', plan: 'Claude API credit', planSource: 'configured', planBy: 'layout', connected: true, limits: [] },
      { id: 'zcode', name: 'ZCode', plan: 'Spoofed Credit', planSource: 'configured', planBy: 'layout', connected: true, limits: [] }
    ]
  })
  const byId = Object.fromEntries(webOut.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.claude.plan, byId.claude.planSource, byId.claude.planBy], ['Team (Max 20x)', 'auto', 'claudeConfig'])
  assert.deepEqual([byId.codex.plan, byId.codex.planSource, byId.codex.planBy], ['Pro', 'auto', 'orca'])
  assert.equal(byId.grok.plan, '', 'missing planSource must never forward plan text')
  assert.deepEqual([byId.kimi.plan, byId.kimi.planSource, byId.kimi.planBy], ['', 'custom', 'layout'])
  assert.equal(byId.cursor.plan, '', 'auto with layout provenance must be blocked')
  assert.equal(byId.copilot.plan, '', 'auto without trusted planBy must be blocked')
  assert.deepEqual([byId.opencode.plan, byId.opencode.planSource], ['Claude API credit', 'configured'])
  assert.deepEqual([byId.zcode.plan, byId.zcode.planSource], ['', 'none'])

  assert.deepEqual(webOut.plans, { claude: 'Team (Max 20x)' }, 'u.plans keeps ONLY keys matching verified auto providers')

  // When u.providers is absent, u.plans must never pass arbitrary keys through
  const noProv = wv.reply('usage', { at: NOW, plans: { claude: 'Max 20x', ghost: 'Secret' } })
  assert.deepEqual(noProv.plans, {})

  // Existing local plan editing still works with planBindings
  const store: Record<string, any> = {}
  const bindings = createPlanBindings({
    storage: { get: async (k: string) => store[k] ?? null, set: async (k: string, v: any) => { store[k] = v }, delete: async (k: string) => { delete store[k] }, keys: async () => Object.keys(store) }
  })
  const acc = createAccounts({
    clock: () => NOW, readText: () => '',
    read: async () => ({
      claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
      codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
      grok: { accounts: [{ id: 'g-1' }], activeAccountId: 'g-1', systemDefault: { hasAuth: false } },
      rateLimits: { grok: { provider: 'grok', status: 'ok', updatedAt: NOW - MIN, weekly: { usedPercent: 25, windowMinutes: 10080, resetsAt: NOW + 4 * DAY } } }
    })
  })
  await acc.refresh(true)
  await bindings.bind('grok', acc.planKey('grok'))
  const localU = createUsage({
    roots: { orca: '/tmp/nonexistent-bc-m35', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => NOW, readLimits: () => ({}), accounts: acc,
    customPlans: () => ({ grok: 'My Local Grok' }), planBindings: bindings
  }).recomputeLimits()
  const localGrok = localU.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([localGrok.plan, localGrok.planSource, localGrok.planBy], ['My Local Grok', 'custom', 'layout'])
  assert.equal(localU.plans.grok, undefined)
  const webFromLocal = wv.reply('usage', localU)
  assert.ok(!JSON.stringify(webFromLocal).includes('My Local Grok'))
})

test('usage-fix M3-4 Chrome UI: Timeline Used units for out-in and rising-fast across 11 languages, render-time expired stale classes, symmetric decimal rounding, and web privacy', skipBrowser, async () => {
  const langs = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'de', 'es', 'fr', 'pt', 'ru', 'tr']
  const usedUnitRe: Record<string, RegExp> = {
    en: /% used/,
    ko: /% 사용/,
    ja: /% 使用/,
    'zh-CN': /已用\s*\d/,
    'zh-TW': /已用\s*\d/,
    de: /%\s*verbraucht/,
    es: /%\s*usado/,
    fr: /%\s*utilisé/,
    pt: /%\s*usado/,
    ru: /использовано\s*\d/,
    tr: /%\d.*kullanıldı/
  }
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-usage-fix-ui-', windowSize: '1200,960' })
  try {
    const t0 = Date.now()
    const mkUsage = () => ({
      v: 1, at: t0, from24h: t0 - DAY, hour0: t0 - DAY, from7d: t0 - 7 * DAY,
      models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
      limits: [], plans: {}, unconnected: [], sources: {}, via: 'local',
      providers: [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', planSource: 'auto', planBy: 'orca', connected: true,
          fetching: false, unreadable: false, reason: '', readAt: t0 - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            // runsOut (out-in)
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 70, left: 30, resetsAt: t0 + 3 * HOUR, at: t0 - 60000, stale: false, source: 'orca', pace: { runsOut: true, exhausted: false, hoursLeft: 0.4, beforeResetHours: 2.6, hoursToReset: 3, ratePerHour: 75, basis: 'recent' } },
            // rising fast (surge)
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 50, left: 50, resetsAt: t0 + 5 * DAY, at: t0 - 60000, stale: false, source: 'orca', pace: { runsOut: false, exhausted: false, hoursLeft: null, beforeResetHours: null, hoursToReset: 120, ratePerHour: 5, basis: 'surge' } }
          ]
        },
        {
          id: 'codex', name: 'Codex', plan: 'Pro', planSource: 'auto', planBy: 'orca', connected: true,
          fetching: false, unreadable: false, reason: '', readAt: t0 - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            // Render-time expired: resetsAt <= now while payload stale is false!
            { provider: 'codex', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 70, left: 30, resetsAt: t0 - 5000, at: t0 - 60000, stale: false, source: 'orca', pace: null }
          ]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', connected: true,
          fetching: false, unreadable: false, reason: '', readAt: t0 - 60000, source: 'agy', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            // Decimal rounding boundary pair: 99.6% left <-> 0.4% used, and 0.4% left <-> 99.6% used
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 0.4, left: 99.6, resetsAt: t0 + 3 * HOUR, at: t0 - 60000, stale: false, source: 'agy', pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 99.6, left: 0.4, resetsAt: t0 + 5 * DAY, at: t0 - 60000, stale: false, source: 'agy', pace: null }
          ]
        }
      ]
    })

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__botControlTest=true;window.__errors=[];window.addEventListener('error',e=>window.__errors.push(e.message));window.U=${JSON.stringify(mkUsage())};window.__prefs={language:'en',usage:'limits',usageDisplay:'left'};window.__rev=1;window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n,p){if(n==='usage')return structuredClone(window.U);if(n==='prefs')return {prefs:{...window.__prefs},revision:window.__rev,known:true,saved:true};if(n==='setPrefs'){const {revision,...rest}=p||{};Object.assign(window.__prefs,rest);window.__rev++;return {ok:true,prefs:{...window.__prefs},revision:window.__rev,known:true,saved:true}}if(n==='messages')return {changed:false};if(n==='answers')return {rev:0,list:[]};return {source:{name:'t',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'1.3.0'}}}};`
    })
    await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
    for (let i = 0; i < 100 && !(await cdp.evalJs(`!!document.querySelector('#usage [data-uview="timeline"]')`)); i++) await sleep(50)

    const clickReal = async (sel: string) => {
      const box = await cdp.evalJs(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
      assert.ok(box, `missing element ${sel}`)
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      await sleep(60)
    }

    // 1. Verify symmetric decimal rounding in Left vs Used mode via real mouse click on Left/Used toggle
    const leftTexts = await cdp.evalJs(`(async()=>{
      await loadUsage(true);
      return [...document.querySelectorAll('#usage [data-uagent="antigravity"] .u-lim-item .u-lt b')].map(el => el.textContent.trim());
    })()`)
    await clickReal('#usage [data-umode="used"]')
    const pairCheck = await cdp.evalJs(`({
      usedTexts: [...document.querySelectorAll('#usage [data-uagent="antigravity"] .u-lim-item .u-lt b')].map(el => el.textContent.trim()),
      samples: [0, 0.04, 0.4, 0.96, 35.5, 99.04, 99.6, 99.96, 100].map(v => [v, uFmtPct(v), uFmtUsedPct(v)])
    })`)
    assert.deepEqual(leftTexts, ['99.6% left', '0.4% left'])
    assert.deepEqual(pairCheck.usedTexts, ['0.4% used', '99.6% used'])
    assert.deepEqual(pairCheck.samples, [
      [0, '0', '100'],
      [0.04, '0.1', '99.9'],
      [0.4, '0.4', '99.6'],
      [0.96, '1', '99'],
      [35.5, '36', '64'],
      [99.04, '99', '1'],
      [99.6, '99.6', '0.4'],
      [99.96, '99.9', '0.1'],
      [100, '100', '0']
    ])

    // 2. Click Timeline view via real mouse input (in Used mode) and verify render-time expired stale classes + all 11 languages
    await clickReal('#usage [data-uview="timeline"]')
    const tlClick = await cdp.evalJs(`(()=>{
      const lane = document.querySelector('#usage [data-ulane="codex:session"]');
      const tile = document.querySelector('#usage .u-tile[data-uexpand="codex"]');
      return {
        laneStale: !!lane?.classList.contains('stale'),
        tileStale: !!tile?.classList.contains('stale'),
        laneText: lane?.querySelector('.u-ln-end')?.textContent?.trim() || ''
      };
    })()`)
    assert.equal(tlClick.laneStale, true, 'expired Timeline lane must have .stale class even when payload stale=false')
    assert.equal(tlClick.tileStale, true, 'expired Timeline tile must have .stale class even when payload stale=false')
    assert.match(tlClick.laneText, /Old reading.*70% used/)

    for (const lang of langs) {
      const res = await cdp.evalJs(`(async()=>{
        I18.choose(${JSON.stringify(lang)}, 'en');
        paintUsage();
        await new Promise(r => setTimeout(r, 15));
        const outTxt = document.querySelector('#usage [data-ulane="claude:session"] .u-ln-end')?.textContent?.trim() || '';
        const surgeTxt = document.querySelector('#usage [data-ulane="claude:weekly"] .u-ln-end')?.textContent?.trim() || '';
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        return { outTxt, surgeTxt, overflow };
      })()`)
      assert.match(res.outTxt, usedUnitRe[lang], `${lang} out-in Used missing unit: ${res.outTxt}`)
      assert.match(res.surgeTxt, usedUnitRe[lang], `${lang} rising-fast Used missing unit: ${res.surgeTxt}`)
      assert.ok(res.overflow <= 0, `${lang} timeline overflow=${res.overflow}`)
    }

    const errors = await cdp.evalJs('window.__errors')
    assert.deepEqual(errors, [])
  } finally {
    await cdp.close()
  }

  // 3. Web Chrome view with cleanLimit + cleanProvider on adversarial payload
  const wv = createWebView()
  const webUsage = wv.reply('usage', {
    at: Date.now(), from24h: Date.now() - DAY, hour0: Date.now() - DAY, from7d: Date.now() - 7 * DAY,
    models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
    limits: [], plans: { antigravity: 'Ultra', grok: 'Secret Custom Plan', ghost: 'Ghost Plan' }, unconnected: [], sources: {},
    providers: [
      {
        id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', connected: true,
        fetching: false, unreadable: false, reason: '', readAt: Date.now() - 60000, source: 'agy', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: [
          { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 20, left: 80, resetsAt: Date.now() + 2 * HOUR, at: Date.now() - 60000, stale: false, source: 'agy', pace: null },
          { provider: 'antigravity', window: 'gpt-5h', pool: 'extra', poolGroup: 'GPT-OSS alice@secret.example', gptPool: 'dedicated', label: '5-hour · GPT-OSS alice@secret.example', minutes: 300, used: 40, left: 60, resetsAt: Date.now() + 2 * HOUR, at: Date.now() - 60000, stale: false, source: 'agy', pace: null }
        ]
      },
      {
        id: 'grok', name: 'Grok', plan: 'Secret Custom Plan', connected: true, // missing planSource!
        fetching: false, unreadable: false, reason: '', readAt: Date.now() - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: [{ provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly /Users/sam/private', minutes: 10080, used: 10, left: 90, resetsAt: Date.now() + 3 * DAY, at: Date.now() - 60000, stale: false, source: 'orca', pace: null }]
      }
    ]
  })
  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  const wc = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-usage-fix-web-',
    windowSize: '1200,800',
    extraHandler: async (req, res) => {
      const url = (req.url || '/').split('?')[0]
      if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageHtml); return true }
      if (url === '/api/session') { res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'bc=1; SameSite=Strict; Path=/' }); res.end(JSON.stringify({ csrf: 'tok', usageDetails: false, usageDetailsGen: 1 })); return true }
      if (url === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); res.write(`event: hello\ndata: ${JSON.stringify({ boot: 'b1', live: { mode: 'files', label: 'Live' }, usageDetails: false, usageDetailsGen: 1 })}\n\n`); return true }
      if (url === '/api/request') {
        let body = ''; for await (const chunk of req) body += chunk
        const { name } = JSON.parse(body)
        const out = name === 'usage' ? webUsage
          : name === 'status' ? { source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, version: '1.3.0' }
          : name === 'plans' ? { plans: {} }
          : name === 'messages' ? { changed: false }
          : { bots: [], meta: {}, layout: {}, icons: {}, unread: {}, items: [], workers: [], home: {}, chats: {}, warnings: [], panes: [], flows: [], busy: [], busyChats: {}, answers: { rev: 0, list: [] }, source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' } }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); return true
      }
      return false
    }
  })
  try {
    await wc.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errors=[];window.addEventListener('error',e=>window.__errors.push(e.message));` })
    await wc.send('Page.navigate', { url: `${wc.baseUrl}/` })
    for (let i = 0; i < 100 && !(await wc.evalJs(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)); i++) await sleep(50)
    const webDom = await wc.evalJs(`({
      text: document.querySelector('#usage')?.textContent || '',
      gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
      gptHd: document.querySelector('#usage [data-uagent="antigravity"] .u-gpt-hd')?.textContent?.trim() || '',
      errors: window.__errors
    })`)
    assert.equal(webDom.gptKind, 'dedicated')
    assert.match(webDom.gptHd, /GPT-OSS/)
    for (const leak of ['alice@secret.example', 'Secret Custom Plan', 'Ghost Plan', '/Users/sam/private']) {
      assert.ok(!webDom.text.includes(leak), `web DOM leaked ${leak}`)
    }
    assert.deepEqual(webDom.errors, [])
  } finally {
    await wc.close()
  }
})

test('usage-fix batch1a: canonicalWindowKey preserves distinct model+period keys, history linkage, GPT pools, and remaining-usage while blocking arbitrary keys/labels/emails/paths from web', () => {
  // 1. Trusted model+period keys remain distinct from each other and from primary core windows
  for (const k of ['gemini-pro-5h', 'gemini-pro-weekly', 'gemini-flash-5h', 'gemini-flash-weekly', 'gemini-2.5-pro-weekly', 'gemini-4-neon-5h', 'claude-opus-weekly', 'pro-weekly', 'flash-5h']) {
    assert.equal(canonicalWindowKey(k, 'limit'), k, `must preserve trusted key ${k}`)
  }
  for (const bad of ['gemini-secretorg-weekly', 'gemini-pro-alice@secret.example', 'tenant-secret-5h', 'custom-/Users/sam/private']) {
    assert.equal(canonicalWindowKey(bad, 'bucket-1'), 'bucket-1', `must reject untrusted key ${bad}`)
  }

  // 2. Per-cycle model sub-buckets stay distinct alongside core, dedicated GPT, and shared 3p pools,
  //    keep local history pace linkage, and preserve remaining-usage.json contract
  const reset5h = NOW + 2 * HOUR
  const resetWk = NOW + 5 * DAY
  const parsed = parseAllProviders({
    claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    antigravity: { accounts: [{ id: 'agy-b' }], activeAccountId: 'agy-b' },
    rateLimits: {
      antigravity: {
        provider: 'antigravity', status: 'ok', updatedAt: NOW - MIN,
        usageMetadata: { readingAccount: { accountId: 'agy-b' } },
        buckets: [
          { id: 'gemini-5h', name: 'Gemini Models', group: 'Gemini Models', usedPercent: 100, windowMinutes: 300, resetsAt: NOW - 10 * MIN }, // expired 5h core
          { id: 'gemini-weekly', name: 'Gemini Models', group: 'Gemini Models', usedPercent: 30, windowMinutes: 10080, resetsAt: resetWk },
          { id: 'gemini-pro-5h', name: 'Gemini Pro · 5-hour', usedPercent: 20, windowMinutes: 300, resetsAt: reset5h },
          { id: 'gemini-pro-weekly', name: 'Gemini Pro Weekly', usedPercent: 85, windowMinutes: 10080, resetsAt: resetWk },
          { id: 'gemini-flash-weekly', name: 'Gemini Flash Weekly', usedPercent: 15, windowMinutes: 10080, resetsAt: resetWk },
          { id: 'gpt-5h', name: 'GPT-OSS · Five Hour', group: 'GPT-OSS', usedPercent: 40, windowMinutes: 300, resetsAt: reset5h },
          { id: '3p-weekly', name: 'Claude and GPT models · Weekly', group: 'Claude and GPT models', usedPercent: 55, windowMinutes: 10080, resetsAt: resetWk }
        ]
      }
    }
  })
  const series = {
    'local|antigravity|agy-b|gemini-pro-weekly': {
      windowMinutes: 10080,
      points: [
        [(NOW - 24 * HOUR) / 1000, 25, resetWk / 1000],
        [(NOW - 12 * HOUR) / 1000, 55, resetWk / 1000],
        [(NOW - MIN) / 1000, 85, resetWk / 1000]
      ]
    }
  }
  const pv = buildProviderViews({
    parsed,
    series,
    accountIds: { antigravity: 'agy-b' },
    accountKeys: { antigravity: 'id:agy-b' },
    now: NOW
  })
  const agy = pv.providers.find((p: any) => p.id === 'antigravity')
  const byWin = Object.fromEntries(agy.limits.map((l: any) => [l.window, l]))
  assert.equal(byWin['gemini-5h'].pool, 'primary')
  assert.equal(byWin['gemini-5h'].stale, true)
  assert.equal(byWin['gemini-weekly'].pool, 'primary')
  assert.equal(byWin['gemini-pro-5h'].pool, 'primary', 'expired 5h core must not demote valid 5h model sub-bucket')
  assert.equal(byWin['gemini-pro-weekly'].pool, 'extra', 'valid weekly core demotes weekly model sub-bucket')
  assert.equal(byWin['gemini-flash-weekly'].pool, 'extra', 'distinct weekly model sub-bucket stays separate from gemini-pro-weekly')
  assert.ok(byWin['gemini-pro-weekly'].pace && byWin['gemini-pro-weekly'].pace.runsOut === true, 'gemini-pro-weekly keeps local history pace linkage')
  assert.equal(byWin['gpt-5h'].gptPool, 'dedicated')
  assert.equal(byWin['gpt-5h'].poolGroup, 'GPT-OSS')
  assert.equal(byWin['3p-weekly'].gptPool, 'shared')
  assert.equal(byWin['3p-weekly'].poolGroup, 'Claude and GPT models')

  // remaining-usage.json contract tracks only gemini-5h/gemini-weekly and 3p-5h/3p-weekly
  const rem = buildRemainingUsage({ at: NOW, limits: agy.limits, plans: {} }, { now: NOW }).sources
  assert.equal(rem.antigravity_gemini.readable, true)
  assert.equal(rem.antigravity_gemini.weekly.remaining_percent, 70)
  assert.equal(rem.antigravity_claude_gpt.readable, true)
  assert.equal(rem.antigravity_claude_gpt.weekly.remaining_percent, 45)

  // 3. Unknown arbitrary keys on an unfamiliar provider stay distinct via positional bucket-N without leaking raw keys
  const unk = extractReadingLimits('newVendor', {
    provider: 'newVendor', status: 'ok', updatedAt: NOW - MIN,
    tenantAlphaFiveHour: { usedPercent: 20, windowMinutes: 300, resetsAt: reset5h },
    tenantBetaWeekly: { usedPercent: 60, windowMinutes: 10080, resetsAt: resetWk }
  })
  assert.deepEqual(unk.map((l: any) => [l.window, l.label, l.left]), [
    ['bucket-1', '5-hour', 80],
    ['bucket-2', 'Weekly', 40]
  ])

  // 4. Web cleanLimit preserves trusted model+period keys while stripping untrusted keys, labels, emails, and paths
  const wv = createWebView()
  const webOut = wv.reply('usage', {
    at: NOW,
    providers: [{
      id: 'antigravity', name: 'Antigravity', connected: true, planSource: 'auto', planBy: 'orca', plan: 'Ultra',
      limits: [
        ...agy.limits,
        { provider: 'antigravity', window: 'gemini-secretorg-weekly', pool: 'extra', label: 'SecretOrg alice@secret.example /Users/sam/private', minutes: 10080, used: 50, left: 50, resetsAt: resetWk, at: NOW, stale: false, source: 'orca' }
      ]
    }]
  })
  const webAgy = webOut.providers[0].limits
  assert.ok(webAgy.some((l: any) => l.window === 'gemini-pro-weekly' && l.pool === 'extra'))
  assert.ok(webAgy.some((l: any) => l.window === 'gemini-flash-weekly' && l.pool === 'extra'))
  assert.ok(webAgy.some((l: any) => l.window === 'gpt-5h' && l.gptPool === 'dedicated' && l.poolGroup === 'GPT-OSS'))
  assert.ok(webAgy.some((l: any) => l.window === '3p-weekly' && l.gptPool === 'shared' && l.poolGroup === 'Claude and GPT models'))
  const webDump = JSON.stringify(webOut)
  for (const leak of ['gemini-secretorg-weekly', 'SecretOrg', 'alice@secret.example', '/Users/sam/private', 'tenantAlphaFiveHour', 'tenantBetaWeekly']) {
    assert.ok(!webDump.includes(leak), `web JSON leaked ${leak}`)
  }
})
