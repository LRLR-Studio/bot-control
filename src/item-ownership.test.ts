import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAnswerBook, createService } from './worker.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, item } from './panel-helper.ts'
import { bots, crowd, make } from './choice-fixture.ts'

const [a,b] = bots, now = Date.parse('2026-12-01T00:00:00Z')
const row = (uid='same', number=8) => ({
  uid, number, title:'Review', status:'needs-you', updatedAt:now,
  question:{text:'Pick?',ask:{questions:[{prompt:'Pick?',options:[{label:'Yes'},{label:'No'}]}]}}
})
function setup(saved?: any) {
  const owners = new Map([[a,[row()]], [b,[row(), row('tail',9)]]])
  const actions: string[] = [], callbacks: any[] = []
  const run = async (args:string[]) => {
    const s=args.join(' '), id=args[args.indexOf('--bot')+1]
    if(s==='bot list')return {bots:[a,b].map((id,i)=>({id,name:'Office'+i}))}
    if(s.startsWith('bot item list')) {
      if(saved && id===a)throw Error('old owner unavailable')
      return {items:owners.get(id),page:{}}
    }
    if(s.startsWith('bot chats'))return {chats:[]}
    if(s.startsWith('worktree ps'))return {worktrees:[]}
    if(s.startsWith('orchestration worker-list'))return {workers:[],page:{}}
    if(s.startsWith('orchestration inbox'))return {messages:[]}
    if(s==='automations list')return {automations:[]}
    if(s.startsWith('orchestration send')){actions.push(s);return {}}
    throw Error(s)
  }
  const svc = createService(run as any,()=>now,undefined,{
    savedMap:async()=>saved,
    opener:{platform:'darwin',copy:async()=>{actions.push('copy');return true},openUrl:async(url:string)=>{actions.push(url)}}
  } as any)
  const read=()=>svc.snapshot(undefined,true)
  const book=createAnswerBook({service:()=>svc,clock:()=>now,later:(f:any)=>{callbacks.push(f);return f},drop:()=>{}} as any)
  const send=async(bot:string,beforeDelivery=()=>{})=>{
    const answer=await book.pick({id:'press',bot,number:8,task:'t:same',prompt:'Pick?',label:'Yes',q:'Pick?'})
    beforeDelivery()
    for(const f of callbacks.splice(0))await f()
    return answer.ok
  }
  return {svc,owners,actions,read,send}
}

test('a transfer spanning two bot reads cannot open or answer either owner or shift the next UID',async()=>{
  const {svc,actions,read,send,owners}=setup()
  const full=await read()
  assert.deepEqual(full.items.map((r:any)=>[r[0],r[1]]),[[a,8],[b,8],[b,9]])
  const opens=[]
  for(const bot of [a,b])opens.push((await svc.openItem({bot,number:8,copy:'Yes'})).ok)
  const accepted=await send(a)
  const update=svc.apply({items:[{bot:b,uid:'extra',number:10,status:'in_progress',title:'Next',updatedAt:now}]})
  const tail=update.items.some((r:any)=>r[6].uid==='tail' && r[1]===9)
  const after=(await svc.openItem({bot:a,number:8})).ok
  assert.equal((await svc.openItem({bot:b,number:8})).ok,false)
  console.log('split read', {opens,accepted,tail,after,actions})
  assert.deepEqual({opens,accepted,tail,after,actions},{opens:[false,false],accepted:false,tail:true,after:false,actions:[]})
  owners.set(a,[])
  await read()
  assert.equal((await svc.openItem({bot:a,number:8})).ok,false)
  assert.equal((await svc.openItem({bot:b,number:8,task:'t:same'})).ok,true)
  assert.deepEqual(actions,['orca://bot/'+b+'?botItem=8'])
})

test('a saved owner and the current owner cannot authorize an ambiguous handoff',async()=>{
  const old=setup()
  old.owners.set(b,[])
  const {svc,actions,read,send}=setup((globalThis as any).BotState.forSaving(await old.read(),now))
  const snapshot=await read()
  assert.equal(snapshot.items.find((r:any)=>r[0]===a)[6].unsure,true)
  const opened=(await svc.openItem({bot:a,number:8})).ok, accepted=await send(b)
  console.log('saved + live', {opened,accepted,actions})
  assert.deepEqual({opened,accepted,actions},{opened:false,accepted:false,actions:[]})
})

