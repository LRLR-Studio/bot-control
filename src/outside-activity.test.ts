import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crowd } from './choice-fixture.ts'
import { hasChrome } from './chrome-helper.ts'
import { createService, readDispatchStarters } from './worker.mjs'
import { worker, withPanel, live } from './panel-helper.ts'
import { createOutside } from './outside.mjs'
import { outsideSource } from './outside-db.mjs'
import { busyFrom, createFileReader, FILES } from './live.mjs'

const { DEFAULTS } = globalThis.BotPrefs
function host(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bc-working-'))
  const [orch, items, work, agents] = FILES.map(f => new DatabaseSync(join(dir, f)))
  const snap = crowd(), [a,b,c,d,e] = snap.bots
  assert.equal(snap.bots.length, 33)
  const calls = [], sql = [], timers = new Map()
  let wake, now = snap.at, latest = null
  orch.exec(`CREATE TABLE worker_dispatches(dispatch_id TEXT,state TEXT,updated_at INT);
    CREATE TABLE worker_presence(dispatch_id TEXT,presence TEXT);
    CREATE TABLE dispatch_contexts(id TEXT,creator_orca_session_id TEXT,assignee_orca_session_id TEXT);`)
  items.exec(`CREATE TABLE items(uid TEXT,owner_bot_id TEXT,number INT,chat_id TEXT,status TEXT,closed_at INT,question_event INT,updated_at INT);
    CREATE TABLE item_events(id INT,created_at INT); CREATE TABLE item_links(item_uid TEXT,kind TEXT,ref TEXT);`)
  work.exec('CREATE TABLE bot_work(bot_id TEXT,source TEXT,external_id TEXT,dispatch_id TEXT,closed_at INT)')
  agents.exec('CREATE TABLE journal_items(session_id TEXT,turn_marker INT,hidden INT,lifecycle_state TEXT)')
  const orca = { host:{call:async (method,value)=>calls.push([method,value])}, storage:{get:async()=>[],set:async()=>{}} }
  const known:any={}
  const outside = createOutside({ orca, known, clock:()=>now, latest:()=>latest, meta:()=>snap.meta,
    putOff:{list:async()=>[],until:e=>e.uid?.startsWith('later')?snap.at+100000:0},
    setTimer:(f,delay)=>{timers.set(f,now+delay);return f},clearTimer:f=>timers.delete(f),
    source:o=>outsideSource({...o,dir,open:path=>{
      const db=new DatabaseSync(path,{readOnly:true})
      return {close:()=>db.close(),prepare(q){const statement=db.prepare(q); return {all(...args){sql.push(q);return statement.all(...args)}}}}
    },watch:o=>{wake=o.onChange;return {close(){}}}})
  })
  t.after(()=>{outside.stop();for (const db of [orch,items,work,agents]) db.close();rmSync(dir,{recursive:true,force:true})})
  return {known,dir,snap,a,b,c,d,e,orch,items,work,agents,outside,sql,calls,
    snapshot(s){latest=s;outside.snapshot(s)},
    wake(...indexes){wake(new Set(indexes.map(i=>FILES[i])))},
    advance(ms){now+=ms;for(const [f,at] of [...timers])if(at<=now){timers.delete(f);f()}},
    async status(){await outside.flush();return calls.filter(([k])=>k==='statusBar.update').at(-1)[1]}}
}

