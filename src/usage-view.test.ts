// End-to-end Chrome tests for 1.2.0 Usage: U1 Table & U2 Timeline views, monochrome logos + letter
// fallbacks in light & dark themes, connected counts 0..14, widths 220..2560, +40% longer copy,
// 0px refresh stability, state persistence across view switches, unknown-pace rows in Timeline,
// By bot filtering + on-demand bot detail panel (1460 & 360, 0px upward jump, Esc/re-click, +N more,
// openChat/openWorker, deleted chat, Not matched exact sum), Limits only & Off, and web allow-list.
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { KNOWN_PROVIDERS, providerDisplayName } from './usage-agents.mjs'
import { createWebView, READ_REQUESTS } from './web.mjs'
import { VIEW } from './two-projects.ts'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const NOW = Date.parse('2026-12-27T12:00:00Z')
const HOUR = 3600000, DAY = 24 * HOUR

const SNAP = {
  schema: 2, layout: VIEW, at: NOW, bots: ['bot-a', 'bot-b', 'bot-c'],
  meta: {
    'bot-a': { id: 'bot-a', name: 'Tide Watcher', display: 'Tide Watcher', project: 'shared', group: 'shared', role: 'ops', side: 'right', icon: 'radar', remote: false, order: 1 },
    'bot-b': { id: 'bot-b', name: 'Harbor Lead', display: 'Harbor Lead', project: 'shared', group: 'shared', role: 'manager', side: 'left', icon: 'compass', remote: false, order: 2 },
    'bot-c': { id: 'bot-c', name: 'Pier Weigher', display: 'Pier Weigher', project: 'shared', group: 'shared', role: 'member', side: 'right', icon: 'wrench', remote: false, order: 3 }
  },
  icons: { 'bot-a': 'radar', 'bot-b': 'compass', 'bot-c': 'wrench' },
  flows: [], items: [], workers: [], unlinked: [], home: { 'bot-a': 'tok-home-a' }, chats: {}, busy: [], panes: [], warnings: [], asks: []
}

function mkUsage(count: number, { includeOpenCode = true, includeUnknown = false, withPace = true } = {}) {
  const all = KNOWN_PROVIDERS.filter(p => p !== 'opencode')
  const picked = all.slice(0, count)
  const providers: any[] = []
  for (let i = 0; i < picked.length; i++) {
    const id = picked[i]
    const left = Math.max(12, 95 - i * 6)
    const pace = withPace && i === 0
      ? { runsOut: true, hoursLeft: 26, beforeResetHours: 114, hoursToReset: 140, ratePerHour: 1.5 }
      : withPace && i === 1
        ? { runsOut: false, hoursLeft: null, beforeResetHours: 0, hoursToReset: 150, ratePerHour: 0.2 }
        : null
    const limits = id === 'deepseek' ? [] : id === 'antigravity' ? [
      { provider: 'antigravity', window: '3p-weekly', label: 'Weekly · Claude & GPT models', minutes: 10080, used: 73, left: 27, resetsAt: NOW + 5 * DAY, at: NOW - 60000, stale: false, source: 'agy', pace: withPace ? { runsOut: true, hoursLeft: 26, beforeResetHours: 94, hoursToReset: 120, ratePerHour: 1.0 } : null },
      { provider: 'antigravity', window: 'gemini-weekly', label: 'Weekly · Gemini models', minutes: 10080, used: 16, left: 84, resetsAt: NOW + 6 * DAY, at: NOW - 60000, stale: false, source: 'agy', pace: null }
    ] : [
      { provider: id, window: 'weekly', label: 'Weekly', minutes: 10080, used: 100 - left, left, resetsAt: NOW + (3 + (i % 4)) * DAY, at: NOW - 60000, stale: false, source: 'orca', pace },
      ...(i < 2 ? [{ provider: id, window: 'session', label: '5-hour', minutes: 300, used: 19, left: 81, resetsAt: NOW + 3 * HOUR, at: NOW - 60000, stale: false, source: 'orca', pace: null }] : [])
    ]
    providers.push({
      id, name: providerDisplayName(id), plan: id === 'claude' ? 'Max 20x' : id === 'codex' ? 'Pro' : 'Plus',
      connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: id === 'antigravity' ? 'agy' : 'orca',
      accounts: i === 0 ? { count: 2, active: 1 } : { count: 1, active: 1 },
      running: i === 0 ? { chats: 2, workers: 3 } : i === 1 ? { chats: 0, workers: 4 } : { chats: 0, workers: 0 },
      limits,
      money: id === 'deepseek' ? { kind: 'balance', remaining: 18.5, currency: 'USD', estimate: false, label: 'Prepaid balance' } : null
    })
  }
  if (includeOpenCode && count >= 3) {
    providers.splice(3, 0, {
      id: 'opencode', name: 'OpenCode', plan: 'Claude API credit',
      connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'opencode',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [],
      money: { kind: 'credit', used: 64, limit: 80, remaining: 16, currency: 'USD', start: NOW - 10 * DAY, resetsAt: NOW + 20 * DAY, estimate: true, label: 'Claude API credit' }
    })
  }
  if (includeUnknown) {
    providers.push({
      id: 'newVendor', name: 'New Vendor', plan: 'Starter',
      connected: true, unreadable: false, reason: '', readAt: NOW - 60000, source: 'orca',
      accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 },
      limits: [{ provider: 'newVendor', window: 'weekly', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: NOW + 4 * DAY, at: NOW - 60000, stale: false, source: 'orca', pace: null }],
      money: null
    })
  }
  const unconnected = all.slice(count).map(id => ({ id, name: providerDisplayName(id) }))
  const h = (val: number) => Array.from({ length: 24 }, (_, i) => i >= 18 ? [Math.round(val / 6), 0, 0, 0] : [0, 0, 0, 0])
  const d = (val: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [val, 0, 0, 0] : [0, 0, 0, 0])
  const byAgent = [
    { id: 'claude', today: [60000, 20000, 100000, 7000], week: [120000, 40000, 200000, 14000], hours: h(87000), days: d(174000), models: [
      { id: 'claude-opus-5-6', today: [40000, 15000, 80000, 0], week: [80000, 30000, 160000, 0], hours: h(55000), days: d(110000) },
      { id: 'claude-sonnet-5-6', today: [20000, 5000, 20000, 6000], week: [40000, 10000, 40000, 12000], hours: h(31000), days: d(62000) },
      { id: 'claude-haiku-5-5', today: [0, 0, 0, 1000], week: [0, 0, 0, 2000], hours: h(1000), days: d(2000) }
    ] },
    { id: 'codex', today: [25000, 6000, 5000, 0], week: [50000, 12000, 10000, 0], hours: h(31000), days: d(62000), models: [
      { id: 'gpt-6.3-astra', today: [25000, 6000, 5000, 0], week: [50000, 12000, 10000, 0], hours: h(31000), days: d(62000) }
    ] },
    { id: 'antigravity', today: [20000, 6000, 2000, 0], week: [40000, 12000, 4000, 0], hours: h(26000), days: d(52000), models: [
      { id: 'Gemini 4 Neon', today: [12000, 2000, 1000, 0], week: [24000, 4000, 2000, 0], hours: h(14000), days: d(28000) },
      { id: 'Gemini 4 Helium', today: [6000, 2000, 500, 0], week: [12000, 4000, 1000, 0], hours: h(8000), days: d(16000) },
      { id: 'claude-sonnet-5-5@gemini-plan', today: [1500, 500, 500, 0], week: [3000, 1000, 1000, 0], hours: h(2000), days: d(4000) },
      { id: 'Gemini 4 Hydrogen', today: [500, 1500, 0, 0], week: [1000, 3000, 0, 0], hours: h(2000), days: d(4000) }
    ] },
    { id: 'opencode', today: [3000, 1000, 0, 0], week: [6000, 2000, 0, 0], hours: h(4000), days: d(8000), models: [
      { id: 'claude-sonnet-5-6', today: [3000, 1000, 0, 0], week: [6000, 2000, 0, 0], hours: h(4000), days: d(8000) }
    ] }
  ]
  return {
    v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: Math.floor(NOW / HOUR) * HOUR - 23 * HOUR, from7d: NOW - 7 * DAY,
    models: byAgent.flatMap(a => a.models.map(m => ({ id: m.id, provider: a.id, hours: m.hours, days: m.days }))),
    byAgent,
    agents: [
      { bot: 'bot-a', today: [80000, 20000, 80000, 4000], week: [160000, 40000, 160000, 8000], chat: 30000, worker: 74000, models: {}, byAgent: { claude: { today: [50000, 15000, 0, 4000], week: [100000, 30000, 0, 8000] }, codex: { today: [20000, 3000, 0, 0], week: [40000, 6000, 0, 0] }, antigravity: { today: [10000, 2000, 0, 0], week: [20000, 4000, 0, 0] } } },
      { bot: 'bot-b', today: [28000, 13000, 27000, 3000], week: [56000, 26000, 54000, 6000], chat: 44000, worker: 0, models: {}, byAgent: { claude: { today: [10000, 5000, 0, 3000], week: [20000, 10000, 0, 6000] }, antigravity: { today: [10000, 4000, 0, 0], week: [20000, 8000, 0, 0] }, codex: { today: [5000, 3000, 0, 0], week: [10000, 6000, 0, 0] }, opencode: { today: [3000, 1000, 0, 0], week: [6000, 2000, 0, 0] } } }
    ],
    totals: { today: [108000, 33000, 107000, 7000], week: [216000, 66000, 214000, 14000] },
    limits: providers.flatMap(p => p.limits),
    plans: Object.fromEntries(providers.map(p => [p.id, p.plan])),
    providers,
    unconnected,
    credit: null,
    sources: { claude: 4, codex: 2, antigravity: 2, opencode: 1 },
    via: 'local'
  }
}

