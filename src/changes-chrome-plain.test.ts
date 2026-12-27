// changes-chrome.test.ts goes on: bots without projects at 2128, orbits, a card put aside, and a panel that is opened again.
import { inBrowser } from './changes-page.ts'

inBrowser([
  `14 bots without projects: 2128 px wide > the last bot is pressed > the first bot is pressed (60 ms) > a bot comes that the file does not name > the details are closed (60 ms) > Map layout > a card is put aside (60 ms) > 720 px high`,
  `14 bots without projects: 2128 px wide (60 ms) > the last bot leaves (20 ms) > Theme > hidden, and shown in another window > opened again: the first read fails, the next works, with a saved map > opened again: the first read fails, the next works, without a saved map`
])
