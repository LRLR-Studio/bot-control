// What the live files said of an item stays when its bot's list fails, or was asked for before: no decision goes away or comes back, and an
// answer to it goes out once.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnswerBook, createService } from './worker.mjs'
import { madeBots, madeId } from './made-up.ts'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, withPanel } from './panel-helper.ts'

const T0 = Date.parse('2026-12-24T03:00:00Z'), H = 3600000, [A, B] = [0, 1].map(madeId), DAY1 = 'Take the early boat?'
// Two bots with an item each. In Orca the items are as `now` says; the live files tell of a change by tell(). hold: the lists wait for it.
function orca() {
  const o: any = { now: T0, broken: [], sent: [], hold: null, asked: 0 }, bots = madeBots(2), timers: any[] = []
  o.items = [A, B].map((bot, n) => ({ bot, uid: 'i' + n, number: n + 1, status: 'in_progress', title: 'Task ' + n, at: T0 - H, links: [{ kind: 'dispatch', ref: 'd' + n, startedAt: new Date(T0 - H).toISOString() }] }))
  const ask = (i: any) => i.status === 'needs_you' ? { text: DAY1, ask: { questions: [{ prompt: DAY1, options: [{ label: 'Yes' }, { label: 'No' }] }] } } : null
  const run = async (args: string[]): Promise<any> => {
    const s = args.join(' '), bot = args[args.indexOf('--bot') + 1]
    if (s.startsWith('bot item list')) {
      o.asked++; const rows = o.items.filter((i: any) => i.bot === bot).map((i: any) => ({ uid: i.uid, number: i.number, status: i.status.replace('_', '-'), title: i.title, question: ask(i), chat: { id: 'chat-' + bot }, links: i.links, updatedAt: i.at, closedAt: i.status === 'done' ? i.at : null }))
      await o.hold; if (o.broken.includes(bot)) throw Error('it broke'); return { items: rows, page: {} }
    }
    if (s === 'bot list') return { bots }
    if (s.startsWith('bot chats')) return { chats: [{ id: 'chat-' + bot, home: true, closed: false, title: 'Home' }] }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    if (s.startsWith('orchestration inbox')) { await o.slow; return { messages: [] } }
    if (s.startsWith('orchestration send')) { o.sent.push(s); return { messageId: 'm' + o.sent.length } }
    if (s === 'automations list') return { automations: [] }
    throw Error('unexpected ' + s)
  }
  o.run = run; o.svc = createService(run as any, () => o.now)
  o.book = createAnswerBook({ service: () => o.svc, clock: () => o.now, later: (f: any) => { timers.push(f); return f }, drop: (t: any) => { const n = timers.indexOf(t); if (n >= 0) timers.splice(n, 1) } } as any)
  o.undoOver = async () => { for (const f of timers.splice(0)) await f() }
  // As the snapshot handler does it: the read, then the answers.
  o.read = async () => { o.now += 60000; const s = await o.svc.snapshot(undefined, true); await o.book.list(); return s }
  o.live = (n: number, status: string) => { const i = o.items[n]; i.status = status; i.at = ++o.now
    o.svc.apply({ items: [{ bot: i.bot, uid: i.uid, number: i.number, status, title: i.title, chatId: 'chat-' + i.bot, question: status === 'needs_you' ? DAY1 : '', options: status === 'needs_you' ? [{ prompt: DAY1, options: ['Yes', 'No'], recommended: null }] : [], wait: '', updatedAt: i.at, createdAt: T0 - H, closedAt: status === 'done' ? i.at : null }] }); o.book.settle() }
  o.press = (n: number, id: string) => o.book.pick({ id, bot: o.items[n].bot, number: n + 1, label: 'Yes', q: DAY1 })
  o.phase = async (n: number) => (await o.book.list()).list.find((e: any) => e.number === n + 1)?.phase
  return o
}
const at = (s: any, n: number) => s.items.find((i: any) => i[1] === n + 1)

test('a decision the live files brought stays when its bot\'s list fails, with its links and chat', async () => {
  const o = orca(); await o.read(); o.live(1, 'needs_you'); o.broken = [B]
  for (let k = 0; k < 2; k++) { const s = await o.read(), row = at(s, 1); assert.equal(row[2], 'needs_you'); assert.equal(row[4], DAY1); assert.deepEqual(row[6].links.map((l: any) => l.id), ['d1']); assert.equal(row[6].chat.home, true); assert.ok(row[5]); assert.equal(s.unread, undefined) }
  o.broken = []; assert.equal(at(await o.read(), 1)[2], 'needs_you')
})

