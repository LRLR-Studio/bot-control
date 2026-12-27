// What changed in Orca since the last look, from its own files: read-only SQLite, a few milliseconds, no process. It never
// says what the new value is, only what must be read again through the CLI (reads.mjs), so the panel's data still comes from
// one place. The tables are Orca's own and may change with it: any failure answers null, and null means "read it all".
// Reads from: orchestration.db, bot-items.sqlite, agent-session-domain.db. Provides to reads.mjs: createChanges.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createDbFiles } from './db-files.mjs'
import { missingColumns } from './live.mjs'
import { ORCA_DIR } from './paths.mjs'

// Every table and column the statements below read (none named: only the table counts). missing() compares it with Orca's files; without
// that, a table Orca changed would only make every read a full one, and nobody would know why.
export const NEEDS = {
  'orchestration.db': {
    dispatch_contexts: ['id', 'status', 'dispatched_at', 'created_at', 'completed_at', 'follow_up_of_dispatch_id'],
    worker_dispatches: ['dispatch_id', 'state', 'updated_at', 'agent_terminal_handle'],
    worker_presence: ['dispatch_id', 'presence'],
    messages: ['sequence'],
    peer_mail_messages: [],
    peer_questions_out: []
  },
  'bot-items.sqlite': {
    items: ['uid', 'owner_bot_id', 'last_event_id', 'version', 'updated_at', 'last_activity_at', 'snoozed_until'],
    item_links: ['item_uid', 'kind', 'ref']
  },
  'agent-session-domain.db': {
    agent_session_records: ['session_id', 'record_json'],
    journal_chat_state: ['session_id', 'workspace_id', 'last_activity_at'],
    agent_session_tabs: ['session_id'],
    agent_session_background: ['session_id'],
    journal_items: ['prompt']
  }
}

const SQL = {
  items: ['bot-items.sqlite', `SELECT owner_bot_id AS bot, COUNT(*) AS n, MAX(last_event_id) AS e, SUM(version) AS v, MAX(updated_at) AS u,
    SUM(last_activity_at) AS a, SUM(COALESCE(snoozed_until, 0)) AS z FROM items GROUP BY owner_bot_id`],
  links: ['bot-items.sqlite', `SELECT i.owner_bot_id AS bot, l.item_uid AS uid, l.kind, l.ref FROM item_links l JOIN items i ON i.uid = l.item_uid ORDER BY l.item_uid, l.kind, l.ref`],
  dispatches: ['orchestration.db', `SELECT d.id, d.status, d.dispatched_at, d.created_at, d.completed_at, d.follow_up_of_dispatch_id AS follows, w.state, w.updated_at,
    w.agent_terminal_handle AS terminal FROM dispatch_contexts d LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id ORDER BY d.created_at, d.id`],
  mail: ['orchestration.db', 'SELECT COALESCE(MAX(sequence), 0) AS n FROM messages'],
  peer: ['orchestration.db', `SELECT (SELECT COALESCE(MAX(sequence), 0) FROM messages) || '|' || (SELECT COUNT(*) || '|' || COALESCE(MAX(rowid), 0) FROM peer_mail_messages)
    || '|' || (SELECT COUNT(*) || '|' || COALESCE(MAX(rowid), 0) FROM peer_questions_out) AS mark`],
  mailSince: ['orchestration.db', 'SELECT COUNT(*) AS n FROM messages WHERE sequence > ?'],
  workerMarks: ['orchestration.db', "SELECT w.dispatch_id AS id, w.state || CASE WHEN p.presence IN ('resting', 'gone') THEN '|' || p.presence ELSE '|' END AS mark FROM worker_dispatches w LEFT JOIN worker_presence p USING (dispatch_id)"],
  chatNames: ['agent-session-domain.db', `SELECT s.workspace_id AS place, r.session_id || '|' || COALESCE(json_extract(r.record_json, '$.conversationName'), '') AS line
    FROM agent_session_records r JOIN journal_chat_state s ON s.session_id = r.session_id ORDER BY r.session_id`],
  newestChat: ['agent-session-domain.db', "SELECT COUNT(*) || '|' || COALESCE(MAX(rowid), 0) AS n FROM agent_session_records"],
  // Orca calls a chat closed when it has no tab and does not run in the background.
  openChats: ['agent-session-domain.db', 'SELECT session_id AS id FROM agent_session_tabs UNION SELECT session_id FROM agent_session_background'],
  lastRow: ['agent-session-domain.db', 'SELECT COALESCE(MAX(rowid), 0) AS n FROM journal_items'],
  newPrompts: ['agent-session-domain.db', 'SELECT COUNT(*) AS n FROM journal_items WHERE rowid > ? AND prompt = 1'],
  chats: ['agent-session-domain.db', `SELECT r.session_id AS id, s.workspace_id AS place, s.last_activity_at AS at, r.record_json AS record
    FROM agent_session_records r JOIN journal_chat_state s ON s.session_id = r.session_id ORDER BY r.session_id`]
}

