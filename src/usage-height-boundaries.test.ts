// Selective boundary tests for item 1373 batch2b-footer (height stability 2 cases):
// 1. Account lookup failure (!accountsOk): never borrow past/unverified limits, balances, plan names,
//    or account indices; keep safe unreadable placeholders to prevent layout jitter while preserving
//    remaining-usage.json contract, multi-account isolation, and web read-only privacy.
// 2. Comparable row-height stability with .u-k-gpt (dedicated/shared/none) across auto/custom/unverified
//    plan states and narrow 340x640 UX (33 virtual bots, real mouse/keyboard tab switch, Work Others
//    direct input, scroll accessibility, collapsed 5h+weekly and internal GPT preservation).
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createAccounts } from './usage-accounts.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView } from './web.mjs'
import './layout.js'

const L = (globalThis as any).BotLayout
const clean = (e: string[]) => assert.deepEqual(e, [])

const NOW = Date.parse('2027-01-02T08:00:00Z')
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })
const SECRETS = ['alice@secret.example', 'bob@secret.example', 'SuperGrok Heavy', 'acct-agy-1', 'acct-grok-1']
const skipBrowser = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }

test('batch2b-footer backend: !accountsOk withholds unverified limits, balances, plans and account counts while keeping safe unreadable placeholders and contracts', async () => {
  let reply: any = {
    claude: { accounts: [{ id: 'c1', email: 'alice@secret.example' }], activeAccountId: 'c1', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'x1', email: 'alice@secret.example' }], activeAccountId: 'x1', systemDefault: { hasAuth: false } },
    antigravity: { accounts: [{ id: 'acct-agy-1', email: 'alice@secret.example' }], activeAccountId: 'acct-agy-1' },
    grok: { accounts: [{ id: 'acct-grok-1', email: 'alice@secret.example' }, { id: 'acct-grok-2', email: 'bob@secret.example' }], activeAccountId: 'acct-grok-1' },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000, session: win(10, NOW + 3 * HOUR, 300), weekly: win(20), usageMetadata: { readingAccount: { accountId: 'c1' } } },
      codex: { provider: 'codex', status: 'ok', planType: 'plus', updatedAt: NOW - 60000, session: win(15, NOW + 3 * HOUR, 300), weekly: win(25), usageMetadata: { readingAccount: { accountId: 'x1' } } },
      antigravity: {
        provider: 'antigravity', status: 'ok', planType: 'Ultra', updatedAt: NOW - 60000,
        usageMetadata: { readingAccount: { accountId: 'acct-agy-1' } },
        buckets: [
          { id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 12, windowMinutes: 300, resetsAt: NOW + 3 * HOUR },
          { id: 'gemini-weekly', name: 'Gemini Models · Weekly', group: 'Gemini Models', usedPercent: 30, windowMinutes: 10080, resetsAt: NOW + 5 * DAY },
          { id: 'gpt-5h', name: 'GPT-OSS · Five Hour', group: 'GPT-OSS', usedPercent: 40, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }
        ]
      },
      grok: { provider: 'grok', status: 'ok', updatedAt: NOW - 60000, weekly: win(35), usageMetadata: { source: 'oauth', readingAccount: { accountId: 'acct-grok-1' }, loginIdentity: 'alice@secret.example' } },
      deepseek: { provider: 'deepseek', status: 'ok', updatedAt: NOW - 60000, prepaidBalance: { available: true, entries: [{ currencyCode: 'USD', total: 42.5 }] } }
    }
  }

  const acc = createAccounts({
    clock: () => NOW,
    readText: () => '',
    read: async () => {
      if (reply instanceof Error) throw reply
      return structuredClone(reply)
    }
  })
  const liveCredit = { used: 12, limit: 50, start: NOW - 5 * DAY, resetsAt: NOW + 25 * DAY, calls: 3, dbs: 1, at: NOW - 30000 }
  const usage = createUsage({
    roots: { orca: '/nonexistent-bc-b2b', claude: [], codex: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: acc,
    geminiPlan: () => 'Ultra',
    customPlans: () => ({ grok: 'SuperGrok Heavy', deepseek: 'Custom DS' }),
    askGemini: () => 'limits and plan'
  })

  // 1) Healthy baseline
  await acc.refresh(true)
  const okView = acc.providerViews({ now: NOW, geminiPlan: 'Ultra', credit: liveCredit, customPlans: { grok: 'SuperGrok Heavy' }, askGemini: 'limits and plan' })
  const okBy = Object.fromEntries(okView.providers.map((p: any) => [p.id, p]))
  assert.equal(okBy.antigravity.limits.length, 3)
  assert.equal(okBy.antigravity.plan, 'Ultra')
  assert.equal(okBy.grok.plan, 'SuperGrok Heavy')
  assert.equal(okBy.deepseek.money.remaining, 42.5)
  assert.equal(okBy.opencode.money.remaining, 38)

  // 2) Account list lookup fails (!accountsOk)
  reply = new Error('CLI failed for alice@secret.example')
  await acc.refresh(true)
  assert.equal(acc.agyKey, '')
  const failView = acc.providerViews({ now: NOW, geminiPlan: 'Ultra', credit: liveCredit, customPlans: { grok: 'SuperGrok Heavy' }, askGemini: 'limits and plan' })
  const failBy = Object.fromEntries(failView.providers.map((p: any) => [p.id, p]))

  // Non-Claude/Codex providers keep connected placeholder rows with ZERO unverified limits, balances, plans, or account indices
  for (const id of ['antigravity', 'grok', 'deepseek']) {
    const p = failBy[id]
    assert.ok(p, `${id} stays present as safe unreadable placeholder`)
    assert.deepEqual(
      [p.connected, p.unreadable, p.reason, p.plan, p.planSource, p.planReason, p.limits, p.money, p.accounts, p.readAt],
      [true, true, 'Could not read', '', 'none', 'readFailed', [], null, null, 0],
      id
    )
  }
  // OpenCode live local SQLite credit survives independently of orca account list without leaking account plan/limits
  assert.equal(failBy.opencode.money.remaining, 38)
  assert.deepEqual(failBy.opencode.limits, [])
  assert.equal(failBy.opencode.plan, '')
  assert.equal(failBy.opencode.planReason, 'readFailed')

  // Claude & Codex preserve their stale-limits contract while withholding plan names & account counts
  for (const id of ['claude', 'codex']) {
    const p = failBy[id]
    assert.equal(p.unreadable, true, id)
    assert.equal(p.reason, 'Could not read', id)
    assert.equal(p.plan, '', id)
    assert.equal(p.planReason, 'readFailed', id)
    assert.equal(p.accounts, null, id)
    assert.ok(p.limits.length === 2 && p.limits.every((l: any) => l.stale), id)
  }

  // remaining-usage.json contract & web read-only privacy hold
  const aggFail = usage.aggregate({})
  const rem = buildRemainingUsage({ ...aggFail, credit: liveCredit }, { now: NOW, version: '1.3.0' })
  assert.deepEqual(Object.keys(rem.sources).sort(), ['antigravity_claude_gpt', 'antigravity_gemini', 'claude_api_credit', 'claude_subscription', 'codex'])
  assert.equal(rem.sources.antigravity_gemini.readable, false)
  assert.equal(rem.sources.antigravity_claude_gpt.readable, false)
  assert.equal(rem.sources.claude_subscription.readable, true)
  assert.equal(rem.sources.codex.readable, true)
  assert.equal(rem.sources.claude_api_credit.readable, true)

  const webOut = createWebView().reply('usage', aggFail)
  const dump = JSON.stringify({ failView, aggFail, rem, webOut })
  for (const s of SECRETS) assert.ok(!dump.includes(s), `must not leak ${s}`)
  assert.ok(!dump.includes('42.5'), 'must not leak unverified DeepSeek prepaid balance on !accountsOk')

  // 3) Cold-start failure before any good read never fabricates connected rows
  const coldAcc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => { throw new Error('offline') } })
  await coldAcc.refresh(true)
  const coldPv = coldAcc.providerViews({ now: NOW, geminiPlan: 'Ultra', customPlans: { grok: 'SuperGrok Heavy' } })
  assert.deepEqual(coldPv.providers, [])
})

