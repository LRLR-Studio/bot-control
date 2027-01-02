// Selective incremental tests for item 1373 follow-up (plans-follow):
// 1. Account-switch-safe opaque plan binding (Grok loginIdentity A->B->A, multi-account fail-closed,
//    storage read-failure fail-closed, usage='off' cleanup, zero raw identity stored).
// 2. Local UI layout write path (`setLayout` op:'plan', validation, revision/symlink safety, undo,
//    web custom-string suppression, remaining-usage.json invariance).
// 3. Real Chrome mouse & keyboard UI input for Set / Edit / Cancel / Clear in expanded agent details,
//    auto-plan non-override, background redraw typing preservation, read-only web mode, and 11 languages.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAccounts } from './usage-accounts.mjs'
import { createPlanBindings, PLAN_BINDINGS_KEY } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createUsageRunner } from './worker.mjs'
import { edit } from './layout-edit.mjs'
import { createLayoutFile } from './layout-file.mjs'
import { createLayoutSide } from './layout-side.mjs'
import { ACTION_REQUESTS, createWebView, READ_REQUESTS } from './web.mjs'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { VIEW } from './two-projects.ts'

const NOW = Date.parse('2027-01-02T06:00:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })
const skipBrowser = { skip: !hasChrome ? 'no Chrome' : false, timeout: 90000 }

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

test('account-switch opaque binding: Grok A->B->A, multi-account fail-closed, storage failure fail-closed, usage off cleanup', async () => {
  const store = makeStorage()
  const bindings = createPlanBindings({ storage: store })
  await bindings.load()
  assert.equal(bindings.loaded, true)

  let reply: any = {
    claude: { accounts: [{ id: 'cl-a' }], activeAccountId: 'cl-a', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'cx-a' }], activeAccountId: 'cx-a', systemDefault: { hasAuth: false } },
    antigravity: {
      accounts: [{ id: 'agy-1', email: 'one@secret.example' }, { id: 'agy-2', email: 'two@secret.example' }],
      activeAccountId: 'agy-1'
    },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'cl-a' } } },
      codex: { provider: 'codex', status: 'ok', planType: 'pro', updatedAt: NOW - 60000, weekly: win(10), usageMetadata: { readingAccount: { accountId: 'cx-a' } } },
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - 60000, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 15, windowMinutes: 10080, resetsAt: NOW + 5 * DAY }], usageMetadata: { readingAccount: { accountId: 'agy-1' } } },
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(30), usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example', loginIdentity: 'usr-grok-a-secret' } }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)

  const customPlans = { grok: 'SuperGrok Heavy', antigravity: 'AI Ultra' }

  // 1) Multi-account Antigravity with unbound layout.json MUST fail closed!
  let pv = acc.providerViews({ now: NOW, customPlans, planBindings: bindings, askGemini: 'limits' })
  let byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planReason], ['', 'none', 'askGeminiOff'], 'unbound multi-account fails closed')
  // Single-account Grok works & captures in-memory fingerprint
  assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['SuperGrok Heavy', 'custom'])

  // 2) Bind Grok & Antigravity via UI (stores ONLY irreversible 24-hex hashes, zero raw emails/ids/plan text)
  const grokKeyA = acc.planKey('grok')
  const agyKey1 = acc.planKey('antigravity')
  assert.match(grokKeyA, /^[0-9a-f]{24}$/)
  assert.match(agyKey1, /^[0-9a-f]{24}$/)
  await bindings.bind('grok', grokKeyA)
  await bindings.bind('antigravity', agyKey1)
  const savedRaw = JSON.stringify(store.map.get(PLAN_BINDINGS_KEY))
  for (const leak of ['grok-a@secret.example', 'usr-grok-a-secret', 'agy-1', 'one@secret.example', 'SuperGrok Heavy', 'AI Ultra']) {
    assert.ok(!savedRaw.includes(leak), `storage leaked ${leak}`)
  }

  pv = acc.providerViews({ now: NOW, customPlans, planBindings: bindings, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource], ['AI Ultra', 'custom'])
  assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['SuperGrok Heavy', 'custom'])

  // 3) Switch Grok A -> B (no auto plan on B) and Antigravity 1 -> 2: custom plans MUST be withheld!
  reply.rateLimits.grok = { provider: 'grok', status: 'ok', updatedAt: NOW - 30000, weekly: win(5), usageMetadata: { source: 'oauth', authProvenance: 'grok-b@secret.example', loginIdentity: 'usr-grok-b-secret' } }
  reply.antigravity.activeAccountId = 'agy-2'
  reply.rateLimits.antigravity.usageMetadata = { readingAccount: { accountId: 'agy-2' } }
  await acc.refresh(true)

  pv = acc.providerViews({ now: NOW, customPlans, planBindings: bindings, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.grok.plan, byId.grok.planSource, byId.grok.planBy, byId.grok.planReason], ['', 'none', 'layout', 'accountSwitched'])
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planBy, byId.antigravity.planReason], ['', 'none', 'layout', 'accountSwitched'])

  // 4) If Grok B reports a verified automatic plan, verified auto wins even with stale A binding!
  reply.rateLimits.grok.planType = 'SUBSCRIPTION_TIER_FREE'
  await acc.refresh(true)
  pv = acc.providerViews({ now: NOW, customPlans, planBindings: bindings, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.grok.plan, byId.grok.planSource, byId.grok.planReason], ['Free', 'auto', ''])

  // 5) Switch back Grok B -> A (without planType) & Antigravity 2 -> 1: bound custom plans restore cleanly
  reply.rateLimits.grok = { provider: 'grok', status: 'ok', updatedAt: NOW - 10000, weekly: win(30), usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example', loginIdentity: 'usr-grok-a-secret' } }
  reply.antigravity.activeAccountId = 'agy-1'
  reply.rateLimits.antigravity.usageMetadata = { readingAccount: { accountId: 'agy-1' } }
  await acc.refresh(true)
  pv = acc.providerViews({ now: NOW, customPlans, planBindings: bindings, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['SuperGrok Heavy', 'custom'])
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource], ['AI Ultra', 'custom'])

  // 6) Unreadable Orca storage (get->null, keys->[]): fails closed, NEVER applies custom plan!
  const brokenStorage = { async get() { return null }, async set() { throw Error('disk') }, async delete() {}, async keys() { return [] } }
  const brokenBindings = createPlanBindings({ storage: brokenStorage })
  assert.equal(await brokenBindings.load(), false)
  pv = acc.providerViews({ now: NOW, customPlans, planBindings: brokenBindings, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.grok.plan, byId.grok.planSource], ['', 'none'])
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource], ['', 'none'])

  // 7) Turning usage 'off' clears planBindings:v1 from storage
  const runner = createUsageRunner({
    storage: store,
    how: 'limits',
    accounts: acc,
    planBindings: bindings,
    rules: () => ({ apiCredit: null, askGemini: 'limits', remainingFile: false, notes: {}, plans: customPlans }),
    inUse: () => false,
    createUsageImpl: async opts => createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), ...opts })
  })
  await runner.choose('off')
  assert.equal(store.map.has(PLAN_BINDINGS_KEY), false, 'usage off deletes planBindings:v1')
})

