// The settings page and what its choices do on the page: theme, motion, and the values for the map; what may be read is the
// worker's to keep (prefs.mjs), this file only asks for it and shows it. Classic script loaded after panel.js.
// Reads from panel.js: $, root, data, ui, detail, detailClosing, wide, layoutMode, slideDetail, animateDetail, closeDetail, setHover, paintSelection, orca, safe, render, toast, still, reduced, botMap, booted, mapThemeChanged, paused, lastSigs, freshness; panel-projects.js: PROJECT_LIST, layoutNow, fileSeats, useMapPrefs; panel-usage.js: usageChanged, drawUsage; prefs.js; panel-setup.js: drawSetup, setupOpened, setupClosed, canSetUp, setupForm, setLayout, whySays, saysAbove, STATE_SAYS.
// Provides to panel.js and panel-usage.js: prefsNow, prefsView, prefsAsked, takeAnswer, loadPrefs, askPrefs, choosePref, openSettings, setupShown, setupFocusBack.
const {LIST:PREF_LIST,DEFAULTS:PREF_DEFAULTS,LOOK:PREF_LOOK,KEY:PREFS_KEY,check:checkPrefs,valid:validPref}=window.BotPrefs;
// Theme and motion are also kept where the page itself can read them at once: the store answers after the first picture.
const LOOK_COPY='bot-control.look';
const lookCopy=()=>{try{const v=JSON.parse(localStorage.getItem(LOOK_COPY)||'null');return checkPrefs(v&&typeof v==='object'?v:null)}catch{return {...PREF_DEFAULTS}}};
// prompts and usage: null until they are known.
let prefsNow={...PREF_DEFAULTS,...Object.fromEntries(['theme','motion'].map(k=>[k,lookCopy()[k]])),usage:null,prompts:null},prefsView={intro:false,remaining:false,known:false,saved:true,web:false};

// ---- Theme ----
const orcaDark=()=>root.classList.contains('dark')||(!root.classList.contains('light')&&matchMedia('(prefers-color-scheme: dark)').matches);
function theme(){const t=prefsNow.theme,want=(t==='orca'?orcaDark():t==='dark')?'dark':'light';if(root.dataset.theme===want)return;root.dataset.theme=want;mapThemeChanged()}
theme();
orca.on('theme',theme);

// ---- Motion ----
// off: nothing moves (still() in panel.js). calm: messages fly, only the endless pulses rest (.calm in panel.html).
function motion(){
 paused=prefsNow.motion==='off';
 root.classList.toggle('still',still());root.classList.toggle('calm',prefsNow.motion==='calm');
 if(still()){botMap?.still();for(const a of document.getAnimations?.()||[])try{a.finish()}catch{}}
}
motion();
reduced.addEventListener('change',()=>{motion();drawSettings();render()});

