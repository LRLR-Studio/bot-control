// Optional local Grok CLI auxiliary plan lookup when Orca's Grok OAuth reading omits planType.
// Off by default (`usage.askGrok: "no"`). Runs ONLY fixed read-only commands (`grok whoami --format json`
// and `grok usage --json`) from trusted local paths with shell: false, a minimal environment (excluding
// ORCA_PAIRING_CODE, ORCA_ENVIRONMENT and unrelated variables), a single shared real-time deadline across
// all subcommands, and an output byte cap. Verifies exact in-memory email match BEFORE and AFTER `usage`
// plus matching period and valid non-expired resetsAt (second/ms precision only) before accepting a strictly
// allow-listed tier name. Never reads auth files/tokens, never stores/logs/forwards emails, ids, or raw
// output, and never overrides an Orca-verified automatic plan or modifies usage limits.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, realpathSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { grokCliPlaces } from './paths.mjs'
import { ownFolder } from './usage-agy-plan.mjs'
import { formatTrustedGrokCliPlan } from './usage-plans.mjs'

const HOUR = 3600000
const MINUTE = 60000
export const GROK_PLAN_TTL = 6 * HOUR
export const GROK_PLAN_RETRY = 10 * MINUTE
export const GROK_CLI_TIMEOUT = 8000
export const GROK_CLI_MAX_BYTES = 65536
export const GROK_CACHE_MAX_ENTRIES = 8

const GROK_SAFE_ENV_KEYS = [
  'HOME', 'USER', 'LOGNAME', 'TMPDIR',
  'LANG', 'LC_ALL', 'LC_CTYPE',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME'
]
const SAFE_DEFAULT_PATH = '/usr/bin:/bin:/usr/sbin:/sbin'

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const normStr = v => typeof v === 'string' ? v.trim() : ''
const normEmail = v => typeof v === 'string' ? v.trim().toLowerCase() : ''
const looksLikeEmail = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
const GENERIC_ID = /^(?:grok(?:\s+account)?|oauth|cli|account|default|unknown|none|null|undefined|system|user|local|anonymous|anon|guest|me|self)$/i
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/
const defaultFs = { lstatSync, realpathSync, statSync }

// Builds a minimal allow-listed child environment so ORCA_PAIRING_CODE, ORCA_ENVIRONMENT,
// API keys, tokens, and unrelated host variables are never inherited by the Grok CLI process.
export function minimalGrokEnv(sourceEnv = process.env) {
  const out = { PATH: SAFE_DEFAULT_PATH, NO_COLOR: '1', TERM: 'dumb' }
  if (sourceEnv && typeof sourceEnv === 'object') {
    for (const k of GROK_SAFE_ENV_KEYS) {
      const v = sourceEnv[k]
      if (typeof v === 'string' && v.length > 0 && !v.includes('\0')) out[k] = v
    }
  }
  return out
}

function isSafeGrokArgs(args) {
  if (!Array.isArray(args)) return false
  if (args.length === 3 && args[0] === 'whoami' && args[1] === '--format' && args[2] === 'json') return true
  if (args.length === 2 && args[0] === 'usage' && args[1] === '--json') return true
  return false
}

function checkTrustedPath(cand, uid, fs) {
  if (typeof cand !== 'string' || !cand.startsWith('/') || /[\p{Cc}]/u.test(cand)) return ''
  try {
    const lst = fs.lstatSync(cand)
    if (lst.uid !== uid && lst.uid !== 0) return ''
    const cParent = fs.statSync(dirname(cand))
    if ((cParent.uid !== uid && cParent.uid !== 0) || ((cParent.mode & 0o002) && !(cParent.mode & 0o1000))) return ''
    const real = fs.realpathSync(cand)
    if (typeof real !== 'string' || !real.startsWith('/') || /[\p{Cc}]/u.test(real)) return ''
    const st = fs.statSync(real)
    if (!st.isFile() || !(st.mode & 0o111) || (st.mode & 0o002)) return ''
    if (st.uid !== uid && st.uid !== 0) return ''
    const rParent = fs.statSync(dirname(real))
    if ((rParent.uid !== uid && rParent.uid !== 0) || ((rParent.mode & 0o002) && !(rParent.mode & 0o1000))) return ''
    // Return the validated candidate path (not resolved realpath) so multi-call symlinks like
    // `~/.local/bin/grok -> ~/.grok/bin/grok -> agent-host` preserve argv[0] = grok.
    return cand
  } catch {
    return ''
  }
}

