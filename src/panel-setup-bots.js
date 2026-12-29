// The bots in the settings: all of them in one list, the groups of a project, and moving any number of them at once. One press is one change of the
// file and one step of Undo, however many bots it is for. The rest of the settings is in panel-setup.js.
// Classic script loaded after panel-setup.js.
// Reads from panel.js: $, safe, toast, orca, ui, ICONS, botMeta, nameOf; panel-projects.js: layoutNow, pictureKey; panel-settings.js: setEl, openSettings; panel-setup.js: setupPage, showPage, leavePage, setLayout,
// setupForm, canSetUp, pictureRow, whySays, saysUnder, textField, setupHead, setupHelp, setupButton, choice, amount, botIds, byName, botRow, botsIn, whereIs, findField, tickAll, nobody(), noBots(), tickList, doneFoot, projectNow, projectForm, setupHeld, drawSetup, SETUP_DOES.
// Provides to panel-setup.js: botsPart, groupsPart, moveFoot, paintMove.
const listItem=(id,act,name,n)=>'<li><button type="button" class="s-item plain" id="'+id+'" data-do="'+act+'"><b>'+name+'</b><span class="mut">'+amount(n,'bot')+'</span><span class="mut" aria-hidden="true">›</span></button></li>';
const sharedBots=()=>botIds().filter(b=>botMeta(b)?.group==='shared');
const botsPart=()=>setupHead(I18.t('ui.bots'))+(botIds().length?'<ul class="s-list">'+listItem('b-bots','bots',I18.t('ui.allBots'),botIds().length)+(layoutNow.projects.length?listItem('l-shared','shared',safe(sharedName()),sharedBots().length):'')+'</ul>':noBots());

