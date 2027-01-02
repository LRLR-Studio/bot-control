// 0.15.6: Usage shows the account active in Orca, never a mix of two, and the Gemini plan's name as agy
// gives it. Made-up accounts and a made-up `agy acp`; no real account is read.
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer } from './chrome-helper.ts'
import { createAccounts } from './usage-accounts.mjs'
import { AGY_PLAN_KEY, createAgyPlan, readAgyTier } from './usage-agy-plan.mjs'
import { buildRemainingUsage, createUsage, writeRemainingUsage } from './usage.mjs'
import { createUsageRunner, REMAINING_AGAIN_MS, REMAINING_LOOK_MS, REMAINING_MS } from './worker.mjs'

const NOW = Date.parse('2026-12-23T08:20:00Z'), MIN = 60000, HOUR = 3600000, DAY = 24 * HOUR
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const OLD = 'acct-old-1111', NEW = 'acct-new-2222', CL = 'acct-claude-3333', AGY = 'acct-agy-4444'
const SECRETS = [OLD, NEW, CL, AGY, 'sam@secret.example', 'org-uuid-5555', 'subject-6666', 'provider-7777', 'SECRET ORG']
const win = (usedPercent: number, resetsAt: number, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes, resetDescription: 'x' })
const reading = (accountId: string | null, planType: string, w: any = {}, more: any = {}) =>
  ({ session: null, weekly: null, planType, updatedAt: NOW - MIN, status: 'ok', error: null, usageMetadata: { readingAccount: { accountId, runtime: 'host' } }, ...w, ...more })
// Two accounts: the active one lacks a 5-hour window, the other has both.
const list = (): any => ({
  claude: { accounts: [{ id: CL, email: 'sam@secret.example', organizationUuid: 'org-uuid-5555', organizationName: 'SECRET ORG', home: '/homes/c' }], activeAccountId: CL, systemDefaultEmail: 'sam@secret.example', systemDefaultOrganizationUuid: 'org-uuid-5555' },
  codex: { accounts: [{ id: NEW, email: 'sam@secret.example', providerAccountId: 'provider-7777' }, { id: OLD, email: 'sam@secret.example' }], activeAccountId: NEW, systemDefault: { hasAuth: true, email: 'sam@secret.example' } },
  antigravity: { accounts: [{ id: AGY }], activeAccountId: AGY, currentAccount: { email: 'sam@secret.example', subject: 'subject-6666' } },
  rateLimits: {
    claude: reading(CL, 'max_5x', { weekly: win(6, NOW + 3 * DAY), fableWeekly: win(0, NOW + 3 * DAY) }),
    codex: reading(NEW, 'go', { weekly: win(1, NOW + 6 * DAY) }),
    inactiveCodexAccounts: [{ accountId: OLD, rateLimits: reading(OLD, 'plus', { session: win(27, NOW + 4 * HOUR, 300), weekly: win(4, NOW + 6 * DAY) }) }]
  }
})
const pt = (at: number, used: number, reset: number) => [at / 1000, used, reset / 1000]
const SERIES: any = {
  [`local|codex|${OLD}|session`]: { windowMinutes: 300, points: [pt(NOW - 8 * MIN, 27, NOW + 4 * HOUR)] },
  [`local|codex|${OLD}|weekly`]: { windowMinutes: 10080, points: [pt(NOW - 1000, 5, NOW + 6 * DAY)] }, // the old account's number moved last
  [`local|codex|${NEW}|weekly`]: { windowMinutes: 10080, points: [pt(NOW - 9 * MIN, 0, NOW + 6 * DAY)] },
  'local|codex|default|session': { windowMinutes: 43200, points: [pt(NOW - 7 * MIN, 0, NOW + 30 * DAY)] },
  'local|claude|default|weekly': { windowMinutes: 10080, points: [pt(NOW - 1000, 93, NOW + DAY)] },
  [`local|antigravity|${AGY}|gemini-weekly`]: { windowMinutes: 10080, points: [pt(NOW - 9 * MIN, 41, NOW + 3 * DAY)] },
  'local|antigravity|other|gemini-weekly': { windowMinutes: 10080, points: [pt(NOW - 1000, 99, NOW + 3 * DAY)] }
}
const CLAUDE_JSON = (org = 'org-uuid-5555', tier = 'default_claude_max_5x') => JSON.stringify({ oauthAccount: { organizationUuid: org, planDisplayName: 'Team', organizationRateLimitTier: tier, emailAddress: 'sam@secret.example' } })
function setup(first: any = list(), file: () => string = () => CLAUDE_JSON()) {
  const box: any = { now: NOW, reply: first, reads: 0, files: [] as string[] }
  box.accounts = createAccounts({ clock: () => box.now, claudeConfig: '/home/.claude.json', readText: (p: string) => { box.files.push(p); return file() },
    read: async () => { box.reads++; if (box.reply instanceof Error) throw box.reply; return structuredClone(box.reply) } })
  box.usage = createUsage({ roots: { orca: '/x', claude: [], codex: [], bots: '' }, clock: () => box.now, readLimits: () => ({ series: box.series || SERIES }), accounts: box.accounts })
  box.get = async (force = true) => { await box.accounts.refresh(force); const u = box.usage.aggregate({}); return { plans: u.plans, of: (p: string) => u.limits.filter((l: any) => l.provider === p).map((l: any) => [l.window, l.left, l.stale]), u } }
  return box
}

