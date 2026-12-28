// Icons (0.10.3): every Harbor bot wears the Harbor app icon, every Meadow bot the Meadow logo on black, and
// the Shared LEAD and HELPER the shared picture (dark and light, with and without decisions), in every place a bot
// icon shows (map card, hover card, detail head, Work, Usage). 0.10.2 had Meadow glyphs except Ops and
// Owner-tinted glyphs on LEAD/HELPER.
// Real headless Chrome over CDP against an in-process read-only HTTP server serving src/. Nothing
// touches Orca or ~/.config/bot-control.
import { ART, PICTURED } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { fileURLToPath } from 'node:url'
import { atRest, hasChrome, openChromeWithServer, sleep, withTimeout } from './chrome-helper.ts'

const skip = hasChrome ? {} : { skip: 'Chrome not installed' }
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))

const HARBOR_IDS = ['id-harbor-mgr', 'id-harbor-helper', 'id-harbor-lap', 'id-harbor-gift', 'id-harbor-boat', 'id-harbor-crew', 'id-harbor-light']
const MEADOW_IDS = ['id-meadow-mgr', 'id-meadow-helper', 'id-meadow-lan', 'id-meadow-ott', 'id-meadow-pre']

function makeFixture(now = Date.now(), decisions = true) {
  const H = 3600000
  const defs: any[] = [
    ['id-lead', 'LEAD', 'LEAD', 'shared', 'shared', 'shared', 'manager', 'left', 'shield', 'lead', false, 1],
    ['id-helper', 'HELPER', 'HELPER', 'shared', 'shared', 'shared', 'ops', 'right', 'wrench', 'ops', false, 2],
    ['id-harbor-mgr', 'HARBOR-LEAD', 'Manager', 'harbor', 'coordination', 'hub', 'manager', 'center', 'compass', 'harbor-skipper', false, 1],
    ['id-harbor-helper', 'HARBOR-HELPER', 'Ops', 'harbor', 'coordination', 'ops', 'ops', 'right', 'wrench', 'harbor-helper', false, 2],
    ['id-harbor-lap', 'HARBOR-LAPTOP', 'Laptop', 'harbor', 'coordination', 'ops', 'remote', 'left', 'server', '', true, 3],
    ['id-harbor-gift', 'HARBOR-BERTH-GIFT-CARDS', 'Gift Cards', 'harbor', 'docks', 'docks', 'member', null, 'flag', 'harbor-berth-gift-cards', false, 1],
    ['id-harbor-boat', 'HARBOR-BOAT-REPAIRS', 'Boat Repairs', 'harbor', 'docks', 'docks', 'member', null, 'ticket', 'harbor-boat-repairs', false, 2],
    ['id-harbor-crew', 'HARBOR-CREW-ROSTERS', 'Crew Rosters', 'harbor', 'crew', 'crew', 'member', null, 'inbox', 'harbor-crew-rosters', false, 1],
    ['id-harbor-light', 'HARBOR-LIGHT-WATCHER', 'Light Watcher', 'harbor', 'lights', 'lights', 'member', null, 'pen', 'harbor-light-watcher', false, 1],
    ['id-meadow-mgr', 'MEADOW-LEAD', 'Manager', 'meadow', 'coordination', 'hub', 'manager', 'center', 'compass', 'meadow-lead', false, 1],
    ['id-meadow-helper', 'MEADOW-HELPER', 'Ops', 'meadow', 'coordination', 'ops', 'ops', 'right', 'wrench', 'meadow-helper', false, 2],
    ['id-meadow-lan', 'MEADOW-LANTERN', 'Lantern', 'meadow', 'seeds', 'seeds', 'member', null, 'map', 'meadow-lantern', false, 1],
    ['id-meadow-ott', 'MEADOW-OTTER', 'Otter', 'meadow', 'seeds', 'seeds', 'member', null, 'users', 'meadow-otter', false, 2],
    ['id-meadow-pre', 'MEADOW-APPLE-PRESS', 'Apple Press', 'meadow', 'harvest_press', 'harvest_press', 'member', null, 'flask', 'meadow-press', false, 1]
  ]
  const bots = defs.map(b => b[0])
  const meta: any = {}, places: any = {}, icons: any = {}, home: any = {}, chats: any = {}
  for (const [id, name, display, project, group, place, role, side, icon, folder, remote, order] of defs) {
    meta[id] = { id, name, display, project, group, place, role, side, icon, folder, remote, order }
    places[id] = place; icons[id] = icon
    if (!remote) { home[id] = 'tok-home-' + id; chats[id] = [['tok-home-' + id, 'Home', true, now - 0.5 * H]] }
  }
  const flows = [
    { id: 'f1', a: 'id-lead', b: 'id-helper', kind: 2, time: now - 0.5 * H, title: 'Review', waiting: false, inferred: false, answered: 0 },
    { id: 'f2', a: 'id-harbor-mgr', b: 'id-harbor-helper', kind: 2, time: now - 2 * H, title: 'Check Laptop sync', waiting: false, inferred: false, answered: 0 },
    { id: 'f3', a: 'id-meadow-mgr', b: 'id-meadow-helper', kind: 2, time: now - 1.4 * H, title: 'Count the jars', waiting: false, inferred: false, answered: 0 }
  ]
  const x = (o: any) => ({ links: [], events: [], ...o })
  const items: any[] = [
    ['id-lead', 903, 'waiting', 'Weekly shared sync', '', 'tok-903', x({ uid: 'u903', waitAt: now - H, note: 'Waiting' })],
    ['id-helper', 904, 'waiting', 'Shared ops check', '', 'tok-904', x({ uid: 'u904', waitAt: now - H, note: 'Waiting' })],
    ['id-harbor-helper', 901, 'waiting', 'Check Laptop sync', '', 'tok-901', x({ uid: 'u901', waitAt: now - H, note: 'Waiting on Laptop' })],
    ['id-meadow-helper', 902, 'waiting', 'Count the jars', '', 'tok-902', x({ uid: 'u902', waitAt: now - H, note: 'Waiting on jars' })]
  ]
  if (decisions) items.push(['id-harbor-gift', 412, 'needs_you', 'Approve PR #101', 'Merge?\n- Yes\n- No', 'tok-412', x({ uid: 'u412', createdAt: now - 1.5 * H, options: [{ prompt: 'Merge?', options: ['Yes', 'No'], recommended: 0 }] })])
  return {
    schema: 2, layout: PICTURED, at: now, bots, meta, places, icons, flows, relations: [], items, workers: [],
    unlinked: [], home, chats, busy: [], panes: [],
    remoteBots: { 'id-harbor-lap': { where: 'Laptop', lastSeen: now - 4 * 24 * H } }, warnings: [], asks: []
  }
}

