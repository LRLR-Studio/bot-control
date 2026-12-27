// Workers as Orca names their states, which one took over from which, and who works beside whom on an item.
// Pure. Reads from: nothing. Provides to worker.mjs. How a worker ended is decided in state.js (resolveWorker).

// Worker states as the panel names them. A live dispatch is In progress; anything Orca cannot
// vouch for is Unconfirmed. DB states (files mode) map the same way.
export const RESULT = {succeeded:'Completed',stopped:'Stopped',failed:'Failed',abandoned:'Abandoned'}
export const DB_STATE = {starting:'In progress',ready:'In progress',succeeded:'Completed',failed:'Failed',stopped:'Stopped',
  abandoned:'Abandoned',start_unknown:'Unconfirmed',stop_unknown:'Unconfirmed'}
export const TERMINAL = new Set(['Completed','Failed','Stopped','Abandoned','Unconfirmed','Handed on','Resolved'])
export const CHECK = new Set(['Failed','Abandoned','Unconfirmed'])
// How an item's link names the end of its worker.
export const LINK_STATE = {completed:'Completed',succeeded:'Completed',failed:'Failed',stopped:'Stopped',abandoned:'Abandoned'}
// The chain edges a worker-list row and a worker-show result give.
export function chainEdges(next, w, shown) {
  const prior = w?.resource?.priorOwnerDispatchIds
  if (Array.isArray(prior) && prior.length) {
    const ids = [...prior.filter(x => typeof x === 'string'), w.dispatchId]
    for (let i = 0; i + 1 < ids.length; i++) if (ids[i] !== ids[i + 1]) next.set(ids[i], ids[i + 1])
  }
  if (shown?.handedOnTo && typeof shown.handedOnTo === 'string' && shown.handedOnTo !== w?.dispatchId) next.set(w.dispatchId, shown.handedOnTo)
  if (shown?.followUpOf && typeof shown.followUpOf === 'string' && shown.followUpOf !== w?.dispatchId) next.set(shown.followUpOf, w.dispatchId)
  return next
}
// The workers of each item, item key -> [{id, status, start, end}]: what the items' links say, and over that the workers' own rows
// ([item key, {id, status, start, end}]), which are newer. For resolveWorker (state.js): a later one that did it settles a failed one.
export function siblingsOf(linksByItem, workers) {
  const out = new Map()
  const put = (key, s) => {
    if (!key) return
    let list = out.get(key); if (!list) out.set(key, list = [])
    const at = s.id ? list.findIndex(x => x.id === s.id) : -1
    if (at >= 0) list[at] = s; else list.push(s)
  }
  for (const [key, links] of linksByItem) for (const l of links) {
    const status = LINK_STATE[l.state] || (l.state === 'working' ? 'In progress' : '')
    if (status) put(key, { id: l.id, status, start: l.startedAt || 0, end: l.settledAt || 0 })
  }
  for (const [key, s] of workers) put(key, s)
  return out
}