test('accounts: with two Codex accounts side by side only the active one shows, though the other changed last; a missing window is not filled in', async () => {
  const b = setup(), r = await b.get()
  assert.deepEqual(r.of('codex'), [['weekly', 99, false]])
  assert.deepEqual(r.of('claude'), [['weekly', 94, false], ['fableWeekly', 100, false]])
  assert.deepEqual(r.plans, { claude: 'Team (Max 5x)', codex: 'Go' })
  assert.deepEqual(r.of('antigravity'), [['gemini-weekly', 59, false]], 'without agy usage: the active Antigravity account')
  assert.deepEqual(b.files, ['/homes/c/.claude.json'], 'the plan file of the active account, not of the default sign-in')
})

test('accounts: another account made active shows on the next read; a reading still of the one before is not used', async () => {
  const b = setup(); await b.get()
  b.reply.codex.activeAccountId = OLD
  let r = await b.get()
  assert.equal(r.plans.codex, '', 'the reading is of the other account: no plan')
  assert.deepEqual(r.of('codex'), [['session', 73, true], ['weekly', 95, true]], 'its own last points, marked old')
  b.reply.rateLimits.codex = b.reply.rateLimits.inactiveCodexAccounts[0].rateLimits
  r = await b.get()
  assert.equal(r.plans.codex, 'Plus')
  assert.deepEqual(r.of('codex'), [['session', 73, false], ['weekly', 96, false]])
  assert.equal(b.reads, 3)
  await b.get(false); assert.equal(b.reads, 3, 'not read again within 30 s')
  b.now += 31000; await b.get(false); assert.equal(b.reads, 4)
})

test('accounts: the computer\'s own sign-in, also when another account takes its place; a free account\'s 30 days are not "5-hour"', async () => {
  const b = setup()
  b.reply.codex.activeAccountId = null
  b.reply.rateLimits.codex = reading(null, 'plus', { session: win(75, NOW + HOUR, 300), weekly: win(45, NOW + DAY) })
  let r = await b.get()
  assert.deepEqual([r.plans.codex, r.of('codex')], ['Plus', [['session', 25, false], ['weekly', 55, false]]])
  b.reply.rateLimits.codex = reading(null, 'free', { session: win(0, NOW + 30 * DAY, 43200) })
  r = await b.get()
  assert.deepEqual([r.plans.codex, r.of('codex')], ['Free', [['monthly', 100, false]]])
  b.reply.rateLimits.codex = { ...reading(null, 'free'), usageMetadata: {} }
  r = await b.get()
  assert.deepEqual([r.plans.codex, r.of('codex')], ['', []], 'whose reading it is is not said: nothing')
  b.reply.codex.systemDefault = { hasAuth: false }
  assert.deepEqual((await b.get()).of('codex'), [], 'signed out')
})

