import { VIEW } from './two-projects.ts'
import { parseAgyUsage } from './usage-agy.mjs'
import { assert, test } from 'orca/testing'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { buildRemainingUsage, claudeLine, codexLine, createUsage, creditPeriod, creditUsed, DAY, dayStart, defaultRoots, formatUsageCacheAge, HOUR, hourStart, loadUsageCache, MINUTE, opencodeDbs, packUsageState, readCredit, REMAINING_USAGE_FILE, saveUsageCache, unpackUsageState, USAGE_VALUE_LIMIT, writeRemainingUsage } from './usage.mjs'
import { createAccounts, formatClaudePlan, formatClaudeTier, formatCodexPlan } from './usage-accounts.mjs'

const NOW = Date.parse('2026-12-15T05:30:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const cl = (id: string, at: number, model: string, u: any, session = 's1', cwd = '/Users/sam/.orca/bots/harbor-helper') =>
  JSON.stringify({ type: 'assistant', timestamp: iso(at), sessionId: session, cwd, message: { id, model, usage: u } }) + '\n'

test('a Claude message written once per content block counts once, at its largest', () => {
  const u = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 }
  const r = claudeLine(cl('m1', NOW, 'claude-opus-5-5', u))!
  assert.deepEqual(r.u, [10, 5, 1000, 200])
  assert.equal(claudeLine(JSON.stringify({ type: 'user', message: { usage: u } })), null)
  assert.equal(claudeLine(cl('m2', NOW, '<synthetic>', u)), null)
  const dir = mkdtempSync(join(tmpdir(), 'bc-usage-'))
  try {
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true })
    const f = join(p, 's1.jsonl')
    writeFileSync(f, cl('m1', NOW - HOUR, 'claude-opus-5-5', { ...u, output_tokens: 2 }) + cl('m1', NOW - HOUR, 'claude-opus-5-5', u))
    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}) })
    return usage.scan().then(async () => {
      let a = usage.aggregate({ botOfHome: s => s === 'harbor-helper' ? 'HELPER' : null })
      assert.deepEqual(a.totals.today, [10, 5, 1000, 200])
      // Appended: the same message again (no change) and a new one; only the new one adds.
      appendFileSync(f, cl('m1', NOW - HOUR, 'claude-opus-5-5', u) + cl('m3', NOW, 'claude-sonnet-5-5', { input_tokens: 1, output_tokens: 1 }))
      const r2 = await usage.scan()
      assert.ok(r2.bytes > 0 && r2.bytes < 1000, 'only the appended bytes are read: ' + r2.bytes)
      a = usage.aggregate({ botOfHome: s => s === 'harbor-helper' ? 'HELPER' : null })
      assert.deepEqual(a.totals.today, [11, 6, 1000, 200])
      assert.deepEqual(a.models.map((m: any) => m.id), ['claude-opus-5-5', 'claude-sonnet-5-5'])
      assert.equal(a.agents[0].bot, 'HELPER')
      // 0.9.7: rolling 24h ending at the current partial clock hour (index 23 = 05:xx, index 22 = 04:xx).
      assert.equal(a.rolling, true)
      assert.equal(a.hourNow, 23)
      assert.equal(a.from24h, NOW - DAY)
      assert.equal(a.from7d, NOW - 7 * DAY)
      assert.equal(a.hour0, hourStart(NOW) - 23 * HOUR)
      assert.deepEqual(a.models[0].hours[22], [10, 5, 1000, 200])
      assert.deepEqual(a.models[1].hours[23], [1, 1, 0, 0])
      assert.deepEqual(a.models[0].days[6], [10, 5, 1000, 200])
      assert.deepEqual(a.models[1].days[6], [1, 1, 0, 0])
    }).finally(() => rmSync(dir, { recursive: true, force: true }))
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e }
})

test('a line longer than the reader keeps (an image in a tool result) is skipped, and reading goes on past it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-usage-'))
  try {
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true })
    const big = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(5 << 20) } }) + '\n'
    writeFileSync(join(p, 's.jsonl'), big + cl('m1', NOW, 'claude-opus-5-5', { input_tokens: 7, output_tokens: 3 }))
    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}) })
    const r = await usage.scan(1 << 20)
    assert.equal(r.done, false, 'a 1 MB budget stops inside the long line')
    for (let i = 0; i < 10 && !(await usage.scan(1 << 20)).done; i++) {}
    assert.deepEqual(usage.aggregate({}).totals.today, [7, 3, 0, 0])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Codex: the model from turn_context, cached input apart from fresh input, a repeated total not counted twice', () => {
  const st: any = {}
  const ev = (type: string, payload: any, at = NOW) => JSON.stringify({ timestamp: iso(at), type, payload })
  assert.equal(codexLine(ev('session_meta', { id: 't1', cwd: '/w' }), st), null)
  assert.equal(codexLine(ev('turn_context', { model: 'gpt-6.3-astra' }), st), null)
  const tc = (total: number, last: any) => ev('event_msg', { type: 'token_count', info: { total_token_usage: { total_tokens: total }, last_token_usage: last } })
  const r = codexLine(tc(120, { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20 }), st)!
  assert.deepEqual([r.model, r.session, r.cwd, r.u], ['gpt-6.3-astra', 't1', '/w', [40, 20, 60, 0]])
  assert.equal(codexLine(tc(120, { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20 }), st), null)
})

test('who used it: a bot chat, a worker by its dispatch, a bot home by folder, else no bot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-usage-'))
  try {
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true })
    const u = { input_tokens: 1, output_tokens: 1 }
    writeFileSync(join(p, 'a.jsonl'), cl('a', NOW, 'claude-opus-5-5', u, 'prov-chat', '/x'))
    writeFileSync(join(p, 'b.jsonl'), cl('b', NOW, 'claude-opus-5-5', u, 'prov-worker', '/wt'))
    writeFileSync(join(p, 'c.jsonl'), cl('c', NOW, 'claude-opus-5-5', u, 'prov-home', '/Users/sam/.orca/bots/harbor-tugboat'))
    writeFileSync(join(p, 'd.jsonl'), cl('d', NOW, 'claude-opus-5-5', u, 'prov-mine', '/Users/sam/other'))
    for (const n of ['agent-session-domain.db', 'orchestration.db', 'bot-work.sqlite']) writeFileSync(join(dir, n), '')
    const rows: any = {
      'agent-session-domain.db': [{ session_id: 'orca-chat', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'prov-chat' } }] }) },
        { session_id: 'orca-worker', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'prov-worker' } }] }) }],
      'orchestration.db:dispatch_contexts': [{ id: 'ctx_1', assignee_orca_session_id: 'orca-worker' }],
      'orchestration.db:worker_dispatches': [],
      'bot-work.sqlite': [{ bot_id: 'id-dev', dispatch_id: 'ctx_1' }]
    }
    const open = (path: string) => {
      const name = path.split('/').pop()!
      return { prepare: (sql: string) => ({ all: () => rows[name === 'orchestration.db' ? name + ':' + (/worker_dispatches/.test(sql) ? 'worker_dispatches' : 'dispatch_contexts') : name] }), close() {} }
    }
    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, open, readLimits: () => ({}) })
    await usage.scan()
    const a = usage.aggregate({ chatBot: id => id === 'orca-chat' ? 'HELPER' : null, botOfId: id => id === 'id-dev' ? 'BOAT-REPAIRS' : null,
      botOfHome: s => s === 'harbor-tugboat' ? 'TUGBOAT' : null })
    const by = Object.fromEntries(a.agents.map((x: any) => [x.bot ?? 'none', [x.chat, x.worker]]))
    assert.deepEqual(by, { HELPER: [2, 0], 'BOAT-REPAIRS': [0, 2], TUGBOAT: [2, 0], none: [2, 0] })
    assert.equal(a.sources.unmapped, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// The plugin draws a ring in each AI's colour and brings no company's logo; the colours are defined once for both themes.
// Pictures of one's own (usage.marks) are tested in layout-screen.test.ts.
test('0.8.3 Usage AI marks: a ring of our own in each AI\'s colour, no logo; colours defined', { skip: !hasChrome && 'Chrome not installed' }, async () => {
  const srcDir = fileURLToPath(new URL('.', import.meta.url))
  const cdp = await openChromeWithServer({ rootDir: srcDir, prefix: 'bc-usage-marks-', windowSize: '1200,900' })
  try {
    const snap = {
      schema: 2, layout: VIEW, at: NOW, bots: ['id-helper'],
      meta: { 'id-helper': { id: 'id-helper', name: 'HELPER', display: 'HELPER', project: 'shared', group: 'shared', place: 'shared', role: 'ops', side: 'right', icon: 'wrench', folder: 'ops', remote: false, order: 1 } },
      places: { 'id-helper': 'shared' }, icons: { 'id-helper': 'wrench' }, flows: [], relations: [], items: [], workers: [], unlinked: [], home: {}, chats: {}, busy: [], panes: [], warnings: [], asks: []
    }
    const usage = {
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: hourStart(NOW) - 23 * HOUR, from7d: NOW - 7 * DAY,
      today: NOW - DAY, day0: NOW - 7 * DAY, hourNow: 23, plans: {},
      models: [
        { id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [10, 10, 10, 10] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [10, 10, 10, 10] : [0, 0, 0, 0]) },
        { id: 'gpt-5', provider: 'codex', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [10, 10, 10, 10] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [10, 10, 10, 10] : [0, 0, 0, 0]) },
        { id: 'gemini-3-pro', provider: 'antigravity', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [10, 10, 10, 10] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [10, 10, 10, 10] : [0, 0, 0, 0]) }
      ],
      agents: [], totals: { today: [30, 30, 30, 30], week: [30, 30, 30, 30] },
      limits: [
        { provider: 'claude', window: 'weekly', minutes: null, used: 10, left: 90, resetsAt: NOW + DAY, at: NOW, stale: false },
        { provider: 'codex', window: 'weekly', minutes: null, used: 20, left: 80, resetsAt: NOW + DAY, at: NOW, stale: false },
        { provider: 'antigravity', window: 'weekly', minutes: null, used: 30, left: 70, resetsAt: NOW + DAY, at: NOW, stale: false }
      ],
      sources: { files: 1, claude: 1, codex: 1, antigravity: 1, sessions: 1, mapped: 1, unmapped: 0 }, via: 'local'
    }
    const preload = `
      window.__botControlTest=true;
      window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n){
        const st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'0.11.0'};
        if(n==='snapshot')return{...${JSON.stringify(snap)},...st};
        if(n==='status')return st;
        if(n==='messages')return{changed:false};
        if(n==='usage')return ${JSON.stringify(usage)};
        if(n==='answers')return{rev:0,list:[]};
        return{ok:true};
      }}};`
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })
    await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
    let ready = false
    for (let i = 0; i < 120; i++) {
      if (await cdp.evalJs(`document.querySelectorAll('#usage .u-ag-cell .u-mark svg').length >= 3`)) { ready = true; break }
      await sleep(80)
    }
    assert.ok(ready, 'Usage rendered all 3 monochrome agent marks in circular badges')
    const dom = await cdp.evalJs(`(() => {
      const marks = {};
      for (const row of document.querySelectorAll('#usage .u-r-wrap')) {
        const id = row.dataset.uagent || '';
        const m = row.querySelector('.u-ag-cell .u-mark'), svg = m?.querySelector('svg'), r = m?.getBoundingClientRect();
        if (id && m && svg && r) marks[id] = [svg.querySelectorAll('path').length > 0, m.getAttribute('aria-hidden'), Math.round(r.width), Math.round(r.height)];
      }
      const cs = getComputedStyle(document.querySelector('#usage'));
      const vars = Object.fromEntries(['--a-claude','--a-codex','--a-antigravity','--a-opencode','--a-kimi','--a-copilot','--a-grok'].map(k => [k, cs.getPropertyValue(k).trim()]));
      return { marks, vars };
    })()`)
    for (const k of ['claude', 'codex', 'antigravity']) {
      assert.deepEqual(dom.marks[k], [true, 'true', 18, 18], k)
    }
    assert.equal(dom.vars['--a-claude'].toLowerCase(), '#d97757', '--a-claude')
    assert.equal(dom.vars['--a-codex'].toLowerCase(), '#10a37f', '--a-codex')
    assert.equal(dom.vars['--a-antigravity'].toLowerCase(), '#4796e3', '--a-antigravity')
    assert.equal(dom.vars['--a-opencode'].toLowerCase(), '#9177c7', '--a-opencode')
    assert.ok(dom.vars['--a-kimi'].length > 0 && dom.vars['--a-copilot'].length > 0 && dom.vars['--a-grok'].length > 0)
  } finally {
    await cdp.close()
  }
})

