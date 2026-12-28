// The Gemini plan's name (for example "Google AI Pro"), which `agy usage` does not print. `agy acp` gives
// it when a session is opened (result._meta.antigravity.tier); no prompt is ever sent, so no quota is
// used. Every new session leaves an empty conversation in agy, so one is made once and resumed after.
// The field is Antigravity's own extension: without it the name is simply empty.
import { spawn } from 'node:child_process'
import { closeSync, constants, fchmodSync, fstatSync, mkdirSync, openSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { AGY_BIN } from './paths.mjs'

const DAY = 86400000, RETRY = 3600000, MAX_OUT = 1 << 20
export const AGY_PLAN_KEY = 'agyPlan:v1'
export const GEMINI_PLAN_MAX = 40
export function normalizeGeminiPlan(value) {
  if (typeof value !== 'string') return ''
  const clean = value.replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, GEMINI_PLAN_MAX).trim() : ''
}
const planName = tier => normalizeGeminiPlan(tier?.name).replace(/^Google AI\s+(?=\S)/i, '')

// The folder agy is started in: agy may take what lies there for instructions, so it has to be this user's own, a real folder
// (no link), and nobody else's to write in, now or before. Its name stays, because a session is resumed in the folder it was
// made in. Throws when it is not so; then agy is not started and the plan has no name.
export function ownFolder(path, uid = process.getuid()) {
  const up = statSync(dirname(path))
  if (up.uid !== uid && up.uid !== 0 || up.mode & 0o022 && !(up.mode & 0o1000)) throw Error('The temporary folder is open to others')
  try { mkdirSync(path, { mode: 0o700 }) } catch (e) { if (e.code !== 'EEXIST') throw e }
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const s = fstatSync(fd)
    if (!s.isDirectory() || s.uid !== uid || s.mode & 0o022) throw Error('The folder is not this user\'s own')
    if (s.mode & 0o077) fchmodSync(fd, 0o700) // made by a version before 1.2
  } finally { closeSync(fd) }
}

// Resolves {name, session, created}; never rejects. created: session/new was asked for.
export function readAgyTier({ bin = AGY_BIN, session = '', mayCreate = true, cwd = join(tmpdir(), 'bot-control-agy'), timeout = 15000 } = {}) {
  return new Promise(resolve => {
    let out = { name: '', session, created: false }, buf = '', size = 0, child, timer, done = false
    const finish = () => {
      if (done) return
      done = true; clearTimeout(timer)
      try { child?.stdin.end() } catch {}
      try { child?.kill('SIGTERM') } catch {}
      const hard = setTimeout(() => { try { child?.kill('SIGKILL') } catch {} }, 2000)
      hard.unref?.(); child?.once('exit', () => clearTimeout(hard))
      resolve(out)
    }
    const send = (id, method, params) => { try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') } catch { finish() } }
    const create = () => { if (!mayCreate) return finish(); out.created = true; send(3, 'session/new', { cwd, mcpServers: [] }) }
    const take = m => {
      if (m?.method || ![1, 2, 3].includes(m?.id)) return
      const r = m.error ? null : m.result
      if (m.id === 1) return !r ? finish() : session ? send(2, 'session/resume', { sessionId: session, cwd, mcpServers: [] }) : create()
      if (m.id === 2 && !r) { out.session = ''; return create() }
      if (r) out.name = planName(r._meta?.antigravity?.tier)
      if (m.id === 3 && typeof r?.sessionId === 'string') out.session = r.sessionId
      finish()
    }
    try {
      ownFolder(cwd)
      child = spawn(bin, ['acp'], { cwd, stdio: ['pipe', 'pipe', 'ignore'], shell: false })
    } catch { return finish() }
    timer = setTimeout(finish, timeout)
    child.on('error', finish); child.on('exit', finish); child.stdin.on('error', finish)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', d => {
      if (done) return
      if ((size += d.length) > MAX_OUT) return finish()
      buf += d
      for (let i; !done && (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { let m; try { m = JSON.parse(buf.slice(0, i)) } catch { continue }; take(m) }
    })
    send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
  })
}

// When to read: once a day (an hour after a read that gave no name), on the refresh button, and when the Antigravity account changed.
// key: usage-accounts' agyKey ('' = the account is not known, no name). Stored: key, name, times and
// agy's session id.
export function createAgyPlan({ storage, read = readAgyTier, clock = Date.now } = {}) {
  let kept = null, flight = null, turn = 0, storing = Promise.resolve()
  const load = async () => {
    if (kept) return
    let v = null
    try { v = await storage?.get?.(AGY_PLAN_KEY) } catch {}
    const s = x => typeof x === 'string' ? x : '', n = x => Number.isFinite(x) ? x : 0
    kept = { key: s(v?.key), name: normalizeGeminiPlan(v?.name), at: n(v?.at), session: s(v?.session), newAt: n(v?.newAt) }
  }
  const store = () => storing = storing.then(async () => {
    const { key, name, at, session, newAt } = kept
    if (key || session || newAt) await storage?.set?.(AGY_PLAN_KEY, key ? { v: 1, ...kept } : { v: 1, session, newAt })
    else await storage?.delete?.(AGY_PLAN_KEY)
  }).catch(() => {})
  return {
    name: key => key && kept?.key === key ? kept.name : '',
    // Usage was turned off: the name and the account go, also what a read on its way brings. Of agy's session its id and time
    // stay, so that it is resumed when Usage is on again and no pile of empty conversations grows.
    async forget() {
      turn++; await load()
      kept = { key: '', name: '', at: 0, session: kept.session, newAt: kept.newAt }
      await store()
    },
    // Resolves true when the name to show changed.
    refresh(key, force = false) {
      if (flight) return flight
      flight = (async () => {
        const first = !kept, mine = turn
        await load()
        if (!key || mine !== turn) return false
        const now = clock(), same = kept.key === key
        if (!force && same && now >= kept.at && now - kept.at < (kept.name ? DAY : RETRY)) return first && !!kept.name
        const was = same ? kept.name : ''
        // A session that cannot be resumed is replaced at most once a day, so refreshing and retrying leave no pile.
        const r = await read({ session: kept.session, mayCreate: !same && !!kept.key || !kept.newAt || now - kept.newAt >= DAY })
        if (mine !== turn) { if (r.created) { kept = { ...kept, session: r.session || kept.session, newAt: now }; await store() } return false }
        kept = { key, name: r.name, at: now, session: r.session || kept.session, newAt: r.created ? now : kept.newAt }
        await store()
        return mine === turn && (first || kept.name !== was)
      })().catch(() => false).finally(() => { flight = null })
      return flight
    }
  }
}
