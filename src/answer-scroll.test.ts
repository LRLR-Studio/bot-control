import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel } from './panel-helper.ts'
import { crowd, bots, make, sent, click } from './choice-fixture.ts'

const forms=['work','detail']
if(existsSync(new URL('./panel-detail.js',import.meta.url)))forms.push('tasks')
if(existsSync(new URL('./panel-list.js',import.meta.url)))forms.push('compact','first','detailed')

for(const look of forms)test(look+' follows the visible answer after real wheel and trackpad scrolling and focuses Undo', {skip:!hasChrome},()=>withPanel('answer-scroll-',errors=>assert.deepEqual(errors,[]),async p=>{
  const work=look==='work',detail=look==='detail'||look==='tasks',first=look==='first',list=!work&&!detail
  const area=work?'#now':detail?'#detail':first?'#bot-now':'.bl-project'
  const owner=bots[0],s=crowd()
  assert.equal(s.bots.length,33)
  const option=area+' .dq[data-task="t:u8"] .opt[data-i="5"]'
  const boot=async(short=false)=>{
    s.items=[make(owner,8,short?3:16)]
    await p.boot(s,{width:list?700:1200,height:short?1700:first?950:620,stored:{'prefs:v1':{
      botView:list?'list':'map',listLook:look,botDetails:look==='tasks'?'tasks':'chats'}}})
    if(work)await p.press('#tab-now')
    else if(detail){
      await p.evalJs("openDetail('"+owner+"');0")
      await sleep(350)
      await p.press('#detail .mine [data-act=dexpand]')
    }else if(!first)await p.press('.bl-project [data-row='+owner+'] [data-answer-toggle]')
    await sleep(150)
    if(short)return
    await p.evalJs('document.querySelector('+JSON.stringify(option)+').scrollIntoView({block:"center"});0')
    await sleep(150)
  }
  for(const [steps,dy] of [[1,100],[3,40],[30,3],[60,1]]){
    await boot()
    const [x,y]=await p.hover(option,.3,.5)
    const hit="document.elementFromPoint("+x+","+y+")?.closest('.opt')?.dataset.label"
    assert.equal(await p.evalJs(hit),'Choice 6')
    for(let n=0;n<steps;n++){await p.wheel(x,y,0,dy);await sleep(12)}
    await sleep(320)
    // A wheel can finish in the gap between adjacent choices.
    if(!await p.evalJs(hit)){await p.wheel(x,y,0,15);await sleep(260)}
    const visible=await p.evalJs(hit)
    assert.match(visible,/^Choice (?:[7-9]|1[0-6])$/)
    await click(p,x,y)
    const got=await p.evalJs(sent)
    console.log(look,JSON.stringify({steps,dy,visible,got}))
    assert.deepEqual(got,[[owner,8,visible]])
  }
  // A new answer following Undo must work without first leaving the question.
  await boot(true)
  const question=area+' .dq[data-task="t:u8"] '
  await sleep(150)
  await p.press(question+'.opt[data-i="1"]')
  await p.press(question+'[data-act=undo]')
  await sleep(200)
  await p.press(question+'.opt[data-i="2"]')
  assert.deepEqual(await p.evalJs(sent),[[owner,8,'Choice 2'],[owner,8,'Choice 3']])
  assert.equal(await p.evalJs("__reqs.filter(q=>q[0]==='answerUndo').length"),1)
  for(const key of ['Enter',' ']){
    await boot()
    await p.mouse('mouseMoved',3,3)
    await p.evalJs('document.querySelector('+JSON.stringify(option)+').focus();0')
    await p.key('Tab')
    await p.key(key)
    await sleep(180)
    assert.deepEqual(await p.evalJs(sent),[[owner,8,'Choice 7']])
    assert.equal(await p.evalJs('document.activeElement.dataset.act'),'undo')
    await p.key(key)
    await sleep(160)
    assert.ok(await p.evalJs("(()=>{const r=__reqs.filter(q=>q[0]==='answer'||q[0]==='answerUndo');return r.length===2&&r[1][0]==='answerUndo'&&r[1][1].id===r[0][1].id})()"))
  }
}))
