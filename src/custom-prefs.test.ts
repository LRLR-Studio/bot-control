import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPrefs} from './prefs.mjs'
import {layoutPreferences,choices,putChoices} from './layout-prefs.mjs'
import {createLayoutFile} from './layout-file.mjs'
import {createLayoutWriter} from './layout-write.mjs'
const {LIST,DEFAULTS}=globalThis.BotPrefs

function fake(t:any,old:any={v:1,theme:'dark',prompts:'off',usage:'limits'}){
 const dir=mkdtempSync(join(tmpdir(),'bc-options-')), path=join(dir,'layout.json')
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const db=new Map([['prefs:v1',old]])
 const storage={get:async k=>db.get(k)??null,set:async(k,v)=>db.set(k,v),keys:async()=>[...db.keys()]}
 const newWorker=()=>{
  const file=createLayoutFile({dir,storage}),writer=createLayoutWriter({dir,file,storage,about:()=>null})
  return createPrefs({storage,layout:layoutPreferences({file,writer:()=>writer})})
 }
 return {dir,path,newWorker,storage,db,save:v=>writeFileSync(path,JSON.stringify(v)),get:()=>JSON.parse(readFileSync(path,'utf8'))}
}

test('every entry round trips through the layout without changing private or unknown fields',()=>{
 assert.equal(new Set(LIST.map(p=>p.path)).size, LIST.length)
 const seed={web:{on:false},usage:{remainingFile:false},unknown:{any:1}}
 for(const p of LIST)for(const value of [...p.values,...(p.kind==='array'?[p.key==='statusFields'?['working']:p.key==='notifyEvents'?['failure']:['time']]:p.kind==='color'?['#a012f9']:[])]){
  const out=putChoices(seed,{[p.key]:value})
  assert.deepEqual(choices(out).values[p.key],value,p.path)
  assert.equal(out.web.on,false);assert.equal(out.usage.remainingFile,false);assert.equal(out.unknown.any,1)
 }
 assert.equal(putChoices(seed,{accent:'url(test)'}),null)
 assert.equal(putChoices({read:[]},{prompts:'on'}),null)
})
test('manual edits take precedence during migration, simultaneous edits conflict, invalid fields fail separately', async t=>{
 const f=fake(t)
 f.save({look:{theme:'light'},usage:{remainingFile:false},other:123})
 const prefs=f.newWorker()
 await prefs.ready()
 assert.equal(prefs.view().prefs.theme,'light');assert.deepEqual(f.get().read,{usage:'limits',prompts:'off'})
 const rev=prefs.view().revision
 f.save({...f.get(),map:{layout:'orbit'},unknown:'keep'})
 assert.deepEqual(await prefs.set({theme:'dark',revision:rev}),{ok:false,why:'changed'})
 assert.equal(prefs.view().prefs.layout,'orbit')
 assert.equal((await prefs.set({theme:'dark',revision:prefs.view().revision})).ok,true)
 assert.equal(f.get().look.theme,'dark');assert.equal(f.get().unknown,'keep');assert.equal(f.get().usage.remainingFile,false)
 f.save({...f.get(),look:{theme:'pink',clock:'12h'},read:{usage:'invalid',prompts:'off'}})
 await prefs.ready()
 assert.deepEqual(prefs.reads(),{usage:'off',prompts:false})
 assert.equal(prefs.view().prefs.clock,'12h');assert.equal(prefs.view().prefs.theme,DEFAULTS.theme)
 assert.match(prefs.view().problem.fields,/look.theme/)
 writeFileSync(f.path,'{')
 await prefs.ready();assert.equal(prefs.view().prefs.clock,'12h')
 assert.equal((await prefs.set({motion:'off'})).ok,false);assert.equal(readFileSync(f.path,'utf8'),'{')
 f.save({look:{theme:'dark'},read:{usage:'off',prompts:'off'}})
 await prefs.ready();assert.equal(prefs.view().prefs.theme,'dark')
 const again=f.newWorker();await again.ready();assert.deepEqual(again.reads(),{usage:'off',prompts:false})
})
test('links are never written and previously saved reading restrictions survive',async t=>{
 const f=fake(t,{usage:'off',prompts:'off',v:1})
 const target=join(f.dir,'other.json');writeFileSync(target,'{}');symlinkSync(target,f.path)
 const prefs=f.newWorker();await prefs.ready()
 assert.equal((await prefs.set({theme:'light'})).ok,false)
 assert.equal(readFileSync(target,'utf8'),'{}')
 assert.deepEqual(prefs.reads(),{usage:'off',prompts:false})
 unlinkSync(f.path)
})

test('a broken file on first start pauses reads, then recovers original consent after repair',async t=>{
 const f=fake(t)
 writeFileSync(f.path,'{')
 const p=f.newWorker()
 await p.ready()
 assert.deepEqual(p.reads(),{usage:'off',prompts:false})
 assert.equal(p.view().prefs.statusBar,'off')
 f.save({look:{theme:'light'}})
 await p.ready()
 assert.deepEqual(p.reads(),{usage:'limits',prompts:false})
 assert.equal(p.view().prefs.statusBar,'on')
 assert.equal(p.view().prefs.theme,'light')
 assert.deepEqual(f.get().read,{usage:'limits',prompts:'off'})
})