export function resolveTrustedGrokBin({ bin = '', home = homedir(), env = process.env, uid = process.getuid?.() ?? 0, fs = defaultFs } = {}) {
  if (typeof bin === 'string' && bin) return checkTrustedPath(bin, uid, fs)
  const explicit = env?.GROK_CLI_COMMAND
  if (explicit !== undefined && explicit !== null && explicit !== '') {
    return checkTrustedPath(explicit, uid, fs)
  }
  for (const cand of grokCliPlaces(home)) {
    const ok = checkTrustedPath(cand, uid, fs)
    if (ok) return ok
  }
  return ''
}

export function parseResetTimestampMs(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null
    if (value >= 1e12 && value < 1e15) return Math.trunc(value)
    if (value >= 1e9 && value < 1e12) return Math.round(value * 1000)
    return null
  }
  if (typeof value === 'string') {
    const s = value.trim()
    if (!ISO_TS_RE.test(s)) return null
    const ms = Date.parse(s)
    return Number.isFinite(ms) && ms > 0 ? ms : null
  }
  return null
}

// Verifies both reset timestamps are valid, non-expired (> now), and match either identically
// or within second vs millisecond precision only (floor or round to nearest second).
export function sameResetTimestamp(aMs, bMs, now = Date.now()) {
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs) || !Number.isFinite(now)) return false
  if (aMs <= 0 || bMs <= 0 || aMs <= now || bMs <= now) return false
  if (aMs === bMs) return true
  if (aMs % 1000 !== 0 && bMs % 1000 !== 0) return false
  return Math.abs(aMs - bMs) < 1000 && (
    Math.floor(aMs / 1000) === Math.floor(bMs / 1000) ||
    Math.round(aMs / 1000) === Math.round(bMs / 1000)
  )
}

export function normalizeGrokPeriod(raw) {
  if (typeof raw !== 'string') return ''
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (s === 'weekly' || s === 'week' || s === '7d' || s === '7_day' || s === '7_days') return 'weekly'
  if (s === 'session' || s === '5h' || s === 'five_hour' || s === '5_hour' || s === '5_hours') return 'session'
  if (s === 'monthly' || s === 'month' || s === '30d' || s === '30_day' || s === '30_days') return 'monthly'
  if (s === 'daily' || s === 'day' || s === '24h' || s === '24_hour' || s === '1d') return 'daily'
  if (s === 'hourly' || s === 'hour' || s === '1h' || s === '1_hour') return 'hourly'
  return ''
}

export function normalizeOrcaGrokPeriod(window, minutes = null) {
  const p = normalizeGrokPeriod(window)
  if (!p) return ''
  const mins = Number(minutes)
  if (Number.isFinite(mins) && mins > 0) {
    if (p === 'weekly' && mins !== 10080) return ''
    if (p === 'session' && mins !== 300) return ''
    if (p === 'daily' && mins !== 1440) return ''
    if (p === 'hourly' && mins !== 60) return ''
    if (p === 'monthly' && (mins < 28 * 1440 || mins > 31 * 1440)) return ''
  }
  return p
}

function provenancePrefix(meta) {
  const raw = normStr(meta?.authProvenance)
  if (!raw) return ''
  const m = /^(.+?)\s+\([^()]{1,64}\)\s*$/.exec(raw)
  const prefix = (m ? m[1] : raw).trim()
  return prefix && !GENERIC_ID.test(prefix) ? prefix : ''
}

function emptyContext({ hasOrcaPlan = false, connected = false, mismatched = false } = {}) {
  return { eligible: false, hasOrcaPlan, connected, mismatched, bindingKey: '', windowSig: '', updatedAt: 0, email: '', periods: {} }
}