test('a decision closed live stays closed when the list fails; no answer to it is taken', async () => {
  const o = orca(); o.items[1].status = 'needs_you'; await o.read(); o.live(1, 'done'); o.broken = [B]
  assert.equal(at(await o.read(), 1)[2], 'done'); assert.equal((await o.press(1, 'p1')).reason, 'not_open'); assert.equal(o.sent.length, 0)
})

test('an answer in its undo time and one already sent go through failed lists: one message, whatever is pressed again', async () => {
  const o = orca(); await o.read(); o.live(1, 'needs_you'); o.broken = [B]
  assert.equal((await o.press(1, 'p1')).ok, true); await o.read(); assert.equal(await o.phase(1), 'undo')
  await o.undoOver(); assert.equal(o.sent.length, 1)
  for (const id of ['p2', 'p3']) { await o.read(); assert.equal(await o.phase(1), 'sent'); assert.equal((await o.press(1, id)).id, 'p1'); await o.undoOver() }
  o.broken = []; await o.read(); assert.equal(await o.phase(1), 'sent'); assert.equal(o.sent.length, 1)
  o.live(1, 'in_progress'); assert.equal(await o.phase(1), undefined, 'the item went on: the answer is over')
})

test('a bot that was never read shows the decision the live files bring, and is still said to be unread', async () => {
  const o = orca(); o.broken = [B]; assert.equal(at(await o.read(), 1), undefined); o.live(1, 'needs_you')
  const s = await o.read(); assert.equal(at(s, 1)[2], 'needs_you'); assert.ok(at(s, 1)[5], 'its chat'); assert.deepEqual(s.unread, { [B]: ['items'] })
  o.broken = []; const t = await o.read(); assert.equal(t.unread, undefined); assert.deepEqual(at(t, 1)[6].links.map((l: any) => l.id), ['d1'])
})

test('a decision that comes, and is answered, while a full read is under way outlives that read', async () => {
  for (const when of ['hold', 'slow']) { // before its list has answered; after it, while something else is still waited for
    const o = orca(); await o.read(); let go: any; o[when] = new Promise(r => { go = r }); const n = o.asked, reading = o.read()
    while (o.asked < n + 2) await new Promise(r => setTimeout(r)); await new Promise(r => setTimeout(r, 5))
    o.live(1, 'needs_you'); assert.equal((await o.press(1, 'p1')).ok, true); go(); o[when] = null
    assert.equal(at(await reading, 1)[2], 'needs_you', when); assert.equal(await o.phase(1), 'undo', when); await o.undoOver(); assert.equal(o.sent.length, 1)
    // Changed back unseen (the files were not watched for a while): the next list knows better than what was told.
    o.items[1].status = 'in_progress'; o.items[1].at = o.now + 1; assert.equal(at(await o.read(), 1)[2], 'in_progress')
  }
})

// A worker that starts with the saved map of the one before, as the panel gets it stored.
const BS = (globalThis as any).BotState
async function restarted(change: (o: any) => void = () => {}) {
  const was = orca(); was.items[1].status = 'needs_you'; const map = BS.forSaving(await was.read(), was.now), o = orca(); o.items[1].status = 'needs_you'; o.map = map; o.broken = [B]; change(o)
  o.svc = createService(o.run, () => o.now, undefined, { savedMap: async () => { o.mapReads = (o.mapReads || 0) + 1; return o.map } } as any); return o
}
const lines = (s: any) => s.warnings.filter((w: string) => w.includes('could not be read'))

test('a worker\'s first list of a bot fails: what the saved map had of it stays, on the screen and stored, with a word; an answer waits for Orca', async () => {
  const o = await restarted(), before = o.map.items.find((i: any) => i[1] === 2)
  for (let k = 0; k < 3; k++) {
    const s = await o.read(), row = at(s, 1); assert.deepEqual([...row.slice(0, 5), row[6].uid, row[6].options, row[6].links, row[6].createdAt], [...before.slice(0, 5), before[6].uid, before[6].options, before[6].links, before[6].createdAt])
    assert.match(lines(s)[0], /could not be read; the last ones are shown$/); assert.deepEqual(s.unread, { [B]: ['items'] }); assert.equal(o.mapReads, 1)
    const p = await o.press(1, 'p' + k); assert.equal(p.ok, false); assert.equal(p.reason, 'unread'); await o.undoOver(); assert.equal(o.sent.length, 0)
    assert.equal(BS.forSaving(s, o.now).items.find((i: any) => i[1] === 2)[2], 'needs_you')
  }
  o.broken = []; const s = await o.read(); assert.equal(at(s, 1)[6].unsure, undefined); assert.equal(s.unread, undefined); assert.equal((await o.press(1, 'q')).ok, true); await o.undoOver(); assert.equal(o.sent.length, 1)
})