test('only the initial migration imports legacy choices, offline deletion restores presentation without granting reading',async t=>{
 const f=fake(t)
 const initial=f.newWorker()
 await initial.ready()
 assert.deepEqual(f.get().read,{usage:'limits',prompts:'off'})
 assert.equal(f.get().look.theme,'dark')
 const old={...f.get(),other:'leave alone'}
 f.save({...old,look:{theme:'light',fontSize:'large',botView:'list'},list:{hideIdle:'on'},map:{quietMinutes:60},usage:{view:'timeline'},outside:{enabled:'off'},notifications:{enabled:'on'}})
 await initial.ready()
 assert.equal(initial.view().prefs.fontSize,'large')
 f.save({other:'leave alone'})
 const after=f.newWorker()
 await after.ready()
 assert.deepEqual(f.get(),{other:'leave alone'})
 assert.deepEqual(after.view().prefs,{...DEFAULTS,usage:'limits',prompts:'off'})
 assert.deepEqual(after.reads(),{usage:'limits',prompts:false})
 unlinkSync(f.path)
 const absent=f.newWorker()
 await absent.ready()
 assert.deepEqual(absent.view().prefs,after.view().prefs)
 assert.throws(()=>f.get(),{code:'ENOENT'})
})

test('restrictive overrides survive read failures even when the old file permits reading',async t=>{
 const prior={v:1,migrated:true,theme:'dark',usage:'full',prompts:'on'}
 const f=fake(t,prior)
 f.save({look:{theme:'dark'},read:{usage:'full',prompts:'on'},outside:{enabled:'off'}})
 const get=f.storage.get
 f.storage.get=async()=>{throw Error('not ready')}
 const w=f.newWorker()
 assert.deepEqual(await w.set({usage:'off',prompts:'off'}),{ok:true,saved:false})
 assert.deepEqual(w.reads(),{usage:'off',prompts:false})
 assert.deepEqual(f.db.get('prefs:v1'),prior)
 f.storage.get=get;await w.ready()
 assert.equal(w.view().prefs.theme,'dark')
 assert.equal(w.view().prefs.statusBar,'off')
 assert.deepEqual(f.get().read,{usage:'off',prompts:'off'})
 const reopened=f.newWorker();await reopened.ready()
 assert.deepEqual(reopened.reads(),{usage:'off',prompts:false})
})

test('a broken file during shutdown cannot erase the previous migration marker',async t=>{
 const f=fake(t,{v:1,migrated:true,theme:'dark',usage:'off',prompts:'off',statusBar:'off'})
 writeFileSync(f.path,'{')
 const w=f.newWorker();await w.ready()
 assert.equal(w.view().prefs.statusBar,'off')
 assert.deepEqual(w.reads(),{usage:'off',prompts:false})
 await w.set({prompts:'off'})
 assert.equal(f.db.get('prefs:v1').migrated,true)
 f.save({})
 const after=f.newWorker();await after.ready()
 assert.equal(after.view().prefs.theme,DEFAULTS.theme)
 assert.deepEqual(f.get(),{})
 assert.deepEqual(after.reads(),{usage:'off',prompts:false})
})

test('language selection and external file changes survive restarts with reads disabled',async t=>{
 const f=fake(t)
 const read={usage:'off',prompts:'off'}, web={on:false}
 f.save({look:{language:'zh-TW'},read,web})
 const first=f.newWorker()
 await first.ready()
 assert.equal(first.view().prefs.language,'zh-TW')
 assert.equal((await first.set({language:'ko',revision:first.view().revision})).ok,true)
 assert.equal(f.get().look.language,'ko')
 const after=f.newWorker()
 await after.ready()
 assert.equal(after.view().prefs.language,'ko')
 for(const [value,want] of [['auto','auto'],['ja','ja'],['it','en'],['','auto']]){
  const raw=f.get()
  if(value)raw.look.language=value
  else delete raw.look.language
  f.save(raw)
  await after.ready()
  assert.equal(after.view().prefs.language,want)
  assert.deepEqual(after.reads(),{usage:'off',prompts:false})
  assert.deepEqual(f.get().read,read)
  assert.deepEqual(f.get().web,web)
 }
})

test('usageDisplay (usage.display) defaults to left, validates boundaries, persists and resets cleanly',async t=>{
 const {check,valid}=globalThis.BotPrefs
 assert.equal(DEFAULTS.usageDisplay,'left')
 assert.equal(valid('usageDisplay','left'),true)
 assert.equal(valid('usageDisplay','used'),true)
 assert.equal(valid('usageDisplay','percent'),false)
 assert.equal(check(null).usageDisplay,'left')
 assert.equal(check({v:1,usageDisplay:'used'}).usageDisplay,'used')
 assert.equal(check({v:1,usageDisplay:'bogus'}).usageDisplay,'left')
 assert.equal(putChoices({usage:{remainingFile:false}},{usageDisplay:'bogus'}),null)
 assert.deepEqual(choices({usage:{display:'bogus'}}),{values:{usageDisplay:'left'},errors:['usage.display']})
 const f=fake(t)
 f.save({usage:{remainingFile:false},read:{usage:'limits',prompts:'off'}})
 const w=f.newWorker()
 await w.ready()
 assert.equal(w.view().prefs.usageDisplay,'left')
 assert.equal((await w.set({usageDisplay:'used',revision:w.view().revision})).ok,true)
 assert.equal(f.get().usage.display,'used')
 assert.equal(f.get().usage.remainingFile,false)
 const reloaded=f.newWorker()
 await reloaded.ready()
 assert.equal(reloaded.view().prefs.usageDisplay,'used')
 assert.equal((await reloaded.set({reset:true,revision:reloaded.view().revision})).ok,true)
 assert.equal(reloaded.view().prefs.usageDisplay,'left')
 assert.equal(f.get().usage.display,'left')
})