// 0.8.6: the monthly API credit runs from the grant (here a made-up one: the 1st at midnight) to the same day and time a
// month later, then rolls; OpenCode's anthropic cost only. In other time zones: env.test.ts.
const utc = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi)
const GRANT = utc(2026, 12, 1), CREDIT = { monthlyUsd: 50, since: GRANT }
test('0.8.6 credit period: from the grant to the same day and time next month, rolling at expiry', () => {
  const S = (globalThis as any).BotState, prevTz = S.timeZone()
  S.setTimeZone('UTC')
  try {
    const p = (ms: number, g = GRANT) => { const r = creditPeriod(ms, g); return [new Date(r.start).toISOString(), new Date(r.resetsAt).toISOString()].map(s => s.replace(':00.000Z', '')) }
    assert.deepEqual(p(utc(2026, 12, 16, 2, 20)), ['2026-12-01T00:00', '2027-01-01T00:00'])
    // The grant itself starts the period; a millisecond before it is the month before.
    assert.deepEqual(p(GRANT), ['2026-12-01T00:00', '2027-01-01T00:00'])
    assert.deepEqual(p(GRANT - 1), ['2026-11-01T00:00', '2026-12-01T00:00'])
    // Just before and just after expiry, across the year line.
    assert.deepEqual(p(utc(2027, 1, 1) - 1), ['2026-12-01T00:00', '2027-01-01T00:00'])
    assert.deepEqual(p(utc(2027, 1, 1)), ['2027-01-01T00:00', '2027-02-01T00:00'])
    // A grant in the middle of a month and of a day: New Year's Eve and Jan 5 are still in the December period, and so is the minute before its time.
    const mid = utc(2026, 12, 10, 12), dec = ['2026-12-10T12:00', '2027-01-10T12:00']
    for (const t of [mid, utc(2026, 12, 31, 23, 59), utc(2027, 1, 5), utc(2027, 1, 10, 3), utc(2027, 1, 10, 11, 59)]) assert.deepEqual(p(t, mid), dec)
    assert.deepEqual(p(utc(2027, 1, 10, 12), mid), ['2027-01-10T12:00', '2027-02-10T12:00'])
    assert.deepEqual(p(utc(2027, 12, 20), mid), ['2027-12-10T12:00', '2028-01-10T12:00'])
    // Short months: a grant on the 31st expires on the last day of a shorter month, then goes back to the 31st.
    const g31 = utc(2027, 1, 31, 10)
    assert.deepEqual(p(utc(2027, 2, 15), g31), ['2027-01-31T10:00', '2027-02-28T10:00'])
    assert.deepEqual(p(utc(2027, 2, 28, 10), g31), ['2027-02-28T10:00', '2027-03-31T10:00'])
    assert.deepEqual(p(utc(2027, 4, 30, 12), g31), ['2027-04-30T10:00', '2027-05-31T10:00'])
    assert.deepEqual(p(utc(2028, 2, 29, 9, 59), g31), ['2028-01-31T10:00', '2028-02-29T10:00'])
    assert.deepEqual(p(utc(2028, 2, 29, 10), g31), ['2028-02-29T10:00', '2028-03-31T10:00'])
  } finally { S.setTimeZone(prevTz) }
})

test('0.8.5 credit: only the anthropic provider, each message once, costs added', () => {
  const r = creditUsed([
    { session: 's1', id: 'm1', provider: 'anthropic', cost: 0.05 },
    { session: 's1', id: 'm2', provider: 'anthropic', cost: 0.002 },
    { session: 's1', id: 'm2', provider: 'anthropic', cost: 0.002 }, // the same message in a second database
    { session: 's2', id: 'm3', provider: 'claude-agent', cost: 5 },
    { session: 's2', id: 'm4', provider: 'openai', cost: 1 },
    { session: 's3', id: 'm5', provider: 'anthropic', cost: null }, // still streaming: no cost yet
    { session: 's4', id: 'm6', provider: null, cost: null }])
  assert.equal(Math.round(r.used * 1e6) / 1e6, 0.052)
  assert.equal(r.calls, 3)
})

test('0.8.5 credit: no OpenCode database is no credit (no error); every database that exists is read in the period', () => {
  const NOWC = utc(2026, 12, 16, 2, 30), { start } = creditPeriod(NOWC, GRANT)
  // Nothing installed: no paths, missing files, no sqlite.
  assert.equal(readCredit({ credit: CREDIT, paths: [], open: () => { throw new Error('no') }, now: NOWC }), null)
  assert.equal(readCredit({ credit: CREDIT, paths: ['/nope/opencode.db'], open: () => { throw new Error('opened') }, now: NOWC }), null)
  assert.equal(readCredit({ credit: CREDIT, paths: ['/x.db'], open: null, now: NOWC, exists: () => true }), null)
  // A database that cannot be read (another schema) is skipped; none readable is no credit.
  assert.equal(readCredit({ credit: CREDIT, paths: ['/x.db'], open: () => ({ prepare() { throw new Error('no such table') }, close() {} }), now: NOWC, exists: () => true }), null)
  const seen: any[] = [], closed: string[] = []
  const data: any = {
    '/a.db': [{ session: 's1', id: 'm1', provider: 'anthropic', cost: 0.004 }, { session: 's9', id: 'm9', provider: 'claude-agent', cost: 2 }],
    '/b.db': [{ session: 's2', id: 'm2', provider: 'anthropic', cost: 0.07 }, { session: 's1', id: 'm1', provider: 'anthropic', cost: 0.004 }] }
  const open = (p: string) => ({ prepare: (sql: string) => ({ all: (...a: any[]) => { seen.push([p, sql, a]); return data[p] } }), close: () => closed.push(p) })
  const c = readCredit({ credit: CREDIT, paths: ['/a.db', '/missing.db', '/b.db'], open, now: NOWC, exists: (p: string) => p !== '/missing.db' })!
  assert.equal(Math.round(c.used * 1e6) / 1e6, 0.074)
  assert.deepEqual([c.limit, c.calls, c.dbs, c.start, c.resetsAt], [50, 2, 2, start, utc(2027, 1, 1)])
  assert.deepEqual(seen.map(s => s[2]), [[start, utc(2027, 1, 1)], [start, utc(2027, 1, 1)]])
  assert.match(seen[0][1], /FROM session_message WHERE time_created >= \? AND time_created < \?/)
  assert.ok(!seen.some(s => /credential|account/i.test(s[1])), 'reads no credentials')
  assert.deepEqual(closed, ['/a.db', '/b.db'])
})

