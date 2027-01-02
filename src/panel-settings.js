// The settings page and what its choices do on the page: theme, motion, and the values for the map; what may be read is the
// worker's to keep (prefs.mjs), this file only asks for it and shows it. Classic script loaded after panel.js.
// Reads from panel.js: $, root, data, ui, detail, detailClosing, wide, layoutMode, slideDetail, animateDetail, closeDetail, setHover, paintSelection, orca, safe, render, toast, still, reduced, botMap, booted, mapThemeChanged, paused, lastSigs, freshness; panel-projects.js: PROJECT_LIST, layoutNow, fileSeats, useMapPrefs; panel-usage.js: usageChanged, drawUsage; prefs.js; panel-setup.js: drawSetup, setupOpened, setupClosed, canSetUp, setupForm, setLayout, whySays, saysAbove, STATE_SAYS.
// Provides to panel.js and panel-usage.js: prefsNow, prefsView, prefsAsked, takeAnswer, loadPrefs, askPrefs, choosePref, openSettings, setupShown, setupFocusBack.
const {LIST:PREF_LIST,DEFAULTS:PREF_DEFAULTS,LOOK:PREF_LOOK,KEY:PREFS_KEY,check:checkPrefs,valid:validPref}=window.BotPrefs;
// Theme and motion are also kept where the page itself can read them at once: the store answers after the first picture.
const LOOK_COPY='bot-control.look';
const lookCopy=()=>{try{const v=JSON.parse(localStorage.getItem(LOOK_COPY)||'null');return checkPrefs(v&&typeof v==='object'?v:null)}catch{return {...PREF_DEFAULTS}}};
// prompts and usage: null until they are known.
let prefsNow={...PREF_DEFAULTS,...Object.fromEntries(['theme','motion'].map(k=>[k,lookCopy()[k]])),usage:null,prompts:null},prefsView={intro:false,remaining:false,known:false,saved:true,web:false,webUsageDetails:false};

