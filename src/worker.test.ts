// Tests the worker's service over a fake CLI runner: no real Orca command runs here.
import { twoProjects } from './two-projects.ts'
import './no-agy.ts'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.mjs'
import { cleanHandle, conversations, createService as createRealService, createUsageRunner, mergeMessages, readBotHomes, waitAlert, withoutHost, workerTitle } from './worker.mjs'
import { byName } from './made-up.ts'
import { fitAnswer } from './fit.mjs'
import './state.js'
const createService: typeof createRealService = (run: any, clock?: any, team?: any, more: any = {}) =>
  createRealService(run && byName(run), clock, team, more.runInEnv ? { ...more, runInEnv: byName(more.runInEnv) } : more)
const { mapEdges } = (globalThis as any).BotState
const STATE = (globalThis as any).BotState
import { createUsage, USAGE_VALUE_LIMIT } from './usage.mjs'
import { createPrompts } from './prompts.mjs'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const NOW = Date.parse('2026-12-14T09:00:00Z')
const HOUR = 3600000
const iso = (ms: number) => new Date(ms).toISOString()

// Read-only commands the worker may run. `bot chats open` is the only action, and only from open().
const READS = [
  'bot list',
  'bot item list',
  'bot chats',
  'worktree ps',
  'orchestration worker-list',
  'orchestration inbox',
  'orchestration worker-show'
]