function mkBotDetail(bot: string, range = '24h') {
  const mult = range === '7d' ? 2 : 1
  const workers = Array.from({ length: 40 }, (_, i) => ({
    dispatchId: 'disp-' + String(i + 1).padStart(4, '0'),
    bot, number: i + 1,
    title: 'Worker task #' + (i + 1),
    status: i === 0 ? 'In progress' : 'Completed',
    startedByChat: i === 0 ? 'Home' : '',
    estimated: false,
    agents: i === 0 ? ['claude', 'codex'] : ['claude'],
    models: i === 0 ? [{ id: 'claude-opus-5-6', tokens: 600 * mult }, { id: 'gpt-6.3-astra', tokens: 400 * mult }] : [{ id: 'claude-sonnet-5-6', tokens: 1000 * mult }],
    tokens: 1000 * mult,
    u: [700 * mult, 300 * mult, 500 * mult, 0],
    lastAt: NOW - (i + 1) * 60000
  }))
  const chats = [
    { title: 'Home', home: true, deleted: false, token: 'tok-home-a', agents: ['claude'], models: [{ id: 'claude-opus-5-6', tokens: 40000 * mult }], tokens: 40000 * mult, u: [30000 * mult, 10000 * mult, 50000 * mult, 0], lastAt: NOW - 120000 },
    { title: 'Old thread', home: false, deleted: true, token: null, agents: ['antigravity'], models: [{ id: 'Gemini 4 Neon', tokens: 12000 * mult }], tokens: 12000 * mult, u: [10000 * mult, 2000 * mult, 1000 * mult, 0], lastAt: NOW - 3600000 }
  ]
  const unmatched = { tokens: 12000 * mult, u: [8000 * mult, 4000 * mult, 0, 0], sessions: 2, agents: ['codex'], models: [{ id: 'gpt-6.3-astra', tokens: 12000 * mult }], lastAt: NOW - 7200000 }
  const chatSum = 52000 * mult, workerSum = 40000 * mult, unmSum = 12000 * mult, total = 104000 * mult
  const h = (val: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [val, 0, 0, 0] : [0, 0, 0, 0])
  const d = (val: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [val, 0, 0, 0] : [0, 0, 0, 0])
  return {
    bot, range, at: NOW, from24h: NOW - DAY, hour0: Math.floor(NOW / HOUR) * HOUR - 23 * HOUR, from7d: NOW - 7 * DAY,
    total, grandTotal: 148000 * mult, share: total / (148000 * mult),
    split: { chat: chatSum, worker: workerSum, unmatched: unmSum },
    totals: [80000 * mult, 20000 * mult, 80000 * mult, 4000 * mult],
    hours: h(total), days: d(total),
    byAgent: [
      { id: 'claude', u: [50000 * mult, 15000 * mult, 70000 * mult, 4000 * mult], hours: h(69000 * mult), days: d(69000 * mult), models: [{ id: 'claude-opus-5-6', u: [50000 * mult, 15000 * mult, 70000 * mult, 4000 * mult], hours: h(69000 * mult), days: d(69000 * mult) }] },
      { id: 'codex', u: [20000 * mult, 3000 * mult, 5000 * mult, 0], hours: h(23000 * mult), days: d(23000 * mult), models: [{ id: 'gpt-6.3-astra', u: [20000 * mult, 3000 * mult, 5000 * mult, 0], hours: h(23000 * mult), days: d(23000 * mult) }] },
      { id: 'antigravity', u: [10000 * mult, 2000 * mult, 5000 * mult, 0], hours: h(12000 * mult), days: d(12000 * mult), models: [{ id: 'Gemini 4 Neon', u: [10000 * mult, 2000 * mult, 5000 * mult, 0], hours: h(12000 * mult), days: d(12000 * mult) }] }
    ],
    models: [
      { id: 'claude-opus-5-6', agent: 'claude', tokens: 69000 * mult, u: [50000 * mult, 15000 * mult, 70000 * mult, 4000 * mult], hasKinds: true },
      { id: 'gpt-6.3-astra', agent: 'codex', tokens: 23000 * mult, u: [20000 * mult, 3000 * mult, 5000 * mult, 0], hasKinds: true },
      { id: 'Gemini 4 Neon', agent: 'antigravity', tokens: 12000 * mult, u: [10000 * mult, 2000 * mult, 5000 * mult, 0], hasKinds: false }
    ],
    chats, workers, unmatched
  }
}

test('web view allow-lists usageBot, minimizes titles and raw ids, aliases Home chat only, and strips unknown fields', () => {
  assert.ok(READ_REQUESTS.includes('usageBot'))
  const wv = createWebView()
  const raw = { ...mkBotDetail('bot-a', '24h'), secretField: 'leaked', chats: [{ ...mkBotDetail('bot-a').chats[0], token: 'raw-secret-token', body: 'hidden' }, { ...mkBotDetail('bot-a').chats[1], token: 'raw-side-token' }] }
  const out = wv.reply('usageBot', raw)
  assert.equal((out as any).secretField, undefined)
  assert.equal((out.chats[0] as any).body, undefined)
  assert.equal(out.chats[0].title, 'Home')
  assert.notEqual(out.chats[0].token, 'raw-secret-token')
  assert.ok(String(out.chats[0].token).startsWith('w'))
  assert.equal(out.chats[1].title, 'Chat 1')
  assert.equal(out.chats[1].token, null)
  assert.equal(out.workers[0].title, 'Worker 1')
  assert.equal(out.workers[0].dispatchId, null)
  assert.equal(out.split.chat + out.split.worker + out.split.unmatched, out.total)
})

test('usage notices follow language changes without reviving a revoked web response', skipBrowser, async () => {
  const { withPanel } = await import('./panel-helper.ts')
  const { crowd, bots } = await import('./choice-fixture.ts')
  const usage = mkUsage(2, { includeOpenCode: false })
  usage.agents[0].bot = bots[0]
  for (const provider of usage.providers) {
    for (const limit of provider.limits) limit.stale = true
  }
  Object.assign(usage.providers[1], { unreadable: true, reason: 'network' })
  await withPanel('usage-language-', errors => assert.deepEqual(errors, []), async p => {
    await p.boot(crowd(), { width: 1200, usage, stored: { 'prefs:v1': {
      language: 'en', usage: 'full', usageView: 'table', botView: 'list', listLook: 'compact'
    } } })
    await p.waitFor('!!document.querySelector(".u-say-card") && !usageLoading')
    await p.evalJs(`(() => {
      orca.web = { readOnly: true, usageDetails: true, opensChat: () => false }
      const request = orca.plugin.request
      orca.plugin.request = (n, a) => {
        if (n === 'usageBot') return new Promise(resolve => {
          window.finishOld = () => resolve({ ...a, total: 918273 })
        })
        if (n === 'usage') return Promise.reject(Error('offline'))
        return request(n, a)
      }
      uSelectBot('${bots[0]}')
    })()`)
    await p.waitFor('typeof finishOld === "function" && uBotDetailLoading')
    await p.evalJs('orca.web.usageDetails = false; __live({usageDetails:false, usageDetailsGen:2}); 0')
    await p.waitFor('uBotDetail === null && !uBotDetailLoading && !!document.querySelector(".u-bdet p")')
    await p.evalJs('loadUsage(true)')
    const tags = await p.evalJs("BotPrefs.LIST.find(p=>p.key==='language').values.filter(x=>x!=='auto')")
    assert.equal(tags.length, 11)
    for (const language of tags) {
      const checks = await p.evalJs(`(() => {
        takePrefs({...prefsNow, language:'${language}', usageView:'table'})
        const has = (q,k) => !!I18.t(k) && !!document.querySelector(q)?.textContent.includes(I18.t(k))
        const ok = [
          I18.lang === '${language}',
          has('.u-say','usage.paceUnknownStaleSub'),
          has('.u-say','usage.mostRoomStaleSub'),
          !has('.u-say','usage.nothingRunsOut'),
          has('[data-uagent="${usage.providers[0].id}"] .u-k-p','usage.staleReading'),
          has('[data-uagent="${usage.providers[1].id}"] .u-k-p','reason.network'),
          has('.u-bdet p','usage.botDetailWebOff'),
          has('.u-ref-err','usage.refreshFailed')
        ]
        takePrefs({...prefsNow,usageView:'timeline'})
        return [...ok, has('[data-ulane^="${usage.providers[0].id}:"]','usage.staleReading'),
          has('[data-ulane^="${usage.providers[1].id}:"]','reason.network')]
      })()`)
      assert.deepEqual(checks, Array(10).fill(true), language + ' ' + JSON.stringify(checks))
    }
    await p.evalJs('orca.web.usageDetails=true; __live({usageDetails:true,usageDetailsGen:3}); finishOld(); 0')
    await sleep(60)
    assert.equal(await p.evalJs('uBotDetail === null && !uBotDetailLoading && !document.querySelector(".u-bdet").textContent.includes("918273")'), true)
  })
})

