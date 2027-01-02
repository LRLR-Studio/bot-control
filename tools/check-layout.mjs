import {schema,main} from './options.mjs'
import '../src/layout.js'
import {layoutDir,remainingFileAt} from '../src/paths.mjs'
import {openPlain,TEXT_MAX} from '../src/layout-file.mjs'
import {choices,putChoices} from '../src/layout-prefs.mjs'
import {dirname,basename,join,resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
const {DEFAULTS}=globalThis.BotPrefs
function distance(a,b){
 let d=Array.from({length:b.length+1},(_,i)=>i)
 for(const x of a.slice(0,80)){
  const n=[d[0]+1]
  for(let i=0;i<b.length;i++)n.push(Math.min(n[i]+1,d[i+1]+1,d[i]+Number(x!==b[i])))
  d=n
 }
 return d.at(-1)
}
function inspect(s,v,path,issues,extra,keys=[]){
 const type=Array.isArray(v)?'array':v===null?'null':typeof v
 if(s.anyOf){
  for(const branch of s.anyOf){
   const a=[],fields=new Map()
   inspect(branch,v,path,a,fields,keys)
   if(!a.length){for(const [k,it] of fields)extra.set(k,it);return}
  }
  issues.push(path+' has an unsupported value')
  return
 }
 if(s.type && (s.type==='integer'?!Number.isInteger(v):s.type!==type) || s.enum && !s.enum.includes(v) || 'const' in s && s.const!==v ||
   s.pattern && !new RegExp(s.pattern).test(v) || s.maxItems && v.length>s.maxItems || s.maxLength && [...v].length>s.maxLength){
   issues.push(path+' has an unsupported value');return
 }
 if(s.items) v.forEach((it,i)=>inspect(s.items,it,path+'['+i+']',issues,extra,[...keys,i]))
 if(s.properties)for(const [k,value] of Object.entries(v)){
  const at=path?path+'.'+k:k
  const branch=Object.hasOwn(s.properties,k)?s.properties[k]:s.additionalProperties
  if(branch)inspect(branch,value,at,issues,extra,[...keys,k])
  else {
   const best=Object.keys(s.properties).map(x=>[distance(k,x),x]).sort((a,b)=>a[0]-b[0])[0]
   extra.set(JSON.stringify([...keys,k]),{value,at,hint:best?.[0]<=3?' — did you mean '+best[1]+'?':''})
  }
 }
}
export function checkLayout(raw,home,base){
 const issues=[]
 if (!raw||typeof raw!=='object'||Array.isArray(raw))return {ok:false,issues:['Expected a JSON object'],effective:null}
 const original=new Map(),extra=new Map(),preserved=[]
 if(base!==undefined){
  if(!base||typeof base!=='object'||Array.isArray(base))return {ok:false,issues:['Expected an original JSON object'],effective:null}
  inspect(schema,base,'',[],original)
 }
 inspect(schema,raw,'',issues,extra)
 for(const [k,{value,at,hint}] of extra){
  if(!original.has(k))issues.push(at+' is unknown'+hint)
  else if(!isDeepStrictEqual(value,original.get(k).value))issues.push(at+' changed an unfamiliar value')
  else preserved.push(at)
 }
 for(const [k,{at}] of original)if(!extra.has(k))issues.push(at+' removed an unfamiliar value')
 const {values,errors}=choices(raw)
 const layout=globalThis.BotLayout.read(raw)
 for(const problem of [...globalThis.BotLayout.faults(raw),...errors])if(!issues.some(s=>s.startsWith(problem)))issues.push(String(problem))
 const dest=layout.usage.remainingFile
 if(typeof dest==='string'&&dest!=='auto'){
  const problem=remainingFileAt(dest,home).problem
  if(problem)issues.push('usage.remainingFile '+problem)
 }
 const effective=putChoices({},Object.fromEntries(Object.entries({...DEFAULTS,...values}).map(([k,v])=>[k,v??'off'])))
 effective.otherComputers=layout.otherComputers
 effective.usage.askGemini=layout.usage.askGemini
 effective.usage.askGrok=layout.usage.askGrok
 effective.usage.remainingFile=issues.some(s=>s.startsWith('usage.remainingFile'))?false:dest
 if(Object.keys(layout.usage.plans).length)effective.usage.plans=layout.usage.plans
 effective.web={on:layout.web.on,usageDetails:layout.web.on&&layout.web.usageDetails}
 return {ok:issues.length===0,issues,effective,preserved}
}
if(main(import.meta)){
 const args=process.argv.slice(2),json=args.includes('--json')
 const read=path=>{
  const file=resolve(path)
  return JSON.parse(openPlain(dirname(file),basename(file),TEXT_MAX).toString('utf8').replace(/^\uFEFF/,''))
 }
 let result,file,base
 try{
  for(let i=0;i<args.length;i++){
   const a=args[i]
   if(a==='--json')continue
   if(a==='--base'&&!base&&args[i+1]&&!args[i+1].startsWith('-'))base=args[++i]
   else if(a&&!a.startsWith('-')&&!file)file=a
   else throw Error('arguments')
  }
  result=checkLayout(read(file||join(layoutDir(),'layout.json')),undefined,base?read(base):undefined)
 }catch(e){result={ok:false,issues:[e.message==='arguments'?'Usage: check-layout.mjs [file] [--base original] [--json]':'Cannot read a plain JSON layout up to 256 KB. Check the file, links and JSON syntax.'],effective:null}}
 console.log(json?JSON.stringify(result):[result.ok?'Valid layout':'Check these settings',...result.issues,...(result.preserved||[]).map(k=>'Preserved '+k),'Effective choices',JSON.stringify(result.effective,null,2)].join('\n'))
 if(!result.ok)process.exitCode=1
}
