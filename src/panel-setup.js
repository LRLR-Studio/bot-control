// The parts of the settings that a person fills in: You, Projects, a project, a new one. A press stores at once, a text on Enter or on leaving
// its field, never per key; nothing is drawn again under a field with text that is not stored yet. The layout file is the worker's to write (layout-side.mjs):
// this file sends one change at a time, each on the text it was made on, and draws from the answer.
// Classic script loaded after panel-settings.js.
// Reads from panel.js: $, data, ui, detail, orca, safe, toast, botMeta, nameOf, ownerName, normalizeOwnerName, setOwnerName, render, usageData, drawUsage, meName;
// panel-settings.js: setEl; panel-projects.js: layoutNow, takeLayout, syncPages, showPictures, picture; panel-owner.js: firstLetter; palette.js.
// panel-setup-bots.js: botsPart, groupsPart, moveFoot, paintMove.
// Provides to panel-settings.js: drawSetup, setupOpened, setupClosed; to panel.js: setupEscape; to panel-picture.js and panel-setup-bots.js: askLayout, showPage, leavePage, setupPage, and how rows, fields and lists look.
const {SWATCHES,pairOf,near:nearMeaning,asHex}=window.BotPalette;
const SAVE_FAILED=()=>I18.t('ui.couldnTSaveTryAgain');
// Why nothing can be changed at all, by the form's state.
const STATE_SAYS={get broken(){return I18.t('ui.layoutJsonIsNotValidJsonNothing')},get link(){return I18.t('ui.layoutJsonIsALinkBotControl')},get locked(){return I18.t('ui.layoutJsonIsWriteProtected')},get closed(){return I18.t('ui.layoutJsonCannotBeOpenedNothingCan')}};
const CHANGED=()=>I18.t('ui.layoutJsonWasChangedElsewhereTheNewer');
const WHY_SAYS={get changed(){return CHANGED()},get gone(){return CHANGED()},get four(){return I18.t('ui.fourProjectsAreTheMost')},get color(){return I18.t('ui.writeAColourLike2b6cb0')},get many(){return I18.t('ui.tenNamesAreTheMost')},get beginnings(){return I18.t('ui.twentyAreTheMost')},get forty(){return I18.t('ui.fortyGroupsAreTheMost')},get seated(){return I18.t('ui.itsPlacesAreFixedInYourFile')},get type(){return I18.t('ui.thisIsNotAPngJpegWebp')},get room(){return I18.t('ui.allPicturesTogetherMayBe180Kb')},get large(){return I18.t('ui.layoutJsonWouldBeLargerThan256')},get full(){return I18.t('ui.theDiskIsFullNothingWasChanged')},get reading(){return I18.t('ui.theBotsAreStillBeingReadTry')},get noundo(){return I18.t('ui.thisCanNoLongerBeUndoneYour')}};
const whySays=(r,name='',what='project')=>r?.ok?'':r?.why==='same'?I18.t('duplicate.'+what,{name:name.trim()}):r?.why==='name'?I18.t('name.'+what):STATE_SAYS[r?.why]||WHY_SAYS[r?.why==='many'&&r.at==='match'?'beginnings':r?.why]||SAVE_FAILED();

// ---- Fields ----
// key -> { get: the stored text, save: async text -> '' or why it was not taken, end: for a field that is there only while it is filled in, of: which one
// of several with this key }.
const setFields=new Map();
const setupHelp=(key,help='')=>'<p class="set-h" id="h-'+key+'"'+(help?'':' hidden')+'>'+safe(help)+'</p><p class="set-e" id="e-'+key+'" role="alert" hidden></p>';
function textField(key,{name,max,placeholder='',help='',get,save,end,of=''}){
 setFields.set(key,{get,save,end,of});
 return '<div class="set-row"><label class="set-n" for="f-'+key+'">'+safe(name)+'</label><input type="text" class="set-t" id="f-'+key+'" data-f="'+key+'" maxlength="'+max+'" placeholder="'+safe(placeholder)+'" value="'+safe(get())+'" autocomplete="off" spellcheck="false" aria-describedby="h-'+key+' e-'+key+'">'+setupHelp(key,help)+'</div>';
}
// What was said under a field or button stays there when its part is drawn anew.
const setupWhy=new Map();
function saysUnder(key,why){setupWhy.set(key,why||'');const e=$('#e-'+key);if(e){e.textContent=why||'';e.hidden=!why}$('#f-'+key)?.setAttribute('aria-invalid',String(!!why))}
function clearSetupNotes(){
 // The main page stays mounted while another page covers it.
 for(const k of setupWhy.keys())saysUnder(k,'');
 setupWhy.clear();
}
async function fieldDone(el){
 const key=el.dataset.f,f=setFields.get(key),v=el.value,page=setupPage;if(!f||el.dataset.asked===v)return;
 // While another text of it is on its way, the old one is a change.
 if(v===f.get()&&el.dataset.asked===undefined){delete el.dataset.typed;saysUnder(key,'');f.end?.();return}
 if(!el.dataset.typed)return; // drawn before a newer text was stored; nobody() typed this
 el.dataset.asked=v;let why;try{why=await f.save(v)}catch{why=SAVE_FAILED()}
 delete el.dataset.asked;await setupLet();if(el.value!==v)return; // typed on meanwhile
 // Why it was not taken is said above, or as a toast, once its field is gone: the press that left it may still be on its way to closing the page.
 // Of a new project that was given up nothing is said: nothing of it was to be stored.
 if(why){await new Promise(ok=>setTimeout(ok));const out=!ui.setup||setupLeaving;if(page?.kind==='new'&&(out||setupPage!==page))return;if(out){toast(why);return}if(setupPage!==page||!$('#e-'+key)||setFields.get(key)?.of!==f.of){saysAbove(why);return}}
 if(!why||why===CHANGED()){el.value=(setFields.get(key)||f).get();delete el.dataset.typed;setupWhy.set(key,why);if(!why)f.end?.()}
 drawSetup();saysUnder(key,why);
 // A simultaneous button press may already have replaced the field.
 if(why&&why!==CHANGED()&&!f.end){
  const input=$('#f-'+key);
  if(input&&input!==el&&!input.dataset.typed){input.value=v;input.dataset.typed='1'}
 }
}
// The key that ends a letter being put together (Hangul, Japanese) is no Enter and no Escape yet.
setEl.addEventListener('keydown',e=>{
 const el=e.target;if(e.isComposing||e.keyCode===229)return;
 if(el.dataset?.f&&e.key==='Enter'){e.preventDefault();fieldDone(el).then(()=>drawSetup());return}
 if(e.key!=='Escape')return;
 const f=setFields.get(el.dataset?.f);
 if(f&&el.value!==f.get()){e.preventDefault();e.stopPropagation();el.value=f.get();delete el.dataset.typed;saysUnder(el.dataset.f,'')}
 else if(f?.end){e.preventDefault();e.stopPropagation();f.end();drawSetup()}
 else if(el.id==='t-find'&&el.value)e.stopPropagation(); // Chrome empties it
});
setEl.addEventListener('input',e=>{if(e.target.dataset?.f)e.target.dataset.typed='1'});
// Drawn anew under the focus, a field is not left.
let setupDrawing=false;
setEl.addEventListener('focusout',e=>{if(e.target.dataset?.f&&!setupDrawing)fieldDone(e.target).then(()=>drawSetup())});

