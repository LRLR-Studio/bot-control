// 0.8.3: the view put back at start. Each saved tab ("map" = Agents, "now" = Work), with a saved map in
// storage and without one, the page opening on it in headless Chrome against a stub Orca host (as
// lines.test.ts): the tab buttons, the knob and the shown view always agree, and the Agents map has its
// cards and lines, at start when it is the saved tab, else as soon as Agents is pressed. Until 0.8.2 a
// saved "now" left Agents selected and shown with only the loading skeleton, the knob on Work, and a
// press on Work did nothing. Skipped where Chrome is not installed.
import { metaIn, VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasChrome, runLiveProbe, tempDir } from './chrome-helper.ts'
const H = 3600000, NOW = Date.parse('2026-12-16T12:00:00Z')
const bots = ['SAM', 'HELPER', 'BERTH-X', 'PIER-WEIGHER', 'TUGBOAT', 'CREW-TRAINING', 'STORM-WATCHER']
const groups = { SAM: 'coordination', HELPER: 'coordination', 'BERTH-X': 'docks', 'PIER-WEIGHER': 'cargo', TUGBOAT: 'cargo', 'CREW-TRAINING': 'crew', 'STORM-WATCHER': 'lights' }
const flow = (id: string, a: string, b: string, hoursAgo: number) =>
  ({ id, a, b, kind: 2, time: NOW - hoursAgo * H, title: a + ' to ' + b, waiting: false, inferred: false, answered: 0 })
const ask = (bot: string, n: number) => [bot, n, 'needs_you', 'Pick a name ' + n, 'Which name?\n- alpha (recommended)\n- beta', 'tok-' + n,
  { uid: 'u' + n, createdAt: NOW - 3 * H, links: [], events: [], options: [{ prompt: 'Which name?', options: ['alpha', 'beta'], recommended: 0 }] }]
const base = { bots, layout: VIEW, meta: metaIn(groups), icons: {}, relations: [], workers: [], unlinked: [], warnings: [], panes: [], home: {}, chats: {},
  flows: [flow('f1', 'BERTH-X', 'PIER-WEIGHER', 0.5), flow('f2', 'TUGBOAT', 'HELPER', 1)], items: [ask('BERTH-X', 4)] }
const savedMap = { schema: 2, ...base, at: NOW - 60000, savedAt: NOW - 60000, savedSource: 'this Orca', v: 6 }
// A saved view as it was then: Work, the "cargo" group in front.
// 0.8.8: also includes saved collapsible details section state (det:sec:now closed) and a field this version does not know.
const uiState = (tab: string) => ({ v: 2, at: NOW - 60000, tab, filter: 'open', mapFilter: 2, front: 'cargo', selected: 'SAM', target: null, detailScroll: 0,
  scroll: { map: 0, now: 0 }, usage: null, open: [['det:sec:now', false], ['det:sec:activity', true]], shown: [['now:g:open:waiting', 10]], actTab: [] })

