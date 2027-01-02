import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { computeEvenBudget, computePace, evenPaceLeft, HOUR } from './usage-pace.mjs'
import { buildProviderViews, seriesPointsFor } from './usage-agents.mjs'
import { createAccounts, seriesLimits } from './usage-accounts.mjs'
import { buildRemainingUsage, createUsage } from './usage.mjs'
import { createWebView } from './web.mjs'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const DAY = 24 * HOUR
const pt = (atMs: number, used: number, resetMs: number | null = NOW + 5 * DAY) =>
  resetMs == null ? [atMs / 1000, used] : [atMs / 1000, used, resetMs / 1000]

test('pace: steady burn that runs out before reset returns hoursLeft and beforeResetHours', () => {
  // Over 10 hours used went from 40% to 50% -> 1%/h; with 26% left and 6 days (144h) to reset -> out in 26h, 118h before reset.
  const reset = NOW + 6 * DAY
  const pts = [
    pt(NOW - 10 * HOUR, 40, reset),
    pt(NOW - 5 * HOUR, 45, reset),
    pt(NOW - 1 * HOUR, 49, reset),
    pt(NOW, 50, reset)
  ]
  const p = computePace(pts, { now: NOW, resetsAt: reset, left: 26, stale: false })!
  assert.ok(p)
  assert.equal(p.runsOut, true)
  assert.ok(Math.abs(p.hoursLeft - 26) < 0.01)
  assert.ok(Math.abs(p.beforeResetHours - 118) < 0.01)
  assert.ok(Math.abs(p.ratePerHour - 1) < 0.01)
})

test('pace: slow burn that lasts until reset returns runsOut=false', () => {
  const reset = NOW + 2 * DAY
  const pts = [
    pt(NOW - 12 * HOUR, 10, reset),
    pt(NOW - 6 * HOUR, 12, reset),
    pt(NOW, 14, reset) // 4% over 12h = 0.333%/h; 86% left -> 258h > 48h
  ]
  const p = computePace(pts, { now: NOW, resetsAt: reset, left: 86, stale: false })!
  assert.ok(p)
  assert.equal(p.runsOut, false)
  assert.equal(p.hoursLeft, null)
})

test('pace: right after reset (reset shift or usage drop) returns null until 3h and 3 points accumulate', () => {
  const oldReset = NOW - 2 * HOUR
  const newReset = NOW + 7 * DAY
  const shifted = [
    pt(NOW - 10 * HOUR, 80, oldReset),
    pt(NOW - 5 * HOUR, 90, oldReset),
    pt(NOW - 1 * HOUR, 4, newReset),
    pt(NOW, 6, newReset)
  ]
  assert.equal(computePace(shifted, { now: NOW, resetsAt: newReset, left: 94 }), null)

  // Even without reset timestamp shift, a sharp drop in usedPercent cuts the segment.
  const dropped = [
    pt(NOW - 10 * HOUR, 80, newReset),
    pt(NOW - 4 * HOUR, 85, newReset),
    pt(NOW - 2 * HOUR, 5, newReset),
    pt(NOW - 1 * HOUR, 8, newReset),
    pt(NOW, 10, newReset)
  ]
  assert.equal(computePace(dropped, { now: NOW, resetsAt: newReset, left: 90 }), null)

  // Once >=3h and >=3 points exist after the drop, pace computes from the post-drop segment only.
  const recovered = [
    pt(NOW - 12 * HOUR, 80, newReset),
    pt(NOW - 4 * HOUR, 10, newReset),
    pt(NOW - 2 * HOUR, 20, newReset),
    pt(NOW, 30, newReset) // 20% in 4h = 5%/h; 70% left -> 14h
  ]
  const p = computePace(recovered, { now: NOW, resetsAt: newReset, left: 70 })!
  assert.ok(p)
  assert.equal(p.runsOut, true)
  assert.ok(Math.abs(p.hoursLeft - 14) < 0.01)
})

test('pace: only two points or less than 3 hours returns null', () => {
  const reset = NOW + 5 * DAY
  assert.equal(computePace([pt(NOW - 6 * HOUR, 10, reset), pt(NOW, 20, reset)], { now: NOW, resetsAt: reset, left: 80 }), null)
  assert.equal(computePace([
    pt(NOW - 2.5 * HOUR, 10, reset),
    pt(NOW - 1 * HOUR, 15, reset),
    pt(NOW, 20, reset)
  ], { now: NOW, resetsAt: reset, left: 80 }), null)
})

test('pace: flat or slightly decreased usage returns runsOut=false without negative hours', () => {
  const reset = NOW + 5 * DAY
  const flat = [
    pt(NOW - 8 * HOUR, 20, reset),
    pt(NOW - 4 * HOUR, 20, reset),
    pt(NOW, 20, reset)
  ]
  const p1 = computePace(flat, { now: NOW, resetsAt: reset, left: 80 })!
  assert.equal(p1.runsOut, false)
  assert.equal(p1.ratePerHour, 0)

  const slightDip = [
    pt(NOW - 8 * HOUR, 20, reset),
    pt(NOW - 4 * HOUR, 19.5, reset),
    pt(NOW, 19, reset)
  ]
  const p2 = computePace(slightDip, { now: NOW, resetsAt: reset, left: 81 })!
  assert.equal(p2.runsOut, false)
  assert.equal(p2.ratePerHour, 0)
})