// Extracts an in-memory-only verification context for Grok from `orca account list --json`.
// Fails closed whenever Orca already provides a verified plan, the reading is unreadable/stale/
// mismatched/signed-out, email is missing or conflicting, or no valid non-expired period window exists.
export function extractOrcaGrokContext(result, parsedGrok, accountKey = '', now = Date.now()) {
  const hasOrcaPlan = !!(parsedGrok && typeof parsedGrok.plan === 'string' && parsedGrok.plan.trim())
  const connected = !!parsedGrok?.connected
  const mismatched = !!parsedGrok?.mismatched
  if (!parsedGrok || !connected || mismatched || hasOrcaPlan || parsedGrok.fetching || parsedGrok.unreadable || parsedGrok.status !== 'ok') {
    return emptyContext({ hasOrcaPlan, connected, mismatched })
  }
  const reading = isObj(result?.rateLimits?.grok) ? result.rateLimits.grok : null
  if (!reading || reading.status !== 'ok' || reading.error != null) {
    return emptyContext({ hasOrcaPlan, connected, mismatched })
  }
  if (typeof reading.planType === 'string' && reading.planType.trim()) {
    return emptyContext({ hasOrcaPlan: true, connected, mismatched })
  }
  const updatedAt = Number.isFinite(reading.updatedAt) && reading.updatedAt > 0 ? Number(reading.updatedAt) : 0
  if (!updatedAt || now - updatedAt > 12 * HOUR) {
    return emptyContext({ hasOrcaPlan, connected, mismatched })
  }

  // Collect all email cues across Orca's grok section and reading metadata; require exactly one consistent email.
  const emails = new Set()
  const addEmail = v => { const e = normEmail(v); if (looksLikeEmail(e)) emails.add(e) }
  const sec = isObj(result?.grok) ? result.grok : null
  if (sec) {
    if (typeof sec.activeAccountId === 'string' && sec.activeAccountId) {
      const acc = Array.isArray(sec.accounts) ? sec.accounts.find(a => a?.id === sec.activeAccountId) : null
      addEmail(acc?.email)
    } else if (sec.activeAccountId === null) {
      addEmail(sec.currentAccount?.email)
      addEmail(sec.systemDefaultEmail)
      addEmail(sec.systemDefault?.email)
    }
  }
  const meta = isObj(reading.usageMetadata) ? reading.usageMetadata : null
  if (meta) {
    addEmail(meta.readingAccount?.email)
    addEmail(meta.account?.email)
    addEmail(provenancePrefix(meta))
    addEmail(meta.loginIdentity)
  }
  if (emails.size !== 1) {
    return emptyContext({ hasOrcaPlan, connected, mismatched })
  }
  const email = [...emails][0]

  // Extract valid non-expired period -> resetsAtMs map from Orca's parsed limits.
  const periods = {}
  const ambiguous = new Set()
  for (const l of Array.isArray(parsedGrok.limits) ? parsedGrok.limits : []) {
    if (!l || l.stale) continue
    const period = normalizeOrcaGrokPeriod(l.window, l.minutes)
    const resetMs = parseResetTimestampMs(l.resetsAt)
    if (!period || !resetMs || resetMs <= now) continue
    if (Object.hasOwn(periods, period) && periods[period] !== resetMs) {
      ambiguous.add(period)
      continue
    }
    periods[period] = resetMs
  }
  for (const p of ambiguous) delete periods[p]
  const periodKeys = Object.keys(periods).sort()
  if (!periodKeys.length) {
    return emptyContext({ hasOrcaPlan, connected, mismatched })
  }

  const bindingKey = createHash('sha256')
    .update(JSON.stringify(['grok-cli-v1', email, typeof accountKey === 'string' ? accountKey : '']))
    .digest('hex')
    .slice(0, 24)
  const windowSig = createHash('sha256')
    .update(JSON.stringify(periodKeys.map(p => [p, Math.floor(periods[p] / 1000)])))
    .digest('hex')
    .slice(0, 24)
  return { eligible: true, hasOrcaPlan: false, connected: true, mismatched: false, bindingKey, windowSig, updatedAt, email, periods }
}

