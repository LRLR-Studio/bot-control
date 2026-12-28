// The requests behind the settings in the real worker, with a home folder made up here and a small script in Orca's place: the map follows a change
// without another read, every window is told, showing the settings writes nothing, and what is private in the file is not sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'bc-side-'))), CALLS = join(HOME, 'calls.txt'), DIR = join(HOME, '.config/bot-control'), FILE = join(DIR, 'layout.json')
process.on('exit', () => rmSync(HOME, { recursive: true, force: true }))
const put = (path: string, text = '', mode = 0o644) => { const p = join(HOME, path); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); chmodSync(p, mode) }
Object.assign(process.env, { HOME, ORCA_CLI_COMMAND: join(HOME, 'bin/orca'), AGY_CLI_COMMAND: '/nonexistent/agy' }); for (const k of ['XDG_DATA_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_APP_RESOURCES_PATH']) delete process.env[k]
const ids = [1, 2, 3].map(n => '00000000-0000-4000-8000-00000000000' + n), names = ['SHOP-TILL', 'SHOP-CART', 'HELPER']
put('bin/orca', `#!/bin/sh
echo "$*" >> '${CALLS}'
case "$*" in
  'bot list'*) [ -f '${HOME}/slow' ] && sleep 1; echo '${JSON.stringify({ ok: true, result: { bots: ids.map((id, i) => ({ id, name: names[i] })) } })}';;
  'bot item list'*) echo '{"ok":true,"result":{"items":[],"page":{"nextCursor":null}}}';;
  'bot chats'*) echo '{"ok":true,"result":{"chats":[]}}';;
  'worktree ps'*) echo '{"ok":true,"result":{"worktrees":[]}}';;
  'orchestration inbox'*) echo '{"ok":true,"result":{"messages":[]}}';;
  'orchestration worker-list'*) echo '{"ok":true,"result":{"workers":[],"page":{"nextCursor":null}}}';;
  *) echo '{"ok":true,"result":{"automations":[],"environments":[]}}';;
esac
`, 0o755)
const main: any = await import('./worker.mjs'), { LAYOUT_DIR }: any = await import('./paths.mjs'); assert.ok(LAYOUT_DIR.startsWith(HOME), 'the made-up home is in use')
const posts: any[] = [], store: any = { 'prefs:v1': { v: 1, migrated:true, usage: 'off', prompts: 'off' } }, handlers: any = {}, copy = (v: any) => v === undefined ? undefined : JSON.parse(JSON.stringify(v))
const orca = { storage: { get: async (k: string) => copy(store[k]) ?? null, set: async (k: string, v: any) => { store[k] = copy(v) }, delete: async (k: string) => { delete store[k] }, keys: async () => Object.keys(store) },
  settings: { get: async () => '', set: async () => {} }, panels: { handle: (n: string, f: any) => { handlers[n] = f }, post: (_: string, v: any) => { posts.push(copy(v)) } }, events: { on() {} } }
// A previous start installed the managed guide. Opening settings on an
// already migrated installation must create neither layout nor backup.
const {installGuide}=await import('./guide.mjs')
const version=JSON.parse(readFileSync(new URL('../orca-plugin.json',import.meta.url),'utf8')).version
assert.equal(await installGuide(DIR,version),true)
const managed=['for-ai.md','layout.schema.json']
const original=managed.map(n=>readFileSync(join(DIR,n)))
main.default(orca); test.after(() => main.deactivate())
const ask = async (n: string, a: any = {}) => copy(await handlers[n](a, { signal: new AbortController().signal })), calls = () => existsSync(CALLS) ? readFileSync(CALLS, 'utf8').split('\n').filter(l => /^bot list/.test(l)).length : 0

test('after migration, showing settings writes nothing before reading bots', async () => {
  const { form } = await ask('layoutForm'); assert.deepEqual([form.state, form.projects, form.undo], ['none', [], '']); assert.equal(form.own, null); assert.equal((await ask('setLayout', { rev: '', change: { op: 'shared', name: 'x' } })).why, 'reading')
  const snap = await ask('snapshot'); assert.equal(snap.bots.length, 3); await ask('layoutForm'); assert.equal(existsSync(FILE), false); assert.deepEqual(readdirSync(DIR).sort(),managed); assert.deepEqual(managed.map(n=>readFileSync(join(DIR,n))),original)
})
test('a change is on the map from its own answer, in the next snapshot without another read, and every window is told', async () => {
  const before = calls(); posts.length = 0
  const r = await ask('setLayout', { rev: '', change: { op: 'addProjects', projects: [{ name: 'Shop', color: { light: '#00595a', dark: '#2fd6cf' }, match: ['SHOP-'] }] } }), id = r.form.projects[0].id
  assert.equal(r.ok, true); assert.equal(r.meta[ids[0]].project, id); assert.equal(r.meta[ids[0]].display, 'Till'); assert.equal(r.layout.projects[0].title, 'Shop'); assert.deepEqual(Object.keys(r.icons).sort(), ids); assert.ok(posts.some(p => p.reload === true))
  const snap = await ask('snapshot'); assert.deepEqual([snap.layout, snap.meta, calls()], [r.layout, r.meta, before]); assert.deepEqual(readdirSync(DIR).sort(), [...managed,'layout.json'].sort())
  const back = await ask('undoLayout', { rev: r.form.rev }); assert.equal(back.ok, true); assert.deepEqual(back.layout.projects, []); assert.equal(back.meta[ids[0]].project, 'shared')
})
test('a change while Orca is being read is in that read’s answer too', async () => {
  writeFileSync(join(HOME, 'slow'), ''); const reading = ask('snapshot', { force: true }); await new Promise(r => setTimeout(r, 300))
  const r = await ask('setLayout', { rev: (await ask('layoutForm')).form.rev, change: { op: 'shared', name: 'Everyone' } }); assert.equal(r.ok, true); rmSync(join(HOME, 'slow')); assert.equal((await reading).layout.shared.title, 'Everyone')
})
test('the form says nothing of the browser view, the seats file, remaining-usage.json, notes or the credit', async () => {
  writeFileSync(FILE, JSON.stringify({ v: 1, web: { on: false, devices: ['secret-mac'] }, seats: 'secret-seats.json', usage: { remainingFile: '~/secret/left.json', notes: { secret: { note: 'secret' } }, apiCredit: { monthlyUsd: 5, since: '2026-01-01' } } }))
  const f = (await ask('layoutForm')).form; assert.ok(!/secret|apiCredit|devices/.test(JSON.stringify(f))); assert.deepEqual(Object.keys(f).sort(), ['more', 'names', 'own', 'photo', 'projects', 'read', 'rev', 'room', 'seats', 'shared', 'state', 'undo'])
})
