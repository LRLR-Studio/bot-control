// merge-4 integration tests: merge-3 + plans-follow + accountless edit notice + account-switch-during-edit guard.
// Covers ONLY the new combined interactions:
// 1. Account-less provider (no account cues -> planAccountScoped=false) vs account-scoped provider (Grok),
//    automatic plan recovery, web privacy (zero custom text & zero account info), remaining-usage.json invariance.
// 2. Real Chrome (33 bots, tall shared Usage footer on Work & Bots):
//    - Grok Set -> Edit -> Clear in tall footer
//    - Account-less provider edit notice (`data-uplan-note="no-account-cue"`) & Custom badge (never auto)
//    - Account switch right while editing closes editor (prevents saving Account A label onto Account B)
//    - Automatic plan recovery hides edit buttons and removes Custom badge
//    - Simultaneous Left/Used toggle + Others direct input + live refresh + Escape focus separation
//    - Web Chrome view shows fixed local-only label with zero custom text leak & zero edit buttons
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView, webPage } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T06:30:00Z')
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

test('merge-4 backend: account-less cue flag, auto-plan recovery, merge-1-guard web privacy, and remaining-usage.json invariance', async () => {
  const store = makeStorage()
  const bindings = createPlanBindings({ storage: store })
  await bindings.load()

  let reply: any = {
    claude: { accounts: [{ id: 'c1', email: 'alice@secret.example' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { readingAccount: { accountId: 'c1' } } },
      // Grok WITH account cue (loginIdentity)
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(30), usageMetadata: { source: 'oauth', loginIdentity: 'grok-alice@secret.example', authProvenance: 'grok-alice@secret.example' } },
      // Kimi with ZERO account cues (__single__)
      kimi: { provider: 'kimi', status: 'ok', updatedAt: NOW - 60000, weekly: win(40) }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  await bindings.bind('grok', acc.planKey('grok'))
  await bindings.bind('kimi', acc.planKey('kimi'))

  const customPlans = { grok: 'Corp Secret Grok', kimi: 'Team Secret Kimi' }
  const uNoCustom = createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), accounts: acc, planBindings: bindings, customPlans: () => ({}) }).aggregate({})
  const uWithCustom = createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), accounts: acc, planBindings: bindings, customPlans: () => customPlans }).aggregate({})

  const byId = Object.fromEntries(uWithCustom.providers.map((p: any) => [p.id, p]))
  assert.equal(byId.grok.planAccountScoped, true, 'Grok with loginIdentity is account-scoped')
  assert.equal(byId.kimi.planAccountScoped, false, 'Kimi without any account cues is NOT account-scoped')
  assert.deepEqual([byId.kimi.plan, byId.kimi.planSource], ['Team Secret Kimi', 'custom'], 'account-less custom label stays marked custom, never auto')
  assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['Corp Secret Grok', 'custom'])

  // remaining-usage.json excludes custom labels & account info (byte-identical)
  const rem0 = buildRemainingUsage(uNoCustom, { now: NOW, version: '1.3.0' })
  const rem1 = buildRemainingUsage(uWithCustom, { now: NOW, version: '1.3.0' })
  assert.deepEqual(rem1, rem0)
  for (const s of ['Corp Secret Grok', 'Team Secret Kimi', 'alice@secret.example', 'grok-alice@secret.example']) {
    assert.ok(!JSON.stringify(rem1).includes(s), `remaining-usage leaked ${s}`)
  }

  // Web response excludes custom labels, account info, and internal planAccountScoped flag; blocks spoofed configured & forged sources
  const wv = createWebView()
  const webReply = wv.reply('usage', {
    ...uWithCustom,
    plans: { ...uWithCustom.plans, grok: 'Corp Secret Grok', kimi: 'Team Secret Kimi' },
    providers: [
      ...uWithCustom.providers,
      { id: 'opencode', name: 'OpenCode', plan: 'Spoofed Configured', planSource: 'configured', planBy: 'layout', connected: true, limits: [] },
      { id: 'cursor', name: 'Cursor', plan: 'Forged Plan', planSource: 'forged', planBy: 'layout', connected: true, limits: [] }
    ]
  })
  const webDump = JSON.stringify(webReply)
  for (const s of ['Corp Secret Grok', 'Team Secret Kimi', 'Spoofed Configured', 'Forged Plan', 'alice@secret.example', 'grok-alice@secret.example', 'planAccountScoped']) {
    assert.ok(!webDump.includes(s), `web leaked ${s}`)
  }
  const webGrok = webReply.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([webGrok.plan, webGrok.planSource, webGrok.planBy], ['', 'custom', 'layout'])
  assert.equal(webReply.plans.grok, undefined)
  assert.equal(webReply.plans.kimi, undefined)

  // Automatic plan recovery: when Grok later reports verified planType, auto wins cleanly
  reply.rateLimits.grok.planType = 'SUBSCRIPTION_TIER_SUPERGROK_HEAVY'
  await acc.refresh(true)
  const uAuto = createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), accounts: acc, planBindings: bindings, customPlans: () => customPlans }).aggregate({})
  const grokAuto = uAuto.providers.find((p: any) => p.id === 'grok')
  assert.deepEqual([grokAuto.plan, grokAuto.planSource, grokAuto.planBy, grokAuto.planReason], ['SuperGrok Heavy', 'auto', 'orca', ''])
})

