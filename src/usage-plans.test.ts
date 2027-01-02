// Selective tests for item 1373 (plans): Grok root-cause recovery & fallback, all 15 supported AI
// providers, account switch / stale / auth failure handling, layout validation, remaining-usage.json
// contract invariance, web allow-list & privacy, and real Chrome UI interaction across 11 languages.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createAccounts } from './usage-accounts.mjs'
import { buildProviderViews, KNOWN_PROVIDERS, parseAllProviders } from './usage-agents.mjs'
import { extractGrokOAuthPlan, formatProviderPlan, resolveProviderPlan } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView } from './web.mjs'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { checkLayout } from '../tools/check-layout.mjs'
import { VIEW } from './two-projects.ts'
import './layout.js'

const NOW = Date.parse('2027-01-02T05:00:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })
const SECRETS = ['sam@secret.example', 'acct-1111-secret', 'acct-2222-secret', 'org-9999-secret', 'sk-secret-123456789', '/Users/sam/private/key', 'Secret Corp']
const skipBrowser = { skip: !hasChrome ? 'no Chrome' : false, timeout: 90000 }

test('plan formatting & safe Grok OAuth recovery across all 15 providers without guessing from model, money or usage %', () => {
  // Grok: CLI planType and OAuth subscriptionTier formatting
  assert.equal(formatProviderPlan('grok', 'SUBSCRIPTION_TIER_SUPERGROK_HEAVY'), 'SuperGrok Heavy')
  assert.equal(formatProviderPlan('grok', 'SUBSCRIPTION_TIER_SUPERGROK'), 'SuperGrok')
  assert.equal(formatProviderPlan('grok', 'SUBSCRIPTION_TIER_FREE'), 'Free')
  assert.equal(formatProviderPlan('grok', 'supergrok_heavy'), 'SuperGrok Heavy')
  assert.equal(formatProviderPlan('grok', 'x_premium_plus'), 'X Premium+')
  assert.equal(formatProviderPlan('grok', 'super'), 'Super')
  assert.equal(formatProviderPlan('grok', 'ultra'), 'Ultra')
  assert.equal(formatProviderPlan('grok', 'SUBSCRIPTION_TIER_UNKNOWN'), '')
  assert.equal(formatProviderPlan('grok', 'sam@secret.example'), '')

  // Grok OAuth provenance recovery: recovers strictly allow-listed tier, never leaks identity or arbitrary org text
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)' }
  }), 'SuperGrok Heavy')
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: 'usr_abc123 (SuperGrok)' }
  }), 'SuperGrok')
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example' }
  }), '')
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example (Secret Corp)' }
  }), '')
  assert.equal(extractGrokOAuthPlan({
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example (org-9999-secret)' }
  }), '')
  assert.equal(extractGrokOAuthPlan({
    status: 'error',
    usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)' }
  }), '')

  // Codex: preserves existing slugs and fixes underscore/hyphen tiers (pro_100, pro_200, pro_500, business_premium)
  assert.equal(formatProviderPlan('codex', 'prolite'), 'Pro Lite')
  assert.equal(formatProviderPlan('codex', 'pro_lite'), 'Pro Lite')
  assert.equal(formatProviderPlan('codex', 'pro_100'), 'Pro 100')
  assert.equal(formatProviderPlan('codex', 'pro_200'), 'Pro 200')
  assert.equal(formatProviderPlan('codex', 'business_premium'), 'Business Premium')
  assert.equal(formatProviderPlan('codex', 'unknown'), '')

  // Claude, Copilot, Cursor, Muse, ZCode, Antigravity
  assert.equal(formatProviderPlan('claude', 'default_claude_max_20x'), 'Max 20x')
  assert.equal(formatProviderPlan('claude', 'team_premium'), 'Team Premium')
  assert.equal(formatProviderPlan('copilot', 'individual_pro_plus'), 'Pro+')
  assert.equal(formatProviderPlan('copilot', 'copilot_for_business'), 'Business')
  assert.equal(formatProviderPlan('copilot', 'free_limited_copilot'), 'Free')
  assert.equal(formatProviderPlan('cursor', 'unified_pro'), 'Pro')
  assert.equal(formatProviderPlan('cursor', 'unified_pro_plus'), 'Pro+')
  assert.equal(formatProviderPlan('cursor', 'hobby'), 'Hobby')
  assert.equal(formatProviderPlan('muse', 'power'), 'Power')
  assert.equal(formatProviderPlan('zcode', 'lite'), 'Lite')
  assert.equal(formatProviderPlan('antigravity', 'Google AI Ultra'), 'Ultra')
})

