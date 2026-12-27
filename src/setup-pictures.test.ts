// The pictures of projects, of the bots of all projects and of the AIs, and a project's logo, chosen in the settings (setup-helper.ts, a throwaway folder).
import { assert, test } from 'orca/testing'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hasChrome, sleep } from './chrome-helper.ts'
import { side, withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }, id = (n: string) => 'id-' + n.toLowerCase()
const TWO = { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'] }, { id: 'meadow', name: 'Meadow', match: ['MEADOW-'] }], bots: { [id('LEAD')]: { project: 'shared', role: 'manager' } } }
const svg = (w: number, h: number, fill = '#0a7ea4') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`
const choose = async (p: any, file: string) => { const { root } = await p.send('DOM.getDocument'), { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#pic-file' }); await p.send('DOM.setFileInputFiles', { files: [file], nodeId }); await p.waitFor(`document.querySelector('#pic-use')`); await sleep(60) }
const size = (sel: string) => `(() => { const i = document.querySelector(${JSON.stringify(sel)}); return i && i.complete && i.naturalWidth ? i.naturalWidth + 'x' + i.naturalHeight : '' })()`
const inFolder = async (f: (put: (n: string, b: any) => string) => Promise<void>) => { const d = mkdtempSync(join(tmpdir(), 'bc-pics-')); try { await f((n, b) => { writeFileSync(join(d, n), b); return join(d, n) }) } finally { rmSync(d, { recursive: true, force: true }) } }

test('a project’s picture stands on its bots, its logo whole on its tab in each style, and Remove takes them away', skip, () => inFolder(put => withSetup('bc-pics-project-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  const use = async (key: string, file: string) => { await p.press('#b-' + key, 0, .5, .5); await choose(p, file); await p.press('#pic-use', 0, .5, .5); await p.waitFor(`setupPage?.kind === 'project'`); await settled(); assert.equal(await p.evalJs('document.activeElement.id'), 'b-' + key) }
  await settings(); await p.press('#p-harbor', 0, .5, .5); await use('icon-harbor', put('a.svg', svg(40, 40))); await p.waitFor(size(`#map [data-bot="${id('HARBOR-BOAT')}"] img.bav`) + ` === '192x192'`); assert.equal(await p.evalJs(`!!document.querySelector('#map [data-bot="${id('MEADOW-LAN')}"] img.bav')`), false)
  await use('logo-harbor', put('wide.svg', svg(600, 100))); await p.waitFor(size('#ptab-harbor .logo-img') + ` === '384x64'`); assert.match(s.json().projects[0].logo.file, /^screen-[0-9a-f]{12}\.webp$/)
  const style = `[document.querySelector('#ptab-harbor').classList.contains('plate'), !!document.querySelector('#ptab-harbor .logo-tint'), [...document.querySelectorAll('[data-do=style]')].find(b => b.getAttribute('aria-checked') === 'true').textContent]`
  assert.deepEqual(await p.evalJs(style), [false, false, 'As it is']); await p.press('#style-plate', 0, .5, .5); await settled(); assert.deepEqual(await p.evalJs(style), [true, false, 'On black']); await p.press('#style-tint', 0, .5, .5); await settled(); assert.deepEqual(await p.evalJs(style), [false, true, 'Text colour'])
  await use('logo-harbor', put('other.svg', svg(100, 300, '#a34a00'))); assert.equal(s.json().projects[0].logo.style, 'tint', 'another picture keeps the style')
  await p.press('#x-logo-harbor', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`document.querySelector('#ptab-harbor .logo-name').textContent`), 'Harbor'); await p.press('#x-icon-harbor', 0, .5, .5); await settled(); assert.equal(await p.evalJs(`!!document.querySelector('#map img.bav')`), false); assert.deepEqual(Object.keys(s.json().projects[0]).sort(), ['id', 'match', 'name'])
})))

test('a mark of an AI begins whole and stands in the Usage card; another one takes its place', skip, () => inFolder(put => withSetup('bc-pics-marks-', { files: { 'layout.json': TWO } }, async ({ p, s, settings, settled }) => {
  await settings(); const order = await p.evalJs(`[...document.querySelectorAll('#set-rows > *')].map(e => e.id || e.textContent.slice(0, 5))`); assert.equal(order[order.indexOf('set-marks') + 1], 'Map', 'the last of Look: ' + order)
  const use = async (f: string) => { await p.press('#b-mark-claude', 0, .5, .5); await choose(p, f); assert.equal(await p.evalJs('setupPage.pic.zoom < 1'), true); await p.press('#pic-use', 0, .5, .5); await p.waitFor('!setupPage'); await settled() }
  await use(put('m.svg', svg(80, 40))); await p.waitFor(size('#set-marks img') + ` === '96x96'`); const first = await p.evalJs(`document.querySelector('#set-marks img').src`), mark = await p.evalJs(`document.querySelector('#usage .ai-claude')?.src || ''`); if (mark) assert.equal(mark, first)
  await use(put('n.svg', svg(40, 80, '#8f1f58'))); await p.waitFor(`document.querySelector('#set-marks img').src !== ${JSON.stringify(first)}`); const now = await p.evalJs(`[document.querySelector('#set-marks img').src, document.querySelector('#usage .ai-claude')?.src || '']`); if (now[1]) assert.equal(now[0], now[1]); assert.equal(mark !== '', now[1] !== '')
  await p.press('#x-mark-claude', 0, .5, .5); await settled(); assert.equal(s.json().usage, undefined)
})))

test('each kind of picture is taken by the worker, and what is too much together is said', async () => {
  const s = side({ 'layout.json': TWO }), rev = async () => (await s.form()).rev, png = (n: number, fill = 0) => Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000100000001008060000001ff3ff61', 'hex'), Buffer.alloc(n, fill)])
  try {
    const keys = ['owner', 'shared', 'icon-harbor', 'logo-harbor', 'icon-meadow', 'logo-meadow', 'mark-claude', 'mark-codex']; for (const [i, key] of keys.entries()) assert.equal((await s.ask('setPicture', { rev: await rev(), key, data: png(21000, i + 1).toString('base64') })).ok, true, key)
    const art = s.file.read().art; assert.deepEqual(Object.keys(art).sort(), [...keys].sort()); const was = s.text(), r = await s.ask('setPicture', { rev: await rev(), key: 'mark-gemini', data: png(21000, 99).toString('base64') }); assert.deepEqual([r.ok, r.why, s.text() === was], [false, 'room', true])
    for (const key of ['icon-nobody', 'mark-other', 'icon-', 'logo']) assert.equal((await s.ask('setPicture', { rev: await rev(), key, data: png(10).toString('base64') })).ok, false, key)
    assert.ok(readFileSync(s.at(s.json().shared.icon)).length > 21000)
  } finally { s.remove() }
})