// ---- The choices ----
// One set of values, from the store, the worker or this menu. Only what changed is done again.
function takePrefs(v){
 const was=prefsNow,next={...was};
 for(const {key,group} of PREF_LIST)if(v&&key in v)next[key]=validPref(key,v[key])?v[key]:group==='read'?null:PREF_DEFAULTS[key];
 prefsNow=next;
 const other=k=>next[k]!==was[k];
 if(other('theme')||other('motion'))try{localStorage.setItem(LOOK_COPY,JSON.stringify({theme:next.theme,motion:next.motion}))}catch{}
 if(other('theme'))theme();
 if(other('motion')){motion();render()}
 if(other('clock')){window.BotState.setClock(next.clock);root.classList.toggle('h12',next.clock==='12h');if(booted&&data){lastSigs=null;render();drawUsage();freshness()}} // lastSigs: a row whose time is written otherwise is no news
 if(MAP_KEYS.some(other))useMapPrefs(mapChoices());
 if(other('usage')&&booted){if(was.usage===null&&next.usage==='full'&&!usageData?.missing)drawUsage();else usageChanged()}
 drawSettings();
}
const MAP_KEYS=PREF_LIST.filter(p=>p.group==='map').map(p=>p.key),mapChoices=()=>Object.fromEntries(MAP_KEYS.map(k=>[k,prefsNow[k]]));
const isPrefsAnswer=r=>!!r&&typeof r==='object'&&!!r.prefs&&typeof r.prefs==='object';
function takeAnswer(r){if(!isPrefsAnswer(r))return false;const was=prefsView.intro;prefsView={intro:!!r.intro,remaining:!!r.remaining,known:r.known!==false,saved:r.saved!==false,web:!!r.web};webRow();takePrefs(r.prefs);if(was!==prefsView.intro){drawIntro();if(booted)drawUsage()}return true}
// Before the first picture: straight from the store, as long as that may take; the worker says the rest when it is up.
// The browser view has its own look in that browser and learns what is read from the worker's answers.
async function loadPrefs(ms){
 const none={};let raw=none;try{raw=await Promise.race([orca.storage.get(PREFS_KEY),new Promise(r=>setTimeout(()=>r(none),ms))])}catch{}
 if(raw!==none){const v=checkPrefs(raw);if(orca.web){delete v.usage;delete v.prompts}takePrefs(v)}
 useMapPrefs(mapChoices());
}
function askPrefs(){if(!orca.web)orca.plugin.request('prefs',{},{timeoutMs:15000}).then(r=>{if(!prefsAsked)takeAnswer(r)}).catch(()=>{})}
// Shown at once, then stored. While an answer is on its way, older news from the worker does not undo what was pressed since.
let prefsAsked=0;
async function choosePref(change){
 const was={...prefsNow},all=change.reset?Object.fromEntries(PREF_LOOK.map(k=>[k,PREF_DEFAULTS[k]])):change;
 takePrefs(all);
 if(orca.web){orca.storage.set(PREFS_KEY,{v:1,...Object.fromEntries(PREF_LOOK.map(k=>[k,prefsNow[k]]))});return}
 prefsAsked++;let r=null;
 try{r=await orca.plugin.request('setPrefs',change,{timeoutMs:15000})}catch{}
 if(--prefsAsked)return;
 if(!r?.ok||!takeAnswer(r)){takePrefs(was);toast('Couldn’t change the setting. Try again.');askPrefs()}
 else if(r.saved===false)toast('Couldn’t save this yet. It is '+('usage' in all&&all.usage==='off'||'prompts' in all&&all.prompts==='off'?'off':'set')+' for now; trying again.');
}

