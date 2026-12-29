// Estimates whether a rate-limit window will run out before it resets, using Orca's local reading
// history (orca-usage-readings.json) paired with the current live reading from the same source.
// Pure calculation; reads no files and knows no account ids.
//
// Rules:
//  - Uses at most the last 24 hours (or window length) of same-cycle points, never crossing a reset
//    (a shift in resetsAt in either direction, a drop in usedPercent > 2 points, or a point older
//    than the current cycle start).
//  - Distinguishes the last usage-change timestamp (in Orca's deduplicated history) from the live
//    check timestamp (reading.updatedAt), including sub-minute live jumps and resets.
//  - Tracks average burn rate, sustained trailing recent burn rate, and short-interval (<15m/<30m)
//    rapid surges: clear rapid surges emit a surge warning (`basis: 'surge'`, no false ETA), weak
//    instantaneous fluctuations withhold reassurance (`null`), and small noise (<3%p) is ignored.
const MINUTE = 60000
export const HOUR = 3600000
const DAY = 24 * HOUR

export const PACE_WINDOW_MS = DAY
export const PACE_MIN_SPAN_MS = 3 * HOUR
export const PACE_MIN_POINTS = 3
export const PACE_MAX_AGE_MS = 6 * HOUR
const SHORT_WINDOW_MAX_MIN = 360
const SHORT_MIN_SPAN_MS = 1 * HOUR
const SHORT_MAX_AGE_MS = 2.5 * HOUR
const RESET_SHIFT_MS = 10 * MINUTE
const DROP_THRESHOLD = 2
const RECENT_MIN_DELTA_PCT = 3
const SURGE_MIN_SPAN_MS = 5 * MINUTE
const SURGE_MIN_DELTA_PCT = 8
const SURGE_LARGE_DELTA_PCT = 15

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

function resetMismatch(ptReset, targetReset, ptUsed) {
  if (targetReset == null) return false
  if (ptReset == null) return true
  if (ptReset < targetReset - RESET_SHIFT_MS) return true
  if (ptUsed > 0 && ptReset > targetReset + RESET_SHIFT_MS) return true
  return false
}