// ---- The layout file ----
// form: what the worker says of the file (formOf in layout-side.mjs), null until asked. One change after another, each on the newest text.
let setupForm=null,formFor=null,setupTurn=Promise.resolve();
function takeForm(r){
 if(!r?.form){formFor=null;return}setupForm=r.form; // no answer: the next drawing asks again
 // Why nothing could be changed is said no longer than it is so.
 const old=w=>Object.values(STATE_SAYS).includes(w)&&w!==STATE_SAYS[r.form.state];if(old(setupSaid))setupSaid='';for(const [k,w] of setupWhy)if(old(w))saysUnder(k,'');
 if(r.layout&&data){Object.assign(data,{layout:r.layout,meta:r.meta,icons:r.icons});takeLayout(data.layout);syncPages();render()}
 formFor=layoutNow.rev;drawSettings();
}
function askLayout(name,input={}){
 // A click may blur a field and save another choice together. Only dismiss
 // conflicts already on screen when this request was queued.
 const shown=[...setupWhy].filter(([,w])=>w===CHANGED()),above=setupSaid;
 const turn=setupTurn.then(async()=>{let r=null;try{r=await orca.plugin.request(name,name==='layoutForm'?{}:{rev:setupForm?.rev??'',...input},{timeoutMs:20000})}catch{}if(r?.ok&&name!=='layoutForm'){if(setupSaid===above)setupSaid='';for(const [k,w] of shown)if(setupWhy.get(k)===w)saysUnder(k,'')}takeForm(r);return r||{ok:false,why:'failed'}});
 setupTurn=turn.catch(()=>{});return turn;
}
const setLayout=change=>askLayout('setLayout',{change});
// Under the head, seen wherever the page is scrolled to: what no field or button on it can say.
let setupSaid='';
function saysAbove(t=''){setupSaid=t;const e=$('#s-say'),all=STATE_SAYS[setupForm?.state]||setupSaid;if(e.textContent!==all)e.textContent=all;e.hidden=!all}

