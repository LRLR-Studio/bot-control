// Reading the layout file (layout-file.mjs) in throwaway folders: no file, a broken one, one put right, pictures and seats,
// and what may be opened. No browser, no Orca, nothing of ~/.config.
import { assert, test } from 'orca/testing'
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ART_MAX, createLayoutFile, PICTURE_MAX, TEXT_MAX } from './layout-file.mjs'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 40, 0, 0, 0, 20]), Buffer.alloc(20)])
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"/>'
function inDir(f: (o: any) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'bc-layout-')), at = (n: string) => join(dir, n)
  let tick = 1e9
  const write = (n: string, v: any) => { writeFileSync(at(n), typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)); tick += 10; utimesSync(at(n), tick, tick) }
  try { f({ dir, at, write, file: createLayoutFile({ dir }) }) } finally { rmSync(dir, { recursive: true, force: true }) }
}
const one = (more: any = {}) => ({ v: 1, projects: [{ id: 'shop', name: 'Shop', ...more }], bots: { a: { project: 'shop' } } })
const titles = (r: any) => r.view.projects.map((p: any) => p.title)

test('no file, no folder: an empty layout and no complaint; a file that comes, changes and goes is taken without a restart', () => inDir(({ dir, at, write, file }) => {
  assert.deepEqual([titles(file.read()), file.read().problem, createLayoutFile({ dir: join(dir, 'none') }).read().problem], [[], '', ''])
  write('layout.json', one()); const a = file.read(); assert.deepEqual(titles(a), ['Shop'])
  assert.equal(file.read(), a, 'the same object while nothing changed: nothing was read again')
  write('layout.json', { ...one(), projects: [{ id: 'shop', name: 'Market' }] }); assert.deepEqual(titles(file.read()), ['Market']); assert.notEqual(file.read().view.rev, a.view.rev)
  unlinkSync(at('layout.json')); assert.deepEqual([titles(file.read()), file.read().problem], [[], ''])
}))

test('an empty, cut or senseless file: the last good content stays and one line says so; put right, it is taken and the line goes', () => inDir(({ write, file }) => {
  write('layout.json', one()); file.read()
  for (const bad of ['', '{"projects": [', '[]', '7', 'null', '\u0000\u0001']) { write('layout.json', bad); const r = file.read(); assert.deepEqual(titles(r), ['Shop'], bad); assert.match(r.problem, /^layout\.json is not valid JSON: the last one read stays$/) }
  write('layout.json', '\uFEFF' + JSON.stringify(one({ name: 'Fixed' }))); assert.deepEqual([titles(file.read()), file.read().problem], [['Fixed'], ''])
}))

test('a broken file from the start: no projects, a line that promises nothing, and the saved map is left alone', () => inDir(({ write, file }) => {
  write('layout.json', '{'); const r = file.read(); assert.deepEqual(titles(r), []); assert.equal(r.problem, 'layout.json is not valid JSON: until it is put right, all bots stand together')
  assert.equal(file.fits({ layout: r.view }), false); write('layout.json', one()); assert.equal(file.fits({ layout: r.view }), false, 'a snapshot of before'); assert.equal(file.fits({ layout: file.read().view }), true)
}))

