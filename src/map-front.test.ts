// A press on empty map (or Esc) brings back the view the map starts with, from wherever the reader went. Letting go
// after a drag is no press.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { team, PLACES, unhover, withPanel, goTab } from './panel-helper.ts'

const opt = { skip: !hasChrome && 'Chrome not installed', timeout: 90000 }, now = Date.now(), none = (e: string[]) => assert.deepEqual(e, [])

const front = (w: number, h: number) => withPanel('map-front-', none, async p => {
    await p.boot(team(now), { width: w, height: h, motion: true })
    for (const tab of ['harbor', 'meadow']) {
      await goTab(p, tab); await unhover(p)
      const first = await p.evalJs(PLACES), home = (await p.map()).cam, side = tab === 'harbor' ? -1 : 1
      const back = async (what: string, key = false) => {
        assert.equal((await p.map()).front, false, `${tab} ${what}: away from the front`)
        if (key) await p.key('Escape'); else await p.click(...await p.blank())
        await sleep(60); const on = (await p.map()).cam; await unhover(p)
        assert.equal((await p.map()).front, true, `${tab} ${what}: back`)
        assert.ok(Object.keys(home).some(k => Math.abs(on[k] - (home as any)[k]) > 1e-3), `${tab} ${what}: it glides`)
        assert.deepEqual(await p.evalJs(PLACES), first, `${tab} ${what}: every card and line where it was`)
      }
      // Already there: a press does nothing, and it opens nothing.
      await p.click(...await p.blank()); await sleep(80); assert.deepEqual((await p.map()).cam, home); await sleep(450)
      await p.drag(...await p.blank(), 260, 70); await sleep(80); assert.equal((await p.map()).front, false, 'letting go after a drag is no press'); await p.rest(); await back('turned and tilted')
      await p.drag(...await p.blank(), 200, 20, { modifiers: 8 }); await p.rest(); await back('moved')
      const at = await p.blank(); for (let i = 0; i < 4; i++) await p.wheel(...at, 0, -120); await p.rest(); await back('zoomed in')
      // From inside a group, and turned there.
      const key = (await p.map()).groups.filter((g: any) => g.side === side).sort((a: any, b: any) => b.s[2] - a.s[2])[0].key, near = async () => { await p.evalJs(`botControlMap.approach(botControlMap.state.cards.find(c => c.zone === '${key}').id); 0`); await p.rest(); await sleep(420) }
      await p.click(...await p.blank(key)); await p.rest(); assert.equal((await p.map()).orbit, false, 'a press inside a sphere goes near'); await sleep(420)
      await p.click(...await p.blank(key)); await unhover(p); assert.equal((await p.map()).front, true, 'a press inside the sphere one is at goes back'); assert.deepEqual(await p.evalJs(PLACES), first)
      await near(); await p.drag(...await p.blank(key), 90, 20); await p.rest(); await back('turned while near a group')
      await near(); await back('Escape', true)
      // Caught on its way back: it stays there, and follows the hand.
      await p.drag(...await p.blank(), 500, 0); await p.rest(); const [x, y] = await p.blank(); await p.click(x, y); await sleep(90)
      await p.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await sleep(40); const a = (await p.map()).cam.yaw; await sleep(250); const b = (await p.map()).cam.yaw
      assert.ok(Math.abs(a - b) < .003 && Math.abs(b - home.yaw) > .01, `caught at ${b}`)
      for (let i = 1; i < 6; i++) await p.mouse('mouseMoved', x + i * 20, y, { buttons: 1 }); await sleep(120); assert.ok((await p.map()).cam.yaw > b + .1, 'and follows')
      await p.mouse('mouseReleased', x + 100, y, { button: 'left', clickCount: 1 }); await p.rest(); await sleep(420); await back('caught')
    }
    // Without motion it is there at once.
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await sleep(60)
    await p.drag(...await p.blank(), 300, 0); await p.rest(); await p.click(...await p.blank()); const s = await p.map(); assert.ok(s.front); await p.rest(); assert.deepEqual((await p.map()).cam, s.cam)
  })

test('map at 1600 and 2560: a press on empty map goes back to the front, also after a drag, a pan, the wheel and from a group; both tabs', opt, () => Promise.all([front(1600, 900), front(2560, 1300)]))
