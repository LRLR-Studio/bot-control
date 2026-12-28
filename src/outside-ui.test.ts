import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {hasChrome,sleep} from './chrome-helper.ts'
import {withPanel} from './panel-helper.ts'
import {crowd,bots,make,sent} from './choice-fixture.ts'
test('commands show the next decision without answering, open search, and presets preserve privacy',{skip:!hasChrome},()=>withPanel('outside-ui-',e=>assert.deepEqual(e,[]),async p=>{
 const s=crowd();s.items=[make(bots[0],7),make(bots[1],8)]
 await p.boot(s,{width:1400,height:1100,stored:{'prefs:v1':{usage:'limits',prompts:'off'}}})
 await p.evalJs(`window.__testRequest=orca.plugin.request;orca.plugin.request=async(k,...args)=>k==='panelCommand'?{action:window.__cmd}:window.__testRequest(k,...args);0`)
 const command=async a=>{await p.evalJs('window.__cmd='+JSON.stringify(a)+';__live({command:1});0');await sleep(370)}
 await command('next')
 const one=await p.evalJs('ui.target')
 assert.match(one,/^d:/)
 await command('next');assert.notEqual(await p.evalJs('ui.target'),one)
 assert.deepEqual(await p.evalJs(sent),[])
 await command('find');assert.equal(await p.evalJs('document.activeElement.id'),'bot-find')
 await p.press('#settings');await sleep(180)
 await p.evalJs(`document.querySelector('#set-search').scrollIntoView({block:'center'});0`)
 await p.press('#set-search')
 await p.send('Input.insertText',{text:'Bot details'})
 assert.deepEqual(await p.evalJs('[...document.querySelectorAll("#set-rows .set-row:not([hidden]) [aria-checked=true]")].map(x=>x.dataset.pref)'),['botDetails'])
 await p.press('[data-preset=everything]');await sleep(160)
 assert.deepEqual(await p.evalJs('[prefsNow.listLook,prefsNow.workerCards,prefsNow.usage,prefsNow.prompts]'),['detailed','on','limits','off'])
 await p.press('[data-preset=standard]');await sleep(160)
 assert.deepEqual(await p.evalJs('[prefsNow.listLook,prefsNow.usage,prefsNow.prompts]'),['compact','limits','off'])
 assert.deepEqual(await p.evalJs(sent),[])
}))
test('two rapid setting presses use consecutive file revisions and stop after an outside edit',{skip:!hasChrome},()=>withPanel('custom-rapid-',e=>assert.deepEqual(e,[]),async p=>{
 await p.boot(crowd(),{width:1300,height:800})
 const trace=await p.evalJs(`(async()=>{
  const ask=orca.plugin.request,log=[];
  prefsView.revision='r0';
  orca.plugin.request=async(k,p,o)=>{
   if(k!=='setPrefs')return ask(k,p,o);
   log.push(p.revision);
   await new Promise(r=>setTimeout(r,40));
   if(log.length===3)return {ok:false,why:'changed'};
   return {...await ask(k,p,o),revision:'r'+log.length};
  };
  await Promise.all([choosePref({theme:'light'}),choosePref({motion:'calm'})]);
  const applied=[prefsNow.theme,prefsNow.motion];
  await Promise.all([choosePref({clock:'12h'}),choosePref({theme:'dark'})]);
  return [log,applied]
 })()`)
 assert.deepEqual(trace,[['r0','r1','r2'],['light','calm']])
}))
