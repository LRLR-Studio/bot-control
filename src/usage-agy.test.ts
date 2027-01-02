// Antigravity (Gemini) protobuf wire decoding and SQLite conversation DB reader tests.
import { assert, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AGY_QUOTA_TTL, agyModelProvider, agyRouteModel, antigravityDbs, dbSig, decodeGenMetadata, decodeStepTimestamp,
  decodeTimestamp, decodeTrajectoryMeta, formatAgyModel, GEMINI_PLAN_SUFFIX, inferModelFamily,
  iterFields, parseAgyUsage, readAgyDb, readAgyQuotas, readVarint
} from './usage-agy.mjs'
import { defaultOpen } from './live.mjs'
import { hourStart } from './usage.mjs'

// Minimal protobuf encoder helpers for synthetic test blobs.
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
const fTimestamp = (ms: number) => {
  const sec = Math.floor(ms / 1000), ns = (ms % 1000) * 1e6
  return Buffer.concat([fVarint(1, sec), ns ? fVarint(2, ns) : Buffer.alloc(0)])
}
const fMapEntry = (k: string, v: string) => Buffer.concat([fStr(1, k), fStr(2, v)])

function encodeGenMeta({
  stepIndices = [0, 1],
  packedSteps = true,
  responseModel = 'gemini-4-neon',
  displayName = 'Gemini 4 Neon (High)',
  input = 1000,
  output = 250,
  cacheWrite = 0,
  cacheRead = 5000,
  thinking = 200,
  response = 50,
  cascadeId = 'conv-1',
  rootCascadeId = '',
  lastStepIndex = null as number | null,
  startTs = null as number | null,
  withUsage = true
} = {}): Buffer {
  const usageParts = [
    fVarint(1, 1532),
    input ? fVarint(2, input) : Buffer.alloc(0),
    output ? fVarint(3, output) : Buffer.alloc(0),
    cacheWrite ? fVarint(4, cacheWrite) : Buffer.alloc(0),
    cacheRead ? fVarint(5, cacheRead) : Buffer.alloc(0),
    thinking ? fVarint(9, thinking) : Buffer.alloc(0),
    response ? fVarint(10, response) : Buffer.alloc(0)
  ]
  const usageMsg = Buffer.concat(usageParts)
  const chatParts = [
    fVarint(3, 1532),
    withUsage ? fBytes(4, usageMsg) : Buffer.alloc(0),
    // Duplicate inside retry_infos (#17 -> #2) to prove it is NOT double-counted.
    withUsage ? fBytes(17, fBytes(2, usageMsg)) : Buffer.alloc(0),
    startTs != null ? fBytes(9, fBytes(4, fTimestamp(startTs))) : Buffer.alloc(0),
    responseModel ? fStr(19, responseModel) : Buffer.alloc(0),
    cascadeId ? fBytes(20, fMapEntry('cascade_id', cascadeId)) : Buffer.alloc(0),
    rootCascadeId ? fBytes(20, fMapEntry('root_cascade_id', rootCascadeId)) : Buffer.alloc(0),
    lastStepIndex != null ? fBytes(20, fMapEntry('last_step_index', String(lastStepIndex))) : Buffer.alloc(0),
    displayName ? fStr(21, displayName) : Buffer.alloc(0)
  ]
  const stepField = packedSteps
    ? (stepIndices.length ? fBytes(2, Buffer.concat(stepIndices.map(varint))) : Buffer.alloc(0))
    : Buffer.concat(stepIndices.map(i => fVarint(2, i)))
  return Buffer.concat([
    stepField,
    fStr(4, 'exec-uuid'),
    fBytes(1, Buffer.concat(chatParts))
  ])
}

