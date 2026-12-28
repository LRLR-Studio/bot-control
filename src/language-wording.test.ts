// Exercise production paths with synthetic data only. Do not emulate formatting rules in the test.
import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createService} from './worker.mjs'
import {createWebView} from './web.mjs'
import {openPanel} from './panel-helper.ts'
import {hasChrome} from './chrome-helper.ts'
import {madeLayout,madeSnap,madeBots} from './made-up.ts'
import './layout.js'
const B=(globalThis as any).BotLayout,S=(globalThis as any).BotState

test('locale wording: the structured worker and web leave an unknown device unnamed',async()=>{
 const id='77777777-0000-4000-8000-000000000001',bot={id,name:'Remote'}
 for(const [name,want] of [['',''],['100.64.0.77',''],['studio-mac {a}','studio-mac {a}']]){
  const run=async(args:string[])=>args.join(' ').startsWith('bot list')
   ? {bots:[],clients:[{name,bots:[bot]}]}
   : {bots:[],workers:[],messages:[],items:[],chats:[],worktrees:[],terminals:[],environments:[],page:{}}
  const snap=await createService(run,Date.now,undefined,{structured:true,runInEnv:async()=>({environments:[]})}).snapshot()
  const web=createWebView().reply('snapshot',snap)
  for(const s of [snap,web]){
   assert.equal(s.remoteBots[id].where,want)
   assert.ok(!JSON.stringify(s.remoteBots).includes('100.64.0.77'))
   try{ S.i18n.choose('ko');assert.equal(S.deriveState(s).byBot[id].remote.where,want||'다른 Orca') }
   finally{ S.i18n.choose('en') }
  }
 }
})

test('locale wording: Turkish credit has a date or a period label, Chinese events name the actor',()=>{
 try{
  S.i18n.choose('tr')
  for(const start of [undefined,Date.UTC(2026,8,8)]){
   const credit=S.creditView({used:2,limit:4,start},'UTC')
   assert.ok(credit.tip.startsWith('Başlangıç: '+credit.since+'. '))
   if(start)assert.match(credit.since,/8/)
   else assert.equal(credit.since,'dönem başı')
  }
  for(const lang of ['zh-CN','zh-TW']){
   S.i18n.choose(lang)
   for(const kind of ['created','done','canceled'])
    assert.ok(S.phrase({kind,actor:'test',n:1},()=> 'A {a}').startsWith('由 A {a} '))
  }
 }finally{S.i18n.choose('en')}
})

