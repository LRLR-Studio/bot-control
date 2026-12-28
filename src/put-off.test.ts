// Decisions put off: one list for every window, the status bar, the next decision command and the alerts. A made-up host and a clock set by hand.
import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './prefs.js'
import { createOutside } from './outside.mjs'
import { outsideSource } from './outside-db.mjs'
import { createPutOff, PUT_OFF_KEY } from './put-off.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { live, withPanel } from './panel-helper.ts'
import { bots, crowd, make, sent } from './choice-fixture.ts'
const main: any = await import('./worker.mjs')
const { DEFAULTS } = (globalThis as any).BotPrefs
const H = 3600000, T0 = Date.UTC(2026, 0, 5, 10), tick = () => new Promise(r => setImmediate(r))

// Orca's item file as outside-db.mjs reads it, the status bar and alerts over it, and the list of put off decisions.
async function desk(t: any, o: any = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'put-off-')), db = new DatabaseSync(join(dir, 'bot-items.sqlite')), sql: string[] = []
  db.exec("CREATE TABLE items(owner_bot_id TEXT,uid TEXT,status TEXT,question_event INTEGER,number INTEGER,closed_at INTEGER,updated_at INTEGER,title TEXT);" + (o.noEvents ? '' : 'CREATE TABLE item_events(id INTEGER,data TEXT,created_at INTEGER)'))
  let at = T0, wake: any, event = 0; const store = o.store || new Map(), calls: any[] = [], timers = new Set<any>(), fail: any = { get: o.failGet, set: false }
  const storage = { get: async (k: string) => { if (fail.get && k === PUT_OFF_KEY) throw Error('no storage'); return structuredClone(store.get(k)) }, set: async (k: string, v: any) => { if (fail.set) throw Error('full'); store.set(k, structuredClone(v)) } }
  const later = createPutOff({ storage, clock: () => at, changed: () => outside?.render() }), commands = new Map()
  const outside: any = createOutside({ orca: { host: { call: async (m: string, v: any) => { calls.push([m, v]) } }, storage, commands: { register: (k: string, f: any) => { commands.set(k, f) } }, panels: { post() {} } } as any, openPanel: async () => {}, clock: () => at, putOff: later,
    meta: () => ({ a: { display: 'Sail' }, b: { display: 'Trail' } }) as any, setTimer: ((f: any, ms: number) => { const x = { f, at: at + ms }; timers.add(x); return x }) as any, clearTimer: ((x: any) => timers.delete(x)) as any,
    source: (s: any) => outsideSource({ ...s, dir, open: (p: string) => { if (!p.endsWith('bot-items.sqlite')) return { prepare: () => ({ all: () => [] }), close() {} }; const c = new DatabaseSync(p); return { prepare: (q: string) => { const r = c.prepare(q); sql.push(q); return r }, close: () => c.close() } }, watch: (w: any) => { wake = w.onChange; return { close() {} } } }) })
  const look = async () => { wake(new Set(['bot-items.sqlite'])); await outside.flush() }
  // A bot asks, or asks something else.
  const asks = async (uid: string, bot = 'a') => { event++; at += 1000; if (!o.noEvents) db.prepare('INSERT INTO item_events VALUES(?,?,?)').run(event, 'secret words', at); db.prepare('DELETE FROM items WHERE uid=?').run(uid); db.prepare("INSERT INTO items VALUES(?,?,'needs_you',?,7,NULL,?,'secret title')").run(bot, uid, event, at); await look() }
  const row = (uid: string, until: number, x: any = {}) => { const r: any = db.prepare('SELECT * FROM items WHERE uid=?').get(uid), q: any = o.noEvents ? null : db.prepare('SELECT * FROM item_events WHERE id=?').get(r.question_event); return [uid, 'abc', until, x.asked ?? q?.created_at ?? 0, r.updated_at] }
  const pass = async (ms: number) => { const end = at + ms; for (;;) { const x = [...timers].sort((p, q) => p.at - q.at)[0]; if (!x || x.at > end) break; timers.delete(x); at = Math.max(at, x.at); x.f(); await tick() } at = end; await outside.flush() }
  t.after(() => { outside.stop(); db.close(); rmSync(dir, { recursive: true, force: true }) })
  const settle = async () => { await tick(); await outside.flush(); await tick() }
  return { store, fail, later, outside, asks, row, pass, look, sql, timers, db, settle, now: () => at, set: (p: any) => outside.configure({ ...DEFAULTS, notifications: 'on', ...p }).then(settle),
    count: () => +calls.filter(c => c[0] === 'statusBar.update').at(-1)![1].text.match(/◆ (\d+)/)![1], alerts: () => calls.filter(c => c[0] === 'notifications.show').length }
}

