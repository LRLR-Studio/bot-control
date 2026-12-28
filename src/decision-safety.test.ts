import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createService, createAnswerBook } from './worker.mjs'
import { askOf, fromFile, fromSaved } from './items.mjs'
import { mapItem } from './live.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, team, item } from './panel-helper.ts'

const prompt='Which route?'
const question=(options:string[],text=prompt)=>({text,ask:{questions:[{prompt,options}]}})
const unsafe=[
  {text:prompt+Array.from({length:9},(_,i)=>'\n- Choice '+i).join('')},
  question(['Delete /Users/sam/a','Delete /Users/sam/b']),
  question(['Keep','file:///tmp/hidden']), question(['Keep','token: fictional']),
  question(['Keep','[redacted]']), question(['Keep','[local file]']),
  question(['Keep','a'.repeat(200)+'1','a'.repeat(200)+'2']),
  question(['Keep','Keep ']), question(['Keep','Ｋeep']), question(['Keep','Ke\u200bep']),
  question(['Keep','\u202eDrop']),question(['Keep'],'Use \u2067that?'),
  question(['Keep'],'Delete /Users/sam/a?'),
  {text:prompt,decisions:[{question:prompt,replies:[{label:'Keep'},{label:'secret=fake'}]}]},
  {text:prompt+'\n- Keep\n- Bearer pretend'},
  {text:prompt,ask:{questions:[{prompt:'x'.repeat(301),options:['Keep']}]}}
]
async function fixture(q:any) {
  const sent:string[][]=[]
  const run=async (a:string[])=>{
    const cmd=a.join(' ')
    if(cmd==='bot list')return {bots:[{id:'b1',name:'Otter',agent:'claude'}],clients:[]}
    if(cmd.startsWith('worktree ps'))return {worktrees:[]}
    if(cmd.startsWith('orchestration worker-list'))return {workers:[]}
    if(cmd.startsWith('orchestration inbox'))return {messages:[]}
    if(cmd.startsWith('bot chats'))return {chats:[]}
    if(cmd.startsWith('bot item list'))return {items:[{uid:'u1',number:7,title:'Route',status:'needs_you',question:q,updatedAt:Date.now(),createdAt:Date.now()}]}
    if(a[1]==='send'){sent.push(a);return {messageId:'m'}}
    return {automations:[]}
  }
  const svc=createService(run,Date.now)
  const snap=await svc.snapshot()
  return {sent,svc,row:snap.items[0]}
}
test('A single unclear choice blocks the entire question, including a direct send',async()=>{
  for(const q of unsafe){
    const {sent,svc,row}=await fixture(q)
    assert.equal(row[6].outside,true)
    assert.equal(row[4],'')
    assert.deepEqual(row[6].options,[])
    assert.equal(askOf(fromSaved(row).question,'needs_you').outside,true)
    assert.equal(svc.askRow('b1',7),null)
    assert.equal((await svc.answer({bot:'b1',number:7,label:'Keep'})).ok,false)
    assert.deepEqual(sent,[])
  }
})
test('File events retain evidence of clipping and unsafe context',()=>{
  for(const q of [question(Array.from({length:9},(_,i)=>String(i))),question(['Keep','/Users/sam/b']),{ask:{questions:[{prompt,options:['Keep']}],context:'password: fake'}}]){
    const i=mapItem({status:'needs_you'},q,null)
    assert.equal(askOf(fromFile(i).question,'needs_you').outside,true)
  }
})
const labels=['진행','やめる','موافق','👩‍💻']
test('Ordinary multilingual choices retain their exact spelling and are checked again at send',async()=>{
  const {sent,svc,row}=await fixture(question(labels))
  assert.deepEqual(svc.askRow('b1',7).labels,labels)
  for(const label of labels)assert.equal((await svc.answer({bot:'b1',number:7,label})).ok,true)
  assert.equal(sent.length,4)
  row[6].options[0].options.push('[redacted]')
  assert.equal((await svc.answer({bot:'b1',number:7,label:labels[0]})).ok,false)
  assert.equal(sent.length,4)
})
test('An unsafe update during the undo window stops even an unchanged label',async()=>{
  const {sent,svc,row}=await fixture(question(labels))
  let fire:any
  const book=createAnswerBook({service:()=>svc,later:(fn:any,ms:number)=>{assert.equal(ms,5000);fire=fn}})
  const pick={id:'first',bot:'b1',number:7,label:labels[0]}
  assert.equal((await book.pick(pick)).ok,true)
  assert.equal((await book.pick({...pick,id:'second'})).id,'first')
  row[6].options[0].options.push('token: fictional')
  await fire()
  assert.equal((await book.list()).list[0].phase,'failed')
  assert.deepEqual(sent,[])
})
test('Ambiguous replies only offer the original item. Safe keyboard answers still undo.',{skip:!hasChrome},()=>withPanel('safety-',e=>assert.deepEqual(e,[]),async p=>{
  const s:any=team(Date.now()),id='id-harbor-gift'
  s.answer='send'
  const set=(options:string[])=>{s.items=[item(id,7,'needs_you','Route',{options:[{prompt,options}]},prompt)]}
  set(['Keep','token: fictional'])
  const check=async(scope:string)=>{
    const box=scope+' .dq'
    await p.waitFor('document.querySelector('+JSON.stringify(box+' [data-act=item]')+')')
    const html=await p.evalJs('document.querySelector('+JSON.stringify(box)+').outerHTML')
    assert.match(html,/original item/)
    assert.doesNotMatch(html,/fictional|Keep|data-act="pick"/)
    assert.deepEqual(await p.evalJs("__reqs.filter(r=>['answer','openItem'].includes(r[0]))"),[])
  }
  await p.boot(s,{width:1200,height:1000})
  await p.press('#tab-now')
  await check('#now')
  await p.evalJs("openDetail('"+id+"');0")
  await sleep(400)
  await p.press('#detail [data-act=dexpand]')
  await check('#detail')
  if(existsSync(new URL('./panel-list.js',import.meta.url)))for(const look of ['compact','first','detailed']){
    await p.boot(s,{width:700,height:1000,stored:{'prefs:v1':{botView:'list',listLook:look}}})
    if(look!=='first')await p.press('[data-answer-toggle]')
    await check('#bot-list')
  }
  set(labels)
  await p.boot(s,{width:1200,height:1000})
  await p.press('#tab-now')
  await p.evalJs("document.querySelector('#now .opt').focus();0")
  await p.key('Enter')
  await p.waitFor("document.querySelector('#now [data-act=undo]')")
  await p.press('#now [data-act=undo]')
  assert.deepEqual(await p.evalJs("__reqs.filter(r=>r[0]==='answer').map(r=>r[1].label)"),[labels[0]])
  assert.equal(await p.evalJs("__reqs.filter(r=>r[0]==='answerUndo').length"),1)
}))
