import './state.js'
import './lang-ko.js'
import './lang-ja.js'
import './lang-zh-CN.js'
import './lang-zh-TW.js'
import './lang-es.js'
import './lang-fr.js'
import './lang-de.js'
import './lang-pt.js'
import './lang-ru.js'
import './lang-tr.js'
import {createHash} from 'node:crypto'
import {panelActivity} from './outside-activity.mjs'
import {outsideSource} from './outside-db.mjs'
import {text} from './words.mjs'
const seenKey='outside:seen:v1'
const clean=s=>text(String(s||'')).replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,80)
const digest=k=>createHash('sha256').update(k).digest('hex').slice(0,24)
export function mutedHours(hours,now){
 if(!hours)return false
 const at=new Date(now),t=at.getHours()*60+at.getMinutes()
 const [a,b]=hours.split('-').map(v=>Number(v.slice(0,2))*60+Number(v.slice(3)))
 return a<b?t>=a&&t<b:t>=a||t<b
}
export const needsLimits=p=>['limits','full'].includes(p?.usage)&&(
 p.statusBar==='on'&&p.statusFields.includes('limit')||p.notifications==='on'&&p.notifyEvents.includes('limit'))
export function createOutside({orca,openPanel,known,latest=()=>null,panelMs=75000,source=outsideSource,meta=()=>({}),limits=()=>[],putOff=null,clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
 const language=globalThis.BotState.i18n.create()
 let host='en'
 function locale(tag){host=language.resolve(tag);if(language.choose(options.language||'auto',host))refreshLanguage()}
 let options={},stamp='',generation=0,closed=false,active=null,retry=null,due=null,first=true,last='',pending=null,id=0
 let state=null,seen=new Set(),queue=Promise.resolve(),notices=Promise.resolve()
 // Only a recent full snapshot can establish ownership. Incremental events
 // never extend its life after the panel stops asking for data.
 let view=null,expiry=null
 const showWorking=()=>options.statusBar==='on'&&options.statusFields.includes('working')
 function snapshot(s){
  clearTimer(expiry);view=null
  if(closed||!showWorking())return
  const left=s?.at+panelMs-clock()
  if(left>0&&(view=panelActivity(s))){
   expiry=setTimer(()=>{view=null;active?.refresh?.()},left)
   expiry?.unref?.()
  }
  active?.refresh?.()
 }
 function live(change){
  if(view&&!change.reload&&(change.busy||change.workers||change.unlinked||'unread' in change||change.mode==='polling')){
   view.update(change);active?.refresh?.()
  }
 }
 function agent(event){if(view?.agent(event))active?.refresh?.()}
 const disposers=[]
 const call=async(method,params)=>orca.host.call(method,params)
 function status(value){
  const key=JSON.stringify(value)
  if(key===last||closed)return
  last=key
  queue=queue.then(()=>closed||last!==key?null:call('statusBar.update',{id:'activity',...value})).catch(()=>{if(key===last)last=''})
 }
 const unreadable=()=>status({visible:options.statusBar==='on',tone:'neutral',text:'◆ – · ● –',tooltip:language.t('notice.unavailable')})
 function refreshLanguage(){if(!state && retry && options.statusBar==='on')unreadable();else render()}
 function render(){
  if(closed||!state)return
  const p=options,bots=meta([...new Set([...state.active,...state.waiting,...state.events.map(x=>x.bot)])])
  const matches=bot=>!p.statusProject||bots[bot]?.project===p.statusProject
  const now=clock()
  const rawValues=needsLimits(p)?
    limits().filter(x=>typeof x?.left==='number'&&Number.isFinite(x.left)&&!x.stale&&!(typeof x.resetsAt==='number'&&Number.isFinite(x.resetsAt)&&x.resetsAt<=now)):[]
  const isExtra=x=>x.pool==='extra'||/^(?:3p[-_]|gpt[-_]|fableWeekly$|extra[-_]|additional[-_])/i.test(String(x.window||''))
  // Status bar and primary low-limit alerts track primary-pool limits only (never fall back to extra 3p/Fable pools).
  const values=rawValues.filter(x=>!isExtra(x))
  // Decisions put off by the owner (put-off.mjs): out of the count and the alerts until they are back.
  const off=new Set();let back=Infinity
  if(putOff&&p.putOff==='on')for(const e of state.events){
   const until=e.kind==='decision'&&e.uid?putOff.until(e):0
   if(until>now){off.add(e);back=Math.min(back,until)}
  }
  clearTimer(due);due=null
  // At most a minute: timers stand still while the computer sleeps.
  if(off.size){due=setTimer(render,Math.min(back-now+50,60000));due?.unref?.()}
  const events=state.events.slice()
  if(p.statusBar==='on'){
   const decisions=events.filter(e=>e.kind==='decision'&&!off.has(e)&&matches(e.bot)).length
   const local=[...new Set(state.active)].filter(bot=>!bots[bot]?.remote)
   const unknown=state.incomplete||p.statusProject&&local.some(bot=>!bots[bot]?.project)
   const working=unknown?null:local.filter(matches).length,waiting=state.waiting.filter(matches).length
   const shownWorking=!showWorking()||working===null?'–':language.number(working)
   const minRaw=values.length?Math.min(...values.map(x=>x.left)):null
   const limitTxt=minRaw===null?'–%':minRaw>0&&minRaw<1?'<'+language.number(0.01,{style:'percent'}):language.number(Math.floor(minRaw)/100,{style:'percent'})
   const fields={decisions:'◆ '+language.number(decisions),working:'● '+shownWorking,stuck:'◔ '+language.number(waiting),limit:limitTxt}
   const show=[...new Set(p.statusFields)]
   const zero=show.every(k=>({decisions,working,stuck:waiting,limit:minRaw})[k]===0)
   status({visible:!!show.length&&(p.statusZero!=='on'||!zero),text:show.map(k=>fields[k]).join(' · ').slice(0,64),
     tone:decisions?'warning':'neutral',tooltip:language.t('notice.activity',{decisions:language.number(decisions),working:shownWorking,waiting:language.number(waiting)})})
  }
  if(p.notifications!=='on')return
  for(const l of values)if(l.left<=p.notifyBelow)events.push({kind:'limit',key:'limit:'+l.provider+':'+l.window+':'+(l.resetsAt||'current'),title:l.provider})
  const newEvents=[]
  for(const e of events){
   const key=digest(e.key)
   if(seen.has(key))continue
   if(off.has(e)&&!first)continue // not told yet: once, when it is back
   seen.add(key)
   if(first||!p.notifyEvents.includes(e.kind)||mutedHours(p.notifyQuiet,clock())||p.mutedBots.includes(e.bot))continue
   const b=bots[e.bot]
   if(e.bot&&p.mutedProjects.length&&(!b?.project||p.mutedProjects.includes(b.project)))continue
   const parts=[clean(b?.display||b?.name),p.notifyTitles==='on'?clean(e.title):''].filter(Boolean)
   newEvents.push({title:'Bot Control · '+language.t('notice.'+e.kind),body:parts.join(' · ')||language.t('notice.open')})
  }
  const baseline=first;first=false
  if(!baseline&&!newEvents.length)return
  while(seen.size>2048)seen.delete(seen.values().next().value)
  const mine=generation,record=[...seen]
  notices=notices.then(async()=>{
   if(closed||mine!==generation)return
   await orca.storage.set(seenKey,record)
   for(const notice of newEvents){
    if(closed||mine!==generation)return
    try{await call('notifications.show',notice)}catch{}
   }
  }).catch(()=>{})
 }
 async function configure(p){
  if(closed)return
  if(p.notifications==='on'&&Array.isArray(orca.grantedCapabilities)&&!orca.grantedCapabilities.includes('notifications:show'))p={...p,notifications:'off'}
  language.choose(p.language||'auto',host)
  const key=JSON.stringify(Object.entries(p).filter(([k])=>/^(status|notif|muted|putOff)/.test(k)))
  if(key===stamp){options=p;refreshLanguage();return}
  stamp=key
  const mine=++generation
  options=p
  active?.close();active=null;clearTimer(retry);clearTimer(due);state=null;first=true
  if(!view||!showWorking())snapshot(showWorking()?latest():null)
  if(p.statusBar!=='on')status({visible:false})
  if(p.statusBar!=='on'&&p.notifications!=='on')return
  if(p.notifications==='on')try{
   const stored=await orca.storage.get(seenKey)
   if(!closed&&mine===generation&&Array.isArray(stored))for(const k of stored.slice(-2048))seen.add(k)
  }catch{}
  if(putOff&&p.putOff==='on')try{await putOff.list()}catch{}
  if(closed||mine!==generation)return
  const lost=()=>{
   if(closed||mine!==generation)return
   state=null;unreadable();clearTimer(due);clearTimer(retry)
   retry=setTimer(()=>{if(mine===generation){stamp='';configure(options).catch(()=>{})}},60000);retry?.unref?.()
  }
  try{
   const notify=k=>p.notifications==='on'&&p.notifyEvents.includes(k)
   const alerts=['failure','stopped','finished'].some(notify)
   const decisions=p.statusBar==='on'&&p.statusFields.length>0||notify('decision')
   const next=await source({panel:starters=>view?.read(starters,known),known,alerts,decisions,putOff:!!putOff&&p.putOff==='on',waiting:p.statusBar==='on'&&p.statusFields.includes('stuck'),working:p.statusBar==='on'&&p.statusFields.includes('working'),details:notify('decision')&&p.notifyTitles==='on',onLost:lost,onChange:s=>{
    if(!closed&&mine===generation){state=s;render()}
   }})
   if(closed||mine!==generation)next.close();else active=next
  }catch{lost()}
 }
 async function run(action,signal){
  if(closed||signal?.aborted)return {ok:false}
  const ticket={id:++id,action,at:clock(),...(action==='next'&&options.statusBar==='on'&&options.statusProject?{project:options.statusProject}:{})}
  try{
   await openPanel(signal)
   if(closed||signal?.aborted||ticket.id!==id)return {ok:false}
   pending=ticket
   orca.panels.post('live',{command:ticket.id})
   return {ok:true}
  }catch{return {ok:false}}
 }
 for(const action of ['open','next','find','usage']){
  const dispose=orca.commands?.register?.('botControl.'+action,(_,ctx)=>run(action,ctx?.signal))
  if(typeof dispose==='function')disposers.push(dispose)
  else if(typeof dispose?.dispose==='function')disposers.push(()=>dispose.dispose())
 }
 function take(){
  const command=pending;pending=null
  return !closed&&command&&clock()-command.at<30000?command:null
 }
 return {configure,locale,render,take,snapshot,live,agent,flush:()=>Promise.all([queue,notices]),stop(){
  closed=true;generation++;clearTimer(expiry);view=null;active?.close();clearTimer(retry);clearTimer(due);pending=null
  for(const dispose of disposers)try{dispose()}catch{}
 }}
}
