import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'
import { crowd, make, bots, click, sent } from './choice-fixture.ts'

for(const botDetails of ['chats','tasks'])test(botDetails+' — a detail heading replaced by an answer under a still pointer cannot send it', {skip:!hasChrome}, ()=>withPanel('answer-heading-',errors=>assert.deepEqual(errors,[]),async p=>{
  // With default inline Other input visible, three older collapsed decisions shift
  // the expanded decision above far enough to land an option onto the old heading.
  const owner=bots[0],s=crowd(),items=[7,8,9,10].map(n=>make(owner,n)),more=[4,5,6].map(n=>make(owner,n)).concat(items)
  s.items=items
  await p.boot(s,{width:1200,height:1700,stored:{'prefs:v1':{botDetails}}})
  await p.evalJs("openDetail('"+owner+"');0")
  await sleep(380)
  for(let i=0;i<items.length;i++){
    await p.evalJs("[...document.querySelectorAll('#detail .mine [data-act=dexpand]')].find(e=>!e.closest('[data-key]').querySelector('.dq'))?.click();0")
    await sleep(80)
  }
  // Pick a point by its contents, independent of font metrics and panel height.
  const at="(x,y)=>document.elementFromPoint(x,y)?.closest('[data-act]')?.dataset.act"
  const positions=await p.evalJs("(()=>{const act="+at+",x=document.querySelector('#detail .dq').getBoundingClientRect().left+120,a=[];for(let y=60;y<1450;y+=3)if(act(x,y)==='dexpand')a.push([x,y]);return a})()")
  await p.evalJs(live({items:more}))
  await sleep(150)
  const spot=await p.evalJs(JSON.stringify(positions)+".find(([x,y])=>("+at+")(x,y)==='pick')")
  assert.ok(spot,'an older decision brings an option into the old heading')
  const [x,y]=spot
  const act="("+at+")("+x+","+y+")"
  const press=async (dx:number)=>{
    await p.mouse('mousePressed',x+dx,y,{button:'left',buttons:1,clickCount:1})
    await p.mouse('mouseReleased',x+dx,y,{button:'left',clickCount:1})
  }
  // Consecutive attempts, including the edge of a small unintentional move.
  for(const [dx,wheel] of [[0,0],[1,0],[0,1],[3,0],[4,0],[1,4],[5,0],[12,0],[0,0]]){
    await p.mouse('mouseMoved',3,3)
    await p.evalJs(live({items}))
    await sleep(120)
    assert.equal(await p.evalJs(act),'dexpand')
    await p.mouse('mouseMoved',x-3,y)
    await p.mouse('mouseMoved',x,y)
    if(wheel){await p.wheel(x,y,0,wheel);await sleep(100)}
    await p.evalJs(live({items:more}))
    await sleep(60)
    assert.equal(await p.evalJs(act),'pick')
    if(dx)await p.mouse('mouseMoved',x+dx,y)
    await press(dx)
    await sleep(80)
    await press(dx)
    await sleep(80)
    assert.deepEqual(await p.evalJs(sent),[],JSON.stringify({dx,wheel}))
    assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'),/choose again/i)
  }
  // A deliberate move to a different answer is allowed immediately.
  const option='#detail .dq[data-task="t:u8"] .opt[data-i="1"]'
  await click(p,...await p.hover(option,.3,.5))
  assert.deepEqual(await p.evalJs(sent),[[owner,8,'Choice 2']])
}))