function makeUsage(now = Date.now()) {
  const H = 3600000, DAY = 24 * H
  const ag = (bot: string | null, c: number) => ({
    bot, today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1], chat: c * 0.3, worker: c * 0.7,
    models: { 'claude-opus-5-5': { today: [c * 0.1, c * 0.2, c * 2, c * 0.7], week: [c * 0.3, c * 0.6, c * 5, c * 2.1] } }
  })
  return {
    v: 1, at: now, rolling: true, from24h: now - DAY, hour0: Math.floor(now / H) * H - 23 * H, from7d: now - 7 * DAY,
    today: now - DAY, day0: now - 7 * DAY, hourNow: 23, plans: { claude: 'Max' },
    models: [{ id: 'claude-opus-5-5', provider: 'claude', hours: Array.from({ length: 24 }, (_, i) => i === 23 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]), days: Array.from({ length: 7 }, (_, i) => i === 6 ? [1e5, 2e5, 2e6, 7e5] : [0, 0, 0, 0]) }],
    agents: [ag('id-meadow-mgr', 1200000), ag('id-harbor-gift', 900000), ag('id-lead', 700000), ag('id-helper', 600000), ag('id-harbor-helper', 300000), ag('id-meadow-helper', 150000), ag(null, 4000000)],
    credit: { used: 3.5, limit: 50, start: Date.UTC(2026, 11, 1), resetsAt: Date.UTC(2027, 0, 1), calls: 100, dbs: 2, at: now },
    totals: { today: [820000, 1640000, 16400000, 5740000], week: [2500000, 5000000, 48000000, 17500000] },
    limits: [{ provider: 'claude', window: 'weekly', minutes: null, used: 3, left: 97, resetsAt: now + 5 * H, at: now - 60000, stale: false }],
    sources: { files: 100, claude: 100, codex: 0, antigravity: 0, sessions: 80, mapped: 70, unmapped: 10 }, via: 'local'
  }
}

function makePreload({ snap, usage, theme }: any) {
  return `
    window.__botControlTest = true; window.__errors = [];
    window.addEventListener('error', e => window.__errors.push(String(e.error?.stack || e.message || e)));
    window.__snap = ${JSON.stringify(snap)}; window.__usage = ${JSON.stringify(usage)};
    window.orca = {
      on() {}, storage: { async get(k) { return k === 'uiState' ? { v: 2, at: 0, project: 'harbor' } : null; }, async set() {} },
      plugin: {
        on(n, f) { if (n === 'live') window.__live = f; },
        async request(n) {
          const st = { source: { name: 'Den Desktop', origin: 'local' }, live: { mode: 'files', label: 'Live' }, lastError: '', version: '0.10.2' };
          if (n === 'snapshot') return { ...JSON.parse(JSON.stringify(window.__snap)), ...st };
          if (n === 'art') return ${JSON.stringify(ART)};
          if (n === 'status') return st;
          if (n === 'messages') return { changed: false };
          if (n === 'usage') return JSON.parse(JSON.stringify(window.__usage));
          return { ok: true };
        }
      },
      shell: { async openExternal() { return { opened: true }; } }
    };
    if (document.documentElement) document.documentElement.classList.add(${JSON.stringify(theme)});
    else document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add(${JSON.stringify(theme)}), { once: true });
  `
}

// What one bot's icon is, wherever it is: 'harbor' / 'meadow' / 'pair' (the picture, loaded) or 'glyph' with its path.
const PROBE = `window.__iconOf = el => {
  if (!el) return null;
  const cs = getComputedStyle(el);
  if (el.tagName === 'IMG') {
    const src = el.getAttribute('src') || '', art = el.dataset.art;
    return { kind: { 'icon-harbor': 'harbor', 'icon-meadow': 'meadow', shared: 'pair' }[art] || 'img:' + src,
      loaded: el.complete && el.naturalWidth > 0 && src.startsWith('blob:'), w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height };
  }
  return { kind: 'glyph', path: el.innerHTML, color: cs.color, frame: cs.boxShadow, w: el.getBoundingClientRect().width };
};`

// One headless Chrome over CDP with this src/ served read-only. boot() loads the panel with a fixture;
// motion: false emulates reduced motion (instant switches), true keeps animations on.
async function openChrome() {
  const { baseUrl, send, on, evalJs, close } = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-pictures-', windowSize: '1400,1000' })
  let preloadId: string | null = null
  const boot = async (theme: string, decisions: boolean, opts: any = {}) => {
    const snap = makeFixture(Date.now(), decisions)
    opts.mutate?.(snap)
    await send('Emulation.setDeviceMetricsOverride', { width: opts.width || 1400, height: opts.height || 1000, deviceScaleFactor: opts.dpr || 2, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: opts.motion ? 'no-preference' : 'reduce' }] })
    if (preloadId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preloadId }) } catch {} }
    preloadId = (await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE + makePreload({ snap, usage: makeUsage(snap.at), theme }) })).identifier
    let off = () => {}
    const loaded = new Promise<void>(res => { off = on('Page.loadEventFired', () => { off(); res() }) })
    try { await send('Page.navigate', { url: `${baseUrl}/panel.html` }); await withTimeout(loaded, 15000, 'navigate') } finally { off() }
    // The 340px tab, swipe and notice checks run in a list, with no owner card.
    const root = opts.width < 640 ? '#bot-roster .bl-entry[data-row="id-harbor-boat"]' : '#map .node.me'
    for (const t = Date.now(); !await evalJs(`!!document.querySelector('${root}')?.getClientRects().length`); await sleep(60)) {
      if (Date.now() - t > 30000) throw Error(`${root} did not come up in 30 s`)
    }
    // Every image settles (loaded or failed) before reading.
    await evalJs(`Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000) })))`)
    await sleep(opts.settle ?? 250)
    await atRest(evalJs)
  }
  const mouseMove = (x: number, y: number) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0, pointerType: 'mouse' })
  const click = async (x: number, y: number) => {
    await mouseMove(x, y)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'mouse' })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse' })
  }
  const wheel = async (x: number, y: number, steps: number[][], dt = 16) => {
    for (const [dx, dy] of steps) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy }); await sleep(dt) }
  }
  const key = async (k: string, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, modifiers })
  }
  return { send, on, evalJs, boot, mouseMove, click, wheel, key, close }
}

