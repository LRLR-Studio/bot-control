// Regression tests for the hover card, the project tabs, the header and Usage.
// Uses real headless Chrome CDP (Input.dispatchMouseEvent / Input.dispatchKeyEvent / 2D canvas ring hook)
// against an in-process read-only HTTP server serving src/. Nothing touches Orca or ~/.config/bot-control.
import { ART, PICTURED } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { atRest, hasChrome, openChromeWithServer, sleep, withTimeout } from './chrome-helper.ts'

const skip = hasChrome ? {} : { skip: 'Chrome not installed' }
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))

// Where the letters stand in the made-up logos of two-projects.ts.
const MEADOW_LETTER_RATIO = 131 / 250
const MEADOW_BASE_RATIO = 186 / 250
const HARBOR_LETTER_RATIO = 1
const HARBOR_BASE_RATIO = 1

function makeFixture(now = Date.now()) {
  const H = 3600000
  const defs: any[] = [
    ['id-lead', 'LEAD', 'LEAD', 'shared', 'shared', 'shared', 'manager', 'left', 'shield', 'lead', false, 1],
    ['id-helper', 'HELPER', 'HELPER', 'shared', 'shared', 'shared', 'ops', 'right', 'wrench', 'ops', false, 2],
    ['id-harbor-mgr', 'HARBOR-LEAD', 'Manager', 'harbor', 'coordination', 'hub', 'manager', 'center', 'compass', 'harbor-skipper', false, 1],
    ['id-harbor-helper', 'HARBOR-HELPER', 'Ops', 'harbor', 'coordination', 'ops', 'ops', 'right', 'wrench', 'harbor-helper', false, 2],
    ['id-harbor-lap', 'HARBOR-LAPTOP', 'Laptop', 'harbor', 'coordination', 'ops', 'remote', 'left', 'server', '', true, 3],
    ['id-harbor-gift', 'HARBOR-BERTH-GIFT-CARDS', 'Gift Cards', 'harbor', 'docks', 'docks', 'member', null, 'flag', 'harbor-berth-gift-cards', false, 1],
    ['id-harbor-boat', 'HARBOR-BOAT-REPAIRS', 'Boat Repairs', 'harbor', 'docks', 'docks', 'member', null, 'ticket', 'harbor-boat-repairs', false, 2],
    ['id-harbor-load', 'HARBOR-PIER-LOADER', 'Pier Loader', 'harbor', 'cargo', 'cargo', 'member', null, 'pull', 'harbor-pier-loader', false, 1],
    ['id-harbor-check', 'HARBOR-PIER-WEIGHER', 'Pier Weigher', 'harbor', 'cargo', 'cargo', 'member', null, 'eye', 'harbor-pier-weigher', false, 2],
    ['id-harbor-tug', 'HARBOR-TUGBOAT', 'Tugboat', 'harbor', 'cargo', 'cargo', 'member', null, 'flask', 'harbor-tugboat', false, 3],
    ['id-harbor-sail', 'HARBOR-SAILING-PLANNER', 'Sailing Planner', 'harbor', 'cargo', 'cargo', 'member', null, 'rocket', 'harbor-sailing-planner', false, 4],
    ['id-harbor-pass', 'HARBOR-PASSENGER-MESSAGES', 'Passenger Messages', 'harbor', 'cargo', 'cargo', 'member', null, 'translate', 'harbor-passenger-messages', false, 5],
    ['id-harbor-crew', 'HARBOR-CREW-ROSTERS', 'Crew Rosters', 'harbor', 'crew', 'crew', 'member', null, 'inbox', 'harbor-crew-rosters', false, 1],
    ['id-harbor-train', 'HARBOR-CREW-TRAINING', 'Crew Training', 'harbor', 'crew', 'crew', 'member', null, 'calendar', 'harbor-crew-training', false, 2],
    ['id-harbor-light', 'HARBOR-LIGHT-WATCHER', 'Light Watcher', 'harbor', 'lights', 'lights', 'member', null, 'pen', 'harbor-light-watcher', false, 1],
    ['id-harbor-storm', 'HARBOR-STORM-WATCHER', 'Storm Watcher', 'harbor', 'lights', 'lights', 'member', null, 'hash', 'harbor-storm-watcher', false, 2],
    ['id-harbor-tide', 'HARBOR-TIDE-WATCHER', 'Tide Watcher', 'harbor', 'lights', 'lights', 'member', null, 'doc', 'harbor-tide-watcher', false, 3],
    ['id-harbor-fog', 'HARBOR-FOG-WATCHER', 'Fog Watcher', 'harbor', 'lights', 'lights', 'member', null, 'phone', 'harbor-fog-watcher', false, 4],
    ['id-harbor-signal', 'HARBOR-SIGNAL-WATCHER', 'Signal Watcher', 'harbor', 'lights', 'lights', 'member', null, 'server', 'harbor-signal-watcher', false, 5],
    ['id-meadow-mgr', 'MEADOW-LEAD', 'Manager', 'meadow', 'coordination', 'hub', 'manager', 'center', 'compass', 'meadow-lead', false, 1],
    ['id-meadow-helper', 'MEADOW-HELPER', 'Ops', 'meadow', 'coordination', 'ops', 'ops', 'right', 'wrench', 'meadow-helper', false, 2],
    ['id-meadow-lan', 'MEADOW-LANTERN', 'Lantern', 'meadow', 'seeds', 'seeds', 'member', null, 'map', 'meadow-lantern', false, 1],
    ['id-meadow-ott', 'MEADOW-OTTER', 'Otter', 'meadow', 'seeds', 'seeds', 'member', null, 'users', 'meadow-otter', false, 2],
    ['id-meadow-jun', 'MEADOW-JUNIPER', 'Juniper', 'meadow', 'seeds', 'seeds', 'member', null, 'phone', 'meadow-juniper', false, 3],
    ['id-meadow-kes', 'MEADOW-KESTREL', 'Kestrel', 'meadow', 'seeds', 'seeds', 'member', null, 'pen', 'meadow-kestrel', false, 4],
    ['id-meadow-paths', 'MEADOW-PATHS', 'Paths', 'meadow', 'paths', 'paths', 'member', null, 'globe', 'meadow-paths', false, 5],
    ['id-meadow-spa', 'MEADOW-SPARROW', 'Sparrow', 'meadow', 'paths', 'paths', 'member', null, 'rocket', 'old-sparrow', false, 6],
    ['id-meadow-pre', 'MEADOW-APPLE-PRESS', 'Apple Press', 'meadow', 'harvest_press', 'harvest_press', 'member', null, 'flask', 'meadow-press', false, 1],
    ['id-meadow-har', 'MEADOW-OLD-HARVEST', 'Old Harvest', 'meadow', 'harvest_press', 'harvest_press', 'member', null, 'rocket', 'meadow-harvest', false, 2]
  ]
  const bots = defs.map(b => b[0])
  const meta: any = {}, places: any = {}, icons: any = {}, home: any = {}, chats: any = {}
  for (const [id, name, display, project, group, place, role, side, icon, folder, remote, order] of defs) {
    meta[id] = { id, name, display, project, group, place, role, side, icon, folder, remote, order }
    places[id] = place; icons[id] = icon
    if (!remote) { home[id] = 'tok-home-' + id; chats[id] = [['tok-home-' + id, 'Home', true, now - 0.5 * H]] }
  }
  let fi = 0
  const f = (a: string, b: string, kind: number, hrs: number, title: string) =>
    ({ id: 'f' + (++fi), a, b, kind, time: now - hrs * H, title, waiting: false, inferred: false, answered: 0 })
  const flows = [
    f('id-lead', 'id-helper', 2, 0.5, 'Bot Control 0.10.1 review'),
    f('ME', 'id-helper', 4, 0.4, 'Fix all quality findings'),
    f('id-helper', 'id-harbor-mgr', 2, 1.0, 'Handover Harbor plugin status'),
    f('id-lead', 'id-harbor-mgr', 2, 1.5, 'Shared weekly sync'),
    f('id-lead', 'id-meadow-mgr', 2, 1.2, 'Meadow milestone update'),
    f('id-helper', 'id-meadow-mgr', 2, 0.8, 'Meadow Bot Control tab check'),
    f('id-harbor-mgr', 'id-harbor-helper', 2, 2.0, 'Check Laptop sync'),
    f('id-harbor-mgr', 'id-harbor-gift', 2, 1.1, 'Gift Cards PR #101'),
    f('id-harbor-gift', 'id-harbor-check', 2, 0.9, 'Review PR #101'),
    f('id-meadow-mgr', 'id-meadow-helper', 2, 1.4, 'Count the jars'),
    f('id-meadow-mgr', 'id-meadow-jun', 2, 0.6, 'Juniper seed labels'),
    f('id-meadow-jun', 'id-meadow-pre', 2, 0.5, 'Test basket colours')
  ].sort((a, b) => b.time - a.time)
  const x = (o: any) => ({ links: [], events: [], ...o })
  const items = [
    ['id-helper', 101, 'in_progress', 'Bot Control fixes', '', 'tok-101', x({ uid: 'u101', createdAt: now - 2 * H, links: [{ id: 'w-ops-1', startedAt: now - 0.5 * H, state: 'working' }] })],
    ['id-harbor-gift', 412, 'needs_you', 'Approve PR #101', 'Merge?\n- Yes\n- No', 'tok-412', x({ uid: 'u412', createdAt: now - 1.5 * H, options: [{ prompt: 'Merge?', options: ['Yes', 'No'], recommended: 0 }] })],
    ['id-harbor-boat', 415, 'in_progress', 'Fix dispatch timeout', '', 'tok-415', x({ uid: 'u415', createdAt: now - 3 * H, links: [{ id: 'w-dev-1', startedAt: now - 0.8 * H, state: 'working' }] })],
    ['id-meadow-ott', 501, 'needs_you', 'Approve watering time', 'Duration?\n- 45s\n- 60s', 'tok-501', x({ uid: 'u501', createdAt: now - H, options: [{ prompt: 'Duration?', options: ['45s', '60s'], recommended: 0 }] })],
    ['id-meadow-jun', 402, 'in_progress', 'Juniper seed labels', '', 'tok-402', x({ uid: 'u402', createdAt: now - 4 * H, links: [{ id: 'w-jun-1', startedAt: now - H, state: 'working' }, { id: 'w-jun-2', startedAt: now - 0.4 * H, state: 'working' }] })]
  ]
  const workers = [
    ['id-helper', 101, 'Bot Control fixes', 'In progress', now - 0.5 * H, '', null, '', 'w-ops-1'],
    ['id-harbor-boat', 415, 'Fix timeout', 'In progress', now - 0.8 * H, '', null, '', 'w-dev-1'],
    ['id-meadow-jun', 402, 'Paint the fence', 'In progress', now - H, '', null, '', 'w-jun-1'],
    ['id-meadow-jun', 402, 'Label colours', 'In progress', now - 0.4 * H, '', null, '', 'w-jun-2']
  ]
  return {
    schema: 2, layout: PICTURED, at: now, bots, meta, places, icons, flows, relations: [], items, workers,
    unlinked: [], home, chats, busy: ['id-helper', 'id-meadow-mgr'], panes: [],
    remoteBots: { 'id-harbor-lap': { where: 'Laptop', lastSeen: now - 4 * 24 * H } }, warnings: [], asks: []
  }
}

