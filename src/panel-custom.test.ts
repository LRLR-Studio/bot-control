import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {hasChrome,sleep} from './chrome-helper.ts'
import {withPanel,item} from './panel-helper.ts'
import {crowd,bots,sent} from './choice-fixture.ts'

const clean=(e:string[])=>assert.deepEqual(e,[])
test('compact shrinks all desktop lists, including narrow detail rows, without shrinking touch targets',{skip:!hasChrome},()=>withPanel('bc-compact-',clean,async p=>{
 const s=crowd()
 assert.ok(s.bots.length>=33)
 await p.boot(s,{width:1300,height:950,stored:{'prefs:v1':{botView:'list',usage:'off',prompts:'off'}}})
 const measure=async(look:string,density:string)=>{
  await p.evalJs('takePrefs('+JSON.stringify({listLook:look,density})+');0')
  return p.evalJs('document.querySelector("#bot-roster .bl-line").offsetHeight')
 }
 for(const width of [1300,340]){
  await p.size(width,950);await sleep(150)
  for(const mode of ['compact','first','detailed']){
   const normal=await measure(mode,'normal'),tight=await measure(mode,'compact')
   assert.ok(tight>=24&&tight<normal,[mode,width,normal,tight].join(' '))
  }
 }
 await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
 assert.ok(await p.evalJs('matchMedia("(pointer:coarse)").matches'))
 assert.ok(await measure('compact','compact')>=40)
}))
test('quiet and held workers, matching chat labels and return from settings',{skip:!hasChrome},()=>withPanel('bc-custom-',clean,async p=>{
 const s=crowd(),id=bots[0],at=s.at-3600000
 s.chats[id]=[['h','Home',true,at],['a','Same',false,at],['b','Same',false,at]]
 for(const [i,token] of ['a','b'].entries()){
  const n=i+1,w='dispatch-'+n
  const row=item(id,n,'in_progress','Working '+n,{links:[{id:w,state:'working',startedAt:at}]})
  row[5]=token;s.items.push(row)
  s.workers.push([id,n,'Worker '+n,'In progress',at,'',null,'',w,i?{wait:at}:{quiet:1,quietMinutes:60}])
 }
 await p.boot(s,{width:1300,height:950,stored:{'prefs:v1':{botView:'list',usage:'off',prompts:'off'}}})
 await p.press('#bot-list [data-row="'+id+'"] [data-act="bot"]')
 await p.waitFor('ui.selected==="'+id+'"')
 assert.deepEqual(await p.evalJs('[...document.querySelectorAll(".branch-held")].map(e=>e.textContent)'),['Quiet 60m+','Waiting on a command'])
 assert.match(await p.evalJs('document.querySelector(".s-now").innerText'),/Quiet 60m\+/)
 await p.press('#settings');await p.waitFor('ui.setup')
 await p.key('Escape');await p.waitFor('!ui.setup')
 assert.equal(await p.evalJs('ui.selected'),id)
 assert.equal(await p.evalJs('getComputedStyle(document.querySelector("#toast")).pointerEvents'),'none')
 const press=async(selector:string)=>{
  await p.evalJs('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"});0')
  await sleep(120);await p.press(selector,0,.5,.5);await sleep(150)
 }
 await press('.s-activity .fold');await press('.s-activity [data-tab=ses]')
 const labels=await p.evalJs('[...document.querySelectorAll(".s-activity [data-token]")].filter(e=>["a","b"].includes(e.dataset.token)).map(e=>e.querySelector(".aux").textContent).sort()')
 assert.deepEqual(labels,['Chat 1 of 2','Chat 2 of 2'])
 assert.deepEqual(await p.evalJs(sent),[])
}))
