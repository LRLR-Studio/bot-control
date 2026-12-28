// Only synthetic data. Exercise the actual controls via CDP, including when the host has no matching language.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasChrome } from './chrome-helper.ts'
import { openPanel } from './panel-helper.ts'
import { madeLayout, madeBots, madeSnap } from './made-up.ts'
import './layout.js'
import './prefs.js'

const locale = (v: string) => '[data-pref=language][data-v="' + v + '"]'
const tags = (globalThis as any).BotPrefs.LIST.find((p:any) => p.key==='language').values.slice(1)
const rootLang='document.documentElement.lang'
const ready='new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))'
const boxes = `(() => {
  const list = document.querySelector('#bot-list')
  if (!list.hidden) return Array.from(list.querySelectorAll('.bl-entry'),el=>{
    const b=el.getBoundingClientRect(); return [el.dataset.row,b.x,b.y,b.width,b.height]
  })
  return botControlMap.state.cards.map(c=>[c.id,c.x,c.y,c.w,c.h])
})()`
const cuts = `(() => {
 const bad=[]
 const doc=document.documentElement
 if (doc.scrollWidth>innerWidth+1) bad.push('window '+doc.scrollWidth)
 for(const e of document.querySelectorAll('#settings-menu, #s-body, .set-n, .set-g, .set-h, [data-pref], #set-rows button, .s-head h2, .t-l, .u-ctls button, #u-title, #view-choice button, #now button.opt, .d-head .tb, .d-ctl button, .bl-filter, #look-options button, #reload, #tab-map, #tab-now')){
   if(!e.clientWidth||!e.offsetHeight||getComputedStyle(e).visibility==='hidden')continue
   if(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1&&getComputedStyle(e).overflowY==='hidden')
     bad.push([e.id||e.className||e.dataset.pref,e.innerText.slice(0,50),e.scrollWidth,e.clientWidth,e.scrollHeight,e.clientHeight])
 }
 return bad
})()`

