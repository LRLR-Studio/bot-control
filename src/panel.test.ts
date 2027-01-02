// The panel (0.5.1; header, Ops once, decision asks and the saved view since 0.5.2) in a real browser. src/panel.html runs in headless Chrome against a stub Orca
// host and a fixed snapshot; nothing reaches Orca. Skipped where Chrome is not installed.
// Covers the Work tab (task rows, filters, expand, evidence in one press and back), the details
// column and the 340 px full switch, the Bots map and its lines, one state for card, summary and
// rows across full and live updates, motion off, and the layout at 340, 480 and 1200 px.
import { ART, metaIn, PICTURED } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execChrome, hasChrome, runLiveProbe, tempDir } from './chrome-helper.ts'
process.env.TZ = 'UTC' // every Chrome started here
// Fixed midday clock (also frozen inside each headless frame via stub.js) so trace decay
// (TRACE_TAU = 3 h) and day labels ("Today") never drift with Chrome startup or virtual time.
const H = 3600000, DAY = 24 * H, NOW = Date.parse('2026-12-16T12:00:00Z')
const bots = ['SAM', 'HELPER', 'BERTH-X', 'DEV-Y', 'PIER-WEIGHER', 'TUGBOAT', 'CREW-TRAINING', 'STORM-WATCHER', 'SAILING-PLANNER']
const groups = { SAM: 'coordination', HELPER: 'coordination', 'BERTH-X': 'docks', 'DEV-Y': 'docks', 'PIER-WEIGHER': 'cargo', TUGBOAT: 'cargo',
  'CREW-TRAINING': 'crew', 'STORM-WATCHER': 'lights', 'SAILING-PLANNER': 'cargo' }
const icons = { SAM: 'compass', HELPER: 'wrench', 'BERTH-X': 'flag', 'DEV-Y': 'code', 'PIER-WEIGHER': 'eye', TUGBOAT: 'flask',
  'CREW-TRAINING': 'calendar', 'STORM-WATCHER': 'hash', 'SAILING-PLANNER': 'rocket' }
let n = 0
const flow = (a: string, b: string, kind: number, hoursAgo: number, extra = {}) =>
  ({ id: 'm' + (++n), a, b, kind, time: NOW - hoursAgo * H, title: a + ' to ' + b + ' ' + n, waiting: false, inferred: false, answered: 0, ...extra })
const flows = [flow('BERTH-X', 'PIER-WEIGHER', 2, 1), flow('PIER-WEIGHER', 'BERTH-X', 3, 1.5), flow('SAM', 'DEV-Y', 2, 4),
  flow('TUGBOAT', 'SAM', 2, 8), flow('CREW-TRAINING', 'SAM', 2, 9), flow('SAM', 'HELPER', 2, 13), flow('STORM-WATCHER', 'BERTH-X', 2, 6),
  // As on a full map: the Coordinator and Cargo, and Crew and Docks, both talk.
  flow('SAILING-PLANNER', 'SAM', 2, 3), flow('CREW-TRAINING', 'BERTH-X', 2, 2)]
  .sort((p, q) => q.time - p.time)
const x = (o: any) => ({ links: [], events: [], ...o })
const items = [
  ['BERTH-X', 4, 'needs_you', 'Pick a flag name', '1. Which name?\n- alpha (recommended)\n- beta', 'tok-q',
    x({ uid: 'u4', createdAt: NOW - 3 * H, options: [{ prompt: 'Which name?', options: ['alpha', 'beta'], recommended: 0 }], chat: { name: 'Flags', home: false, closed: false } })],
  ['DEV-Y', 2, 'in_progress', 'Fix login', '', 'tok-d', x({ uid: 'u2', createdAt: NOW - 6 * H,
    links: [{ id: 'dfail', startedAt: NOW - 5 * H, settledAt: NOW - 0.5 * H, state: 'failed', report: 'Tests red' }],
    events: [{ at: NOW - 5.1 * H, kind: 'handoff', actor: 'SAM', to: 'DEV-Y', text: 'Fix the login bug' }] })],
  ['PIER-WEIGHER', 9, 'waiting', 'Review PR 12', '', 'tok-p', x({ uid: 'u9', waitAt: NOW - H, note: 'blocked: no repo access' })],
  ['SAM', 7, 'in_progress', 'Plan the week', '', 'tok-r', x({ uid: 'u7', createdAt: NOW - 2 * H, links: [{ id: 'drun', startedAt: NOW - H, state: 'working' }] })],
  ['TUGBOAT', 3, 'waiting', 'Nightly run', '', 'tok-t', x({ uid: 'u3', waitAt: NOW - 3 * H, wakesAt: NOW + H, note: 'next run at 6' })],
  ['BERTH-X', 1, 'done', 'Shipped the toggle', '', 'tok-f', x({ uid: 'u1', createdAt: NOW - 20 * H, closedAt: NOW - 2 * H })]
]
const workers = [['DEV-Y', 2, 'Fix login', 'Failed', NOW - 5 * H, 'Tests red', NOW - 0.5 * H, 'ended', 'dfail'],
  ['SAM', 7, 'Plan the week', 'In progress', NOW - H, '', null, '', 'drun']]
const snapshot = { at: NOW, bots, layout: PICTURED, meta: metaIn(groups), icons, flows, relations: [['SAM', 'HELPER', 2, 'lead'], ['HELPER', 'SAM', 3, 'results']],
  items, workers, unlinked: [['dx', 'HELPER', NOW - H]], home: { SAM: 'tok-home-sam', 'BERTH-X': 'tok-home-x', 'DEV-Y': 'tok-home-y' }, warnings: [], panes: [] }
// Layout data: long Korean and English titles, 0 / two-digit / three-digit counts, a row with no time
// (the long decision has no event time; it sorts last of the 12 decisions, still in the first 12 rows).
const long = { ...snapshot, workers: [workers[1]], items: [
  ['BERTH-X', 999, 'needs_you', '아주 긴 한글 작업 제목이 줄을 넘어갈 때 말줄임이 되는지 보는 행 A very long English task title that keeps on going past the edge', 'Which?', 'tok-l', x({ uid: 'long' })],
  ...Array.from({ length: 11 }, (_, i) => [bots[i % bots.length], 2000 + i, 'needs_you', 'Decision with a fairly long English title number ' + i, '?', null, x({ uid: 'f' + i, createdAt: NOW - (i + 1) * 60000 })]),
  ...Array.from({ length: 99 }, (_, i) => [bots[i % bots.length], 3000 + i, 'done', '끝난 작업 ' + i, '', null, x({ uid: 'd' + i, closedAt: NOW - (i + 1) * 600000 })]),
  items[3]] }

// 0.5.2: Ops works in its own chat on its newest task (a busy pane, no worker): one row, not two.
const ops = { ...snapshot, unlinked: [], panes: [['HELPER', 'pane-ops', true]], items: [...snapshot.items,
  ['HELPER', 5, 'in_progress', 'Bot Control 0.5.2', '', 'tok-o', x({ uid: 'u5', createdAt: NOW - 2 * H, updatedAt: NOW - 0.2 * H })],
  ['HELPER', 6, 'in_progress', 'Older Ops work', '', 'tok-o6', x({ uid: 'u6', createdAt: NOW - 9 * H, updatedAt: NOW - 8 * H })]] }
// 0.8.4: the Coordinator by any of its names: the owner (the person) and HARBOR-LEAD in wait notes, its
// warning, its home chat working under the pane title HARBOR-LEAD, and Usage rows as a 0.8.3 worker
// sent them (full names, the Coordinator under both). No running worker for SAM, so its card shows its chat.
const named = { ...snapshot, workers: [workers[0]], warnings: ['HARBOR-LEAD #7 · Waiting 24h+'], panes: [['SAM', 'pane-r', true, 'HARBOR-LEAD']],
  chats: { SAM: [['tok-home-sam', 'Home', true, NOW - H]] },
  items: [...snapshot.items.map((i: any) => i[1] === 7 ? [...i.slice(0, 6), x({ uid: 'u7', createdAt: NOW - 2 * H })] : i),
    ['TUGBOAT', 11, 'waiting', 'Wait for Sam', '', null, x({ uid: 'u11', waitAt: NOW - H, note: 'Sam 답을 기다림' })],
    ['DEV-Y', 12, 'waiting', 'Wait for the Coordinator', '', null, x({ uid: 'u12', waitAt: NOW - H, note: 'Waiting on HARBOR-LEAD for m1' })]] }
const z4 = () => [0, 0, 0, 0]
const usageAgent = (bot: string | null, n: number) => ({ bot, today: [n, n, 0, 0], week: [n, n, 0, 0], chat: 2 * n, worker: 0,
  models: { 'claude-opus-5-5': { today: [n, n, 0, 0], week: [n, n, 0, 0] } } })
const usageReply = { v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: NOW - 23 * H, from7d: NOW - 7 * DAY, today: NOW - DAY, day0: NOW - 7 * DAY, hourNow: 23,
  models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 22 ? [1000, 1000, 0, 0] : z4()), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [1000, 1000, 0, 0] : z4()) }],
  agents: [usageAgent('HARBOR-PIER-WEIGHER', 400), usageAgent('HARBOR-SKIPPER', 250), usageAgent('HARBOR-LEAD', 150), usageAgent('HELPER', 100), usageAgent(null, 50)],
  // 0.8.5: the monthly API credit, as the worker reads it from OpenCode.
  credit: { used: 0.068, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), calls: 8, dbs: 2, at: NOW },
  totals: { today: [1000, 1000, 0, 0], week: [1000, 1000, 0, 0] }, limits: [], sources: { files: 2, claude: 2, codex: 0, sessions: 2, mapped: 2, unmapped: 0 }, via: 'local' }
// 0.8.6: the limits as the worker sends them (provider, then window order), with a stale unused Claude
// 5-hour reading that is not shown. usageNoGemini: all Antigravity readings are stale and unused, so omit its row.
const lim = (provider: string, window: string, used: number, extra = {}) =>
  ({ provider, window, minutes: null, used, left: 100 - used, resetsAt: NOW + 5 * H, at: NOW - 60000, stale: false, ...extra })
const GONE = { stale: true, resetsAt: NOW - 8 * H, at: NOW - 13 * H }
const usageLimits = { ...usageReply,
  plans: { claude: 'Pro', codex: 'Go' },
  agents: [usageAgent('HARBOR-PIER-WEIGHER', 400), usageAgent('HARBOR-LEAD', 200), usageAgent('HELPER', 100), usageAgent(null, 2000)],
  limits: [lim('claude', 'session', 0, GONE), lim('claude', 'weekly', 40), lim('claude', 'fableWeekly', 85),
    lim('codex', 'session', 10), lim('codex', 'weekly', 30), lim('antigravity', 'gemini-5h', 0), lim('antigravity', 'gemini-weekly', 97)] }
const usageNoGemini = { ...usageLimits, plans: {}, limits: usageLimits.limits.map(l => l.provider === 'antigravity' ? { ...l, used: 0, left: 100, ...GONE } : l) }
// 0.5.2: a map saved by an older version (no events in it) while the fresh read has not come back.
const savedOld = { ...snapshot, items: [...snapshot.items.map((i: any) => [...i.slice(0, 6), { ...i[6], events: [], createdAt: null, links: [] }]),
  ['HELPER', 5, 'in_progress', 'Saved before events were kept', '', null, x({ uid: 'u5' })]],
  savedSource: null, savedAt: NOW - 5 * 60000, schema: 2 }
// 0.6.0: a decision with Orca's context, a waiting row with what it waits on, a PR link, a bot working
// in its own chat on no task, and the answer mode a future Orca could offer ('send').
const v6 = { ...snapshot, answer: 'send', panes: [['CREW-TRAINING', 'pane-s', true]], items: [
  ['BERTH-X', 41, 'needs_you', 'Sail colour for the poster', 'ctx\n\nWhich sail?\n - Blue (recommended)\n - Dark green', 'tok-41',
    x({ uid: 'u41', createdAt: NOW - H, options: [{ prompt: 'Which sail?', options: ['Blue', 'Dark green'], recommended: 0 }],
      context: Array.from({ length: 8 }, (_, i) => 'Context line ' + i + ': a long reason that the bot wrote out in full for the owner.').join('\n') })],
  ['DEV-Y', 42, 'waiting', 'Photos of the pier', '', 'tok-42', x({ uid: 'u42', waitAt: NOW - H, note: '12-18 10:30 HARBOR-TUGBOAT photos(roll 0123abcd). 사진이 오면 고르기',
    prs: [{ ref: 'shop#103', url: 'https://github.com/example/shop/pull/103' }] })],
  ...snapshot.items.slice(1)] }
// 0.6.1: questions between bots (one open and stale, one settled elsewhere), chats per bot, a bot whose
// own chat works (Crew Training) next to one whose worker runs (Harbor MANAGER), and finished workers.
const v61 = { ...snapshot, panes: [['CREW-TRAINING', 'pane-s', true, 'HARBOR-CREW-TRAINING']],
  chats: { 'CREW-TRAINING': [['tok-sh', 'Home', true, NOW - 50 * H], ['tok-s2', 'Crew notes', false, NOW - 72 * H]], SAM: [['tok-home-sam', 'Home', true, NOW - 48 * H]], TUGBOAT: [['tok-th', 'Home', true, NOW - 2 * H]],
    'STORM-WATCHER': Array.from({ length: 8 }, (_, i) => ['tok-storm-' + i, i ? 'Storm check ' + i : 'Home', !i, NOW - (i + 1) * H]).concat([['tok-old', 'Old check', false, NOW - 30 * H]]),
    'SAILING-PLANNER': [['tok-sail-home', 'Home', true, NOW - 40 * H], ['tok-sail-2', 'Release notes', false, NOW - 26 * H]] },
  home: { ...snapshot.home, 'CREW-TRAINING': 'tok-sh', TUGBOAT: 'tok-th', HELPER: 'tok-home-helper' },
  workers: [...workers, ['TUGBOAT', 3, 'Nightly run', 'Completed', NOW - 3 * H, 'All green', NOW - 2 * H, 'ended', 'dok'],
    ...Array.from({ length: 7 }, (_, i) => ['PIER-WEIGHER', 20 + i, 'Review PR ' + i, 'In progress', NOW - H, '', null, '', 'drv' + i])],
  asks: [
    { id: 'msg_open1', a: 'TUGBOAT', b: 'SAM', time: NOW - 30 * H, title: 'Which device for the nightly run?', inferred: false,
      body: 'Line one of the question\nLine two\nLine three\nLine four is past the clamp\nLine five', after: [{ kind: 'noanswer', at: NOW - 29.9 * H }], settled: null },
    { id: 'msg_000000000003', a: 'HELPER', b: 'SAM', time: NOW - 15 * H, title: '여름 축제 포스터 색 고르기 제안', inferred: false, body: '파랑과 노랑 가운데 골라 주세요.', after: [],
      settled: { how: 'closed', bot: 'SAM', number: 91, title: 'HARBOR-HELPER: 여름 축제 포스터 색 고르기', status: 'canceled', at: NOW - 14 * H, note: 'Sam이 노랑으로 정함', asker: false } }] }
