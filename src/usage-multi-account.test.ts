import './no-agy.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAccounts } from './usage-accounts.mjs'
import { createUsage, buildRemainingUsage } from './usage.mjs'
import { localCreditFields } from './usage-codex-credits.mjs'
import { createWebView } from './web.mjs'
import { team, withPanel } from './panel-helper.ts'
import { hasChrome } from './chrome-helper.ts'

const H = 3600000, T = Math.floor(Date.now()/1000)*1000, R = T+12*H
const A = 'private-alpha', B = 'private-bravo', C = 'private-charlie'
const roster = (active: any = A, list = [A,B]) => ({
  activeAccountId:active, accounts:list.map(id=>({id,displayName:'same label',email:'private@example.invalid'}))
})
const win = (usedPercent:number,windowMinutes=10080,resetsAt=R) => ({ usedPercent, windowMinutes, resetsAt })
function reading(provider:string,id:any,used:number,at=T):any {
  return { provider,status:'ok',updatedAt:at,usageMetadata:{readingAccount:{accountId:id,runtime:'host'}},
    session:win(used/2,300,T+H),weekly:win(used),extraUsage:{enabled:true,unit:'credits',balance:used+0.125} }
}
function source(active=A, used=40):any {
  const other=active===A?B:A
  return {claude: {accounts:[]},codex:roster(active),rateLimits:{
    codex:reading('codex',active,used),codexTarget:{runtime:'host'},
    inactiveCodexAccounts:[{accountId:other,rateLimits:reading('codex',other,94,T-60000),updatedAt:T-60000,isFetching:false}]}}
}
const series = (v:number[],reset=R,minutes=10080) => ({windowMinutes:minutes,
  points:v.map((n,i)=>[(T-(5-i*2)*H)/1000,n,reset/1000])})
const allowed = {usage:'limits',hideUsage:'off',hiddenAgents:[]}
function rig() {
  const box:any = { result:source(), series:{},reads:0,now:T }
  const clock=()=>box.now
  const accounts = createAccounts({clock,read:async()=>{box.reads++;return box.result},readText:()=>{throw Error('no files')}})
  const usage = createUsage({accounts,clock,roots:{orca:'/fixture'},readLimits:()=>({series:box.series}),mayAskAgy:()=>false})
  const fields = (u:any,changes:any={},panel='local'):any => localCreditFields(accounts,u,{id:panel},{known:true,prefs:{...allowed,...changes}})
  const read = async(result:any=box.result) => {
    box.result=result
    await accounts.refresh(true)
    const u=await usage.limitsOnly()
    return {u, ...fields(u)}
  }
  return {box,accounts,usage,fields,read}
}
const weekly = (a:any) => a.limits.find((l:any)=>l.window==='weekly')

test('same model, independently timed accounts and pace, no impact on active policy or exports', async()=>{
  const {box,read,fields,usage}=rig()
  box.series={'local|codex|private-alpha|weekly':series([37,38,39]),
    'local|codex|private-bravo|weekly':series([40,65,88]),
    'remote|codex|private-alpha|weekly':series([70,90,100])}
  const {u,comparisons,codexCredits}=await read()
  const [a,b]=comparisons.codex
  assert.deepEqual([a.active,weekly(a).left,weekly(a).at,weekly(a).pace.runsOut],[true,60,T,false])
  assert.deepEqual([b.active,weekly(b).left,weekly(b).at,weekly(b).pace.runsOut],[false,6,T-60000,true])
  assert.ok(weekly(b).pace.hoursLeft>0)
  assert.equal(codexCredits.balance,40.125)
  assert.doesNotMatch(JSON.stringify({comparisons,codexCredits}),/private|same label|94\.125|@/)
  assert.deepEqual(fields(usage.aggregate(),{usage:'full'}).comparisons,comparisons)
  for(const prefs of [{usage:'off'},{usage:null},{hideUsage:'on'},{hiddenAgents:['codex']}])
    assert.deepEqual(fields(u,prefs),{})
  assert.deepEqual(fields(u,{},'web'),{})
  assert.deepEqual(fields({...u,partial:true}),{})
  const web=createWebView(), enriched={...u,comparisons,codexCredits}
  assert.deepEqual(web.reply('usage',enriched),web.reply('usage',u))
  assert.deepEqual(buildRemainingUsage(enriched),buildRemainingUsage(u))
  assert.equal(buildRemainingUsage(u).sources.codex.remaining_percent,60)
  assert.doesNotMatch(JSON.stringify([usage.last,usage.state,u.providers,u.limits]),/comparisons|private-|94\.125/)
  assert.equal(box.reads,1)
})

