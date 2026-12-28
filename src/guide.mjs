// Ship two managed copies once per plugin version. Never overwrite somebody's file.
import {readFile,lstat,realpath,mkdir,writeFile,rename,unlink} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {openPlain} from './layout-file.mjs'
export async function installGuide(dir,version) {
 const sources=['../docs/for-ai.md','../layout.schema.json']
 try {
  const parent=dirname(dir)
  const checked=async path=>{const st=await lstat(path);return st.isDirectory()&&!st.isSymbolicLink()&&await realpath(path)===resolve(path)}
  if(!await checked(dirname(parent)))return false
  for(const path of [parent,dir]){
   try{await mkdir(path,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
   if(!await checked(path))return false
  }
  for(const source of sources){
   const name=source.split('/').at(-1), dest=join(dir,name),md=name.endsWith('.md')
   const marker='Bot Control managed guide '+version
   let was
   try{
    const st=await lstat(dest)
    if(!st.isFile()||st.nlink!==1)return false
    was=openPlain(dir,name,512*1024).toString('utf8')
    const old=md?was.split('\n')[0].match(/^<!-- (Bot Control managed guide [\w.-]+) -->$/)?.[1]:JSON.parse(was).$comment
    if(!old?.startsWith('Bot Control managed guide '))return false
    if(old===marker)continue
   }catch(e){if(e.code!=='ENOENT')throw e}
   const input=await readFile(new URL(source,import.meta.url),'utf8')
   const text=md?'<!-- '+marker+' -->\n'+input:JSON.stringify({$comment:marker,...JSON.parse(input)},null,2)+'\n'
   if(!await checked(dir))return false
   if(was===undefined)await writeFile(dest,text,{mode:0o600,flag:'wx'})
   else{
    const tmp=dest+'.'+randomBytes(8).toString('hex')+'.tmp'
    await writeFile(tmp,text,{mode:0o600,flag:'wx'})
    try{
     if(!await checked(dir)||openPlain(dir,name,512*1024).toString('utf8')!==was)return false
     await rename(tmp,dest)
    }finally{await unlink(tmp).catch(()=>{})}
   }
  }
  return true
 }catch{return false}
}
