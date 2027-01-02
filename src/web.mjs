// 0.11.0: Bot Control in a browser, on this Mac and the other devices of the same Tailscale owner.
// The worker listens on 127.0.0.1 only (never 0.0.0.0, never the Tailscale address); `tailscale
// serve` (HTTPS, tailnet only, never funnel) is the one way in. It serves the panel's own
// panel.html/panel.js with a small bridge (web.js) and answers only the read requests (status,
// snapshot, messages, usage and the saved map). Actions (open chat, open item, open worker, answer and
// its undo) are refused here, whatever the page sends. Where an answer given in Orca stands is shown: it
// comes with the snapshot and the live posts, never by a request of its own.
//
// Who may read, checked on every request:
// - the TCP peer of the loopback connection is not a process of this OS user (lsof cannot see the
//   root Tailscale system extension's socket, it can see ours): a process of this user that forges the
//   Tailscale headers is refused; other accounts on this Mac cannot be told apart from Tailscale
//   (docs/what-it-reads.md tells the user so);
// - Host is this Mac's MagicDNS name (DNS rebinding); X-Forwarded-Proto is https;
// - Tailscale-User-Login is the login of this Mac's own Tailscale user (Serve deletes any
//   incoming copy and sets it from WhoIs), no funnel header; X-Forwarded-For (also set by Serve) is
//   one address, of a device of that user, not tagged, and named in the layout file (web.devices). No list (empty, not
//   readable, no valid name in it) means nobody gets in, never "every device";
// - an open live stream is checked again at every beat (15 s) and ended when it no longer passes;
// - API calls are same-origin (Origin, Sec-Fetch-Site), carry the SameSite=Strict session cookie
//   and its CSRF header, and POST JSON only. No CORS header is ever sent.
// Only the requests in READ_REQUESTS pass; any other name, known or not, is refused (403). What goes
// out is an allow-list too (createWebView): fields the page does not use, terminal titles, session
// ids, folder names and Orca's chat tokens stay here.
// No token is in a URL, a log line or a command line: the session cookie and CSRF value are random,
// kept in memory, and handed out only to a same-origin request of the owner.
import { createServer } from 'node:http'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { extname } from 'node:path'
import { cleanPlans } from './plans.mjs'
import { LSOF_BIN, TAILSCALE_BINS } from './paths.mjs'
import { ALLOWED_REASONS, canonicalAgyPoolGroup, canonicalLimitLabel, canonicalWindowKey, limitPool, SAFE_REASONS } from './usage-agents.mjs'
import { formatTrustedGrokCliPlan, SAFE_PLAN_BY, SAFE_PLAN_REASONS, SAFE_PLAN_SOURCES, sanitizePlanLabel } from './usage-plans.mjs'
import './state.js'
import './layout.js'
const { safePlaceName } = globalThis.BotState

export const WEB_HOST = '127.0.0.1'
export const WEB_PORT = 47632
export const READ_REQUESTS = ['status', 'snapshot', 'messages', 'usage', 'usageBot', 'saved', 'art', 'plans']
export const ACTION_REQUESTS = ['openChat', 'openItem', 'copyAnswer', 'openWorker', 'answer', 'answerUndo', 'answers', 'webState', 'webOpen', 'prefs', 'setPrefs', 'layoutForm', 'setLayout', 'setPicture', 'undoLayout', 'setOwnerName']
export const COOKIE = '__Host-bc-web'
export const CSRF_HEADER = 'x-bot-control-csrf'
export { TAILSCALE_BINS }
export const LSOF = LSOF_BIN
const SRC = new URL('.', import.meta.url)
const BODY_MAX = 64 * 1024
const LOG_NAMES_MAX = 10, LOG_NAME_MAX = 60
const SSE_MAX = 8
// The page counts itself cut off after 35 s without a beat (web.js), so a dead link shows within 45 s.
export const BEAT_MS = 15000
// A page that stops reading: its stream is ended once this much is waiting for it.
export const BACKLOG_MAX = 4 * 1024 * 1024
export const BODY_MS = 10000
const REFUSED_MS = 600000
// Asking lsof who is at the other end again: how often, after how long, and how many at the same time.
const PEER_RETRIES = 2, PEER_WAIT = 200, PEER_AT_ONCE = 6
const KNOWN = /^\/(?:index\.html|favicon\.ico|api\/(?:session|events|request))$/
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
}
// The only files a browser may fetch, besides "/" (panel.html with the bridge). Never the worker,
// tests, the layout file or its pictures (they come as answers), the manifest or anything outside src/.
export const STATIC = /^\/(?:i18n\.js|lang-(?:en|ko|ja|zh-CN|zh-TW|es|fr|de|pt|ru|tr)\.js|state\.js|prefs\.js|panel-owner\.js|panel-settings\.js|panel-setup\.js|panel-setup-bots\.js|panel-picture\.js|palette\.js|layout\.js|panel-projects\.js|map-layout\.js|map-open-seats\.js|map-open\.js|map-scene\.js|map-fit\.js|map-draw\.js|map3d\.js|panel\.js|panel-choices\.js|panel-detail\.js|panel-arrival\.js|panel-later\.js|day-rows\.js|panel-day\.js|usage-logos\.js|panel-usage\.js|list-rows\.js|list-looks\.js|panel-list\.js|panel-map\.js|panel-tabs\.js|panel-hover\.js|web\.js|plans\.mjs|web\.css|assets\/(?:[a-z0-9_-]+\/)?[a-z0-9_-]+\.(?:png|jpg|svg))$/
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  // No strict-transport-security: it would hold for a year for every port of this Mac's name.
}

const validDns = s => typeof s === 'string' && s.length <= 253 && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s)
const label = dns => String(dns || '').replace(/\.$/, '').split('.')[0].toLowerCase()
// Serve takes away what the client sent and sets the one address it saw (serve.go addProxyForwardedHeaders). Anything else, as a
// list, did not come from it: nobody's address.
const oneAddress = s => typeof s === 'string' && isIP(ipOf(s)) ? ipOf(s) : ''
const ipOf = s => String(s || '').trim().replace(/^::ffff:/, '')

// Whether this Mac is on a tailnet now: one of its interfaces has an address in Tailscale's range (100.64.0.0/10).
export const tailscaleAddress = (interfaces = networkInterfaces()) => Object.values(interfaces).flat()
  .some(a => { const m = /^100\.(\d+)\.\d+\.\d+$/.exec(a?.address || ''); return !!m && m[1] >= 64 && m[1] <= 127 })

