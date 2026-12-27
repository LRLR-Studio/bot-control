// The bots that live in an Orca on another computer, read beside the main read. That computer may answer slowly, or not at
// all while it sleeps, so the main read does not wait for it. A read starts a round here
// and goes on with the last round's answer; when the answer is another one, changed() asks for the snapshot again.
// What is not known now is never shown as now: a round that fails drops the answer (the bot shows as away), and an answer
// older than FRESH_MS is not given out. Only the first read after such a pause waits, WAIT_MS at most.
// A round is `worktree ps`, the bot's chats and the newest mail. Who lives there is asked every WHO_MS, and at once when the
// list of workspaces no longer has that name.
// Provides to worker.mjs: createPeers. It reads only, and knows nothing about the panel.
import { lately } from './words.mjs'

export const FRESH_MS = 90000, WAIT_MS = 3000, GAP_MS = 10000, WHO_MS = 300000, NOBODY_MS = 60000
const MAIL = 200, MAIL_MAX = 1000, MAIL_NEW = 50

// run(args, signal, environment). environments(signal): the saved ones' names. ok: {bot, chat}, whether a name or an id is one;
// {arg}, how a command names a bot.
// isSelf(bot): that Orca holds one of this one's bots, so it is this one seen from outside.
// windowMs: how far back mail counts. at(message): its time.
export function createPeers({ run, environments, ok, clock = Date.now, changed = () => {}, isSelf, windowMs, at, sleep = ms => new Promise(r => setTimeout(r, ms).unref?.()) }) {
  const homes = new Map(), answers = new Map() // by the bot's name, lower case
  let flight = null, startedAt = 0, stop = new AbortController(), given = ''
  const key = spec => spec.name.toLowerCase()
  const ask = (env, ...args) => run(args, stop.signal, env)

  // Which saved Orca holds the bot: {env, bot, at}, {env: '', at} when none does, null when one of them did not answer.
  async function find(spec, avoid) {
    const mine = b => !b.server && ok.bot(b.name) && ((spec.realId && b.id === spec.realId) || b.name.toLowerCase() === key(spec))
    const envs = (await environments(stop.signal)).filter(e => e !== avoid)
    let silent = false
    for (const env of envs) {
      let bots
      try { bots = (await ask(env, 'bot', 'list'))?.bots || [] } catch { silent = true; continue }
      const bot = bots.some(b => !b.server && isSelf(b)) ? null : bots.find(mine)
      if (bot) return { env, bot, at: clock() }
    }
    return silent ? null : { env: '', at: clock() }
  }
  async function mailOf(env, had) {
    const page = async n => { const r = await ask(env, 'orchestration', 'inbox', '--full', '--limit', String(n)); return Array.isArray(r?.messages) ? r.messages : [] }
    try {
      if (had?.length) {
        const rows = await page(MAIL_NEW), ids = new Set(rows.map(m => m?.id))
        if (rows.length < MAIL_NEW || had.some(m => ids.has(m?.id))) return [...rows, ...had.filter(m => !ids.has(m?.id))].slice(0, MAIL_MAX)
      }
      const rows = await page(MAIL), oldest = Math.min(...rows.map(at).filter(Boolean))
      return rows.length >= MAIL && oldest > clock() - windowMs ? await page(MAIL_MAX) : rows
    } catch { return had || [] }
  }
  async function one(spec, avoid, shared) {
    const k = key(spec), had = answers.get(k), once = (env, name, f) => shared.get(env + name) || shared.set(env + name, f()).get(env + name)
    let who = homes.get(k)
    if (!who || clock() - who.at >= (who.env ? WHO_MS : NOBODY_MS)) { who = await find(spec, avoid); if (who) homes.set(k, who); else homes.delete(k) }
    if (!who?.env) return null
    const list = () => once(who.env, 'ps', () => ask(who.env, 'worktree', 'ps', '--limit', '10000'))
    const here = rows => rows.filter(t => String(t.bot || '').toLowerCase() === who.bot.name.toLowerCase() && !t.isArchived)
    let rows
    // No answer: it sleeps, or this Orca is paired with it under another name now. Looked for again after NOBODY_MS.
    try { rows = (await list())?.worktrees || [] } catch (err) { homes.set(k, { ...who, at: Math.min(who.at, clock() - WHO_MS + NOBODY_MS) }); throw err }
    if (!here(rows).length && who.at < startedAt) { // renamed or moved away
      who = await find(spec, avoid); if (who) homes.set(k, who); else homes.delete(k)
      if (!who?.env) return null
      rows = (await list())?.worktrees || []
    }
    const agents = here(rows).flatMap(t => t.agents || [])
    let chats
    try { chats = ((await ask(who.env, 'bot', 'chats', '--bot', ok.arg(who.bot), '--all'))?.chats || []).filter(c => ok.chat(c.id)) } catch { chats = had?.chats || [] }
    const messages = await once(who.env, 'mail', () => mailOf(who.env, had?.env === who.env ? had.messages : null))
    return { at: clock(), env: who.env, bot: who.bot, name: who.bot.name, agents, chats, messages }
  }
  const usable = k => { const a = answers.get(k); return a && lately(clock(), a.at, FRESH_MS) ? a : null }
  // What the snapshot shows of the answers.
  const sum = () => JSON.stringify([...answers.keys()].sort().map(k => { const a = usable(k); return a && [k, a.env, a.name, a.agents.map(g => [g.paneKey, g.state, g.title]), a.chats.map(c => [c.id, c.title, c.closed, c.home]), a.messages.length, a.messages[0]?.id] }))
  async function round(specs, avoid) {
    const shared = new Map(), signal = stop.signal
    await Promise.all(specs.map(async spec => {
      let a = null
      try { a = await one(spec, avoid, shared) } catch {}
      if (signal.aborted) return
      if (a) answers.set(key(spec), a); else answers.delete(key(spec))
    }))
  }
  return {
    // Starts a round for these bots unless one runs or has just run. avoid: the environment that is this Orca itself.
    async look(specs, avoid = '') {
      if (!specs.length) return
      const paused = !lately(clock(), startedAt, FRESH_MS)
      if (!flight && !lately(clock(), startedAt, GAP_MS)) {
        startedAt = clock()
        const signal = stop.signal
        flight = round(specs, avoid).finally(() => { if (signal.aborted) return; flight = null; if (sum() !== given) changed() })
      }
      if (paused && flight) await Promise.race([flight, sleep(WAIT_MS)])
    },
    // Once per full snapshot, before get().
    give() { given = sum() },
    // The bot's answer {env, bot, agents, chats, messages}, or null: not known now.
    get: spec => usable(key(spec)),
    // Mail read there in between.
    learn(env, rows) { const told = sum() === given; for (const a of answers.values()) if (a.env === env) { const ids = new Set(rows.map(m => m?.id)); a.messages = [...rows, ...a.messages.filter(m => !ids.has(m?.id))].slice(0, MAIL_MAX) } if (told) given = sum() },
    close() { stop.abort(); stop = new AbortController(); flight = null; startedAt = 0; answers.clear(); homes.clear() }
  }
}