test('pace: missing reset time, past reset, stale reading, or old last point returns null', () => {
  const reset = NOW + 5 * DAY
  const pts = [pt(NOW - 8 * HOUR, 10, reset), pt(NOW - 4 * HOUR, 20, reset), pt(NOW, 30, reset)]
  assert.equal(computePace(pts, { now: NOW, resetsAt: null, left: 70 }), null)
  assert.equal(computePace(pts, { now: NOW, resetsAt: NOW - 1000, left: 70 }), null)
  assert.equal(computePace(pts, { now: NOW, resetsAt: reset, left: 70, stale: true }), null)

  const oldPts = [pt(NOW - 15 * HOUR, 10, reset), pt(NOW - 11 * HOUR, 20, reset), pt(NOW - 7 * HOUR, 30, reset)]
  assert.equal(computePace(oldPts, { now: NOW, resetsAt: reset, left: 70 }), null)
})

test('pace: switching accounts uses only the active account series, never another account', () => {
  const reset = NOW + 5 * DAY
  const series = {
    'local|codex|acct-old|weekly': { points: [pt(NOW - 10 * HOUR, 10, reset), pt(NOW - 5 * HOUR, 40, reset), pt(NOW, 70, reset)] },
    'local|codex|acct-new|weekly': { points: [pt(NOW - 1 * HOUR, 1, reset), pt(NOW, 2, reset)] }
  }
  const oldPts = seriesPointsFor(series, 'codex', 'acct-old', 'weekly')
  const newPts = seriesPointsFor(series, 'codex', 'acct-new', 'weekly')
  const missingPts = seriesPointsFor(series, 'codex', 'acct-third', 'weekly')
  assert.equal(computePace(oldPts, { now: NOW, resetsAt: reset, left: 30 })?.runsOut, true)
  assert.equal(computePace(newPts, { now: NOW, resetsAt: reset, left: 98 }), null)
  assert.equal(computePace(missingPts, { now: NOW, resetsAt: reset, left: 98 }), null)
})

test('evenPaceLeft returns expected percentage remaining for even spend', () => {
  // Halfway through a 7-day (10080 min) window -> 50%
  assert.ok(Math.abs((evenPaceLeft(10080, NOW + 3.5 * DAY, NOW) ?? -1) - 50) < 0.01)
  assert.equal(evenPaceLeft(null, NOW + DAY, NOW), null)
  assert.equal(evenPaceLeft(300, NOW - 1000, NOW), null)
})

test('pace: 0% remaining is exhausted even with fewer than 3 points or under 3 hours (and without reset time)', () => {
  const reset = NOW + 3.5 * HOUR
  const p0 = computePace([], { now: NOW, resetsAt: reset, left: 0 })!
  assert.ok(p0)
  assert.equal(p0.exhausted, true)
  assert.equal(p0.runsOut, true)
  assert.equal(p0.hoursLeft, 0)
  assert.ok(Math.abs(p0.beforeResetHours - 3.5) < 0.01)

  const pShort = computePace([pt(NOW - HOUR, 40, reset), pt(NOW, 100, reset)], { now: NOW, resetsAt: reset, left: 0 })!
  assert.equal(pShort.exhausted, true)
  assert.equal(pShort.runsOut, true)

  const pNoReset = computePace(null, { now: NOW, resetsAt: null, left: 0 })!
  assert.equal(pNoReset.exhausted, true)
  assert.equal(pNoReset.runsOut, true)

  // Stale 0% is still ignored
  assert.equal(computePace([], { now: NOW, resetsAt: reset, left: 0, stale: true }), null)
})

test('pace: fast recent burn after long idle period warns with basis=recent instead of falsely saying lasts until reset', () => {
  const reset = NOW + 30 * HOUR
  // 20h idle at 10%, then +30% in the last 2h (15%/h recent vs 1.36%/h 22h average; 60% left -> 4h << 30h).
  const pts = [
    pt(NOW - 22 * HOUR, 10, reset),
    pt(NOW - 12 * HOUR, 10, reset),
    pt(NOW - 2 * HOUR, 10, reset),
    pt(NOW - 1 * HOUR, 25, reset),
    pt(NOW, 40, reset)
  ]
  const p = computePace(pts, { now: NOW, resetsAt: reset, left: 60, windowMinutes: 10080, at: NOW })!
  assert.ok(p)
  assert.equal(p.runsOut, true)
  assert.equal(p.basis, 'recent')
  assert.ok(p.hoursLeft! < 5, `expected ~4h left, got ${p.hoursLeft}`)
  assert.ok(p.recentRatePerHour! > 14 && p.avgRatePerHour! < 2)
})

test('pace: 5-hour session window detects fast burn within 1.5h and honors live delayed reading jumps', () => {
  const reset = NOW + 3.5 * HOUR
  const pts = [
    pt(NOW - 1.5 * HOUR, 10, reset),
    pt(NOW - 0.75 * HOUR, 30, reset),
    pt(NOW, 50, reset)
  ]
  const p = computePace(pts, { now: NOW, resetsAt: reset, left: 50, windowMinutes: 300, at: NOW })!
  assert.ok(p)
  assert.equal(p.runsOut, true)
  assert.ok(Math.abs(p.hoursLeft! - 1.875) < 0.05)

  // Live reading at NOW jumps from 30% (1h ago in history) to 60% -> incorporated into pace!
  const delayed = [
    pt(NOW - 2.5 * HOUR, 20, reset),
    pt(NOW - 1.5 * HOUR, 25, reset),
    pt(NOW - 1 * HOUR, 30, reset)
  ]
  const pDel = computePace(delayed, { now: NOW, resetsAt: reset, left: 40, windowMinutes: 300, at: NOW })!
  assert.ok(pDel)
  assert.equal(pDel.runsOut, true)
  assert.equal(pDel.basis, 'recent')
  assert.ok(pDel.hoursLeft! < 1.5)
})