test('all 15 providers: Grok OAuth without subscriptionTier reports unverified reason, custom fallback is clearly marked and never overrides verified auto plans', async () => {
  const rl: Record<string, any> = {
    claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { readingAccount: { accountId: 'acct-1111-secret' } } },
    codex: { provider: 'codex', status: 'ok', planType: 'pro_200', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'acct-2222-secret' } } },
    antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - 60000, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 15, windowMinutes: 10080, resetsAt: NOW + 5 * DAY }] },
    copilot: { provider: 'copilot', status: 'ok', planType: 'Pro+', updatedAt: NOW - 60000, buckets: [{ id: 'premium', name: 'Premium', usedPercent: 25, windowMinutes: 43200, resetsAt: NOW + 10 * DAY }] },
    cursor: { provider: 'cursor', status: 'ok', planType: 'unified_pro_plus', updatedAt: NOW - 60000, monthly: win(30, NOW + 12 * DAY, 43200) },
    muse: { provider: 'muse', status: 'ok', planType: 'power', updatedAt: NOW - 60000, weekly: win(12) },
    zcode: { provider: 'zcode', status: 'ok', planType: 'max', updatedAt: NOW - 60000, weekly: win(8) },
    // Live-like Grok OAuth without subscriptionTier (neither planType nor parenthesized tier)
    grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(40), usageMetadata: { source: 'oauth', authProvenance: 'sam@secret.example', loginIdentity: 'sam@secret.example' } },
    // Providers Orca 1.4.329 returns without planType
    gemini: { provider: 'gemini', status: 'ok', updatedAt: NOW - 60000, buckets: [{ id: 'pro', name: 'Pro', usedPercent: 50, windowMinutes: 1440, resetsAt: NOW + 12 * HOUR }] },
    kimi: { provider: 'kimi', status: 'ok', updatedAt: NOW - 60000, weekly: win(35) },
    minimax: { provider: 'minimax', status: 'ok', updatedAt: NOW - 60000, weekly: win(22) },
    mistralVibe: { provider: 'mistral-vibe', status: 'ok', updatedAt: NOW - 60000, monthly: win(18, NOW + 15 * DAY, 43200) },
    opencodeGo: { provider: 'opencode-go', status: 'ok', updatedAt: NOW - 60000, weekly: win(44) },
    deepseek: { provider: 'deepseek', status: 'ok', updatedAt: NOW - 60000, prepaidBalance: { available: true, entries: [{ currencyCode: 'USD', total: 25 }] } }
  }
  const reply: any = {
    claude: { accounts: [{ id: 'acct-1111-secret', email: 'sam@secret.example', organizationUuid: 'org-9999-secret', home: '/homes/c' }], activeAccountId: 'acct-1111-secret', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'acct-2222-secret', email: 'sam@secret.example' }], activeAccountId: 'acct-2222-secret', systemDefault: { hasAuth: false } },
    antigravity: { accounts: [{ id: 'acct-agy', email: 'sam@secret.example' }], activeAccountId: 'acct-agy' },
    opencode: { accounts: [], activeAccountId: null },
    rateLimits: rl
  }
  const claudeJson = JSON.stringify({ oauthAccount: { organizationUuid: 'org-9999-secret', planDisplayName: 'Team', organizationRateLimitTier: 'default_claude_max_5x' } })
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW, readText: () => claudeJson })
  await acc.refresh(true)

  // 1) Without custom fallback labels
  const u0 = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    credit: () => ({ monthlyUsd: 50, since: NOW - 5 * DAY }),
    askGemini: () => 'limits',
    customPlans: () => ({})
  })
  const agg0 = u0.aggregate({})
  const byId0 = Object.fromEntries(agg0.providers.map((p: any) => [p.id, p]))
  assert.equal(agg0.providers.length, 14) // 14 rateLimit providers (opencode needs credit/tokens)
  assert.deepEqual([byId0.claude.plan, byId0.claude.planSource, byId0.claude.planBy], ['Team (Max 5x)', 'auto', 'claudeConfig'])
  assert.deepEqual([byId0.codex.plan, byId0.codex.planSource, byId0.codex.planBy], ['Pro 200', 'auto', 'orca'])
  assert.deepEqual([byId0.copilot.plan, byId0.copilot.planSource], ['Pro+', 'auto'])
  assert.deepEqual([byId0.cursor.plan, byId0.cursor.planSource], ['Pro+', 'auto'])
  assert.deepEqual([byId0.muse.plan, byId0.muse.planSource], ['Power', 'auto'])
  assert.deepEqual([byId0.zcode.plan, byId0.zcode.planSource], ['Max', 'auto'])
  assert.deepEqual([byId0.antigravity.plan, byId0.antigravity.planSource, byId0.antigravity.planReason], ['', 'none', 'askGeminiOff'])
  assert.deepEqual([byId0.grok.plan, byId0.grok.planSource, byId0.grok.planReason], ['', 'none', 'notReported'])
  assert.deepEqual([byId0.deepseek.plan, byId0.deepseek.planSource, byId0.deepseek.planReason], ['', 'none', 'noPlanTier'])
  for (const id of ['gemini', 'kimi', 'minimax', 'mistralVibe', 'opencodeGo']) {
    assert.deepEqual([byId0[id].plan, byId0[id].planSource, byId0[id].planReason], ['', 'none', 'notReported'], id)
  }

  // 2) With custom fallback labels in layout.json: applies ONLY where auto is unavailable; NEVER overrides verified Claude/Codex!
  const customMap = { grok: 'SuperGrok Heavy', claude: 'Wrong Manual', codex: 'Wrong Manual', antigravity: 'Google AI Ultra' }
  const u1 = createUsage({
    roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    askGemini: () => 'limits',
    customPlans: () => customMap
  })
  const agg1 = u1.aggregate({})
  const byId1 = Object.fromEntries(agg1.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId1.claude.plan, byId1.claude.planSource], ['Team (Max 5x)', 'auto'], 'auto wins over custom')
  assert.deepEqual([byId1.codex.plan, byId1.codex.planSource], ['Pro 200', 'auto'], 'auto wins over custom')
  assert.deepEqual([byId1.grok.plan, byId1.grok.planSource, byId1.grok.planBy, byId1.grok.planReason], ['SuperGrok Heavy', 'custom', 'layout', 'notReported'])
  assert.deepEqual([byId1.antigravity.plan, byId1.antigravity.planSource, byId1.antigravity.planBy, byId1.antigravity.planReason], ['Google AI Ultra', 'custom', 'layout', 'askGeminiOff'])

  // 3) remaining-usage.json contract is byte-for-byte identical with or without customPlans (custom labels NEVER leak into remaining-usage.json or agg.plans)
  assert.equal(agg1.plans.grok, undefined, 'custom plan never enters verified agg.plans')
  assert.equal(agg1.plans.antigravity, undefined)
  assert.deepEqual(buildRemainingUsage(agg1, { now: NOW, version: '1.3.0' }), buildRemainingUsage(agg0, { now: NOW, version: '1.3.0' }))

  // 4) Zero secrets anywhere in providers, plans, or web reply
  const wv = createWebView()
  const webReply = wv.reply('usage', agg1)
  for (const s of SECRETS) {
    assert.ok(!JSON.stringify(agg1).includes(s), `agg1 leaked ${s}`)
    assert.ok(!JSON.stringify(webReply).includes(s), `web leaked ${s}`)
  }
  const webGrok = webReply.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([webGrok.plan, webGrok.planSource, webGrok.planBy, webGrok.planReason], ['', 'custom', 'layout', 'notReported'])
  assert.ok(!JSON.stringify(webReply).includes('SuperGrok Heavy'), 'custom plan string must not leave to web')
})

