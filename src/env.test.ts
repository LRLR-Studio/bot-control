import { twoProjects, VIEW } from './two-projects.ts'
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { createFileReader } from './live.mjs'
import { AGY_BIN, BOTS_DIR, defaultRoots, LSOF_BIN, OPEN_BIN, ORCA_BIN, ORCA_DIR, PBCOPY_BIN, REMAINING_USAGE_FILE, TAILSCALE_BINS } from './paths.mjs'
import { readAgyQuotas } from './usage-agy.mjs'
import { createUsage, creditPeriod, dayStart as usageDayStart, HOUR, DAY } from './usage.mjs'
import { createWebView, readTailscaleIdentity } from './web.mjs'
import { answerBody, answerSubject, createService, inboxWarning, MODE_LABEL, readBotHomes } from './worker.mjs'
import './state.js'
import './layout.js'

const S = (globalThis as any).BotState
S.useLayout((globalThis as any).BotLayout.table(VIEW), VIEW.owner.names) // the layout's own names for the owner: Sam, 샘
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const skipChrome = !hasChrome && 'Google Chrome not installed'

test('env ownerName: empty, Sam, HTML tag, $&, and 40+ chars with control chars', () => {
  const prev = S.getOwnerName()
  try {
    // 1. Empty -> "You" on screen, "Your owner" in outgoing bot answers
    assert.equal(S.normalizeOwnerName(''), '')
    assert.equal(S.ownerText('name', ''), 'You')
    assert.equal(S.ownerText('decisionFor', ''), 'Decision for you')
    assert.equal(S.ownerText('decisionCount', '', 1), '1 decision for you')
    assert.equal(S.ownerText('decisionCount', '', 2), '2 decisions for you')
    assert.equal(S.ownerText('waitingFor', ''), 'Waiting for you')
    assert.equal(S.ownerText('asked', '', 'Ops'), 'You asked Ops')
    assert.equal(S.ownerText('arrow', '', 'Ops'), 'You → Ops')
    assert.equal(S.ownerText('from', ''), '← You')
    assert.equal(S.ownerText('ownChats', ''), 'Your own chats and other projects')
    assert.equal(S.ownerText('noPrompts', ''), 'No prompts from you in the last 24 hours')
    assert.equal(answerSubject('Yes', 42, ''), 'Your owner chose "Yes" on #42')
    assert.match(answerBody('Ship?', 'Yes', 42, ''), /^Your owner pressed an option for your item #42/)
    assert.match(answerBody('Ship?', 'Yes', 42, ''), /not from your owner typing in Orca\. Record it on item #42 as your owner's answer/)

    // 2. The owner -> matches 0.13.1 wording verbatim
    assert.equal(S.ownerText('name', 'Sam'), 'Sam')
    assert.equal(S.ownerText('decisionFor', 'Sam'), 'Decision for Sam')
    assert.equal(S.ownerText('asked', 'Sam', 'Ops'), 'Sam asked Ops')
    assert.equal(S.ownerText('arrow', 'Sam', 'Ops'), 'Sam → Ops')
    assert.equal(S.ownerText('from', 'Sam'), '← Sam')
    assert.equal(S.ownerText('ownChats', 'Sam'), 'Sam’s own chats and other projects')
    assert.equal(answerSubject('Yes', 42, 'Sam'), 'Sam chose "Yes" on #42')
    assert.match(answerBody('Ship?', 'Yes', 42, 'Sam'), /^Sam pressed an option for your item #42/)
    assert.match(answerBody('Ship?', 'Yes', 42, 'Sam'), /as Sam's answer/)

    // 3. HTML special chars & regex replacement token $& stay verbatim
    assert.equal(S.normalizeOwnerName('<b>'), '<b>')
    assert.equal(S.ownerText('decisionFor', '<b>'), 'Decision for <b>')
    assert.equal(answerSubject('OK', 7, '<b>'), '<b> chose "OK" on #7')
    assert.equal(S.normalizeOwnerName('$&'), '$&')
    assert.equal(S.ownerText('asked', '$&', 'Ops'), '$& asked Ops')
    assert.equal(S.ownerText('decisionCount', '$&', 1), '1 decision for $&')
    assert.equal(answerSubject('OK', 7, '$&'), '$& chose "OK" on #7')
    assert.ok(answerBody('Q?', 'OK', 7, '$&').includes("$&'s answer"), '$& kept verbatim in body')

    // 4. Control chars and newlines stripped; capped at 40 chars
    const dirty = '  Alice\n\r\t\u0000\u001f\u007fSmith  '
    assert.equal(S.normalizeOwnerName(dirty), 'Alice Smith')
    const long40 = 'A'.repeat(40)
    const long60 = 'A'.repeat(45) + 'B'.repeat(15)
    assert.equal(S.normalizeOwnerName(long60), long40)
    assert.equal(S.normalizeOwnerName(long60).length, 40)

    // 5. Legacy Sam/샘 recognition preserved + configured ownerName matched
    assert.equal(S.isOwnerMention('waiting for Sam', 'Alice'), true)
    assert.equal(S.isOwnerMention('샘 확인 대기', 'Alice'), true)
    assert.equal(S.isOwnerMention('waiting for Alice', 'Alice'), true)
    assert.equal(S.isOwnerMention('waiting for malice', 'Alice'), false)
    assert.equal(S.isOwnerMention('waiting for <b>', '<b>'), true)
    assert.equal(S.isOwnerMention('waiting for $&', '$&'), true)
    assert.equal(S.waitChip('waiting for Alice', null, null, null, 'Alice')?.bot, 'ME')
    assert.equal(S.waitChip('waiting for Sam', null, null, null, 'Alice')?.bot, 'ME')
    assert.equal(S.waitChip('waiting for $&', null, null, null, '$&')?.bot, 'ME')
  } finally {
    S.setOwnerName(prev)
  }
})

test('env timezones: America/New_York (DST), Asia/Kolkata (+5:30), Asia/Seoul, UTC', () => {
  const prev = S.timeZone()
  try {
    const t0 = Date.parse('2026-12-15T05:30:00Z')
    // America/New_York (DST spring-forward 2026-03-08 = 23h day, fall-back 2026-11-01 = 25h day)
    S.setTimeZone('America/New_York')
    const nyWinter = Date.parse('2026-01-15T17:00:00Z')
    const nySummer = Date.parse('2026-07-15T16:00:00Z')
    assert.equal(S.tzLabel(nyWinter), 'EST')
    assert.equal(S.tzLabel(nySummer), 'EDT')
    assert.equal(S.formatHm(nyWinter), '12:00')
    assert.equal(S.formatHm(nySummer), '12:00')
    const springStart = S.dayStart(Date.parse('2026-03-08T12:00:00Z'))
    const springNext = S.dayStart(Date.parse('2026-03-09T12:00:00Z'))
    assert.equal((springNext - springStart) / HOUR, 23, 'NY spring-forward day is 23h')
    const fallStart = S.dayStart(Date.parse('2026-11-01T12:00:00Z'))
    const fallNext = S.dayStart(Date.parse('2026-11-02T12:00:00Z'))
    assert.equal((fallNext - fallStart) / HOUR, 25, 'NY fall-back day is 25h')

    // Asia/Kolkata (+5:30 half-hour offset)
    S.setTimeZone('Asia/Kolkata')
    assert.equal(S.tzLabel(t0), 'GMT+5:30')
    assert.equal(S.formatHm(t0), '11:00')
    assert.equal(new Date(S.dayStart(t0)).toISOString(), '2026-12-14T18:30:00.000Z')
    assert.equal(S.tzParts(Date.parse('2026-12-15T06:00:00Z')).mi, 30, 'UTC hour lands at :30 in Kolkata')

    // Asia/Seoul (GMT+9, no DST)
    S.setTimeZone('Asia/Seoul')
    assert.equal(S.tzLabel(t0), 'GMT+9')
    assert.equal(S.formatHm(t0), '14:30')
    assert.equal(new Date(S.dayStart(t0)).toISOString(), '2026-12-14T15:00:00.000Z')
    assert.equal(new Date(usageDayStart(t0)).toISOString(), '2026-12-14T15:00:00.000Z')
    // A credit that starts on the 1st at midnight there (still the month before in UTC) ends at their next one.
    const grant = Date.parse('2026-11-30T15:00:00Z'), period = (at: string, g = grant) => { const c = creditPeriod(Date.parse(at), g); return [new Date(c.start).toISOString(), new Date(c.resetsAt).toISOString()] }
    assert.deepEqual(period('2026-12-15T05:30:00Z'), ['2026-11-30T15:00:00.000Z', '2026-12-31T15:00:00.000Z'])
    assert.deepEqual(period('2026-12-31T14:59:00Z'), ['2026-11-30T15:00:00.000Z', '2026-12-31T15:00:00.000Z']); assert.equal(period('2026-12-31T15:00:00Z')[0], '2026-12-31T15:00:00.000Z')
    // One of the 10th at noon: early on the 10th there, still the 9th in UTC, is before it.
    assert.equal(period('2027-02-09T18:00:00Z', Date.parse('2026-12-10T03:00:00Z'))[0], '2027-01-10T03:00:00.000Z')
    const view = S.creditView({ used: 1, limit: 50, start: grant, resetsAt: Date.parse('2026-12-31T15:00:00Z') })
    assert.equal(view.reset, 'expires Jan 1 00:00'); assert.match(view.tip, /since Dec 1 00:00 GMT\+9/); assert.match(view.tip, /Expires Jan 1 00:00 GMT\+9/)
    assert.deepEqual(S.waitChip('a wait', Date.parse('2026-12-16T01:30:00Z'), null), { bot: '', when: '12-16 10:30' })

    // UTC
    S.setTimeZone('UTC')
    assert.equal(S.tzLabel(t0), 'UTC')
    assert.equal(S.formatHm(t0), '05:30')
    assert.equal(new Date(S.dayStart(t0)).toISOString(), '2026-12-15T00:00:00.000Z')
  } finally {
    S.setTimeZone(prev)
  }
})

test('env paths: macOS paths match 0.13.1 verbatim and missing folders/tools degrade cleanly', async () => {
  const home = homedir()
  assert.equal(ORCA_DIR, join(home, 'Library', 'Application Support', 'orca'))
  assert.equal(BOTS_DIR, join(home, '.orca', 'bots'))
  assert.equal(REMAINING_USAGE_FILE, join(home, '.config', 'bot-control', 'remaining-usage.json'))
  assert.equal(ORCA_BIN, process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca')
  assert.equal(AGY_BIN, process.env.AGY_CLI_COMMAND || join(home, '.local', 'bin', 'agy'))
  assert.deepEqual(TAILSCALE_BINS, ['/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'])
  assert.equal(LSOF_BIN, '/usr/sbin/lsof')
  assert.equal(OPEN_BIN, '/usr/bin/open')
  assert.equal(PBCOPY_BIN, '/usr/bin/pbcopy')
  const roots = defaultRoots('/fake/sam', {})
  assert.equal(roots.orca, '/fake/sam/Library/Application Support/orca')
  assert.equal(roots.bots, '/fake/sam/.orca/bots')
  assert.equal(roots.claudeConfig, '/fake/sam/.claude.json')
  assert.equal(roots.opencode, '/fake/sam/.local/share/opencode/opencode.db')

  // Missing directories / binaries do not throw; only that feature is empty/null.
  const empty = mkdtempSync(join(tmpdir(), 'bc-env-missing-'))
  try {
    const missing = join(empty, 'nope')
    const homes = readBotHomes(missing)
    assert.equal(homes.bySlug.size, 0)
    assert.equal(homes.byId.size, 0)
    const reader = createFileReader({ dir: missing, open: () => { throw Error('should not open') } })
    assert.ok(reader.check().length > 0)
    assert.equal(await readAgyQuotas({ bin: join(missing, 'agy') }), null)
    assert.equal(await readTailscaleIdentity({ bins: [join(missing, 'tailscale')] }), null)
    const u = createUsage({ roots: defaultRoots(missing, {}), readLimits: () => ({}) })
    const scan = await u.scan()
    assert.equal(scan.done, true)
    assert.deepEqual(u.aggregate({}).models, [])
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
})

test('env host names & web privacy: neutral fallbacks, no hostname leaked, ownerName filtered', () => {
  // Unknown remote where -> neutral "the other Orca"
  const st = S.deriveState({
    bots: ['b1'],
    meta: { b1: { id: 'b1', name: 'HARBOR-LAPTOP', display: 'Laptop', project: 'harbor', group: 'coordination', place: 'ops', role: 'remote', side: 'left', icon: 'server', remote: true, order: 0 } },
    items: [], workers: [], flows: [],
    remoteBots: { b1: {} }
  }, Date.now(), new Set())
  assert.equal(st.byBot.b1.remote.where, 'the other Orca')
  assert.ok(!/Desktop|Laptop|Mac ?(Book|mini|Pro)|Studio/i.test(MODE_LABEL.files + ' ' + MODE_LABEL.polling))

  // Manifest settings stay minimal and neutral (four 1.1.1 capabilities + approved notifications:show)
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.deepEqual(manifest.capabilities.map((c: any) => c.kind), ['workspace:read', 'agent:read', 'settings:own', 'storage:own', 'notifications:show'])
  const ownerSetting = manifest.contributes.settings.find((s: any) => s.key === 'ownerName')
  assert.deepEqual(ownerSetting && { type: ownerSetting.type, default: ownerSetting.default, maxLength: ownerSetting.maxLength }, { type: 'string', default: '', maxLength: 40 })
  for (const s of manifest.contributes.settings) {
    assert.ok(!/Desktop|Laptop|Mac ?(Book|mini|Pro)|Studio|travel-/i.test(s.title + ' ' + s.description + ' ' + (s.placeholder || '')), s.key)
  }

  // Web view does not leak OS hostname
  const view = createWebView()
  const out = view.reply('snapshot', { schema: 2, layout: VIEW, at: 1, bots: ['b1'], items: [], workers: [], flows: [], ownerName: 'Alice', source: { name: 'this Orca', origin: 'local' }, live: { mode: 'files', label: 'Live' } })
  assert.equal(out.ownerName, 'Alice')
  const h = hostname()
  if (h && h.length >= 4 && !/local/i.test(h)) assert.ok(!JSON.stringify(out).includes(h))
})

test('env static invariant: runtime code has no fixed time zone, home folder, computer model, or offset math', () => {
  const files = readdirSync(SRC_DIR).filter(f => !f.endsWith('.test.ts') && /\.(js|mjs|html|css)$/.test(f))
  const banned: [string, RegExp][] = [
    ['a fixed time zone', /\b(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Za-z_]+(?:\/[A-Za-z_]+)?/],
    ['a zone abbreviation', /\b(?:[A-Z][SD]T|(?:AC|AE|AW|CE|EE|NZ|WE)[SD]T)\b/],
    ['a home folder', /\/Users\/[A-Za-z]/],
    ['a computer model', /\b(?:i?Mac|MacBook)[ -]+(?:Studio|mini|Pro|Air)\b/i],
    ['a fixed hour offset', /Date\.UTC\([^,]+,[^,]+,[^,]+,[^,)]*[+-]\s*\d|[+-]\s*(?:[1-9]|1[0-4])\s*\*\s*(?:3600000|HOUR)\b/]
  ]
  const hits: string[] = []
  for (const f of [...files, '../orca-plugin.json']) {
    const raw = readFileSync(join(SRC_DIR, f), 'utf8')
    const noBlock = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
    noBlock.split('\n').forEach((line, i) => {
      const code = line.trim().startsWith('//') ? '' : line.replace(/\/\/.*$/, '')
      for (const [label, re] of banned) if (re.test(code)) hits.push(`${f}:${i + 1} [${label}]`)
    })
  }
  assert.deepEqual(hits, [])
})

test('env browser: ownerName escaping (<b>, $&, empty, 40 chars) and Kolkata half-hour axis label', { skip: skipChrome }, async () => {
  const now = Date.parse('2026-12-15T10:20:00Z')
  const snap = {
    schema: 2, layout: VIEW, at: now, bots: ['ops-1', 'mgr-1'],
    meta: {
      'ops-1': { id: 'ops-1', name: 'HARBOR-HELPER', display: 'Ops', project: 'harbor', group: 'coordination', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', remote: false, order: 2 },
      'mgr-1': { id: 'mgr-1', name: 'HARBOR-LEAD', display: 'Manager', project: 'harbor', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', remote: false, order: 1 }
    },
    places: { 'ops-1': 'ops', 'mgr-1': 'hub' }, icons: { 'ops-1': 'wrench', 'mgr-1': 'compass' },
    items: [['ops-1', 10, 'needs_you', 'Pick option', 'Which?', 'tok-1', { uid: 'u10', updatedAt: now - 60000, options: [{ prompt: 'Which?', options: ['A', 'B'] }] }]],
    workers: [], flows: [{ id: 'p:1', a: 'ME', b: 'ops-1', kind: 4, time: now - 60000, title: 'Hello' }],
    home: { 'ops-1': 'tok-h', 'mgr-1': 'tok-m' }, chats: {}, warnings: [], asks: [], remoteBots: {},
    source: { name: 'this Orca', origin: 'local' }, live: { mode: 'files', label: 'Live' }, version: '0.14.0'
  }
  const usage = {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / HOUR) * HOUR - 23 * HOUR, from7d: now - 7 * DAY,
    models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [100, 50, 0, 0] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [100, 50, 0, 0] : [0, 0, 0, 0]) }],
    agents: [{ bot: null, today: [100, 50, 0, 0], week: [100, 50, 0, 0], chat: 150, worker: 0, models: { 'claude-opus-5-5': { today: [100, 50, 0, 0], week: [100, 50, 0, 0] } } }],
    totals: { today: [100, 50, 0, 0], week: [100, 50, 0, 0] }, limits: [], plans: {}, sources: { claude: 1 }, via: 'local'
  }
  const runCase = async (cdp: any, baseUrl: string, owner: string, tz: string) => {
    const src = `
      window.__botControlTest=true;
      const snapSource={name:'this Orca',origin:'local'};
      window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n){
        if(n==='snapshot')return ${JSON.stringify({ ...snap, ownerName: owner })};
        if(n==='status')return {source:snapSource,live:{mode:'files',label:'Live'},version:'0.14.0',ownerName:${JSON.stringify(owner)}};
        if(n==='usage')return ${JSON.stringify(usage)};
        if(n==='messages')return {changed:false};
        if(n==='answers')return {rev:0,list:[]};
        return {ok:true};
      }}};
    `
    const pre = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: src })
    try {
      await cdp.send('Page.navigate', { url: `${baseUrl}/panel.html?o=${encodeURIComponent(owner)}&tz=${encodeURIComponent(tz)}` })
      for (let i = 0; i < 100; i++) {
        if (await cdp.evalJs('!!window.__bcBoot && !!document.querySelector("#usage .u-ag")')) break
        await sleep(60)
      }
      await cdp.evalJs(`window.BotState.setTimeZone(${JSON.stringify(tz)}); drawUsage(); freshness(); 0`)
      await sleep(150)
      return await cdp.evalJs(`({
        otherSub: document.querySelector('.u-other-sub')?.textContent || '',
        injectedB: document.querySelectorAll('.u-other-sub b').length,
        axisLabels: [...document.querySelectorAll('#usage .u-chart text.ax')].map(t => t.textContent),
        refTip: document.querySelector('#usage-refresh')?.title || '',
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      })`)
    } finally {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier })
    }
  }
  const cdp = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-env-test-', windowSize: '1200,900' })
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
    const rEmpty = await runCase(cdp, cdp.baseUrl, '', 'UTC')
    assert.equal(rEmpty.otherSub, 'Your own chats and other projects')
    assert.match(rEmpty.refTip, /UTC/)

    const rHtml = await runCase(cdp, cdp.baseUrl, '<b>', 'Asia/Kolkata')
    assert.equal(rHtml.otherSub, '<b>’s own chats and other projects')
    assert.equal(rHtml.injectedB, 0, 'HTML tag must be escaped, never parsed')
    assert.ok(rHtml.axisLabels.some((x: string) => /^\d\d:30$/.test(x)), 'Kolkata half-hour axis label: ' + JSON.stringify(rHtml.axisLabels))
    assert.match(rHtml.refTip, /GMT\+5:30/)

    const rDollar = await runCase(cdp, cdp.baseUrl, '$&', 'America/New_York')
    assert.equal(rDollar.otherSub, '$&’s own chats and other projects')
    assert.match(rDollar.refTip, /EST/)

    const r40 = await runCase(cdp, cdp.baseUrl, 'X'.repeat(40), 'America/Los_Angeles')
    assert.equal(r40.otherSub, 'X'.repeat(40) + '’s own chats and other projects')
    assert.ok(r40.overflow <= 0, '40-char ownerName must not overflow page')
    assert.match(r40.refTip, /PST/)
  } finally {
    await cdp.close()
  }
})

