import './no-agy.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createAnswerBook, createService } from './worker.mjs'
import { askOf, fromFile, fromSaved, itemExtra, itemRow } from './items.mjs'
import { mapItem } from './live.mjs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withPanel, live, item } from './panel-helper.ts'
import { crowd, bots, click } from './choice-fixture.ts'

const state = (globalThis as any).BotState

const bundleAsk = {
  context: 'Release gate.',
  questions: [
    { prompt: 'Ship build?', options: [{ label: 'Yes' }, { label: 'No' }], recommended: 0 },
    { prompt: 'Targets?', options: [{ label: 'Mac' }, { label: 'Web' }], multi: true }
  ]
}

test('1) CLI e501 and DB 501 normalize to canonical eventId across CLI/live/saved with partiallyAnswered consistency and no empty-ID inheritance/bypass', async () => {
  const sent: string[][] = [], copied: string[] = [], opened: string[] = []
  let cliQuestion: any = {
    eventId: 'e501',
    partiallyAnswered: true,
    text: '1. Ship build?\n- Yes\n- No\n2. Targets?\n- Mac\n- Web',
    ask: bundleAsk
  }
  let cliUpdatedAt = 5000
  const singleAsk = { questions: [{ prompt: 'Approve?', options: [{ label: 'Yes' }, { label: 'No' }] }] }
  let singleQuestion: any = { eventId: 'e601', text: 'Approve?', ask: singleAsk }
  let singleUpdatedAt = 6000
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b1', name: 'Office' }], clients: [] }
    if (cmd.startsWith('bot item list')) return { items: [
      { uid: 'u50', number: 50, title: 'Bundle', status: 'needs_you', question: cliQuestion, updatedAt: cliUpdatedAt },
      { uid: 'u60', number: 60, title: 'Single', status: 'needs_you', question: singleQuestion, updatedAt: singleUpdatedAt }
    ] }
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

  // Initial CLI read: e501 + partiallyAnswered: true
  const snap1 = await svc.snapshot(undefined, true)
  const bRow1: any = snap1.items.find((r: any) => r[1] === 50)
  const sRow1: any = snap1.items.find((r: any) => r[1] === 60)
  assert.equal(bRow1[6].eventId, 'e501')
  assert.equal(bRow1[6].partiallyAnswered, true)
  assert.equal(sRow1[6].eventId, 'e601')

  // Queue undo on single item #60 using canonical e601
  let fire: any = null
  const book = createAnswerBook({ service: () => svc, later: (fn: any) => { fire = fn; return fn }, drop: () => {} } as any)
  const rPick = await book.pick({ id: 'p60', bot: 'b1', number: 60, task: 't:u60', prompt: 'Approve?', q: 'Approve?', eventId: 'e601', label: 'Yes' })
  assert.equal(rPick.ok, true)

  // SQLite live tick arrives with numeric question_event=501 and 601 (no partiallyAnswered column in minimal live event)
  const dbBundle = mapItem(
    { uid: 'u50', owner_bot_id: 'b1', number: 50, status: 'needs_you', title: 'Bundle', question_event: 501, updated_at: 5000 },
    JSON.stringify({ text: cliQuestion.text, ask: bundleAsk }), null, null, 4900
  )
  const dbSingle = mapItem(
    { uid: 'u60', owner_bot_id: 'b1', number: 60, status: 'needs_you', title: 'Single', question_event: 601, updated_at: 6000 },
    JSON.stringify({ text: 'Approve?', ask: singleAsk }), null, null, 5900
  )
  assert.equal((dbBundle as any).eventId, 'e501')
  assert.equal((dbSingle as any).eventId, 'e601')

  svc.apply({ items: [{ ...dbBundle, bot: 'b1' }, { ...dbSingle, bot: 'b1' }] })
  const bAsk: any = svc.askRow('b1', 50)
  const sAsk: any = svc.askRow('b1', 60)
  assert.equal(bAsk.eventId, 'e501')
  assert.equal(sAsk.eventId, 'e601')
  // partiallyAnswered preserved for the same canonical eventId e501
  const bLiveRow: any = svc.activitySnapshot().items.find((r: any) => r[1] === 50)
  assert.equal(bLiveRow[6].partiallyAnswered, true)

  // Same event must keep book undo entry and allow openItem/copyAnswer with either 'e501' or '501'
  book.settle()
  assert.equal((await book.list()).list.length, 1)
  assert.equal((await (svc as any).copyAnswer({ text: 'Ship build? → Yes', bot: 'b1', number: 50, task: 't:u50', q: bAsk.q, eventId: 'e501', stale: false })).ok, true)
  assert.equal((await svc.openItem({ bot: 'b1', number: 50, task: 't:u50', q: bAsk.q, eventId: '501', copy: 'Ship build? → Yes' } as any)).ok, true)
  await fire()
  assert.equal(sent.length, 1)

  // Saved round-trip normalizes numeric '501' to 'e501'
  const rawOldRow: any = ['b1', 50, 'needs_you', 'Bundle', cliQuestion.text, null, { uid: 'u50', eventId: '501', partiallyAnswered: true, options: bLiveRow[6].options, context: 'Release gate.' }]
  assert.equal((askOf(fromSaved(rawOldRow).question, 'needs_you') as any).eventId, 'e501')

  // Omitted or empty eventId MUST NOT bypass worker check when live row has e601!
  assert.equal((await svc.openItem({ bot: 'b1', number: 60, task: 't:u60', q: 'Approve?', copy: 'Bypass attempt' } as any)).ok, false)
  assert.equal((await svc.openItem({ bot: 'b1', number: 60, task: 't:u60', q: 'Approve?', eventId: '', copy: 'Empty attempt' } as any)).ok, false)
  assert.equal((await (svc as any).copyAnswer({ text: 'Bypass', bot: 'b1', number: 60, task: 't:u60', q: 'Approve?', stale: false })).ok, false)
  assert.equal((await svc.answer({ bot: 'b1', number: 60, label: 'Yes' } as any)).ok, false)
  assert.equal((await book.pick({ id: 'omit', bot: 'b1', number: 60, task: 't:u60', prompt: 'Approve?', q: 'Approve?', label: 'Yes' } as any)).ok, false)

  // CLI omits eventId on UNCHANGED item (same updatedAt, text, options) -> preserves e501
  cliQuestion = { text: cliQuestion.text, ask: bundleAsk, partiallyAnswered: true }
  const snapSame = await svc.snapshot(undefined, true)
  assert.equal(snapSame.items.find((r: any) => r[1] === 50)[6].eventId, 'e501')

  // CLI omits eventId on CHANGED/NEW item (updatedAt changed!) -> MUST NOT inherit e501 without evidence!
  cliUpdatedAt = 5999
  const snapNew = await svc.snapshot(undefined, true)
  assert.equal(snapNew.items.find((r: any) => r[1] === 50)[6].eventId, undefined)
  // Stale request with old e501 is now refused because live row has no matching e501
  assert.equal((await svc.openItem({ bot: 'b1', number: 50, task: 't:u50', q: bAsk.q, eventId: 'e501', copy: 'Old' } as any)).ok, false)
  assert.equal((await (svc as any).copyAnswer({ text: 'Old', bot: 'b1', number: 50, task: 't:u50', q: bAsk.q, eventId: 'e501', stale: false })).ok, false)
  book.stop()
})

