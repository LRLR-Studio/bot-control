// A bot begins to work: its line leaves, and the card changes as the line lands, never before; with no message it changes at
// once (panel-arrival.js). Real frames in headless Chrome; what Orca says and when is played by the test.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, withPanel } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'no Chrome' }, none = (e: string[]) => assert.deepEqual(e, [])
const DEV = 'id-harbor-boat', GIFT = 'id-harbor-gift', PR = 'id-harbor-cargo', CREW = 'id-harbor-crew', MGR = 'id-harbor-mgr', HELPER = 'id-harbor-helper', LAN = 'id-meadow-lan', LEAD = 'id-lead'
const FRAME = 40 // two frames, and a little; on a busy Mac frames come late, then drawn frames are counted: at most one without it
// In the page: Orca's side (say, write, find) and a record of every frame.
const PLAY = `(() => {
  const PLAYED = window.PLAYED = { t0: performance.now(), log: [], frames: [], reads: 0, wait: 150, box: [], n: 0 }, now = () => performance.now() - PLAYED.t0
  const pulse = window.botControlMap?.pulse; if(pulse) botControlMap.pulse = (a, b, s, m, shine) => { const l = pulse(a, b, s, m, shine); PLAYED.log.push({ k: shine ? 'shine' : 'line', b, at: now(), start: (s || performance.now()) - PLAYED.t0, lands: typeof l === 'number' ? l - PLAYED.t0 : l }); return l }
  const live = x => { Object.assign(__snap, x); __live({ mode: 'files', label: 'Live', ...x }) }
  // A bot's chat works (Orca's event), and later rests.
  PLAYED.say = (b, on = true) => { const p = __snap.panes.find(p => p[0] === b); p[2] = on; PLAYED.log.push({ k: on ? 'signal' : 'rest', b, at: now() }); __on['agent.status.changed']({ paneKey: p[1], state: on ? 'working' : 'done' }) }
  PLAYED.msg = (a, b, ago = 1000, kind = 2) => ({ id: 'n' + ++PLAYED.n, a, b, kind, time: Date.now() - ago, title: 'News ' + PLAYED.n, waiting: false, inferred: false, answered: 0 })
  PLAYED.write = (...m) => PLAYED.box.push(...m)                                     // in Orca's file, not noticed yet
  PLAYED.find = () => { if (!PLAYED.box.length) return; const f = [...PLAYED.box.splice(0), ...__snap.flows]; live({ flows: f }) } // the worker posts it
  PLAYED.live = live
  window.__messages = async a => { PLAYED.reads++; await new Promise(r => setTimeout(r, PLAYED.wait)); PLAYED.find(); return { changed: false, live: true } }
  const words = b => map.hidden ? document.querySelector('[data-row="' + b + '"]').textContent : map.querySelector('.node[data-bot="' + b + '"] .cr3').textContent
  ;(function frame() { const on = map.hidden ? [...document.querySelectorAll('.bl-dot.bl-on')].map(e=>e.closest('[data-row]').dataset.row) : [...map.querySelectorAll('.node.active')].map(e => e.dataset.bot), shownTab = (document.querySelector('#sum-map b')?.textContent || 0) * 1
    PLAYED.frames.push({ at: now(), on, shownTab, state: botControlState.activeBots.slice(), chats: botControlState.runningNow.chats, comets: window.botControlMap?.state.comets||0, words: Object.fromEntries(on.map(b => [b, words(b)])) }); requestAnimationFrame(frame) })()
  return 0 })()`
