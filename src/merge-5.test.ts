// merge-5 integration & counterexample tests: merge-4 + questions-fix + 2 non-blocking review fixes.
// Verifies ONLY the new merged touchpoints and counterexamples:
// 1. Ordinary/plain comments vs real partial answers in SQLite live reader (withholds notice when indeterminate; preserves real partial answers; no schema/permission expansion).
// 2. Hidden draft under another window's heldPick blocks Cmd+Enter / Ctrl+Enter / Enter copy/open, and releasing heldPick preserves normal draft + IME and restores Cmd+Enter.
// 3. Narrow 360px Work + tall Usage footer + .dq-foot updates + tab switching (Work <-> Bots) with 0px overflow/clip.
// 4. Web read-only blocks all question-card actions and keeps custom plan text private.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createFileReader, EXPECTED, isPartialAnswerEvidence } from './live.mjs'
import { fromFile, itemExtra } from './items.mjs'
import { createWebView, webPage } from './web.mjs'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { madeBots, madeLayout, madeSnap } from './made-up.ts'
import './layout.js'

const skipBrowser = { skip: !hasChrome && 'no Chrome', timeout: 120000 }
const clean = (e: string[]) => assert.deepEqual(e, [])
const L = (globalThis as any).BotLayout
const NOW = Date.parse('2027-01-02T06:45:00Z')
const HOUR = 3600000, DAY = 24 * HOUR

const bundleData = JSON.stringify({
  text: '1. Ship build?\n- Yes\n- No\n2. Targets?\n- Mac\n- Web',
  ask: {
    context: 'Release gate.',
    questions: [
      { prompt: 'Ship build?', options: [{ label: 'Yes' }, { label: 'No' }], recommended: 0 },
      { prompt: 'Targets?', options: [{ label: 'Mac' }, { label: 'Web' }], multi: true }
    ]
  }
})
const singleData = JSON.stringify({
  text: 'Approve?',
  ask: { questions: [{ prompt: 'Approve?', options: [{ label: 'Yes' }, { label: 'No' }] }] }
})

