// What the worker opens and which programs it starts for each choice under "What is read", through all four ways in (the
// panel's request, Reload, the first event, the timer), and what is left after a choice was turned off. The real worker with a
// home folder made up here: every file it opens is written down, and `orca` and `agy` are small scripts that write down their calls.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

const { mkdirSync, mkdtempSync, writeFileSync, chmodSync, rmSync, realpathSync } = fs
const HOME = realpathSync(mkdtempSync(join(os.tmpdir(), 'bc-read-'))), CALLS = join(HOME, 'calls.txt')
process.on('exit', () => rmSync(HOME, { recursive: true, force: true }))
const put = (path: string, text = '', mode = 0o644) => { const p = join(HOME, path); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); chmodSync(p, mode); return p }
Object.assign(process.env, { HOME, ORCA_CLI_COMMAND: join(HOME, 'bin/orca'), AGY_CLI_COMMAND: join(HOME, 'bin/agy') })
for (const k of ['XDG_DATA_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_APP_RESOURCES_PATH']) delete process.env[k]

const BOT = '00000000-0000-4000-8000-000000000001', SECRET = 'please water the plants', now = Date.now(), iso = (ms: number) => new Date(ms).toISOString()
const limits = { status: 'ok', updatedAt: now, planType: 'max', usageMetadata: { readingAccount: { accountId: null } }, session: { usedPercent: 10, windowMinutes: 300, resetsAt: now + 3600000 }, weekly: { usedPercent: 25, windowMinutes: 10080, resetsAt: now + 86400000 } }
put('bin/orca', `#!/bin/sh
echo "orca $*" >> '${CALLS}'
case "$*" in
  'bot list'*) echo '{"ok":true,"result":{"bots":[{"id":"${BOT}","name":"helper"}]}}';;
  'account list'*) echo '${JSON.stringify({ ok: true, result: { claude: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: true } }, codex: { accounts: [], activeAccountId: null, systemDefault: { hasAuth: true } }, antigravity: { accounts: [{ id: 'agy-1' }], activeAccountId: 'agy-1' }, rateLimits: { claude: limits, codex: { ...limits, planType: 'pro' } } } })}';;
  'bot item list'*) echo '{"ok":true,"result":{"items":[],"page":{"nextCursor":null}}}';;
  'bot chats'*) printf '%s' '{"ok":true,"result":{"chats":[{"id":"home-1","home":true,"closed":false,"title":"Home","lastActivityAt":${now},"lastSaid":"First line ${'z'.repeat(160)}\\nPrivate second line"}]}}';;
  'worktree ps'*) echo '{"ok":true,"result":{"worktrees":[]}}';;
  'orchestration inbox'*) echo '{"ok":true,"result":{"messages":[]}}';;
  'orchestration worker-list'*) echo '{"ok":true,"result":{"workers":[],"page":{"nextCursor":null}}}';;
  *) echo '{"ok":true,"result":{"automations":[],"environments":[]}}';;
esac
`, 0o755)
put('bin/agy', `#!/bin/sh
echo "agy $*" >> '${CALLS}'
[ "$1" = usage ] && printf 'Gemini Models\\tWeekly Limit Remaining\\t59%%\\t${iso(now + 86400000)}\\n'
exit 0
`, 0o755)
put('.claude.json', '{}')
put('.claude/projects/-x-orca-bots-helper/s1.jsonl', JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 's1', timestamp: iso(now - 60000), message: { role: 'user', content: SECRET } }) + '\n' +
  JSON.stringify({ type: 'assistant', timestamp: iso(now - 50000), sessionId: 's1', cwd: '/x', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 100, output_tokens: 10 } } }) + '\n')
put('.codex/sessions/rollout-1.jsonl', JSON.stringify({ timestamp: iso(now - 60000), type: 'session_meta', payload: { id: 'cx', cwd: '/x' } }) + '\n')
mkdirSync(join(HOME, '.orca/bots/helper'), { recursive: true })
put('Library/Application Support/orca/orca-usage-readings.json', '{"series":{}}')
const { DatabaseSync }: any = await import('node:sqlite')
for (const p of ['Library/Application Support/orca/agy-sessions/s1/conversations/o.db', '.gemini/antigravity/conversations/g.db', '.local/share/opencode/opencode.db', 'Library/Application Support/orca/agent-session-domain.db', 'Library/Application Support/orca/orchestration.db', 'Library/Application Support/orca/bot-items.sqlite']) { put(p); new DatabaseSync(join(HOME, p)).close() }
{ const db = new DatabaseSync(join(HOME, 'Library/Application Support/orca/agent-session-domain.db')); db.exec('CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT)'); db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run('home-1', JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 's1' } }] })); db.close() }