test('working count follows 33-bot panel, unlinked and waiting workers and pane events, without a second activity read',async t=>{
  const f=host(t),{a,b,c,d,e,snap,outside,orch,items,agents,work}=f
  const workers=[worker(a,1),worker(a,2),[...worker(b,3),{wait:snap.at-60000}],worker(c,4)]
  snap.workers=workers
  snap.panes=[[a,'one',true],[c,'two',true],[e,'off',false]]
  snap.items=[[e,1,'working','item alone']]
  snap.busy=[a,c]
  const panel=()=>globalThis.BotState.deriveState(snap,snap.at,new Set([...snap.busy,...snap.panes.filter(p=>p[2]).map(p=>p[0])])).activeBots
  const raw={dispatches:workers.map(w=>({dispatch_id:w[8],state:'ready'})),work:[],running:[{session_id:'s1'},{session_id:'s2'}]}
  assert.deepEqual(busyFrom(raw),{botIds:[],sessions:['s1','s2']})
  const service=createService(async args=>{
    const cmd=args.slice(0,2).join(' ')
    if(cmd==='bot list')return {bots:snap.bots.map(id=>({id,name:snap.meta[id].name}))}
    if(cmd==='bot item')return {items:[],page:{}}
    if(cmd==='bot chats')return {chats:[{id:args[3]===a?'s1':args[3]===c?'s2':'home-'+args[3],home:true}]}
    if(cmd==='worktree ps')return {worktrees:[]}
    if(cmd==='orchestration worker-list')return {workers:[],page:{}}
    if(cmd==='orchestration inbox')return {messages:[]}
    throw Error(cmd)
  },()=>snap.at)
  t.after(()=>service.close())
  await service.snapshot(undefined,true)
  snap.busy=service.resolve({busy:busyFrom(raw)}).busy
  assert.deepEqual(snap.busy,[a,c].sort())
  assert.deepEqual(panel(),[a,b,c].sort())
  for(const w of workers)orch.prepare("INSERT INTO worker_dispatches VALUES(?,'ready',0)").run(w[8])
  agents.exec("INSERT INTO journal_items VALUES('s1',1,0,'running'),('s2',1,0,'running')")
  await outside.configure({...DEFAULTS,statusZero:'on'})
  assert.equal((await f.status()).text,'◆ 0 · ● –')
  assert.equal((await f.status()).visible,true)
  f.snapshot(snap)
  assert.equal((await f.status()).text,'◆ 0 · ● 3')
  const n=f.sql.length
  work.exec(`INSERT INTO bot_work VALUES('${d}','chat','s3',NULL,NULL),('${e}','chat','s4',NULL,NULL)`)
  agents.exec("INSERT INTO journal_items VALUES('s3',1,0,'running'),('s4',1,0,'running')")
  f.wake(0,2,3)
  assert.equal(f.sql.length,n)
  snap.busy=[a,c,d,e]
  outside.live({busy:snap.busy})
  assert.equal(panel().length,5)
  assert.equal((await f.status()).text,'◆ 0 · ● 5')
  outside.live({busy:[],workers:[worker(a,1,'Completed')],unlinked:[['u',b,0,1],['u2',b,0]]})
  outside.agent({paneKey:'one',state:'done'})
  assert.equal((await f.status()).text,'◆ 0 · ● 2')
  outside.agent({paneKey:'two',state:'waiting'})
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
  outside.live({unlinked:[]})
  assert.equal((await f.status()).visible,false)
  outside.agent({paneKey:'off',state:'working'})
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
  assert.equal(f.sql.length,n)
  f.snapshot({...snap,unread:{[a]:['chats']},busy:[],panes:[],workers:[]})
  assert.equal((await f.status()).text,'◆ 0 · ● –')
  orch.exec("UPDATE worker_dispatches SET state='succeeded'")
  agents.exec("DELETE FROM journal_items WHERE session_id IN ('s1','s2')")
  f.wake(0,3)
  f.advance(75001)
  assert.equal((await f.status()).text,'◆ 0 · ● 2')
})