test('33 bots, UI language, keyboard persistence, measured controls and stable positions', {skip:!hasChrome}, async()=>{
 const p=await openPanel('bc-lang33-')
 const layout=(globalThis as any).BotLayout, cfg=layout.read(madeLayout(33,2,true)), bots=madeBots(33)
 const now=Date.now(), s:any=madeSnap(bots,layout.classifyBots(bots,cfg),layout.view(cfg),now)
 Object.assign(s.items[0][6],{uid:'keep-7',options:[{prompt:'Choose {n}?',options:['Working {a}', 'Cancel & wait'],recommended:0}]})
 s.items[0][4]='Choose {n}?'
 s.items[0][3]='배포 일정 확인'
 s.items[1][3]='문서 검토'
 const usage={v:1,at:now,models:[],agents:[],totals:{today:[0,0,0,0],week:[0,0,0,0]},plans:{},sources:{},
  limits:['claude','codex','gemini'].map((provider,i)=>({provider,window:'weekly',minutes:10080,used:40+i*15,left:60-i*15,resetsAt:now+86400000,at:now,stale:false}))}
 const check=async (selector:string)=>{
  await p.evalJs('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center",inline:"nearest"});0')
  await p.evalJs(ready)
  await p.press(selector,0,.5,.5)
  await p.evalJs(ready)
 }
 const seen:string[]=[], issues:any[]=[]
 let tag='',width=0
 const collect=async (where:string)=>{
  await p.evalJs(ready)
  const bad=await p.evalJs(cuts)
  if(bad.length){issues.push([tag,width,where,bad]);console.log('cuts',JSON.stringify(issues.at(-1)))}
  assert.deepEqual(await p.evalJs('window.__errors'),[])
  if(tag==='ko' && process.env.BC_LANG_SHOTS && (width===1570||width===360)){
   const shot=await p.send('Page.captureScreenshot',{format:'png'})
   writeFileSync(join(process.env.BC_LANG_SHOTS,'ko-'+width+'-'+where+'.png'),Buffer.from(shot.data,'base64'))
  }
 }
 try{
  await p.boot(s,{usage,stored:{uiState:{v:2,at:now,project:'all',tab:'map'}},all:true,keep:true,width:1570,script:"orca.locale='ko-KR'"})
  assert.equal(await p.evalJs(rootLang),'ko')
  await check('#settings')
  await check(locale('auto'))
  await p.key('ArrowRight')
  assert.equal(await p.evalJs(rootLang),'ko')
  assert.equal(await p.evalJs('document.activeElement.dataset.v'),'en')
  await p.key('Enter')
  await p.waitFor("prefsNow.language==='en' && JSON.parse(localStorage.getItem('test.prefs:v1')).language==='en'")
  await p.key('Escape')
  await p.load()
  assert.equal(await p.evalJs(rootLang),'en')
  await check('#settings')
  await check(locale('auto'))
  assert.equal(await p.evalJs(rootLang),'ko')
  await p.evalJs("orca.locale='it-IT'; dispatchEvent(new Event('focus'));0")
  assert.equal(await p.evalJs(rootLang),'en')
  await check('#s-close')
  for (tag of ['ko',...tags.filter((t:string)=>t!=='ko')]){
   await p.size(1570,1000);await p.evalJs(ready)
   await check('#settings')
   await check(locale(tag))
   assert.equal(await p.evalJs(rootLang),tag)
   assert.equal(await p.evalJs('document.querySelector("#set-n-language").textContent===I18.t("ui.language")'),true)
   await check('#s-close')
   for(width of [1570,760,360,300]){
    await p.mouse('mouseMoved',2,2)
    await p.size(width,1000);await p.evalJs(ready);await p.rest()
    const initial=await p.evalJs(boxes)
    assert.ok(initial.length>0)
    await p.evalJs('apply({...structuredClone(__snap),at:Date.now()});0')
    await p.evalJs(ready);await p.rest()
    assert.deepEqual(await p.evalJs(boxes),initial,tag+' '+width+' positions')
    if(width>=640)assert.equal(await p.evalJs(`[...document.querySelectorAll('#map .gl')].some(g=>g.textContent===I18.t('ui.coordination'))`),true,tag+' group')
    await collect(width>=640?'map':'list')
    if(width>=640){
     await p.evalJs('apply({...structuredClone(__snap),busy:[...__snap.busy,__snap.bots[8]],at:Date.now()});0')
     await p.evalJs(ready);await p.rest()
     assert.deepEqual(await p.evalJs(boxes),initial,tag+' '+width+' activity')
     await p.evalJs('apply(structuredClone(__snap));0')
    }
    await p.evalJs('document.querySelector("#usage").scrollIntoView({block:"start"});0')
    await collect('usage')
    await p.evalJs('window.scrollTo(0,0);0')
    await check('#settings');await collect('settings')
    if(tag==='ko'&&process.env.BC_LANG_SHOTS){
     await p.evalJs('document.querySelector("#set-n-language").scrollIntoView({block:"center"});0')
     await collect('language')
    }
    await check(await p.evalJs('document.querySelector("#s-close").offsetWidth')?'#s-close':'#back')
    await check('#tab-now');await collect('work')
    assert.ok(await p.evalJs('document.querySelector("#now").innerText.includes("Choose {n}?")'),tag+' question')
    await check('#tab-map')
    if(width>=640){await check('#view-choice button:last-child');await collect('list')}
    await check('#bot-roster [data-act=bot]')
    await p.waitFor('!!ui.selected')
    await collect('details')
    await p.key('Escape');await p.evalJs(ready)
    if(width>=640){await check('#view-choice button:first-child');await p.rest()}
    seen.push(tag+' '+width)
    console.log('checked',seen.at(-1),initial.length)
   }
  }
  assert.equal(seen.length,44)
  assert.deepEqual(await p.evalJs("__reqs.filter(([k])=>k==='answer'||k==='send')"),[])
  assert.deepEqual(issues,[])
 }catch(e){
  console.log(tag,width,await p.evalJs('[window.__errors,document.body.innerText.slice(0,800)]'))
  throw e
 }finally{await p.close()}
})

