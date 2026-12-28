import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,cpSync,readFileSync,writeFileSync,symlinkSync,unlinkSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {checkLayout} from '../tools/check-layout.mjs'

test('linked installation runs both programs, refuses linked inputs and outputs',t=>{
 const dir=mkdtempSync(join(tmpdir(),'layout-cli-')),plugin=join(dir,'plugin'),link=join(dir,'설정 도구')
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 for(const file of ['src/prefs.js','src/layout.js','src/layout-prefs.mjs','src/layout-file.mjs','src/paths.mjs','tools/check-layout.mjs','tools/options.mjs','docs/for-ai.md','layout.schema.json'])
  cpSync(new URL('../'+file,import.meta.url),join(plugin,file))
 symlinkSync(plugin,link,'dir')
 const run=(code:number,tool:string,...args:string[])=>{
  const r=spawnSync(process.execPath,[join(link,'tools',tool+'.mjs'),...args],{encoding:'utf8'})
  assert.equal(r.status,code,r.stderr+r.stdout)
  assert.ok((code&&tool==='options'?r.stderr:r.stdout).trim())
  return r.stdout
 }
 const file=join(dir,'layout.json'),base=join(dir,'backup.json'),future={futureThing:{n:1}}
 writeFileSync(file,'{}');assert.match(run(0,'check-layout',file),/Valid layout/)
 const check=(code:number,...args:string[])=>JSON.parse(run(code,'check-layout',file,'--json',...args))
 assert.equal(check(0).ok,true)
 writeFileSync(file,'{"look":{"fontSize":"huge"}}')
 assert.match(run(1,'check-layout',file),/fontSize/);assert.equal(check(1).ok,false)
 writeFileSync(base,JSON.stringify(future));writeFileSync(file,JSON.stringify({...future,look:{theme:'light'}}))
 assert.equal(check(1).ok,false);assert.deepEqual(check(0,'--base',base).preserved,['futureThing'])
 assert.equal(check(1,'--base').ok,false)
 // An existing opaque sibling cannot hide mistyped or invalid web choices.
 const raw={web:{on:true,devices:['local'],futureFlag:{value:1}}}
 writeFileSync(base,JSON.stringify(raw))
 for(const [change,code,enabled] of [[{},0,false],[{usageDetails:true},0,true],[{usageDetails:'yes'},1,false],[{usageDetail:true},1,false],[{on:false,usageDetails:true},0,false]] as const){
  writeFileSync(file,JSON.stringify({web:{...raw.web,...change}}))
  const r=check(code,'--base',base)
  assert.deepEqual(r.preserved,['web.futureFlag'])
  assert.equal(r.effective.web.usageDetails,enabled)
  assert.equal(r.ok,code===0)
 }
 writeFileSync(base,JSON.stringify(future))
 unlinkSync(file);symlinkSync(base,file);assert.equal(check(1).ok,false)
 const schema=join(plugin,'layout.schema.json')
 writeFileSync(schema,'{}');run(1,'options','--check');run(0,'options');run(0,'options','--check')
 unlinkSync(schema);symlinkSync(base,schema);run(1,'options')
 assert.deepEqual(JSON.parse(readFileSync(base,'utf8')),future)
})
test('base permits only identical unfamiliar fields and never exempts invalid known values',()=>{
 const base={look:{future:1},'look.future':2,bots:{a:{note:[1]}},projects:[{name:'A',logo:{file:'photo',extra:2}}]}
 const check=(next:any)=>checkLayout(next,undefined,base).ok
 assert.ok(check({...base,look:{...base.look,theme:'dark'}}))
 for(const changed of [{look:{future:2}},{look:{}},{'look.future':1},{bots:{a:{note:[2]}}},{read:{prompts:42}},{look:{future:1,thme:'dark'}},{projects:[{name:'A',logo:{file:'photo'}}]}])assert.equal(check({...base,...changed}),false)
})