function fakeOrca() {
  const calls: string[][] = []
  const items: Record<string, unknown[]> = {
    'HARBOR-SKIPPER': [
      {
        number: 62, status: 'needs-you', title: 'Old rope cleanup',
        question: { text: 'Throw the old ropes away?' }, chat: { id: 'chat-sam' }, links: []
      },
      { number: 8, status: 'in_progress', title: 'Bot map plugin', chat: { id: 'chat-sam' },
        links: [{ kind: 'dispatch', ref: 'd1', title: 'Feature: bots', startedAt: iso(NOW - HOUR) }] },
      { number: 5, status: 'done', title: 'Finished', links: [] }
    ],
    'HARBOR-BERTH-GIFT-CARDS': [
      { number: 53, status: 'waiting', title: 'Handoff check', updatedAt: iso(NOW - 25 * HOUR),
        wait: { text: 'Waiting on HARBOR-SKIPPER for m1', at: iso(NOW - 25 * HOUR) }, links: [] }
    ]
  }
  const run = async (args: string[]) => {
    calls.push(args)
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-BERTH-GIFT-CARDS' }, { name: 'other-project' }] }
    if (cmd.startsWith('bot item list')) return { items: items[args[4]] ?? [], page: {} }
    if (cmd.startsWith('bot chats open')) return { opened: true }
    if (cmd.startsWith('bot chats')) {
      const bot = args[3]
      return { chats: bot === 'HARBOR-SKIPPER'
        ? [{ id: 'chat-sam', home: true, closed: false }, { id: 'chat-old', closed: true }]
        : bot === 'HARBOR-BERTH-GIFT-CARDS'
          ? [{ id: 'chat-gift', home: true, closed: false }]
          : [{ id: 'chat-' + bot, home: true, closed: false }] }
    }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
    if (cmd.startsWith('orchestration worker-list'))
      return { workers: [{ dispatchId: 'd1', runId: 'r1', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' } } }], page: {} }
    if (cmd.startsWith('orchestration worker-show')) return { dispatch: { dispatchedAt: iso(NOW - HOUR) } }
    if (cmd.startsWith('orchestration inbox')) return { messages: [
      { id: 'm1', type: 'question', subject: 'Close the old ticket?', to_handle: 'orca_session_id:chat-sam',
        created_at: iso(NOW - 2 * HOUR), payload: JSON.stringify({ botRequest: { from: 'HARBOR-BERTH-GIFT-CARDS' } }) },
      { id: 'm2', type: 'handoff', subject: 'Rerun tests', to_handle: 'orca_session_id:chat-gift',
        created_at: iso(NOW - HOUR), payload: JSON.stringify({ botRequest: { from: 'HARBOR-SKIPPER' } }) },
      { id: 'm3', type: 'status', subject: 'Re: Rerun tests', created_at: iso(NOW - HOUR / 2),
        payload: JSON.stringify({ requestId: 'm2', botAnswer: { from: 'HARBOR-BERTH-GIFT-CARDS' } }) },
      { id: 'm5', type: 'handoff', subject: 'Sam answered in my chat', to_handle: 'run:r1',
        created_at: iso(NOW - 3 * HOUR), payload: JSON.stringify({ botRequest: { from: 'HARBOR-BERTH-GIFT-CARDS' } }) },
      { id: 'm6', type: 'status', subject: 'Re: Sam answered in my chat', thread_id: 'm5', from_handle: 'orca_session_id:chat-sam',
        body: 'Thanks, applied.', created_at: iso(NOW - 2.5 * HOUR), payload: null },
      { id: 'm4', type: 'question', subject: 'Other project', to_handle: 'orca_session_id:x',
        created_at: iso(NOW - HOUR), payload: JSON.stringify({ botRequest: { from: 'someone-else' } }) }
    ] }
    throw Error('unexpected command ' + cmd)
  }
  return { run, calls }
}

// 0.10.2: a worker's activity counts in any worktree, a bot's home or a project repo (t.bot null),
// and its own agent's time (by Orca session id) wins over other agents in the same worktree.
const SID = 'aaaaaaaa-1111-4222-8333-444444444444'
async function quietSnap(trees: unknown[], resource: unknown, stage: unknown = undefined, more: unknown[] = [], calls: string[] = []) {
  return (await quietService(trees, resource, stage, more, calls)).snapshot(undefined, true)
}
async function quietService(trees: unknown[], resource: unknown, stage: unknown, more: unknown[], calls: string[], clock=()=>NOW, quietMinutes=()=>30) {
  const base = fakeOrca()
  const run = async (args: string[]) => {
    const cmd = args.join(' '); calls.push(cmd)
    if (cmd.startsWith('worktree ps')) return { worktrees: trees, truncated: false }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [{ dispatchId: 'd1', runId: 'r1', workerState: 'ready', ...(resource ? { resource } : {}),
      projection: { outcome: 'in_progress', liveness: { verdict: 'live' }, workspace: { id: 'repo-wt', kind: 'worktree' }, ...(stage === undefined ? {} : { stage }) } }, ...more], page: {} }
    return base.run(args)
  }
  return createService(run, clock, twoProjects, {quietMinutes})
}
const repoTree = (lastActivityAt: number, agents: unknown[]) => ({ worktreeId: 'repo-wt', bot: null, isArchived: false, lastActivityAt, agents })
const agent = (sid: string, at: number) => ({ paneKey: 'structured-agent-session-' + sid + ':p', orcaSessionId: sid, state: 'working', updatedAt: at, stateStartedAt: at - 60000 })
const QUIET = 'HARBOR-SKIPPER #8 · Worker quiet for 30m+'

test('0.10.2 quiet worker: activity in a project repo worktree (no bot) counts, a truly quiet worker still warns', async () => {
  // Active 5 min ago in a repo worktree: before 0.10.2 this tree was skipped and the warning always showed.
  let snap = await quietSnap([repoTree(NOW - 5 * 60000, [agent(SID, NOW - 5 * 60000)])], { endpointIncarnation: 'structured:' + SID })
  assert.ok(!snap.warnings.some((w: string) => w.includes('#8 ·')), 'no quiet warning: ' + snap.warnings.join(' | '))
  assert.ok(!snap.panes.some((p: unknown[]) => String(p[1]).includes(SID)), 'a repo worktree adds no bot pane')
  // Same, with no session to match: the worktree's own activity counts.
  snap = await quietSnap([repoTree(NOW - 5 * 60000, [])], null)
  assert.ok(!snap.warnings.some((w: string) => w.includes('#8 ·')), 'worktree activity counts without a session')
  // Quiet for 2 h (the start, 1 h ago, is the latest sign): it warns, in plain words.
  snap = await quietSnap([repoTree(NOW - 2 * HOUR, [agent(SID, NOW - 2 * HOUR)])], { endpointIncarnation: 'structured:' + SID })
  assert.ok(snap.warnings.includes(QUIET), snap.warnings.join(' | '))
})

test('quiet warning follows the current setting at the exact virtual minute boundary',async()=>{
  let now=NOW-1,minutes=60
  const svc=await quietService([repoTree(NOW-2*HOUR,[agent(SID,NOW-2*HOUR)])],mine,undefined,[],[],()=>now,()=>minutes)
  const check=async(expected:boolean)=>{
    const snap=await svc.snapshot(undefined,true)
    const w=snap.workers.find((r:any)=>r[8]==='d1')
    assert.ok(w)
    assert.equal(!!w[9]?.quiet,expected)
    if(expected)assert.equal(w[9].quietMinutes||30,minutes)
    assert.deepEqual(snap.warnings.filter((s:string)=>s.includes('#8 · Worker quiet')),expected?[QUIET.replace('30m',minutes+'m')]:[])
  }
  await check(false)
  now++;await check(true)
  minutes=90;await check(false)
  minutes=30;await check(true)
})

// 0.15.5: a worker whose turn is over and that waits for a command it started.
const SECRET = 'curl -H "Authorization: Bearer sk-SECRET-VALUE" https://example.invalid', waitStage = (since: unknown, commands: unknown = [SECRET]) => ({ name: 'x', backgroundWait: { since, commands } })
const seenNow = () => [repoTree(NOW - 5 * 60000, [agent(SID, NOW - 5 * 60000)])], mine = { endpointIncarnation: 'structured:' + SID }

test('0.15.5 waiting on a command: the worker row says since when, still In progress, with no more reads than before; the command is nowhere', async () => {
  const before: string[] = [], calls: string[] = [], since = NOW - 15 * 60000
  const plain = await quietSnap(seenNow(), mine, undefined, [], before)
  const loose = { dispatchId: 'd9', runId: 'r9', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' }, stage: waitStage(since) } }
  const service = await quietService(seenNow(), mine, waitStage(since), [loose], calls), snap = await service.snapshot(undefined, true)
  const row = snap.workers.find((w: any) => w[1] === 8), old = plain.workers.find((w: any) => w[1] === 8)
  assert.deepEqual(row.slice(0, 9), old.slice(0, 9), 'what an older Bot Control reads of the row is the same'); assert.deepEqual(row[9], { wait: since }); assert.equal(old[9], undefined)
  const u = snap.unlinked.find((x: any) => x[0] === 'd9'); assert.equal(u.length, 4); assert.equal(u[3], since)
  assert.deepEqual([...new Set(calls)].sort(), [...new Set(before)].sort(), 'no other command is run')
  assert.ok(!/SECRET|curl|Authorization|commands|backgroundWait/.test(JSON.stringify(snap)))
})

test('0.15.5 waiting on a command: nothing there, or anything odd, is a running worker as before', async () => {
  const plain = JSON.stringify((await quietSnap(seenNow(), mine)).workers), ok = NOW - 60000
  const odd = [null, 'x', 7, [], {}, { backgroundWait: null }, { backgroundWait: true }, { backgroundWait: [] }, waitStage(ok, []), waitStage(ok, 'make'), waitStage(ok, null), waitStage(undefined), waitStage(null), waitStage(String(ok)), waitStage(iso(ok)), waitStage(-1), waitStage(0), waitStage(NaN), waitStage(ok / 1000), waitStage(NOW + HOUR), waitStage({}), { backgroundWait: { commands: ['x'] } }, { backgroundWait: { since: ok } }]
  await Promise.all(odd.map(async s => assert.equal(JSON.stringify((await quietSnap(seenNow(), mine, s)).workers), plain, JSON.stringify(s))))
  assert.equal(main.commandWait(null, NOW), null); assert.equal(main.commandWait({}, NOW), null)
})

test('0.15.5 waiting on a command: a wait of 30 minutes warns too and says what for; a fresh one does not, and one that ended is no wait', async () => {
  const stale = [repoTree(NOW - 2 * HOUR, [agent(SID, NOW - 2 * HOUR)])], row = (s: any) => s.workers.find((w: any) => w[1] === 8), warn = (s: any) => s.warnings.filter((w: string) => w.includes('#8 ·'))
  let snap = await quietSnap(stale, mine, waitStage(NOW - 45 * 60000)); assert.deepEqual(warn(snap), [QUIET + ' (waiting on a command)']); assert.deepEqual(row(snap)[9], { wait: NOW - 45 * 60000, quiet: 1 })
  snap = await quietSnap(stale, mine, waitStage(NOW - 10 * 60000)); assert.deepEqual(warn(snap), [], 'its turn ended 10 minutes ago: that was a sign of life'); assert.deepEqual(row(snap)[9], { wait: NOW - 10 * 60000 })
  snap = await quietSnap(stale, mine); assert.deepEqual(warn(snap), [QUIET]); assert.deepEqual(row(snap)[9], { quiet: 1 })
})

test('0.15.5 which chat works: a pane names its chat by the panel\'s token, never by the session; an unknown session names none', async () => {
  const pane = (sid: string, state: string) => ({ paneKey: 'structured-agent-session-' + sid + ':p', orcaSessionId: sid, state, updatedAt: NOW }), tree = { worktreeId: 'home-wt', bot: 'HARBOR-SKIPPER', isArchived: false, lastActivityAt: NOW, agents: [pane('chat-sam', 'working'), pane('chat-nobody', 'working'), { ...pane('x', 'done'), orcaSessionId: undefined }] }
  const snap = await quietSnap([tree], null), mine = snap.panes.filter((p: any) => p[0] === 'HARBOR-SKIPPER'), chat = snap.chats['HARBOR-SKIPPER'].find((c: any) => c[0] === mine[0][4])
  assert.equal(mine.length, 3); assert.ok(chat, 'the token is one of the listed chats'); assert.equal(mine[0].length, 5); assert.deepEqual(mine.slice(1).map((p: any) => p.length), [4, 4]); assert.notEqual(mine[0][4], 'chat-sam')
  assert.deepEqual(main.linkPanes([['b', 'k', true, '', 's1'], ['b', 'k2', true, '', undefined]], new Map([['s1', 't1']])), [['b', 'k', true, '', 't1'], ['b', 'k2', true, '']])
})

test('0.10.2 quiet worker: another busy agent in the same worktree does not hide a quiet worker', async () => {
  const other = 'bbbbbbbb-1111-4222-8333-444444444444'
  const trees = [repoTree(NOW - 60000, [agent(other, NOW - 60000), agent(SID, NOW - 2 * HOUR)])]
  let snap = await quietSnap(trees, { endpointIncarnation: 'structured:' + SID })
  assert.ok(snap.warnings.includes(QUIET), 'its own session is quiet: ' + snap.warnings.join(' | '))
  // With no session id to tell them apart, the worktree's latest activity is all there is (the known limit).
  snap = await quietSnap(trees, null)
  assert.ok(!snap.warnings.some((w: string) => w.includes('#8 ·')))
  assert.equal(main.workerSession({ resource: { endpointIncarnation: 'structured:' + SID } }), SID)
  assert.equal(main.workerSession({ resource: { endpointIncarnation: 'weird' } }), null)
})

test('reads only fixed read-only commands and returns what the panel draws', async () => {
  const orca = fakeOrca()
  const service = createService(orca.run, () => NOW, twoProjects)
  const snap = await service.snapshot(undefined, true)
  for (const args of orca.calls) {
    assert.ok(READS.some(r => args.join(' ').startsWith(r)), 'not allowed: ' + args.join(' '))
    assert.ok(!args.join(' ').startsWith('bot chats open'))
  }
  assert.deepEqual(snap.bots, ['HARBOR-SKIPPER', 'HARBOR-BERTH-GIFT-CARDS', 'other-project', 'HARBOR-LAPTOP'])
  assert.equal(snap.meta['other-project'].project, 'shared')
  assert.equal(snap.meta['other-project'].group, 'ungrouped')
  const decisions = snap.items.filter((i: unknown[]) => i[2] === 'needs_you')
  assert.deepEqual(decisions.map((i: unknown[]) => [i[0], i[1], i[4]]), [['HARBOR-SKIPPER', 62, 'Throw the old ropes away?']])
  assert.ok(!snap.items.some((i: unknown[]) => i[1] === 5), 'done items stay out')
  // Workers: a bare "Feature: x" link title falls back to the item title.
  assert.deepEqual(snap.workers.map((w: unknown[]) => w.slice(0, 4)), [['HARBOR-SKIPPER', 8, 'Bot map plugin', 'In progress']])
  assert.ok(snap.warnings.includes('HARBOR-BERTH-GIFT-CARDS #53 · Waiting 24h+'))
  // 0.10.2: the quiet-worker words say what they mean (no worktree listed: the worker's start is all there is).
  assert.ok(snap.warnings.includes('HARBOR-SKIPPER #8 · Worker quiet for 30m+'))
  // Flows: the unanswered question waits, the handoff has its reply, unknown senders are left out.
  const kinds = snap.flows.map((f: { a: string; b: string; kind: number; waiting?: boolean }) => [f.a, f.b, f.kind, !!f.waiting])
  assert.deepEqual(kinds, [
    ['HARBOR-BERTH-GIFT-CARDS', 'HARBOR-SKIPPER', 3, false],
    ['HARBOR-SKIPPER', 'HARBOR-BERTH-GIFT-CARDS', 2, false],
    ['HARBOR-BERTH-GIFT-CARDS', 'HARBOR-SKIPPER', 1, true],
    ['HARBOR-SKIPPER', 'HARBOR-BERTH-GIFT-CARDS', 3, false],
    ['HARBOR-BERTH-GIFT-CARDS', 'HARBOR-SKIPPER', 2, false]
  ])
  // A handoff to HARBOR-SKIPPER's run is a known recipient, and its thread reply counts.
  const handoff = snap.flows.find((f: { id: string }) => f.id === 'm5')
  assert.equal(handoff.inferred, false)
  assert.equal(handoff.answered, 1)
  assert.ok(snap.flows.every((f: { id?: string }) => typeof f.id === 'string'))
  // Chat targets are opaque tokens, never chat ids.
  assert.ok(!JSON.stringify(snap).includes('chat-sam'))
})

test('opens only a chat the worker handed out, with fixed arguments', async () => {
  const orca = fakeOrca()
  const service = createService(orca.run, () => NOW, twoProjects)
  const snap = await service.snapshot(undefined, true)
  assert.deepEqual(await service.open('chat-sam'), { ok: false })
  assert.deepEqual(await service.open('--all'), { ok: false })
  assert.ok(!orca.calls.some(a => a[1] === 'chats' && a[2] === 'open'))
  assert.deepEqual(await service.open(snap.home['HARBOR-SKIPPER']), { ok: true, where: 'here' })
  assert.deepEqual(orca.calls.at(-1), ['bot', 'chats', 'open', 'chat-sam', '--bot', 'HARBOR-SKIPPER', '--focus'])
})

test('a failed read throws and keeps the previous snapshot', async () => {
  const orca = fakeOrca()
  let fail = false
  const service = createService(async (args: string[]) => {
    if (fail) throw Error('down')
    return orca.run(args)
  }, () => NOW, twoProjects)
  const first = await service.snapshot(undefined, true)
  fail = true
  await assert.rejects(service.snapshot(undefined, true))
  fail = false
  assert.equal((await service.snapshot(undefined, false)).at, first.at)
})

test('waiting alerts skip snoozed and scheduled items', () => {
  const old = { status: 'waiting', wait: { at: iso(NOW - 25 * HOUR) } }
  assert.ok(waitAlert(old, NOW))
  assert.ok(!waitAlert({ ...old, wait: { at: iso(NOW - 2 * HOUR) } }, NOW))
  assert.ok(!waitAlert({ ...old, snoozedUntil: NOW + HOUR }, NOW))
  assert.ok(!waitAlert({ ...old, links: [{ kind: 'automation', active: true, wakesAt: NOW + HOUR }] }, NOW))
})

test('the 5 s message read merges only new mail', async () => {
  const orca = fakeOrca()
  let extra: unknown[] = []
  const service = createService(async (args: string[]) => {
    const r = await orca.run(args)
    if (args.includes('inbox')) return { messages: [...extra, ...(r as { messages: unknown[] }).messages] }
    return r
  }, () => NOW, twoProjects)
  assert.deepEqual(await service.messages(), { changed: false })
  const snap = await service.snapshot(undefined, true)
  extra = [{ id: 'm9', type: 'handoff', subject: 'New', to_handle: 'orca_session_id:chat-gift', sequence: 99,
    created_at: iso(NOW), payload: JSON.stringify({ botRequest: { from: 'HARBOR-SKIPPER' } }) }]
  const next = await service.messages()
  assert.equal(next.changed, true)
  assert.equal(next.flows.length, snap.flows.length + 1)
  assert.equal(next.flows[0].id, 'm9')
  assert.deepEqual(await service.messages(), { changed: false })
  assert.deepEqual(orca.calls.at(-1), ['orchestration', 'inbox', '--full', '--limit', '50'])
  assert.equal((await service.snapshot()).at, snap.at)
})

test('an automatic status in a thread is not a reply', () => {
  const names = new Set(['HARBOR-SKIPPER', 'HARBOR-BOAT-REPAIRS'])
  const flows = conversations([
    { id: 'q', type: 'question', subject: 'Post reply?', to_handle: 'orca_session_id:c',
      created_at: iso(NOW - HOUR), payload: { botRequest: { from: 'HARBOR-BOAT-REPAIRS' } } },
    { id: 's', type: 'status', subject: 'Re: Post reply?', thread_id: 'q', from_handle: 'run:r1',
      body: 'HARBOR-SKIPPER ended its turn without answering your question', created_at: iso(NOW - HOUR / 2), payload: {} }
  ], names, new Map([['orca_session_id:c', 'HARBOR-SKIPPER']]), [], NOW)
  assert.equal(flows.length, 1)
  assert.equal(flows[0].answered, 0)
})

test('0.8.0: the worker registers snapshot, status, messages, openChat, openItem and answer; answer refuses what is not an open decision', async () => {
  const worker = await mountWorker(main, { host: mockHost() })
  await assert.rejects(worker.request('counter.get'))
  assert.deepEqual(await worker.request('messages'), { changed: false })
  assert.deepEqual(await worker.request('openChat', { token: 'unknown' }), { ok: false })
  assert.deepEqual(await worker.request('openItem', { bot: 'SAM', number: 1 }), { ok: false })
  // 0.8.0: answer exists (a handoff to the item's bot); with no read yet nothing is open, so it sends nothing.
  const a = await worker.request('answer', { bot: 'SAM', number: 1, label: 'x' })
  assert.equal(a.ok, false)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('another Orca is named in a command by one flag, this one by none', () => {
  assert.deepEqual(main.environmentArgs('Den Desktop'), ['--environment', 'Den Desktop'])
  assert.deepEqual(main.environmentArgs(''), [])
})

test('a failed command is described by name, exit code, Orca error and a short message', () => {
  const d = main.failure(['bot', 'item', 'list', '--bot', 'HARBOR-SKIPPER', '--all'], {
    code: 1, stdout: JSON.stringify({ ok: false, error: { code: 'environment_not_found', message: 'No saved environment "Den Desktop" token=abc123 ' + 'x'.repeat(400) } }), stderr: ''
  })
  assert.equal(d.command, 'bot item list')
  assert.equal(d.exit, 1)
  assert.equal(d.code, 'environment_not_found')
  assert.ok(d.stderr.length <= 300)
  assert.ok(!d.stderr.includes('abc123'))
  const line = main.describe(new main.CliError(d))
  assert.ok(line.startsWith('"bot item list" exit=1 code=environment_not_found · No saved environment'))
  assert.equal(main.failure(['worktree', 'ps'], { code: 1, stderr: 'boom\nmore' }).stderr, 'boom more')
})

test('the snapshot skips bots that live on another Orca', async () => {
  const calls: string[] = []
  const service = createService(async (args: string[]) => {
    calls.push(args.join(' '))
    if (args[0] === 'bot' && args[1] === 'list') return { bots: [{ name: 'HARBOR-SKIPPER', server: { name: 'S', on: 'S' } }] }
    return args[1] === 'ps' ? { worktrees: [] } : args[1] === 'inbox' ? { messages: [] } : args[1] === 'worker-list' ? { workers: [], page: {} } : { items: [], page: {} }
  }, () => NOW, twoProjects)
  assert.deepEqual((await service.snapshot(undefined, true)).bots, ['HARBOR-LAPTOP'], 'only the one that the layout file says is on another computer, as away')
  assert.ok(!calls.some(c => c.includes('HARBOR-SKIPPER')))
})

test('a worker is named by its item, then its task subject, then its spec cut at 60 characters', () => {
  const spec = '항구 축제 안내판 만들기: 나무판 세 개와 파란 물감을 준비하고, 등대와 갈매기를 그린 다음 날짜를 적는다. 다 마르면 부두 앞에 세운다...'
  // The item title wins over both; a real subject that differs is kept as a second line.
  assert.deepEqual(workerTitle('안내판 칠하기', spec), { title: '안내판 칠하기', subject: '' })
  assert.deepEqual(workerTitle('Festival sign', 'Second coat of paint (0123abc)'), { title: 'Festival sign', subject: 'Second coat of paint (0123abc)' })
  assert.deepEqual(workerTitle('Same', 'Same'), { title: 'Same', subject: '' })
  // No item title: the task subject, never a bare "Feature: x".
  assert.deepEqual(workerTitle('', 'Second coat of paint (0123abc)'), { title: 'Second coat of paint (0123abc)', subject: '' })
  assert.equal(workerTitle('', 'Feature: bots').title, 'Untitled worker')
  // Neither: the spec's first line, at most 60 characters and an ellipsis.
  const cut = workerTitle('', spec).title
  assert.equal(cut, spec.slice(0, 60).trimEnd() + '…')
  assert.equal(workerTitle('', 'Short spec line\nsecond line...').title, 'Short spec line')
})

// ---- 0.5.0: task data (planned and done items, worker end times, events) ----
import { itemEvents, itemExtra, shown } from './worker.mjs'

test('done and canceled items are listed for 24 h after they close; an unknown close time leaves them out', () => {
  for (const s of ['waiting', 'needs_you', 'in_progress', 'planned']) assert.equal(shown(s, null, NOW), true)
  assert.equal(shown('done', NOW - 2 * HOUR, NOW), true)
  assert.equal(shown('canceled', NOW - 23 * HOUR, NOW), true)
  assert.equal(shown('done', NOW - 25 * HOUR, NOW), false)
  assert.equal(shown('done', 0, NOW), false)
})

test('an item carries its uid, times, options, chat and the workers it started with their end times', () => {
  const x = itemExtra({
    uid: 'u-9', createdAt: iso(NOW - 5 * HOUR), updatedAt: iso(NOW - HOUR), closedAt: null, snoozedUntil: iso(NOW + HOUR),
    question: { ask: { questions: [{ prompt: 'Which flag?', options: [{ label: 'alpha' }, { label: 'beta' }], recommended: 1 }] } },
    links: [{ kind: 'dispatch', ref: 'd7', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'failed', report: { subject: 'Tests red' } },
      { kind: 'automation', active: true, wakesAt: iso(NOW + 3 * HOUR) }]
  }, 'needs_you', { title: 'Gift', home: true }, null, 'HARBOR-DEV')
  assert.equal(x.uid, 'u-9')
  assert.equal(x.createdAt, NOW - 5 * HOUR)
  assert.equal(x.updatedAt, NOW - HOUR)
  assert.equal(x.snoozedUntil, NOW + HOUR)
  assert.equal(x.wakesAt, NOW + 3 * HOUR)
  assert.deepEqual(x.options, [{ prompt: 'Which flag?', options: ['alpha', 'beta'], recommended: 1 }])
  assert.deepEqual(x.chat, { name: 'Gift', home: true, closed: false })
  assert.deepEqual(x.links, [{ id: 'd7', startedAt: NOW - 3 * HOUR, settledAt: NOW - 2 * HOUR, state: 'failed', report: 'Tests red' }])
  // With only the question text, the options come from its lines.
  assert.deepEqual(itemExtra({ question: { text: '1. Ship?\n- yes (recommended)\n- no' } }, 'needs_you', null, null, 'X').options,
    [{ prompt: 'Ship?', options: ['yes', 'no'], recommended: 0 }])
})

test("an item's events are the messages of its workers and requests, by time, with who did what", () => {
  const owners = new Map([['orca_session_id:chat-dev', 'HARBOR-DEV'], ['orca_session_id:chat-sam', 'HARBOR-SKIPPER']])
  const ev = itemEvents(['d7'], ['q1'], [
    { id: 'h1', type: 'handoff', subject: 'Fix the login', from_handle: 'orca_session_id:chat-dev', to_handle: 'dispatch:d7', created_at: iso(NOW - 3 * HOUR) },
    { id: 'w1', type: 'worker_done', subject: 'Tests red', from_handle: 'dispatch:d7', created_at: iso(NOW - 2 * HOUR), payload: JSON.stringify({ dispatchId: 'd7', outcome: 'failed' }) },
    { id: 'q1', type: 'question', subject: 'Retry?', from_handle: 'orca_session_id:chat-dev', to_handle: 'orca_session_id:chat-sam', created_at: iso(NOW - HOUR) },
    { id: 'z', type: 'handoff', subject: 'Unrelated', to_handle: 'dispatch:other', created_at: iso(NOW - HOUR) }
  ], owners)
  assert.deepEqual(ev.map((e: any) => [e.kind, e.actor, e.to, e.outcome, e.dispatch]), [
    ['handoff', 'HARBOR-DEV', 'Worker', '', 'd7'], ['report', 'Worker', '', 'failed', 'd7'], ['question', 'HARBOR-DEV', 'HARBOR-SKIPPER', '', null]])
  assert.deepEqual(itemEvents([], [], [{ id: 'x' }], owners), [])
})

test("a settled worker's 24 h time is its end: the link's settledAt, else Orca's completedAt", async () => {
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-DEV' }] }
    if (cmd.startsWith('bot item list') && args[4] === 'HARBOR-SKIPPER') return { items: [], page: {} }
    if (cmd.startsWith('bot item list')) return { items: [
      { uid: 'u1', number: 1, status: 'in_progress', title: 'Long job', createdAt: iso(NOW - 40 * HOUR),
        links: [{ kind: 'dispatch', ref: 'long', startedAt: iso(NOW - 40 * HOUR), settledAt: iso(NOW - 0.1 * HOUR), state: 'failed' },
          { kind: 'dispatch', ref: 'old', startedAt: iso(NOW - 30 * HOUR), state: 'completed' }] },
      { uid: 'u2', number: 2, status: 'done', title: 'Closed today', closedAt: iso(NOW - HOUR), links: [] },
      { uid: 'u3', number: 3, status: 'planned', title: 'Next', links: [] }], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [{ id: 'chat-' + args[3], home: true }] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [] }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [
      { dispatchId: 'long', workerState: 'failed', projection: { outcome: 'failed' } },
      { dispatchId: 'old', workerState: 'succeeded', projection: { outcome: 'succeeded' } }], page: {} }
    if (cmd.startsWith('orchestration worker-show')) {
      const id = args[3]
      return id === 'long' ? { dispatch: { dispatchedAt: iso(NOW - 40 * HOUR) } }
        : { dispatch: { dispatchedAt: iso(NOW - 30 * HOUR), completedAt: iso(NOW - 26 * HOUR) } }
    }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + cmd)
  }
  const snap = await createService(run, () => NOW, twoProjects).snapshot(undefined, true)
  // The 40 h run that failed 6 min ago is in; the one that ended 26 h ago is out.
  assert.deepEqual(snap.workers.map((w: any) => [w[8], w[3], w[6], w[7]]), [['long', 'Failed', NOW - 0.1 * HOUR, 'ended']])
  // Planned and recently done items are listed with their times.
  assert.deepEqual(snap.items.map((i: any) => [i[1], i[2]]).sort(), [[1, 'in_progress'], [2, 'done'], [3, 'planned']])
  assert.equal(snap.items.find((i: any) => i[1] === 2)[6].closedAt, NOW - HOUR)
})

test('0.5.2: the version the panel shows is read from orca-plugin.json, the one place it is written', () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  assert.equal(main.VERSION, manifest.version)
  assert.equal(main.pluginVersion(JSON.stringify({ version: '9.8.7' })), '9.8.7')
  assert.equal(main.pluginVersion(JSON.stringify({ version: 'latest' })), null)
  assert.equal(main.pluginVersion('not json'), null)
  // No other file carries the version: the panel has none of its own.
  for (const f of ['panel.html', 'panel.js', 'panel-arrival.js', 'panel-usage.js', 'panel-map.js', 'panel-tabs.js', 'panel-hover.js', 'state.js']) {
    const src = readFileSync(new URL('./' + f, import.meta.url), 'utf8')
    assert.ok(!src.includes("'" + manifest.version + "'") && !src.includes('>' + manifest.version + '<'), f + ' hard-codes the version')
  }
})

// ---- 0.6.0 ----
test('0.6.0: a decision is read from Orca\'s question.decisions, with its context, and a PR link becomes its GitHub address', () => {
  const q = { text: 'Why it matters.\n- Rain on Friday\n\n토요일로 옮길까요?\n   - 토요일로 (recommended)\n   - 보류',
    decisions: [{ question: '토요일로 옮길까요?', replies: [{ label: '토요일로', recommended: true }, { label: '보류', recommended: false }] }] }
  const a = main.askOf(q, 'needs_you')
  assert.deepEqual(a.options, [{ prompt: '토요일로 옮길까요?', options: ['토요일로', '보류'], recommended: 0 }])
  assert.equal(a.context, 'Why it matters.\n- Rain on Friday')
  assert.deepEqual(main.askOf(q, 'waiting'), { options: [], context: '' })
  assert.deepEqual(main.prLinks([{ kind: 'pr', ref: 'example/shop#103' }, { kind: 'pr', ref: 'x/y#1; rm -rf' }, { kind: 'dispatch', ref: 'd1' }]),
    [{ ref: 'shop#103', url: 'https://github.com/example/shop/pull/103' }])
})

test('0.6.0: Open chat and Open in Orca open in the window the person looks at', async () => {
  const orca = fakeOrca(), opened: string[] = [], copied: string[] = []
  const opener = { platform: 'darwin', openUrl: async (u: string) => { opened.push(u); return true }, copy: async (v: string) => { copied.push(v); return true } }
  const list = (orca.run as any)
  const withIds = async (args: string[]) => {
    const r = await list(args)
    if (args.join(' ') === 'bot list') r.bots = r.bots.map((b: any) => ({ ...b, id: 'id-' + b.name }))
    return r
  }
  // Reading this machine: the chat opens with Orca's own command, in this window.
  const here = createService(withIds, () => NOW, twoProjects, { opener })
  const s1 = await here.snapshot(undefined, true)
  assert.deepEqual(await here.open(s1.home['id-HARBOR-SKIPPER']), { ok: true, where: 'here' })
  assert.deepEqual(orca.calls.at(-1), ['bot', 'chats', 'open', 'chat-sam', '--bot', 'HARBOR-SKIPPER', '--focus'])
  // An item: its link, the picked option on the clipboard; only an item the last read listed.
  assert.deepEqual(await here.openItem({ bot: 'id-HARBOR-SKIPPER', number: 62, copy: 'Throw them away' }), { ok: true, where: 'here', copied: true })
  assert.equal(opened.at(-1), 'orca://bot/id-HARBOR-SKIPPER?botItem=62')
  assert.deepEqual(copied, ['Throw them away'])
  assert.deepEqual(await here.openItem({ bot: 'id-HARBOR-SKIPPER', number: 999 }), { ok: false })
  assert.deepEqual(await here.openItem({ bot: '../x', number: 62 }), { ok: false })
  assert.equal(main.botLink('id; open -a Calculator', 1), null)
  assert.equal(opened.length, 1)
})

// ---- 0.6.1: questions with their words, and what settled them ----
test('0.6.1: similar titles: the BOT: prefix and a trailing word do not hide the same subject', () => {
  assert.equal(main.similar('여름 축제 포스터 색 고르기 제안', 'HARBOR-HELPER: 여름 축제 포스터 색 고르기'), 1)
  assert.ok(main.similar('Fix login', 'Nightly run on device') < 0.5)
})

test('0.6.1: open asks carry the body; settled by the recipient\'s item (msg_000000000003 → SAM #91), by an id, or by a later message', () => {
  const T0 = NOW - 10 * HOUR
  const names = new Set(['HARBOR-HELPER', 'HARBOR-SKIPPER', 'HARBOR-QA'])
  const owners = new Map([['run:r-sam', 'HARBOR-SKIPPER'], ['run:r-ops', 'HARBOR-HELPER'], ['run:r-qa', 'HARBOR-QA']])
  const q = (id: string, from: string, to: string, subject: string, at: number, body = 'Body of ' + id) => ({ id, type: 'question', from_handle: 'x', to_handle: to,
    subject, body, thread_id: null, created_at: iso(at), payload: JSON.stringify({ botRequest: { from } }) })
  const messages = [
    q('msg_000000000003', 'HARBOR-HELPER', 'run:r-sam', '여름 축제 포스터 색 고르기 제안', T0, '파랑과 노랑 가운데 골라 주세요.'),
    { id: 'msg_auto', type: 'status', from_handle: 'run:r-sam', to_handle: 'run:r-ops', subject: 'Re', thread_id: 'msg_000000000003',
      body: 'HARBOR-SKIPPER ended its turn without answering your question', created_at: iso(T0 + 17000), payload: null },
    q('msg_named', 'HARBOR-QA', 'run:r-sam', 'Which device?', T0),
    q('msg_later', 'HARBOR-QA', 'run:r-sam', 'Start time of the parade?', T0),
    { id: 'msg_ans', type: 'status', from_handle: 'run:r-sam', to_handle: 'run:r-qa', subject: 'Start time of the parade', body: 'At ten',
      thread_id: null, created_at: iso(T0 + HOUR), payload: null },
    q('msg_open', 'HARBOR-HELPER', 'run:r-sam', 'Still open question', T0)]
  const card = (bot: string, i: any) => main.itemCard(bot, { createdAt: T0 + 9000, ...i })
  const cards = [card('HARBOR-SKIPPER', { number: 91, title: 'HARBOR-HELPER: 여름 축제 포스터 색 고르기', status: 'canceled', closedAt: T0 + 3600000, closeNote: 'Sam이 노랑으로 정함' }),
    card('HARBOR-QA', { number: 4, title: 'Device matrix', status: 'done', closedAt: T0 + 7200000, description: 'asked in msg_named' }),
    card('HARBOR-HELPER', { number: 7, title: 'Still open question', status: 'waiting' })]
  const asks = main.openAsks(messages, names, owners, cards, NOW)
  const by = Object.fromEntries(asks.map((a: any) => [a.id, a]))
  assert.equal(by.msg_000000000003.body, '파랑과 노랑 가운데 골라 주세요.')
  assert.deepEqual(by.msg_000000000003.after.map((x: any) => x.kind), ['noanswer'])
  assert.deepEqual([by.msg_000000000003.settled.how, by.msg_000000000003.settled.bot, by.msg_000000000003.settled.number], ['closed', 'HARBOR-SKIPPER', 91])
  assert.deepEqual([by.msg_named.settled.how, by.msg_named.settled.number, by.msg_named.settled.asker], ['closed', 4, true], "the asker's item it was for is closed")
  assert.deepEqual([by.msg_later.settled.how, by.msg_later.settled.id], ['reply', 'msg_ans'])
  assert.equal(by.msg_open.settled, null, "the asker's own open item does not settle it")
})

// 0.6.2: an item showed "Failed" for ever: the dispatch it links to, ctx_bbbbbb,
// failed, but Orca handed it on (handedOnTo) to ctx_dddddd (succeeded), which handed on to
// ctx_aaaaaa (succeeded). Read through a full snapshot.
function chainOrca(endState: string) {
  const items = { 'HARBOR-BERTH-GIFT-CARDS': [{ number: 30, status: 'waiting', title: '화분 이름표 다시 쓰기', updatedAt: iso(NOW - HOUR),
    wait: { text: 'Sam review', at: iso(NOW - HOUR) },
    links: [{ kind: 'dispatch', ref: 'ctx_bbbbbb', title: 'Write the labels', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'failed' }] }] }
  const dispatches = [
    { dispatchId: 'ctx_bbbbbb', runId: 'r', workerState: 'failed', projection: { outcome: 'failed' } },
    { dispatchId: 'ctx_dddddd', runId: 'r', workerState: 'succeeded', projection: { outcome: 'succeeded' } },
    { dispatchId: 'ctx_aaaaaa', runId: 'r', workerState: endState, projection: { outcome: endState }, resource: { priorOwnerDispatchIds: ['ctx_bbbbbb', 'ctx_dddddd'] } }]
  return async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-BERTH-GIFT-CARDS' }] }
    if (cmd.startsWith('bot item list')) return { items: (items as any)[args[4]] ?? [], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
    if (cmd.startsWith('orchestration worker-list')) return { workers: dispatches, page: {} }
    if (cmd.startsWith('orchestration worker-show')) {
      const id = args[args.indexOf('--dispatch') + 1]
      return { dispatch: { dispatchedAt: iso(NOW - 3 * HOUR), completedAt: iso(NOW - 2.5 * HOUR), followUpOf: null },
        handedOnTo: id === 'ctx_bbbbbb' ? 'ctx_dddddd' : id === 'ctx_dddddd' ? 'ctx_aaaaaa' : null }
    }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected command ' + cmd)
  }
}
test('0.6.2: a failed dispatch handed on to follow-ups that succeeded is not a failure (such a chain)', async () => {
  const snap = await createService(chainOrca('succeeded'), () => NOW, twoProjects).snapshot(undefined, true)
  const row = snap.workers.find((w: unknown[]) => w[8] === 'ctx_bbbbbb')
  assert.equal(row[3], 'Handed on')
  // The panel's one state: no "Needs check", no "1 worker failed", the timeline says it restarted.
  const g = globalThis as any, prevState = g.BotState
  new Function(readFileSync(new URL('./state.js', import.meta.url), 'utf8'))()
  const st = g.BotState.deriveState(snap, NOW, new Set())
  g.BotState = prevState
  assert.equal(st.attention.length, 0)
  assert.equal(st.byBot['HARBOR-BERTH-GIFT-CARDS'].work.includes('failed'), false)
  const t = st.tasks.find((x: any) => x.number === 30)
  assert.equal(t.axes.includes('attention'), false)
  assert.ok(t.events.some((e: any) => e.kind === 'Handed on'))
  assert.equal(t.events.some((e: any) => e.kind === 'Failed'), false)
})
test('0.6.2: a chain that ends in a failure still shows failed', async () => {
  const snap = await createService(chainOrca('failed'), () => NOW, twoProjects).snapshot(undefined, true)
  assert.equal(snap.workers.find((w: unknown[]) => w[8] === 'ctx_bbbbbb')[3], 'Failed')
})
test('0.6.2: resolveWorker: the chain end decides, the newest fact wins, cycles stop', () => {
  const next = new Map([['a', 'b'], ['b', 'c']]), st = (m: Record<string, string>) => (id: string) => m[id] || ''
  assert.equal(main.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'Completed' }) }).status, 'Handed on')
  assert.equal(main.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'In progress' }) }).status, 'Handed on')
  assert.equal(main.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'Failed' }) }).status, 'Failed')
  assert.equal(main.resolveWorker('a', 'Completed', { next, statusOf: st({ c: 'Failed' }) }).status, 'Completed')
  assert.equal(main.resolveWorker('x', 'Failed', { next: new Map([['x', 'y'], ['y', 'x']]), statusOf: st({}) }).status, 'Failed')
  // Item link settled later than the worker's own end: the link's state wins; earlier: the worker's.
  assert.equal(main.resolveWorker('z', 'Failed', { next: new Map(), statusOf: st({}), link: { state: 'completed', settledAt: NOW }, ownAt: NOW - HOUR }).status, 'Completed')
  assert.equal(main.resolveWorker('z', 'Failed', { next: new Map(), statusOf: st({}), link: { state: 'completed', settledAt: NOW - 2 * HOUR }, ownAt: NOW - HOUR }).status, 'Failed')
})

