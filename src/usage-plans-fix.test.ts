// Selective tests for item 1373 plans-fix (M4-1a, M4-1b, M4-2, M4-3 counterexamples & normal controls).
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
import { createPlanLayoutHooks, createUsageRunner } from './worker.mjs'
import { createLayoutFile } from './layout-file.mjs'
import { createLayoutSide } from './layout-side.mjs'
import { createWebView } from './web.mjs'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { VIEW } from './two-projects.ts'

const NOW = Date.parse('2027-01-02T06:30:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })
const skipBrowser = { skip: !hasChrome ? 'no Chrome' : false, timeout: 90000 }

function makeStorage(seed: Record<string, any> = { 'prefs:v1': { v: 1 } }) {
  const m = new Map<string, any>(Object.entries(seed))
  let failSet = false, failGet = false
  return {
    map: m,
    setFail(opts: { set?: boolean; get?: boolean }) {
      if (opts.set !== undefined) failSet = opts.set
      if (opts.get !== undefined) failGet = opts.get
    },
    async get(k: string) { return failGet ? null : (m.has(k) ? structuredClone(m.get(k)) : null) },
    async set(k: string, v: any) { if (failSet) throw Error('storage write failed'); m.set(k, structuredClone(v)) },
    async delete(k: string) { if (failSet) throw Error('storage delete failed'); m.delete(k) },
    async keys() { return failGet ? [] : [...m.keys()] }
  }
}

async function makeHarness(getReply: () => any, store = makeStorage()) {
  const dir = mkdtempSync(join(tmpdir(), 'bc-plans-fix-h-'))
  const file = createLayoutFile({ dir, storage: store, rest: 0 })
  await file.start()
  const acc = createAccounts({ read: async () => structuredClone(getReply()), clock: () => NOW })
  const bindings = createPlanBindings({ storage: store })
  const runner = createUsageRunner({
    storage: store,
    how: 'limits',
    accounts: acc,
    planBindings: bindings,
    rules: () => file.read().layout.usage,
    inUse: () => false,
    createUsageImpl: async opts => createUsage({ roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}), ...opts })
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
  return { dir, file, acc, bindings, runner, handlers, store, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

test('M4-1a backend: target verification blocks cross-account Save/Clear/Undo and multi-window races while allowing same-account edit', async () => {
  let reply: any = {
    claude: { accounts: [{ id: 'cl-1' }], activeAccountId: 'cl-1', systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    grok: { accounts: [{ id: 'g-1', email: 'alice@secret.example' }, { id: 'g-2', email: 'bob@secret.example' }], activeAccountId: 'g-1' },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, weekly: win(15), usageMetadata: { readingAccount: { accountId: 'cl-1' } } },
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(30), usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g-1' }, loginIdentity: 'alice@secret.example', authProvenance: 'alice@secret.example' } }
    }
  }
  const h = await makeHarness(() => reply)
  try {
    const beforeRem = buildRemainingUsage(h.runner.last, { now: NOW, version: '1.3.0' })
    const grokA = h.runner.last.providers.find((p: any) => p.id === 'grok')
    assert.match(grokA.planTarget, /^pt-[0-9a-f]{16}$/)
    assert.equal(grokA.planBindable, true)
    assert.equal(grokA.planAccountScoped, true)
    const targetA = grokA.planTarget
    const keyA = h.acc.planKey('grok')

    // Normal control: same-account Save succeeds & privacy holds
    const f0 = await h.handlers.layoutForm()
    const rSaveA = await h.handlers.setLayout({ rev: f0.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Alice SuperGrok', target: targetA } })
    assert.equal(rSaveA.ok, true)
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'Alice SuperGrok')
    assert.equal(h.bindings.boundKey('grok'), keyA)
    assert.deepEqual(buildRemainingUsage(h.runner.last, { now: NOW, version: '1.3.0' }), beforeRem)

    // Web view strips custom text, planTarget, planBindable, planAccountScoped
    const webOut = createWebView().reply('usage', h.runner.last)
    const webDump = JSON.stringify(webOut)
    for (const s of ['Alice SuperGrok', targetA, keyA, 'planTarget', 'planBindable', 'planAccountScoped', 'alice@secret.example']) {
      assert.ok(!webDump.includes(s), `web leaked ${s}`)
    }

    // Counterexample 1: switch A -> B while editor on A submits delayed Save with targetA
    reply.grok.activeAccountId = 'g-2'
    reply.rateLimits.grok.usageMetadata = { source: 'oauth', readingAccount: { accountId: 'g-2' }, loginIdentity: 'bob@secret.example', authProvenance: 'bob@secret.example' }
    await h.acc.refresh(true)
    h.runner.refreshPlans()
    const grokB = h.runner.last.providers.find((p: any) => p.id === 'grok')
    const targetB = grokB.planTarget
    const keyB = h.acc.planKey('grok')
    assert.notEqual(targetB, targetA)
    assert.deepEqual([grokB.plan, grokB.planSource, grokB.planReason], ['', 'none', 'accountSwitched'])

    const f1 = await h.handlers.layoutForm()
    const rLateA = await h.handlers.setLayout({ rev: f1.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Alice Late Draft', target: targetA } })
    assert.equal(rLateA.ok, false)
    assert.equal(rLateA.why, 'planSwitched')
    assert.equal(JSON.parse(readFileSync(join(h.dir, 'layout.json'), 'utf8')).usage.plans.grok, 'Alice SuperGrok')
    assert.equal(h.bindings.boundKey('grok'), keyA, 'binding stays on A')
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, '', 'B does not inherit Alice draft')

    // Counterexample 2: B saves its own label; stale Window 1 on A tries delayed Clear with targetA
    const rSaveB = await h.handlers.setLayout({ rev: f1.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Bob Heavy', target: targetB } })
    assert.equal(rSaveB.ok, true)
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'Bob Heavy')
    assert.equal(h.bindings.boundKey('grok'), keyB)

    const f2 = await h.handlers.layoutForm()
    const rStaleClearA = await h.handlers.setLayout({ rev: f2.form.rev, change: { op: 'plan', provider: 'grok', plan: '', target: targetA } })
    assert.equal(rStaleClearA.ok, false)
    assert.equal(rStaleClearA.why, 'planSwitched')
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'Bob Heavy', 'Bob plan preserved')

    // Counterexample 3: Undo after A -> B switch restores A's binding (NOT B's!)
    reply.grok.activeAccountId = 'g-1'
    reply.rateLimits.grok.usageMetadata = { source: 'oauth', readingAccount: { accountId: 'g-1' }, loginIdentity: 'alice@secret.example', authProvenance: 'alice@secret.example' }
    await h.acc.refresh(true)
    h.runner.refreshPlans()
    const f3 = await h.handlers.layoutForm()
    const rSetA2 = await h.handlers.setLayout({ rev: f3.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Alice Only', target: targetA } })
    assert.equal(rSetA2.ok, true)
    const rClrA = await h.handlers.setLayout({ rev: rSetA2.form.rev, change: { op: 'plan', provider: 'grok', plan: '', target: targetA } })
    assert.equal(rClrA.ok, true)
    assert.equal(h.bindings.boundKey('grok'), '')

    // Now switch to B and undo the Clear from A
    reply.grok.activeAccountId = 'g-2'
    reply.rateLimits.grok.usageMetadata = { source: 'oauth', readingAccount: { accountId: 'g-2' }, loginIdentity: 'bob@secret.example', authProvenance: 'bob@secret.example' }
    await h.acc.refresh(true)
    h.runner.refreshPlans()
    const rUndoOnB = await h.handlers.undoLayout({ rev: rClrA.form.rev })
    assert.equal(rUndoOnB.ok, true)
    assert.equal(h.bindings.boundKey('grok'), keyA, 'Undo restored Account A binding, NOT B')
    const afterUndoB = h.runner.last.providers.find((p: any) => p.id === 'grok')
    assert.deepEqual([afterUndoB.plan, afterUndoB.planSource, afterUndoB.planReason], ['', 'none', 'accountSwitched'])

    // Counterexample 4: verified auto plan refuses manual override (planAuto)
    reply.rateLimits.grok.planType = 'SUBSCRIPTION_TIER_FREE'
    await h.acc.refresh(true)
    h.runner.refreshPlans()
    assert.deepEqual([h.runner.last.providers.find((p: any) => p.id === 'grok').plan, h.runner.last.providers.find((p: any) => p.id === 'grok').planSource], ['Free', 'auto'])
    const f4 = await h.handlers.layoutForm()
    const rOverAuto = await h.handlers.setLayout({ rev: f4.form.rev, change: { op: 'plan', provider: 'grok', plan: 'Wrong Manual', target: targetB } })
    assert.equal(rOverAuto.ok, false)
    assert.equal(rOverAuto.why, 'planAuto')
  } finally {
    h.cleanup()
  }
})

test('M4-1b & M4-2 backend: empty key preserves binding, generic default/email-case/identity-drop/2-to-1 shrink never inherit unowned labels', async () => {
  // 1) M4-1b: empty key in bind() NEVER deletes existing binding or allows Account B inheritance
  const store = makeStorage()
  const bindings = createPlanBindings({ storage: store })
  await bindings.load()
  const keyA = 'aaaaaaaaaaaaaaaaaaaaaaaa'
  const keyB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
  assert.equal(await bindings.bind('grok', keyA), true)
  assert.equal(await bindings.bind('grok', ''), false, 'empty key refused')
  assert.equal(bindings.boundKey('grok'), keyA, 'existing binding preserved')
  assert.equal(bindings.check('grok', keyB, { multiAccount: false, hasCustom: true }), 'switched')
  assert.equal(bindings.check('grok', '', { multiAccount: false, hasCustom: true }), 'switched')

  // 2) M4-2a: sessionKeys populated from unbound hand-edited Grok -> identity drops to __single__ -> switched (NOT allow)
  const bindings2 = createPlanBindings({ storage: makeStorage() })
  await bindings2.load()
  assert.equal(bindings2.check('grok', keyA, { multiAccount: false, hasCustom: true }), 'allow')
  assert.equal(bindings2.check('grok', '__single__', { multiAccount: false, hasCustom: true }), 'switched', 'dropping to __single__ must not pass')
  assert.equal(bindings2.check('grok', '', { multiAccount: false, hasCustom: true }), 'switched')

  // 3) M4-2b: generic default/user loginIdentity + email case normalization
  let reply: any = {
    claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    antigravity: { accounts: [{ id: 'agy-1' }, { id: 'agy-2' }], activeAccountId: 'agy-1' },
    rateLimits: {
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { source: 'oauth', loginIdentity: 'default', authProvenance: 'default' } },
      kimi: { provider: 'kimi', status: 'ok', updatedAt: NOW - 60000, weekly: win(20), usageMetadata: { source: 'oauth', loginIdentity: 'Alice@Example.com', authProvenance: 'Alice@Example.com' } },
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - 60000, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 10, windowMinutes: 10080, resetsAt: NOW + 5 * DAY }], usageMetadata: { readingAccount: { accountId: 'agy-1' } } }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  const b3 = createPlanBindings({ storage: makeStorage() })
  await b3.load()
  const custom = { grok: 'Unowned Grok', kimi: 'Alice Kimi', antigravity: 'Unowned Agy' }

  // Generic 'default' loginIdentity is NOT account-scoped and does NOT inherit unowned layout.json value!
  let pv = acc.providerViews({ now: NOW, customPlans: custom, planBindings: b3, askGemini: 'limits' })
  let byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.equal(byId.grok.planAccountScoped, false, 'generic default is not scoped')
  assert.deepEqual([byId.grok.plan, byId.grok.planSource, byId.grok.planBy], ['', 'none', 'layout'], 'generic default does not inherit unowned label')

  // Email case normalization: Alice@Example.com === alice@example.com
  const kimiKeyUpper = acc.planKey('kimi')
  const kimiTargetUpper = acc.planTarget('kimi')
  assert.equal(byId.kimi.planAccountScoped, true)
  assert.equal(byId.kimi.plan, 'Alice Kimi')
  reply.rateLimits.kimi.usageMetadata = { source: 'oauth', loginIdentity: 'alice@example.com', authProvenance: 'alice@example.com' }
  await acc.refresh(true)
  assert.equal(acc.planKey('kimi'), kimiKeyUpper, 'email case normalized identically')
  assert.equal(acc.planTarget('kimi'), kimiTargetUpper)
  pv = acc.providerViews({ now: NOW, customPlans: custom, planBindings: b3, askGemini: 'limits' })
  assert.equal(pv.providers.find((p: any) => p.id === 'kimi').plan, 'Alice Kimi')

  // 4) 2-to-1 account shrink: Antigravity starts with 2 accounts (unbound -> withheld), shrinks to 1 account -> STILL withheld (same session & after restart)!
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planBy], ['', 'none', 'layout'])
  reply.antigravity = { accounts: [{ id: 'agy-1' }], activeAccountId: 'agy-1' }
  await acc.refresh(true)
  pv = acc.providerViews({ now: NOW, customPlans: custom, planBindings: b3, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planBy], ['', 'none', 'layout'], 'shrinking 2->1 in session must not inherit unowned value')

  const bRestart = createPlanBindings({ storage: makeStorage() })
  await bRestart.load()
  pv = acc.providerViews({ now: NOW, customPlans: custom, planBindings: bRestart, askGemini: 'limits' })
  byId = Object.fromEntries(pv.providers.map((p: any) => [p.id, p]))
  assert.deepEqual([byId.antigravity.plan, byId.antigravity.planSource, byId.antigravity.planBy], ['', 'none', 'layout'], 'managed roster with 1 account after restart must not inherit unowned value')
})

test('M4-3 backend: unidentifiable anonymous account and storage failures prevent mismatch/false-success, preserve normal values, allow safe Clear & retry', async () => {
  let reply: any = {
    claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } },
    // Anonymous shared Antigravity login (no subject/email -> accountKey === null -> planKey === '')
    antigravity: { accounts: [], activeAccountId: null, currentAccount: { identityKnown: true, authMethod: 'oauth-personal' } },
    rateLimits: {
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - 60000, buckets: [{ id: 'gemini-weekly', name: 'Gemini Weekly', usedPercent: 15, windowMinutes: 10080, resetsAt: NOW + 5 * DAY }], usageMetadata: { readingAccount: { accountId: null } } },
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(25), usageMetadata: { source: 'oauth', loginIdentity: 'grok-a@secret.example', authProvenance: 'grok-a@secret.example' } }
    }
  }
  const store = makeStorage()
  const h = await makeHarness(() => reply, store)
  try {
    // 1) Anonymous shared Antigravity: planBindable=false, Save refused with planUnscoped BEFORE writing layout.json
    const agy = h.runner.last.providers.find((p: any) => p.id === 'antigravity')
    assert.equal(agy.planBindable, false)
    assert.equal(agy.planTarget, undefined)
    const f0 = await h.handlers.layoutForm()
    const rUnscoped = await h.handlers.setLayout({ rev: f0.form.rev, change: { op: 'plan', provider: 'antigravity', plan: 'AI Ultra' } })
    assert.equal(rUnscoped.ok, false)
    assert.equal(rUnscoped.why, 'planUnscoped')
    assert.equal(h.file.read().layout.usage.plans.antigravity, undefined, 'layout.json not polluted with orphan')

    // 2) Pre-existing orphan in layout.json for anonymous Antigravity -> planBy='layout', safe Clear works!
    writeFileSync(join(h.dir, 'layout.json'), JSON.stringify({ v: 1, usage: { plans: { antigravity: 'Orphan Ultra' } } }, null, 2) + '\n')
    h.file.lookAgain()
    h.runner.refreshPlans()
    const agyOrphan = h.runner.last.providers.find((p: any) => p.id === 'antigravity')
    assert.deepEqual([agyOrphan.plan, agyOrphan.planSource, agyOrphan.planBy, agyOrphan.planBindable], ['', 'none', 'layout', false])
    const fOrphan = await h.handlers.layoutForm()
    const rClrOrphan = await h.handlers.setLayout({ rev: fOrphan.form.rev, change: { op: 'plan', provider: 'antigravity', plan: '' } })
    assert.equal(rClrOrphan.ok, true)
    assert.equal(h.file.read().layout.usage.plans.antigravity, undefined)
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'antigravity').planBy, '')

    // 3) Normal Grok save succeeds -> break storage -> Edit fails with planStorage, preserves existing normal value -> recover & retry succeeds!
    const grokTarget = h.runner.last.providers.find((p: any) => p.id === 'grok').planTarget
    const grokKey = h.acc.planKey('grok')
    const f1 = await h.handlers.layoutForm()
    const rOk = await h.handlers.setLayout({ rev: f1.form.rev, change: { op: 'plan', provider: 'grok', plan: 'SuperGrok', target: grokTarget } })
    assert.equal(rOk.ok, true)
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'SuperGrok')

    // Break storage writes (throws)
    store.setFail({ set: true })
    const rFailEdit = await h.handlers.setLayout({ rev: rOk.form.rev, change: { op: 'plan', provider: 'grok', plan: 'SuperGrok Heavy', target: grokTarget } })
    assert.equal(rFailEdit.ok, false)
    assert.equal(rFailEdit.why, 'planStorage')
    assert.equal(JSON.parse(readFileSync(join(h.dir, 'layout.json'), 'utf8')).usage.plans.grok, 'SuperGrok', 'layout.json preserved existing normal value')
    assert.equal(h.bindings.boundKey('grok'), grokKey, 'binding preserved')
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'SuperGrok', 'displayed plan preserved')

    // Silent-drop storage (get returns null after write) also caught by read-after-write verification!
    store.setFail({ set: false, get: true })
    const rFailVerify = await h.handlers.setLayout({ rev: rOk.form.rev, change: { op: 'plan', provider: 'grok', plan: 'SuperGrok Heavy', target: grokTarget } })
    assert.equal(rFailVerify.ok, false)
    assert.equal(rFailVerify.why, 'planStorage')
    assert.equal(JSON.parse(readFileSync(join(h.dir, 'layout.json'), 'utf8')).usage.plans.grok, 'SuperGrok')

    // Recover storage -> retry succeeds cleanly!
    store.setFail({ set: false, get: false })
    const rRetry = await h.handlers.setLayout({ rev: rOk.form.rev, change: { op: 'plan', provider: 'grok', plan: 'SuperGrok Heavy', target: grokTarget } })
    assert.equal(rRetry.ok, true)
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, 'SuperGrok Heavy')

    // Safe Clear while storage is failing removes layout.json entry & clears displayed plan without leaving an orphan
    store.setFail({ set: true })
    const rSafeClear = await h.handlers.setLayout({ rev: rRetry.form.rev, change: { op: 'plan', provider: 'grok', plan: '', target: grokTarget } })
    assert.equal(rSafeClear.ok, true)
    assert.equal(h.file.read().layout.usage.plans.grok, undefined)
    assert.equal(h.bindings.boundKey('grok'), '')
    assert.equal(h.runner.last.providers.find((p: any) => p.id === 'grok').plan, '')

    // Rollback check: symlink layout.json fails BEFORE writing storage binding
    store.setFail({ set: false })
    store.map.delete(PLAN_BINDINGS_KEY)
    const other = join(h.dir, 'other.json')
    writeFileSync(other, '{"v":1}\n')
    rmSync(join(h.dir, 'layout.json'))
    symlinkSync(other, join(h.dir, 'layout.json'))
    const rSym = await h.handlers.setLayout({ rev: '', change: { op: 'plan', provider: 'grok', plan: 'Blocked', target: grokTarget } })
    assert.equal(rSym.ok, false)
    assert.equal(rSym.why, 'link')
    assert.equal(store.map.has(PLAN_BINDINGS_KEY), false, 'failed file write never persisted binding')
    assert.equal(h.bindings.boundKey('grok'), '')
  } finally {
    h.cleanup()
  }
})