function extractWhoamiIdentity(whoami) {
  if (!isObj(whoami) || whoami.isAuthenticated !== true) {
    return { ok: false, reason: 'cli_logged_out', email: '', userId: '' }
  }
  if (whoami.status !== undefined && whoami.status !== null) {
    if (typeof whoami.status !== 'string' || whoami.status.trim().toLowerCase() !== 'authenticated') {
      return { ok: false, reason: 'cli_logged_out', email: '', userId: '' }
    }
  }
  const email = normEmail(whoami.userInfo?.email)
  if (!looksLikeEmail(email)) return { ok: false, reason: 'missing_email', email: '', userId: '' }
  const rawUid = whoami.userInfo?.userId
  const userId = typeof rawUid === 'number' && Number.isFinite(rawUid) ? String(rawUid)
    : typeof rawUid === 'string' && rawUid.trim() ? rawUid.trim() : ''
  return { ok: true, reason: '', email, userId }
}

// Pure fail-closed verifier combining Orca's in-memory Grok context with `grok whoami --format json`
// (pre-check and optional post-usage check) and `grok usage --json`. Requires exact email match
// (and identical CLI identity before/after usage when provided) plus matching period + valid resetsAt.
export function verifyGrokCliPlan({ orcaContext, whoami, whoamiAfter = null, usage, now = Date.now() } = {}) {
  if (!orcaContext?.eligible || !looksLikeEmail(orcaContext.email)) return { ok: false, reason: 'ineligible' }
  const expectedEmail = normEmail(orcaContext.email)
  const before = extractWhoamiIdentity(whoami)
  if (!before.ok) return { ok: false, reason: before.reason }
  if (before.email !== expectedEmail) return { ok: false, reason: 'email_mismatch' }

  if (whoamiAfter !== null && whoamiAfter !== undefined) {
    const after = extractWhoamiIdentity(whoamiAfter)
    if (!after.ok) return { ok: false, reason: after.reason }
    if (after.email !== expectedEmail || after.email !== before.email) return { ok: false, reason: 'cli_switched' }
    if (before.userId && after.userId && before.userId !== after.userId) return { ok: false, reason: 'cli_switched' }
  }

  if (!isObj(usage) || usage.status !== 'ok') return { ok: false, reason: 'usage_not_ok' }
  if (usage.partialFailure !== undefined && usage.partialFailure !== null) return { ok: false, reason: 'partial_failure' }
  const plan = formatTrustedGrokCliPlan(usage.plan)
  if (!plan) return { ok: false, reason: 'untrusted_plan' }
  const period = normalizeGrokPeriod(usage.period)
  if (!period || !isObj(orcaContext.periods) || !Object.hasOwn(orcaContext.periods, period)) {
    return { ok: false, reason: 'period_mismatch' }
  }
  const cliResetMs = parseResetTimestampMs(usage.resetsAt)
  if (!cliResetMs) return { ok: false, reason: 'invalid_reset' }
  if (!sameResetTimestamp(orcaContext.periods[period], cliResetMs, now)) {
    return { ok: false, reason: 'reset_mismatch' }
  }
  return { ok: true, plan, period, resetsAtMs: cliResetMs }
}

