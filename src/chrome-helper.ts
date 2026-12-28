// Shared headless Chrome + static server helpers for Bot Control tests (test-only; never loaded by the plugin).
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'
import { spawn, execFile, type ChildProcess, type ExecFileOptions } from 'node:child_process'

// BOT_CONTROL_CHROME: where it is when it is not there.
export const CHROME = process.env.BOT_CONTROL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export const hasChrome = existsSync(CHROME)
export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
}

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: any
  return Promise.race([
    p.finally(() => clearTimeout(t)),
    new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`TIMEOUT ${ms}ms: ${label}`)), ms) })
  ])
}

export async function startStaticServer(
  rootDir: string,
  extraHandler?: (req: http.IncomingMessage, res: http.ServerResponse) => boolean | void | Promise<boolean | void>
) {
  const srv = http.createServer(async (req, res) => {
    if (extraHandler && (await extraHandler(req, res)) === true) return
    const rel = normalize(decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '')).replace(/^(\.\.(\/|\\|$))+/, '')
    const full = resolve(rootDir, rel)
    if (!full.startsWith(rootDir) || !existsSync(full)) { res.writeHead(404); res.end('Not found'); return }
    res.writeHead(200, { 'Content-Type': MIME[extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(readFileSync(full))
  })
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()))
  return {
    server: srv,
    baseUrl: `http://127.0.0.1:${(srv.address() as any).port}`,
    close: () => { srv.closeAllConnections?.(); srv.close() }
  }
}

// What a test made and must not stay behind: its Chromes and its temp folders. Each is removed where the test is done
// with it, and whatever is left goes when the test process ends or is stopped.
const running = new Set<ChildProcess>(), temps = new Set<string>()
let watching = false
function watchEnd() {
  if (watching) return
  watching = true
  const sweep = () => {
    for (const c of running) try { c.kill('SIGKILL') } catch {}
    if (running.size) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200) // its own processes end after it
    running.clear()
    for (const d of temps) removeTemp(d)
  }
  process.on('exit', sweep)
  // A stopped run sends the same signal more than once. The listener stays until the sweep is done: without one, the
  // next signal would end the process in the middle of it.
  const stop = (sig: NodeJS.Signals) => { sweep(); process.removeListener(sig, stop); process.kill(process.pid, sig) }
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, stop)
}
export function tempDir(prefix: string, base = tmpdir()) {
  watchEnd()
  const dir = mkdtempSync(join(base, prefix))
  temps.add(dir)
  return dir
}
export function removeTemp(dir: string) {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); temps.delete(dir) } catch {}
}

// Every Chrome of the tests gets a temp folder of its own: what it puts in the Mac's shared one (its singleton socket,
// downloads) lands there instead. Under /tmp because a socket path may not pass 104 characters.
function chromeTemp(env: NodeJS.ProcessEnv = process.env) {
  const dir = tempDir('bc-', '/tmp')
  return { dir, env: { ...env, MAC_CHROMIUM_TMPDIR: dir } }
}
function track(proc: ChildProcess) {
  running.add(proc)
  return new Promise<void>(r => {
    const done = () => { running.delete(proc); r() }
    proc.once('exit', done)
    proc.once('error', done)
  })
}

const CHROME_FLAGS = [
  '--disable-features=MacAppCodeSignClone', // no copy of Chrome's code per run
  '--use-mock-keychain', // no question about the keychain
  // No downloads into the temp folder for a browser that lives some seconds: default extensions, components.
  '--disable-default-apps',
  '--disable-component-update',
  '--disable-background-networking'
]

// Chrome run once (--dump-dom), as execFile does it.
export function execChrome(args: string[], options: ExecFileOptions, done: (error: Error | null, stdout: string) => void) {
  const temp = chromeTemp(options.env)
  track(execFile(CHROME, [...CHROME_FLAGS, ...args], { ...options, env: temp.env }, (error, stdout) => {
    removeTemp(temp.dir)
    done(error, String(stdout))
  }))
}

// Waits until the map is at rest: it draws nothing more, waits for no places, and what `places` gives stays the same for half a second
// in which frames were really drawn. On a busy computer the last bit of the way comes late. A map that never rests is a fault here:
// nothing may be measured on it.
export async function atRest(evalJs: (js: string, ms?: number) => Promise<any>, places = 'null', ms = 45000) {
  const look = `new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => { const s = window.botControlMap?.state; ok({ busy: document.querySelector('#bot-list:not([hidden])') ? '' : !s ? 'no map' : s.moving ? 'it moves' : s.waiting ? 'it waits for its places' : '', at: JSON.stringify(${places}) }) })))`
  let was: string | null = null, since = Date.now(), why = ''
  for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) {
    const { busy, at } = await evalJs(look, ms)
    if (busy || at !== was) { was = at; since = Date.now(); why = busy || 'something still changes its place' }
    else if (Date.now() - since >= 500) return
  }
  throw Error(`the map did not come to rest in ${ms / 1000} s: ${why}`)
}

export interface CdpSession {
  proc: ReturnType<typeof spawn>
  profile: string
  ws: WebSocket
  send: (method: string, params?: any, ms?: number) => Promise<any>
  on: (method: string, fn: Function) => () => boolean
  evalJs: (expression: string, ms?: number) => Promise<any>
  close: () => Promise<void>
}

