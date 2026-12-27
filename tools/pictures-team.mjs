// The made-up team in the pictures of images/ (tools/pictures.mjs draws them): Sam has a recipe app, a newsletter and a shop.
// Everything happens on one morning, so the pictures come out the same each time.
export const ZONE = 'Europe/London', NOW = Date.parse('2026-11-19T10:24:00Z')
const MIN = 60000, H = 60 * MIN, DAY = 24 * H, ago = m => NOW - m * MIN

// id: [name, project, role or group, symbol]
const BOTS = {
  lead: ['Lead', 'cookbook', 'manager', 'briefcase'], ios: ['iOS', 'cookbook', '', 'phone'], search: ['Search', 'cookbook', '', 'compass'],
  photos: ['Photos', 'cookbook', '', 'eye'], tests: ['Tests', 'cookbook', '', 'flask'],
  editor: ['Editor', 'newsletter', 'manager', 'pen'], facts: ['Fact check', 'newsletter', '', 'doc'], layout: ['Layout', 'newsletter', '', 'hash'],
  store: ['Storefront', 'shop', 'manager', 'globe'], pay: ['Payments', 'shop', '', 'ticket'], support: ['Support', 'shop', '', 'lifebuoy'],
  ops: ['Ops', 'shared', 'ops', 'wrench'], research: ['Research', 'shared', '', 'radar']
}
export const bots = Object.entries(BOTS).map(([id, [name]]) => ({ id, name }))
export const layout = {
  v: 1, owner: { names: ['Sam'], photo: 'sam.svg' },
  projects: [
    { id: 'newsletter', name: 'Newsletter', color: '#2f9e8f' }, { id: 'cookbook', name: 'Cookbook', color: '#e5803a' }, { id: 'shop', name: 'Shop', color: '#4a86e8' }
  ],
  bots: Object.fromEntries(Object.entries(BOTS).map(([id, [name, project, role, icon]]) => [id, { name, project, icon, ...(role ? { role } : {}) }]))
}

// Who works on what. A worker: [its id, its bot, item, what it was asked, minutes since it began, minutes since it ended, what it reported]
const WORKERS = [
  ['w1', 'ios', 31, 'Fix timer', 26], ['w2', 'ios', 31, 'Test timer', 9], ['w3', 'ios', 28, 'Bigger text', 200, 130, 'Text now grows to twice its size'],
  ['w5', 'photos', 22, 'Fix photos', 34],
  ['w6', 'photos', 20, 'Previews', 170, 95, 'The list opens twice as fast'], ['w7', 'tests', 12, 'Three phones', 110, 48, 'All 24 steps passed'],
  ['w8', 'store', 41, 'Add sizes', 22], ['w9', 'pay', 27, 'Find bug', 38], ['w10', 'pay', 27, 'Add test', 6]
]
const link = w => ({ id: w[0], state: w[5] ? 'completed' : 'working', startedAt: ago(w[4]), settledAt: w[5] ? ago(w[5]) : null })
const item = (bot, n, status, title, made, more = {}, question = '') => [bot, n, status, title, question, more.token || 'home-' + bot,
  { uid: bot + n, events: [], prs: [], options: [], createdAt: ago(made), updatedAt: ago(more.at ?? made), links: WORKERS.filter(w => w[1] === bot && w[2] === n).map(link), ...more }]
