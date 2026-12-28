// The browser view, from the worker's side: whether it is on, for whom, and the server while it runs. The pages it serves are web.mjs and
// web.js, the window it opens in is web-open.mjs.
import { basename, dirname } from 'node:path'
import './layout.js'
import { BOTS_DIR } from './paths.mjs'
import { text } from './words.mjs'
import { READ_REQUESTS, WEB_PORT, cachedIdentity, createWebServer, deviceNotes, lsofPeer, selfListed, parseDevices, readTailscaleIdentity, tailscaleAddress } from './web.mjs'
import { createWebOpener, readServedAddress } from './web-open.mjs'
const { classifyBots, EMPTY } = globalThis.BotLayout

// 0.11.0: the browser view (src/web.mjs), off unless the layout file turns it on (web), and only on a Mac with a Tailscale address.
// While it serves, one cheap host call a minute keeps Orca from reaping the worker, so a bookmarked
// address keeps answering (after an Orca start: from the first bot status event or panel open). deps are swapped in tests (port 0, a fake identity and peer).
export const webDeps = {
  port: WEB_PORT,
  identity: () => readTailscaleIdentity(),
  peer: port => lsofPeer(port),
  address: port => readServedAddress(port),
  orca: null, // tests put their own here; else the worker's command (run)
  here: () => tailscaleAddress(),
  every: (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return () => clearInterval(t) },
  // Looks again whether this Mac has its Tailscale address (a list of the network interfaces: no process, no file).
  watch: (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return () => clearInterval(t) },
  onServer: () => {}
}
export const WEB_KEEP_MS = 60000
// 0.16.0: after a reboot Orca can be up long before Tailscale. While it is turned on, the address is looked for this
// often: the view starts when it comes, stops when it is gone for two looks (a short drop closes nobody), and starts again.
export const WEB_ADDRESS_MS = 15000