test('accounts: a failed read shows no plan name and only the last known account\'s numbers, marked old; before any good read, nothing', async () => {
  const b = setup(); await b.get()
  for (const bad of [Error('CLI sam@secret.example'), null, {}, [], '', { claude: null, codex: null }]) {
    b.reply = bad
    const r = await b.get()
    assert.deepEqual(r.plans, { claude: '', codex: '' }, JSON.stringify(bad))
    assert.deepEqual(r.of('codex'), [['weekly', 99, true]])
    assert.deepEqual(r.of('claude'), [['weekly', 94, true], ['fableWeekly', 100, true]])
    assert.equal(b.accounts.agyKey, '')
  }
  b.reply = list(); assert.equal((await b.get()).plans.codex, 'Go', 'back with the next good read')
  const fresh = setup(Error('no'))
  const r = await fresh.get()
  assert.deepEqual([r.plans, r.of('codex'), r.of('claude')], [{ claude: '', codex: '' }, [], []])
  fresh.series = {}; assert.deepEqual((await fresh.get()).plans, {}, 'never used here: no card')
})

test('accounts: no active account, or one that is not in the list, shows nothing of the others', async () => {
  for (const id of [undefined, 'gone', '', 7]) {
    const b = setup(); await b.get(); b.reply.codex.activeAccountId = id
    const r = await b.get()
    assert.deepEqual([r.plans.codex, r.of('codex')], ['', []], String(id))
  }
  const none = setup(); none.reply.codex = { accounts: [], activeAccountId: null, systemDefault: { hasAuth: false } }
  assert.equal('codex' in (await none.get()).plans, false)
})

test('accounts: Claude\'s "Team" comes only from a file of the same organization and tier', async () => {
  assert.equal((await setup(list(), () => CLAUDE_JSON('another-org')).get()).plans.claude, 'Max 5x')
  assert.equal((await setup(list(), () => CLAUDE_JSON(undefined, 'default_claude_pro')).get()).plans.claude, 'Max 5x', 'a file from before a plan change')
  assert.equal((await setup(list(), () => { throw Error('gone') }).get()).plans.claude, 'Max 5x')
})

// ---- The Gemini plan ----
// A made-up agy: writes down what it is asked, and behaves as the file `mode` says.
function fakeAgy(dir: string) {
  const bin = join(dir, 'agy'), log = join(dir, 'log'), mode = join(dir, 'mode')
  writeFileSync(log, ''); writeFileSync(mode, 'ok')
  writeFileSync(bin, `#!${process.execPath}
const fs=require('fs'),log=${JSON.stringify(log)},mode=fs.readFileSync(${JSON.stringify(mode)},'utf8')
fs.appendFileSync(log,process.argv.slice(2).join(' ')+'\\n')
if(mode==='exit')process.exit(1)
const tier={_meta:{antigravity:{tier:{name:mode==='long'?'Google AI Plus\\n'+'X'.repeat(99):'Google AI Plus',id:'g1'}}}}
const say=o=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\\n')
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);fs.appendFileSync(log,m.method+' '+(m.params.sessionId||'')+'\\n')
 if(mode==='hang')return
 if(m.method==='initialize'){process.stdout.write('not json\\n');say({method:'session/update',params:{}});return say({id:m.id,result:{}})}
 if(mode==='signedout'||(mode==='lost'&&m.method==='session/resume'))return say({id:m.id,error:{code:-32000,message:'sam@secret.example'}})
 say({id:m.id,result:{...(m.method==='session/new'?{sessionId:'s-new'}:{}),...(mode==='notier'?{}:tier)}})})
`); chmodSync(bin, 0o755)
  return { bin, set: (m: string) => writeFileSync(mode, m), take: () => { const l = readFileSync(log, 'utf8').split('\n').map(x => x.trim()).filter(Boolean); writeFileSync(log, ''); return l } }
}