const pull = n => [{ ref: '#' + n, url: 'https://example.com/pull/' + n }]
const items = [
  item('lead', 14, 'needs_you', 'Release Cookbook 2.4', 44, { at: 8,
    context: 'The checklist passed on all three phones. One bug is left: photos taken sideways look rotated. The fix needs two more hours.',
    options: [{ prompt: 'Ship 2.4 today, or wait for the photo fix?', options: ['Ship today, fix photos in 2.4.1', 'Wait for the photo fix'], recommended: 1 }] },
  'Ship 2.4 today, or wait for the photo fix?'),
  item('editor', 6, 'needs_you', 'Subject line for Thursday', 75, { at: 21,
    context: 'The issue goes out at 16:00. Last week’s short subject was opened a little more often.',
    options: [{ prompt: 'Which subject line for Thursday?', options: ['Soup weather', 'Five soups for a cold week'], recommended: 0 }] },
  'Which subject line for Thursday?'),
  item('ios', 31, 'in_progress', 'Timer stops when the screen locks', 60, { at: 8, events: [{ at: ago(8), kind: 'handoff', to: 'Worker', text: 'Test lock screen scope' }] }),
  item('ios', 28, 'done', 'Bigger text in recipes', 210, { closedAt: ago(125), prs: pull(209), token: 'ios-2' }),
  item('search', 18, 'in_progress', 'Search finds plurals', 80, { at: 41 }),
  item('photos', 22, 'in_progress', 'Sideways photos look rotated', 58, { at: 12 }),
  item('photos', 20, 'done', 'Faster recipe list', 260, { closedAt: ago(90), prs: pull(212) }),
  item('tests', 12, 'done', 'Checklist for 2.4', 140, { closedAt: ago(46) }),
  item('facts', 9, 'in_progress', 'Cooking times in five soups', 50, { at: 17 }),
  item('layout', 4, 'waiting', 'Header photo for Thursday', 65, { waitAt: ago(30), note: 'Waiting for Sam’s subject line' }),
  item('store', 41, 'in_progress', 'Size guide on apron pages', 45, { at: 22 }),
  item('pay', 27, 'in_progress', 'Refund emails arrive twice', 55, { at: 6 }),
  item('support', 33, 'waiting', 'Late parcel, order 1048', 130, { waitAt: ago(85), note: 'Waiting for the courier to answer' }),
  item('ops', 8, 'waiting', 'Update the test phones', 600, { waitAt: ago(600), snoozedUntil: NOW + 9 * H, note: 'Tonight at 19:30' }),
  item('research', 5, 'planned', 'Compare three label printers', 300)
]
const message = (id, a, b, min, title, kind = 2) => ({ id, a, b, kind, time: ago(min), title, waiting: false, inferred: false, answered: 0, body: '' })
const flows = [
  message('m1', 'ME', 'editor', 78, 'Start on Thursday’s issue', 4), message('m2', 'ME', 'store', 47, 'Aprons need a size guide', 4),
  message('m3', 'lead', 'photos', 58, 'Sideways photos look rotated'), message('m4', 'lead', 'ios', 60, 'Timer stops when the screen locks'),
  message('m5', 'tests', 'lead', 46, 'Checklist for 2.4 passed'), message('m6', 'lead', 'search', 80, 'Search finds plurals'),
  message('m7', 'editor', 'facts', 50, 'Check the cooking times'), message('m8', 'editor', 'layout', 65, 'Header photo for Thursday'),
  message('m9', 'support', 'pay', 55, 'Two buyers got the refund email twice'), message('m10', 'research', 'editor', 70, 'Notes on five soups'),
  message('m11', 'store', 'support', 40, 'Size questions so far')
]
const chats = Object.fromEntries(bots.map(({ id }, i) => [id, [['home-' + id, 'Home', true, ago(6 + 5 * i)]]]))
chats.ios.push(['ios-2', 'Bigger text in recipes', false, ago(130)])

export const snapshot = {
  schema: 2, at: NOW, bots: bots.map(b => b.id), items, flows, chats, home: Object.fromEntries(bots.map(b => [b.id, 'home-' + b.id])),
  icons: Object.fromEntries(Object.entries(BOTS).map(([id, b]) => [id, b[3]])),
  workers: WORKERS.map(([id, bot, n, task, began, ended, report]) => [bot, n, task, report ? 'Completed' : 'In progress', ago(began), report || task, ended ? ago(ended) : null, '', id]),
  unlinked: [], relations: [], warnings: [], panes: [], asks: [], inbox: {}, answer: 'send', ownerName: 'Sam',
  busy: ['facts', 'search', 'support', 'ios'], busyChats: Object.fromEntries(['facts', 'search', 'support', 'ios'].map(id => [id, ['home-' + id]]))
}