test('0.8.5 credit: the OpenCode databases are Orca\'s managed accounts and the system one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-oc-'))
  try {
    for (const id of ['acc-b', 'acc-a', '.pending-delete']) mkdirSync(join(dir, 'managed-data-accounts', 'opencode', id), { recursive: true })
    assert.deepEqual(opencodeDbs({ orca: dir, opencode: '/home/sam/.local/share/opencode/opencode.db' }), [
      join(dir, 'managed-data-accounts/opencode/acc-a/data/opencode/opencode.db'),
      join(dir, 'managed-data-accounts/opencode/acc-b/data/opencode/opencode.db'),
      '/home/sam/.local/share/opencode/opencode.db'])
    assert.deepEqual(opencodeDbs({ orca: '/nope' }), [])
    // The usage aggregate carries no credit when there is no OpenCode here.
    const usage = createUsage({ roots: { orca: dir, claude: [], codex: [], bots: '', opencode: join(dir, 'none.db') }, clock: () => NOW, readLimits: () => ({}),
      open: () => { throw new Error('opened') } })
    assert.equal(usage.aggregate({}).credit, null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('0.8.6 credit: a real OpenCode-shaped database, read read-only, from the grant time', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const { defaultOpen } = await import('./live.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'bc-oc-'))
  try {
    const p = join(dir, 'opencode.db'), NOWC = utc(2026, 12, 16, 2, 30)
    const db = new DatabaseSync(p)
    db.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)')
    const ins = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)')
    const msg = (id: string, at: number, provider: string, cost: number | null) =>
      ins.run(id, 's-' + id, 'assistant', 1, at, at, JSON.stringify({ model: { id: 'claude-opus-5-5', providerID: provider }, ...(cost == null ? {} : { cost }) }))
    msg('a', utc(2026, 12, 1) - 1, 'anthropic', 9)   // last period, just before the grant
    msg('b', utc(2026, 12, 1), 'anthropic', 0.05) // first moment of this one
    msg('c', utc(2026, 12, 16, 2, 20), 'anthropic', 0.002)
    msg('d', utc(2026, 12, 16, 2, 20), 'claude-agent', 3)
    msg('e', utc(2026, 12, 16, 2, 21), 'anthropic', null)
    ins.run('u', 's-u', 'user', 2, utc(2026, 12, 16), utc(2026, 12, 16), '{}')
    db.close()
    const c = readCredit({ credit: CREDIT, paths: [p], open: await defaultOpen(), now: NOWC })!
    assert.equal(Math.round(c.used * 1e8) / 1e8, 0.052)
    assert.equal(c.calls, 3)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// 0.8.7: plan names. Where they come from: src/usage-accounts.test.ts.
test('0.8.7 plan parsing: Claude display name and tier (present, missing, unknown tier strings)', () => {
  assert.equal(formatClaudeTier('default_claude_max_20x'), 'Max 20x')
  assert.equal(formatClaudeTier('default_claude_max_5x'), 'Max 5x')
  assert.equal(formatClaudeTier('claude_max_100x'), 'Max 100x')
  assert.equal(formatClaudeTier('default_claude_pro'), 'Pro')
  assert.equal(formatClaudeTier('default_claude_team'), 'Team')
  assert.equal(formatClaudeTier('default_claude_enterprise'), 'Enterprise')
  // Unknown or blank tier strings do not leak internal slugs.
  for (const bad of ['', '  ', null, undefined, 'default_claude_ai', 'weird_internal_tier_v9', 'unknown']) {
    assert.equal(formatClaudeTier(bad as any), '', String(bad))
  }
  assert.equal(formatClaudePlan('Ultra', 'default_claude_max_20x'), 'Ultra (Max 20x)')
  assert.equal(formatClaudePlan('Pro', 'default_claude_pro'), 'Pro')
  assert.equal(formatClaudePlan('Ultra', ''), 'Ultra')
  assert.equal(formatClaudePlan('Ultra', 'weird_internal_tier_v9'), 'Ultra')
  assert.equal(formatClaudePlan(null, 'default_claude_max_5x'), 'Max 5x')
  assert.equal(formatClaudePlan(null, 'weird_internal_tier_v9'), null)
  assert.equal(formatClaudePlan(undefined, undefined), null)
})

test('0.8.7 plan parsing: Codex plan names (known, unknown, blank)', () => {
  assert.equal(formatCodexPlan('plus'), 'Plus')
  assert.equal(formatCodexPlan('PRO'), 'Pro')
  assert.equal(formatCodexPlan('prolite'), 'Pro Lite')
  assert.equal(formatCodexPlan('team'), 'Team')
  assert.equal(formatCodexPlan('enterprise'), 'Enterprise')
  assert.equal(formatCodexPlan('ultra'), 'Ultra')
  for (const bad of ['', '  ', null, undefined, 'unknown', 'none', 'internal_tier_v2']) {
    assert.equal(formatCodexPlan(bad as any), null, String(bad))
  }
})

// Antigravity (Gemini) + OpenCode end-to-end integration with Claude transcripts and Orca bot linking.
test('Antigravity and OpenCode usage merge into By model and By bot with provider colours and bot attribution', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const { defaultOpen } = await import('./live.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'bc-agy-oc-int-'))
  try {
    // Minimal protobuf helpers for synthetic Antigravity DB.
    const varint = (n: number | bigint) => {
      let v = BigInt(n); const out: number[] = []
      do { let b = Number(v & 0x7fn); v >>= 7n; if (v > 0n) b |= 0x80; out.push(b) } while (v > 0n)
      return Buffer.from(out)
    }
    const fV = (f: number, v: number | bigint) => Buffer.concat([varint((BigInt(f) << 3n)), varint(v)])
    const fB = (f: number, b: Buffer) => Buffer.concat([varint((BigInt(f) << 3n) | 2n), varint(b.length), b])
    const fS = (f: number, s: string) => fB(f, Buffer.from(s, 'utf8'))
    const fTs = (ms: number) => Buffer.concat([fV(1, Math.floor(ms / 1000)), fV(2, (ms % 1000) * 1e6)])
    const makeAgyDb = (dbPath: string, cascadeId: string, cwd: string, input: number, output: number, cacheRead: number, model = 'gemini-4-neon', display = 'Gemini 4 Neon (High)') => {
      const db = new DatabaseSync(dbPath)
      db.exec('CREATE TABLE trajectory_meta (trajectory_id TEXT PRIMARY KEY, cascade_id TEXT); CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB); CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER DEFAULT 0);')
      db.prepare('INSERT INTO trajectory_meta VALUES (?, ?)').run('t-' + cascadeId, cascadeId)
      db.prepare('INSERT INTO trajectory_metadata_blob VALUES (?, ?)').run('main', Buffer.concat([fB(1, fS(1, 'file://' + cwd)), fB(2, fTs(NOW - HOUR))]))
      db.prepare('INSERT INTO steps VALUES (?, ?)').run(0, fB(1, fTs(NOW - HOUR)))
      const usage = Buffer.concat([fV(2, input), fV(3, output), fV(5, cacheRead)])
      const chat = Buffer.concat([fB(4, usage), fS(19, model), fS(21, display), fB(20, Buffer.concat([fS(1, 'root_cascade_id'), fS(2, cascadeId)]))])
      db.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)').run(0, Buffer.concat([fB(2, varint(0)), fB(1, chat)]))
      db.close()
    }

    // 1. Claude transcript for HELPER (opus-5-5) + separate claude-agent transcript for the owner (/tmp/demo).
    const claudeDir = join(dir, 'claude', 'proj'); mkdirSync(claudeDir, { recursive: true })
    writeFileSync(join(claudeDir, 'ops.jsonl'),
      cl('c1', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 500, cache_creation_input_tokens: 20 }, 'cl-ops', '/Users/sam/.orca/bots/harbor-helper'))
    writeFileSync(join(claudeDir, 'demo.jsonl'),
      cl('c2', NOW - HOUR, 'claude-haiku-5-5', { input_tokens: 2, output_tokens: 200, cache_read_input_tokens: 15000, cache_creation_input_tokens: 300 }, 'cl-ca', '/private/tmp/demo'))

    // 2. Antigravity DBs: one Orca follow-up worker (HELPER), one local personal CLI chat (Not a Harbor bot, even in same repo).
    const agyOrcaConv = join(dir, 'orca', 'agy-sessions', 's1', 'conversations'); mkdirSync(agyOrcaConv, { recursive: true })
    const agyLocalConv = join(dir, 'agy-local'); mkdirSync(agyLocalConv, { recursive: true })
    makeAgyDb(join(agyOrcaConv, 'agy-worker-1.db'), 'agy-worker-1', '/Users/sam/repo/harbor-notes', 3000, 400, 10000)
    makeAgyDb(join(agyLocalConv, 'agy-local-1.db'), 'agy-local-1', '/Users/sam/repo/harbor-notes', 700, 100, 2000, 'gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)')

    // 3. OpenCode DB: one Orca worker (HELPER, opus-5-5), one claude-agent call (must be skipped to avoid double-counting c2), one session of the owner (haiku-5-5).
    const ocPath = join(dir, 'opencode.db')
    const ocdb = new DatabaseSync(ocPath)
    ocdb.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);')
    ocdb.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_oc_worker', '/Users/sam/repo/harbor-notes')
    ocdb.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_oc_ca', '/private/tmp/demo')
    ocdb.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_oc_sam', '/Users/sam')
    const insOc = ocdb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    insOc.run('m1', 'ses_oc_worker', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'anthropic', id: 'claude-opus-5-5' },
      tokens: { input: 20, output: 120, reasoning: 30, cache: { read: 4000, write: 80 } }
    }))
    insOc.run('m2', 'ses_oc_ca', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'claude-agent', id: 'haiku' },
      tokens: { input: 2, output: 147, reasoning: 62, cache: { read: 15000, write: 300 } }
    }))
    insOc.run('m3', 'ses_oc_sam', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'anthropic', modelID: 'anthropic/claude-haiku-5-5' },
      tokens: { input: 10, output: 40, reasoning: 0, cache: { read: 100, write: 50 } }
    }))
    ocdb.close()

    // 4. Orca linking DBs: nativeId for ACP workers (Antigravity + OpenCode) + follow-up dispatch chain.
    const orcaDir = join(dir, 'orca'); mkdirSync(orcaDir, { recursive: true })
    const asd = new DatabaseSync(join(orcaDir, 'agent-session-domain.db'))
    asd.exec('CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT);')
    asd.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run('orca-agy', JSON.stringify({ providerHandleChain: [{ handle: { transport: 'acp', agent: 'antigravity', nativeId: 'agy-worker-1' } }] }))
    asd.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run('orca-oc', JSON.stringify({ providerHandleChain: [{ handle: { transport: 'acp', agent: 'opencode', nativeId: 'ses_oc_worker' } }] }))
    asd.close()

    const orch = new DatabaseSync(join(orcaDir, 'orchestration.db'))
    orch.exec('CREATE TABLE dispatch_contexts (id TEXT PRIMARY KEY, assignee_orca_session_id TEXT, follow_up_of_dispatch_id TEXT, retry_of_dispatch_id TEXT, creator_orca_session_id TEXT); CREATE TABLE worker_dispatches (dispatch_id TEXT PRIMARY KEY, worktree_id TEXT, created_at TEXT);')
    // Antigravity worker ran on a follow-up dispatch whose parent is in bot_work.
    orch.prepare('INSERT INTO dispatch_contexts VALUES (?, ?, ?, NULL, NULL)').run('ctx_agy_followup', 'orca-agy', 'ctx_agy_root')
    orch.prepare('INSERT INTO dispatch_contexts VALUES (?, ?, NULL, NULL, NULL)').run('ctx_oc', 'orca-oc')
    orch.prepare('INSERT INTO worker_dispatches VALUES (?, ?, ?)').run('ctx_agy_root', 'r1::/Users/sam/repo/harbor-notes', iso(NOW - 2 * HOUR))
    orch.close()

    const bw = new DatabaseSync(join(orcaDir, 'bot-work.sqlite'))
    bw.exec('CREATE TABLE bot_work (bot_id TEXT, dispatch_id TEXT);')
    bw.prepare('INSERT INTO bot_work VALUES (?, ?)').run('bot-ops', 'ctx_agy_root')
    bw.prepare('INSERT INTO bot_work VALUES (?, ?)').run('bot-ops', 'ctx_oc')
    bw.close()

    const realOpen = await defaultOpen()
    let openCalls = 0
    const open = (p: string) => { openCalls++; return realOpen(p) }
    const usage = createUsage({
      roots: { orca: orcaDir, claude: [join(dir, 'claude')], codex: [], antigravity: [agyLocalConv], bots: '', opencode: ocPath },
      clock: () => NOW,
      open,
      readLimits: () => ({})
    })
    await usage.scan()
    const a = usage.aggregate({
      botOfId: id => id === 'bot-ops' ? 'HELPER' : null,
      botOfHome: s => s === 'harbor-helper' ? 'HELPER' : null
    })

    // Models: Opus merges Claude (100,50,500,20) + OpenCode (20,150,4000,80); Haiku has Claude c2 + OpenCode m3 (no double-count of m2!); Gemini Neon & Hydrogen have antigravity provider.
    const byModel = Object.fromEntries(a.models.map((m: any) => [m.id, {
      provider: m.provider,
      today: m.hours.reduce((acc: number[], u: number[]) => acc.map((v, i) => v + u[i]), [0, 0, 0, 0])
    }]))
    assert.deepEqual(byModel['claude-opus-5-5'], { provider: 'claude', today: [120, 200, 4500, 100] })
    assert.deepEqual(byModel['claude-haiku-5-5'], { provider: 'claude', today: [12, 240, 15100, 350] })
    assert.deepEqual(byModel['Gemini 4 Neon'], { provider: 'antigravity', today: [3000, 400, 10000, 0] })
    assert.deepEqual(byModel['Gemini 4 Hydrogen'], { provider: 'antigravity', today: [700, 100, 2000, 0] })

    // Agents: HELPER gets Claude chat + Antigravity follow-up worker + OpenCode worker; local Antigravity & the owner's OpenCode & claude-agent go to Not a Harbor bot (null).
    const byAgent = Object.fromEntries(a.agents.map((x: any) => [x.bot ?? 'none', { today: x.today, chat: x.chat, worker: x.worker }]))
    assert.deepEqual(byAgent.HELPER.today, [3120, 600, 14500, 100])
    assert.equal(byAgent.HELPER.chat, 170)
    assert.equal(byAgent.HELPER.worker, 3650)
    assert.deepEqual(byAgent.none.today, [712, 340, 17100, 350])
    assert.equal(a.sources.antigravity, 2)
    assert.equal(a.sources.opencode, 2)

    // Re-scan with unchanged DBs uses cached signatures and does not reopen SQLite DBs.
    const before = openCalls
    await usage.scan()
    assert.equal(openCalls, before, 'unchanged Antigravity and OpenCode DBs are not reopened')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// 0.9.4: automatic OpenCode providers (google-ai-plan, unknown provider), route-based Gemini plan
