// A projection of the same rows the worker sends the panel. Keep no titles,
// questions, routes or session history here. Limits and decisions are separate.
export function panelActivity(snap) {
  if (!snap || snap.cached || !Array.isArray(snap.bots)) return null
  const local = new Set(snap.bots.filter(b => !snap.meta?.[b]?.remote && !snap.remoteBots?.[b]))
  const panesKnown = Array.isArray(snap.panes)
  const panes = new Map((snap.panes || []).map(([bot, key, on]) => [key, {bot, on}]))
  let unread = false
  let chats = [], workers, loose, partial = false
  const update = change => {
    if ('unread' in change) unread = Object.keys(change.unread || {}).some(b => local.has(b))
    if (change.mode === 'polling') chats = []
    if (Array.isArray(change.busy)) chats = change.busy
    // resolveWorker never changes In progress. Waiting for a command counts,
    // an item marked working without a running worker does not.
    if (Array.isArray(change.workers)) {
      workers = change.workers.filter(w => w[3] === 'In progress').map(w => [w[8], w[0]])
      partial = !!change.part?.tasks
    }
    if (Array.isArray(change.unlinked)) loose = change.unlinked.map(([id, bot]) => [id, bot])
  }
  update(snap)
  return {
    update,
    agent(event) {
      const pane = panes.get(event?.paneKey)
      if (!pane || pane.on === (event.state === 'working')) return false
      pane.on = event.state === 'working'
      return true
    },
    read(starters, known) {
      const active = new Set(chats), seen = new Map()
      let incomplete = !panesKnown || !workers || !loose || !!known?.busyConflict?.()
      for (const {bot, on} of panes.values()) if (on) active.add(bot)
      // A worker need not be a bot's worker. The same dispatch can be present
      // during a handoff from the background reader to a new panel snapshot.
      for (const [id, owner] of [...(workers || []), ...(loose || [])]) {
        const bot = owner || starters?.get(id)
        if (known?.uncertain?.(id) || bot === null || (id && bot && seen.has(id) && seen.get(id) !== bot)) incomplete = true
        if (bot) {
          if (id) seen.set(id, bot)
          active.add(bot)
        }
      }
      const confirmed = [...active].filter(b => local.has(b))
      // An unread idle chat, a shortened list of tasks or a workspace warning
      // does not invalidate identified bots. Do not infer idle from missing rows.
      return {active:confirmed, incomplete:incomplete || (!confirmed.length && (unread || partial))}
    }
  }
}

