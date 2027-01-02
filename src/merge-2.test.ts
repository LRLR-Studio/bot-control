// merge-2 integration tests: merge-1 (footer + plans + guard) + usage (0001 dual windows & internal GPT + 0002 Left/Used).
// Verifies ONLY the new combined interactions in real Chrome (no duplicate/full suite reruns):
// 1. Work <-> Bots narrow (340px) & wide (1400px) showing plan + 2 primary windows + shared GPT together
// 2. Collapse/expand & Left/Used toggle: no clipping/obstruction, setting persistence across tabs & prefs
// 3. Insufficient data ("Not reported", no 0%/bar) vs true 0% exhausted distinction in both Left & Used modes
// 4. Web privacy: custom freeform plan blocked & poolGroup secrets stripped while dual windows + shared GPT work
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import { createWebView, webPage } from './web.mjs'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T06:00:00Z')
const HOUR = 3600000, DAY = 24 * HOUR

function snap33() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge2-33' }), NOW)
  snap.items = [
    item(bots[0].id, 401, 'needs_you', 'Approve merge-2 dual-window + GPT + plan', {
      at: NOW - 2 * HOUR, uid: 'm2-401',
      options: [{ prompt: 'Ship merge-2?', options: ['Approve', 'Hold'], recommended: 0 }]
    }, 'Ship merge-2?')
  ]
  snap.workers = bots.slice(1, 4).map((b: any, i: number) =>
    [b.id, 410 + i, `Worker ${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-m2-${i + 1}`])
  snap.busy = [bots[1].id]
  return { bots, snap }
}

