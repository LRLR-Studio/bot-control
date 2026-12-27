// The pictures of the plugin's page (images/*.png), taken from the real panel with the made-up team of pictures-team.mjs.
// node tools/pictures.mjs [a picture's name …]   (needs Google Chrome)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import '../src/layout.js'
import { openPanel } from '../src/panel-helper.ts'
import { side } from '../src/setup-helper.ts'
import { bots, layout, NOW, snapshot, usage, ZONE } from './pictures-team.mjs'

const root = new URL('../', import.meta.url), images = new URL('images/', root), only = process.argv.slice(2)
const { version } = JSON.parse(readFileSync(new URL('orca-plugin.json', root), 'utf8'))
const L = globalThis.BotLayout, sleep = ms => new Promise(r => setTimeout(r, ms))
// The team's morning as the worker sends it; ids: only these bots, their projects and what is between them.
function morning(ids = bots.map(b => b.id), art = null) {
  const has = id => id === 'ME' || ids.includes(id), mine = rows => rows.filter(r => has(r[0])), who = bots.filter(b => has(b.id))
  const read = L.read({ ...layout, projects: layout.projects.filter(p => ids.some(id => layout.bots[id].project === p.id)) })
  return { ...snapshot, bots: ids, items: mine(snapshot.items), workers: mine(snapshot.workers), flows: snapshot.flows.filter(f => has(f.a) && has(f.b)), busy: snapshot.busy.filter(has),
    meta: L.classifyBots(who, read), layout: L.view(read, { rev: 'pictures ' + ids.length, art: art ? { owner: 1 } : {} }) }
}
const toMap = () => p.evalJs(`document.getElementById('work-strip').scrollIntoView(); scrollBy(0, -14); 0`)
// The part of the page with every card of the map, in the shape of a picture.
const cards = () => p.evalJs(`(() => { const r = [...document.querySelectorAll('#map .node')].map(n => n.getBoundingClientRect()).filter(r => r.width)
  const x = Math.min(...r.map(r => r.left)), y = Math.min(...r.map(r => r.top)), w = Math.max(...r.map(r => r.right)) - x, h = Math.max(...r.map(r => r.bottom)) - y, width = Math.max(w + 96, (h + 60) * 1.6)
  return { x: x + w / 2 - width / 2, y: y + h / 2 - width / 3.2 + scrollY, width, height: width / 1.6, scale: 1600 / width / devicePixelRatio } })()`)
// width: how wide the panel is, a multiple of 8; every picture is 1600 x 1000. act: what Sam does before it is taken. part: only this part of the page.
const SHOTS = {
  map: { width: 1200 },
  decision: { width: 864, act: async () => { await p.evalJs(`projectTo('cookbook'); 0`); await sleep(300); await p.press('#tab-now', 0, .5, .5); await p.mouse('mouseMoved', 2, 2) } },
  work: { width: 1040, act: async () => { await p.press('#tab-now', 0, .5, .5); await sleep(300); await p.press('[data-act=fold]', 0, .5, .5); await p.mouse('mouseMoved', 2, 2) } },
  hover: { width: 1200, act: () => p.hover('#map .node[data-bot=ios]', .5, .7) },
  usage: { width: 1000, act: () => p.evalJs(`document.body.style.paddingBottom = '200px'; document.getElementById('usage').scrollIntoView(); 0`),
    part: () => p.evalJs(`(() => { const r = document.getElementById('usage').getBoundingClientRect(); return { x: 0, y: Math.max(0, Math.round(r.top + scrollY) + 1), width: innerWidth, height: Math.round(innerWidth * 5 / 8), scale: 1600 / innerWidth / devicePixelRatio } })()`) },
  settings: { width: 1280, form: true, act: async () => { await p.press('#settings', 0, .5, .5); await p.waitFor(`document.querySelector('#set-projects .s-item')`); await p.evalJs(`document.activeElement.blur(); 0`); await p.mouse('mouseMoved', 2, 2) } },
  cover: { width: 1040, height: 700, scale: 1.5, bots: ['lead', 'ios', 'photos', 'store', 'pay', 'support'], act: toMap, part: cards }
}

// What the worker says of the layout file to the settings, from a copy of the team's in a throwaway folder.
const samSvg = readFileSync(new URL('example/sam.svg', root))
const s0 = side({ 'layout.json': layout, 'sam.svg': samSvg }, { bots, ownerName: snapshot.ownerName }), form = await s0.ask('layoutForm'), art = await s0.ask('art')
s0.remove()

mkdirSync(images, { recursive: true })
const p = await openPanel('bc-pictures-')
try {
  await p.send('Emulation.setTimezoneOverride', { timezoneId: ZONE })
  // The team's morning instead of now, standing still, and this version's number.
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const D = Date; Date = class extends D { constructor(...a) { a.length ? super(...a) : super(${NOW}) } static now() { return ${NOW} } }
    let orca; Object.defineProperty(window, 'orca', { get: () => orca, set(o) { const ask = o.plugin.request; o.plugin.request = async (...a) => { const r = await ask(...a); return r?.version ? { ...r, version: '${version}' } : r }; orca = o } }) }` })
  for (const [name, s] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(name)) continue
    const { width, height = width * 5 / 8 } = s
    await p.boot(morning(s.bots, art.art), { width, height, theme: s.theme, usage, all: true, web: false, art: { rev: 'pictures ' + (s.bots ? s.bots.length : bots.length), art: art.art }, ...(s.form ? { script: `window.__side = async () => (${JSON.stringify(form)}); __side.names = ['layoutForm']` } : {}) })
    await p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: s.scale || 1600 / width, mobile: false })
    await p.mouse('mouseMoved', 2, 2); await p.rest(); await sleep(400)
    await s.act?.()
    await sleep(500)
    const errors = await p.evalJs('window.__errors')
    if (errors.length) throw Error(name + ': ' + errors)
    writeFileSync(new URL(name + '.png', images), Buffer.from((await p.send('Page.captureScreenshot', { format: 'png', ...(s.part ? { clip: await s.part() } : {}) })).data, 'base64'))
    console.log(name)
  }
} finally { await p.close() }