// 0.6.3: Orca renamed HARBOR-SKIPPER to HARBOR-LEAD. The same Orca as fakeOrca after the rename: every
// CLI answer says HARBOR-LEAD, the mail history still says HARBOR-SKIPPER, and one new question comes
// from HARBOR-LEAD. The CLI must be called with the name Orca knows now.
function renamedOrca(both = false) {
  const base = fakeOrca(), calls: string[][] = []
  const run = async (args: string[]) => {
    calls.push(args)
    assert.ok(!args.includes('HARBOR-SKIPPER'), 'CLI called with the old name: ' + args.join(' '))
    const r: any = await base.run(args.map(a => a === 'HARBOR-LEAD' ? 'HARBOR-SKIPPER' : a))
    if (args[0] === 'orchestration' && args[1] === 'inbox') return { messages: [...r.messages,
      { id: 'm7', type: 'question', subject: 'Ship the gift build?', to_handle: 'orca_session_id:chat-gift', body: 'Today?',
        created_at: iso(NOW - HOUR / 4), payload: JSON.stringify({ botRequest: { from: 'HARBOR-LEAD' } }) }] }
    const renamed = JSON.parse(JSON.stringify(r).replaceAll('HARBOR-SKIPPER', 'HARBOR-LEAD'))
    if (both && args.join(' ') === 'bot list') {
      renamed.bots = renamed.bots.map((b: any) => ({ ...b, id: 'id-' + (b.name === 'HARBOR-LEAD' ? 'coord' : b.name) }))
      renamed.bots.push({ id: 'id-coord', name: 'HARBOR-SKIPPER' })
    }
    return renamed
  }
  return { run, calls }
}
const shape = (s: any) => ({ ...s, at: 0, inbox: 0, meta: 0, home: Object.keys(s.home), chats: Object.keys(s.chats),
  items: s.items.map((i: any[]) => [...i.slice(0, 5), !!i[5], i[6]]) })

test('0.6.3: with only HARBOR-LEAD in Orca the snapshot works and matches the one before the rename', async () => {
  const before = await createService(fakeOrca().run, () => NOW, twoProjects).snapshot(undefined, true)
  const orca = renamedOrca()
  const service = createService(orca.run, () => NOW, twoProjects)
  const snap = await service.snapshot(undefined, true)
  assert.deepEqual(snap.bots, ['HARBOR-LEAD', 'HARBOR-BERTH-GIFT-CARDS', 'other-project', 'HARBOR-LAPTOP'])
  assert.equal(snap.meta['HARBOR-LEAD'].role, 'manager')
  assert.equal(snap.icons['HARBOR-LEAD'], 'flag')
  // Old mail (to and from HARBOR-SKIPPER) and the new name's items, chats and notes are one bot.
  const { flows, asks, ...rest } = shape(snap)
  const { flows: flowsBefore, asks: asksBefore, ...restBefore } = shape(before)
  const note = (s: any) => JSON.parse(JSON.stringify(s).replaceAll('HARBOR-LEAD', 'HARBOR-SKIPPER'))
  assert.deepEqual(note(rest), restBefore)
  assert.deepEqual(rest.items.find((i: any[]) => i[1] === 53)[6].request, { id: 'm1', peer: 'HARBOR-LEAD', answered: 0 })
  assert.deepEqual(note(flows.filter((f: any) => f.id !== 'm7')), flowsBefore)
  assert.deepEqual(note(asks.filter((q: any) => q.id !== 'm7')), asksBefore)
  const m7 = flows.find((f: any) => f.id === 'm7')
  assert.deepEqual([m7.a, m7.b, m7.kind], ['HARBOR-LEAD', 'HARBOR-BERTH-GIFT-CARDS', 1])
  assert.ok(orca.calls.some(a => a.join(' ') === 'bot item list --bot HARBOR-LEAD --all --limit 100'))
  assert.deepEqual(await service.open(snap.home['HARBOR-LEAD']), { ok: true, where: 'here' })
  assert.deepEqual(orca.calls.at(-1), ['bot', 'chats', 'open', 'chat-sam', '--bot', 'HARBOR-LEAD', '--focus'])
  // Live changes may name either.
  assert.deepEqual(service.apply({ busy: ['HARBOR-LEAD', 'HARBOR-SKIPPER'] })!.busy, ['HARBOR-LEAD'])
})

test('0.6.3: both names listed with the same bot.id: one Coordinator, read under its current name', async () => {
  const orca = renamedOrca(true)
  const snap = await createService(orca.run, () => NOW, twoProjects).snapshot(undefined, true)
  assert.deepEqual(snap.bots, ['id-coord', 'id-HARBOR-BERTH-GIFT-CARDS', 'id-other-project', 'HARBOR-LAPTOP'])
  assert.equal(orca.calls.filter(a => a[0] === 'bot' && a[1] === 'item').length, 3)
})

test('0.6.3: a live post stays under the post limit: flows without bodies (kept by the panel), no asks, else a reload', () => {
  const flows = Array.from({ length: 300 }, (_, n) => ({ id: 'f' + n, a: 'SAM', b: 'HELPER', time: n, title: 'T' + n, kind: 1, body: 'x'.repeat(1200) }))
  const change = { flows, asks: [{ id: 'q', body: 'y'.repeat(1200) }], busy: ['SAM'], mode: 'files', label: 'L', reason: '' }
  assert.ok(Buffer.byteLength(JSON.stringify(change)) > 256 * 1024)
  const out: any = main.livePayload(change)
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= main.LIVE_LIMIT)
  assert.equal(out.asks, undefined)
  assert.deepEqual(out.flows[0], { id: 'f0', a: 'SAM', b: 'HELPER', time: 0, title: 'T0', kind: 1, keep: 1 })
  assert.deepEqual(out.busy, ['SAM'])
  assert.equal(out.reload, undefined)
  // Still too big without bodies: only the small fields go, and the panel reads the snapshot.
  const huge: any = main.livePayload({ items: [['SAM', 1, 'open', 'z'.repeat(300 * 1024)]], busy: ['SAM'], mode: 'files' })
  assert.deepEqual(huge, { busy: ['SAM'], mode: 'files', reload: true })
  // A small change is sent as it is (apart from asks).
  assert.deepEqual(main.livePayload({ busy: [], mode: 'polling' }), { busy: [], mode: 'polling' })
})

test('a run inferred from a different thread does not turn an unattributed reply into a confirmed map edge', () => {
  const request = { type: 'question', to_handle: 'run:unknown', created_at: iso(NOW - HOUR),
    payload: { botRequest: { from: 'HARBOR-SKIPPER' } } }
  const answer = { type: 'status', created_at: iso(NOW) }
  const flows = conversations([
    { ...request, id: 'a' }, { ...answer, id: 'aa', thread_id: 'a', payload: { botAnswer: { from: 'HARBOR-DEV' } } },
    { ...request, id: 'b' }, { ...answer, id: 'bb', thread_id: 'b' }
  ], new Set(['HARBOR-SKIPPER', 'HARBOR-DEV']), new Map(), [], NOW)
  assert.deepEqual(flows.filter((f: any) => f.inferred).map((f: any) => f.id).sort(), ['b', 'bb'])
  assert.deepEqual(flows.filter((f: any) => !f.inferred).map((f: any) => f.id).sort(), ['a', 'aa'])
})