// This Mac's Tailscale identity from `tailscale status --json`: its MagicDNS name, its owner's login
// and user id, and every device (by Tailscale IP) with its user, tag state and DNS label. null when
// anything needed is missing: then every request is refused.
export function identityFrom(status) {
  const self = status?.Self
  if (!self || typeof self !== 'object') return null
  const userId = String(self.UserID ?? '')
  const login = String(status?.User?.[userId]?.LoginName || '').trim().toLowerCase()
  const dns = String(self.DNSName || '').replace(/\.$/, '').toLowerCase()
  if (!userId || !login || !validDns(dns) || (Array.isArray(self.Tags) && self.Tags.length)) return null
  const nodes = new Map()
  for (const n of [self, ...Object.values(status?.Peer || {})]) {
    if (!n || typeof n !== 'object') continue
    const info = { userId: String(n.UserID ?? ''), tagged: Array.isArray(n.Tags) && n.Tags.length > 0, label: label(n.DNSName), dns: String(n.DNSName || '').replace(/\.$/, '').toLowerCase(), self: n === self, mac: n.OS === 'macOS' }
    for (const ip of Array.isArray(n.TailscaleIPs) ? n.TailscaleIPs : []) nodes.set(ipOf(ip), info)
  }
  return { dns, login, userId, nodes }
}

// Fixed argv, no shell. Read-only: `status` never changes Tailscale's settings.
export function readTailscaleIdentity({ run = execFile, bins = TAILSCALE_BINS } = {}) {
  const bin = bins.find(b => existsSync(b))
  if (!bin) return Promise.resolve(null)
  return new Promise(resolve => {
    run(bin, ['status', '--json'], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(null)
      try { resolve(identityFrom(JSON.parse(String(out)))) } catch { resolve(null) }
    })
  })
}

// Who holds the other end of a loopback connection. 'other': no process of this OS user (the
// Tailscale system extension runs as root, and lsof run as this user does not see root's sockets).
// 'user': a process of this user holds it: another one, or this one (then it lists both ends: the
// server's and the client's), so a local client forging headers is caught, in or out of this process.
// Every state but LISTEN counts, so a half-closed client is still seen. 'error': lsof could not answer,
// or did not even list our own end (then its silence about the other end proves nothing); the caller refuses.
export function lsofPeer(remotePort, { self = process.pid, run = execFile, bin = LSOF } = {}) {
  if (!Number.isInteger(remotePort) || remotePort <= 0 || remotePort > 65535) return Promise.resolve('error')
  return new Promise(resolve => {
    run(bin, ['-nP', '-w', '-a', '-iTCP@127.0.0.1:' + remotePort, '-sTCP:^LISTEN', '-Fpf'], { timeout: 5000 }, (err, out) => {
      const fds = new Map()
      let pid = 0
      for (const line of String(out || '').split('\n')) {
        if (/^p\d+$/.test(line)) { pid = Number(line.slice(1)); fds.set(pid, fds.get(pid) || 0) }
        else if (/^f/.test(line) && pid) fds.set(pid, fds.get(pid) + 1)
      }
      if ([...fds.keys()].some(p => p !== self) || (fds.get(self) || 0) > 1) return resolve('user')
      resolve(!err && fds.get(self) === 1 ? 'other' : 'error')
    })
  })
}

// The list in the layout file (layout.js readWeb): Tailscale device names (DNS labels, "my-phone", or the full name
// "my-phone.<tailnet>.ts.net"), comma or space separated. {names, pos: {name: its place in the list},
// bad: [places of entries that are no device name], problem}. problem ('empty', 'invalid') means
// nobody gets in.
const DEVICE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
export function parseDevices(value) {
  const out = { names: [], pos: {}, bad: [], problem: '' }
  if (value == null || value === '') return { ...out, problem: 'empty' }
  if (typeof value !== 'string') return { ...out, problem: 'invalid' }
  const list = value.toLowerCase().split(/[\s,]+/).filter(Boolean)
  if (!list.length) return { ...out, problem: 'empty' }
  list.forEach((raw, i) => {
    const name = raw.replace(/\.$/, '')
    if (!DEVICE.test(name) && !(validDns(name) && /^[^.]+\.[^.]+\.ts\.net$/.test(name))) return out.bad.push(i + 1)
    if (!out.names.includes(name)) { out.names.push(name); out.pos[name] = i + 1 }
  })
  if (!out.names.length) out.problem = 'invalid'
  return out
}
// A full name counts only in this Mac's own tailnet; a short one only for a device there.
const tailnetOf = id => id.dns.slice(id.dns.indexOf('.'))
const named = (names, node, id) => !!node.label && node.dns.endsWith(tailnetOf(id)) && names.some(n => n === node.label || n === node.dns)
// Whether this Mac itself is on the list (its own browser goes through the same check).
export const selfListed = (list, id) => { const me = id && [...id.nodes.values()].find(n => n.self); return !!me && !list?.problem && named(list?.names || [], me, id) }
// What to tell the owner about the list, in log lines. Entries that are no device name are given by
// their place only (whatever was pasted there stays out of the log).
export function deviceNotes(list, id = null) {
  const out = []
  if (list.problem === 'empty') out.push('no device is listed in web.devices of layout.json; nobody gets in until one is')
  if (list.problem === 'invalid') out.push('web.devices of layout.json has no valid device name; nobody gets in')
  if (list.bad.length) out.push(`entry ${list.bad.join(', ')} of web.devices is not a device name and is ignored`)
  if (id) for (const n of list.names) {
    if ([...id.nodes.values()].some(node => named([n], node, id) && node.userId === id.userId && !node.tagged)) continue
    out.push(`entry ${list.pos[n]} of web.devices matches no device of this Mac's Tailscale user`)
  }
  return out
}

// ---- What may leave ----
// Every answer and live post goes through here. Allow-lists: a field added to the worker later stays
// in until it is listed (the log names it once). Never changes what it is given (the worker's own data).
const SNAPSHOT_KEYS = ['schema', 'at', 'bots', 'meta', 'layout', 'icons', 'remoteBots', 'unread', 'part', 'promptsAvailable', 'promptsOff', 'items', 'workers', 'unlinked', 'home', 'chats', 'warnings', 'panes',
  'flows', 'asks', 'answer', 'busy', 'busyChats', 'source', 'live', 'lastError', 'version', 'ownerName', 'error', 'answers', 'v', 'savedAt', 'savedSource']
