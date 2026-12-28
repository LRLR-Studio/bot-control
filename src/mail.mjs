// What Orca's messages say: who wrote to whom, which request a reply belongs to, what is still open, and a task's events.
// Pure: rows in, rows out. The full read and the live changes both go through here, so both say the same.
// Reads from: words.mjs. Provides to worker.mjs, items.mjs.
import { DAY, SHORT, text, timestamp } from './words.mjs'

// Cross-host Orca messages append " on <host>" to bot names ("Tugboat on Desktop") and handles
// ("orca_session_id:<id> on ..."). A name may hold " on " itself, so it is looked up whole first, then without its
// last " on ...", and so on: the longest name that is a bot's wins.
export function withoutHost(value) {
  const out = []
  for (let v = typeof value === 'string' ? value : '', i; v; v = i > 0 ? v.slice(0, i) : '') { out.push(v); i = v.lastIndexOf(' on ') }
  return out
}
export function cleanHandle(value) {
  if (typeof value !== 'string') return ''
  const i = value.indexOf(' on ')
  if (i > 0 && /^(?:orca_session_id:|run:|dispatch:|bot:)/.test(value)) return value.slice(0, i)
  return value
}
export const ownerOf = (owners, handle) => {
  if (!owners || typeof handle !== 'string' || !handle) return null
  for (const h of withoutHost(handle)) if (owners.has(h)) return owners.get(h)
  return null
}

// Who sent a message: the bot its handle belongs to, which Orca wrote; what the message says of itself (its payload, written by
// the sender) only when nobody known has that handle.
export const senderOf = (m, claimed, owners, resolve) => ownerOf(owners, m.from_handle) || resolve(claimed) || null

// Merge two copies of the same message id (e.g. seen on both of two paired computers), keeping
// whichever fields are populated.
export function mergeMessage(prev, next) {
  if (!prev) return next
  if (!next) return prev
  return {
    ...prev,
    ...next,
    body: next.body || prev.body || '',
    payload: next.payload || prev.payload || null,
    thread_id: next.thread_id || prev.thread_id || null,
    subject: next.subject || prev.subject || '',
    created_at: next.created_at || prev.created_at || ''
  }
}
export function mergeMessages(...lists) {
  const byId = new Map()
  for (const list of lists) {
    for (const m of Array.isArray(list) ? list : []) {
      if (!m || typeof m.id !== 'string' || !m.id) continue
      byId.set(m.id, mergeMessage(byId.get(m.id), m))
    }
  }
  return [...byId.values()].sort((a, b) =>
    (timestamp(b.created_at) - timestamp(a.created_at)) || ((b.sequence || 0) - (a.sequence || 0))
  )
}
// A message's payload. Each message is parsed once: a message is never changed in place (mergeMessage makes a new one), and
// one read asks for the same 5,000 payloads for every item.
const parsed = new WeakMap()
export function payload(m) {
  let p = parsed.get(m)
  if (!p) parsed.set(m, p = parsePayload(m))
  return p
}
function parsePayload(m) {
  try { const p = typeof m.payload === 'string' ? JSON.parse(m.payload) : m.payload; return p && typeof p === 'object' ? p : {} }
  catch { return {} }
}
// A wait note names a bot by any of its known names (live name + aliases).
const mentions = (note, bot, botNamesMap = null) => {
  const list = botNamesMap?.get?.(bot)
  if (Array.isArray(list) && list.length) return list.some(n => note.includes(n))
  return note.includes(bot)
}

// A reply is a message threaded to the request (`orchestration reply`) or one naming it in
// payload.requestId. Orca's own "ended its turn without answering" status is not a reply.
const AUTO = /ended its turn without answering/i
export function isReply(m, p) {
  return !(m.from_handle?.startsWith('run:') && AUTO.test(text(m.body)))
}

const defaultBotResolver = known => name => withoutHost(name).find(n => known.has(n)) || null

