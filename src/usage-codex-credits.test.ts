import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAccounts } from './usage-accounts.mjs'
import { createUsageRunner } from './worker.mjs'
import { buildRemainingUsage, createUsage, saveUsageCache, loadUsageCache } from './usage.mjs'
import { createWebView } from './web.mjs'
import { hasChrome } from './chrome-helper.ts'
import { team, withPanel } from './panel-helper.ts'

const now = Date.UTC(2026, 11, 29), lifetime = 20 * 60000
const local = { id: 'local' }
const allowed = { known: true, prefs: { usage: 'limits', hideUsage: 'off', hiddenAgents: [] } }
const extra = { enabled: true, unit: 'credits', balance: 7319.625, unlimited: false }
function reply(overrides: any = {}, active: string | null = 'a', owner: string | null = active): any {
  return {
    claude: { accounts: [] },
    codex: { accounts: [{ id: 'a' }, { id: 'b' }], activeAccountId: active, systemDefault: { hasAuth: true } },
    rateLimits: { codex: {
      status: 'ok', updatedAt: now, usageMetadata: { readingAccount: { accountId: owner } },
      weekly: { usedPercent: 27, windowMinutes: 10080, resetsAt: now + 86400000 },
      extraUsage: extra, rateLimitResetCredits: { availableCount: 4 }, ...overrides
    } }
  }
}
function fixture() {
  const state = { now, reads: 0, response: reply() }
  const clock = () => state.now
  const accounts = createAccounts({ clock, read: async () => { state.reads++; return state.response } })
  const usage = createUsage({ accounts, clock, roots: { orca: '/virtual' }, readLimits: () => ({}), mayAskAgy: () => false })
  const events: any[] = []
  const collect = (x: any) => { events.push(x) }
  const data = new Map()
  const storage = { get: async (k: string) => data.get(k) ?? null, keys: async () => [...data.keys()],
    set: async (k: string, v: any) => { data.set(k, v) }, delete: async (k: string) => { data.delete(k) } }
  const runner = createUsageRunner({ accounts, storage, how: 'limits', clock, createUsageImpl: async () => usage,
    rules: () => ({ askGemini: 'no' }), log: collect, warn: collect, onUpdate: collect, writeRemaining: collect })
  const detail = (u: any) => runner.localDetails(u, local, allowed).codexCredits
  const read = async (response: any) => {
    state.response = response
    await accounts.refresh(true)
    return detail(await usage.limitsOnly())
  }
  return { state, accounts, runner, usage, storage, events, detail, read }
}

test('Codex credits distinguish zero, decimals and explicit unlimited from absent or invalid data', async () => {
  const { read } = fixture()
  const expiresAt = now + lifetime
  assert.deepEqual(await read(reply({ extraUsage: { ...extra, balance: 0 } })), { balance: 0, expiresAt })
  assert.deepEqual(await read(reply({}, null)), { balance: extra.balance, expiresAt })
  assert.deepEqual(await read(reply({ extraUsage: { ...extra, balance: 0, unlimited: true } })), { unlimited: true, expiresAt })
  assert.deepEqual(await read(reply({ extraUsage: { unit: 'credits', enabled: true, unlimited: true } })), { unlimited: true, expiresAt })
  for (const bad of [null, undefined, {}, { unit: 'USD' }, { unit: 'credit' }, { enabled: false }, { enabled: 1 },
    { enabled: undefined }, { unlimited: 'yes' }, { disabledReason: 'disabled' }, { resetsAt: now }, { stale: true },
    ...[null, undefined, -1, NaN, Infinity, '', '0', false].map(balance => ({ balance }))]) {
    const extraUsage = bad && Object.keys(bad).length ? { ...extra, ...bad } : bad
    assert.equal(await read(reply({ extraUsage })), undefined)
  }
  for (const fields of [{ status: 'fetching' }, { status: 'error' }, { error: 'failed' }, { stale: true },
    { updatedAt: now + 1 }, { updatedAt: now - lifetime }, { updatedAt: 0 }, { updatedAt: null },
    { usageMetadata: null }, { usageMetadata: { readingAccount: {} } }]) {
    assert.equal(await read(reply(fields)), undefined)
  }
  assert.equal(await read(reply({}, 'b', 'a')), undefined)
  assert.equal(await read(reply({}, 'unknown')), undefined)
  const signedOut = reply({}, null)
  signedOut.codex.systemDefault = { hasAuth: false }
  signedOut.codex.systemDefaultEmail = 'previous'
  assert.equal(await read(signedOut), undefined)
})

test('Codex credits expire and cannot cross account switches, failures or late responses', async () => {
  const { state, accounts, detail, usage, read } = fixture()
  const old = await usage.limitsOnly()
  assert.ok(detail(old))
  state.now += lifetime
  assert.equal(detail(old), undefined)
  state.now = now
  let finish: any
  state.response = new Promise(resolve => { finish = resolve })
  const late = accounts.refresh(true)
  assert.equal(detail(old), undefined)
  assert.equal((await read(reply({ extraUsage: { ...extra, balance: 2 } }, 'b'))).balance, 2)
  finish(reply())
  await late
  assert.equal(detail(old), undefined)
  const current = await usage.limitsOnly()
  assert.equal(detail(current).balance, 2)
  assert.equal(await read(null), undefined)
  assert.equal(detail(current), undefined)
  assert.equal(await fixture().read(null), undefined)
  accounts.stop()
  assert.equal(detail(current), undefined)
})

