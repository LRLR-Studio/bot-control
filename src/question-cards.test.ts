import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createAnswerBook, createService } from './worker.mjs'
import { askOf, fromFile, fromSaved, itemExtra, itemRow } from './items.mjs'
import { mapItem } from './live.mjs'
import { generated } from '../tools/options.mjs'
import { checkLayout } from '../tools/check-layout.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, item } from './panel-helper.ts'
import { crowd, bots, make, click } from './choice-fixture.ts'

const state = (globalThis as any).BotState

const bundleAsk = {
  context: 'Release checklist before tagging.',
  questions: [
    { prompt: 'Run full build?', options: [{ label: 'Yes' }, { label: 'No' }], recommended: 0 },
    { prompt: 'Notify channels?', options: [{ label: 'Yes' }, { label: 'No' }, { label: 'Staging only' }], multi: true }
  ]
}

test('multi-question bundles with shared option labels, multi flags, partiallyAnswered, and question_event survive ingestion', () => {
  const fromDb = mapItem(
    { uid: 'u-b1', owner_bot_id: 'b1', number: 11, status: 'needs_you', title: 'Release', question_event: 501, updated_at: 1000 },
    JSON.stringify({ text: '1. Run full build?\n- Yes\n- No\n2. Notify channels?\n- Yes\n- No\n- Staging only', ask: bundleAsk }),
    null, null, 900
  )
  assert.equal((fromDb as any).eventId, 'e501')
  assert.equal((fromDb.options[1] as any)?.multi, true)

  const parsed = askOf(fromFile(fromDb).question, 'needs_you') as any
  assert.equal(parsed.outside, undefined)
  assert.equal(parsed.eventId, 'e501')
  assert.equal(parsed.options.length, 2)
  assert.equal(parsed.options[0].options.length, 2)
  assert.equal(parsed.options[1].multi, true)

  // Duplicate prompts inside one bundle remain blocked as ambiguous (outside)
  const dupPrompt = askOf({
    text: '1. Confirm?\n- Yes\n2. Confirm?\n- No',
    ask: { questions: [{ prompt: 'Confirm?', options: [{ label: 'Yes' }] }, { prompt: '**Confirm?**', options: [{ label: 'No' }] }] }
  }, 'needs_you') as any
  assert.equal(dupPrompt.outside, true)

  const extra = itemExtra({ ...fromFile(fromDb), question: { ...fromFile(fromDb).question, partiallyAnswered: true } }, 'needs_you', null, null, 'b1') as any
  assert.equal(extra.outside, undefined)
  assert.equal(extra.eventId, 'e501')
  assert.equal(extra.partiallyAnswered, true)
  const row = itemRow('b1', fromFile(fromDb), 'needs_you', null, extra)
  const savedBack = askOf(fromSaved(row).question, 'needs_you') as any
  assert.equal(savedBack.eventId, 'e501')
  assert.equal(savedBack.partiallyAnswered, true)
  assert.equal(savedBack.options[1]?.multi, true)

  // BotState.ask exposes all sub-questions and BotState.formatDecisionAnswer matches Orca's official format
  const view = state.ask({ question: row[4], options: row[6].options, context: row[6].context })
  assert.equal(view.bundle, true)
  assert.equal(view.groups.length, 2)
  assert.equal(view.groups[1].multi, true)
  assert.equal(typeof state.formatDecisionAnswer, 'function')

  const formatted = state.formatDecisionAnswer(view.groups, {
    0: { picks: ['Yes'], other: '', useOther: false },
    1: { picks: ['Staging only', 'Yes'], other: 'canary room\nsecond line', useOther: true }
  })
  assert.equal(formatted.valid, true)
  assert.equal(formatted.answered, 2)
  // Multi-select keeps option order ('Yes, Staging only') + Other
  assert.equal(formatted.text, 'Run full build? → Yes\nNotify channels? → Yes, Staging only, canary room\n  second line')

  // Partial bundle answer omits unanswered question
  const partial = state.formatDecisionAnswer(view.groups, {
    1: { picks: ['Staging only'], other: '', useOther: false }
  })
  assert.equal(partial.valid, true)
  assert.equal(partial.answered, 1)
  assert.equal(partial.text, 'Notify channels? → Staging only')

  // Whitespace-only input is rejected as invalid
  const blank = state.formatDecisionAnswer(view.groups, {
    0: { picks: [], other: '   \n\t  ', useOther: true },
    1: { picks: [], other: '   ', useOther: true }
  })
  assert.equal(blank.valid, false)
  assert.equal(blank.text, '')
})