test('Gemini plan: read by opening a session, never a prompt; the one session is used again; every failure is an empty name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-agy-'))
  try {
    const agy = fakeAgy(dir), opt = { bin: agy.bin, cwd: join(dir, 'w'), timeout: 5000 }
    assert.deepEqual(await readAgyTier(opt), { name: 'Plus', session: 's-new', created: true })
    assert.deepEqual(agy.take(), ['acp', 'initialize', 'session/new'])
    assert.deepEqual(await readAgyTier({ ...opt, session: 's-new' }), { name: 'Plus', session: 's-new', created: false })
    assert.deepEqual(agy.take(), ['acp', 'initialize', 'session/resume s-new'])
    agy.set('lost')
    assert.deepEqual(await readAgyTier({ ...opt, session: 's-old' }), { name: 'Plus', session: 's-new', created: true }, 'a deleted session is replaced')
    assert.deepEqual(await readAgyTier({ ...opt, session: 's-old', mayCreate: false }), { name: '', session: '', created: false })
    agy.set('long'); assert.equal((await readAgyTier(opt)).name.length <= 40, true)
    for (const m of ['signedout', 'notier', 'exit']) { agy.set(m); assert.equal((await readAgyTier(opt)).name, '', m) }
    agy.set('hang'); const t = Date.now()
    assert.equal((await readAgyTier({ ...opt, timeout: 400 })).name, ''); assert.ok(Date.now() - t < 2000)
    assert.equal((await readAgyTier({ ...opt, bin: join(dir, 'missing') })).name, '')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Gemini plan: read once a day, on refresh and when the account changes; kept over a restart; one new session a day at most', async () => {
  let now = NOW, answer: any = { name: 'Plus', session: 's1', created: true }
  const asked: any[] = [], store: any = {}
  const storage = { get: async (k: string) => store[k], set: async (k: string, v: any) => { store[k] = structuredClone(v) } }
  const make = () => createAgyPlan({ storage, clock: () => now, read: async (o: any) => { asked.push(o); return answer } })
  let p = make()
  assert.equal(await p.refresh('k1'), true); assert.equal(p.name('k1'), 'Plus')
  assert.equal(p.name('k2'), '', 'not for another account'); assert.equal(p.name(''), '')
  assert.equal(await p.refresh('k1'), false); assert.equal(asked.length, 1)
  p = make(); assert.equal(await p.refresh('k1'), true, 'a restart shows the kept name'); assert.equal(p.name('k1'), 'Plus'); assert.equal(asked.length, 1)
  answer = { name: '', session: '', created: false }
  assert.equal(await p.refresh('k1', true), true); assert.equal(p.name('k1'), '', 'a failure leaves no old name')
  assert.deepEqual(asked[1], { session: 's1', mayCreate: false })
  await p.refresh('k1'); assert.equal(asked.length, 2)
  now += DAY; answer = { name: 'Pro', session: 's1', created: false }
  assert.equal(await p.refresh('k1'), true); assert.equal(p.name('k1'), 'Pro'); assert.deepEqual(asked[2], { session: 's1', mayCreate: true })
  await p.refresh('k2'); assert.equal(asked.length, 4); assert.equal(asked[3].mayCreate, true)
  assert.equal(await p.refresh(''), false); assert.equal(asked.length, 4, 'an unknown account is not read')
  assert.deepEqual(Object.keys(store), [AGY_PLAN_KEY])
})