// ---- The page ----
// A row is its name and its words; when: only where it does something; title: for the pointer; help: a line under it, only what the words cannot say. An answer of Off stands last.
const SET_ROWS=[
 {key:'theme',head:'Look',name:'Theme',words:{orca:'Follow Orca',light:'Light',dark:'Dark'}},
 {key:'motion',name:'Motion',title:'Calm stops the pulsing of working cards; Off also stops flying messages and slides',help:()=>reduced.matches?'Off, because this computer is set to reduce motion.':'',words:{on:'On',calm:'Calm',off:'Off'},fixed:()=>reduced.matches?'off':''},
 {key:'clock',name:'Clock',words:{'24h':'24-hour','12h':'12-hour'}},
 {key:'open',name:'Open on',title:'What is shown first when Bot Control opens',words:{last:'Where I was',bots:'Bots',work:'Work'}},
 {key:'marks',part:'set-marks',orca:true}, // drawn by panel-setup.js
 {key:'layout',head:'Map',name:'Map layout',title:'How bots without a project or group are placed around you',words:{scatter:'Scattered',orbit:'Orbits'},when:p=>!layoutNow.seats&&(!p.length||p.length===1&&!p[0].groups.length||PROJECT_LIST.includes('shared'))},
 {key:'groupCircles',head:'Map',name:'Group circles',title:'A faint circle around bots of the same group',words:{on:'On',off:'Off'},when:p=>p.some(x=>x.groups.length)},
 {key:'projectAreas',head:'Map',name:'Project areas',title:'A soft coloured area behind each project',words:{on:'On',off:'Off'},when:()=>PROJECT_LIST.includes('all')},
 {key:'allTab',head:'Map',name:'All projects tab',title:'One tab that shows every project together',words:{on:'On',first:'Open first',off:'Off'},when:p=>p.length>1},
 {key:'traces',head:'Map',name:'Lines stay',title:'How long the line of a single message can be seen; many messages stay longer, up to a day',words:{'3h':'About 3 hours','10h':'About 10 hours',day:'A day'}},
 {key:'places',head:'Map',name:'Places',title:'Where the bots stand on the tabs of the projects',words:{file:'Fixed, from your file',auto:'Automatic'},when:()=>!!fileSeats},
 {key:'usage',head:'What is read',name:'Usage',help:()=>!prefsNow.usage?UNSURE:prefsView.remaining?'Tokens come from all AI sessions here. Off also stops remaining-usage.json for other programs.':'Tokens are counted from all AI sessions on this computer; Limits only opens none of them.',words:{full:'Limits and tokens',limits:'Limits only',off:'Off'},orca:true},
 {key:'prompts',name:'Your prompts',help:()=>!prefsNow.prompts?UNSURE:'What you typed to your bots, from their Claude chats here.'+(prefsNow.usage==='full'?' Usage still counts tokens in them.':''),words:{on:'Show',off:'Off'},orca:true},
 // file: kept in the layout file under this name, not with the choices above; Reset leaves it.
 {key:'askGemini',file:true,name:'Gemini limits',title:'Asked of the Antigravity CLI (agy)',help:()=>fileNow('askGemini')==='limits and plan'?'Leaves an empty conversation in Antigravity (agy).':'',words:{limits:'Limits','limits and plan':'Limits and plan',no:'Off'},when:()=>prefsNow.usage!=='off'},
 {key:'otherComputers',file:true,name:'Bots on paired computers',words:{true:'On',false:'Off'}}
];
const UNSURE='Your choice could not be read, so this is not read now. Choose again.';
const setBox=$('#set-rows'),setEl=$('#settings-menu');let setSig='';
// What the layout file says of a row, as panel-setup.js has it; what was pressed stands there until the worker has answered. None is marked while the file cannot be read.
const fileAsked={},fileShut=()=>!setupForm||!!STATE_SAYS[setupForm.state],fileNow=k=>fileAsked[k]?fileAsked[k].v:setupForm&&(!fileShut()||setupForm.state==='locked')?setupForm.read?.[k]:undefined;
async function chooseFile(k,t){
 const mine=fileAsked[k]={v:{true:true,false:false}[t]??t};drawSettings();
 const r=await setLayout({op:'read',[k]:mine.v});if(fileAsked[k]!==mine)return;
 delete fileAsked[k];drawSettings();saysAbove(whySays(r));
}
const setRows=()=>SET_ROWS.filter(r=>!(r.orca&&orca.web)&&!(r.file&&!canSetUp())&&(!r.when||data&&r.when(layoutNow.projects)));
// Built when other rows can apply; a choice only changes the marks, so a button under a finger or with the focus stays.
function drawSettings(){
 if(setEl.hidden)return;
 const rows=setRows(),sig=rows.map(r=>r.key).join();
 if(sig!==setSig){
  setSig=sig;let head='';const at=setBox.contains(document.activeElement)&&document.activeElement.dataset;
  setBox.innerHTML=rows.map(r=>{if(r.part)return '<div id="'+r.part+'"></div>';const h=r.head&&r.head!==head?'<h3 class="set-g">'+(head=r.head)+'</h3>':'';
   return h+'<div class="set-row"><span class="set-n" id="set-n-'+r.key+'"'+(r.title?' title="'+r.title+'"':'')+'>'+r.name+'</span><div class="seg" role="radiogroup" aria-labelledby="set-n-'+r.key+'" aria-describedby="set-h-'+r.key+'">'+
    Object.entries(r.words).map(([v,w])=>'<button type="button" role="radio" data-pref="'+r.key+'" data-v="'+v+'">'+w+'</button>').join('')+'</div><p class="set-h" id="set-h-'+r.key+'" hidden></p></div>'}).join('');
  if(at)setBox.querySelector('[data-pref="'+at.pref+'"][data-v="'+at.v+'"]')?.focus();
 }
 for(const r of rows)if(!r.part){
  const on=r.file?String(fileNow(r.key)):r.fixed?.()||prefsNow[r.key],off=r.file?fileShut():!!r.fixed?.(),bs=[...setBox.querySelectorAll('[data-pref="'+r.key+'"]')],stop=bs.find(b=>b===document.activeElement)||bs.find(b=>b.dataset.v===on)||bs[0];
  for(const b of bs){b.setAttribute('aria-checked',String(b.dataset.v===on));b.setAttribute('aria-disabled',String(off));b.tabIndex=b===stop?0:-1}
  const h=$('#set-h-'+r.key),t=r.help?.()||'';if(h.textContent!==t)h.textContent=t;h.hidden=!t;
 }
 $('#set-reset').setAttribute('aria-disabled',String(PREF_LOOK.every(k=>prefsNow[k]===PREF_DEFAULTS[k])));
 drawSetup();
}
// The settings stand in the column of the details (asideOn in panel.js): opening one closes the other, without a second slide.
function setupShown(on){if(!on)setupClosed();ui.setup=on;setEl.hidden=!on;detail.classList.toggle('setup',on);detail.setAttribute('aria-labelledby',on?'s-title':'d-title');$('#settings').setAttribute('aria-expanded',String(on))}
// setFrom: the button elsewhere that opened them; closing them goes back there while it still stands.
let setFrom=null;
function setupFocusBack(){(setFrom?.offsetWidth?setFrom:$('#settings')).focus({preventScroll:true})}
function openSettings(key){
 setFrom=key?document.activeElement?.closest('button'):null;
 if(!ui.setup||detailClosing){
  const there=document.body.classList.contains('picked')&&!detailClosing,wasFull=ui.full;
  hidePeek();setHover({edge:null},true);if(ui.selected&&!detailClosing)mapReturn();
  ui.back={tab:null,scroll:wide()||wasFull?null:scrollY};ui.selected=ui.target=ui.actPair=null;detailClosing=setupLeaving=false;
  setupShown(true);if(!wide())ui.full=true;
  layoutMode();if(ui.full&&!wasFull)scrollTo(0,0);
  detail.classList.remove('empty');drawSettings();$('#s-body').scrollTop=0;paintSelection();
  if(!there&&wide())slideDetail(true);else{syncBleed();animateDetail('enter')}
 }
 webMenu();setupOpened();(key==='you'?$('#f-name'):key&&setBox.querySelector('[data-pref="'+key+'"][tabindex="0"]')||$('#s-title'))?.focus();
}
$('#settings').onclick=()=>{if(ui.setup&&!detailClosing)closeDetail();else openSettings()};
$('#s-close').onclick=()=>closeDetail();
setBox.addEventListener('click',e=>{const b=e.target.closest('[data-pref]');if(!b||b.getAttribute('aria-disabled')==='true')return;const on=b.getAttribute('aria-checked')==='true',k=b.dataset.pref;if(SET_ROWS.find(r=>r.key===k).file){if(!on)chooseFile(k,b.dataset.v)}else if(!on||!prefsView.saved)choosePref({[k]:b.dataset.v})});
// Arrows only move along a row; Enter or Space chooses. Passing over "Off" must not throw away what was read.
setBox.addEventListener('keydown',e=>{
 const b=e.target.closest('[data-pref]'),d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!b||!d||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();const bs=[...b.parentElement.children],n=bs[(bs.indexOf(b)+d+bs.length)%bs.length];for(const x of bs)x.tabIndex=x===n?0:-1;n.focus();
});
$('#set-reset').onclick=()=>{if($('#set-reset').getAttribute('aria-disabled')!=='true')choosePref({reset:true})};
if(orca.web)$('#set-files').hidden=true;