// With no current panel read, use only matching identifiers in the same four
// databases. A conflicting owner is unknown. An item can belong to someone
// other than the starter, so prefer the actual dispatch and creator first.
export function coldActivity(query, known, starters = new Map()) {
  // Keep one result per statement until its own file changes. A worker
  // heartbeat must not scan item links or chat history over and over.
  const statements = new Map(), results = new Map()
  function lookup(file, sql, keys) {
    if (!keys.length) return []
    try {
      if (!statements.has(sql)) statements.set(sql, query(file, sql))
      const arg = JSON.stringify(keys), old = results.get(sql)
      if (old?.arg === arg) return old.rows
      const rows = statements.get(sql).all(arg)
      results.set(sql, {file, arg, rows})
      return rows
    } catch { return null } // optional relation unavailable; unresolved ids stay unknown
  }
  function bind(map, key, bot) {
    if (key && bot) map.set(key, map.has(key) && map.get(key) !== bot ? null : bot)
  }
  return (workers, relations, sessions, changed, resume) => {
    for (const [sql, entry] of results) if (resume || changed.has(entry.file)) results.delete(sql)
    const dispatches = [...new Set(workers.filter(w => w.presence == null || w.presence === 'working').map(w => w.dispatch_id))]
    const running = sessions.map(r => r.session_id)
    const chats = new Map(), jobs = new Map(), creators = new Map(), assignees = new Map()
    for (const r of relations) {
      if (r.source === 'chat') bind(chats, r.external_id, r.bot_id)
      bind(jobs, r.dispatch_id, r.bot_id)
    }
    const ids = ' IN (SELECT value FROM json_each(?))'
    // Distinguish a successful lookup with no matching bot (undefined)
    // from conflicting owners or an unavailable required lookup (null).
    const absent = dispatches.filter(id => !jobs.has(id))
    const past = lookup('bot-work.sqlite', 'SELECT bot_id,dispatch_id FROM bot_work WHERE dispatch_id' + ids, absent)
    for (const r of past || []) bind(jobs, r.dispatch_id, r.bot_id)
    const missing = absent.filter(id => !jobs.has(id))
    const chat = id => {
      if (!id) return undefined
      const owner = known?.chat?.(id)
      // A work row can name the sender. The bot's own chat list identifies
      // the recipient; consult work and item rows only if that list has no entry.
      return owner === undefined ? chats.get(id) : owner
    }
    const unidentified = running.some(id => !chat(id))
    const contexts = (unidentified && lookup('orchestration.db',
      'SELECT id,creator_orca_session_id,assignee_orca_session_id FROM dispatch_contexts WHERE id' + ids, dispatches)) ||
      lookup('orchestration.db', 'SELECT id,creator_orca_session_id FROM dispatch_contexts WHERE id' + ids, missing)
    for (const r of contexts || []) {
      if (!jobs.has(r.id)) bind(creators, r.id, r.creator_orca_session_id)
      if (r.assignee_orca_session_id) assignees.set(r.assignee_orca_session_id, r.id)
    }
    const unresolved = [...new Set([...running, ...creators.values()].filter(id => id && chat(id) === undefined && !assignees.has(id)))]
    const history = lookup('bot-work.sqlite', "SELECT DISTINCT bot_id,external_id FROM bot_work WHERE source='chat' AND external_id" + ids, unresolved)
    for (const r of history || []) bind(chats, r.external_id, r.bot_id)
    const noChat = unresolved.filter(id => !chats.has(id))
    const chatRows = lookup('bot-items.sqlite', 'SELECT DISTINCT chat_id,owner_bot_id FROM items WHERE chat_id' + ids, noChat)
    for (const r of chatRows || []) bind(chats, r.chat_id, r.owner_bot_id)
    const items = new Map()
    const links = lookup('bot-items.sqlite', "SELECT DISTINCT l.ref,i.owner_bot_id FROM item_links l JOIN items i ON i.uid=l.item_uid WHERE l.kind='dispatch' AND l.ref" + ids, missing)
    for (const r of links || []) bind(items, r.ref, r.owner_bot_id)
    const active = new Set()
    let incomplete = false, unmatched = false
    function add(bot, failed) {
      if (bot) active.add(bot)
      else if (bot === null || failed) incomplete = true
      else unmatched = true
    }
    starters.clear()
    for (const id of dispatches) {
      const creator = creators.get(id)
      const starter = jobs.has(id) ? jobs.get(id) : creator === null ? null : chat(creator)
      if (starter !== undefined) starters.set(id, starter)
      // A linked item may belong to a different bot. Do not fall back to it
      // if the higher priority starter lookup failed.
      if (starter !== undefined) add(starter, false)
      else if (!past || !contexts || (creator && (!history || !chatRows))) incomplete = true
      else add(known?.worker?.(id) || items.get(id), !links)
    }
    // A bot chat can itself be the assignee. Count its running turn as well
    // as the dispatch starter. Only an unattributed worker session is redundant.
    for (const id of running) {
      const owner = chat(id)
      if (owner !== undefined || !assignees.has(id)) add(owner, !history || !chatRows)
    }
    // Before the first bot and chat inventory, unmatched turns alone are
    // insufficient evidence for zero. An empty set of running rows is decisive.
    return {active:[...active], incomplete:incomplete || (unmatched && !active.size && !known?.complete?.())}
  }
}