function usageMerge2({ sharedGpt = true }: { sharedGpt?: boolean } = {}) {
  const h = (v: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const d = (v: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [v, 0, 0, 0] : [0, 0, 0, 0])
  const agyLimits: any[] = [
    { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 18, left: 82, resetsAt: NOW + 4 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
    { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 36, left: 64, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
  ]
  if (sharedGpt) {
    agyLimits.push(
      { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Claude and GPT models · 5-hour', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300, used: 45, left: 55, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
      { provider: 'antigravity', window: '3p-weekly', pool: 'extra', label: 'Claude and GPT models · Weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 10080, used: 100, left: 0, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
    )
  } else {
    // Unproven 3p bucket (no GPT proof) -> internal GPT must show "Not reported" (NOT 0%)
    agyLimits.push(
      { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: 'Third-party · 5-hour', poolGroup: '', gptPool: null, minutes: 300, used: 30, left: 70, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null }
    )
  }
  const providers = [
    {
      id: 'claude', name: 'Claude', plan: 'Team (Max 20x)', planSource: 'auto', planBy: 'claudeConfig', planReason: '',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 1 }, money: null,
      limits: [
        { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 35, left: 65, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null },
        { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 65, left: 35, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    },
    {
      id: 'antigravity', name: 'Antigravity', plan: 'Ultra', planSource: 'auto', planBy: 'agy', planReason: '',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 1 }, money: null,
      limits: agyLimits
    },
    {
      id: 'grok', name: 'Grok', plan: 'Corp Private Grok', planSource: 'custom', planBy: 'layout', planReason: 'notReported',
      connected: true, unreadable: false, fetching: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
      limits: [
        { provider: 'grok', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }
      ]
    }
  ]
  return {
    v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
    models: [{ id: 'claude-opus-5-6', provider: 'claude', hours: h(50000), days: d(100000) }],
    byAgent: [{ id: 'claude', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000), models: [{ id: 'claude-opus-5-6', today: [40000, 10000, 0, 0], week: [80000, 20000, 0, 0], hours: h(50000), days: d(100000) }] }],
    agents: [],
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

test('merge-2 Chrome: Work <-> Bots wide & narrow show plan + dual windows + shared GPT, collapse & Left/Used toggle preserve settings with 0px clip/overflow, missing vs 0% distinct', skipBrowser, () =>
  withPanel('bc-merge2-ui-', clean, async p => {
    const { snap } = snap33()
    await p.boot(snap, { width: 1400, height: 900, all: true, usage: usageMerge2({ sharedGpt: true }) })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)
    await p.rest()

    // 1. Wide (1400px) & Narrow (340px) on BOTH Bots and Work: plan + 2 windows + shared GPT visible together when collapsed
    for (const [w, h] of [[1400, 900], [340, 640]] as const) {
      await p.size(w, h)
      await sleep(140)
      for (const tab of ['map', 'now']) {
        await p.evalJs(`tabTo(${JSON.stringify(tab)}); 0`)
        await sleep(120)
        const m = await p.evalJs(`(() => {
          const u = document.querySelector('#usage'), uR = u.getBoundingClientRect();
          const mainR = document.querySelector(${JSON.stringify(tab === 'now' ? '#now' : '#mapview')}).getBoundingClientRect();
          const cl = document.querySelector('#usage [data-uagent="claude"]');
          const ag = document.querySelector('#usage [data-uagent="antigravity"]');
          const gr = document.querySelector('#usage [data-uagent="grok"]');
          return {
            belowMain: uR.top >= mainR.bottom - 1,
            overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            clipped: u.scrollHeight > u.clientHeight + 2,
            claudePlan: cl.querySelector('.u-ag-cell small')?.textContent?.trim(),
            claudeWins: cl.querySelectorAll('.u-k-l .u-lim-item').length,
            agyPlan: ag.querySelector('.u-ag-cell small')?.textContent?.trim(),
            agyWins: ag.querySelectorAll('.u-k-l .u-lim-item').length,
            agyGptText: ag.querySelector('.u-k-gpt')?.textContent || '',
            agyGptBars: ag.querySelectorAll('.u-k-gpt .u-gpt-item').length,
            agyGptExhausted: ag.querySelectorAll('.u-k-gpt .u-gpt-item:has(.u-out)').length,
            grokCustomTag: gr.querySelector('.u-plan-tag')?.textContent || ''
          };
        })()`)
        assert.equal(m.belowMain, true, `${w} ${tab} belowMain`)
        assert.equal(m.overflowX, 0, `${w} ${tab} overflowX`)
        assert.equal(m.clipped, false, `${w} ${tab} clipped`)
        assert.equal(m.claudePlan, 'Team (Max 20x)')
        assert.equal(m.claudeWins, 2, `${w} ${tab} Claude 2 windows`)
        assert.equal(m.agyPlan, 'Ultra')
        assert.equal(m.agyWins, 2, `${w} ${tab} Antigravity 2 windows`)
        assert.ok(m.agyGptText.includes('Claude and GPT models'), `${w} ${tab} shared GPT pool name`)
        assert.ok(m.agyGptText.includes('0% left'), `${w} ${tab} 0% exhausted shown`)
        assert.equal(m.agyGptBars, 2, `${w} ${tab} shared GPT 2 bars`)
        assert.equal(m.agyGptExhausted, 1, `${w} ${tab} exhausted badge`)
        assert.equal(m.grokCustomTag, 'Custom')
      }
    }

    // 2. Real mouse click to expand Antigravity & toggle Left -> Used, then switch Work <-> Bots & check persistence
    await p.size(1400, 900)
    await sleep(100)
    await p.evalJs(`document.querySelector('#usage [data-uexpand="antigravity"]').scrollIntoView({ block: 'center' }); 0`)
    await sleep(60)
    await p.press('#usage [data-uexpand="antigravity"]', 0, .5, .5)
    await p.waitFor(`!!document.querySelector('#usage [data-uexp-body="antigravity"]')`)
    await p.evalJs(`document.querySelector('#usage [data-umode="used"]').scrollIntoView({ block: 'center' }); 0`)
    await sleep(60)
    await p.press('#usage [data-umode="used"]', 0, .5, .5)
    await p.waitFor(`prefsNow.usageDisplay === 'used'`)
    await sleep(100)

    // Switch Work -> Bots -> Work via real clicks and check setting + expanded state + Used percentages at 340px
    await p.evalJs(`scrollTo(0, 0); 0`)
    await sleep(40)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    await p.size(340, 640)
    await sleep(140)
    const usedCheck = await p.evalJs(`(() => {
      const u = document.querySelector('#usage');
      const ag = u.querySelector('[data-uagent="antigravity"]');
      const cl = u.querySelector('[data-uagent="claude"]');
      const dr = u.querySelector('[data-uexp-body="antigravity"]');
      return {
        pref: prefsNow.usageDisplay,
        setPrefsCalls: __reqs.filter(r => r[0] === 'setPrefs' && r[1]?.usageDisplay === 'used').length,
        drawerOpen: !!dr,
        drawerHasPlan: !!dr?.querySelector('[data-uplan-detail]'),
        drawerHasSharedGpt: dr?.querySelector('[data-ugpt-sub]')?.dataset.ugptSub || '',
        claudeLimits: cl.querySelector('.u-k-l').textContent,
        agyGptText: ag.querySelector('.u-k-gpt').textContent,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        clipped: u.scrollHeight > u.clientHeight + 2
      };
    })()`)
    assert.equal(usedCheck.pref, 'used')
    assert.ok(usedCheck.setPrefsCalls >= 1, 'usageDisplay=used saved via setPrefs')
    assert.equal(usedCheck.drawerOpen, true)
    assert.equal(usedCheck.drawerHasPlan, true)
    assert.equal(usedCheck.drawerHasSharedGpt, 'shared')
    assert.ok(usedCheck.claudeLimits.includes('35% used') && usedCheck.claudeLimits.includes('65% used'), usedCheck.claudeLimits)
    assert.ok(usedCheck.agyGptText.includes('45% used') && usedCheck.agyGptText.includes('100% used'), usedCheck.agyGptText)
    assert.equal(usedCheck.overflowX, 0)
    assert.equal(usedCheck.clipped, false)

    // Collapse drawer cleanly with real click and toggle back to Left via keyboard ArrowLeft
    await p.evalJs(`document.querySelector('#usage [data-uexpand="antigravity"]').scrollIntoView({ block: 'center' }); 0`)
    await sleep(60)
    await p.press('#usage [data-uexpand="antigravity"]', 0, .5, .5)
    await sleep(80)
    assert.equal(await p.evalJs(`!!document.querySelector('#usage [data-uexp-body="antigravity"]')`), false)

    // 3. Insufficient data vs 0% distinction: unproven 3p -> "Not reported" (NO 0%, NO 100%, NO bar) in both Used & Left modes
    await p.evalJs(`(async()=>{ window.__usage = ${JSON.stringify(usageMerge2({ sharedGpt: false }))}; await loadUsage(true); })()`)
    await sleep(100)
    for (const mode of ['used', 'left'] as const) {
      await p.evalJs(`choosePref({ usageDisplay: ${JSON.stringify(mode)} }); 0`)
      await sleep(80)
      const noGpt = await p.evalJs(`(() => {
        const g = document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt');
        return {
          attr: g?.dataset.ugpt || '',
          bars: g?.querySelectorAll('.u-gpt-item').length || 0,
          text: g?.textContent || ''
        };
      })()`)
      assert.equal(noGpt.attr, 'none', `mode=${mode}`)
      assert.equal(noGpt.bars, 0, `mode=${mode}: no bar for missing GPT`)
      assert.ok(!/\b0%\b|\b100%\b/.test(noGpt.text), `mode=${mode}: missing GPT must not show 0%/100%: ${noGpt.text}`)
    }
  })
)

test('merge-2 web privacy: web Chrome shows dual windows + shared GPT while blocking custom freeform plan and stripping secrets from poolGroup', skipBrowser, async () => {
  const { snap } = snap33()
  const u = usageMerge2({ sharedGpt: true })
  // Inject a secret inside poolGroup to confirm web cleanLimit sanitizes it
  u.providers[1].limits[2].poolGroup = 'Claude and GPT models sam@secret.example'
  const web = createWebView()
  const webUsage = web.reply('usage', u)
  const webDump = JSON.stringify(webUsage)
  assert.ok(!webDump.includes('Corp Private Grok'), 'web must block custom freeform plan')
  assert.ok(!webDump.includes('sam@secret.example'), 'web must strip secrets from poolGroup')

  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-merge2-web-',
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
    await waitFor(`window.__bcBoot && document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)
    const dom = await c.evalJs(`({
      hasCustomLeak: document.body.textContent.includes('Corp Private Grok'),
      hasEmailLeak: document.body.textContent.includes('sam@secret.example'),
      agyWins: document.querySelectorAll('#usage [data-uagent="antigravity"] .u-k-l .u-lim-item').length,
      agyGptBars: document.querySelectorAll('#usage [data-uagent="antigravity"] .u-k-gpt .u-gpt-item').length,
      grokSrc: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.dataset.planSource || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.deepEqual(dom, { hasCustomLeak: false, hasEmailLeak: false, agyWins: 2, agyGptBars: 2, grokSrc: 'custom', overflowX: 0 })
  } finally {
    await c.close()
  }
})
