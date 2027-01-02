// merge-1 integration tests: footer + plans + web/cross-account guard increment.
// Covers ONLY new combined scenarios (33 bots Work<->Bots shared footer + Grok auto/unverified/custom,
// narrow/zoom/focus/clipping/obstruction, web privacy blocking custom freeform strings & account info,
// cross-account auto-plan blocking, and remaining-usage.json contract invariance).
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { buildProviderViews, parseAllProviders } from './usage-agents.mjs'
import { extractGrokOAuthPlan } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView, webPage } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T05:45:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })

function snap33() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge1-33' }), NOW)
  snap.items = [
    item(bots[0].id, 301, 'needs_you', 'Approve merge-1 baseline', {
      at: NOW - 2 * HOUR, uid: 'm1-301',
      options: [{ prompt: 'Ship merge-1?', options: ['Approve', 'Hold'], recommended: 0 }]
    }, 'Ship merge-1?'),
    ...bots.slice(1, 8).map((b: any, i: number) =>
      item(b.id, 310 + i, i < 3 ? 'in_progress' : 'waiting', `Task ${i + 1}`, { at: NOW - (i + 1) * 1800000 }))
  ]
  snap.workers = bots.slice(1, 5).map((b: any, i: number) =>
    [b.id, 310 + i, `Worker ${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-m1-${i + 1}`])
  snap.busy = [bots[1].id, bots[2].id]
  return { bots, snap }
}

