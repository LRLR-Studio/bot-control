// Where remaining-usage.json may be written when the layout file names a place for it (paths.mjs remainingFileAt), in a home
// folder made up here.
import { assert, test } from 'orca/testing'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './layout.js'
const { remainingFileAt, REMAINING_USAGE_FILE }: any = await import('./paths.mjs')
const { buildRemainingUsage, writeRemainingUsage }: any = await import('./usage.mjs')
const INSIDE = { file: '', problem: 'must be a .json file inside your home folder' }

const inHome = (f: (home: string, outside: string) => void) => () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'bc-remaining-'))), home = join(top, 'home'), outside = join(top, 'outside')
  mkdirSync(home); mkdirSync(outside); try { f(home, outside) } finally { rmSync(top, { recursive: true, force: true }) }
}

test('a .json inside the home folder is the place, written with ~ or in full, also in a folder that is not there yet', inHome(home => {
  for (const said of ['~/.config/other-tool/remaining-usage.json', join(home, '.config/other-tool/remaining-usage.json')]) assert.deepEqual(remainingFileAt(said, home), { file: join(home, '.config/other-tool/remaining-usage.json'), problem: '' }, said)
  const { file } = remainingFileAt('~/a b/c/left.json', home); writeRemainingUsage({ version: 1, sources: {} }, file)
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'a b/c/left.json'), 'utf8')), { version: 1, sources: {} })
  assert.deepEqual(remainingFileAt('~/a b/c/left.json', home), { file, problem: '' }, 'and again over its own')
}))

test('outside the home folder, "..", or another kind of file: no place', inHome((home, outside) => {
  for (const said of [join(outside, 'x.json'), home + 'x/x.json', '~/../outside/x.json', home + '/../outside/x.json', '~/a/../x.json', '~/./x.json', '~//x.json', '~/x.txt', '~/x.json/', '~/.json', '~/a/.json', '~', '~sam/x.json', 'x.json', '', '~/a\n.json', '~/a\0.json']) assert.deepEqual(remainingFileAt(said, home), INSIDE, JSON.stringify(said))
}))

test('a link that leads out of the home folder is not followed; one that stays inside is', inHome((home, outside) => {
  symlinkSync(outside, join(home, 'out')); writeFileSync(join(outside, 'x.json'), '{}'); symlinkSync(join(outside, 'x.json'), join(home, 'x.json'))
  for (const said of ['~/out/new.json', '~/out/deep/new.json', '~/out/x.json', '~/x.json']) assert.deepEqual(remainingFileAt(said, home), INSIDE, said)
  symlinkSync(join(outside, 'not-there.json'), join(home, 'lost.json')); assert.equal(remainingFileAt('~/lost.json', home).file, '')
  mkdirSync(join(home, 'real')); symlinkSync(join(home, 'real'), join(home, 'in')); assert.deepEqual(remainingFileAt('~/in/x.json', home), { file: join(home, 'real/x.json'), problem: '' })
  writeFileSync(join(home, 'real/notes.txt'), ''); symlinkSync(join(home, 'real/notes.txt'), join(home, 'notes.json')); assert.deepEqual(remainingFileAt('~/notes.json', home), INSIDE, 'a link to another kind of file')
  assert.ok(!existsSync(join(outside, 'new.json')))
}))

test('a file that holds something else is left alone; an empty one and an empty object are there to be filled', inHome(home => {
  const at = (text: string) => { writeFileSync(join(home, 'x.json'), text); return remainingFileAt('~/x.json', home) }
  for (const text of ['', '\n', '{}', '{ "version": 1, "sources": {} }']) assert.equal(at(text).problem, '', text)
  for (const text of ['{"name":"shop"}', '[]', '{"version":1}', 'not json', 'null', ' '.repeat(1 << 20) + '{}']) assert.deepEqual(at(text), { file: '', problem: 'already holds something else, so it is left alone' }, text.slice(0, 20))
  mkdirSync(join(home, 'dir.json')); assert.equal(remainingFileAt('~/dir.json', home).problem, 'is not a plain file')
  assert.equal(remainingFileAt('~/x.json/y.json', home).file, '')
}))

