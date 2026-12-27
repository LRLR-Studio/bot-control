// 0.16.0: what one full read asks the Orca CLI for. Every command is a process of its own, and most of its answer is what the
// last read already had, so an answer is kept and asked again only when it can be different: the marks of changes.mjs say
// which bot's items, which workers and which mail moved. With no marks (another Orca version, no SQLite), everything is read.
// Marks come from tables Orca never promised, so each answer is also read again by itself: a bot's items and the worker and
// mail lists every WHOLE_MS (a few bots a read, so the cost is spread), chats every CHATS_WHOLE_MS (CHATS_MS when the files do not tell of a closed one), and all of it when the
// person presses reload. A mark is always taken before the answer it is kept with: a change in between is seen next time.
// Provides to worker.mjs: createReads. It knows commands and rows, nothing about bots' states or the panel.
import { timestamp } from './words.mjs'

export const WHOLE_MS = 600000, WHOLE_BOTS = 4, CHATS_MS = 300000, CHATS_WHOLE_MS = 900000, MOST_MS = 3600000, MOST_AGAIN_MS = 300000
const LIVE = ['starting', 'ready', 'stopping']
const PAGE = 100

export async function pages(kind, getPage) {
  const rows = [], seen = new Set()
  let cursor
  do {
    const page = await getPage(cursor ? ['--cursor', cursor] : [])
    rows.push(...page[kind])
    cursor = nextOf(page)
    if (cursor && (seen.has(cursor) || !/^[\w][\w:./+=-]{0,1023}$/.test(cursor))) throw Error('Invalid cursor')
    seen.add(cursor)
  } while (cursor)
  return rows
}
const nextOf = page => page.page?.nextCursor ?? page.nextCursor