test('cold 33-bot count joins missing links, deduplicates, scopes and leaves decisions, deferral and alerts alone',async t=>{
  const f=host(t),{a,b,c,d,e,snap,outside,orch,items,agents,work}=f
  items.exec(`INSERT INTO items VALUES('x','${a}',1,'s1','working',NULL,NULL,0),('y','${b}',2,'s2','working',NULL,NULL,0),
    ('later','${d}',3,NULL,'needs_you',NULL,1,1),('still','${c}',4,NULL,'waiting',NULL,NULL,0);
    INSERT INTO item_links VALUES('x','dispatch','d1'),('y','dispatch','d2'),('still','dispatch','d3'),('still','dispatch','d4')`)
  orch.exec(`INSERT INTO worker_dispatches VALUES('d1','ready',1),('d2','starting',1),('d3','ready',1),('d4','ready',1),('d5','stopped',1),('d6','ready',1);
    INSERT INTO worker_presence VALUES('d6','resting');
    INSERT INTO dispatch_contexts VALUES('d1','s1','worker1'),('d2','s1','worker2')`)
  agents.exec("INSERT INTO journal_items VALUES('s1',1,0,'running'),('s2',1,0,'running'),('worker1',1,0,'running'),('other',1,1,'running')")
  const options={...DEFAULTS,putOff:'on',notifications:'on',notifyEvents:['decision'],statusFields:['decisions','working','stuck']}
  await outside.configure(options)
  assert.equal((await f.status()).text,'◆ 0 · ● 3 · ◔ 1')
  agents.exec("DELETE FROM journal_items WHERE session_id='s2'"); f.wake(3)
  assert.equal((await f.status()).text,'◆ 0 · ● 2 · ◔ 1','creator wins over item owner')
  work.exec(`INSERT INTO bot_work VALUES('${d}','chat','s3',NULL,NULL),('${e}','chat','s4',NULL,NULL)`)
  agents.exec("INSERT INTO journal_items VALUES('s2',1,0,'running'),('s3',1,0,'running'),('s4',1,0,'running')")
  items.exec(`INSERT INTO items VALUES('new','${c}',5,NULL,'needs_you',NULL,2,2)`)
  f.wake(1,2,3);f.wake(1)
  assert.equal((await f.status()).text,'◆ 1 · ● 5 · ◔ 1')
  assert.equal(f.calls.filter(([m])=>m==='notifications.show').length,1)
  await outside.configure({...options,statusProject:'harbor'})
  assert.equal((await f.status()).text,'◆ 1 · ● 3 · ◔ 1')
  items.exec(`INSERT INTO items VALUES('later-new','${c}',6,NULL,'needs_you',NULL,3,3)`)
  f.wake(1)
  assert.equal((await f.status()).text,'◆ 1 · ● 3 · ◔ 1')
  assert.equal(f.calls.filter(([m])=>m==='notifications.show').length,1)
  f.advance(100051)
  assert.equal((await f.status()).text,'◆ 3 · ● 3 · ◔ 1')
  assert.equal(f.calls.filter(([m])=>m==='notifications.show').length,2)
  snap.meta[d].project=''
  f.wake(1)
  assert.equal((await f.status()).text,'◆ 2 · ● – · ◔ 1')
  orch.exec("UPDATE worker_dispatches SET state='succeeded'");agents.exec('DELETE FROM journal_items');f.wake(0,3)
  assert.equal((await f.status()).text,'◆ 2 · ● 0 · ◔ 1')
  const n=f.sql.length
  await outside.configure({...options,statusFields:['decisions']})
  f.snapshot(snap);f.wake(0,1,2,3)
  assert.ok(f.sql.slice(n).every(q=>q.includes("status='needs_you'")))
  await outside.configure({...DEFAULTS,statusBar:'off'})
  const off=f.sql.length
  f.snapshot(snap);outside.agent({paneKey:'one',state:'working'});f.advance(100000);f.wake(0,1,2,3)
  assert.equal(f.sql.length,off)
})

test('33 bots in Chrome share local activity with the host regardless of the visible project', {skip:!hasChrome}, async t=>{
  const f=host(t),{a,b,c,d,e,snap,outside}=f
  snap.workers=[worker(a,1),worker(a,2),[...worker(b,3),{wait:snap.at-60000}],worker(c,4)]
  snap.panes=[[a,'one',true],[c,'two',true]]
  snap.busy=[a,c]
  await outside.configure(DEFAULTS)
  await withPanel('bc-status-fix-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(snap,{width:1200,all:true})
    f.snapshot(snap)
    async function check(ids:string[]){
      await p.waitFor('botControlState.activeBots.length==='+ids.length)
      assert.deepEqual(await p.evalJs('botControlState.activeBots'),ids.slice().sort())
      assert.equal((await f.status()).text,'◆ 0 · ● '+ids.length)
    }
    await check([a,b,c])
    const change={busy:[a,c,d,e]}
    await p.evalJs(live(change));outside.live(change)
    await check([a,b,c,d,e])
    await p.evalJs("projectTo('harbor'); 0");await p.rest()
    await check([a,b,c,d,e])
    await outside.configure({...DEFAULTS,statusProject:'harbor'})
    assert.equal((await f.status()).text,'◆ 0 · ● 3')
    assert.deepEqual(await p.evalJs('__reqs.filter(r=>r[0]==="answer")'),[])
  })
})