test('0.8.0: a decision option goes to the item\'s bot as a handoff from the plugin, built from the worker\'s own copy', async () => {
  const orca = fakeOrca()
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd.startsWith('bot item list') && args[4] === 'HARBOR-SKIPPER') return { items: [
      { number: 62, status: 'needs-you', title: 'Old rope cleanup', chat: { id: 'chat-sam' }, links: [],
        question: { text: 'Throw the old ropes away?', ask: { questions: [{ prompt: 'Throw the old ropes away?', options: ['Yes', 'No'], recommended: 0 }] } } }], page: {} }
    if (cmd.startsWith('orchestration send')) { orca.calls.push(args); return { messageId: 'msg_x' } }
    return orca.run(args)
  }
  const service = createService(run, () => NOW, twoProjects)
  await service.snapshot(undefined, true)
  assert.deepEqual(await service.answer({ bot: 'HARBOR-SKIPPER', number: 62, label: 'Maybe' }), { ok: false, reason: 'no_option' })
  assert.deepEqual(await service.answer({ bot: 'HARBOR-SKIPPER', number: 5, label: 'Yes' }), { ok: false, reason: 'not_open' })
  assert.ok(!orca.calls.some(a => a[0] === 'orchestration' && a[1] === 'send'))
  const r = await service.answer({ bot: 'HARBOR-SKIPPER', number: 62, label: 'Yes' })
  assert.equal(r.ok, true)
  assert.equal(r.messageId, 'msg_x')
  const sent = orca.calls.at(-1)!
  assert.deepEqual(sent.slice(0, 11), ['orchestration', 'send', '--from', 'plugin:lrlr-studio.bot-control', '--to', 'bot:HARBOR-SKIPPER', '--type', 'handoff', '--item', '62', '--subject'])
  assert.equal(sent[11], 'Your owner chose "Yes" on #62')
  assert.ok(sent[13].includes('Chosen: Yes') && sent[13].includes('Throw the old ropes away?'))
  assert.ok(!sent.includes('--wait'), 'it does not wait for a reply')
})

// 0.8.4: Usage by bot showed "Harbor Sam" for the Coordinator (and "Harbor Pier Weigher" for the rest):
// the usage context answered full names (HARBOR-SKIPPER), which the panel title-cased, and a bot's home
// folder never matched (the snapshot's bots are panel ids). Now it answers panel ids, as the snapshot.
test('0.8.4: usage names bots by panel id; the harbor-skipper and harbor-lead homes and the chat are one Coordinator row', async () => {
  const orca = renamedOrca()
  const service = createService(orca.run, () => NOW, twoProjects)
  await service.snapshot(undefined, true)
  const ctx = service.usageContext()
  assert.equal(ctx.chatBot('chat-sam'), 'HARBOR-LEAD')
  assert.equal(ctx.chatBot('chat-gift'), 'HARBOR-BERTH-GIFT-CARDS')
  assert.equal(ctx.chatBot('nope'), null)
  for (const slug of ['harbor-skipper', 'harbor-lead', 'HARBOR-LEAD']) assert.equal(ctx.botOfHome(slug), 'HARBOR-LEAD', slug)
  assert.equal(ctx.botOfHome('harbor-berth-gift-cards'), 'HARBOR-BERTH-GIFT-CARDS')
  assert.equal(ctx.botOfHome('harbor-unknown'), null)
  // Transcripts in both Coordinator homes and in its chat: one row, HARBOR-LEAD, with all of their tokens.
  const dir = mkdtempSync(join(tmpdir(), 'bc-usage-names-'))
  try {
    const line = (id: string, session: string, cwd: string, n: number) => JSON.stringify({ type: 'assistant', timestamp: iso(NOW - HOUR), sessionId: session, cwd,
      message: { id, model: 'claude-opus-5-5', usage: { input_tokens: n, output_tokens: 1 } } }) + '\n'
    const p = join(dir, 'claude', 'proj'); mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'a.jsonl'), line('a', 'sa', '/Users/sam/.orca/bots/harbor-skipper', 10))
    writeFileSync(join(p, 'b.jsonl'), line('b', 'sb', '/Users/sam/.orca/bots/harbor-lead', 20))
    writeFileSync(join(p, 'c.jsonl'), line('c', 'prov-chat', '/somewhere/else', 30))
    writeFileSync(join(p, 'd.jsonl'), line('d', 'sd', '/Users/sam/.orca/bots/harbor-berth-gift-cards', 5))
    const open = (path: string) => ({ prepare: (sql: string) => ({ all: () => path.endsWith('agent-session-domain.db')
      ? [{ session_id: 'chat-sam', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'prov-chat' } }] }) }] : [] }), close() {} })
    for (const f of ['agent-session-domain.db', 'orchestration.db', 'bot-work.sqlite']) writeFileSync(join(dir, f), '')
    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }, clock: () => NOW, open, readLimits: () => ({}) })
    await usage.scan()
    const a = usage.aggregate(ctx)
    assert.deepEqual(a.agents.map((x: any) => [x.bot, x.today[0]]), [['HARBOR-LEAD', 60], ['HARBOR-BERTH-GIFT-CARDS', 5]])
    assert.equal(a.sources.unmapped, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// 0.8.6: the mail is read over the panel's widest window (7 days, the open questions), not a fixed 1,000
// rows; the warning names from when mail is missing, and only when the window was really cut off.
const MIN = 60000
// `total` rows, the newest first, one every `every` ms before NOW; the reply honours --limit.
const mailbox = (total: number, every: number) => {
  const rows = Array.from({ length: total }, (_, i) => ({ id: 'x' + i, type: 'status', subject: 's' + i, created_at: iso(NOW - i * every), payload: null }))
  const asked: number[] = []
  const read = async (args: string[]) => {
    assert.deepEqual(args.slice(0, 4), ['orchestration', 'inbox', '--full', '--limit'])
    const n = Number(args[4]); asked.push(n)
    return { messages: rows.slice(0, n) }
  }
  return { read, asked }
}
test('0.8.6 inbox: a full window is no warning, whatever the row count', async () => {
  // 1,000 rows exactly, back 8 days: the window is covered by the first read.
  let box = mailbox(1000, 12 * MIN)
  let r = await main.readInbox(box.read, NOW)
  assert.deepEqual([r.reads, r.cut, box.asked], [1, false, [1000]])
  assert.equal(main.inboxWarning(r), '')
  // 1,200 rows in all, back 4 days (Orca keeps no more): the second read returns fewer than asked.
  box = mailbox(1200, 5 * MIN)
  r = await main.readInbox(box.read, NOW)
  assert.equal(r.messages.length, 1200); assert.equal(r.cut, false); assert.equal(r.reads, 2)
  assert.ok(box.asked[1] > 1200 && box.asked[1] <= main.INBOX_MAX, String(box.asked))
  assert.equal(main.inboxWarning(r), '')
  // The next read starts where this one ended: one call.
  const box2 = mailbox(1205, 5 * MIN), r2 = await main.readInbox(box2.read, NOW, r.next)
  assert.deepEqual([r2.reads, r2.cut, r2.messages.length], [1, false, 1205])
  // 3,000 rows over 6 days: grown from the rate seen, then all there.
  box = mailbox(3000, 2.88 * MIN)
  r = await main.readInbox(box.read, NOW)
  assert.deepEqual([r.cut, r.messages.length], [false, 3000])
  assert.ok(r.reads <= 3, String(box.asked))
  assert.ok(r.ms >= 0)
})
test('inbox: when so many rows are more than a command can bring, what a smaller read brought is used, as cut, and the next read asks for no more than works', async () => {
  const big = (works: number, box = mailbox(9000, MIN)) => ({ box, read: async (args: string[]) => { const r = await box.read(args); if (Number(args[4]) > works) throw Object.assign(Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }); return r } })
  const b = big(1500), r: any = await main.readInbox(b.read, NOW); assert.equal(b.box.asked.length, 2)
  assert.deepEqual([r.messages.length, r.cut, r.limit, r.most], [1000, true, 1000, 1000]); assert.match(main.inboxWarning(r), /^Messages before /)
  b.box.asked.length = 0; await main.readInbox(b.read, NOW, r.next, undefined, { most: r.most }); assert.deepEqual(b.box.asked, [1000])
  // What worked before is too much now: half of it, and so on. Not even the smallest: an error, as any.
  const c = big(3000), s: any = await main.readInbox(c.read, NOW, 8000); assert.deepEqual(c.box.asked, [8000, 4000, 2000]); assert.deepEqual([s.messages.length, s.cut], [2000, true])
  await assert.rejects(main.readInbox(big(500).read, NOW)); await assert.rejects(main.readInbox(b.read, NOW, 1000, undefined, { stopped: () => true }), 'nobody waits any more')
})
test('inbox: the whole service comes up with such a mailbox, and a reload tries the large read again', async () => {
  const orca = fakeOrca(), box = mailbox(9000, MIN), svc = createService(async (args: string[]) => { if (args[1] !== 'inbox') return orca.run(args); const r = await box.read(args); if (Number(args[4]) > 1500) throw Error('too much'); return r }, () => NOW, twoProjects)
  const s = await svc.snapshot(undefined, true); assert.equal(s.inbox.rows, 1000); assert.ok(s.warnings.some((w: string) => w.startsWith('Messages before')))
  box.asked.length = 0; await svc.snapshot(undefined, true); assert.equal(box.asked.length, 2)
})
test('inbox: after one slow moment the large read is tried again in five minutes, after one too large in an hour', async () => {
  for (const [code, again] of [['TIMEOUT', 5], ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 60]] as const) {
    let now = NOW, fails = true; const orca = fakeOrca(), box = mailbox(6000, MIN), svc = createService(async (args: string[]) => { if (args[1] !== 'inbox') return orca.run(args); const r = await box.read(args); if (fails && Number(args[4]) > 1500) throw Object.assign(Error('no'), { detail: { code } }); return r }, () => now, twoProjects)
    const rows = async (min: number) => { now = NOW + min * MIN; return (await svc.snapshot()).inbox.rows }
    assert.equal(await rows(0), 1000); fails = false; assert.equal(await rows(again - 1), 1000, code); assert.equal(await rows(again + 1), 6000, code)
  }
})
test('0.8.6 inbox: a cut window warns with the time of the oldest row read', async () => {
  const prevTz = STATE.timeZone()
  STATE.setTimeZone('UTC')
  try {
    // A row every 30 s: the most rows read (INBOX_MAX) reach back about 3.5 days, not 7.
    const box = mailbox(30000, 30000)
    const r = await main.readInbox(box.read, NOW)
    assert.equal(r.limit, main.INBOX_MAX); assert.equal(r.messages.length, main.INBOX_MAX); assert.equal(r.cut, true)
    const oldest = NOW - (main.INBOX_MAX - 1) * 30000
    assert.equal(r.oldest, oldest)
    assert.equal(main.timeLabel(oldest), 'Dec 10 21:40')
    assert.equal(main.inboxWarning(r), 'Messages before Dec 10 21:40 UTC not loaded: map links and history older than that may be missing')
    assert.equal(main.timeLabel(Date.parse('2026-12-14T01:20:00Z')), 'Dec 14 01:20')
    // Mail that starts after the window start is not cut when fewer rows came back than asked.
    assert.equal(main.inboxWarning({ cut: false, oldest }), '')
  } finally { STATE.setTimeZone(prevTz) }
})
test('0.8.6 inbox: the snapshot warns only for a cut window, and keeps every row it read', async () => {
  const prevTz = STATE.timeZone()
  STATE.setTimeZone('UTC')
  try {
    for (const [total, every, warned] of [[1000, 12 * MIN, false], [2500, 3 * MIN, false], [30000, 30000, true]] as const) {
      const orca = fakeOrca(), box = mailbox(total, every)
      const service = createService(async (args: string[]) => args[1] === 'inbox' ? box.read(args) : orca.run(args), () => NOW, twoProjects)
      const snap = await service.snapshot(undefined, true)
      const w = snap.warnings.filter((x: string) => x.startsWith('Messages') || x.startsWith('Message history'))
      assert.deepEqual(w, warned ? ['Messages before Dec 10 21:40 UTC not loaded: map links and history older than that may be missing'] : [], String(total))
      assert.equal(snap.inbox.rows, Math.min(total, main.INBOX_MAX)); assert.equal(snap.inbox.cut, warned)
      assert.ok(Number.isFinite(snap.inbox.ms))
    }
  } finally { STATE.setTimeZone(prevTz) }
})

test('0.8.9: HARBOR-LAPTOP is placed from the layout (inbox fallback, saved env read-only, and local) and openWorker opens a chat worker, never by terminal switch', async () => {
  const orca = fakeOrca()
  // (b) Inbox-derived Laptop state: Ops sends a handoff to HARBOR-LAPTOP and Laptop replies.
  const laptopTime = NOW - 2 * HOUR
  const laptopReply = NOW - 90 * MIN
  const runWithMb = async (args: string[]) => {
    if (args[0] === 'terminal' && args[1] === 'switch') {
      orca.calls.push(args)
      // As Orca answers: every worker is a chat, and a chat is not a terminal.
      if (args[3].startsWith('structworker_')) throw Object.assign(Error('Orca command failed'), { detail: { code: 'terminal_unsupported_for_agent_session', stderr: 'is a chat worker, not a terminal' } })
      return { focus: { navigated: true } }
    }
    if (args[0] === 'worktree' && args[1] === 'activate') { orca.calls.push(args); return { activated: true, hostWindow: 'requested' } }
    if (args[0] === 'window' && args[1] === 'list') return { windows: [{ windowKey: 'main', view: { activeWorkspace: { hostId: 'local', workspaceKey: 'repo1::/w/ws1' } } }] }
    if (args[0] === 'bot' && args[1] === 'item' && args.includes('HARBOR-HELPER')) return { items: [], page: {} }
    if (args[0] === 'bot' && args[1] === 'chats' && args.includes('HARBOR-HELPER')) return { chats: [{ id: 'chat-helper', home: true, closed: false }] }
    const res = await orca.run(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      return { bots: [...res.bots, { name: 'HARBOR-HELPER', id: 'id-helper' }] }
    }
    if (args[0] === 'orchestration' && args[1] === 'worker-list') {
      return {
        workers: [
          { dispatchId: 'd1', runId: 'run1', workerState: 'working', agentTerminalHandle: 'structworker_live_1', terminalState: 'active',
            resource: { endpointIncarnation: 'structured:aaaaaaaa-1111-4222-8333-444444444444' }, projection: { outcome: 'in_progress', liveness: { verdict: 'live' }, workspace: { id: 'repo1::/w/ws1' } } },
          { dispatchId: 'd-done', runId: 'run2', workerState: 'succeeded', agentTerminalHandle: 'structworker_old_2', terminalState: 'released',
            projection: { outcome: 'succeeded', liveness: { verdict: 'idle' } } }
        ],
        page: {}
      }
    }
    if (args[0] === 'orchestration' && args[1] === 'inbox') {
      return {
        messages: [
          ...res.messages,
          { id: 'laptop1', type: 'handoff', from_handle: 'orca_session_id:chat-helper', to_handle: 'bot:HARBOR-LAPTOP',
            subject: '노트북 설치와 설정', body: 'install plugin', created_at: iso(laptopTime),
            payload: JSON.stringify({ botRequest: { from: 'HARBOR-HELPER' } }) },
          { id: 'laptop2', type: 'status', thread_id: 'laptop1', from_handle: 'orca_session_id:chat-laptop-remote', to_handle: 'orca_session_id:chat-helper',
            subject: 'Re: 노트북 설치와 설정', body: 'done', created_at: iso(laptopReply),
            payload: JSON.stringify({ requestId: 'laptop1', botAnswer: { from: 'HARBOR-LAPTOP' } }) }
        ]
      }
    }
    return res
  }
  const openedUrls: string[] = []
  const opener = { platform: 'darwin', openUrl: async (u: string) => { openedUrls.push(u); return true }, copy: async () => true }
  const svc = createService(runWithMb, () => NOW, twoProjects, { opener })
  const snap = await svc.snapshot(undefined, true)
  assert.ok(snap.bots.includes('HARBOR-LAPTOP'), 'HARBOR-LAPTOP added when the layout has it')
  assert.equal(snap.meta['HARBOR-LAPTOP'].role, 'remote')
  assert.deepEqual(snap.remoteBots, { 'HARBOR-LAPTOP': { where: 'the other Orca', lastSeen: laptopReply } })
  const laptopFlows = snap.flows.filter((f: any) => f.a === 'HARBOR-LAPTOP' || f.b === 'HARBOR-LAPTOP')
  assert.equal(laptopFlows.length, 2, 'real flows to and from HARBOR-LAPTOP are kept')
  // openWorker: a chat worker in a project folder opens that folder (worker-open.test.ts has every kind)
  const rLive = await svc.openWorker({ id: 'd1', bot: 'HARBOR-SKIPPER', number: 8 })
  assert.deepEqual(rLive, { ok: true, where: 'here', name: '', kind: 'folder', folder: 'ws1' })
  assert.deepEqual(orca.calls.at(-1), ['worktree', 'activate', '--worktree', 'id:repo1::/w/ws1'])
  assert.ok(!orca.calls.some(c => c[0] === 'terminal'), 'no terminal switch for a chat')
  // (a) Saved environment matching laptop is read read-only for real state (no remoteBots fallback).
  const envCalls: [string, string][] = []
  const runInEnv = async (args: string[], _sig: any, env = '') => {
    envCalls.push([env, args.join(' ')])
    if (args.join(' ') === 'environment list') return { environments: [{ name: 'laptop' }] }
    if (env === 'laptop' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-laptop' }] }
    if (env === 'laptop' && args[0] === 'worktree') return { worktrees: [{ bot: 'HARBOR-LAPTOP', isArchived: false, agents: [{ paneKey: 'p-laptop', state: 'working', title: 'Home' }] }] }
    if (env === 'laptop' && args[0] === 'bot' && args[1] === 'chats') return { chats: [{ id: 'chat-laptop', home: true, closed: false, lastActivityAt: NOW }] }
    throw Error('unexpected env call ' + env + ' ' + args.join(' '))
  }
  const svcEnv = createService(runWithMb, () => NOW, twoProjects, { opener, runInEnv })
  const snapEnv = await svcEnv.snapshot(undefined, true)
  assert.equal(snapEnv.remoteBots, undefined, 'real state read from saved laptop environment')
  assert.ok(snapEnv.home['id-laptop'], 'Laptop home chat token available')
  assert.ok(snapEnv.panes.some((p: any[]) => p[0] === 'id-laptop' && p[2] === true), 'working pane from saved env')
  assert.ok(envCalls.some(([e, c]) => e === 'laptop' && c === 'bot list'))
  // (c) Local on Laptop: HARBOR-LAPTOP in local bot list gives real state and no remoteBots.
  const runLocalMb = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'item' && args.includes('HARBOR-LAPTOP')) return { items: [], page: {} }
    if (args[0] === 'bot' && args[1] === 'chats' && args.includes('HARBOR-LAPTOP')) return { chats: [{ id: 'chat-laptop-local', home: true, closed: false }] }
    const res = await runWithMb(args)
    if (args[0] === 'bot' && args[1] === 'list') return { bots: [...res.bots, { name: 'HARBOR-LAPTOP', id: 'id-laptop-local' }] }
    return res
  }
  const snapLocal = await createService(runLocalMb, () => NOW, twoProjects, { opener }).snapshot(undefined, true)
  assert.equal(snapLocal.remoteBots, undefined, 'local Laptop uses real state')
  assert.ok(snapLocal.home['id-laptop-local'])
})

