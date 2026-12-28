// The state model alone (src/state.js): the four axes, the 24 h window by end time, the task list
// and its order. No browser, no Orca.
import { metaIn, metaOf, VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import './state.js'
import './lang-ko.js'
import './layout.js'

const S = (globalThis as any).BotState, B = (globalThis as any).BotLayout
S.useLayout(B.table(VIEW), VIEW.owner.names)
const H = 3600000, NOW = Date.UTC(2026, 11, 15, 3)
const bots = ['SAM', 'DEV', 'QA', 'HELPER']
const snap = (o: any = {}) => ({ bots, flows: [], items: [], workers: [], unlinked: [], ...o })
// [bot, item number, title, status, startedAt, subject, endedAt, timeSource, dispatchId]
const worker = (bot: string, n: number, status: string, start: number, end: number | null, id: string) =>
  [bot, n, 'Run ' + id, status, start, '', end, end ? 'ended' : null, id]
const item = (bot: string, n: number, status: string, title: string, extra: any = {}, question = '') =>
  [bot, n, status, title, question, 'tok-' + bot + n, { uid: bot + n, links: [], events: [], ...extra }]

test('a failed, abandoned or unconfirmed worker shows as needs check without opening a card', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'in_progress', 'Fix login')],
    workers: [worker('DEV', 1, 'Failed', NOW - 3 * H, NOW - 10 * 60000, 'd1'), worker('QA', 2, 'Abandoned', NOW - 2 * H, NOW - H, 'd2'),
      worker('HELPER', 3, 'Unconfirmed', NOW - 2 * H, NOW - H, 'd3')]
  }), NOW)
  assert.deepEqual(s.attention.map((w: any) => w.id).sort(), ['d1', 'd2', 'd3'])
  const t = s.tasks.find((t: any) => t.title === 'Fix login')
  assert.equal(t.state, 'attention')
  assert.equal(t.label, 'Failed')
  assert.equal(s.taskCounts.attention, 1)
  assert.equal(s.byBot.DEV.state, 'attention')
  assert.equal(s.byBot.DEV.sentence, '1 failed')
})

test('the card dot, the summary and the task list come from one calculation', () => {
  const data = snap({
    items: [item('DEV', 1, 'needs_you', 'Pick a name', {}, 'Which name?'), item('QA', 2, 'in_progress', 'Test build'),
      item('HELPER', 3, 'waiting', 'Server move', { note: 'blocked on access' })],
    workers: [worker('QA', 2, 'In progress', NOW - H, null, 'q1')]
  })
  const s = S.deriveState(data, NOW)
  for (const bot of bots) {
    const own = s.tasks.filter((t: any) => t.bot === bot)
    const top = own.length ? own[0].state : 'idle'
    // The card's state is the bot's most urgent task state (or a busy pane with no task).
    assert.equal(s.byBot[bot].state, top === 'planned' ? 'idle' : top, bot)
  }
  assert.deepEqual(s.taskCounts, { open: 3, closed: 0, all: 3, decisions: 1, attention: 0, blocked: 1, running: 1 })
  assert.equal(s.summary.decisions, s.taskCounts.decisions)
  // The same snapshot read twice gives the same answer (full read and incremental update share deriveState).
  assert.deepEqual(JSON.parse(JSON.stringify(S.deriveState(JSON.parse(JSON.stringify(data)), NOW))), JSON.parse(JSON.stringify(s)))
})

test('a 3 h scheduled wait is neither blocked nor a long wait', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'waiting', 'Nightly sync', { note: 'next run at 6', waitAt: NOW - 3 * H, wakesAt: NOW + H }),
      item('QA', 2, 'waiting', 'Snoozed', { waitAt: NOW - 3 * H, snoozedUntil: NOW + 2 * H })]
  }), NOW)
  assert.equal(s.blocked.length, 0)
  assert.equal(s.waiting.length, 0)
  assert.deepEqual(s.scheduled.map((r: any) => r.bot).sort(), ['DEV', 'QA'])
  assert.ok(s.scheduled.every((r: any) => !r.long))
  assert.equal(s.byBot.DEV.state, 'scheduled')
  assert.equal(s.taskCounts.blocked, 0)
  // Blocked only when the note says so; time alone never blocks.
  assert.equal(S.classifyWait(item('DEV', 4, 'waiting', 'x', { note: '진행 불가: 권한 없음' }), NOW), 'blocked')
  assert.equal(S.classifyWait(item('DEV', 5, 'waiting', 'x', { note: 'waiting for review', waitAt: NOW - 30 * H }), NOW), 'waiting')
})

test('a stopped worker is not counted as needs check', () => {
  const s = S.deriveState(snap({ items: [item('DEV', 1, 'in_progress', 'Fix')], workers: [worker('DEV', 1, 'Stopped', NOW - 2 * H, NOW - H, 'd1')] }), NOW)
  assert.equal(s.attention.length, 0)
  assert.equal(s.stopped.length, 1)
  assert.equal(s.taskCounts.attention, 0)
  assert.notEqual(s.byBot.DEV.state, 'attention')
})

test('a long run that just failed counts by its end time; with no end time the start is used and marked estimated', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'in_progress', 'Long job')],
    workers: [worker('DEV', 1, 'Failed', NOW - 40 * H, NOW - 5 * 60000, 'long'), worker('QA', 2, 'Failed', NOW - 30 * H, null, 'old'),
      worker('HELPER', 3, 'Failed', NOW - 2 * H, null, 'est')]
  }), NOW)
  assert.deepEqual(s.attention.map((w: any) => w.id).sort(), ['est', 'long'])
  assert.equal(s.attention.find((w: any) => w.id === 'long').estimated, false)
  assert.equal(s.attention.find((w: any) => w.id === 'est').estimated, true)
  assert.deepEqual(S.workerTime(['X', 1, '', 'Failed', 5, '', null, null, 'z']), { at: 5, estimated: true, source: 'started' })
})

test('tasks: decision > needs check > blocked > running > waiting > done, counted per task', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 6, 'done', 'Shipped', { closedAt: NOW - H }), item('DEV', 5, 'waiting', 'Later', { note: 'after QA' }),
      item('DEV', 4, 'in_progress', 'Coding'), item('DEV', 3, 'waiting', 'Stuck', { note: 'cannot proceed' }),
      item('DEV', 2, 'in_progress', 'Retest'), item('DEV', 1, 'needs_you', 'Choose', {}, 'Which?')],
    workers: [worker('DEV', 2, 'Failed', NOW - 2 * H, NOW - H, 'f'), worker('DEV', 4, 'In progress', NOW - H, null, 'r1'),
      worker('DEV', 4, 'In progress', NOW - H, null, 'r2'), worker('DEV', 1, 'Failed', NOW - 2 * H, NOW - H, 'g')]
  }), NOW)
  assert.deepEqual(s.tasks.map((t: any) => t.state), ['decision', 'attention', 'blocked', 'running', 'waiting', 'done'])
  // A decision with a failed worker keeps both axes; it is counted once in each filter, once in All.
  assert.deepEqual(s.tasks[0].axes, ['decision', 'attention'])
  assert.equal(s.tasks[0].label, 'Decision for you')
  assert.equal(s.tasks[0].needsYou, true)
  assert.deepEqual(s.taskCounts, { open: 5, closed: 1, all: 6, decisions: 1, attention: 2, blocked: 1, running: 1 })
  // Two workers on one task: one task running, two workers.
  assert.equal(s.tasks[3].running, 2)
  assert.equal(s.tasks.at(-1).events.at(-1).kind, 'done')
})

test('a worker that succeeded does not close the task, and a later start clears needs check', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'in_progress', 'Fix'), item('QA', 2, 'in_progress', 'Retry')],
    workers: [worker('DEV', 1, 'Completed', NOW - 2 * H, NOW - H, 'ok'),
      worker('QA', 2, 'Failed', NOW - 3 * H, NOW - 2 * H, 'bad'), worker('QA', 2, 'In progress', NOW - H, null, 'again')]
  }), NOW)
  const fix = s.tasks.find((t: any) => t.title === 'Fix'), retry = s.tasks.find((t: any) => t.title === 'Retry')
  // Nothing runs for it now: open, not running (its bot's card is not running either).
  assert.equal(fix.state, 'open')
  assert.equal(fix.label, 'In progress')
  assert.equal(s.byBot.DEV.state, 'idle')
  assert.equal(s.taskCounts.running, 1)
  assert.equal(retry.state, 'running')
  assert.deepEqual(retry.check, [])
  assert.equal(s.attention.length, 0)
  assert.equal(s.byBot.QA.state, 'running')
  // The earlier failure stays in history/timeline as Handed on (not a red Failed).
  assert.ok(retry.events.some((e: any) => e.kind === 'Handed on'))
  assert.equal(s.resolved.length, 1)
  assert.equal(s.resolved[0].status, 'Handed on')
})

test('events are confirmed only, in time order; links without an end time add no end event', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'waiting', 'Review', {
      createdAt: NOW - 5 * H, waitAt: NOW - H, note: 'waiting for PR review',
      links: [{ id: 'a', startedAt: NOW - 4 * H, settledAt: NOW - 3 * H, state: 'completed', report: 'PR opened' }, { id: 'b', startedAt: NOW - 2 * H, settledAt: null, state: 'stopped' }],
      events: [{ at: NOW - 3.5 * H, kind: 'handoff', actor: 'SAM', to: 'DEV', text: 'Open the PR' }]
    })]
  }), NOW)
  const t = s.tasks[0]
  assert.deepEqual(t.events.map((e: any) => e.kind), ['created', 'start', 'handoff', 'Completed', 'start', 'wait'])
  assert.equal(t.lastAt, NOW - H)
  assert.deepEqual(t.runs.map((r: any) => r.status), ['Completed', 'Stopped'])
})

test('loose activity: running bots no task shows, unlinked workers and unanswered questions', () => {
  const s = S.deriveState(snap({
    flows: [{ id: 'q1', a: 'QA', b: 'HELPER', kind: 1, time: NOW - H, title: 'Can you deploy?', answered: 0 },
      { id: 'q2', a: 'QA', b: 'HELPER', kind: 1, time: NOW - H, title: 'Answered', answered: 0 }, { id: 'r2', a: 'HELPER', b: 'QA', kind: 3, time: NOW - 0.5 * H, re: 'q2' }],
    unlinked: [['disp-9', 'HELPER', NOW - H]]
  }), NOW, new Set(['DEV']))
  assert.deepEqual(s.loose.running.map((r: any) => r.bot), ['DEV'])
  assert.deepEqual(s.loose.workers.map((w: any) => w.id), ['disp-9'])
  assert.deepEqual(s.loose.requests.map((r: any) => r.request), ['q1'])
  assert.equal(s.byBot.QA.state, 'reply')
})

