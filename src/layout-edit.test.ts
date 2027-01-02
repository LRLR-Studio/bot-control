// One change of the settings on the content of the layout file (layout-edit.mjs): what stands in the file afterwards, and what the reader makes of it.
// No file, no browser. Everything here is made up.
import { assert, test } from 'orca/testing'
import { edit, pinned, seen } from './layout-edit.mjs'
import { RAW } from './two-projects.ts'
import './layout.js'
const { classifyBots, read } = (globalThis as any).BotLayout
const bot = (name: string, more: any = {}) => ({ id: 'id-' + name.toLowerCase(), name, remote: false, ...more })
const BOTS = ['SHOP-MGR', 'SHOP-TILL', 'SHOP-CART', 'BLOG-TEXT', 'BLOG-PICS', 'HELPER'].map(n => bot(n)), about = { bots: BOTS, seated: [] as string[] }
const PAIR = { light: '#00595a', dark: '#2fd6cf' }, copy = (v: any) => JSON.parse(JSON.stringify(v))
const did = (raw: any, change: any, a: any = about) => { const was = JSON.stringify(raw), r: any = edit(raw, change, a); assert.equal(JSON.stringify(raw), was, 'what is given stays as it is'); assert.equal(r.why, undefined, JSON.stringify(change) + ' -> ' + r.why + ' ' + r.at); return r.raw }
const not = (raw: any, change: any, a: any = about) => { const r: any = edit(raw, change, a); assert.ok(r.why, 'refused: ' + JSON.stringify(change)); return r.why }
const meta = (raw: any, bots = BOTS) => classifyBots(bots, read(raw)), where = (raw: any, name: string, bots = BOTS) => { const m = meta(raw, bots)['id-' + name.toLowerCase()]; return m.project + '/' + m.group }
const shown = (raw: any) => read(raw).projects.map((p: any) => p.title + ':' + p.side)
// A file as a person may write it by hand: names without ids, one place said, bots by name.
const HAND = { v: 1, note: 'mine', web: { on: true, devices: ['a'] }, projects: [{ name: 'Shop', match: ['SHOP-'], groups: ['Till', { name: 'Cart' }], extra: 1 }, { name: 'Blog', side: 'top' }, { name: 'All' }],
  bots: { 'SHOP-MGR': { project: 'Shop', role: 'manager', name: 'SHOP-MGR', was: ['OLD'], more: 2 }, 'id-blog-text': { project: 'Blog', name: 'BLOG-TEXT', label: 'Words' }, far: { name: 'FAR', role: 'remote', project: 'Shop' } } }

test('a new project has an id of its own, a free side and its colour; its bots stand under Orca’s ids without a name', () => {
  const raw = did({ v: 1 }, { op: 'addProjects', projects: [{ name: ' Cook\u0000book ', color: PAIR, bots: ['id-helper', 'id-blog-text'] }] }), p = raw.projects[0]
  assert.match(p.id, /^cook-book-[a-z0-9]+$/); assert.deepEqual(raw, { v: 1, projects: [{ id: p.id, name: 'Cook book', side: 'left', color: PAIR }], bots: { 'id-helper': { project: p.id }, 'id-blog-text': { project: p.id } } })
  assert.equal(where(raw, 'HELPER'), p.id + '/ungrouped')
  const two = did(raw, { op: 'addProjects', projects: [{ name: 'All', color: PAIR }, { name: 'Shop', color: PAIR, match: ['SHOP-'] }] })
  assert.deepEqual(shown(two), ['Cook book:-1', 'All:1', 'Shop:-2']); assert.equal(two.projects[2].match[0], 'SHOP-'); assert.equal(Object.keys(two.bots).length, 2, 'no entry for a bot that belongs by its name')
  assert.equal(classifyBots([bot('SHOP-NEW')], read(two))['id-shop-new'].display, 'New')
  const same = { v: 1, projects: [{ id: p.id, name: 'Other' }] }; const again = did(same, { op: 'addProjects', projects: [{ name: 'Cook book', color: PAIR }] }); assert.equal(new Set(again.projects.map((x: any) => x.id)).size, 2)
})

