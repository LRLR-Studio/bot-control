// 0.15.7: a press on a worker opens that worker. The fake Orca answers as Orca 1.4.320 does: a chat worker is no
// terminal, a folder workspace cannot be activated, `bot chats open` knows only the chats of that bot's own workspace.
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createService } from './worker.mjs'

const NOW = Date.parse('2026-12-23T12:00:00Z'), MIN = 60000
const iso = (t: number) => new Date(t).toISOString()
const BOT = '11111111-1111-4111-8111-000000000002', HOME = 'folder:22222222-aaaa-4111-8111-000000000001'
const OTHER = 'folder:33333333-aaaa-4111-8111-000000000001', REPO = 'repo-1::/Users/x/Projects/Otter'
const sid = (n: number) => 'aaaaaaaa-1111-4222-8333-' + String(n).padStart(12, '0')
const refuse = (code: string, stderr = '') => { throw Object.assign(Error('Orca command failed'), { detail: { code, stderr } }) }

type W = { id: string, n: number, ws: string, item?: number, done?: boolean, term?: string }
const KINDS: W[] = [
  { id: 'w-home', n: 1, ws: HOME, item: 1 }, { id: 'w-home-done', n: 2, ws: HOME, item: 2, done: true },
  { id: 'w-front', n: 3, ws: REPO, item: 3 }, { id: 'w-behind', n: 4, ws: REPO, item: 4 }, { id: 'w-front-done', n: 5, ws: REPO, item: 5, done: true },
  { id: 'w-closed', n: 6, ws: REPO, item: 6, done: true }, { id: 'w-loose', n: 7, ws: REPO }, { id: 'w-other', n: 8, ws: OTHER, item: 8 },
  { id: 'w-term', n: 9, ws: REPO, item: 9, term: 'term_9' }
]
function orca(o: any = {}) {
  const calls: string[] = [], urls: string[] = [], logs: string[] = [], state = { shown: 'folder:none' }
  const links = (w: W) => [{ kind: 'dispatch', ref: w.id, title: 'Secret title ' + w.id, state: w.done ? 'completed' : 'working', startedAt: iso(NOW - 9 * MIN), ...(w.done ? { settledAt: iso(NOW - MIN) } : {}) }]
  const row = (w: W) => ({ dispatchId: w.id, runId: 'r' + w.n, workerState: w.done ? 'succeeded' : 'ready', agentTerminalHandle: w.term || 'structworker_' + w.n, terminalState: w.done ? 'released' : 'active',
    resource: { endpointIncarnation: w.term ? 'pty:' + sid(w.n) : 'structured:' + sid(w.n), worktreeId: w.ws },
    projection: { outcome: w.done ? 'succeeded' : 'in_progress', liveness: { verdict: w.done ? 'idle' : 'live' }, workspace: { id: w.ws } } })
  const run = async (args: string[]): Promise<any> => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HELPER', id: BOT }] }
    if (cmd.startsWith('bot item list')) return { items: KINDS.filter(w => w.item).map(w => ({ number: w.item, status: 'in_progress', title: 'Item ' + w.item, links: links(w) })), page: {} }
    if (cmd.startsWith('bot chats open')) {
      calls.push(cmd)
      const w = KINDS.find(w => sid(w.n) === args[3])
      if (!w || w.ws !== HOME || args[5] !== BOT) refuse('invalid_argument', 'HELPER has no chat ' + args[3])
      if (!o.silent) state.shown = HOME
      return { sessionId: args[3], title: 'Secret title', focused: true }
    }
    if (cmd.startsWith('bot chats')) return { chats: [{ id: 'chat-home', home: true, closed: false }] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [{ worktreeId: HOME, bot: 'HELPER', botHome: true, path: '/Users/x/.orca/bots/helper', isArchived: false, agents: [] }, { worktreeId: REPO, bot: 'HELPER', path: '/Users/x/Projects/Otter', isArchived: false, agents: [] }] }
    if (cmd.startsWith('worktree activate')) {
      calls.push(cmd)
      if (o.gone) refuse('selector_not_found', 'No worktree')
      if (args[3].startsWith('folder:')) refuse('invalid_argument', 'Folder workspaces cannot be activated from the CLI yet')
      if (!o.window) state.shown = args[3].slice(3)
      return { activated: true, hostWindow: o.window || 'requested' }
    }
    if (cmd === 'window list') { if (o.noList) refuse('timeout'); return { windows: [{ windowKey: 'main', view: { activeWorkspace: { hostId: 'local', workspaceKey: o.elsewhere || state.shown } } }] } }
    if (cmd.startsWith('terminal switch')) {
      calls.push(cmd)
      if (args[3].startsWith('structworker_')) refuse('terminal_unsupported_for_agent_session', 'is a chat worker, not a terminal')
      return { focus: { handle: args[3], navigated: !o.notShown } }
    }
    if (cmd.startsWith('tab move')) { calls.push(cmd); refuse('tab_not_found') }
    if (cmd.startsWith('orchestration worker-list')) return { workers: KINDS.map(row), page: {} }
    if (cmd.startsWith('orchestration worker-show')) return { dispatch: { dispatchedAt: iso(NOW - 9 * MIN) }, ...(args[3] === 'w-new' ? { projection: { workspace: { id: REPO } }, terminalResource: { endpointIncarnation: 'structured:' + sid(3) } } : {}) }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    return refuse('unexpected', cmd)
  }
  const tabs: Record<string, any> = { [sid(1)]: { open: true, front: true }, [sid(2)]: { open: true, front: true }, [sid(3)]: { open: true, front: true }, [sid(4)]: { open: true, front: false }, [sid(5)]: { open: true, front: true }, [sid(7)]: { open: true, front: true } }
  const make = (more: any = {}) => createService(run, () => NOW, undefined, {
    opener: { platform: 'darwin', openUrl: async (u: string) => { urls.push(u); return true }, copy: async () => true },
    workerTab: async (s: string) => o.blind ? null : tabs[s] || { open: false, front: false }, openLog: (m: string) => { logs.push(m) }, openWait: async () => {}, ...more } as any)
  return { make, calls, urls, logs }
}
const press = async (o: any, id: string, input: any = {}) => {
  const f = orca(o), svc = f.make(); await svc.snapshot(undefined, true)
  const r = await svc.openWorker({ id, bot: BOT, number: KINDS.find(w => w.id === id)?.item || 0, ...input })
  return { r, ...f }
}