test('the layout file takes "auto", true, false and a .json path; anything else counts as no and is told', () => {
  const read = (remainingFile: any) => { const l = (globalThis as any).BotLayout.read({ v: 1, usage: { remainingFile } }); return [l.usage.remainingFile, l.odd] }
  for (const v of ['auto', true, false, '~/.config/x/remaining-usage.json', '/a/b.json']) assert.deepEqual(read(v), [v, []])
  for (const v of ['', 'x.json', '~/x.txt', 'Auto', 1, null, [], '~/' + 'a'.repeat(1000) + '.json']) assert.deepEqual(read(v), [false, ['usage.remainingFile']], JSON.stringify(v).slice(0, 30))
})

test('remaining-usage.json keeps its exact path, shape and contents even when other providers and pace fields exist', () => {
  assert.ok(REMAINING_USAGE_FILE.endsWith('/.config/bot-control/remaining-usage.json'))
  const now = Date.parse('2026-12-27T12:00:00Z'), hour = 3600000, day = 24 * hour
  const base = {
    at: now,
    plans: { claude: 'Max 20x', codex: 'Pro', antigravity: 'Ultra' },
    credit: { used: 18.5, limit: 50, start: now - 10 * day, resetsAt: now + 20 * day, at: now - 60000 },
    limits: [
      { provider: 'claude', window: 'session', minutes: 300, used: 19, left: 81, resetsAt: now + 3 * hour, at: now - 60000, stale: false },
      { provider: 'claude', window: 'weekly', minutes: 10080, used: 42, left: 58, resetsAt: now + 5 * day, at: now - 60000, stale: false },
      { provider: 'codex', window: 'weekly', minutes: 10080, used: 5, left: 95, resetsAt: now + 6 * day, at: now - 60000, stale: false },
      { provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 40, left: 60, resetsAt: now + 2 * hour, at: now - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: 'gemini-weekly', minutes: 10080, used: 16, left: 84, resetsAt: now + 6 * day, at: now - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: '3p-5h', minutes: 300, used: 56, left: 44, resetsAt: now + 4 * hour, at: now - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: '3p-weekly', minutes: 10080, used: 73, left: 27, resetsAt: now + 5 * day, at: now - 60000, stale: false, source: 'agy' }
    ]
  }
  const withOthers = {
    ...base,
    plans: { ...base.plans, kimi: 'Allegretto', copilot: 'Pro+', grok: 'SuperGrok', deepseek: 'API' },
    limits: [
      ...base.limits.map(l => ({ ...l, pace: { hoursLeft: 26, runsOutBeforeReset: true, ratePerHour: 1.0 } })),
      { provider: 'kimi', window: 'weekly', minutes: 10080, used: 34, left: 66, resetsAt: now + 4 * day, at: now - 60000, stale: false },
      { provider: 'copilot', window: 'monthly', minutes: 43200, used: 48, left: 52, resetsAt: now + 13 * day, at: now - 60000, stale: false },
      { provider: 'grok', window: 'weekly', minutes: 10080, used: 60, left: 40, resetsAt: now + 2 * day, at: now - 60000, stale: false }
    ],
    providers: [{ id: 'kimi', connected: true }, { id: 'copilot', connected: true }]
  }
  const creditOpt = { monthlyUsd: 50, since: now - 10 * day }
  const notes = { custom_trial: { ends: '2026-12-31', note: 'trial' } }
  const snapBase = buildRemainingUsage(base, { now, version: '1.2.0', credit: creditOpt, notes })
  const snapExtra = buildRemainingUsage(withOthers, { now, version: '1.2.0', credit: creditOpt, notes })
  assert.deepEqual(snapExtra, snapBase, 'extra providers and pace metadata must not alter remaining-usage.json')
  assert.deepEqual(Object.keys(snapBase), ['version', 'plugin_version', 'updated_at', 'sources'])
  assert.deepEqual(Object.keys(snapBase.sources), ['claude_api_credit', 'antigravity_gemini', 'antigravity_claude_gpt', 'custom_trial', 'codex', 'claude_subscription'])
  assert.equal(snapBase.version, 1)
  assert.equal(snapBase.sources.claude_api_credit.remaining_usd, 31.5)
  assert.equal(snapBase.sources.claude_subscription.remaining_percent, 58)
  assert.equal(snapBase.sources.codex.remaining_percent, 95)
  assert.equal(snapBase.sources.antigravity_gemini.remaining_percent, 60)
  assert.equal(snapBase.sources.antigravity_claude_gpt.remaining_percent, 27)
})