// ---- Move to ----
// The button at the foot of a list, and above it, once it is pressed, where the ticked ones can go.
const moveBox=()=>'<div id="m-list" class="s-move" role="group" aria-label="'+I18.t('ui.moveTo')+'" hidden></div><div class="s-btns">'+(setupPage?.kind==='bot'?'':'<span id="t-count" class="mut"></span>')+setupButton('m-open','move',I18.t('ui.moveTo')+' <span aria-hidden="true">▾</span>',' data-file aria-expanded="false" aria-controls="m-list"')+'</div>'+setupHelp('move');
const moveFoot=()=>layoutNow.projects.length?'<div class="s-foot">'+moveBox()+'</div>':'';
// Only those the page is about: one that was moved away, on its own page or in another window, is seen there no more.
const tickedNow=()=>{const p=setupPage,there=new Set(botIds());return [...p?.ticked||[]].filter(b=>there.has(b)&&(!['project','group'].includes(p.kind)||botMeta(b)?.project===p.id)&&(p.kind!=='shared'||botMeta(b)?.group==='shared'))};
// { v, t: words, h: a heading before it }: g:<group> or g: for none, new, p:<project>, shared, none. Where all of them already are is left out, and the
// groups when all are on another computer: those stand in Coordination whatever group is said.
function moveChoices(ids){
 const ms=ids.map(id=>botMeta(id)),all=f=>ms.every(f),p=projectNow(ms[0]?.project),out=[];
 if(p&&all(m=>m.project===p.id)&&!all(away)){
  const groups=[...p.groups.filter(g=>!all(m=>m.group===g.id)).map(g=>({v:'g:'+g.id,t:g.title})),...p.groups.length&&!all(m=>m.group==='ungrouped')?[{v:'g:',t:I18.t('ui.ungrouped')}]:[],{v:'new',t:I18.t('ui.newGroup')}];groups[0].h=I18.t('ui.groupsOfA',{a:p.title});out.push(...groups);
 }
 const other=[...layoutNow.projects.filter(q=>!all(m=>m.project===q.id)).map(q=>({v:'p:'+q.id,t:q.title})),...all(m=>m.group==='shared')?[]:[{v:'shared',t:sharedName()}],...all(m=>m.project==='shared'&&m.group!=='shared')?[]:[{v:'none',t:I18.t('ui.noProject')}]];
 if(other.length)other[0].h=I18.t('ui.projects');return [...out,...other];
}
const away=m=>m?.role==='remote';
// Said under the choices, where a group would do nothing for one of them.
function helpAway(ids){
 const ms=ids.map(id=>botMeta(id)),on=setupPage.moving&&ms.some(away)&&!!projectNow(ms[0]?.project)&&ms.every(m=>m?.project===ms[0].project),h=$('#h-move');
 if(h){h.textContent=on?I18.t('ui.botsOnAnotherComputerStayInCoordination'):'';h.hidden=!on}
}
let moveSeen='';
function paintMove(){
 const b=$('#m-open'),box=$('#m-list');if(!b||setupHeld)return;const ids=tickedNow(),on=ids.length>0,foot=b.closest('.s-foot');if(!on)setupPage.moving=false;
 // On a project's page, which is about more than its bots, the foot is there once one is ticked.
 if(foot)foot.hidden=!on&&setupPage.kind==='project';const open=!!setupPage.moving;
 b.setAttribute('aria-disabled',String(!on));b.setAttribute('aria-expanded',String(open));box.hidden=!open;
 helpAway(ids);const html=open?moveChoices(ids).map(({v,t,h})=>(h?'<p class="set-n">'+safe(h)+'</p>':'')+'<button type="button" class="s-item" id="m-'+safe(v)+'" data-do="moveTo" data-v="'+safe(v)+'" data-file><b>'+safe(t)+'</b></button>').join(''):'';
 if(html!==moveSeen||!box.firstChild){const at=box.contains(document.activeElement)?document.activeElement.id:'';moveSeen=html;box.innerHTML=html;if(at)(document.getElementById(at)||b).focus({preventScroll:true})}
}
async function moveTo(v){
 const page=setupPage,ids=tickedNow(),pid=botMeta(ids[0])?.project,placed=ids.some(id=>['manager','ops'].includes(botMeta(id).role));
 if(v==='new'){showPage(groupPage(pid,ids));return}
 const set=v.startsWith('g:')?{group:v.slice(2)||null,...(placed?{role:'member'}:{})}:{project:v==='shared'?'shared':v==='none'?null:v.slice(2)};
 const r=await setLayout({op:'bots',ids,set});if(setupPage!==page)return;
 if(r.ok){page.moving=false;if(page.kind!=='bot')page.ticked.clear();drawSetup();($('#m-open')?.offsetWidth?$('#m-open'):$('#t-all'))?.focus({preventScroll:true})}saysUnder('move',whySays(r));
}

// ---- All bots ----
const allPage=()=>({kind:'bots',title:()=>I18.t('ui.allBots'),find:'',ticked:new Set(),last:'',draw(){
 const ids=botIds().sort(byName),tick=layoutNow.projects.length>0;
 return ids.length?'<div class="set-row">'+findField(ids.length)+(tick?tickAll:'')+'<ul class="s-list s-ticks" aria-label="'+I18.t('ui.bots')+'">'+ids.map(id=>botRow(id,{tick})).join('')+'</ul>'+nobody()+'</div>'+moveFoot():noBots();
}});

