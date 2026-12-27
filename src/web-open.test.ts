// 0.15.2 "Open web view": the settings menu's item, what the worker does with a press, and who may ask. No real Orca
// window or Tailscale here: the CLI and the address are stand-ins.
// Reads from: web-open.mjs, worker.mjs, panel-helper.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { twoProjects } from './two-projects.ts'
import { putLayout } from './no-agy.ts'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, withPanel } from './panel-helper.ts'
import { identityFrom } from './web.mjs'
import { createWebOpener, servedAddress } from './web-open.mjs'
import { sharedHomeRank } from './web-side.mjs'
import { BOTS_DIR } from './paths.mjs'
import * as main from './worker.mjs'

const skip = { skip: !hasChrome && 'Chrome not installed' }
const URL_ = 'https://host-a.home.example.ts.net/'
const serve = (over: any = {}) => ({ TCP: { 443: { HTTPS: true } }, Web: { 'host-a.home.example.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47632' } } } }, ...over })
const mainWindow = (o: any = {}) => ({ windowKey: 'main', kind: 'main', focused: true, live: true, view: { activeWorkspace: { hostId: 'local', workspaceKey: 'folder:abc' } }, ...o })
const tabWindow = (id: string) => ({ windowKey: 'w-9', kind: 'tab', focused: false, live: true, view: { activeWorkspace: { hostId: 'local', workspaceKey: 'folder:abc' }, split: { activeTabId: id } } })

// Orca as the CLI shows it: windows and tabs, changed by the commands.
function fakeOrca(o: any = {}) {
  const calls: string[][] = [], windows = o.windows || [mainWindow()], tabs = o.tabs || []
  const run = async (args: string[]) => {
    calls.push(args); await sleep(5)
    const cmd = args.slice(0, 2).join(' ')
    if (o.fail === cmd) throw Error('Orca command failed')
    if (cmd === 'window list') return { windows }
    if (cmd === 'tab list') return { tabs }
    if (cmd === 'tab create') { tabs.push({ browserPageId: 'page-1', unifiedTabId: 'tab-1', url: args[args.indexOf('--url') + 1] }); return { browserPageId: 'page-1' } }
    if (cmd === 'tab show') return { tab: tabs.find((t: any) => t.browserPageId === args[3]) }
    if (cmd === 'tab move') { windows.push(tabWindow(args[args.indexOf('--tab') + 1])); return { windowKey: 'w-9' } }
    if (cmd === 'tab close') { tabs.splice(tabs.findIndex((t: any) => t.browserPageId === args[3]), 1); return {} }
    if (cmd === 'worktree ps') return { worktrees: [{ worktreeId: 'r::/far', hostId: 'ssh:x' }, { worktreeId: 'r::/here', hostId: 'local' }] }
    return {}
  }
  return { run, calls, tabs, windows, did: () => calls.filter(a => !['list', 'show', 'ps'].includes(a[1])).map(a => a.join(' ')) }
}
const opener = (orca: any, o: any = {}) => createWebOpener({ run: orca.run, address: async () => o.url ?? URL_, blocked: async () => o.why || '', saved: o.saved })

test('open web view: the address is the one Tailscale serves for this port over HTTPS, else none', () => {
  assert.equal(servedAddress(serve(), 47632), URL_)
  assert.equal(servedAddress(serve({ TCP: { 8443: { HTTPS: true } }, Web: { 'host-a.home.example.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47632' } } } } }), 47632), 'https://host-a.home.example.ts.net:8443/')
  for (const [name, s] of Object.entries({
    'another port': serve({ Web: { 'host-a.home.example.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } }),
    'another host behind it': serve({ Web: { 'host-a.home.example.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1.evil.com:47632' } } } } }),
    'only a path': serve({ Web: { 'host-a.home.example.ts.net:443': { Handlers: { '/x': { Proxy: 'http://127.0.0.1:47632' } } } } }),
    'no HTTPS': serve({ TCP: { 443: { HTTP: true } } }), 'not a tailnet name': serve({ Web: { 'evil.com:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47632' } } } } }),
    'nothing served': {}, 'no answer': null
  })) assert.equal(servedAddress(s as any, 47632), '', name)
})

