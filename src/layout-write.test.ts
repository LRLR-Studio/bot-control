// How a change gets into the layout file's folder (layout-write.mjs), in throwaway folders: beside a hand at work, two windows, and files that may not be
// written. Nothing of ~/.config: side() of setup-helper.ts takes only a folder of its own.
import { assert, test } from 'orca/testing'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fakeStore, side } from './setup-helper.ts'

const sha = (t: any) => createHash('sha1').update(t).digest('hex'), HAND = '{ "v": 1,\n  "web": { "on": false }, "odd": [1,2],\n  "projects": [ { "id": "shop", "name": "Shop" } ] }'
const rename_ = (name: string) => ({ op: 'project', id: 'shop', set: { name } }), withSide = async (files: any, o: any, f: (s: any) => Promise<void>) => { const s = side(files, o); try { await f(s) } finally { try { chmodSync(s.dir, 0o700) } catch {} s.remove() } }
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 40, 0, 0, 0, 20]), Buffer.alloc(40)])
const pic = (n: number, size = 13000) => { const b = Buffer.alloc(size, n); PNG.copy(b); return b.toString('base64') }

test('a change is written whole, with two spaces; the file as a person wrote it is kept beside it, once', () => withSide({ 'layout.json': HAND }, {}, async s => {
  chmodSync(s.at(), 0o644); const f = await s.form(); assert.equal(f.rev, sha(HAND)); assert.deepEqual(s.list(), ['layout.json'], 'showing the form writes nothing')
  const r = await s.set(rename_('Store')); assert.equal(r.ok, true); assert.equal(r.form.projects[0].name, 'Store'); assert.equal(r.layout.projects[0].title, 'Store'); assert.equal(r.form.rev, sha(s.text()))
  assert.equal(s.text(), JSON.stringify({ v: 1, web: { on: false }, odd: [1, 2], projects: [{ id: 'shop', name: 'Store', side: 'left' }] }, null, 2), 'no final newline, as before')
  assert.equal(s.text('layout.by-hand.json'), HAND); assert.equal(statSync(s.at()).mode & 0o777, 0o644); assert.deepEqual(s.list(), ['layout.by-hand.json', 'layout.json']); assert.equal(s.told.changed, 1)
  await s.set(rename_('Shop 2')); assert.equal(s.text('layout.by-hand.json'), HAND, 'the screen’s own text is not a person’s')
  writeFileSync(s.at(), HAND + '\n'); await s.set(rename_('Third')); assert.equal(s.text('layout.by-hand.json'), HAND + '\n'); assert.ok(s.text().endsWith('}\n'))
}))

test('undo gives the same bytes and the same rev, step by step, and never goes over a text written elsewhere', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const revs = [(await s.form()).rev], texts = [s.text()]
  for (const n of ['One', 'Two', 'Three']) { const r = await s.set(rename_(n)); revs.push(r.form.rev); texts.push(s.text()) }
  assert.equal((await s.form()).undo, 'Two renamed'); assert.deepEqual([(await s.ask('undoLayout', { rev: revs[1] })).why, s.text()], ['changed', texts[3]])
  for (const i of [2, 1, 0]) { const r = await s.ask('undoLayout', { rev: revs[i + 1] }); assert.equal(r.ok, true); assert.equal(r.form.rev, revs[i]); assert.equal(s.text(), texts[i]) }
  assert.equal((await s.form()).undo, ''); assert.equal((await s.ask('undoLayout', { rev: revs[0] })).ok, false)
  for (let i = 0; i < 25; i++) await s.set(rename_('N' + i)); let n = 0; while ((await s.ask('undoLayout', { rev: (await s.form()).rev })).ok) n++; assert.equal(n, 20)
  await s.set(rename_('Last')); writeFileSync(s.at(), HAND); assert.equal((await s.form()).undo, ''); assert.equal((await s.ask('undoLayout', { rev: sha(HAND) })).ok, false); assert.equal(s.text(), HAND)
}))

test('two windows: the second change on the same text is refused with the newer form; two at once are done one after the other', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const { rev } = await s.form(), [a, b] = await Promise.all([s.set(rename_('A'), rev), s.set(rename_('B'), rev)]); assert.equal(a.ok, true); assert.deepEqual([b.ok, b.why, b.form.projects[0].name], [false, 'changed', 'A'])
  assert.equal((await s.set(rename_('B'))).ok, true); for (const rev of [undefined, 7, '', 'x']) assert.equal((await s.ask('setLayout', { rev, change: rename_('C') })).why, 'changed'); assert.equal((await s.ask('setLayout', { rev: (await s.form()).rev, change: rename_('C'), more: 1 })).why, 'failed')
}))