test('aliases survive reordering and A → B → A, late and removed snapshots are rejected',async()=>{
  const {box,read,fields,accounts}=rig()
  const first=await read(), slots=first.comparisons.codex.map((r:any)=>r.number)
  const reordered=source()
  reordered.codex.accounts.reverse()
  assert.deepEqual((await read(reordered)).comparisons.codex,first.comparisons.codex)
  let done:any
  box.result=new Promise(r=>{done=r})
  const late=accounts.refresh(true)
  assert.deepEqual(fields(first.u),{})
  const second=await read(source(B,19))
  assert.equal(second.comparisons.codex[0].number,slots[1])
  const last=await read(source(A,64))
  done(source(A,5));await late
  assert.deepEqual(fields(first.u),{})
  assert.deepEqual(fields(second.u),{})
  assert.equal(weekly(fields(last.u).comparisons.codex[0]).left,36)
  const one=source()
  one.codex.accounts.pop()
  assert.equal((await read(one)).comparisons,undefined)
  assert.deepEqual(fields(last.u),{})
  const signedOut=source()
  signedOut.codex.activeAccountId=null
  assert.deepEqual(fields((await read(signedOut)).u),{})
  const renewed=await read(source())
  assert.ok(!slots.includes(renewed.comparisons.codex[1].number))
  await read(null)
  assert.deepEqual(fields(renewed.u),{})
  accounts.stop()
  assert.deepEqual(fields(renewed.u),{})
})

test('ownership, host, duplicate slot, disabled login, wrong reset and old history fail closed',async()=>{
  const {box,read}=rig()
  box.series={'local|codex|private-bravo|weekly':series([10,30,80]),
    'remote|codex|private-bravo|weekly':series([1,2,3]), 'local|claude|private-bravo|weekly':series([3,4,5])}
  for(const change of [
    (x:any)=>x.rateLimits.inactiveCodexAccounts.push(x.rateLimits.inactiveCodexAccounts[0]),
    (x:any)=>x.rateLimits.inactiveCodexAccounts[0].rateLimits.usageMetadata.readingAccount.accountId=A,
    (x:any)=>x.rateLimits.inactiveCodexAccounts[0].rateLimits.usageMetadata.readingAccount.runtime='wsl',
    (x:any)=>x.rateLimits.inactiveCodexAccounts[0].rateLimits.provider='claude',
    (x:any)=>x.codex.accounts[1].needsSignIn=true,
    (x:any)=>x.codex.accounts[1].runsOnSystemDefault=true,
    (x:any)=>x.rateLimits.inactiveCodexAccounts[0].updatedAt=T+1]){
    const x=source(); change(x)
    assert.deepEqual((await read(x)).comparisons.codex[1].limits,[])
  }
  const missing=source()
  missing.rateLimits.inactiveCodexAccounts=[]
  const l=weekly((await read(missing)).comparisons.codex[1])
  assert.deepEqual([l.at,l.left,l.observed,l.pace],[T-H,20,true,undefined])
  for(const points of [series([1,8,55],R,300),series([1,8,55],R+H)]) {
    box.series['local|codex|private-bravo|weekly']=points
    assert.equal(weekly((await read(source())).comparisons.codex[1]).pace,null)
  }
  delete box.series['local|codex|private-bravo|weekly']
  assert.deepEqual((await read(missing)).comparisons.codex[1].limits,[])
  const foreign=source()
  foreign.rateLimits.codexTarget.runtime='wsl'
  assert.equal((await read(foreign)).comparisons,undefined)
})