test('env: server IP and .ts.net never leak through where/sourceName/web, real names stay', async () => {
  assert.equal(S.safePlaceName('100.64.0.77'), 'the other Orca')
  assert.equal(S.safePlaceName('100.64.0.77:47631'), 'the other Orca')
  assert.equal(S.safePlaceName('fd7a:115c:a1e0::1'), 'the other Orca')
  assert.equal(S.safePlaceName('host.third.example.ts.net'), 'the other Orca')
  assert.equal(S.safePlaceName('Sam’s Travel Laptop'), 'Sam’s Travel Laptop')
  assert.equal(S.safePlaceName(''), 'the other Orca')

  const IP = '100.64.0.77'
  const cases: [string, any, string][] = [
    ['clients empty, server row has IP', {
      bots: [{ id: '11111111-0000-4000-8000-000000000001', name: 'HARBOR-LEAD' }, { id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP', server: { name: IP, on: IP } }],
      clients: []
    }, 'the other Orca'],
    ['client present with real computer name', {
      bots: [{ id: '11111111-0000-4000-8000-000000000001', name: 'HARBOR-LEAD' }, { id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP', server: { name: IP, on: IP } }],
      clients: [{ name: 'Sam’s Travel Laptop', bots: [{ id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP' }] }]
    }, 'Sam’s Travel Laptop'],
    ['client name is .ts.net DNS', {
      bots: [{ id: '11111111-0000-4000-8000-000000000001', name: 'HARBOR-LEAD' }],
      clients: [{ name: 'laptop.third.example.ts.net', bots: [{ id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP' }] }]
    }, 'the other Orca'],
    ['client has blank name, server row has IP', {
      bots: [{ id: '11111111-0000-4000-8000-000000000001', name: 'HARBOR-LEAD' }, { id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP', server: { name: IP, on: IP } }],
      clients: [{ name: '   ', bots: [{ id: '77777777-0000-4000-8000-000000000001', name: 'HARBOR-LAPTOP' }] }]
    }, 'the other Orca']
  ]
  for (const [label, list, wantWhere] of cases) {
    const run = async (a: string[]) => a.join(' ').startsWith('bot list') ? list : { bots: [], workers: [], messages: [], items: [], chats: [], worktrees: [], terminals: [], environments: [], page: {} }
    const s = await createService(run, Date.now, twoProjects, { runInEnv: async () => ({ environments: [] }) }).snapshot()
    const web = createWebView().reply('snapshot', s)
    assert.equal(s.remoteBots['77777777-0000-4000-8000-000000000001']?.where, wantWhere, label + ' panel')
    assert.equal(web.remoteBots['77777777-0000-4000-8000-000000000001']?.where, wantWhere, label + ' web')
    assert.ok(!JSON.stringify(web).includes(IP), label + ' web must not contain IP')
    assert.ok(!JSON.stringify(web).includes('.ts.net'), label + ' web must not contain .ts.net')
  }
  assert.deepEqual(createWebView().reply('messages', { changed: true, flows: [], items: [], part: { tasks: [1, 2] } }).part, { tasks: [1, 2] }) // what was left out is said in the browser too
  const usageWeb = createWebView().reply('usage', { at: 1, sourceName: '100.64.0.77', models: [], agents: [], totals: {} })
  assert.equal(usageWeb.sourceName, 'the other Orca')
  const usageWebTs = createWebView().reply('usage', { at: 1, sourceName: 'host.third.example.ts.net', models: [], agents: [], totals: {} })
  assert.equal(usageWebTs.sourceName, 'the other Orca')
  const usageWebName = createWebView().reply('usage', { at: 1, sourceName: 'oak-desk', models: [], agents: [], totals: {} })
  assert.equal(usageWebName.sourceName, 'oak-desk')
})

test('a bot of another computer whose project is not shown stays, as away, when that computer tells nothing', async () => {
  const B = (globalThis as any).BotLayout, layout = B.read({ projects: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id })), bots: { NEAR: { project: 'a' }, FAR: { project: 'e', role: 'remote' } } })
  const run = async (a: string[]) => a.join(' ').startsWith('bot list') ? { bots: [{ id: '11111111-0000-4000-8000-000000000001', name: 'NEAR' }], clients: [] } : { bots: [], workers: [], messages: [], items: [], chats: [], worktrees: [], terminals: [], environments: [], page: {} }
  const s = await createService(run, Date.now, { read: () => ({ layout, view: B.view(layout), art: {}, problem: '' }) } as any, { runInEnv: async () => ({ environments: [] }) }).snapshot()
  assert.deepEqual([Object.values(s.meta).map((m: any) => m.name).sort(), Object.keys(s.remoteBots)], [['FAR', 'NEAR'], ['FAR']])
  const alone = B.read({ projects: [{ id: 'a' }, { id: 'b' }], bots: { NEAR: { project: 'a' }, FAR: { project: 'b', role: 'remote' } } }), t = await createService(run, Date.now, { read: () => ({ layout: alone, view: B.view(alone), art: {}, problem: '' }) } as any, { runInEnv: async () => ({ environments: [] }) }).snapshot()
  assert.deepEqual(Object.keys(t.remoteBots), ['FAR'], 'also in a project that has no bot of this computer')
})

test('env: isOwnerMention is case-sensitive with strict boundaries, allowing sentence-end period', () => {
  const prev = S.getOwnerName()
  try {
    // Not the owner: a path, a computer, another bot, an address, another case
    for (const bad of ['see /Users/sam/Projects/x', 'sam-laptop 재부팅 대기', 'HARBOR-SAM 답 대기', 'PR by sam@example.com', 'sam', 'Sam_1']) {
      assert.equal(S.isOwnerMention(bad, 'Sam'), false, bad)
    }
    // The layout's own names for the owner (a whole word, so Sam.lee also matches; another script anywhere)
    assert.equal(S.isOwnerMention('Sam.lee', 'Sam'), true)
    assert.equal(S.isOwnerMention('Sam 확인 대기', 'Mina'), true)
    assert.equal(S.isOwnerMention('샘 확인 대기', 'Mina'), true)
    // Configured ownerName: case-sensitive + strict boundary + trailing sentence period allowed
    assert.equal(S.isOwnerMention('Waiting for Mina.', 'Mina'), true)
    assert.equal(S.isOwnerMention('Waiting for Mina. Next', 'Mina'), true)
    assert.equal(S.isOwnerMention('Waiting for mina.', 'Mina'), false)
    assert.equal(S.isOwnerMention('see Mina.js', 'Mina'), false)
    assert.equal(S.isOwnerMention('Mina@example.com', 'Mina'), false)
    assert.equal(S.isOwnerMention('/srv/Mina/code', 'Mina'), false)
    assert.equal(S.isOwnerMention('Mina-laptop', 'Mina'), false)
    assert.equal(S.isOwnerMention('Mina_bot', 'Mina'), false)
    assert.equal(S.isOwnerMention('이번 주 축제 대기', '이'), false)
    assert.equal(S.isOwnerMention('이 확인 대기', '이'), true)
  } finally { S.setOwnerName(prev) }
})

test('env: namesSig refreshes Usage immediately, Waits on you, and neutral host labels', { skip: skipChrome }, async () => {
  assert.equal(MODE_LABEL.files, 'Live (this Orca’s files)')
  const webJs = readFileSync(join(SRC_DIR, 'web.js'), 'utf8')
  assert.ok(webJs.includes("const READ_ONLY = () => I18.t('ui.viewOnlyOnTheWebOpenIt')"))
  assert.equal(S.i18n.create().t('ui.viewOnlyOnTheWebOpenIt'), 'View only on the web. Open it in Orca on the host.')
  assert.ok(!webJs.includes('Open it in Orca on this host.'))
  assert.equal(S.ownerText('waitsOn', ''), 'Waits on you')
  assert.equal(S.ownerText('waitsOn', 'Sam'), 'Waits on Sam')

  const now = Date.parse('2026-12-15T10:20:00Z')
  const baseSnap = {
    schema: 2, layout: VIEW, at: now, bots: ['ops-1', 'mgr-1'],
    meta: {
      'ops-1': { id: 'ops-1', name: 'HARBOR-HELPER', display: 'Ops', project: 'harbor', group: 'coordination', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', remote: false, order: 2 },
      'mgr-1': { id: 'mgr-1', name: 'HARBOR-LEAD', display: 'Manager', project: 'harbor', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', remote: false, order: 1 }
    },
    places: { 'ops-1': 'ops', 'mgr-1': 'hub' }, icons: { 'ops-1': 'wrench', 'mgr-1': 'compass' },
    items: [['ops-1', 10, 'waiting', 'Wait item', '', 'tok-1', { uid: 'u10', waitAt: now - 60000, note: 'Sam 답 대기' }]],
    workers: [], flows: [], home: { 'ops-1': 'tok-h', 'mgr-1': 'tok-m' }, chats: {}, warnings: [], asks: [], remoteBots: {},
    source: { name: 'this Orca', origin: 'local' }, live: { mode: 'files', label: 'Live (this Orca’s files)' }, version: '0.14.0'
  }
  const usage = {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / HOUR) * HOUR - 23 * HOUR, from7d: now - 7 * DAY,
    models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [100, 50, 0, 0] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [100, 50, 0, 0] : [0, 0, 0, 0]) }],
    agents: [{ bot: null, today: [100, 50, 0, 0], week: [100, 50, 0, 0], chat: 150, worker: 0, models: { 'claude-opus-5-5': { today: [100, 50, 0, 0], week: [100, 50, 0, 0] } } }],
    totals: { today: [100, 50, 0, 0], week: [100, 50, 0, 0] }, limits: [], plans: {}, sources: { claude: 1 }, via: 'local'
  }
  const cdp = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-env-fix1-', windowSize: '1200,900' })
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
    const saved = { ...baseSnap, v: 6, savedAt: now - 60000, savedSource: 'this Orca' } // no ownerName
    const fresh = { ...baseSnap, ownerName: 'Mina' }
    const pre = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__botControlTest=true;
        window.orca={on(){},storage:{async get(k){return k==='lastSnapshot'?${JSON.stringify(saved)}:null},async set(){}},plugin:{on(){},async request(n){
          if(n==='snapshot'){await new Promise(r=>setTimeout(r,400));return ${JSON.stringify(fresh)};}
          if(n==='status')return {source:{name:'this Orca',origin:'local'},live:{mode:'files',label:'Live (this Orca’s files)'},version:'0.14.0',ownerName:'Mina'};
          if(n==='usage')return ${JSON.stringify(usage)};
          if(n==='messages')return {changed:false};
          if(n==='answers')return {rev:0,list:[]};
          return {ok:true};
        }}};
      `
    })
    try {
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html?fix3=1` })
      for (let i = 0; i < 120; i++) {
        if (await cdp.evalJs(`document.querySelector('.u-other-sub')?.textContent === 'Mina’s own chats and other projects'`)) break
        await sleep(50)
      }
      const subAfter = await cdp.evalJs(`document.querySelector('.u-other-sub')?.textContent`)
      assert.equal(subAfter, 'Mina’s own chats and other projects', 'Usage updates immediately when fresh snapshot brings ownerName')
      // Empty ownerName -> "Waits on you" in Work wait chip tooltip
      await cdp.evalJs(`data.ownerName='';window.BotState.setOwnerName('');render();document.getElementById('tab-now').click();0`)
      await sleep(100)
      const chipTip = await cdp.evalJs(`document.querySelector('#now .chip')?.getAttribute('title') || ''`)
      assert.match(chipTip, /^Waits on you\b/, 'chip tooltip uses lowercase you: ' + chipTip)
    } finally {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier })
    }
  } finally {
    await cdp.close()
  }
})

test('env: inboxWarning includes timezone abbreviation', () => {
  const prevTz = S.timeZone()
  const oldest = Date.parse('2026-12-10T21:40:00Z')
  try {
    S.setTimeZone('America/New_York')
    assert.equal(inboxWarning({ cut: true, oldest }), 'Messages before Dec 10 16:40 EST not loaded: map links and history older than that may be missing')
    S.setTimeZone('Asia/Seoul')
    assert.equal(inboxWarning({ cut: true, oldest }), 'Messages before Dec 11 06:40 GMT+9 not loaded: map links and history older than that may be missing')
    S.setTimeZone('UTC')
    assert.equal(inboxWarning({ cut: true, oldest }), 'Messages before Dec 10 21:40 UTC not loaded: map links and history older than that may be missing')
  } finally { S.setTimeZone(prevTz) }
})

test('env: systemTimeZone caches for up to 1 minute and refreshes after expiry', () => {
  const prevTz = S.timeZone()
  const OrigDTF = Intl.DateTimeFormat
  let calls = 0, fakeTz = 'America/New_York'
  ;(Intl as any).DateTimeFormat = function (...args: any[]) {
    if (args.length === 0) {
      calls++
      return { resolvedOptions: () => ({ timeZone: fakeTz }) }
    }
    return new (OrigDTF as any)(...args)
  }
  try {
    S.setTimeZone('') // resets cache
    assert.equal(S.systemTimeZone(100000), 'America/New_York')
    const afterRead1 = calls
    assert.ok(afterRead1 >= 1)
    // Cache hit within 60 s (even if system TZ changed)
    fakeTz = 'Europe/London'
    assert.equal(S.systemTimeZone(100000 + 30000), 'America/New_York')
    assert.equal(calls, afterRead1, 'cached within 60 s')
    // Cache expires at 60 s
    assert.equal(S.systemTimeZone(100000 + 60000), 'Europe/London')
    assert.equal(calls, afterRead1 + 1, 'refreshes after 60 s')
  } finally {
    ;(Intl as any).DateTimeFormat = OrigDTF
    S.setTimeZone(prevTz)
  }
})