// open(path) -> {prepare, close} (live.mjs defaultOpen).
export function createChanges({ dir = ORCA_DIR, open, files = createDbFiles({ dir }) }) {
  const dbs = new Map(), statements = new Map()
  let turn = files.turn(), row = null, prompts = 0
  const db = file => {
    const path = join(dir, file)
    if (!dbs.has(file)) { if (!existsSync(path)) throw Error('missing ' + file); dbs.set(file, open(path)) }
    return dbs.get(file)
  }
  const all = (name, ...args) => {
    if (!statements.has(name)) { const [file, sql] = SQL[name]; statements.set(name, db(file).prepare(sql)) }
    return statements.get(name).all(...args)
  }
  function close() {
    statements.clear()
    for (const d of dbs.values()) { try { d.close() } catch {} }
    dbs.clear()
  }
  // Another file in a file's place: all are opened again, and nothing told from the old one counts.
  function fresh() { const t = files.turn(); if (t !== turn) { close(); turn = t; row = null; prompts++; closing = true } }
  // A failure closes the files too, so the next look opens them again.
  const safe = fn => (...args) => { try { fresh(); return fn(...args) } catch { close(); return null } }
  // null: this Orca keeps them in some other way (tellsClosed says so, and reads.mjs asks for the chats more often).
  let closing = true
  const openChats = () => { if (closing) try { return new Set(all('openChats').map(r => r.id)) } catch { closing = false } return null }
  return {
    // What of NEEDS is not there, as `file:table.column`; empty when all of it is.
    missing: () => { try { fresh() } catch {} return missingColumns((file, table) => db(file).prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name), NEEDS) },
    tellsClosed: safe(() => !!openChats()),
    // Moves when a file was replaced: what is kept by these marks says nothing any more.
    turn: () => files.turn(),
    // A number that grows with every message given to a chat, whoever wrote it.
    prompts: safe(() => {
      const last = Number(all('lastRow')[0].n)
      if (row !== null && last !== row) prompts += last < row ? 1 : Number(all('newPrompts', row)[0].n)
      row = last
      return prompts
    }),
    // One look at the work: {bots: Map(bot id -> mark), dispatches: Map(dispatch id -> row with its mark)}. A bot's mark changes
    // with its items (new, edited, moved to another bot, deleted), their links, and the workers those links lead to.
    work: safe(() => {
      const dispatches = new Map(), next = new Map()
      for (const d of all('dispatches')) {
        dispatches.set(d.id, { ...d, mark: [d.status, d.completed_at, d.state, d.updated_at, d.terminal].join('|') })
        if (d.follows && d.follows !== d.id) next.set(d.follows, d.id)
      }
      const lines = new Map()
      const add = (bot, line) => { const l = lines.get(bot); if (l) l.push(line); else lines.set(bot, [line]) }
      for (const i of all('items')) add(i.bot, [i.n, i.e, i.v, i.u, i.a, i.z].join('|'))
      for (const l of all('links')) {
        let line = l.uid + l.kind + l.ref
        if (l.kind === 'dispatch') for (let id = l.ref, n = 0; id && n < 50; id = next.get(id), n++) line += '>' + id + dispatches.get(id)?.mark
        add(l.bot, line)
      }
      return { bots: new Map([...lines].map(([bot, l]) => [bot, createHash('sha1').update(l.join('\n')).digest('hex')])), dispatches }
    }),
    // For quick.mjs. Map(dispatch id -> its state, and whether its own turn is over: then it may wait for a command).
    workerMarks: safe(() => new Map(all('workerMarks').map(r => [r.id, r.mark]))),
    // Map(bot id -> its items' links).
    linkMarks: safe(() => {
      const by = new Map()
      for (const l of all('links')) by.set(l.bot, (by.get(l.bot) || '') + l.uid + l.kind + l.ref + '\n')
      return by
    }),
    // Map(workspace id -> the chats there and their names), and a mark that a new chat moves.
    chatNames: safe(() => {
      const by = new Map(), open = openChats()
      for (const r of all('chatNames')) by.set(r.place, (by.get(r.place) || '') + r.line + (open?.has(r.line.split('|', 1)[0]) ? '|open' : '') + '\n')
      return by
    }),
    newestChat: safe(() => all('newestChat')[0].n),
    // The newest message's number, and how many came after one.
    mail: safe(() => Number(all('mail')[0].n)),
    // Changes with every message sent here, to another Orca or from there.
    peer: safe(() => all('peer')[0].mark),
    mailSince: safe(n => Number(all('mailSince', n)[0].n)),
    // Map(workspace id -> mark of the chats that live there).
    chats: safe(() => {
      const by = new Map(), open = openChats()
      for (const r of all('chats')) {
        if (!by.has(r.place)) by.set(r.place, createHash('sha1'))
        by.get(r.place).update(r.id + '|' + r.at + '|' + !!open?.has(r.id) + '|' + r.record + '\n')
      }
      return new Map([...by].map(([place, h]) => [place, h.digest('hex')]))
    }),
    close
  }
}
