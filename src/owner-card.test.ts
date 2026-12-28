// 640 is the narrowest view that has map cards and their hover controls.
import { VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const skipChrome = !hasChrome && 'Google Chrome not installed'

const NOW = Date.now() // a fixed day here made the messages too old to show a day later

function makeSnap(ownerName: string | undefined, decisionCount: number, withPrompt = true) {
  const items: any[] = []
  for (let i = 1; i <= decisionCount; i++) {
    items.push([
      'mgr-h',
      i,
      'needs_you',
      `Decision ${i}`,
      `Pick option ${i}?`,
      `tok-${i}`,
      { uid: `u${i}`, updatedAt: NOW - i * 60000, options: [{ prompt: `Pick option ${i}?`, options: ['Yes', 'No'] }] }
    ])
  }
  const flows: any[] = []
  if (withPrompt) {
    flows.push({ id: 'p:1', a: 'ME', b: 'ops-1', kind: 4, time: NOW - 60000, title: 'Status check please' })
  }
  const snap: any = {
    schema: 2, layout: VIEW,
    at: NOW,
    bots: ['lead-1', 'ops-1', 'mgr-h', 'mgr-m'],
    meta: {
      'lead-1': { id: 'lead-1', name: 'LEAD', display: 'LEAD', project: 'shared', group: 'shared', place: 'lead', role: 'lead', side: 'left', icon: 'shield', remote: false, order: 0 },
      'ops-1': { id: 'ops-1', name: 'HELPER', display: 'HELPER', project: 'shared', group: 'shared', place: 'ops', role: 'ops', side: 'right', icon: 'wrench', remote: false, order: 1 },
      'mgr-h': { id: 'mgr-h', name: 'HARBOR-LEAD', display: 'Manager', project: 'harbor', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', remote: false, order: 0 },
      'mgr-m': { id: 'mgr-m', name: 'MEADOW-LEAD', display: 'Manager', project: 'meadow', group: 'coordination', place: 'hub', role: 'manager', side: 'center', icon: 'compass', remote: false, order: 0 }
    },
    places: { 'lead-1': 'lead', 'ops-1': 'ops', 'mgr-h': 'hub', 'mgr-m': 'hub' },
    icons: { 'lead-1': 'shield', 'ops-1': 'wrench', 'mgr-h': 'compass', 'mgr-m': 'compass' },
    items,
    workers: [],
    flows,
    home: { 'lead-1': 'tok-a', 'ops-1': 'tok-o', 'mgr-h': 'tok-mh', 'mgr-m': 'tok-mm' },
    chats: {},
    warnings: [],
    asks: [],
    remoteBots: {},
    source: { name: 'this Orca', origin: 'local' },
    live: { mode: 'files', label: 'Live' },
    version: '0.15.0'
  }
  if (ownerName !== undefined) snap.ownerName = ownerName
  return snap
}

const emptyUsage = {
  v: 1, at: NOW, rolling: true, from24h: NOW - 86400000, hour0: NOW - 82800000, from7d: NOW - 604800000,
  models: [], agents: [], totals: { today: [0, 0, 0, 0], week: [0, 0, 0, 0] }, limits: [], plans: {}, sources: {}, via: 'local'
}

const harnessScript = (snap: any, savedSnap: any = null, snapDelayMs = 0) => `
  window.__botControlTest = true;
  window.__liveHandlers = [];
  window.__emitLive = p => { for (const h of window.__liveHandlers) h(p); };
  const snapSource = { name: 'this Orca', origin: 'local' };
  window.orca = {
    on(){},
    storage: { async get(k){ return k === 'lastSnapshot' ? ${JSON.stringify(savedSnap)} : k === 'uiState' ? { v: 2, at: 0, project: 'harbor' } : null; }, async set(){} },
    plugin: {
      on(ev, fn){ if (ev === 'live') window.__liveHandlers.push(fn); },
      async request(n){
        if (n === 'snapshot') {
          if (${snapDelayMs} > 0) await new Promise(r => setTimeout(r, ${snapDelayMs}));
          return ${JSON.stringify(snap)};
        }
        if (n === 'status') return { source: snapSource, live: { mode: 'files', label: 'Live' }, version: '0.15.0', ownerName: ${JSON.stringify(snap.ownerName ?? '')} };
        if (n === 'usage') return ${JSON.stringify(emptyUsage)};
        if (n === 'messages') return { changed: false };
        if (n === 'answers') return { rev: 0, list: [] };
        return { ok: true };
      }
    }
  };
`

const readOwnerState = `(() => {
  const node = document.querySelector('#map .node.me');
  const box = node?.querySelector('.me-box');
  const face = node?.querySelector('.me-face');
  const b = node?.querySelector('.me-t b');
  const cs = b ? getComputedStyle(b) : null;
  const chip = document.querySelector('#work-strip .ws-chip');
  const crumb = document.querySelector('#ws-crumb');
  const tip = document.querySelector('#edge-tip');
  return {
    text: b?.textContent ?? '',
    injected: b ? b.querySelectorAll('*').length : -1,
    bTitle: b?.getAttribute('title'),
    fTitle: face?.title ?? '',
    aria: face?.getAttribute('aria-label') ?? '',
    boxW: box?.offsetWidth ?? 0,
    boxH: box?.offsetHeight ?? 0,
    bH: b?.offsetHeight ?? 0,
    scrollW: b?.scrollWidth ?? 0,
    clientW: b?.clientWidth ?? 0,
    overflow: cs?.overflow ?? '',
    textOverflow: cs?.textOverflow ?? '',
    whiteSpace: cs?.whiteSpace ?? '',
    hasChip: !!chip,
    crumbHidden: crumb ? crumb.hidden : true,
    crumbText: crumb?.textContent ?? '',
    crumbTitle: crumb?.title ?? '',
    crumbInjected: crumb ? crumb.querySelectorAll('b b, script, img').length : -1,
    tipHidden: tip ? tip.hidden : true,
    tipText: tip?.textContent ?? '',
    tipInjected: tip ? tip.querySelectorAll('.et-h b, .et-s b, script, img').length : -1
  };
})()`

test('owner card: Sam, empty, HTML tag, 40-char (no spaces & spaced), Korean, crumb, edge-tip, aria-label, ellipsis, 0px size', { skip: skipChrome }, async () => {
  const cases: { raw: string; expected: string; long: boolean }[] = [
    { raw: 'Sam', expected: 'Sam', long: false },
    { raw: '', expected: 'You', long: false },
    { raw: '<b>', expected: '<b>', long: false },
    { raw: 'A'.repeat(40), expected: 'A'.repeat(40), long: true },
    { raw: 'Alice Bob Carol Dave '.repeat(2).trim().slice(0, 40).trim(), expected: 'Alice Bob Carol Dave Alice Bob Carol Dav', long: true },
    { raw: '김수한무거북이와두루미', expected: '김수한무거북이와두루미', long: true },
    { raw: '가'.repeat(40), expected: '가'.repeat(40), long: true }
  ]

  const cdp = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-owner-card-', windowSize: '1200,900' })
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
    const pre = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: harnessScript(makeSnap('Sam', 1, true)) })
    try {
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
      for (let i = 0; i < 100; i++) {
        if (await cdp.evalJs('!!window.__bcBoot && !!document.querySelector("#map .node.me") && !!document.querySelector("#work-strip .ws-chip")')) break
        await sleep(50)
      }
      await sleep(150)

      // Save node identity & focus the card face button
      await cdp.evalJs(`
        window.__meRef = document.querySelector('#map .node.me');
        window.__faceRef = document.querySelector('#map .me-face');
        window.__faceRef.focus();
        0
      `)

      let baseBoxW = 0, baseBoxH = 0
      for (const c of cases) {
        // Live ownerName change while card is open and focused
        await cdp.evalJs(`window.__emitLive({ ownerName: ${JSON.stringify(c.raw)} }); 0`)
        await sleep(60)
        // Hover work chip to show #ws-crumb (ME › Manager ...)
        await cdp.evalJs(`setHover({ work: document.querySelector('#work-strip .ws-chip').dataset.workKey }); 0`)
        // Hover decision-only edge (ME|mgr-h) to show #edge-tip with "↔"
        await sleep(40)
        const crumbState = await cdp.evalJs(readOwnerState)
        assert.equal(crumbState.crumbHidden, false, `${c.raw}: crumb visible`)
        assert.ok(crumbState.crumbText.includes(`Manager › ${c.expected} · `), `${c.raw}: crumb text=${crumbState.crumbText}`)
        assert.ok(crumbState.crumbTitle.includes(`Manager › ${c.expected} · `), `${c.raw}: crumb title=${crumbState.crumbTitle}`)
        assert.equal(crumbState.crumbInjected, 0, `${c.raw}: no HTML injected in crumb`)

        await cdp.evalJs(`setHover({ work: null, edge: { key: 'ME|mgr-h', a: 'ME', b: 'mgr-h', x: 300, y: 200, inMapview: true } }); 0`)
        await sleep(40)
        const decEdge = await cdp.evalJs(readOwnerState)
        assert.equal(decEdge.tipHidden, false, `${c.raw}: decision edge tip visible`)
        assert.ok(decEdge.tipText.includes(`${c.expected} ↔ Manager`) || decEdge.tipText.includes(`Manager ↔ ${c.expected}`), `${c.raw}: decEdge=${decEdge.tipText}`)
        assert.equal(decEdge.tipInjected, 0, `${c.raw}: no HTML injected in decEdge`)

        await cdp.evalJs(`setHover({ edge: { key: 'ME|ops-1', a: 'ME', b: 'ops-1', x: 300, y: 200, inMapview: true } }); 0`)
        await sleep(40)
        const promptEdge = await cdp.evalJs(readOwnerState)
        assert.equal(promptEdge.tipHidden, false, `${c.raw}: prompt edge tip visible`)
        assert.ok(promptEdge.tipText.includes(`${c.expected} → `), `${c.raw}: promptEdge=${promptEdge.tipText}`)
        assert.equal(promptEdge.tipInjected, 0, `${c.raw}: no HTML injected in promptEdge`)

        // Card checks
        assert.equal(promptEdge.text, c.expected, `${c.raw}: card text`)
        assert.equal(promptEdge.injected, 0, `${c.raw}: no HTML injected in card`)
        assert.equal(promptEdge.aria, `${c.expected}: 1 decision waiting`, `${c.raw}: aria-label`)
        assert.equal(promptEdge.bH, 20, `${c.raw}: single line height 20px at 1200px`)
        assert.equal(promptEdge.overflow, 'hidden')
        assert.equal(promptEdge.textOverflow, 'ellipsis')
        assert.equal(promptEdge.whiteSpace, 'nowrap')
        if (c.long) {
          assert.ok(promptEdge.scrollW > promptEdge.clientW, `${c.raw}: long name overflows clientW (${promptEdge.scrollW} > ${promptEdge.clientW})`)
          assert.equal(promptEdge.bTitle, c.expected, `${c.raw}: b title shows full name`)
          assert.ok(promptEdge.fTitle.startsWith(c.expected + ' · '), `${c.raw}: button title includes full name: ${promptEdge.fTitle}`)
        } else {
          assert.equal(promptEdge.bTitle, null, `${c.raw}: short name has no redundant b title`)
        }
        if (!baseBoxW) { baseBoxW = promptEdge.boxW; baseBoxH = promptEdge.boxH }
        assert.equal(promptEdge.boxW, baseBoxW, `${c.raw}: boxW stayed 0px delta`)
        assert.equal(promptEdge.boxH, baseBoxH, `${c.raw}: boxH stayed 0px delta`)

        // Node identity and focus preserved across every live change
        const sameAndFocused = await cdp.evalJs(`({
          sameNode: window.__meRef === document.querySelector('#map .node.me'),
          sameFace: window.__faceRef === document.querySelector('#map .me-face'),
          focused: document.activeElement === window.__faceRef
        })`)
        assert.deepEqual(sameAndFocused, { sameNode: true, sameFace: true, focused: true }, `${c.raw}: node and focus preserved`)
      }

      // Check resize to 640px with 40-char name and the owner
      await cdp.evalJs(`window.__emitLive({ ownerName: 'Sam' }); setHover({ edge: null, work: null }); 0`)
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 900, deviceScaleFactor: 1, mobile: false })
      await sleep(250)
      const r640 = await cdp.evalJs(readOwnerState)
      assert.equal(r640.text, 'Sam')
      assert.ok(r640.boxW > 0 && r640.boxW < 340)
      assert.equal(r640.bTitle, null)
      assert.equal(r640.bH, 20)

      await cdp.evalJs(`window.__emitLive({ ownerName: ${JSON.stringify('A'.repeat(40))} }); 0`)
      await sleep(100)
      const r640Long = await cdp.evalJs(readOwnerState)
      assert.equal(r640Long.boxW, r640.boxW, '640px boxW unchanged for 40-char name')
      assert.equal(r640Long.boxH, r640.boxH, '640px boxH unchanged for 40-char name')
      assert.equal(r640Long.bH, 20, '640px single line height')
      assert.ok(r640Long.scrollW > r640Long.clientW)
      assert.equal(r640Long.bTitle, 'A'.repeat(40))

      // Pointerdown press must survive live ownerName update
      await cdp.evalJs(`
        const f = document.querySelector('#map .me-face');
        window.__pressNode = f;
        f.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
        window.__emitLive({ ownerName: 'PressedName' });
        0
      `)
      await sleep(60)
      const pressed = await cdp.evalJs(`({
        same: window.__pressNode === document.querySelector('#map .me-face'),
        text: document.querySelector('#map .me-t b')?.textContent
      })`)
      assert.deepEqual(pressed, { same: true, text: 'PressedName' })
      await cdp.evalJs(`document.querySelector('#map .me-face').dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true })); 0`)
    } finally {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier })
    }
  } finally {
    await cdp.close()
  }
})