// The frame exposes locale as a property. Recheck when returning to it as well as on preference changes.
function localize(){
 const changed=I18.choose(prefsNow.language,orca.locale);
 if(!changed&&root.dataset.locale===I18.lang)return;
 root.lang=root.dataset.locale=I18.lang;
 for(const node of document.querySelectorAll('[data-lang]'))node.textContent=I18.t(node.dataset.lang);
 for(const attr of ['title','aria-label','placeholder']){
  const key='data-lang-'+attr;
  for(const node of document.querySelectorAll('['+key+']'))node.setAttribute(attr,I18.t(node.getAttribute(key)));
 }
 botList.labels();botMap?.labels?.();
 orca.web?.labels?.();
 if(!booted)return;
 lastSigs=null;tabsSig=null;nowDrawnKey=null;
 sourceLine({});freshness(syncFailed);drawSettings();
 if(data){
  window.BotState.useLayout(layoutTable(layoutNow),layoutNow.owner.names);
  syncPages();render();drawUsage();
 }
}
function followLocale(){
 if(prefsNow.language!=='auto'||I18.resolve(orca.locale)===I18.lang)return;
 localize();askPrefs()
}
addEventListener('focus',followLocale);
addEventListener('languagechange',followLocale);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)followLocale()});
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
 for(const {key,group} of PREF_LIST)if(v&&key in v)next[key]=validPref(key,v[key])?v[key]:group==='read'?null:key==='language'?'en':PREF_DEFAULTS[key];
 prefsNow=next;
 localize();
 const other=k=>Array.isArray(next[k])?JSON.stringify(next[k])!==JSON.stringify(was[k]):next[k]!==was[k];
 customView.apply(other);
 if(other('theme')||other('motion'))try{localStorage.setItem(LOOK_COPY,JSON.stringify({theme:next.theme,motion:next.motion}))}catch{}
 if(other('theme'))theme();
 if(other('completedPreview'))detailChats.resetPreview();
 if((other('botDetails')||other('completedPreview'))&&booted&&ui.selected)render();
 if(other('motion')){motion();render()}
 if(other('clock')){window.BotState.setClock(next.clock);root.classList.toggle('h12',next.clock==='12h');if(booted&&data){lastSigs=null;render();drawUsage();freshness()}} // lastSigs: a row whose time is written otherwise is no news
 if(data&&(next.listLook!=='detailed'||orca.web||next.prompts!=='on'))delete data.lastSaid;
 if(booted&&data&&(other('listLook')||other('prompts')))botList.changed();
 if(booted&&other('botView'))ui.findList=false;
 if(booted&&data&&(other('botView')||other('listFolded')))drawMap();
 if((other('usageView')||other('usageDisplay')||other('paceGuide'))&&booted)drawUsage();
 if(booted&&data&&['timeline','putOff','answerTimes','otherReply'].some(other))render();
 if(MAP_KEYS.some(other))useMapPrefs(mapChoices());
 if(other('usage')&&booted){if(was.usage===null&&next.usage==='full'&&!usageData?.missing)drawUsage();else usageChanged()}
 drawSettings();
}
const MAP_KEYS=PREF_LIST.filter(p=>p.group==='map').map(p=>p.key),mapChoices=()=>Object.fromEntries(MAP_KEYS.map(k=>[k,prefsNow[k]]));
const isPrefsAnswer=r=>!!r&&typeof r==='object'&&!!r.prefs&&typeof r.prefs==='object';
function takeAnswer(r){if(!isPrefsAnswer(r))return false;const was=prefsView.intro;prefsView={revision:r.revision,problem:r.problem,intro:!!r.intro,remaining:!!r.remaining,known:r.known!==false,saved:r.saved!==false,web:!!r.web,webUsageDetails:!!r.webUsageDetails};webRow();takePrefs(r.prefs);if(was!==prefsView.intro){drawIntro();if(booted)drawUsage()}return true}
// Before the first picture: straight from the store, as long as that may take; the worker says the rest when it is up.
// The browser view has its own look in that browser and learns what is read from the worker's answers.
async function loadPrefs(ms){
 localize();
 const none={};let raw=none;try{raw=await Promise.race([orca.storage.get(PREFS_KEY),new Promise(r=>setTimeout(()=>r(none),ms))])}catch{}
 if(raw!==none){const v=checkPrefs(raw);if(orca.web){delete v.usage;delete v.prompts}takePrefs(v)}
 useMapPrefs(mapChoices());
}
function askPrefs(){if(!orca.web)orca.plugin.request('prefs',{locale:I18.resolve(orca.locale)},{timeoutMs:15000}).then(r=>{if(!prefsAsked)takeAnswer(r)}).catch(()=>{})}
// Shown at once, then stored. While an answer is on its way, older news from the worker does not undo what was pressed since.
let prefsAsked=0,prefsWrite=Promise.resolve(),prefsFailed=false;
async function choosePref(change){
 const was={...prefsNow},all=change.reset?Object.fromEntries(PREF_LOOK.map(k=>[k,PREF_DEFAULTS[k]])):change;
 if(change.reset&&ui.findList){ui.findList=false;drawMap()}
 takePrefs(all);
 if(orca.web){orca.storage.set(PREFS_KEY,{v:1,...Object.fromEntries(PREF_LOOK.map(k=>[k,prefsNow[k]]))});return}
 if(!prefsAsked)prefsFailed=false;
 prefsAsked++;
 // A rapid second press is based on the first press, not on its old file
 // revision. An external edit blocks the whole pending batch until re-read.
 const write=async()=>{
  if(prefsFailed)return {ok:false,why:'changed'};
  let r=null;
  try{r=await orca.plugin.request('setPrefs',prefsView.revision===undefined?change:{...change,revision:prefsView.revision},{timeoutMs:15000})}catch{}
  if(!r?.ok)prefsFailed=true;
  else if(r.revision!==undefined)prefsView.revision=r.revision;
  return r;
 };
 const r=await (prefsWrite=prefsWrite.then(write,write));
 if(--prefsAsked)return;
 if(!r?.ok||!takeAnswer(r)){takePrefs(was);toast(r?.why==='changed'?I18.t('ui.theFileChangedCheckTheNewChoice'):I18.t('ui.couldnTChangeTheSettingTryAgain'));askPrefs()}
 else if(r.saved===false)toast('usage' in all&&all.usage==='off'||'prompts' in all&&all.prompts==='off'?I18.t('ui.couldnTSaveThisYetItIs'):I18.t('ui.couldnTSaveThisYetItIs2'));
 if(r?.ok&&ui.setup&&canSetUp()&&r.revision!==undefined)await askLayout('layoutForm');
 if(prefsNow.listLook==='detailed'&&(change.listLook||change.prompts==='on'))refreshListWords()
}