test('a decision question is parsed into prompts and options, the recommended one marked', () => {
  assert.deepEqual(S.parseOptions('1. Which flag?\n- alpha (recommended)\n- beta\n2) When?\n- now\n- later (추천)'), [
    { prompt: 'Which flag?', options: ['alpha', 'beta'], recommended: 0 },
    { prompt: 'When?', options: ['now', 'later'], recommended: 1 }])
  assert.deepEqual(S.parseOptions('No options here'), [])
})

// ---- 0.5.1 ----
test('0.5.1 item 1: steps read as who did what, repeats grouped with what they were, oldest first', () => {
  const name = (id: string) => ({ HELPER: 'Ops', SAM: 'Harbor SAM' } as any)[id] || id
  const ev = [
    { at: 1, kind: 'created', actor: 'HELPER' }, { at: 2, kind: 'start', actor: 'HELPER' },
    ...[3, 4, 5, 6].map(at => ({ at, kind: 'handoff', actor: 'HELPER', to: 'Worker', text: 'more ' + at })),
    { at: 7, kind: 'report', actor: 'Worker', to: 'HELPER', outcome: 'succeeded', text: 'Bot Control 0.5.1 done' }]
  const steps = S.story(ev)
  assert.deepEqual(steps.map((x: any) => S.phrase(x, name)),
    ['Ops created it', 'Ops started a worker', 'Ops instructed the worker ×4', 'Worker reported done'])
  // The newest step of a group keeps its own text and time.
  assert.equal(steps[2].at, 6)
  assert.equal(steps[2].text, 'more 6')
  // The subject can be left out when the step before had it.
  assert.equal(S.phrase(steps[2], name, true), 'instructed the worker ×4')
  // The newest step's gist is its message subject, in the language it was written in.
  assert.equal(S.gist(steps.at(-1), 'Task'), 'Bot Control 0.5.1 done')
  assert.equal(S.gist({ kind: 'created' }, 'Task'), '')
  assert.equal(S.gist({ kind: 'start', worker: 'Task' }, 'Task'), '')
})

test('0.5.1 item 1: every kind has a sentence, from one table of strings', () => {
  const p = (o: any) => S.phrase({ n: 1, ...o }, (id: string) => id[0] + id.slice(1).toLowerCase())
  assert.equal(p({ kind: 'handoff', actor: 'SAM', to: 'HELPER' }), 'Sam handed off to Helper')
  assert.equal(p({ kind: 'handoff', actor: 'SAM', to: 'HELPER', n: 2 }), 'Sam handed off to Helper ×2')
  assert.equal(p({ kind: 'question', actor: 'Worker', to: 'HELPER' }), 'Worker asked Helper')
  assert.equal(p({ kind: 'answer', actor: 'HELPER' }), 'Helper replied')
  assert.equal(p({ kind: 'report', actor: 'Worker', outcome: 'blocked' }), 'Worker reported blocked')
  assert.equal(p({ kind: 'Failed', n: 3 }), 'Worker failed ×3')
  assert.equal(p({ kind: 'start', actor: 'HELPER', n: 2 }), 'Helper started 2 workers')
  assert.equal(p({ kind: 'wait', actor: 'HELPER' }), 'Helper is waiting')
  assert.equal(p({ kind: 'done', actor: 'HELPER' }), 'Helper closed it')
  assert.equal(p({ kind: 'handoff', actor: '', to: '' }), 'Handoff')
  // The same string table follows the selected catalog, including previously bound keys.
  const was = S.i18n.lang
  try {
    S.i18n.choose('ko')
    assert.equal(p({ kind: 'Failed', n: 2 }), '워커 실패 ×2')
  } finally { S.i18n.choose(was) }
  assert.equal(p({ kind: 'Failed', n: 2 }), 'Worker failed ×2')
})

test('0.5.1 items 5 and 8: Open leaves closed tasks out; running work with no task is a running row and is counted', () => {
  const s = S.deriveState(snap({
    items: [item('DEV', 1, 'in_progress', 'Build', {}), item('DEV', 2, 'done', 'Shipped', { closedAt: NOW - H }),
      item('HELPER', 3, 'needs_you', 'Pick one', {})],
    unlinked: [['disp-9', 'QA', NOW - H]]
  }), NOW, new Set(['HELPER']))
  // HELPER works in its own chat on no listed task; disp-9 is a worker no item links.
  // 0.6.0: HELPER working in its own chat is the header's indicator (selfRunning), not a row or a count.
  assert.deepEqual(s.runningRows.map((r: any) => [r.key, r.kind, r.state]), [['u:disp-9', 'worker', 'running']])
  assert.deepEqual(s.selfRunning, ['HELPER'])
  assert.equal(s.taskCounts.running, 1)
  assert.equal(s.taskCounts.open, 2 + 1)
  assert.equal(s.taskCounts.closed, 1)
  assert.equal(s.summary.running, 1, 'the bots running (HELPER); the rows add the worker with no task')
})

// ---- 0.5.2 ----
test('0.5.2: a handoff is worded by its type: handed off, asked, replied; added scope only when it adds scope', () => {
  const p = (o: any) => S.phrase({ n: 1, ...o }, (id: string) => id[0] + id.slice(1).toLowerCase())
  // Bot to bot: the job moved.
  assert.equal(p({ kind: 'handoff', actor: 'GIFT', to: 'DEV', text: 'Colours for the sail' }), 'Gift handed off to Dev')
  assert.equal(p({ kind: 'handoff', actor: 'GIFT', to: '', text: 'Colours' }), 'Gift handed off')
  // Questions and replies between bots.
  assert.equal(p({ kind: 'question', actor: 'QA', to: 'HELPER' }), 'Qa asked Helper')
  assert.equal(p({ kind: 'answer', actor: 'HELPER', to: 'QA' }), 'Helper replied to Qa')
  // To the item's own worker: an instruction, unless the message says it adds scope.
  assert.equal(p({ kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '물감 고르는 법' }), 'Helper instructed the worker')
  assert.equal(p({ kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '돛 그림은 잠시 보류' }), 'Helper instructed the worker')
  assert.equal(p({ kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '2차 범위 추가: 돛대와 밧줄 그림' }), 'Helper added scope')
  assert.equal(p({ kind: 'handoff', actor: 'HELPER', to: 'Worker', text: 'Scope: also fix the header' }), 'Helper added scope')
  // "added scope" never names a bot-to-bot handoff, whatever its subject.
  assert.equal(p({ kind: 'handoff', actor: 'HELPER', to: 'DEV', text: '범위 추가' }), 'Helper handed off to Dev')
  // Instructions and scope are different steps; repeats of one group.
  const steps = S.story([
    { at: 1, kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '물감 고르는 법' },
    { at: 2, kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '2차 범위 추가: A' },
    { at: 3, kind: 'handoff', actor: 'HELPER', to: 'Worker', text: '2차 범위 추가: B' },
    { at: 4, kind: 'handoff', actor: 'HELPER', to: 'DEV', text: 'B' }])
  assert.deepEqual(steps.map((x: any) => S.phrase(x, (id: string) => id)), ['HELPER instructed the worker', 'HELPER added scope ×2', 'HELPER handed off to DEV'])
  // Every frame is in the one English table.
  for (const k of ['handoffBot', 'handoffWorker', 'handoffScope', 'question', 'answer']) assert.ok(S.STRINGS[k], k)
})

test('0.5.2: a decision row has what is asked: the question as written and its options, the recommended one marked', () => {
  const s = S.deriveState(snap({ items: [
    item('SAM', 8, 'needs_you', 'Boat name', { createdAt: NOW - H,
      options: [{ prompt: '새 배 이름을 무엇으로 할까요?', options: ['Sea Breeze', 'Blue Gull'], recommended: 1 }, { prompt: 'When?', options: ['now', 'later'], recommended: null }] },
      '1. 새 배 이름을 무엇으로 할까요?\n- Sea Breeze\n- Blue Gull (추천)\n2. When?\n- now\n- later'),
    item('DEV', 2, 'needs_you', 'Merge?', { createdAt: NOW - H }, '지붕을 파란색으로 칠할까요?\n비가 오기 전에 정해야 합니다.'),
    item('QA', 3, 'needs_you', 'Silent', {})] }), NOW)
  const t = (n: number) => s.tasks.find((x: any) => x.number === n)
  const a = S.ask(t(8))
  assert.equal(a.text, '새 배 이름을 무엇으로 할까요?')
  assert.deepEqual(a.options, [{ label: 'Sea Breeze', recommended: false }, { label: 'Blue Gull', recommended: true }])
  assert.equal(a.more, 1)
  assert.equal(S.askLine(a), 'Options: Sea Breeze / Blue Gull (recommended) · +1 more')
  // No options: the question line is the question, the other lines its context, in its own language.
  const b = S.ask(t(2))
  assert.equal(b.text, '지붕을 파란색으로 칠할까요?')
  assert.equal(b.context, '비가 오기 전에 정해야 합니다.')
  assert.deepEqual(b.options, [])
  assert.equal(S.askLine(b), '')
  // Nothing asked: the row falls back to its story.
  assert.equal(S.ask(t(3)).empty, true)
})

test('0.5.2: a bot working in its own chat shows once: on its newest in-progress task, with no extra row', () => {
  const s = S.deriveState(snap({ items: [
    item('HELPER', 1, 'in_progress', 'Bot Control 0.5.2', { updatedAt: NOW - 10 * 60000 }),
    item('HELPER', 2, 'in_progress', 'Older work', { updatedAt: NOW - 5 * H }),
    item('DEV', 3, 'in_progress', 'Build', { updatedAt: NOW - H })] }), NOW, new Set(['HELPER', 'QA']))
  const t = (n: number) => s.tasks.find((x: any) => x.number === n)
  assert.equal(t(1).state, 'running')
  assert.equal(t(1).label, 'Agent running')
  assert.equal(t(1).agent, true)
  assert.equal(t(2).state, 'open', 'only one of its tasks carries the running agent')
  assert.equal(t(3).state, 'open')
  assert.deepEqual(s.agentItems, { HELPER: 'i:HELPER#1' })
  // No "Ops is working in its own chat" row beside the task row. QA has no task: 0.6.0 shows it in the
  // header (selfRunning), not as a row.
  assert.deepEqual(s.runningRows.map((r: any) => r.key), [])
  assert.deepEqual(s.selfRunning, ['QA'])
  const opsRows = [...s.tasks.filter((x: any) => x.bot === 'HELPER' && x.axes.includes('running')), ...s.runningRows.filter((r: any) => r.bot === 'HELPER')]
  assert.equal(opsRows.length, 1)
  assert.equal(s.taskCounts.running, 1)
})

