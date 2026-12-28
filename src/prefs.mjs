// Keeps the choices of prefs.js in the plugin's own storage, under one key. Only the worker writes them (an Orca panel asks it
// to; the browser view cannot). Until they could be read, nothing is known, and what is not known reads nothing.
// Orca's storage does not say when its file cannot be read: get gives null, keys gives [], only set throws. So "nothing
// there" counts only when something proves the file was read: another key in it, or a value written just now and seen again.
// What could not be read or stored is tried again with every question and every look of the worker (ready()).
// Provides to worker.mjs: createPrefs({ storage, changed, news }).
import './prefs.js'
const { KEY, LIST, DEFAULTS, LOOK, READS, check, valid, reads } = globalThis.BotPrefs
// Of an install that never chose: the panel's own view and the layout file's copy may be there already, so they do not count.
const PROBE = 'prefsProbe', NEW = new Set(['uiState', 'uiState:tab', 'lastLayout', PROBE])

// changed(now, before): after each change, and after the first read (before: null). Both are reads() results.
// news(): the choices became known, or stored, after they could not be: whoever shows them has to ask again.
export function createPrefs({ storage, layout, changed = () => {}, news = () => {}, warn = m => console.warn(m) }) {
  // now: null until something is known. stored: what the storage holds is known. over: chosen while it was not.
  let now = null, stored = false, over = {}, unsaved = false, intro = false, turn = null, told = null, failed = false, version = 0, warned = ''
  const note = m => { if (m !== warned) warn(m); warned = m }, why = e => String(e?.message || e).slice(0, 120)
  const tell = () => { const r = reads(now), was = told || (failed ? reads(null) : null); if (told && told.usage === r.usage && told.prompts === r.prompts) return; told = r; changed(r, was) }
  // { value: what is stored, or null; first: a new install }, or null when nobody can tell.
  async function load() {
    const value = await storage.get(KEY)
    if (value !== null && value !== undefined) return { value }
    const keys = await storage.keys()
    if (keys.includes(KEY)) return null
    if (keys.some(k => !NEW.has(k))) return { value: null } // from a version without choices
    await storage.set(PROBE, 1)
    const again = await storage.keys(), first = again.includes(PROBE) && !again.includes(KEY)
    if (first) await storage.set(KEY, { v: 1, ...DEFAULTS, ...over, intro: true })
    await Promise.resolve(storage.delete?.(PROBE)).catch(() => {})
    return first ? { value: null, first } : null
  }
  // Whole and in order; a choice not known stays out, so it is not known next time either.
  async function save() {
    const mine = ++version; unsaved = true
    await storage.set(KEY, { v: 1, ...(layout?.imported()?{migrated:true}:{}), ...Object.fromEntries(Object.entries(now).filter(([, v]) => v !== null)), ...(intro ? { intro: true } : {}) })
    if (mine === version) unsaved = false
    stored = true; over = {}
  }
  async function settle() {
    if (!stored) try {
      const r = await load()
      if (r) { layout?.migrated(r.value?.migrated,over); now = { ...check(r.value), ...over }; intro = !Object.keys(over).length && (!!r.first || r.value?.intro === true); unsaved = !!Object.keys(over).length; stored = true; over = {} }
      else note('Settings not readable: neither usage nor prompts are read')
    } catch (e) { note('Settings not readable: neither usage nor prompts are read (' + why(e) + ')') }
    if (stored && unsaved && !layout) try { await save() } catch (e) { note('Settings not stored: ' + why(e)) }
  }
  // One at a time, questions and changes alike.
  const inTurn = f => { const p = Promise.resolve(turn).then(f); turn = p.catch(() => {}); return p }
  // Resolves whether the choices are known.
  async function ready() {
    if (!layout && stored && !unsaved) return true
    await inTurn(async () => {
      if (!stored || unsaved) await settle()
      if (stored && layout) {
        const previous=layout.view(),first=previous.revision===undefined
        const update=await layout.sync(now)
        if (unsaved || update || first && layout.completed()) {
          try { await save() } catch { note('Settings backup unavailable') }
        }
        if ((!first || previous.problem) && (update || previous.problem!==layout.view().problem || previous.revision!==layout.view().revision)) news()
      }
      told_()
    })
    return !!now
  }
  function told_() {
    const good = stored && !unsaved, better = failed && good
    if (now) tell()
    failed = !good
    if (better) { warned = ''; news() }
  }
  return {
    ready,
    // Before they are known: usage 'off', prompts false.
    reads: () => reads(now),
    // For the panel. What nobody can tell is left out (look and map) or null (what is read). saved: false while the storage has another choice.
    view: () => ({ ...layout?.view(), prefs: stored ? { ...now } : { usage: now?.usage ?? null, prompts: now?.prompts ?? null }, intro, known: !!now, saved: !unsaved && (!layout||layout.saved()) }),
    // change: { key: value }, { reset: true } (look and map only) or { seen: true } (the line for new installs was read).
    // It holds at once, also when it could not be stored: saved says which. While the stored choices cannot be read, only what
    // may be read can be chosen: anything else would be stored over them.
    async set(change) {
      if (!change || typeof change !== 'object') return { ok: false }
      await ready()
      return inTurn(async () => {
        const said = Object.fromEntries(LIST.filter(({ key }) => Object.hasOwn(change, key) && valid(key, change[key])).map(({ key }) => [key, change[key]])), read = READS.filter(k => k in said)
        if (!stored) {
          if (!read.length) return { ok: false }
          for (const k of Object.keys(said)) if (!read.includes(k)) delete said[k]
          over = { ...over, ...said }; now ??= { ...DEFAULTS, usage: null, prompts: null }
        }
        if (change.reset === true && stored) for (const k of LOOK) said[k] = DEFAULTS[k]
        let saved=true
        if (layout && stored) {
          const result=await layout.write(said,change.revision)
          if (!result.ok) return result
          saved=result.saved!==false
        }
        if (change.seen === true || read.length) intro = false
        Object.assign(now, said); tell()
        // A writable but unreadable store may still contain a full layout.
        // Retry the override only after loading it, never replace it blindly.
        if (!stored) { unsaved=true; failed=true; return {ok:true,saved:false} }
        try { await save() } catch (e) { note('Settings not stored: ' + why(e)) }
        failed = unsaved
        return { ok: true, saved: saved && !unsaved }
      })
    }
  }
}
