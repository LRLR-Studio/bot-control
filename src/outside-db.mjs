// Activity while no panel has ever been opened. Only query the affected tables.
// No CLI, transcripts, message bodies, question text or account scans.
import {join} from 'node:path'
import {coldActivity} from './outside-activity.mjs'
import {defaultOpen,watchFiles,ORCA_DIR,FILES} from './live.mjs'
import {createDbFiles} from './db-files.mjs'
import {text} from './words.mjs'
const [orch,items,work,agents]=FILES
export async function outsideSource({panel=()=>null,known,onChange,onLost,details=false,alerts=false,decisions=true,working=true,waiting=false,putOff=false,dir=ORCA_DIR,open,watch=watchFiles}) {
  const names=FILES.filter(f=>f===items?decisions||waiting||working:f===agents?working:working||alerts)
  if(!names.length){
    onChange({events:[],active:[],waiting:[]})
    return {close(){}}
  }
  open ||= await defaultOpen()
  const disk=createDbFiles({dir,names}), turn=disk.turn(), db=new Map()
  let watcher,closed=false
  const close=()=>{if(closed)return;closed=true;watcher?.close();for(const c of db.values())try{c.close()}catch{}}
  const query=(file,sql)=>db.get(file).prepare(sql)
  try {
    for(const f of names)db.set(f,open(join(dir,f)))
    const ask=more=>query(items,'SELECT uid,owner_bot_id,number,question_event'+(details?',title':'')+more+" FROM items WHERE status='needs_you' AND closed_at IS NULL")
    // Only while decisions can be put off: the two times that tell the same question from a new one, as live.mjs reads them.
    // Where this Orca has no such time, every decision counts.
    let asks=null,times=decisions&&putOff
    if(times)try{asks=ask(',updated_at,(SELECT created_at FROM item_events WHERE id=items.question_event) AS asked_at')}catch{times=false}
    if(decisions&&!asks)asks=ask('')
    const blocked=waiting&&query(items,"SELECT owner_bot_id FROM items WHERE status='waiting' AND closed_at IS NULL")
    const dispatches=working&&query(orch,"SELECT d.dispatch_id,d.state,p.presence FROM worker_dispatches d LEFT JOIN worker_presence p USING(dispatch_id) WHERE d.state IN ('starting','ready')")
    const links=(working||alerts)&&query(work,"SELECT bot_id,source,external_id,dispatch_id FROM bot_work WHERE closed_at IS NULL")
    const changes=alerts?query(orch,"SELECT dispatch_id,state,updated_at FROM worker_dispatches WHERE state IN ('failed','abandoned','stopped','completed','succeeded') ORDER BY updated_at DESC LIMIT 100"):null
    const closedWorkers=alerts&&query(work,"SELECT bot_id,dispatch_id FROM bot_work WHERE closed_at IS NOT NULL AND dispatch_id IS NOT NULL ORDER BY closed_at DESC LIMIT 100")
    let running
    if(working)try{running=query(agents,"SELECT DISTINCT session_id FROM journal_items INDEXED BY journal_items_unsettled WHERE hidden=0 AND (lifecycle_state IN ('running','pending') OR live_work=1) AND turn_marker=1 AND lifecycle_state='running'")}
    catch{running=query(agents,"SELECT DISTINCT session_id FROM journal_items WHERE hidden=0 AND turn_marker=1 AND lifecycle_state='running'")}
    let pending=[],wait=[],workers=[],relations=[],sessions=[],finished=[]
    const owners=new Map(), starters=new Map(), cold=coldActivity(query,known,starters)
    // While a panel is current it already receives live dispatches and turns.
    // Catch up once on leaving that view, with the original watch and no new poll.
    let shared=false
    function read(changed){
      if(closed)return
      try{
        const view=working&&panel(starters), resume=shared&&!view
        if(shared&&view&&changed.size&&!changed.has(items)&&!alerts)return
        shared=!!view
        if(working&&!view&&(resume||changed.has(orch)))workers=dispatches.all()
        if(working&&!view&&(resume||changed.has(agents)))sessions=running.all()
        if(changed.has(items)){pending=asks?asks.all():[];wait=blocked?blocked.all():[]}
        if(changed.has(orch)&&alerts)finished=changes.all()
        if((working&&!view&&(resume||changed.has(work)))||(alerts&&changed.has(work)))relations=links.all()
        if(alerts&&changed.has(work)){
          if(closedWorkers)for(const r of closedWorkers.all())owners.set(r.dispatch_id,r.bot_id)
          for(const r of relations)if(r.dispatch_id)owners.set(r.dispatch_id,r.bot_id)
          while(owners.size>4096)owners.delete(owners.keys().next().value)
        }
        if(!changed.has(items)&&!working&&!(alerts&&(changed.has(orch)||changed.has(work))))return
        const activity=view||(working?cold(workers,relations,sessions,changed,resume):{active:[]})
        const events=finished.filter(w=>owners.has(w.dispatch_id)).map(w=>({
          bot:owners.get(w.dispatch_id),key:'w:'+w.dispatch_id+':'+w.state,
          kind:['completed','succeeded'].includes(w.state)?'finished':w.state==='stopped'?'stopped':'failure'
        }))
        for(const q of pending)events.push({bot:q.owner_bot_id,key:'d:'+q.uid+':'+q.question_event,kind:'decision',
          title:details?text(q.title||'').slice(0,80):'',number:q.number,
          ...(times?{uid:q.uid,asked:Number(q.asked_at)||0,changed:Number(q.updated_at)||0}:{})})
        onChange({events,...activity,waiting:[...new Set(wait.map(w=>w.owner_bot_id))]})
      }catch{close();onLost()}
    }
    watcher=watch({dir,open,names,files:disk,turn,looking:()=>false,onChange:read,onLost:()=>{close();onLost()}})
    read(new Set(names))
    return {close,refresh:()=>read(new Set())}
  }catch(e){close();throw e}
}
