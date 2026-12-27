// changes-chrome.test.ts goes on: what only a real browser shows. Faults there were, each with the shortest order that showed it, and the known ones: one
// that is mended fails here, take its line out of KNOWN.
import assert from 'node:assert/strict'
import test from 'node:test'
import { B, chrome, inBrowser, opt, T } from './changes-page.ts'
import { KNOWN, mended } from './changes.ts'

// On a turned map a bot pointed at stayed small when a card of another group stood a little more than 1 px beside it.
inBrowser([`one project in groups: a bot is pointed at (1500 ms)${` > ${T} (1500 ms) > ${B} (1500 ms)`.repeat(3)} > ${T}`])
for (const k of KNOWN.filter(k => k.browser)) test(`in a browser, known, not mended yet: ${k.what}`, opt, async () => { const c = await chrome('bc-known-'); try { assert.equal(await mended(c, k), '') } finally { await c.close() } })