// Requests between bots (questions and handoffs) and their replies, by request id.
// `known` is the Set of canonical bot keys (bot.id UUIDs in snapshots); `owners` maps a recipient
// handle (orca_session_id:<chat>, run:<id>, dispatch:<id>, bot:<id|name>) to its bot key;
// `resolveBot` maps a raw payload bot name to its canonical bot key.
export function threads(messages, known, owners, resolveBot = null) {
  const resolve = resolveBot || defaultBotResolver(known)
  const answers = new Map(), requests = new Map(), runAnswerers = new Map()
  for (const m of messages) {
    const p = payload(m)
    const src = resolve(p.botRequest?.from) && senderOf(m, p.botRequest.from, owners, resolve)
    if (src && known.has(src) && ['question','handoff'].includes(m.type))
      requests.set(m.id, {m, source: src})
  }
  for (const m of messages) {
    const p = payload(m)
    const id = requests.has(p.requestId) ? p.requestId : requests.has(m.thread_id) ? m.thread_id : null
    if (!id || m.id === id || !isReply(m, p)) continue
    const from = senderOf(m, p.botAnswer?.from, owners, resolve)
    const list = answers.get(id) || []
    list.push({id:m.id,from,at:timestamp(m.created_at),body:text(m.body).slice(0,BODY)})
    answers.set(id,list)
  }
  for (const [id,{m}] of requests) {
    if (ownerOf(owners, m.to_handle)) continue
    const h = cleanHandle(m.to_handle)
    const set = runAnswerers.get(h) || new Set()
    for (const a of answers.get(id) || []) if (a.from) set.add(a.from)
    runAnswerers.set(h,set)
  }
  const route = id => {
    const {m} = requests.get(id), replies = answers.get(id) || []
    const direct = ownerOf(owners, m.to_handle) || replies.find(a=>a.from)?.from
    const guess = runAnswerers.get(cleanHandle(m.to_handle))
    return {direct, dest: direct || (guess?.size===1 && [...guess][0]) || null, replies}
  }
  return {requests, answers, route}
}

// The waiting item's request: a request id from its own bot named in the wait note, the bot it
// went to and how many replies it has. null when the note names none.
export function requestFor(bot, note, index) {
  if (!note) return null
  for (const [id,{source}] of index.requests) {
    if (source !== bot || !note.includes(id)) continue
    const {dest, replies} = index.route(id)
    return {id, peer: dest || null, answered: replies.length}
  }
  return null
}

const isCrossHostMessage = (m, from, to, remoteKeys = null) =>
  (remoteKeys && (remoteKeys.has(from) || remoteKeys.has(to))) ||
  String(m.from_handle || '').includes(' on ') || String(m.to_handle || '').includes(' on ')

export function conversations(messages, known, owners, waiting, now, { resolveBot = null, botNamesMap = null, remoteKeys = null } = {}) {
  const resolve = resolveBot || defaultBotResolver(known)
  const index = threads(messages, known, owners, resolve), {requests} = index
  const flows = [], seenIds = new Set()
  for (const [id,{m,source}] of requests) {
    const {direct, dest, replies} = index.route(id)
    if (!known.has(dest) || source===dest || replies.some(a=>a.from&&a.from!==dest)) continue
    const a=source, b=dest, time=timestamp(m.created_at), title=text(m.subject)
    if (time>=now-DAY) {
      // Only explicit item references can establish a pending decision.
      const pending = m.type==='question' && !replies.length &&
        waiting.some(i=>i.bot===source && mentions(i.note,dest,botNamesMap) && i.note.includes(id))
      seenIds.add(id)
      flows.push({id,a,b,time,title,kind:m.type==='question'?1:2,waiting:pending,
        inferred:!direct,answered:replies.length,body:text(m.body).slice(0,BODY)})
    }
    for (const r of replies) if (r.at>=now-DAY && !seenIds.has(r.id)) {
      seenIds.add(r.id)
      // An unattributed reply on a guessed run cannot confirm that guess for the map.
      flows.push({id:r.id,a:b,b:a,time:r.at,title,kind:3,re:id,body:r.body||'',...(!direct?{inferred:true}:{})})
    }
  }
  // 0.9.5: cross-host reply whose parent request lives on the other host (e.g. that computer is offline or
  // before peer sync finishes): when botAnswer.from and to_handle both confirm known bots,
  // still draw the confirmed reply edge.
  for (const m of messages) {
    if (!m || typeof m.id !== 'string' || seenIds.has(m.id)) continue
    const p = payload(m)
    const re = typeof p.requestId === 'string' && p.requestId ? p.requestId : (typeof m.thread_id === 'string' && m.thread_id ? m.thread_id : null)
    if (!re || requests.has(re) || !isReply(m, p)) continue
    const from = resolve(p.botAnswer?.from) && senderOf(m, p.botAnswer.from, owners, resolve)
    const to = ownerOf(owners, m.to_handle)
    if (!from || !to || !known.has(from) || !known.has(to) || from === to || !isCrossHostMessage(m, from, to, remoteKeys)) continue
    const time = timestamp(m.created_at)
    if (time < now - DAY) continue
    seenIds.add(m.id)
    const title = text(m.subject).replace(/^re:\s*/i, '')
    flows.push({id:m.id,a:from,b:to,time,title,kind:3,re,inferred:false,body:text(m.body).slice(0,BODY)})
  }
  return flows.sort((a,b)=>b.time-a.time)
}