function snap33() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge4-33' }), NOW)
  snap.items = [
    item(bots[0].id, 601, 'needs_you', 'Release merge-4 decision', {
      at: NOW - 2 * HOUR, uid: 'm4-601', eventId: 'evt-m4-601',
      options: [
        { prompt: 'Ship merge-4?', options: ['Yes', 'No'], recommended: 0 },
        { prompt: 'Keep account isolation?', options: ['Yes', 'No'], multi: true }
      ]
    }, 'Ship merge-4?')
  ]
  snap.workers = bots.slice(1, 4).map((b: any, i: number) =>
    [b.id, 610 + i, `Worker ${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-m4-${i + 1}`])
  snap.busy = [bots[1].id]
  return { bots, snap }
}

function tallUsageMerge4(bots: { id: string }[]) {
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const providers = [
    {
      id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '', planAccountScoped: true,
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
      limits: [
        { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 35, left: 65, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 55, left: 45, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '', planAccountScoped: true,
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 1 }, money: null,
      limits: [
        { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 20, left: 80, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Claude and GPT models · 5-hour', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300, used: 50, left: 50, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'grok', name: 'Grok', plan: '', planSource: 'none', planBy: '', planReason: 'notReported', planAccountScoped: true,
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
      limits: [
        { provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'kimi', name: 'Kimi', plan: '', planSource: 'none', planBy: '', planReason: 'notReported', planAccountScoped: false,
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
      limits: [
        { provider: 'kimi', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 25, left: 75, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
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
    plans: { claude: 'Team (Max 20x)', antigravity: 'Ultra' },
    providers,
    unconnected: [],
    credit: null,
    sources: { claude: 2 },
    via: 'local'
  }
}

const layoutPlanStub = `
  { const _orig = orca.plugin.request.bind(orca.plugin);
    window.__rev = 'r1';
    orca.plugin.request = async (n, a, o) => {
      if (n === 'layoutForm') return { ok: true, form: { state: 'ready', rev: window.__rev, undo: '', names: [], photo: false, shared: '', seats: false, more: 0, room: 180000, own: {}, read: { askGemini: 'limits', otherComputers: true }, projects: [] } };
      if (n === 'setLayout' && a?.change?.op === 'plan') {
        __reqs.push([n, a]);
        const txt = String(a.change.plan || '').trim();
        const p = window.__usage.providers.find(x => x.id === a.change.provider);
        if (p) {
          if (txt) { p.plan = txt; p.planSource = 'custom'; p.planBy = 'layout'; p.planReason = 'notReported'; }
          else { p.plan = ''; p.planSource = 'none'; p.planBy = ''; p.planReason = 'notReported'; }
        }
        window.__rev = 'r' + __reqs.length;
        return { ok: true, form: { state: 'ready', rev: window.__rev } };
      }
      return _orig(n, a, o);
    };
  }
`

test('merge-4 Chrome (33 bots): tall footer Grok Set/Edit/Clear, account-less notice, edit-before-switch cancel, auto recovery, Left/Used + Others + Escape focus', skipBrowser, () =>
  withPanel('bc-merge4-33-', clean, async p => {
    const { bots, snap } = snap33()
    const u = tallUsageMerge4(bots)
    await p.boot(snap, { width: 1200, height: 860, all: true, usage: u, script: layoutPlanStub })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="grok"]')`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && document.querySelectorAll('#now .dq .dq-q').length === 2`)

    // 1. Account-less provider (Kimi, planAccountScoped=false) shows clear edit notice; Grok (planAccountScoped=true) does not
    const scrollClick = async (sel: string) => {
      await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }); 0`)
      await sleep(60)
      await p.press(sel, 0, .5, .5)
      await sleep(80)
    }
    await scrollClick('#usage [data-uexpand="kimi"]')
    await scrollClick('#usage [data-uexp-body="kimi"] [data-uplan-act="open"]')
    const kimiNote = await p.evalJs(`document.querySelector('[data-uexp-body="kimi"] [data-uplan-note="no-account-cue"]')?.textContent || ''`)
    assert.ok(kimiNote.includes('cannot be separated per account') && kimiNote.includes('Custom'), kimiNote)
    // Save custom label on Kimi -> stays marked as Custom (never mistaken for auto)
    await p.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="kimi"]'); el.focus(); el.value = 'Kimi Manual Pro'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await p.key('Enter')
    await p.waitFor(`document.querySelector('#usage [data-uagent="kimi"] .u-plan-tag')?.textContent === 'Custom'`)
    assert.equal(await p.evalJs(`document.querySelector('#usage [data-uagent="kimi"] .u-ag-cell small')?.dataset.planSource`), 'custom')

    // 2. Grok Set -> Edit -> Clear in tall shared footer on Work
    await scrollClick('#usage [data-uexpand="grok"]')
    await scrollClick('#usage [data-uexp-body="grok"] [data-uplan-act="open"]')
    assert.equal(await p.evalJs(`!!document.querySelector('[data-uexp-body="grok"] [data-uplan-note="no-account-cue"]')`), false, 'account-scoped Grok does not show account-less warning')
    await p.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.value = 'SuperGrok Heavy'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await p.key('Enter')
    await p.waitFor(`document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent?.includes('SuperGrok Heavy')`)
    assert.equal(await p.evalJs(`document.querySelector('#usage [data-uagent="grok"] .u-plan-tag')?.textContent`), 'Custom')

    // Edit Grok label -> SuperGrok Pro
    await scrollClick('#usage [data-uexp-body="grok"] [data-uplan-act="open"]')
    await p.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.value = 'SuperGrok Pro'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await p.key('Enter')
    await p.waitFor(`document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent?.includes('SuperGrok Pro')`)

    // 3. Simultaneous Left/Used + Others direct input + live refresh + Escape focus separation
    await scrollClick('#usage [data-uexp-body="grok"] [data-uplan-act="open"]') // keep Grok plan editor open
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(60)
    await p.press('#now .dq .opt-other-in', 0, .5, .5)
    await p.evalJs(`(() => { const ta = document.querySelector('#now .dq .opt-other-in'); ta.focus(); ta.value = 'Keep Others Draft'; ta.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    // Toggle Left -> Used in tall Usage footer while Others draft exists
    await scrollClick('#usage [data-umode="used"]')
    await p.waitFor(`prefsNow.usageDisplay === 'used'`)
    // Live usage refresh while Others has draft
    await p.evalJs(`(async()=>{ window.__usage.at += 3000; await loadUsage(true); })()`)
    await sleep(80)
    assert.equal(await p.evalJs(`document.querySelector('#now .dq .opt-other-in')?.value`), 'Keep Others Draft', 'Others draft survived Left/Used toggle + live usage refresh')
    assert.ok(await p.evalJs(`document.querySelector('#usage [data-uagent="claude"] .u-k-l').textContent.includes('35% used')`))

    // Press Escape inside Others textarea -> cancels ONLY Others, does NOT cancel Grok plan editor or steal focus to #usage!
    await p.evalJs(`scrollTo(0, 0); document.querySelector('#now .dq .opt-other-in').focus(); 0`)
    await p.key('Escape')
    await sleep(80)
    const afterOtherEsc = await p.evalJs(`({
      otherVal: document.querySelector('#now .dq .opt-other-in')?.value || '',
      grokEditorStillOpen: !!document.querySelector('[data-uplan-in="grok"]'),
      activeInUsage: !!document.querySelector('#usage')?.contains(document.activeElement)
    })`)
    assert.deepEqual(afterOtherEsc, { otherVal: '', grokEditorStillOpen: true, activeInUsage: false })

    // Press Escape inside Grok plan input -> closes Grok plan editor and returns focus to Grok open button!
    await p.evalJs(`const el = document.querySelector('[data-uplan-in="grok"]'); el.scrollIntoView({ block: 'center' }); el.focus(); 0`)
    await p.key('Escape')
    await sleep(80)
    assert.equal(await p.evalJs(`!!document.querySelector('[data-uplan-in="grok"]')`), false)
    assert.equal(await p.evalJs(`document.activeElement?.dataset?.uplanAct === 'open' && document.activeElement?.dataset?.uplanId === 'grok'`), true)

    // 4. Editing right before account switch -> live refresh reports accountSwitched -> editor closes immediately (cannot bind Acct A draft to Acct B)
    await scrollClick('#usage [data-uexp-body="grok"] [data-uplan-act="open"]')
    await p.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.value = 'Acct A Unsaved'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await p.evalJs(`(async()=>{ const g = window.__usage.providers.find(x => x.id === 'grok'); g.plan = ''; g.planSource = 'none'; g.planBy = 'layout'; g.planReason = 'accountSwitched'; await loadUsage(true); })()`)
    await sleep(100)
    assert.equal(await p.evalJs(`!!document.querySelector('[data-uplan-in="grok"]')`), false, 'account switch while editing immediately closes stale editor')

    // 5. Clear saved custom binding & test automatic plan recovery
    await scrollClick('#usage [data-uexp-body="grok"] [data-uplan-act="clear"]')
    await p.waitFor(`!document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-act="clear"]')`)
    await p.evalJs(`(async()=>{ const g = window.__usage.providers.find(x => x.id === 'grok'); g.plan = 'SuperGrok Heavy'; g.planSource = 'auto'; g.planBy = 'orca'; g.planReason = ''; await loadUsage(true); })()`)
    await sleep(100)
    const autoBack = await p.evalJs(`({
      src: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.dataset.planSource || '',
      hasTag: !!document.querySelector('#usage [data-uagent="grok"] .u-plan-tag'),
      hasEditBtns: !!document.querySelector('#usage [data-uexp-body="grok"] [data-uplan-act]'),
      text: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.deepEqual(autoBack, { src: 'auto', hasTag: false, hasEditBtns: false, text: 'SuperGrok Heavy', overflowX: 0 })
  })
)

test('merge-4 web Chrome: read-only web shows local-only label without leaking custom name or edit buttons', skipBrowser, async () => {
  const { bots, snap } = snap33()
  const u = tallUsageMerge4(bots)
  u.providers[2].plan = 'Corp Secret Grok'
  u.providers[2].planSource = 'custom'
  u.providers[2].planBy = 'layout'
  u.providers[2].planReason = 'notReported'
  const web = createWebView()
  const webUsage = web.reply('usage', u)
  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-merge4-web-',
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
        else if (name === 'usage') out = webUsage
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
    const pt = await c.evalJs(`(() => { const el = document.querySelector('#usage [data-uexpand="grok"]'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`)
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', buttons: 1, clickCount: 1 })
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
    await waitFor(`!!document.querySelector('#usage [data-uexp-body="grok"]')`)
    const dom = await c.evalJs(`({
      hasCustomLeak: document.body.textContent.includes('Corp Secret Grok'),
      grokSub: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent?.trim() || '',
      editBtns: document.querySelectorAll('#usage [data-uplan-act]').length,
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.deepEqual(dom, { hasCustomLeak: false, grokSub: 'Custom (local)', editBtns: 0, overflowX: 0 })
  } finally {
    await c.close()
  }
})