// points: [[epochSec, usedPct, resetsAtSec?], ...] for ONE provider, ONE active account, ONE window, ONE source.
// Returns { runsOut, exhausted, hoursLeft, beforeResetHours, hoursToReset, ratePerHour, avgRatePerHour,
//   recentRatePerHour, basis, surgeDeltaPct?, surgeMinutes?, spanHours, points, checkedAt, lastChangeAt } or null.
export function computePace(points, { now = Date.now(), resetsAt = null, left = null, stale = false, windowMinutes = null, seriesWindowMinutes = null, at = null, maxAgeMs = null } = {}) {
  if (stale || !Number.isFinite(now) || typeof left !== 'number' || !Number.isFinite(left) || left < 0 || left > 100) return null
  const hasReset = typeof resetsAt === 'number' && Number.isFinite(resetsAt) && resetsAt > now
  const hoursToReset = hasReset ? (resetsAt - now) / HOUR : null
  const checkedAt = typeof at === 'number' && Number.isFinite(at) && at > 0 && at <= now + MINUTE ? Math.min(at, now) : null

  // Exact 0% remaining is already exhausted regardless of history length or reset time.
  // Non-zero tiny values (e.g. 0.4%) are NOT treated as exhausted.
  if (left <= 0) {
    return {
      exhausted: true,
      runsOut: true,
      hoursLeft: 0,
      beforeResetHours: hoursToReset ?? 0,
      hoursToReset,
      ratePerHour: null,
      avgRatePerHour: null,
      recentRatePerHour: null,
      basis: 'exhausted',
      spanHours: 0,
      points: Array.isArray(points) ? points.length : 0,
      checkedAt,
      lastChangeAt: null
    }
  }

  if (!hasReset) return null

  const winMin = typeof windowMinutes === 'number' && Number.isFinite(windowMinutes) && windowMinutes > 0 ? windowMinutes : null
  const winHours = winMin != null ? winMin / 60 : null
  // Reject impossible reset horizons strictly longer than the window itself (H > W).
  if (winHours != null && hoursToReset > winHours + (RESET_SHIFT_MS / HOUR)) return null
  // Reject history recorded for a different window length (e.g. 7d history paired with a 5h reading).
  const seriesWinMin = typeof seriesWindowMinutes === 'number' && Number.isFinite(seriesWindowMinutes) && seriesWindowMinutes > 0 ? seriesWindowMinutes : null
  if (winMin != null && seriesWinMin != null && Math.abs(seriesWinMin - winMin) > 10) return null

  const isShort = winMin != null && winMin <= SHORT_WINDOW_MAX_MIN
  const effectiveMinSpanMs = isShort ? SHORT_MIN_SPAN_MS : PACE_MIN_SPAN_MS
  const effectiveMaxAgeMs = typeof maxAgeMs === 'number' && Number.isFinite(maxAgeMs) && maxAgeMs > 0 ? maxAgeMs : (isShort ? SHORT_MAX_AGE_MS : PACE_MAX_AGE_MS)
  const effectiveWindowMs = winMin != null ? Math.min(PACE_WINDOW_MS, winMin * MINUTE) : PACE_WINDOW_MS
  const usedNow = Math.max(0, Math.min(100, 100 - left))

  if (checkedAt != null && now - checkedAt > effectiveMaxAgeMs) return null

  const parsed = []
  if (Array.isArray(points)) {
    for (const raw of points) {
      const pt = toPoint(raw)
      if (!pt || pt.at > now + MINUTE) continue
      parsed.push(pt)
    }
  }
  parsed.sort((a, b) => a.at - b.at)

  // Build same-cycle segment walking backwards from the latest history point.
  const cutoff = now - effectiveWindowMs
  const cycleStartCutoff = winMin != null ? resetsAt - winMin * MINUTE - RESET_SHIFT_MS : -Infinity
  const seg = []
  let lastChangeAt = null
  if (parsed.length) {
    const latest = parsed[parsed.length - 1]
    const latestFresh = checkedAt != null ? (latest.at >= cutoff && now - latest.at <= PACE_WINDOW_MS) : (now - latest.at <= effectiveMaxAgeMs)
    if (latestFresh && latest.at >= cycleStartCutoff && !resetMismatch(latest.reset, resetsAt, latest.used)) {
      seg.push(latest)
      for (let i = parsed.length - 2; i >= 0; i--) {
        const prev = parsed[i], curr = seg[0]
        if (prev.at < cutoff || prev.at < cycleStartCutoff) break
        if (resetMismatch(prev.reset, resetsAt, prev.used)) break
        if (prev.reset != null && curr.reset != null && (prev.used > 0 || curr.used > 0) && Math.abs(curr.reset - prev.reset) > RESET_SHIFT_MS) break
        if (curr.used < prev.used - DROP_THRESHOLD) break
        seg.unshift(prev)
      }
      lastChangeAt = seg[seg.length - 1].at
    }
  }

  // Incorporate live check reading (from the same source) when at or newer than the last recorded change.
  // Never ignore sub-minute jumps or resets (e.g. 45s after last history point). For unchanged (< 1%p)
  // checks, extend the observation tail without inflating distinct change-point count.
  let tailEnd = null
  let liveSubMinuteJump = false
  if (checkedAt != null && seg.length) {
    const latest = seg[seg.length - 1]
    if (checkedAt >= latest.at) {
      if (usedNow < latest.used - DROP_THRESHOLD) {
        // A cycle reset occurred after the last recorded point: discard prior cycle history.
        seg.length = 0
        lastChangeAt = checkedAt
      } else if (Math.abs(usedNow - latest.used) >= 1) {
        if (checkedAt > latest.at) {
          if (checkedAt - latest.at < MINUTE && usedNow - latest.used >= SURGE_MIN_DELTA_PCT) liveSubMinuteJump = true
          seg.push({ at: checkedAt, used: usedNow, reset: resetsAt })
        } else {
          if (usedNow - latest.used >= SURGE_MIN_DELTA_PCT) liveSubMinuteJump = true
          seg[seg.length - 1] = { ...latest, used: usedNow, reset: resetsAt }
        }
        lastChangeAt = checkedAt
      } else if (checkedAt > latest.at + MINUTE) {
        tailEnd = { at: checkedAt, used: usedNow, reset: resetsAt }
      }
    }
  }

  const obs = tailEnd ? [...seg, tailEnd] : seg
  const spanMs = obs.length >= 2 ? obs[obs.length - 1].at - obs[0].at : 0

  // Sparse or short-span fallback: warn conservatively if cycle-to-date burn already projects exhaustion
  // on a real same-source history segment (never from 0 points / foreign source, and never when recorded
  // points already show usage has paused/flattened). Never reassure "Lasts until it resets" here.
  if (seg.length < PACE_MIN_POINTS || spanMs < effectiveMinSpanMs) {
    const paused = obs.length >= 2 && (obs[obs.length - 1].at - obs[0].at) >= 2 * HOUR && (obs[obs.length - 1].used - obs[0].used) <= DROP_THRESHOLD
    if (!paused && Array.isArray(points) && seg.length > 0 && winHours != null && usedNow >= 10) {
      const elapsedH = winHours - hoursToReset
      if (elapsedH >= (isShort ? 0.5 : 3) && elapsedH <= winHours) {
        const cycleRate = usedNow / elapsedH
        const cycleHoursLeft = left / cycleRate
        if (cycleHoursLeft < hoursToReset) {
          return {
            exhausted: false,
            runsOut: true,
            hoursLeft: cycleHoursLeft,
            beforeResetHours: Math.max(0, hoursToReset - cycleHoursLeft),
            hoursToReset,
            ratePerHour: cycleRate,
            avgRatePerHour: null,
            recentRatePerHour: null,
            basis: 'cycle',
            spanHours: elapsedH,
            points: seg.length,
            checkedAt,
            lastChangeAt
          }
        }
      }
    }
    return null
  }

  const first = obs[0], last = obs[obs.length - 1]
  const spanHours = spanMs / HOUR
  const deltaUsed = last.used - first.used
  const avgRate = deltaUsed > 0 ? deltaUsed / spanHours : 0

  // Measure trailing sustained recent burn rate (>= minSubMs) AND check short-interval (< minSubMs) surges.
  // Require >= 3%p change to resist +/-1-2%p rounding noise, and stop at any blind gap > effectiveMaxAgeMs.
  const minSubMs = isShort ? 15 * MINUTE : 30 * MINUTE
  const maxSubMs = isShort ? 2 * HOUR : 6 * HOUR
  let recentRate = null
  let clearSurge = null
  let weakSpike = liveSubMinuteJump

  for (let i = obs.length - 2; i >= 0; i--) {
    if (obs[i + 1].at - obs[i].at > effectiveMaxAgeMs) break
    const dtMs = last.at - obs[i].at
    if (dtMs > maxSubMs) break
    const dUsed = last.used - obs[i].used
    if (dtMs >= minSubMs) {
      if (dUsed >= RECENT_MIN_DELTA_PCT) {
        const r = dUsed / (dtMs / HOUR)
        if (recentRate == null || r > recentRate) recentRate = r
      }
    } else if (dtMs > 0 && dUsed >= RECENT_MIN_DELTA_PCT) {
      const surgeRate = dUsed / (dtMs / HOUR)
      if (left / surgeRate < hoursToReset) {
        const isClear = (dtMs >= SURGE_MIN_SPAN_MS && dUsed >= SURGE_MIN_DELTA_PCT) || (dtMs >= MINUTE && dUsed >= SURGE_LARGE_DELTA_PCT)
        if (isClear) {
          if (!clearSurge || dUsed > clearSurge.dUsed || (dUsed === clearSurge.dUsed && surgeRate > clearSurge.surgeRate)) {
            clearSurge = { surgeRate, dUsed, surgeMinutes: dtMs / MINUTE }
          }
        } else {
          weakSpike = true
        }
      }
    }
  }

  const ratePerHour = Math.max(avgRate, recentRate ?? 0)
  if (ratePerHour > 0) {
    const hoursLeft = left / ratePerHour
    if (hoursLeft < hoursToReset) {
      const recentDriven = recentRate != null && recentRate > avgRate && ((avgRate <= 0 || left / avgRate >= hoursToReset) || recentRate >= avgRate * 1.25)
      return {
        exhausted: false,
        runsOut: true,
        hoursLeft,
        beforeResetHours: Math.max(0, hoursToReset - hoursLeft),
        hoursToReset,
        ratePerHour,
        avgRatePerHour: avgRate,
        recentRatePerHour: recentRate,
        basis: recentDriven ? 'recent' : 'average',
        spanHours,
        points: seg.length,
        checkedAt,
        lastChangeAt
      }
    }
  }

  // Clear short-interval rapid surge: emit a surge warning (never false "safe" and no overconfident ETA).
  if (clearSurge) {
    return {
      exhausted: false,
      runsOut: true,
      hoursLeft: null,
      beforeResetHours: 0,
      hoursToReset,
      ratePerHour: Math.max(ratePerHour, clearSurge.surgeRate),
      avgRatePerHour: avgRate,
      recentRatePerHour: Math.max(recentRate ?? 0, clearSurge.surgeRate),
      basis: 'surge',
      surgeDeltaPct: clearSurge.dUsed,
      surgeMinutes: clearSurge.surgeMinutes,
      spanHours,
      points: seg.length,
      checkedAt,
      lastChangeAt
    }
  }

  // Weak/brief instantaneous spike: withhold reassurance until sustained readings confirm.
  if (weakSpike) return null

  // If same-cycle history contains an observation strictly newer than checkedAt with a differing used%,
  // never reassure "safe" from the older reading.
  if (checkedAt != null && seg.length && seg[seg.length - 1].at > checkedAt && Math.abs(seg[seg.length - 1].used - usedNow) >= 1) return null

  // Reassurance guards: never claim "Lasts until it resets" across a blind gap with unobserved burn,
  // on an aged reading whose extrapolated current remaining would already fail, or on a short quiet
  // tail after already burning far ahead of even pace.
  for (let i = 1; i < obs.length; i++) {
    if (obs[i].at - obs[i - 1].at > effectiveMaxAgeMs && obs[i].used > obs[i - 1].used) return null
  }
  if (checkedAt != null && now - checkedAt > 15 * MINUTE && ratePerHour > 0) {
    const ageH = (now - checkedAt) / HOUR
    const projectedLeft = Math.max(0, left - ratePerHour * ageH)
    if (projectedLeft <= 0 || projectedLeft / ratePerHour < hoursToReset) return null
  }
  if (winMin != null) {
    const ev = evenPaceLeft(winMin, resetsAt, now)
    if (ev != null && left < ev - 5 && spanHours < Math.min(12, (winMin / 60) * 0.5)) return null
  }

  return {
    exhausted: false,
    runsOut: false,
    hoursLeft: null,
    beforeResetHours: 0,
    hoursToReset,
    ratePerHour: avgRate,
    avgRatePerHour: avgRate,
    recentRatePerHour: recentRate,
    basis: 'safe',
    spanHours,
    points: seg.length,
    checkedAt,
    lastChangeAt
  }
}