// handlers(): the panel's requests by name (a page gets the ones in READ_REQUESTS); changed(): it was turned on or off; live(): what the panel is
// told of the live source; run: Orca's command.
export function createWebSide({orca,layoutFile,run,handlers,changed,live,chatIds,version,shared,describe,usageAllowed=()=>true}){
  let gone=false,web=null,webStarting=null,webKeep=null,webLook=null,webSeq=0,webSays='',webSaid='',webFailed='',webDevices=parseDevices(''),webUsageDetails=false,webUsageGen=0
  const webIdle=()=>{webKeep?.();webKeep=null;webLook?.();webLook=null}
  const stopWeb=async(reason)=>{
    const w=web;web=null
    if(webStarting){try{await webStarting}catch{}}
    const late=web;web=null
    for(const s of [w,late])if(s){try{await s.close(reason)}catch{};console.info('Web: stopped ('+reason+')')}
  }
  const webIdentity=cachedIdentity(()=>webDeps.identity())
  // 0.15.2: "Open web view" in the panel's menu. Not in READ_REQUESTS: a browser page can ask for neither.
  const webOpener=createWebOpener({run:args=>(webDeps.orca||run)(args),address:()=>webDeps.address(WEB_PORT),
    saved:{get:()=>orca.storage?.get?.('webWindows'),set:ids=>orca.storage?.set?.('webWindows',ids)},
    log:err=>console.warn('Open web view failed: '+describe(err)),
    shared,
    blocked:async()=>{
      if(webStarting)await webStarting
      if(!webSays)return 'off'
      if(!webDeps.here())return 'elsewhere'
      if(!web)return 'stopped'
      return selfListed(webDevices,await webIdentity())?'':'device'
    }})
  // What the layout file says now. A file that could not be read lets nobody in: unlike the map, nothing of an earlier one counts.
  // Asked at every request a page makes (one look at the file's time), so a device taken out is refused from then on, and with
  // every event, read, menu and the minute's look, so that open pages end and the view starts or stops by itself.
  function webCheck(){
    const r=layoutFile.read(),w=r.unread?EMPTY.web:r.layout.web,says=w.on?'on '+w.devices:'',details=!!(w.on&&w.usageDetails&&usageAllowed())
    if(gone||(says===webSays&&details===webUsageDetails))return
    const was=webSays,wasDet=webUsageDetails;webSays=says;webUsageDetails=details;webDevices=parseDevices(w.devices)
    if(wasDet!==details)webUsageGen++
    if(was&&says){
      if(was!==says){web?.drop('devices changed');webNotes()}
      else if(wasDet!==details)web?.syncUsageDetails(details)
    }else webApply().catch(()=>{})
    changed()
  }
  function webNotes(){
    const list=webDevices
    const say=id=>{if(webDevices!==list||!webSays)return;const notes=deviceNotes(list,id),all=notes.join();if(all!==webSaid)for(const m of notes)console.warn('Web: '+m);webSaid=all}
    if(webDeps.here())webIdentity().then(say,()=>say(null))
  }
  async function webApply(){
    const n=++webSeq,on=!!webSays,here=on&&!!webDeps.here()
    if(on){
      let away=0
      webLook??=webDeps.watch(()=>{
        webCheck();if(!webSays)return
        const is=!!webDeps.here();away=is?0:away+1
        if(is?!web&&!webStarting:away===2&&(web||webStarting))return webApply().catch(()=>{})
      },WEB_ADDRESS_MS)
      // Also while it waits: a worker Orca reaps meanwhile would not see the address come.
      webKeep??=webDeps.every(async()=>{try{await orca.settings.get('ownerName')}catch{}},WEB_KEEP_MS)
    }else webIdle()
    if(!on||!here){
      if(on&&!web)console.info('Web: not serving yet (this Mac has no Tailscale address yet)')
      if(web||webStarting){
        await stopWeb(on?'no address':'turned off')
        // The file changed while it was closing: what it says now decides.
        if(n!==webSeq&&!gone)return webApply()
      }
      return
    }
    webNotes()
    if(web||webStarting)return
    webStarting=(async()=>{
      const srv=createWebServer({port:webDeps.port,handlers:Object.fromEntries(READ_REQUESTS.map(n=>[n,handlers()[n]])),
        identity:webIdentity,peer:webDeps.peer,devices:()=>{webCheck();return webDevices},allowUsageBot:()=>{webCheck();return !!webUsageDetails},usageDetailsGen:()=>{webCheck();return webUsageGen},info:()=>({version,live:live()}),chatIds,log:m=>console.info(m)})
      try{
        const at=await srv.listen()
        if(gone){await srv.close('stopping');return}
        web=srv;webFailed=''
        webDeps.onServer(srv,at)
        console.info(`Web: serving on 127.0.0.1:${at.port} (read-only; reach it through tailscale serve)`)
        webIdentity().then(id=>{if(!id)console.warn('Web: Tailscale identity unreadable; every request is refused until it is')}).catch(()=>{})
      }catch(err){const m='not serving ('+text(err?.code||err?.message||err).slice(0,80)+')';if(m!==webFailed)console.warn('Web: '+m);webFailed=m;try{await srv.close('failed')}catch{}}
    })().finally(()=>{webStarting=null})
    return webStarting
  }
  return {
    check:webCheck,opener:webOpener,
    broadcast(name,v){try{web?.broadcast(name,v)}catch{}},
    stop(){gone=true;webIdle();return stopWeb('stopping')},
    get on(){return !!webSays},
    get usageDetails(){return !!webUsageDetails},
    get usageDetailsGen(){return webUsageGen},
    get clients(){return web?.clients||0}
  }
}

// Whether a workspace is the home of a bot in the layout's Shared group, for "Open web view": its rank, the one that looks after the
// tools first, else null. A folder elsewhere is never one, whatever it is called. homes(dir): the bots' folders (readBotHomes in worker.mjs).
export function sharedHomeRank(homes,dir=BOTS_DIR,layoutFile){
  return w=>{
    if(typeof w?.path!=='string'||dirname(w.path)!==dir)return null
    const id=homes(dir).bySlug.get(basename(w.path).toLowerCase())?.id // its folder says which bot it is, whatever it is called now
    const [c]=Object.values(classifyBots([{...(id?{id}:{}),name:w.displayName}],layoutFile.read().layout))
    return c?.group==='shared'?(c.role==='ops'?0:c.order):null
  }
}