test('0.15.7 worker press: each kind opens as it can, running or ended, and a chat is never switched to as a terminal', async () => {
  const activate = 'worktree activate --worktree id:' + REPO, chat = (n: number) => 'bot chats open ' + sid(n) + ' --bot ' + BOT + ' --focus'
  for (const [id, want, calls, items] of [
    ['w-home', { kind: 'chat' }, [chat(1)], 0], ['w-home-done', { kind: 'chat' }, [chat(2)], 0],
    ['w-front', { kind: 'chat', folder: 'Otter' }, [activate], 0], ['w-front-done', { kind: 'chat', folder: 'Otter' }, [activate], 0],
    ['w-behind', { kind: 'behind', folder: 'Otter' }, [activate], 0], ['w-loose', { kind: 'chat', folder: 'Otter' }, [activate], 0],
    ['w-closed', { kind: 'item', why: 'closed', number: 6 }, [], 1], ['w-other', { kind: 'item', why: 'place', number: 8 }, [], 1],
    ['w-term', { kind: 'terminal' }, ['terminal switch --terminal term_9'], 0]
  ] as [string, any, string[], number][]) {
    const f = await press({}, id)
    assert.equal(f.r.ok, true, id); assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, f.r[k]])), want, id)
    assert.deepEqual(f.calls, calls, id + ': commands'); assert.equal(f.urls.length, items, id + ': items opened')
  }
})