test('pace: separates last usage-change time from live check time, detects post-history drops, and blocks false reassurance', () => {
  const reset = NOW + 5 * DAY
  // Orca skips <1%p unchanged writes: last history change was 8h ago, but live check was 2m ago at same 20% -> fresh & safe.
  const flatPts = [
    pt(NOW - 14 * HOUR, 18, reset),
    pt(NOW - 11 * HOUR, 19, reset),
    pt(NOW - 8 * HOUR, 20, reset)
  ]
  const pFlat = computePace(flatPts, { now: NOW, resetsAt: reset, left: 80, windowMinutes: 10080, at: NOW - 120000 })!
  assert.ok(pFlat)
  assert.equal(pFlat.runsOut, false)
  assert.equal(pFlat.lastChangeAt, NOW - 8 * HOUR)
  assert.equal(pFlat.checkedAt, NOW - 120000)

  // Flat live check must NOT inflate 2 history points into 3.
  const twoPts = [pt(NOW - 10 * HOUR, 18, reset), pt(NOW - 4 * HOUR, 20, reset)]
  assert.equal(computePace(twoPts, { now: NOW, resetsAt: reset, left: 80, windowMinutes: 10080, at: NOW }), null)

  // Live check shows drop (new cycle started after history) -> discards old cycle, returns null.
  const preReset = [
    pt(NOW - 8 * HOUR, 70, reset),
    pt(NOW - 5 * HOUR, 80, reset),
    pt(NOW - 2 * HOUR, 90, reset)
  ]
  assert.equal(computePace(preReset, { now: NOW, resetsAt: reset, left: 95, windowMinutes: 10080, at: NOW }), null)

  // Blind gap (>6h) with unobserved usage growth must NOT reassure runsOut=false.
  const gapPts = [
    pt(NOW - 15 * HOUR, 10, reset),
    pt(NOW - 12 * HOUR, 11, reset),
    pt(NOW - 9 * HOUR, 12, reset)
  ]
  assert.equal(computePace(gapPts, { now: NOW, resetsAt: reset, left: 84, windowMinutes: 10080, at: NOW }), null)

  // Already far ahead of even pace (70% used in first day -> 30% left vs ~85.7% even) + only 4h quiet tail -> must NOT claim lasts!
  const reset6d = NOW + 6 * DAY
  const aheadQuiet = [
    pt(NOW - 4 * HOUR, 70, reset6d),
    pt(NOW - 2 * HOUR, 70, reset6d),
    pt(NOW, 70, reset6d)
  ]
  assert.equal(computePace(aheadQuiet, { now: NOW, resetsAt: reset6d, left: 30, windowMinutes: 10080, at: NOW }), null)

  // Bidirectional reset shift (earlier reset ticket) cuts prior cycle.
  const earlyReset = NOW + 2 * DAY
  const laterReset = NOW + 5 * DAY
  const shiftBack = [
    pt(NOW - 8 * HOUR, 20, laterReset),
    pt(NOW - 4 * HOUR, 22, laterReset),
    pt(NOW - 1 * HOUR, 24, earlyReset),
    pt(NOW, 25, earlyReset)
  ]
  assert.equal(computePace(shiftBack, { now: NOW, resetsAt: earlyReset, left: 75 }), null)

  // Exact reset boundary (resetsAt === NOW) returns null.
  assert.equal(computePace([pt(NOW - 8 * HOUR, 10, NOW), pt(NOW - 4 * HOUR, 20, NOW), pt(NOW, 30, NOW)], { now: NOW, resetsAt: NOW, left: 70 }), null)

  // Tiny non-zero remaining (0.4%) is NOT exhausted!
  const pTiny = computePace(null, { now: NOW, resetsAt: NOW + 2 * HOUR, left: 0.4, windowMinutes: 300, at: NOW })
  assert.ok(pTiny === null || pTiny.exhausted === false, '0.4% left must never be marked exhausted')

  // Sparse cycle-to-date conservative warning: 1h into 5h window with 50% already used -> warns runsOut=true, basis=cycle.
  const pCycle = computePace([pt(NOW, 50, NOW + 4 * HOUR)], { now: NOW, resetsAt: NOW + 4 * HOUR, left: 50, windowMinutes: 300, at: NOW })!
  assert.ok(pCycle)
  assert.equal(pCycle.runsOut, true)
  assert.equal(pCycle.basis, 'cycle')

  // +/-1% jitter over 1h does not trigger false recent-burst warning on slow weekly burn.
  const jitter = [
    pt(NOW - 12 * HOUR, 10, NOW + 2 * DAY),
    pt(NOW - 6 * HOUR, 11, NOW + 2 * DAY),
    pt(NOW - 1 * HOUR, 11, NOW + 2 * DAY),
    pt(NOW, 12, NOW + 2 * DAY)
  ]
  const pJit = computePace(jitter, { now: NOW, resetsAt: NOW + 2 * DAY, left: 88, windowMinutes: 10080, at: NOW })!
  assert.equal(pJit.runsOut, false)
})