// 0.8.9: full stage-2 fixture with HARBOR-LAPTOP (remote, lastSeen), multi-chat & multi-worker bots,
// Korean/English work strip items with multi-hop history, open question on a pair, and varied group sizes.
const v89 = {
  at: NOW,
  bots: ['SAM', 'HELPER', 'LAPTOP', 'BERTH-GIFT-CARDS', 'BOAT-REPAIRS', 'PIER-WEIGHER', 'TUGBOAT', 'SAILING-PLANNER', 'CREW-ROSTERS', 'CREW-TRAINING', 'STORM-WATCHER', 'SIGNAL-WATCHER', 'FOG-WATCHER'],
  layout: PICTURED, meta: metaIn({ SAM: 'coordination', HELPER: 'coordination', LAPTOP: 'coordination', 'BERTH-GIFT-CARDS': 'docks', 'BOAT-REPAIRS': 'docks',
    'PIER-WEIGHER': 'cargo', TUGBOAT: 'cargo', 'SAILING-PLANNER': 'cargo',
    'CREW-ROSTERS': 'crew', 'CREW-TRAINING': 'crew',
    'STORM-WATCHER': 'lights', 'SIGNAL-WATCHER': 'lights', 'FOG-WATCHER': 'lights' }),
  icons,
  remoteBots: { LAPTOP: { where: 'Laptop', lastSeen: NOW - 2 * H } },
  flows: [
    { id: 'f89_1', a: 'SAM', b: 'BERTH-GIFT-CARDS', kind: 2, time: NOW - 18 * 60000, title: 'PR 101 리뷰 요청', waiting: false, inferred: false, answered: 0, body: 'Please review PR 101.' },
    { id: 'f89_2', a: 'BERTH-GIFT-CARDS', b: 'SAM', kind: 3, time: NOW - 25 * 60000, title: 'PR 101 리뷰 요청', re: 'f89_1', waiting: false, inferred: false, answered: 0, body: 'On it.' },
    { id: 'f89_3', a: 'BERTH-GIFT-CARDS', b: 'PIER-WEIGHER', kind: 1, time: NOW - 40 * 60000, title: '봉투 그림 확인', waiting: true, inferred: false, answered: 0, body: 'Is the envelope drawing ready?' },
    { id: 'f89_4', a: 'HELPER', b: 'LAPTOP', kind: 2, time: NOW - 2 * H, title: '노트북 설치와 설정', waiting: false, inferred: false, answered: 1, body: 'Update plugin' },
    { id: 'f89_5', a: 'LAPTOP', b: 'HELPER', kind: 3, time: NOW - 1.8 * H, title: '노트북 설치와 설정', re: 'f89_4', waiting: false, inferred: false, answered: 0, body: 'Done' },
    { id: 'f89_6', a: 'SAM', b: 'BOAT-REPAIRS', kind: 2, time: NOW - 50 * 60000, title: '밧줄 길이 재기', waiting: false, inferred: false, answered: 0, body: 'Measure the ropes' }
  ],
  asks: [
    { id: 'f89_3', a: 'BERTH-GIFT-CARDS', b: 'PIER-WEIGHER', time: NOW - 40 * 60000, title: '봉투 그림 확인', inferred: false, body: 'Is the envelope drawing ready?', after: [], settled: null }
  ],
  relations: [['SAM', 'HELPER', 2, 'lead'], ['HELPER', 'SAM', 3, 'results']],
  panes: [
    ['PIER-WEIGHER', 'p-pr1', true, 'Home'],
    ['PIER-WEIGHER', 'p-pr2', true, 'PR 101'],
    ['HELPER', 'p-ops', true, 'Home']
  ],
  chats: {
    SAM: [['tok-sam-home', 'Home', true, NOW - H]],
    HELPER: [['tok-helper-home', 'Home', true, NOW - 5 * 60000]],
    'PIER-WEIGHER': [['tok-weigher-home', 'Home', true, NOW - 20 * 60000], ['tok-weigher-2', 'PR 101', false, NOW - 2 * 60000]],
    'BERTH-GIFT-CARDS': [['tok-gift-home', 'Home', true, NOW - 10 * 60000]]
  },
  home: { SAM: 'tok-sam-home', HELPER: 'tok-helper-home', 'PIER-WEIGHER': 'tok-weigher-home', 'BERTH-GIFT-CARDS': 'tok-gift-home' },
  items: [
    ['BERTH-GIFT-CARDS', 42, 'waiting', '상품권 PR 101 리뷰', '', 'tok-gift-home', x({
      uid: 'u89-42', waitAt: NOW - 3 * H, note: 'Waiting on HARBOR-PIER-WEIGHER for f89_3',
      request: { id: 'f89_3', peer: 'PIER-WEIGHER', answered: 0 },
      events: [
        { at: NOW - 5 * H, kind: 'handoff', actor: 'SAM', to: 'BERTH-GIFT-CARDS', text: 'PR 101 시작' },
        { at: NOW - 4 * H, kind: 'question', actor: 'BERTH-GIFT-CARDS', to: 'PIER-WEIGHER', text: '봉투 그림 확인' }
      ]
    })],
    ['BOAT-REPAIRS', 15, 'needs_you', 'Release cutoff decision', 'Ship today?\n- Yes (recommended)\n- Wait', 'tok-d15', x({
      uid: 'u89-15', createdAt: NOW - H, options: [{ prompt: 'Ship today?', options: ['Yes', 'Wait'], recommended: 0 }]
    })],
    ['PIER-WEIGHER', 70, 'in_progress', 'Review PR 101', '', 'tok-weigher-2', x({
      uid: 'u89-70', createdAt: NOW - 2 * H,
      links: [{ id: 'w-old', startedAt: NOW - 90 * 60000, state: 'working' }, { id: 'w-new', startedAt: NOW - 10 * 60000, state: 'working' }]
    })],
    ['CREW-TRAINING', 8, 'waiting', 'Daily summary check', '', null, x({ uid: 'u89-8', waitAt: NOW - H, note: 'waiting on notes' })],
    ['CREW-ROSTERS', 9, 'waiting', 'Roster sync 1', '', null, x({ uid: 'u89-9', waitAt: NOW - H, note: 'syncing' })],
    ['CREW-ROSTERS', 10, 'waiting', 'Roster sync 2', '', null, x({ uid: 'u89-10', waitAt: NOW - 2 * H, note: 'syncing 2' })],
    ['TUGBOAT', 11, 'waiting', 'Blocked device lab', '', null, x({ uid: 'u89-11', waitAt: NOW - 2 * H, note: 'blocked by cable' })],
    ['SAM', 12, 'waiting', 'Waiting on store approval', '', null, x({ uid: 'u89-12', waitAt: NOW - 5 * H, note: 'waiting on store' })]
  ],
  workers: [
    ['PIER-WEIGHER', 70, 'Review PR 101 (older)', 'In progress', NOW - 90 * 60000, '', null, '', 'w-old'],
    ['PIER-WEIGHER', 70, 'Review PR 101 (newest)', 'In progress', NOW - 10 * 60000, '', null, '', 'w-new']
  ],
  unlinked: [], warnings: []
}
const usageV91 = {
  v: 1, at: NOW - 120000, rolling: true, from24h: NOW - 120000 - DAY, hour0: NOW - H - 23 * H, from7d: NOW - 120000 - 7 * DAY, today: NOW - 120000 - DAY, day0: NOW - 120000 - 7 * DAY, hourNow: 23, via: 'local',
  models: [
    { id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [2500000, 900000, 180000000, 3500000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [2500000, 900000, 180000000, 3500000] : [0, 0, 0, 0]) },
    { id: 'Gemini 4 Neon', provider: 'antigravity', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [2600000, 700000, 160000000, 3800000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [2600000, 700000, 160000000, 3800000] : [0, 0, 0, 0]) },
    { id: 'claude-sonnet-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [1000000, 300000, 80000000, 1500000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [1000000, 300000, 80000000, 1500000] : [0, 0, 0, 0]) },
    { id: 'gpt-5.4', provider: 'codex', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [700000, 200000, 9000000, 300000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [700000, 200000, 9000000, 300000] : [0, 0, 0, 0]) },
    { id: 'claude-haiku-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [200000, 64000, 8000000, 200000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [200000, 64000, 8000000, 200000] : [0, 0, 0, 0]) },
    { id: 'Gemini 4 Hydrogen', provider: 'antigravity', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [60000, 16000, 2000000, 20000] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [60000, 16000, 2000000, 20000] : [0, 0, 0, 0]) }
  ],
  agents: [
    { bot: 'HELPER', today: [3700000, 1264000, 268000000, 5200000], week: [3700000, 1264000, 268000000, 5200000], chat: 4000000, worker: 6164000,
      models: { 'claude-opus-5-5': { today: [2500000, 900000, 180000000, 3500000], week: [2500000, 900000, 180000000, 3500000] } } },
    { bot: 'SAM', today: [3360000, 916000, 171000000, 4120000], week: [3360000, 916000, 171000000, 4120000], chat: 8396000, worker: 0,
      models: { 'Gemini 4 Neon': { today: [2600000, 700000, 160000000, 3800000], week: [2600000, 700000, 160000000, 3800000] } } }
  ],
  totals: { today: [7060000, 2180000, 439000000, 9320000], week: [7060000, 2180000, 439000000, 9320000] },
  limits: [
    { provider: 'claude', window: 'weekly', used: 22, left: 78, resetsAt: NOW + 4 * DAY, at: NOW - 120000, stale: false },
    { provider: 'codex', window: 'session', used: 10, left: 90, resetsAt: NOW + 3 * H, at: NOW - 120000, stale: false },
    { provider: 'antigravity', window: 'gemini-5h', used: 5, left: 95, resetsAt: NOW + 4 * H, at: NOW - 120000, stale: false }
  ],
  plans: { claude: 'Pro', codex: 'Go' },
  credit: { used: 1.25, limit: 50, start: Date.parse('2026-12-01T00:00:00Z'), resetsAt: Date.parse('2027-01-01T00:00:00Z'), calls: 4, dbs: 1, at: NOW - 120000 },
  sources: { files: 12, claude: 8, codex: 2, antigravity: 2, opencode: 1, sessions: 10, mapped: 10, unmapped: 0, linked: true, readMs: 12, readBytes: 4096 }
}
// 0.9.4: Gemini plan 3p allocation (Opus 5.5 + GPT-OSS 120B via Antigravity / google-ai-plan),
// DeepSeek and an unknown agent, with and without active third-party quotas.
const usageV94Quota = {
  ...usageV91,
  models: [
    ...usageV91.models,
    { id: 'claude-opus-5-5@gemini-plan', provider: 'antigravity', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [300000, 120000, 1200000, 0] : z4()), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [300000, 120000, 1200000, 0] : z4()) },
    { id: 'GPT-OSS 120B@gemini-plan', provider: 'antigravity', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [90000, 30000, 200000, 0] : z4()), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [90000, 30000, 200000, 0] : z4()) },
    { id: 'sample-1', provider: 'test-agent', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [900, 100, 0, 0] : z4()), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [900, 100, 0, 0] : z4()) },
    { id: 'deepseek-r1', provider: 'deepseek', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [50000, 15000, 0, 0] : z4()), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [50000, 15000, 0, 0] : z4()) }
  ],
  limits: [
    ...usageV91.limits,
    lim('antigravity', 'gemini-weekly', 39),
    lim('antigravity', '3p-5h', 18),
    lim('antigravity', '3p-weekly', 24)
  ]
}
const usageV94TokensOnly = {
  ...usageV94Quota,
  limits: [
    ...usageV91.limits,
    lim('antigravity', 'gemini-weekly', 39),
    lim('antigravity', '3p-5h', 0, { ...GONE, resetsAt: null }),
    lim('antigravity', '3p-weekly', 0, { ...GONE, resetsAt: null })
  ]
}
// 0.9.5: Antigravity quotas read from `agy usage`, including unused Claude & GPT windows ("not started").
const usageV95Agy = {
  ...usageV94Quota,
  limits: [
    ...usageV91.limits.filter((l: any) => l.provider !== 'antigravity'),
    { provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 14, left: 86, resetsAt: Date.parse('2026-12-16T16:30:00Z'), at: NOW - 30000, stale: false, source: 'agy' },
    { provider: 'antigravity', window: 'gemini-weekly', minutes: 10080, used: 42, left: 58, resetsAt: Date.parse('2026-12-20T02:00:00Z'), at: NOW - 30000, stale: false, source: 'agy' },
    { provider: 'antigravity', window: '3p-5h', minutes: 300, used: 0, left: 100, resetsAt: null, notStarted: true, at: NOW - 30000, stale: false, source: 'agy' },
    { provider: 'antigravity', window: '3p-weekly', minutes: 10080, used: 0, left: 100, resetsAt: null, notStarted: true, at: NOW - 30000, stale: false, source: 'agy' }
  ]
}
// 0.9.7: rolling windows at 15:40 (hour0 = Dec 15 16:00 -> x-axis clock hours 16, 22, 04, 10, now;
// 7d slices ending Dec 10 .. Dec 15, Now with exact span tooltip "Dec 15 15:40 – Dec 16 15:40").
const NOW_097 = Date.parse('2026-12-16T15:40:00Z')
const usageV97Rolling = {
  v: 1, at: NOW_097, rolling: true,
  from24h: NOW_097 - DAY, hour0: Date.parse('2026-12-15T16:00:00Z'), from7d: NOW_097 - 7 * DAY,
  today: NOW_097 - DAY, day0: NOW_097 - 7 * DAY, hourNow: 23, via: 'local',
  models: [
    {
      id: 'claude-opus-5-5', provider: 'claude',
      hours: Array.from({ length: 24 }, (_, i) => i === 1 ? [500, 500, 0, 0] : i === 12 ? [1000, 1000, 0, 0] : i === 23 ? [1500, 1500, 0, 0] : z4()),
      days: Array.from({ length: 7 }, (_, i) => i === 5 ? [2000, 2000, 0, 0] : i === 6 ? [3000, 3000, 0, 0] : z4())
    },
    {
      id: 'claude-opus-5-5@gemini-plan', provider: 'antigravity',
      hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [200, 100, 0, 0] : z4()),
      days: Array.from({ length: 7 }, (_, i) => i === 4 ? [500, 200, 0, 0] : i === 6 ? [200, 100, 0, 0] : z4())
    }
  ],
  agents: [
    {
      bot: 'HELPER', today: [3200, 3100, 0, 0], week: [5700, 5300, 0, 0], chat: 4000, worker: 7000,
      models: {
        'claude-opus-5-5': { today: [3000, 3000, 0, 0], week: [5000, 5000, 0, 0] },
        'claude-opus-5-5@gemini-plan': { today: [200, 100, 0, 0], week: [700, 300, 0, 0] }
      }
    }
  ],
  totals: { today: [3200, 3100, 0, 0], week: [5700, 5300, 0, 0] },
  limits: usageV95Agy.limits,
  plans: usageV91.plans,
  credit: usageV91.credit,
  sources: usageV91.sources
}
const usageV97Empty = {
  ...usageV97Rolling,
  models: [], agents: [],
  totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }
}
const v91LongPrompt = 'Please paint the small boat shed to match the other sheds and hang a lantern by every door that looks out on the harbor'
const v91 = {
  ...v89,
  promptsAvailable: true,
  items: [
    ['HELPER', 12, 'in_progress', 'Build the ferry page', '', 'tok-ops', x({ uid: 'u91-12', createdAt: NOW - H, links: [{ id: 'w-12', state: 'working', startedAt: NOW - 15 * 60000 }] })],
    ['SAM', 13, 'in_progress', 'Follow the ferry page', '', 'tok-mgr', x({ uid: 'u91-13', createdAt: NOW - H, links: [{ id: 'w-12', state: 'working', startedAt: NOW - 15 * 60000 }] })],
    ['HELPER', 10, 'needs_you', 'Approve 0.9.1 release', 'Ship 0.9.1 now?', 'tok-ops', x({ uid: 'u91-10', updatedAt: NOW - 10 * 60000, options: [{ prompt: 'Ship 0.9.1 now?', options: ['Yes', 'Wait'], recommended: 0 }] })],
    ['HELPER', 1, 'waiting', 'Queue item 1', '', null, x({ uid: 'u91-q1', waitAt: NOW - 1 * H, note: 'waiting 1' })],
    ['HELPER', 2, 'waiting', 'Queue item 2', '', null, x({ uid: 'u91-q2', waitAt: NOW - 2 * H, note: 'waiting 2' })],
    ['HELPER', 3, 'waiting', 'Queue item 3', '', null, x({ uid: 'u91-q3', waitAt: NOW - 3 * H, note: 'waiting 3' })],
    ['HELPER', 4, 'waiting', 'Queue item 4', '', null, x({ uid: 'u91-q4', waitAt: NOW - 4 * H, note: 'waiting 4' })],
    ['HELPER', 5, 'waiting', 'Queue item 5', '', null, x({ uid: 'u91-q5', waitAt: NOW - 5 * H, note: 'waiting 5' })]
  ],
  workers: [
    ['HELPER', 12, 'Build the ferry page', 'In progress', NOW - 15 * 60000, '', null, '', 'w-12']
  ],
  busy: [], busyChats: {}, panes: [],
  flows: [
    { id: 'p:v91-1', a: 'ME', b: 'HELPER', time: NOW - 5 * 60000, title: v91LongPrompt.slice(0, 80).trimEnd() + '…', kind: 4, waiting: false, inferred: false, answered: 0, body: v91LongPrompt },
    { id: 'p:v91-2', a: 'ME', b: 'HELPER', time: NOW - 25 * 60000, title: 'Paint the small boat first', kind: 4, waiting: false, inferred: false, answered: 0, body: 'Paint the small boat first' },
    { id: 'p:v91-3', a: 'ME', b: 'SAM', time: NOW - 40 * 60000, title: 'Check the PR review queue', kind: 4, waiting: false, inferred: false, answered: 0, body: 'Check the PR review queue' },
    { id: 'f91-1', a: 'SAM', b: 'BERTH-GIFT-CARDS', time: NOW - 30 * 60000, title: 'PR 101 리뷰 요청', kind: 2, waiting: false, inferred: false, answered: 0, body: '리뷰 요청' }
  ]
}
// 0.9.9: GIFT #11 (Done + failed OpenCode worker + 2 later completed Claude workers, no chain),
// GIFT #12 (Done + single failed worker -> Resolved), and BOAT-REPAIRS #300 (open + failed worker -> live Done).
const v99 = {
  ...v89,
  items: [
    ['BERTH-GIFT-CARDS', 11, 'done', '작은 배에 등불 달기', '', 'tok-gift11', x({
      uid: 'u99-11', createdAt: NOW - 5 * H, closedAt: NOW - 30 * 60000,
      links: [
        { id: 'ctx_000000000004', startedAt: NOW - 4 * H, settledAt: NOW - 3.5 * H, state: 'failed', report: 'OpenCode failed: rate limit' },
        { id: 'ctx_000000000001', startedAt: NOW - 3 * H, settledAt: NOW - 2 * H, state: 'completed', report: 'Hung the first lanterns' },
        { id: 'ctx_000000000003', startedAt: NOW - 1.5 * H, settledAt: NOW - H, state: 'completed', report: 'Hung the other lanterns' }
      ],
      events: [
        { id: 'ev-fail-11', at: NOW - 3.5 * H, kind: 'report', actor: 'Worker', to: 'BERTH-GIFT-CARDS', text: 'OpenCode failed: rate limit', outcome: 'failed', dispatch: 'ctx_000000000004' }
      ]
    })],
    ['BERTH-GIFT-CARDS', 12, 'done', 'Gift Cards 문서 정리', '', 'tok-gift12', x({
      uid: 'u99-12', createdAt: NOW - 4 * H, closedAt: NOW - 20 * 60000,
      links: [{ id: 'ctx_solo_fail', startedAt: NOW - 3 * H, settledAt: NOW - 2 * H, state: 'failed', report: 'Nightly build timed out' }]
    })],
    ['BOAT-REPAIRS', 300, 'in_progress', 'Fix live close badge', '', 'tok-dev300', x({
      uid: 'u99-300', createdAt: NOW - 3 * H, updatedAt: NOW - H,
      links: [{ id: 'ctx_open_fail', startedAt: NOW - 2 * H, settledAt: NOW - H, state: 'failed', report: 'Lint failed' }]
    })]
  ],
  workers: [
    ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Failed', NOW - 4 * H, 'OpenCode failed: rate limit', NOW - 3.5 * H, 'ended', 'ctx_000000000004'],
    ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Completed', NOW - 3 * H, 'Hung the first lanterns', NOW - 2 * H, 'ended', 'ctx_000000000001'],
    ['BERTH-GIFT-CARDS', 11, '작은 배에 등불 달기', 'Completed', NOW - 1.5 * H, 'Hung the other lanterns', NOW - H, 'ended', 'ctx_000000000003'],
    ['BERTH-GIFT-CARDS', 12, 'Gift Cards 문서 정리', 'Failed', NOW - 3 * H, 'Nightly build timed out', NOW - 2 * H, 'ended', 'ctx_solo_fail'],
    ['BOAT-REPAIRS', 300, 'Fix live close badge', 'Failed', NOW - 2 * H, 'Lint failed', NOW - H, 'ended', 'ctx_open_fail']
  ],
  panes: [], busy: [], busyChats: {}, asks: [], flows: []
}
// Schema 2 snapshot keyed by bot.id (UUID) with Shared + Harbor + Meadow bots in meta.
const P1_IDS = {
  admin: '11111111-1111-4111-8111-000000000001',
  ops: '11111111-1111-4111-8111-000000000002',
  harborMgr: '22222222-2222-4222-8222-000000000001',
  harborOps: '22222222-2222-4222-8222-000000000002',
  harborLap: '22222222-2222-4222-8222-000000000003',
  harborBoat: '22222222-2222-4222-8222-000000000004',
  harborCargo: '22222222-2222-4222-8222-000000000005',
  meadowMgr: '33333333-3333-4333-8333-000000000001',
  meadowOps: '33333333-3333-4333-8333-000000000002',
  meadowLan: '33333333-3333-4333-8333-000000000003'
}
const phase1Snap = {
  schema: 2, layout: PICTURED,
  at: NOW,
  bots: Object.values(P1_IDS),
  meta: {
    [P1_IDS.admin]: { id: P1_IDS.admin, name: 'LEAD', display: 'Admin', project: 'shared', group: 'shared', place: 'shared', role: 'manager', side: 'left', icon: 'shield', folder: 'lead', remote: false, order: 1 },
    [P1_IDS.ops]: { id: P1_IDS.ops, name: 'HELPER', display: 'Ops', project: 'shared', group: 'shared', place: 'shared', role: 'manager', side: 'right', icon: 'wrench', folder: 'ops', remote: false, order: 2 },
    [P1_IDS.harborMgr]: { id: P1_IDS.harborMgr, name: 'HARBOR-LEAD', display: 'Manager', project: 'harbor', group: 'hub', place: 'hub', role: 'manager', side: 'center', icon: 'compass', folder: 'harbor-skipper', remote: false, order: 1 },
    [P1_IDS.harborOps]: { id: P1_IDS.harborOps, name: 'HARBOR-HELPER', display: 'Ops', project: 'harbor', group: 'ops', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', folder: 'harbor-helper', remote: false, order: 2 },
    [P1_IDS.harborLap]: { id: P1_IDS.harborLap, name: 'HARBOR-LAPTOP', display: 'Laptop', project: 'harbor', group: 'ops', place: 'ops', role: 'ops', side: 'left', icon: 'laptop', folder: 'harbor-laptop', remote: true, order: 3 },
    [P1_IDS.harborBoat]: { id: P1_IDS.harborBoat, name: 'HARBOR-BOAT-REPAIRS', display: 'Boat Repairs', project: 'harbor', group: 'docks', place: 'docks', role: 'member', side: null, icon: 'code', folder: 'harbor-boat-repairs', remote: false, order: 10 },
    [P1_IDS.harborCargo]: { id: P1_IDS.harborCargo, name: 'HARBOR-PIER-WEIGHER', display: 'Pier Weigher', project: 'harbor', group: 'cargo', place: 'cargo', role: 'member', side: null, icon: 'eye', folder: 'harbor-pier-weigher', remote: false, order: 20 },
    [P1_IDS.meadowMgr]: { id: P1_IDS.meadowMgr, name: 'MEADOW-LEAD', display: 'Manager', project: 'meadow', group: 'coordination', place: 'coordination', role: 'manager', side: 'center', icon: 'compass', folder: 'meadow-lead', remote: false, order: 1 },
    [P1_IDS.meadowOps]: { id: P1_IDS.meadowOps, name: 'MEADOW-HELPER', display: 'Ops', project: 'meadow', group: 'coordination', place: 'coordination', role: 'ops', side: 'right', icon: 'wrench', folder: 'meadow-helper', remote: false, order: 2 },
    [P1_IDS.meadowLan]: { id: P1_IDS.meadowLan, name: 'MEADOW-LANTERN', display: 'Lantern', project: 'meadow', group: 'seeds', place: 'seeds', role: 'member', side: null, icon: 'map', folder: 'meadow-lantern', remote: false, order: 10 }
  },
  places: {
    [P1_IDS.admin]: 'shared', [P1_IDS.ops]: 'shared',
    [P1_IDS.harborMgr]: 'hub', [P1_IDS.harborOps]: 'ops', [P1_IDS.harborLap]: 'ops', [P1_IDS.harborBoat]: 'docks', [P1_IDS.harborCargo]: 'cargo',
    [P1_IDS.meadowMgr]: 'coordination', [P1_IDS.meadowOps]: 'coordination', [P1_IDS.meadowLan]: 'seeds'
  },
  icons: {
    [P1_IDS.admin]: 'shield', [P1_IDS.ops]: 'wrench',
    [P1_IDS.harborMgr]: 'compass', [P1_IDS.harborOps]: 'wrench', [P1_IDS.harborLap]: 'laptop', [P1_IDS.harborBoat]: 'code', [P1_IDS.harborCargo]: 'eye',
    [P1_IDS.meadowMgr]: 'compass', [P1_IDS.meadowOps]: 'wrench', [P1_IDS.meadowLan]: 'map'
  },
  remoteBots: { [P1_IDS.harborLap]: { where: 'Laptop', lastSeen: NOW - H } },
  flows: [
    { id: 'f-p1-1', a: P1_IDS.harborMgr, b: P1_IDS.harborBoat, kind: 2, time: NOW - 30 * 60000, title: 'Fix ticket', waiting: false, inferred: false, answered: 0 },
    { id: 'f-p1-2', a: P1_IDS.meadowMgr, b: P1_IDS.meadowLan, kind: 2, time: NOW - 20 * 60000, title: 'Lantern tile', waiting: false, inferred: false, answered: 0 }
  ],
  asks: [],
  relations: [[P1_IDS.harborMgr, P1_IDS.harborOps, 2, 'lead']],
  items: [
    [P1_IDS.harborBoat, 77, 'needs_you', 'Approve Harbor change', 'Ship it?\n- Yes (recommended)\n- Wait', 'tok-harbor-77', x({ uid: 'u-p1-77', createdAt: NOW - H, options: [{ prompt: 'Ship it?', options: ['Yes', 'Wait'], recommended: 0 }] })],
    [P1_IDS.meadowLan, 12, 'in_progress', 'Lantern tile cache', '', 'tok-meadow-12', x({ uid: 'u-p1-12', createdAt: NOW - H })]
  ],
  workers: [[P1_IDS.harborCargo, 88, 'Review PR', 'In progress', NOW - 15 * 60000, '', null, '', 'w-p1-88']],
  home: { [P1_IDS.harborMgr]: 'tok-h-hmgr', [P1_IDS.harborOps]: 'tok-h-hops', [P1_IDS.ops]: 'tok-h-ops', [P1_IDS.meadowOps]: 'tok-h-mops' },
  chats: {}, panes: [], busy: [], busyChats: {}, unlinked: [], warnings: []
}
const usagePhase1 = {
  ...usageV91,
  agents: [
    usageAgent(P1_IDS.ops, 300),
    usageAgent(P1_IDS.harborOps, 200),
    usageAgent(P1_IDS.meadowOps, 100),
    usageAgent(P1_IDS.harborMgr, 400)
  ]
}
const P2_IDS = {
  ...P1_IDS,
  harborWait: '22222222-2222-4222-8222-000000000006',
  meadowOtt: '33333333-3333-4333-8333-000000000004',
  meadowPress: '33333333-3333-4333-8333-000000000005',
  meadowVisit: '33333333-3333-4333-8333-000000000006',
  meadowMarket: '33333333-3333-4333-8333-000000000007',
  meadowNew: '33333333-3333-4333-8333-000000000008',
  harborNew: '22222222-2222-4222-8222-000000000009',
  mystery: '99999999-9999-4999-8999-000000000001'
}
const phase2Snap = {
  ...phase1Snap,
  bots: [P2_IDS.admin, P2_IDS.ops, P2_IDS.harborMgr, P2_IDS.harborOps, P2_IDS.harborLap, P2_IDS.harborBoat, P2_IDS.harborCargo, P2_IDS.harborWait, P2_IDS.meadowMgr, P2_IDS.meadowOps, P2_IDS.meadowLan, P2_IDS.meadowOtt, P2_IDS.meadowPress],
  meta: {
    ...phase1Snap.meta,
    [P2_IDS.harborWait]: { id: P2_IDS.harborWait, name: 'HARBOR-STORM-WATCHER', display: 'Storm Watcher', project: 'harbor', group: 'lights', place: 'lights', role: 'member', side: null, icon: 'eye', folder: 'harbor-storm', remote: false, order: 30 },
    [P2_IDS.meadowOtt]: { id: P2_IDS.meadowOtt, name: 'MEADOW-OTTER', display: 'Otter', project: 'meadow', group: 'seeds', place: 'seeds', role: 'member', side: null, icon: 'sparkles', folder: 'meadow-otter', remote: false, order: 11 },
    [P2_IDS.meadowPress]: { id: P2_IDS.meadowPress, name: 'MEADOW-APPLE-PRESS', display: 'Apple Press', project: 'meadow', group: 'harvest_press', place: 'harvest_press', role: 'member', side: null, icon: 'flask', folder: 'meadow-apple-press', remote: false, order: 20 }
  },
  places: {
    ...phase1Snap.places,
    [P2_IDS.harborWait]: 'lights',
    [P2_IDS.meadowOtt]: 'seeds',
    [P2_IDS.meadowPress]: 'harvest_press'
  },
  icons: {
    ...phase1Snap.icons,
    [P2_IDS.harborWait]: 'eye',
    [P2_IDS.meadowOtt]: 'sparkles',
    [P2_IDS.meadowPress]: 'flask'
  },
  flows: [
    ...phase1Snap.flows,
    { id: 'f-p2-adm', a: P2_IDS.admin, b: P2_IDS.ops, kind: 2, time: NOW - 12 * 60000, title: 'Coordinate plugin release', waiting: false, inferred: false, answered: 0 },
    { id: 'f-p2-me', a: 'ME', b: P2_IDS.harborMgr, kind: 4, time: NOW - 10 * 60000, title: 'Check Harbor status', waiting: false, inferred: false, answered: 0 },
    { id: 'f-p2-sh', a: P2_IDS.ops, b: P2_IDS.meadowMgr, kind: 2, time: NOW - 15 * 60000, title: 'Plugin update handoff', waiting: false, inferred: false, answered: 0 }
  ],
  items: [
    ...phase1Snap.items,
    [P2_IDS.ops, 5, 'in_progress', 'One map for both projects', '', 'tok-ops-5', x({ uid: 'u-p2-ops5', createdAt: NOW - 2 * H, updatedAt: NOW - 5 * 60000 })],
    [P2_IDS.harborWait, 31, 'waiting', 'Wait on QA', '', 'tok-tw-31', x({ uid: 'u-p2-tw31', createdAt: NOW - 2 * H, note: 'QA 12-21' })],
    [P2_IDS.meadowOtt, 19, 'needs_you', 'Approve Otter colours', 'Use the new green?\n- Yes (recommended)\n- Keep old', 'tok-meadow-19', x({ uid: 'u-p2-meadow19', createdAt: NOW - 40 * 60000, options: [{ prompt: 'Use the new green?', options: ['Yes', 'Keep old'], recommended: 0 }] })]
  ],
  workers: [
    ...phase1Snap.workers,
    [P2_IDS.meadowLan, 12, 'Lantern tile cache', 'In progress', NOW - 10 * 60000, '', null, '', 'w-p2-meadow12'],
    [P2_IDS.ops, 5, 'One map for both projects', 'In progress', NOW - 8 * 60000, '', null, '', 'w-p2-ops5']
  ],
  busy: [P2_IDS.meadowMgr, P2_IDS.ops],
  busyChats: { [P2_IDS.ops]: { home: true, count: 1 } }
}
const usagePhase2 = {
  ...usageV91,
  agents: [
    usageAgent(P2_IDS.ops, 300),
    usageAgent(P2_IDS.harborOps, 200),
    usageAgent(P2_IDS.harborWait, 180),
    usageAgent(P2_IDS.meadowLan, 150),
    usageAgent(P2_IDS.meadowOps, 100),
    usageAgent(P2_IDS.harborMgr, 400)
  ]
}
const VERSION = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')).version

const probe = `window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message)));addEventListener('unhandledrejection',e=>parent.postMessage(JSON.stringify({name:new URLSearchParams(location.search).get('name'),error:String(e.reason&&e.reason.stack||e.reason)}),'*'));
(async()=>{
 const q=new URLSearchParams(location.search),name=q.get('name'),wait=ms=>new Promise(r=>setTimeout(r,ms));
 const rest=async()=>{for(const t=Date.now();!window.botControlMap||window.botControlMap.state.moving;await wait(40))if(Date.now()-t>20000)throw Error('the map did not come to rest in 20 s')};
 const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],r=el=>el.getBoundingClientRect();
 const out={name,width:innerWidth};
 // The bot map (map3d.js state): its lines; a free spot on one, in page px; a press there; the shown bot cards.
 const M=()=>window.botControlMap.state,lines=()=>M().lines.map(l=>l.key).sort();
 const linePoint=k=>{const l=M().lines.find(l=>l.key===k&&l.ends),m=r($('#map'));if(!l)return null;const [a,b]=l.ends;
  for(let i=4;i<37;i++){const t=(i%2?20-i/2:20+i/2)/40,x=m.left+a[0]+(b[0]-a[0])*t,y=m.top+a[1]+(b[1]-a[1])*t;if(document.elementFromPoint(x,y)===$('#map')&&M().lines.every(o=>o===l||o.key===k||!o.ends||gap(o.ends,x-m.left,y-m.top)>16))return {x,y}}return null},
  gap=([p,q],x,y)=>{const dx=q[0]-p[0],dy=q[1]-p[1],t=Math.max(0,Math.min(1,((x-p[0])*dx+(y-p[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-p[0]-dx*t,y-p[1]-dy*t)};
 const point=(type,p,on=$('#map'))=>on.dispatchEvent(new PointerEvent(type,{clientX:p.x,clientY:p.y,button:0,pointerId:1,pointerType:'mouse',bubbles:true}));
 const mapPress=p=>{point('pointermove',p);point('pointerdown',p);point('pointerup',p)};
 const shownBots=()=>$('#map').hidden?$$('.bl-entry').map(e=>e.dataset.row).sort():$$('#map .node[data-bot]').filter(n=>n.offsetWidth&&getComputedStyle(n).visibility!=='hidden').map(n=>n.dataset.bot).filter(b=>b!=='ME').sort();
 const groupNames=()=>$$('#map .gl').filter(e=>e.offsetWidth&&getComputedStyle(e).visibility!=='hidden').map(e=>e.grp.grp).sort();
 for(let i=0;i<100&&!$('.tasks');i++)await wait(50);
 await wait(150);
 // Limits are expandable rows. Each drawer repeats the tightest limit and shows all other current readings.
 if(name.startsWith('usage')){
  for(let i=0;i<60&&!$('#usage .u-tb');i++)await wait(50);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  const table=()=>$('#usage .u-tb'),rows=()=>$$('#usage .u-tb [data-uexpand]');
  const css=getComputedStyle(table());
  out.table={border:[css.borderTopWidth,css.borderTopStyle],radius:css.borderTopLeftRadius,shadow:css.boxShadow,bgImg:css.backgroundImage};
  out.cols=[];
  for(const id of rows().map(e=>e.dataset.uexpand)){
   const button=()=>rows().find(e=>e.dataset.uexpand===id);
   const c=button(),b=r(c),cs=getComputedStyle(c),cell=c.querySelector('.u-ag-cell'),lim=c.querySelector('.u-k-l');
   const col={p:id,header:txt(cell.querySelector('b')),plan:txt(cell.querySelector('small')),mark:!!cell.querySelector('.u-mark .ai-mark'),
    left:Math.round(b.left),top:Math.round(b.top),bottom:Math.round(b.bottom),pad:[parseFloat(cs.paddingTop),parseFloat(cs.paddingLeft)],
    grid:[Math.round(r(cell).left),Math.round(r(lim).left),Math.round(r(lim).top-r(cell).bottom)],
    initial:c.ariaExpanded,primary:txt(lim.querySelector('.u-lt span')),pct:txt(lim.querySelector('b')),
    shown:[...lim.querySelectorAll('.u-lim-item')].map(e=>[txt(e.querySelector('.u-lt span')),txt(e.querySelector('.u-lt b'))]),
    other:[...c.querySelectorAll('.u-k-o .u-o-ln')].map(txt)};
   c.click();
   const drawer=button().nextElementSibling;
   col.expanded=button().ariaExpanded;col.drawer=drawer?.dataset.uexpBody;
   col.bars=[...drawer.querySelectorAll('.u-dt-lim')].map(e=>[txt(e.querySelector('.u-lt span')),txt(e.querySelector('.u-lt b')),e.querySelector('i').style.width]);
   col.detail=txt(drawer.querySelector('dl'));
   col.overflow=table().scrollWidth-table().clientWidth;
   button().click();col.closed=button().ariaExpanded==='false'&&!button().nextElementSibling;
   out.cols.push(col);
  }
  out.legCols=$$('#usage .u-leg-col').map(c=>({prov:c.dataset.prov||'',head:txt(c.querySelector('.u-leg-h > span:nth-child(2)')),
   genericMark:!!c.querySelector('.u-leg-h [data-fallback] .u-init'),
   rows:[...c.querySelectorAll('.u-leg-row')].map(e=>({n:txt(e.querySelector('.u-leg-n')),v:txt(e.querySelector('.u-leg-v'))}))}));
  if(name.startsWith('usage-097')){
   const snapRange=()=>({
    btns:$$('#usage .seg [data-urange]').map(b=>({val:b.dataset.urange,text:txt(b),checked:b.getAttribute('aria-checked')})),
    modelHead:txt($('#usage .u-chart .u-h4 .mut')),
    emptyModel:txt($('#usage .u-chart .u-empty')),
    emptyAgent:txt($('#usage .u-by .u-empty')),
    svgAria:$('#usage .u-chart svg')?.getAttribute('aria-label')||'',
    xLabels:$$('#usage .u-chart svg text.ax[text-anchor="middle"]').map(t=>{const b=r(t);return {text:txt(t),now:t.classList.contains('now'),left:Math.round(b.left),right:Math.round(b.right)}}),
    barTitles:$$('#usage .u-chart svg rect.b title').map(t=>t.textContent||''),
    agentTips:$$('#usage .u-ag').map(e=>e.title),
    period:txt($('#usage .u-tb .th .u-k-v')),
    allocation:txt($('#usage .u-leg-col[data-prov=antigravity] .u-leg-v')),
    allocationTip:$('#usage .u-leg-col[data-prov=antigravity] .u-leg-row')?.title,
    pageOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
   });
   out.init=snapRange();
   if(name==='usage-097-rolling'||name==='usage-097-narrow'||name==='usage-097-empty'){
    $('#usage [data-urange="7d"]')?.click();await wait(50);
    out.after7d=snapRange();
    $('#usage [data-urange="24h"]')?.click();await wait(50);
    out.after24h=snapRange();
   }
  }
  out.agents=$$('#usage .u-ag').map(e=>{const bi=e.querySelector('.u-bar i');return {who:txt(e.querySelector('.who')),v:txt(e.querySelector('.v')),
   other:e.classList.contains('other'),barW:e.querySelector('.u-bar')?.style.width||'',barBg:bi?getComputedStyle(bi).backgroundColor:'',
   share:txt(e.querySelector('.u-other-share')),sub:txt(e.querySelector('.u-other-sub')),tip:e.title}});
  out.overflow=table().scrollWidth-table().clientWidth;out.pageOverflow=document.documentElement.scrollWidth-document.documentElement.clientWidth;
  out.barFill=$$('#usage .u-tb .u-pbar i').map(i=>r(i).height===6&&r(i).width>0&&getComputedStyle(i).backgroundColor!=='rgba(0, 0, 0, 0)');
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 // 0.9.9: closed/handed-on failed workers drop card ✕ and Needs you, keep failure history + report title, and react to live Done.
 if(name==='v99'){
  for(let i=0;i<80&&!$('#map .node.me,.bl-home');i++)await wait(40);
  await wait(200);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  takePrefs({motion:paused?'on':'off'});await wait(60);
  const giftCard=$('#map .node[data-bot="BERTH-GIFT-CARDS"]');
  const devCard=$('#map .node[data-bot="BOAT-REPAIRS"]');
  out.before={
   giftAttHidden:!!giftCard?.querySelector('.att')?.hidden,
   giftAttText:txt(giftCard?.querySelector('.att')),
   giftStateAttn:!!giftCard?.classList.contains('st-attention'),
   giftToday:txt(giftCard?.querySelector('.today')),
   devAttHidden:!!devCard?.querySelector('.att')?.hidden,
   devAttText:txt(devCard?.querySelector('.att'))
  };
  giftCard.querySelector('.face')?.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
  await wait(350);
  const pk=$('#peek');
  out.peek={
   hidden:!!pk?.hidden,
   text:txt(pk),
   redCount:pk?pk.querySelectorAll('.fail,.w-fail').length:0
  };
  giftCard.querySelector('.face').click();await wait(120);
  out.detail={
   hasAttentionSec:!!$('#detail .s-attention'),
   activityText:txt($('#detail .s-activity'))
  };
  $('#d-close')?.click();await wait(80);
  $('#tab-now').click();await wait(80);
  const closedFold=$('[data-sec="now:closed"] .fold');
  if(closedFold&&closedFold.getAttribute('aria-expanded')==='false'){closedFold.click();await wait(80);}
  $('#now .task[data-bot="BERTH-GIFT-CARDS"][data-number="11"] .main')?.click();await wait(80);
  $('#now .task[data-bot="BERTH-GIFT-CARDS"][data-number="12"] .main')?.click();await wait(80);
  const row11=$('#now .task[data-bot="BERTH-GIFT-CARDS"][data-number="11"]');
  const row12=$('#now .task[data-bot="BERTH-GIFT-CARDS"][data-number="12"]');
  out.work={
   attnCount:txt($('.sum.k-attention .n')),
   needsTasks:$$('.grp.g-needs .task').map(el=>el.dataset.bot+'#'+el.dataset.number),
   chip11:txt(row11?.querySelector('.chip.resolved')),
   chip12:txt(row12?.querySelector('.chip.resolved')),
   detail11:txt(row11?.querySelector('.xb')),
   detail12:txt(row12?.querySelector('.xb'))
  };
  $('#tab-map').click();await wait(80);
  const itemsAfter=window.__snap.items.map(it=>it[0]==='BOAT-REPAIRS'&&it[1]===300?[it[0],it[1],'done',it[3],it[4],it[5],{...it[6],closedAt:Date.now()-1000}]:it);
  window.__live({items:itemsAfter});await wait(120);
  const devAttHidden=!!$('#map .node[data-bot="BOAT-REPAIRS"] .att')?.hidden;$('#tab-now').click();await wait(80); // the Work list is drawn when it shows
  out.afterLive={devAttHidden,
   attnCount:txt($('.sum.k-attention .n'))
  };
  out.errors=window.__errors;
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 // Schema 2 (UUID bot.id + meta) keeps current Harbor screen working, brings the bot chosen before back, and separates HELPER/HARBOR-HELPER/MEADOW-HELPER in Usage.
 if(name==='phase1'){
  for(let i=0;i<80&&!$('#map .node.me,.bl-home');i++)await wait(40);
  await wait(200);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  const mapBots=shownBots();
  const mgrEl=$('#map .node[data-bot="22222222-2222-4222-8222-000000000001"]');
  const opsEl=$('#map .node[data-bot="22222222-2222-4222-8222-000000000002"]');
  const laptopEl=$('#map .node[data-bot="22222222-2222-4222-8222-000000000003"]');
  const detailTitle=txt($('#d-title'));
  const usageRows=$$('#usage .u-ag').map(e=>({who:txt(e.querySelector('.who')),v:txt(e.querySelector('.v'))}));
  const st=window.BotState.deriveState(window.__snap,Date.now(),new Set());
  out.mapBots=mapBots;
  out.mgrName=txt(mgrEl?.querySelector('.name'));
  out.opsName=txt(opsEl?.querySelector('.name'));
  out.laptopName=txt(laptopEl?.querySelector('.name'));
  out.detailTitle=detailTitle;
  out.usageRows=usageRows;
  out.projects={
    shared:{bots:st.projects.shared.bots.length,working:st.projects.shared.workingCount,decisions:st.projects.shared.decisionCount},
    harbor:{bots:st.projects.harbor.bots.length,working:st.projects.harbor.workingCount,decisions:st.projects.harbor.decisionCount},
    meadow:{bots:st.projects.meadow.bots.length,working:st.projects.meadow.workingCount,decisions:st.projects.meadow.decisionCount}
  };
  out.errors=window.__errors;
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 // Phase 2: dual projects (Harbor + Meadow), 3 switch methods, scoping, Meadow black badge, new bots, narrow overflow fix.
 if(name.startsWith('phase2')){
  for(let i=0;i<80&&!$('#map .node.me,.bl-home');i++)await wait(40);
  await wait(250);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  const curProj=()=>$('#ptab-meadow')?.getAttribute('aria-selected')==='true'?'meadow':'harbor';
  const badgeStyle=()=>{
   const b=$('#ptab-meadow .logo-badge'),img=$('#ptab-meadow .logo-img');
   return {bg:b?getComputedStyle(b).backgroundColor:'',op:b?+getComputedStyle(b).opacity:0,imgOp:img?+getComputedStyle(img).opacity:0};
  };
  const textBottom=el=>{
   if(!el)return null;
   const rg=document.createRange();rg.selectNodeContents(el);
   const q=[...rg.getClientRects()].filter(b=>b.width>0.5&&b.height>0.5);
   return q.length?+q[0].bottom.toFixed(1):null;
  };
  out.init={
   project:curProj(),
   title:document.title,
   brand:txt($('.brand-name')),
   headerBaseline:{brand:textBottom($('.brand-name')),ver:textBottom($('#ver')),live:textBottom($('#live .lv'))},
   sumMap:txt($('#sum-map')),
   shared:$('#map').hidden?shownBots():['ME',...M().cards.filter(c=>c.side===0&&c.id!=='ME').sort((a,b)=>a.y-b.y).map(c=>c.id)],
   ownerDec:txt($('#map .node.me .me-d')),
   pmetaHarbor:txt($('#pmeta-harbor')),
   pmetaMeadow:txt($('#pmeta-meadow')),
   meadowBadgeUnselected:badgeStyle(),
   workStrip:$$('#work-strip .ws-chip').map(c=>{const wt=c.querySelector('.ws-t');return {bot:c.dataset.bot,title:txt(wt),shared:!!c.querySelector('.ws-sh'),clipped:wt?wt.scrollWidth>wt.clientWidth+1:false}}),
   agentBarLefts:[...new Set($$('#usage .u-ag .u-bar').map(e=>Math.round(r(e).left)))],
   botNames:$$('#usage .u-ag[data-ubot]').map(e=>[txt(e.querySelector('.who span')),e.title,e.ariaLabel]),
   agentNameClipped:$$('#usage .u-ag .who span').filter(s=>s.scrollWidth>s.clientWidth+1).map(txt),
   agentBarSegs:$$('#usage .u-ag:not(.other) .u-bar').map(b=>b.querySelectorAll('i').length),
   refNoteRight:(()=>{const n=$('#usage .u-ref-note');return n&&!n.hidden?Math.round(r(n).right-document.documentElement.clientWidth):null})(),
   pageOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
  };
  if(name==='phase2-restore'||name==='phase2-light'){
   // 0.10.2: a tab press glides the strip over (SWIPE.anim 360 ms), so read after it has arrived.
   if(name==='phase2-light'){$('#ptab-meadow').click();await wait(560);out.meadowBadgeSelected=badgeStyle();}
   out.errors=window.__errors.slice();
   parent.postMessage(JSON.stringify(out),'*');return;
  }
  if(name==='phase2-narrow'){
   $('#ptab-meadow').click();await wait(560);
   out.afterMeadow={
    project:curProj(),
    meadowBots:shownBots(),
    pageOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    refNoteRight:(()=>{const n=$('#usage .u-ref-note');return n&&!n.hidden?Math.round(r(n).right-document.documentElement.clientWidth):null})()
   };
   out.errors=window.__errors.slice();
   parent.postMessage(JSON.stringify(out),'*');return;
  }
  // Click the owner -> Work tab shows global decisions across Harbor + Meadow.
  $('#map .node.me .face').click();await wait(120);
  out.ownerClick={
   tab:$('.tabs [role=tab][aria-selected=true]')?.id,
   scopeBar:txt($('#now .scope-bar')),
   decisionBots:$$('#now .tasks .task.k-decision').map(t=>t.dataset.bot).sort()
  };
  $('#tab-map').click();await wait(120);
  // Switch 1: click Meadow project tab.
  const mapTop=r($('#map')).top;
  $('#ptab-meadow').click();await wait(1500);
  out.afterClickMeadow={
   project:curProj(),
   sumMap:txt($('#sum-map')),
   meadowBadgeSelected:badgeStyle(),
   mapStayedPut:Math.abs(r($('#map')).top-mapTop)<=1,
   bots:shownBots(),
   groups:groupNames(),
   workStrip:$$('#work-strip .ws-chip').map(c=>({bot:c.dataset.bot,shared:!!c.querySelector('.ws-sh')})),
   savedProject:window.__uiSaved?.project||null
  };
  // Check Work tab scoping on Meadow (Meadow + Shared only, no Harbor items).
  $('#tab-now').click();await wait(100);
  out.meadowWork={
   taskBots:$$('#now .tasks .task').map(t=>t.dataset.bot).sort(),
   sharedTags:$$('#now .tasks .task .sh-tag').length
  };
  $('#tab-map').click();await wait(100);
  // Switch 2: Shift+ArrowLeft back to Harbor, and verify typing guard inside an <input>.
  // 0.10.2: switches glide (SWIPE.anim 360 ms); read after they arrive.
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',shiftKey:true,bubbles:true,cancelable:true}));await wait(520);
  const afterShiftLeft=curProj();
  const inp=document.createElement('input');document.body.append(inp);inp.focus();
  inp.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true,cancelable:true}));await wait(80);
  const afterTypingShiftRight=curProj();
  inp.remove();
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true,cancelable:true}));await wait(520);
  const afterShiftRight=curProj();
  out.keyboard={afterShiftLeft,afterTypingShiftRight,afterShiftRight};
  // Switch 3: a light sideways swipe over the map, back to Harbor.
  for(let i=0;i<8;i++)$('#map').dispatchEvent(new WheelEvent('wheel',{deltaX:-20,bubbles:true,cancelable:true}));await wait(500);
  out.afterSwipe=curProj();
  // Map drag non-conflict: pointer drag inside #map must not switch project tab.
  const mr=r($('#map'));
  $('#map').dispatchEvent(new PointerEvent('pointerdown',{clientX:mr.left+mr.width*0.5,clientY:mr.top+mr.height*0.6,button:0,pointerId:1,bubbles:true}));
  $('#map').dispatchEvent(new PointerEvent('pointermove',{clientX:mr.left+mr.width*0.5+140,clientY:mr.top+mr.height*0.6,button:0,pointerId:1,bubbles:true}));
  $('#map').dispatchEvent(new PointerEvent('pointerup',{clientX:mr.left+mr.width*0.5+140,clientY:mr.top+mr.height*0.6,button:0,pointerId:1,bubbles:true}));
  await wait(80);
  out.afterDrag=curProj();
  // Live new-bot arrival: Barn (MEADOW-VISITORS, MEADOW-MARKET), Meadow Ungrouped, Harbor Ungrouped, and Shared Ungrouped with missing icon.
  const nextMeta={
   ...window.__snap.meta,
   ['33333333-3333-4333-8333-000000000006']:{id:'33333333-3333-4333-8333-000000000006',name:'MEADOW-VISITORS',display:'Visitors',project:'meadow',group:'barn',place:'barn',role:'member',side:null,icon:'life-buoy',folder:'meadow-visitors',remote:false,order:30},
   ['33333333-3333-4333-8333-000000000007']:{id:'33333333-3333-4333-8333-000000000007',name:'MEADOW-MARKET',display:'Market',project:'meadow',group:'barn',place:'barn',role:'member',side:null,icon:'briefcase',folder:'meadow-market',remote:false,order:31},
   ['33333333-3333-4333-8333-000000000008']:{id:'33333333-3333-4333-8333-000000000008',name:'MEADOW-NEW-BOT',display:'New Bot',project:'meadow',group:'ungrouped',place:'ungrouped',role:'member',side:null,icon:'unknown-icon',folder:'meadow-new-bot',remote:false,order:40},
   ['22222222-2222-4222-8222-000000000009']:{id:'22222222-2222-4222-8222-000000000009',name:'HARBOR-NEW-BOT',display:'New Bot',project:'harbor',group:'ungrouped',place:'ungrouped',role:'member',side:null,icon:'',folder:'harbor-new-bot',remote:false,order:40},
   ['99999999-9999-4999-8999-000000000001']:{id:'99999999-9999-4999-8999-000000000001',name:'MYSTERY-BOT',display:'Mystery Bot',project:'shared',group:'ungrouped',place:'ungrouped',role:'member',side:null,icon:'',folder:'mystery-bot',remote:false,order:50}
  };
  const nextPlaces={...window.__snap.places,['33333333-3333-4333-8333-000000000006']:'barn',['33333333-3333-4333-8333-000000000007']:'barn',['33333333-3333-4333-8333-000000000008']:'ungrouped',['22222222-2222-4222-8222-000000000009']:'ungrouped',['99999999-9999-4999-8999-000000000001']:'ungrouped'};
  window.__live({bots:Object.keys(nextMeta),meta:nextMeta,places:nextPlaces,icons:{...window.__snap.icons}});await wait(160);
  await wait(300);const harborGroups=groupNames();
  const sharedUngrouped=$$('#map .node[data-bot="99999999-9999-4999-8999-000000000001"]').map(n=>({id:n.dataset.bot,name:txt(n.querySelector('.name')),hasSvg:!!n.querySelector('svg.ico')}));
  $('#ptab-meadow').click();await wait(1500);
  const meadowGroups=groupNames();
  const meadowNewBotIcon=!!$('#map .node[data-bot="33333333-3333-4333-8333-000000000008"] img.bav[data-art="icon-meadow"]');
  out.newBots={harborGroups,meadowGroups,sharedUngrouped,meadowNewBotIcon};
  out.errors=window.__errors.slice();
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='v91'||name==='v91-narrow'){
  for(let i=0;i<80&&(!$('#map .node.me,.bl-home')||!$('#usage .u-legend-grid'));i++)await wait(40);
  await wait(200);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  // Usage legend & token-kinds geometry (before any clicks, at rest)
  const legCols=$$('#usage .u-leg-col').map(c=>{
   const b=r(c);
   const rows=[...c.querySelectorAll('.u-leg-row')].map(el=>({
    n:txt(el.querySelector('.u-leg-n')),v:txt(el.querySelector('.u-leg-v')),
    h:Math.round(r(el).height),vRight:Math.round(r(el.querySelector('.u-leg-v')).right)
   }));
   return {prov:c.dataset.prov,head:txt(c.querySelector('.u-leg-h > span:nth-child(2)')),total:txt(c.querySelector('.u-leg-h-v')),left:Math.round(b.left),top:Math.round(b.top),width:Math.round(b.width),rows};
  });
  const splitRows=$$('#usage .u-split .u-sk').map(el=>({
   l:txt(el.querySelector('.u-sk-l')),v:txt(el.querySelector('.u-sk-v')),
   mut:el.classList.contains('u-sk-mut'),tip:el.title,
   top:Math.round(r(el).top),h:Math.round(r(el).height)
  }));
  out.usage={
   subCount:$$('#usage .u-sub').length,
   footCount:$$('#usage .u-foot').length,
   hasBlurb:$('#usage').textContent.includes('Tokens the agents used'),
   hasAbout:$('#usage').textContent.includes('About these numbers'),
   hasNotInBars:$('#usage').textContent.includes('(not in the bars)'),
   refBtn:(()=>{const b=$('#usage-refresh'),h=$('#u-title');return b&&h?{nextToTitle:Math.round(r(b).left-r(h).right),tip:b.title,aria:b.getAttribute('aria-label')}:null})(),
   legCols,splitRows,
   pageOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
  };
  if(name==='v91-narrow'){out.errors=window.__errors.slice();parent.postMessage(JSON.stringify(out),'*');return}
  // Usage refresh button: spins while reading, sends ONLY usage {force:true}, updates tooltip; then failure note!
  window.__allReqs=[];
  window.__usageMode='refresh';
  $('#usage-refresh').click();await wait(25);
  const spinDuring=$('#usage-refresh')?.classList.contains('spin');
  const busyDuring=$('#usage-refresh')?.getAttribute('aria-busy');
  const disabledDuring=!!$('#usage-refresh')?.disabled;
  await wait(160);
  const tipAfter=$('#usage-refresh')?.title||'';
  const reqsAfterOk=(window.__allReqs||[]).slice();
  // Failure case: shows short note next to button and preserves existing chart data
  window.__allReqs=[];
  window.__usageMode='fail';
  $('#usage-refresh').click();await wait(120);
  out.usageRefresh={
   spinDuring,busyDuring,disabledDuring,
   spinAfter:$('#usage-refresh')?.classList.contains('spin'),
   tipBefore:out.usage.refBtn?.tip||'',tipAfter,reqsAfterOk,
   failNote:txt($('#usage .u-ref-err')),
   failSpin:$('#usage-refresh')?.classList.contains('spin'),
   modelsKept:$$('#usage .u-leg-row').length
  };
  // Owner element (0.9.2): 0.9.0 round photo + Owner inside a rectangular outline border (not a bot card),
  // pending decision line shown below the border only when pending, plus gaps & cross-bot linked worker check.
  takePrefs({motion:paused?'on':'off'});await wait(30); // deterministic poses
  const owner=$('#map .node.me'),mgr=$('#map .node[data-bot="SAM"]'),ops=$('#map .node[data-bot="HELPER"]'),idleCard=$('#map .node[data-bot="TUGBOAT"]');
  const ownerSnap=()=>{
   const bx=owner.querySelector('.me-box'),av=owner.querySelector('.av'),dm=owner.querySelector('.me-d');
   const bxR=bx?r(bx):null,dmR=dm&&!dm.hidden?r(dm):null;
   return {
    name:txt(owner.querySelector('.me-t b')),
    d:txt(dm),
    dHidden:!!dm?.hidden,
    dInBox:!!(dmR&&bxR&&dmR.bottom<=bxR.bottom&&dmR.top>r(owner.querySelector('.me-t')).top),
    hasDec:owner.classList.contains('has-dec'),
    hasCardRows:owner.querySelectorAll('.cr1,.cr3').length,
    nodeBg:getComputedStyle(owner).backgroundColor,
    nodeBorder:getComputedStyle(owner).borderTopWidth,
    boxBg:bx?getComputedStyle(bx).backgroundColor:null,
    boxBorder:bx?getComputedStyle(bx).borderTopWidth:null,
    boxBorderStyle:bx?getComputedStyle(bx).borderTopStyle:null,
    boxRadius:bx?getComputedStyle(bx).borderTopLeftRadius:null,
    boxShadow:bx?getComputedStyle(bx).boxShadow:null,
    avW:av?Math.round(av.offsetWidth):0,
    avH:av?Math.round(av.offsetHeight):0,
    avRadius:av?getComputedStyle(av).borderTopLeftRadius:null,
    avHalo:av?getComputedStyle(av).boxShadow:null,
    hasNoPendingText:$('#mapview').textContent.includes('No pending decisions'),
    aria:owner.querySelector('.face').getAttribute('aria-label'),
    w:Math.round(owner.offsetWidth),h:Math.round(owner.offsetHeight),roomH:Math.round(owner.offsetHeight),mgrTop:Math.round(r(mgr).top),
    boxW:bx?Math.round(bx.offsetWidth):0,boxH:bx?Math.round(bx.offsetHeight):0,
    idleW:Math.round(idleCard.offsetWidth)
   };
  };
  await rest();
  const owner1=ownerSnap();
  // Cross-bot linked worker: HELPER is active (1 Worker), Manager is IDLE (not active)
  out.crossWorker={
   opsActive:ops.classList.contains('active'),
   opsRow:txt(ops.querySelector('.cr3')),
   mgrActive:mgr.classList.contains('active'),
   mgrRow:txt(mgr.querySelector('.cr3'))
  };
  // Check Work tab detail for Manager #13 shows "by Ops"
  $('#tab-now').click();await wait(60);
  $('#now .tasks .task[data-bot="SAM"][data-number="13"] .main')?.click();await wait(120);
  out.crossWorker.mgrDetailWorker=txt($('#now .tasks .task[data-bot="SAM"][data-number="13"] .wk'));
  $('#tab-map').click();await wait(80);
  // Owner -> bot prompt lines: HELPER|ME and ME|SAM present, HELPER|ME heavier than ME|SAM, hover tooltip + click Activity filter
  const wt=k=>window.BotState.mapEdges(data.bots,flows,[],Date.now(),0).find(e=>e.key===k)?.w||0,epOps=linePoint('HELPER|ME');
  let ownerLine={edges:lines(),wOps:wt('HELPER|ME'),wMgr:wt('ME|SAM'),hasPt:!!epOps};
  if(epOps){
   point('pointermove',epOps);await wait(250);
   ownerLine.hovered=hoverEdge?.key||null;
   ownerLine.tipText=txt($('#edge-tip'));
   mapPress(epOps);await wait(300);
   // A decision waits on this line: a press shows it. Without one it opens what the two said.
   ownerLine.press=[txt($('#d-title')),!!$('#detail .s-attention'),!!$('#detail .pair-bar')];openEdgeActivity({key:'HELPER|ME',a:'ME',b:'HELPER'});await wait(300);
   ownerLine.detailTitle=txt($('#d-title'));
   ownerLine.pairBar=txt($('#detail .pair-bar'));
   ownerLine.promptRows=$$('#detail .s-activity .tline .drow .ttl').map(txt);
   // Every side panel section folds (Needs attention, Now, Queue, Activity)!
   const fSec=s=>$('#detail .s-'+s+' .fold'),fBody=s=>$('#detail .s-'+s+' .fold-body');
   const allFold={
    secs:$$('#detail .fold-sec').map(e=>e.dataset.fold),
    init:['attention','now','queue','activity'].map(s=>fSec(s)?.getAttribute('aria-expanded')),
    queueInitRows:$$('#detail .s-queue .drows>li').length,
    queueMoreBtn:txt($('#detail .s-queue .more.inline'))
   };
   // Queue starts closed. Open it before checking the saved folds.
   fSec('queue').click();await wait(300);
   fSec('attention').click();fSec('queue').click();await wait(20);
   allFold.afterCollapse={
    attExp:fSec('attention')?.getAttribute('aria-expanded'),attShut:fBody('attention')?.classList.contains('shut'),attInert:fBody('attention')?.inert,
    qExp:fSec('queue')?.getAttribute('aria-expanded'),qShut:fBody('queue')?.classList.contains('shut'),qInert:fBody('queue')?.inert
   };
   // Switch to SAM and back to HELPER: collapsed state persists via ui.open
   $('#map .node[data-bot="SAM"] .face').click();await wait(40);
   $('#map .node[data-bot="HELPER"] .face').click();await wait(40);
   allFold.persisted={
    attExp:fSec('attention')?.getAttribute('aria-expanded'),attShut:fBody('attention')?.classList.contains('shut'),
    qExp:fSec('queue')?.getAttribute('aria-expanded'),qShut:fBody('queue')?.classList.contains('shut')
   };
   // Re-open Queue and click "Show 2 more"
   fSec('queue').click();await wait(20);
   $('#detail .s-queue .more.inline')?.click();await wait(20);
   allFold.queueAfterMore=$$('#detail .s-queue .drows>li').length;
   fSec('attention').click();await wait(20);
   out.allFold=allFold;
   $('#detail .x').click();await wait(40);
  }
  // Live comet from the owner -> Ops when a new prompt arrives (re-enable motion first).
  takePrefs({motion:paused?'on':'off'});await wait(20);
  const newPrompt={id:'p:v91-live',a:'ME',b:'HELPER',time:Date.now(),title:'Live prompt comet test',kind:4,waiting:false,inferred:false,answered:0,body:'Live prompt comet test'};
  window.__live({flows:[newPrompt,...window.__snap.flows]});await wait(60);
  ownerLine.livePulses=M().comets;
  takePrefs({motion:paused?'on':'off'});await wait(20);
  // Clear pending decision -> pending line disappears, no "No pending decisions" text; 0.10.3: its room stays
  const itemsNoDec=window.__snap.items.filter(i=>i[2]!=='needs_you');
  window.__live({items:itemsNoDec});await wait(80);
  await rest();
  const owner0=ownerSnap();
  out.owner={withDec:owner1,withoutDec:owner0};
  out.ownerLine=ownerLine;
  out.errors=window.__errors.slice();
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='v89'){
  for(let i=0;i<80&&!$('#map .node.me,.bl-home');i++)await wait(40);
  await wait(250);
  const txt=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  const reqs=()=>window.__reqs||[];
  takePrefs({motion:paused?'on':'off'});await wait(30); // deterministic poses
  // Manager: no .tag-c, enlarged name, aria-label retains Coordinator, IDLE uppercase bold when idle,
  // and 0.9.0 "1 Waiting" badge with visible space and capitalized status word.
  const mgr=$('#map .node[data-bot="SAM"]'),mb=$('#map .node[data-bot="LAPTOP"]'),opsEl=$('#map .node[data-bot="HELPER"]');
  const otherCard=$$('#map .c3[data-step="0"]:not(.m3):not(.me3) .node[data-bot]').find(e=>getComputedStyle(e).visibility!=='hidden'&&data.meta[e.dataset.bot]?.role==='member'); // an ordinary bot's whole card
  const mgrAtt=mgr.querySelector('.att');
  out.mgr={
   tagC:$$('#map .tag-c').length,
   nameSize:parseFloat(getComputedStyle(mgr.querySelector('.name')).fontSize),
   otherSize:parseFloat(getComputedStyle(otherCard.querySelector('.name')).fontSize),
   aria:mgr.querySelector('.face').getAttribute('aria-label'),
   idle:txt(mgr.querySelector('.idle-l')),
   idleWeight:parseInt(getComputedStyle(mgr.querySelector('.idle-l')).fontWeight,10),
   attText:txt(mgrAtt),
   attInnerText:(mgrAtt?.innerText||'').replace(/\\s+/g,' ').trim(),
  };
  // Laptop shows Last seen, and its line to Ops.
  out.laptop={
   state:txt(mb.querySelector('.seen-l')),
   hasEdge:lines().includes('HELPER|LAPTOP')
  };
  // Hover card for Laptop says it runs on the Laptop.
  mb.querySelector('.face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(360);
  out.laptop.peekText=txt($('#peek'));
  $('#map').dispatchEvent(new PointerEvent('pointerleave'));await wait(60);
  // Part J + L: counted & capitalised "● 2 Chats | ● 2 Workers" on PIER-WEIGHER, clicking opens Orca directly without opening #detail.
  const prNode=$('#map .node[data-bot="PIER-WEIGHER"]');
  const prBtns=[...prNode.querySelectorAll('.ses .sl')].map(b=>({text:txt(b),act:b.dataset.act,token:b.dataset.token||'',id:b.dataset.id||''}));
  const reqBefore=reqs().length;
  prNode.querySelector('.ses .sl[data-act="chat"]').click();await wait(50);
  const detAfterChat=!$('#detail').classList.contains('empty');
  prNode.querySelector('.ses .sl[data-act="worker"]').click();await wait(50);
  const detAfterWorker=!$('#detail').classList.contains('empty');
  out.sessions={
   btns:prBtns,
   reqs:reqs().slice(reqBefore),
   detAfterChat,detAfterWorker
  };
  // Part A: Hover card rows open Orca directly + clickable attention badges (1 item -> openItem, >1 items -> detail panel).
  prNode.querySelector('.face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(360);
  const pkBtns=$$('#peek .pk-btn').map(b=>({act:b.dataset.act,text:txt(b.querySelector('.t')),hasArr:!!b.querySelector('.pk-arr')}));
  const pkReqBefore=reqs().length;
  $('#peek .pk-btn[data-act="chat"]').click();await wait(50);
  const pkChatReq=reqs().slice(pkReqBefore);
  // Open peek again and click running worker row -> openWorker
  prNode.querySelector('.face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(360);
  const pkWBefore=reqs().length;
  $('#peek .pk-btn[data-act="worker"]').click();await wait(50);
  const pkWorkReq=reqs().slice(pkWBefore);
  // Click single-item attention badge on BOAT-REPAIRS (1 decision) -> openItem, no #detail
  const attBefore=reqs().length;
  $('#map .node[data-bot="BOAT-REPAIRS"] .att').click();await wait(50);
  const attOne={reqs:reqs().slice(attBefore),detailOpen:!$('#detail').classList.contains('empty')};
  // Click multi-item attention badge on CREW-ROSTERS (2 waiting) -> opens #detail at Queue
  $('#map .node[data-bot="CREW-ROSTERS"] .att').click();await wait(80);
  const attMany={detailOpen:!$('#detail').classList.contains('empty'),title:txt($('#d-title')),hasQueue:!!$('#detail .s-queue')};
  $('#detail .x').click();await wait(40);
  out.partA={pkBtns,pkChatReq,pkWorkReq,attOne,attMany};
  // Part B: Active Work strip (<= 5 chips, original language, hover dims & puts step numbers & breadcrumb, click opens item).
  const chips=$$('#work-strip .ws-chip');
  const stripH=Math.round(r($('#work-strip')).height);
  const giftChip=chips.find(c=>c.dataset.number==='42');
  giftChip.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(40);
  const workHover={
   chipCount:chips.length,stripH,
   title:txt(giftChip.querySelector('.ws-t')),
   crumb:txt($('#ws-crumb')),
   lit:$$('#map .c3:not(.dim) .node[data-bot]').map(n=>n.dataset.bot).sort(),
   dimCount:$$('#map .c3.dim').length,
   stepBadges:$$('#map .c3 > .step-num').map(s=>[s.parentElement.querySelector('.node')?.dataset.bot,s.textContent]).sort()
  };
  const wsBefore=reqs().length;
  giftChip.click();await wait(50);
  workHover.clickReqs=reqs().slice(wsBefore);
  $('#work-strip').dispatchEvent(new PointerEvent('pointerleave'));await wait(30);
  workHover.afterLeaveSteps=$$('#map .c3 > .step-num').length;
  out.partB=workHover;
  // Part E: Line hover hit-test + tooltip + click opens Activity filtered to pair + Show all clears.
  $('#map').dispatchEvent(new PointerEvent('pointerleave'));await wait(30);
  const ep=linePoint('BERTH-GIFT-CARDS|SAM');
  point('pointermove',ep);await wait(250);
  const lineHover={
   edge:hoverEdge?.key,
   tipShown:!!$('#edge-tip')&&!$('#edge-tip').hidden,
   tipText:txt($('#edge-tip'))
  };
  // Check open question on BERTH-GIFT-CARDS|PIER-WEIGHER line too
  point('pointermove',linePoint('BERTH-GIFT-CARDS|PIER-WEIGHER'));await wait(250);
  lineHover.qTipText=txt($('#edge-tip'));
  // Click the Manager <-> Gift Cards line -> opens Activity filtered to pair
  mapPress(ep);await wait(300);
  lineHover.pairBar=txt($('#detail .pair-bar'));
  lineHover.filteredMsgs=$$('#detail .s-activity .tline .drow').length;
  $('#detail .pair-bar button').click();await wait(50);
  lineHover.afterClearPairBar=!!$('#detail .pair-bar');
  $('#detail .x').click();await wait(40);
  out.partE=lineHover;
  // Part F: the arrival label, one per card, replaced by the next, then gone. (Motion is off: a message arrives at once.)
  const lbl=()=>({text:txt($('#map .arrive-lbl')),count:$$('#map .arrive-lbl').length}),send=meta=>window.botControlMap.pulse('SAM','BERTH-GIFT-CARDS',0,meta);
  send({kind:'Handoff',title:'PR 101 리뷰'});const arr1=lbl(),hit=$('#map .node[data-bot="BERTH-GIFT-CARDS"]').closest('.c3').style.getPropertyValue('--hit');
  send({kind:'Reply',title:'돛 확인'});const arr2=lbl();await wait(3200);
  out.partF={arr1,arr2,hit,arrAfter:lbl().count};
  takePrefs({motion:paused?'on':'off'});await wait(80);
  // 0.9.3: a running card's glow pulses ONLY via opacity on ::before,
  // keeping the card node, its content bounding boxes, transforms, and ink bounds completely static.
  {
   const node=$('#map .node[data-bot="PIER-WEIGHER"]'),holder=node.closest('.c3');
   const directAnims=node.getAnimations().map(a=>a.animationName);
   const ba=node.getAnimations({subtree:true}).find(a=>a.animationName==='breathe');
   const metaKeys=new Set(['offset','computedOffset','easing','composite']);
   const kfProps=ba?[...new Set(ba.effect.getKeyframes().flatMap(k=>Object.keys(k).filter(p=>!metaKeys.has(p))))].sort():[];
   const rectOf=el=>{const b=el.getBoundingClientRect();return [b.left,b.top,b.width,b.height].map(v=>+v.toFixed(4))};
   const samples=[];
   for(const t of [0,375,750,1125,1500,2250]){
    if(ba){ba.pause();ba.currentTime=t}
    const cs=getComputedStyle(node),gcs=getComputedStyle(node,'::before');
    samples.push({
     t,
     nodeRect:rectOf(node),cr1Rect:rectOf(node.querySelector('.cr1')),nameRect:rectOf(node.querySelector('.name')),cr3Rect:rectOf(node.querySelector('.cr3')),
     holderTransform:getComputedStyle(holder).transform,nodeTransform:cs.transform,
     nodeShadow:cs.boxShadow,nodeBorder:cs.borderTopColor,
     glowBorder:gcs.border,glowOpacity:+parseFloat(gcs.opacity).toFixed(3)
    });
   }
   out.backPulse={directAnims,pseudo:ba?.effect?.pseudoElement||null,kfProps,samples};
  }
  out.errors=window.__errors.slice();
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 // 0.8.0: Agents (the map) is the first tab and the default; the probe then looks at Work.
 out.firstTab=document.querySelector('.tabs [role=tab][aria-selected=true]')?.id;out.firstLabel=document.querySelector('#tab-map .t-l')?.textContent;
 out.firstShown={map:!$('#mapview').hidden,now:!$('#now').hidden};
 $('#tab-now').click();await wait(200);
 const st=()=>window.botControlState;
 const vis=el=>{const b=r(el);return b.width>0&&b.height>0&&b.top<innerHeight&&b.bottom>0};
 const row=i=>$$('.tasks .task')[i];
 const text=el=>el?el.textContent.replace(/\\s+/g,' ').trim():'';
  // 0.6.0 layout grid: content edges L and R, the icon column at L, the text column T = L + 24.
  {const app=$('#app'),cs=getComputedStyle(app),ar=r(app),L=ar.left+parseFloat(cs.paddingLeft),R=ar.right-parseFloat(cs.paddingRight),T=L+24,bad=[];
   const shown=e=>{const b=r(e);return b.width>0&&b.height>0&&!e.closest('[inert],[hidden],.shut,#detail')};
   const firstLine=e=>{const g=document.createRange();g.selectNodeContents(e);const q=[...g.getClientRects()].filter(q=>q.width>0.5);return q.length?Math.min(...q.map(q=>q.left)):null};
   const chk=(what,want,got)=>{if(got!=null&&Math.abs(got-want)>1)bad.push(what+' '+Math.round(got)+'≠'+Math.round(want))};
   const each=(sel,f)=>$$(sel).filter(shown).forEach(f);
   each('#now .summary',e=>chk('stats',L,r(e).left));
   each('#now .fold .arr',e=>chk('section arrow',L,r(e).left));
   each('#now .fold .st',e=>chk('section label',T,firstLine(e)));
   each('#now li.task',e=>{const g=parseFloat(getComputedStyle(e).paddingLeft);chk('row rule left',L,r(e).left+g);chk('row rule right',R,r(e).right-g)});
   each('#now li.task .ic',e=>chk('row icon',L,r(e).left));
   each('#now li.task .ttl',e=>chk('title',T,firstLine(e)));
   each('#now li.task .meta,#now li.task .evl,#now li.task .dq',e=>chk(e.className.split(' ')[0],T,r(e).left));
   each('#now li.task .main>.tm,#now li.task .hov,#now .more',e=>chk('right edge '+e.className.split(' ')[0],R,r(e).right));
   each('.tabs',e=>{chk('tab rule left',L,r(e).left);chk('tab rule right',R,r(e).right)});
   each('.top .actions',e=>chk('header right',R,r(e).right));
   out.grid=bad.slice(0,8)}
 const metaOf=t=>[...(t.querySelector('.meta')?.children||[])].map(text).filter(Boolean).join(' · ');
 const cards=()=>$('#map').hidden?Object.fromEntries($$('.bl-entry').map(e=>[e.dataset.row,e.dataset.state])):Object.fromEntries($$('#map .node[data-bot]').filter(e=>e.dataset.bot!=='ME').map(e=>[e.dataset.bot,[...e.classList].find(c=>c.startsWith('st-'))?.slice(3)]));
 const counts=()=>Object.fromEntries($$('.summary .sum').map(b=>[b.dataset.filter,+(b.dataset.items??b.querySelector('.n').textContent)]));
 const runCell=()=>{const b=$('.summary .sum.k-running');return b?{text:text(b),tip:b.title}:null};
 const states=()=>$$('.tasks .task').map(t=>[...t.classList].find(c=>c.startsWith('k-')).slice(2));
 const overlap=(a,b)=>a.right>b.left+.5&&a.left<b.right-.5&&a.bottom>b.top+.5&&a.top<b.bottom-.5;
 const layout=()=>{ // clipped: the row of project tabs scrolls sideways, so it is left out
  const vw=document.documentElement.clientWidth;
  const btns=$$('button').filter(b=>b.offsetParent&&!b.closest('[inert],.fold-body.shut,#detail.empty,[hidden]'));
  const tasks=$$('.tasks .task');
  const edge=(sel,side)=>[...new Set(tasks.map(t=>t.querySelector(sel)).filter(e=>e&&r(e).width).map(e=>Math.round(r(e)[side])))];
  return {overflowX:document.documentElement.scrollWidth-vw,
   clipped:btns.filter(b=>{if(b.closest('.proj-tabs'))return false;const q=r(b);return q.left<-.5||q.right>vw+.5}).map(b=>text(b).slice(0,30)),
   titleLeft:edge('.ttl','left'),timeRight:edge('.tm','right').filter(v=>v>0),
   rowOverflow:tasks.filter(t=>t.scrollWidth>t.clientWidth+1).length}};
 // The header: Bot Control + version from the worker on one line; a tinted logo in the project's tab.
 const top=$('.top'),kids=[...top.children].filter(e=>e.offsetWidth&&!e.hidden);
 const logo=$('#ptab-harbor .logo-tint');
 out.header={ver:text($('#ver')),title:document.title,aria:$('#brand').getAttribute('aria-label'),
  rows:kids.map(r).sort((a,b)=>a.top-b.top).reduce((o,b)=>{if(b.top>=o.bottom-1){o.n++;o.bottom=b.bottom}else o.bottom=Math.max(o.bottom,b.bottom);return o},{n:0,bottom:-1e9}).n,height:Math.round(r(top).height),
  overflow:top.scrollWidth-top.clientWidth,clipped:kids.filter(e=>r(e).right>r(top).right+.5).length,
  logoH:Math.round(r(logo).height*10)/10,logoFill:getComputedStyle(logo).backgroundColor===getComputedStyle(document.body).color};
 // 0.8.4: the Coordinator named through the one alias table outside its map card too: Usage by
 // agent (rows named HARBOR-SKIPPER and HARBOR-LEAD, as a 0.8.3 worker sends them), wait chips, the
 // warning line and its home chat under the pane title HARBOR-LEAD.
 if(name==='names'){
  for(let i=0;i<60&&!$('#usage .u-ag');i++)await wait(50);
  out.usageRows=$$('#usage .u-ag').map(e=>text(e.querySelector('.who'))+' | '+text(e.querySelector('.v')));
  const cr=$('#usage [data-uexpand="opencode"]');
  out.credit=cr?{used:text(cr.querySelector('.u-lt span')),left:text(cr.querySelector('.u-lt b')),plan:text(cr.querySelector('small')),
   reset:text(cr.querySelector('.u-p2')),note:text(cr.querySelector('.u-p1')),mark:!!cr.querySelector('[data-agent-logo=opencode] .ai-mark'),
   w:cr.querySelector('.u-pbar i').style.width,footCount:$$('#usage .u-foot').length}:null;
  const ob=$('#usage .u-ag.other');
  out.otherBar=ob?{w:ob.querySelector('.u-bar')?.style.width||'',share:text(ob.querySelector('.u-other-share')),sub:text(ob.querySelector('.u-other-sub'))}:null;
  out.chips=Object.fromEntries($$('.tasks .task').filter(t=>text(t.querySelector('.ttl')).startsWith('Wait for')).map(t=>[text(t.querySelector('.ttl')),text(t.querySelector('.chip'))]));
  out.warning=text($('#warning'));
  $('#tab-map').click();await wait(300);
  const sl=$('.node[data-bot="SAM"] .cr3 .sl');
  out.coordChat=sl?{act:sl.dataset.act,token:sl.dataset.token||null,title:sl.title}:null;
  out.coordNow=text($('.node[data-bot="SAM"] .cr3'));
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='ops'){
  out.opsRows=$$('.tasks .task').filter(t=>t.dataset.bot==='HELPER').map(t=>({key:t.dataset.key,state:[...t.classList].find(c=>c.startsWith('k-')),meta:metaOf(t)}));
  out.ownChat=$$('.tasks .task').filter(t=>t.textContent.includes('working in its own chat')).length;
  out.counts=counts();out.runCell=runCell();
  $$('.tasks .task').find(t=>t.dataset.bot==='HELPER').querySelector('.who').click();await wait(300);
  out.detailNow=$$('#detail [data-sec$=":now"] .drows>li').map(li=>text(li.querySelector('.ttl'))+' | '+text(li.querySelector('.aux')));
  parent.postMessage(JSON.stringify(out),'*');return;
 }

 if(name==='v6'){
  // Sections, in order, with counts; Needs you first and strongest.
  out.groups=$$('#now .grp').map(g=>[g.className.replace('grp g-',''),text(g.querySelector('.st')),+text(g.querySelector('.cnt'))]);
  out.zero=$$('.summary .sum').filter(b=>b.disabled).map(b=>b.dataset.filter);
  out.zeroClick=(()=>{const b=$('.sum:disabled');if(!b)return null;b.click();return $('.sum[aria-pressed=true]').dataset.filter})();
  // Type scale: the title is the biggest text on a row; the question is the second level.
  const d=$('.task.k-decision'),px=el=>parseFloat(getComputedStyle(el).fontSize),wt=el=>+getComputedStyle(el).fontWeight;
  out.type={title:px(d.querySelector('.ttl')),titleW:wt(d.querySelector('.ttl')),q:px(d.querySelector('.q2')),qW:wt(d.querySelector('.q2')),ctx:px(d.querySelector('.ctx')),
   rowTitle:px($('.task.k-waiting .ttl')),story:px($('.task.k-waiting .evl')),max:Math.max(...[...d.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()&&!e.closest('.ttl')).map(px))};
  // Context: two lines, muted, a press shows it all.
  const c=d.querySelector('.ctx');out.ctx={lines:Math.round(c.clientHeight/parseFloat(getComputedStyle(c).lineHeight)),clamped:c.classList.contains('clamped'),muted:getComputedStyle(c).color!==getComputedStyle(d.querySelector('.q2')).color};
  c.click();await wait(250);const c2=$('.task.k-decision .ctx');out.ctx.after=Math.round(c2.clientHeight/parseFloat(getComputedStyle(c2).lineHeight));out.ctx.rowOpen=$('.task.k-decision .main').getAttribute('aria-expanded');
  // Options are buttons, the recommended one primary.
  out.opts=$$('.task.k-decision .opt').map(b=>[b.tagName,b.classList.contains('rec'),text(b)]);
  // Waiting row: a chip with who and until when; the note is not repeated in quotes.
  const w=$('.task[data-key="t:u42"]');out.wait={chip:text(w.querySelector('.chip')),gist:!!w.querySelector('.gist'),pill:text(w.querySelector('.pill')),hov:text(w.querySelector('.hov')),url:w.querySelector('.hov')?.dataset.url};
  out.hov=$$('.tasks .task:not(.k-decision) .hov').map(b=>text(b));
  out.self={shown:!$('#selfrun').hidden,text:text($('#selfrun')),rows:$$('.tasks .task').filter(t=>t.dataset.bot==='CREW-TRAINING').length};
  out.anims=[...new Set(document.getAnimations().map(a=>a.animationName).filter(Boolean))].sort();
  // Send mode: pick, confirm, Undo, then send and the sent state.
  $('.task.k-decision .opt.rec').click();await wait(100);
  out.confirm=$('.task.k-decision .confirm')?text($('.task.k-decision .confirm')):null;
  out.undo=text($('.task.k-decision .answered'));
  $('.task.k-decision [data-act=undo]').click();await wait(100);
  out.afterUndo={opts:$$('.task.k-decision .opt').length,sent:(window.__sent||[]).length};
  $('.task.k-decision .opt.rec').click();await wait(5400);
  out.sent={row:text($('.task.k-decision .answered')),req:(window.__sent||[]).map(a=>['answer',a])};
  // Open mode: the item opens in Orca with the option copied, a toast says so, the row says what to do.
  window.__snap.answer=undefined;data.answer=undefined;answers.clear();render();await wait(100);
  $$('.task.k-decision .opt')[1].click();await wait(200);
  {const b=$('.tabs [role=tab][aria-selected=true]').getBoundingClientRect(),i=$('.tab-ind').getBoundingClientRect();out.tabInd=Math.round(Math.abs(b.left-i.left))}
  out.open={req:(window.__reqs||[]).filter(r=>r[0]==='openItem').at(-1),toast:text($('#toast')),row:text($('.task.k-decision .answered')),pressed:$$('.task.k-decision .opt[aria-pressed=true]').map(text)};
  // Open chat from the details says where it opened.
  $('.task.k-decision .who').click();await wait(300);$('#detail .d-head .chat').click();await wait(200);
  out.chat={toast:text($('#toast')),button:text($('#detail .d-head .chat'))};
  $('#back').click();await wait(300);
  // A live change: the changed row fades a highlight, a new one slides in.
  const items2=JSON.parse(JSON.stringify(window.__snap.items));items2.find(i=>i[1]===42)[6].note='HARBOR-TUGBOAT 12-17 10:00';
  items2.push(['HELPER',77,'in_progress','A new task','',null,{uid:'u77',links:[],events:[]}]);
  window.__live({items:items2});await wait(60);
  out.changed=$$('.tasks .task.changed').map(t=>t.dataset.key);out.entered=$$('.tasks .task.enter').map(t=>t.dataset.key);
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='v61'){
  const reqs=()=>window.__reqs||[],fx=()=>$('.fx[data-fx]');
  // Pills: inside Needs you only what differs keeps its tag.
  out.pills=$$('.grp .task').map(t=>[t.closest('.grp').className.replace('grp g-',''),t.className.match(/k-([a-z]+)/)[1],text(t.querySelector('.pill'))]);
  // Questions with no reply: the open one counts, the settled one follows, tagged, with no count.
  const loose=$('[data-sec="now:loose"]');loose.querySelector('.fold').click();await wait(20);
  out.foldAnim=loose.querySelector('.fold-body').classList.contains('fx-anim');await wait(320);
  out.foldAnimAfter=$('[data-sec="now:loose"] .fold-body').classList.contains('fx-anim');
  out.loose={count:text($('[data-sec="now:loose"] .cnt')),sub:text($('[data-sec="now:loose"] .sec-sub')),
   rows:$$('[data-sec="now:loose"] li.ask').map(l=>[text(l.querySelector('.ttl')),text(l.querySelector('.tag')),l.classList.contains('settled')])};
  // Open one: it grows (motion classes on, then off), and shows the words, who asked whom, what happened, buttons.
  const ask=()=>$('li.ask:not(.settled)');ask().querySelector('.main').click();await wait(10);
  const f=fx();out.open={anim:f?.classList.contains('fx-anim'),shut:f?.classList.contains('shut'),moving:f?f.getAnimations().length>0:false};
  await wait(320);
  out.open.after=fx()?.classList.contains('fx-anim');out.open.expanded=ask().querySelector('.main').getAttribute('aria-expanded');
  const xb=ask().querySelector('.xb');
  out.open.body=text(xb.querySelector('.body-t'));out.open.clamped=xb.querySelector('.body-t').clientHeight<xb.querySelector('.body-t').scrollHeight;
  out.open.more=!xb.querySelector('.body-m').hidden;out.open.facts=$$('li.ask:not(.settled) .facts span').map(text);
  out.open.acts=$$('li.ask:not(.settled) .ab').map(b=>[text(b),!!b.querySelector('svg')]);
  out.open.idMain=[...xb.children].filter(c=>!c.classList.contains('idm')).some(c=>c.textContent.includes('msg_'));
  out.open.idMeta=text(xb.querySelector('.idm'));
  // A press inside the open part does not fold it.
  xb.querySelector('.facts').click();await wait(60);out.open.stillOpen=ask().querySelector('.main').getAttribute('aria-expanded');
  // "More" grows the text in place.
  ask().querySelector('.body-m').click();await wait(10);out.open.moreAnim=ask().querySelector('.body-t').classList.contains('fx-anim');await wait(300);
  out.open.moreFull=ask().querySelector('.body-t').classList.contains('full');
  // Each button does something and says what.
  ask().querySelector('.ab[data-act=chat]').click();await wait(80);out.open.chatToast=text($('#toast'));out.open.chatReq=reqs().filter(r=>r[0]==='openChat').at(-1);
  // Close: it shrinks (closing), then leaves.
  ask().querySelector('.main').click();await wait(10);const f2=fx();out.close={anim:!!f2?.classList.contains('closing')&&f2.getAnimations().length>0};
  await wait(320);out.close.gone=!ask().querySelector('.xbody');
  // The settled one names where and opens it.
  $('li.ask.settled .main').click();await wait(320);
  out.settled={facts:$$('li.ask.settled .facts span').map(text),acts:$$('li.ask.settled .ab').map(text)};
  $('li.ask.settled .ab[data-act=item]').click();await wait(80);out.settled.req=reqs().filter(r=>r[0]==='openItem').at(-1);out.settled.toast=text($('#toast'));
  // Bots details: a finished worker has nothing to open to: no chevron, a press opens its item.
  $$('.tasks .task').find(t=>t.dataset.bot==='TUGBOAT').querySelector('.who').click();await wait(300);
  out.atabs=$$('#detail .atabs button').map(b=>[b.dataset.tab,b.getAttribute('aria-selected'),b.disabled]);
  out.secs=$$('#detail .d-body .fx-h .st').map(e=>e.textContent);
  $('#detail .atabs [data-tab=done]').click();await wait(100);
  out.atabAfter=$('#detail .atabs [aria-selected=true]')?.dataset.tab;out.days=$$('#detail .tline li.day').map(text);
  const flat=$('#detail .s-activity .tline .drow');
  out.flat={flat:flat?.classList.contains('flat'),chev:!!flat?.querySelector('.chev'),expanded:flat?.getAttribute('aria-expanded')};
  flat?.click();await wait(80);out.flat.req=reqs().filter(r=>/^open(Item|Worker)$/.test(r[0])).at(-1);out.flat.toast=text($('#toast'));
  $('#detail .x').click();await wait(300);
  // Bots tab: who is active agrees with the Work tab, groups count their active bots, also folded.
  $('#tab-map').click();await wait(400);
  await rest(); // the opening glide over: sizes are of the view it starts with
  out.bots={activeCells:$$('#map .node.active').map(n=>n.dataset.bot).sort(),activeBots:st().activeBots,workBots:st().workRunningBots,
   rows:Object.fromEntries($$('#map .node[data-bot]').filter(n=>n.dataset.bot!=='ME').map(n=>[n.dataset.bot,[text(n.querySelector('.att')),text(n.querySelector('.ses')||n.querySelector('.idle-l')),text(n.querySelector('.today'))]])),
   noTitleRows:$$('#map .node .cr2').length,
   nameDots:$$('#map .node .cr1 .dot').length,
   sesMeta:Object.fromEntries($$('#map .node.active[data-bot]').map(n=>[n.dataset.bot,{dots:n.querySelectorAll('.ses .ses-k .dot').length,seps:n.querySelectorAll('.ses .ses-sep').length,text:text(n.querySelector('.ses'))}])),
   me:(()=>{const m=$('#map .node.me'),bx=m?.querySelector('.me-box'),av=m?.querySelector('.av');return m?{noimg:av.classList.contains('noimg'),initial:text(av.querySelector('em')),act:m.querySelector('.face').dataset.act,name:text(m.querySelector('.me-t b')),d:text(m.querySelector('.me-d')),img:m.querySelector('img')?.getAttribute('src'),crown:!!m.querySelector('.crown'),dot:!!m.querySelector('.dot'),anim:m.getAnimations().filter(a=>a.animationName).length,halo:getComputedStyle(av).boxShadow,avW:Math.round(av.offsetWidth),avRadius:getComputedStyle(av).borderTopLeftRadius,hasCardRows:m.querySelectorAll('.cr1,.cr3').length,bg:getComputedStyle(m).backgroundColor,boxBg:bx?getComputedStyle(bx).backgroundColor:null,border:bx?getComputedStyle(bx).borderTopWidth:null,borderStyle:bx?getComputedStyle(bx).borderTopStyle:null,radius:bx?getComputedStyle(bx).borderTopLeftRadius:null,page:getComputedStyle(document.body).backgroundColor,aria:m.querySelector('.face').getAttribute('aria-label')}:null})(),
   todayTip:$('#map .node[data-bot="TUGBOAT"] .today')?.title||null,
   cardSizes:{
    idle:(()=>{const n=$('#map .node[data-bot="TUGBOAT"]');return {w:Math.round(n.offsetWidth),h:Math.round(n.offsetHeight)}})(),
    run:(()=>{const n=$('#map .node[data-bot="PIER-WEIGHER"]');return {w:Math.round(n.offsetWidth),h:Math.round(n.offsetHeight)}})(),
    mgr:(()=>{const n=$('#map .node[data-bot="SAM"]');return {w:Math.round(n.offsetWidth),h:Math.round(n.offsetHeight)}})()
   },
   seams:$$('#map .c3').filter(e=>e.querySelector('.seam.on')).map(e=>e.querySelector('.node').dataset.bot).sort(),
   pulse:(()=>{const d=$('#map .node.active .ses .dot');const a=d&&d.getAnimations()[0];const c=$('#map .node.active');const ca=c&&c.getAnimations({subtree:true}).find(x=>x.animationName==='breathe');return a?[a.animationName,a.effect.getTiming().duration,ca?.animationName,ca?.effect.getTiming().duration,a.startTime===ca?.startTime,ca?.effect?.pseudoElement||null,c.getAnimations().filter(a=>a.animationName).length]:null})(),
   controls:['#orbit-nav','#filter','.map-foot','#help','#help-body','#lines','#msg-filter','.map-tools','.g-fold'].filter(q=>$(q)).length};
  // Motion off: a group's name brings the map near it at once, Esc back; Left/Right turn the whole view.
  takePrefs({motion:paused?'on':'off'});await wait(20);
  const near=()=>({orbit:M().orbit,front:M().front});
  out.bots.start=near();
  $$('#map .gl').find(e=>e.grp.grp==='lights').click();await wait(60);
  out.bots.group={...near(),names:groupNames()};
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait(60);
  out.bots.back=near();
  $('#map').focus();const turn=async key=>{$('#map').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));await wait(60);return +M().cam.yaw.toFixed(3)},yaw0=+M().cam.yaw.toFixed(3);
  out.bots.keys={yaw0,right:await turn('ArrowRight'),left:await turn('ArrowLeft')};
  // State change keeps the card's size, without overlap, and dual-session line renders "● Chat | ● 1 worker" on card & details.
  const rmBefore=Math.round($('#map .node[data-bot="SAILING-PLANNER"]').offsetWidth);
  window.__live({busy:['CREW-TRAINING','SAILING-PLANNER'],workers:[...window.__snap.workers,['SAILING-PLANNER',99,'Cut release','In progress',Date.now()-60000,'',null,'','drm']]});await wait(60);
  const rmNode=$('#map .node[data-bot="SAILING-PLANNER"]');
  const rmAfter=Math.round(rmNode.offsetWidth);
  const rmBoth={text:text(rmNode.querySelector('.ses')),dots:rmNode.querySelectorAll('.ses .ses-k .dot').length,seps:rmNode.querySelectorAll('.ses .ses-sep').length};
  rmNode.querySelector('.face').click();await wait(40);
  const rmDet={text:text($('#detail .d-sub .d-act')),dots:$$('#detail .d-sub .d-act .ses-k .dot').length,seps:$$('#detail .d-sub .d-act .ses-sep').length};
  $('#detail .x').click();await wait(30);
  document.activeElement?.blur();$('#map').dispatchEvent(new PointerEvent('pointerleave'));await wait(20);
  const shipNodes=$$('#map .c3.r3 .node').filter(n=>['PIER-WEIGHER','TUGBOAT','SAILING-PLANNER'].includes(n.dataset.bot)).map(r);
  let shipOverlaps=0;for(let i=0;i<shipNodes.length;i++)for(let j=i+1;j<shipNodes.length;j++)if(overlap(shipNodes[i],shipNodes[j]))shipOverlaps++;
  out.bots.resize={before:rmBefore,after:rmAfter,overlaps:shipOverlaps,both:rmBoth,detBoth:rmDet};
  window.__live({busy:['CREW-TRAINING'],workers:window.__snap.workers});await wait(40);
  const sample={id:'fresh',a:'TUGBOAT',b:'HELPER',kind:1,time:Date.now(),title:'New question',body:'Can we ship?'};
  window.__live({flows:[sample,{...sample,id:'guess',a:'SAM',inferred:true}]});await wait(120);
  const ep=linePoint('HELPER|TUGBOAT');
  out.bots.newMessage={edges:lines(),pulses:M().comets,hasPoint:!!ep};
  if(ep){
   point('pointermove',ep);await wait(250);
   out.bots.newMessage.text=text($('#edge-tip'));
   mapPress(ep);await wait(300);
   $('#detail [data-key="m:fresh"] .drow')?.click();await wait(40);
  }
  out.bots.newMessage.open=!!$('#detail [data-key="m:fresh"] .dx');
  // 0.8.8 collapsible Now and Activity in #detail: both start open, toggle with aria-expanded and persist across bots.
  const dSec=s=>$('#detail .s-'+s+' .fold'),dBodyOf=s=>$('#detail .s-'+s+' .fold-body');
  out.detailFold={init:[dSec('now')?.getAttribute('aria-expanded'),dSec('activity')?.getAttribute('aria-expanded')]};
  dSec('now').click();await wait(20);
  out.detailFold.afterClose={exp:dSec('now')?.getAttribute('aria-expanded'),shut:dBodyOf('now')?.classList.contains('shut'),inert:dBodyOf('now')?.inert};
  // Switch to another bot: Now stays collapsed, Activity stays open.
  $('#map .node[data-bot="SAM"] .face').click();await wait(40);
  out.detailFold.otherBot={bot:text($('#d-title')),nowExp:dSec('now')?.getAttribute('aria-expanded'),nowShut:dBodyOf('now')?.classList.contains('shut'),actExp:dSec('activity')?.getAttribute('aria-expanded')};
  dSec('activity').click();await wait(20);
  out.detailFold.actClosed={exp:dSec('activity')?.getAttribute('aria-expanded'),shut:dBodyOf('activity')?.classList.contains('shut')};
  // Re-open both so clean.
  dSec('now').click();dSec('activity').click();await wait(20);
  $('#detail .x').click();await wait(30);
  takePrefs({motion:paused?'on':'off'});
  // Motion off: a fold is instant, no motion classes.
  $('#tab-now').click();await wait(200);takePrefs({motion:paused?'on':'off'});await wait(50);
  ask().querySelector('.main').click();await wait(5);out.paused={anim:!!$('.fx.fx-anim'),open:!!fx()};
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='saved'){
  out.cached=text($('#stamp'));
  out.noEvents=$('#now').textContent.includes('No confirmed events yet');
  out.placeholders=$$('.tasks .skel-line').length;
  out.decisionAsk=$('.tasks .task.k-decision .dq .q2').innerText.trim()+' | '+$$('.tasks .task.k-decision .dq .opt').map(b=>b.innerText.replace(/\\s+/g,' ').trim()).join(' / ');
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name.startsWith('layout')){
  out.layout=layout();
  out.counts=counts();
  out.noTime=$$('.tasks .task .tm').filter(t=>!t.textContent).length;
  // The details beside the list cover none of it; at 340 they replace it.
  row(0).querySelector('.who').click();await wait(300);
  out.full=document.body.classList.contains('full');
  const d=r($('#detail'));
  out.covered=out.full?0:$$('.tasks .task').filter(t=>overlap(r(t),d)).length;
  out.detailLayout=layout();
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 if(name==='reduced'){
  // Real prefers-reduced-motion: open things, then nothing may run.
  row(0).querySelector('.main').click();await wait(5);
  out.fxAnim=!!$('.fx-anim');out.fxOpen=!!$('.fx[data-fx]');await wait(45);
  row(1).querySelector('.who').click();await wait(50);
  $('#tab-map').click();await wait(50);
  out.anims=document.getAnimations().length;out.balls=window.botControlMap?.state.comets||0;
  out.still=document.documentElement.classList.contains('still')||matchMedia('(prefers-reduced-motion: reduce)').matches;
  parent.postMessage(JSON.stringify(out),'*');return;
 }
 // ---- Work tab, first look ----
 out.tab=$('#tab-now').getAttribute('aria-selected');
 out.counts=counts();out.states=states();
 out.taskCounts=st().taskCounts;
 const dec=$('.tasks .task.k-decision'),fail=$('.tasks .task.k-attention'),runr=$('.tasks .task.k-running');
 const shown=el=>el?el.innerText.replace(/\\s+/g,' ').trim():'';
 out.decision={title:text(dec.querySelector('.ttl')),line:shown(dec.querySelector('.dq .q2'))+' | '+$$('.tasks .task.k-decision .opt').map(b=>(b.classList.contains('rec')?'*':'')+text(b)).join(' / '),meta:metaOf(dec),
  marker:dec.querySelector('.ic.dec')?.textContent||'',visible:vis(dec.querySelector('.ttl'))&&vis($('.sum[data-filter="decisions"]'))};
 out.failure={line:shown(fail.querySelector('.evl')),icon:fail.querySelector('.ic.fail')?.textContent||'',meta:metaOf(fail),visible:vis(fail)};
 out.running={line:text(runr.querySelector('.evl')),meta:metaOf(runr),visible:vis(runr)};
 out.failure.steps=fail.querySelectorAll('.chain .step').length;
 out.failure.story=[...fail.querySelectorAll('.chain .step')].filter(e=>!e.hidden).map(e=>text(e).replace(/ ›$/,''));
 out.failure.lastStrong=fail.querySelector('.chain .step:last-child').classList.contains('last');
 out.failure.gist=text(fail.querySelector('.gist'));
 out.failure.tip=fail.querySelector('.chain').title;
 const looseRow=$('.tasks .task.loose');
 out.runRow=looseRow&&{key:looseRow.dataset.key,title:text(looseRow.querySelector('.ttl')),meta:metaOf(looseRow),state:[...looseRow.classList].find(c=>c.startsWith('k-'))};
 out.also=$('.also')?text($('.also')):null;
 out.noDecisionWord=!$('#now').textContent.includes('No decision');
 out.needsYouWord=$$('.tasks .task').filter(t=>t.textContent.includes('Needs you')).length;
 // Time on the title line, right-aligned; the expand arrow on the left next to the state icon.
 const r0=row(0);
 out.align={timeOnTitle:Math.abs(r(r0.querySelector('.main>.tm')).top-r(r0.querySelector('.ttl')).top)<1,
  timeRightOfTitle:r(r0.querySelector('.main>.tm')).left>=r(r0.querySelector('.ttl')).right-1,
  iconLeft:r(r0.querySelector('.ic')).right<=r(r0.querySelector('.ttl')).left+1,
  chev:$$('.tasks .task').filter(t=>t.querySelector('.main[aria-expanded]')).filter(t=>{const c=t.querySelector('.main>.tm .chev');return !c||r(c).left<r(t.querySelector('.ttl')).right-1}).length};
 // Before anything is selected there is no details column: the list has the width.
 out.noDetail={display:getComputedStyle($('#detail')).display,listWidth:Math.round(r($('#now')).width),appWidth:Math.round(r($('#app')).width)};
 out.status={live:text($('#live')),tip:$('#live').title,lines:$$('#notices .nt').filter(p=>!p.hidden).length,source:!!$('#source')};
 out.closed={head:text($('[data-sec="now:closed"] .sec-head')),open:$('[data-sec="now:closed"] .fold')?.getAttribute('aria-expanded'),inList:$$('.tasks .task.k-done').length};
 out.loose={head:$('[data-sec="now:loose"]')?text($('[data-sec="now:loose"] .sec-head')):null};
 // A press on the row itself (not its buttons) opens it; again closes it.
 const blocked=$('.tasks .task.k-blocked');blocked.querySelector('.evl').click();await wait(60);
 out.rowClick={open:$('.tasks .task.k-blocked .main').getAttribute('aria-expanded')};
 $('.tasks .task.k-blocked .evl').click();await wait(60);
 out.rowClick.closed=$('.tasks .task.k-blocked .main').getAttribute('aria-expanded');
 // Running: the count and the rows agree, running work with no task included.
 $('.sum[data-filter="running"]').click();await wait(30);
 out.runningFilter={states:states(),keys:$$('.tasks .task').map(t=>t.dataset.key),n:counts().running};
 $('.sum[data-filter="open"]').click();await wait(30);
 // ---- A decision: expand in place, the question and its chat ----
 $('.tasks .task.k-decision .main').click();await wait(250);
 const d2=$('.tasks .task.k-decision');
 out.expand={expanded:d2.querySelector('.main').getAttribute('aria-expanded'),q:text(d2.querySelector('.dq')),
  open:d2.querySelector('.dq [data-act=item]')?.dataset.number,openDisabled:d2.querySelector('.dq [data-act=item]')?.disabled,
  timeline:$$('.tasks .task.k-decision .tl > li').length,range:d2.querySelector('.xh[title]')?.title||'',acts:$$('.tasks .task.k-decision .xbody .ab').map(text)};
 d2.querySelector('.main').click();await wait(250);
 // ---- Filters ----
 $('.sum[data-filter="decisions"]').click();await wait(30);
 out.filtered={decisions:states(),pressed:$('.sum[data-filter="decisions"]').getAttribute('aria-pressed')};
 $('.sum[data-filter="blocked"]').click();await wait(30);out.filtered.blocked=states();
 $('.sum[data-filter="open"]').click();await wait(30);
 // ---- Evidence in one press, then back ----
 const pad=document.createElement('div');pad.style.height='1600px';document.body.append(pad);
 scrollTo(0,40);const y0=scrollY;
 // Where focus lands, from focusin: the other frames in the test page may take focus away later.
 let landed='';document.addEventListener('focusin',e=>{landed=(e.target.closest?.('[data-key]')?.dataset.key||'')+'/'+(e.target.id||e.target.className||'')});
 $('.tasks .task.k-attention .who').click();const fa=landed;await wait(300);
 const target=$('#detail .d-body .arrive')?.closest('[data-key]')||$('#detail .d-body [aria-expanded="true"]')?.closest('[data-key]');
 out.arrive={full:document.body.classList.contains('full'),wide:document.body.classList.contains('wide'),title:text($('#d-title')),
  target:target?.dataset.key||null,targetOpen:target?.querySelector('[aria-expanded]')?.getAttribute('aria-expanded'),
  focus:fa.split('/')[1],listHidden:!vis($('#now')),
  covered:document.body.classList.contains('wide')?$$('.tasks .task').filter(t=>overlap(r(t),r($('#detail')))).length:0};
 landed='';$('#back').click();await wait(400);const f1=landed;
 out.back={full:document.body.classList.contains('full'),tab:$('#tab-now').getAttribute('aria-selected'),scroll:scrollY,y0,
  focus:f1,empty:$('#detail').classList.contains('empty')};
 pad.remove();scrollTo(0,0);
 // ---- Bots tab: card dots agree with the summary and rows ----
 $('#tab-map').click();await wait(300);
 out.map={tab:$('#tab-map').getAttribute('aria-selected'),cards:cards(),byBot:Object.fromEntries(Object.entries(st().byBot).map(([k,v])=>[k,v.state])),
  list:$('#map').hidden,edges:$('#map').hidden?[]:lines(),dim:$$('#map .c3.dim').length,noLine:window.botControlMap?.pulse('DEV-Y','TUGBOAT')};
 if(out.map.list){
  out.map.badges=$$('.bl-entry:has([data-answer-toggle])').map(e=>e.dataset.row);
  out.map.visibleLines=$$('#map canvas').filter(e=>e.offsetWidth).length;
  $('.bl-entry[data-row="BERTH-X"] [data-act=bot]').click();await wait(300);
  out.select={full:document.body.classList.contains('full'),title:text($('#d-title'))};
 }else{
 // A message on its way: a comet on its line, then the receiver's edge shines, then it is over.
 {const h=b=>+$('#map .node[data-bot="'+b+'"]').closest('.c3').style.getPropertyValue('--hit'),seen={from:0,to:0};
  const ok=window.botControlMap.pulse('BERTH-X','PIER-WEIGHER'),comets=M().comets;for(let i=0;i<70;i++){await wait(50);seen.from=Math.max(seen.from,h('BERTH-X'));seen.to=Math.max(seen.to,h('PIER-WEIGHER'))}
  out.map.comet={ok,comets,seen,after:M().comets,hitAfter:h('PIER-WEIGHER'),errors:window.__errors.slice()}}
 // Hovering a card traces it: its peers stay, the rest dims, and the header names its latest message.
 $('.node[data-bot="BERTH-X"] .face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(30);
 const bots=q=>$$('#map .c3'+q+' .node[data-bot]').map(n=>n.dataset.bot).sort();
 out.map.hover={lit:bots(':not(.dim)'),dim:bots('.dim'),strip:$$('#work-strip .ws-chip').length};
 $('.node[data-bot="BERTH-X"] .face').dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.body}));
 $('#map').dispatchEvent(new PointerEvent('pointerleave'));await wait(30);
 out.map.afterHover=$$('#map .c3.dim').length;
 // Selecting a card: details beside it, no card covered; a message filter keeps the selection.
 $('.node[data-bot="BERTH-X"] .face').click();await wait(300);
 const dr=r($('#detail'));
 out.select={title:text($('#d-title')),full:document.body.classList.contains('full'),
  covered:document.body.classList.contains('full')?[]:$$('#map .node[data-bot]').filter(e=>{const c=r(e),m=r($('#map'));return overlap({left:Math.max(c.left,m.left),right:Math.min(c.right,m.right),top:Math.max(c.top,m.top),bottom:Math.min(c.bottom,m.bottom)},dr)&&c.right>m.left&&c.left<m.right}).map(e=>e.dataset.bot),
  lit:bots(':not(.dim)'),foot:$('#detail .d-head .chat')?.dataset.token||null,
  titleTip:$('#d-title .d-open')?.title,heads:$$('#detail .d-body .fx-h .st').map(e=>e.textContent),
  sections:$$('#detail .d-body .sec-head .st').map(e=>e.textContent)};
 if(!out.select.full){
  out.select.sel=$$('#map .node.sel').map(e=>e.dataset.bot);
 }
 }
 $('#back').click();await wait(300);
 $('#tab-now').click();await wait(200);
 // ---- A live change: the same one calculation for card, summary and rows ----
 const live=window.__live;
 const items2=JSON.parse(JSON.stringify(window.__snap.items));
 items2.find(i=>i[0]==='PIER-WEIGHER')[2]='needs_you';items2.find(i=>i[0]==='PIER-WEIGHER')[4]='Merge it?';
 live({items:items2,workers:window.__snap.workers.map(w=>w[8]==='dfail'?[...w.slice(0,3),'Stopped',...w.slice(4)]:w)});await wait(300);
 out.live={counts:counts(),taskCounts:st().taskCounts,states:states(),byBot:Object.fromEntries(Object.entries(st().byBot).map(([k,v])=>[k,v.state]))};
 $('#tab-map').click();await wait(300);out.live.cards=cards();$('#tab-now').click();await wait(200);
 // ---- Pause: nothing moves ----
 takePrefs({motion:paused?'on':'off'});await wait(50);
 row(0).querySelector('.main').click();await wait(20);
 row(1).querySelector('.who').click();await wait(20);
 $('#tab-map').click();await wait(20);
 out.paused={anims:document.getAnimations().length,balls:window.botControlMap?.state.comets||0,still:document.documentElement.classList.contains('still')};
 out.stored=window.__stored||null;
 parent.postMessage(JSON.stringify(out),'*');
})();`

type Result = Record<string, any>
const FRAMES: [string, number, number, string][] = [
  ['layout-340-light', 340, 900, 'light'], ['layout-340-dark', 340, 900, 'dark'], ['layout-480-light', 480, 900, 'light'],
  ['layout-480-dark', 480, 900, 'dark'], ['layout-1200-light', 1200, 900, 'light'], ['layout-1200-dark', 1200, 900, 'dark'],
  ['ops', 1200, 900, 'light'], ['saved', 340, 900, 'dark']]
// Frames that look at the map: one Chrome each, in real time (with a virtual clock hardly any frame is drawn).
const MAP_FRAMES: [string, number, number, string][] = [['wide', 1200, 1400, 'light'], ['narrow', 340, 900, 'light'], ['v6', 1200, 1400, 'light'], ['v61', 1200, 1400, 'light'],
  ['v89', 1300, 1200, 'dark'], ['v91', 1300, 1400, 'dark'], ['v99', 1300, 1200, 'dark'], ['phase1', 1300, 1400, 'dark'],
  ['phase2', 1200, 1400, 'dark'], ['phase2-light', 1200, 1400, 'light'], ['phase2-narrow', 340, 1200, 'dark'], ['phase2-restore', 1200, 1400, 'dark']]

const USAGE_FRAMES: [string, number, number, string][] = [['usage-1200-light', 1200, 900, 'light'], ['usage-1200-dark', 1200, 900, 'dark'],
  ['usage-340-light', 340, 900, 'light'], ['usage-340-dark', 340, 900, 'dark'], ['usage-nogemini', 1200, 900, 'light'],
  ['usage-094-quota', 1200, 900, 'dark'], ['usage-094-tokens', 1200, 900, 'light'],
  ['usage-095-agy', 1200, 900, 'dark'], ['usage-097-rolling', 1200, 900, 'dark'], ['usage-097-narrow', 340, 900, 'light'],
  ['usage-097-saved-7d', 1200, 700, 'dark'], ['usage-097-saved-24h', 1200, 700, 'light'], ['usage-097-empty', 1200, 700, 'dark']]

function render(): Promise<{ all: Result, reduced: Result }> {
  const dir = tempDir('bot-control-panel-')
  const html = readFileSync(new URL('./panel.html', import.meta.url), 'utf8')
  for (const [, f] of html.matchAll(/src=\"\.\/([\w-]+\.js)\"/g)) writeFileSync(join(dir, f), readFileSync(new URL('./' + f, import.meta.url), 'utf8'))
  writeFileSync(join(dir, 'panel.html'), html.replace('<script src="./state.js"></script>',
    '<script src="./stub.js"></script><script src="./state.js"></script>').replace('<script src="./panel-hover.js"></script>',
    '<script src="./panel-hover.js"></script><script src="./probe.js"></script>'))
  writeFileSync(join(dir, 'stub.js'), 'const __D=Date,__NOW=' + NOW + ';function __F(...a){return new.target?new __D(...(a.length?a:[__NOW])):new __D(__NOW).toString()}Object.setPrototypeOf(__F,__D);__F.prototype=__D.prototype;__F.now=()=>__NOW;window.Date=__F;' +
    'const __q=new URLSearchParams(location.search);document.documentElement.classList.add(__q.get("theme")||"light");' +
    'const __n=__q.get("name");window.__snap=__n.startsWith("layout")?' + JSON.stringify(long) + ':__n==="ops"?' + JSON.stringify(ops) + ':__n==="v6"?' + JSON.stringify(v6) + ':__n==="v61"?' + JSON.stringify(v61) + ':__n==="v89"?' + JSON.stringify(v89) + ':(__n==="v91"||__n==="v91-narrow")?' + JSON.stringify(v91) + ':__n==="v99"?' + JSON.stringify(v99) + ':__n==="phase1"?' + JSON.stringify(phase1Snap) + ':__n.startsWith("phase2")?' + JSON.stringify(phase2Snap) + ':__n==="names"?' + JSON.stringify(named) + ':' + JSON.stringify(snapshot) + ';window.__live=null;window.__usageMode="ok";' +
    'const __saved=__n==="saved"?' + JSON.stringify(savedOld) + ':null,__v=' + JSON.stringify(VERSION) + ';' +
    'const __ui=__n==="usage-097-saved-7d"?{v:2,at:__NOW-60000,tab:"map",filter:"open",usage:{range:"7d"}}:__n==="usage-097-saved-24h"?{v:2,at:__NOW-60000,tab:"map",filter:"open",usage:{range:"24h"}}:__n==="phase1"?{v:2,at:__NOW-60000,tab:"map",filter:"open",selected:"' + P1_IDS.harborMgr + '"}:__n==="phase2-restore"?{v:2,at:__NOW-60000,tab:"map",project:"meadow",filter:"open"}:null;' +
    'try{localStorage.clear()}catch{}window.__botControlTest=__n==="v6"||__n==="v61"||__n==="v89"||__n==="v91"||__n==="v91-narrow"||__n==="v99"||__n==="phase1"||__n.startsWith("phase2");' +
    'window.orca={on(){},storage:{async get(k){return k==="uiState"?{v:2,at:0,project:"harbor",...__ui}:__saved},async set(k,v){if(k==="uiState")window.__uiSaved=v;if(k==="lastSnapshot")window.__stored={key:k,home:v.home,tokens:v.items.map(i=>i[5]),source:v.savedSource,v:v.v}}},' +
    'plugin:{on(n,f){if(n==="live")window.__live=f},async request(n,a){' +
    '(window.__allReqs||=[]).push([n,a]);' +
    // The saved frame: the fresh read never comes back while the probe looks.
    'if(n==="snapshot"&&__saved)return new Promise(()=>{});' +
    'if(n==="snapshot")return {...JSON.parse(JSON.stringify(window.__snap)),source:{name:"test",origin:"local"},live:{mode:"files",label:"Live (local files)"},lastError:"",version:__v};' +
    'if(n==="status")return {source:{name:"test",origin:"local"},lastError:"",version:__v};' +
    'if(n==="messages")return {changed:false};' +
    'if(n==="art")return ' + JSON.stringify(ART) + ';' +
    'if(n==="usage"&&(__n==="v91"||__n==="v91-narrow")){' +
    ' const base=' + JSON.stringify(usageV91) + ';' +
    ' if(window.__usageMode==="fail")return new Promise(r=>setTimeout(()=>r({missing:"failed"}),40));' +
    ' if(window.__usageMode==="refresh")return new Promise(r=>setTimeout(()=>r({...base,at:base.at+125000}),120));' +
    ' return base;' +
    '}' +
    'if(n==="usage"&&__n==="names")return ' + JSON.stringify(usageReply) + ';' +
    'if(n==="usage"&&__n==="phase1")return ' + JSON.stringify(usagePhase1) + ';' +
    'if(n==="usage"&&__n.startsWith("phase2"))return ' + JSON.stringify(usagePhase2) + ';' +
    'if(n==="usage"&&__n==="usage-nogemini")return ' + JSON.stringify(usageNoGemini) + ';' +
    'if(n==="usage"&&__n==="usage-094-quota")return ' + JSON.stringify(usageV94Quota) + ';' +
    'if(n==="usage"&&__n==="usage-094-tokens")return ' + JSON.stringify(usageV94TokensOnly) + ';' +
    'if(n==="usage"&&__n==="usage-095-agy")return ' + JSON.stringify({ ...usageV95Agy, providers: ['claude', 'codex', 'antigravity'].map(id => ({
      id, name: id === 'antigravity' ? 'Antigravity' : id, source: id === 'antigravity' ? 'agy' : 'orca', readAt: NOW - 30000,
      limits: usageV95Agy.limits.filter(l => l.provider === id)
    })) }) + ';' +
    'if(n==="usage"&&__n==="usage-097-empty")return ' + JSON.stringify(usageV97Empty) + ';' +
    'if(n==="usage"&&__n.startsWith("usage-097"))return ' + JSON.stringify(usageV97Rolling) + ';' +
    'if(n==="usage"&&__n.startsWith("usage"))return ' + JSON.stringify(usageLimits) + ';' +
    '(window.__reqs||=[]).push([n,a]);if(n==="openItem")return {ok:true,where:"here",copied:true};if(n==="openWorker")return {ok:true,where:"here",kind:"terminal"};if(n==="answer"){const e={...a,phase:"undo",at:Date.now()},put=l=>({rev:Date.now(),list:l});clearTimeout(window.__send);window.__send=setTimeout(()=>{(window.__sent||=[]).push(a);window.__live({answers:put([{...e,phase:"sent",at:Date.now()}])})},5000);return {ok:true,id:a.id,answers:put([e])}}if(n==="answerUndo"){clearTimeout(window.__send);return {ok:true,answers:{rev:Date.now(),list:[]}}}if(n==="answers")return {rev:0,list:[]};' +
    'if(n==="openChat")return __n==="v6"?{ok:true,where:"remote",name:"Den Desktop"}:{ok:true,where:"here"};return {}}},shell:{async openExternal(u){(window.__reqs||=[]).push(["url",u]);return {opened:true}}}};')
  writeFileSync(join(dir, 'probe.js'), probe)
  const host = (frames: [string, number, number, string][]) => '<!doctype html><body style="margin:0;display:flex;flex-wrap:wrap;align-items:flex-start"><script>const got={},want=' + frames.length + ';' +
    'addEventListener("message",e=>{const d=JSON.parse(e.data);got[d.name]=d;' +
    'if(Object.keys(got).length===want){const p=document.createElement("pre");p.id="result";p.textContent=JSON.stringify(got);document.body.append(p)}});</script>' +
    frames.map(([name, w, h, theme]) => '<iframe src="panel.html?name=' + name + '&theme=' + theme + '" style="border:0;width:' + w + 'px;height:' + h + 'px"></iframe>').join('') + '</body>'
  writeFileSync(join(dir, 'host.html'), host(FRAMES))
  writeFileSync(join(dir, 'reduced.html'), host([['reduced', 1200, 900, 'dark']]))
  // 0.8.4: its own page, read after the others, so it does not slow the frames whose traces decay with time.
  writeFileSync(join(dir, 'names.html'), host([['names', 1200, 1400, 'light'], ['v91-narrow', 340, 1200, 'dark'], ...USAGE_FRAMES]))
  const chrome = (page: string, size: string, flags: string[] = []) => new Promise<any>((resolve, reject) => {
    execChrome(['--headless=new', '--disable-gpu', '--user-data-dir=' + join(dir, 'profile-' + page), '--allow-file-access-from-files', ...flags,
      '--virtual-time-budget=20000', '--window-size=' + size, '--dump-dom', 'file://' + join(dir, page)],
    { timeout: 120000, maxBuffer: 1 << 25 }, (error, stdout) => {
      const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(stdout)
      if (!m) return reject(error || Error('no result from the panel'))
      resolve(JSON.parse(m[1].replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')))
    })
  })
  const live = async () => {
    const out: Result = {}, todo = MAP_FRAMES.slice()
    for (const f of MAP_FRAMES) writeFileSync(join(dir, 'live-' + f[0] + '.html'), host([f]))
    const next = async (): Promise<void> => { const f = todo.shift(); if (!f) return; Object.assign(out, await runLiveProbe(join(dir, 'live-' + f[0] + '.html'), join(dir, 'profile-' + f[0]), { flags: [`--window-size=${Math.max(500, f[1])},${f[2]}`] })); return next() }
    await Promise.all([next(), next(), next(), next()]); return out
  }
  // Every row of host.html and names.html fits inside its window, so no frame counts as hidden.
  return Promise.all([live(), chrome('host.html', '3200,5200').then(async a => ({ ...a, ...(await chrome('names.html', '3600,11000')) })), chrome('reduced.html', '1200,900', ['--force-prefers-reduced-motion'])])
    .then(([l, a, reduced]) => ({ all: { ...a, ...l }, reduced }))
    .then(({ all, reduced }) => {
      const broken = Object.values(all).filter((v: any) => v.error).map((v: any) => v.name + ': ' + v.error)
      if (broken.length) throw Error('the probe failed in ' + broken.join('; '))
      return { all, reduced: reduced.reduced }
    })
    .finally(() => rmSync(dir, { recursive: true, force: true }))
}

const chrome = hasChrome
let result: Promise<{ all: Result, reduced: Result }> | null = null
const run = () => (result ??= render())
const skip = { skip: !chrome && 'no Chrome' }

test('0.8.0: the first screen is the Agents map; Work lists open tasks, most urgent first, counted per task; closed ones fold at the bottom', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.equal(v.firstTab, 'tab-map')
    assert.equal(v.firstLabel, 'Bots')
    assert.deepEqual(v.firstShown, { map: true, now: false })
    assert.equal(v.tab, 'true')
    // The unlinked worker is a running row of its own, next to the running task.
    assert.deepEqual(v.states, ['decision', 'attention', 'blocked', 'running', 'running', 'scheduled'])
    assert.deepEqual(v.counts, { open: 6, decisions: 1, attention: 1, blocked: 1, running: 2 })
    assert.deepEqual(v.counts, { open: v.taskCounts.open, decisions: v.taskCounts.decisions, attention: v.taskCounts.attention,
      blocked: v.taskCounts.blocked, running: v.taskCounts.running })
    // 0.5.1: the done task is not counted as open and sits in a folded section.
    assert.equal(v.closed.inList, 0)
    assert.ok(v.closed.head.includes('Closed in the last 24 h') && v.closed.head.includes('1'), v.closed.head)
    assert.equal(v.closed.open, 'false')
  }
})

test('release check at 340: task name, last event, state and whether Sam is needed, with no click', skip, async () => {
  const { all } = await run()
  const v = all.narrow
  // Criterion 2: the decision count and the first decision title are on screen at 340x900.
  assert.equal(v.decision.visible, true)
  assert.equal(v.decision.title, 'Pick a flag name')
  // 0.5.2: the row says what is asked and the options, not "X created it".
  // 0.6.0: the question, then the options as buttons, the recommended one primary.
  assert.equal(v.decision.line, 'Which name? | *1alphaRecommended / 2beta')
  // 0.6.1: inside Needs you the decision tag goes without saying; a failure keeps its tag (below).
  assert.equal(v.decision.meta, 'X')
  assert.equal(v.decision.marker, '◆')
  // Criterion 1: a failed worker shows on the Work tab with an icon and the word, not colour alone.
  assert.equal(v.failure.visible, true)
  assert.equal(v.failure.icon, '✕')
  assert.ok(v.failure.line.includes('Worker failed'), v.failure.line)
  assert.ok(v.failure.meta.endsWith('Failed'), v.failure.meta)
  // Criterion 3: the running bot and its task, with no click.
  assert.equal(v.running.visible, true)
  // 0.6.0: who and the state pill; a worker count only when more than one runs.
  assert.equal(v.running.meta, 'Manager')
  // The unlinked worker is a Running row like any other, not a separate "Also running" line.
  assert.equal(v.also, null)
  assert.deepEqual(v.runRow, { key: 'u:dx', title: 'Worker dx', meta: 'Ops', state: 'k-running' })
  // No questions without a reply in this data: no folded section for them.
  assert.equal(v.loose.head, null)
})

test('0.5.1 item 1: the story line reads as sentences, oldest to newest, the newest strongest with its gist', skip, async () => {
  const { all } = await run()
  // Wide: all three steps fit. Narrow: older steps drop whole, the newest stays.
  assert.deepEqual(all.wide.failure.story, ['Manager handed off to Dev Y', 'Dev Y started a worker', 'Worker failed'])
  assert.equal(all.wide.failure.story.length, all.wide.failure.steps)
  for (const v of [all.wide, all.narrow]) {
    assert.equal(v.failure.story.at(-1), 'Worker failed')
    assert.equal(v.failure.lastStrong, true)
    assert.equal(v.failure.gist, 'Tests red')
    assert.ok(v.failure.tip.startsWith('Oldest to newest'), v.failure.tip)
    assert.ok(v.failure.tip.indexOf('created it') < v.failure.tip.indexOf('Worker failed'), v.failure.tip)
  }
})

test('0.5.1 items 2, 3, 4 and 6: no empty details column, no "No decision", time on the title line, one quiet status line', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.equal(v.noDetail.display, 'none')
    assert.ok(v.noDetail.listWidth >= Math.min(1100, v.noDetail.appWidth - 48) - 1, JSON.stringify(v.noDetail))
    assert.equal(v.noDecisionWord, true)
    assert.equal(v.needsYouWord, 0, 'the state word says it once')
    assert.equal(v.align.timeOnTitle, true)
    assert.equal(v.align.timeRightOfTitle, true)
    assert.equal(v.align.iconLeft, true)
    assert.equal(v.align.chev, 0)
    assert.equal(v.rowClick.open, 'true')
    assert.equal(v.rowClick.closed, 'false')
    assert.ok(/^(Live|Polling) · \d\d:\d\d$/.test(v.status.live), v.status.live)
    assert.ok(v.status.tip.includes('Last update:') && v.status.tip.includes('Reading from: test'), v.status.tip)
    assert.equal(v.status.lines, 0)
    assert.equal(v.status.source, false)
  }
})

test('0.5.1 item 8: Running means one thing, and its count and rows agree', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.deepEqual(v.runningFilter.states, ['running', 'running'])
    assert.equal(v.runningFilter.n, v.runningFilter.keys.length)
    assert.ok(v.runningFilter.keys.includes('u:dx'))
  }
})