// ---- 0.6.0 ----
test('0.6.0: a decision has its question, its context apart, and options as Orca gives them', () => {
  const q = 'Gift 봇이 포스터 제목을 물어봐요.\n- Left side: tide table\n- Right side: moon chart\n\n봇 추천: 조수표.\n\n제목을 조수표로 할까요?\n   - 조수표로 (recommended)\n   - 보류\n   - 유지'
  // Parsed from the text: context bullets are not options; the options are the bullets under the question.
  assert.deepEqual(S.parseOptions(q), [{ prompt: '제목을 조수표로 할까요?', options: ['조수표로', '보류', '유지'], recommended: 0 }])
  assert.deepEqual(S.parseOptions('1. Which name?\n- alpha (recommended)\n- beta'), [{ prompt: 'Which name?', options: ['alpha', 'beta'], recommended: 0 }])
  const s = S.deriveState(snap({ items: [item('SAM', 113, 'needs_you', 'Title?', { options: S.parseOptions(q), context: 'Gift 봇이 포스터 제목을 물어봐요.' }, q)] }), NOW)
  const a = S.ask(s.tasks[0])
  assert.equal(a.text, '제목을 조수표로 할까요?')
  assert.equal(a.context, 'Gift 봇이 포스터 제목을 물어봐요.')
  assert.deepEqual(a.options.map((o: any) => [o.label, o.recommended]), [['조수표로', true], ['보류', false], ['유지', false]])
  // Without Orca's context, the text before the question line is the context.
  const b = S.ask({ question: q, options: S.parseOptions(q) })
  assert.ok(b.context.startsWith('Gift 봇이 포스터 제목을 물어봐요.') && b.context.endsWith('봇 추천: 조수표.'), b.context)
  assert.ok(!b.context.includes('제목을 조수표로 할까요?'))
})

test('0.6.0: a waiting row says what it waits on and until when, as one chip', () => {
  const prevTz = S.timeZone()
  S.setTimeZone('UTC')
  try {
    const meta = metaIn({ TUGBOAT: 'cargo', QA: 'cargo', DEV: 'docks' })
    assert.deepEqual(S.waitChip('12-18 10:30 HARBOR-TUGBOAT photos(roll 0123abcd). 사진이 오면 고르기', null, null, meta), { bot: 'TUGBOAT', when: '12-18 10:30' })
    assert.deepEqual(S.waitChip('2027-01-06 11:00 알림이 울리면 화분에 물 주기', null, null), { bot: '', when: '01-06 11:00' })
    // 0.8.4: a bare "Sam" is Sam the person (ME), not the Coordinator bot (panel id SAM, shown Harbor MANAGER).
    assert.deepEqual(S.waitChip('Sam 답을 기다림, 12월 18일 9시', null, null), { bot: 'ME', when: '12-18 09:00' })
    // A request's peer wins over a name in the note; a scheduled wake over a date in it.
    assert.deepEqual(S.waitChip('HARBOR-DEV asked', Date.parse('2026-12-16T10:30:00Z'), 'QA', meta), { bot: 'QA', when: '12-16 10:30' })
    // Versions, ids and PR numbers are not dates; nothing found is no chip.
    assert.equal(S.waitChip('CI on #12345 for 1.2.3; a wait wakes me', null, null), null)
    // The chip goes on waiting rows only, never on a running one.
    const s = S.deriveState(snap({ meta, items: [item('DEV', 1, 'waiting', 'Wait', { note: 'HARBOR-QA 12-16 capture', waitAt: NOW - H })] }), NOW)
    assert.deepEqual(s.tasks[0].chip, { bot: 'QA', when: '12-16' })
  } finally { S.setTimeZone(prevTz) }
})

test('0.6.0: the Work tab sections: Needs you, Running, Waiting, Scheduled, then work nothing is doing', () => {
  const s = S.deriveState(snap({ items: [
    item('DEV', 1, 'waiting', 'Waits', { note: 'for QA', waitAt: NOW - H }),
    item('DEV', 2, 'needs_you', 'Pick', {}),
    item('QA', 3, 'in_progress', 'Idle task', {}),
    item('HELPER', 4, 'waiting', 'Later', { note: 'next run', wakesAt: NOW + H, waitAt: NOW - H }),
    item('HELPER', 5, 'waiting', 'Stuck', { note: 'blocked: no access', waitAt: NOW - H }),
    item('QA', 6, 'planned', 'Planned', {})],
    unlinked: [['d9', 'QA', NOW - H]] }), NOW)
  const rows = [...s.tasks, ...s.runningRows].sort((a: any, b: any) => a.rank - b.rank)
  assert.deepEqual(S.groups(rows).map((g: any) => [g.id, g.rows.map((r: any) => r.number ?? r.key)]),
    [['needs', [2, 5]], ['running', ['u:d9']], ['waiting', [1]], ['scheduled', [4]], ['idle', [3, 6]]])
  // Every UI string of the sections is in STRINGS.
  for (const g of S.GROUPS) assert.ok(S.STRINGS.sections[g[0]], g[0])
})

// ---- 0.6.1 ----
test('0.6.1: active is defined once: its own chat or a worker it started; groups count their active bots', () => {
  const meta = Object.fromEntries([['SAM', 'coordination'], ['DEV', 'docks'], ['QA', 'docks'], ['HELPER', 'coordination']].map(([id, group]) => [id, { id, name: id, project: 'harbor', group }]))
  const s = S.deriveState(snap({ meta,
    workers: [worker('DEV', 1, 'In progress', NOW - H, null, 'd1')], unlinked: [['dx', 'HELPER', NOW - H]] }), NOW, new Set(['SAM']))
  assert.deepEqual(s.activeBots, ['DEV', 'HELPER', 'SAM'])
  assert.deepEqual(s.byBot.SAM.active, { chat: true, workers: 0 })
  assert.deepEqual(s.byBot.DEV.active, { chat: false, workers: 1 })
  assert.equal(s.byBot.QA.active, null)
  assert.deepEqual(s.groups.docks, { bots: ['DEV', 'QA'], active: 1 }, 'a group with one active bot is active')
  assert.deepEqual(s.groups.coordination, { bots: ['SAM', 'HELPER'], active: 2 })
  const idle = S.deriveState(snap({ meta }), NOW, new Set())
  assert.equal(idle.groups.docks.active, 0, 'a group with none is not')
  // The Work tab shows the same bots running.
  assert.deepEqual(s.workRunningBots, s.activeBots)
})

test('0.6.1: a cell words the work, not the bot', () => {
  const s = S.deriveState(snap({ workers: [worker('DEV', 1, 'Failed', NOW - 2 * H, NOW - H, 'd1')] }), NOW, new Set())
  assert.equal(s.byBot.DEV.work, '1 worker failed')
  assert.equal(S.workSentence('blocked', { b: [1, 2] }), '2 items blocked')
  assert.equal(S.workSentence('reply', { r: [1] }), '1 question awaiting reply')
})

test('0.6.1: questions with no reply come from the asks: stale after 24 h, settled ones apart and out of the count', () => {
  const ask = (id: string, hours: number, settled: any = null) => ({ id, a: 'QA', b: 'SAM', time: NOW - hours * H, title: 'Q ' + id, body: 'Body ' + id, after: [], settled })
  const s = S.deriveState(snap({ asks: [ask('m1', 30), ask('m2', 2), ask('m3', 10, { how: 'closed', bot: 'SAM', number: 91, at: NOW - 5 * H }),
    ask('m4', 60, { how: 'item', bot: 'SAM', number: 3, at: NOW - 50 * H })] }), NOW, new Set())
  assert.deepEqual(s.loose.requests.map((r: any) => [r.request, r.stale, r.body]), [['m1', true, 'Body m1'], ['m2', false, 'Body m2']])
  assert.deepEqual(s.settledAsks.map((r: any) => r.request), ['m3'], 'settled over 24 h ago: gone')
  assert.equal(s.byBot.QA.counts.replies, 2)
})

test('0.6.3: a wait note naming a bot, or a request to one, waits on that bot', () => {
  const meta = metaOf([{ id: 'm', name: 'HARBOR-LEAD' }, { id: 's', name: 'HARBOR-CREW-TRAINING' }])
  assert.deepEqual(S.waitChip('Waiting on HARBOR-LEAD for m1', null, null, meta), { bot: 'm', when: '' })
  assert.deepEqual(S.waitChip('', null, 'm', meta), { bot: 'm', when: '' })
  assert.deepEqual(S.waitChip('Waiting on HARBOR-CREW-TRAINING', null, null, meta), { bot: 's', when: '' })
})

test('a bot\'s project and group come from its meta alone; one that is not known stands in Shared, ungrouped', () => {
  const meta = metaOf([{ id: 'r', name: 'HARBOR-SAILING-PLANNER' }, { id: 'n', name: 'HARBOR-NEW-WATCHER' }, { id: 'x', name: 'Somebody' }])
  assert.deepEqual(['r', 'n', 'x', 'gone'].map(id => [S.projectOf(id, meta), S.groupOf(id, meta)]), [['harbor', 'cargo'], ['harbor', 'ungrouped'], ['shared', 'ungrouped'], ['shared', 'ungrouped']])
  assert.equal(S.projectOf('r', { r: { project: 'constructor', group: 'x' } }), 'shared')
})

