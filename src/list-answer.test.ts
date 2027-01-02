import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome,sleep } from './chrome-helper.ts'
import { withPanel,live,worker } from './panel-helper.ts'
import { crowd,bots,make,sent,click } from './choice-fixture.ts'

for(const look of ['compact','first','detailed'])test(look+' keeps the exact list decision, scroll and keyboard target',{skip:!hasChrome},()=>withPanel('aim-',e=>assert.deepEqual(e,[]),async p=>{
  const s=crowd(),first=look==='first',scope=first?'#bot-now':'.bl-project'
  const boot=async(items:any[],width=700)=>{
    s.items=items
    await p.boot(s,{width,height:1000,stored:{'prefs:v1':{botView:'list',listLook:look}}})
    if(!first)for(const id of new Set(items.map(t=>t[0])))await p.press('.bl-project [data-row='+id+'] [data-answer-toggle]')
  }
  const result=[]
  for(const same of [false,true])for(let i=0;i<3;i++){
    const owner=bots[1],items=bots.map((b,k)=>{const t=make(same?owner:b,7+k) as any;t[3]=b;t[6].createdAt=0;t[6].options[0].recommended=1;return t})
    await boot(items)
    const sel=scope+' .dq[data-task="t:u8"] .opt[data-i="'+i+'"]'
    if(first||same)     await p.evalJs('document.querySelector('+JSON.stringify(sel)+').scrollIntoView({block:"center"});0')
    else {
      // With default inline Other input visible, detailed rows extend past 1000px; reach offscreen options by real wheel scroll.
      const dy=await p.evalJs('(()=>{const r=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return r.bottom>innerHeight-20?Math.ceil(r.bottom-innerHeight+160):0})()')
      if(dy>0)await p.wheel(350,500,0,dy)
    }
    await sleep(100)
    const [x,y]=await p.hover(sel,.3,.5)
    const under='document.elementFromPoint('+x+','+y+').closest(".opt")===document.querySelector('+JSON.stringify(sel)+')'
    assert.ok(await p.evalJs(under),sel)
    await p.evalJs(live({items:items.slice(1)}))
    await sleep(160)
    const steady=await p.evalJs(under)
    await click(p,x,y)
    const got=await p.evalJs(sent)
    if(!steady||JSON.stringify(got)!==JSON.stringify([[owner,8,'Choice '+(i+1)]]))result.push({same,i,got})
  }
  for(const key of ['Enter',' ']){
    await boot([make(bots[1],8,14)],1200)
    const box=scope+' .bl-response'
    const [x,y]=await p.hover(box,.3,.6)
    await p.wheel(x,y,0,180);await sleep(300)
    const top='document.querySelector("'+box+'").scrollTop'
    const before=await p.evalJs(top)
    assert.ok(before>0)
    await p.evalJs(live({workers:[worker(bots[3],1)]}));await sleep(180)
    const after=await p.evalJs(top)
    await p.mouse('mouseMoved',2,2)
    await sleep(80)
    const away=await p.evalJs(top)
    const sel=box+' .opt[data-i="6"]'
    await p.evalJs('document.querySelector('+JSON.stringify(sel)+').focus();0')
    await p.evalJs(live({workers:[]}));await sleep(160)
    const focused=await p.evalJs('document.activeElement===document.querySelector('+JSON.stringify(sel)+')')
    await p.key(key);await sleep(100)
    const got=await p.evalJs(sent)
    if(!focused||before!==after||away!==before||JSON.stringify(got)!==JSON.stringify([[bots[1],8,'Choice 7']]))result.push({key,before,after,away,focused,got})
  }
  console.log(look,JSON.stringify(result))
  assert.deepEqual(result,[])
}))