test('the same question is out of the status bar and the alerts until its time, and comes back without a second alert', async t => {
  const d = await desk(t); await d.set({ putOff: 'on' }); await d.asks('u1'); await d.asks('u2', 'b')
  assert.deepEqual([d.count(), d.alerts()], [2, 2])
  assert.equal((await d.later.change({ put: d.row('u1', d.now() + H) })).ok, true); await d.settle(); assert.deepEqual([d.count(), d.alerts()], [1, 2])
  // The bot adds a note to its item: still the same question.
  d.db.exec("UPDATE items SET updated_at=updated_at+5 WHERE uid='u1'"); await d.look(); assert.equal(d.count(), 1)
  await d.pass(H - 1000); assert.equal(d.count(), 1); await d.pass(62000); assert.deepEqual([d.count(), d.alerts()], [2, 2], 'back on time, already told'); assert.equal(d.timers.size, 0)
  // Brought back by hand, and by another question, which is told of once.
  await d.later.change({ put: d.row('u2', d.now() + H) }); await d.settle(); assert.equal(d.count(), 1)
  await d.later.change({ drop: [['u2']] }); await d.settle(); assert.deepEqual([d.count(), d.alerts()], [2, 2])
  await d.later.change({ put: d.row('u2', d.now() + H) }); await d.asks('u2', 'b'); assert.deepEqual([d.count(), d.alerts()], [2, 3]); await d.look(); await d.pass(2 * H); assert.equal(d.alerts(), 3)
  assert.doesNotMatch(JSON.stringify([...d.store]), /secret|Sail|Trail/)
})

test('a question put off before any alert is told once when it is back; one from before the start never', async t => {
  const d = await desk(t); await d.asks('u1').catch(() => {}); await d.set({ putOff: 'on' }); assert.equal(d.alerts(), 0)
  // Put off before the status bar has read it.
  d.db.exec(`INSERT INTO item_events VALUES(90,'secret words',${d.now()});INSERT INTO items VALUES('b','u9','needs_you',90,9,NULL,${d.now()},'t')`)
  await d.later.change({ put: d.row('u9', d.now() + H) }); await d.later.change({ put: d.row('u1', d.now() + H) }); await d.look(); assert.deepEqual([d.count(), d.alerts()], [0, 0])
  await d.pass(H + 61000); assert.deepEqual([d.count(), d.alerts()], [2, 1]); await d.look(); assert.equal(d.alerts(), 1)
})

test('off by default: every decision counts, and nothing more is read', async t => {
  const store = new Map(), d = await desk(t, { store }); await d.set({}); await d.asks('u1'); await d.later.change({ put: d.row('u1', d.now() + H) }); await d.settle()
  assert.equal(DEFAULTS.putOff, 'off'); assert.deepEqual([d.count(), d.timers.size], [1, 0]); assert.ok(d.sql.every(q => !/updated_at,|item_events/.test(q)))
  await d.set({ putOff: 'on' }); assert.equal(d.count(), 0); await d.set({}); assert.deepEqual([d.count(), d.alerts()], [1, 1])
})

test('what is stored holds after a restart; when it cannot be read every decision shows, and nothing is overwritten', async t => {
  const store = new Map(), a = await desk(t, { store }); await a.set({ putOff: 'on' }); await a.asks('u1'); await a.later.change({ put: a.row('u1', a.now() + H) })
  const kept = JSON.stringify(store.get(PUT_OFF_KEY))
  const b = await desk(t, { store }); await b.asks('u1').catch(() => {}); await b.set({ putOff: 'on' }); assert.deepEqual([b.count(), b.alerts()], [0, 0])
  const c = await desk(t, { store, failGet: true }); await c.asks('u1').catch(() => {}); await c.set({ putOff: 'on' }); assert.deepEqual([c.count(), c.alerts()], [1, 0])
  const l = await c.later.list(); assert.deepEqual([l.ok, l.rows], [false, []]); assert.equal((await c.later.change({ put: c.row('u1', c.now() + 2 * H) })).ok, false); assert.equal(JSON.stringify(store.get(PUT_OFF_KEY)), kept)
  c.fail.get = false; assert.equal((await c.later.list()).ok, true); await c.settle(); assert.equal(c.count(), 0, 'read again, the status bar follows')
  b.fail.set = true; assert.equal((await b.later.change({ drop: [['u1']] })).ok, false); await b.settle(); assert.equal(b.count(), 0, 'not stored, so nothing changed')
})

test('without the time of the question any change of the item brings it back; nothing but times and marks is taken', async t => {
  const d = await desk(t, { noEvents: true }); await d.set({ putOff: 'on' }); await d.asks('u1'); await d.later.change({ put: d.row('u1', d.now() + H) }); await d.settle(); assert.equal(d.count(), 1, 'this file has no such time: it counts')
  const e = await desk(t); await e.set({ putOff: 'on' }); await e.asks('u1'); await e.later.change({ put: e.row('u1', e.now() + H, { asked: 0 }) }); await e.settle(); assert.equal(e.count(), 0)
  e.db.exec('UPDATE items SET updated_at=updated_at+1'); await e.look(); assert.equal(e.count(), 1)
  for (const put of [['u1', 'Words of a question', e.now() + H, 1, 1], ['u 1', 'abc', e.now() + H, 1, 1], ['u1', 'abc', e.now() + 99 * H, 1, 1], ['u1', 'abc', e.now() - 1, 1, 1], 'x', {}]) assert.equal((await e.later.change({ put } as any)).ok, false)
  // Two windows at once: both stay. An old window cannot take away a newer choice.
  const until = e.now() + H; await Promise.all([e.later.change({ put: ['x1', 'a', until, 1, 1] }), e.later.change({ put: ['x2', 'b', until, 1, 1] })]); await e.later.change({ drop: [['x1', until - 5]] })
  assert.deepEqual((await e.later.list()).rows.map(r => r[0]).filter(i => i[0] === 'x'), ['x1', 'x2'])
})