test('0.7.0: a synapse exists only where messages flowed: kinds filter, the 24 h window holds', () => {
  const m = (id: string, kind: number, a: string, b: string, hours: number) => ({ id, kind, a, b, time: NOW - hours * H })
  const flows = [m('1', 1, 'SAM', 'TUGBOAT', 1), m('2', 3, 'TUGBOAT', 'SAM', 0.5), m('3', 2, 'SAM', 'TUGBOAT', 2),
    m('4', 2, 'TUGBOAT', 'PIER-LOADER', 3), m('5', 2, 'TUGBOAT', 'PIER-LOADER', 30), m('6', 2, 'STORM-WATCHER', 'STORM-WATCHER', 1)]
  const all = ['SAM', 'TUGBOAT', 'PIER-LOADER', 'STORM-WATCHER', 'CREW-ROSTERS']
  const edges = S.mapEdges(all, flows, [], NOW)
  assert.deepEqual(edges.map((e: any) => [e.key, e.count, e.latest.kind]), [['SAM|TUGBOAT', 3, 3], ['PIER-LOADER|TUGBOAT', 1, 2]])
  // No message, no line: Crew Rosters and the self-message draw nothing.
  assert.ok(!edges.some((e: any) => e.key.includes('ROSTERS') || e.key.includes('STORM')))
  assert.deepEqual(S.mapEdges(all, flows, [], NOW, 2).map((e: any) => [e.key, e.count]), [['SAM|TUGBOAT', 1], ['PIER-LOADER|TUGBOAT', 1]])
  assert.deepEqual(S.mapEdges(all, flows, [], NOW, 1).map((e: any) => e.key), ['SAM|TUGBOAT'])
  // A decision waiting is a line to the owner (ME) even with no message.
  assert.deepEqual(S.mapEdges(all, [], [{ bot: 'CREW-ROSTERS', title: 'Ok?', at: NOW }], NOW).map((e: any) => [e.key, !!e.latest.decision]), [['CREW-ROSTERS|ME', true]])
})

test('map edges count actual messages once and keep direction, intra-group traffic and decisions', () => {
  const q = { id: 'q', kind: 1, a: 'DEV', b: 'SAM', time: NOW - H }
  const reply = { id: 'r', kind: 3, a: 'SAM', b: 'DEV', time: NOW }
  const h = { ...q, id: 'h', kind: 2, b: 'QA' }
  const flows = [q, reply, q, h, ...[{ inferred: true }, { time: NOW - 25 * H }, { b: 'DEV' }, { kind: 4 }, { b: 'missing' }]
    .map((o, i) => ({ ...q, id: 'bad' + i, ...o }))]
  const d = [{ bot: 'QA', title: 'Approve?' }]
  const edges = S.mapEdges(bots, flows, d, NOW, 0, (id: string) => ['QA', 'DEV'].includes(id) ? 'work' : id)
  assert.deepEqual(edges.map((e: any) => [e.key, e.count, e.latest.a, e.latest.b]),
    [['SAM|work', 2, 'SAM', 'DEV'], ['work|work', 1, 'DEV', 'QA'], ['ME|work', 1, 'QA', 'ME']])
  assert.deepEqual(S.mapEdges(bots, flows, d, NOW, 2).map((e: any) => e.key), ['DEV|QA', 'ME|QA'])
  assert.deepEqual(S.mapEdges(bots, [], [], NOW), [])
})

test('0.7.1: traces: one decay constant, +1 per message, width and darkness from the weight, gone under the minimum', () => {
  assert.equal(S.TRACE_TAU, 3 * H)
  assert.equal(S.traceDecay(0), 1)
  assert.ok(Math.abs(S.traceDecay(S.TRACE_TAU) - Math.exp(-1)) < 1e-12)
  assert.equal(S.traceDecay(-H), 1, 'a message stamped in the future weighs no more than one now')
  for (const [w, px] of [[0, 0.7], [1, 1.8], [4, 2.9], [6.3, 3.461], [16, 5], [100, 5]]) assert.ok(Math.abs(S.traceWidth(w) - px) < 0.01, 'width ' + w)
  // A lone message fades out in about 10 h; eight at once in about 16 h; the 24 h of flows hold it all.
  const gone = (n: number) => S.TRACE_TAU * Math.log(n / S.TRACE_MIN) / H
  assert.ok(gone(1) > 9.5 && gone(1) < 10, String(gone(1)))
  assert.ok(gone(8) > 15.5 && gone(8) < 16.5, String(gone(8)))
})

test('cometStyle: one formula for a message on its way', () => {
  const c0 = S.cometStyle(0.5, 1, 0.8)
  assert.ok(Math.abs(c0.width - (1 + 2.4 * Math.pow(0.5, 1.2))) < 1e-12)
  assert.ok(Math.abs(c0.alpha - (0.9 * Math.pow(Math.min(1, 0.8), 1.1) * 0.8)) < 1e-12)
  assert.ok(Math.abs(c0.mix - Math.pow(Math.min(1, 0.9), 0.8)) < 1e-12)
  assert.deepEqual(S.COMET_HEAD, { dotR: 2.8, haloR: 11, dotAlpha: 0.85, haloAlpha: 0.32 })
})

test('0.7.1: an edge weighs its messages by age; a decision adds no weight; a pair that never talked has no edge', () => {
  const m = (id: string, kind: number, a: string, b: string, hours: number) => ({ id, kind, a, b, time: NOW - hours * H })
  const all = ['SAM', 'TUGBOAT', 'PIER-LOADER', 'CREW-ROSTERS', 'HELPER']
  const flows = [m('1', 1, 'SAM', 'TUGBOAT', 0), m('2', 3, 'TUGBOAT', 'SAM', 3), m('3', 2, 'TUGBOAT', 'PIER-LOADER', 23)]
  const e = Object.fromEntries(S.mapEdges(all, flows, [{ bot: 'HELPER', title: 'Ok?', at: NOW - 30 * H }], NOW).map((x: any) => [x.key, x]))
  assert.ok(Math.abs(e['SAM|TUGBOAT'].w - (1 + Math.exp(-1))) < 1e-9)
  assert.ok(Math.abs(e['PIER-LOADER|TUGBOAT'].w - Math.exp(-23 / 3)) < 1e-12)
  assert.equal(e['HELPER|ME'].w, 0)
  assert.deepEqual(Object.keys(e).sort(), ['HELPER|ME', 'PIER-LOADER|TUGBOAT', 'SAM|TUGBOAT'])
})

test('0.8.0: one worker linked to several items counts as one worker; chats count by bot; each item says it shares the worker', () => {
  const link = { id: 'd9', state: 'working', startedAt: NOW - H }
  const s = S.deriveState(snap({
    items: [1, 2, 3, 4].map(n => item('DEV', n, 'in_progress', 'Part ' + n, { links: [link] })).concat([item('QA', 7, 'in_progress', 'Test build')]),
    workers: [worker('DEV', 1, 'In progress', NOW - H, null, 'd9')]
  }), NOW, ['QA', 'HELPER'])
  // The list still has the items with running work; the count says what runs.
  assert.equal(s.tasks.filter((t: any) => t.axes.includes('running') && t.bot === 'DEV').length, 4)
  assert.equal(s.runningNow.workers, 1)
  assert.equal(s.runningNow.chats, 2)
  assert.deepEqual(s.runningNow.chatBots, ['HELPER', 'QA'])
  for (const n of [1, 2, 3, 4]) assert.equal(s.tasks.find((t: any) => t.title === 'Part ' + n).shared, 3)
  assert.equal(s.tasks.find((t: any) => t.title === 'Test build').shared, 0)
  // A second worker on one of them is a second worker, and that item no longer counts it twice.
  const s2 = S.deriveState(snap({
    items: [item('DEV', 1, 'in_progress', 'Part 1', { links: [link, { id: 'd10', state: 'working', startedAt: NOW - H }] }), item('DEV', 2, 'in_progress', 'Part 2', { links: [link] })],
    workers: []
  }), NOW, [])
  assert.equal(s2.runningNow.workers, 2)
  assert.equal(s2.runningNow.chats, 0)
  assert.equal(s2.tasks.find((t: any) => t.title === 'Part 2').shared, 1)
})