let cached: Promise<any> | null = null
async function runAll() {
  if (cached) return cached
  cached = (async () => {
    const c = await openChrome()
    const { evalJs, boot, mouseMove } = c
    const out: any = { colors: {} }
    try {
      // ---- Icons in every place (dark, with a decision) ----
      await boot('dark', true)
      out.cards = await evalJs(`(() => { const o = {}; for (const n of document.querySelectorAll('#map .node[data-bot]')) if (!n.classList.contains('me')) o[n.dataset.bot] = __iconOf(n.querySelector('.cr1 > .face > :first-child')); return o })()`)
      out.details = {}
      for (const id of ['id-lead', 'id-helper', 'id-harbor-helper', 'id-harbor-lap', 'id-meadow-helper', 'id-meadow-mgr', 'id-meadow-lan']) {
        await evalJs(`document.querySelector('.node[data-bot="${id}"] .face').click()`); await sleep(350)
        out.details[id] = await evalJs(`(() => { const d = document.querySelector('#detail .d-ico'); return { icon: __iconOf(d.firstElementChild), hasAv: d.classList.contains('has-av') } })()`)
      }
      await evalJs(`document.querySelector('#detail .x')?.click()`); await sleep(400)
      await evalJs(`document.getElementById('ptab-harbor').click()`); await sleep(900)
      // Hover card with the real mouse (Harbor tab in front).
      out.peek = {}
      for (const id of ['id-harbor-helper', 'id-helper']) {
        await mouseMove(3, 3); await sleep(350)
        const c = await evalJs(`(() => { const r = document.querySelector('.node[data-bot="${id}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
        await mouseMove(c[0], c[1]); await sleep(800)
        out.peek[id] = await evalJs(`(() => { const p = document.getElementById('peek'); return p && !p.hidden ? { ...__iconOf(p.querySelector('.pk-h').firstElementChild), bot: p.dataset.bot } : null })()`)
      }
      await mouseMove(3, 3); await sleep(350)
      out.usage = await evalJs(`(() => { const o = {}; for (const r of document.querySelectorAll('#usage .u-ag')) { const w = r.querySelector('.who'); const ic = w.firstElementChild; if (ic && ic.tagName !== 'SPAN') o[w.textContent.trim()] = __iconOf(ic) } return o })()`)
      await evalJs(`document.getElementById('tab-now').click()`); await sleep(500)
      const whoMap = `(() => { const o = {}; for (const w of document.querySelectorAll('#now .who[data-bot]')) o[w.dataset.bot] ||= __iconOf(w.firstElementChild); return o })()`
      out.workHarbor = await evalJs(whoMap)
      await evalJs(`document.getElementById('ptab-meadow').click()`); await sleep(900)
      out.workMeadow = await evalJs(whoMap)
      await evalJs(`document.getElementById('tab-map').click()`); await sleep(300)
      // A new Harbor bot arrives live and gets the Harbor icon with no list to update.
      out.newBot = await evalJs(`(async () => {
        const s = window.__snap, id = 'id-harbor-brand-new';
        const meta = { ...s.meta, [id]: { id, name: 'HARBOR-BRAND-NEW', display: 'Brand New', project: 'harbor', group: 'ungrouped', place: 'ungrouped', role: 'member', side: null, icon: '', folder: 'harbor-brand-new', remote: false, order: 60 } };
        window.__live({ bots: [...s.bots, id], meta, places: { ...s.places, [id]: 'ungrouped' }, icons: { ...s.icons, [id]: 'bot' } });
        await new Promise(r => setTimeout(r, 400));
        const im = document.querySelector('.node[data-bot="' + id + '"] .cr1 > .face > :first-child');
        if (im && im.tagName === 'IMG' && !im.complete) await new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 3000) });
        return __iconOf(im);
      })()`)
      out.newMeadow = await evalJs(`(async () => {
        const s = window.__snap, id = 'id-meadow-ferry';
        const bots = [...s.bots, 'id-harbor-brand-new', id];
        const meta = { ...s.meta, 'id-harbor-brand-new': { id: 'id-harbor-brand-new', name: 'HARBOR-BRAND-NEW', display: 'Brand New', project: 'harbor', group: 'ungrouped', place: 'ungrouped', role: 'member', side: null, icon: '', folder: 'harbor-brand-new', remote: false, order: 60 },
          [id]: { id, name: 'MEADOW-FERRY', display: 'Ferry', project: 'meadow', group: 'barn', place: 'barn', role: 'member', side: null, icon: 'radar', folder: 'meadow-ferry', remote: false, order: 9 } };
        window.__live({ bots, meta, places: { ...s.places, 'id-harbor-brand-new': 'ungrouped', [id]: 'seeds' }, icons: { ...s.icons, 'id-harbor-brand-new': 'bot', [id]: 'radar' } });
        await new Promise(r => setTimeout(r, 400));
        const im = document.querySelector('.node[data-bot="' + id + '"] .cr1 > .face > :first-child');
        if (im && im.tagName === 'IMG' && !im.complete) await new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 3000) });
        return __iconOf(im);
      })()`)
      // The picture takes the glyph's place exactly: each card keeps its size with the 0.10.2 glyph put back.
      out.swap = await evalJs(`(() => { const o = {}; for (const id of ['id-lead', 'id-helper', 'id-meadow-mgr', 'id-meadow-lan', 'id-meadow-helper', 'id-harbor-helper']) {
        const n = document.querySelector('.node[data-bot="' + id + '"]'), im = n.querySelector('.cr1 > .face > img.bav'); if (!im) { o[id] = null; continue }
        const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => +v.toFixed(2)) };
        const a = { node: r(n), face: r(n.querySelector('.face')), icon: r(im) };
        const t = document.createElement('template'); t.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h18"/></svg>'; const g = t.content.firstChild;
        im.replaceWith(g); const b = { node: r(n), face: r(n.querySelector('.face')), icon: r(g) }; g.replaceWith(im);
        o[id] = { pic: a, glyph: b } } return o })()`)
      out.errors = await evalJs('window.__errors')

      // ---- LEAD/HELPER wear the shared picture in dark/light x decisions/none; the owner card's edge and card borders as before ----
      const readColors = `(() => {
        const box = document.querySelector('#map .node.me .me-box');
        const probe = document.createElement('i'); document.body.append(probe); probe.style.color = 'var(--owner)';
        const sam = getComputedStyle(probe).color; probe.remove();
        const card = id => getComputedStyle(document.querySelector('#map .node[data-bot="' + id + '"]')).borderTopColor;
        return { theme: document.documentElement.dataset.theme, hasDec: !!document.querySelector('#map .node.me.has-dec'),
          boxEdge: getComputedStyle(box).borderTopColor, sam,
          lead: __iconOf(document.querySelector('#map .node[data-bot="id-lead"] .cr1 > .face > :first-child')), ops: __iconOf(document.querySelector('#map .node[data-bot="id-helper"] .cr1 > .face > :first-child')),
          usageAdmin: (() => { const r = [...document.querySelectorAll('#usage .u-ag .who')].find(w => w.textContent.trim() === 'LEAD'); return r ? __iconOf(r.firstElementChild) : null })(),
          glyphs: document.querySelectorAll('#map .node[data-bot="id-lead"] svg.ico, #map .node[data-bot="id-helper"] svg.ico, #usage svg.ico').length,
          adminCard: card('id-lead'), opsCard: card('id-helper'),
          hasOwnerTint: document.querySelectorAll('.owner-tint').length > 0,
          ownerTintVar: getComputedStyle(document.documentElement).getPropertyValue('--owner-tint').trim() }
      })()`
      for (const theme of ['dark', 'light']) for (const dec of [true, false]) {
        await boot(theme, dec)
        const c = await evalJs(readColors)
        await evalJs(`document.getElementById('tab-now').click()`); await sleep(400)
        c.workAdmin = await evalJs(`(() => { const w = document.querySelector('#now .who[data-bot="id-lead"]'); return w ? __iconOf(w.firstElementChild) : null })()`)
        await evalJs(`document.querySelector('#map .node[data-bot="id-helper"] .face').click()`); await sleep(350)
        c.detailOps = await evalJs(`(() => { const s = document.querySelector('#detail .d-ico'); return s ? __iconOf(s.firstElementChild) : null })()`)
        out.colors[theme + (dec ? '-dec' : '-nodec')] = c
      }
    } finally {
      await c.close()
    }
    return out
  })()
  return cached
}

test('0.10.3 map cards: every Harbor bot shows the Harbor icon, every Meadow bot the Meadow logo, LEAD and HELPER the shared picture; new bots of both projects too', skip, async () => {
  const { cards, newBot, newMeadow, errors } = await runAll()
  for (const id of HARBOR_IDS) {
    assert.equal(cards[id]?.kind, 'harbor', id)
    assert.equal(cards[id].loaded, true, id + ' image loaded')
  }
  for (const id of MEADOW_IDS) {
    assert.equal(cards[id]?.kind, 'meadow', id)
    assert.equal(cards[id].loaded, true, id + ' image loaded')
  }
  for (const id of ['id-lead', 'id-helper']) {
    assert.equal(cards[id]?.kind, 'pair', id)
    assert.equal(cards[id].loaded, true, id + ' image loaded')
  }
  assert.equal(newBot?.kind, 'harbor', 'a new Harbor bot gets the Harbor icon')
  assert.equal(newBot.loaded, true)
  assert.equal(newMeadow?.kind, 'meadow', 'a new Meadow bot (MEADOW-FERRY) gets the Meadow icon with no list to update')
  assert.equal(newMeadow.loaded, true)
  assert.deepEqual(errors, [])
})

test('0.10.3 map cards: a picture takes the place of the glyph exactly, so no card changes size or place', skip, async () => {
  const { swap } = await runAll()
  for (const [id, v] of Object.entries<any>(swap)) {
    assert.ok(v, id + ': has a picture')
    assert.deepEqual(v.pic.node, v.glyph.node, id + ' card'); assert.deepEqual(v.pic.face, v.glyph.face, id + ' name row'); assert.deepEqual(v.pic.icon, v.glyph.icon, id + ' icon box')
  }
})

test('0.10.3 same icon everywhere: detail head, hover card, Work and Usage match the map card', skip, async () => {
  const { details, peek, usage, workHarbor, workMeadow } = await runAll()
  const want: Record<string, string> = { 'id-lead': 'pair', 'id-helper': 'pair', 'id-harbor-helper': 'harbor', 'id-harbor-lap': 'harbor', 'id-meadow-helper': 'meadow', 'id-meadow-mgr': 'meadow', 'id-meadow-lan': 'meadow' }
  for (const [id, k] of Object.entries(want)) {
    assert.equal(details[id].icon.kind, k, 'detail ' + id)
    assert.equal(details[id].hasAv, true, 'detail frame ' + id)
    assert.equal(details[id].icon.loaded, true, 'detail loaded ' + id)
  }
  assert.equal(peek['id-harbor-helper']?.bot, 'id-harbor-helper', 'hover card opened on Harbor Ops')
  assert.equal(peek['id-harbor-helper'].kind, 'harbor', 'hover card Harbor Ops')
  assert.equal(peek['id-helper']?.bot, 'id-helper', 'hover card opened on HELPER')
  assert.equal(peek['id-helper'].kind, 'pair')
  assert.equal(usage['HARBOR-HELPER']?.kind, 'harbor'); assert.equal(usage['HARBOR-BERTH-GIFT-CARDS']?.kind, 'harbor')
  assert.equal(usage['MEADOW-HELPER']?.kind, 'meadow'); assert.equal(usage['MEADOW-HELPER'].loaded, true)
  assert.equal(usage['MEADOW-LEAD']?.kind, 'meadow'); assert.equal(usage['LEAD']?.kind, 'pair'); assert.equal(usage['HELPER']?.kind, 'pair')
  assert.equal(workHarbor['id-harbor-helper']?.kind, 'harbor', 'Work Harbor Ops')
  assert.equal(workHarbor['id-lead']?.kind, 'pair', 'Work LEAD')
  assert.equal(workMeadow['id-meadow-helper']?.kind, 'meadow', 'Work Meadow Ops')
  assert.equal(workMeadow['id-helper']?.kind, 'pair', 'Work HELPER')
})

test('0.10.3 LEAD/HELPER wear the shared picture in dark and light, with and without decisions; Sam\'s box is purple, card borders are not', skip, async () => {
  const { colors } = await runAll()
  for (const [k, c] of Object.entries<any>(colors)) {
    assert.equal(c.hasDec, k.endsWith('-dec'), k + ' decision state')
    assert.equal(c.theme, k.split('-')[0], k + ' theme')
    assert.equal(c.boxEdge, c.sam, k + ' Sam wears purple, decisions or not')
    for (const where of ['lead', 'ops', 'usageAdmin', 'workAdmin', 'detailOps']) { assert.equal(c[where]?.kind, 'pair', `${k} ${where}`); assert.equal(c[where].loaded, true, `${k} ${where} loaded`) }
    assert.equal(c.glyphs, 0, k + ' no glyph left in the Shared row or Usage')
    assert.equal(c.adminCard, c.opsCard, k + ' card borders alike')
    assert.notEqual(c.adminCard, c.boxEdge, k + ' card border not tinted')
  }
})

// ---- 0.10.2 part 2: notice line, work chips, swipe and tab glide, Meadow tab ----
const LONG_NOTICE = 'HARBOR-BOAT-REPAIRS #415 · Worker quiet for 30m+ while it reads a very long build log from the dispatch retry suite on the Laptop'
const FIVE = [LONG_NOTICE, 'HARBOR-BERTH-GIFT-CARDS #53 · Waiting 24h+', 'HARBOR-HELPER #901 · Worker quiet for 30m+', 'Messages before Dec 14 09:00 not loaded: map links and history older than that may be missing', 'HARBOR-LEAD #77 · Waiting 24h+']
// Where the camera stands in every frame, and the projects shown in turn.
const CAMERA = `window.__x = []; window.__sw = []; window.__raf && cancelAnimationFrame(__raf); (function f() { __x.push(botControlMap.state.cam.x); const p = document.querySelector('.proj-tab[aria-selected=true]').dataset.project; if (p !== (window.__was ??= p)) __sw.push(window.__was = p); window.__raf = requestAnimationFrame(f) })()`
// Where the things under the notice line are (page y, so a page scroll cannot hide a move).
const PLACES = `(() => { const y = s => { const e = document.querySelector(s); return e ? +(e.getBoundingClientRect().top + scrollY).toFixed(2) : null };
  return { slotH: +(document.getElementById('notices')?.getBoundingClientRect().height || 0).toFixed(2), strip: y('#work-strip'), owner: y('#map .node.me'), track: y('#map'),
    shown: [...document.querySelectorAll('#notices .nt')].filter(e => !e.hidden).length, more: !document.getElementById('nt-more') || document.getElementById('nt-more').hidden ? '' : document.getElementById('nt-more').textContent } })()`
const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const rgb = (s: string) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
const contrast = (a: string, b: string) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }

let cached2: Promise<any> | null = null
async function runMore() {
  if (cached2) return cached2
  cached2 = (async () => {
    const c = await openChrome()
    const { evalJs, boot, wheel, click, key, mouseMove } = c
    const out: any = {}
    try {
      // ---- Notice line: 0, 1 and 5 notices, both tabs, coming and going ----
      out.notices = {}
      for (const [n, w] of [[0, []], [1, ['HARBOR-HELPER #901 · Worker quiet for 30m+']], [5, FIVE]] as [number, string[]][]) {
        await boot('dark', true, { width: 1200, mutate: (s: any) => { s.warnings = w } })
        const harbor = await evalJs(PLACES)
        await evalJs(`document.getElementById('ptab-meadow').click()`); await c.evalJs('new Promise(r => setTimeout(r, 300))')
        const meadow = await evalJs(PLACES)
        out.notices[n] = { harbor, meadow }
      }
      // Five: the list opens over the page and closes with Escape back on its button.
      await evalJs(`document.getElementById('ptab-harbor').click()`); await sleep(300)
      const before = await evalJs(PLACES)
      await evalJs(`document.getElementById('nt-more')?.click()`); await sleep(100)
      out.listOpen = { ...(await evalJs(`!document.getElementById('nt-list') ? {} : ({ open: !document.getElementById('nt-list').hidden, items: document.querySelectorAll('#nt-list .nt-i').length, expanded: document.getElementById('nt-more').getAttribute('aria-expanded'), overStrip: (() => { const l = document.getElementById('nt-list').getBoundingClientRect(), s = document.getElementById('work-strip').getBoundingClientRect(); return l.bottom > s.top })() })`)), before, after: await evalJs(PLACES) }
      await evalJs(`document.getElementById('nt-more')?.focus()`); await key('Escape'); await sleep(100)
      out.listClosed = await evalJs(`({ open: !!document.getElementById('nt-list') && !document.getElementById('nt-list').hidden, focus: document.activeElement?.id })`)
      // Coming and going with a fresh read (a failed read adds "Sync failed", a good one removes it).
      await boot('dark', true, { width: 1200, mutate: (s: any) => { s.warnings = [] } })
      const p0 = await evalJs(PLACES)
      await evalJs(`window.__snap.warnings = ${JSON.stringify(FIVE.slice(0, 2))}; document.getElementById('reload').click()`); await sleep(600)
      const p2 = await evalJs(PLACES)
      await evalJs(`window.__snap.error = 'down'; document.getElementById('reload').click()`); await sleep(600)
      const pErr = { ...(await evalJs(PLACES)), text: await evalJs(`document.getElementById('warning').textContent`) }
      await evalJs(`delete window.__snap.error; window.__snap.warnings = []; document.getElementById('reload').click()`); await sleep(600)
      const pBack = await evalJs(PLACES)
      out.dynamic = { p0, p2, pErr, pBack }
      // ---- Work chips: none vs one row ----
      await boot('dark', false, { width: 1200, mutate: (s: any) => { s.items = []; s.warnings = [] } })
      out.noChips = { ...(await evalJs(PLACES)), chips: await evalJs(`document.querySelectorAll('#work-strip .ws-chip').length`) }
      await boot('dark', true, { width: 1200, mutate: (s: any) => { s.warnings = [] } })
      out.chips = { ...(await evalJs(PLACES)), chips: await evalJs(`document.querySelectorAll('#work-strip .ws-chip').length`) }

      // ---- Swipe with real wheel input (motion on; DPR 1, as CDP wheel deltas are in device pixels) ----
      const at = async () => evalJs(`(() => { const r = map.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200, max: r.width } })()`)
      const proj = () => evalJs(`document.querySelector('.proj-tab[aria-selected=true]')?.dataset.project`)
      const even = (t: number, n: number) => Array.from({ length: n }, () => [t / n, 0])
      out.swipe = {}
      const swipes: [string, (m: number) => number[][]][] = [
        ['weak13', m => even(m * 0.13, 6)], ['tiny', () => even(20, 4)],
        ['inertia', () => Array.from({ length: 90 }, (_, i) => [60 * Math.pow(0.96, i), 0])],
        ['commitThenBack', m => [...even(m * 0.2, 5), ...even(-m * 0.6, 10)]],
        ['wobble', () => Array.from({ length: 12 }, (_, i) => [i % 3 === 0 ? 14 : 2, 30])],
        ['diagonal', m => Array.from({ length: 10 }, () => [m * 0.03, m * 0.03])]
      ]
      for (const [k, mk] of swipes) {
        await boot('dark', true, { width: 1200, dpr: 1, motion: true, settle: 900 })
        const a = await at(); await evalJs(CAMERA)
        await wheel(a.x, a.y, mk(a.max)); await sleep(1100)
        out.swipe[k] = { project: await proj(), ...(await evalJs('({ x: __x, switches: __sw })')) }
      }
      // ---- Tab press glides; a second press turns it around; a live update mid-glide; Shift+arrow ----
      await boot('dark', true, { width: 1200, dpr: 1, motion: true, settle: 900 })
      const tabAt = (id: string) => evalJs(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
      const [lx, ly] = await tabAt('ptab-meadow'), [tx, ty] = await tabAt('ptab-harbor'), got = async () => ({ project: await proj(), x: await evalJs('__x') })
      await evalJs(CAMERA); await click(lx, ly); await sleep(1200); out.press = await got()
      await evalJs(CAMERA); await click(tx, ty); await sleep(140); await click(lx, ly); await sleep(1200); out.reverse = await got()
      await evalJs(CAMERA); await click(tx, ty); await sleep(120)
      await evalJs(`window.__snap.flows = [{ id: 'mid', a: 'id-helper', b: 'id-meadow-mgr', kind: 2, time: Date.now(), title: 'mid', waiting: false, inferred: false, answered: 0 }, ...window.__snap.flows]; window.__live({ flows: window.__snap.flows, items: window.__snap.items })`)
      await sleep(1200); out.liveMid = await got()
      await evalJs(`document.getElementById('map').focus()`); await evalJs(CAMERA)
      await key('ArrowRight', 8); await sleep(1200); out.shiftArrow = await got()
      out.errors = await evalJs('window.__errors')

      // ---- Meadow tab: one black piece ----
      out.tab = {}
      for (const [theme, w] of [['dark', 1200], ['light', 1200], ['light', 340], ['dark', 340]] as [string, number][]) {
        await boot(theme, true, { width: w })
        const read = `(() => { const t = document.getElementById('ptab-meadow'), r = t.getBoundingClientRect(), bar = document.querySelector('.proj-bar').getBoundingClientRect(), ind = document.getElementById('proj-ind').getBoundingClientRect(), cs = getComputedStyle(t), badge = getComputedStyle(t.querySelector('.logo-badge'));
          const col = s => { const e = t.querySelector(s); return e ? getComputedStyle(e).color : null };
          return { bg: cs.backgroundColor, badgeBg: badge.backgroundColor, badgeBorder: badge.borderTopColor, left: r.left, right: r.right, bottom: r.bottom, w: r.width, barBottom: bar.bottom - parseFloat(getComputedStyle(document.querySelector('.proj-bar')).borderBottomWidth), barRight: bar.right, barH: bar.height,
            indL: ind.left, indW: ind.width, work: col('.pt-work'), word: col('.pt-word'), dec: col('.pt-dec'), meta: col('.pt-meta'), focus: (() => { const i = document.createElement('i'); i.style.color = 'var(--blue)'; t.append(i); const c = getComputedStyle(i).color; i.remove(); return c })(), pageOverflow: document.documentElement.scrollWidth - innerWidth } })()`
        const unsel = await evalJs(read)
        const r = await evalJs(`(() => { const r = document.getElementById('ptab-meadow').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
        await mouseMove(r[0], r[1]); await sleep(250)
        const hover = await evalJs(read)
        await evalJs(`document.getElementById('ptab-meadow').click()`); await sleep(400)
        await mouseMove(5, 5); await sleep(200)
        const sel = await evalJs(read)
        out.tab[theme + w] = { unsel, hover, sel }
      }
    } finally {
      await c.close()
    }
    return out
  })()
  return cached2
}