export const ASK_DAYS = 7, BODY = 1200
const SAME = .72
const norm = t => String(t || '').replace(/^\s*[A-Za-z][A-Za-z0-9_-]*:\s*/, '').replace(/^re:\s*/i, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
// Dice similarity over character pairs, after the "BOT:" prefix and punctuation are dropped. The
// shorter title inside the longer counts as the same ("Paint the boat" in "Paint the boat: a proposal").
export function similar(a, b) {
  const x = norm(a), y = norm(b)
  if (!x || !y) return 0
  if (x.length >= 8 && y.length >= 8 && (x.includes(y) || y.includes(x))) return Math.min(x.length, y.length) / Math.max(x.length, y.length) >= .6 ? 1 : .7
  const pairs = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1) } return m }
  const p = pairs(x), q = pairs(y)
  let both = 0
  for (const [k, n] of p) both += Math.min(n, q.get(k) || 0)
  return (2 * both) / Math.max(1, x.length - 1 + y.length - 1)
}
// One item, as settle matching needs it. Kept for every item of every bot, open or closed.
export const itemCard = (bot, i) => ({bot, number: Number(i.number), title: text(i.title).slice(0, 300),
  status: String(i.status || '').replaceAll('-', '_'), createdAt: timestamp(i.createdAt) || null, closedAt: timestamp(i.closedAt) || null,
  note: text(i.closeNote).slice(0, 300), all: [i.title, i.description, i.closeNote, i.doneMeans, i.wait?.text || i.wait?.note || i.wait, i.question?.text]
    .filter(v => typeof v === 'string').join('\n').slice(0, 4000)})
const CLOSED_STATES = ['done', 'canceled']
export function settleOf(q, cards, messages, known, owners, resolveBot = null) {
  const resolve = resolveBot || defaultBotResolver(known)
  const mine = c => c.bot === q.a || c.bot === q.b
  const named = c => c.all.includes(q.id)
  const after = c => !c.createdAt || c.createdAt >= q.time - 600000
  const found = cards.filter(c => named(c) || (mine(c) && after(c) && similar(c.title, q.title) >= SAME))
    .sort((x, y) => Number(named(y)) - Number(named(x)) || (x.createdAt || 0) - (y.createdAt || 0))
  for (const c of found) {
    const closed = CLOSED_STATES.includes(c.status)
    if (c.bot === q.a && !closed) continue
    return {how: closed ? 'closed' : 'item', bot: c.bot, number: c.number, title: c.title, status: c.status,
      at: closed ? c.closedAt : c.createdAt, note: c.note, asker: c.bot === q.a}
  }
  for (const m of messages) {
    const at = timestamp(m.created_at), p = payload(m)
    if (at <= q.time || m.id === q.id) continue
    const reqFrom = resolve(p.botRequest?.from)
    const from = senderOf(m, reqFrom ? p.botRequest.from : p.botAnswer?.from, owners, resolve)
    const to = ownerOf(owners, m.to_handle)
    if (!from || from !== q.b || (to && to !== q.a)) continue
    if (!to && !reqFrom) continue
    if (text(m.body).includes(q.id) || similar(m.subject, q.title) >= SAME)
      return {how: 'reply', bot: q.b, at, title: text(m.subject).slice(0, 300), id: m.id}
  }
  return null
}
export function openAsks(messages, known, owners, cards, now, resolveBot = null) {
  const resolve = resolveBot || defaultBotResolver(known)
  const index = threads(messages, known, owners, resolve), out = []
  for (const [id, {m, source}] of index.requests) {
    if (m.type !== 'question') continue
    const {direct, dest, replies} = index.route(id), time = timestamp(m.created_at)
    if (replies.length || !known.has(dest) || source === dest || time < now - ASK_DAYS * DAY) continue
    const q = {id, a: source, b: dest, time, title: text(m.subject).slice(0, 300), body: text(m.body).slice(0, BODY), inferred: !direct}
    const noAnswer = messages.filter(r => (r.thread_id === id || payload(r).requestId === id) && !isReply(r, payload(r)))
      .map(r => ({kind: 'noanswer', at: timestamp(r.created_at)})).filter(x => x.at).slice(0, 3)
    out.push({...q, after: noAnswer, settled: settleOf(q, cards, messages, known, owners, resolve)})
  }
  return out.sort((x, y) => y.time - x.time).slice(0, 60)
}

