// Regression tests for Gemini model normalization, Orchestrator routing, Helium/flash-worker-agy,
// legacy usage:v1 cache merging, the Gemini plan name (empty, too long, HTML escaping),
// remaining-usage.json format stability, and real-browser Usage rendering at 1200px and 340px.
import './no-agy.ts'
import { execChrome, hasChrome, tempDir } from './chrome-helper.ts'
import { assert, test } from 'orca/testing'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  agyRouteModel, decodeGenMetadata, formatAgyModel, GEMINI_PLAN_SUFFIX, inferModelFamily, readAgyDb
} from './usage-agy.mjs'
import { normalizeOpenCodeModel, openCodeRouteModel, readOpenCodeUsage } from './usage-opencode.mjs'
import {
  buildRemainingUsage, createUsage, DAY, HOUR, loadUsageCache, MINUTE, REMAINING_USAGE_FILE, saveUsageCache
} from './usage.mjs'
import { defaultOpen } from './live.mjs'
import { createUsageRunner } from './worker.mjs'

const skipBrowser = { skip: !hasChrome && 'no Chrome' }
const NOW = Date.parse('2026-12-21T15:50:00Z')

// Minimal protobuf encoders for Antigravity gen_metadata / steps / trajectory_metadata_blob.
function varint(n: number | bigint): Buffer {
  let v = BigInt(n)
  const out: number[] = []
  do {
    let b = Number(v & 0x7fn)
    v >>= 7n
    if (v > 0n) b |= 0x80
    out.push(b)
  } while (v > 0n)
  return Buffer.from(out)
}
const tag = (field: number, wire: number) => varint((BigInt(field) << 3n) | BigInt(wire))
const fVarint = (field: number, val: number | bigint) => Buffer.concat([tag(field, 0), varint(val)])
const fBytes = (field: number, buf: Buffer) => Buffer.concat([tag(field, 2), varint(buf.length), buf])
const fStr = (field: number, s: string) => fBytes(field, Buffer.from(s, 'utf8'))
const fTimestamp = (ms: number) => Buffer.concat([fVarint(1, Math.floor(ms / 1000))])

function encodeGenMeta({
  stepIndices = [0],
  responseModel = 'gemini-4-neon',
  displayName = 'Gemini Neon (High)',
  input = 1000,
  output = 200,
  cacheRead = 500,
  cacheWrite = 0,
  cascadeId = 'conv-1',
  startTs = NOW - HOUR
} = {}): Buffer {
  const usageMsg = Buffer.concat([
    fVarint(1, 1),
    input ? fVarint(2, input) : Buffer.alloc(0),
    output ? fVarint(3, output) : Buffer.alloc(0),
    cacheWrite ? fVarint(4, cacheWrite) : Buffer.alloc(0),
    cacheRead ? fVarint(5, cacheRead) : Buffer.alloc(0)
  ])
  const chatMsg = Buffer.concat([
    fBytes(4, usageMsg),
    startTs != null ? fBytes(9, fBytes(4, fTimestamp(startTs))) : Buffer.alloc(0),
    responseModel ? fStr(19, responseModel) : Buffer.alloc(0),
    cascadeId ? fBytes(20, Buffer.concat([fStr(1, 'cascade_id'), fStr(2, cascadeId)])) : Buffer.alloc(0),
    displayName ? fStr(21, displayName) : Buffer.alloc(0)
  ])
  return Buffer.concat([
    fBytes(2, Buffer.concat(stepIndices.map(varint))),
    fStr(4, 'exec-1'),
    fBytes(1, chatMsg)
  ])
}

const fresh = (u: number[]) => (u?.[0] || 0) + (u?.[1] || 0) + (u?.[3] || 0)
const sum4 = (arr: number[][]) => arr.reduce((a, u) => [a[0] + u[0], a[1] + u[1], a[2] + u[2], a[3] + u[3]], [0, 0, 0, 0])

