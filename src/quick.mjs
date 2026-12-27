// 0.16.0: the news that Orca's files tell but do not tell enough of: a new worker, one that waits for a command, a worker
// or a pull request linked to an item, a new or renamed chat or bot. The full read brings them, up to 24 s later. So a
// quick read asks the CLI for just the part that moved (worker.mjs quick(), one to four commands), at once.
// createMarks says what moved since the last read began; createQuick says when to read. Neither knows what a row means.
// Provides to worker.mjs: createMarks, createQuick, createBotNames. Reads: changes.mjs, ~/.orca/bots/*/bot.json.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { lately } from './words.mjs'

const LIVE = new Set(['starting', 'ready', 'stopping'])
export const ALL_FILES = ['orchestration.db', 'bot-items.sqlite', 'agent-session-domain.db', 'bots']
// The names of all chats take a few ms to read, so a chat that was only renamed is looked for this often.
export const NAMES_MS = 3000

// Marks are taken when a read begins and count once it is done, for what that read asked for: what moved in between, and what a quick
// read left out, is still news then.
export function createMarks({ changes = () => null, botNames = () => null, clock = Date.now }) {
  // names: the last look at them, used again for NAMES_MS (or until a new chat). owed: something was written since that look.
  let seen = null, names = null, namesAt = 0, namesNew = null, owed = false
  const take = () => ({ at: clock(), workers: changes()?.workerMarks() ?? null, links: changes()?.linkMarks() ?? null, chats: changes()?.chatNames() ?? null, newest: changes()?.newestChat() ?? null, bots: botNames() })
  const differ = (a, b) => { const out = new Set(); if (a && b) for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) out.add(k); return out }
  return {
    take,
    // checked: what a quick read asked for, {workers, items, chats: the ids, bots}. Without it: a full read, all of it.
    done(t, checked = null) {
      const part = (was, now, ids) => { if (!was || !now) return now; const out = new Map(was); for (const id of ids) if (now.has(id)) out.set(id, now.get(id)); else out.delete(id); return out }
      seen = checked && seen ? { ...t, workers: part(seen.workers, t.workers, checked.workers), links: part(seen.links, t.links, checked.items), chats: part(seen.chats, t.chats, checked.chats), bots: checked.bots ? t.bots : seen.bots } : t
      if (namesAt < t.at) { names = t.chats; namesNew = t.newest }
    },
    // The workspaces whose chats moved between the last read and this one: a full read keeps the other lists it has.
    chatsMoved: t => differ(seen?.chats, t.chats),
    // How long until the names may be looked at again, when a look left them out. 0: nothing is left out.
    owed: () => owed ? Math.max(1, namesAt + NAMES_MS - clock()) : 0,
    // files: which of ALL_FILES to look at. ended: also workers that ended, for what a read may have overwritten (worker.mjs
    // applies those by itself otherwise). null: nothing, or not known.
    moved(files, ended = false) {
      if (!seen) return null
      const has = f => files.has(f), want = { workers: new Set(), items: new Set(), chats: new Set(), bots: false }
      if (has('orchestration.db')) {
        const now = changes()?.workerMarks() ?? null
        for (const id of differ(seen.workers, now)) if (now.has(id) && (ended || LIVE.has(now.get(id).split('|')[0]))) want.workers.add(id)
      }
      if (has('bot-items.sqlite')) want.items = differ(seen.links, changes()?.linkMarks() ?? null)
      if (has('agent-session-domain.db')) {
        const newest = changes()?.newestChat() ?? null
        owed = newest !== null && newest === namesNew && lately(clock(), namesAt, NAMES_MS)
        if (newest !== null && !owed) { names = changes()?.chatNames() ?? null; namesAt = clock(); namesNew = newest }
        want.chats = differ(seen.chats, names)
      }
      if (has('bots')) want.bots = seen.bots !== null && botNames() !== seen.bots
      return want.workers.size || want.items.size || want.chats.size || want.bots ? want : null
    }
  }
}

// WAIT_MS joins the rows one act writes (a worker's start is several). GAP_MS lies between two reads. A quick read costs what
// it asks: BUDGET commands at once, and one more every REFILL_MS, so a storm of changes adds about ten a minute to the
// seventeen or so of the full reads. What waits is not lost: it is still different when its turn comes.
// One read may cost more than is left (many bots moved at once): no more than DEBT is owed for it, so the next comes 18 s later at most.
export const WAIT_MS = 250, GAP_MS = 1500, BUDGET = 10, DEBT = 2, REFILL_MS = 6000, FAIL_MS = 10000
// moved(files, ended) -> what to read or null. read(want) -> {asked, change} (change: for the panel, or null). send(change).
export function createQuick({ moved, owed = () => 0, read, send, looking = () => true, clock = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {} }) {
  let timer = null, later = null, busy = false, endedAt = -Infinity, left = BUDGET, at = clock(), stopped = false, after = false
  const fill = () => { const t = clock(); left = Math.min(BUDGET, left + Math.max(0, t - at) / REFILL_MS); at = t }
  function plan() {
    if (timer || busy || stopped) return
    fill()
    // endedAt lies ahead when the clock was put back: never longer than after a read that failed.
    const wait = Math.max(WAIT_MS, Math.min(endedAt + GAP_MS - clock(), FAIL_MS + GAP_MS), left >= 1 ? 0 : (1 - left) * REFILL_MS)
    timer = setTimer(run, wait)
    timer?.unref?.()
  }
  async function run() {
    timer = null
    if (stopped || !looking()) return
    // Also the workers that ended: the read puts their rows in place again.
    const want = moved(new Set(ALL_FILES), true)
    after = false
    if (!want) return
    busy = true
    let gap = 0
    try {
      const r = await read(want)
      fill(); left = Math.max(-DEBT, left - (r?.asked || 0))
      if (r?.change && !stopped) send(r.change)
    } catch (err) { gap = FAIL_MS; log(err) }
    busy = false; endedAt = clock() + gap
    check(new Set(ALL_FILES), true)
  }
  function check(files, ended = false) {
    if (stopped || !looking()) return
    if (ended) after = true
    if (timer || busy) return
    if (moved(files, after)) return plan()
    after = false
    const wait = owed()
    if (wait && !later) { later = setTimer(() => { later = null; check(new Set(ALL_FILES)) }, wait); later?.unref?.() }
  }
  return { check, stop() { stopped = true; clearTimer(timer); clearTimer(later); timer = later = null } }
}

// The bots' ids and names, from the folder Orca keeps for each. A file is read again only when it changed.
export function createBotNames(dir) {
  const kept = new Map()
  return () => {
    try {
      const out = []
      for (const name of readdirSync(dir)) {
        const file = join(dir, name, 'bot.json')
        if (!existsSync(file)) continue
        const s = statSync(file), sig = s.ino + '|' + s.mtimeMs + '|' + s.size
        let had = kept.get(name)
        if (had?.sig !== sig) { const b = JSON.parse(readFileSync(file, 'utf8')); kept.set(name, had = { sig, line: b.id + '|' + b.name }) }
        out.push(had.line)
      }
      return out.sort().join('\n')
    } catch { return null }
  }
}
