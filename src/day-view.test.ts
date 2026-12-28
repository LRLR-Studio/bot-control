// The Work timeline, decisions put off and waiting times, pressed for real with 33 made-up bots.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, worker } from './panel-helper.ts'
import { crowd, bots, make, sent } from './choice-fixture.ts'

const H = 3600000, skip = { skip: !hasChrome }
const ON = { timeline: 'on', putOff: 'on', answerTimes: 'on' }
const at = (t: any, x: any) => { Object.assign(t[6], x); return t }
const three = () => [at(make(bots[0], 7), { askedAt: Date.now() - 5 * H, updatedAt: Date.now() - 4 * H }), at(make(bots[1], 8), { updatedAt: Date.now() - 2 * H }), at(make(bots[2], 9), { askedAt: Date.now() - H, updatedAt: Date.now() - H })]
const boot = async (p: any, o: any = {}, prefs: any = ON) => {
  const s = crowd(), now = Date.now()
  s.items = three()
  s.workers = [worker(bots[0], 30), worker(bots[0], 90, 'Completed'), [bots[1], 5, 'No end', 'Stopped', now - 6 * H, '', null, 'started', 'w-x'],
    [bots[2], 6, 'Changed only', 'Failed', now - 9 * H, '', now - 7 * H, 'changed', 'w-y'], [bots[3], 7, 'Waits', 'In progress', now - 3 * H, '', null, '', 'w-z', { wait: now - H }]]
  s.busy = ['extra-3']
  await p.boot(s, { width: 1200, all: true, ...o, stored: { ...(o.keep ? {} : { 'prefs:v1': { ...prefs, ...o.prefs } }) } })
  return s
}
const work = async (p: any) => { await p.press('#tab-now', 0, .5, .5); await p.waitFor('ui.tab==="now"&&!!document.querySelector("#now .tasks")') }
const PO = (n: number, k: string) => `#now li[data-number="${n}"] [data-act=putoff][data-for=${k}]`
const state = `({ dec: st.totalDecisions, off: st.putOff.map(x => x.number), rows: [...document.querySelectorAll('#now .g-needs li.task')].map(x => +x.dataset.number).sort(), cnt: document.querySelector('#now .s-putoff .cnt')?.textContent || '' })`
const show = async (p: any, sel: string) => { await p.evalJs(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center'});0`); await sleep(80) }

test('off by default: Work looks and counts as before', skip, () => withPanel('day-off-', e => assert.deepEqual(e, []), async p => {
  await boot(p, {}, {}); await work(p)
  assert.deepEqual(await p.evalJs(`[document.querySelector('#day-choice').offsetHeight, document.querySelector('#day').offsetHeight, document.querySelectorAll('.po,.wait-l,.s-putoff').length, st.totalDecisions]`), [0, 0, 0, 3])
}))

test('a decision is put off, comes back at once, on time, and for every new question', skip, () => withPanel('day-later-', e => assert.deepEqual(e, []), async p => {
  await boot(p); await work(p)
  const items = await p.evalJs('JSON.stringify(data.items)')
  await show(p, PO(8, 'hour'))
  const [x, y] = await p.hover(PO(8, 'hour'), .5, .5)
  for (let i = 0; i < 3; i++) await p.click(x, y) // a hurried second and third press must not reach what moved up
  await sleep(150)
  let s = await p.evalJs(state)
  assert.deepEqual([s.off.includes(8), s.dec, s.cnt], [true, 2, '1'])
  assert.deepEqual(s.rows, [7, 9])
  assert.deepEqual(await p.evalJs(sent), [])
  assert.equal(await p.evalJs('JSON.stringify(data.items)'), items)
  assert.deepEqual(await p.evalJs(`__reqs.map(r=>r[0]).filter(n=>/answer$|item|chat|worker/i.test(n))`), [])
  // News that does not touch the question leaves it folded.
  await p.evalJs(live({ workers: [worker(bots[2], 3)] })); await sleep(120)
  assert.deepEqual((await p.evalJs(state)).off, [8])
  // By hand: open the fold, bring it back.
  await show(p, '#now .s-putoff .fold'); await p.press('#now .s-putoff .fold', 0, .5, .5); await sleep(350)
  await show(p, '#now .s-putoff [data-act=putback]'); await p.press('#now .s-putoff [data-act=putback]', 0, .5, .5); await sleep(150)
  s = await p.evalJs(state); assert.deepEqual([s.off, s.rows], [[], [7, 8, 9]])
  // By keyboard, until tomorrow at 09:00; the focus goes to where it went.
  await p.evalJs(`document.querySelector('${PO(7, 'tomorrow')}').focus();0`); await p.key('Enter'); await sleep(150)
  assert.equal(await p.evalJs(`document.activeElement.matches('.s-putoff .fold')`), true)
  assert.deepEqual(await p.evalJs(`(()=>{const u=st.putOff[0].until,q=tzParts(u),n=tzParts(Date.now());return [st.putOff[0].number,q.h,q.mi,q.day-n.day]})()`), [7, 9, 0, 1])
  // The same words asked anew, and other words: both show.
  const change = async (n: number, f: string) => { await p.evalJs(`(()=>{const v=JSON.parse(JSON.stringify(data.items));const i=v.find(i=>i[1]===${n});${f};__snap.items=v;__live({items:v});return 0})()`); await sleep(150) }
  await change(7, 'i[6].askedAt+=1000;i[6].updatedAt+=1000')
  assert.deepEqual((await p.evalJs(state)).off, [])
  await show(p, PO(9, 'hour')); await p.press(PO(9, 'hour'), 0, .5, .5); await sleep(120)
  assert.deepEqual((await p.evalJs(state)).off, [9])
  await change(9, 'i[4]="Another one?";i[6].options[0].prompt="Another one?"')
  assert.deepEqual((await p.evalJs(state)).off, [])
  // Without a known time any change of the item brings it back.
  await show(p, PO(8, 'hour')); await p.press(PO(8, 'hour'), 0, .5, .5); await sleep(120)
  assert.deepEqual((await p.evalJs(state)).off, [8])
  await change(8, 'i[6].updatedAt+=1')
  assert.deepEqual((await p.evalJs(state)).off, [])
  // The hour is over.
  await show(p, PO(8, 'hour')); await p.press(PO(8, 'hour'), 0, .5, .5); await sleep(120)
  await p.evalJs(`window.__was=Date.now;Date.now=()=>__was()+3601000;render();0`); await sleep(120)
  assert.deepEqual((await p.evalJs(state)).off, [])
  await p.evalJs('Date.now=__was;render();0')
  // The way an answer goes is the same.
  await show(p, '#now li[data-number="8"] .opt[data-i="1"]'); await p.press('#now li[data-number="8"] .opt[data-i="1"]', 0, .3, .5); await sleep(150)
  assert.deepEqual(await p.evalJs(sent), [[bots[1], 8, 'Choice 2']])
}))

test('it holds after opening the panel again, and what is stored has no words of the question', skip, () => withPanel('day-keep-', e => assert.deepEqual(e, []), async p => {
  const s = crowd(); s.items = three()
  await p.boot(s, { width: 1200, keep: true, script: `;if(!localStorage.getItem('test.prefs:v1'))localStorage.setItem('test.prefs:v1',${JSON.stringify(JSON.stringify(ON))})` })
  await work(p); await show(p, PO(7, 'tomorrow')); await p.press(PO(7, 'tomorrow'), 0, .5, .5); await sleep(200)
  const kept = await p.evalJs(`localStorage.getItem('test.putOff:v1')`)
  assert.equal(JSON.parse(kept).rows.length, 1); assert.doesNotMatch(kept, /Pick|Decision|Choice/)
  await p.load(); await p.waitFor('st?.putOff?.length===1')
  assert.deepEqual(await p.evalJs('[st.totalDecisions, st.putOff[0].number]'), [2, 7])
  await p.evalJs(`choosePref({putOff:'off'});0`); await p.waitFor('st.putOff.length===0')
  assert.equal(await p.evalJs('st.totalDecisions'), 3, 'turned off, everything is as before')
}))

test('waiting times: known, at least, and what an answer took', skip, () => withPanel('day-wait-', e => assert.deepEqual(e, []), async p => {
  await boot(p); await work(p)
  const line = (n: number) => p.evalJs(`document.querySelector('#now li[data-number="${n}"] .wait-l').textContent`)
  assert.deepEqual([await line(7), await line(8)], ['Waiting 5 h', 'Waiting at least 2 h'])
  assert.match(await p.evalJs(`document.querySelector('#now .g-needs .sec-sub').textContent`), /^Longest wait at least 5 h$/)
  const tall = await p.evalJs(`document.querySelector('#now li[data-number="7"]').offsetHeight`)
  await p.evalJs(`syncAnswers({rev:Date.now(),list:[{id:'a1',bot:'${bots[0]}',number:7,q:'Pick?',label:'Choice 1',phase:'sent',at:Date.now()-3*3600000}]});0`); await sleep(120)
  assert.equal(await line(7), 'Answered after 2 h')
  assert.equal(await p.evalJs(`document.querySelector('#now li[data-number="7"]').offsetHeight`), tall)
}))

test('the timeline: 33 bots, news while a row is pressed, focus, details, and back to the list', skip, () => withPanel('day-line-', e => assert.deepEqual(e, []), async p => {
  await boot(p); await work(p)
  await p.press('#day-choice [data-day=timeline]', 0, .5, .5); await p.waitFor('!!document.querySelector("#day .dy-row")')
  assert.deepEqual(await p.evalJs(`[document.querySelectorAll('#day .dy-row').length, document.querySelector('#now').offsetHeight]`), [33, 0])
  const places = `JSON.stringify([...document.querySelectorAll('#day .dy-row')].map(e=>{const r=e.getBoundingClientRect();return [r.top+scrollY,r.height]}))`
  const was = await p.evalJs(places), row = (b: string) => `[data-day-bot="${b}"]`
  // News between pressing and letting go: the press still counts, and no line moves.
  await show(p, row(bots[3])); const [x, y] = await p.hover(row(bots[3]), .4, .5)
  await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
  await p.evalJs(live({ workers: [worker(bots[3], 3), worker('extra-9', 5)], busy: [] })); await sleep(80)
  assert.equal(await p.evalJs(places), was)
  await p.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(150)
  assert.equal(await p.evalJs(`document.querySelector('${row(bots[3])}').getAttribute('aria-expanded')`), 'true')
  assert.ok(await p.evalJs(`document.querySelectorAll('#day .dy-lane').length`) >= 1)
  // The keyboard's place stays through news.
  await p.evalJs(`document.querySelector('${row(bots[0])}').focus();0`)
  await p.evalJs(live({ workers: [worker(bots[0], 2)] })); await sleep(100)
  assert.equal(await p.evalJs('document.activeElement.dataset.dayBot'), bots[0])
  await p.key('Enter'); await sleep(120)
  assert.equal(await p.evalJs(`document.querySelector('${row(bots[0])}').getAttribute('aria-expanded')`), 'true')
  const more = `#day [data-act=bot][data-bot="${bots[0]}"]`
  await show(p, more); await p.press(more, 0, .5, .5); await sleep(200)
  assert.equal(await p.evalJs('ui.selected'), bots[0])
  await p.key('Escape'); await sleep(300)
  await p.evalJs('scrollTo(0,0);0')
  await p.press('#day-choice [data-day=list]', 0, .5, .5); await sleep(150)
  assert.deepEqual(await p.evalJs(`[document.querySelector('#day').offsetHeight, document.querySelectorAll('#now .g-needs li.task').length]`), [0, 3])
  assert.deepEqual(await p.evalJs(sent), [])
}))

test('all languages fit a small panel, and the choices are pressed in the settings', skip, () => withPanel('day-lang-', e => assert.deepEqual(e, []), async p => {
  await boot(p, { width: 360, height: 900 }, {})
  await p.evalJs('openSettings();0'); await sleep(300)
  for (const k of ['timeline', 'putOff', 'answerTimes']) { const q = `[data-pref=${k}][data-v=on]`; await show(p, q); await p.press(q, 0, .5, .5); await p.waitFor(`prefsNow.${k}==='on'`) }
  await p.evalJs('closeDetail();0'); await sleep(300); await work(p)
  const tags = await p.evalJs(`BotPrefs.LIST.find(p=>p.key==='language').values.filter(x=>x!=='auto')`)
  for (const language of tags) for (const day of [false, true]) {
    await p.evalJs(`ui.day=${day};takePrefs({...prefsNow,language:'${language}'});render();0`); await sleep(60)
    const got = await p.evalJs(`({over: document.documentElement.scrollWidth - innerWidth, said: document.querySelector('${day ? '#day .dy-foot' : '#now .po'}').textContent.includes(I18.t('${day ? 'day.blank' : 'later.hour'}')), choice: document.querySelector('[data-day=timeline]').textContent === I18.t('day.timeline')})`)
    assert.deepEqual(got, { over: 0, said: true, choice: true }, language + ' ' + day)
  }
}))

test('the browser view shows times but cannot put anything off', skip, () => withPanel('day-web-', e => assert.deepEqual(e, []), async p => {
  await boot(p); await p.evalJs(`orca.web={readOnly:true,opensChat:()=>false};0`); await work(p)
  await p.evalJs('render();drawSettings();0')
  assert.deepEqual(await p.evalJs(`[document.querySelectorAll('.po').length, document.querySelectorAll('.wait-l').length, SET_ROWS().filter(r=>r.key==='putOff')[0].orca]`), [0, 3, true])
}))

test('from the details and the bot list too, also a question that only Orca can show', skip, () => withPanel('day-places-', e => assert.deepEqual(e, []), async p => {
  await boot(p); await p.evalJs(`openDetail('${bots[1]}','d:${bots[1]}#8');0`); await sleep(350)
  const inside = `#detail .dq[data-task="t:u8"] [data-act=putoff][data-for=hour]`
  await show(p, inside); await p.press(inside, 0, .5, .5); await sleep(200)
  assert.deepEqual(await p.evalJs(`[st.putOff.map(x=>x.number), document.querySelector('#detail .s-putoff .cnt').textContent, document.querySelectorAll('#detail .s-attention').length]`), [[8], '1', 0])
  const line = `#detail .s-putoff [data-act=dexpand]`
  assert.equal(await p.evalJs(`document.querySelector('${line}').getAttribute('aria-expanded')`), 'true') // the row the details were opened for stays open
  await show(p, '#detail [data-act=putback]'); await p.press('#detail [data-act=putback]', 0, .5, .5); await sleep(200)
  assert.deepEqual(await p.evalJs(`[st.putOff.length, document.querySelectorAll('#detail .s-attention .dq').length]`), [0, 1])
  // The list on the Bots tab.
  await boot(p, { width: 700, prefs: { botView: 'list', listLook: 'compact' } })
  await show(p, `.bl-project [data-row=${bots[0]}] [data-answer-toggle]`); await p.press(`.bl-project [data-row=${bots[0]}] [data-answer-toggle]`, 0, .5, .5); await sleep(200)
  const listed = `.bl-project [data-act=putoff][data-for=hour]`
  await show(p, listed); await p.press(listed, 0, .5, .5); await sleep(200)
  assert.deepEqual(await p.evalJs(`[st.putOff.map(x=>x.number), document.querySelectorAll('.bl-project [data-row=${bots[0]}] [data-answer-toggle]').length]`), [[7], 0])
  // Cut by the worker: no words here, only the item's times tell it from the next one.
  await boot(p); await work(p)
  await p.evalJs(`(()=>{const v=JSON.parse(JSON.stringify(data.items)),i=v.find(i=>i[1]===9);i[4]='';Object.assign(i[6],{outside:true,options:[]});__snap.items=v;__live({items:v});return 0})()`); await sleep(150)
  await show(p, PO(9, 'hour')); await p.press(PO(9, 'hour'), 0, .5, .5); await sleep(150)
  assert.deepEqual((await p.evalJs(state)).off, [9])
  await p.evalJs(`(()=>{const v=JSON.parse(JSON.stringify(data.items));v.find(i=>i[1]===9)[6].askedAt+=1;__live({items:v});return 0})()`); await sleep(150)
  assert.deepEqual((await p.evalJs(state)).off, [])
  assert.deepEqual(await p.evalJs(sent), [])
}))
