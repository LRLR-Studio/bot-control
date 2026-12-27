// One bot or one worker Orca gives no answer for: everybody else is brought up to date, and what was not read is never shown as "nothing there".
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createService } from './worker.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, withPanel } from './panel-helper.ts'
import { madeBots, madeId } from './made-up.ts'

const T0 = Date.parse('2026-12-24T03:00:00Z'), H = 3600000, [A, B, C] = [0, 1, 2].map(madeId)
// Three bots, each with a decision and a worker. broken: the commands that fail now.
function orca() {
  const o: any = { now: T0, broken: [], title: 'First', calls: [], log: [] }, bots = madeBots(3)
  const run = async (args: string[], signal?: AbortSignal): Promise<any> => {
    const s = args.join(' '), bot = args[args.indexOf('--bot') + 1], n = bots.findIndex(b => b.id === bot); o.calls.push(s)
    signal?.throwIfAborted()
    if (o.broken.some((b: string) => s.startsWith(b))) throw Error('it broke')
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot item list')) return { items: [{ uid: 'i' + n, number: n + 1, status: 'needs-you', title: o.title, question: { text: 'Which one?' }, chat: { id: 'chat-' + bot }, links: [{ kind: 'dispatch', ref: 'd' + n, startedAt: new Date(T0 - H).toISOString() }] }], page: {} }
    if (s.startsWith('bot chats')) return { chats: [{ id: 'chat-' + bot, home: true, closed: false, title: o.title }] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: bots.map((_, i) => ({ dispatchId: 'd' + i, runId: 'r' + i, workerState: 'failed', projection: { outcome: 'done' } })), page: {} }
    if (s.startsWith('orchestration worker-show')) return { dispatch: { dispatchedAt: new Date(T0 - H).toISOString(), completedAt: new Date(T0 - H / 2).toISOString() } }
    if (s.startsWith('orchestration inbox')) return { messages: [] }
    if (s === 'automations list') return { automations: [] }
    throw Error('unexpected ' + s)
  }
  o.svc = createService(run as any, () => o.now, undefined, { log: (m: string) => o.log.push(m) } as any)
  o.read = async () => { o.now += 60000; return o.svc.snapshot(undefined, true) }
  return o
}
const titles = (s: any) => Object.fromEntries(s.items.map((i: any) => [i[0], i[3]]))

test('a bot whose items cannot be read keeps its last ones, with a word; the others are new, and it is asked for again', async () => {
  const o = orca(); await o.read()
  o.title = 'Second'; o.broken = ['bot item list --bot ' + B]
  const s = await o.read()
  assert.deepEqual(titles(s), { [A]: 'Second', [B]: 'First', [C]: 'Second' })
  assert.equal(s.items.filter((i: any) => i[2] === 'needs_you').length, 3, 'no decision went away')
  assert.deepEqual(s.warnings.filter((w: string) => w.includes('could not be read')), [`${madeBots(2)[1].name} · Its items could not be read; the last ones are shown`])
  assert.equal(s.unread, undefined); await o.read(); assert.equal(o.log.filter((l: string) => l.includes(B)).length, 1, 'logged once')
  o.broken = []; const t = await o.read(); assert.equal(titles(t)[B], 'Second'); assert.deepEqual(t.warnings.filter((w: string) => w.includes('could not')), [])
})

test('a bot that was never read is said to be unread; so is one whose chats never came', async () => {
  const o = orca(); o.broken = ['bot item list --bot ' + B, 'bot chats --bot ' + C]
  const s = await o.read()
  assert.deepEqual(Object.keys(titles(s)), [A, C]); assert.deepEqual(s.unread, { [B]: ['items'], [C]: ['chats'] }); assert.equal(s.bots.length, 3)
  assert.equal(s.warnings.filter((w: string) => w.endsWith('could not be read')).length, 2)
  assert.equal(o.svc.askRow(B, 2), null, 'an answer to it is neither over nor sent')
  o.broken = []; const t = await o.read(); assert.equal(t.unread, undefined); assert.equal(Object.keys(titles(t)).length, 3)
})

test('a worker whose details cannot be read keeps its state and its times from the item, with a word on its item', async () => {
  const o = orca(); o.broken = ['orchestration worker-show --dispatch d1']
  const s = await o.read(), row = s.workers.find((w: any) => w[8] === 'd1')
  assert.equal(s.workers.length, 3); assert.deepEqual([row[3], row[4]], ['Failed', T0 - H])
  assert.deepEqual(s.warnings.filter((w: string) => w.includes('details')), [`${madeBots(2)[1].name} #2 · A worker’s details could not be read`])
  o.broken = []; const t = await o.read(); assert.equal(t.workers.find((w: any) => w[8] === 'd1')[6], T0 - H / 2)
})