test('source & host separation: never mix different hosts or agy vs orca histories, withhold pace when ambiguous', () => {
  const reset = NOW + 4 * DAY
  const fastPts = [pt(NOW - 6 * HOUR, 20, reset), pt(NOW - 3 * HOUR, 50, reset), pt(NOW, 80, reset)]
  const slowPts = [pt(NOW - 6 * HOUR, 10, reset), pt(NOW - 3 * HOUR, 11, reset), pt(NOW, 12, reset)]

  // Remote-only host must not supply local pace or local seriesLimits.
  const remoteOnly = { 'paired-mac|claude|acct1|weekly': { windowMinutes: 10080, points: fastPts } }
  assert.equal(seriesPointsFor(remoteOnly, 'claude', 'acct1', 'weekly'), null)
  assert.deepEqual(seriesLimits(remoteOnly, 'claude', 'acct1'), [])

  // When both local and remote exist, strictly select local without mixing.
  const bothHosts = {
    'paired-mac|claude|acct1|weekly': { windowMinutes: 10080, points: fastPts },
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: slowPts }
  }
  assert.deepEqual(seriesPointsFor(bothHosts, 'claude', 'acct1', 'weekly'), slowPts)
  assert.equal(seriesLimits(bothHosts, 'claude', 'acct1').length, 1)
  assert.equal(seriesLimits(bothHosts, 'claude', 'acct1')[0].used, 12)

  // Ambiguous duplicate local provider alias keys -> withhold (return null).
  const dupLocal = {
    'local|opencode-go|acct1|weekly': { windowMinutes: 10080, points: fastPts },
    'local|opencodeGo|acct1|weekly': { windowMinutes: 10080, points: slowPts }
  }
  assert.equal(seriesPointsFor(dupLocal, 'opencodeGo', 'acct1', 'weekly'), null)

  // Non-orca reading source (agy) must not mix with orca-usage-readings.json history.
  assert.equal(seriesPointsFor(bothHosts, 'claude', 'acct1', 'weekly', { source: 'agy' }), null)

  // Valid active cycle in buildProviderViews strictly uses local orca history (ignores remote fastPts and agy source).
  const mkClaude = (lim: any) => ({
    claude: {
      id: 'claude', name: 'Claude', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: lim.at, source: lim.source || 'orca',
      limits: [{ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 12, left: 88, resetsAt: reset, at: NOW, stale: false, source: 'orca', ...lim }],
      money: null
    }
  })
  const pvActive = buildProviderViews({ parsed: mkClaude({}), series: bothHosts, accountIds: { claude: 'acct1' }, now: NOW })
  const clActive = pvActive.providers.find((p: any) => p.id === 'claude')
  assert.equal(clActive.limits.length, 1)
  assert.equal(clActive.limits[0].stale, false)
  assert.equal(clActive.limits[0].pace?.runsOut, false, 'local slowPts must govern pace, never paired-mac fastPts')
  assert.equal(clActive.limits[0].pace?.basis, 'safe')

  const pvAgySrc = buildProviderViews({ parsed: mkClaude({ source: 'agy' }), series: bothHosts, accountIds: { claude: 'acct1' }, now: NOW })
  const clAgySrc = pvAgySrc.providers.find((p: any) => p.id === 'claude')
  assert.equal(clAgySrc.limits.length, 1)
  assert.equal(clAgySrc.limits[0].stale, false)
  assert.equal(clAgySrc.limits[0].pace, null, 'agy live reading must not consume orca history')

  // Exact reset boundary resetsAt === NOW with matching-cycle history (no conflicting newer cycle)
  // marks limit stale with null pace, while ignoring foreign-host noise.
  const expiredCycleSeries = {
    'paired-mac|claude|acct1|weekly': { windowMinutes: 10080, points: fastPts },
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 6 * HOUR, 20, NOW), pt(NOW - 3 * HOUR, 30, NOW), pt(NOW - 60000, 40, NOW)] }
  }
  const pv = buildProviderViews({
    parsed: mkClaude({ used: 40, left: 60, resetsAt: NOW, at: NOW - 60000 }),
    series: expiredCycleSeries,
    accountIds: { claude: 'acct1' },
    now: NOW
  })
  const cl = pv.providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.limits.length, 1)
  assert.equal(cl.limits[0].stale, true)
  assert.equal(cl.limits[0].pace, null)

  // Contradictory newer local cycle at exact reset boundary (bothHosts reset=NOW+4d -> start=NOW-3d < NOW)
  // is withheld by reconcileCycle rather than resurrecting the expired window or adopting an unverified cycle.
  const pvDisputed = buildProviderViews({
    parsed: mkClaude({ used: 40, left: 60, resetsAt: NOW, at: NOW - 60000 }),
    series: bothHosts,
    accountIds: { claude: 'acct1' },
    now: NOW
  })
  assert.deepEqual(pvDisputed.providers.find((p: any) => p.id === 'claude').limits, [])

  // Web allow-list forwards pool & pace.basis while stripping unused internal speeds/timestamps and unknown fields.
  const wv = createWebView()
  const webOut = wv.reply('usage', {
    at: NOW,
    providers: [{
      id: 'claude', name: 'Claude', plan: 'Pro', connected: true, readAt: NOW, source: 'orca',
      limits: [{
        provider: 'claude', window: 'weekly', pool: 'primary', label: 'Weekly', minutes: 10080, used: 40, left: 60, resetsAt: reset, at: NOW, stale: false, source: 'orca',
        pace: { runsOut: true, exhausted: false, hoursLeft: 4, beforeResetHours: 26, hoursToReset: 30, ratePerHour: 15, avgRatePerHour: 1.4, recentRatePerHour: 15, basis: 'recent', checkedAt: NOW, lastChangeAt: NOW - 60000, leaked: 'no' }
      }]
    }]
  })
  const wl = webOut.providers[0].limits[0]
  assert.equal(wl.pool, 'primary')
  assert.equal(wl.pace.basis, 'recent')
  assert.equal(wl.pace.avgRatePerHour, undefined, 'web omits unused internal avgRatePerHour')
  assert.equal(wl.pace.recentRatePerHour, undefined, 'web omits unused internal recentRatePerHour')
  assert.equal(wl.pace.checkedAt, undefined, 'web omits unused internal checkedAt')
  assert.equal(wl.pace.lastChangeAt, undefined, 'web omits unused internal lastChangeAt')
  assert.equal(wl.pace.leaked, undefined)
})