test('system default, Claude Fable and Antigravity cached model pools stay distinct',async()=>{
  const {read,box,fields}=rig()
  const x=source()
  x.codex.systemDefault={hasAuth:true,email:'default@example.invalid'}
  const shared=reading('codex',null,52)
  shared.usageMetadata.account={email:'DEFAULT@example.invalid'}
  x.rateLimits.inactiveCodexAccounts.push({accountId:'codex-system-default',rateLimits:shared})
  x.claude=roster()
  x.rateLimits.claude=reading('claude',A,2)
  x.rateLimits.inactiveClaudeAccounts=[{accountId:B,rateLimits:{...reading('claude',B,70),fableWeekly:win(98)}}]
  x.antigravity=roster(A,[A,B,C])
  const agy=(id:string,n:number)=>({provider:'antigravity',status:'ok',usageMetadata:{account:{id}},updatedAt:T,
    buckets:['gemini-5h','gemini-weekly','3p-5h','3p-weekly','gemini-pro'].map((id,i)=>({id,...win(n+i,id.endsWith('5h')?300:10080,id.endsWith('5h')?T+H:R)}))})
  x.rateLimits.antigravity=agy(A,11)
  x.rateLimits.antigravityAccounts=[{accountId:B,active:false,selected:true,rateLimits:agy(B,55)}]
  x.rateLimits.inactiveAntigravityReads=[{accountId:C,status:'not-read'}]
  const {u,comparisons:c}=await read(x)
  assert.equal(weekly(c.codex.find((r:any)=>!r.number)).left,48)
  assert.equal(c.claude[1].limits.find((l:any)=>l.window==='fableWeekly').left,2)
  assert.equal(c.antigravity[0].active,true)
  assert.equal(c.antigravity[1].active,false)
  assert.deepEqual(Object.fromEntries(c.antigravity[1].limits.map((l:any)=>[l.window,l.left])),
    {'gemini-5h':45,'gemini-weekly':44,'3p-5h':43,'3p-weekly':42,'gemini-pro':41})
  assert.deepEqual(c.antigravity[2].limits,[])
  assert.deepEqual(Object.keys(fields(u,{hiddenAgents:['codex','claude']}).comparisons),['antigravity'])
  box.now=T+21*60000
  assert.equal(weekly(fields(u).comparisons.codex[0]).observed,true)
  assert.equal(fields(u).codexCredits,undefined)
})

test('comparison rejects a replaced shared login, null alone and unowned default history',async()=>{
  const {read,box,fields}=rig()
  box.series={'local|codex|default|weekly':series([51,70,99])}
  const shared=(mail:string,reported?:string)=>{
    const x=source()
    x.codex=roster(null,[B])
    x.codex.systemDefault={hasAuth:true,email:mail}
    x.rateLimits.codex=reading('codex',null,mail===A?43:12,T-120000)
    x.rateLimits.codex.usageMetadata.account={email:reported}
    return x
  }
  const old=await read(shared(A,A))
  assert.equal(weekly(old.comparisons.codex[0]).left,57)
  for(const x of [shared(B,A),shared(B),shared('','')])
    assert.deepEqual((await read(x)).comparisons.codex[0].limits,[])
  assert.deepEqual(fields(old.u),{})
  const {comparisons}=await read(shared(B,B))
  const w=weekly(comparisons.codex[0])
  assert.deepEqual([w.left,w.at,w.pace],[88,T-120000,null])
  assert.doesNotMatch(JSON.stringify(comparisons),/private|@/)
})

