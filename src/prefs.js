// The choices a person makes in the settings menu: which there are, their values, what holds without one, and what a stored
// value means. Classic script, no DOM: the panel loads it with <script>, the worker imports it. Who stores and tells: prefs.mjs.
// Provides: window.BotPrefs { KEY, LIST, DEFAULTS, LOOK, READS, check, valid, reads, withoutPrompts, hasPrompts }.
// group: 'look' and 'map' change only what is shown; 'read' says what the worker may open. An odd look choice is its default.
// A reading choice that is not understood is null, and null reads nothing (reads()).
;(root => {
'use strict'
const KEY = 'prefs:v1'
const LIST = [
  { key: 'theme', group: 'look', values: ['orca', 'light', 'dark'] },
  { key: 'motion', group: 'look', values: ['on', 'calm', 'off'] },
  { key: 'clock', group: 'look', values: ['24h', '12h'] },
  { key: 'open', group: 'look', values: ['last', 'bots', 'work'] },
  { key: 'layout', group: 'map', values: ['scatter', 'orbit'] },
  { key: 'groupCircles', group: 'map', values: ['on', 'off'] },
  { key: 'projectAreas', group: 'map', values: ['off', 'on'] },
  { key: 'allTab', group: 'map', values: ['on', 'first', 'off'] },
  { key: 'traces', group: 'map', values: ['10h', '3h', 'day'] },
  { key: 'places', group: 'map', values: ['file', 'auto'] },
  { key: 'usage', group: 'read', values: ['full', 'limits', 'off'] },
  { key: 'prompts', group: 'read', values: ['on', 'off'] }
]
// The first value is the default.
const DEFAULTS = Object.freeze(Object.fromEntries(LIST.map(p => [p.key, p.values[0]])))
const READS = LIST.filter(p => p.group === 'read').map(p => p.key), LOOK = LIST.filter(p => p.group !== 'read').map(p => p.key)
const valid = (key, value) => !!LIST.find(p => p.key === key)?.values.includes(value)
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
// What was stored -> { every key: a value }. Nothing stored: the defaults. Anything else without a reading choice in it, or
// with one this version does not know: that choice is null.
function check(raw) {
  if (raw === null || raw === undefined) return { ...DEFAULTS }
  const o = isObj(raw) ? raw : {}
  return Object.fromEntries(LIST.map(({ key, group }) => [key, Object.hasOwn(o, key) && valid(key, o[key]) ? o[key] : group === 'read' ? null : DEFAULTS[key]]))
}
// What may be read now. p: a check() result, or null while it is not known.
const reads = p => ({ usage: p?.usage === 'full' || p?.usage === 'limits' ? p.usage : 'off', prompts: p?.prompts === 'on' })
// ---- Prompts out of a snapshot, a saved map or a live post ----
// A prompt line is made by the worker only: its id begins with "p:" (a message's is Orca's own, msg_...).
const isPrompt = f => typeof f?.id === 'string' && f.id.startsWith('p:')
const hasPrompts = s => isObj(s) && Array.isArray(s.flows) && s.flows.some(isPrompt)
const withoutPrompts = s => !isObj(s) ? s : { ...s, ...(Array.isArray(s.flows) ? { flows: s.flows.filter(f => !isPrompt(f)) } : {}), ...('promptsAvailable' in s ? { promptsAvailable: false, promptsOff: true } : {}) }
root.BotPrefs = { KEY, LIST, DEFAULTS, LOOK, READS, check, valid, reads, hasPrompts, withoutPrompts }
})(globalThis)