test('a decision opens in place with its question and the chat to answer it', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.equal(v.expand.expanded, 'true')
    assert.ok(v.expand.q.includes('Which name?') && v.expand.q.includes('alpha'), v.expand.q)
    // 0.6.0: the item opens in Orca (in this window) to answer it; the whole question stays in the open row.
    assert.equal(v.expand.open, '4')
    assert.equal(v.expand.openDisabled, false)
    assert.ok(v.expand.timeline >= 1)
    assert.ok(v.expand.range.includes('Earlier steps may exist'))
    // 0.6.1: the open row has real buttons: the item and its bot's chat.
    assert.deepEqual(v.expand.acts, ['Open #4', "Open home chat · X"])
  }
})

test('filters show only their tasks and say which is on', skip, async () => {
  const { all } = await run()
  assert.deepEqual(all.wide.filtered.decisions, ['decision'])
  assert.equal(all.wide.filtered.pressed, 'true')
  assert.deepEqual(all.wide.filtered.blocked, ['blocked'])
})

test('one press from a status row reaches the evidence, and Back restores where you were', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.ok(/dev/i.test(v.arrive.title), v.arrive.title)
    assert.equal(v.arrive.target, 'w:dfail', 'the failed worker row is the target')
    assert.equal(v.arrive.targetOpen, 'true')
    assert.equal(v.arrive.focus, 'd-title')
    assert.equal(v.back.empty, true)
    assert.equal(v.back.tab, 'true')
    assert.equal(v.back.scroll, v.back.y0, 'scroll restored')
    assert.ok(String(v.back.focus).startsWith('t:'), 'focus back on the row: ' + v.back.focus)
  }
  // Wide: details in their own column, the list stays and nothing is covered. 340: a full switch.
  assert.equal(all.wide.arrive.wide, true)
  assert.equal(all.wide.arrive.full, false)
  assert.equal(all.wide.arrive.covered, 0)
  assert.equal(all.narrow.arrive.full, true)
  assert.equal(all.narrow.back.full, false)
})

