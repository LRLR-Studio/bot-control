// Live source: reads Orca's own SQLite files (WAL mode) read-only and reports only what changed.
// Never writes: every connection opens with readOnly and `PRAGMA query_only`, there are no
// schema changes, no checkpoints and no write transactions. When a file is missing, a table or
// column is not what this code expects, or a read fails, the caller falls back to CLI polling.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createDbFiles, FILES } from './db-files.mjs'
import { ORCA_DIR } from './paths.mjs'

export { ORCA_DIR }

// Every table and column read below. Checked once at start; anything missing means fallback.
export const EXPECTED = {
  'orchestration.db': {
    messages: ['sequence', 'id', 'run_id', 'type', 'subject', 'body', 'from_handle', 'to_handle', 'thread_id', 'payload', 'created_at'],
    worker_dispatches: ['dispatch_id', 'state', 'updated_at'],
    worker_presence: ['dispatch_id', 'presence', 'updated_at']
  },
  'bot-items.sqlite': {
    items: ['uid', 'number', 'owner_bot_id', 'chat_id', 'title', 'status', 'question_event', 'wait_event', 'last_event_id', 'updated_at', 'snoozed_until', 'created_at', 'closed_at'],
    item_events: ['id', 'data', 'created_at']
  },
  'bot-work.sqlite': {
    bot_work: ['bot_id', 'source', 'external_id', 'dispatch_id', 'closed_at']
  },
  'agent-session-domain.db': {
    journal_items: ['session_id', 'turn_marker', 'lifecycle_state', 'hidden']
  }
}
export { FILES }

// Columns of one table, from an open connection; empty when the table is missing.
export function missingColumns(columnsOf, expected) {
  const missing = []
  for (const [file, tables] of Object.entries(expected)) {
    for (const [table, cols] of Object.entries(tables)) {
      let have
      try { have = new Set(columnsOf(file, table)) } catch { have = new Set() }
      if (!have.size) { missing.push(`${file}:${table}`); continue }
      for (const c of cols) if (!have.has(c)) missing.push(`${file}:${table}.${c}`)
    }
  }
  return missing
}

// SQLite text times ('2026-12-14 10:20:30', UTC) to the ISO form the CLI prints.
export const isoTime = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(s)
  ? s.slice(0, 19).replace(' ', 'T') + 'Z' : s

const AUTO = /ended its turn without answering/i
function parse(json) { try { return typeof json === 'string' ? JSON.parse(json) || {} : json || {} } catch { return {} } }

// A `messages` row as `orchestration inbox --full` prints it, cut to what the map uses. The body
// is dropped except for Orca's "ended its turn without answering" marker, and the payload keeps
// only who asked, who answered and which request an answer is for.
export function mapMessage(row) {
  const p = parse(row.payload)
  const payload = {}
  if (typeof p.botRequest?.from === 'string') payload.botRequest = { from: p.botRequest.from }
  if (typeof p.botAnswer?.from === 'string') payload.botAnswer = { from: p.botAnswer.from }
  if (typeof p.requestId === 'string') payload.requestId = p.requestId
  // A worker's own messages (its question, its report) name its dispatch, and a report its outcome.
  if (typeof p.dispatchId === 'string') payload.dispatchId = p.dispatchId
  if (typeof p.outcome === 'string') payload.outcome = p.outcome.slice(0, 20)
  return {
    id: String(row.id),
    sequence: Number(row.sequence),
    type: String(row.type || ''),
    subject: String(row.subject || ''),
    from_handle: String(row.from_handle || ''),
    to_handle: String(row.to_handle || ''),
    thread_id: row.thread_id == null ? null : String(row.thread_id),
    created_at: isoTime(row.created_at),
    body: AUTO.test(String(row.body || '')) ? 'ended its turn without answering' : '',
    payload: Object.keys(payload).length ? JSON.stringify(payload) : null
  }
}