const snap = () => {
  const s: any = team(Date.now())
  s.panes = s.bots.map((b: string) => [b, 'pane-' + b, false, 'Home', 'tok-' + b]); s.busy = []; s.busyChats = {}
  // Every pair used below has talked before, so its line is there.
  const old = (a: string, b: string, i: number) => ({ id: 'o' + i, a, b, kind: 2, time: Date.now() - 1800000, title: 'Old', waiting: false, inferred: false, answered: 0 })
  s.flows = [[MGR, DEV], [MGR, GIFT], [MGR, PR], [MGR, CREW], [MGR, HELPER], [GIFT, DEV], [PR, DEV], ['ME', MGR], ['ME', DEV], [LEAD, LAN], [LEAD, MGR]].map(([a, b], i) => old(a, b, i))
  return s
}
const start = async (p: any, o: any = {}, s: any = snap()) => { await p.boot(s, { width: 1600, height: 900, motion: true, ...o }); await sleep(300); await p.evalJs(PLAY) }
const js = (p: any, code: string) => p.evalJs(`(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); ${code}; return 0 })()`, 60000)
const got = (p: any) => p.evalJs('({ log: PLAYED.log, frames: PLAYED.frames, reads: PLAYED.reads })')
const first = (r: any, b: string) => r.frames.find((f: any) => f.on.includes(b))?.at ?? null
const ev = (r: any, k: string, b: string) => r.log.find((e: any) => e.k === k && e.b === b)
// In every frame the card, the count on the tab, the lists and the header's number say the same.
const agree = (r: any) => { for (const f of r.frames) { const harbor = f.on.filter((b: string) => !b.startsWith('id-meadow')); assert.deepEqual([...f.on].sort(), [...f.state].sort(), 'cards and state at ' + f.at); assert.equal(f.shownTab, harbor.filter((b: string) => b.startsWith('id-harbor')).length, 'the count at ' + f.at); assert.equal(f.chats, f.on.length, 'the lists at ' + f.at) } }
const lands = (r: any, b: string, what = b) => { const l = ev(r, 'line', b), c = first(r, b); assert.ok(l && l.lands > 0, what + ': a line'); assert.ok(c != null, what + ': the card changed'); const late = r.frames.filter((f: any) => f.at > l.lands && f.at < c).length; assert.ok(c >= l.lands - 1 && (late <= 1 || c - l.lands <= FRAME), `${what}: line lands ${l.lands.toFixed(0)}, card ${c.toFixed(0)}, ${late} frames without it`); return { signal: ev(r, 'signal', b).at, leaves: l.start, lands: l.lands, card: c } }
const say = (name: string, v: any) => { if ((globalThis as any).process?.env?.ARRIVAL_LOG) console.log('ARRIVAL ' + name + ' ' + JSON.stringify(v, (_, x) => typeof x === 'number' ? Math.round(x) : x)) }