test('criteria 4 and 5: a selected bot shows its details without covering a card, and a filter keeps it', skip, async () => {
  const { all } = await run()
  const s = all.wide.select
  assert.equal(s.full, false)
  assert.deepEqual(s.covered, [])
  // Selecting traces it like a hover: its peers stay lit.
  assert.deepEqual(s.lit, ['BERTH-X', 'CREW-TRAINING', 'ME', 'PIER-WEIGHER', 'STORM-WATCHER'], 'Sam too: its decision waits on Sam')
  assert.equal(s.foot, 'tok-home-x')
  // 0.6.2: the details in the order a look needs them; the header's Open chat and title open the home chat.
  assert.deepEqual(s.heads, ['Needs you', 'Chats', 'Now', 'Activity'], s.heads.join())
  assert.equal(s.titleTip, "Open home chat · X")
  assert.deepEqual(s.sel, ['BERTH-X'])
  assert.equal(all.narrow.select.full, true)
})

// 0.7.1: Ops and the Coordinator talked 13 h ago; that trace has faded out (TRACE_TAU 3 h), so no line.
const EDGES = ['BERTH-X|CREW-TRAINING', 'BERTH-X|ME', 'BERTH-X|PIER-WEIGHER', 'BERTH-X|STORM-WATCHER', 'CREW-TRAINING|SAM',
  'DEV-Y|SAM', 'SAILING-PLANNER|SAM', 'SAM|TUGBOAT']