test('per-account projection separates identical IDs across providers, pending reads and profile-only rows',async()=>{
  const {read,box,accounts}=rig()
  const x=source()
  x.opencode=roster(B)
  x.claude=roster()
  x.rateLimits.claude=reading('claude',A,42,T-5000)
  x.rateLimits.inactiveClaudeAccounts=[{accountId:B,rateLimits:reading('claude',B,62,T-8000),isFetching:true}]
  box.series={'local|codex|private-alpha|weekly':series([37,38,39]),
    'local|codex|private-bravo|weekly':series([40,65,88]),
    'local|claude|private-bravo|weekly':series([11,31,60]),
    'local|opencode|private-bravo|weekly':series([3,9,45])}
  const {comparisons:c}=await read(x)
  const result=(r:any)=>[weekly(r).left,weekly(r).at,weekly(r).observed,weekly(r).pace?.runsOut]
  assert.deepEqual(c.codex.map(result),[[60,T,false,false],[6,T-60000,false,true]])
  assert.deepEqual(c.claude.map(result),[[58,T-5000,false,undefined],[38,T-8000,true,undefined]])
  const {providers}=accounts.providerViews({series:box.series,tokenProviders:new Set(['opencode'])})
  const local=accounts.localComparisons(providers,[])
  assert.deepEqual(local.comparisons.opencode.map((r:any)=>[r.active,r.limits]),[[true,[]],[false,[]]])
  x.rateLimits.inactiveClaudeAccounts=[]
  const past=weekly((await read(x)).comparisons.claude[1])
  assert.deepEqual([past.at,past.left,past.observed,past.pace],[T-H,40,true,undefined])
  x.claude.accounts[1].lastAuthenticatedAt=T-100
  assert.deepEqual((await read(x)).comparisons.claude[1].limits,[])
})

test('local model pools reject contradictory login, foreign host, duplicate buckets and incorrect period',async()=>{
  const {read,box}=rig()
  const x=source()
  x.antigravity=roster()
  const agy=(id:string,n:number)=>({provider:'antigravity',status:'ok',usageMetadata:{account:{id}},updatedAt:T,
    buckets:[{id:'gemini-5h',...win(n,300,T+H)},{id:'3p-weekly',...win(n+1)}]})
  x.rateLimits.antigravity=agy(A,11)
  const item=x.rateLimits.antigravityAccounts=[{active:false,accountId:B,rateLimits:agy(B,68)}]
  x.rateLimits.inactiveAntigravityReads=[{accountId:B,status:'reading'}]
  box.series={'local|antigravity|private-bravo|3p-weekly':series([11,31,60])}
  const cached=(await read(x)).comparisons.antigravity[1].limits
  assert.deepEqual(cached.map((l:any)=>[l.left,l.at,l.observed,l.pace]),[[32,T,true,null],[31,T,true,null]])
  x.rateLimits.inactiveAntigravityReads=[]
  for(const change of [
    (r:any)=>r.usageMetadata.account.email='other@example.invalid',
    (r:any)=>r.hostId='remote',
    (r:any)=>r.buckets.push(r.buckets[0]),
    (r:any)=>r.buckets.forEach((b:any)=>b.windowMinutes=60)]){
    const r=item[0].rateLimits=agy(B,68)
    change(r)
    assert.deepEqual((await read(x)).comparisons.antigravity[1].limits,[])
  }
})

test('inactive free-tier history has a single monthly cycle, never a five-hour estimate',async()=>{
  const {read,box}=rig()
  const x=source()
  x.rateLimits.inactiveCodexAccounts=[]
  const month=series([10,19,28],R,43200)
  box.series={'local|codex|private-bravo|session':month}
  const [l]= (await read(x)).comparisons.codex[1].limits
  assert.deepEqual([l.window,l.left,l.at,l.observed,l.pace],['monthly',72,T-H,true,undefined])
  box.series['local|codex|private-bravo|monthly']=month
  assert.deepEqual((await read(x)).comparisons.codex[1].limits,[])
  const y=source()
  y.rateLimits.inactiveCodexAccounts[0].rateLimits.weekly.resetsAt=Number.MAX_VALUE
  assert.equal(weekly((await read(y)).comparisons.codex[1]),undefined)
})