test('0.10.2 notice line: 0, 1 or 5 notices, either tab, chips, Owner and map stay on the same pixel; extras fold into "+N more"', skip, async () => {
  const { notices } = await runMore()
  const ref = notices[0].harbor
  for (const n of [0, 1, 5]) for (const tab of ['harbor', 'meadow']) {
    const p = notices[n][tab]
    for (const k of ['strip', 'owner', 'track']) assert.ok(Math.abs(p[k] - ref[k]) < 0.5, `${n} notices, ${tab}: ${k} at ${p[k]} vs ${ref[k]}`)
    assert.equal(p.slotH, ref.slotH, `${n} notices, ${tab}: notice line height`)
  }
  assert.equal(notices[0].harbor.shown, 0, 'no notice: nothing written')
  assert.equal(notices[0].harbor.more, '')
  assert.equal(notices[1].harbor.shown, 1)
  assert.ok(notices[5].harbor.shown >= 1 && notices[5].harbor.shown < 5, 'five do not all fit at 1200 px: ' + notices[5].harbor.shown)
  assert.equal(notices[5].harbor.more, '+' + (5 - notices[5].harbor.shown) + ' more')
})

test('0.10.2 notice line: the full list opens over the page without pushing it, and Escape closes it back on its button', skip, async () => {
  const { listOpen, listClosed } = await runMore()
  assert.equal(listOpen.open, true); assert.equal(listOpen.items, 5); assert.equal(listOpen.expanded, 'true')
  assert.equal(listOpen.overStrip, true, 'the list lies over the chips')
  for (const k of ['strip', 'owner', 'track']) assert.equal(listOpen.after[k], listOpen.before[k], k + ' did not move when the list opened')
  assert.equal(listClosed.open, false); assert.equal(listClosed.focus, 'nt-more')
})

