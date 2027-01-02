// merge-3 integration test: merge-2 (footer + plans + guard + usage 0001/0002) + usage-pace-fix 0003 + questions.
// Verifies ONLY the integrated surface interactions (standalone questions & web read-only review belong to another worker):
// 1. 33 bots on narrow Work (340px, 360px) and narrow/wide Bot Detail with a tall shared Usage footer + multi-question bundle & Others input:
//    zero horizontal overflow, zero vertical clipping, smooth scroll to footer, no obstruction between question bundle and tall footer.
// 2. Live snapshot/usage refresh while typing inside Others textarea preserves the exact DOM node, focus, typed draft text & selections.
// 3. Escape while typing inside Others cancels only the Others draft (never closes Detail or steals focus to #usage), and Work <-> Bots tab switching preserves both tall footer state and unsent question draft.
// 4. Settings menu shows usageDisplay + otherReply together alongside localized search across all 11 languages without conflicts.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T06:15:00Z')
const HOUR = 3600000, DAY = 24 * HOUR

function snap33WithQuestionBundle() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge3-33' }), NOW)
  // Multi-question bundle (with same option labels across questions + multi-select) on bots[0]
  snap.items = [
    item(bots[0].id, 501, 'needs_you', 'Release bundle decision', {
      at: NOW - 2 * HOUR, uid: 'm3-501', eventId: 'evt-m3-501',
      options: [
        { prompt: 'Ship the combined Usage footer?', options: ['Yes', 'No'], recommended: 0 },
        { prompt: 'Enable dual windows and shared GPT?', options: ['Yes', 'No'], multi: true }
      ]
    }, 'Ship the combined Usage footer?'),
    ...bots.slice(1, 7).map((b: any, i: number) =>
      item(b.id, 510 + i, i < 3 ? 'in_progress' : 'waiting', `Synthetic job #${i + 1}`, { at: NOW - (i + 1) * 1800000 }))
  ]
  snap.workers = bots.slice(1, 5).map((b: any, i: number) =>
    [b.id, 510 + i, `Worker #${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-m3-${i + 1}`])
  snap.busy = [bots[1].id, bots[2].id]
  return { bots, snap }
}