// ---- Parts ----
// A part is drawn when its text is another one, and not under a field with text that is not stored yet: then when that is left. Nor while
// a button is held down: leaving a field for it stores the text, and a button that is made anew in between never hears of the press.
const setupDrawn=new Map();let setupHeld=null; // while held: { free: a promise, let: ends it }
setEl.addEventListener('pointerdown',()=>{if(!setupHeld){const h=setupHeld={};h.free=new Promise(ok=>{h.let=ok})}},true);
const setupLet=()=>setupHeld?.free,letGo=()=>{const h=setupHeld;setupHeld=null;h?.let()};
// What a button does may draw. A press on a label is followed by one on its box, which has to be there still.
// Done can uncover another button at exactly the same position.
setEl.addEventListener('click',(()=>{
 let done=null;
 return e=>{
  if(!e.target.closest('label'))letGo();
  const last=done;done=null;
  if(!e.detail)return; // keyboard
  if(last&&setupPage!==last.page&&e.timeStamp-last.at<400&&
     (e.detail>1||Math.hypot(e.clientX-last.x,e.clientY-last.y)<=4)){
   e.stopImmediatePropagation();e.preventDefault();return;
  }
  if(e.target.closest('#b-done'))done={page:setupPage,x:e.clientX,y:e.clientY,at:e.timeStamp};
 };
})(),true);
for(const n of ['pointerup','pointercancel','blur'])addEventListener(n,e=>{const h=setupHeld;if(h&&(n!=='blur'||e.target===window))setTimeout(()=>{if(setupHeld===h)letGo();drawSetup()})},true);
function drawPart(sel,html){
 const box=$(sel);if(setupHeld||setupDrawn.get(sel)===html&&(box.firstChild||!html))return;
 const a=document.activeElement,at=box.contains(a)?a.id:'',typed=!!at&&a.matches('input[type=text]'),caret=typed&&[a.selectionStart,a.selectionEnd];if(typed&&a.dataset.typed)return;
 // Keep a rejected value next to its validation message through a redraw.
 const rejected=[...box.querySelectorAll('[data-f][data-typed]')].filter(e=>setupWhy.get(e.dataset.f)&&!setFields.get(e.dataset.f)?.end);
 setupDrawn.set(sel,html);setupDrawing=true;box.innerHTML=html;setupDrawing=false;showPictures(box);for(const [k,why] of setupWhy)if(why&&box.querySelector('#e-'+k))saysUnder(k,why);
 for(const old of rejected){const field=box.querySelector('#'+old.id);if(field){field.value=old.value;field.dataset.typed='1'}}
 const e=at&&document.getElementById(at);if(e){e.focus({preventScroll:true});if(caret)e.setSelectionRange(...caret)}
}
// The browser view changes nothing; without Orca's data there is nothing to change.
const canSetUp=()=>!orca.web&&!!data&&!data.macOnly;
const setupHead=(t,more='')=>'<h3 class="set-g">'+t+more+'</h3>';
const setupButton=(id,act,t,more='')=>'<button type="button" class="btn" id="'+id+'" data-do="'+act+'"'+more+'>'+t+'</button>';
const amount=(n,what)=>I18.count(what,n);

// ---- You ----
async function saveOwnerName(name){
 const r=await orca.plugin.request('setOwnerName',{name,...(prefsView.revision!==undefined?{rev:prefsView.revision}:{})},{timeoutMs:15000}).catch(()=>null);if(!r?.ok)return SAVE_FAILED();
 data.ownerName=normalizeOwnerName(r.ownerName);setOwnerName(data.ownerName);if(usageData)drawUsage();render();return '';
}
const otherNames=()=>layoutNow.owner.names.join(', ');
function youPart(){
 const has=layoutNow.owner.photo;
 return setupHead(I18.t('ui.you'))+textField('name',{name:I18.t('ui.name'),max:40,placeholder:I18.t('ui.you'),help:I18.t('ui.alsoStandsInTheAnswersYouSend'),get:ownerName,save:saveOwnerName})+
  '<div class="set-row"><span class="set-n" id="n-photo">'+I18.t('ui.picture')+'</span><div class="s-pic"><span class="s-round" aria-hidden="true">'+(has?'<img alt="" draggable="false" data-art="owner">':safe(firstLetter(meName())))+'</span>'+
  setupButton('b-photo','photo',has?I18.t('ui.changePicture'):I18.t('ui.addPicture'),' data-file aria-describedby="n-photo"')+(has?setupButton('b-nophoto','nophoto',I18.t('ui.remove'),' data-file aria-label="'+I18.t('ui.removeYourPicture')+'"'):'')+'</div>'+setupHelp('photo')+'</div>'+
  textField('names',{name:I18.t('ui.otherNamesBotsUseForYou'),max:420,help:I18.t('ui.soThatWaitsForSamIsUnderstood'),get:otherNames,save:async v=>whySays(await setLayout({op:'owner',names:v.split(',')}))});
}