function usage33WithGrok(bots: { id: string }[], grokMode: 'auto' | 'unverified' | 'custom') {
  const grokPlan = grokMode === 'auto'
    ? { plan: 'SuperGrok Heavy', planSource: 'auto', planBy: 'orca', planReason: '' }
    : grokMode === 'custom'
      ? { plan: 'Corp Secret Grok Tier', planSource: 'custom', planBy: 'layout', planReason: 'notReported' }
      : { plan: '', planSource: 'none', planBy: '', planReason: 'notReported' }
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const providers = [
    {
      id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 2, active: 1 }, running: { chats: 2, workers: 2 }, money: null,
      limits: [
        { provider: 'claude', window: 'session', label: '5-hour', minutes: 300, used: 35, left: 65, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 50, left: 50, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'codex', name: 'Codex', plan: 'Pro 200', planSource: 'auto', planBy: 'orca', planReason: '',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 1 }, money: null,
      limits: [
        { provider: 'codex', window: 'weekly', label: 'Weekly', minutes: 10080, used: 22, left: 78, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'grok', name: 'Grok', ...grokPlan,
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
      limits: [
        { provider: 'grok', window: 'weekly', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    }
  ]
  return {
    v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
    models: [{ id: 'claude-opus-5-6', provider: 'claude', hours: h(50000), days: d(100000) }],
    byAgent: [{ id: 'claude', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000), models: [{ id: 'claude-opus-5-6', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000) }] }],
    agents: bots.map((b, i) => ({ bot: b.id, today: [2000 - i * 30, 500, 0, 0], week: [4000 - i * 60, 1000, 0, 0], chat: 1000, worker: 1500 - i * 30, models: {}, byAgent: {} })),
    totals: { today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0] },
    limits: providers.flatMap(p => p.limits),
    plans: { claude: 'Team (Max 20x)', codex: 'Pro 200', ...(grokMode === 'auto' ? { grok: 'SuperGrok Heavy' } : {}) },
    providers,
    unconnected: [{ id: 'deepseek', name: 'DeepSeek' }],
    credit: null,
    sources: { claude: 2 },
    via: 'local'
  }
}

test('guard: web blocks user custom freeform plan strings, forged sources, and account info; remaining-usage.json invariant', async () => {
  const wv = createWebView()
  const { bots } = snap33()
  const customUsage = usage33WithGrok(bots, 'custom')
  // Also poison top-level plans + forged provider + configured spoof + secrets
  customUsage.plans.grok = 'Corp Secret Grok Tier'
  customUsage.providers.push(
    {
      id: 'kimi', name: 'Kimi', plan: 'Forged Label', planSource: 'forged', planBy: 'layout', planReason: 'notReported',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null, limits: []
    },
    {
      id: 'opencode', name: 'OpenCode', plan: 'Fake Configured Secret', planSource: 'configured', planBy: 'layout', planReason: '',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'opencode',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null, limits: []
    }
  )
  const webReply = wv.reply('usage', customUsage)
  const dump = JSON.stringify(webReply)
  assert.ok(!dump.includes('Corp Secret Grok Tier'), 'custom freeform plan must NEVER leave to web')
  assert.ok(!dump.includes('Forged Label'), 'forged planSource text must NEVER leave to web')
  assert.ok(!dump.includes('Fake Configured Secret'), 'non-literal configured plan must NEVER leave to web')
  const webGrok = webReply.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([webGrok.plan, webGrok.planSource, webGrok.planBy, webGrok.planReason], ['', 'custom', 'layout', 'notReported'])
  assert.equal(webReply.plans.grok, undefined)
  // Verified auto plans still pass to web cleanly
  const webClaude = webReply.providers.find((p: any) => p.id === 'claude')
  assert.deepEqual([webClaude.plan, webClaude.planSource, webClaude.planBy], ['Team (Max 20x)', 'auto', 'claudeConfig'])

  // remaining-usage.json contract invariance with customPlans
  const reply: any = {
    claude: { accounts: [{ id: 'c1', email: 'a@example.com', organizationUuid: 'org-1', home: '/homes/c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'x1', email: 'a@example.com' }], activeAccountId: 'x1', systemDefault: { hasAuth: false } },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(25), usageMetadata: { readingAccount: { accountId: 'c1' } } },
      codex: { provider: 'codex', status: 'ok', planType: 'pro_200', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'x1' } } },
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(40), usageMetadata: { source: 'oauth', authProvenance: 'a@example.com' } }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW, readText: () => '{}' })
  await acc.refresh(true)
  const uNoCustom = createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), accounts: acc, customPlans: () => ({}) }).aggregate({})
  const uWithCustom = createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), accounts: acc, customPlans: () => ({ grok: 'Corp Secret Grok Tier' }) }).aggregate({})
  assert.deepEqual(buildRemainingUsage(uWithCustom, { now: NOW, version: '1.3.0' }), buildRemainingUsage(uNoCustom, { now: NOW, version: '1.3.0' }))
  assert.ok(!JSON.stringify(buildRemainingUsage(uWithCustom, { now: NOW, version: '1.3.0' })).includes('Corp Secret Grok Tier'))
})