test('0.10.2 notice line: notices that come and go with reads (warnings, a failed sync) move nothing below', skip, async () => {
  const { dynamic: d } = await runMore()
  assert.equal(d.p0.shown, 0); assert.ok(d.p2.shown >= 1); assert.ok(/Sync failed/.test(d.pErr.text), d.pErr.text); assert.equal(d.pBack.shown, 0)
  for (const p of [d.p2, d.pErr, d.pBack]) for (const k of ['strip', 'owner', 'track']) assert.equal(p[k], d.p0[k], k)
})

test('0.10.2 work chips: no chips keeps the one-row height, so the map does not move', skip, async () => {
  const { noChips, chips } = await runMore()
  assert.equal(noChips.chips, 0); assert.ok(chips.chips >= 1)
  // (0.10.3: Owner's decision line, which differs between the two fixtures, keeps its room, so the track is compared too.)
  for (const k of ['strip', 'owner', 'track']) assert.equal(noChips[k], chips[k], k)
})

test('swipe over the map: a light sideways swipe (13 % of the width) goes over once; a tiny one, vertical wobble and a 45 degree drag do not', skip, async () => {
  const { swipe: s } = await runMore()
  for (const k of ['weak13', 'inertia', 'commitThenBack']) { assert.equal(s[k].project, 'meadow', k); assert.deepEqual(s[k].switches, ['meadow'], k + ' goes over once') }
  for (const k of ['tiny', 'wobble', 'diagonal']) { assert.equal(s[k].project, 'harbor', k); assert.deepEqual(s[k].switches, [], k); assert.ok(Math.max(...s[k].x) - Math.min(...s[k].x) < 1e-6, k + ': the map stays') }
})