test('a hand that writes between the reading and the writing is not written over', async () => {
  let s: any, n = 0; const by = HAND.replace('Shop', 'By hand')
  // The moment just before the last check: the by-hand copy goes into its place then.
  s = side({ 'layout.json': HAND }, { deps: { put: async (a: string, b: string) => { if (b.endsWith('by-hand.json') && !n++) writeFileSync(s.at(), by); return rename(a, b) } } })
  try { const r = await s.set(rename_('Mine')); assert.deepEqual([r.ok, r.why, r.form.projects[0].name], [false, 'changed', 'By hand']); assert.equal(s.text(), by); assert.ok(!s.list().some((x: string) => x.endsWith('.tmp'))); assert.equal((await s.set(rename_('Mine'))).ok, true); assert.equal(s.text('layout.by-hand.json'), by) } finally { s.remove() }
  // The same text put there again by an editor is another file, and the change still goes in.
  n = 0; s = side({ 'layout.json': HAND }, { deps: { put: async (a: string, b: string) => { if (b.endsWith('by-hand.json') && !n++) { writeFileSync(s.at('x'), HAND); renameSync(s.at('x'), s.at()); utimesSync(s.at(), 5, 5) } return rename(a, b) } } })
  try { assert.equal((await s.set(rename_('Mine'))).ok, true); assert.equal(s.json().projects[0].name, 'Mine') } finally { s.remove() }
})

test('broken, a link, write-protected, a folder that takes nothing, a full disk: said, and nothing is changed', async () => {
  const same = async (s: any, state: string, why = state) => { const was = readFileSync(s.at(), 'utf8'), list = s.list(), f = await s.form(); if (state) assert.equal(f.state, state); const r = await s.set(rename_('X')); assert.deepEqual([r.ok, r.why], [false, why]); assert.equal(readFileSync(s.at(), 'utf8'), was); assert.deepEqual(s.list(), list) }
  await withSide({ 'layout.json': '{ "v": 1, ' }, {}, s => same(s, 'broken')); await withSide({ 'layout.json': '[]' }, {}, s => same(s, 'broken'))
  await withSide({ 'real.json': HAND }, {}, async s => { symlinkSync(s.at('real.json'), s.at()); await same(s, 'link') })
  await withSide({ 'layout.json': HAND }, {}, async s => { chmodSync(s.at(), 0o444); await same(s, 'locked') })
  await withSide({ 'layout.json': HAND }, {}, async s => { chmodSync(s.dir, 0o500); await same(s, 'locked') })
  for (const [code, why] of [['ENOSPC', 'full'], ['EDQUOT', 'full'], ['EIO', 'failed']]) await withSide({ 'layout.json': HAND }, { deps: { put: async () => { throw Object.assign(Error('x'), { code }) } } }, s => same(s, 'ready', why))
  await withSide({ 'layout.json': JSON.stringify({ v: 1, projects: [{ id: 'shop', name: 'Shop' }], pad: 'x'.repeat(262070) }) }, {}, s => same(s, 'ready', 'large'))
  await withSide({}, {}, async s => { mkdirSync(s.at()); assert.equal((await s.set({ op: 'shared', name: 'X' })).ok, false) })
  await withSide({ 'layout.json': HAND }, { bots: null }, s => same(s, 'ready', 'reading'))
})

test('no file: showing the settings makes none; the first change does, private, and undoing it leaves an empty one', () => withSide({}, {}, async s => {
  rmSync(s.dir, { recursive: true }); const f = await s.form(); assert.deepEqual([f.state, f.rev], ['none', '']); assert.equal(s.has(), false)
  const r = await s.set({ op: 'shared', name: 'Everyone' }); assert.equal(r.ok, true); assert.equal(s.text(), '{\n  "v": 1,\n  "shared": {\n    "name": "Everyone"\n  }\n}\n'); assert.deepEqual(s.list(), ['layout.json'])
  assert.deepEqual([statSync(s.at()).mode & 0o777, statSync(s.dir).mode & 0o777], [0o600, 0o700])
  assert.equal((await s.ask('undoLayout', { rev: r.form.rev })).ok, true); assert.equal(s.text(), '{\n  "v": 1\n}\n')
}))

test('a file that was taken away goes on with what it said of usage', () => withSide({ 'layout.json': { v: 1, usage: { remainingFile: '~/a/left.json', askGemini: 'no' }, projects: [{ id: 'shop', name: 'Shop' }] } }, {}, async s => {
  s.file.read(); unlinkSync(s.at()); assert.equal((await s.set({ op: 'shared', name: 'All of us' })).ok, true); assert.deepEqual(s.json(), { v: 1, usage: { remainingFile: '~/a/left.json', askGemini: 'no' }, shared: { name: 'All of us' } })
}))

