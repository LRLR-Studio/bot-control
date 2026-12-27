// 0.8.1 motion: how the Agents map opens (once per page, never again after a later read, a tab return, a hidden
// page or a new roster; still with reduced motion) and the hover card's open, close,
// grow-back and hand-over. src/panel.html runs in headless Chrome against a stub Orca host and a fixed
// snapshot, as in panel.test.ts; nothing reaches Orca. Skipped where Chrome is not installed.
import { metaIn, VIEW } from './two-projects.ts'
import { assert, test } from 'orca/testing'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasChrome, runLiveProbe, tempDir } from './chrome-helper.ts'
const H = 3600000, NOW = Date.now()
const bots = ['SAM', 'HELPER', 'BERTH-X', 'DEV-Y', 'PIER-WEIGHER', 'TUGBOAT', 'CREW-TRAINING', 'STORM-WATCHER', 'SAILING-PLANNER']
const groups = { SAM: 'coordination', HELPER: 'coordination', 'BERTH-X': 'docks', 'DEV-Y': 'docks', 'PIER-WEIGHER': 'cargo', TUGBOAT: 'cargo',
  'CREW-TRAINING': 'crew', 'STORM-WATCHER': 'lights', 'SAILING-PLANNER': 'cargo' }
let n = 0
const flow = (a: string, b: string, kind: number, hoursAgo: number) =>
  ({ id: 'm' + (++n), a, b, kind, time: NOW - hoursAgo * H, title: a + ' to ' + b + ' ' + n, waiting: false, inferred: false, answered: 0 })
const flows = [flow('BERTH-X', 'PIER-WEIGHER', 2, 1), flow('PIER-WEIGHER', 'BERTH-X', 3, 1.5), flow('SAM', 'DEV-Y', 2, 4),
  flow('TUGBOAT', 'SAM', 2, 2), flow('SAILING-PLANNER', 'SAM', 2, 3), flow('CREW-TRAINING', 'BERTH-X', 2, 2)].sort((p, q) => q.time - p.time)
const x = (o: any) => ({ links: [], events: [], ...o })
const snapshot = { at: NOW, bots, layout: VIEW, meta: metaIn(groups), icons: {}, flows, relations: [], workers: [], unlinked: [], warnings: [], panes: [], home: {},
  items: [['BERTH-X', 4, 'needs_you', 'Pick a flag name', 'Which name?\n- alpha (recommended)\n- beta', 'tok-q',
    x({ uid: 'u4', createdAt: NOW - 3 * H, options: [{ prompt: 'Which name?', options: ['alpha', 'beta'], recommended: 0 }] })],
  ['DEV-Y', 2, 'in_progress', 'Fix login', '', 'tok-d', x({ uid: 'u2', createdAt: NOW - 6 * H })]] }

const probe = `window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message)));
addEventListener('unhandledrejection',e=>parent.postMessage(JSON.stringify({name:new URLSearchParams(location.search).get('name'),error:String(e.reason&&e.reason.stack||e.reason)}),'*'));
(async()=>{
 const name=new URLSearchParams(location.search).get('name'),wait=ms=>new Promise(r=>setTimeout(r,ms));
 const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
 const M=()=>window.botControlMap,node=id=>$('#map .node[data-bot="'+id+'"]'),settle=async()=>{await wait(60);for(let i=0;M().state.moving;i++){if(i>1500)throw Error('the map did not come to rest');await wait(20)}};
 const out={name};
 // The map opens with one small turn to the front; nothing later repeats it.
 for(let i=0;i<800&&!M()?.state.moving;i++)await wait(2);
 const samples=[];for(let i=0;M().state.moving;i++){if(i>1900)throw Error('the map did not come to rest');samples.push(M().state.cam.yaw);await wait(16)}
 const yaw=()=>M().state.cam.yaw,home=yaw(),front=M().state.front,again=[];
 const still=async f=>{await f();for(let i=0;i<12;i++){again.push(Math.abs(yaw()-home));await wait(25)}};
 await still(()=>$('#reload').click());
 await still(()=>{window.__snap.bots=[...window.__snap.bots,'FOG-WATCHER'];window.__snap.meta['FOG-WATCHER']={...window.__snap.meta['STORM-WATCHER'],id:'FOG-WATCHER',name:'HARBOR-FOG-WATCHER',display:'Fog Watcher',seat:'x'};$('#reload').click()});
 const rebuilt=!!node('FOG-WATCHER');
 await still(async()=>{$('#tab-now').click();await wait(100);$('#tab-map').click()});
 await still(async()=>{parent.postMessage(JSON.stringify({cmd:'hide',name}),'*');await wait(300);parent.postMessage(JSON.stringify({cmd:'show',name}),'*')});
 out.open={samples,home,front,rebuilt,again:Math.max(...again)};await settle();
 // ---- the hover card ----
 const pk=()=>$('#peek'),over=id=>node(id).querySelector('.face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));
 const leave=()=>$('#map').dispatchEvent(new PointerEvent('pointerleave'));
 const now=()=>{const p=pk(),a=p?.getAnimations()[0],t=a?a.effect.getTiming():null;return {shown:!!p&&!p.hidden,bot:p?.dataset.bot||null,count:$$('.peek').length,
  opacity:p?+(+getComputedStyle(p).opacity).toFixed(2):null,anim:t?{duration:Math.round(t.duration),easing:t.easing}:null}};
 const P={};
 over('BERTH-X');await wait(350);P.opening=now();await wait(220);P.open=now();
 leave();await wait(270);P.closing=now();await wait(160);P.closed=now();
 // Back on it while it closes: it grows again from where it is.
 over('BERTH-X');await wait(560);leave();await wait(270);P.half=now();over('BERTH-X');await wait(1);P.back=now();await wait(260);P.backOpen=now();
 // Another card: the one shown closes first, then the new one opens; never two.
 const counts=[];over('DEV-Y');for(let i=0;i<14;i++){await wait(50);counts.push($$('.peek:not([hidden])').length)}
 P.switched={...now(),counts};
 // A turn of the map hides it at once.
 $('#map').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait(30);P.turn=now();$('#map .gz [data-z=all]').click();await settle();leave();await wait(400);
 // Motion off: shown and hidden at once.
 takePrefs({motion:paused?'on':'off'});await wait(30);over('BERTH-X');await wait(340);P.still=now();leave();await wait(210);P.stillClosed=now();takePrefs({motion:paused?'on':'off'});
 out.peek=P;out.errors=window.__errors.slice();
 parent.postMessage(JSON.stringify(out),'*');
})();`