test('sequential next question with identical text is distinguished by eventId and blocks stale send/copy/open', async () => {
  const sent: string[][] = [], opened: string[] = [], copied: string[] = []
  let currentEventId = '101'
  let currentQuestion: any = {
    eventId: currentEventId,
    text: 'Approve step?',
    ask: { questions: [{ prompt: 'Approve step?', options: [{ label: 'Yes' }, { label: 'No' }] }] }
  }
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b1', name: 'Office' }], clients: [] }
    if (cmd.startsWith('bot item list')) return { items: [{ uid: 'u7', number: 7, title: 'Deploy', status: 'needs_you', question: currentQuestion, updatedAt: Date.now() }] }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [] }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [] }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    if (cmd === 'automations list') return { automations: [] }
    if (args[1] === 'send') { sent.push(args); return { messageId: 'm1' } }
    throw Error(cmd)
  }
  const svc = createService(run as any, Date.now, undefined, {
    opener: {
      platform: 'darwin',
      copy: async (v: string) => { copied.push(v); return true },
      openUrl: async (u: string) => { opened.push(u); return true }
    }
  } as any)
  await svc.snapshot(undefined, true)

  let fire: any = null
  const book = createAnswerBook({ service: () => svc, later: (fn: any) => { fire = fn; return fn }, drop: () => {} } as any)
  assert.equal((svc.askRow('b1', 7) as any)?.eventId, 'e101')

  // 1. Sent answer on event 101 settles cleanly when sequential event 102 with identical text arrives
  const r1 = await book.pick({ id: 'p1', bot: 'b1', number: 7, task: 't:u7', prompt: 'Approve step?', q: 'Approve step?', eventId: '101', label: 'Yes' })
  assert.equal(r1.ok, true)
  await fire()
  assert.equal(sent.length, 1)
  assert.equal((await book.list()).list[0]?.phase, 'sent')

  // Sequential next question arrives on the SAME item with IDENTICAL text/options, new eventId 102!
  currentEventId = '102'
  currentQuestion = { ...currentQuestion, eventId: '102' }
  await svc.snapshot(undefined, true)
  assert.equal((svc.askRow('b1', 7) as any)?.eventId, 'e102')
  // Old sent answer for 101 is immediately settled
  assert.deepEqual((await book.list()).list, [])

  // 2. Stale queued undo send for 102 blocked if 103 arrives before undo expires
  const r2 = await book.pick({ id: 'p2', bot: 'b1', number: 7, task: 't:u7', prompt: 'Approve step?', q: 'Approve step?', eventId: '102', label: 'No' })
  assert.equal(r2.ok, true)
  currentEventId = '103'
  currentQuestion = { ...currentQuestion, eventId: '103' }
  await svc.snapshot(undefined, true)
  await fire()
  assert.equal(sent.length, 1) // no send for stale 102!

  // 3. Stale openItem and live copyAnswer targeting event 102 are rejected without copying or opening
  const staleOpen = await svc.openItem({ bot: 'b1', number: 7, task: 't:u7', q: 'Approve step?', eventId: '102', copy: 'Custom answer for 102' } as any)
  assert.equal(staleOpen.ok, false)
  const staleCopy = await (svc as any).copyAnswer({ text: 'Custom answer for 102', bot: 'b1', number: 7, task: 't:u7', q: 'Approve step?', eventId: '102', stale: false })
  assert.equal(staleCopy.ok, false)
  assert.equal(staleCopy.reason, 'not_open')
  const emptyCopy = await (svc as any).copyAnswer({ text: '   \n  ', stale: true })
  assert.equal(emptyCopy.ok, false)
  assert.equal(emptyCopy.reason, 'empty')
  assert.deepEqual(copied, [])
  assert.deepEqual(opened, [])

  // 4. Explicit copy of preserved stale draft works safely without opening/sending
  const preservedCopy = await (svc as any).copyAnswer({ text: 'Preserved draft for 102', stale: true })
  assert.equal(preservedCopy.ok, true)
  assert.equal(copied[0], 'Preserved draft for 102')

  // 5. Fresh openItem targeting event 103 with >500 chars custom answer succeeds intact
  const longReply = 'Detail: ' + '가'.repeat(650)
  const freshOpen = await svc.openItem({ bot: 'b1', number: 7, task: 't:u7', q: 'Approve step?', eventId: '103', copy: longReply } as any)
  assert.equal(freshOpen.ok, true)
  assert.equal(copied[1], longReply)
  assert.deepEqual(opened, ['orca://bot/b1?botItem=7'])
  book.stop()
})

