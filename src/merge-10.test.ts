// merge-10 integration test: merge-9 (2A + batch2b-web-settings + batch2b-plans) + batch2b-footer.
// Does NOT repeat existing tests; verifies ONLY the new narrow-screen (340px) touchpoint:
// Grok/Codex account switch overlapping with `orca account list` failure & recovery never exposes prior account
// numbers or names, while both tabs (Work <-> Bots) Usage footer and Work Others question input remain stable.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { createPlanBindings } from './usage-plans.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T08:00:00Z')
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

test('merge-10 narrow 340px Chrome: Grok/Codex switch + account-list failure & recovery never leaks prior account numbers/names while Work<->Bots footer and Others draft stay stable', skipBrowser, () =>
  withPanel('bc-merge10-ui-', clean, async p => {
    let mode: 'acctA' | 'fail' | 'mismatch' | 'acctB' = 'acctA'
    const read = async () => {
      if (mode === 'fail') throw new Error('orca account list failed')
      if (mode === 'acctA') {
        return {
          claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
          codex: { accounts: [{ id: 'x1', email: 'codex-a@secret.example' }, { id: 'x2', email: 'codex-b@secret.example' }], activeAccountId: 'x1', systemDefault: { hasAuth: false } },
          antigravity: { accounts: [{ id: 'a1' }, { id: 'a2' }], activeAccountId: 'a1' },
          grok: { accounts: [{ id: 'g1', email: 'grok-a@secret.example', userId: 'usr-grok-a' }, { id: 'g2', email: 'grok-b@secret.example', userId: 'usr-grok-b' }], activeAccountId: 'g1' },
          rateLimits: {
            claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, session: win(10, NOW + 3 * HOUR, 300), weekly: win(20), usageMetadata: { readingAccount: { accountId: 'c1' } } },
            codex: { provider: 'codex', status: 'ok', planType: 'internal_tier_v2', updatedAt: NOW - 60000, weekly: win(15), usageMetadata: { readingAccount: { accountId: 'x1' } } },
            antigravity: {
              provider: 'antigravity', status: 'ok', updatedAt: NOW - 60000, usageMetadata: { readingAccount: { accountId: 'a1' } },
              buckets: [
                { id: 'gemini-5h', usedPercent: 12, windowMinutes: 300, resetsAt: NOW + 3 * HOUR },
                { id: 'gemini-weekly', usedPercent: 25, windowMinutes: 10080, resetsAt: NOW + 4 * DAY }
              ]
            },
            grok: {
              provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(22),
              usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g1' }, loginIdentity: 'usr-grok-a', authProvenance: 'grok-a@secret.example' }
            }
          }
        }
      }
      if (mode === 'mismatch') {
        return {
          claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
          codex: { accounts: [{ id: 'x1', email: 'codex-a@secret.example' }, { id: 'x2', email: 'codex-b@secret.example' }], activeAccountId: 'x2', systemDefault: { hasAuth: false } },
          antigravity: { accounts: [{ id: 'a1' }, { id: 'a2' }], activeAccountId: 'a2' },
          grok: { accounts: [{ id: 'g1', email: 'grok-a@secret.example', userId: 'usr-grok-a' }, { id: 'g2', email: 'grok-b@secret.example', userId: 'usr-grok-b' }], activeAccountId: 'g2' },
          rateLimits: {
            claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 30000, session: win(11, NOW + 3 * HOUR, 300), weekly: win(21), usageMetadata: { readingAccount: { accountId: 'c1' } } },
            codex: { provider: 'codex', status: 'ok', planType: 'internal_tier_v2', updatedAt: NOW - 30000, weekly: win(15), usageMetadata: { readingAccount: { accountId: 'x1' } } },
            antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - 30000, usageMetadata: { readingAccount: { accountId: 'a1' } }, buckets: [{ id: 'gemini-5h', usedPercent: 12, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }] },
            // Cross-account conflict: active g2, reading carries g1 email + g2 userId
            grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 30000, weekly: win(22), usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g2' }, loginIdentity: 'usr-grok-b', authProvenance: 'grok-a@secret.example (SUBSCRIPTION_TIER_PRO)' } }
          }
        }
      }
      // acctB: settled recovery on new accounts
      return {
        claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
        codex: { accounts: [{ id: 'x1', email: 'codex-a@secret.example' }, { id: 'x2', email: 'codex-b@secret.example' }], activeAccountId: 'x2', systemDefault: { hasAuth: false } },
        antigravity: { accounts: [{ id: 'a1' }, { id: 'a2' }], activeAccountId: 'a2' },
        grok: { accounts: [{ id: 'g1', email: 'grok-a@secret.example', userId: 'usr-grok-a' }, { id: 'g2', email: 'grok-b@secret.example', userId: 'usr-grok-b' }], activeAccountId: 'g2' },
        rateLimits: {
          claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 10000, session: win(12, NOW + 3 * HOUR, 300), weekly: win(22), usageMetadata: { readingAccount: { accountId: 'c1' } } },
          codex: { provider: 'codex', status: 'ok', planType: 'pro_200', updatedAt: NOW - 10000, weekly: win(45), usageMetadata: { readingAccount: { accountId: 'x2' } } },
          antigravity: {
            provider: 'antigravity', status: 'ok', updatedAt: NOW - 10000, usageMetadata: { readingAccount: { accountId: 'a2' } },
            buckets: [
              { id: 'gemini-5h', usedPercent: 5, windowMinutes: 300, resetsAt: NOW + 4 * HOUR },
              { id: 'gemini-weekly', usedPercent: 18, windowMinutes: 10080, resetsAt: NOW + 5 * DAY },
              { id: 'gpt-5h', name: 'GPT-OSS', usedPercent: 30, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }
            ]
          },
          grok: {
            provider: 'grok', status: 'ok', updatedAt: NOW - 10000, weekly: win(60),
            usageMetadata: { source: 'oauth', readingAccount: { accountId: 'g2' }, loginIdentity: 'usr-grok-b', authProvenance: 'grok-b@secret.example (SUBSCRIPTION_TIER_PRO)' }
          }
        }
      }
    }

    const acc = createAccounts({ read, clock: () => NOW })
    const bindings = createPlanBindings({ storage: makeStorage() })
    await acc.refresh(true)
    await bindings.load()
    assert.equal(await bindings.bind('grok', acc.planKey('grok')), true)
    assert.equal(await bindings.bind('codex', acc.planKey('codex')), true)

    const u = createUsage({
      roots: { orca: '/nonexistent', claude: [], codex: [], bots: '' },
      clock: () => NOW,
      readLimits: () => ({}),
      accounts: acc,
      planBindings: bindings,
      customPlans: () => ({ grok: 'Alice Grok A', codex: 'Codex Acct A' })
    })

    const wv = createWebView()
    const checkPrivacy = (snap: any, tag: string) => {
      const webOut = wv.reply('usage', snap)
      const remOut = buildRemainingUsage(snap, { now: NOW, version: '1.3.0' })
      for (const dump of [JSON.stringify(webOut), JSON.stringify(remOut)]) {
        for (const s of ['Alice Grok A', 'Codex Acct A', 'Internal Tier V2', 'internal_tier_v2', 'grok-a@secret.example', 'grok-b@secret.example', 'usr-grok-a', 'usr-grok-b']) {
          assert.ok(!dump.includes(s), `${tag} leaked ${s}`)
        }
      }
    }

    const snapA = { ...(await u.limitsOnly()), via: 'local' }
    checkPrivacy(snapA, 'acctA')

    const bots = madeBots(33)
    const cfg = L.read(madeLayout(33, 3, true))
    const board: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge10-33' }), NOW)
    board.items = [
      item(bots[0].id, 951, 'needs_you', 'Approve merge-10', {
        at: NOW - 2 * HOUR, uid: 'u951', eventId: 'e951',
        options: [
          { prompt: 'Keep narrow footer?', options: ['Yes', 'No'], recommended: 0 },
          { prompt: 'Preserve draft?', options: ['Yes', 'No'], multi: true }
        ]
      }, 'Keep narrow footer?')
    ]

    await p.boot(board, { width: 340, height: 640, all: true, usage: snapA })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="grok"]')`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !!document.querySelector('#now .dq .opt-other-in')`)

    const taSel = '#now .dq[data-task="t:u951"] .opt-other-in'
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.value = 'Keep my narrow draft';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    const uiA = await p.evalJs(`({
      grok: document.querySelector('#usage [data-uagent="grok"]')?.textContent || '',
      codex: document.querySelector('#usage [data-uagent="codex"]')?.textContent || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.ok(uiA.grok.includes('Alice Grok A') && uiA.grok.includes('78% left'), uiA.grok)
    assert.ok(uiA.codex.includes('Codex Acct A') && !uiA.codex.includes('Internal Tier'), uiA.codex)
    assert.equal(uiA.overflowX, 0)

    // Step 2: Account list fails (!accountsOk) -> zero carryover of Alice Grok A / 78% / Codex Acct A / Antigravity numbers; Others draft stays alive!
    mode = 'fail'
    await acc.refresh(true)
    const snapFail = { ...(await u.limitsOnly()), via: 'local' }
    checkPrivacy(snapFail, 'fail')
    await p.evalJs(`(async () => { window.__usage = ${JSON.stringify(snapFail)}; await loadUsage(true); })()`)
    await sleep(100)
    const uiFail = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        rows: document.querySelectorAll('#usage [data-uagent]').length,
        grok: document.querySelector('#usage [data-uagent="grok"]')?.textContent || '',
        codex: document.querySelector('#usage [data-uagent="codex"]')?.textContent || '',
        agy: document.querySelector('#usage [data-uagent="antigravity"]')?.textContent || '',
        sameNode: ta === window.__taRef,
        val: ta?.value || '',
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(uiFail.rows, 4, 'connected rows remain visible on list failure without collapsing')
    assert.ok(uiFail.grok.includes('Could not read') && !uiFail.grok.includes('Alice Grok A') && !uiFail.grok.includes('78%'), uiFail.grok)
    assert.ok(!uiFail.codex.includes('Codex Acct A'), uiFail.codex)
    assert.ok(uiFail.agy.includes('Could not read') && !uiFail.agy.includes('88%') && !uiFail.agy.includes('75%'), uiFail.agy)
    assert.equal(uiFail.sameNode, true)
    assert.equal(uiFail.val, 'Keep my narrow draft')
    assert.equal(uiFail.overflowX, 0)

    // Step 3: Recovery hits transient cross-account mismatch -> still zero prior account name or numbers!
    mode = 'mismatch'
    await acc.refresh(true)
    const snapMis = { ...(await u.limitsOnly()), via: 'local' }
    checkPrivacy(snapMis, 'mismatch')
    await p.evalJs(`(async () => { window.__usage = ${JSON.stringify(snapMis)}; await loadUsage(true); })()`)
    await sleep(100)
    const uiMis = await p.evalJs(`({
      grok: document.querySelector('#usage [data-uagent="grok"]')?.textContent || '',
      codex: document.querySelector('#usage [data-uagent="codex"]')?.textContent || '',
      agy: document.querySelector('#usage [data-uagent="antigravity"]')?.textContent || '',
      val: document.querySelector(${JSON.stringify(taSel)})?.value || ''
    })`)
    assert.ok(!uiMis.grok.includes('Alice Grok A') && !uiMis.grok.includes('78%') && !uiMis.grok.includes('Pro'), uiMis.grok)
    assert.ok(!uiMis.codex.includes('Codex Acct A') && !uiMis.codex.includes('85%'), uiMis.codex)
    assert.ok(!uiMis.agy.includes('88%'), uiMis.agy)
    assert.equal(uiMis.val, 'Keep my narrow draft')

    // Step 4: Settles cleanly on Account B -> Grok auto Pro (40% left), Codex auto Pro 200 (55% left), Antigravity dedicated GPT; Work <-> Bots & Others draft survive!
    mode = 'acctB'
    await acc.refresh(true)
    const snapB = { ...(await u.limitsOnly()), via: 'local' }
    checkPrivacy(snapB, 'acctB')
    await p.evalJs(`(async () => { window.__usage = ${JSON.stringify(snapB)}; await loadUsage(true); })()`)
    await sleep(100)
    const uiB = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        grok: document.querySelector('#usage [data-uagent="grok"]')?.textContent || '',
        codex: document.querySelector('#usage [data-uagent="codex"]')?.textContent || '',
        gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
        sameNode: ta === window.__taRef,
        val: ta?.value || '',
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.ok(uiB.grok.includes('Pro') && uiB.grok.includes('40% left') && !uiB.grok.includes('Alice Grok A') && !uiB.grok.includes('78%'), uiB.grok)
    assert.ok(uiB.codex.includes('Pro 200') && uiB.codex.includes('55% left') && !uiB.codex.includes('Codex Acct A'), uiB.codex)
    assert.equal(uiB.gptKind, 'dedicated')
    assert.equal(uiB.sameNode, true)
    assert.equal(uiB.val, 'Keep my narrow draft')
    assert.equal(uiB.overflowX, 0)

    // Switch Work -> Bots -> Work with real mouse clicks at 340px
    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    const onBots = await p.evalJs(`({
      grok: document.querySelector('#usage [data-uagent="grok"]')?.textContent || '',
      gptKind: document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.ok(onBots.grok.includes('Pro') && onBots.grok.includes('40% left'), onBots.grok)
    assert.equal(onBots.gptKind, 'dedicated')
    assert.equal(onBots.overflowX, 0)

    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), 'Keep my narrow draft')
    assert.equal(await p.evalJs(`Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)`), 0)
  })
)
