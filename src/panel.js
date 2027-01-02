// Bot Control panel (0.6.0; version shown in the header comes from orca-plugin.json through the worker): Now (what needs the owner, task first), Map (bots and their messages), and
// one details view per bot (a column on the right when the map keeps 368 px, else a full switch).
// Every change to the data goes through BotState.deriveState (src/state.js); this file only draws.
const {i18n:I18,deriveState,phrase,gist,fill,ask,askLine,formatDecisionAnswer,normalizeEventId,groups,CLOSED,STRINGS:T,usageAgents,activeWorkTasks,workTrace,resolvedSummary,workerWords,countLive,projectOf,PROJECT_META,TRACE_MIN,ownerText,normalizeOwnerName,setOwnerName,timeZone,tzLabel,tzParts,formatTz,formatTime,formatDateTime,formatMd,formatMdShort,formatHm,formatMdHm,formatDayLabel}=window.BotState;
const ownerName=()=>normalizeOwnerName(data?.ownerName??'');
const meName=()=>ownerText('name',ownerName());
const whereText=w=>{const s=String(w||'').trim();return s?(/^(?:the|this)\s+/i.test(s)?s:I18.lang==='en'?'the '+s:s):I18.t('ui.theOtherOrca')};
const sourceHostText=()=>{const s=data?.source?.name;return s&&s!=='this Orca'?(I18.lang==='en'?s+'’s':s):I18.t(I18.lang==='en'?'ui.theOtherOrcaS':'ui.theOtherOrca')};
let data=null,flows=[],jobs=[],st=null,booted=false;
const $=s=>document.querySelector(s),root=document.documentElement;
const map=$('#map'),projInd=$('#proj-ind');
const nowEl=$('#now'),detail=$('#detail'),dBody=detail.querySelector('.d-body');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=false; // Motion: Off (panel-settings.js)
const safe=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const typing=t=>!!t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const clampN=(v,a,b)=>Math.min(Math.max(v,a),Math.max(a,b));

// ---- A press must not lose its button to a redraw (Work list, details, the map's work chips, the hover card) ----
// Drawing an area again replaces its buttons, and a browser gives no click when the button let go is not the one
// pressed. So a press (main button, touch, Space) in an area holds that area's drawing; only the last draw is kept and
// runs once after the release. The click comes with the release, so that waits a moment; what the click itself draws is
// drawn at once. However the press ends (let go elsewhere, cancelled, window or tab left), it lets go; an end that
// never came is over after HOLD_MAX, with the next data.
const HOLD_AFTER=50,HOLD_MAX=10000;
let pressIn=null,pressBy='',pressAt=0,lateDraw=null,lateTimer=0;
function runLate(){clearTimeout(lateTimer);pressIn=null;const l=lateDraw;lateDraw=null;l?.draw(l.force)}
function pressEnd(){if(!pressIn)return;clearTimeout(lateTimer);lateTimer=setTimeout(runLate,HOLD_AFTER)}
function pressStart(el,e){
 if(e.type==='pointerdown'?e.button!==0:e.key!==' '||typing(e.target))return;
 if(lateDraw&&lateDraw.el!==el)runLate();
 clearTimeout(lateTimer);pressIn=el;pressBy=e.type;pressAt=Date.now();
}
function holdPresses(el){for(const n of ['pointerdown','keydown'])el.addEventListener(n,e=>pressStart(el,e),true)}
// First line of an area's drawing: true = pressed now, draw(force) runs after the release.
function held(el,draw,force=false){
 if(pressIn===el&&Date.now()-pressAt>HOLD_MAX)pressIn=null;
 if(pressIn===el){lateDraw={el,draw,force:force||!!lateDraw?.force};return true}
 if(lateDraw?.el===el)lateDraw=null;
 return false;
}
// The area is gone (the hover card closed): nothing is pressed in it and nothing waits.
function dropHold(el){if(pressIn===el){pressIn=null;clearTimeout(lateTimer)}if(lateDraw?.el===el)lateDraw=null}
for(const n of ['pointerup','pointercancel','dragend','contextmenu','blur'])addEventListener(n,e=>{if(n!=='blur'||e.target===window)pressEnd()},true);
addEventListener('keyup',e=>{if(e.key===' ')pressEnd()},true);
addEventListener('pointermove',e=>{if(pressBy==='pointerdown'&&e.pointerType==='mouse'&&!e.buttons)pressEnd()},true);
document.addEventListener('visibilitychange',pressEnd);
addEventListener('click',()=>{if(!pressIn)return;pressEnd();pressIn=null},true);
const still=()=>paused||reduced.matches;
var botMap=null; // the bot map (map3d.js), made by panel-map.js on the first draw
const kind=()=>['',I18.t('event.question'),I18.t('ui.handoff'),I18.t('ui.reply'),I18.t('ui.prompt')];
const hue=['','gold','blue','mint','gold'];

// ---- What the person did: kept for the whole panel session, by id, never by position. ----
// project, tab, selected bot, the target row it was opened for, which sections and rows are open,
// how many rows each list shows, and what a folded section had already shown (for "+N").
const ui={findList:false,setBot:null,project:'',tab:'map',workFilter:'open',scopeAllDecisions:false,workTarget:null,selected:null,target:null,setup:false,open:new Map(),shown:new Map(),seen:new Map(),back:null,full:false,actTab:new Map(),actPair:null};
let nowDrawnKey='';
const SEC=()=>({
 decisions:{title:I18.t('ui.decisions'),open:true,first:3,step:3},
 attention:{title:I18.t('state.attention'),open:true,first:3,step:3},
 blocked:{title:I18.t('work.list.blocked'),open:true,first:3,step:3},
 replies:{title:I18.t('state.reply'),open:true,first:3,step:5},
 running:{title:I18.t('work.sections.running'),open:true,first:3,step:5},
 waiting:{title:I18.t('work.wait.none'),open:false,first:5,step:5},
 recent:{title:I18.t('ui.recentMessages'),open:false,first:5,step:5},
 loose:{title:I18.t('work.sections.loose'),open:false,first:5,step:5},
 putoff:{title:I18.t('later.title'),open:false,first:20,step:20},
 closed:{title:I18.t('work.sections.closed'),open:false,first:5,step:10}
});
const DSEC=()=>({
 now:{title:I18.t('work.list.now'),open:true,first:3,step:5},
 decisions:{title:I18.t('ui.decisions'),open:true,first:3,step:5},
 attention:{title:I18.t('state.attention'),open:true,first:3,step:5},
 blocked:{title:I18.t('work.list.blocked'),open:true,first:3,step:5},
 replies:{title:I18.t('state.reply'),open:true,first:3,step:5},
 waiting:{title:I18.t('work.wait.none'),open:false,first:5,step:5},
 messages:{title:I18.t('ui.recentMessages'),open:true,first:5,step:5},
 chats:{title:I18.t('ui.chatsAndWorkersLast24H'),open:false,first:8,step:10},
 completed:{title:I18.t('ui.completed'),open:false,first:5,step:5},
 stopped:{title:I18.status('Stopped'),open:false,first:5,step:5}
});
const isOpen=(k,def)=>ui.open.has(k)?ui.open.get(k):def;

// ---- Times ----
// Day separators in Activity: Today, Yesterday, or the date (active timezone).
function dayLabel(ms){return formatDayLabel(ms)}
function dateLabel(ms){return formatDateTime(ms)}
function span(m){return m<1?I18.t('time.now'):m<60?I18.t('usage.agoMinLong',{n:m}):m<1440?I18.t('usage.durHours',{n:Math.round(m/60)}):I18.t('usage.timelineDayShort',{n:I18.number(Math.round(m/1440))})}
function past(t){return t===I18.t('time.now')?t:I18.t('time.ago',{t})}
function ago(ms,est=false){
 if(!ms)return '';
 const m=Math.max(0,Math.round((Date.now()-ms)/60000)),t=span(m);
 return '<time title="'+safe(dateLabel(ms)+' '+tzLabel(ms)+(est?' ('+I18.t('ui.estimatedFromItsStart')+')':''))+'">'+(est?'~':'')+past(t)+'</time>';
}
// 0.15.5: how long a worker has waited for its command, in plain words, and the state with it.
const waitedFor=ms=>{const m=Math.max(0,Math.round((Date.now()-ms)/60000));return m<1?I18.t('ui.1Min'):span(m)};
const waitWords=ms=>T.held+' · '+waitedFor(ms);
// The dot of running work: full while something works, a ring when all of it waits.
const runDot=wait=>wait?'<i class="dot held"></i>':'<i class="dot" style="background:var(--mint)"></i>';
function lasted(ms){if(!ms)return '';const m=Math.max(0,Math.round((Date.now()-ms)/60000));return '<time title="'+safe(I18.t('ui.sinceT',{t:dateLabel(ms)+' '+tzLabel(ms)}))+'">'+(m<1?I18.t('ui.1Min'):span(m))+'</time>'}
function until(ms){if(!ms)return '';const m=Math.round((ms-Date.now())/60000);return '<time title="'+safe(dateLabel(ms)+' '+tzLabel(ms))+'">'+(m<=0?I18.t('usage.timelineNow'):I18.t('ui.inT',{t:span(m)}))+'</time>'}

// ---- Names, places, icons ----
const botMeta=id=>data?.meta&&typeof data.meta==='object'?data.meta[id]||null:null;
const projectOfBot=id=>projectOf(id,data?.meta);
const isSharedBot=id=>projectOfBot(id)==='shared'&&layoutNow.projects.length>0&&!sideOf(id); // seen beside every project
const isHub=id=>{const m=botMeta(id);return m?.role==='manager'&&m.group!=='shared'};
const botNamesFor=id=>{const m=botMeta(id);return m?[m.name,...m.aliases||[]]:[id]};
const fullBotName=id=>{const m=botMeta(id);return m?.name||''};
const projectShort=p=>PROJECT_META[p]?.short||p;
const displayName=id=>{if(id==='ME')return meName();const m=botMeta(id);return m?.display||m?.name||id};
const nameOf=id=>displayName(String(id||''));
const groupTitle=id=>arranged.bots.get(id)?.title||'';
function family(id){
 const m=botMeta(id),shared=projectShort('shared');
 if(!m)return I18.t('work.list.headings.0');
 if(m.group==='shared')return shared+({manager:' · '+I18.t('ui.admin')+'',ops:' · '+I18.t('ui.ops')+''}[m.role]||'');
 if(m.role==='manager')return I18.t('ui.coordinator');
 if(m.role==='remote')return st?.byBot?.[id]?.remote?I18.t('runs.on',{a:st.byBot[id].remote.where}):m.display;
 if(m.role==='ops')return I18.t('ui.runsAdminTasks');
 return (isSharedBot(id)?shared+' · ':'')+(groupTitle(id)||I18.t('work.list.headings.0'));
}
const ICONS={
 bot:'<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4.5M9.5 4.5h5"/><circle cx="9" cy="14" r="1.2"/><circle cx="15" cy="14" r="1.2"/>',
 compass:'<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
 wrench:'<path d="M14.5 4.2a4.5 4.5 0 0 0-4.8 6.1L4 16v4h4l5.7-5.7a4.5 4.5 0 0 0 6.1-4.8l-2.9 2.9-3-1-1-3z"/>',
 shield:'<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/>',
 map:'<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20"/>',
 users:'<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.5-3 2.8-4.5 5.5-4.5s5 1.5 5.5 4.5"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M16.5 14.5c2 0 3.6 1 4 3.5"/>',
 globe:'<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/>',
 briefcase:'<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M8.5 7.5V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5v2M3 12.5h18"/>',
 flag:'<path d="M5 21V4M5 4h12l-2.5 4.5L17 13H5"/>',
 code:'<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16"/>',
 inbox:'<path d="M3 13l2.5-8h13L21 13v6H3zM3 13h5l1.5 3h5l1.5-3h5"/>',
 lifebuoy:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9"/>',
 flask:'<path d="M9 3h6M10 3v6.5L4.8 18.3A1.8 1.8 0 0 0 6.4 21h11.2a1.8 1.8 0 0 0 1.6-2.7L14 9.5V3M7.3 15h9.4"/>',
 radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6.4-6.4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
 rocket:'<path d="M9.5 14.5l-3-3C8 6.5 11.5 3.5 20 3c-.5 8.5-3.5 12-8.5 13.5zM6.5 11.5H3.5l2.5-4h4.5M12.5 17.5v3l4-2.5v-4.5M4.5 19.5c.3-1.8 1-2.6 2.4-3"/>',
 eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 pull:'<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v10M18 17V9.5A3.5 3.5 0 0 0 14.5 6H11M13 3.5L10.5 6 13 8.5"/>',
 ticket:'<path d="M3 7.5V6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 6v2.5M15 11v2M15 15.5V18"/>',
 translate:'<path d="M3 5.5h9M7.5 3v2.5M10 5.5c-.8 4-2.8 7-6 9M5.5 9.5c1.2 2 3 3.6 5 4.5M13 21l4-9 4 9M14.4 18h5.2"/>',
 calendar:'<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3"/>',
 hash:'<path d="M5 9h15M4 15h15M10.5 3.5L8.5 20.5M15.5 3.5l-2 17"/>',
 pen:'<path d="M12.5 20.5h8M16 4l4 4L8.5 19.5l-5 1 1-5z"/>',
 doc:'<path d="M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6"/>',
 phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
 server:'<rect x="3.5" y="4" width="17" height="7" rx="1.5"/><rect x="3.5" y="13" width="17" height="7" rx="1.5"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>'
};
// The role glyph: only for a bot with no picture (another Shared bot, an unknown project) or a picture that failed.
const icon=id=>'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+(ICONS[data?.icons?.[id]]||ICONS.bot)+'</svg>';
// A bot wears its project's picture, a new bot of the project too with no list to update; without one, its glyph.
const avatar=(id,cls='')=>{const k=pictureKey(id);if(!k)return icon(id);const u=picture(k);
 return '<img class="bav'+(cls?' '+cls:'')+'" alt=""'+(u?' src="'+u+'"':'')+' decoding="async" draggable="false" data-art="'+k+'" data-glyph="'+safe(id)+'">'};
// A failed avatar becomes its glyph, wherever it is.
document.addEventListener('error',e=>{const im=e.target;if(im?.classList?.contains('bav')){const t=document.createElement('template');t.innerHTML=icon(im.dataset.glyph);im.replaceWith(t.content.firstChild)}},true);
const STATE_WORD=()=>({attention:I18.t('state.attention'),blocked:I18.t('work.list.blocked'),reply:I18.t('state.reply'),running:I18.t('work.sections.running'),waiting:I18.t('work.wait.none'),scheduled:I18.t('work.sections.scheduled'),idle:I18.t('ui.idle')});
const stateWord=k=>k==='decision'?ownerText('decisionFor',ownerName()):STATE_WORD()[k];

// ---- Who is working: live data, else workers In progress, plus the bots' own panes. ----
const panes=new Map();
function working(){
 // 0.6.1: only the bots' own chats (the live busy list, else busy panes). Workers in progress are
 // counted by deriveState itself, so "its chat" and "N workers" stay apart.
 const set=new Set(Array.isArray(data?.busy)?data.busy:[]);
 for(const p of panes.values())if(p.working)set.add(p.bot);
 return showWorking(set); // 0.15.8: a bot whose line is still on its way is not shown yet
}
// The one place state is computed: after any change to data, jobs, flows or panes.
function derive(){
 if(!data)return null;
 st=deriveState({...data,workers:jobs,flows,answering:answering(),putOff:putOff.active()},Date.now(),working());
 reconcileDrafts();
 window.botControlState=st;
 return st;
}

// ---- Layout mode, from the container's width (never the window's) ----
// 0.6.2: the details column sits beside the main area whenever the main area keeps MAIN_MIN px
// (the map compacts distant groups below 628 px of content width; Work rows have their own narrow form below 420 px).
// Narrower than that, the details replace the view (a full switch with Back). The column is
// 360 px, or 320 px when the content is under 1000 px.
const MAIN_MIN=400;
const content=()=>{const a=$('#app'),cs=getComputedStyle(a);return a.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)};
const detailW=()=>content()>=1000?360:320;
// 0.15.2: full, the page may lose its scrollbar and so gain 15 px; that alone never brings the column back (it would go
// back and forth for ever), so from full it takes 20 px more.
function wide(){return content()-detailW()-24>=(ui.tab==='map'?368:MAIN_MIN)+(ui.full?20:0)}
// 0.10.4, wide monitors: the content stays centred with a panel's room kept free on both sides (#app's
// max-width in panel.html). When the window has that room, the details open in it: a fixed panel right of the
// content, so nothing in the content moves, resizes or is laid out again. SIDE_MIN is what it takes: the
// panel's 320 px, 24 px to the content, 16 px to the window edge. Asked of the window's own width (scrollbar
// included, 16 px): a scrollbar that comes or goes with the form can then never flip the form back.
const SIDE_GAP=24,SIDE_EDGE=16,SIDE_MIN=320+SIDE_GAP+SIDE_EDGE,SIDE_MAXW=420,APP_BASE=1362;
const sideRoom=()=>innerWidth>=APP_BASE+2*SIDE_MIN+16;
const beside=()=>document.body.classList.contains('side');
function layoutMode(){
 const w=wide(),side=w&&sideRoom();
 document.body.classList.toggle('wide',w);
 document.body.classList.toggle('side',side);
 let dw=detailW();
 if(side){
  const r=$('.body').getBoundingClientRect(),free=document.documentElement.clientWidth-r.right;
  dw=Math.round(clampN(free-SIDE_GAP-SIDE_EDGE,320,SIDE_MAXW));
  detail.style.setProperty('--dl',Math.round(r.right+SIDE_GAP)+'px');
 }
 $('.body').style.setProperty('--dw',dw+'px');
 // The column exists only while something is in it (or while it closes); until then the list
 // and map use the width.
 document.body.classList.toggle('picked',asideOn()||detailClosing);
 document.body.classList.toggle('full',!w&&ui.full);
 if(!w&&asideOn()){ui.full=true;document.body.classList.add('full')}
 if(w&&ui.full){ui.full=false;document.body.classList.remove('full')}
}
// The column's width (and the gap) animate open and closed; the main area reflows every frame and the
// map re-routes its lines on each one (reflow(), from the ResizeObserver). Motion off: instant.
// It holds a bot's details (ui.selected) or the settings (ui.setup, only setupShown in panel-settings.js sets it), never both.
const asideOn=()=>!!(ui.selected||ui.setup);
let detailClosing=false,setupLeaving=false,detailAnim=null;
const D_OPEN=220,D_CLOSE=180;
function slideDetail(open,then){
 const body=$('.body');
 detailAnim?.cancel();detailAnim=null;
 if(still()||!document.body.classList.contains('wide')){then?.();if(ui.tab==='map')drawMap();return}
 if(beside()){
  // Beside the content: only the panel itself comes and goes (opacity and 12 px of travel).
  detail.classList.add('moving');
  const out={opacity:0,transform:'translateX(12px)'},on={opacity:1,transform:'none'};
  const a=detail.animate(open?[out,on]:[on,out],{duration:open?D_OPEN:D_CLOSE,easing:open?EASE_OUT:EASE_IN,fill:open?'none':'forwards'});
  detailAnim=a;
  let done=false;const end=()=>{if(done)return;done=true;clearTimeout(t);if(detailAnim===a)detailAnim=null;detail.classList.remove('moving');then?.();a.cancel();if(ui.tab==='map')syncBleed()};
  const t=setTimeout(end,(open?D_OPEN:D_CLOSE)+60);a.onfinish=end;a.oncancel=()=>{if(!done){done=true;clearTimeout(t);detail.classList.remove('moving')}};
  if(ui.tab==='map'&&data)syncBleed();
  return;
 }
 const dw=detailW(),shut={gridTemplateColumns:'minmax(0px, 1fr) 0px',columnGap:'0px'},full={gridTemplateColumns:'minmax(0px, 1fr) '+dw+'px',columnGap:'24px'};
 detail.classList.add('moving');
 const a=body.animate(open?[shut,full]:[full,shut],{duration:open?D_OPEN:D_CLOSE,easing:open?EASE_OUT:EASE_IN});
 detail.animate(open?[{opacity:0},{opacity:1}]:[{opacity:1},{opacity:0}],{duration:open?D_OPEN:D_CLOSE,easing:open?EASE_OUT:EASE_IN,fill:open?'none':'forwards'});
 detailAnim=a;
 // While the column moves, the map takes its form and routes its lines in every frame, in the frame
 // itself (rAF runs after the animation is sampled and before paint), so no frame shows lines from
 // the frame before. The ResizeObserver path alone would lag one frame.
 const follow=()=>{if(detailAnim!==a)return;if(ui.tab==='map'&&data)fitMap();else if(data)fitChains();requestAnimationFrame(follow)};
 requestAnimationFrame(follow);
 // The end is the animation's finish or a timer, whichever comes first: a panel that is not painted
 // (hidden, or a frame Orca does not draw) never advances its animations, and a stuck one would hold
 // the column at its first frame. So the end always cancels them and the CSS state takes over.
 let done=false;const end=()=>{if(done)return;done=true;clearTimeout(t);if(detailAnim===a)detailAnim=null;detail.classList.remove('moving');a.cancel();detail.getAnimations().forEach(x=>x.cancel());then?.();if(ui.tab==='map')drawMap();reflow()};
 const t=setTimeout(end,(open?D_OPEN:D_CLOSE)+60);a.onfinish=end;a.oncancel=()=>{if(!done){done=true;clearTimeout(t);detail.classList.remove('moving');detail.getAnimations().forEach(x=>x.cancel())}};
}

// ---- Project Scoping (one project at a time, with the Shared bots visible in each) ----
// The other projects, the one where most waits first.
const otherProjects=(pid=ui.project)=>(pid==='all'?[]:PROJECT_LIST.filter(p=>p!==pid&&p!=='all')).map(id=>{
 // The page of the bots without a project counts only its own: the ones seen on every page are in this one's list already.
 const own=(st?.projects?.[id]?.tasks||[]).filter(t=>id!=='shared'||pageOf(t.bot)===id),all=own.filter(t=>t.axes.includes('decision')).length;
 return {id,all,waiting:all-own.filter(t=>t.answer==='sent').length}}).sort((a,b)=>b.waiting-a.waiting);
// A bot whose items were not read has no say in "nothing".
const unreadIn=bots=>[...bots].some(id=>st?.byBot?.[id]?.unreadItems);
function scopedBotSet(pid=ui.project){
 if(!st?.projects||pid==='all')return new Set(data?.bots||[]);
 return new Set([...(st.projects.shared?.bots||[]).filter(b=>pageOf(b)===pid||!sideOf(b)),...(st.projects[pid]?.bots||[])]);
}
function projectScope(s,pid=ui.project){
 if(!s)return null;
 if(!data?.meta||!s.projects||pid==='all')return s;
 const bots=scopedBotSet(pid);
 const tasks=(s.tasks||[]).filter(t=>bots.has(t.bot));
 const runningRows=(s.runningRows||[]).filter(r=>!r.bot||bots.has(r.bot));
 const selfRunning=(s.selfRunning||[]).filter(b=>bots.has(b));
 const requests=(s.loose?.requests||[]).filter(r=>bots.has(r.bot)||(r.peer&&bots.has(r.peer)));
 const settledAsks=(s.settledAsks||[]).filter(r=>bots.has(r.bot)||(r.peer&&bots.has(r.peer)));
 const open=tasks.filter(t=>!CLOSED.includes(t.status));
 const taskCounts={
  open:open.length+runningRows.length,
  closed:tasks.length-open.length,
  all:tasks.length,
  decisions:tasks.filter(t=>t.axes.includes('decision')).length,
  attention:tasks.filter(t=>t.axes.includes('attention')).length,
  blocked:tasks.filter(t=>t.axes.includes('blocked')).length,
  running:tasks.filter(t=>t.axes.includes('running')).length+runningRows.length
 };
 const chatBots=(s.runningNow?.chatBots||[]).filter(b=>bots.has(b));
 const runningNow={...countLive((s.active||[]).filter(w=>bots.has(w.bot)),tasks,(s.loose?.workers||[]).filter(w=>!w.bot||bots.has(w.bot))),chats:chatBots.length,chatBots,items:taskCounts.running};
 const activeBots=(s.activeBots||[]).filter(b=>bots.has(b));
 return {...s,tasks,runningRows,selfRunning,loose:{...(s.loose||{}),requests},settledAsks,taskCounts,runningNow,activeBots};
}
const otherProjectDecisions=(pid=ui.project)=>otherProjects(pid).reduce((n,p)=>n+p.all,0);


// ---- Rows ----
function question(d){
 const text=d.question||'';
 // Options shown apart only when the question text does not already list them.
 const extra=d.options.filter(q=>!q.options.every(o=>text.includes(o)));
 return (text?'<p class="q">'+rich(text)+'</p>':'<p class="mut">'+I18.t('ui.noQuestionText')+'</p>')+
  (extra.length?'<div class="opts">'+extra.map(q=>(q.prompt?'<b>'+safe(q.prompt)+'</b>':'')+q.options.map((o,i)=>'<span>– '+safe(o)+(i===q.recommended?' <span class="rec">'+I18.t('ui.recommended')+'</span>':'')+'</span>').join('')).join('')+'</div>':'');
}
// A sentence frame with the option in it: the option is set apart by weight, not by quote marks.
const fillQ=(f,o)=>safe(f).replace('{o}',()=>'<span class="qt">'+safe(o)+'</span>');
// The disclosure chevron: drawn in a 16 px box so it turns about its centre and sits on the icon axis.
const CHEV='<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.5 4.5 10 8l-3.5 3.5"/></svg>';
const resultIcon=s=>s==='Failed'?['✕','fail']:['!','warn'];

// ---- 0.6.1 folding: one motion for every expand and collapse ----
// The open part sits in .fx > .fx-in (grid rows 0fr→1fr, opacity, a 4 px slide); the class fx-anim is on
// it while it moves (the tests read it). Opening draws it, then lets it grow from shut; closing shrinks
// it, then draws without it. Motion off: no classes, no wait.
const OPEN_MS=200,CLOSE_MS=180;
const fxWrap=(k,html)=>'<div class="fx" data-fx="'+safe(k)+'"><div class="fx-in">'+html+'</div></div>';
const fxFind=k=>document.querySelector('.fx[data-fx="'+CSS.escape(k)+'"]');
// The motion runs through the Web Animations API (it starts at once and is the same in every engine);
// the CSS .shut state is where it ends.
const EASE_OUT='cubic-bezier(.2,.7,.3,1)',EASE_IN='cubic-bezier(.55,0,.75,.35)';
function fxDone(el,ms){clearTimeout(el._fx);el._fx=setTimeout(()=>el.classList.remove('fx-anim','closing'),ms+40)}
function fxRun(el,open,then){
 const inner=el.firstElementChild,ms=open?OPEN_MS:CLOSE_MS,o={duration:ms,easing:open?EASE_OUT:EASE_IN,fill:'both'};
 const shut={gridTemplateRows:'0fr',opacity:0},full={gridTemplateRows:'1fr',opacity:1};
 el.classList.add('fx-anim');el.classList.toggle('closing',!open);
 el.getAnimations().forEach(a=>a.cancel());
 const a=el.animate(open?[shut,full]:[full,shut],o);
 inner?.animate(open?[{transform:'translateY(-4px)'},{transform:'none'}]:[{transform:'none'},{transform:'translateY(-4px)'}],o);
 // Ends on the animation's finish, or on a timer when the frame is not painted (a hidden panel
 // does not run its animations), whichever comes first.
 let done=false;const end=()=>{if(done)return;done=true;clearTimeout(t);el.classList.remove('fx-anim','closing');if(open){el.getAnimations().forEach(x=>x.cancel());inner?.getAnimations().forEach(x=>x.cancel())}then?.()};
 const t=setTimeout(end,ms+40);a.onfinish=end;
}
function fxOpen(el){if(!el||still())return;el.classList.remove('shut');fxRun(el,true)}
function fxClose(el,then){if(!el||still()){then();return}fxRun(el,false,then)}
const closing=new Set();
function toggleFx(k,def,draw,btn){
 if(closing.has(k))return;
 const open=!isOpen(k,def);
 btn?.setAttribute('aria-expanded',String(open));
 btn?.closest('li')?.classList.toggle('open',open);
 if(open){ui.open.set(k,true);keep(draw);fxOpen(fxFind(k));return}
 closing.add(k);
 fxClose(fxFind(k),()=>{closing.delete(k);ui.open.set(k,false);keep(draw)});
}
// Height animation for an element that is already there (clamped text, the map's help): measure,
// change, animate from the old height to the new one.
function grow(el,change){
 if(!el){change();return}
 if(still()){change();return}
 const h0=el.getBoundingClientRect().height;change();const h1=el.getBoundingClientRect().height;
 if(Math.abs(h1-h0)<1)return;
 el.classList.add('fx-anim');
 const a=el.animate([{height:h0+'px',overflow:'hidden'},{height:h1+'px',overflow:'hidden'}],{duration:h1>h0?OPEN_MS:CLOSE_MS,easing:h1>h0?'cubic-bezier(.2,.7,.3,1)':'cubic-bezier(.55,0,.75,.35)'});
 a.onfinish=a.oncancel=()=>el.classList.remove('fx-anim');
}