export async function launchCdpChrome(opts: {
  profile?: string
  prefix?: string
  windowSize?: string
  flags?: string[]
  enablePageAndRuntime?: boolean
  maxTargetPolls?: number
  pollMs?: number
  onClose?: () => void
} = {}): Promise<CdpSession> {
  const ownProfile = !opts.profile
  const profile = opts.profile || tempDir(opts.prefix || 'bc-chrome-')
  const windowSize = opts.windowSize || '1400,1000'
  const temp = chromeTemp()
  const proc = spawn(CHROME, [
    '--headless=new',
    ...CHROME_FLAGS,
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=' + windowSize,
    ...(opts.flags || []),
    'about:blank'
  ], { stdio: 'ignore', env: temp.env })
  const gone = track(proc)

  let ws: WebSocket | null = null
  // Asked to close, Chrome removes its own singleton files; killed, it leaves them. Folders go only after it has ended.
  const exitsWithin = async (ms: number) => {
    let t: any
    const out = await Promise.race([gone.then(() => true), new Promise<boolean>(r => { t = setTimeout(r, ms, false) })])
    clearTimeout(t)
    return out
  }
  const close = async () => {
    try {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }))
      else proc.kill()
    } catch {}
    if (!await exitsWithin(3000)) {
      try { proc.kill('SIGKILL') } catch {}
      await exitsWithin(3000)
    }
    try { ws?.close() } catch {}
    removeTemp(temp.dir)
    if (ownProfile) removeTemp(profile)
    opts.onClose?.()
  }

  try {
    const portFile = join(profile, 'DevToolsActivePort')
    const polls = opts.maxTargetPolls ?? 120
    const pollMs = opts.pollMs ?? 80
    let target: any = null
    for (let i = 0; i < polls && !target; i++) {
      try {
        if (existsSync(portFile)) {
          const port = parseInt(readFileSync(portFile, 'utf8'), 10)
          if (port > 0) {
            const list = await withTimeout(fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json()), 3000, 'json/list')
            target = list.find((t: any) => t.type === 'page')
          }
        }
      } catch {}
      if (!target) await sleep(pollMs)
    }
    if (!target) throw new Error('Chrome target did not appear')
    ws = new WebSocket(target.webSocketDebuggerUrl)
    await withTimeout(new Promise<void>((res, rej) => { ws!.onopen = () => res(); ws!.onerror = rej }), 10000, 'ws.open')
  } catch (e) {
    await close()
    throw e
  }

  let seq = 0
  const pending = new Map<number, { resolve: Function, reject: Function }>()
  const listeners = new Map<string, Set<Function>>()
  ws.onmessage = ev => {
    const msg = JSON.parse(String(ev.data))
    if (msg.id && pending.has(msg.id)) {
      const { resolve: r, reject: j } = pending.get(msg.id)!
      pending.delete(msg.id)
      if (msg.error) j(new Error(msg.error.message)); else r(msg.result)
    } else if (msg.method) {
      for (const fn of listeners.get(msg.method) || []) fn(msg.params)
    }
  }
  const send = (method: string, params: any = {}, ms = 15000) => withTimeout(new Promise<any>((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws!.send(JSON.stringify({ id, method, params }))
  }), ms, method)
  const on = (method: string, fn: Function) => {
    if (!listeners.has(method)) listeners.set(method, new Set())
    listeners.get(method)!.add(fn)
    return () => listeners.get(method)!.delete(fn)
  }
  const evalJs = async (expression: string, ms = 15000) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, ms)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result?.value
  }

  if (opts.enablePageAndRuntime !== false) {
    try {
      await send('Page.enable')
      await send('Runtime.enable')
    } catch (e) {
      await close()
      throw e
    }
  }
  return { proc, profile, ws, send, on, evalJs, close }
}

export async function openChromeWithServer(opts: {
  rootDir: string
  prefix?: string
  windowSize?: string
  flags?: string[]
  extraHandler?: (req: http.IncomingMessage, res: http.ServerResponse) => boolean | void | Promise<boolean | void>
  onClose?: () => void
}) {
  const srv = await startStaticServer(opts.rootDir, opts.extraHandler)
  try {
    const cdp = await launchCdpChrome({
      prefix: opts.prefix,
      windowSize: opts.windowSize,
      flags: opts.flags,
      onClose: () => { opts.onClose?.(); srv.close() }
    })
    return { ...cdp, baseUrl: srv.baseUrl, server: srv.server }
  } catch (e) {
    srv.close()
    throw e
  }
}

export async function runLiveProbe(page: string, profile: string, opts: { flags?: string[], maxPolls?: number } = {}): Promise<any> {
  const cdp = await launchCdpChrome({
    profile,
    flags: ['--allow-file-access-from-files', ...(opts.flags || [])],
    enablePageAndRuntime: false,
    maxTargetPolls: 150,
    pollMs: 100
  })
  try {
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await cdp.send('Page.navigate', { url: 'file://' + page })
    const maxPolls = opts.maxPolls ?? 600
    for (let i = 0; i < maxPolls; i++) {
      const r = await cdp.send('Runtime.evaluate', { expression: 'document.getElementById("result")?.textContent||""', returnByValue: true })
      const text = r?.result?.value
      if (text) {
        const v = JSON.parse(text)
        if (v.error) throw Error(v.error)
        return v
      }
      await sleep(100)
    }
    throw Error('no result from the panel')
  } finally {
    await cdp.close()
  }
}
