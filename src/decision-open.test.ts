import assert from 'node:assert/strict'
import test from 'node:test'
import { hasChrome } from './chrome-helper.ts'
import { withPanel, item } from './panel-helper.ts'
import { crowd, bots, make } from './choice-fixture.ts'

test('write in Orca opens the exact item without copying or sending, with or without choices', { skip: !hasChrome }, () =>
  withPanel('rem1031-write-', errors => assert.deepEqual(errors, []), async p => {
    const s = crowd(), bot = bots[0]
    for (const t of [make(bot, 7), make(bot, 7, 0), item(bot, 7, 'needs_you', 'Review'),
      item(bot, 7, 'needs_you', 'Review', { outside: true })]) {
      s.items = [t]
      await p.boot(s, { width: 360, height: 900, stored: { 'prefs:v1': { botView: 'list', listLook: 'compact' } } })
      await p.press('.bl-project [data-row='+bot+'] [data-answer-toggle]')
      const sel = '.bl-response .dq [data-act=item]', el = 'document.querySelector('+JSON.stringify(sel)+')'
      await p.evalJs(el+'.scrollIntoView({block:"center"});0')
      assert.match(await p.evalJs(el+'.innerText'), /Write in Orca/)
      if (t[6]?.options?.[0]?.options.length)
        assert.match(await p.evalJs('document.querySelector(".bl-response .opt").title'), /Message/)
      await p.press(sel, 0, .5, .5)
      assert.deepEqual(await p.evalJs('__reqs.filter(([n])=>["answer","answerUndo","openItem","openChat"].includes(n))'),
        [['openItem', { bot, number: 7, copy: '', task: 't:u7' }]])
    }
  }))

test('Work offers a personal reply in every language and Enter opens only the original item', { skip: !hasChrome }, () =>
  withPanel('rem1031-lang-', errors => assert.deepEqual(errors, []), async p => {
    const s = crowd(), bot = bots[0]
    s.items = [make(bot, 7)]
    for (const language of ['en','ko','ja','zh-CN','zh-TW','es','fr','de','pt','ru','tr']) {
      await p.boot(s, { width: 300, height: 1000, stored: { 'prefs:v1': { language } } })
      await p.press('#tab-now')
      const el = 'document.querySelector("#now .dq [data-act=item]")'
      await p.waitFor(el)
      assert.equal(await p.evalJs('I18.lang'), language)
      assert.equal(await p.evalJs(`(e=>e.textContent.includes(I18.t("work.writeInOrca"))&&e.title===I18.t("work.writeInOrcaTip")
        &&e.offsetWidth>0&&e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1)(${el})`), true, language)
      await p.evalJs(el+'.focus();0')
      await p.key('Enter')
      assert.deepEqual(await p.evalJs('__reqs.filter(([n])=>["answer","answerUndo","openItem","openChat"].includes(n))'),
        [['openItem', { bot, number: 7, copy: '', task: 't:u7' }]], language)
    }
  }))