// ---- 0.6.1 actions in an open row: real buttons with an icon and a label, each says what it did ----
const AB_SVG={item:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
 chat:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
 pr:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v10M18 17V9.5A3.5 3.5 0 0 0 14.5 6H11"/></svg>'};
const ab=(act,label,attrs,svg,tip)=>'<button class="ab" data-act="'+act+'" '+attrs+' title="'+safe(tip||label)+'">'+svg+'<span>'+safe(label)+'</span></button>';
const itemBtn=(bot,n,label)=>ab('item',label||fill(T.openItemOf,{a:nameOf(bot),n}),'data-bot="'+safe(bot)+'" data-number="'+n+'"'+(data?.cached?' disabled':''),AB_SVG.item,T.openItemTip);
// 0.15.4: in the web view only a Home chat this computer's Orca can open (web.js); in Orca every chat.
const canChat=tok=>!!tok&&(!orca.web||!!orca.web.opensChat?.(tok));
const chatBtn=bot=>{const tok=canChat(data?.home?.[bot])?data.home[bot]:'',l=I18.t('ui.openHomeChat3')+nameOf(bot);
 return ab('chat',l,'data-token="'+safe(tok||'')+'" data-who="'+safe(bot)+'"'+(tok?'':' disabled'),AB_SVG.chat,tok?l:data?.cached?T.chatSaved:fill(T.noChat,{a:nameOf(bot)}))};
const prBtn=p=>ab('url',I18.t('ui.openA',{a:p.ref}),'data-url="'+safe(p.url)+'" data-ref="'+safe(p.ref)+'"',AB_SVG.pr,fill(T.openPrTip,{r:p.ref}));
const acts=list=>{const h=list.filter(Boolean).join('');return h?'<div class="acts">'+h+'</div>':''};
// A message's own words, clamped to three lines; "More" shows the rest (it appears only when cut).
const bodyText=(k,t)=>t?'<p class="body-t'+(isOpen('txt:'+k,false)?' full':'')+'" data-txt="'+safe(k)+'">'+rich(t)+'</p><button class="body-m" data-act="txt" data-txt="'+safe(k)+'" hidden>'+(isOpen('txt:'+k,false)?T.less:T.more)+'</button>':'';
// 0.10.4: bots write their descriptions with **bold** and "- " lists. Only those two are read: the text is escaped
// first, so nothing in it can become markup; everything else (links, code, headings, HTML) stays as written.
// A pair of ** counts when it hugs its words on one line; a lone ** or 2 ** 3 stays as typed. Options, titles
// and button labels are plain (they are sent back word for word).
const rich=t=>safe(t).replace(/^([ \t]*)[-*]([ \t]+)(?=\S)/gm,'$1•$2').replace(/\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*(?!\*)/g,'<b>$1</b>');
function clampBodies(){for(const p of document.querySelectorAll('.body-t')){const b=p.nextElementSibling;if(!b?.classList.contains('body-m'))continue;b.hidden=!(p.classList.contains('full')||p.scrollHeight>p.clientHeight+1)}}
// A question between bots, opened: its words, who asked whom and when, what happened after, and the
// two chats. The request id is small muted meta, never the content.
function askBody(r){
 const s=r.settled,f=[];
 f.push('<span>'+safe(fill(T.askedBy,{a:nameOf(r.bot),b:r.peer?nameOf(r.peer):'?'}))+' <span class="mut">· '+safe(fill(T.askedAt,{w:dateLabel(r.since)+' '+tzLabel(r.since)}))+'</span></span>');
 for(const x of r.after||[])if(x.kind==='noanswer')f.push('<span class="mut">'+safe(fill(T.noAnswer,{b:r.peer?nameOf(r.peer):'?'}))+' · '+safe(clockText(x.at))+'</span>');
 if(s){const w=s.how==='reply'?fill(T.settledReply,{a:nameOf(s.bot)}):s.asker&&s.how==='closed'?fill(T.askerClosed,{a:nameOf(s.bot),n:s.number}):s.how==='closed'?fill(T.settledItem,{a:nameOf(s.bot),n:s.number}):fill(T.becameItem,{a:nameOf(s.bot),n:s.number});
  f.push('<span class="okl">'+safe(w)+(s.at?' <span class="mut">· '+safe(clockText(s.at))+'</span>':'')+'</span>');
  if(s.title&&s.how!=='reply')f.push('<span class="mut">#'+s.number+' '+safe(s.title)+(s.note?' · '+safe(s.note):'')+'</span>');}
 else if(r.stale)f.push('<span class="warnl">'+safe(T.staleTip)+'</span>');
 return '<div class="xb">'+(r.body?'<div>'+bodyText('ask:'+r.request,r.body)+'</div>':'<p class="mut">'+safe(data&&r.since>data.at?T.noTextYet:T.noText)+'</p>')+
  '<div class="facts">'+f.join('')+'</div>'+
  acts([r.peer&&chatBtn(r.peer),chatBtn(r.bot),s&&s.number&&itemBtn(s.bot,s.number)])+
  '<span class="idm">'+safe(r.request)+'</span></div>';
}
const rawAsk=id=>(data?.asks||[]).find(a=>a.id===id);

// ---- Sections ----
// 0.8.8: collapsible details sections (Now, Activity). State persists across bots and reloads via ui.open.
function foldDetailSec(id,title,n,inner){
 const fk='det:sec:'+id,open=isOpen(fk,id!=='queue'&&id!=='activity');
 return '<section class="sec fixed fold-sec s-'+id+'" data-sec="det:'+safe(ui.selected)+':'+id+'" data-fold="'+fk+'">'+
  '<h3 class="fx-h"><button type="button" class="fold" data-act="fold" aria-expanded="'+open+'" data-nav>'+
  '<span class="arr" aria-hidden="true">'+CHEV+'</span><span class="st">'+title+'</span>'+(n?'<span class="cnt">'+n+'</span>':'')+
  '</button></h3>'+
  '<div class="fold-body'+(open?'':' shut')+'"'+(open?'':' inert')+'><div class="fold-inner">'+inner+'</div></div></section>';
}
function section(scope,id,def,rows,opts={}){
 const k=scope+':'+id,open=isOpen(k,def.open);
 const total=opts.count??rows.length;
 let shown=ui.shown.get(k)??def.first;
 // A row someone navigated to is shown even past the limit.
 if(opts.target){const n=rows.findIndex(r=>r.key===opts.target);if(n>=shown)shown=n+1}
 const keys=rows.map(r=>r.key),seen=ui.seen.get(k);
 if(open||!seen)ui.seen.set(k,new Set(keys));
 const fresh=!open&&seen?keys.filter(x=>!seen.has(x)).length:0;
 const left=Math.max(0,rows.length-shown);
 const head='<div class="sec-head"><button class="fold" data-act="fold" data-sec="'+k+'" aria-expanded="'+open+'" data-nav><span class="arr" aria-hidden="true">'+CHEV+'</span><span class="st">'+def.title+'</span><span class="cnt">'+total+'</span></button>'+
  (opts.sub?'<span class="sec-sub">'+opts.sub+'</span>':'')+(fresh?'<span class="new" title="'+I18.t('work.newSince')+'">+'+fresh+'</span>':'')+
  (open&&left?'<button class="more" data-act="more" data-sec="'+k+'">'+fill(T.showMore,{n:left})+'</button>':'')+'</div>';
 return '<section class="sec s-'+id+'" data-sec="'+k+'">'+head+'<div class="fold-body'+(open?'':' shut')+'"'+(open?'':' inert')+'><div class="fold-inner"><ul class="'+(opts.list||'rows')+'">'+
  rows.slice(0,shown).map(r=>r.html).join('')+'</ul></div></div></section>';
}

// ---- Work: one row per task (item), what happened in order and where it stands now ----
// Open is the default: every task not closed, plus running work no task shows. Closed tasks of the
// last 24 h fold at the bottom.
const FILTERS=['open','decisions','attention','blocked','running'];
const FILTER_AXIS={decisions:'decision',attention:'attention',blocked:'blocked',running:'running'};
const STATE_ICON={decision:['◆','dec'],attention:['✕','fail'],blocked:['■','fail'],running:['●','run'],reply:['?','warn'],open:['◐',''],waiting:['○',''],scheduled:['◷',''],putoff:['◷',''],planned:['◌',''],done:['✓','ok'],canceled:['–','']};
const TASK_STEP=12;
let lastCounts=null;
function clock(ms){
 if(!ms)return '';
 const today=tzParts(Date.now()).day===tzParts(ms).day;
 return '<time title="'+safe(dateLabel(ms)+' '+tzLabel(ms))+'">'+formatTz(ms,{...(today?{}:{month:'short',day:'numeric'}),hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+'</time>';
}
// The story line: the last three steps as short sentences, oldest first, newest last and strongest.
// When it does not fit, whole older steps drop first ("… ›" says there were more, fitChains); the
// newest step always shows. Its gist (the message subject) follows it, or has its own line when narrow.
const STEPS=3;
function storyLine(t,noGist=false){
 const steps=t.story.slice(-STEPS);
 // A saved map may predate the events (older saves have none): a quiet placeholder until the fresh
 // read, never "No confirmed events yet" for a moment.
 if(!steps.length)return data?.cached?'<span class="chain"><span class="skel-line" role="img" aria-label="'+safe(T.loadingEvents)+'"></span></span>':'<span class="chain"><span class="mut">'+T.noEvents+'</span></span>';
 const last=steps.at(-1),g=noGist&&last.kind==='wait'?'':gist(last,t.title),more=t.story.length>STEPS;
 // A subject said once is not repeated by the next step: "Ops started a worker › instructed the worker twice".
 const bare=(x,i)=>i>0&&x.actor&&![I18.t('work.worker'),'Orca'].includes(x.actor)&&['created','start','handoff','answer','wait','done','canceled'].includes(x.kind)&&steps[i-1].actor===x.actor;
 const words=(x,i)=>{const full=phrase(x,nameOf),b=bare(x,i)?phrase(x,nameOf,true):full;
  return b===full?safe(full):'<span class="p" data-full="'+safe(full)+'" data-bare="'+safe(b)+'">'+safe(b)+'</span>'};
 const chain='<span class="early"'+(more?'':' hidden')+'>… › </span>'+steps.slice(0,-1).map((x,i)=>'<span class="step old">'+words(x,i)+'<span class="sep"> › </span></span>').join('')+
  '<span class="step last ev-'+safe(last.kind)+'">'+words(last,steps.length-1)+'</span>';
 const tip=t.story.map(x=>clockText(x.at)+'  '+phrase(x,nameOf)).join('\n');
 return '<span class="chain"'+(more?' data-more="1"':'')+' title="'+safe(T.storyTip+'\n'+tip)+'">'+chain+'</span>'+(g?'<span class="gist" title="'+safe(g)+'">'+safe(g)+'</span>':'');
}
function clockText(ms){return ms?formatDateTime(ms):''}
// 0.6.1: an open task row shows what the row does not: the whole wait note, its workers with their
// states and reports, every event newest first (flat rows: their words are already on the line), and
// buttons that open the item, its PRs and its bot's chat.
const EV_ICON={created:'+',start:'▸',handoff:'→',question:'?',answer:'↩',report:'✓',wait:'○',done:'✓',canceled:'–',Completed:'✓',Failed:'✕',Stopped:'–',Abandoned:'!',Unconfirmed:'!','Handed on':'↻',Resolved:'✓'};
function expandTask(t){
 let h='';
 if(['blocked','reply','waiting','scheduled'].includes(t.state)&&(t.note||t.wakesAt))h+='<div class="facts"><span><b>'+safe(stateWord(t.state)||t.label)+'</b>'+(t.note?': '+rich(t.note):'')+'</span>'+(t.wakesAt?'<span class="mut">'+safe(I18.t('task.wake',{t:dateLabel(t.wakesAt)+' '+tzLabel(t.wakesAt)}))+'</span>':'')+'</div>';
 // The question it waits on, in its own words.
 const q=t.request?.id?rawAsk(t.request.id):null;
 if(q?.body)h+='<div><p class="xh">'+safe(fill(T.askedBy,{a:nameOf(q.a),b:nameOf(q.b)}))+' · '+safe(clockText(q.time))+'</p>'+bodyText('req:'+q.id,q.body)+'</div>';
 if(t.runs.length)h+='<div><p class="xh">'+T.workersHead+'</p>'+t.runs.slice().sort((a,b)=>(b.start||0)-(a.start||0)).map(r=>{
  const by=r.foreign&&r.owner?''+I18.t('ui.by')+' '+nameOf(r.owner)+' · ':'';
  const stWord=r.status==='Resolved'||r.status==='Handed on'&&['done','canceled'].includes(r.itemStatus)?resolvedSummary([r]):I18.status(r.status);
  const w=by+(r.wait?waitWords(r.wait):r.status==='In progress'?I18.t('ui.runningSinceT',{t:clockText(r.start)}):stWord+(r.end?' · '+clockText(r.end):'')+(r.estimated?' ('+I18.t('ui.estimated')+')':''));
  // The item's own title says nothing here: a worker is named by its report, else its own title.
  const same=r.title===t.title,name=same?(r.report||I18.t('work.worker')):r.title;
  return '<div class="wk" title="'+safe(I18.t('ui.worker2')+r.id+(r.foreign&&r.owner?' ('+I18.t('ui.by')+' '+nameOf(r.owner)+')':'')+(r.report?' · '+r.report:''))+'"><span class="wt">'+safe(name)+'</span><span class="ws '+safe(r.wait?'held':r.status.split(' ')[0])+'">'+safe(w)+'</span>'+(r.report&&!same?'<span class="wsub">'+safe(r.report)+'</span>':'')+'</div>'}).join('')+'</div>';
 h+='<div><p class="xh" title="'+safe(T.timelineTip)+'">'+T.timelineHead+'</p><ol class="tl">'+(t.events.length?t.events.slice().reverse().map(e=>{
  const one={kind:e.kind,actor:e.actor||'',to:e.to||'',outcome:e.outcome||'',n:1,text:e.text||'',worker:e.worker||''},g=gist(one,t.title);
  const tip=dateLabel(e.at)+' '+tzLabel(e.at)+(e.outcome?' · '+I18.t('ui.outcome')+' '+e.outcome:'')+(e.dispatch?' · '+I18.t('ui.worker')+' '+e.dispatch:'');
  return '<li><div class="trow flat" title="'+safe(tip)+'"><span class="chev evg" aria-hidden="true" data-g="'+safe(EV_ICON[e.kind]||'·')+'"></span><span class="tt">'+clock(e.at)+'</span><span class="tx"><span class="tp">'+safe(phrase(one,nameOf))+'</span>'+(g?'<span class="mut">: '+safe(g)+'</span>':'')+'</span></div></li>'}).join(''):(data?.cached?'<li><span class="skel-line" role="img" aria-label="'+safe(T.loadingEvents)+'"></span></li>':'<li class="mut">'+T.noEvents+'.</li>'))+'</ol></div>';
 h+=acts([itemBtn(t.bot,t.number,fill(T.openItemN,{n:t.number})),...(t.prs||[]).map(prBtn),chatBtn(t.bot)]);
 return '<div class="xb">'+h+'</div>';
}
// ---- 0.6.0 rows: title, who and state, then the story or the decision ----
// The state as a pill, coloured by state, with its word (never colour alone).
const pill=t=>'<span class="pill s-'+t.state+'">'+safe(t.label)+'</span>';
const who=(bot,target,showProj=false)=>{
 const p=data?.meta?projectOfBot(bot):null;
 const tag=isSharedBot(bot)?'<span class="sh-tag" title="'+I18.t('ui.sharedBotAcrossProjects')+'">'+safe(projectShort('shared'))+'</span>':showProj&&p&&p!=='shared'?'<span class="proj-tag">'+safe(projectShort(p))+'</span>':'';
 return '<button class="who" data-act="bot" data-bot="'+safe(bot)+'"'+(target?' data-target="'+safe(target)+'"':'')+' data-nav title="'+safe(fill(T.detailsTip,{a:nameOf(bot)}))+'">'+avatar(bot)+'<span>'+safe(nameOf(bot))+'</span></button>'+tag;
};
const SVG={ext:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
 pr:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v10M18 17V9.5A3.5 3.5 0 0 0 14.5 6H11"/></svg>',
 clock:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
 more:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'};
// What a waiting row waits on and until when, as one chip; the note itself stays in the open row.
function waitChip(t){
 const c=t.chip;if(!c)return '';
 const b=c.bot?nameOf(c.bot):'';
 const txt=[b,c.when].filter(Boolean).join(' · ');
 const whoTip=c.bot==='ME'?ownerText('waitsOn',ownerName()):fill(T.waitChipTip,{b:b||'?',w:''});
 const tip=whoTip+(c.when?fill(T.untilWord,{w:c.when}):'')+(t.note?'\n'+t.note:'');
 return '<span class="chip'+(t.long?' long':'')+'" title="'+safe(tip)+'">'+SVG.clock+'<span>'+safe(txt)+'</span></span>';
}
// The row's own action on its right edge, named for what it does.
function rowAction(t){
 if(t.prs?.length){const p=t.prs.at(-1);return '<button class="hov" data-act="url" data-url="'+safe(p.url)+'" title="'+safe(fill(T.openPrTip,{r:p.ref}))+'">'+SVG.pr+'<span class="hw">'+T.openPr+'</span></button>'}
 if(t.needsYou)return '';
 return '<button class="hov" data-act="item" data-number="'+t.number+'" title="'+safe(T.openItemTip)+'"'+(data?.cached?' disabled':'')+'>'+SVG.ext+'<span class="hw">'+fill(T.openItemN,{n:t.number})+'</span></button>';
}
// Answers picked on the board, by "bot#n": {id, bot, number, label, q (the question it answers), at (when the
// phase began), phase, why}. Phases (0.10.4): undo (5 s) -> sending -> sent (its bot has it; what it does with
// it is not known until the item changes) -> gone. failed: not sent, the options are back. unknown is a failed
// one that may have gone. opened: an older worker, the item was opened in Orca instead. The worker keeps them
// and decides (createAnswerBook); every window only shows its list (syncAnswers).
const answers=new Map(),aKey=t=>t.bot+'#'+t.number;
const ANSWER_UNDO=5000,ANSWER_LATE=180000;
const pastLate=p=>p.phase==='sent'&&Date.now()-p.at>=ANSWER_LATE;
const againOn=new Set(); // late answers the owner chose to answer again
const heldPick=p=>!!p&&['undo','sending','sent'].includes(p.phase)&&!(pastLate(p)&&againOn.has(p.id));
// For deriveState: "bot#n" -> sending | sent | late | failed, so every view says the same.
function answering(){
 const o={};
 for(const p of answers.values()){const v=p.phase==='undo'||p.phase==='sending'?'sending':p.phase==='sent'?(pastLate(p)?'late':'sent'):p.phase==='failed'?'failed':null;if(v)o[p.bot+'#'+p.number]=v}
 return o;
}
// A choice goes to the item's bot as a plugin message after five seconds.
// Only the item's status ends it. An older worker (no 'send') opens the
// original item with the option copied instead. ansFoot shows delivery.
const ANSWER_WHY=()=>({not_open:I18.t('ui.theItemNoLongerWaitsForYou'),no_option:I18.t('ui.thatOptionIsNoLongerOffered'),send_failed:I18.t('ui.orcaRefusedTheHandoff'),
 unsupported:I18.t('ui.directSubmitUnavailableForThisQuestion'),
 unknown:I18.t('ui.itIsNotClearWhetherItWent'),closed:I18.t('ui.botControlStoppedBeforeItWent'),
 unread:I18.t('ui.orcaHasNotAnsweredForThisBot')});
// 0:42, 3:05, 1 h 5 min: since the phase began. Counted in place every second (tickAnswers).
const elapsed=ms=>{const x=Math.max(0,Math.floor(ms/1000));return x<3600?Math.floor(x/60)+':'+String(x%60).padStart(2,'0'):I18.t('ui.hHMMin',{h:Math.floor(x/3600),m:Math.floor(x%3600/60)})};
const undoLeft=p=>Math.max(1,Math.ceil((p.at+ANSWER_UNDO-Date.now())/1000));
function ansFoot(t,p,openIt){
 const a=nameOf(t.bot),late=pastLate(p),tok=t.chat?.closed?null:t.token;
 const line=(cls,txt,rest='',time=false,tip='')=>'<span class="answered '+cls+'"'+(tip?' title="'+safe(tip)+'"':'')+'><span class="an-t">'+txt+'</span>'+(rest?'<span class="an-w">'+rest+'</span>':'')+(time?'<span class="an-e" data-ans="'+safe(aKey(t))+'">'+elapsed(Date.now()-p.at)+'</span>':'')+'</span>';
 const chat=tok?'<button class="lnk" data-act="chat" data-token="'+safe(tok)+'" data-who="'+safe(t.bot)+'" title="'+safe(fill(T.openChatOf,{a}))+'">'+(tok===data.home?.[t.bot]?I18.t('ui.openHomeChat2'):T.ansOpenChat)+' ↗</button>':openIt;
 if(p.phase==='undo')return line('',safe(fill(T.ansUndo,{a,s:'\u0001'})).replace('\u0001','<span data-ans-left="'+safe(aKey(t))+'">'+undoLeft(p)+'</span>'))+'<button class="lnk" data-act="undo">'+T.undo+'</button>';
 if(p.phase==='sending')return line('',safe(fill(T.ansSending,{a})));
 if(p.phase==='sent'){const tip=fill(T.ansSentTip,{o:p.label,a,w:clockText(p.at),n:t.number});
  return late?line('late',safe(fill(T.ansLate,{a})),'',true,tip)+chat+(againOn.has(p.id)?'':'<button class="lnk" data-act="again" title="'+safe(fill(T.ansAgainTip,{a,n:t.number}))+'">'+T.ansAgain+'</button>'):line('sent',safe(fill(T.ansSent,{a,n:t.number})),'',true,tip)+openIt}
 if(p.phase==='failed')return '<span class="answered fail">'+safe(fill(T.sendFailedWhy,{r:p.why||ANSWER_WHY().send_failed}))+'</span>'+(p.unknown?chat:openIt);
 if(p.copied===false)return '<span class="answered fail">'+safe(I18.t('work.draftOpenedNoCopyFoot'))+'</span>'+(p.id?'<button class="lnk" data-act="undo">'+safe(I18.t('work.staleDismiss'))+'</button>':'')+openIt;
 return '<span class="answered open"><span class="ok" aria-hidden="true">✓</span><span>'+safe(I18.t('work.draftOpenedOther'))+'</span></span>'+(p.id?'<button class="lnk" data-act="undo">'+safe(I18.t('work.staleDismiss'))+'</button>':'')+openIt;
}
const askEventId=t=>normalizeEventId(t?.eventId);
function choiceTask(q){
 const t=taskByKey(q.dataset.task);
 return t?.needsYou&&!t.outside&&!data.cached&&data.bots.includes(t.bot)&&
  aKey(t)===q.dataset.owner&&askSig(t)===q.dataset.q&&askEventId(t)===(q.dataset.event||'')&&ask(t).text===JSON.parse(q.dataset.prompt)?t:null;
}
function offered(t,b){
 if(!t)return null;
 const a=ask(t),qi=b.dataset.qIndex!==undefined?Number(b.dataset.qIndex):0;
 const g=a.groups[qi];
 return g&&g.options.find(o=>o.label===JSON.parse(b.dataset.choice));
}
// Unsubmitted drafts for multi-question bundles, multi-select questions, and Other (custom) replies.
// Keyed by stable task key (t:uid); validated against live (bot, number, q, eventId) on every derive().
const questionDrafts=new Map(),staleDrafts=new Map(),composingInputs=new WeakSet();
function draftFor(t,create=false){
 let d=questionDrafts.get(t.key);
 const q=askSig(t),ev=askEventId(t);
 if(d&&(d.bot!==t.bot||d.number!==t.number||d.q!==q||d.eventId!==ev))d=null;
 if(!d&&create){
  const a=ask(t);
  d={task:t.key,bot:t.bot,number:t.number,q,eventId:ev,title:t.title,groups:a.groups,byQ:{},active:false};
  questionDrafts.set(t.key,d);
 }
 return d||null;
}
function draftSummary(t,d){
 const a=ask(t);
 return formatDecisionAnswer(a.groups,d?.byQ||{});
}
function draftRawText(d){
 const fmt=formatDecisionAnswer(d.groups||[],d.byQ||{});
 if(fmt.valid)return fmt.text;
 return Object.values(d.byQ||{}).map(e=>String(e?.other||'').trim()).filter(Boolean).join('\n');
}
function draftHasAny(d){
 if(!d)return false;
 for(const e of Object.values(d.byQ||{})){
  if((e.picks&&e.picks.length)||(typeof e.other==='string'&&e.other.length>0))return true;
 }
 return false;
}
function reconcileDrafts(){
 if(!st||!data||data.cached)return;
 for(const [k,d] of [...questionDrafts]){
  for(const ta of document.querySelectorAll('.dq[data-task="'+CSS.escape(k)+'"] .opt-other-in')){
   if(ta.closest('.dq')?.dataset.owner!==d.bot+'#'+d.number)continue;
   const qi=Number(ta.dataset.qIndex||0),cur=d.byQ[qi]||(d.byQ[qi]={picks:[],other:'',useOther:false});
   if(ta.value&&ta.value!==cur.other){cur.other=ta.value;if(!d.groups?.[qi]?.multi)cur.useOther=true}
  }
  const matches=st.tasks.filter(x=>x.key===k);
  const t=matches.length===1?matches[0]:null;
  const liveOk=!!(t&&t.needsYou&&!t.outside&&!t.unsure&&t.bot===d.bot&&t.number===d.number&&askSig(t)===d.q&&askEventId(t)===d.eventId);
  if(liveOk){d.groups=ask(t).groups;continue}
  // Transient unsure snapshot on same owner/question: keep draft untouched until resolved, block actions via choiceTask/unsure.
  if(t&&t.unsure&&t.needsYou&&t.bot===d.bot&&t.number===d.number&&askSig(t)===d.q&&askEventId(t)===d.eventId)continue;
  const saved=draftRawText(d).trim();
  questionDrafts.delete(k);
  if(!saved)continue;
  const reason=!t||!t.needsYou?'closed':(t.bot!==d.bot||t.number!==d.number)?'reassigned':'changed';
  const sid=k+'|'+d.eventId+'|'+d.q;
  staleDrafts.set(sid,{id:sid,task:k,bot:d.bot,number:d.number,title:d.title,reason,text:saved,at:Date.now()});
  if(staleDrafts.size>20)staleDrafts.delete(staleDrafts.keys().next().value);
 }
}
function staleBannerHtml(s){
 const msgKey=s.reason==='reassigned'?'work.staleReassigned':s.reason==='closed'?'work.staleClosed':'work.staleTitle';
 return '<div class="dq-stale" data-stale-id="'+safe(s.id)+'" role="status">'+
  '<p class="dq-stale-title">'+safe(I18.t(msgKey))+(s.title?' <span class="mut">#'+s.number+' · '+safe(s.title)+'</span>':'')+'</p>'+
  '<pre class="dq-stale-text">'+safe(s.text)+'</pre>'+
  '<div class="dq-acts"><button type="button" class="btn dq-btn" data-act="stale-copy" data-stale-id="'+safe(s.id)+'">'+safe(I18.t('work.staleCopy'))+'</button>'+
  '<button type="button" class="lnk" data-act="stale-dismiss" data-stale-id="'+safe(s.id)+'">'+safe(I18.t('work.staleDismiss'))+'</button></div></div>';
}
function staleForTask(taskKey){
 return [...staleDrafts.values()].filter(s=>s.task===taskKey).map(staleBannerHtml).join('');
}
function orphanStaleHtml(visibleTasks,botFilter=null){
 const shown=new Set(visibleTasks);
 const list=[...staleDrafts.values()].filter(s=>!shown.has(s.task)&&(!botFilter||s.bot===botFilter));
 return list.length?'<div class="dq-stale-wrap">'+list.map(staleBannerHtml).join('')+'</div>':'';
}
const choiceView=()=>JSON.stringify([ui.project,ui.tab,ui.selected,ui.workFilter,ui.scopeAllDecisions]);
function decisionBlock(t){
 const a=ask(t),pick=answers.get(aKey(t)),staleHtml=staleForTask(t.key);
 // A personal reply belongs in the original item. Opening it never submits a choice.
 const write=!orca.web&&!pick&&!data?.cached;
 const openIt='<button class="lnk" data-act="item" data-bot="'+safe(t.bot)+'" data-number="'+t.number+'" title="'+safe(write?I18.t('work.writeInOrcaTip'):T.openItemTip)+'"'+(data?.cached?' disabled':'')+'>'+safe(write?I18.t('work.writeInOrca'):T.openItem)+' ↗</button>';
 if(a.outside)return '<div class="dq" data-task="'+safe(t.key)+'">'+staleHtml+'<p class="q2">'+safe(T.askOutside)+'</p>'+openIt+putOff.bar(t)+waitLine(t)+'</div>';
 if(a.empty)return '<div class="dq" data-task="'+safe(t.key)+'">'+staleHtml+'<div class="evl">'+storyLine(t)+'</div><div class="dq-foot">'+openIt+putOff.bar(t)+'</div>'+waitLine(t)+'</div>';
 const ck='ctx:'+t.key,full=isOpen(ck,false),who=nameOf(t.bot);
 const held=heldPick(pick),late=held&&pastLate(pick);
 const draft=draftFor(t),fmt=draftSummary(t,draft);
 const showOther=!orca.web&&prefsNow.otherReply!=='off';
 const isManual=a.bundle||a.multi||(!a.options.length&&showOther);
 const showDraft=!orca.web&&!held&&(isManual||!!draft?.active||draftHasAny(draft));
 const disabledAll=data?.cached||held||!answersReady;
 let h='<div class="dq" data-view="'+safe(choiceView())+'" data-owner="'+safe(aKey(t))+'" data-prompt="'+safe(JSON.stringify(a.text))+'" data-task="'+safe(t.key)+'" data-q="'+safe(askSig(t))+'" data-event="'+safe(askEventId(t))+'" data-multi="'+String(a.multi)+'" data-bundle="'+String(a.bundle)+'" data-phase="'+safe(pick?.phase||'')+'" data-answer="'+safe(pick?.id||'')+'" data-copied="'+safe(pick?.phase==='opened'?String(pick?.copied!==false):'')+'">';
 if(staleHtml)h+=staleHtml;
 if(a.bundle){
  if(a.context)h+='<p class="ctx'+(full?' full':'')+'" data-act="ctx" title="'+safe(full?T.contextLess:T.contextMore)+'">'+rich(a.context)+'</p>';
  if(t.partiallyAnswered)h+='<p class="dq-partial">'+safe(I18.t('work.partialHint'))+'</p>';
  h+='<div class="dq-bundle">';
 }
 for(const g of a.groups){
  const entry=draft?.byQ?.[g.index]||{picks:[],other:'',useOther:false};
  const pickedSet=new Set(entry.picks||[]);
  h+='<div class="dq-q" data-q-index="'+g.index+'" data-q-multi="'+String(g.multi)+'">';
  if(a.bundle){
   h+='<div class="dq-q-head"><span class="dq-q-num">'+(g.index+1)+'.</span><p class="q2">'+rich(g.prompt||T.askNone)+'</p>'+(g.multi?'<span class="dq-badge">'+safe(I18.t('work.multiHint'))+'</span>':'')+'</div>';
  }else{
   h+='<div class="dq-q-head"><p class="q2">'+rich(g.prompt||a.text||T.askNone)+'</p>'+(g.multi?'<span class="dq-badge">'+safe(I18.t('work.multiHint'))+'</span>':'')+'</div>';
   if(a.context)h+='<p class="ctx'+(full?' full':'')+'" data-act="ctx" title="'+safe(full?T.contextLess:T.contextMore)+'">'+rich(a.context)+'</p>';
  }
  if(g.options.length){
   h+='<div class="opts'+(g.multi?' is-multi':'')+'" role="'+(g.multi?'group':a.bundle?'radiogroup':'group')+'" aria-label="'+safe(g.prompt||a.text)+'">'+g.options.map((o,i)=>{
    if(!a.bundle&&!g.multi){
     const on=(held||pick?.phase==='opened')&&pick.label===o.label;
     const tip=data?.answer==='send'?fill(T.pickSendTip,{o:o.label,a:who}):fill(T.pickTip,{o:o.label});
     return '<button class="opt'+(o.recommended?' rec':'')+(on?' on':'')+(on&&held?late?' late':' going':'')+'" data-act="pick" data-q-index="'+g.index+'" data-choice="'+safe(JSON.stringify(o.label))+'" data-i="'+i+'" data-label="'+safe(o.label)+'" aria-pressed="'+!!on+'" title="'+safe(held?T.ansHeldTip:tip)+'"'+(disabledAll?' disabled':'')+'>'+
      '<span class="nb" aria-hidden="true">'+(on&&held?late?'!':'<i class="spin"></i>':i+1)+'</span><span class="ol">'+safe(o.label)+'</span>'+(o.recommended?'<span class="rt">'+T.recommended+'</span>':'')+'</button>';
    }
    const on=pickedSet.has(o.label);
    const act=g.multi?'toggle-opt':'pick-bundle';
    const role=g.multi?'checkbox':'radio';
    return '<button type="button" class="opt '+(g.multi?'opt-multi':'opt-bundle')+(o.recommended?' rec':'')+(on?' on':'')+'" role="'+role+'" aria-checked="'+String(on)+'" data-act="'+act+'" data-q-index="'+g.index+'" data-choice="'+safe(JSON.stringify(o.label))+'" data-i="'+i+'" data-label="'+safe(o.label)+'"'+(disabledAll?' disabled':'')+'>'+
     '<span class="nb" aria-hidden="true">'+(on?'✓':i+1)+'</span><span class="ol">'+safe(o.label)+'</span>'+(o.recommended?'<span class="rt">'+T.recommended+'</span>':'')+'</button>';
   }).join('')+'</div>';
  }
  if(showOther){
   const otherOn=!!(entry.other&&entry.other.trim());
   h+='<label class="opt-other'+(otherOn?' on':'')+'" data-q-index="'+g.index+'">'+
    '<span class="opt-other-lbl">'+safe(I18.t('work.otherLabel'))+'</span>'+
    '<textarea class="opt-other-in" rows="1" data-act="other-input" data-q-index="'+g.index+'" placeholder="'+safe(I18.t('work.otherPlaceholder'))+'" aria-label="'+safe(I18.t('work.otherLabel')+(g.prompt?' · '+g.prompt:''))+'"'+(disabledAll?' disabled':'')+'>'+safe(entry.other||'')+'</textarea>'+
    '</label>';
  }
  h+='</div>';
 }
 if(a.bundle)h+='</div>';
 if(!orca.web&&!held&&(showOther||isManual)){
  const progress=a.bundle?'<span class="dq-progress">'+safe(I18.t('work.bundleProgress',{n:fmt.answered,m:fmt.total}))+'</span> · ':'';
  const canAct=fmt.valid&&!data?.cached&&!t.unsure;
  h+='<div class="dq-draft"'+(showDraft?'':' hidden')+'>'+
   '<p class="dq-note">'+progress+safe(I18.t('work.directUnsupported'))+'</p>'+
   '<span class="dq-preview-lbl"'+(fmt.valid?'':' hidden')+'>'+safe(I18.t('work.draftPreview'))+'</span>'+
   '<pre class="dq-preview"'+(fmt.valid?'':' hidden')+'>'+safe(fmt.text)+'</pre>'+
   '<p class="dq-blank"'+(fmt.valid?' hidden':'')+'>'+safe(I18.t('work.draftBlank'))+'</p>'+
   '<div class="dq-acts">'+
   '<button type="button" class="btn dq-btn" data-act="draft-copy"'+(canAct?'':' disabled')+'>'+safe(I18.t('work.draftCopy'))+'</button>'+
   '<button type="button" class="btn dq-btn primary" data-act="draft-open"'+(canAct?'':' disabled')+'>'+safe(I18.t('work.draftOpen'))+' ↗</button>'+
   '<button type="button" class="lnk" data-act="draft-cancel">'+safe(I18.t('work.draftCancel'))+'</button>'+
   '</div></div>';
 }
 h+='<div '+(orca.web?'data-web-answer="'+safe(I18.t('web.answer'))+'" ':'')+'class="dq-foot'+(pick?' has-ans p-'+pick.phase:'')+'">'+(pick?ansFoot(t,pick,openIt):openIt+putOff.bar(t))+'</div>';
 return h+waitLine(t)+'</div>';
}
// In a section the state it is named for goes without saying: only a state that differs keeps its tag
// (Failed inside Needs you, Awaiting reply inside Waiting, Canceled inside Closed).
const SEC_STATE={needs:'decision',running:'running',waiting:'waiting',scheduled:'scheduled',closed:'done'};
const samePill=(t,sec)=>sec&&SEC_STATE[sec]===t.state&&t.label===STATE_LABEL_OF(t.state);
const STATE_LABEL_OF=s=>window.BotState.STATE_LABEL[s];
function taskRow(t,sec,showProj=false){
 const k='work:'+t.key,open=isOpen(k,false),[ic,c]=STATE_ICON[t.state]||['',''];
 const icHtml=t.state==='running'?'<i class="dot'+(t.wait?' held':'')+'"></i>':ic;
 const target=t.needsYou?'d:'+t.bot+'#'+t.number:t.state==='attention'&&t.check[0]?.id?'w:'+t.check[0].id:t.item;
 const ww=workerWords(t.running,t.held,true),workers=(t.running>1?'<span class="chip"'+(t.held?' title="'+safe(ww.say)+'"':'')+'>'+safe(ww.text)+'</span>':'')+
  (t.shared?'<span class="chip shared" title="'+safe(fill(T.sharedTip,{n:t.shared,m:t.shared+1}))+'">'+safe(t.shared===1?T.sharedWorkerOne:fill(T.sharedWorker,{n:t.shared}))+'</span>':'');
 const resNote=t.resolved?.length&&!t.axes.includes('attention')?resolvedSummary(t.resolved):'';
 const resTip=resNote?[resNote,...t.resolved.map(r=>r.report?'· '+r.report:'')].filter(Boolean).join('\n'):'';
 const resolvedChip=resNote?'<span class="chip resolved" title="'+safe(resTip)+'">'+safe(resNote)+'</span>':'';
 // 0.10.4: where an answer stands shows in the decision's own last line, so nothing is added here.
 const state=t.answer||samePill(t,sec)?'':pill(t);
 const meta='<div class="meta">'+who(t.bot,target,showProj)+state+workers+resolvedChip+(t.chip?waitChip(t):'')+'</div>';
 // A waiting row's chip says what it waits on: the story does not repeat the note in quotes.
 const body=t.needsYou?decisionBlock(t):'<div class="evl">'+storyLine(t,!!t.chip)+'</div>';
 return '<li class="task k-'+t.state+(open?' open':'')+'" data-key="'+safe(t.key)+'" data-bot="'+safe(t.bot)+'" data-number="'+t.number+'">'+
  '<button class="main" data-act="texpand" data-nav aria-expanded="'+open+'" aria-label="'+safe(t.title+', '+t.label)+'">'+
  '<span class="ic '+c+'" aria-hidden="true">'+icHtml+'</span><span class="ttl">'+safe(t.title)+'</span>'+
  '<span class="tm has-chev">'+(t.lastAt?lasted(t.lastAt):'')+'<span class="chev" aria-hidden="true">'+CHEV+'</span></span></button>'+meta+body+rowAction(t)+
  (open?'<div class="xbody">'+fxWrap(k,expandTask(t))+'</div>':'')+'</li>';
}
function askRow(r,settled=false){
 const k='ask:'+r.request,open=isOpen(k,false);
 const meta='<div class="meta">'+who(r.bot,r.key)+'<span aria-hidden="true">→</span>'+(r.peer?who(r.peer,null):'<span>?</span>')+
  (settled?'<span class="tag set" title="'+safe(fill(T.settledTip,{w:r.settled.how==='reply'?fill(T.settledReply,{a:nameOf(r.settled.bot)}):'#'+r.settled.number+' '+(r.settled.title||'')}))+'">'+T.settledTitle+'</span>':
   r.stale?'<span class="tag" title="'+safe(T.staleTip)+'">'+T.stale+'</span>':'')+'</div>';
 const line=r.body?'<div class="evl"><span class="pv">'+safe(r.body.split('\n').find(l=>l.trim())||'')+'</span></div>':'';
 return '<li class="task k-reply ask'+(settled?' settled':'')+(open?' open':'')+'" data-key="'+safe(r.key)+'" data-bot="'+safe(r.bot)+'">'+
  '<button class="main" data-act="fx" data-fx="'+safe(k)+'" data-nav aria-expanded="'+open+'" aria-label="'+safe((r.title||I18.t('event.question'))+', '+(settled?T.settledTitle:I18.t('ui.noReply')))+'">'+
  '<span class="ic '+(settled?'ok':'warn')+'" aria-hidden="true">'+(settled?'✓':'?')+'</span><span class="ttl">'+safe(r.title||I18.t('event.question'))+'</span>'+
  '<span class="tm has-chev'+(r.long&&!settled?' long':'')+'">'+(settled?ago(r.settled.at||r.since):lasted(r.since))+'<span class="chev" aria-hidden="true">'+CHEV+'</span></span></button>'+meta+(open?'':line)+
  (open?'<div class="xbody">'+fxWrap(k,askBody(r))+'</div>':'')+'</li>';
}
// Work that runs with no task: a worker no item links (or a bot's worker on an unlisted task).
function runRow(r){
 const title=r.kind==='agent'?r.title:fill(T.workerTitle,{i:r.id});
 const line=r.wait?waitWords(r.wait):r.kind==='agent'?T.agentDetail:r.bot?fill(T.workerLine,{a:r.bot?nameOf(r.bot):''}):T.workerLineNone;
 return '<li class="task k-running loose" data-key="'+safe(r.key)+'" data-bot="'+safe(r.bot||'')+'">'+
  '<button class="main" data-act="'+(r.bot?'bot':'none')+'" data-target="run:'+safe(r.bot||'')+'" data-nav aria-label="'+safe(title+', '+(r.wait?waitWords(r.wait):I18.t('work.sections.running')))+'">'+
  '<span class="ic run" aria-hidden="true"><i class="dot'+(r.wait?' held':'')+'"></i></span><span class="ttl">'+safe(title)+'</span>'+
  '<span class="tm">'+(r.at?lasted(r.at):'')+'</span></button>'+
  '<div class="meta">'+(r.bot?who(r.bot,'run:'+r.bot):'<span>'+T.noBot+'</span>')+'</div>'+
  '<div class="evl"><span class="chain"><span class="mut">'+safe(line)+'</span></span></div>'+
  (r.bot?'<button class="hov" data-act="bot" data-bot="'+safe(r.bot)+'" data-target="run:'+safe(r.bot)+'">'+SVG.more+'<span class="hw">'+T.details+'</span></button>':'')+'</li>';
}
function workList(s,f){
 const open=s.tasks.filter(t=>!CLOSED.includes(t.status));
 const rows=f==='open'?open.filter(t=>!t.putOff).concat(s.runningRows):f==='running'?s.tasks.filter(t=>t.axes.includes('running')).concat(s.runningRows):s.tasks.filter(t=>t.axes.includes(FILTER_AXIS[f]));
 return rows.map((r,i)=>({r,i})).sort((a,b)=>a.r.rank-b.r.rank||a.i-b.i).map(x=>x.r);
}
const rowHtml=(r,sec,showProj=false)=>r.kind?runRow(r):taskRow(r,sec,showProj);
// Drop whole older steps until the chain fits its line; the newest step is never dropped. When a
// step drops, the first word of the next one is said again (its subject was left out).
function fitChains(){
 for(const c of nowEl.querySelectorAll('.chain')){
  if(!c.clientWidth)continue;
  const old=[...c.querySelectorAll('.step.old')],early=c.querySelector('.early');if(!early)continue;
  for(let h=0;h<=old.length;h++){
   old.forEach((x,i)=>x.hidden=i<h);
   early.hidden=!h&&!c.dataset.more;
   c.querySelectorAll('[data-full]').forEach(x=>x.textContent=x.dataset.bare);
   const first=old.find(x=>!x.hidden)||c.querySelector('.step.last');
   const sub=first?.querySelector(':scope>[data-full]');if(sub&&!early.hidden)sub.textContent=sub.dataset.full;
   if(c.scrollWidth<=c.clientWidth+1)break;
  }
 }
}
// Sections of the Work tab (0.6.0): Needs you, Running, Waiting, Scheduled, and open work nothing is
// doing (folded). Every filter uses the same sections; empty ones are left out.
const GSEC={needs:{open:true,first:50,step:10},running:{open:true,first:8,step:8},waiting:{open:true,first:6,step:10},
 scheduled:{open:true,first:5,step:10},idle:{open:false,first:8,step:10}};
// What a section starts with, from its key (scope:id; a Work group is now:g:<filter>:<group>).
const secDef=k=>{const p=k.split(':'),id=p[p.length-1];return p[0]!=='now'?DSEC()[id]:p[1]==='g'?GSEC[id]:SEC()[id]};
// Rows that changed since the last draw of the same list fade a highlight; new ones slide in.
let lastSigs=null,lastList='';
const sigOf=r=>[r.state,r.label,r.lastAt||'',r.running||'',r.note||'',(r.options||[]).length].join('|');
// 0.8.0: the Running cell says what runs, by kind ("1 worker · 3 chats"), not how many items it
// touches; it still filters to those items, and its tip gives that count.
function runParts(s){
 const r=s.runningNow||{workers:0,chats:0},w=workerWords(r.workers,r.held,true);
 const n=r.workers-(r.held||0),chat=I18.count('chatLow',r.chats);
 return [r.workers&&{n,key:'workerLow',plus:w.plus,text:w.text,say:w.say},r.chats&&{n:r.chats,key:'chatLow',plus:'',text:chat,say:chat}].filter(Boolean);
}
const runWords=(s,as='text')=>runParts(s).map(p=>p[as]).join(' · ');
const inSentence=text=>I18.lang==='en'?text.toLowerCase():text;
// Style the number independently while letting the catalog choose its position.
function metric(n,label,bump){
 const value='<span class="n'+(bump?' bump':'')+'">'+(n===null?'–':I18.number(n))+'</span>';
 return I18.t('work.metric',{n:value,l:'<span class="l">'+safe(label)+'</span>'});
}
function runCell(s,f,n,bump){
 const parts=runParts(s),w=runWords(s,'say')||I18.t('work.metric',{n:I18.number(n),l:T.filters.running});
 const tip=n===1?fill(T.runTipOne,{w}):fill(T.runTip,{w,n});
 const inner=parts.length?parts.map(({n:c,key,plus})=>
  metric(c,I18.t('work.tally.'+key,{},c),bump)+(plus?' <span class="plus">'+safe(plus)+'</span>':'')
 ).join(' <span class="l sep" aria-hidden="true">·</span> '):metric(n,T.filters.running,bump);
 return '<button class="sum k-running" data-act="filter" data-filter="running" aria-pressed="'+(f==='running')+'" title="'+safe(tip)+'" aria-label="'+safe(w+', '+tip)+'" data-items="'+n+'" data-nav>'+inner+'</button>';
}
holdPresses(nowEl);
function drawNow(){
 const retry=()=>{keep(()=>drawNow());syncBreath()};
 if(held(nowEl,retry))return;
 const s=projectScope(st,ui.project);
 const allDec=!!(ui.scopeAllDecisions&&ui.workFilter==='decisions'&&data?.meta&&(st?.totalDecisions||0)>0);
 nowDrawnKey=ui.project+':'+(allDec?'all':'one')+':'+(ui.workFilter||'open');
 const src=allDec?st:s;
 const c=s.taskCounts;let f=ui.workFilter||'open';if(!FILTERS.some(k=>k===f))f=ui.workFilter='open';
 if(f!=='open'&&!(allDec?st.taskCounts[f]:c[f])){f=ui.workFilter='open';ui.scopeAllDecisions=false}
 const cells=FILTERS.map(k=>{const n=allDec&&k==='decisions'?st.taskCounts.decisions:c[k],l=I18.t('work.filters.'+k,{},n),bump=lastCounts&&lastCounts[k]!==n&&!still(),zero=!n&&k!=='open';
  const tip=k==='open'?fill(T.filterTip.open,{n:I18.number(n)}):zero?fill(T.filterTip.zero,{l:inSentence(l)}):fill(T.filterTip.some,{n:I18.number(n),l:inSentence(l)});
  if(k==='running'&&n)return runCell(s,f,n,bump);
  return '<button class="sum k-'+k+(zero?' zero':'')+'" data-act="filter" data-filter="'+k+'" aria-pressed="'+(f===k)+'" title="'+safe(tip)+'"'+(zero?' disabled':'')+' data-nav>'+metric(n,l,bump)+'</button>'}).join('');
 lastCounts={...c};
 const list=workList(src,f);
 let html='<div class="summary" role="toolbar" aria-label="'+I18.t('ui.filterTasks')+'">'+cells+'</div>';
 const others=otherProjects().filter(p=>p.waiting>0),other=others[0]?.id,otherDec=others.reduce((n,p)=>n+p.waiting,0);
 const projName=pageTitle(ui.project),otherName=other?pageTitle(other):'';
 if(allDec){
  html+='<div class="scope-bar" role="status"><span>'+I18.t('scope.all',{n:st.totalDecisions})+'</span><button type="button" data-act="scope-project">'+safe(I18.t('scope.filter',{a:projName}))+'</button></div>';
 }else if(data?.meta&&otherDec>0){
  html+='<div class="scope-bar" role="status"><span>'+safe(I18.t('scope.other',{n:otherDec,a:others.length>1?I18.t('scope.projects',{n:others.length}):otherName}))+'</span><span><button type="button" data-act="scope-all-dec">'+I18.t('ui.showAllDecisions')+'</button> · <button type="button" data-act="switch-project" data-project="'+safe(other)+'">'+safe(I18.t('scope.switch',{a:otherName}))+'</button></span></div>';
 }
 if(!list.length)html+='<ul class="tasks" aria-label="'+I18.t('ui.tasks')+'"><li class="empty-now">'+(f==='open'?(unreadIn(scopedBotSet())?T.notAllRead:T.nothingOpen)+' <button data-act="tab-map">'+T.seeBots+'</button>':T.nothingHere+' <button data-act="filter" data-filter="open">'+T.showOpen+'</button>')+'</li></ul>';
 const orphanNow=orphanStaleHtml(list.filter(r=>r.needsYou).map(r=>r.key));
 if(orphanNow)html+=orphanNow;
 for(const g of groups(list)){
  const def={...GSEC[g.id],title:T.sections[g.id]};
  const k='now:g:'+f+':'+g.id;
  if(ui.workTarget){const n=g.rows.findIndex(t=>t.key===ui.workTarget);if(n>=0&&n>=(ui.shown.get(k)??def.first))ui.shown.set(k,n+1)}
  const sub=g.id==='running'?runWords(s):g.id==='needs'?safe(longestWait(g.rows)):'';
  html+='<div class="grp g-'+g.id+'">'+section('now','g:'+f+':'+g.id,def,g.rows.map(r=>({key:r.key,html:rowHtml(r,g.id,allDec)})),{list:'tasks',...(sub?{sub}:{})})+'</div>';
 }
 if(f==='open'||f==='decisions'){
  const later=src.tasks.filter(t=>t.putOff).sort((a,b)=>a.putOff-b.putOff);
  if(later.length)html+=section('now','putoff',{...SEC().putoff},later.map(t=>({key:t.key,html:putOff.row(t,allDec)})),{list:'tasks later'});
 }
 if(f==='open'){
  const closed=s.tasks.filter(t=>CLOSED.includes(t.status)).sort((a,b)=>(b.lastAt||0)-(a.lastAt||0));
  if(closed.length)html+=section('now','closed',{...SEC().closed,title:T.sections.closed},closed.map(t=>({key:t.key,html:taskRow(t,'closed')})),{list:'ctasks'});
 }
 // 0.6.1: each question opens to its words, who asked whom, what happened after and the two chats.
 // Questions settled elsewhere leave the count and follow, muted, for 24 h.
 const rows=s.loose.requests.map(r=>({key:r.key,html:askRow(r)})).concat((s.settledAsks||[]).map(r=>({key:r.key,html:askRow(r,true)})));
 if(rows.length)html+=section('now','loose',{...SEC().loose,title:T.sections.loose},rows,{list:'tasks asks',count:s.loose.requests.length,
  sub:s.settledAsks?.length?s.settledAsks.length+' settled elsewhere':''});
 choiceLayout.draw(nowEl,html,retry);
 dayView.sync();fitChains();clampContexts();clampBodies();
 // Highlight what changed since the last draw of this same list (not on a filter switch or first draw).
 const sigs=new Map(list.map(r=>[r.key,sigOf(r)]));
 if(lastSigs&&lastList===f&&!still()&&!paneHidden()){
  for(const li of nowEl.querySelectorAll('.tasks>li.task[data-key]')){
   const k=li.dataset.key,was=lastSigs.get(k);
   const cls=was==null?'enter':was!==sigs.get(k)?'changed':'';
   if(cls){li.classList.add(cls);setTimeout(()=>li.classList.remove(cls),cls==='enter'?260:1400)}
  }
 }
 lastSigs=sigs;lastList=f;
 drawSelf();
}
// Context paragraphs longer than two lines get a "Show all" hint; short ones are plain text.
function clampContexts(){
 for(const p of document.querySelectorAll('.ctx')){
  // A hidden tab has no size: measure it when it shows (tabTo), not now.
  if(!p.clientHeight&&!p.classList.contains('full'))continue;
  const cut=!p.classList.contains('full')&&p.scrollHeight>p.clientHeight+1;
  p.classList.toggle('clamped',cut);
  if(!cut&&!p.classList.contains('full')){p.removeAttribute('data-act');p.style.cursor='auto';p.removeAttribute('title')}
  else{p.dataset.act='ctx';p.style.cursor='';p.setAttribute('role','button');p.tabIndex=0;p.setAttribute('aria-expanded',String(p.classList.contains('full')))}
 }
}
// The header's indicator: bots working in their own chat on no listed task (scoped to selected project + Shared).
function drawSelf(){
 const b=$('#selfrun'),list=projectScope(st,ui.project)?.selfRunning||[];
 b.hidden=!list.length;if(!list.length)return;
 const names=list.map(nameOf);
 b.innerHTML='<i class="dot" aria-hidden="true"></i><span>'+safe(list.length===1?fill(T.selfOne,{a:names[0]}):fill(T.selfMany,{n:list.length}))+'</span>';
 b.title=fill(T.selfTip,{l:names.join(', ')});b.dataset.bot=list[0];
}
$('#selfrun').onclick=()=>{const b=$('#selfrun').dataset.bot;if(b)openDetail(b,'run:'+b,'|selfrun')};
// ---- Toast: what a press did, and where ----
let toastTimer=0;
function toast(msg){
 const el=$('#toast');el.textContent=msg;el.hidden=false;
 if(!still()){el.style.animation='none';void el.offsetWidth;el.style.animation=''}
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.hidden=true},4500);
}
// ---- Opening in Orca and answering ----
function taskByKey(k){
 const matches=st?.tasks?.filter(t=>t.key===k);
 return matches?.length===1?matches[0]:null;
}
async function openItem(bot,number,copy='',task,q='',eventId=''){
 const ev=normalizeEventId(eventId),hasEv=copy!==''||ev!=='';
 try{const r=await orca.plugin.request('openItem',{bot,number,copy,...(task?{task}:{}),...(copy&&q?{q}:{}),...(hasEv?{eventId:ev}:{})},{timeoutMs:15000});return r||{ok:false}}catch{return {ok:false}}
}
async function copyAnswerText(input){
 try{
  const r=await orca.plugin.request('copyAnswer',input,{timeoutMs:15000});
  if(r&&r.ok&&r.copied===true)return r;
  if(r&&r.reason==='unsupported'&&input?.stale===true&&!orca.web&&navigator.clipboard?.writeText&&input?.text){
   try{await navigator.clipboard.writeText(String(input.text).trim().slice(0,8000));return {ok:true,copied:true}}catch{}
  }
  if(r)return {...r,ok:false,copied:false};
 }catch{}
 return {ok:false,copied:false,reason:'copy_failed'};
}
// A press answers the question it was made on (q, label: as drawn on the button), never the one that took its place
// meanwhile: the item asks something else, waits no more, no longer offers it, or is answered already. Then nothing goes.
async function pick(button){
 if(!answersReady||orca.web)return;
 const t=choiceTask(button.closest('.dq'));
 const o=!button.hasAttribute('aria-disabled')&&offered(t,button);
 if(!o){toast(T.ansNotNow);return}
 const a=ask(t);
 if(a.bundle||a.multi){toast(I18.t('ui.directSubmitUnavailableForThisQuestion'));return}
 const existing=answers.get(aKey(t));
 if(heldPick(existing)){toast(T.ansAlready);return} // one answer per question
 if(existing?.phase==='opened'&&existing.copied!==false&&existing.q===askSig(t)&&normalizeEventId(existing.eventId)===askEventId(t)){toast(I18.t('work.draftOpenedOther'));return}
 if(t.unsure){
  answers.set(aKey(t),shownAnswer({id:newAnswerId(),bot:t.bot,number:t.number,q:askSig(t),eventId:askEventId(t),label:o.label,phase:'failed',reason:'unread',at:Date.now()}));
  redrawAnswer();return;
 }
 if(data?.answer==='send')return send(t,o.label);
 const r=await openItem(t.bot,t.number,o.label,t.key,askSig(t),askEventId(t));
 if(!r.ok){toast(r.reason==='not_open'?T.ansNotNow:T.openFailed);return}
 answers.set(aKey(t),{bot:t.bot,number:t.number,q:askSig(t),eventId:askEventId(t),label:o.label,phase:'opened',copied:r.copied===true,at:Date.now()});keep(()=>drawNow());
 toast(fill(r.copied===true?T.picked:T.pickedNoCopy,{n:t.number,o:o.label}));
}
// The choice goes to the worker at once, which waits ANSWER_UNDO ms (Undo takes it back there), then hands it to
// the item's bot: one answer per question, from whatever window (createAnswerBook in worker.mjs). Every press has
// an id. The board reads no reply of the bot: the item's own status ends it.
const askSig=t=>{
 const opts=Array.isArray(t?.options)?t.options.filter(q=>q&&Array.isArray(q.options)):[];
 const base=String(t?.question||ask(t).text||'').replace(/\s+/g,' ').trim();
 if(opts.length>1||opts.some(q=>q.multi===true)){
  return base+'||'+JSON.stringify(opts.map(q=>[String(q.prompt||'').replace(/\s+/g,' ').trim(),!!q.multi,q.options.map(o=>String(o))]));
 }
 return base;
};
const newAnswerId=()=>'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
// The choice, for a screen reader: one line that stays on the page (a line redrawn with its row is not read).
let saidLate=new Set();
function say(msg){const el=$('#ans-live');if(el&&el.textContent!==msg)el.textContent=msg}
function sayAnswer(p,phase=p.phase){const f=T.ansSay[phase];if(f)say(fill(f,{o:p.label,a:nameOf(p.bot),n:p.number,r:p.why||''}))}
function redrawAnswer(){render();tickAnswers()}
async function send(t,label){
 questionDrafts.delete(t.key);
 const k=aKey(t),was=answers.get(k),again=was&&was.phase==='sent'?was.id:undefined,ev=askEventId(t);
 const p={id:newAnswerId(),bot:t.bot,number:t.number,q:askSig(t),eventId:ev,label,phase:'undo',at:Date.now(),local:true};
 answers.set(k,p);mineIds.add(p.id);sayAnswer(p);redrawAnswer();
 document.querySelector('#bot-list [data-task="'+CSS.escape(t.key)+'"] [data-act=undo],#now [data-key="'+CSS.escape(t.key)+'"] [data-act=undo],#detail [data-task="'+CSS.escape(t.key)+'"] [data-act=undo]')?.focus({preventScroll:true});
 const asks=(n,a)=>orca.plugin.request(n,a,{timeoutMs:20000});
 let r=null;
 try{r=await asks('answer',{id:p.id,bot:p.bot,number:p.number,label,q:p.q,eventId:ev,task:t.key,prompt:ask(t).text,...(again?{again}:{})})}
 // No reply: take it back, so what shows as not sent is not sent.
 catch{try{const u=await asks('answerUndo',{id:p.id});r={ok:false,reason:u?.ok?'send_failed':'unknown',answers:u?.answers}}catch{r={ok:false,reason:'unknown'}}}
 if(answers.get(k)===p)p.local=false;
 if(r?.answers)syncAnswers(r.answers);
 if(!r?.ok&&(answers.get(k)===p||!answers.has(k))&&r?.reason!=='undone'){const f=shownAnswer({...p,phase:'failed',at:Date.now(),reason:r?.reason||'send_failed'});answers.set(k,f);sayAnswer(f);redrawAnswer()}
}
function autoSizeTextarea(el){
 el.style.height='auto';
 el.style.height=Math.min(120,Math.max(22,el.scrollHeight))+'px';
}
// Targeted in-place DOM update for draft typing and option toggling across all views showing the same task,
// never touching the active/composing textarea node so focus, selection, and Korean IME stay intact.
function syncDraftDom(t,skipEl=null){
 const a=ask(t),d=draftFor(t),fmt=draftSummary(t,d);
 const isManual=a.bundle||a.multi||!a.options.length;
 const show=!orca.web&&!heldPick(answers.get(aKey(t)))&&(isManual||!!d?.active||draftHasAny(d));
 const canAct=fmt.valid&&!data?.cached&&!t.unsure;
 for(const dq of document.querySelectorAll('.dq[data-task="'+CSS.escape(t.key)+'"]')){
  if(dq.dataset.owner!==aKey(t)||dq.dataset.q!==askSig(t)||(dq.dataset.event||'')!==askEventId(t))continue;
  for(const g of a.groups){
   const qEl=dq.querySelector('.dq-q[data-q-index="'+g.index+'"]');
   if(!qEl)continue;
   const entry=d?.byQ?.[g.index]||{picks:[],other:'',useOther:false};
   const picked=new Set(entry.picks||[]);
   for(const btn of qEl.querySelectorAll('.opt-multi,.opt-bundle')){
    const lbl=JSON.parse(btn.dataset.choice),on=picked.has(lbl);
    btn.classList.toggle('on',on);
    btn.setAttribute('aria-checked',String(on));
    const nb=btn.querySelector('.nb');
    if(nb)nb.textContent=on?'✓':String(Number(btn.dataset.i)+1);
   }
   const otherWrap=qEl.querySelector('.opt-other'),ta=qEl.querySelector('.opt-other-in');
   if(otherWrap)otherWrap.classList.toggle('on',!!(entry.other&&entry.other.trim()));
   if(ta&&ta!==skipEl&&ta.value!==(entry.other||'')){ta.value=entry.other||'';autoSizeTextarea(ta)}
  }
  const box=dq.querySelector('.dq-draft');
  if(!box)continue;
  box.hidden=!show;
  const prog=box.querySelector('.dq-progress');
  if(prog)prog.textContent=I18.t('work.bundleProgress',{n:fmt.answered,m:fmt.total});
  const pl=box.querySelector('.dq-preview-lbl'),pv=box.querySelector('.dq-preview'),bl=box.querySelector('.dq-blank');
  if(pl)pl.hidden=!fmt.valid;
  if(pv){pv.hidden=!fmt.valid;pv.textContent=fmt.text}
  if(bl)bl.hidden=fmt.valid;
  const cp=box.querySelector('[data-act="draft-copy"]'),op=box.querySelector('[data-act="draft-open"]');
  if(cp)cp.disabled=!canAct;
  if(op)op.disabled=!canAct;
 }
}
function editDraftOption(btn,multi){
 const dq=btn.closest('.dq'),t=dq&&choiceTask(dq);
 const o=t&&offered(t,btn);
 if(!o){toast(T.ansNotNow);return}
 if(heldPick(answers.get(aKey(t)))){toast(T.ansAlready);return}
 const qi=Number(btn.dataset.qIndex||0),d=draftFor(t,true);
 d.active=true;
 const cur=d.byQ[qi]||(d.byQ[qi]={picks:[],other:'',useOther:false});
 if(multi){
  const set=new Set(cur.picks||[]);
  if(set.has(o.label))set.delete(o.label);else set.add(o.label);
  cur.picks=[...set];
 }else{
  cur.picks=[o.label];
  cur.useOther=false;
  cur.other='';
 }
 syncDraftDom(t);
}
const draftBlocked=(dq,t)=>!!(heldPick(answers.get(aKey(t)))||dq?.querySelector('.dq-draft')?.hidden);
async function doDraftCopy(dq){
 if(orca.web)return;
 const t=dq&&choiceTask(dq);
 if(!t){reconcileDrafts();render();toast(T.ansNotNow);return}
 if(draftBlocked(dq,t)){toast(T.ansAlready);return}
 const fmt=draftSummary(t,draftFor(t));
 if(!fmt.valid){toast(I18.t('work.draftBlank'));return}
 const r=await copyAnswerText({text:fmt.text,bot:t.bot,number:t.number,task:t.key,q:askSig(t),eventId:askEventId(t),stale:false});
 if(!r.ok||r.copied!==true){
  if(r.reason==='not_open'){reconcileDrafts();render();toast(T.ansNotNow)}
  else toast(I18.t(r.reason==='empty'?'work.draftBlank':'work.draftCopyFailed'));
  return;
 }
 toast(I18.t('work.draftCopied'));
 say(I18.t('work.draftCopied'));
}
async function doDraftOpen(dq){
 if(orca.web)return;
 const t=dq&&choiceTask(dq);
 if(!t){reconcileDrafts();render();toast(T.ansNotNow);return}
 if(draftBlocked(dq,t)){toast(T.ansAlready);return}
 const fmt=draftSummary(t,draftFor(t));
 if(!fmt.valid){toast(I18.t('work.draftBlank'));return}
 const r=await openItem(t.bot,t.number,fmt.text,t.key,askSig(t),askEventId(t));
 if(!r.ok){
  if(r.reason==='not_open'){reconcileDrafts();render();toast(T.ansNotNow)}
  else toast(T.openFailed);
  return;
 }
 const msg=I18.t(r.copied===true?'work.draftOpened':'work.draftOpenedNoCopy',{n:t.number});
 toast(msg);say(msg);
}
function doDraftCancel(dq){
 const key=dq?.dataset.task,t=key&&taskByKey(key);
 if(key)questionDrafts.delete(key);
 if(t)syncDraftDom(t);
 const focusBack=dq?.querySelector('.opt:not(:disabled),.opt-other-in:not(:disabled),[data-act=item]');
 if(focusBack&&document.activeElement&&dq.contains(document.activeElement))focusBack.focus({preventScroll:true});
}
const mineIds=new Set(),endedIds=new Set();
const shownAnswer=e=>e.phase!=='failed'?e:{...e,unknown:e.reason==='unknown',get why(){return (ANSWER_WHY()[e.reason]||ANSWER_WHY().send_failed)+(e.detail?' ('+String(e.detail).slice(0,80)+')':'')}};
// The worker's list, as every window shows it. rev: an older list that arrives late is not used.
let answersRev=0;
function syncAnswers(v,quiet=false){
 if(!v||!Array.isArray(v.list)||!(v.rev>=answersRev))return;
 answersRev=v.rev;answersReady=true;
 let moved=false;const seen=new Set();
 for(const raw of v.list){
  if(!raw||typeof raw.id!=='string'||typeof raw.label!=='string'||endedIds.has(raw.id))continue;
  const e={...raw,eventId:normalizeEventId(raw.eventId)};
  const k=e.bot+'#'+e.number,was=answers.get(k);seen.add(k);
  if(was?.local&&was.id!==e.id)continue; // this window's own press is on its way to the worker
  if(was?.id===e.id&&was.phase===e.phase&&was.at===e.at&&was.copied===e.copied)continue;
  const p=shownAnswer(e);answers.set(k,p);moved=true;
  if(was?.id===e.id&&was.phase===e.phase)continue;
  if(!quiet)sayAnswer(p);
  if(p.phase==='sent'&&mineIds.has(p.id))toast(fill(T.sentTo,{a:nameOf(p.bot),o:'“'+p.label+'”'}));
 }
 // Gone from the list: undone, dismissed, or its item moved on.
 // Keep sent and local-only opened entries (!p.id) until this window's own data says so,
 // while syncing dismissal of worker-tracked opened entries (p.phase==='opened' && p.id) across windows.
 for(const [k,p] of [...answers]){
  if(seen.has(k)||p.local||p.phase==='sent')continue;
  if(p.phase==='opened'&&!p.id)continue;
  if(p.id)endedIds.add(p.id);
  answers.delete(k);moved=true;
 }
 if(moved&&!quiet&&data)redrawAnswer();
}
async function undo(t,id){
 const p=answers.get(aKey(t));if(p?.undoing)return;
 if((p?.phase!=='undo'&&p?.phase!=='opened')||p.id!==id){if(p?.id===id)toast(T.undoLate);return}
 p.undoing=true;let r=null;
 try{r=await orca.plugin.request('answerUndo',{id:p.id},{timeoutMs:15000})}catch{}
 p.undoing=false;
 if(r?.ok&&p.id)endedIds.add(p.id);
 if(r?.answers)syncAnswers(r.answers);
 if(!r?.ok){toast(T.undoLate);return}
 if(answers.get(aKey(t))?.id===p.id)answers.delete(aKey(t));
 say('');redrawAnswer();
}
// An answer is over when its item says so: it no longer waits for the owner, or it asks something else (the
// new question shows, with its own options). Only a live read says that, never the saved map.
// The worker keeps a sent answer while its item is in no list (a read may have missed it), so every opening
// meets it again: that it is over is said once, and remembered here by its item and time (told).
const TOLD_KEY='answersTold',toldKey=p=>p.bot+'#'+p.number+'@'+p.at;
let told=null;
async function readTold(){let v=null;try{v=await withTimeout(orca.storage?.get?.(TOLD_KEY),UI_WAIT*4)}catch{}told??=new Set(Array.isArray(v)?v.filter(x=>typeof x==='string'):[])}
function tellOver(p,msg){
 const k=toldKey(p);if(told.has(k))return;
 told.add(k);toast(msg);say(msg);
 try{orca.storage?.set?.(TOLD_KEY,[...told].slice(-50))?.catch?.(()=>{})}catch{}
}
function pruneAnswers(){
 if(!data||data.cached||!answersReady||!told)return false;
 let gone=false;
 for(const [k,p] of [...answers]){
  const t=st?.tasks?.find(x=>aKey(x)===k);
  const sameQ=(t?.needsYou||t?.putOff)&&askSig(t)===p.q&&normalizeEventId(p.eventId)===askEventId(t);
  if(sameQ||t?.unsure||!t&&(st?.byBot?.[p.bot]?.unreadItems||data?.part?.tasks))continue; // one that was not read says nothing
  if(p.phase==='sent')tellOver(p,t?.needsYou?fill(T.ansNewQ,{n:p.number}):fill(T.ansMoved,{n:p.number,s:t?t.label:'closed'}));
  answers.delete(k);if(p.id)endedIds.add(p.id);gone=true;
 }
 return gone;
}
// The clock of what is on its way: the seconds in place, a redraw only when one turns late.
let ansTimer=0;
function tickAnswers(){
 clearTimeout(ansTimer);ansTimer=0;
 let on=false,turned=false;
 for(const [k,p] of answers){
  if(p.phase!=='undo'&&p.phase!=='sent')continue;
  on=true;
  if(pastLate(p)&&!saidLate.has(p.id)){saidLate.add(p.id);turned=true;sayAnswer(p,'late')}
  const q=CSS.escape(k);
  for(const el of document.querySelectorAll(p.phase==='undo'?'[data-ans-left="'+q+'"]':'[data-ans="'+q+'"]')){const v=p.phase==='undo'?String(undoLeft(p)):elapsed(Date.now()-p.at);if(el.textContent!==v)el.textContent=v}
 }
 if(turned)render();
 if(on&&!paneHidden())ansTimer=setTimeout(tickAnswers,1000);
}
// Read from the worker when the panel opens, so tabs, Bots / Work, a closed panel and another window agree.
let answersReady=false;
async function restoreAnswers(){
 const reading=readTold();
 let v=null;try{v=await withTimeout(orca.plugin.request('answers',{},{timeoutMs:15000}),4000)}catch{}
 await reading;syncAnswers(v,true);answersReady=true; // without a list the worker still sends each answer once
 if(data)redrawAnswer();
}
async function openChat(el,token,whose){
 if(!token||el.disabled)return;
 el.disabled=true;const was=el.innerHTML,a=whose?nameOf(whose):'',keepLabel=el.hasAttribute('data-ubopen')||el.closest('#bot-list')||el.classList.contains('ab')||el.classList.contains('sl')||el.classList.contains('pk-btn')||el.classList.contains('pk-chat')||el.classList.contains('branch')||el.classList.contains('chat');
 try{
  const r=await orca.plugin.request('openChat',{token},{timeoutMs:15000});if(!r?.ok)throw Error();
  const msg=r.where==='browser'?fill(T.askedChat,{a:a||I18.t('ui.theBot')}):r.where==='remote'?(a?fill(T.openedChatRemote,{a,w:remoteName(r)}):fill(T.openedRemote,{w:remoteName(r)})):a?fill(T.openedChat,{a}):T.openedHere;
  toast(msg);if(!keepLabel)el.textContent=r.where==='remote'?msg:T.openedHere;
 }catch{toast(T.chatFailed);if(!keepLabel)el.textContent=T.chatFailed}
 finally{el.disabled=false;if(!keepLabel)setTimeout(()=>{el.innerHTML=was},2500)}
}
// 0.8.9, 0.15.7: open a worker in Orca (worker-open.mjs decides how) and say what that did.
const remoteName=r=>window.BotState.safePlaceName(r?.name,I18.t('ui.anotherOrca'));
function workerSays(r,id,bot,number){
 const rows=[...st?.active||[],...st?.attention||[],...st?.completed||[],...st?.stopped||[],...st?.resolved||[]],w=id&&rows.find(x=>x.id===id);
 const name=w?String(w.task||w.title||''):'',t=name?'“'+(name.length>48?name.slice(0,47).trimEnd()+'…':name)+'”':'';
 const o=r?.where==='remote'?I18.t('ui.onA',{a:remoteName(r)}):'';
 // A missing title or folder changes the entire sentence, including case and articles.
 const message=key=>I18.t('work.'+key+(t?'':'.unnamed'),{t,o,f:r?.folder});
 if(!r?.ok||r.kind==='item'){
  const why=Object.hasOwn(T.workerWhy,r?.why)?r.why:'failed',y=message('workerWhy.'+why);
  if(!r?.ok)return r?.why?fill(T.workerNone,{y}):T.workerFailed;
  return fill(T.workerItem,{y,a:nameOf(r.bot||bot),n:r.number||number});
 }
 if(r.kind==='terminal')return o?fill(T.openedWorkerRemote,{w:remoteName(r)}):T.openedWorker;
 if(r.kind==='folder'||r.kind==='behind')return message((r.kind==='folder'?'workerFolder':'workerBehind')+(r.folder?'':'.noFolder'));
 return message(r.kind==='chat'?'workerChat':'workerAsked');
}
async function openWorker(el,dispatchId,bot,number){
 if(el.disabled)return;
 el.disabled=true;
 try{
  toast(workerSays(await orca.plugin.request('openWorker',{id:dispatchId||'',bot:bot||'',number:number||0},{timeoutMs:20000}),dispatchId,bot,number));
 }catch{toast(T.workerFailed)}
 finally{el.disabled=false}
}

// ---- Details ----
// A details row. With a body it opens (chevron, motion); with none it is not a disclosure: a press
// does what the row is for (o.go: open its item, or another act), and there is no chevron.
function drow(o){
 const ex=o.expanded,flat=!o.body,k='det:'+ui.selected+':'+o.key;
 const go=flat&&o.go?o.go:null;
 const attrs=flat?(go?' data-act="'+go.act+'"'+(go.bot?' data-bot="'+safe(go.bot)+'"':'')+(go.id?' data-id="'+safe(go.id)+'"':'')+(go.number?' data-number="'+go.number+'"':'')+(go.token?' data-token="'+safe(go.token)+'" data-who="'+safe(go.who||'')+'"':'')+' title="'+safe(go.tip||'')+'"':' data-act="none"'):' data-act="dexpand" aria-expanded="'+!!ex+'"';
 return '<li data-key="'+safe(o.key)+'"'+(o.bot?' data-bot="'+safe(o.bot)+'"':'')+'><button class="drow'+(flat?' flat':'')+'"'+attrs+' data-nav><span class="ic'+(o.icCls?' '+o.icCls:'')+'" aria-hidden="true">'+(o.ic||'')+'</span>'+
  '<span class="ttl">'+o.title+'</span><span class="tm'+(o.long?' long':'')+'">'+(o.time||'')+(flat?'':'<span class="chev" aria-hidden="true">'+CHEV+'</span>')+'</span><span class="aux">'+(o.aux||'')+'</span></button>'+
  (ex&&o.body?'<div class="dx">'+fxWrap(k,o.body)+'</div>':'')+'</li>';
}
const wkLine=w=>'<'+(w.id?'button type="button" class="wk wk-b" data-act="worker" data-id="'+safe(w.id)+'" data-bot="'+safe(w.bot)+'" data-number="'+(w.number||0)+'"'+(data?.cached?' disabled':''):'div class="wk"')+' title="'+safe(T.openWorkerTip+' · '+I18.t('work.worker')+' '+(w.id||''))+'"><span class="wt">'+safe(w.title)+'</span><span class="ws '+safe(w.wait||w.quiet?'held':String(w.status||'').split(' ')[0])+'">'+safe(w.wait?waitWords(w.wait):w.quiet?detailChats.quietWords(w):w.status==='In progress'?I18.t('ui.runningSinceT',{t:clockText(w.start)}):I18.status(w.status||'')+(w.at?' · '+clockText(w.at):''))+'</span>'+(w.subject?'<span class="wsub">'+safe(w.subject)+'</span>':'')+(w.id?'</button>':'</div>');
// "Worker running", "3 workers running", "2 workers running, 1 waiting on a command", "Worker waiting on a command · 15 min".
function liveWords(ws){
 const n=ws.length,h=ws.filter(w=>w.wait),q=ws.filter(w=>!w.wait&&w.quiet),on=n-h.length-q.length;
 if(n===1&&q.length)return I18.t('ui.worker3')+detailChats.quietWords(q[0]);
 if(n===1)return h.length?T.worker+' · '+waitWords(h[0].wait):I18.t('worker.running');
 return [on&&I18.count('working',on),h.length&&I18.count('held',h.length),q.length&&q.length+' '+detailChats.quietWords(q[0])].filter(Boolean).join(', ');
}
// A worker's row opens that worker, as everywhere else; one from an old saved map, with no id, its item.
const workerGo=(bot,w)=>w.id?{act:'worker',id:w.id,bot,number:w.number,tip:T.openWorkerTip}:itemGo(bot,w.number);
const workerBtn=(bot,w)=>w.id?ab('worker',T.openWorker,'data-id="'+safe(w.id)+'" data-bot="'+safe(bot)+'" data-number="'+(w.number||0)+'"'+(data?.cached?' disabled':''),AB_SVG.chat,T.openWorkerTip):'';
const itemGo=(bot,n)=>({act:'item',bot,number:n,tip:fill(T.openItemOf,{a:nameOf(bot),n})});
holdPresses(detail);
function drawDetail(){
 const retry=()=>{keep(()=>drawDetail());syncBreath()};
 if(held(detail,retry))return;
 const id=ui.selected;
 if(!id||!data||!data.bots.includes(id)){detail.classList.toggle('empty',!ui.setup);return}
 detail.classList.remove('empty');
 const s=st,b=s.byBot[id]||{state:'idle',sentence:''},scope='det:'+id,target=ui.target;
 const ex=key=>isOpen(scope+':'+key,key===target);
 detail.querySelector('.d-ico').innerHTML=avatar(id);detail.querySelector('.d-ico').classList.toggle('has-av',!!pictureKey(id));
 $('#d-title .d-name').textContent=nameOf(id);
 const tree=prefsNow.botDetails==='chats';
 $('#d-title .d-open').title=canChat(data.home?.[id])?I18.t('ui.openHomeChat3')+nameOf(id):I18.t('ui.noOpenHomeChat');
 // The bot itself first (active or idle), then its work, as on its cell.
 const subState=b.active?I18.t('ui.active2')+activeSessHtml(b.active,id):b.remote?'<i class="dot" aria-hidden="true"></i>'+safe(lastSeenText(b.remote)):'<i class="dot" aria-hidden="true"></i>'+(b.unread?T.notRead:I18.t('ui.idle'));
 const fn=fullBotName(id);
 const fullTag=fn&&fn!==nameOf(id)?'<span class="mut">'+safe(fn)+'</span>':'';
 detail.querySelector('.d-sub').innerHTML='<span>'+safe(family(id))+'</span>'+fullTag+'<span class="d-act'+(b.active?' on':'')+'">'+subState+'</span>'+(b.work?'<span class="st-'+b.state+' d-work">'+safe((WORK_MARK[b.state]||'')+' '+b.work)+'</span>':'');
 const mine=list=>list.filter(r=>r.bot===id);
 const work=s.active.filter(w=>w.bot===id),items=s.inProgress.filter(i=>i.bot===id);
 const nowRows=[],chatInfo=detailChats.labels(id);
 // 0.10.4: one worker can be linked to several items; each of them shows it (task.live, from state.js), while the
 // bot's worker count still counts it once.
 const liveOn=new Map(s.tasks.filter(t=>t.bot===id).map(t=>[t.item,t.live]));
 const onItem=new Set(items.flatMap(i=>(liveOn.get(i.key)||[]).map(w=>w.id||w.key)));
 for(const i of items){const ws=liveOn.get(i.key)||[],k=i.key,by=ws.length&&ws.every(w=>w.by)?ws[0].by:null;
  const agent=!ws.length&&s.agentItems?.[id]===k;
  nowRows.push({key:k,html:drow({key:k,expanded:ex(k),ic:ws.length||agent?runDot(ws.length&&ws.every(w=>w.wait||w.quiet)):'',title:safe(i.title),
   time:ws.length?lasted(Math.min(...ws.map(w=>w.start||Date.now()))):'',aux:'#'+i.number+' · '+(ws.length?safe(liveWords(ws))+(by?' · '+I18.t('ui.by')+' '+safe(nameOf(by)):''):agent?safe(T.agentRunning):I18.t('ui.inProgressNoWorker')),
   bot:id,go:itemGo(id,i.number),body:ws.length?'<div class="xb">'+ws.map(wkLine).join('')+acts([itemBtn(id,i.number,fill(T.openItemN,{n:i.number})),chatBtn(id)])+'</div>':''})})}
 for(const w of work.filter(w=>!onItem.has(w.id||w.key)))nowRows.push({key:w.key,html:drow({key:w.key,expanded:ex(w.key),ic:runDot(w.wait||w.quiet),
  title:safe(w.title),time:lasted(w.start),aux:'#'+w.number+' · '+safe(w.wait||w.quiet?liveWords([w]):I18.t('ui.workerRunning')),bot:id,body:'<div class="xb">'+wkLine(w)+acts([itemBtn(id,w.number,fill(T.openItemN,{n:w.number})),chatBtn(id)])+'</div>'})});
 const run=s.running.find(r=>r.bot===id),active=chatsOf(id).find(c=>c.working&&c.token&&!c.inferred);
 // The bot's own chat: shown on the item it works on, else as a row of its own (never both).
 if(run&&!work.length&&!s.agentItems?.[id])nowRows.unshift({key:run.key,html:drow({key:run.key,expanded:false,ic:'<i class="dot" style="background:var(--mint)"></i>',title:'<span class="mut">'+safe(T.agentRunning)+'</span>',aux:I18.t('ui.itsOwnChatIsWorking'),go:active&&canChat(active.token)?{act:'chat',token:active.token,who:id,tip:fill(T.openChatOf,{a:nameOf(id)})}:null})});
 else if(run)nowRows.forEach(r=>r.alias=run.key);
 const d=mine(s.decisions).map(x=>({key:x.key,html:drow({key:x.key,expanded:ex(x.key),ic:'▸',icCls:'',title:safe(x.title),time:ago(x.at),aux:'#'+x.number+(x.answer?' · '+safe(T.answerLabel[x.answer]):x.chat&&!x.chat.home&&x.chat.name?' · '+safe([x.chat.name,chatInfo.labels.get(x.token)].filter(Boolean).join(' · ')):''),
  body:(t=>t?decisionBlock(t):question(x))(s.tasks.find(t=>t.bot===x.bot&&t.number===x.number&&t.needsYou))})}));
 const lt=mine(s.putOff).map(x=>drow({key:x.key,expanded:ex(x.key),ic:'◷',title:safe(x.title),time:until(x.until),aux:'#'+x.number+' · '+I18.t('later.title'),bot:id,
  body:'<div class="xb"><p>'+safe(putOff.says(x.until))+'</p>'+acts([putOff.button(id,x.number),itemBtn(id,x.number,fill(T.openItemN,{n:x.number}))])+'</div>'}));
 const a=mine(s.attention).map(w=>{const [ic,c]=resultIcon(w.status);return {key:w.key,html:drow({key:w.key,expanded:ex(w.key),ic,icCls:c,title:safe(w.title),time:ago(w.at,w.estimated),
  aux:'<span class="res '+safe(w.status)+'">'+safe(I18.status(w.status))+'</span> · #'+w.number+(w.estimated?' · '+I18.t('ui.timeEstimated')+'':''),bot:id,
  body:'<div class="xb"><div class="facts">'+(w.subject?'<span>'+safe(w.subject)+'</span>':'')+'<span class="mut">'+safe(I18.t('task.start',{t:dateLabel(w.start)})+(w.estimated?' · '+I18.t('ui.noEndTimeFromOrcaShownBy')+'':' · '+I18.t('ui.ended')+' '+dateLabel(w.at))+' '+tzLabel(w.estimated?w.start:w.at))+'</span></div>'+
   acts([workerBtn(id,w),itemBtn(id,w.number,fill(T.openItemN,{n:w.number})),chatBtn(id)])+'<span class="idm">'+safe(w.id||'')+'</span></div>'})}});
 const noteBody=(x,more='')=>'<div class="xb"><p class="body-t full">'+rich(x.note||'')+'</p>'+more+acts([itemBtn(id,x.number,fill(T.openItemN,{n:x.number})),chatBtn(id)])+'</div>';
 const bl=mine(s.blocked).map(x=>({key:x.key,html:drow({key:x.key,expanded:ex(x.key),ic:'■',icCls:'fail',title:safe(x.title),time:lasted(x.since),aux:'#'+x.number+' · '+safe(x.note),bot:id,
  go:itemGo(id,x.number),body:x.note?noteBody(x):''})}));
 const rp=mine(s.replies).map(x=>({key:x.key,html:drow({key:x.key,expanded:ex(x.key),ic:'?',icCls:'warn',title:safe(x.title||I18.t('ui.request')),time:lasted(x.since),long:x.long,
  aux:'→ '+(x.peer?safe(nameOf(x.peer)):I18.t('ui.unknown'))+(x.observed?(x.stale?' · '+I18.t('ui.staleNoReply')+'':' · '+I18.t('ui.noReply')+''):' · #'+x.number),bot:id,
  // 0.6.1: the question's own words and what happened after, never "Request msg_… · asked …".
  body:x.observed?askBody(x):(q=>q?askBody({...x,bot:q.a,peer:q.b,since:q.time,body:q.body,after:q.after,settled:q.settled}).replace('<div class="xb">','<div class="xb">'+(x.note?'<p class="facts">'+rich(x.note)+'</p>':'')):x.note?noteBody(x):'')(rawAsk(x.request))})}));
 const wt=mine(s.waiting).map(x=>({key:x.key,html:drow({key:x.key,expanded:ex(x.key),ic:'○',title:safe(x.title),time:lasted(x.since),long:x.long,aux:'#'+x.number+(x.note?' · '+safe(x.note):''),bot:id,go:itemGo(id,x.number),body:x.note?noteBody(x):''})}))
  .concat(mine(s.scheduled).map(x=>({key:x.key,html:drow({key:x.key,expanded:ex(x.key),ic:'◷',title:safe(x.title),time:until(x.wakesAt),aux:'#'+x.number+' · '+I18.t('ui.wakes')+' '+clockText(x.wakesAt),bot:id,go:itemGo(id,x.number),body:x.note?noteBody(x):''})})));
 // 0.6.1: the same chats and workers as the cell's marks (working now or changed in the last 24 h;
 // closed and older chats left out), each a row that opens it (no fold: nothing more to show).
 const cw=livePips(id).chats.map(c=>({key:'c:'+(c.token||c.title),at:c.working?Date.now():c.at,html:drow({key:'c:'+(c.token||c.title),ic:c.working?'<i class="dot" style="background:var(--mint)"></i>':c.home?'⌂':'□',
  title:safe(c.home?I18.t('work.homeChat'):c.title),time:c.working?'':ago(c.at),aux:(chatInfo.labels.get(c.token)||I18.t('ui.chat'))+(c.working?' · '+I18.t('ui.workingNow')+'':''),bot:id,go:c.token?{act:'chat',token:c.token,who:id,tip:fill(T.openChatOf,{a:nameOf(id)})}:null})}))
  .concat(workersOf(id).map(w=>({key:'cw:'+w.key,wkey:w.key,at:w.k==='run'?w.start:w.at,html:drow({key:'cw:'+w.key,ic:w.k==='run'?runDot(w.wait||w.quiet):w.k==='fail'?'✕':'✓',icCls:w.k==='fail'?'fail':'',
  title:safe(w.title),time:w.k==='run'?lasted(w.start):ago(w.at,w.estimated),aux:I18.t('ui.worker3')+(w.wait?safe(inSentence(waitWords(w.wait))):w.quiet?detailChats.quietWords(w):w.k==='run'?T.sections.running:I18.status(w.status))+' · #'+w.number,bot:id,go:workerGo(id,w)})})));
 const pairPeer=ui.actPair&&ui.actPair.bot===id?ui.actPair.peer:null;
 const msgs=flows.filter(f=>(f.a===id||f.b===id)&&(!pairPeer||f.a===pairPeer||f.b===pairPeer)).map(f=>{const k='m:'+f.id;
  if(f.kind===4&&f.a==='ME'){
   const botLabel=nameOf(f.b),promptTitle=ownerText('asked',ownerName(),botLabel)+': '+(f.title||'');
   const body=f.body?'<div class="xb"><div>'+bodyText('m:'+f.id,f.body)+'</div><div class="facts"><span class="mut">'+safe(ownerText('arrow',ownerName(),botLabel))+' · '+safe(dateLabel(f.time)+' '+tzLabel(f.time))+'</span></div>'+acts([chatBtn(f.b)])+'</div>':'';
   return {key:k,at:f.time,html:drow({key:k,expanded:ex(k),ic:'<i class="dot" style="background:var(--'+hue[f.kind]+')"></i>',title:safe(promptTitle),time:ago(f.time),
    aux:I18.t('ui.prompt2')+safe(ownerText('from',ownerName())),bot:id,
    go:canChat(data.home?.[f.b])?{act:'chat',token:data.home[f.b],who:f.b,tip:I18.t('ui.openHomeChat3')+botLabel}:null,body})};
  }
  const replies=flows.filter(r=>r.kind===3&&r.re===f.id);
  return {key:k,at:f.time,html:drow({key:k,expanded:ex(k),ic:'<i class="dot" style="background:var(--'+hue[f.kind]+')"></i>',title:safe(f.title),time:ago(f.time),
   aux:kind()[f.kind]+' · '+safe(f.a===id?'→ '+nameOf(f.b):'← '+nameOf(f.a))+(f.waiting?' · '+I18.t('ui.waitingForAReply')+'':f.kind===3?'':f.answered?' · '+I18.t('ui.replied')+'':' · '+I18.t('ui.noReplyYet')+'')+(f.inferred?' · '+I18.t('ui.inferredRecipient')+'':''),bot:id,
   go:{act:'bot',bot:f.a===id?f.b:f.a,tip:fill(T.detailsTip,{a:nameOf(f.a===id?f.b:f.a)})},
   // 0.6.1: the message's words and its replies' words (the title is already the row).
   body:f.body||replies.length?'<div class="xb">'+(f.body?'<div>'+bodyText('m:'+f.id,f.body)+'</div>':'')+
    (replies.length?'<div class="facts">'+replies.map(r=>'<span>↳ '+safe(nameOf(r.a))+' '+I18.t('ui.replied')+' · '+safe(clockText(r.time))+(r.body?'<br><span class="mut">'+safe(r.body.slice(0,300))+'</span>':'')+'</span>').join('')+'</div>':'')+
    '<div class="facts"><span class="mut">'+safe(nameOf(f.a))+' → '+safe(nameOf(f.b))+' · '+safe(dateLabel(f.time)+' '+tzLabel(f.time))+'</span></div>'+acts([chatBtn(f.a===id?f.b:f.a),chatBtn(id)])+'</div>':''})}});
 const completed=detailChats.preview(id,mine(s.completed));
 const done=mine(s.completed).map(w=>({key:w.key,at:w.at,html:drow({key:w.key,expanded:ex(w.key),ic:'✓',title:safe(w.title),time:ago(w.at,w.estimated),aux:'#'+w.number+(w.subject?' · '+safe(w.subject):''),bot:id,go:workerGo(id,w)})}));
 const stop=mine(s.stopped).map(w=>({key:w.key,at:w.at,html:drow({key:w.key,expanded:ex(w.key),ic:'–',title:safe(w.title),time:ago(w.at,w.estimated),aux:I18.t('ui.stopped')+w.number+' · '+I18.t('ui.notCountedAsAFailure')+'',bot:id,go:workerGo(id,w)})}));
 const res=mine(s.resolved||[]).map(w=>{const sum=resolvedSummary([w]),rep=w.report||w.subject||'';return {key:w.key,at:w.at,html:drow({key:w.key,expanded:ex(w.key),ic:w.status==='Handed on'?'↻':'✓',title:safe(w.title),time:ago(w.at,w.estimated),
  aux:safe(sum)+(rep?' · '+safe(rep):''),bot:id,go:itemGo(id,w.number),
  body:'<div class="xb"><div class="facts">'+(rep?'<span>'+safe(rep)+'</span>':'')+'<span class="mut">'+safe(sum)+' · '+I18.t('ui.started')+' '+safe(dateLabel(w.start)+(w.estimated?' · '+I18.t('ui.noEndTimeFromOrcaShownBy')+'':' · '+I18.t('ui.ended')+' '+dateLabel(w.at))+' '+tzLabel(w.estimated?w.start:w.at))+'</span></div>'+
   acts([workerBtn(id,w),itemBtn(id,w.number,fill(T.openItemN,{n:w.number})),chatBtn(id)])+'<span class="idm">'+safe(w.id||'')+'</span></div>'})}});
 // 0.6.2: the sections in the order a look needs them, each its own form:
 //   Needs attention  only when something is actionable; what waits for the owner apart from what waits
 //                    on another bot or failed; each row tagged
 //   Now              always there: flat rows, task and how long it has run
 //   Queue            compact: the first 3, then "Show N more" in place
 //   Activity         one timeline: text tabs (All, Messages, Sessions, Completed), day separators,
 //                    each event once, Show more
 let html='';
 const orphanDet=orphanStaleHtml(mine(s.decisions).map(x=>s.tasks.find(t=>t.bot===x.bot&&t.number===x.number&&t.needsYou)?.key).filter(Boolean),id);
 if(orphanDet)html+=orphanDet;
 const tagged=(t,c)=>'<span class="tag-k '+c+'">'+t+'</span> ';
 const ownerRows=d.map(r=>({...r,html:r.html.replace('<span class="aux">','<span class="aux">'+tagged(I18.t('ui.decision'),'k-decision'))}));
 const botRows=rp.map(r=>({...r,html:r.html.replace('<span class="aux">','<span class="aux">'+tagged(I18.t('ui.noReply2'),'k-reply'))}))
  .concat(a.map(r=>({...r,html:r.html.replace('<span class="aux">','<span class="aux">'+tagged(I18.t('ui.check'),'k-attention'))})))
  .concat(bl.map(r=>({...r,html:r.html.replace('<span class="aux">','<span class="aux">'+tagged(I18.t('work.list.blocked'),'k-blocked'))})));
 if(ownerRows.length)html+=foldDetailSec('attention',I18.t('work.sections.needs'),ownerRows.length,'<ul class="drows mine">'+ownerRows.map(r=>r.html).join('')+'</ul>');
 if(lt.length)html+=foldDetailSec('putoff',I18.t('later.title'),lt.length,'<ul class="drows">'+lt.join('')+'</ul>');
 if(tree)html+=detailChats.section(id,b,chatInfo,completed);
 if(botRows.length)html+=foldDetailSec('checks',I18.t('ui.needsAttention'),botRows.length,'<ul class="drows">'+botRows.map(r=>r.html).join('')+'</ul>');
 html+=foldDetailSec('now',I18.t('work.list.now'),nowRows.length,nowRows.length?'<ul class="drows">'+nowRows.map(r=>r.html).join('')+'</ul>':'<p class="empty-l">'+(b.unreadItems?T.notReadLine:I18.t('ui.nothingInProgress'))+'</p>');
 if(wt.length){
  const k=scope+':queue',ti=wt.findIndex(r=>r.key===target);
  const shown=Math.max(ui.shown.get(k)??3,ti+1),left=wt.length-shown;
  html+=foldDetailSec('queue',I18.t('ui.queue'),wt.length,'<ul class="drows q">'+wt.slice(0,shown).map(r=>r.html).join('')+'</ul>'+
   (left>0?'<button class="more inline" data-act="qmore" data-sec="'+safe(k)+'">'+I18.t('show.extra',{n:left})+'</button>':''));
 }
 // Activity: messages, chats and workers (sessions), completed and stopped work, newest first, each
 // event once (a worker that is also a completed row shows once, as completed).
 const tab=ui.actTab.get(id)||(target==='activity'?'done':'all');
 const ev=[];
 for(const m of msgs)ev.push({t:'msg',at:m.at,key:m.key,html:m.html});
 const doneKeys=new Set([...s.completed,...s.stopped,...(s.resolved||[])].filter(w=>w.bot===id).map(w=>w.key));
 for(const c of cw)if(!doneKeys.has(c.wkey))ev.push({t:'ses',at:c.at,key:c.key,html:c.html});
 for(const r of done)ev.push({t:'done',completed:true,at:r.at,key:r.key,html:r.html});
 for(const r of stop)ev.push({t:'done',at:r.at,key:r.key,html:r.html});
 for(const r of res)ev.push({t:'done',at:r.at,key:r.key,html:r.html});
 const seenK=new Set(),evs=ev.filter(e=>!seenK.has(e.key)&&seenK.add(e.key)).sort((x,y)=>(y.at||0)-(x.at||0));
 const TABS=[['all',I18.t('ui.all')],['msg',I18.t('ui.messages')],['ses',I18.t('ui.sessions')],['done',I18.t('ui.completed')]];
 const pick=evs.filter(e=>tab==='all'||e.t===tab),ak=scope+':act:'+tab+(pairPeer?':p:'+pairPeer:''),shownA=ui.shown.get(ak)??8;
 let day='',list='';
 // The activity pager still counts only the other events.
 let others=0;
 const visible=pick.filter(e=>e.completed?!completed.hidden.has(e.key):++others<=shownA);
 for(const e of visible){const dl=e.at?dayLabel(e.at):'';if(dl!==day){day=dl;list+='<li class="day" aria-hidden="true">'+safe(dl)+'</li>'}list+=e.html}
 const pairLabel=pairPeer==='ME'?ownerText('arrow',ownerName(),nameOf(id)):nameOf(id)+' ↔ '+nameOf(pairPeer);
 const pairBar=pairPeer?'<div class="pair-bar"><span>'+I18.t('ui.filteredTo')+' <b>'+safe(pairLabel)+'</b></span><button type="button" data-act="clear-pair">'+I18.t('work.contextMore')+'</button></div>':'';
 const emptyMsg=tab==='msg'?(pairPeer==='ME'?(data?.promptsOff?I18.t('ui.turnedOffInSettings'):data?.promptsAvailable===false?safe(ownerText('promptsMissing',ownerName(),sourceHostText())):safe(ownerText('noPrompts',ownerName()))):pairPeer?I18.t('ui.noMessagesWithAInTheLast',{a:safe(nameOf(pairPeer))}):I18.t('ui.noMessagesInTheLast24Hours')):I18.t('ui.nothingYet');
 html+=foldDetailSec('activity',I18.t('ui.activity'),evs.length,
  '<div class="atabs" role="tablist">'+TABS.map(([k,l])=>{const n=k==='all'?evs.length:evs.filter(e=>e.t===k).length;return '<button role="tab" data-act="atab" data-tab="'+k+'" aria-selected="'+(k===tab)+'"'+(n?'':' disabled')+'>'+l+' <span class="cnt">'+n+'</span></button>'}).join('')+'</div>'+pairBar+(data?.meta?.[id]?.noPrompts&&!data.promptsOff?'<p class="empty-l">'+T.noPromptsHere+'</p>':'')+
  (pick.length?'<ul class="drows tline">'+list+'</ul>':'<p class="empty-l">'+emptyMsg+'</p>')+
  ((tab==='all'||tab==='done')?completed.button:'')+
  (others>shownA?'<button class="more inline" data-act="amore" data-sec="'+safe(ak)+'">'+I18.t('show.of',{n:Math.min(8,others-shownA),m:others-shownA})+'</button>':''));
 dBody.style.removeProperty('max-height');
 choiceLayout.draw(dBody,html,retry);clampContexts();clampBodies();
 // Open chat: the bot's home chat.
 const token=canChat(data.home?.[id])?data.home[id]:'',open=detail.querySelector('.d-head .chat');
 open.hidden=tree&&(!token||!!data.chats?.[id]?.some(c=>c[2]&&c[0]===token));
 open.disabled=!token;open.textContent=token?I18.t('ui.openHomeChat'):b.remote?I18.t('runs.on',{a:b.remote.where}):data.cached?I18.t('ui.updating'):I18.t('ui.chatUnavailable');
 open.title=token?I18.t('chat.of',{a:nameOf(id)}):b.remote?I18.t('runs.on',{a:whereText(b.remote.where)}):data.cached?T.chatSaved:I18.t('ui.noOpenHomeChat');
 open.dataset.token=token||'';
}

// ---- Opening and closing the details, and coming back to where you were ----
function openDetail(id,target=null,opener=null,opts=null){
 if(!data?.bots.includes(id))return;
 hidePeek();setHover({edge:null},true);
 const wasFull=ui.full,same=ui.selected===id;
 if(!wide()&&!ui.full)ui.back={tab:ui.tab,scroll:scrollY,opener};
 else if(wide())ui.back={tab:ui.tab,scroll:null,opener};
 if(ui.back&&opener)ui.back.opener=opener;
 ui.selected=id;ui.target=target;if(ui.setup)setupShown(false);
 ui.actPair=opts?.pair?{bot:id,peer:opts.pair}:null;
 if(opts?.pair)ui.actTab.set(id,'msg');
 if(target){
  // Open the section holding the target, and the row itself.
  ui.open.set('det:'+id+':'+target,true);
  if(target==='attention'||target.startsWith('d:')||target.startsWith('r:')||target.startsWith('w:'))ui.open.set('det:sec:attention',true);
  if(target==='attention'||target.startsWith('r:')||target.startsWith('w:')||target.startsWith('i:'))ui.open.set('det:sec:checks',true);
  if(target==='now'||target.startsWith('run:')||target.startsWith('i:')||target.startsWith('w:'))ui.open.set('det:sec:now',true);
  if(target==='queue'||target.startsWith('i:'))ui.open.set('det:sec:queue',true);
  if(target==='activity'||target.startsWith('m:'))ui.open.set('det:sec:activity',true);
 }
 if(!wide()){ui.full=true}
 // If opening a bot from the other project tab, switch to that project so its card is in view.
 if(!onPage(id))projectTo(pageOf(id));
 mapGo(id);
 const appearing=!document.body.classList.contains('picked')||detailClosing;
 if(detailClosing){detailClosing=false}
 layoutMode();
 if(!wasFull&&!wide())scrollTo(0,0);
 drawDetail();paintSelection();
 if(appearing&&wide())slideDetail(true);
 else{if(beside()||!detailAnim)syncBleed();if(!same||target)animateDetail('enter')} // the column was open already: the map makes room for this bot now
 dBody.scrollTop=0;
 if(target){
  const secMap={attention:'.s-attention,.s-checks',now:'.s-now',queue:'.s-queue',activity:'.s-activity'};
  const row=dBody.querySelector('[data-key="'+CSS.escape(target)+'"]')||(target.startsWith('run:')?dBody.querySelector('.s-now'):secMap[target]?dBody.querySelector(secMap[target]):null);
  if(row){row.scrollIntoView({block:'nearest'});if(!still()){row.classList.add('arrive');setTimeout(()=>row.classList.remove('arrive'),900)}}
 }
 $('#d-title').focus({preventScroll:true});
}
function animateDetail(cls){
 if(still()||!ui.full&&!document.body.classList.contains('picked'))return;
 detail.classList.remove('enter','leave');void detail.offsetWidth;detail.classList.add(cls);
 setTimeout(()=>detail.classList.remove(cls),cls==='enter'?200:150);
}
function closeDetail(restore=true){
 if(!asideOn()||detailClosing)return;
 const back=ui.back,setup=ui.setup;
 if(setup&&restore&&customView.returnToBot())return;
 if(!setup)mapReturn();setupLeaving=setup; // the settings are still there while they slide away, but nobody reads them
 const finish=()=>{
  setupLeaving=false;
  ui.selected=null;ui.target=null;ui.full=false;detailClosing=false;if(setup)setupShown(false);
  layoutMode();detail.classList.add('empty');paintSelection();
  if(back){if(back.tab&&back.tab!==ui.tab)tabTo(back.tab);render();if(back.scroll!=null)scrollTo(0,back.scroll)}
  if(setup)setupFocusBack();else focusKey(back?.opener);
  ui.back=null;
 };
 if(ui.full&&!still()){animateDetail('leave');setTimeout(finish,150)}
 else if(document.body.classList.contains('wide')&&!still()){
  // Beside the map: the column shrinks to nothing while the main area takes the width back.
  const id=ui.selected;detailClosing=true;ui.selected=null;paintSelection();ui.selected=id;
  slideDetail(false,()=>{if(detailClosing&&ui.selected===id&&ui.setup===setup)finish()});
 }
 else finish();
}
let focusBack=false;
function focusKey(k){
 if(!k)return;
 const [key,act]=k.split('|');
 const el=key.startsWith('bot:')?faceOf(key.slice(4)):
  document.querySelector('[data-key="'+CSS.escape(key)+'"] [data-act="'+(act||'go')+'"]')||document.querySelector('[data-key="'+CSS.escape(key)+'"] .main');
 // The focus goes back to where the reader was; nothing was pointed at (panel-hover.js), so no hover card opens.
 focusBack=true;el?.focus({preventScroll:true});focusBack=false;
}
$('#back').onclick=()=>closeDetail();
detail.querySelector('.x').onclick=()=>closeDetail();

// ---- One click handler for the lists ----
function toggleSection(sec){
 const fk=sec.dataset.fold,k=fk||sec.dataset.sec;
 const open=fk?sec.querySelector('.fold').getAttribute('aria-expanded')!=='true':!isOpen(k,secDef(k).open);
 ui.open.set(k,open);
 if(!open&&!fk)ui.shown.delete(k);
 // Change the existing section so its height and arrow animate; a redraw only adds "+N" and more.
 const body=sec.querySelector('.fold-body'),btn=sec.querySelector('.fold');
 btn.setAttribute('aria-expanded',String(open));
 body.inert=!open;
 if(still())body.classList.toggle('shut',!open);
 else if(open){body.classList.remove('shut');fxRun(body,true)}
 else fxRun(body,false,()=>{body.classList.add('shut');body.getAnimations().forEach(x=>x.cancel());body.firstElementChild?.getAnimations().forEach(x=>x.cancel())});
 if(open){ui.seen.delete(k);sec.querySelector('.new')?.remove()}
 saveUi();
 if(!fk)setTimeout(()=>{keep(()=>{if(k.startsWith('now:'))drawNow();else drawDetail()})},still()?0:(open?OPEN_MS:CLOSE_MS)+20);
}
// Actions that reach Orca need a real press. The headless tests set __botControlTest in their stub host.
const trusted=e=>e.isTrusted||window.__botControlTest===true;
document.addEventListener('click',async e=>{
 // A press anywhere on a task row (not on its buttons or its open body) opens or closes it.
 if(!e.target.closest?.('button,a,.xbody,.dq,[data-act]')){const row=e.target.closest?.('li.task');const m=row?.querySelector(':scope>.main');if(m){m.click();return}}
 const el=e.target.closest?.('[data-act]');if(!el)return;
 const act=el.dataset.act,li=el.closest('[data-key]'),key=li?.dataset.key,bot=li?.dataset.bot;
 if(!detailChats.current(el)){toast(I18.t('ui.noLongerAvailable'));return}
 if(act==='completed-more')return detailChats.togglePreview(el);
 if(act==='branch')return detailChats.toggle(el);
 if(act==='fold')return toggleSection(el.closest('.sec'));
 if(act==='qmore'||act==='amore'){const k=el.dataset.sec;ui.shown.set(k,(ui.shown.get(k)??(act==='qmore'?3:8))+(act==='qmore'?50:8));keep(()=>drawDetail());return}
 if(act==='atab'){ui.actTab.set(ui.selected,el.dataset.tab);keep(()=>drawDetail());dBody.querySelector('.atabs [aria-selected=true]')?.focus({preventScroll:true});return}
 if(act==='clear-pair'){ui.actPair=null;keep(()=>drawDetail());return}
 if(act==='more'){const k=el.dataset.sec,def=secDef(k);ui.shown.set(k,(ui.shown.get(k)??def.first)+def.step);keep(()=>k.startsWith('now:')?drawNow():drawDetail());return}
 if(act==='jump'){
  const k=el.dataset.sec,sec=nowEl.querySelector('[data-sec="'+k+'"]');
  if(!sec)return;
  if(!isOpen(k,secDef(k).open))toggleSection(sec);
  sec.scrollIntoView({block:'start',behavior:still()?'auto':'smooth'});
  if(!still()){const h=sec.querySelector('.sec-head');h.classList.add('arrive');setTimeout(()=>h.classList.remove('arrive'),900)}
  return;
 }
 if(act==='tab-map')return tabTo('map');
 // The owner's cell: the Work tab, on what waits for the owner (including cross-project decisions so none are missed).
 if(act==='needs'){
  ui.back=null;ui.day=false;
  const totalDec=st?.totalDecisions??st?.taskCounts?.decisions??0;
  ui.workFilter=totalDec?'decisions':'open';
  ui.scopeAllDecisions=!!(totalDec&&data?.meta&&otherProjectDecisions(ui.project)>0);
  if(ui.selected)closeDetail();
  tabTo('now');keep(()=>drawNow());
  nowEl.querySelector('.sum[aria-pressed=true]')?.focus({preventScroll:true});
  scrollTo(0,0);
  toast(totalDec?I18.t('ui.showingTheDecisionsWaitingForYou'):unreadIn(data?.bots||[])?T.notAllRead:I18.t('ui.nothingWaitsForYou'));
  return;
 }
 if(act==='scope-all-dec'){ui.workFilter='decisions';ui.scopeAllDecisions=true;keep(()=>drawNow());return}
 if(act==='scope-project'){ui.scopeAllDecisions=false;keep(()=>drawNow());return}
 if(act==='switch-project'){const p=el.dataset.project;if(p)projectTo(p);return}
 if(act==='filter'){ui.workFilter=el.dataset.filter;if(el.dataset.filter!=='decisions')ui.scopeAllDecisions=false;keep(()=>drawNow());return}
 if(act==='tmore'){const k=el.dataset.sec;ui.shown.set(k,(ui.shown.get(k)??TASK_STEP)+TASK_STEP);keep(()=>drawNow());return}
 if(act==='texpand')return toggleFx('work:'+key,false,()=>drawNow(),el);
 if(act==='fx')return toggleFx(el.dataset.fx,false,()=>{drawNow();if(ui.selected)drawDetail()},el);
 if(act==='txt'){const k='txt:'+el.dataset.txt,p=el.previousElementSibling;const open=!isOpen(k,false);ui.open.set(k,open);
  grow(p,()=>{p.classList.toggle('full',open);el.textContent=open?T.less:T.more});return}
 if(act==='bot'){const b=el.dataset.bot||bot;return openDetail(b,el.dataset.target||null,(key||'')+'|bot')}
 if(act==='none')return;
 if(act==='expand'){
  // One decision open at a time in Now.
  const k='now:'+key,open=!isOpen(k,false);
  for(const x of [...ui.open.keys()])if(x.startsWith('now:d:'))ui.open.delete(x);
  if(open)ui.open.set(k,true);
  keep(()=>drawNow());return;
 }
 if(act==='dexpand')return toggleFx('det:'+ui.selected+':'+key,key===ui.target,()=>drawDetail(),el);
 if(act==='go'){
  const target=key.startsWith('m:')?key:key;
  // An awaiting-reply row goes to the bot that asked; a message to the bot that sent it.
  return openDetail(bot,target,key+'|go');
 }
 if(act==='chat'){e.stopPropagation();hidePeek();if(!trusted(e)||el.disabled)return;return openChat(el,el.dataset.token,el.dataset.who)}
 if(act==='worker'){e.stopPropagation();hidePeek();if(!trusted(e)||el.disabled)return;return openWorker(el,el.dataset.id,el.dataset.bot,el.dataset.number?+el.dataset.number:0)}
 if(act==='att'){
  e.stopPropagation();hidePeek();
  const id=el.dataset.bot||bot;
  const tgt=attentionTarget(id,attentionOf(id));
  if(!tgt)return;
  if(tgt.act==='item'){
   if(!trusted(e)||data?.cached)return;
   el.disabled=true;const r=await openItem(id,tgt.number);el.disabled=false;
   toast(r.ok?fill(T.openedItem,{a:nameOf(id),n:tgt.number}):T.openFailed);return;
  }
  return openDetail(id,tgt.target,'bot:'+id);
 }
 // 0.6.0: a decision's context, its options, and opening things in Orca.
 const task=()=>taskByKey(el.closest('.dq')?.dataset.task||key);
 if(act==='ctx'){const t=task();if(!t)return;const k='ctx:'+t.key,open=!isOpen(k,false);ui.open.set(k,open);
  // Grow in place, then sync every copy of it (the row and the details column).
  grow(el,()=>{el.classList.toggle('full',open);el.title=open?T.contextLess:T.contextMore;el.setAttribute('aria-expanded',String(open))});
  setTimeout(()=>keep(()=>{drawNow();if(ui.selected)drawDetail()}),still()?0:OPEN_MS+20);return}
 if(act==='pick'){
  if(!trusted(e)||el.disabled)return;
  await pick(el);if(ui.selected)drawDetail();return
 }
 if(act==='toggle-opt'||act==='pick-bundle'){
  if(!trusted(e)||el.disabled||orca.web)return;
  editDraftOption(el,act==='toggle-opt');return;
 }
 if(act==='draft-copy'){
  if(!trusted(e)||el.disabled||orca.web)return;
  el.disabled=true;await doDraftCopy(el.closest('.dq'));const cur=task();if(cur)syncDraftDom(cur);return;
 }
 if(act==='draft-open'){
  if(!trusted(e)||el.disabled||orca.web)return;
  el.disabled=true;await doDraftOpen(el.closest('.dq'));const cur=task();if(cur)syncDraftDom(cur);return;
 }
 if(act==='draft-cancel'){
  if(!trusted(e)||orca.web)return;
  doDraftCancel(el.closest('.dq'));return;
 }
 if(act==='stale-copy'){
  if(!trusted(e)||orca.web)return;
  const s=staleDrafts.get(el.dataset.staleId);if(!s)return;
  const r=await copyAnswerText({text:s.text,stale:true});
  toast(I18.t(r.ok&&r.copied===true?'work.staleCopied':'work.draftCopyFailed'));return;
 }
 if(act==='stale-dismiss'){
  if(!trusted(e)||orca.web)return;
  const sid=el.dataset.staleId;
  staleDrafts.delete(sid);
  for(const b of document.querySelectorAll('.dq-stale[data-stale-id="'+CSS.escape(sid)+'"]'))b.remove();
  choiceLayout.leave(e);
  keep(()=>{drawNow();if(ui.selected)drawDetail();if(mapListOn())botList.draw(true)});return;
 }
 if(act==='putoff')return putOff.press(el,e);
 if(act==='putback')return putOff.back(el.dataset.bot,+el.dataset.number);
 if(act==='undo'){const t=task();if(t)undo(t,el.closest('.dq').dataset.answer);return}
 if(act==='again'){const t=task(),p=t&&answers.get(aKey(t));if(p&&p.id===el.closest('.dq').dataset.answer){againOn.add(p.id);render()}return}
 if(act==='item'){
  if(!trusted(e)||el.disabled)return;
  // A reassigned item keeps its key. Never borrow its new owner for an old button.
  const b=el.dataset.bot||bot||el.closest('[data-bot]')?.dataset.bot,n=+el.dataset.number;
  const decision=el.closest('.dq'),t=decision?task():null;
  if(decision&&(!t?.needsYou||t.unsure||t.bot!==b||t.number!==n)){toast(T.ansNotNow);return}
  el.disabled=true;const r=await openItem(b,n,'',t?.key,'',t?askEventId(t):'');el.disabled=false;
  toast(r.ok?fill(T.openedItem,{a:nameOf(b),n}):r.reason==='not_open'?T.ansNotNow:T.openFailed);return;
 }
 if(act==='url'){
  if(!trusted(e))return;
  try{const r=await orca.shell?.openExternal(el.dataset.url);if(r&&!r.opened&&r.reason)toast(T.openFailed);else toast(fill(T.openedPr,{r:el.dataset.ref||el.title.replace(/^Open | on GitHub$/g,'')||I18.t('ui.thePr')}))}catch{toast(T.openFailed)}
  return;
 }
});
detail.querySelector('.d-head .chat').onclick=e=>{if(trusted(e))openChat(e.currentTarget,e.currentTarget.dataset.token,ui.selected)};
// 0.6.2: the title itself opens the chat too (the same link: underline on hover, ↗, a toast).
detail.querySelector('.d-open').onclick=e=>{const c=detail.querySelector('.d-head .chat');if(trusted(e)&&c.dataset.token)openChat(e.currentTarget,c.dataset.token,ui.selected);else if(trusted(e))toast(c.title)};

// Holding Enter on an option moves focus to Undo; ignore key repeat so it does not undo right away.
document.addEventListener('keydown',e=>{
 if(e.repeat&&(e.key==='Enter'||e.key===' ')&&e.target?.closest?.('[data-act="undo"]')){e.preventDefault();e.stopPropagation()}
},true);
// Other (custom answer) textarea: IME-safe typing, Esc cancels without closing details, Arrows stay inside text, Enter reviews/focuses action (never auto-sends).
document.addEventListener('compositionstart',e=>{if(e.target?.matches?.('.opt-other-in'))composingInputs.add(e.target)},true);
document.addEventListener('compositionend',e=>{if(e.target?.matches?.('.opt-other-in'))composingInputs.delete(e.target)},true);
document.addEventListener('focusin',e=>{
 if(orca.web)return;
 const el=e.target;
 if(!el?.matches?.('.opt-other-in'))return;
 const dq=el.closest('.dq'),t=dq&&choiceTask(dq);
 if(!t)return;
 const d=draftFor(t,true);d.active=true;
 syncDraftDom(t,el);
},true);
document.addEventListener('input',e=>{
 if(orca.web)return;
 const el=e.target;
 if(!el?.matches?.('.opt-other-in'))return;
 autoSizeTextarea(el);
 const dq=el.closest('.dq'),t=dq&&choiceTask(dq);
 if(!t){reconcileDrafts();toast(T.ansNotNow);return}
 const qi=Number(el.dataset.qIndex||0),a=ask(t),g=a.groups[qi];
 if(!g)return;
 const d=draftFor(t,true);d.active=true;
 const cur=d.byQ[qi]||(d.byQ[qi]={picks:[],other:'',useOther:false});
 cur.other=el.value;
 if(!g.multi){
  cur.useOther=el.value.length>0;
  if(el.value.length>0)cur.picks=[];
 }
 syncDraftDom(t,el);
},true);
document.addEventListener('keydown',e=>{
 if(orca.web)return;
 const el=e.target;
 if(!el?.matches?.('.opt-other-in'))return;
 if(e.isComposing||e.keyCode===229||composingInputs.has(el))return;
 if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)){e.stopPropagation();return}
 const dq=el.closest('.dq');
 if(e.key==='Escape'){
  e.preventDefault();e.stopImmediatePropagation();
  const t=dq&&choiceTask(dq);
  if(t){
   const a=ask(t),qi=Number(el.dataset.qIndex||0),d=draftFor(t);
   if(d&&d.byQ[qi]){d.byQ[qi].other='';d.byQ[qi].useOther=false}
   if(!a.bundle&&!a.multi)questionDrafts.delete(t.key);
   el.value='';autoSizeTextarea(el);
   syncDraftDom(t);
  }
  el.blur();
  return;
 }
 if(e.key==='Enter'&&!e.shiftKey){
  e.preventDefault();e.stopPropagation();
  const t=dq&&choiceTask(dq);
  if(!t){toast(T.ansNotNow);return}
  if(draftBlocked(dq,t)){toast(T.ansAlready);return}
  const fmt=draftSummary(t,draftFor(t));
  if(!fmt.valid){toast(I18.t('work.draftBlank'));return}
  if(e.metaKey||e.ctrlKey){doDraftOpen(dq);return}
  (dq.querySelector('[data-act="draft-open"]:not(:disabled)')||dq.querySelector('[data-act="draft-copy"]:not(:disabled)'))?.focus({preventScroll:true});
 }
},true);