test('guard: blocks cross-account auto plan display (Grok provenance conflict, multi-account unattributed reading, Antigravity mismatch, Claude .claude.json email mismatch)', async () => {
  // 1. Standalone Grok OAuth provenance vs loginIdentity mismatch
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', loginIdentity: 'bob@example.com', authProvenance: 'alice@example.com (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)' }
  }), '')
  // Matching identity still works cleanly
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', loginIdentity: 'alice@example.com', authProvenance: 'alice@example.com (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)' }
  }), 'SuperGrok Heavy')

  // 2. parseAllProviders + createAccounts cross-account conflict tests
  const reply: any = {
    claude: {
      accounts: [{ id: 'c-active', email: 'bob@example.com', organizationUuid: 'org-same', home: '/homes/c-active' }],
      activeAccountId: 'c-active',
      systemDefault: { hasAuth: false }
    },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    // Multi-account Antigravity where active is agy-2, reading has NO readingAccount attribution -> must NOT display agy-1's plan!
    antigravity: {
      accounts: [{ id: 'agy-1', email: 'alice@example.com' }, { id: 'agy-2', email: 'bob@example.com' }],
      activeAccountId: 'agy-2'
    },
    // Multi-account Grok where active is g-2, reading has NO readingAccount attribution -> must NOT display g-1's plan!
    grok: {
      accounts: [{ id: 'g-1', email: 'alice@example.com' }, { id: 'g-2', email: 'bob@example.com' }],
      activeAccountId: 'g-2'
    },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'c-active' } } },
      antigravity: { provider: 'antigravity', status: 'ok', planType: 'Ultra', updatedAt: NOW - 60000, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 10, windowMinutes: 10080, resetsAt: NOW + 4 * DAY }] },
      grok: { provider: 'grok', status: 'ok', planType: 'SUBSCRIPTION_TIER_SUPERGROK_HEAVY', updatedAt: NOW - 60000, weekly: win(20) },
      // Single-account cursor whose loginIdentity conflicts with authProvenance
      cursor: { provider: 'cursor', status: 'ok', planType: 'ultra', updatedAt: NOW - 60000, weekly: win(15), usageMetadata: { loginIdentity: 'bob@example.com', authProvenance: 'alice@example.com (Ultra)' } }
    }
  }
  // Claude .claude.json belongs to alice@example.com in the same org -> must NOT attach Alice's planDisplayName!
  const otherClaudeJson = JSON.stringify({
    oauthAccount: { organizationUuid: 'org-same', emailAddress: 'alice@example.com', planDisplayName: 'Alice Special Team', organizationRateLimitTier: 'default_claude_max_5x' }
  })
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW, readText: () => otherClaudeJson })
  await acc.refresh(true)
  assert.equal(acc.agyKey, '', 'mismatched Antigravity must withhold agyKey so agyPlan cannot serve stale plan')
  const pv = acc.providerViews({ now: NOW, geminiPlan: 'Stale Agy Plan', customPlans: { grok: 'Manual', antigravity: 'Manual' } })
  const byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.equal(byId.claude.plan, 'Max 5x', 'other email .claude.json rejected; Orca tier preserved')
  assert.equal(byId.claude.planBy, 'orca')
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planReason], ['', 'none', 'accountSwitched'])
  assert.deepEqual([byId.grok.plan, byId.grok.planSource, byId.grok.planReason], ['', 'none', 'accountSwitched'])
  assert.deepEqual([byId.cursor.plan, byId.cursor.planSource, byId.cursor.planReason], ['', 'none', 'accountSwitched'])

  // 3. Live Orca Antigravity planType is never overwritten by a stale agy acp geminiPlan
  const agySingle = parseAllProviders({
    claude: { accounts: [], activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    antigravity: { accounts: [{ id: 'agy-1' }], activeAccountId: 'agy-1' },
    rateLimits: {
      antigravity: { provider: 'antigravity', status: 'ok', planType: 'Google AI Ultra', updatedAt: NOW - 60000, usageMetadata: { readingAccount: { accountId: 'agy-1' } }, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 10, windowMinutes: 10080, resetsAt: NOW + 4 * DAY }] }
    }
  })
  const agyPv = buildProviderViews({ parsed: agySingle, geminiPlan: 'Pro', now: NOW })
  const agy = agyPv.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual([agy.plan, agy.planSource, agy.planBy], ['Ultra', 'auto', 'orca'])

  // 4. Switching Grok OAuth loginIdentity evicts prevProviders cache (no Alice limits under Bob error)
  let grokState: any = {
    claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { source: 'oauth', loginIdentity: 'alice@example.com', authProvenance: 'alice@example.com (SuperGrok Heavy)' } }
    }
  }
  const gAcc = createAccounts({ read: async () => structuredClone(grokState), clock: () => NOW })
  await gAcc.refresh(true)
  assert.equal(gAcc.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'grok').plan, 'SuperGrok Heavy')
  grokState.rateLimits.grok = { provider: 'grok', status: 'error', updatedAt: NOW, error: 'rate limited', usageMetadata: { source: 'oauth', failureKind: 'rate_limited', loginIdentity: 'bob@example.com' } }
  grokState.rateLimits.grokAuthConfigured = true
  await gAcc.refresh(true)
  const bobGrok = gAcc.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'grok')
  assert.equal(bobGrok.plan, '')
  assert.equal(bobGrok.limits.length, 0, 'Alice limits must not carry over to Bob on error')
})