// Executes one fixed Grok CLI JSON subcommand without a shell, with minimal environment,
// strict timeout, abort support, child cleanup, and output byte limit.
export function execGrokJson(bin, args, {
  cwd = join(tmpdir(), 'bot-control-grok'),
  timeout = GROK_CLI_TIMEOUT,
  maxBytes = GROK_CLI_MAX_BYTES,
  env = null,
  signal = null
} = {}) {
  return new Promise(resolve => {
    if (!bin || !isSafeGrokArgs(args)) return resolve({ ok: false, reason: 'invalid_invocation', data: null })
    if (signal?.aborted) return resolve({ ok: false, reason: 'aborted', data: null })
    if (!Number.isFinite(timeout) || timeout <= 0) return resolve({ ok: false, reason: 'timeout', data: null })
    let child, timer, done = false, size = 0
    const chunks = []
    const onAbort = () => finish({ ok: false, reason: 'aborted', data: null })
    const finish = result => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (signal) try { signal.removeEventListener('abort', onAbort) } catch {}
      if (child) {
        if (!result.ok) try { child.stdout?.destroy?.() } catch {}
        if (child.exitCode === null && child.signalCode === null) {
          try { child.kill('SIGTERM') } catch {}
          const hard = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
              try { child.kill('SIGKILL') } catch {}
            }
          }, 1000)
          hard.unref?.()
          child.once('exit', () => clearTimeout(hard))
        }
      }
      resolve(result)
    }
    try {
      ownFolder(cwd)
      const childEnv = env && typeof env === 'object' ? env : minimalGrokEnv(process.env)
      child = spawn(bin, args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'ignore'], shell: false })
    } catch {
      return finish({ ok: false, reason: 'spawn_error', data: null })
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => finish({ ok: false, reason: 'timeout', data: null }), Math.trunc(timeout))
    child.on('error', () => finish({ ok: false, reason: 'spawn_error', data: null }))
    child.stdout.on('data', buf => {
      if (done) return
      size += buf.length
      if (size > maxBytes) return finish({ ok: false, reason: 'overflow', data: null })
      chunks.push(buf)
    })
    child.on('close', (code, exitSignal) => {
      if (done) return
      if (code !== 0 || exitSignal) return finish({ ok: false, reason: 'exit_error', data: null })
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!isObj(parsed)) return finish({ ok: false, reason: 'invalid_json', data: null })
        finish({ ok: true, reason: '', data: parsed })
      } catch {
        finish({ ok: false, reason: 'invalid_json', data: null })
      }
    })
  })
}

// Runs `whoami --format json` -> `usage --json` -> `whoami --format json` under one shared real-time
// deadline (`timeout`, default 8000ms total across all subcommands). Confirms exact email match before
// calling `usage`, re-verifies CLI identity after `usage` to close mid-call CLI account-switch TOCTOU,
// and re-checks Orca's live active account (`isStillValid`) before accepting any plan. Never rejects.
export async function readGrokCliPlan({
  orcaContext,
  bin = '',
  cwd = join(tmpdir(), 'bot-control-grok'),
  timeout = GROK_CLI_TIMEOUT,
  maxBytes = GROK_CLI_MAX_BYTES,
  exec = execGrokJson,
  resolveBin = resolveTrustedGrokBin,
  clock = Date.now,
  realClock = Date.now,
  env = null,
  signal = null,
  isStillValid = () => true
} = {}) {
  if (!orcaContext?.eligible || !looksLikeEmail(orcaContext.email) || signal?.aborted || !isStillValid()) {
    return { ok: false, reason: 'ineligible' }
  }
  const resolvedBin = exec === execGrokJson ? resolveBin({ bin }) : (bin || 'grok')
  if (!resolvedBin) return { ok: false, reason: 'no_bin' }

  const budgetMs = Number.isFinite(timeout) && timeout > 0 ? Math.trunc(timeout) : GROK_CLI_TIMEOUT
  const deadline = realClock() + budgetMs
  const remaining = () => Math.max(0, Math.floor(deadline - realClock()))

  const rem1 = remaining()
  if (rem1 <= 0) return { ok: false, reason: 'timeout' }
  const whoRes1 = await exec(resolvedBin, ['whoami', '--format', 'json'], { cwd, timeout: rem1, maxBytes, env, signal })
  if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale_context' }
  if (!whoRes1?.ok || !isObj(whoRes1.data)) return { ok: false, reason: whoRes1?.reason || 'whoami_error' }

  const id1 = extractWhoamiIdentity(whoRes1.data)
  if (!id1.ok) return { ok: false, reason: id1.reason }
  if (id1.email !== normEmail(orcaContext.email)) return { ok: false, reason: 'email_mismatch' }

  const rem2 = remaining()
  if (rem2 <= 0) return { ok: false, reason: 'timeout' }
  const usageRes = await exec(resolvedBin, ['usage', '--json'], { cwd, timeout: rem2, maxBytes, env, signal })
  if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale_context' }
  if (!usageRes?.ok || !isObj(usageRes.data)) return { ok: false, reason: usageRes?.reason || 'usage_error' }

  // Pre-verify usage shape/plan/period/reset before spending a third subprocess on post-usage whoami.
  const preCheck = verifyGrokCliPlan({ orcaContext, whoami: whoRes1.data, usage: usageRes.data, now: clock() })
  if (!preCheck.ok) return preCheck

  const rem3 = remaining()
  if (rem3 <= 0) return { ok: false, reason: 'timeout' }
  const whoRes2 = await exec(resolvedBin, ['whoami', '--format', 'json'], { cwd, timeout: rem3, maxBytes, env, signal })
  if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale_context' }
  if (!whoRes2?.ok || !isObj(whoRes2.data)) return { ok: false, reason: whoRes2?.reason || 'whoami_post_error' }

  return verifyGrokCliPlan({ orcaContext, whoami: whoRes1.data, whoamiAfter: whoRes2.data, usage: usageRes.data, now: clock() })
}