test('0.7.1 a message: a comet on its line, a soft edge on arrival, none where there is no line', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    if(v.map.list){
      assert.equal(v.map.visibleLines,0)
      assert.deepEqual(v.map.badges,['BERTH-X'])
      assert.ok(v.select.title)
      continue
    }
    const c = v.map.comet
    assert.ok(c.ok > 0, 'says when it lands'); assert.equal(c.comets, 1, 'the line carries a comet')
    assert.ok(c.seen.to > .5, 'the receiver gets a soft border: ' + c.seen.to); assert.ok(c.seen.from <= .5, 'the sender only a short, weaker one')
    assert.equal(c.after, 0); assert.equal(c.hitAfter, 0); assert.deepEqual(c.errors, [])
    assert.equal(v.map.noLine, false, 'Dev Y and Tugboat never talked: no line, so no comet')
  }
})

test('0.7.0 lines: one per pair that exchanged messages (or a decision waiting), none for structure', skip, async () => {
  const { all } = await run()
  assert.equal(all.wide.map.list, false); assert.equal(all.narrow.map.list, true, 'a narrow panel shows its bots as a list')
  assert.deepEqual(all.wide.map.edges, EDGES)
  for (const v of [all.wide, all.narrow]) assert.equal(v.map.dim, 0, 'nothing traced until a card is hovered or selected')
  // Hover traces: the card and its peers stay lit, the rest dims.
  const h = all.wide.map.hover
  assert.deepEqual(h.lit, ['BERTH-X', 'CREW-TRAINING', 'ME', 'PIER-WEIGHER', 'STORM-WATCHER'])
  assert.ok(h.dim.includes('DEV-Y') && h.dim.includes('TUGBOAT'), h.dim.join())
  assert.ok(h.strip >= 1 && h.strip <= 5, 'active work strip present: ' + h.strip)
  assert.equal(all.wide.map.afterHover, 0, 'leaving the card clears the trace')
})

