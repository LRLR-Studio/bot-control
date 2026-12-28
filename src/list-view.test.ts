import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome } from './chrome-helper.ts'
import { withPanel, team, worker } from './panel-helper.ts'

test('Map and List use settings, a narrow window does not overwrite them', {skip:!hasChrome}, () =>
  withPanel('list-view-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(team(Date.now()),{keep:true,width:760})
    await p.press('#view-choice button:last-child')
    await p.waitFor("map.hidden && document.querySelector('.bl-home')")
    await p.press('.bl-fold')
    await p.waitFor("document.querySelector('.bl-fold').ariaExpanded==='false'")
    await p.load()
    assert.deepEqual(await p.evalJs("[map.hidden,document.querySelector('.bl-fold').ariaExpanded]"),[true,'false'])
    await p.press('#view-choice button:first-child')
    await p.waitFor("!map.hidden && window.botControlMap && !botControlMap.state.moving")
    await p.size(639)
    await p.waitFor("map.hidden && document.querySelector('#view-choice').hidden")
    await p.size(640)
    await p.waitFor("!map.hidden && !document.querySelector('#view-choice').hidden")
    await p.press('#tab-now')
    await p.press('#tab-map')
    await p.rest()
    assert.equal(await p.evalJs('map.hidden'),false)
  }))

for(const width of [360,1200])test('switching styles keeps list controls and selection at '+width,{skip:!hasChrome},()=>
  withPanel('list-choice-',errors=>assert.deepEqual(errors,[]),async p=>{
    const s=team(Date.now())
    s.workers=[worker('id-harbor-gift',1)]
    await p.boot(s,{width,all:true,stored:{'prefs:v1':{botView:'list'}}})
    await p.press('.bl-fold')
    await p.press('[data-only=working]')
    await p.key('/')
    await p.send('Input.insertText',{text:'Home'})
    await p.key('ArrowRight')
    const read="[prefsNow.listLook,prefsNow.listFolded.length,document.querySelector('#bot-find').value,document.querySelector('[data-only=working]').ariaPressed,document.querySelector('.bl-selected:has(.bl-sub)')?.dataset.row]"
    const expected=(look:string)=>[look,1,'Home','true','id-harbor-gift']
    assert.deepEqual(await p.evalJs(read),expected('compact'))
    if(width<900)await p.press('#look-toggle')
    await p.press('#look-options [data-look=detailed]')
    assert.deepEqual(await p.evalJs(read),expected('detailed'))
    await p.press('#settings')
    await p.waitFor("document.querySelector('[data-pref=listLook][data-v=detailed]').ariaChecked==='true'")
    await p.evalJs("document.querySelector('[data-pref=listLook][data-v=first]').scrollIntoView({block:'center'});0")
    await p.evalJs('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(0))))')
    await p.press('[data-pref=listLook][data-v=first]',0,.5,.5)
    await p.key('Escape')
    await p.waitFor("document.querySelector('#look-options [data-look=first]').ariaPressed==='true'")
    assert.deepEqual(await p.evalJs(read),expected('first'))
  }))

test('longer labels fit the view controls and buttons have accessible names',{skip:!hasChrome},()=>
  withPanel('list-labels-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(team(Date.now()),{all:true,width:1200,stored:{'prefs:v1':{botView:'list'}}})
    await p.evalJs(`for(const b of document.querySelectorAll('#look-options button,#view-choice button')){
      const label=b.firstChild;label.textContent+='x'.repeat(Math.ceil(label.textContent.length*.4))
    }`)
    for(const w of [220,300,360,640,760,900,1100,1200]){
      await p.size(w)
      if(w<900)await p.press('#look-toggle')
      assert.deepEqual(await p.evalJs(`[...document.querySelectorAll('#bot-tools button,#bot-list button')].filter(e=>e.clientWidth&&(!e.ariaLabel&&!e.innerText.trim()||e.getBoundingClientRect().right>innerWidth||e.scrollWidth>e.clientWidth+1)).map(e=>e.innerText)`),[],String(w))
      if(w<900)await p.key('Escape')
    }
  }))