test('tab press: the camera glides over many frames (no jump, no step back), a second press turns it around, a live update mid-glide does not jolt it, Shift+arrow glides the same', skip, async () => {
  const { press, reverse, liveMid, shiftArrow, errors } = await runMore()
  assert.deepEqual(errors, [])
  const steps = (x: number[]) => x.slice(1).map((v, i) => v - x[i]).filter(d => Math.abs(d) > .5), span = (x: number[]) => Math.max(...x) - Math.min(...x), full = span(press.x)
  assert.equal(press.project, 'meadow'); assert.equal(reverse.project, 'meadow'); assert.equal(liveMid.project, 'harbor'); assert.equal(shiftArrow.project, 'meadow')
  for (const [k, r] of Object.entries<any>({ press, liveMid, shiftArrow })) {
    const d = steps(r.x), way = Math.sign(r.x.at(-1) - r.x[0])
    assert.ok(d.length >= 12, `${k}: ${d.length} frames`); assert.ok(Math.max(...d.map(Math.abs)) < full * .2, `${k}: no jump`)
    assert.ok(d.every(v => Math.sign(v) === way), k + ': never backwards'); assert.ok(Math.abs(span(r.x) - full) < full * .01, k + ': all the way')
  }
  assert.ok(Math.abs(reverse.x.at(-1) - reverse.x[0]) < full * .01 && span(reverse.x) > full * .02 && span(reverse.x) < full * .98, 'turned around on its way')
  assert.ok(Math.max(...steps(reverse.x).map(Math.abs)) < full * .2, 'and without a jump')
})

