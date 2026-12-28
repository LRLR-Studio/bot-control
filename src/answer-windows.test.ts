import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, worker } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'
import { createAnswerBook } from './worker.mjs'

const forms=['work','detail','tasks']
if(existsSync(new URL('./panel-list.js',import.meta.url)))forms.push('compact','first','detailed')
const clean=(errors:string[])=>assert.deepEqual(errors,[])
test('two panels share one decision, undo and choose again',{skip:!hasChrome},()=>withPanel('sender-',clean,a=>withPanel('receiver-',clean,async b=>{
  for(const look of forms){
    const work=look==='work',detail=look==='detail'||look==='tasks',first=look==='first',list=!work&&!detail
    const area=work?'#now':detail?'#detail':first?'#bot-now':'.bl-project'
    const s=crowd(),owner=bots[0]
    s.items=[make(owner,7),make(detail?owner:bots[1],8)]
    const opt=(n:number,i=1)=>area+' .dq[data-task="t:u'+n+'"] .opt[data-i="'+i+'"]'
    const move=async(p:any,sel:string)=>{
      await p.evalJs('document.querySelector('+JSON.stringify(sel)+').scrollIntoView({block:"center"});0')
      const [x,y]=await p.hover(sel,.3,.5)
      assert.ok(await p.evalJs('document.elementFromPoint('+x+','+y+')?.closest("button")===document.querySelector('+JSON.stringify(sel)+')'),look+' '+sel)
      return [x,y] as const
    }
    for(const p of [a,b]){
      await p.boot(s,{width:list?700:1200,height:1400,stored:{'prefs:v1':{botView:list?'list':'map',listLook:look,botDetails:look==='tasks'?'tasks':'chats'}}})
      if(work)await p.press('#tab-now')
      else if(detail){
        await p.evalJs("openDetail('"+owner+"');0")
        await sleep(350)
        for(let i=0;i<2;i++)await p.evalJs("[...document.querySelectorAll('#detail .mine [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq')).click();0")
      }else if(!first)for(const t of s.items)await p.press('.bl-project [data-row='+t[0]+'] [data-answer-toggle]')
      await sleep(120)
    }
    const deliveries:any[]=[],timers=new Set<Function>()
    const book=createAnswerBook({service:()=>({
      askRow:(id:string,n:number)=>s.items.some((t:any)=>t[0]===id&&t[1]===n)?{open:true,task:'t:u'+n,prompt:'Pick?',q:'Pick?',labels:['Choice 1','Choice 2','Choice 3']}:null,
      answer:(v:any)=>{deliveries.push([v.bot,v.number,v.label]);return {ok:true}}
    }),later:(f:Function,ms:number)=>{assert.equal(ms,5000);timers.add(f);return f},drop:(f:Function)=>timers.delete(f)})
    const point=await move(a,opt(7))
    await click(b,...await move(b,opt(7,0)))
    const other=await b.evalJs("__reqs.find(q=>q[0]==='answer')[1]")
    const broadcast=async()=>{const answers=await book.list();for(const p of [a,b])await p.evalJs(live({answers}));await sleep(100)}
    assert.equal((await book.pick(other)).ok,true)
    await broadcast()
    await click(a,...point)
    assert.deepEqual(await a.evalJs(sent),[],look+' already answered')
    await click(a,...await move(a,area+' [data-act=undo]'))
    const undo=await a.evalJs("__reqs.find(q=>q[0]==='answerUndo')?.[1]")
    assert.equal(undo?.id,other.id,look)
    await book.undo(undo);await broadcast()
    assert.equal(timers.size,0)
    // A redirected click is rejected even if the pointer moved a few pixels.
    const [x,y]=await move(a,opt(7))
    await a.evalJs(live({workers:[worker('id-harbor-mgr',1)]}))
    await sleep(100)
    await a.evalJs('(()=>{const b=document.querySelector('+JSON.stringify(opt(7))+'),q=b.closest(".dq");q.style.transform="translateY("+(b.offsetTop-b.previousElementSibling.offsetTop)+"px)"})()')
    await a.mouse('mouseMoved',x+4,y)
    assert.equal(await a.evalJs('document.elementFromPoint('+(x+4)+','+y+').closest(".opt")?.dataset.i'),'0',look)
    await click(a,x+4,y)
    assert.deepEqual(await a.evalJs(sent),[],look+' moved')
    assert.match(await a.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'),/choose again/i)
    for(const n of [7,8]){
      await click(a,...await move(a,opt(n)))
      const req=await a.evalJs("__reqs.filter(q=>q[0]==='answer').at(-1)?.[1]")
      assert.equal(req?.number,n,look)
      assert.equal((await book.pick(req)).ok,true)
    }
    for(const f of [...timers])await f()
    assert.deepEqual(deliveries,s.items.map((t:any)=>[t[0],t[1],'Choice 2']))
    assert.deepEqual(await a.evalJs(sent),deliveries)
    console.log(look,JSON.stringify({blocked:2,undone:1,deliveries}))
    book.stop()
    for(const p of [a,b])clean(await p.evalJs('window.__errors'))
  }
})))
