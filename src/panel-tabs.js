// Project tabs, the Work list's sideways swipe, and the Bots/Work tabs.
// Classic script loaded after panel-map.js: no build step, no extra window globals.
// Reads from panel.js: $, map, botMap, ui, data, st, projInd, T, beside, detailClosing, still, clampN, fill, saveUi, projectScope, groups, workList, setHover, layoutMode, drawWorkStrip, drawNow, nowDrawnKey, fitChains, clampContexts, clampBodies, drawSelf, freshness, keep; panel-projects.js: PROJECT_LIST, pageTitle, pageLabel; panel-arrival.js: linesGone; panel-map.js: drawMap, mapEmpty; panel-hover.js: hidePeek.
// Provides to panel.js: syncBleed, drawProjectTabs, projectTo, tabTo, tabsAgree, indicator, drawTabs.
// ---- Projects ----
// How far the map may reach past the content to each window edge. Beside the content (0.10.4) the details lie over
// it: the map keeps its width and is told how much of it is covered.
function syncBleed(){
 const mv=$('#mapview');if(!mv||ui.tab!=='map')return;
 const r=mv.getBoundingClientRect(),cw=document.documentElement.clientWidth;
 if(!r.width)return;
 const d=$('#detail'),side=beside(),dr=!side&&getComputedStyle(d).display!=='none'&&!document.body.classList.contains('full')?d.getBoundingClientRect():null;
 const right=dr&&dr.width&&dr.left>=r.right-1?dr.left-8:cw;
 for(const [k,v] of [['--bleed-l',r.left],['--bleed-r',right-r.right]]){const px=Math.max(0,Math.floor(v))+'px';if(mv.style.getPropertyValue(k)!==px)mv.style.setProperty(k,px)}
 const over=side&&ui.selected&&!detailClosing?Math.max(0,cw-(parseFloat(d.style.getPropertyValue('--dl'))||cw)):0;
 botMap?.cover(over,ui.selected,over&&Math.max(0,over-parseFloat($('.body').style.getPropertyValue('--dw')))); // on a very wide window the map shows to the right of the column too
}
let barSeen=''; // what the row of tabs was last lined up for: scrolled by hand, it stays until that changes
function syncProjectIndicator(){
 const tab=$('#ptab-'+ui.project);
 if(!projInd||!tab?.offsetWidth)return;
 projInd.style.width=tab.offsetWidth+'px';
 projInd.style.transform='translateX('+tab.offsetLeft+'px)';
 const box=tab.parentElement,seen=ui.project+' '+box.clientWidth;if(seen===barSeen)return;barSeen=seen;
 if(box.scrollWidth>box.clientWidth)box.scrollLeft=tab.offsetLeft-(box.clientWidth-tab.offsetWidth)/2;
}
// What the tab of all projects counts: every bot, those without a project too.
const allCounts=()=>{const l=Object.values(st.projects),n=k=>l.reduce((s,p)=>s+(p[k]||0),0);return {bots:data.bots,workingCount:n('workingCount'),decisionCount:n('decisionCount'),handedCount:n('handedCount')}};
function drawProjectTabs(){
 for(const pid of PROJECT_LIST){
  const tab=$('#ptab-'+pid),meta=$('#pmeta-'+pid);
  if(!tab||!meta)continue;
  const on=ui.project===pid;
  tab.setAttribute('aria-selected',String(on));
  tab.tabIndex=on?0:-1;
  const p=pid==='all'?st?.projects&&allCounts():st?.projects?.[pid];
  if(!p){meta.innerHTML='';continue}
  const parts=[];
  if(p.workingCount>0)parts.push('<span class="pt-work"><i class="dot" aria-hidden="true"></i>'+p.workingCount+'<span class="pt-word"> '+I18.t('ui.working')+'</span></span>');
  // 0.10.4: ◆ counts what still waits for the owner; an answer on its way to its bot shows as ◌.
  const sentN=p.handedCount||0,decN=p.decisionCount-sentN;
  if(decN>0)parts.push('<span class="pt-dec">◆ '+decN+'</span>');
  else if(sentN)parts.push('<span class="pt-sent">◌ '+sentN+'</span>');
  if(!parts.length&&p.bots.length)parts.push('<span class="pt-word">'+I18.t('ui.idle')+'</span>');
  const html=parts.join('');
  if(meta.innerHTML!==html)meta.innerHTML=html;
  const titleParts=[pageTitle(pid)];
  if(p.workingCount)titleParts.push(fill(T.list.working,{n:p.workingCount}));
  if(decN>0)titleParts.push(I18.count('decision',decN));
  if(sentN)titleParts.push(I18.count('sent',sentN));
  tab.title=titleParts.join(' · ')+' (Shift+←/→)';
 }
 syncProjectIndicator();
}
// The only place that changes the shown project. The map's camera slides over by itself (map3d.js show).
// quiet: only what the page is; before the first picture, or where the caller draws.
function projectTo(pid,{focusTab=false,quiet=false}={}){
 if(quiet){ui.project=pid;return}
 if(!PROJECT_LIST.includes(pid))pid=PROJECT_LIST[0];
 if(ui.project===pid){if(focusTab)$('#ptab-'+pid)?.focus();return}
 const wasGlobal=ui.scopeAllDecisions,inMap=map.contains(document.activeElement);
 hidePeek();setHover({bot:null,work:null,edge:null},true);
 ui.scopeAllDecisions=false;if(wasGlobal)ui.workFilter='open';
 ui.project=pid;
 pageLabel();
 if(data){
  if(ui.tab==='map'){drawMap();trace()}else keep(()=>drawNow());
  freshness();
 }
 drawTabs();drawSelf();
 if(focusTab)$('#ptab-'+pid)?.focus();else if(inMap&&ui.tab==='map')map.focus({preventScroll:true});
 saveUi();
}
function tabKeys(b){
 b.onclick=()=>projectTo(b.dataset.project);
 b.onkeydown=e=>{
  if(e.shiftKey)return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='Home'||e.key==='End'){
   e.preventDefault();
   const idx=PROJECT_LIST.indexOf(b.dataset.project);
   const next=e.key==='Home'?PROJECT_LIST[0]:e.key==='End'?PROJECT_LIST[PROJECT_LIST.length-1]:PROJECT_LIST[(idx+(e.key==='ArrowRight'?1:-1)+PROJECT_LIST.length)%PROJECT_LIST.length];
   projectTo(next,{focusTab:true});
  }
 };
}
// The page beside the shown one, or nothing at either end.
const pageBeside=d=>PROJECT_LIST[PROJECT_LIST.indexOf(ui.project)+d];
// A sideways swipe over the Work list goes to the project beside it, once per swipe. Not over a part that scrolls sideways
// by itself. commit: the share of the width it must move; quiet: no wheel event for that long ends it; axisMin and
// axisRatio tell it from a vertical scroll that wobbles. (Over the map: map3d.js wheel.)
const SWIPE={commit:0.12,quiet:200,axisMin:6,axisRatio:1.4};
let swipe=null;
for(const surface of [$('#now'),$('#day'),$('#bot-list')])surface.addEventListener('wheel',e=>{
 if(!data||e.ctrlKey)return;
 const k=e.deltaMode===1?16:e.deltaMode===2?innerWidth:1,now=performance.now();let dx=e.deltaX*k,dy=e.deltaY*k;
 if(e.shiftKey&&!dx){dx=dy;dy=0}
 if(!swipe||now-swipe.last>SWIPE.quiet){
  let inner=false;for(let el=e.target;el&&el!==surface;el=el.parentElement)if(el.scrollWidth>el.clientWidth+1&&/auto|scroll/.test(getComputedStyle(el).overflowX))inner=true;
  swipe={inner,axis:null,ax:0,ay:0,acc:0,done:false};
 }
 const g=swipe;g.last=now;if(g.inner)return;
 if(!g.axis){g.ax+=Math.abs(dx);g.ay+=Math.abs(dy);if(g.ax+g.ay<SWIPE.axisMin){if(Math.abs(dx)>Math.abs(dy))e.preventDefault();return}g.axis=g.ax>=g.ay*SWIPE.axisRatio?'x':'y'}
 if(g.axis!=='x')return;
 e.preventDefault();if(g.done)return;
 g.acc+=dx;
 if(Math.abs(g.acc)/(surface.clientWidth||1)>=SWIPE.commit){g.done=true;const to=pageBeside(g.acc>0?1:-1);if(to)projectTo(to)}
},{passive:false});
// Capture phase, unless typing in an input: Shift+Left/Right go to the page beside, Shift+Up/Down to the project above or
// below the owner (from there, the other way leads back to where all are together).
function pageUpDown(d){const at=mapPages.find(p=>p.id===ui.project)?.side,to=mapPages.find(p=>p.side===d*2);return at===-d*2?PROJECT_LIST[0]:to?.id}
document.addEventListener('keydown',e=>{
 if(!e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 if(!/^Arrow(Left|Right|Up|Down)$/.test(e.key))return;
 const up=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;if(up&&!mapPages.some(p=>Math.abs(p.side)===2))return;
 if(typing(e.target))return;
 e.preventDefault();
 e.stopImmediatePropagation();
 const next=up?pageUpDown(up):pageBeside(e.key==='ArrowRight'?1:-1);
 if(next)projectTo(next);
},true);

// ---- Tabs ----
// 0.8.3: the view the page shows, read from the page itself (panel.html opens on Bots).
const shownTab=()=>$('#mapview').hidden?'now':'map';
const tabsAgree=tab=>shownTab()===tab&&$('.tabs').dataset.on===tab&&[...document.querySelectorAll('.tabs [role=tab]')].every(b=>(b.getAttribute('aria-selected')==='true')===(b.dataset.tab===tab));
function tabTo(tab,focus=false){
 if(tab!=='map'&&tab!=='now'||tab==='now'&&prefsNow.hideWork==='on')tab='map';
 if(ui.tab===tab&&!focus&&tabsAgree(tab))return;
 if(tab!=='map'){ui.findList=false;hidePeek();setHover({bot:null,work:null,edge:null},true)}
 const changed=shownTab()!==tab;
 ui.tab=tab;if(data)layoutMode();
 for(const b of document.querySelectorAll('.tabs [role=tab]')){const on=b.dataset.tab===tab;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1}
 $('#now').hidden=tab!=='now';$('#mapview').hidden=tab!=='map';
 const view=tab==='now'?$('#now'):$('#mapview');
 if(changed&&!still()){view.classList.remove('view-in');void view.offsetWidth;view.classList.add('view-in')}
 indicator();
 if(tab==='map'&&data)drawMap();
 botMap?.wake();
 // 0.8.0: Work is no longer the first tab, so what is measured there is measured when it shows.
 if(tab==='now'){
  linesGone();
  const wantKey=ui.project+':'+(ui.scopeAllDecisions?'all':'one')+':'+ui.workFilter;
  if(data&&st&&nowDrawnKey!==wantKey)drawNow();
  dayView.sync();fitChains();clampContexts();clampBodies();
 }else dayView.sync();
 if(focus)document.querySelector('.tabs [role=tab][data-tab="'+tab+'"]').focus();
}
// 0.8.0: the knob's place is CSS (two equal columns, data-on on the tablist), so it follows the
// container's width with no measuring; this only keeps the attribute in step.
function indicator(){$('.tabs').dataset.on=shownTab();syncProjectIndicator()}
document.querySelectorAll('.tabs [role=tab]').forEach(b=>{
 b.onclick=()=>tabTo(b.dataset.tab);
 b.onkeydown=e=>{if(e.shiftKey)return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();tabTo(b.dataset.tab==='now'?'map':'now',true)}};
});
// Each tab's live summary: Bots counts only the active project's own bots (matching the project tabs;
// shared bots show their state on the map); Work counts open & needs-you rows actually listed (incl. Shared).
function drawTabs(){
 const m=$('#sum-map'),w=$('#sum-now');
 if(!st){m.textContent='';w.textContent='';return}
 const sc=projectScope(st,ui.project);
 const on=(data?.meta&&st.projects?.[ui.project])?(st.projects[ui.project].workingCount||0):(sc.activeBots||[]).length;
 const mh='<i class="dot'+(on?' on':'')+'" aria-hidden="true"></i>'+(on?I18.t('tab.active',{n:'<b class="n-ok">'+I18.number(on)+'</b>'}):I18.t('ui.noneWorking'));
 const open=sc.taskCounts?.open||0,need=groups(workList(sc,'open')).find(g=>g.id==='needs')?.rows.filter(r=>r.answer!=='sent').length||0;
 const wh=I18.t('tab.open',{n:'<b>'+I18.number(open)+'</b>'})+(need?' · '+I18.t('tab.need',{n:'<b class="n-att">'+I18.number(need)+'</b>'},need):'');
 if(m.innerHTML!==mh)m.innerHTML=mh;if(w.innerHTML!==wh)w.innerHTML=wh;
 $('#tab-map').title=on?fill(T.tabBotsTip,{n:on}):T.tabBotsNone;$('#tab-now').title=fill(T.tabWorkTip,{n:open,d:need});
 drawProjectTabs();
}


