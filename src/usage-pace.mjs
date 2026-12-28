// Estimates whether a rate-limit window will run out before it resets, using Orca's local reading
// history (orca-usage-readings.json). Pure calculation; reads no files and knows no account ids.
//
// Rules:
//  - Uses at most the last 24 hours of points, and never crosses a reset (a shift in resetsAt or a
//    drop in usedPercent > 2 points).
//  - Requires at least 3 points spanning at least 3 hours, a known future resetsAt, and a fresh last
//    reading (within 6 hours). Otherwise returns null so the UI leaves the pace cell blank.
const MINUTE = 60000
export const HOUR = 3600000
const DAY = 24 * HOUR

export const PACE_WINDOW_MS = DAY
export const PACE_MIN_SPAN_MS = 3 * HOUR
export const PACE_MIN_POINTS = 3
export const PACE_MAX_AGE_MS = 6 * HOUR
const RESET_SHIFT_MS = 10 * MINUTE
const DROP_THRESHOLD = 2

function toPoint(raw) {
  if (!Array.isArray(raw) || raw.length < 2) return null
  const atSec = Number(raw[0]), used = Number(raw[1])
  if (!Number.isFinite(atSec) || !Number.isFinite(used)) return null
  const at = atSec > 1e12 ? atSec : atSec * 1000
  if (at <= 0 || used < 0 || used > 100) return null
  const resetRaw = raw.length >= 3 && raw[2] != null ? Number(raw[2]) : NaN
  const reset = Number.isFinite(resetRaw) && resetRaw > 0 ? (resetRaw > 1e12 ? resetRaw : resetRaw * 1000) : null
  return { at, used, reset }
}

// points: [[epochSec, usedPct, resetsAtSec?], ...] for ONE provider, ONE active account, ONE window.
// Returns { runsOut, exhausted?, hoursLeft, beforeResetHours, hoursToReset, ratePerHour, spanHours, points } or null.
export function computePace(points, { now = Date.now(), resetsAt = null, left = null, stale = false, maxAgeMs = PACE_MAX_AGE_MS } = {}) {
  if (stale || !Number.isFinite(now) || !Number.isFinite(left) || left < 0 || left > 100) return null
  const hasReset = Number.isFinite(resetsAt) && resetsAt > now
  const hoursToReset = hasReset ? (resetsAt - now) / HOUR : null

  // 0% remaining is already exhausted regardless of how many history points or hours have accumulated.
  if (left <= 0) {
    return {
      exhausted: true,
      runsOut: true,
      hoursLeft: 0,
      beforeResetHours: hoursToReset ?? 0,
      hoursToReset,
      ratePerHour: null,
      spanHours: 0,
      points: Array.isArray(points) ? points.length : 0
    }
  }

  if (!hasReset) return null
  if (!Array.isArray(points) || points.length < PACE_MIN_POINTS) return null

  const cutoff = now - PACE_WINDOW_MS
  const parsed = []
  for (const raw of points) {
    const pt = toPoint(raw)
    if (!pt || pt.at > now + MINUTE) continue
    parsed.push(pt)
  }
  if (parsed.length < PACE_MIN_POINTS) return null
  parsed.sort((a, b) => a.at - b.at)

  // Drop points from an earlier reset cycle when resetsAt is known.
  const latest = parsed[parsed.length - 1]
  if (now - latest.at > maxAgeMs) return null
  if (latest.reset != null && latest.reset < resetsAt - RESET_SHIFT_MS) return null

  // Walk backwards from the latest point, stopping at the 24h cutoff, a reset shift, or a usage drop.
  const seg = [latest]
  for (let i = parsed.length - 2; i >= 0; i--) {
    const prev = parsed[i], curr = seg[0]
    if (prev.at < cutoff) break
    if (prev.reset != null && prev.reset < resetsAt - RESET_SHIFT_MS) break
    if (prev.reset != null && curr.reset != null && Math.abs(curr.reset - prev.reset) > RESET_SHIFT_MS) break
    if (curr.used < prev.used - DROP_THRESHOLD) break
    seg.unshift(prev)
  }

  if (seg.length < PACE_MIN_POINTS) return null
  const first = seg[0], last = seg[seg.length - 1]
  const spanMs = last.at - first.at
  if (spanMs < PACE_MIN_SPAN_MS) return null

  const spanHours = spanMs / HOUR
  const deltaUsed = last.used - first.used
  const ratePerHour = deltaUsed > 0 ? deltaUsed / spanHours : 0

  if (ratePerHour <= 0) {
    return {
      exhausted: false,
      runsOut: false,
      hoursLeft: null,
      beforeResetHours: 0,
      hoursToReset,
      ratePerHour: 0,
      spanHours,
      points: seg.length
    }
  }
  const hoursLeft = left / ratePerHour
  const runsOut = hoursLeft < hoursToReset
  return {
    exhausted: false,
    runsOut,
    hoursLeft: runsOut ? hoursLeft : null,
    beforeResetHours: runsOut ? Math.max(0, hoursToReset - hoursLeft) : 0,
    hoursToReset,
    ratePerHour,
    spanHours,
    points: seg.length
  }
}

// Even-pace marker: what fraction (0..100) of the window would still remain if spent evenly.
export function evenPaceLeft(windowMinutes, resetsAt, now = Date.now()) {
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0 || !Number.isFinite(resetsAt) || resetsAt <= now) return null
  const totalMs = windowMinutes * MINUTE
  const rem = resetsAt - now
  if (rem <= 0 || rem > totalMs) return null
  return Math.max(0, Math.min(100, (rem / totalMs) * 100))
}