test('ordinary workers are excluded and conflicts stay unknown; a heartbeat does not reread links, and a stopped turn drops out',async t=>{
  const f=host(t),{a,b,c,e,snap,outside,orch,items,agents,work}=f
  agents.exec("INSERT INTO journal_items VALUES('s1',1,0,'running')")
  items.exec(`INSERT INTO items VALUES('x','${a}',1,'s1','working',NULL,NULL,0),('y','${b}',2,'s1','working',NULL,NULL,0)`)
  await outside.configure(DEFAULTS)
  assert.equal((await f.status()).text,'◆ 0 · ● –')
  const count=f.sql.length
  f.wake(0)
  assert.deepEqual(f.sql.slice(count).map(q=>q.includes('worker_dispatches')),[true])
  work.exec(`INSERT INTO bot_work VALUES('${a}','chat','s1',NULL,1),('${b}','worker',NULL,'d1',1)`)
  orch.exec("INSERT INTO worker_dispatches VALUES('d1','ready',1)")
  f.wake(2,0)
  assert.equal((await f.status()).text,'◆ 0 · ● 2')
  agents.exec("UPDATE journal_items SET lifecycle_state='done'");f.wake(3)
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
  orch.exec("UPDATE worker_dispatches SET state='stopped'");f.wake(0)
  assert.equal((await f.status()).text,'◆ 0 · ● 0')
  snap.meta[e].remote=true
  f.snapshot({...snap,busy:[a,e],workers:[worker(e,1),worker(c,2,'Completed')]})
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
  outside.live({busy:[e],unlinked:[['active',null,0]]})
  assert.equal((await f.status()).text,'◆ 0 · ● 0','a complete inventory and no local bot')
  outside.live({unlinked:[['active',a,0],['active',b,0]]})
  assert.equal((await f.status()).text,'◆ 0 · ● –','same dispatch with two owners')
  outside.live({unlinked:[]})
  assert.equal((await f.status()).text,'◆ 0 · ● 0')
})

test('ordinary turns and workers coexist with known bots; a missing lookup is not an empty lookup',async t=>{
  const f=host(t),{a,b,snap,outside,agents,orch,work,items}=f
  const check=async n=>assert.equal((await f.status()).text,'◆ 0 · ● '+n)
  await outside.configure(DEFAULTS)
  await check(0)
  agents.exec("INSERT INTO journal_items VALUES('plain',1,0,'running')");f.wake(3)
  await check('–') // no chat inventory and no bot evidence yet
  work.exec(`INSERT INTO bot_work VALUES('${a}','chat','mine',NULL,NULL)`)
  agents.exec("INSERT INTO journal_items VALUES('mine',1,0,'running')");f.wake(2,3)
  await check(1)
  orch.exec("INSERT INTO worker_dispatches VALUES('x','ready',0);INSERT INTO dispatch_contexts VALUES('x','plain','other')")
  f.wake(0);await check(1)
  items.exec(`INSERT INTO items VALUES('q','${b}',3,NULL,'waiting',NULL,NULL,0);INSERT INTO item_links VALUES('q','dispatch','x')`)
  f.wake(1);await check(2)
  orch.exec('ALTER TABLE dispatch_contexts RENAME TO lost');f.wake(0);await check('–')
  orch.exec('ALTER TABLE lost RENAME TO dispatch_contexts');f.wake(0);await check(2)
  items.exec('DELETE FROM item_links;DELETE FROM items')
  items.exec('ALTER TABLE item_links RENAME TO lost');f.wake(1);await check('–')
  items.exec('ALTER TABLE lost RENAME TO item_links');f.wake(1);await check(1)
  items.exec(`INSERT INTO items VALUES('a','${b}',1,'plain','waiting',NULL,NULL,0),('b','${a}',2,'plain','waiting',NULL,NULL,0)`)
  f.wake(1);await check('–')
  items.exec('DELETE FROM items');f.wake(1);await check(1)
  f.snapshot({...snap,busy:[a],unlinked:[['x',null,0]]});await check(1)
  f.known.complete=()=>true
  agents.exec("DELETE FROM journal_items WHERE session_id='mine'")
  f.advance(75000);await check(0)
  await outside.configure({...DEFAULTS,statusFields:['decisions']})
  const m=f.sql.length
  f.wake(0,2,3);outside.live({unlinked:[['x',null,0]]})
  assert.equal(f.sql.length,m)
})

