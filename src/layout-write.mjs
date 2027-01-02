// Writes the layout file, its pictures and a copy of what a person wrote by hand: the only file that writes there, for the settings of the panel.
// What a change does to the content is layout-edit.mjs; here is how it gets into the folder without losing anything. One change after
// another, each on the text it was made on: another text by then, and nothing is written ("changed").
//   layout.json          written beside itself first (a random name), then put in its place at once. It keeps its mode; a new one is 0600 in a folder 0700.
//   layout.by-hand.json  the last layout.json that was not written here.
//   screen-<12 hex>.webp (.png, .jpg)  the pictures, named by their content. Never deleted.
//   <one of these>.<12 hex>.tmp  not yet in its place; one that a stopped worker left goes with a write an hour later.
// Undo knows the last STEPS changes, only here in memory, and only while the file is exactly what was written last.
// Provides to layout-side.mjs: createLayoutWriter({ dir, storage, file, about }) -> { change(rev, change), picture(rev, given), undo(rev), look() }.
import { accessSync } from 'node:fs'
import { access, chmod, constants, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { ART_MAX, KINDS, LAYOUT_NAME, openPlain, parseLayout, TEXT_MAX } from './layout-file.mjs'
import { putChoices } from './layout-prefs.mjs'
import { edit } from './layout-edit.mjs'
export const BY_HAND = 'layout.by-hand.json', WROTE_KEY = 'layoutWrote', STEPS = 20, ONE_PICTURE_MAX = 24576
const TRIES = 3
// What place() names a file until it is in its place, and how old one has to be before nobody can still be writing it.
const HALF = /^(?:layout\.json|layout\.by-hand\.json|screen-[0-9a-f]{12}\.(?:png|jpg|webp))\.[0-9a-f]{12}\.tmp$/, HALF_MS = 3600000
const sha = b => createHash('sha1').update(b).digest('hex')
const WHY = { EACCES: 'locked', EPERM: 'locked', EROFS: 'locked', ENOSPC: 'full', EDQUOT: 'full', ELOOP: 'link' }
class No extends Error { constructor(why, at = '') { super(why); this.why = why; this.at = at } }
const words = t => t[0].toUpperCase() + t.slice(1)

// file: the reader (layout-file.mjs); about(): { bots, seated } for layout-edit.mjs, or null while the bots are not known.
export function createLayoutWriter({ dir, storage = null, file, about, deps = {} }) {
  const { put = rename } = deps, steps = [] // steps: { before: the bytes, after: the hash of what was written then, said, hand: was `before` a person's }
  let turn = Promise.resolve(), wrote = [] // wrote: hashes of texts written here, the newest first
  const inTurn = f => { const p = turn.then(f); turn = p.catch(() => {}); return p }
  // The file as it is now: { text: null without one, raw, rev, stat }.
  function now() {
    let stat = null, b
    try { b = openPlain(dir, LAYOUT_NAME, TEXT_MAX, s => { stat = s }) } catch (e) { if (e.code === 'ENOENT') return { text: null, raw: null, rev: '', stat: null }; throw new No(e.code === 'ELOOP' ? 'link' : e.code === 'EACCES' || e.code === 'EPERM' ? 'locked' : 'closed') }
    const raw = parseLayout(b); if (!raw) throw new No('broken')
    return { text: b.toString('utf8'), bytes: b, raw, rev: sha(b), stat }
  }
  const same = async stat => { let s = null; try { s = await lstat(join(dir, LAYOUT_NAME)) } catch (e) { if (e.code !== 'ENOENT') throw e } return stat ? !!s && s.mtimeMs === stat.mtimeMs && s.size === stat.size && s.ino === stat.ino : !s }
  // A new file with this content under a name nobody has; put in place of `name` once `still` says yes.
  async function place(name, content, mode, still = null) {
    const tmp = join(dir, name + '.' + randomBytes(6).toString('hex') + '.tmp'), h = await open(tmp, 'wx', mode)
    try {
      try { await h.writeFile(content); await h.sync() } finally { await h.close() }
      await chmod(tmp, mode); if (still && !await still()) { await unlink(tmp); return false }
      await put(tmp, join(dir, name)); return true
    } catch (e) { await unlink(tmp).catch(() => {}); throw e }
  }
  // Whatever goes wrong here, the change itself is stored already.
  async function sweep() {
    try { for (const n of await readdir(dir)) if (HALF.test(n)) { const s = await lstat(join(dir, n)); if (s.isFile() && Date.now() - s.mtimeMs > HALF_MS) await unlink(join(dir, n)) } } catch {}
  }
  const there = async name => { try { await lstat(join(dir, name)); return true } catch { return false } }
  // What a person wrote is kept beside it before it is replaced: true then. When storage cannot tell whose text it is, a copy that is there stays.
  async function keepByHand(is) {
    if (is.text === null || wrote.includes(is.rev)) return false
    let kept = null; try { kept = await storage?.get?.(WROTE_KEY) } catch {}
    if (Array.isArray(kept) && kept.includes(is.rev)) return false
    if (!Array.isArray(kept) && await there(BY_HAND)) return false
    await place(BY_HAND, is.bytes, 0o600); return true
  }
  // Both the text there is now, if it is from here, and the next one are remembered before it is written: whatever then happens, neither is taken for a person's.
  // hand: the next one is a person's own, given back by Undo.
  async function remember(is, next, hand) {
    let kept = []; try { const k = await storage?.get?.(WROTE_KEY); if (Array.isArray(k)) kept = k } catch {}
    const mine = is.rev && (wrote.includes(is.rev) || kept.includes(is.rev)); wrote = [...hand ? [] : [next], ...mine ? [is.rev] : []]
    try { await storage?.set?.(WROTE_KEY, wrote) } catch {}
  }
  // make(is) -> { text, done, first, hand } from the file as it is; first(): what has to be in the folder before, also when the text stays the same.
  async function write(rev, make) {
    for (let n = 0; n < TRIES; n++) {
      const is = now(); if (is.rev !== rev) throw new No('changed')
      const next = await make(is); if (next.text === is.text) { if (next.first) { await next.first(); file.lookAgain() } return is.rev }
      const b = Buffer.from(next.text); if (b.length > TEXT_MAX) throw new No('large')
      if (is.stat) await access(join(dir, LAYOUT_NAME), constants.W_OK); else await mkdir(dir, { recursive: true, mode: 0o700 })
      await next.first?.(); const hand = await keepByHand(is); await remember(is, sha(b), next.hand)
      if (await place(LAYOUT_NAME, b, is.stat ? is.stat.mode & 0o777 : 0o600, () => same(is.stat))) { next.done(is, sha(b), hand); await sweep(); return sha(b) }
    }
    throw new No('changed')
  }
  const textOf = (raw, was) => JSON.stringify(raw, null, 2) + (was === null || was.endsWith('\n') ? '\n' : '')
  const answer = f => inTurn(async () => { try { await f(); return { ok: true } } catch (e) { if (e instanceof No) return { ok: false, why: e.why, ...(e.at ? { at: e.at } : {}) }; if (!WHY[e?.code]) console.warn('Settings not written: ' + String(e?.code || e?.message || e).slice(0, 120)); return { ok: false, why: WHY[e?.code] || 'failed' } } })
  const step = (said, before, op='settings') => (is, after, hand) => { steps.push({ before, after, said: words(said), op, hand }); if (steps.length > STEPS) steps.shift() }
  // A file that is not there begins with what the last one said of usage, or a place named for remaining-usage.json would be forgotten without a word.
  const begin = is => is.raw || { v: 1, ...(file.saidOfUsage() ? { usage: structuredClone(file.saidOfUsage()) } : {}) }
  const apply = (is, change, first) => {
    // Before Orca was read nobody knows the bots, and the answer could not show the change. What is read can be chosen all the same: its rows go by the form.
    const a = about() || (change?.op === 'read' || change?.op === 'plan' ? { bots: [], seated: [] } : null); if (!a) throw new No('reading')
    const from = begin(is), r = edit(from, change, a); if (r.why) throw new No(r.why, r.at)
    return { text: textOf(r.raw, is.text), done: step(r.said, is.bytes ?? textOf(from, null), change.op), first }
  }
  return {
    preferences: (rev, patch, migration=false) => answer(() => write(rev, is => {
      const raw = putChoices(begin(is),patch)
      if (!raw) throw new No('broken')
      return { text:textOf(raw,is.text), done:migration?()=>{}:step('settings',is.bytes ?? textOf(begin(is),null)) }
    })),
    change: (rev, change) => answer(() => { if (change?.op === 'picture') throw new No('failed'); return write(rev, is => apply(is, change)) }),
    preview: (rev, change) => {
      try {
        if (change?.op === 'picture') throw new No('failed')
        const is = now()
        if (is.rev !== rev) throw new No('changed')
        try {
          if (is.stat) accessSync(join(dir, LAYOUT_NAME), constants.W_OK)
          accessSync(dir, constants.W_OK)
        } catch (err) { if (is.stat || err.code !== 'ENOENT') throw new No('locked') }
        const next = apply(is, change)
        if (Buffer.byteLength(next.text) > TEXT_MAX) throw new No('large')
        return { ok: true }
      } catch (e) { if (e instanceof No) return { ok: false, why: e.why, ...(e.at ? { at: e.at } : {}) }; return { ok: false, why: WHY[e?.code] || 'failed' } }
    },
    // given: { key, data: base64 or null, style }. Only what a page can draw without running it: no SVG.
    picture: (rev, given) => answer(() => {
      const { key, data, style } = given || {}; if (typeof key !== 'string' || data !== null && typeof data !== 'string') throw new No('failed')
      if (data === null) return write(rev, is => apply(is, { op: 'picture', key, file: '', ...(style === undefined ? {} : { style }) }))
      if (data.length > ONE_PICTURE_MAX * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new No('type')
      const b = Buffer.from(data, 'base64'), kind = KINDS.find(([type, , is]) => type !== 'image/svg+xml' && is(b)); if (!kind || b.length > ONE_PICTURE_MAX) throw new No('type')
      const name = 'screen-' + sha(b).slice(0, 12) + { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[kind[0]]
      const others = Object.entries(file.read().art).reduce((n, [k, a]) => n + (k === key ? 0 : Buffer.byteLength(a.data, 'base64')), 0); if (others + b.length > ART_MAX) throw new No('room')
      return write(rev, is => apply(is, { op: 'picture', key, file: name, ...(style === undefined ? {} : { style }) }, async () => { let is = null; try { is = openPlain(dir, name, ONE_PICTURE_MAX) } catch {} if (!is?.equals(b)) await place(name, b, 0o600) }))
    }),
    undo: rev => answer(() => {
      const s = steps.at(-1); if (!s && now().rev === rev) throw new No('noundo'); if (!s || s.after !== rev) throw new No('changed')
      return write(rev, () => ({ text: s.before, hand: s.hand, done: () => { steps.pop() } }))
    }),
    // For the form: { state: ready, none, or why nothing can be written, raw, rev, undo: what would be taken back, '' for nothing }.
    look() {
      try {
        const is = now(), s = steps.at(-1); if (s && s.after !== is.rev) steps.length = 0
        let state = is.text === null ? 'none' : 'ready'
        // Replacing the file also requires a writable directory for the temporary file.
        try {
          if (is.stat) accessSync(join(dir, LAYOUT_NAME), constants.W_OK)
          accessSync(dir, constants.W_OK)
        } catch (err) { if (is.stat || err.code !== 'ENOENT') state = 'locked' }
        return { state, raw: is.raw || {}, rev: is.rev, undo: steps.at(-1)?.said || '', undoOp: steps.at(-1)?.op || '' }
      } catch (e) { return { state: e instanceof No ? e.why : 'closed', raw: {}, rev: '', undo: '' } }
    }
  }
}
