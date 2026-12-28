// What each bot is known to have done in the last 24 hours, from the state the panel already has (state.js). Pure: no page, no store, no
// request. A time nobody gave stays unknown: such a piece says so (est, noStart, noEnd) instead of getting a guessed one.
// Provides: window.BotDay { DAY, rows }.
;(root=>{
'use strict'
const DAY=86400000
const num=v=>Number.isFinite(v)&&v>0?v:0
// How long the pieces cover together, each moment once.
function covered(list){
  let sum=0,end=0
  for(const p of list.filter(p=>p.from&&p.to).sort((a,b)=>a.from-b.from)){sum+=Math.max(0,p.to-Math.max(p.from,end));end=Math.max(end,p.to)}
  return sum
}
// bots: ids in their order. jobs: the snapshot's worker rows (only their word on where an end time comes from is used).
// sent: "bot#n" -> when an answer was sent, for those Orca has not taken in yet. at: how far the data goes.
function rows({bots,st,jobs=[],flows=[],sent=new Map(),at}){
  const since=at-DAY,source=new Map(jobs.filter(w=>w[8]).map(w=>[w[8],w[7]])),out=new Map()
  for(const id of bots)out.set(id,{bot:id,work:[],asks:[],messages:[],own:!!st.byBot?.[id]?.active?.chat,
    remote:!!st.byBot?.[id]?.remote,unread:!!st.byBot?.[id]?.unread,total:0,about:false})
  const seen=new Set()
  function worker(bot,w,start,end,approx){
    const row=out.get(bot);if(!row||w.id&&seen.has(w.id))return
    if(w.id)seen.add(w.id)
    const live=w.status==='In progress'
    const p={id:w.id||'',title:w.title||'',number:w.number||0,status:w.status,live,from:num(start),to:live?at:num(end),held:0}
    p.noStart=!p.from;p.noEnd=!live&&!p.to;p.est=!live&&!p.noEnd&&approx
    if(p.to&&p.to<=since||!p.to&&p.from<=since||p.from>at)return
    if(p.to>at)p.to=at
    if(p.from&&p.to&&p.to<p.from){p.noEnd=true;p.to=0;p.est=false}
    if(p.from&&p.from<since){p.earlier=p.from;p.from=since}
    if(live&&num(w.wait))p.held=Math.min(at,Math.max(num(w.wait),p.from||since))
    row.work.push(p)
  }
  for(const w of st.active||[])worker(w.bot,w,w.start,0,false)
  for(const k of ['attention','stopped','completed','resolved'])for(const w of st[k]||[])
    worker(w.bot,w,w.start,w.estimated?0:w.at,source.get(w.id)==='changed')
  // Workers only an item's links tell of.
  for(const t of st.tasks||[])for(const r of t.runs||[])worker(r.owner||t.bot,{...r,number:t.number},r.start,r.estimated?0:r.end,false)
  for(const w of st.loose?.workers||[])worker(w.bot,{id:w.id,status:'In progress',wait:w.wait},0,0,false)
  for(const t of st.tasks||[]){
    const row=(t.needsYou||t.putOff)&&out.get(t.bot);if(!row)continue
    const from=num(t.asked)||num(t.changed),done=num(sent.get(t.bot+'#'+t.number))
    const a={key:'d:'+t.bot+'#'+t.number,number:t.number,title:t.title||'',from,known:!!num(t.asked),noStart:!from,to:done&&done>=from?Math.min(done,at):at,answered:!!done,putOff:!!t.putOff}
    if(from>at||a.to<=since)continue
    if(from&&from<since){a.earlier=from;a.from=since}
    row.asks.push(a)
  }
  for(const f of flows){const t=num(f.time);if(t>since&&t<=at)out.get(f.a)?.messages.push(t)}
  for(const r of out.values()){
    r.work.sort((a,b)=>(a.from||a.to)-(b.from||b.to));r.asks.sort((a,b)=>a.from-b.from);r.messages.sort((a,b)=>a-b)
    r.total=covered(r.work);r.about=r.work.some(p=>p.est||p.noStart||p.noEnd)
    r.empty=!r.work.length&&!r.asks.length&&!r.messages.length&&!r.own
  }
  return [...out.values()]
}
root.BotDay={DAY,rows}
})(globalThis)