// ---- The shared bots ----
// They are seen on every tab, beside every project. The title is the one of their circle.
const sharedPage=()=>({kind:'shared',title:()=>I18.t('ui.sharedBots'),find:'',ticked:new Set(),last:'',draw(){
 const ids=sharedBots().sort(byName);
 return textField('s-name',{name:I18.t('ui.title'),max:60,placeholder:I18.t('ui.shared'),get:()=>setupForm?.shared||'',save:async v=>whySays(await setLayout({op:'shared',name:v}))})+pictureRow('shared',I18.t('ui.pictureOnItsBots'),layoutNow.shared.icon)+
  setupHead(I18.t('ui.bots'))+(ids.length?findField(ids.length)+tickAll+'<ul class="s-list s-ticks" aria-label="'+I18.t('ui.bots')+'">'+ids.map(id=>botRow(id,{note:SHARED_SAYS[botMeta(id).role]||''})).join('')+'</ul>'+nobody():'<p class="set-h s-none">'+I18.t('ui.noBotsYet')+'</p>')+
  '<div class="s-btns">'+setupButton('b-bots-in','botsIn',I18.t('ui.addBots'),' data-file')+'</div>'+(ids.length?moveFoot():'');
}});

// ---- One bot ----
// Where it stands among its own. Those of all projects stand above and below the owner instead.
const PLACE_WORDS={get member(){return I18.t('ui.inItsGroup')},get manager(){return I18.t('ui.besideYou')},get ops(){return I18.t('ui.inCoordination')}},SHARED_PLACES={get member(){return I18.t('ui.withTheOthers')},get manager(){return I18.t('ui.aboveYou')},get ops(){return I18.t('ui.belowYou')}},SHARED_SAYS={get manager(){return I18.t('ui.aboveYou2')},get ops(){return I18.t('ui.belowYou2')}};
const setBot=async(id,set)=>whySays(await setLayout({op:'bots',ids:[id],set}));
function placeRow(id,m){
 const shared=m.group==='shared';if(!shared&&!projectNow(m.project))return '';
 return '<div class="set-row"><span class="set-n">'+I18.t('ui.place')+'</span>'+(m.role==='remote'?'<p class="set-h">'+I18.t('ui.onAnotherComputerFromYourFile')+'</p>':choice('place',I18.t('ui.place'),shared?SHARED_PLACES:PLACE_WORDS,m.role))+
  setupHelp('place',m.role==='remote'?'':shared?I18.t('ui.onlyOneBotStandsAboveYouAnd'):I18.t('ui.onlyOneBotOfAProjectStands'))+'</div>';
}
const botPage=id=>({kind:'bot',id,title:()=>nameOf(id),gone:()=>!botMeta(id),find:'',ticked:new Set([id]),draw(){
 const m=botMeta(id),label=()=>setupForm?.own?.[id]||'',f=projectForm(m.project),at=whereIs(id);
 return textField('label',{name:I18.t('ui.nameOnTheCard'),max:64,placeholder:label()?m.name:m.display,help:I18.t('ui.itsNameInOrcaStays')+(m.name===m.display?'.':': '+m.name+'.'),get:label,save:v=>setBot(id,{label:v})})+
  (layoutNow.projects.length?'<div class="set-row"><span class="set-n">'+I18.t('ui.projectAndGroup')+'</span><p class="s-at">'+safe(at)+(placeless(id,f)?' <span class="mut">'+I18.t('ui.noFixedPlace')+'</span>':'')+'</p>'+moveBox()+'</div>':'')+placeRow(id,m)+
  '<div class="set-row"><span class="set-n" id="n-glyph">'+I18.t('ui.symbol')+'</span><div class="s-gls" role="radiogroup" aria-labelledby="n-glyph">'+window.BotLayout.GLYPHS.map(g=>'<button type="button" role="radio" class="s-gl" id="gl-'+g+'" data-do="glyph" data-v="'+g+'" data-file aria-checked="'+(m.icon===g)+'" tabindex="'+(m.icon===g?0:-1)+'" aria-label="'+g+'" title="'+g+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+ICONS[g]+'</svg></button>').join('')+'</div>'+
  setupHelp('glyph',pictureKey(id)?I18.t('ui.notSeenNowTheProjectSPicture'):'')+'</div>';
}});

