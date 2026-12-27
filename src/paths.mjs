// Single source of truth for local data folders and executable paths.
// Windows/Linux paths are intentionally not guessed here (macOS layout only for now).
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'

// The layout file's folder: the person's own data (projects, groups, pictures). Only layout-write.mjs writes here, for a change in the settings,
// and remainingFileAt says when usage may. What the plugin keeps for itself is in Orca's storage.
export function layoutDir(home = homedir()) {
  return join(home, '.config', 'bot-control')
}

export function orcaDataDir(home = homedir()) {
  return join(home, 'Library', 'Application Support', 'orca')
}

export function botsDir(home = homedir()) {
  return join(home, '.orca', 'bots')
}

export function remainingUsageFile(home = homedir()) {
  return join(layoutDir(home), 'remaining-usage.json')
}

// The place the layout file names for remaining-usage.json (usage.remainingFile: a text) -> { file } to write, or { problem }
// in words for the screen. Asked right before each write, because a folder can become a link at any time. Only a .json inside
// the home folder, also after every link on the way is followed, and never a file that holds something else.
const SMALL = 1 << 20
export function remainingFileAt(said, home = homedir()) {
  const no = problem => ({ file: '', problem }), INSIDE = 'must be a .json file inside your home folder'
  const rest = said.startsWith('~/') ? said.slice(2) : said.startsWith(home + '/') ? said.slice(home.length + 1) : ''
  const parts = rest.split('/')
  if (!/[^/]\.json$/.test(rest) || /\p{Cc}/u.test(rest) || parts.some(p => !p || p === '.' || p === '..')) return no(INSIDE)
  try {
    const top = realpathSync(home), within = p => p === top || p.startsWith(top + sep)
    const stat = p => { try { return lstatSync(p) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
    let at = join(home, rest)
    // Up to what is there already (a link that leads nowhere is there, and realpath fails on it).
    const missing = []; while (!stat(at)) { missing.unshift(at.slice(dirname(at).length + 1)); at = dirname(at) }
    const real = realpathSync(at), file = join(real, ...missing)
    if (!within(real) || !file.endsWith('.json')) return no(INSIDE)
    if (missing.length) return stat(real).isDirectory() ? { file, problem: '' } : no('is inside something that is not a folder')
    const s = stat(real); if (!s.isFile()) return no('is not a plain file')
    const text = s.size > SMALL ? '?' : readFileSync(real, 'utf8')
    if (text.trim() && !ours(text)) return no('already holds something else, so it is left alone')
    return { file, problem: '' }
  } catch { return no('cannot be opened') }
}
// Written by this plugin before, or an empty object put there to ask for the file.
function ours(text) { try { const v = JSON.parse(text); return !!v && typeof v === 'object' && !Array.isArray(v) && (!Object.keys(v).length || v.version === 1 && !!v.sources && typeof v.sources === 'object') } catch { return false } }

// Where Orca's own command can be: in the app that runs this worker, wherever that app is (the program of this process is inside it,
// and Orca may say it too), else where the app or its link is usually put.
export function orcaCliPlaces(env = process.env, home = homedir(), program = process.execPath) {
  const app = '/Applications/Orca.app/Contents/Resources', mine = /^(\/.*?\.app\/Contents)\//.exec(program || '')
  return [...[mine && join(mine[1], 'Resources'), env?.ORCA_APP_RESOURCES_PATH, app, join(home, app)].filter(Boolean).map(p => join(p, 'bin', 'orca')), '/usr/local/bin/orca', '/opt/homebrew/bin/orca']
}
export function orcaCliBin(env = process.env, home = homedir(), exists = existsSync, program = process.execPath) {
  if (env?.ORCA_CLI_COMMAND) return env.ORCA_CLI_COMMAND
  return orcaCliPlaces(env, home, program).find(p => exists(p)) || 'orca' // the last: whatever PATH has
}

export function agyCliBin(home = homedir(), env = process.env) {
  return env?.AGY_CLI_COMMAND || join(home, '.local', 'bin', 'agy')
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
export const TAILSCALE_BINS = tailscaleBins()
