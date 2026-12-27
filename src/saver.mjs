// Orca writes the plugin's whole storage file again for every value stored, so a value that can be read or worked out again
// is stored at most once in `every` ms: the first at once, then the newest one when its time comes, and the rest on flush().
// Nothing the person did goes through here (answers, the view as they left it): those are stored at once.
// make(): the value now, or null for nothing. same(value): what must differ from the last stored one, or nothing is written.
import { text } from './words.mjs'
export function createSaver({ every, save, same = null, warn = () => {}, clock = Date.now, later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return () => clearTimeout(t) } }) {
  let at = -Infinity, waiting = null, stop = null, kept = null, storing = Promise.resolve()
  async function write() {
    stop?.(); stop = null
    const make = waiting; waiting = null
    if (!make) return
    at = clock()
    try {
      const v = make(), sig = v == null ? null : same?.(v) ?? null
      if (v == null || (sig !== null && sig === kept)) return
      await (storing = Promise.resolve(save(v))); kept = sig; warn('')
    } catch (err) { warn(err) }
  }
  return {
    offer(make) {
      waiting = make
      const left = every - (clock() - at)
      if (left <= 0) return write()
      stop ??= later(() => { stop = null; return write() }, left)
    },
    flush: write,
    // What waits is not stored, and one being stored now is waited for: after this the caller may take the value away.
    async drop() { stop?.(); stop = null; waiting = null; await storing.catch(() => {}); at = -Infinity; kept = null },
    // For a value whose last store is known from before (it was read back at start).
    storedAt(t) { at = t }
  }
}
// For `warn`: says each reason in the log, once until another one or a store that worked.
export function warnOnce(what, log = m => console.warn(m)) {
  let said = ''
  return err => { const m = err ? text(err?.message || err).slice(0, 200) : ''; if (m && m !== said) log(what + ': ' + m); said = m }
}