test('open web view: one press makes a tab with the served address and moves it to its own window; the next press brings that window forward', async () => {
  const store: any = {}, saved = { get: async () => store.v, set: async (v: any) => { store.v = v } }, orca = fakeOrca(), w = opener(orca, { saved })
  const [a, b] = await Promise.all([w.open(), w.open()])
  assert.deepEqual([a, b], [{ ok: true, how: 'opened' }, { ok: true, how: 'opened' }])
  assert.deepEqual(orca.did(), [`tab create --url ${URL_} --worktree folder:abc`, 'tab move --tab tab-1 --new-window --focus'], 'two quick presses, one window')
  assert.deepEqual(await w.open(), { ok: true, how: 'focused' })
  assert.equal(orca.did().at(-1), 'window focus w-9'); assert.equal(orca.did().length, 3)
  // Orca's tab list can leave out a tab that has a window of its own; the ids it opened are kept, also over a restart.
  orca.tabs.length = 0
  for (const again of [w, opener(orca, { saved })]) assert.deepEqual(await again.open(), { ok: true, how: 'focused' })
  assert.equal(orca.did().length, 5)
  // The window was closed: a new one.
  orca.windows.length = 1; assert.equal((await w.open()).how, 'opened')
})

test('open web view: a tab the person keeps in the main window, or one on another page, is left alone', async () => {
  const own = { browserPageId: 'p-own', unifiedTabId: 'p-own', url: URL_ }, other = { browserPageId: 'p-x', unifiedTabId: 'p-x', url: 'https://github.com/' }
  const orca = fakeOrca({ tabs: [own, other], windows: [mainWindow(), tabWindow('p-x')] })
  assert.equal((await opener(orca).open()).how, 'opened')
  assert.ok(!orca.did().some(c => /p-own|p-x|window focus/.test(c)), orca.did().join('\n'))
})

test('open web view: which workspace holds the tab: the one on screen, a worktree by its id, never one of another host', async () => {
  const at = async (view: any) => { const orca = fakeOrca({ windows: [mainWindow({ view })] }); await opener(orca).open(); return orca.calls.find(a => a[1] === 'create')!.at(-1) }
  assert.equal(await at({ activeWorkspace: { hostId: 'local', workspaceKey: 'worktree:repo::/x/y' } }), 'id:repo::/x/y')
  assert.equal(await at({ activeWorkspace: { hostId: 'ssh:x', workspaceKey: 'folder:far' } }), 'id:r::/here')
  assert.equal(await at({}), 'id:r::/here')
})

test('open web view: a failed step says so and leaves no tab behind; where it cannot open, Orca is not asked', async () => {
  const orca = fakeOrca({ fail: 'tab move' })
  assert.deepEqual(await opener(orca).open(), { ok: false, reason: 'failed' })
  assert.deepEqual(orca.tabs, []); assert.equal(orca.did().at(-1), 'tab close --page page-1')
  for (const cmd of ['window list', 'tab list', 'tab create']) assert.equal((await opener(fakeOrca({ fail: cmd })).open()).reason, 'failed', cmd)
  for (const [o, reason] of [[{ why: 'off' }, 'off'], [{ url: '' }, 'address']] as any) {
    const orca = fakeOrca(), w = opener(orca, o)
    assert.deepEqual([await w.state(), await w.open()], [{ ok: false, reason }, { ok: false, reason }]); assert.deepEqual(orca.calls, [])
  }
})