test('33 bots: Work <-> Bots shared footer + Grok auto/unverified/custom + narrow/zoom/focus/no-clip + web privacy in real Chrome', skipBrowser, () =>
  withPanel('bc-merge1-33-', clean, async p => {
    const { bots, snap } = snap33()
    await p.boot(snap, { width: 1400, height: 900, all: true, usage: usage33WithGrok(bots, 'auto') })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="grok"]')`)
    await p.rest()

    // Check all 3 Grok plan modes across BOTH Bots and Work tabs (real mouse/keyboard switching)
    for (const mode of ['auto', 'unverified', 'custom'] as const) {
      const u = usage33WithGrok(bots, mode)
      await p.evalJs(`(async()=>{ window.__usage = ${JSON.stringify(u)}; await loadUsage(true); })()`)
      await sleep(100)
      // Open Grok drawer via real click
      await p.evalJs(`document.querySelector('#usage [data-uexpand="grok"]').scrollIntoView({ block: 'center' }); 0`)
      await sleep(60)
      if (!(await p.evalJs(`!!document.querySelector('#usage [data-uexp-body="grok"]')`))) {
        await p.press('#usage [data-uexpand="grok"]', 0, .5, .5)
        await sleep(100)
      }
      // Switch to Work via real click, verify same #usage DOM & Grok state preserved
      await p.evalJs(`scrollTo(0, 0); 0`)
      await sleep(50)
      await p.press('#tab-now', 0, .5, .5)
      await p.waitFor(`ui.tab === 'now' && !document.querySelector('#now').hidden`)
      await sleep(80)
      const workState = await p.evalJs(`(() => {
        const sub = document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small');
        const det = document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-detail]');
        const tag = document.querySelector('#usage [data-uagent="grok"] .u-plan-tag');
        return {
          tab: ui.tab,
          src: sub?.dataset.planSource || '',
          reason: sub?.dataset.planReason || '',
          text: sub?.textContent || '',
          tag: tag?.textContent || '',
          detail: det?.textContent || '',
          overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
        };
      })()`)
      assert.equal(workState.tab, 'now')
      assert.equal(workState.overflowX, 0)
      if (mode === 'auto') {
        assert.equal(workState.src, 'auto')
        assert.equal(workState.tag, '')
        assert.ok(workState.text.includes('SuperGrok Heavy'))
        assert.ok(workState.detail.includes('SuperGrok Heavy'))
      } else if (mode === 'unverified') {
        assert.equal(workState.src, 'none')
        assert.equal(workState.reason, 'notReported')
        assert.equal(workState.tag, '')
      } else {
        assert.equal(workState.src, 'custom')
        assert.equal(workState.tag, 'Custom')
        assert.ok(workState.text.includes('Corp Secret Grok Tier'))
      }
      // Switch back to Bots via real keyboard ArrowLeft while focus is on #tab-now
      await p.evalJs(`document.querySelector('#tab-now').focus(); 0`)
      await p.key('ArrowLeft')
      await p.waitFor(`ui.tab === 'map' && !document.querySelector('#mapview').hidden`)
      assert.equal(await p.evalJs(`document.activeElement?.id`), 'tab-map', 'keyboard tab switch keeps focus on active tab')
    }

    // Narrow & Zoom combinations (340px, 360px, 1.5x, 2x) with Grok custom badge + open drawer: zero overflow, zero clipping, zero obstruction
    for (const [w, h, zoom] of [[340, 560, 1], [360, 640, 1], [900, 540, 1.5], [1200, 720, 2]] as const) {
      await p.size(Math.round(w / zoom), Math.round(h / zoom))
      await sleep(140)
      for (const tab of ['now', 'map']) {
        await p.evalJs(`tabTo(${JSON.stringify(tab)}); 0`)
        await sleep(120)
        const m = await p.evalJs(`(() => {
          const u = document.querySelector('#usage'), r = u.getBoundingClientRect();
          const topArea = document.querySelector(${JSON.stringify(tab === 'now' ? '#now' : '#mapview')}).getBoundingClientRect();
          return {
            visible: !u.hidden && r.width > 0 && r.height > 0,
            belowMain: r.top >= topArea.bottom - 1,
            overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            clipped: u.scrollHeight > u.clientHeight + 2
          };
        })()`)
        assert.deepEqual(m, { visible: true, belowMain: true, overflowX: 0, clipped: false }, `${w}x${h} zoom=${zoom} ${tab}`)
      }
    }

    // Focus preservation: typing inside Work question textarea + Escape does NOT close usage selection or steal focus
    await p.size(1200, 820)
    await p.evalJs(`tabTo('now'); 0`)
    await sleep(100)
    await p.evalJs(`(() => {
      const ta = document.createElement('textarea');
      ta.id = 'sim-question-input';
      document.querySelector('#now').prepend(ta);
      ta.focus();
    })()`)
    await p.key('Escape')
    await sleep(60)
    assert.equal(await p.evalJs(`document.activeElement?.id`), 'sim-question-input', 'Escape in textarea must not steal focus to #usage')
  })
)