const probe = `window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message)));
(async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms)),$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
 const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const until=async(fn,ms=10000)=>{const t0=performance.now();while(!fn()){if(performance.now()-t0>ms)break;await wait(20)}};
 const look=()=>({selected:$$('.tabs [role=tab]').filter(b=>b.getAttribute('aria-selected')==='true').map(b=>b.dataset.tab),
  focusable:$$('.tabs [role=tab]').filter(b=>b.tabIndex===0).map(b=>b.dataset.tab),knob:$('.tabs').dataset.on,
  shown:['now','mapview'].filter(id=>!document.getElementById(id).hidden),cards:$$('#map .node[data-bot]').length,
  skeleton:$$('#map .skel').length,edges:(window.botControlMap?.state.lines||[]).length,
  rows:$$('#now li.task').length,saved:$('#stamp').textContent.includes('saved map'),
  detNow:$('#detail .s-now .fold')?.getAttribute('aria-expanded')||null,
  detAct:$('#detail .s-activity .fold')?.getAttribute('aria-expanded')||null});
 const out={};
 // Wait for real boot completion (restoreUi + tabTo + restoreSnap + visibility) while snapshot is still gated.
 await until(()=>!!window.__bcBoot);await frames();out.start=look();
 // Release the fresh snapshot and wait until it has finished applying.
 window.__releaseSnapshot();
 await until(()=>{const s=$('#stamp').textContent;return !!s&&!s.includes('saved map')&&$('#updating').hidden});
 await frames();out.fresh=look();
 $('#tab-now').click();
 await until(()=>!$('#now').hidden&&$$('#now li.task').length>0,3000);await frames();out.work=look();
 $('#tab-map').click();
 await until(()=>!$('#mapview').hidden&&!!$('#map .node.me')&&(window.botControlMap?.state.lines.length||0)>=2,3000);await frames();out.agents=look();
 if(!$('#detail .s-now .fold')){$('#map .node[data-bot="SAM"] .face')?.click();await until(()=>!!$('#detail .s-now .fold'),3000);await frames()}
 out.detail={now:$('#detail .s-now .fold')?.getAttribute('aria-expanded')||null,act:$('#detail .s-activity .fold')?.getAttribute('aria-expanded')||null};
 out.errors=window.__errors.slice();
 parent.postMessage(JSON.stringify(out),'*');
})();`