function makeUsage(now = Date.now()) {
  const H = 3600000, DAY = 24 * H
  const z4 = () => [0, 0, 0, 0]
  const mkH = (vals: Record<number, number>) => Array.from({ length: 24 }, (_, i) => vals[i] ? [vals[i] * 0.1, vals[i] * 0.2, vals[i] * 2, vals[i] * 0.7] : z4())
  const mkD = (vals: Record<number, number>) => Array.from({ length: 7 }, (_, i) => vals[i] ? [vals[i] * 0.1, vals[i] * 0.2, vals[i] * 2, vals[i] * 0.7] : z4())
  const mkAg = (bot: string | null, c: number, g: number) => ({
    bot,
    today: [Math.round((c + g) * 0.1), Math.round((c + g) * 0.2), Math.round((c + g) * 2), Math.round((c + g) * 0.7)],
    week: [Math.round((c + g) * 0.3), Math.round((c + g) * 0.6), Math.round((c + g) * 5), Math.round((c + g) * 2.1)],
    chat: Math.round((c + g) * 0.3), worker: Math.round((c + g) * 0.7),
    models: {
      'claude-opus-5-5': { today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1] },
      'gemini-4-neon': { today: [g * 0.1, g * 0.2, g * 2, g * 0.7], week: [g * 0.3, g * 0.6, g * 5, g * 2.1] }
    }
  })
  return {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / H) * H - 23 * H, from7d: now - 7 * DAY,
    today: now - DAY, day0: now - 7 * DAY, hourNow: 23, plans: { claude: 'Max' },
    models: [
      { id: 'claude-opus-5-5', provider: 'claude', hours: mkH({ 18: 1200000, 23: 1100000 }), days: mkD({ 6: 5400000 }) },
      { id: 'gemini-4-neon', provider: 'antigravity', hours: mkH({ 18: 500000, 23: 600000 }), days: mkD({ 6: 2500000 }) }
    ],
    agents: [
      mkAg('id-meadow-mgr', 1200000, 600000),
      mkAg('id-harbor-gift', 900000, 300000),
      mkAg('id-helper', 500000, 200000),
      mkAg(null, 4500000, 1500000)
    ],
    credit: { used: 3.5, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), calls: 100, dbs: 2, at: now },
    totals: { today: [820000, 1640000, 16400000, 5740000], week: [2500000, 5000000, 48000000, 17500000] },
    limits: [{ provider: 'claude', window: 'weekly', minutes: null, used: 3, left: 97, resetsAt: now + 5 * H, at: now - 60000, stale: false }],
    sources: { files: 100, claude: 60, codex: 0, antigravity: 40, sessions: 80, mapped: 70, unmapped: 10 }, via: 'local'
  }
}