// ---- Projects ----
// The pictures of the AIs stand among the rows of Look (panel-settings.js).
const marksPart=()=>'<span class="set-n">'+I18.t('ui.picturesForClaudeCodexGemini')+'</span>'+['claude','codex','gemini'].map(k=>pictureRow('mark-'+k,k[0].toUpperCase()+k.slice(1),!!layoutNow.marks?.[k])).join('')+'<p class="set-h">'+I18.t('ui.inTheUsageCard')+'</p>';
// The bots of a project; null: those that belong to none. The shared ones are of all projects.
const botsIn=id=>(data?.bots||[]).filter(b=>b!=='ME').filter(b=>{const m=botMeta(b);return id===null?m?.project==='shared'&&m.group!=='shared':m?.project===id});
const plainColour=c=>c&&['light','dark'].every(t=>c[t].line===c[t].head&&c[t].line===c[t].tint)?{light:c.light.line,dark:c.dark.line}:null;
const dot=pair=>'<span class="s-dot" style="--l:'+pair.light+';--d:'+pair.dark+'" aria-hidden="true"></span>';
const sideDot=p=>p.color?dot({light:p.color.light.line,dark:p.color.dark.line}):'<span class="s-dot s-'+window.BotLayout.NAMES[p.side]+'" aria-hidden="true"></span>';
function projectsPart(){
 const ps=layoutNow.projects,none=ps.length?botsIn(null).length:0,full=ps.length>=4;
 return setupHead(I18.t('ui.projects'),' <span class="s-of">'+ps.length+' / 4</span>')+
  (ps.length?'<ul class="s-list">'+ps.map(p=>'<li><button type="button" class="s-item" id="p-'+safe(p.id)+'" data-do="project" data-id="'+safe(p.id)+'">'+sideDot(p)+'<b>'+safe(p.title)+'</b><span class="mut">'+amount(botsIn(p.id).length,'bot')+'</span><span class="mut" aria-hidden="true">›</span></button></li>').join('')+
   (none?'<li class="s-item"><span class="s-dot none" aria-hidden="true"></span><b>'+I18.t('ui.noProject')+'</b><span class="mut">'+amount(none,'bot')+'</span><span aria-hidden="true"></span></li>':'')+'</ul>'
   :'<p class="set-h">'+I18.t('ui.aProjectGivesItsBotsAColour')+'</p>')+
  (layoutNow.seats?'<p class="set-h">'+I18.t('ui.thisMapHasFixedPlacesABot')+'</p>':'')+
  setupButton('b-add','add',I18.t('ui.addProject'),' data-file'+(full?' disabled aria-describedby="h-add"':''))+setupHelp('add',full?WHY_SAYS.four:'');
}
// A project without a colour wears the one of its side, which nearly is one of these.
const SIDE_LIKE={'-1':['Teal','Sky'],1:['Orange'],'-2':['Sky'],2:['Pink']};
const usedBy=(s,but)=>layoutNow.projects.find(p=>p.id!==but&&(p.color?p.color.light.line===s.light&&p.color.dark.line===s.dark:SIDE_LIKE[p.side]?.includes(s.name)))?.title||'';
const sameColour=(a,b)=>!!a&&!!b&&a.light===b.light&&a.dark===b.dark;
// Which of the choices a colour is: a swatch's name, 'other' for any other plain one, 'file' for shades set by hand, '' for none.
function colourIs(pair,given){const s=SWATCHES.find(s=>sameColour(s,pair));return s?s.name:pair?'other':given?'file':''}
// pair: the plain colour now, or null; given: has the project any colour in the file; but: the project itself.
function colourRow(pair,given,but){
 const on=colourIs(pair,given),wide=setupPage.other||on==='other',typed=on==='other'?(sameColour(pairOf(pair.dark),pair)?pair.dark:pair.light):'',warn=pair&&nearMeaning(pair);
 const one=(v,name,inner,note='')=>'<button type="button" role="radio" class="s-sw" id="sw-'+v+'" data-do="colour" data-v="'+v+'" data-file aria-checked="'+(on===v)+'" tabindex="'+((on||SWATCHES[0].name)===v?0:-1)+'">'+inner+'<span>'+name+(note?'<small>'+safe(note)+'</small>':'')+'</span></button>';
 setFields.set('hex',{get:()=>typed,save:async v=>{const h=asHex(v);return h?chooseColour(pairOf(h)):v.trim()?WHY_SAYS.color:''}});
 return '<div class="set-row"><span class="set-n" id="n-colour">'+I18.t('ui.colour')+'</span><div class="s-sws" role="radiogroup" aria-labelledby="n-colour">'+
  SWATCHES.map(s=>{const by=usedBy(s,but);return one(s.name,I18.t('color.'+s.name),dot(s),by?I18.t('ui.usedByA',{a:by}):'')}).join('')+one('other',I18.t('ui.other'),on==='other'?dot(pair):'<span class="s-dot any" aria-hidden="true"></span>')+(on==='file'?one('file',I18.t('ui.fromYourFile'),'<span class="s-dot any" aria-hidden="true"></span>'):'')+'</div>'+
  (wide?'<div class="s-hex"><input type="color" id="c-any" data-file aria-label="'+I18.t('ui.pickAColour')+'" value="'+(typed||'#2b6cb0')+'"><input type="text" class="set-t" id="f-hex" data-f="hex" data-file maxlength="20" placeholder="'+'#2b6cb0'+'" value="'+typed+'" autocomplete="off" spellcheck="false" aria-label="'+I18.t('ui.colour')+'" aria-describedby="e-hex h-hex"></div>':'')+
  setupHelp('hex',warn?(warn==='purple'?I18.t('ui.closeToThePurpleOfDecisions'):I18.t('ui.closeToTheGreenOfWorkingBots')):'')+'</div>';
}
// On the page of a new project the colour is kept until Done, on a project's own it is stored.
async function chooseColour(pair){
 setupPage.other=false;
 if(setupPage.kind==='new'){setupPage.color=pair;drawSetup();return ''}
 return whySays(await setLayout({op:'project',id:setupPage.id,set:{color:pair}}));
}
const firstFree=()=>SWATCHES.find(s=>!usedBy(s))||SWATCHES[0];

// ---- Pages ----
// The page shown stands in the place of the list, and may stand on another one: { title, draw, gone: is what it is about no longer there, under: the page
// below, from: what gets the focus back, at: where that one was scrolled to, ... what is not stored yet }.
let setupPage=null,mainAt=0;
function showPage(page){
 const under=setupPage,at=$('#s-body').scrollTop;if(under)under.at=at;else mainAt=at;
 setupPage=Object.assign(page,{under,from:document.activeElement?.id||''});setupSaid='';clearSetupNotes();drawSetup();$('#s-body').scrollTop=0;
 ($('#s-page [data-first]')||$('#s-title')).focus({preventScroll:true});
}
function leavePage(to=setupPage?.from){
 if(!setupPage)return;const p=setupPage;p.left?.();setupPage=p.under;setupSaid='';clearSetupNotes();drawSetup();$('#s-body').scrollTop=setupPage?setupPage.at:mainAt;
 const e=to&&document.getElementById(to);(e&&!e.disabled&&e.offsetWidth?e:$('#s-title')).focus({preventScroll:!e});
}
// One of a few words, as in the rows of Look and Map.
const choice=(act,name,words,on,tip=()=>'')=>'<div class="seg" role="radiogroup" aria-label="'+name+'">'+Object.entries(words).map(([v,w],i)=>'<button type="button" role="radio" id="'+act+'-'+v+'" data-do="'+act+'" data-v="'+v+'" data-file aria-checked="'+(on===v)+'" tabindex="'+(on===v||!(on in words)&&!i?0:-1)+'"'+(tip(v)?' title="'+safe(tip(v))+'"':'')+'>'+w+'</button>').join('')+'</div>';