test('reset boundary precision: just before, simultaneous, and just after reset with host and source isolation', () => {
  const mk = (lim: any, series: any) => buildProviderViews({
    parsed: {
      claude: {
        id: 'claude', name: 'Claude', plan: 'Pro', connected: true, fetching: false, unreadable: false, reason: '', readAt: lim.at, source: lim.source || 'orca',
        limits: [{ provider: 'claude', window: 'weekly', label: 'Weekly', minutes: 10080, used: 40, left: 60, at: NOW - 60000, stale: false, source: 'orca', ...lim }],
        money: null
      }
    },
    series,
    accountIds: { claude: 'acct1' },
    now: NOW
  }).providers.find((p: any) => p.id === 'claude').limits

  const remoteCompleteNext = { 'paired-mac|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW, 5, NOW + 7 * DAY)] } }
  const remoteExhausted = { 'paired-mac|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 10000, 100, NOW + 60000)] } }

  // 1. Just before now (resetsAt = NOW - 1000, expired):
  // (a) No newer local point (foreign-host newer complete cycle ignored) -> stale, null pace, never resurrected.
  const beforeStale = mk({ resetsAt: NOW - 1000 }, {
    ...remoteCompleteNext,
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 3 * HOUR, 20, NOW - 1000), pt(NOW - 60000, 40, NOW - 1000)] }
  })
  assert.equal(beforeStale.length, 1)
  assert.equal(beforeStale[0].stale, true)
  assert.equal(beforeStale[0].pace, null)

  // (b) Newer local point still in expired cycle -> withheld.
  const beforeWithheld = mk({ resetsAt: NOW - 1000 }, {
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 10000, 90, NOW - 1000)] }
  })
  assert.deepEqual(beforeWithheld, [])

  // (c) Newer local confirmed complete next cycle (start = NOW >= boundary NOW - 1000) -> adopts new cycle, no stale burn carry-over.
  const beforeNext = mk({ resetsAt: NOW - 1000 }, {
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 3 * HOUR, 80, NOW - 1000), pt(NOW, 5, NOW + 7 * DAY)] }
  })
  assert.equal(beforeNext.length, 1)
  assert.deepEqual([beforeNext[0].left, beforeNext[0].stale, beforeNext[0].pace, beforeNext[0].resetsAt], [95, false, null, NOW + 7 * DAY])

  // 2. Simultaneous with now (resetsAt === NOW):
  // (a) Newer local point at exact reset -> withheld.
  const exactWithheld = mk({ resetsAt: NOW }, {
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 10000, 95, NOW)] }
  })
  assert.deepEqual(exactWithheld, [])

  // (b) Newer local confirmed complete next cycle starting at NOW (start === boundary === at) -> adopts new cycle.
  const exactNext = mk({ resetsAt: NOW }, {
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 60000, 40, NOW), pt(NOW, 3, NOW + 7 * DAY)] }
  })
  assert.equal(exactNext.length, 1)
  assert.deepEqual([exactNext[0].left, exactNext[0].stale, exactNext[0].pace, exactNext[0].resetsAt], [97, false, null, NOW + 7 * DAY])

  // 3. Just after now (resetsAt = NOW + 60000, active):
  // (a) Same-cycle non-exhausted local history + foreign-host 100% exhaustion -> live reading stays authoritative, foreign ignored.
  const afterActive = mk({ resetsAt: NOW + 60000 }, {
    ...remoteExhausted,
    'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 3 * HOUR, 20, NOW + 60000), pt(NOW - 10000, 45, NOW + 60000)] }
  })
  assert.equal(afterActive.length, 1)
  assert.deepEqual([afterActive[0].left, afterActive[0].stale], [60, false])

  // (b) Same-cycle newer local 100% exhaustion -> adopted for orca source, ignored for agy source.
  const localExSeries = { 'local|claude|acct1|weekly': { windowMinutes: 10080, points: [pt(NOW - 10000, 100, NOW + 60000)] } }
  const afterOrcaEx = mk({ resetsAt: NOW + 60000, source: 'orca' }, localExSeries)
  assert.equal(afterOrcaEx.length, 1)
  assert.deepEqual([afterOrcaEx[0].left, afterOrcaEx[0].stale, afterOrcaEx[0].pace?.basis], [0, false, 'exhausted'])
  const afterAgyEx = mk({ resetsAt: NOW + 60000, source: 'agy' }, localExSeries)
  assert.equal(afterAgyEx.length, 1)
  assert.deepEqual([afterAgyEx[0].left, afterAgyEx[0].stale, afterAgyEx[0].pace], [60, false, null])
})

