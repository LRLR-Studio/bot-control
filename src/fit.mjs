// Orca refuses an answer to a panel over 1 MiB or with more than 10,000 objects (a list counts as one), and then the panel gets nothing.
// So an answer that is too big is made smaller, in this order: message texts; the details of closed items, of scheduled and planned ones;
// the long texts of the other open ones; then rows go, the least needed first, and `part` says how many are left (panel.js freshness).
// What waits for the owner is touched last. Only what leaves is cut: the worker itself goes on with everything.
// Provides fitAnswer to worker.mjs. It knows rows, nothing about where they come from.
export const MAX_BYTES = 960000, MAX_OBJECTS = 9500 // below Orca's own: the answers given (createAnswerBook.list) go with it
const FLOWS_FIRST = 500 // this many of the newest messages go before the items nobody has to answer: the map's lines

const bytesOf = v => Buffer.byteLength(JSON.stringify(v) ?? '')
function objectsOf(v) {
  if (!v || typeof v !== 'object') return 0
  let n = 1
  for (const k in v) if (v[k] && typeof v[k] === 'object') n += objectsOf(v[k])
  return n
}
const CLOSED = ['done', 'canceled']
const short = (s, n) => typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s
const cutBody = (x, n) => typeof x?.body === 'string' && x.body.length > n ? { ...x, body: n ? short(x.body, n) : '' } : x
const without = (i, more = {}) => i[6] ? [...i.slice(0, 4), short(i[4], 200), i[5], { ...i[6], events: [], context: '', note: short(i[6].note, 200), ...more }] : i
const bare = i => without(i, { links: [], prs: [], options: [], request: null })
// What an item is to the owner: 0 waits for them, 1 open, 2 later, 3 closed.
const kindOf = (i, now) => i[2] === 'needs_you' ? 0 : CLOSED.includes(i[2]) ? 3 : i[2] === 'planned' || i[6]?.wakesAt > now || i[6]?.snoozedUntil > now ? 2 : 1

export function fitAnswer(out, { now = Date.now(), maxBytes = MAX_BYTES, maxObjects = MAX_OBJECTS } = {}) {
  const small = v => bytesOf(v) <= maxBytes, fits = v => small(v) && objectsOf(v) <= maxObjects
  if (!out || fits(out)) return out
  let v = out
  const step = more => fits(v = { ...v, ...more })
  const body = n => ({ ...(v.flows ? { flows: v.flows.map(f => cutBody(f, n)) } : {}), ...(v.asks ? { asks: v.asks.map(a => cutBody(a, n)) } : {}) })
  for (const n of [400, 120, 0]) if (!small(v) && step(body(n))) return v
  const items = v.items || [], each = (kind, f) => ({ items: v.items.map(i => kindOf(i, now) === kind ? f(i) : i) })
  if (items.length) for (const [kind, f] of [[3, bare], [2, bare], [1, without]]) if (step(each(kind, f))) return v
  step(body(0))
  return fewer(v, out, now, maxBytes, maxObjects)
}
// Rows by need, until the room is used. An item takes its workers with it.
function fewer(v, out, now, maxBytes, maxObjects) {
  const { items = [], workers = [], flows = [], ...rest } = v, at = i => i[6]?.updatedAt || i[6]?.createdAt || 0
  const of = new Map(), known = new Set(items.map(i => i[0] + '#' + i[1])), loose = []
  for (const w of workers) { const k = w[0] + '#' + w[1]; if (known.has(k)) of.set(k, [...of.get(k) || [], w]); else loose.push(w) }
  const kinds = [[], [], [], []]
  for (const i of [...items].sort((a, b) => at(b) - at(a))) kinds[kindOf(i, now)].push({ i, w: of.get(i[0] + '#' + i[1]) || [] })
  const news = [...flows].sort((a, b) => b.time - a.time).map(f => ({ f })), runs = w => w[3] === 'In progress'
  const lists = [kinds[0], news.slice(0, FLOWS_FIRST), loose.filter(runs).map(w => ({ w: [w] })), kinds[1], kinds[2], kinds[3], loose.filter(w => !runs(w)).map(w => ({ w: [w] })), news.slice(FLOWS_FIRST)]
  let bytes = maxBytes - bytesOf(rest) - 400, objects = maxObjects - objectsOf(rest) - 5
  const kept = new Set()
  const take = (rows, cut) => {
    const b = bytesOf(rows), n = objectsOf(rows) - 1
    if (b > bytes || n > objects) return false
    bytes -= b; objects -= n
    for (const r of rows) kept.add(r)
    if (cut) kept.add(cut)
    return true
  }
  // The decisions themselves are too much: without the text around the question. The question stays whole, and every choice: an answer names both.
  const said = new Map()
  for (const { i, w } of lists.shift()) if (!take([i, ...w])) { const s = without(i).with(4, i[4]); if (!take([s], i)) break; said.set(i, s) }
  for (const list of lists) for (const { i, w, f } of list) if (!take([...i ? [i] : [], ...w || [], ...f ? [f] : []])) break
  const left = l => l.filter(r => kept.has(r)), n = { items: left(items).map(i => said.get(i) || i), flows: left(flows) }
  const part = { ...(n.items.length < items.length ? { tasks: [n.items.length, items.length] } : {}), ...(n.flows.length < flows.length ? { messages: [n.flows.length, flows.length] } : {}) }
  return { ...rest, ...(out.items ? { items: n.items } : {}), ...(out.workers ? { workers: left(workers) } : {}), ...(out.flows ? { flows: n.flows } : {}), ...(Object.keys(part).length ? { part } : {}) }
}