// Even-pace reference: exact un-clamped fraction (0..100) of the window remaining for even spend.
export function evenPaceLeft(windowMinutes, resetsAt, now = Date.now()) {
  if (typeof windowMinutes !== 'number' || !Number.isFinite(windowMinutes) || windowMinutes <= 0) return null
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt <= now) return null
  const totalMs = windowMinutes * MINUTE
  const rem = resetsAt - now
  if (rem <= 0 || rem > totalMs) return null
  return Math.max(0, Math.min(100, (rem / totalMs) * 100))
}

const FIXED_WINDOW_MINUTES = {
  session: 300, 'gemini-5h': 300, '3p-5h': 300,
  weekly: 10080, 'gemini-weekly': 10080, fableWeekly: 10080, '3p-weekly': 10080
}

// Pure reference numbers for agent details: remaining delta vs an even schedule (L - 100*H/W, %p)
// and average burn rate allowed until reset (L / H, %p/h). Never reuses the UI bar marker's clamped
// 0.5..99.5 coordinate, and stays completely separate from historical burn-rate estimates.
// Hidden (returns null) on stale, unreadable, fetching, notStarted, reset reached/unknown, unknown
// window length W, or H > W.
export function computeEvenBudget(limit, { now = Date.now(), unreadable = false, fetching = false } = {}) {
  if (!limit || typeof limit !== 'object') return null
  if (unreadable || fetching || limit.stale || limit.notStarted) return null
  if (typeof now !== 'number' || !Number.isFinite(now)) return null
  if (typeof limit.left !== 'number' || !Number.isFinite(limit.left) || limit.left < 0 || limit.left > 100) return null
  const mins = typeof limit.minutes === 'number' && Number.isFinite(limit.minutes) && limit.minutes > 0
    ? limit.minutes
    : (FIXED_WINDOW_MINUTES[limit.window] || 0)
  if (!mins) return null
  if (typeof limit.resetsAt !== 'number' || !Number.isFinite(limit.resetsAt) || limit.resetsAt <= now) return null
  const remainingHours = (limit.resetsAt - now) / HOUR
  const windowHours = mins / 60
  if (remainingHours <= 0 || remainingHours > windowHours) return null
  const evenLeft = (remainingHours / windowHours) * 100
  const deltaPct = limit.left - evenLeft
  const allowedPerHour = limit.left / remainingHours
  return { evenLeft, deltaPct, allowedPerHour, remainingHours, windowHours }
}
