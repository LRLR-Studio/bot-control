import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import './prefs.js'
import {createUsageRunner} from './worker.mjs'
import {createOutside,mutedHours,needsLimits} from './outside.mjs'
import {outsideSource} from './outside-db.mjs'
const {DEFAULTS}=globalThis.BotPrefs
function fixture(store=new Map(), getLimits=()=>[{provider:'test',left:7,window:'day',resetsAt:10}]){
 const calls=[],commands=new Map(),opened=[],sources=[]
 let at=0
 const orca={
  host:{call:async(method,payload)=>calls.push([method,payload])},
  storage:{get:async key=>store.get(key),set:async(key,value)=>store.set(key,value)},
  commands:{register:(k,v)=>{assert.equal(commands.has(k),false);commands.set(k,v);return {dispose:()=>commands.delete(k)}}},
  panels:{post:(k,v)=>calls.push([k,v])}
 }
 const service=createOutside({orca,clock:()=>at,openPanel:async()=>opened.push(1),source:async o=>{
  const next={...o,closed:false,close(){next.closed=true}}
  sources.push(next);return next
 },meta:()=>({a:{display:'Sail',project:'p'},b:{display:'Trail',project:'q'}}),limits:()=>getLimits()})
 const update=async events=>{sources.at(-1).onChange({active:['a','b'],waiting:['b'],events});await service.flush()}
 return {orca,service,update,sources,calls,commands,opened,advance:()=>{at+=31000}}
}
test('a cold status bar updates on changes only, stays scoped, stops and recovers from a failed source',async()=>{
 const f=fixture();await f.service.configure(DEFAULTS)
 const events=[{bot:'a',kind:'decision',key:'item-1'}]
 await f.update(events);await f.update(events)
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][1].text,'◆ 1 · ● 2');assert.equal(f.calls[0][1].tone,'warning')
 assert.equal(f.sources[0].details,false)
 await f.service.configure({...DEFAULTS,statusProject:'q',statusFields:['decisions','working','stuck','limit']})
 assert.equal(f.sources[0].closed,true)
 await f.update(events);assert.equal(f.calls.at(-1)[1].text,'◆ 0 · ● 1 · ◔ 1 · 7%')
 f.sources.at(-1).onLost();await f.service.flush()
 assert.match(f.calls.at(-1)[1].text,/–/)
 await f.service.configure({...DEFAULTS,statusBar:'off'});await f.service.flush()
 assert.equal(f.calls.at(-1)[1].visible,false)
 assert.ok(f.sources.every(s=>s.closed));const n=f.calls.length
 await f.update([]);assert.equal(f.calls.length,n)
 f.service.stop();assert.equal(f.commands.size,0)
})
test('new decisions cannot trigger alerts by default or when notification permission is denied',async()=>{
 assert.equal(DEFAULTS.notifications,'off')
 for(const allowed of [true,false]){
  const f=fixture()
  f.orca.grantedCapabilities=allowed?['notifications:show']:[]
  await f.service.configure(allowed?DEFAULTS:{...DEFAULTS,notifications:'on'})
  await f.update([])
  await f.update([{bot:'a',kind:'decision',key:'new'}])
  assert.ok(f.calls.some(([method,body])=>method==='statusBar.update'&&body.text.includes('◆ 1')))
  assert.equal(f.calls.filter(([method])=>method==='notifications.show').length,0)
  f.service.stop()
 }
})
test('alerts skip existing items, muted projects, sensitive content and repeats across restart',async()=>{
 const store=new Map(),p={...DEFAULTS,notifications:'on',mutedProjects:['q'],notifyEvents:['decision','failure','stopped','finished','limit']}
 const e={kind:'decision',bot:'a',key:'d',title:'secret data',body:'private message'}
 for(const initial of [true,false]){
  const f=fixture(store);await f.service.configure(p)
  await f.update([]);await f.update([e,{...e,key:'b',bot:'b'}]);await f.update([e])
  const alerts=f.calls.filter(x=>x[0]==='notifications.show')
  assert.equal(alerts.length,initial?1:0)
  if(initial)assert.deepEqual(alerts[0][1],{title:'Bot Control · Decision waiting',body:'Sail'})
  assert.doesNotMatch(JSON.stringify([...store]),/secret|private|Sail/)
  f.service.stop()
 }
 for(const hour of [0,8,12,20,23])assert.equal(mutedHours('22:00-07:00',new Date(2026,0,1,hour).getTime()),hour<7||hour>=22)
})
test('manifest, mocked shortcut registry and pending panel command agree without sending actions',async()=>{
 const m=JSON.parse(readFileSync(new URL('../orca-plugin.json',import.meta.url),'utf8'))
 const keys=new Set(['Mod+Shift+B','Mod+J','Mod+K'])
 const f=fixture()
 assert.equal(m.contributes.commands.length,4)
 for(const binding of m.contributes.keybindings){assert.ok(f.commands.has(binding.command));assert.ok(!keys.has(binding.key));keys.add(binding.key)}
 assert.equal(m.contributes.statusBarItems[0].command,'botControl.next')
 for(const {id} of m.contributes.commands){
  assert.equal((await f.commands.get(id)()).ok,true)
  assert.equal(f.service.take()?.action,id.split('.')[1]);assert.equal(f.service.take(),null)
 }
 assert.equal(f.opened.length,4);await f.commands.get('botControl.next')();f.advance();assert.equal(f.service.take(),null)
 f.service.stop()
})
test('empty panel uses only local read-only tables and never polls unchanged contents',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outside-')),db=new Map()
 t.after(()=>{for(const d of db.values())d.close();rmSync(dir,{recursive:true,force:true})})
 const make=(name,sql)=>{const d=new DatabaseSync(join(dir,name));db.set(name,d);d.exec(sql);return d}
 make('orchestration.db',"CREATE TABLE worker_dispatches(dispatch_id TEXT,state TEXT,updated_at TEXT);CREATE TABLE worker_presence(dispatch_id TEXT,presence TEXT);INSERT INTO worker_dispatches VALUES('w','ready','1')")
 const items=make('bot-items.sqlite',"CREATE TABLE items(owner_bot_id TEXT,uid TEXT,status TEXT,question_event INTEGER,number INTEGER,closed_at INTEGER);INSERT INTO items VALUES('a','a1','needs_you',1,3,NULL)")
 make('bot-work.sqlite',"CREATE TABLE bot_work(bot_id TEXT,source TEXT,external_id TEXT,dispatch_id TEXT,closed_at INTEGER);INSERT INTO bot_work VALUES('b','chat','chat',NULL,NULL),('a','worker',NULL,'w',NULL)")
 make('agent-session-domain.db',"CREATE TABLE journal_items(session_id TEXT,hidden INT,turn_marker INT,lifecycle_state TEXT);INSERT INTO journal_items VALUES('chat',0,1,'running')")
 let wake,stopped=false
 const read=[]
 const reader=await outsideSource({dir,onChange:s=>read.push(s),onLost:()=>assert.fail(),watch:o=>{wake=o.onChange;return {close(){stopped=true}}}})
 assert.deepEqual(read[0].active,['a','b']);assert.equal(read[0].events[0].number,3);assert.equal(read.length,1)
 items.exec('DELETE FROM items');wake(new Set(['bot-items.sqlite']))
 assert.equal(read[1].events.length,0)
 reader.close();assert.ok(stopped);wake(new Set(['bot-items.sqlite']));assert.equal(read.length,2)
})

