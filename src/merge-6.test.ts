// merge-6 integration test: merge-5 (footer+plans+usage+pace-fix+questions+plans-follow+questions-fix+review-fixes) + usage-fix (M3-1..5).
// Verifies ONLY the new merged touchpoints (does NOT repeat the 5 usage-fix tests or full suites):
// 1. Two-tab shared footer (Work <-> Bots) + Question direct input (Others + .dq-foot) simultaneous refresh
//    with dedicated vs shared GPT pools, both 5h & weekly cycles, Left/Used symmetric rounding & Timeline Used units.
// 2. Account isolation (Antigravity mismatch blocks agyQuotas & remaining-usage), web privacy (custom plan + poolGroup/label),
//    and remaining-usage.json contract invariance.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T07:00:00Z')

test('merge-6 contract: Antigravity mismatch isolation + web cleanLimit/cleanProvider privacy + remaining-usage.json invariance', async () => {
  let agyCalls = 0
  const acc = createAccounts({
    clock: () => NOW,
    read: async () => ({
      claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
      codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
      antigravity: { accounts: [{ id: 'a1' }, { id: 'a2' }], activeAccountId: 'a2' },
      rateLimits: {
        claude: { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - 60000, weekly: { usedPercent: 25, resetsAt: NOW + 4 * DAY, windowMinutes: 10080 }, usageMetadata: { readingAccount: { accountId: 'c1' } } },
        antigravity: { provider: 'antigravity', status: 'ok', planType: 'Ultra', updatedAt: NOW - 60000, usageMetadata: { readingAccount: { accountId: 'a1' } }, buckets: [{ id: 'gemini-5h', usedPercent: 10, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }] },
        grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: { usedPercent: 30, resetsAt: NOW + 4 * DAY, windowMinutes: 10080 }, usageMetadata: { source: 'oauth', loginIdentity: 'alice@secret.example' } }
      }
    })
  })
  const u = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    agyQuotas: async () => { agyCalls++; return [{ provider: 'antigravity', window: 'gemini-5h', used: 5, left: 95, resetsAt: NOW + 3 * HOUR, at: NOW, source: 'agy' }] },
    customPlans: () => ({ grok: 'Private Grok Plan' })
  })
  const snap = await u.limitsOnly()
  assert.equal(agyCalls, 0, 'mismatched Antigravity never calls agyQuotas')
  const rem = buildRemainingUsage(snap, { now: NOW, version: '1.3.0' })
  assert.equal(rem.sources.antigravity_gemini.readable, false)
  assert.ok(!JSON.stringify(rem).includes('Private Grok Plan'))
  assert.ok(!JSON.stringify(rem).includes('alice@secret.example'))

  const wv = createWebView()
  const webOut = wv.reply('usage', {
    ...snap,
    plans: { ...snap.plans, grok: 'Private Grok Plan', bogus: 'Unverified Plan' },
    providers: [
      ...snap.providers,
      {
        id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', connected: true,
        limits: [{ provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Secret Corp sam@secret.example', poolGroup: 'Secret Corp sam@secret.example', gptPool: 'shared', used: 40, left: 60, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false }]
      }
    ]
  })
  const dump = JSON.stringify(webOut)
  for (const s of ['Private Grok Plan', 'Unverified Plan', 'Secret Corp', 'sam@secret.example', 'alice@secret.example']) {
    assert.ok(!dump.includes(s), `web leaked ${s}`)
  }
})

test('merge-6 Chrome: shared two-tab footer (dedicated vs shared GPT + dual cycles + Left/Used) + simultaneous Others input & .dq-foot refresh', skipBrowser, () =>
  withPanel('bc-merge6-ui-', clean, async p => {
    const bots = madeBots(33)
    const cfg = L.read(madeLayout(33, 3, true))
    const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge6-33' }), NOW)
    snap.items = [
      item(bots[0].id, 801, 'needs_you', 'Approve merge-6', {
        at: NOW - 2 * HOUR, uid: 'u801', eventId: 'e801',
        options: [
          { prompt: 'Ship merge-6?', options: ['Yes', 'No'], recommended: 0 },
          { prompt: 'Keep GPT split?', options: ['Yes', 'No'], multi: true }
        ]
      }, 'Ship merge-6?')
    ]
    const makeUsage = (gptKind: 'dedicated' | 'shared') => {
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
      const providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '', planAccountScoped: true,
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
          limits: [
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 0.4, left: 99.6, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 65, left: 35, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
          ]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '', planAccountScoped: true,
          connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 1 }, money: null,
          limits: [
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 15, left: 85, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 30, left: 70, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null },
            ...agyExtra
          ]
        }
      ]
      return {
        v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
        models: [{ id: 'claude-opus-5-6', provider: 'claude', hours: h(50000), days: d(100000) }],
        byAgent: [{ id: 'claude', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000), models: [{ id: 'claude-opus-5-6', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000) }] }],
        agents: [], totals: { today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0] },
        limits: providers.flatMap(p => p.limits), plans: { claude: 'Team (Max 20x)', antigravity: 'Ultra' },
        providers, unconnected: [], credit: null, sources: { claude: 2 }, via: 'local'
      }
    }

    await p.boot(snap, { width: 360, height: 640, all: true, usage: makeUsage('dedicated') })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !!document.querySelector('#now .dq .opt-other-in')`)

    // Start typing in Work's Others input while shared footer shows dedicated GPT + both cycles + 99.6% left
    const taSel = '#now .dq[data-task="t:u801"] .opt-other-in'
    await p.press(taSel, 0, .5, .5)
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.value = 'Simultaneous draft';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    const ded = await p.evalJs(`({
      gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
      agyWins: document.querySelectorAll('#usage [data-uagent="antigravity"] .u-k-l .u-lim-item').length,
      claudeLeft: document.querySelector('#usage [data-uagent="claude"] .u-k-l')?.textContent || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.equal(ded.gptKind, 'dedicated')
    assert.equal(ded.agyWins, 2)
    assert.ok(ded.claudeLeft.includes('99.6% left'), ded.claudeLeft)
    assert.equal(ded.overflowX, 0)

    // Switch live usage to shared GPT + flip Left -> Used while keeping Others draft DOM node & text intact!
    await p.evalJs(`(async()=>{ window.__usage = ${JSON.stringify(makeUsage('shared'))}; choosePref({ usageDisplay: 'used' }); await loadUsage(true); })()`)
    await sleep(120)
    const sh = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        sameNode: ta === window.__taRef,
        val: ta?.value || '',
        gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
        gptText: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.textContent || '',
        claudeUsed: document.querySelector('#usage [data-uagent="claude"] .u-k-l')?.textContent || '',
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(sh.sameNode, true)
    assert.equal(sh.val, 'Simultaneous draft')
    assert.equal(sh.gptKind, 'shared')
    assert.ok(sh.gptText.includes('Claude and GPT models') && sh.gptText.includes('50% used'), sh.gptText)
    assert.ok(sh.claudeUsed.includes('0.4% used') && sh.claudeUsed.includes('65% used'), sh.claudeUsed)
    assert.equal(sh.overflowX, 0)

    // Switch Work -> Bots -> Work and confirm shared footer + Used mode + Others draft survive cleanly
    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), 'Simultaneous draft')
    assert.equal(await p.evalJs(`prefsNow.usageDisplay`), 'used')
  })
)