// ---- Keyboard: arrows move between rows (or cards), on the map Left/Right turn it (or, near, move it), Enter opens, Esc goes back. ----
document.addEventListener('keydown',e=>{
 if(!booted||e.shiftKey)return;
 if(e.key==='Escape'&&(e.isComposing||e.keyCode===229))return; // it only takes back a letter being put together
 if(e.key==='Escape'&&e.target?.matches?.('.opt-other-in'))return;
 if(e.key==='Escape'&&asideOn()){e.preventDefault();if(!setupEscape())closeDetail();return}
 if(e.key==='Escape'&&!peek.hidden){e.preventDefault();const f=peek.contains(document.activeElement)&&peekBot&&faceOf(peekBot);f?.focus?.({preventScroll:true});hidePeek();setHover({bot:null});peekEsc=pointerAt;return}
 if(e.key==='Escape'&&mapBack()){e.preventDefault();return}
 if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
 const a=document.activeElement;
 if(typing(a)||a?.getAttribute('role')==='tab')return;
 const scope=a?.closest?.('#now,.proj-map,.d-body');if(!scope)return;
 const onMap=scope===map,side=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
 if(onMap&&(side||a===map)){if(botMap?.step(side,side?0:e.key==='ArrowUp'?-1:1))e.preventDefault();return}
 if(side)return;
 const all=[...scope.querySelectorAll(onMap?'.node .face,.gl':'[data-nav]')].filter(x=>x.offsetParent&&!x.disabled&&!x.closest('[inert]')&&getComputedStyle(x).visibility!=='hidden'&&x.tabIndex>=0);
 const i=all.indexOf(a.closest('[data-nav],.face,.gl'));if(i<0)return;
 const n=all[i+(side||(e.key==='ArrowDown'?1:-1))];
 if(n){e.preventDefault();n.focus()}
});

