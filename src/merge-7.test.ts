// merge-7 integration test: merge-6 (footer+plans+usage+pace-fix+questions+plans-follow+questions-fix+review-fixes+usage-fix) + plans-fix.
// Verifies ONLY the new merged touchpoints (does NOT repeat existing tests or full suites):
// 1. Overlap of usage-fix + plans-fix: planTarget identification, active account change during save,
//    CLI remaining-usage.json refresh with Antigravity mismatch isolation, local vs Web/remaining-usage privacy,
//    distinguishing account-less providers (__single__) from transient identity loss (planKey === ''), and auto-plan priority.
// 2. Real Chrome (33 bots, 360px & 1200px): 5h + weekly + dedicated/shared GPT collapsed display in shared two-tab footer (Work <-> Bots),
//    simultaneous Others question input + Left/Used toggle + local plan editing (no-account-cue vs unscoped vs switched vs auto recovery),
//    and Web read-only privacy.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR, writeRemainingUsage } from './usage.mjs'
import { createPlanLayoutHooks, createUsageRunner } from './worker.mjs'
import { createLayoutFile } from './layout-file.mjs'
import { createLayoutSide } from './layout-side.mjs'
import { createWebView } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T07:30:00Z')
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

test('merge-7 backend: planTarget + account switch during save + CLI remaining-usage.json refresh + account-less vs transient identity loss + auto priority + privacy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-merge7-be-'))
  const remFile = join(dir, 'remaining-usage.json')
  try {
    // Pre-seed layout.json with an unowned Kimi label to confirm account-less __single__ does not inherit unowned labels.
    writeFileSync(join(dir, 'layout.json'), JSON.stringify({ v: 1, usage: { plans: { kimi: 'Unowned Kimi' } } }, null, 2) + '\n')
    const store = makeStorage()
    const file = createLayoutFile({ dir, storage: store, rest: 0 })
    await file.start()

    let agyQuotaCalls = 0
    let reply: any = {
      claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
      codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
      // Antigravity starts mismatched (active a2, reading from a1) -> agyQuotas blocked & remaining-usage unreadable.
      antigravity: { accounts: [{ id: 'a1' }, { id: 'a2' }], activeAccountId: 'a2' },
      grok: { accounts: [{ id: 'g1', email: 'alice@secret.example' }, { id: 'g2', email: 'bob@secret.example' }], activeAccountId: 'g1' },
      rateLimits: {
        claude: { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - 60000, session: win(10, NOW + 3 * HOUR, 300), weekly: win(25), usageMetadata: { readingAccount: { accountId: 'c1' } } },
        antigravity: {
          provider: 'antigravity', status: 'ok', planType: 'Ultra', updatedAt: NOW - 60000,
          usageMetadata: { readingAccount: { accountId: 'a1' } },
          buckets: [{ id: 'gemini-5h', usedPercent: 12, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }]
        },
        grok: {
          provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(30),
          usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g1' }, loginIdentity: 'alice@secret.example', authProvenance: 'alice@secret.example' }
        },
        // Account-less provider (no accounts array, no email/loginIdentity/subject -> __single__)
        kimi: { provider: 'kimi', status: 'ok', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { source: 'cli' } }
      }
    }

    const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
    const bindings = createPlanBindings({ storage: store })
    const runner = createUsageRunner({
      storage: store,
      how: 'limits',
      accounts: acc,
      planBindings: bindings,
      rules: () => file.read().layout.usage,
      inUse: () => true,
      remainingPlace: () => remFile,
      writeRemaining: u => {
        writeRemainingUsage(buildRemainingUsage(u, { now: NOW, version: '1.3.0' }), remFile)
        return true
      },
      createUsageImpl: async opts => createUsage({
        roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
        clock: () => NOW,
        readLimits: () => ({}),
        agyQuotas: async () => { agyQuotaCalls++; return [{ provider: 'antigravity', window: 'gemini-5h', used: 5, left: 95, resetsAt: NOW + 3 * HOUR, at: NOW, source: 'agy' }] },
        ...opts
      })
    })
    const hooks = createPlanLayoutHooks({ usageRunner: runner, fileRules: () => file.read().layout })
    const handlers: Record<string, any> = {}
    createLayoutSide({
      orca: { storage: store, settings: { set: async () => {} } },
      handle: (n: string, fn: any) => { handlers[n] = fn },
      named: async () => '',
      dir,
      file,
      service: () => ({ entries: () => [], relayout: () => ({}) }),
      beforeWrite: hooks.beforeWrite,
      changed: hooks.afterWrite
    })

    await runner.local(4000, true)
    assert.equal(agyQuotaCalls, 0, 'mismatched Antigravity never calls agyQuotas')

    // 1) Initial remaining-usage.json reflects mismatched Antigravity as unreadable and leaks zero custom/account data.
    const rem1Raw = readFileSync(remFile, 'utf8')
    const rem1 = JSON.parse(rem1Raw)
    assert.equal(rem1.sources.antigravity_gemini.readable, false)
    assert.equal(rem1.sources.claude_subscription.readable, true)
    assert.deepEqual(Object.keys(rem1.sources).sort(), ['antigravity_claude_gpt', 'antigravity_gemini', 'claude_api_credit', 'claude_subscription', 'codex'])
    assert.ok(!rem1Raw.includes('Unowned Kimi'))
    assert.ok(!rem1Raw.includes('alice@secret.example'))

    // 2) Account-less Kimi (__single__) is bindable (planAccountScoped=false, planBindable=true) and refuses unowned label until explicitly saved.
    const kimi0 = runner.last.providers.find((p: any) => p.id === 'kimi')
    assert.equal(kimi0.planAccountScoped, false)
    assert.equal(kimi0.planBindable, true)
    assert.match(kimi0.planTarget, /^pt-[0-9a-f]{16}$/)
    assert.deepEqual([kimi0.plan, kimi0.planSource, kimi0.planBy], ['', 'none', 'layout'])

    const f0 = await handlers.layoutForm()
    const rKimi = await handlers.setLayout({ rev: f0.form.rev, change: { op: 'plan', provider: 'kimi', plan: 'Kimi Manual Note', target: kimi0.planTarget } })
    assert.equal(rKimi.ok, true)
    assert.equal(bindings.boundKey('kimi'), '__single__')
    assert.equal(runner.last.providers.find((p: any) => p.id === 'kimi').plan, 'Kimi Manual Note')

    // 3) Grok g1 saves custom plan cleanly; Web & remaining-usage.json exclude custom label, planTarget, planBindable, planAccountScoped, and poolGroup secrets.
    const grok1 = runner.last.providers.find((p: any) => p.id === 'grok')
    const targetG1 = grok1.planTarget
    const rG1 = await handlers.setLayout({ rev: rKimi.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Alice Grok Tier', target: targetG1 } })
    assert.equal(rG1.ok, true)
    assert.equal(runner.last.providers.find((p: any) => p.id === 'grok').plan, 'Alice Grok Tier')

    const webOut = createWebView().reply('usage', {
      ...runner.last,
      providers: [
        ...runner.last.providers,
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', connected: true,
          planTarget: 'pt-deadbeefcafebabe', planBindable: true, planAccountScoped: true,
          limits: [{ provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Secret Corp sam@secret.example', poolGroup: 'Secret Corp sam@secret.example', gptPool: 'shared', used: 40, left: 60, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false }]
        }
      ]
    })
    const webDump = JSON.stringify(webOut)
    for (const s of ['Alice Grok Tier', 'Kimi Manual Note', targetG1, 'pt-deadbeefcafebabe', 'planTarget', 'planBindable', 'planAccountScoped', 'alice@secret.example', 'Secret Corp', 'sam@secret.example']) {
      assert.ok(!webDump.includes(s), `web leaked ${s}`)
    }

    // 4) Active account switches (Grok g1 -> g2) AND Antigravity settles to matching a2 with dedicated GPT + Gemini limits -> CLI remaining-usage.json refreshes!
    reply.grok.activeAccountId = 'g2'
    reply.rateLimits.grok.usageMetadata = { source: 'oauth', readingAccount: { accountId: 'g2' }, loginIdentity: 'bob@secret.example', authProvenance: 'bob@secret.example' }
    reply.rateLimits.antigravity = {
      provider: 'antigravity', status: 'ok', planType: 'Ultra', updatedAt: NOW - 30000,
      usageMetadata: { readingAccount: { accountId: 'a2' } },
      buckets: [
        { id: 'gemini-5h', usedPercent: 15, windowMinutes: 300, resetsAt: NOW + 4 * HOUR },
        { id: 'gemini-weekly', usedPercent: 30, windowMinutes: 10080, resetsAt: NOW + 5 * DAY },
        { id: 'gpt-5h', name: 'GPT-OSS', usedPercent: 20, windowMinutes: 300, resetsAt: NOW + 3 * HOUR },
        { id: 'gpt-weekly', name: 'GPT-OSS', usedPercent: 35, windowMinutes: 10080, resetsAt: NOW + 4 * DAY }
      ]
    }
    await runner.scan(true)
    const rem2Raw = readFileSync(remFile, 'utf8')
    const rem2 = JSON.parse(rem2Raw)
    assert.equal(rem2.sources.antigravity_gemini.readable, true)
    assert.equal(rem2.sources.antigravity_gemini.remaining_percent, 70)
    for (const s of ['Alice Grok Tier', 'Kimi Manual Note', 'bob@secret.example', 'alice@secret.example', 'planTarget']) {
      assert.ok(!rem2Raw.includes(s), `remaining-usage.json leaked ${s}`)
    }

    // Stale targetG1 Save is rejected with planSwitched while g2's own Save succeeds
    const grok2 = runner.last.providers.find((p: any) => p.id === 'grok')
    assert.notEqual(grok2.planTarget, targetG1)
    assert.deepEqual([grok2.plan, grok2.planSource, grok2.planReason], ['', 'none', 'accountSwitched'])
    const rStale = await handlers.setLayout({ rev: rG1.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Late Alice Edit', target: targetG1 } })
    assert.equal(rStale.ok, false)
    assert.equal(rStale.why, 'planSwitched')

    const rG2 = await handlers.setLayout({ rev: rG1.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Bob Grok Tier', target: grok2.planTarget } })
    assert.equal(rG2.ok, true)
    const keyG2 = acc.planKey('grok')
    assert.equal(bindings.boundKey('grok'), keyG2)

    // 5) Transient identity loss (anonymous shared login -> planKey === '', planBindable === false) is distinguished from account-less Kimi (__single__):
    //    blocks invalid Save with planUnscoped AND preserves g2's existing binding!
    reply.grok = { accounts: [], activeAccountId: null, currentAccount: { identityKnown: true, authMethod: 'oauth' } }
    reply.rateLimits.grok = { provider: 'grok', status: 'ok', updatedAt: NOW - 15000, weekly: win(32), usageMetadata: { source: 'oauth', readingAccount: { accountId: null } } }
    await acc.refresh(true)
    runner.refreshPlans()
    const grokLost = runner.last.providers.find((p: any) => p.id === 'grok')
    const kimiStill = runner.last.providers.find((p: any) => p.id === 'kimi')
    assert.equal(grokLost.planBindable, false, 'transient identity loss is not bindable')
    assert.equal(grokLost.planTarget, undefined)
    assert.equal(grokLost.plan, '', 'previous account label withheld during identity loss')
    assert.equal(kimiStill.planBindable, true, 'account-less provider stays bindable')
    assert.equal(kimiStill.planAccountScoped, false)
    assert.equal(kimiStill.plan, 'Kimi Manual Note')

    const rUnscoped = await handlers.setLayout({ rev: rG2.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Wrong Anon Save' } })
    assert.equal(rUnscoped.ok, false)
    assert.equal(rUnscoped.why, 'planUnscoped')
    assert.equal(bindings.boundKey('grok'), keyG2, 'transient identity loss preserves existing binding')

    // 6) Auto-plan priority: when Grok recovers with verified auto plan, auto wins over custom and manual Save is rejected with planAuto.
    reply.grok = { accounts: [{ id: 'g2', email: 'bob@secret.example' }], activeAccountId: 'g2' }
    reply.rateLimits.grok = {
      provider: 'grok', status: 'ok', planType: 'SUBSCRIPTION_TIER_PRO', updatedAt: NOW - 10000, weekly: win(33),
      usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g2' }, loginIdentity: 'bob@secret.example' }
    }
    await acc.refresh(true)
    runner.refreshPlans()
    const grokAuto = runner.last.providers.find((p: any) => p.id === 'grok')
    assert.deepEqual([grokAuto.plan, grokAuto.planSource], ['Pro', 'auto'])
    const rOverAuto = await handlers.setLayout({ rev: rG2.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Manual Override', target: grokAuto.planTarget } })
    assert.equal(rOverAuto.ok, false)
    assert.equal(rOverAuto.why, 'planAuto')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('merge-7 Chrome: 5h+weekly+GPT collapsed footer across Work<->Bots + no-account-cue vs unscoped vs switch/auto recovery + Others input + Web read-only', skipBrowser, () =>
  withPanel('bc-merge7-ui-', clean, async p => {
    const bots = madeBots(33)
    const cfg = L.read(madeLayout(33, 3, true))
    const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge7-33' }), NOW)
    snap.items = [
      item(bots[0].id, 901, 'needs_you', 'Approve merge-7', {
        at: NOW - 2 * HOUR, uid: 'u901', eventId: 'e901',
        options: [
          { prompt: 'Ship candidate?', options: ['Yes', 'No'], recommended: 0 },
          { prompt: 'Run full review?', options: ['Yes', 'No'], multi: true }
        ]
      }, 'Ship candidate?')
    ]

    const makeUsage = ({ gptKind = 'dedicated', grokState = 'custom1' }: { gptKind?: 'dedicated' | 'shared'; grokState?: 'custom1' | 'switched2' | 'auto' } = {}) => {
      const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
      const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
      const agyExtra = gptKind === 'dedicated'
        ? [
            { provider: 'antigravity', window: 'gpt-5h', pool: 'extra', label: '5-hour · GPT', poolGroup: 'GPT-OSS', gptPool: 'dedicated', minutes: 300, used: 20, left: 80, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'antigravity', window: 'gpt-weekly', pool: 'extra', label: 'Weekly · GPT', poolGroup: 'GPT-OSS', gptPool: 'dedicated', minutes: 10080, used: 35, left: 65, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
          ]
        : [
            { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Claude and GPT models · 5-hour', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300, used: 50, left: 50, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'antigravity', window: '3p-weekly', pool: 'extra', label: 'Claude and GPT models · Weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 10080, used: 70, left: 30, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
          ]
      const grokRow = grokState === 'auto'
        ? { id: 'grok', name: 'Grok', plan: 'Pro', planSource: 'auto', planBy: 'orca', planReason: '', planAccountScoped: true, planBindable: true, planTarget: 'pt-2222222222222222', accounts: { count: 2, active: 2 } }
        : grokState === 'switched2'
          ? { id: 'grok', name: 'Grok', plan: '', planSource: 'none', planBy: '', planReason: 'notReported', planAccountScoped: true, planBindable: true, planTarget: 'pt-2222222222222222', accounts: { count: 2, active: 2 } }
          : { id: 'grok', name: 'Grok', plan: 'SuperGrok', planSource: 'custom', planBy: 'layout', planReason: 'notReported', planAccountScoped: true, planBindable: true, planTarget: 'pt-1111111111111111', accounts: { count: 2, active: 1 } }

      const providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '', planAccountScoped: true, planBindable: true, planTarget: 'pt-0000000000000001',
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
          limits: [
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 0.4, left: 99.6, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 65, left: 35, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
          ]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: '', planSource: 'none', planBy: 'layout', planReason: 'askGeminiOff', planAccountScoped: false, planBindable: false,
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 1 }, money: null,
          limits: [
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 15, left: 85, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 30, left: 70, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            ...agyExtra
          ]
        },
        {
          ...grokRow,
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }]
        },
        {
          // Account-less provider (__single__): bindable but not account-scoped -> shows no-account-cue note
          id: 'kimi', name: 'Kimi', plan: '', planSource: 'none', planBy: '', planReason: 'notReported', planAccountScoped: false, planBindable: true, planTarget: 'pt-3333333333333333',
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          accounts: null, running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'kimi', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 20, left: 80, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }]
        }
      ]
      return {
        v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
        models: [{ id: 'claude-opus-5-6', provider: 'claude', hours: h(50000), days: d(100000) }],
        byAgent: [{ id: 'claude', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000), models: [{ id: 'claude-opus-5-6', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000) }] }],
        agents: [], totals: { today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0] },
        limits: providers.flatMap(x => x.limits), plans: { claude: 'Team (Max 20x)' },
        providers, unconnected: [], credit: null, sources: { claude: 2 }, via: 'local'
      }
    }

    await p.boot(snap, { width: 360, height: 640, all: true, usage: makeUsage({ gptKind: 'dedicated', grokState: 'custom1' }) })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !!document.querySelector('#now .dq .opt-other-in')`)

    // 1) Type in Work Others input while footer shows 5h + weekly + dedicated GPT collapsed display at 360px
    const taSel = '#now .dq[data-task="t:u901"] .opt-other-in'
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.value = 'Draft stays alive';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    // 2) Verify distinct UI treatment of transient identity loss (Antigravity: unscoped, Clear only) vs account-less provider (Kimi: no-account-cue, editable)
    await p.evalJs(`(() => {
      document.querySelector('[data-uexpand="antigravity"]')?.click();
      document.querySelector('[data-uexpand="kimi"]')?.click();
      document.querySelector('[data-uexpand="grok"]')?.click();
    })()`)
    await sleep(60)
    await p.evalJs(`(() => {
      document.querySelector('[data-uexp-body="kimi"] [data-uplan-act="open"]')?.click();
    })()`)
    await sleep(60)
    const cueCheck = await p.evalJs(`({
      agyUnscoped: document.querySelector('[data-uexp-body="antigravity"] [data-uplan-note="unscoped"]')?.textContent || '',
      agyActs: [...document.querySelectorAll('[data-uexp-body="antigravity"] [data-uplan-act]')].map(e => e.dataset.uplanAct),
      kimiCue: document.querySelector('[data-uexp-body="kimi"] [data-uplan-note="no-account-cue"]')?.textContent || '',
      kimiInput: !!document.querySelector('[data-uplan-in="kimi"]'),
      gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
      agyPrimaryWins: document.querySelectorAll('#usage [data-uagent="antigravity"] .u-k-l .u-lim-item').length,
      claudeLeft: document.querySelector('#usage [data-uagent="claude"] .u-k-l')?.textContent || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.ok(cueCheck.agyUnscoped.includes('does not identify this account'), cueCheck.agyUnscoped)
    assert.deepEqual(cueCheck.agyActs, ['clear'])
    assert.ok(cueCheck.kimiCue.includes('cannot be separated per account'), cueCheck.kimiCue)
    assert.equal(cueCheck.kimiInput, true)
    assert.equal(cueCheck.gptKind, 'dedicated')
    assert.equal(cueCheck.agyPrimaryWins, 2)
    assert.ok(cueCheck.claudeLeft.includes('99.6% left'), cueCheck.claudeLeft)
    assert.equal(cueCheck.overflowX, 0)

    // 3) Open Grok editor, then live refresh switches Grok active account + flips GPT to shared + toggles Left -> Used:
    //    Grok stale editor closes immediately while Work Others draft node & text survive untouched!
    await p.evalJs(`document.querySelector('[data-uexp-body="grok"] [data-uplan-act="open"]')?.click(); 0`)
    await sleep(50)
    assert.equal(await p.evalJs(`!!document.querySelector('[data-uplan-in="grok"]')`), true)

    await p.evalJs(`(async () => {
      window.__usage = ${JSON.stringify(makeUsage({ gptKind: 'shared', grokState: 'switched2' }))};
      choosePref({ usageDisplay: 'used' });
      await loadUsage(true);
    })()`)
    await sleep(120)
    const afterSwitch = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        grokEditorClosed: !document.querySelector('[data-uplan-in="grok"]'),
        sameOthersNode: ta === window.__taRef,
        othersVal: ta?.value || '',
        gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
        claudeUsed: document.querySelector('#usage [data-uagent="claude"] .u-k-l')?.textContent || '',
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(afterSwitch.grokEditorClosed, true)
    assert.equal(afterSwitch.sameOthersNode, true)
    assert.equal(afterSwitch.othersVal, 'Draft stays alive')
    assert.equal(afterSwitch.gptKind, 'shared')
    assert.ok(afterSwitch.claudeUsed.includes('0.4% used') && afterSwitch.claudeUsed.includes('65% used'), afterSwitch.claudeUsed)
    assert.equal(afterSwitch.overflowX, 0)

    // 4) Auto-plan recovery on Grok shows Auto tag & removes manual edit actions; Work <-> Bots preserves shared footer & Others draft
    await p.evalJs(`(async () => {
      window.__usage = ${JSON.stringify(makeUsage({ gptKind: 'shared', grokState: 'auto' }))};
      await loadUsage(true);
    })()`)
    await sleep(100)
    const autoCheck = await p.evalJs(`({
      grokPlanText: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.textContent || '',
      grokPlanSrc: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.dataset.planSource || '',
      grokCustomTag: !!document.querySelector('[data-uagent="grok"] .u-plan-tag'),
      grokActs: document.querySelectorAll('[data-uexp-body="grok"] [data-uplan-act]').length
    })`)
    assert.equal(autoCheck.grokPlanText, 'Pro')
    assert.equal(autoCheck.grokPlanSrc, 'auto')
    assert.equal(autoCheck.grokCustomTag, false)
    assert.equal(autoCheck.grokActs, 0)

    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    assert.equal(await p.evalJs(`document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt`), 'shared')
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), 'Draft stays alive')

    // 5) Resize to 1200px wide & verify 0px overflow + clean collapsed height alignment + Web read-only renders 0 plan edit controls
    await p.size(1200, 900)
    await sleep(100)
    const wide = await p.evalJs(`({
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      gptShared: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
      rowHs: ['claude', 'grok', 'kimi'].map(id => Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height))
    })`)
    assert.equal(wide.overflowX, 0)
    assert.equal(wide.gptShared, 'shared')
    assert.equal(new Set(wide.rowHs).size, 1, '0px height drift across collapsed rows at 1200px')

    // 6) Web read-only mode (orca.web = true) renders zero plan edit controls and zero custom plan text
    await p.boot(snap, { width: 1200, height: 900, all: true, script: 'window.orca.web = true;', usage: createWebView().reply('usage', makeUsage({ gptKind: 'shared', grokState: 'custom1' })) })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="grok"]')`)
    await p.evalJs(`document.querySelector('[data-uexpand="grok"]')?.click(); document.querySelector('[data-uexpand="kimi"]')?.click(); 0`)
    await sleep(80)
    const webUi = await p.evalJs(`({
      editActs: document.querySelectorAll('#usage [data-uplan-act]').length,
      text: document.querySelector('#usage')?.textContent || ''
    })`)
    assert.equal(webUi.editActs, 0)
    assert.ok(!webUi.text.includes('SuperGrok'))
  })
)