// ---- Groups of a project ----
// A bot of a map with fixed places that has none there: it takes a free one.
// Said only while the map uses the fixed places (Places in the settings).
const placeless=(id,f)=>!!f?.seated&&!!layoutNow.seats&&!layoutNow.seats.seats?.[botMeta(id)?.seat];
const ROLE_SAYS={get manager(){return I18.t('ui.besideYou2')},ops:'',get remote(){return I18.t('ui.onAnotherComputer')}};
function groupsPart(id){
 const p=projectNow(id),f=projectForm(id),ids=botsIn(id).sort(byName),of=g=>ids.filter(b=>botMeta(b).group===g),first=of('coordination').find(b=>botMeta(b).role==='manager');
 const list=(rows,note=()=>'')=>rows.length?'<ul class="s-list s-ticks">'+rows.map(b=>botRow(b,{note:[note(b),placeless(b,f)?I18.t('ui.noFixedPlace2'):''].filter(Boolean).join(' · ')})).join('')+'</ul>':'<p class="set-h s-none">'+I18.t('ui.noBotsYet')+'</p>';
 const part=(head,rows,note)=>'<div class="s-grp">'+(head?'<div class="s-gh">'+head+'</div>':'')+list(rows,note)+'</div>';
 const group=g=>part(setupPage?.rename===g.id?textField('g-name',{name:I18.t('ui.nameOfTheGroup'),max:60,of:g.id,get:()=>projectNow(id)?.groups.find(x=>x.id===g.id)?.title||'',save:async v=>whySays(await setLayout({op:'group',project:id,id:g.id,name:v}),v,'group'),end:()=>endRename(g.id)})
  :'<b>'+safe(g.title)+'</b>'+setupButton('gr-'+g.id,'rename',I18.t('ui.rename'),' data-id="'+g.id+'" data-file aria-label="'+safe(I18.t('ui.renameA',{a:g.title}))+'"').replace('"btn"','"s-link"')+setupButton('gx-'+g.id,'ungroup',I18.t('ui.remove'),' data-id="'+g.id+'" data-file aria-label="'+safe(I18.t('ui.removeA',{a:g.title}))+'"').replace('"btn"','"s-link"'),of(g.id));
 const lead=of('coordination'),rest=of('ungrouped');
 return setupHead(I18.t('ui.groupsAndBots'))+findField(ids.length)+(ids.length?tickAll:'')+(lead.length?part('<b>'+I18.t('ui.coordination')+'</b>',lead,b=>b!==first&&botMeta(b).role==='manager'?'':ROLE_SAYS[botMeta(b).role]||''):'')+p.groups.map(group).join('')+
  (rest.length||!p.groups.length?part(p.groups.length||lead.length?'<b>'+I18.t('ui.ungrouped')+'</b>':'',rest):'')+nobody()+
  '<div class="s-btns">'+setupButton('b-group','group',I18.t('ui.addGroup'),' data-file')+setupButton('b-bots-in','botsIn',I18.t('ui.addBots'),' data-file')+'</div>'+setupHelp('groups');
}
// The first name may be stored only when the next group's is already being written.
function endRename(gid){if(setupPage?.rename!==gid)return;setupPage.rename='';setTimeout(()=>{if(document.activeElement===document.body)$('#gr-'+gid)?.focus({preventScroll:true})})}
async function removeGroup(gid){
 const p=projectNow(setupPage.id),g=p.groups.find(g=>g.id===gid),n=botsIn(p.id).filter(b=>botMeta(b).group===gid).length,r=await setLayout({op:'removeGroup',project:p.id,id:gid});
 if(r.ok){toast(I18.t(n?'group.removed':'removed',{name:g.title,n,p:p.title}));if(document.activeElement===document.body)$('#b-group')?.focus({preventScroll:true})}saysUnder('groups',whySays(r));
}
// Both keep what is ticked until Done, and then send all of it as one change.
// Those on another computer stand in Coordination whatever group is said, so they are not offered.
const groupPage=(pid,ids=[])=>({kind:'group',id:pid,title:()=>I18.t('ui.newGroup2'),gone:()=>!projectNow(pid),name:'',find:'',ticked:new Set(ids.filter(b=>!away(botMeta(b)))),last:'',draw(){
 return textField('g-new',{name:I18.t('ui.name'),max:60,get:()=>this.name,save:async v=>{this.name=v;return ''}}).replace('<input','<input data-first')+tickList(botsIn(pid).filter(b=>!away(botMeta(b))).sort(byName),b=>{const g=projectNow(pid).groups.find(g=>g.id===botMeta(b)?.group);return g?I18.t('project.in',{a:g.title}):''},I18.t(botsIn(pid).length?'ui.botsOnAnotherComputerStayInCoordination':'ui.noBotsYet'))+doneFoot('groupDone');
}});
// pid: a project, or 'shared'.
const joinPage=pid=>({kind:'join',id:pid,title:()=>I18.t('ui.addBotsToA',{a:projectNow(pid)?.title||sharedName()}),gone:()=>pid!=='shared'&&!projectNow(pid),find:'',ticked:new Set(),last:'',draw(){return tickList(newOrder().filter(b=>pid==='shared'?botMeta(b)?.group!=='shared':botMeta(b)?.project!==pid))+doneFoot('joinDone')}});
async function pageDone(change,why){
 const page=setupPage;if(page.busy)return;page.busy=true;const r=await setLayout(change);page.busy=false;if(setupPage!==page)return;
 if(r.ok){const under=page.under;if(under?.ticked&&under.kind!=='bot')under.ticked.clear();if(under)under.moving=false;leavePage()}else why(r);
}
Object.assign(SETUP_DOES,{
 bots:()=>showPage(allPage()),
 move(){if(!tickedNow().length)return;setupPage.moving=!setupPage.moving;paintMove();if(setupPage.moving)$('#m-list button')?.focus({preventScroll:true})},
 moveTo:b=>moveTo(b.dataset.v),
 group:()=>showPage(groupPage(setupPage.id)),botsIn:()=>showPage(joinPage(setupPage.id||'shared')),shared:()=>showPage(sharedPage()),bot:b=>showPage(botPage(b.dataset.id)),
 place:async b=>{if(b.getAttribute('aria-checked')!=='true')saysUnder('place',await setBot(setupPage.id,{role:b.dataset.v}))},
 glyph:async b=>{if(b.getAttribute('aria-checked')!=='true')saysUnder('glyph',await setBot(setupPage.id,{icon:b.dataset.v==='bot'?null:b.dataset.v}))},
 rename(b){saysUnder('g-name','');setupPage.rename=b.dataset.id;drawSetup();const e=$('#f-g-name');e?.focus();e?.select()},
 ungroup:b=>removeGroup(b.dataset.id),
 groupDone(){const p=setupPage,name=$('#f-g-new').value,bots=tickedNow();p.name=name;return pageDone({op:'addGroup',project:p.id,name,...(bots.length?{bots}:{})},r=>{const at=['name','same'].includes(r.why)?'g-new':'done';saysUnder(at,whySays(r,name,'group'));if(at==='g-new')$('#f-g-new').focus()})},
 joinDone(){const ids=tickedNow();if(!ids.length){leavePage();return}return pageDone({op:'bots',ids,set:{project:setupPage.id}},r=>saysUnder('done',whySays(r)))}
});
// From the details of a bot to its page.
if(orca.web)$('#d-edit').hidden=true;
$('#d-edit').onclick=()=>{const id=ui.selected;if(!id||!botMeta(id)||!canSetUp())return;openSettings();showPage(botPage(id))};
// Escape closes the list of places first.
setEl.addEventListener('keydown',e=>{if(e.key==='Escape'&&setupPage?.moving&&!e.isComposing){e.preventDefault();e.stopPropagation();setupPage.moving=false;paintMove();$('#m-open')?.focus()}});