// ---- Map ----
const cardOf=id=>map.querySelector('.node[data-bot="'+CSS.escape(id)+'"]');
const faceOf=id=>cardOf(id)?.querySelector('.face');
// 0.8.8 compact state-only card: two rows (no task title or wait note on the card; titles and details
// live in the hover card).
//   1  avatar/icon, name, and on the right at most ONE attention badge (✕ failed, ◆ decision,
//      ■ blocked, ? no reply, ○ waiting, ◷ scheduled). No status dot next to the name.
//   2  state line: when running, live sessions ("● Chat | ● 1 Worker"); when idle, "IDLE";
//      for a remote bot, "Last seen 2 h ago"; plus "N done today" on the right when > 0.
// The coordinator's decisions are the owner's: they show on the owner's cell, not again on Manager.
function card(id){
 const self=id==='ME',hub=isHub(id),ops=!self&&!hub&&['coordination','shared'].includes(botMeta(id)?.group),sh=!self&&isSharedBot(id);
 const box=document.createElement('div');
 box.dataset.bot=id;
 box.className='node '+(self?'me':hub?'hub':ops?'ops':'')+(sh?' shared-node':'');
 if(self)return ownerCard(box);
 // 0.8.9: no visible COORDINATOR label (the role stays in aria-label); clickable .att badge sits
 // alongside .face inside .cr1 so neither button nests inside the other and .att paints above the depth veil.
 const r1=document.createElement('div');r1.className='cr1';
 const b=document.createElement('button');b.type='button';
 b.className='face';b.setAttribute('aria-controls','detail');b.setAttribute('aria-expanded','false');
 b.innerHTML=avatar(id)+'<b class="name">'+safe(nameOf(id))+'</b>';
 b.onclick=()=>ui.selected===id&&!ui.full&&!detailClosing?closeDetail():openDetail(id,null,'bot:'+id);
 const att=document.createElement('button');att.type='button';att.className='att';att.dataset.act='att';att.dataset.bot=id;att.hidden=true;
 if(sh){
  const sht=document.createElement('span');sht.className='shared-tag';sht.textContent=projectShort('shared');
  r1.append(b,att,sht);
 }else{
  r1.append(b,att);
 }
 const r3=document.createElement('div');r3.className='cr3';
 box.append(r1,r3);
 box.addEventListener('click',e=>{if(e.target.closest('button,a,[data-act]'))return;b.click()});
 paintCard(box);
 return box;
}
const WORK_MARK={decision:'◆',attention:'✕',blocked:'■',reply:'?',waiting:'○',scheduled:'◷'};
const activeChatCount=(a,id)=>{
 if(!a?.chat)return 0;
 if(!id)return 1;
 return Math.max(1,chatsOf(id).filter(c=>c.working).length);
};
const activeWords=(a,id=null)=>{
 if(!a)return '';
 const cn=activeChatCount(a,id);
 return [cn&&(I18.count('chat',cn)),a.workers&&workerWords(a.workers,a.held).say].filter(Boolean).join(' | ');
};
function lastSeenText(rem){
 if(!rem)return '';
 if(rem.unasked)return I18.t('ui.notChecked');
 const asOf=rem.asOf?I18.t('ui.asOfT',{t:formatTime(rem.asOf)}):'';
 if(rem.cachedLive&&asOf)return I18.t('ui.state')+asOf;
 if(!rem.lastSeen)return I18.t('runs.on',{a:rem.where})+(asOf?' · '+asOf:'');
 const m=Math.max(0,Math.round((Date.now()-rem.lastSeen)/60000)),t=span(m);
 return I18.t('ui.lastSeenT',{t:past(t)})+(asOf?' · '+asOf:'');
}
function runningWorkersOf(id){
 const ws=(st?.active||[]).filter(w=>w.bot===id).map(w=>({id:w.id||'',bot:id,number:w.number||0,at:w.start||0,title:w.title||''}));
 const us=(st?.loose?.workers||[]).filter(w=>w.bot===id).map(u=>({id:u.id||'',bot:id,number:0,at:u.at||0,title:I18.t('ui.worker2')+u.id}));
 return ws.concat(us).sort((a,b)=>(b.at||0)-(a.at||0));
}
// The same in words that open nothing (the hover card's head).
const plusHtml=w=>w.plus?' <span class="plus">'+w.plus+'</span>':'';
const sessDot=ring=>'<i class="dot'+(ring?' held':'')+'" aria-hidden="true"></i>';
function sessWords(cn,a){
 const w=workerWords(a.workers||0,a.held),ks=[cn&&sessDot()+safe(I18.count('chat',cn)),a.workers&&sessDot(a.held===a.workers)+(a.held?'<span aria-hidden="true" title="'+safe(w.say)+'">'+safe(w.main)+plusHtml(w)+'</span><span class="sr">'+safe(w.say)+'</span>':safe(w.main))].filter(Boolean);
 return ks.length?'<span class="ses">'+ks.map(k=>'<span class="ses-k">'+k+'</span>').join('<span class="ses-sep" aria-hidden="true">|</span>')+'</span>':'';
}
// 0.8.9: counted & capitalised "● 1 Chat | ● 2 Workers" / "● 2 Chats", each word a button opening Orca directly.
function activeSessHtml(a,id=null){
 if(!a)return '';
 const cn=activeChatCount(a,id);
 if(!id){
  return sessWords(cn,a);
 }
 const activeChats=chatsOf(id).filter(c=>c.working);
 const topChat=activeChats.find(c=>c.token&&!c.inferred);
 const chatTok=topChat?.token||'';
 const liveWs=runningWorkersOf(id),topW=liveWs[0]||null;
 const parts=[];
 if(cn){
  const cLabel=I18.count('chat',cn);
  const webOnly=!!orca.web&&!chatTok;
  const tip=chatTok?I18.t('chat.active',{t:topChat?.home!==false?T.homeChat:topChat.title,a:nameOf(id),n:cn}):(webOnly?I18.t('ui.viewOnlyOnTheWebOpenIt'):(data?.cached?T.chatSaved:I18.t('ui.activeChatUnavailable')));
  parts.push('<span class="ses-k"><i class="dot" aria-hidden="true"></i><button type="button" class="sl" data-act="chat" data-token="'+safe(chatTok)+'" data-who="'+safe(id)+'" title="'+safe(tip)+'"'+(chatTok||webOnly?'':' disabled')+' aria-label="'+safe(cLabel)+'">'+(I18.lang==='en'?safe(cLabel).replace(/Chat(s?)$/,'C<i class="wz">hat$1</i>'):safe(cLabel))+'</button></span>');
 }
 const wn=a.workers||0;
 if(wn){
  const w=workerWords(wn,a.held),now=a.held?w.say:I18.t('ui.nRunning',{n:wn});
  const canOpen=!!(topW&&(topW.id||topW.number))&&!data?.cached;
  const wTip=topW?(wn===1?I18.t('ui.openWorkerTab')+(topW.number?' (#'+topW.number+' '+topW.title+')':''):I18.t('ui.openMostRecentWorker')+(topW.number?' (#'+topW.number+' '+topW.title+')':'')+' · '+now):now;
  parts.push('<span class="ses-k">'+sessDot(a.held===wn)+'<button type="button" class="sl" data-act="worker" data-id="'+safe(topW?.id||'')+'" data-bot="'+safe(id)+'" data-number="'+(topW?.number||0)+'" title="'+safe(wTip)+'"'+(canOpen?'':' disabled')+' aria-label="'+safe(w.say)+'">'+(I18.lang==='en'?safe(w.main).replace(/Worker(s?)$/,'W<i class="wx">or</i><i class="wy">k</i><i class="wx">e</i><i class="wy">r$1</i>'):safe(w.main))+plusHtml(w)+'</button></span>');
 }
 return parts.length?'<span class="ses">'+parts.join('<span class="ses-sep" aria-hidden="true">|</span>')+'</span>':'';
}
// The one attention mark of a cell, most urgent first (0.9.0: capitalized status words matching Chat/Workers/IDLE).
function attentionOf(id){
 const c=st?.byBot[id]?.counts;if(!c)return null;
 const n=(k,one,many)=>c[k]?{n:c[k],text:c[k]+' '+(c[k]===1?one:many)}:null;
 const fails=(st.attention||[]).filter(w=>w.bot===id),word=fails.length&&fails.every(w=>w.status===fails[0].status)?{Failed:I18.status('Failed'),Abandoned:I18.t('event.Abandoned'),Unconfirmed:I18.t('event.Unconfirmed')}[fails[0].status]:I18.t('ui.needCheck');
 const list=[
  c.attention&&{k:'attention',mark:'✕',text:c.attention+' '+word,tip:fails.map(w=>'#'+w.number+' '+w.title+' · '+I18.status(w.status)).join('\n')},
  !isHub(id)&&c.decisions>(c.handed||0)&&(d=>({k:'decision',mark:'◆',n:d,text:I18.lang==='en'?d+' '+(d===1?I18.t('ui.decision'):I18.t('ui.decisions')):I18.count('decision',d)}))(c.decisions-(c.handed||0)),
  !isHub(id)&&c.handed&&{k:'handed',mark:'◌',n:c.handed,text:I18.t('answer.count',{n:c.handed}),tip:I18.t('answer.wait',{n:c.handed,a:nameOf(id)})},
  n('blocked',I18.t('work.list.blocked'),I18.t('work.list.blocked'))&&{k:'blocked',mark:'■',...n('blocked',I18.t('work.list.blocked'),I18.t('work.list.blocked'))},
  n('replies',I18.t('ui.noReply2'),I18.t('ui.noReply2'))&&{k:'reply',mark:'?',...n('replies',I18.t('ui.noReply2'),I18.t('ui.noReply2'))},
  n('waiting',I18.t('work.wait.none'),I18.t('work.wait.none'))&&{k:'waiting',mark:'○',...n('waiting',I18.t('work.wait.none'),I18.t('work.wait.none'))},
  n('scheduled',I18.t('work.sections.scheduled'),I18.t('work.sections.scheduled'))&&{k:'scheduled',mark:'◷',...n('scheduled',I18.t('work.sections.scheduled'),I18.t('work.sections.scheduled'))}].filter(Boolean);
 return list[0]||null;
}
// 0.8.9: what clicking a card's attention badge opens (1 item -> open item in Orca; else detail panel at that section).
function attentionTarget(id,a){
 if(!a||!st)return null;
 const mine=list=>(st[list]||[]).filter(x=>x.bot===id);
 if(a.k==='attention'){
  const list=mine('attention');
  if(list.length===1&&list[0].number&&!data?.cached)return {act:'item',number:list[0].number,tip:I18.t('ui.openNTitleInOrca',{n:list[0].number,title:list[0].title}),aria:a.text+' · '+I18.t('ui.openNInOrca',{n:list[0].number})};
  return {act:'detail',target:'attention',tip:(a.tip||a.text)+' · '+I18.t('ui.openDetails')+'',aria:a.text+' · '+I18.t('ui.openDetails')+''};
 }
 if(a.k==='handed')return {act:'detail',target:'attention',tip:a.tip+' · '+I18.t('ui.openDetails')+'',aria:a.tip+' · '+I18.t('ui.openDetails')+''};
 if(a.k==='decision'){
  const list=mine('decisions').filter(x=>x.answer!=='sent');
  if(list.length===1&&list[0].number&&!data?.cached)return {act:'item',number:list[0].number,tip:I18.t('ui.openNTitleInOrca',{n:list[0].number,title:list[0].title}),aria:a.text+' · '+I18.t('ui.openNInOrca',{n:list[0].number})};
  return {act:'detail',target:'attention',tip:a.text+' · '+I18.t('ui.openDetails')+'',aria:a.text+' · '+I18.t('ui.openDetails')+''};
 }
 if(a.k==='blocked'){
  const list=mine('blocked');
  if(list.length===1&&list[0].number&&!data?.cached)return {act:'item',number:list[0].number,tip:I18.t('ui.openNTitleInOrca',{n:list[0].number,title:list[0].title}),aria:a.text+' · '+I18.t('ui.openNInOrca',{n:list[0].number})};
  return {act:'detail',target:'attention',tip:a.text+' · '+I18.t('ui.openDetails')+'',aria:a.text+' · '+I18.t('ui.openDetails')+''};
 }
 if(a.k==='reply'){
  const list=mine('replies');
  if(list.length===1&&list[0].number&&!data?.cached)return {act:'item',number:list[0].number,tip:I18.t('ui.openNTitleInOrca',{n:list[0].number,title:list[0].title}),aria:a.text+' · '+I18.t('ui.openNInOrca',{n:list[0].number})};
  return {act:'detail',target:list.length===1?list[0].key:'attention',tip:a.text+' · '+I18.t('ui.openDetails')+'',aria:a.text+' · '+I18.t('ui.openDetails')+''};
 }
 if(a.k==='waiting'||a.k==='scheduled'){
  const list=mine(a.k==='waiting'?'waiting':'scheduled');
  if(list.length===1&&list[0].number&&!data?.cached)return {act:'item',number:list[0].number,tip:I18.t('ui.openNTitleInOrca',{n:list[0].number,title:list[0].title}),aria:a.text+' · '+I18.t('ui.openNInOrca',{n:list[0].number})};
  return {act:'detail',target:'queue',tip:a.text+' · '+I18.t('ui.openQueueInDetails')+'',aria:a.text+' · '+I18.t('ui.openQueue')+''};
 }
 return null;
}
// "N done today": work this bot finished in the last 24 h (the same rows as Activity's Completed tab).
// Chats that only changed are activity, not done work.
function doneToday(id){
 const now=Date.now(),n=(st?.completed||[]).filter(w=>w.bot===id&&(!w.at||now-w.at<DAY)).length;
 return {n,parts:I18.count('finished',n)};
}
function paintCard(box){
 const id=box.dataset.bot;if(id==='ME')return paintMe(box);
 const b=st?.byBot[id];if(!b)return;
 for(const c of [...box.classList])if(c.startsWith('st-'))box.classList.remove(c);
 box.classList.add('st-'+b.state);box.classList.toggle('active',!!b.active);box.classList.toggle('idle',!b.active&&!b.remote);box.classList.toggle('remote',!!b.remote&&!b.active);
 // The name can change while the card stays (0.15.8); map3d.js measures it again.
 const nm=box.querySelector('.name'),face=box.querySelector('.face'),full=fullBotName(id),said=full&&full!==nameOf(id)?full:'';
 if(nm.textContent!==nameOf(id))nm.textContent=nameOf(id);if(face.title!==said)face.title=said;
 const a=attentionOf(id),att=box.querySelector('.att'),tgt=attentionTarget(id,a);
 // 0.8.0/0.8.9/0.9.0: the mark, its count, then its words; wrap count+word in .att-t so inline-flex on .att
 // never collapses the leading space before the status word ("1 Waiting", not "1Waiting").
 const sp=a?String(a.text).match(/^(\d+)(\s.*)$/):null;
 const ah=a?'<span class="am" aria-hidden="true">'+a.mark+'</span>'+(sp?'<span class="att-t"><span class="an">'+sp[1]+'</span><span class="aw">'+safe(sp[2])+'</span></span>':safe(a.text)):'';
 att.hidden=!a;
 if(att.innerHTML!==ah||att.dataset.kind!==(a?.k||'')){
  att.innerHTML=ah;att.className='att'+(a?' k-'+a.k:'');att.dataset.kind=a?.k||'';
 }
 att.title=tgt?tgt.tip:(a?(a.tip||a.text):'');
 if(a)att.setAttribute('aria-label',tgt?tgt.aria:a.text);else att.removeAttribute('aria-label');
 const sht=box.querySelector('.shared-tag');if(sht){sht.hidden=!!a;sht.textContent=projectShort('shared')}
 // Row 2 (.cr3): when running, live sessions ("● Chat | ● 1 Worker"); when remote, "Last seen ..."; when idle, "IDLE".
 const d=doneToday(id);
 const stateHtml=b.active?activeSessHtml(b.active,id):b.remote?'<span class="seen-l">'+safe(lastSeenText(b.remote))+'</span>':'<span class="idle-l">'+(b.unread?T.notRead:I18.t('ui.idle2'))+'</span>';
 const h=stateHtml+
  (d.n?'<button type="button" class="today" data-act="bot" data-bot="'+safe(id)+'" data-target="activity" title="'+safe(I18.t('ui.aInTheLast24HPress',{a:d.parts}))+'" aria-label="'+safe(I18.t('ui.nDoneTodayA',{n:d.n,a:d.parts}))+'">'+d.n+'<span class="w"> '+I18.t('ui.done')+'</span><span class="w2"> '+I18.t('ui.today2')+'</span></button>':'');
 const r3=box.querySelector('.cr3');if(r3&&r3.dataset.h!==h){r3.innerHTML=h;r3.dataset.h=h}
 const stateWord=b.active?''+I18.t('ui.active')+' · '+activeWords(b.active,id):b.remote?lastSeenText(b.remote):b.unread?T.notRead:U_STR.idle;
 box.querySelector('.face').setAttribute('aria-label',nameOf(id)+(isHub(id)?', '+I18.t('ui.coordinator')+'':'')+', '+stateWord+(a?'. '+a.text:''));
}
// Its open chats (Home first; the one that works first) and its workers of the last 24 h.
const DAY=86400000;