// Every file opened from here on, by what it is. A folder that is listed counts too: that is reading as well.
const KINDS: [RegExp, string][] = [[/\.claude\/projects/, 'claude chats'], [/\.codex\/sessions/, 'codex chats'], [/\.gemini\//, 'gemini chats'], [/agy-sessions/, 'gemini chats of Orca'], [/opencode/, 'opencode'], [/\.claude\.json$/, 'claude plan'], [/orca-usage-readings/, 'readings']]
const opened = new Set<string>()
const note = (p: any) => { const k = typeof p === 'string' && p.startsWith(HOME) && KINDS.find(([re]) => re.test(p)); if (k) opened.add(k[1]) }
for (const f of ['openSync', 'readFileSync', 'readdirSync', 'open', 'readFile', 'createReadStream'] as const) { const real: any = (fs as any)[f]; (fs as any)[f] = (p: any, ...a: any[]) => { note(p); return real(p, ...a) } }
const sqlite: any = process.getBuiltinModule('node:sqlite'), RealDb = sqlite.DatabaseSync
sqlite.DatabaseSync = class extends RealDb { constructor(p: any, ...a: any[]) { note(p); super(p, ...a) } }
// No Tailscale, no browser view; the worker's one-minute look is run by hand.
;(os as any).networkInterfaces = () => ({})
syncBuiltinESMExports()
const main: any = await import('./worker.mjs'), { REMAINING_USAGE_FILE } = await import('./paths.mjs') as any
const { check, reads, withoutPrompts }: any = (globalThis as any).BotPrefs
assert.ok(REMAINING_USAGE_FILE.startsWith(HOME), 'the made-up home is in use')

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const until = async (f: () => any, what: string, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(15)) if (await f()) return; throw Error('never: ' + what) }
const programs = () => { try { return [...new Set(fs.readFileSync(CALLS, 'utf8').split('\n').filter(l => /^agy|account list/.test(l)).map(l => l.replace(' --json', '')))].sort() } catch { return [] } }
const forget = () => { opened.clear(); rmSync(CALLS, { force: true }) }
const inUse = (on: boolean) => on ? put('.config/bot-control/remaining-usage.json', '{}') : rmSync(REMAINING_USAGE_FILE, { force: true })
const layout = (v: any) => v ? put('.config/bot-control/layout.json', JSON.stringify({ v: 1, ...v })) : rmSync(join(HOME, '.config/bot-control/layout.json'), { force: true })
const written = () => { try { return JSON.parse(fs.readFileSync(REMAINING_USAGE_FILE, 'utf8')) } catch { return null } }

// The worker with a storage that is a plain Map of JSON texts. bad: a call that is refused. gone: its file cannot be read, and then
// it answers as Orca's own does: get null, keys [], and only set throws.
async function start(stored: Record<string, any> = {}, { bad = () => false as any, gone = (_how: string) => false } = {}) {
  const store = new Map(Object.entries(stored).map(([k, v]) => [k, JSON.stringify(v)])), handlers: any = {}, posts: any[] = [], looks: any[] = [], given = globalThis.setInterval, warn = console.warn, info = console.info
  let event: any = () => {}
  console.warn = console.info = () => {}
  globalThis.setInterval = ((f: any, ms: any, ...a: any[]) => { if (ms === main.REMAINING_LOOK_MS) looks.push(f); return given(f, ms, ...a) }) as any
  const no = (k: string, how: string) => { if (bad(k, how)) throw Error('storage') }
  try {
    main.default({ panels: { handle: (n: string, f: any) => { handlers[n] = f }, post: (_: string, v: any) => posts.push(JSON.parse(JSON.stringify(v))) }, events: { on: (_: string, f: any) => { event = f } },
      storage: { get: async (k: string) => { no(k, 'get'); if (gone('get')) return null; return store.has(k) ? JSON.parse(store.get(k)!) : null }, set: async (k: string, v: any) => { no(k, 'set'); if (gone('set')) throw Error('storage file exists but could not be read; refusing to overwrite it'); store.set(k, JSON.stringify(v)) }, delete: async (k: string) => { store.delete(k) }, keys: async () => { no('', 'keys'); if (gone('keys')) return []; return [...store.keys()] } },
      settings: { get: async () => null, onDidChange: () => {} } })
  } finally { globalThis.setInterval = given }
  await wait(30)
  const ask = (n: string, input: any = {}, panelId = 'local') => handlers[n](input, { signal: new AbortController().signal, panel: { id: panelId } })
  return { store, posts, ask, event: () => event({}), look: () => looks[0](), text: () => [...store.entries()].map(e => e.join('=')).join('\n'),
    stop: async () => { await main.deactivate(); console.warn = warn; console.info = info } }
}
const WAYS: Record<string, (w: any) => any> = {
  'the panel': w => w.ask('usage'),
  Reload: w => w.ask('usage', { force: true }),
  'the first event': w => w.event(),
  'the timer': w => w.look()
}
const choice = (more: any) => ({ 'prefs:v1': { ...check(null), ...more } })
const settle = async () => { let last = ''; await until(async () => { const s = [...opened].join() + programs().join(); await wait(350); const same = s === last && s === [...opened].join() + programs().join(); last = s; return same }, 'quiet') }

const ALL = ['claude chats', 'claude plan', 'codex chats', 'gemini chats', 'gemini chats of Orca', 'opencode', 'readings']
const WANT: Record<string, { files: string[], programs: string[] }> = {
  full: { files: ALL, programs: ['agy usage', 'orca account list'] },
  limits: { files: ['claude plan', 'readings'], programs: ['agy usage', 'orca account list'] },
  off: { files: [], programs: [] }
}
for (const [usage, want] of Object.entries(WANT)) for (const [way, go] of Object.entries(WAYS)) test(`usage ${usage}, by ${way}: only these files and programs`, async () => {
  inUse(true); layout(null); forget()
  const w = await start(choice({ usage, prompts: 'off' }))
  try {
    await go(w); await settle()
    assert.deepEqual([...opened].sort(), want.files); assert.deepEqual(programs(), want.programs)
    const file = written()
    if (usage === 'off') assert.deepEqual(file, {}, 'not written any more')
    else { assert.equal(file.sources.antigravity_gemini.remaining_percent, 59); assert.equal(file.sources.claude_api_credit.readable, false) }
  } finally { await w.stop() }
})

test('without remaining-usage.json nothing is read before a panel asks, and none is made', async () => {
  inUse(false); layout(null); forget()
  const w = await start(choice({ prompts: 'off' }))
  try {
    w.event(); w.look(); await settle(); assert.deepEqual([[...opened], programs()], [[], []])
    assert.ok((await w.ask('usage')).models); await settle(); assert.deepEqual([...opened].sort(), ALL); assert.equal(written(), null)
  } finally { await w.stop() }
  // The layout file can ask for it, or forbid it though it is there.
  layout({ usage: { remainingFile: true } }); const a = await start(choice({ prompts: 'off' }))
  try { a.look(); await until(written, 'written where the layout file says so') } finally { await a.stop() }
  layout({ usage: { remainingFile: false } }); inUse(true); forget(); const b = await start(choice({ prompts: 'off' }))
  try { b.event(); b.look(); await settle(); assert.deepEqual([[...opened], programs(), written()], [[], [], {}]) } finally { await b.stop() }
})

// Inspect the wire data as well as the formatter used by the panel. Include legacy
// strings so an extra untranslated line cannot slip past the no-flicker checks.
type FileNotice = {key: 'remaining' | 'write', code: string, file?: string}
const fileNotes = (warnings: FileNotice[]) => warnings.filter(w =>
  w.key === 'remaining' || w.key === 'write' || /remainingFile|remaining-usage|written/.test(String(w)))
function checkNotice(notice: FileNotice, english: string, korean: string) {
  const lang = (globalThis as any).BotState.i18n.create()
  for (const [tag, text] of [['en', english], ['ko', korean], ['en', english]]) {
    lang.choose(tag)
    assert.equal(lang.warning(notice), text)
  }
}

test('the layout file names another place for remaining-usage.json: only there is it written; a place that may not be is told on the screen', async () => {
  const OTHER = '.config/other-tool/remaining-usage.json', other = () => { try { return JSON.parse(fs.readFileSync(join(HOME, OTHER), 'utf8')) } catch { return null } }
  inUse(true); layout({ usage: { remainingFile: '~/' + OTHER } }); const a = await start(choice({ prompts: 'off' }))
  try {
    a.look(); await until(other, 'written at the place it names'); assert.deepEqual(written(), {}, 'and not at the usual one'); assert.ok(other().sources.codex); assert.equal((await a.ask('prefs')).remaining, true)
    // The layout file goes: the place it named last holds.
    layout(null); fs.writeFileSync(join(HOME, OTHER), '{}'); await a.ask('usage', { force: true }); await until(() => other()?.sources, 'still there'); assert.deepEqual(written(), {})
  } finally { await a.stop() }
  const told = async (remainingFile: string) => { layout({ usage: { remainingFile } }); const w = await start(choice({ prompts: 'off' })); try { w.look(); await w.ask('usage', { force: true }); await settle(); return [fileNotes((await w.ask('snapshot', { force: true })).warnings), (await w.ask('prefs')).remaining] } finally { await w.stop() } }
  const outside = await told('~/../x.json')
  assert.deepEqual(outside, [[{key: 'remaining', code: 'inside'}], false])
  checkNotice(outside[0][0], 'layout.json: usage.remainingFile must be a .json file inside your home folder',
    'layout.json의 usage.remainingFile에는 홈 폴더 안의 .json 파일을 지정하세요.')
  put('.config/other-tool/theirs.json', '{"theme":"dark"}')
  const occupied = await told('~/.config/other-tool/theirs.json')
  assert.deepEqual(occupied, [[{key: 'remaining', code: 'occupied'}], false])
  checkNotice(occupied[0][0], 'layout.json: usage.remainingFile already holds something else, so it is left alone',
    'layout.json의 usage.remainingFile에 지정한 파일에 다른 데이터가 있어 그대로 두었습니다.')
  assert.equal(fs.readFileSync(join(HOME, '.config/other-tool/theirs.json'), 'utf8'), '{"theme":"dark"}'); assert.deepEqual(written(), {}); layout(null); inUse(false)
})

test('remaining-usage.json that cannot be written is told at once in the same line, without flicker, until it can or Usage is off', async () => {
  const dir = join(HOME, '.config/shut'); fs.mkdirSync(dir, { recursive: true }); inUse(false); layout({ usage: { remainingFile: '~/.config/shut/left.json' } }); fs.chmodSync(dir, 0o555)
  // As a panel asks: never forced, so the answer is the one read a moment ago. posts: what an open panel hears.
  const w = await start(choice({ prompts: 'off' })), says = async () => fileNotes((await w.ask('snapshot')).warnings), posts = () => w.posts.filter(p => p.warnings).map(p => fileNotes(p.warnings)), go = async () => { await w.ask('usage', { force: true }); await settle() }
  try {
    assert.deepEqual(await says(), []); await go(); const LINE = {key: 'write', file: 'usage.remainingFile', code: 'denied'}
    assert.deepEqual([await says(), posts()], [[LINE], [[LINE]]], 'said, and an open panel told')
    checkNotice(posts()[0][0], 'layout.json: usage.remainingFile could not be written: its folder does not allow it',
      'layout.json: usage.remainingFile 쓰기 실패 · 해당 폴더에 쓸 수 없습니다.')
    for (let i = 0; i < 3; i++) { await go(); assert.deepEqual(await says(), [LINE], 'it stays') } assert.equal(posts().length, 1, 'and is told once')
    await w.ask('snapshot', { force: true }); assert.deepEqual(await says(), [LINE], 'also after a whole read')
    fs.chmodSync(dir, 0o755); await go(); assert.deepEqual([await says(), posts()], [[], [[LINE], []]]); assert.ok(fs.existsSync(join(dir, 'left.json')))
    fs.chmodSync(dir, 0o555); await go(); assert.deepEqual(await says(), [LINE]); await w.ask('setPrefs', { usage: 'off' }); assert.deepEqual([await says(), posts().at(-1)], [[], []], 'nothing is written with Usage off, so nothing is said')
    await w.ask('setPrefs', { usage: 'full' }); await go(); assert.deepEqual(await says(), [LINE], 'and again when it is on')
    const n = posts().length, held = w.posts.length; await w.ask('setPrefs', { usage: 'limits' }); assert.deepEqual([await says(), posts().slice(n).filter(p => !p.length)], [[LINE], []], 'between the two that read it stays'); await w.ask('setPrefs', { usage: 'full' }); assert.deepEqual([await says(), posts().slice(n).filter(p => !p.length)], [[LINE], []]); assert.ok(w.posts.length > held); await go()
    // The usual place has no field to name.
    layout(null); inUse(true); layout({}); fs.chmodSync(join(HOME, '.config/bot-control'), 0o555); await w.ask('snapshot', { force: true }); await go()
    const usual = await says()
    assert.deepEqual(usual, [{key: 'write', file: 'remaining-usage.json', code: 'denied'}])
    checkNotice(usual[0], 'remaining-usage.json could not be written: its folder does not allow it',
      'remaining-usage.json 쓰기 실패 · 해당 폴더에 쓸 수 없습니다.')
  } finally { fs.chmodSync(dir, 0o755); fs.chmodSync(join(HOME, '.config/bot-control'), 0o755); await w.stop(); layout(null); inUse(false) }
})

test('how agy is asked is up to the layout file; an odd value there means not at all', async () => {
  inUse(false)
  for (const [askGemini, want] of [['no', []], ['limits', ['agy usage']], ['limits and plan', ['agy acp', 'agy usage']], ['often', []]] as any) {
    layout({ usage: { askGemini } }); forget()
    const w = await start(choice({ prompts: 'off' }))
    try { await w.ask('usage'); await settle(); assert.deepEqual(programs().filter(p => p.startsWith('agy')), want, askGemini) } finally { await w.stop() }
  }
  layout(null)
})

test('Gemini limits and paired computers turned off in the settings: from the next read on neither agy nor another computer is asked; on brings them back', async () => {
  inUse(false); layout({ note: 'mine' }); const calls = () => { try { return fs.readFileSync(CALLS, 'utf8') } catch { return '' } }, file = () => JSON.parse(fs.readFileSync(join(HOME, '.config/bot-control/layout.json'), 'utf8'))
  // A computer that is paired, with a bot of its own.
  const plain = fs.readFileSync(join(HOME, 'bin/orca'), 'utf8'); put('bin/orca', plain.replace('"name":"helper"}]', '"name":"helper"}],"clients":[{"name":"Other","bots":[{"id":"00000000-0000-4000-8000-000000000002","name":"far-helper"}]}]').replace('"environments":[]', '"environments":[{"id":"env-1","name":"Other"}]'), 0o755); assert.match(fs.readFileSync(join(HOME, 'bin/orca'), 'utf8'), /far-helper[^]*env-1/)
  // Where a bot lives is asked every 5 minutes at most (peers.mjs): each read here comes later than that, so that not asked means it may not be.
  const real = Date.now; let ahead = 0; Date.now = () => real() + ahead
  const w = await start(choice({ prompts: 'off' })), set = async (change: any) => { const r = await w.ask('setLayout', { rev: (await w.ask('layoutForm')).form.rev, change: { op: 'read', ...change } }); assert.equal(r.ok, true); return r.form.read }
  const read = async () => { await settle(); forget(); ahead += 301000; await w.ask('snapshot', { force: true }); await w.ask('usage', { force: true }); await settle(); return [/^agy usage/m.test(calls()), /^agy acp/m.test(calls()), /environment/.test(calls())] }
  try {
    assert.deepEqual(await read(), [true, false, true])
    // The panel is told of new usage by itself, when Gemini's choice changed and only then.
    const news = () => w.posts.filter((v: any) => v.usage === true).length, had = news(); await set({ otherComputers: false }); await set({ otherComputers: true }); await settle(); assert.equal(news(), had)
    await set({ askGemini: 'no' }); await until(() => news() > had, 'new usage after Off'); await settle(); forget(); await set({ askGemini: 'limits' }); await until(() => /^agy usage/m.test(calls()), 'agy asked at once'); await settle()
    assert.deepEqual(await set({ askGemini: 'no' }), { askGemini: 'no', askGrok: 'no', otherComputers: true }); assert.deepEqual(await read(), [false, false, true])
    assert.deepEqual(await set({ otherComputers: false }), { askGemini: 'no', askGrok: 'no', otherComputers: false }); assert.deepEqual(await read(), [false, false, false]); assert.deepEqual(file(), { v: 1, note: 'mine', read:{prompts:'off'}, usage: { askGemini: 'no' }, otherComputers: false })
    await set({ askGemini: 'limits and plan' }); await set({ otherComputers: true }); assert.deepEqual(await read(), [true, true, true])
    assert.equal((await w.ask('setLayout', { rev: (await w.ask('layoutForm')).form.rev, change: { op: 'read', askGemini: 'often' } })).ok, false)
    assert.equal((await w.ask('setLayout', { rev: (await w.ask('layoutForm')).form.rev, change: { op: 'read', askGrok: 'always' } })).ok, false)
    // A value put there by hand that nobody understands is Off, on the screen too.
    layout({ usage: { askGemini: 'often', askGrok: 'always' }, otherComputers: 'yes' }); assert.deepEqual((await w.ask('layoutForm')).form.read, { askGemini: 'no', askGrok: 'no', otherComputers: false }); assert.deepEqual(await read(), [false, false, false])
  } finally { await w.stop(); layout(null); put('bin/orca', plain, 0o755); Date.now = real }
})

test('a choice that cannot be read, or is not known, reads nothing', async () => {
  inUse(true); layout(null)
  const cases: [string, any, any][] = [['storage fails', choice({}), { bad: (k: string, how: string) => how === 'get' && k === 'prefs:v1' }], ['unknown values', choice({ usage: 'some', prompts: 7 }), {}], ['no object', { 'prefs:v1': 'on' }, {}], ['choices missing', { 'prefs:v1': { v: 1, theme: 'dark' } }, {}]]
  for (const [name, stored, more] of cases) {
    forget(); const w = await start(stored, more)
    try {
      w.event(); w.look(); const u = await w.ask('usage', { force: true }), s = await w.ask('snapshot'); await settle()
      assert.deepEqual([[...opened], programs()], [[], []], name); assert.deepEqual(u, { missing: 'unsure' }, name)
      assert.deepEqual([s.promptsOff, s.flows.length], [true, 0], name)
    } finally { await w.stop() }
  }
})

test('limits only shows the same bars as everything', async () => {
  inUse(false); layout(null); const got: any[] = []
  for (const usage of ['full', 'limits']) { const w = await start(choice({ usage })); try { await w.ask('usage'); await settle(); got.push(await w.ask('usage')) } finally { await w.stop() } }
  const bars = (u: any) => u.limits.map((l: any) => [l.provider, l.window, l.left]).sort()
  assert.ok(bars(got[0]).length >= 5); assert.deepEqual(bars(got[1]), bars(got[0])); assert.deepEqual(got[1].plans, got[0].plans)
  assert.ok(got[0].models.length); assert.deepEqual([got[1].models, got[1].agents, got[1].only], [[], [], 'limits'])
})

test('usage off: what was stored goes, also a save on its way, and stays gone after a restart; on brings it back', async () => {
  inUse(true); layout({ usage: { askGemini: 'limits and plan' } })
  const w = await start(choice({ prompts: 'off' }))
  try {
    await w.ask('usage'); await until(() => [...w.store.keys()].some(k => k.startsWith('usage:v1')), 'usage stored'); await until(() => w.store.has('agyPlan:v1'), 'plan stored')
    // In the middle of a read.
    const run = w.ask('usage', { force: true }); assert.equal((await w.ask('setPrefs', { usage: 'off' })).prefs.usage, 'off')
    assert.ok(w.posts.some((p: any) => p.usage === 'chosen'), 'the panels hear of it at once'); await run
    await settle(); await wait(200)
    assert.deepEqual([...w.store.keys()].filter(k => /usage:/.test(k)), []); assert.equal(JSON.parse(w.store.get('agyPlan:v1') || '{}').name, undefined, 'no plan name'); assert.deepEqual(await w.ask('usage'), { missing: 'off' })
  } finally { await w.stop() }
  assert.deepEqual([...w.store.keys()].filter(k => /usage:/.test(k)), [], 'nor by the save at the end')
  forget(); const again = await start(Object.fromEntries([...w.store].map(([k, v]) => [k, JSON.parse(v)])))
  try {
    again.event(); again.look(); await again.ask('usage'); await settle(); assert.deepEqual([[...opened], programs()], [[], []])
    await again.ask('setPrefs', { usage: 'full' }); assert.ok((await again.ask('usage')).models.length, 'back')
    await until(() => [...again.store.keys()].some(k => k.startsWith('usage:v1')), 'stored again')
  } finally { await again.stop() }
  layout(null)
})

test('the browser drops a preview even if the worker includes it', async () => {
  const { createWebView } = await import('./web.mjs')
  const view = createWebView()
  for (const promptsOff of [false, true, undefined]) {
    const data = { schema: 2, bots: ['b'], promptsOff, lastSaid: { b: 'private preview' } }
    for (const v of [view.reply('snapshot', data), view.reply('saved', data), view.post('live', data)]) {
      assert.equal(v?.lastSaid, undefined)
      assert.ok(!JSON.stringify(v).includes('private preview'))
    }
    assert.equal(data.lastSaid.b, 'private preview')
  }
})

test('last chat words are only returned to Detailed, never stored or broadcast', async () => {
  inUse(false); layout(null)
  const w = await start(choice({usage:'off',prompts:'on'}))
  try {
    const read = (listLook?:string) => w.ask('snapshot',{listLook})
    assert.ok(!JSON.stringify(await read()).includes('First line'))
    for(const listLook of ['compact','first','detailed','first']) {
      await w.ask('setPrefs',{listLook})
      const s=await read(listLook)
      const browser=await w.ask('snapshot',{listLook:'detailed'},'web')
      assert.ok(!Object.hasOwn(browser,'lastSaid'))
      assert.ok(!JSON.stringify(browser).includes('First line'))
      assert.ok(!JSON.stringify(s).includes('Private second line'))
      if(listLook==='detailed') {
        assert.deepEqual(Object.values(s.lastSaid),['First line '+'z'.repeat(149)])
        assert.ok(!JSON.stringify((globalThis as any).BotState.forSaving(s)).includes('First line'))
        assert.ok(!JSON.stringify(await read('compact')).includes('First line'))
      } else assert.ok(!JSON.stringify(s).includes('First line'))
    }
    await w.ask('setPrefs',{listLook:'detailed',prompts:'off'})
    assert.ok(!JSON.stringify(await read('detailed')).includes('First line'))
  } finally {await w.stop()}
  assert.ok(!w.text().includes('First line'))
  assert.ok(!JSON.stringify(w.posts).includes('First line'))
})

test('prompts off: no chat is opened for them and no text is left in what is stored, sent or posted; on brings them back', async () => {
  inUse(false); layout(null); forget()
  const w = await start(choice({ usage: 'off' })), said = (s: any) => s.flows.filter((f: any) => JSON.stringify(f).includes(SECRET)).length
  try {
    const s = await w.ask('snapshot'); assert.equal(said(s), 1, 'shown while on'); assert.deepEqual([...opened], ['claude chats'])
    await until(() => w.text().includes(SECRET), 'the map is saved with it')
    // A panel that saves its own copy just then is cleaned after it.
    const old = JSON.parse(w.store.get('lastSnapshot')!)
    w.posts.length = 0; await w.ask('setPrefs', { prompts: 'off' }); w.store.set('lastSnapshot', JSON.stringify(old))
    assert.ok(w.posts.some((p: any) => p.promptsOff === true))
    await until(() => !w.text().includes(SECRET), 'cleaned', main.CLEAN_AGAIN_MS + 2000); assert.ok(!w.store.has('promptLines:v1'))
    forget(); const off = await w.ask('snapshot', { force: true }); await settle()
    assert.deepEqual([said(off), off.promptsOff, [...opened]], [0, true, []]); assert.ok(!JSON.stringify(w.posts).includes(SECRET))
  } finally { await w.stop() }
  assert.ok(!w.text().includes(SECRET), 'after the save at the end')
  forget(); const again = await start(Object.fromEntries([...w.store].map(([k, v]) => [k, JSON.parse(v)])))
  try {
    assert.equal(said(await again.ask('snapshot')), 0); await settle(); assert.deepEqual([...opened], [])
    await again.ask('setPrefs', { prompts: 'on' }); assert.equal(said(await again.ask('snapshot', { force: true })), 1, 'the last day is back')
  } finally { await again.stop() }
})

test('the line for new installs: only where nothing was stored before, until it is answered', async () => {
  inUse(false); layout(null)
  const intro = async (stored: any) => { const w = await start(stored); try { return (await w.ask('prefs')).intro } finally { await w.stop() } }
  assert.equal(await intro({}), true); assert.equal(await intro({ uiState: { v: 1 } }), true, 'the panel may have saved its view first')
  for (const k of ['lastSnapshot', 'usage:v1', 'answers', 'webWindows']) assert.equal(await intro({ [k]: {} }), false, 'an update: ' + k)
  const w = await start({}); try { assert.equal((await w.ask('setPrefs', { theme: 'dark' })).intro, true); assert.equal((await w.ask('setPrefs', { seen: true })).intro, false) } finally { await w.stop() }
  assert.equal(await intro(Object.fromEntries([...w.store].map(([k, v]) => [k, JSON.parse(v)]))), false)
})

test('choices: what a stored value means, and Reset leaves alone what is read', async () => {
  assert.deepEqual(reads(check(null)), { usage: 'full', prompts: true }); assert.deepEqual(reads(null), { usage: 'off', prompts: false })
  assert.equal(check({ theme: 'pink', usage: 'full', prompts: 'on' }).theme, 'orca')
  assert.deepEqual(withoutPrompts({ flows: [{ id: 'p:1' }, { id: 'msg_1' }] }), { flows: [{ id: 'msg_1' }] })
  const w = await start(choice({ usage: 'limits', prompts: 'off', theme: 'dark', motion: 'calm', allTab: 'off' }))
  try {
    const r = await w.ask('setPrefs', { reset: true }); assert.deepEqual(r.prefs, { ...check(null), usage: 'limits', prompts: 'off' })
    assert.deepEqual((await w.ask('setPrefs', { theme: 'pink', other: 1 })).prefs, r.prefs, 'an odd value changes nothing')
  } finally { await w.stop() }
})

// ---- A storage whose file cannot be read ----
const OFF = { usage: 'off', prompts: 'off', theme: 'dark' }, kept = (w: any) => JSON.parse(w.store.get('prefs:v1') || 'null')
test('Off stays Off when the storage cannot be read at start, whichever of its answers fail, and whatever else is pressed meanwhile', async () => {
  inUse(true); layout(null)
  for (const fails of [['get'], ['get', 'keys'], ['get', 'keys', 'set']]) {
    let down = true; forget(); const name = fails.join(), w = await start(choice(OFF), { gone: how => down && fails.includes(how) })
    try {
      w.event(); w.look(); const p = await w.ask('prefs'); assert.deepEqual([p.known, p.prefs], [false, { usage: null, prompts: null }], name)
      for (const c of [{ theme: 'light' }, { seen: true }, { reset: true }]) assert.equal((await w.ask('setPrefs', c)).ok, false, name)
      assert.deepEqual(await w.ask('usage'), { missing: 'unsure' }); await settle(); assert.deepEqual([[...opened], programs()], [[], []], name)
      assert.deepEqual(kept(w), choice(OFF)['prefs:v1'], name + ': nothing written over it')
      down = false; w.posts.length = 0; w.look(); await until(() => w.posts.some((p: any) => p.prefs?.known), 'the panels hear of it')
      assert.equal(w.posts.find((p: any) => p.prefs).prefs.prefs.theme, 'dark'); await settle(); assert.deepEqual([[...opened], programs()], [[], []], name)
    } finally { await w.stop() }
  }
})

test('an update and a new install whose storage cannot be used at first: nothing is read, and all of it as soon as it can be', async () => {
  inUse(false); layout(null)
  for (const [name, stored, fails, intro] of [['update', { answers: {} }, ['get', 'keys', 'set'], false], ['new, no write', {}, ['set'], true]] as any) {
    let down = true; forget(); const w = await start(stored, { gone: how => down && fails.includes(how) })
    try {
      assert.equal((await w.ask('prefs')).known, false, name); assert.deepEqual(await w.ask('usage'), { missing: 'unsure' }, name); await settle(); assert.deepEqual([...opened], [], name)
      down = false; w.look(); await until(async () => (await w.ask('prefs')).known, name); const p = await w.ask('prefs')
      assert.deepEqual([p.prefs, p.intro], [check(null), intro], name); assert.ok((await w.ask('usage')).models, name); assert.ok(!w.store.has('prefsProbe'), name)
    } finally { await w.stop() }
  }
})

test('choosing again while the storage cannot be read holds at once and is stored later, without touching the other choices', async () => {
  inUse(false); layout(null); let down = true
  const w = await start(choice(OFF), { gone: () => down })
  try {
    const r = await w.ask('setPrefs', { usage: 'limits' }); assert.deepEqual([r.ok, r.saved, r.prefs], [true, false, { usage: 'limits', prompts: null }])
    assert.equal((await w.ask('usage')).only, 'limits'); assert.equal(kept(w).usage, 'off')
    down = false; w.look(); await until(() => kept(w).usage === 'limits', 'stored'); assert.deepEqual(kept(w), { ...choice(OFF)['prefs:v1'], v: 1, migrated:true, usage: 'limits' })
  } finally { await w.stop() }
})

test('Off that could not be stored is said to be unsaved, is stored at the next look or when the worker stops, and holds for the next worker', async () => {
  inUse(false); layout(null)
  for (const by of ['the look', 'the stop', 'a second press']) {
    let down = false; const w = await start(choice({ prompts: 'off' }), { gone: how => down && how === 'set' })
    try {
      await w.ask('prefs'); down = true; const r = await w.ask('setPrefs', { usage: 'off' }); assert.deepEqual([r.ok, r.saved, r.prefs.usage], [true, false, 'off'], by)
      assert.equal((await w.ask('prefs')).saved, false); assert.deepEqual(await w.ask('usage'), { missing: 'off' }); down = false; w.posts.length = 0
      if (by === 'the look') { w.look(); await until(() => w.posts.some((p: any) => p.prefs?.saved === true), 'the panels hear of it') }
      if (by === 'a second press') assert.equal((await w.ask('setPrefs', { usage: 'off' })).saved, true)
    } finally { await w.stop() }
    assert.equal(kept(w).usage, 'off', by)
  }
})

test('prompts off and the worker stopped at once: the saved map has none left', async () => {
  inUse(false); layout(null)
  const map = { schema: 2, at: 1, bots: [], flows: [{ id: 'p:1', title: SECRET }], promptsAvailable: true }, w = await start({ ...choice({ usage: 'off' }), lastSnapshot: map })
  const pressed = w.ask('setPrefs', { prompts: 'off' }); await pressed; w.store.set('lastSnapshot', JSON.stringify(map)); await w.stop()
  assert.ok(!w.text().includes(SECRET))
})

test('while the layout file is gone, remaining-usage.json keeps what it last said of usage, in the same worker and in a new one', async () => {
  inUse(true); const said = { usage: { apiCredit: { monthlyUsd: 50, since: '2026-01-05T00:00:00Z' }, remainingFile: true, notes: { harbor_trial: { ends: '2027-03-01', note: 'ends then' } } } }
  layout(said); const parts = () => { const s = written()?.sources; return s && [s.claude_api_credit.budget_usd, s.claude_api_credit.period_start, s.harbor_trial?.ends] }
  const w = await start(choice({ prompts: 'off' })); let want: any
  try {
    await w.ask('snapshot'); await w.ask('usage', { force: true }); await until(() => parts()?.[0] === 50, 'written'); want = parts()
    layout(null); put('.config/bot-control/remaining-usage.json', '{}'); await w.ask('usage', { force: true }); await until(parts, 'written again'); assert.deepEqual(parts(), want); assert.equal((await w.ask('usage')).credit, null, 'the panel shows no credit')
  } finally { await w.stop() }
  put('.config/bot-control/remaining-usage.json', '{}')
  const next = await start(Object.fromEntries([...w.store].map(([k, v]) => [k, JSON.parse(v)])))
  try { await next.ask('usage', { force: true }); await until(parts, 'by a new worker'); assert.deepEqual(parts(), want) } finally { await next.stop(); inUse(false) }
})

test('the worker stores the last good layout for the next one, and a map made while the file is broken replaces no saved map', async () => {
  const file = { projects: [{ id: 'shop', name: 'Shop' }] }, saved = (w: any) => JSON.parse(w.store.get('lastSnapshot') || 'null'), titles = (s: any) => s.layout.projects.map((p: any) => p.title)
  layout(file); const a = await start(choice({ usage: 'off', prompts: 'off' })); let kept: any
  try { assert.deepEqual(titles(await a.ask('snapshot', { force: true })), ['Shop']); await until(() => a.store.has('lastLayout'), 'the layout is stored'); kept = JSON.parse(a.store.get('lastLayout')!) } finally { await a.stop() }
  assert.match(kept.text, /Shop/); assert.deepEqual(titles(saved(a)), ['Shop'])
  put('.config/bot-control/layout.json', '{'); const b = await start({ ...choice({ usage: 'off', prompts: 'off' }), lastLayout: kept })
  try { assert.deepEqual(titles(await b.ask('snapshot', { force: true })), ['Shop'], 'from the storage') } finally { await b.stop() }
  const old = { at: 1, mark: 'the saved map' }, c = await start({ ...choice({ usage: 'off', prompts: 'off' }), lastSnapshot: old })
  try { assert.deepEqual(titles(await c.ask('snapshot', { force: true })), []) } finally { await c.stop() }
  assert.deepEqual(saved(c), old); layout(null)
})

test('usageBot reads no session files when usage is off or limits, and returns breakdown without prompt text when full', async () => {
  inUse(false); layout(null)
  for (const usage of ['off', 'limits'] as const) {
    layout(null); forget()
    const w = await start(choice({ usage, prompts: 'off' }))
    try {
      const r = await w.ask('usageBot', { bot: BOT, range: '24h' })
      assert.equal(r.missing, usage)
      await settle()
      assert.deepEqual([...opened], [], `usageBot with usage=${usage} opens no files`)
      assert.deepEqual(programs(), [], `usageBot with usage=${usage} runs no programs`)
    } finally { await w.stop() }
  }
  layout(null); forget()
  const w = await start(choice({ usage: 'full', prompts: 'off' }))
  try {
    await w.ask('snapshot'); await w.ask('usage')
    const r = await w.ask('usageBot', { bot: BOT, range: '24h' })
    assert.equal(r.bot, BOT)
    assert.ok(!JSON.stringify(r).includes(SECRET), 'usageBot never includes prompt text')
    assert.ok(r.total > 0 && r.chats.length >= 1)
  } finally { await w.stop() }
})
