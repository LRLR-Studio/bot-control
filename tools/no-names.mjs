#!/usr/bin/env node
// Nothing that points at a person or a computer may be in a folder that is published.
//   node no-names.mjs <folder> --words <file outside the folder>     (or NO_NAMES_WORDS=<file>)
//   node no-names.mjs <folder> --general-only
// This file holds general patterns only. The words that must not appear are private, so they stand in a file that is never
// published: one per line, # comments. A word is matched in any letter case; "cs:Word" is matched as written and as a whole
// word; "re:pattern" is a regular expression in any letter case; "allow:Text" is taken out of a line, in any letter case, before the words are
// looked for.
// Looked at: the files' text, their names, picture metadata, and, in a git folder, the same of every file any commit ever held (each
// content once; one that is still there as it was is not looked at again), and names, emails, messages and signatures of all commits and
// tags, also of those no branch leads to any more. A signature carries the signer's public key, which a code host
// shows with their account; `git config commit.gpgsign false` before the first commit. Exit 0: nothing found. 1: found. 2: it could not look.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'

const argv = process.argv.slice(2), stop = why => { console.error(why); process.exit(2) }
const general = argv.includes('--general-only'), w = argv.indexOf('--words')
const wordsFile = w >= 0 ? argv[w + 1] : process.env.NO_NAMES_WORDS
const folder = argv.find((a, i) => !a.startsWith('--') && (w < 0 || i !== w + 1))
if (!folder || !existsSync(folder)) stop('usage: node no-names.mjs <folder> --words <file> | --general-only')
const root = realpathSync(resolve(folder))

const words = [], allowed = []
if (!general) {
  if (!wordsFile || !existsSync(wordsFile)) stop('no list of private words: give --words <file>, or --general-only')
  if ((realpathSync(wordsFile) + '').startsWith(root + sep)) stop('the list of private words is inside the folder that is checked')
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const line of readFileSync(wordsFile, 'utf8').split('\n').map(s => s.trim())) {
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('allow:')) allowed.push(new RegExp(esc(line.slice(6)), 'gi'))
    else if (line.startsWith('cs:')) words.push({ text: line.slice(3), re: new RegExp('(?<![A-Za-z0-9])' + esc(line.slice(3)) + '(?![A-Za-z0-9])') })
    else if (line.startsWith('re:')) words.push({ text: line.slice(3), re: new RegExp(line.slice(3), 'i') })
    else words.push({ text: line, re: new RegExp(esc(line), 'i') })
  }
  if (!words.length) stop('the list of private words is empty')
}