function chatsOf(id){
 const list=(data?.chats?.[id]||[]).map(([token,title,home,at],i)=>({token,title,home,at:at||0,working:false,automatic:data.chatSummary?.[id]?.automated?.includes(i)})),off=waitsForLine(id);
 const busyToks=new Set(!off&&Array.isArray(data?.busyChats?.[id])?data.busyChats[id]:[]),rest=[],extra=[],bNames=botNamesFor(id),only=list.length===1?list[0]:null;
 const other=title=>extra.push({token:null,title,home:false,at:0,working:true,agent:true});
 // 0.15.5: a working pane names its chat. One that does not goes by its title, as in older snapshots; with no title either it
 // is some chat of the bot, never taken for Home's unless that is the only one.
 for(const p of panes.values())if(!off&&p.bot===id&&p.working){if(p.chat&&list.some(c=>c.token===p.chat))busyToks.add(p.chat);else rest.push(p)}
 for(const c of list)if(c.token&&busyToks.has(c.token))c.working=true;
 for(const p of rest){
  const t=p.title||'';if(!t||p.chat)continue;
  const same=list.filter(c=>c.home?bNames.includes(t)||t==='Home':c.title&&c.title===t),c=same.length===1?same[0]:null;
  if(c)c.working=true;else other(t);
 }
 const working=()=>list.filter(c=>c.working).length+extra.length;
 for(let k=working();k<busyToks.size;k++)other(I18.t('ui.chat2')+(k+1));
 if(!working()&&(rest.length||st?.byBot[id]?.active?.chat)){if(only&&!rest.some(p=>p.chat)){only.working=true;only.inferred=true}else other(I18.t('ui.aChat'))}
 return extra.concat(list).sort((a,b)=>Number(b.working)-Number(a.working)||(b.at||0)-(a.at||0)||Number(b.home)-Number(a.home));
}
function workersOf(id){
 if(!st)return [];
 const m=l=>l.filter(w=>w.bot===id);
 return [...m(st.active).map(w=>({...w,k:'run'})),...m(st.attention).map(w=>({...w,k:'fail'})),...m(st.completed).map(w=>({...w,k:'done'})),...m(st.stopped).map(w=>({...w,k:'done'}))];
}
function livePips(id){
 const now=Date.now(),chats=chatsOf(id).filter(c=>c.working||c.at&&now-c.at<DAY),ws=workersOf(id);
 return {chats,ws};
}
// ---- Bots map: panel-map.js fills it, map3d.js shows it ----
let hoverBot=null,hoverWorkKey=null,hoverEdge=null; // written by setHover() only
function mapThemeChanged(){botMap?.theme()}
// ---- Reflow: every width-dependent layout follows its container ----
const nextFrame=f=>{let done=false;const go=()=>{if(done)return;done=true;cancelAnimationFrame(r);clearTimeout(t);f()};const r=requestAnimationFrame(go),t=setTimeout(go,120)};
let reflowQueued=false;
function reflow(){
 if(reflowQueued)return;
 reflowQueued=true;
 nextFrame(()=>{reflowQueued=false;indicator();
  if(!data)return;
  if(ui.tab==='map')fitMap();
  else fitChains();
  syncBreath();
 });
}
const sizes=new ResizeObserver(()=>{if(booted)reflow()});
for(const el of [$('.views'),nowEl,detail])sizes.observe(el);