test('computeEvenBudget: computes exact un-clamped even-pace delta and allowed rate, hiding untrustworthy states', () => {
  // 5h window, 2h remaining, 30% left -> even=40%, delta=-10%p, allowed=15%p/h (works with zero history).
  const b = computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW })!
  assert.ok(b)
  assert.ok(Math.abs(b.evenLeft - 40) < 0.001)
  assert.ok(Math.abs(b.deltaPct - (-10)) < 0.001)
  assert.ok(Math.abs(b.allowedPerHour - 15) < 0.001)

  // Near-boundary check: must NOT reuse uEvenLeft's clamped 0.5..99.5 marker coordinate!
  // 5h window with 0.01h (36s) remaining -> exact evenLeft = 0.2%, so 1% left -> delta = +0.8%p (not +0.5%p).
  const bEdge = computeEvenBudget({ window: 'session', minutes: 300, left: 1, resetsAt: NOW + 0.01 * HOUR, stale: false }, { now: NOW })!
  assert.ok(bEdge)
  assert.ok(Math.abs(bEdge.evenLeft - 0.2) < 0.001)
  assert.ok(Math.abs(bEdge.deltaPct - 0.8) < 0.001)

  // Hidden on stale, unreadable, fetching, notStarted, reset reached/past/unknown, H > W, or unknown window length.
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW + 2 * HOUR, stale: true }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW, unreadable: true }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW, fetching: true }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 100, resetsAt: NOW + 5 * HOUR, notStarted: true, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW - 1000, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: null, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: 30, resetsAt: NOW + 6 * HOUR, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'monthly', minutes: null, left: 50, resetsAt: NOW + 10 * DAY, stale: false }, { now: NOW }), null)
  assert.equal(computeEvenBudget({ window: 'custom', minutes: null, left: 50, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW }), null)

  // Exact 0% left gives allowedPerHour = 0 without throwing; tiny 0.4% gives positive allowed rate.
  const bZero = computeEvenBudget({ window: 'session', minutes: 300, left: 0, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW })!
  assert.equal(bZero.allowedPerHour, 0)
  assert.ok(Math.abs(bZero.deltaPct - (-40)) < 0.001)

  // Non-numeric / null left must return null (never coerce Number(null) -> 0!).
  assert.equal(computeEvenBudget({ window: 'session', minutes: 300, left: null as any, resetsAt: NOW + 2 * HOUR, stale: false }, { now: NOW }), null)
})