test('before a change of structure what followed from names is written down: nothing that is seen changes by it', () => {
  for (const raw of [HAND, RAW]) assert.equal(seen(pinned(raw), BOTS), seen(raw, BOTS))
  const full = pinned(HAND); assert.equal(JSON.stringify(pinned(full)), JSON.stringify(full), 'a file that says all of it stays as it is')
  const raw = did(HAND, { op: 'project', id: read(HAND).projects[0].id, set: { name: 'Store' } })
  assert.equal(where(raw, 'SHOP-MGR'), where(HAND, 'SHOP-MGR')); assert.equal(where(raw, 'SHOP-TILL'), where(HAND, 'SHOP-TILL')); assert.deepEqual(shown(raw), ['Store:-1', 'Blog:-2', 'All:1'])
  const gone = did(HAND, { op: 'removeProject', id: read(HAND).projects[0].id }); assert.deepEqual(shown(gone), ['Blog:-2', 'All:1'], 'the others keep their sides')
  assert.equal(where(gone, 'SHOP-MGR'), 'shared/ungrouped'); assert.deepEqual(gone.bots['SHOP-MGR'], { name: 'SHOP-MGR', was: ['OLD'], more: 2 }); assert.equal(gone.bots.far.role, 'remote')
})

test('an entry made only for a label or a symbol keeps the bot in the project it had by its name, and lasts a new name in Orca', () => {
  const raw0 = { v: 1, projects: [{ id: 'shop', name: 'Shop', match: ['SHOP-'], groups: [{ id: 'till', name: 'Till', match: ['SHOP-TILL'] }] }] }, was = where(raw0, 'SHOP-TILL')
  const raw = did(raw0, { op: 'bots', ids: ['id-shop-till'], set: { label: 'Cash desk' } }), e = raw.bots['id-shop-till']; assert.equal(where(raw, 'SHOP-TILL'), was); assert.equal(e.name, undefined); assert.equal(e.project, 'shop')
  const later = [{ ...bot('SHOP-TILL'), name: 'DESK' }]; assert.equal(classifyBots(later, read(raw))['id-shop-till'].display, 'Cash desk')
  assert.equal(did(raw, { op: 'bots', ids: ['id-shop-till'], set: { label: '' } }).bots['id-shop-till'].label, undefined)
})

test('an entry that is there is edited where it is; moving drops the group; no project is none, all projects is shared', () => {
  const [shop, blog] = read(HAND).projects.map((p: any) => p.id), moved = did(HAND, { op: 'bots', ids: ['id-shop-mgr'], set: { project: blog } })
  assert.deepEqual(moved.bots['SHOP-MGR'], { ...HAND.bots['SHOP-MGR'], project: blog }); assert.deepEqual(Object.keys(moved.bots), Object.keys(HAND.bots))
  const g = read(HAND).projects[0].groups[0].id, grouped = did(HAND, { op: 'bots', ids: ['id-shop-till', 'id-shop-cart'], set: { project: shop, group: g } }); assert.equal(where(grouped, 'SHOP-TILL'), shop + '/' + g)
  assert.equal(did(grouped, { op: 'bots', ids: ['id-shop-till'], set: { project: blog } }).bots['id-shop-till'].group, undefined)
  const none = did(HAND, { op: 'bots', ids: ['id-shop-till'], set: { project: null } }); assert.deepEqual(none.bots['id-shop-till'], {}); assert.equal(where(none, 'SHOP-TILL'), 'shared/ungrouped')
  assert.equal(where(did(HAND, { op: 'bots', ids: ['id-helper'], set: { project: 'shared' } }), 'HELPER'), 'shared/shared')
})