// DB item statuses to the CLI's: `working` is shown as in_progress.
const STATUS = { planned: 'planned', working: 'in_progress', waiting: 'waiting', needs_you: 'needs_you', done: 'done', canceled: 'canceled' }
// Canonical Orca bot-item event ID: normalizes SQLite numeric 501 / "501" and CLI "e501" to "e501".
export function normalizeEventId(raw) {
  if (raw === null || raw === undefined) return ''
  const s = String(raw).trim()
  if (!s) return ''
  const m = /^e?(\d+)$/i.exec(s)
  return m ? 'e' + m[1].replace(/^0+(?=\d)/, '') : s.slice(0, 128)
}
// A question event's asked options: [{prompt, options: [label], recommended, multi?}].
function asked(question) {
  const qs = parse(question).ask?.questions
  return Array.isArray(qs) ? qs.slice(0, 8).map(q => ({
    prompt: String(q?.prompt || ''),
    options: (Array.isArray(q?.options) ? q.options : []).slice(0, 8).map(o => String(o?.label ?? o ?? '')),
    recommended: Number.isInteger(q?.recommended) ? q.recommended : null,
    ...(q?.multi === true ? { multi: true } : {})
  })) : []
}
// Determines whether owner comments after `question_event` provide concrete evidence of a partial
// answer to this specific multi-question bundle. Ordinary/plain comments or unrelated text never
// trigger `partiallyAnswered: true`; indeterminate prose withholds the hint (`undefined`).
export function isPartialAnswerEvidence(questionData, eventId, commentRows) {
  const qs = asked(questionData)
  if (qs.length <= 1) return false
  const rows = Array.isArray(commentRows) ? commentRows : []
  if (!rows.length) return false
  const canonId = normalizeEventId(eventId)
  const prompts = qs.map(q => q.prompt.trim().toLowerCase()).filter(Boolean)
  const optSet = new Set(qs.flatMap(q => q.options.map(o => o.trim().toLowerCase())).filter(Boolean))
  let matched = false
  let indeterminate = false
  for (const row of rows) {
    const d = parse(row?.data)
    if (d.plain === true) continue
    if (typeof d.answers === 'string') {
      const ansId = normalizeEventId(d.answers)
      if (!canonId || ansId !== canonId) continue
      if (Array.isArray(d.skipped) && d.skipped.length > 0) { matched = false; continue }
      if (Array.isArray(d.decisions) && d.decisions.some(x => x && typeof x === 'object')) { matched = true; continue }
      if (typeof d.text === 'string' && d.text.trim()) { matched = true; continue }
      continue
    }
    const txt = typeof d.text === 'string' ? d.text.trim() : ''
    if (!txt) continue
    const low = txt.toLowerCase()
    if (optSet.has(low)) { matched = true; continue }
    const lines = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    const hasPromptAnswer = lines.some(line => {
      const ll = line.toLowerCase()
      return prompts.some(p => {
        if (!ll.startsWith(p)) return false
        const rest = line.slice(p.length).trim()
        return /^(?:→|->|:)\s*\S/.test(rest)
      })
    })
    if (hasPromptAnswer) { matched = true; continue }
    indeterminate = true
  }
  if (matched) return true
  return indeterminate ? undefined : false
}

