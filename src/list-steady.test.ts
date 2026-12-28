import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome } from './chrome-helper.ts'
import { withPanel, worker, item } from './panel-helper.ts'
import { madeLayout, madeBots, madeSnap } from './made-up.ts'
import './layout.js'
const L=(globalThis as any).BotLayout
export function sample(n:number,projects:number){
  const b=madeBots(n), l=L.read(madeLayout(n,projects,true))
  return madeSnap(b,L.classifyBots(b,l),L.view(l))
}
const places=`[...document.querySelectorAll('.bl-project .bl-entry')].map(e=>{const r=e.getBoundingClientRect();return [e.dataset.row,r.x,r.y,r.width,r.height]})`
for (const look of ['compact','detailed','first']) test(look+' list: intact names and fixed rows across widths and news',{skip:!hasChrome,timeout:90000},()=>
  withPanel('list-steady-',errors=>assert.deepEqual(errors,[]),async p=>{
    await p.boot(sample(3,1),{width:360,all:true,stored:{'prefs:v1':{listLook:look,botView:'list',prompts:'on'}}})
    for(const width of [220,300,360,400,639,640,760,1200,1570,2128,2560]){
      await p.size(width)
      for(const i of [0,1,2,3,4])for(const n of [0,3,10,33,45]){
        const s=sample(n,i)
        const result=await p.evalJs(`(()=>{apply(${JSON.stringify(s)});if(PROJECT_LIST.includes('all'))projectTo('all');const names=[...document.querySelectorAll('.bl-project .bl-name')];return [names.length,document.documentElement.scrollWidth-innerWidth,names.filter(e=>e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth).map(e=>e.textContent),document.querySelector('#settings').getBoundingClientRect().right>innerWidth]})()`)
        assert.deepEqual(result,[n,0,[],false],width+' / '+n+': '+JSON.stringify(result))
      }
      const first=await p.evalJs(places)
      const id=first[0][0]
      // A badge on the very last line must not stretch a CSS column.
      const ends=await p.evalJs("[...document.querySelectorAll('.bl-project')].map(e=>e.querySelectorAll('.bl-entry')).map(rows=>rows[rows.length-1].dataset.row)")
      const decisions=[...new Set([id,...ends])].map((bot,i)=>item(bot,20+i,'needs_you','New',{},'Ready?'))
      for(const patch of [{workers:[worker(id,1)]},{workers:Array.from({length:14},(_,i)=>worker(id,i+1))},{items:decisions},{workers:[],items:[]}]){
        await p.evalJs(`apply({...data,...${JSON.stringify(patch)}});0`)
        assert.deepEqual(await p.evalJs(places),first,'news at '+width)
      }
    }
  }))