test('Gemini plan: after a failure it is read again an hour later, also over a restart; a success waits the day; a day of failures leaves one conversation and no agy process', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-agy-retry-'))
  try {
    const agy = fakeAgy(dir), store: any = {}; let now = NOW, reads = 0
    const storage = { get: async (k: string) => store[k], set: async (k: string, v: any) => { store[k] = structuredClone(v) } }
    const make = () => createAgyPlan({ storage, clock: () => now, read: (o: any) => { reads++; return readAgyTier({ ...o, bin: agy.bin, cwd: join(dir, 'w'), timeout: 3000 }) } })
    let p = make(); await p.refresh('k'); assert.equal(p.name('k'), 'Plus')
    now += 2 * HOUR; await p.refresh('k'); assert.equal(reads, 1, 'a success is kept for the day')
    agy.set('signedout'); now += DAY; await p.refresh('k'); assert.equal(p.name('k'), ''); assert.equal(reads, 2)
    now += 59 * MIN; await p.refresh('k'); assert.equal(reads, 2, 'not before the hour')
    p = make(); await p.refresh('k'); assert.equal(reads, 2, 'nor for a restart')
    agy.set('ok'); now += MIN; assert.equal(await p.refresh('k'), true); assert.equal(p.name('k'), 'Plus'); assert.equal(reads, 3)
    now += 23 * HOUR; await p.refresh('k'); assert.equal(reads, 3)
    for (const m of ['lost', 'signedout', 'notier', 'exit']) {
      agy.set(m); store[AGY_PLAN_KEY] = { v: 1, key: 'k', name: '', at: now, session: 's-gone', newAt: 0 }; p = make(); agy.take(); reads = 0
      for (let i = 0; i < 23 * 60; i += 10) { now += 10 * MIN; await p.refresh('k') }
      const news = agy.take().filter(x => x === 'session/new').length
      assert.ok(news <= 1, `${m}: ${news} new sessions`); assert.equal(reads, m === 'lost' ? 1 : 23, m)
    }
    await sleep(300)
    assert.equal(spawnSync('/usr/bin/pgrep', ['-f', agy.bin]).status, 1, 'no agy left running')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Usage off and on: the name goes, agy keeps one conversation, also when it was made while Off was pressed', async () => {
  const store: any = {}, storage = { get: async (k: string) => store[k], set: async (k: string, v: any) => { store[k] = structuredClone(v) }, delete: async (k: string) => { delete store[k] } }
  let now = NOW, made = 0, hold: any = null
  const make = () => createAgyPlan({ storage, clock: () => now, read: async (o: any) => { const created = !o.session && o.mayCreate; if (created) made++; await hold; return { name: 'Plus', session: o.session || (created ? 's' + made : ''), created } } })
  let p = make()
  let go = () => {}; hold = new Promise<void>(r => { go = r }); const run = p.refresh('k1'); await sleep(5); const off = p.forget(); go(); await Promise.all([run, off]); hold = null
  assert.equal(p.name('k1'), ''); assert.ok(!JSON.stringify(store).includes('Plus') && !JSON.stringify(store).includes('k1'))
  for (let i = 0; i < 3; i++) { now += MIN; await p.refresh('k1'); assert.equal(p.name('k1'), 'Plus'); await p.forget(); p = make() }
  assert.equal(made, 1)
})

test('Usage off while `orca account list` runs: its answer opens no file; on again, the next one does', async () => {
  let go = () => {}, opens = 0
  const id = null, reading = { status: 'ok', updatedAt: NOW, planType: 'default_claude_max_5x', usageMetadata: { readingAccount: { accountId: id } }, weekly: { usedPercent: 1, windowMinutes: 10080, resetsAt: NOW } }
  const list = { claude: { accounts: [], activeAccountId: id, systemDefault: { hasAuth: true } }, codex: { accounts: [], activeAccountId: id }, rateLimits: { claude: reading } }
  const a = createAccounts({ read: () => new Promise(r => { go = () => r(list) }), clock: () => NOW, readText: () => { opens++; return '{}' } })
  const run = a.refresh(); a.stop(); go(); await run; assert.equal(opens, 0); assert.deepEqual(a.view('claude', {}).limits, [])
  const again = a.refresh(); go(); await again; assert.equal(opens, 1); assert.equal(a.view('claude', {}).limits.length, 1)
})

// ---- What leaves the worker ----
test('accounts: no email, account id or organization leaves: not in the usage sent, the browser view, storage, the file or the log', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-priv-')), said: string[] = [], store: any = {}, sent: any[] = []
  const real = { log: console.log, info: console.info, warn: console.warn, error: console.error }
  for (const k of Object.keys(real)) (console as any)[k] = (...a: any[]) => said.push(a.map(String).join(' '))
  try {
    const b = setup(), file = join(dir, 'remaining-usage.json')
    const storage = { get: async (k: string) => store[k] ?? null, set: async (k: string, v: any) => { store[k] = v } }
    const agyPlan = createAgyPlan({ storage, clock: () => b.now, read: async () => ({ name: 'Plus', session: 's1', created: true }) })
    const runner = createUsageRunner({ storage, rules: () => ({ askGemini: 'limits and plan' }), accounts: b.accounts, agyPlan, saveInterval: 0, clock: () => b.now, log: (m: string) => said.push(m), warn: (...a: any[]) => said.push(a.join(' ')),
      createUsageImpl: async (o: any) => createUsage({ roots: { orca: '/x', claude: [], codex: [], bots: '' }, clock: () => b.now, readLimits: () => ({ series: SERIES }), ...o }),
      onUpdate: (u: any) => sent.push(u), writeRemaining: (u: any) => writeRemainingUsage(buildRemainingUsage(u, { version: 'x' }), file) })
    await runner.scan(); await sleep(20)
    assert.equal(runner.last.plans.antigravity, 'Plus')
    b.reply = Error('exit=1 sam@secret.example'); b.now += 31000
    await runner.scan(true); await sleep(20)
    assert.equal(sent.at(-1).plans.codex, ''); assert.equal(sent.at(-1).plans.antigravity, undefined)
    const out: any = { sent, last: runner.last, store, file: readFileSync(file, 'utf8'), said }
    for (const [k, v] of Object.entries(out)) for (const s of SECRETS) assert.ok(!JSON.stringify(v).includes(s), k + ' has ' + s)
    const rem = JSON.parse(out.file).sources.codex
    assert.deepEqual([rem.readable, rem.plan, Object.keys(rem.windows), rem.remaining_percent, rem.windows.weekly.stale], [true, null, ['weekly'], 99, true])
  } finally { Object.assign(console, real); rmSync(dir, { recursive: true, force: true }) }
})