test('2) noteOpened refuses copied=false and worker never reports copy failure as opened', async () => {
  const run = async (args: string[]) => {
    const cmd = args.join(' ')
    if (cmd === 'bot list') return { bots: [{ id: 'b1', name: 'Office' }], clients: [] }
    if (cmd.startsWith('bot item list')) return { items: [
      { uid: 'u7', number: 7, title: 'Check', status: 'needs_you', question: { eventId: 'e701', text: 'Go?', ask: { questions: [{ prompt: 'Go?', options: [{ label: 'Yes' }, { label: 'No' }] }] } }, updatedAt: 1000 }
    ] }
    if (cmd.startsWith('bot chats')) return { chats: [] }
    if (cmd.startsWith('worktree ps')) return { worktrees: [] }
    if (cmd.startsWith('orchestration worker-list')) return { workers: [] }
    if (cmd.startsWith('orchestration inbox')) return { messages: [] }
    if (cmd === 'automations list') return { automations: [] }
    throw Error(cmd)
  }
  const svc = createService(run as any, Date.now, undefined, {
    opener: { platform: 'darwin', copy: async () => false, openUrl: async () => true }
  } as any)
  await svc.snapshot(undefined, true)
  const book = createAnswerBook({ service: () => svc } as any)
  const res = await svc.openItem({ bot: 'b1', number: 7, task: 't:u7', q: 'Go?', eventId: 'e701', copy: 'Custom' } as any)
  assert.equal(res.ok, true)
  assert.equal(res.copied, false)
  const noted = await (book as any).noteOpened({ bot: 'b1', number: 7, task: 't:u7', q: 'Go?', eventId: 'e701', label: 'Custom', copied: false })
  assert.equal(noted.ok, false)
  assert.deepEqual((await book.list()).list, [])
  book.stop()
})