// A picture somebody gave: how it looks, and the way to another one or none. more: what stands under it once there is one.
function pictureRow(key,name,has,{help='',more='',cls=''}={}){
 return '<div class="set-row"><span class="set-n" id="n-'+key+'">'+safe(name)+'</span><div class="s-pic">'+(has?'<span class="s-art '+(cls||key.split('-')[0])+'" aria-hidden="true"><img alt="" draggable="false" data-art="'+key+'"></span>':'')+
  setupButton('b-'+key,'pic',has?I18.t('ui.change'):I18.t('ui.addPicture'),' data-k="'+key+'" data-name="'+safe(name)+'" data-file aria-describedby="n-'+key+'"')+(has?setupButton('x-'+key,'nopic',I18.t('ui.remove'),' data-k="'+key+'" data-file aria-describedby="n-'+key+'"'):'')+'</div>'+(has?more:'')+setupHelp(key,help)+'</div>';
}
const LOGO_WORDS=()=>({plain:I18.t('ui.asItIs'),tint:I18.t('ui.textColour'),plate:I18.t('ui.onBlack')});

// ---- A project ----
const projectNow=id=>layoutNow.projects.find(p=>p.id===id),projectForm=id=>setupForm?.projects.find(p=>p.id===id);
const setProject=async(id,set,name)=>whySays(await setLayout({op:'project',id,set}),name);
const anew=()=>PROJECT_LIST.includes('all')?I18.t('ui.theAllProjectsTabIsArrangedAnew'):'',SIDE_WORDS=()=>({left:I18.t('ui.left'),right:I18.t('ui.right'),top:I18.t('ui.top'),bottom:I18.t('ui.bottom')});
// A project with fixed places stays on its side, and the others cannot take it.
function sideRow(p,f){
 if(!f||f.seated)return '';const at=v=>setupForm.projects.find(q=>q.id!==p.id&&q.side===v),words=Object.fromEntries(Object.entries(SIDE_WORDS()).filter(([v])=>!at(v)?.seated));
 return '<div class="set-row"><span class="set-n">'+I18.t('ui.side')+'</span>'+choice('side',I18.t('ui.side'),words,f.side,v=>at(v)?I18.t('ui.changesPlacesWithA',{a:at(v).name}):'')+setupHelp('side',anew())+'</div>';
}
function orderRow(p){
 const ps=layoutNow.projects,i=ps.indexOf(p);if(ps.length<2)return '';
 return '<div class="set-row"><span class="set-n" id="n-order">'+I18.t('ui.tabOrder')+'</span><div class="s-btns">'+setupButton('b-earlier','order',I18.t('ui.earlier'),' data-v="-1" data-file aria-describedby="n-order"'+(i?'':' data-end'))+setupButton('b-later','order',I18.t('ui.later'),' data-v="1" data-file aria-describedby="n-order"'+(i<ps.length-1?'':' data-end'))+'</div>'+setupHelp('order',anew())+'</div>';
}
const projectPage=id=>({kind:'project',id,find:'',ticked:new Set(),last:'',rename:'',title:()=>projectNow(id)?.title||'',gone:()=>!projectNow(id),draw(){
 const p=projectNow(id),f=projectForm(id),short=()=>projectForm(id)?.short||'';
 return textField('p-name',{name:I18.t('ui.name'),max:60,get:()=>projectNow(id)?.title||'',save:v=>setProject(id,{name:v},v)})+
  textField('p-short',{name:I18.t('ui.shortName'),max:24,placeholder:short()?p.title.slice(0,24):p.short,help:I18.t('ui.forNarrowPlaces'),get:short,save:v=>setProject(id,{short:v})})+
  colourRow(plainColour(p.color),!!p.color,id)+
  pictureRow('icon-'+id,I18.t('ui.pictureOnItsBots'),p.icon)+pictureRow('logo-'+id,I18.t('ui.logoOnItsTab'),!!p.logo,{cls:'logo'+(p.logo?.style==='plate'?' plate':''),more:p.logo?choice('style',I18.t('ui.howTheLogoIsShown'),LOGO_WORDS(),p.logo.style):''})+
  sideRow(p,f)+orderRow(p)+
  textField('p-match',{name:I18.t('ui.newBotsJoinByName'),max:1300,placeholder:'SHOP-',help:I18.t('ui.newBotsJoinIfTheirNameBegins'),get:()=>projectForm(id)?.match.join(', ')||'',save:v=>setProject(id,{match:v.split(',')})})+groupsPart(id)+
  '<div class="set-row s-last">'+setupButton('b-remove','remove',I18.t('ui.removeProject'),' data-file aria-describedby="h-remove"')+setupHelp('remove',I18.t('ui.noBotOrChatIsDeleted'))+'</div>'+(botsIn(id).length?moveFoot():'');
}});
async function removeProject(){
 const p=projectNow(setupPage.id),n=botsIn(p.id).length,r=await setLayout({op:'removeProject',id:p.id});
 if(r.ok)toast(I18.t(n?'project.removed':'removed',{name:p.title,n}));else saysUnder('remove',whySays(r));
}
async function orderProject(b){
 const ids=layoutNow.projects.map(p=>p.id),i=ids.indexOf(setupPage.id),j=i+ +b.dataset.v;if(j<0||j>=ids.length)return;[ids[i],ids[j]]=[ids[j],ids[i]];
 const r=await setLayout({op:'orderProjects',ids});saysUnder('order',whySays(r));const e=$('#'+b.id);if(e?.disabled)$(b.id==='b-later'?'#b-earlier':'#b-later').focus();
}