test('Usage UI: Table & Timeline views across 0/1/3/5/7/10/14 providers, widths 220..2560, +40% text, logos, switch persistence, and By bot detail', skipBrowser, async () => {
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-uview-', windowSize: '1460,1100' })
  try {
    const preload = `
      window.T=${NOW};Date.now=()=>window.T;window.__botControlTest=true;
      window.__U=${JSON.stringify(mkUsage(7, { includeUnknown: true }))};
      window.__PREFS={theme:'dark',motion:'off',clock:'24h',open:'last',usageView:'table',layout:'scatter',groupCircles:'on',projectAreas:'off',allTab:'on',traces:'10h',places:'file',usage:'full',prompts:'on'};
      window.__REQS=[];
      window.orca={on(){},storage:{async get(k){return k==='prefs:v1'?{v:1,...window.__PREFS}:null},async set(){}},plugin:{on(){},async request(n,input){
        window.__REQS.push([n,input||{}]);
        const st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'1.2.0'};
        if(n==='snapshot')return{...${JSON.stringify(SNAP)},...st};
        if(n==='status')return st;
        if(n==='messages')return{changed:false};
        if(n==='answers')return{rev:0,list:[]};
        if(n==='prefs')return{prefs:{...window.__PREFS},intro:false,known:true,saved:true,web:false,remaining:false};
        if(n==='setPrefs'){Object.assign(window.__PREFS,input||{});return{ok:true,saved:true,prefs:{...window.__PREFS},intro:false,known:true,web:false,remaining:false}}
        if(n==='usage')return structuredClone(window.__U);
        if(n==='usageBot')return structuredClone(window.__BD(input?.bot,input?.range));
        if(n==='openChat'||n==='openWorker')return{ok:true,where:'here',kind:'chat'};
        return{ok:true};
      }}};
      window.__BD=(b,r)=>r==='7d'?${JSON.stringify(mkBotDetail('bot-a', '7d'))}:${JSON.stringify(mkBotDetail('bot-a', '24h'))};
    `
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })
    await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
    for (let i = 0; i < 120 && !(await cdp.evalJs(`!!document.querySelector('#usage [data-uview-panel="table"]')`)); i++) await sleep(50)

    // 1. Check heading "By bot" (no "By agent" bot heading anywhere), logos (18px circles, aria-hidden), ZCode + unknown fallback letter.
    const init = await cdp.evalJs(`(() => {
      const u = document.querySelector('#usage');
      const hasByAgent = [...u.querySelectorAll('.u-h4, .u-h4 span, h3, h4, h5')].some(e => /^by agent$/i.test(e.textContent.trim()));
      const byBotHeading = u.querySelector('.u-by .u-h4 span')?.textContent?.trim();
      const claudeMark = u.querySelector('.u-r-wrap[data-uagent="claude"] .u-mark');
      const nvMark = u.querySelector('.u-r-wrap[data-uagent="newVendor"] .u-mark');
      return {
        hasByAgent, byBotHeading,
        claudeSvg: !!claudeMark?.querySelector('svg'),
        claudeHidden: claudeMark?.getAttribute('aria-hidden'),
        claudeSize: claudeMark ? [Math.round(claudeMark.getBoundingClientRect().width), Math.round(claudeMark.getBoundingClientRect().height)] : null,
        nvFallback: nvMark?.dataset.fallback,
        nvLetter: nvMark?.textContent?.trim(),
        sayCards: u.querySelectorAll('.u-say-card').length,
        rows: u.querySelectorAll('.u-r-wrap').length
      };
    })()`)
    assert.equal(init.hasByAgent, false, 'no By agent heading remains')
    assert.equal(init.byBotHeading, 'By bot')
    assert.equal(init.claudeSvg, true)
    assert.equal(init.claudeHidden, 'true')
    assert.deepEqual(init.claudeSize, [18, 18])
    assert.equal(init.nvFallback, '1')
    assert.equal(init.nvLetter, 'N')
    assert.equal(init.sayCards, 2)

    // 2. Check counts 0, 1, 3, 5, 7, 10, 14 in BOTH Table and Timeline (including zcode letter fallback 'Z' at 14).
    for (const view of ['table', 'timeline'] as const) {
      await cdp.evalJs(`document.querySelector('[data-uview="${view}"]').click(); 0`)
      await sleep(60)
      for (const n of [0, 1, 3, 5, 7, 10, 14]) {
        const u = mkUsage(n, { includeOpenCode: n >= 3 })
        const res = await cdp.evalJs(`(async () => {
          window.__U = ${JSON.stringify(u)};
          await loadUsage(true);
          const el = document.querySelector('#usage');
          return {
            panel: el.querySelector('[data-uview-panel]')?.dataset.uviewPanel || '',
            say: el.querySelectorAll('.u-say-card').length,
            rows: el.querySelectorAll('.u-r-wrap').length,
            tiles: el.querySelectorAll('.u-tile').length,
            lanes: el.querySelectorAll('.u-ln:not(.ax)').length,
            zeroTxt: el.querySelector('.u-empty')?.textContent || '',
            zcodeInit: el.querySelector('[data-agent-logo="zcode"]')?.textContent?.trim() || '',
            overflow: Math.max(0, el.scrollWidth - el.clientWidth)
          };
        })()`)
        assert.equal(res.overflow, 0, `${view} n=${n} no horizontal overflow`)
        if (n === 0) assert.match(res.zeroTxt, /Sign in to an agent/)
        else if (view === 'table') {
          assert.equal(res.say, n === 1 ? 0 : 2, `table n=${n} summary cards`)
          assert.equal(res.rows, u.providers.length, `table n=${n} rows`)
        } else {
          assert.equal(res.tiles, u.providers.length, `timeline n=${n} tiles`)
          assert.ok(res.lanes >= n, `timeline n=${n} keeps lanes even without pace`)
        }
        if (n === 14) assert.equal(res.zcodeInit, 'Z', `${view} zcode falls back to Z`)
      }
    }

    // 3. Check Timeline keeps unknown-pace limits with % + reset tick (no pace duration bar <i>).
    const noPaceU = mkUsage(4, { withPace: false })
    const tlNoPace = await cdp.evalJs(`(async () => {
      window.__U = ${JSON.stringify(noPaceU)};
      await loadUsage(true);
      const lane = document.querySelector('[data-ulane="claude:weekly"]');
      return {
        exists: !!lane,
        hasDurationBar: !!lane?.querySelector('.u-lane i'),
        hasResetTick: !!lane?.querySelector('.u-lane s'),
        endText: lane?.querySelector('.u-ln-end')?.textContent?.trim() || ''
      };
    })()`)
    assert.equal(tlNoPace.exists, true, 'unknown-pace limit stays in Timeline')
    assert.equal(tlNoPace.hasDurationBar, false, 'unknown-pace limit draws no duration bar')
    assert.equal(tlNoPace.hasResetTick, true, 'unknown-pace limit still draws reset tick')
    assert.match(tlNoPace.endText, /% left/)

    // 4. Switch persistence: expand an agent, select 7d, select a bot, switch Timeline -> Table -> Timeline -> all preserved!
    await cdp.evalJs(`(async () => {
      window.__U = ${JSON.stringify(mkUsage(7))};
      await loadUsage(true);
      document.querySelector('[data-uview="table"]').click();
    })()`)
    await sleep(60)
    // Open bot detail at 1460 & verify 0px upward jump of elements above .u-bdet!
    const detailCheck = await cdp.evalJs(`(async () => {
      document.querySelector('[data-uexpand="claude"]').click();
      document.querySelector('[data-urange="7d"]').click();
      const beforeTop = Math.round(document.querySelector('#usage .u-tb').getBoundingClientRect().top);
      const beforeChartTop = Math.round(document.querySelector('#usage .u-chart').getBoundingClientRect().top);
      document.querySelector('[data-ubot="bot-a"]').click();
      for (let i = 0; i < 40 && !document.querySelector('.u-bd-sec'); i++) await new Promise(r => setTimeout(r, 25));
      const afterTop = Math.round(document.querySelector('#usage .u-tb').getBoundingClientRect().top);
      const afterChartTop = Math.round(document.querySelector('#usage .u-chart').getBoundingClientRect().top);
      const workers5 = document.querySelectorAll('.u-bd-row[data-ubopen="worker"]').length;
      document.querySelector('[data-ubmore="workers"]').click();
      const workers40 = document.querySelectorAll('.u-bd-row[data-ubopen="worker"]').length;
      // Synthetic actions cannot reach the host. Web actions stay Home-only.
      window.__botControlTest=false;
      const opens=()=>window.__REQS.filter(r=>r[0]==='openChat'||r[0]==='openWorker').length;
      const before=opens();
      document.querySelector('[data-ubopen="chat"]').click();
      document.querySelector('[data-ubopen="worker"]').click();
      const guarded=before===opens();
      window.__botControlTest=true;
      orca.web={readOnly:true, opensChat:t=>t==='tok-home-a'};
      drawUsage();
      const webLinks=[...document.querySelectorAll('[data-ubopen]')].map(b=>b.dataset.token);
      delete orca.web;
      drawUsage();
      // Trigger openChat & openWorker
      document.querySelector('[data-ubopen="chat"]').click();
      document.querySelector('[data-ubopen="worker"]').click();
      const bdetText = document.querySelector('.u-bdet').textContent;
      const hasTimeEl = !!document.querySelector('.u-bdet time');
      // Switch Table -> Timeline and verify range=7d, expanded=claude, selected=bot-a all stay!
      document.querySelector('[data-uview="timeline"]').click();
      await new Promise(r => setTimeout(r, 40));
      const inTimeline = {
        panel: document.querySelector('[data-uview-panel]')?.dataset.uviewPanel,
        range7d: document.querySelector('[data-urange="7d"]')?.getAttribute('aria-checked'),
        claudeOpen: !!document.querySelector('[data-uexp-body="claude"]'),
        botOpen: !!document.querySelector('.u-bdet[data-ubdet="bot-a"]')
      };
      // Switch back to Table
      document.querySelector('[data-uview="table"]').click();
      await new Promise(r => setTimeout(r, 40));
      // Close via Escape
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const closedByEsc = !document.querySelector('.u-bdet');
      return {
        beforeTop, afterTop, beforeChartTop, afterChartTop,
        workers5, workers40, inTimeline, closedByEsc, guarded, webLinks,
        hasNotMatched: bdetText.includes('Not matched'),
        hasFromHome: bdetText.includes('from Home'),
        hasDeletedChat: bdetText.includes('Old thread') && bdetText.includes('closed'),
        noEscapedTime: !bdetText.includes('<time') && hasTimeEl,
        openedChat: window.__REQS.some(r => r[0] === 'openChat' && r[1].token === 'tok-home-a'),
        openedWorker: window.__REQS.some(r => r[0] === 'openWorker' && r[1].id === 'disp-0001'),
        savedViewPref: window.__REQS.some(r => r[0] === 'setPrefs' && r[1].usageView === 'timeline')
      };
    })()`)
    assert.equal(detailCheck.afterTop, detailCheck.beforeTop, '0px shift of table when bot detail opens')
    assert.equal(detailCheck.afterChartTop, detailCheck.beforeChartTop, '0px shift of chart when bot detail opens')
    assert.equal(detailCheck.workers5, 5, 'top 5 workers shown initially')
    assert.equal(detailCheck.workers40, 40, '+35 more expands all 40 workers')
    assert.equal(detailCheck.hasNotMatched, true)
    assert.equal(detailCheck.hasFromHome, true)
    assert.equal(detailCheck.hasDeletedChat, true)
    assert.equal(detailCheck.noEscapedTime, true, 'chat timestamp renders real <time> element, not escaped HTML')
    assert.equal(detailCheck.guarded, true)
    assert.deepEqual(detailCheck.webLinks, ['tok-home-a'])
    assert.equal(detailCheck.openedChat, true)
    assert.equal(detailCheck.openedWorker, true)
    assert.equal(detailCheck.savedViewPref, true)
    assert.deepEqual(detailCheck.inTimeline, { panel: 'timeline', range7d: 'true', claudeOpen: true, botOpen: true })
    assert.equal(detailCheck.closedByEsc, true)

    // 5. Widths 220, 300, 360, 640, 1460, 2560 in BOTH Table and Timeline (and narrow bot detail placement + +40% text length!)
    for (const width of [220, 300, 360, 640, 1460, 2560]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false })
      await sleep(80)
      for (const view of ['table', 'timeline'] as const) {
        const check = await cdp.evalJs(`(async () => {
          document.querySelector('[data-uview="${view}"]').click();
          drawUsage();
          await new Promise(r => setTimeout(r, 40));
          const u = document.querySelector('#usage');
          return {
            overflow: Math.max(0, u.scrollWidth - u.clientWidth),
            pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            canSwitch: !!u.querySelector('[data-uview="table"]') && !!u.querySelector('[data-uview="timeline"]')
          };
        })()`)
        assert.equal(check.overflow, 0, `${view} width=${width} #usage overflow`)
        if (width >= 300) assert.equal(check.pageOverflow, 0, `${view} width=${width} page overflow`)
        assert.equal(check.canSwitch, true, `${view} width=${width} switcher reachable`)
      }
      if (width === 360) {
        // At 360, clicking a bot opens .u-bdet directly after that bot button inside .u-ags without moving anything above.
        const narrowDet = await cdp.evalJs(`(async () => {
          const b = document.querySelector('[data-ubot="bot-a"]');
          const beforeY = Math.round(b.getBoundingClientRect().top);
          b.click();
          for (let i = 0; i < 40 && !document.querySelector('.u-bd-sec'); i++) await new Promise(r => setTimeout(r, 25));
          const b2 = document.querySelector('[data-ubot="bot-a"]');
          const afterY = Math.round(b2.getBoundingClientRect().top);
          const nextIsDet = b2.nextElementSibling?.classList.contains('u-bdet');
          const ov = Math.max(0, document.querySelector('#usage').scrollWidth - document.querySelector('#usage').clientWidth);
          b2.click(); // re-click closes
          return { beforeY, afterY, nextIsDet, ov, closed: !document.querySelector('.u-bdet') };
        })()`)
        assert.equal(narrowDet.afterY, narrowDet.beforeY, '360px: 0px shift above clicked bot')
        assert.equal(narrowDet.nextIsDet, true, '360px: detail opens directly below clicked bot')
        assert.equal(narrowDet.ov, 0, '360px: bot detail no overflow')
        assert.equal(narrowDet.closed, true, 're-click closes detail')
      }
    }

    // 6. +40% longer translated strings at 360 & 1460: zero horizontal overflow!
    // U_STR exposes read-only getters. Supply long messages through the real locale binding.
    const source = readFileSync(new URL('./lang-en.js', import.meta.url), 'utf8')
    const long = JSON.parse(source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1),
      (_, v) => typeof v === 'string' ? v + ' ' + 'x'.repeat(Math.ceil(v.length * 0.4)) : v)
    await cdp.evalJs(`I18.load('en-XA', ${JSON.stringify(long)})`)
    for (const w of [360, 1460]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1400, deviceScaleFactor: 1, mobile: false })
      await sleep(60)
      const longCheck = await cdp.evalJs(`(async () => {
        const saved = I18.lang, before = { ...U_STR };
        try {
          I18.choose('en-XA');
          drawUsage();
          await new Promise(r => setTimeout(r, 30));
          const u = document.querySelector('#usage');
          return {
            extended: Object.entries(before).every(([key, v]) => U_STR[key].length >= v.length * 1.4),
            visible: u.clientWidth > 0 && u.querySelector('#u-title').innerText === U_STR.title,
            overflow: Math.max(0, u.scrollWidth - u.clientWidth)
          };
        } finally { I18.choose(saved); drawUsage(); }
      })()`)
      assert.deepEqual(longCheck, { extended: true, visible: true, overflow: 0 }, `+40% longer labels do not overflow at ${w}`)
    }

    // 7. Limits only & Off behavior
    const modes = await cdp.evalJs(`(async () => {
      window.__U = { ...${JSON.stringify(mkUsage(3))}, only: 'limits', models: [], byAgent: [], agents: [] };
      await loadUsage(true);
      const limOnly = {
        hidden: document.querySelector('#usage').hidden,
        hasTable: !!document.querySelector('[data-uview-panel]'),
        hasRange: !!document.querySelector('[data-urange]'),
        hasByBot: !!document.querySelector('.u-by')
      };
      window.__U = { missing: 'off' };
      await loadUsage(true);
      const offHidden = document.querySelector('#usage').hidden;
      return { limOnly, offHidden };
    })()`)
    assert.deepEqual(modes.limOnly, { hidden: false, hasTable: true, hasRange: false, hasByBot: false })
    assert.equal(modes.offHidden, true)

    // 8. Regression checks (#2, #3, #4, #5, #6, #14, #15, #16, #17, #18): 0% exhausted, unknown pace, silent refresh,
    //    focus restore, inline detail under clicked row of 36 bots, single Escape, $0 balance, money+limits, Timeline header, ARIA radios.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1460, height: 1000, deviceScaleFactor: 1, mobile: false })
    await sleep(60)
    const reg = await cdp.evalJs(`(async () => {
      const bots36 = Array.from({ length: 36 }, (_, i) => ({
        bot: 'bot-' + i,
        today: [10000 - i * 100, 2000, 0, 0],
        week: [50000 - i * 500, 10000, 0, 0],
        chat: 5000, worker: 5000,
        byAgent: { claude: { today: [10000 - i * 100, 2000, 0, 0], week: [50000 - i * 500, 10000, 0, 0] } },
        models: {}
      }));
      const uUnknown = {
        ...${JSON.stringify(mkUsage(2, { withPace: false }))},
        agents: bots36
      };
      uUnknown.providers[0].limits[0].pace = null;
      uUnknown.providers[1].limits[0].pace = null;
      // Add money alongside limits on provider 0 (#16) and $0 balance on deepseek (#14)
      uUnknown.providers[0].money = { kind: 'credit', used: 10, limit: 50, remaining: 40, currency: 'USD', label: 'API credit' };
      uUnknown.providers.push({
        id: 'deepseek', name: 'DeepSeek', plan: 'API', connected: true, unreadable: false, fetching: false, reason: '', readAt: window.T - 60000, source: 'orca',
        accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [],
        money: { kind: 'balance', remaining: 0, currency: 'USD', label: 'Prepaid balance' }
      });
      window.__U = uUnknown;
      prefsNow.usageView = 'table';
      await loadUsage(true);
      const sumUnknown = document.querySelector('.u-say-card')?.textContent || '';
      const zeroBalW = document.querySelector('[data-uagent="deepseek"] .u-pbar i')?.style.width || '';

      // 0% left -> Limit reached, NOT "Nothing runs out" and NOT "Out in about 1 m" (#2, #15)
      const uEx = structuredClone(uUnknown);
      uEx.providers[0].limits[0].left = 0;
      uEx.providers[0].limits[0].used = 100;
      uEx.providers[0].limits[0].pace = { exhausted: true, runsOut: true, hoursLeft: 0, beforeResetHours: 3.5, hoursToReset: 3.5 };
      window.__U = uEx;
      await loadUsage(true);
      const sumEx = document.querySelector('.u-say-card')?.textContent || '';
      const rowEx = document.querySelector('[data-uagent="claude"] .u-k-p')?.textContent || '';

      // Timeline drawer header (#17) and money lane alongside limits (#16) + ARIA radio ArrowRight (#18)
      const tblRadio = document.querySelector('[data-uview="table"]');
      tblRadio.focus();
      tblRadio.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await new Promise(r => setTimeout(r, 40));
      const tlActive = document.querySelector('[data-uview="timeline"]')?.getAttribute('aria-checked');
      const moneyLaneWithLimits = !!document.querySelector('[data-ulane="claude:money"]');
      uExpandedAgents.delete('claude');
      drawUsage();
      document.querySelector('.u-tile[data-uexpand="claude"]')?.click();
      await new Promise(r => setTimeout(r, 40));
      const tlDrawerHead = document.querySelector('[data-uexp-body="claude"] .u-dt-hd')?.textContent || '';
      document.querySelector('[data-uview="table"]')?.click();
      await new Promise(r => setTimeout(r, 40));

      // Bot button has no role="listitem" (#18), opens inline directly after clicked row #3 of 36 (#5)
      const b3 = document.querySelector('[data-ubot="bot-2"]');
      const b3Role = b3.getAttribute('role');
      window.__BD = (b, r) => ({ ...${JSON.stringify(mkBotDetail('bot-2', '24h'))}, bot: b, range: r });
      b3.click();
      for (let i = 0; i < 40 && !document.querySelector('.u-bd-sec'); i++) await new Promise(r => setTimeout(r, 25));
      const b3After = document.querySelector('[data-ubot="bot-2"]');
      const inlineWide = b3After.nextElementSibling?.classList.contains('u-bdet');
      const detHBefore = Math.round(document.querySelector('.u-bdet').getBoundingClientRect().height);

      // Silent 60s refresh does NOT flash "Loading details…" or shrink height (#3)
      let loadingSeen = false;
      const origReq = window.orca.plugin.request;
      window.orca.plugin.request = async (n, inp) => {
        if (n === 'usageBot') {
          await new Promise(r => setTimeout(r, 80));
          if ((document.querySelector('.u-bdet')?.textContent || '').includes('Loading details')) loadingSeen = true;
        }
        return origReq(n, inp);
      };
      await loadUsage(false);
      await new Promise(r => setTimeout(r, 120));
      window.orca.plugin.request = origReq;
      const detHAfter = Math.round(document.querySelector('.u-bdet').getBoundingClientRect().height);

      // Focus restore on +N more and on × close (#4)
      const moreBtn = document.querySelector('[data-ubmore="workers"]');
      moreBtn.focus();
      moreBtn.click();
      const focusAfterMore = document.activeElement?.dataset?.ubmore || '';
      const closeBtn = document.querySelector('[data-ubdet-close="1"]');
      closeBtn.focus();
      closeBtn.click();
      const focusAfterClose = document.activeElement?.dataset?.ubot || '';

      // Single Escape does NOT clear Usage selection when already defaultPrevented (#6)
      document.querySelector('[data-ubot="bot-2"]').click();
      for (let i = 0; i < 40 && !document.querySelector('.u-bd-sec'); i++) await new Promise(r => setTimeout(r, 25));
      const prevEvt = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      prevEvt.preventDefault();
      document.dispatchEvent(prevEvt);
      const stayedOnPreventedEsc = !!document.querySelector('.u-bdet');

      // Stale/error-retained 8% Claude + 80% safe Codex: never claim "Nothing runs out", then test retry & 0% priority in Table & Timeline
      const mkMix = (claudeLim, claudeMeta, extra = []) => ({
        ...structuredClone(uUnknown),
        providers: [
          { id: 'claude', name: 'Claude', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [claudeLim], money: null, ...claudeMeta },
          { id: 'codex', name: 'Codex', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [{ provider: 'codex', window: 'weekly', label: 'Weekly', minutes: 10080, used: 20, left: 80, resetsAt: window.T + 86400000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: false, hoursLeft: 120, beforeResetHours: 0 } }], money: null },
          ...extra
        ]
      });
      // (a) Error-retained 8% Claude (unreadable=true, stale=true) + safe Codex
      prefsNow.usageView = 'table';
      window.__U = mkMix({ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 92, left: 8, resetsAt: window.T + 86400000, at: window.T - 60000, stale: true, pace: null }, { unreadable: true, reason: 'network' });
      await loadUsage(true);
      const staleErrTable = document.querySelector('.u-say-card')?.textContent || '';
      const staleErrRow = document.querySelector('[data-uagent="claude"] .u-k-p')?.textContent || '';
      prefsNow.usageView = 'timeline'; drawUsage();
      const staleErrTl = document.querySelector('[data-ulane="claude:weekly"]')?.textContent || '';
      const staleErrTlClass = document.querySelector('[data-ulane="claude:weekly"]')?.classList.contains('stale');
      // (b) Stale 8% Claude even with unreadable=false + safe Codex -> still NEVER claims "Nothing runs out"
      prefsNow.usageView = 'table';
      window.__U = mkMix({ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 92, left: 8, resetsAt: window.T + 86400000, at: window.T - 60000, stale: true, pace: null }, { unreadable: false, reason: '' });
      await loadUsage(true);
      const staleOnlyTable = document.querySelector('.u-say-card')?.textContent || '';
      // (c) Stale 0% Claude + fresh safe Codex -> stale 0% does NOT claim confirmed "Limit reached" or "Nothing runs out"
      window.__U = mkMix({ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 100, left: 0, resetsAt: window.T + 86400000, at: window.T - 60000, stale: true, pace: null }, { unreadable: true, reason: 'timeout' });
      await loadUsage(true);
      const staleZeroTable = document.querySelector('.u-say-card')?.textContent || '';
      // (d) Stale/error Claude + unknown pace provider + fresh 0% exhausted provider -> real fresh 0% wins priority in Table & Timeline
      window.__U = mkMix(
        { provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 92, left: 8, resetsAt: window.T + 86400000, at: window.T - 60000, stale: true, pace: null },
        { unreadable: true, reason: 'network' },
        [
          { id: 'kimi', name: 'Kimi', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [{ provider: 'kimi', window: 'weekly', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: window.T + 86400000, at: window.T - 60000, stale: false, pace: null }], money: null },
          { id: 'grok', name: 'Grok', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca', accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [{ provider: 'grok', window: 'session', label: '5-hour', minutes: 300, used: 100, left: 0, resetsAt: window.T + 7200000, at: window.T - 60000, stale: false, pace: { exhausted: true, runsOut: true, hoursLeft: 0, beforeResetHours: 2 } }], money: null }
        ]
      );
      await loadUsage(true);
      const prioTable = document.querySelector('.u-say-card')?.textContent || '';
      prefsNow.usageView = 'timeline'; drawUsage();
      const prioTlFirst = document.querySelector('[data-ulane]')?.getAttribute('data-ulane') || '';
      const prioTlFirstText = document.querySelector('[data-ulane]')?.textContent || '';
      // (e) Retry succeeds: Claude recovers fresh 8% running out -> Table shows Runs out first, Timeline ranks Claude first
      prefsNow.usageView = 'table';
      window.__U = mkMix({ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 92, left: 8, resetsAt: window.T + 86400000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: true, hoursLeft: 1, beforeResetHours: 23 } }, { unreadable: false, reason: '' });
      await loadUsage(true);
      const retryOutTable = document.querySelector('.u-say-card')?.textContent || '';
      prefsNow.usageView = 'timeline'; drawUsage();
      const retryOutTlFirst = document.querySelector('[data-ulane]')?.getAttribute('data-ulane') || '';
      // (f) All fresh & safe -> now Table legitimately says "Nothing runs out before it resets"
      prefsNow.usageView = 'table';
      window.__U = mkMix({ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 20, left: 80, resetsAt: window.T + 86400000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: false, hoursLeft: 120, beforeResetHours: 0 } }, { unreadable: false, reason: '' });
      await loadUsage(true);
      const allSafeTable = document.querySelector('.u-say-card')?.textContent || '';

      // Web usageDetails delayed response & immediate invalidation without waiting 60s
      let webOn = true;
      window.orca.web = { readOnly: true, get usageDetails() { return webOn } };
      let resolveSlow = null;
      const origReq2 = window.orca.plugin.request;
      window.orca.plugin.request = async (n, inp) => {
        if (n === 'usageBot') return new Promise(res => { resolveSlow = () => res({ ...${JSON.stringify(mkBotDetail('bot-1', '24h'))}, bot: inp.bot, range: inp.range, total: 99999 }) });
        return origReq2(n, inp);
      };
      // Open bot-1 while ON (starts slow request)
      uSelectBot('bot-1');
      await new Promise(r => setTimeout(r, 30));
      // Turn OFF mid-flight -> immediately invalidated before 60s poll
      webOn = false;
      uWebUsageDetailsChanged(false, 2);
      const webOffImmediate = document.querySelector('.u-bdet')?.textContent || '';
      const webOffDetNull = uBotDetail === null;
      // Turn back ON (on -> off -> on) and THEN resolve the first slow response -> MUST still be discarded!
      webOn = true;
      uWebUsageDetailsChanged(true, 3);
      resolveSlow && resolveSlow();
      await new Promise(r => setTimeout(r, 40));
      const webAfterOnOffOnDetNull = uBotDetail === null;
      const webAfterOnOffOnHas99 = (document.querySelector('.u-bdet')?.textContent || '').includes('99');
      // Usage read reduction to limits clears open detail immediately
      uBotDetail = { total: 12345, bot: 'bot-1', range: '24h' };
      window.__U = { ...window.__U, only: 'limits', models: [], byAgent: [], agents: [] };
      await loadUsage(true);
      const clearedOnLimits = uBotDetail === null && uSelectedBot === null;
      window.orca.plugin.request = origReq2;
      delete window.orca.web;

      // Defect 1: Gemini primary pool (5h & weekly) is main bar and Most room now; 3p stays in Other limits & drawer extra section.
      prefsNow.usageView = 'table';
      const uGem = structuredClone(uUnknown);
      uGem.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: window.T + 4 * 86400000, at: window.T - 60000, stale: false, pace: { runsOut: false, hoursLeft: null, beforeResetHours: 0 } }]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 10, left: 90, resetsAt: window.T + 4 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 20, left: 80, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: '3p-5h', pool: 'extra', label: '5-hour · Claude & GPT models', minutes: 300, used: 100, left: 0, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: { exhausted: true, runsOut: true, hoursLeft: 0, beforeResetHours: 2 } },
            { provider: 'antigravity', window: '3p-weekly', pool: 'extra', label: 'Weekly · Claude & GPT models', minutes: 10080, used: 95, left: 5, resetsAt: window.T + 3 * 86400000, at: window.T - 60000, stale: false, pace: null }
          ]
        }
      ];
      window.__U = uGem;
      await loadUsage(true);
      const agyMainBar = document.querySelector('[data-uagent="antigravity"] .u-k-l')?.textContent || '';
      const agyGptBlock = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.textContent || '';
      const agyGptKind = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.getAttribute('data-ugpt') || '';
      const agyOtherCol = document.querySelector('[data-uagent="antigravity"] .u-k-o')?.textContent || '';
      const mostRoomCard = document.querySelectorAll('.u-say-card')[1]?.textContent || '';
      document.querySelector('[data-uexpand="antigravity"]')?.click();
      await new Promise(r => setTimeout(r, 30));
      const agyDrawerPools = [...document.querySelectorAll('[data-uexp-body="antigravity"] .u-dt-lim')].map(el => el.dataset.upool);
      const agyDrawerSub = document.querySelector('[data-uexp-body="antigravity"] .u-dt-sub')?.textContent || '';
      uExpandedAgents.delete('antigravity');

      // Defect 2: Recent-pace fast drain aligns across Summary, Table, Timeline & Drawer; tiny non-zero 0.4% never rounds to 0%.
      const uFast = structuredClone(uUnknown);
      uFast.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 1, workers: 0 }, money: null,
          limits: [{ provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: window.T + 30 * 3600000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: true, hoursLeft: 4, beforeResetHours: 26, hoursToReset: 30, ratePerHour: 15, basis: 'recent' } }]
        },
        {
          id: 'codex', name: 'Codex', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'codex', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 99.6, left: 0.4, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null }]
        }
      ];
      window.__U = uFast;
      uExpandedAgents.delete('claude');
      await loadUsage(true);
      const fastSummary = document.querySelector('.u-say-card')?.textContent || '';
      const fastTableRow = document.querySelector('[data-uagent="claude"] .u-k-p')?.textContent || '';
      const tinyNonZeroRow = document.querySelector('[data-uagent="codex"] .u-k-l')?.textContent || '';
      document.querySelector('[data-uexpand="claude"]')?.click();
      await new Promise(r => setTimeout(r, 30));
      const fastDrawerPace = document.querySelector('[data-uexp-body="claude"] .u-dt-pace')?.textContent || '';
      prefsNow.usageView = 'timeline'; drawUsage();
      const fastTlLane = document.querySelector('[data-ulane="claude:weekly"] .u-ln-end')?.textContent || '';
      const tinyTlLane = document.querySelector('[data-ulane="codex:session"] .u-ln-end')?.textContent || '';
      uExpandedAgents.delete('claude');
      prefsNow.usageView = 'table';

      // Patch 3: Opt-in Even pace guide (usage.paceGuide, default off) renders in agent details only,
      // separate from burn-rate prediction, with exact un-clamped delta & allowed rate, hiding untrustworthy limits.
      const uGuide = structuredClone(uUnknown);
      uGuide.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 70, left: 30, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: window.T + 8 * 86400000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'claude', window: 'monthly', pool: 'primary', label: 'Monthly', minutes: null, used: 50, left: 50, resetsAt: window.T + 10 * 86400000, at: window.T - 60000, stale: false, pace: null }
          ]
        }
      ];
      window.__U = uGuide;
      prefsNow.paceGuide = 'off';
      uExpandedAgents.add('claude');
      await loadUsage(true);
      const guideWhenOff = document.querySelectorAll('[data-uguide]').length;
      prefsNow.paceGuide = 'on';
      drawUsage();
      const guideLines = [...document.querySelectorAll('[data-uexp-body="claude"] [data-uguide]')].map(e => e.textContent);
      const guideOutsideDrawer = document.querySelectorAll('#usage [data-uguide]').length - guideLines.length;
      prefsNow.paceGuide = 'off';
      uExpandedAgents.delete('claude');

      // Follow-up fixes: rapid surge warning (basis=surge), extra-only primary unavailable (preserving 3p),
      // and extra 3p 0% not hijacking primary Summary/Timeline over primary Claude recent burst.
      const uFollow = structuredClone(uUnknown);
      uFollow.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 50, left: 50, resetsAt: window.T + 110 * 60000, at: window.T, stale: false, pace: { exhausted: false, runsOut: true, hoursLeft: null, beforeResetHours: 0, hoursToReset: 110 / 60, ratePerHour: 228, basis: 'surge' } }]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [{ provider: 'antigravity', window: '3p-weekly', pool: 'extra', label: 'Weekly · Claude & GPT models', minutes: 10080, used: 7, left: 93, resetsAt: window.T + 2 * 86400000, at: window.T, stale: false, pace: null }]
        }
      ];
      window.__U = uFollow;
      prefsNow.usageView = 'table';
      await loadUsage(true);
      const surgeSummary = document.querySelector('.u-say-card')?.textContent || '';
      const surgeMostRoom = document.querySelectorAll('.u-say-card')[1]?.textContent || '';
      const surgeTableCell = document.querySelector('[data-uagent="claude"] .u-k-p')?.textContent || '';
      const extraOnlyMain = document.querySelector('[data-uagent="antigravity"] .u-k-l')?.textContent || '';
      const extraOnlyGpt = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.textContent || '';
      const extraOnlyOther = document.querySelector('[data-uagent="antigravity"] .u-k-o')?.textContent || '';
      prefsNow.usageView = 'timeline'; drawUsage();
      const surgeTlEnd = document.querySelector('[data-ulane="claude:session"] .u-ln-end')?.textContent || '';
      const surgeTlHasBar = !!document.querySelector('[data-ulane="claude:session"] .u-lane i');
      const followTlOrder = [...document.querySelectorAll('[data-ulane]')].map(e => e.getAttribute('data-ulane'));
      prefsNow.usageView = 'table';

      // Item 1373 Patch 1: Collapsed dual 5h+weekly across all applicable AIs (wide + narrow),
      // separate Gemini internal GPT (shared / dedicated / none vs 0%), unproven 3p & independent Codex isolation.
      const uDual = structuredClone(uUnknown);
      uDual.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 1, workers: 0 }, money: null,
          limits: [
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 25, left: 75, resetsAt: window.T + 3 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: window.T + 4 * 86400000, at: window.T - 60000, stale: false, pace: null }
          ]
        },
        {
          id: 'codex', name: 'Codex', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'codex', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 15, left: 85, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'codex', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 30, left: 70, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: null }
          ]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 10, left: 90, resetsAt: window.T + 4 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 20, left: 80, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: 'gpt-5h', pool: 'extra', poolGroup: 'GPT models', gptPool: 'dedicated', label: '5-hour · GPT models', minutes: 300, used: 100, left: 0, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: 'gpt-weekly', pool: 'extra', poolGroup: 'GPT models', gptPool: 'dedicated', label: 'Weekly · GPT models', minutes: 10080, used: 60, left: 40, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: '3p-5h', pool: 'extra', poolGroup: 'Third-party models', gptPool: null, label: '5-hour · Third-party models', minutes: 300, used: 50, left: 50, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null }
          ]
        }
      ];
      window.__U = uDual;
      await loadUsage(true);
      const claudeWinsWide = [...document.querySelectorAll('[data-uagent="claude"] .u-k-l [data-uwin]')].map(e => e.getAttribute('data-uwin'));
      const codexWinsWide = [...document.querySelectorAll('[data-uagent="codex"] .u-k-l [data-uwin]')].map(e => e.getAttribute('data-uwin'));
      const codexHasGpt = !!document.querySelector('[data-uagent="codex"] .u-k-gpt');
      const agyDedKind = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.getAttribute('data-ugpt') || '';
      const agyDedText = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.textContent || '';
      const agyOther3p = document.querySelector('[data-uagent="antigravity"] .u-k-o')?.textContent || '';

      // Antigravity with NO proven GPT (only unproven 3p) -> shows Not reported, NEVER 0%
      const uNoGpt = structuredClone(uDual);
      uNoGpt.providers[2].limits = [
        uDual.providers[2].limits[0],
        uDual.providers[2].limits[1],
        uDual.providers[2].limits[4]
      ];
      window.__U = uNoGpt;
      await loadUsage(true);
      const agyNoGptKind = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.getAttribute('data-ugpt') || '';
      const agyNoGptText = document.querySelector('[data-uagent="antigravity"] .u-k-gpt')?.textContent || '';
      const agyNoGptBars = document.querySelectorAll('[data-uagent="antigravity"] .u-k-gpt .u-pbar').length;

      // Single-window provider (Codex monthly only) alongside dual-window Claude & Antigravity
      const uMixWin = structuredClone(uDual);
      uMixWin.providers[1].limits = [{ provider: 'codex', window: 'monthly', pool: 'primary', label: 'Monthly', minutes: 43200, used: 22, left: 78, resetsAt: window.T + 15 * 86400000, at: window.T - 60000, stale: false, pace: null }];
      window.__U = uMixWin;
      await loadUsage(true);
      const codexSingleWins = [...document.querySelectorAll('[data-uagent="codex"] .u-k-l [data-uwin]')].map(e => e.getAttribute('data-uwin'));

      return { sumUnknown, zeroBalW, sumEx, rowEx, tlActive, moneyLaneWithLimits, tlDrawerHead, b3Role, inlineWide, detHBefore, detHAfter, loadingSeen, focusAfterMore, focusAfterClose, stayedOnPreventedEsc, staleErrTable, staleErrRow, staleErrTl, staleErrTlClass, staleOnlyTable, staleZeroTable, prioTable, prioTlFirst, prioTlFirstText, retryOutTable, retryOutTlFirst, allSafeTable, webOffImmediate, webOffDetNull, webAfterOnOffOnDetNull, webAfterOnOffOnHas99, clearedOnLimits, agyMainBar, agyGptBlock, agyGptKind, agyOtherCol, mostRoomCard, agyDrawerPools, agyDrawerSub, fastSummary, fastTableRow, tinyNonZeroRow, fastDrawerPace, fastTlLane, tinyTlLane, guideWhenOff, guideLines, guideOutsideDrawer, surgeSummary, surgeMostRoom, surgeTableCell, extraOnlyMain, extraOnlyGpt, extraOnlyOther, surgeTlEnd, surgeTlHasBar, followTlOrder, claudeWinsWide, codexWinsWide, codexHasGpt, agyDedKind, agyDedText, agyOther3p, agyNoGptKind, agyNoGptText, agyNoGptBars, codexSingleWins };
    })()`)
    // Verify narrow widths (900, 640, 340, 220) keep both 5h+weekly and separate Gemini internal GPT visible with 0 horizontal overflow
    for (const w of [900, 640, 340, 220]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
      await sleep(30)
      const nw = await cdp.evalJs(`(() => {
        drawUsage();
        const clWins = [...document.querySelectorAll('[data-uagent="claude"] .u-k-l [data-uwin]')].filter(e => e.offsetHeight > 0).map(e => e.getAttribute('data-uwin'));
        const agyWins = [...document.querySelectorAll('[data-uagent="antigravity"] .u-k-l [data-uwin]')].filter(e => e.offsetHeight > 0).map(e => e.getAttribute('data-uwin'));
        const agyGpt = document.querySelector('[data-uagent="antigravity"] .u-k-gpt');
        const gptWins = [...document.querySelectorAll('[data-uagent="antigravity"] .u-k-gpt [data-uwin]')].filter(e => e.offsetHeight > 0).map(e => e.getAttribute('data-uwin'));
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        return { clWins, agyWins, gptVisible: !!agyGpt && agyGpt.offsetHeight > 0, gptWins, overflow };
      })()`)
      assert.deepEqual(nw.clWins, ['session', 'weekly'], `collapsed Claude keeps both 5h+weekly visible at ${w}px`)
      assert.deepEqual(nw.agyWins, ['gemini-5h', 'gemini-weekly'], `collapsed Antigravity keeps both Gemini 5h+weekly visible at ${w}px`)
      assert.equal(nw.gptVisible, true, `separate Gemini internal GPT stays visible at ${w}px`)
      assert.deepEqual(nw.gptWins, ['gpt-5h', 'gpt-weekly'], `Gemini internal GPT shows both windows at ${w}px`)
      assert.ok(nw.overflow <= 0, `no horizontal overflow at ${w}px (got ${nw.overflow})`)
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1460, height: 1000, deviceScaleFactor: 1, mobile: false })
    assert.deepEqual(reg.codexSingleWins, ['monthly'], 'single-window provider renders only its single window')

    // Item 1373 Patch 2: Left/Used toggle (default left), immediate save/reflection, numerical & directional
    // consistency across Table, Summary, Bars, Even-pace mark & guide, Drawer, Account comparison, Credit,
    // Timeline, Help note, and narrow widths — while preserving judgment, sort order, and tiny non-zero boundaries.
    const lu = await cdp.evalJs(`(async () => {
      const uMode = {
        ...${JSON.stringify(mkUsage(3, { withPace: true }))},
        comparisons: {
          claude: [
            { number: 1, active: true, limits: [{ window: 'session', minutes: 300, at: window.T - 60000, left: 30, resetsAt: window.T + 2 * 3600000, observed: false, expiresAt: window.T + 600000, pace: null }] },
            { number: 2, active: false, limits: [{ window: 'session', minutes: 300, at: window.T - 60000, left: 82, resetsAt: window.T + 3 * 3600000, observed: false, expiresAt: window.T + 600000, pace: null }] }
          ]
        }
      };
      uMode.providers = [
        {
          id: 'claude', name: 'Claude', plan: 'Max 20x', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 2, active: 1 }, running: { chats: 1, workers: 0 }, money: null,
          limits: [
            { provider: 'claude', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 70, left: 30, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: true, hoursLeft: 1, beforeResetHours: 1, hoursToReset: 2, ratePerHour: 30, basis: 'recent' } },
            { provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 20, left: 80, resetsAt: window.T + 4 * 86400000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: false, hoursLeft: null, beforeResetHours: 0, hoursToReset: 96, ratePerHour: 0.2, basis: 'safe' } }
          ]
        },
        {
          id: 'codex', name: 'Codex', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'codex', window: 'session', pool: 'primary', label: '5-hour', minutes: 300, used: 99.6, left: 0.4, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'codex', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 10, left: 90, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: { exhausted: false, runsOut: false, hoursLeft: null, beforeResetHours: 0, hoursToReset: 120, ratePerHour: 0.1, basis: 'safe' } }
          ]
        },
        {
          id: 'antigravity', name: 'Antigravity', plan: 'Ultra', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'orca',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, money: null,
          limits: [
            { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', label: '5-hour · Gemini models', minutes: 300, used: 15, left: 85, resetsAt: window.T + 3 * 3600000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', label: 'Weekly · Gemini models', minutes: 10080, used: 25, left: 75, resetsAt: window.T + 5 * 86400000, at: window.T - 60000, stale: false, pace: null },
            { provider: 'antigravity', window: '3p-5h', pool: 'extra', poolGroup: 'Claude and GPT models', gptPool: 'shared', label: '5-hour · Claude & GPT models', minutes: 300, used: 100, left: 0, resetsAt: window.T + 2 * 3600000, at: window.T - 60000, stale: false, pace: { exhausted: true, runsOut: true, hoursLeft: 0, beforeResetHours: 2 } }
          ]
        },
        {
          id: 'opencode', name: 'OpenCode', plan: 'Claude API credit', connected: true, fetching: false, unreadable: false, reason: '', readAt: window.T - 60000, source: 'opencode',
          accounts: { count: 1, active: 1 }, running: { chats: 0, workers: 0 }, limits: [],
          money: { kind: 'credit', used: 64, limit: 80, remaining: 16, currency: 'USD', start: window.T - 10 * 86400000, resetsAt: window.T + 20 * 86400000, estimate: true, label: 'Claude API credit' }
        }
      ];
      window.__U = uMode;
      prefsNow.usageView = 'table';
      prefsNow.usageDisplay = 'left';
      prefsNow.paceGuide = 'on';
      uExpandedAgents.add('claude');
      window.__REQS.length = 0;
      await loadUsage(true);

      const snapMode = () => {
        const cl5 = document.querySelector('[data-uagent="claude"] .u-k-l [data-uwin="session"]');
        const cx5 = document.querySelector('[data-uagent="codex"] .u-k-l [data-uwin="session"]');
        const gpt5 = document.querySelector('[data-uagent="antigravity"] .u-k-gpt [data-uwin="3p-5h"]');
        const oc = document.querySelector('[data-uagent="opencode"] .u-k-l');
        return {
          modeChecked: document.querySelector('[data-umode][aria-checked="true"]')?.getAttribute('data-umode'),
          agentsOrder: [...document.querySelectorAll('.u-r-wrap')].map(e => e.getAttribute('data-uagent')),
          cl5Text: cl5?.textContent || '',
          cl5W: cl5?.querySelector('.u-pbar i')?.style.width || '',
          cl5Mark: cl5?.querySelector('.u-pbar s')?.style.left || '',
          cl5Cls: cl5?.querySelector('.u-pbar')?.className || '',
          cx5Text: cx5?.textContent || '',
          cx5Cls: cx5?.querySelector('.u-pbar')?.className || '',
          gpt5Text: gpt5?.textContent || '',
          gpt5W: gpt5?.querySelector('.u-pbar i')?.style.width || '',
          gpt5Cls: gpt5?.querySelector('.u-pbar')?.className || '',
          ocText: oc?.textContent || '',
          ocW: oc?.querySelector('.u-pbar i')?.style.width || '',
          say0: document.querySelectorAll('.u-say-card')[0]?.textContent || '',
          say1: document.querySelectorAll('.u-say-card')[1]?.textContent || '',
          note: document.querySelector('.u-ft')?.textContent || '',
          guide: document.querySelector('[data-uexp-body="claude"] [data-uguide]')?.textContent || '',
          cmp: [...document.querySelectorAll('[data-uexp-body="claude"] .u-ac-limit b')].map(e => e.textContent)
        };
      };
      const leftSnap = snapMode();
      prefsNow.usageView = 'timeline'; drawUsage();
      const tlLeft = {
        order: [...document.querySelectorAll('[data-ulane]')].map(e => e.getAttribute('data-ulane')),
        cl5: document.querySelector('[data-ulane="claude:session"] .u-ln-end')?.textContent || '',
        clW: document.querySelector('[data-ulane="claude:weekly"] .u-ln-end')?.textContent || '',
        cx5: document.querySelector('[data-ulane="codex:session"] .u-ln-end')?.textContent || '',
        gpt5: document.querySelector('[data-ulane="antigravity:3p-5h"] .u-ln-end')?.textContent || '',
        oc: document.querySelector('[data-ulane="opencode:money"] .u-ln-end')?.textContent || ''
      };
      prefsNow.usageView = 'table'; drawUsage();

      // Click Used button via real click -> persists via setPrefs and reflects immediately
      document.querySelector('[data-umode="used"]')?.click();
      await new Promise(r => setTimeout(r, 40));
      const setPrefsCalls = window.__REQS.filter(r => r[0] === 'setPrefs').map(r => r[1]);
      const usedSnap = snapMode();
      prefsNow.usageView = 'timeline'; drawUsage();
      const tlUsed = {
        order: [...document.querySelectorAll('[data-ulane]')].map(e => e.getAttribute('data-ulane')),
        cl5: document.querySelector('[data-ulane="claude:session"] .u-ln-end')?.textContent || '',
        clW: document.querySelector('[data-ulane="claude:weekly"] .u-ln-end')?.textContent || '',
        cx5: document.querySelector('[data-ulane="codex:session"] .u-ln-end')?.textContent || '',
        gpt5: document.querySelector('[data-ulane="antigravity:3p-5h"] .u-ln-end')?.textContent || '',
        oc: document.querySelector('[data-ulane="opencode:money"] .u-ln-end')?.textContent || ''
      };
      // Keyboard ArrowLeft on Used switches back to Left
      const usedBtn = document.querySelector('[data-umode="used"]');
      usedBtn.focus();
      usedBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      await new Promise(r => setTimeout(r, 40));
      const afterArrow = document.querySelector('[data-umode][aria-checked="true"]')?.getAttribute('data-umode');
      prefsNow.paceGuide = 'off';
      prefsNow.usageView = 'table';
      uExpandedAgents.delete('claude');
      return { leftSnap, usedSnap, tlLeft, tlUsed, setPrefsCalls, afterArrow };
    })()`)
    assert.equal(lu.leftSnap.modeChecked, 'left')
    assert.equal(lu.usedSnap.modeChecked, 'used')
    assert.deepEqual(lu.setPrefsCalls, [{ usageDisplay: 'used' }], 'clicking Used persists usageDisplay')
    assert.equal(lu.afterArrow, 'left', 'keyboard ArrowLeft toggles back to Left')
    assert.deepEqual(lu.usedSnap.agentsOrder, lu.leftSnap.agentsOrder, 'agent sort order unchanged')
    assert.deepEqual(lu.tlUsed.order, lu.tlLeft.order, 'Timeline lane sort order unchanged')
    // Bars, markers & color classes
    assert.match(lu.leftSnap.cl5Text, /30% left/)
    assert.match(lu.usedSnap.cl5Text, /70% used/)
    assert.equal(lu.leftSnap.cl5W, '30%')
    assert.equal(lu.usedSnap.cl5W, '70%')
    assert.equal(lu.leftSnap.cl5Mark, '40%')
    assert.equal(lu.usedSnap.cl5Mark, '60%', 'even-pace marker flips from 40% remaining to 60% elapsed')
    assert.equal(lu.usedSnap.cl5Cls, lu.leftSnap.cl5Cls, 'bar level class (judgment) unchanged')
    // Tiny non-zero 0.4% left <-> 99.6% used (never rounds up to 100%)
    assert.match(lu.leftSnap.cx5Text, /0\.4% left/)
    assert.match(lu.usedSnap.cx5Text, /99\.6% used/)
    assert.equal(lu.usedSnap.cx5Cls, lu.leftSnap.cx5Cls, '0.4% critical class unchanged')
    // Exhausted 0% left <-> 100% used on Gemini internal GPT
    assert.match(lu.leftSnap.gpt5Text, /0% left/)
    assert.match(lu.usedSnap.gpt5Text, /100% used/)
    assert.equal(lu.leftSnap.gpt5W, '0%')
    assert.equal(lu.usedSnap.gpt5W, '100%')
    assert.equal(lu.usedSnap.gpt5Cls, lu.leftSnap.gpt5Cls, 'exhausted class unchanged')
    // OpenCode credit bar flips consistently
    assert.match(lu.leftSnap.ocText, /\$16\.00 left/)
    assert.match(lu.usedSnap.ocText, /\$64\.00 used/)
    assert.equal(lu.leftSnap.ocW, '20%')
    assert.equal(lu.usedSnap.ocW, '80%')
    // Summary cards keep same winner & flip % wording
    assert.match(lu.leftSnap.say0, /Claude.*30% left/)
    assert.match(lu.usedSnap.say0, /Claude.*70% used/)
    assert.match(lu.leftSnap.say1, /Antigravity.*75% left/)
    assert.match(lu.usedSnap.say1, /Antigravity.*25% used/)
    // Help note direction flips
    assert.match(lu.leftSnap.note, /ends before it/)
    assert.match(lu.usedSnap.note, /passes it/)
    // Even-pace guide flips sign (-10%p left <-> +10%p used) with identical allowed rate
    assert.equal(lu.leftSnap.guide, 'Even pace: −10%p · up to 15%p/h until reset')
    assert.equal(lu.usedSnap.guide, 'Even pace: +10%p used · up to 15%p/h until reset')
    // Multi-account comparison flips % left <-> % used
    assert.deepEqual(lu.leftSnap.cmp, ['30% left', '82% left'])
    assert.deepEqual(lu.usedSnap.cmp, ['70% used', '18% used'])
    // Timeline text flips consistently
    assert.match(lu.tlLeft.cl5, /out in ~1 h · 30%/)
    assert.match(lu.tlUsed.cl5, /out in ~1 h · 70%/)
    assert.match(lu.tlLeft.clW, /lasts · 80% left/)
    assert.match(lu.tlUsed.clW, /lasts · 20% used/)
    assert.match(lu.tlLeft.cx5, /0\.4% left/)
    assert.match(lu.tlUsed.cx5, /99\.6% used/)
    assert.match(lu.tlLeft.gpt5, /out now · 0%/)
    assert.match(lu.tlUsed.gpt5, /out now · 100%/)
    assert.match(lu.tlLeft.oc, /\$16\.00 of \$80\.00 left/)
    assert.match(lu.tlUsed.oc, /\$64\.00 of \$80\.00 used/)
    assert.match(reg.agyMainBar, /5-hour · Gemini models.*90% left.*Weekly · Gemini models.*80% left/, 'Antigravity main cell shows BOTH 5h and weekly Gemini primary limits simultaneously when collapsed')
    assert.ok(!/Claude & GPT/.test(reg.agyMainBar), '3p must not hijack Antigravity main cell')
    assert.equal(reg.agyGptKind, 'shared', 'proven Claude & GPT pool renders as separate shared internal GPT block')
    assert.match(reg.agyGptBlock, /Claude & GPT models.*5-hour.*0% left.*Weekly.*5% left/, 'internal GPT block shows actual shared pool name and both 5h & weekly limits')
    assert.match(reg.mostRoomCard, /Antigravity.*80% left/, 'Most room now ranks Antigravity by Gemini primary pool (80%), not 3p (0%)')
    assert.deepEqual(reg.agyDrawerPools, ['primary', 'primary', 'extra', 'extra'])
    assert.match(reg.agyDrawerSub, /Internal GPT · shared \(Claude & GPT models\)/)
    assert.deepEqual(reg.claudeWinsWide, ['session', 'weekly'], 'Claude collapsed row shows both 5h and weekly')
    assert.deepEqual(reg.codexWinsWide, ['session', 'weekly'], 'Codex collapsed row shows both 5h and weekly')
    assert.equal(reg.codexHasGpt, false, 'independent Codex row never renders Gemini internal GPT block')
    assert.equal(reg.agyDedKind, 'dedicated', 'dedicated GPT pool renders separately')
    assert.match(reg.agyDedText, /5-hour.*0% left.*Weekly.*40% left/, 'dedicated GPT shows real 0% left and weekly 40% left')
    assert.match(reg.agyOther3p, /Third-party.*50%/, 'unproven third-party bucket stays in Other limits without claiming GPT')
    assert.ok(!/Claude & GPT/.test(reg.agyOther3p), 'unproven third-party bucket must not say Claude & GPT')
    assert.equal(reg.agyNoGptKind, 'none', 'missing/unproven GPT marks data-ugpt=none')
    assert.match(reg.agyNoGptText, /Not reported/)
    assert.ok(!/0%/.test(reg.agyNoGptText), 'missing internal GPT must never display 0%')
    assert.equal(reg.agyNoGptBars, 0, 'missing internal GPT draws no fake 0% bar')
    assert.match(reg.fastSummary, /At recent pace gone in about 4 h/)
    assert.match(reg.fastTableRow, /Out in about 4 h.*recent pace/)
    assert.match(reg.fastDrawerPace, /Out in about 4 h.*recent pace/)
    assert.match(reg.fastTlLane, /out in ~4 h · 60%/)
    assert.match(reg.tinyNonZeroRow, /0\.4% left/, '0.4% remaining must not round down to 0% left')
    assert.ok(!/out now/.test(reg.tinyTlLane), '0.4% remaining must not show out now in Timeline')
    assert.equal(reg.guideWhenOff, 0, 'paceGuide off shows no guide line')
    assert.equal(reg.guideOutsideDrawer, 0, 'paceGuide only renders inside expanded agent drawer')
    assert.deepEqual(reg.guideLines, ['Even pace: −10%p · up to 15%p/h until reset'], 'only valid fresh 5h limit renders guide; H>W weekly and unknown-length monthly stay hidden')
    assert.match(reg.surgeSummary, /Rising fast.*Claude/)
    assert.match(reg.surgeMostRoom, /Claude.*50% left/, 'extra-only 3p Antigravity (93%) must NOT be recommended as Most room now')
    assert.match(reg.surgeTableCell, /Rising fast.*may run out before reset/)
    assert.match(reg.extraOnlyMain, /Primary limit unavailable/, 'extra-only provider shows primary unavailable in main bar')
    assert.match(reg.extraOnlyGpt, /Claude & GPT.*93%/, 'extra-only provider preserves proven shared GPT pool in separate internal GPT block')
    assert.match(reg.surgeTlEnd, /rising fast · 50%/)
    assert.equal(reg.surgeTlHasBar, false, 'surge lane draws no fake duration bar')
    assert.equal(reg.followTlOrder[0], 'claude:session', 'primary surging Claude ranks ahead of extra 3p lane')
    assert.match(reg.sumUnknown, /Pace not yet known/)
    assert.ok(!/Nothing runs out/.test(reg.sumUnknown))
    assert.equal(reg.zeroBalW, '0%', '$0.00 balance bar is 0% wide')
    assert.match(reg.sumEx, /Limit reached/)
    assert.match(reg.rowEx, /Limit reached/)
    assert.ok(!/Out in about 1 m/.test(reg.rowEx))
    assert.equal(reg.tlActive, 'true', 'ArrowRight switches radiogroup to Timeline')
    assert.equal(reg.moneyLaneWithLimits, true, 'money lane shown even when provider has limits')
    assert.match(reg.tlDrawerHead, /Claude/, 'Timeline expanded drawer shows agent name')
    assert.equal(reg.b3Role, null, 'bot button does not carry role="listitem"')
    assert.equal(reg.inlineWide, true, 'wide screen opens detail directly below clicked bot row')
    assert.equal(reg.loadingSeen, false, '60s refresh does not flash Loading details')
    assert.equal(reg.detHAfter, reg.detHBefore, '60s refresh keeps detail height steady')
    assert.equal(reg.focusAfterMore, 'workers', 'focus stays on +N more / Show less')
    assert.equal(reg.focusAfterClose, 'bot-2', 'focus returns to bot row after × close')
    assert.equal(reg.stayedOnPreventedEsc, true, 'already-handled Escape does not also close Usage detail')
    assert.match(reg.staleErrTable, /Pace not yet known/)
    assert.ok(!/Nothing runs out/.test(reg.staleErrTable), 'stale error 8% Claude must not claim Nothing runs out')
    assert.match(reg.staleErrRow, /Network error/)
    assert.equal(reg.staleErrTlClass, true, 'Timeline dims stale error lane')
    assert.match(reg.staleErrTl, /Network error.*8%/)
    assert.ok(!/lasts|out now/i.test(reg.staleErrTl), 'Timeline stale error lane never claims lasts or out now')
    assert.match(reg.staleOnlyTable, /Pace not yet known/)
    assert.ok(!/Nothing runs out/.test(reg.staleOnlyTable), 'stale limit without unreadable flag still blocks Nothing runs out')
    assert.match(reg.staleZeroTable, /Pace not yet known/)
    assert.ok(!/Limit reached|Nothing runs out/.test(reg.staleZeroTable), 'stale 0% does not assert confirmed Limit reached or Nothing runs out')
    assert.match(reg.prioTable, /Limit reached.*Grok/, 'real fresh 0% wins priority over stale/unknown/normal')
    assert.equal(reg.prioTlFirst, 'grok:session', 'Timeline ranks real fresh 0% first')
    assert.match(reg.prioTlFirstText, /out now · 0%/)
    assert.match(reg.retryOutTable, /Runs out first.*Claude/, 'retry success restores Runs out first')
    assert.equal(reg.retryOutTlFirst, 'claude:weekly', 'Timeline ranks recovered running-out Claude first')
    assert.match(reg.allSafeTable, /Nothing runs out before it resets/, 'all fresh & safe legitimately shows Nothing runs out')
    assert.match(reg.webOffImmediate, /Per-bot details are off for the web view/, 'turning web usageDetails off immediately clears open detail')
    assert.equal(reg.webOffDetNull, true, 'uBotDetail cleared immediately on off')
    assert.equal(reg.webAfterOnOffOnDetNull, true, 'late first response across on->off->on discarded')
    assert.equal(reg.webAfterOnOffOnHas99, false, 'late first response never painted')
    assert.equal(reg.clearedOnLimits, true, 'usage reduction to limits clears selected bot & detail')
  } finally {
    await cdp.close()
  }
})