test('a new worker still knows its own text; when the storage cannot tell, a copy that is there stays', async () => {
  const storage = fakeStore(), s = side({ 'layout.json': HAND }, { storage })
  try {
    await s.set(rename_('One')); const next = side({}, { dir: s.dir, storage }); assert.equal((await next.form()).undo, ''); await next.set(rename_('Two')); assert.equal(s.text('layout.by-hand.json'), HAND)
    const lost = side({}, { dir: s.dir, storage: { get: async () => null, set: async () => { throw Error('x') }, keys: async () => [] } }); assert.equal((await lost.set(rename_('Three'))).ok, true); assert.equal(s.text('layout.by-hand.json'), HAND)
  } finally { s.remove() }
})

test('pictures: PNG, JPEG or WebP by their bytes, 24 KB each, 180 KB together, for a key that is there; taken away, the file stays', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const put = async (key: any, data: any, more: any = {}) => s.ask('setPicture', { rev: (await s.form()).rev, key, data, ...more }), before = s.text()
  for (const [data, why] of [[Buffer.from('hello, this is only a text in a file').toString('base64'), 'type'], [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'), 'type'], ['%%%', 'type'], ['', 'type'], [pic(1, 24577), 'type'], [7, 'failed'], [undefined, 'failed']]) assert.equal((await put('owner', data)).why, why, String(data).slice(0, 20))
  for (const key of ['', 'icon-nobody', 'mark-other', 'owner-x', '../x', 7, 'bots']) assert.equal((await put(key, pic(1))).ok, false, String(key)); assert.equal(s.text(), before)
  const r = await put('owner', pic(1)); assert.equal(r.ok, true); const name = s.json().owner.photo; assert.match(name, /^screen-[0-9a-f]{12}\.png$/); assert.equal(readFileSync(s.at(name)).toString('base64'), pic(1)); assert.equal(r.layout.owner.photo, true); assert.equal(r.form.photo, true)
  assert.equal((await put('logo-shop', pic(2), { style: 'tint' })).ok, true); assert.deepEqual(s.json().projects[0].logo.style, 'tint'); assert.equal((await put('icon-shop', pic(3))).ok, true); assert.equal((await put('mark-claude', pic(4))).ok, true)
  const off = await put('owner', null); assert.equal(off.ok, true); assert.equal(s.json().owner, undefined); assert.ok(s.has(name)); assert.equal((await s.ask('undoLayout', { rev: off.form.rev })).form.photo, true)
  assert.equal((await s.ask('setLayout', { rev: (await s.form()).rev, change: { op: 'picture', key: 'owner', file: 'layout.json' } })).ok, false, 'no way round to a file’s name')
}))

test('180 KB together: the one too many is refused with the room there is', () => withSide({ 'layout.json': JSON.stringify({ v: 1, projects: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id })) }) }, {}, async s => {
  const keys = ['owner', 'shared', ...['a', 'b', 'c', 'd'].flatMap(i => ['icon-' + i, 'logo-' + i])]; let why = ''
  for (const [i, key] of keys.entries()) { const r = await s.ask('setPicture', { rev: (await s.form()).rev, key, data: pic(i, 24000) }); if (!r.ok) { why = i + r.why; break } }
  assert.equal(why, '7room'); assert.equal((await s.form()).room, 184320 - 7 * 24000)
}))

test('before Orca was read what is read can be chosen, and nothing else; the form does not say whose names are known', () => withSide({ 'layout.json': HAND }, { bots: null }, async s => {
  assert.equal((await s.form()).own, null); const r = await s.set({ op: 'read', askGemini: 'no', otherComputers: false }); assert.equal(r.ok, true); assert.deepEqual([r.form.read, s.json().otherComputers], [{ askGemini: 'no', askGrok: 'no', otherComputers: false }, false])
  assert.equal((await s.set({ op: 'shared', name: 'X' })).why, 'reading')
}))

test('the same picture chosen again mends the one that is missing or damaged, and the answer shows it at once', () => withSide({ 'layout.json': HAND }, { rest: 2000 }, async s => {
  const put = async () => s.ask('setPicture', { rev: (await s.form()).rev, key: 'owner', data: pic(1) }); await put(); const name = s.json().owner.photo, was = s.text()
  for (const harm of [() => unlinkSync(s.at(name)), () => writeFileSync(s.at(name), 'x')]) { harm(); s.file.lookAgain(); assert.equal((await s.form()).photo, false); const r = await put(); assert.deepEqual([r.ok, r.form.photo, r.layout.owner.photo], [true, true, true]); assert.equal(readFileSync(s.at(name)).toString('base64'), pic(1)); assert.equal(s.text(), was) }
}))