// saved(bot): the items an earlier worker had of a bot, or null; for a bot this one has not read yet.
// changes: () -> createChanges() or null. inbox: worker.mjs readInbox. at(message): its time.
export function createReads({ clock = Date.now, changes = () => null, inbox, at, saved = async () => null, log = () => {} }) {
  const items = new Map(), chats = new Map()
  // What could not be read, until it is: bot -> Set('items', 'chats'). Such a bot keeps its last answer, and is asked for again at every read.
  const failed = new Map(), fails = (bot, what) => !!failed.get(bot)?.has(what)
  function mended(bot, what) { const f = failed.get(bot); if (f?.delete(what) && !f.size) failed.delete(bot) }
  const attempt = async (bot, what, load) => {
    try { const v = await load(); mended(bot, what); return { v } } catch (err) {
      if (signal?.aborted) throw err
      if (!fails(bot, what)) log(bot, what, err)
      failed.set(bot, (failed.get(bot) || new Set()).add(what)); return null
    }
  }
  // What the live files said of an item since its bot's list was last asked for: bot -> uid -> {row, raw, n}. row: in the command's words, without
  // what only the command knows; raw: as the live source gave it; n counts. It is laid over the list, so neither a list that fails nor one asked for before the news takes it back.
  const told = new Map(); let count = 0
  function tell(bot, row, raw) { if (!told.has(bot)) told.set(bot, new Map()); told.get(bot).set(row.uid, { row, raw, n: ++count }) }
  function withTold(bot, rows) {
    const m = told.get(bot); if (!m?.size) return rows
    const known = new Set(rows.map(r => r.uid)), older = (a, b) => timestamp(a.updatedAt) < timestamp(b.updatedAt)
    return [...[...m.values()].filter(t => !known.has(t.row.uid)).map(t => t.row), ...rows.map(r => { const t = m.get(r.uid)?.row; return t && !older(t, r) ? { ...r, ...t, unsure: false } : r })]
  }
  let most = { at: 0 } // rows: how many messages one command could bring; asked anew after MOST_MS, or after MOST_AGAIN_MS if it failed for another reason than its size
  let signal = null, turn, workers = null, mail = null, now = 0, marks = null, chatMarks, all = true, due = new Set(), autos = null, want = null, asked = null

  // One read starts. force: ask for everything. only: a quick read, {workers, chats} (dispatch ids, workspace ids); what is not in it
  // or has not moved is kept as it was. false: it cannot be one. stop: the read's signal; ended by it, nothing counts as unreadable.
  function begin(force = false, only = null, stop = null) {
    if (force) most = { at: 0 }
    want = only; signal = stop; now = clock(); marks = changes()?.work() ?? null; chatMarks = undefined; asked = { workers: new Set(only?.workers), items: marks ? [...marks.bots.keys()] : [], chats: new Set(only?.chats), bots: !!only?.bots }
    // Orca's files are not the ones these answers were judged by: none of them counts, and a quick read cannot be one.
    const at = changes()?.turn?.()
    if (at !== turn) { turn = at; for (const i of items.values()) i.mark = null; for (const c of chats.values()) { c.mark = null; c.seen = -Infinity }; workers = mail = null }
    all = force || !marks
    due = new Set([...items].filter(([, i]) => now - i.at >= WHOLE_MS).sort((a, b) => a[1].at - b[1].at).slice(0, WHOLE_BOTS).map(([bot]) => bot))
    if (!want) return true
    due = new Set()
    return !all && !!workers?.marks && !!mail
  }
  // The bots whose items moved since the read began.
  function behind() {
    const next = marks && changes()?.work()
    return new Set(next ? [...new Set([...marks.bots.keys(), ...next.bots.keys()])].filter(id => marks.bots.get(id) !== next.bots.get(id)) : [])
  }
  // A bot's items. id: the bot's own id in Orca (the marks go by it). load() -> every item. If that fails: the last ones, else those of the
  // saved map, and what the live files said since; null: there are none.
  async function botItems(bot, id, load) {
    const had = items.get(bot), mark = marks?.bots.get(id) ?? ''
    if (!all && had && had.mark === mark && !due.has(bot)) { mended(bot, 'items'); return withTold(bot, had.rows) }
    // The list of automations known before the read: one that moves while this is asked for is seen in the next list.
    const was = autos, before = count, got = await attempt(bot, 'items', load)
    if (!got) { const rows = had?.rows ?? await saved(bot); return rows || told.get(bot)?.size ? withTold(bot, rows || []) : null }
    const rows = got.v
    items.set(bot, { rows, mark, at: now, autos: was })
    for (const [uid, t] of told.get(bot) || []) if (t.n <= before) told.get(bot).delete(uid)
    return withTold(bot, rows)
  }
  // When an item's automation runs next is kept with the automation, not with the item. One list of them all says which moved.
  const autoRefs = rows => rows.flatMap(i => ['done', 'canceled'].includes(i.status) ? [] : (i.links || []).filter(l => l.kind === 'automation').map(l => l.ref))
  async function automations(read) {
    if (want) return // kept: what moved is still different at the next full read
    if (!marks || !all && ![...items.values()].some(i => autoRefs(i.rows).length)) { autos = null; return }
    try { autos = new Map((await read(['automations', 'list'])).automations.map(a => [a.id, a.enabled + '|' + a.nextRunAt])) } catch { autos = null }
  }
  // After automations(): the bots whose items were read before one of theirs moved. Their kept rows count no longer.
  function movedAutomations() {
    if (!autos || want) return []
    const out = []
    for (const [bot, i] of items) {
      i.autos ||= i.at === now ? autos : new Map() // read when no list was taken: once more
      if (autoRefs(i.rows).some(id => i.autos.get(id) !== autos.get(id))) { i.mark = null; out.push(bot) }
    }
    return out
  }
  // Every worker Orca lists, newest first. Orca knows only now whether a live one still runs and what it waits for, so those are
  // asked for each time, as far down the list as they go; a settled one is kept until its row changes.
  async function workerList(read) {
    const list = (...more) => read(['orchestration', 'worker-list', '--full', ...more])
    const whole = async () => {
      const rows = await pages('workers', tail => list('--limit', String(PAGE), ...tail))
      workers = { rows, at: now, marks: marks?.dispatches }; for (const w of rows) asked.workers.add(w.dispatchId)
      return rows
    }
    if (want && !want.workers.size) return workers.rows
    if (all || !workers?.marks || !want && now - workers.at >= WHOLE_MS) return whole()
    const live = w => !want && LIVE.includes(w.workerState) || want?.workers.has(w.dispatchId), need = new Set([...want?.workers || []].filter(id => marks.dispatches.has(id))), fresh = new Map()
    let deep = 0
    workers.rows.forEach((w, i) => { if (live(w)) { need.add(w.dispatchId); deep = i } })
    for (const [id, d] of marks.dispatches) if (workers.marks.get(id)?.mark !== d.mark) need.add(id)
    const take = page => { for (const w of page.workers) { fresh.set(w.dispatchId, w); need.delete(w.dispatchId) } return page }
    if (need.size) {
      let page = take(await list('--limit', String(Math.min(PAGE, Math.ceil((deep + 15) / 20) * 20))))
      // A worker that has run for long is far down: the running ones have a list of their own.
      if (need.size && nextOf(page)) take(await list('--limit', String(PAGE), '--terminal-state', 'active'))
      for (let n = 0; need.size && nextOf(page) && n < 200; n++) page = take(await list('--limit', String(PAGE), '--cursor', nextOf(page)))
      if (need.size) return whole()
    }
    for (const id of fresh.keys()) asked.workers.add(id)
    // In Orca's order: the new ones first, then the known ones where they were, without those Orca deleted.
    const known = new Set(workers.rows.map(w => w.dispatchId)), gone = id => workers.marks.has(id) && !marks.dispatches.has(id)
    const rows = [...[...fresh.values()].filter(w => !known.has(w.dispatchId)), ...workers.rows.map(w => fresh.get(w.dispatchId) || w)].filter(w => !gone(w.dispatchId))
    workers = { rows, at: workers.at, marks: marks.dispatches }
    return rows
  }
  // The mail window, as readInbox gives it. Only the messages after the newest known one are asked for.
  async function mailbox(read, first) {
    if (want) return mail.r
    const seen = changes()?.mail() ?? null
    const whole = async () => {
      if (now - most.at >= (most.slow ? MOST_AGAIN_MS : MOST_MS) || now < most.at) most = { at: now }
      const r = await inbox(read, now, first, { most: most.rows, stopped: () => !!signal?.aborted })
      if (r.most !== most.rows) most = { rows: r.most, at: now, slow: r.failed === 'else' }
      mail = { r, seen, at: now, span: now - r.from }
      return r
    }
    if (all || seen === null || !mail || mail.seen === null || seen < mail.seen || now - mail.at >= (most.slow ? MOST_AGAIN_MS : WHOLE_MS)) return whole()
    const t0 = clock(), from = now - mail.span, limit = mail.r.limit
    let rows = mail.r.messages, reads = 0
    if (seen > mail.seen) {
      const ask = (changes()?.mailSince(mail.seen) ?? PAGE) + 10
      if (ask >= limit) return whole()
      const got = (await read(['orchestration', 'inbox', '--full', '--limit', String(ask)]))?.messages || [], ids = new Set(got.map(m => m.id))
      reads = 1
      // None known before among them: some in between may be missing. Too many inside the window: it needs a larger limit.
      if (got.length >= ask && !rows.some(m => ids.has(m.id))) return whole()
      rows = [...got, ...rows.filter(m => !ids.has(m.id))]
      if (rows.length > limit && at(rows[limit]) > from) return whole()
      rows = rows.slice(0, limit)
    }
    const oldest = rows.reduce((o, m) => { const t = at(m); return t && (!o || t < o) ? t : o }, 0) || null
    const r = { ...mail.r, messages: rows, reads, oldest, from, cut: rows.length >= limit && oldest > from, ms: clock() - t0 }
    mail = { ...mail, r, seen }
    return r
  }
  // A bot's chats: kept for CHATS_MS, then for as long as the chats in its workspace stay the same. place: that workspace's
  // id. fresh: something names a chat the kept list does not have. If they cannot be read: the last ones, or null.
  async function botChats(bot, place, load, fresh = false) {
    const had = chats.get(bot)
    if (want) { if (had && !fresh && !want.chats.has(place)) return had.value; fresh = true }
    if (fails(bot, 'chats')) fresh = true
    if (had && !fresh && now - had.seen < CHATS_MS) return had.value
    if (chatMarks === undefined) chatMarks = changes()?.chats() ?? null
    const mark = (place && chatMarks?.get(place)) || null
    if (had && !fresh && mark && had.mark === mark && now - had.at < (changes()?.tellsClosed?.() ? CHATS_WHOLE_MS : CHATS_MS)) { had.seen = now; return had.value }
    const got = await attempt(bot, 'chats', load)
    if (!got) return had?.value ?? null
    const value = got.v
    asked.chats.add(place || bot) // a new bot's workspace is known only after this read (worker.mjs)
    chats.set(bot, { value, mark, at: now, seen: now })
    return value
  }
  // asked(): what this read asked for, or knows to be as it was (every bot's items: their marks tell).
  return { begin, behind, asked: () => asked, fails, tell, botItems,
    // Not read by this worker yet, whatever is shown of it.
    never: (bot, what) => fails(bot, what) && !(what === 'items' ? items : chats).has(bot),
    // told(): how much was told so far. toldSince(n): what was told after that and no list has answered since.
    told: () => count, toldSince: n => [...told.values()].flatMap(m => [...m.values()].filter(t => t.n > n).map(t => t.raw)),
    automations, movedAutomations, workerList, mailbox, botChats,
    // Bots that are gone.
    keep(bots) { for (const m of [items, chats, failed, told]) for (const b of [...m.keys()]) if (!bots.has(b)) m.delete(b) },
    // When a worker started and ended and which one it follows, without a worker-show each. null: ask Orca.
    dispatch: id => marks?.dispatches.get(id) || null }
}