test('M4 Chrome UI: settled switch closes editor, unscoped shows reason & orphan Clear, storage error preserves draft for retry, and 11 languages', skipBrowser, async () => {
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-plans-fix-ui-', windowSize: '1200,960' })
  try {
    const mkLim = (provider: string, left: number) => ({
      provider, window: 'weekly', label: 'Weekly', minutes: 10080, used: 100 - left, left,
      resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null
    })
    const usage = {
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
      models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
      limits: [], plans: { claude: 'Max 5x' },
      providers: [
        { id: 'claude', name: 'Claude', plan: 'Max 5x', planSource: 'auto', planBy: 'orca', planReason: '', planAccountScoped: true, planBindable: true, planTarget: 'pt-0000000000000001', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('claude', 80)], money: null },
        { id: 'grok', name: 'Grok', plan: 'SuperGrok', planSource: 'custom', planBy: 'layout', planReason: 'notReported', planAccountScoped: true, planBindable: true, planTarget: 'pt-1111111111111111', connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 2, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('grok', 60)], money: null },
        { id: 'antigravity', name: 'Antigravity', plan: '', planSource: 'none', planBy: 'layout', planReason: 'askGeminiOff', planAccountScoped: false, planBindable: false, connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [mkLim('antigravity', 70)], money: null }
      ],
      unconnected: [], credit: null, sources: {}, via: 'local'
    }
    const snap = {
      schema: 2, layout: VIEW, at: NOW, bots: [], meta: {}, icons: {},
      flows: [], items: [], workers: [], unlinked: [], home: {}, chats: {}, busy: [], panes: [], warnings: [], asks: []
    }
    const preload = `
      window.T=${NOW};Date.now=()=>window.T;window.__botControlTest=true;window.__errors=[];window.__calls=[];window.__nextWhy='';
      addEventListener('error',e=>window.__errors.push(String(e.message||e)));
      addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason||e)));
      window.__U=${JSON.stringify(usage)};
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
          window.__calls.push(structuredClone(input));
          if(window.__nextWhy){const w=window.__nextWhy;window.__nextWhy='';return{ok:false,why:w,at:'plan',form:{state:'ready',rev:window.__REV}}}
          const c=input?.change;
          if(c?.op==='plan'){
            const txt=String(c.plan||'').trim();
            window.__REV='rev-'+window.__calls.length;
            const p=window.__U.providers.find(x=>x.id===c.provider);
            if(p){
              if(txt){p.plan=txt;p.planSource='custom';p.planBy='layout';p.planReason='notReported';}
              else{p.plan='';p.planSource='none';p.planBy='';p.planReason=p.id==='antigravity'?'askGeminiOff':'notReported';}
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1200, deviceScaleFactor: 1, mobile: false })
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
      for (const ch of txt) await cdp.send('Input.dispatchKeyEvent', { type: 'char', text: ch })
      await sleep(40)
    }
    const pressKey = async (key: string, code: string, vk: number) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk })
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk })
      await sleep(80)
    }

    // 1) M4-3 UI: unidentifiable anonymous Antigravity (planBindable:false) blocks invalid Save, shows reason, allows safe orphan Clear
    await clickEl('[data-uexpand="antigravity"]')
    const agyUi = await cdp.evalJs(`({
      note: document.querySelector('[data-uexp-body="antigravity"] [data-uplan-note="unscoped"]')?.textContent || '',
      acts: [...document.querySelectorAll('[data-uexp-body="antigravity"] [data-uplan-act]')].map(e => e.dataset.uplanAct)
    })`)
    assert.ok(agyUi.note.includes('does not identify this account'), agyUi.note)
    assert.deepEqual(agyUi.acts, ['clear'], 'no open/set button, safe Clear available for orphan')
    await clickEl('[data-uexp-body="antigravity"] [data-uplan-act="clear"]')
    for (let i = 0; i < 40 && await cdp.evalJs(`!!document.querySelector('[data-uexp-body="antigravity"] [data-uplan-act="clear"]')`); i++) await sleep(40)
    assert.equal(await cdp.evalJs(`document.querySelectorAll('[data-uexp-body="antigravity"] [data-uplan-act]').length`), 0)

    // 2) M4-3 UI: storage error on Grok Edit preserves draft & existing row, shows alert, then retry succeeds
    await clickEl('[data-uexpand="grok"]')
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await cdp.evalJs(`(() => { window.__nextWhy = 'planStorage'; const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.select(); })()`)
    await typeText('SuperGrok Heavy')
    await pressKey('Enter', 'Enter', 13)
    const afterStoreErr = await cdp.evalJs(`({
      stillOpen: !!document.querySelector('[data-uplan-in="grok"]'),
      draft: document.querySelector('[data-uplan-in="grok"]')?.value || '',
      err: document.querySelector('[data-uexp-body="grok"] .u-plan-err')?.textContent || '',
      rowSub: document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.textContent || '',
      sentTarget: window.__calls.at(-1)?.change?.target || ''
    })`)
    assert.equal(afterStoreErr.stillOpen, true)
    assert.equal(afterStoreErr.draft, 'SuperGrok Heavy')
    assert.equal(afterStoreErr.err, 'Could not save the account link for this plan. Try again.')
    assert.ok(afterStoreErr.rowSub.includes('SuperGrok'))
    assert.equal(afterStoreErr.sentTarget, 'pt-1111111111111111')

    // Retry succeeds cleanly!
    await pressKey('Enter', 'Enter', 13)
    for (let i = 0; i < 40 && !(await cdp.evalJs(`document.querySelector('[data-uagent="grok"] .u-ag-cell small')?.textContent.includes('SuperGrok Heavy')`)); i++) await sleep(40)
    assert.equal(await cdp.evalJs(`document.querySelector('[data-uagent="grok"] .u-plan-tag')?.textContent`), 'Custom')

    // 3) M4-1a UI: already-settled #1 -> #2 switch (planReason stays 'notReported') closes open editor immediately!
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await cdp.evalJs(`(() => { const el = document.querySelector('[data-uplan-in="grok"]'); el.focus(); el.select(); })()`)
    await typeText('Acct A Draft')
    await cdp.evalJs(`(async () => {
      const g = window.__U.providers.find(p => p.id === 'grok');
      g.accounts = { count: 2, active: 2 };
      g.plan = ''; g.planSource = 'none'; g.planBy = ''; g.planReason = 'notReported';
      g.planTarget = 'pt-2222222222222222';
      await loadUsage(true);
    })()`)
    await sleep(100)
    assert.equal(await cdp.evalJs(`!!document.querySelector('[data-uplan-in="grok"]')`), false, 'settled #1->#2 switch closed stale editor')

    // 4) M4-1a UI: delayed Save rejected by worker with planSwitched closes editor and shows toast
    await clickEl('[data-uexp-body="grok"] [data-uplan-act="open"]')
    await cdp.evalJs(`window.__nextWhy = 'planSwitched'; 0`)
    await typeText('Late Draft')
    await pressKey('Enter', 'Enter', 13)
    await sleep(100)
    const afterSwitchErr = await cdp.evalJs(`({
      stillOpen: !!document.querySelector('[data-uplan-in="grok"]'),
      toast: document.querySelector('#toast')?.textContent || '',
      rowHs: ['claude', 'grok'].map(id => Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height))
    })`)
    assert.equal(afterSwitchErr.stillOpen, false)
    assert.equal(afterSwitchErr.toast, 'The active account changed. Nothing was saved.')
    assert.equal(new Set(afterSwitchErr.rowHs).size, 1, '0px collapsed row height consistency between auto and edited rows')

    // 5) All 11 languages render all 4 new error strings without empty or unresolved placeholders
    const tags = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ru', 'tr']
    for (const lang of tags) {
      const r = await cdp.evalJs(`(() => {
        takePrefs({ ...prefsNow, language: ${JSON.stringify(lang)}, usageView: 'table' });
        const vals = ['planErrSwitched', 'planErrUnscoped', 'planErrStorage', 'planErrAuto'].map(k => I18.t('usage.' + k));
        return { lang: I18.lang, vals, bad: vals.some(v => !v || /\\{\\w+\\}|undefined|usage\\.planErr/.test(v)) };
      })()`)
      assert.equal(r.lang, lang)
      assert.equal(r.bad, false, `${lang}: ${JSON.stringify(r)}`)
    }
    assert.deepEqual(await cdp.evalJs('window.__errors'), [])
  } finally {
    await cdp.close()
  }
})