const CASES: Record<string, { tab: string, saved: boolean }> = {
  'map-saved': { tab: 'map', saved: true }, 'now-saved': { tab: 'now', saved: true },
  'map-none': { tab: 'map', saved: false }, 'now-none': { tab: 'now', saved: false }
}
function render(): Promise<Record<string, any>> {
  const dir = tempDir('bot-control-restore-')
  const html = readFileSync(new URL('./panel.html', import.meta.url), 'utf8')
  for (const [, f] of html.matchAll(/src=\"\.\/([\w-]+\.js)\"/g)) writeFileSync(join(dir, f), readFileSync(new URL('./' + f, import.meta.url), 'utf8'))
  writeFileSync(join(dir, 'panel.html'), html.replace('<script src="./state.js"></script>', '<script src="./stub.js"></script><script src="./state.js"></script>')
    .replace('<script src="./panel-hover.js"></script>', '<script src="./panel-hover.js"></script><script src="./probe.js"></script>'))
  writeFileSync(join(dir, 'stub.js'), 'const __D=Date,__NOW=' + NOW + ';function __F(...a){return new.target?new __D(...(a.length?a:[__NOW])):new __D(__NOW).toString()}Object.setPrototypeOf(__F,__D);__F.prototype=__D.prototype;__F.now=()=>__NOW;window.Date=__F;' +
    'const __q=new URLSearchParams(location.search);document.documentElement.classList.add("dark");try{localStorage.clear()}catch{}' +
    'let __snapGo;const __snapGate=new Promise(r=>{__snapGo=r});window.__releaseSnapshot=()=>__snapGo();' +
    'window.__store={uiState:' + '{}' + '};const __c=' + JSON.stringify(CASES) + '[__q.get("name")];' +
    'window.__store.uiState=' + JSON.stringify(uiState('TAB')).replace('"TAB"', '__c.tab') + ';if(__c.saved)window.__store.lastSnapshot=' + JSON.stringify(savedMap) + ';' +
    'window.orca={on(){},storage:{async get(k){await new Promise(r=>setTimeout(r,15));return k in window.__store?JSON.parse(JSON.stringify(window.__store[k])):null},async set(k,v){window.__store[k]=v}},settings:{async get(){return null}},' +
    'plugin:{on(){},async request(n,a){' +
    'if(n==="snapshot"){await __snapGate;return {...' + JSON.stringify({ ...base, at: NOW }) + ',source:{name:"this Orca",origin:"local"},live:{mode:"files",label:"Live"},lastError:"",version:"0.8.3"}}' +
    'if(n==="status")return {source:{name:"this Orca",origin:"local"},lastError:"",version:"0.8.3"};' +
    'if(n==="messages")return {changed:false};if(n==="usage")return {missing:"unavailable"};return {}}},shell:{async openExternal(){return {opened:true}}}};')
  writeFileSync(join(dir, 'probe.js'), probe)
  const host = (name: string) => '<!doctype html><body style="margin:0"><script>addEventListener("message",e=>{const d=JSON.parse(e.data);' +
    'const p=document.createElement("pre");p.id="result";p.textContent=JSON.stringify(d);document.body.append(p)});</script>' +
    '<iframe src="panel.html?name=' + name + '" style="border:0;width:1300px;height:1000px"></iframe></body>'
  const names = Object.keys(CASES)
  for (const n of names) writeFileSync(join(dir, n + '.html'), host(n))
  return Promise.all(names.map((n, i) => runLiveProbe(join(dir, n + '.html'), join(dir, 'p' + i), { maxPolls: 400 })))
    .then(r => Object.fromEntries(names.map((n, i) => [n, r[i]])))
    .finally(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
}
const chrome = hasChrome
let result: Promise<Record<string, any>> | null = null
const run = () => (result ??= render())
const skip = { skip: !chrome && 'no Chrome' }
const VIEW_ID: Record<string, string> = { map: 'mapview', now: 'now' }
// The buttons, the keyboard stop, the knob and the shown view all say the same tab.
function agree(v: any, tab: string, what: string) {
  assert.deepEqual(v.selected, [tab], what + ': selected button')
  assert.deepEqual(v.focusable, [tab], what + ': keyboard stop')
  assert.equal(v.knob, tab, what + ': knob')
  assert.deepEqual(v.shown, [VIEW_ID[tab]], what + ': shown view')
}

test('0.8.3 restore: every saved tab, with or without a saved map: the tab buttons, the knob and the shown view agree, at start and after each press', skip, async () => {
  const r = await run()
  for (const [name, c] of Object.entries(CASES)) {
    const v = r[name]
    agree(v.start, c.tab, name + ' start')
    agree(v.fresh, c.tab, name + ' after the fresh read')
    agree(v.work, 'now', name + ' Work pressed')
    agree(v.agents, 'map', name + ' Agents pressed')
    assert.ok(v.work.rows > 0, name + ': Work shows its rows')
    assert.deepEqual(v.errors, [], name)
  }
})

test('0.8.3 restore: the Agents map has its cards and lines, never the skeleton, whatever tab was saved', skip, async () => {
  const r = await run()
  for (const [name, c] of Object.entries(CASES)) {
    const v = r[name]
    // Whenever the Agents view is shown with data in the page, it is the map, never the skeleton.
    for (const k of ['start', 'fresh', 'work', 'agents']) {
      const s = v[k]
      if (s.shown.includes('mapview') && (k !== 'start' || c.saved)) assert.ok(s.cards >= bots.length && s.skeleton === 0, name + ' ' + k + ': Agents shown without its map: ' + JSON.stringify(s))
    }
    if (c.tab === 'map' && c.saved) {
      assert.equal(v.start.saved, true, name + ': opens on the saved map')
      assert.ok(v.start.cards >= bots.length, name + ': the saved map draws at start: ' + JSON.stringify(v.start))
      assert.equal(v.start.skeleton, 0, name)
    }
    if (c.tab === 'map') assert.ok(v.fresh.cards >= bots.length && v.fresh.edges >= 2 && v.fresh.skeleton === 0, name + ' fresh: ' + JSON.stringify(v.fresh))
    assert.ok(v.agents.cards >= bots.length, name + ' Agents: ' + JSON.stringify(v.agents))
    assert.ok(v.agents.edges >= 2, name + ' lines: ' + JSON.stringify(v.agents))
    assert.equal(v.agents.skeleton, 0, name)
    // 0.8.8: saved collapsible Now/Activity state restores across reloads, and an unknown field does no harm.
    assert.equal(v.detail.now, 'false', name + ': saved Now collapsed restored')
    assert.equal(v.detail.act, 'true', name + ': saved Activity open restored')
  }
})