// ---- A new project ----
// ---- Lists of bots ----
// Where a bot is, in words: its project and its group there. The shared ones go by the title of their circle, as on the map.
const sharedName=()=>I18.t('shared.all',{a:projectShort('shared')});
function whereIs(id){
 const m=botMeta(id),p=projectNow(m?.project),g=p?.groups.find(g=>g.id===m.group);
 return p?p.title+(g?' · '+g.title:''):m?.group==='shared'?sharedName():layoutNow.projects.length?I18.t('ui.noProject'):'';
}
const botIds=()=>(data?.bots||[]).filter(b=>b!=='ME'),byName=(a,b)=>nameOf(a).localeCompare(nameOf(b),undefined,{numeric:true});
// A bot in a list: with a box when it can be ticked, and with a way to its own page.
function botRow(id,{note=whereIs(id),tick=true,open=true}={}){
 const n=nameOf(id),k=safe(id),inner='<b>'+safe(n)+'</b><span class="mut">'+safe(note)+'</span>';
 return '<li data-name="'+safe((n+' '+(botMeta(id)?.name||'')).toLowerCase())+'">'+(tick?'<label class="s-item"><input type="checkbox" id="t-'+k+'" data-tick="'+k+'">'+inner+'</label>':'<span class="s-item">'+inner+'</span>')+
  (open?'<button type="button" class="s-go" id="o-'+k+'" data-do="bot" data-id="'+k+'" aria-label="'+safe(I18.t('ui.settingsOfA',{a:n}))+'" title="'+safe(I18.t('ui.settingsOfA',{a:n}))+'"><span aria-hidden="true">›</span></button>':'')+'</li>';
}
const findField=n=>n>=9?'<input type="search" class="set-t" id="t-find" placeholder="'+I18.t('ui.findABot')+'" aria-label="'+I18.t('ui.findABot')+'" autocomplete="off" spellcheck="false">':'';
const tickAll='<button type="button" class="s-link" id="t-all" data-do="all"></button>',nobody=()=>'<p class="set-h" id="t-none" hidden>'+I18.t('ui.noBotHasThisInItsName')+'</p>',noBots=()=>'<p class="set-h">'+I18.t('ui.orcaHasNoBotsYet')+'</p>';
// The list with which something new is filled: nothing is stored before Done.
const inProject=id=>projectNow(botMeta(id)?.project)?I18.t('project.in',{a:whereIs(id)}):'';
const tickList=(ids,note=inProject,empty='')=>'<div class="set-row"><span class="set-n" id="n-bots">'+I18.t('ui.bots')+' <span class="mut" id="t-count"></span></span>'+(ids.length?findField(ids.length)+tickAll+'<ul class="s-list s-ticks" aria-labelledby="n-bots">'+ids.map(id=>botRow(id,{open:false,note:note(id)})).join('')+'</ul>'+nobody():empty?'<p class="set-h">'+safe(empty)+'</p>':noBots())+'</div>';
const doneFoot=act=>'<div class="s-foot">'+setupButton('b-done',act,I18.t('state.done'),' data-file')+setupHelp('done')+'</div>';
// For a new project: those without one first, then the others in the order of their projects.
function newOrder(){const at=id=>{const i=layoutNow.projects.findIndex(p=>p.id===botMeta(id)?.project);return i+1};return botIds().sort((a,b)=>at(a)-at(b)||byName(a,b))}
// Names that begin alike, up to and with the first - _ : / or space, of two bots or more that have no project and none said of them in the file:
// each can become a project by its beginning alone, and later bots of that name are in it by themselves. The largest first.
function beginnings(){
 const by=new Map(),names=new Set(layoutNow.projects.map(p=>p.title.toLowerCase())),room=4-layoutNow.projects.length,out=[];if(!setupForm?.own)return [];
 for(const id of botsIn(null)){const name=botMeta(id).name,at=/^[^-_:/ ]+[-_:/ ](?=.)/.exec(name)?.[0];if(!at||Object.hasOwn(setupForm.own,id))continue;const k=at.toLowerCase(),g=by.get(k)||{match:at,n:0,one:name};g.n++;by.set(k,g)}
 for(const g of [...by.values()].sort((a,b)=>b.n-a.n||a.match.localeCompare(b.match))){const name=window.BotLayout.nice(g.match.slice(0,-1));if(g.n<2||!name||names.has(name.toLowerCase())||out.length>=room)continue;names.add(name.toLowerCase());out.push({...g,name})}
 return out;
}
function offerPart(page){
 const all=page.own?[]:beginnings();if(!all.length)return '';const on=all.filter(g=>!page.off.has(g.match)),g=all[0],rest=window.BotLayout.nice(g.one.slice(g.match.length));
 return '<div class="set-row s-offer"><span class="set-n" id="n-alike">'+I18.t('ui.theseNamesBeginAlike')+'</span><ul class="s-list" aria-labelledby="n-alike">'+all.map((g,i)=>'<li><label class="s-item"><input type="checkbox" id="al-'+i+'" data-begin="'+safe(g.match)+'"'+(page.off.has(g.match)?'':' checked')+'><b>'+safe(g.name)+'</b><span class="mut">'+amount(g.n,'bot')+' · '+safe(g.match)+'</span></label></li>').join('')+'</ul><div class="s-btns">'+
  setupButton('b-alike','alike',I18.t('makeProjects',{n:on.length}),' data-file'+(on.length?'':' data-end')).replace('"btn"','"btn main"')+setupButton('b-own','own',I18.t('ui.addMyOwn'))+'</div>'+setupHelp('alike',I18.t('ui.newBotsWithTheseNamesJoinBy',{a:g.one,b:rest}))+'</div>';
}
async function makeAlike(){
 const page=setupPage;if(page.busy)return;page.busy=true;const free=SWATCHES.filter(s=>!usedBy(s)),was=new Set(layoutNow.projects.map(p=>p.id));
 const r=await setLayout({op:'addProjects',projects:beginnings().filter(g=>!page.off.has(g.match)).map((g,i)=>{const {light,dark}=free[i]||SWATCHES[i];return {name:g.name,color:{light,dark},match:[g.match]}})});page.busy=false;if(setupPage!==page)return;
 if(r.ok)leavePage('p-'+layoutNow.projects.find(p=>!was.has(p.id))?.id);else saysUnder('alike',whySays(r));
}
const newPage=()=>({kind:'new',title:()=>I18.t('ui.newProject'),color:firstFree(),name:'',find:'',ticked:new Set(),last:'',off:new Set(),own:false,draw(){
 return offerPart(this)+textField('new',{name:I18.t('ui.name'),max:60,get:()=>this.name,save:async v=>{this.name=v;return ''}}).replace('<input','<input data-first')+colourRow(this.color,true,'')+tickList(newOrder())+doneFoot('done');
}});
const shownTicks=()=>[...document.querySelectorAll('#s-page .s-ticks li:not([hidden]) [data-tick]')];
// What on a page is not in its text, so that a tick or a letter in the search draws nothing again.
function paintTicks(){
 const p=setupPage,f=$('#t-find');if(!p?.ticked)return;if(f&&f.value!==p.find)f.value=p.find;const find=f?p.find.trim().toLowerCase():'',list=[...document.querySelectorAll('#s-page .s-ticks')];let seen=0;
 for(const li of document.querySelectorAll('#s-page .s-ticks li')){li.hidden=!li.dataset.name.includes(find);seen+=!li.hidden}
 for(const ul of list)ul.closest('.s-grp')?.classList.toggle('off',!!find&&!ul.querySelector('li:not([hidden])'));
 for(const c of document.querySelectorAll('#s-page [data-tick]'))c.checked=p.ticked.has(c.dataset.tick);
 const on=shownTicks(),all=on.length>0&&on.every(c=>c.checked),b=$('#t-all'),n=$('#t-count');if(n){const k=tickedNow().length;n.textContent=k?I18.t('ui.nSelected',{n:k}):''};
 if(b){b.textContent=I18.t((all?'clear':'select')+(find?'Shown':''),{n:on.length});b.hidden=!on.length}
 if($('#t-none'))$('#t-none').hidden=seen>0||!find;
 paintMove();
}
async function makeProject(){
 const p=setupPage,name=$('#f-new').value;if(p.busy)return;p.name=name;p.busy=true;
 const hex=$('#f-hex');if(hex&&hex.value!==setFields.get('hex').get()){const why=await setFields.get('hex').save(hex.value);if(why){p.busy=false;saysUnder('hex',why);hex.focus();return}}
 const there=new Set(data?.bots||[]),bots=[...p.ticked].filter(b=>there.has(b)),was=new Set(layoutNow.projects.map(x=>x.id));
 const r=await setLayout({op:'addProjects',projects:[{name,color:{light:p.color.light,dark:p.color.dark},...(bots.length?{bots}:{})}]});p.busy=false;if(setupPage!==p)return;
 if(r.ok){leavePage('p-'+layoutNow.projects.find(x=>!was.has(x.id))?.id);return}
 const why=whySays(r,name);if(r.why==='name'||r.why==='same'){saysUnder('new',why);$('#f-new').focus()}else saysUnder('done',why);
}

