// Shared Usage footer placement and lifecycle across Bots and Work, 33 synthetic bots,
// real mouse/wheel/keyboard input, height-increase resilience, hideUsage/tabOrder,
// detail & question input non-obstruction, narrow/low/zoom viewports, center tab, and web view.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createWebView, webPage } from './web.mjs'
import { readFileSync } from 'node:fs'
import './layout.js'
import './prefs.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const P = (globalThis as any).BotPrefs
const NOW = Date.parse('2027-01-02T05:30:00Z')
const HOUR = 3600000, DAY = 24 * HOUR

function snap33() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'footer-33' }), NOW)
  // Add active decisions, running tasks, and closed tasks on Work so both tabs have realistic height.
  snap.items = [
    item(bots[0].id, 101, 'needs_you', 'Approve footer layout rollout', {
      at: NOW - 2 * HOUR, uid: 'u101',
      options: [{ prompt: 'Ship the shared Usage footer?', options: ['Approve', 'Hold'], recommended: 0 }]
    }, 'Ship the shared Usage footer?'),
    item(bots[1].id, 102, 'needs_you', 'Choose rollout window', {
      at: NOW - 3 * HOUR, uid: 'u102',
      options: [{ prompt: 'Which window?', options: ['Morning', 'Evening'] }]
    }, 'Which window?'),
    ...bots.slice(2, 12).map((b: any, i: number) =>
      item(b.id, 200 + i, i < 5 ? 'in_progress' : 'waiting', `Synthetic task #${i + 1}`, { at: NOW - (i + 1) * 1800000 }))
  ]
  snap.workers = bots.slice(2, 7).map((b: any, i: number) =>
    [b.id, 200 + i, `Worker task ${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-foot-${i + 1}`])
  snap.busy = [bots[2].id, bots[3].id]
  return { bots, snap }
}