test('pace: short-interval (<15m/<30m) rapid surges warn without false safe or fake ETA, with weak-spike and control cases', () => {
  const MIN = 60000
  // Review counterexample 1a (session-burst): 5h window, 110m left, -180/-95/-10/0m = 10/11/12/50% -> surge warning!
  const reset5h = NOW + 110 * MIN
  const sessionBurst = computePace(
    [pt(NOW - 180 * MIN, 10, reset5h), pt(NOW - 95 * MIN, 11, reset5h), pt(NOW - 10 * MIN, 12, reset5h), pt(NOW, 50, reset5h)],
    { now: NOW, resetsAt: reset5h, left: 50, windowMinutes: 300, at: NOW }
  )!
  assert.ok(sessionBurst)
  assert.equal(sessionBurst.runsOut, true)
  assert.equal(sessionBurst.basis, 'surge')
  assert.equal(sessionBurst.hoursLeft, null, 'short surge warns without overconfident exact ETA')
  assert.equal(sessionBurst.surgeDeltaPct, 38)

  // Review counterexample 1b (weekly-burst): weekly window, 360m (6h) left, -720/-420/-120/-10/0m = 10/11/12/13/23% -> surge warning!
  const resetWk = NOW + 360 * MIN
  const weeklyBurst = computePace(
    [pt(NOW - 720 * MIN, 10, resetWk), pt(NOW - 420 * MIN, 11, resetWk), pt(NOW - 120 * MIN, 12, resetWk), pt(NOW - 10 * MIN, 13, resetWk), pt(NOW, 23, resetWk)],
    { now: NOW, resetsAt: resetWk, left: 77, windowMinutes: 10080, at: NOW }
  )!
  assert.ok(weeklyBurst)
  assert.equal(weeklyBurst.runsOut, true)
  assert.equal(weeklyBurst.basis, 'surge')
  assert.equal(weeklyBurst.hoursLeft, null)

  // Weak/brief instantaneous spike (+4%p in 2m) -> withhold reassurance (null), neither safe nor confirmed exhaustion.
  const weakSpike = computePace(
    [pt(NOW - 180 * MIN, 10, reset5h), pt(NOW - 95 * MIN, 11, reset5h), pt(NOW - 2 * MIN, 12, reset5h), pt(NOW, 16, reset5h)],
    { now: NOW, resetsAt: reset5h, left: 84, windowMinutes: 300, at: NOW }
  )
  assert.equal(weakSpike, null, 'weak brief spike must return null (checking), not safe or confirmed ETA')

  // Control 1 (small noise): +2%p in last 10m stays safe on slow burn.
  const smallNoise = computePace(
    [pt(NOW - 180 * MIN, 10, reset5h), pt(NOW - 95 * MIN, 11, reset5h), pt(NOW - 10 * MIN, 12, reset5h), pt(NOW, 14, reset5h)],
    { now: NOW, resetsAt: reset5h, left: 86, windowMinutes: 300, at: NOW }
  )!
  assert.equal(smallNoise.runsOut, false)
  assert.equal(smallNoise.basis, 'safe')

  // Control 2 (safe despite short surge): +10%p in 10m = 60%/h, but 80% left with only 30m to reset (80/60=1.33h > 0.5h) -> safe.
  const resetSoon = NOW + 30 * MIN
  const safeSurge = computePace(
    [pt(NOW - 180 * MIN, 8, resetSoon), pt(NOW - 95 * MIN, 9, resetSoon), pt(NOW - 10 * MIN, 10, resetSoon), pt(NOW, 20, resetSoon)],
    { now: NOW, resetsAt: resetSoon, left: 80, windowMinutes: 300, at: NOW }
  )!
  assert.equal(safeSurge.runsOut, false)
  assert.equal(safeSurge.basis, 'safe')

  // Edge 1 (live-45s): sub-minute live jump from 12% -> 73% at 45s after last history point must NOT say safe!
  const live45 = computePace(
    [pt(NOW - 180 * MIN, 10, reset5h), pt(NOW - 95 * MIN, 11, reset5h), pt(NOW - 45000, 12, reset5h)],
    { now: NOW, resetsAt: reset5h, left: 27, windowMinutes: 300, at: NOW }
  )
  assert.ok(live45 === null || live45.runsOut === true, '45s live jump to 73% must never reassure safe')

  // Edge 2 (live-down-45s): sub-minute live reset drop from 80% -> 2% at 45s cuts prior cycle (returns null, not safe!).
  const liveDown45 = computePace(
    [pt(NOW - 120 * MIN, 19, reset5h), pt(NOW - 60 * MIN, 32, reset5h), pt(NOW - 45000, 80, reset5h)],
    { now: NOW, resetsAt: reset5h, left: 98, windowMinutes: 300, at: NOW }
  )
  assert.equal(liveDown45, null, '45s live reset drop must cut prior cycle')

  // Edge 3 (series-length-mismatch): 7d series paired with 5h reading -> rejected (null).
  assert.equal(
    computePace([pt(NOW - 150 * MIN, 8, NOW + 100 * MIN), pt(NOW - 65 * MIN, 9, NOW + 100 * MIN), pt(NOW, 11, NOW + 100 * MIN)], { now: NOW, resetsAt: NOW + 100 * MIN, left: 89, windowMinutes: 300, seriesWindowMinutes: 10080, at: NOW }),
    null
  )

  // Edge 4 (impossible-window): resetsAt 361m > 300m window -> rejected (null).
  assert.equal(
    computePace([pt(NOW - 150 * MIN, 8, NOW + 361 * MIN), pt(NOW - 65 * MIN, 9, NOW + 361 * MIN), pt(NOW, 11, NOW + 361 * MIN)], { now: NOW, resetsAt: NOW + 361 * MIN, left: 89, windowMinutes: 300, at: NOW }),
    null
  )

  // Edge 5 (old-reading-vs-now): 90m-old reading at 20%/h with 50% left and 75m to reset -> projected left 20% < 25% needed -> null (never safe!).
  const aged = computePace(
    [pt(NOW - 210 * MIN, 10, NOW + 75 * MIN), pt(NOW - 150 * MIN, 30, NOW + 75 * MIN), pt(NOW - 90 * MIN, 50, NOW + 75 * MIN)],
    { now: NOW, resetsAt: NOW + 75 * MIN, left: 50, windowMinutes: 300, at: NOW - 90 * MIN }
  )
  assert.equal(aged, null, '90m-old reading must not claim safe when extrapolated current remaining would fail')

  // Edge 6 (session-multiple-jumps): 5h window, 111m left, multiple short jumps (+24%p in 13m) -> surge warning, never safe!
  const reset111 = NOW + 111 * MIN
  const sessMulti = computePace(
    [pt(NOW - 179 * MIN, 11, reset111), pt(NOW - 91 * MIN, 12, reset111), pt(NOW - 13 * MIN, 13, reset111), pt(NOW - 8 * MIN, 21, reset111), pt(NOW - 4 * MIN, 29, reset111), pt(NOW - 1 * MIN, 36, reset111)],
    { now: NOW, resetsAt: reset111, left: 63, windowMinutes: 300, at: NOW }
  )!
  assert.ok(sessMulti)
  assert.equal(sessMulti.runsOut, true)
  assert.equal(sessMulti.basis, 'surge')

  // Edge 7 (weekly-multiple-jumps): weekly, 24h left, +4%p in last 19m (<30m) -> weak spike -> null (never safe!).
  const reset24h = NOW + 24 * HOUR
  const wkMulti = computePace(
    [pt(NOW - 1380 * MIN, 31, reset24h), pt(NOW - 1020 * MIN, 32, reset24h), pt(NOW - 660 * MIN, 33, reset24h), pt(NOW - 300 * MIN, 34, reset24h), pt(NOW - 19 * MIN, 35, reset24h), pt(NOW - 10 * MIN, 37, reset24h), pt(NOW - 1 * MIN, 39, reset24h)],
    { now: NOW, resetsAt: reset24h, left: 61, windowMinutes: 10080, at: NOW }
  )
  assert.equal(wkMulti, null, 'weekly short multi-jump must withhold safe instead of reassuring')

  // Edge 8 (live-down-fast): 30s drop from 96% -> 4% cuts prior cycle -> null!
  const reset170 = NOW + 170 * MIN
  assert.equal(
    computePace([pt(NOW - 120 * MIN, 31, reset170), pt(NOW - 60 * MIN, 48, reset170), pt(NOW - 30000, 96, reset170)], { now: NOW, resetsAt: reset170, left: 96, windowMinutes: 300, at: NOW }),
    null
  )

  // Edge 9 (weekly-missing-reset): points with null resetsAt are not connected to a known reset cycle -> null!
  const reset10h = NOW + 600 * MIN
  assert.equal(
    computePace([pt(NOW - 720 * MIN, 9, null), pt(NOW - 480 * MIN, 10, null), pt(NOW - 240 * MIN, 11, null), pt(NOW, 12, reset10h)], { now: NOW, resetsAt: reset10h, left: 88, windowMinutes: 10080, at: NOW }),
    null
  )

  // Edge 10 (weekly-sparse-pause & agy-no-history-cycle): 22h paused 2-point history and 0-point null history do NOT emit cycle warnings!
  assert.equal(
    computePace([pt(NOW - 1380 * MIN, 40, NOW + 7200 * MIN), pt(NOW - 60 * MIN, 41, NOW + 7200 * MIN)], { now: NOW, resetsAt: NOW + 7200 * MIN, left: 59, windowMinutes: 10080, at: NOW }),
    null
  )
  assert.equal(
    computePace(null, { now: NOW, resetsAt: NOW + 3 * HOUR, left: 15, windowMinutes: 300, at: NOW }),
    null
  )
})