test('open web view: in the worker, only where the web view runs and this computer is listed; an address from the panel is ignored', async () => {
  const id = identityFrom({ Self: { UserID: 1, DNSName: 'host-a.home.example.ts.net.', TailscaleIPs: ['100.64.0.1'] }, User: { 1: { LoginName: 'a@example.com' } }, Peer: {} })
  const prev = { ...main.webDeps }
  const on = { on: true, devices: ['host-a'] }
  try {
    for (const [web, desk, url, want] of [
      [on, true, URL_, ''], [undefined, true, URL_, 'off'], [undefined, false, URL_, 'off'], [{ ...on, on: false }, true, URL_, 'off'], [on, false, URL_, 'elsewhere'],
      [{ ...on, devices: ['phone'] }, true, URL_, 'device'], [{ on: true }, true, URL_, 'device'], [on, true, '', 'address']
    ] as any) {
      const orca = fakeOrca(), name = JSON.stringify([web, desk, url]); putLayout({ web })
      Object.assign(main.webDeps, { port: 0, identity: async () => id, peer: async () => 'other', here: () => desk, every: () => () => {}, onServer: () => {}, address: async () => url, orca: orca.run })
      const worker = await mountWorker(main, { host: mockHost({}) })
      await sleep(60)
      assert.deepEqual(await worker.request('webState', {}), want ? { ok: false, reason: want } : { ok: true }, name)
      const r = await worker.request('webOpen', { url: 'https://evil.com/', worktree: 'folder:evil' })
      assert.deepEqual(r, want ? { ok: false, reason: want } : { ok: true, how: 'opened' }, name)
      assert.ok(!JSON.stringify(orca.calls).includes('evil'), name)
      assert.equal(orca.calls.length > 0, !want, name)
      await worker.deactivate()
    }
  } finally { Object.assign(main.webDeps, prev); putLayout(null) }
})

const home = (name: string, slug: string, dir = BOTS_DIR) => ({ worktreeId: 'folder:' + slug, hostId: 'local', path: dir + '/' + slug, displayName: name })
const withTrees = (orca: any, worktrees: any[]) => ({ ...orca, run: async (a: string[]) => a[0] === 'worktree' ? { worktrees } : orca.run(a) })
const created = (orca: any) => orca.calls.find((a: string[]) => a[1] === 'create')!.at(-1)

test('0.15.3 open web view: a shared bot\'s workspace holds the tab, picked by the layout\'s Shared; with none, the one on screen', async () => {
  const rank = sharedHomeRank(main.readBotHomes, undefined, twoProjects)
  const others = [home('MEADOW-SPARROW', 'old-sparrow'), home('HARBOR-HELPER', 'harbor-helper'), home('ops', 'ops', '/Users/x/Projects')]
  for (const [trees, want] of [
    [[...others, home('LEAD', 'lead'), home('HELPER', 'ops')], 'folder:ops'], [[...others, home('LEAD', 'lead')], 'folder:lead'],
    [[...others, { ...home('HELPER', 'ops'), hostId: 'ssh:x' }], 'folder:abc'], [others, 'folder:abc']
  ] as any) {
    const orca = fakeOrca(), w = createWebOpener({ run: withTrees(orca, trees).run, address: async () => URL_, blocked: async () => '', shared: rank })
    assert.equal((await w.open()).how, 'opened'); assert.equal(created(orca), want, JSON.stringify(trees.map((t: any) => t.path)))
  }
})