// ---- Usage ----
// Thousands of tokens of the last 24 hours, by bot: Opus, Sonnet, GPT. week: how much more it was in seven days; workers: their part of it.
const MODELS = [['claude-opus-5-6', 'claude'], ['claude-sonnet-5-6', 'claude'], ['gpt-5.4', 'codex']]
const SPENT = [
  { bot: 'photos', day: [143, 718, 0], week: [6, 4, 0], workers: .8 }, { bot: 'pay', day: [612, 97, 0], week: [3, 9, 0], workers: .85 },
  { bot: 'ios', day: [0, 0, 637], week: [0, 0, 7], workers: .8 }, { bot: 'lead', day: [448, 0, 0], week: [6, 0, 0], workers: .1 },
  { bot: 'search', day: [0, 86, 307], week: [0, 7, 5], workers: .3 }, { bot: 'store', day: [71, 263, 0], week: [5, 6, 0], workers: .6 },
  { bot: 'facts', day: [0, 244, 0], week: [0, 5, 0], workers: 0 }, { bot: 'tests', day: [0, 58, 131], week: [0, 8, 6], workers: .9 },
  { bot: 'editor', day: [167, 0, 0], week: [7, 0, 0], workers: 0 }, { bot: 'support', day: [0, 92, 0], week: [0, 6, 0], workers: 0 },
  { bot: null, day: [203, 41, 88], week: [5, 6, 4], workers: 0 }
]
// When each model worked: 24 hours from 11:00 yesterday, and the six days before those. Only the proportions count.
const HOURS = [
  [30, 52, 18, 40, 66, 44, 25, 0, 0, 12, 20, 6, 0, 0, 0, 0, 0, 0, 0, 5, 24, 30, 58, 62],
  [22, 14, 46, 58, 35, 12, 8, 14, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 48, 70, 39],
  [40, 24, 0, 16, 52, 61, 20, 0, 0, 26, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 31, 12, 27, 55]
]
const DAYS = [[52, 70, 12, 0, 61, 48], [66, 41, 20, 9, 38, 74], [30, 58, 0, 14, 72, 45]]
// Whole thousands in these proportions that add up to all.
function spread(all, by) {
  const sum = by.reduce((a, b) => a + b); let seen = 0, given = 0
  return by.map(v => { seen += v; const k = Math.round(all * seen / sum) - given; given += k; return k })
}
// [input, output, cache read, cache write] of k thousand; the bars count all but the cache read.
const KIND = [[180, 140, 9500, 680], [230, 150, 8200, 620], [410, 170, 5100, 420]]
const tokens = (k, m) => KIND[m].map(v => v * k), add = list => list.reduce((a, u) => a.map((v, i) => v + u[i]), [0, 0, 0, 0])
const spent = (s, m, week) => s.day[m] * (week ? s.week[m] : 1), all = (m, week) => SPENT.reduce((a, s) => a + spent(s, m, week), 0)
const models = MODELS.map(([id, provider], m) => ({ id, provider, hours: spread(all(m), HOURS[m]).map(k => tokens(k, m)),
  days: [...spread(all(m, true) - all(m), DAYS[m]), all(m)].map(k => tokens(k, m)) }))
const totals = { today: add(models.flatMap(m => m.hours)), week: add(models.flatMap(m => m.days)) }
const agents = SPENT.map(s => {
  const used = MODELS.map(([id], m) => [id, { today: tokens(spent(s, m), m), week: tokens(spent(s, m, true), m) }]), week = add(used.map(u => u[1].week)), sum = week[0] + week[1] + week[3]
  return { bot: s.bot, today: add(used.map(u => u[1].today)), week, chat: Math.round(sum * (1 - s.workers)), worker: Math.round(sum * s.workers), models: Object.fromEntries(used) }
})
const limit = (provider, window, used, resets) => ({ provider, window, used, left: 100 - used, resetsAt: NOW + resets * H, at: ago(2), stale: false })
export const usage = {
  v: 1, at: NOW, rolling: true, from24h: NOW - DAY, hour0: Date.parse('2026-11-18T11:00:00Z'), from7d: NOW - 7 * DAY, today: NOW - DAY, day0: NOW - 7 * DAY, hourNow: 23,
  models, agents, totals, credit: null, plans: { claude: 'Max', codex: 'Plus' }, via: 'local',
  limits: [limit('claude', 'session', 38, 2.6), limit('claude', 'weekly', 54, 70.6), limit('codex', 'session', 21, 3.6), limit('codex', 'weekly', 83, 46.6)],
  sources: { files: 62, claude: 48, codex: 14, sessions: 62, mapped: 62, unmapped: 0 }
}
