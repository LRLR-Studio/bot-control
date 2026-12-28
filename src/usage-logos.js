// Original minimal geometric symbols authored for Bot Control (public brand-free candidate).
// Contains zero third-party brand logos, trademarks or external URLs. Always shown beside the
// agent's name inside a colored circle (aria-hidden="true"). Users may supply local custom marks
// via layout.json (usage.marks).
// Classic script; provides window.BotUsageLogos.
;(root => {
'use strict'
const SOURCE = 'bot-control-original'
const ALIAS = { opencodeGo: 'opencode', openai: 'codex' }
// Simple geometric stroke/fill symbols on a 24x24 grid (no real brand assets).
const SYMBOLS = {
  claude: '<polygon points="12,3.5 19,7.5 19,16.5 12,20.5 5,16.5 5,7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  codex: '<path d="M5 7l5 5-5 5M12.5 17H19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  gemini: '<rect x="6" y="4.5" width="4.5" height="15" rx="2.25" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="2.25" fill="none" stroke="currentColor" stroke-width="2"/>',
  antigravity: '<path d="M6 18L12 5l6 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="15.5" r="2" fill="currentColor"/>',
  opencode: '<rect x="5" y="5" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>',
  kimi: '<path d="M16.5 17.5A7.5 7.5 0 1 1 16.5 6.5a5.5 5.5 0 1 0 0 11z" fill="currentColor"/>',
  minimax: '<rect x="4" y="9" width="3" height="10" rx="1.5" fill="currentColor"/><rect x="10.5" y="5" width="3" height="14" rx="1.5" fill="currentColor"/><rect x="17" y="8" width="3" height="11" rx="1.5" fill="currentColor"/>',
  grok: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.5 16.5l9-9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  cursor: '<polygon points="6,4 19,12 12.5,13.5 9.5,19.5" fill="currentColor"/>',
  copilot: '<rect x="4" y="7" width="16" height="10" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9.5" cy="12" r="1.6" fill="currentColor"/><circle cx="14.5" cy="12" r="1.6" fill="currentColor"/>',
  muse: '<path d="M3.5 14c2.5-6 5.5-6 8.5 0s6 6 8.5 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  deepseek: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
  mistralVibe: '<path d="M4 7h16M4 12h11M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
}

function initialOf(name, id) {
  const s = String(name || id || '?').trim()
  const ch = Array.from(s).find(c => /[\p{L}\p{N}]/u.test(c)) || '?'
  return ch.toUpperCase()
}

function logoKey(id) {
  const raw = String(id || '').trim()
  if (Object.hasOwn(SYMBOLS, raw)) return raw
  if (Object.hasOwn(ALIAS, raw)) return ALIAS[raw]
  const low = raw.toLowerCase()
  for (const k of Object.keys(SYMBOLS)) if (k.toLowerCase() === low) return k
  for (const [k, v] of Object.entries(ALIAS)) if (k.toLowerCase() === low) return v
  return ''
}

function logoSvg(id) {
  const k = logoKey(id), body = k ? SYMBOLS[k] : ''
  if (!body) return ''
  return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + body + '</svg>'
}

root.BotUsageLogos = { SOURCE, logoKey, logoSvg, initialOf }
})(globalThis)