// A task's confirmed events from the mail: instructions to its workers, their questions and the
// answers, their reports, and its own request and the reply. Linked by dispatch id (to, from, or
// payload) and by request id; nothing is guessed from time alone. Newest 20, oldest first.
// Where a list's messages name a dispatch or a request: the positions, by id. Made once per list, for all its items.
const indexes = new WeakMap()
export const dispatchOf = m => [m.to_handle, m.from_handle].map(h => /^dispatch:(.+)$/.exec(String(h || ''))?.[1]).find(Boolean) || payload(m).dispatchId
function messageIndex(messages) {
  const had = indexes.get(messages)
  if (had?.size === messages.length) return had
  const index = { size: messages.length, byDispatch: new Map(), byRequest: new Map() }
  const put = (map, k, n) => { if (!k) return; const l = map.get(k); if (!l) map.set(k, [n]); else if (l.at(-1) !== n) l.push(n) }
  messages.forEach((m, n) => { put(index.byDispatch, dispatchOf(m), n); for (const k of [m.id, m.thread_id, payload(m).requestId]) put(index.byRequest, k, n) })
  indexes.set(messages, index)
  return index
}
export function itemEvents(dispatchIds, requestIds, messages, owners) {
  if (!dispatchIds.length && !requestIds.length) return []
  const ds = new Set(dispatchIds), rs = new Set(requestIds), out = []
  const actor = h => {
    const v = String(h || '')
    if (/^(dispatch:|structworker_)/.test(v)) return 'Worker'
    const bot = ownerOf(owners, v)
    return bot || (v.startsWith('orca:') ? 'Orca' : '')
  }
  const index = messageIndex(messages), at = new Set()
  for (const d of ds) for (const n of index.byDispatch.get(d) || []) at.add(n)
  for (const r of rs) for (const n of index.byRequest.get(r) || []) at.add(n)
  for (const n of [...at].sort((a, b) => a - b)) {
    const m = messages[n], p = payload(m), did = dispatchOf(m)
    if (!isReply(m, p)) continue
    const kind = m.type === 'worker_done' ? 'report' : m.type === 'question' ? 'question' : m.type === 'handoff' ? 'handoff' : m.type === 'status' && (m.thread_id || p.requestId) ? 'answer' : ''
    if (!kind) continue
    out.push({id: String(m.id), at: timestamp(m.created_at), kind, actor: actor(m.from_handle), to: actor(m.to_handle),
      text: text(m.subject).slice(0, SHORT), outcome: typeof p.outcome === 'string' ? p.outcome : '', dispatch: did && ds.has(did) ? did : null})
  }
  return out.filter(e => e.at).sort((a, b) => a.at - b.at).slice(-20)
}

// A waiting item's request, its replies and every task's message events follow the mail:
// recomputed whenever the mail changes, on the full read and on live changes alike.
export const withRequests = (rows, index, list, owners) => rows.map(r=>{
  if (!r[6])return r
  const request=r[2]==='waiting'?requestFor(r[0], r[6].note, index):null
  const events=itemEvents((r[6].links||[]).map(l=>l.id),request?[request.id]:[],list,owners)
  return JSON.stringify(request)===JSON.stringify(r[6].request)&&JSON.stringify(events)===JSON.stringify(r[6].events)?r:[...r.slice(0,6),{...r[6],request,events}]
})
// A bot on another computer is known by the handles its own messages come from. A handle that is somebody's stays theirs.
export const addRemoteOwners = (map, list, remoteKeys, resolveBot) => {
  if (!remoteKeys.size) return
  for (const m of list) {
    const p = payload(m)
    const src = resolveBot(p.botRequest?.from) || resolveBot(p.botAnswer?.from)
    if (src && remoteKeys.has(src) && m.from_handle && !ownerOf(map, m.from_handle)) {
      map.set(m.from_handle, src)
      const clean = cleanHandle(m.from_handle)
      if (clean) map.set(clean, src)
    }
  }
}