// ---- Hover ----
// What the pointer or the keyboard is on: a bot (its card or its hover card), a chip of the work strip, or
// a line. Changed only here, and what follows a change is drawn here: the hover card goes or stays, the
// line's tooltip, the strip's crumb, and the emphasis on the map. Only the fields given change; a line and
// a bot end each other, and a chip ends a line. quiet: the caller draws the map itself.
function setHover(next,quiet=false){
 const was={bot:hoverBot,work:hoverWorkKey,edge:hoverEdge},now={...was,...next};
 if(next.edge)now.bot=null;else if(next.bot||next.work)now.edge=null;
 hoverBot=now.bot;hoverWorkKey=now.work;hoverEdge=now.edge;
 const chip=now.work!==was.work;
 if(chip&&now.work)hidePeek();else if(next.edge&&was.bot)peekAway();
 if(now.edge!==was.edge)drawEdgeTip();
 if(chip)updateWorkCrumb();
 if(!quiet&&(chip||now.bot!==was.bot||now.edge?.key!==was.edge?.key))trace();
}
// What is strong while the rest steps back, first match wins: the chip's work, the bot, the line, then the
// bot whose details are open. The map and the tooltip ask here.
function emphasis(){
 const onMap=ui.tab==='map',t=onMap&&hoverWorkKey?taskByKey(hoverWorkKey):null;
 if(t){const tr=workTrace(t,data?.bots||[]);return {kind:'work',bots:tr.bots,edges:tr.edges,steps:tr.steps}}
 if(hoverBot)return {kind:'bot',bot:hoverBot};
 if(hoverEdge&&onMap)return {kind:'edge',bots:[hoverEdge.a,hoverEdge.b],edges:[hoverEdge.key]};
 return onMap&&ui.selected?{kind:'bot',bot:ui.selected}:null;
}
function trace(){const f=emphasis();botMap?.focus(f?.bot||f,ui.tab==='map'&&ui.selected||null)}
addEventListener('resize',()=>{if(!booted||ui.tab!=='map'||!data)return;fitMap();if(!peek.hidden&&peekBot)refreshPeek(true)});
// ---- 0.8.9: compact one-row Active Work strip above the map (replaces the single-message #exchange bar) ----
const workStrip=$('#work-strip');
const WS_ICON={decision:'◆',attention:'✕',blocked:'■',running:'●',reply:'?',waiting:'○'};
function workStatusLabel(t){
 const now=Date.now();
 let ref=t.lastAt||null;
 if(t.wait)ref=t.wait;
 else if(t.state==='running'){const starts=(t.runs||[]).filter(r=>r.status==='In progress'&&r.start).map(r=>r.start);if(starts.length)ref=Math.min(...starts)}
 else if(t.since)ref=t.since;
 const dur=ref?span(Math.max(0,Math.round((now-ref)/60000))):'';
 if(t.answer)return T.answerLabel[t.answer];
 const word=t.state==='decision'?I18.t('needs.decision'):t.state==='attention'?t.label:t.wait?T.held:stateWord(t.state)||t.label;
 return dur&&dur!==I18.t('time.now')?word+' '+dur:word;
}
function updateWorkCrumb(){
 const crumb=workStrip?.querySelector('.ws-crumb');if(!crumb)return;
 const t=hoverWorkKey?taskByKey(hoverWorkKey):null;
 for(const c of workStrip.querySelectorAll('.ws-chip'))c.classList.toggle('on',c.dataset.workKey===hoverWorkKey);
 if(!t){crumb.hidden=true;crumb.classList.remove('float');crumb.innerHTML='';return}
 const tr=workTrace(t,data?.bots||[]);
 const trail=tr.bots.map(id=>id==='ME'?meName():nameOf(id)).join(' › ');
 const status=workStatusLabel(t);
 crumb.innerHTML='<b>'+safe(trail)+'</b> · '+safe(status);
 crumb.title=trail+' · '+status;
 crumb.hidden=false;
 const chips=workStrip.querySelector('.ws-chips');
 const avail=workStrip.clientWidth-(chips?chips.scrollWidth:0)-16;
 crumb.classList.toggle('float',avail<220);
}
// The keyboard focus stays on the same item's chip when the strip is drawn again (and the row where it was scrolled).
// Its item is gone: on the strip itself, so Enter opens nothing else and Tab goes on from there.
let stripDrawing=false;
if(workStrip)holdPresses(workStrip);
function fillWorkStrip(html){
 const a=document.activeElement,had=workStrip.contains(a),key=a?.dataset?.workKey,x=workStrip.querySelector('.ws-chips')?.scrollLeft||0;
 stripDrawing=true;workStrip.innerHTML=html;stripDrawing=false;
 workStrip.querySelector('.ws-chips')?.scrollTo(x,0);
 if(!had||!html)return;
 const to=[...workStrip.querySelectorAll('.ws-chip')].find(c=>c.dataset.workKey===key);
 if(!to)workStrip.tabIndex=-1;
 (to||workStrip).focus({preventScroll:true});
}
function drawWorkStrip(){
 if(!workStrip||held(workStrip,drawWorkStrip))return;
 const sc=projectScope(st,ui.project);
 const list=activeWorkTasks(sc?.tasks||[],5);
 if(!list.length){
  // 0.10.2: an empty strip keeps its one-row height (invisible), so the map does not move.
  workStrip.hidden=false;workStrip.classList.add('empty');workStrip.setAttribute('aria-hidden','true');fillWorkStrip('');workStrip.dataset.sig='';
  setHover({work:null});
  return;
 }
 if(hoverWorkKey&&!list.some(t=>t.key===hoverWorkKey))setHover({work:null},true);
 workStrip.hidden=false;workStrip.classList.remove('empty');workStrip.removeAttribute('aria-hidden');
 const chipsHtml=list.map(t=>{
  const ic=t.answer==='sent'?'◌':WS_ICON[t.state]||'·';
  const sh=data?.meta&&isSharedBot(t.bot);
  return '<button type="button" class="ws-chip'+(t.key===hoverWorkKey?' on':'')+'" data-act="item" data-bot="'+safe(t.bot)+'" data-number="'+t.number+'" data-work-key="'+safe(t.key)+'" title="'+safe((sh?projectShort('shared')+' · ':'')+t.title+' · '+workStatusLabel(t)+' · '+I18.t('ui.openNInOrca',{n:t.number}))+'"'+(data?.cached?' disabled':'')+'>'+
   '<span class="ws-ic s-'+safe(t.answer==='sent'?'handed':t.state)+(t.wait?' held':'')+'" aria-hidden="true">'+ic+'</span><span class="ws-t">'+safe(t.title)+'</span>'+(sh?'<span class="ws-sh">'+safe(projectShort('shared'))+'</span>':'')+'</button>';
 }).join('');
 const sig=ui.project+'|'+list.map(t=>t.key+':'+t.state+':'+(t.answer||'')+':'+(t.wait?1:'')+':'+t.title+':'+(data?.cached?1:0)).join('|');
 if(workStrip.dataset.sig!==sig){
  workStrip.dataset.sig=sig;
  fillWorkStrip('<div class="ws-chips" data-n="'+list.length+'">'+chipsHtml+'</div><div class="ws-crumb" id="ws-crumb" hidden></div>');
 }
 updateWorkCrumb();
}
workStrip?.addEventListener('pointerover',e=>{
 if(!booted)return;
 const c=e.target.closest?.('.ws-chip');if(!c)return;
 if(hoverWorkKey!==c.dataset.workKey)setHover({work:c.dataset.workKey});
});
workStrip?.addEventListener('pointerleave',()=>{if(booted)setHover({work:null})});
workStrip?.addEventListener('focusin',e=>{
 if(!booted)return;
 const c=e.target.closest?.('.ws-chip');if(!c)return;
 if(hoverWorkKey!==c.dataset.workKey)setHover({work:c.dataset.workKey});
});
workStrip?.addEventListener('focusout',e=>{
 if(!booted)return;
 if(!stripDrawing&&!workStrip.contains(e.relatedTarget))setHover({work:null});
});