test('layout-edit & layout-side op:plan write path, validation, undo, symlink refusal, web suppression, and remaining-usage invariance', async () => {
  // Web write boundary: none of layoutForm/setLayout/undoLayout may ever be in READ_REQUESTS
  for (const name of ['layoutForm', 'setLayout', 'undoLayout']) {
    assert.ok(!READ_REQUESTS.includes(name), `${name} must not be readable on web`)
    assert.ok(ACTION_REQUESTS.includes(name), `${name} must be in ACTION_REQUESTS`)
  }

  // Unit validation in layout-edit.mjs
  const base = { v: 1, web: { on: true, devices: ['my-phone'] }, usage: { askGemini: 'limits', remainingFile: true, notes: { t1: { note: 'keep' } } } }
  const set1 = edit(base, { op: 'plan', provider: 'grok', plan: 'SuperGrok Heavy' })
  assert.equal(set1.why, undefined)
  assert.deepEqual(set1.raw.usage.plans, { grok: 'SuperGrok Heavy' })
  assert.deepEqual(set1.raw.web, base.web, 'preserves web')
  assert.equal(set1.raw.usage.remainingFile, true, 'preserves remainingFile')
  assert.deepEqual(set1.raw.usage.notes, base.usage.notes, 'preserves notes')

  const clr1 = edit(set1.raw, { op: 'plan', provider: 'grok', plan: '' })
  assert.equal(clr1.why, undefined)
  assert.equal(clr1.raw.usage.plans, undefined, 'cleans empty usage.plans')

  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: 'a'.repeat(41) }).why, 'planLong')
  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: 'sam@secret.example' }).why, 'planSecret')
  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: '/Users/sam/key' }).why, 'planSecret')
  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: 'sk-1234567890abcdef' }).why, 'planSecret')
  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: 'unknown' }).why, 'planBad')
  assert.equal(edit(base, { op: 'plan', provider: 'grok', plan: 'Pro\u202eEvil' }).why, 'planBad')
  assert.equal(edit(base, { op: 'plan', provider: 'bad key!', plan: 'Pro' }).why, 'failed')
  const full20 = { v: 1, usage: { plans: Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['p' + i, 'Tier'])) } }
  assert.equal(edit(full20, { op: 'plan', provider: 'grok', plan: 'Pro' }).why, 'planMany')
  assert.equal(edit(full20, { op: 'plan', provider: 'p0', plan: 'Updated' }).why, undefined)

  // End-to-end layout-side + layout-write + usageRunner (works even before bots are loaded, binds account, updates usage immediately, keeps remaining-usage.json identical)
  const dir = mkdtempSync(join(tmpdir(), 'bc-plans-follow-dir-'))
  try {
    const store = makeStorage()
    const file = createLayoutFile({ dir, storage: store, rest: 0 })
    await file.start()
    const handlers: Record<string, any> = {}
    const acc = createAccounts({
      read: async () => ({
        claude: { accounts: [{ id: 'cl-1' }], activeAccountId: 'cl-1', systemDefault: { hasAuth: false } },
        codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
        rateLimits: {
          claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(15), usageMetadata: { readingAccount: { accountId: 'cl-1' } } },
          grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(40), usageMetadata: { source: 'oauth', authProvenance: 'grok-a@secret.example', loginIdentity: 'usr-grok-a' } }
        }
      }),
      clock: () => NOW
    })
    const runner = createUsageRunner({
      storage: store,
      how: 'limits',
      accounts: acc,
      rules: () => file.read().layout.usage,
      inUse: () => false,
      createUsageImpl: async opts => createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), ...opts })
    })
    const beforeUsage = await runner.local(4000, true)
    const beforeRem = buildRemainingUsage(beforeUsage, { now: NOW, version: '1.3.0' })
    assert.deepEqual(beforeUsage.providers.find((p: any) => p.id === 'grok').planSource, 'none')

    createLayoutSide({
      orca: { storage: store, settings: { set: async () => {} } },
      handle: (n: string, fn: any) => { handlers[n] = fn },
      named: async () => '',
      dir,
      file,
      service: () => ({ entries: () => null, relayout: () => ({}) }), // bots not loaded yet!
      changed: async (asked: string, meta: any) => {
        const nowUsage = file.read().layout.usage
        if (meta.op === 'plan' && meta.change?.provider) {
          if (nowUsage.plans?.[meta.change.provider]) await runner.bindPlan(meta.change.provider)
          else await runner.clearPlanBinding(meta.change.provider)
        } else if (meta.op === 'undo') {
          for (const prov of new Set([...Object.keys(meta.prevPlans || {}), ...Object.keys(nowUsage.plans || {})])) {
            if (nowUsage.plans?.[prov]) await runner.bindPlan(prov)
            else await runner.clearPlanBinding(prov)
          }
        }
        if (meta.op === 'plan' || JSON.stringify(nowUsage.plans || {}) !== JSON.stringify(meta.prevPlans || {})) runner.refreshPlans()
      }
    })

    const f0 = await handlers.layoutForm()
    const rSet = await handlers.setLayout({ rev: f0.form.rev, change: { op: 'plan', provider: 'grok', plan: 'SuperGrok Heavy' } })
    assert.equal(rSet.ok, true)
    assert.equal(JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8')).usage.plans.grok, 'SuperGrok Heavy')
    assert.equal(runner.last.providers.find((p: any) => p.id === 'grok').plan, 'SuperGrok Heavy')
    assert.equal(runner.last.providers.find((p: any) => p.id === 'grok').planSource, 'custom')
    assert.deepEqual(buildRemainingUsage(runner.last, { now: NOW, version: '1.3.0' }), beforeRem, 'remaining-usage.json contract unchanged')

    // Stale rev is refused
    const rStale = await handlers.setLayout({ rev: f0.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Stale' } })
    assert.equal(rStale.ok, false)
    assert.equal(rStale.why, 'changed')

    // Web view strips arbitrary custom string from both provider.plan and top-level plans
    const wv = createWebView()
    const webOut = wv.reply('usage', { ...runner.last, plans: { ...runner.last.plans, grok: 'SuperGrok Heavy' } })
    const webGrok = webOut.providers.find((p: any) => p.id === 'grok')
    assert.equal(webGrok.plan, '')
    assert.equal(webGrok.planSource, 'custom')
    assert.equal(webGrok.planBy, 'layout')
    assert.equal(webGrok.planReason, 'notReported')
    assert.equal(webOut.plans.grok, undefined)
    assert.equal(webOut.plans.claude, 'Max 5x')
    assert.ok(!JSON.stringify(webOut).includes('SuperGrok Heavy'))

    // Undo reverts layout.json and clears binding
    const rUndo = await handlers.undoLayout({ rev: rSet.form.rev })
    assert.equal(rUndo.ok, true)
    assert.equal(runner.last.providers.find((p: any) => p.id === 'grok').plan, '')
    assert.equal(runner.last.providers.find((p: any) => p.id === 'grok').planSource, 'none')

    // Symlink layout.json is refused
    const realTarget = join(dir, 'other.json')
    writeFileSync(realTarget, '{"v":1}\n')
    rmSync(join(dir, 'layout.json'))
    symlinkSync(realTarget, join(dir, 'layout.json'))
    const fSym = await handlers.layoutForm()
    assert.equal(fSym.form.state, 'link')
    const rSym = await handlers.setLayout({ rev: '', change: { op: 'plan', provider: 'grok', plan: 'SuperGrok' } })
    assert.equal(rSym.ok, false)
    assert.equal(rSym.why, 'link')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Usage UI: real Chrome mouse & keyboard Set/Edit/Cancel/Clear, auto non-override, web local-only label, and 11 languages', skipBrowser, async () => {
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-plans-follow-ui-', windowSize: '1200,960' })
  try {
    const mkLim = (provider: string, left: number) => ({
      provider, window: 'weekly', label: 'Weekly', minutes: 10080, used: 100 - left, left,
      resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null
    })
    const makeUsage = () => ({
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
      models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
      limits: [], plans: { claude: 'Max 5x' },
      providers: [
        { id: 'claude', name: 'Claude', plan: 'Max 5x', planSource: 'auto', planBy: 'orca', planReason: '', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('claude', 80)], money: null },
        { id: 'grok', name: 'Grok', plan: '', planSource: 'none', planBy: '', planReason: 'notReported', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('grok', 60)], money: null },
        { id: 'kimi', name: 'Kimi', plan: '', planSource: 'none', planBy: 'layout', planReason: 'accountSwitched', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('kimi', 55)], money: null },
        { id: 'codex', name: 'Codex', plan: '', planSource: 'none', planBy: '', planReason: 'accountSwitched', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 2, active: 2 }, running: { chats: 0, workers: 0 }, limits: [mkLim('codex', 50)], money: null }
      ],
      unconnected: [], credit: null, sources: {}, via: 'local'
    })
    const snap = {
      schema: 2, layout: VIEW, at: NOW, bots: [], meta: {}, icons: {},
      flows: [], items: [], workers: [], unlinked: [], home: {}, chats: {}, busy: [], panes: [], warnings: [], asks: []
    }
    const preload = `
      window.T=${NOW};Date.now=()=>window.T;window.__botControlTest=true;window.__errors=[];window.__layoutCalls=[];
      addEventListener('error',e=>window.__errors.push(String(e.message||e)));
      addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason||e)));
      window.__U=${JSON.stringify(makeUsage())};
      window.__REV='rev-1';
      window.__PREFS={language:'en',theme:'dark',motion:'off',clock:'24h',open:'last',usageView:'table',layout:'scatter',groupCircles:'on',projectAreas:'off',allTab:'on',traces:'10h',places:'file',usage:'full',prompts:'off'};
      window.orca={on(){},storage:{async get(k){return k==='prefs:v1'?{v:1,...window.__PREFS}:null},async set(){}},plugin:{on(){},async request(n,input){
        const st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'1.3.0'};
        if(n==='snapshot')return{...${JSON.stringify(snap)},...st};
        if(n==='status')return st;
        if(n==='messages')return{changed:false};
        if(n==='answers')return{rev:0,list:[]};
        if(n==='prefs')return{prefs:{...window.__PREFS},intro:false,known:true,saved:true,web:false,remaining:false};
        if(n==='setPrefs'){Object.assign(window.__PREFS,input||{});return{ok:true,saved:true,prefs:{...window.__PREFS},intro:false,known:true,web:false,remaining:false}}
        if(n==='layoutForm')return{ok:true,form:{state:'ready',rev:window.__REV,undo:'',names:[],photo:false,shared:'',seats:false,more:0,room:180000,own:{},read:{askGemini:'limits',otherComputers:true},projects:[]}};
        if(n==='setLayout'){
          window.__layoutCalls.push(structuredClone(input));
          const c=input?.change;
          if(c?.op==='plan'){
            const txt=String(c.plan||'').trim();
            if(txt&&/@/.test(txt))return{ok:false,why:'planSecret',at:'plan',form:{state:'ready',rev:window.__REV}};
            window.__REV='rev-'+window.__layoutCalls.length;
            const p=window.__U.providers.find(x=>x.id===c.provider);
            if(p){
              if(txt){p.plan=txt;p.planSource='custom';p.planBy='layout';p.planReason='notReported';}
              else{p.plan='';p.planSource='none';p.planBy='';p.planReason='notReported';}
            }
            return{ok:true,form:{state:'ready',rev:window.__REV}};
          }
          return{ok:false,why:'failed',form:{state:'ready',rev:window.__REV}};
        }
        if(n==='usage')return structuredClone(window.__U);
        return{ok:true};
      }}};
    `
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })
    await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
    for (let i = 0; i < 120 && !(await cdp.evalJs(`!!document.querySelector('#usage [data-uagent="grok"]')`)); i++) await sleep(50)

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
      await sleep(70)
    }
    const typeText = async (txt: string) => {
      for (const ch of txt) {
        await cdp.send('Input.dispatchKeyEvent', { type: 'char', text: ch })
      }
      await sleep(40)
    }
    const pressKey = async (key: string, code: string, vk: number) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk })
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk })
      await sleep(80)
    }

    // Expand Claude (auto), Codex (Orca reading switched), Kimi (custom withheld), Grok (unverified)
    await clickEl('[data-uexpand="claude"]')
    await clickEl('[data-uexpand="codex"]')
    await clickEl('[data-uexpand="kimi"]')
    await clickEl('[data-uexpand="grok"]')

    const initial = await cdp.evalJs(`(() => ({
      claudeHasBtn: !!document.querySelector('[data-uexp-body="claude"] [data-uplan-act]'),
      codexHasBtn: !!document.querySelector('[data-uexp-body="codex"] [data-uplan-act]'),
      kimiBtns: [...document.querySelectorAll('[data-uexp-body="kimi"] [data-uplan-act]')].map(e => e.dataset.uplanAct),
      grokBtns: [...document.querySelectorAll('[data-uexp-body="grok"] [data-uplan-act]')].map(e => e.dataset.uplanAct)
    }))()`)
    assert.equal(initial.claudeHasBtn, false, 'auto plan never shows manual editor')
    assert.equal(initial.codexHasBtn, false, 'Orca account mismatch wait never shows manual editor')
    assert.deepEqual(initial.kimiBtns, ['open', 'clear'], 'withheld custom binding allows Set or Clear')
    assert.deepEqual(initial.grokBtns, ['open'], 'unverified Grok allows Set')

    // 1) Click Set custom plan on Grok -> empty Save shows validation error -> secret email rejected -> valid SuperGrok Heavy + Enter saves!
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="save"]')
    const emptyErr = await cdp.evalJs(`document.querySelector('[data-uexp-body="grok"] .u-plan-err')?.textContent`)
    assert.equal(emptyErr, 'Enter a plan name, or use Clear to remove it.')

    await typeText('sam@secret.example')
    await pressKey('Enter', 'Enter', 13)
    const secErr = await cdp.evalJs(`document.querySelector('[data-uexp-body="grok"] .u-plan-err')?.textContent`)
    assert.equal(secErr, 'Do not include an email, path, ID, or key.')

    // Select all and type SuperGrok Heavy, test background redraw keeps focus & value, then press Enter
    await cdp.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.select(); })()`)
    await typeText('SuperGrok Heavy')
    await cdp.evalJs(`drawUsage()`) // simulated live background redraw while typing
    const mid = await cdp.evalJs(`(() => {
      const el = document.querySelector('[data-uplan-in="grok"]');
      return { val: el?.value, focused: document.activeElement === el };
    })()`)
    assert.deepEqual(mid, { val: 'SuperGrok Heavy', focused: true })

    await pressKey('Enter', 'Enter', 13)
    for (let i = 0; i < 40 && !(await cdp.evalJs(`document.querySelector('[data-uagent="grok"] .u-plan-tag')`)); i++) await sleep(40)
    const afterSet = await cdp.evalJs(`(() => ({
      sub: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.textContent,
      tag: document.querySelector('[data-uagent="grok"] .u-plan-tag')?.textContent,
      detail: document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent,
      btns: [...document.querySelectorAll('[data-uexp-body="grok"] [data-uplan-act]')].map(e => e.dataset.uplanAct),
      rowHs: ['claude', 'grok', 'kimi', 'codex'].map(id => Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height))
    }))()`)
    assert.equal(afterSet.tag, 'Custom')
    assert.ok(afterSet.sub.includes('SuperGrok Heavy'))
    assert.equal(afterSet.detail, 'SuperGrok Heavy · Custom (layout.json · not reported by Orca)')
    assert.deepEqual(afterSet.btns, ['open', 'clear'])
    assert.equal(new Set(afterSet.rowHs).size, 1, '0px collapsed row height consistency')

    // 2) Click Edit -> type temp text -> Escape cancels without saving
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await typeText('X')
    await pressKey('Escape', 'Escape', 27)
    const afterEsc = await cdp.evalJs(`({
      editing: !!document.querySelector('[data-uplan-in="grok"]'),
      detail: document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent
    })`)
    assert.equal(afterEsc.editing, false)
    assert.ok(afterEsc.detail.includes('SuperGrok Heavy'))

    // 3) Click Edit -> replace with "SuperGrok" -> click Save
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await cdp.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.select(); })()`)
    await typeText('SuperGrok')
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="save"]')
    for (let i = 0; i < 40 && !(await cdp.evalJs(`document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent.startsWith('SuperGrok ·')`)); i++) await sleep(40)
    assert.equal(await cdp.evalJs(`document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent`), 'SuperGrok · Custom (layout.json · not reported by Orca)')

    // 4) Click Clear -> removes custom plan and returns to unverified
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="clear"]')
    for (let i = 0; i < 40 && await cdp.evalJs(`!!document.querySelector('[data-uagent="grok"] .u-plan-tag')`); i++) await sleep(40)
    const afterClear = await cdp.evalJs(`({
      src: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.dataset.planSource,
      detail: document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent,
      btns: [...document.querySelectorAll('[data-uexp-body="grok"] [data-uplan-act]')].map(e => e.dataset.uplanAct)
    })`)
    assert.equal(afterClear.src, 'none')
    assert.equal(afterClear.detail, 'Unverified (not reported by Orca)')
    assert.deepEqual(afterClear.btns, ['open'])

    // 5) Read-only Web mode: stripped custom plan renders fixed localized text with ZERO editor controls & ZERO arbitrary string
    const webCheck = await cdp.evalJs(`(() => {
      orca.web = { usageDetails: false };
      const g = usageData.providers.find(p => p.id === 'grok');
      g.plan = ''; g.planSource = 'custom'; g.planBy = 'layout'; g.planReason = 'notReported';
      drawUsage();
      const sub = document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.textContent || '';
      const det = document.querySelector('[data-uexp-body="grok"] [data-uplan-detail]')?.textContent || '';
      const btns = document.querySelectorAll('[data-uexp-body="grok"] [data-uplan-act]').length;
      return { sub, det, btns };
    })()`)
    assert.equal(webCheck.sub, 'Custom (local)')
    assert.equal(webCheck.det, 'Custom · shown on this Mac only (not reported by Orca)')
    assert.equal(webCheck.btns, 0)

    // 6) Verify all 11 languages render new local-only and editor strings cleanly without unresolved placeholders
    const tags = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ru', 'tr']
    for (const lang of tags) {
      const r = await cdp.evalJs(`(() => {
        orca.web = false;
        const g = usageData.providers.find(p => p.id === 'grok');
        g.plan = ''; g.planSource = 'none'; g.planBy = ''; g.planReason = 'notReported';
        takePrefs({ ...prefsNow, language: ${JSON.stringify(lang)}, usageView: 'table' });
        drawUsage();
        const setBtn = document.querySelector('[data-uexp-body="grok"] [data-uplan-act="open"]')?.textContent || '';
        const localTxt = I18.t('usage.planCustomLocalDetail', { why: I18.t('usage.planWhy.notReported') });
        return { lang: I18.lang, setBtn, localTxt, bad: !setBtn || /\\{\\w+\\}|undefined/.test(setBtn + localTxt) };
      })()`)
      assert.equal(r.lang, lang)
      assert.equal(r.bad, false, `${lang}: ${JSON.stringify(r)}`)
    }
    assert.deepEqual(await cdp.evalJs('window.__errors'), [])
  } finally {
    await cdp.close()
  }
})
