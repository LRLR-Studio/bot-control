// Owner and hover controls belong to the map, available from 640 px.
// 0.15.7: the panel's name for a chat stays the same in every read, so a chat row held under the pointer still opens its chat
// after a full read (one a minute); a closed chat's name is refused and forgotten, and no name ever opens another chat.
import './no-agy.ts'
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'
import { createService } from './worker.mjs'

const BOT = '11111111-1111-4111-8111-000000000002', TWO = '11111111-1111-4111-8111-000000000003', DEV = 'id-harbor-boat', M = 60000
type C = { id: string, title?: string, home?: boolean, closed?: boolean }
function orca(chats: Record<string, C[]>) {
  const opened: string[] = [], bots = Object.keys(chats)
  const run = async (a: string[]): Promise<any> => {
    const s = a.join(' '), who = a[a.indexOf('--bot') + 1], bot = bots[[BOT, TWO].indexOf(who)] || who
    if (s === 'bot list') return { bots: bots.map((name, i) => ({ name, id: [BOT, TWO][i] })) }
    if (s.startsWith('bot item list')) return { items: [], page: {} }
    if (s.startsWith('bot chats open')) { opened.push(a[3] + ' ' + bot); return {} }
    if (s.startsWith('bot chats')) return { chats: chats[bot].map(c => ({ home: false, closed: false, title: c.id, ...c })) }
    if (s.startsWith('worktree ps')) return { worktrees: [] }
    if (s.startsWith('orchestration worker-list')) return { workers: [], page: {} }
    if (s.startsWith('orchestration inbox')) return { messages: [] }
    throw Error('unexpected ' + s)
  }
  return { run, opened, chats }
}
const names = (s: any, bot = BOT) => Object.fromEntries((s.chats[bot] || []).map((c: any) => [c[2] ? 'home' : c[1], c[0]]))

test('0.15.7 chat names: the same chat keeps its name over reads; closed ones are refused and forgotten; the same id at another bot is another name', async () => {
  let now = Date.now()
  const o = orca({ HELPER: [{ id: 'h', home: true }, { id: 'a' }, { id: 'b' }], DEV: [{ id: 'a' }] }), svc = createService(o.run, () => now), read = async () => { now += 6 * M; /* a bot's chats are read every 5 minutes */ return svc.snapshot(undefined, true) }
  const one = await read(), first = names(one)
  o.chats.HELPER.reverse(); const second = names(await read())
  assert.deepEqual(second, first, 'another order, the same names'); assert.equal(new Set(Object.values(first)).size, 3)
  assert.notEqual(names(one, TWO).a, first.a); assert.ok(!/[" ](h|a|b)[" ]/.test(JSON.stringify(Object.values(first))), 'a name is not the id'); assert.match(first.a, /^[0-9a-f-]{36}$/)
  for (const [n, want] of [['a', 'a HELPER'], ['b', 'b HELPER'], ['home', 'h HELPER']]) { assert.equal((await svc.open(first[n])).ok, true); assert.equal(o.opened.pop(), want) }
  await svc.open(names(one, TWO).a); assert.equal(o.opened.pop(), 'a DEV')
  // closed: refused at once (Orca is asked again), and after the read as unknown; open once more it gets a new name
  o.chats.HELPER.find(c => c.id === 'a')!.closed = true; assert.equal((await svc.open(first.a)).ok, false)
  assert.equal(names(await read()).a, undefined); assert.equal((await svc.open(first.a)).ok, false)
  o.chats.HELPER.find(c => c.id === 'a')!.closed = false; const back = names(await read()); assert.notEqual(back.a, first.a); assert.equal(back.b, first.b)
  assert.equal((await svc.open(first.a)).ok, false); assert.deepEqual(o.opened, [])
  assert.notEqual(names(await createService(o.run, () => now).snapshot(undefined, true)).b, first.b, 'another run of the plugin, other names')
})

test('0.15.7 chat names: they do not pile up, and a read that fails loses none', async () => {
  const { createChatTokens } = await import('./worker.mjs') as any, book = createChatTokens()
  let keep = ''
  for (let i = 0; i < 500; i++) { const r = book.begin(), k = r.of({ bot: 'b', id: 'stays' }); r.of({ bot: 'b', id: 'chat' + i }); r.done(); assert.equal(k, keep ||= k); assert.equal(book.size, 2) }
  const failed = book.begin(); failed.of({ bot: 'b', id: 'half' }); assert.equal(book.size, 2)
  const next = book.begin(); assert.equal(next.of({ bot: 'b', id: 'stays' }), keep)
  assert.equal(new Set([{}, { env: 'x' }].map(x => next.of({ bot: 'b', id: 'same', ...x }))).size, 2, 'at another place it is another chat')
})

