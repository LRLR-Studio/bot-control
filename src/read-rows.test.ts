// Gemini limits and Bots on paired computers in the settings, with a real mouse and real keys, on a layout file in a throwaway folder
// (setup-helper.ts). That the worker then reads less is in what-is-read.test.ts.
import { assert, test } from 'orca/testing'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome', timeout: 90000 }, b = (key: string, v: string) => `[data-pref="${key}"][data-v="${v}"]`
const ON = `Object.fromEntries(['askGemini', 'askGrok', 'otherComputers'].map(k => [k, [...document.querySelectorAll('[data-pref=' + k + ']')].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.dataset.v).join()]))`
const SHUT = `[...document.querySelectorAll('[data-pref=askGemini], [data-pref=askGrok], [data-pref=otherComputers]')].map(b => b.getAttribute('aria-disabled')).join()`, SAYS = `(e => e.hidden ? '' : e.textContent)(document.querySelector('#s-say'))`, HELP = `(e => e.hidden ? '' : e.textContent)(document.querySelector('#set-h-askGemini'))`, GROK_HELP = `(e => e.hidden ? '' : e.textContent)(document.querySelector('#set-h-askGrok'))`
const ROWS = `[...document.querySelectorAll('#set-rows .set-n')].map(e => e.textContent).slice(-5)`

test('a press is stored in layout.json at once, is taken back with Undo, and Reset leaves both as they are', skip, () => withSetup('bc-read-rows-', { files: { 'layout.json': { v: 1, note: 'mine' } } }, async ({ p, s, settings, settled }) => {
  await settings(); await settled(); const was = s.text(); assert.deepEqual(await p.evalJs(ROWS), ['Usage', 'Your prompts', 'Gemini limits', 'Grok plan', 'Bots on paired computers']); assert.deepEqual(await p.evalJs(ON), { askGemini: 'limits', askGrok: 'no', otherComputers: 'true' }, 'no file field: the usual'); assert.equal(await p.evalJs(HELP), ''); assert.match(await p.evalJs(GROK_HELP), /grok whoami.*grok usage/)
  await p.press(b('askGemini', 'limits and plan'), 0, .5, .5); await settled(); assert.equal(await p.evalJs(HELP), 'Leaves an empty conversation in Antigravity (agy).'); assert.deepEqual(s.json(), { v: 1, note: 'mine', usage: { askGemini: 'limits and plan' } })
  await p.press('#s-undo', 0, .5, .5); await settled(); assert.equal(s.text(), was); assert.equal((await p.evalJs(ON)).askGemini, 'limits')
  await p.press(b('askGrok', 'plan'), 0, .5, .5); await settled(); assert.equal((await p.evalJs(ON)).askGrok, 'plan'); assert.deepEqual(s.json(), { v: 1, note: 'mine', usage: { askGrok: 'plan' } })
  await p.press('#s-undo', 0, .5, .5); await settled(); assert.equal(s.text(), was); assert.equal((await p.evalJs(ON)).askGrok, 'no')
  await p.press(b('askGemini', 'no'), 0, .5, .5); await p.press(b('otherComputers', 'false'), 0, .5, .5); await settled(); assert.deepEqual(await p.evalJs(ON), { askGemini: 'no', askGrok: 'no', otherComputers: 'false' }); assert.deepEqual([s.json().usage, s.json().otherComputers], [{ askGemini: 'no' }, false])
  await p.press(b('theme', 'dark'), 0, .5, .5); await p.press('#set-reset', 0, .5, .5); await settled(); assert.deepEqual(await p.evalJs(ON), { askGemini: 'no', askGrok: 'no', otherComputers: 'false' }); assert.equal(await p.evalJs('prefsNow.theme'), 'orca')
  // With the keys: an arrow chooses nothing, Enter does. Usage off takes the rows of Gemini and Grok away.
  await p.evalJs(`document.querySelector('${b('otherComputers', 'false')}').focus(); 0`); await p.key('ArrowLeft'); await settled(); assert.equal(s.json().otherComputers, false); await p.key('Enter'); await settled(); assert.equal(s.json().otherComputers, true); assert.equal(await p.evalJs(`document.activeElement.dataset.v`), 'true')
  await p.press(b('usage', 'off'), 0, .5, .5); await sleep(100); assert.deepEqual(await p.evalJs(ROWS.replace('-5', '-3')), ['Usage', 'Your prompts', 'Bots on paired computers']); assert.deepEqual(s.json().usage, { askGemini: 'no' })
}))

