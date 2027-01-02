// Bot details. Chat tokens live only as long as this worker, so do not save
// per-chat disclosure state or use a title as an address.
const detailChats=(()=>{
 const folded=new Map(),expanded=new Set();
 // Completed is already newest first. Choose once per bot, before splitting
 // into chats or mixing with other activity. Never trim the shared state.
 function preview(id,completed){
  const limit=Number(prefsNow.completedPreview)||10,open=expanded.has(id);
  const left=completed.length-limit;
  const hidden=new Set(open?[]:completed.slice(limit).map(w=>w.key));
  if(left<=0)return {hidden,button:''};
  const label=open?I18.t('work.contextLess'):I18.t('work.showMore',{n:left});
  const button='<button type="button" class="more inline completed-more" data-nav data-act="completed-more" aria-expanded="'+open+'">'+safe(I18.t('pref.completedPreview')+' · '+label)+'</button>';
  return {hidden,button};
 }
 function togglePreview(el){
  const id=ui.selected,sec=el.closest('.s-chats')?'.s-chats':'.s-activity';
  // In a tree the first newly visible worker can be several groups above
  // the old button. Give it the focus so Tab continues through the new rows.
  const rows=()=>[...dBody.querySelectorAll(sec+' [data-act="worker"]')];
  const before=new Set(rows().map(identity));
  if(expanded.has(id))expanded.delete(id);else expanded.add(id);
  const top=dBody.scrollTop;
  drawDetail();
  dBody.scrollTop=top;
  const button=dBody.querySelector(sec+' .completed-more');
  const first=expanded.has(id)&&rows().find(row=>!row.disabled&&!row.closest('[hidden]')&&!before.has(identity(row)));
  const target=first||button;
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest'});
 }
 let bot='',order=[];
 const quietWords=w=>I18.t('ui.quietNM',{n:w.quietMinutes||30});
 function workerRow(id,w){
  const live=w.k==='run',title=w.task||w.title||fill(T.workerTitle,{i:w.id});
  const state=w.wait?T.held:w.quiet?quietWords(w):live?I18.t('work.sections.running'):I18.status(w.status)+(w.noReport?' · '+I18.t('ui.noReport'):'');
  const time=w.wait?safe(waitedFor(w.wait)):live?lasted(w.start):w.start&&w.at&&!w.estimated?elapsed(w.at-w.start):ago(w.at,w.estimated);
  const tip=[title,w.title!==title?w.title:'',w.wait?waitWords(w.wait):state,w.id?T.openWorkerTip:''].filter(Boolean).join(' · ');
  const link=w.id&&!data.cached&&!orca.web;
  return '<li><button type="button" class="branch child" data-nav data-act="worker" data-id="'+safe(w.id)+'" data-bot="'+safe(id)+'" data-number="'+safe(w.number||0)+'" title="'+safe(tip)+'"'+(link?'':' disabled')+'>'+
   '<span class="branch-name">'+safe(title)+'</span><span class="branch-meta">'+(w.number?'#'+safe(w.number)+' · ':'')+'<span class="'+(w.k==='fail'?'fail':w.wait||w.quiet?'branch-held':live?'branch-live':'')+'">'+safe(state)+'</span></span>'+
   '<span class="duration">'+time+'</span></button></li>';
 }
 function group(id,c,workers,key,caption){
  const open=folded.get(key)??true,link=c?.token&&!data.cached&&canChat(c.token)&&(!orca.web||c.home);
  const label=c?(c.home?I18.t('ui.home'):c.title||I18.t('ui.untitledChat')):I18.t('ui.otherWorkers');
  const status=!c?I18.t('ui.chatUnknown'):data.cached?I18.t('ui.saved'):c.working&&!c.inferred?I18.t('ui.answering'):c.inferred?I18.t('ui.statusUnknown'):I18.t('ui.idle');
  const tip=link?(c.home?I18.t('ui.openHomeChat2'):I18.t('ui.openChat')+label):!c?I18.t('ui.noSingleOpenChatIsKnown'):data.cached?T.chatSaved:orca.web?I18.t('ui.viewOnly'):I18.t('ui.chatUnavailable');
  const sub=[status,caption,workers.length?I18.count('workerLow',workers.length):''].filter(Boolean);
  const toggle=workers.length?'<button type="button" class="branch-toggle" data-act="branch" data-nav aria-expanded="'+open+'" aria-label="'+safe((open?I18.t('ui.collapseWorkers'):I18.t('ui.expandWorkers'))+' · '+label+(caption?' · '+caption:''))+'">'+CHEV+'</button>':'';
  return '<li class="chat-group" data-key="'+safe(key)+'"><div class="branch-head">'+toggle+
   '<button type="button" class="branch parent" data-nav data-act="chat" data-token="'+safe(c?.token)+'" data-who="'+safe(id)+'" title="'+safe(tip)+'"'+(link?'':' disabled')+'>'+
   '<span class="branch-name">'+safe(label)+'</span><span class="branch-meta"><span class="'+(c?.working&&!data.cached?'branch-live':'')+'">'+sub.map(safe).join(' · ')+'</span></span>'+
   (link?'<span class="ext" aria-hidden="true">↗</span>':'')+'</button></div>'+
   (workers.length?'<ul'+(open?'':' hidden')+'>'+workers.map(w=>workerRow(id,w)).join('')+'</ul>':'')+'</li>';
 }
 function labels(id){
  const listed=chatsOf(id).filter(c=>!c.agent);
  // First draw: Home, then active chats and recent ones. Status changes never
  // trade the positions of two open chats.
  if(bot!==id){bot=id;order=[]}
  order=order.filter(token=>listed.some(c=>c.token===token));
  for(const c of listed)if(c.token&&!order.includes(c.token))order.push(c.token);
  listed.sort((a,b)=>Number(b.home)-Number(a.home)||order.indexOf(a.token)-order.indexOf(b.token));
  const labels=new Map();
  for(const c of listed){
   const same=listed.filter(x=>x.title===c.title);
   if(c.token&&same.length>1)labels.set(c.token,I18.t('ui.chatNOfM',{n:same.indexOf(c)+1,m:same.length}));
  }
  return {listed,labels};
 }
 function section(id,b,{listed,labels},completed){
  const chats=chatsOf(id),summary=data.chatSummary?.[id];
  const rows=new Map(listed.filter(c=>c.token).map(c=>[c.token,[]])),other=[];
  const tasks=new Map(st.tasks.filter(t=>t.bot===id).map(t=>[t.item,t]));
  for(const w of workersOf(id)){
   if(w.status==='Completed'&&completed.hidden.has(w.key))continue;
   // linkWorkers has gathered all the items. A missing, closed or conflicting
   // route cannot identify a parent, even with a single Home chat.
   const routes=new Set(w.items.map(it=>{
    const task=tasks.get(it.key);
    return task&&!task.chat?.closed?task.token:null;
   }));
   const target=routes.size===1&&rows.get([...routes][0]);
   (target||other).push(w);
  }
  for(const u of st.loose.workers)if(u.bot===id)other.push({...u,k:'run',start:u.at});
  const count=activeChatCount(b.active,id),total=Number.isSafeInteger(summary?.total)?summary.total:listed.length;
  let inner='<ul class="branches">';
  for(const [index,c] of listed.entries()){
   const caption=[c.automatic?I18.t('ui.automation'):'',labels.get(c.token)].filter(Boolean).join(' · ');
   inner+=group(id,c,rows.get(c.token)||[],'chat:'+id+':'+(c.token||'saved-'+index),caption);
  }
  if(other.length)inner+=group(id,null,other,'other:'+id,'');
  inner+='</ul>'+completed.button;
  if(chats.some(c=>c.agent||c.inferred))inner+='<p class="empty-l">'+I18.t('ui.activeChatUnavailableOpenItInOrca')+'</p>';
  if(!listed.length)inner+='<p class="empty-l">'+(b.remote?I18.t('ui.chatListUnavailable'):data.unread?.[id]?.includes('chats')?T.notReadLine:I18.t('ui.noOpenChats'))+'</p>';
  if(total>listed.length)inner+='<p class="empty-l">'+I18.t('ui.showingNOfMOpenChatsSee',{n:listed.length,m:total})+'</p>';
  return foldDetailSec('chats',I18.t('work.list.headings.2'),data.cached?I18.t('ui.saved'):I18.t('ui.nActive',{n:count}),inner);
 }
 function toggle(el){
  const li=el.closest('.chat-group'),key=li.dataset.key;
  folded.set(key,el.getAttribute('aria-expanded')!=='true');
  if(folded.size>300)folded.delete(folded.keys().next().value);
  keep(drawDetail);
 }
 // Identify the actual control, including multiple worker buttons in one item.
 // The decision layout owns its options and keeps the original elements attached.
 function identity(el){
  if(!el||!detail.contains(el)||!el.matches('button')||el.matches('.opt,[data-reselect]')||el.closest('.dq'))return '';
  const d=el.dataset;
  return JSON.stringify([ui.selected,el.closest('.sec')?.dataset.sec,el.closest('[data-key]')?.dataset.key,
    d.act||el.className,d.id,d.token,d.tab,d.bot,d.number,d.who,d.url]);
 }
 let aim=null;
 document.addEventListener('pointermove',e=>{
  if(e.buttons)return;
  if(!aim&&!detail.contains(e.target))return;
  const key=identity(e.target.closest?.('button'));
  aim=key?{key,x:e.clientX,y:e.clientY}:null;
 },true);
 document.addEventListener('wheel',()=>{aim=null},{capture:true,passive:true});
 document.addEventListener('pointerleave',()=>{aim=null});
 document.addEventListener('click',e=>{
  const before=aim;aim=null;
  if(!before||!e.detail||Math.abs(before.x-e.clientX)>1||Math.abs(before.y-e.clientY)>1)return;
  // A scroll can carry an option or its disclosure under the old heading.
  // Only trust the exact control verified by the choice guard.
  if(choiceLayout.scrolledTo(e))return;
  if(identity(e.target.closest?.('button'))!==before.key){
   e.stopImmediatePropagation();e.preventDefault();toast(I18.t('ui.detailsChangedChooseAgain'));
  }
 },true);
 function current(el){
  if(!el.classList.contains('branch'))return true;
  const d=el.dataset,id=ui.selected;
  if(data?.cached||!id)return false;
  if(d.act==='chat')return d.who===id&&canChat(d.token)&&data.chats?.[id]?.some(c=>c[0]===d.token);
  return !orca.web&&d.bot===id&&!!d.id&&(workersOf(id).some(w=>w.id===d.id)||st.loose.workers.some(w=>w.bot===id&&w.id===d.id));
 }
 function remember(){
  const a=document.activeElement,key=identity(a),point=aim&&document.elementFromPoint(aim.x,aim.y)?.closest('button');
  // The activity summary can wrap as more chats become active. Keep the
  // original decision element and compensate for a change in header height.
  const choice=detail.querySelector('.dq .opt:hover,.dq [data-reselect]:hover')||
    (dBody.contains(a)&&(a.matches('.opt,[data-reselect],.opt-other-in')||a.closest('.dq'))?a:null);
  if(choice){
   const y=choice.getBoundingClientRect().top;
   return ()=>{if(choice.isConnected&&choice.offsetWidth)align(choice,y)};
  }
  if(detail.querySelector('.dq:hover'))return null;
  // Decision headings share the choice guard. Moving them with a second
  // anchor would obscure the change that the owner must review.
  if(point?.matches('[data-act=dexpand]')&&point.closest('.s-attention .mine')&&!key)return null;
  const anchor=point&&identity(point)===aim.key?point:key?a:null;
  const place=identity(anchor),y=anchor?.getBoundingClientRect().top;
  if(!key&&!place)return null;
  const section=a.closest('.s-chats,.s-activity')?.dataset.sec;
  return ()=>{
   const buttons=[...detail.querySelectorAll('button')];
   const find=k=>buttons.find(el=>identity(el)===k&&!el.closest('[inert]'));
   if(key&&!a.isConnected){
    const same=find(key);
    if(same)same.focus({preventScroll:true});
    else if(section&&a.matches('[data-act=worker],.completed-more,.branch-toggle')){
     // A completion can push the focused result out of the preview, or
     // the last hidden result can age out of the 24-hour window.
     const sec=dBody.querySelector('[data-sec="'+CSS.escape(section)+'"]');
     (sec?.querySelector('.completed-more:not([inert] *)')||sec?.querySelector('.fold'))?.focus();
    }
   }
   const here=place&&find(place);
   if(here&&dBody.contains(here)&&here.offsetWidth)align(here,y);
  };
 }
 function align(here,y){
  // A short list may have no scroll range at all. Reserve the lost space
  // until the next redraw so a new decision cannot steal a worker press.
  const delta=here.getBoundingClientRect().top-y;
  if(Math.abs(delta)>1){
   const top=dBody.scrollTop+delta;
   if(top<0)dBody.prepend(space(-top));
   else if(top>dBody.scrollHeight-dBody.clientHeight){
    // In a tall panel the body grows with its content. Reserve the current
    // viewport before adding a spacer so it actually gains a scroll range.
    dBody.style.maxHeight=dBody.clientHeight+'px';
    dBody.append(space(Math.ceil(top-dBody.scrollHeight+dBody.clientHeight)));
   }
   dBody.scrollTop=Math.max(0,top);
  }
 }
 function space(height){
  const el=document.createElement('div');
  el.style.height=height+'px';el.setAttribute('aria-hidden','true');
  return el;
 }
 return {preview,togglePreview,resetPreview:()=>expanded.clear(),quietWords,labels,section,toggle,remember,current};
})();