test('0.9.1: Sam direct prompts merge into flows, live checkPrompts updates them, missing transcripts stay quiet, and dispatchStarters attributes cross-bot linked workers to their starter', async () => {
  const orca = fakeOrca()
  const baseRun = orca.run
  // Make HARBOR-SKIPPER's item #99 ALSO link d1 (which belongs to HARBOR-HELPER in dispatchStarters).
  const runCross = async (args: string[]) => {
    const res: any = await baseRun(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      return { bots: [...res.bots, { name: 'HARBOR-HELPER' }].map((b: any) => ({ ...b, id: 'id-' + b.name.toLowerCase() })) }
    }
    if (args[0] === 'bot' && args[1] === 'chats' && args.includes('HARBOR-HELPER')) {
      return { chats: [{ id: 'chat-helper', home: true, homeOf: 'owner', closed: false }] }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args.includes('HARBOR-HELPER')) {
      return {
        items: [{
          uid: 'u-ops-212', number: 212, status: 'in_progress', title: 'HELPER 0.9.1',
          links: [{ kind: 'dispatch', ref: 'd1', state: 'working', startedAt: iso(NOW - 300000), title: 'HELPER 0.9.1' }]
        }]
      }
    }
    return res
  }
  const longText = 'Check /Users/sam/secret.txt with token=ghp_1234567890abcdef and make sure the Owner card aligns cleanly across every width'
  let livePrompts = [{ id: 'p:u1', bot: 'id-harbor-helper', chatId: 'chat-helper', time: NOW - 60000, text: longText }]
  const prompts = { read: () => ({ prompts: livePrompts, available: true }) }
  const dispatchStarters = () => ({ byBotId: new Map([['d1', 'id-harbor-helper']]), byCreator: new Map() })

  const svc = createService(runCross, () => NOW, twoProjects, { prompts, dispatchStarters })
  const snap = await svc.snapshot(undefined, true)
  assert.equal(snap.promptsAvailable, true)
  const pFlows = snap.flows.filter((f: any) => f.kind === 4)
  assert.equal(pFlows.length, 1)
  assert.equal(pFlows[0].a, 'ME')
  assert.equal(pFlows[0].b, 'id-harbor-helper')
  assert.ok(pFlows[0].title.length <= 81, 'prompt title capped at 80 chars + ellipsis: ' + pFlows[0].title.length)
  assert.ok(!pFlows[0].body.includes('/Users/sam'), 'local paths redacted')
  assert.ok(!pFlows[0].body.includes('ghp_1234567890abcdef'), 'tokens redacted')
  // Cross-bot linked dispatch d1 is attributed to its starter (id-harbor-helper #212), not SAM #8.
  const w1 = snap.workers.find((w: any[]) => w[8] === 'd1')
  assert.ok(w1, 'd1 present in workers')
  assert.equal(w1[0], 'id-harbor-helper', 'starter bot id-harbor-helper wins over SAM link')
  assert.equal(w1[1], 212, 'starter item #212 wins')

  // Live prompt update: appending a new prompt triggers flows update via apply({ checkPrompts: true })
  livePrompts = [
    { id: 'p:u2', bot: 'id-harbor-skipper', chatId: 'chat-sam', time: NOW - 5000, text: 'Second prompt to Manager' },
    ...livePrompts
  ]
  const liveOut = svc.apply({ checkPrompts: true })
  assert.ok(liveOut && Array.isArray(liveOut.flows), 'checkPrompts emits updated flows')
  assert.ok(liveOut.flows.some((f: any) => f.id === 'p:u2' && f.a === 'ME' && f.b === 'id-harbor-skipper' && f.kind === 4))

  // Laptop / missing transcripts: no lines of the owner's prompts and zero warnings
  const emptySvc = createService(baseRun, () => NOW, twoProjects, { prompts: { read: () => ({ prompts: [], available: false }) } })
  const emptySnap = await emptySvc.snapshot(undefined, true)
  assert.equal(emptySnap.promptsAvailable, false)
  assert.equal(emptySnap.flows.filter((f: any) => f.kind === 4).length, 0)
  assert.equal(emptySnap.warnings.filter((w: string) => /prompt|transcript/i.test(w)).length, 0)
})

