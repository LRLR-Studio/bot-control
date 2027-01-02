// What a person sets in the settings beside the choices of prefs.mjs, from the worker's side: the panel's requests for it, and what the
// open windows are told. None of these is in READ_REQUESTS (web.mjs): a browser page can ask for none of them.
//   layoutForm {}                       -> { ok, form }: what the settings show of the layout file
//   setLayout { rev, change }           -> one change of layout-edit.mjs        setPicture { rev, key, data, style? } -> a picture, or none
//   undoLayout { rev }                  -> the last change taken back           setOwnerName { name } -> Orca's setting
// The three that write answer { ok: true, form, layout, meta, icons } or { ok: false, why, at?, form } (with the newer layout, when that is why): the panel draws from that at once.
// rev is the form's: the text the change was made on. The form never says what the file has of web, seats, usage.remainingFile, notes or apiCredit.
import './layout.js'
import './state.js'
import { ART_MAX } from './layout-file.mjs'
import { createLayoutWriter } from './layout-write.mjs'
const { normalizeOwnerName } = globalThis.BotState, { NAMES, read, rowsOf, entriesOf, classifyBots } = globalThis.BotLayout

// The sides whose places stand in the seats file: their keys hold the side ("-1:docks").
const seatedSides = seats => { const keys = Object.keys(seats?.spheres || {}); return Object.entries(NAMES).filter(([n]) => keys.some(k => k.startsWith(n + ':'))).map(([, name]) => name) }
const strings = v => (Array.isArray(v) ? v : []).filter(t => typeof t === 'string')
// What the settings show, out of the file's own content; the reader's sense of it for everything that has a default.
function formOf({ state, raw, rev, undo, undoOp }, now, bots) {
  const l = read(raw), rows = new Map(rowsOf(raw).projects.map(p => [p.id, p])), seated = seatedSides(now.view.seats), meta = classifyBots(bots, l), art = Object.values(now.art).reduce((n, a) => n + Buffer.byteLength(a.data, 'base64'), 0)
  return { state, rev, undo, ...(undoOp ? {undoOp} : {}), names: l.owner.names, photo: 'owner' in now.art, shared: typeof raw.shared?.name === 'string' ? l.shared.title : '', seats: !!now.view.seats, more: l.more, room: Math.max(0, ART_MAX - art),
    // The bots with an entry of their own, and the name on the card it gives them, or ''. The others join a project by their name. null: the bots are not known yet.
    own: bots && Object.fromEntries([...entriesOf(bots, l)].map(([id, e]) => [id, e.label && meta[id].display === e.label ? e.label : ''])), read: { askGemini: l.usage.askGemini, askGrok: l.usage.askGrok, otherComputers: l.otherComputers },
    projects: l.projects.map(p => { const { row, groups } = rows.get(p.id), side = NAMES[p.side]; return { id: p.id, name: p.title, short: typeof row.short === 'string' ? row.short : '', match: strings(row.match), side, seated: seated.includes(side),
      // color: the pair, when it is one plain colour in each theme; shades: other ones set by hand.
      color: p.color && ['light', 'dark'].every(t => new Set(Object.values(p.color[t])).size === 1) ? { light: p.color.light.line, dark: p.color.dark.line } : null, shades: !!p.color && ['light', 'dark'].some(t => new Set(Object.values(p.color[t])).size > 1),
      groups: groups.map(g => ({ id: g.id, name: g.title })) } }) }
}

// handle(name, answer): makes a request known; named(): reads the name again and tells every window; service().entries(): the bots of the last read;
// service().relayout(): the last read with the file as it is now; changed(): the file was written.
export function createLayoutSide({ orca, handle, named, dir, file, ready = Promise.resolve(), service, saveName, beforeWrite = null, changed = () => {}, deps }) {
  const about = () => { const bots = service().entries(); return bots && { bots, seated: seatedSides(file.read().view.seats) } }
  const writer = createLayoutWriter({ dir, storage: orca.storage, file, about, deps }), form = () => formOf(writer.look(), file.read(), service().entries())
  const drawn = () => { const { layout, meta, icons } = service().relayout() || {}; return { layout, meta, icons } }
  const writing = (f, opOf = () => '') => async input => {
    await ready
    const obj = input && typeof input === 'object' ? input : {}
    const op = opOf(obj), rev = text(obj.rev), prevUsage = file.read().layout?.usage, asked = prevUsage?.askGemini, prevAskGrok = prevUsage?.askGrok, prevPlans = { ...(prevUsage?.plans || {}) }
    if (op === 'plan' && beforeWrite) {
      const check = writer.preview(rev, obj.change)
      if (!check.ok) return { ...check, form: form(), ...(['changed', 'gone'].includes(check.why) ? drawn() : {}) }
    }
    let prep = null
    if (beforeWrite && (op === 'plan' || op === 'undo')) {
      prep = await beforeWrite({ op, rev, change: obj.change || null, prevPlans })
      if (prep && prep.ok === false) return { ok: false, why: prep.why || 'failed', ...(prep.at ? { at: prep.at } : {}), form: form() }
    }
    const r = await f(obj)
    if (!r.ok) {
      if (prep?.rollback) await Promise.resolve(prep.rollback()).catch(() => {})
      return { ...r, form: form(), ...(['changed', 'gone'].includes(r.why) ? drawn() : {}) }
    }
    const now = drawn(), nextRev = writer.look().rev
    await Promise.resolve(changed(asked, { op, rev, nextRev, change: obj.change || null, prevAskGrok, prevPlans, prep }))
    return { ok: true, form: form(), ...now }
  }
  const text = v => typeof v === 'string' ? v : 'none' // no text has this hash
  handle('layoutForm', async () => { await ready; return { ok: true, form: form() } })
  handle('setLayout', writing(({ rev, change, ...rest }) => Object.keys(rest).length ? { ok: false, why: 'failed' } : writer.change(text(rev), change), input => typeof input?.change?.op === 'string' ? input.change.op : ''))
  handle('setPicture', writing(({ rev, ...given }) => writer.picture(text(rev), given), () => 'picture'))
  handle('undoLayout', writing(({ rev }) => writer.undo(text(rev)), () => 'undo'))
  handle('setOwnerName', async input => {
    if (typeof input?.name !== 'string') return { ok: false, why: 'failed' }
    const name = normalizeOwnerName(input.name)
    if (saveName) return saveName(name, input.rev)
    try { await orca.settings.set('ownerName', name) } catch { return { ok: false, why: 'failed' } }
    return { ok: true, ownerName: await named() }
  })
  return writer
}