test('card dot, summary and rows agree, after the full read and after a live change', skip, async () => {
  const { all } = await run()
  for (const v of [all.wide, all.narrow]) {
    for (const [bot, state] of Object.entries(v.map.byBot)) assert.equal(v.map.cards[bot], state, bot)
    assert.equal(v.map.cards['BERTH-X'], 'decision')
    assert.equal(v.map.cards['DEV-Y'], 'attention')
    // Live: PIER-WEIGHER now asks the owner, and the failed worker turned out stopped.
    assert.equal(v.live.byBot['PIER-WEIGHER'], 'decision')
    assert.notEqual(v.live.byBot['DEV-Y'], 'attention')
    for (const [bot, state] of Object.entries(v.live.byBot)) assert.equal(v.live.cards[bot], state, bot)
    assert.deepEqual(v.live.counts, { open: 6, decisions: 2, attention: 0, blocked: 0, running: 2 })
    assert.equal(v.live.counts.decisions, v.live.taskCounts.decisions)
    assert.equal(v.live.states.filter((s: string) => s === 'decision').length, 2)
  }
})

test('with Pause or reduced motion, nothing moves', skip, async () => {
  const { all, reduced } = await run()
  for (const v of [all.wide, all.narrow]) {
    assert.equal(v.paused.still, true)
    assert.equal(v.paused.anims, 0)
    assert.equal(v.paused.balls, 0)
  }
  assert.equal(reduced.still, true)
  assert.equal(reduced.anims, 0)
  assert.equal(reduced.balls, 0)
})

test('340, 480 and 1200 px, light and dark, long titles and big counts: no side scroll, clipped button or shifted column', skip, async () => {
  const { all } = await run()
  for (const k of Object.keys(all).filter(k => k.startsWith('layout'))) {
    const v = all[k]
    for (const l of [v.layout, v.detailLayout]) {
      assert.equal(l.overflowX, 0, k + ' side scroll')
      assert.deepEqual(l.clipped, [], k + ' clipped')
      assert.equal(l.rowOverflow, 0, k + ' row overflow')
    }
    assert.equal(v.layout.titleLeft.length, 1, k + ' title column ' + v.layout.titleLeft)
    assert.ok(v.layout.timeRight.length <= 1, k + ' time column ' + v.layout.timeRight)
    assert.deepEqual(v.counts, { open: 14, decisions: 12, attention: 0, blocked: 0, running: 2 })
    assert.ok(v.noTime >= 1, k + ' has a row with no time')
    assert.equal(v.covered, 0, k + ' covered by details')
  }
})

test('the saved map keeps no chat tokens and says where it came from', skip, async () => {
  const { all } = await run()
  const s = all.wide.stored
  assert.equal(s.key, 'lastSnapshot')
  assert.deepEqual(s.home, {})
  assert.ok(s.tokens.every((t: unknown) => t === null))
  assert.equal(s.source, 'test')
  assert.equal(s.v, 6)
})

// ---- 0.5.2 ----
test('0.6.0: one layout grid: stats, section arrows and row icons on the content edge, labels, titles, who, story and decisions on the text column, times and actions on the right edge', skip, async () => {
  const { all } = await run()
  for (const k of ['wide', 'narrow', 'layout-340-light', 'layout-480-dark', 'layout-1200-light', 'layout-1200-dark', 'v6']) assert.deepEqual(all[k].grid, [], k)
})

test('0.5.2/0.5.3 header: the version from orca-plugin.json on one line; a tinted project logo in the text colour at 340, 480 and 1200, light and dark', skip, async () => {
  const { all } = await run()
  for (const k of ['wide', 'narrow', 'layout-340-light', 'layout-340-dark', 'layout-480-light', 'layout-1200-dark', 'saved']) {
    const h = all[k].header
    assert.equal(h.ver, VERSION, k)
    assert.equal(h.title, 'Bot Control', k)
    assert.equal(h.aria, 'Bot Control ' + VERSION, k)
    assert.equal(h.rows, 1, k + ': the header wrapped')
    assert.ok(h.height <= 32, k + ': header ' + h.height + ' px tall')
    assert.equal(h.clipped, 0, k)
    assert.ok(h.logoH >= 11 && h.logoH <= 16, k + ': logo ' + h.logoH)
    assert.equal(h.logoFill, true, k + ': the logo follows the text colour')
  }
  // The version comes from the saved map's worker reply only: the saved frame never got one, yet the
  // status reply carried it.
  assert.ok(all.wide.header.logoH > all.narrow.header.logoH, 'the logo shrinks at 340')
})

test('0.5.2: Ops working in its own chat shows once, on its newest task, in the list and in its details', skip, async () => {
  const { all } = await run()
  const v = all.ops
  assert.deepEqual(v.opsRows.map((r: any) => [r.key, r.state]), [['t:u5', 'k-running'], ['t:u6', 'k-open']])
  assert.ok(v.opsRows[0].meta.includes('Agent running'), v.opsRows[0].meta)
  assert.equal(v.ownChat, 0)
  assert.equal(v.counts.running, 2)
  // 0.8.0: the Running cell says what runs, by kind: one worker (drun) and Ops's own chat; the tip says it touches 2 items.
  assert.equal(v.runCell.text, '1 worker · 1 chat')
  assert.ok(v.runCell.tip.includes('2 items have running work'), v.runCell.tip)
  // Details: the agent is on the task it works on; no separate "Agent running" row.
  assert.deepEqual(v.detailNow, ['Bot Control 0.5.2 | #5 · Agent running', 'Older Ops work | #6 · In progress, no worker'])
})

test('0.5.2: the saved view never says "No confirmed events yet" while the fresh read loads', skip, async () => {
  const { all } = await run()
  const v = all.saved
  assert.ok(v.cached.includes('saved map'), v.cached)
  assert.equal(v.noEvents, false)
  assert.ok(v.placeholders >= 1, 'a quiet placeholder stands in for the events')
  // A decision still says what it asks, from the saved item.
  assert.equal(v.decisionAsk, 'Which name? | 1 alpha Recommended / 2 beta')
})

// ---- 0.6.0 ----
test('0.6.0: the Work tab has sections with counts, Needs you first; zero counts are muted and not buttons', skip, async () => {
  const v = (await run()).all.v6
  assert.deepEqual(v.groups.map((g: any) => g[0]), ['needs', 'running', 'waiting', 'scheduled'])
  assert.deepEqual(v.groups[0], ['needs', 'Needs you', 3])
  assert.deepEqual(v.zero, [])
  const l = (await run()).all['layout-1200-light']
  assert.deepEqual(l.counts.attention, 0)
})

test('0.6.0: text hierarchy: the title is the biggest, the question second, the context muted and clamped to two lines', skip, async () => {
  const v = (await run()).all.v6
  assert.ok(v.type.title >= 15 && v.type.title <= 16, 'title ' + v.type.title)
  assert.ok(v.type.titleW >= 600)
  assert.ok(v.type.rowTitle >= 15)
  assert.equal(v.type.q, 13)
  assert.equal(v.type.qW, 400)
  assert.ok(v.type.max < v.type.title, 'nothing on the row is as big as its title: ' + v.type.max)
  assert.ok(v.type.story < v.type.q)
  assert.deepEqual([v.ctx.lines, v.ctx.clamped, v.ctx.muted], [2, true, true])
  assert.ok(v.ctx.after > 2, 'a press shows it all')
  assert.equal(v.ctx.rowOpen, 'false', 'the press on the context does not fold the row')
})

test('0.8.0: options are buttons, the recommended one primary; a press sends a handoff after 5 s of Undo, then the row shows it sent', skip, async () => {
  const v = (await run()).all.v6
  assert.deepEqual(v.opts, [['BUTTON', true, '1BlueRecommended'], ['BUTTON', false, '2Dark green']])
  assert.equal(v.confirm, null, 'one press: no confirm step, the Undo window is the safety')
  assert.ok(/^Sending to X in [45] s$/.test(v.undo), v.undo) // 0.10.4: who and how long; the chosen button itself shows which option
  assert.deepEqual(v.afterUndo, { opts: 2, sent: 0 })
  // 0.10.4: sent is not done; the row says whom it waits for. The request carries its own id (never sent twice).
  assert.ok(/^Sent, waiting for/.test(v.sent.row), v.sent.row)
  assert.equal(v.sent.req.length, 1)
  const { id, q, ...req } = v.sent.req[0][1]
  // The signature keeps the original question line and choices; eventId corresponds to item u41 (no eventId in v6 fixture).
  // Only the structured question belongs in prompt, and the task identifies item u41.
  assert.deepEqual(req, { bot: 'BERTH-X', number: 41, label: 'Blue', eventId: '', task: 't:u41', prompt: 'Which sail?' })
  assert.equal(q, 'ctx Which sail? - Blue (recommended) - Dark green')
  assert.ok(typeof id === 'string' && id.length >= 8, id)
})

test('0.6.0: with no way to answer from a plugin, an option opens the item in Orca with it copied, and says so', skip, async () => {
  const v = (await run()).all.v6
  assert.deepEqual(v.open.req, ['openItem', {
    bot: 'BERTH-X', number: 41, copy: 'Dark green', task: 't:u41',
    q: 'ctx Which sail? - Blue (recommended) - Dark green', eventId: ''
  }])
  assert.equal(v.open.toast, 'Opened #41 in Orca. “Dark green” is copied: pick it there.')
  assert.ok(v.tabInd <= 1, 'the tab underline sits under the selected tab, off by ' + v.tabInd)
  assert.equal(v.open.row, '✓Copied and opened in Orca. Confirm your answer only in the original item.')
  assert.deepEqual(v.open.pressed, ['2Dark green'])
})

test('0.6.0: Open chat says where it opened, never nothing', skip, async () => {
  const v = (await run()).all.v6
  assert.equal(v.chat.toast, "Opened X's chat on Den Desktop, not in this window")
})