test('a new worker starts from the last content that could be read, seats too; it is stored once, not again while it is the same', async () => {
  const store: any = {}, sets: string[] = [], storage = { get: async (k: string) => store[k] ?? null, set: async (k: string, v: any) => { sets.push(k); store[k] = JSON.parse(JSON.stringify(v)) } }
  const dir = mkdtempSync(join(tmpdir(), 'bc-layout-')), put = (n: string, v: any) => writeFileSync(join(dir, n), typeof v === 'string' ? v : JSON.stringify(v))
  const start = async () => { const f = createLayoutFile({ dir, storage }); await f.start(); const r = f.read(); await f.keep(); return { f, r } }
  try {
    put('layout.json', { ...one({ icon: 'i.svg' }), seats: 's.json' }); put('s.json', { seats: { a: ['top', 1, 2, 3] } }); put('i.svg', SVG)
    const a = (await start()).r; await start(); assert.equal(sets.length, 1)
    put('layout.json', '{"projects": ['); const b = await start()
    assert.deepEqual([b.r.view, Object.keys(b.r.art)], [a.view, ['icon-shop']]); assert.match(b.r.problem, /not valid JSON: the last one read stays$/); assert.equal(b.f.fits({ layout: b.r.view }), false)
    put('layout.json', { ...one({ icon: 'i.svg' }), seats: 's.json' }); put('s.json', '{'); const c = (await start()).r
    assert.deepEqual(c.view, a.view); assert.match(c.problem, /s\.json is not a seats file: the last one read stays/); assert.equal(sets.length, 1)
    unlinkSync(join(dir, 'layout.json')); assert.deepEqual(titles((await start()).r), [], 'a file taken away on purpose is gone')
    store.lastLayout = { text: 'x' }; put('layout.json', '{'); assert.deepEqual(titles((await start()).r), [], 'a senseless stored value is nothing')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

// As Orca's storage: when its file cannot be read (lost), get gives null, keys gives [], and only set throws; so does a value too large.
const orcaStore = (first: any = {}) => { const s = { v: { 'prefs:v1': 1, ...first } as any, lost: false, full: false, sets: 0, get: async (k: string) => s.lost ? null : structuredClone(s.v[k]) ?? null, keys: async () => s.lost ? [] : Object.keys(s.v), set: async (k: string, v: any) => { if (s.lost || s.full || JSON.stringify(v).length > 262144) throw Error('storage'); s.sets++; s.v[k] = structuredClone(v) } }; return s }
async function lives(f: (o: any) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'bc-layout-')), storage = orcaStore(); let tick = 1e9
  const put = (v: any) => { writeFileSync(join(dir, 'layout.json'), typeof v === 'string' ? v : JSON.stringify(v)); tick += 10; utimesSync(join(dir, 'layout.json'), tick, tick) }
  const worker = async () => { const w = createLayoutFile({ dir, storage }); await w.start(); return w }, look = async (w: any) => { const r = w.read(); await w.keep(); return r }
  try { await f({ storage, put, take: () => unlinkSync(join(dir, 'layout.json')), worker, look }) } finally { rmSync(dir, { recursive: true, force: true }) }
}
test('a file taken away on purpose takes its stored text with it: a broken new one brings nothing back, but what it said of usage stays', () => lives(async ({ storage, put, take, worker, look }) => {
  put({ ...one(), usage: { askGemini: 'no', apiCredit: { monthlyUsd: 50, since: '2026-05-01T09:00:00Z' } } }); let w = await worker(); assert.deepEqual(titles(await look(w)), ['Shop']); const usage = w.lastUsage()
  take(); await look(w); assert.equal(storage.v.lastLayout.text, undefined); assert.deepEqual(w.lastUsage(), usage)
  w = await worker(); assert.equal(w.missing(), true); assert.deepEqual(w.lastUsage(), usage, 'also after a restart')
  put('{'); w = await worker(); assert.deepEqual(titles(await look(w)), [])
  // Without a file ever, nothing is stored.
  take(); delete storage.v.lastLayout; storage.sets = 0; await look(await worker()); assert.equal(storage.sets, 0)
}))
test('a text that could not be stored is stored with the next read; one too large leaves no older one behind', () => lives(async ({ storage, put, worker, look }) => {
  put(one()); let w = await worker(); storage.full = true; await look(w); assert.equal(storage.v.lastLayout, undefined); storage.full = false; await look(w); assert.match(storage.v.lastLayout.text, /Shop/)
  put({ ...one({ name: 'Big' }), usage: { askGemini: 'no' }, note: '"'.repeat(120000) }); assert.deepEqual(titles(await look(w)), ['Big']); assert.deepEqual(storage.v.lastLayout, { usage: { askGemini: 'no' } })
  put('{'); w = await worker(); assert.deepEqual(titles(await look(w)), [], 'not the older one')
  put(one()); await look(w); assert.match(storage.v.lastLayout.text, /Shop/)
}))
test('a storage that cannot be read is not an empty one: the last good text is found once it can, and a file taken away takes it along then', () => lives(async ({ storage, put, take, worker, look }) => {
  put(one()); await look(await worker()); put('{'); storage.lost = true; let w = await worker(); assert.deepEqual(titles(await look(w)), [])
  storage.lost = false; await look(w); assert.deepEqual(titles(await look(w)), ['Shop'])
  storage.lost = true; w = await worker(); take(); await look(w); storage.lost = false; await look(w); assert.equal(storage.v.lastLayout.text, undefined)
}))

test('an SVG that a page would not draw is refused with the reason: no xmlns, or cut off', () => inDir(({ write, file }) => {
  write('layout.json', one({ icon: 'w.svg' })); write('w.svg', '<svg xmlns = "http://www.w3.org/2000/svg"/>'); assert.deepEqual([Object.keys(file.read().art), file.read().problem], [['icon-shop'], ''], 'spaces around the = are fine')
  for (const [svg, says] of [[SVG.replace(/ xmlns="[^"]*"/, ''), /l\.svg has no xmlns="http:\/\/www\.w3\.org\/2000\/svg"/], [SVG.replace('/>', '><path d="M0 0'), /l\.svg is cut off/]] as [string, RegExp][]) {
    write('layout.json', one({ logo: 'l.svg' })); write('l.svg', svg); const r = file.read(); assert.match(r.problem, says); assert.deepEqual([r.art, r.view.projects[0].logo], [{}, null])
  }
  write('l.svg', '<?xml version="1.0"?><!-- a --><svg\n xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><g/></svg>\n'); assert.equal(file.read().problem, '')
}))

test('a project that cannot be used is told on the same line', () => inDir(({ write, file }) => {
  write('layout.json', { projects: [{ id: 'a' }, { id: 'a' }, {}] }); assert.equal(file.read().problem, 'layout.json: two projects have the id a: only the first is used\nlayout.json: project 3 has no id and no name')
}))

test('one problem does not hide another: a fifth project and a missing picture are both told, a line each; a great many are counted', () => inDir(({ write, file }) => {
  const five = Array.from({ length: 5 }, (_, i) => ({ id: 'p' + i, ...(i ? {} : { icon: 'gone.png' }) }))
  write('layout.json', { projects: five }); assert.deepEqual(file.read().problem.split('\n'), ['layout.json: gone.png is missing', 'layout.json: only the first 4 projects are shown; the bots of 1 more project stand without one'])
  write('layout.json', { projects: [...five, ...Array(9).fill({})] }); const l = file.read().problem.split('\n'); assert.equal(l.length, 7); assert.equal(l.at(-1), 'layout.json: 5 more like these')
}))

test('pictures and seats: read from the folder, told by kind and size, read again when one of them changes', () => inDir(({ write, file }) => {
  write('layout.json', { ...one({ icon: 'i.png', logo: { file: 'l.svg', style: 'tint' } }), owner: { photo: 'me.png' }, seats: 's.json' }); write('i.png', PNG); write('l.svg', SVG); write('me.png', PNG); write('s.json', { seats: { a: ['top', 1, 2, 3], b: ['top', 'x', 2, 3] } })
  const r = file.read(); assert.equal(r.problem, ''); assert.deepEqual(Object.keys(r.art).sort(), ['icon-shop', 'logo-shop', 'owner'])
  assert.deepEqual([r.art['icon-shop'].type, r.art['logo-shop'].type, r.view.projects[0].logo, r.view.owner.photo], ['image/png', 'image/svg+xml', { style: 'tint', ratio: 3 }, true])
  assert.deepEqual(r.view.seats.seats, { a: ['top', 1, 2, 3] })
  write('l.svg', SVG.replace('300', '500')); assert.equal(file.read().view.projects[0].logo.ratio, 5); assert.notEqual(file.read().view.rev, r.view.rev)
}))

test('the AIs\' pictures go by the rules of all pictures: one that is there is given, one that is missing, a link or no picture is told and leaves the plugin\'s own mark', () => inDir(({ at, write, file }) => {
  write('c.svg', SVG); write('g.svg', 'no picture'); symlinkSync(at('c.svg'), at('o.svg'))
  write('layout.json', { usage: { marks: { claude: 'c.svg', codex: 'o.svg', gemini: 'g.svg' } } }); const r = file.read()
  assert.deepEqual([Object.keys(r.art), r.view.marks], [['mark-claude'], { claude: { style: 'plain' } }]); assert.deepEqual(r.problem.split('\n'), ['layout.json: o.svg is a link', 'layout.json: g.svg is not a PNG, JPEG, WebP or SVG picture'])
  write('layout.json', { usage: { marks: { claude: 'gone.svg', gemini: '../c.svg' } } }); const s = file.read()
  assert.deepEqual([s.art, s.view.marks], [{}, undefined]); assert.deepEqual(s.problem.split('\n'), ['layout.json: gone.svg is missing', 'layout.json: ../c.svg is not a plain file name'])
}))

test('only plain files of the folder are opened: no path, no link, no folder, nothing large, nothing that is no picture; the rest goes on', () => inDir(({ dir, at, write, file }) => {
  const out = mkdtempSync(join(tmpdir(), 'bc-out-'))
  try {
    writeFileSync(join(out, 'x.png'), PNG); symlinkSync(join(out, 'x.png'), at('link.png')); mkdirSync(at('dir.png')); write('text.png', 'not a picture'); write('page.svg', '<html><script>1</script></html>'); write('big.png', Buffer.concat([PNG, Buffer.alloc(PICTURE_MAX)])); write('shut.png', PNG); chmodSync(at('shut.png'), 0)
    for (const [name, says] of [['../' + out.split('/').at(-1) + '/x.png', /plain file name/], [join(out, 'x.png'), /plain file name/], ['link.png', /is a link/], ['dir.png', /plain file/], ['text.png', /is not a PNG/], ['page.svg', /is not a PNG/], ['big.png', /larger than 128 KB/], ['shut.png', /cannot be opened/], ['gone.png', /is missing/], ['.hidden.png', /plain file name/]] as [string, RegExp][]) {
      write('layout.json', one({ icon: name })); const r = file.read(); assert.match(r.problem, says, name); assert.deepEqual([r.art, titles(r), r.view.projects[0].icon], [{}, ['Shop'], false], name)
    }
    // The file itself: a link is not followed either, and a too large one is not read.
    write('layout.json', one()); file.read(); writeFileSync(join(out, 'l.json'), JSON.stringify(one({ name: 'Outside' }))); unlinkSync(at('layout.json')); symlinkSync(join(out, 'l.json'), at('layout.json'))
    assert.deepEqual(titles(file.read()), ['Shop']); assert.match(file.read().problem, /is a link/)
    unlinkSync(at('layout.json')); write('layout.json', ' '.repeat(TEXT_MAX + 1)); assert.match(file.read().problem, /larger than 256 KB/)
  } finally { rmSync(out, { recursive: true, force: true }) }
}))

test('all pictures together stay under the limit of one answer; what does not fit is told', () => inDir(({ write, file }) => {
  const near = Buffer.concat([PNG, Buffer.alloc(PICTURE_MAX - PNG.length)]); write('a.png', near); write('b.png', near); write('layout.json', { ...one({ icon: 'a.png', logo: 'b.png' }) })
  const r = file.read(); assert.deepEqual(Object.keys(r.art), ['icon-shop']); assert.match(r.problem, /all pictures together may be 180 KB/); assert.ok(ART_MAX * 4 / 3 < 262144)
}))

test('more than four projects: the line says how many are left out', () => inDir(({ write, file }) => {
  write('layout.json', { projects: Array.from({ length: 5 }, (_, i) => ({ id: 'p' + i })) }); assert.match(file.read().problem, /only the first 4 projects are shown; the bots of 1 more project stand without one/)
}))

test('a file put in place by a rename, as editors do, is seen', () => inDir(({ at, write, file }) => {
  write('layout.json', one()); file.read(); write('new.json', one({ name: 'Swapped' })); renameSync(at('new.json'), at('layout.json')); assert.deepEqual(titles(file.read()), ['Swapped'])
}))

test('with a rest the pictures are not looked at each time, layout.json is', () => inDir(({ dir, write }) => {
  const f = createLayoutFile({ dir, rest: 60000 }); write('layout.json', one({ icon: 'i.svg' })); write('i.svg', SVG); const a = f.read().view.rev
  write('i.svg', SVG + ' '); assert.equal(f.read().view.rev, a); write('layout.json', one({ icon: 'i.svg', name: 'Store' })); assert.deepEqual(titles(f.read()), ['Store'])
}))