const ready='new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))'
const changedControls=`(() => {
 const bad=[]
 if(document.documentElement.scrollWidth>innerWidth)bad.push('page')
 for(const b of document.querySelectorAll('.sum,.u-ft,.u-ft button,.u-ctls button,.u-say-card,.u-lt,.bl-filter,.set-n,.set-h,.set-g,[data-pref],#set-rows button,.t-l,#settings-menu,#s-body,.d-head .tb,.d-ctl button,.u-bd-more')){
  if(!b.clientWidth||!b.offsetHeight||getComputedStyle(b).visibility==='hidden')continue
  if(b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1&&getComputedStyle(b).overflowY==='hidden')bad.push([b.className,b.innerText.slice(0,45),b.scrollWidth,b.clientWidth])
 }
 return bad
})()`
test('locale wording: actual worker messages, project titles, counts and narrow controls',{skip:!hasChrome},async()=>{
 const p=await openPanel('bc-wording-')
 const cfg=B.read(madeLayout(12,2,true)),bots=madeBots(12),now=Date.now()
 const s:any=madeSnap(bots,B.classifyBots(bots,cfg),B.view(cfg),now)
 s.items[0][3]='배포 일정 확인';s.items[0][4]='어느 날에 배포할까요?';s.items[1][3]='문서 검토'
 Object.assign(s.items[0][6],{uid:'keep-7',options:[{prompt:s.items[0][4],options:['월요일 {a}','수요일'],recommended:0}]})
 s.workers[0][2]='작업 {n} $&'
 const usage={v:1,at:now,models:[],agents:[],totals:{today:[0,0,0,0],week:[0,0,0,0]},plans:{},sources:{},
  unconnected:[{id:'cursor',name:'Cursor'},{id:'copilot',name:'Copilot'}],
  limits:['claude','codex'].map((provider,i)=>({provider,window:'weekly',minutes:10080,used:40+i*15,left:60-i*15,resetsAt:now+86400000,at:now,stale:false}))}
 const wait=()=>p.evalJs(ready)
 const click=async(sel:string)=>{
  await p.evalJs('document.querySelector('+JSON.stringify(sel)+').scrollIntoView({block:"center"});0')
  await wait();await p.press(sel,0,.5,.5);await wait()
 }
 const problems:any[]=[]
 let tag='ko'
 const record=async(view:string)=>{
  await wait()
  const bad=await p.evalJs(changedControls)
  if(bad.length){problems.push([tag,view,bad]);console.log('overflow',JSON.stringify(problems.at(-1)))}
  if(tag==='ko'&&process.env.BC_FOLLOW_SHOTS){
   const shot=await p.send('Page.captureScreenshot',{format:'png'})
   writeFileSync(join(process.env.BC_FOLLOW_SHOTS,'ko-'+view+'.png'),Buffer.from(shot.data,'base64'))
  }
 }
 try{
  await p.boot(s,{usage,all:true,width:1570,script:"orca.locale='ko-KR'"})
  await p.rest()
  await record('map')
  await p.size(300,900);await wait()
  await record('list')
  await click('#bot-roster [data-act=bot]');await p.waitFor('!!ui.selected')
  await record('details')
  await p.key('Escape');await wait()
  for(tag of ['ko','ja','zh-CN','zh-TW','de','ru','tr','fr','pt','es','en']){
   await p.evalJs('takePrefs({language:'+JSON.stringify(tag)+'});scrollTo(0,0);0')
   await wait()
   const got=await p.evalJs(`(()=>{
    const anon=workerSays({ok:true,kind:'folder'},null,'bot-001',1)
    const named=workerSays({ok:true,kind:'behind',where:'remote',name:'studio-mac',folder:'Data {f}'},__snap.workers[0][8],'bot-003',1)
    const chat=workerSays({ok:true,kind:'chat'},__snap.workers[0][8],'bot-003',1)
    const missing=workerSays({ok:true,kind:'terminal',where:'remote'},null,'bot-001',1)
    const host=document.createElement('div'), signs=BotMapScene.createSigns(host,()=>{})
    signs.put('x',{side:1,text:'Harbor {a}'},[0,0],15,1)
    const tip=host.firstChild.title
    const unknown=BotState.deriveState({...__snap,remoteBots:{'bot-001':{where:'',lastSeen:0}}}).byBot['bot-001'].remote
    const variants=[]
    for(const kind of ['folder','behind','chat','asked','item']){
     for(const id of [null,__snap.workers[0][8]]){
      for(const folder of [undefined,'named-folder']){
       const msg=workerSays({ok:true,kind,where:'remote',why:'window',folder},id,'bot-001',1)
       variants.push(msg)
      }
     }
    }
    for(const why of ['closed','gone','window','place','unknown','failed'])variants.push(workerSays({ok:false,why},null,'bot-001',1))
    const session=(n)=>{const prev=uBotDetail;try{uBotDetail={unmatched:{tokens:2,sessions:n,agents:[],models:[]}};const el=document.createElement('div');el.innerHTML=uBotDetailHtml('bot-001','Test');return el.textContent}finally{uBotDetail=prev}}
    return {variants,anon,named,chat,missing,tip,remote:lastSeenText({where:'studio-mac'}),unknown:lastSeenText({where:unknown.where}),
     held:liveWords([{wait:1},{wait:1}]),run:[2,5,21].map(n=>uRunningText({workers:n,chats:n})),sessions:[2,5,21].map(session)}
   })()`)
   console.log(tag,JSON.stringify({...got,variants:undefined,sessions:tag==='ru'?got.sessions:undefined}))
   assert.ok(got.named.includes('Data {f}')&&got.named.includes('studio-mac')&&got.named.includes('작업 {n} $&'),tag+' '+got.named)
   assert.ok(got.chat.includes('작업 {n} $&')&&got.tip.includes('Harbor {a}')&&got.remote.includes('studio-mac'))
   assert.doesNotMatch(got.anon+got.missing+got.unknown,/undefined|\{\w+\}/)
   for(const msg of got.variants){
    assert.ok(msg.trim(),tag)
    assert.doesNotMatch(msg.replaceAll('작업 {n} $&',''),/undefined|\{\w+\}/)
   }
   if(tag!=='en')assert.doesNotMatch(got.unknown,/the other Orca/)
   if(tag==='ko'){
    assert.equal(got.anon,'워커 폴더 열림. 탭에서 워커를 찾으세요.')
    assert.equal(got.chat,'“작업 {n} $&” 열림')
    assert.equal(got.held,'명령 완료 대기 2개')
    assert.equal(got.remote,'실행 위치 · studio-mac')
    assert.equal(got.unknown,'실행 위치 · 다른 Orca')
   }
   if(tag==='ru'){
    for(const [i,n] of ['2 сеанса','5 сеансов','21 сеанс'].entries())assert.ok(got.sessions[i].includes(n))
    assert.match(got.run[0],/2 чата/);assert.match(got.run[2],/21 исполнитель/)
   }
   if(tag==='de')assert.equal(got.tip,'Nur Harbor {a} anzeigen')
   if(tag==='tr')assert.equal(got.tip,'Yalnızca Harbor {a} göster')
   await p.evalJs('document.querySelector("#usage").scrollIntoView({block:"start"});0')
   await record('usage')
   if(tag==='ko')assert.match(await p.evalJs('document.querySelector("#usage").innerText'),/에이전트에 로그인/)
   await click('#tab-now');await record('work')
   const summary=await p.evalJs('document.querySelector(".summary").innerText')
   if(tag==='en')assert.equal(await p.evalJs('document.querySelector(".sum.k-running").textContent'),'4 workers · 3 chats')
   if(tag==='ko')assert.match(summary,/워커\s*\d+/)
   if(tag==='de')assert.match(await p.evalJs('document.querySelector(".sum.k-decisions").title'),/Entscheidung/)
   await click('#tab-map');await click('#settings')
   await p.evalJs('document.querySelector("#set-n-hideIdle").scrollIntoView({block:"center"});0')
   await record('settings')
   const query=await p.evalJs('document.querySelector("#set-n-hideIdle").textContent')
   await click('#set-search')
   await p.send('Input.insertText',{text:query});await wait()
   assert.ok(await p.evalJs('document.querySelector("#set-n-hideIdle").offsetWidth>0 && !document.querySelector("#set-n-theme").offsetWidth'),tag+' '+query)
   await p.evalJs('document.querySelector("#set-search").value="";document.querySelector("#set-search").dispatchEvent(new Event("input"));0')
   await p.key('Escape');await wait()
   assert.deepEqual(await p.evalJs('window.__errors'),[])
  }
  assert.deepEqual(problems,[])
  assert.deepEqual(await p.evalJs("__reqs.filter(([k])=>['answer','send','copyGuide'].includes(k))"),[])
 }finally{await p.close()}
})
