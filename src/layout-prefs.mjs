// All edits share the layout writer's queue, revision check, backup and undo stack.
// Never put the raw layout in panel preferences (it also contains web access rules).
import './prefs.js'
const {LIST, DEFAULTS, valid} = globalThis.BotPrefs
const object = v => v && typeof v === 'object' && !Array.isArray(v)
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
export function choices(raw) {
  const values = {}, errors = []
  for (const p of LIST) {
    const [section,field] = p.path.split('.')
    if (!Object.hasOwn(raw,section)) continue
    const node = raw[section]
    if (object(node) && !Object.hasOwn(node,field)) continue
    if (!object(node) || !valid(p.key,node[field])) {
      if (!errors.includes(section)) errors.push(object(node) ? p.path : section)
      values[p.key] = p.group === 'read' ? null : p.key==='statusBar' ? 'off' : p.key==='language' ? 'en' : p.values[0]
    } else values[p.key] = node[field]
  }
  return {values,errors}
}
export function putChoices(raw, patch) {
  const next = {...raw}
  for (const p of LIST) if (Object.hasOwn(patch,p.key)) {
    const [section,field] = p.path.split('.')
    if (!valid(p.key,patch[p.key]) || Object.hasOwn(next,section) && !object(next[section])) return null
    next[section] = {...next[section], [field]:patch[p.key]}
  }
  return next
}
export function layoutPreferences({file, writer}) {
  let paused, last, rev, migrated = false, known = false, pending = {}, note = '', touched = new Set()
  const warn = (key,values={}) => { note=key?{key,...values}:'' }
  const view = () => ({revision:rev, problem:note})
  const saved = () => !Object.keys(pending).length
  async function sync(now) {
    const here = file.read()
    if (here === last && known && !Object.keys(pending).length) return false
    last = here
    const state = writer().look()
    if (!['ready','none','locked'].includes(state.state)) {
      if (!known && !migrated && here.unread) {
        paused ??= {usage:now.usage,prompts:now.prompts,statusBar:now.statusBar,notifications:now.notifications}
        now.usage=null; now.prompts=null; now.statusBar='off'; now.notifications='off'
      }
      warn('layoutSaved')
      return false
    }
    const {values, errors} = choices(state.raw)
    rev = state.rev
    warn(errors.length?'fields':'',{fields:errors.join(', ')})
    const before = JSON.stringify(now)
    if (paused) { Object.assign(now,paused,pending); paused=null }
    if (!known) {
      // The migration flag travels with the old values, so an unavailable store
      // never looks like a completed migration. Keep unknown reading choices shut.
      // After the one-time import, storage is a fallback only for an
      // unreadable layout. Omitted keys include edits made while stopped.
      if(migrated)touched=new Set(LIST.map(p=>p.key))
      known=true
      const delta={}
      for (const p of LIST) if (!(p.key in values) && now[p.key] != null && !same(now[p.key],DEFAULTS[p.key])) delta[p.key]=now[p.key]
      if (Object.keys(delta).length && !migrated) {
        const result = await writer().preferences(rev,delta,true)
        if (result.ok) { file.lookAgain(); last=file.read(); rev=writer().look().rev; Object.assign(values,delta) }
        else { known=false; warn('paused') }
      }
    }
    for (const key of touched) if (!(key in values) && !Object.hasOwn(pending,key)) {
      // Removing a presentation override restores its default. Missing consent
      // must never turn reading back on.
      if (!LIST.some(p=>p.key===key && p.group==='read')) now[key]=DEFAULTS[key]
    }
    touched = new Set(Object.keys(values))
    Object.assign(now,values,pending)
    if (Object.keys(pending).length) {
      const result=await writer().preferences(rev,pending)
      if (result.ok) { file.lookAgain(); rev=writer().look().rev; pending={}; last=null }
      else warn('restriction')
    }
    return before !== JSON.stringify(now)
  }
  async function write(patch, expected) {
    if (!Object.keys(patch).length) return {ok:true}
    if (expected !== undefined && expected !== rev) return {ok:false,why:'changed'}
    const r=await writer().preferences(rev,patch)
    last=null
    if (r.ok) {
      file.lookAgain()
      rev=writer().look().rev
      for (const key of Object.keys(patch)) delete pending[key]
    } else if (r.why!=='changed' && Object.keys(patch).every(k=>['usage','prompts'].includes(k) && patch[k]==='off')) {
      if (paused) Object.assign(paused,patch)
      Object.assign(pending,patch)
      return {ok:true,saved:false}
    }
    return r
  }
  function migration(flag,over={}){
    migrated=flag===true
    // Revocations made while storage was unavailable take precedence over
    // the old file. Recovery must not silently re-enable an explicit Off.
    for(const k of ['usage','prompts'])if(over[k]==='off')pending[k]='off'
  }
  return {sync,write,view,saved,migrated:migration,completed:()=>known,imported:()=>known||migrated}
}
