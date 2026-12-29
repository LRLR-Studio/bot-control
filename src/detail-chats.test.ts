import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, item } from './panel-helper.ts'
import { crowd, bots, make, click, sent } from './choice-fixture.ts'

const id=bots[0], home='tok-'+id, side='tok-side', minute=60000
const chat=(token:string)=>'#detail .parent[data-token="'+token+'"]'
const child=(n:number)=>'#detail .child[data-id="dispatch-'+n+'"]'
const clean=(errors:string[])=>assert.deepEqual(errors,[])
const actions='__reqs.filter(([k])=>/^open(Chat|Worker|Item)$/.test(k)).map(([k,a])=>a.token||a.id||a.number)'
const text=(sel:string)=>'document.querySelector('+JSON.stringify(sel)+').textContent'
const focus=(sel:string)=>'document.querySelector('+JSON.stringify(sel)+').focus();0'
function two(){
 const s=crowd()
 s.chats[id]=[[home,'Home',true,s.at-50*60*minute],[side,'Pier survey',false,s.at]]
 s.busy=[id];s.busyChats={[id]:[side]}
 for(let n=1;n<=4;n++){
  const w='dispatch-'+n,at=s.at-minute*5*n
  const i=item(id,n,'in_progress','Survey '+n,{links:[{id:w,state:'working',startedAt:at}]})
  i[5]=n===1?home:side
  s.items.push(i)
  s.workers.push([id,n,'Worker '+n,'In progress',at,'',null,'',w,...(n===3?[{wait:s.at-minute}]:[])])
 }
 s.items.push(item(id,10,'in_progress','Check the wind'),item(id,11,'waiting','Order paint',{note:'Waiting for stock',waitAt:s.at-minute}))
 return s
}
test('Chats show idle and answering sessions, direct worker targets, folds and current work on a narrow panel',{skip:!hasChrome},()=>withPanel('bc-tree-',clean,async p=>{
 const s=two()
 assert.ok(s.bots.length>=33)
 await p.boot(s,{width:340,height:960})
 await p.evalJs('window.__botControlTest=false;0')
 await p.press('#bot-list [data-row="'+id+'"] [data-act="bot"]')
 await p.waitFor('ui.selected==="'+id+'"')
 const got=()=>p.evalJs('[...document.querySelectorAll("#detail .parent")].map(e=>[e.dataset.token,e.innerText,e.closest("li").querySelectorAll(".child").length])')
 assert.match(await p.evalJs(text('.s-chats .cnt')),/^1 active$/)
 assert.deepEqual((await got()).map(([k,,n]:any[])=>[k,n]),[[home,1],[side,3]])
 assert.match((await got())[0][1],/Idle/);assert.match((await got())[1][1],/Answering/)
 // Dispatch 3 started 15 minutes ago but began waiting on its command only a minute ago.
 const held=child(3)
 assert.equal(await p.evalJs(text(held+' .branch-held')),'Waiting on a command')
 assert.equal(await p.evalJs(text(held+' .duration')),'1 min')
 assert.match(await p.evalJs(`document.querySelector('${held}').title`),/Waiting on a command · 1 min · Open this worker in Orca$/)
 const session='.s-activity [data-key="cw:w:dispatch-3"]'
 assert.equal(await p.evalJs(text(session+' .tm time')),'15 min')
 assert.match(await p.evalJs(text(session+' .aux')),/waiting on a command · 1 min/i)
 assert.match(await p.evalJs(text('.s-now')),/Check the wind/)
 assert.deepEqual(await p.evalJs('[...document.querySelectorAll(".s-queue .fold,.s-activity .fold")].map(b=>b.ariaExpanded)'),['false','false'])
 assert.ok(await p.evalJs('document.querySelector("#detail .d-head .chat").hidden'))
 await p.press(chat(home));await p.press(chat(side),400);await p.press(child(2))
 await p.evalJs(focus(child(3)));await p.key('Enter')
 await p.evalJs(focus(chat(side)));await p.key('Enter')
 assert.deepEqual(await p.evalJs(actions),[home,side,'dispatch-2','dispatch-3',side])
 const toggle='.chat-group:first-child .branch-toggle'
 await p.press(toggle);await sleep(80)
 await p.evalJs(live({busyChats:{[id]:[side,home]}}))
 assert.equal(await p.evalJs(text('.s-chats .cnt')),'2 active')
 assert.equal(await p.evalJs('document.querySelector(".chat-group ul").hidden'),true)
 await p.evalJs(focus(toggle));await p.key(' ')
 await sleep(120)
 assert.equal(await p.evalJs('document.querySelector(".chat-group ul").hidden'),false)
 await p.evalJs(live({busy:[],busyChats:{}}))
 assert.equal(await p.evalJs(text('.s-chats .cnt')),'0 active')
 assert.ok((await got()).every(([,t]:any[])=>t.includes('Idle')))
 await p.evalJs(live({busy:[id],busyChats:{[id]:[home]}}))
 assert.match((await got())[0][1],/Answering/);assert.match((await got())[1][1],/Idle/)
 await p.evalJs('document.querySelector(".s-queue .fold").scrollIntoView({block:"center"});0')
 await p.press('.s-queue .fold')
 assert.equal(await p.evalJs('document.querySelector(".s-queue .fold").ariaExpanded'),'true')
 await p.key('Escape');await sleep(120)
 assert.equal(await p.evalJs('ui.tab'),'map')
}))