test('protobuf wire primitives handle varints, fixed32/64, length-delimited, and truncated input safely', () => {
  const b = Buffer.concat([
    fVarint(1, 150),
    Buffer.concat([tag(2, 1), Buffer.alloc(8)]),
    fStr(3, 'hello'),
    Buffer.concat([tag(4, 5), Buffer.alloc(4)])
  ])
  const seen: any[] = []
  iterFields(b, (f, w, v) => seen.push([f, w, w === 0 ? Number(v) : (v as Buffer).length]))
  assert.deepEqual(seen, [[1, 0, 150], [2, 1, 8], [3, 2, 5], [4, 5, 4]])
  // Truncated varint or length does not throw.
  assert.equal(readVarint(Buffer.from([0x80]), 0), null)
  assert.equal(decodeGenMetadata(Buffer.from([0x0a, 0xff, 0x01])), null)
  assert.equal(decodeGenMetadata(Buffer.alloc(0)), null)
})

test('formatAgyModel, inferModelFamily, agyRouteModel and agyModelProvider attribute Antigravity calls by route (Gemini plan)', () => {
  assert.equal(formatAgyModel('gemini-4-neon', 'Gemini 4 Neon (High)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('gemini-4-neon', 'Gemini 4 Neon (XHigh)'), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('gemini-4-hydrogen-tiered-high', 'Gemini 4 Hydrogen (High)'), 'Gemini 4 Hydrogen')
  assert.equal(formatAgyModel('gemini-4-hydrogen-tiered-high', ''), 'Gemini 4 Hydrogen')
  assert.equal(formatAgyModel('gemini-4-neon', ''), 'Gemini 4 Neon')
  assert.equal(formatAgyModel('claude-opus-5-5', 'Claude Opus 5.5 (Thinking)'), 'claude-opus-5-5')
  assert.equal(formatAgyModel('claude-opus-5-5-high', 'Claude Opus 5.5 (High)'), 'claude-opus-5-5')
  assert.equal(formatAgyModel('gpt-oss-120b-medium', 'GPT-OSS 120B (Medium)'), 'GPT-OSS 120B')
  assert.equal(formatAgyModel('', ''), 'Gemini (model not logged)')

  assert.equal(inferModelFamily('Gemini 4 Neon'), 'gemini')
  assert.equal(inferModelFamily('claude-opus-5-5'), 'claude')
  assert.equal(inferModelFamily('GPT-OSS 120B'), 'openai')
  assert.equal(inferModelFamily('deepseek-r1'), null)

  // Route-based attribution: Antigravity runs under the Gemini plan even for Claude/GPT models.
  assert.equal(agyRouteModel('Gemini 4 Neon'), 'Gemini 4 Neon')
  assert.equal(agyRouteModel('claude-opus-5-5'), 'claude-opus-5-5' + GEMINI_PLAN_SUFFIX)
  assert.equal(agyRouteModel('GPT-OSS 120B'), 'GPT-OSS 120B' + GEMINI_PLAN_SUFFIX)
  assert.equal(agyModelProvider('Gemini 4 Neon'), 'antigravity')
  assert.equal(agyModelProvider('claude-opus-5-5' + GEMINI_PLAN_SUFFIX), 'antigravity')
  assert.equal(agyModelProvider('GPT-OSS 120B' + GEMINI_PLAN_SUFFIX), 'antigravity')

  // decodeGenMetadata routes Antigravity Claude/GPT calls to Gemini plan allocation, not Claude/Codex.
  const rClaude = decodeGenMetadata(encodeGenMeta({ responseModel: 'claude-opus-5-5-high', displayName: 'Claude Opus 5.5 (High)' }))!
  assert.equal(rClaude.baseModel, 'claude-opus-5-5')
  assert.equal(rClaude.model, 'claude-opus-5-5@gemini-plan')
  assert.equal(rClaude.provider, 'antigravity')
  const rGpt = decodeGenMetadata(encodeGenMeta({ responseModel: 'gpt-oss-120b-medium', displayName: 'GPT-OSS 120B (Medium)' }))!
  assert.equal(rGpt.baseModel, 'GPT-OSS 120B')
  assert.equal(rGpt.model, 'GPT-OSS 120B@gemini-plan')
  assert.equal(rGpt.provider, 'antigravity')
})

test('decodeGenMetadata extracts tokens, model, cascade ids, and packed/unpacked step indices without double-counting retry_infos', () => {
  const r = decodeGenMetadata(encodeGenMeta({
    stepIndices: [3, 4],
    input: 14000,
    output: 1000,
    cacheRead: 12000,
    cacheWrite: 100,
    thinking: 900,
    response: 100,
    cascadeId: 'sub-conv',
    rootCascadeId: 'root-conv',
    lastStepIndex: 4
  }))!
  assert.equal(r.model, 'Gemini 4 Neon')
  assert.equal(r.provider, 'antigravity')
  assert.deepEqual(r.u, [14000, 1000, 12000, 100])
  assert.deepEqual(r.stepIndices, [3, 4])
  assert.equal(r.rootCascadeId, 'root-conv')
  assert.equal(r.cascadeId, 'sub-conv')
  assert.equal(r.lastStepIndex, 4)

  // Unpacked step_indices and output fallback to thinking + response when output_tokens is omitted.
  const r2 = decodeGenMetadata(encodeGenMeta({
    stepIndices: [7],
    packedSteps: false,
    input: 500,
    output: 0,
    cacheRead: 0,
    thinking: 120,
    response: 80
  }))!
  assert.deepEqual(r2.u, [500, 200, 0, 0])
  assert.deepEqual(r2.stepIndices, [7])

  // Missing usage or all-zero tokens -> null.
  assert.equal(decodeGenMetadata(encodeGenMeta({ withUsage: false })), null)
  assert.equal(decodeGenMetadata(encodeGenMeta({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0, response: 0 })), null)
})

test('decodeTimestamp, decodeStepTimestamp and decodeTrajectoryMeta decode timestamps and prefer real repo over chat-scratch', () => {
  const ts = Date.parse('2026-12-15T18:10:05.123Z')
  assert.equal(decodeTimestamp(fTimestamp(ts)), ts)
  assert.equal(decodeStepTimestamp(fBytes(1, fTimestamp(ts))), ts)
  assert.equal(decodeStepTimestamp(fBytes(32, fTimestamp(ts))), ts)

  const tmb = Buffer.concat([
    fBytes(1, fStr(1, 'file:///Users/sam/Library/Application%20Support/orca/chat-scratch/abc')),
    fBytes(1, fStr(1, 'file:///Users/sam/Projects/harbor-notes')),
    fBytes(2, fTimestamp(ts)),
    fStr(6, 'root-id')
  ])
  const tm = decodeTrajectoryMeta(tmb)
  assert.equal(tm.createdAt, ts)
  assert.equal(tm.cwd, '/Users/sam/Projects/harbor-notes')
  assert.equal(tm.rootConversationId, 'root-id')
})

test('antigravityDbs discovers Orca agy-sessions and local dirs, deduplicates by id, and tracks WAL changes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-agy-disc-'))
  try {
    const orcaConv = join(dir, 'orca', 'agy-sessions', 'sess1', 'conversations')
    const localConv = join(dir, 'local')
    mkdirSync(orcaConv, { recursive: true })
    mkdirSync(localConv, { recursive: true })
    const pOrca = join(orcaConv, 'c1.db'), pLocalDup = join(localConv, 'c1.db'), pLocal2 = join(localConv, 'c2.db')
    writeFileSync(pOrca, 'db1')
    writeFileSync(pLocalDup, 'db1-dup')
    writeFileSync(pLocal2, 'db2')
    const list = antigravityDbs({ orca: join(dir, 'orca'), antigravity: [localConv] })
    const byId = Object.fromEntries(list.map(x => [x.id, x]))
    assert.deepEqual(Object.keys(byId).sort(), ['c1', 'c2'])
    assert.equal(byId.c1.source, 'orca')
    assert.equal(byId.c1.path, pOrca)
    assert.equal(byId.c2.source, 'local')

    const s1 = dbSig(pOrca)!
    writeFileSync(pOrca + '-wal', 'wal-frame-bytes')
    const s2 = dbSig(pOrca)!
    assert.notEqual(s1.sig, s2.sig, 'WAL file change updates signature')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readAgyDb reads a synthetic Antigravity SQLite DB read-only and buckets calls by step timestamp', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const dir = mkdtempSync(join(tmpdir(), 'bc-agy-db-'))
  try {
    const p = join(dir, 'conv-abc.db')
    const db = new DatabaseSync(p)
    db.exec(`
      CREATE TABLE trajectory_meta (trajectory_id TEXT PRIMARY KEY, cascade_id TEXT);
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER DEFAULT 0);
    `)
    const t1 = Date.parse('2026-12-15T18:10:00Z')
    const t2 = Date.parse('2026-12-15T19:20:00Z')
    const tOld = Date.parse('2026-12-01T00:00:00Z')
    db.prepare('INSERT INTO trajectory_meta VALUES (?, ?)').run('traj-1', 'conv-abc')
    db.prepare('INSERT INTO trajectory_metadata_blob VALUES (?, ?)').run('main', Buffer.concat([
      fBytes(1, fStr(1, 'file:///Users/sam/Projects/harbor-notes')),
      fBytes(2, fTimestamp(t1))
    ]))
    const insStep = db.prepare('INSERT INTO steps VALUES (?, ?)')
    insStep.run(0, fBytes(1, fTimestamp(tOld)))
    insStep.run(1, fBytes(1, fTimestamp(t1)))
    insStep.run(2, fBytes(1, fTimestamp(t2)))
    const insGen = db.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)')
    insGen.run(0, encodeGenMeta({ stepIndices: [0], input: 999, output: 111, cacheRead: 0, cascadeId: 'conv-abc' }))
    insGen.run(1, encodeGenMeta({ stepIndices: [1], input: 1000, output: 200, cacheRead: 4000, cascadeId: 'conv-abc' }))
    insGen.run(2, encodeGenMeta({ stepIndices: [2], responseModel: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen (Medium)', input: 500, output: 100, cacheRead: 1000, cascadeId: 'conv-abc' }))
    db.close()

    const open = await defaultOpen()
    const res = readAgyDb(p, open, { since: Date.parse('2026-12-15T00:00:00Z'), hourStart })!
    assert.equal(res.session, 'conv-abc')
    assert.equal(res.cwd, '/Users/sam/Projects/harbor-notes')
    assert.equal(res.calls, 2)
    assert.deepEqual(res.h[hourStart(t1)]['Gemini 4 Neon'], [1000, 200, 4000, 0])
    assert.deepEqual(res.h[hourStart(t2)]['Gemini 4 Hydrogen'], [500, 100, 1000, 0])
    assert.deepEqual(res.providers, { 'Gemini 4 Neon': 'antigravity', 'Gemini 4 Hydrogen': 'antigravity' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.5 parseAgyUsage parses exact agy usage TSV sample and ignores headers/unknown/malformed lines', () => {
  const NOW = Date.parse('2026-12-16T05:40:00Z')
  const sample = [
    'Quota:',
    'Group\tWindow\tRemaining\tReset',
    'Gemini Models\tWeekly Limit Remaining\t58%\t2026-12-20T02:00:00Z',
    'Gemini Models\tFive Hour Limit Remaining\t86%\t2026-12-16T08:30:00Z',
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t',
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t',
    'Unknown Model Tier\tWeekly Limit Remaining\t50%\t2026-12-20T02:00:00Z',
    'Gemini Models\tMonthly Limit Remaining\t90%\t',
    'Gemini Models\tWeekly Limit Remaining\tnot-a-pct\t',
    ''
  ].join('\n')
  const list = parseAgyUsage(sample, NOW)
  assert.deepEqual(list.map(x => x.window), ['gemini-5h', 'gemini-weekly', '3p-5h', '3p-weekly'])
  assert.deepEqual(list[0], {
    provider: 'antigravity', window: 'gemini-5h', minutes: 300,
    used: 14, left: 86, resetsAt: Date.parse('2026-12-16T08:30:00Z'),
    at: NOW, stale: false, source: 'agy'
  })
  assert.deepEqual(list[1], {
    provider: 'antigravity', window: 'gemini-weekly', minutes: 10080,
    used: 42, left: 58, resetsAt: Date.parse('2026-12-20T02:00:00Z'),
    at: NOW, stale: false, source: 'agy'
  })
  assert.deepEqual(list[2], {
    provider: 'antigravity', window: '3p-5h', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 300,
    used: 0, left: 100, resetsAt: null, notStarted: true,
    at: NOW, stale: false, source: 'agy'
  })
  assert.deepEqual(list[3], {
    provider: 'antigravity', window: '3p-weekly', poolGroup: 'Claude and GPT models', gptPool: 'shared', minutes: 10080,
    used: 0, left: 100, resetsAt: null, notStarted: true,
    at: NOW, stale: false, source: 'agy'
  })
  // Dedicated GPT group stays distinct (gpt-5h / gpt-weekly, gptPool: 'dedicated'),
  // while non-GPT third-party / Claude-only groups keep gptPool: null and actual group names.
  const dedicatedSample = [
    'Gemini Models\tFive Hour Limit Remaining\t80%\t2026-12-16T08:30:00Z',
    'GPT models\tFive Hour Limit Remaining\t0%\t2026-12-16T09:00:00Z',
    'GPT models\tWeekly Limit Remaining\t45%\t2026-12-20T02:00:00Z',
    'Claude models\tFive Hour Limit Remaining\t60%\t2026-12-16T09:00:00Z'
  ].join('\n')
  const dedList = parseAgyUsage(dedicatedSample, NOW)
  assert.deepEqual(dedList.map(x => [x.window, x.poolGroup ?? '', x.gptPool ?? null, x.left]), [
    ['gemini-5h', '', null, 80],
    ['3p-5h', 'Claude models', null, 60],
    ['gpt-5h', 'GPT models', 'dedicated', 0],
    ['gpt-weekly', 'GPT models', 'dedicated', 45]
  ])
  const generic3p = parseAgyUsage('Third-party models\tWeekly Limit Remaining\t70%\t2026-12-20T02:00:00Z', NOW)
  assert.deepEqual(generic3p.map(x => [x.window, x.poolGroup, x.gptPool, x.left]), [
    ['3p-weekly', 'Third-party models', null, 70]
  ])
  // Empty / non-string / garbage never crashes
  assert.deepEqual(parseAgyUsage('', NOW), [])
  assert.deepEqual(parseAgyUsage('Header changed completely\nfoo bar', NOW), [])
})

test('0.9.5 readAgyQuotas uses execFile without shell, skips missing binary, and returns null on failure', async () => {
  assert.ok(AGY_QUOTA_TTL >= 5 * 60 * 1000, 'cache TTL is at least 5 minutes')
  const NOW = Date.parse('2026-12-16T05:40:00Z')
  let calls = 0
  // Missing binary: never spawns exec
  const missing = await readAgyQuotas({
    bin: '/nonexistent/agy',
    now: NOW,
    exists: () => false,
    exec: async () => { calls++; return { stdout: '' } }
  })
  assert.equal(missing, null)
  assert.equal(calls, 0)

  // Present binary: runs ['usage'] with shell: false and timeout
  let seenArgs: any = null
  const sample =
    'Gemini Models\tWeekly Limit Remaining\t58%\t2026-12-20T02:00:00Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t86%\t2026-12-16T08:30:00Z\n' +
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t\n' +
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t\n'
  const ok = await readAgyQuotas({
    bin: '/Users/sam/.local/bin/agy',
    now: NOW,
    exists: () => true,
    exec: async (bin: string, args: string[], opts: any) => {
      seenArgs = { bin, args, opts }
      return { stdout: sample }
    }
  })
  assert.equal(seenArgs.bin, '/Users/sam/.local/bin/agy')
  assert.deepEqual(seenArgs.args, ['usage'])
  assert.equal(seenArgs.opts.shell, false)
  assert.ok(seenArgs.opts.timeout > 0)
  assert.equal(ok?.length, 4)

  // Failing binary: returns null cleanly
  const fail = await readAgyQuotas({
    bin: '/Users/sam/.local/bin/agy',
    now: NOW,
    exists: () => true,
    exec: async () => { throw Error('timeout') }
  })
  assert.equal(fail, null)
})