test('account switch, stale reading, auth failure, and read failure never show stale or custom plans', async () => {
  const custom = { claude: 'Manual Claude', codex: 'Manual Codex', grok: 'SuperGrok Heavy', kimi: 'Manual Kimi' }
  let reply: any = {
    claude: { accounts: [{ id: 'acc-a' }, { id: 'acc-b' }], activeAccountId: 'acc-a', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'cx-a' }, { id: 'cx-b' }], activeAccountId: 'cx-a', systemDefault: { hasAuth: false } },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'acc-a' } } },
      codex: { provider: 'codex', status: 'ok', planType: 'pro', updatedAt: NOW - 15 * HOUR, weekly: win(10, NOW - HOUR), usageMetadata: { readingAccount: { accountId: 'cx-a' } } }, // stale (>12h & past reset)
      grok: { provider: 'grok', status: 'error', updatedAt: NOW - 60000, error: 'Grok sign-in expired (401)', usageMetadata: { failureKind: 'auth_expired', source: 'oauth', authProvenance: 'sam@secret.example (SUBSCRIPTION_TIER_SUPERGROK_HEAVY)' } },
      grokAuthConfigured: true,
      kimi: { provider: 'kimi', status: 'fetching', updatedAt: 0 }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)

  // Switch Claude account while reading still belongs to acc-a
  reply.claude.activeAccountId = 'acc-b'
  await acc.refresh(true)
  const pv = acc.providerViews({ now: NOW, customPlans: custom })
  const byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))

  assert.deepEqual([byId.claude.plan, byId.claude.planSource, byId.claude.planReason], ['', 'none', 'accountSwitched'])
  assert.deepEqual([byId.codex.plan, byId.codex.planSource, byId.codex.planReason], ['', 'none', 'stale'])
  assert.deepEqual([byId.grok.plan, byId.grok.planSource, byId.grok.planReason], ['', 'none', 'authFailed'])
  assert.ok(!JSON.stringify(pv).includes('sam@secret.example'))

  // Account list read fails altogether -> readFailed, no plan shown
  const failAcc = createAccounts({ read: async () => { throw new Error('offline') }, clock: () => NOW })
  await failAcc.refresh(true)
  const failInfo = resolveProviderPlan({ id: 'grok', autoPlan: 'SuperGrok', customPlan: 'SuperGrok Heavy', accountsOk: false })
  assert.deepEqual(failInfo, { plan: '', planSource: 'none', planBy: '', planReason: 'readFailed' })
})