test('only local Usage details get credits, with no extra read or effect on exports, cache, status or web', async () => {
  const { runner, state, events, storage, usage } = fixture()
  const u = await runner.scan(true)
  const localFields = runner.localDetails(u, local, allowed)
  assert.equal(localFields.codexCredits.balance, extra.balance)
  assert.deepEqual(runner.localDetails(usage.aggregate(), local,
    { known: true, prefs: { ...allowed.prefs, usage: 'full' } }), localFields)
  for (const panel of [{ id: 'web' }, null, {}, { id: '' }]) assert.deepEqual(runner.localDetails(u, panel, allowed), {})
  for (const changes of [{ usage: 'off' }, { usage: null }, { usage: 'full' }, { hideUsage: 'on' }, { hiddenAgents: ['codex'] }]) {
    assert.deepEqual(runner.localDetails(u, local, { known: true, prefs: { ...allowed.prefs, ...changes } }), {})
  }
  assert.deepEqual(runner.localDetails(u, local, { ...allowed, known: false }), {})
  assert.deepEqual(runner.localDetails({ ...u, partial: true }, local, allowed), {})
  assert.equal(state.reads, 1)
  const web = createWebView()
  const enriched = { ...u, ...localFields }
  assert.deepEqual(web.reply('usage', enriched), web.reply('usage', u))
  assert.deepEqual(buildRemainingUsage(enriched), buildRemainingUsage(u))
  assert.equal(buildRemainingUsage(u).sources.codex.remaining_percent, 73)
  await saveUsageCache(storage, usage.state, { now })
  const restored = await loadUsageCache(storage)
  assert.ok(restored)
  assert.doesNotMatch(JSON.stringify([events, runner.last, runner.outsideLimits, restored, usage.state,
    buildRemainingUsage(enriched), web.reply('usage', enriched)]), /7319\.625|codexCredits|extraUsage/)
  await runner.choose('off')
  assert.deepEqual(runner.localDetails(u, local, allowed), {})
})

test('Codex detail in both views, all languages, refresh failure and expiry', { skip: !hasChrome }, async () => {
  const { usage, detail } = fixture()
  const u = await usage.limitsOnly()
  const credits = { ...detail(u), expiresAt: Date.now() + lifetime }
  await withPanel('bc-codex-credits-', errors => assert.deepEqual(errors, []), async p => {
    await p.boot(team(Date.now()), { width: 1140, usage: { ...u, codexCredits: credits },
      stored: { 'prefs:v1': { usage: 'limits', language: 'en', usageView: 'table' } } })
    await p.waitFor('!usageLoading && !!document.querySelector("[data-uexpand=codex]")')
    const label = 'I18.t("usage.codexCredits")'
    const row = `[...document.querySelectorAll("[data-uexp-body=codex] dt")].find(e=>e.textContent===${label})`
    const value = `${row}?.nextElementSibling?.textContent ?? null`
    assert.equal(await p.evalJs('usageEl.textContent.includes("7,319.625")'), false)
    await p.evalJs('document.querySelector("[data-uexpand=codex]").click();0')
    await p.waitFor(row)
    assert.equal(await p.evalJs(value), '7,319.625')
    const tags = await p.evalJs('BotPrefs.LIST.find(p=>p.key==="language").values.filter(x=>x!=="auto")')
    assert.equal(tags.length, 11)
    for (const language of tags) {
      assert.equal(await p.evalJs(`(() => {
        takePrefs({...prefsNow, language:'${language}', usageView:'timeline'})
        return !!document.querySelector('[data-uview-panel=timeline]') &&
          (${value})===I18.number(7319.625) && SET_ROWS().find(r=>r.key==='usage').help().includes(I18.t('ui.codexCreditsHelp'))
      })()`), true, language)
    }
    await p.size(340)
    await p.evalJs('takePrefs({...prefsNow,language:"ko"}); __usage.codexCredits={balance:0,expiresAt:Date.now()+60000}; loadUsage(true)')
    assert.equal(await p.evalJs(value), '0')
    await p.evalJs('__usage.codexCredits={unlimited:true,expiresAt:Date.now()+60000}; loadUsage(true)')
    assert.equal(await p.evalJs(value), '무제한')
    await p.evalJs('takePrefs({...prefsNow,hiddenAgents:["codex"]});0')
    assert.equal(await p.evalJs('usageData.codexCredits===undefined'), true)
    await p.evalJs('takePrefs({...prefsNow,hiddenAgents:[]});loadUsage(true)')
    assert.equal(await p.evalJs(value), '무제한')
    await p.evalJs('window.keepUsage=__usage; __usage=null; loadUsage(true)')
    assert.equal(await p.evalJs(value), null)
    await p.evalJs('__usage=keepUsage; __usage.codexCredits={balance:3,expiresAt:Date.now()+500}; loadUsage(true)')
    assert.equal(await p.evalJs(value), '3')
    await p.waitFor(`!(${row})`)
    await p.evalJs('orca.web={readOnly:true}; __usage.codexCredits={balance:5,expiresAt:Date.now()+60000}; loadUsage(true)')
    assert.equal(await p.evalJs(value), null)
  })
})
