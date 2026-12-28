// changes-chrome.test.ts goes on: one project in groups, with a map that is turned and reading that fails.
import { B, inBrowser, T } from './changes-page.ts'

inBrowser([
  `two projects in groups: the settings are opened > All projects tab > the tab beside > a bot is pointed at > 1000 px wide > turned back with the arrow keys`,
  `one project in groups: a bot in the middle is pressed (140 ms) > a bot goes to another group > ${T} (60 ms) > Fit (20 ms) > a worker starts > the first bot is pressed (60 ms) > the details are closed > hidden for a moment (60 ms) > Project areas (20 ms) > Group circles`,
  `one project in groups: workers say something > reading fails (140 ms) > hidden for half an hour > reading works again > ${T} (500 ms) > ${B} > a bot gets a long name`
])