test('0.15.7 worker press: what is said is what was seen; a command that answers ok is not proof', async () => {
  for (const [name, o, id, want] of [
    ['the layout cannot be read', { blind: 1 }, 'w-front', { ok: true, kind: 'folder' }],
    ['another folder shows', { elsewhere: 'folder:x' }, 'w-front', { ok: true, kind: 'asked' }],
    ['the windows cannot be listed', { noList: 1 }, 'w-front', { ok: true, kind: 'asked' }],
    ['a home chat that answers ok but shows nothing', { silent: 1 }, 'w-home', { ok: true, kind: 'asked' }],
    ['no Orca window', { window: 'none' }, 'w-front', { ok: true, kind: 'item', why: 'window' }],
    ['the folder is gone', { gone: 1 }, 'w-front', { ok: true, kind: 'item', why: 'gone' }],
    ['the folder is gone, no item', { gone: 1 }, 'w-loose', { ok: false, why: 'gone' }],
    ['a terminal that did not come up', { notShown: 1 }, 'w-term', { ok: true, kind: 'item', why: 'failed' }]
  ] as [string, any, string, any][]) {
    const f = await press(o, id)
    assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, f.r[k]])), want, name)
    assert.ok(!/Secret|Users|Otter|aaaaaaaa/.test(f.logs.join()), name + ': log ' + f.logs.join())
  }
  assert.ok((await press({ gone: 1 }, 'w-front')).logs.length, 'a failure is in the log')
})

test('0.15.7 worker press: a home chat whose tab Orca writes down late is not called closed; one that never shows is', async () => {
  const { createWorkerOpener } = await import('./worker-open.mjs')
  const w = { id: 'w', session: sid(1), workspace: HOME, home: 'HELPER' }
  for (const [late, kind, items] of [[12, 'chat', 0], [99, 'item', 1]] as [number, string, number][]) {
    let looks = 0, opened = 0
    const open = createWorkerOpener({ wait: async () => {}, tab: async () => ({ open: ++looks >= late, front: looks >= late }), run: async (a: string[]) => a[0] === 'window' ? { windows: [{ view: { activeWorkspace: { workspaceKey: HOME } } }] } : {} })
    const r = await open(w, async () => (opened++, { ok: true }))
    assert.deepEqual([r.kind, opened], [kind, items], 'after ' + late); assert.ok(looks <= 16)
  }
})

// Time is counted, not waited: each command of a slow Orca takes this many seconds.
test('0.15.7 worker press: however slow Orca is, the answer comes before the panel gives up, and what may have opened is never called failed or closed', async () => {
  const { createWorkerOpener } = await import('./worker-open.mjs') as any
  for (const sec of [.04, .3, .6, 1.2, 2.5, 6, 20]) for (const [name, ws, before, shows] of [
    ['project', REPO, { open: true, front: false }, true], ['home, no tab seen', HOME, { open: false, front: false }, true], ['never shown', REPO, { open: true, front: true }, false]] as [string, string, any, boolean][]) {
    let t = 0, items = 0
    const open = createWorkerOpener({ now: () => t, wait: async (ms: number) => { t += ms }, tab: async () => before, run: async (a: string[]) => { t += sec * 1000; if (sec === 20) throw Object.assign(Error('x'), { detail: { code: 'TIMEOUT' } }); return a[0] === 'window' ? { windows: [{ view: { activeWorkspace: { workspaceKey: shows ? ws : 'x' } } }] } : { hostWindow: 'requested' } } })
    const r = await open({ id: 'w', session: sid(1), workspace: ws, home: 'HELPER' }, async () => (items++, { ok: true })), at = name + ', ' + sec + ' s: ' + r.kind
    assert.equal(r.ok, true, at); if (sec < 20) assert.ok(t < 20000, at + ' after ' + t)
    if (items) assert.ok(name.startsWith('home') && sec < .6, at + ': the item only when all looks were made'); else assert.match(r.kind, /^(behind|asked)$/, at)
  }
  // A command that hangs: the answer does not wait for it.
  const hangs = createWorkerOpener({ now: () => performance.now() * 200, tab: async () => ({ open: true, front: true }), run: () => new Promise(() => {}) }); let items = 0
  for (const w of [{ session: sid(1), workspace: REPO }, { session: sid(1), workspace: HOME, home: 'HELPER' }, { terminal: 'term_1', live: true }]) assert.equal((await hangs({ id: 'h', ...w }, async () => (items++, { ok: true }))).kind, 'asked')
  assert.equal(items, 0)
})