test('remaining-usage.json: with nobody looking it never gets ten minutes old; a failed read writes nothing, and an old number keeps its time', async () => {
  let now = 1e12, fail = false, at = now, scans = 0, reads = 0; const wrote: any[] = [], order: string[] = []
  const runner = createUsageRunner({ clock: () => now, storage: {} as any, log: () => {}, saveInterval: 1e12, agyPlan: { refresh: async () => false, name: () => '' } as any,
    accounts: { refresh: async () => { reads++; order.push('accounts'); if (!fail) at = now; return !fail }, agyKey: '' } as any,
    createUsageImpl: async () => ({ load() {}, state: {}, last: null, scan: async () => { scans++; order.push('scan'); if (fail) throw Error('no'); return { done: true } }, aggregate: () => ({ at: now, limits: [{ at }] }) }) as any,
    writeRemaining: (u: any) => { wrote.push([now, u.limits[0].at]) } })
  const minutes = async (n: number) => { for (let i = 0; i < n; i++) { now += REMAINING_LOOK_MS; await runner.keepFresh().catch(() => {}) } }
  await minutes(1); assert.equal(wrote.length, 1); assert.equal(order[0], 'accounts'); assert.equal(wrote[0][1], now, 'the numbers of this read')
  await minutes(60); const gaps = wrote.slice(1).map((w, i) => w[0] - wrote[i][0]); assert.ok(Math.max(...gaps) < 600000 && Math.min(...gaps) >= REMAINING_MS, gaps.join())
  // Something else wrote it (a panel is open): nothing more is read.
  now += REMAINING_MS; await runner.scan(); const n = scans; await minutes(7); assert.equal(scans, n)
  fail = true; const had = wrote.length; now += REMAINING_MS; const s = scans; await minutes(10); assert.equal(wrote.length, had, 'nothing written')
  assert.ok(scans - s <= 10 * REMAINING_LOOK_MS / REMAINING_AGAIN_MS + 1, (scans - s) + ' tries'); fail = false; await minutes(2); assert.equal(wrote.length, had + 1)
})

