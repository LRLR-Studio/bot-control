import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome } from './chrome-helper.ts'
import { withPanel, team, item } from './panel-helper.ts'

for (const look of ['compact','detailed','first']) test(look+' list: real keys, IME, click, answer and undo', {skip:!hasChrome}, () =>
  withPanel('list-keys-', errors=>assert.deepEqual(errors,[]),async p=>{
    const s:any=team(Date.now()), id=s.bots[0]
    s.answer='send'
    s.items=[item(id,7,'needs_you','Route',{options:[{prompt:'Pick?',options:['East','West']}]},'Pick?')]
    await p.boot(s,{width:360,stored:{'prefs:v1':{listLook:look,prompts:'on'}}})
    const called=(n:string)=>p.evalJs(`__reqs.filter(x=>x[0]==='${n}').map(x=>x[1])`)
    await p.key('/')
    await p.send('Input.insertText',{text:'LEAD'})
    assert.equal(await p.evalJs("document.querySelectorAll('.bl-project .bl-entry').length"),1)
    await p.send('Input.imeSetComposition',{text:'가',selectionStart:1,selectionEnd:1})
    await p.key('Enter')
    assert.deepEqual(await called('openChat'),[])
    await p.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0})
    await p.key('Escape')
    await p.key('ArrowDown');await p.key('ArrowUp')
    await p.key('ArrowRight');await p.waitFor("document.querySelector('.bl-sub')")
    await p.key('ArrowLeft')
    await p.key('Enter')
    assert.deepEqual(await called('openChat'),[{token:s.home[id]}])
    await p.press('.bl-home')
    assert.equal((await called('openChat')).length,2)
    if(look!=='first')await p.press('[data-answer-toggle]')
    await p.press('#bot-list .opt')
    await p.waitFor("document.querySelector('#bot-list [data-act=undo]')")
    const [answer]=await called('answer')
    assert.equal(answer.label,'East')
    await p.press('#bot-list [data-act=undo]')
    assert.deepEqual(await called('answerUndo'),[{id:answer.id}])
    await p.waitFor("!document.querySelector('#bot-list [data-act=undo]')")
    await p.press('[data-only=answer]')
    assert.equal(await p.evalJs("document.querySelectorAll('.bl-project .bl-entry').length"),1)
  }))
