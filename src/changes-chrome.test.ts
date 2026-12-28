// The table of changes.ts in a real browser, on the whole panel: a few long orders, over what changes.test.ts can not see as well (the tabs, the notices,
// Work, Usage and the details around the map). Every one ends as a page that is opened that way. (60 ms) and the like: the next change comes while that
// one still moves. The changes-chrome-*.test.ts files go on, so that each stays short.
// To play one order alone: CHANGES_PLAY='two projects: the last bot is pressed > Fit' node --test src/changes-chrome.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { chrome, inBrowser, opt } from './changes-page.ts'
import { order, play, page, STARTS } from './changes.ts'

const one = process.env.CHANGES_PLAY
if (one) inBrowser([one], () => false)
else inBrowser([
  `two projects: the first bot is pressed > Bot details > decisions come > Bot details > the decisions are answered`,
  `two projects: there is more than one answer holds (700 ms) > one answer holds all again`,
  `two projects in groups: 1200 px wide (60 ms) > the last bot is pressed (60 ms) > 720 px high > the details are closed (20 ms) > the last tab > workers start at many bots (100 ms) > decisions come > All projects tab (60 ms) > the Work list`,
  `two projects in groups: 1200 px wide (60 ms) > the Work list (60 ms) > a bot comes with its place in the file (60 ms) > back to the bots > 630 px wide (60 ms) > 700 px wide > those two leave (20 ms) > 1200 px wide`
])

// A freshly opened list can have the very same filtering bug. Check the DOM
// against the expected membership too. The map rig has no list DOM.
if (!one) test('once a fault: a bot on another tab appears in this list', opt, async () => {
  const [start, steps] = order('two projects: the tab beside > 340 px wide > a bot comes that the file does not name')
  const c = await chrome('list-tabs-')
  try {
    const { state, fault, played } = await play(c, STARTS[start], steps)
    assert.equal(fault, null)
    assert.equal(played, steps.length)
    const ids = await c.pages[0].evalJs("[...document.querySelectorAll('.bl-project .bl-entry')].map(e=>e.dataset.row)")
    assert.deepEqual(ids.sort(), page(state).seen.sort())
  } finally { await c.close() }
})
