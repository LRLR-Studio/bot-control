// Mock tests for Windows path/CLI preparation helpers in src/paths.mjs.
// Runs entirely with virtual paths and mock fs/env on macOS; does not touch real Orca, real user data, or claim Windows runtime support.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyWindowsPath,
  isWithinRoot,
  orcaCliBin,
  orcaCliPlaces,
  orcaDataDir,
  remainingFileAt,
  remainingRelativePath,
  resolveOrcaCli,
  resolveOrcaDataDir
} from './paths.mjs'

test('classifyWindowsPath accepts local drive paths with spaces and mixed separators and blocks uncertain boundaries', () => {
  assert.deepEqual(
    classifyWindowsPath('C:\\Users\\Sam Name\\AppData\\Roaming\\orca'),
    {
      ok: true,
      reason: '',
      normalized: 'C:\\Users\\Sam Name\\AppData\\Roaming\\orca',
      drive: 'C:',
      parts: ['Users', 'Sam Name', 'AppData', 'Roaming', 'orca']
    }
  )
  assert.equal(classifyWindowsPath('d:/Program Files (x86)/Orca/bin/orca.exe').normalized, 'd:\\Program Files (x86)\\Orca\\bin\\orca.exe')
  assert.equal(classifyWindowsPath('C:\\Users\\김철수\\AppData\\Roaming\\', { allowTrailingSlash: true }).normalized, 'C:\\Users\\김철수\\AppData\\Roaming')
  assert.equal(classifyWindowsPath('C:\\', { allowRoot: true }).normalized, 'C:\\')
  assert.equal(classifyWindowsPath('C:\\').reason, 'drive_root')

  const rejected: [any, string][] = [
    [null, 'invalid_type'],
    ['', 'empty'],
    ['   ', 'empty'],
    [' C:\\Users\\Sam', 'edge_whitespace'],
    ['C:\\Users\\Sam ', 'edge_whitespace'],
    ['C:\\Users\\Sam\0\\a', 'control_char'],
    ['C:\\Users\\Sam\n\\a', 'control_char'],
    ['"C:\\Program Files\\Orca\\orca.exe"', 'quoted'],
    ['%APPDATA%\\orca', 'unexpanded_env'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\sam\\orca', 'wsl_path'],
    ['\\\\wsl$\\Debian\\home\\sam', 'wsl_path'],
    ['//wsl.localhost/Ubuntu/home/sam', 'wsl_path'],
    ['\\\\?\\C:\\Users\\Sam\\orca', 'device_path'],
    ['\\\\.\\pipe\\orca', 'device_path'],
    ['\\\\server\\share\\orca', 'unc_path'],
    ['//server/share/orca', 'unc_path'],
    ['C:relative\\orca', 'drive_relative'],
    ['C:', 'drive_relative'],
    ['relative\\orca', 'not_absolute'],
    ['/Users/sam/orca', 'not_absolute'],
    ['C:\\Users\\Sam\\', 'trailing_separator'],
    ['C:\\Users\\Sam\\\\', 'empty_segment'],
    ['C:\\Users\\\\Sam', 'empty_segment'],
    ['C:\\Users\\..\\Windows', 'dot_segment'],
    ['C:\\Users\\.\\Sam', 'dot_segment'],
    ['C:\\Users\\Sam\\a.json:stream', 'forbidden_char'],
    ['C:\\Users\\Sam\\bad*name', 'forbidden_char'],
    ['C:\\Users\\Sam\\trail.', 'trailing_dot_or_space'],
    ['C:\\Users\\Sam\\trail \\file.json', 'trailing_dot_or_space'],
    ['C:\\Users\\Sam\\CON.json', 'reserved_name'],
    ['C:\\Users\\Sam\\nul', 'reserved_name'],
    ['C:\\Users\\Sam\\COM1.exe', 'reserved_name'],
    ['C:\\Users\\Sam\\LPT9.txt', 'reserved_name']
  ]
  for (const [input, expected] of rejected) {
    assert.equal(classifyWindowsPath(input, { allowTrailingSlash: input === 'C:\\Users\\Sam\\' ? false : true }).reason, expected, String(input))
  }
  // Ordinary names that merely start with reserved prefixes remain allowed.
  assert.equal(classifyWindowsPath('C:\\Users\\Sam\\CONFIG.json').ok, true)
  assert.equal(classifyWindowsPath('C:\\Users\\Sam\\null.json').ok, true)
})

test('isWithinRoot enforces drive, separator, and ASCII case boundaries on virtual Windows paths', () => {
  assert.equal(isWithinRoot('c:\\users\\sam name\\a\\b.json', 'C:\\Users\\Sam Name', { platform: 'win32' }), true)
  assert.equal(isWithinRoot('C:/Users/Sam Name', 'C:\\Users\\Sam Name\\', { platform: 'win32' }), true)
  assert.equal(isWithinRoot('C:\\Users\\Sam Namex\\a.json', 'C:\\Users\\Sam Name', { platform: 'win32' }), false)
  assert.equal(isWithinRoot('D:\\Users\\Sam Name\\a.json', 'C:\\Users\\Sam Name', { platform: 'win32' }), false)
  assert.equal(isWithinRoot('\\\\?\\C:\\Users\\Sam Name\\a.json', 'C:\\Users\\Sam Name', { platform: 'win32' }), false)
  assert.equal(isWithinRoot('\\\\wsl.localhost\\Ubuntu\\a.json', 'C:\\Users\\Sam Name', { platform: 'win32' }), false)

  // POSIX exact boundary behavior preserved.
  assert.equal(isWithinRoot('/Users/sam/a.json', '/Users/sam', { platform: 'darwin' }), true)
  assert.equal(isWithinRoot('/tmp/samx/a.json', '/tmp/sam', { platform: 'darwin' }), false)
})

test('remainingRelativePath and remainingFileAt validate virtual Windows drives, spaces, separators, and mock junctions', () => {
  const home = 'C:\\Users\\Sam Name'
  assert.deepEqual(
    remainingRelativePath('~\\My Folder\\left.json', home, { platform: 'win32' }),
    { rest: 'My Folder/left.json', parts: ['My Folder', 'left.json'], joined: 'C:\\Users\\Sam Name\\My Folder\\left.json' }
  )
  assert.deepEqual(
    remainingRelativePath('c:/users/sam name/a b\\c.json', home, { platform: 'win32' }),
    { rest: 'a b/c.json', parts: ['a b', 'c.json'], joined: 'C:\\Users\\Sam Name\\a b\\c.json' }
  )
  assert.equal(remainingRelativePath('~/a/b.json', home + '\\', { platform: 'win32' })?.joined, 'C:\\Users\\Sam Name\\a\\b.json')

  const bad = [
    'C:\\Users\\Sam Namex\\left.json',
    'D:\\Users\\Sam Name\\left.json',
    'C:\\Users\\Sam Name\\..\\Other\\left.json',
    '~\\..\\Other\\left.json',
    '~\\.\\left.json',
    '~\\\\left.json',
    '~\\C:\\Windows\\left.json',
    '~\\CON.json',
    '~\\nul.json',
    '~\\left.json:ads',
    '~\\left.json ',
    '~\\left.json.',
    '~\\.json',
    '~\\left.JSON',
    '~\\left.txt',
    '\\\\server\\share\\left.json',
    '\\\\?\\C:\\Users\\Sam Name\\left.json',
    '\\\\wsl.localhost\\Ubuntu\\left.json',
    'C:left.json',
    '~\\a\0.json'
  ]
  for (const said of bad) {
    assert.equal(remainingRelativePath(said, home, { platform: 'win32' }), null, said)
  }

  // Mock filesystem simulating both an in-home directory and a junction escaping outside home.
  const entries = new Map<string, { dir: boolean, real: string, text?: string }>([
    ['c:\\users\\sam name', { dir: true, real: 'C:\\Users\\Sam Name' }],
    ['c:\\users\\sam name\\safe', { dir: true, real: 'C:\\Users\\Sam Name\\safe' }],
    ['c:\\users\\sam name\\safe\\left.json', { dir: false, real: 'C:\\Users\\Sam Name\\safe\\left.json', text: '{"version":1,"sources":{}}' }],
    ['c:\\users\\sam name\\escape', { dir: true, real: 'D:\\Outside\\target' }],
    ['c:\\users\\sam name\\extended', { dir: true, real: '\\\\?\\C:\\Users\\Sam Name\\safe' }]
  ])
  const mockFs = {
    lstatSync(p: string) {
      const e = entries.get(p.toLowerCase())
      if (!e) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' })
      return { isDirectory: () => e.dir, isFile: () => !e.dir, size: (e.text || '').length }
    },
    realpathSync(p: string) {
      const e = entries.get(p.toLowerCase())
      if (!e) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' })
      return e.real
    },
    readFileSync(p: string) {
      const e = entries.get(p.toLowerCase())
      if (!e || e.text === undefined) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' })
      return e.text
    }
  }
  assert.deepEqual(
    remainingFileAt('~\\safe\\left.json', home, { platform: 'win32', fs: mockFs }),
    { file: 'C:\\Users\\Sam Name\\safe\\left.json', problem: '' }
  )
  assert.deepEqual(
    remainingFileAt('~\\safe\\new dir\\left.json', home, { platform: 'win32', fs: mockFs }),
    { file: 'C:\\Users\\Sam Name\\safe\\new dir\\left.json', problem: '' }
  )
  assert.equal(
    remainingFileAt('~\\escape\\left.json', home, { platform: 'win32', fs: mockFs, structured: true }).problem,
    'inside',
    'junction pointing outside home must be blocked'
  )
  assert.equal(
    remainingFileAt('~\\extended\\left.json', home, { platform: 'win32', fs: mockFs, structured: true }).problem,
    'inside',
    'extended-length realpath target is blocked until real Windows verification'
  )
  // Missing path all the way up to drive root terminates cleanly instead of looping.
  const rootOnlyFs = {
    lstatSync(p: string) {
      if (p.toLowerCase() === 'c:\\users\\sam name') return { isDirectory: () => true, isFile: () => false, size: 0 }
      throw Object.assign(Error('ENOENT'), { code: 'ENOENT' })
    },
    realpathSync: () => 'C:\\Users\\Sam Name',
    readFileSync: () => ''
  }
  assert.equal(
    remainingFileAt('C:\\Users\\Sam Name\\a.json', 'C:\\Users\\Sam Name', { platform: 'win32', fs: rootOnlyFs }).file,
    'C:\\Users\\Sam Name\\a.json'
  )
})

test('resolveOrcaDataDir handles virtual Windows APPDATA, ORCA_USER_DATA_PATH, spaces, and fails closed when missing or invalid', () => {
  assert.deepEqual(
    resolveOrcaDataDir({ platform: 'win32', env: { APPDATA: 'C:\\Users\\Sam Name\\AppData\\Roaming' } }),
    { dir: 'C:\\Users\\Sam Name\\AppData\\Roaming\\orca', source: 'APPDATA', problem: '' }
  )
  assert.deepEqual(
    resolveOrcaDataDir({
      platform: 'win32',
      env: {
        ORCA_USER_DATA_PATH: 'D:/Orca Data/profile 1/',
        APPDATA: 'C:\\Users\\Sam Name\\AppData\\Roaming'
      }
    }),
    { dir: 'D:\\Orca Data\\profile 1', source: 'ORCA_USER_DATA_PATH', problem: '' }
  )
  // Missing APPDATA and ORCA_USER_DATA_PATH: never guess.
  assert.deepEqual(resolveOrcaDataDir({ platform: 'win32', env: {} }), { dir: '', source: '', problem: 'missing_appdata' })
  assert.deepEqual(resolveOrcaDataDir({ platform: 'win32', env: { APPDATA: '' } }), { dir: '', source: '', problem: 'missing_appdata' })
  assert.deepEqual(resolveOrcaDataDir({ platform: 'win32', env: { APPDATA: '   ' } }), { dir: '', source: '', problem: 'invalid_appdata' })
  assert.deepEqual(resolveOrcaDataDir({ platform: 'win32', env: { APPDATA: '%APPDATA%' } }), { dir: '', source: '', problem: 'invalid_appdata' })
  assert.deepEqual(resolveOrcaDataDir({ platform: 'win32', env: { APPDATA: '\\\\server\\share\\roaming' } }), { dir: '', source: '', problem: 'invalid_appdata' })
  // Invalid explicit ORCA_USER_DATA_PATH does not silently fall back to APPDATA.
  assert.deepEqual(
    resolveOrcaDataDir({
      platform: 'win32',
      env: { ORCA_USER_DATA_PATH: '\\\\wsl.localhost\\Ubuntu\\orca', APPDATA: 'C:\\Users\\Sam\\AppData\\Roaming' }
    }),
    { dir: '', source: '', problem: 'invalid_orca_user_data_path' }
  )
  // Unsupported non-macOS/non-Windows platform fails closed.
  assert.deepEqual(resolveOrcaDataDir({ platform: 'linux', home: '/home/sam', env: {} }), { dir: '', source: '', problem: 'unsupported_platform' })
  // macOS path unchanged.
  assert.deepEqual(
    resolveOrcaDataDir({ platform: 'darwin', home: '/Users/sam', env: { APPDATA: 'C:\\ignored' } }),
    { dir: orcaDataDir('/Users/sam'), source: 'darwin-default', problem: '' }
  )
})

test('resolveOrcaCli selects valid Windows .exe without shell, blocks .cmd/.bat/uncertain paths, and never falls back to bare orca', () => {
  assert.deepEqual(
    resolveOrcaCli({
      platform: 'win32',
      env: { ORCA_CLI_COMMAND: 'C:/Program Files/Orca/resources/bin/orca.exe' },
      exists: () => false
    }),
    { bin: 'C:\\Program Files\\Orca\\resources\\bin\\orca.exe', source: 'ORCA_CLI_COMMAND', shell: false, problem: '' }
  )
  // Shell wrappers (.cmd / .bat) and ambiguous paths fail closed and never fall through to ORCA_APP_RESOURCES_PATH or bare 'orca'.
  const blocked: [Record<string, string>, string][] = [
    [{ ORCA_CLI_COMMAND: 'C:\\Program Files\\Orca\\bin\\orca.cmd', ORCA_APP_RESOURCES_PATH: 'C:\\Program Files\\Orca\\resources' }, 'shell_wrapper_blocked'],
    [{ ORCA_CLI_COMMAND: 'C:\\Program Files\\Orca\\bin\\ORCA.BAT' }, 'shell_wrapper_blocked'],
    [{ ORCA_CLI_COMMAND: 'C:\\Program Files\\Orca\\bin\\orca.ps1' }, 'unsupported_cli_extension'],
    [{ ORCA_CLI_COMMAND: 'C:\\Program Files\\Orca\\bin\\orca' }, 'unsupported_cli_extension'],
    [{ ORCA_CLI_COMMAND: 'orca.exe' }, 'not_absolute'],
    [{ ORCA_CLI_COMMAND: 'C:orca.exe' }, 'drive_relative'],
    [{ ORCA_CLI_COMMAND: '   ' }, 'empty'],
    [{ ORCA_CLI_COMMAND: '"C:\\Program Files\\Orca\\orca.exe"' }, 'quoted'],
    [{ ORCA_CLI_COMMAND: '\\\\server\\share\\orca.exe' }, 'unc_path'],
    [{ ORCA_CLI_COMMAND: '\\\\wsl$\\Ubuntu\\usr\\bin\\orca' }, 'wsl_path'],
    [{ ORCA_CLI_COMMAND: '\\\\?\\C:\\Program Files\\Orca\\orca.exe' }, 'device_path'],
    [{ ORCA_CLI_COMMAND: 'C:\\Orca\\orca.exe\0' }, 'control_char'],
    [{ ORCA_APP_RESOURCES_PATH: '\\\\server\\share\\resources' }, 'invalid_orca_app_resources_path'],
    [{}, 'missing_orca_cli']
  ]
  for (const [env, problem] of blocked) {
    assert.deepEqual(
      resolveOrcaCli({ platform: 'win32', env, exists: () => true }),
      { bin: '', source: '', shell: false, problem },
      JSON.stringify(env)
    )
  }
  assert.deepEqual(
    resolveOrcaCli({
      platform: 'win32',
      env: { ORCA_APP_RESOURCES_PATH: 'C:\\Users\\Sam Name\\AppData\\Local\\Programs\\Orca\\resources\\' },
      exists: p => p === 'C:\\Users\\Sam Name\\AppData\\Local\\Programs\\Orca\\resources\\bin\\orca.exe'
    }),
    { bin: 'C:\\Users\\Sam Name\\AppData\\Local\\Programs\\Orca\\resources\\bin\\orca.exe', source: 'ORCA_APP_RESOURCES_PATH', shell: false, problem: '' }
  )
  assert.deepEqual(
    resolveOrcaCli({
      platform: 'win32',
      env: { ORCA_APP_RESOURCES_PATH: 'C:\\Program Files\\Orca\\resources' },
      exists: () => false
    }),
    { bin: '', source: '', shell: false, problem: 'missing_orca_cli' }
  )
  // macOS existing contract unchanged.
  assert.deepEqual(
    resolveOrcaCli({ platform: 'darwin', env: { ORCA_CLI_COMMAND: '/x/orca' }, home: '/h', exists: () => true, program: '' }),
    { bin: '/x/orca', source: 'ORCA_CLI_COMMAND', shell: false, problem: '' }
  )
  assert.equal(orcaCliBin({}, '/h', p => p === '/opt/homebrew/bin/orca', ''), '/opt/homebrew/bin/orca')
  assert.equal(orcaCliBin({}, '/h', () => false, ''), 'orca')
  assert.ok(orcaCliPlaces({}, '/h').every(p => p.startsWith('/')))
})