test('arrival: the message is found with the signal, the card changes as its line lands; without a message at once', opt, () => withPanel('arrive-', none, async p => {
  await start(p)
  await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(1300); PLAYED.say('${GIFT}'); await wait(700)`)
  const r = await got(p); say('with', lands(r, DEV)); agree(r)
  assert.ok(first(r, DEV)! - ev(r, 'signal', DEV).at < 1100, 'soon all the same')
  const d = first(r, GIFT)! - ev(r, 'signal', GIFT).at; say('no message', { signal: 0, card: d }); assert.ok(d < 400, 'no message: after ' + d); assert.equal(ev(r, 'line', GIFT), undefined)
  assert.equal(r.reads, 2, 'one light read for each start')
}))

test('arrival: the message first (landed, or still on its way), and 0.2, 1, 5 and 30 seconds late', opt, () => withPanel('arrive-order-', none, async p => {
  await start(p)
  await js(p, `const at = (ms, f) => setTimeout(f, ms), m = (b, ago) => PLAYED.msg('${MGR}', b, ago)
    PLAYED.write(m('${DEV}', 900)); PLAYED.find(); at(1500, () => PLAYED.say('${DEV}'))                       // landed before the signal
    at(200, () => { PLAYED.write(m('${GIFT}', 900)); PLAYED.find() }); at(500, () => PLAYED.say('${GIFT}'))       // on its way at the signal
    at(2500, () => PLAYED.say('${PR}')); at(2700, () => { PLAYED.write(m('${PR}', 1200)); PLAYED.find() })      // 0.2 s
    at(4000, () => PLAYED.say('${CREW}')); at(5000, () => { PLAYED.write(m('${CREW}', 2000)); PLAYED.find() })  // 1 s
    at(4100, () => PLAYED.say('${HELPER}')); at(9100, () => { PLAYED.write(m('${HELPER}', 6000)); PLAYED.find() })    // 5 s
    at(1000, () => PLAYED.say('${MGR}')); at(31000, () => { PLAYED.write(PLAYED.msg('${LEAD}', '${MGR}', 31000)); PLAYED.find() }) // 30 s
    await wait(32500)`)
  const r = await got(p); agree(r)
  const dev = first(r, DEV)! - ev(r, 'signal', DEV).at; say('first, landed', { signal: 0, lands: ev(r, 'line', DEV).lands - ev(r, 'signal', DEV).at, card: dev }); assert.ok(dev <= FRAME, 'its line had landed: at once, not after ' + dev)
  say('first, on its way', lands(r, GIFT)); say('0.2 s', lands(r, PR))
  for (const [b, name] of [[CREW, '1 s'], [HELPER, '5 s'], [MGR, '30 s']]) {
    const d = first(r, b)! - ev(r, 'signal', b).at; assert.ok(d < 400, name + ': the card does not wait, ' + d)
    assert.ok(ev(r, 'shine', b), name + ': the late message shines on the card'); assert.equal(ev(r, 'line', b), undefined, name + ': and does not fly after the fact'); say(name, { signal: 0, card: d, shine: ev(r, 'shine', b).at - ev(r, 'signal', b).at })
  }
}))

test('arrival: a bot already working, many to one, one to many, across the tabs, and a chain', opt, () => withPanel('arrive-many-', none, async p => {
  await start(p)
  await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${DEV}'), PLAYED.msg('${GIFT}', '${DEV}'), PLAYED.msg('${PR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(1500)
    PLAYED.write(PLAYED.msg('${MGR}', '${DEV}', -1)); PLAYED.find(); await wait(1000)                          // it works already
    PLAYED.write(PLAYED.msg('${MGR}', '${GIFT}'), PLAYED.msg('${MGR}', '${PR}'), PLAYED.msg('${MGR}', '${CREW}')); for (const b of ['${GIFT}', '${PR}', '${CREW}']) PLAYED.say(b); await wait(1600)
    PLAYED.write(PLAYED.msg('${LEAD}', '${LAN}')); PLAYED.say('${LAN}'); await wait(1500)                       // the other tab
    PLAYED.write(PLAYED.msg('${LEAD}', '${MGR}', 2000), PLAYED.msg('${MGR}', '${HELPER}', 1000)); PLAYED.say('${MGR}'); PLAYED.say('${HELPER}'); await wait(2500)`)
  const r = await got(p); agree(r)
  say('many to one', lands(r, DEV)); const l = r.log.filter((e: any) => e.k === 'line' && e.b === DEV); assert.equal(l.length, 4); assert.ok(first(r, DEV)! < l[1].lands + FRAME, 'the first to land lights it')
  assert.ok(r.frames.filter((f: any) => f.at > first(r, DEV)!).every((f: any) => f.on.includes(DEV)), 'working already: the card stays as it is')
  for (const b of [GIFT, PR, CREW]) say('one to many ' + b, lands(r, b))
  say('other tab', lands(r, LAN)); say('chain 1', lands(r, MGR)); say('chain 2', lands(r, HELPER))
}))

test('arrival: what Sam says, what Sam answers, and a decision for Sam', opt, () => withPanel('arrive-me-', none, async p => {
  await start(p, {}, (() => { const s = snap(); s.items = [item(DEV, 5, 'needs_you', 'Pick a name', { updatedAt: Date.now(), options: [{ prompt: 'Which?', options: ['a', 'b'], recommended: 0 }] }, 'Which?')]; return s })())
  await js(p, `PLAYED.say('${MGR}'); const said = PLAYED.msg('ME', '${MGR}', -40, 4); await wait(1500); PLAYED.write(said); PLAYED.find(); await wait(300) // its transcript can be read only later
    PLAYED.write(PLAYED.msg('ME', '${DEV}', 40, 4)); PLAYED.say('${DEV}'); await wait(1500)                  // known in time all the same
    PLAYED.write(PLAYED.msg('ME', '${DEV}', -900, 4)); await wait(1000); PLAYED.find(); await wait(300)      // said to a bot that works already
    PLAYED.say('${PR}'); await wait(500)                                                                   // with a button: Orca gives no message to draw
   
    PLAYED.items = __snap.items.concat([${JSON.stringify(item(GIFT, 6, 'needs_you', 'Go?', { updatedAt: Date.now(), options: [{ prompt: 'Go?', options: ['y', 'n'], recommended: 0 }] }, 'Go?'))}])
    PLAYED.asked = performance.now(); PLAYED.live({ items: PLAYED.items }); PLAYED.dec = map.querySelector('.me-d').textContent; await wait(300)`)
  const r = await got(p); agree(r); { const d = first(r, MGR)! - ev(r, 'signal', MGR).at; say('Sam says', { signal: 0, card: d, shine: ev(r, 'shine', MGR).at - ev(r, 'signal', MGR).at }); assert.ok(d < 400); assert.equal(ev(r, 'line', MGR), undefined) } assert.equal(r.log.filter((e: any) => e.k === 'line' && e.b === DEV).length, 2); say('Sam answers', lands(r, DEV)); assert.ok(first(r, PR)! - ev(r, 'signal', PR).at < 400, 'a button answer has no line: at once')
  assert.match(await p.evalJs('PLAYED.dec'), /^2 decisions waiting/, 'a decision waits for no line')
}))