test('it is marked at once while the worker is slow; the last of several presses holds', skip, () => withSetup('bc-read-slow-', { files: { 'layout.json': { v: 1 } }, slow: 400 }, async ({ p, s, settings, settled }) => {
  await settings(); await p.waitFor(`!!setupForm`); const k = b('askGemini', 'no'); await p.press(k, 0, .5, .5); assert.equal((await p.evalJs(ON)).askGemini, 'no'); await p.press(b('askGemini', 'limits and plan'), 0, .5, .5); await p.press(k, 0, .5, .5)
  for (let i = 0; i < 12; i++) { assert.equal((await p.evalJs(ON)).askGemini, 'no', 'never another one between'); await sleep(120) } await settled(); assert.deepEqual(s.json().usage, { askGemini: 'no' }); assert.equal(await p.evalJs(SAYS), '')
}))

test('a file that cannot be written or read: the rows are dimmed and it is said why; changed elsewhere meanwhile: said, and the newer one is shown', skip, () => withSetup('bc-read-shut-', { files: { 'layout.json': '{ broken' } }, async ({ p, s, settings, settled }) => {
  const { chmodSync, writeFileSync } = await import('node:fs'); await settings(); await settled(); assert.equal(await p.evalJs(SHUT), 'true,true,true,true,true,true,true'); assert.match(await p.evalJs(SAYS), /not valid JSON/); assert.deepEqual(await p.evalJs(ON), { askGemini: '', askGrok: '', otherComputers: '' }, 'none is said to be so')
  await p.press(b('askGemini', 'no'), 0, .5, .5); await settled(); assert.equal(s.text(), '{ broken')
  const again = async () => { await p.key('Escape'); await sleep(300); await settings(); await settled() }
  writeFileSync(s.at(), '{"v":1,"otherComputers":false}'); chmodSync(s.at(), 0o444); await again(); assert.match(await p.evalJs(SAYS), /write-protected/); assert.equal(await p.evalJs(SHUT), 'true,true,true,true,true,true,true'); assert.deepEqual(await p.evalJs(ON), { askGemini: 'limits', askGrok: 'no', otherComputers: 'false' })
  chmodSync(s.at(), 0o644); await again(); assert.equal(await p.evalJs(SHUT), 'false,false,false,false,false,false,false'); assert.equal(await p.evalJs(SAYS), '')
  writeFileSync(s.at(), '{"v":1,"usage":{"askGemini":"limits and plan"}}'); await p.press(b('askGemini', 'no'), 0, .5, .5); await settled(); assert.match(await p.evalJs(SAYS), /changed elsewhere/); assert.equal((await p.evalJs(ON)).askGemini, 'limits and plan')
  await p.press(b('askGemini', 'no'), 0, .5, .5); await settled(); assert.equal(await p.evalJs(SAYS), ''); assert.deepEqual(s.json().usage, { askGemini: 'no' })
}))

test('the browser view has neither row', skip, () => withSetup('bc-read-web-', { files: { 'layout.json': { v: 1 } } }, async ({ p, settings }) => {
  await settings(); await p.evalJs(`orca.web = { readOnly: true }; drawSettings(); 0`); assert.equal(await p.evalJs(`document.querySelectorAll('[data-pref=askGemini], [data-pref=askGrok], [data-pref=otherComputers]').length`), 0)
}))