test('with fixed places a new entry names the seat the bot has now, and a side that has seats is not given away', () => {
  const raw0 = { ...copy(HAND), seats: 'seats.json' }, m = meta(raw0)['id-shop-till'], raw = did(raw0, { op: 'bots', ids: ['id-shop-till'], set: { icon: 'map' } }); assert.equal(raw.bots['id-shop-till'].seat, m.seat); assert.equal(meta(raw)['id-shop-till'].seat, m.seat)
  const [shop, blog] = read(HAND).projects.map((p: any) => p.id)
  assert.equal(not(raw0, { op: 'project', id: shop, set: { side: 'right' } }, { ...about, seated: ['left'] }), 'seated'); assert.equal(not(raw0, { op: 'project', id: blog, set: { side: 'left' } }, { ...about, seated: ['left'] }), 'seated')
  assert.deepEqual(shown(did(raw0, { op: 'project', id: blog, set: { side: 'bottom' } }, { ...about, seated: ['left'] })), ['Shop:-1', 'Blog:2', 'All:1'])
  assert.deepEqual(shown(did(HAND, { op: 'project', id: shop, set: { side: 'top' } })), ['Shop:-2', 'Blog:-1', 'All:1'], 'a taken side swaps the two')
})

test('hand-set shades stay until a colour is chosen; the order of the tabs keeps the sides', () => {
  const six = { light: { line: '#111111', head: '#222222', tint: '#333333' }, dark: { line: '#444444', head: '#555555', tint: '#666666' } }, raw0 = { v: 1, projects: [{ id: 'a', name: 'A', color: six }, { id: 'b', name: 'B' }] }
  assert.deepEqual(did(raw0, { op: 'project', id: 'a', set: { name: 'AA', short: 'a a' } }).projects[0].color, six); assert.deepEqual(did(raw0, { op: 'project', id: 'a', set: { color: PAIR } }).projects[0].color, PAIR)
  assert.deepEqual(shown(did(raw0, { op: 'orderProjects', ids: ['b', 'a'] })), ['B:1', 'A:-1']); for (const ids of [['a'], ['a', 'a'], ['a', 'c'], 'ab']) assert.equal(not(raw0, { op: 'orderProjects', ids }), 'gone')
})

test('groups: added with bots, renamed, and removed with the bots left in the project', () => {
  const shop = read(HAND).projects[0].id, raw = did(HAND, { op: 'addGroup', project: shop, name: 'Stock', bots: ['id-shop-cart', 'id-blog-pics'] }), g = raw.projects[0].groups.at(-1).id
  assert.equal(where(raw, 'BLOG-PICS'), shop + '/' + g); const named = did(raw, { op: 'group', project: shop, id: g, name: 'Store room' }); assert.equal(where(named, 'BLOG-PICS'), shop + '/' + g)
  const gone = did(named, { op: 'removeGroup', project: shop, id: g }); assert.equal(where(gone, 'BLOG-PICS'), shop + '/ungrouped'); assert.equal(gone.projects[0].groups.length, 2)
  assert.equal(not(raw, { op: 'addGroup', project: shop, name: 'stock' }), 'same')
  const many = did({ v: 1, projects: [{ id: 'a', name: 'A', groups: Array.from({ length: 39 }, (_, i) => ({ id: 'g' + i, name: 'G' + i })) }] }, { op: 'addGroup', project: 'a', name: 'last' }); assert.equal(not(many, { op: 'addGroup', project: 'a', name: 'more' }), 'forty')
})

test('what no change names is equal after every one: web, seats, the note, unknown fields; and what no field allows is refused', () => {
  const [shop] = read(HAND).projects.map((p: any) => p.id), raw0 = { ...copy(HAND), usage: { remainingFile: '~/x.json', notes: { mine: { note: 'n' } }, apiCredit: { monthlyUsd: 5, since: '2026-01-01' } } }
  const all = [{ op: 'owner', names: ['Ann', ' Ann ', 'Bo'] }, { op: 'shared', name: 'Everyone' }, { op: 'read', askGemini: 'no', askGrok: 'plan', otherComputers: false }, { op: 'addProjects', projects: [{ name: 'New', color: PAIR }] }, { op: 'project', id: shop, set: { match: ['SHOP-', 'S '] } }, { op: 'removeProject', id: shop }, { op: 'bots', ids: ['id-helper'], set: { project: shop, role: 'ops' } }]
  for (const c of all) { const r = did(raw0, c); for (const k of ['v', 'note', 'web']) assert.deepEqual(r[k], (raw0 as any)[k], c.op + ' ' + k); for (const k of ['remainingFile', 'notes', 'apiCredit']) assert.deepEqual(r.usage[k], (raw0.usage as any)[k]) }
  assert.deepEqual(did(raw0, all[0]).owner.names, ['Ann', 'Bo']); assert.equal(did(raw0, all[4]).projects[0].extra, 1)
  for (const c of [null, {}, { op: 'web', on: true }, { op: '__proto__' }, { op: 'constructor' }, { op: 'read' }, { op: 'read', remainingFile: 'x' }, { op: 'read', askGemini: 'maybe' }, { op: 'read', askGrok: 'maybe' }, { op: 'project', id: shop, set: { icon: 'x.svg' } }, { op: 'project', id: shop, set: {} }, { op: 'owner', names: [7] }, { op: 'owner', names: ['a'], photo: 'x.png' }, { op: 'bots', ids: ['id-helper'], set: { seat: 'x' } }, { op: 'bots', ids: ['id-helper'], set: { icon: 'nope' } }]) assert.equal(not(raw0, c), 'failed', JSON.stringify(c))
})