test('worker refuses direct handoff send for multi-select and bundles, and coordinates noteOpened across windows', async () => {
  const sent: string[][] = []
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b1', name: 'Office' }], clients: [] }
    if (cmd.startsWith('bot item list')) return { items: [
      { uid: 'u10', number: 10, title: 'Bundle', status: 'needs_you', question: { eventId: '201', text: 'Bundle', ask: bundleAsk }, updatedAt: Date.now() },
      { uid: 'u11', number: 11, title: 'Multi', status: 'needs_you', question: { eventId: '202', text: 'Pick tags?', ask: { questions: [{ prompt: 'Pick tags?', options: [{ label: 'Alpha' }, { label: 'Beta' }], multi: true }] } }, updatedAt: Date.now() },
      { uid: 'u12', number: 12, title: 'Single', status: 'needs_you', question: { eventId: '203', text: 'Ship?', ask: { questions: [{ prompt: 'Ship?', options: [{ label: 'Yes' }, { label: 'No' }] }] } }, updatedAt: Date.now() }
    ] }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [] }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [] }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    if (cmd === 'automations list') return { automations: [] }
    if (args[1] === 'send') { sent.push(args); return { messageId: 'm1' } }
    throw Error(cmd)
  }
  const svc = createService(run as any, Date.now)
  await svc.snapshot(undefined, true)
  const book = createAnswerBook({ service: () => svc } as any)

  const bRow: any = svc.askRow('b1', 10)
  const mRow: any = svc.askRow('b1', 11)
  const sRow: any = svc.askRow('b1', 12)
  assert.equal(bRow?.bundle, true)
  assert.equal(mRow?.multi, true)
  assert.equal((await svc.answer({ bot: 'b1', number: 10, label: 'Yes' })).ok, false)
  assert.equal((await svc.answer({ bot: 'b1', number: 11, label: 'Alpha' })).ok, false)
  assert.equal((await book.pick({ id: 'x1', bot: 'b1', number: 10, task: 't:u10', prompt: bRow.prompt, q: bRow.q, eventId: '201', label: 'Yes' })).ok, false)
  assert.equal((await book.pick({ id: 'x2', bot: 'b1', number: 11, task: 't:u11', prompt: mRow.prompt, q: mRow.q, eventId: '202', label: 'Alpha' })).ok, false)

  // Window A copies & opens custom Other answer on single item #12 -> noteOpened prevents duplicate single-choice handoff in Window B
  const noted = await (book as any).noteOpened({ bot: 'b1', number: 12, task: 't:u12', q: sRow.q, eventId: '203', label: 'My custom reply', copied: true })
  assert.equal(noted.ok, true)
  const dup = await book.pick({ id: 'winB', bot: 'b1', number: 12, task: 't:u12', prompt: sRow.prompt, q: sRow.q, eventId: '203', label: 'Yes' })
  assert.equal(dup.id, noted.id)
  assert.equal((await book.list()).list[0]?.phase, 'opened')
  // Clearing the opened notice allows picking again cleanly
  assert.equal((await book.undo({ id: noted.id })).ok, true)
  assert.deepEqual((await book.list()).list, [])
  assert.deepEqual(sent, [])
  book.stop()
})

