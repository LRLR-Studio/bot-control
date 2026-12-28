import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, worker } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'

const forms=['work','detail','tasks']
if(existsSync(new URL('./panel-list.js',import.meta.url)))forms.push('compact','first','detailed')
for(const look of forms)test(look+' keeps adjacent answers clickable while status changes',{skip:!hasChrome},()=>withPanel('cross-',e=>assert.deepEqual(e,[]),async p=>{
  const work=look==='work',detail=look==='detail'||look==='tasks',first=look==='first',list=!work&&!detail
  const scope=work?'#now':detail?'#detail':first?'#bot-now':'.bl-project'
  const opt=(n:number,i=1)=>scope+' .dq[data-task="t:u'+n+'"] .opt[data-i="'+i+'"]'
  const s=crowd(),items=bots.map((b,i)=>make(detail?bots[0]:b,i+7)),owner=detail?bots[0]:'id-harbor-mgr'
  const status=work?'#now .g-running .task':detail?'#detail .s-now .drow':'.bl-project [data-row=id-harbor-mgr] .bl-dot.bl-on'
  const start=async(initial:any[])=>{
    s.items=initial
    await p.boot(s,{width:list?700:1200,height:1500,stored:{'prefs:v1':{botView:list?'list':'map',listLook:look,botDetails:look==='tasks'?'tasks':'chats'}}})
    if(work)await p.press('#tab-now')
    else if(detail){
      await p.evalJs("openDetail('"+bots[0]+"');0")
      await sleep(400)
      for(let i=0;i<initial.length;i++){
        await p.evalJs("[...document.querySelectorAll('#detail .s-attention .mine [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq'))?.click();0")
        await sleep(100)
      }
    }else if(!first)for(const t of initial)await p.press('.bl-project [data-row='+t[0]+'] [data-answer-toggle]')
    await sleep(120)
  }
  const visible=(sel:string,x:number,y:number)=>p.evalJs('document.elementFromPoint('+x+','+y+')?.closest(".opt")===document.querySelector('+JSON.stringify(sel)+')')
  for(const ends of [false,true])for(const delay of [12,85]){
    // Details sort oldest first. Add an older decision, or end the first
    // one while aiming through its neighbours. Work sorts the other way.
    const full=detail&&!ends?[make(bots[0],6),...items]:items
    const fewer=list||detail?full.slice(1):items.slice(0,3)
    await start(ends?full:fewer)
    const from=8,to=list||detail&&ends?9:7,i=first?0:1
    if(first)await p.evalJs('document.querySelector('+JSON.stringify(opt(from,1))+').scrollIntoView({block:"start"});document.querySelector("#bot-now").scrollTop-=42;0')
    const [x,y]=await p.hover(opt(from),.3,.5),[u,v]=await p.at(opt(to,i),.3,.5)
    assert.ok(await visible(opt(from),x,y)&&await visible(opt(to,i),u,v),JSON.stringify({look,x,y,u,v}))
    const t=Date.now()
    await p.evalJs(live({items:ends?fewer:full,workers:[worker(owner,1)]}))
    await p.waitFor('document.querySelector('+JSON.stringify(status)+')',1800)
    const lag=Date.now()-t
    await sleep(250)
    assert.ok(await visible(opt(from),x,y)&&await visible(opt(to,i),u,v))
    const then=Date.now()
    for(let k=1;k<=6;k++){
      await sleep(Math.max(0,then+k*delay-Date.now()))
      await p.mouse('mouseMoved',x+(u-x)*k/6,y+(v-y)*k/6)
    }
    const elapsed=Date.now()-then
    await click(p,u,v)
    const got=await p.evalJs(sent)
    console.log(look,JSON.stringify({ends,elapsed,lag,got}))
    assert.deepEqual(got,[[items[to-7][0],to,'Choice '+(i+1)]])
  }
  // Removing the target keeps a clear, non-sending way to refresh the choices.
  await start(items)
  if(first)await p.evalJs('document.querySelector('+JSON.stringify(opt(8))+').scrollIntoView({block:"center"});0')
  const [x,y]=await p.hover(opt(8),.3,.5)
  assert.ok(await visible(opt(8),x,y))
  await p.evalJs(live({items:items.filter(t=>t[1]!==8)}))
  await sleep(160)
  await click(p,x,y)
  assert.deepEqual(await p.evalJs(sent),[])
  assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'),/choose again/i)
}))