// ---- 0.8.9: line hover tooltip + click to open pair-filtered Activity ----
const decWords=d=>{const s=d.filter(x=>x.answer==='sent').length,n=d.length-s;return [n&&I18.count('waiting',n),s&&I18.count('pending',s)].filter(Boolean).join(' · ')};
const edgeTip=document.createElement('div');edgeTip.className='edge-tip';edgeTip.id='edge-tip';edgeTip.setAttribute('role','tooltip');edgeTip.hidden=true;
function pairSummary(a,b){
 const key=[a,b].sort().join('|');
 const edge=window.BotState.mapEdges(data?.bots||[],flows,st?.decisions||[],Date.now(),0).find(p=>p.key===key);
 const msgs=(edge?.events||[]).filter(e=>!e.decision).sort((x,y)=>(y.time||0)-(x.time||0));
 const decs=(edge?.events||[]).filter(e=>e.decision);
 const openQ=(st?.replies||[]).filter(r=>(r.bot===a&&r.peer===b)||(r.bot===b&&r.peer===a)).sort((x,y)=>(y.since||0)-(x.since||0))[0]||null;
 return {msgs,decs,openQ,latest:msgs[0]||decs[0]||null};
}
const clip80=s=>{const t=String(s||'').replace(/\s+/g,' ').trim();return t.length>80?t.slice(0,80).trimEnd()+'…':t};
const farName=id=>{const p=pageOf(id);return p&&p!=='shared'&&ui.project!=='all'&&p!==ui.project?projectShort(p)+' '+nameOf(id):nameOf(id)};
function drawEdgeTip(){
 if(!data||emphasis()?.kind!=='edge'){edgeTip.hidden=true;return}
 const {a,b,x,y}=hoverEdge;
 // 0.10.2: a bot of the project not shown is named with its project ("Shop Manager").
 const whoName=id=>id==='ME'?meName():farName(id);
 const {msgs,decs,openQ,latest}=pairSummary(a,b);
 if(!latest){edgeTip.hidden=true;return}
 const isOwner=a==='ME'||b==='ME';
 const bot=isOwner?(a==='ME'?b:a):null;
 const pair=whoName(a)+' ↔ '+whoName(b);
 let head='',html='';
 if(isOwner&&msgs.length){
  const m=Math.max(0,Math.round((Date.now()-(latest.time||Date.now()))/60000)),t=span(m);
  head='<strong>'+safe(ownerText('arrow',ownerName(),farName(bot)))+'</strong> · '+I18.count('prompt',msgs.length)+' · '+safe(past(t));
  html='<div class="et-h">'+head+'</div>';
  const snippet=clip80(latest.title||latest.body||'');
  if(snippet)html+='<div class="et-s">'+safe(ownerText('arrow',ownerName(),farName(bot))+': '+snippet)+'</div>';
  if(decs.length)html+='<div class="et-q dec"><span class="et-qm" aria-hidden="true">◆</span><span>'+decWords(decs)+(decs[0]?.title?': '+safe(decs[0].title):'')+'</span></div>';
 }else{
  if(msgs.length){
   const m=Math.max(0,Math.round((Date.now()-(latest.time||Date.now()))/60000)),t=span(m);
   head='<strong>'+safe(pair)+'</strong> · '+I18.count('message',msgs.length)+' · '+safe(past(t));
  }else{
   head='<strong>'+safe(pair)+'</strong> · '+decWords(decs);
  }
  html='<div class="et-h">'+head+'</div>';
  if(latest.title)html+='<div class="et-s">'+safe(latest.title)+'</div>';
  if(openQ)html+='<div class="et-q"><span class="et-qm" aria-hidden="true">?</span><span>'+safe(I18.t('question.open',{a:openQ.title||I18.t('state.reply')}))+'</span></div>';
 }
 edgeTip.innerHTML=html;edgeTip.dataset.edge=hoverEdge.key;
 const mv=$('#mapview');
 if(edgeTip.parentNode!==mv)mv.append(edgeTip);
 edgeTip.hidden=false;
 const mvr=mv.getBoundingClientRect(),tw=edgeTip.offsetWidth,th=edgeTip.offsetHeight;
 const left=clampN(x+14,6,mvr.width-tw-6),top=clampN(y-th-10<6?y+14:y-th-10,6,Math.max(6,mvr.height-th-6));
 edgeTip.style.left=Math.round(left)+'px';edgeTip.style.top=Math.round(top)+'px';
}
function openEdgeActivity(info){
 if(!info)return;
 const {a,b,key}=info;
 if(a==='ME'||b==='ME'){
  const bot=a==='ME'?b:a;
  if(info.decision)return openDetail(bot,'attention','edge:'+key);
  return openDetail(bot,'activity','edge:'+key,{pair:'ME'});
 }
 const primary=(ui.selected===a||ui.selected===b)?ui.selected:a;
 const peer=primary===a?b:a;
 openDetail(primary,'activity','edge:'+key,{pair:peer});
}
function paintSelection(){
 const sel=ui.tab==='map'?ui.selected:null;
 map.querySelectorAll('.node[data-bot]').forEach(el=>{
  const on=el.dataset.bot===sel;el.classList.toggle('sel',on);
  el.querySelector('.face')?.setAttribute('aria-expanded',String(on));
 });
 trace();
}
// Messages on their way and when a card shows work: panel-arrival.js.
// New message rows flash once (800 ms); a saved map turned fresh fades only the rows that changed.
function markNew(){
 if(still())return;
 for(const k of newKeys)document.querySelectorAll('[data-key="'+CSS.escape(k)+'"]').forEach(el=>{el.classList.add('newrow');setTimeout(()=>el.classList.remove('newrow'),800)});
 newKeys=new Set();
}
let cachedRows=null;
function rowSigs(){const m=new Map();document.querySelectorAll('#now [data-key]').forEach(el=>m.set(el.dataset.key,el.textContent));return m}

// ---- Drawing everything, keeping focus, scroll and folds ----
function keep(draw){
 const a=document.activeElement,li=a?.closest?.('[data-key]'),sec=a?.closest?.('[data-sec]');
 const fk=li?li.dataset.key+'|'+(a.dataset.act||''):a?.classList?.contains('fold')||a?.classList?.contains('more')?'sec:'+sec?.dataset.sec+'|'+a.dataset.act:a?.classList?.contains('sum')?'sum:'+a.dataset.sec:null;
 const dTop=dBody.scrollTop,y=scrollY,inDetail=detail.contains(a),restore=ui.selected&&detailChats.remember();
 draw();
 dBody.scrollTop=dTop;if(scrollY!==y)scrollTo(0,y);
 if(restore){restore();if(inDetail)return}
 if(!fk||document.activeElement!==document.body&&document.activeElement!==null&&document.activeElement!==a&&document.contains(a))return;
 if(document.contains(a)||a?.matches?.('.opt'))return;
 const [k,act]=fk.split('|');
 let el=null;
 if(k.startsWith('sec:'))el=document.querySelector('[data-sec="'+CSS.escape(k.slice(4))+'"] [data-act="'+act+'"]');
 else if(k.startsWith('sum:'))el=document.querySelector('.sum[data-sec="'+CSS.escape(k.slice(4))+'"]');
 else el=document.querySelector('[data-key="'+CSS.escape(k)+'"] [data-act="'+(act||'go')+'"]')||document.querySelector('[data-key="'+CSS.escape(k)+'"] [data-nav]');
 el?.focus({preventScroll:true});
}
// 0.6.2: every breathing thing (cell borders, dots, Work row accents) starts at the timeline's zero,
// so they all breathe in one phase however late each one appeared.
const BREATH=new Set(['breathe','pulse','accent','ans-spin']);
function syncBreath(){if(still())return;for(const a of document.getAnimations?.()||[])if(BREATH.has(a.animationName)&&a.startTime!==0)try{a.startTime=0}catch{}}
// 0.15.8: the Work list is drawn only while it shows. What changed meanwhile is simply there when the tab opens (tabTo draws it):
// no row flashes for old news.
function drawWork(){dayView.sync();if(ui.tab==='now')drawNow();else{nowDrawnKey='';lastSigs=lastCounts=null;drawSelf()}}
let lateRender=false; // news came in while the panel was hidden
function render(){
 if(!data)return;
 derive();if(pruneAnswers())derive();
 if(usageData&&usageNames!==namesSig())drawUsage(); // names came after Usage was drawn (a renamed bot is one row)
 layoutMode();
 // 0.8.3: the buttons and the shown view never disagree with ui.tab (see tabTo).
 if(!tabsAgree(ui.tab))tabTo(ui.tab);
 keep(()=>{drawWork();if(ui.tab==='map')drawMap();if(ui.selected)drawDetail();else detail.classList.toggle('empty',!ui.setup)});
 drawTabs();markNew();syncBreath();
 if(!peek.hidden&&peekBot&&ui.tab==='map')refreshPeek();
}
// The panel's own width (Orca's side panel opening, a window resize): the layout mode first (beside
// or full switch), then the same reflow as any container change.
let lastWidth=0,resizeFrame=false;new ResizeObserver(()=>{
 if(!booted||resizeFrame)return;
 resizeFrame=true;nextFrame(()=>{resizeFrame=false;indicator();
  const w=$('#app').clientWidth;if(data&&w!==lastWidth){lastWidth=w;const before=document.body.classList.contains('wide');layoutMode();
   if(before!==document.body.classList.contains('wide'))render();else reflow()}
  if(!peek.hidden&&peekBot&&ui.tab==='map')refreshPeek(true)});
}).observe($('#app'));

// 0.10.4: between two widths the content keeps its size while the window changes, so the root's width says when
// the free space beside it does (and a scrollbar that comes or goes). Same frame, before it paints.
let rootW=0;try{new ResizeObserver(()=>{
 if(!booted)return;
 const w=document.documentElement.clientWidth;if(!data||!w||w===rootW)return;rootW=w;
 const was=beside();layoutMode();
 if(ui.tab==='map'&&was===beside()&&!detailAnim)syncBleed();else if(was!==beside())reflow();
}).observe(document.documentElement)}catch{}