test('a bot-started worker with no item counts on either side of a panel read; resting is not proof of a live command',async t=>{
  const f=host(t),{a,c,snap,outside,orch,agents,dir}=f
  orch.exec("INSERT INTO worker_dispatches VALUES('w','ready',0);INSERT INTO dispatch_contexts VALUES('w','s1','ws')")
  agents.exec("INSERT INTO journal_items VALUES('s2',1,0,'running'),('ws',1,0,'running')")
  const wait=snap.at-4000
  const service=createService(async args=>{
    const cmd=args.slice(0,2).join(' ')
    if(cmd==='bot list')return {bots:snap.bots.map(id=>({id,name:snap.meta[id].name}))}
    if(cmd==='bot item')return {items:[],page:{}}
    if(cmd==='bot chats')return {chats:[{id:args[3]===a?'s1':args[3]===c?'s2':'home-'+args[3],home:true}]}
    if(cmd==='worktree ps')return {worktrees:[]}
    if(cmd==='orchestration worker-list')return {workers:[{dispatchId:'w',workerState:'ready',
      projection:{outcome:'in_progress',liveness:{verdict:'live'},stage:{backgroundWait:{since:wait,commands:['fake']}}}}],page:{}}
    if(cmd==='orchestration inbox')return {messages:[]}
    throw Error(cmd)
  },()=>snap.at,undefined,{dispatchStarters:()=>readDispatchStarters(dir,p=>new DatabaseSync(p,{readOnly:true}))})
  t.after(()=>service.close())
  const full=await service.snapshot(undefined,true)
  Object.assign(f.known,service.activityOwners)
  const check=async n=>assert.equal((await f.status()).text,'◆ 0 · ● '+n)
  assert.deepEqual(full.unlinked.map(([id,bot,,since])=>[id,bot,since]),[['w',a,wait]])
  const view={...full,busy:[c]}
  assert.deepEqual(globalThis.BotState.deriveState(view,snap.at,new Set([c])).activeBots,[a,c].sort())
  await outside.configure(DEFAULTS);await check(2)
  const n=f.sql.length
  f.snapshot({...view,unlinked:[['w',null,0]]});await check(2)
  f.snapshot(view);await check(2)
  assert.equal(f.sql.length,n)
  await outside.configure({...DEFAULTS,statusProject:'harbor'});await check(1)
  f.advance(75000);await check(1)
  await outside.configure(DEFAULTS);await check(2)
  orch.exec("INSERT INTO worker_presence VALUES('w','resting')");f.wake(0);await check(1)
  f.snapshot({...view,at:snap.at+75000});await check(2)
  f.advance(75000);await check(1)
  orch.exec("UPDATE worker_presence SET presence='working'");f.wake(0);await check(2)
  // Real starter reader: refuse two explicit owners in both paths, recover
  // on a clean read, and distinguish an unavailable table from an empty one.
  f.work.exec(`INSERT INTO bot_work VALUES('${a}','worker',NULL,'w',NULL),('${c}','worker',NULL,'w',NULL)`)
  f.wake(2);await check('–')
  const fresh=async()=>{
    const v=await service.snapshot(undefined,true)
    f.snapshot({...v,at:snap.at+150000,busy:[c]})
    return v.unlinked[0][1]
  }
  assert.equal(await fresh(),null);await check('–')
  f.work.exec('DELETE FROM bot_work')
  orch.exec('ALTER TABLE dispatch_contexts RENAME TO lost')
  assert.equal(await fresh(),null);await check('–')
  orch.exec('ALTER TABLE lost RENAME TO dispatch_contexts')
  assert.equal(await fresh(),a);await check(2)
  f.advance(75000)
  orch.exec("UPDATE worker_dispatches SET state='succeeded'")
  agents.exec("DELETE FROM journal_items WHERE session_id='ws'");f.wake(0,3);await check(1)
})

test('partial rows and warning scope preserve confirmed activity and flag missing inputs',async t=>{
  const f=host(t),{a,b,c,snap,outside}=f
  await outside.configure(DEFAULTS)
  const view={...snap,busy:[a],workers:[worker(b,1)]}
  for(const extra of [{unread:{[c]:['chats']}},{warnings:[{key:'workspace'}]},{part:{tasks:true}}]){
    f.snapshot({...view,...extra})
    assert.equal((await f.status()).text,'◆ 0 · ● 2')
  }
  for(const extra of [{panes:undefined},{workers:undefined},{unlinked:undefined},{busy:[],workers:[],unread:{[a]:['chats']}}]){
    f.snapshot({...view,...extra})
    assert.equal((await f.status()).text,'◆ 0 · ● –')
  }
  f.snapshot({...snap,warnings:[{key:'workspace'}]})
  assert.equal((await f.status()).text,'◆ 0 · ● 0')
})

