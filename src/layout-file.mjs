// Reads the layout file (paths.mjs LAYOUT_DIR/layout.json) and what it names: the seats file and the pictures. Whose bots
// are whose is decided in layout.js; here is only what may be opened. It only reads (layout-write.mjs writes), and nothing is parsed again until a file changed
// (time, size or inode). Only plain files in that one folder: no path, no link, no other kind, nothing large.
// What cannot be read or understood leaves the last good content in place and is told in `problem`, a line for each thing.
// That content (the text of the two files) is kept in the plugin's storage too, so a new worker has it.
// Provides to worker.mjs: createLayoutFile({ dir, storage }) -> { start(), read() -> { layout, view, art, problem }, keep(), fits(snapshot) }.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import './layout.js'
const { EMPTY, read: check, cleanSeats, view } = globalThis.BotLayout
export const LAYOUT_NAME = 'layout.json'
export const TEXT_MAX = 262144, PICTURE_MAX = 131072, ART_MAX = 184320, KEPT_KEY = 'lastLayout', LINES_MAX = 6
const VALUE_MAX = 262144 // Orca stores no larger value
const NAME = /^[A-Za-z0-9_][A-Za-z0-9 ._-]{0,99}$/
// A picture's kind goes by its first bytes; the name's ending must agree.
export const KINDS = [
  ['image/png', /\.png$/i, b => b.length > 24 && b.readUInt32BE(0) === 0x89504e47],
  ['image/jpeg', /\.jpe?g$/i, b => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', /\.webp$/i, b => b.length > 16 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  ['image/svg+xml', /\.svg$/i, b => /<svg[\s>]/.test(b.toString('utf8', 0, 4096))]
]
// A page draws an SVG as a picture only when it says what it is and is whole ('&': a name for the address, as some programs write).
// The <svg …> tags, each looked at once however many are never closed.
const svgTags = s => s.match(/<svg\s[^>]*>?/g) || []
function svgFault(b) {
  const s = b.toString('utf8'), tags = svgTags(s)
  return !tags.some(t => /\bxmlns\s*=\s*["'](http:\/\/www\.w3\.org\/2000\/svg["']|&)/.test(t)) ? 'has no xmlns="http://www.w3.org/2000/svg", so it cannot be drawn' : !/<\/svg\s*>/.test(s) && !tags.some(t => t.endsWith('/>')) ? 'is cut off' : ''
}
// Width by height, so a logo has its room before it is drawn. 0: not told.
function ratioOf(type, b) {
  if (type === 'image/png') return b.readUInt32BE(16) / b.readUInt32BE(20) || 0
  const box = type === 'image/svg+xml' && svgTags(b.toString('utf8', 0, 8192)).map(t => /\sviewBox=["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(t)).find(Boolean), r = box ? box[1] / box[2] : 0
  return Number.isFinite(r) && r > .05 && r < 40 ? r : 0
}

// The bytes of a plain file in the folder, or an error with words for the screen. seen(stat): how the opened file is.
export function openPlain(dir, name, max, seen = () => {}) {
  if (!NAME.test(name)) throw Error('is not a plain file name')
  const path = join(dir, name)
  let fd
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) }
  catch (e) { throw Object.assign(Error(e.code === 'ENOENT' ? 'is missing' : e.code === 'ELOOP' ? 'is a link' : 'cannot be opened'), { code: e.code }) }
  try {
    const s = fstatSync(fd); seen(s)
    if (!s.isFile() || realpathSync(path) !== join(realpathSync(dir), name)) throw Error('is not a plain file')
    if (s.size > max) throw Error('is larger than ' + Math.round(max / 1024) + ' KB')
    const b = readFileSync(fd); if (b.length > max) throw Error('is larger than ' + Math.round(max / 1024) + ' KB')
    return b
  } finally { closeSync(fd) }
}
// The content of the layout file's text, or null when it is none.
export function parseLayout(b) { let v = null; try { v = JSON.parse(b.toString('utf8').replace(/^\uFEFF/, '')) } catch {} return v && typeof v === 'object' && !Array.isArray(v) ? v : null }

// rest: how long, in ms, the seats file and the pictures are not looked at again; layout.json itself is looked at every time.
export function createLayoutFile({ dir, storage = null, rest = 0 }) {
  const none = { layout: EMPTY, view: view(EMPTY), art: {}, problem: '', unread: false }
  // good: the last content that could be read, { text, from: the seats file's name, seats: its text }; big: the one too large to store.
  // stored: what the storage holds, a good one or { usage }; null: nothing; undefined: nobody can tell, because Orca's storage gives
  // null and no keys when its file cannot be read.
  let now = none, seen = null, good = null, big = null, stored, keeping = false
  // usage of the last file that could be read, also when that file is gone (remaining-usage.json goes on with it).
  // said: the same as it is written there.
  let usage = null, said = null, gone = false
  let looked = 0
  // seen: every file looked at, and how it was just before it was read.
  const mark = name => { try { const s = lstatSync(join(dir, name)); return [s.mtimeMs, s.size, s.ino, s.mode].join() } catch (e) { return e.code || 'error' } }
  const open = (name, max) => openPlain(dir, name, max)
  function load() {
    let raw, parsed, fault = ''; gone = false
    seen = new Map([[LAYOUT_NAME, mark(LAYOUT_NAME)]])
    const parse = b => { const v = parseLayout(b); if (!v) throw Error('is not valid JSON'); return v }
    try { raw = open(LAYOUT_NAME, TEXT_MAX); parsed = parse(raw) }
    catch (e) {
      if (e.code === 'ENOENT') { good = null; gone = true; return none }
      fault = LAYOUT_NAME + ' ' + e.message
      if (!good) return { ...none, issues:[{key:'layoutEmpty'}], problem: fault + ': until it is put right, all bots stand together', unread: true }
      fault += ': the last one read stays'; raw = Buffer.from(good.text); parsed = parse(raw)
    }
    const layout = check(parsed); usage = layout.usage; said = parsed.usage ?? null
    const hash = createHash('sha1').update(raw), art = {}, ratios = {}, bad = fault ? [fault] : []
    let total = 0, seats = null, seatsText = ''
    const use = (name, max, f) => { if (!name) return; if (NAME.test(name)) seen.set(name, mark(name)); try { const b = open(name, max); f(b); hash.update(b) } catch (e) { bad.push(name.replace(/[\p{Cc}]/gu, ' ') + ' ' + e.message) } }
    const picture = (key, name) => use(name, PICTURE_MAX, b => {
      const kind = KINDS.find(([, end, is]) => end.test(name) && is(b)); if (!kind) throw Error('is not a PNG, JPEG, WebP or SVG picture')
      const wrong = kind[0] === 'image/svg+xml' && svgFault(b); if (wrong) throw Error(wrong)
      if (total + b.length > ART_MAX) throw Error('is left out: all pictures together may be ' + ART_MAX / 1024 + ' KB')
      total += b.length; art[key] = { type: kind[0], data: b.toString('base64') }; ratios[key] = ratioOf(kind[0], b)
    })
    use(layout.seats, TEXT_MAX, b => { let s = null; try { s = cleanSeats(JSON.parse(b.toString('utf8'))) } catch {} if (!s) throw Error('is not a seats file'); seats = s; seatsText = b.toString('utf8') })
    if (layout.seats && !seats && good?.from === layout.seats) { seatsText = good.seats; seats = cleanSeats(JSON.parse(seatsText)); hash.update(seatsText); bad[bad.length - 1] += ': the last one read stays' }
    picture('owner', layout.owner.photo); picture('shared', layout.shared.icon)
    for (const p of layout.projects) { picture('icon-' + p.id, p.icon); if (p.logo) picture('logo-' + p.id, p.logo.file) }
    for (const [k, m] of Object.entries(layout.marks)) picture('mark-' + k, m.file)
    const kept = { text: raw.toString('utf8'), from: seats ? layout.seats : '', seats: seatsText }
    if (JSON.stringify(kept) !== JSON.stringify(good)) good = kept
    if (layout.more) bad.push('only the first 4 projects are shown; the bots of ' + (layout.more === 1 ? '1 more project' : layout.more + ' more projects') + ' stand without one')
    bad.push(...layout.skipped)
    if (layout.odd.length) bad.push(layout.odd.join(', ') + (layout.odd.length > 1 ? ' are' : ' is') + ' not understood and counts as no')
    const lines = bad.map((t, i) => fault && !i ? t : LAYOUT_NAME + ': ' + t), problem = [...lines.slice(0, LINES_MAX), ...lines.length > LINES_MAX ? [LAYOUT_NAME + ': ' + (lines.length - LINES_MAX) + ' more like these'] : []].join('\n')
    const issues = []
    if (fault) issues.push({key:'layoutSaved'})
    const assets = bad.length - Number(!!fault) - Number(!!layout.more) - layout.skipped.length - Number(!!layout.odd.length)
    if (assets) issues.push({key:'assets',n:assets})
    if (layout.more) issues.push({key:'projects',n:layout.more})
    if (layout.skipped.length) issues.push({key:'skipped',n:layout.skipped.length})
    if (layout.odd.length) issues.push({key:'odd',fields:layout.odd.join(', ')})
    return { layout, issues, view: view(layout, { rev: hash.digest('hex').slice(0, 12), art: ratios, seats }), art, problem, unread: !!fault }
  }
  const size = v => Buffer.byteLength(JSON.stringify(v))
  async function look() {
    let v = null
    try { v = await storage?.get?.(KEPT_KEY) ?? null; if (v === null) { const keys = await storage.keys(); if (keys.length && !keys.includes(KEPT_KEY)) stored = null; return } } catch { return }
    stored = v
    try {
      const raw = typeof v.text === 'string' ? JSON.parse(v.text.replace(/^\uFEFF/, '')) : v
      if (!usage && raw.usage !== null) { usage = check({ usage: raw.usage }).usage; said = raw.usage ?? null }
      if (!good && !gone && [v.text, v.from, v.seats].every(t => typeof t === 'string') && raw && (!v.from || JSON.parse(v.seats))) { good = stored = { text: v.text, from: v.from, seats: v.seats }; seen = null }
    } catch {}
  }
  return {
    // What an earlier worker read last. Before the first read.
    start: look,
    // With every read: the storage holds the last good text, or, once the file was taken away on purpose or grew too large to be
    // stored, only what it said of usage, so that no older arrangement comes back. What could not be stored is tried again next time.
    async keep() {
      if (!storage || keeping || !good && !gone && stored !== undefined) return
      keeping = true
      try {
        if (stored === undefined) { await look(); if (stored === undefined && !good) return }
        if (!good && !gone) return
        if (good && good !== big && good !== stored && size(good) > VALUE_MAX) big = good
        const want = good && good !== big ? good : size({ usage: said }) > VALUE_MAX ? { usage: null } : { usage: said ?? null }
        if (want === stored || !want.text && (stored === null && !want.usage || JSON.stringify(want) === JSON.stringify(stored))) return
        await storage.set(KEPT_KEY, want); stored = want
      } catch {} finally { keeping = false }
    },
    // Whether the file is not there now, and what it last said of usage (null: never read).
    missing() { this.read(); return gone },
    lastUsage: () => usage,
    // The same as it was written there: a file the settings make goes on with it.
    saidOfUsage() { this.read(); return gone ? said : null },
    // Whether a snapshot was made with the file as it is now. One made while the file could not be read never replaces the saved map.
    fits(snap) { const r = this.read(); return !r.unread && snap?.layout?.rev === r.view.rev },
    // A picture was put there: the next read looks at all files, whatever rest says.
    lookAgain() { looked = 0 },
    // The current content. Looks at the files' times each call and reads them only when one moved.
    read() {
      const all = Date.now() - looked >= rest; if (all) looked = Date.now()
      if (!seen || [...seen].some(([f, m]) => (all || f === LAYOUT_NAME) && mark(f) !== m)) try { now = load() } catch { now = { ...now, issues:[{key:'layoutSaved'}], problem: LAYOUT_NAME + ' could not be read: the last one read stays', unread: true } }
      return now
    }
  }
}
