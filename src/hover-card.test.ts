// 640 is the narrowest view that has map cards and their hover controls.
// Hover card Bot -> Chat -> Worker relationship diagram (wide) and tree (narrow):
// exact chat-worker links (unknown -> Unlinked, no guessing), status colors + text (Running, Quiet 30m+,
// Failed, Done), multi-item #n +k badge from state.js items[], collapsed idle chats, bottom-card 0.4s
// click safety, live resize switching, read-only web view, XSS escaping, and 0px map shift.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const M = 60000, H = 3600000

function richSnapshot(now: number, variant: '0/0' | '1/0' | '1/1' | '3/5' | '5/9' | '41chats' | 'xss' = '3/5') {
  const snap = team(now)
  const dev = 'id-harbor-boat'
  const lan = 'id-meadow-lan'
  if (variant === '0/0') {
    snap.chats[dev] = [['tok-dev-home', 'Home', true, now - 2 * H]]
    return snap
  }
  if (variant === '1/0') {
    snap.chats[dev] = [['tok-dev-home', 'Home', true, now - 2 * M], ['tok-dev-old', 'Old Thread', false, now - 5 * H]]
    snap.panes = [[dev, 'p-dev-1', true, 'Home']]
    return snap
  }
  if (variant === '1/1') {
    snap.chats[dev] = [['tok-dev-home', 'Home', true, now - 4 * M], ['tok-dev-old', 'Old Thread', false, now - 4 * H]]
    snap.panes = [[dev, 'p-dev-1', true, 'Home']]
    snap.items = [item(dev, 601, 'in_progress', 'Focus trap', { updatedAt: now, links: [{ id: 'w1', startedAt: now - 4 * M, settledAt: null, state: 'working' }] })]
    snap.items[0][5] = 'tok-dev-home'
    snap.workers = [[dev, 601, 'Refactor checkout modal focus trap', 'In progress', now - 4 * M, '', null, '', 'w1']]
    return snap
  }
  if (variant === '3/5' || variant === '41chats') {
    const idleCount = variant === '41chats' ? 38 : 3
    const chats: any[] = [
      ['tok-dev-home', 'Home', true, now - 2 * M],
      ['tok-dev-checkout', 'Checkout Flow', false, now - 6 * M],
      ['tok-dev-dark', 'Dark Mode Audit', false, now - 1 * M]
    ]
    for (let i = 1; i <= idleCount; i++) chats.push([`tok-dev-idle-${i}`, `Archive Thread ${i}`, false, now - (i + 1) * H])
    snap.chats[dev] = chats
    snap.home[dev] = 'tok-dev-home'
    snap.panes = [
      [dev, 'p-dev-1', true, 'Home'],
      [dev, 'p-dev-2', true, 'Checkout Flow'],
      [dev, 'p-dev-3', true, 'Dark Mode Audit'],
      [lan, 'p-lan-1', true, 'Home']
    ]
    const w1Link = { id: 'w1', startedAt: now - 4 * M, settledAt: null, state: 'working' }
    const mk = (n: number, status: string, title: string, tok: string | null, extra: any = {}) => {
      const it = item(dev, n, status, title, { updatedAt: now, ...extra })
      it[5] = tok
      return it
    }
    snap.items = [
      mk(601, 'in_progress', 'Modal focus trap', 'tok-dev-home', { links: [w1Link] }),
      mk(602, 'in_progress', 'Keyboard return', 'tok-dev-home', { links: [w1Link] }),
      mk(603, 'in_progress', 'Backdrop click', 'tok-dev-home', { links: [w1Link] }),
      mk(604, 'in_progress', 'Webhook retry backoff', 'tok-dev-home', { links: [{ id: 'w2', startedAt: now - 34 * M, settledAt: null, state: 'working' }] }),
      mk(607, 'in_progress', 'Schema migration rollback', 'tok-dev-home', { links: [{ id: 'w3', startedAt: now - 18 * M, settledAt: now - 6 * M, state: 'failed' }] }),
      mk(612, 'done', 'Dark border contrast', 'tok-dev-checkout', { closedAt: now - 6 * M, links: [{ id: 'w4', startedAt: now - 15 * M, settledAt: now - 6 * M, state: 'completed' }] }),
      mk(615, 'waiting', 'Waiting on QA signoff', 'tok-dev-home', { waitAt: now - 90 * M, note: 'Waiting on QA' }),
      item(lan, 701, 'in_progress', 'Lantern seed list', { updatedAt: now, links: [{ id: 'w-lan1', startedAt: now - 7 * M, settledAt: null, state: 'working' }] })
    ]
    snap.items[7][5] = 'tok-' + lan
    snap.workers = [
      [dev, 601, 'Refactor checkout modal focus trap', 'In progress', now - 4 * M, '', null, '', 'w1'],
      [dev, 604, 'Harden webhook retry backoff jitter', 'In progress', now - 34 * M, '', null, '', 'w2'],
      [dev, 607, 'Validate schema migration rollback', 'Failed', now - 18 * M, 'Rollback test failed', now - 6 * M, 'ended', 'w3'],
      [dev, 612, 'Fix dark theme table border contrast', 'Completed', now - 15 * M, 'Contrast fixed', now - 6 * M, 'ended', 'w4'],
      [lan, 701, 'Sort the Lantern seed list', 'In progress', now - 7 * M, '', null, '', 'w-lan1']
    ]
    snap.unlinked = [['wu1', dev, now - 9 * M]]
    snap.warnings = ['HARBOR-BOAT #604 · Worker quiet for 30m+']
    return snap
  }
  if (variant === '5/9') {
    snap.chats[dev] = [
      ['tok-c1', 'Home', true, now - 1 * M],
      ['tok-c2', 'Checkout Flow', false, now - 3 * M],
      ['tok-c3', 'Export Pipeline', false, now - 5 * M],
      ['tok-c4', 'Release Prep', false, now - 9 * M],
      ['tok-c5', 'Dark Mode Audit', false, now - 1 * M],
      ['tok-i1', 'Old Chat A', false, now - 4 * H],
      ['tok-i2', 'Old Chat B', false, now - 8 * H]
    ]
    snap.home[dev] = 'tok-c1'
    snap.panes = [
      [dev, 'p1', true, 'Home'], [dev, 'p2', true, 'Checkout Flow'],
      [dev, 'p3', true, 'Export Pipeline'], [dev, 'p4', true, 'Release Prep'], [dev, 'p5', true, 'Dark Mode Audit']
    ]
    const mk = (n: number, tok: string, wid: string, st: string, mins: number) => {
      const it = item(dev, n, st === 'completed' ? 'done' : 'in_progress', 'Item ' + n, {
        updatedAt: now, closedAt: st === 'completed' ? now - 5 * M : 0,
        links: [{ id: wid, startedAt: now - mins * M, settledAt: st === 'working' ? null : now - 5 * M, state: st }]
      })
      it[5] = tok
      return it
    }
    snap.items = [
      mk(601, 'tok-c1', 'w1', 'working', 4), mk(604, 'tok-c1', 'w2', 'working', 34), mk(607, 'tok-c1', 'w3', 'failed', 12),
      mk(612, 'tok-c2', 'w4', 'working', 8), mk(615, 'tok-c2', 'w5', 'completed', 19),
      mk(618, 'tok-c3', 'w6', 'working', 11), mk(621, 'tok-c3', 'w7', 'working', 3),
      mk(624, 'tok-c4', 'w8', 'working', 15), mk(629, 'tok-c4', 'w9', 'working', 38)
    ]
    snap.workers = [
      [dev, 601, 'Refactor checkout modal focus trap', 'In progress', now - 4 * M, '', null, '', 'w1'],
      [dev, 604, 'Harden webhook retry backoff jitter', 'In progress', now - 34 * M, '', null, '', 'w2'],
      [dev, 607, 'Validate schema migration rollback', 'Failed', now - 18 * M, 'Failed', now - 5 * M, 'ended', 'w3'],
      [dev, 612, 'Add keyboard shortcuts for search drawer', 'In progress', now - 8 * M, '', null, '', 'w4'],
      [dev, 615, 'Audit bundle split chunks on landing route', 'Completed', now - 19 * M, 'Done', now - 5 * M, 'ended', 'w5'],
      [dev, 618, 'Stream paginated export query cursor', 'In progress', now - 11 * M, '', null, '', 'w6'],
      [dev, 621, 'Normalize rate limit response headers', 'In progress', now - 3 * M, '', null, '', 'w7'],
      [dev, 624, 'Verify TLS certificate renewal cron', 'In progress', now - 15 * M, '', null, '', 'w8'],
      [dev, 629, 'Dry-run region failover health probes', 'In progress', now - 38 * M, '', null, '', 'w9']
    ]
    snap.warnings = ['HARBOR-BOAT #604 · Worker quiet for 30m+', 'HARBOR-BOAT #629 · Worker quiet for 30m+']
    return snap
  }
  // xss
  const evil = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>" onclick="window.__xss=3'
  snap.meta[dev].display = 'Dev ' + evil
  snap.chats[dev] = [
    ['tok-dev-home', 'Home', true, now - 2 * M],
    ['tok-dev-evil', 'Chat ' + evil, false, now - 1 * M],
    ['tok-dev-idle', 'Idle ' + evil, false, now - 3 * H]
  ]
  snap.panes = [[dev, 'p-e1', true, 'Chat ' + evil]]
  const it = item(dev, 901, 'waiting', 'Item ' + evil, { waitAt: now - 5 * M, note: 'Note ' + evil, links: [{ id: 'wx1', startedAt: now - 3 * M, settledAt: null, state: 'working' }] })
  it[5] = 'tok-dev-evil'
  snap.items = [it]
  snap.workers = [[dev, 901, 'Worker ' + evil, 'In progress', now - 3 * M, '', null, '', 'wx1']]
  return snap
}