test('0.10.2 Meadow tab: the whole button is the logo black, opaque in every state, to the bar line; the underline takes its width; text reads on black', skip, async () => {
  const { tab } = await runMore()
  for (const [k, v] of Object.entries<any>(tab)) for (const [st, t] of Object.entries<any>(v)) {
    assert.equal(t.bg, 'rgb(5, 5, 5)', `${k} ${st}: button black`)
    assert.equal(t.badgeBg, 'rgb(5, 5, 5)'); assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(t.badgeBorder), `${k} ${st}: no badge edge (${t.badgeBorder})`)
    assert.ok(Math.abs(t.bottom - t.barBottom) < 0.6, `${k} ${st}: black reaches the line (${t.bottom} vs ${t.barBottom})`)
    assert.ok(t.right <= t.barRight + 0.5 && t.pageOverflow <= 0, `${k} ${st}: fits`)
    for (const c of ['work', 'word', 'meta', 'dec', 'focus']) if (t[c]) assert.ok(contrast(t[c], t.bg) >= 4.5, `${k} ${st}: ${c} ${t[c]} contrast ${contrast(t[c], t.bg).toFixed(2)}`)
    if (st === 'sel') assert.ok(Math.abs(t.indL - t.left) < 1 && Math.abs(t.indW - t.w) < 1, `${k}: underline ${t.indL}/${t.indW} vs tab ${t.left}/${t.w}`)
  }
  assert.ok(Math.abs(tab.dark1200.sel.barH - 42) < 0.6 && Math.abs(tab.dark340.sel.barH - 35) < 0.6, 'bar heights as 0.10.1')
})

