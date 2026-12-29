import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, item } from './panel-helper.ts'
import { crowd, bots } from './choice-fixture.ts'

const [id,second]=bots
const more='.s-chats [data-act="completed-more"]', activity='.s-activity [data-act="completed-more"]'
function sample(){
 const s=crowd()
 s.items=[];s.workers=[]
 for(const bot of [id,second]){
  s.chats[bot]=[['tok-'+bot,'Home',true,s.at],['side-'+bot,'Side',false,s.at]]
  for(let n=0;n<=42;n++){
   const w=bot+'-'+n,at=s.at-60000*(n+1)
   const i=item(bot,n+1,'in_progress','Task '+n,{links:[{id:w,state:n?'completed':'working',startedAt:at-1000}]})
   i[5]=(n%2?'side-':'tok-')+bot;s.items.push(i)
   s.workers.unshift([bot,n+1,'Worker '+n,n?'Completed':'In progress',at-1000,'',n?at:null,'',w,...(n?[]:[{wait:at}])])
  }
 }
 return s
}
test('Completed preview is per bot across chats and preserves live workers, folds and focus',{skip:!hasChrome},()=>withPanel('bc-preview-',errors=>assert.deepEqual(errors,[]),async p=>{
 const s=sample(),rows=(n:number)=>s.workers.filter((w:any)=>w[0]!==id||w[1]<=n+1)
 await p.boot({...s,workers:rows(0)},{width:340,height:900})
 const open=async(bot:string)=>{await p.evalJs('openDetail("'+bot+'");0');await sleep(320)}
 const count=(sel:string)=>p.evalJs('document.querySelectorAll('+JSON.stringify(sel)+').length')
 const update=async(n:number)=>{await p.evalJs(live({workers:rows(n)}));await sleep(100)}
 await open(id)
 for(const n of [0,10,11,42]){
  await update(n)
  assert.equal(await count('.s-chats .child'),1+Math.min(n,10),'completed '+n)
  assert.equal(await count(more),Number(n>10))
 }
 assert.deepEqual(await p.evalJs('[...document.querySelectorAll(".chat-group:nth-child(2) .child")].map(b=>b.dataset.id)'),[1,3,5,7,9].map(n=>id+'-'+n))
 await p.press('.chat-group .branch-toggle')
 await p.evalJs('document.querySelector(\''+more+'\').scrollIntoView({block:"center"});0')
 await sleep(100);await p.press(more)
 assert.equal(await count('.s-chats .child'),43)
 assert.equal(await p.evalJs('document.activeElement.dataset.id'),id+'-11')
 await update(40)
 assert.equal(await p.evalJs('document.activeElement.dataset.id'),id+'-11')
 await p.evalJs('document.querySelector(\''+more+'\').focus();0')
 await update(41)
 assert.equal(await p.evalJs('document.activeElement.dataset.act'),'completed-more')
 assert.equal(await count('.s-chats .child'),42)
 assert.equal(await count('.chat-group ul[hidden]'),1)
 await open(second);assert.equal(await count('.s-chats .child'),11)
 await open(id);assert.equal(await count('.s-chats .child'),42)
 await p.evalJs('document.querySelector(\''+more+'\').focus();0');await p.key('Enter')
 assert.equal(await count('.s-chats .child'),11)
 await update(10)
 assert.equal(await p.evalJs('document.activeElement.matches(".s-chats .fold")'),true)
 await update(42)
 for(const tag of ['en','ko','ja','zh-CN','zh-TW','es','fr','de','pt','ru','tr']){
  assert.equal(await p.evalJs(`(()=>{
   takePrefs({language:'${tag}'})
   const b=document.querySelector('.s-chats .completed-more')
   return I18.lang==='${tag}'&&b.clientWidth>0&&b.scrollWidth<=b.clientWidth+1&&
    b.textContent.includes(I18.t('pref.completedPreview'))&&b.textContent.includes(I18.t('work.showMore',{n:32}))
  })()`),true,tag)
 }
}))

test('Tasks and read-only details share the completed preview without limiting other results',{skip:!hasChrome},()=>withPanel('bc-preview-web-',errors=>assert.deepEqual(errors,[]),async p=>{
 const s=sample()
 s.workers.push([id,91,'Stopped job','Stopped',s.at-2000,'',s.at-1000,'','halt'])
 await p.boot(s,{width:1200,height:900,stored:{'prefs:v1':{botDetails:'tasks',completedPreview:'5'}}})
 await p.evalJs('orca.web={readOnly:true,opensChat:()=>false};openDetail("'+id+'","activity");0')
 await sleep(340)
 const count=()=>p.evalJs(`document.querySelectorAll('.s-activity li[data-key^="w:"]').length`)
 assert.equal(await p.evalJs('prefsNow.completedPreview'),'5')
 assert.equal(await count(),6)
 assert.equal(await p.evalJs('document.querySelector(".s-chats")'),null)
 await p.evalJs('document.querySelector(\''+activity+'\').focus();0');await p.key(' ')
 assert.equal(await count(),43)
 await p.evalJs('takePrefs({botDetails:"chats",completedPreview:"20"});0')
 await sleep(120)
 assert.equal(await count(),21)
 await p.evalJs('document.querySelector(".s-activity [data-tab=all]").click();0')
 assert.equal(await count(),21)
 await p.evalJs('document.querySelector(".s-activity .completed-more").click();0')
 assert.equal(await count(),43)
 assert.equal(await p.evalJs('document.querySelectorAll(".s-chats .child:disabled").length'),44)
 await p.evalJs('document.querySelector(".s-activity .completed-more").click();0')
 assert.equal(await p.evalJs('document.querySelectorAll(".s-chats .child:disabled").length'),22)
 assert.equal(await p.evalJs('document.querySelectorAll(".s-chats .child:enabled").length'),0)
 assert.deepEqual(await p.evalJs('__reqs.filter(([k])=>/^open/.test(k))'),[])
}))