// ---- The table ----
test('accounts: the Codex row keeps its height with one limit, two, or none that could be read, so nothing below moves (340 and 1200)', { skip: !hasChrome && 'Chrome not installed', timeout: 60000 }, async () => {
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-accounts-', windowSize: '1200,900' })
  try {
    const z = (n: number) => Array.from({ length: n }, () => [0, 0, 0, 0])
    const l = (provider: string, window: string, left: number, more: any = {}) => ({ provider, window, minutes: null, used: 100 - left, left, resetsAt: Date.now() + DAY, at: Date.now(), stale: false, ...more })
    const base = [l('claude', 'weekly', 94), l('claude', 'fableWeekly', 100), ...['gemini-5h', 'gemini-weekly', '3p-5h', '3p-weekly'].map(w => l('antigravity', w, 50))]
    const usage = { v: 1, at: Date.now(), from24h: Date.now() - DAY, hour0: Date.now() - DAY, from7d: Date.now() - 7 * DAY, models: [{ id: 'gpt-5', provider: 'codex', hours: z(24), days: z(7) }], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, limits: [], plans: {}, sources: {}, via: 'local' }
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__botControlTest=true;window.U=${JSON.stringify(usage)};window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n){return n==='usage'?structuredClone(window.U):n==='messages'?{changed:false}:n==='answers'?{rev:0,list:[]}:{source:{name:'t',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'x'}}}};` })
    for (const width of [340, 1200]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false })
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
      for (let i = 0; i < 100 && !(await cdp.evalJs(`!!document.querySelector('#usage .u-head,#usage [data-urefresh]')&&typeof loadUsage==='function'`)); i++) await sleep(50)
      const seen: any = {}
      for (const [name, codex, plan] of [['two', [l('codex', 'session', 73), l('codex', 'weekly', 96)], 'Plus'], ['one', [l('codex', 'weekly', 99)], 'Go'], ['full, old', [l('codex', 'weekly', 100, { stale: true })], ''], ['none', [], '']] as any) {
        seen[name] = await cdp.evalJs(`(async()=>{window.U.limits=${JSON.stringify([...base, ...codex])};window.U.plans={claude:'Team (Max 5x)',codex:${JSON.stringify(plan)}};
          for(let i=0;i<40;i++){await loadUsage(true);if(usageData?.plans?.codex===${JSON.stringify(plan)}&&usageData.limits.length===window.U.limits.length)break;await new Promise(r=>setTimeout(r,50))}
          const c=document.querySelector('.u-r-wrap[data-uagent=codex]'),r=c.getBoundingClientRect(),u=document.querySelector('#usage').getBoundingClientRect();
          return {box:[Math.round(r.top-u.top),Math.round(r.height),Math.round(document.querySelector('.u-grid').getBoundingClientRect().top-u.top),Math.round(u.height)],name:c.querySelector('.u-ag-cell b').textContent.trim(),plan:c.querySelector('.u-ag-cell small').textContent.trim(),limText:c.querySelector('.u-k-l').textContent.trim(),stale:c.querySelector('.u-r').classList.contains('stale')}})()`)
      }
      assert.deepEqual([seen.two.name, seen.two.plan, seen.one.plan, seen.none.plan], ['Codex', 'Plus', 'Go', ''], String(width))
      assert.equal(seen['full, old'].stale, true, String(width))
      assert.equal(seen.none.stale, true, String(width))
      for (const k of Object.keys(seen)) assert.deepEqual(seen[k].box, seen.two.box, `${width}: ${k}`)
    }
  } finally { await cdp.close() }
})

// Orca keeps the numbers and the plan when a read fails and only says status 'error'.
test('Usage: unused limits stay, dimmed, while Orca cannot read them or their window has just reset: ok, error, ok moves nothing (340 and 1200)', { skip: !hasChrome && 'Chrome not installed', timeout: 60000 }, async () => {
  // Every provider with an unused window; Gemini from the history, as when `agy usage` fails.
  const b = setup(), S = 1000
  b.series = { [`local|antigravity|${AGY}|gemini-5h`]: { windowMinutes: 300, points: [pt(NOW - 9 * MIN, 0, NOW + 10 * MIN)] }, [`local|antigravity|${AGY}|gemini-weekly`]: { windowMinutes: 10080, points: [pt(NOW - 9 * MIN, 0, NOW + 3 * DAY)] } }
  const with0 = () => { const l = list(); l.rateLimits.codex = reading(NEW, 'go', { session: win(0, NOW + 10 * MIN, 300), weekly: win(0, NOW + 6 * DAY) }); l.rateLimits.claude = reading(CL, 'max_5x', { session: win(0, NOW + 10 * MIN, 300), weekly: win(6, NOW + 3 * DAY), fableWeekly: win(0, NOW + 3 * DAY) }); return l }
  const err = () => { const l = with0(); for (const p of ['claude', 'codex']) Object.assign(l.rateLimits[p], { status: 'error', error: 'rate limited' }); return l }
  const steps: any[] = []
  for (const [name, reply, at] of [['ok', with0(), NOW], ['error', err(), NOW + S], ['ok again', with0(), NOW + 2 * S], ['list failed', Error('no'), NOW + 3 * S], ['back', with0(), NOW + 4 * S], ['just reset', with0(), NOW + 12 * MIN], ['error for 5 h', err(), NOW + 5 * HOUR], ['ok at last', with0(), NOW + 5 * HOUR + S]] as any) {
    b.reply = reply; b.now = at; const { u } = await b.get()
    steps.push({ name, at, limits: u.limits, plans: u.plans, providers: u.providers })
  }
  assert.deepEqual([steps[0], steps[1]].map(s => s.limits.filter((l: any) => l.provider !== 'antigravity').every((l: any) => l.stale)), [false, true])
  assert.equal(steps[1].plans.claude, 'Team (Max 5x)', 'the plan stays in an error')
  // On account list failure (!accountsOk), Antigravity keeps a safe unreadable placeholder without borrowing past limits, balance, or plan name.
  const failAgy = steps[3].providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual([failAgy.connected, failAgy.unreadable, failAgy.reason, failAgy.plan, failAgy.planReason, failAgy.limits, failAgy.money, failAgy.accounts], [true, true, 'Could not read', '', 'readFailed', [], null, null])
  assert.equal(steps[3].limits.filter((l: any) => l.provider === 'antigravity').length, 0)
  const cdp = await openChromeWithServer({ rootDir: fileURLToPath(new URL('.', import.meta.url)), prefix: 'bc-accounts-err-', windowSize: '1200,900' })
  try {
    const z = (n: number) => Array.from({ length: n }, () => [0, 0, 0, 0])
    const usage = { v: 1, at: NOW, from24h: NOW - DAY, hour0: NOW - DAY, from7d: NOW - 7 * DAY, models: [{ id: 'gpt-5', provider: 'codex', hours: z(24), days: z(7) }], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, limits: steps[0].limits, plans: steps[0].plans, providers: steps[0].providers, sources: {}, via: 'local' }
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.T=${NOW};Date.now=()=>window.T;window.__botControlTest=true;window.U=${JSON.stringify(usage)};window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n){return n==='usage'?structuredClone(window.U):n==='messages'?{changed:false}:n==='answers'?{rev:0,list:[]}:{source:{name:'t',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'x'}}}};` })
    for (const width of [340, 1200]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false })
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
      for (let i = 0; i < 100 && !(await cdp.evalJs(`!!document.querySelector('#usage .u-r-wrap')&&typeof loadUsage==='function'`)); i++) await sleep(50)
      let first: any = null
      for (const s of steps) {
        const got = await cdp.evalJs(`(async()=>{window.T=${s.at};window.U.at=${s.at};window.U.limits=${JSON.stringify(s.limits)};window.U.plans=${JSON.stringify(s.plans)};window.U.providers=${JSON.stringify(s.providers)};
          for(let i=0;i<40;i++){await loadUsage(true);if(usageData?.at===${s.at})break;await new Promise(r=>setTimeout(r,50))}
          const u=document.querySelector('#usage').getBoundingClientRect();
          return {at:usageData?.at,box:[Math.round(u.height),...[...document.querySelectorAll('.u-r-wrap,.u-grid')].flatMap(e=>{const r=e.getBoundingClientRect();return [Math.round(r.top-u.top),Math.round(r.height)]})],rows:document.querySelectorAll('.u-r-wrap').length,dim:document.querySelectorAll('.u-r.stale').length}})()`)
        assert.equal(got.at, s.at, `${width}: ${s.name} is drawn`)
        first ||= got; assert.deepEqual(got.box.slice(0, 1), first.box.slice(0, 1), `${width}: ${s.name}: Usage height`)
        assert.equal(got.rows, 3, `${width}: ${s.name}`)
        if (s.name === 'list failed') assert.equal(got.dim, 3, `${width}: all 3 rows dimmed on list failed`)
        assert.deepEqual(got.box, first.box, `${width}: ${s.name}`)
      }
    }
    // A window the account no longer has: over, and not read for 12 h.
    const gone = await cdp.evalJs(`(()=>{const l=(more)=>({provider:'claude',window:'session',used:0,left:100,stale:true,resetsAt:window.T-8*3600000,at:window.T-13*3600000,...more});return [l({}),l({resetsAt:null}),l({at:window.T-3600000}),l({resetsAt:window.T+1000}),l({used:1})].map(x=>uProvidersOf({at:window.T,limits:[x],plans:{claude:'Max'}}).some(p=>p.limits.length>0))})()`)
    assert.deepEqual(gone, [false, false, true, true, true])
  } finally { await cdp.close() }
})
