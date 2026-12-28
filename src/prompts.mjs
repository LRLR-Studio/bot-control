// 0.9.1: the owner's direct prompts to the bots, read locally (read-only) from Claude Code
// transcripts on the Orca host running the bots itself. No new capabilities, no network,
// no credentials. On a computer the bots do not run on, scan()
// finds zero files and returns an empty list with available: false and no warnings.
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DAY, defaultRoots } from './usage.mjs'

const CHUNK = 4 << 20
const LONG = 2 << 20
const BOT_DIR_RE = /-orca-bots-([a-z0-9_-]+)$/i
const AUTOMATION_TITLE = /\brun \d+$/i
const NON_OWNER_SOURCE = /(?:slack|github|automation|connector|webhook|cron|schedule|bot-group)/i

// Messages not from the owner that must drop the entire row (either at the start of the row, or right after
// stripping Orca's injected preamble blocks).
const DROP_PREFIX = /^(?:──── From:|<task-notification>|\[SYSTEM NOTIFICATION|<local-command-caveat>|<command-name>|<local-command-stdout>|<system-reminder>|\[Request interrupted by user|\[Image:\s*source:|Orca: you were just created\.)/

// 0.9.10: Orca-injected markers appended to one-time reminders/waits/deadlines and event-triggered
// automations (fallback when agent-session-domain.db journal_items metadata is unavailable).
// Matches Orca's exact ISO-timestamped system blocks, never user prose like "Reminder for PR ...".
// Only spaces of its own line before it: a run of empty lines is not tried again from each of them.
const ORCA_AUTOMATION_FOOTER = /(?:^|\n)[^\S\n]*\[Orca: (?:it is \d{4}-\d\d-\d\dT[\d:.]+Z, the time you were asked to act at\. This is the only run\.|the deadline \d{4}-\d\d-\d\dT[\d:.]+Z came before the event you were waiting for\. This is the wait's only run\.|nothing you were waiting for came within \d+ days \(expired \d{4}-\d\d-\d\dT[\d:.]+Z\)\. This is the wait's only run[^\]]*)\]\s*$/
const ORCA_EVENT_BLOCK = /(?:^|\n)\[Orca event: (?:Slack|GitHub|Linear|Webhook|Gmail|Google Calendar) · [^\]]+\]/

// Boundary of a later injected block or agent mail after a multi-paragraph preamble (SOUL.md,
// Orca rules update, linked skills, or first-run instructions).
const NEXT_INJECT = /\n(?=\[Orca:|\[Orca rules update:|\[Your (?:SOUL\.md|MEMORY\.md|memory\/)|\[The skills from your linked projects|\[Since your last message:|──── From:)/

// Skips one leading "[...]" block with balanced brackets (ignoring any <<< ... >>> body inside it),
// plus an immediately following <<< ... >>> body if present. Returns the remaining trimmed text.
function skipBracketBlock(s) {
  let i = 1, depth = 1
  while (i < s.length && depth > 0) {
    if (s.startsWith('<<<', i)) {
      const end = s.indexOf('>>>', i + 3)
      if (end < 0) return ''
      i = end + 3
      continue
    }
    if (s[i] === '[') depth++
    else if (s[i] === ']') depth--
    i++
  }
  if (depth > 0) return ''
  let rest = s.slice(i)
  const m = /^[ \t]*\n?<<<[\s\S]*?>>>/.exec(rest)
  if (m) rest = rest.slice(m[0].length)
  return rest.trimStart()
}

// Skips the markdown body that Orca pastes directly after "[Your SOUL.md was updated; ...]",
// "[Orca rules update: ...]", "[The skills from your linked projects...]", or "[Orca: you are in
// your first run ...]". Stops at the next injected block, agent mail, an image marker, or the
// first paragraph after the injected document's headings/lists.
function stripDocSection(s) {
  const nextInject = NEXT_INJECT.exec(s)
  if (nextInject) return s.slice(nextInject.index + 1).trimStart()
  const imgIdx = /\n(?=\[Image #\d+\])/.exec(s)
  if (imgIdx) return s.slice(imgIdx.index + 1).trimStart()
  const paras = s.split(/\n\n+/)
  let lastDoc = -1
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i].trimStart()
    if (/^(?:#{1,6} |[-*] |\d+\. |Your name is |Skills from |After your owner answers,|Orca: you were just created\.)/.test(p)) lastDoc = i
  }
  return lastDoc >= 0 ? paras.slice(lastDoc + 1).join('\n\n').trimStart() : ''
}

// Strips leading Orca-injected blocks from raw user text. Returns the owner's cleaned prompt, or ''
// if the row is agent mail, a system/task notification, or only Orca text.
export function stripOrcaBlocks(raw) {
  let s = String(raw || '').trimStart()
  for (let guard = 0; guard < 40 && s; guard++) {
    if (DROP_PREFIX.test(s)) return ''
    if (s.startsWith('[Orca: you are in your first run')) {
      s = skipBracketBlock(s)
      if (s.startsWith('## First run')) s = stripDocSection(s)
      continue
    }
    if (
      s.startsWith('[Orca rules update:') ||
      s.startsWith('[Your SOUL.md was updated') ||
      s.startsWith('[The skills from your linked projects')
    ) {
      s = skipBracketBlock(s)
      s = stripDocSection(s)
      continue
    }
    if (s.startsWith('[Your MEMORY.md changed') || s.startsWith('[Since your last message:')) {
      s = skipBracketBlock(s)
      continue
    }
    if (s.startsWith('[Your memory/ topic files changed')) {
      s = skipBracketBlock(s)
      while (/^(?:Changed|Added|Removed|Deleted):\s*memory\//.test(s)) {
        const nl = s.indexOf('\n')
        if (nl < 0) { s = ''; break }
        let rest = s.slice(nl + 1)
        const body = /^(?:Added|Removed|Changed):\s*\n<<<[\s\S]*?>>>/.exec(rest)
        if (body) rest = rest.slice(body[0].length)
        s = rest.trimStart()
      }
      continue
    }
    if (s.startsWith('[Orca:')) {
      s = skipBracketBlock(s)
      continue
    }
    break
  }
  s = s.trim()
  if (!s || DROP_PREFIX.test(s) || ORCA_AUTOMATION_FOOTER.test(s) || ORCA_EVENT_BLOCK.test(s.slice(0, s.lastIndexOf(']') + 1))) return ''
  return s
}

// Extracts the owner's direct prompt from one parsed Claude transcript row (type: "user").
// Returns { id, ts, session, text } or null.
export function extractPromptRow(o) {
  if (!o || o.type !== 'user' || o.isMeta || o.isCompactSummary) return null
  const c = o.message?.content
  if (Array.isArray(c) && c.some(x => x && x.type === 'tool_result')) return null
  let raw = ''
  if (typeof c === 'string') raw = c
  else if (Array.isArray(c)) {
    raw = c.filter(x => x && x.type === 'text' && typeof x.text === 'string').map(x => x.text).join('\n')
  } else return null
  const text = stripOrcaBlocks(raw)
  if (!text) return null
  const ts = Date.parse(o.timestamp)
  if (!Number.isFinite(ts)) return null
  const session = typeof o.sessionId === 'string' && o.sessionId ? o.sessionId : null
  const uid = typeof o.uuid === 'string' && o.uuid ? o.uuid : `${session || 's'}:${ts}`
  return { id: 'p:' + uid, ts, session, text }
}

// Fast line-level parser for Claude JSONL rows.
export function claudePromptLine(line) {
  if (!line || !line.includes('"user"')) return null
  let o
  try { o = JSON.parse(line) } catch { return null }
  return extractPromptRow(o)
}

// Whether a chat from `orca bot chats --bot <name> --all` belongs to the owner:
// Home chats of the owner, and the owner's other direct chats (not Slack threads, GitHub PR chats,
// automations, or bot group member chats).
export function isOwnerChat(chat, excludedIds = null) {
  if (!chat || typeof chat.id !== 'string' || !chat.id) return false
  if (chat.home) return !chat.homeOf || chat.homeOf === 'owner'
  if (chat.id.startsWith('bot-group-member-')) return false
  if (excludedIds && excludedIds.has(chat.id)) return false
  if (AUTOMATION_TITLE.test(String(chat.title || '').trim())) return false
  for (const k of ['source', 'origin', 'trigger', 'connector', 'kind']) {
    if (typeof chat[k] === 'string' && NON_OWNER_SOURCE.test(chat[k])) return false
  }
  return true
}

// Reads newly appended bytes of one Claude transcript file and collects the owner's prompt records, each with the place of its line.
// until: stop after a chunk once performance.now() is past it; the next call goes on from there.
const USER = Buffer.from('"user"')
function readNewLines(path, f, until = Infinity) {
  let fd
  try { fd = openSync(path, 'r') } catch { return 0 }
  let read = 0
  f.cut = false
  try {
    const buf = Buffer.allocUnsafe(CHUNK)
    let carry = null, skip = false
    while (true) {
      const n = readSync(fd, buf, 0, CHUNK, f.off + read)
      if (n <= 0) break
      read += n
      let chunk = buf.subarray(0, n)
      if (skip) {
        const i = chunk.indexOf(10)
        if (i < 0) continue
        chunk = chunk.subarray(i + 1)
        skip = false
      }
      const data = carry ? Buffer.concat([carry, chunk]) : chunk, start = f.off + read - data.length
      const last = data.lastIndexOf(10)
      if (last < 0) {
        carry = Buffer.from(data)
        if (carry.length > LONG) { carry = null; skip = true }
        continue
      }
      carry = last + 1 < data.length ? Buffer.from(data.subarray(last + 1)) : null
      if (carry && carry.length > LONG) { carry = null; skip = true }
      // Only the lines that name a user are decoded; most of a transcript is not.
      for (let hit = data.indexOf(USER); hit >= 0 && hit < last;) {
        const a = data.lastIndexOf(10, hit) + 1, b = data.indexOf(10, hit)
        const r = claudePromptLine(data.toString('utf8', a, b))
        if (r) {
          if (r.session && !f.session) f.session = r.session
          f.prompts.push({ id: r.id, ts: r.ts, text: r.text, pos: start + a, len: b - a })
        }
        hit = data.indexOf(USER, b)
      }
      if (performance.now() > until) { f.cut = true; break }
    }
    if (carry && !skip) read -= carry.length
  } finally { closeSync(fd) }
  f.off += read
  return read
}

// What an earlier worker had read of a file, from the places it kept: {off, session, lines: [[pos, len], ...], ino}. Only
// those lines are read again. null when it is another file now, or a line is not what it was.
function resume(info, kept) {
  if (!kept || !(kept.off > 0) || kept.off > info.size || !Array.isArray(kept.lines)) return null
  let fd
  try {
    fd = openSync(info.path, 'r')
    if (fstatSync(fd).ino !== kept.ino) return null
    const part = (pos, len) => { const b = Buffer.allocUnsafe(len); return readSync(fd, b, 0, len, pos) === len ? b : null }
    if (part(kept.off - 1, 1)?.[0] !== 10) return null
    const prompts = []
    for (const [pos, len] of kept.lines) {
      const r = pos >= 0 && len > 0 && len <= LONG && pos + len < kept.off ? claudePromptLine(part(pos, len)?.toString('utf8')) : null
      if (!r) return null
      prompts.push({ id: r.id, ts: r.ts, text: r.text, pos, len })
    }
    return { off: kept.off, session: typeof kept.session === 'string' ? kept.session : info.session, prompts }
  } catch { return null } finally { if (fd !== undefined) closeSync(fd) }
}

// Lists unique (realpath-deduped) Claude transcript files under <claudeRoot>/-*-orca-bots-*/*.jsonl.
function findBotTranscripts(claudeRoots, since) {
  const out = []
  const seenReal = new Set()
  for (const root of claudeRoots || []) {
    if (typeof root !== 'string' || !root) continue
    let dirs
    try { dirs = readdirSync(root, { withFileTypes: true }) } catch { continue }
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const m = BOT_DIR_RE.exec(d.name)
      if (!m) continue
      const botSlug = m[1]
      const fullDir = join(root, d.name)
      let files
      try { files = readdirSync(fullDir, { withFileTypes: true }) } catch { continue }
      for (const f of files) {
        if (!f.name.endsWith('.jsonl')) continue
        const p = join(fullDir, f.name)
        let real = p
        try { real = realpathSync(p) } catch {}
        if (seenReal.has(real)) continue
        seenReal.add(real)
        let s
        try { s = statSync(real) } catch { continue }
        if (since && s.mtimeMs < since) continue
        out.push({ path: real, size: s.size, mt: s.mtimeMs, ino: s.ino, session: f.name.slice(0, -6), botSlug })
      }
    }
  }
  return out
}

const normMatchText = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120)

// 0.9.10: true when a journal_items prompt row was sent by an automation, reminder, wait, schedule,
// bot system event, connector, or another agent rather than a person typing. Mirrors Orca's own
// personsMessage check (no body.origin, no body.automationRun, no body.memorySource, no body.from).
function isNonOwnerJournalRow(r) {
  if (!r) return false
  if (r.has_auto || r.has_mem || r.has_from) return true
  const origin = typeof r.origin === 'string' ? r.origin.trim() : ''
  return !!origin && origin !== 'user' && origin !== 'client'
}

function matchesPendingNonOwner(p, chatId, pendingNonOwner) {
  const list = chatId ? pendingNonOwner.get(chatId) : null
  if (!list || !list.length) return false
  const pt = normMatchText(p.text)
  if (!pt) return false
  for (const item of list) {
    if (item.observedAt && Math.abs(p.ts - item.observedAt) > 120000) continue
    if (!item.head) continue
    if (pt === item.head || (pt.length >= 20 && item.head.startsWith(pt)) || (item.head.length >= 20 && pt.startsWith(item.head))) {
      return true
    }
  }
  return false
}

// Reads provider-session -> Orca chat id mapping, the chats that are not the owner's, and per-message
// the prompts that are not the owner's (automations, reminders, waits, schedules, agent mail, system rows
// sent inside one of the owner's chats such as a Home Chat) from agent-session-domain.db.
// memo: what the last call parsed; a record or a chat that is as it was is not read again.
function readSessionLinks(orcaDir, open, { chats = null, activeSessions = null, memo = { records: new Map(), chats: new Map() } } = {}) {
  const orcaOf = new Map()
  const excluded = new Set()
  const excludedPromptIds = new Set()
  const pendingNonOwner = new Map()
  if (!open || !orcaDir) return { orcaOf, excluded, excludedPromptIds, pendingNonOwner, linked: false }
  const dbPath = join(orcaDir, 'agent-session-domain.db')
  if (!existsSync(dbPath)) return { orcaOf, excluded, excludedPromptIds, pendingNonOwner, linked: false }
  let db
  try {
    db = open(dbPath)
    for (const r of db.prepare('SELECT session_id, record_json FROM agent_session_records').all() || []) {
      const chat = String(r.session_id)
      let had = memo.records.get(chat)
      if (had?.raw !== r.record_json) {
        let j
        try { j = JSON.parse(r.record_json) } catch { continue }
        had = { raw: r.record_json, ids: (j?.providerHandleChain || []).map(h => h?.handle?.sessionId || h?.handle?.threadId || h?.handle?.id || h?.handle?.nativeId).filter(id => typeof id === 'string') }
        memo.records.set(chat, had)
      }
      for (const id of had.ids) orcaOf.set(id, chat)
    }
    for (const sql of [
      'SELECT session_id AS id FROM agent_session_background',
      'SELECT DISTINCT session_id AS id FROM journal_connector_replies',
      'SELECT DISTINCT chat_id AS id FROM pr_chat_actions',
      'SELECT DISTINCT chat_id AS id FROM pr_event_deliveries'
    ]) {
      try {
        for (const r of db.prepare(sql).all() || []) if (r?.id) excluded.add(String(r.id))
      } catch {}
    }
    // 0.9.10: query journal_items + journal_item_aliases per chat that may be the owner's (uses indexed
    // journal_items_status_prompt + journal_item_aliases_target; persists even after one-time
    // reminders/automations are removed from `orca automations list`).
    const targetChatIds = new Set()
    if (chats) {
      for (const [chatId, c] of chats instanceof Map ? chats.entries() : Object.entries(chats)) {
        const entry = c && typeof c === 'object' ? { id: chatId, ...c } : null
        if (entry && isOwnerChat(entry, excluded)) targetChatIds.add(chatId)
      }
    } else if (activeSessions) {
      for (const sid of activeSessions) {
        const cid = orcaOf.get(sid)
        if (cid && !excluded.has(cid)) targetChatIds.add(cid)
      }
    }
    if (targetChatIds.size) {
      try {
        const stmt = db.prepare(`
          SELECT i.session_id,
                 json_extract(i.payload_json, '$.observedAt') AS observed_at,
                 json_extract(i.payload_json, '$.body.origin') AS origin,
                 json_extract(i.payload_json, '$.body.automationRun') IS NOT NULL AS has_auto,
                 json_extract(i.payload_json, '$.body.memorySource') IS NOT NULL AS has_mem,
                 json_extract(i.payload_json, '$.body.from') IS NOT NULL AS has_from,
                 substr(json_extract(i.payload_json, '$.body.blocks[0].text'), 1, 240) AS head,
                 a.provider_item_id
          FROM journal_items i
          LEFT JOIN journal_item_aliases a
            ON a.session_id = i.session_id AND a.epoch = i.epoch AND a.item_id = i.item_id
          WHERE i.session_id = ? AND i.hidden = 0 AND i.prompt = 1
            AND (
              json_extract(i.payload_json, '$.body.origin') IS NOT NULL
              OR json_extract(i.payload_json, '$.body.automationRun') IS NOT NULL
              OR json_extract(i.payload_json, '$.body.memorySource') IS NOT NULL
              OR json_extract(i.payload_json, '$.body.from') IS NOT NULL
            )
        `)
        // How far each chat's journal is; with no such table nothing is kept.
        const state = new Map()
        try { for (const r of db.prepare('SELECT session_id AS id, epoch, last_sequence AS n FROM journal_chat_state').all()) state.set(String(r.id), r.epoch + '|' + r.n) } catch {}
        for (const cid of targetChatIds) {
          let had = memo.chats.get(cid)
          if (!had || !state.has(cid) || had.state !== state.get(cid)) {
            had = { state: state.get(cid), rows: stmt.all(cid) || [] }
            // A row whose provider id is still to come is read again.
            if (had.rows.every(r => r.provider_item_id)) memo.chats.set(cid, had); else memo.chats.delete(cid)
          }
          for (const r of had.rows) {
            if (!isNonOwnerJournalRow(r)) continue
            const m = /^claude:[^:]+:(.+)$/.exec(String(r.provider_item_id || ''))
            if (m) {
              excludedPromptIds.add('p:' + m[1])
            } else {
              const head = normMatchText(r.head)
              if (head) {
                let list = pendingNonOwner.get(cid)
                if (!list) { list = []; pendingNonOwner.set(cid, list) }
                list.push({ observedAt: Number(r.observed_at) || 0, head })
              }
            }
          }
        }
      } catch {}
    }
    return { orcaOf, excluded, excludedPromptIds, pendingNonOwner, linked: true }
  } catch {
    return { orcaOf, excluded, excludedPromptIds, pendingNonOwner, linked: false }
  } finally {
    try { db?.close() } catch {}
  }
}

// Creates an incremental reader for the owner's direct prompts across all bot transcripts.
// read({ chats, names, botOfHome, now, windowMs, budgetMs }) returns { prompts: [{id, bot, chatId, time, text}], available },
// with more: true when budgetMs was over before everything was read (newest files first; the next call goes on).
// 0.16.0: state() is what to keep for the next worker (places in the files, never a text), restore(state) gives it back: the
// transcripts can be several GB, and only what was appended since is read.
export const LINES_VERSION = 1
export function createPrompts({ roots = defaultRoots(), open = null, clock = Date.now } = {}) {
  const files = new Map(), memo = { records: new Map(), chats: new Map() }
  let kept = {}

  function read({ chats = null, names = null, botOfHome = null, now = clock(), windowMs = DAY, budgetMs = Infinity } = {}) {
    const since = windowMs > 0 ? now - windowMs : 0, until = performance.now() + budgetMs
    let more = false, went = false
    // Check whether any bot transcript files exist at all (even older than windowMs) so "available"
    // distinguishes the computer the bots run on (transcripts exist, maybe 0 today) from a computer the bots do not run on (none).
    const allFiles = findBotTranscripts(roots.claude, 0)
    const available = allFiles.length > 0
    if (!available) return { prompts: [], available: false }

    const known = new Set()
    const activeFiles = []
    const activeSessions = new Set()
    for (const info of [...allFiles].sort((a, b) => b.mt - a.mt)) {
      known.add(info.path)
      let f = files.get(info.path)
      if (!f || info.size < f.off || info.ino !== f.ino) {
        f = resume(info, kept[info.path])
        // Nothing in a file untouched since the window began counts: it is read from its end, should it grow again.
        f ||= since && info.mt < since ? { off: info.size, session: info.session, prompts: [] } : { off: 0, session: info.session, prompts: [] }
        f.ino = info.ino
        files.set(info.path, f)
      }
      f.old = !!since && info.mt < since
      if (f.old) { f.prompts = []; continue }
      if (f.off < info.size) {
        // Each call gets something done, also when the listing alone took the time.
        if (went && performance.now() > until) more = true
        else { went = true; if (readNewLines(info.path, f, until) && f.cut) more = true }
      }
      if (since) f.prompts = f.prompts.filter(p => p.ts >= since)
      activeFiles.push({ info, f })
      const sid = f.session || info.session
      if (sid) activeSessions.add(sid)
    }
    kept = {}
    // One message can be in two files (a chat gone on in another one): the first listed counts, as ever.
    activeFiles.sort((a, b) => allFiles.indexOf(a.info) - allFiles.indexOf(b.info))

    const links = readSessionLinks(roots.orca, open, { chats, activeSessions, memo })
    const ownerChatBot = new Map()
    if (chats) {
      for (const [chatId, c] of chats instanceof Map ? chats.entries() : Object.entries(chats)) {
        const entry = c && typeof c === 'object' ? { id: chatId, ...c } : null
        if (!entry || !isOwnerChat(entry, links.excluded)) continue
        const rawBotId = typeof entry.botId === 'string' && entry.botId ? entry.botId : ''
        if (rawBotId) {
          ownerChatBot.set(chatId, rawBotId)
        } else {
          const bot = String(entry.bot || '')
          if (bot) ownerChatBot.set(chatId, bot)
        }
      }
    }

    const out = []
    const seenIds = new Set()
    const rawAllowed = names ? new Set([...names].map(String)) : null

    for (const { info, f } of activeFiles) {
      const sessionId = f.session || info.session
      const chatId = links.orcaOf.get(sessionId) || (!links.linked ? sessionId : null)
      let bot = null
      if (chats) {
        if (!chatId) continue
        if (ownerChatBot.has(chatId)) {
          bot = ownerChatBot.get(chatId)
        } else {
          continue
        }
      } else if (typeof botOfHome === 'function') {
        bot = botOfHome(info.botSlug) || null
      } else {
        bot = info.botSlug
      }
      if (!bot) continue
      if (rawAllowed && !rawAllowed.has(bot)) continue

      for (const p of f.prompts) {
        if (since && p.ts < since) continue
        if (seenIds.has(p.id)) continue
        if (links.excludedPromptIds.has(p.id)) continue
        if (matchesPendingNonOwner(p, chatId, links.pendingNonOwner)) continue
        seenIds.add(p.id)
        out.push({ id: p.id, bot, chatId: chatId || sessionId, time: p.ts, text: p.text })
      }
    }

    for (const p of [...files.keys()]) if (!known.has(p)) files.delete(p)
    out.sort((a, b) => b.time - a.time)
    return { prompts: out, available: true, ...(more ? { more } : {}) }
  }

  // Without the files nobody wrote to since the window began: a new worker takes those from their end anyway, and a value of Orca's storage
  // holds only 256 KiB.
  const state = () => ({ v: LINES_VERSION, files: Object.fromEntries([...files].filter(([, f]) => f.off > 0 && !f.old).map(([p, f]) => [p, { ino: f.ino, off: f.off, session: f.session, lines: f.prompts.map(x => [x.pos, x.len]) }])) })
  const restore = v => { if (v?.v === LINES_VERSION && v.files && typeof v.files === 'object') kept = v.files }
  return { read, state, restore }
}

// When to look for new prompts at all. Asked on every change of a chat, which is many times a second while bots work, and
// each look may go through many files. mark() grows with every prompt Orca's journal gets (null: not known, look each
// time): a look follows at once, and again while Claude's own file may still get its line; without one, only every WHOLE_MS.
// shown(): whether anybody looks at the panel. Hidden, the last answer stays; the first question after that looks again.
export const SETTLE_MS = 15000, AGAIN_MS = 1500, WHOLE_MS = 20000
export function createPromptGate({ read, mark = () => null, shown = () => true, clock = Date.now }) {
  let had = null, at = 0, seen = null, until = 0, who = ''
  return opts => {
    const t = clock(), m = mark(), now = opts?.chats ? [...(opts.chats.keys?.() || Object.keys(opts.chats))].join() : ''
    const fresh = had && now === who && !had.more && m !== null && m === seen && t - at < (at < until ? AGAIN_MS : WHOLE_MS)
    if (had && (fresh || !shown())) return had
    if (seen !== null && m !== seen) until = t + SETTLE_MS
    seen = m; at = t; who = now
    return had = read(opts)
  }
}