// allocation (Antigravity claude-*, google-ai-plan gpt-*), Anthropic API credit isolation, no double counting.
test('0.9.4: google-ai-plan merges with Antigravity Gemini, unknown provider counted, claude-agent skipped, API credit unaffected, and Gemini plan 3p allocation attributed by route', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const { defaultOpen } = await import('./live.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'bc-094-int-'))
  try {
    const varint = (n: number | bigint) => {
      let v = BigInt(n); const out: number[] = []
      do { let b = Number(v & 0x7fn); v >>= 7n; if (v > 0n) b |= 0x80; out.push(b) } while (v > 0n)
      return Buffer.from(out)
    }
    const fV = (f: number, v: number | bigint) => Buffer.concat([varint((BigInt(f) << 3n)), varint(v)])
    const fB = (f: number, b: Buffer) => Buffer.concat([varint((BigInt(f) << 3n) | 2n), varint(b.length), b])
    const fS = (f: number, s: string) => fB(f, Buffer.from(s, 'utf8'))
    const fTs = (ms: number) => Buffer.concat([fV(1, Math.floor(ms / 1000)), fV(2, (ms % 1000) * 1e6)])
    const makeAgyDb = (dbPath: string, cascadeId: string, cwd: string, input: number, output: number, model: string, display: string) => {
      const db = new DatabaseSync(dbPath)
      db.exec('CREATE TABLE trajectory_meta (trajectory_id TEXT PRIMARY KEY, cascade_id TEXT); CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB); CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER DEFAULT 0);')
      db.prepare('INSERT INTO trajectory_meta VALUES (?, ?)').run('t-' + cascadeId, cascadeId)
      db.prepare('INSERT INTO trajectory_metadata_blob VALUES (?, ?)').run('main', Buffer.concat([fB(1, fS(1, 'file://' + cwd)), fB(2, fTs(NOW - HOUR))]))
      db.prepare('INSERT INTO steps VALUES (?, ?)').run(0, fB(1, fTs(NOW - HOUR)))
      const usage = Buffer.concat([fV(2, input), fV(3, output)])
      const chat = Buffer.concat([fB(4, usage), fS(19, model), fS(21, display), fB(20, Buffer.concat([fS(1, 'root_cascade_id'), fS(2, cascadeId)]))])
      db.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)').run(0, Buffer.concat([fB(2, varint(0)), fB(1, chat)]))
      db.close()
    }

    // 1. Claude Code transcript (Claude Max plan): claude-opus-5-5 (1000 in, 200 out).
    const claudeDir = join(dir, 'claude', 'proj'); mkdirSync(claudeDir, { recursive: true })
    writeFileSync(join(claudeDir, 'max.jsonl'),
      cl('cc1', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, 'cl-max', '/Users/sam/proj'))

    // 2. Codex rollout (Codex plan): gpt-6.3-astra (400 in, 100 out).
    const codexDir = join(dir, 'codex'); mkdirSync(codexDir, { recursive: true })
    writeFileSync(join(codexDir, 'rollout-1.jsonl'), [
      JSON.stringify({ timestamp: iso(NOW - HOUR), type: 'session_meta', payload: { id: 'cx1', cwd: '/Users/sam/proj' } }),
      JSON.stringify({ timestamp: iso(NOW - HOUR), type: 'turn_context', payload: { model: 'gpt-6.3-astra' } }),
      JSON.stringify({ timestamp: iso(NOW - HOUR), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 500 }, last_token_usage: { input_tokens: 400, cached_input_tokens: 0, output_tokens: 100 } } } })
    ].join('\n') + '\n')

    // 3. Antigravity DBs: native Gemini 4 Neon (2000 in, 300 out) + allocated Claude Opus 5.5 (500 in, 150 out).
    const agyDir = join(dir, 'agy'); mkdirSync(agyDir, { recursive: true })
    makeAgyDb(join(agyDir, 'agy-gem.db'), 'agy-gem', '/Users/sam/proj', 2000, 300, 'gemini-4-neon', 'Gemini 4 Neon (High)')
    makeAgyDb(join(agyDir, 'agy-cl.db'), 'agy-cl', '/Users/sam/proj', 500, 150, 'claude-opus-5-5-high', 'Claude Opus 5.5 (High)')

    // 4. OpenCode DB:
    //    - anthropic API credit call ($1.25)
    //    - google-ai-plan gemini-4-neon (800 in, 50 out, cost 0 -> merges with Antigravity Gemini 4 Neon)
    //    - google-ai-plan gpt-6.3-astra (300 in, 70 out, cost 4.00 -> Gemini plan allocation, NOT Codex, NOT Anthropic credit!)
    //    - unknown provider deepseek/deepseek-r1 (250 in, 40 out, cost 0.50 -> counted under 'deepseek', NOT Claude, NOT Anthropic credit!)
    //    - claude-agent (must be skipped, no double counting with Claude transcript)
    const ocPath = join(dir, 'opencode.db')
    const ocdb = new DatabaseSync(ocPath)
    ocdb.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);')
    ocdb.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_oc', '/Users/sam/proj')
    const ins = ocdb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    ins.run('m_anth', 'ses_oc', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'anthropic', id: 'claude-haiku-5-5' },
      tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 1.25
    }))
    ins.run('m_gem', 'ses_oc', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'gemini-4-neon' },
      tokens: { input: 800, output: 30, reasoning: 20, cache: { read: 0, write: 0 } },
      cost: 0
    }))
    ins.run('m_gpt', 'ses_oc', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'gpt-6.3-astra' },
      tokens: { input: 300, output: 50, reasoning: 20, cache: { read: 0, write: 0 } },
      cost: 4.00
    }))
    ins.run('m_unk', 'ses_oc', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'deepseek', id: 'deepseek/deepseek-r1' },
      tokens: { input: 250, output: 40, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 0.50
    }))
    ins.run('m_ca', 'ses_oc', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'claude-agent', id: 'opus' },
      tokens: { input: 1000, output: 200, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 9.99
    }))
    ocdb.close()

    const open = await defaultOpen()
    const usage = createUsage({
      roots: { orca: dir, claude: [join(dir, 'claude')], codex: [codexDir], antigravity: [agyDir], bots: '', opencode: ocPath },
      clock: () => NOW, open, readLimits: () => ({}), credit: () => CREDIT
    })
    await usage.scan()
    const a = usage.aggregate({})
    const byModel = Object.fromEntries(a.models.map((m: any) => [m.id, {
      provider: m.provider,
      today: m.hours.reduce((acc: number[], u: number[]) => acc.map((v, i) => v + u[i]), [0, 0, 0, 0])
    }]))

    // Gemini 4 Neon merges Antigravity (2000,300) + OpenCode google-ai-plan (800,50).
    assert.deepEqual(byModel['Gemini 4 Neon'], { provider: 'antigravity', today: [2800, 350, 0, 0] })
    // Claude Max plan claude-opus-5-5 has ONLY the Claude Code transcript (1000,200); Antigravity claude-* and claude-agent did NOT add to it.
    assert.deepEqual(byModel['claude-opus-5-5'], { provider: 'claude', today: [1000, 200, 0, 0] })
    // Antigravity claude-opus-5-5-high counts under Gemini plan allocation, not Claude.
    assert.deepEqual(byModel['claude-opus-5-5@gemini-plan'], { provider: 'antigravity', today: [500, 150, 0, 0] })
    // Codex gpt-6.3-astra has ONLY Codex rollout (400,100); google-ai-plan gpt-* did NOT add to it.
    assert.deepEqual(byModel['gpt-6.3-astra'], { provider: 'codex', today: [400, 100, 0, 0] })
    // OpenCode google-ai-plan gpt-6.3-astra counts under Gemini plan allocation, not Codex.
    assert.deepEqual(byModel['gpt-6.3-astra@gemini-plan'], { provider: 'antigravity', today: [300, 70, 0, 0] })
    // Unknown provider deepseek is counted and keeps its provider id.
    assert.deepEqual(byModel['deepseek-r1'], { provider: 'deepseek', today: [250, 40, 0, 0] })
    // Anthropic API credit sees ONLY the anthropic row ($1.25), completely unaffected by google-ai-plan, deepseek, or claude-agent.
    assert.ok(a.credit, 'credit present')
    assert.equal(Math.round(a.credit.used * 100) / 100, 1.25)
    assert.equal(a.credit.calls, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// An `orca account list` in which the accounts named have the readings given (percent used, reset).
const accountsWith = (at: number, claude: any, codex: any, clock: () => number, agy = 'a') => createAccounts({ clock, readText: () => { throw Error('no file') }, read: async () => {
  const r = (id: string, w: any, planType: string) => ({ status: 'ok', planType, updatedAt: at, usageMetadata: { readingAccount: { accountId: id } }, ...Object.fromEntries(Object.entries(w).map(([k, [usedPercent, resetsAt, windowMinutes]]: any) => [k, { usedPercent, resetsAt, windowMinutes }])) })
  return { claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1' }, codex: { accounts: [{ id: 'x1' }], activeAccountId: 'x1' }, antigravity: { activeAccountId: agy }, rateLimits: { claude: r('c1', claude, 'max_20x'), codex: r('x1', codex, 'plus') } }
} })

test('0.9.5 agy usage quotas: primary source for Gemini + Claude & GPT bars, cached >= 5m (at most once per refresh), falls back to orca-usage-readings.json on failure', async () => {
  const sample =
    'Gemini Models\tWeekly Limit Remaining\t58%\t2026-12-20T02:00:00Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t86%\t2026-12-16T08:30:00Z\n' +
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t\n' +
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t\n'
  let now = Date.parse('2026-12-16T05:40:00Z')
  let calls = 0, mode: 'ok' | 'fail' = 'ok'
  const orcaReadings = {
    series: {
      'local|antigravity|b|gemini-weekly': { windowMinutes: 10080, points: [[Math.floor(now / 1000) - 5, 11, Math.floor(now / 1000) + 86400]] }, // another account, read later
      'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: [[Math.floor(now / 1000) - 60, 50, Math.floor(now / 1000) + 3600]] },
      'local|antigravity|a|gemini-weekly': { windowMinutes: 10080, points: [[Math.floor(now / 1000) - 60, 70, Math.floor(now / 1000) + 86400]] }
    }
  }
  const usage = createUsage({
    roots: { orca: '/tmp/none', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => now,
    readLimits: () => orcaReadings,
    accounts: accountsWith(now - 60000, { weekly: [64, now + 3600000, 10080] }, {}, () => now),
    agyQuotas: async (t: number) => {
      calls++
      if (mode === 'fail') throw Error('agy unavailable')
      return parseAgyUsage(sample, t)
    }
  })

  // First refresh: calls agyQuotas once, overrides Orca's antigravity readings while keeping Claude from Orca.
  await usage.scan()
  await usage.scan() // second slice within same refresh does not re-call agy
  assert.equal(calls, 1)
  const a1 = usage.aggregate({})
  const agy1 = a1.limits.filter((l: any) => l.provider === 'antigravity')
  assert.deepEqual(agy1.map((l: any) => [l.window, l.left, !!l.notStarted, l.source]), [
    ['gemini-5h', 86, false, 'agy'],
    ['gemini-weekly', 58, false, 'agy'],
    ['3p-5h', 100, true, 'agy'],
    ['3p-weekly', 100, true, 'agy']
  ])
  assert.ok(a1.limits.some((l: any) => l.provider === 'claude' && l.window === 'weekly' && l.left === 36))

  // Within 5 minutes (4m59s later): cached, zero new agy calls.
  now += 4 * 60 * 1000 + 59 * 1000
  await usage.scan()
  assert.equal(calls, 1, 'cached for at least 5 minutes')

  // After 5 minutes (5m01s from first call) when agy fails: retries once and falls back to orca-usage-readings.json.
  now += 2000
  mode = 'fail'
  await usage.scan()
  assert.equal(calls, 2)
  const a2 = usage.aggregate({})
  const fallback = a2.limits.filter((l: any) => l.provider === 'antigravity')
  assert.deepEqual(fallback.map((l: any) => [l.window, l.left, l.source || 'orca']), [
    ['gemini-5h', 50, 'orca'],
    ['gemini-weekly', 30, 'orca']
  ])
})

test('1.2.0 manifest: chandelier icon matches src/assets/icon.svg and only notifications:show joins the four 1.1.1 capabilities', () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  const svg = readFileSync(new URL('./assets/icon.svg', import.meta.url), 'utf8')
  const pathMatch = / d="([^"]+)"/.exec(svg)
  assert.ok(pathMatch, 'src/assets/icon.svg has a single path d attribute')
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.equal(manifest.id, 'bot-control')
  assert.equal(manifest.name, 'Bot Control')
  assert.equal(manifest.contributes.panels[0].id, 'bot-control')
  assert.equal(manifest.contributes.panels[0].title, 'Bot Control')
  const icon = manifest.contributes.panels[0].icon
  assert.equal(typeof icon, 'object')
  assert.equal(icon.path, pathMatch![1], 'manifest icon.path matches src/assets/icon.svg')
  assert.equal(icon.viewBox, '0 0 24 24')
  assert.equal(icon.mode, 'stroke')
  assert.deepEqual(manifest.contributes.events, [{ on: 'agent.status.changed' }])
  assert.deepEqual(manifest.capabilities, [
    { kind: 'workspace:read' },
    { kind: 'agent:read' },
    { kind: 'settings:own' },
    { kind: 'storage:own' },
    { kind: 'notifications:show' }
  ])
})

