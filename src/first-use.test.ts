// What somebody else's Orca holds on the first day: no bots at all, names in any script, names that look like HTML.
import './no-agy.ts'
import fs, { mkdtempSync, rmSync } from 'node:fs'
import cp, { execFileSync } from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { hasChrome } from './chrome-helper.ts'
import { openPanel } from './panel-helper.ts'
import { madeId, madeSnap } from './made-up.ts'
import { orcaCliBin, orcaCliPlaces } from './paths.mjs'
import { host } from './mac-only.mjs'
import activate, { botArg, createService, deactivate, NO_ORCA, validBotName } from './worker.mjs'

const NOW = Date.parse('2026-12-24T03:00:00Z')
function orca(bots: any[], item: (bot: string) => any[] = () => []) {
  const calls: string[][] = []
  const run = async (a: string[]): Promise<any> => {
    calls.push(a); const s = a.join(' ')
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot item list')) return { items: item(a[a.indexOf('--bot') + 1]), page: {} }
    if (s.startsWith('bot chats open')) return {}
    if (s.startsWith('bot chats')) return { chats: [{ id: 'chat-' + a[a.indexOf('--bot') + 1], home: true, closed: false }] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    if (s.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + s)
  }
  return { run, calls }
}

test('a bot name is good as Orca takes it: any script, spaces and dots; not blank, too long or with control characters', () => {
  for (const name of ['Rex Helper', '개발봇', 'web.dev', 'a', '<img src=x onerror=alert(1)>', '-x', 'x'.repeat(64)]) assert.ok(validBotName(name), name)
  for (const name of ['', '  ', 'a\nb', 'a\u0000', 'a\u2028b', 'x'.repeat(65), null, 7]) assert.ok(!validBotName(name as any), JSON.stringify(name))
})

test('a command names the bot by its id; by its name only without one, and never by a name that reads as an option', () => {
  assert.equal(botArg(madeId(0), 'Rex Helper'), madeId(0))
  assert.equal(botArg('', '개발봇'), '개발봇')
  assert.deepEqual([botArg('', '--all'), botArg('--all', '-x'), botArg('', 'a\nb')], ['', '', ''])
})

test('bots with spaces, Hangul and dots in their names are read, shown and opened', async () => {
  const names = ['Rex Helper', '개발봇', 'web.dev'], o = orca(names.map((name, i) => ({ id: madeId(i), name })))
  const svc = createService(o.run, () => NOW), snap = await svc.snapshot(undefined, true)
  assert.deepEqual(snap.bots.map((b: string) => snap.meta[b].name), names)
  assert.equal((await svc.open(snap.home[madeId(1)])).ok, true)
  assert.deepEqual(o.calls.at(-1), ['bot', 'chats', 'open', 'chat-' + madeId(1), '--bot', madeId(1), '--focus'])
  assert.ok(!o.calls.some(a => names.some(n => a.includes(n))), 'no command holds a name')
})

test('a bot that comes later is named by its id too', async () => {
  const bots = [{ id: madeId(0), name: 'Rex Helper' }], o = orca(bots), svc = createService(o.run, () => NOW)
  await svc.snapshot(undefined, true); bots.push({ id: madeId(1), name: '-late' }); o.calls.length = 0
  assert.equal((await svc.snapshot(undefined, true)).bots.length, 2)
  assert.ok(o.calls.some(a => a.includes(madeId(1)))); assert.ok(!o.calls.some(a => a.includes('-late')))
})

test('no bots is an empty snapshot; no bot list is an error', async () => {
  assert.deepEqual((await createService(orca([]).run, () => NOW).snapshot(undefined, true)).bots, [])
  await assert.rejects(createService(async () => ({}), () => NOW).snapshot(undefined, true), /no bot list/)
})

test('orca is found in the app this runs in, then where this Orca says it is, then where apps are put, then on PATH', () => {
  const env = { ORCA_APP_RESOURCES_PATH: '/Vol/Orca.app/Contents/Resources' }, has = (...p: string[]) => (x: string) => p.includes(x)
  assert.equal(orcaCliBin({ ORCA_CLI_COMMAND: '/x/orca' }, '/h', () => true, '/D/Orca.app/Contents/MacOS/Orca'), '/x/orca')
  assert.equal(orcaCliBin(env, '/h', () => true, '/usr/local/bin/node'), '/Vol/Orca.app/Contents/Resources/bin/orca')
  assert.equal(orcaCliBin(env, '/h', has('/h/Applications/Orca.app/Contents/Resources/bin/orca'), ''), '/h/Applications/Orca.app/Contents/Resources/bin/orca')
  assert.equal(orcaCliBin({}, '/h', has('/opt/homebrew/bin/orca'), ''), '/opt/homebrew/bin/orca')
  assert.equal(orcaCliBin({}, '/h', () => false, ''), 'orca')
  // Not in Applications and nothing says where: a folder with a space, Orca's own runtime, a helper app inside the app.
  for (const [program, app] of [['/Users/x/My Downloads/Orca.app/Contents/Resources/runtime/bun-aot/orca-runtime', '/Users/x/My Downloads/Orca.app'], ['/D/Orca Beta.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper', '/D/Orca Beta.app']])
    assert.equal(orcaCliBin(env, '/h', () => true, program), app + '/Contents/Resources/bin/orca')
  assert.ok(orcaCliPlaces({}, '/h').every(p => p.startsWith('/')))
})

const skip = { skip: hasChrome ? false : 'Chrome is not installed' }
test('no bots: the map says what to do, nothing else is drawn as broken', skip, async () => {
  const p = await openPanel('bc-first-')
  try {
    for (const width of [1600, 340]) {
      await p.boot(madeSnap([], {}, null, Date.now()), { width })
      const v = await p.evalJs(`({ cards: document.querySelectorAll('#map .node[data-bot]:not(.me)').length, errors: __errors, live: document.querySelector('#live')?.textContent || '',
        says: ${width} === 340 ? document.querySelector('.bl-empty').innerText : [...document.querySelectorAll('#map .map-none')].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(e => e.textContent).join(), notices: [...document.querySelectorAll('.nt')].map(e => e.textContent) })`)
      assert.equal(v.cards, 0); assert.deepEqual(v.errors, []); assert.match(v.says, /No bots yet\. Make one in Orca/, 'at ' + width); assert.deepEqual(v.notices, [])
    }
  } finally { await p.close() }
})

test('a name that is HTML is only text, everywhere it is shown', skip, async () => {
  const p = await openPanel('bc-html-'), bad = '<img src=x onerror=alert(1)>', now = Date.now(), ids = [madeId(0), madeId(1)]
  try {
    const meta = Object.fromEntries(ids.map((id, i) => [id, { id, name: i ? '"><b id=pwn>' : bad, display: i ? '"><b id=pwn>' : bad, project: 'shared', group: 'ungrouped', place: 'other', role: 'member', side: null, icon: '', folder: '' }]))
    const snap: any = madeSnap(ids.map(id => ({ id, name: meta[id].name })) as any, meta, null, now)
    snap.warnings = [bad + ' #3 · Waiting 24h+']; snap.items = [[ids[0], 3, 'in_progress', bad, '', '', { uid: 'u3', links: [], events: [], createdAt: now }]]
    snap.flows = [{ id: 'm', a: ids[0], b: ids[1], kind: 2, time: now - 60000, title: bad, waiting: false, inferred: false, answered: 0, body: bad }]
    await p.boot(snap, { width: 1200 })
    await p.hover(`#map .node[data-bot="${ids[0]}"] .face`)
    const v = await p.evalJs(`({ img: document.querySelectorAll('img[src="x"],#pwn').length, errors: __errors, text: document.querySelector('#map .node[data-bot="${ids[0]}"]').textContent, all: document.body.textContent })`)
    assert.equal(v.img, 0); assert.deepEqual(v.errors, []); assert.ok(v.text.includes(bad), v.text); assert.ok(v.all.includes(bad + ' #3'), 'the warning says the name')
  } finally { await p.close() }
})

test('a bot of another agent: its details say that prompts are shown for Claude Code bots only', skip, async () => {
  const bots = ['claude', 'codex', undefined, 'gemini'].map((agent, i) => ({ id: madeId(i), name: 'web.' + i, ...(agent ? { agent } : {}) })), snap: any = await createService(orca(bots).run as any, () => Date.now()).snapshot(undefined, true)
  assert.deepEqual(bots.map(b => !!snap.meta[b.id].noPrompts), [false, true, false, true])
  const p = await openPanel('bc-agents-'), said = async () => { const l = []; for (const b of bots) l.push(await p.evalJs(`(openDetail(${JSON.stringify(b.id)}, null), dBody.textContent.includes('Your prompts are shown for Claude Code bots only.'))`)); return l }
  try {
    await p.boot(snap, { width: 1400 }); assert.deepEqual(await said(), [false, true, false, true])
    await p.boot({ ...snap, promptsOff: true }, { width: 1400 }); assert.deepEqual(await said(), [false, false, false, false], 'prompts are off: nothing to say')
  } finally { await p.close() }
})

test('orca is not found: the screen says what to do, and once it is there it is used without a restart', async () => {
  // The worker of a computer without Orca's command: a program of its own, because the place is looked for as the worker starts.
  const dir = mkdtempSync(join(tmpdir(), 'bc-no-orca-')), code = `
    const w = await import(${JSON.stringify(new URL('./worker.mjs', import.meta.url).href)}), h = {}, orca = { panels: { handle(n, f) { h[n] = f }, post() {} }, settings: { get: async () => '' }, storage: { get: async () => null, set: async () => {}, delete: async () => {} } }
    w.layoutDeps.dir = ${JSON.stringify(dir)}; w.usageDeps.exists = () => false; w.default(orca); const at = { signal: new AbortController().signal }, e = console.warn; console.warn = () => {}
    const s = await h.snapshot({}, at); console.log(JSON.stringify([s.error, s.lastError])); await w.deactivate(); process.exit(0)`
  try {
    const out = execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, env: { HOME: dir, PATH: dir, ORCA_CLI_COMMAND: join(dir, 'orca'), AGY_CLI_COMMAND: '/nonexistent/agy' } })
    const result = JSON.parse(out.trim().split('\n').at(-1)!)
    assert.deepEqual(result, [true, 'missingCommand'])
    assert.equal((globalThis as any).BotState.i18n.create().t('live.missing'), NO_ORCA)
    if (hasChrome) {
      const p = await openPanel('bc-missing-command-')
      try {
        await p.boot(madeSnap([], {}, null, Date.now()))
        const notice = (lastError: string) => p.evalJs(`(() => {
          sourceLine({ lastError: ${JSON.stringify(lastError)} })
          return document.querySelector('.nt.nt-err')?.textContent || ''
        })()`)
        assert.equal(await notice(result[1]), 'Last error: ' + NO_ORCA)
        assert.equal(await notice(''), '', 'a successful read clears the error without a restart')
        assert.deepEqual(await p.evalJs('window.__errors'), [])
      } finally { await p.close() }
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('not on macOS: no program starts, no file is opened, and the screen says so instead of waiting', skip, async () => {
  const was = host.platform, asked: string[] = [], hold: [any, string, any][] = []
  const watch = (o: any, name: string) => { const f = o[name]; hold.push([o, name, f]); o[name] = (...a: any[]) => { asked.push(name + ' ' + String(a[0])); return f(...a) } }
  host.platform = 'linux'; for (const n of ['readFileSync', 'openSync', 'readdirSync', 'existsSync', 'statSync', 'lstatSync']) watch(fs, n); for (const n of ['execFile', 'spawn']) watch(cp, n); syncBuiltinESMExports()
  const back = () => { for (const [o, n, f] of hold) o[n] = f; syncBuiltinESMExports(); host.platform = was }, h: any = {}, said: any = {}; let snap: any
  try {
    activate({ panels: { handle: (n: string, f: any) => { h[n] = f }, post() {} }, settings: { get: async () => '' }, storage: { get: async () => null, set: async () => {} } } as any)
    snap = await h.snapshot({}, {}); for (const n of ['status', 'usage', 'prefs', 'messages', 'art', 'plans', 'answers', 'setPrefs', 'webState', 'openChat', 'answer']) said[n] = await h[n]({}, {})
    assert.deepEqual(asked, []); await deactivate()
    // The two watches do see what this worker would have done.
    fs.existsSync('/'); assert.equal(asked.length, 1)
  } finally { back() }
  const p = await openPanel('bc-linux-')
  try {
    await p.boot(snap, { width: 1200 })
    const v = await p.evalJs(`({ errors: __errors, loading: (tabTo('now'), map.classList.contains('loading') || !!document.querySelector('.skel')), says: document.querySelector('#map .map-none')?.textContent, live: getComputedStyle(document.querySelector('#live')).display, notices: document.querySelector('#warning').textContent })`)
    assert.deepEqual(v, { errors: [], loading: false, says: 'Bot Control works on macOS only.', live: 'none', notices: 'Bot Control works on macOS only.' }); assert.equal(said.usage.missing, 'off')
  } finally { await p.close() }
})
