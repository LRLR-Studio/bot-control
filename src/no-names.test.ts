// tools/no-names.mjs: what is published with a git folder is every file any commit ever held, not only what is there now.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TOOL = fileURLToPath(new URL('../tools/no-names.mjs', import.meta.url))

test('a private word that is only in an old commit is found, once, with its commit and place; so is the name of a file that is gone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-names-')), repo = join(dir, 'repo'), words = join(dir, 'words.txt')
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  const look = () => { const r = spawnSync(process.execPath, [TOOL, repo, '--words', words], { encoding: 'utf8' }); return { code: r.status, lines: r.stdout.trim().split('\n') } }
  try {
    execFileSync('mkdir', [repo]); writeFileSync(words, 'Quagmire\nFlotsam\n'); git('init', '-q'); const put = (name: string, text: string) => writeFileSync(join(repo, name), text)
    put('a.txt', 'one\nby Quagmire\n'); put('b.txt', 'still here\n'); git('add', '.'); git('commit', '-qm', 'first'); const first = git('rev-parse', '--short=7', 'HEAD').trim()
    put('a.txt', 'one\nby nobody\n'); git('commit', '-qam', 'second'); git('commit', '-q', '--allow-empty', '-m', 'third')
    let r = look(); assert.deepEqual([r.code, r.lines], [1, [`git file ${first} a.txt:2: private word: Quagmire`, '3 files, 2 private words, 1 found']])
    git('mv', 'b.txt', 'flotsam.txt'); git('commit', '-qm', 'fourth'); git('mv', 'flotsam.txt', 'b.txt'); git('commit', '-qm', 'fifth')
    r = look(); assert.equal(r.lines.filter(l => l.includes('Flotsam')).length, 1); assert.match(r.lines.join('\n'), /git file name flotsam\.txt/)
    // The same files in a history of their own: nothing.
    rmSync(join(repo, '.git'), { recursive: true }); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'anew'); r = look(); assert.deepEqual([r.code, r.lines], [0, ['2 files, 2 private words, 0 found']])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