test('web Chrome view: shared footer renders on Work & Bots without leaking custom freeform Grok plan', skipBrowser, async () => {
  const { bots, snap } = snap33()
  const u = usage33WithGrok(bots, 'custom')
  const web = createWebView()
  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-merge1-web-',
    windowSize: '1200,800',
    extraHandler: async (req, res) => {
      const url = (req.url || '/').split('?')[0]
      if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageHtml); return true }
      if (url === '/api/session') { res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'bc=1; SameSite=Strict; Path=/' }); res.end(JSON.stringify({ csrf: 'tok', usageDetails: false, usageDetailsGen: 1 })); return true }
      if (url === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); res.write(`event: hello\ndata: ${JSON.stringify({ boot: 'b1', live: { mode: 'files', label: 'Live' }, usageDetails: false, usageDetailsGen: 1 })}\n\n`); return true }
      if (url === '/api/request') {
        let body = ''; for await (const chunk of req) body += chunk
        const { name } = JSON.parse(body)
        let out: any = null
        if (name === 'snapshot') out = web.reply('snapshot', snap)
        else if (name === 'status') out = { source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, version: '1.3.0' }
        else if (name === 'usage') out = web.reply('usage', u)
        else if (name === 'plans') out = { plans: {} }
        else if (name === 'messages') out = { changed: false }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); return true
      }
      return false
    }
  })
  try {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
    await c.send('Page.navigate', { url: c.baseUrl + '/' })
    const waitFor = async (expr: string, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await c.evalJs(`!!(${expr})`)) return; throw Error('never: ' + expr) }
    await waitFor(`window.__bcBoot && document.querySelector('#usage [data-uagent="grok"]')`)
    const pt = await c.evalJs(`(() => { const r = document.querySelector('#tab-now').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', buttons: 1, clickCount: 1 })
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
    await waitFor(`!document.querySelector('#now').hidden`)
    await sleep(100)
    const dom = await c.evalJs(`({
      hasCustomLeak: document.body.textContent.includes('Corp Secret Grok Tier'),
      grokSrc: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.dataset.planSource || '',
      grokReason: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.dataset.planReason || '',
      claudeText: document.querySelector('#usage [data-uagent="claude"] .u-ag-cell small')?.textContent || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.deepEqual(dom, { hasCustomLeak: false, grokSrc: 'custom', grokReason: 'notReported', claudeText: 'Team (Max 20x)', overflowX: 0 })
  } finally {
    await c.close()
  }
})