const CANVAS_HOOK = `(() => {
  const ob = CanvasRenderingContext2D.prototype.beginPath, om = CanvasRenderingContext2D.prototype.moveTo,
        ol = CanvasRenderingContext2D.prototype.lineTo, oc = CanvasRenderingContext2D.prototype.closePath, os = CanvasRenderingContext2D.prototype.stroke;
  let pts = null;
  CanvasRenderingContext2D.prototype.beginPath = function() { pts = []; return ob.apply(this, arguments); };
  CanvasRenderingContext2D.prototype.moveTo = function(x, y) { if (pts) pts.push([x, y]); return om.apply(this, arguments); };
  CanvasRenderingContext2D.prototype.lineTo = function(x, y) { if (pts) pts.push([x, y]); return ol.apply(this, arguments); };
  CanvasRenderingContext2D.prototype.closePath = function() { if (pts && pts.length >= 150) this.canvas.__lastRingPts = pts.slice(); return oc.apply(this, arguments); };
  CanvasRenderingContext2D.prototype.stroke = function() { if (pts && pts.length >= 150) this.canvas.__lastRingPts = pts.slice(); pts = null; return os.apply(this, arguments); };
})();`

function makePreload({ snap, usage, theme = 'dark', delaySnapshotMs = 0 }: any) {
  return CANVAS_HOOK + `
    window.__botControlTest = true;
    window.__errors = [];
    window.addEventListener('error', e => window.__errors.push(String(e.message || e)));
    window.addEventListener('unhandledrejection', e => window.__errors.push(String(e.reason || e)));
    window.__snap = ${JSON.stringify(snap)};
    window.__usage = ${JSON.stringify(usage)};
    window.__reqs = [];
    window.orca = {
      on() {},
      storage: { async get(k) { return k === 'uiState' ? { v: 2, at: 0, project: 'harbor' } : null; }, async set() {} },
      plugin: {
        on(n, f) { if (n === 'live') window.__live = f; },
        async request(n, a) {
          window.__reqs.push([n, a]);
          if (n === 'art') return ${JSON.stringify(ART)};
          if (n === 'snapshot') {
            if (${delaySnapshotMs} > 0) await new Promise(r => setTimeout(r, ${delaySnapshotMs}));
            return { ...JSON.parse(JSON.stringify(window.__snap)), source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.1' };
          }
          if (n === 'status') return { source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.1' };
          if (n === 'messages') return { changed: false };
          if (n === 'usage') return JSON.parse(JSON.stringify(window.__usage));
          return { ok: true, where: 'here', copied: true };
        }
      },
      shell: { async openExternal(u) { window.__reqs.push(['url', u]); return { opened: true }; } }
    };
    (function() {
      const cls = ${JSON.stringify(theme)};
      if (document.documentElement) document.documentElement.classList.add(cls);
      else document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add(cls), { once: true });
    })();
  `
}

