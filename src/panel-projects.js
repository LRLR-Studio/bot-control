// The layout on the page: which projects there are, their tabs, colours and pictures, and which page a bot stands on.
// layout.js decides all of it from the person's own file; this file only puts it on the page. Classic script loaded after panel.js.
// Reads from panel.js: $, data, ui, map, projInd, botMeta, safe, icon; panel-tabs.js: projectTo, drawProjectTabs, tabKeys, barSeen; state.js: useLayout.
// Provides to panel.js, panel-map.js and panel-tabs.js: PROJECT_LIST, mapPages, mapPrefs, useMapPrefs, layoutNow, fileSeats, arranged, pageOf, onPage, sideOf, takeLayout, mapRev, syncPages, pictureKey, picture.
const {cleanView,table:layoutTable,arrange,NAMES:PLACE_NAMES}=window.BotLayout;
const PROJECT_LIST=[]; // the pages, in the order of their tabs: 'all' (from two projects on), project ids, and 'shared' when bots without a project have a page of their own
let mapPages=[]; // [{id, side}] for the map
// The person's choices for the map. layout: scatter|orbit, groupCircles: on|off, projectAreas: off|on, allTab: on|first|off, traces: 10h|3h|day, places: file|auto.
// Only useMapPrefs changes them; what it is given is checked by whoever keeps it.
const mapPrefs={layout:'scatter',groupCircles:'on',projectAreas:'off',allTab:'on',traces:'10h',places:'file'};
function useMapPrefs(p){
 const was=JSON.stringify(mapPrefs);for(const k of Object.keys(mapPrefs))if(typeof p?.[k]==='string')mapPrefs[k]=p[k];
 window.BotState.setTraces(mapPrefs.traces);useSeats();
 if(was===JSON.stringify(mapPrefs)||!data)return;
 mapNews();const at=ui.project;syncPages();
 if(ui.project===at){if(ui.tab==='map')drawMap();drawTabs();return}
 const to=ui.project;projectTo(at,{quiet:true});projectTo(to); // the page shown is gone: to the first one, as with a press
}
// fileSeats: the places the layout names, also while the person wants automatic ones: then layoutNow has none.
let fileSeats=null;
function useSeats(){if(fileSeats)layoutNow.seats=mapPrefs.places==='auto'?null:fileSeats}
let layoutNow=cleanView(null),layoutSig='',arranged={pages:[],bots:new Map()};
const pageOf=id=>{const s=arranged.bots.get(id)?.side;return s?arranged.pages.find(p=>p.side===s)?.id||'':''}; // '': on every page
// Who stands where when that page is shown (layout.js arrange, the one place that decides it); '': the pages only.
const arrangeFor=shown=>arrange(layoutNow,data.bots.filter(id=>id!=='ME').map(id=>({id,meta:botMeta(id)})),{style:mapPrefs.layout==='orbit'?'orbit':'scatter',shown,all:mapPrefs.allTab!=='off'});
const sideOf=id=>arranged.bots.get(id)?.side||0;
const onPage=id=>ui.project==='all'||mapPages.length<2||!pageOf(id)&&!sideOf(id)||pageOf(id)===ui.project; // is it seen on the shown page
// Taken with every snapshot. One without a layout (an older one) keeps the current.
// mapRev: another one has the map arrange everyone anew, from its front. A colour, a logo, the owner's picture and other names, or only another text of the
// file change no place and no card, so the map keeps the old one then.
let mapRev='',sigSeen='',mapWas='',cardsWas='';
function mapNews(){
 const {rev,owner,marks,...v}=layoutNow,now=JSON.stringify({...v,projects:v.projects.map(({color,logo,...p})=>p)}),cards=JSON.stringify([data?.meta,data?.icons]);
 if(now!==mapWas||cards!==cardsWas&&layoutSig!==sigSeen)mapRev=mapPrefs.places+layoutSig;
 mapWas=now;cardsWas=cards;sigSeen=layoutSig;
}
function takeLayout(v){
 const sig=v&&typeof v==='object'?JSON.stringify(v):layoutSig;
 if(sig!==layoutSig){
  layoutSig=sig;layoutNow=cleanView(v);fileSeats=layoutNow.seats||null;useSeats();
  window.BotState.useLayout(layoutTable(layoutNow),layoutNow.owner.names);
  for(const side of Object.values(PLACE_NAMES)){
   const c=layoutNow.projects.find(p=>PLACE_NAMES[p.side]===side)?.color;
   for(const [t,o] of [['l',c?.light],['d',c?.dark]])for(const [k,n] of [['line','comet'],['head','head'],['tint','tint']]){const p='--'+side+'-'+n+'-'+t;if(o)root.style.setProperty(p,o[k]);else root.style.removeProperty(p)}
  }
  botMap?.theme();
 }
 mapNews();askPictures();
}
// After the layout or the bots changed: the pages, their tabs, and a shown page that still exists.
let tabsSig=null;
function syncPages(){
 arranged=arrangeFor('');
 mapPages=arranged.pages;
 PROJECT_LIST.splice(0,PROJECT_LIST.length,...mapPages.map(p=>p.id));
 if(!PROJECT_LIST.includes(ui.project))projectTo(PROJECT_LIST[0],{quiet:true});
 const sig=layoutSig+PROJECT_LIST.join();if(sig===tabsSig)return;tabsSig=sig;drawTabBar();
}
const pageTitle=pid=>pid==='all'?window.BotState.i18n.t('ui.allProjects'):pid==='shared'?layoutNow.projects.length?window.BotState.i18n.t('ui.noProject'):window.BotState.i18n.t('ui.allBots'):window.BotState.PROJECT_META[pid]?.title||pid;
const pageLabel=()=>map.setAttribute('aria-label',window.BotState.i18n.t('ui.aBotMap',{a:pageTitle(ui.project)}));
function drawTabBar(){
 const host=$('.proj-tabs'),bar=host.parentElement,list=layoutNow.projects.length?PROJECT_LIST:[];
 bar.classList.remove('wait');bar.hidden=!list.length;host.classList.toggle('many',list.length>2);
 host.querySelectorAll('.proj-tab').forEach(b=>b.remove());
 for(const pid of list){
  const p=layoutNow.projects.find(p=>p.id===pid),b=document.createElement('button'),logo=picture('logo-'+pid)?p?.logo:null,name=pageTitle(pid);
  b.type='button';b.className='proj-tab'+(logo?.style==='plate'?' plate':'');b.id='ptab-'+pid;b.dataset.project=pid;b.setAttribute('role','tab');b.setAttribute('aria-controls','mapview');
  b.innerHTML='<span class="logo-lockup'+(logo&&logo.style!=='tint'?' boxed':'')+'" aria-label="'+safe(name)+'">'+(!logo?'<span class="logo-name">'+safe(pid==='all'?window.BotState.i18n.t('ui.all'):name)+'</span>'
   :logo.style==='tint'?'<span class="logo-tint" data-art="logo-'+pid+'"></span>'
   :'<span class="logo-badge"><img class="logo-img" alt="'+safe(name)+'" decoding="async" draggable="false" data-art="logo-'+pid+'"></span>')+'</span><span class="pt-meta" id="pmeta-'+pid+'"></span>';
  const ratio=logo&&(logo.ratio||shapes['logo-'+pid]);if(ratio)b.querySelector('[data-art]').style.setProperty('--ratio',ratio);
  host.insertBefore(b,projInd);tabKeys(b);
 }
 pageLabel();barSeen='';showPictures(host);drawProjectTabs();
}
// ---- Pictures ----
// They come apart from the snapshot, once per version of the file, and are used only as pictures: nothing inside one runs
// or is fetched. The last ones stay in the page's own storage with their version, so they are in the first frame. Until they
// are here a bot's picture is an empty round and a project's tab says its name; one that never comes is the bot's glyph.
const ART_KEY='bot-control.art';
// shapes: width by height of the logos whose file does not tell it, measured here.
let pictures={},shapes={},picturesRev='',picturesAsked='';
const picture=k=>pictures[k]||'';
const pictureKey=id=>{
 const m=botMeta(id),k=!m?'':m.project==='shared'?m.group==='shared'&&layoutNow.shared.icon?'shared':'':layoutNow.projects.find(p=>p.id===m.project)?.icon?'icon-'+m.project:'';
 return k&&(picture(k)||picturesRev!==layoutNow.rev)?k:'';
};
function showPictures(host=document){
 for(const e of host.querySelectorAll('[data-art]')){
  const url=picture(e.dataset.art);
  if(!url){if(e.dataset.glyph&&picturesRev===layoutNow.rev){const t=document.createElement('template');t.innerHTML=icon(e.dataset.glyph);e.replaceWith(t.content.firstChild)}continue}
  if(e.tagName==='IMG'){if(e.src!==url)e.src=url}else e.style.maskImage=e.style.webkitMaskImage='url("'+url+'")';
 }
}
function askPictures(){
 const rev=layoutNow.rev;if(rev===picturesRev||rev===picturesAsked)return;
 const urls=art=>{const o={};for(const [k,a] of Object.entries(art||{}))try{if(/^image\/(png|jpeg|webp|svg\+xml)$/.test(a.type))o[k]=URL.createObjectURL(new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))],{type:a.type}))}catch{}return o};
 const done=(got,art={})=>{
  const old=Object.values(pictures);pictures=got;picturesRev=rev;shapes=Object.fromEntries(Object.entries(art).map(([k,a])=>[k,+a?.shape||0]));
  if(tabsSig!==null){const on=document.activeElement?.closest?.('.proj-tab')?.dataset.project;drawTabBar();if(on)$('#ptab-'+on)?.focus({preventScroll:true})}
  if(typeof usageMarks==='function')usageMarks();
  showPictures();for(const u of old)URL.revokeObjectURL(u);
 };
 if(!layoutNow.owner.photo&&!layoutNow.shared.icon&&!layoutNow.projects.some(p=>p.icon||p.logo)&&!layoutNow.marks){done({});return} // the file names none
 try{const k=JSON.parse(localStorage.getItem(ART_KEY)||'null');if(k?.rev===rev&&k.art){done(urls(k.art),k.art);return}}catch{}
 picturesAsked=rev;
 Promise.resolve(orca.plugin.request('art',{},{timeoutMs:15000})).then(async r=>{
  if(r?.rev!==rev||layoutNow.rev!==rev)return;
  // A logo or an AI's mark that cannot be drawn is left out here, once: its tab keeps the name, the AI the plugin's own mark.
  const art={...r.art},got=urls(art);
  await Promise.all(Object.keys(got).filter(k=>/^(logo|mark)-/.test(k)).map(k=>new Promise(ok=>{const i=new Image();i.onload=()=>{const w=i.naturalWidth/i.naturalHeight;art[k]={...art[k],shape:w>.05&&w<40?w:0};ok()};i.onerror=()=>{URL.revokeObjectURL(got[k]);delete got[k];delete art[k];ok()};i.src=got[k]})));
  if(layoutNow.rev!==rev){for(const u of Object.values(got))URL.revokeObjectURL(u);return}
  done(got,art);try{localStorage.setItem(ART_KEY,JSON.stringify({rev,art}))}catch{}
 }).catch(()=>{}).finally(()=>{if(picturesAsked===rev)picturesAsked=''}); // not this version's: asked again with the next read
}