// Bounded in-memory cache + per-(account, period-window) deduplication & retry management +
// race/switch/rollover/inversion protection for Grok CLI plans.
// Stores ONLY opaque binding/window keys, trusted tier names, and timestamps; zero emails, ids, or raw responses.
export function createGrokPlan({
  read = readGrokCliPlan,
  clock = Date.now,
  getContext = null,
  isEnabled = () => true,
  ttl = GROK_PLAN_TTL,
  retry = GROK_PLAN_RETRY,
  maxEntries = GROK_CACHE_MAX_ENTRIES
} = {}) {
  const cap = Math.max(1, Number(maxEntries) || GROK_CACHE_MAX_ENTRIES)
  const cache = new Map()
  const highWater = new Map()
  let activeKey = '', activeWinSig = '', turn = 0, reqSeq = 0
  let flight = null, flightKey = '', flightWindowSig = '', flightSeq = 0, flightAbort = null

  const slotKey = (bk, ws) => bk + '|' + ws
  const setBounded = (map, k, v, limit) => {
    map.delete(k)
    map.set(k, v)
    while (map.size > limit) map.delete(map.keys().next().value)
  }
  const clearAccountCache = bk => {
    if (!bk) return
    const prefix = bk + '|'
    for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k)
  }
  const abortFlight = () => {
    if (flightAbort) {
      const ac = flightAbort
      flightAbort = null
      try { ac.abort() } catch {}
    }
  }

  function forget() {
    abortFlight()
    turn++
    reqSeq++
    activeKey = ''
    activeWinSig = ''
    flight = null
    flightKey = ''
    flightWindowSig = ''
    flightSeq = 0
    cache.clear()
    highWater.clear()
  }

  function checkNotInverted(ctx) {
    if (!ctx?.eligible || !ctx.bindingKey || !(ctx.updatedAt > 0)) return false
    const prev = highWater.get(ctx.bindingKey)
    if (prev !== undefined && ctx.updatedAt < prev) return false
    if (prev === undefined || ctx.updatedAt > prev) {
      setBounded(highWater, ctx.bindingKey, ctx.updatedAt, cap * 2)
    }
    return true
  }

  function sync(ctx) {
    if (!isEnabled()) {
      if (activeKey || cache.size || flight || highWater.size) forget()
      return false
    }
    if (!ctx?.eligible || !ctx.bindingKey || !ctx.windowSig) {
      if (activeKey || flight) {
        clearAccountCache(activeKey)
        activeKey = ''
        activeWinSig = ''
        reqSeq++
        abortFlight()
      }
      return false
    }
    if (activeKey && activeKey !== ctx.bindingKey) {
      clearAccountCache(activeKey)
      activeWinSig = ''
      reqSeq++
      abortFlight()
    } else if (activeKey === ctx.bindingKey && activeWinSig && activeWinSig !== ctx.windowSig) {
      // Same account rolled from W1 -> W2: supersede in-flight W1 so W1's success or failure
      // never overwrites or blocks W2 with a retry cooldown.
      reqSeq++
      abortFlight()
    }
    activeKey = ctx.bindingKey
    activeWinSig = ctx.windowSig
    return checkNotInverted(ctx)
  }

  function validCachedPlan(ctx, now) {
    const entry = cache.get(slotKey(ctx.bindingKey, ctx.windowSig))
    if (!entry || entry.failed || !entry.plan) return ''
    if (now < entry.at || now - entry.at >= ttl) return ''
    if (ctx.updatedAt < entry.orcaUpdatedAt) return ''
    const orcaReset = ctx.periods?.[entry.period]
    if (!sameResetTimestamp(orcaReset, entry.resetsAtMs, now)) return ''
    return entry.plan
  }

  return {
    forget,
    sync,
    name(ctx) {
      if (!sync(ctx)) return ''
      return validCachedPlan(ctx, clock())
    },
    refresh(ctx, force = false) {
      if (!sync(ctx)) return Promise.resolve(false)
      const now = clock()
      const startKey = ctx.bindingKey
      const startWinSig = ctx.windowSig
      const startEmail = ctx.email
      const startUpdatedAt = ctx.updatedAt
      const ck = slotKey(startKey, startWinSig)
      const existing = cache.get(ck)
      const cachedNow = validCachedPlan(ctx, now)
      if (!force) {
        if (cachedNow) return Promise.resolve(false)
        if (existing?.failed && now >= existing.at && now - existing.at < retry) {
          return Promise.resolve(false)
        }
        if (flight && flightKey === startKey && flightWindowSig === startWinSig) {
          return flight
        }
      }
      abortFlight()
      const ac = new AbortController()
      flightAbort = ac
      const myTurn = turn
      const mySeq = ++reqSeq
      const liveCtx = () => (typeof getContext === 'function' ? getContext() : ctx)
      const isStillValid = () => {
        if (!isEnabled() || myTurn !== turn || mySeq !== reqSeq || ac.signal.aborted) return false
        const cur = liveCtx()
        if (!cur?.eligible || cur.bindingKey !== startKey || cur.windowSig !== startWinSig || cur.email !== startEmail) return false
        const hw = highWater.get(startKey)
        if (hw !== undefined && cur.updatedAt < hw) return false
        if (cur.updatedAt < startUpdatedAt) return false
        return true
      }
      const run = (async () => {
        const res = await read({ orcaContext: ctx, clock, signal: ac.signal, isStillValid })
        if (!isStillValid()) return false
        const cur = liveCtx()
        const now2 = clock()
        if (res?.ok && res.plan && res.period && sameResetTimestamp(cur.periods?.[res.period], res.resetsAtMs, now2)) {
          const prevHw = highWater.get(startKey)
          if (prevHw === undefined || cur.updatedAt > prevHw) {
            setBounded(highWater, startKey, cur.updatedAt, cap * 2)
          }
          setBounded(cache, ck, {
            key: startKey,
            windowSig: startWinSig,
            plan: res.plan,
            period: res.period,
            resetsAtMs: res.resetsAtMs,
            at: now2,
            orcaUpdatedAt: cur.updatedAt,
            failed: false
          }, cap)
          return res.plan !== cachedNow
        }
        setBounded(cache, ck, {
          key: startKey,
          windowSig: startWinSig,
          plan: '',
          period: '',
          resetsAtMs: 0,
          at: now2,
          orcaUpdatedAt: cur.updatedAt,
          failed: true
        }, cap)
        return cachedNow !== ''
      })().catch(() => {
        if (isStillValid()) {
          const cur = liveCtx()
          setBounded(cache, ck, {
            key: startKey,
            windowSig: startWinSig,
            plan: '',
            period: '',
            resetsAtMs: 0,
            at: clock(),
            orcaUpdatedAt: cur.updatedAt,
            failed: true
          }, cap)
          return cachedNow !== ''
        }
        return false
      }).finally(() => {
        if (flightAbort === ac) flightAbort = null
        if (flightSeq === mySeq) {
          flight = null
          flightKey = ''
          flightWindowSig = ''
          flightSeq = 0
        }
      })
      flight = run
      flightKey = startKey
      flightWindowSig = startWinSig
      flightSeq = mySeq
      return run
    },
    get size() { return cache.size }
  }
}