test('owner card: live update while hovering edge updates #edge-tip immediately, and saved map to fresh updates same node', { skip: skipChrome }, async () => {
  const saved = { ...makeSnap(undefined, 2, false), v: 6, savedAt: NOW - 60000, savedSource: 'this Orca' }
  const fresh = makeSnap('Sam', 2, false)

  const cdp = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-owner-saved-', windowSize: '1200,900' })
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
    const pre = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: harnessScript(fresh, saved, 450) })
    try {
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
      for (let i = 0; i < 100; i++) {
        if (await cdp.evalJs('(e => !!e && window.botControlMap?.state.frames > 0 && getComputedStyle(e).visibility === "visible")(document.querySelector("#map .node.me .me-face"))')) break // a card not shown yet takes no focus
        await sleep(30)
      }
      // Initially from saved map without ownerName -> "You"
      const before = await cdp.evalJs(`
        window.__savedMe = document.querySelector('#map .node.me');
        window.__savedFace = document.querySelector('#map .me-face');
        window.__savedFace.focus();
        ({
          text: document.querySelector('#map .me-t b')?.textContent,
          aria: window.__savedFace.getAttribute('aria-label')
        })
      `)
      assert.deepEqual(before, { text: 'You', aria: 'You: 2 decisions waiting' })

      // Wait for fresh snapshot (450ms delay)
      await sleep(750)
      const after = await cdp.evalJs(`({
        sameNode: window.__savedMe === document.querySelector('#map .node.me'),
        sameFace: window.__savedFace === document.querySelector('#map .me-face'),
        focused: document.activeElement === window.__savedFace,
        text: document.querySelector('#map .me-t b')?.textContent,
        aria: document.querySelector('#map .me-face')?.getAttribute('aria-label')
      })`)
      assert.deepEqual(after, {
        sameNode: true,
        sameFace: true,
        focused: true,
        text: 'Sam',
        aria: 'Sam: 2 decisions waiting'
      })

      // Keep edge tooltip open and change ownerName live -> tip updates immediately
      await cdp.evalJs(`
        setHover({ edge: { key: 'ME|mgr-h', a: 'ME', b: 'mgr-h', x: 300, y: 200, inMapview: true } });
        window.__emitLive({ ownerName: 'Mina' });
        0
      `)
      await sleep(40)
      assert.ok((await cdp.evalJs(`document.querySelector('#edge-tip')?.textContent || ''`)).includes('Mina ↔ Manager'))
    } finally {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier })
    }
  } finally {
    await cdp.close()
  }
})

