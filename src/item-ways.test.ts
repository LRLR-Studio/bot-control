// An item comes to the panel in two ways: with a full read (the command) and at once, when Orca's file changes. Both must say the same,
// or a path, a token or an option shows for a while and is gone with the next read.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mapItem } from './live.mjs'
import { createService } from './worker.mjs'
import { madeBots, madeId } from './made-up.ts'

const T0 = Date.parse('2026-12-24T03:00:00Z'), H = 3600000, BOT = madeId(0), iso = (t: number | null) => t ? new Date(t).toISOString() : null
const LINKS = [{ kind: 'dispatch', ref: 'd1', state: 'working', startedAt: iso(T0 - H) }, { kind: 'pr', ref: 'example/shop#103' }, { kind: 'automation', ref: 'a1', active: true, wakesAt: iso(T0 + H) }]
const ask = (text: string, questions: any[], context = '') => ({ text, ask: { context, questions } })
const opts = (...labels: string[]) => labels.map(label => ({ label }))
// What an item goes through. ask: a question as Orca's file holds it; the command gives the same as `decisions`.
const STEPS: [string, any][] = [
  ['in progress', { status: 'working' }],
  ['a question', { status: 'needs_you', ask: ask('It rains on Friday.\n\nMove it?\n - Yes (recommended)\n - No', [{ prompt: 'Move it?', options: opts('Yes', 'No'), recommended: 0 }], 'It rains on Friday.') }],
  ['a path and a token in question, prompt, options and context', { status: 'needs_you', ask: ask('See /Users/sam/secret/plan.md first.\n\nUse token=abcdef123456 from /Users/sam/key?\n - Take /Users/sam/a.txt\n - password: hunter2',
    [{ prompt: 'Use token=abcdef123456 from /Users/sam/key?', options: opts('Take /Users/sam/a.txt', 'password: hunter2') }], 'See /Users/sam/secret/plan.md first.') }],
  ['long ones and many', { status: 'needs_you', ask: ask('C '.repeat(3000) + '\n' + 'P'.repeat(500) + '?', [{ prompt: 'P'.repeat(500) + '?', options: opts(...Array.from({ length: 12 }, (_, i) => i + 'L'.repeat(400))) }, ...Array.from({ length: 10 }, (_, i) => ({ prompt: 'Q' + i + '?', options: opts('a', 'b') }))], 'C '.repeat(3000)) }],
  ['only text', { status: 'needs_you', ask: { text: 'First this.\n1. Ship /Users/sam/x?\n- yes (recommended)\n- no' } }],
  ['asked without options', { status: 'needs_you', ask: ask('When?', []) }],
  ['waiting', { status: 'waiting', wait: { note: 'For Otter, see /Users/sam/notes', at: T0 - 2 * H } }],
  ['snoozed', { status: 'waiting', wait: { note: 'For Otter', at: T0 - 2 * H }, snoozed: T0 + 3 * H }],
  ['done', { status: 'done', closed: T0 - 60000 }],
  ['open again', { status: 'planned' }]
]
const CLI: Record<string, string> = { working: 'in_progress', needs_you: 'needs-you' }
const cliItem = (s: any) => ({ uid: 'u1', number: 7, title: 'Fair /Users/sam/fair', status: CLI[s.status] || s.status, chat: { id: 'chat-1' }, links: LINKS, createdAt: iso(T0 - 5 * H), updatedAt: iso(T0 - 1000), closedAt: iso(s.closed || null), snoozedUntil: iso(s.snoozed || null),
  question: !s.ask ? null : { text: s.ask.text, ...(s.ask.ask?.questions?.length ? { decisions: s.ask.ask.questions.map((q: any) => ({ question: q.prompt, replies: q.options.map((o: any, i: number) => ({ label: o.label, recommended: i === q.recommended })) })) } : {}) },
  wait: s.wait ? { text: s.wait.note, at: iso(s.wait.at) } : null })
const fileItem = (s: any) => ({ ...mapItem({ uid: 'u1', number: 7, owner_bot_id: BOT, chat_id: 'chat-1', title: 'Fair /Users/sam/fair', status: s.status, created_at: T0 - 5 * H, updated_at: T0 - 1000, closed_at: s.closed || null, snoozed_until: s.snoozed || null } as any,
  s.ask ? JSON.stringify(s.ask) : null, s.wait ? JSON.stringify({ note: s.wait.note }) : null, s.wait?.at) })
