import './state.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const L = Function(readFileSync(new URL('./list-rows.js', import.meta.url), 'utf8') + ';return listRows')()
const meta = { a: { aliases: ['Old name'], group: 'team', order: 2 }, b: { group: 'team', order: 1 } }
const table = [{ id: 'shared', groups: [{ id: 'team' }, { id: 'ungrouped' }] }]
const row = (id: string, more = {}) => L.row({ id, bot: {}, tasks: [], chats: [], waits: [], activeChats: [], unlinked: [], ...more }, (meta as any)[id], () => 'Choose')
const rows = [row('c'), row('a', { bot: { active: {} }, unlinked: [{ title: 'Past', state: 'done' }, { title: 'Paint', state: 'quiet', stateLabel: 'Quiet' }] }), row('b', { tasks: [{ needsYou: true }], chats: [{ title: 'Letters' }] })]
const group = (q = '', filter = '') => L.group(rows, table, meta, q, filter)
const ids = (rs: any[]) => rs.map(r => r.id)
test('layout order and counts are independent of priority', () => {
  assert.deepEqual(ids(group().shown), ['b', 'a', 'c'])
  assert.deepEqual(group().counts, { answer: 1, working: 1, stuck: 1 })
  assert.deepEqual(ids(group('', 'stuck').shown), ['a'])
  assert.equal(group().projects[0].groups[1].title, 'No group')
})
test('find aliases, chats and live work only', () => {
  for (const q of ['OLD', 'paint', 'letters']) assert.equal(group(q).shown.length, 1)
  assert.equal(group('past').shown.length, 0)
})
test('held priority keeps a finished spot and appends newcomers', () => {
  const held = L.urgent(rows)
  assert.deepEqual(ids(held), ['b', 'a'])
  const next = L.urgent([rows[1], { ...rows[0], rank: 0 }], held)
  assert.deepEqual(ids(next), ['b', 'a', 'c'])
  assert.equal(next[0].finished, true)
})
