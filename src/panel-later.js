// Decisions put off in this Orca, and how long a decision has waited. Both only change what this panel shows: the item, its question and
// the way an answer goes stay as they are. Classic script loaded after panel-detail.js.
// Reads from panel.js: data, st, ui, answers, aKey, heldPick, askSig, booted, render, toast, safe, who, span, dateLabel, tzLabel, trusted, nowEl, T, loading, paneHidden, lateRender;
// panel-choices.js: choiceLayout; panel-settings.js: prefsNow (when called).
// Provides: putOff { active, bar, row, button, says, press, back, take, show }, waitLine, longestWait.
// The worker keeps the list (put-off.mjs) for all windows and the status bar: the item's id, a number made from its question, and times. Never
// the question, the title or an answer.
const putOff=(()=>{
 const HOUR=3600000,MAX=200;
 let rows=new Map(),rev=-1,timer=0;
 const on=()=>prefsNow.putOff==='on'&&!orca.web;
 const num=v=>Number.isFinite(v)&&v>0?v:0;
 // Tells one question from another; the words cannot be had back from it.
 function mark(s){
  let a=0xdeadbeef,b=0x41c6ce57;
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}
  a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);
  return (4294967296*(2097151&b)+(a>>>0)).toString(36);
 }
 const idOf=i=>i[6]?.uid||i[0]+'#'+i[1];
 const stamp=i=>({sig:mark(String(i[4]||i[6]?.options?.[0]?.prompt||'').replace(/\s+/g,' ').trim()),asked:num(i[6]?.askedAt),changed:num(i[6]?.updatedAt)});
 const same=(r,s)=>r.sig===s.sig&&window.BotState.stillPutOff(r,s);
 const itemAt=(bot,n)=>data?.items?.find(i=>i[0]===bot&&i[1]===n);
 function read(v){
  const m=new Map();
  for(const r of v?.v===1&&Array.isArray(v.rows)?v.rows.slice(-MAX):[])
   if(Array.isArray(r)&&typeof r[0]==='string'&&typeof r[1]==='string'&&num(r[2]))m.set(r[0],{sig:r[1],until:r[2],asked:num(r[3]),changed:num(r[4])});
  return m;
 }
 // The worker's list (put-off.mjs), with a snapshot, an answer or pushed after a change in any window. ok: false: it could not read it.
 function take(v){
  if(!v||!Array.isArray(v.rows))return false;
  if(v.ok===false){const had=rows.size>0;rows=new Map();rev=-1;return had}
  if(!(v.rev>rev))return false;
  rev=v.rev;rows=read({v:1,rows:v.rows});return true;
 }
 const show=()=>{if(!booted||!data)return;if(paneHidden())lateRender=true;else if(!(loading&&data.cached))render()};
 // Shown at once, then stored by the worker. What could not be stored is undone.
 async function change(op,input){
  const was=new Map(rows),mine=rev;op(rows);
  try{
   const r=await orca.plugin.request('putOff',input,{timeoutMs:10000});
   if(r?.ok&&r.list){if(take(r.list))show();return true}
   if(r?.list)take(r.list);
  }catch{}
  if(rev===mine)rows=was;
  return false;
 }
 // "bot#n" -> until, for deriveState. What is over is dropped: the time came, it no longer waits, or it asks something else.
 function active(){
  const out={},over=[],now=Date.now();let next=Infinity;
  clearTimeout(timer);
  if(!on()||!rows.size||!data)return out;
  for(const i of data.items||[]){
   const id=idOf(i),r=rows.get(id);if(!r)continue;
   if(r.until<=now||i[2]!=='needs_you'||!same(r,stamp(i))){if(!data.cached&&!(r.changed>num(i[6]?.updatedAt)&&r.until>now))over.push([id,r]);continue} // an item older than the row says nothing
   if(heldPick(answers.get(i[0]+'#'+i[1])))continue; // answered from another window: it shows where that stands
   out[i[0]+'#'+i[1]]=r.until;next=Math.min(next,r.until);
  }
  if(over.length){for(const [id] of over)rows.delete(id);orca.plugin.request('putOff',{drop:over.map(([id,r])=>[id,r.until])}).then(r=>{if(r?.ok&&r.list)take(r.list)}).catch(()=>{})}
  if(next<Infinity)timer=setTimeout(()=>{if(booted)render()},Math.min(next-now+50,2147483647));
  return out;
 }
 const tomorrow=()=>{const p=tzParts(Date.now());return window.BotState.zonedTimeMs(p.y,p.mo,p.d+1,9)};
 const when=ms=>formatTz(ms,{...(tzParts(ms).day===tzParts(Date.now()).day?{}:{month:'short',day:'numeric'}),hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const says=ms=>I18.t('later.back',{t:when(ms)});
 function bar(t){
  if(!on()||data?.cached||t.unsure||!t.needsYou)return '';
  const b=(k,label)=>'<button type="button" class="lnk" data-act="putoff" data-for="'+k+'" title="'+safe(I18.t('later.tip'))+'">'+safe(label)+'</button>';
  return '<span class="po" data-po="'+safe(t.key)+'" data-sig="'+safe(askSig(t))+'"><span>'+safe(I18.t('later.do'))+'</span>'+b('hour',I18.t('later.hour'))+
   b('tomorrow',I18.t('later.tomorrow',{t:formatTz(tomorrow(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}))+'</span>';
 }
 async function press(el,e){
  if(!trusted(e)||!on())return;
  const box=el.closest('.po'),t=st?.tasks.find(t=>t.key===box?.dataset.po),i=t&&itemAt(t.bot,t.number);
  if(!i||!t.needsYou||askSig(t)!==box.dataset.sig||heldPick(answers.get(aKey(t)))){toast(T.ansNotNow);return}
  const until=el.dataset.for==='hour'?Date.now()+HOUR:tomorrow(),keys=!e.detail,inWork=nowEl.contains(el);
  choiceLayout.leave(e);
  const id=idOf(i),s=stamp(i),kept=change(m=>{m.delete(id);m.set(id,{...s,until})},{put:[id,s.sig,until,s.asked,s.changed]});
  render();
  if(keys)(inWork?nowEl.querySelector('.s-putoff .fold'):detail.querySelector('.s-putoff .fold'))?.focus({preventScroll:true});
  toast(I18.t('later.done',{t:when(until)}));
  if(!await kept){show();toast(I18.t('later.unsaved'))}
 }
 async function back(bot,n){
  const i=itemAt(bot,n);if(!i)return;
  const id=idOf(i),kept=change(m=>m.delete(id),{drop:[[id]]});
  render();toast(I18.t('later.returned'));
  if(!await kept){show();toast(I18.t('later.unsaved'))}
 }
 const button=(bot,n)=>'<button type="button" class="lnk" data-act="putback" data-bot="'+safe(bot)+'" data-number="'+n+'">'+safe(I18.t('later.now'))+'</button>';
 const row=(t,showProj)=>'<li class="task k-putoff" data-key="'+safe(t.key)+'" data-bot="'+safe(t.bot)+'" data-number="'+t.number+'">'+
  '<button class="main" data-act="bot" data-target="d:'+safe(t.bot)+'#'+t.number+'" data-nav aria-label="'+safe(t.title+', '+says(t.putOff))+'"><span class="ic" aria-hidden="true">◷</span><span class="ttl">'+safe(t.title)+'</span><span class="tm">'+until(t.putOff)+'</span></button>'+
  '<div class="meta">'+who(t.bot,null,showProj)+'<span class="chip">'+safe(says(t.putOff))+'</span></div><div class="evl">'+button(t.bot,t.number)+'</div></li>';
 if(!orca.web)orca.plugin.request('putOff',{}).then(r=>{if(take(r?.list))show()}).catch(()=>{});
 return {active,bar,row,button,says,press,back,take,show};
})();

// When a decision was asked: Orca's time of the question, or null and the item's last change. It was asked then or before.
const askedAt=t=>t.asked?{at:t.asked,known:true}:t.changed?{at:t.changed,known:false}:null;
const lastedFor=ms=>ms<60000?I18.t('ui.1Min'):span(Math.round(ms/60000));
function waitLine(t){
 if(prefsNow.answerTimes!=='on')return '';
 const a=askedAt(t);if(!a)return '';
 const p=answers.get(aKey(t)),sent=p?.phase==='sent'&&p.at>=a.at;
 const words=lastedFor((sent?p.at:Date.now())-a.at);
 const say=sent?I18.t(a.known?'wait.answered':'wait.answeredLeast',{t:words}):I18.t(a.known?'wait.asked':'wait.askedLeast',{t:words});
 return '<p class="wait-l" title="'+safe(a.known?dateLabel(a.at)+' '+tzLabel(a.at):I18.t('wait.leastTip'))+'">'+safe(say)+'</p>';
}
// The longest of these that still waits for the owner. One without a known time counts from its last change.
function longestWait(tasks){
 if(prefsNow.answerTimes!=='on')return '';
 const open=tasks.filter(t=>t.needsYou&&t.answer!=='sent').map(askedAt).filter(Boolean).sort((a,b)=>a.at-b.at);
 return open.length?I18.t(open.every(a=>a.known)?'wait.longest':'wait.longestLeast',{t:lastedFor(Date.now()-open[0].at)}):'';
}