test('Stable worker and chat addresses during live changes, including a disappearing target',{skip:!hasChrome},()=>withPanel('bc-aim-',clean,async p=>{
 const s=two()
 await p.boot(s,{width:2128,height:720})
 await p.evalJs('openDetail("'+id+'");0');await sleep(320)
 const [x,y]=await p.hover(child(2),.5,.5)
 const decision=make(id,30)
 await p.evalJs(live({items:[decision,...s.items],workers:[...s.workers].reverse()}))
 await sleep(150)
 assert.equal(await p.evalJs('document.elementFromPoint('+x+','+y+').closest("button").dataset.id'),'dispatch-2')
 await click(p,x,y)
 await p.mouse('mouseMoved',2,2);await p.evalJs(focus(child(3)))
 const top=await p.evalJs('document.activeElement.getBoundingClientRect().top')
 await p.evalJs(live({items:s.items,workers:s.workers}))
 assert.equal(await p.evalJs('document.activeElement.dataset.id'),'dispatch-3')
 assert.ok(Math.abs(await p.evalJs('document.activeElement.getBoundingClientRect().top')-top)<2)
 await p.evalJs('dBody.scrollTop=0;0')
 const [cx,cy]=await p.hover(chat(home))
 await p.mouse('mousePressed',cx,cy,{button:'left',buttons:1,clickCount:1})
 await p.evalJs(live({busyChats:{[id]:[home]}}))
 await p.mouse('mouseReleased',cx,cy,{button:'left',clickCount:1})
 await sleep(100)
 assert.deepEqual(await p.evalJs(actions),['dispatch-2',home])
 const [u,v]=await p.hover(chat(side))
 await p.evalJs(live({chats:{[id]:[s.chats[id][0],['replacement','Replacement',false,s.at]]},busy:[id],busyChats:{[id]:['gone']}}))
 await click(p,u,v)
 assert.deepEqual(await p.evalJs(actions),['dispatch-2',home])
 assert.deepEqual(await p.evalJs(sent),[])
 assert.ok(await p.evalJs('document.querySelector(".d-act [data-act=chat]").disabled'))
 assert.equal(await p.evalJs('document.querySelectorAll(".chat-group:last-child .child").length'),3)
}))

test('Long identical titles and conflicting links stay distinct and the Tasks preference survives reopening',{skip:!hasChrome},()=>withPanel('bc-names-',clean,async p=>{
 const s=two(),title='<button> & " '+('a'.repeat(68))
 s.chats[id][1][1]=title
 s.chats[id].push(['twin',title,false,s.at-minute])
 s.chatSummary={[id]:{total:22,automated:[2]}}
 s.items[0][6].links.push(s.items[1][6].links[0])
 s.items[2][6].chat={name:title,closed:true}
 s.unlinked=[['free',id,s.at-minute]]
 await p.boot(s,{width:340,height:960,keep:true})
 await p.evalJs('openDetail("'+id+'");0')
 const tree=await p.evalJs(text('.s-chats'))
 assert.match(tree,/Chat 1 of 2/);assert.match(tree,/Automation · Chat 2 of 2/)
 assert.match(tree,/Other workers/);assert.match(tree,/Showing 3 of 22/)
 assert.deepEqual(await p.evalJs('[...document.querySelectorAll(".chat-group:last-child .child")].map(b=>b.dataset.id).sort()'),['dispatch-2','dispatch-3','free'])
 assert.equal(await p.evalJs('dBody.scrollWidth-dBody.clientWidth'),0)
 assert.equal(await p.evalJs('document.querySelector(".s-chats .branch-name button")'),null)
 await p.press(chat('twin'));await p.press(chat(side))
 assert.deepEqual(await p.evalJs(actions),['twin',side])
 await p.key('Escape');await sleep(100);await p.press('#settings')
 const setting='[data-pref="botDetails"][data-v="tasks"]'
 await p.evalJs('document.querySelector(\''+setting+'\').scrollIntoView({block:"center"});0')
 await p.press(setting)
 await p.waitFor('prefsNow.botDetails==="tasks"')
 await p.key('Escape');await sleep(100);await p.load()
 await p.evalJs('openDetail("'+id+'");0')
 assert.equal(await p.evalJs('prefsNow.botDetails'),'tasks')
 assert.equal(await p.evalJs('document.querySelector(".s-chats")'),null)
 assert.match(await p.evalJs(text('.d-head .chat')),/Open home chat/)
 await p.press('.d-head .chat')
 assert.deepEqual(await p.evalJs(actions),[home])
 assert.match(await p.evalJs(text('.s-now')),/Check the wind/)
}))