test('layout.json usage.plans validation, checkLayout sync, and web allow-list sanitization', () => {
  const ok = checkLayout({ usage: { plans: { grok: 'SuperGrok Heavy', kimi: 'Pro' } } })
  assert.equal(ok.ok, true, JSON.stringify(ok.issues))
  assert.deepEqual(ok.effective.usage.plans, { grok: 'SuperGrok Heavy', kimi: 'Pro' })

  // Rejects secrets/emails/paths/oversized/control chars/invalid provider keys
  for (const badPlans of [
    { grok: 'sam@secret.example' },
    { grok: '/Users/sam/key' },
    { grok: 'sk-1234567890abcdef' },
    { grok: 'a'.repeat(41) },
    { grok: 'Pro\nInjected' },
    { 'bad key!': 'Pro' },
    { grok: '' }
  ]) {
    const r = checkLayout({ usage: { plans: badPlans } })
    assert.equal(r.ok, false, JSON.stringify(badPlans))
  }

  // Web allow-list drops forged enum values & strips secrets in plan field
  const wv = createWebView()
  const out = wv.reply('usage', {
    at: NOW,
    providers: [{
      id: 'grok', name: 'Grok',
      plan: 'SuperGrok sam@secret.example',
      planSource: 'forged', planBy: 'forged', planReason: 'forged',
      authProvenance: 'sam@secret.example (SuperGrok)',
      connected: true, limits: []
    }]
  })
  const p = out.providers[0]
  assert.equal(p.plan, '')
  assert.equal(p.planSource, undefined)
  assert.equal(p.planBy, undefined)
  assert.equal(p.planReason, undefined)
  assert.equal((p as any).authProvenance, undefined)
  assert.ok(!JSON.stringify(out).includes('sam@secret.example'))
})

