// A name is only ever text: whatever stands in it (a bot without an id, known by its name; a title; a message) makes no part of the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, team, withPanel, worker } from './panel-helper.ts'

const BAD = `Nets "><u class=out onclick=1>&lt;' \\ 7`, FOUND = `[...document.querySelectorAll('.out')].map(e => e.parentElement?.className + ' in ' + (e.closest('[id]')?.id || ''))`

test('a name with quotes and angle brackets stays a name: in the map, the details, their longer lists, the hover card and the Work list', { skip: !hasChrome, timeout: 120000 }, () => withPanel('bc-names-', (e: string[]) => assert.deepEqual(e, []), async p => {
  const now = Date.now(), snap: any = JSON.parse(JSON.stringify(team(now)).replaceAll('"id-harbor-boat"', JSON.stringify(BAD))), m = snap.meta[BAD]
  Object.assign(m, { name: BAD, display: BAD }); snap.ownerName = BAD.slice(0, 30)
  for (const status of ['planned', 'waiting', 'needs_you', 'in_progress', 'blocked', 'done', BAD]) for (let i = 0; i < 6; i++) snap.items.push(item(BAD, snap.items.length + 1, status, BAD, { note: BAD, updatedAt: now - 1000, closedAt: status === 'done' ? now - 1000 : null, tags: [BAD], links: [] }, BAD))
  for (let i = 0; i < 4; i++) { const w: any = worker(BAD, i, ['In progress', 'Completed', 'Failed', BAD][i]); w[2] = w[5] = BAD; snap.workers.push(w) }
  for (let i = 0; i < 20; i++) snap.flows.push({ id: BAD + i, a: i % 2 ? BAD : 'id-harbor-mgr', b: i % 2 ? 'id-harbor-mgr' : BAD, kind: 2, time: now - i * 60000, title: BAD, waiting: i < 2, inferred: false, answered: 0, body: BAD })
  snap.chats[BAD] = [['tok-' + BAD, BAD, true, now]]; snap.warnings = [BAD + ' #7 · ' + BAD]; snap.busy = [BAD]
  await p.boot(snap, { width: 1500 }); const look = async (where: string) => assert.deepEqual(await p.evalJs(FOUND), [], where)
  await look('map'); await p.evalJs(`openDetail(${JSON.stringify(BAD)}, null); 0`); await sleep(300); await look('details')
  // "Show more" of the queue and of the activity: they name the bot in what they carry, and still find their list.
  for (const act of ['qmore', 'amore']) { const n = `dBody.querySelectorAll('.drow').length`, before = await p.evalJs(n); await p.evalJs(`dBody.querySelector('[data-act=${act}]').click(); 0`); await sleep(100); assert.ok(await p.evalJs(n) > before, act); await look(act) }
  await p.evalJs(`dBody.querySelectorAll('[aria-expanded=false]').forEach(e => e.click()); 0`); await sleep(300); await look('all open')
  await p.evalJs(`closeDetail(); 0`); await sleep(500); await p.rest()
  await p.evalJs(`showPeek(${JSON.stringify(BAD)}); 0`); assert.equal(await p.evalJs('peek.hidden'), false); await sleep(400); await look('hover card')
  await p.evalJs(`tabTo('now'); 0`); await sleep(200); await p.evalJs(`nowEl.querySelectorAll('[aria-expanded=false]').forEach(e => e.click()); 0`); await sleep(300); await look('Work')
}))