test('local desktop pairs timestamps with accounts, hides on request and expires without a read',{skip:!hasChrome},async()=>{
  const {read}=rig()
  const x=source()
  const item=x.rateLimits.inactiveCodexAccounts[0]
  item.updatedAt=item.rateLimits.updatedAt=T-10*60000
  item.rateLimits.weekly.resetsAt=R+H
  const {u,...local}=await read(x)
  await withPanel('bc-multi-account-', errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(team(Date.now()), {width:1160,usage:{...u,...local},stored:{'prefs:v1':{usage:'limits',language:'en',usageView:'table'}}})
    await p.waitFor('!usageLoading && !!document.querySelector("[data-uexpand=codex]")')
    await p.evalJs('document.querySelector("[data-uexpand=codex]").click();0')
    await p.waitFor('document.querySelectorAll(".u-compare section").length===2')
    const results=await p.evalJs(`(()=>{
      const stamp=at=>formatTz(at,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
      const cards=[...document.querySelectorAll('.u-compare section')]
      return cards.map((c,i)=>{
        const text=c.querySelector('.u-ac-limit:last-child').textContent
        return [c.offsetTop===cards[0].offsetTop,text.includes(i?'6%':'60%'),
          text.includes(stamp(i?${T-10*60000}:${T})),text.includes(stamp(i?${R+H}:${R}))]
      })
    })()`)
    assert.deepEqual(results,[[true,true,true,true],[true,true,true,true]])
    const expired=await p.evalJs(`(()=>{
      const reads=__reqs.length
      for(const l of usageData.comparisons.codex[1].limits) l.expiresAt=Date.now()-1
      drawUsage()
      const cards=[...document.querySelectorAll('.u-compare section')]
      return [__reqs.length===reads,...cards.map(c=>c.textContent.includes('unconfirmed'))]
    })()`)
    assert.deepEqual(expired,[true,false,true])
    await p.evalJs('takePrefs({...prefsNow,hiddenAgents:["codex"]});0')
    assert.equal(await p.evalJs('!!usageData.comparisons?.codex||!!usageData.codexCredits||!!document.querySelector(".u-compare")'),false)
  })
})

test('account comparison in narrow table and timeline, choices, language, failure and privacy',{skip:!hasChrome},async()=>{
  const {read,box}=rig()
  const x=source()
  x.codex.accounts.push({id:C})
  box.series={'local|codex|private-charlie|weekly':series([20,23,24])}
  const {u,...local}=await read(x)
  await withPanel('bc-multi-account-', errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(team(Date.now()), {width:340, usage:{...u,...local},stored:{'prefs:v1':{usage:'limits',language:'en',usageView:'table'}}})
    await p.waitFor('!usageLoading && !!document.querySelector("[data-uexpand=codex]")')
    await p.evalJs('document.querySelector("[data-uexpand=codex]").click();0')
    await p.waitFor('document.querySelectorAll(".u-compare section").length===3')
    assert.ok(await p.evalJs('document.querySelector(".u-compare").clientWidth>100'))
    const cards=await p.evalJs('[...document.querySelectorAll(".u-compare section")].map(s=>s.textContent)')
    assert.match(cards[0],/Active.*60%/)
    assert.match(cards[1],/6%/)
    assert.match(cards[2],/76%.*Last seen.*unconfirmed/)
    const langs=await p.evalJs('BotPrefs.LIST.find(x=>x.key==="language").values.filter(x=>x!=="auto")')
    assert.equal(langs.length,11)
    for(const language of langs) {
      await p.evalJs('takePrefs({...prefsNow,language:"'+language+'",usageView:"timeline"});0')
      assert.equal(await p.evalJs('!!document.querySelector("[data-uview-panel=timeline]") && [...document.querySelectorAll(".u-compare,.u-compare section")].every(e=>e.clientWidth>100 && e.scrollWidth<=e.clientWidth+1) && document.querySelector(".u-compare summary").textContent===I18.t("usage.accountCompare")'),true,language)
    }
    await p.evalJs('document.querySelector(".u-compare summary").click();drawUsage();0')
    assert.equal(await p.evalJs('document.querySelector(".u-compare").open'),false)
    await p.evalJs('window.savedUsage=__usage;__usage=null;loadUsage(true)')
    assert.equal(await p.evalJs('!!document.querySelector(".u-compare")'),false)
    await p.evalJs('orca.web={readOnly:true};__usage=savedUsage;loadUsage(true)')
    assert.equal(await p.evalJs('!!usageData.comparisons||!!document.querySelector(".u-compare")'),false)
  })
})

