import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'

import { crowd,bots,make,sent,click } from './choice-fixture.ts'
for(const scope of ['#now','#detail'])test(scope+' retains the exact choice across live insertions and removals',{skip:!hasChrome},()=>withPanel('target-',e=>assert.deepEqual(e,[]),async p=>{
  const work=scope==='#now',s=crowd(),owner=work?bots[1]:bots[0]
  const full=work?bots.map((b,i)=>make(b,i+7)):[7,8,9].map(n=>make(owner,n))
  const fewer=work?full.slice(0,3):full.slice(1)
  const failures=[]
  for(const remove of [true,false])for(let i=0;i<3;i++){
    s.items=remove?full:fewer
    await p.boot(s,{width:1200,height:1400})
    if(work)await p.press('#tab-now')
    else{
      await p.evalJs("openDetail('"+owner+"');0")
      await sleep(400)
      for(let j=0;j<s.items.length;j++){
        await p.evalJs("[...document.querySelectorAll('#detail [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq'))?.click();0")
        await sleep(120)
      }
    }
    await sleep(200)
    const sel=scope+' .dq[data-task="t:u8"] .opt[data-i="'+i+'"]'
    const [x,y]=await p.hover(sel,.3,.5)
    const under='document.elementFromPoint('+x+','+y+').closest(".opt")===document.querySelector('+JSON.stringify(sel)+')'
    assert.ok(await p.evalJs(under))
    await p.evalJs(live({items:remove?fewer:full}))
    await sleep(220)
    const steady=await p.evalJs(under)
    await click(p,x,y)
    const got=await p.evalJs(sent)
    if(!steady||JSON.stringify(got)!==JSON.stringify([[owner,8,'Choice '+(i+1)]]))failures.push({remove,i,got})
  }
  console.log(scope,JSON.stringify(failures))
  assert.deepEqual(failures,[])
}))

test('A removed, replaced or uncertain decision cannot use an old option', {skip:!hasChrome},()=>withPanel('stale-',e=>assert.deepEqual(e,[]),async p=>{
  const s=crowd(),original=make(bots[0],7)
  s.items=[original,make(bots[1],8)]
  for(const patch of [null,{bot:bots[2]},{number:22},{prompt:'Changed?'},{options:['Other']},{unsure:true}]){
    await p.boot(s,{width:1200,height:1200})
    await p.press('#tab-now')
    const sel='#now .dq[data-task="t:u7"] .opt'
    const [x,y]=await p.hover(sel)
    const replacement=structuredClone(original) as any
    if(patch?.bot)replacement[0]=patch.bot
    if(patch?.number)replacement[1]=patch.number
    if(patch?.prompt)replacement[6].options[0].prompt=patch.prompt
    if(patch?.options)replacement[6].options[0].options=patch.options
    if(patch?.unsure)replacement[6].unsure=true
    await p.evalJs(live({items:patch?[replacement,s.items[1]]:[s.items[1]]}))
    await sleep(100)
    await click(p,x,y)
    assert.deepEqual(await p.evalJs(sent),[],JSON.stringify(patch))
    await p.mouse('mouseMoved',2,2)
    await p.key('Tab')
    if(!patch)await p.waitFor("!document.querySelector('"+sel+"')",1500)
  }
}))

test('Only one answer goes after five seconds, with a second check after storage',async()=>{
  const {createAnswerBook}=await import('./worker.mjs')
  for(const change of [{},{task:'other'},{prompt:'new'},{labels:['No']},{unsure:true},{open:false}]){
    let row:any={open:true,q:'Pick?',task:'t:u1',prompt:'Pick?',labels:['Yes','No']}
    let go:any, calls=0
    const book=createAnswerBook({service:()=>({askRow:()=>row,answer:()=>{calls++;return {ok:true}}}),
      later:(fn:any,ms:number)=>{assert.equal(ms,5000);go=fn},
      save:async(v:any)=>{if(v.list[0]?.phase==='sending')row={...row,...change}}})
    const data={bot:'bot',number:1,q:'Pick?',task:'t:u1',prompt:'Pick?',label:'Yes'}
    assert.equal((await book.pick({...data,task:'old',id:'old'})).ok,false)
    const picks=await Promise.all(['a','b'].map(id=>book.pick({...data,id})))
    assert.deepEqual(picks.map(p=>p.id),['a','a'])
    await go()
    assert.equal(calls,Object.keys(change).length?0:1)
  }
})

for(const scope of ['#now','#detail'])test(scope+' keeps a scrolled keyboard choice through new work',{skip:!hasChrome},()=>withPanel('key-aim-',e=>assert.deepEqual(e,[]),async p=>{
  const work=scope==='#now',s=crowd(),owner=bots[0],result=[]
  const scroll=work?'scrollY':'document.querySelector("#detail .d-body").scrollTop'
  for(const key of ['Enter',' ']){
    s.items=[make(owner,8,14)]
    await p.boot(s,{width:1200,height:580})
    if(work)await p.press('#tab-now')
    else{
      await p.evalJs("openDetail('"+owner+"');0")
      await sleep(400)
      await p.press('#detail [data-act=dexpand]')
    }
    await sleep(350)
    const sel=scope+' .opt[data-i="6"]'
    await p.evalJs('document.querySelector('+JSON.stringify(sel)+').scrollIntoView({block:"center"});0')
    const [x,y]=await p.hover(sel)
    const from=await p.evalJs(scroll)
    await p.wheel(x,y,0,60)
    await sleep(300)
    assert.notEqual(await p.evalJs(scroll),from)
    await p.mouse('mouseMoved',2,2)
    await p.evalJs('document.querySelector('+JSON.stringify(scope+' .opt[data-i="5"]')+').focus();0')
    await p.key('Tab')
    const state='[document.activeElement.dataset.i,'+scroll+',document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect().top]'
    const before=await p.evalJs(state)
    assert.equal(before[0],'6')
    await p.evalJs(live({items:[...s.items,make(work?bots[1]:owner,9)]}))
    await sleep(200)
    const after=await p.evalJs(state)
    await p.key(key);await sleep(120)
    const got=await p.evalJs(sent)
    if(JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(got)!==JSON.stringify([[owner,8,'Choice 7']]))result.push({key,before,after,got})
  }
  console.log(scope,JSON.stringify(result))
  assert.deepEqual(result,[])
}))

test('Another window answering while rows move cannot redirect a stationary click',{skip:!hasChrome},()=>withPanel('other-aim-',e=>assert.deepEqual(e,[]),async p=>{
  const s=crowd()
  s.items=bots.map((b,i)=>make(b,7+i))
  await p.boot(s,{width:1200,height:1400})
  await p.press('#tab-now')
  await sleep(250)
  const [x,y]=await p.hover('#now [data-task="t:u8"] .opt',.3,.5)
  await p.evalJs(live({items:s.items.slice(0,3)}))
  await p.evalJs(live({answers:{rev:5,list:[{id:'other',bot:bots[1],number:8,label:'Choice 1',q:'Pick?',phase:'undo',at:Date.now()}]}}))
  await sleep(200)
  await click(p,x,y)
  assert.deepEqual(await p.evalJs(sent),[])
}))