// 0.15.2: the browser view in an Orca window of its own (worker: web-open.mjs). Asked for each time the menu opens: it
// is dimmed, with the reason, where it cannot open. Not there unless the layout file turns the view on, nor in the browser view itself.
const WEB_WHY={elsewhere:'Only in Orca on the computer that runs the bots.',stopped:'The web view is turned on but could not start.',device:'This computer is not on the list of allowed devices.',address:'Tailscale is not publishing the web view.'};
let webBusy=false;
function webRow(){const on=prefsView.web&&!orca.web;$('#web-open').hidden=!on;if(!on)$('#web-why').hidden=true;return on}
function webItem(on,why=''){
 const b=$('#web-open'),w=$('#web-why');b.setAttribute('aria-disabled',String(!on));
 w.textContent=why;w.hidden=!why;
}
async function webMenu(){
 if(!webRow())return;
 let r=null;try{r=await orca.plugin.request('webState',{},{timeoutMs:15000})}catch{}
 if(r?.reason==='off'){prefsView.web=false;webRow();return}
 if(!webBusy)webItem(!!r?.ok,r?.ok?'':WEB_WHY[r?.reason]||'Could not check the web view.');
}
webRow();
$('#web-open').onclick=async()=>{
 if(webBusy||$('#web-open').getAttribute('aria-disabled')==='true')return;
 webBusy=true;webItem(false,'Opening…');
 let r=null;try{r=await orca.plugin.request('webOpen',{},{timeoutMs:60000})}catch{}
 webBusy=false;webItem(!!r?.ok||!WEB_WHY[r?.reason],WEB_WHY[r?.reason]||'');
 if(r?.ok){if(ui.setup)closeDetail()}
 else toast('Couldn’t open the web view. '+(WEB_WHY[r?.reason]||'Try again.'));
};