// 0.8.3: the saved map is fitted here (shared by the panel and the worker, which now stores it: a
// panel's message to Orca has a 64 KiB budget, a stored value 256 KiB).
test('0.8.3 forSaving: no chat tokens or live state, where it came from, and under SAVE_MAX however long the messages', () => {
  const body = 'x'.repeat(3000)
  const big = { bots, places: {}, at: NOW, source: { name: 'this Orca' }, live: { mode: 'files' }, lastError: '', busy: ['DEV'], home: { DEV: 'tok' },
    chats: { DEV: [['tok-c', 'Home', true, 3]] }, workers: [], unlinked: [],
    items: [item('DEV', 1, 'in_progress', 'Fix login', { events: Array.from({ length: 50 }, (_, i) => ({ at: NOW - i, kind: 'note', text: 'e'.repeat(200) })) })],
    flows: Array.from({ length: 200 }, (_, i) => ({ id: 'f' + i, a: 'DEV', b: 'QA', kind: 2, time: NOW - i * 60000, title: 't' + i, body })) }
  const v = S.forSaving(big, NOW)
  assert.ok(S.byteLength(v) <= S.SAVE_MAX, 'fits: ' + S.byteLength(v))
  assert.equal(v.flows.length, 200, 'every message of the day kept')
  assert.ok(v.flows[0].body.length <= 401)
  assert.deepEqual([v.source, v.live, v.lastError, v.busy], [undefined, undefined, undefined, undefined])
  assert.deepEqual(v.home, {})
  assert.equal(v.items[0][5], null)
  assert.equal(v.chats.DEV[0][0], null)
  assert.deepEqual([v.savedSource, v.savedAt, v.v], ['this Orca', NOW, 6])
  const small = S.forSaving({ ...big, flows: big.flows.slice(0, 3).map((f: any) => ({ ...f, body: 'hi' })) }, NOW)
  assert.equal(small.flows[0].body, 'hi', 'a small map keeps its bodies')
  // 0.9.4: a realistic snapshot of a busy computer (many 24 h flows, long ask bodies, heavy item context/links,
  // closed items, many chats/workers, busyChats/inbox) shrinks progressively under SAVE_MAX so it saves.
  const busyDesk = {
    ...big,
    busyChats: { DEV: ['c1', 'c2'] },
    inbox: { rows: 1500, limit: 2000, reads: 1, ms: 120, oldest: NOW - 7 * 86400000, from: NOW - 7 * 86400000, cut: false },
    panes: Array.from({ length: 40 }, (_, i) => ['DEV', 'pane-' + i, false, 'Pane ' + i]),
    chats: { DEV: Array.from({ length: 16 }, (_, i) => ['tok-' + i, 'Chat ' + i + ' ' + 'z'.repeat(60), i === 0, NOW - i]) },
    asks: Array.from({ length: 40 }, (_, i) => ({ id: 'a' + i, from: 'DEV', to: 'QA', title: 'Ask ' + i, body: 'q'.repeat(3500), at: NOW - i * 1000 })),
    items: [
      ...Array.from({ length: 30 }, (_, i) => item('DEV', i + 1, 'needs_you', 'Open ' + i, {
        context: 'c'.repeat(3500),
        request: { id: 'r' + i, replies: [{ id: 'rp' + i, body: 'r'.repeat(1000) }] },
        links: [{ id: 'd' + i, state: 'working', startedAt: NOW - i * 1000 }],
        events: Array.from({ length: 20 }, (_, j) => ({ at: NOW - j, kind: 'note', text: 'e'.repeat(150) }))
      })),
      ...Array.from({ length: 40 }, (_, i) => item('QA', 100 + i, 'done', 'Closed ' + i, { closedAt: NOW - i * 1000 }))
    ],
    workers: Array.from({ length: 120 }, (_, i) => ['DEV', i, 'Worker ' + i, i < 2 ? 'In progress' : 'Completed', NOW - i * 1000, '', i < 2 ? null : NOW - i * 500, 'ended', 'w' + i]),
    flows: Array.from({ length: 4000 }, (_, i) => ({ id: 'g' + i, a: i % 2 ? 'DEV' : 'SAM', b: i % 3 ? 'QA' : 'HELPER', kind: 2, time: NOW - i * 1000, title: 'y'.repeat(80), body: 'b'.repeat(300) }))
  }
  const fitted = S.forSaving(busyDesk, NOW)
  assert.ok(fitted, 'the snapshot of a busy computer fits under SAVE_MAX instead of returning null')
  assert.ok(S.byteLength(fitted) <= S.SAVE_MAX, 'fitted size <= SAVE_MAX: ' + S.byteLength(fitted))
  assert.equal(fitted.busyChats, undefined, 'live-only busyChats dropped')
  assert.equal(fitted.inbox, undefined, 'inbox stats dropped')
  assert.ok(fitted.items.every((i: any) => i[2] !== 'done' && i[2] !== 'canceled'), 'closed items dropped when tight')
  assert.ok(fitted.flows.length > 0 && fitted.flows.length <= 500, '24 h flows capped while keeping edges: ' + fitted.flows.length)
  assert.ok(fitted.workers.some((w: any) => w[3] === 'In progress'), 'active workers kept')
  // Truly unshrinkable payload still returns null rather than failing a storage write.
  const impossible = { ...big, places: { HUGE: 'x'.repeat(S.SAVE_MAX + 1000) } }
  assert.equal(S.forSaving(impossible, NOW), null)
})

test('0.8.4: Usage by bot: rows under a bot\'s id, name and older names are one row, added up; no bot stays apart', () => {
  const row = (bot: any, n: number, w = 0) => ({ bot, today: [n, 1, 2, 3], week: [n, 1, 2, 3], chat: n, worker: w,
    models: { 'claude-opus-5-5': { today: [n, 1, 2, 3], week: [n, 1, 2, 3] } } })
  const out = S.usageAgents([row('HARBOR-SKIPPER', 10), row('HARBOR-PIER-WEIGHER', 7), row('HARBOR-LEAD', 5, 4), row('m', 1), row(null, 2)], metaOf([{ id: 'm', name: 'HARBOR-LEAD' }, { id: 'p', name: 'HARBOR-PIER-WEIGHER' }]))
  assert.deepEqual(out.map((a: any) => a.bot), ['m', 'p', null])
  const c = out[0]
  assert.deepEqual([c.today, c.week, c.chat, c.worker], [[16, 3, 6, 9], [16, 3, 6, 9], 16, 4])
  assert.deepEqual(c.models['claude-opus-5-5'], { today: [16, 3, 6, 9], week: [16, 3, 6, 9] })
  assert.deepEqual(S.usageAgents(undefined), [])
})

// 0.8.5: the monthly API credit's words and fill (the Usage limit bar).
test('0.8.6: creditView: "$0.07 / $50.00 est.", expires Jan 1 00:00, fill by used, Low and Out by what is left', () => {
  const prevTz = S.timeZone()
  S.setTimeZone('UTC')
  try {
    const c = { used: 0.068, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1) }
    const v = S.creditView(c)
    assert.equal(v.name + '  ' + v.amount + '  ' + v.reset, 'API credit · Monthly  $0.07 / $50.00 est.  expires Jan 1 00:00')
    assert.equal(v.cls, ''); assert.equal(v.word, ''); assert.equal(v.left, 100)
    assert.ok(v.fill > 0 && v.fill < 0.2, String(v.fill))
    assert.match(v.tip, /estimate at list price/); assert.match(v.tip, /since Dec 1 00:00 UTC/); assert.match(v.tip, /Expires Jan 1 00:00 UTC/); assert.match(v.tip, /does not carry over/)
    assert.deepEqual([S.creditView({ ...c, used: 12.5 }).fill, S.creditView({ ...c, used: 12.5 }).left, S.creditView({ ...c, used: 12.5 }).amount], [25, 75, '$12.50 / $50.00 est.'])
    const low = S.creditView({ ...c, used: 41.25 }), out = S.creditView({ ...c, used: 48.25 }), over = S.creditView({ ...c, used: 230 })
    assert.deepEqual([low.cls, low.word, low.left], ['low', 'Low', 18])
    assert.deepEqual([out.cls, out.word, out.amount], ['out', 'Out', '$48.25 / $50.00 est.'])
    assert.deepEqual([over.fill, over.left, over.cls, over.amount], [100, 0, 'out', '$230 / $50.00 est.'])
    assert.equal(S.creditView({ ...c, used: 0 }).amount, '$0.00 / $50.00 est.')
    for (const bad of [null, undefined, {}, { used: NaN, limit: 50 }, { used: 1, limit: 0 }]) assert.equal(S.creditView(bad), null)
  } finally { S.setTimeZone(prevTz) }
})

// ---- 0.8.9 ----
test('0.8.9: activeWorkTasks caps at 5 open actionable items and workTrace derives ordered bots, step numbers and edges', () => {
  const mk = (bot: string, n: number, status: string, title: string, extra: any = {}) => [bot, n, status, title, status === 'needs_you' ? 'Pick?' : '', null, extra]
  const s = S.deriveState(snap({
    bots: ['SAM', 'HELPER', 'BERTH-GIFT-CARDS', 'PIER-WEIGHER', 'TUGBOAT', 'LAPTOP'],
    items: [
      mk('BERTH-GIFT-CARDS', 10, 'waiting', '상품권 PR 리뷰', {
        uid: 'u10', waitAt: NOW - 3 * H, note: 'Waiting on HARBOR-PIER-WEIGHER',
        events: [
          { at: NOW - 5 * H, kind: 'handoff', actor: 'SAM', to: 'BERTH-GIFT-CARDS', text: '시작' },
          { at: NOW - 4 * H, kind: 'question', actor: 'BERTH-GIFT-CARDS', to: 'PIER-WEIGHER', text: '리뷰 요청' }
        ]
      }),
      mk('TUGBOAT', 11, 'needs_you', 'Release check', { uid: 'u11', updatedAt: NOW - H }),
      mk('HELPER', 12, 'waiting', 'Blocked build', { uid: 'u12', waitAt: NOW - H, note: 'blocked by cert' }),
      mk('SAM', 13, 'in_progress', 'Running job', { uid: 'u13', updatedAt: NOW - 60000 }),
      mk('TUGBOAT', 14, 'waiting', 'Waiting item 4', { uid: 'u14', waitAt: NOW - 2 * H, note: 'later' }),
      mk('HELPER', 15, 'waiting', 'Waiting item 5', { uid: 'u15', waitAt: NOW - 3 * H, note: 'later' }),
      mk('HELPER', 16, 'planned', 'Planned item excluded', { uid: 'u16' }),
      mk('HELPER', 17, 'done', 'Closed item excluded', { uid: 'u17', closedAt: NOW - H })
    ],
    workers: [worker('SAM', 13, 'In progress', NOW - 60000, null, 'w13')],
    remoteBots: { LAPTOP: { where: 'Laptop', lastSeen: NOW - 2 * H } }
  }), NOW, new Set())
  const strip = S.activeWorkTasks(s.tasks, 5)
  assert.equal(strip.length, 5, 'capped at 5 chips')
  assert.ok(!strip.some((t: any) => ['planned', 'done'].includes(t.state)), 'excludes planned and closed')
  const gift = s.tasks.find((t: any) => t.number === 10)
  const tr = S.workTrace(gift, ['SAM', 'HELPER', 'BERTH-GIFT-CARDS', 'PIER-WEIGHER', 'TUGBOAT'])
  assert.deepEqual(tr.bots, ['SAM', 'BERTH-GIFT-CARDS', 'PIER-WEIGHER'])
  assert.deepEqual(tr.steps, { SAM: 1, 'BERTH-GIFT-CARDS': 2, 'PIER-WEIGHER': 3 })
  assert.deepEqual(tr.edges, ['BERTH-GIFT-CARDS|SAM', 'BERTH-GIFT-CARDS|PIER-WEIGHER'])
  const dec = s.tasks.find((t: any) => t.number === 11)
  const trDec = S.workTrace(dec, ['SAM', 'TUGBOAT'])
  assert.deepEqual(trDec.bots, ['TUGBOAT', 'ME'])
  assert.deepEqual(trDec.steps, { TUGBOAT: 1 }, 'Owner stays un-dimmed without a step badge')
  assert.deepEqual(trDec.edges, ['ME|TUGBOAT'])
  // A bot on another computer carries when it was last seen.
  assert.deepEqual(s.byBot.LAPTOP.remote, { where: 'Laptop', lastSeen: NOW - 2 * H })
  assert.equal(S.STRINGS.runWorker, '1 Worker')
  assert.equal(S.STRINGS.runWorkers, '{n} Workers')
})

