// The maps' plans (map-open.js: which bot stands where), kept by the worker so that a bot has the same place in every
// window, in the browser view and after a restart. One storage key holds them all: { signature: plan }.
// Read by worker.mjs, web.mjs and, for a browser's own plans, web.js.
export const PLANS_KEY = 'mapPlans:v1'
const MOST = 60, LONGEST = 60000, SIG = 600, ROOM = 200000 // all of them together, in characters: Orca keeps no larger value than 256 KiB
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o)
const num = v => typeof v === 'number' && Number.isFinite(v)

const nums = (a, from, to = from) => Array.isArray(a) && a.length >= from && a.length <= to && a.every(num), isWall = w => nums(w, 3)
const isArea = a => isObj(a) && nums(a.t, 2) && num(a.w) && Array.isArray(a.p) && a.p.every(isWall)
// A plan as the map takes it, or null: one that is not whole would stop the map at every draw. Only its own fields, so nothing else is kept or handed to a browser.
export function cleanPlan(p, deep = 2) {
  if (!isObj(p) || typeof p.sig !== 'string' || p.sig.length > SIG || ![p.v, p.w, p.h, p.size, p.far].every(num) || !nums(p.me, 2) || !(p.w > 0 && p.h > 0 && p.far > 0)) return null
  if (!isObj(p.seats) || !isObj(p.circles) || !isObj(p.areas) || typeof p.shape !== 'string') return null
  if (!Object.values(p.seats).every(s => Array.isArray(s) && s.length <= 10 && s.slice(0, 4).every(num)) || !Object.values(p.circles).every(c => nums(c, 4, 6)) || !Object.values(p.areas).every(isArea)) return null
  const { v, sig, shape, w, h, size, me, seats, circles, areas, far, flat, solved } = p, out = { v, sig, shape, w, h, size, me, seats, circles, areas, far, ...(flat ? { flat } : {}), ...(num(solved) ? { solved } : {}) }
  if (JSON.stringify(out).length > LONGEST) return null
  const before = deep && cleanPlan(p.before, deep - 1); if (before && before.sig === sig) out.before = before // the plan this one took the place of, and the one before that (map-open.js)
  return out
}
export const cleanPlans = all => Object.fromEntries(Object.entries(isObj(all) ? all : {}).map(([k, p]) => [k, cleanPlan(p)]).filter(([k, p]) => p && p.sig === k))

// storage: { get, set, keys }. Orca's does not say when its file cannot be read: get gives null, keys gives [], only set throws.
// So no plans counts as "none kept" only when another key was read beside it; until then nobody is told so (plans: null) and
// nothing is written over what may be there. When there are too many, or they are too long together, those
// go that changed longest ago; those the layout of now can still use (used: signatures) after all the others.
export function createPlans({ storage }) {
  let all = null, unsaved = false, saving = Promise.resolve()
  async function read() { // null: nobody can tell
    if (all) return all
    try {
      const kept = await storage.get(PLANS_KEY)
      if (kept === null || kept === undefined) { const keys = await storage.keys(); if (!keys.length || keys.includes(PLANS_KEY)) return all }
      return all ??= cleanPlans(kept)
    } catch { return all }
  }
  // Whole, one after another; what could not be stored is stored with the next question or change.
  function save() { unsaved = true; return saving = saving.then(async () => { if (!unsaved) return; unsaved = false; try { await storage.set(PLANS_KEY, all) } catch { unsaved = true } }) }
  return {
    async list() { const plans = await read(); if (unsaved) await save(); return { plans } },
    async keep(input) {
      const plan = cleanPlan(input?.plan); if (!plan || plan.sig !== input.sig) return { ok: false, refused: true } // no use in asking again
      if (!await read()) return { ok: false }
      delete all[plan.sig]; all[plan.sig] = plan; const using = new Set(Array.isArray(input.used) ? input.used : [])
      const size = new Map(Object.entries(all).map(([k, p]) => [k, JSON.stringify(p).length + k.length + 4])); let sum = 0; for (const n of size.values()) sum += n
      for (const k of [...size.keys()].filter(k => k !== plan.sig).sort((a, b) => using.has(a) - using.has(b))) { if (size.size <= MOST && sum <= ROOM) break; sum -= size.get(k); size.delete(k); delete all[k] }
      await save()
      return { ok: true }
    }
  }
}