test('no grant, no fields or no events leaves disabled sources untouched',async()=>{
 const f=fixture()
 f.orca.grantedCapabilities=[]
 await f.service.configure({...DEFAULTS,statusBar:'off',notifications:'on'})
 assert.equal(f.sources.length,0)
 f.service.stop()
 const states=[]
 const source=await outsideSource({decisions:false,working:false,open:()=>assert.fail(),watch:()=>assert.fail(),onChange:s=>states.push(s)})
 assert.deepEqual(states,[{events:[],active:[],waiting:[]}])
 source.close()
 const g=fixture()
 await g.service.configure({...DEFAULTS,statusBar:'off',notifications:'on',notifyEvents:['decision']})
 assert.equal(g.sources[0].alerts,false)
 assert.equal(g.sources[0].working,false)
 assert.equal(g.sources[0].decisions,true)
 g.service.stop()
})
test('account limits refresh once a minute on demand, without token, Gemini, remaining file or database reads',async()=>{
 let now=10,reads=0,closes=0
 const calls=[]
 const limits=[{left:8,provider:'orca'}]
 assert.equal(needsLimits(DEFAULTS),false)
 assert.equal(needsLimits({...DEFAULTS,statusFields:['limit']}),true)
 assert.equal(needsLimits({...DEFAULTS,statusFields:['limit'],usage:'off'}),false)
 const run=createUsageRunner({clock:()=>now,inUse:()=>false,storage:{},writeRemaining:()=>assert.fail(),
  accounts:{refresh:async()=>{reads++},stop:()=>{}},agyPlan:{forget:async()=>{}},
  createUsageImpl:async o=>{calls.push(o.mayAskAgy());return {limits:()=>limits,stop(){closes++}}}})
 await run.choose('full')
 await run.backgroundLimits(false)
 assert.equal(reads,0)
 await run.backgroundLimits(true)
 assert.deepEqual(run.outsideLimits,limits)
 now+=59999
 await run.backgroundLimits(true)
 assert.equal(reads,1)
 now++
 await run.backgroundLimits(true)
 assert.deepEqual(calls,[false,false])
 assert.equal(closes,2)
 await run.choose('off')
 await run.backgroundLimits(true)
 assert.equal(reads,2)
 assert.deepEqual(run.outsideLimits,[])
})
test('unknown projects stay muted, quiet settings suppress duplicates and canceled commands never open',async()=>{
 const f=fixture()
 await f.service.configure({...DEFAULTS,statusBar:'off',notifications:'on',mutedProjects:['p']})
 await f.update([])
 await f.update([{kind:'decision',bot:'unknown',key:'case'}])
 assert.equal(f.calls.filter(c=>c[0]==='notifications.show').length,0)
 const a=new AbortController();a.abort()
 assert.equal((await f.commands.get('botControl.open')({},a)).ok,false)
 assert.equal(f.opened.length,0)
 f.service.stop()
})
test('frame locale and an explicit choice localize status and notices without rearming an event',async()=>{
 const f=fixture()
 try {
  await f.service.configure({...DEFAULTS,notifications:'on'})
  await f.update([])
  f.service.locale('ko-KR')
  await f.update([{bot:'a',kind:'decision',key:'item-1'}])
  const notices=()=>f.calls.filter(([name])=>name==='notifications.show').map(([,payload])=>payload)
  const status=()=>f.calls.filter(([name])=>name==='statusBar.update').at(-1)[1]
  assert.match(status().tooltip,/결정/)
  assert.match(notices()[0].title,/결정/)
  assert.equal(notices()[0].body,'Sail')
  await f.service.configure({...DEFAULTS,language:'tr',notifications:'on'})
  f.service.locale('ja')
  await f.service.flush()
  assert.match(status().tooltip,/karar/)
  assert.equal(notices().length,1)
 } finally { f.service.stop() }
})