test('Usage UI: real Chrome input verifies auto vs custom vs unverified plan rendering, XSS safety, 0px row stability, and 11 languages', skipBrowser, async () => {
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-plans-ui-', windowSize: '1200,960' })
  try {
    const mkLim = (provider: string, left: number, stale = false) => ({
      provider, window: 'weekly', label: 'Weekly', minutes: 10080, used: 100 - left, left,
      resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale, source: 'orca', pace: null
    })
    const usage = {
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
      models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
      limits: [], plans: { claude: 'Team (Max 5x)', grok: 'SuperGrok Heavy' },
      providers: [
        { id: 'claude', name: 'Claude', plan: 'Team (Max 5x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('claude', 80)], money: null },
        { id: 'grok', name: 'Grok', plan: 'SuperGrok Heavy', planSource: 'custom', planBy: 'layout', planReason: 'notReported', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('grok', 60)], money: null },
        { id: 'antigravity', name: 'Antigravity', plan: '', planSource: 'none', planBy: '', planReason: 'askGeminiOff', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('antigravity', 70)], money: null },
        { id: 'kimi', name: 'Kimi', plan: '<img src=x onerror=window.__xss=1>', planSource: 'custom', planBy: 'layout', planReason: 'notReported', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('kimi', 50)], money: null },
        { id: 'deepseek', name: 'DeepSeek', plan: '', planSource: 'none', planBy: '', planReason: 'noPlanTier', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [], money: { kind: 'balance', remaining: 15, currency: 'USD', estimate: false, label: 'Prepaid balance' } }
      ],
      unconnected: [], credit: null, sources: {}, via: 'local'
    }
    const snap = {
      schema: 2, layout: VIEW, at: NOW, bots: [], meta: {}, icons: {},
      flows: [], items: [], workers: [], unlinked: [], home: {}, chats: {}, busy: [], panes: [], warnings: [], asks: []
    }
    const preload = `
      window.T=${NOW};Date.now=()=>window.T;window.__botControlTest=true;window.__errors=[];window.__xss=0;
      addEventListener('error',e=>window.__errors.push(String(e.message||e)));
      addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason||e)));
      window.__U=${JSON.stringify(usage)};
      window.__PREFS={language:'en',theme:'dark',motion:'off',clock:'24h',open:'last',usageView:'table',layout:'scatter',groupCircles:'on',projectAreas:'off',allTab:'on',traces:'10h',places:'file',usage:'full',prompts:'off'};
      window.orca={on(){},storage:{async get(k){return k==='prefs:v1'?{v:1,...window.__PREFS}:null},async set(){}},plugin:{on(){},async request(n,input){
        const st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'1.3.0'};
        if(n==='snapshot')return{...${JSON.stringify(snap)},...st};
        if(n==='status')return st;
        if(n==='messages')return{changed:false};
        if(n==='answers')return{rev:0,list:[]};
        if(n==='prefs')return{prefs:{...window.__PREFS},intro:false,known:true,saved:true,web:false,remaining:false};
        if(n==='setPrefs'){Object.assign(window.__PREFS,input||{});return{ok:true,saved:true,prefs:{...window.__PREFS},intro:false,known:true,web:false,remaining:false}}
        if(n==='usage')return structuredClone(window.__U);
        return{ok:true};
      }}};
    `
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })
    await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
    for (let i = 0; i < 120 && !(await cdp.evalJs(`!!document.querySelector('#usage [data-uagent="grok"]')`)); i++) await sleep(50)

    // Real mouse click on Grok row to open expanded details drawer
    const clickEl = async (sel: string) => {
      const pt = await cdp.evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`)
      assert.ok(pt, 'missing element ' + sel)
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
      await sleep(60)
    }

    // Check 0px row-height consistency under matching row structures at 1200px & 340px:
    // 1) Standard rows without .u-k-gpt (claude auto, grok custom, kimi custom+XSS, deepseek unverified) share identical row height.
    // 2) All 5 rows (including antigravity) share identical .u-ag-cell height (plan line never changes cell height).
    // 3) Antigravity visibly renders .u-k-gpt without clipping and keeps 0px row-height stability across unverified/custom/auto plan states.
    const agyPlanStates = [
      { label: 'unverified', plan: '', planSource: 'none', planBy: '', planReason: 'askGeminiOff' },
      { label: 'custom', plan: 'Google AI Ultra', planSource: 'custom', planBy: 'layout', planReason: 'askGeminiOff' },
      { label: 'auto', plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '' },
      { label: 'restored', plan: '', planSource: 'none', planBy: '', planReason: 'askGeminiOff' }
    ]
    for (const width of [1200, 340]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false })
      await sleep(60)
      const heights = await cdp.evalJs(`(() => {
        const stdIds = ['claude', 'grok', 'kimi', 'deepseek'];
        const allIds = ['claude', 'grok', 'antigravity', 'kimi', 'deepseek'];
        const stdHs = stdIds.map(id => Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height));
        const stdHasGpt = stdIds.map(id => !!document.querySelector('[data-uagent="' + id + '"] .u-k-gpt'));
        const agCellHs = allIds.map(id => Math.round(document.querySelector('[data-uagent="' + id + '"] .u-ag-cell').getBoundingClientRect().height));
        const agyRow = document.querySelector('[data-uagent="antigravity"] > .u-r');
        const agyGpt = agyRow?.querySelector('.u-k-gpt');
        return {
          stdHs,
          stdHasGpt,
          agCellHs,
          agyH: Math.round(agyRow.getBoundingClientRect().height),
          agyGptKind: agyGpt?.dataset.ugpt || '',
          agyGptH: agyGpt ? Math.round(agyGpt.getBoundingClientRect().height) : 0,
          agyClipped: agyGpt ? agyGpt.scrollHeight > agyGpt.clientHeight + 1 : true,
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      })()`)
      assert.equal(heights.overflow, false, `no horizontal overflow at ${width}`)
      assert.deepEqual(heights.stdHasGpt, [false, false, false, false], `standard rows have no .u-k-gpt at ${width}`)
      assert.equal(new Set(heights.stdHs).size, 1, `identical standard row height across auto/custom/unverified at ${width}: ${JSON.stringify(heights.stdHs)}`)
      assert.equal(new Set(heights.agCellHs).size, 1, `identical .u-ag-cell height across all 5 rows at ${width}: ${JSON.stringify(heights.agCellHs)}`)
      assert.equal(heights.agyGptKind, 'none', `antigravity renders .u-k-gpt at ${width}`)
      assert.ok(heights.agyGptH > 0 && heights.agyH > heights.stdHs[0], `antigravity row includes unclipped .u-k-gpt at ${width}`)
      assert.equal(heights.agyClipped, false, `.u-k-gpt is not clipped at ${width}`)

      const agyPlanHs: number[] = []
      for (const st of agyPlanStates) {
        const res = await cdp.evalJs(`(async () => {
          const ag = window.__U.providers.find(p => p.id === 'antigravity');
          Object.assign(ag, ${JSON.stringify({ plan: st.plan, planSource: st.planSource, planBy: st.planBy, planReason: st.planReason })});
          await loadUsage(true);
          const row = document.querySelector('[data-uagent="antigravity"] > .u-r');
          const gpt = row?.querySelector('.u-k-gpt');
          return {
            h: Math.round(row.getBoundingClientRect().height),
            gptH: gpt ? Math.round(gpt.getBoundingClientRect().height) : 0,
            src: row?.querySelector('.u-ag-cell small')?.dataset.planSource || '',
            overflow: document.documentElement.scrollWidth > innerWidth
          };
        })()`)
        assert.equal(res.src, st.planSource, `antigravity planSource=${st.planSource} at ${width} (${st.label})`)
        assert.equal(res.overflow, false, `no overflow for antigravity ${st.label} at ${width}`)
        assert.ok(res.gptH > 0, `.u-k-gpt stays visible for antigravity ${st.label} at ${width}`)
        agyPlanHs.push(res.h)
      }
      assert.equal(new Set(agyPlanHs).size, 1, `identical antigravity row height across unverified/custom/auto with .u-k-gpt at ${width}: ${JSON.stringify(agyPlanHs)}`)
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1100, deviceScaleFactor: 1, mobile: false })
    await sleep(60)

    // Expand Grok, Antigravity, Claude with real mouse clicks and verify distinct details + XSS escaping
    await clickEl('[data-uexpand="grok"]')
    await clickEl('[data-uexpand="antigravity"]')
    await clickEl('[data-uexpand="claude"]')

    const tableCheck = await cdp.evalJs(`(() => ({
      xss: window.__xss,
      kimiText: document.querySelector('[data-uagent="kimi"] .u-ag-cell small')?.textContent,
      kimiImg: !!document.querySelector('[data-uagent="kimi"] img'),
      grokSrc: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.dataset.planSource,
      grokTag: document.querySelector('[data-uagent="grok"] .u-plan-tag')?.textContent,
      grokDetail: document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent,
      agySrc: document.querySelector('[data-uagent="antigravity"] .u-ag-cell small')?.dataset.planSource,
      agyReason: document.querySelector('[data-uagent="antigravity"] .u-ag-cell small')?.dataset.planReason,
      agyDetail: document.querySelector('[data-uexp-body="antigravity"] [data-uplan-detail]')?.textContent,
      claudeDetail: document.querySelector('[data-uexp-body="claude"] [data-uplan-detail]')?.textContent,
      errors: window.__errors
    }))()`)
    assert.equal(tableCheck.xss, 0)
    assert.equal(tableCheck.kimiImg, false)
    assert.ok(tableCheck.kimiText.includes('<img src=x onerror=window.__xss=1>'))
    assert.equal(tableCheck.grokSrc, 'custom')
    assert.equal(tableCheck.grokTag, 'Custom')
    assert.equal(tableCheck.grokDetail, 'SuperGrok Heavy · Custom (layout.json · not reported by Orca)')
    assert.equal(tableCheck.agySrc, 'none')
    assert.equal(tableCheck.agyReason, 'askGeminiOff')
    assert.equal(tableCheck.agyDetail, 'Unverified (plan check is off (usage.askGemini))')
    assert.equal(tableCheck.claudeDetail, 'Team (Max 5x) · from Orca & Claude config')
    assert.deepEqual(tableCheck.errors, [])

    // Real keyboard switch from Table to Timeline via radio group ArrowRight
    await clickEl('[data-uview="table"]')
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
    await sleep(80)
    const tlCheck = await cdp.evalJs(`(() => ({
      view: document.querySelector('[data-uview-panel]')?.dataset.uviewPanel,
      grokTileSrc: document.querySelector('.u-tile[data-uexpand="grok"] .u-tile-s')?.dataset.planSource,
      grokTileTag: document.querySelector('.u-tile[data-uexpand="grok"] .u-plan-tag')?.textContent,
      agyTileSrc: document.querySelector('.u-tile[data-uexpand="antigravity"] .u-tile-s')?.dataset.planSource,
      grokDrawerHd: document.querySelector('[data-uexp-body="grok"] .u-dt-hd')?.textContent
    }))()`)
    assert.equal(tlCheck.view, 'timeline')
    assert.equal(tlCheck.grokTileSrc, 'custom')
    assert.equal(tlCheck.grokTileTag, 'Custom')
    assert.equal(tlCheck.agyTileSrc, 'none')
    assert.ok(tlCheck.grokDrawerHd.includes('SuperGrok Heavy'))
    assert.ok(tlCheck.grokDrawerHd.includes('Custom'))

    // Verify all 11 languages render cleanly with zero unresolved placeholders or JS errors
    const tags = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ru', 'tr']
    for (const lang of tags) {
      const r = await cdp.evalJs(`(() => {
        takePrefs({ ...prefsNow, language: ${JSON.stringify(lang)}, usageView: 'table' });
        const grok = document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent || '';
        const agy = document.querySelector('[data-uexp-body="antigravity"] [data-uplan-detail]')?.textContent || '';
        const cl = document.querySelector('[data-uexp-body="claude"] [data-uplan-detail]')?.textContent || '';
        return { lang: I18.lang, grok, agy, cl, bad: /\\{\\w+\\}|undefined/.test(grok + agy + cl) };
      })()`)
      assert.equal(r.lang, lang)
      assert.equal(r.bad, false, `${lang}: ${JSON.stringify(r)}`)
      assert.ok(r.grok.includes('SuperGrok Heavy'), lang)
    }
    assert.deepEqual(await cdp.evalJs('window.__errors'), [])
  } finally {
    await cdp.close()
  }
})
