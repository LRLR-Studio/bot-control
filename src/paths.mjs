// Single source of truth for local data folders and executable paths.
// Windows/Linux paths are intentionally not guessed here (macOS layout only for now).
// Pure win32 helpers below are preparation/mock-test building blocks only; runtime remains macOS-only (mac-only.mjs).
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'

const defaultFs = { lstatSync, readFileSync, realpathSync }
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i
const WINDOWS_FORBIDDEN_RE = /[<>:"|?*]/
const foldAscii = s => s.replace(/[A-Z]/g, c => c.toLowerCase())

// Strictly validates a local Windows drive path without touching the filesystem.
// Rejects uncertain trust boundaries: UNC, WSL, device/extended-length (\\?\, \\.\), relative, drive-relative,
// quoted paths, unexpanded %ENV%, control chars, forbidden chars (including ADS ':'), dot segments, reserved names,
// empty segments, and trailing dots/spaces.
export function classifyWindowsPath(value, { allowTrailingSlash = false, allowRoot = false } = {}) {
  const no = reason => ({ ok: false, reason, normalized: '', drive: '', parts: [] })
  if (typeof value !== 'string') return no('invalid_type')
  if (!value || !value.trim()) return no('empty')
  if (value !== value.trim()) return no('edge_whitespace')
  if (/\p{Cc}/u.test(value)) return no('control_char')
  if (value.includes('"')) return no('quoted')
  if (/%[^%]+%/.test(value)) return no('unexpanded_env')
  if (/^(?:\\\\|\/\/)wsl(?:\$|\.localhost)(?:[\\/]|$)/i.test(value)) return no('wsl_path')
  if (/^(?:\\\\|\/\/)[?.](?:[\\/]|$)/.test(value)) return no('device_path')
  if (/^(?:\\\\|\/\/)/.test(value)) return no('unc_path')
  if (!/^[A-Za-z]:[\\/]/.test(value)) return no(/^[A-Za-z]:/.test(value) ? 'drive_relative' : 'not_absolute')
  const drive = value.slice(0, 2)
  let after = value.slice(3)
  if (!after) return allowRoot ? { ok: true, reason: '', normalized: drive + '\\', drive, parts: [] } : no('drive_root')
  if (/[\\/]$/.test(after)) {
    if (!allowTrailingSlash) return no('trailing_separator')
    if (/[\\/]{2}$/.test(value)) return no('empty_segment')
    after = after.slice(0, -1)
    if (!after) return allowRoot ? { ok: true, reason: '', normalized: drive + '\\', drive, parts: [] } : no('drive_root')
  }
  const parts = after.split(/[\\/]/)
  for (const part of parts) {
    if (!part) return no('empty_segment')
    if (part === '.' || part === '..') return no('dot_segment')
    if (WINDOWS_FORBIDDEN_RE.test(part)) return no('forbidden_char')
    if (/[ .]$/.test(part)) return no('trailing_dot_or_space')
    if (WINDOWS_RESERVED_RE.test(part)) return no('reserved_name')
  }
  return { ok: true, reason: '', normalized: drive + '\\' + parts.join('\\'), drive, parts }
}

// Pure containment check for a resolved candidate inside a resolved root.
export function isWithinRoot(candidate, root, { platform = process.platform } = {}) {
  if (typeof candidate !== 'string' || typeof root !== 'string' || !candidate || !root) return false
  if (platform === 'win32') {
    const c = classifyWindowsPath(candidate, { allowTrailingSlash: true, allowRoot: true })
    const r = classifyWindowsPath(root, { allowTrailingSlash: true, allowRoot: true })
    if (!c.ok || !r.ok) return false
    const cf = foldAscii(c.normalized), rf = foldAscii(r.normalized)
    return cf === rf || cf.startsWith(rf.endsWith('\\') ? rf : rf + '\\')
  }
  return candidate === root || candidate.startsWith(root.endsWith('/') ? root : root + '/')
}

// The layout file's folder: the person's own data (projects, groups, pictures). Only layout-write.mjs writes here, for a change in the settings,
// and remainingFileAt says when usage may. What the plugin keeps for itself is in Orca's storage.
export function layoutDir(home = homedir()) {
  return join(home, '.config', 'bot-control')
}

export function orcaDataDir(home = homedir()) {
  return join(home, 'Library', 'Application Support', 'orca')
}

// Pure Orca data-dir resolution for mock testing across platforms.
// On Windows, never guesses a missing APPDATA or falls back past an invalid explicit path.
export function resolveOrcaDataDir({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  if (platform === 'darwin') return { dir: orcaDataDir(home), source: 'darwin-default', problem: '' }
  if (platform !== 'win32') return { dir: '', source: '', problem: 'unsupported_platform' }
  const explicit = env?.ORCA_USER_DATA_PATH
  if (explicit !== undefined && explicit !== null && explicit !== '') {
    const c = classifyWindowsPath(explicit, { allowTrailingSlash: true })
    return c.ok ? { dir: c.normalized, source: 'ORCA_USER_DATA_PATH', problem: '' } : { dir: '', source: '', problem: 'invalid_orca_user_data_path' }
  }
  const appData = env?.APPDATA
  if (appData !== undefined && appData !== null && appData !== '') {
    const c = classifyWindowsPath(appData, { allowTrailingSlash: true })
    return c.ok ? { dir: win32.join(c.normalized, 'orca'), source: 'APPDATA', problem: '' } : { dir: '', source: '', problem: 'invalid_appdata' }
  }
  return { dir: '', source: '', problem: 'missing_appdata' }
}

export function botsDir(home = homedir()) {
  return join(home, '.orca', 'bots')
}

export function remainingUsageFile(home = homedir()) {
  return join(layoutDir(home), 'remaining-usage.json')
}

// Pure lexical check for usage.remainingFile inside home, split out so Windows drive/separator/space rules can be tested without real Windows.
export function remainingRelativePath(said, home = homedir(), { platform = process.platform } = {}) {
  if (typeof said !== 'string' || typeof home !== 'string' || !said || !home) return null
  if (platform === 'win32') {
    if (/\p{Cc}/u.test(said) || /\p{Cc}/u.test(home)) return null
    const h = classifyWindowsPath(home, { allowTrailingSlash: true })
    if (!h.ok) return null
    let restRaw = ''
    if (said.startsWith('~/') || said.startsWith('~\\')) {
      restRaw = said.slice(2)
    } else {
      const s = classifyWindowsPath(said)
      if (!s.ok) return null
      const sf = foldAscii(s.normalized), hf = foldAscii(h.normalized)
      if (!sf.startsWith(hf + '\\')) return null
      restRaw = s.normalized.slice(h.normalized.length + 1)
    }
    if (!restRaw) return null
    const parts = restRaw.split(/[\\/]/)
    for (const part of parts) {
      if (!part || part === '.' || part === '..') return null
      if (WINDOWS_FORBIDDEN_RE.test(part)) return null
      if (/[ .]$/.test(part)) return null
      if (WINDOWS_RESERVED_RE.test(part)) return null
    }
    const last = parts.at(-1)
    if (!last || !/[^\\/]\.json$/.test(last)) return null
    return { rest: parts.join('/'), parts, joined: win32.join(h.normalized, ...parts) }
  }
  const rest = said.startsWith('~/') ? said.slice(2) : said.startsWith(home + '/') ? said.slice(home.length + 1) : ''
  const parts = rest.split('/')
  if (!/[^/]\.json$/.test(rest) || /\p{Cc}/u.test(rest) || parts.some(p => !p || p === '.' || p === '..')) return null
  return { rest, parts, joined: posix.join(home, rest) }
}

// The place the layout file names for remaining-usage.json (usage.remainingFile: a text) -> { file } to write, or { problem }
// as a code for the panel or words for standalone callers. Asked right before each write, because a folder can become a link at any time. Only a .json inside
// the home folder, also after every link on the way is followed, and never a file that holds something else.
const SMALL = 1 << 20
export function remainingFileAt(said, home = homedir(), { structured = false, platform = process.platform, fs = defaultFs } = {}) {
  const no = (code, problem) => ({ file: '', problem: structured ? code : problem })
  const outside = () => no('inside', 'must be a .json file inside your home folder')
  const parsed = remainingRelativePath(said, home, { platform })
  if (!parsed) return outside()
  const p = platform === 'win32' ? win32 : posix
  try {
    const top = fs.realpathSync(home)
    const stat = at => { try { return fs.lstatSync(at) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
    let at = parsed.joined
    // Up to what is there already (a link that leads nowhere is there, and realpath fails on it).
    const missing = []
    while (!stat(at)) {
      const next = p.dirname(at)
      if (next === at) return outside()
      missing.unshift(p.basename(at))
      at = next
    }
    const real = fs.realpathSync(at), file = p.join(real, ...missing)
    if (!isWithinRoot(real, top, { platform }) || !file.endsWith('.json')) return outside()
    if (missing.length) return stat(real).isDirectory() ? { file, problem: '' } : no('parent', 'is inside something that is not a folder')
    const s = stat(real); if (!s.isFile()) return no('plain', 'is not a plain file')
    const text = s.size > SMALL ? '?' : fs.readFileSync(real, 'utf8')
    if (text.trim() && !ours(text)) return no('occupied', 'already holds something else, so it is left alone')
    return { file, problem: '' }
  } catch { return no('open', 'cannot be opened') }
}
// Written by this plugin before, or an empty object put there to ask for the file.
function ours(text) { try { const v = JSON.parse(text); return !!v && typeof v === 'object' && !Array.isArray(v) && (!Object.keys(v).length || v.version === 1 && !!v.sources && typeof v.sources === 'object') } catch { return false } }

// Where Orca's own command can be: in the app that runs this worker, wherever that app is (the program of this process is inside it,
// and Orca may say it too), else where the app or its link is usually put.
export function orcaCliPlaces(env = process.env, home = homedir(), program = process.execPath) {
  const app = '/Applications/Orca.app/Contents/Resources', mine = /^(\/.*?\.app\/Contents)\//.exec(program || '')
  return [...[mine && join(mine[1], 'Resources'), env?.ORCA_APP_RESOURCES_PATH, app, join(home, app)].filter(Boolean).map(p => join(p, 'bin', 'orca')), '/usr/local/bin/orca', '/opt/homebrew/bin/orca']
}

// Pure Orca CLI selection. On Windows, never uses a shell (.cmd/.bat blocked), never falls back to bare 'orca',
// and never ignores an invalid explicit ORCA_CLI_COMMAND or ORCA_APP_RESOURCES_PATH.
export function resolveOrcaCli({ platform = process.platform, env = process.env, home = homedir(), exists = existsSync, program = process.execPath } = {}) {
  if (platform === 'darwin') {
    if (env?.ORCA_CLI_COMMAND) return { bin: env.ORCA_CLI_COMMAND, source: 'ORCA_CLI_COMMAND', shell: false, problem: '' }
    const found = orcaCliPlaces(env, home, program).find(p => exists(p))
    return found ? { bin: found, source: 'candidate', shell: false, problem: '' } : { bin: 'orca', source: 'path', shell: false, problem: '' }
  }
  if (platform !== 'win32') return { bin: '', source: '', shell: false, problem: 'unsupported_platform' }
  const cmd = env?.ORCA_CLI_COMMAND
  if (cmd !== undefined && cmd !== null && cmd !== '') {
    const c = classifyWindowsPath(cmd)
    if (!c.ok) return { bin: '', source: '', shell: false, problem: c.reason }
    if (/\.(?:cmd|bat)$/i.test(c.normalized)) return { bin: '', source: '', shell: false, problem: 'shell_wrapper_blocked' }
    if (!/\.exe$/i.test(c.normalized)) return { bin: '', source: '', shell: false, problem: 'unsupported_cli_extension' }
    return { bin: c.normalized, source: 'ORCA_CLI_COMMAND', shell: false, problem: '' }
  }
  const res = env?.ORCA_APP_RESOURCES_PATH
  if (res !== undefined && res !== null && res !== '') {
    const r = classifyWindowsPath(res, { allowTrailingSlash: true })
    if (!r.ok) return { bin: '', source: '', shell: false, problem: 'invalid_orca_app_resources_path' }
    const candidate = win32.join(r.normalized, 'bin', 'orca.exe')
    return exists(candidate) ? { bin: candidate, source: 'ORCA_APP_RESOURCES_PATH', shell: false, problem: '' } : { bin: '', source: '', shell: false, problem: 'missing_orca_cli' }
  }
  return { bin: '', source: '', shell: false, problem: 'missing_orca_cli' }
}

export function orcaCliBin(env = process.env, home = homedir(), exists = existsSync, program = process.execPath) {
  return resolveOrcaCli({ platform: process.platform === 'win32' ? 'win32' : 'darwin', env, home, exists, program }).bin
}

export function agyCliBin(home = homedir(), env = process.env) {
  return env?.AGY_CLI_COMMAND || join(home, '.local', 'bin', 'agy')
}

export function grokCliPlaces(home = homedir()) {
  return [join(home, '.local', 'bin', 'grok'), join(home, '.grok', 'bin', 'grok'), '/opt/homebrew/bin/grok', '/usr/local/bin/grok']
}

export function grokCliBin(home = homedir(), env = process.env, exists = existsSync) {
  const explicit = env?.GROK_CLI_COMMAND
  if (explicit !== undefined && explicit !== null && explicit !== '') {
    return typeof explicit === 'string' && explicit.startsWith('/') && !/[\p{Cc}]/u.test(explicit) ? explicit : ''
  }
  return grokCliPlaces(home).find(p => exists(p)) || ''
}

export function tailscaleBins() {
  return ['/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']
}

export const LSOF_BIN = '/usr/sbin/lsof'
export const OPEN_BIN = '/usr/bin/open'
export const PBCOPY_BIN = '/usr/bin/pbcopy'

export function defaultRoots(home = homedir(), env = process.env, listDir = readdirSync) {
  const orca = orcaDataDir(home)
  const claude = [join(home, '.claude', 'projects')]
  if (typeof env?.CLAUDE_CONFIG_DIR === 'string' && env.CLAUDE_CONFIG_DIR.trim()) {
    claude.push(join(env.CLAUDE_CONFIG_DIR.trim(), 'projects'))
  }
  try {
    for (const e of listDir(join(orca, 'claude-profiles'), { withFileTypes: true })) {
      if (e.isDirectory() || e.isSymbolicLink()) claude.push(join(orca, 'claude-profiles', e.name, 'home', 'projects'))
    }
  } catch {}
  const data = env?.XDG_DATA_HOME || join(home, '.local', 'share')
  return {
    orca,
    claude,
    claudeConfig: join(home, '.claude.json'),
    codex: [join(home, '.codex', 'sessions')],
    antigravity: [join(home, '.gemini', 'antigravity', 'conversations'), join(home, '.gemini', 'antigravity-cli', 'conversations')],
    bots: botsDir(home),
    opencode: join(data, 'opencode', 'opencode.db')
  }
}

export const ORCA_DIR = orcaDataDir()
export const BOTS_DIR = botsDir()
export const LAYOUT_DIR = layoutDir()
export const REMAINING_USAGE_FILE = remainingUsageFile()
export const ORCA_BIN = orcaCliBin()
export const AGY_BIN = agyCliBin()
export const GROK_BIN = grokCliBin()
export const TAILSCALE_BINS = tailscaleBins()