test('active comparison follows confirmed exhaustion across reset drift without borrowing another slot', async()=>{
  const {box,read}=rig()
  const x=source(A,28)
  x.rateLimits.codex.updatedAt=T-120000
  const point=(reset:number)=>({windowMinutes:10080,points:[[(T-30000)/1000,100,reset/1000]]})
  box.series={['local|codex|'+A+'|weekly']:point(R+60000),['local|codex|'+B+'|weekly']:point(R+60000)}
  const {u,comparisons,codexCredits}=await read(x)
  const [a,b]=comparisons.codex
  const main=weekly(u.providers.find((p:any)=>p.id==='codex'))
  assert.deepEqual([main.left,weekly(a).left,weekly(a).at,weekly(a).pace.basis,weekly(b).left],[0,0,T-30000,'exhausted',6])
  assert.equal(codexCredits.balance,28.125)
  assert.equal(buildRemainingUsage(u).sources.codex.remaining_percent,0)
  box.series['local|codex|'+A+'|weekly']=point(R+11*60000)
  const later=await read()
  assert.equal(weekly(later.comparisons.codex[0]).left,72)
  assert.equal(weekly(later.u.providers.find((p:any)=>p.id==='codex')).left,72)
})

test('cycle boundary keeps the same verified window across Usage, comparison, web, export and alerts', async()=>{
  const {createOutside}=await import('./outside.mjs')
  const {box,read}=rig()
  const point=(ago:number,used:number,until:number)=>[T/1000-ago,used,T/1000+until]
  const ended=point(120,100,-30), next=point(15,2,17985), future=point(120,100,90)
  const key='local|claude|'+A+'|session'
  const x={claude:roster(),codex:{accounts:[]},rateLimits:{claudeTarget:{runtime:'host'},
    claude:{status:'ok',provider:'claude',usageMetadata:{readingAccount:{accountId:A,runtime:'host'}},
      updatedAt:T-180000,session:win(98,300,T+30000)}}}
  async function check(points:number[][],expected:number[]|null) {
    const foreign={windowMinutes:300,points:[point(1,100,30)]}
    box.series={[key]:{windowMinutes:300,points},['local|claude|'+B+'|session']:foreign,
      ['remote|claude|'+A+'|session']:foreign,['local|claude|'+A+'|fableWeekly']:foreign}
    const {u,comparisons}=await read(x)
    const web:any=createWebView().reply('usage',{...u,comparisons})
    const file=buildRemainingUsage(u).sources.claude_subscription
    const rows=(v:any)=>v.providers.find((p:any)=>p.id==='claude').limits
    const [active,inactive]=comparisons.claude
    assert.equal(active.active,true)
    assert.deepEqual(inactive.limits.map((l:any)=>[l.window,l.left,l.observed]),[["session",0,true]])
    for(const limits of [rows(u),active.limits,rows(web),u.limits,web.limits]){
      if(!expected){assert.deepEqual(limits,[]);continue}
      assert.equal(limits.length,1)
      const [l]=limits
      assert.deepEqual([l.left,(l.at-T)/1000,(l.resetsAt-T)/1000],expected)
      assert.equal(l.stale??l.observed,false)
      assert.equal(l.pace?.basis,expected[0]===0?'exhausted':undefined)
    }
    assert.equal(file.readable,!!expected)
    assert.equal(file.remaining_percent,expected?.[0]??null)
    if(expected) assert.equal(file.windows.session.resets_at,new Date(T+expected[2]*1000).toISOString())
    let change:any, values:any[]=[],bar='',alerts=0
    const outside=createOutside({clock:()=>T,limits:()=>values,openPanel:async()=>{},
      source:async({onChange}:any)=>{change=onChange;return {close(){}}},
      orca:{storage:{get:async()=>null,set:async()=>{}},host:{call:async(method:string,data:any)=>{
        if(method==='statusBar.update')bar=data.text
        if(method==='notifications.show')alerts++
      }}}})
    try {
      await outside.configure({usage:'limits',language:'en',statusBar:'on',statusFields:['limit'],statusZero:'off',
        notifications:'on',notifyEvents:['limit'],notifyQuiet:'',notifyBelow:10,mutedBots:[],mutedProjects:[]})
      const tick=async()=>{change({active:[],waiting:[],events:[]});await outside.flush()}
      await tick() // Start with no limits so the first-event guard cannot hide a false alert.
      values=u.limits
      await tick()
      assert.equal(bar,expected?expected[0]+'%':'–%')
      assert.equal(alerts,expected?.[0]===0?1:0)
    } finally {outside.stop()}
  }
  await check([ended,next],[98,-15,17985])
  await check([next,point(-1,100,30),ended],[98,-15,17985])
  await check([ended],null)
  await check([point(120,100,0)],null)
  await check([future,next],null)
  await check([ended,next,point(15,100,17985)],null)
  await check([future],[0,-120,90])
})