test('hover card: wide 2-col relationship graph (no Bot col) vs narrow tree, live resize switch, 41 chats, multi-item #601 +2, Quiet 30m+, Unlinked, and parity', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-card-')
  try {
    await p.boot(richSnapshot(now, '41chats'), { width: 1200, height: 1000 })
    const cardSel = '#map .node[data-bot="id-harbor-boat"]'
    const beforeCards = await p.evalJs(`[...document.querySelectorAll('#map .node[data-bot]')].map(n => { const r = n.getBoundingClientRect(); return [n.dataset.bot, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] })`)
    await p.hover(cardSel + ' .face')
    await p.waitFor(`document.getElementById('peek')?.hidden === false`)
    await sleep(250)

    // Wide mode (1200px): 2-column graph (Chats -> Workers, NO Bot column), SVG lines, exact content
    const wide = await p.evalJs(`(() => {
      const pk = document.getElementById('peek');
      const heads = [...pk.querySelectorAll('.pk-rel-heads span')].map(e => e.textContent);
      const paths = [...pk.querySelectorAll('svg.pk-rel-svg path')];
      const workers = [...pk.querySelectorAll('.pk-rel-wk')].map(e => ({
        title: e.querySelector('.pk-wk-t')?.textContent || '',
        item: e.querySelector('.pk-wk-item')?.textContent || '',
        st: e.querySelector('.pk-wk-st')?.textContent || '',
        stCls: e.querySelector('.pk-wk-st')?.className || '',
        time: e.querySelector('.pk-wk-time')?.textContent || ''
      }));
      return {
        layout: pk.dataset.layout,
        heads,
        hasBotCol: !!pk.querySelector('.rel-bot-node,.rel-bot-col'),
        pathCount: paths.length,
        dashedCount: paths.filter(p => p.getAttribute('stroke-dasharray')).length,
        chats: [...pk.querySelectorAll('.pk-rel-cname')].map(e => e.textContent),
        hasDirect: !!pk.querySelector('.pk-rel-direct'),
        hasUnlinked: !!pk.querySelector('.pk-rel-unlinked'),
        idleSummary: pk.querySelector('.pk-idle-fold summary')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        hasWaits: pk.innerText.includes('Waits on') && pk.innerText.includes('#615'),
        hasOpen: pk.innerText.includes('Open items'),
        workers,
        rect: (() => { const r = pk.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } })()
      };
    })()`)
    assert.equal(wide.layout, 'graph')
    assert.deepEqual(wide.heads, ['Chats', 'Workers'])
    assert.equal(wide.hasBotCol, false, 'no Bot column in wide relationship diagram')
    assert.equal(wide.pathCount, 6, '5 workers + 1 answering-directly connector')
    assert.equal(wide.dashedCount, 2, '1 answering-directly + 1 unlinked dashed curve')
    assert.equal(wide.hasDirect, true, '0-worker answering chat shown')
    assert.equal(wide.hasUnlinked, true, 'unlinked worker grouped under Unlinked')
    assert.match(wide.idleSummary, /38 idle chats/)
    assert.equal(wide.hasWaits, true, 'Waits on preserved')
    assert.equal(wide.hasOpen, true, 'Open items preserved')
    const w1 = wide.workers.find((w: any) => w.title.includes('Refactor checkout'))
    const w2 = wide.workers.find((w: any) => w.title.includes('Harden webhook'))
    const w3 = wide.workers.find((w: any) => w.title.includes('Validate schema'))
    const w4 = wide.workers.find((w: any) => w.title.includes('Fix dark theme'))
    assert.equal(w1?.item, '#601 +2', 'multi-item badge uses state.js items[]')
    assert.equal(w1?.st, 'Running')
    assert.equal(w2?.st, 'Quiet 30m+')
    assert.ok(w2?.stCls.includes('st-quiet'))
    assert.equal(w3?.st, 'Failed')
    assert.equal(w4?.st, 'Done')
    assert.ok(wide.rect.l >= 0 && wide.rect.r <= 1200 && wide.rect.t >= 0 && wide.rect.b <= 1000, 'fits in viewport: ' + JSON.stringify(wide.rect))

    // Expanding idle chats fold does not close #peek
    await p.press('#peek .pk-idle-fold summary')
    await sleep(100)
    assert.equal(await p.evalJs(`!document.getElementById('peek').hidden && document.querySelector('#peek .pk-idle-fold')?.open === true`), true)

    // Zero layout shift on bot cards
    const afterCards = await p.evalJs(`[...document.querySelectorAll('#map .node[data-bot]')].map(n => { const r = n.getBoundingClientRect(); return [n.dataset.bot, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] })`)
    // (That card and those it talks with come a little closer to be read, each about its own middle.)
    const mid = (r: any) => [r[1] + r[3] / 2, r[2] + r[4] / 2], own = (r: any) => ['id-harbor-boat', 'id-harbor-mgr'].includes(r[0])
    assert.deepEqual(afterCards.filter((r: any) => !own(r)), beforeCards.filter((r: any) => !own(r)), 'other bot cards moved 0px when hover card opened')
    afterCards.filter(own).forEach((r: any, k: number) => mid(r).forEach((v, i) => assert.ok(Math.abs(v - mid(beforeCards.filter(own)[k])[i]) <= 1.5, r[0] + ' stays in place')))

    // Resize narrow while open -> switches immediately to Tree with same content
    await p.size(640, 900) // The narrow map still uses a tree.
    // The card stands elsewhere now, and the hover card with it: the pointer goes along, or it would rightly close.
    await sleep(60); await p.mouse('mouseMoved', ...await p.evalJs(`(() => { const r = document.getElementById('peek').getBoundingClientRect(); return [r.left + 20, r.top + 12] })()`))
    await sleep(300)
    const narrow = await p.evalJs(`(() => {
      const pk = document.getElementById('peek');
      return {
        hidden: pk.hidden,
        layout: pk.dataset.layout,
        hasTree: !!pk.querySelector('.pk-tree-list'),
        chats: [...pk.querySelectorAll('.pk-tc-name')].map(e => e.textContent),
        workers: [...pk.querySelectorAll('.pk-tree-wbtn .pk-wk-t')].map(e => e.textContent),
        hasUnlinked: !!pk.querySelector('.pk-tree-unlinked-h'),
        idleOpen: !!pk.querySelector('.pk-idle-fold')?.open,
        rightOver: pk.getBoundingClientRect().right - innerWidth
      };
    })()`)
    assert.equal(narrow.hidden, false, 'peek stays open across resize')
    assert.equal(narrow.layout, 'tree')
    assert.equal(narrow.hasTree, true)
    assert.deepEqual(narrow.chats, wide.chats, 'same chats in tree and graph')
    assert.equal(narrow.workers.length, 5, 'same 5 workers in tree and graph')
    assert.equal(narrow.hasUnlinked, true)
    assert.equal(narrow.idleOpen, true, 'idle fold open state preserved across resize')
    assert.ok(narrow.rightOver <= 0, 'fits inside 800px viewport')

    // Wide again: the graph. (The list became the map under the pointer, so the card is pointed at once more.)
    await p.size(1600, 900); await sleep(250); await p.rest(); await p.mouse('mouseMoved', 3, 3); await sleep(300)
    await p.hover('#map .node[data-bot="id-harbor-boat"] .face', .3, .5); await sleep(500)
    assert.equal(await p.evalJs(`document.getElementById('peek').dataset.layout`), 'graph')
    assert.equal(await p.evalJs(`document.querySelectorAll('#peek svg.pk-rel-svg path').length`), 6)
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: bottom bot card 0.4s hover + click opens Details (never chat), zero overlap with card face, and 5/9 scrolls internally', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-bottom-')
  try {
    await p.boot(richSnapshot(now, '5/9'), { width: 1200, height: 1000 })
    const sel = '#map .node[data-bot="id-harbor-boat"] .face'
    await p.hover(sel, .3, .5)
    await sleep(450)
    const state = await p.evalJs(`(() => {
      const pk = document.getElementById('peek'), nd = document.querySelector('#map .node[data-bot="id-harbor-boat"]');
      const pr = pk.getBoundingClientRect(), nr = nd.getBoundingClientRect(), sc = pk.querySelector('.pk-scroll');
      const overlapX = Math.max(0, Math.min(pr.right, nr.right) - Math.max(pr.left, nr.left));
      const overlapY = Math.max(0, Math.min(pr.bottom, nr.bottom) - Math.max(pr.top, nr.top));
      return {
        open: !pk.hidden,
        overlapPx: +Math.min(overlapX, overlapY).toFixed(1),
        inViewport: pr.top >= 0 && pr.bottom <= innerHeight && pr.left >= 0 && pr.right <= innerWidth,
        scrollsInternally: !!sc && sc.scrollHeight > sc.clientHeight
      };
    })()`)
    assert.equal(state.open, true, 'peek opened after 0.45s hover')
    assert.ok(state.overlapPx <= 1, 'hover card does not cover bot card clickable face: overlap ' + state.overlapPx + 'px')
    assert.equal(state.inViewport, true, '5/9 hover card stays strictly inside viewport')
    assert.equal(state.scrollsInternally, true, '5/9 hover card scrolls internally inside .pk-scroll')

    // Click the exact hovered point on the bottom bot card after 0.45s -> must open Details, NOT openChat
    const [x, y] = await p.at(sel, .3, .5)
    await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
    await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
    await sleep(300)
    const afterClick = await p.evalJs(`({
      detailOpen: !document.getElementById('detail').classList.contains('empty'),
      selected: ui.selected,
      chatReqs: window.__reqs.filter(r => r[0] === 'openChat').length
    })`)
    assert.equal(afterClick.detailOpen, true, 'clicking bottom card after 0.45s hover opens Details')
    assert.equal(afterClick.selected, 'id-harbor-boat')
    assert.equal(afterClick.chatReqs, 0, 'must NOT accidentally trigger openChat')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: read-only web view hides open-chat buttons and arrows while keeping Details, and untrusted HTML tags never execute (XSS)', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-sec-')
  try {
    // 1. XSS test in both graph (1200px) and tree (640px) modes
    await p.boot(richSnapshot(now, 'xss'), { width: 1200, height: 1000 })
    await p.hover('#map .node[data-bot="id-harbor-boat"] .face')
    await p.waitFor(`document.getElementById('peek')?.hidden === false`)
    await p.press('#peek .pk-idle-fold summary')
    await sleep(100)
    const xssWide = await p.evalJs(`({
      ran: window.__xss ?? null,
      imgs: document.querySelectorAll('#peek img:not(.bav)').length,
      scripts: document.querySelectorAll('#peek script').length,
      text: document.getElementById('peek').innerText
    })`)
    assert.equal(xssWide.ran, null, 'no XSS executed in graph mode')
    assert.equal(xssWide.imgs, 0, 'no injected img tags in graph mode')
    assert.equal(xssWide.scripts, 0, 'no injected script tags in graph mode')
    assert.ok(xssWide.text.includes('<img src=x onerror='), 'raw tag shown safely as text')

    await p.size(640, 800)
    await sleep(250)
    const xssNarrow = await p.evalJs(`({
      layout: document.getElementById('peek').dataset.layout,
      ran: window.__xss ?? null,
      imgs: document.querySelectorAll('#peek img:not(.bav)').length,
      scripts: document.querySelectorAll('#peek script').length
    })`)
    assert.equal(xssNarrow.layout, 'tree')
    assert.equal(xssNarrow.ran, null, 'no XSS executed in tree mode')
    assert.equal(xssNarrow.imgs, 0)
    assert.equal(xssNarrow.scripts, 0)

    // 2. Read-only web view test
    await p.boot(richSnapshot(now, '3/5'), { width: 1200, height: 1000 })
    await p.evalJs(`document.documentElement.classList.add('bc-web'); window.orca.web = { readOnly: true }; 0`)
    await p.hover('#map .node[data-bot="id-harbor-boat"] .face')
    await p.waitFor(`document.getElementById('peek')?.hidden === false`)
    const ro = await p.evalJs(`(() => {
      const pk = document.getElementById('peek');
      return {
        openChatBtns: pk.querySelectorAll('.pk-chat,[data-act="chat"]').length,
        workerBtns: pk.querySelectorAll('[data-act="worker"]').length,
        arrows: pk.querySelectorAll('.pk-arr').length,
        hasDetails: !!pk.querySelector('.pk-det'),
        hasChats: pk.querySelectorAll('.pk-rel-chat').length,
        hasWorkers: pk.querySelectorAll('.pk-rel-wk').length
      };
    })()`)
    assert.equal(ro.openChatBtns, 0, 'no Open chat buttons in read-only web view')
    assert.equal(ro.workerBtns, 0, 'no openWorker buttons in read-only web view')
    assert.equal(ro.arrows, 0, 'no external arrows in read-only web view')
    assert.equal(ro.hasDetails, true, 'Details button remains available')
    assert.equal(ro.hasChats, 3, 'chats still visible in read-only view')
    assert.equal(ro.hasWorkers, 5, 'workers still visible in read-only view')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: with the pointer in it, workers that start and end never close it, turn it to the other side or move a card', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-live-')
  const idle = richSnapshot(now, '0/0'), busy = richSnapshot(now, '3/5')
  const live = (s: any) => p.evalJs(`__live(${JSON.stringify({ chats: s.chats, panes: s.panes, items: s.items, workers: s.workers, unlinked: s.unlinked || [] })});0`)
  const read = () => p.evalJs(`(() => { const e = document.getElementById('peek'), r = e.getBoundingClientRect(), n = document.querySelector('#map .node[data-bot="id-harbor-boat"]').getBoundingClientRect()
    return { open: !e.hidden && !peekShut, above: r.top < n.top, over: Math.min(r.bottom, n.bottom) - Math.max(r.top, n.top), out: Math.max(-r.top, r.bottom - innerHeight), l: r.left, t: r.top, w: r.width, h: r.height,
      cards: JSON.stringify([...document.querySelectorAll('.node[data-bot]')].map(x => { const q = x.getBoundingClientRect(); return [q.left, q.top, q.width, q.height].map(v => Math.round(v * 10)) })) } })()`)
  try {
    for (const [width, height] of [[640, 900], [640, 760], [1200, 1000], [1200, 800]]) {
      const at = width + 'x' + height
      await p.boot(idle, { width, height })
      await p.evalJs(`document.querySelector('#map .node[data-bot="id-harbor-boat"] .face').scrollIntoView({ block: 'nearest' });0`)
      await p.hover('#map .node[data-bot="id-harbor-boat"] .face')
      await p.waitFor(`document.getElementById('peek')?.hidden === false`)
      await sleep(250)
      const a = await read()
      // to the end of the hover card that is far from the bot's card
      const far = (s: any): [number, number] => [s.l + s.w / 2, s.above ? s.t + 6 : s.t + s.h - 6]
      for (let i = 1; i <= 6; i++) await p.mouse('mouseMoved', a.l + a.w / 2, (a.above ? a.t + a.h - 6 : a.t + 6) + (far(a)[1] - (a.above ? a.t + a.h - 6 : a.t + 6)) * i / 6)
      await live(busy); await sleep(500)
      const b = await read()
      assert.equal(b.open, true, at + ': a worker that starts closes it')
      await p.mouse('mouseMoved', ...far(b)); await sleep(60)
      await live(idle); await sleep(500)
      const c = await read()
      assert.equal(c.open, true, at + ': a worker that ends closes it')
      for (const s of [b, c]) {
        assert.equal(s.above, a.above, at + ': side')
        assert.ok(s.over <= 1 && s.out <= 0.5, at + ': over the card or out of view ' + s.over + ' ' + s.out)
        assert.equal(s.cards, a.cards, at + ': cards moved')
      }
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: Esc closes it for good: neither the bot card that was under it nor its own bot opens by itself; the next move does', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-esc-')
  const open = () => p.evalJs(`(() => { const e = document.getElementById('peek'); return e && !e.hidden ? e.dataset.bot : null })()`)
  try {
    await p.boot(richSnapshot(now, '41chats'), { width: 1200, height: 1000 })
    const face = '#map .node[data-bot="id-harbor-boat"] .face'
    await p.hover(face); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(250)
    // a place inside the hover card with another bot's card under it
    const at = await p.evalJs(`(() => { const e = document.getElementById('peek'), r = e.getBoundingClientRect(); for (let y = r.top + 8; y < r.bottom - 8; y += 12) for (let x = r.left + 8; x < r.right - 8; x += 12) {
      const under = document.elementsFromPoint(x, y).find(q => !e.contains(q))?.closest('.node[data-bot]'); if (under && !['id-harbor-boat', 'ME'].includes(under.dataset.bot)) return [x, y, under.dataset.bot] } return null })()`)
    assert.ok(at, 'the hover card lies over another card')
    const r = await p.evalJs(`(() => { const r = document.getElementById('peek').getBoundingClientRect(), n = document.querySelector('${face}').getBoundingClientRect(); return [n.left + n.width / 2, r.top < n.top ? r.bottom - 6 : r.top + 6] })()`)
    for (let i = 0; i <= 8; i++) await p.mouse('mouseMoved', r[0] + (at[0] - r[0]) * i / 8, r[1] + (at[1] - r[1]) * i / 8)
    await sleep(100); assert.equal(await open(), 'id-harbor-boat')
    await p.key('Escape'); await sleep(900)
    assert.equal(await open(), null, 'the card under it opened by itself')
    await p.mouse('mouseMoved', at[0] + 1, at[1]); await sleep(600); assert.equal(await open(), null, 'a hand at rest opened it')
    await p.mouse('mouseMoved', at[0] + 3, at[1]); await p.waitFor(`document.getElementById('peek')?.hidden === false`)
    assert.equal(await open(), at[2], 'the next move opens it')
    // the focus was in it (a press on "idle chats"): back to the bot's card, closed
    await p.mouse('mouseMoved', 3, 3); await sleep(500)
    await p.hover(face); await p.waitFor(`document.getElementById('peek')?.dataset.bot === 'id-harbor-boat' && !document.getElementById('peek').hidden`); await sleep(250)
    await p.press('#peek .pk-idle-fold summary'); await sleep(100)
    await p.key('Escape'); await sleep(900)
    assert.equal(await open(), null, 'focus back on the bot opened it again')
    assert.equal(await p.evalJs(`document.activeElement.closest('.node')?.dataset.bot`), 'id-harbor-boat')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

// A bot with chats A and B, each with workers; `live` posts what changed.
function pressSnap(now: number, order = ['A', 'B'], workers = 2, extra: any = {}) {
  const snap = team(now), dev = 'id-harbor-boat'
  snap.chats[dev] = order.map((k, i) => ['tok-' + k, 'Chat ' + k, false, now - (i + 1) * M])
  snap.busyChats = { [dev]: order.filter(k => k !== extra.idle).map(k => 'tok-' + k) }
  snap.items = []; snap.workers = []
  order.filter(k => k !== extra.idle).forEach(k => { for (let i = 0; i < workers; i++) {
    const id = 'w' + k + i, n = (k === 'A' ? 610 : 620) + i, done = extra.done === id
    const it: any = item(dev, n, done ? 'done' : 'in_progress', 'Item ' + n, { updatedAt: now, closedAt: done ? now : 0, links: [{ id, startedAt: now - 5 * M, settledAt: done ? now : null, state: done ? 'completed' : 'working' }] })
    it[5] = 'tok-' + k; snap.items.push(it)
    snap.workers.push([dev, n, 'Worker ' + id, done ? 'Completed' : 'In progress', now - 5 * M, '', done ? now : null, done ? 'ended' : '', id])
  } })
  return snap
}
// (the list of chats itself comes with a whole read, not with live posts)
const liveOf = (p: any, s: any) => p.evalJs(`data.chats = ${JSON.stringify(s.chats)}; __live(${JSON.stringify({ busyChats: s.busyChats, items: s.items, workers: s.workers, unlinked: [] })});0`)
const CHAT = (k: string) => `#peek .pk-btn[data-act="chat"][data-token="tok-${k}"]`
const FOCUS = `(() => { const e = document.getElementById('peek'), a = document.activeElement; return !e.hidden && !peekShut && e.contains(a) ? (a.querySelector('.pk-rel-cname,.pk-tc-name,.pk-wk-t')?.textContent || a.className || a.tagName) : 'lost' })()`

test('hover card: the keyboard focus stays on the same chat or worker when live data draws it again; gone: inside it, open', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-focus-')
  try {
    for (const width of [640, 1200]) {
      await p.boot(pressSnap(now), { width, height: 1000 })
      // the pointer rests on the map's edge: over the map the ring does not turn (a turning ring opens no hover card)
      const edge = await p.evalJs(`(() => { const r = document.getElementById('map').getBoundingClientRect(); return [r.left + 3, Math.min(innerHeight - 8, r.bottom - 8)] })()`)
      await p.mouse('mouseMoved', edge[0] + 1, edge[1]); await p.mouse('mouseMoved', edge[0], edge[1])
      const begin = async (sel: string) => {
        await p.evalJs(`document.activeElement?.blur?.();0`); await sleep(500); await liveOf(p, pressSnap(now)); await sleep(100)
        await p.evalJs(`document.querySelector('#map .node[data-bot="id-harbor-boat"] .face').focus({ focusVisible: true });0`)
        await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(250)
        await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).focus();0`)
      }
      const WB1 = '#peek .pk-btn[data-id="wB1"]'
      for (const [name, sel, to, want] of [
        ['more workers', CHAT('B'), pressSnap(now, ['A', 'B'], 3), 'Chat B'],
        ['another order', CHAT('B'), pressSnap(now, ['B', 'A']), 'Chat B'],
        ['a worker, another order', WB1, pressSnap(now, ['B', 'A'], 3), 'Worker wB1'],
        ['its worker is done', WB1, pressSnap(now, ['A', 'B'], 2, { done: 'wB1' }), 'Worker wB1'],
        ['its chat went idle', CHAT('B'), pressSnap(now, ['A', 'B'], 2, { idle: 'B' }), 'SUMMARY'],
        ['its chat is gone', CHAT('B'), pressSnap(now, ['A']), 'pk-det'],
        ['its worker is gone', WB1, pressSnap(now, ['A', 'B'], 1), 'pk-det']
      ] as [string, string, any, string][]) {
        await begin(sel); await liveOf(p, to); await sleep(500)
        assert.equal(await p.evalJs(FOCUS), want, width + ': ' + name)
      }
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: a press during which live data comes still counts, for what was pressed; however it ends, the card is drawn again', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-press-')
  const more = pressSnap(now, ['B', 'A'], 3), shown = () => p.evalJs(`document.querySelectorAll('#peek [data-act="worker"]').length`)
  const opened = () => p.evalJs(`__reqs.filter(r => r[0] === 'openChat' || r[0] === 'openWorker' || r[0] === 'openItem').map(r => JSON.stringify(r)).join()`)
  // 0.15.7: rows wait until the pointer leaves the card (to its bot: it stays open); the heading counts them at once
  const head = () => p.evalJs(`document.querySelector('#peek .pk-rel-heads>span:last-child,#peek .pk-sec-lbl>span:last-child').textContent`), away = async () => { await p.hover('#map .node[data-bot="id-harbor-boat"] .face'); await sleep(150) }
  const down = async () => { // open the hover card with the mouse, go to chat B in it and press
    await p.mouse('mouseMoved', 3, 3); await sleep(500); await liveOf(p, pressSnap(now)); await sleep(100)
    await p.hover('#map .node[data-bot="id-harbor-boat"] .face'); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(250)
    const [x, y] = await p.hover(CHAT('B')); await sleep(60); assert.equal(await shown(), 4)
    await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); return [x, y]
  }
  const up = (x: number, y: number) => p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
  try {
    await p.boot(pressSnap(now), { width: 1200, height: 1000 })
    let [x, y] = await down()
    await liveOf(p, pressSnap(now, ['B', 'A'], 1)); await liveOf(p, more); await sleep(200)
    assert.equal(await shown(), 4, 'drawn under a press'); assert.equal(await opened(), '')
    await up(x, y); await sleep(200)
    const got = await opened()
    assert.ok(got.includes('openChat') && got.includes('tok-B') && !got.includes('tok-A') && !got.includes('openWorker'), 'pressed chat B: ' + got)
    await p.evalJs(`__reqs.length = 0;0`)
    // (the toast of that press may lie over the foot of a card that stands low)
    await p.waitFor(`document.getElementById('toast').hidden`, 8000)
    // let go on another place of the hover card: nothing opens, the last data shows
    ;[x, y] = await down(); await liveOf(p, more); const h = await p.at('#peek .pk-foot', .5, .5)
    await p.mouse('mouseMoved', h[0], h[1], { button: 'left', buttons: 1 }); await up(h[0], h[1]); await sleep(250)
    assert.match(await head(), /2 new$/, 'let go beside it'); await away(); assert.equal(await shown(), 6, 'let go beside it'); assert.equal(await opened(), '')
    // cancelled, the window left, or a release that never came and the mouse moves without a button
    for (const [name, end] of [
      ['pointercancel', () => p.evalJs(`document.querySelector(${JSON.stringify(CHAT('B'))}).dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));0`)],
      ['blur', () => p.evalJs(`dispatchEvent(new Event('blur'));0`)],
      ['no release', () => p.mouse('mouseMoved', x + 2, y)]
    ] as [string, () => Promise<any>][]) {
      ;[x, y] = await down(); await liveOf(p, more); await sleep(100); assert.equal(await shown(), 4, name + ': held')
      await end(); await sleep(250); assert.match(await head(), /2 new$/, name + ': still held back'); await away(); assert.equal(await shown(), 6, name + ': still held back')
      await up(3, 3); await sleep(50); await p.evalJs(`__reqs.length = 0;0`)
    }
    // let go outside: it closes, and the next one opens with the last data and follows
    ;[x, y] = await down(); await liveOf(p, more); await p.mouse('mouseMoved', 3, 3, { button: 'left', buttons: 1 }); await up(3, 3); await sleep(700)
    assert.equal(await p.evalJs(`document.getElementById('peek').hidden`), true); assert.equal(await opened(), '')
    await p.hover('#map .node[data-bot="id-harbor-boat"] .face'); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(250)
    assert.equal(await shown(), 6); await liveOf(p, pressSnap(now)); await sleep(150); assert.equal(await shown(), 4, 'follows again')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

// ---- Many ended workers: thirty Done rows must not push the chat and the running ones away ----
type Chat = { k: string, on?: boolean, done?: number, run?: number, quiet?: number, fail?: number }
// Ended ones end one by one, i minutes ago; every third is Stopped. k0..: one item each, in the chat's token.
function manySnap(now: number, chats: Chat[], unlinked = 0) {
  const snap: any = team(now), dev = 'id-harbor-boat'
  snap.chats[dev] = chats.map((c, i) => ['tok-' + c.k, 'Chat ' + c.k, false, now - (i + 1) * M])
  snap.busyChats = { [dev]: chats.filter(c => c.on).map(c => 'tok-' + c.k) }; snap.items = []; snap.workers = []
  let n = 500
  for (const c of chats) for (const [kind, count] of [['done', c.done], ['run', c.run], ['quiet', c.quiet], ['fail', c.fail]] as [string, number][]) for (let i = 0; i < (count || 0); i++) {
    const id = c.k + '-' + kind + i, live = kind === 'run' || kind === 'quiet', end = live ? null : now - (i + 1) * 10 * M, num = n++
    const it: any = item(dev, num, 'in_progress', 'Item ' + num, { updatedAt: now, links: [{ id, startedAt: now - 9 * H, settledAt: end, state: live ? 'working' : kind === 'fail' ? 'failed' : 'completed', report: live ? '' : 'Report ' + id }] })
    it[5] = 'tok-' + c.k; snap.items.push(it)
    snap.workers.push([dev, num, 'Item ' + num, live ? 'In progress' : kind === 'fail' ? 'Failed' : i % 3 === 2 ? 'Stopped' : 'Completed', now - 9 * H, live ? 'Task ' + id : 'Report ' + id, end, live ? '' : 'ended', id])
    if (kind === 'quiet') snap.warnings.push(`HARBOR-BOAT #${num} · Worker quiet for 30m+`)
  }
  for (let i = 0; i < unlinked; i++) snap.workers.push([dev, 900 + i, 'No item ' + i, 'Completed', now - 9 * H, 'Report u' + i, now - (i + 1) * 10 * M - 1, 'ended', 'u-done' + i])
  return snap
}
const putMany = (p: any, s: any) => p.evalJs(`data.chats = ${JSON.stringify(s.chats)}; __live(${JSON.stringify({ busyChats: s.busyChats, items: s.items, workers: s.workers, warnings: s.warnings, unlinked: s.unlinked || [] })});0`)
// What shows: per chat (or Unlinked) its rows' titles and states, its fold; the idle fold's chats
const MANY = `(() => {
  const p = document.getElementById('peek'); if (p.hidden) return null
  const see = e => e.checkVisibility({ contentVisibilityAuto: true }), rows = e => [...e.querySelectorAll('.pk-wk-l1')]
  const groups = [...p.querySelectorAll('.pk-rel-row,.pk-tree-chat')].map(g => ({
    name: g.querySelector('.pk-rel-cname,.pk-tc-name')?.textContent || 'Unlinked',
    states: rows(g).filter(r => !r.closest('.pk-done-fold')).map(r => r.parentElement.querySelector('.pk-wk-st').textContent),
    subs: rows(g).filter(r => !r.closest('.pk-done-fold')).map(r => r.parentElement.querySelector('.pk-wk-sub')?.textContent || ''),
    fold: g.querySelector('.pk-done-fold summary')?.innerText.replace(/[^+\\w ]/g, '').trim() || '', open: !!g.querySelector('.pk-done-fold')?.open, all: rows(g).filter(see).length }))
  const idle = [...p.querySelectorAll('.pk-idle-list>.pk-idle-row,.pk-idle-list>li>.pk-idle-row')].map(e => e.querySelector('.t').textContent + ' ' + (e.closest('li').nextElementSibling?.querySelector('summary')?.textContent.replace(/[^+\\w ]/g, '') || '')).map(s => s.trim())
  return { groups, idle, shown: groups.reduce((a, g) => a + g.states.length, 0), lines: p.querySelectorAll('.pk-rel-svg path').length, box: p.offsetHeight }
})()`
const DEVFACE = '#map .node[data-bot="id-harbor-boat"] .face'
async function openMany(p: any, s: any) {
  await p.mouse('mouseMoved', 3, 3); await sleep(500); await putMany(p, s); await sleep(80)
  await p.hover(DEVFACE); await p.waitFor(`document.getElementById('peek')?.hidden === false`); await sleep(120)
  return p.evalJs(MANY)
}

test('hover card: up to 10 workers show; beyond it the longest ended fold into "+N done", never a running, quiet or failed one; idle chats keep theirs', { skip: !hasChrome, timeout: 90000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-many-')
  try {
    for (const [width, height] of [[640, 844], [1200, 1000], [2128, 1400]]) {
      await p.boot(manySnap(now, [{ k: 'A', on: true, done: 9 }]), { width, height })
      const at = (s: string) => width + ': ' + s
      for (const [name, chats, un, shown, folds, idle] of [
        ['9', [{ k: 'A', on: true, done: 9 }], 0, 9, [''], []],
        ['10', [{ k: 'A', on: true, done: 9, run: 1 }], 0, 10, [''], []],
        ['11', [{ k: 'A', on: true, done: 10, run: 1 }], 0, 10, ['+1 done'], []],
        ['30, none running', [{ k: 'A', on: true, done: 30 }], 0, 10, ['+20 ended'], []],
        ['30 and 1', [{ k: 'A', on: true, done: 30, run: 1 }], 0, 10, ['+21 ended'], []],
        ['30 and 5', [{ k: 'A', on: true, done: 30, run: 3, quiet: 1, fail: 1 }], 0, 10, ['+25 ended'], []],
        ['12 running', [{ k: 'A', on: true, run: 12 }], 0, 12, [''], []],
        ['12 running, 4 done, an idle chat with 3', [{ k: 'B', done: 3 }, { k: 'A', on: true, run: 12, done: 4 }], 0, 12, ['+4 ended'], ['Chat B +3 ended']],
        ['many chats and Unlinked', [{ k: 'C', done: 3 }, { k: 'A', on: true, done: 8, run: 1 }, { k: 'E' }, { k: 'B', on: true, done: 2, run: 5, fail: 2 }], 4, 10, ['+7 ended', '+1 done', '+4 done'], ['Chat C +3 ended', 'Chat E']]
      ] as [string, Chat[], number, number, string[], string[]][]) {
        const got = await openMany(p, manySnap(now, chats, un)); assert.ok(got, at(name))
        assert.equal(got.shown, shown, at(name) + ' ' + JSON.stringify(got)); assert.deepEqual(got.groups.map((g: any) => g.fold), folds, at(name)); assert.deepEqual(got.idle, idle, at(name))
        for (const g of got.groups) { // running, quiet, failed, then the ended
          const rank = g.states.map((s: string) => ['Running', 'Quiet 30m+', 'Failed'].indexOf(s)).map((r: number) => r < 0 ? 3 : r)
          assert.deepEqual(rank, [...rank].sort(), at(name))
        }
        if (width >= 960) assert.equal(got.lines, got.groups.reduce((a: number, g: any) => a + (g.states.length || (g.fold ? 0 : 1)) + (g.fold ? 1 : 0), 0), at(name) + ': one line a row, one a fold')
        // The first screen: working chats at the top of their workers, and what runs (12 rows do not fit)
        const first = await p.evalJs(`(() => { const s = document.querySelector('#peek .pk-scroll').getBoundingClientRect(), see = e => { const r = e.getBoundingClientRect(); return r.top >= s.top - 1 && r.bottom <= s.bottom + 1 }
          const g = document.querySelector('#peek .pk-rel-row,#peek .pk-tree-chat'), c = g.querySelector('.pk-rel-chat,.pk-tree-cbtn'), w = g.querySelector('.pk-rel-wk,.pk-tree-wbtn')
          return { chat: see(c) && /Working|Answering/.test(c.textContent), row: !w || see(w), gap: w && c.matches('.pk-rel-chat') ? Math.abs(w.getBoundingClientRect().top - c.getBoundingClientRect().top) : 0, run: [...document.querySelectorAll('#peek [data-act="worker"]')].filter(e => !e.querySelector('.st-done,.st-failed') && !see(e)).length } })()`)
        assert.ok(first.chat && first.row && first.gap < 1, at(name) + ': the working chat first, level with its first worker ' + JSON.stringify(first))
        // Only the two-column graph has room for all ten workers at once.
        if (!name.startsWith('12') && width >= 960) assert.equal(first.run, 0, at(name) + ': every running worker shows at once')
      }
      // Newest ended first: the ones that show ended last
      const g = (await openMany(p, manySnap(now, [{ k: 'A', on: true, done: 30, run: 1 }]))).groups[0]
      assert.deepEqual(g.subs.slice(1), Array.from({ length: 9 }, (_, i) => '· Report A-done' + i), at('the last ended show'))
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: "+N done" opens all of that chat by mouse and keyboard, folds no other chat, stays open and in place through live data, and starts closed again', { skip: !hasChrome, timeout: 90000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-fold-')
  const chats = (run = 1, done = 14): Chat[] => [{ k: 'A', on: true, done, run }, { k: 'B', on: true, done: 13, run: 1 }]
  const FOLD = (k: string) => `#peek .pk-done-fold[data-fold="done tok-${k}"]`
  const press = async (sel: string) => { await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'nearest' });0`); await sleep(60); await p.press(sel); await sleep(150) }
  try {
    for (const [width, height] of [[640, 844], [1200, 1000]]) {
      await p.boot(manySnap(now, chats()), { width, height })
      const was = await openMany(p, manySnap(now, chats())), rect = `(() => { const r = document.getElementById('peek').getBoundingClientRect(); return [r.left, r.top, r.right].map(Math.round) })()`
      const nodes = `[...document.querySelectorAll('.node')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round) + '' }).join('|')`
      const place = await p.evalJs(rect), cards = await p.evalJs(nodes)
      await press(FOLD('A') + '>summary')
      let got = await p.evalJs(MANY)
      assert.ok(got, width + ': a press on the line closed the card'); assert.equal(got.groups[0].open, true); assert.equal(got.groups[0].all, 15, 'all of chat A'); assert.deepEqual(got.groups[1], was.groups[1], 'chat B as it was')
      assert.deepEqual(await p.evalJs(rect), place, 'the card moved'); assert.equal(await p.evalJs(nodes), cards, 'the map moved')
      assert.ok(await p.evalJs(`(() => { const l = document.querySelector(${JSON.stringify(FOLD('A'))} + ' .pk-done-list'); l.scrollTop = 90; return l.scrollHeight > l.clientHeight && l.clientHeight <= 204 })()`), 'it scrolls in a box of its own')
      // live data: another worker starts, one more ends
      // (0.15.7: under a resting pointer no row comes or goes; they come once it leaves the card, here to its bot)
      await putMany(p, manySnap(now, chats(2, 15))); await sleep(200); assert.equal((await p.evalJs(MANY)).groups[0].all, 15, 'nothing moved under the pointer')
      await p.hover('#map .node[data-bot="id-harbor-boat"] .face'); await sleep(200); got = await p.evalJs(MANY)
      assert.equal(got.groups[0].open, true, 'still open'); assert.equal(got.groups[1].open, false); assert.equal(got.groups[0].all, 17)
      assert.equal(await p.evalJs(`document.querySelector(${JSON.stringify(FOLD('A'))} + ' .pk-done-list').scrollTop`), 90, 'where it was scrolled')
      // a press on the line while data comes; then by keyboard
      await p.evalJs(`document.querySelector(${JSON.stringify(FOLD('A') + '>summary')}).scrollIntoView({ block: 'nearest' });0`); await sleep(60)
      const [x, y] = await p.hover(FOLD('A') + '>summary'); await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await putMany(p, manySnap(now, chats(1, 16))); await sleep(30); await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(200)
      assert.equal((await p.evalJs(MANY)).groups[0].open, false, 'closed by a press during which data came')
      await p.evalJs(`document.querySelector(${JSON.stringify(FOLD('A') + '>summary')}).focus();0`); await p.key('Enter'); await sleep(100)
      assert.equal((await p.evalJs(MANY)).groups[0].open, true, 'Enter'); await putMany(p, manySnap(now, chats(2, 16))); await sleep(120)
      assert.equal(await p.evalJs(`document.activeElement.dataset.k`), 'done tok-A', 'the focus stays on the line')
      // a chat stays in sight while its workers scroll, its lines with it
      await p.evalJs(`document.querySelector('#peek .pk-scroll').scrollTop = 120;0`); await sleep(120)
      assert.ok(await p.evalJs(`(() => { const s = document.querySelector('#peek .pk-scroll').getBoundingClientRect(), c = document.querySelector('#peek .pk-rel-chat,#peek .pk-tree-cbtn').getBoundingClientRect(); return c.top >= s.top - 1 && c.bottom < s.bottom })()`), 'the chat scrolled away')
      // opened again: closed
      got = await openMany(p, manySnap(now, chats())); assert.ok(got.groups.every((g: any) => !g.open), 'starts closed'); assert.deepEqual(got.groups, was.groups)
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: a running worker is named by its task, its item in the tip; an ended one, whose task the data does not say, by its item', { skip: !hasChrome, timeout: 30000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-name-')
  try {
    await p.boot(manySnap(now, [{ k: 'A', on: true, done: 1, run: 1 }]), { width: 1200 }); await openMany(p, manySnap(now, [{ k: 'A', on: true, done: 1, run: 1 }]))
    const rows = await p.evalJs(`[...document.querySelectorAll('#peek .pk-rel-wk')].map(e => [e.querySelector('.pk-wk-t').textContent, e.title.split('\\n')[0]])`)
    assert.deepEqual(rows, [['Task A-run0', 'Item 501'], ['Item 500', 'Open this worker in Orca (Worker A-done0)']])
  } finally { await p.close() }
})

function customWorkersSnap(now: number, chats: { k: string, on?: boolean, workers: [string, number][] }[], unlinked: { status: string, minsAgo: number }[] = []) {
  const snap: any = team(now), dev = 'id-harbor-boat'
  snap.chats[dev] = chats.map((c, i) => ['tok-' + c.k, 'Chat ' + c.k, false, now - (i + 1) * M])
  snap.busyChats = { [dev]: chats.filter(c => c.on).map(c => 'tok-' + c.k) }
  snap.items = []; snap.workers = []; snap.unlinked = []
  let n = 800
  for (const c of chats) {
    for (const [status, count] of c.workers) {
      for (let i = 0; i < count; i++) {
        const live = status === 'In progress'
        const id = `${c.k}-${status[0]}-${i}`, num = n++, end = live ? null : now - (i + 1) * 10 * M
        const it: any = item(dev, num, live ? 'in_progress' : 'done', 'Item ' + num, { updatedAt: now, links: [{ id, startedAt: now - 9 * H, settledAt: end, state: live ? 'working' : 'completed', report: live ? '' : 'Done ' + id }] })
        it[5] = 'tok-' + c.k; snap.items.push(it)
        snap.workers.push([dev, num, 'Item ' + num, status, now - 9 * H, live ? 'Run ' + id : 'Done ' + id, end, live ? '' : 'ended', id])
      }
    }
  }
  unlinked.forEach((u, i) => {
    if (u.status === 'In progress') {
      snap.unlinked.push(['u-live-' + i, dev, now - u.minsAgo * M])
    } else {
      snap.workers.push([dev, 950 + i, 'Unlinked ' + i, u.status, now - 9 * H, 'Done u' + i, now - u.minsAgo * M, 'ended', 'u-end-' + i])
    }
  })
  return snap
}

test('hover card: fold label says "+N ended" when Stopped is mixed in, and "+N done" when all folded are Done', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-ended-')
  try {
    for (const [width, height] of [[640, 844], [1200, 1000]]) {
      await p.boot(customWorkersSnap(now, [{ k: 'A', on: true, workers: [['Completed', 12]] }]), { width, height })
      // All Completed folded -> +2 done
      let got = await openMany(p, customWorkersSnap(now, [{ k: 'A', on: true, workers: [['Completed', 12]] }]))
      assert.deepEqual(got.groups.map((g: any) => g.fold), ['+2 done'], width + ': all done')
      // Mixed Completed + Stopped in folded -> +4 ended
      // Note: oldest workers fold first; place Stopped at older timestamps so they fold
      const mixSnap = customWorkersSnap(now, [{ k: 'A', on: true, workers: [['Completed', 10], ['Stopped', 4]] }])
      for (let i = 0; i < 4; i++) {
        const w = mixSnap.workers[10 + i]; w[6] = now - (30 + i) * 10 * M
        const it = mixSnap.items[10 + i]; it[6].links[0].settledAt = w[6]
      }
      got = await openMany(p, mixSnap)
      assert.deepEqual(got.groups.map((g: any) => g.fold), ['+4 ended'], width + ': mixed stopped')
      // All Stopped in folded -> +2 ended
      const stopSnap = customWorkersSnap(now, [{ k: 'A', on: true, workers: [['Completed', 10], ['Stopped', 2]] }])
      for (let i = 0; i < 2; i++) {
        const w = stopSnap.workers[10 + i]; w[6] = now - (30 + i) * 10 * M
        const it = stopSnap.items[10 + i]; it[6].links[0].settledAt = w[6]
      }
      got = await openMany(p, stopSnap)
      assert.deepEqual(got.groups.map((g: any) => g.fold), ['+2 ended'], width + ': all stopped')
      // Idle chat with mixed Completed + Stopped -> +2 ended
      const idleSnap = customWorkersSnap(now, [{ k: 'A', on: true, workers: [['In progress', 11]] }, { k: 'B', workers: [['Completed', 1], ['Stopped', 1]] }])
      got = await openMany(p, idleSnap)
      assert.deepEqual(got.idle, ['Chat B +2 ended'], width + ': idle mixed stopped')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: opening a fold scrolls inside the hover card so the first rows show, without scrolling the page', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-scroll-')
  try {
    for (const [width, height] of [[640, 844], [1200, 1000]]) {
      const snap = manySnap(now, [{ k: 'A', on: true, run: 9, done: 12 }])
      await p.boot(snap, { width, height })
      // Make page taller so we can prove the page itself is never scrolled
      await p.evalJs(`const sp = document.createElement('div'); sp.style.height = '1800px'; document.body.append(sp); window.scrollTo(0, 0); 0`)
      await openMany(p, snap)
      const before = await p.evalJs(`({
        wy: window.scrollY,
        dy: document.documentElement.scrollTop,
        sc: document.querySelector('#peek .pk-scroll')?.scrollTop || 0
      })`)
      // Click the fold summary directly (do not scrollIntoView first!)
      await p.evalJs(`document.querySelector('#peek .pk-done-fold > summary').click(); 0`)
      await sleep(120)
      const after = await p.evalJs(`(() => {
        const sc = document.querySelector('#peek .pk-scroll'), sr = sc.getBoundingClientRect();
        const rows = [...document.querySelectorAll('#peek .pk-done-list > li')];
        const vis = rows.filter(li => { const r = li.getBoundingClientRect(); return r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 }).length;
        return {
          open: !!document.querySelector('#peek .pk-done-fold')?.open,
          wy: window.scrollY,
          dy: document.documentElement.scrollTop,
          sc: sc.scrollTop,
          vis,
          total: rows.length
        };
      })()`)
      assert.equal(after.open, true, width + ': fold opened')
      assert.ok(after.sc > before.sc, width + ': hover card scrolled internally (' + before.sc + ' -> ' + after.sc + ')')
      assert.ok(after.vis >= 2, width + ': at least 2 newly revealed rows visible (got ' + after.vis + '/' + after.total + ')')
      assert.equal(after.wy, before.wy, width + ': window.scrollY unchanged')
      assert.equal(after.dy, before.dy, width + ': documentElement.scrollTop unchanged')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: Unlinked with a running worker sits above idle chats that only have ended workers', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-unlinked-')
  try {
    for (const [width, height] of [[640, 844], [1200, 1000]]) {
      const liveUnlinked = customWorkersSnap(now, [
        { k: 'Live', on: true, workers: [['In progress', 1]] },
        { k: 'EndedOnly', workers: [['Completed', 2]] }
      ], [{ status: 'In progress', minsAgo: 3 }])
      await p.boot(liveUnlinked, { width, height })
      let got = await openMany(p, liveUnlinked)
      assert.deepEqual(got.groups.map((g: any) => g.name), ['Chat Live', 'Unlinked', 'Chat EndedOnly'], width + ': running unlinked above ended-only chat')

      const endedUnlinked = customWorkersSnap(now, [
        { k: 'Live', on: true, workers: [['In progress', 1]] },
        { k: 'EndedOnly', workers: [['Completed', 2]] }
      ], [{ status: 'Completed', minsAgo: 5 }])
      await p.boot(endedUnlinked, { width, height })
      got = await openMany(p, endedUnlinked)
      assert.deepEqual(got.groups.map((g: any) => g.name), ['Chat Live', 'Chat EndedOnly', 'Unlinked'], width + ': ended-only unlinked stays below')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: pressing the same spot again after a fold auto-scrolls closes the fold instead of opening a worker (mouse until move/wheel, touch for a quick double-tap)', { skip: !hasChrome, timeout: 90000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-fold-again-')
  const snap = manySnap(now, [{ k: 'A', on: true, run: 9, done: 12 }])
  const openFoldAtBottom = async (width: number, height: number) => {
    await p.boot(snap, { width, height })
    await openMany(p, snap)
    // Position fold summary near the bottom of .pk-scroll so expanding it auto-scrolls
    return p.evalJs(`(() => {
      const s = document.querySelector('#peek details.pk-done-fold > summary');
      const sc = document.querySelector('#peek .pk-scroll');
      const sr = sc.getBoundingClientRect(), r = s.getBoundingClientRect();
      if (r.bottom > sr.bottom - 2) sc.scrollTop += r.bottom - sr.bottom + 4;
      const r2 = s.getBoundingClientRect();
      __reqs.length = 0;
      return [r2.left + r2.width * 0.3, r2.top + r2.height / 2];
    })()`)
  }
  const clickAt = async (x: number, y: number) => {
    await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
    await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 })
  }
  const tapAt = async (x: number, y: number) => {
    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await sleep(40)
    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const state = () => p.evalJs(`({
    open: !!document.querySelector('#peek details.pk-done-fold')?.open,
    hidden: document.getElementById('peek').hidden,
    opens: __reqs.filter(r => r[0] === 'openItem' || r[0] === 'openWorker').length
  })`)
  try {
    // Mouse at 1200 & 640: same spot without moving closes fold even after 800ms
    for (const [w, h] of [[1200, 1000], [640, 844]]) {
      let [x, y] = await openFoldAtBottom(w, h)
      await p.mouse('mouseMoved', x, y)
      await clickAt(x, y); await sleep(800)
      assert.equal((await state()).open, true, w + ': mouse first click opens')
      await clickAt(x, y); await sleep(200)
      let st = await state()
      assert.equal(st.open, false, w + ': mouse second click closes fold')
      assert.equal(st.hidden, false, w + ': mouse second click keeps peek open')
      assert.equal(st.opens, 0, w + ': mouse second click opens no item')

      // After moving mouse (>= 2px), clicking worker row opens it normally
      ;[x, y] = await openFoldAtBottom(w, h)
      await p.mouse('mouseMoved', x, y)
      await clickAt(x, y); await sleep(120)
      await p.mouse('mouseMoved', x + 5, y); await sleep(40)
      await clickAt(x + 5, y); await sleep(200)
      assert.equal((await state()).opens, 1, w + ': mouse after move opens worker normally')

      // After wheel scroll, clicking worker row opens it normally
      ;[x, y] = await openFoldAtBottom(w, h)
      await p.mouse('mouseMoved', x, y)
      await clickAt(x, y); await sleep(120)
      await p.wheel(x, y, 0, 10); await sleep(80)
      assert.equal(await p.evalJs('foldHold'), null, w + ': wheel cleared foldHold')
      const [wx, wy] = await p.evalJs(`(() => { const el = document.querySelector('#peek details.pk-done-fold .pk-done-list button'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [r.left + r.width * 0.5, r.top + r.height * 0.5] })()`)
      await clickAt(wx, wy); await sleep(200)
      assert.equal((await state()).opens, 1, w + ': mouse after wheel opens worker normally')
    }
    // Touch at 640: quick second tap (120ms) closes fold; late tap (600ms) opens worker row
    let [tx, ty] = await openFoldAtBottom(640, 844)
    await tapAt(tx, ty); await sleep(120)
    await tapAt(tx, ty); await sleep(200)
    let ts = await state()
    assert.equal(ts.open, false, 'touch quick double-tap closes fold')
    assert.equal(ts.opens, 0, 'touch quick double-tap opens no item')

    ;[tx, ty] = await openFoldAtBottom(640, 844)
    await p.mouse('mouseMoved', tx, ty)
    await tapAt(tx, ty); await sleep(600)
    assert.equal((await state()).hidden, false, 'touch delayed tap: peek still open')
    await tapAt(tx, ty); await sleep(200)
    assert.equal((await state()).opens, 1, 'touch delayed tap opens worker normally')

    // Keyboard Enter/Space on summary toggles normally
    await openFoldAtBottom(1200, 1000)
    await p.evalJs(`document.querySelector('#peek details.pk-done-fold > summary').focus(); 0`)
    await p.key('Enter'); await sleep(100)
    assert.equal((await state()).open, true, 'keyboard Enter opens')
    await p.key('Enter'); await sleep(100)
    assert.equal((await state()).open, false, 'keyboard Enter closes')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: sticky chat header stays opaque in dark and light themes at width 640 (resting, disabled, hovered)', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('bc-hover-opaque-')
  try {
    for (const theme of ['dark', 'light']) {
      const snap = manySnap(now, [{ k: 'A', on: true, run: 9, done: 5 }])
      await p.boot(snap, { width: 640, height: 844, theme })
      await openMany(p, snap)
      const check = async (label: string) => {
        const res = await p.evalJs(`(() => {
          const isOpaque = el => {
            if (!el) return { ok: true, missing: true };
            const cs = getComputedStyle(el);
            const alphaOf = c => {
              const m = /rgba?\\([^)]+\\)|color\\([^)]+\\)/.exec(c);
              if (!m) return 1;
              const s = m[0];
              if (s.includes('/')) return parseFloat(s.split('/')[1]);
              if (s.startsWith('rgba(')) return parseFloat(s.split(',')[3]);
              return 1;
            };
            const op = parseFloat(cs.opacity);
            const bgA = alphaOf(cs.backgroundColor);
            const bgImg = cs.backgroundImage;
            return { ok: op === 1 && (bgA === 1 || (bgImg && bgImg !== 'none')), op, bg: cs.backgroundColor, bgA, bgImg };
          };
          return isOpaque(document.querySelector('#peek .pk-tree-cbtn'));
        })()`)
        assert.equal(res.ok, true, `${theme} ${label}: ${JSON.stringify(res)}`)
      }
      await check('resting')
      const pos = await p.evalJs(`(() => { const r = document.querySelector('#peek .pk-tree-cbtn').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`)
      await p.mouse('mouseMoved', pos[0], pos[1]); await sleep(100)
      await check('hovered')
      await p.evalJs(`const c = document.querySelector('#peek .pk-tree-cbtn'); c.disabled = true; 0`)
      await check('disabled')
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})

test('hover card: undated working chats use the local time label in both layouts', { skip: !hasChrome }, async () => {
  const p = await openPanel('bc-hover-time-')
  try {
    const snap = richSnapshot(Date.now(), '1/1')
    snap.chats['id-harbor-boat'][0][3] = 0
    await p.boot(snap)
    const times = { en: 'just now', ko: '방금', ja: 'たった今', 'zh-CN': '刚刚', 'zh-TW': '剛剛', es: 'ahora mismo', fr: 'à l’instant', de: 'gerade eben', pt: 'agora', ru: 'только что', tr: 'şimdi' }
    for (const [lang, label] of Object.entries(times)) {
      const result = await p.evalJs(`(() => {
        I18.choose(${JSON.stringify(lang)})
        const f = peekFacts('id-harbor-boat')
        const time = (mode, selector) => {
          const el = document.createElement('div')
          el.innerHTML = peekHtml(f, mode)
          return el.querySelector(selector)?.textContent
        }
        return [I18.lang, time('graph', '.pk-rel-cago'), time('tree', '.pk-tc-ago')]
      })()`)
      assert.deepEqual(result, [lang, label, label])
    }
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})