// ---- Narrow strip and long titles ----
const r2Fixture = (snap: any) => {
  for (let i = 0; i < 6; i++) snap.items.push(['id-harbor-boat', 600 + i, 'in_progress', 'Long running chip title number ' + i + ' for the narrow strip', '', 'tok-6' + i, { links: [{ id: 'w6' + i, startedAt: snap.at - 600000, state: 'working' }], events: [], uid: 'u6' + i, createdAt: snap.at - 3600000 }])
}

let cached3: Promise<any> | null = null
async function runRound2() {
  if (cached3) return cached3
  cached3 = (async () => {
    const c = await openChrome()
    const { evalJs, boot, wheel, click, mouseMove } = c
    const out: any = {}
    try {
      // N-2: the chip strip belongs to the map. Give the strip itself 340px
      // at the smallest map viewport. The notice list still runs at 340 below.
      await boot('dark', true, { width: 640, dpr: 1, motion: true, settle: 1200, mutate: r2Fixture })
      await evalJs("document.getElementById('work-strip').style.width='340px';0")
      await sleep(150)
      const ch = await evalJs(`(() => { const e = document.querySelector('#work-strip .ws-chips'), r = e.getBoundingClientRect(); return { x: r.left + 120, y: r.top + r.height / 2, over: e.scrollWidth - e.clientWidth } })()`)
      await wheel(ch.x, ch.y, Array.from({ length: 12 }, () => [15, 0]), 12); await sleep(300)
      const mid2 = await evalJs(`({ chips: document.querySelector('#work-strip .ws-chips').scrollLeft, project: document.querySelector('.proj-tab[aria-selected=true]').dataset.project })`)
      await wheel(ch.x, ch.y, Array.from({ length: 60 }, () => [25, 0]), 12); await sleep(900)
      out.n2 = { over: ch.over, mid: mid2, end: await evalJs(`({ chips: document.querySelector('#work-strip .ws-chips').scrollLeft, project: document.querySelector('.proj-tab[aria-selected=true]').dataset.project })`) }
      // N-4: a sideways swipe over Usage does not switch; over the Work list it does.
      await boot('dark', true, { width: 1200, dpr: 1, motion: true, settle: 1200, mutate: r2Fixture })
      const u = await evalJs(`(() => { const e = document.getElementById('usage'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: Math.min(innerHeight - 40, r.top + 60) } })()`)
      await sleep(200)
      const umax = await evalJs(`map.clientWidth`)
      await wheel(u.x, u.y, Array.from({ length: 10 }, () => [umax * 0.3 / 10, 0]), 12); await sleep(900)
      out.n4usage = await evalJs(`({ project: document.querySelector('.proj-tab[aria-selected=true]').dataset.project })`)
      await evalJs(`scrollTo(0, 0); document.getElementById('tab-now').click()`); await sleep(400)
      const wk = await evalJs(`(() => { const r = document.getElementById('now').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 80, w: r.width } })()`)
      await wheel(wk.x, wk.y, Array.from({ length: 10 }, () => [wk.w * 0.3 / 10, 0]), 12); await sleep(900)
      out.n4work = await evalJs(`({ project: document.querySelector('.proj-tab[aria-selected=true]').dataset.project, tab: document.querySelector('.tabs').dataset.on })`)
      // N-3: the full notice list opens by its button and stays on screen (1600 and 340).
      out.n3 = {}
      for (const w of [1600, 340]) {
        await boot('dark', true, { width: w, dpr: 1, mutate: (s: any) => { r2Fixture(s); s.warnings = FIVE } })
        await evalJs(`document.getElementById('nt-more').click()`); await sleep(150)
        out.n3[w] = await evalJs(`(() => { const b = document.getElementById('nt-more').getBoundingClientRect(), l = document.getElementById('nt-list').getBoundingClientRect(); return { bL: b.left, bR: b.right, lL: l.left, lR: l.right, vw: document.documentElement.clientWidth } })()`)
      }
      out.errors = await evalJs('window.__errors')
    } finally { await c.close() }
    return out
  })()
  return cached3
}

test('0.10.2 r2 N-2: over the chip row a sideways swipe scrolls the chips, and the project never switches, even past their end', skip, async () => {
  const { n2 } = await runRound2()
  assert.ok(n2.over > 0, 'the chip row overflows at 340')
  assert.ok(n2.mid.chips > 0, 'chips scrolled: ' + JSON.stringify(n2.mid)); assert.equal(n2.mid.project, 'harbor')
  assert.equal(n2.end.project, 'harbor')
  assert.ok(n2.end.chips >= n2.over - 1, 'reached the end of the chips: ' + JSON.stringify(n2.end))
})
test('0.10.2 r2 N-4: a sideways swipe over Usage stays; over the Work list it switches the project', skip, async () => {
  const { n4usage, n4work } = await runRound2()
  assert.equal(n4usage.project, 'harbor')
  assert.equal(n4work.project, 'meadow'); assert.equal(n4work.tab, 'now')
})
test('0.10.2 r2 N-3: the full notice list opens by "+N more" and stays on screen', skip, async () => {
  const { n3, errors } = await runRound2()
  assert.deepEqual(errors, [])
  for (const [w, v] of Object.entries<any>(n3)) {
    assert.ok(v.lL >= -0.5 && v.lR <= v.vw + 0.5, `${w}: on screen ${v.lL}..${v.lR}`)
    assert.ok(Math.abs(v.lR - v.bR) < 2 || v.lL < 1, `${w}: right edge by the button (${v.lR} vs ${v.bR})`)
    assert.ok(v.bL - v.lL < 600 || Math.abs(v.lR - v.bR) < 2, `${w}: near the button`)
  }
})