test('cycle boundary cannot borrow the normalized name or another pool of a managed window', async()=>{
  const {box,read}=rig()
  const x=source()
  const r=x.rateLimits.codex
  delete r.weekly
  r.updatedAt=T-180000
  r.session=win(35,43200,T+30000) // reported in session, displayed as monthly
  const foreign={windowMinutes:43200,points:[[(T-120000)/1000,100,(T+90000)/1000]]}
  box.series={['local|codex|'+A+'|monthly']:foreign,['local|codex|'+A+'|session']:{...foreign,pool:'extra'}}
  const {u,comparisons}=await read(x)
  const main=u.providers.find((p:any)=>p.id==='codex')
  for(const row of [main,comparisons.codex[0]]) {
    assert.deepEqual(row.limits.map((l:any)=>[l.window,l.left,l.at]),[['monthly',65,T-180000]])
  }
  assert.equal(buildRemainingUsage(u).sources.codex.remaining_percent,65)
})

test('Gemini models follow only surviving core windows after cycle reconciliation', async()=>{
  const {box,read}=rig()
  const buckets=[
    {id:'gemini-5h',...win(98,300,T+30000)}, {id:'gemini-pro',...win(21,300,T+H)},
    {id:'gemini-weekly',...win(36,10080,T+30000)}, {id:'gemini-flash',...win(17)},
    {id:'3p-5h',...win(100,300,T+H)}
  ]
  const data={claude:{accounts:[]},codex:{accounts:[]},antigravity:roster(),rateLimits:{
    antigravity:{provider:'antigravity',status:'ok',updatedAt:T-180000,usageMetadata:{account:{id:A}},buckets}}}
  for(const [held,minutes,model,other] of [
    ['gemini-5h',300,'gemini-pro','gemini-flash'],['gemini-weekly',10080,'gemini-flash','gemini-pro']
  ] as const){
    box.series={['local|antigravity|'+A+'|'+held]:{windowMinutes:minutes,points:[[(T-120000)/1000,100,(T-30000)/1000]]}}
    const {u}=await read(data)
    const live=u.providers.find((p:any)=>p.id==='antigravity').limits
    for(const rows of [live,u.limits,createWebView().reply('usage',u).limits]){
      const pools=Object.fromEntries(rows.map((l:any)=>[l.window,l.pool]))
      assert.equal(pools[held],undefined)
      assert.equal(pools[model],'primary')
      assert.equal(pools[other],'extra')
      assert.equal(pools[minutes===300?'gemini-weekly':'gemini-5h'],'primary')
      assert.equal(pools['3p-5h'],'extra')
    }
  }
})