test('locale wording: singular activity and an unreadable status update before retry', async()=>{
 const f=fixture()
 try{
  await f.service.configure(DEFAULTS)
  await f.update([{bot:'a',kind:'decision',key:'item-1'}])
  assert.equal(f.calls.at(-1)[1].tooltip,'Local activity · decisions 1 · working 2 · waiting 1')
  f.sources.at(-1).onLost()
  await f.service.flush()
  const unavailable=f.calls.at(-1)[1]
  f.service.locale('ko-KR')
  await f.service.flush()
  const localized=f.calls.at(-1)[1]
  assert.equal(localized.text,unavailable.text)
  assert.notEqual(localized.tooltip,unavailable.tooltip)
  assert.match(localized.tooltip,/[가-힣]/)
  assert.equal(f.sources.length,1)
  assert.ok(f.calls.every(([k])=>k==='statusBar.update'))
 }finally{ f.service.stop() }
})

test('status bar and low-limit alerts follow primary pool and ignore extra 3p/Fable pools when primary exists', async () => {
 let currentLimits: any[] = [
  { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', left: 92, resetsAt: 100, stale: false },
  { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', left: 88, resetsAt: 200, stale: false },
  { provider: 'antigravity', window: '3p-5h', pool: 'extra', left: 0, resetsAt: 100, stale: false },
  { provider: 'antigravity', window: '3p-weekly', pool: 'extra', left: 5, resetsAt: 200, stale: false },
  { provider: 'claude', window: 'weekly', pool: 'primary', left: 64, resetsAt: 200, stale: false },
  { provider: 'claude', window: 'fableWeekly', pool: 'extra', left: 2, resetsAt: 200, stale: false }
 ]
 const f = fixture(new Map(), () => currentLimits)
 try {
  await f.service.configure({ ...DEFAULTS, statusFields: ['limit'], notifications: 'on', notifyEvents: ['limit'], notifyBelow: 10 })
  await f.update([])
  const status = f.calls.filter(([k]) => k === 'statusBar.update').at(-1)[1]
  assert.match(status.text, /64%/, 'status bar shows tightest primary limit (64%), not extra 3p 0% or Fable 2%')
  assert.equal(f.calls.filter(([k]) => k === 'notifications.show').length, 0, 'extra 3p/Fable below threshold must not fire primary low-limit alert')

  // When a primary limit itself drops below threshold (gemini-5h = 8%), status bar and alert fire for it.
  currentLimits = [
   { provider: 'antigravity', window: 'gemini-5h', pool: 'primary', left: 8, resetsAt: 100, stale: false },
   { provider: 'antigravity', window: 'gemini-weekly', pool: 'primary', left: 88, resetsAt: 200, stale: false },
   { provider: 'antigravity', window: '3p-5h', pool: 'extra', left: 0, resetsAt: 100, stale: false }
  ]
  await f.update([])
  const status2 = f.calls.filter(([k]) => k === 'statusBar.update').at(-1)[1]
  assert.match(status2.text, /8%/)
  assert.equal(f.calls.filter(([k]) => k === 'notifications.show').length, 1)

  // Extra-only (only 3p exists, no primary): status bar shows –% and fires no primary alert.
  currentLimits = [{ provider: 'antigravity', window: '3p-weekly', pool: 'extra', left: 0, resetsAt: 200, stale: false }]
  await f.update([])
  const status3 = f.calls.filter(([k]) => k === 'statusBar.update').at(-1)[1]
  assert.match(status3.text, /–%/, 'extra-only 3p must not stand in as primary remaining in status bar')
  assert.equal(f.calls.filter(([k]) => k === 'notifications.show').length, 1)

  // Tiny non-zero 0.4% shows <1% (never 0%) and stays visible even with statusZero=on; expired reset (resetsAt <= now) excluded.
  await f.service.configure({ ...DEFAULTS, statusFields: ['limit'], statusZero: 'on', notifications: 'off' })
  currentLimits = [{ provider: 'claude', window: 'session', pool: 'primary', left: 0.4, resetsAt: 500, stale: false }]
  await f.update([])
  const statusTiny = f.calls.filter(([k]) => k === 'statusBar.update').at(-1)[1]
  assert.equal(statusTiny.text, '<1%')
  assert.equal(statusTiny.visible, true)

  f.advance() // clock=31000 > resetsAt=500 -> expired!
  await f.update([])
  const statusExpired = f.calls.filter(([k]) => k === 'statusBar.update').at(-1)[1]
  assert.equal(statusExpired.text, '–%', 'limit past resetsAt must not display in status bar')
 } finally { f.service.stop() }
})