test('remaining-usage.json maps internal orca/agy source tags at the file boundary, preserves Fable fallback, and exposes no internal or account fields', () => {
  const now = Date.parse('2026-12-27T12:00:00Z'), hour = 3600000, day = 24 * hour
  const agg = {
    at: now,
    plans: { claude: 'Max 20x', codex: 'Pro', antigravity: 'Ultra' },
    credit: { used: 10, limit: 50, start: now - 5 * day, resetsAt: now + 25 * day, at: now - 60000 },
    limits: [
      { provider: 'claude', window: 'weekly', rawWindow: 'weekly', pool: 'primary', minutes: 10080, used: 64, left: 36, resetsAt: now + 5 * day, at: now - 60000, stale: false, source: 'orca', pace: { runsOut: true, basis: 'recent' } },
      { provider: 'claude', window: 'fableWeekly', rawWindow: 'fableWeekly', pool: 'extra', minutes: 10080, used: 3, left: 97, resetsAt: now + 5 * day, at: now - 60000, stale: false, source: 'orca' },
      { provider: 'codex', window: 'session', rawWindow: 'session', pool: 'primary', minutes: 300, used: 3, left: 97, resetsAt: now + 2 * hour, at: now - 60000, stale: false, source: 'orca' },
      { provider: 'codex', window: 'weekly', rawWindow: 'weekly', pool: 'primary', minutes: 10080, used: 0, left: 100, resetsAt: now + 5 * day, at: now - 60000, stale: false, source: 'orca' },
      { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', minutes: 300, used: 40, left: 60, resetsAt: now + 2 * hour, at: now - 60000, stale: false, source: 'agy' },
      { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', minutes: 10080, used: 16, left: 84, resetsAt: now + 6 * day, at: now - 60000, stale: false, source: 'orca' },
      { provider: 'antigravity', window: '3p-5h', pool: 'extra', minutes: 300, used: 56, left: 44, resetsAt: now + 4 * hour, at: now - 60000, stale: false, source: 'agy' }
    ]
  }
  const snap = buildRemainingUsage(agg, { now, version: '1.2.0', credit: { monthlyUsd: 50, since: now - 5 * day } })
  const s = snap.sources
  assert.deepEqual(Object.keys(s), ['claude_api_credit', 'antigravity_gemini', 'antigravity_claude_gpt', 'codex', 'claude_subscription'])
  assert.equal(s.claude_api_credit.source, 'opencode.db')
  assert.equal(s.codex.source, 'orca-usage-readings.json')
  assert.equal(s.codex.windows.session.source, 'orca-usage-readings.json')
  assert.equal(s.codex.windows.weekly.source, 'orca-usage-readings.json')
  assert.equal(s.claude_subscription.source, 'orca-usage-readings.json')
  assert.equal(s.claude_subscription.windows.weekly.source, 'orca-usage-readings.json')
  assert.equal(s.claude_subscription.windows.fableWeekly.source, 'orca-usage-readings.json')
  assert.equal(s.claude_subscription.remaining_percent, 36, 'primary weekly stays authoritative over fableWeekly')
  assert.equal(s.antigravity_gemini.five_hour.source, 'agy usage')
  assert.equal(s.antigravity_gemini.weekly.source, 'orca-usage-readings.json')
  assert.equal(s.antigravity_gemini.source, 'agy usage+orca-usage-readings.json')
  assert.equal(s.antigravity_claude_gpt.source, 'agy usage')
  // Claude Fable fallback rule preserved when no primary window is present
  const fableOnly = buildRemainingUsage({ at: now, plans: { claude: 'Max' }, limits: [agg.limits[1]] }, { now, version: '1.2.0' })
  assert.equal(fableOnly.sources.claude_subscription.remaining_percent, 97)
  assert.equal(fableOnly.sources.claude_subscription.source, 'orca-usage-readings.json')
  // No internal fields leaked
  const raw = JSON.stringify(snap)
  for (const leak of ['"orca"', '"rawWindow"', '"pool"', '"pace"', '"accountId"']) {
    assert.ok(!raw.includes(leak), 'remaining-usage.json must not leak ' + leak)
  }
})