test('merge-5 partial-answer evidence: ordinary/plain comments never falsely mark partial; real partial answers work; EXPECTED schema unchanged', () => {
  // No read-scope widening in EXPECTED
  assert.deepEqual(EXPECTED['bot-items.sqlite'].item_events, ['id', 'data', 'created_at'])

  // Unit counterexamples
  assert.equal(isPartialAnswerEvidence(singleData, 'e501', [{ data: JSON.stringify({ text: 'Yes' }) }]), false, 'single question cannot be partial')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', []), false, 'no owner comments -> false')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ plain: true, text: 'Ship build? → Yes' }) }]), false, 'plain:true ordinary comment -> false')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ answers: 'e499', decisions: [{ label: 'Yes' }] }) }]), false, 'answers different question -> false')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ text: 'Just checking in later' }) }]), undefined, 'indeterminate ordinary prose -> withholds (undefined)')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ answers: 'e501', decisions: [{ label: 'Yes' }, null] }) }]), true, 'structured sub-answer for e501 -> true')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ text: 'Ship build? → Yes' }) }]), true, 'prompt -> answer evidence -> true')
  assert.equal(isPartialAnswerEvidence(bundleData, 'e501', [{ data: JSON.stringify({ text: 'Mac' }) }]), true, 'exact option match -> true')

  // Real SQLite createFileReader end-to-end check
  const dir = mkdtempSync(join(tmpdir(), 'bc-merge5-db-'))
  try {
    const mkDb = (name: string, sql: string) => { const d = new DatabaseSync(join(dir, name)); d.exec(sql); d.close() }
    mkDb('orchestration.db', `
      CREATE TABLE messages (sequence INTEGER, id TEXT, run_id TEXT, type TEXT, subject TEXT, body TEXT, from_handle TEXT, to_handle TEXT, thread_id TEXT, payload TEXT, created_at TEXT);
      CREATE TABLE worker_dispatches (dispatch_id TEXT, state TEXT, updated_at TEXT);
      CREATE TABLE worker_presence (dispatch_id TEXT, presence TEXT, updated_at TEXT);
    `)
    mkDb('bot-work.sqlite', `CREATE TABLE bot_work (bot_id TEXT, source TEXT, external_id TEXT, dispatch_id TEXT, closed_at TEXT);`)
    mkDb('agent-session-domain.db', `CREATE TABLE journal_items (session_id TEXT, turn_marker INTEGER, lifecycle_state TEXT, hidden INTEGER);`)
    const bi = new DatabaseSync(join(dir, 'bot-items.sqlite'))
    bi.exec(`
      CREATE TABLE items (uid TEXT, number INTEGER, owner_bot_id TEXT, chat_id TEXT, title TEXT, status TEXT, question_event INTEGER, wait_event INTEGER, last_event_id INTEGER, snoozed_until INTEGER, updated_at INTEGER, created_at INTEGER, closed_at INTEGER);
      CREATE TABLE item_events (id INTEGER PRIMARY KEY, item_uid TEXT, kind TEXT, actor TEXT, data TEXT, created_at INTEGER);
    `)
    bi.prepare(`INSERT INTO items VALUES ('u1', 11, 'b1', NULL, 'Bundle', 'needs_you', 501, NULL, 501, NULL, 1000, 900, NULL)`).run()
    bi.prepare(`INSERT INTO item_events VALUES (501, 'u1', 'commented', '{"kind":"bot"}', ?, 950)`).run(bundleData)

    const reader = createFileReader({ dir, open: p => new DatabaseSync(p, { readOnly: true }) })
    reader.start()

    // 1) Owner leaves an ordinary comment ("Just checking in") -> must NOT set partiallyAnswered: true
    bi.prepare(`INSERT INTO item_events VALUES (502, 'u1', 'commented', '{"kind":"owner"}', '{"text":"Just checking in"}', 1010)`).run()
    bi.prepare(`UPDATE items SET last_event_id = 502, updated_at = 1010 WHERE uid = 'u1'`).run()
    let r = reader.read(new Set(['bot-items.sqlite']))
    assert.equal(r.items.length, 1)
    assert.equal(r.items[0].partiallyAnswered, undefined, 'indeterminate prose withholds hint')
    // Without prior CLI partial flag, itemExtra keeps partiallyAnswered unset (never false positive)
    const exPlain = itemExtra(fromFile(r.items[0]), 'needs_you', null, null, 'b1', { eventId: 'e501' })
    assert.equal(exPlain.partiallyAnswered, undefined)
    // With prior CLI-confirmed partial flag for SAME e501, itemExtra preserves it
    const exKeep = itemExtra(fromFile(r.items[0]), 'needs_you', null, null, 'b1', { eventId: 'e501', partiallyAnswered: true })
    assert.equal(exKeep.partiallyAnswered, true)

    // 2) Owner leaves a REAL structured partial answer for e501 -> immediately true!
    bi.prepare(`INSERT INTO item_events VALUES (503, 'u1', 'commented', '{"kind":"owner"}', '{"answers":"e501","decisions":[{"label":"Yes"},null]}', 1020)`).run()
    bi.prepare(`UPDATE items SET last_event_id = 503, updated_at = 1020 WHERE uid = 'u1'`).run()
    r = reader.read(new Set(['bot-items.sqlite']))
    assert.equal(r.items[0].partiallyAnswered, true)

    // 3) Sequential same-text new question e504 -> resets partiallyAnswered to false!
    bi.prepare(`INSERT INTO item_events VALUES (504, 'u1', 'commented', '{"kind":"bot"}', ?, 1030)`).run(bundleData)
    bi.prepare(`UPDATE items SET question_event = 504, last_event_id = 504, updated_at = 1030 WHERE uid = 'u1'`).run()
    r = reader.read(new Set(['bot-items.sqlite']))
    assert.equal(r.items[0].eventId, 'e504')
    assert.equal(r.items[0].partiallyAnswered, false)
    const exNew = itemExtra(fromFile(r.items[0]), 'needs_you', null, null, 'b1', { eventId: 'e501', partiallyAnswered: true })
    assert.equal(exNew.partiallyAnswered, undefined)

    reader.close()
    bi.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

function snap33() {
  const bots = madeBots(33)
  const cfg = L.read(madeLayout(33, 3, true))
  const snap: any = madeSnap(bots, L.classifyBots(bots, cfg), L.view(cfg, { rev: 'merge5-33' }), NOW)
  snap.items = [
    item(bots[0].id, 701, 'needs_you', 'Single choice with Other', {
      at: NOW - 2 * HOUR, uid: 'u701', eventId: 'e701',
      options: [{ prompt: 'Approve rollout?', options: ['Approve', 'Hold'], recommended: 0 }]
    }, 'Approve rollout?')
  ]
  snap.workers = bots.slice(1, 4).map((b: any, i: number) =>
    [b.id, 710 + i, `Worker ${i + 1}`, 'In progress', NOW - (i + 1) * 600000, '', null, '', `disp-m5-${i + 1}`])
  snap.busy = [bots[1].id]
  return { bots, snap }
}

function tallUsage33() {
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
      id: 'grok', name: 'Grok', plan: 'Corp Secret Grok', planSource: 'custom', planBy: 'layout', planReason: 'notReported', planAccountScoped: true,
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

test('merge-5 Chrome: heldPick hides draft -> blocks Cmd/Ctrl+Enter, release preserves draft & IME and restores Cmd+Enter; narrow 360px .dq-foot + tall footer + tab switch', skipBrowser, () =>
  withPanel('bc-merge5-ui-', clean, async p => {
    const { bots, snap } = snap33()
    const u = tallUsage33()
    await p.boot(snap, { width: 360, height: 640, all: true, usage: u })
    await p.waitFor(`!!document.querySelector('#usage [data-uagent="antigravity"] .u-k-gpt')`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now' && !!document.querySelector('#now .dq .opt-other-in')`)

    // Focus Other textarea, type draft, start Korean IME composition
    const taSel = '#now .dq[data-task="t:u701"] .opt-other-in'
    await p.press(taSel, 0, .5, .5)
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.value = '한글초안';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new CompositionEvent('compositionstart', { data: '중', bubbles: true }));
    })()`)
    await sleep(60)

    // Another window starts heldPick(undo) on the same item + simultaneous Usage refresh
    const heldAnswers = {
      rev: 40,
      list: [{ id: 'other-win-undo', bot: bots[0].id, number: 701, q: 'Approve rollout?', eventId: 'e701', label: 'Approve', phase: 'undo', at: Date.now() }]
    }
    await p.evalJs(`syncAnswers(${JSON.stringify(heldAnswers)}); window.__usage.at += 2000; loadUsage(true); 0`)
    await sleep(120)

    // Verify textarea DOM node + focus + IME kept intact, .dq-draft hidden, .dq-foot updated, tall footer intact, 0px overflow
    const whileHeld = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      const dq = ta?.closest('.dq');
      const u = document.querySelector('#usage');
      return {
        sameNode: ta === window.__taRef,
        focused: document.activeElement === ta,
        val: ta?.value || '',
        draftHidden: !!dq?.querySelector('.dq-draft')?.hidden,
        hasUndoFoot: !!dq?.querySelector('.dq-foot [data-act="undo"]'),
        footerVisible: !u.hidden && u.getBoundingClientRect().height > 200,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      };
    })()`)
    assert.deepEqual(whileHeld, { sameNode: true, focused: true, val: '한글초안', draftHidden: true, hasUndoFoot: true, footerVisible: true, overflowX: 0 })

    // End composition while STILL held, then press Cmd+Enter, Ctrl+Enter, and Enter -> ALL MUST BE BLOCKED!
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      ta.dispatchEvent(new CompositionEvent('compositionend', { data: '중', bubbles: true }));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    })()`)
    await sleep(100)
    const blockedReqs = await p.evalJs(`__reqs.filter(r => ['openItem','copyAnswer','answer'].includes(r[0])).length`)
    assert.equal(blockedReqs, 0, 'Cmd/Ctrl+Enter and Enter MUST be blocked while heldPick hides draft')

    // Other window cancels undo (rev 41, list: []) -> draft unhides, textarea & value preserved, Cmd+Enter now works!
    await p.evalJs(`syncAnswers({ rev: 41, list: [] }); 0`)
    await sleep(100)
    const afterRelease = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      const dq = ta?.closest('.dq');
      return {
        sameNode: ta === window.__taRef,
        focused: document.activeElement === ta,
        val: ta?.value || '',
        draftHidden: !!dq?.querySelector('.dq-draft')?.hidden
      };
    })()`)
    assert.deepEqual(afterRelease, { sameNode: true, focused: true, val: '한글초안', draftHidden: false })

    // Press Cmd+Enter now -> succeeds cleanly with openItem carrying '한글초안'
    await p.evalJs(`document.querySelector(${JSON.stringify(taSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true })); 0`)
    await p.waitFor(`__reqs.some(r => r[0] === 'openItem')`)
    const openReq = await p.evalJs(`__reqs.find(r => r[0] === 'openItem')[1]`)
    assert.equal(openReq.copy, '한글초안')
    assert.equal(openReq.eventId, 'e701')

    // Narrow 360px scroll to tall Usage footer + Work <-> Bots tab switch keeps 0px overflow/clip and preserves draft
    await p.evalJs(`document.querySelector('#usage [data-uagent="grok"]').scrollIntoView({ block: 'center' }); 0`)
    await sleep(80)
    assert.ok(await p.evalJs(`scrollY > 100`))
    await p.evalJs(`scrollTo(0, 0); 0`)
    await p.press('#tab-map', 0, .5, .5)
    await p.waitFor(`ui.tab === 'map'`)
    await p.press('#tab-now', 0, .5, .5)
    await p.waitFor(`ui.tab === 'now'`)
    assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(taSel)})?.value`), '한글초안')
    assert.equal(await p.evalJs(`Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)`), 0)
  })
)

test('merge-5 web Chrome: read-only web blocks all question actions and keeps custom plan text private', skipBrowser, async () => {
  const { snap } = snap33()
  const u = tallUsage33()
  const web = createWebView()
  const webUsage = web.reply('usage', u)
  let writes = 0
  const pageHtml = webPage(readFileSync(new URL('./panel.html', import.meta.url), 'utf8'))
  const c = await openChromeWithServer({
    rootDir: fileURLToPath(new URL('.', import.meta.url)),
    prefix: 'bc-merge5-web-',
    windowSize: '1200,800',
    extraHandler: async (req, res) => {
      const url = (req.url || '/').split('?')[0]
      if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageHtml); return true }
      if (url === '/api/session') { res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'bc=1; SameSite=Strict; Path=/' }); res.end(JSON.stringify({ csrf: 'tok', usageDetails: false, usageDetailsGen: 1 })); return true }
      if (url === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); res.write(`event: hello\ndata: ${JSON.stringify({ boot: 'b1', live: { mode: 'files', label: 'Live' }, usageDetails: false, usageDetailsGen: 1 })}\n\n`); return true }
      if (url === '/api/request') {
        let body = ''; for await (const chunk of req) body += chunk
        const { name } = JSON.parse(body)
        if (['answer', 'openItem', 'copyAnswer', 'setLayout'].includes(name)) writes++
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
    await c.evalJs(`document.querySelector('#tab-now').click(); 0`)
    await waitFor(`!document.querySelector('#now').hidden`)
    const dom = await c.evalJs(`({
      otherCount: document.querySelectorAll('#now .opt-other-in').length,
      hasCustomLeak: document.body.textContent.includes('Corp Secret Grok'),
      grokSub: document.querySelector('#usage [data-uagent="grok"] .u-ag-cell small')?.textContent?.trim() || '',
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })`)
    assert.deepEqual(dom, { otherCount: 0, hasCustomLeak: false, grokSub: 'Custom (local)', overflowX: 0 })
    assert.equal(writes, 0)
  } finally {
    await c.close()
  }
})