const LIVE_KEYS = ['mode', 'label', 'reason', 'reload', 'usage', 'ownerName', 'bots', 'meta', 'icons', 'busy', 'busyChats', 'unread', 'items', 'workers', 'unlinked', 'home', 'chats', 'warnings', 'flows', 'answers', 'promptsOff']
const USAGE_KEYS = ['at', 'only', 'from24h', 'hour0', 'from7d', 'models', 'byAgent', 'agents', 'totals', 'limits', 'plans', 'providers', 'unconnected', 'credit', 'sources', 'via', 'sourceName', 'partial', 'missing']
const USAGE_BOT_KEYS = ['bot', 'range', 'at', 'from24h', 'hour0', 'from7d', 'total', 'grandTotal', 'share', 'split', 'totals', 'hours', 'days', 'byAgent', 'models', 'chats', 'workers', 'unmatched', 'missing']
const HELD_KEYS = new Set(['lastSaid', 'chatSummary', 'inbox', 'asks', 'v', 'rolling', 'today', 'day0', 'hourNow'])
const META_KEYS = ['id', 'name', 'display', 'project', 'group', 'role', 'side', 'icon', 'remote', 'order', 'aliases', 'seat', 'noPrompts']
// An answer's phases and the reasons it was not sent, as createAnswerBook names them.
const ANSWER_PHASES = ['undo', 'sending', 'sent', 'failed'], ANSWER_REASONS = ['not_open', 'no_option', 'send_failed', 'unknown', 'closed']
const BOT_ID = /^[A-Za-z0-9_-]{1,128}$/
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const pick = (o, keys) => { const out = {}; for (const k of keys) if (o[k] !== undefined) out[k] = o[k]; return out }
const mapObj = (o, f) => isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)])) : {}
const rows = (l, f) => Array.isArray(l) ? l.map(r => Array.isArray(r) ? f(r) : r) : []
// Folder paths in an error text or a reason, spaces and all (rather a word too many than a folder name).
const noPaths = s => typeof s === 'string' ? s.replace(/(?:~|\/(?:Users|home|private|var|tmp|opt|Applications|Volumes|Library))\/[^\n"'`]*?(?=["'`\n]|: |, |$)/g, '(path)') : s
export function createWebView({ log = () => {}, secret = randomBytes(32) } = {}) {
  // Orca's chat tokens (and the session ids busyChats falls back to) become names that mean nothing
  // outside this server, the same one for the same token, so the page can still match them.
  const alias = t => typeof t === 'string' && t ? 'w' + createHmac('sha256', secret).update('token:' + t).digest('base64url').slice(0, 20) : null
  // A pane's key is made of the session's ids ("structured-agent-session-<id>:<id>"): the page only matches it.
  const paneName = k => alias('pane:' + k)
  // A prompt's id ("p:<transcript line>") can hold the session's id; a message's (msg_...) does not.
  const flowId = id => typeof id === 'string' && id.startsWith('p:') ? 'p:' + alias(id) : id
  const told = new Set()
  let botPanes = new Set()
  const only = (o, keys, what) => {
    for (const k of Object.keys(o)) if (!keys.includes(k) && !HELD_KEYS.has(k) && !told.has(what + k) && told.size < 100) {
      told.add(what + k); log(`Web: a new ${what} field is held back (${k.replace(/[^\w-]/g, '').slice(0, 40)})`)
    }
    return pick(o, keys)
  }
  const liveInfo = l => isObj(l) ? { ...pick(l, ['mode', 'label', 'reason']), ...(l.reason ? { reason: noPaths(l.reason) } : {}) } : l == null ? l : null
  const source = s => isObj(s) ? { ...pick(s, ['name', 'origin', 'note']), ...(s.name ? { name: safePlaceName(s.name, 'the other Orca') } : {}), ...(s.note ? { note: noPaths(s.note) } : {}) } : null
  // Answers given in Orca (createAnswerBook), to show only: the item, its question and the option chosen (all
  // three already on the page with the item), the phase and since when. The answer's id becomes a name that
  // means nothing here, so no undo or second answer can be built from it; Orca's message id and the CLI's own
  // error words stay in.
  const answers = a => isObj(a) && Array.isArray(a.list) ? {
    rev: Number(a.rev) || 0,
    list: a.list.filter(e => isObj(e) && ANSWER_PHASES.includes(e.phase) && typeof e.id === 'string' && typeof e.label === 'string').map(e => ({
      ...pick(e, ['bot', 'number', 'q', 'label', 'phase', 'at']), id: alias('answer:' + e.id),
      ...(e.reason ? { reason: ANSWER_REASONS.includes(e.reason) ? e.reason : 'send_failed' } : {})
    }))
  } : null
  // The fields the snapshot and the live posts share.
  function shared(out) {
    if (Array.isArray(out.warnings)) out.warnings = out.warnings.map(w => {
      if (typeof w === 'string') return noPaths(w)
      if (!isObj(w) || !['waiting','quiet','held','details','workspace','layout','inbox','remaining','write','items','chats','itemsSaved','chatsSaved','layoutEmpty','layoutSaved','assets','projects','skipped','odd'].includes(w.key)) return null
      const fields = {key:w.key}
      for (const k of ['n','id','at']) if (Number.isSafeInteger(w[k])) fields[k]=w[k]
      if (typeof w.bot==='string') fields.bot=noPaths(w.bot)
      if (w.key==='odd') fields.key='layout'
      if (w.key==='write') Object.assign(fields,{file:'remaining-usage.json',code:'—'})
      return fields
    }).filter(Boolean)
    if ('meta' in out) out.meta = mapObj(out.meta, m => isObj(m) ? pick(m, META_KEYS) : null)
    if ('layout' in out) out.layout = globalThis.BotLayout.cleanView(out.layout)
    if ('items' in out) out.items = rows(out.items, r => [...r.slice(0, 5), alias(r[5]), ...r.slice(6)])
    if ('flows' in out) out.flows = Array.isArray(out.flows) ? out.flows.map(f => isObj(f) ? { ...f, ...('id' in f ? { id: flowId(f.id) } : {}), ...('re' in f ? { re: flowId(f.re) } : {}) } : f) : []
    if ('home' in out) out.home = mapObj(out.home, alias)
    if ('chats' in out) out.chats = mapObj(out.chats, l => rows(l, c => [alias(c[0]), ...c.slice(1, 4)]))
    if ('busyChats' in out) out.busyChats = mapObj(out.busyChats, l => Array.isArray(l) ? l.map(alias).filter(Boolean) : [])
    if ('reason' in out) out.reason = noPaths(out.reason)
    if ('answers' in out) { out.answers = answers(out.answers); if (!out.answers) delete out.answers }
    return out
  }
  // A pane's title is the terminal's. The panel uses it only to tell which chat works: what matches
  // the bot's name or a chat it lists stays; anything else is "Agent", the panel's own word for it.
  const paneTitle = (snap, bot, title) => {
    const t = String(title || ''), m = snap.meta?.[bot], names = [m?.name || bot, ...m?.aliases || []]
    return !t || t === 'Home' || names.includes(t) || (snap.chats?.[bot] || []).some(c => c?.[1] === t) ? t : 'Agent'
  }
  function snapshot(s, fresh) {
    if (!isObj(s)) return null
    const out = shared(only(s, SNAPSHOT_KEYS, 'snapshot'))
    if ('panes' in out) {
      if (fresh) botPanes = new Set(rows(out.panes, p => p[1]))
      out.panes = rows(out.panes, p => [p[0], paneName(p[1]), !!p[2], paneTitle(s, p[0], p[3]), ...(alias(p[4]) ? [alias(p[4])] : [])])
    }
    if ('source' in out) out.source = source(out.source)
    if ('remoteBots' in out && isObj(out.remoteBots)) out.remoteBots = mapObj(out.remoteBots, rb => isObj(rb) ? { ...rb, ...(rb.where !== undefined ? { where: safePlaceName(rb.where, '') } : {}) } : rb)
    if ('live' in out) out.live = liveInfo(out.live)
    if ('lastError' in out) out.lastError = noPaths(out.lastError)
    return out
  }
  const cleanPace = p => isObj(p) ? pick(p, ['runsOut', 'exhausted', 'hoursLeft', 'beforeResetHours', 'hoursToReset', 'ratePerHour', 'basis']) : null
  const SAFE_LIMIT_SOURCES = new Set(['orca', 'agy', 'orca+agy', 'opencode'])
  const cleanLimit = l => {
    const o = pick(l, ['provider', 'window', 'pool', 'minutes', 'used', 'left', 'resetsAt', 'at', 'stale', 'source', 'notStarted'])
    if (typeof o.provider === 'string' && !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(o.provider)) delete o.provider
    o.window = canonicalWindowKey(typeof o.window === 'string' ? o.window : '', 'limit')
    if (o.pool !== undefined && o.pool !== 'primary' && o.pool !== 'extra') {
      o.pool = limitPool(o.provider || '', o.window, '', '')
    }
    if (o.source !== undefined && !SAFE_LIMIT_SOURCES.has(o.source)) o.source = 'orca'
    const pg = typeof l.poolGroup === 'string' ? canonicalAgyPoolGroup(l.poolGroup, { strict: true }) : ''
    if (pg) o.poolGroup = pg
    if (l.gptPool === 'dedicated') {
      const provenDedicated = o.provider === 'antigravity' && o.pool === 'extra'
        && (o.window === 'gpt-5h' || o.window === 'gpt-weekly' || pg === 'GPT' || pg === 'GPT models' || pg === 'GPT-OSS')
      o.gptPool = provenDedicated ? 'dedicated' : null
    } else if (l.gptPool === 'shared') {
      const provenShared = o.provider === 'antigravity' && o.pool === 'extra'
        && (pg === 'Claude and GPT models' || pg === 'Third-party and GPT models')
      o.gptPool = provenShared ? 'shared' : null
    } else if (l.gptPool === null) {
      o.gptPool = null
    }
    o.label = canonicalLimitLabel(o.provider || '', o.window, o.poolGroup || '', o.gptPool ?? null, typeof l.label === 'string' ? l.label : '', o.minutes ?? null)
    if (l.pace !== undefined) o.pace = cleanPace(l.pace)
    return o
  }
  const cleanMoney = m => isObj(m) ? pick(m, ['kind', 'used', 'limit', 'remaining', 'currency', 'start', 'resetsAt', 'day', 'estimate', 'label', 'stale']) : null
  const SAFE_AUTO_PLAN_BY = new Set(['orca', 'agy', 'claudeConfig', 'grokCli'])
  const cleanProvider = p => {
    const o = pick(p, ['id', 'name', 'connected', 'fetching', 'unreadable', 'readAt', 'source'])
    const rawSrc = typeof p.planSource === 'string' ? p.planSource : undefined
    const rawBy = typeof p.planBy === 'string' ? p.planBy : ''
    const safeReason = typeof p.planReason === 'string' && SAFE_PLAN_REASONS.has(p.planReason) ? p.planReason : ''
    // Strict allow-list: ONLY verified automatic plans (planSource === 'auto' with trusted
    // non-layout provenance) and the fixed literal 'Claude API credit' (configured) may expose a
    // plan string to the read-only browser view. Custom plans expose only the empty local-only
    // marker; missing/forged planSource or layout provenance never forwards plan text.
    if (rawSrc === 'auto' && SAFE_AUTO_PLAN_BY.has(rawBy)) {
      o.plan = rawBy === 'grokCli'
        ? (p.id === 'grok' && typeof p.plan === 'string' ? formatTrustedGrokCliPlan(p.plan) : '')
        : (typeof p.plan === 'string' ? sanitizePlanLabel(p.plan) : '')
      o.planSource = o.plan ? 'auto' : 'none'
      if (o.plan) o.planBy = rawBy
      if (safeReason) o.planReason = safeReason
    } else if (rawSrc === 'custom') {
      o.plan = ''
      o.planSource = 'custom'
      o.planBy = 'layout'
      o.planReason = safeReason || 'notReported'
    } else if (rawSrc === 'configured') {
      if (p.plan === 'Claude API credit') {
        o.plan = 'Claude API credit'
        o.planSource = 'configured'
        o.planBy = 'layout'
      } else {
        o.plan = ''
        o.planSource = 'none'
      }
      if (safeReason) o.planReason = safeReason
    } else {
      o.plan = ''
      if (rawSrc === 'none') {
        o.planSource = 'none'
        if (rawBy === 'layout') o.planBy = 'layout'
      }
      if (safeReason) o.planReason = safeReason
    }
    if (p.reason) o.reason = SAFE_REASONS.has(p.reason) || ALLOWED_REASONS.has(p.reason) ? p.reason : 'Could not read'
    if (isObj(p.accounts)) o.accounts = pick(p.accounts, ['count', 'active'])
    if (isObj(p.running)) o.running = pick(p.running, ['chats', 'workers'])
    if (Array.isArray(p.limits)) o.limits = p.limits.filter(isObj).map(cleanLimit)
    if (p.money !== undefined) o.money = cleanMoney(p.money)
    return o
  }
  const cleanByAgent = list => list.filter(isObj).map(a => {
    const o = pick(a, ['id', 'today', 'week', 'u', 'hours', 'days'])
    if (Array.isArray(a.models)) o.models = a.models.filter(isObj).map(m => pick(m, ['id', 'today', 'week', 'u', 'hours', 'days']))
    return o
  })
  function usage(u) {
    if (!isObj(u)) return null
    const out = only(u, USAGE_KEYS, 'usage')
    if (Array.isArray(out.limits)) out.limits = out.limits.filter(isObj).map(cleanLimit)
    if (Array.isArray(out.providers)) out.providers = out.providers.filter(isObj).map(cleanProvider)
    if (isObj(out.plans)) {
      const cleanProvById = Array.isArray(out.providers) ? new Map(out.providers.filter(isObj).map(p => [p.id, p])) : null
      const cleanPlansMap = {}
      if (cleanProvById) {
        for (const [k, v] of Object.entries(out.plans)) {
          if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(k) || typeof v !== 'string') continue
          const cp = cleanProvById.get(k)
          if (!cp || cp.planSource !== 'auto' || !cp.plan) continue
          const cleaned = sanitizePlanLabel(v)
          if (cleaned && cleaned === cp.plan) cleanPlansMap[k] = cp.plan
        }
      }
      out.plans = cleanPlansMap
    }
    if (Array.isArray(out.unconnected)) out.unconnected = out.unconnected.filter(isObj).map(x => pick(x, ['id', 'name']))
    if (Array.isArray(out.agents)) out.agents = out.agents.filter(isObj).map(a => pick(a, ['bot', 'today', 'week', 'chat', 'worker', 'models', 'byAgent']))
    if (Array.isArray(out.models)) out.models = out.models.filter(isObj).map(m => pick(m, ['id', 'provider', 'hours', 'days']))
    if (Array.isArray(out.byAgent)) out.byAgent = cleanByAgent(out.byAgent)
    if (isObj(out.credit)) out.credit = pick(out.credit, ['used', 'limit', 'start', 'resetsAt'])
    if ('sourceName' in out && out.sourceName !== undefined) out.sourceName = safePlaceName(out.sourceName, 'the other Orca')
    if (isObj(out.sources)) out.sources = pick(out.sources, ['claude', 'codex', 'antigravity', 'opencode'])
    return out
  }
  const cleanModelList = l => Array.isArray(l) ? l.filter(isObj).map(m => pick(m, ['id', 'tokens'])) : []
  const WORKER_STATUSES = new Set(['In progress', 'Completed', 'Failed', 'Stopped', 'Abandoned'])
  // Web usageBot minimization: anonymous labels + numeric totals only. Past chat titles, worker task
  // titles, side-chat titles, raw dispatch/session ids, paths and secrets never leave to the browser.
  // Only a bot's live Home chat keeps its aliased token so the already-permitted Mac link still works.
  function usageBot(d) {
    if (!isObj(d)) return null
    const out = only(d, USAGE_BOT_KEYS, 'usageBot')
    if (isObj(out.split)) out.split = pick(out.split, ['chat', 'worker', 'unmatched'])
    if (Array.isArray(out.byAgent)) out.byAgent = cleanByAgent(out.byAgent)
    if (Array.isArray(out.models)) out.models = out.models.filter(isObj).map(m => pick(m, ['id', 'agent', 'tokens', 'u', 'hasKinds']))
    if (Array.isArray(out.chats)) {
      let sideN = 0
      out.chats = out.chats.filter(isObj).map(c => ({
        title: c.home ? 'Home' : 'Chat ' + (++sideN),
        home: !!c.home,
        deleted: !!c.deleted,
        agents: Array.isArray(c.agents) ? c.agents.filter(a => typeof a === 'string') : [],
        tokens: Number(c.tokens) || 0,
        u: Array.isArray(c.u) ? c.u.slice(0, 4).map(x => Number(x) || 0) : [0, 0, 0, 0],
        lastAt: Number(c.lastAt) || 0,
        token: c.home && !c.deleted ? alias(c.token) : null,
        models: cleanModelList(c.models)
      }))
    }
    if (Array.isArray(out.workers)) {
      let workerN = 0
      out.workers = out.workers.filter(isObj).map(w => ({
        dispatchId: null,
        bot: null,
        number: 0,
        title: 'Worker ' + (++workerN),
        status: WORKER_STATUSES.has(w.status) ? w.status : '',
        startedByChat: w.startedByChat === 'Home' ? 'Home' : '',
        estimated: !!w.estimated,
        agents: Array.isArray(w.agents) ? w.agents.filter(a => typeof a === 'string') : [],
        tokens: Number(w.tokens) || 0,
        u: Array.isArray(w.u) ? w.u.slice(0, 4).map(x => Number(x) || 0) : [0, 0, 0, 0],
        lastAt: Number(w.lastAt) || 0,
        models: cleanModelList(w.models)
      }))
    }
    if (isObj(out.unmatched)) out.unmatched = {
      ...pick(out.unmatched, ['tokens', 'u', 'sessions', 'agents', 'lastAt']),
      models: cleanModelList(out.unmatched.models)
    }
    return out
  }
  const info = o => isObj(o) ? { ...pick(o, ['version', 'ownerName', 'error']), ...('source' in o ? { source: source(o.source) } : {}), ...('live' in o ? { live: liveInfo(o.live) } : {}), ...('lastError' in o ? { lastError: noPaths(o.lastError) } : {}) } : null
  const replies = {
    status: info,
    snapshot: s => snapshot(s, true),
    saved: s => snapshot(s, false),
    usage,
    usageBot,
    plans: p => isObj(p) ? { plans: isObj(p.plans) ? cleanPlans(p.plans) : null } : null,
    art: a => isObj(a) && isObj(a.art) ? { rev: String(a.rev), art: mapObj(a.art, p => pick(p, ['type', 'data'])) } : null,
    messages: m => isObj(m) ? shared(pick(m, ['changed', 'live', 'error', 'flows', 'items', 'part'])) : null
  }
  return {
    info,
    reply: (name, out) => Object.hasOwn(replies, name) ? replies[name](out) : null,
    // A live post, or null when it is none the page knows.
    post(event, data) {
      if (event === 'live') return isObj(data) ? shared(only(data, LIVE_KEYS, 'live')) : null
      if (event !== 'orca' || data?.event !== 'agent.status.changed') return null
      // A pane of a bot: which, and its state. Any other pane: only that something changed.
      const p = data.payload, mine = isObj(p) && typeof p.paneKey === 'string' && botPanes.has(p.paneKey)
      return { event: data.event, payload: mine ? { paneKey: paneName(p.paneKey), state: /^[a-z_-]{1,32}$/i.test(p.state) ? p.state : '' } : null }
    }
  }
}

const digest = s => createHash('sha256').update(String(s)).digest()
const safeEq = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && timingSafeEqual(digest(a), digest(b))
const cookies = h => {
  const out = {}
  for (const part of String(h || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim() }
  return out
}
const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

// The page: panel.html as Orca shows it, with the bridge after local catalogs and before state.js.
export function webPage(html) {
  const tag = '<script src="./state.js"></script>' // after the locale catalogs and before state initialization
  if (!html.includes(tag)) throw Error('panel.html changed: no state.js script tag')
  return html.replace(tag, '<link rel="stylesheet" href="./web.css"><script src="./web.js"></script>' + tag)
}

// handlers: {name: (input, {signal}) => result} for READ_REQUESTS. identity(): the current
// identityFrom() value (cached by the caller). peer(remotePort): lsofPeer. devices(): what
// parseDevices() gives (or plain names); nothing listed lets nobody in. info(): {version, live} for the hello event.
export function createWebServer({
  host = WEB_HOST, port = WEB_PORT, handlers = {}, identity, peer = p => lsofPeer(p), devices = () => [],
  allowUsageBot = () => false, usageDetailsGen = null, usageBotLimit = 10, usageBotWindowMs = 10000,
  info = () => ({}), chatIds = () => ({}), log = () => {}, src = SRC, maxClients = SSE_MAX, now = Date.now,
  beatMs = BEAT_MS, maxBacklog = BACKLOG_MAX, bodyMs = BODY_MS
}) {
  if (host !== '127.0.0.1') throw Error('The web view listens on 127.0.0.1 only')
  const secret = randomBytes(32)
  const boot = randomBytes(8).toString('hex')
  const mac = s => createHmac('sha256', secret).update(s).digest('base64url')
  const sessionOf = req => {
    const v = cookies(req.headers.cookie)[COOKIE] || ''
    const m = /^([A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/.exec(v)
    return m && safeEq(m[2], mac('sid:' + m[1])) ? m[1] : null
  }
  const view = createWebView({ log })
  // Open live streams, oldest first: response -> {req (checked again at every beat), device}.
  const clients = new Map()
  const peers = new WeakMap()
  const refused = new Map()
  const files = new Map()
  const stats = {}
  const usageBotHits = []
  const usageBotActive = new Set()
  let usageBotInFlight = 0
  let usageGen = 0
  let lastUsageAllowed = !!allowUsageBot()
  let lastExtUsageGen = typeof usageDetailsGen === 'function' ? Number(usageDetailsGen()) : 0
  const abortUsageBot = () => { for (const ac of [...usageBotActive]) { try { ac.abort() } catch {} } usageBotActive.clear() }
  const syncUsageState = (forceBroadcast = false, explicitAllowed = undefined) => {
    const cur = explicitAllowed === undefined ? !!allowUsageBot() : !!explicitAllowed
    const ext = typeof usageDetailsGen === 'function' ? Number(usageDetailsGen()) : lastExtUsageGen
    const changed = cur !== lastUsageAllowed || ext !== lastExtUsageGen
    if (changed) {
      lastUsageAllowed = cur
      lastExtUsageGen = ext
      usageGen++
      abortUsageBot()
    }
    if ((changed || forceBroadcast) && clients.size) {
      const f = frame('usageDetails', { on: lastUsageAllowed, gen: usageGen })
      for (const c of [...clients.keys()]) push(c, f)
    }
    return { allowed: lastUsageAllowed, gen: usageGen }
  }
  // The first refusal for a reason is logged at once, the ones after it together every 10 minutes: how many, and which
  // files. Only paths this server knows and files it has are named, a few and cut short, the rest as "other"; never a
  // header value, cookie, query or address.
  const nameOf = req => {
    const p = String(req?.url || '/').split('?')[0]
    return p === '/' || KNOWN.test(p) || (STATIC.test(p) && existsSync(new URL('.' + p, src))) ? p.slice(0, LOG_NAME_MAX) : 'other'
  }
  const tally = (files, f) => { const k = files.has(f) || files.size < LOG_NAMES_MAX ? f : 'other'; files.set(k, (files.get(k) || 0) + 1) }
  const saidLater = () => { for (const [reason, r] of refused) if (now() - r.at > REFUSED_MS) {
    if (r.n) log(`Web: refused ${r.n} more (${reason}): ${[...r.files].map(([f, n]) => f + (n > 1 ? ' x' + n : '')).join(', ')}`)
    refused.delete(reason)
  } }
  const refuse = (res, code, reason) => {
    saidLater()
    const r = refused.get(reason), f = nameOf(res.req)
    if (r) { r.n++; tally(r.files, f) } else { refused.set(reason, { at: now(), n: 0, files: new Map() }); log(`Web: refused a request (${reason}) ${f}`) }
    stats[reason] = (stats[reason] || 0) + 1
    send(res, code, { error: reason }, 'application/json; charset=utf-8')
  }
  const send = (res, code, body, type = 'text/plain; charset=utf-8', extra = {}) => {
    const out = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
    res.writeHead(code, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': 'no-store', ...extra })
    res.end(out)
  }
  const fileOf = rel => {
    if (files.has(rel)) return files.get(rel)
    const url = new URL('.' + rel, src)
    const body = readFileSync(url)
    const f = { body, etag: '"' + createHash('sha256').update(body).digest('base64url').slice(0, 27) + '"', type: MIME[extname(url.pathname)] || 'application/octet-stream' }
    files.set(rel, f)
    return f
  }
  const pageOf = () => {
    if (!files.has('/')) {
      const body = Buffer.from(webPage(readFileSync(new URL('./panel.html', src), 'utf8')))
      files.set('/', { body, type: MIME['.html'] })
    }
    return files.get('/')
  }

  // Who asks: {code, reason} to refuse, or {origin}. Everything but the lsof check of the connection.
  async function verdict(req) {
    if (ipOf(req.socket.remoteAddress) !== '127.0.0.1') return { code: 403, reason: 'not_loopback' }
    const id = await identity()
    if (!id) return { code: 503, reason: 'no_identity' }
    // Host: the MagicDNS name (with a port only if Serve runs on one). Rebinding names never match.
    const h = String(req.headers.host || '').toLowerCase()
    const hm = /^([a-z0-9.-]+?)(?::(\d{1,5}))?$/.exec(h)
    if (!hm || hm[1] !== id.dns) return { code: 421, reason: 'host' }
    if (req.headers['x-forwarded-proto'] !== 'https') return { code: 403, reason: 'proto' }
    if (req.headers['tailscale-funnel-request'] != null) return { code: 403, reason: 'funnel' }
    const login = String(req.headers['tailscale-user-login'] || '').trim().toLowerCase()
    if (!login) return { code: 403, reason: 'no_user' }
    if (login !== id.login) return { code: 403, reason: 'user' }
    const from = oneAddress(req.headers['x-forwarded-for'])
    if (!from) return { code: 403, reason: 'address' }
    let node = id.nodes.get(from)
    // A device added since the last read: read once more (at most once a minute).
    if (!node && identity.refresh) node = (await identity.refresh())?.nodes?.get(from)
    if (!node || node.userId !== id.userId || node.tagged) return { code: 403, reason: 'device' }
    const list = devices(), names = Array.isArray(list) ? list : list?.problem ? [] : list?.names || []
    if (!names.length) return { code: 403, reason: 'no_devices' }
    if (!named(names, node, id)) return { code: 403, reason: 'device' }
    return { origin: 'https://' + h, device: node.dns, mac: node.mac }
  }
  // lsof could not answer ('error', never another answer): once more after 0.2 s, twice at most. A few at a time.
  let asking = 0
  const waiting = []
  async function askPeer(socket) {
    for (let i = 0; ; i++) {
      if (asking >= PEER_AT_ONCE) await new Promise(r => waiting.push(r)); else asking++
      let who
      try { who = socket.destroyed ? 'gone' : await peer(socket.remotePort) } catch { who = 'error' }
      if (waiting.length) waiting.shift()(); else asking--
      if (who !== 'error' || i >= PEER_RETRIES) return who
      await new Promise(r => setTimeout(r, PEER_WAIT))
    }
  }
  async function check(req, res) {
    const v = await verdict(req)
    if (v.reason) { refuse(res, v.code, v.reason); return null }
    // Last (it runs lsof once per connection): the request came through Tailscale, not from a local process.
    // Requests on one connection share the check. One that could not answer is not kept for the connection's next request.
    let p = peers.get(req.socket)
    if (!p) { p = askPeer(req.socket); peers.set(req.socket, p); p.then(w => { if (w === 'error') peers.delete(req.socket) }) }
    const who = await p
    if (who === 'gone') { res.destroy(); return null }
    if (who !== 'other') { refuse(res, 403, who === 'user' ? 'local_client' : 'peer_unknown'); return null }
    return v
  }
  // Ends one live stream: with a goodbye, or at once when the page does not read.
  const end = (res, f) => { const had = clients.delete(res); try { f ? res.end(f) : res.destroy() } catch {} if (had) onClients(clients.size) }
  const push = (res, f) => {
    if (res.writableLength > maxBacklog) { stats.backlog = (stats.backlog || 0) + 1; return end(res) }
    res.write(f)
  }
  // A beat the page can see (an SSE comment is not), and the access check again.
  function pulse() {
    saidLater()
    syncUsageState()
    const f = frame('ping', {})
    for (const [res, { req }] of [...clients]) {
      push(res, f)
      Promise.resolve().then(() => verdict(req)).then(v => v.reason || (sessionOf(req) ? '' : 'session'), () => 'error')
        .then(reason => { if (reason && clients.has(res)) { stats.ended = (stats.ended || 0) + 1; end(res, frame('bye', { reason: 'access' })) } })
    }
  }
  // The places for live streams are all taken: a device's own oldest stream makes room for its new one (after
  // a sleep or a change of network the old one is often dead without anybody knowing). null: none of its own.
  const oldest = device => { for (const [res, c] of clients) if (c.device === device) return res; return null }
  const full = device => clients.size >= maxClients && !oldest(device)
  // Fetch metadata and Origin: a page of another site never gets an answer from the API.
  const sameOrigin = (req, origin) => {
    const o = req.headers.origin
    if (o != null && o !== origin) return false
    const site = req.headers['sec-fetch-site']
    return site == null || site === 'same-origin'
  }
  const navigation = (req, origin) => {
    const o = req.headers.origin
    if (o != null && o !== origin) return false
    const site = req.headers['sec-fetch-site']
    if (site == null || site === 'same-origin' || site === 'none') return true
    // A link from another site may open the page (it reads nothing without the cookie it then gets).
    return req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document'
  }
  const subresource = req => { const site = req.headers['sec-fetch-site']; return site == null || site === 'same-origin' }

  async function handle(req, res) {
    const ok = await check(req, res)
    if (!ok) return
    const path = String(req.url || '/').split('?')[0]
    const method = req.method
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return refuse(res, 405, 'method')
    if (path === '/' || path === '/index.html') {
      if (method !== 'GET' && method !== 'HEAD') return refuse(res, 405, 'method')
      if (!navigation(req, ok.origin)) return refuse(res, 403, 'origin')
      const f = pageOf()
      return send(res, 200, method === 'HEAD' ? '' : f.body, f.type)
    }
    if (STATIC.test(path) && !path.includes('..')) {
      if (method !== 'GET' && method !== 'HEAD') return refuse(res, 405, 'method')
      if (!subresource(req)) return refuse(res, 403, 'origin')
      let f
      try { f = fileOf(path) } catch { return send(res, 404, 'not found') }
      if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, { ...SECURITY_HEADERS, etag: f.etag, 'cache-control': 'private, no-cache' }); return res.end() }
      return send(res, 200, method === 'HEAD' ? '' : f.body, f.type, { etag: f.etag, 'cache-control': 'private, no-cache' })
    }
    if (path === '/api/session') {
      if (method !== 'GET') return refuse(res, 405, 'method')
      if (!sameOrigin(req, ok.origin)) return refuse(res, 403, 'origin')
      const sid = sessionOf(req) || randomBytes(18).toString('base64url')
      const ud = syncUsageState()
      return send(res, 200, { csrf: mac('csrf:' + sid), boot, readOnly: true, usageDetails: ud.allowed, usageDetailsGen: ud.gen, ...(full(ok.device) ? { busy: true } : {}), ...view.info(info()) }, 'application/json; charset=utf-8',
        { 'set-cookie': `${COOKIE}=${sid}.${mac('sid:' + sid)}; Path=/; Secure; HttpOnly; SameSite=Strict` })
    }
    if (path === '/api/events') {
      if (method !== 'GET') return refuse(res, 405, 'method')
      if (!sameOrigin(req, ok.origin)) return refuse(res, 403, 'origin')
      if (!sessionOf(req)) return refuse(res, 401, 'session')
      if (full(ok.device)) return refuse(res, 503, 'busy')
      if (clients.size >= maxClients) { stats.replaced = (stats.replaced || 0) + 1; end(oldest(ok.device), frame('bye', { reason: 'replaced' })) }
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
      res.write('retry: 3000\n\n' + frame('hello', { boot, readOnly: true, ...view.info(info()) }))
      clients.set(res, { req, device: ok.device })
      onClients(clients.size)
      req.on('close', () => { if (clients.delete(res)) onClients(clients.size) })
      return
    }
    if (path === '/api/request') {
      if (method !== 'POST') return refuse(res, 405, 'method')
      if (!sameOrigin(req, ok.origin)) return refuse(res, 403, 'origin')
      if (!/^application\/json(?:;|$)/i.test(String(req.headers['content-type'] || ''))) return refuse(res, 415, 'content_type')
      const sid = sessionOf(req)
      if (!sid) return refuse(res, 401, 'session')
      if (!safeEq(String(req.headers[CSRF_HEADER] || ''), mac('csrf:' + sid))) return refuse(res, 403, 'csrf')
      let raw = '', size = 0, over = false
      req.setEncoding('utf8')
      req.on('data', c => { size += Buffer.byteLength(c); if (size > BODY_MAX) { over = true; req.destroy() } else raw += c })
      let bodyT = 0
      const slow = await new Promise(r => { bodyT = setTimeout(() => r(true), bodyMs); req.on('end', () => r(false)); req.on('close', () => r(false)); if (req.destroyed) r(false) })
      clearTimeout(bodyT)
      if (slow) { res.setHeader('connection', 'close'); res.on('finish', () => req.destroy()); return refuse(res, 408, 'slow_body') }
      if (over || res.destroyed) return
      let body
      try { body = JSON.parse(raw || '{}') } catch { return refuse(res, 400, 'bad_json') }
      const name = typeof body?.name === 'string' ? body.name : ''
      // Read-only is "only what is listed": a request added to the panel later is refused until it is.
      if (!READ_REQUESTS.includes(name) || !Object.hasOwn(handlers, name) || typeof handlers[name] !== 'function') return refuse(res, 403, 'read_only')
      // Web per-bot usage details are opt-in and off by default: refuse before calling the worker so no files open.
      let usageStartGen = 0
      if (name === 'usageBot') {
        const st = syncUsageState()
        if (!st.allowed) return refuse(res, 403, 'usage_details_off')
        usageStartGen = st.gen
        const t = now()
        while (usageBotHits.length && t - usageBotHits[0] >= usageBotWindowMs) usageBotHits.shift()
        if (usageBotInFlight >= 2 || usageBotHits.length >= usageBotLimit) return refuse(res, 429, 'rate_limited')
        usageBotHits.push(t)
      }
      const ac = new AbortController()
      res.on('close', () => { if (!res.writableFinished) ac.abort() })
      let out
      if (name === 'usageBot') { usageBotInFlight++; usageBotActive.add(ac) }
      try { out = await handlers[name](body.input && typeof body.input === 'object' ? body.input : {}, { signal: ac.signal, panel: { id: 'web', surface: 'panel', contributionId: 'bot-control' } }) }
      catch { out = { error: true } }
      finally { if (name === 'usageBot') { usageBotInFlight = Math.max(0, usageBotInFlight - 1); usageBotActive.delete(ac) } }
      if (res.destroyed) return
      // Re-check right before sending: turning usageDetails off (or off->on) mid-flight must discard late results.
      if (name === 'usageBot') {
        const endSt = syncUsageState()
        if (!endSt.allowed || endSt.gen !== usageStartGen || ac.signal.aborted) {
          return refuse(res, 403, 'usage_details_off')
        }
        if (out && typeof out === 'object' && (out.missing === 'disabled' || out.missing === 'off' || out.missing === 'limits')) {
          return refuse(res, 403, 'usage_details_off')
        }
      }
      const reply = view.reply(name, out)
      // 0.15.4: a Mac may open a bot's Home chat in its own Orca, by an orca://bot/<bot id> link the page makes (web.js).
      // It gets the ids of the bots that have one; any other device (a phone) gets none. Nothing is opened from here.
      if (name === 'snapshot' && ok.mac && isObj(reply?.home)) {
        const ids = chatIds() || {}
        reply.chatIds = Object.fromEntries(Object.keys(reply.home).filter(b => reply.home[b] && Object.hasOwn(ids, b) && BOT_ID.test(ids[b])).map(b => [b, ids[b]]))
      }
      return send(res, 200, reply, 'application/json; charset=utf-8')
    }
    return send(res, 404, 'not found')
  }

  let onClients = () => {}
  const server = createServer({ connectionsCheckingInterval: 5000 }, (req, res) => {
    handle(req, res).catch(() => { try { if (!res.headersSent) send(res, 500, 'error'); else res.end() } catch {} })
  })
  server.headersTimeout = 10000
  // Time to receive a request, body too; an open live stream has been received and does not count.
  server.requestTimeout = 30000
  server.keepAliveTimeout = 65000
  const beat = setInterval(pulse, beatMs)
  beat.unref?.()
  return {
    server,
    boot,
    stats,
    set onClients(f) { onClients = typeof f === 'function' ? f : () => {} },
    // Retries while an old worker still holds the port (a plugin restart), so the address stays the same.
    async listen({ tries = 20, wait = 250 } = {}) {
      for (let i = 0; ; i++) {
        try {
          await new Promise((resolve, reject) => {
            const up = () => { server.off('error', no); resolve() }, no = e => { server.off('listening', up); reject(e) }
            server.once('error', no); server.once('listening', up); server.listen(port, host)
          })
          return server.address()
        } catch (err) {
          if (err?.code !== 'EADDRINUSE' || i >= tries) throw err
          await new Promise(r => setTimeout(r, wait))
        }
      }
    },
    broadcast(event, data) {
      if (!clients.size) return
      const d = view.post(event, data)
      if (!d) return
      const f = frame(event, d)
      for (const c of [...clients.keys()]) push(c, f)
    },
    get clients() { return clients.size },
    syncUsageDetails(on) { return syncUsageState(true, on) },
    // Ends the open live streams (the device list changed): each page reconnects and is checked again.
    drop(reason) { abortUsageBot(); const f = frame('bye', { reason }); for (const c of [...clients.keys()]) end(c, f) },
    // Says goodbye to open pages (so they can tell a stop from a network drop), then closes.
    close(reason = 'stopping') {
      clearInterval(beat)
      abortUsageBot()
      const f = frame('bye', { reason })
      for (const c of [...clients.keys()]) end(c, f)
      server.closeAllConnections?.()
      return new Promise(r => server.close(() => r()))
    }
  }
}

// Identity, read again after a minute (a device taken out of the tailnet loses its open page), and at once
// when a request comes from an address it does not know yet (at most once a minute). A read that fails or brings nothing
// leaves no identity: the one before it counts no more, and everybody is refused until it can be read.
export function cachedIdentity(read = readTailscaleIdentity, { now = Date.now, ttl = 60000 } = {}) {
  let value = null, at = 0, inflight = null
  const load = () => (inflight ??= Promise.resolve(read()).then(v => value = v || null, () => value = null).then(v => { at = now(); return v }).finally(() => { inflight = null }))
  const get = async () => (!value || now() - at > ttl ? load() : value)
  get.refresh = () => (now() - at > 60000 ? load() : Promise.resolve(value))
  return get
}