test('a live transfer during Undo invalidates the queued answer before delivery',async()=>{
  const {owners,read,svc,actions,send}=setup()
  owners.set(b,[])
  await read()
  const accepted=await send(a,()=>svc.apply({items:[{bot:b,uid:'same',number:8,status:'needs_you',
    title:'Review',question:'Pick?',options:[{prompt:'Pick?',options:['Yes','No']}],updatedAt:now+1}]}))
  assert.equal(accepted,true)
  assert.equal(svc.askRow(a,8),null)
  assert.equal(svc.askRow(b,8)?.task,'t:same')
  assert.deepEqual(actions,[])
})

test('a reread cannot redirect an old decision to a replacement with the same coordinates',async()=>{
  const {owners,read,svc,actions,send}=setup()
  owners.set(a,[])
  await read()
  owners.set(b,[row('replacement')])
  await read()
  const opened=(await svc.openItem({bot:b,number:8,task:'t:same'})).ok, accepted=await send(b)
  console.log('replaced', {opened,accepted,actions})
  assert.deepEqual({opened,accepted,actions},{opened:false,accepted:false,actions:[]})
})

test('a duplicate decision UID in detail cannot select the first bot', {skip:!hasChrome},()=>withPanel('bc-ownership-',e=>assert.deepEqual(e,[]),async p=>{
  const s=crowd()
  s.items=[make(a,8),make(b,8)]
  await p.boot(s,{width:1200,height:1000})
  await p.evalJs("openDetail('"+b+"');0")
  await sleep(380)
  await p.press('#detail .mine [data-act=dexpand]')
  await sleep(200)
  const action='#detail .dq [data-act=item]'
  await p.waitFor('document.querySelector("'+action+'")')
  const got="__reqs.filter(([n])=>['answer','openItem','openChat','openWorker'].includes(n))"
  await p.press(action)
  await sleep(120)
  const requests=await p.evalJs(got)
  console.log('clicked',b,requests)
  assert.deepEqual(requests,[])
  assert.ok(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent'))
  await p.mouse('mouseMoved',3,3)
  await p.evalJs('document.activeElement.blur();0')
  await p.evalJs(live({items:[make(b,8)]}))
  await sleep(250)
  await p.press(action)
  await sleep(100)
  assert.deepEqual(await p.evalJs(got),[['openItem',{bot:b,number:8,copy:'',task:'t:u8'}]])
}))

test('a reassignment under a stationary Work open button needs a new selection', {skip:!hasChrome},()=>withPanel('bc-transfer-',e=>assert.deepEqual(e,[]),async p=>{
  const s=crowd(), empty=(id:string)=>item(id,8,'needs_you','Review')
  s.items=[empty(a)]
  await p.boot(s,{width:1200,height:900})
  await p.press('#tab-now')
  const sel='#now .dq [data-act=item]'
  await p.waitFor("document.querySelector('"+sel+"')")
  const [x,y]=await p.hover(sel)
  const owner=`document.elementFromPoint(${x},${y})?.closest('li.task')?.dataset.bot`
  assert.equal(await p.evalJs(owner),a)
  await p.evalJs(live({items:[empty(b)]}))
  await sleep(150)
  assert.equal(await p.evalJs(owner),b)
  for (const dx of [0,1]) {
    if(dx) await p.mouse('mouseMoved',x+dx,y)
    await p.mouse('mousePressed',x+dx,y,{button:'left',buttons:1,clickCount:1})
    await p.mouse('mouseReleased',x+dx,y,{button:'left',clickCount:1})
    await sleep(80)
  }
  const got="__reqs.filter(([n])=>['answer','openItem','openChat','openWorker'].includes(n))"
  console.log('Work transfer',a,b,await p.evalJs(got))
  assert.deepEqual(await p.evalJs(got),[])
  assert.ok(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent'))
  await p.mouse('mouseMoved',3,3)
  await p.press(sel)
  await sleep(100)
  assert.deepEqual(await p.evalJs(got),[['openItem',{bot:b,number:8,copy:'',task:'t:u8'}]])
}))