test('3) Chrome: e501/501 flip preserves draft, two-window opened dismiss & out-of-order sync, copied=false non-success, IME protection on other-window notice, list stale-dismiss, no unverified clipboard fallback, web ACTION_SEL', { skip: !hasChrome }, () =>
  withPanel('qfix-a-', e => assert.deepEqual(e, []), a =>
    withPanel('qfix-b-', e => assert.deepEqual(e, []), async b => {
      const s = crowd(), botA = bots[0]
      const qCli = item(botA, 12, 'needs_you', 'Release Check', {
        eventId: 'e501',
        partiallyAnswered: true,
        options: [{ prompt: 'Ship?', options: ['Yes', 'No'] }]
      }, 'Ship?')
      s.items = [qCli]

      for (const p of [a, b]) {
        await p.boot(s, { width: 1200, height: 1000 })
        await p.press('#tab-now')
        await p.waitFor("document.querySelector('#now .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]')")
      }

      // (a) Type Korean draft in Window A, then receive DB live event with numeric '501' (same canonical event!)
      const taSel = '#now .dq[data-task="t:u12"] textarea[data-act="other-input"]'
      await a.evalJs(`(() => {
        const ta = document.querySelector(${JSON.stringify(taSel)});
        window.__taRef = ta;
        ta.focus();
        ta.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        ta.value = '중요한 초안';
        ta.dispatchEvent(new InputEvent('input', { data: '중요한 초안', isComposing: true, bubbles: true }));
      })()`)
      const qDbSame = item(botA, 12, 'needs_you', 'Release Check', {
        eventId: '501',
        partiallyAnswered: true,
        options: [{ prompt: 'Ship?', options: ['Yes', 'No'] }]
      }, 'Ship?')
      await a.evalJs(live({ items: [qDbSame] }))
      await sleep(150)
      assert.deepEqual(await a.evalJs(`(() => {
        const ta = document.querySelector(${JSON.stringify(taSel)});
        return { sameNode: ta === window.__taRef, focused: document.activeElement === ta, value: ta?.value, staleCount: document.querySelectorAll('#now .dq-stale').length };
      })()`), { sameNode: true, focused: true, value: '중요한 초안', staleCount: 0 })

      // (b) While Window A is STILL composing Korean in textarea, Window B broadcasts noteOpened (rev 20)
      // -> Window A must KEEP the exact <textarea> DOM node, focus, and text intact while showing the notice in footer!
      await a.evalJs(live({ answers: { rev: 20, list: [{ id: 'o99', bot: botA, number: 12, q: 'Ship?', eventId: 'e501', label: 'Other win', phase: 'opened', copied: true, at: Date.now() }] } }))
      await sleep(150)
      assert.deepEqual(await a.evalJs(`(() => {
        const ta = document.querySelector(${JSON.stringify(taSel)});
        return { sameNode: ta === window.__taRef, focused: document.activeElement === ta, value: ta?.value, footHasOpened: !!document.querySelector('#now .dq[data-task="t:u12"] .dq-foot.p-opened') };
      })()`), { sameNode: true, focused: true, value: '중요한 초안', footHasOpened: true })

      // While still composing, Cmd+Enter must NOT submit or open!
      await a.evalJs(`document.querySelector(${JSON.stringify(taSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, isComposing: true, bubbles: true, cancelable: true }))`)
      await sleep(60)
      assert.equal(await a.evalJs("__reqs.filter(r => r[0] === 'openItem' || r[0] === 'answer').length"), 0)

      // Finish composition in A
      await a.evalJs(`(() => {
        const ta = document.querySelector(${JSON.stringify(taSel)});
        ta.dispatchEvent(new CompositionEvent('compositionend', { data: '중요한 초안', bubbles: true }));
      })()`)

      // (c) Two-window opened dismiss + out-of-order rev sync + local-only opened distinction on Window B:
      // First verify local-only opened (no id) is preserved across empty worker sync, while worker-tracked opened (with id) IS cleared!
      await b.evalJs(`(() => {
        answers.set(${JSON.stringify(botA + '#12')}, { bot: ${JSON.stringify(botA)}, number: 12, q: 'Ship?', eventId: 'e501', label: 'Local', phase: 'opened', copied: true, at: Date.now() });
        redrawAnswer();
      })()`)
      await b.evalJs(live({ answers: { rev: 19, list: [] } }))
      await sleep(80)
      assert.equal(await b.evalJs("!!document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-foot.p-opened')"), true)
      // Now Window B receives rev 20 (worker-tracked opened o99), then rev 21 (dismissed: []), then stale out-of-order rev 20 again!
      await b.evalJs(live({ answers: { rev: 20, list: [{ id: 'o99', bot: botA, number: 12, q: 'Ship?', eventId: 'e501', label: 'Other win', phase: 'opened', copied: true, at: Date.now() }] } }))
      await sleep(100)
      assert.ok(await b.evalJs("!!document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-foot.p-opened')"))
      // Dismiss broadcast rev 21 -> Window B clears worker-tracked opened!
      await b.evalJs(live({ answers: { rev: 21, list: [] } }))
      await sleep(100)
      assert.equal(await b.evalJs("!!document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-foot.p-opened')"), false)
      // Late out-of-order rev 20 must be ignored!
      await b.evalJs(live({ answers: { rev: 20, list: [{ id: 'o99', bot: botA, number: 12, q: 'Ship?', eventId: 'e501', label: 'Other win', phase: 'opened', copied: true, at: Date.now() }] } }))
      await sleep(80)
      assert.equal(await b.evalJs("!!document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-foot.p-opened')"), false)
      // Window B can now click single-select option cleanly!
      await click(b, ...await b.hover('#now .dq[data-task="t:u12"] .opt[data-i="0"]', .3, .5))
      assert.equal(await b.evalJs("__reqs.filter(r => r[0] === 'answer').length"), 1)
      assert.equal(await b.evalJs("__reqs.filter(r => r[0] === 'answer')[0][1].eventId"), 'e501')

      // (d) copied=false in ansFoot must NOT show green checkmark or "Copied" success text, AND draft/retry stays preserved on openItem copied=false!
      await b.evalJs(live({ answers: { rev: 22, list: [{ id: 'o100', bot: botA, number: 12, q: 'Ship?', eventId: 'e501', label: 'X', phase: 'opened', copied: false, at: Date.now() }] } }))
      await sleep(100)
      const footCheck = await b.evalJs(`(() => {
        const f = document.querySelector('#now .dq[data-task="t:u12"] .dq-foot');
        return { hasOk: !!f?.querySelector('.ok'), text: f?.textContent || '' };
      })()`)
      assert.equal(footCheck.hasOk, false)
      assert.match(footCheck.text, /not copied/i)
      const retryPreserved = await a.evalJs(`(async () => {
        const origReq = orca.plugin.request;
        orca.plugin.request = async (n, arg, opts) => n === 'openItem' ? { ok: true, copied: false } : origReq(n, arg, opts);
        try {
          await doDraftOpen(document.querySelector('#now .dq[data-task="t:u12"]'));
        } finally { orca.plugin.request = origReq; }
        const ta = document.querySelector(${JSON.stringify(taSel)});
        return { val: ta?.value, btnDisabled: !!document.querySelector('#now .dq[data-task="t:u12"] [data-act="draft-open"]')?.disabled, toast: document.querySelector('#toast')?.textContent || '' };
      })()`)
      assert.equal(retryPreserved.val, '중요한 초안')
      assert.equal(retryPreserved.btnDisabled, false)
      assert.match(retryPreserved.toast, /could not copy/i)

      // (e) copyAnswer RPC exception MUST NOT fall back to unverified navigator.clipboard.writeText!
      const clipWritten = await a.evalJs(`(async () => {
        let wrote = '';
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { wrote = t } } });
        const origReq = orca.plugin.request;
        orca.plugin.request = async (n, arg, opts) => { if (n === 'copyAnswer') throw Error('worker disconnected'); return origReq(n, arg, opts); };
        try {
          await doDraftCopy(document.querySelector('#now .dq[data-task="t:u12"]'));
        } finally { orca.plugin.request = origReq; }
        return wrote;
      })()`)
      assert.equal(clipWritten, '')

      // (e2) During active Korean IME composition, if original question changes (e501 -> e502), stale send/open is blocked and uncommitted IME text is preserved in stale banner!
      await a.evalJs(`(() => {
        const ta = document.querySelector(${JSON.stringify(taSel)});
        ta.focus();
        ta.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        ta.value = '조합중 초안';
        ta.dispatchEvent(new InputEvent('input', { data: '조합중 초안', isComposing: true, bubbles: true }));
      })()`)
      const qNextWork = item(botA, 12, 'needs_you', 'Release Check', {
        eventId: 'e502',
        options: [{ prompt: 'Ship?', options: ['Yes', 'No'] }]
      }, 'Ship?')
      await a.evalJs(live({ items: [qNextWork] }))
      await sleep(180)
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] .dq-stale .dq-stale-text')?.textContent"), '조합중 초안')
      assert.equal(await a.evalJs("document.querySelector('#now .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]')?.value"), '')
      assert.equal(await a.evalJs("__reqs.filter(r => r[0] === 'answer').length"), 0)
      // Stale copy with copied:false fails cleanly; with copied:true distinguishes previous draft copy from live reply copy
      await a.press('#now .dq[data-task="t:u12"] [data-act="stale-copy"]')
      await sleep(80)
      assert.match(await a.evalJs("document.querySelector('#toast')?.textContent || ''"), /could not copy/i)
      await a.evalJs(`(() => {
        const orig = orca.plugin.request;
        orca.plugin.request = async (n, arg, opts) => n === 'copyAnswer' ? { ok: true, copied: true } : orig(n, arg, opts);
      })()`)
      await a.press('#now .dq[data-task="t:u12"] [data-act="stale-copy"]')
      await sleep(80)
      assert.match(await a.evalJs("document.querySelector('#toast')?.textContent || ''"), /saved draft from the previous question/i)

      // (f) List view (#bot-list) stale-dismiss immediately removes .dq-stale!
      await a.boot(s, { width: 700, height: 1000, stored: { 'prefs:v1': { botView: 'list', listLook: 'first' } } })
      await a.waitFor("document.querySelector('#bot-list .dq[data-task=\"t:u12\"] textarea[data-act=\"other-input\"]')")
      await a.evalJs(`(() => {
        const ta = document.querySelector('#bot-list .dq[data-task="t:u12"] textarea[data-act="other-input"]');
        ta.focus();
        ta.value = '목록 초안';
        ta.dispatchEvent(new InputEvent('input', { data: '목록 초안', bubbles: true }));
      })()`)
      // Sequential next question e502 arrives -> creates stale banner in list view
      await a.evalJs(live({ items: [qNextWork] }))
      await sleep(180)
      assert.equal(await a.evalJs("document.querySelectorAll('#bot-list .dq-stale').length"), 1)
      await a.press('#bot-list .dq-stale [data-act="stale-dismiss"]')
      await sleep(120)
      assert.equal(await a.evalJs("document.querySelectorAll('#bot-list .dq-stale').length"), 0)

      // (g) Verify web.js ACTION_SEL covers all new question-card actions and all 11 language files have new keys
      const webJs = readFileSync(new URL('./web.js', import.meta.url), 'utf8')
      for (const act of ['toggle-opt', 'pick-bundle', 'draft-copy', 'draft-open', 'draft-cancel', 'stale-copy', 'stale-dismiss']) {
        assert.ok(webJs.includes('[data-act="' + act + '"]'), 'web.js ACTION_SEL missing ' + act)
      }
      for (const tag of 'en ko ja zh-CN zh-TW es fr de pt ru tr'.split(' ')) {
        const raw = readFileSync(new URL('./lang-' + tag + '.js', import.meta.url), 'utf8')
        const dict = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
        for (const k of ['work.draftOpenedNoCopyFoot', 'work.staleCopied', 'work.draftCopied', 'work.draftOpenedOther']) {
          assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, tag + ' missing ' + k)
        }
      }
    })
  )
)