test('Gemini model naming uses model ID first, merges changing display names & Helium aliases, splits gemini-flash-worker-agy by display name, and routes Orchestrator as native Gemini', () => {
  // Same model id -> always one canonical name regardless of display name changes.
  assert.equal(formatAgyModel('gemini-4-neon', 'Gemini 4 Neon (High)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('gemini-4-neon', 'Gemini Neon (High)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('gemini-4-neon', 'Gemini 4 Neon (XHigh)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('gemini-4-neon', ''), 'Gemini 4 Neon')

  assert.equal(formatAgyModel('gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)'), 'Gemini 4 Hydrogen')
  assert.equal(formatAgyModel('gemini-4-hydrogen', 'Gemini Hydrogen (Medium)'), 'Gemini 4 Hydrogen')
  assert.equal(formatAgyModel('gemini-4-hydrogen-tiered-high', 'Gemini Hydrogen (High)'), 'Gemini 4 Hydrogen')
  assert.equal(formatAgyModel('gemini-4-hydrogen-tiered-high', 'Gemini 4 Hydrogen (High)'), 'Gemini 4 Hydrogen')

  // Helium: gemini-4-helium (with "Gemini Helium (High)/(Medium)") and gemini-helium CLI name -> one "Gemini 4 Helium" line.
  assert.equal(formatAgyModel('gemini-4-helium', 'Gemini Helium (High)'), 'Gemini 4 Helium')
  assert.equal(formatAgyModel('gemini-4-helium', 'Gemini Helium (Medium)'), 'Gemini 4 Helium')
  assert.equal(formatAgyModel('gemini-4-helium', 'Gemini Helium (Low)'), 'Gemini 4 Helium')
  assert.equal(formatAgyModel('gemini-helium', 'Gemini Helium (Medium)'), 'Gemini 4 Helium')
  assert.equal(formatAgyModel('gemini-helium', ''), 'Gemini 4 Helium')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-helium'), 'Gemini 4 Helium')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-4-helium'), 'Gemini 4 Helium')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'google-ai-plan/gemini-4-neon'), 'Gemini 4 Neon')

  // Generation number only when present in id (or known Gemini 4 codename).
  assert.equal(formatAgyModel('gemini-3.5-flash-lite', ''), 'Gemini 3.5 Flash Lite')
  assert.equal(formatAgyModel('gemini-flash-lite-latest', ''), 'Gemini Flash Lite Latest')

  // Generic worker id gemini-flash-worker-agy cannot identify the model by id alone -> split by display name.
  const fwHydro = decodeGenMetadata(encodeGenMeta({ responseModel: 'gemini-flash-worker-agy', displayName: 'Gemini 4 Hydrogen (Orchestrator)' }))!
  const fwHelium = decodeGenMetadata(encodeGenMeta({ responseModel: 'gemini-flash-worker-agy', displayName: 'Gemini Helium (Orchestrator)' }))!
  assert.equal(fwHydro.model, 'Gemini 4 Hydrogen (Orchestrator)')
  assert.equal(fwHelium.model, 'Gemini 4 Helium (Orchestrator)')
  assert.notEqual(fwHydro.model, fwHelium.model)
  assert.ok(!fwHydro.model.endsWith(GEMINI_PLAN_SUFFIX))
  assert.ok(!fwHelium.model.endsWith(GEMINI_PLAN_SUFFIX))

  // Orchestrator (Neon) has id gemini-pro-orchestrator-neon -> native Gemini model (NOT @gemini-plan / Included models), distinct from Gemini 4 Neon, no fabricated "4".
  const orch = decodeGenMetadata(encodeGenMeta({ responseModel: 'gemini-pro-orchestrator-neon', displayName: 'Orchestrator (Neon)' }))!
  assert.equal(orch.model, 'Gemini Orchestrator (Neon)')
  assert.equal(orch.provider, 'antigravity')
  assert.ok(!orch.model.endsWith(GEMINI_PLAN_SUFFIX), 'Orchestrator must not be routed to @gemini-plan')
  assert.notEqual(orch.model, 'Gemini 4 Neon', 'Orchestrator keeps a distinct name from regular Gemini 4 Neon')
  assert.equal(inferModelFamily(orch.model), 'gemini')
  assert.equal(agyRouteModel('Orchestrator (Neon)'), 'Gemini Orchestrator (Neon)')

  // Display name fallback when responseModel is empty.
  assert.equal(formatAgyModel('', 'Gemini Neon (High)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('', 'Gemini Helium (Medium)'), 'Gemini 4 Helium')
  assert.equal(formatAgyModel('', 'Orchestrator (Neon)'), 'Gemini Orchestrator (Neon)')

  // True 3p models on Antigravity still route to @gemini-plan.
  const cl = decodeGenMetadata(encodeGenMeta({ responseModel: 'claude-opus-5-5-high', displayName: 'Claude Opus 5.5 (High)' }))!
  assert.equal(cl.model, 'claude-opus-5-5@gemini-plan')
  assert.equal(openCodeRouteModel('google-ai-plan', 'gemini-4-neon'), 'Gemini 4 Neon')
})

test('Legacy usage:v1 cache merges old Gemini names & Orchestrator without double-counting, and merges with OpenCode google-ai-plan/gemini-4-neon and Helium', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const dir = mkdtempSync(join(tmpdir(), 'bc-gem-cache-'))
  try {
    const orcaDir = join(dir, 'orca')
    const agyDir = join(orcaDir, 'agy-sessions', 's1', 'conversations')
    const ocDb = join(dir, 'opencode.db')
    mkdirSync(agyDir, { recursive: true })

    // Create real Antigravity DB with mixed old/new display names, Helium, gemini-flash-worker-agy, and Orchestrator.
    const agyDbPath = join(agyDir, 'conv-mix.db')
    const adb = new DatabaseSync(agyDbPath)
    adb.exec(`
      CREATE TABLE trajectory_meta (trajectory_id TEXT PRIMARY KEY, cascade_id TEXT);
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER DEFAULT 0);
    `)
    adb.prepare('INSERT INTO trajectory_meta VALUES (?, ?)').run('t1', 'conv-mix')
    adb.prepare('INSERT INTO trajectory_metadata_blob VALUES (?, ?)').run('main', Buffer.concat([
      fBytes(1, fStr(1, 'file:///Users/sam/.orca/bots/harbor-helper')),
      fBytes(2, fTimestamp(NOW - 2 * HOUR))
    ]))
    const insGen = adb.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)')
    insGen.run(0, encodeGenMeta({ responseModel: 'gemini-4-neon', displayName: 'Gemini 4 Neon (High)', input: 1000, output: 100, startTs: NOW - 2 * DAY }))
    insGen.run(1, encodeGenMeta({ responseModel: 'gemini-4-neon', displayName: 'Gemini Neon (High)', input: 2000, output: 200, startTs: NOW - 2 * HOUR }))
    insGen.run(2, encodeGenMeta({ responseModel: 'gemini-4-hydrogen-tiered-high', displayName: 'Gemini Hydrogen (High)', input: 500, output: 50, startTs: NOW - 3 * HOUR }))
    insGen.run(3, encodeGenMeta({ responseModel: 'gemini-4-helium', displayName: 'Gemini Helium (High)', input: 300, output: 30, startTs: NOW - HOUR }))
    insGen.run(4, encodeGenMeta({ responseModel: 'gemini-helium', displayName: 'Gemini Helium (Medium)', input: 400, output: 40, startTs: NOW - HOUR }))
    insGen.run(5, encodeGenMeta({ responseModel: 'gemini-pro-orchestrator-neon', displayName: 'Orchestrator (Neon)', input: 1500, output: 150, startTs: NOW - 2 * DAY }))
    insGen.run(6, encodeGenMeta({ responseModel: 'gemini-flash-worker-agy', displayName: 'Gemini 4 Hydrogen (Orchestrator)', input: 600, output: 60, startTs: NOW - 2 * DAY }))
    insGen.run(7, encodeGenMeta({ responseModel: 'gemini-flash-worker-agy', displayName: 'Gemini Helium (Orchestrator)', input: 700, output: 70, startTs: NOW - 2 * DAY }))
    adb.close()

    // Create OpenCode DB with google-ai-plan/gemini-4-neon and gemini-helium.
    const odb = new DatabaseSync(ocDb)
    odb.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
    `)
    odb.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_oc1', '/Users/sam/.orca/bots/harbor-helper')
    const insOc = odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    insOc.run('m1', 'ses_oc1', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'google-ai-plan', modelID: 'google-ai-plan/gemini-4-neon' },
      tokens: { input: 800, output: 80, reasoning: 0, cache: { read: 0, write: 0 } }
    }))
    insOc.run('m2', 'ses_oc1', 'assistant', NOW - HOUR, NOW - HOUR, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'gemini-helium' },
      tokens: { input: 200, output: 20, reasoning: 0, cache: { read: 0, write: 0 } }
    }))
    odb.close()

    const ctx = { ready: true, botOfHome: (s: string) => s === 'harbor-helper' ? 'HELPER' : null }
    const open = await defaultOpen()

    // Part A: Pure legacy cache (no disk rescan yet) with old split names across 7 days.
    const t7a = Math.floor((NOW - 3 * DAY) / MINUTE) * MINUTE
    const t24a = Math.floor((NOW - 2 * HOUR) / MINUTE) * MINUTE
    const legacyState = {
      v: 2,
      opencodeSig: 'old',
      opencodeSchema: 3,
      files: {
        '/fake/agy-1.db': {
          kind: 'antigravity', schema: 3, sig: 's1', mt: NOW - HOUR, session: 'agy-1', cwd: '/Users/sam/.orca/bots/harbor-helper',
          providers: {
            'Gemini 4 Neon': 'antigravity',
            'Gemini Neon': 'antigravity',
            'Gemini 4 Hydrogen': 'antigravity',
            'Gemini Hydrogen': 'antigravity',
            'Gemini Helium': 'antigravity',
            'Gemini Helium (Orchestrator)': 'antigravity',
            'Gemini 4 Hydrogen (Orchestrator)': 'antigravity',
            'Orchestrator (Neon)@gemini-plan': 'antigravity',
            'claude-opus-5-5@gemini-plan': 'antigravity'
          },
          h: {
            [t7a]: {
              'Gemini 4 Neon': [5000, 500, 100, 0],
              'Gemini 4 Hydrogen': [1000, 100, 0, 0],
              'Orchestrator (Neon)@gemini-plan': [3000, 300, 0, 0],
              'Gemini 4 Hydrogen (Orchestrator)': [1200, 120, 0, 0],
              'Gemini Helium (Orchestrator)': [1400, 140, 0, 0],
              'claude-opus-5-5@gemini-plan': [900, 90, 0, 0]
            },
            [t24a]: {
              'Gemini Neon': [4000, 400, 200, 0],
              'Gemini 4 Neon': [500, 50, 0, 0],
              'Gemini Hydrogen': [2000, 200, 0, 0],
              'Gemini Helium': [600, 60, 0, 0]
            }
          }
        }
      }
    }
    const store: Record<string, any> = {}
    const storageStub = {
      async get(k: string) { return store[k] ?? null },
      async set(k: string, v: any) { store[k] = structuredClone(v) },
      async keys() { return Object.keys(store) },
      async delete(k: string) { delete store[k] }
    }
    await saveUsageCache(storageStub, legacyState, { now: NOW })
    const loaded = await loadUsageCache(storageStub)

    const uCache = createUsage({ roots: { orca: join(dir, 'empty'), claude: [], codex: [], antigravity: [], bots: '', opencode: '' }, clock: () => NOW, readLimits: () => ({}) })
    uCache.load(loaded!.state)
    const aggCache = uCache.aggregate(ctx)
    const cacheByModel = Object.fromEntries(aggCache.models.map((m: any) => [m.id, { week: fresh(sum4(m.days)), today: fresh(sum4(m.hours)), provider: m.provider }]))

    // Legacy split names are merged cleanly; grand totals are exact (24h: 7810, 7d: 21560).
    assert.equal(fresh(aggCache.totals.today), 7810)
    assert.equal(fresh(aggCache.totals.week), 21560)
    assert.equal(cacheByModel['Gemini Neon'], undefined)
    assert.equal(cacheByModel['Gemini Hydrogen'], undefined)
    assert.equal(cacheByModel['Gemini Helium'], undefined)
    assert.equal(cacheByModel['Orchestrator (Neon)@gemini-plan'], undefined)
    assert.deepEqual(cacheByModel['Gemini 4 Neon'], { week: 10450, today: 4950, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['Gemini 4 Hydrogen'], { week: 3300, today: 2200, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['Gemini 4 Helium'], { week: 660, today: 660, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['Gemini Orchestrator (Neon)'], { week: 3300, today: 0, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['Gemini 4 Hydrogen (Orchestrator)'], { week: 1320, today: 0, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['Gemini 4 Helium (Orchestrator)'], { week: 1540, today: 0, provider: 'antigravity' })
    assert.deepEqual(cacheByModel['claude-opus-5-5@gemini-plan'], { week: 990, today: 0, provider: 'antigravity' })
    // Per-agent models match the exact same merged names and sums.
    assert.equal(fresh(aggCache.agents[0].models['Gemini 4 Neon'].week), 10450)
    assert.equal(aggCache.agents[0].models['Gemini Neon'], undefined)

    // Part B: Disk scan of Antigravity DB + OpenCode DB (even after loading stale schema:3 cache for same DB).
    const uDisk = createUsage({
      roots: { orca: orcaDir, claude: [], codex: [], antigravity: [], bots: '', opencode: ocDb },
      clock: () => NOW, open, readLimits: () => ({})
    })
    await uDisk.scan()
    const aggDisk = uDisk.aggregate(ctx)
    const diskByModel = Object.fromEntries(aggDisk.models.map((m: any) => [m.id, { week: fresh(sum4(m.days)), today: fresh(sum4(m.hours)), provider: m.provider }]))
    // Gemini 4 Neon = agy(1100 + 2200) + opencode(880) = 4180 (7d), 3080 (24h).
    assert.deepEqual(diskByModel['Gemini 4 Neon'], { week: 4180, today: 3080, provider: 'antigravity' })
    // Gemini 4 Helium = agy(330 + 440) + opencode(220) = 990 (7d & 24h).
    assert.deepEqual(diskByModel['Gemini 4 Helium'], { week: 990, today: 990, provider: 'antigravity' })
    assert.deepEqual(diskByModel['Gemini 4 Hydrogen'], { week: 550, today: 550, provider: 'antigravity' })
    assert.deepEqual(diskByModel['Gemini Orchestrator (Neon)'], { week: 1650, today: 0, provider: 'antigravity' })
    assert.deepEqual(diskByModel['Gemini 4 Hydrogen (Orchestrator)'], { week: 660, today: 0, provider: 'antigravity' })
    assert.deepEqual(diskByModel['Gemini 4 Helium (Orchestrator)'], { week: 770, today: 0, provider: 'antigravity' })
    // Total: 4180 + 990 + 550 + 1650 + 660 + 770 = 8800 (7d), 3080 + 990 + 550 = 4620 (24h).
    assert.equal(fresh(aggDisk.totals.week), 8800)
    assert.equal(fresh(aggDisk.totals.today), 4620)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('The Gemini plan name is left out when blank and leaves remaining-usage.json unchanged; there is none without asking agy for it', async () => {
  const roots = { orca: '/nonexistent', claude: [], codex: [], antigravity: [], bots: '', opencode: '' }
  let planVal = ''
  const u = createUsage({ roots, clock: () => NOW, readLimits: () => ({}), geminiPlan: () => planVal })

  const aggEmpty = u.aggregate({})
  assert.equal(aggEmpty.plans.antigravity, undefined, 'no name omits plans.antigravity')

  planVal = 'Plus'
  const aggPlus = u.aggregate({})
  assert.equal(aggPlus.plans.antigravity, 'Plus')

  // remaining-usage.json path and JSON structure are byte-for-byte identical regardless of the name.
  assert.ok(REMAINING_USAGE_FILE.endsWith('/.config/bot-control/remaining-usage.json'))
  const remWithout = buildRemainingUsage(aggEmpty, { now: NOW, version: '0.10.4' })
  const remWith = buildRemainingUsage(aggPlus, { now: NOW, version: '0.10.4' })
  assert.deepEqual(remWith, remWithout, 'the name does not alter remaining-usage.json shape or values')

  // createUsageRunner puts the name read from agy into its output.
  const make = (askGemini: string) => createUsageRunner({
    storage: { async get() { return null }, async set() {} },
    rules: () => ({ askGemini }) as any,
    accounts: { refresh: async () => true, view: () => ({ limits: [] }), agyLimits: () => [], agyKey: 'k' },
    agyPlan: { refresh: async () => false, name: (key: string) => key === 'k' ? planVal : '' },
    createUsageImpl: async (opts: any) => createUsage({ roots, clock: () => NOW, readLimits: () => ({}), ...opts }),
    writeRemaining: () => {},
    log: () => {}
  })
  planVal = 'Plus'
  assert.equal((await make('limits and plan').scan()).plans.antigravity, 'Plus')
  for (const ask of ['limits', 'no']) assert.equal((await make(ask).scan()).plans.antigravity, undefined)
})

test('Gemini limits turned off are gone at the next read and turned on again they are asked for at once, also when a read was under way', async () => {
  const roots = { orca: '/nonexistent', claude: [], codex: [], antigravity: [], bots: '', opencode: '' }
  for (const how of ['limits', 'full']) {
    let now = NOW, ask = 'limits', calls = 0, hold: any = null; const told: number[] = []
    const r = createUsageRunner({ how, storage: { async get() { return null }, async set() {} }, clock: () => now, rules: () => ({ askGemini: ask }) as any, writeRemaining: () => {}, log: () => {},
      accounts: { refresh: async () => true, view: () => ({ limits: [] }), agyLimits: () => [], agyKey: 'k' }, agyPlan: { refresh: async () => false, name: () => '' }, onUpdate: (u: any) => { told.push(u.limits.length) },
      createUsageImpl: async (opts: any) => createUsage({ roots, clock: () => now, readLimits: () => ({}), agyQuotas: async () => { calls++; await hold; return [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 9, left: 91, resetsAt: now + HOUR, at: now }] }, ...opts }) } as any)
    const bars = async () => (await r.again()).limits.length
    assert.deepEqual([await bars(), calls], [1, 1], how); now += 5000; assert.deepEqual([await bars(), calls], [1, 1], 'not asked again within five minutes')
    ask = 'no'; now += 5000; assert.deepEqual([await bars(), calls], [0, 1], how + ': off')
    ask = 'limits'; now += 5000; assert.deepEqual([await bars(), calls], [1, 2], how + ': on again')
    // Pressed Off while agy is being asked: its answer is not shown.
    now += 301000; let go: any; hold = new Promise(ok => { go = ok }); const under = r.scan(); await new Promise(ok => setTimeout(ok, 20)); assert.equal(calls, 3); ask = 'no'; const next = bars(); go(); hold = null
    assert.equal((await under).limits.length, 0, how); assert.equal(await next, 0); assert.deepEqual(told.slice(-2), [0, 0], 'the panel is told of both')
  }
})

test('Rendered Usage UI at 1200px and 340px shows merged Gemini names, native Orchestrator, matching colors/tooltips/aria-labels, and safe escaped geminiPlan', skipBrowser, async () => {
  const dir = tempDir('bc-gem-ui-')
  try {
    const html = readFileSync(new URL('./panel.html', import.meta.url), 'utf8')
    for (const [, f] of html.matchAll(/src=\"\.\/([\w-]+\.js)\"/g)) writeFileSync(join(dir, f), readFileSync(new URL('./' + f, import.meta.url), 'utf8'))
    if (existsSync(new URL('./assets', import.meta.url))) cpSync(new URL('./assets', import.meta.url), join(dir, 'assets'), { recursive: true })

    const z4 = () => [0, 0, 0, 0]
    const mkDays = (n: number) => Array.from({ length: 7 }, (_, i) => i === 6 ? [n, 0, 0, 0] : z4())
    const mkHours = (n: number) => Array.from({ length: 24 }, (_, i) => i === 23 ? [n, 0, 0, 0] : z4())
    const limits = [
      { provider: 'claude', window: 'weekly', minutes: 10080, used: 18, left: 82, resetsAt: NOW + DAY, at: NOW - 60000, stale: false },
      { provider: 'codex', window: 'session', minutes: 300, used: 0, left: 100, resetsAt: NOW + HOUR, at: NOW - 60000, stale: false },
      { provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 9, left: 91, resetsAt: NOW + HOUR, at: NOW - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: 'gemini-weekly', minutes: 10080, used: 17, left: 83, resetsAt: NOW + DAY, at: NOW - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: '3p-5h', minutes: 300, used: 0, left: 100, resetsAt: null, notStarted: true, at: NOW - 60000, stale: false, source: 'agy' }
    ]
    const baseUsage = {
      v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * HOUR, from7d: NOW - 7 * DAY,
      today: NOW - DAY, day0: NOW - 7 * DAY, hourNow: 23,
      models: [
        { id: 'claude-opus-5-5', provider: 'claude', hours: mkHours(50000), days: mkDays(50000) },
        { id: 'Gemini 4 Neon', provider: 'antigravity', hours: mkHours(40000), days: mkDays(40000) },
        { id: 'Gemini Neon', provider: 'antigravity', hours: mkHours(10000), days: mkDays(10000) },
        { id: 'Orchestrator (Neon)@gemini-plan', provider: 'antigravity', hours: mkHours(30000), days: mkDays(30000) },
        { id: 'Gemini 4 Hydrogen (Orchestrator)', provider: 'antigravity', hours: mkHours(20000), days: mkDays(20000) },
        { id: 'Gemini Helium (Orchestrator)', provider: 'antigravity', hours: mkHours(15000), days: mkDays(15000) },
        { id: 'Gemini Hydrogen', provider: 'antigravity', hours: mkHours(8000), days: mkDays(8000) },
        { id: 'Gemini 4 Hydrogen', provider: 'antigravity', hours: mkHours(2000), days: mkDays(2000) },
        { id: 'Gemini Helium', provider: 'antigravity', hours: mkHours(5000), days: mkDays(5000) },
        { id: 'claude-opus-5-5@gemini-plan', provider: 'antigravity', hours: mkHours(3000), days: mkDays(3000) }
      ],
      agents: [{
        bot: 'HELPER', today: [183000, 0, 0, 0], week: [183000, 0, 0, 0], chat: 183000, worker: 0,
        models: {
          'claude-opus-5-5': { today: [50000, 0, 0, 0], week: [50000, 0, 0, 0] },
          'Gemini 4 Neon': { today: [40000, 0, 0, 0], week: [40000, 0, 0, 0] },
          'Gemini Neon': { today: [10000, 0, 0, 0], week: [10000, 0, 0, 0] },
          'Orchestrator (Neon)@gemini-plan': { today: [30000, 0, 0, 0], week: [30000, 0, 0, 0] },
          'Gemini 4 Hydrogen (Orchestrator)': { today: [20000, 0, 0, 0], week: [20000, 0, 0, 0] },
          'Gemini Helium (Orchestrator)': { today: [15000, 0, 0, 0], week: [15000, 0, 0, 0] },
          'Gemini Hydrogen': { today: [8000, 0, 0, 0], week: [8000, 0, 0, 0] },
          'Gemini 4 Hydrogen': { today: [2000, 0, 0, 0], week: [2000, 0, 0, 0] },
          'Gemini Helium': { today: [5000, 0, 0, 0], week: [5000, 0, 0, 0] },
          'claude-opus-5-5@gemini-plan': { today: [3000, 0, 0, 0], week: [3000, 0, 0, 0] }
        }
      }],
      totals: { today: [183000, 0, 0, 0], week: [183000, 0, 0, 0] },
      limits,
      plans: { claude: 'Pro', codex: 'Go', antigravity: 'Plus' },
      credit: null
    }
    const usageEmptyPlan = { ...baseUsage, plans: { claude: 'Pro', codex: 'Go' } }
    const xssPlan = '<img src=x onerror=window.__xss=1>Plus "Plan" & ' + 'Z'.repeat(60)
    const usageXssPlan = { ...baseUsage, plans: { claude: 'Pro', codex: 'Go', antigravity: xssPlan } }

    const snap = {
      at: NOW, bots: ['HELPER'], icons: { HELPER: 'wrench' },
      flows: [], relations: [], items: [], workers: [], unlinked: [], home: {}, warnings: [], panes: []
    }
    writeFileSync(join(dir, 'panel.html'),
      html.replace('<script src="./state.js"></script>', '<script src="./stub.js"></script><script src="./state.js"></script>')
        .replace('<script src="./panel-hover.js"></script>', '<script src="./panel-hover.js"></script><script src="./probe.js"></script>'))
    writeFileSync(join(dir, 'stub.js'), `
      const __D=Date,__NOW=${NOW};
      function __F(...a){return new.target?new __D(...(a.length?a:[__NOW])):new __D(__NOW).toString()}
      Object.setPrototypeOf(__F,__D);__F.prototype=__D.prototype;__F.now=()=>__NOW;window.Date=__F;
      const __q=new URLSearchParams(location.search),__n=__q.get('name');
      document.documentElement.classList.add('dark');
      try{localStorage.clear()}catch{}
      const U={ultra:${JSON.stringify(baseUsage)},empty:${JSON.stringify(usageEmptyPlan)},xss:${JSON.stringify(usageXssPlan)}};
      window.orca={
        on(){},
        storage:{async get(k){return k==='uiState'?{v:2,at:__NOW-1000,tab:'map',filter:'open',usage:{range:'7d'}}:null},async set(){}},
        plugin:{
          on(){},
          async request(n){
            if(n==='snapshot')return ${JSON.stringify({ ...snap, source: { name: 'test', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.4' })};
            if(n==='status')return {source:{name:'test',origin:'local'},lastError:'',version:'0.10.4'};
            if(n==='messages')return {changed:false};
            if(n==='usage')return __n.startsWith('empty')?U.empty:__n.startsWith('xss')?U.xss:U.ultra;
            return {};
          }
        },
        shell:{async openExternal(){return {opened:true}}}
      };
    `)
    writeFileSync(join(dir, 'probe.js'), `
      (async()=>{
        const wait=ms=>new Promise(r=>setTimeout(r,ms));
        const __n=new URLSearchParams(location.search).get('name');
        for(let i=0;i<80&&!document.querySelector('#usage .u-leg-row');i++)await wait(40);
        const gemCard=document.querySelector('#usage .u-prov[data-p="gemini"]');
        const claudeCard=document.querySelector('#usage .u-prov[data-p="claude"]');
        const gemPlanEl=gemCard?.querySelector('.u-prov-plan');
        const claudePlanEl=claudeCard?.querySelector('.u-prov-plan');
        const allocRows=[...(gemCard?.querySelectorAll('.u-alloc-row')||[])].map(el=>({
          n:el.querySelector('.u-alloc-n')?.textContent?.trim(),
          v:el.querySelector('.u-alloc-v')?.textContent?.trim(),
          tip:el.title
        }));
        const gemLeg=[...(document.querySelectorAll('#usage .u-leg-col[data-prov="gemini"] .u-leg-row')||[])].map(el=>({
          n:el.querySelector('.u-leg-n')?.textContent?.trim(),
          v:el.querySelector('.u-leg-v')?.textContent?.trim(),
          color:getComputedStyle(el.querySelector('.u-leg-sw')).backgroundColor,
          stripes:getComputedStyle(el.querySelector('.u-leg-sw')).backgroundImage,
          tip:el.title
        }));
        const barTitles=[...document.querySelectorAll('#usage svg rect.b title')].map(el=>el.textContent);
        const barFills=[...document.querySelectorAll('#usage svg rect.b')].map(el=>({
          title:el.querySelector('title')?.textContent||'',
          color:getComputedStyle(el).fill
        }));
        const blues={};
        for(const th of ['light','dark']){const was=document.documentElement.dataset.theme;document.documentElement.dataset.theme=th;
          blues[th]=[...document.querySelectorAll('#usage .u-leg-col[data-prov="gemini"] .u-leg-row')].filter(el=>/^Gemini/.test(el.querySelector('.u-leg-n').textContent)).map(el=>{const c=getComputedStyle(el.querySelector('.u-leg-sw'));
            return [el.querySelector('.u-leg-n').textContent.trim(),c.backgroundImage==='none'?c.backgroundColor:c.backgroundImage]});
          blues[th].push(['bg',getComputedStyle(document.body).backgroundColor]);
          if(was===undefined)delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=was}
        const patterns=[...document.querySelectorAll('#usage svg pattern')].map(p=>p.id);
        const opsRow=document.querySelector('#usage .u-ag');
        const opsSegColors=[...(opsRow?.querySelectorAll('.u-bar i')||[])].map(el=>getComputedStyle(el).backgroundColor);
        parent.postMessage(JSON.stringify({
          name:__n,
          xssFired:!!window.__xss,
          gemHeader:gemCard?.querySelector('.u-prov-h')?.textContent?.trim()||'',
          gemPlanText:gemPlanEl?.textContent??null,
          gemPlanFont:gemPlanEl?getComputedStyle(gemPlanEl).fontSize:null,
          claudePlanFont:claudePlanEl?getComputedStyle(claudePlanEl).fontSize:null,
          gemPlanImgs:gemCard?.querySelectorAll('.u-prov-h img').length||0,
          allocRows,
          gemLeg,
          blues,
          patterns,
          barTitles,
          barFills,
          opsTip:opsRow?.title||'',
          opsAria:opsRow?.getAttribute('aria-label')||'',
          opsSegColors,
          pageOverflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth)
        }),'*');
      })();
    `)
    const frames: [string, number, number][] = [
      ['plus-1200', 1200, 1100],
      ['plus-340', 340, 1800],
      ['empty-1200', 1200, 1100],
      ['xss-1200', 1200, 1100]
    ]
    writeFileSync(join(dir, 'host.html'),
      '<!doctype html><body style="margin:0;display:flex;flex-wrap:wrap;align-items:flex-start"><script>const got={},want=' + frames.length + ';' +
      'addEventListener("message",e=>{const d=JSON.parse(e.data);got[d.name]=d;if(Object.keys(got).length===want){const p=document.createElement("pre");p.id="result";p.textContent=JSON.stringify(got);document.body.append(p)}});</script>' +
      frames.map(([name, w, h]) => `<iframe src="panel.html?name=${name}" style="border:0;width:${w}px;height:${h}px"></iframe>`).join('') + '</body>')

    const got = await new Promise<any>((resolve, reject) => {
      execChrome([
        '--headless=new', '--disable-gpu', '--user-data-dir=' + join(dir, 'profile'),
        '--allow-file-access-from-files', '--virtual-time-budget=15000',
        '--window-size=2800,3200', '--dump-dom', 'file://' + join(dir, 'host.html')
      ], { timeout: 90000, maxBuffer: 1 << 25 }, (err, stdout) => {
        const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(stdout)
        if (!m) return reject(err || Error('no probe result'))
        resolve(JSON.parse(m[1].replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')))
      })
    })

    for (const k of ['plus-1200', 'plus-340']) {
      const v = got[k]
      assert.equal(v.gemHeader, 'Gemini · Plus', k + ': Gemini header displays Plus plan')
      assert.equal(v.gemPlanText, 'Plus', k)
      assert.equal(v.gemPlanFont, v.claudePlanFont, k + ': Gemini plan styled identically to Claude plan')
      assert.equal(v.pageOverflow, 0, k + ': no horizontal overflow')

      // Included models has ONLY true 3p model (Opus 5.5), NEVER Orchestrator (Neon)!
      assert.deepEqual(v.allocRows.map((r: any) => [r.n, r.v]), [['Opus 5.5', '3K']], k + ': Included models excludes Orchestrator')

      // Gemini legend has merged single lines with exact totals.
      assert.deepEqual(v.gemLeg.map((r: any) => [r.n, r.v]), [
        ['Gemini 4 Neon', '50K'],
        ['Gemini Orchestrator (Neon)', '30K'],
        ['Gemini 4 Hydrogen (Orchestrator)', '20K'],
        ['Gemini 4 Helium (Orchestrator)', '15K'],
        ['Gemini 4 Hydrogen', '10K'],
        ['Gemini 4 Helium', '5K'],
        ['Opus 5.5 via Gemini plan', '3K']
      ], k + ': Gemini legend merged cleanly')

      // Chart bar colors, legend swatches, tooltips, and per-bot bar/tooltip/aria-label all use the same canonical names & colors.
      const legNeon = v.gemLeg.find((r: any) => r.n === 'Gemini 4 Neon')
      const barNeon = v.barFills.find((b: any) => b.title.includes('Gemini 4 Neon: 50K'))
      assert.ok(barNeon, k + ': chart bar tooltip has merged Gemini 4 Neon 50K')
      assert.equal(barNeon.color, legNeon.color, k + ': chart bar color matches legend swatch for Gemini 4 Neon')
      assert.ok(v.opsSegColors.includes(legNeon.color), k + ': per-bot bar uses exact same color for Gemini 4 Neon')
      assert.ok(v.opsTip.includes('Gemini 4 Neon 50K') && !v.opsTip.includes('Gemini Neon 10K'), k + ': per-bot tooltip uses canonical merged name: ' + v.opsTip)
      assert.ok(v.opsTip.includes('Gemini Orchestrator (Neon) 30K') && !v.opsTip.includes('Orchestrator (Neon) via Gemini plan'), k + ': per-bot tooltip uses native Orchestrator name')
      assert.ok(v.opsTip.includes('Gemini 4 Helium 5K') && v.opsTip.includes('Gemini 4 Helium (Orchestrator) 15K'), k + ': per-bot tooltip has Helium & Helium Orchestrator')
      assert.ok(v.opsAria.includes('Gemini 4 Neon 50K') && v.opsAria.includes('Gemini Orchestrator (Neon) 30K'), k + ': screen reader aria-label has canonical names: ' + v.opsAria)
    }

    // 0.10.4: Neon, Hydrogen and Helium are three blues told apart in both themes (OKLab distance x100 of 15 or more,
    // 3:1 on the page); an Orchestrator wears its model's blue in stripes, in the legend, the chart and the bot's bar.
    const rgbOf = (c: string) => /rgb\((\d+), (\d+), (\d+)\)/.exec(c)!.slice(1).map(x => { const v = +x / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 })
    const labOf = ([r, g, b]: number[]) => {
      const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
      return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]
    }
    const lum = ([r, g, b]: number[]) => .2126 * r + .7152 * g + .0722 * b
    for (const th of ['light', 'dark']) {
      const c = Object.fromEntries(got['plus-1200'].blues[th]) as Record<string, string>
      const names = ['Gemini 4 Neon', 'Gemini 4 Hydrogen', 'Gemini 4 Helium'], bg = lum(rgbOf(c.bg))
      names.forEach((n, i) => {
        const y = lum(rgbOf(c[n]))
        assert.ok((Math.max(y, bg) + .05) / (Math.min(y, bg) + .05) >= 3, `${th} ${n} contrast`)
        for (const o of names.slice(i + 1)) {
          const a = labOf(rgbOf(c[n])), b = labOf(rgbOf(c[o])), d = 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
          assert.ok(d >= 15, `${th} ${n} and ${o}: ${d.toFixed(1)}`)
        }
      })
      for (const [o, n] of [['Gemini Orchestrator (Neon)', names[0]], ['Gemini 4 Hydrogen (Orchestrator)', names[1]], ['Gemini 4 Helium (Orchestrator)', names[2]]])
        assert.ok(c[o].startsWith('repeating-linear-gradient') && c[o].includes(c[n]), `${th} ${o}: stripes of ${n}: ${c[o]}`)
    }
    const heOrch = got['plus-1200'].barFills.find((b: any) => b.title.includes('Gemini 4 Helium (Orchestrator)'))
    assert.match(heOrch.color, /url\("?#u-st-helium"?\)/)
    assert.deepEqual(got['plus-1200'].patterns, ['u-st-gemini', 'u-st-hydrogen', 'u-st-helium'])

    // Empty geminiPlan hides plan label cleanly.
    assert.equal(got['empty-1200'].gemHeader, 'Gemini')
    assert.equal(got['empty-1200'].gemPlanText, null)

    // XSS payload & overlong plan are HTML-escaped and truncated.
    assert.equal(got['xss-1200'].xssFired, false)
    assert.equal(got['xss-1200'].gemPlanImgs, 0)
    assert.ok(got['xss-1200'].gemPlanText.startsWith('<img src=x onerror='), 'HTML tags rendered as literal text')
    assert.ok(got['xss-1200'].gemPlanText.length <= 40, 'overlong plan truncated to <= 40 chars: ' + got['xss-1200'].gemPlanText.length)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