test('followup pace: sub-minute continuous rise, newer local 100% exhaustion reconciliation, and order-independent surge priority', async () => {
  const MIN = 60000
  const reset105 = NOW + 105 * MIN

  // 1. fast-under-minute (51s continuous rise 24->26->28->31%) withholds safe just like 69s control,
  //    while single <=2%p sub-minute rounding noise still stays safe!
  const underMin = computePace(
    [pt(NOW - 183 * MIN, 19, reset105), pt(NOW - 89 * MIN, 22, reset105), pt(NOW - 51000, 24, reset105), pt(NOW - 33000, 26, reset105), pt(NOW - 15000, 28, reset105)],
    { now: NOW, resetsAt: reset105, left: 69, windowMinutes: 300, at: NOW }
  )
  assert.equal(underMin, null, '51s continuous +7%p rise must not claim safe')
  const overMin = computePace(
    [pt(NOW - 183 * MIN, 19, reset105), pt(NOW - 89 * MIN, 22, reset105), pt(NOW - 69000, 24, reset105), pt(NOW - 33000, 26, reset105), pt(NOW - 15000, 28, reset105)],
    { now: NOW, resetsAt: reset105, left: 69, windowMinutes: 300, at: NOW }
  )
  assert.equal(overMin, null, '69s control also withholds safe')
  const tinyJitter = computePace(
    [pt(NOW - 183 * MIN, 19, reset105), pt(NOW - 89 * MIN, 20, reset105), pt(NOW - 40000, 21, reset105)],
    { now: NOW, resetsAt: reset105, left: 78, windowMinutes: 300, at: NOW }
  )!
  assert.equal(tinyJitter.basis, 'safe', 'single +1%p sub-minute rounding noise stays safe')

  // 2. newer-exhausted: older 98% snapshot (1m ago) reconciled with strictly newer same-host/account/window/reset
  //    local 100% observation -> exhausted (0%) across provider, web, flat and remaining-usage.json!
  const reset7 = NOW + 7 * MIN
  const mkAcc = (id: string | null) => ({ accounts: id ? [{ id }] : [], activeAccountId: id })
  const uNewer = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {
      'local|claude|c|session': { windowMinutes: 300, points: [pt(NOW - 227 * MIN, 80, reset7), pt(NOW - 115 * MIN, 83, reset7), pt(NOW - 65 * MIN, 89, reset7), pt(NOW - 1 * MIN, 98, reset7), pt(NOW, 100, reset7)] }
    } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc(null),
      rateLimits: { claude: { provider: 'claude', status: 'ok', updatedAt: NOW - MIN, usageMetadata: { readingAccount: { accountId: 'c' } }, session: { usedPercent: 98, windowMinutes: 300, resetsAt: reset7 } } }
    }) })
  }).limitsOnly()
  const cl = uNewer.providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.limits[0].left, 0)
  assert.equal(cl.limits[0].pace?.basis, 'exhausted')
  assert.equal(buildRemainingUsage(uNewer, { now: NOW }).sources.claude_subscription.remaining_percent, 0)

  // Guard: future point (> now) or different cycle/host must NOT overwrite older 98%!
  const uFuture = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {
      'local|claude|c|session': { windowMinutes: 300, points: [pt(NOW - 60 * MIN, 90, reset7), pt(NOW + 2 * MIN, 100, reset7)] }
    } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc(null),
      rateLimits: { claude: { provider: 'claude', status: 'ok', updatedAt: NOW - MIN, usageMetadata: { readingAccount: { accountId: 'c' } }, session: { usedPercent: 98, windowMinutes: 300, resetsAt: reset7 } } }
    }) })
  }).limitsOnly()
  assert.equal(uFuture.providers.find((p: any) => p.id === 'claude').limits[0].left, 2, 'future history point must be ignored')

  // 3. surge-with-unknown-weekly: uIsSurging returns strict boolean so surging 5h beats null-pace weekly in ANY order!
  const ctx: any = vm.createContext({
    BotState: { i18n: { load(_: any, d: any) { ctx.dict = d } } },
    I18: { lang: 'en', bind: (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]: any) => [k, ctx.dict[v]])), number: (n: number, o: any) => n.toLocaleString('en', o), t: (k: string) => ctx.dict[k] },
    $: () => null, document: { addEventListener() {} }, safe: String, prefsNow: {}
  })
  for (const f of ['lang-en.js', 'panel-usage.js']) vm.runInContext(readFileSync(new URL('./' + f, import.meta.url), 'utf8'), ctx)
  const limSession = { provider: 'claude', window: 'session', pool: 'primary', left: 58, resetsAt: reset105, stale: false, pace: { runsOut: true, exhausted: false, hoursLeft: null, basis: 'surge' } }
  const limWeekly = { provider: 'claude', window: 'weekly', pool: 'primary', left: 23, resetsAt: NOW + 1740 * MIN, stale: false, pace: null }
  assert.equal(ctx.uIsSurging(limWeekly, NOW), false, 'uIsSurging must return boolean false, never undefined')
  assert.equal(ctx.uTightestLimit({ id: 'claude', limits: [limSession, limWeekly] }, NOW).window, 'session')
  assert.equal(ctx.uTightestLimit({ id: 'claude', limits: [limWeekly, limSession] }, NOW).window, 'session')
})