// An `items` row (and its question and wait events: {data, created_at}) as a plain record.
// waitAt is when the wait started (the wait event's time), used only for how long it has waited.
// askedAt: the same for its question. Without one the panel only says how long it waited at least.
export function mapItem(row, question, wait, waitAt = null, askedAt = null, partiallyAnswered = undefined) {
  const ask = row.status === 'needs_you' && parse(question).ask
  const cut = ask && (ask.context?.length > 4000 || ask.questions?.length > 8 || ask.questions?.some?.(q => q?.options?.length > 8))
  const eventId = row.status === 'needs_you' ? normalizeEventId(row.question_event) : ''
  return {
    ...(cut ? {outside:true} : {}),
    ...(eventId ? {eventId} : {}),
    ...(row.status === 'needs_you' && typeof partiallyAnswered === 'boolean' ? {partiallyAnswered} : {}),
    uid: String(row.uid),
    botId: String(row.owner_bot_id),
    number: Number(row.number),
    status: STATUS[row.status] || String(row.status),
    title: String(row.title || ''),
    chatId: row.chat_id ? String(row.chat_id) : null,
    question: row.status === 'needs_you' ? String(parse(question).text || '') : '',
    wait: row.status === 'waiting' ? String(parse(wait).note || parse(wait).text || '') : '',
    options: row.status === 'needs_you' ? asked(question) : [],
    // 0.6.0: the words around the question (Orca's ask.context), shown clamped above the options.
    context: row.status === 'needs_you' ? String(parse(question).ask?.context || '').slice(0, 4000) : '',
    waitAt: row.status === 'waiting' && Number(waitAt) ? Number(waitAt) : null,
    ...(row.status === 'needs_you' && Number(askedAt) > 0 ? { askedAt: Number(askedAt) } : {}),
    snoozedUntil: Number(row.snoozed_until) || null,
    updatedAt: Number(row.updated_at) || null,
    createdAt: Number(row.created_at) || null,
    closedAt: Number(row.closed_at) || null
  }
}

// Who is working right now: dispatches that are starting or ready and not resting, mapped to
// their bot by bot_work, and chat sessions with a running turn.
export function busyFrom({ dispatches, work, running }) {
  const live = new Set(dispatches.filter(d => ['starting', 'ready'].includes(d.state) && (d.presence == null || d.presence === 'working')).map(d => d.dispatch_id))
  const owners = new Map()
  for (const {dispatch_id:id, bot_id} of work) if (live.has(id)) {
    const bot = String(bot_id)
    owners.set(id, owners.has(id) && owners.get(id) !== bot ? null : bot)
  }
  const bots = new Set(owners.values()), conflict = bots.delete(null)
  return { botIds: [...bots].sort(), sessions: [...new Set(running.map(r => String(r.session_id)))].sort(), ...(conflict ? {conflict:true} : {}) }
}

const SQL = {
  messages: 'SELECT sequence, id, type, subject, body, from_handle, to_handle, thread_id, payload, created_at FROM messages WHERE sequence > ? ORDER BY sequence LIMIT 1500',
  maxSequence: 'SELECT COALESCE(MAX(sequence), 0) AS n FROM messages',
  dispatches: "SELECT d.dispatch_id, d.state, p.presence FROM worker_dispatches d LEFT JOIN worker_presence p USING (dispatch_id) WHERE d.state IN ('starting','ready','stopping')",
  items: 'SELECT uid, number, owner_bot_id, chat_id, title, status, question_event, wait_event, last_event_id, snoozed_until, updated_at, created_at, closed_at FROM items WHERE last_event_id > ? ORDER BY last_event_id',
  event: 'SELECT data, created_at FROM item_events WHERE id = ?',
  partial: "SELECT data FROM item_events WHERE item_uid = ? AND id > ? AND kind = 'commented' AND json_extract(actor, '$.kind') = 'owner' ORDER BY id LIMIT 20",
  // Worker state changes since the last read, by the row's own change time (ms). Orca writes
  // updated_at in two text forms; unixepoch() reads both.
  workers: "SELECT dispatch_id, state, CAST(round(unixepoch(updated_at, 'subsec') * 1000) AS INTEGER) AS at FROM worker_dispatches WHERE unixepoch(updated_at, 'subsec') * 1000 > ? ORDER BY at LIMIT 500",
  maxWorker: "SELECT COALESCE(MAX(CAST(round(unixepoch(updated_at, 'subsec') * 1000) AS INTEGER)), 0) AS n FROM worker_dispatches",
  work: 'SELECT bot_id, source, external_id, dispatch_id FROM bot_work WHERE closed_at IS NULL',
  chats: "SELECT DISTINCT bot_id, external_id FROM bot_work WHERE source = 'chat'",
  running: "SELECT DISTINCT session_id FROM journal_items WHERE turn_marker = 1 AND hidden = 0 AND lifecycle_state = 'running'",
  // The same rows through Orca's own small index of unsettled rows (0.02 ms, not 20): its condition must be repeated word for word.
  runningFast: "SELECT DISTINCT session_id FROM journal_items INDEXED BY journal_items_unsettled WHERE hidden=0 AND (lifecycle_state IN ('running','pending') OR live_work=1) AND turn_marker = 1 AND lifecycle_state = 'running'"
}

