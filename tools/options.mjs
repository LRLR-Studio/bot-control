// Build the schema and the choice table from the same catalog as the panel.
import '../src/prefs.js'
import {readFileSync,writeFileSync,realpathSync,lstatSync,constants,openSync,fstatSync,ftruncateSync,closeSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
export function main(meta){
 if(typeof meta.main==='boolean')return meta.main
 if(!process.argv[1])return false
 try{return realpathSync(process.argv[1])===realpathSync(fileURLToPath(meta.url))}catch{return false}
}
const {LIST}=globalThis.BotPrefs
const text={type:'string'}, bool={type:'boolean'}, color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'}
const obj=(properties,additionalProperties=false)=>({type:'object',properties,additionalProperties})
const array=(items,maxItems=200)=>({type:'array',items,maxItems})
const list=array(text)
const picture={anyOf:[text,obj({file:text,style:{enum:['tint','plain','plate']}})]}
const shade={anyOf:[color,obj({line:color,head:color,tint:color})]}
const name={name:text,id:text}
export const schema={
 $schema:'https://json-schema.org/draft/2020-12/schema',
 title:'Bot Control layout',...obj({
  $schema:text,v:{type:'integer'},owner:obj({names:array(text,10),photo:text}),shared:obj({name:text,icon:text}),
  projects:array(obj({...name,short:text,side:{enum:['left','right','top','bottom']},icon:text,logo:picture,
    color:{anyOf:[color,obj({light:shade,dark:shade})]},groups:array(obj(name),40),match:array(text,20)}),4),
  bots:obj({},obj({name:text,project:text,group:text,role:{enum:['manager','member','ops','remote']},order:{type:'number'},label:text,icon:text,was:list,seat:text})),
  web:obj({on:bool,devices:array(text,50),usageDetails:{...bool,title:'Web usage details',description:'Allow the browser view to request minimized per-bot usage details (anonymous labels and numbers only). Off by default.',default:false}}),seats:text,otherComputers:bool,
  usage:obj({askGemini:{enum:['limits','limits and plan','no']},
    askGrok:{enum:['no','plan'],title:'Grok plan',description:'Optional local Grok CLI check ("no" by default, or "plan"). Only when Orca omits Grok’s plan, runs local grok whoami --format json and grok usage --json in a minimal environment under a shared 8-second cap, verifies matching email before and after usage plus period and reset time in memory, and uses only the verified plan name (CLI-only switch or sign-out is detected on manual Refresh, reset rollover or cache expiry).',default:'no'},
    apiCredit:obj({monthlyUsd:{type:'number'},since:text}),
    remainingFile:{anyOf:[bool,{const:'auto'},{type:'string',pattern:'^[~/].*\\.json$'}]},
    notes:obj({},obj({ends:text,note:text})),
    plans:{...obj({},{...text,maxLength:40}),title:'Fallback plan labels',description:'Optional user-specified plan labels by provider ID (up to 40 characters, no personal info). Editable from expanded Usage details in the local panel, verified against the active account through save, clear and undo, and bound when Orca reports account cues (unidentifiable accounts or unavailable storage block invalid saves with a reason while preserving existing values and allowing safe clearing; for providers without account cues, manual labels cannot be separated per account and stay marked as Custom). Shown locally and marked as Custom only when automatic verification is unavailable; never overrides a verified plan, never sends custom text or account keys to the browser view, and never writes to remaining-usage.json.'},
    marks:obj({codex:picture,claude:picture,gemini:picture})})
 })
}
function shape(p){
 if(p.key==='statusFields')return array({enum:['decisions','working','stuck','limit']})
 if(p.key==='notifyEvents')return array({enum:['decision','failure','stopped','finished','limit']})
 if(p.kind==='array')return array(p.key==='listColumns'?{enum:['task','counts','time']}:{type:'string',maxLength:512})
 if(p.kind==='hours')return {...text,pattern:'^$|^(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]$'}
 if(p.kind==='name')return {...text,maxLength:40}
 if(p.kind==='color')return {anyOf:[color,{const:''}]}
 return {enum:p.values}
}
for(const p of LIST){
 const [section,k]=p.path.split('.')
 const parent=schema.properties[section]??=obj({})
 parent.properties[k]={...shape(p),title:p.label,description:p.description,default:p.values[0]}
}
const table=['| Path | Choices | Default | Where | Meaning |','|---|---|---|---|---|', ...LIST.map(p=>{
 const values=p.kind==='array'?'list of strings':p.kind==='color'?'#rrggbb or empty':['name','hours'].includes(p.kind)?'text':p.values.map(v=>JSON.stringify(v)).join(', ')
 return '| `'+p.path+'` | '+values+' | `'+JSON.stringify(p.values[0])+'` | '+p.show+' | '+p.description+' |'
})].join('\n')
const source=new URL('../docs/for-ai.md',import.meta.url)
export function generated(){
 const guide=readFileSync(source,'utf8').replace(/<!-- start choices -->[\s\S]*?<!-- end choices -->/,'<!-- start choices -->\n'+table+'\n<!-- end choices -->')
 if(!guide.includes('<!-- start choices -->\n'+table+'\n<!-- end choices -->'))throw Error('Missing choices section')
 return [[source,guide],[new URL('../layout.schema.json',import.meta.url),JSON.stringify(schema,null,2)+'\n']]
}
if(main(import.meta)){
 const check=process.argv[2]==='--check'
 if(process.argv.length!==(check?3:2))throw Error('Usage: node tools/options.mjs [--check]')
 if(!lstatSync(new URL('../docs',import.meta.url)).isDirectory())throw Error('Expected plain docs directory')
 for(const url of [source,new URL('../layout.schema.json',import.meta.url)]){
  const st=lstatSync(url,{throwIfNoEntry:false})
  if(st&&(!st.isFile()||st.nlink!==1))throw Error('Expected plain, unlinked output file')
 }
 for(const [url,value] of generated()){
  if(check){
   if(readFileSync(url,'utf8')!==value)throw Error('Out of date: '+url)
  }else{
   const fd=openSync(url,constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW|constants.O_NONBLOCK)
   try{
    const st=fstatSync(fd)
    if(!st.isFile()||st.nlink!==1)throw Error('Unsafe output')
    ftruncateSync(fd,0);writeFileSync(fd,value)
   }finally{closeSync(fd)}
  }
 }
 console.log(check?'Guide and schema match':'Updated guide and schema')
}
