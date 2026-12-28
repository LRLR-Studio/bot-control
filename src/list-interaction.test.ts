import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome, sleep } from './chrome-helper.ts'
import { live, withPanel, worker } from './panel-helper.ts'
import { bots, crowd, make } from './choice-fixture.ts'

const opt={skip:!hasChrome}
const clean=(errors:string[])=>assert.deepEqual(errors,[])
const setup=(listLook:string,width=1200)=>({width,height:1800,stored:{'prefs:v1':{botView:'list',listLook}}})
const entry=(id:string)=>'.bl-project [data-row='+id+']'
const roster="[...document.querySelectorAll('.bl-project [data-row]')].map(e=>e.dataset.row)"
for(const look of ['compact','first','detailed']){
  test(look+' temporarily opens folded matches for search and filters',opt,()=>withPanel('fold-',clean,async p=>{
    const s=crowd()
    s.items=[make(bots[1],8)]
    await p.boot(s,setup(look))
    const group='.bl-fold[data-group*=docks]'
    await p.press(group)
    const folded=await p.evalJs('prefsNow.listFolded.slice()')
    assert.equal(folded.length,1)
    const hidden=async()=>{
      assert.ok(!(await p.evalJs(roster)).includes(bots[1]))
      assert.deepEqual(await p.evalJs('prefsNow.listFolded'),folded)
    }
    await hidden()
    await p.key('/')
    await p.send('Input.insertText',{text:'Boat'})
    assert.deepEqual(await p.evalJs(roster),[bots[1]])
    await p.key('Enter')
    assert.deepEqual(await p.evalJs("__reqs.filter(q=>q[0]==='openChat').map(q=>q[1].token)"),[s.home[bots[1]]])
    await p.key('Escape')
    await hidden()
    await p.press('[data-only=answer]')
    assert.deepEqual(await p.evalJs(roster),[bots[1]])
    await p.press('[data-only=answer]')
    await hidden()
  }))

  test(look+' keeps keyboard focus and a pending press across another bot starting',opt,()=>withPanel('list-input-',clean,async p=>{
    await p.boot(crowd(),setup(look))
    const expand=entry(bots[1])+' [data-expand]'
    await p.press('#bot-find')
    await p.evalJs("document.querySelector('"+expand+"').focus();0")
    const active="document.activeElement===document.querySelector('"+expand+"')"
    await p.evalJs(live({workers:[worker('id-harbor-mgr',1)]}))
    await p.waitFor("document.querySelector('.bl-project [data-row=id-harbor-mgr] .bl-dot.bl-on')")
    assert.ok(await p.evalJs(active))
    await p.key('Enter')
    await p.waitFor("document.querySelector('"+entry(bots[1])+" .bl-sub')")
    const [x,y]=await p.hover(expand,.5,.5)
    await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1})
    await p.evalJs(live({workers:[]}))
    await sleep(120)
    await p.mouse('mouseReleased',x,y,{button:'left',clickCount:1})
    await sleep(180)
    assert.ok(await p.evalJs("!document.querySelector('.bl-project .bl-sub,.bl-project .bl-dot.bl-on')"))
    assert.deepEqual(await p.evalJs("__reqs.filter(q=>q[0]==='openChat'||q[0]==='answer')"),[])
  }))

  test(look+' a row can be closed by a second click at the same spot',opt,()=>withPanel('list-spot-',clean,async p=>{
    const s=crowd()
    s.items=bots.map((b,i)=>make(b,i+7))
    await p.boot(s,{...setup(look),all:true})
    for(const width of [360,1570,2128]){
      await p.size(width,1800)
      await sleep(120)
      for(const id of [bots[1],bots[3]])for(const act of ['data-expand','data-answer-toggle']){
        const row=entry(id),button=row+' ['+act+']'
        const coords="(()=>{const r=document.querySelector('"+row+" .bl-line').getBoundingClientRect();return [r.x,r.y,r.width]})()"
        const before=await p.evalJs(coords)
        const [x,y]=await p.hover(button,.5,.5)
        await p.click(x,y)
        await sleep(60)
        assert.deepEqual(await p.evalJs(coords),before,[look,width,id,act].join(' '))
        const pane=await p.evalJs("(()=>{const e=document.querySelector('"+row+" .bl-more'),r=e?.getBoundingClientRect(),g=e?.closest('.bl-members').getBoundingClientRect();return r&&[r.left-g.left,r.right-g.right,document.documentElement.scrollWidth-innerWidth]})()")
        assert.deepEqual(pane,[0,0,0],JSON.stringify({look,width,id,act,pane}))
        await p.click(x,y)
        assert.ok(await p.evalJs("!document.querySelector('"+row+" .bl-more')"))
      }
    }
  }))
}