test('undo of the first change after the file was taken away keeps what it said of usage', () => withSide({ 'layout.json': { v: 1, usage: { remainingFile: '~/a/left.json' } } }, {}, async s => {
  s.file.read(); unlinkSync(s.at()); const r = await s.set({ op: 'shared', name: 'All of us' }); assert.equal((await s.ask('undoLayout', { rev: r.form.rev })).ok, true); assert.deepEqual(s.json(), { v: 1, usage: { remainingFile: '~/a/left.json' } })
}))

test('a person’s text that Undo gave back is still a person’s: the copy is made again', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const r = await s.set(rename_('One')); await s.ask('undoLayout', { rev: r.form.rev }); assert.equal(s.text(), HAND); renameSync(s.at('layout.by-hand.json'), s.at()); await s.set(rename_('Two')); assert.equal(s.text('layout.by-hand.json'), HAND)
  // What the screen itself wrote does not become a person's by Undo.
  const own = await s.set(rename_('Three')); await s.ask('undoLayout', { rev: own.form.rev }); await s.set(rename_('Four')); assert.equal(s.text('layout.by-hand.json'), HAND)
}))

test('a new worker has no steps: Undo says so, and not that the file was changed elsewhere', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const { form } = await s.set(rename_('One')), next = side({}, { dir: s.dir, storage: s.storage }), was = s.text(); assert.equal((await next.ask('undoLayout', { rev: form.rev })).why, 'noundo'); assert.equal(s.text(), was); writeFileSync(s.at(), HAND); assert.equal((await next.ask('undoLayout', { rev: form.rev })).why, 'changed')
}))

test('the form gives the name on the card only where the card shows it', () => withSide({ 'layout.json': { v: 1, projects: [{ id: 'shop', name: 'Shop' }], bots: { 'id-lead': { project: 'shop', name: 'OLD', label: 'Boss' }, 'id-helper': { label: 'Hand' } } } }, {}, async s => {
  assert.deepEqual((await s.form()).own, { 'id-lead': '', 'id-helper': 'Hand' }); const r = await s.set({ op: 'bots', ids: ['id-lead'], set: { label: 'Boss' } }); assert.deepEqual([r.form.own['id-lead'], r.meta['id-lead'].display], ['Boss', 'Boss'])
}))

test('what a stopped worker left half written goes with a later write, an hour later; nothing else does', () => withSide({ 'layout.json': HAND }, {}, async s => {
  const x = 'cccc12cd34ef', old = ['layout.json', 'layout.by-hand.json', 'screen-' + x + '.webp'].map(n => n + '.' + x + '.tmp'), others = ['notes.tmp', 'layout.json.tmp', 'layout.json.' + x + '.tmp.bak', 'my-layout.json.' + x + '.tmp', 'layout.json.xy12cd34ef56.tmp', 'screen-' + x + '.webp'], young = 'layout.json.0123456789ab.tmp', link = 'layout.json.aaaaaaaaaaaa.tmp', folder = 'layout.json.bbbbbbbbbbbb.tmp'
  const hours = (n: string, h: number) => { const t = Date.now() / 1000 - h * 3600; utimesSync(s.at(n), t, t) }
  for (const n of [...old, ...others]) { writeFileSync(s.at(n), 'x'); hours(n, 2) } writeFileSync(s.at(young), 'x'); hours(young, .9); symlinkSync(s.at('notes.tmp'), s.at(link)); mkdirSync(s.at(folder)); hours(folder, 2)
  await s.form(); assert.ok(s.has(old[0]), 'not by looking'); assert.equal((await s.set(rename_('Store'))).ok, true)
  assert.deepEqual(s.list(), ['layout.json', 'layout.by-hand.json', young, link, folder, ...others].sort())
}))

test('locale wording: undo operation follows the existing stack without exposing the raw edit',()=>withSide({'layout.json':HAND},{},async s=>{
 const f=await s.form()
 const r=await s.set(rename_('Résumé {a}'))
 assert.equal(r.form.undoOp,'project')
 assert.equal(r.form.undo,'Shop renamed')
 const back=await s.ask('undoLayout',{rev:r.form.rev})
 assert.equal(back.form.undoOp,undefined)
 assert.equal(back.form.rev,f.rev)
 assert.equal(s.text(),HAND)
}))
