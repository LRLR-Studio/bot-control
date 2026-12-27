// The table of changes.ts in a real browser, on the whole panel: a few long orders, over what changes.test.ts can not see as well (the tabs, the notices,
// Work, Usage and the details around the map). Every one ends as a page that is opened that way. (60 ms) and the like: the next change comes while that
// one still moves. The changes-chrome-*.test.ts files go on, so that each stays short.
// To play one order alone: CHANGES_PLAY='two projects: the last bot is pressed > Fit' node --test src/changes-chrome.test.ts
import { inBrowser } from './changes-page.ts'

const one = process.env.CHANGES_PLAY
if (one) inBrowser([one], () => false)
else inBrowser([
  `two projects in groups: 1200 px wide (60 ms) > the last bot is pressed (60 ms) > 720 px high > the details are closed (20 ms) > the last tab > workers start at many bots (100 ms) > decisions come > All projects tab (60 ms) > the Work list`,
  `two projects in groups: 1200 px wide (60 ms) > the Work list (60 ms) > a bot comes with its place in the file (60 ms) > back to the bots > 630 px wide (60 ms) > 700 px wide > those two leave (20 ms) > 1200 px wide`
])