// Synthetic usage payload with 5h + weekly + extra/3p (internal GPT) pools and 33 bots in By bot.
function usage33(bots: { id: string, name: string }[], { tallExtra = false } = {}) {
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i >= 18 ? [Math.round(v / 6), 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const providers: any[] = [
    {
      id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 2, active: 1 }, running: { chats: 2, workers: 3 }, money: null,
      limits: [
        { provider: 'claude', window: 'session', label: '5-hour', minutes: 300, used: 38, left: 62, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 65, left: 35, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: { runsOut: true, hoursLeft: 40, beforeResetHours: 56, hoursToReset: 96, ratePerHour: 0.9 } },
        { provider: 'claude', window: 'fableWeekly', label: 'Weekly · Extra', minutes: 10080, used: 20, left: 80, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'codex', name: 'Codex', plan: 'Pro', connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 2 }, money: null,
      limits: [
        { provider: 'codex', window: 'session', label: '5-hour', minutes: 300, used: 25, left: 75, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'codex', window: 'weekly', label: 'Weekly', minutes: 10080, used: 42, left: 58, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: { runsOut: false, hoursLeft: null, beforeResetHours: 0, hoursToReset: 120, ratePerHour: 0.3 } }
      ]
    },
    {
      id: 'antigravity', name: 'Antigravity', plan: 'Ultra', connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'agy',
      accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
      limits: [
        { provider: 'antigravity', window: 'gemini-5h', label: '5-hour · Gemini', minutes: 300, used: 14, left: 86, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'agy', pace: null },
        { provider: 'antigravity', window: 'gemini-weekly', label: 'Weekly · Gemini', minutes: 10080, used: 22, left: 78, resetsAt: NOW + 6 * DAY, at: NOW - 60000, stale: false, source: 'agy', pace: null },
        { provider: 'antigravity', window: '3p-5h', label: '5-hour · Claude & GPT models', minutes: 300, used: 44, left: 56, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'agy', pace: null },
        { provider: 'antigravity', window: '3p-weekly', label: 'Weekly · Claude & GPT models', minutes: 10080, used: 71, left: 29, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'agy', pace: { runsOut: true, hoursLeft: 30, beforeResetHours: 90, hoursToReset: 120, ratePerHour: 1.0 } }
      ]
    }
  ]
  if (tallExtra) {
    for (const [id, name] of [['opencode', 'OpenCode'], ['cursor', 'Cursor'], ['copilot', 'Copilot'], ['kimi', 'Kimi'], ['grok', 'Grok']]) {
      providers.push({
        id, name, plan: 'Team', connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'orca',
        accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
        limits: [
          { provider: id, window: 'session', label: '5-hour', minutes: 300, used: 30, left: 70, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
          { provider: id, window: 'weekly', label: 'Weekly', minutes: 10080, used: 45, left: 55, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
        ]
      })
    }
  }
  const byAgent = [
    { id: 'claude', today: [60000, 20000, 80000, 5000], week: [120000, 40000, 160000, 10000], hours: h(85000), days: d(170000), models: [{ id: 'claude-opus-5-6', today: [60000, 20000, 80000, 5000], week: [120000, 40000, 160000, 10000], hours: h(85000), days: d(170000) }] },
    { id: 'codex', today: [30000, 8000, 6000, 0], week: [60000, 16000, 12000, 0], hours: h(38000), days: d(76000), models: [{ id: 'gpt-6.3-astra', today: [30000, 8000, 6000, 0], week: [60000, 16000, 12000, 0], hours: h(38000), days: d(76000) }] },
    { id: 'antigravity', today: [24000, 6000, 3000, 0], week: [48000, 12000, 6000, 0], hours: h(30000), days: d(60000), models: [{ id: 'Gemini 4 Neon', today: [24000, 6000, 3000, 0], week: [48000, 12000, 6000, 0], hours: h(30000), days: d(60000) }] }
  ]
  const agents = bots.map((b, i) => ({
    bot: b.id,
    today: [4000 - i * 80, 1000, 500, 200],
    week: [8000 - i * 160, 2000, 1000, 400],
    chat: 2000, worker: 3200 - i * 80,
    models: {},
    byAgent: { claude: { today: [2500 - i * 40, 600, 0, 200], week: [5000 - i * 80, 1200, 0, 400] }, codex: { today: [1500 - i * 40, 400, 0, 0], week: [3000 - i * 80, 800, 0, 0] } }
  }))
  const comparisons = {
    claude: [
      { number: 1, active: true, limits: [{ window: 'session', minutes: 300, left: 62, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, expiresAt: NOW + 10 * 60000 }, { window: 'weekly', minutes: 10080, left: 35, resetsAt: NOW + 4 * DAY, at: NOW - 60000, expiresAt: NOW + 10 * 60000 }] },
      { number: 2, active: false, limits: [{ window: 'weekly', minutes: 10080, left: 82, resetsAt: NOW + 6 * DAY, at: NOW - 3600000, observed: true }] }
    ]
  }
  return {
    v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: Math.floor(NOW / HOUR) * HOUR - 23 * HOUR, from7d: NOW - 7 * DAY,
    models: byAgent.flatMap(a => a.models.map(m => ({ id: m.id, provider: a.id, hours: m.hours, days: m.days }))),
    byAgent, agents,
    totals: { today: [114000, 34000, 89000, 5000], week: [228000, 68000, 178000, 10000] },
    limits: providers.flatMap(p => p.limits),
    plans: Object.fromEntries(providers.map(p => [p.id, p.plan])),
    providers,
    unconnected: [{ id: 'deepseek', name: 'DeepSeek' }, { id: 'minimax', name: 'MiniMax' }],
    comparisons,
    credit: null,
    sources: { claude: 4, codex: 2, antigravity: 2 },
    via: 'local'
  }
}

function botDetailFor(bot: string, range = '24h') {
  const m = range === '7d' ? 2 : 1
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  return {
    bot, range, at: NOW, from24h: NOW - DAY, hour0: Math.floor(NOW / HOUR) * HOUR - 23 * HOUR, from7d: NOW - 7 * DAY,
    total: 10000 * m, grandTotal: 153000 * m, share: 0.07,
    split: { chat: 4000 * m, worker: 6000 * m, unmatched: 0 },
    totals: [8000 * m, 2000 * m, 1000 * m, 0],
    hours: h(10000 * m), days: d(10000 * m),
    byAgent: [{ id: 'claude', u: [8000 * m, 2000 * m, 1000 * m, 0], hours: h(10000 * m), days: d(10000 * m), models: [{ id: 'claude-opus-5-6', u: [8000 * m, 2000 * m, 1000 * m, 0], hours: h(10000 * m), days: d(10000 * m) }] }],
    models: [{ id: 'claude-opus-5-6', agent: 'claude', tokens: 10000 * m, u: [8000 * m, 2000 * m, 1000 * m, 0], hasKinds: true }],
    chats: [{ title: 'Home', home: true, deleted: false, token: 'tok-' + bot, agents: ['claude'], models: [{ id: 'claude-opus-5-6', tokens: 4000 * m }], tokens: 4000 * m, u: [3000 * m, 1000 * m, 0, 0], lastAt: NOW - 60000 }],
    workers: Array.from({ length: 8 }, (_, i) => ({ dispatchId: 'dw-' + i, bot, number: 200 + i, title: `Detail worker #${i + 1}`, status: 'Completed', agents: ['claude'], models: [{ id: 'claude-opus-5-6', tokens: 750 * m }], tokens: 750 * m, u: [600 * m, 150 * m, 0, 0], lastAt: NOW - (i + 1) * 60000 })),
    unmatched: null
  }
}

const botDetailPatch = (detail: any) => `
  { const _origReq = orca.plugin.request.bind(orca.plugin);
    orca.plugin.request = async (n, a, o) => {
      if (n === 'usageBot') { __reqs.push([n, a]); return ${JSON.stringify(detail)}; }
      return _origReq(n, a, o);
    };
  }
`

test('shared Usage footer on Bots and Work: single DOM, zero extra fetches, state preserved, height growth safe (33 bots)', skipBrowser, () =>
  withPanel('bc-footer-33-', clean, async p => {
    const { bots, snap } = snap33()
    const u = usage33(bots)
    const uTall = usage33(bots, { tallExtra: true })
    await p.boot(snap, {
      width: 1400, height: 900, all: true, usage: u,
      script: botDetailPatch(botDetailFor(bots[0].id))
    })
    await p.waitFor(`!!document.querySelector('#usage [data-uexpand="claude"]')`)
    await p.rest()

    // 1. Single #usage DOM node as last child of .views (outside #mapview)
    const init = await p.evalJs(`(() => {
      window.__usageNodeRef = document.querySelector('#usage');
      const u = window.__usageNodeRef;
      const views = document.querySelector('.views');
      const mapEl = document.querySelector('#map');
      const ur = u.getBoundingClientRect(), mr = mapEl.getBoundingClientRect();
      return {
        count: document.querySelectorAll('#usage').length,
        parentClass: u.parentElement.className,
        isLast: views.lastElementChild === u,
        insideMapview: document.querySelector('#mapview').contains(u),
        visible: !u.hidden && ur.width > 0 && ur.height > 0,
        belowMap: ur.top >= mr.bottom - 1,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.deepEqual(init, { count: 1, parentClass: 'views', isLast: true, insideMapview: false, visible: true, belowMap: true, overflowX: 0 })

    // 2. Real mouse clicks inside #usage: expand Claude & Antigravity, open unconnected list, select first bot, expand "+N more" workers
    const clickEl = async (sel: string) => {
      await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }); 0`)
      await sleep(80)
      await p.press(sel, 0, .5, .5)
      await sleep(120)
    }
    await clickEl('#usage [data-uexpand="claude"]')
    await clickEl('#usage [data-uexpand="antigravity"]')
    await clickEl('#usage [data-uwhich="1"]')
    await clickEl(`#usage [data-ubot="${bots[0].id}"]`)
    await p.waitFor(`!!document.querySelector('#usage [data-ubdet="${bots[0].id}"] [data-ubmore="workers"]')`)
    await clickEl(`#usage [data-ubdet="${bots[0].id}"] [data-ubmore="workers"]`)
    await sleep(100)

    // Snapshot request counts before tab switching
    const beforeReqs = await p.evalJs(`({ usage: __reqs.filter(r => r[0] === 'usage').length, usageBot: __reqs.filter(r => r[0] === 'usageBot').length })`)

    // 3. Switch Bots -> Work -> Bots -> Work using REAL mouse & keyboard
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(60)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !document.querySelector('#now').hidden`)
    await sleep(120)

    const onWork = await p.evalJs(`(() => {
      const u = document.querySelector('#usage');
      const nowR = document.querySelector('#now').getBoundingClientRect();
      const uR = u.getBoundingClientRect();
      return {
        sameNode: u === window.__usageNodeRef,
        count: document.querySelectorAll('#usage').length,
        visible: !u.hidden && uR.width > 0 && uR.height > 0,
        belowNow: uR.top >= nowR.bottom - 1,
        claudeOpen: !!u.querySelector('[data-uexp-body="claude"]'),
        agyOpen: !!u.querySelector('[data-uexp-body="antigravity"]'),
        unconnOpen: !!u.querySelector('.u-unconn'),
        botDetOpen: !!u.querySelector('[data-ubdet="${bots[0].id}"]'),
        workersExpanded: u.querySelectorAll('[data-ubdet="${bots[0].id}"] .u-bd-row').length >= 9,
        usageReqs: __reqs.filter(r => r[0] === 'usage').length,
        usageBotReqs: __reqs.filter(r => r[0] === 'usageBot').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(onWork.sameNode, true)
    assert.equal(onWork.count, 1)
    assert.equal(onWork.visible, true)
    assert.equal(onWork.belowNow, true)
    assert.equal(onWork.claudeOpen, true)
    assert.equal(onWork.agyOpen, true)
    assert.equal(onWork.unconnOpen, true)
    assert.equal(onWork.botDetOpen, true)
    assert.equal(onWork.workersExpanded, true)
    assert.equal(onWork.usageReqs, beforeReqs.usage, 'tab switch must not trigger extra usage request')
    assert.equal(onWork.usageBotReqs, beforeReqs.usageBot, 'tab switch must not trigger extra usageBot request')
    assert.equal(onWork.overflowX, 0)

    // Keyboard tab switch back to Bots (ArrowLeft on focused tab button) and back to Work (ArrowRight)
    await p.key('ArrowLeft')
    await p.waitFor(`ui.tab === 'map' && !document.querySelector('#mapview').hidden`)
    await p.rest()
    await p.key('ArrowRight')
    await p.waitFor(`ui.tab === 'now' && !document.querySelector('#now').hidden`)
    await sleep(100)

    const afterKeys = await p.evalJs(`({
      sameNode: document.querySelector('#usage') === window.__usageNodeRef,
      usageReqs: __reqs.filter(r => r[0] === 'usage').length,
      usageBotReqs: __reqs.filter(r => r[0] === 'usageBot').length,
      claudeOpen: !!document.querySelector('#usage [data-uexp-body="claude"]'),
      botDetOpen: !!document.querySelector('#usage [data-ubdet="${bots[0].id}"]')
    })`)
    assert.deepEqual(afterKeys, {
      sameNode: true,
      usageReqs: beforeReqs.usage,
      usageBotReqs: beforeReqs.usageBot,
      claudeOpen: true,
      botDetOpen: true
    })

    // 4. Verify NO duplicate click listener on #usage after multiple tab switches:
    // clicking Claude row once collapses it cleanly (if duplicate listeners existed, 2x toggle would leave it open).
    await clickEl('#usage [data-uexpand="claude"]')
    assert.equal(await p.evalJs(`!!document.querySelector('#usage [data-uexp-body="claude"]')`), false, 'single click collapsed Claude drawer (no duplicate listeners)')

    // 5. Height increase resilience on Work (simulating 5h + weekly + internal GPT + more providers growing #usage by hundreds of px):
    // Verify decision buttons above #usage shift by 0px and #usage has zero vertical clipping.
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(60)
    const beforeGrow = await p.evalJs(`(() => {
      const dq = document.querySelector('#now .dq .opt');
      const u = document.querySelector('#usage');
      const dr = dq.getBoundingClientRect(), ur = u.getBoundingClientRect();
      return { optTop: Math.round(dr.top + scrollY), optBottom: Math.round(dr.bottom + scrollY), uTop: Math.round(ur.top + scrollY), uH: Math.round(ur.height) };
    })()`)
    await p.evalJs(`(async()=>{ window.__usage = ${JSON.stringify(uTall)}; await loadUsage(true); })()`)
    await sleep(120)
    // Also inject a synthetic tall multi-bar block inside #usage to simulate future 5h+weekly+GPT growth (+420px)
    await p.evalJs(`(() => {
      const extra = document.createElement('div');
      extra.id = 'sim-tall-limits';
      extra.style.height = '420px';
      document.querySelector('#usage .u-tb').append(extra);
    })()`)
    await sleep(100)
    const afterGrow = await p.evalJs(`(() => {
      const dq = document.querySelector('#now .dq .opt');
      const u = document.querySelector('#usage');
      const dr = dq.getBoundingClientRect(), ur = u.getBoundingClientRect();
      return {
        optTop: Math.round(dr.top + scrollY),
        optBottom: Math.round(dr.bottom + scrollY),
        uTop: Math.round(ur.top + scrollY),
        uH: Math.round(ur.height),
        uOverflowY: getComputedStyle(u).overflowY,
        clipped: u.scrollHeight > u.clientHeight + 2,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(afterGrow.optTop, beforeGrow.optTop, 'Work decision button top must move 0px when #usage grows')
    assert.equal(afterGrow.optBottom, beforeGrow.optBottom, 'Work decision button bottom must move 0px when #usage grows')
    assert.ok(afterGrow.uH > beforeGrow.uH + 350, `Usage height should grow freely (${beforeGrow.uH} -> ${afterGrow.uH})`)
    assert.equal(afterGrow.uOverflowY, 'visible')
    assert.equal(afterGrow.clipped, false)
    assert.equal(afterGrow.overflowX, 0)

    // 6. Question input / typing safety: Escape inside an input/textarea must NOT close uSelectedBot or steal focus into #usage
    await p.evalJs(`(() => {
      const ta = document.createElement('textarea');
      ta.id = 'sim-q-input';
      document.querySelector('#now .dq').append(ta);
      ta.focus();
    })()`)
    await p.key('Escape')
    await sleep(80)
    const afterEscInput = await p.evalJs(`({
      activeId: document.activeElement?.id,
      botDetStillOpen: !!document.querySelector('#usage [data-ubdet="${bots[0].id}"]')
    })`)
    assert.deepEqual(afterEscInput, { activeId: 'sim-q-input', botDetStillOpen: true })
    await p.evalJs(`document.querySelector('#sim-q-input')?.remove(); 0`)

    // 7. Work Timeline (#day) mode also shows #usage below #day
    await p.evalJs(`takePrefs({ timeline: 'on' }); 0`)
    await sleep(80)
    await p.press('#day-choice [data-day="timeline"]', 0, .5, .5)
    await p.waitFor(`!document.querySelector('#day').hidden`)
    await sleep(100)
    const onDay = await p.evalJs(`(() => {
      const dayR = document.querySelector('#day').getBoundingClientRect();
      const uR = document.querySelector('#usage').getBoundingClientRect();
      return { visible: uR.width > 0 && uR.height > 0, belowDay: uR.top >= dayR.bottom - 1, overflowX: document.documentElement.scrollWidth - innerWidth };
    })()`)
    assert.deepEqual(onDay, { visible: true, belowDay: true, overflowX: 0 })

    // 8. Bots List modes (compact, first, detailed) + real wheel scroll into #usage:
    // #bot-tools and #bot-now sticky headers must NOT overlap #usage once scrolled down to #usage
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    for (const look of ['compact', 'first', 'detailed']) {
      await p.evalJs(`takePrefs({ botView: 'list', listLook: ${JSON.stringify(look)} }); 0`)
      await sleep(120)
      await p.evalJs(`document.querySelector('#usage').scrollIntoView({ block: 'start' }); 0`)
      await sleep(100)
      const listCheck = await p.evalJs(`(() => {
        const u = document.querySelector('#usage').getBoundingClientRect();
        const bl = document.querySelector('#bot-list').getBoundingClientRect();
        const bt = document.querySelector('#bot-tools').getBoundingClientRect();
        const bn = document.querySelector('#bot-now');
        const bnr = bn && !bn.hidden ? bn.getBoundingClientRect() : null;
        return {
          visible: u.width > 0 && u.height > 0,
          belowList: u.top >= bl.bottom - 1,
          toolsOverlap: Math.max(0, Math.min(bt.bottom, u.bottom) - Math.max(bt.top, u.top)),
          nowOverlap: bnr ? Math.max(0, Math.min(bnr.bottom, u.bottom) - Math.max(bnr.top, u.top)) : 0,
          overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
        };
      })()`)
      assert.equal(listCheck.visible, true, look)
      assert.equal(listCheck.belowList, true, look)
      assert.equal(listCheck.toolsOverlap, 0, `${look}: sticky #bot-tools must not cover #usage`)
      assert.equal(listCheck.nowOverlap, 0, `${look}: sticky #bot-now must not cover #usage`)
      assert.equal(listCheck.overflowX, 0, look)
    }

    // 9. Detail panel open on wide (1400), ultra-wide (2128), and narrow fullscreen (360) on BOTH tabs: 0px overlap
    await p.evalJs(`takePrefs({ botView: 'map' }); scrollTo(0, 0); 0`)
    await p.rest()
    await p.evalJs(`openDetail(${JSON.stringify(bots[0].id)}); 0`)
    await sleep(250)
    for (const [w, h] of [[1400, 900], [2128, 900]]) {
      await p.size(w, h)
      await sleep(200)
      for (const tab of ['map', 'now']) {
        await p.evalJs(`tabTo(${JSON.stringify(tab)}); 0`)
        await sleep(120)
        const ov = await p.evalJs(`(() => {
          const u = document.querySelector('#usage').getBoundingClientRect();
          const d = document.querySelector('#detail').getBoundingClientRect();
          const ox = Math.max(0, Math.min(u.right, d.right) - Math.max(u.left, d.left));
          const oy = Math.max(0, Math.min(u.bottom, d.bottom) - Math.max(u.top, d.top));
          return { overlap: ox > 0 && oy > 0 ? Math.round(ox * oy) : 0, uW: Math.round(u.width), overflowX: document.documentElement.scrollWidth - innerWidth };
        })()`)
        assert.equal(ov.overlap, 0, `${w}x${h} ${tab}: detail overlaps usage`)
        assert.ok(ov.uW > 0, `${w}x${h} ${tab}`)
        assert.equal(ov.overflowX, 0, `${w}x${h} ${tab}`)
      }
    }
    // Narrow fullscreen detail hides .views (including #usage); Back restores it
    await p.size(360, 640)
    await sleep(200)
    assert.equal(await p.evalJs(`document.body.classList.contains('full') && document.querySelector('#usage').offsetWidth === 0`), true)
    await p.press('#back', 0, .5, .5)
    await sleep(200)
    assert.equal(await p.evalJs(`!document.body.classList.contains('full') && document.querySelector('#usage').offsetWidth > 0`), true)
  })
)

test('hideUsage, read.usage off, tabOrder usageFirst, boot on Work, narrow/low/zoom layouts', skipBrowser, () =>
  withPanel('bc-footer-opts-', clean, async p => {
    const { bots, snap } = snap33()
    const u = usage33(bots)
    // Boot directly on Work with hideUsage=on: 0 usage requests, #usage hidden & empty
    await p.boot(snap, {
      width: 1200, height: 800, all: true, usage: u,
      stored: { 'prefs:v1': { v: 1, open: 'work', hideUsage: 'on', usage: 'full', prompts: 'off' } }
    })
    await sleep(150)
    const hiddenBoot = await p.evalJs(`({
      tab: ui.tab,
      hidden: document.querySelector('#usage').hidden,
      display: getComputedStyle(document.querySelector('#usage')).display,
      empty: document.querySelector('#usage').innerHTML === '',
      usageReqs: __reqs.filter(r => r[0] === 'usage').length
    })`)
    assert.deepEqual(hiddenBoot, { tab: 'now', hidden: true, display: 'none', empty: true, usageReqs: 0 })

    // Live usage event & tab switch while hideUsage=on must still do 0 usage requests
    await p.evalJs(`__live({ usage: 1 }); tabTo('map'); tabTo('now'); 0`)
    await sleep(150)
    assert.equal(await p.evalJs(`__reqs.filter(r => r[0] === 'usage').length`), 0)

    // Turn hideUsage off while on Work: #usage appears immediately on Work without switching tabs
    await p.evalJs(`choosePref({ hideUsage: 'off' }); 0`)
    await p.waitFor(`!document.querySelector('#usage').hidden && !!document.querySelector('#usage [data-uexpand="claude"]')`)
    assert.equal(await p.evalJs(`ui.tab`), 'now')
    assert.ok(await p.evalJs(`document.querySelector('#usage').getBoundingClientRect().width > 0`))

    // tabOrder: usageFirst places #usage first in .views above BOTH Work and Bots, then default puts it back at bottom
    await p.evalJs(`choosePref({ tabOrder: 'usageFirst' }); 0`)
    await sleep(100)
    const firstOnWork = await p.evalJs(`(() => {
      const views = document.querySelector('.views'), u = document.querySelector('#usage');
      return { first: views.firstElementChild === u, aboveNow: u.getBoundingClientRect().bottom <= document.querySelector('#now').getBoundingClientRect().top + 1 };
    })()`)
    assert.deepEqual(firstOnWork, { first: true, aboveNow: true })
    await p.evalJs(`tabTo('map'); document.querySelector('#mapview').scrollIntoView({ block: 'start' }); 0`)
    await p.rest()
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(60)
    const firstOnBots = await p.evalJs(`(() => {
      const views = document.querySelector('.views'), u = document.querySelector('#usage');
      return { first: views.firstElementChild === u, aboveMap: u.getBoundingClientRect().bottom <= document.querySelector('#mapview').getBoundingClientRect().top + 1 };
    })()`)
    assert.deepEqual(firstOnBots, { first: true, aboveMap: true })
    await p.evalJs(`choosePref({ tabOrder: 'default' }); 0`)
    await sleep(100)
    assert.equal(await p.evalJs(`document.querySelector('.views').lastElementChild === document.querySelector('#usage')`), true)

    // Narrow widths, low heights, large fontSize & browser zoom (150%, 200%) on both tabs
    for (const [w, h, fs, zoom] of [
      [300, 520, 'normal', 1],
      [340, 420, 'large', 1],
      [639, 480, 'large', 1],
      [900, 500, 'normal', 1.5],
      [1200, 720, 'large', 2]
    ] as const) {
      await p.size(Math.round(w / zoom), Math.round(h / zoom))
      await p.evalJs(`takePrefs({ fontSize: ${JSON.stringify(fs)} }); 0`)
      await sleep(160)
      for (const tab of ['map', 'now']) {
        await p.evalJs(`tabTo(${JSON.stringify(tab)}); 0`)
        await sleep(140)
        const m = await p.evalJs(`(() => {
          const u = document.querySelector('#usage'), r = u.getBoundingClientRect();
          return {
            w: Math.round(r.width), h: Math.round(r.height),
            overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            clipped: u.scrollHeight > u.clientHeight + 2
          };
        })()`)
        assert.ok(m.w > 0 && m.h > 0, `${w}x${h} fs=${fs} zoom=${zoom} ${tab}`)
        assert.equal(m.overflowX, 0, `${w}x${h} fs=${fs} zoom=${zoom} ${tab}: horizontal overflow ${m.overflowX}`)
        assert.equal(m.clipped, false, `${w}x${h} fs=${fs} zoom=${zoom} ${tab}: vertical clipping`)
      }
    }

    // read.usage off hides #usage on both tabs
    await p.evalJs(`choosePref({ usage: 'off' }); 0`)
    await sleep(100)
    assert.equal(await p.evalJs(`document.querySelector('#usage').hidden && document.querySelector('#usage').innerHTML === ''`), true)
    await p.evalJs(`tabTo('map'); 0`)
    await sleep(80)
    assert.equal(await p.evalJs(`document.querySelector('#usage').hidden`), true)
  })
)

test('web view shows shared Usage footer on both Bots and Work, keeps read-only and offline bar clearance', skipBrowser, async () => {
  const { bots, snap } = snap33()
  const u = usage33(bots)
  const web = createWebView()
  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  let usageCount = 0
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-footer-web-',
    windowSize: '1200,800',
    extraHandler: async (req, res) => {
      const url = (req.url || '/').split('?')[0]
      if (url === '/' || url === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(pageHtml); return true
      }
      if (url === '/api/session') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'bc=1; SameSite=Strict; Path=/' })
        res.end(JSON.stringify({ csrf: 'tok', usageDetails: false, usageDetailsGen: 1 })); return true
      }
      if (url === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
        res.write(`event: hello\ndata: ${JSON.stringify({ boot: 'b1', live: { mode: 'files', label: 'Live' }, usageDetails: false, usageDetailsGen: 1 })}\n\n`)
        return true
      }
      if (url === '/api/request') {
        let body = ''; for await (const chunk of req) body += chunk
        const { name } = JSON.parse(body)
        let out: any = null
        if (name === 'snapshot') out = web.reply('snapshot', snap)
        else if (name === 'status') out = { source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, version: '1.3.0' }
        else if (name === 'usage') { usageCount++; out = web.reply('usage', u) }
        else if (name === 'plans') out = { plans: {} }
        else if (name === 'messages') out = { changed: false }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(out)); return true
      }
      return false
    }
  })
  try {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
    await c.send('Page.navigate', { url: c.baseUrl + '/' })
    const waitFor = async (expr: string, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await c.evalJs(`!!(${expr})`)) return; throw Error('never: ' + expr) }
    await waitFor(`window.__bcBoot && document.querySelector('#usage [data-uexpand="claude"]')`)
    const before = usageCount
    // Switch to Work on Web view via real click
    const pt = await c.evalJs(`(() => { const r = document.querySelector('#tab-now').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', buttons: 1, clickCount: 1 })
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
    await waitFor(`!document.querySelector('#now').hidden`)
    await sleep(120)
    const webState = await c.evalJs(`(() => {
      const u = document.querySelector('#usage'), nowR = document.querySelector('#now').getBoundingClientRect(), uR = u.getBoundingClientRect();
      // Check offline clearance CSS rule when data-web-conn !== live
      document.documentElement.dataset.webConn = 'unreachable';
      const padOffline = parseFloat(getComputedStyle(document.querySelector('#app')).paddingBottom);
      document.documentElement.dataset.webConn = 'live';
      const padLive = parseFloat(getComputedStyle(document.querySelector('#app')).paddingBottom);
      return {
        isWeb: document.documentElement.classList.contains('bc-web'),
        visible: !u.hidden && uR.width > 0 && uR.height > 0,
        belowNow: uR.top >= nowR.bottom - 1,
        padOffline, padLive,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.equal(webState.isWeb, true)
    assert.equal(webState.visible, true)
    assert.equal(webState.belowNow, true)
    assert.ok(webState.padOffline > webState.padLive + 40, `offline bar clearance (${webState.padOffline} vs ${webState.padLive})`)
    assert.equal(webState.overflowX, 0)
    assert.equal(usageCount, before, 'web tab switch must not issue extra /api/request usage')
  } finally {
    await c.close()
  }
})

test('center tab (tab.html) shows shared Usage footer on both Bots and Work with 33 bots, real wheel scroll & localized search', skipBrowser, async () => {
  const { bots, snap } = snap33()
  const u = usage33(bots)
  let usageCount = 0
  const stub = `if (location.pathname === '/tab.html') {
    const ask = (name, input) => fetch('/__ask', { method: 'POST', body: JSON.stringify({ name, input }) }).then(r => r.json())
    window.__errors = []; addEventListener('error', e => __errors.push(String(e.error?.stack || e.message))); addEventListener('unhandledrejection', e => __errors.push(String(e.reason)))
    window.orca = { locale: 'ko-KR', on() {}, shell: {}, storage: { get: async () => null, set: async () => null },
      plugin: { on(n, f) { if (n === 'live') window.__live = f }, request: ask } }
    document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark'))
  }`
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-footer-tab-',
    windowSize: '1280,820',
    extraHandler: async (req, res) => {
      if (req.url !== '/__ask') return false
      let body = ''; for await (const chunk of req) body += chunk
      const { name } = JSON.parse(body)
      let out: any = { ok: true }
      if (name === 'snapshot') out = { ...snap, source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' } }
      else if (name === 'status') out = { source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, version: '1.3.0' }
      else if (name === 'usage') { usageCount++; out = u }
      else if (name === 'prefs' || name === 'setPrefs') out = { ok: true, saved: true, prefs: P.check(null), intro: false, known: true, web: false }
      else if (name === 'plans') out = { plans: {} }
      else if (name === 'messages') out = { changed: false }
      else if (name === 'answers') out = { rev: 0, list: [] }
      else if (name === 'art') out = null
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(out)); return true
    }
  })
  try {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false })
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: stub })
    await c.send('Page.navigate', { url: c.baseUrl + '/tab.html' })
    const waitFor = async (expr: string, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await c.evalJs(`!!(${expr})`)) return; throw Error('never: ' + expr) }
    await waitFor(`window.__bcBoot && document.documentElement.dataset.surface === 'tab' && document.querySelector('#usage [data-uexpand="claude"]')`)
    const beforeReqs = usageCount

    // Real mouse click on #tab-now in center tab
    const pt = await c.evalJs(`(() => { const r = document.querySelector('#tab-now').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', buttons: 1, clickCount: 1 })
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
    await waitFor(`!document.querySelector('#now').hidden`)
    await sleep(120)

    // Real mouse wheel scroll down to #usage on Work tab
    for (let i = 0; i < 6; i++) {
      await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 360 })
      await sleep(30)
    }
    await sleep(120)
    const tabCheck = await c.evalJs(`(() => {
      const u = document.querySelector('#usage'), r = u.getBoundingClientRect();
      return {
        surface: document.documentElement.dataset.surface,
        scrolled: scrollY > 0,
        visible: !u.hidden && r.width > 0 && r.height > 0,
        belowNow: r.top >= document.querySelector('#now').getBoundingClientRect().bottom - 1,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        errors: window.__errors
      };
    })()`)
    assert.deepEqual(tabCheck, { surface: 'tab', scrolled: true, visible: true, belowNow: true, overflowX: 0, errors: [] })
    assert.equal(usageCount, beforeReqs, 'center tab switch must not issue extra usage request')

    // Localized Korean search in Settings finds look.hideUsage via pref.hideUsage / hint.hideUsage
    await c.evalJs(`scrollTo(0, 0); openSettings(); 0`)
    await waitFor(`!document.querySelector('#settings-menu').hidden`)
    await c.evalJs(`const f = document.querySelector('#set-search'); f.value = '사용량 숨기기'; f.dispatchEvent(new Event('input')); 0`)
    await sleep(60)
    assert.match(await c.evalJs(`document.querySelector('#set-hits').textContent`), /look\.hideUsage/)
  } finally {
    await c.close()
  }
})
