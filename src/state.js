// The one state model for the panel (0.5.0; the story line and Open count since 0.5.1; handoff
// wording by message type, one row per running bot and the decision's ask since 0.5.2). Every path that changes the data (the 60 s full
// read, live file or stream changes, the 5 s message poll, pane events) changes the snapshot and
// then calls deriveState(snapshot, now, working) again; nothing else decides what a bot's state is.
// A classic script: the panel loads it with <script>, the tests run it with new Function().
//
// Four axes, each counted on its own unit, and one representative state per bot for its card dot
// and sentence:
//   decision  item  needs_you items (questions to the owner, the person)
//   running   bot   a worker In progress or a busy pane; its task is the linked item's title,
//                   else "Agent running"
//   waiting   item  blocked (only when the wait note says so) / awaiting reply (a request id in the
//                   note, or a question seen in the last 24 h, with no reply) / general /
//                   scheduled (snoozed, or an active automation with a wake time). waitAt is only
//                   used for how long; over 2 h a reply wait or a general wait is emphasised
//                   ("long"), never moved.
//   result    worker  needs check (Failed, Abandoned, Unconfirmed) / Stopped / Completed, within
//                   24 h of its end (else its last state change, else its start: "estimated").
;(function (root) {
  if (!root.BotState?.i18n && typeof require === 'function') { require('./i18n.js'); require('./lang-en.js') }
  const L = root.BotState.i18n
  const DAY = 86400000, LONG = 2 * 3600000
  const OWNER_NAME_MAX = 40
  const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  let activeOwner = ''
  let activeTz = ''
  const dtfCache = new Map()

  // Owner name: strips control chars and newlines, collapses tabs/spaces, trims, caps at 40 chars.
  function normalizeOwnerName(value) {
    if (typeof value !== 'string') return ''
    const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim()
    return Array.from(cleaned).slice(0, OWNER_NAME_MAX).join('').trim()
  }
  function setOwnerName(value) { activeOwner = normalizeOwnerName(value); return activeOwner }
  function getOwnerName() { return activeOwner }

  // The ONE function that builds every owner-name phrase (UI and outgoing bot answers).
  // Plain concatenation only so characters like $& or $1 stay verbatim.
  function ownerText(kind, rawName, arg) {
    const n = normalizeOwnerName(rawName === undefined ? activeOwner : rawName)
    const you = n || L.t('owner.you')
    if (kind === 'name') return you
    if (kind === 'arrow') return you + ' → ' + String(arg ?? '')
    if (kind === 'from') return '← ' + you
    if (kind === 'asked') return L.t('owner.asked', {a:you, b:arg})
    if (['decisionFor','decisionCount','waitingFor','promptsMissing','noPrompts','waitsOn','ownChats'].includes(kind))
      return L.t('owner.' + kind + (n ? 'Named' : ''), {a:n, n:Number(arg)||0, b:arg||L.t('owner.other')})
    if (kind === 'answerSubject') {
      const opt = String(arg?.option ?? '').replace(/\s+/g, ' ').slice(0, 120)
      return (n || 'Your owner') + ' chose "' + opt + '" on #' + arg?.number
    }
    if (kind === 'answerBody') {
      const opt = String(arg?.option ?? '').slice(0, 500)
      const q = String(arg?.question ?? '')
      const numStr = String(arg?.number ?? '')
      return [
        (n || 'Your owner') + ' pressed an option for your item #' + numStr + ' in the Bot Control panel.', '',
        'Question: ' + q, 'Chosen: ' + opt, '',
        'This came from the panel (the Bot Control plugin), not from ' + (n || 'your owner') + ' typing in Orca. Record it on item #' + numStr + ' as ' + (n ? n + "'s" : "your owner's") + " answer and continue. Do not reply to this message: the panel has no mailbox; it reads the item's status."
      ].join('\n')
    }
    return n || L.t('owner.you')
  }

  // Neutralizes IP addresses (IPv4/IPv6) and Tailscale MagicDNS names (*.ts.net) while preserving
  // real human computer names.
  const PLACE_IP_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[?[0-9a-f]*:[0-9a-f:]+\]?)(?::\d+)?$/i
  const PLACE_TS_RE = /\.ts\.net\.?(?::\d+)?$/i
  function safePlaceName(raw, fallback = 'the other Orca') {
    const s = typeof raw === 'string' ? raw.trim() : ''
    if (!s) return fallback
    if (PLACE_IP_RE.test(s) || PLACE_TS_RE.test(s)) return fallback
    return s
  }

  // Matches the names the layout gives the owner and the configured ownerName.
  // Configured ownerName is case-sensitive and rejects surrounding letters, digits, _, /, -, @, or .
  // (allowing a trailing sentence period such as "Waiting for Mina.").
  function isOwnerMention(text, rawName) {
    const t = String(text || '')
    const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // The layout's own names for the owner: a Latin one as a whole word, another script's anywhere (Korean adds its endings).
    if (ownerNames.some(n => new RegExp(/^\w.*\w$|^\w$/.test(n) ? '\\b' + esc(n) + '\\b' : esc(n)).test(t))) return true
    const n = normalizeOwnerName(rawName === undefined ? activeOwner : rawName)
    if (!n) return false
    return new RegExp('(?<![\\p{L}\\p{N}_/\\-@.])' + esc(n) + '(?![\\p{L}\\p{N}_/\\-@]|\\.(?=[\\p{L}\\p{N}_/\\-@.]))', 'u').test(t)
  }

  // ---- Timezone (single source of truth; swappable in tests via setTimeZone) ----
  const SYS_TZ_TTL = 60000
  let sysTz = '', sysTzAt = 0
  function systemTimeZone(now = Date.now()) {
    if (sysTz && now - sysTzAt >= 0 && now - sysTzAt < SYS_TZ_TTL) return sysTz
    try { sysTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { sysTz = 'UTC' }
    sysTzAt = now
    return sysTz
  }
  function timeZone() { return activeTz || systemTimeZone() }
  function setTimeZone(tz) {
    if (!tz) { activeTz = ''; sysTz = ''; sysTzAt = 0; return timeZone() }
    try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); activeTz = String(tz) } catch {}
    return timeZone()
  }
  function getDtf(locale, tz, opts) {
    const k = locale + '|' + tz + '|' + JSON.stringify(opts)
    let f = dtfCache.get(k)
    if (!f) {
      f = new Intl.DateTimeFormat(locale, { ...opts, timeZone: tz })
      if (dtfCache.size > 128) dtfCache.clear()
      dtfCache.set(k, f)
    }
    return f
  }
  // ---- The clock: 24-hour, or 12-hour with am and pm (setClock, the settings) ----
  // An hour in the opts of formatTz follows it; what is put together from tzParts writes its time with hm.
  let h12 = false
  const setClock = v => { h12 = v === '12h' }
  const half = h => h < 12 ? ' am' : ' pm', hm = (h, mi) => h12 ? (h % 12 || 12) + ':' + pad2(mi) + half(h) : pad2(h) + ':' + pad2(mi)
  function formatTz(ms, opts, tz = timeZone(), locale = L.lang === 'en' ? 'en-GB' : L.lang) {
    if (h12 && opts.hour) opts = { ...opts, hour: 'numeric', hourCycle: 'h12' }
    return getDtf(locale, tz, opts).format(new Date(ms))
  }
  function tzLabel(ms = Date.now(), tz = timeZone()) {
    const parts = getDtf('en-US', tz, { timeZoneName: 'short' }).formatToParts(new Date(ms))
    return parts.find(p => p.type === 'timeZoneName')?.value || tz
  }
  function tzParts(ms, tz = timeZone()) {
    const parts = getDtf('en-US', tz, {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ms))
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]))
    const y = Number(p.year), mo = Number(p.month), d = Number(p.day)
    const h = Number(p.hour) % 24, mi = Number(p.minute), s = Number(p.second)
    return { y, mo, d, h, mi, s, m: MON_SHORT[mo - 1] || '', day: Math.floor(Date.UTC(y, mo - 1, d) / DAY) }
  }
  function zonedTimeMs(y, mo, d, h = 0, mi = 0, s = 0, tz = timeZone()) {
    const target = Date.UTC(y, mo - 1, d, h, mi, s)
    let guess = target
    for (let i = 0; i < 3; i++) {
      const p = tzParts(guess, tz)
      const diff = target - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s)
      if (diff === 0) break
      guess += diff
    }
    return guess
  }
  function dayStart(ms, tz = timeZone()) {
    const p = tzParts(ms, tz)
    return zonedTimeMs(p.y, p.mo, p.d, 0, 0, 0, tz)
  }
  function addMonthsInTz(baseMs, n, tz = timeZone()) {
    const g = tzParts(baseMs, tz)
    const y = g.y + Math.floor((g.mo - 1 + n) / 12)
    const m0 = ((g.mo - 1 + n) % 12 + 12) % 12
    const last = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate()
    return zonedTimeMs(y, m0 + 1, Math.min(g.d, last), g.h, g.mi, g.s, tz)
  }
  const pad2 = n => String(n).padStart(2, '0')
  const formatTime = (ms, tz = timeZone()) => ms ? formatTz(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, tz) : ''
  const formatDateTime = (ms, tz = timeZone()) => ms ? formatTz(ms, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, tz) : L.t('ui.unknown')
  const formatMonthDay = (ms, tz = timeZone()) => formatTz(ms, { month: 'short', day: 'numeric' }, tz, L.lang === 'en' ? 'en-US' : L.lang)
  const formatMonthDayTime = (ms, tz = timeZone()) => formatMonthDay(ms, tz) + ' ' + formatTime(ms, tz)
  const formatMd = (ms, tz = timeZone()) => L.lang !== 'en' ? formatMonthDay(ms, tz) : (() => { const p = tzParts(ms, tz); return p.m + ' ' + p.d })()
  const formatMdShort = (ms, tz = timeZone()) => { if (L.lang !== 'en') return formatTz(ms,{month:'numeric',day:'numeric'},tz); const p = tzParts(ms, tz); return p.mo + '/' + p.d }
  const formatHm = (ms, tz = timeZone()) => { const p = tzParts(ms, tz); return L.lang === 'en' ? hm(p.h, p.mi) : formatTime(ms,tz) }
  // As short as it can be, for the foot of a chart: 06, 6 am; 05:30, 5:30 am.
  const formatHour = (ms, tz = timeZone()) => { const p = tzParts(ms, tz); if (L.lang !== 'en') return p.mi ? formatTime(ms,tz) : formatTz(ms,{hour:'2-digit',hourCycle:'h23'},tz); return p.mi ? hm(p.h, p.mi) : h12 ? (p.h % 12 || 12) + half(p.h) : pad2(p.h) }
  const formatMdHm = (ms, tz = timeZone()) => formatMd(ms, tz) + ' ' + formatHm(ms, tz)
  function formatDayLabel(ms, now = Date.now(), tz = timeZone()) {
    const k = t => formatTz(t, { year: 'numeric', month: '2-digit', day: '2-digit' }, tz, 'en-CA')
    const d = k(ms)
    return d === k(now) ? L.t('ui.today') : d === k(dayStart(now, tz) - 1000) ? L.t('ui.yesterday') : formatTz(ms, { weekday: 'short', month: 'short', day: 'numeric' }, tz)
  }
  function formatChipTime(ms, tz = timeZone()) {
    const p = tzParts(ms, tz)
    if (L.lang !== 'en') return formatMdHm(ms,tz)
    return pad2(p.mo) + '-' + pad2(p.d) + ' ' + hm(p.h, p.mi)
  }
  const PRIORITY = ['decision', 'attention', 'blocked', 'reply', 'running', 'waiting', 'scheduled', 'idle']
  // A wait note that says outright that work cannot go on. Nothing is "blocked" by time alone.
  const BLOCKED = /(막힘|막혔|막혀|진행 ?불가|진행할 수 없|못 하고 있|\bblocked\b|\bblocker\b|cannot proceed|can't proceed|can not proceed|unable to proceed|stuck)/i
  const CHECK = ['Failed', 'Abandoned', 'Unconfirmed']
  const RESULT_WORD = {Failed: 'failed', Abandoned: 'abandoned', Unconfirmed: 'unconfirmed'}
  const LINK_STATE = {completed: 'Completed', succeeded: 'Completed', failed: 'Failed', stopped: 'Stopped', abandoned: 'Abandoned'}
  const CLOSED_ITEM = new Set(['done', 'canceled', 'cancelled'])
  const ITEM_STATUS_WORD = {done: 'Done', canceled: 'Canceled', cancelled: 'Canceled'}

  const extraOf = item => (item && typeof item[6] === 'object' && item[6]) || {}
  const num = v => typeof v === 'number' && isFinite(v) ? v : 0
  const toMs = t => typeof t === 'number' && isFinite(t) ? t : (typeof t === 'string' && t ? Date.parse(t) || 0 : 0)

  // 0.6.2 / 0.9.9: ONE resolver for a worker's outcome, shared by worker.mjs (full read and live
  // changes) and state.js (deriveState/deriveTasks: Work rows, Needs you, card ✕, group chips,
  // hover card, and timeline).
  // 1. Newest fact: when the item link and Orca's worker state disagree about a settled dispatch,
  //    the one recorded later wins (link.settledAt vs ownAt).
  // 2. Explicit hand-on chain (`next`): follow handedOnTo / followUpOf / priorOwnerDispatchIds /
  //    link.latest to its end. A chain ending in Completed or In progress -> "Handed on".
  // 3. Same-item later worker (`siblings`, without needing a chain): another worker on the same
  //    item that started later and is Completed, or is currently In progress -> "Handed on".
  // 4. Closed item (`itemStatus`): if the linked item is Done or Canceled (and no later worker
  //    superseded it) -> "Resolved".
  // Otherwise a failure (Failed, Abandoned, Unconfirmed) stays as-is.
  function resolveWorker(id, own, opts) {
    const {next = null, statusOf = null, link = null, ownAt = 0, start = 0, end = 0, siblings = null, itemStatus = ''} = opts || {}
    let status = own
    const fromLink = link && LINK_STATE[link.state]
    const linkAt = toMs(link && link.settledAt)
    if (fromLink && fromLink !== status && status !== 'In progress' && linkAt > (Number(ownAt) || 0)) status = fromLink
    if (!CHECK.includes(status)) return {status, final: id}
    let at = id
    if (next && typeof next.has === 'function') {
      const seen = new Set([id])
      while (next.has(at) && !seen.has(next.get(at))) { at = next.get(at); seen.add(at) }
      if (at !== id) {
        const endSt = typeof statusOf === 'function' ? statusOf(at) : ''
        if (endSt === 'Completed' || endSt === 'In progress') return {status: 'Handed on', final: at}
      }
    }
    const myStart = toMs(start), myEnd = toMs(end) || linkAt || (Number(ownAt) || 0)
    if (Array.isArray(siblings) && siblings.length) {
      let handTo = null
      for (const s of siblings) {
        if (!s || (s.id && id && s.id === id)) continue
        const st = s.status
        const sStart = toMs(s.start), sEnd = toMs(s.end)
        if (st === 'Completed' && sStart > myStart && !(sEnd && myEnd && sEnd <= myEnd)) { handTo = s.id || at; break }
        if (st === 'In progress' && (sStart > myStart || !sStart || !myStart)) { handTo = s.id || at; break }
      }
      if (handTo !== null) return {status: 'Handed on', final: handTo}
    }
    const normItem = typeof itemStatus === 'string' ? itemStatus.toLowerCase().replaceAll('-', '_') : ''
    if (CLOSED_ITEM.has(normItem)) return {status: 'Resolved', final: at}
    return {status, final: at}
  }

  // Human-readable failure history line for hover card, detail panel and Work rows, e.g.
  // "1 worker failed, resolved (item #11 Done)" or "1 worker failed, handed on (item #11 Done)".
  function resolvedSummary(list) {
    const arr = Array.isArray(list) ? list.filter(Boolean) : []
    if (!arr.length) return ''
    const rawKinds = [...new Set(arr.map(w => w.rawStatus || 'Failed'))]
    const failure = L.t('summary.' + (rawKinds.length === 1 ? rawKinds[0] : 'Failed'), {n:arr.length})
    const hand = arr.every(w => w.status === 'Handed on')
    const nums = [...new Set(arr.map(w => w.number).filter(n => n != null && n !== ''))]
    let ctx = ''
    if (nums.length === 1) {
      const st = ITEM_STATUS_WORD[String(arr[0].itemStatus || '').toLowerCase()] || ''
      ctx = L.t('summary.item', {id:nums[0], state:st ? ' ' + L.status(st) : ''})
    }
    return L.t(hand ? 'summary.handed' : 'summary.resolved', {failure,ctx})
  }

  // ---- One row per worker ----
  // Orca keeps one link for a worker and its follow-ups (first and latest dispatch). The snapshot has a row for both,
  // and an ended pair carries the link's one end and report twice: the same work, listed and counted twice. Such a
  // pair is one worker here, before any view counts it: the row the item links (it has the first start) stays.
  // Same item, state and end to the millisecond; not when the items link both (two workers). With no report to
  // compare, only when one of the two is linked.
  function oneRowPerWorker(items, workers) {
    const linked = new Set(), kept = [], at = new Map()
    for (const i of items) for (const l of extraOf(i).links || []) if (l && l.id) linked.add(l.id)
    for (const w of workers) {
      const on = !!w[8] && linked.has(w[8])
      const key = w[8] && w[6] && w[3] !== 'In progress' ? JSON.stringify([w[0], w[1], w[3], w[6], w[5] || '']) : ''
      const twin = key ? (at.get(key) || []).find(k => {
        const o = kept[k], oOn = linked.has(o[8])
        return o[8] !== w[8] && !(on && oOn) && (w[5] || on !== oOn)
      }) : undefined
      if (twin === undefined) { if (key) at.set(key, [...(at.get(key) || []), kept.length]); kept.push(w); continue }
      const o = kept[twin]
      if (on || !linked.has(o[8]) && num(w[4]) < num(o[4])) kept[twin] = w
    }
    return kept
  }

  // ---- Which worker works on which items ----
  // One worker can be linked to several items (orca bot item link): every one of them lists it in its links,
  // while the worker's own row carries one item number. Both are put together here, once per read; every view
  // reads the result (a worker row's items[], a task's runs and live) and never compares item numbers itself.
  //   itemsOf(w)   the items a worker row works on: its own number's item first, then the others in list order
  //   workersOf(k) the workers of item 'bot#n': its links first, then rows with its number. {id, row, link}
  const itemKeyOf = (bot, n) => bot + '#' + n
  function linkWorkers(items, workers) {
    const metas = new Map(), byWorker = new Map(), byItem = new Map(), rows = new Map()
    const join = (id, meta, link) => {
      if (id) {
        if (!byWorker.has(id)) byWorker.set(id, [])
        if (!byWorker.get(id).includes(meta)) byWorker.get(id).push(meta)
      }
      if (!byItem.has(meta.key)) byItem.set(meta.key, new Map())
      const m = byItem.get(meta.key)
      if (id && !m.has(id)) m.set(id, {id, row: rows.get(id) || null, link})
    }
    for (const w of workers) if (w[8]) rows.set(w[8], w)
    for (const i of items) {
      const [bot, n, status, title] = i, x = extraOf(i), meta = {bot, number: n, status, title, extra: x, key: itemKeyOf(bot, n)}
      metas.set(meta.key, meta)
      for (const l of x.links || []) if (l && l.id) join(l.id, meta, l)
    }
    for (const w of workers) { const own = metas.get(itemKeyOf(w[0], w[1])); if (own) join(w[8], own, null) }
    return {
      itemsOf(w) {
        const own = metas.get(itemKeyOf(w[0], w[1])), all = byWorker.get(w[8]) || []
        return own ? [own, ...all.filter(m => m !== own)] : all.slice()
      },
      workersOf: key => [...(byItem.get(key) || new Map()).values()]
    }
  }

  // 0.15.5: a worker In progress whose own turn is over and that waits for a command it started: since when, else null.
  // It still counts as working; beside the count it is the "+2" of "9 Workers +2". Read from a worker row's [9].wait and an
  // unlinked row's [3]; a value that is no time shows the worker as running, as before.
  const waitSince = v => typeof v === 'number' && isFinite(v) && v > 1e12 ? v : null
  // How a count of workers reads. all: every one In progress, held: those of them that wait. text: what stands on the
  // screen (plus is its faint part), say: the same in words, for tooltips and screen readers.
  function workerWords(all, held = 0, lower = false) {
    const on = Math.max(0, all - held), main = L.count(lower ? 'workerLow' : 'worker', on), plus = held ? '+' + L.number(held) : ''
    return {main, plus, text: main + (plus && ' ' + plus), say: held ? L.t(on ? 'workers.both' : 'workers.held', {n:on,h:held}) : main}
  }
  // Distinct workers In progress among rows, tasks' runs and unlinked runs, and how many of them wait.
  function countLive(active, tasks, loose) {
    const live = new Map(), add = (id, wait) => live.set(id, live.get(id) || wait || null)
    for (const w of active) add(w.id || w.key, w.wait)
    for (const t of tasks) for (const r of t.runs || []) if (!r.foreign && r.status === 'In progress') add(r.id, r.wait)
    for (const w of loose) add(w.id, w.wait)
    return {workers: live.size, held: [...live.values()].filter(Boolean).length}
  }
  // When all of these wait: since when the first of them does. Else null.
  const allWait = list => list.length && list.every(w => w.wait) ? Math.min(...list.map(w => w.wait)) : null

  // A worker row: [bot, item number, title, status, startedAt, subject, endedAt, timeSource, id, more].
  // more: what else is known of it. A failure since settled: {raw, itemStatus, report}; In progress: {wait, quiet}.
  // Its time for the 24 h window and for display: when it ended, else its last state change, else
  // when it started ("estimated").
  function workerTime(w) {
    const ended = num(w[6]), start = num(w[4])
    if (w[3] === 'In progress') return {at: start, estimated: false}
    if (ended) return {at: ended, estimated: false, source: w[7] || 'ended'}
    return {at: start, estimated: true, source: 'started'}
  }

  function classifyWait(item, now) {
    const x = extraOf(item), note = String(x.note || '')
    if (BLOCKED.test(note)) return 'blocked'
    if (x.request && x.request.id && !x.request.answered) return 'reply'
    if (num(x.snoozedUntil) > now || num(x.wakesAt) > now) return 'scheduled'
    return 'waiting'
  }

  // The projects shown and their groups, as the layout says (layout.js table). One set of tables, filled in place, so whoever
  // holds them always reads the current ones. Without a layout there is only Shared: every bot that is in no project.
  const PROJECTS = [], PROJECT_META = {}, PROJECT_GROUPS = {}
  let ownerNames = []
  function useLayout(table, names = []) {
    for (const o of [PROJECT_META, PROJECT_GROUPS]) for (const k of Object.keys(o)) delete o[k]
    PROJECTS.splice(0, PROJECTS.length, ...table.map(p => p.id))
    for (const {groups, ...p} of table) { PROJECT_META[p.id] = p; PROJECT_GROUPS[p.id] = groups }
    ownerNames = names
  }
  useLayout([{id: 'shared', title: 'Shared', short: 'Shared', groups: []}])
  const SIDE_ORDER = {left: 0, center: 1, right: 2}
  const metaOf = (snap, bot) => (snap && snap.meta && typeof snap.meta === 'object' && snap.meta[bot]) || null
  function projectOf(bot, meta) {
    const m = meta && typeof meta === 'object' ? meta[bot] : null
    return m && Object.hasOwn(PROJECT_META, m.project) ? m.project : 'shared'
  }
  function groupOf(bot, meta) {
    const m = meta && typeof meta === 'object' ? meta[bot] : null
    return m && typeof m.group === 'string' && m.group ? m.group : 'ungrouped'
  }
  // The cell's line about the bot's work, never about the bot: "1 worker failed", not "1 failed".
  function workSentence(state, k, ownerName) {
    if (state === 'decision') return ownerText('decisionCount', ownerName, k.d.length)
    if (state === 'attention') {
      const kinds = [...new Set(k.a.map(x => x.status))]
      return L.t('summary.' + (kinds.length === 1 ? kinds[0] : 'check'), {n:k.a.length})
    }
    const list = {blocked:k.b,reply:k.r,waiting:k.w,scheduled:k.s}[state]
    return list ? L.t('summary.' + state, {n:list.length}) : ''
  }
  // Characters that turn the direction of the text or draw nothing go (joiners stay: emoji and some scripts need them).
  const maskWords = value => String(value || '').replace(/[\p{Bidi_Control}\u00ad\u180e\u200b\u2060-\u2064\u206a-\u206f\ufeff]/gu, '')
  .replace(/(?:file:\/\/|\/Users\/)\S+/g,'[local file]')
  .replace(/\b(?:Bearer\s+\S+|(?:gh[pousr]_|github_pat_|xox[baprs]-|sk-)[\w-]{12,}|(?:api[_-]?key|password|secret|token)\s*[:=]\s*\S+)/gi,'[redacted]')
  // Option labels are sent as text. If the panel cannot show that text
  // unambiguously, keep only the link to the original item.
  function unclearDecision(question, options, context) {
    const hidden = s => typeof s !== 'string' || maskWords(s) !== s ||
      /\[(?:redacted|local file)\]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u2060\ufeff]/iu.test(s)
    if (!Array.isArray(options || []) || hidden(question || '') || hidden(context || '')) return true
    const list = options || []
    const prompts = new Set()
    for (const group of list) {
      if (!Array.isArray(group?.options) || hidden(group.prompt || '') || group.prompt?.length > 300) return true
      if (group.options.length && (!String(group.prompt || question || '').trim() || (!group.prompt && question?.length > 600))) return true
      if (list.length > 1) {
        const pk = questionHead(group.prompt || '').normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').replace(/\s+/g, ' ').trim()
        if (!pk || prompts.has(pk)) return true
        prompts.add(pk)
      }
      const seen = new Set()
      for (const label of group.options) {
        if (hidden(label) || label.length > 200) return true
        // Compare the visible forms within each question, never send this comparison key.
        const key = label.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu,'').replace(/\s+/g,' ').trim()
        if (!key || seen.has(key)) return true
        seen.add(key)
      }
    }
    return false
  }
  // Canonical Orca bot-item event ID (shared/bots/items/bot-items.js: botItemEventId = id => "e" + id).
  // Normalizes CLI "e501" and SQLite numeric 501 / "501" to the same canonical "e501".
  function normalizeEventId(raw) {
    if (raw === null || raw === undefined) return ''
    const s = String(raw).trim()
    if (!s) return ''
    const m = /^e?(\d+)$/i.exec(s)
    if (m) return 'e' + m[1].replace(/^0+(?=\d)/, '')
    return s.slice(0, 128)
  }
  function decisionRow(i) {
    if (i[2] !== 'needs_you') return i
    const x = extraOf(i)
    if (!x.outside && !unclearDecision(i[4], x.options, x.context)) return i
    return [...i.slice(0,4), '', i[5], {...x, outside:true, options:[], context:''}]
  }
  // A decision its owner put off in this Orca (snap.putOff, from the panel: "bot#n" -> until). It is still open there; here it is
  // on an axis of its own, so no count, line or list of decisions has it until it comes back.
  // Is it still the question that was put off? The time it was asked tells; where that is not known on both sides, any change of the item
  // ends it: rather too early than a new question that nobody sees. For the panel and the status bar alike.
  const stillPutOff = (row, q) => row.asked && q.asked ? row.asked === q.asked : !!row.changed && row.changed === q.changed
  const laterOf = (snap, i) => i[2] === 'needs_you' && snap && snap.putOff && num(snap.putOff[i[0] + '#' + i[1]]) || null
  function deriveState(snap, now, working) {
    if (snap?.items) snap = {...snap, items:snap.items.map(decisionRow)}
    now = now || Date.now()
    const bots = (snap && snap.bots) || []
    const items = (snap && snap.items) || []
    const workers = oneRowPerWorker(items, (snap && snap.workers) || [])
    const flows = (snap && snap.flows) || []
    const busy = working instanceof Set ? working : new Set(working || [])
    const out = {decisions: [], attention: [], blocked: [], replies: [], running: [], waiting: [], scheduled: [],
      putOff: [], stopped: [], completed: [], resolved: [], active: [], inProgress: [], recent: [], byBot: {}, summary: {}}

    for (const i of items) {
      const [bot, n, status, title, question, token] = i, x = extraOf(i)
      const key = 'i:' + bot + '#' + n
      const later = laterOf(snap, i)
      if (later) out.putOff.push({key: 'd:' + bot + '#' + n, bot, number: n, title, until: later})
      else if (status === 'needs_you') {
        // 0.10.4 answer: where an answer the owner pressed on the board stands (snap.answering, from the panel):
        // sending | sent (its bot has it) | late (3 min on, nothing changed) | failed. The item still waits in
        // Orca until its bot records it; a sent one just no longer waits for the owner.
        const answer = (snap && snap.answering && snap.answering[bot + '#' + n]) || null
        const evId = normalizeEventId(x.eventId)
        out.decisions.push({key: 'd:' + bot + '#' + n, answer, bot, number: n, title, ...(x.outside ? {outside:true} : {}), ...(evId ? {eventId: evId} : {}), ...(x.partiallyAnswered ? {partiallyAnswered: true} : {}), question: question || '', token: token || null,
          options: Array.isArray(x.options) ? x.options : [], context: String(x.context || ''), chat: x.chat || null, at: num(x.updatedAt) || null})
      } else if (status === 'in_progress') {
        out.inProgress.push({key, bot, number: n, title, at: num(x.updatedAt) || null})
      } else if (status === 'waiting') {
        const kind = classifyWait(i, now), since = num(x.waitAt) || null
        const row = {key, bot, number: n, title, note: String(x.note || ''), since}
        if (kind === 'blocked') out.blocked.push(row)
        else if (kind === 'reply') out.replies.push({...row, key: 'r:' + x.request.id, item: key, request: x.request.id,
          peer: x.request.peer || null, observed: false, long: !!since && now - since >= LONG})
        else if (kind === 'scheduled') out.scheduled.push({...row, wakesAt: Math.max(num(x.snoozedUntil), num(x.wakesAt)) || null})
        else out.waiting.push({...row, long: !!since && now - since >= LONG})
      }
    }
    // Questions between bots with no reply, not already counted through an item's note. 0.6.1: from
    // the worker's asks (7 days, with the text and what settled them) when it sent them, else the
    // 24 h flows. A settled question no longer waits: it leaves the count and the bot's state and is
    // kept apart (settledAsks) for 24 h after it was settled. Over 24 h and still open: stale.
    const known = new Set(out.replies.map(r => r.request))
    const replied = new Set(flows.filter(f => f.kind === 3 && f.re).map(f => f.re))
    const asks = Array.isArray(snap && snap.asks) ? snap.asks : null
    out.settledAsks = []
    const askRow = (f, extra) => ({key: 'r:' + f.id, bot: f.a, peer: f.b, title: f.title, request: f.id, since: f.time,
      observed: true, long: now - f.time >= LONG, stale: now - f.time >= DAY, item: null, body: String(f.body || ''),
      after: Array.isArray(f.after) ? f.after : [], settled: f.settled || null, ...extra})
    if (asks) for (const f of asks) {
      if (!f || !f.id || known.has(f.id) || replied.has(f.id)) continue
      known.add(f.id)
      if (f.settled) { if (now - (f.settled.at || f.time) < DAY) out.settledAsks.push(askRow(f, {stale: false})) }
      else out.replies.push(askRow(f))
    }
    else for (const f of flows) {
      if (f.kind !== 1 || f.answered || replied.has(f.id) || known.has(f.id) || now - f.time >= DAY) continue
      known.add(f.id)
      out.replies.push(askRow(f))
    }
    out.settledAsks.sort((a, b) => (b.settled.at || 0) - (a.settled.at || 0))

    // 0.9.9: each item's workers once, so deriveState and deriveTasks both run the ONE resolveWorker.
    const links = linkWorkers(items, workers), siblingsByItem = new Map()
    const addSibling = (k, s) => {
      if (!k || !s) return
      let list = siblingsByItem.get(k)
      if (!list) { list = []; siblingsByItem.set(k, list) }
      if (s.id) {
        const idx = list.findIndex(x => x.id === s.id)
        if (idx >= 0) { if (s.fromWorker) list[idx] = s; return }
      }
      list.push(s)
    }
    for (const i of items) {
      const ik = itemKeyOf(i[0], i[1])
      for (const {id, link: l} of links.workersOf(ik)) {
        const lst = l && LINK_STATUS[l.state] || ''
        if (lst) addSibling(ik, {id, status: lst, start: num(l.startedAt), end: num(l.settledAt), fromWorker: false})
      }
    }
    for (const w of workers) {
      const on = links.itemsOf(w).map(m => m.key)
      for (const k of on.length ? on : [itemKeyOf(w[0], w[1])]) addSibling(k, {id: w[8] || null, status: w[3], start: num(w[4]), end: num(w[6]), fromWorker: true})
    }

    const resolvedWorkers = new Map()
    for (const w of workers) {
      const t = workerTime(w)
      const meta = w[9] && typeof w[9] === 'object' ? w[9] : null
      const on = links.itemsOf(w), linked = on[0] || null
      const itemKey = linked ? linked.key : itemKeyOf(w[0], w[1])
      const itemStatus = linked ? linked.status : (meta && meta.itemStatus) || ''
      const siblings = siblingsByItem.get(itemKey) || []
      const res = resolveWorker(w[8] || '', w[3], {start: num(w[4]), end: num(w[6]), siblings, itemStatus})
      const status = res.status
      const rawStatus = (status === 'Handed on' || status === 'Resolved')
        ? (CHECK.includes(meta && meta.raw) ? meta.raw : CHECK.includes(w[3]) ? w[3] : 'Failed')
        : status
      const said = pick => { for (const m of on) { const v = pick(m.extra); if (v) return v } return '' }
      const report = (meta && meta.report) || said(x => (x.links || []).find(l => l && l.id === w[8])?.report) ||
        said(x => (x.events || []).find(e => e && e.kind === 'report' && e.dispatch === w[8] && e.text)?.text) || w[5] || ''
      // What a running worker was asked: its row's second text is the task's title until a report is in. An ended row's
      // is its report (or cannot be told from one), so an ended worker has no task title here.
      const reported = on.some(m => (m.extra.links || []).some(l => l && l.report === w[5]) || (m.extra.events || []).some(e => e && e.kind === 'report' && e.text === w[5]))
      const task = status === 'In progress' && w[5] && !reported ? w[5] : ''
      const row = {key: 'w:' + (w[8] || w[0] + '#' + w[1] + '@' + w[4]), id: w[8] || null, bot: w[0], number: w[1],
        items: on.map(m => ({key: 'i:' + m.key, bot: m.bot, number: m.number, title: m.title, status: m.status})), title: w[2] || L.t('work.agentRunning'), status, rawStatus, itemStatus: itemStatus || null, subject: w[5] || report || '', task,
        report, start: num(w[4]) || null, at: t.at || null, estimated: t.estimated,
        ...(meta?.noReport?{noReport:true}:{}),...(meta?.quietMinutes?{quietMinutes:meta.quietMinutes}:{}),
        wait: status === 'In progress' ? waitSince(meta && meta.wait) : null, quiet: status === 'In progress' && !!(meta && meta.quiet)}
      if (w[8]) resolvedWorkers.set(w[8], row)
      if (status === 'In progress') { out.active.push(row); continue }
      if (!t.at || now - t.at >= DAY) continue
      if (CHECK.includes(status)) out.attention.push(row)
      else if (status === 'Resolved' || status === 'Handed on') out.resolved.push(row)
      else if (status === 'Stopped') out.stopped.push(row)
      else if (status === 'Completed') out.completed.push(row)
    }

    // Running is per bot: who is working now, and on what.
    const runners = new Set(busy)
    for (const w of out.active) runners.add(w.bot)
    for (const bot of [...runners].sort()) {
      if (!bots.includes(bot)) continue
      const mine = out.active.filter(w => w.bot === bot)
      const titles = [...new Set(mine.map(w => w.title))]
      out.running.push({key: 'run:' + bot, bot, title: titles[0] || L.t('work.agentRunning'), more: Math.max(0, titles.length - 1),
        since: mine.length ? Math.min(...mine.map(w => w.start || now)) : null, workers: mine.length, wait: allWait(mine), known: titles.length > 0})
    }

    const byTime = (a, b) => (b.at || b.since || 0) - (a.at || a.since || 0)
    out.decisions.sort(byTime); out.attention.sort(byTime); out.stopped.sort(byTime); out.completed.sort(byTime); out.resolved.sort(byTime)
    out.blocked.sort((a, b) => (a.since || 0) - (b.since || 0)); out.replies.sort((a, b) => (a.since || 0) - (b.since || 0))
    out.waiting.sort((a, b) => (a.since || 0) - (b.since || 0)); out.scheduled.sort((a, b) => (a.wakesAt || 0) - (b.wakesAt || 0))
    out.recent = flows.slice().sort((a, b) => b.time - a.time).slice(0, 30)
      .map(f => ({key: 'm:' + f.id, id: f.id, bot: f.a, peer: f.b, kind: f.kind, title: f.title, at: f.time}))

    for (const bot of bots) {
      const mine = list => out[list].filter(r => r.bot === bot)
      const d = mine('decisions'), a = mine('attention'), b = mine('blocked'), r = mine('replies'), run = mine('running'),
        w = mine('waiting'), s = mine('scheduled')
      const state = d.length ? 'decision' : a.length ? 'attention' : b.length ? 'blocked' : r.length ? 'reply' :
        run.length ? 'running' : w.length ? 'waiting' : s.length ? 'scheduled' : 'idle'
      let sentence = ''
      if (state === 'decision') sentence = L.count('decision',d.length)
      else if (state === 'attention') {
        const kinds = [...new Set(a.map(x => x.status))]
        sentence = kinds.length === 1 ? L.lang === 'en' ? a.length + ' ' + RESULT_WORD[kinds[0]] : L.t('summary.'+kinds[0], {n:a.length}) : L.t('summary.check', {n:a.length})
      } else if (state === 'blocked') sentence = L.t('work.list.blocked')
      else if (state === 'reply') sentence = L.t('state.reply') + (r.length > 1 ? ' · ' + r.length : '')
      else if (state === 'running') sentence = run[0].title
      else if (state === 'waiting') sentence = L.t('work.wait.none')
      else if (state === 'scheduled') sentence = L.t('work.sections.scheduled')
      // 0.6.1: ACTIVE, defined once. A bot is active when its own chat works (a busy pane, or the live
      // busy list) or a worker it started runs. It is the bot's own state, apart from the state of its
      // work (work: the most urgent of decision / needs check / blocked / reply / waiting / scheduled).
      // The Work tab's running rows and header indicator, the Bots cell, its group and the summary all
      // read it from here.
      // Workers no item links count too, when Orca says whose run they are (snap.unlinked).
      // held: how many of them wait for a command. A bot with only such workers is active all the same.
      const waits = [...out.active.filter(x => x.bot === bot).map(x => x.wait), ...((snap && snap.unlinked) || []).filter(u => u && u[1] === bot).map(u => waitSince(u[3]))]
      const workersNow = waits.length, held = waits.filter(Boolean).length, chatNow = busy.has(bot)
      const active = chatNow || workersNow > 0 ? {chat: chatNow, workers: workersNow, ...(held ? {held} : {})} : null
      const rb = snap && snap.remoteBots && snap.remoteBots[bot]
      let remote = null
      if (rb && typeof rb === 'object') {
        let lastSeen = num(rb.lastSeen) || null
        for (const f of flows) {
          if ((f.a === bot || f.b === bot) && num(f.time) > (lastSeen || 0)) lastSeen = num(f.time)
        }
        remote = {where: safePlaceName(rb.where, L.t('owner.other')), lastSeen, ...(num(rb.asOf) ? {asOf: num(rb.asOf)} : {}), ...(rb.cachedLive ? {cachedLive: true} : {}), ...(rb.unasked ? {unasked: true} : {})}
      }
      const ownerName = snap && snap.ownerName !== undefined ? snap.ownerName : activeOwner
      out.byBot[bot] = {state, sentence, work: workSentence(state, {d, a, b, r, w, s}, ownerName), long: state === 'reply' && r.some(x => x.long),
        active, running: active, remote, unread: !!(snap && snap.unread && snap.unread[bot]), unreadItems: !!(snap && snap.unread && (snap.unread[bot] || []).includes('items')),
        counts: {decisions: d.length, handed: d.filter(x => x.answer === 'sent').length, attention: a.length, blocked: b.length, replies: r.length, running: run.length, waiting: w.length, scheduled: s.length}}
    }
    out.runningBots = out.running.map(r => r.bot).sort()
    out.activeBots = bots.filter(b => out.byBot[b] && out.byBot[b].active).sort()
    // A group is active when one of its bots is; its status is the single most urgent state across its bots.
    out.groups = {}
    for (const bot of bots) {
      const g = groupOf(bot, snap && snap.meta)
      const e = out.groups[g] || (out.groups[g] = {bots: [], active: 0})
      e.bots.push(bot); if (out.byBot[bot].active) e.active++
    }
    out.summary = {decisions: out.decisions.length, attention: out.attention.length, blocked: out.blocked.length,
      replies: out.replies.length, running: out.running.length}
    return deriveTasks(snap, now, out, busy, bots, resolvedWorkers, siblingsByItem, links)
  }

  // ---- Tasks: one row per item, its confirmed events and where it stands now ----
  // A task's state is still the four axes; the rank only orders the list:
  // decision > needs check > blocked > running > awaiting reply > in progress (open, nothing running) >
  // waiting > scheduled > planned > done. Running means a worker or the bot's own agent runs now, as
  // on the bot's card; an item Orca has in progress with nothing running is "open".
  const RANK = {decision: 0, attention: 1, blocked: 2, running: 3, reply: 4, open: 5, waiting: 6, scheduled: 7, putoff: 7.5, planned: 8, done: 9, canceled: 10}
  const STATE_LABEL = L.bind({
    "decision": "state.decision",
    "attention": "state.attention",
    "blocked": "work.list.blocked",
    "running": "work.sections.running",
    "reply": "state.reply",
    "open": "state.open",
    "waiting": "work.wait.none",
    "scheduled": "work.sections.scheduled",
    "putoff": "later.title",
    "planned": "state.planned",
    "done": "state.done",
    "canceled": "work.canceled.none"
  })
  const LINK_STATUS = {completed: 'Completed', succeeded: 'Completed', failed: 'Failed', stopped: 'Stopped', abandoned: 'Abandoned', working: 'In progress'}
  const EVENT_LABEL = L.bind({
    "created": "work.created.none",
    "start": "work.start.none",
    "handoff": "event.handoff",
    "question": "event.question",
    "answer": "event.answer",
    "report": "event.report",
    "wait": "work.wait.none",
    "done": "state.done",
    "canceled": "work.canceled.none",
    "Completed": "event.Completed",
    "Failed": "event.Failed",
    "Stopped": "event.Stopped",
    "Abandoned": "event.Abandoned",
    "Unconfirmed": "event.Unconfirmed",
    "Handed on": "work.Handed on.one",
    "Resolved": "work.Resolved.one"
  })

  const CLOSED = ['done', 'canceled']
  // The shape of a snapshot and its rows. Raise it when a row changes its places: a map saved with another number is not used.
  const SCHEMA = 2

  // ---- The story line: what happened, in time order, as short sentences ----
  // Events in a row with the same kind, the same actor and the same recipient read as one step
  // ("Ops instructed the worker 4 times"). Oldest first; the last step is the newest.
  function story(events) {
    const steps = []
    for (const e of events) {
      const last = steps[steps.length - 1], v = variant(e)
      if (last && last.kind === e.kind && last.variant === v && last.actor === (e.actor || '') && last.to === (e.to || '') && last.outcome === (e.outcome || '')) {
        last.n++; last.at = e.at; last.text = e.text || ''; last.worker = e.worker || ''
      } else steps.push({kind: e.kind, variant: v, actor: e.actor || '', to: e.to || '', outcome: e.outcome || '', n: 1, at: e.at, text: e.text || '', worker: e.worker || ''})
    }
    return steps
  }
  // A handoff's wording follows who it went to and what it says. To another bot: the job moved
  // ("handed off to X"). To the item's own worker: an instruction, or added scope only when the
  // message says it widens the work ("scope", "범위 추가"). Nothing else is read as scope.
  const SCOPE = /\bscope\b|범위\s*(?:추가|확장|변경|조정)|추가\s*범위|추가\s*작업/i
  function variant(e) {
    if (e.kind !== 'handoff') return ''
    if (e.to === 'Worker') return SCOPE.test(String(e.text || '')) ? 'scope' : 'instruct'
    return 'bot'
  }
  // Every sentence frame in one table, so the panel's language can change in one place. {a} is who
  // did it, {b} to whom, {n} how many, {x} a repeat mark (" ×4", empty for one), {o} an outcome.
  // A frame is picked by the step's kind, then the most specific variant that has what it needs.
  // Item titles, message subjects and questions are never translated: they show as written.
  const STRINGS = L.bind({
    "list": {"map": "work.list.map", "list": "work.list.list", "view": "work.list.view", "find": "work.list.find", "search": "work.list.search", "answer": "work.list.answer", "working": "work.list.working", "stuck": "work.list.stuck", "open": "work.list.open", "expand": "work.list.expand", "details": "work.list.details", "reply": "work.list.reply", "empty": "work.list.empty", "ungrouped": "work.list.ungrouped", "blocked": "work.list.blocked", "waiting": "work.list.waiting", "silent": "work.list.silent", "home": "work.list.home", "now": "work.list.now", "quiet": "work.list.quiet", "headings": ["work.list.headings.0", "work.list.headings.1", "work.list.headings.2", "work.list.headings.3", "work.list.headings.4", "work.list.headings.5"], "look": "work.list.look", "compact": "work.list.compact", "detailed": "work.list.detailed", "first": "work.list.first", "compactHelp": "work.list.compactHelp", "detailedHelp": "work.list.detailedHelp", "firstHelp": "work.list.firstHelp", "prompts": "work.list.prompts", "promptsUsage": "work.list.promptsUsage"},
    "repeat": "work.repeat",
    "created": {"a": "work.created.a", "none": "work.created.none"},
    "start": {"a": "work.start.a", "aN": "work.start.aN", "none": "work.start.none", "noneN": "work.start.noneN"},
    "handoffScope": {"a": "work.handoffScope.a", "none": "work.handoffScope.none"},
    "handoffWorker": {"a": "work.handoffWorker.a", "none": "work.handoffWorker.none"},
    "handoffBot": {"ab": "work.handoffBot.ab", "a": "work.handoffBot.a", "b": "work.handoffBot.b", "none": "work.handoffBot.none"},
    "question": {"ab": "work.question.ab", "a": "work.question.a", "none": "work.question.none"},
    "answer": {"ab": "work.answer.ab", "a": "work.answer.a", "b": "work.answer.b", "none": "work.answer.none"},
    "report": {"one": "work.report.one", "many": "work.report.many"},
    "reportOther": {"one": "work.reportOther.one", "many": "work.reportOther.many"},
    "Completed": {"one": "work.Completed.one", "many": "work.Completed.many"},
    "Failed": {"one": "work.Failed.one", "many": "work.Failed.many"},
    "Stopped": {"one": "work.Stopped.one", "many": "work.Stopped.many"},
    "Abandoned": {"one": "work.Abandoned.one", "many": "work.Abandoned.many"},
    "Unconfirmed": {"one": "work.Unconfirmed.one", "many": "work.Unconfirmed.many"},
    "Handed on": {"one": "work.Handed on.one", "many": "work.Handed on.many"},
    "Resolved": {"one": "work.Resolved.one", "many": "work.Resolved.many"},
    "wait": {"a": "work.wait.a", "none": "work.wait.none"},
    "done": {"a": "work.done.a", "none": "work.done.none"},
    "canceled": {"a": "work.canceled.a", "none": "work.canceled.none"},
    "other": {"a": "work.other.a", "none": "work.other.none"},
    "worker": "work.worker",
    "agentTitle": "work.agentTitle",
    "agentLine": "work.agentLine",
    "agentRunning": "work.agentRunning",
    "held": "work.held",
    "heldShort": "work.wait.none",
    "agentDetail": "work.agentDetail",
    "workerTitle": "work.workerTitle",
    "workerLine": "work.workerLine",
    "workerLineNone": "work.workerLineNone",
    "noBot": "work.noBot",
    "noEvents": "work.noEvents",
    "loadingEvents": "work.loadingEvents",
    "storyTip": "work.storyTip",
    "askOptions": "work.askOptions",
    "askRecommended": "work.askRecommended",
    "askMore": "work.askMore",
    "moreButton": "work.moreButton",
    "askNone": "work.askNone",
    "askOutside": "work.askOutside",
    "lockup": "work.lockup",
    "versionTip": "work.versionTip",
    "sections": {"needs": "work.sections.needs", "running": "work.sections.running", "waiting": "work.wait.none", "scheduled": "work.sections.scheduled", "idle": "work.sections.idle", "closed": "work.sections.closed", "loose": "work.sections.loose"},
    "filters": {"open": "work.filters.open", "decisions": "work.filters.decisions", "attention": "work.filters.attention", "blocked": "work.filters.blocked", "running": "work.filters.running"},
    "filterTip": {"open": "work.filterTip.open", "zero": "work.filterTip.zero", "some": "work.filterTip.some"},
    "runChatOne": "work.runChatOne",
    "runChatMany": "work.runChatMany",
    "runTip": "work.runTip",
    "runTipOne": "work.runTipOne",
    "sharedWorker": "work.sharedWorker",
    "sharedWorkerOne": "work.sharedWorkerOne",
    "sharedTip": "work.sharedTip",
    "openChat": "work.openChat",
    "openPr": "work.openPr",
    "openItem": "work.openItem",
    "details": "work.details",
    "openChatTip": "work.openChatTip",
    "openPrTip": "work.openPrTip",
    "openItemTip": "work.openItemTip",
    "detailsTip": "work.detailsTip",
    "recommended": "work.recommended",
    "contextMore": "work.contextMore",
    "contextLess": "work.contextLess",
    "pickTip": "work.pickTip",
    "send": "work.send",
    "sendBtn": "work.sendBtn",
    "cancel": "work.cancel",
    "undo": "work.undo",
    "sendFailed": "work.sendFailed",
    "sentTo": "work.sentTo",
    "ansUndo": "work.ansUndo",
    "ansSending": "work.ansSending",
    "ansSent": "work.ansSent",
    "ansLate": "work.ansLate",
    "ansSentTip": "work.ansSentTip",
    "ansOpenChat": "work.openChat",
    "ansAgain": "work.ansAgain",
    "ansAgainTip": "work.ansAgainTip",
    "undoLate": "work.undoLate",
    "ansNotNow": "work.ansNotNow",
    "ansAlready": "work.ansAlready",
    "ansHeldTip": "work.ansHeldTip",
    "answerLabel": {"sending": "work.answerLabel.sending", "sent": "work.answerLabel.sent", "late": "work.answerLabel.late", "failed": "work.answerLabel.failed"},
    "ansMoved": "work.ansMoved",
    "ansNewQ": "work.ansNewQ",
    "ansSay": {"undo": "work.ansSay.undo", "sending": "work.ansSay.sending", "sent": "work.ansSay.sent", "late": "work.ansSay.late", "failed": "work.ansSay.failed"},
    "sendFailedWhy": "work.sendFailedWhy",
    "pickSendTip": "work.pickSendTip",
    "peekSessions": "work.peekSessions",
    "peekNone": "work.peekNone",
    "peekResolved": "work.peekResolved",
    "peekWaits": "work.peekWaits",
    "peekOpen": "work.peekOpen",
    "peekNoOpen": "work.peekNoOpen",
    "notRead": "work.notRead",
    "notReadLine": "work.notReadLine",
    "homeChat": "work.homeChat",
    "tabBotsTip": "work.tabBotsTip",
    "tabBotsNone": "work.tabBotsNone",
    "tabWorkTip": "work.tabWorkTip",
    "picked": "work.picked",
    "pickedNoCopy": "work.pickedNoCopy",
    "pickedRow": "work.pickedRow",
    "pickedRowNoCopy": "work.pickedRowNoCopy",
    "openFailed": "work.openFailed",
    "openedHere": "work.openedHere",
    "openedRemote": "work.openedRemote",
    "chatFailed": "work.chatFailed",
    "noPromptsHere": "work.noPromptsHere",
    "macOnly": "work.macOnly",
    "noBots": "work.noBots",
    "chatSaved": "work.chatSaved",
    "chatClosed": "work.chatClosed",
    "chatNone": "work.chatNone",
    "selfOne": "work.selfOne",
    "selfMany": "work.selfMany",
    "selfTip": "work.selfTip",
    "waitChipTip": "work.waitChipTip",
    "untilWord": "work.untilWord",
    "nothingOpen": "work.nothingOpen",
    "notAllRead": "work.notAllRead",
    "seeBots": "work.seeBots",
    "nothingHere": "work.nothingHere",
    "showOpen": "work.showOpen",
    "showMore": "work.showMore",
    "newSince": "work.newSince",
    "askedBy": "work.askedBy",
    "askedAt": "work.askedAt",
    "more": "work.more",
    "less": "work.less",
    "noText": "work.noText",
    "noTextYet": "work.noTextYet",
    "noAnswer": "work.noAnswer",
    "stale": "work.stale",
    "staleTip": "work.staleTip",
    "settledTitle": "work.settledTitle",
    "settledItem": "work.settledItem",
    "becameItem": "work.becameItem",
    "askerClosed": "work.askerClosed",
    "settledReply": "work.settledReply",
    "settledTip": "work.settledTip",
    "openChatOf": "work.openChatOf",
    "openItemN": "work.openItemN",
    "openItemOf": "work.openItemOf",
    "openWorker": "work.openWorker",
    "openedChat": "work.openedChat",
    "askedChat": "work.askedChat",
    "openedChatRemote": "work.openedChatRemote",
    "openedItem": "work.openedItem",
    "openedPr": "work.openedPr",
    "noChat": "work.noChat",
    "openedWorker": "work.openedWorker",
    "openedWorkerRemote": "work.openedWorkerRemote",
    "workerFailed": "work.workerFailed",
    "workerItem": "work.workerItem",
    "workerNone": "work.workerNone",
    "workerWhy": {"closed": "work.workerWhy.closed", "gone": "work.workerWhy.gone", "window": "work.workerWhy.window", "place": "work.workerWhy.place", "unknown": "work.workerWhy.unknown", "failed": "work.workerWhy.failed"},
    "openWorkerTip": "work.openWorkerTip",
    "workersHead": "work.list.headings.3",
    "timelineHead": "work.timelineHead",
    "runChat": "work.runChat",
    "runChat1": "work.runChat1",
    "runChatN": "work.runChatN",
    "runWorkers": "work.runWorkers",
    "runWorker": "work.runWorker",
    "runningAlso": "work.runningAlso",
    "timelineTip": "work.timelineTip"
  })
  const fill = (f, v) => f.replace(/\{(\w)\}/g, (_, k) => v[k] ?? '')
  // One step as a sentence: who did what (to whom). name turns a bot id into its display name.
  // bare: leave out the subject (the step before had the same one): "added scope ×4".
  function phrase(step, name, bare) {
    name = name || (id => id)
    const n = step.n || 1, who = id => id === 'Worker' ? STRINGS.worker : id === 'Orca' ? 'Orca' : id ? name(id) : ''
    const a = who(step.actor), b = who(step.to), x = n > 1 ? fill(STRINGS.repeat, {n}) : ''
    const v = {a, b, n, x, k: step.kind, o: String(step.outcome || '').replace(/_/g, ' ')}
    let set = STRINGS[step.kind]
    if (step.kind === 'handoff') {
      const v = step.variant || variant(step)
      set = v === 'scope' ? STRINGS.handoffScope : v === 'instruct' ? STRINGS.handoffWorker : STRINGS.handoffBot
    }
    if (step.kind === 'report' && step.outcome && step.outcome !== 'succeeded') set = STRINGS.reportOther
    if (!set || typeof set === 'string') set = STRINGS.other
    if (set.one) return fill(n > 1 ? set.many : set.one, v)
    const plural = n > 1 && set.aN ? 'N' : ''
    let f = a && b && set.ab ? set.ab : a && set['a' + plural] ? set['a' + plural] : a && set.a ? set.a : b && set.b ? set.b : set['none' + plural] || set.none
    if (L.lang === 'en' && bare && a && f.startsWith('{a} ')) f = f.slice(4)
    return fill(f, v)
  }
  // What the newest step said: its message subject, the worker's title, or the wait note.
  function gist(step, taskTitle) {
    if (!step) return ''
    if (step.kind === 'start') return step.worker && step.worker !== taskTitle ? step.worker : ''
    if (['created', 'done', 'canceled'].includes(step.kind)) return ''
    const t = String(step.text || '').trim()
    return t && t !== step.kind && t !== 'Waiting' ? t : ''
  }

  const ownName = s => { const w = String(s || '').replace(/[_-]+/g, ' ').trim().slice(0, 40); return w && w[0].toUpperCase() + w.slice(1) }
  function deriveTasks(snap, now, out, busy = new Set(), bots = [], resolvedWorkers = new Map(), siblingsByItem = new Map(), links = linkWorkers((snap && snap.items) || [], (snap && snap.workers) || [])) {
    const tasks = []
    // Bots whose own agent runs with no worker: their in-progress item is what they run. One item
    // per bot, its most recently updated one, so the bot shows once (0.5.2: Ops was a task row
    // "Agent running" and again a row "Ops is working in its own chat").
    const busyBots = new Set(out.running.filter(r => !r.known).map(r => r.bot))
    const agentItems = {}
    for (const i of (snap && snap.items) || []) {
      if (i[2] !== 'in_progress' || !busyBots.has(i[0])) continue
      const at = num(extraOf(i).updatedAt), cur = agentItems[i[0]]
      if (!cur || at > cur.at) agentItems[i[0]] = {key: 'i:' + i[0] + '#' + i[1], number: i[1], at}
    }
    out.agentItems = Object.fromEntries(Object.entries(agentItems).map(([b, v]) => [b, v.key]))
    for (const i of (snap && snap.items) || []) {
      const [bot, n, rawStatus, title, question, token] = i, x = extraOf(i)
      const status = rawStatus === 'cancelled' ? 'canceled' : rawStatus
      const key = 't:' + (x.uid || bot + '#' + n)
      const itemKey = itemKeyOf(bot, n)
      const siblings = siblingsByItem.get(itemKey) || []
      // Its workers: every dispatch its item links, with the freshest state the panel has.
      // 0.9.1: a worker belongs to the bot that started it (w[0] when present, else this item's bot).
      // A link from another bot's item stays visible in the item's detail (marked "by <starter>"),
      // but never adds to this bot's running/failed/done counts, "N Workers" line, glow, or map lines.
      const runs = links.workersOf(itemKey).map(({id, row: w, link}) => {
        const rw = resolvedWorkers.get(id), l = link || {}
        const rawSt = w ? w[3] : LINK_STATUS[l.state] || 'Unconfirmed'
        const st = rw ? rw.status : resolveWorker(id, rawSt, {start: (w && num(w[4])) || num(l.startedAt), end: (w && num(w[6])) || num(l.settledAt), siblings, itemStatus: status}).status
        const rawResolved = rw ? rw.rawStatus : ((st === 'Handed on' || st === 'Resolved') ? (CHECK.includes(rawSt) ? rawSt : 'Failed') : st)
        const t = w ? workerTime(w) : {at: st === 'In progress' ? num(l.startedAt) : num(l.settledAt) || num(l.startedAt), estimated: !l.settledAt && st !== 'In progress'}
        const owner = (w && w[0]) || bot
        const foreign = owner !== bot
        const evRep = (x.events || []).find(e => e && e.kind === 'report' && e.dispatch === id && e.text)
        const report = l.report || (rw && rw.report) || (evRep && evRep.text) || (w && w[5]) || ''
        return {id, status: st, rawStatus: rawResolved, number: n, itemStatus: status, start: (w && num(w[4])) || num(l.startedAt) || null, end: st === 'In progress' ? null : t.at || null,
          estimated: t.estimated, title: (w && w[2]) || title, report, owner, foreign, wait: (rw && st === 'In progress' && rw.wait) || null}
      })
      const ownRuns = runs.filter(r => !r.foreign)
      const running = ownRuns.filter(r => r.status === 'In progress')
      // The workers on this item right now, as the details list them: the bot's own rows (those that carry this
      // number first), then what only the item's links know. by: the bot that started it, when it is another one.
      const mine = out.active.filter(w => w.bot === bot && w.items.some(k => k.key === 'i:' + itemKey))
      const live = mine.filter(w => w.items[0].key === 'i:' + itemKey)
      for (const r of runs) if (r.status === 'In progress' && !live.some(w => w.id === r.id)) live.push(mine.find(w => w.id === r.id) || {...r, by: r.foreign ? r.owner : null})
      // 0.9.9: Needs check comes from the ONE resolveWorker (same as card ✕, group chips and timeline).
      const settled = ownRuns.filter(r => r.status !== 'In progress').sort((a, b) => (b.end || 0) - (a.end || 0))
      const check = settled.filter(r => CHECK.includes(r.status) && r.end && now - r.end < DAY)
      const resolved = ownRuns.filter(r => r.status === 'Resolved' || r.status === 'Handed on')
      const axes = new Set()
      const later = laterOf(snap, i)
      if (status === 'needs_you') axes.add(later ? 'putoff' : 'decision')
      if (check.length) axes.add('attention')
      if (running.length) axes.add('running')
      let wait = null
      if (status === 'waiting') { wait = classifyWait(i, now); axes.add(wait) }
      if (status === 'planned') axes.add('planned')
      if (status === 'done' || status === 'canceled') axes.add(status)
      const agentHere = out.agentItems[bot] === 'i:' + bot + '#' + n
      if (agentHere) axes.add('running')
      if (!axes.size) axes.add('open') // also a status this version does not know: under its own name
      const state = Object.keys(RANK).find(k => axes.has(k))

      // Confirmed events only, by time. Unknown times are left out, never guessed.
      const ev = []
      if (num(x.createdAt)) ev.push({at: x.createdAt, kind: 'created', actor: bot, text: 'Created'})
      const reported = new Set((x.events || []).filter(e => e.kind === 'report' && e.dispatch).map(e => e.dispatch))
      for (const r of ownRuns) {
        if (r.start) ev.push({at: r.start, kind: 'start', actor: bot, text: 'Worker started', dispatch: r.id, worker: r.title})
        if (r.end && !r.estimated && !reported.has(r.id)) ev.push({at: r.end, kind: r.status, actor: 'Worker', text: r.report || r.status, dispatch: r.id})
      }
      // A failure report of a dispatch that was handed on, resolved, or later settled as completed
      // keeps its original failure report title (e.text) under the resolved event kind, not Failed.
      const resolvedKind = new Map(ownRuns.filter(r => r.status === 'Handed on' || r.status === 'Resolved' || r.status === 'Completed')
        .map(r => [r.id, r.status === 'Completed' ? 'Handed on' : r.status]))
      for (const e of x.events || []) ev.push({...e, kind: e.kind === 'report' && e.outcome && e.outcome !== 'succeeded' ? (e.outcome === 'failed' ? (resolvedKind.get(e.dispatch) || 'Failed') : 'report') : e.kind})
      if (status === 'waiting' && num(x.waitAt)) ev.push({at: x.waitAt, kind: 'wait', actor: bot, text: x.note || 'Waiting'})
      if ((status === 'done' || status === 'canceled') && num(x.closedAt)) ev.push({at: x.closedAt, kind: status, actor: bot, text: status === 'done' ? 'Done' : 'Canceled'})
      ev.sort((a, b) => a.at - b.at)
      const lastAt = ev.length ? ev[ev.length - 1].at : null
      tasks.push({key, item: 'i:' + bot + '#' + n, bot, number: n, title, status, state, axes: [...axes], rank: RANK[state],
        answer: status === 'needs_you' ? (snap && snap.answering && snap.answering[bot + '#' + n]) || null : null,
        label: state === 'running' && allWait(running) ? STRINGS.held : state === 'attention' ? (check.length === 1 ? L.status(check[0].status) : STATE_LABEL.attention) : state === 'running' && !running.length ? STRINGS.agentRunning :
          (state === 'decision' && STRINGS.answerLabel[(snap && snap.answering && snap.answering[bot + '#' + n]) || '']) || (state === 'open' && status !== 'in_progress' && L.status(ownName(status))) || STATE_LABEL[state], agent: agentHere,
        needsYou: axes.has('decision'), ...(later ? {putOff: later} : {}), ...(status === 'needs_you' ? {asked: num(x.askedAt) || null, changed: num(x.updatedAt) || null, ...(normalizeEventId(x.eventId) ? {eventId: normalizeEventId(x.eventId)} : {}), ...(x.partiallyAnswered ? {partiallyAnswered: true} : {})} : {}), ...(x.unsure ? {unsure: true} : {}), ...(x.outside ? {outside:true} : {}), question: question || '', token: token || null, options: Array.isArray(x.options) ? x.options : [], chat: x.chat || null,
        context: String(x.context || ''), prs: Array.isArray(x.prs) ? x.prs : [],
        note: x.note || '', since: num(x.waitAt) || null, wakesAt: Math.max(num(x.snoozedUntil), num(x.wakesAt)) || null, request: x.request || null,
        chip: wait && state !== 'running' && state !== 'decision' && state !== 'attention' ? waitChip(x.note, Math.max(num(x.snoozedUntil), num(x.wakesAt)) || null, x.request && x.request.peer, snap && snap.meta, snap && snap.ownerName) : null,
        running: running.length, held: running.filter(r => r.wait).length, wait: state === 'running' ? allWait(running) : null, done: ownRuns.filter(r => r.status === 'Completed').length, failed: ownRuns.filter(r => CHECK.includes(r.status)).length,
        runs, live, check, resolved, events: ev, story: story(ev), lastAt})
    }
    tasks.sort((a, b) => a.rank - b.rank || (b.lastAt || 0) - (a.lastAt || 0))
    out.tasks = tasks
    // Activity no task links: running bots with no linked worker, workers no item links, and
    // questions seen with no reply that no item names.
    // A bot shows once: no row of its own when a task row already shows it running.
    const taskBots = new Set(tasks.filter(t => t.axes.includes('running')).map(t => t.bot))
    out.loose = {
      running: out.running.filter(r => !taskBots.has(r.bot)).map(r => ({key: 'run:' + r.bot, bot: r.bot, title: r.known ? r.title : STRINGS.agentRunning, own:!r.known, wait: r.wait})),
      workers: ((snap && snap.unlinked) || []).map(([id, bot, at, wait]) => ({key: 'u:' + id, id, bot, at, wait: waitSince(wait)})),
      requests: out.replies.filter(r => r.observed)
    }
    // Running has one meaning: something works now. A task with a worker or its bot's agent, a bot
    // whose own chat works on no listed task, or a worker no task links. The last two are rows of
    // their own in the list, so the Running count and the rows always agree.
    // 0.6.0: a bot working in its own chat on no listed task is not a work row ("Ops is working in
    // its own chat / No task is linked" said nothing). It is a small indicator in the header instead
    // (selfRunning). A bot running a worker whose task is not listed keeps its row: that is work.
    out.selfRunning = out.loose.running.filter(r => r.own).map(r => r.bot)
    out.runningRows = [
      ...out.loose.running.filter(r => !r.own).map(r => ({key: r.key, kind: 'agent', bot: r.bot, title: r.title, wait: r.wait, state: 'running', axes: ['running'], rank: RANK.running})),
      ...out.loose.workers.map(w => ({key: w.key, kind: 'worker', bot: w.bot || null, id: w.id, title: L.t('work.workerTitle',{i:w.id}), at: w.at || null, wait: w.wait,
        state: 'running', axes: ['running'], rank: RANK.running}))]
    // Who the Work tab shows running: the bots of its running rows and of the header indicator. The
    // Bots tab marks the same bots (byBot[].running); a test derives both from one state.
    out.workRunningBots = [...new Set([...tasks.filter(t => t.axes.includes('running')).map(t => t.bot),
      ...out.runningRows.map(r => r.bot).filter(Boolean), ...out.selfRunning])].sort()
    const open = tasks.filter(t => !CLOSED.includes(t.status))
    out.taskCounts = {open: open.length + out.runningRows.length, closed: tasks.length - open.length, all: tasks.length,
      decisions: tasks.filter(t => t.axes.includes('decision')).length,
      attention: tasks.filter(t => t.axes.includes('attention')).length, blocked: tasks.filter(t => t.axes.includes('blocked')).length,
      running: tasks.filter(t => t.axes.includes('running')).length + out.runningRows.length}
    // 0.8.0: what runs, counted by kind, not by the items it touches. One worker linked to seven
    // items is one worker ("10 running" read as ten workers). Workers are distinct dispatch ids In
    // progress (seen as workers, as item links or as unlinked runs); chats are distinct bots whose
    // own chat works (a busy pane). The Running filter still lists items; its cell says this instead.
    const chats = [...busy].filter(b => bots.includes(b)).sort()
    out.runningNow = {...countLive(out.active, tasks, out.loose.workers), chats: chats.length, chatBots: chats, items: out.taskCounts.running}
    // An item whose live worker other items also link says so ("Worker shared with 6 items").
    const linkedBy = new Map()
    for (const t of tasks) for (const r of t.runs) if (!r.foreign && r.status === 'In progress') linkedBy.set(r.id, (linkedBy.get(r.id) || 0) + 1)
    for (const t of tasks) t.shared = Math.max(0, ...t.runs.filter(r => !r.foreign && r.status === 'In progress').map(r => linkedBy.get(r.id) - 1))

    // Multi-project & multi-manager summaries for Bot Control (Phase 1 -> Phase 2 UI contract).
    const meta = snap && snap.meta && typeof snap.meta === 'object' ? snap.meta : null
    const projOf = id => projectOf(id, meta)
    const botOrder = (a, b) => {
      const ma = meta && meta[a], mb = meta && meta[b]
      const sa = ma && ma.side in SIDE_ORDER ? SIDE_ORDER[ma.side] : 99
      const sb = mb && mb.side in SIDE_ORDER ? SIDE_ORDER[mb.side] : 99
      const oa = ma && Number.isFinite(ma.order) ? ma.order : 99
      const ob = mb && Number.isFinite(mb.order) ? mb.order : 99
      const na = (ma && (ma.display || ma.name)) || a
      const nb = (mb && (mb.display || mb.name)) || b
      return sa - sb || oa - ob || na.localeCompare(nb)
    }
    const isMgmt = id => {
      const m = meta && meta[id]
      return !!m && (m.group === 'coordination' || m.group === 'shared' || m.role === 'manager' || m.role === 'ops' || m.role === 'remote')
    }
    const isHubBot = id => !!(meta && meta[id]) && meta[id].role === 'manager'
    const projects = {}
    const managers = {all: [], hubs: {}}
    for (const pid of PROJECTS) {
      const pBots = bots.filter(b => projOf(b) === pid)
      const pMgrs = pBots.filter(isMgmt).sort(botOrder)
      const pHub = pMgrs.find(isHubBot) || null
      managers[pid] = pMgrs
      managers.hubs[pid] = pHub
      managers.all.push(...pMgrs)
      const defs = PROJECT_GROUPS[pid] || []
      const ringBots = pBots.filter(b => !isMgmt(b))
      const byGroup = new Map()
      for (const b of ringBots) {
        const g = groupOf(b, meta)
        if (!byGroup.has(g)) byGroup.set(g, [])
        byGroup.get(g).push(b)
      }
      const pGroups = []
      const seenGroups = new Set()
      for (const def of defs) {
        if (def.tier === 'management' || (pid === 'shared' && def.id === 'shared')) continue
        const gBots = (byGroup.get(def.id) || []).slice().sort(botOrder)
        seenGroups.add(def.id)
        if (!gBots.length) continue
        pGroups.push({
          id: def.id,
          title: def.title,
          tier: def.tier,
          bots: gBots,
          active: gBots.filter(b => out.byBot[b] && out.byBot[b].active).length
        })
      }
      for (const [gid, gBots] of byGroup) {
        if (seenGroups.has(gid) || !gBots.length) continue
        const sorted = gBots.slice().sort(botOrder)
        pGroups.push({
          id: gid,
          title: gid,
          tier: 'ring',
          bots: sorted,
          active: sorted.filter(b => out.byBot[b] && out.byBot[b].active).length
        })
      }
      const pBotSet = new Set(pBots)
      const pTasks = tasks.filter(t => pBotSet.has(t.bot))
      const pRunningRows = out.runningRows.filter(r => r.bot && pBotSet.has(r.bot))
      const pSelfRunning = out.selfRunning.filter(b => pBotSet.has(b))
      const pOpen = pTasks.filter(t => !CLOSED.includes(t.status))
      const pDecisions = pTasks.filter(t => t.axes.includes('decision')).length
      const pWorkingCount = pBots.filter(b => out.byBot[b] && out.byBot[b].active).length
      projects[pid] = {
        id: pid,
        title: PROJECT_META[pid].title,
        bots: pBots,
        managers: pMgrs,
        hub: pHub,
        groups: pGroups,
        workingCount: pWorkingCount,
        decisionCount: pDecisions,
        handedCount: pTasks.filter(t => t.answer === 'sent').length,
        tasks: pTasks,
        runningRows: pRunningRows,
        selfRunning: pSelfRunning,
        activeWork: activeWorkTasks(pTasks, 5),
        taskCounts: {
          open: pOpen.length + pRunningRows.length,
          closed: pTasks.length - pOpen.length,
          all: pTasks.length,
          decisions: pDecisions,
          attention: pTasks.filter(t => t.axes.includes('attention')).length,
          blocked: pTasks.filter(t => t.axes.includes('blocked')).length,
          running: pTasks.filter(t => t.axes.includes('running')).length + pRunningRows.length
        }
      }
    }
    out.managers = managers
    out.projects = projects
    out.totalDecisions = out.taskCounts.decisions
    out.putOff.sort((a, b) => a.until - b.until)
    out.totalHanded = tasks.filter(t => t.answer === 'sent').length
    return out
  }

  // A decision's question as asked: numbered prompts with "- option" lines under them, the
  // "(recommended)" mark kept apart. Used when Orca gave only the question text.
  // Every step takes time in proportion to the line's length, however many spaces it holds: no pattern here may try a run of
  // spaces from each of its places.
  const LINE_HEAD = /^\s*(?:(\d+)[.)]|[-•])\s/, MARKED = /\((?:recommended|추천)\)$/i
  function headOf(line) {
    const m = LINE_HEAD.exec(line), rest = m ? line.slice(m[0].length) : ''
    // The words may hold no other kind of line end; of spaces alone the last one counts as the words.
    if (!rest || /[\r\u2028\u2029]/.test(rest.trimStart() || rest.at(-1))) return null
    return {numbered: !!m[1], body: rest.trim()}
  }
  function parseOptions(text, limit = 8) {
    // 0.6.0: a bullet list is options only under a question: a numbered prompt, or a line ending
    // in "?". Bullets before any question are the context ("- Boats: …"), not choices. With no
    // question line at all, the last bullet list is taken.
    const out = []
    let cur = null, loose = null
    for (const line of String(text || '').split('\n')) {
      const h = headOf(line), p = h?.numbered, o = h && !p, q = !h && line.trimEnd().endsWith('?')
      if (p || q) { cur = {prompt: p ? h.body : line.trim(), options: [], recommended: null}; out.push(cur); loose = null }
      else if (o) {
        const into = cur || (loose ||= {prompt: '', options: [], recommended: null})
        const rec = MARKED.test(h.body)
        if (rec) into.recommended = into.options.length
        into.options.push(h.body.replace(MARKED, '').trimEnd())
      } else if (line.trim()) { if (cur && cur.options.length) cur = null; if (!cur) loose = null }
    }
    if (!out.some(x => x.options.length) && loose) out.push(loose)
    return out.filter(q => q.options.length).slice(0, limit).map(q => ({...q, options: q.options.slice(0, limit)}))
  }

  // What a waiting row waits on, and until when, as one short chip ("Tugboat · 12-18 10:30"), read from
  // its wait note, the request's peer and the scheduled wake. Only what the note says outright: a bot's
  // name, the owner, a date like 12-18, 12/18 or 12월 18일 and a time like 10:30. The note itself
  // stays in the open row.
  const pad = n => String(n).padStart(2, '0')
  function findMentionedBot(note, meta) {
    if (!note || !meta || typeof meta !== 'object') return ''
    const entries = Object.values(meta)
      .filter(m => m && typeof m.id === 'string' && typeof m.name === 'string' && m.name)
      .sort((a, b) => b.name.length - a.name.length)
    for (const m of entries) {
      const esc = m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (new RegExp('(?:^|[^A-Za-z0-9_-])' + esc + '(?:$|[^A-Za-z0-9_-])', 'i').test(note)) return m.id
    }
    return ''
  }
  // The hour of a time in a note, by the am or pm that stands after it (오전 or 오후: before it).
  function hourOf(h, before, after) {
    const half = before || /^\s*([ap])\.?m(?![a-z])/i.exec(after)?.[1]
    return half && h >= 1 && h <= 12 ? h % 12 + (/[p후]/i.test(half) ? 12 : 0) : h
  }
  function waitChip(note, wakesAt, peer, meta, ownerName) {
    const t = String(note || '')
    const bot = typeof peer === 'string' && meta?.[peer] ? peer : findMentionedBot(t, meta) || (isOwnerMention(t, ownerName) ? 'ME' : '')
    let when = wakesAt ? formatChipTime(wakesAt) : ''
    if (!when) {
      const d = /(?:^|[^\d.:])(\d{1,2})[-/](\d{1,2})(?:\s*(?:\([^)]{1,4}\))?\s*(오[전후])?\s*(\d{1,2}):(\d{2}))?(?![\d/-])/.exec(t) ||
        /(\d{1,2})월\s*(\d{1,2})일(?:\s*(오[전후])?\s*(\d{1,2})시(?:\s*(\d{1,2})분)?)?/.exec(t)
      if (d && +d[1] >= 1 && +d[1] <= 12 && +d[2] >= 1 && +d[2] <= 31) when = pad(d[1]) + '-' + pad(d[2]) + (d[4] != null && +d[4] < 24 ? ' ' + hm(hourOf(+d[4], d[3], t.slice(d.index + d[0].length)), +(d[5] || 0)) : '')
      else { const h = /(?:^|[^\d.:])(\d{1,2}):(\d{2})(?![\d:])/.exec(t); if (h && +h[1] < 24 && +h[2] < 60) when = hm(hourOf(+h[1], /오[전후]\s*$/.exec(t.slice(0, h.index + h[0].indexOf(h[1])))?.[0], t.slice(h.index + h[0].length)), +h[2]) }
    }
    if (!bot && !when) return null
    return {bot, when}
  }

  // The Work tab's sections, in order (0.6.0): what needs the owner first, then what moves, what waits,
  // what is scheduled, and open work nothing is doing.
  const GROUPS = [['needs', ['decision', 'attention', 'blocked']], ['running', ['running']], ['waiting', ['reply', 'waiting']],
    ['scheduled', ['scheduled']], ['idle', ['open', 'planned']]]
  function groups(rows) {
    return GROUPS.map(([id, states]) => ({id, rows: rows.filter(r => states.includes(r.state))})).filter(g => g.rows.length)
  }

  // Matches Orca's botItemQuestionLine (shared/bots/items/bot-item-ask.js) for bundle "Prompt → Answer" lines.
  const HEAD_EMPH = /(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?=[^\w*]|$)/g
  function questionHead(raw) {
    const first = String(raw || '').split('\n').find(l => l.trim().length > 0) || ''
    return first.trim()
      .replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$)/, '')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(HEAD_EMPH, '$1$2')
      .replace(/\s+/g, ' ')
      .trim()
  }

  // What a decision asks, for its row: every question group in order (single or bundle), with each
  // prompt's options, recommended mark and multi-select flag, plus backward-compatible first-question fields.
  function ask(t) {
    if (t?.outside) return {outside:true, text:STRINGS.askOutside, context:'', options:[], groups:[], multi:false, bundle:false, more:0, empty:false}
    const text = String((t && t.question) || '').trim(), opts = (t && Array.isArray(t.options) ? t.options : []).filter(q => q && Array.isArray(q.options))
    const first = opts[0] || null
    const plain = text.split('\n').map(l => l.trim()).filter(l => l && !/^[-•]\s+/.test(l)).map(l => l.replace(/^\d+[.)]\s+/, ''))
    const prompt = (first && first.prompt) || (plain.filter(l => /\?\s*$/.test(l)).pop()) || plain.join(' ')
    const groups = opts.length
      ? opts.map((g, index) => ({
          index,
          prompt: String(g.prompt || (index === 0 ? prompt : '') || '').trim(),
          options: g.options.map((o, i) => ({label: String(o), recommended: i === g.recommended})),
          multi: g.multi === true
        }))
      : (prompt ? [{index: 0, prompt, options: [], multi: false}] : [])
    const options = groups[0] ? groups[0].options : []
    // The words around the question: Orca's context, else the text before the question line.
    let context = String((t && t.context) || '').trim()
    if (!context && prompt && text.indexOf(prompt) > 0) context = text.slice(0, text.indexOf(prompt)).trim()
    // No context before the question: the other plain lines are it (not the options).
    if (!context && prompt && groups.length <= 1) context = plain.filter(l => l !== prompt.trim()).join('\n')
    if (context === prompt) context = ''
    return {
      text: prompt,
      context,
      options,
      groups,
      multi: !!groups[0]?.multi,
      bundle: groups.length > 1,
      more: Math.max(0, groups.length - 1),
      empty: !prompt && !options.length
    }
  }
  // Formats drafted answers in Orca's official reply format (shared/bots/items/bot-item-ask.js):
  // multi-select joins selected option labels in order + trimmed Other with ", ";
  // multi-question bundles emit one "Question → Answer" line per answered question with 2-space continuation indent.
  function formatDecisionAnswer(groups, byQ) {
    const list = Array.isArray(groups) ? groups : []
    const src = byQ && typeof byQ === 'object' ? byQ : {}
    const lines = []
    for (const g of list) {
      const entry = src[g.index] || {}
      const allowed = new Set((g.options || []).map(o => o.label))
      const picks = Array.isArray(entry.picks) ? entry.picks.filter(l => allowed.has(l)) : []
      const other = typeof entry.other === 'string' ? entry.other.trim() : ''
      let answer = ''
      if (g.multi) {
        const picked = new Set(picks)
        const parts = (g.options || []).map(o => o.label).filter(l => picked.has(l))
        if (other) parts.push(other)
        answer = parts.join(', ')
      } else if (entry.useOther || (!picks.length && other)) {
        answer = other
      } else if (picks.length) {
        answer = picks[0]
      }
      if (!answer) continue
      const head = questionHead(g.prompt)
      const indented = answer.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\n  ')
      lines.push({
        index: g.index,
        prompt: g.prompt,
        head,
        answer,
        line: list.length > 1 ? (head ? head + ' → ' + indented : indented) : answer.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      })
    }
    const text = lines.map(l => l.line).join('\n').trim()
    return { text, lines, answered: lines.length, total: list.length, valid: text.length > 0 }
  }
  function askLine(a) {
    if (!a.options.length) return ''
    return fill(STRINGS.askOptions, {o: a.options.map(o => o.recommended ? fill(STRINGS.askRecommended, {o: o.label}) : o.label).join(' / ')}) +
      (a.more ? ' · ' + fill(STRINGS.askMore, {n: a.more}) : '')
  }

  // Usage by bot, one row per bot. When `meta` (schema 2 bot.id registry) is provided, rows are
  // keyed by bot.id (so two bots with like names never merge); a name, or an older name (aliases), finds its bot.
  function resolveUsageBot(raw, meta) {
    if (!raw) return null
    const s = String(raw)
    if (!meta || typeof meta !== 'object') return s
    if (meta[s]) return s
    const low = s.toLowerCase()
    for (const m of Object.values(meta)) {
      if (m && typeof m.name === 'string' && m.name.toLowerCase() === low) return m.id
    }
    // A renamed bot: only when no bot has this name now.
    for (const m of Object.values(meta)) {
      if (m && Array.isArray(m.aliases) && m.aliases.some(a => String(a).toLowerCase() === low)) return m.id
    }
    return s
  }
  function usageAgents(agents, meta) {
    const add4 = (a, b) => (a || [0, 0, 0, 0]).map((v, i) => v + ((b && b[i]) || 0))
    const cloneMap = obj => {
      const res = {}
      for (const [k, u] of Object.entries(obj || {})) res[k] = { today: add4(null, u && u.today), week: add4(null, u && u.week) }
      return res
    }
    const out = new Map()
    for (const a of Array.isArray(agents) ? agents : []) {
      if (!a || typeof a !== 'object') continue
      const bot = a.bot ? resolveUsageBot(a.bot, meta) : null, k = bot || ''
      const had = out.get(k)
      if (!had) { out.set(k, { ...a, bot, models: cloneMap(a.models), byAgent: cloneMap(a.byAgent) }); continue }
      had.today = add4(had.today, a.today); had.week = add4(had.week, a.week)
      had.chat = (had.chat || 0) + (a.chat || 0); had.worker = (had.worker || 0) + (a.worker || 0)
      for (const [m, u] of Object.entries(a.models || {})) {
        const h = had.models[m]
        had.models[m] = h ? { today: add4(h.today, u && u.today), week: add4(h.week, u && u.week) } : { today: add4(null, u && u.today), week: add4(null, u && u.week) }
      }
      for (const [ag, u] of Object.entries(a.byAgent || {})) {
        const h = had.byAgent[ag]
        had.byAgent[ag] = h ? { today: add4(h.today, u && u.today), week: add4(h.week, u && u.week) } : { today: add4(null, u && u.today), week: add4(null, u && u.week) }
      }
    }
    return [...out.values()]
  }
  // 0.7.1: a pair that never talked has no line. Each confirmed message adds weight 1 to its pair's gray
  // trace; the weight decays with one time constant, TRACE_TAU (3 h), and under TRACE_MIN the trace is
  // gone: a lone message fades out in about 10 h, a busy pair (8 messages) in about 16 h, so the 24 h
  // of flows hold all of it. Weight sets the line's width.
  // setTraces (the settings): a lone message fades out in about 3 h or a day instead; what is older than 24 h is never there.
  const TRACE_TAU = 3 * 3600000, TRACE_MIN = 0.04
  let tau = TRACE_TAU
  const setTraces = v => { tau = ({ '3h': .9, day: 7.5 }[v] || 3) * 3600000 }
  const traceDecay = age => Math.exp(-Math.max(0, age) / tau)
  const traceWidth = w => Math.min(5, 0.7 + Math.sqrt(Math.max(0, w)) * 1.1)
  // A message on its way (the bot map): the tail's width, alpha and colour mix at v (0 its end .. 1 the head).
  const COMET_HEAD = Object.freeze({ dotR: 2.8, haloR: 11, dotAlpha: 0.85, haloAlpha: 0.32 })
  const cometStyle = (v, base = 1, op = 1) => ({
    width: base + (3.4 - base) * Math.pow(v, 1.2),
    alpha: 0.9 * Math.pow(Math.min(1, v * 1.6), 1.1) * op,
    mix: Math.pow(Math.min(1, v * 1.8), 0.8)
  })

  // Keep the original participants and direction even when paths share a group port.
  // Each edge carries w, its trace weight now (decisions add none).
  function mapEdges(bots, flows, decisions, now, filter = 0, endpoint = id => id) {
    const known = new Set(bots), seen = new Set(), edges = new Map()
    function add(from, to, event) {
      const a = endpoint(from), b = endpoint(to)
      const [x, y] = [a, b].sort(), key = x + '|' + y
      if (!edges.has(key)) edges.set(key, {key, a:x, b:y, bots:new Set(), events:[], count:0, latest:null, w:0})
      const edge = edges.get(key)
      edge.bots.add(from).add(to)
      edge.events.push({...event, a:from, b:to})
      edge.count++
      if (!event.decision) edge.w += traceDecay(now - event.time)
      if (!edge.latest || event.time > edge.latest.time) edge.latest = {...event, a:from, b:to}
    }
    for (const f of flows) {
      const {a, b} = f
      const isPrompt = f.kind === 4 && a === 'ME' && known.has(b)
      if (!f.id || seen.has(f.id) || f.inferred || a === b ||
          !(f.time >= now - DAY) || (filter && f.kind !== filter)) continue
      if (!isPrompt && (!known.has(a) || !known.has(b) || ![1,2,3].includes(f.kind))) continue
      seen.add(f.id)
      add(a, b, f)
    }
    for (const d of decisions) {
      if (known.has(d.bot)) add(d.bot, 'ME', {time:d.at, title:d.title, kind:0, decision:true, answer:d.answer || null})
    }
    return [...edges.values()]
  }

  // ---- The saved map (0.8.2 in the panel; 0.8.3 here, shared with the worker; 0.9.4 deeper shrinking) ----
  // Orca keeps one stored value up to 256 KiB and refuses a bigger one. A large snapshot can exceed
  // that even after stripping flow bodies (via ask bodies, item context/request/links, closed items,
  // chats, panes, finished workers, or many 24 h flows), so fitSaved shrinks progressively while
  // keeping the first-paint map (bots, open items, decisions, active workers, and at least the newest
  // flow per bot pair) intact. Then fewer open items (fewerItems). Still too big: null (nothing saved).
  const SAVE_MAX = 240000
  const byteLength = v => { const j = JSON.stringify(v); try { return new TextEncoder().encode(j).length } catch { return j.length * 3 } }
  function fitSaved(v, now = Date.now()) {
    if (byteLength(v) <= SAVE_MAX) return v
    const cut = (x, n) => typeof x?.body === 'string' && x.body.length > n ? {...x, body: n ? x.body.slice(0, n) + '…' : ''} : x
    for (const n of [400, 120, 0]) {
      const t = {
        ...v,
        flows: (v.flows || []).map(f => cut(f, n)),
        ...(Array.isArray(v.asks) ? {asks: v.asks.map(a => cut(a, n))} : {})
      }
      if (byteLength(t) <= SAVE_MAX || n === 0) v = t
      if (byteLength(v) <= SAVE_MAX) return v
    }
    v = {...v, items: (v.items || []).map(i => i[6] && typeof i[6] === 'object' ? [...i.slice(0, 6), {...i[6], events: []}, ...i.slice(7)] : i)}
    if (byteLength(v) <= SAVE_MAX) return v
    v = {...v, flows: (v.flows || []).filter(f => f?.time >= now - DAY)}
    if (byteLength(v) <= SAVE_MAX) return v
    const trimExtra = x => {
      if (!x || typeof x !== 'object') return x
      const {events: _e, context: _c, request: _r, links: _l, prs: _p, ...keep} = x
      return {...keep, events: [], context: '', request: null, links: [], prs: []}
    }
    const trimItem = i => {
      if (!Array.isArray(i)) return i
      const q = typeof i[4] === 'string' && i[4].length > 200 ? i[4].slice(0, 200) + '…' : i[4]
      return [...i.slice(0, 4), q, i[5], trimExtra(i[6]), ...i.slice(7)]
    }
    v = {
      ...v,
      items: (v.items || []).filter(i => !CLOSED.includes(i?.[2])).map(trimItem),
      ...(Array.isArray(v.asks) ? {asks: v.asks.map(a => a && typeof a === 'object' ? {...a, body: '', title: typeof a.title === 'string' ? a.title.slice(0, 120) : a.title} : a)} : {}),
      chats: Object.fromEntries(Object.entries(v.chats || {}).map(([b, l]) => [b, (l || []).filter(c => c?.[2]).slice(0, 1)])),
      panes: [],
      unlinked: [],
      workers: (v.workers || []).filter((w, idx) => w?.[3] === 'In progress' || idx < 40)
    }
    if (byteLength(v) <= SAVE_MAX) return v
    const capFlows = (list, limit) => {
      const sorted = [...(list || [])].sort((a, b) => (b?.time || 0) - (a?.time || 0))
      const picked = [], seenPair = new Set(), rest = []
      for (const f of sorted) {
        const pk = [f?.a || '', f?.b || ''].sort().join('|')
        if (!seenPair.has(pk) && picked.length < limit) { seenPair.add(pk); picked.push(f) }
        else rest.push(f)
      }
      for (const f of rest) {
        if (picked.length >= limit) break
        picked.push(f)
      }
      return picked.sort((a, b) => (b?.time || 0) - (a?.time || 0))
    }
    for (const limit of [500, 250, 120, 40]) {
      v = {...v, flows: capFlows(v.flows, limit)}
      if (byteLength(v) <= SAVE_MAX) return v
    }
    v = {...v, asks: [], flows: capFlows(v.flows, 20), workers: (v.workers || []).filter(w => w?.[3] === 'In progress').slice(0, 20)}
    return byteLength(v) <= SAVE_MAX ? v : fewerItems(v, now)
  }
  // Hundreds of open items: first without what only an open row says, then fewer of them, and `part` says how many (panel.js freshness). What waits for
  // the owner goes last, then what a worker is busy with; of each kind the newest stay. A row takes its workers with it.
  function fewerItems(v, now) {
    const key = r => r[0] + '#' + r[1], busy = new Set(v.workers.map(key)), at = i => i[6]?.updatedAt || i[6]?.createdAt || 0
    const rank = i => i[2] === 'needs_you' ? 0 : busy.has(key(i)) ? 1 : i[2] === 'planned' || i[6]?.wakesAt > now || i[6]?.snoozedUntil > now ? 3 : 2
    const all = v.items.filter(Array.isArray), light = i => rank(i) && i[6] ? [...i.slice(0, 4), '', i[5], {...i[6], options: [], ...(typeof i[6].note === 'string' ? {note: i[6].note.slice(0, 120)} : {})}, ...i.slice(7)] : i
    const total = v.part?.tasks?.[1] || all.length, items = all.map(light), kept = new Set()
    let room = SAVE_MAX - byteLength({...v, items: [], part: {...v.part, tasks: [total, total]}})
    for (const i of [...items].sort((a, b) => rank(a) - rank(b) || at(b) - at(a))) { room -= byteLength(i) + 1; if (room < 0) break; kept.add(i) }
    if (!kept.size) return null
    if (kept.size === items.length) return {...v, items}
    const keys = new Set([...kept].map(key)), known = new Set(all.map(key))
    return {...v, items: items.filter(i => kept.has(i)), workers: v.workers.filter(w => keys.has(key(w)) || !known.has(key(w))), part: {...v.part, tasks: [kept.size, total]}}
  }
  // What is saved: no chat tokens, no live state, plus where it came from and when.
  function forSaving(s, now = Date.now()) {
    const {source, live, lastError, busy, busyChats, inbox, lastSaid, ...rest} = s
    return fitSaved({...rest, home: {}, chats: Object.fromEntries(Object.entries(rest.chats || {}).map(([b, l]) => [b, l.map(c => [null, c[1], c[2], c[3] || 0])])),
      items: (rest.items || []).map(i => [...i.slice(0, 5), null, ...i.slice(6)]), savedSource: source?.name || null, savedAt: now, v: 6}, now)
  }

  // ---- 0.8.5: the monthly API credit, as the Usage limit bars show it ----
  // c: the worker's credit ({used, limit, start, resetsAt, calls}, src/usage.mjs) or null (no OpenCode:
  // no bar). Filled by what is used; Low and Out by what is left, as the rate limits (20 % and 5 %).
  // Dollars are OpenCode's list-price estimate, so the amount says "est." and the hover says why.
  const money = v => L.number(v, {style:'currency',currency:'USD',minimumFractionDigits:v>=100?0:2,maximumFractionDigits:v>=100?0:2})
  function creditView(c, tz = timeZone()) {
    if (!c || typeof c !== 'object' || !Number.isFinite(c.used) || !(c.limit > 0)) return null
    const used = Math.max(0, c.used), fill = Math.max(0, Math.min(100, used / c.limit * 100))
    const left = Math.max(0, Math.min(100, Math.round(100 - used / c.limit * 100)))
    const cls = left <= 5 ? 'out' : left <= 20 ? 'low' : ''
    const at = Number.isFinite(c.resetsAt) ? formatMonthDayTime(c.resetsAt, tz) : ''
    const reset = at ? L.t('credit.reset',{at}) : ''
    const since = Number.isFinite(c.start) ? formatMonthDayTime(c.start, tz) + ' ' + tzLabel(c.start, tz) : L.t('credit.start')
    const amounts = {used:money(used), limit:money(c.limit)}
    const renew = at ? L.t('credit.expires',{at:at+' '+tzLabel(c.resetsAt,tz),limit:amounts.limit}) : L.t('credit.refill',{limit:amounts.limit})
    return {
      name:L.t('credit.name'), amount:L.t('credit.amount',amounts), fill, left, cls,
      word:cls ? L.t('credit.'+cls) : '', reset, since,
      tip:L.t('credit.tip',{...amounts,since,left:L.number(left/100,{style:'percent'}),renew})
    }
  }

  // ---- 0.8.9: Active Work strip + work-item trace on the map ----
  const WORK_STRIP_STATES = ['decision', 'attention', 'blocked', 'running', 'reply', 'waiting']
  function activeWorkTasks(tasks, limit = 5) {
    return (Array.isArray(tasks) ? tasks : [])
      .filter(t => t && !CLOSED.includes(t.status) && WORK_STRIP_STATES.includes(t.state))
      .slice(0, limit)
  }
  function workTrace(task, knownBots) {
    if (!task) return {bots: [], steps: {}, edges: []}
    const known = new Set([...(knownBots || []), 'ME'])
    const normBot = id => known.has(id) && id !== 'Worker' && id !== 'Orca' ? id : null
    const bots = [], seenBots = new Set(), edges = [], seenEdges = new Set()
    const addBot = id => { if (!id || seenBots.has(id)) return; seenBots.add(id); bots.push(id) }
    const addEdge = (a, b) => {
      if (!a || !b || a === b) return
      const key = [a, b].sort().join('|')
      if (!seenEdges.has(key)) { seenEdges.add(key); edges.push(key) }
    }
    let prev = null
    for (const e of task.events || []) {
      const a = normBot(e.actor), b = normBot(e.to)
      if (a) {
        if (prev && prev !== a) addEdge(prev, a)
        addBot(a); prev = a
      }
      if (b) {
        if (a && a !== b) addEdge(a, b)
        else if (prev && prev !== b) addEdge(prev, b)
        addBot(b); prev = b
      }
    }
    const owner = normBot(task.bot)
    if (owner) {
      if (prev && prev !== owner && !seenBots.has(owner)) addEdge(prev, owner)
      addBot(owner)
    }
    const peer = normBot(task.request && task.request.peer) || normBot(task.chip && task.chip.bot)
    if (peer) {
      addBot(peer)
      if (owner && owner !== peer) addEdge(owner, peer)
    }
    if (task.needsYou) {
      addBot('ME')
      if (owner) addEdge(owner, 'ME')
    }
    const steps = {}
    let n = 0
    for (const id of bots) if (id !== 'ME') steps[id] = ++n
    return {bots, steps, edges}
  }

  root.BotState = {i18n:L, maskWords, unclearDecision, normalizeEventId, questionHead, formatDecisionAnswer, SCHEMA, OWNER_NAME_MAX, normalizeOwnerName, setOwnerName, getOwnerName, ownerText, safePlaceName, isOwnerMention, timeZone, setTimeZone, setClock, systemTimeZone, tzLabel, tzParts, zonedTimeMs, dayStart, addMonthsInTz, formatTz, formatTime, formatDateTime, formatMonthDay, formatMonthDayTime, formatMd, formatMdShort, formatHm, formatHour, formatMdHm, formatDayLabel, formatChipTime, PROJECTS, PROJECT_META, PROJECT_GROUPS, useLayout, projectOf, resolveWorker, resolvedSummary, workerWords, countLive, creditView, activeWorkTasks, workTrace, SAVE_MAX, byteLength, fitSaved, forSaving, mapEdges, TRACE_TAU, TRACE_MIN, traceDecay, setTraces, traceWidth, cometStyle, COMET_HEAD, usageAgents, groupOf, workSentence, deriveState, stillPutOff, ask, askLine, waitChip, groups, GROUPS, variant, classifyWait, workerTime, parseOptions, story, phrase, gist, fill, CLOSED, STRINGS, PRIORITY, BLOCKED, DAY, LONG, RANK, STATE_LABEL, EVENT_LABEL}
})(typeof globalThis !== 'undefined' ? globalThis : this)