test('0.9.1: mapEdges includes Owner -> bot prompt lines (kind 4) weighted by count and ignores stale/inferred/unknown prompts', () => {
  const bots = ['SAM', 'HELPER', 'TUGBOAT']
  const flows = [
    { id: 'p1', a: 'ME', b: 'HELPER', time: NOW - 10 * 60000, title: 'Paint the boat shed', kind: 4 },
    { id: 'p2', a: 'ME', b: 'HELPER', time: NOW - 30 * 60000, title: 'Add a lantern too', kind: 4 },
    { id: 'p3', a: 'ME', b: 'SAM', time: NOW - 20 * 60000, title: 'Check the tide table', kind: 4 },
    { id: 'p-old', a: 'ME', b: 'TUGBOAT', time: NOW - 26 * H, title: 'Too old', kind: 4 },
    { id: 'p-unknown', a: 'ME', b: 'NO-SUCH-BOT', time: NOW - 5 * 60000, title: 'Unknown bot', kind: 4 }
  ]
  const edges = S.mapEdges(bots, flows, [{ bot: 'HELPER', title: 'Approve the ferry page?', at: NOW - 5 * 60000 }], NOW)
  const byKey = Object.fromEntries(edges.map((e: any) => [e.key, e]))
  assert.deepEqual(Object.keys(byKey).sort(), ['HELPER|ME', 'ME|SAM'])
  assert.equal(byKey['HELPER|ME'].count, 3, '2 prompts + 1 decision on HELPER|ME')
  assert.ok(byKey['HELPER|ME'].w > byKey['ME|SAM'].w, '2 prompts weigh more than 1 prompt')
  assert.equal(byKey['ME|SAM'].events[0].a, 'ME')
  assert.equal(byKey['ME|SAM'].events[0].b, 'SAM')
  assert.equal(byKey['ME|SAM'].events[0].kind, 4)
})

test('0.9.1: a worker linked to items of two bots counts only for its starter, while still showing in the other item detail as foreign', () => {
  const link = { id: 'ctx-12', state: 'working', startedAt: NOW - 10 * 60000 }
  const s = S.deriveState(snap({
    bots: ['SAM', 'HELPER'],
    items: [
      item('SAM', 13, 'in_progress', 'Follow the ferry page', { links: [link] }),
      item('HELPER', 12, 'in_progress', 'Build the ferry page', { links: [link] })
    ],
    workers: [worker('HELPER', 12, 'In progress', NOW - 10 * 60000, null, 'ctx-12')]
  }), NOW, new Set())
  // Only HELPER is running; Manager (SAM) is NOT running and gets no worker count or glow.
  assert.deepEqual(s.byBot.HELPER.active, { chat: false, workers: 1 })
  assert.equal(s.byBot.SAM.active, null, 'Manager does not count HELPER worker as its own running work')
  assert.deepEqual(s.workRunningBots, ['HELPER'])
  assert.deepEqual(s.activeBots, ['HELPER'])
  assert.equal(s.runningNow.workers, 1)
  const opsTask = s.tasks.find((t: any) => t.bot === 'HELPER' && t.number === 12)
  const mgrTask = s.tasks.find((t: any) => t.bot === 'SAM' && t.number === 13)
  assert.equal(opsTask.state, 'running')
  assert.equal(opsTask.running, 1)
  assert.equal(opsTask.shared, 0, 'not marked shared when the other link is another bot item')
  assert.equal(mgrTask.state, 'open', 'Manager item stays in progress (open), not running')
  assert.equal(mgrTask.running, 0)
  assert.equal(mgrTask.runs.length, 1, 'foreign worker still listed inside item detail')
  assert.equal(mgrTask.runs[0].owner, 'HELPER')
  assert.equal(mgrTask.runs[0].foreign, true)
  // Fallback: when no starter worker row is known, fall back to the item link.
  const sFallback = S.deriveState(snap({
    bots: ['SAM', 'HELPER'],
    items: [item('SAM', 13, 'in_progress', 'Follow the ferry page', { links: [link] })],
    workers: []
  }), NOW, new Set())
  const fbTask = sFallback.tasks.find((t: any) => t.bot === 'SAM' && t.number === 13)
  assert.equal(fbTask.state, 'running')
  assert.equal(fbTask.runs[0].owner, 'SAM')
  assert.equal(fbTask.runs[0].foreign, false)
})

test('0.9.9 resolveWorker: closed items, later siblings, cancelled items, open items and existing chains', () => {
  const st = (m: Record<string, string>) => (id: string) => m[id] || ''
  // 1. Closed (done) + later completed sibling -> Handed on
  assert.equal(S.resolveWorker('w1', 'Failed', {
    start: NOW - 4 * H, end: NOW - 3.5 * H, itemStatus: 'done',
    siblings: [{ id: 'w1', status: 'Failed', start: NOW - 4 * H, end: NOW - 3.5 * H }, { id: 'w2', status: 'Completed', start: NOW - 3 * H, end: NOW - 2 * H }]
  }).status, 'Handed on')
  // 2. Closed (done) + no later worker -> Resolved (Failed, Abandoned, Unconfirmed)
  assert.equal(S.resolveWorker('w1', 'Failed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'done', siblings: [] }).status, 'Resolved')
  assert.equal(S.resolveWorker('w1', 'Abandoned', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'done', siblings: [] }).status, 'Resolved')
  assert.equal(S.resolveWorker('w1', 'Unconfirmed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'done', siblings: [] }).status, 'Resolved')
  // 3. Cancelled item (both US and UK spellings) -> Resolved; with later Completed -> Handed on
  assert.equal(S.resolveWorker('w1', 'Failed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'canceled', siblings: [] }).status, 'Resolved')
  assert.equal(S.resolveWorker('w1', 'Failed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'cancelled', siblings: [] }).status, 'Resolved')
  assert.equal(S.resolveWorker('w1', 'Failed', {
    start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'canceled',
    siblings: [{ id: 'w2', status: 'Completed', start: NOW - 2 * H, end: NOW - H }]
  }).status, 'Handed on')
  // 4. Open item + no later worker -> stays Failed / Abandoned / Unconfirmed
  assert.equal(S.resolveWorker('w1', 'Failed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'in_progress', siblings: [] }).status, 'Failed')
  assert.equal(S.resolveWorker('w1', 'Abandoned', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'waiting', siblings: [] }).status, 'Abandoned')
  assert.equal(S.resolveWorker('w1', 'Unconfirmed', { start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'needs_you', siblings: [] }).status, 'Unconfirmed')
  // Earlier completed sibling (or sibling that finished before this worker failed) does NOT clear failure on an open item.
  assert.equal(S.resolveWorker('w2', 'Failed', {
    start: NOW - 2 * H, end: NOW - H, itemStatus: 'in_progress',
    siblings: [{ id: 'w1', status: 'Completed', start: NOW - 5 * H, end: NOW - 4 * H }]
  }).status, 'Failed')
  assert.equal(S.resolveWorker('long', 'Failed', {
    start: NOW - 40 * H, end: NOW - 0.1 * H, itemStatus: 'in_progress',
    siblings: [{ id: 'old', status: 'Completed', start: NOW - 30 * H, end: NOW - 26 * H }]
  }).status, 'Failed')
  // 5. Open item + later worker in progress or completed -> Handed on (without chain)
  assert.equal(S.resolveWorker('w1', 'Failed', {
    start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'in_progress',
    siblings: [{ id: 'w2', status: 'In progress', start: NOW - H }]
  }).status, 'Handed on')
  assert.equal(S.resolveWorker('w1', 'Failed', {
    start: NOW - 4 * H, end: NOW - 3 * H, itemStatus: 'in_progress',
    siblings: [{ id: 'w2', status: 'Completed', start: NOW - 2 * H, end: NOW - H }]
  }).status, 'Handed on')
  // 6. Existing chain behavior preserved: chain end decides on open item; cycle stops; closed item resolves dead-end chain.
  const next = new Map([['a', 'b'], ['b', 'c']])
  assert.equal(S.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'Completed' }), itemStatus: 'waiting' }).status, 'Handed on')
  assert.equal(S.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'In progress' }), itemStatus: 'waiting' }).status, 'Handed on')
  assert.equal(S.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'Failed' }), itemStatus: 'waiting' }).status, 'Failed')
  assert.equal(S.resolveWorker('a', 'Failed', { next, statusOf: st({ c: 'Failed' }), itemStatus: 'done' }).status, 'Resolved')
  assert.equal(S.resolveWorker('x', 'Failed', { next: new Map([['x', 'y'], ['y', 'x']]), statusOf: st({}), itemStatus: 'in_progress' }).status, 'Failed')
  // The wording of the summary.
  assert.equal(S.resolvedSummary([{ status: 'Resolved', rawStatus: 'Failed', number: 11, itemStatus: 'done' }]), '1 worker failed, resolved (item #11 Done)')
  assert.equal(S.resolvedSummary([{ status: 'Resolved', rawStatus: 'Failed', number: 12, itemStatus: 'canceled' }]), '1 worker failed, resolved (item #12 Canceled)')
  assert.equal(S.resolvedSummary([{ status: 'Handed on', rawStatus: 'Failed', number: 11, itemStatus: 'done' }]), '1 worker failed, handed on (item #11 Done)')
  assert.equal(S.resolvedSummary([{ status: 'Resolved', rawStatus: 'Abandoned', number: 12, itemStatus: 'done' }]), '1 worker abandoned, resolved (item #12 Done)')
})

