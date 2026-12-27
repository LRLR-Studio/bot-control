// Where remaining-usage.json may be written when the layout file names a place for it (paths.mjs remainingFileAt), in a home
// folder made up here.
import { assert, test } from 'orca/testing'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './layout.js'
const { remainingFileAt }: any = await import('./paths.mjs')
const { writeRemainingUsage }: any = await import('./usage.mjs')
const INSIDE = { file: '', problem: 'must be a .json file inside your home folder' }

const inHome = (f: (home: string, outside: string) => void) => () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'bc-remaining-'))), home = join(top, 'home'), outside = join(top, 'outside')
  mkdirSync(home); mkdirSync(outside); try { f(home, outside) } finally { rmSync(top, { recursive: true, force: true }) }
}

test('a .json inside the home folder is the place, written with ~ or in full, also in a folder that is not there yet', inHome(home => {
  for (const said of ['~/.config/other-tool/remaining-usage.json', join(home, '.config/other-tool/remaining-usage.json')]) assert.deepEqual(remainingFileAt(said, home), { file: join(home, '.config/other-tool/remaining-usage.json'), problem: '' }, said)
  const { file } = remainingFileAt('~/a b/c/left.json', home); writeRemainingUsage({ version: 1, sources: {} }, file)
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'a b/c/left.json'), 'utf8')), { version: 1, sources: {} })
  assert.deepEqual(remainingFileAt('~/a b/c/left.json', home), { file, problem: '' }, 'and again over its own')
}))

test('outside the home folder, "..", or another kind of file: no place', inHome((home, outside) => {
  for (const said of [join(outside, 'x.json'), home + 'x/x.json', '~/../outside/x.json', home + '/../outside/x.json', '~/a/../x.json', '~/./x.json', '~//x.json', '~/x.txt', '~/x.json/', '~/.json', '~/a/.json', '~', '~sam/x.json', 'x.json', '', '~/a\n.json', '~/a\0.json']) assert.deepEqual(remainingFileAt(said, home), INSIDE, JSON.stringify(said))
}))

test('a link that leads out of the home folder is not followed; one that stays inside is', inHome((home, outside) => {
  symlinkSync(outside, join(home, 'out')); writeFileSync(join(outside, 'x.json'), '{}'); symlinkSync(join(outside, 'x.json'), join(home, 'x.json'))
  for (const said of ['~/out/new.json', '~/out/deep/new.json', '~/out/x.json', '~/x.json']) assert.deepEqual(remainingFileAt(said, home), INSIDE, said)
  symlinkSync(join(outside, 'not-there.json'), join(home, 'lost.json')); assert.equal(remainingFileAt('~/lost.json', home).file, '')
  mkdirSync(join(home, 'real')); symlinkSync(join(home, 'real'), join(home, 'in')); assert.deepEqual(remainingFileAt('~/in/x.json', home), { file: join(home, 'real/x.json'), problem: '' })
  writeFileSync(join(home, 'real/notes.txt'), ''); symlinkSync(join(home, 'real/notes.txt'), join(home, 'notes.json')); assert.deepEqual(remainingFileAt('~/notes.json', home), INSIDE, 'a link to another kind of file')
  assert.ok(!existsSync(join(outside, 'new.json')))
}))

test('a file that holds something else is left alone; an empty one and an empty object are there to be filled', inHome(home => {
  const at = (text: string) => { writeFileSync(join(home, 'x.json'), text); return remainingFileAt('~/x.json', home) }
  for (const text of ['', '\n', '{}', '{ "version": 1, "sources": {} }']) assert.equal(at(text).problem, '', text)
  for (const text of ['{"name":"shop"}', '[]', '{"version":1}', 'not json', 'null', ' '.repeat(1 << 20) + '{}']) assert.deepEqual(at(text), { file: '', problem: 'already holds something else, so it is left alone' }, text.slice(0, 20))
  mkdirSync(join(home, 'dir.json')); assert.equal(remainingFileAt('~/dir.json', home).problem, 'is not a plain file')
  assert.equal(remainingFileAt('~/x.json/y.json', home).file, '')
}))

test('the layout file takes "auto", true, false and a .json path; anything else counts as no and is told', () => {
  const read = (remainingFile: any) => { const l = (globalThis as any).BotLayout.read({ v: 1, usage: { remainingFile } }); return [l.usage.remainingFile, l.odd] }
  for (const v of ['auto', true, false, '~/.config/x/remaining-usage.json', '/a/b.json']) assert.deepEqual(read(v), [v, []])
  for (const v of ['', 'x.json', '~/x.txt', 'Auto', 1, null, [], '~/' + 'a'.repeat(1000) + '.json']) assert.deepEqual(read(v), [false, ['usage.remainingFile']], JSON.stringify(v).slice(0, 30))
})
