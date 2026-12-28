import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import './state.js'
import './layout.js'
import { choices, putChoices } from './layout-prefs.mjs'
import { STATIC, createWebView } from './web.mjs'
import './outside.mjs'

const state = (globalThis as any).BotState, L = state.i18n, P = (globalThis as any).BotPrefs
const dir = new URL('.', import.meta.url)
const tags = 'en ko ja zh-CN zh-TW es fr de pt ru tr'.split(' ')
const read = (name:string) => readFileSync(new URL(name,dir),'utf8')
const catalog = (tag:string) => {
  const file = read('lang-'+tag+'.js')
  assert.ok(file.startsWith("globalThis.BotState.i18n.load('"+tag+"', {"))
  const dict = JSON.parse(file.slice(file.indexOf('{'),file.lastIndexOf('}')+1))
  assert.equal(Object.keys(dict).length, file.match(/^  "[^"]+":/gm)?.length,'duplicate keys in '+tag)
  return dict
}
const slots = (v:string) => (v.match(/\{\w+\}/g)||[]).sort()
test('each bundled catalog covers all English keys and keeps placeholders including repeated values',()=>{
 const en=catalog('en'), page=read('panel.html')
 assert.deepEqual(P.LIST.find((p:any)=>p.key==='language').values,['auto',...tags])
 for(const tag of tags){
  const data=catalog(tag),msg=L.create()
  msg.choose(tag,'en')
  assert.equal(msg.lang,tag)
  assert.deepEqual(Object.keys(data).sort(),Object.keys(en).sort(),tag)
  assert.ok(STATIC.test('/lang-'+tag+'.js'))
  assert.ok(page.includes('src="./lang-'+tag+'.js"'))
  for(const [k,value] of Object.entries<any>(data)){
   const ref=en[k]
   assert.equal(typeof value,typeof ref,tag+' '+k)
   for(const text of typeof value==='string'?[value]:Object.values<string>(value)){
    assert.ok(text.trim() && text!=='_',tag+' '+k)
    assert.deepEqual(slots(text),slots(typeof ref==='string'?ref:ref.other),tag+' '+k)
   }
  }
 }
 assert.equal(STATIC.test('/lang-it.js'),false)
 for(const file of readdirSync(dir).filter((f:string)=>/\.(?:js|mjs)$/.test(f)&&!f.startsWith('lang-'))){
  for(const m of read(file).matchAll(/\b(?:I18|L|language)\.t\(['"]([\w.]+)['"]\s*[,)]/g))
    assert.ok(Object.hasOwn(en,m[1]),file+' '+m[1])
 }
})
test('locale and manual selection are distinct and unknown values fail to English',()=>{
 assert.equal(P.DEFAULTS.language,'auto')
 const msg=L.create()
 for(const [host,expected] of Object.entries({'ko-KR':'ko','zh-Hant':'zh-TW','zh-HK':'zh-TW','zh-MO':'zh-TW','zh':'zh-CN','zh-Hans-TW':'zh-CN','pt-BR':'pt','fr-CA':'fr','ja-JP':'ja','it':'en','???':'en','':'en'})){
  msg.choose('auto',host);assert.equal(msg.lang,expected,host)
  msg.choose('de',host);assert.equal(msg.lang,'de')
 }
 const raw={read:{usage:'off',prompts:'off'},web:{on:false}}
 for(const language of ['auto',...tags]){
  const next=putChoices(raw,{language})
  assert.deepEqual(next,{...raw,look:{language}})
  assert.equal(choices(next).values.language,language)
  assert.equal(P.check({v:1,language}).language,language)
 }
 assert.equal(choices({look:{language:'it'}}).values.language,'en')
 assert.equal(P.check({v:1,language:'it'}).language,'en')
 assert.equal(putChoices(raw,{language:'it'}),null)
 msg.choose('ru');assert.deepEqual([1,2,5,11,21].map(n=>msg.count('bot',n)),['1 бот','2 бота','5 ботов','11 ботов','21 бот'])
})
test('answers, questions and names remain literal even when they resemble templates',()=>{
 const name='Work {n} $&', arg={question:'Why {a}?',option:'Cancel $& {b} <x>',number:1234}
 const actual=()=>['answerSubject','answerBody'].map(k=>state.ownerText(k,name,arg))
 const before=actual()
 assert.ok(before[1].includes('Question: '+arg.question+'\nChosen: '+arg.option))
 try{
  for(const tag of tags){
   L.choose(tag)
   assert.equal(state.ownerText('name',name),name)
   assert.deepEqual(actual(),before)
   assert.ok(L.t('owner.asked',{a:name,b:arg.option}).includes(name))
   assert.ok(L.t('owner.asked',{a:name,b:arg.option}).includes(arg.option))
  }
 }finally{L.choose('en')}
})

test('localize built-in group labels but leave explicitly named groups alone',()=>{
 const layout=(globalThis as any).BotLayout
 const name=(raw:object)=>layout.table(layout.cleanView(layout.view(layout.read(raw))))[0].title
 try{
  L.choose('ko')
  assert.equal(name({}),'공용')
  assert.equal(name({shared:{name:'Shared'}}),'Shared')
  assert.equal(name({shared:{name:'Working {n}'}}),'Working {n}')
 }finally{L.choose('en')}
})

import { generated } from '../tools/options.mjs'
import { checkLayout } from '../tools/check-layout.mjs'

test('the English AI guide, schema, checker and preferences agree on language',()=>{
 for(const [url,value] of generated())assert.equal(readFileSync(url,'utf8'),value)
 for(const language of ['auto',...tags,'it']){
  const result=checkLayout({look:{language}})
  assert.equal(result.ok,language!=='it',language)
  assert.equal(result.effective.look.language,language==='it'?'en':language)
  assert.equal(result.effective.web.on,false)
 }
})
test('structured warnings to a browser cannot forward extra fields or file names',()=>{
 const bridge=createWebView()
 const input={warnings:[
  {key:'waiting',bot:'テスト {a}',id:77,extra:'private'},
  {key:'odd',fields:'private'}, {key:'write',file:'private',code:'private'}, {key:'private'}
 ]}
 for(const out of [bridge.reply('snapshot',input),bridge.reply('saved',input),bridge.post('live',input)]){
  assert.deepEqual(out.warnings,[{key:'waiting',bot:'テスト {a}',id:77},{key:'layout'},{key:'write',file:'remaining-usage.json',code:'—'}])
 }
 assert.equal(input.warnings[0].extra,'private')
})
