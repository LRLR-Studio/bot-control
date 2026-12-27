// Text and times as Orca writes them. Everything of Orca's that goes to the panel as words goes through text().
// Provides to worker.mjs, mail.mjs, items.mjs, worker-rows.mjs. Knows nothing of theirs.
export const DAY = 86400000
// How long a one-line subject may be.
export const SHORT = 140
export const timestamp = t => typeof t === 'number' ? t : Date.parse(t || '') || 0
export const utc = s => s && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? Date.parse(s.replace(' ', 'T')+'Z') : timestamp(s)
export const text = value => String(value || '')
  .replace(/(?:file:\/\/|\/Users\/)\S+/g,'[local file]')
  .replace(/\b(?:Bearer\s+\S+|(?:gh[pousr]_|github_pat_|xox[baprs]-|sk-)[\w-]{12,}|(?:api[_-]?key|password|secret|token)\s*[:=]\s*\S+)/gi,'[redacted]')

// Is what was at `at` less than ms ago? Never when it lies ahead: the clock was put back, and then it is old.
export const lately = (now, at, ms) => now >= at && now - at < ms