function orca(first: any) {
  const o: any = { item: first, now: T0 }
  o.svc = createService(async (a: string[]): Promise<any> => {
    const s = a.join(' ')
    if (s === 'bot list') return { bots: madeBots(2) }
    if (s.startsWith('bot item list')) return { items: a.includes(BOT) ? [structuredClone(cliItem(o.item))] : [], page: {} }
    if (s.startsWith('bot chats')) return { chats: a.includes(BOT) ? [{ id: 'chat-1', home: true, title: 'Talk' }] : [] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [{ dispatchId: 'd1', runId: 'r1', workerState: 'ready', projection: { outcome: 'in_progress', liveness: { verdict: 'live' } } }], page: {} }
    if (s.startsWith('orchestration inbox')) return { messages: [{ id: 'm1', type: 'handoff', subject: 'Go on', to_handle: 'dispatch:d1', created_at: iso(T0 - H / 2) }] }
    if (s === 'automations list') return { automations: [] }
    return {}
  }, () => o.now)
  return o
}
// The row without the chat's name for the panel, which is another in each service.
const bare = (s: any) => { const r = s.items.find((i: any) => i[1] === 7); return r && [...r.slice(0, 5), !!r[5], r[6]] }

test('a change that comes from the file gives the row a full read gives, step by step', async () => {
  const live = orca(STEPS[0][1]); await live.svc.snapshot(undefined, true)
  for (const [name, step] of STEPS) {
    live.svc.apply(live.svc.resolve({ items: [fileItem(step)] }))
    const got = bare(await live.svc.snapshot()), want = bare(await orca(step).svc.snapshot(undefined, true))
    assert.deepEqual(got, want, name)
    assert.doesNotMatch(JSON.stringify(got), /\/Users\/|hunter2|abcdef123456/, name)
    assert.ok((want?.[6].options || []).every((q: any) => q.prompt.length <= 300 && q.options.length <= 8 && q.options.every((o: string) => o.length <= 200)), name)
  }
})

test('a worker that ends settles the failed one beside it, whichever way the news comes', async () => {
  const worker = (id: string, state: string, start: number, end: number | null) => ({ dispatchId: id, runId: 'r', workerState: state, projection: end ? { outcome: 'done' } : { outcome: 'in_progress', liveness: { verdict: 'live' } }, start, end })
  const make = (second: any) => createService(async (a: string[]): Promise<any> => {
    const s = a.join(' '), ws = [second, worker('d1', 'failed', T0 - 3 * H, T0 - 2 * H)]
    if (s === 'bot list') return { bots: madeBots(1) }
    if (s.startsWith('bot item list')) return { items: [{ uid: 'u1', number: 1, status: 'in_progress', title: 'Fair', links: ws.map((w: any) => ({ kind: 'dispatch', ref: w.dispatchId, state: w.end ? w.workerState === 'failed' ? 'failed' : 'completed' : 'working', startedAt: iso(w.start), settledAt: iso(w.end) })) }], page: {} }
    if (s.startsWith('bot chats')) return { chats: [] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: ws, page: {} }
    if (s.startsWith('orchestration worker-show')) { const w = ws.find((w: any) => a.includes(w.dispatchId))!; return { dispatch: { dispatchedAt: iso(w.start), completedAt: iso(w.end) } } }
    return { messages: [], automations: [] }
  }, () => T0)
  const live = make(worker('d2', 'ready', T0 - H, null)); await live.snapshot(undefined, true); live.apply({ workers: [{ dispatchId: 'd2', state: 'succeeded', at: T0 - 1000 }] })
  const states = (s: any) => Object.fromEntries(s.workers.map((w: any) => [w[8], w[3]])), want = states(await make(worker('d2', 'succeeded', T0 - H, T0 - 1000)).snapshot(undefined, true))
  assert.deepEqual(want, { d1: 'Handed on', d2: 'Completed' }); assert.deepEqual(states(await live.snapshot()), want)
})

test('when a question was asked is only in Orca’s file: a full read keeps it while the item has not changed, and no longer', async () => {
  const step: any = { status: 'needs_you', ask: ask('Move it?', [{ prompt: 'Move it?', options: opts('Yes', 'No') }]) }, o = orca(step)
  const asked = async (force = false) => bare(await o.svc.snapshot(undefined, force))[6].askedAt
  await o.svc.snapshot(undefined, true); assert.equal(await asked(), undefined, 'the command does not say it')
  o.svc.apply(o.svc.resolve({ items: [{ ...fileItem(step), askedAt: T0 - 3 * H }] })); assert.equal(await asked(), T0 - 3 * H)
  o.now += 60000; assert.equal(await asked(true), T0 - 3 * H)
  o.item = { ...step, ask: ask('Move all?', [{ prompt: 'Move all?', options: opts('Yes', 'No') }]) }
  o.now += 60000; assert.equal(await asked(true), undefined, 'another question')
})