test('0.9.9 deriveState: GIFT #11, closed/cancelled/open/live item transitions all agree through ONE resolver', () => {
  const giftBots = ['SAM', 'BERTH-GIFT-CARDS', 'BOAT-REPAIRS']
  // A Done item with one failed worker and two later completed ones (no chain).
  const s11 = S.deriveState({
    bots: giftBots, flows: [], unlinked: [],
    items: [item('BERTH-GIFT-CARDS', 11, 'done', '작은 배에 등불 달기', {
      closedAt: NOW - 30 * 60000,
      links: [
        { id: 'ctx_000000000004', startedAt: NOW - 4 * H, settledAt: NOW - 3.5 * H, state: 'failed', report: 'OpenCode failed: rate limit' },
        { id: 'ctx_000000000001', startedAt: NOW - 3 * H, settledAt: NOW - 2 * H, state: 'completed', report: 'Hung the first lanterns' },
        { id: 'ctx_000000000003', startedAt: NOW - 1.5 * H, settledAt: NOW - H, state: 'completed', report: 'Hung the other lanterns' }
      ]
    })],
    workers: [
      ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Failed', NOW - 4 * H, 'OpenCode failed: rate limit', NOW - 3.5 * H, 'ended', 'ctx_000000000004'],
      ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Completed', NOW - 3 * H, 'Hung the first lanterns', NOW - 2 * H, 'ended', 'ctx_000000000001'],
      ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Completed', NOW - 1.5 * H, 'Hung the other lanterns', NOW - H, 'ended', 'ctx_000000000003']
    ]
  }, NOW)
  assert.equal(s11.attention.length, 0)
  assert.equal(s11.byBot['BERTH-GIFT-CARDS'].counts.attention, 0)
  assert.notEqual(s11.byBot['BERTH-GIFT-CARDS'].state, 'attention')
  assert.equal(s11.taskCounts.attention, 0)
  assert.equal(s11.resolved.length, 1)
  assert.equal(s11.resolved[0].status, 'Handed on')
  assert.equal(s11.resolved[0].report, 'OpenCode failed: rate limit')
  assert.equal(s11.completed.length, 2)
  const t11 = s11.tasks.find((t: any) => t.number === 11)
  assert.equal(t11.failed, 0)
  assert.equal(t11.done, 2)
  assert.equal(t11.axes.includes('attention'), false)
  assert.equal(t11.resolved.length, 1)
  assert.ok(t11.events.some((e: any) => e.kind === 'Handed on' && e.text === 'OpenCode failed: rate limit'))
  assert.equal(t11.events.some((e: any) => e.kind === 'Failed'), false)

  // Closed Done + no later worker -> Resolved, no ✕, history keeps original failure report title.
  const sDoneSolo = S.deriveState({
    bots: giftBots, flows: [], unlinked: [],
    items: [item('BERTH-GIFT-CARDS', 11, 'done', '작은 배에 등불 달기', {
      closedAt: NOW - 30 * 60000,
      links: [{ id: 'ctx_000000000004', startedAt: NOW - 4 * H, settledAt: NOW - 3.5 * H, state: 'failed', report: 'OpenCode failed: timeout' }]
    })],
    workers: [['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Failed', NOW - 4 * H, 'OpenCode failed: timeout', NOW - 3.5 * H, 'ended', 'ctx_000000000004']]
  }, NOW)
  assert.equal(sDoneSolo.attention.length, 0)
  assert.equal(sDoneSolo.resolved.length, 1)
  assert.equal(sDoneSolo.resolved[0].status, 'Resolved')
  assert.equal(S.resolvedSummary(sDoneSolo.resolved), '1 worker failed, resolved (item #11 Done)')
  assert.equal(sDoneSolo.resolved[0].report, 'OpenCode failed: timeout')
  const tSolo = sDoneSolo.tasks[0]
  assert.equal(tSolo.failed, 0)
  assert.ok(tSolo.events.some((e: any) => e.kind === 'Resolved' && e.text === 'OpenCode failed: timeout'))
  assert.equal(S.phrase({ kind: 'Resolved', n: 1 }), 'Worker failed, resolved')

  // Cancelled item -> Resolved, no ✕.
  const sCanceled = S.deriveState({
    bots: giftBots, flows: [], unlinked: [],
    items: [item('BOAT-REPAIRS', 15, 'canceled', 'Drop legacy flag', {
      closedAt: NOW - 20 * 60000,
      links: [{ id: 'd_can', startedAt: NOW - 2 * H, settledAt: NOW - H, state: 'failed', report: 'Branch conflict' }]
    })],
    workers: [['BOAT-REPAIRS', 15, 'Drop legacy flag', 'Failed', NOW - 2 * H, 'Branch conflict', NOW - H, 'ended', 'd_can']]
  }, NOW)
  assert.equal(sCanceled.attention.length, 0)
  assert.equal(sCanceled.resolved[0].status, 'Resolved')
  assert.equal(S.resolvedSummary(sCanceled.resolved), '1 worker failed, resolved (item #15 Canceled)')

  // Live transition: open item (✕ 1) -> item becomes Done live -> ✕ disappears immediately.
  const openSnap = {
    bots: giftBots, flows: [], unlinked: [],
    items: [item('BERTH-GIFT-CARDS', 11, 'in_progress', '작은 배에 등불 달기', {
      links: [{ id: 'ctx_000000000004', startedAt: NOW - 4 * H, settledAt: NOW - 3.5 * H, state: 'failed', report: 'OpenCode failed: 429' }]
    })],
    workers: [['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Failed', NOW - 4 * H, 'OpenCode failed: 429', NOW - 3.5 * H, 'ended', 'ctx_000000000004']]
  }
  const sBefore = S.deriveState(openSnap, NOW)
  assert.equal(sBefore.attention.length, 1)
  assert.equal(sBefore.byBot['BERTH-GIFT-CARDS'].counts.attention, 1)
  assert.equal(sBefore.tasks[0].failed, 1)
  const closedSnap = {
    ...openSnap,
    items: [item('BERTH-GIFT-CARDS', 11, 'done', '작은 배에 등불 달기', {
      closedAt: NOW - 1000,
      links: [{ id: 'ctx_000000000004', startedAt: NOW - 4 * H, settledAt: NOW - 3.5 * H, state: 'failed', report: 'OpenCode failed: 429' }]
    })]
  }
  const sAfter = S.deriveState(closedSnap, NOW)
  assert.equal(sAfter.attention.length, 0)
  assert.equal(sAfter.byBot['BERTH-GIFT-CARDS'].counts.attention, 0)
  assert.equal(sAfter.tasks[0].failed, 0)
  assert.equal(sAfter.resolved[0].status, 'Resolved')
  assert.equal(sAfter.resolved[0].report, 'OpenCode failed: 429')
})