test('0.9.3: find Laptop saved environment by its bots (IP-named chosen, non-Laptop/server-only/Coordinator skipped, whatever it is called, read again while it answers)', async () => {
  const orca = fakeOrca()
  const runLocal = async (args: string[]) => orca.run(args)
  const opener = { platform: 'darwin', openUrl: async () => true, copy: async () => true }

  // 1. IP-named environment (100.64.0.21) with local HARBOR-LAPTOP (+ server Coordinator) is chosen and kept while it answers (0.16.0: src/peers.mjs).
  let envList = [{ name: '100.64.0.10' }, { name: '100.64.0.21' }]
  const calls1: [string, string][] = []
  const runInEnv1 = async (args: string[], _sig: any, env = '') => {
    calls1.push([env, args.join(' ')])
    if (args.join(' ') === 'environment list') return { environments: envList }
    if (env === '100.64.0.10' && args.join(' ') === 'bot list') return { bots: [{ name: 'OTHER-BOT', id: 'id-other' }] }
    if (env === '100.64.0.21' && args.join(' ') === 'bot list') {
      return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-laptop-ip' }, { name: 'HARBOR-LEAD', id: 'id-mgr', server: { name: 'den-desktop', on: 'den-desktop' } }] }
    }
    if (env === '100.64.0.21' && args[0] === 'worktree') {
      return { worktrees: [{ bot: 'HARBOR-LAPTOP', isArchived: false, agents: [{ paneKey: 'p-laptop-ip', state: 'working', title: 'Home' }] }] }
    }
    if (env === '100.64.0.21' && args[0] === 'bot' && args[1] === 'chats') {
      return { chats: [{ id: 'chat-laptop-ip', home: true, closed: false, lastActivityAt: NOW }] }
    }
    if (env === '100.64.0.99' && args.join(' ') === 'bot list') {
      return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-laptop-new' }] }
    }
    if (env === '100.64.0.99' && args[0] === 'worktree') return { worktrees: [] }
    if (env === '100.64.0.99' && args[0] === 'bot' && args[1] === 'chats') return { chats: [{ id: 'chat-laptop-new', home: true, closed: false, lastActivityAt: NOW }] }
    throw Error('unexpected env call ' + env + ' ' + args.join(' '))
  }
  let at1 = NOW
  const svc1 = createService(runLocal, () => at1, twoProjects, { opener, runInEnv: runInEnv1 })
  const snap1a = await svc1.snapshot(undefined, true)
  assert.equal(snap1a.remoteBots, undefined, 'IP-named Laptop env read directly (no derived remoteBots fallback)')
  assert.ok(snap1a.home['id-laptop-ip'], 'Laptop home chat loaded from 100.64.0.21')
  assert.ok(snap1a.panes.some((p: any[]) => p[0] === 'id-laptop-ip' && p[2] === true), 'working pane loaded from 100.64.0.21')
  assert.equal(calls1.filter(([e, c]) => e === '100.64.0.10' && c === 'bot list').length, 1, 'probed non-Laptop env once')

  // The next round asks 100.64.0.21 only, and not again who lives there.
  calls1.length = 0; at1 += 20000
  const snap1b = await svc1.snapshot(undefined, true)
  assert.equal(snap1b.remoteBots, undefined)
  assert.equal(calls1.filter(([e]) => e === '100.64.0.10').length, 0, 'unrelated env not re-probed')
  assert.ok(calls1.some(([e, c]) => e === '100.64.0.21' && c.startsWith('worktree ps')), 'reused cached IP env')

  // Paired under another name: found there once who lives where is asked again.
  envList = [{ name: '100.64.0.99' }]
  calls1.length = 0; at1 += 300000
  const snap1c = await svc1.snapshot(undefined, true)
  assert.equal(snap1c.remoteBots, undefined)
  assert.ok(calls1.some(([e, c]) => e === '100.64.0.99' && c === 'bot list'), 're-discovered after env list changed')

  // 2. IP-named env WITHOUT local HARBOR-LAPTOP (or only server HARBOR-LAPTOP, or Coordinator source) is NOT chosen; clean miss is cached.
  const calls2: [string, string][] = []
  const runInEnv2 = async (args: string[], _sig: any, env = '') => {
    calls2.push([env, args.join(' ')])
    if (args.join(' ') === 'environment list') return { environments: [{ name: '100.64.0.21' }, { name: '100.64.0.22' }, { name: '100.64.0.23' }] }
    if (env === '100.64.0.21' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-s', server: { name: 'mb', on: 'mb' } }] }
    if (env === '100.64.0.22' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-LAPTOP', id: 'id-laptop-coord' }] }
    if (env === '100.64.0.23' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-OTHER', id: 'id-o' }] }
    throw Error('unexpected env call ' + env + ' ' + args.join(' '))
  }
  const svc2 = createService(runLocal, () => NOW, twoProjects, { opener, runInEnv: runInEnv2 })
  const snap2a = await svc2.snapshot(undefined, true)
  assert.ok(snap2a.remoteBots?.['HARBOR-LAPTOP'], 'falls back to derived remoteBots when no eligible env has local HARBOR-LAPTOP')
  calls2.length = 0
  const snap2b = await svc2.snapshot(undefined, true)
  assert.ok(snap2b.remoteBots?.['HARBOR-LAPTOP'])
  assert.equal(calls2.filter(([, c]) => c === 'bot list').length, 0, 'clean miss cached until env list changes')

  // 3. What a computer is called says nothing: the first in the list that has the bot is taken.
  const calls3: [string, string][] = []
  const runInEnv3 = async (args: string[], _sig: any, env = '') => {
    calls3.push([env, args.join(' ')])
    if (args.join(' ') === 'environment list') return { environments: [{ name: '100.64.0.21' }, { name: 'Sam-Laptop' }] }
    if (env === 'Sam-Laptop' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-named' }] }
    if (env === '100.64.0.21' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-ip' }] }
    if (env === '100.64.0.21' && args[0] === 'worktree') return { worktrees: [] }
    if (env === '100.64.0.21' && args[0] === 'bot' && args[1] === 'chats') return { chats: [{ id: 'chat-ip', home: true, closed: false, lastActivityAt: NOW }] }
    throw Error('unexpected env call ' + env + ' ' + args.join(' '))
  }
  const svc3 = createService(runLocal, () => NOW, twoProjects, { opener, runInEnv: runInEnv3 })
  const snap3 = await svc3.snapshot(undefined, true)
  assert.equal(snap3.remoteBots, undefined)
  assert.ok(snap3.home['id-ip']); assert.equal(calls3.filter(([e]) => e === 'Sam-Laptop').length, 0, 'the second is not asked')

  // 4. An env that holds a bot of this Orca is this Orca itself and gives no bot; failing env is skipped quietly.
  const calls4: [string, string][] = []
  const runInEnv4 = async (args: string[], _sig: any, env = '') => {
    calls4.push([env, args.join(' ')])
    if (args.join(' ') === 'environment list') return { environments: [{ name: 'coord-src' }, { name: '100.64.0.11' }, { name: '100.64.0.21' }] }
    if (env === 'coord-src' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-LAPTOP', id: 'id-wrong' }] }
    if (env === '100.64.0.11') throw Error('offline')
    if (env === '100.64.0.21' && args.join(' ') === 'bot list') return { bots: [{ name: 'HARBOR-LAPTOP', id: 'id-laptop-ok' }] }
    if (env === '100.64.0.21' && args[0] === 'worktree') return { worktrees: [] }
    if (env === '100.64.0.21' && args[0] === 'bot' && args[1] === 'chats') return { chats: [{ id: 'chat-laptop-ok', home: true, closed: false, lastActivityAt: NOW }] }
    throw Error('unexpected env call ' + env + ' ' + args.join(' '))
  }
  const svc4 = createService(runLocal, () => NOW, twoProjects, { opener, runInEnv: runInEnv4 })
  const snap4 = await svc4.snapshot(undefined, true)
  assert.equal(snap4.remoteBots, undefined)
  assert.ok(snap4.home['id-laptop-ok']); assert.equal(calls4.filter(([e]) => e === 'coord-src').length, 1, 'this very Orca is not taken')
  assert.deepEqual(snap4.warnings, snap1a.warnings, 'offline env failure kept quiet with no extra warnings')
})

test('0.9.5 Laptop cross-host traces: one question each way (both directions, Manager|LAPTOP edge, live sync and dedupe)', async () => {
  // The shapes of one question between two computers, Den Desktop and Laptop (100.64.0.21):
  // - Manager -> Laptop question (msg_000000000001) lives ONLY on Laptop's DB with " on Den Desktop" suffixes.
  // - Laptop -> Manager reply (msg_000000000002) lives ONLY on Den Desktop's DB with " on Sam’s Travel Laptop" from_handle and run: to_handle.
  const LAPTOP_ID = '66666666-0000-4000-8000-000000000001'
  const MGR_CHAT = '88888888-0000-4000-8000-000000000001'
  const LAPTOP_CHAT = 'ffffffff-0000-4000-8000-000000000001'
  const MGR_RUN = 'run_000000000001'
  const T_BASE = Date.parse('2026-12-18T10:05:00Z')

  const qDeskToLaptop = {
    id: 'msg_000000000001',
    run_id: 'run_unbound',
    type: 'question',
    subject: '등대 불 켜는 시간',
    body: '등대 불은 몇 시에 켜나요?',
    from_handle: `orca_session_id:${MGR_CHAT} on Den Desktop`,
    to_handle: `orca_session_id:${LAPTOP_CHAT}`,
    thread_id: null,
    payload: JSON.stringify({
      botRequest: {
        from: 'HARBOR-LEAD on Den Desktop',
        for: 'your owner',
        kind: 'question: answer it; the job stays theirs'
      }
    }),
    sequence: 5,
    created_at: '2026-12-18T10:01:00Z'
  }
  const rLaptopToDesk = {
    id: 'msg_000000000002',
    run_id: MGR_RUN,
    type: 'status',
    subject: 'Re: 등대 불 켜는 시간',
    body: 'At seven.',
    from_handle: `orca_session_id:${LAPTOP_CHAT} on Sam’s Travel Laptop`,
    to_handle: `run:${MGR_RUN}`,
    thread_id: 'msg_000000000001',
    payload: JSON.stringify({
      requestId: 'msg_000000000001',
      botAnswer: { from: 'HARBOR-LAPTOP', answers: 'your question' }
    }),
    sequence: 200,
    created_at: '2026-12-18T10:02:00Z'
  }
  // Reverse direction: Laptop -> Manager question lands on Den Desktop; Manager reply lands on Laptop.
  const qLaptopToDesk = {
    id: 'msg_laptop_q_rev1',
    run_id: MGR_RUN,
    type: 'question',
    subject: '밧줄 색 질문',
    body: '밧줄은 무슨 색이 좋아요?',
    from_handle: `orca_session_id:${LAPTOP_CHAT} on Sam’s Travel Laptop`,
    to_handle: `run:${MGR_RUN}`,
    thread_id: null,
    payload: JSON.stringify({
      botRequest: { from: 'HARBOR-LAPTOP on Sam’s Travel Laptop', for: 'your owner' }
    }),
    sequence: 201,
    created_at: '2026-12-18T10:03:00Z'
  }
  const rDeskToLaptop = {
    id: 'msg_desk_r_rev1',
    run_id: 'run_unbound',
    type: 'status',
    subject: 'Re: 밧줄 색 질문',
    body: '노란색이 좋아요.',
    from_handle: `orca_session_id:${MGR_CHAT} on Den Desktop`,
    to_handle: `orca_session_id:${LAPTOP_CHAT}`,
    thread_id: 'msg_laptop_q_rev1',
    payload: JSON.stringify({
      requestId: 'msg_laptop_q_rev1',
      botAnswer: { from: 'HARBOR-LEAD on Den Desktop', answers: 'your question' }
    }),
    sequence: 6,
    created_at: '2026-12-18T10:04:00Z'
  }

  // Unit checks for host-suffix normalization and dedupe helpers.
  assert.deepEqual(withoutHost('HARBOR-LAPTOP on Sam’s Travel Laptop'), ['HARBOR-LAPTOP on Sam’s Travel Laptop', 'HARBOR-LAPTOP'])
  assert.deepEqual(withoutHost('Build on call on Den Desktop'), ['Build on call on Den Desktop', 'Build on call', 'Build'])
  assert.equal(cleanHandle(`orca_session_id:${MGR_CHAT} on Den Desktop`), `orca_session_id:${MGR_CHAT}`)
  assert.equal(cleanHandle(`orca_session_id:${LAPTOP_CHAT} on Sam’s Travel Laptop`), `orca_session_id:${LAPTOP_CHAT}`)
  assert.equal(mergeMessages([qDeskToLaptop], [qDeskToLaptop]).length, 1, 'duplicate message id merged once')

  const MGR_ID = 'eeeeeeee-0000-4000-8000-000000000001'
  let deskMsgs: any[] = [rLaptopToDesk, qLaptopToDesk]
  let laptopMsgs: any[] = [qDeskToLaptop, rDeskToLaptop]
  let laptopOnline = true
  const runDesk = async (args: string[]) => {
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'bot list') {
      return {
        bots: [
          { id: MGR_ID, name: 'HARBOR-LEAD' },
          { id: LAPTOP_ID, name: 'HARBOR-LAPTOP', server: { name: '100.64.0.21', on: '100.64.0.21' } }
        ]
      }
    }
    if (cmd === 'bot chats') return { chats: [{ id: MGR_CHAT, home: true, closed: false, lastActivityAt: T_BASE }] }
    if (cmd === 'bot item') return { items: [], page: {} }
    if (cmd === 'worktree ps') return { worktrees: [] }
    if (cmd === 'orchestration worker-list') return { workers: [], page: {} }
    if (cmd === 'orchestration inbox') return { messages: deskMsgs }
    throw Error('unexpected desk cmd ' + args.join(' '))
  }
  const runInEnv = async (args: string[], _s: any, env = '') => {
    if (args.join(' ') === 'environment list') return { environments: [{ name: '100.64.0.21' }] }
    if (!laptopOnline && env === '100.64.0.21') throw Error('offline')
    if (args.join(' ') === 'bot list') return { bots: [{ id: LAPTOP_ID, name: 'HARBOR-LAPTOP' }] }
    if (args[0] === 'worktree') return { worktrees: [] }
    if (args[0] === 'bot' && args[1] === 'chats') return { chats: [{ id: LAPTOP_CHAT, home: true, closed: false, lastActivityAt: T_BASE }] }
    if (args[0] === 'orchestration' && args[1] === 'inbox') return { messages: laptopMsgs }
    throw Error('unexpected env cmd ' + env + ' ' + args.join(' '))
  }
  const dispatchStarters = () => ({ byBotId: new Map(), byCreator: new Map(), byRun: new Map([[MGR_RUN, MGR_CHAT]]) })

  // 1. Den Desktop dashboard snapshot: merges Den Desktop + Laptop (100.64.0.21) inboxes,
  //    draws confirmed flows in BOTH directions, keys bots by bot.id, and produces Manager|Laptop edge.
  const svcDesk = createService(runDesk, () => T_BASE, twoProjects, { runInEnv, dispatchStarters })
  const snapDesk = await svcDesk.snapshot(undefined, true)
  const byId = Object.fromEntries(snapDesk.flows.map((f: any) => [f.id, f]))
  assert.ok(byId['msg_000000000001'], 'Manager -> Laptop question flow created')
  assert.equal(byId['msg_000000000001'].a, MGR_ID)
  assert.equal(byId['msg_000000000001'].b, LAPTOP_ID)
  assert.equal(byId['msg_000000000001'].kind, 1)
  assert.equal(byId['msg_000000000001'].inferred, false)
  assert.equal(byId['msg_000000000001'].answered, 1)

  assert.ok(byId['msg_000000000002'], 'Laptop -> Manager reply flow created')
  assert.equal(byId['msg_000000000002'].a, LAPTOP_ID)
  assert.equal(byId['msg_000000000002'].b, MGR_ID)
  assert.equal(byId['msg_000000000002'].kind, 3)
  assert.equal(byId['msg_000000000002'].re, 'msg_000000000001')
  assert.ok(!byId['msg_000000000002'].inferred)

  assert.ok(byId['msg_laptop_q_rev1'], 'reverse Laptop -> Manager question flow created')
  assert.equal(byId['msg_laptop_q_rev1'].a, LAPTOP_ID)
  assert.equal(byId['msg_laptop_q_rev1'].b, MGR_ID)
  assert.equal(byId['msg_laptop_q_rev1'].kind, 1)
  assert.equal(byId['msg_laptop_q_rev1'].inferred, false)

  assert.ok(byId['msg_desk_r_rev1'], 'reverse Manager -> Laptop reply flow created')
  assert.equal(byId['msg_desk_r_rev1'].a, MGR_ID)
  assert.equal(byId['msg_desk_r_rev1'].b, LAPTOP_ID)
  assert.equal(byId['msg_desk_r_rev1'].kind, 3)
  assert.equal(byId['msg_desk_r_rev1'].re, 'msg_laptop_q_rev1')

  const edgesDesk = mapEdges(snapDesk.bots, snapDesk.flows, [], T_BASE, 0)
  const wantEdgeKey = [LAPTOP_ID, MGR_ID].sort().join('|')
  const edgeLaptopMgr = edgesDesk.find((e: any) => e.key === wantEdgeKey)
  assert.ok(edgeLaptopMgr, 'Manager|Laptop edge present on Den Desktop map')
  assert.equal(edgeLaptopMgr.count, 4, 'all 4 messages (2 questions + 2 replies) contribute to edge')
  assert.ok(edgeLaptopMgr.w > 3, 'trace weight reflects all 4 fresh messages')

  assert.equal(svcDesk.chatIds()[LAPTOP_ID], LAPTOP_ID, '0.15.4: the web view gets the Laptop bot\'s id')

  // 2. Deduplication: when the same message appears on BOTH hosts, it produces exactly ONE flow.
  deskMsgs = [rLaptopToDesk, qLaptopToDesk, qDeskToLaptop]
  const snapDedup = await svcDesk.snapshot(undefined, true)
  assert.equal(snapDedup.flows.filter((f: any) => f.id === 'msg_000000000001').length, 1, 'same message on both hosts deduped to 1 flow')

  // 3. Live syncPeerMessages on Den Desktop: a brand-new question with low Laptop sequence (7)
  //    is picked up live and NOT evicted behind high Den Desktop sequences (200 and up).
  const qLive = {
    ...qDeskToLaptop,
    id: 'msg_live_laptop_q2',
    subject: '새 깃발 질문',
    sequence: 7,
    created_at: '2026-12-18T10:04:30Z'
  }
  laptopMsgs = [qLive, ...laptopMsgs]
  const peerOut = await svcDesk.syncPeerMessages()
  assert.ok(peerOut && peerOut.flows.some((f: any) => f.id === 'msg_live_laptop_q2' && f.a === MGR_ID && f.b === LAPTOP_ID), 'syncPeerMessages emits new cross-host flow for live comet')

  // 5. Offline Laptop fallback on Den Desktop: even when 100.64.0.21 is unreachable and only
  //    Den Desktop's reply msg_000000000002 is present, Den Desktop still draws the confirmed reply edge
  //    and still knows Laptop's bot id from server-tagged bot list.
  laptopOnline = false
  deskMsgs = [rLaptopToDesk]
  const svcOffline = createService(runDesk, () => T_BASE, twoProjects, { runInEnv, dispatchStarters })
  const snapOffline = await svcOffline.snapshot(undefined, true)
  const replyOnly = snapOffline.flows.find((f: any) => f.id === 'msg_000000000002')
  assert.ok(replyOnly, 'orphan cross-host reply still draws flow when Laptop is offline')
  assert.equal(replyOnly.a, LAPTOP_ID)
  assert.equal(replyOnly.b, MGR_ID)
  assert.equal(replyOnly.kind, 3)
  assert.equal(replyOnly.inferred, false)
  assert.equal(svcOffline.chatIds()[LAPTOP_ID], LAPTOP_ID, 'server-tagged bot list still keys Laptop bot id when offline')
})

test('0.9.7 usageContext: botOfHome resolves bot.json homes before snapshot finishes, botIds seeds early after bot list, and ready flips true once snapshot completes', async () => {
  const orca = renamedOrca()
  let releaseItems!: () => void
  const itemsGate = new Promise<void>(r => { releaseItems = r })
  const gatedRun = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'item') await itemsGate
    const res = await orca.run(args)
    if (args.join(' ') === 'bot list') return { ...res, bots: res.bots.map((b: any) => ({ ...b, id: 'id-' + b.name })) }
    return res
  }
  const fakeHomes = () => ({
    bySlug: new Map([
      ['harbor-helper', { id: 'id-HARBOR-HELPER', name: 'HARBOR-HELPER', slug: 'harbor-helper' }],
      ['harbor-skipper', { id: 'id-HARBOR-LEAD', name: 'HARBOR-LEAD', slug: 'harbor-skipper' }],
      ['harbor-berth-gift-cards', { id: 'id-HARBOR-BERTH-GIFT-CARDS', name: 'HARBOR-BERTH-GIFT-CARDS', slug: 'harbor-berth-gift-cards' }],
      ['lead', { id: 'id-LEAD', name: 'LEAD', slug: 'lead' }]
    ]),
    byId: new Map([
      ['id-HARBOR-HELPER', 'harbor-helper'],
      ['id-HARBOR-LEAD', 'harbor-skipper'],
      ['id-HARBOR-BERTH-GIFT-CARDS', 'harbor-berth-gift-cards'],
      ['id-LEAD', 'lead']
    ])
  })
  const svc = createService(gatedRun, () => NOW, twoProjects, { botHomes: fakeHomes })
  // Before snapshot even starts: ready is false, yet bot.json lets botOfHome attribute ALL bot homes (including lead -> LEAD).
  const ctx0 = svc.usageContext()
  assert.equal(ctx0.ready, false)
  assert.equal(ctx0.botOfHome('harbor-helper'), 'id-HARBOR-HELPER')
  assert.equal(ctx0.botOfHome('harbor-skipper'), 'id-HARBOR-LEAD')
  assert.equal(ctx0.botOfHome('harbor-berth-gift-cards'), 'id-HARBOR-BERTH-GIFT-CARDS')
  assert.equal(ctx0.botOfHome('lead'), 'id-LEAD')
  assert.equal(ctx0.botOfHome('harbor-unknown'), null)

  // Start snapshot: bot list completes quickly while bot item list is still gated -> botIds already seeded for workers!
  const snapP = svc.snapshot(undefined, true)
  await new Promise(r => setTimeout(r, 20))
  const ctxMid = svc.usageContext()
  assert.equal(ctxMid.botOfId('id-HARBOR-BERTH-GIFT-CARDS'), 'id-HARBOR-BERTH-GIFT-CARDS', 'botIds seeded right after bot list before snapshot finishes')
  assert.equal(ctxMid.botOfId('id-HARBOR-LEAD'), 'id-HARBOR-LEAD')
  releaseItems()
  await snapP

  const ctx1 = svc.usageContext()
  assert.equal(ctx1.ready, true, 'ready flips true once snapshot finishes')
  assert.equal(ctx1.chatBot('chat-sam'), 'id-HARBOR-LEAD')
  assert.equal(ctx1.chatBot('chat-gift'), 'id-HARBOR-BERTH-GIFT-CARDS')
  assert.equal(ctx1.botOfId('id-HARBOR-BERTH-GIFT-CARDS'), 'id-HARBOR-BERTH-GIFT-CARDS')
  assert.equal(ctx1.botOfHome('harbor-unknown'), null)
})

test('0.9.9 GIFT #11 fixture: Done item with failed OpenCode worker and two later completed Claude workers (no chain) resolves to Handed on with no ✕', async () => {
  const items = {
    'HARBOR-BERTH-GIFT-CARDS': [{
      uid: 'item-gift-11',
      number: 11,
      status: 'done',
      title: '작은 배에 등불 달기',
      createdAt: iso(NOW - 5 * HOUR),
      updatedAt: iso(NOW - 30 * 60000),
      closedAt: iso(NOW - 30 * 60000),
      links: [
        { kind: 'dispatch', ref: 'ctx_000000000004', startedAt: iso(NOW - 4 * HOUR), settledAt: iso(NOW - 3.5 * HOUR), state: 'failed', report: { subject: 'OpenCode failed: rate limit' } },
        { kind: 'dispatch', ref: 'ctx_000000000001', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'completed', report: { subject: 'Hung the first lanterns' } },
        { kind: 'dispatch', ref: 'ctx_000000000003', startedAt: iso(NOW - 1.5 * HOUR), settledAt: iso(NOW - HOUR), state: 'completed', report: { subject: 'Hung the other lanterns' } }
      ]
    }]
  }
  // No handedOnTo, no followUpOf, no priorOwnerDispatchIds — re-dispatched fresh without --retry-of.
  const dispatches = [
    { dispatchId: 'ctx_000000000004', runId: 'run1', workerState: 'failed', projection: { outcome: 'failed' } },
    { dispatchId: 'ctx_000000000001', runId: 'run2', workerState: 'succeeded', projection: { outcome: 'succeeded' } },
    { dispatchId: 'ctx_000000000003', runId: 'run3', workerState: 'succeeded', projection: { outcome: 'succeeded' } }
  ]
  const showTimes: Record<string, { dispatchedAt: string, completedAt: string }> = {
    ctx_000000000004: { dispatchedAt: iso(NOW - 4 * HOUR), completedAt: iso(NOW - 3.5 * HOUR) },
    ctx_000000000001: { dispatchedAt: iso(NOW - 3 * HOUR), completedAt: iso(NOW - 2 * HOUR) },
    ctx_000000000003: { dispatchedAt: iso(NOW - 1.5 * HOUR), completedAt: iso(NOW - HOUR) }
  }
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HARBOR-SKIPPER' }, { name: 'HARBOR-BERTH-GIFT-CARDS' }] }
    if (cmd.startsWith('bot item list')) return { items: (items as any)[args[4]] ?? [], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
    if (cmd.startsWith('orchestration worker-list')) return { workers: dispatches, page: {} }
    if (cmd.startsWith('orchestration worker-show')) {
      const id = args[args.indexOf('--dispatch') + 1]
      return { dispatch: { ...showTimes[id], followUpOf: null }, handedOnTo: null }
    }
    if (cmd.startsWith('orchestration inbox')) return { messages: [
      { id: 'm_fail', type: 'worker_done', subject: 'OpenCode failed: rate limit', from_handle: 'dispatch:ctx_000000000004', to_handle: 'bot:HARBOR-BERTH-GIFT-CARDS', created_at: iso(NOW - 3.5 * HOUR), payload: JSON.stringify({ dispatchId: 'ctx_000000000004', outcome: 'failed' }) }
    ] }
    throw Error('unexpected ' + cmd)
  }
  const snap = await createService(run, () => NOW, twoProjects).snapshot(undefined, true)
  const wFail = snap.workers.find((w: any[]) => w[8] === 'ctx_000000000004')
  assert.equal(wFail[3], 'Handed on')
  assert.equal(wFail[5], 'OpenCode failed: rate limit')
  assert.deepEqual(wFail[9], { raw: 'Failed', itemStatus: 'done', report: 'OpenCode failed: rate limit' })
  assert.equal(snap.workers.find((w: any[]) => w[8] === 'ctx_000000000001')[3], 'Completed')
  assert.equal(snap.workers.find((w: any[]) => w[8] === 'ctx_000000000003')[3], 'Completed')

  const g = globalThis as any
  const st = g.BotState.deriveState(snap, NOW, new Set())
  assert.equal(st.attention.length, 0)
  assert.equal(st.byBot['HARBOR-BERTH-GIFT-CARDS'].counts.attention, 0)
  assert.equal(st.taskCounts.attention, 0)
  assert.equal(st.resolved.length, 1)
  assert.equal(st.resolved[0].report, 'OpenCode failed: rate limit')
  assert.equal(st.completed.length, 2)
  const t = st.tasks.find((x: any) => x.number === 11)
  assert.equal(t.failed, 0)
  assert.equal(t.done, 2)
  assert.ok(t.events.some((e: any) => e.kind === 'Handed on' && e.text === 'OpenCode failed: rate limit'))
  assert.equal(t.events.some((e: any) => e.kind === 'Failed'), false)
})

test('0.9.9: closed/cancelled/open-live worker resolution in worker.mjs collect() and live apply()', async () => {
  const items = {
    'HARBOR-BERTH-GIFT-CARDS': [
      // Done + no later worker -> Resolved
      { uid: 'u-done-solo', number: 12, status: 'done', title: 'Manual fix done', closedAt: iso(NOW - HOUR),
        links: [{ kind: 'dispatch', ref: 'ctx_done_solo', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'failed', report: { subject: 'Nightly build timed out' } }] },
      // Closed >24h ago (not in snap.items) + worker settled within 24h -> still Resolved with itemStatus metadata
      { uid: 'u-done-old', number: 280, status: 'done', title: 'Old done item', closedAt: iso(NOW - 30 * HOUR),
        links: [{ kind: 'dispatch', ref: 'ctx_done_old', startedAt: iso(NOW - 5 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'failed', report: { subject: 'Old worker timeout' } }] },
      // Cancelled + no later worker -> Resolved
      { uid: 'u-canceled', number: 292, status: 'canceled', title: 'Dropped task', closedAt: iso(NOW - HOUR),
        links: [{ kind: 'dispatch', ref: 'ctx_canceled', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'abandoned', report: { subject: 'Cancelled mid-run' } }] },
      // Open + later worker running -> Handed on
      { uid: 'u-open-retry', number: 293, status: 'in_progress', title: 'Retrying now', updatedAt: iso(NOW - 10 * 60000),
        links: [
          { kind: 'dispatch', ref: 'ctx_retry_old', startedAt: iso(NOW - 3 * HOUR), settledAt: iso(NOW - 2 * HOUR), state: 'failed', report: { subject: 'First try failed' } },
          { kind: 'dispatch', ref: 'ctx_retry_live', startedAt: iso(NOW - 15 * 60000), state: 'working' }
        ] },
      // Open + no later worker -> Failed (then closed live to Done -> Resolved!)
      { uid: 'u-open-fail', number: 294, status: 'in_progress', title: 'Will close live', updatedAt: iso(NOW - 20 * 60000),
        links: [{ kind: 'dispatch', ref: 'ctx_open_fail', startedAt: iso(NOW - 2 * HOUR), settledAt: iso(NOW - HOUR), state: 'failed', report: { subject: 'Tests red on CI' } }] }
    ]
  }
  const dispatches = [
    { dispatchId: 'ctx_done_solo', workerState: 'failed', projection: { outcome: 'failed' } },
    { dispatchId: 'ctx_done_old', workerState: 'failed', projection: { outcome: 'failed' } },
    { dispatchId: 'ctx_canceled', workerState: 'abandoned', projection: { outcome: 'abandoned' } },
    { dispatchId: 'ctx_retry_old', workerState: 'failed', projection: { outcome: 'failed' } },
    { dispatchId: 'ctx_retry_live', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' } } },
    { dispatchId: 'ctx_open_fail', workerState: 'failed', projection: { outcome: 'failed' } }
  ]
  const starts: Record<string, string> = {
    ctx_done_solo: iso(NOW - 3 * HOUR), ctx_done_old: iso(NOW - 5 * HOUR), ctx_canceled: iso(NOW - 3 * HOUR),
    ctx_retry_old: iso(NOW - 3 * HOUR), ctx_retry_live: iso(NOW - 15 * 60000), ctx_open_fail: iso(NOW - 2 * HOUR)
  }
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b-sam', name: 'HARBOR-SKIPPER' }, { id: 'b-gift', name: 'HARBOR-BERTH-GIFT-CARDS' }] }
    if (cmd.startsWith('bot item list')) return { items: (items as any)[args[4]] ?? [], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
    if (cmd.startsWith('orchestration worker-list')) return { workers: dispatches, page: {} }
    if (cmd.startsWith('orchestration worker-show')) {
      const id = args[args.indexOf('--dispatch') + 1]
      return { dispatch: { dispatchedAt: starts[id], completedAt: id === 'ctx_retry_live' ? null : iso(NOW - 2 * HOUR) }, handedOnTo: null }
    }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + cmd)
  }
  const svc = createService(run, () => NOW, twoProjects)
  const snap = await svc.snapshot(undefined, true)
  const byId = Object.fromEntries(snap.workers.map((w: any[]) => [w[8], w]))
  assert.equal(byId.ctx_done_solo[3], 'Resolved')
  assert.equal(byId.ctx_done_old[3], 'Resolved')
  assert.equal(byId.ctx_canceled[3], 'Resolved')
  assert.equal(byId.ctx_retry_old[3], 'Handed on')
  assert.equal(byId.ctx_retry_live[3], 'In progress')
  assert.equal(byId.ctx_open_fail[3], 'Failed')

  const S = (globalThis as any).BotState
  const st0 = S.deriveState(snap, NOW, new Set())
  // Only ctx_open_fail counts as attention; closed/cancelled/retrying workers do not.
  assert.deepEqual(st0.attention.map((w: any) => w.id), ['ctx_open_fail'])
  assert.equal(st0.byBot['b-gift'].counts.attention, 1)

  // Live item update: #294 becomes Done (even without reloading or changing worker rows) -> ctx_open_fail becomes Resolved!
  const delta = svc.apply({
    items: [{ uid: 'u-open-fail', bot: 'b-gift', number: 294, status: 'done', title: 'Will close live', closedAt: NOW }]
  })!
  assert.ok(Array.isArray(delta.workers), 'live item close pushes updated workers')
  assert.equal(delta.workers.find((w: any[]) => w[8] === 'ctx_open_fail')[3], 'Resolved')
  const st1 = S.deriveState({ ...snap, items: delta.items, workers: delta.workers }, NOW, new Set())
  assert.equal(st1.attention.length, 0)
  assert.equal(st1.byBot['b-gift'].counts.attention, 0)
  assert.equal(st1.taskCounts.attention, 0)
  assert.ok(st1.resolved.some((w: any) => w.id === 'ctx_open_fail' && w.status === 'Resolved' && w.report === 'Tests red on CI'))
})

test('0.9.10 usage runner: save -> new worker -> load -> scan gives identical totals under strict storage limits, logs load once and save errors once per distinct error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-worker-usage-'))
  try {
    const clDir = join(dir, 'claude', '-Users-sam--orca-bots-harbor-helper')
    mkdirSync(clDir, { recursive: true })
    const f1 = join(clDir, 's-ops.jsonl')
    const line = (id: string, at: number, inp: number, out: number) =>
      JSON.stringify({ type: 'assistant', timestamp: iso(at), sessionId: 's-ops', cwd: '/Users/sam/.orca/bots/harbor-helper', message: { id, model: 'claude-opus-5-5', usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n'
    writeFileSync(f1, line('m1', NOW - 2 * HOUR, 1000, 100) + line('m2', NOW - 3 * 24 * HOUR, 2000, 200))

    // Strict storage stub enforcing Orca's 262,144 B/value, 1,024 keys, and 5,242,880 B total limits.
    const store: Record<string, any> = {
      lastSnapshot: { at: NOW, payload: 'x'.repeat(180000) },
      uiState: { tab: 'map' },
      'dispatches:local': { ctx_1: { start: NOW - HOUR } }
    }
    let forceErr: string | null = null
    const storage = {
      async get(k: string) { return Object.hasOwn(store, k) ? structuredClone(store[k]) : null },
      async keys() { return Object.keys(store) },
      async delete(k: string) { delete store[k] },
      async set(k: string, v: any) {
        if (forceErr) throw Error(forceErr)
        const n = JSON.stringify(v)
        if (Buffer.byteLength(n, 'utf8') > USAGE_VALUE_LIMIT) throw Error(`value exceeds ${USAGE_VALUE_LIMIT} bytes`)
        if (!Object.hasOwn(store, k) && Object.keys(store).length >= 1024) throw Error('storage exceeds the 1024-key limit')
        const next = { ...store, [k]: structuredClone(v) }
        if (Buffer.byteLength(JSON.stringify(next, null, 2), 'utf8') > 5242880) throw Error('storage exceeds 5242880 bytes')
        store[k] = structuredClone(v)
      }
    }

    let now = NOW
    const roots = { orca: dir, claude: [join(dir, 'claude')], codex: [], bots: '' }
    const ctx = () => ({ ready: true, chatBot: () => null, botOfId: () => null, botOfHome: (s: string) => s === 'harbor-helper' ? 'HELPER' : null })
    const logs1: string[] = [], warns1: string[] = []
    const worker1 = createUsageRunner({
      storage,
      createUsageImpl: async () => createUsage({ roots, clock: () => now, readLimits: () => ({}) }),
      accounts: { refresh: async () => false, agyKey: '' }, agyPlan: { refresh: async () => false },
      usageCtx: ctx,
      writeRemaining: () => {},
      log: (m: string) => logs1.push(m),
      warn: (...a: any[]) => warns1.push(a.join(' ')),
      clock: () => now,
      saveInterval: 0
    })

    const u1 = await worker1.scan()
    assert.deepEqual(u1.totals.today, [1000, 100, 0, 0])
    assert.deepEqual(u1.totals.week, [3000, 300, 0, 0])
    assert.equal(logs1.length, 0, 'cold start had no cache to load')
    assert.equal(warns1.length, 0, 'save succeeded cleanly')
    assert.ok(store['usage:v1'], 'usage:v1 saved to storage')

    // Worker 2 starts 5 minutes later -> loads saved cache -> logs one short line -> rescans 0 bytes -> exact same totals.
    now = NOW + 5 * 60000
    const logs2: string[] = [], warns2: string[] = []
    const worker2 = createUsageRunner({
      storage,
      createUsageImpl: async () => createUsage({ roots, clock: () => now, readLimits: () => ({}) }),
      accounts: { refresh: async () => false, agyKey: '' }, agyPlan: { refresh: async () => false },
      usageCtx: ctx,
      writeRemaining: () => {},
      log: (m: string) => logs2.push(m),
      warn: (...a: any[]) => warns2.push(a.join(' ')),
      clock: () => now,
      saveInterval: 0
    })

    const u2 = await worker2.scan()
    assert.equal(logs2.length, 1)
    assert.match(logs2[0], /^Usage cache loaded: 1 files \(5m ago\)$/)
    assert.equal(u2.sources.readBytes, 0, 'second worker read 0 bytes from unchanged transcript')
    assert.deepEqual(u2.totals, u1.totals)

    // Append new message -> incremental scan reads only the new line and matches a fresh cold scan.
    appendFileSync(f1, line('m3', now - 60000, 500, 50))
    const u3 = await worker2.scan()
    assert.ok(u3.sources.readBytes > 0)
    assert.deepEqual(u3.totals.today, [1500, 150, 0, 0])
    assert.deepEqual(u3.totals.week, [3500, 350, 0, 0])

    // Failed saves log once per distinct error (deduping repeats) and reset after a successful save.
    forceErr = 'disk full'
    await worker2.scan()
    await worker2.scan()
    assert.deepEqual(warns2, ['Usage cache not stored: disk full'])
    forceErr = 'value exceeds 262144 bytes'
    await worker2.scan()
    assert.deepEqual(warns2, ['Usage cache not stored: disk full', 'Usage cache not stored: value exceeds 262144 bytes'])
    forceErr = null
    await worker2.scan()
    forceErr = 'disk full'
    await worker2.scan()
    assert.equal(warns2.length, 3, 'warning resets after a successful save')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.10 Owner flows: automation-sent message in a Home Chat creates no ME->bot flow while Sam message in the same chat does', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-worker-prompts-'))
  try {
    const orcaDir = join(dir, 'orca')
    const claudeMain = join(dir, '.claude', 'projects')
    const devDir = join(claudeMain, '-Users-sam--orca-bots-harbor-boat-repairs')
    mkdirSync(orcaDir, { recursive: true })
    mkdirSync(devDir, { recursive: true })

    const dbPath = join(orcaDir, 'agent-session-domain.db')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
      CREATE TABLE journal_items (
        session_id TEXT NOT NULL, epoch TEXT NOT NULL, item_id TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0, prompt INTEGER NOT NULL DEFAULT 0, payload_json TEXT NOT NULL,
        PRIMARY KEY (session_id, epoch, item_id)
      );
      CREATE TABLE journal_item_aliases (
        session_id TEXT NOT NULL, epoch TEXT NOT NULL, provider_item_id TEXT NOT NULL, item_id TEXT NOT NULL,
        PRIMARY KEY (session_id, epoch, provider_item_id)
      );
    `)
    db.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(
      'chat-dev-home',
      JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-dev-1' } }] })
    )
    db.prepare('INSERT INTO journal_items VALUES (?, ?, ?, 0, 1, ?)').run(
      'chat-dev-home', 'ep1', 'orca:auto1',
      JSON.stringify({
        observedAt: NOW - 30 * 60000,
        body: { kind: 'message', role: 'user', origin: 'automation-run', memorySource: 'Automation PR 102 Approve 확인', automationRun: { runId: 'r1' }, blocks: [{ type: 'text', text: 'Reminder for PR example/shop#102 ...' }] }
      })
    )
    db.prepare('INSERT INTO journal_item_aliases VALUES (?, ?, ?, ?)').run('chat-dev-home', 'ep1', 'claude:sess-dev-1:u-auto-1', 'orca:auto1')
    db.prepare('INSERT INTO journal_items VALUES (?, ?, ?, 0, 1, ?)').run(
      'chat-dev-home', 'ep1', 'orca:human1',
      JSON.stringify({
        observedAt: NOW - 10 * 60000,
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Reminder for PR #102: check CI now' }] }
      })
    )
    db.prepare('INSERT INTO journal_item_aliases VALUES (?, ?, ?, ?)').run('chat-dev-home', 'ep1', 'claude:sess-dev-1:u-human-1', 'orca:human1')
    db.close()

    writeFileSync(join(devDir, 'sess-dev-1.jsonl'), [
      JSON.stringify({ type: 'user', uuid: 'u-auto-1', sessionId: 'sess-dev-1', timestamp: iso(NOW - 30 * 60000), message: { role: 'user', content: 'Reminder for PR example/shop#102 ...' } }),
      JSON.stringify({ type: 'user', uuid: 'u-human-1', sessionId: 'sess-dev-1', timestamp: iso(NOW - 10 * 60000), message: { role: 'user', content: 'Reminder for PR #102: check CI now' } })
    ].join('\n') + '\n')

    const prompts = createPrompts({ roots: { orca: orcaDir, claude: [claudeMain] }, open: (p: string) => new DatabaseSync(p, { readOnly: true }), clock: () => NOW })
    const run = async (args: string[]) => {
      const cmd = args.join(' ')
      if (cmd === 'bot list') return { bots: [{ id: 'b-mgr', name: 'HARBOR-SKIPPER' }, { id: 'b-dev', name: 'HARBOR-BOAT-REPAIRS' }] }
      if (cmd.startsWith('bot item list')) return { items: [], page: {} }
      if (cmd === 'bot chats --bot HARBOR-BOAT-REPAIRS --all') return { chats: [{ id: 'chat-dev-home', home: true, homeOf: 'owner', title: 'Home', closed: false }] }
      if (cmd.startsWith('bot chats')) return { chats: [] }
      if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
      if (cmd.startsWith('orchestration worker-list')) return { workers: [], page: {} }
      if (cmd.startsWith('orchestration inbox')) return { messages: [] }
      throw Error('unexpected ' + cmd)
    }
    const snap = await createService(run, () => NOW, twoProjects, { prompts }).snapshot(undefined, true)
    const ownerFlows = snap.flows.filter((f: any) => f.a === 'ME' && f.kind === 4)
    assert.equal(ownerFlows.length, 1, 'only Sam message creates a Owner line; automation-sent message creates none')
    assert.equal(ownerFlows[0].id, 'p:u-human-1')
    assert.equal(ownerFlows[0].b, 'b-dev')
    assert.equal(ownerFlows[0].title, 'Reminder for PR #102: check CI now')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readBotHomes maps all mismatched folders via bot.json and skips folders without bot.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-bot-homes-'))
  try {
    const writeHome = (slug: string, obj: any) => {
      mkdirSync(join(dir, slug), { recursive: true })
      writeFileSync(join(dir, slug, 'bot.json'), JSON.stringify(obj))
    }
    writeHome('lead', { id: 'uuid-lead', name: 'LEAD' })
    writeHome('ops', { id: 'uuid-helper', name: 'HELPER' })
    writeHome('harbor-skipper', { id: 'uuid-harbor-mgr', name: 'HARBOR-LEAD' })
    writeHome('harbor-helper', { id: 'uuid-harbor-helper', name: 'HARBOR-HELPER' })
    writeHome('meadow-lead', { id: 'uuid-meadow-mgr', name: 'MEADOW-LEAD' })
    writeHome('meadow-helper', { id: 'uuid-meadow-helper', name: 'MEADOW-HELPER' })
    writeHome('old-sparrow', { id: 'uuid-meadow-sparrow', name: 'MEADOW-SPARROW' })
    writeHome('meadow-press', { id: 'uuid-meadow-press', name: 'MEADOW-APPLE-PRESS' })
    writeHome('meadow-harvest', { id: 'uuid-meadow-harvest', name: 'MEADOW-OLD-HARVEST' })
    mkdirSync(join(dir, 'group-harbor'), { recursive: true }) // no bot.json -> skipped
    mkdirSync(join(dir, 'corrupt'), { recursive: true })
    writeFileSync(join(dir, 'corrupt', 'bot.json'), '{not-json')

    const homes = readBotHomes(dir)
    assert.equal(homes.bySlug.get('lead')?.id, 'uuid-lead')
    assert.equal(homes.bySlug.get('ops')?.id, 'uuid-helper')
    assert.equal(homes.bySlug.get('harbor-skipper')?.id, 'uuid-harbor-mgr')
    assert.equal(homes.bySlug.get('harbor-helper')?.id, 'uuid-harbor-helper')
    assert.equal(homes.bySlug.get('meadow-helper')?.id, 'uuid-meadow-helper')
    assert.equal(homes.bySlug.get('old-sparrow')?.id, 'uuid-meadow-sparrow')
    assert.equal(homes.bySlug.get('meadow-press')?.id, 'uuid-meadow-press')
    assert.equal(homes.bySlug.get('meadow-harvest')?.id, 'uuid-meadow-harvest')
    assert.equal(homes.bySlug.has('group-harbor'), false)
    assert.equal(homes.bySlug.has('corrupt'), false)
    assert.equal(homes.byId.get('uuid-lead'), 'lead')
    assert.equal(homes.byId.get('uuid-meadow-sparrow'), 'old-sparrow')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every bot is identified by bot.id (new, renamed and remote ones too), three HELPER never mixed, and actions route to the exact bot.id / live name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-bot-ids-'))
  try {
    const writeHome = (slug: string, id: string, name: string) => {
      mkdirSync(join(dir, slug), { recursive: true })
      writeFileSync(join(dir, slug, 'bot.json'), JSON.stringify({ id, name }))
    }
    const localSpecs: [string, string, string][] = [
      ['11111111-1111-4111-8111-000000000001', 'LEAD', 'lead'],
      ['11111111-1111-4111-8111-000000000002', 'HELPER', 'ops'],
      ['22222222-2222-4222-8222-000000000001', 'HARBOR-LEAD', 'harbor-skipper'],
      ['22222222-2222-4222-8222-000000000002', 'HARBOR-HELPER', 'harbor-helper'],
      ['22222222-2222-4222-8222-000000000003', 'HARBOR-BOAT-REPAIRS', 'harbor-boat-repairs'],
      ['22222222-2222-4222-8222-000000000004', 'HARBOR-NEW-BOT', 'harbor-new-bot'],
      ['33333333-3333-4333-8333-000000000001', 'MEADOW-LEAD', 'meadow-lead'],
      ['33333333-3333-4333-8333-000000000002', 'MEADOW-HELPER', 'meadow-helper'],
      ['33333333-3333-4333-8333-000000000003', 'MEADOW-LANTERN', 'meadow-lantern'],
      ['33333333-3333-4333-8333-000000000004', 'MEADOW-SPARROW', 'old-sparrow'],
      ['33333333-3333-4333-8333-000000000005', 'MEADOW-APPLE-PRESS', 'meadow-press'],
      ['33333333-3333-4333-8333-000000000006', 'MEADOW-OLD-HARVEST', 'meadow-harvest'],
      ['33333333-3333-4333-8333-000000000007', 'MEADOW-NEW-TOOL', 'meadow-new-tool'],
      ['44444444-4444-4444-8444-000000000001', 'BRAND-NEW-SHARED', 'brand-new-shared']
    ]
    for (const [id, name, slug] of localSpecs) writeHome(slug, id, name)
    const remoteMbId = '22222222-2222-4222-8222-000000000099'
    const remoteClientBotId = '55555555-5555-4555-8555-000000000001'

    const calls: string[][] = []
    const openedUrls: string[] = []
    const itemsByBot: Record<string, any[]> = {
      LEAD: [{ number: 1, status: 'needs-you', title: 'Approve policy', chat: { id: 'chat-lead' }, links: [],
        question: { text: 'Proceed?', ask: { questions: [{ prompt: 'Proceed?', options: ['Approve', 'Hold'], recommended: 0 }] } } }],
      HELPER: [{ number: 2, status: 'needs-you', title: 'Shared plugin release', chat: { id: 'chat-helper' }, links: [{ kind: 'dispatch', ref: 'd-helper', state: 'working', startedAt: iso(NOW - HOUR) }],
        question: { text: 'Deploy shared?', ask: { questions: [{ prompt: 'Deploy shared?', options: ['Yes', 'No'], recommended: 0 }] } } }],
      'HARBOR-HELPER': [{ number: 3, status: 'needs-you', title: 'Harbor ops task', chat: { id: 'chat-harbor-helper' }, links: [],
        question: { text: 'Run Harbor ops?', ask: { questions: [{ prompt: 'Run Harbor ops?', options: ['Run', 'Skip'], recommended: 0 }] } } }],
      'MEADOW-HELPER': [{ number: 4, status: 'needs-you', title: 'Meadow ops task', chat: { id: 'chat-meadow-helper' }, links: [],
        question: { text: 'Run Meadow ops?', ask: { questions: [{ prompt: 'Run Meadow ops?', options: ['Go', 'Wait'], recommended: 0 }] } } }],
      'MEADOW-LANTERN': [{ number: 5, status: 'in_progress', title: 'Lantern seed list', chat: { id: 'chat-lantern' }, links: [{ kind: 'dispatch', ref: 'd-lan', state: 'working', startedAt: iso(NOW - HOUR) }] }]
    }
    const run = async (args: string[]) => {
      calls.push(args)
      const cmd = args.join(' ')
      if (cmd === 'bot list') return {
        bots: [
          ...localSpecs.map(([id, name]) => ({ id, name })),
          { id: remoteMbId, name: 'HARBOR-LAPTOP', server: { name: 'Laptop', on: 'mb' } }
        ],
        clients: [
          {
            clientName: 'Laptop',
            clientId: 'cli-mb',
            online: true,
            bots: [
              { id: remoteMbId, name: 'HARBOR-LAPTOP' },
              { id: remoteClientBotId, name: 'MEADOW-VISITORS' }
            ]
          }
        ]
      }
      if (cmd.startsWith('bot item list')) return { items: itemsByBot[args[4]] ?? [], page: {} }
      if (cmd.startsWith('bot chats open')) return { opened: true }
      if (cmd.startsWith('bot chats')) {
        const b = args[3]
        return { chats: [{ id: 'chat-' + b.toLowerCase(), home: true, closed: false }] }
      }
      if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
      if (cmd.startsWith('orchestration worker-list')) return {
        workers: [
          { dispatchId: 'd-helper', runId: 'r-ops', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' } } },
          { dispatchId: 'd-lan', runId: 'r-lan', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' } } }
        ], page: {}
      }
      if (cmd.startsWith('orchestration worker-show')) {
        const id = args[args.indexOf('--dispatch') + 1]
        return { dispatch: { dispatchedAt: iso(NOW - HOUR), worktreeId: 'wt-' + id, chatSessionId: 'sess-' + id } }
      }
      if (cmd.startsWith('orchestration inbox')) return { messages: [] }
      if (cmd.startsWith('orchestration send')) return { messageId: 'msg-' + args[args.indexOf('--item') + 1] }
      if (cmd.startsWith('worktree open')) return { opened: true }
      throw Error('unexpected ' + cmd)
    }

    const svc = createService(run, () => NOW, twoProjects, {
      botHomes: () => readBotHomes(dir),
      opener: { platform: 'darwin', openUrl: async (url: string) => { openedUrls.push(url) } }
    })
    const snap = await svc.snapshot(undefined, true)

    assert.equal(snap.schema, 2)
    // All 14 local + 2 remote (HARBOR-LAPTOP deduped between bots[] & clients[].bots[], plus MEADOW-VISITORS from clients[].bots[]) = 16 unique bots.
    assert.equal(snap.bots.length, 16)
    assert.equal(new Set(snap.bots).size, 16)

    // Verify classification of every category & unknown/planned bots.
    assert.equal(snap.meta['11111111-1111-4111-8111-000000000001'].project, 'shared')
    assert.equal(snap.meta['11111111-1111-4111-8111-000000000001'].role, 'manager')
    assert.equal(snap.meta['11111111-1111-4111-8111-000000000002'].project, 'shared')
    assert.equal(snap.meta['11111111-1111-4111-8111-000000000002'].name, 'HELPER')
    assert.equal(snap.meta['22222222-2222-4222-8222-000000000002'].project, 'harbor')
    assert.equal(snap.meta['22222222-2222-4222-8222-000000000002'].name, 'HARBOR-HELPER')
    assert.equal(snap.meta['33333333-3333-4333-8333-000000000002'].project, 'meadow')
    assert.equal(snap.meta['33333333-3333-4333-8333-000000000002'].name, 'MEADOW-HELPER')
    assert.equal(snap.meta['22222222-2222-4222-8222-000000000004'].project, 'harbor')
    assert.equal(snap.meta['22222222-2222-4222-8222-000000000004'].group, 'ungrouped')
    assert.equal(snap.meta['33333333-3333-4333-8333-000000000007'].project, 'meadow')
    assert.equal(snap.meta['33333333-3333-4333-8333-000000000007'].group, 'ungrouped')
    assert.equal(snap.meta['44444444-4444-4444-8444-000000000001'].project, 'shared')
    assert.equal(snap.meta['44444444-4444-4444-8444-000000000001'].group, 'ungrouped')
    assert.equal(snap.meta[remoteClientBotId].project, 'meadow')
    assert.equal(snap.meta[remoteClientBotId].group, 'barn')
    assert.equal(snap.meta[remoteClientBotId].remote, true)

    // usageContext botOfHome maps every mismatched folder to its exact UUID.
    const uctx = svc.usageContext()
    assert.equal(uctx.botOfHome('lead'), '11111111-1111-4111-8111-000000000001')
    assert.equal(uctx.botOfHome('ops'), '11111111-1111-4111-8111-000000000002')
    assert.equal(uctx.botOfHome('harbor-skipper'), '22222222-2222-4222-8222-000000000001')
    assert.equal(uctx.botOfHome('harbor-helper'), '22222222-2222-4222-8222-000000000002')
    assert.equal(uctx.botOfHome('meadow-helper'), '33333333-3333-4333-8333-000000000002')
    assert.equal(uctx.botOfHome('old-sparrow'), '33333333-3333-4333-8333-000000000004')
    assert.equal(uctx.botOfHome('meadow-press'), '33333333-3333-4333-8333-000000000005')
    assert.equal(uctx.botOfHome('meadow-harvest'), '33333333-3333-4333-8333-000000000006')

    // openItem routes to exact bot.id for Shared, Harbor, Meadow bots (never mixing the 3 HELPER bots).
    assert.equal((await svc.openItem({ bot: '11111111-1111-4111-8111-000000000001', number: 1 })).ok, true)
    assert.equal((await svc.openItem({ bot: '11111111-1111-4111-8111-000000000002', number: 2 })).ok, true)
    assert.equal((await svc.openItem({ bot: '22222222-2222-4222-8222-000000000002', number: 3 })).ok, true)
    assert.equal((await svc.openItem({ bot: '33333333-3333-4333-8333-000000000002', number: 4 })).ok, true)
    assert.deepEqual(openedUrls.slice(0, 4), [
      'orca://bot/11111111-1111-4111-8111-000000000001?botItem=1',
      'orca://bot/11111111-1111-4111-8111-000000000002?botItem=2',
      'orca://bot/22222222-2222-4222-8222-000000000002?botItem=3',
      'orca://bot/33333333-3333-4333-8333-000000000002?botItem=4'
    ])

    // openChat routes to the exact bot.
    for (const [id, name] of [
      ['11111111-1111-4111-8111-000000000001', 'LEAD'],
      ['11111111-1111-4111-8111-000000000002', 'HELPER'],
      ['22222222-2222-4222-8222-000000000002', 'HARBOR-HELPER'],
      ['33333333-3333-4333-8333-000000000002', 'MEADOW-HELPER'],
      ['33333333-3333-4333-8333-000000000003', 'MEADOW-LANTERN']
    ]) {
      const r = await svc.open(snap.home[id])
      assert.equal(r.ok, true, name)
      assert.deepEqual(calls.at(-1), ['bot', 'chats', 'open', 'chat-' + name.toLowerCase(), '--bot', name, '--focus'])
    }

    // openWorker routes cleanly for both Shared HELPER and MEADOW-LANTERN workers (via item bot.id fallback).
    assert.equal((await svc.openWorker({ id: 'd-helper' })).ok, true)
    assert.equal((await svc.openWorker({ id: 'd-lan' })).ok, true)
    assert.deepEqual(openedUrls.slice(4, 6), [
      'orca://bot/11111111-1111-4111-8111-000000000002?botItem=2',
      'orca://bot/33333333-3333-4333-8333-000000000003?botItem=5'
    ])

    // answer routes to exact bot:<liveName> for LEAD, HELPER, HARBOR-HELPER, MEADOW-HELPER without HARBOR- prefix mangling.
    for (const [id, name, num, label] of [
      ['11111111-1111-4111-8111-000000000001', 'LEAD', 1, 'Approve'],
      ['11111111-1111-4111-8111-000000000002', 'HELPER', 2, 'Yes'],
      ['22222222-2222-4222-8222-000000000002', 'HARBOR-HELPER', 3, 'Run'],
      ['33333333-3333-4333-8333-000000000002', 'MEADOW-HELPER', 4, 'Go']
    ] as const) {
      const r = await svc.answer({ bot: id, number: num, label })
      assert.equal(r.ok, true, name)
      const sent = calls.at(-1)!
      assert.equal(sent[sent.indexOf('--to') + 1], 'bot:' + id)
      assert.equal(sent[sent.indexOf('--item') + 1], String(num))
    }

  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fitAnswer keeps oversized snapshots with huge flow bodies safely under 1 MB', async () => {
  const bigBody = 'B'.repeat(4000)
  const msgs = Array.from({ length: 300 }, (_, i) => ({
    id: 'm_big_' + i, type: 'handoff', subject: 'Big ' + i, body: bigBody,
    to_handle: 'orca_session_id:chat-helper', created_at: iso(NOW - i * 1000),
    payload: JSON.stringify({ botRequest: { from: 'LEAD' } })
  }))
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'u-lead', name: 'LEAD' }, { id: 'u-helper', name: 'HELPER' }] }
    if (cmd.startsWith('bot item list')) return { items: [], page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [{ id: 'chat-' + args[3].toLowerCase(), home: true, closed: false }] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: false }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    if (cmd.startsWith('orchestration inbox')) return { messages: msgs }
    throw Error('unexpected ' + cmd)
  }
  const snap = fitAnswer(await createService(run, () => NOW, twoProjects).snapshot(undefined, true))
  const bytes = Buffer.byteLength(JSON.stringify(snap), 'utf8')
  assert.ok(bytes <= 960000, `RPC snapshot exceeded 960 KB guard: ${bytes}`)
  assert.equal(snap.flows.length, 300)
})

test('a line of the notes that comes or goes while a read waits for worker-show is right in the answer of that read', async () => {
  const LINE = 'remaining-usage.json could not be written: the disk is full', cards = [{ uid: 'u1', number: 1, status: 'in_progress', title: 'Long job', createdAt: iso(NOW - 9 * HOUR), links: [{ kind: 'dispatch', ref: 'long', startedAt: iso(NOW - 9 * HOUR), settledAt: iso(NOW - HOUR), state: 'failed' }] }]
  let lines: string[] = [], id = 'long', during = () => {}, shows = 0, svc: any
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ name: 'HARBOR-DEV' }] }
    if (cmd.startsWith('bot item list')) return { items: cards.map(c => ({ ...c, links: [{ ...c.links[0], ref: id }] })), page: {} }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [], truncated: true } // a line of another kind beside it
    if (cmd.startsWith('orchestration worker-list')) return { workers: [{ dispatchId: id, workerState: 'failed', projection: { outcome: 'failed' } }], page: {} }
    if (cmd.startsWith('orchestration worker-show')) { shows++; await new Promise(r => setTimeout(r, 5)); during(); return { dispatch: { dispatchedAt: iso(NOW - 9 * HOUR) } } }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + cmd)
  }
  svc = createService(run, () => NOW, twoProjects, { notes: () => lines })
  const read = async (ref: string, to: string[]) => { id = ref; const n = shows; let told: any; during = () => { lines = to; told = svc.renote() }; const w = (await svc.snapshot(undefined, true)).warnings; assert.ok(shows > n, 'worker-show was asked'); during = () => {}; assert.deepEqual((await svc.snapshot()).warnings, w, 'as the next answer'); return [told, w] }
  const OTHER = 'Workspace list incomplete'
  assert.deepEqual(await read('long', [LINE]), [null, [LINE, OTHER]], 'comes during the first read')
  assert.deepEqual(await read('second', []), [[OTHER], [OTHER]], 'goes during a later one')
  assert.deepEqual(await read('third', [LINE]), [[LINE, OTHER], [LINE, OTHER]], 'and comes again')
})