test('arrival: over before the line lands, a tab left, the page hidden and back, a read that never ends: no card stays off, none stays on', opt, () => withPanel('arrive-edge-', none, async p => {
  await start(p)
  await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(400); PLAYED.say('${DEV}', false); await wait(1200)`)
  let r = await got(p); agree(r); assert.equal(first(r, DEV), null, 'it rests again: the card says so'); assert.ok(ev(r, 'line', DEV), 'its line flew all the same')
  // Again, and off and on while the line flies.
  await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${GIFT}')); PLAYED.say('${GIFT}'); await wait(300); PLAYED.say('${GIFT}', false); await wait(80); PLAYED.say('${GIFT}'); await wait(1200)`)
  r = await got(p); agree(r); lands(r, GIFT)
  // The worker does not answer: the longest wait, then the card changes.
  await js(p, `PLAYED.wait = 4000; PLAYED.say('${PR}'); await wait(1800)`)
  r = await got(p); const d = first(r, PR)! - ev(r, 'signal', PR).at; say('no answer', { signal: 0, card: d }); assert.ok(d >= 1100 && d < 1400, 'the longest wait: ' + d)
  // The Work tab opens while a card waits: its list says it at once with the rest.
  await js(p, `PLAYED.wait = 150; await wait(2600); PLAYED.write(PLAYED.msg('${MGR}', '${CREW}')); PLAYED.say('${CREW}'); await wait(300); tabTo('now'); await wait(1300)`)
  assert.ok((await p.evalJs('botControlState.activeBots')).includes(CREW)); await p.evalJs(`tabTo('map'); 0`)
  // Hidden: nothing is held back or played back afterwards.
  await js(p, `const cs = () => botControlMap.state.comets; await wait(200); document.documentElement.style.display = 'none'; await wait(200); PLAYED.log.length = 0
    PLAYED.write(PLAYED.msg('${MGR}', '${HELPER}', 0), PLAYED.msg('${LEAD}', '${MGR}', 0)); PLAYED.say('${HELPER}'); PLAYED.find(); PLAYED.hiddenOn = 1; PLAYED.write(PLAYED.msg('${LEAD}', '${LAN}', 0)); __snap.flows = [...PLAYED.box.splice(0), ...__snap.flows]; await wait(100)
    document.documentElement.style.display = ''; await wait(120); PLAYED.back = [...map.querySelectorAll('.node.active')].map(e => e.dataset.bot); await wait(900)`)
  r = await got(p); assert.ok((await p.evalJs('PLAYED.back')).includes(HELPER), 'back: the card shows it at once'); assert.equal(r.log.filter((e: any) => e.k === 'line').length, 0, 'and no old line flies')
}))

test('arrival: motion off, the list at 340, polling and a full read under way', opt, () => withPanel('arrive-still-', none, async p => {
  await start(p, { motion: false }); await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(500)`)
  let r = await got(p); assert.ok(first(r, DEV)! - ev(r, 'signal', DEV).at <= FRAME, 'motion off: at once')
  await start(p, { width: 340 }); await js(p, `PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(500)`)
  r = await got(p); assert.ok(first(r, DEV)! - ev(r, 'signal', DEV).at <= FRAME, 'the list: at once'); assert.equal(await p.evalJs('map.hidden'), true)
  await start(p); await js(p, `loading = true; PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(1300); loading = false`)
  say('during a full read', lands(await got(p), DEV))
  await start(p); await js(p, `liveInfo = { mode: 'polling', label: 'Polling' }; window.__messages = async () => { PLAYED.reads++; await wait(300); const f = [...PLAYED.box.splice(0), ...__snap.flows]; return { changed: true, flows: f } }
    PLAYED.write(PLAYED.msg('${MGR}', '${DEV}')); PLAYED.say('${DEV}'); await wait(1600)`)
  r = await got(p); say('polling', lands(r, DEV)); assert.equal(r.reads, 1, 'polling: the one read this signal always asked for, only sooner')
}))