test('multi-project state: managers, projects, workingCount, decisionCount, tasks, non-colliding HELPER bots, waitChip and v6 forSaving', () => {
  const meta = {
    'id-lead': { id: 'id-lead', name: 'LEAD', display: 'LEAD', project: 'shared', group: 'shared', place: 'hub', role: 'manager', side: 'left', icon: 'shield', order: 1 },
    'id-helper': { id: 'id-helper', name: 'HELPER', display: 'HELPER', project: 'shared', group: 'shared', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', order: 2 },
    'id-hmgr': { id: 'id-hmgr', name: 'HARBOR-LEAD', aliases: ['HARBOR-SKIPPER'], display: 'Manager', project: 'harbor', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', order: 1 },
    'id-hhelp': { id: 'id-hhelp', name: 'HARBOR-HELPER', display: 'Ops', project: 'harbor', group: 'coordination', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', order: 2 },
    'id-gift': { id: 'id-gift', name: 'HARBOR-BERTH-GIFT-CARDS', display: 'Gift Cards', project: 'harbor', group: 'docks', place: 'docks', role: 'member', side: null, icon: 'flag', order: 1 },
    'id-mmgr': { id: 'id-mmgr', name: 'MEADOW-LEAD', display: 'Manager', project: 'meadow', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', order: 1 },
    'id-mhelp': { id: 'id-mhelp', name: 'MEADOW-HELPER', display: 'Ops', project: 'meadow', group: 'coordination', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', order: 2 },
    'id-lan': { id: 'id-lan', name: 'MEADOW-LANTERN', display: 'Lantern', project: 'meadow', group: 'seeds', place: 'seeds', role: 'member', side: null, icon: 'map', order: 1 }
  }
  const ids = Object.keys(meta)
  const multiSnap = {
    schema: 2, layout: VIEW,
    at: NOW,
    bots: ids,
    meta,
    places: Object.fromEntries(ids.map(k => [k, (meta as any)[k].place])),
    icons: Object.fromEntries(ids.map(k => [k, (meta as any)[k].icon])),
    flows: [],
    unlinked: [],
    items: [
      item('id-gift', 10, 'needs_you', 'Harbor decision', {}, 'Ship it?'),
      item('id-hhelp', 11, 'waiting', 'Wait on MEADOW-HELPER', { note: 'Waiting on MEADOW-HELPER for sync' }),
      item('id-helper', 12, 'waiting', 'Wait on HELPER', { note: 'Waiting on HELPER check' }),
      item('id-lan', 20, 'needs_you', 'Meadow decision', {}, 'Release Lantern?'),
      item('id-mhelp', 21, 'in_progress', 'Meadow ops task')
    ],
    workers: [
      worker('id-helper', 12, 'In progress', NOW - H, null, 'w-shared'),
      worker('id-gift', 10, 'In progress', NOW - H, null, 'w-harbor'),
      worker('id-mhelp', 21, 'In progress', NOW - H, null, 'w-meadow')
    ]
  }
  const s = S.deriveState(multiSnap, NOW, new Set(['id-mmgr']))
  // Managers per project and hubs
  assert.deepEqual(s.managers.shared, ['id-lead', 'id-helper'])
  assert.deepEqual(s.managers.harbor, ['id-hmgr', 'id-hhelp'])
  assert.deepEqual(s.managers.meadow, ['id-mmgr', 'id-mhelp'])
  assert.deepEqual(s.managers.hubs, { shared: 'id-lead', harbor: 'id-hmgr', meadow: 'id-mmgr' })

  // Per-project workingCount, decisionCount, tasks, groups (empty groups omitted)
  assert.equal(s.projects.shared.workingCount, 1)
  assert.equal(s.projects.shared.decisionCount, 0)
  assert.deepEqual(s.projects.shared.tasks.map((t: any) => t.bot), ['id-helper'])
  assert.deepEqual(s.projects.shared.groups, [])

  assert.equal(s.projects.harbor.workingCount, 1)
  assert.equal(s.projects.harbor.decisionCount, 1)
  assert.deepEqual(s.projects.harbor.tasks.map((t: any) => t.bot).sort(), ['id-gift', 'id-hhelp'])
  assert.deepEqual(s.projects.harbor.groups.map((g: any) => g.id), ['docks'])

  assert.equal(s.projects.meadow.workingCount, 2, 'MEADOW-LEAD busy chat + MEADOW-HELPER worker = 2 working')
  assert.equal(s.projects.meadow.decisionCount, 1)
  assert.deepEqual(s.projects.meadow.tasks.map((t: any) => t.bot).sort(), ['id-lan', 'id-mhelp'])
  assert.deepEqual(s.projects.meadow.groups.map((g: any) => g.id), ['seeds'])
  assert.equal(s.totalDecisions, 2)

  // waitChip longest-match: HARBOR-HELPER / MEADOW-HELPER / HELPER never collide
  assert.equal(S.waitChip('Waiting on MEADOW-HELPER for sync', null, null, meta).bot, 'id-mhelp')
  assert.equal(S.waitChip('Waiting on HARBOR-HELPER for sync', null, null, meta).bot, 'id-hhelp')
  assert.equal(S.waitChip('Waiting on HELPER for sync', null, null, meta).bot, 'id-helper')

  // usageAgents with meta keeps HELPER, HARBOR-HELPER, MEADOW-HELPER separate and merges legacy HARBOR-SKIPPER -> id-hmgr
  const ua = S.usageAgents([
    { bot: 'id-helper', today: [10, 0, 0, 0], week: [10, 0, 0, 0], chat: 10, worker: 0, models: {} },
    { bot: 'id-hhelp', today: [20, 0, 0, 0], week: [20, 0, 0, 0], chat: 20, worker: 0, models: {} },
    { bot: 'id-mhelp', today: [30, 0, 0, 0], week: [30, 0, 0, 0], chat: 30, worker: 0, models: {} },
    { bot: 'HARBOR-SKIPPER', today: [5, 0, 0, 0], week: [5, 0, 0, 0], chat: 5, worker: 0, models: {} },
    { bot: 'id-hmgr', today: [7, 0, 0, 0], week: [7, 0, 0, 0], chat: 7, worker: 0, models: {} }
  ], meta)
  assert.deepEqual(ua.map((r: any) => [r.bot, r.today[0]]), [
    ['id-helper', 10], ['id-hhelp', 20], ['id-mhelp', 30], ['id-hmgr', 12]
  ])

  // forSaving produces v: 6 under SAVE_MAX even with heavy flows across 30 bots
  const heavyFlows = Array.from({ length: 400 }, (_, i) => ({
    id: 'f' + i, a: ids[i % ids.length], b: ids[(i + 1) % ids.length], kind: 2, time: NOW - i * 60000,
    title: 'Flow ' + i, body: 'B'.repeat(1000)
  }))
  const saved = S.forSaving({ ...multiSnap, flows: heavyFlows, home: { 'id-helper': 'secret-tok' }, source: { name: 'this Orca' } }, NOW)
  assert.ok(saved, 'v6 snapshot fits under SAVE_MAX')
  assert.equal(saved.v, 6)
  assert.equal(saved.schema, 2)
  assert.ok(saved.meta['id-mhelp'], 'meta preserved in saved snapshot')
  assert.deepEqual(saved.home, {})
  assert.ok(S.byteLength(saved) <= S.SAVE_MAX)
})




test('one row per worker: a worker and its follow-up, which carry one end and report, are listed and counted once; two workers stay two', () => {
  const now = Date.now(), M = 60000
  const link = (id: string, end: number | null, report = '') => ({ id, startedAt: now - 90 * M, settledAt: end, state: end ? 'completed' : 'working', report })
  const it = (n: number, links: any[]) => ['b1', n, 'in_progress', 'Item ' + n, '', null, { uid: 'u' + n, links, events: [], createdAt: now, updatedAt: now }]
  const row = (n: number, id: string, start: number, end: number | null, sub = '', status = end ? 'Completed' : 'In progress') => ['b1', n, 'Item ' + n, status, start, sub, end, end ? 'ended' : '', id]
  const e = now - 5 * M
  const derive = (items: any[], workers: any[]) => S.deriveState({ bots: ['b1'], items, workers, flows: [] }, now)
  const ids = (l: any[]) => l.map(w => w.id).sort()
  // the link's first dispatch and its last one, in either order
  for (const turn of [false, true]) {
    const rows = [row(1, 'last', now - 10 * M, e, 'Done it'), row(1, 'first', now - 90 * M, e, 'Done it')]
    const s = derive([it(1, [link('first', e, 'Done it')])], turn ? rows.reverse() : rows)
    assert.deepEqual(ids(s.completed), ['first']); assert.equal(s.completed[0].start, now - 90 * M)
  }
  // no report: the link tells them apart from two workers
  assert.deepEqual(ids(derive([it(1, [link('first', e)])], [row(1, 'last', now - 9 * M, e), row(1, 'first', now - 90 * M, e)]).completed), ['first'])
  // two linked workers that ended at once, another end, another item, one that still runs, or no link and no report
  assert.deepEqual(ids(derive([it(1, [link('a', e, 'Same'), link('b', e, 'Same')])], [row(1, 'a', 1, e, 'Same'), row(1, 'b', 2, e, 'Same')]).completed), ['a', 'b'])
  assert.deepEqual(ids(derive([it(1, [link('a', e, 'Same')])], [row(1, 'a', 1, e, 'Same'), row(1, 'b', 2, e - 1, 'Same')]).completed), ['a', 'b'])
  assert.deepEqual(ids(derive([it(1, []), it(2, [])], [row(1, 'a', 1, e, 'Same'), row(2, 'b', 2, e, 'Same')]).completed), ['a', 'b'])
  assert.deepEqual(ids(derive([it(1, [])], [row(1, 'a', 1, e), row(1, 'b', 2, e)]).completed), ['a', 'b'])
  const s = derive([it(1, [link('first', e, 'Round 1')])], [row(1, 'last', now - M, null, 'Round 2'), row(1, 'first', now - 90 * M, e, 'Round 1')])
  assert.deepEqual([ids(s.active), ids(s.completed)], [['last'], ['first']])
  // what it was asked, only while the row says it
  assert.deepEqual([s.active[0].task, s.completed[0].task], ['Round 2', ''])
})

test('forSaving: more open items than fit are stored without their details, then fewer of them, and it says so; what waits for the owner stays whole, the newest first', () => {
  const long = 'ж'.repeat(200), snap = (rows: any[], more: any = {}) => ({ bots, places: {}, at: NOW, home: {}, chats: {}, flows: [], unlinked: [], workers: [], ...more, items: rows })
  const open_ = (n: number, status = 'in_progress', extra: any = {}) => { const i = item('DEV', n, status, 'Task ' + n + ' ' + long, { note: long + long, options: [], updatedAt: NOW - n * 1000, ...extra }); return i }
  const ask = (n: number) => { const i = open_(n, 'needs_you', { options: [{ prompt: 'Which one?', options: ['Yes', 'No'], recommended: null }] }); i[4] = 'Which one? ' + n; return i }
  const rows = [...Array.from({ length: 900 }, (_, i) => open_(i + 1, i % 3 ? 'in_progress' : 'planned')), ...Array.from({ length: 20 }, (_, i) => ask(2000 + i))]
  const v = S.forSaving(snap(rows, { workers: [['DEV', 898, 'W', 'In progress', NOW, '', null, '', 'w1'], ['DEV', 897, 'Old', 'Completed', NOW, '', NOW, '', 'w2'], ['QA', 7, 'Other', 'In progress', NOW, '', null, '', 'w3']] }), NOW)
  assert.ok(v); assert.ok(S.byteLength(v) <= S.SAVE_MAX); const of = (status: string) => v.items.filter((i: any) => i[2] === status), kept = v.items.length
  assert.equal(of('needs_you').length, 20); for (const i of of('needs_you')) { assert.equal(i[4], 'Which one? ' + i[1]); assert.deepEqual(i[6].options, [{ prompt: 'Which one?', options: ['Yes', 'No'], recommended: null }]); assert.equal(i[6].uid, rows.find(r => r[1] === i[1])![6].uid) }
  assert.deepEqual(v.part.tasks, [kept, 920]); assert.ok(kept > 100 && kept < 920, String(kept)); assert.ok(v.items.some((i: any) => i[1] === 898), 'one a worker is busy with')
  const nums = of('in_progress').map((i: any) => i[1]).filter((n: number) => n !== 898), none = rows.filter(r => r[2] === 'in_progress' && r[1] < 898 && !nums.includes(r[1])); assert.ok(none.length === 0 || Math.min(...none.map(r => r[1])) > Math.max(...nums), 'the newest stay')
  assert.ok(none.length); assert.deepEqual(of('planned').map((i: any) => i[1]), [898], 'planned ones go first'); assert.deepEqual(v.workers.map((w: any) => w[8]).includes('w1'), true)
  for (const w of v.workers) assert.ok(w[0] === 'QA' || v.items.some((i: any) => i[1] === w[1]), 'no worker without its item')
  // Decisions alone are too many: as many as fit, the newest, each whole. Nothing fits: nothing is saved.
  const d = S.forSaving(snap(Array.from({ length: 1500 }, (_, i) => ask(i + 1))), NOW), got = d.items.map((i: any) => i[1]); assert.ok(S.byteLength(d) <= S.SAVE_MAX); assert.equal(Math.max(...got), got.length); assert.deepEqual(d.part.tasks, [got.length, 1500]); assert.ok(d.items.every((i: any) => i[4] && i[6].options.length))
  assert.equal(S.forSaving(snap(rows, { places: { HUGE: 'x'.repeat(S.SAVE_MAX) } }), NOW), null)
  // One that fits is as it was, and says nothing of parts.
  const few = S.forSaving(snap(rows.slice(0, 10)), NOW); assert.equal(few.items.length, 10); assert.equal(few.part, undefined)
})

test('usageAgents: merges byAgent alongside models when two rows belong to a renamed bot (#12)', () => {
  const meta = { 'id-1': { id: 'id-1', name: 'Harbor', aliases: ['OldHarbor'] } }
  const merged = S.usageAgents([
    { bot: 'id-1', today: [100, 0, 0, 0], week: [100, 0, 0, 0], chat: 100, worker: 0, models: { 'claude-opus-5-6': { today: [100, 0, 0, 0], week: [100, 0, 0, 0] } }, byAgent: { claude: { today: [100, 0, 0, 0], week: [100, 0, 0, 0] } } },
    { bot: 'OldHarbor', today: [300, 0, 0, 0], week: [300, 0, 0, 0], chat: 0, worker: 300, models: { 'gpt-6': { today: [300, 0, 0, 0], week: [300, 0, 0, 0] } }, byAgent: { codex: { today: [300, 0, 0, 0], week: [300, 0, 0, 0] } } }
  ], meta)
  assert.equal(merged.length, 1)
  assert.equal(merged[0].bot, 'id-1')
  assert.deepEqual(merged[0].today, [400, 0, 0, 0])
  assert.deepEqual(merged[0].byAgent.claude.today, [100, 0, 0, 0])
  assert.deepEqual(merged[0].byAgent.codex.today, [300, 0, 0, 0])
})