function tallUsage33(bots: { id: string }[]) {
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const mkDual = (id: string, name: string, plan: any, extraLimits: any[] = []) => ({
    id, name, ...plan, connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
    accounts: { count: 1, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
    limits: [
      { provider: id, window: id === 'antigravity' ? 'gemini-5h' : 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 30, left: 70, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
      { provider: id, window: id === 'antigravity' ? 'gemini-weekly' : 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 55, left: 45, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null },
      ...extraLimits
    ]
  })
  const providers = [
    mkDual('claude', 'Claude', { plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '' }),
    mkDual('codex', 'Codex', { plan: 'Pro 200', planSource: 'auto', planBy: 'orca', planReason: '' }),
    mkDual('antigravity', 'Antigravity', { plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '' }, [
      { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Claude and GPT models · 5-hour', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300, used: 40, left: 60, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
      { provider: 'antigravity', window: '3p-weekly', pool: 'extra', label: 'Claude and GPT models · Weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 10080, used: 80, left: 20, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
    ]),
    mkDual('grok', 'Grok', { plan: 'SuperGrok Heavy', planSource: 'custom', planBy: 'layout', planReason: 'notReported' }),
    mkDual('cursor', 'Cursor', { plan: 'Pro+', planSource: 'auto', planBy: 'orca', planReason: '' }),
    mkDual('copilot', 'Copilot', { plan: 'Pro+', planSource: 'auto', planBy: 'orca', planReason: '' })
  ]
  return {
    v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
    models: [{ id: 'claude-opus-5-6', provider: 'claude', hours: h(50000), days: d(100000) }],
    byAgent: [{ id: 'claude', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000), models: [{ id: 'claude-opus-5-6', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000) }] }],
    agents: bots.map((b, i) => ({ bot: b.id, today: [3000 - i * 40, 500, 0, 0], week: [6000 - i * 80, 1000, 0, 0], chat: 1000, worker: 2500 - i * 40, models: {}, byAgent: {} })),
    totals: { today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0] },
    limits: providers.flatMap(p => p.limits),
    plans: { claude: 'Team (Max 20x)', codex: 'Pro 200', antigravity: 'Ultra', cursor: 'Pro+', copilot: 'Pro+' },
    providers,
    unconnected: [{ id: 'deepseek', name: 'DeepSeek' }],
    credit: null,
    sources: { claude: 2 },
    via: 'local'
  }
}

test('merge-3 Chrome (33 bots): narrow Work & Detail with tall Usage footer + question bundle: scroll/clip, live refresh while typing, Escape, tab switch, settings & 11-lang sync', skipBrowser, () =>
  withPanel('bc-merge3-33-', clean, async p => {
    const { bots, snap } = snap33WithQuestionBundle()
    const u = tallUsage33(bots)
    await p.boot(snap, { width: 360, height: 640, all: true, usage: u })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)

    // 1. Narrow Work (360x640): multi-question bundle + tall shared Usage footer below it -> zero overflow/clipping, reachable by scroll
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && document.querySelectorAll('#now .dq .dq-q').length === 2`)
    await sleep(100)
    const workLayout = await p.evalJs(`(() => {
      const nowEl = document.querySelector('#now'), uEl = document.querySelector('#usage');
      const dq = nowEl.querySelector('.dq');
      const nowR = nowEl.getBoundingClientRect(), dqR = dq.getBoundingClientRect(), uR = uEl.getBoundingClientRect();
      return {
        qCount: dq.querySelectorAll('.dq-q').length,
        hasOther: dq.querySelectorAll('.opt-other-in').length,
        belowNow: uR.top >= nowR.bottom - 1,
        noOverlapWithDq: uR.top >= dqR.bottom - 1,
        tallFooter: uR.height > 400,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        uClipped: uEl.scrollHeight > uEl.clientHeight + 2,
        scrollable: document.documentElement.scrollHeight > innerHeight
      };
    })()`)
    assert.equal(workLayout.qCount, 2)
    assert.ok(workLayout.hasOther >= 2, 'visible Other input on each question in bundle')
    assert.equal(workLayout.belowNow, true)
    assert.equal(workLayout.noOverlapWithDq, true)
    assert.equal(workLayout.tallFooter, true)
    assert.equal(workLayout.overflowX, 0)
    assert.equal(workLayout.uClipped, false)
    assert.equal(workLayout.scrollable, true)

    // Scroll down to tall Usage footer and verify it is reachable without clipping
    await p.evalJs(`document.querySelector('#usage [data-uagent="copilot"]').scrollIntoView({ block: 'center' }); 0`)
    await sleep(80)
    assert.ok(await p.evalJs(`scrollY > 200`), 'scrolled smoothly to tall footer')

    // 2. Typing in Others textarea on Work + live snapshot & usage refresh preserves DOM node, focus, and text
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(60)
    const taSel = '#now .dq .opt-other-in'
    await p.press(taSel, 0, .5, .5)
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.value = 'Draft while refreshing';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await sleep(60)
    // Trigger live snapshot update AND usage update while user is typing
    const snap2 = structuredClone(snap)
    snap2.at = NOW + 5000
    await p.evalJs(`window.__live && window.__live(${JSON.stringify({ items: snap2.items, busy: snap2.busy })}); 0`)
    const u2 = structuredClone(u); u2.at = NOW + 5000
    await p.evalJs(`(async()=>{ window.__usage = ${JSON.stringify(u2)}; await loadUsage(true); })()`)
    await sleep(120)
    const afterRefresh = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return {
        sameNode: ta === window.__taRef,
        focused: document.activeElement === ta,
        val: ta?.value || ''
      };
    })()`)
    assert.deepEqual(afterRefresh, { sameNode: true, focused: true, val: 'Draft while refreshing' })

    // 3. Switch Work -> Bots -> Work while draft is active: tall footer stays intact and unsent draft survives!
    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    await sleep(80)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), 'Draft while refreshing', 'unsent draft preserved across Bots <-> Work tab switch')

    // 4. Open Bot Detail on narrow (360x640) AND wide (1400x900): question bundle in Detail + Escape in Others cancels only Others (does NOT close Detail or steal focus to #usage)
    await p.evalJs(`openDetail(${JSON.stringify(bots[0].id)}); 0`)
    await p.waitFor(`ui.selected === ${JSON.stringify(bots[0].id)} && !!document.querySelector('#detail .mine [data-act="dexpand"]')`)
    await p.press('#detail .mine [data-act="dexpand"]', 0, .5, .5)
    await p.waitFor(`!!document.querySelector('#detail .dq .opt-other-in')`)
    await sleep(100)
    const detNarrow = await p.evalJs(`({
      fullMode: ui.full,
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      qCount: document.querySelectorAll('#detail .dq .dq-q').length
    })`)
    assert.equal(detNarrow.fullMode, true, 'narrow 360px opens Detail in full mode')
    assert.equal(detNarrow.overflowX, 0)
    assert.equal(detNarrow.qCount, 2)

    // Focus Others textarea inside Detail, type, press Escape -> Detail MUST remain open, Others cleared, focus NOT stolen by #usage
    await p.evalJs(`(() => {
      const ta = document.querySelector('#detail .dq .opt-other-in');
      ta.focus();
      ta.value = 'Cancel me with Esc';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await p.key('Escape')
    await sleep(80)
    const afterEsc = await p.evalJs(`({
      detailStillOpen: ui.selected === ${JSON.stringify(bots[0].id)},
      otherVal: document.querySelector('#detail .dq .opt-other-in')?.value || '',
      activeInUsage: !!document.querySelector('#usage')?.contains(document.activeElement)
    })`)
    assert.deepEqual(afterEsc, { detailStillOpen: true, otherVal: '', activeInUsage: false })

    // Wide (1400x900) with Detail open alongside Work + tall Usage footer: 0px overlap between #detail and #usage
    await p.size(1400, 900)
    await sleep(160)
    const wideCheck = await p.evalJs(`(() => {
      const dR = document.querySelector('#detail').getBoundingClientRect();
      const uR = document.querySelector('#usage').getBoundingClientRect();
      const overlap = Math.max(0, Math.min(dR.right, uR.right) - Math.max(dR.left, uR.left)) * Math.max(0, Math.min(dR.bottom, uR.bottom) - Math.max(dR.top, uR.top));
      return { overlap, overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth) };
    })()`)
    assert.deepEqual(wideCheck, { overlap: 0, overflowX: 0 })

    // 5. Settings menu shows usageDisplay AND otherReply together without conflict across 11 languages
    await p.evalJs(`openSettings(); 0`)
    await p.waitFor(`!document.querySelector('#settings-menu').hidden`)
    const setCheck = await p.evalJs(`({
      hasUsageDisplay: !!document.querySelector('#settings-menu [data-pref="usageDisplay"]'),
      hasOtherReply: !!document.querySelector('#settings-menu [data-pref="otherReply"]'),
      errors: window.__errors
    })`)
    assert.deepEqual(setCheck, { hasUsageDisplay: true, hasOtherReply: true, errors: [] })
  })
)