test('the worker tells every panel, and refuses the browser view', async () => {
  const handlers: any = {}, posts: any[] = [], store = new Map()
  await main.default({ panels: { handle: (n: string, f: any) => { handlers[n] = f }, post: (_: string, v: any) => posts.push(v) }, events: { on() {} }, settings: { get: async () => null }, storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: any) => { store.set(k, v) }, delete: async (k: string) => store.delete(k) } })
  try {
    const put = ['u1', 'abc', Date.now() + H, 5, 6], r = await handlers.putOff({ put }, { panel: { id: 'bot-control' } })
    assert.deepEqual([r.ok, r.list.rows], [true, [put]]); assert.deepEqual(posts.filter(p => p.putOff).map(p => p.putOff), [r.list]); assert.deepEqual(store.get(PUT_OFF_KEY).rows, [put])
    assert.deepEqual(await handlers.putOff({ drop: [['u1']] }, { panel: { id: 'web' } }), { ok: false }); assert.equal((await handlers.putOff({}, {})).list.rows.length, 1)
    assert.ok(!(await import('./web.mjs') as any).READ_REQUESTS.includes('putOff'))
  } finally { await main.deactivate() }
})

test('two windows show the same, next decision passes over it, and what cannot be stored is undone', { skip: !hasChrome }, () => withPanel('later-a-', e => assert.deepEqual(e, []), a => withPanel('later-b-', e => assert.deepEqual(e, []), async b => {
  const s = crowd(); s.items = [make(bots[0], 7), make(bots[1], 8)].map((i: any) => { i[6].askedAt = i[6].updatedAt = Date.now() - H; return i }); s.panelCommands = true
  for (const p of [a, b]) { await p.boot(s, { width: 1200, all: true, stored: { 'prefs:v1': { putOff: 'on' } } }); await p.press('#tab-now', 0, .5, .5); await sleep(120) }
  const store = new Map(); let news: any = null
  const book = createPutOff({ storage: { get: async (k: string) => store.get(k), set: async (k: string, v: any) => { store.set(k, v) } }, changed: l => { news = l } })
  // One worker for both: what a panel asked goes to the book, what the book says goes to both.
  const carry = async (p: any) => { const q = await p.evalJs(`__reqs.filter(r=>r[0]==='putOff'&&(r[1].put||r[1].drop)).at(-1)[1]`); assert.equal((await book.change(q)).ok, true); for (const x of [a, b]) await x.evalJs(`__live({putOff:{...${JSON.stringify(news)}}});0`); await sleep(120) }
  const look = (p: any) => p.evalJs(`[st.totalDecisions, st.putOff.map(x=>x.number), document.querySelector('#now .s-putoff .cnt')?.textContent||'']`), both = async (want: any) => { for (const p of [a, b]) assert.deepEqual(await look(p), want) }
  const press = async (p: any, sel: string) => { await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center'});0`); await sleep(80); await p.press(sel, 0, .5, .5); await sleep(150) }
  await press(a, '#now li[data-number="7"] [data-act=putoff][data-for=hour]'); assert.deepEqual(await look(b), [2, [], '']); await carry(a); await both([1, [7], '1']); const held = news
  for (let i = 0; i < 2; i++) { await b.evalJs(`{const r=orca.plugin.request;orca.plugin.request=async(n,x)=>n==='panelCommand'?{action:'next'}:r(n,x);takePanelCommand().then(()=>orca.plugin.request=r)};0`); await sleep(400); assert.equal(await b.evalJs('ui.selected'), bots[1]) }
  await b.evalJs('closeDetail(false);0'); await sleep(300)
  await press(b, '#now .s-putoff .fold'); await sleep(300); await press(b, '#now .s-putoff [data-act=putback]'); await carry(b); await both([2, [], ''])
  await a.evalJs('__putOff.fail=true;0'); await press(a, '#now li[data-number="8"] [data-act=putoff][data-for=hour]'); assert.deepEqual(await look(a), [2, [], ''])
  assert.match(await a.evalJs('document.body.innerText'), /Couldn’t save this/)
  // The list cannot be read any more: every decision shows.
  await a.evalJs(live({ putOff: { ...held, rev: Date.now() + 9e6 } })); await sleep(80); assert.deepEqual(await look(a), [1, [7], '1']); await a.evalJs(live({ putOff: { ok: false, rev: 0, rows: [] } })); await sleep(80); await both([2, [], ''])
  for (const p of [a, b]) assert.deepEqual(await p.evalJs(sent), [])
})))
