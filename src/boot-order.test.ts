// Boot order safety: observers and input handlers registered in panel.js must wait until bootPanel() runs.
import { VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { hasChrome, launchCdpChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { createWebServer, identityFrom } from './web.mjs'

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const SWIFTSHADER_FLAGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']

function minimalSnap(now: number) {
  const mgr = '11111111-1111-4111-8111-111111111111'
  const ops = '22222222-2222-4222-8222-222222222222'
  return {
    schema: 2, layout: VIEW,
    at: now,
    bots: [mgr, ops],
    meta: {
      [mgr]: { id: mgr, name: 'HARBOR-LEAD', display: 'Manager', project: 'harbor', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', folder: 'harbor-skipper', remote: false, order: 1 },
      [ops]: { id: ops, name: 'HARBOR-HELPER', display: 'Ops', project: 'harbor', group: 'coordination', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', folder: 'harbor-helper', remote: false, order: 2 }
    },
    places: { [mgr]: 'hub', [ops]: 'ops' },
    icons: { [mgr]: 'compass', [ops]: 'wrench' },
    flows: [], relations: [], items: [], workers: [], unlinked: [],
    home: {}, chats: {}, busy: [], panes: [], warnings: [], asks: []
  }
}

// A narrow panel boots straight into the list. A hidden map or an unrelated
// node left over from an early resize is not evidence that either bot loaded.
function painted(width: number, bots: string[]) {
  const list = width < 640
  const selector = list ? '#bot-roster .bl-entry[data-row]' : '#map .node[data-bot]'
  const key = list ? 'row' : 'bot'
  return `!!window.__bcBoot && ${JSON.stringify(bots)}.every(id =>
    [...document.querySelectorAll('${selector}')].some(el => el.dataset.${key} === id && el.getClientRects().length))`
}

function attachErrorCollectors(cdp: Awaited<ReturnType<typeof launchCdpChrome>>, out: string[]) {
  cdp.on('Runtime.exceptionThrown', (p: any) => {
    const desc = p?.exceptionDetails?.exception?.description || p?.exceptionDetails?.text || 'exception'
    out.push(String(desc).split('\n')[0].slice(0, 200))
  })
  cdp.on('Runtime.consoleAPICalled', (p: any) => {
    if (p?.type === 'error') {
      const msg = (p.args || []).map((a: any) => a?.value ?? a?.description ?? '').join(' ')
      out.push('console.error: ' + msg.slice(0, 200))
    }
  })
  cdp.on('Log.entryAdded', (p: any) => {
    if (p?.entry?.level === 'error') {
      const url = p?.entry?.url ? ` (${p.entry.url})` : ''
      out.push('log.error: ' + String(p.entry.text || '').slice(0, 200) + url)
    }
  })
}

const LATE_SCRIPTS = new Set(['panel-arrival.js', 'panel-usage.js', 'panel-map.js', 'panel-tabs.js', 'panel-hover.js'])

test('boot order: delayed script loads (0-150ms) and early resize/key events produce 0 console errors', { skip: !hasChrome && 'Chrome not installed' }, async () => {
  let delayMode: 'deterministic' | 'random' = 'deterministic'
  const cdp = await openChromeWithServer({
    rootDir: SRC_DIR,
    prefix: 'bc-boot-delay-',
    windowSize: '1200,900',
    flags: SWIFTSHADER_FLAGS,
    extraHandler: async (req, res) => {
      const file = (req.url || '').split('?')[0].replace(/^\/+/, '')
      if (file === 'favicon.ico') { res.writeHead(204); res.end(); return true }
      if (!file.endsWith('.js')) return false
      if (delayMode === 'deterministic') {
        if (LATE_SCRIPTS.has(file)) await sleep(120)
      } else {
        await sleep(Math.random() * 150)
      }
      return false
    }
  })
  try {
    await cdp.send('Log.enable')
    const now = Date.now()
    const snap = minimalSnap(now)
    const preload = `
      window.__botControlTest=true;
      window.orca={on(){},storage:{async get(){return null},async set(){}},plugin:{on(){},async request(n){
        const st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'0.13.1'};
        if(n==='snapshot')return{...${JSON.stringify(snap)},...st};
        if(n==='status')return st;
        if(n==='messages')return{changed:false};
        if(n==='usage')return null;
        if(n==='answers')return{rev:0,list:[]};
        return{ok:true};
      }}};`
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })

    const errors: string[] = []
    attachErrorCollectors(cdp, errors)

    const cases: Array<{ w: number, h: number, mode: 'deterministic' | 'random', earlyInput?: boolean }> = [
      { w: 1200, h: 900, mode: 'deterministic', earlyInput: true },
      { w: 340, h: 844, mode: 'deterministic', earlyInput: true },
      { w: 1200, h: 900, mode: 'random' },
      { w: 1200, h: 900, mode: 'random' },
      { w: 1200, h: 900, mode: 'random' },
      { w: 1200, h: 900, mode: 'random' },
      { w: 340, h: 844, mode: 'random' },
      { w: 340, h: 844, mode: 'random' },
      { w: 340, h: 844, mode: 'random' },
      { w: 340, h: 844, mode: 'random' }
    ]

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i]
      delayMode = c.mode
      errors.length = 0
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: c.w, height: c.h, deviceScaleFactor: 1, mobile: c.w < 400 })
      const nav = cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html?run=${i}` })
      await nav
      if (c.earlyInput) {
        // Trigger a resize and Escape key during the gap after panel.js runs and before panel-hover.js boots.
        await sleep(35)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: c.w + 16, height: c.h, deviceScaleFactor: 1, mobile: c.w < 400 })
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: c.w, height: c.h, deviceScaleFactor: 1, mobile: c.w < 400 })
      }
      let ready = false
      for (let t = 0; t < 150; t++) {
        if (await cdp.evalJs(painted(c.w, snap.bots))) { ready = true; break }
        await sleep(60)
      }
      assert.ok(ready, `panel booted on run ${i} (${c.w}px, ${c.mode})`)
      await sleep(150)
      assert.deepEqual(errors, [], `expected 0 console/runtime errors on run ${i} (${c.w}px, ${c.mode}), got: ${errors.join(' | ')}`)
    }
  } finally {
    await cdp.close()
  }
})

test('boot order: fresh Chrome loading via real web.mjs server produces 0 console errors', { skip: !hasChrome && 'Chrome not installed' }, async () => {
  const DNS = 'den-desktop.home.example.ts.net'
  const OWNER = 'sam@example.com'
  const ID = identityFrom({
    Self: { UserID: 1, DNSName: DNS + '.', TailscaleIPs: ['100.64.0.1'] },
    User: { 1: { LoginName: OWNER } },
    Peer: { a: { UserID: 1, DNSName: 'phone7.home.example.ts.net.', TailscaleIPs: ['100.64.0.2'] } }
  })
  const now = Date.now()
  const snap = { ...minimalSnap(now), source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.13.1' }
  const handlers = {
    status: async () => ({ source: snap.source, live: snap.live, lastError: '', version: '0.13.1' }),
    snapshot: async () => snap,
    messages: async () => ({ flows: [], jobs: [] }),
    usage: async () => null,
    saved: async () => null,
    plans: async () => ({ plans: {} })
  }
  const webSrv = createWebServer({
    port: 0,
    handlers,
    identity: async () => ID,
    peer: async () => 'other',
    devices: () => ['phone7'],
    log() {},
    info: () => ({ version: '0.13.1' })
  })
  const { port } = await webSrv.listen()
  let cookie = ''
  const px = http.createServer((req, res) => {
    if ((req.url || '').split('?')[0] === '/favicon.ico') { res.writeHead(204); res.end(); return }
    const hd: Record<string, any> = {
      ...req.headers,
      host: DNS,
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '100.64.0.2',
      'x-forwarded-host': DNS,
      'tailscale-user-login': OWNER
    }
    if (hd.origin) hd.origin = 'https://' + DNS
    delete hd.referer
    if (cookie) hd.cookie = cookie
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: hd }, (x) => {
      const sc = x.headers['set-cookie']
      if (sc) cookie = String(sc).split(';')[0]
      res.writeHead(x.statusCode || 500, x.headers)
      x.pipe(res)
    })
    up.on('error', () => res.destroy())
    req.pipe(up)
  })
  await new Promise<void>(r => px.listen(0, '127.0.0.1', () => r()))
  const pxPort = (px.address() as any).port
  try {
    for (const vp of [{ w: 390, h: 844 }, { w: 1200, h: 900 }]) {
      cookie = ''
      const cdp = await launchCdpChrome({ prefix: `bc-web-boot-${vp.w}-`, windowSize: `${vp.w},${vp.h}`, flags: SWIFTSHADER_FLAGS })
      try {
        await cdp.send('Log.enable')
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp.w < 400 })
        const errors: string[] = []
        attachErrorCollectors(cdp, errors)
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${pxPort}/` })
        let ready = false
        for (let t = 0; t < 150; t++) {
          if (await cdp.evalJs(painted(vp.w, snap.bots))) { ready = true; break }
          await sleep(60)
        }
        assert.ok(ready, `web.mjs panel booted at ${vp.w}px`)
        await sleep(300)
        assert.deepEqual(errors, [], `expected 0 errors via web.mjs at ${vp.w}px, got: ${errors.join(' | ')}`)
      } finally {
        await cdp.close()
      }
    }
  } finally {
    px.closeAllConnections?.()
    px.close()
    webSrv.close?.()
  }
})
