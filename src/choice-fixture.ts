import { sleep } from "./chrome-helper.ts"
import { team, item } from './panel-helper.ts'

export function crowd() {
  const s:any=team(Date.now())
  for(let i=0;i<21;i++){
    const id='extra-'+i
    s.bots.push(id)
    s.meta[id]={...s.meta['id-meadow-ott'],id,name:id,display:id,seat:id,order:20+i}
    s.home[id]='tok-'+id
    s.chats[id]=[[s.home[id],'Home',true,s.at]]
  }
  s.answer='send'
  return s
}
export const bots=['id-harbor-gift','id-harbor-boat','id-harbor-cargo','id-harbor-crew']
export const make=(b:string,n:number,count=3)=>item(b,n,'needs_you','Decision '+n,{at:Date.now()-3600000*(20-n),options:[{prompt:'Pick?',options:Array.from({length:count},(_,i)=>'Choice '+(i+1))}]},'Pick?')
export const sent="__reqs.filter(r=>r[0]==='answer').map(([,a])=>[a.bot,a.number,a.label])"
export const click=async(p:any,x:number,y:number)=>{
  for(const type of ['mousePressed','mouseReleased'])await p.mouse(type,x,y,{button:'left',buttons:type==='mousePressed'?1:0,clickCount:1})
  await sleep(100)
}