test('0.6.0: a waiting row shows what it waits on as a chip; rows name their action; a bot in its own chat is a header indicator', skip, async () => {
  const v = (await run()).all.v6
  assert.equal(v.wait.chip, 'Tugboat · 12-18 10:30')
  assert.equal(v.wait.gist, false, 'the note is not repeated in quotes')
  // 0.6.1: no "Waiting" tag inside the Waiting section.
  assert.equal(v.wait.pill, '')
  assert.equal(v.wait.hov, 'Open PR')
  assert.equal(v.wait.url, 'https://github.com/example/shop/pull/103')
  // 0.6.1: the row action says what it opens (it opens the item, so it is not called "Open chat").
  assert.ok(v.hov.some((h: string) => /^Open #\d+$/.test(h)) && !v.hov.includes('Open chat'), v.hov.join())
  assert.deepEqual(v.self, { shown: true, text: 'Crew Training working', rows: 0 })
})

test('0.6.0: running rows breathe; a changed row fades a highlight and a new row slides in', skip, async () => {
  const v = (await run()).all.v6
  // 0.6.2: one breath: the dot and the row's still accent, no edge that moves.
  assert.deepEqual(v.anims.filter((a: string) => ['pulse', 'edge', 'accent'].includes(a)), ['accent', 'pulse'])
  assert.ok(v.changed.includes('t:u42'), v.changed.join())
  assert.ok(v.entered.includes('t:u77'), v.entered.join())
})

// ---- 0.6.1 ----
test('0.6.1: a section does not repeat its own state on every row; only a state that differs keeps its tag', skip, async () => {
  const v = (await run()).all.v61
  const tag = (g: string, k: string) => v.pills.filter((p: any) => p[0] === g && p[1] === k).map((p: any) => p[2])
  assert.deepEqual(tag('needs', 'decision'), [''])
  assert.deepEqual(tag('needs', 'attention'), ['Failed'])
  assert.ok(tag('running', 'running').length && tag('running', 'running').every((x: string) => x === ''))
  assert.ok(tag('scheduled', 'scheduled').every((x: string) => x === ''))
})

test('0.6.1: questions with no reply open to their words, who asked whom, what happened after, and buttons that do something', skip, async () => {
  const v = (await run()).all.v61
  assert.equal(v.loose.count, '1', 'the settled question leaves the count')
  assert.equal(v.loose.sub, '1 settled elsewhere')
  assert.deepEqual(v.loose.rows, [['Which device for the nightly run?', 'Stale', false], ['여름 축제 포스터 색 고르기 제안', 'Settled elsewhere', true]])
  assert.equal(v.open.expanded, 'true')
  assert.ok(v.open.body.startsWith('Line one of the question'), v.open.body)
  assert.equal(v.open.clamped, true)
  assert.equal(v.open.more, true)
  assert.ok(v.open.facts[0].startsWith('Tugboat asked Manager · '), v.open.facts[0])
  assert.ok(v.open.facts.some((f: string) => f.startsWith('Orca: Manager ended its turn without answering')), v.open.facts.join('|'))
  assert.ok(v.open.facts.includes('Asked over 24 h ago and still open'))
  assert.deepEqual(v.open.acts, [["Open home chat · Manager", true], ["Open home chat · Tugboat", true]])
  assert.equal(v.open.idMain, false, 'no raw id as content')
  assert.equal(v.open.idMeta, 'msg_open1')
  assert.equal(v.open.stillOpen, 'true', 'a press inside the open part does not fold it')
  assert.equal(v.open.moreFull, true)
  assert.deepEqual(v.open.chatReq, ['openChat', { token: 'tok-home-sam' }])
  assert.equal(v.open.chatToast, "Opened Manager's chat in this window")
  assert.ok(v.settled.facts.some((f: string) => f.startsWith('Settled in Manager #91')), v.settled.facts.join('|'))
  assert.ok(v.settled.acts.includes('Open Manager #91'), v.settled.acts.join())
  assert.deepEqual(v.settled.req, ['openItem', { bot: 'SAM', number: 91, copy: '' }])
  assert.equal(v.settled.toast, 'Opened Manager #91 in this window')
})

test('0.6.1: every expand and collapse moves (motion classes on, then off); motion off and reduced motion are instant', skip, async () => {
  const { all, reduced } = await run()
  const v = all.v61
  assert.deepEqual([v.open.anim, v.open.shut, v.open.moving], [true, false, true], 'opening: it grows from shut')
  assert.equal(v.open.after, false, 'the motion class is removed when it ends')
  assert.equal(v.close.anim, true, 'closing: shrinking with the ease-in class')
  assert.equal(v.close.gone, true)
  assert.equal(v.foldAnim, true, 'a section header folds with the same motion')
  assert.equal(v.foldAnimAfter, false)
  assert.equal(v.open.moreAnim, true, '"More" grows the text')
  assert.deepEqual(v.paused, { anim: false, open: true }, 'Motion off: open at once, no motion class')
  assert.deepEqual([reduced.fxAnim, reduced.fxOpen], [false, true], 'reduced motion: open at once')
})

test('0.6.1: a row with nothing to open is not a disclosure: no chevron, a press opens its target and says so', skip, async () => {
  const v = (await run()).all.v61
  assert.deepEqual([v.flat.flat, v.flat.chev, v.flat.expanded], [true, false, null])
  assert.deepEqual([v.flat.req[0], v.flat.req[1].bot, v.flat.req[1].number, !!v.flat.req[1].id], ['openWorker', 'TUGBOAT', 3, true]) // 0.15.7: a completed worker's row opens the worker
  assert.equal(v.flat.toast, 'Opened worker in this window')
})

test('0.6.2 / 0.8.8: the Bots tab and Work tab agree on who is active; state-only cards drop the header dot, format live sessions as "● Chat | ● N workers", compact when idle, wider when running, Manager hub size', skip, async () => {
  const v = (await run()).all.v61
  assert.deepEqual(v.bots.activeCells, v.bots.activeBots)
  assert.deepEqual(v.bots.activeBots, v.bots.workBots)
  assert.deepEqual(v.bots.activeBots, ['CREW-TRAINING', 'HELPER', 'PIER-WEIGHER', 'SAM'])
  assert.equal(v.bots.noTitleRows, 0, 'no task title row on map cards (titles live in hover card)')
  assert.equal(v.bots.nameDots, 0, 'no status dot next to bot name on cards')
  // [the one attention badge, state line (live sessions or IDLE), done today]
  assert.deepEqual(v.bots.rows['DEV-Y'], ['✕1 Failed', 'IDLE', ''])
  assert.deepEqual(v.bots.rows['BERTH-X'], ['◆1 Decision', 'IDLE', ''])
  assert.deepEqual(v.bots.rows['PIER-WEIGHER'][0], '■1 Blocked', 'failed > decision > blocked: one mark, the most urgent')
  assert.deepEqual(v.bots.rows.HELPER, ['', '1 Worker', ''], 'a worker no item links still counts, in words')
  assert.deepEqual(v.bots.rows['CREW-TRAINING'], ['', '1 Chat', ''])
  assert.deepEqual(v.bots.sesMeta['CREW-TRAINING'], { dots: 1, seps: 0, text: '1 Chat' })
  assert.deepEqual(v.bots.sesMeta.HELPER, { dots: 1, seps: 0, text: '1 Worker' })
  assert.deepEqual(v.bots.sesMeta['PIER-WEIGHER'], { dots: 1, seps: 0, text: '7 Workers' })
  assert.deepEqual(v.bots.rows.TUGBOAT, ['?1 No reply', 'IDLE', '1 done today'])
  assert.equal(v.bots.todayTip, '1 worker finished in the last 24 h · press to see them')
  assert.deepEqual(v.bots.rows['SAILING-PLANNER'], ['', 'IDLE', ''], 'only chats older than 24 h: nothing')
  // One size for every card, idle or running; a manager's is bigger.
  assert.deepEqual(v.bots.cardSizes.idle, v.bots.cardSizes.run, 'the same size idle and running')
  assert.deepEqual(v.bots.cardSizes.idle, { w: 210, h: 62 }); assert.deepEqual(v.bots.cardSizes.mgr, { w: 246, h: 80 })
  // One breath: the sessions dot and the running border glow (on ::before, never on .node itself), 3 s, in phase.
  assert.deepEqual(v.bots.pulse, ['pulse', 3000, 'breathe', 3000, true, '::before', 0])
})

test('0.6.2 / 0.8.8 / 0.9.2: Owner keeps the 0.9.0 round photo + name with a transparent rectangular outline border (not a bot card), warm-gold photo halo, no crown, decisions waiting below, no dot, no breath', skip, async () => {
  const v = (await run()).all.v61
  assert.deepEqual({ noimg: v.bots.me.noimg, initial: v.bots.me.initial, act: v.bots.me.act, name: v.bots.me.name, d: v.bots.me.d, crown: v.bots.me.crown, dot: v.bots.me.dot, anim: v.bots.me.anim },
    { noimg: true, initial: 'Y', act: 'needs', name: 'You', d: '1 decision waiting ›', crown: false, dot: false, anim: 0 })
  assert.equal(v.bots.me.aria, 'You: 1 decision waiting')
  assert.equal(v.bots.me.hasCardRows, 0, 'Owner does not use bot card .cr1/.cr3 layout')
  assert.equal(v.bots.me.bg, 'rgba(0, 0, 0, 0)', 'Owner outer node is transparent')
  assert.equal(v.bots.me.boxBg, v.bots.me.page, 'its box is as the page: lines pass behind it')
  assert.equal(v.bots.me.border, '1px')
  assert.equal(v.bots.me.borderStyle, 'solid')
  assert.equal(v.bots.me.radius, '8px')
  assert.equal(v.bots.me.avW, 64, 'round 64 px Owner photo restored')
  assert.equal(v.bots.me.avRadius, '50%', 'Owner photo is circular')
  assert.ok(v.bots.me.halo && v.bots.me.halo !== 'none' && v.bots.me.halo.split(/,\s*(?=rgb|color)/).length >= 3, 'steady warm-gold halo around round photo: ' + v.bots.me.halo)
})

test('0.6.2: details: Needs attention, Now, Queue, Activity; Activity has text tabs, day separators and a Completed tab', skip, async () => {
  const v = (await run()).all.v61
  assert.deepEqual(v.secs, ['Chats', 'Needs attention', 'Now', 'Queue', 'Activity'])
  assert.deepEqual(v.atabs.map((t: any) => t[0]), ['all', 'msg', 'ses', 'done'])
  assert.equal(v.atabs[0][1], 'true')
  assert.equal(v.atabAfter, 'done')
  assert.deepEqual(v.days, ['Today'])
})

test('0.8.8: controls that were under the map are gone; a light runs round a working card', skip, async () => {
  const v = (await run()).all.v61
  assert.equal(v.bots.controls, 0, 'no #orbit-nav, #filter, .map-foot, #help or toolbars')
  assert.deepEqual(v.bots.seams, v.bots.activeBots, 'a light runs round every working card, and only those')
})

test('pressing a group\'s name goes near it, Esc back; Left/Right arrows turn the map; a state change keeps the card\'s size and formats "● Chat | ● 1 worker"; details Now and Activity fold and persist across bots', skip, async () => {
  const v = (await run()).all.v61
  assert.deepEqual(v.bots.start, { orbit: true, front: true })
  assert.equal(v.bots.group.orbit, false); assert.equal(v.bots.group.front, false)
  assert.ok(v.bots.group.names.includes('lights'))
  assert.deepEqual(v.bots.back, { orbit: true, front: true })
  assert.notEqual(v.bots.keys.right, v.bots.keys.yaw0, 'ArrowRight turns it'); assert.equal(v.bots.keys.left, v.bots.keys.yaw0, 'ArrowLeft turns it back')
  assert.equal(v.bots.resize.after, v.bots.resize.before, 'idle -> running keeps the card\'s size: ' + JSON.stringify(v.bots.resize))
  assert.equal(v.bots.resize.overlaps, 0, 're-layout has zero overlapping cards')
  assert.deepEqual(v.bots.resize.both, { text: '1 Chat|1 Worker', dots: 2, seps: 1 })
  assert.deepEqual(v.bots.resize.detBoth, { text: 'Active · 1 Chat|1 Worker', dots: 2, seps: 1 })
  // Collapsible Now and Activity in #detail: start open, fold with aria-expanded + shut + inert, persist across bots.
  assert.deepEqual(v.detailFold.init, ['true', 'true'])
  assert.deepEqual(v.detailFold.afterClose, { exp: 'false', shut: true, inert: true })
  assert.deepEqual(v.detailFold.otherBot, { bot: 'Manager', nowExp: 'false', nowShut: true, actExp: 'true' })
  assert.deepEqual(v.detailFold.actClosed, { exp: 'false', shut: true })
})

test('a live question adds one real synapse, shows on line hover, opens its evidence, and respects Motion off', skip, async () => {
  const v = (await run()).all.v61.bots.newMessage
  // A live post carries the whole 24 h message list: here one question (the inferred one draws nothing)
  // and the decision that still waits.
  assert.deepEqual(v.edges, ['BERTH-X|ME', 'HELPER|TUGBOAT'])
  assert.ok(v.text.includes('Ops ↔ Tugboat') && v.text.includes('New question'), v.text)
  assert.equal(v.pulses, 0)
  assert.equal(v.open, true)
})

// 0.8.4 / 0.8.7: the Coordinator (HARBOR-SKIPPER / HARBOR-LEAD) shows as "Manager" everywhere through
// the one alias table, like every other bot (dropping the Harbor prefix and title-cased).
test('0.8.7: Usage by bot, wait chips, warnings and the home chat name the Coordinator Manager; one Usage row for both of its names', skip, async () => {
  const v = (await run()).all.names
  assert.deepEqual(v.usageRows, ['HARBOR-PIER-WEIGHER | 800', 'HARBOR-LEAD | 800', 'HARBOR-HELPER | 200', 'Other (not a bot) | 100'])
  assert.ok(!v.usageRows.some((r: string) => /Harbor |HARBOR LEAD|Sam/.test(r)), v.usageRows.join(', '))
  // A bare "Sam" in a wait note is Sam the person; HARBOR-LEAD is the Coordinator.
  assert.deepEqual(v.chips, { 'Wait for Sam': 'You', 'Wait for the Coordinator': 'Manager' })
  assert.ok(v.warning.includes('Manager #7 · Waiting 24h+'), v.warning)
  // Its pane is titled with its Orca name: that is its home chat working, not a chat called "HARBOR-LEAD".
  assert.deepEqual(v.coordChat && [v.coordChat.act, v.coordChat.token], ['chat', 'tok-home-sam'])
  assert.ok(v.coordChat.title.startsWith('Home chat of Manager'), v.coordChat.title)
  assert.ok(!/HARBOR-LEAD|HARBOR-SKIPPER/.test(v.coordNow), v.coordNow)
  // 0.10.1: "Other (not a bot)" omits the bar (different denominator from bot max) and shows its number + "N% of total" (100 / 1900 = 5%).
  assert.deepEqual(v.otherBar, { w: '', share: '5% of total', sub: 'Your own chats and other projects' })
})

// 0.8.5: the monthly API credit is one more limit bar: Claude's mark and colour, used / $50.00 "est.",
// when it resets, and the hover and "About these numbers" say it is a list-price estimate.
test('0.8.6 / 0.9.1: the OpenCode row separates estimated Claude API credit from plan limits and shows the reset date', skip, async () => {
  const c = (await run()).all.names.credit
  assert.ok(c, 'credit bar shown')
  assert.equal(c.plan, 'Claude API credit')
  assert.equal(c.used, '$0.07 of $50.00 used · est.')
  assert.equal(c.left, '$49.93 left')
  assert.equal(c.reset, '· resets Jan 1')
  assert.equal(c.note, 'Credit, not a plan limit')
  assert.ok(c.mark, 'OpenCode mark')
  assert.equal(c.w, '99.9%', 'the bar shows the amount left')
  assert.equal(c.footCount, 0, 'About these numbers footer removed')
})

test('0.8.7: Usage table shows the tightest limit, all readings on expansion and separate bot and Other scales', skip, async () => {
  const { all } = await run()
  // Collapsed primary rows show both valid 5-hour and weekly windows with exact percentages,
  // omitting expired/stale unused readings (Claude session is GONE, never guessed), while extra limits appear in Other & detail.
  const want = [
    ['claude', 'Claude', 'Pro', [['Weekly', '60% left']], ['Weekly, Fable 15%']],
    ['codex', 'Codex', 'Go', [['5-hour', '90% left'], ['Weekly', '70% left']], []],
    ['antigravity', 'Antigravity', '', [['5-hour · Gemini models', '100% left'], ['Weekly · Gemini models', '3% left']], []],
    ['opencode', 'OpenCode', 'Claude API credit', [['$0.07 of $50.00 used · est.', '$49.93 left']], []]
  ]
  const reset = (name: string, left: number) => [name + ' · resets in 5 h (Wed 17:00)', left + '% left', left + '%']
  for (const k of ['usage-1200-light', 'usage-1200-dark', 'usage-340-light', 'usage-340-dark']) {
    const v = all[k]
    assert.deepEqual(v.table, { border: ['1px', 'solid'], radius: '8px', shadow: 'none', bgImg: 'none' }, k)
    assert.deepEqual(v.cols.map((c: any) => [c.p, c.header, c.plan, c.shown, c.other]), want, k)
    assert.deepEqual(v.cols.map((c: any) => c.bars), [
      [reset('Weekly', 60), reset('Weekly, Fable', 15)],
      [reset('5-hour', 90), reset('Weekly', 70)],
      [reset('5-hour · Gemini models', 100), reset('Weekly · Gemini models', 3)],
      [['$0.07 of $50.00 used · est.', '$49.93 left', '99.9%']]
    ], k)
    assert.match(v.cols[3].detail, /from OpenCode/)
    for (const [i,c] of v.cols.entries()) {
      assert.deepEqual([c.initial,c.expanded,c.drawer,c.closed], ['false','true',c.p,true], k + ' disclosure for ' + c.p)
      assert.equal(c.mark, true, k + ' agent logo')
      assert.ok(c.pad[0] >= 7 && c.pad[1] >= 12, k + ' row padding ' + c.pad)
      assert.ok(!i || c.top >= v.cols[i-1].bottom && c.left === v.cols[i-1].left, k + ' aligned rows')
      const [agent, limit, gap] = c.grid
      assert.ok(k.includes('1200') ? agent < limit && gap < 0 : agent === limit && gap >= 0, k + ' limit beside or below agent')
      assert.equal(c.overflow, 0, k + ' expanded table fits')
    }
    assert.deepEqual(v.barFill, [true,true,true,true,true,true], k + ' six visible 6px bars (1 Claude + 2 Codex + 2 Antigravity + 1 OpenCode)')
    assert.equal(v.overflow, 0, k + ' no overflow'); assert.ok(v.pageOverflow <= 0, k + ' page does not scroll sideways')
    // 0.10.1: bots scale to max bot tokens (Pier Weigher = 800 -> 100%) even when "Other (not a bot)" is larger (4000),
    // while "Other (not a bot)" renders below a divider with NO bar — only token count + "74% of total".
    const other = v.agents.find((a: any) => a.other), pr = v.agents.find((a: any) => a.who === 'HARBOR-PIER-WEIGHER')
    assert.ok(other && pr, k + ' agent rows')
    assert.equal(pr.barW, '100%', k + ' top bot fills 100% of bot scale without being crushed by Other')
    assert.equal(other.barW, '', k + ' Other (not a bot) omits bar so its total denominator is not misread against bot bars')
    assert.equal(other.share, '74% of total', k + ' Other (not a bot) shows share of total')
    assert.equal(other.sub, 'Your own chats and other projects', k + ' secondary description visible')
    assert.ok(other.tip.includes('Your own chats and other projects'), k + ' tooltip description')
  }
  const ng = all['usage-nogemini']
  assert.deepEqual(ng.cols.map((c: any) => [c.p, c.header]), [['claude', 'Claude'], ['codex', 'Codex'], ['opencode', 'OpenCode']])
})

test('0.8.9: direct Orca clicks (hover card, badges, sessions line), work strip trace, line hover/click, arrival labels, Laptop, IDLE caps, bigger Manager name', skip, async () => {
  const v = (await run()).all.v89
  assert.deepEqual(v.errors, [], 'no runtime errors in v89')
  // Manager: no COORDINATOR tag, larger name (~1.3-1.4x), Coordinator kept in aria-label, IDLE uppercase bold,
  // and "1 Waiting" status with visible space and capitalized word.
  assert.equal(v.mgr.tagC, 0, 'no visible COORDINATOR tag')
  assert.ok(v.mgr.nameSize / v.mgr.otherSize >= 1.2, 'Manager name bigger: ' + JSON.stringify(v.mgr))
  assert.ok(v.mgr.aria.includes('Coordinator'), v.mgr.aria)
  assert.equal(v.mgr.idle, 'IDLE')
  assert.ok(v.mgr.idleWeight >= 700, 'IDLE bold: ' + v.mgr.idleWeight)
  assert.equal(v.mgr.attText, '○1 Waiting', 'capitalized Waiting badge')
  assert.equal(v.mgr.attInnerText, '○ 1', 'on a card this small the mark and its number show; the word is in the tip and the label')
  assert.match(v.mgr.aria, /1 Waiting/)
  // Laptop: Last seen, its real message line, the hover card's note.
  assert.match(v.laptop.state, /^Last seen /)
  assert.equal(v.laptop.hasEdge, true, 'real HELPER|LAPTOP edge drawn')
  assert.match(v.laptop.peekText, /Runs on the Laptop/)
  // Sessions line (J + L): counted & capitalised, direct Orca clicks without opening #detail.
  assert.deepEqual(v.sessions.btns.map((b: any) => b.text), ['2 Chats', '2 Workers'])
  assert.equal(v.sessions.detAfterChat, false, 'clicking Chats does not open side panel')
  assert.equal(v.sessions.detAfterWorker, false, 'clicking Workers does not open side panel')
  assert.deepEqual(v.sessions.reqs[0], ['openChat', { token: 'tok-weigher-2' }], 'opens most recently active chat')
  assert.deepEqual(v.sessions.reqs[1], ['openWorker', { id: 'w-new', bot: 'PIER-WEIGHER', number: 70 }], 'opens most recently active worker')
  // Part A: hover card rows open Orca directly + clickable attention badges.
  assert.ok(v.partA.pkBtns.length >= 4 && v.partA.pkBtns.every((b: any) => b.hasArr), 'hover card rows have arrows')
  assert.deepEqual(v.partA.pkChatReq[0], ['openChat', { token: 'tok-weigher-2' }])
  assert.deepEqual(v.partA.pkWorkReq[0][0], 'openWorker')
  assert.deepEqual(v.partA.attOne, { reqs: [['openItem', { bot: 'BOAT-REPAIRS', number: 15, copy: '' }]], detailOpen: false })
  assert.deepEqual(v.partA.attMany, { detailOpen: true, title: 'Crew Rosters', hasQueue: true })
  // Part B: Active Work strip (<= 5 chips, Korean title preserved, hover dims + steps + breadcrumb, click opens item).
  assert.ok(v.partB.chipCount >= 4 && v.partB.chipCount <= 5, 'strip chip count: ' + v.partB.chipCount)
  assert.ok(v.partB.stripH <= 32, 'compact single-row strip: ' + v.partB.stripH)
  assert.equal(v.partB.title, '상품권 PR 101 리뷰')
  assert.ok(v.partB.crumb.includes('Manager › Gift Cards › Pier Weigher') && v.partB.crumb.includes('waiting'), v.partB.crumb)
  assert.deepEqual(v.partB.lit, ['BERTH-GIFT-CARDS', 'PIER-WEIGHER', 'SAM'])
  assert.deepEqual(v.partB.stepBadges, [['BERTH-GIFT-CARDS', '2'], ['PIER-WEIGHER', '3'], ['SAM', '1']])
  assert.ok(v.partB.dimCount >= 5, 'non-participating cards dim')
  assert.deepEqual(v.partB.clickReqs, [['openItem', { bot: 'BERTH-GIFT-CARDS', number: 42, copy: '' }]])
  assert.equal(v.partB.afterLeaveSteps, 0, 'leaving strip clears step badges')
  // Part E: Line hover tooltip (count, time, subject, open question) + click opens pair-filtered Activity.
  assert.equal(v.partE.edge, 'BERTH-GIFT-CARDS|SAM')
  assert.equal(v.partE.tipShown, true)
  assert.ok(v.partE.tipText.includes('Gift Cards') && v.partE.tipText.includes('Manager') && v.partE.tipText.includes('2 messages') && v.partE.tipText.includes('PR 101 리뷰 요청'), v.partE.tipText)
  assert.ok(v.partE.qTipText.includes('Open question:') && v.partE.qTipText.includes('봉투 그림 확인'), v.partE.qTipText)
  assert.ok(v.partE.pairBar.includes('Filtered to') && v.partE.pairBar.includes('Show all'), v.partE.pairBar)
  assert.equal(v.partE.filteredMsgs, 2, 'Activity filtered to the 2 messages between Manager and Gift Cards: ' + v.partE.pairBar)
  assert.equal(v.partE.afterClearPairBar, false, 'Show all clears pair filter')
  // Part F: Arrival label on live comet (one at a time, replaced on second arrival, clears).
  assert.deepEqual(v.partF.arr1, { text: 'Handoff · PR 101 리뷰', count: 1 })
  assert.deepEqual(v.partF.arr2, { text: 'Reply · 돛 확인', count: 1 })
  assert.ok(v.partF.hit > 0, 'the card it reached shines')
  assert.equal(v.partF.arrAfter, 0)
})

test('0.9.1 / 0.9.2: Owner is not a bot card (0.9.0 round photo + name with rectangular outline border, pending line only when pending), Owner -> bot prompt lines/tooltip/Activity/comet, cross-bot worker ownership, folding Needs attention + Queue', skip, async () => {
  const v = (await run()).all.v91
  assert.deepEqual(v.errors, [], 'no runtime errors in v91')
  // Owner with 1 pending decision: not a bot card, transparent rectangular outline border, pending line below border
  assert.equal(v.owner.withDec.name, 'You')
  assert.equal(v.owner.withDec.hasCardRows, 0, 'Owner does not render bot card .cr1/.cr3 rows')
  assert.equal(v.owner.withDec.nodeBg, 'rgba(0, 0, 0, 0)', 'Owner wrapper has transparent background')
  assert.equal(v.owner.withDec.nodeBorder, '0px', 'Owner wrapper itself has no card border')
  assert.equal(v.owner.withDec.boxBorder, '1px', 'Owner has rectangular outline border')
  assert.equal(v.owner.withDec.boxBorderStyle, 'solid')
  assert.equal(v.owner.withDec.boxRadius, '8px')
  assert.equal(v.owner.withDec.boxShadow, 'none', 'Owner outline box has no card shadow')
  assert.equal(v.owner.withDec.avW, 64, 'round 64 px photo restored')
  assert.equal(v.owner.withDec.avH, 64)
  assert.equal(v.owner.withDec.avRadius, '50%', 'photo stays circular')
  assert.ok(v.owner.withDec.boxW < v.owner.withDec.idleW, 'Owner outline hugs photo+name rather than bot card width: ' + v.owner.withDec.boxW + ' < ' + v.owner.withDec.idleW)
  assert.equal(v.owner.withDec.d, '1 decision waiting ›')
  assert.equal(v.owner.withDec.dHidden, false)
  assert.equal(v.owner.withDec.dInBox, true, 'the pending line stands under the name, in its box')
  // With 0 pending decisions: no "No pending decisions", pending line hidden; 0.10.3: the room stays (until 0.10.2 it shrank)
  assert.equal(v.owner.withoutDec.name, 'You')
  assert.equal(v.owner.withoutDec.d, '')
  assert.equal(v.owner.withoutDec.dHidden, true)
  assert.equal(v.owner.withoutDec.hasDec, false)
  assert.equal(v.owner.withoutDec.hasNoPendingText, false, 'No pending decisions text removed')
  assert.equal(v.owner.withoutDec.aria, 'You')
  assert.equal(v.owner.withoutDec.boxW, v.owner.withDec.boxW, 'outline box width stays steady with or without pending decision')
  assert.equal(v.owner.withoutDec.roomH, v.owner.withDec.roomH, '0.10.3: Owner keeps the pending line\'s room when nothing is pending')
  assert.equal(v.owner.withoutDec.mgrTop, v.owner.withDec.mgrTop, '0.10.3: the map below Owner does not move')

  // Cross-bot linked worker: counts ONLY for starter (HELPER), not Manager (SAM); Manager item detail marks "by Ops"
  assert.equal(v.crossWorker.opsActive, true)
  assert.match(v.crossWorker.opsRow, /1 Worker/)
  assert.equal(v.crossWorker.mgrActive, false, 'Manager not running for HELPER worker')
  assert.equal(v.crossWorker.mgrRow, 'IDLE')
  assert.match(v.crossWorker.mgrDetailWorker, /by Ops/)

  // Owner -> bot prompt lines: weighted by count, hover tooltip, click opens Activity filtered to the pair with the owner, live comet
  assert.ok(v.ownerLine.edges.includes('HELPER|ME') && v.ownerLine.edges.includes('ME|SAM'), 'Owner -> bot edges drawn: ' + JSON.stringify(v.ownerLine.edges))
  assert.ok(v.ownerLine.wOps > v.ownerLine.wMgr && v.ownerLine.wMgr > 0, 'HELPER|ME (2 prompts) heavier than ME|SAM (1 prompt): ' + v.ownerLine.wOps + ' ' + v.ownerLine.wMgr)
  assert.equal(v.ownerLine.hovered, 'HELPER|ME')
  assert.ok(v.ownerLine.tipText.includes('You → Ops') && v.ownerLine.tipText.includes('2 prompts') && v.ownerLine.tipText.includes('You → Ops: Please paint the small'), v.ownerLine.tipText)
  assert.deepEqual(v.ownerLine.press, ['Ops', true, false])
  assert.equal(v.ownerLine.detailTitle, 'Ops')
  assert.ok(v.ownerLine.pairBar.includes('You → Ops') && v.ownerLine.pairBar.includes('Show all'), v.ownerLine.pairBar)
  assert.equal(v.ownerLine.promptRows.length, 2)
  assert.ok(v.ownerLine.promptRows[0].startsWith('You asked Ops: '), v.ownerLine.promptRows[0])
  assert.ok(v.ownerLine.promptRows[1].startsWith('You asked Ops: Paint the small boat first'), v.ownerLine.promptRows[1])
  assert.ok(v.ownerLine.livePulses >= 1, 'live Sam prompt launches comet')

  // Every side panel section folds (Needs attention, Now, Queue, Activity), persists across bots, Queue keeps Show N more
  assert.deepEqual(v.allFold.secs, ['det:sec:attention', 'det:sec:chats', 'det:sec:now', 'det:sec:queue', 'det:sec:activity'])
  assert.deepEqual(v.allFold.init, ['true', 'true', 'false', 'true'])
  assert.equal(v.allFold.queueInitRows, 3)
  assert.equal(v.allFold.queueMoreBtn, 'Show 2 more')
  assert.deepEqual(v.allFold.afterCollapse, { attExp: 'false', attShut: true, attInert: true, qExp: 'false', qShut: true, qInert: true })
  assert.deepEqual(v.allFold.persisted, { attExp: 'false', attShut: true, qExp: 'false', qShut: true })
  assert.equal(v.allFold.queueAfterMore, 5)
})

test('0.9.1: Usage refresh button (spins, usage-only force request, timestamp tooltip, failure note), removed blurb/About, aligned By model legend at 1300px and 340px', skip, async () => {
  const { all } = await run()
  const wide = all.v91, narrow = all['v91-narrow']
  assert.deepEqual(narrow.errors, [], 'no runtime errors in v91-narrow')
  // Removed subtitle blurb, removed About section, removed inline "(not in the bars)"
  for (const [label, v] of [['wide', wide], ['narrow', narrow]] as const) {
    assert.equal(v.usage.subCount, 0, label + ': no subtitle blurb')
    assert.equal(v.usage.footCount, 0, label + ': no About footer')
    assert.equal(v.usage.hasBlurb, false, label + ': blurb text gone')
    assert.equal(v.usage.hasAbout, false, label + ': About text gone')
    assert.equal(v.usage.hasNotInBars, false, label + ': no inline (not in the bars)')
    assert.ok(v.usage.refBtn && v.usage.refBtn.nextToTitle >= 0 && v.usage.refBtn.nextToTitle <= 20, label + ': refresh button next to Usage title')
    assert.match(v.usage.refBtn.tip, /last read .* UTC/, label + ': tooltip shows last read time')
    assert.equal(v.usage.pageOverflow, 0, label + ': no horizontal overflow')
  }
  // Refresh button behavior: spins while reading, re-reads ONLY usage ({force:true}), updates tooltip, shows short note on failure
  assert.equal(wide.usageRefresh.spinDuring, true)
  assert.equal(wide.usageRefresh.busyDuring, 'true')
  assert.equal(wide.usageRefresh.disabledDuring, true)
  assert.equal(wide.usageRefresh.spinAfter, false)
  assert.deepEqual(wide.usageRefresh.reqsAfterOk, [['usage', { force: true }]], 'refresh calls ONLY usage with force:true')
  assert.notEqual(wide.usageRefresh.tipAfter, wide.usageRefresh.tipBefore, 'last-read timestamp visibly updates after refresh')
  assert.equal(wide.usageRefresh.failNote, 'Refresh failed')
  assert.equal(wide.usageRefresh.failSpin, false)
  assert.equal(wide.usageRefresh.modelsKept, 6, 'previous usage data preserved on refresh failure')

  // The legend ranks agents and the models within each agent by tokens, independently of table order.
  for (const v of [wide, narrow]) {
    const cols = v.usage.legCols
    assert.deepEqual(cols.map((c: any) => [c.prov, c.head, c.total]), [
      ['claude', 'Claude', '10M'], ['antigravity', 'Antigravity', '7.2M'], ['codex', 'Codex', '1.2M']
    ])
    assert.deepEqual(cols.map((c: any) => c.rows.map((r: any) => [r.n,r.v])), [
      [['Opus 5.5', '6.9M'], ['Sonnet 5.5', '2.8M'], ['Haiku 5.5', '464K']],
      [['Gemini 4 Neon', '7.1M'], ['Gemini 4 Hydrogen', '96K']], [['GPT-5.4', '1.2M']]
    ])
  }
  const wideWidths = wide.usage.legCols.map((c: any) => c.width)
  assert.ok(Math.max(...wideWidths) - Math.min(...wideWidths) <= 2, 'equal column widths at 1300px: ' + JSON.stringify(wideWidths))
  assert.equal(new Set(wide.usage.legCols.map((c: any) => c.top)).size, 1, 'provider columns share one row at 1300px')
  // Right-aligned tabular values align vertically within each column
  for (const col of wide.usage.legCols) {
    const rights = col.rows.map((r: any) => r.vRight)
    assert.ok(Math.max(...rights) - Math.min(...rights) <= 1, 'right-aligned values in ' + col.prov + ': ' + JSON.stringify(rights))
    for (const r of col.rows) assert.ok(r.h <= 22, 'no mid-item wrap at 1300px: ' + JSON.stringify(r))
  }
  // Stacked at 340px with zero mid-item wrap
  assert.equal(new Set(narrow.usage.legCols.map((c: any) => c.left)).size, 1, 'provider columns stack at 340px')
  assert.equal(new Set(narrow.usage.legCols.map((c: any) => c.top)).size, 3, '3 stacked rows at 340px')
  for (const col of narrow.usage.legCols) for (const r of col.rows) assert.ok(r.h <= 22, 'no mid-item wrap at 340px: ' + JSON.stringify(r))

  // Token kinds row: 4 items aligned on 1 row at 1300px, 2x2 at 340px, Cache read muted with hover tip
  assert.deepEqual(wide.usage.splitRows.map((s: any) => s.l), ['Input', 'Output', 'Cache write', 'Cache read'])
  assert.equal(new Set(wide.usage.splitRows.map((s: any) => s.top)).size, 1, 'all 4 token kinds on one aligned row at 1300px')
  for (const s of wide.usage.splitRows) assert.ok(s.h <= 22, 'no mid-item wrap in token kinds at 1300px: ' + JSON.stringify(s))
  for (const s of narrow.usage.splitRows) assert.ok(s.h <= 22, 'no mid-item wrap in token kinds at 340px: ' + JSON.stringify(s))
  const cr = wide.usage.splitRows[3]
  assert.equal(cr.mut, true, 'Cache read styled muted')
  assert.match(cr.tip, /not counted in the bars/i)
})

test('0.9.3: running card glow animates only ::before opacity while card and content bounds, transforms, and shadows stay constant', skip, async () => {
  const bp = (await run()).all.v89.backPulse
  assert.deepEqual(bp.directAnims, [], 'no animation runs directly on .node.active')
  assert.equal(bp.pseudo, '::before', 'breathe animation runs on ::before glow layer')
  assert.deepEqual(bp.kfProps, ['opacity'], 'breathe animates ONLY opacity (never box-shadow/border/transform)')
  assert.equal(bp.samples.length, 6)
  const first = bp.samples[0]
  assert.match(first.glowBorder, /^1px solid/)
  for (const s of bp.samples.slice(1)) {
    assert.deepEqual(s.nodeRect, first.nodeRect, 'card rect constant at t=' + s.t)
    assert.deepEqual(s.cr1Rect, first.cr1Rect, 'header row rect constant at t=' + s.t)
    assert.deepEqual(s.nameRect, first.nameRect, 'name rect constant at t=' + s.t)
    assert.deepEqual(s.cr3Rect, first.cr3Rect, 'sessions row rect constant at t=' + s.t)
    assert.equal(s.holderTransform, first.holderTransform, 'CSS3D holder transform constant at t=' + s.t)
    assert.equal(s.nodeTransform, first.nodeTransform, 'node transform constant at t=' + s.t)
    assert.equal(s.nodeShadow, first.nodeShadow, 'node box-shadow constant at t=' + s.t)
    assert.equal(s.nodeBorder, first.nodeBorder, 'node border-color constant at t=' + s.t)
    assert.equal(s.glowBorder, first.glowBorder, 'glow layer border constant at t=' + s.t)
  }
  const ops = bp.samples.map((s: any) => s.glowOpacity)
  assert.ok(Math.min(...ops) <= 0.5 && Math.max(...ops) >= 0.95, 'glow opacity pulses across cycle: ' + JSON.stringify(ops))
})

test('0.9.4: Antigravity model tokens stay attributed with or without current quotas, and unknown agents use a fallback', skip, async () => {
  const { all } = await run()
  const gemini = ['5-hour · Gemini models', 'Weekly · Gemini models']
  const thirdParty = ['5-hour · Claude & GPT models', 'Weekly · Claude & GPT models']
  for (const key of ['usage-094-quota', 'usage-094-tokens', 'usage-095-agy']) {
    const v = all[key], ag = v.cols.find((c: any) => c.p === 'antigravity')
    assert.ok(ag?.expanded === 'true' && ag.drawer === 'antigravity', key)
    const agy = key === 'usage-095-agy', tokensOnly = key === 'usage-094-tokens'
    const labels = tokensOnly ? gemini : [...gemini, ...thirdParty]
    const left = agy ? [86,58,100,100] : tokensOnly ? [95,61] : [95,61,82,76]
    assert.deepEqual(ag.bars.map(([label]: string[]) => label.split(/ · resets in | · Not started/)[0]), labels)
    assert.deepEqual(ag.bars.map((bar: string[]) => bar.slice(1)), left.map(n => [n + '% left', n + '%']))
    assert.match(ag.detail, agy ? /by agy usage/ : /by Orca/)
    assert.match(ag.detail, /Gemini 4 Neon, Opus 5.5, GPT-OSS 120B, Gemini 4 Hydrogen/)
    if (agy) {
      assert.match(ag.bars[0][0], /resets in .*\(Wed 16:30\)$/)
      assert.match(ag.bars[1][0], /resets in .*\(Sun 02:00\)$/)
      assert.deepEqual(ag.bars.slice(2).map((bar: string[]) => bar[0]), thirdParty.map(l => l + ' · Not started'))
    }
    assert.deepEqual(v.legCols.map((c: any) => [c.prov, c.head]), [
      ['claude','Claude'], ['antigravity','Antigravity'], ['codex','Codex'], ['deepseek','DeepSeek'], ['test-agent','Test Agent']
    ])
    const [claude, allocated, codex, deepseek, unknown] = v.legCols
    assert.deepEqual(allocated.rows, [{n:'Gemini 4 Neon',v:'7.1M'}, {n:'Opus 5.5',v:'420K'}, {n:'GPT-OSS 120B',v:'120K'}])
    assert.deepEqual(claude.rows[0], {n:'Opus 5.5',v:'6.9M'}, 'excludes the 420K under Antigravity')
    assert.deepEqual(codex.rows, [{n:'GPT-5.4',v:'1.2M'}])
    assert.deepEqual(deepseek.rows, [{n:'deepseek R1',v:'65K'}])
    assert.equal(unknown.genericMark, true)
    assert.deepEqual(unknown.rows, [{n:'sample-1',v:'1K'}])
    assert.equal(v.overflow,0)
    assert.ok(v.pageOverflow <= 0)
  }
})

test('0.9.7: rolling Usage ranges ("24h" / "7 days"), clock-hour & 24h-slice labels/tooltips, copy, empty states, and the saved range', skip, async () => {
  const { all } = await run()
  for (const k of ['usage-097-rolling', 'usage-097-narrow']) {
    const v = all[k]
    assert.ok(v && v.init && v.after7d && v.after24h, k + ' probed')
    // Buttons: "24h" (checked by default) and "7 days".
    assert.deepEqual(v.init.btns, [
      { val: '24h', text: '24h', checked: 'true' },
      { val: '7d', text: '7 days', checked: 'false' }
    ], k + ' initial buttons')
    assert.equal(v.init.modelHead, '6.3K in 24h', k + ' 24h By model total label')
    assert.match(v.init.svgAria, /^Tokens in last 24h by hour, by agent and model; peak /, k + ' 24h aria-label')
    // 15:40 -> hour0 = Dec 15 16:00 -> clock hours left to right: 16, 22, 04, 10, now.
    assert.deepEqual(v.init.xLabels.map((l: any) => ({ text: l.text, now: l.now })), [
      { text: '16', now: false }, { text: '22', now: false }, { text: '04', now: false }, { text: '10', now: false }, { text: 'now', now: true }
    ], k + ' 24h clock-hour axis labels')
    for (let i = 1; i < v.init.xLabels.length; i++) {
      assert.ok(v.init.xLabels[i].left > v.init.xLabels[i - 1].right, k + ' 24h x-labels do not overlap: ' + JSON.stringify(v.init.xLabels))
    }
    // Yesterday bar tooltip includes yesterday's date; today bar omits date; last bar ends at current partial hour (15:40).
    assert.ok(v.init.barTitles.some((t: string) => t.startsWith('Dec 15 17:00–18:00 UTC · Claude · Opus 5.5: 1K')), k + ' yesterday hour tooltip: ' + JSON.stringify(v.init.barTitles))
    assert.ok(v.init.barTitles.some((t: string) => t.startsWith('04:00–05:00 UTC · Claude · Opus 5.5: 2K')), k + ' today hour tooltip: ' + JSON.stringify(v.init.barTitles))
    assert.ok(v.init.barTitles.some((t: string) => t.startsWith('15:00–15:40 UTC · Claude · Opus 5.5: 3K')), k + ' current partial hour tooltip: ' + JSON.stringify(v.init.barTitles))
    assert.deepEqual(v.init.agentTips, ['HARBOR-HELPER: 6.3K in 24h · Claude 6K, Antigravity 300'], k)
    assert.equal(v.init.period, '24h', k + ' table period')
    assert.equal(v.init.allocation, '300', k + ' allocated tokens')
    assert.equal(v.init.allocationTip, 'Antigravity · Opus 5.5: input 200, output 100, cache write 0, cache read 0', k)
    assert.ok(v.init.pageOverflow <= 0, k + ' no overflow in 24h')

    // Switch to 7 days: 7 bars ending Dec 10 .. Dec 15, Now; exact span tooltips.
    assert.deepEqual(v.after7d.btns, [
      { val: '24h', text: '24h', checked: 'false' },
      { val: '7d', text: '7 days', checked: 'true' }
    ], k + ' 7d buttons')
    assert.equal(v.after7d.modelHead, '11K in 7 days', k + ' 7d By model total label')
    assert.match(v.after7d.svgAria, /^Tokens in last 7 days by 24h slice, by agent and model; peak /, k + ' 7d aria-label')
    const want7d = k === 'usage-097-narrow'
      ? [{ text: '12/10', now: false }, { text: '12/11', now: false }, { text: '12/12', now: false }, { text: '12/13', now: false }, { text: '12/14', now: false }, { text: '12/15', now: false }, { text: 'Now', now: true }]
      : [{ text: 'Dec 10', now: false }, { text: 'Dec 11', now: false }, { text: 'Dec 12', now: false }, { text: 'Dec 13', now: false }, { text: 'Dec 14', now: false }, { text: 'Dec 15', now: false }, { text: 'Now', now: true }]
    assert.deepEqual(v.after7d.xLabels.map((l: any) => ({ text: l.text, now: l.now })), want7d, k + ' 7d end-date axis labels')
    for (let i = 1; i < v.after7d.xLabels.length; i++) {
      assert.ok(v.after7d.xLabels[i].left > v.after7d.xLabels[i - 1].right, k + ' 7d x-labels do not overlap: ' + JSON.stringify(v.after7d.xLabels))
    }
    assert.ok(v.after7d.barTitles.some((t: string) => t.startsWith('Dec 14 15:40 – Dec 15 15:40 UTC · Claude · Opus 5.5: 4K')), k + ' previous 24h slice tooltip: ' + JSON.stringify(v.after7d.barTitles))
    assert.ok(v.after7d.barTitles.some((t: string) => t.startsWith('Dec 15 15:40 – Dec 16 15:40 UTC · Claude · Opus 5.5: 6K')), k + ' last 24h slice tooltip: ' + JSON.stringify(v.after7d.barTitles))
    assert.deepEqual(v.after7d.agentTips, ['HARBOR-HELPER: 11K in 7 days · Claude 10K, Antigravity 1K'], k)
    assert.equal(v.after7d.period, '7d', k + ' table period')
    assert.equal(v.after7d.allocation, '1K', k + ' allocated tokens')
    assert.equal(v.after7d.allocationTip, 'Antigravity · Opus 5.5: input 700, output 300, cache write 0, cache read 0', k)
    assert.ok(v.after7d.pageOverflow <= 0, k + ' no overflow in 7d')

    // Switch back to 24h.
    assert.equal(v.after24h.btns[0].checked, 'true', k + ' switched back to 24h')
    assert.equal(v.after24h.modelHead, '6.3K in 24h', k + ' back to 24h total')
  }

  // The saved range comes back.
  const lw = all['usage-097-saved-7d'], lt = all['usage-097-saved-24h']
  assert.equal(lw.init.btns[1].checked, 'true', 'the saved range is 7 days')
  assert.equal(lw.init.modelHead, '11K in 7 days')
  assert.equal(lt.init.btns[0].checked, 'true', 'the saved range is 24h')
  assert.equal(lt.init.modelHead, '6.3K in 24h')

  // Empty states use "last 24h" / "last 7 days".
  const emp = all['usage-097-empty']
  assert.equal(emp.init.emptyModel, 'No tokens in last 24h.')
  assert.equal(emp.init.emptyAgent, 'No tokens in last 24h.')
  assert.equal(emp.after7d.emptyModel, 'No tokens in last 7 days.')
  assert.equal(emp.after7d.emptyAgent, 'No tokens in last 7 days.')
})

test('0.9.9: closed/handed-on failed workers clear card ✕ and Needs you, keep failure history with report titles, and update live on Done', skip, async () => {
  const { all } = await run()
  const v = all.v99
  assert.deepEqual(v.errors, [])
  // Gift Cards (#11 Handed on + #12 Resolved): zero ✕ badge, not attention, 2 done today.
  assert.equal(v.before.giftAttHidden, true, 'Gift Cards card hides ✕ badge')
  assert.equal(v.before.giftAttText, '')
  assert.equal(v.before.giftStateAttn, false)
  assert.equal(v.before.giftToday, '2 done today')
  // Boat Repairs (#300 open + failed): keeps ✕ 1 Failed.
  assert.equal(v.before.devAttHidden, false)
  assert.equal(v.before.devAttText, '✕1 Failed')

  // Hover card (.peek) on Gift Cards shows both failure history items with original report titles and zero red markers.
  assert.equal(v.peek.hidden, false)
  assert.equal(v.peek.redCount, 0)
  assert.ok(v.peek.text.includes('Failure history'), v.peek.text)
  assert.ok(v.peek.text.includes('1 worker failed, resolved (item #12 Done)'), v.peek.text)
  assert.ok(v.peek.text.includes('Nightly build timed out'), v.peek.text)
  assert.ok(v.peek.text.includes('1 worker failed, handed on (item #11 Done)'), v.peek.text)
  assert.ok(v.peek.text.includes('OpenCode failed: rate limit'), v.peek.text)

  // Detail panel on Gift Cards: no Needs attention section, Activity preserves both failure reports.
  assert.equal(v.detail.hasAttentionSec, false)
  assert.ok(v.detail.activityText.includes('1 worker failed, resolved (item #12 Done)'), v.detail.activityText)
  assert.ok(v.detail.activityText.includes('Nightly build timed out'), v.detail.activityText)
  assert.ok(v.detail.activityText.includes('OpenCode failed: rate limit'), v.detail.activityText)

  // Work tab: Needs you has only BOAT-REPAIRS #300; Closed rows show muted failure history & timeline report titles.
  assert.equal(v.work.attnCount, '1')
  assert.deepEqual(v.work.needsTasks, ['BOAT-REPAIRS#300'])
  assert.equal(v.work.chip11, '1 worker failed, handed on (item #11 Done)')
  assert.equal(v.work.chip12, '1 worker failed, resolved (item #12 Done)')
  assert.ok(v.work.detail11.includes('OpenCode failed: rate limit'), v.work.detail11)
  assert.ok(v.work.detail12.includes('Worker failed, resolved'), v.work.detail12)
  assert.ok(v.work.detail12.includes('Nightly build timed out'), v.work.detail12)

  // Live item Done on BOAT-REPAIRS #300: card ✕ and Needs check count vanish immediately without reload.
  assert.equal(v.afterLive.devAttHidden, true, 'BOAT-REPAIRS card ✕ hides immediately on live Done')
  assert.equal(v.afterLive.attnCount, '0')
})

test('schema 2 (bot.id + meta) renders Harbor map cleanly, brings the bot chosen before back, and keeps 3 HELPER bots separate in Usage', skip, async () => {
  const { all } = await run()
  const v = all.phase1
  assert.ok(v, 'phase1 probed')
  assert.deepEqual(v.errors, [])
  // The Harbor tab shows only Harbor's bots and the shared pair (7 of 10), keyed by UUID, with clean display names.
  assert.deepEqual(v.mapBots, [P1_IDS.admin, P1_IDS.ops, P1_IDS.harborMgr, P1_IDS.harborOps, P1_IDS.harborLap, P1_IDS.harborBoat, P1_IDS.harborCargo].sort())
  assert.equal(v.mgrName, 'Manager')
  assert.equal(v.opsName, 'Ops')
  assert.equal(v.laptopName, 'Laptop')
  // The bot whose details were open, kept by its id, is open again.
  assert.ok(v.detailTitle.includes('Manager'), 'the details of the manager: ' + v.detailTitle)
  // Usage By bot keeps Shared HELPER, HARBOR-HELPER, and MEADOW-HELPER as 3 separate rows (plus Manager = 4 rows).
  assert.equal(v.usageRows.length, 4, '3 HELPER bots + Manager = 4 distinct usage rows: ' + JSON.stringify(v.usageRows))
  // Per-project summaries populated for Phase 2 UI.
  assert.deepEqual(v.projects, {
    shared: { bots: 2, working: 0, decisions: 0 },
    harbor: { bots: 5, working: 1, decisions: 1 },
    meadow: { bots: 3, working: 0, decisions: 0 }
  })
})

test('Phase 2 (0.10.0): dual projects (Harbor + Meadow), 3 switch methods, scoping, Meadow black badge, new bots, narrow fixes', skip, async () => {
  const { all } = await run()
  const v = all.phase2
  assert.ok(v, 'phase2 probed')
  assert.deepEqual(v.errors, [])

  // Header; the owner (global decisions = 2) with LEAD above and HELPER below.
  assert.equal(v.init.project, 'harbor')
  assert.equal(v.init.title, 'Bot Control')
  assert.equal(v.init.brand, 'Bot Control')
  // Header baseline alignment: version & Live sit cleanly aligned with Bot Control title (not floating above).
  assert.ok(Math.abs(v.init.headerBaseline.ver - v.init.headerBaseline.brand) <= 4.5, 'version baseline close to title: ' + JSON.stringify(v.init.headerBaseline))
  assert.ok(Math.abs(v.init.headerBaseline.ver - v.init.headerBaseline.live) <= 1.5, 'version and Live share exact baseline: ' + JSON.stringify(v.init.headerBaseline))
  // Bots tab count matches project tab count (project-only, excluding Shared HELPER).
  assert.equal(v.init.sumMap, '1 working', 'Bot Control tab counts Harbor bots only (matches Harbor tab, excludes Shared HELPER)')
  assert.deepEqual(v.init.shared, ['ME', P2_IDS.admin, P2_IDS.ops], 'LEAD above Sam, HELPER below')
  assert.equal(v.init.ownerDec, '2 decisions waiting ›')
  // Other-tab meta shows Meadow working & decision counts while viewing Harbor.
  assert.ok(v.init.pmetaMeadow.includes('2') && v.init.pmetaMeadow.includes('1'), 'Meadow tab meta shows working & decision counts: ' + v.init.pmetaMeadow)
  // Meadow logo always sits on solid black #050505 badge (opacity 1) on dark & light themes; only inner image dims when unselected.
  assert.equal(v.init.meadowBadgeUnselected.bg, 'rgb(5, 5, 5)')
  assert.equal(v.init.meadowBadgeUnselected.op, 1)
  assert.ok(v.init.meadowBadgeUnselected.imgOp < 0.8, 'unselected Meadow glyph dims softly: ' + v.init.meadowBadgeUnselected.imgOp)
  const vl = all['phase2-light']
  assert.deepEqual(vl.errors, [])
  assert.equal(vl.init.meadowBadgeUnselected.bg, 'rgb(5, 5, 5)')
  assert.equal(vl.init.meadowBadgeUnselected.op, 1)
  assert.equal(vl.meadowBadgeSelected.bg, 'rgb(5, 5, 5)')
  assert.equal(vl.meadowBadgeSelected.op, 1)
  assert.equal(vl.meadowBadgeSelected.imgOp, 1)
  // Work strip scoped to Harbor + Shared (no Meadow items), full title not truncated when space permits.
  assert.ok(v.init.workStrip.some((c: any) => c.bot === P2_IDS.ops && c.shared && !c.clipped), 'Shared bot chip shows full title + Shared badge: ' + JSON.stringify(v.init.workStrip))
  assert.ok(!v.init.workStrip.some((c: any) => c.bot === P2_IDS.meadowLan || c.bot === P2_IDS.meadowOtt), 'no Meadow items in Harbor work strip')
  // By bot: full names unclipped, bars aligned on one vertical line, and colored model segments present.
  const identified = (v: any) => {
    const row = v.init.botNames.find(([name]: string[]) => name === 'HARBOR-STORM-WATCHER')
    assert.ok(row && row[1].startsWith(row[0] + ':') && row[2] === row[1], 'full bot name in label and tooltip')
  }
  identified(v)
  assert.deepEqual(v.init.agentNameClipped, [], '1200px By bot names not clipped')
  assert.equal(v.init.agentBarLefts.length, 1, 'By bot bars share one left coordinate: ' + JSON.stringify(v.init.agentBarLefts))
  assert.ok(v.init.agentBarSegs.length > 0 && v.init.agentBarSegs.every((n: number) => n >= 1), 'By bot bars have colored model segments: ' + JSON.stringify(v.init.agentBarSegs))
  assert.ok(v.init.pageOverflow <= 0)

  // Clicking the owner surfaces ALL decisions across both Harbor & Meadow.
  assert.equal(v.ownerClick.tab, 'tab-now')
  assert.deepEqual(v.ownerClick.decisionBots, [P2_IDS.harborBoat, P2_IDS.meadowOtt].sort())
  assert.ok(v.ownerClick.scopeBar.includes('across projects'), 'Owner decision banner names all projects: ' + v.ownerClick.scopeBar)

  // Switch 1: click Meadow project tab.
  assert.equal(v.afterClickMeadow.project, 'meadow')
  assert.equal(v.afterClickMeadow.sumMap, '2 working', 'Meadow Bots tab counts Meadow bots only (matches Meadow tab, excludes Shared HELPER)')
  assert.equal(v.afterClickMeadow.meadowBadgeSelected.bg, 'rgb(5, 5, 5)')
  assert.equal(v.afterClickMeadow.meadowBadgeSelected.imgOp, 1)
  assert.equal(v.afterClickMeadow.mapStayedPut, true, 'the map stays in place across project switch')
  assert.deepEqual(v.afterClickMeadow.bots, [P2_IDS.admin, P2_IDS.ops, P2_IDS.meadowMgr, P2_IDS.meadowOps, P2_IDS.meadowLan, P2_IDS.meadowOtt, P2_IDS.meadowPress].sort())
  assert.deepEqual(v.afterClickMeadow.groups, ['coordination', 'harvest_press', 'seeds'])
  assert.equal(v.afterClickMeadow.savedProject, 'meadow', 'project choice persisted in uiState v2')
  assert.ok(v.afterClickMeadow.workStrip.some((c: any) => c.bot === P2_IDS.ops && c.shared), 'Shared bot appears in Meadow work strip')
  assert.ok(!v.afterClickMeadow.workStrip.some((c: any) => c.bot === P2_IDS.harborBoat || c.bot === P2_IDS.harborCargo), 'no Harbor items in Meadow work strip')

  // Work tab scoped to Meadow + Shared.
  assert.ok(v.meadowWork.taskBots.includes(P2_IDS.meadowOtt) && v.meadowWork.taskBots.includes(P2_IDS.ops), 'Meadow Work includes Meadow + Shared: ' + JSON.stringify(v.meadowWork.taskBots))
  assert.ok(!v.meadowWork.taskBots.includes(P2_IDS.harborBoat), 'Meadow Work excludes Harbor items')
  assert.ok(v.meadowWork.sharedTags >= 1, 'Shared items clearly marked on Work tab')

  // Switch 2: Shift+ArrowLeft/Right + typing guard.
  assert.equal(v.keyboard.afterShiftLeft, 'harbor')
  assert.equal(v.keyboard.afterTypingShiftRight, 'harbor', 'Shift+Arrow ignored while typing in an input')
  assert.equal(v.keyboard.afterShiftRight, 'meadow')

  // Switch 3: a light sideways swipe over the map.
  assert.equal(v.afterSwipe, 'harbor')

  // 3D map drag does not switch project tab.
  assert.equal(v.afterDrag, 'harbor')

  // Live new-bot arrival: Barn + Ungrouped groups appear automatically, missing icons fall back safely.
  assert.ok(v.newBots.harborGroups.includes('ungrouped'), 'Harbor Ungrouped appears: ' + JSON.stringify(v.newBots.harborGroups))
  assert.ok(v.newBots.meadowGroups.includes('barn') && v.newBots.meadowGroups.includes('ungrouped'), 'Meadow Barn & Ungrouped appear: ' + JSON.stringify(v.newBots.meadowGroups))
  assert.deepEqual(v.newBots.sharedUngrouped, [{ id: P2_IDS.mystery, name: 'Mystery Bot', hasSvg: true }])
  assert.equal(v.newBots.meadowNewBotIcon, true, '0.10.3: a new Meadow bot wears the Meadow icon, whatever its glyph')

  // Narrow 340px: zero horizontal page overflow, Usage note wraps cleanly, By bot names unclipped & bars aligned, HELPER card hides dangling |.
  const vn = all['phase2-narrow']
  assert.deepEqual(vn.errors, [])
  assert.ok(vn.init.pageOverflow <= 0, '340px Harbor has no horizontal page overflow: ' + vn.init.pageOverflow)
  assert.ok(vn.init.refNoteRight == null || vn.init.refNoteRight <= 1, '340px Usage note stays within viewport: ' + vn.init.refNoteRight)
  identified(vn)
  assert.deepEqual(vn.init.agentNameClipped, [], '340px By bot names not clipped')
  assert.equal(vn.init.agentBarLefts.length, 1, '340px By bot bars align on one left edge: ' + JSON.stringify(vn.init.agentBarLefts))
  // 0.10.4: LEAD and HELPER say Chat and Workers on one line at 340 px too (no stacking): answers-and-details measures their height.
  assert.equal(vn.afterMeadow.project, 'meadow')
  assert.ok(vn.afterMeadow.pageOverflow <= 0, '340px Meadow has no horizontal page overflow: ' + vn.afterMeadow.pageOverflow)
  assert.ok(vn.afterMeadow.refNoteRight == null || vn.afterMeadow.refNoteRight <= 1, '340px Meadow Usage note stays within viewport: ' + vn.afterMeadow.refNoteRight)

  // Saved uiState v2 restores Meadow directly on cold load.
  const vr = all['phase2-restore']
  assert.deepEqual(vr.errors, [])
  assert.equal(vr.init.project, 'meadow')
})