test('what everything stands on still fails the whole read, and so does a read that was stopped', async () => {
  for (const base of ['bot list', 'worktree ps', 'orchestration worker-list', 'orchestration inbox']) { const o = orca(); o.broken = [base]; await assert.rejects(o.read(), base) }
  const o = orca(), c = new AbortController(); c.abort(); await assert.rejects(o.svc.snapshot(c.signal, true))
})

test('on the screen: "Not read", never idle or without items, on the card, on hover and in the details; its sent answer is not said to be over', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-unread-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), id = 'id-harbor-boat', sent = { id: 'a1', bot: id, number: 62, q: 'Go?', label: 'Yes', phase: 'sent', at: now - 60000, messageId: null }
  const snap = { ...team(now), items: [item('id-harbor-cargo', 3, 'in_progress', 'Weigh')], unread: { [id]: ['items'] }, answer: 'send', busy: [], busyChats: {} } as any
  await p.boot(snap, { answers: { rev: now, list: [sent] } }); await p.rest()
  const card = `#map .node[data-bot="${id}"]`, says = () => p.evalJs(`document.querySelector('${card} .cr3').textContent`)
  assert.equal(await says(), 'Not read'); assert.match(await p.evalJs(`document.querySelector('${card} .face').getAttribute('aria-label')`), /Not read/)
  assert.equal(await p.evalJs(`(() => { const e = document.querySelector('${card} .idle-l'); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' })()`), false)
  assert.equal(await p.evalJs(`answers.has('${id}#62') && document.getElementById('toast').hidden`), true, 'nothing is known of its item')
  await p.hover(card); await p.waitFor(`document.querySelector('#peek:not([hidden])')`); const peek = await p.evalJs(`document.querySelector('#peek').textContent`)
  assert.match(peek, /Not read/); assert.match(peek, /did not answer/); assert.doesNotMatch(peek, /No open items|Idle/)
  await p.evalJs(`openDetail('${id}', null); 0`); await sleep(300); const detail = await p.evalJs(`document.querySelector('#detail').textContent`)
  assert.match(detail, /Not read/); assert.match(detail, /did not answer/); assert.doesNotMatch(detail, /Nothing in progress/)
  // Read again: the news alone puts it right.
  await p.evalJs(`closeDetail(); __live({ unread: null }); 0`); await sleep(200); assert.equal(await says(), 'IDLE')
}))

test('on the screen: a bot whose chats alone did not come is not said to have unknown items; one without items never makes "nothing"', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-unread-c-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), id = 'id-harbor-boat', base = { ...team(now), items: [], answer: 'send', busy: [], busyChats: {} } as any
  const detail = async () => { await p.evalJs(`openDetail('${id}', null); 0`); await sleep(300); const s = await p.evalJs(`document.querySelector('#detail').textContent`); await p.evalJs(`closeDetail(); 0`); await sleep(300); return s }
  await p.boot({ ...base, unread: { [id]: ['chats'] } }); await p.rest(); const card = `#map .node[data-bot="${id}"]`
  assert.doesNotMatch(await detail(), /What it has open is not known/); await p.hover(card); await p.waitFor(`document.querySelector('#peek:not([hidden])')`); assert.match(await p.evalJs(`document.querySelector('#peek').textContent`), /No open items/)
  assert.equal(await p.evalJs(`document.querySelector('${card} .cr3').textContent`), 'Not read')
}))

test('on the screen: with an unread bot the empty Work list and the owner\'s cell do not say "nothing"; another project\'s page says it only of its own', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-unread-n-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), id = 'id-harbor-boat', base = { ...team(now), items: [], answer: 'send', busy: [], busyChats: {} } as any
  const work = async (page: string) => { await p.evalJs(`projectTo('${page}'); document.querySelector('#tab-now').click(); 0`); await sleep(400); return p.evalJs(`document.querySelector('#now .empty-now').textContent`) }
  const owner = async () => { await p.evalJs(`document.getElementById('toast').textContent = ''; document.querySelector('#tab-map').click(); 0`); await sleep(300); await p.evalJs(`document.querySelector('#map [data-act=needs]').click(); 0`); await sleep(300); return p.evalJs(`document.getElementById('toast').textContent`) }
  const unknown = /Not every bot could be read/
  await p.boot({ ...base, unread: { [id]: ['items'] } }); await p.rest()
  for (const page of ['all', 'harbor']) if (await p.evalJs(`PROJECT_LIST.includes('${page}')`)) { assert.match(await work(page), unknown, page); assert.match(await owner(), unknown, page) }
  assert.match(await work('meadow'), /Nothing open/); assert.match(await owner(), unknown, 'the cell speaks for every project')
  await p.boot({ ...base, unread: { [id]: ['chats'] } }); await p.rest(); assert.match(await work('harbor'), /Nothing open/); assert.match(await owner(), /Nothing waits for you/)
}))
