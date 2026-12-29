// The table of changes.ts over the map's files, without a browser: every change after every other, here on one page of bots, in changes-projects.test.ts
// with more projects, and in changes-mixed.test.ts while the last one still moves. After each the screen is the one that is opened that way.
// A failure names the shortest order it comes from:
//   two projects: 340 px wide > back to the bots => cards too many
// To play one order alone: CHANGES_PLAY='two projects: 340 px wide > back to the bots (60 ms) > Fit' node --test src/changes.test.ts
// SRC: another folder with the plugin's files (map-rig.ts).
import assert from 'node:assert/strict'
import test from 'node:test'
import { rig } from './changes-rig.ts'
import { CHANGES, isKnown, KNOWN, mended, ON_PURPOSE, order, PAIRS, play, STARTS, through, WALKS } from './changes.ts'

const one = process.env.CHANGES_PLAY
if (one) test('one order', async () => { const [from, steps] = order(one), { fault } = await play(rig, STARTS[from], steps); assert.equal(fault, null, fault?.what.join('\n')) })
else {
  test('the orders go through the pairs there are', () => { const names = CHANGES.map(c => c.name), last = new Set([...PAIRS].map(p => p.split(' > ')[1])); assert.deepEqual(names.filter(n => !last.has(n)), [], 'never came up'); assert.ok(PAIRS.size > 3300, PAIRS.size + ' pairs') })
  for (const start of ['14 bots without projects', 'one project in groups', 'nobody']) test(`one change after another, ${start}: the screen is the one opened that way`, async () => {
    const steps = WALKS.get(start)!, { faults, looks } = await through(rig, start, steps, isKnown); assert.deepEqual(faults, []); assert.ok(looks > steps.length * .8, looks + ' looks')
  })
  // Faults there were, each with the shortest order that showed it: the long orders above can pass by one of them.
  const T = 'turned with the arrow keys', ONCE = {
    'a partial read is shown before the full answer arrives': 'two projects: there is more than one answer holds (700 ms) > one answer holds all again',
    'the cards jump when the details open': 'two projects in groups: the first bot is pressed',
    'a window made larger leaves cards where they were': 'two projects: a bot in the middle is pressed > a tall window > 2128 px wide',
    'a window made lower leaves cards where they were': 'one project in groups: a tall window > 900 px high',
    'the map does not follow to the next bot': 'one project in groups: 2128 px wide > the last bot is pressed > the first bot is pressed',
    'a newcomer moves to a second circle while its saved details reopen': 'two projects with seats: the first tab > Places > Places > a bot comes with its place in the file > 1200 px wide > the last bot is pressed > 800 px high > the tab beside > opened again: the first read fails, the next works, with a saved map',
    'beside the details, a tab with seats does not follow the window': 'two projects with seats: the last bot is pressed > 2128 px wide',
    'a card changes its size at once while the map turns': `one project in groups: the first bot is pressed > ${T}`,
    'a card that opens from one line jumps to its size while the map turns': '14 bots without projects: a bot gets a long name > a bot comes that the file does not name > a bot in the middle is pressed > 1000 px wide > turned back with the arrow keys',
    'closing settings leaves only the comparison map pointing at a bot': '14 bots without projects: Bot view > 800 px high > the last bot leaves > the settings are opened > Bot view > Map layout > a bot is pointed at > the settings are closed',
    'a name stays readable when the worker and circle limit growth beside settings': 'two projects in groups: the settings are opened > All projects tab > the tab beside > a bot is pointed at > 1000 px wide > turned back with the arrow keys',
    'on a turned map the bot that is pointed at stays small': `one project in groups: a bot is pointed at > ${T}`,
    'near a pressed bot, another layout file brings the whole map back': 'two projects: the last tab > a bot comes that the file does not name > All projects tab > the last bot is pressed > a bot comes with its place in the file',
    'Fit with details open: their bot and who belongs to it are not large any more': 'two projects: the last bot is pressed > Fit',
    'who comes to belong to a pressed or pointed at bot, or no longer does, keeps its size': 'one project in groups: decisions come > the first bot is pressed > the decisions are answered',
    'a decision comes to the bot that is pointed at, and the owner stays small': 'two projects: a bot in the middle is pressed > a bot is pointed at > decisions come',
    'a window made narrower cuts off the card of the pressed bot': 'two projects: the last bot is pressed > 1000 px wide',
    'another layout file after Fit cuts off the card of the pressed bot': 'two projects: the last tab > a bot comes that the file does not name > All projects tab > the last bot is pressed > Fit > a bot comes with its place in the file',
    'in a tab with seats, in a tall window, the cards of one circle do not go back when the details close': 'two projects with seats: the last tab > a tall window > the last bot is pressed > the details are closed',
    'in a tab with seats the card of a newcomer stays under the details': 'two projects with seats: a bot comes that the file does not name > 2128 px wide > the last bot is pressed',
    'in a tab with seats, in a tall window, the card of a newcomer is cut off at the edge': 'two projects with seats: a bot comes that the file does not name > 1000 px wide > the last tab > the last bot is pressed > a worker starts',
    'the same after Fit': 'two projects with seats: a bot comes that the file does not name > 1000 px wide > the last tab > the last bot is pressed > Fit > a worker starts',
    'in a tab with seats, a tall window made higher leaves the circles where they were': 'two projects with seats: a tall window > 720 px high > a bot in the middle is pressed > 800 px high',
    'a panel that was hidden says its data is old': 'two projects: hidden for half an hour, and a worker starts'
  }
  for (const [what, text] of Object.entries(ONCE)) test(`once a fault: ${what}`, async () => { const [from, steps] = order(text), { fault } = await play(rig, STARTS[from], steps, isKnown); assert.equal(fault, null, text + ' => ' + fault?.what.join('; ')) })
  // What is known to go wrong is let through above, and only that. When it is mended this fails: take its line out of KNOWN.
  for (const k of KNOWN.filter(k => !k.browser)) test(`known, not mended yet: ${k.what}`, async () => assert.equal(await mended(rig, k), ''))
  test('what is meant to differ has its reason', () => { for (const p of ON_PURPOSE) assert.ok(p.why.length > 40, p.what) })
}
