// The bot map's side of the panel: which bots, lines, chats and workers it shows, its height, and what a press or a
// hover on it does. The map itself is map3d.js. Classic script loaded after panel.js.
// Reads from panel.js: $, map, ui, data, st, flows, jobs, still, paneHidden, card, paintCard, paintMe, nameOf, meName, botMeta, TRACE_MIN, wide, beside, detailClosing, drawWorkStrip, paintSelection, drawEdgeTip, trace, openEdgeActivity, openDetail, closeDetail, setHover, booted; panel-projects.js: arranged, layoutNow, layoutSig, pageOf, pageTitle; panel-tabs.js: syncBleed, projectTo; panel-arrival.js: lineLanded; panel-hover.js: hidePeek, peekFacts, liveNow, peekReadOnly, pkBtnAttrs.
// Provides to panel.js: botMap (made once, by drawMap), drawMap, fitMap, mapGo, mapReturn, mapBack; to panel-tabs.js: mapEmpty; to tests: window.botControlMap.
const MAP_MIN_H=480;
const MAP_FULL_W=1100; // narrower than this the map gets taller than a low window, little by little: the page scrolls, the names stay readable
const mapListOn=()=>ui.findList||innerWidth<640||prefsNow.botView==='list';
let mapSeen=true; // the map is on the page's visible part
const shortAgo=html=>html?' · '+String(html).replace(/<[^>]*>/g,''):'';
// The room under the map's top, less the page's own bottom padding.
function mapRoom(){
 const room=Math.max(MAP_MIN_H,Math.round(innerHeight-(map.getBoundingClientRect().top+scrollY)-22)),w=$('#app').clientWidth,u=Math.min(1,Math.max(0,(MAP_FULL_W-w)/240));
 return Math.max(room,Math.round(room+(w*1.2-room)*u));
}
// A bot's chats and workers for the map: a worker hangs on the chat that called it. The same facts as the hover card.
function mapLeaves(id){
 const f=peekFacts(id),key=c=>c.token||c.name;
 const chats=[...f.activeChats,...f.idleChats].sort((a,b)=>Number(b.chat.home)-Number(a.chat.home)||(key(a)<key(b)?-1:1));
 const one=(w,chat)=>({key:w.key+(w.id||''),chat,name:prefsNow.cardTask==='off'?w.stateLabel:w.title,sub:prefsNow.cardTime==='off'?'':w.wait?T.heldShort+' · '+waitedFor(w.wait):w.stateLabel+shortAgo(w.elapsed),say:w.wait?w.stateLabel:'',on:liveNow(w),held:!!w.wait,bad:w.state==='failed',at:w.at,w});
 const workers=[...chats.flatMap(c=>c.workers.map(w=>one(w,key(c)))),...f.unlinked.map(w=>one(w,null))].sort((a,b)=>b.on-a.on||b.at-a.at);
 return {chats:chats.map(c=>({key:key(c),name:c.name,on:c.working})),workers};
}
// ---- The open map (map-open.js, map-scene.js) ----
// 'all', and every page of a layout without seats found ahead of time. Who stands with whom comes from the layout; where, from map-open.js.
const DIR_OF={left:'left',right:'right',top:'up',bottom:'down',rest:'left'};
function openInput(pid,A=arrangeFor(pid)){
 const lone=pid==='shared',groups=layoutTable(layoutNow),order=id=>botMeta(id)?.order??99;
 const bots=[...A.bots].filter(([id,b])=>!prefsNow.hiddenBots?.includes(id)&&(!lone||!b.proj)).sort(([p],[q])=>order(p)-order(q)||(p<q?-1:1)).map(([id,b])=>({id,proj:b.proj,grp:b.free||b.dock?'':b.grp,dock:b.dock,every:b.every,lead:!!b.proj&&botMeta(id)?.role==='manager',w:window.BotMapOpen.cardW(nameOf(id))}));
 return {view:pid,style:mapPrefs.layout==='orbit'?'orbit':'scatter',bots,
  projects:lone?[]:layoutNow.projects.map(p=>({id:p.id,title:p.title,dir:DIR_OF[PLACE_NAMES[p.side]],groups:groups.find(g=>g.id===p.id).groups.map(({id,title})=>({id,title}))}))};
}
const openPart=(pid,A)=>({input:openInput(pid,A),areas:mapPrefs.projectAreas==='on',titles:new Map(pid==='all'?layoutNow.projects.map(p=>[p.id,{text:p.title,side:p.side}]):[])});
// The plans: bot id -> its place, kept by the worker, so every window and the browser view show the same map (what the worker has none
// for, a browser keeps for itself: web.js). While the kept
// ones cannot be read, the map shows places worked out here and asks again: then the kept places are back, and only plans
// nobody had are stored.
const PLANS_AGAIN=15000,PLAN_MSG_MAX=60000;let mapPlans=null,plansAsked=false,plansKnown=false;
const plansRefused=new Map(); // signature -> a plan that is not taken (too large): the map goes on with it, and it is not sent again
const plansLater=()=>{plansKnown=false;setTimeout(()=>{plansAsked=false;if(paneHidden())plansLater();else askPlans()},PLANS_AGAIN)};
function askPlans(){
 if(plansAsked)return;plansAsked=true;
 Promise.resolve(orca.plugin.request('plans',{},{timeoutMs:5000})).then(r=>r?.plans,()=>null).then(kept=>{
  const mine=mapPlans;
  if(!kept||typeof kept!=='object'){mapPlans??={};plansLater()}
  else{plansKnown=true;mapPlans={...mine,...kept};for(const [sig,p] of plansRefused)if(mine?.[sig]===p)mapPlans[sig]=p;if(mine){for(const sig in mine)if(!kept[sig]&&plansRefused.get(sig)!==mine[sig])storePlan(sig,mine[sig]);botMap?.replan()}}
  if(!mine){if(arrangeFor(ui.project).open)drawMap();else prepareAll()} // asked ahead of time: nothing to draw yet
 });
}
// The signatures the layout of now can use: these plans go last when there are too many.
const plansUsed=()=>mapPages.filter(p=>arrangeFor(p.id).open).flatMap(p=>Object.keys(window.BotMapOpen.SHAPES).map(shape=>window.BotMapOpen.sigOf(openInput(p.id),shape)));
// What Orca counts a message as: 8 for a number, 4 for each entry, and the text. It takes 64 KiB at most.
const weigh=v=>typeof v==='string'?window.BotState.byteLength(v):!v||typeof v!=='object'?8:Object.keys(v).reduce((n,k)=>n+4+(Array.isArray(v)?0:window.BotState.byteLength(k))+weigh(v[k]),4);
function storePlan(sig,plan){
 const used=plansUsed(),light=[plan,plan.before&&{...plan,before:{...plan.before,before:undefined}},{...plan,before:undefined}].find(p=>p&&weigh({sig,plan:p,used})<PLAN_MSG_MAX); // without the plans before it where they are too much
 if(!light)return void plansRefused.set(sig,plan);
 Promise.resolve(orca.plugin.request('keepPlan',{sig,plan:light,used},{timeoutMs:5000})).catch(()=>null).then(r=>{if(r?.refused)plansRefused.set(sig,plan);else if(!r?.ok&&plansKnown)plansLater()});
}
function keepPlan(sig,plan){mapPlans[sig]=plan;if(plansKnown)storePlan(sig,plan)}
let prepareT=0;
function prepareAll(){clearTimeout(prepareT);if(!PROJECT_LIST.includes('all')||ui.project==='all')return;prepareT=setTimeout(()=>{if(!mapPlans)return askPlans();if(data&&botMap&&!paneHidden()&&ui.tab==='map'&&ui.project!=='all')botMap.prepare(openInput('all'))},2500)}
function mapModel(){
 const shown=data.bots.filter(id=>!prefsNow.hiddenBots?.includes(id));
 const edges=window.BotState.mapEdges(shown,flows,st?.decisions||[],Date.now(),0);
 // Dotted, with ◆: a decision still waits for the owner (an answer on its way no longer does).
 const waits=new Set(edges.filter(e=>e.events.some(x=>x.decision&&x.answer!=='sent')).map(e=>e.a==='ME'?e.b:e.a));
 const A=arrangeFor(ui.project),bots=shown.filter(id=>id!=='ME').map((id,i)=>{
  const m=botMeta(id),{proj,side,grp,title,hub,top,low,free}=A.bots.get(id);
  return {id,key:m?.seat||id,name:nameOf(id),side,grp,title,hub,top,low,free,lead:!!proj&&m?.role==='manager',order:m?.order??i,on:!!st?.byBot[id]?.active,wait:waits.has(id)};
 });
 const open=A.open?openPart(ui.project,A):null;
 return {rev:mapRev,seats:layoutNow.seats||null,pages:mapPages,side:ui.project,open,circles:mapPrefs.groupCircles!=='off',bots:[{id:'ME',key:'ME',name:meName(),side:0,grp:'',title:'',order:-1,on:false,wait:false},...bots],
  edges:edges.filter(e=>e.w>=TRACE_MIN&&e.events.some(x=>!x.decision)).map(e=>({key:e.key,a:e.a,b:e.b,w:e.w}))};
}
function makeMap(){
 botMap=window.BotMap3D.create(map,{still,room:mapRoom,leaves:mapLeaves,card,
  hidden:()=>paneHidden()||ui.tab!=='map'||map.hidden||!mapSeen,full:()=>document.documentElement.clientWidth, // it reaches from edge to edge (syncBleed)
  cards:()=>ui.workerCards===true,onCards:on=>{ui.workerCards=on;saveUi();choosePref({workerCards:on?'on':'off'})},lineScale:()=>({thin:.65,bold:1.45}[prefsNow.lineWidth]||1),
  workerButton:w=>peekReadOnly()?'<div class="gwk" role="img"></div>':'<button type="button" class="gwk" '+pkBtnAttrs(w.btn,'')+'></button>', // the web view opens nothing
  plans:()=>mapPlans,keepPlan,
  onMove:()=>{hidePeek();setHover({edge:null},true)},
  onEdge:info=>setHover({edge:info}),onEdgeClick:openEdgeActivity,
  onWhole:fitCards,onLand:lineLanded,onSide:pid=>projectTo(pid),onBot:id=>openDetail(id,null,'bot:'+id),
  onBlank:()=>{if(ui.selected&&!ui.full&&!detailClosing)closeDetail()}});
 window.botControlMap=botMap;
 try{new IntersectionObserver(es=>{const on=es.at(-1).isIntersecting;if(on!==mapSeen){mapSeen=on;botMap.wake()}}).observe(map)}catch{}
}
// Nothing to show here: say so, in the map's own place. No bots at all is a new Orca, not a fault.
function mapEmpty(){
 const all=!!data&&!data.bots.length,none=!!data&&(all||layoutNow.projects.length>0&&ui.project!=='all'&&!data.bots.some(id=>(mapPages.length<2?projectOfBot(id):pageOf(id))===ui.project));
 const says=data?.macOnly?T.macOnly:all?T.noBots:none?window.BotState.i18n.t('ui.noABotsInThisSnapshot',{a:pageTitle(ui.project)}):'',low=none&&[...arrangeFor(ui.project).bots].find(([,b])=>b.low||b.dock==='low')?.[0];
 map.classList.toggle('map-empty',none);
 // In the space it hangs under the lowest of the cards in the middle, so it never lies behind one.
 const under=says&&(low&&map.querySelector('.node[data-bot="'+CSS.escape(low)+'"]')||map.querySelector('.node.me'));
 // An element of its own: ::before and ::after of a card belong to its flash and its fading.
 let note=map.querySelector('.map-none');const host=under&&under.closest('.c3');
 if(!host){botMap?.note(null);return void note?.remove()}
 if(!note){note=document.createElement('p');note.className='map-none'}
 note.classList.toggle('of-page',!all); // the owner may stand near the map's side there: two short lines
 if(note.textContent!==says)note.textContent=says;if(note.parentNode!==host)host.append(note);
 botMap?.note(all?null:note); // workers may hang where it stands: then the map puts it below them (map-draw.js)
}
// 0.15.1: a file of the map can be missing on a page that otherwise works (one lost request). The map then keeps its
// loading look, the rest of the panel goes on, and the missing files are asked for again until they are here: at once, then
// after 1, 2, 4, 8 and every 15 seconds. A request with no answer in 12 seconds counts as lost. 
const MAP_FILES=[['BotMapLayout','map-layout'],['BotOpenSeats','map-open-seats'],['BotMapOpen','map-open'],['BotMapScene','map-scene'],['BotMapFit','map-fit'],['BotMapDraw','map-draw'],['BotMap3D','map3d']]; // in the order they need each other
const MAP_WAIT=12000;let mapTries=0,mapAsking=false,mapHung=false; // hung: the last try had no answer, so the next has addresses of its own and goes one file after another (the browser would wait for the first, and run nothing ordered before it)
const mapGone=()=>MAP_FILES.filter(([name])=>!window[name]);
function askMapFiles(){
 mapAsking=true;const hung=mapHung,again=hung?'?try='+mapTries:'';mapHung=false;
 const ask=([,file])=>new Promise(done=>{const s=document.createElement('script');s.async=hung;const end=()=>{clearTimeout(t);s.remove();done()},t=setTimeout(()=>{mapHung=true;end()},MAP_WAIT);s.onload=s.onerror=end;s.src='./'+file+'.js'+again;document.body.append(s)});
 (hung?mapGone().reduce((p,f)=>p.then(()=>ask(f)),Promise.resolve()):Promise.all(mapGone().map(ask))).then(()=>{
  mapTries++;
  if(!mapGone().length){mapAsking=false;drawMap();trace()}
  else setTimeout(askMapFiles,Math.min(15000,500*2**mapTries));
 });
}
let cameraSet=false;
function customCamera(reset=false){
 if(!botMap||!botMap.look||cameraSet&&!reset)return;
 const tilt={flat:-.16,tilted:.18}[prefsNow.tilt]||0,zoom={near:1.15,far:.88}[prefsNow.zoom]||1;
 if(tilt||zoom!==1)botMap.look({tilt,zoom});else if(reset)botMap.whole();
 cameraSet=true;
}
function drawMap(){
 if(ui.tab!=='map'||!data||!$('#mapview').clientWidth)return;
 if(botList.show())return;
 syncBleed();drawWorkStrip();
 if(!botMap){if(mapGone().length){if(!mapAsking)askMapFiles();return}makeMap()}
 const open=arrangeFor(ui.project).open;if(open&&!mapPlans){askPlans();return}
 map.classList.remove('loading');map.classList.toggle('open',open);
 map.querySelectorAll('.node[data-bot]').forEach(paintCard);
 botMap.layout();botMap.sync(mapModel());customCamera();mapEmpty();prepareAll();
 fitCards(map);paintSelection();drawEdgeTip();
}
// Another width or height: the same map, fitted.
function fitMap(){
 if(ui.tab!=='map'||!data)return;
 if(map.hidden!==mapListOn()||map.hidden)return drawMap();
 syncBleed();botMap?.layout();
}
// Details opened on a bot: when its card is out of view, or the column leaves the map so little room that names get
// too small, the map goes to it (and back when they close). An open map is asked as it will be then: how wide, how much of it under the column.
const NAME_MIN=8.5;let mapWent=false; // px: a name on an open map smaller than this is hard to read
function mapGo(id){
 if(ui.tab!=='map'||!botMap||botMap.list)return;
 const c=content(),page=document.documentElement.clientWidth,over=wide()&&sideRoom()?(page-c)/2-24:0,past=over&&Math.max(0,over-Math.min(420,Math.max(320,over-16))),room=wide()&&!over?(page+c)/2-detailW()-8:page; // as panel-tabs.js syncBleed makes it
 const w=c-detailW()-24,f=window.BotMapLayout.frameFor(w,botMap.height),name=botMap.nameAt(id,room),small=wide()&&!sideRoom()&&(name===null?f.base<.594+.13*f.t:name<NAME_MIN);
 if(small&&(botMap.orbit||mapWent)||!botMap.sees(id,room,over,past)){mapWent=botMap.orbit||mapWent;botMap.approach(id)}
}
function mapReturn(){if(mapWent)botMap.whole();mapWent=false}
// Esc, and a press on empty map (map3d.js): back to the view it starts with. False when it is there.
function mapBack(){if(ui.tab!=='map'||!botMap||botMap.list||botMap.front)return false;mapWent=false;botMap.whole();return true}
// A card's second row says itself shorter until it fits its one line (data-fit, panel.html): "9 Workers", "9 Wkrs", and on a phone
// "9 W", then "1 C" for the chats. The buttons' own labels keep the whole words.
function fitCards(host){
 for(const r3 of host.querySelectorAll('.node:not(.me) .cr3')){
  if(r3.closest('.c3[data-step="1"],.c3[data-step="2"]'))continue; // folded: fitted when it opens (onWhole)
  const w=r3.clientWidth,k=w+'|'+(r3.dataset.h||'');if(!w||r3.dataset.fitKey===k)continue;r3.dataset.fitKey=k;
  for(let n=0;n<=6;n++){r3.dataset.fit=n;if(rowFits(r3,n<2?6:0))break}
 }
}
// `spare`: room asked for on top. The steps with the "|" need some, or "1 Worker" and "✓ 6" all but touch; the next step only drops the "|".
function rowFits(r3,spare=0){
 const cs=getComputedStyle(r3),room=r3.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),gap=parseFloat(cs.columnGap)||0,kids=[...r3.children];
 return kids.reduce((s,e)=>s+Math.max(e.scrollWidth,e.offsetWidth),0)+gap*Math.max(0,kids.length-1)<=room+0.5-spare;
}