test('open web view: a shared bot called something else now is still found by its home folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-homes-')), id = '11111111-0000-4000-8000-000000000001'
  try {
    mkdirSync(join(dir, 'ops')); writeFileSync(join(dir, 'ops', 'bot.json'), JSON.stringify({ id, name: 'HELPER' }))
    const layout = (globalThis as any).BotLayout.read({ projects: [{ id: 'p' }], bots: { [id]: { name: 'HELPER', project: 'shared', role: 'ops' } } })
    assert.equal(sharedHomeRank(main.readBotHomes, dir, { read: () => ({ layout }) })({ path: join(dir, 'ops'), displayName: 'CONTROL' }), 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('0.15.3 open web view: when moving and closing both fail, or the answer has no id, the tab is found by its address and closed; others stay', async () => {
  const theirs = { browserPageId: 'p-own', unifiedTabId: 'p-own', url: URL_, worktreeId: 'folder:abc' }
  for (const broken of ['move and close', 'no id']) {
    const orca = fakeOrca({ tabs: [{ ...theirs }] })
    let closes = 0
    const run = async (a: string[]) => {
      const cmd = a.slice(0, 2).join(' ')
      if (cmd === 'tab create') {
        await orca.run(a); Object.assign(orca.tabs.at(-1), { worktreeId: 'folder:abc' })
        orca.tabs.push({ browserPageId: 'p-else', unifiedTabId: 'p-else', url: URL_, worktreeId: 'folder:else' })
        return broken === 'no id' ? {} : { browserPageId: 'page-1' }
      }
      if (broken === 'move and close' && (cmd === 'tab move' || (cmd === 'tab close' && !closes++))) throw Error('Orca command failed')
      return orca.run(a)
    }
    assert.deepEqual(await opener({ run }).open(), { ok: false, reason: 'failed' }, broken)
    assert.deepEqual(orca.tabs.map((t: any) => t.browserPageId), ['p-own', 'p-else'], broken)
  }
})

test('0.15.5 open web view: a tab of the person with the same address is never closed: not one only the window list shows, and none after making a tab failed', async () => {
  const url = URL_, worktreeId = 'folder:abc'
  // Their tab stands in its own window: `tab list` leaves it out at first and has it by the time the press cleans up. No new tab came.
  for (const ids of [{ browserPageId: 'p-own', unifiedTabId: 't-own' }, { browserPageId: 'p-own', unifiedTabId: 'other' }]) {
    const w = tabWindow('t-own'); (w.view.split as any).activeBrowserTabId = 'p-own'
    const orca = fakeOrca({ windows: [mainWindow(), { ...w, live: false }] }); let lists = 0
    const run = async (a: string[]) => { const cmd = a.slice(0, 2).join(' '); if (cmd === 'tab create') { orca.calls.push(a); return {} } if (cmd === 'tab list' && lists++) return { tabs: [{ ...ids, url, worktreeId }] }; return orca.run(a) }
    assert.deepEqual(await opener({ run }).open(), { ok: false, reason: 'failed' })
    assert.ok(!orca.did().some(c => c.startsWith('tab close')), orca.did().join('\n'))
  }
  // Making the tab fails, and meanwhile the person opened the same address: nothing is looked for or closed.
  const orca = fakeOrca()
  const run = async (a: string[]) => { if (a[0] === 'tab' && a[1] === 'create') { orca.calls.push(a); orca.tabs.push({ browserPageId: 'p-own', unifiedTabId: 'p-own', url, worktreeId }); throw Error('timed out') } return orca.run(a) }
  assert.deepEqual(await opener({ run }).open(), { ok: false, reason: 'failed' })
  assert.deepEqual(orca.tabs.map((t: any) => t.browserPageId), ['p-own'])
  assert.deepEqual(orca.did(), [`tab create --url ${URL_} --worktree folder:abc`])
})

// ---- The menu ----
const ITEM = `(() => { const b = document.querySelector('#web-open'), w = document.querySelector('#web-why'); return { menu: !document.querySelector('#settings-menu').hidden, shown: b.getClientRects().length > 0, off: b.getAttribute('aria-disabled') === 'true', why: w.hidden ? '' : w.textContent, toast: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent, focus: document.activeElement.id } })()`
const ASKED = `__reqs.filter(r => r[0] === 'webOpen').length`

test('open web view: the menu item with keyboard and mouse, one request for quick presses, a reason when it cannot, a note when it fails', skip, () => withPanel('bc-webopen-', (e: string[]) => assert.deepEqual(e, []), async p => {
  await p.boot(team(Date.now()))
  await p.evalJs(`{ const old = orca.plugin.request; window.__st = { ok: true }; window.__go = { ok: true, how: 'opened' }; orca.plugin.request = async (n, a, o) => { if (n !== 'webState' && n !== 'webOpen') return old(n, a, o); __reqs.push([n, a]); await new Promise(r => setTimeout(r, n === 'webOpen' ? 250 : 5)); return n === 'webOpen' ? __go : __st } } 0`)
  assert.equal(await p.evalJs(`__reqs.filter(r => r[0].startsWith('web')).length`), 0, 'nothing is asked before the menu opens')
  const open = async () => { await p.press('#settings', 0, .5, .5); await sleep(80) }
  await open()
  assert.deepEqual(await p.evalJs(ITEM), { menu: true, shown: true, off: false, why: '', toast: '', focus: 's-title' }, 'the focus goes to the title of the settings')
  // Accessible name, and the reason as its description.
  const ax = async () => { const { root } = await p.send('DOM.getDocument'), { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#web-open' }); const n = (await p.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })).nodes[0]; return [n.role.value, n.name.value.trim(), n.description?.value || ''] }
  assert.deepEqual(await ax(), ['button', 'Open web view', ''])
  // Esc closes and gives the focus back.
  await p.key('Escape'); assert.deepEqual(await p.evalJs(`[document.querySelector('#settings-menu').hidden, document.activeElement.id]`), [true, 'settings'])
  // Two quick clicks.
  await open(); await p.press('#web-open', 0, .5, .5); await p.press('#web-open', 0, .5, .5)
  assert.equal((await p.evalJs(ITEM)).why, 'Opening…')
  await sleep(500)
  assert.equal(await p.evalJs(ASKED), 1); assert.deepEqual(await p.evalJs(`__reqs.find(r => r[0] === 'webOpen')[1]`), {}, 'no address is sent')
  assert.equal((await p.evalJs(ITEM)).menu, false, 'the menu closes once it is open')
  // Enter.
  await open(); await p.evalJs(`document.querySelector('#web-open').focus(); 0`); await p.key('Enter'); await sleep(450)
  assert.equal(await p.evalJs(ASKED), 2); assert.equal(await p.evalJs(`document.activeElement.id`), 'settings')
  // It fails: a short note, and the item can be pressed again.
  await p.evalJs(`__go = { ok: false, reason: 'failed' }; 0`); await open(); await p.press('#web-open', 0, .5, .5); await sleep(450)
  const s = await p.evalJs(ITEM); assert.match(s.toast, /Couldn’t open the web view\. Try again\./); assert.deepEqual([s.menu, s.off], [true, false])
  await p.key('Escape')
  // It cannot open here: dimmed, with the reason, and a press asks for nothing.
  for (const [reason, words] of [['stopped', /could not start/], ['address', /Tailscale is not publishing/], ['device', /not on the list/], ['elsewhere', /computer that runs the bots/]] as any) {
    await p.evalJs(`__st = { ok: false, reason: '${reason}' }; 0`); await open()
    const s = await p.evalJs(ITEM); assert.equal(s.off, true, reason); assert.match(s.why, words)
    assert.match((await ax())[2], words, 'read aloud with the item')
    assert.ok(await p.evalJs(`(() => { const e = document.querySelector('#web-why'), m = document.querySelector('#settings-menu').getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return r.right <= m.right && r.bottom <= m.bottom })()`), reason + ': the reason stays inside the menu')
    await p.press('#web-open', 0, .5, .5); await p.evalJs(`document.querySelector('#web-open').focus(); 0`); await p.key('Enter'); await sleep(50)
    await p.key('Escape')
  }
  assert.equal(await p.evalJs(ASKED), 3)
  // The layout file does not turn it on any more, or never did: no row at all.
  await p.evalJs(`__st = { ok: false, reason: 'off' }; 0`); await open(); { const s = await p.evalJs(ITEM); assert.deepEqual([s.shown, s.why], [false, '']) } await p.key('Escape')
  // The menu stays inside a narrow panel.
  await p.size(340); await sleep(200); await open()
  assert.ok(await p.evalJs(`(() => { const r = document.querySelector('#settings-menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth })()`))
  await p.boot(team(Date.now()), { web: false }); await open(); assert.equal((await p.evalJs(ITEM)).shown, false); assert.equal(await p.evalJs(`__reqs.some(r => r[0] === 'webState')`), false)
  await p.evalJs(`__live({ prefs: { prefs: { ...prefsNow }, known: true, web: true } }); 0`); assert.equal((await p.evalJs(ITEM)).shown, true, 'there as soon as the worker says so')
}))
