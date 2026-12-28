import { assert, test } from 'orca/testing'
import { computePace, evenPaceLeft, HOUR } from './usage-pace.mjs'
import { seriesPointsFor } from './usage-agents.mjs'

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
