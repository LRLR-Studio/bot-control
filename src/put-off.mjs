// The decisions put off in this Orca: the one place that reads, checks and stores them. Every window and the status bar go by this list.
// Kept: the item's id, a number made from its question, and times. Never the question, the title or an answer.
import './state.js'
export const PUT_OFF_KEY = 'putOff:v1'
const MAX = 200, LONGEST = 49 * 3600000 // until tomorrow at 09:00, on a day with 25 hours too
const num = v => Number.isFinite(v) && v > 0 ? v : 0
const isId = v => typeof v === 'string' && /^[^\s\p{Cc}]{1,200}$/u.test(v)
const isMark = v => typeof v === 'string' && /^[0-9a-z]{1,16}$/.test(v)
function read(v) {
  const m = new Map()
  for (const r of v?.v === 1 && Array.isArray(v.rows) ? v.rows.slice(-MAX) : [])
    if (Array.isArray(r) && isId(r[0]) && isMark(r[1]) && num(r[2])) m.set(r[0], { sig: r[1], until: r[2], asked: num(r[3]), changed: num(r[4]) })
  return m
}
const plain = m => [...m].map(([id, r]) => [id, r.sig, r.until, r.asked, r.changed])
// changed(list): after each change, for the other windows and the status bar.
export function createPutOff({ storage, changed = () => {}, clock = Date.now }) {
  let rows = new Map(), known = false, rev = 0, turn = Promise.resolve()
  // ok: false: the storage could not be read. Then nothing counts as put off.
  const list = () => ({ ok: known, rev, rows: plain(rows) })
  const step = f => { const r = turn.then(f); turn = r.catch(() => {}); return r }
  const tell = () => { rev = Math.max(clock(), rev + 1); try { changed(list()) } catch {} }
  async function load() {
    if (known) return true
    try { rows = read(await storage.get(PUT_OFF_KEY)); known = true } catch { return false }
    rev = clock()
    if (rows.size) tell()
    return true
  }
  return {
    // Reads the storage once; after a failure, again the next time somebody asks.
    list: () => step(async () => { await load(); return list() }),
    // {put: [id, mark, until, asked, changed]} or {drop: [[id, until?], ...]}. until: only if it is still that one.
    change: input => step(async () => {
      if (!await load()) return { ok: false, list: list() }
      const now = clock(), next = new Map(rows), p = input?.put
      if (p) {
        const [r] = read({ v: 1, rows: [p] })
        if (!r || r[1].until <= now || r[1].until > now + LONGEST) return { ok: false, list: list() }
        next.delete(r[0]); next.set(...r)
      }
      for (const d of Array.isArray(input?.drop) ? input.drop.slice(0, MAX) : []) if (Array.isArray(d) && next.has(d[0]) && (d[1] === undefined || next.get(d[0]).until === d[1])) next.delete(d[0])
      for (const [id, r] of next) if (r.until <= now) next.delete(id)
      while (next.size > MAX) next.delete(next.keys().next().value)
      if (JSON.stringify(plain(next)) === JSON.stringify(plain(rows))) return { ok: true, list: list() }
      try { await storage.set(PUT_OFF_KEY, { v: 1, rows: plain(next) }) } catch { return { ok: false, list: list() } }
      rows = next; tell()
      return { ok: true, list: list() }
    }),
    // Until when this very question is put off, or 0. q: {uid, bot, number, asked, changed}
    until(q) {
      const r = rows.get(q.uid) || rows.get(q.bot + '#' + q.number)
      return r && r.until > clock() && globalThis.BotState.stillPutOff(r, q) ? r.until : 0
    }
  }
}