// Each: a pattern, and what of its matches is plainly made up. Ids that Orca, git or a program gave out look random; made-up ones
// in the tests repeat a digit: 66666666-0000-4000-8000-000000000001, run_000000000001, 0123abc.
const plain = hex => /^(.)\1{3}/.test(hex) || /^0123abcd?$/.test(hex)
const PATTERNS = [
  ['email', /[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi, m => /@(users\.noreply\.github\.com|([\w-]+\.)*example(\.(com|org|net|invalid))?)$/i.test(m) || /^(git@github\.com|noreply@[\w.-]+)$/i.test(m) || /\.(png|jpg|svg|mjs|js)$/i.test(m)],
  ['home folder', /(?:\/Users|\/home)\/[A-Za-z0-9._-]+\//g, m => /\/(me|sam|x|you|name)\/$/i.test(m)],
  ['tailnet name', /[\w-]+(\.[\w-]+)*\.ts\.net\b/gi, m => /(^|\.)example(-[a-z]+)?\.ts\.net$/i.test(m)],
  ['tailnet address', /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/g, m => m.startsWith('100.64.0.')],
// The last group may be put on by code, so the first four are enough.
  ['uuid', /(?<![0-9a-z])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}(-[0-9a-f]{12})?(?![0-9a-z])/gi, m => /^(.)\1{7}-(.)\2{3}-[1-8](.)\3\3-[89ab](.)\4\4(-(.)\6{3}.*)?$/i.test(m)],
  ['id of Orca', /(?<![0-9a-z])(run|msg|ctx)_[0-9a-f]{4,}(?![0-9a-z_])/gi, m => plain(m.slice(4)) || /^[a-f]{4,7}$/i.test(m.slice(4))],
  ['commit', /(?<![\w#./+=-])(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}(?![\w/+=-])/g, m => plain(m) || /^\d+e\d+$/.test(m)]
]
let found = 0
const tell = (where, kind, what) => { found++; console.log(where + ': ' + kind + ': ' + what) }
function look(text, where) {
  text.split('\n').forEach((line, i) => {
    const at = where + (/^git (?!file )/.test(where) ? '' : ':' + (i + 1))
    for (const [kind, re, fine] of PATTERNS) for (const [m] of line.matchAll(re)) if (!fine(m)) tell(at, kind, m.slice(0, 80))
    const rest = allowed.reduce((s, re) => s.replace(re, ' '), line)
    for (const word of words) if (word.re.test(rest)) tell(at, 'private word', word.text)
  })
}

// Text a picture carries beside its pixels.
function metadata(b, ext, where) {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) {
    for (let at = 8; at + 8 <= b.length; at += 12 + b.readUInt32BE(at)) {
      const type = b.toString('latin1', at + 4, at + 8)
      if (['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(type)) tell(where, 'picture metadata', type)
    }
  } else if (/^\.jpe?g$/.test(ext)) {
    if (b.includes('Exif\0') || b.includes('http://ns.adobe.com/xap')) tell(where, 'picture metadata', 'Exif or XMP')
  } else if (ext === '.webp') {
    if (b.includes('EXIF') || b.includes('XMP ')) tell(where, 'picture metadata', 'EXIF or XMP')
  } else if (ext === '.svg' && /<metadata[\s>]|inkscape:|sodipodi:/.test(b.toString('utf8'))) tell(where, 'picture metadata', 'editor data in the SVG')
}

const SKIP = new Set(['.git', 'node_modules', '.orca'])
let files = 0
const here = new Set() // the contents that are there now, by git's own name for them
// Compressed pixels are noise that could hit a short word by chance: of a picture only its metadata is looked at.
function lookIn(b, name, where) {
  const ext = extname(name).toLowerCase()
  metadata(b, ext, where)
  if (!/^\.(png|jpe?g|webp|gif)$/.test(ext)) look(b.toString('utf8'), where)
  else look(b.toString('latin1').match(/[\x20-\x7e]{12,}/g)?.filter(t => /@|\/Users\/|\.ts\.net/.test(t)).join('\n') || '', where)
}
function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue
    const path = join(dir, name), where = relative(root, path), s = lstatSync(path)
    look(where, 'file name ' + where)
    if (s.isSymbolicLink()) { tell(where, 'link', 'a link is not published'); continue }
    if (s.isDirectory()) { walk(path); continue }
    const b = readFileSync(path)
    files++
    here.add(createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex'))
    lookIn(b, name, where)
  }
}
walk(root)

if (existsSync(join(root, '.git'))) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 }), old = new Map(), names = new Set()
  try {
    look(git('for-each-ref', '--format=%(refname:short)'), 'git refs')
    for (const [id, type] of git('cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)').split('\n').map(l => l.split(' '))) {
      if (type !== 'commit' && type !== 'tag') continue
      if (type === 'commit') for (const l of git('ls-tree', '-r', '-z', id).split('\0')) {
        const [, kind, blob, name] = /^\d+ (\w+) (\w+)\t([^]*)$/.exec(l) || []
        if (name && !names.has(name)) { names.add(name); if (!existsSync(join(root, name))) look(name, 'git file name ' + name) }
        if (kind === 'blob' && !here.has(blob) && !old.has(blob)) old.set(blob, [id.slice(0, 7), name])
      }
      const raw = git('cat-file', type, id), where = 'git ' + type + ' ' + id.slice(0, 7)
      if (/^gpgsig/m.test(raw) || /^-----BEGIN [A-Z ]*(SIGNATURE|MESSAGE)-----/m.test(raw)) tell(where, 'signature', 'it carries the signer\'s key')
      look(raw.replace(/^gpgsig.*\n( .*\n)*/gm, '').replace(/^-----BEGIN [^]*?-----END.*$/gm, '').replace(/^(tree|parent|object) .*\n/gm, ''), where)
    }
    // All at once: one program for every content, not one each.
    const all = old.size ? execFileSync('git', ['-C', root, 'cat-file', '--batch'], { input: [...old.keys()].join('\n') + '\n', maxBuffer: 1 << 30 }) : Buffer.alloc(0)
    for (let at = 0; at < all.length;) {
      const line = all.indexOf(10, at), [id, type, size] = all.toString('latin1', at, line).split(' '), from = line + 1
      if (type !== 'blob' || !old.has(id)) throw Error('a file of an old commit is missing')
      lookIn(all.subarray(from, from + Number(size)), old.get(id)[1], 'git file ' + old.get(id).join(' '))
      at = from + Number(size) + 1
    }
    files += old.size
  } catch (e) { stop('git could not be read: ' + e.message.split('\n')[0]) }
}
console.log(files + ' files, ' + words.length + ' private words, ' + found + ' found')
process.exit(found ? 1 : 0)