test('limits and names: empty, the same, a fifth, too many, a bad colour, a project, group or bot that is not there', () => {
  const four = { v: 1, projects: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() })) }, add = (name: any, more: any = {}) => ({ op: 'addProjects', projects: [{ name, color: PAIR, ...more }] })
  assert.equal(not(four, add('E')), 'four'); assert.equal(not({ v: 1 }, add('  ')), 'name'); assert.equal(not({ v: 1, projects: [{ id: 'a', name: 'Shop' }] }, add('sHOP')), 'same')
  for (const color of ['#112233', { light: '#112233' }, { light: '#112233', dark: 'red' }, { light: '#112233', dark: '#112233', x: 1 }, null]) assert.equal(not({ v: 1 }, add('X', { color })), 'color')
  assert.equal(not({ v: 1 }, { op: 'owner', names: Array.from({ length: 11 }, (_, i) => 'n' + i) }), 'many')
  for (const c of [{ op: 'project', id: 'zz', set: { name: 'x' } }, { op: 'project', id: '__proto__', set: { name: 'x' } }, { op: 'removeProject', id: 'zz' }, { op: 'bots', ids: ['id-nobody'], set: { label: 'x' } }, { op: 'bots', ids: [], set: { label: 'x' } }, { op: 'bots', ids: ['id-helper'], set: { project: 'zz' } }, { op: 'bots', ids: ['id-helper'], set: { project: 'a', group: 'zz' } }]) assert.equal(not(four, c), 'gone', JSON.stringify(c))
  assert.equal(not({ v: 1, projects: [{ id: 'a', name: 'A' }], bots: { x: { name: 'HELPER', role: 'remote', project: 'a' } } }, { op: 'bots', ids: ['id-helper'], set: { role: 'ops' } }), 'remote')
  // A fault that was there before does not stand in the way of a change elsewhere.
  assert.equal(did({ v: 1, projects: [{ id: 'a', name: 'A', side: 'up' }, { id: 'b', name: 'B' }] }, { op: 'project', id: 'b', set: { name: 'BB' } }).projects[1].name, 'BB')
})

test('a row that has only an id keeps it as its name when the id has to be another one', () => {
  const raw = { v: 1, projects: [{ id: 'Web shop', groups: [{ id: 'Front desk' }] }, { id: 'blog' }], bots: { 'id-shop-till': { project: 'Web shop', group: 'Front desk' } } }
  assert.equal(seen(pinned(raw), BOTS), seen(raw, BOTS)); const to = did(raw, { op: 'project', id: 'blog', set: { name: 'Words' } }); assert.deepEqual(shown(to), ['Web shop:-1', 'Words:1']); assert.equal(read(to).projects[0].groups[0].title, 'Front desk'); assert.equal(to.projects[1].id, 'blog')
})

test('a label is seen on a bot that was renamed in Orca after the file was written, and its seat stays', () => {
  const raw = { v: 1, seats: 'seats.json', projects: [{ id: 'shop', name: 'Shop' }], bots: { 'id-helper': { project: 'shop', name: 'OLD-HAND', was: ['FIRST'] } } }, seat = meta(raw)['id-helper'].seat
  const to = did(raw, { op: 'bots', ids: ['id-helper'], set: { label: 'Hand' } }), m = meta(to)['id-helper']; assert.deepEqual([m.display, m.seat, to.bots['id-helper'].name, to.bots['id-helper'].was], ['Hand', seat, 'HELPER', ['OLD-HAND', 'FIRST']])
  assert.equal(did(raw, { op: 'bots', ids: ['id-helper'], set: { icon: 'map' } }).bots['id-helper'].name, 'OLD-HAND', 'nothing else touches the name')
  assert.equal(did(HAND, { op: 'bots', ids: ['id-shop-mgr'], set: { label: 'Chief' } }).bots['SHOP-MGR'].was.length, 1)
})

