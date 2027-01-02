import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, team, worker, live, item } from './panel-helper.ts'

for(const look of ['compact','first','detailed'])test(look+' a worker joining an expanded bot during search leaves its neighbours in place',{skip:!hasChrome},()=>
  withPanel('list-live-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(team(Date.now()),{width:360,all:true,stored:{'prefs:v1':{listLook:look}}})
    await p.key('/')
    await p.send('Input.insertText',{text:'Home'})
    await p.key('ArrowRight')
    const positions="[...document.querySelectorAll('.bl-project .bl-line')].map(e=>e.getBoundingClientRect().top)"
    const before=await p.evalJs(positions)
    assert.equal(before.length,12)
    await p.evalJs(live({workers:[worker('id-lead',2)]}))
    await p.waitFor("document.querySelector('.bl-sub [data-act=worker]')")
    assert.deepEqual(await p.evalJs(positions),before)
    await p.evalJs(live({workers:[]}))
    await sleep(120)
    assert.deepEqual(await p.evalJs(positions),before)
    assert.equal(await p.evalJs("document.activeElement.id"),'bot-find')
  }))

test('Now first holds finished rows until both pointer and focus leave',{skip:!hasChrome},()=>
  withPanel('list-now-',errors=>assert.deepEqual(errors,[]),async p=>{
    const s=team(Date.now())
    s.items=[item('id-lead',8,'needs_you','Route',{},'Which route?')]
    s.workers=[worker('id-helper',1)]
    await p.boot(s,{width:360,all:true,stored:{'prefs:v1':{listLook:'first'}}})
    const rows="[...document.querySelectorAll('#bot-now .bl-entry')].map(e=>e.dataset.row)"
    const pos="document.querySelector('#bot-now [data-row=id-helper]').getBoundingClientRect().top"
    const before=await p.evalJs(pos)
    const [nx,ny]=await p.hover('#bot-now .bl-home')
    await p.evalJs(live({items:[item('id-harbor-gift',9,'needs_you','Route',{},'Where?')]}))
    await p.waitFor("document.querySelector('#bot-now .bl-finished')")
    assert.deepEqual(await p.evalJs(rows),['id-lead','id-helper','id-harbor-gift'])
    assert.equal(await p.evalJs(pos),before)
    // With default inline Other input visible at 360px, scroll #bot-now by real wheel while hovering inside it
    // so id-helper .bl-home is inside #bot-now's visible bounds before pressing it.
    const dy=await p.evalJs("(()=>{const n=document.querySelector('#bot-now').getBoundingClientRect(),r=document.querySelector('#bot-now [data-row=id-helper] .bl-home').getBoundingClientRect();return r.bottom>n.bottom-4?Math.ceil(r.bottom-n.bottom+60):0})()")
    if(dy>0){await p.wheel(nx,ny,0,dy);await sleep(100)}
    assert.ok(await p.evalJs("(()=>{const b=document.querySelector('#bot-now [data-row=id-helper] .bl-home'),r=b.getBoundingClientRect();return document.elementFromPoint(r.left+r.width*.3,r.top+r.height*.25)?.closest('.bl-home')===b})()"))
    await p.press('#bot-now [data-row=id-helper] .bl-home')
    assert.equal(await p.evalJs("document.activeElement===document.querySelector('#bot-now [data-row=id-helper] .bl-home')"),true)
    await p.mouse('mouseMoved',3,3)
    assert.deepEqual(await p.evalJs(rows),['id-lead','id-helper','id-harbor-gift'])
    await p.key('/')
    await p.waitFor("!document.querySelector('#bot-now .bl-finished')")
    assert.deepEqual(await p.evalJs(rows),['id-harbor-gift','id-helper'])
  }))