// ---- Status lines ----
let liveInfo=null,sourceInfo=null,sourceText=I18.t('ui.readingFromChecking'),stampText='';
// One quiet status in the header ("Live · 00:41"); the full update time and the source in its tooltip.
function statusTip(){$('#live').title=[stampText,sourceText].filter(Boolean).join('\n')}
const isLive=()=>!!liveInfo&&liveInfo.mode!=='polling';
// The version beside the lockup: only what the worker read from orca-plugin.json, never a copy here.
function showVersion(v){
 if(typeof v!=='string'||!/^\d+\.\d+\.\d+/.test(v))return;
 const el=$('#ver');
 el.textContent=v;el.title=fill(T.versionTip,{v});$('#brand').setAttribute('aria-label',T.lockup+' '+v);
}
$('#brand').setAttribute('aria-label',T.lockup);
function sourceLine(info){
 if(!info)return;
 showVersion(info.version||$('#ver').textContent);
 if(info.live)liveInfo=info.live;
 if(info.source!==undefined)sourceInfo=info.source;
 const s=sourceInfo,l=liveInfo;
 const why=l?.reason?(['partial','slow'].includes(l.reason)?I18.t('live.'+l.reason):l.reason):'';
 const mode=l?' · '+(I18.t('live.'+l.mode)||l.label)+(why?l.mode==='polling'?' ('+why+')':' · '+why:''):'';
 // Polling has no way to read only the workers that changed: their states come with the 60 s read.
 const workersNote=l&&l.mode==='polling'?' · '+I18.t('ui.workersEvery60S')+'':'';
 sourceText=s?I18.t('ui.readingFrom')+(s.origin==='local'&&s.name==='this Orca'?I18.t('live.local'):s.name)+(s.origin==='auto'?' ('+I18.t('ui.auto')+')':s.origin==='setting'?' ('+I18.t('ui.setting')+')':'')+mode+workersNote+(s.note?' · '+s.note:''):I18.t('ui.readingFromChecking');
 const lv=$('#live');lv.classList.toggle('on',isLive());lv.querySelector('.lv').textContent=isLive()?I18.t('ui.live'):l?I18.t('ui.polling'):I18.t('ui.checking');
 statusTip();
 // A saved map from another Orca is not this one's: drop it.
 if(data?.cached&&s&&data.savedSource&&data.savedSource!==s.name){data=null;skeleton()}
 if('lastError' in info)lastErrorCode=info.lastError;
 const le=lastErrorCode?I18.t('ui.lastError')+(lastErrorCode==='missingCommand'?I18.t('live.missing'):lastErrorCode):'';
 if(le!==lastErrorText){lastErrorText=le;drawNotices()}
}
// Orca takes only so much in one answer: what the worker left out of it (fit.mjs), {tasks|messages: [shown, all]}.
const partLine=p=>I18.t('work.partOf',{list:Object.entries(p).map(([k,[n,all]])=>I18.t('part.'+k,{n:I18.number(n),m:I18.number(all)})||I18.number(n)+' / '+I18.number(all)).join(', ')});
// error: the last read failed; said until one works.
let syncFailed=false;
function freshness(error=syncFailed){
 syncFailed=error;
 const outdated=error&&data&&!data.cached&&Date.now()-data.at>=1800000;
 const m=data?Math.max(0,Math.round((Date.now()-(data.savedAt||data.at))/60000)):0;
 const at=data?data.savedAt||data.at:0,hm=at?formatTime(at):'';
 $('#stamp').textContent=' · '+(!data?I18.t('sync.none'):data.cached?I18.t('sync.map',{t:past(span(m))}):hm);
 stampText=!data?I18.t('ui.noSuccessfulSync'):data.cached?I18.t('sync.saved',{t:dateLabel(at)+' '+tzLabel(at)}):I18.t('sync.last',{t:dateLabel(data.at)+' '+tzLabel(data.at)});
 statusTip();
 // A warning starts with its bot's Orca name ("web.dev #7 · …"): said with the name on its card, and only where that bot shows. On All two may have the same name: with its project.
 const named=(data?.bots||[]).map(id=>({id,name:data.meta?.[id]?.name||id,page:pageOf(id)})).sort((a,b)=>b.name.length-a.name.length),warns=[];
 for(const raw of data?.warnings||[]){
  if(raw&&typeof raw==='object'){
   const match=named.find(m=>m.name===raw.bot);
   if(match&&!onPage(match.id))continue;
   const bot=match?(ui.project==='all'&&match.page&&match.page!=='shared'?projectShort(match.page)+' ':'')+nameOf(match.id):raw.bot;
   const at=raw.at?window.BotState.formatMonthDayTime(raw.at)+' '+tzLabel(raw.at):'';
   const message=I18.warning({...raw,bot,at});
   if(message)warns.push(message);
   continue;
  }
  // Saved maps written before 1.2 only have a display line.
  const s=String(raw),m=named.find(m=>s.startsWith(m.name+' #')||s.startsWith(m.name+' · '));
  if(!m)warns.push(s);
  else if(onPage(m.id))warns.push((ui.project==='all'&&m.page&&m.page!=='shared'?projectShort(m.page)+' ':'')+nameOf(m.id)+s.slice(m.name.length));
 }
 noticeList=[...(error?[['err',I18.t('ui.syncFailedReloadToRetry')]]:[]),...(outdated?[['warn',I18.t('ui.dataIsOver30MinutesOld')]]:[]),...(data?.part?[['warn',partLine(data.part)]]:[]),...warns.map(w=>['warn',w])];
 drawNotices();
}
// ---- 0.10.2 notices: one fixed line under the view tabs (see .notices in panel.html) ----
// Sync failure, the worker's last error, stale data and the worker's warnings (those of the bots on the
// shown page) share it. What does not fit folds into "+N more", whose list opens over the page.
let noticeList=[],lastErrorText='',lastErrorCode='',noticeSig='';
const ntRow=$('#warning'),ntMore=$('#nt-more'),ntList=$('#nt-list');
function allNotices(){return [...(lastErrorText?[['err',lastErrorText]]:[]),...noticeList]}
function drawNotices(){
 const list=allNotices();
 const sig=list.map(n=>n.join(':')).join('|');
 if(sig!==noticeSig){
  noticeSig=sig;
  ntRow.innerHTML=list.map(([k,t])=>'<span class="nt nt-'+k+'" title="'+safe(t)+'">'+safe(t)+'</span>').join('');
  ntList.innerHTML=list.map(([k,t])=>'<div class="nt-i nt-'+k+'" role="listitem">'+safe(t)+'</div>').join('');
  if(!list.length)openNotices(false);
 }
 fitNotices();
}
function fitNotices(){
 const items=[...ntRow.children];
 for(const el of items)el.hidden=false;
 ntMore.hidden=true;
 introWidth(false);
 if(!items.length)return;
 const box=$('#notices').clientWidth-introWidth(true);
 // Hide from the end until the rest fits beside "+N more" (the first notice may still ellipsize).
 const moreW=n=>{ntMore.hidden=false;ntMore.textContent=fill(T.moreButton,{n});return ntMore.offsetWidth+8};
 let hidden=0;
 ntRow.classList.add('measuring');
 const fits=()=>ntRow.scrollWidth<=box-(hidden?moreW(hidden):0);
 for(let i=items.length-1;i>0&&!fits();i--){items[i].hidden=true;hidden++}
 ntRow.classList.remove('measuring');
 const cut=items[0].scrollWidth>items[0].clientWidth+1;
 if(hidden||cut){ntMore.hidden=false;ntMore.textContent=hidden?fill(T.moreButton,{n:hidden}):I18.t('work.contextMore');ntMore.title=I18.t('allNotices',{n:items.length})}
 else ntMore.hidden=true;
}
// On a new install, until it is closed or a choice is made (prefsView.intro, as the note in the Usage card): what is read, and the
// way to change it, on the first screen. It uses the line that is always there, so nothing moves. Beside notices in a narrow panel it keeps only its button.
const ntIntro=$('#nt-intro');
function introWidth(beside){
 if(ntIntro.hidden)return 0;
 const say=ntIntro.querySelector('.nt-say'),go=ntIntro.querySelector('.nt-go b');say.hidden=false;go.textContent=I18.t('ui.change2');if(!beside)return 0;
 if(ntIntro.offsetWidth>$('#notices').clientWidth/2){say.hidden=true;go.textContent=I18.t('ui.whatIsRead')}return ntIntro.offsetWidth+8;
}
// Closed with the keyboard, the focus goes on to the button whose menu has the same choices.
function drawIntro(){const on=prefsView.intro&&!orca.web;if(ntIntro.hidden===!on)return;if(!on&&ntIntro.contains(document.activeElement))$('#settings').focus({preventScroll:true});ntIntro.hidden=!on;fitNotices()}
$('#nt-intro-set').onclick=e=>{e.stopPropagation();openSettings('usage')};
$('#nt-intro-ok').onclick=()=>choosePref({seen:true});
function openNotices(open){
 ntList.hidden=!open;ntMore.setAttribute('aria-expanded',String(!!open));
 if(!open)return;
 // Open under "+N more": its right edge on the button's, kept inside the notice line (and the screen).
 const box=$('#notices').getBoundingClientRect(),b=ntMore.getBoundingClientRect(),w=ntList.offsetWidth;
 ntList.style.left=Math.round(clampN(b.right-box.left-w,0,Math.max(0,Math.min(box.width,document.documentElement.clientWidth-box.left)-w)))+'px';
}
ntMore.onclick=()=>openNotices(ntList.hidden);
$('#notices').addEventListener('keydown',e=>{if(e.key==='Escape'&&!ntList.hidden){e.stopPropagation();openNotices(false);ntMore.focus()}});
document.addEventListener('pointerdown',e=>{if(!ntList.hidden&&!e.target.closest?.('#notices'))openNotices(false)},true);
$('#notices').addEventListener('focusout',e=>{if(!ntList.hidden&&!$('#notices').contains(e.relatedTarget))openNotices(false)});
new ResizeObserver(()=>fitNotices()).observe($('#notices'));

// ---- First paint: the saved map (no chat tokens), else a skeleton ----
const SAVED='lastSnapshot',PANEL_MSG_MAX=60000;
const saved={
 // 0.8.2: both places are read and the newer map wins: a save Orca refuses goes to localStorage only.
 async get(){
  let a=null,b=null;
  try{if(orca.storage?.get)a=await orca.storage.get(SAVED)}catch{}
  // In a browser none is kept: Prompts Off, or taking the device off the list, could not reach it there. One of an older version goes.
  try{if(orca.web)localStorage.removeItem('bot-control.'+SAVED);else b=JSON.parse(localStorage.getItem('bot-control.'+SAVED)||'null')}catch{}
  const at=v=>v&&typeof v==='object'?+(v.savedAt||v.at)||0:-1;
  return at(b)>at(a)?b:a;
 },
 set(v){if(orca.web)return;(async()=>{try{if(orca.storage?.set&&window.BotState.byteLength(v)<PANEL_MSG_MAX){await orca.storage.set(SAVED,v);try{localStorage.removeItem('bot-control.'+SAVED)}catch{}return}}catch{}try{localStorage.setItem('bot-control.'+SAVED,JSON.stringify(v))}catch{}})()}
};
// 0.8.2: the saved map is fitted under 240 KB (Orca keeps one stored value up to 256 KiB); 0.8.3: the
// fitting is BotState.forSaving (state.js), shared with the worker, which now stores the map itself.
// A panel's message to Orca has its own budget (64 KiB), so a map saved from here only lands when it
// is that small; a bigger one goes to localStorage, as before.
const forSaving=s=>window.BotState.forSaving(s);
// Prompts are turned off: out of what is shown and out of this page's own copy of the map (the worker cleans the stored one).
const {hasPrompts,withoutPrompts}=window.BotPrefs;
function cleanCopy(){try{const k='bot-control.'+SAVED,v=JSON.parse(localStorage.getItem(k)||'null');if(hasPrompts(v))localStorage.setItem(k,JSON.stringify(withoutPrompts(v)))}catch{}}
function dropPrompts(){
 cleanCopy();if(!data)return;
 data=withoutPrompts(data);botList.changed();flows=data.flows||[];if(paneHidden())lateRender=true;else render();
}
function apply(snapshot,cached=false){
 const wasCached=!!data?.cached;
 if(wasCached&&!cached)cachedRows=rowSigs();
 data=cached?{...snapshot,cached:true}:snapshot;flows=data.flows||[];jobs=data.workers||[];
 panes.clear();for(const [bot,pane,busy,title,chat] of data.panes||[])panes.set(pane,{bot,working:busy,title:title||'',chat:chat||null});
 setOwnerName(data?.ownerName??'');takeLayout(data.layout);syncPages();formFor=null;drawSettings(); // the form is asked for with every read: a lock or a mended file has no rev of its own
  if(ui.selected&&!data.bots.includes(ui.selected)){
    ui.selected=null;ui.full=false
 }
 render();freshness(false);
 if(pendingUiRestore&&data?.bots?.length){const u=pendingUiRestore;pendingUiRestore=null;afterRestore(u)}
 if(cachedRows&&!cached&&!still()){
  // Saved map to fresh: only the rows that changed fade in.
  document.querySelectorAll('#now [data-key]').forEach(el=>{if(cachedRows.get(el.dataset.key)!==el.textContent){el.classList.add('fresh');setTimeout(()=>el.classList.remove('fresh'),250)}});
  const s=$('#stamp');s.classList.add('fresh');setTimeout(()=>s.classList.remove('fresh'),250);
 }
 cachedRows=null;
}
function skeleton(){
 tabTo(ui.tab);
 nowEl.innerHTML='<div class="summary">'+FILTERS.map(k=>'<span class="sum zero">'+metric(null,T.filters[k],false)+'</span>').join('')+'</div>'+
  '<div class="skel" style="min-height:44px;margin-bottom:8px"></div>'.repeat(3);
 map.classList.add('loading');
 $('#stamp').textContent='';
}
function restoreSnap(s){
 if(data||!s||!Array.isArray(s.bots)||!Array.isArray(s.items)||!s.layout||!s.meta||s.schema!==window.BotState.SCHEMA)return; // a map saved without projects, or by a version with other rows, is not used: the first read brings it all
 if(sourceInfo&&s.savedSource&&s.savedSource!==sourceInfo.name)return;
 apply(s,true);absorb(flows,false);
}
const withTimeout=(p,ms)=>Promise.race([Promise.resolve(p).catch(()=>null),new Promise(r=>setTimeout(()=>r(null),ms))]);
// ---- 0.8.0: the view, saved as you go ----
// Orca keeps the page while hidden (whenHidden: keep), but only as a hint: it may still close it to
// make room, after a long time hidden, or when the plugin changes, with no notice. So what the reader
// was looking at is saved as it changes (debounced) and put back on the next start: the tab, the Work
// filter, folds and "show more", the bot whose details are open with its scroll,
// each tab's page scroll, and the usage range. Traces need nothing saved: their weights come from the
// messages' own times in the saved map, so their decay simply continues.
// The editor tab (tab.js) keeps a view of its own: beside the side panel, neither puts its bot or tab into the other.
const inTab=root.dataset.surface==='tab',UI_KEY=inTab?'uiState:tab':'uiState',UI_WAIT=250,UI_TTL=12*3600000;
const uiStore={
 async get(){try{if(orca.storage?.get)return await orca.storage.get(UI_KEY)}catch{}return null},
 set(v){try{orca.storage?.set?.(UI_KEY,v)?.catch?.(()=>{})}catch{}}
};
const pageScroll={map:0,now:0};
let uiSaveT=0,uiRestoring=false,pendingUiRestore=null;
function uiSnapshot(){
 pageScroll[ui.tab]=scrollY;
 return {v:2,at:Date.now(),project:ui.project,tab:ui.tab,filter:ui.workFilter,selected:ui.selected||null,target:ui.target||null,
  detailScroll:ui.selected?dBody.scrollTop:0,scroll:{...pageScroll},usage:ui.usage||null,workerCards:!!ui.workerCards,day:!!ui.day,
  open:[...ui.open].filter(([k])=>typeof k==='string').slice(-300),shown:[...ui.shown].slice(-200),actTab:[...ui.actTab].slice(-50)};
}
function saveUi(){if(uiRestoring)return;clearTimeout(uiSaveT);uiSaveT=setTimeout(saveUiNow,400)}
function saveUiNow(){if(uiRestoring)return;clearTimeout(uiSaveT);uiStore.set(uiSnapshot())}
// Kept however long ago it was: the project, the Worker cards button, folded parts of Work and the usage range. The rest is
// where the reader was, and that is over after UI_TTL.
const isWorkFold=k=>k.startsWith('now:')&&!!secDef(k);
function restoreUi(u){
 if(u?.v!==2)u=null; // another version's: as if nothing was kept
 // The tab seen last, however long ago; 'all' the very first time, and every time when the person wants it so.
 projectTo(mapPrefs.allTab==='first'||typeof u?.project!=='string'?'all':u.project,{quiet:true}); // syncPages: only while there is such a page
 if(!u)return;
 ui.workerCards=u.workerCards===true;ui.day=u.day===true;
 if(u.usage&&typeof u.usage==='object')ui.usage=u.usage;
 if(Date.now()-(u.at||0)>UI_TTL){
  for(const [k,v] of Array.isArray(u.open)?u.open:[])if(typeof k==='string'&&isWorkFold(k))ui.open.set(k,!!v);
  drawProjectTabs();return;
 }
 if(u.tab==='map'||u.tab==='now')ui.tab=u.tab;
 if(typeof u.filter==='string'&&FILTERS.some(k=>k===u.filter))ui.workFilter=u.filter;
 for(const [k,v] of Array.isArray(u.open)?u.open:[])if(typeof k==='string')ui.open.set(k,!!v);
 for(const [k,v] of Array.isArray(u.shown)?u.shown:[])if(typeof k==='string'&&Number.isFinite(v))ui.shown.set(k,v);
 for(const [k,v] of Array.isArray(u.actTab)?u.actTab:[])if(typeof k==='string')ui.actTab.set(k,v);
 Object.assign(pageScroll,u.scroll||{});
 drawProjectTabs();
}
// After the first paint: the restored project scroll, the open bot's details (when it still exists) and page scroll.
function afterRestore(u){
 if(u?.v!==2||Date.now()-(u.at||0)>UI_TTL)return;
 if(!data?.bots?.length){pendingUiRestore=u;return}
 uiRestoring=true;
 try{
  const sel=u.selected;
  if(sel&&data.bots.includes(sel)&&wide()){openDetail(sel,u.target||null);if(u.detailScroll)dBody.scrollTop=u.detailScroll}
  const y=pageScroll[ui.tab]||0;if(y)scrollTo(0,y);
 }catch(e){console.warn('Bot Control view',e)}
 requestAnimationFrame(()=>{uiRestoring=false});
}
addEventListener('scroll',()=>{pageScroll[ui.tab]=scrollY;saveUi()},{passive:true});
document.addEventListener('click',()=>setTimeout(saveUi),true);
document.addEventListener('keyup',e=>{if(!typing(e.target))setTimeout(saveUi)},true); // what is typed into a field is no part of the view
addEventListener('pagehide',saveUiNow);
dBody.addEventListener('scroll',saveUi,{passive:true});
let loading=false,eventTimer,interval,mailTimer,mailSoon,mailLoading=false,lastStart=0,controller,reloadSoon=false;
async function load(force=false){
 if(loading||paneHidden())return;
 loading=true;lastStart=Date.now();
 controller=new AbortController();
 $('#reload').disabled=true;$('#updating').hidden=false;
 try{
  orca.plugin.request('status',{},{signal:controller.signal,timeoutMs:15000}).then(s=>{if(loading)sourceLine(s)}).catch(()=>{});
  const snapshot=await orca.plugin.request('snapshot',{force,...(!orca.web&&prefsNow.listLook==='detailed'&&prefsNow.prompts==='on'?{listLook:'detailed'}:{})},{signal:controller.signal,timeoutMs:60000});
  sourceLine(snapshot);
  if(!snapshot||snapshot.error)throw Error('Unavailable');
  $('#live').style.display=snapshot.macOnly?'none':''; // nothing is read there, so there is nothing to be live
  const first=!data||data.cached,ans=snapshot.answers;delete snapshot.answers;
  if(ans)syncAnswers(ans,true);
  if(prefsNow.listLook!=='detailed'||snapshot.promptsOff||orca.web||prefsNow.prompts!=='on')delete snapshot.lastSaid;
  if(snapshot.putOff)putOff.take(snapshot.putOff);delete snapshot.putOff;
  const commands=snapshot.panelCommands;delete snapshot.panelCommands;
  apply(snapshot);absorb(flows,!first);
  if(commands||commandWaiting)takePanelCommand();
  {const v=forSaving(snapshot);if(v)saved.set(v)}
 }catch(e){if(!controller.signal.aborted){console.warn('Bot Control sync',e);freshness(true)}}
 finally{loading=false;$('#reload').disabled=false;$('#updating').hidden=true}
 // Said while this read was under way: its answer may be older.
 if(reloadSoon){reloadSoon=false;load()}
}
function nudge(){
 if(paneHidden()||eventTimer||!data)return;
 eventTimer=setTimeout(()=>{eventTimer=null;load()},Math.max(1000,lastStart+12000-Date.now()))
}
// Polling: the newest 50 messages every 5 s while visible, and soon after an agent changes status.
// now: Orca just said a chat works (askNews). Live, the worker then reads its files once and posts what is new; no program starts.
// p: a post or an answer. What is said to be left out goes with the list it is about: items with tasks, flows with messages.
function takePart(p){
 const now={...data.part};if(Array.isArray(p.items))delete now.tasks;if(Array.isArray(p.flows))delete now.messages;
 Object.assign(now,p.part);const part=Object.keys(now).length?now:undefined;
 if(JSON.stringify(part)!==JSON.stringify(data.part)){data.part=part;freshness()}
}
async function mail(now=false){
 if(mailLoading||paneHidden()||!data||!now&&(loading||isLive()))return;
 mailLoading=true;
 try{
  const r=await orca.plugin.request('messages',now===true?{now:true}:{},{timeoutMs:15000});
  if(r?.changed&&(now||!loading)){
   flows=data.flows=r.flows;
   if(Array.isArray(r.items))data.items=r.items;
   takePart(r);
   render();absorb(flows,true);
  }
 }catch{}
 finally{mailLoading=false}
}
// Pushed by the worker the moment Orca's files change. Each change
// edits the snapshot; render() derives the state again.
// A command can open a fresh panel. Claim it once, only in a visible native
// panel with live data. A command never selects an answer or sends a message.
let nextDecisionKey='',commandWaiting=false;
// The worker shows the side panel for a command, so an editor tab leaves it to that panel.
async function takePanelCommand(){
 if(orca.web||inTab)return;
 if(paneHidden()||!data||data.cached||!st){commandWaiting=true;return}
 commandWaiting=false;
 const cmd=await orca.plugin.request('panelCommand',{}).catch(()=>null);
 if(!cmd||paneHidden()||!st)return;
 if(cmd.action==='next'){
  const choices=st.decisions.filter(t=>!['sent','sending','undo'].includes(t.answer)&&!t.unsure&&(!cmd.project||projectOfBot(t.bot)===cmd.project));
  if(!choices.length){toast(I18.t('ui.noWaitingDecisions'));return}
  const chosen=choices[(choices.findIndex(t=>t.key===nextDecisionKey)+1)%choices.length];
  nextDecisionKey=chosen.key;openDetail(chosen.bot,chosen.key);
  requestAnimationFrame(()=>{
   const b=dBody.querySelector('[data-key="'+CSS.escape(chosen.key)+'"] [data-act=dexpand]');
   b?.focus({preventScroll:true});b?.scrollIntoView({block:'nearest'});
  });
 }else if(cmd.action==='find'||cmd.action==='usage'){
  if(ui.setup||ui.selected)closeDetail(false);
  if(cmd.action==='find'){
   tabTo('map');
   if(!mapListOn()){ui.findList=true;drawMap()}
   $('#bot-find').focus();$('#bot-find').select();
  }else if(prefsNow.hideUsage==='on'||prefsNow.usage==='off')openSettings('usage');
  else {const area=$('#usage');area.tabIndex=-1;area.focus({preventScroll:true});area.scrollIntoView({block:'start'});}
 }
}
function onLive(p){
 if(!p||typeof p!=='object')return;
 if(p.command){takePanelCommand();return}
 if('usageDetails' in p){if(typeof uWebUsageDetailsChanged==='function')uWebUsageDetailsChanged(!!p.usageDetails,p.usageDetailsGen);return}
 if(p.usage){if(p.usage==='chosen')usageChanged();else loadUsage();return}
 if(p.prefs){if(!prefsAsked)takeAnswer(p.prefs);return}
 if(p.promptsOff)dropPrompts();
 if(p.answers){syncAnswers(p.answers);return}
 if(p.putOff){if(putOff.take(p.putOff))putOff.show();return}
 if(p.mode){liveInfo={mode:p.mode,label:p.label,reason:p.reason||''};sourceLine({live:liveInfo})}
 // Oversized post, bots that came or went: reload even if the initial snapshot had failed (data === null).
 if(p.reload){if(loading)reloadSoon=true;else load();return}
 if(!data)return;
 if(Array.isArray(p.bots))data.bots=p.bots;
 if(p.meta&&typeof p.meta==='object')data.meta=p.meta;
 if(p.icons&&typeof p.icons==='object')data.icons=p.icons;
 if('ownerName' in p&&typeof p.ownerName==='string'){data.ownerName=normalizeOwnerName(p.ownerName);setOwnerName(data.ownerName);drawSettings();if(usageData)drawUsage()}
 if(Array.isArray(p.bots)||p.meta)syncPages();
 if(p.mode==='polling'&&!Array.isArray(p.busy))delete data.busy;
 if(Array.isArray(p.busy))data.busy=p.busy;
 if(p.busyChats&&typeof p.busyChats==='object')data.busyChats=p.busyChats;
 if(p.mode==='polling'&&!p.busyChats)delete data.busyChats;
 if(Array.isArray(p.items))data.items=p.items; // the worker sends a whole list this way, or none
 takePart(p);
 if(Array.isArray(p.workers))jobs=data.workers=p.workers;
 if('unread' in p)data.unread=p.unread||undefined;
 for(const k of ['unlinked','home','chats','chatSummary','warnings'])if(p[k])data[k]=p[k];
 // 0.6.3: live flows come without the bodies the panel already has (keep: 1); keep them by id.
 if(Array.isArray(p.flows)){const had=new Map((flows||[]).map(f=>[f.id,f.body]));flows=data.flows=p.flows.map(f=>{if(!f?.keep)return f;const {keep,...g}=f;return {...g,body:had.get(f.id)||''}})}
 // While a full read runs (it can take some seconds) news still shows at once; only a saved map waits for the first read.
 if(loading&&data.cached)return;
 if(paneHidden()){lateRender=true;if(Array.isArray(p.flows))absorb(flows,false);return} // taken in now, drawn when it shows
 render();if(p.warnings)freshness();
 if(Array.isArray(p.flows))absorb(flows,true);else settleLines();
}
orca.plugin.on('live',onLive);
// A pane of a bot's own agent changed: change the snapshot's panes and derive again.
function onAgent(event){
 const pane=panes.get(event?.paneKey);
 if(pane){pane.working=event.state==='working';if(data)data.panes=[...panes].map(([k,v])=>[v.bot,k,v.working,v.title||'',...(v.chat?[v.chat]:[])]);if(paneHidden())lateRender=true;else{render();askNews()}}
 else nudge();
 clearTimeout(mailSoon);if(!newsBusy)mailSoon=setTimeout(mail,400);
}
// 0.8.0: Orca keeps this page while another sidebar tab shows (whenHidden: keep) and hides
// its frame with display:none. The page may never get visibilitychange (Orca says so), and its window
// keeps its size, but its root's box goes to 0 wide (ResizeObserver) and out of view
// (IntersectionObserver). Hidden either way, it reads nothing and draws nothing; shown again, it
// reads at once in the background (the page and its state never went away).
let frameHidden=false,wasHidden=null,hiddenAt=0;
const AWAY_MS=60000; // hidden for longer than this, the worker may have rested (its LOOKING_MS): what stands here is I18.t('ui.live') again once it says so. A browser page (orca.web) keeps its worker awake, and knows itself when its line is gone
const paneHidden=()=>document.hidden||frameHidden;
{let w=1,seen=true;const upd=()=>{const h=w===0||!seen;if(h===frameHidden)return;frameHidden=h;if(!booted)return;visibility();dispatchEvent(new Event('bc-pane'))};
 try{new ResizeObserver(es=>{for(const e of es)w=e.contentRect.width;upd()}).observe(document.documentElement)}catch{}
 try{new IntersectionObserver(es=>{for(const e of es)seen=e.isIntersecting;upd()}).observe(document.documentElement)}catch{}}
function visibility(){
 if(!booted)return;
 const hidden=paneHidden();
 if(hidden===wasHidden)return;
 wasHidden=hidden;
 // A hidden panel breathes nothing.
 root.classList.toggle('paused-hidden',hidden);
 clearTimeout(eventTimer);eventTimer=null;clearInterval(interval);clearInterval(mailTimer);clearTimeout(mailSoon);
 clearInterval(usageTimer);
 if(!hidden)tickAnswers();
 if(hidden){hiddenAt=Date.now();controller?.abort();saveUiNow();botMap?.wake();return}
 if(!orca.web&&hiddenAt&&Date.now()-hiddenAt>=AWAY_MS){liveInfo=null;sourceLine({})}
 lastSigs=lastCounts=null; // what changed while it was hidden is old news
 linesShown();if(lateRender){lateRender=false;render();freshness()}fitMap();botMap?.wake();
 load();interval=setInterval(()=>load(),60000);mailTimer=setInterval(mail,5000)
 loadUsage();usageTimer=setInterval(loadUsage,60000);askPrefs()
}
$('#reload').onclick=()=>load(true);
orca.on('agent.status.changed',onAgent);
for(const event of ['workspace.changed','workspace.created','workspace.removed'])orca.on(event,nudge);
document.addEventListener('visibilitychange',visibility);
layoutMode();
function bootPanel(){
localize();
booted=true;
indicator();
// 0.8.0: the view as it was (tab, filter, folds, the open bot), then the saved map,
// then the fresh read in the background. Both saved values are read at once; a slow store does not
// hold the first paint past UI_WAIT.
skeleton();
(async()=>{
 const t0=performance.now();
 restoreAnswers();
 const [u,kept]=await Promise.all([withTimeout(uiStore.get(),UI_WAIT),withTimeout(saved.get(),UI_WAIT*4),loadPrefs(UI_WAIT*4)]);
 // A map saved while prompts were on shows none of them when they are off, or while nobody knows.
 const off=orca.web?kept?.promptsOff:prefsNow.prompts!=='on',snap=off?withoutPrompts(kept):kept;
 if(off&&(orca.web||prefsNow.prompts==='off'))cleanCopy();
 restoreUi(u);
 if(prefsNow.workerCards!=='default')ui.workerCards=prefsNow.workerCards==='on';
 if(prefsNow.usageRange!=='last')ui.usage={...ui.usage,range:prefsNow.usageRange};
 ui.tab=prefsNow.hideWork==='on'?'map':{bots:'map',work:'now'}[prefsNow.open]||ui.tab; // the settings: Open on
 // 0.8.3: always through tabTo, which sets the buttons and the views from ui.tab (the restored one).
 tabTo(ui.tab);
 try{restoreSnap(snap)}catch(e){console.warn('Bot Control saved map',e)}
 drawUsage();
 window.__bcBoot={uiMs:Math.round(performance.now()-t0),cached:!!data?.cached};
 visibility();
 afterRestore(u);
})();
}