test('an answer sent before the restart is not forgotten for what the saved map says, and goes out no second time', async () => {
  for (const status of ['needs_you', 'in_progress']) {
    const o = await restarted(); o.map.items.find((i: any) => i[1] === 2)[2] = status
    o.book = createAnswerBook({ service: () => o.svc, clock: () => o.now, load: async () => ({ v: 2, list: [{ id: 'old', bot: B, number: 2, q: DAY1, label: 'Yes', phase: 'sent', at: o.now - 1000 }] }) } as any)
    await o.read(); assert.equal(await o.phase(1), 'sent', status); await o.press(1, 'p1'); assert.equal(o.sent.length, 0)
    o.now += 600000; assert.equal((await o.book.pick({ id: 'p2', bot: B, number: 2, label: 'Yes', q: DAY1, again: 'old' })).reason, status === 'needs_you' ? 'unread' : 'not_open')
  }
})

test('hundreds of open items: the map is saved smaller, and after a restart the decision is still there, once, and its answer goes out once', async () => {
  const was = orca(), long = 'long '.repeat(60), many = Array.from({ length: 900 }, (_, i) => ({ bot: A, uid: 'm' + i, number: 100 + i, status: 'in_progress', title: 'Task ' + long, at: T0 - i * 1000, links: [] })); was.items.push(...many); was.items[1].status = 'needs_you'
  const s0 = await was.read(), map = BS.forSaving(s0, was.now); assert.ok(map); assert.ok(BS.byteLength(map) <= BS.SAVE_MAX); assert.ok(map.items.length < 902); assert.deepEqual(map.part.tasks, [map.items.length, 902])
  const o = orca(); o.items.push(...many); o.items[1].status = 'needs_you'; o.broken = [B]; o.svc = createService(o.run, () => o.now, undefined, { savedMap: async () => map } as any)
  const s = await o.read(), rows = s.items.filter((i: any) => i[0] === B); assert.equal(rows.length, 1); assert.deepEqual([rows[0][2], rows[0][4], rows[0][6].unsure], ['needs_you', DAY1, true]); assert.equal(s.items.length, 902, 'the other bot was read whole')
  assert.equal((await o.press(1, 'p1')).reason, 'unread'); o.broken = []; await o.read(); assert.equal((await o.press(1, 'p2')).ok, true); await o.undoOver(); await o.read(); await o.press(1, 'p3'); await o.undoOver(); assert.equal(o.sent.length, 1)
})

test('live news makes a row of the saved map sure; a saved map of another shape, or none, is not used', async () => {
  const o = await restarted(); await o.read(); o.live(1, 'needs_you'); assert.equal((await o.press(1, 'p1')).ok, true); await o.read(); await o.undoOver(); assert.equal(o.sent.length, 1)
  for (const map of [null, { schema: 1, items: [] }]) { const w = await restarted(x => { x.map = map }), s = await w.read(); assert.equal(at(s, 1), undefined); assert.match(lines(s)[0], /read$/); assert.deepEqual(s.unread, { [B]: ['items'] }) }
})

test('on the screen: the saved decision stays in Work with its choices; a press is not sent and says why', { skip: !hasChrome, timeout: 90000 }, () => withPanel('bc-kept-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), id = 'id-harbor-boat', row = item(id, 62, 'needs_you', 'Pick a boat', { options: [{ prompt: DAY1, options: ['Yes', 'No'], recommended: null }], unsure: true }, DAY1)
  await p.boot({ ...team(now), items: [row], unread: { [id]: ['items'] }, answer: 'send', busy: [], busyChats: {} } as any, { answers: { rev: now, list: [] } }); await p.rest()
  await p.evalJs(`orca.plugin.request = async (n, a) => { if (n === 'answer') { window.__asked = a; return { ok: false, reason: 'unread', answers: { rev: Date.now(), list: [] } } } return {} }; document.querySelector('#tab-now').click(); 0`); await sleep(300)
  await p.evalJs(`document.querySelector('#now .opt') || document.querySelector('#now [aria-expanded=false]').click(); 0`); await p.waitFor(`document.querySelector('#now .opt:not([disabled])')`)
  await p.evalJs(`document.querySelector('#now .opt[data-label=Yes]').click(); 0`); await p.waitFor(`document.querySelector('#now .answered.fail')`)
  assert.match(await p.evalJs(`document.querySelector('#now .answered.fail').textContent`), /has not answered for this bot yet/); assert.equal(await p.evalJs(`st.totalDecisions`), 1)
}))