test('batch2b-footer UI: 340x640 narrow tabs, Work Others input, scroll access, collapsed 5h+weekly+GPT, comparable height stability across !accountsOk & GPT modes', skipBrowser, () =>
  withPanel('bc-b2b-ui-', clean, async p => {
    const bots = madeBots(33)
    const cfg = L.read(madeLayout(33, 3, true))
    const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'b2b-33' }), NOW)
    snap.items = [
      item(bots[0].id, 911, 'needs_you', 'Narrow height check', {
        at: NOW - 2 * HOUR, uid: 'ub2b1', eventId: 'eb2b1',
        options: [{ prompt: 'Pick action', options: ['Proceed', 'Wait'], recommended: 0 }]
      }, 'Pick action')
    ]

  const mkLim = (provider: string, window: string, left: number, extra: Record<string, any> = {}) => ({
    provider, window, pool: extra.pool || 'primary', label: extra.label || (window.includes('5h') || window === 'session' ? '5-hour' : 'Weekly'),
    minutes: window.includes('5h') || window === 'session' ? 300 : 10080,
    used: 100 - left, left, resetsAt: NOW + (window.includes('5h') || window === 'session' ? 3 * HOUR : 4 * DAY),
    at: NOW - 60000, stale: !!extra.stale, source: 'orca', pace: null, ...extra
  })

  const makeUsage = ({
    gptMode = 'shared' as 'none' | 'shared' | 'dedicated',
    agyPlan = { plan: '', planSource: 'none', planBy: '', planReason: 'askGeminiOff' },
    failed = false
  } = {}) => {
    const gptLimits = failed || gptMode === 'none' ? []
      : gptMode === 'dedicated'
        ? [
            mkLim('antigravity', 'gpt-5h', 80, { pool: 'extra', label: '5-hour · GPT', poolGroup: 'GPT-OSS', gptPool: 'dedicated' }),
            mkLim('antigravity', 'gpt-weekly', 65, { pool: 'extra', label: 'Weekly · GPT', poolGroup: 'GPT-OSS', gptPool: 'dedicated' })
          ]
        : [
            mkLim('antigravity', '3p-5h', 50, { pool: 'extra', label: 'Claude and GPT models · 5-hour', poolGroup: 'Claude and GPT models', gptPool: 'shared' }),
            mkLim('antigravity', '3p-weekly', 30, { pool: 'extra', label: 'Claude and GPT models · Weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared' })
          ]

    const providers = [
      {
        id: 'claude', name: 'Claude',
        plan: failed ? '' : 'Team (Max 5x)', planSource: failed ? 'none' : 'auto', planBy: failed ? '' : 'claudeConfig', planReason: failed ? 'readFailed' : '',
        connected: true, unreadable: failed, fetching: false, reason: failed ? 'Could not read' : '', readAt: NOW - 60000, source: 'orca',
        accounts: failed ? null : { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: [mkLim('claude', 'session', 85, { stale: failed }), mkLim('claude', 'weekly', 72, { stale: failed })]
      },
      {
        id: 'antigravity', name: 'Antigravity',
        plan: failed ? '' : agyPlan.plan, planSource: failed ? 'none' : agyPlan.planSource, planBy: failed ? '' : agyPlan.planBy, planReason: failed ? 'readFailed' : agyPlan.planReason,
        connected: true, unreadable: failed, fetching: false, reason: failed ? 'Could not read' : '', readAt: failed ? 0 : NOW - 60000, source: 'orca',
        accounts: failed ? null : { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: failed ? [] : [
          mkLim('antigravity', 'gemini-5h', 90, { label: '5-hour · Gemini models' }),
          mkLim('antigravity', 'gemini-weekly', 75, { label: 'Weekly · Gemini models' }),
          ...gptLimits
        ]
      },
      {
        id: 'grok', name: 'Grok',
        plan: failed ? '' : 'SuperGrok Heavy', planSource: failed ? 'none' : 'custom', planBy: failed ? '' : 'layout', planReason: failed ? 'readFailed' : 'notReported',
        connected: true, unreadable: failed, fetching: false, reason: failed ? 'Could not read' : '', readAt: failed ? 0 : NOW - 60000, source: 'orca',
        accounts: failed ? null : { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: failed ? [] : [mkLim('grok', 'weekly', 60)]
      },
      {
        id: 'deepseek', name: 'DeepSeek',
        plan: '', planSource: 'none', planBy: '', planReason: failed ? 'readFailed' : 'noPlanTier',
        connected: true, unreadable: failed, fetching: false, reason: failed ? 'Could not read' : '', readAt: failed ? 0 : NOW - 60000, source: 'orca',
        accounts: failed ? null : { count: 1, active: 1 }, running: { chats: 0, workers: 0 },
        limits: [],
        money: failed ? null : { kind: 'balance', remaining: 42.5, currency: 'USD', estimate: false, label: 'Prepaid balance' }
      }
    ]
    return {
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
      models: [], byAgent: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] },
      limits: providers.flatMap(p => p.limits), plans: failed ? { claude: '' } : { claude: 'Team (Max 5x)' },
      providers, unconnected: [], credit: null, sources: {}, via: 'local'
    }
  }

    await p.boot(snap, { width: 340, height: 640, all: true, usage: makeUsage({ gptMode: 'shared' }) })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)

    // 1) At 340x640, verify collapsed 5h+weekly and shared/dedicated GPT stay visible & Antigravity keeps 0px height stability across plan states under each matching GPT mode
    const planCases = [
      { plan: '', planSource: 'none', planBy: '', planReason: 'askGeminiOff' },
      { plan: 'Google AI Ultra', planSource: 'custom', planBy: 'layout', planReason: 'askGeminiOff' },
      { plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '' }
    ]
    for (const width of [340, 1200]) {
      await p.size(width, width === 340 ? 640 : 960)
      await sleep(60)
      for (const gptMode of ['shared', 'dedicated'] as const) {
        const hs: number[] = []
        for (const agyPlan of planCases) {
          const r = await p.evalJs(`(async () => {
            window.__usage = ${JSON.stringify(makeUsage({ gptMode, agyPlan }))};
            await loadUsage(true);
            const ag = document.querySelector('[data-uagent="antigravity"] > .u-r');
            const gpt = ag?.querySelector('.u-k-gpt');
            const clWins = [...document.querySelectorAll('[data-uagent="claude"] .u-k-l [data-uwin]')].map(e => e.dataset.uwin);
            const agWins = [...document.querySelectorAll('[data-uagent="antigravity"] .u-k-l [data-uwin]')].map(e => e.dataset.uwin);
            const gptWins = [...document.querySelectorAll('[data-uagent="antigravity"] .u-k-gpt [data-uwin]')].map(e => e.dataset.uwin);
            const rr = ag.getBoundingClientRect();
            const gr = gpt ? gpt.getBoundingClientRect() : null;
            const childClips = gpt ? [...gpt.querySelectorAll('.u-gpt-hd, .u-gpt-item')].some(c => {
              const cr = c.getBoundingClientRect();
              return cr.height <= 0 || cr.bottom > rr.bottom + 1 || cr.right > rr.right + 1;
            }) : true;
            return {
              h: Math.round(rr.height),
              gptKind: gpt?.dataset.ugpt || '',
              gptClipped: !gr || gr.height <= 0 || childClips || getComputedStyle(gpt).overflowY === 'hidden',
              clWins, agWins, gptWins,
              overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            };
          })()`)
          assert.equal(r.overflow, 0, `no overflow at ${width}px (${gptMode})`)
          assert.equal(r.gptKind, gptMode)
          assert.equal(r.gptClipped, false, `.u-k-gpt not clipped at ${width}px (${gptMode})`)
          assert.deepEqual(r.clWins, ['session', 'weekly'])
          assert.deepEqual(r.agWins, ['gemini-5h', 'gemini-weekly'])
          assert.equal(r.gptWins.length, 2)
          hs.push(r.h)
        }
        assert.equal(new Set(hs).size, 1, `Antigravity 0px height stability across unverified/custom/auto under ${gptMode} GPT at ${width}px: ${JSON.stringify(hs)}`)
      }

      // 2) Transition ok (none GPT) -> !accountsOk (list failed) keeps 0px row-height stability for Antigravity, Grok, and DeepSeek with zero leaked data
      const okBox = await p.evalJs(`(async () => {
        window.__usage = ${JSON.stringify(makeUsage({ gptMode: 'none', failed: false }))};
        await loadUsage(true);
        const ids = ['claude', 'antigravity', 'grok', 'deepseek'];
        return Object.fromEntries(ids.map(id => [id, Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height)]));
      })()`)
      const failCheck = await p.evalJs(`(async () => {
        window.__usage = ${JSON.stringify(makeUsage({ gptMode: 'none', failed: true }))};
        await loadUsage(true);
        const ids = ['claude', 'antigravity', 'grok', 'deepseek'];
        return {
          hs: Object.fromEntries(ids.map(id => [id, Math.round(document.querySelector('[data-uagent="' + id + '"] > .u-r').getBoundingClientRect().height)])),
          staleCount: document.querySelectorAll('#usage .u-r.stale').length,
          agyGptText: document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.textContent || '',
          agyGptKind: document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.dataset.ugpt || '',
          usageText: document.querySelector('#usage')?.textContent || '',
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`)
      assert.equal(failCheck.overflow, 0, `no overflow on !accountsOk at ${width}px`)
      assert.equal(failCheck.staleCount, 4, `all 4 rows dimmed on !accountsOk at ${width}px`)
      assert.equal(failCheck.agyGptKind, 'none')
      assert.match(failCheck.agyGptText, /Could not read/)
      assert.ok(!failCheck.agyGptText.includes('0%'), 'unreadable GPT never shows 0%')
      assert.ok(!failCheck.usageText.includes('SuperGrok Heavy'), 'custom plan withheld on !accountsOk')
      assert.ok(!failCheck.usageText.includes('42.50'), 'prepaid balance withheld on !accountsOk')
      assert.deepEqual(failCheck.hs, okBox, `0px row-height drift from ok to !accountsOk at ${width}px`)
    }

    // 3) Narrow 340x640 real mouse + keyboard interaction: tabs (Bots <-> Work), scroll access, and Work Others direct input stay unobstructed across live !accountsOk update
    await p.size(340, 640)
    await sleep(60)
    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !!document.querySelector('#now .dq .opt-other-in')`)

    // Real click + real keyboard input into Work Others textarea
    const taSel = '#now .dq[data-task="t:ub2b1"] .opt-other-in'
    await p.press(taSel, 0, .5, .5)
    await p.send('Input.insertText', { text: 'Narrow 340px draft ok' })
    await sleep(50)

    // Verify footer does not overlap focused input, scrolling reaches the footer and back, and live !accountsOk update keeps tab & draft intact
    const beforeRefresh = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      const u = document.querySelector('#usage');
      const tr = ta.getBoundingClientRect(), ur = u.getBoundingClientRect();
      window.__taB2b = ta;
      return {
        val: ta.value,
        focused: document.activeElement === ta,
        footerCoversInput: ur.top < tr.bottom && ur.bottom > tr.top,
        scrollMax: Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      };
    })()`)
    assert.equal(beforeRefresh.val, 'Narrow 340px draft ok')
    assert.equal(beforeRefresh.focused, true)
    assert.equal(beforeRefresh.footerCoversInput, false, 'Usage footer must not overlap Work Others input at 340x640')
    assert.ok(beforeRefresh.scrollMax > 0, 'page is scrollable at 340x640')

    // Scroll to footer, trigger !accountsOk refresh, verify footer reachable, then scroll back & keyboard-switch Work -> Bots -> Work
    const scrollCheck = await p.evalJs(`(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      window.__usage = ${JSON.stringify(makeUsage({ gptMode: 'shared', failed: true }))};
      await loadUsage(true);
      const ur = document.querySelector('#usage').getBoundingClientRect();
      const footerVisibleAfterScroll = ur.top < window.innerHeight && ur.bottom > 0;
      window.scrollTo(0, 0);
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        footerVisibleAfterScroll,
        sameNode: ta === window.__taB2b,
        draftKept: ta?.value || '',
        overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      };
    })()`)
    assert.equal(scrollCheck.footerVisibleAfterScroll, true)
    assert.equal(scrollCheck.sameNode, true)
    assert.equal(scrollCheck.draftKept, 'Narrow 340px draft ok')
    assert.equal(scrollCheck.overflow, 0)

    // Keyboard tab switch: focus #tab-now, ArrowLeft -> #tab-map (Bots), ArrowRight -> #tab-now (Work)
    await p.evalJs(`document.querySelector('#tab-now').focus(); 0`)
    await p.key('ArrowLeft')
    await p.waitFor(`ui.tab === 'map'`)
    assert.equal(await p.evalJs(`document.querySelectorAll('#usage .u-r-wrap').length`), 4)
    await p.key('ArrowRight')
    await p.waitFor(`ui.tab === 'now'`)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), 'Narrow 340px draft ok')
  }))