function refreshListWords(){
 if(loading)reloadSoon=true;else load();
}
// ---- The page ----
// A row is its name and its words; when: only where it does something; title: for the pointer; help: a line under it, only what the words cannot say. An answer of Off stands last.
const customView=(()=>{
 const find=$('#set-search'),sections=new Set();
 const fields=['fontSize','density','tabOrder','hideWork','hideUsage','pictures','cardTask','cardTime','cardWorkers','cardSize','listFilters'];
 function apply(other){
  for(const k of fields)root.dataset[k]=prefsNow[k];
  root.dataset.columns=prefsNow.listColumns.join(' ');
  for(const [key,name] of Object.entries({accent:'blue',needsColor:'owner',workingColor:'mint',quietColor:'gold',failedColor:'red'})){
   if(prefsNow[key])root.style.setProperty('--'+name,prefsNow[key]);else root.style.removeProperty('--'+name);
  }
  const host=$('.views'),usage=$('#usage');
  if(prefsNow.tabOrder==='usageFirst'&&host.firstElementChild!==usage)host.prepend(usage);
  else if(prefsNow.tabOrder!=='usageFirst'&&host.lastElementChild!==usage)host.append(usage);
  if(other('usageRange')&&prefsNow.usageRange!=='last')ui.usage={...ui.usage,range:prefsNow.usageRange};
  if(other('workerCards')&&prefsNow.workerCards!=='default')ui.workerCards=prefsNow.workerCards==='on';
  if(!booted||!data)return;
  if(other('workerCards'))botMap?.cards?.(ui.workerCards);
  if(prefsNow.hideWork==='on'&&ui.tab==='now')tabTo('map');
  if(['zoom','tilt'].some(other))customCamera(true);
  if(fields.concat(['workerCards','hiddenBots','lineWidth','lineMotion','hideIdle','listSort','listColumns']).some(other))drawMap();
  if(other('hideUsage')&&prefsNow.hideUsage!=='on')loadUsage();
  if(['hiddenAgents','agentOrder','warningPercent','usageRange','hideUsage'].some(other))drawUsage();
 }
 function filter(){
  const fold=s=>s.toLocaleLowerCase(I18.lang),term=fold(find.value.trim());let head,blocked=false,found=false;
  const hint=$('#set-hits');
  for(const el of setBox.children){
   if(el===hint)continue;
   if(el.matches('.set-g')){
    head=el;const b=el.firstElementChild;blocked=!term&&sections.has(b.id);b.setAttribute('aria-expanded',String(!blocked));head.hidden=!!term;continue;
   }
   const k=el.querySelector('[data-pref]')?.dataset.pref;
   const p=PREF_LIST.find(p=>p.key===k);
   const match=!term||fold([el.textContent,head?.textContent,el.querySelector('.set-n')?.title,p?.label,p?.description,p?.path].join(' ')).includes(term);
   if(el.id!=='set-marks')el.hidden=blocked||!match;
   else el.style.display=blocked||!match?'none':'';
   if(match&&head)head.hidden=false;
   if(match)found=true;
  }
  const file=term&&!orca.web?PREF_LIST.filter(p=>p.show==='file'&&fold([I18.t('pref.'+p.key),I18.t('hint.'+p.key),p.label,p.description,p.path].join(' ')).includes(term)).map(p=>p.path):[];
  const message=file.length?I18.t('ui.fileOnlyLayoutJsonFiles',{files:file.join(', ')}):term&&!found?I18.t('ui.noMatchingSettingsTryADifferentWord'):'';
  if(hint.textContent!==message)hint.textContent=message;
  hint.hidden=!message;
 }
 find.oninput=filter;
 $('#set-presets').onclick=e=>{
  const which=e.target.closest('[data-preset]')?.dataset.preset;if(!which)return;
  if(which==='standard'){choosePref({reset:true});return}
  const standard={listLook:'compact',motion:'on',density:'normal',botDetails:'chats',completedPreview:'10',workerCards:'default',hideUsage:'off',hideWork:'off',listFilters:'on',lineMotion:'on',cardTime:'on',cardWorkers:'on'};
  choosePref({...standard,...({simple:{motion:'calm',workerCards:'off',listFilters:'off',lineMotion:'off',cardTime:'off'},everything:{listLook:'detailed',workerCards:'on',density:'roomy'}}[which]||{})});
 };
 $('#guide-copy').hidden=!!orca.web;
 $('#guide-copy').onclick=async e=>{
  if(orca.web||!trusted(e))return;
  const r=await orca.plugin.request('copyGuide',{}).catch(()=>null);
  toast(r?.ok?I18.t('ui.instructionsCopiedPasteThemIntoYourAi'):I18.t('ui.couldNotCopyOpenConfigBotControl'));
 };
 if(orca.web)$('#set-files').dataset.lang='ui.viewSettingsStayInThisBrowser';
 $('#set-rows').addEventListener('click',e=>{
  const b=e.target.closest('[data-section]');if(!b)return;
  if(sections.has(b.id))sections.delete(b.id);else sections.add(b.id);
  find.value='';filter();
 });
function returnToBot(){
 const prev=ui.setBot;
 if(!prev||!data?.bots.includes(prev.id)||prev.tab!==ui.tab)return false;
 setupShown(false);
 openDetail(prev.id,null,prev.back?.opener,{pair:prev.pair?.peer});
 ui.back=prev.back;ui.target=prev.target;dBody.scrollTop=prev.scroll;
 return true;
}
 return {apply,filter,returnToBot};
})();
const SET_ROWS=()=>[
 {key:'language',head:I18.t('ui.look'),name:I18.t('ui.language'),title:orca.web?I18.t('ui.automaticFollowsTheBrowserLanguage'):I18.t('ui.automaticFollowsOrca'),words:{auto:I18.t('ui.automatic'),en:'English',ko:'한국어',ja:'日本語','zh-CN':'简体中文','zh-TW':'繁體中文',es:'Español',fr:'Français',de:'Deutsch',pt:'Português',ru:'Русский',tr:'Türkçe'}},
 {key:'theme',head:I18.t('ui.look'),name:I18.t('ui.theme'),words:{orca:I18.t('ui.followOrca'),light:I18.t('ui.light'),dark:I18.t('ui.dark')}},
 {key:'motion',name:I18.t('ui.motion'),title:I18.t('ui.calmStopsThePulsingOfWorkingCards'),help:()=>reduced.matches?I18.t('ui.offBecauseThisComputerIsSetTo'):'',words:{on:I18.t('ui.on'),calm:I18.t('ui.calm'),off:I18.t('ui.off')},fixed:()=>reduced.matches?'off':''},
 {key:'listLook',name:T.list.look,words:{compact:T.list.compact,first:T.list.first,detailed:T.list.detailed}},
 {key:'clock',name:I18.t('ui.clock'),words:{'24h':I18.t('ui.24Hour'),'12h':I18.t('ui.12Hour')}},
 {key:'open',name:I18.t('ui.openOn'),title:I18.t('ui.whatIsShownFirstWhenBotControl'),words:{last:I18.t('ui.whereIWas'),bots:I18.t('ui.bots'),work:I18.t('ui.work')}},
 {key:'botDetails',name:I18.t('ui.botDetails'),title:I18.t('ui.groupWorkersByChatOrStartWith'),words:{chats:I18.t('work.list.headings.2'),tasks:I18.t('ui.tasks')}},
 {key:'completedPreview',words:{'5':'5','10':'10','20':'20'}},
 {key:'usageView',name:I18.t('usage.viewLabel'),title:I18.t('ui.howAgentLimitsAreShownUnderUsage'),words:{table:I18.t('usage.viewTable'),timeline:I18.t('usage.viewTimeline')},when:()=>prefsNow.usage!=='off'},
 {key:'usageDisplay',words:{left:I18.t('usage.modeLeft'),used:I18.t('usage.modeUsed')},when:()=>prefsNow.usage!=='off'},
 {key:'paceGuide',words:{on:I18.t('ui.on'),off:I18.t('ui.off')},when:()=>prefsNow.usage!=='off'},
 ...['timeline','putOff','answerTimes','otherReply'].map(key=>({key,orca:key==='putOff'||key==='otherReply',words:{on:I18.t('ui.on'),off:I18.t('ui.off')}})),
 ...PREF_LIST.filter(p=>p.show==='menu'&&['density','fontSize','listSort','hideIdle'].includes(p.key)).map(p=>({key:p.key,words:Object.fromEntries(p.values.map(v=>[v,I18.t('choice.'+v)]))})),
 {key:'marks',part:'set-marks',orca:true}, // drawn by panel-setup.js
 {key:'layout',head:I18.t('work.list.map'),name:I18.t('ui.mapLayout'),title:I18.t('ui.howBotsWithoutAProjectOrGroup'),words:{scatter:I18.t('ui.scattered'),orbit:I18.t('ui.orbits')},when:p=>!layoutNow.seats&&(!p.length||p.length===1&&!p[0].groups.length||PROJECT_LIST.includes('shared'))},
 {key:'groupCircles',head:I18.t('work.list.map'),name:I18.t('ui.groupCircles'),title:I18.t('ui.aFaintCircleAroundBotsOfThe'),words:{on:I18.t('ui.on'),off:I18.t('ui.off')},when:p=>p.some(x=>x.groups.length)},
 {key:'projectAreas',head:I18.t('work.list.map'),name:I18.t('ui.projectAreas'),title:I18.t('ui.aSoftColouredAreaBehindEachProject'),words:{on:I18.t('ui.on'),off:I18.t('ui.off')},when:()=>PROJECT_LIST.includes('all')},
 {key:'allTab',head:I18.t('work.list.map'),name:I18.t('ui.allProjectsTab'),title:I18.t('ui.oneTabThatShowsEveryProjectTogether'),words:{on:I18.t('ui.on'),first:I18.t('ui.openFirst'),off:I18.t('ui.off')},when:p=>p.length>1},
 {key:'traces',head:I18.t('work.list.map'),name:I18.t('ui.linesStay'),title:I18.t('ui.howLongTheLineOfASingle'),words:{'3h':I18.t('ui.about3Hours'),'10h':I18.t('ui.about10Hours'),day:I18.t('ui.aDay')}},
 {key:'places',head:I18.t('work.list.map'),name:I18.t('ui.places'),title:I18.t('ui.whereTheBotsStandOnTheTabs'),words:{file:I18.t('ui.fixedFromYourFile'),auto:I18.t('ui.automatic')},when:()=>!!fileSeats},
 ...PREF_LIST.filter(p=>p.local&&p.show==='menu'&&p.key!=='displayName').map(p=>({key:p.key,orca:true,head:I18.t('ui.outsideThePanel'),words:{on:I18.t('ui.on'),off:I18.t('ui.off')}})),
 {key:'usage',head:I18.t('ui.whatIsRead'),name:I18.t('usage.title'),help:()=>!prefsNow.usage?UNSURE():
  I18.t(prefsView.remaining?'ui.tokensComeFromAllAiSessionsHere':'ui.tokensAreCountedFromAllAiSessions')+
  (orca.web?'':' '+I18.t('ui.codexCreditsHelp')),words:{full:I18.t('ui.limitsAndTokens'),limits:I18.t('ui.limitsOnly'),off:I18.t('ui.off')},orca:true},
 {key:'prompts',name:I18.t('ui.yourPrompts'),help:()=>!prefsNow.prompts?UNSURE():prefsNow.usage==='full'?T.list.promptsUsage:T.list.prompts,words:{on:I18.t('ui.show'),off:I18.t('ui.off')},orca:true},
 // file: kept in the layout file under this name, not with the choices above; Reset leaves it.
 {key:'askGemini',file:true,name:I18.t('ui.geminiLimits'),title:I18.t('ui.askedOfTheAntigravityCliAgy'),help:()=>fileNow('askGemini')==='limits and plan'?I18.t('ui.leavesAnEmptyConversationInAntigravityAgy'):'',words:{limits:I18.t('ui.limits'),'limits and plan':I18.t('ui.limitsAndPlan'),no:I18.t('ui.off')},when:()=>prefsNow.usage!=='off'},
 {key:'askGrok',file:true,name:I18.t('ui.grokPlan'),title:I18.t('ui.askedOfTheGrokCli'),help:()=>I18.t('ui.grokPlanHelp'),words:{plan:I18.t('ui.plan'),no:I18.t('ui.off')},when:()=>prefsNow.usage!=='off'},
 {key:'otherComputers',file:true,name:I18.t('ui.botsOnPairedComputers'),words:{true:I18.t('ui.on'),false:I18.t('ui.off')}}
].map(r=>{
 const p=PREF_LIST.find(c=>c.key===r.key);
 return p?{...r,section:({theme:'Look',language:'Look',usage:'What',statusBar:'Outside',notifications:'Outside'})[r.key]||'Map',name:r.name||I18.t('pref.'+p.key),title:r.title||I18.t('hint.'+p.key)||r.name||I18.t('pref.'+p.key),words:Object.fromEntries([...p.values].sort((a,b)=>Number(a==="off")-Number(b==="off")).map(v=>[v,r.words[v]||v]))}:r;
});
const UNSURE=()=>I18.t('ui.yourChoiceCouldNotBeReadSo');
const setBox=$('#set-rows'),setEl=$('#settings-menu');let setSig='';
// What the layout file says of a row, as panel-setup.js has it; what was pressed stands there until the worker has answered. None is marked while the file cannot be read.
const fileAsked={},fileShut=()=>!setupForm||!!STATE_SAYS[setupForm.state],fileNow=k=>fileAsked[k]?fileAsked[k].v:k==='webUsageDetails'?(fileShut()&&setupForm?.state!=='locked'?undefined:prefsView.webUsageDetails):setupForm&&(!fileShut()||setupForm.state==='locked')?setupForm.read?.[k]:undefined;
async function chooseFile(k,t){
 const mine=fileAsked[k]={v:{true:true,false:false}[t]??t};drawSettings();
 const r=await setLayout({op:'read',[k]:mine.v});if(fileAsked[k]!==mine)return;
 delete fileAsked[k];drawSettings();saysAbove(whySays(r));
}
const setRows=()=>SET_ROWS().filter(r=>!(r.orca&&orca.web)&&!(r.file&&!canSetUp())&&(!r.when||data&&r.when(layoutNow.projects)));
// Built when other rows can apply; a choice only changes the marks, so a button under a finger or with the focus stays.
function drawSettings(){
 if(setEl.hidden)return;
 const rows=setRows(),sig=I18.lang+rows.map(r=>r.key).join();
 if(sig!==setSig){
  setSig=sig;let head='';const at=setBox.contains(document.activeElement)&&document.activeElement.dataset;
  setBox.innerHTML=rows.map(r=>{if(r.part)return '<div id="'+r.part+'"></div>';const h=r.head&&r.head!==head?'<h3 class="set-g"><button data-section type="button" id="section-'+r.section+'">'+(head=r.head)+'</button></h3>':'';
   return h+'<div class="set-row"><span class="set-n" id="set-n-'+r.key+'"'+(r.title?' title="'+safe(r.title)+'"':'')+'>'+r.name+'</span><div class="seg" role="radiogroup" aria-labelledby="set-n-'+r.key+'" aria-describedby="set-h-'+r.key+'">'+
    Object.entries(r.words).map(([v,w])=>'<button type="button" role="radio" data-pref="'+r.key+'" data-v="'+v+'">'+w+'</button>').join('')+'</div><p class="set-h" id="set-h-'+r.key+'" hidden></p></div>'}).join('');
  const hint=document.createElement('p');
  hint.id='set-hits';hint.className='set-h';hint.setAttribute('role','status');setBox.prepend(hint);
  if(at)setBox.querySelector('[data-pref="'+at.pref+'"][data-v="'+at.v+'"]')?.focus();
 }
 for(const r of rows)if(!r.part){
  const on=r.file?String(fileNow(r.key)):r.fixed?.()||prefsNow[r.key],off=r.file?fileShut():!!r.fixed?.(),bs=[...setBox.querySelectorAll('[data-pref="'+r.key+'"]')],stop=bs.find(b=>b===document.activeElement)||bs.find(b=>b.dataset.v===on)||bs[0];
  for(const b of bs){b.setAttribute('aria-checked',String(b.dataset.v===on));b.setAttribute('aria-disabled',String(off));b.tabIndex=b===stop?0:-1}
  const h=$('#set-h-'+r.key),t=r.help?.()||'';if(h.textContent!==t)h.textContent=t;h.hidden=!t;
 }
 customView.filter();
 $('#set-problem').hidden=!prefsView.problem;$('#set-problem').textContent=prefsView.problem?.key?I18.t('warning.'+prefsView.problem.key,prefsView.problem):prefsView.problem||'';
 $('#set-reset').setAttribute('aria-disabled',String(PREF_LOOK.every(k=>Array.isArray(prefsNow[k])?!prefsNow[k].length:prefsNow[k]===PREF_DEFAULTS[k])));
 drawSetup();
}
// The settings stand in the column of the details (asideOn in panel.js): opening one closes the other, without a second slide.
function setupShown(on){if(!on){setupClosed();ui.setBot=null}ui.setup=on;setEl.hidden=!on;detail.classList.toggle('setup',on);detail.setAttribute('aria-labelledby',on?'s-title':'d-title');$('#settings').setAttribute('aria-expanded',String(on))}
// Switching between side-by-side and full-screen details/settings changes page flow. Do it on
// window resize, before the root ResizeObserver measures the document's height.
addEventListener('resize',()=>{
 if(asideOn()&&$('#app').clientWidth&&(ui.full===wide()))layoutMode();
});
// setFrom: the button elsewhere that opened them; closing them goes back there while it still stands.
let setFrom=null;
function setupFocusBack(){(setFrom?.offsetWidth?setFrom:$('#settings')).focus({preventScroll:true})}
function openSettings(key){
 setFrom=key?document.activeElement?.closest('button'):null;
 if(!ui.setup||detailClosing){
  const there=document.body.classList.contains('picked')&&!detailClosing,wasFull=ui.full;
  ui.setBot=ui.selected&&!detailClosing?{id:ui.selected,back:ui.back,target:ui.target,pair:ui.actPair,tab:ui.tab,scroll:dBody.scrollTop}:null;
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
setBox.addEventListener('click',e=>{const b=e.target.closest('[data-pref]');if(!b||b.getAttribute('aria-disabled')==='true')return;const on=b.getAttribute('aria-checked')==='true',k=b.dataset.pref;if(SET_ROWS().find(r=>r.key===k).file){if(!on)chooseFile(k,b.dataset.v)}else if(!on||!prefsView.saved)choosePref({[k]:b.dataset.v})});
// Arrows only move along a row; Enter or Space chooses. Passing over "Off" must not throw away what was read.
setBox.addEventListener('keydown',e=>{
 const b=e.target.closest('[data-pref]'),d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!b||!d||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();const bs=[...b.parentElement.children],n=bs[(bs.indexOf(b)+d+bs.length)%bs.length];for(const x of bs)x.tabIndex=x===n?0:-1;n.focus();
});
$('#set-reset').onclick=()=>{if($('#set-reset').getAttribute('aria-disabled')!=='true')choosePref({reset:true})};
if(orca.web)$('#set-files').hidden=true;
if(orca.web||inTab)$('#center-tab').hidden=true;

// 0.15.2: the browser view in an Orca window of its own (worker: web-open.mjs). Asked for each time the menu opens: it
// is dimmed, with the reason, where it cannot open. Not there unless the layout file turns the view on, nor in the browser view itself.
const WEB_WHY=()=>({elsewhere:I18.t('ui.onlyInOrcaOnTheComputerThat'),stopped:I18.t('ui.theWebViewIsTurnedOnBut'),device:I18.t('ui.thisComputerIsNotOnTheList'),address:I18.t('ui.tailscaleIsNotPublishingTheWebView')});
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
 if(!webBusy)webItem(!!r?.ok,r?.ok?'':WEB_WHY()[r?.reason]||I18.t('ui.couldNotCheckTheWebView'));
}
webRow();
$('#web-open').onclick=async()=>{
 if(webBusy||$('#web-open').getAttribute('aria-disabled')==='true')return;
 webBusy=true;webItem(false,I18.t('ui.opening'));
 let r=null;try{r=await orca.plugin.request('webOpen',{},{timeoutMs:60000})}catch{}
 webBusy=false;webItem(!!r?.ok||!WEB_WHY()[r?.reason],WEB_WHY()[r?.reason]||'');
 if(r?.ok){if(ui.setup)closeDetail()}
 else toast(I18.t('ui.couldnTOpenTheWebViewWhy',{why:WEB_WHY()[r?.reason]||I18.t('ui.tryAgain')}));
};