test('owner card: decisions 0, 1, 2, 12 keep card size and row height fixed and update aria-label', { skip: skipChrome }, async () => {
  const cdp = await openChromeWithServer({ rootDir: SRC_DIR, prefix: 'bc-owner-dec-', windowSize: '1200,900' })
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const pre = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: harnessScript(makeSnap('Sam', 0, false)) })
    try {
      await cdp.send('Page.navigate', { url: `${cdp.baseUrl}/panel.html` })
      for (let i = 0; i < 100; i++) {
        if (await cdp.evalJs('!!window.__bcBoot && !!document.querySelector("#map .node.me")')) break
        await sleep(50)
      }
      await sleep(150)

      let ref: any = null
      for (const n of [0, 1, 2, 12]) {
        const items = Array.from({ length: n }, (_, i) => [
          'mgr-h', i + 1, 'needs_you', `Decision ${i + 1}`, `Q${i + 1}?`, `tok-${i + 1}`,
          { uid: `u${i + 1}`, updatedAt: NOW - (i + 1) * 60000, options: [{ prompt: `Q${i + 1}?`, options: ['Yes', 'No'] }] }
        ])
        await cdp.evalJs(`window.__emitLive({ items: ${JSON.stringify(items)} }); 0`)
        await sleep(80)
        const m = await cdp.evalJs(`(() => {
          const box = document.querySelector('#map .me-box').getBoundingClientRect();
          const row = document.querySelector('#map .node.me').getBoundingClientRect();
          const map = document.querySelector('#map').getBoundingClientRect();
          const f = document.querySelector('#map .me-face');
          return {
            text: document.querySelector('#map .me-t b').textContent,
            aria: f.getAttribute('aria-label'),
            boxW: Number(box.width.toFixed(2)),
            boxH: Number(box.height.toFixed(2)),
            rowH: Number(row.height.toFixed(2)),
            mapTop: Number(map.top.toFixed(2)),
            mapH: Number(map.height.toFixed(2))
          };
        })()`)
        const expAria = n === 0 ? 'Sam' : `Sam: ${n} decision${n > 1 ? 's' : ''} waiting`
        assert.equal(m.text, 'Sam')
        assert.equal(m.aria, expAria)
        if (!ref) ref = m
        else {
          assert.equal(m.boxW, ref.boxW, `n=${n} boxW`)
          assert.equal(m.boxH, ref.boxH, `n=${n} boxH`)
          assert.equal(m.rowH, ref.rowH, `n=${n} rowH`)
          assert.equal(m.mapTop, ref.mapTop, `n=${n} mapTop`)
          assert.equal(m.mapH, ref.mapH, `n=${n} mapH`)
        }
      }
    } finally {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier })
    }
  } finally {
    await cdp.close()
  }
})