test('look.otherReply choice, AI guide, layout schema, and 11-language catalogs stay synchronized', () => {
  for (const [url, value] of generated()) assert.equal(readFileSync(url, 'utf8'), value)
  assert.equal(checkLayout({ look: { otherReply: 'on' } }).effective.look.otherReply, 'on')
  assert.equal(checkLayout({ look: { otherReply: 'off' } }).effective.look.otherReply, 'off')
  assert.equal(checkLayout({ look: { otherReply: 'invalid' } }).ok, false)
  const guide = readFileSync(new URL('../docs/for-ai.md', import.meta.url), 'utf8')
  assert.match(guide, /look\.otherReply/)
  const tags = 'en ko ja zh-CN zh-TW es fr de pt ru tr'.split(' ')
  const newKeys = ['pref.otherReply', 'hint.otherReply', 'work.otherLabel', 'work.directUnsupported', 'work.draftCopy', 'work.draftOpen', 'work.draftCancel', 'work.staleTitle', 'work.staleReassigned', 'work.staleClosed']
  for (const tag of tags) {
    const raw = readFileSync(new URL('./lang-' + tag + '.js', import.meta.url), 'utf8')
    const dict = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    for (const k of newKeys) assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, tag + ' missing ' + k)
  }
})

test('Work and Bot Detail: visible Others, multi-question bundle, Korean IME, keyboard, blank/cancel, and free-text card', { skip: !hasChrome }, () =>
  withPanel('qcards-ui-', e => assert.deepEqual(e, []), async p => {
    const s = crowd(), botA = bots[0], botB = bots[1]
    const bundleItem = item(botA, 12, 'needs_you', 'Release Plan', {
      eventId: '301',
      partiallyAnswered: true,
      context: 'Check before release.',
      options: [
        { prompt: 'Run full build?', options: ['Yes', 'No'], recommended: 0 },
        { prompt: 'Notify channels?', options: ['Yes', 'No', 'Staging'], multi: true }
      ]
    }, '1. Run full build?\n- Yes\n- No\n2. Notify channels?\n- Yes\n- No\n- Staging')
    const singleItem = item(botB, 13, 'needs_you', 'Quick Check', {
      eventId: '302',
      options: [{ prompt: 'Proceed now?', options: ['Go', 'Wait'], recommended: 0 }]
    }, 'Proceed now?')
    const freeTextItem = item(bots[2], 15, 'needs_you', 'Release Notes', {
      eventId: '305',
      options: []
    }, 'What release note should we include?')
    s.items = [bundleItem, singleItem, freeTextItem]

    await p.boot(s, { width: 1200, height: 1100 })
    await p.press('#tab-now')
    await p.waitFor("document.querySelector('#now .dq[data-task=\"t:u12\"]')")

    // 1. Both sub-questions, partial hint, and visible Others inputs render in Work (including free-text card)
    assert.equal(await p.evalJs("document.querySelectorAll('#now .dq[data-task=\"t:u12\"] .dq-q').length"), 2)
    assert.equal(await p.evalJs("document.querySelectorAll('#now .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]').length"), 2)
    assert.ok(await p.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-partial')"))
    assert.ok(await p.evalJs("document.querySelector('#now .dq[data-task=\"t:u13\"] textarea[data-act=\"other-input\"]')?.offsetWidth > 0"))
    assert.ok(await p.evalJs("document.querySelector('#now .dq[data-task=\"t:u15\"] textarea[data-act=\"other-input\"]')?.offsetWidth > 0"))

    // 2. Multi-question bundle: single-select switch + multi-select toggles + Korean IME Other during live update
    await p.press('#now .dq[data-task="t:u12"] .dq-q[data-q-index="0"] .opt[data-i="1"]')
    await p.press('#now .dq[data-task="t:u12"] .dq-q[data-q-index="0"] .opt[data-i="0"]')
    await p.press('#now .dq[data-task="t:u12"] .dq-q[data-q-index="1"] .opt[data-i="0"]')
    await p.press('#now .dq[data-task="t:u12"] .dq-q[data-q-index="1"] .opt[data-i="2"]')
    // Zero handoff auto-sends on bundle or multi-select
    assert.deepEqual(await p.evalJs("__reqs.filter(r => r[0] === 'answer')"), [])

    // Focus Q2 Other input, start Korean IME composition, trigger live update inserting Card 4
    const taSel = '#now .dq[data-task="t:u12"] .dq-q[data-q-index="1"] textarea[data-act="other-input"]'
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      window.__taRef = ta;
      ta.focus();
      ta.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      ta.value = '한글';
      ta.setSelectionRange(2, 2);
      ta.dispatchEvent(new InputEvent('input', { data: '한글', isComposing: true, bubbles: true }));
    })()`)
    // Pressing Escape while IME composing must NOT clear or blur
    await p.evalJs(`document.querySelector(${JSON.stringify(taSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }))`)

    const extraCard = make(bots[3], 14)
    await p.evalJs(live({ items: [bundleItem, singleItem, freeTextItem, extraCard] }))
    await sleep(150)

    const preserved = await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      return { sameNode: ta === window.__taRef, focused: document.activeElement === ta, value: ta?.value, q0Checked: document.querySelector('#now .dq[data-task="t:u12"] .dq-q[data-q-index="0"] .opt[data-i="0"]')?.getAttribute('aria-checked') }
    })()`)
    assert.deepEqual(preserved, { sameNode: true, focused: true, value: '한글', q0Checked: 'true' })

    // Finish Korean IME composition + Shift+Enter newline + ArrowUp stays inside textarea
    await p.evalJs(`(() => {
      const ta = document.querySelector(${JSON.stringify(taSel)});
      ta.value = '한글 답변\\n둘째 줄';
      ta.dispatchEvent(new CompositionEvent('compositionend', { data: '한글 답변', bubbles: true }));
      ta.dispatchEvent(new InputEvent('input', { data: '한글 답변', isComposing: false, bubbles: true }));
    })()`)
    await p.key('ArrowUp')
    assert.equal(await p.evalJs(`document.activeElement === document.querySelector(${JSON.stringify(taSel)})`), true)

    // Preview matches official Orca format exactly (including 2-space continuation indent)
    const preview = await p.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-preview')?.textContent")
    assert.equal(preview, 'Run full build? → Yes\nNotify channels? → Yes, Staging, 한글 답변\n  둘째 줄')

    // Copy reply button calls copyAnswer RPC with exact target + eventId
    await p.press('#now .dq[data-task="t:u12"] [data-act="draft-copy"]')
    await sleep(100)
    const copyReqs = await p.evalJs("__reqs.filter(r => r[0] === 'copyAnswer')")
    assert.equal(copyReqs.length, 1)
    assert.equal(copyReqs[0][1].bot, botA)
    assert.equal(copyReqs[0][1].number, 12)
    assert.equal(copyReqs[0][1].eventId, 'e301')
    assert.equal(copyReqs[0][1].text, preview)

    // Copy & open original item sends exact target + eventId + q + formatted text, zero handoff sends
    await p.press('#now .dq[data-task="t:u12"] [data-act="draft-open"]')
    await sleep(100)
    const openReqs = await p.evalJs("__reqs.filter(r => r[0] === 'openItem')")
    assert.equal(openReqs.length, 1)
    assert.equal(openReqs[0][1].bot, botA)
    assert.equal(openReqs[0][1].number, 12)
    assert.equal(openReqs[0][1].task, 't:u12')
    assert.equal(openReqs[0][1].eventId, 'e301')
    assert.equal(openReqs[0][1].copy, preview)
    assert.deepEqual(await p.evalJs("__reqs.filter(r => r[0] === 'answer')"), [])

    // Cancel clears bundle draft cleanly
    await p.press('#now .dq[data-task="t:u12"] [data-act="draft-cancel"]')
    await sleep(80)
    assert.equal(await p.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] [data-act=\"draft-open\"]')?.disabled"), true)

    // 3. Bot Detail: blank/whitespace blocked, Enter on blank toasts without sending, Escape cancels without closing detail
    await p.evalJs(`openDetail(${JSON.stringify(botB)}); 0`)
    await sleep(350)
    await p.press('#detail .mine [data-act="dexpand"]')
    await p.waitFor("document.querySelector('#detail .dq[data-task=\"t:u13\"] textarea[data-act=\"other-input\"]')")
    await p.evalJs(`(() => {
      const ta = document.querySelector('#detail .dq[data-task="t:u13"] textarea[data-act="other-input"]');
      ta.focus();
      ta.value = '   ';
      ta.dispatchEvent(new InputEvent('input', { data: '   ', bubbles: true }));
    })()`)
    assert.equal(await p.evalJs("document.querySelector('#detail .dq[data-task=\"t:u13\"] [data-act=\"draft-copy\"]')?.disabled"), true)
    assert.equal(await p.evalJs("document.querySelector('#detail .dq[data-task=\"t:u13\"] [data-act=\"draft-open\"]')?.disabled"), true)
    await p.key('Enter')
    await sleep(80)
    assert.equal(await p.evalJs("__reqs.filter(r => r[0] === 'openItem').length"), 1)
    assert.equal(await p.evalJs("__reqs.filter(r => r[0] === 'answer').length"), 0)
    await p.key('Escape')
    await sleep(100)
    assert.equal(await p.evalJs("ui.selected"), botB)
    assert.equal(await p.evalJs("document.querySelector('#detail .dq[data-task=\"t:u13\"] textarea[data-act=\"other-input\"]')?.value"), '')

    // 4. Setting look.otherReply='off' hides inline Other while keeping bundle review intact
    await p.boot(s, { width: 1200, height: 1100, stored: { 'prefs:v1': { otherReply: 'off' } } })
    await p.press('#tab-now')
    await p.waitFor("document.querySelector('#now .dq[data-task=\"t:u12\"]')")
    assert.equal(await p.evalJs("document.querySelectorAll('#now textarea[data-act=\"other-input\"]').length"), 0)
    assert.equal(await p.evalJs("document.querySelectorAll('#now .dq[data-task=\"t:u12\"] .dq-q').length"), 2)
  })
)