test('a project can get the name that bots in the file already point to; a fault on another bot is still refused', () => {
  const raw = { v: 1, projects: [{ id: 'b', name: 'Blog' }], bots: { 'id-helper': { project: 'Cook', group: 'Pans' } } }
  const to = did(raw, { op: 'addProjects', projects: [{ name: 'Cook', color: PAIR }] }); assert.equal(where(to, 'HELPER').split('/')[0], to.projects[1].id); assert.equal(did(raw, { op: 'project', id: 'b', set: { name: 'Cook' } }).projects[0].name, 'Cook')
})

test('op as a list is no way round to a file’s name', () => { for (const op of [['picture'], ['owner'], [['read']]]) assert.equal(not({ v: 1 }, { op, key: 'owner', file: 'layout.json' }), 'failed') })

test('after a project is removed its bots can join by their name again; one that stands outside a project that is left stays outside', () => {
  const raw = { v: 1, projects: [{ id: 'shop', name: 'Shop', match: ['SHOP-'] }, { id: 'blog', name: 'Blog', match: ['BLOG-'] }], bots: { 'id-shop-till': { project: 'shop' }, 'id-blog-text': { project: 'shop' }, 'id-shop-cart': { project: 'shop', label: 'Cart' }, 'id-helper': {} } }
  const to = did(raw, { op: 'removeProject', id: 'shop' }); assert.deepEqual(to.bots, { 'id-blog-text': {}, 'id-shop-cart': { label: 'Cart' }, 'id-helper': {} }); assert.equal(where(to, 'BLOG-TEXT'), 'shared/ungrouped')
  const again = did(to, { op: 'addProjects', projects: [{ name: 'Store', color: PAIR, match: ['SHOP-'] }] }); assert.equal(where(again, 'SHOP-TILL').split('/')[0], again.projects[1].id)
  assert.equal(did({ ...raw, bots: { 'id-shop-till': { project: 'shop' } } }, { op: 'removeProject', id: 'shop' }).bots, undefined)
})

test('an empty entry stays where it keeps its bot from another entry, from a project that is left, or on its seat', () => {
  const next = bot('HELPER', { id: 'u1' }), bots = [next, ...BOTS.filter(b => b.name !== 'HELPER')], a = { bots, seated: [] }, of = (raw: any) => classifyBots(bots, read(raw)).u1
  const old = { v: 1, projects: [{ id: 'shop', name: 'Shop' }, { id: 'blog', name: 'Blog' }], bots: { u1: { project: 'shop' }, HELPER: { project: 'blog', role: 'manager', label: 'Old helper' } } }
  const to = did(old, { op: 'removeProject', id: 'shop' }, a); assert.deepEqual([to.bots.u1, of(to).project, of(to).role, of(to).display], [{}, 'shared', 'member', 'HELPER'])
  // Not listed by Orca now: nobody knows its name.
  assert.deepEqual(did({ ...old, projects: [old.projects[0], { id: 'blog', name: 'Blog', match: ['BLOG-'] }], bots: { far: { project: 'shop' } } }, { op: 'removeProject', id: 'shop' }, a).bots, { far: {} })
  const seats = { v: 1, seats: 'seats.json', projects: [{ id: 'shop', name: 'Shop' }] }
  assert.deepEqual(did({ ...seats, bots: { u1: { project: 'shop', seat: 'OTHER' } } }, { op: 'removeProject', id: 'shop' }, a).bots, { u1: { seat: 'OTHER' } }); assert.equal(did({ ...seats, bots: { u1: { project: 'shop', seat: 'HELPER' } } }, { op: 'removeProject', id: 'shop' }, a).bots, undefined, 'the seat it has without an entry')
})