// The real service's reads in the real panel, the pointer resting on a chat all the while.
const FACE = `#map .node[data-bot="${DEV}"] .face`
function view(s: any, busy: string[]) {
  const v: any = team(s.at), n = names(s); v.chats[DEV] = s.chats[BOT]; v.home[DEV] = s.home[BOT]; v.busyChats = { [DEV]: busy.map(t => n[t]).filter(Boolean) }
  for (const [i, t] of ['Alpha', 'Beta'].entries()) if (n[t]) { const it: any = item(DEV, 610 + i, 'in_progress', 'Item ' + t, { updatedAt: s.at, links: [{ id: 'w' + t, startedAt: s.at - 20 * M, settledAt: null, state: 'working' }] }); it[5] = n[t]; v.items.push(it)
    if (busy.includes(t)) v.workers.push([DEV, 610 + i, 'Task ' + t, 'In progress', s.at - 20 * M, '', null, '', 'w' + t]) }
  return v
}
const full = (p: any, v: any) => p.evalJs(`(async () => { window.__snap = ${JSON.stringify(v)}; await load(true) })()`)
for (const [w, h] of [[1600, 1000], [900, 800], [640, 900]]) test('chat press, ' + w + ': after full reads under a resting pointer the chat opens, its state goes on, and no other chat opens', { skip: !hasChrome, timeout: 90000 }, async () => {
  let now = Date.now()
  const o = orca({ HELPER: [{ id: 'h', home: true }, { id: 'c-alpha', title: 'Alpha' }, { id: 'c-beta', title: 'Beta' }] })
  let svc = createService(o.run, () => now); const read = (ms = 1000) => { now += ms; return svc.snapshot(undefined, true) }
  const p = await openPanel('bc-ctok-' + w + '-')
  try {
    const s = await read(), n = names(s); await p.boot(view(s, ['Alpha', 'Beta']), { width: w, height: h })
    const card = async (v: any) => { await p.mouse('mouseMoved', 3, 3); await sleep(500); await full(p, v); await sleep(100); await p.evalJs('__reqs.length = 0; 0'); await p.hover(FACE); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(300) }
    const row = (t: string) => `#peek [data-act="chat"][data-k="chat ${n[t]}"]`
    const under = (x: number, y: number) => p.evalJs(`(e => e ? [e.innerText.replace(/\\s+/g, ' '), e.disabled] : null)(document.elementFromPoint(${x}, ${y}).closest('[data-act="chat"]'))`)
    const press = async (x: number, y: number, ms: number) => { await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await sleep(ms); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(150)
      const t = await p.evalJs(`__reqs.filter(r => r[0] === 'openChat').map(r => r[1].token)`); o.opened.length = 0; for (const k of t) await svc.open(k); return o.opened.join() }
    for (const [t, busy, ms, want, state] of [['Beta', ['Alpha', 'Beta'], 100, 'c-beta HELPER', /Working/], ['Alpha', ['Alpha', 'Beta'], 400, 'c-alpha HELPER', /Working/], ['Beta', ['Alpha'], 100, 'c-beta HELPER', /Idle/], ['Alpha', ['Beta'], 100, 'c-alpha HELPER', /Idle/]] as [string, string[], number, string, RegExp][]) {
      const at = [w, t, busy, ms].join(' '); const before = await read(); Object.assign(n, names(before)); await card(view(before, ['Alpha', 'Beta'])); const [x, y] = await p.hover(row(t)); await sleep(60)
      for (let i = 0; i < 2; i++) { await full(p, view(await read(), busy)); await sleep(60) }
      const u = await under(x, y); assert.ok(u && u[0].includes(t), at + ': the row stays: ' + u); assert.match(u[0], state, at); assert.equal(await press(x, y, ms), want, at)
    }
    // It closes under the pointer: it says so and opens nothing.
    const last = await read(); Object.assign(n, names(last)); await card(view(last, ['Alpha', 'Beta'])); let [x, y] = await p.hover(row('Alpha')); o.chats.HELPER[1].closed = true; await full(p, view(await read(6 * M), ['Beta'])); await sleep(60)
    const gone = await under(x, y); assert.match(gone[0], /Alpha.*Unavailable/); assert.equal(gone[1], true); assert.equal(await press(x, y, 100), ''); o.chats.HELPER[1].closed = false
    // The plugin starts anew under the pointer, so every name is another: the card is drawn anew with them.
    const again = await read(6 * M); Object.assign(n, names(again)); await card(view(again, ['Alpha', 'Beta'])); ;[x, y] = await p.hover(row('Beta')); svc = createService(o.run, () => now); const v = await read(); await full(p, view(v, ['Alpha', 'Beta'])); await sleep(100)
    const u = await under(x, y); assert.ok(u[0].includes('Beta')); assert.equal(await press(x, y, 100), 'c-beta HELPER', 'after a restart')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('A bounded chat list keeps Home, working and named chats ahead of idle automation runs', async () => {
  const many = Array.from({length:22}, (_,i) => ({id:'auto-'+i, title:'Check '+i, origin:'automation-run', lastActivityAt:i+1}))
  const o = orca({ HELPER:[...many,{id:'old',title:'Old talk'},{id:'closed',title:'Closed',closed:true},{id:'home',home:true}] })
  let now = Date.now()
  const service = createService(o.run, () => now)
  const snap = await service.snapshot(undefined,true)
  assert.equal(snap.chats[BOT].length,16)
  assert.deepEqual(snap.chats[BOT].slice(0,3).map((c:any)=>c[1]),['Home','Old talk','Check 21'])
  assert.equal(snap.chatSummary[BOT].total,24)
  assert.equal(snap.chatSummary[BOT].automated.length,14)
  assert.ok(!names(snap).Closed)
  assert.ok((await service.open(names(snap)['Old talk'])).ok)
  assert.deepEqual(o.opened,['old HELPER'])
  const busy = service.resolve({busy:{botIds:[BOT],sessions:['auto-0']}})
  service.apply(busy)
  now += 6*M
  const again = await service.snapshot(undefined,true)
  assert.equal(again.chats[BOT][1][1],'Check 0')
  assert.deepEqual(again.busyChats[BOT],[again.chats[BOT][1][0]])
})
