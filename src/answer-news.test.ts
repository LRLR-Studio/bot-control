import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, worker } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'

const forms=['work','detail','tasks']
if(existsSync(new URL('./panel-list.js',import.meta.url)))forms.push('compact','first','detailed')
for(const look of forms)test(look+' shows new decisions and counts during pointer and keyboard selection',{skip:!hasChrome},()=>withPanel('held-news-',e=>assert.deepEqual(e,[]),async p=>{
  const work=look==='work',detail=look==='detail'||look==='tasks',first=look==='first',list=!work&&!detail
  const area=work?'#now':detail?'#detail':first?'#bot-now':'.bl-project'
  const owner=bots[0],s=crowd(),base=make(owner,8),older=make(owner,6),other=make(bots[2],9)
  s.items=[base]
  s.chats[owner].push(['survey','Pier survey',false,s.at])
  const opt=area+' .dq[data-task="t:u8"] .opt[data-i="1"]'
  const sel=JSON.stringify(opt)
  const count=work?'#now .g-needs .cnt':detail?'#detail .s-attention .cnt':area+' [data-row='+owner+'] [data-answer-toggle]'
  const news=work?'#now .g-needs [data-key="t:u6"]':detail?'#detail .mine [data-key="d:'+owner+'#6"]':area+' .dq[data-task="t:u6"]'
  const others=work?'#now .g-needs [data-key="t:u9"]':detail?'#detail .s-now .drow':'.bl-project [data-row='+bots[2]+'] [data-answer-toggle]'
  const visible='document.querySelector('+JSON.stringify(news)+')&&document.querySelector('+JSON.stringify(others)+')&&Number(document.querySelector('+JSON.stringify(count)+')?.textContent)==='+(work?3:2)
  for(const key of [false,true]){
    await p.boot(s,{width:list?700:1200,height:1400,stored:{'prefs:v1':{botView:list?'list':'map',listLook:look,botDetails:look==='tasks'?'tasks':'chats'}}})
    if(work)await p.press('#tab-now')
    else if(detail){
      await p.evalJs("openDetail('"+owner+"');0")
      await sleep(350)
      await p.press('#detail .mine [data-act=dexpand]')
    }else if(!first)await p.press('.bl-project [data-row='+owner+'] [data-answer-toggle]')
    await sleep(150)
    const [x,y]=await p.hover(opt,.3,.5)
    if(key){
      await p.mouse('mouseMoved',3,3)
      await p.evalJs('document.querySelector('+sel+').focus();0')
    }
    const identity='document.querySelector('+sel+')'
    const held=key?'document.activeElement==='+identity:'document.elementFromPoint('+x+','+y+')?.closest(".opt")==='+identity
    assert.ok(await p.evalJs(held))
    const pos='(()=>{const r='+identity+'.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()'
    const before=await p.evalJs(pos),t=Date.now()
    const items=[older,base,other]
    await p.evalJs(live({items,workers:[worker(detail?owner:'id-harbor-mgr',1)]}))
    await p.waitFor(visible,1500)
    const lag=Date.now()-t
    assert.ok(lag<500,look+' '+lag+' ms')
    await sleep(500)
    assert.deepEqual(await p.evalJs(pos),before)
    assert.ok(await p.evalJs(held))
    const delay=Number(process.env.ANSWER_HOLD_MS||800)
    await sleep(Math.max(0,delay/2-(Date.now()-t)))
    await p.evalJs(live({items,busy:[owner,bots[1]],busyChats:{[owner]:['survey',s.home[owner]]}}))
    if(detail){
      assert.match(await p.evalJs('document.querySelector(".d-act").textContent'),/2 Chats/)
      if(look==='detail')assert.equal(await p.evalJs('document.querySelector(".s-chats .cnt").textContent'),'2 active')
      else assert.equal(await p.evalJs('!!document.querySelector(".s-chats")'),false)
    }
    await sleep(Math.max(0,delay-(Date.now()-t)))
    assert.ok(await p.evalJs(visible))
    assert.ok(await p.evalJs(held))
    assert.deepEqual(await p.evalJs(pos),before)
    if(key){await p.key('Enter');await sleep(100)}
    else await click(p,x,y)
    const got=await p.evalJs(sent)
    console.log(look,JSON.stringify({key,lag,delay,got}))
    assert.deepEqual(got,[[owner,8,'Choice 2']])
    assert.deepEqual(await p.evalJs('window.__errors'),[])
  }
}))