test('multiple cards, sequential next question, reassignment draft preservation, and two-window duplicate guard', { skip: !hasChrome }, () =>
  withPanel('qcards-a-', e => assert.deepEqual(e, []), a =>
    withPanel('qcards-b-', e => assert.deepEqual(e, []), async b => {
      const s = crowd(), botA = bots[0], botB = bots[1]
      const card1 = item(botA, 12, 'needs_you', 'First Decision', {
        eventId: '401',
        options: [{ prompt: 'Deploy A?', options: ['Go', 'Hold'] }]
      }, 'Deploy A?')
      const card2 = item(botB, 13, 'needs_you', 'Second Decision', {
        eventId: '402',
        options: [{ prompt: 'Deploy B?', options: ['Yes', 'No'] }]
      }, 'Deploy B?')
      s.items = [card1, card2]

      for (const p of [a, b]) {
        await p.boot(s, { width: 1200, height: 1100 })
        await p.press('#tab-now')
        await p.waitFor("document.querySelector('#now .dq[data-task=\"t:u12\"]')")
      }

      // Draft in BOTH cards simultaneously in Window A
      await a.evalJs(`(() => {
        for (const [task, text] of [['t:u12', '카드1 초안'], ['t:u13', '카드2 초안']]) {
          const ta = document.querySelector('#now .dq[data-task="' + task + '"] textarea[data-act="other-input"]');
          ta.focus();
          ta.value = text;
          ta.dispatchEvent(new InputEvent('input', { data: text, bubbles: true }));
        }
      })()`)

      // Sequential next question on card 2 (SAME text, new eventId 403) preserves card 2 draft in stale banner & keeps card 1 draft intact
      const card2Next = item(botB, 13, 'needs_you', 'Second Decision', {
        eventId: '403',
        options: [{ prompt: 'Deploy B?', options: ['Yes', 'No'] }]
      }, 'Deploy B?')
      await a.evalJs(live({ items: [card1, card2Next] }))
      await sleep(200)
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u13\"] .dq-stale .dq-stale-text')?.textContent"), '카드2 초안')
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u13\"] textarea[data-act=\"other-input\"]')?.value"), '')
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]')?.value"), '카드1 초안')

      // Copy saved stale draft works via copyAnswer({ stale: true })
      await a.press('#now .dq[data-task="t:u13"] [data-act="stale-copy"]')
      await sleep(80)
      const staleCopy = await a.evalJs("__reqs.filter(r => r[0] === 'copyAnswer').at(-1)?.[1]")
      assert.deepEqual(staleCopy, { text: '카드2 초안', stale: true })

      // Reassignment of card 1 (botA -> botB, same UID u12) while focus is on card 2:
      // 1) while held, card 1 immediately locks with [data-reselect] and preserves '카드1 초안' inside li[data-key="t:u12"] .dq-stale
      const card1Reassigned = item(botB, 12, 'needs_you', 'First Decision', {
        eventId: '401',
        options: [{ prompt: 'Deploy A?', options: ['Go', 'Hold'] }]
      }, 'Deploy A?')
      await a.evalJs(live({ items: [card1Reassigned, card2Next] }))
      await sleep(200)
      assert.equal(await a.evalJs("document.querySelector('#now li.task[data-key=\"t:u12\"] .dq-stale .dq-stale-text')?.textContent"), '카드1 초안')
      assert.ok(await a.evalJs("document.querySelector('#now li.task[data-key=\"t:u12\"] [data-reselect]')"))
      // 2) after focus/pointer leaves, the reassigned card renders cleanly for botB with preserved stale draft & empty input (zero cross-owner leak)
      await a.evalJs("document.activeElement?.blur(); 0")
      await a.mouse('mouseMoved', 3, 3)
      await sleep(150)
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-stale .dq-stale-text')?.textContent"), '카드1 초안')
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]')?.value"), '')
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"]')?.dataset.owner"), botB + '#12')

      // Two-window duplicate prevention: Window A notes opened reply on card 2 (eventId 403), broadcasts to Window B -> Window B blocks blind single-choice handoff
      await b.evalJs(live({ items: [card1Reassigned, card2Next] }))
      await sleep(80)
      await b.evalJs(live({ answers: { rev: 9, list: [{ id: 'o1', bot: botB, number: 13, q: 'Deploy B?', eventId: '403', label: 'Copied custom', phase: 'opened', copied: true, at: Date.now() }] } }))
      await sleep(150)
      await click(b, ...await b.hover('#now .dq[data-task="t:u13"] .opt[data-i="0"]', .3, .5))
      assert.deepEqual(await b.evalJs("__reqs.filter(r => r[0] === 'answer')"), [])
    })
  )
)