// Opens the four files read-only with node:sqlite. `open(path)` returns {prepare, exec, close}.
export async function defaultOpen() {
  const { DatabaseSync } = await import('node:sqlite')
  return path => {
    const db = new DatabaseSync(path, { readOnly: true })
    db.exec('PRAGMA query_only = 1')
    return db
  }
}

// The file reader. `read()` returns only what changed since the last call:
// { messages: [...new rows], items: [...changed items], workers: [{dispatchId, state, at}],
//   busy: {botIds, sessions}, chats: [[chatId, botId]] }
export function createFileReader({ dir = ORCA_DIR, open }) {
  const dbs = new Map(), statements = new Map()
  let lastSequence = 0, lastEvent = 0, lastWorker = 0, lastBusy = '', started = false
  let lastSessions = '', previousChats = '', historical = []
  const db = file => {
    if (!dbs.has(file)) {
      const path = join(dir, file)
      if (!existsSync(path)) throw Error(`missing ${file}`)
      dbs.set(file, open(path))
    }
    return dbs.get(file)
  }
  const stmt = (file, name) => {
    const k = file + ':' + name
    if (!statements.has(k)) statements.set(k, db(file).prepare(SQL[name]))
    return statements.get(k)
  }
  const all = (file, name, ...a) => stmt(file, name).all(...a)
  // Without that index (another Orca version) the statement cannot be prepared: the plain one then.
  let fast = true
  const running = () => {
    if (fast) try { return all('agent-session-domain.db', 'runningFast') } catch { fast = false }
    return all('agent-session-domain.db', 'running')
  }
  function close() {
    statements.clear()
    for (const d of dbs.values()) { try { d.close() } catch {} }
    dbs.clear()
  }
  return {
    // Missing tables or columns, as `file:table.column`; empty when everything is there.
    check() {
      for (const f of FILES) if (!existsSync(join(dir, f))) return [`${f} (no file)`]
      return missingColumns((file, table) => db(file).prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name), EXPECTED)
    },
    // Starts from the newest rows: the CLI's full read already covers the past.
    start() {
      lastSequence = Number(all('orchestration.db', 'maxSequence')[0]?.n || 0)
      const rows = all('bot-items.sqlite', 'items', 0)
      lastEvent = rows.reduce((m, r) => Math.max(m, Number(r.last_event_id) || 0), 0)
      lastWorker = Number(all('orchestration.db', 'maxWorker')[0]?.n || 0)
      started = true
    },
    read(which = new Set(FILES)) {
      if (!started) this.start()
      const out = {}
      if (which.has('orchestration.db')) {
        const rows = all('orchestration.db', 'messages', lastSequence)
        if (rows.length) { lastSequence = Number(rows.at(-1).sequence); out.messages = rows.map(mapMessage) }
        const changed = all('orchestration.db', 'workers', lastWorker)
        if (changed.length) {
          lastWorker = Number(changed.at(-1).at) || lastWorker
          out.workers = changed.map(r => ({ dispatchId: String(r.dispatch_id), state: String(r.state), at: Number(r.at) || null }))
        }
      }
      if (which.has('bot-items.sqlite')) {
        const rows = all('bot-items.sqlite', 'items', lastEvent)
        if (rows.length) {
          lastEvent = Number(rows.at(-1).last_event_id)
          const ev = id => id == null ? null : stmt('bot-items.sqlite', 'event').get(id) || null
          let partialCheck = true
          const isPartial = (r, q) => {
            if (!partialCheck || r.status !== 'needs_you' || r.question_event == null) return undefined
            try {
              const cRows = stmt('bot-items.sqlite', 'partial').all(r.uid, r.question_event)
              return isPartialAnswerEvidence(q?.data, normalizeEventId(r.question_event), cRows)
            } catch { partialCheck = false; return undefined }
          }
          out.items = rows.map(r => { const w = ev(r.wait_event), q = ev(r.question_event); return mapItem(r, q?.data, w?.data, w?.created_at, q?.created_at, isPartial(r, q)) })
        }
      }
      if (which.has('orchestration.db') || which.has('bot-work.sqlite') || which.has('agent-session-domain.db')) {
        const work = all('bot-work.sqlite', 'work')
        const busy = busyFrom({dispatches: all('orchestration.db', 'dispatches'), work, running: running()})
        const k = JSON.stringify(busy)
        // Only active sessions need a fallback. A handoff can change current
        // rows without changing the set of running turns. It needs no extra SQL.
        const sessions = new Set(busy.sessions), sessionKey = JSON.stringify(busy.sessions)
        if (sessionKey !== lastSessions) {
          historical = sessions.size ? all('bot-work.sqlite', 'chats')
            .filter(r => sessions.has(String(r.external_id))).map(r => [String(r.external_id), String(r.bot_id)]) : []
          lastSessions = sessionKey
        }
        const current = work.filter(r => r.source === 'chat' && sessions.has(String(r.external_id)))
          .map(r => [String(r.external_id), String(r.bot_id)])
        const openIds = new Set(current.map(([id]) => id))
        const chats = [...current, ...historical.filter(([id]) => !openIds.has(id))]
        const key = JSON.stringify(chats)
        if (k !== lastBusy || key !== previousChats) {
          lastBusy = k
          previousChats = key
          out.busy = busy
          out.chats = chats
        }
      }
      return out
    },
    close
  }
}