let cachedSuite: Promise<any> | null = null
async function runAll() {
  if (cachedSuite) return cachedSuite
  cachedSuite = (async () => {
    const { baseUrl, send, on, evalJs, close } = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-hover-header-', windowSize: '1600,1200' })
    try {
      await send('DOM.enable')
      let preloadId: string | null = null
      const setPreload = async (source: string) => {
        if (preloadId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preloadId }) } catch {} }
        preloadId = (await send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier
      }
      const setViewport = async (width: number, height: number, dark = true) => {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
      }
      const navigate = async () => {
        let off = () => {}
        const loaded = new Promise<void>(res => { off = on('Page.loadEventFired', () => { off(); res() }) })
        try { await send('Page.navigate', { url: `${baseUrl}/panel.html` }); await withTimeout(loaded, 15000, 'navigate') } finally { off() }
      }
      const waitReady = async () => {
        const t0 = Date.now()
        while (Date.now() - t0 < 12000) {
          if (await evalJs(`!!(document.querySelector('.bl-home') || document.querySelector('#map .node.me') && !botControlMap.state.moving)`)) return
          await sleep(60)
        }
        throw new Error('waitReady timeout')
      }
      const boot = async (w: number, h: number, opts: any = {}) => {
        const snap = opts.snap || makeFixture()
        const usage = opts.usage || makeUsage(snap.at)
        await setViewport(w, h, opts.theme !== 'light')
        await send('Emulation.setScrollbarsHidden', { hidden: opts.scrollbars !== true })
        await setPreload(makePreload({ snap, usage, theme: opts.theme || 'dark', delaySnapshotMs: opts.delaySnapshotMs || 0 }))
        await navigate()
        if (!opts.skipWaitReady) { await waitReady(); await sleep(180) }
      }
      const mouseMove = (x: number, y: number) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0, pointerType: 'mouse' })
      const clickAt = async (x: number, y: number) => {
        await mouseMove(x, y)
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'mouse' })
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse' })
      }
      const keyPress = async (key: string, code: string, modifiers = 0) => {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers })
      }

      const results: any = {}

      // ---- 1. Real mouse hover stability (Harbor front, Shared HELPER, Meadow front) ----
      await boot(1200, 1200)
      await evalJs(`(() => {
        const log = window.__pkLog = [];
        let hooked = false;
        const hook = pk => {
          if (!pk || hooked) return; hooked = true;
          const rec = () => log.push({ ev: pk.hidden ? 'hidden' : 'shown', bot: pk.dataset.bot || null });
          rec();
          new MutationObserver(rec).observe(pk, { attributes: true, attributeFilter: ['hidden', 'data-bot'] });
        };
        const p0 = document.getElementById('peek'); if (p0) hook(p0);
        new MutationObserver(() => { const p = document.getElementById('peek'); if (p) hook(p); }).observe(document.body, { childList: true, subtree: true });
      })()`)
      const testHoverCard = async (botId: string) => {
        await mouseMove(10, 10); await sleep(450)
        const c = await evalJs(`(() => { const r = document.querySelector('.node[data-bot=${JSON.stringify(botId)}]')?.getBoundingClientRect(); return r ? { x: r.left + r.width/2, y: r.top + r.height/2 } : null })()`)
        await evalJs(`window.__pkLog.length = 0`)
        await mouseMove(c.x, c.y)
        await sleep(1600)
        const staticLog = await evalJs(`window.__pkLog.slice()`)
        // micro-move inside card
        for (let i = 0; i < 6; i++) { await mouseMove(c.x + (i % 2 ? 4 : -4), c.y + (i % 2 ? -2 : 2)); await sleep(120) }
        const afterMicroOpen = await evalJs(`!document.getElementById('peek')?.hidden`)
        // move onto peek button and click Details
        const btn = await evalJs(`(() => { const b = document.querySelector('#peek .pk-det'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
        let stayedOnPeek = false, clickedDetail = false
        if (btn) {
          await mouseMove(btn.x, btn.y)
          await sleep(700)
          stayedOnPeek = await evalJs(`!document.getElementById('peek')?.hidden`)
          await clickAt(btn.x, btn.y)
          await sleep(250)
          clickedDetail = await evalJs(`!document.getElementById('detail').classList.contains('empty')`)
          await evalJs(`document.querySelector('#detail .x')?.click(); document.activeElement?.blur?.()`)
          await sleep(350); await waitReady()
        }
        await sleep(100); await waitReady()
        // re-hover then leave -> closes exactly once
        await mouseMove(10, 10); await sleep(450)
        const c2 = await evalJs(`(() => { const r = document.querySelector('.node[data-bot=${JSON.stringify(botId)}]')?.getBoundingClientRect(); return r ? { x: r.left + r.width/2, y: r.top + r.height/2 } : null })()`) || c
        await evalJs(`window.__pkLog.length = 0`)
        await mouseMove(c2.x, c2.y); await sleep(450)
        await mouseMove(10, 10); await sleep(500)
        const leaveLog = await evalJs(`window.__pkLog.slice()`)
        // a live update leaves it open, a turn of the map closes it at once
        await evalJs(`window.__pkLog.length = 0`)
        await mouseMove(c2.x, c2.y); await sleep(450)
        await evalJs(`window.__live && window.__live({ flows: [{ id: 'live-t-' + Date.now(), a: ${JSON.stringify(botId)}, b: 'id-helper', kind: 2, time: Date.now(), title: 'ping', waiting: false, inferred: false, answered: 0 }, ...window.__snap.flows] })`)
        await sleep(600)
        const openAfterLive = await evalJs(`!document.getElementById('peek')?.hidden`)
        await evalJs(`window.botControlMap.step(1, 0)`)
        await sleep(150)
        const openAfterTurn = await evalJs(`!document.getElementById('peek')?.hidden`)
        await evalJs(`window.botControlMap.whole()`)
        await atRest(evalJs)
        return {
          staticShown: staticLog.filter((x: any) => x.ev === 'shown').length,
          staticHidden: staticLog.filter((x: any) => x.ev === 'hidden').length,
          afterMicroOpen, stayedOnPeek, clickedDetail,
          leaveShown: leaveLog.filter((x: any) => x.ev === 'shown').length,
          leaveHidden: leaveLog.filter((x: any) => x.ev === 'hidden').length,
          openAfterLive, openAfterTurn
        }
      }
      const hoverHarbor = await testHoverCard('id-harbor-gift')
      // Rapid sweep across multiple cards (~60ms each) settles cleanly on the final card
      await mouseMove(10, 10); await sleep(450)
      await evalJs(`window.__pkLog.length = 0`)
      const sweepPts = await evalJs(`(() => {
        const ids = ['id-harbor-gift', 'id-harbor-boat', 'id-harbor-mgr', 'id-harbor-helper', 'id-harbor-lap'];
        return ids.map(id => {
          const r = document.querySelector('#map .node[data-bot="' + id + '"]')?.getBoundingClientRect();
          return r && r.width > 0 ? { id, x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        }).filter(Boolean);
      })()`)
      for (const p of sweepPts) { await mouseMove(p.x, p.y); await sleep(60) }
      await sleep(550)
      const rapidSweep = await evalJs(`(() => {
        const pk = document.getElementById('peek');
        return { open: !!pk && !pk.hidden, bot: pk?.dataset.bot || null, shown: window.__pkLog.filter(x => x.ev === 'shown').length, hidden: window.__pkLog.filter(x => x.ev === 'hidden').length };
      })()`)
      rapidSweep.expectedBot = sweepPts.at(-1)?.id || null
      // Wide check while hovering the bot with the longest name
      await mouseMove(10, 10); await sleep(450)
      const longPt = await evalJs(`(() => { const r = document.querySelector('#map .node[data-bot="id-harbor-pass"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`)
      await mouseMove(longPt.x, longPt.y); await sleep(500)
      const b5Wide = await evalJs(`(() => {
        const pk = document.getElementById('peek');
        if (!pk || pk.hidden) return { hidden: true };
        const st = pk.querySelector('.pk-st'), fn = pk.querySelector('.pk-fn'), val = pk.querySelector('.pk-val');
        const pkr = pk.getBoundingClientRect(), vr = val?.getBoundingClientRect();
        return {
          hidden: false, text: st?.textContent || '', fnText: fn?.textContent || '',
          stOverflow: st ? +(st.scrollWidth - st.clientWidth).toFixed(1) : 999,
          fnOverflow: fn ? +(fn.scrollWidth - fn.clientWidth).toFixed(1) : 0,
          fnEllipsis: fn ? getComputedStyle(fn).textOverflow : '',
          stateVisible: !!(vr && vr.width > 0 && vr.right <= pkr.right - 2),
          peekRightOverflow: +(pkr.right - innerWidth).toFixed(1)
        };
      })()`)
      const hoverShared = await testHoverCard('id-helper')
      await mouseMove(10, 10); await sleep(450)
      await evalJs(`document.getElementById('ptab-meadow').click()`)
      await sleep(600)
      const hoverMeadow = await testHoverCard('id-meadow-jun')
      results.a1 = { hoverHarbor, hoverShared, hoverMeadow, rapidSweep }
      results.b5 = { wide: b5Wide }

      // ---- 2. the project tabs' logos ----
      const readLogos = () => evalJs(`(() => {
        const r = s => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
        const bar = r('.proj-bar'), hTab = r('#ptab-harbor'), mTab = r('#ptab-meadow');
        const tSvg = r('#ptab-harbor .logo-tint'), lImg = r('#ptab-meadow .logo-img'), lBadge = r('#ptab-meadow .logo-badge');
        const csBadge = getComputedStyle(document.querySelector('#ptab-meadow .logo-badge'));
        return {
          overflowX: Math.max(0, document.documentElement.scrollWidth - innerWidth),
          tabsOverflow: innerWidth > 400 ? mTab.r > bar.r + 1 : hTab.l < bar.l - 1 || hTab.r > bar.r + 1, // at 340 the row of three tabs scrolls: the shown one is whole
          barH: +bar.h.toFixed(1),
          badgeBg: csBadge.backgroundColor,
          harborLetterH: +(tSvg.h * ${HARBOR_LETTER_RATIO}).toFixed(2),
          meadowLetterH: +(lImg.h * ${MEADOW_LETTER_RATIO}).toFixed(2),
          harborBaseY: +(tSvg.t + tSvg.h * ${HARBOR_BASE_RATIO}).toFixed(2),
          meadowBaseY: +(lImg.t + lImg.h * ${MEADOW_BASE_RATIO}).toFixed(2)
        };
      })()`)
      results.a3 = {}
      for (const w of [340, 480, 1200, 1600]) { await boot(w, 900); results.a3[w] = await readLogos() }

      // ---- 3. Tab stays on the shown side, LEAD's subtitle, the Shared tag, a line's tooltip and press, Usage ----
      await boot(1200, 900)
      // Tab never reaches a card of the side not shown; Shift+Arrow keeps the keyboard on the map.
      const onSide = (pid: string) => evalJs(`(() => { const b = document.activeElement?.closest?.('.node[data-bot]')?.dataset.bot; return b ? projectOfBot(b) === '${pid}' : false })()`)
      let onMeadow = false, onHarbor = 0
      for (let i = 0; i < 45; i++) { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await sleep(12); if (await onSide('meadow')) onMeadow = true; if (await onSide('harbor')) onHarbor++ }
      await evalJs(`document.getElementById('map').focus()`); await keyPress('ArrowRight', 'ArrowRight', 8); await waitReady()
      results.b1_1 = { onMeadow, onHarbor, after: await evalJs(`({ project: ui.project, focus: !!document.activeElement?.closest('#map') })`) }

      // LEAD detail subtitle & hover subtitle
      await evalJs(`document.querySelector('#map .node[data-bot="id-lead"] .face').click()`)
      await sleep(300)
      results.b1_3 = await evalJs(`({ detailSub: document.querySelector('#detail .d-sub')?.textContent || '' })`)
      await evalJs(`document.querySelector('#detail .x')?.click()`); await sleep(300)

      // Shared label on LEAD & HELPER
      results.b1_6 = await evalJs(`(() => {
        const a = document.querySelector('#map .node[data-bot="id-lead"] .shared-tag');
        const o = document.querySelector('#map .node[data-bot="id-helper"] .shared-tag');
        return { adminTag: a && !a.hidden ? a.textContent.trim() : null, opsTag: o && !o.hidden ? o.textContent.trim() : null };
      })()`)

      // a line says who on hover and opens their messages on a press.
      await evalJs(`document.activeElement?.blur()`); await waitReady()
      const hitPt = await evalJs(`(() => { const m = map.getBoundingClientRect(), l = botControlMap.state.lines.find(l => l.key === 'id-lead|id-helper' || l.key === 'ME|id-helper'); if (!l?.ends) return null
        for (const u of [.5, .3, .7, .15, .85]) { const [p, q] = l.ends, x = m.left + p[0] + (q[0] - p[0]) * u, y = m.top + p[1] + (q[1] - p[1]) * u; if (document.elementFromPoint(x, y) === map) return { x, y } } return null })()`)
      let lineTip = '', linePair = false
      if (hitPt) {
        await mouseMove(hitPt.x + 1, hitPt.y); await mouseMove(hitPt.x, hitPt.y); await sleep(300)
        lineTip = await evalJs(`(() => { const el = document.getElementById('edge-tip'); return el && !el.hidden ? el.textContent : ''; })()`)
        await clickAt(hitPt.x, hitPt.y); await sleep(250)
        linePair = await evalJs(`!!document.querySelector('#detail .pair-bar')`)
        await evalJs(`document.querySelector('#detail .x')?.click()`); await sleep(200)
      }
      results.b1_7 = { hitFound: !!hitPt, lineTip, linePair }

      // Usage By bot tooltip, bot bar scale, Other has NO bar and shows "N% of total"
      results.b1_10 = await evalJs(`document.querySelector('#usage .u-by .u-h4')?.title || ''`)
      results.b2_3 = await evalJs(`(() => {
        const rows = [...document.querySelectorAll('#usage .u-ag')].map(el => ({
          name: el.querySelector('.who span')?.textContent || '',
          other: el.classList.contains('other'),
          hasBar: !!el.querySelector('.u-bar'),
          barStyleW: el.querySelector('.u-bar')?.style.width || '',
          otherShare: el.querySelector('.u-other-share')?.textContent?.trim() || '',
          otherSub: el.querySelector('.u-other-sub')?.textContent?.trim() || '',
          valText: el.querySelector('.v')?.textContent?.trim() || '',
          borderTopW: parseFloat(getComputedStyle(el).borderTopWidth || '0')
        }));
        return rows;
      })()`)

      // ---- 4. Narrow 340px ----
      const snap340 = makeFixture()
      snap340.busy = ['id-helper', 'id-harbor-mgr', 'id-meadow-mgr']
      await boot(340, 900, { snap: snap340 })
      results.b2_2 = await evalJs(`(() => {
        const sr = document.getElementById('selfrun');
        const srDot = sr?.querySelector('.dot');
        const srCs = sr ? getComputedStyle(sr) : null;
        const dotDisp = srDot ? getComputedStyle(srDot).display : 'none';
        return {
          selfVisible: !!sr && !sr.hidden,
          selfDotDisplay: dotDisp,
          selfBorderLeftW: srCs ? parseFloat(srCs.borderLeftWidth || '0') : 0
        };
      })()`)
      await mouseMove(2, 2); await sleep(400)
      // The map and its hover controls start at 640. Keep testing the header itself at 340 above.
      await boot(640, 900, { snap: snap340 })
      const long340 = await evalJs(`(() => { const r = document.querySelector('#map .node[data-bot="id-harbor-pass"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`)
      if (long340) {
        await mouseMove(long340.x, long340.y); await sleep(500)
        results.b5.narrow340 = await evalJs(`(() => {
          const pk = document.getElementById('peek');
          if (!pk || pk.hidden) return { hidden: true };
          const st = pk.querySelector('.pk-st'), fn = pk.querySelector('.pk-fn'), val = pk.querySelector('.pk-val');
          const pkr = pk.getBoundingClientRect(), vr = val?.getBoundingClientRect();
          return {
            hidden: false, text: st?.textContent || '', fnText: fn?.textContent || '',
            stOverflow: st ? +(st.scrollWidth - st.clientWidth).toFixed(1) : 999,
            fnEllipsis: fn ? getComputedStyle(fn).textOverflow : '',
            stateVisible: !!(vr && vr.width > 0 && vr.right <= pkr.right - 2),
            peekRightOverflow: +(pkr.right - innerWidth).toFixed(1)
          };
        })()`)
      }

      // ---- 5. the first-load skeleton ----
      await boot(1100, 900, { delaySnapshotMs: 1200, skipWaitReady: true })
      await sleep(180)
      const skel = `(() => { const m = document.getElementById('map'), c = getComputedStyle(m, '::before'); return { on: m.classList.contains('loading'), blocks: c.backgroundImage.split('linear-gradient').length - 1, h: parseFloat(c.height), shimmer: getComputedStyle(m, '::after').animationName } })()`
      results.skel = { first: await evalJs(skel) }; await waitReady(); results.skel.then = (await evalJs(skel)).on

      return results
    } finally {
      await close()
    }
  })()
  return cachedSuite
}

test('0.10.1: hover card (#peek) stays open stably on Harbor, shared and Meadow cards, handles rapid multi-card sweep, allows clicking buttons, closes once on leave and immediately on turn', skip, async () => {
  const { a1 } = await runAll()
  for (const label of ['hoverHarbor', 'hoverShared', 'hoverMeadow'] as const) {
    const v = a1[label]
    assert.equal(v.staticShown, 1, `${label}: static hover opens exactly once (got ${v.staticShown})`)
    assert.equal(v.staticHidden, 0, `${label}: static hover never flickers closed (got ${v.staticHidden})`)
    assert.equal(v.afterMicroOpen, true, `${label}: micro-move keeps #peek open`)
    assert.equal(v.stayedOnPeek, true, `${label}: moving onto #peek keeps it open`)
    assert.equal(v.clickedDetail, true, `${label}: clicking #peek Details button works`)
    assert.equal(v.leaveShown, 1, `${label}: leave cycle opens once`)
    assert.equal(v.leaveHidden, 1, `${label}: leave cycle closes once`)
    assert.equal(v.openAfterLive, true, `${label}: live update keeps #peek open`)
    assert.equal(v.openAfterTurn, false, `${label}: a turn of the map hides #peek immediately`)
  }
  assert.equal(a1.rapidSweep.open, true, `rapidSweep: #peek opens on last card`)
  assert.equal(a1.rapidSweep.bot, a1.rapidSweep.expectedBot, `rapidSweep: #peek shows final card (${a1.rapidSweep.expectedBot}, got ${a1.rapidSweep.bot})`)
  assert.equal(a1.rapidSweep.shown, 1, `rapidSweep: opens cleanly once on final card (shown=${a1.rapidSweep.shown})`)
  assert.equal(a1.rapidSweep.hidden, 0, `rapidSweep: no flicker close (hidden=${a1.rapidSweep.hidden})`)
})

test('0.10.1: Meadow logo keeps #050505 black badge, matches Harbor letter height within 1px and baseline alignment, fits 340px without overflow', skip, async () => {
  const { a3 } = await runAll()
  for (const [w, v] of Object.entries(a3) as [string, any][]) {
    assert.equal(v.badgeBg, 'rgb(5, 5, 5)', `w=${w}: solid black badge`)
    assert.ok(Math.abs(v.meadowLetterH - v.harborLetterH) <= 1.0, `w=${w}: Meadow letterH ${v.meadowLetterH}px vs Harbor ${v.harborLetterH}px`)
    assert.ok(Math.abs(v.meadowBaseY - v.harborBaseY) <= 1.0, `w=${w}: Meadow baseline ${v.meadowBaseY} vs Harbor ${v.harborBaseY}`)
    assert.equal(v.overflowX, 0, `w=${w}: no horizontal page overflow`)
    assert.equal(v.tabsOverflow, false, `w=${w}: project tabs fit inside bar`)
  }
})

test('0.10.1: Tab reaches the cards of the shown side only; Shift+Arrow goes over with the keyboard still on the map', skip, async () => {
  const { b1_1 } = await runAll()
  assert.equal(b1_1.onMeadow, false, 'Tab never reaches a card of Meadow while Harbor shows')
  assert.ok(b1_1.onHarbor >= 3, 'Tab goes through the shown cards')
  assert.deepEqual(b1_1.after, { project: 'meadow', focus: true })
})

test('0.10.1: LEAD detail panel subtitle shows "Shared · Admin"', skip, async () => {
  const { b1_3 } = await runAll()
  assert.ok(b1_3.detailSub.includes('Shared · Admin'), `expected Shared · Admin, got: ${b1_3.detailSub}`)
  assert.ok(!b1_3.detailSub.includes('Shared · Ops'), `must not say Shared · Ops: ${b1_3.detailSub}`)
})

test('0.10.1: LEAD and HELPER cards display "Shared" label', skip, async () => {
  const { b1_6 } = await runAll()
  assert.equal(b1_6.adminTag, 'Shared')
  assert.equal(b1_6.opsTag, 'Shared')
})

test('0.10.1: a line between shared cards has a tooltip, and a press opens their messages', skip, async () => {
  const { b1_7 } = await runAll()
  assert.equal(b1_7.hitFound, true)
  assert.ok(b1_7.lineTip.length > 0, 'hovering the line shows #edge-tip')
  assert.equal(b1_7.linePair, true, 'a press opens the pair filtered in Activity')
})

test('0.10.1: Usage By bot tooltip uses "Other (not a bot)" for schema 2 snapshots', skip, async () => {
  const { b1_10 } = await runAll()
  assert.ok(b1_10.includes('Other (not a bot)'), `expected "Other (not a bot)" in tooltip: ${b1_10}`)
  assert.ok(!b1_10.includes('Not a Harbor bot'), `stale copy remains: ${b1_10}`)
})

test('0.10.1: before the first data the map shows the places of Sam, a manager and bots, then the real ones', skip, async () => {
  const { first, then } = (await runAll()).skel
  assert.ok(first.on && first.blocks === 5 && first.h > 200 && first.shimmer === 'shimmer', JSON.stringify(first))
  assert.equal(then, false, 'gone once the map is there')
})

test('0.10.1: header at <=420px does not display two adjacent green dots', skip, async () => {
  const { b2_2 } = await runAll()
  assert.equal(b2_2.selfVisible, true)
  assert.equal(b2_2.selfDotDisplay, 'none', 'selfrun dot hidden at <=420px to avoid double green dots')
  assert.ok(b2_2.selfBorderLeftW >= 1, 'hairline separator divides live dot and selfrun')
})

test('0.10.1: Usage By bot scales bot bars to max bot tokens and shows Other without a bar ("N% of total" + tokens only)', skip, async () => {
  const { b2_3 } = await runAll()
  const topBot = b2_3.find((r: any) => !r.other)
  const other = b2_3.find((r: any) => r.other)
  assert.ok(topBot && other)
  assert.equal(topBot.hasBar, true, 'bot rows keep bar')
  assert.equal(topBot.barStyleW, '100%', `top bot fills 100% of bot scale (got ${topBot.barStyleW})`)
  assert.ok(other.borderTopW >= 1, `Other row has top divider (got ${other.borderTopW}px)`)
  assert.equal(other.hasBar, false, 'Other row renders NO bar so its different denominator cannot be misread against bot bars')
  assert.match(other.otherShare, /^\d+% of total$/, `Other row shows "N% of total" (got ${JSON.stringify(other.otherShare)})`)
})

test('0.10.1 C-3: .proj-bar restores 0.10.0 height (42px wide, 36px at 480, 35px at 340) while preserving Meadow letter height and baseline', skip, async () => {
  const { a3 } = await runAll()
  assert.ok(Math.abs(a3[1200].barH - 42) <= 0.5, `w=1200 barH ${a3[1200].barH}px != 42px`)
  assert.ok(Math.abs(a3[1600].barH - 42) <= 0.5, `w=1600 barH ${a3[1600].barH}px != 42px`)
  assert.ok(Math.abs(a3[480].barH - 36) <= 0.5, `w=480 barH ${a3[480].barH}px != 36px`)
  assert.ok(Math.abs(a3[340].barH - 35) <= 0.5, `w=340 barH ${a3[340].barH}px != 35px`)
})

test('0.10.1: hover card (#peek) subtitle keeps bot state visible and never clips long names without ellipsis at wide and 640px', skip, async () => {
  const { b5 } = await runAll()
  for (const [label, v] of [['wide', b5.wide], ['640px', b5.narrow340]] as [string, any][]) {
    assert.ok(v && !v.hidden, `${label}: peek opened`)
    assert.ok(v.stOverflow <= 0.5, `${label}: .pk-st overflows by ${v.stOverflow}px (${v.text})`)
    assert.equal(v.stateVisible, true, `${label}: bot state is fully visible inside #peek`)
    assert.equal(v.fnEllipsis, 'ellipsis', `${label}: long name uses text-overflow: ellipsis`)
    assert.ok(v.peekRightOverflow <= 1, `${label}: #peek fits inside viewport (overflow ${v.peekRightOverflow}px)`)
  }
})