test('four visible working bots stay four as an unrelated worker arrives and ends', {skip:!hasChrome}, async t=>{
  const f=host(t),{snap,outside}=f
  const [a,b,c,d,e]=snap.bots.slice(2)
  Object.assign(snap,{busy:[a,d],workers:[worker(b,1),worker(a,2)],panes:[[c,'one',true]]})
  await outside.configure(DEFAULTS)
  await withPanel('bc-count-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(snap,{width:1200})
    f.snapshot(snap)
    const reads=f.sql.length
    for(const change of [{},{unlinked:[['x',null,0]]},{unlinked:[]},{unread:{[e]:['chats']}},{unlinked:[['w',e,0]]},{unlinked:[]}]){
      await p.evalJs(live(change));outside.live(change)
      const n=change.unlinked?.[0]?.[1] ? 5 : 4
      await p.waitFor("document.querySelector('#sum-map .n-ok')?.textContent==='"+n+"'")
      const words=await p.evalJs("document.querySelector('#sum-map').innerText")
      assert.match(words,new RegExp('^'+n+'\\s*working'))
      assert.deepEqual(await p.evalJs('botControlState.activeBots'),[a,b,c,d,e].slice(0,n).sort())
      const bar=(await f.status()).text
      console.log(words,bar)
      assert.equal(bar,'◆ 0 · ● '+n)
    }
    assert.equal(f.sql.length,reads)
  })
})

// Feed the same synthetic rows to the file reader, panel service and status
// source. Never substitute an expected busy list for the live reader's result.
function ownership(t) {
  const f=host(t), {snap,orch,items,work,agents,dir}=f
  const [sender,recipient,third]=[snap.bots[0],snap.bots[2],snap.bots[8]]
  const duplicate=new Set<string>()
  orch.exec('CREATE TABLE messages(sequence INTEGER)')
  for(const field of ['title','wait_event','last_event_id','snoozed_until','created_at'])
    items.exec('ALTER TABLE items ADD COLUMN '+field)
  const open=path=>new DatabaseSync(path,{readOnly:true})
  const reader=createFileReader({dir,open})
  const turns=(...ids)=>ids.forEach(id=>agents.prepare("INSERT INTO journal_items VALUES(?,1,0,'running')").run(id))
  const relation=(bot,chat=null,dispatch=null,end=null)=>work.prepare('INSERT INTO bot_work VALUES(?,?,?,?,?)')
    .run(bot,chat?'chat':'worker',chat,dispatch,end)
  let hasWorker=false, itemBot=null
  function dispatch(creator,assignee,linked=null) {
    hasWorker=true;itemBot=linked
    orch.exec("INSERT INTO worker_dispatches VALUES('d','ready',0)")
    orch.prepare("INSERT INTO dispatch_contexts VALUES('d',?,?)").run(creator,assignee)
    if(linked) {
      items.prepare("INSERT INTO items(uid,number,owner_bot_id,status) VALUES('i',1,?,'working')").run(linked)
      items.exec("INSERT INTO item_links VALUES('i','dispatch','d')")
    }
  }
  const service=createService(async args=>{
    const cmd=args.slice(0,2).join(' '), bot=args[args.indexOf('--bot')+1]
    if(cmd==='bot list')return {bots:snap.bots.map(id=>({id,name:snap.meta[id].name}))}
    if(cmd==='bot item')return {items:bot===itemBot?[{uid:'i',number:1,title:'x',status:'working',updatedAt:snap.at,
      links:[{kind:'dispatch',ref:'d',state:'working',startedAt:snap.at-5000}]}]:[],page:{}}
    if(cmd==='bot chats')return {chats:[{id:'chat-'+bot,home:true},...(duplicate.has(bot)?[{id:'duplicate'}]:[])]}
    if(cmd==='worktree ps')return {worktrees:[]}
    if(cmd==='orchestration worker-list')return {workers:hasWorker?[{dispatchId:'d',workerState:'ready',
      projection:{outcome:'in_progress',liveness:{verdict:'live'}}}]:[],page:{}}
    if(cmd==='orchestration worker-show')return {}
    if(cmd==='orchestration inbox')return {messages:[]}
    throw Error(cmd)
  },()=>snap.at,undefined,{dispatchStarters:()=>readDispatchStarters(dir,open)})
  t.after(()=>{reader.close();service.close()})
  async function load() {
    await service.snapshot(undefined,true)
    Object.assign(f.known,service.activityOwners)
    service.apply(service.resolve(reader.read(new Set(['bot-work.sqlite']))))
    return service.snapshot()
  }
  async function check(expected) {
    const view=await load()
    const count=expected===null?'–':expected.length
    const bar=async (n,stage)=>assert.equal((await f.status()).text,'◆ 0 · ● '+n,stage)
    const options={...DEFAULTS,statusZero:'off'}
    await f.outside.configure(options);await bar(count,'background')
    f.snapshot(view);await bar(count,'panel')
    if(expected!==null) {
      const state=globalThis.BotState.deriveState(view,snap.at,new Set(view.busy))
      assert.deepEqual(state.activeBots,expected.slice().sort())
      const scoped=expected.filter(id=>snap.meta[id].project==='harbor').length
      await f.outside.configure({...options,statusProject:'harbor'});await bar(scoped,'scoped panel')
      f.advance(75000);await bar(scoped,'scoped background')
      await f.outside.configure(options)
    } else f.advance(75000)
    await bar(count,'after expiry')
    return view
  }
  return {f,sender,recipient,third,turns,relation,dispatch,load,check,duplicate}
}