// Run the actual browser bridge and page against a loopback-only, read-only fixture.
// No real session, host commands, notification API or OS clipboard are involved.
import { openChromeWithServer, sleep } from './chrome-helper.ts'
import { webPage } from './web.mjs'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

test('web follows browser locale, keeps a separate override and makes no editing requests', {skip:!hasChrome}, async()=>{
 const base=new URL('.',import.meta.url),html=webPage(readFileSync(new URL('panel.html',base),'utf8'))
 const layout=(globalThis as any).BotLayout, cfg=layout.read(madeLayout(33,2,true)), bots=madeBots(33)
 const snap:any=madeSnap(bots,layout.classifyBots(bots,cfg),layout.view(cfg))
 const asked:string[]=[]
 delete snap.answer
 const live={mode:'files',label:'Live'},stat={live,version:'0.0.0',source:{origin:'local',name:'this Orca'}}
 const fixtures:any={snapshot:{...snap,...stat},status:stat,art:null,saved:null,usage:{missing:'unavailable'},plans:{plans:{}},messages:{changed:false}}
 const c=await openChromeWithServer({rootDir:fileURLToPath(base),prefix:'bc-langweb-',extraHandler:async(req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return true}
  if(req.url==='/api/events'){res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('event: hello\ndata: '+JSON.stringify({boot:'local',live})+'\n\n');return true}
  if(req.url==='/api/session'){res.end(JSON.stringify({csrf:'fixture'}));return true}
  if(req.url==='/api/request'){
   let body=''
   for await(const chunk of req)body+=chunk
   const {name}=JSON.parse(body)
   asked.push(name);res.end(JSON.stringify(fixtures[name]??null));return true
  }
 }})
 try{
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__errors=[];addEventListener('error',e=>__errors.push(e.message));addEventListener('unhandledrejection',e=>__errors.push(String(e.reason)));Object.defineProperty(navigator,'language',{get:()=>'zh-Hant-TW'})`})
  const load=async()=>{
   await c.send('Page.navigate',{url:c.baseUrl+'/'})
   await sleep(200)
   for(let i=0;i<200;i++){
    if(await c.evalJs('!!(window.__bcBoot && data?.bots?.length===33 && orca.web.state==="live")'))return
    await sleep(70)
   }
   throw Error('web did not boot: '+JSON.stringify(await c.evalJs('window.__errors')))
  }
  await load()
  assert.equal(await c.evalJs(rootLang),'zh-TW')
  const issues:any[]=[]
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion', value:'reduce'}]})
  await c.send('Emulation.setScrollbarsHidden',{hidden:true})
  for(const tag of tags){
   await c.evalJs('choosePref({language:'+JSON.stringify(tag)+'})')
   assert.equal(await c.evalJs(rootLang),tag)
   assert.equal(await c.evalJs('document.querySelector("#tab-now .t-l").textContent===I18.t("ui.work")'),true)
   assert.equal(await c.evalJs('orca.web.readOnly'),true)
   for(const width of [1570,760,360,300]){
    await c.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false})
    await c.evalJs(ready)
    const bad=await c.evalJs(cuts)
    if(bad.length){issues.push([tag,width,bad]);console.log('web cuts',JSON.stringify(issues.at(-1)))}
   }
  }
  await c.evalJs("choosePref({language:'ko'})")
  await load()
  assert.equal(await c.evalJs(rootLang),'ko')
  await c.evalJs("tabTo('now');0")
  assert.equal(await c.evalJs("document.querySelectorAll('#now .opt:not([disabled])').length"),0)
  assert.equal(await c.evalJs(`[...document.querySelectorAll('.dq-foot')].every(b=>b.dataset.webAnswer===I18.t('web.answer'))`),true)
  assert.deepEqual(issues,[])
  assert.deepEqual(asked.filter(k=>!(k in fixtures)),[])
  assert.deepEqual(await c.evalJs('window.__errors'),[])
 }finally{await c.close()}
})