test('0.9.6 remaining-usage JSON: builds all sources with per-value ISO read_at and source, handles missing sources, and writes atomically on refresh', async () => {
  assert.ok(REMAINING_USAGE_FILE.endsWith('/.config/bot-control/remaining-usage.json'))
  const sample =
    'Gemini Models\tWeekly Limit Remaining\t59%\t2026-12-20T02:00:00Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t83%\t2026-12-16T08:30:00Z\n' +
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t\n' +
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t\n'
  const t0 = Date.parse('2026-12-16T06:10:00Z')
  const t1 = Date.parse('2026-12-16T06:12:00Z') // 2m later: agy is still cached from t0, credit is read at t1
  const claudeAt = Math.floor((t0 - 5 * 60 * 1000) / 1000)
  let now = t0
  const dir = mkdtempSync(join(tmpdir(), 'bc-rem-'))
  try {
    const outPath = join(dir, 'nested', 'remaining-usage.json')
    const fakeDb = join(dir, 'opencode.db')
    writeFileSync(fakeDb, '')
    const open = () => ({
      prepare: () => ({ all: () => [{ session: 's1', id: 'm1', provider: 'anthropic', cost: 7.5 }] }),
      close() {}
    })
    const accounts = accountsWith(claudeAt * 1000, { weekly: [64, (claudeAt + 86400) * 1000, 10080], fableWeekly: [3, (claudeAt + 86400) * 1000, 10080] },
      { session: [3, (claudeAt + 3600) * 1000, 300], weekly: [0, (claudeAt + 86400) * 1000, 10080] }, () => now)
    const usage = createUsage({
      roots: { orca: dir, claude: [], codex: [], antigravity: [], bots: '', opencode: fakeDb },
      clock: () => now,
      open,
      readLimits: () => ({}),
      accounts,
      agyQuotas: async (t: number) => parseAgyUsage(sample, t),
      remainingFile: outPath,
      credit: () => CREDIT,
      notes: { harbor_trial: { ends: '2027-03-01', note: 'ends then' }, dock_pass: { ends: '', note: 'by the gate' } },
      pluginVersion: '0.9.6'
    })

    await usage.refresh({}, { every: 0 })
    const written1 = JSON.parse(readFileSync(outPath, 'utf8'))
    assert.equal(statSync(outPath).mode & 0o777, 0o600)
    assert.equal(written1.version, 1)
    assert.equal(written1.plugin_version, '0.9.6')
    assert.equal(written1.updated_at, new Date(t0).toISOString())

    const s = written1.sources
    assert.deepEqual(s.claude_api_credit, {
      readable: true,
      remaining_usd: 42.5,
      used_usd: 7.5,
      budget_usd: 50,
      period_start: '2026-12-01T00:00:00.000Z',
      expires_at: '2027-01-01T00:00:00.000Z',
      read_at: new Date(t0).toISOString(),
      source: 'opencode.db'
    })
    assert.equal(s.antigravity_gemini.readable, true)
    assert.equal(s.antigravity_gemini.remaining_percent, 59)
    assert.equal(s.antigravity_gemini.five_hour.remaining_percent, 83)
    assert.equal(s.antigravity_gemini.five_hour.resets_at, '2026-12-16T08:30:00.000Z')
    assert.equal(s.antigravity_gemini.weekly.remaining_percent, 59)
    assert.equal(s.antigravity_gemini.weekly.resets_at, '2026-12-20T02:00:00.000Z')
    assert.equal(s.antigravity_gemini.read_at, new Date(t0).toISOString())
    assert.equal(s.antigravity_gemini.source, 'agy usage')

    assert.equal(s.antigravity_claude_gpt.readable, true)
    assert.equal(s.antigravity_claude_gpt.remaining_percent, 100)
    assert.equal(s.antigravity_claude_gpt.five_hour.not_started, true)
    assert.equal(s.antigravity_claude_gpt.five_hour.resets_at, null)
    assert.equal(s.antigravity_claude_gpt.weekly.not_started, true)
    assert.equal(s.antigravity_claude_gpt.source, 'agy usage')

    assert.deepEqual(s.harbor_trial, {
      readable: false,
      ends: '2027-03-01',
      note: 'ends then',
      read_at: new Date(t0).toISOString(),
      source: 'static'
    })

    assert.deepEqual([s.dock_pass.ends, s.dock_pass.note], [null, 'by the gate'])
    assert.equal(s.codex.readable, true)
    assert.equal(s.codex.remaining_percent, 97)
    assert.equal(s.codex.read_at, new Date(claudeAt * 1000).toISOString())
    assert.equal(s.codex.source, 'orca-usage-readings.json')

    assert.equal(s.claude_subscription.readable, true)
    assert.equal(s.claude_subscription.remaining_percent, 36)
    assert.equal(s.claude_subscription.read_at, new Date(claudeAt * 1000).toISOString())
    assert.equal(s.claude_subscription.windows.fableWeekly.remaining_percent, 97)
    assert.equal(s.claude_subscription.source, 'orca-usage-readings.json')

    // Second refresh 2m later: credit read_at updates to t1, while cached agy keeps its true t0 read_at.
    now = t1
    await usage.refresh({}, { every: 0 })
    const written2 = JSON.parse(readFileSync(outPath, 'utf8'))
    assert.equal(written2.updated_at, new Date(t1).toISOString())
    assert.equal(written2.sources.claude_api_credit.read_at, new Date(t1).toISOString())
    assert.equal(written2.sources.antigravity_gemini.read_at, new Date(t0).toISOString())

    // Empty / missing sources mark readable: false cleanly.
    const empty = buildRemainingUsage({ at: t1, limits: [], plans: {}, credit: null }, { version: '0.9.6' })
    assert.equal(empty.sources.claude_api_credit.readable, false)
    assert.equal(empty.sources.antigravity_gemini.readable, false)
    assert.equal(empty.sources.antigravity_claude_gpt.readable, false)
    assert.equal('harbor_trial' in empty.sources, false, 'none without notes in the layout file')
    assert.deepEqual([empty.sources.claude_api_credit.budget_usd, empty.sources.claude_api_credit.expires_at], [null, null], 'no credit told, none made up')
    assert.equal(empty.sources.codex.readable, false)
    assert.equal(empty.sources.claude_subscription.readable, false)

    // Direct writeRemainingUsage overwrites cleanly.
    writeRemainingUsage(empty, outPath)
    assert.equal(JSON.parse(readFileSync(outPath, 'utf8')).sources.codex.readable, false)
    // What cannot be put in place is thrown, and leaves no temporary file.
    const taken = join(dir, 'taken'); mkdirSync(join(taken, 'left.json'), { recursive: true })
    assert.throws(() => writeRemainingUsage(empty, join(taken, 'left.json'))); assert.deepEqual(readdirSync(taken), ['left.json'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.7 rolling windows: 24h edge (23h59m in, 24h01m out), 7d edge (6d23h59m in, 7d00h01m out), 7x24h slices, midnight crossing, and v1 cache migration', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-roll-'))
  try {
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true })
    const codexDir = join(dir, 'codex'); mkdirSync(codexDir, { recursive: true })
    const now = utc(2026, 12, 16, 15, 40) // Dec 16 15:40 -> hour0 = Dec 15 16:00, bar 23 = Dec 16 15:00-15:40
    const lines = [
      // Inside 24h: current partial hour (10m ago, Dec 16 15:30) -> hours[23], days[6]
      cl('m_now', now - 10 * MINUTE, 'claude-opus-5-5', { input_tokens: 100, output_tokens: 10 }),
      // Inside 24h: 23h59m ago (Dec 15 15:41) -> MUST count in 24h (hours[0], days[6]) and 7d
      cl('m_2359', now - (24 * HOUR - MINUTE), 'claude-opus-5-5', { input_tokens: 200, output_tokens: 20 }),
      // Outside 24h, inside 7d: 24h01m ago (Dec 15 15:39) -> MUST NOT count in 24h, MUST count in days[5] and 7d
      cl('m_2401', now - (24 * HOUR + MINUTE), 'claude-opus-5-5', { input_tokens: 400, output_tokens: 40 }),
      // Inside 7d: 6d 23h 59m ago (Dec 9 15:41) -> MUST count in days[0] and 7d, NOT in 24h
      cl('m_7d_in', now - (7 * DAY - MINUTE), 'claude-opus-5-5', { input_tokens: 800, output_tokens: 80 }),
      // Outside 7d: 7d 0h 01m ago (Dec 9 15:39) -> MUST NOT count in 7d or 24h
      cl('m_7d_out', now - (7 * DAY + MINUTE), 'claude-opus-5-5', { input_tokens: 1600, output_tokens: 160 })
    ]
    writeFileSync(join(p, 'ops.jsonl'), lines.join(''))
    // Also verify Codex rolling 24h edge (23h59m in, 24h01m out).
    writeFileSync(join(codexDir, 'rollout-edge.jsonl'), [
      JSON.stringify({ timestamp: iso(now - 25 * HOUR), type: 'session_meta', payload: { id: 'cx-edge', cwd: '/Users/sam/.orca/bots/harbor-helper' } }),
      JSON.stringify({ timestamp: iso(now - 25 * HOUR), type: 'turn_context', payload: { model: 'gpt-6.3-astra' } }),
      JSON.stringify({ timestamp: iso(now - (24 * HOUR + MINUTE)), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 55 }, last_token_usage: { input_tokens: 50, cached_input_tokens: 0, output_tokens: 5 } } } }),
      JSON.stringify({ timestamp: iso(now - (24 * HOUR - MINUTE)), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 88 }, last_token_usage: { input_tokens: 30, cached_input_tokens: 0, output_tokens: 3 } } } })
    ].join('\n') + '\n')

    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [codexDir], bots: '' }, clock: () => now, readLimits: () => ({}) })
    // Legacy v1 hour-bucketed saved state is ignored so transcripts re-scan at 1-minute resolution.
    usage.load({ v: 1, files: { [join(p, 'ops.jsonl')]: { kind: 'claude', off: 999999, h: {} } } })
    await usage.scan()
    const a = usage.aggregate({ botOfHome: s => s === 'harbor-helper' ? 'HELPER' : null })

    assert.equal(a.rolling, true)
    assert.equal(a.from24h, now - DAY)
    assert.equal(a.from7d, now - 7 * DAY)
    assert.equal(a.hour0, utc(2026, 12, 15, 16, 0))
    assert.equal(a.hourNow, 23)

    // Totals: 24h has Opus (100+200=300, 10+20=30) + Codex (30, 3); 7d adds Opus (400+800=1200, 40+80=120) + Codex (50, 5).
    assert.deepEqual(a.totals.today, [330, 33, 0, 0])
    assert.deepEqual(a.totals.week, [1580, 158, 0, 0])

    const opus = a.models.find((m: any) => m.id === 'claude-opus-5-5')
    const codex = a.models.find((m: any) => m.id === 'gpt-6.3-astra')
    assert.ok(opus && codex)
    // Opus hours: m_2359 in hours[0], m_now in hours[23]; sum(hours) === days[6].
    assert.deepEqual(opus.hours[0], [200, 20, 0, 0])
    assert.deepEqual(opus.hours[23], [100, 10, 0, 0])
    assert.deepEqual(opus.days[6], [300, 30, 0, 0])
    assert.deepEqual(opus.days[5], [400, 40, 0, 0])
    assert.deepEqual(opus.days[0], [800, 80, 0, 0])
    assert.deepEqual(opus.days[1], [0, 0, 0, 0])
    // Codex: 23h59m in hours[0] & days[6], 24h01m only in days[5].
    assert.deepEqual(codex.hours[0], [30, 3, 0, 0])
    assert.deepEqual(codex.days[6], [30, 3, 0, 0])
    assert.deepEqual(codex.days[5], [50, 5, 0, 0])
    // Per-agent totals match window edges.
    assert.equal(a.agents.length, 1)
    assert.equal(a.agents[0].bot, 'HELPER')
    assert.deepEqual(a.agents[0].today, [330, 33, 0, 0])
    assert.deepEqual(a.agents[0].week, [1580, 158, 0, 0])

    // Midnight crossing: at 01:30, events from yesterday evening (23:30) and 23h59m ago (yesterday 01:31)
    // MUST count in Last 24h, while 24h01m ago (yesterday 01:29) MUST NOT.
    const midDir = mkdtempSync(join(tmpdir(), 'bc-mid-'))
    try {
      const mp = join(midDir, 'claude', 'proj'); mkdirSync(mp, { recursive: true })
      const nowMid = utc(2026, 12, 16, 1, 30) // Dec 16 01:30 -> hour0 = Dec 15 02:00
      writeFileSync(join(mp, 'mid.jsonl'), [
        cl('e_old', utc(2026, 12, 15, 1, 29), 'claude-sonnet-5-5', { input_tokens: 90, output_tokens: 9 }),   // 24h01m ago -> out of 24h, in days[5]
        cl('e_edge', utc(2026, 12, 15, 1, 31), 'claude-sonnet-5-5', { input_tokens: 10, output_tokens: 1 }),  // 23h59m ago -> hours[0]
        cl('e_prev', utc(2026, 12, 15, 23, 30), 'claude-sonnet-5-5', { input_tokens: 20, output_tokens: 2 }), // yesterday 23:xx -> hours[21]
        cl('e_zero', utc(2026, 12, 16, 0, 30), 'claude-sonnet-5-5', { input_tokens: 30, output_tokens: 3 }),  // today 00:xx -> hours[22]
        cl('e_curr', utc(2026, 12, 16, 1, 15), 'claude-sonnet-5-5', { input_tokens: 40, output_tokens: 4 })   // today 01:xx (partial) -> hours[23]
      ].join(''))
      const midUsage = createUsage({ roots: { orca: midDir, claude: [join(midDir, 'claude')], codex: [], bots: '' }, clock: () => nowMid, readLimits: () => ({}) })
      await midUsage.scan()
      const am = midUsage.aggregate({ botOfHome: s => s === 'harbor-helper' ? 'HELPER' : null })
      assert.equal(am.hour0, utc(2026, 12, 15, 2, 0))
      assert.deepEqual(am.totals.today, [100, 10, 0, 0])
      assert.deepEqual(am.totals.week, [190, 19, 0, 0])
      const s = am.models[0]
      assert.deepEqual(s.hours[0], [10, 1, 0, 0])
      assert.deepEqual(s.hours[21], [20, 2, 0, 0])
      assert.deepEqual(s.hours[22], [30, 3, 0, 0])
      assert.deepEqual(s.hours[23], [40, 4, 0, 0])
      assert.deepEqual(s.days[6], [100, 10, 0, 0])
      assert.deepEqual(s.days[5], [90, 9, 0, 0])
    } finally {
      rmSync(midDir, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.7 attribution & claude-profiles: deduplicates symlinked profile projects, includes separate profile projects, attributes bot homes (even without cwd) and sub-workers, and never poisons last on partial preview', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bc-realpaths-'))
  try {
    const claudeProj = join(home, '.claude', 'projects')
    const orcaDir = join(home, 'Library', 'Application Support', 'orca')
    const profSymHome = join(orcaDir, 'claude-profiles', '33333333-0000-4000-8000-000000000001', 'home')
    const profSepProj = join(orcaDir, 'claude-profiles', 'second-profile', 'home', 'projects')
    mkdirSync(join(claudeProj, '-Users-sam--orca-bots-harbor-helper'), { recursive: true })
    mkdirSync(join(claudeProj, '-Users-sam--orca-bots-harbor-berth-gift-cards'), { recursive: true })
    mkdirSync(join(claudeProj, '-Users-sam-Projects-harbor-notes'), { recursive: true })
    mkdirSync(join(claudeProj, '-Users-sam-Projects-sparrow'), { recursive: true })
    mkdirSync(profSymHome, { recursive: true })
    mkdirSync(join(profSepProj, '-Users-sam--orca-bots-harbor-skipper'), { recursive: true })
    // A layout as on a real computer: symlinked profile projects dir + non-dir selected-host file + separate profile projects dir.
    symlinkSync(claudeProj, join(profSymHome, 'projects'))
    writeFileSync(join(orcaDir, 'claude-profiles', 'selected-host'), 'local\n')

    // 1. HARBOR-HELPER home chat in ~/.claude/projects (reachable via both default & symlinked profile -> must count ONCE).
    writeFileSync(join(claudeProj, '-Users-sam--orca-bots-harbor-helper', 'ops-home.jsonl'),
      cl('m_ops', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 1000, output_tokens: 100 }, 's-ops', '/Users/sam/.orca/bots/harbor-helper'))
    // 2. HARBOR-BERTH-GIFT-CARDS home chat with missing cwd -> attributed via encoded project path fallback.
    writeFileSync(join(claudeProj, '-Users-sam--orca-bots-harbor-berth-gift-cards', 'gift-nocwd.jsonl'),
      JSON.stringify({ type: 'assistant', timestamp: iso(NOW - HOUR), sessionId: 's-gift', message: { id: 'm_gift', model: 'claude-sonnet-5-5', usage: { input_tokens: 500, output_tokens: 50 } } }) + '\n')
    // 3. Sub-worker launched in harbor-notes by an HELPER worker (creator_dispatch_id -> bot_work -> HELPER).
    writeFileSync(join(claudeProj, '-Users-sam-Projects-harbor-notes', 'subworker.jsonl'),
      cl('m_sub', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 700, output_tokens: 70 }, 's-sub', '/Users/sam/Projects/harbor-notes'))
    // 4. The owner's personal project -> Not a Harbor bot.
    writeFileSync(join(claudeProj, '-Users-sam-Projects-sparrow', 'sam.jsonl'),
      cl('m_sam', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 300, output_tokens: 30 }, 's-sam', '/Users/sam/Projects/sparrow'))
    // 5. HARBOR-SKIPPER (Manager) session in a SEPARATE non-symlinked Orca claude-profiles folder -> MUST be included!
    writeFileSync(join(profSepProj, '-Users-sam--orca-bots-harbor-skipper', 'mgr-sep.jsonl'),
      cl('m_mgr', NOW - HOUR, 'claude-opus-5-5', { input_tokens: 400, output_tokens: 40 }, 's-mgr', '/Users/sam/.orca/bots/harbor-skipper'))

    for (const dbName of ['agent-session-domain.db', 'orchestration.db', 'bot-work.sqlite']) writeFileSync(join(orcaDir, dbName), '')
    const rows: any = {
      'agent-session-domain.db': [{ session_id: 'orca-sub', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 's-sub' } }] }) }],
      'orchestration.db:dispatch_contexts': [
        { id: 'ctx_root', assignee_orca_session_id: 'orca-root', follow_up_of_dispatch_id: null, retry_of_dispatch_id: null, creator_dispatch_id: null, creator_orca_session_id: null },
        { id: 'ctx_sub', assignee_orca_session_id: 'orca-sub', follow_up_of_dispatch_id: null, retry_of_dispatch_id: null, creator_dispatch_id: 'ctx_root', creator_orca_session_id: null }
      ],
      'orchestration.db:worker_dispatches': [],
      'bot-work.sqlite': [{ bot_id: 'id-helper', dispatch_id: 'ctx_root' }]
    }
    const open = (path: string) => {
      const name = path.split('/').pop()!
      return { prepare: (sql: string) => ({ all: () => rows[name === 'orchestration.db' ? name + ':' + (/worker_dispatches/.test(sql) ? 'worker_dispatches' : 'dispatch_contexts') : name] }), close() {} }
    }

    const roots = defaultRoots(home, {})
    assert.ok(!roots.claude.some((p: string) => p.includes('selected-host')), 'non-directory selected-host skipped')
    const usage = createUsage({ roots, clock: () => NOW, open, readLimits: () => ({}) })
    await usage.scan()

    const ctx = {
      ready: true,
      chatBot: () => null,
      botOfId: (id: string) => id === 'id-helper' ? 'HELPER' : null,
      botOfHome: (slug: string) => ({ 'harbor-helper': 'HELPER', 'harbor-berth-gift-cards': 'BERTH-GIFT-CARDS', 'harbor-skipper': 'SAM' } as Record<string, string>)[slug] || null
    }
    // Partial preview with commit: false must NOT overwrite usage.last.
    const preview = usage.aggregate({}, { commit: false })
    assert.equal(usage.last, null, 'commit: false does not poison usage.last')
    assert.equal(preview.agents.length, 1)
    assert.equal(preview.agents[0].bot, null)

    const a = usage.aggregate(ctx)
    assert.ok(usage.last === a, 'commit: true commits usage.last')
    // Exactly 5 unique Claude files (4 in ~/.claude/projects deduped from symlink + 1 in separate profile dir), NOT 9!
    assert.equal(a.sources.claude, 5, 'symlinked profile deduplicated while separate profile included')
    assert.deepEqual(a.totals.today, [2900, 290, 0, 0], 'exact sum with zero double-counting')
    const byBot = Object.fromEntries(a.agents.map((x: any) => [x.bot ?? 'none', { today: x.today[0], chat: x.chat, worker: x.worker }]))
    assert.deepEqual(byBot, {
      HELPER: { today: 1700, chat: 1100, worker: 770 },
      'BERTH-GIFT-CARDS': { today: 500, chat: 550, worker: 0 },
      SAM: { today: 400, chat: 440, worker: 0 },
      none: { today: 300, chat: 330, worker: 0 }
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// Orca host storage stub enforcing the exact limits from Orca's storage class:
// 262,144 B per JSON-serialized value, 1,024 keys, and 5,242,880 B total pretty-printed storage.json.
function makeStrictOrcaStorage(initial: Record<string, any> = {}) {
  const store: Record<string, any> = structuredClone(initial)
  return {
    store,
    async get(k: string) { return Object.hasOwn(store, k) ? structuredClone(store[k]) : null },
    async keys() { return Object.keys(store) },
    async delete(k: string) { delete store[k] },
    async set(k: string, v: any) {
      const n = JSON.stringify(v)
      if (n === undefined) throw Error('value is not JSON-serializable')
      if (Buffer.byteLength(n, 'utf8') > USAGE_VALUE_LIMIT) throw Error(`value exceeds ${USAGE_VALUE_LIMIT} bytes`)
      if (!Object.hasOwn(store, k) && Object.keys(store).length >= 1024) throw Error('storage exceeds the 1024-key limit')
      const next = { ...store, [k]: structuredClone(v) }
      const pretty = JSON.stringify(next, null, 2)
      if (Buffer.byteLength(pretty, 'utf8') > 5242880) throw Error('storage exceeds 5242880 bytes')
      store[k] = structuredClone(v)
    }
  }
}

test('0.9.10 usage cache: realistic large state (>1 MiB raw) stays under Orca storage limits, chunks when needed, cleans stale chunks, and round-trips exact totals + incremental offsets', async () => {
  const storage = makeStrictOrcaStorage({
    lastSnapshot: { at: NOW, bots: ['SAM', 'HELPER'], payload: 'x'.repeat(200000) },
    uiState: { tab: 'map', usage: { range: '24h' } },
    'dispatches:local': Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`ctx_${i}`, { state: 'succeeded', start: NOW - i * 60000 }]))
  })

  // Build a large usage state: 700 files (Claude + Codex + Antigravity + OpenCode),
  // ~10,500 1-minute buckets across 8 days, plus historical streaming dedup ids -> >1 MiB uncompressed.
  const largeFiles: Record<string, any> = {}
  const models = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'gpt-6.3-astra', 'Gemini 4 Neon']
  let seed = 1337
  const rand = (n: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n }
  for (let i = 0; i < 650; i++) {
    const slug = i % 2 === 0 ? 'harbor-helper' : 'harbor-boat-repairs'
    const sid = `sess-${String(i).padStart(4, '0')}-${rand(1e9).toString(16)}`
    const p = `/Users/sam/.claude/projects/-Users-sam--orca-bots-${slug}/${sid}.jsonl`
    const ageMs = i < 25 ? (i + 1) * 10 * MINUTE : (12 + (i % 160)) * HOUR
    const mt = NOW - ageMs
    const h: Record<number, Record<string, number[]>> = {}
    for (let b = 0; b < 15; b++) {
      const t = Math.floor((mt - b * 7 * MINUTE) / MINUTE) * MINUTE
      const m = models[b % 3]
      h[t] = { [m]: [100 + rand(50000), 20 + rand(5000), rand(500000), rand(20000)] }
    }
    largeFiles[p] = {
      kind: 'claude', off: 50000 + i * 100, size: 50000 + i * 100, mt,
      session: sid, cwd: `/Users/sam/.orca/bots/${slug}`,
      ids: Array.from({ length: 8 }, (_, j) => [`msg_01${sid}${j}`, [10 + j, 5 + j, 1000, 200]]),
      h
    }
  }
  for (let i = 0; i < 25; i++) {
    const p = `/Users/sam/.codex/sessions/2026/12/15/rollout-${i}.jsonl`
    const t = Math.floor((NOW - (i + 1) * HOUR) / MINUTE) * MINUTE
    largeFiles[p] = {
      kind: 'codex', off: 8000, size: 8000, mt: NOW - i * HOUR,
      session: `cx-${i}`, cwd: '/Users/sam/.orca/bots/harbor-helper',
      model: 'gpt-6.3-astra', total: 10000 + i, plan: 'plus', planAt: NOW - HOUR,
      h: { [t]: { 'gpt-6.3-astra': [500, 100, 2000, 0] } }
    }
  }
  for (let i = 0; i < 25; i++) {
    const k = `opencode:ses_oc_${i}`
    const t = Math.floor((NOW - (i + 2) * HOUR) / MINUTE) * MINUTE
    largeFiles[k] = {
      kind: 'opencode', session: `ses_oc_${i}`, cwd: '/Users/sam/Projects/harbor-notes',
      providers: { 'Gemini 4 Neon': 'antigravity' },
      h: { [t]: { 'Gemini 4 Neon': [400, 80, 0, 0] } }
    }
  }
  const largeState = { v: 2, opencodeSig: 'sig-abc', opencodeSchema: 3, files: largeFiles }
  const rawBytes = Buffer.byteLength(JSON.stringify(largeState), 'utf8')
  assert.ok(rawBytes > 1000000, `expected raw state > 1 MB, got ${rawBytes}`)

  // Legacy uncompressed save WOULD have failed on the strict Orca storage stub!
  await assert.rejects(() => storage.set('usage:v1', largeState), /value exceeds 262144 bytes/)

  // New saveUsageCache succeeds under all Orca storage limits (per-value, key count, pretty total).
  const meta = await saveUsageCache(storage, largeState, { now: NOW })
  assert.equal(meta.files, 700)
  assert.ok(Buffer.byteLength(JSON.stringify(storage.store['usage:v1']), 'utf8') <= USAGE_VALUE_LIMIT)
  assert.ok(Buffer.byteLength(JSON.stringify(storage.store, null, 2), 'utf8') < 5242880)

  // Load back and verify packed/unpacked state preserves all buckets, offsets, Codex plan/total, OpenCode sig, and recent Claude ids.
  const loaded = await loadUsageCache(storage)
  assert.ok(loaded && loaded.state)
  assert.equal(loaded.files, 700)
  assert.equal(loaded.savedAt, NOW)
  assert.equal(loaded.state.opencodeSig, 'sig-abc')
  assert.equal(loaded.state.opencodeSchema, 3)
  for (const [p, f] of Object.entries(largeFiles)) {
    const g = loaded.state.files[p]
    assert.ok(g, 'file restored: ' + p)
    assert.equal(g.kind, f.kind)
    assert.equal(g.off, f.off)
    assert.equal(g.session, f.session)
    assert.equal(g.cwd, f.cwd)
    assert.deepEqual(g.h, f.h)
    if (f.kind === 'codex') { assert.equal(g.total, f.total); assert.equal(g.plan, undefined, "the plan is no longer kept"); assert.equal(g.model, f.model) }
    if (f.kind === 'opencode') assert.deepEqual(g.providers, f.providers)
  }

  // Force multi-chunk save (chunkBytes = 40 KiB) -> verifies chunk keys written, SHA verified, and shrinking back to inline deletes orphan chunks!
  const multi = await saveUsageCache(storage, largeState, { now: NOW + 1000, chunkBytes: 40 * 1024 })
  assert.ok(multi.chunks > 2 && !multi.inline)
  assert.ok(Object.keys(storage.store).includes('usage:v1:0'))
  assert.ok(Object.keys(storage.store).includes(`usage:v1:${multi.chunks - 1}`))
  const loadedMulti = await loadUsageCache(storage)
  assert.ok(loadedMulti && loadedMulti.files === 700 && loadedMulti.chunks === multi.chunks)

  // Corrupted chunk fails SHA check cleanly (returns null instead of throwing or corrupting state).
  const savedChunk0 = storage.store['usage:v1:0']
  storage.store['usage:v1:0'] = 'AAAA' + savedChunk0.slice(4)
  assert.equal(await loadUsageCache(storage), null)
  storage.store['usage:v1:0'] = savedChunk0

  // Saving a smaller inline state cleans up all stale usage:v1:* chunk keys.
  const smallState = { v: 2, files: { '/tmp/a.jsonl': { kind: 'claude', off: 12, size: 12, mt: NOW, h: { [Math.floor(NOW / MINUTE) * MINUTE]: { 'claude-opus-5-5': [1, 2, 3, 4] } } } } }
  const inlineMeta = await saveUsageCache(storage, smallState, { now: NOW + 2000 })
  assert.equal(inlineMeta.inline, true)
  assert.ok(!Object.keys(storage.store).some(k => k.startsWith('usage:v1:')), 'stale chunk keys removed')
  assert.equal((await loadUsageCache(storage))?.files, 1)

  // Real disk round-trip: scan -> save -> new usage instance -> load -> scan (0 bytes) -> append -> scan (incremental, no double counting).
  const dir = mkdtempSync(join(tmpdir(), 'bc-cache-rt-'))
  try {
    const p = join(dir, 'claude', '-Users-sam--orca-bots-harbor-helper')
    const codexDir = join(dir, 'codex')
    mkdirSync(p, { recursive: true }); mkdirSync(codexDir, { recursive: true })
    const clFile = join(p, 's-ops.jsonl')
    const cxFile = join(codexDir, 'rollout-1.jsonl')
    writeFileSync(clFile, [
      cl('m_old', NOW - 3 * DAY, 'claude-opus-5-5', { input_tokens: 500, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 }, 's-ops'),
      cl('m_recent', NOW - 20 * MINUTE, 'claude-opus-5-5', { input_tokens: 200, output_tokens: 30, cache_read_input_tokens: 400, cache_creation_input_tokens: 50 }, 's-ops')
    ].join(''))
    writeFileSync(cxFile, [
      JSON.stringify({ timestamp: iso(NOW - 2 * HOUR), type: 'session_meta', payload: { id: 'cx-1', cwd: '/Users/sam/.orca/bots/harbor-helper' } }),
      JSON.stringify({ timestamp: iso(NOW - 2 * HOUR), type: 'turn_context', payload: { model: 'gpt-6.3-astra' } }),
      JSON.stringify({ timestamp: iso(NOW - HOUR), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 120 }, last_token_usage: { input_tokens: 100, cached_input_tokens: 20, output_tokens: 20 } } } })
    ].join('\n') + '\n')

    const roots = { orca: dir, claude: [join(dir, 'claude')], codex: [codexDir], bots: '' }
    const ctx = { botOfHome: (s: string) => s === 'harbor-helper' ? 'HELPER' : null }
    const u1 = createUsage({ roots, clock: () => NOW, readLimits: () => ({}) })
    await u1.scan()
    const agg1 = u1.aggregate(ctx)
    const rtStorage = makeStrictOrcaStorage()
    await saveUsageCache(rtStorage, u1.state, { now: NOW })

    // Second worker loads cache -> scans -> reads 0 bytes and gets identical totals.
    const u2 = createUsage({ roots, clock: () => NOW, readLimits: () => ({}) })
    const loadedRt = await loadUsageCache(rtStorage)
    assert.ok(loadedRt?.state)
    u2.load(loadedRt!.state)
    const scan2 = await u2.scan()
    assert.equal(scan2.bytes, 0, 'no bytes re-read after loading saved cache')
    const agg2 = u2.aggregate(ctx)
    assert.deepEqual(agg2.totals, agg1.totals)
    assert.deepEqual(agg2.models, agg1.models)
    assert.deepEqual(agg2.agents, agg1.agents)

    // Append streaming update for m_recent (larger output_tokens) + a brand new message + a duplicate Codex total + a new Codex turn.
    appendFileSync(clFile, [
      cl('m_recent', NOW - 20 * MINUTE, 'claude-opus-5-5', { input_tokens: 200, output_tokens: 80, cache_read_input_tokens: 400, cache_creation_input_tokens: 50 }, 's-ops'),
      cl('m_new', NOW - 5 * MINUTE, 'claude-sonnet-5-5', { input_tokens: 300, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, 's-ops')
    ].join(''))
    appendFileSync(cxFile, [
      JSON.stringify({ timestamp: iso(NOW - 30 * MINUTE), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 120 }, last_token_usage: { input_tokens: 100, cached_input_tokens: 20, output_tokens: 20 } } } }),
      JSON.stringify({ timestamp: iso(NOW - 10 * MINUTE), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 200 }, last_token_usage: { input_tokens: 60, cached_input_tokens: 10, output_tokens: 20 } } } })
    ].join('\n') + '\n')

    const scan3 = await u2.scan()
    assert.ok(scan3.bytes > 0, 'reads only newly appended bytes')
    const aggIncremental = u2.aggregate(ctx)

    // Compare against a brand-new cold full scan of the updated files -> MUST be 100% identical!
    const uFresh = createUsage({ roots, clock: () => NOW, readLimits: () => ({}) })
    await uFresh.scan()
    const aggFull = uFresh.aggregate(ctx)
    assert.deepEqual(aggIncremental.totals, aggFull.totals)
    assert.deepEqual(aggIncremental.models, aggFull.models)
    assert.deepEqual(aggIncremental.agents, aggFull.agents)

    // Verify age formatter & pack/unpack sanity.
    assert.equal(formatUsageCacheAge(1000), 'just now')
    assert.equal(formatUsageCacheAge(30000), '30s ago')
    assert.equal(formatUsageCacheAge(12 * MINUTE), '12m ago')
    assert.equal(formatUsageCacheAge(3 * HOUR), '3h ago')
    assert.equal(formatUsageCacheAge(2 * DAY), '2d ago')
    assert.equal(unpackUsageState(packUsageState(uFresh.state, NOW))?.v, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('usage: encoded non-Harbor & mismatched bot home paths resolve via botOfHome without cwd and keep HELPER bots separate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-usage-homes-'))
  try {
    const cases: [string, string, number][] = [
      ['lead', 'id-lead', 100],
      ['ops', 'id-helper', 200],
      ['harbor-skipper', 'id-hmgr', 300],
      ['harbor-helper', 'id-hhelp', 400],
      ['meadow-helper', 'id-mhelp', 500],
      ['old-sparrow', 'id-sparrow', 600],
      ['meadow-press', 'id-mpress', 700],
      ['meadow-harvest', 'id-mharvest', 800]
    ]
    const slugMap = new Map(cases.map(([s, id]) => [s, id]))
    for (const [slug, , tok] of cases) {
      const p = join(dir, 'claude', '-Users-sam--orca-bots-' + slug)
      mkdirSync(p, { recursive: true })
      // Omit cwd on purpose to test encoded project-path fallback for non-Harbor folders
      writeFileSync(join(p, 's-' + slug + '.jsonl'), JSON.stringify({
        type: 'assistant', timestamp: iso(NOW - HOUR), sessionId: 's-' + slug,
        message: { id: 'm-' + slug, model: 'claude-opus-5-5', usage: { input_tokens: tok, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }
      }) + '\n')
    }
    const u = createUsage({ roots: { orca: join(dir, 'no-orca'), claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}) })
    await u.scan()
    const agg = u.aggregate({ ready: true, chatBot: () => null, botOfId: () => null, botOfHome: (s: string) => slugMap.get(s.toLowerCase()) || null })
    assert.equal(agg.sources.unmapped, 0)
    const got = Object.fromEntries(agg.agents.map((a: any) => [a.bot, a.today[0]]))
    for (const [, id, tok] of cases) assert.equal(got[id], tok, 'tokens for ' + id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})



test('a transcript that ends in the middle of a line does not keep the reading going; when the line gets its end it counts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-half-'))
  try {
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true }); const line = (id: string) => cl(id, NOW - HOUR, 'claude-opus-5-5', { input_tokens: 10, output_tokens: 1 }), half = line('m2')
    writeFileSync(join(p, 'a.jsonl'), line('m1') + half.slice(0, 60)); writeFileSync(join(p, 'b.jsonl'), line('m3'))
    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, readLimits: () => ({}) }), sum = () => usage.aggregate({}).totals.today[0]
    assert.equal((await usage.scan()).done, true); assert.equal(sum(), 20)
    appendFileSync(join(p, 'a.jsonl'), half.slice(60)); assert.equal((await usage.scan()).done, true); assert.equal(sum(), 30)
    // Too much for one go: not done, until it is.
    writeFileSync(join(p, 'c.jsonl'), Array.from({ length: 40000 }, (_, i) => line('x' + i)).join('')); let n = 0; while (!(await usage.scan(1 << 20)).done && n < 60) n++
    assert.ok(n > 0 && n < 60, n + ' goes'); assert.equal(sum(), 400030)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