const probeReduced = `(async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms)),$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
 for(let i=0;i<400&&!$('#map .node.me');i++)await wait(5);
 await wait(20);
 const node=id=>$('#map .node[data-bot="'+id+'"]'),cam=()=>JSON.stringify(window.botControlMap.state.cam);
 for(let i=0;i<400&&(!window.botControlMap?.state.lines.length||window.botControlMap.state.waiting);i++)await wait(5);const a=cam();await wait(300);
 const out={name:'reduced',still:cam()===a,front:window.botControlMap.state.front,edges:window.botControlMap.state.lines.length};
 node('BERTH-X').querySelector('.face').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));await wait(340);
 out.peek={shown:!$('#peek').hidden,anims:$('#peek').getAnimations().length};
 $('#map').dispatchEvent(new PointerEvent('pointerleave'));await wait(210);out.peek.closed=$('#peek').hidden;
 parent.postMessage(JSON.stringify(out),'*');
})();`

// Motion needs real time: under --virtual-time-budget Chrome runs no animation frames and Web Animations
// stand still. So headless Chrome runs in real time here, driven over the DevTools protocol. No GPU: the map
// draws its lines on the 2D canvas, from the same curves and the same entrance (SwiftShader WebGL paints
// about 4 frames in its first second, too few to sample). The probe posts its result to the host page.
function render(): Promise<{ motion: any, reduced: any }> {
  const dir = tempDir('bot-control-motion-')
  const html = readFileSync(new URL('./panel.html', import.meta.url), 'utf8')
  for (const [, f] of html.matchAll(/src=\"\.\/([\w-]+\.js)\"/g)) writeFileSync(join(dir, f), readFileSync(new URL('./' + f, import.meta.url), 'utf8'))
  writeFileSync(join(dir, 'panel.html'), html.replace('<script src="./state.js"></script>', '<script src="./stub.js"></script><script src="./state.js"></script>')
    .replace('<script src="./panel-hover.js"></script>', '<script src="./panel-hover.js"></script><script src="./probe.js"></script>'))
  writeFileSync(join(dir, 'stub.js'), 'const __q=new URLSearchParams(location.search);document.documentElement.classList.add("light");' +
    'window.__snap=' + JSON.stringify(snapshot) + ';window.__live=null;try{localStorage.clear()}catch{}' +
    'window.orca={on(){},storage:{async get(k){return k==="uiState"?{v:2,at:0,project:"harbor"}:null},async set(){}},settings:{async get(){return null}},' +
    'plugin:{on(n,f){if(n==="live")window.__live=f},async request(n,a){' +
    'if(n==="snapshot")return {...JSON.parse(JSON.stringify(window.__snap)),source:{name:"test",origin:"local"},live:{mode:"files",label:"Live"},lastError:"",version:"0.8.1"};' +
    'if(n==="status")return {source:{name:"test",origin:"local"},lastError:"",version:"0.8.1"};' +
    'if(n==="messages")return {changed:false};if(n==="usage")return {missing:"unavailable"};return {}}},shell:{async openExternal(){return {opened:true}}}};')
  writeFileSync(join(dir, 'probe.js'), probe)
  writeFileSync(join(dir, 'probe-reduced.js'), probeReduced)
  writeFileSync(join(dir, 'panel-reduced.html'), readFileSync(join(dir, 'panel.html'), 'utf8').replace('./probe.js', './probe-reduced.js'))
  // The host page: the panel in a frame it can hide with display:none, as Orca does with whenHidden: keep.
  const host = (page: string) => '<!doctype html><body style="margin:0"><script>addEventListener("message",e=>{const d=JSON.parse(e.data),f=document.querySelector("iframe");' +
    'if(d.cmd==="hide"){f.style.display="none";return}if(d.cmd==="show"){f.style.display="";return}' +
    'const p=document.createElement("pre");p.id="result";p.textContent=JSON.stringify(d);document.body.append(p)});</script>' +
    '<iframe src="' + page + '?name=motion" style="border:0;width:1400px;height:1000px"></iframe></body>'
  writeFileSync(join(dir, 'host.html'), host('panel.html'))
  writeFileSync(join(dir, 'reduced.html'), host('panel-reduced.html'))
  return Promise.all([runLiveProbe(join(dir, 'host.html'), join(dir, 'p1')), runLiveProbe(join(dir, 'reduced.html'), join(dir, 'p2'), { flags: ['--force-prefers-reduced-motion'] })])
    .then(([motion, reduced]) => ({ motion, reduced }))
    .finally(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
}
const chrome = hasChrome
let result: Promise<{ motion: any, reduced: any }> | null = null
const run = () => (result ??= render())
const skip = { skip: !chrome && 'no Chrome' }
const EASE_OUT = 'cubic-bezier(0.2, 0.7, 0.3, 1)', EASE_IN = 'cubic-bezier(0.55, 0, 0.75, 0.35)'

test('0.8.1 the map opens with one small turn to the front, once per page: not after a read, a new bot, a tab return or a hidden page', skip, async () => {
  const o = (await run()).motion.open
  assert.ok(o.samples.length > 5 && Math.abs(o.samples[0] - o.home) > .1, JSON.stringify(o.samples.slice(0, 5)))
  for (let i = 1; i < o.samples.length; i++) assert.ok(Math.abs(o.samples[i] - o.home) <= Math.abs(o.samples[i - 1] - o.home) + 1e-9, 'straight to the front')
  assert.deepEqual([o.front, o.rebuilt, o.again], [true, true, 0])
})

test('0.8.1 the map opens still with reduced motion', skip, async () => {
  const r = (await run()).reduced
  assert.deepEqual([r.still, r.front], [true, true]); assert.ok(r.edges > 0)
})

test('0.8.1 hover card: opens in 180 ms ease-out, closes in 150 ms ease-in toward its card, then hides', skip, async () => {
  const p = (await run()).motion.peek
  assert.deepEqual(p.opening.anim, { duration: 180, easing: EASE_OUT })
  assert.equal(p.opening.shown, true)
  assert.deepEqual([p.open.shown, p.open.opacity, p.open.anim], [true, 1, null])
  assert.equal(p.closing.shown, true, 'still drawn while it closes')
  assert.deepEqual(p.closing.anim, { duration: 150, easing: EASE_IN })
  assert.ok(p.closing.opacity < 1)
  assert.equal(p.closed.shown, false)
})

test('0.8.1 hover card: back on it while it closes, it grows again from where it is; another card takes over without two at once', skip, async () => {
  const p = (await run()).motion.peek
  assert.equal(p.half.shown, true)
  assert.ok(p.half.opacity > 0 && p.half.opacity < 1, 'half closed: ' + p.half.opacity)
  assert.equal(p.back.shown, true)
  assert.equal(p.back.anim.easing, EASE_OUT)
  assert.ok(p.back.anim.duration > 0 && p.back.anim.duration < 180, 'only the way left: ' + p.back.anim.duration)
  assert.ok(p.back.opacity >= p.half.opacity - 0.05, 'from where it was, no snap')
  assert.deepEqual([p.backOpen.shown, p.backOpen.opacity, p.backOpen.anim], [true, 1, null])
  assert.equal(p.switched.bot, 'DEV-Y')
  assert.equal(p.switched.shown, true)
  assert.equal(p.switched.count, 1)
  assert.ok(p.switched.counts.every((c: number) => c <= 1), p.switched.counts.join())
  assert.equal(p.turn.shown, false, 'a turn of the map hides it at once')
})

test('0.8.1 hover card: motion off and reduced motion show and hide it at once', skip, async () => {
  const { motion, reduced } = await run()
  assert.deepEqual([motion.peek.still.shown, motion.peek.still.anim], [true, null])
  assert.equal(motion.peek.stillClosed.shown, false)
  assert.deepEqual(reduced.peek, { shown: true, anims: 0, closed: true })
  assert.deepEqual(motion.errors, [])
})
