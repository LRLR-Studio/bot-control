// A sent answer whose item left every list (closed and gone, or handed to another bot) is said to be over once,
// not each time the panel opens: the worker keeps such an answer, since a read may only have missed the item.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { item, openPanel, team } from './panel-helper.ts'

const TOAST = `document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`

test('an answered item that is gone or with another bot: said once, not at every opening; the next one is said again', { skip: !hasChrome, timeout: 60000 }, async () => {
  const now = Date.now(), p = await openPanel('told-')
  const sent = (number: number, at: number) => ({ id: 'a' + number + at, bot: 'id-harbor-boat', number, q: 'Go?', label: 'Yes', phase: 'sent', at, messageId: null })
  const open = async (items: any[], list: any[]) => {
    const snap = { ...team(now), items, answer: 'send' }
    await p.boot(snap, { keep: true, answers: { rev: now, list } }); await sleep(700)
    return p.evalJs(TOAST)
  }
  try {
    for (const [where, items] of [['gone', []], ['with another bot', [item('id-harbor-cargo', 62, 'needs_you', 'Clean up', { at: now }, 'Go?')]]] as [string, any[]][]) {
      const list = [sent(62, now - (where === 'gone' ? 60000 : 50000))]
      assert.match(await open(items, list), /#62/, where + ', first opening')
      assert.equal(await open(items, list), '', where + ', second opening')
      assert.equal(await open(items, list), '', where + ', third opening')
    }
    // Another answer that is over is said, and the known one stays quiet.
    assert.match(await open([], [sent(62, now - 60000), sent(63, now - 40000)]), /#63/)
    assert.equal(await open([], [sent(62, now - 60000), sent(63, now - 40000)]), '')
    // The item is back (a read had missed it): the answer still shows as sent.
    await open([item('id-harbor-boat', 62, 'needs_you', 'Clean up', { at: now }, 'Go?')], [sent(62, now - 60000)])
    assert.equal(await p.evalJs(`answers.get('id-harbor-boat#62')?.phase`), 'sent')
    assert.deepEqual(await p.evalJs('window.__errors'), [])
  } finally { await p.close() }
})
