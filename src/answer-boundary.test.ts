import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live } from './panel-helper.ts'
import { crowd, bots, make, click, sent } from './choice-fixture.ts'

const clean = (errors: string[]) => assert.deepEqual(errors, [])
const labelAt = (x:number, y:number) => `document.elementFromPoint(${x},${y})?.closest('.opt')?.dataset.label || ''`

test('Work never sends the neighbour of a displaced answer after two three-pixel ticks', { skip: !hasChrome }, () =>
  withPanel('choice-edge-', clean, async p => {
    const s = crowd()
    // With default inline Other input visible, u10 is taller, so u9 needs 5 choices
    // for its displaced lower-edge option to overlap its old heading with an adjacent option 6px below.
    s.items = bots.map((b, i) => make(b, 7+i, [2,3,5,1][i]))
    const change = live({ items: s.items.slice(0, 3) })
    const boot = async () => {
      await p.boot(s, { width: 1200, height: 900 })
      await p.press('#tab-now')
      await p.mouse('mouseMoved', 3, 3)
      await sleep(200)
    }
    await boot()
    // The old point is not a choice. After news it is on the lower edge
    // of a choice, with a different choice exactly six pixels below.
    const x = await p.evalJs("document.querySelector('#now .dq').getBoundingClientRect().left + 120")
    const hits = () => p.evalJs(`Array.from({length:880},(_,y)=>{
      const el=document.elementFromPoint(${x},y),b=el?.closest('.opt')
      return b?b.closest('.dq').dataset.task+' '+b.dataset.label:el?.closest('.dq')?'held':''
    })`)
    const old = await hits()
    await p.evalJs(change)
    await sleep(240)
    const next = await hits()
    const y = old.findIndex((v:string,i:number) => i>60 && !v && next[i]?.startsWith('t:') &&
      next[i+6]?.startsWith('t:') && next[i]!==next[i+6])
    assert.ok(y>0, 'a real heading-to-choice overlap with an adjacent button is required')
    await boot()
    await p.mouse('mouseMoved', x-9, y)
    await p.mouse('mouseMoved', x, y)
    assert.equal((await hits())[y], '')
    await p.evalJs(change)
    await sleep(100)
    assert.equal((await hits())[y], next[y])
    const start = await p.evalJs('scrollY')
    for (let i=0; i<2; i++) { await p.wheel(x, y, 0, 3); await sleep(12) }
    await sleep(100)
    assert.equal(await p.evalJs('scrollY') - start, 6)
    assert.equal((await hits())[y], next[y+6])
    for (let i=0; i<2; i++) {
      await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1})
      await p.mouse('mouseReleased',x,y,{button:'left',clickCount:1})
      await sleep(80)
    }
    assert.deepEqual(await p.evalJs(sent), [])
    assert.match(await p.evalJs('document.querySelector("#toast:not([hidden])")?.textContent||""'), /choose again/i)
    console.log('edge', JSON.stringify({ y, came:next[y], neighbour:next[y+6] }))
    await p.mouse('mouseMoved', 3, 3)
    await p.press('#now .dq[data-task="t:u8"] .opt[data-i="0"]')
    assert.deepEqual(await p.evalJs(sent), [[bots[1],8,'Choice 1']])
  }))

test('a continuous fine scroll can cross a gap on its last tick, including during unrelated updates', { skip: !hasChrome }, () =>
  withPanel('choice-fine-', clean, async p => {
    const s=crowd()
    s.items=bots.map((b,i)=>make(b,i+8,8))
    for (const news of [false,true]) {
      await p.boot(s, { width:1200, height:620 })
      await p.press('#tab-now')
      const choice = (i:number) => `#now .dq[data-task="t:u9"] .opt[data-i="${i}"]`
      await p.evalJs(`document.querySelector('${choice(3)}').scrollIntoView({block:'center'});0`)
      await sleep(200)
      const [x,y] = await p.evalJs(`(r=>[r.left+r.width*.3,Math.ceil(r.top)+1-33])(document.querySelector('${choice(4)}').getBoundingClientRect())`)
      await p.mouse('mouseMoved',x-9,y)
      await p.mouse('mouseMoved',x,y)
      assert.equal(await p.evalJs(labelAt(x,y)), 'Choice 4')
      const start=await p.evalJs('scrollY')
      await p.evalJs('window.__count=0;0')
      if(news)await p.evalJs(`window.__timer=setInterval(()=>{__count++;${live({items:s.items})}},40);0`)
      try {
        for(let i=0;i<10;i++){await p.wheel(x,y,0,3);await sleep(12)}
        await sleep(100)
        assert.equal(await p.evalJs(labelAt(x,y)), '')
        await p.wheel(x,y,0,3)
        await sleep(140)
      } finally { await p.evalJs('clearInterval(window.__timer);0') }
      const count=await p.evalJs('__count')
      if(news) assert.ok(count>=3)
      assert.equal(await p.evalJs('scrollY')-start,33)
      assert.equal(await p.evalJs(labelAt(x,y)), 'Choice 5')
      await click(p,x,y)
      assert.deepEqual(await p.evalJs(sent),[[bots[1],9,'Choice 5']])
      console.log('fine',JSON.stringify({news,count}))
    }
  }))
