// 0.15.1: a file of the map that did not come (one lost request), a first read that failed, and both: the map shows by
// itself, with no reload, and the rest of the panel never waits for it.
// Reads from: panel-helper.ts (team), chrome-helper.ts. Runs the real panel in Chrome behind a server that loses files.
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasChrome, openChromeWithServer, sleep } from './chrome-helper.ts'
import { team } from './panel-helper.ts'

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url)), skip = { skip: !hasChrome && 'Chrome not installed' }
const LOOK = `(() => ({ loading: map.classList.contains('loading'), cards: map.querySelectorAll('.node').length, tabs: document.querySelector('#sum-map').textContent, note: document.querySelector('#warning').textContent, stamp: document.querySelector('#stamp').textContent }))()`

// lose: file -> how many times the server fails to give it. fails: snapshots that fail first. saved: a saved map. ui: the saved view.
async function open(o: { lose?: Record<string, number>, hang?: string, fails?: number, saved?: boolean, ui?: any }) {
  const lose: Record<string, number> = { ...o.lose }, asked: string[] = [], hang = o.hang, snap = team(Date.now())
  let hung = 0
  const c = await openChromeWithServer({
    rootDir: SRC_DIR, prefix: 'bc-files-', windowSize: '1600,1000',
    extraHandler: (req, res) => {
      const f = (req.url || '').split('?')[0].slice(1); if (!f.endsWith('.js')) return false
      asked.push(f); if (!(lose[f] > 0)) { if (f === hang && hung < 1) { hung++; return true } return false }
      lose[f]--; res.writeHead(502); res.end('Bad Gateway'); return true
    }
  })
  const until = async (x: string, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await c.evalJs(`!!(${x})`)) return; throw Error('never: ' + x + ' ' + asked.join() + ' ' + JSON.stringify(await c.evalJs(LOOK))) }
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__fails=${o.fails || 0};window.__asks=0;{const S=${JSON.stringify(snap)},st={source:{name:'test',origin:'local'},live:{mode:'files',label:'Live'},lastError:'',version:'0'};
    window.orca={on(){},shell:{},storage:{async get(k){return k==='uiState'?${JSON.stringify(o.ui ? { v: 2, at: Date.now(), ...o.ui } : null)}:k==='lastSnapshot'&&${!!o.saved}?{...structuredClone(S),savedAt:Date.now()-60000}:null},async set(){}},plugin:{on(n,f){if(n==='live')window.__live=f},async request(n){
      if(n==='snapshot'){__asks++;if(__fails-->0)throw Error('The operation was aborted');return{...structuredClone(S),...st}}
      if(n==='status')return st;if(n==='messages')return{changed:false};if(n==='answers')return{rev:0,list:[]};return null}}}}` })
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await c.send('Page.navigate', { url: c.baseUrl + '/panel.html' })
  await until(`window.__bcBoot && __asks`)
  return { ...c, until, asked, left: () => lose, look: () => c.evalJs(LOOK), mapUp: (ms?: number) => until(`!map.classList.contains('loading') && window.botControlMap && !botControlMap.state.moving && map.querySelector('.node.me')?.getBoundingClientRect().width > 20`, ms) }
}
const withPage = async (o: any, f: (p: any) => Promise<void>) => { const p = await open(o); try { await f(p) } finally { await p.close() } }

test('map files: one lost request does not leave the map empty, whichever file it was', skip, async () => {
  // Every file panel-map.js asks for. The page is All, whose places only come when all of them are there.
  const files = [.../const MAP_FILES=(.+?);/.exec(readFileSync(new URL('./panel-map.js', import.meta.url), 'utf8'))![1].matchAll(/'(map[\w-]+)'/g)].map(m => m[1] + '.js'); assert.ok(files.length > 6 && files.includes('map-open.js'), files.join())
  const lost = async (f: string) => withPage({ lose: { [f]: 1 } }, async p => {
    await p.mapUp()
    const s = await p.look()
    await p.until(`botControlMap.state.waiting === 0 && botControlMap.state.frames > 0 && !botControlMap.state.moving`)
    const at = await p.evalJs(`[ui.project, new Set([...map.querySelectorAll('.node[data-bot]')].map(e => (r => Math.round(r.left) + ',' + Math.round(r.top))(e.getBoundingClientRect()))).size]`)
    assert.deepEqual(at, ['all', s.cards], f + ': everyone has a place of their own')
    assert.ok(s.cards > 5, f + ': cards ' + s.cards)
    assert.equal(s.note, '', f + ': nothing failed to sync')
    assert.equal(await p.evalJs('__asks'), 1, f + ': the data was not read again for it')
  })
  for (let i = 0; i < files.length; i += 4) await Promise.all(files.slice(i, i + 4).map(lost))
})

test('map files: while a file is missing the rest works, and the map comes on the tab and project shown by then', skip, async () => {
  await withPage({ lose: { 'map-draw.js': 4, 'map3d.js': 3 }, saved: true }, async p => {
    await p.until(`/working/.test(document.querySelector('#sum-map').textContent) && !data.cached`)
    const s = await p.look()
    assert.deepEqual([s.loading, s.cards, s.note], [true, 0, ''], 'still loading, and no "Sync failed": the data is here')
    // Presses on the empty map, the other project, then Work: nothing breaks and nothing is asked for twice at once.
    await p.evalJs(`for (const t of ['pointerdown', 'pointerup', 'click']) map.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: 700, clientY: 600, button: 0 })); projectTo('meadow'); tabTo('now'); __live({ busy: [] }); 0`)
    await p.until(`window.BotMapDraw && window.BotMap3D`, 15000)
    assert.equal(await p.evalJs(`map.querySelectorAll('.node').length`), 0, 'Work is open, the map is not drawn behind it')
    await p.evalJs(`tabTo('map'); 0`); await p.mapUp()
    assert.equal(await p.evalJs('botControlMap.state.side'), 'meadow')
    assert.equal(p.asked.filter((f: string) => f === 'map-draw.js').length, 5, 'asked for once per try')
    assert.equal(p.asked.filter((f: string) => f === 'map-layout.js').length, 1, 'what came is not asked for again')
  })
})

test('map files: a repeated request that never gets an answer counts as lost after 12 seconds, and the next one brings the map', skip, async () => {
  await withPage({ lose: { 'map-draw.js': 1 }, hang: 'map-draw.js' }, async p => {
    await sleep(6000); assert.equal((await p.look()).loading, true)
    await p.mapUp(16000)
    assert.equal(p.asked.filter((f: string) => f === 'map-draw.js').length, 3, 'lost, no answer, here')
    assert.equal(await p.evalJs(`document.querySelectorAll('body > script[src*="map-draw"]').length`), 1, 'no leftover')
  })
})

test('map files: reads that fail first, with and without a saved map, and with details open', skip, async () => {
  const bot = team(Date.now()).bots[1]
  await Promise.all([
    ...['harbor', 'meadow'].flatMap(project => [false, true].map(saved => ({ fails: 2, saved, ui: { tab: 'map', project } }))),
    { fails: 2, saved: true, ui: { tab: 'map', project: 'harbor', selected: bot }, lose: { 'map-fit.js': 2 } },
    { fails: 1, saved: false, ui: { tab: 'now', project: 'harbor', selected: bot }, lose: { 'map3d.js': 1 } }
  ].map(o => withPage(o, async p => {
    const name = JSON.stringify(o)
    await p.until(`/Sync failed/.test(document.querySelector('#warning').textContent)`)
    for (let i = 0; i < o.fails; i++) { await p.until(`!loading`); await p.evalJs('__live({ reload: true }); 0'); await sleep(150) }
    await p.until('data && !data.cached')
    if (o.ui.tab === 'now') await p.evalJs(`tabTo('map'); 0`)
    await p.mapUp()
    assert.equal((await p.look()).note, '', name)
    if ((o.ui as any).selected) assert.equal(await p.evalJs(`ui.selected && !document.querySelector('#detail').classList.contains('empty')`), true, name + ': details stay open')
  })))
})