// ---- Drawing and pressing ----
function drawSetup(){
 if(setEl.hidden)return;const can=canSetUp();
 if(can&&formFor!==layoutNow.rev){formFor=layoutNow.rev;askLayout('layoutForm')}
 if(setupPage?.gone?.()){leavePage('b-add');return}
 // A long title is cut; its tip has the whole of it.
 const title=setupPage?setupPage.title():'';$('#s-title').textContent=title||I18.t('ui.settings');$('#s-title').title=title;$('#s-back').hidden=!setupPage;$('#s-main').hidden=!!setupPage;$('#s-page').hidden=!setupPage;
 drawPart('#set-you',can?youPart():'');drawPart('#set-projects',can?projectsPart():'');drawPart('#set-bots',can?botsPart():'');if($('#set-marks'))drawPart('#set-marks',can&&prefsNow.usage!=='off'?marksPart():'');
 if(!setupPage)drawPart('#s-page','');else if(setupPage.draw){drawPart('#s-page',setupPage.draw());paintTicks()}
 const undo=can&&setupPage?.kind!=='picture'?setupForm?.undo||'':'',b=$('#s-undo');if(!undo&&b===document.activeElement)$('#s-title').focus({preventScroll:true});b.hidden=!undo;const action=I18.t('undo.'+setupForm?.undoOp);
 b.title=!undo?'':I18.lang==='en'?'Undo: '+undo:[I18.t('work.undo'),action].filter(Boolean).join(' · ');
 const blocked=!!STATE_SAYS[setupForm?.state];for(const e of setEl.querySelectorAll('[data-file]'))e.disabled=blocked||'end' in e.dataset||e.id==='b-add'&&layoutNow.projects.length>=4;
 for(const k of ['names','p-name','p-short','p-match','g-name','s-name','label']){const e=$('#f-'+k);if(e)e.readOnly=blocked}
 saysAbove(setupSaid);
}
// Escape: from a page back to the list, then out.
const setupEscape=()=>!!setupPage&&(leavePage(),true);
// At the top of the page the column begins further down than where it stays when the page is scrolled: it ends with the window all the same,
// or what stands at its foot (Done) would be out of sight.
function setupTall(){if(ui.setup)detail.style.setProperty('--st',Math.max(16,Math.round(detail.parentElement.getBoundingClientRect().top))+'px')}
addEventListener('scroll',setupTall,{passive:true});addEventListener('resize',setupTall);
function setupOpened(){setupTall();setupClosed();setupSaid='';clearSetupNotes();formFor=null;drawSetup()}
function setupClosed(){for(;setupPage;setupPage=setupPage.under)setupPage.left?.()}
const SETUP_DOES={
 back:()=>leavePage(),add:()=>showPage(newPage()),project:b=>showPage(projectPage(b.dataset.id)),done:makeProject,remove:removeProject,order:orderProject,
 alike:makeAlike,own(){setupPage.own=true;drawSetup();$('#f-new').focus()},
 side:async b=>{if(b.getAttribute('aria-checked')!=='true')saysUnder('side',await setProject(setupPage.id,{side:b.dataset.v}))},
 photo:()=>openPicture({key:'owner',title:I18.t('ui.yourPicture'),then:'b-photo'}),
 nophoto:async()=>{const r=await askLayout('setPicture',{key:'owner',data:null});saysUnder('photo',whySays(r));if(r.ok)$('#b-photo').focus({preventScroll:true})},
 pic:b=>openPicture({key:b.dataset.k,title:b.dataset.name,then:b.id}),
 nopic:async b=>{const k=b.dataset.k,r=await askLayout('setPicture',{key:k,data:null});saysUnder(k,whySays(r));if(r.ok)$('#b-'+k)?.focus({preventScroll:true})},
 style:async b=>{if(b.getAttribute('aria-checked')!=='true')saysUnder('logo-'+setupPage.id,await setProject(setupPage.id,{logoStyle:b.dataset.v}))},
 undo:async()=>{const r=await askLayout('undoLayout');if(r.ok)toast(I18.t('ui.undone'));saysAbove(whySays(r))},
 all(){const on=shownTicks(),all=on.every(c=>c.checked);for(const c of on)setupPage.ticked[all?'delete':'add'](c.dataset.tick);paintTicks()},
 async colour(b){
  const v=b.dataset.v;if(v==='file')return;if(v==='other'){setupPage.other=true;drawSetup();$('#f-hex')?.focus();return}
  if(b.getAttribute('aria-checked')==='true')return;const s=SWATCHES.find(s=>s.name===v);saysUnder('hex',await chooseColour({light:s.light,dark:s.dark}));
 }
};
setEl.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]');if(b&&!b.disabled){SETUP_DOES[b.dataset.do]?.(b);return}
 const g=e.target.closest('[data-begin]');if(g){setupPage.off[g.checked?'delete':'add'](g.dataset.begin);drawSetup();return}
 const c=e.target.closest('[data-tick]'),p=setupPage;if(!c||!p?.ticked)return;
 const on=shownTicks(),i=on.indexOf(c),j=on.findIndex(x=>x.dataset.tick===p.last),many=e.shiftKey&&j>=0?on.slice(Math.min(i,j),Math.max(i,j)+1):[c];
 for(const x of many)p.ticked[c.checked?'add':'delete'](x.dataset.tick);p.last=c.dataset.tick;paintTicks();
});
setEl.addEventListener('input',e=>{if(e.target.id==='t-find'){setupPage.find=e.target.value;paintTicks()}});
setEl.addEventListener('change',async e=>{if(e.target.id==='c-any'){const h=asHex(e.target.value);if(h)saysUnder('hex',await chooseColour(pairOf(h)))}});
// Arrows move along the colours and words, as along the other choices; Enter or Space chooses.
setEl.addEventListener('keydown',e=>{
 const b=e.target.closest?.('[role=radio][data-do]'),d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!b||!d||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();const bs=[...b.parentElement.children],n=bs[(bs.indexOf(b)+d+bs.length)%bs.length];for(const x of bs)x.tabIndex=x===n?0:-1;n.focus();
});