test('0.15.7 worker press: a terminal worker counts as opened only when Orca says so', async () => {
  const { createWorkerOpener } = await import('./worker-open.mjs') as any
  for (const [answer, kind] of [[{ focus: { navigated: true } }, 'terminal'], [{ focus: { navigated: false } }, 'item'], [{ focus: { handle: 't' } }, 'asked'], [{}, 'asked'], [null, 'asked']] as [any, string][])
    assert.equal((await createWorkerOpener({ run: async () => answer })({ id: 'w', terminal: 'term_1', live: true }, async () => ({ ok: true }))).kind, kind, JSON.stringify(answer))
})

test('0.15.7 worker press: pressed twice at once it opens once; an id the panel was not given runs nothing', async () => {
  const f = orca(), svc = f.make(); await svc.snapshot(undefined, true)
  const both = await Promise.all([1, 2].map(() => svc.openWorker({ id: 'w-front', bot: BOT, number: 3 })))
  assert.deepEqual(both.map((r: any) => r.kind), ['chat', 'chat']); assert.equal(f.calls.length, 1)
  assert.equal((await svc.openWorker({ id: '--help', bot: 'x', number: 0 })).ok, false); assert.equal(f.calls.length, 1)
})

test('0.15.7 worker press: the tab reader reads Orca\'s saved layout; anything odd is "not known"', async () => {
  const { createTabReader } = await import('./worker-open.mjs'), { DatabaseSync } = await import('node:sqlite'), { defaultOpen } = await import('./live.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'bc-tab-')), read = createTabReader({ dir, open: defaultOpen })
  try {
    assert.equal(await read(sid(1), REPO), null, 'no files')
    writeFileSync(join(dir, 'orca-profile-index.json'), JSON.stringify({ activeProfileId: 'p1' })); mkdirSync(join(dir, 'profiles', 'p1'), { recursive: true })
    const a = new DatabaseSync(join(dir, 'agent-session-domain.db')), b = new DatabaseSync(join(dir, 'profiles', 'p1', 'profile-state.db'))
    a.exec('CREATE TABLE agent_session_tabs (tab_id TEXT, session_id TEXT, position INTEGER)'); b.exec('CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT)')
    for (const [t, n] of [['structured-agent-session-' + sid(1), 1], ['agent-chat-tab-v1-x', 2], ['t3', 3]] as [string, number][]) a.prepare('INSERT INTO agent_session_tabs VALUES (?, ?, 0)').run(t, sid(n))
    const put = (ws: string, v: any) => b.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run('workspaceSession', JSON.stringify(['tabGroups', ws]), JSON.stringify(v))
    put(REPO, [{ tabOrder: ['structured-agent-session-' + sid(1), 'agent-chat-tab-v1-x'], activeTabId: 'agent-chat-tab-v1-x' }]); put('odd', { tabs: 1 })
    assert.deepEqual(await read(sid(1), REPO), { open: true, front: false }); assert.deepEqual(await read(sid(2), REPO), { open: true, front: true })
    assert.deepEqual(await read(sid(9), REPO), { open: false, front: false }, 'closed'); assert.deepEqual(await read(sid(9), 'repo::/none'), { open: false, front: false })
    assert.equal(await read(sid(3), 'repo::/none'), null, 'a tab but no layout'); assert.equal(await read(sid(1), 'odd'), null); assert.equal(await read('x; DROP', REPO), null)
    b.exec('DROP TABLE profile_state_document_parts'); assert.equal(await read(sid(1), REPO), null, 'another shape'); a.close(); b.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