// Says which of the four files changed. SQLite counts the commits other connections make (PRAGMA data_version), so each
// file is asked for that number on a connection of its own: a few microseconds, and unlike macOS file events, which arrive
// for only some of the writes to a -wal file at times, it misses none. Every `every` ms while someone looks, else every `idle` ms;
// wake() looks at once. also: {name, mark()}, something else to look at about every second.
// files, turn: db-files.mjs and its number from before the files were opened. A replaced or missing file ends the watch at the next look,
// onLost(why, true); so does one that cannot be asked three times in a row, onLost(why).
export const WATCH_MS = 150, WATCH_IDLE_MS = 5000
export function watchFiles({ dir = ORCA_DIR, open, onChange, onLost = () => {}, looking = () => true, also = null, every = WATCH_MS, idle = WATCH_IDLE_MS, names = FILES, files: disk = createDbFiles({ dir }), turn = disk.turn(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null, closed = false, failed = 0, looks = 0, mark = also?.mark()
  const files = new Map()
  const close = () => {
    closed = true; clearTimer(timer)
    for (const f of files.values()) { try { f.db.close() } catch {} }
    files.clear()
  }
  try {
    for (const name of names) {
      const path = join(dir, name), db = open(path), ask = db.prepare('PRAGMA data_version')
      files.set(name, { db, ask, seen: ask.get().data_version })
    }
  } catch (err) { close(); throw err }
  function look() {
    if (closed) return
    clearTimer(timer)
    const changed = new Set()
    try {
      looks++
      if (disk.turn() !== turn) { close(); onLost(disk.why, true); return }
      for (const [name, f] of files) {
        const v = f.ask.get().data_version
        if (v !== f.seen) { f.seen = v; changed.add(name) }
      }
      if (also && looks % 7 === 0) { const m = also.mark(); if (m !== mark) { mark = m; changed.add(also.name) } }
      failed = 0
    } catch (err) {
      if (++failed >= 3) { close(); onLost('cannot watch Orca files'); return }
    }
    timer = setTimer(look, looking() ? every : idle)
    timer?.unref?.()
    if (changed.size) onChange(changed)
  }
  timer = setTimer(look, every)
  timer?.unref?.()
  return { wake: look, close }
}