for(const source of ['ordinary','bot','work row','same bot'])test('ownership: running recipient chat and '+source,async t=>{
  const {sender,recipient,dispatch,turns,relation,check}=ownership(t)
  const chat='chat-'+recipient
  const creator=source==='ordinary'?'plain':'chat-'+(source==='same bot'?recipient:sender)
  dispatch(creator,chat)
  if(source==='work row')relation(sender,chat,'d')
  turns(chat,source==='work row'?creator:'plain')
  await check(source==='ordinary'||source==='same bot'?[recipient]:[sender,recipient])
})

test('ownership: the bot chat list takes priority over the sender on an auxiliary row',async t=>{
  const {sender,recipient,relation,turns,check}=ownership(t)
  relation(sender,'chat-'+recipient);turns('chat-'+recipient)
  await check([recipient])
})

for(const linked of [true,false])test('ownership: open handoff wins over closed records, item link '+linked,async t=>{
  const {sender,recipient,third,dispatch,turns,relation,check}=ownership(t)
  dispatch('chat-'+sender,'worker',linked?recipient:null)
  turns('chat-'+third,'worker')
  relation(sender,null,'d',1);relation(recipient,null,'d');relation(sender,null,'d',2)
  const v=await check([recipient,third])
  assert.equal(linked?v.workers[0][0]:v.unlinked[0][1],recipient)
})

test('ownership: two open dispatch owners conflict despite a linked item',async t=>{
  const {sender,recipient,dispatch,relation,check}=ownership(t)
  dispatch('chat-'+sender,'worker',recipient)
  relation(sender,null,'d');relation(recipient,null,'d')
  assert.equal((await check(null)).workers.length,1)
})

test('ownership: current chat fallback wins and a second current owner makes it uncertain',async t=>{
  const {f,sender,recipient,relation,turns,check,load}=ownership(t)
  turns('unlisted')
  relation(recipient,'unlisted');relation(sender,'unlisted',null,1)
  await check([recipient])
  relation(sender,'unlisted')
  f.wake(2)
  assert.equal((await f.status()).text,'◆ 0 · ● –')
  const v=await load()
  f.snapshot({...v,at:v.at+75000})
  assert.equal((await f.status()).text,'◆ 0 · ● –')
  f.work.prepare('UPDATE bot_work SET closed_at=2 WHERE bot_id=?').run(recipient)
  const after=await load()
  assert.deepEqual(after.busy,[sender])
  f.snapshot({...after,at:v.at+75000})
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
  f.advance(75000)
  assert.equal((await f.status()).text,'◆ 0 · ● 1')
})

test('ownership: two bot chat lists claim the same turn despite a single work row',async t=>{
  const {sender,recipient,turns,duplicate,relation,check}=ownership(t)
  duplicate.add(sender);duplicate.add(recipient)
  relation(recipient,'duplicate');turns('duplicate')
  await check(null)
})

test('ownership: a required starter read failure cannot be hidden by an item owner',async t=>{
  const {f,sender,recipient,dispatch,check}=ownership(t)
  dispatch('chat-'+sender,'worker',recipient)
  f.orch.exec('ALTER TABLE dispatch_contexts RENAME TO unavailable')
  assert.equal((await check(null)).workers.length,1)
})