test('Now names the project on visible and accessible controls and resets on a project swipe',opt,()=>withPanel('list-origin-',clean,async p=>{
  const s=crowd()
  s.items=[make('id-harbor-mgr',7),make('id-meadow-mgr',8)]
  await p.boot(s,{...setup('first'),all:true})
  for(const [id,label] of [['id-harbor-mgr','Harbor'],['id-meadow-mgr','Meadow']]){
    const names=await p.evalJs("(()=>{const e=document.querySelector('#bot-now [data-row="+id+"]');return [e.querySelector('.bl-name').innerText,...[...e.querySelectorAll('[data-answer-toggle],[data-expand],[data-act=bot]')].map(b=>b.ariaLabel)]})()")
    assert.equal(names.length,4)
    for(const name of names)assert.match(name,new RegExp('Manager.*'+label))
  }
  await p.boot(s,setup('first'))
  const [x,y]=await p.hover('#bot-now h3',.5,.5)
  for(let i=0;i<8;i++){await p.wheel(x,y,60);await sleep(16)}
  await p.waitFor("ui.project==='meadow'")
  assert.deepEqual(await p.evalJs("[...document.querySelectorAll('#bot-now .bl-entry')].map(e=>e.dataset.row)"),['id-meadow-mgr'])
  assert.ok(!(await p.evalJs(roster)).includes('id-harbor-mgr'))
  assert.ok(!await p.evalJs("document.querySelector('#bot-now .bl-finished')"))
}))

for(const look of ['compact','first','detailed'])test(look+' narrow rows stay put for 0, 1, 2 and 12 decisions and open the exact chat and worker',opt,()=>withPanel('list-small-',clean,async p=>{
  const bot=bots[1],s=crowd()
  s.chats[bot].push(['tok-boat-side','Repairs',false,s.at])
  s.workers=[worker(bot,1)]
  for(const width of [340,480]){
    await p.boot(s,setup(look,width))
    const positions="[...document.querySelectorAll('.bl-project .bl-line')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})"
    const before=await p.evalJs(positions)
    assert.ok(before.length>=8)
    for(const n of [1,2,12,0]){
      await p.evalJs(live({items:Array.from({length:n},(_,i)=>make(bot,i+1))}))
      await p.waitFor('data.items.length==='+n)
      assert.deepEqual(await p.evalJs(positions),before,look+' '+width+' '+n)
    }
    const row=entry(bot)
    await p.press(row+' [data-expand]')
    await p.press(row+' .bl-sub [data-token=tok-boat-side]')
    await p.press(row+' .bl-sub [data-act=worker]')
    assert.deepEqual(await p.evalJs("__reqs.filter(q=>q[0]==='openChat'||q[0]==='openWorker').map(([name,v])=>[name,v.token||v.id])"),[['openChat','tok-boat-side'],['openWorker','w-'+bot+'1']])
  }
}))

test('chat previews require a local Detailed panel with prompts enabled',opt,()=>withPanel('list-private-',clean,async p=>{
  const s=crowd(),id=bots[1]
  s.lastSaid={[id]:'Private example'}
  const listLook='detailed',preview="document.querySelector('"+entry(id)+" .bl-task').textContent"
  const request="__reqs.some(([n,v])=>n==='snapshot'&&v.listLook==='detailed')"
  for(const web of [false,true]){
    await p.boot(s,{width:1200,stored:{'prefs:v1':{botView:'list',listLook,prompts:'on'}},script:'orca.web='+web})
    assert.equal(await p.evalJs(request),!web)
    assert.equal(await p.evalJs(preview),web?'':'Private example')
    if(web){
      await p.evalJs("choosePref({listLook:'compact'});choosePref({listLook:'detailed'});0")
      assert.ok(!await p.evalJs(request))
    }else{
      for(const prompts of ['off',null,'invalid']){
        await p.evalJs("takePrefs({prompts:"+JSON.stringify(prompts)+"});0")
        assert.equal(await p.evalJs(preview),'')
        assert.ok(!await p.evalJs("Object.hasOwn(data,'lastSaid')"))
      }
    }
  }
}))
