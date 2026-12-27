// The settings under the rules of the frame that Orca shows a plugin's page in: its Content-Security-Policy, read out of Orca 1.4 as installed (the
// headers it serves a page with), every permission refused, and new windows and downloads stopped. A picture is chosen with the browser's own file
// dialog, dropped with the browser's own drag, and pasted; the colour field and the small WebP work there too. What Orca itself adds is not tested here.
import { assert, test } from 'orca/testing'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup } from './setup-helper.ts'

const POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const CARD = `(() => { const i = document.querySelector('.me .av img'); return i && i.naturalWidth ? i.naturalWidth + 'x' + i.naturalHeight : '' })()`

test('in a frame with the rules of Orca’s own a picture is chosen, dropped and pasted, and a colour is picked', { skip: !hasChrome && 'no Chrome' }, () => withSetup('bc-frame-', { boot: { script: `;window.__broke = []; document.addEventListener('securitypolicyviolation', e => __broke.push(e.violatedDirective + ' ' + e.blockedURI))` }, files: { 'layout.json': { v: 1, projects: [{ id: 'harbor', name: 'Harbor', match: ['HARBOR-'] }] } } }, async ({ p, s, start, settings, settled }) => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-frame-pics-')), file = (n: string, fill: string) => { const f = join(dir, n); writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40" width="60" height="40"><rect width="60" height="40" fill="${fill}"/></svg>`); return f }
  try {
    // The page again, now with the policy on it; nothing else may come from elsewhere.
    p.on('Fetch.requestPaused', async (e: any) => { const { body, base64Encoded } = await p.send('Fetch.getResponseBody', { requestId: e.requestId }); await p.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, { name: 'Content-Security-Policy', value: POLICY }, { name: 'X-Content-Type-Options', value: 'nosniff' }, { name: 'Cache-Control', value: 'no-store' }], body: base64Encoded ? body : Buffer.from(body).toString('base64') }) })
    await p.send('Fetch.enable', { patterns: [{ urlPattern: '*/panel.html', requestStage: 'Response' }] })
    await start()
    assert.equal(await p.evalJs(`new Promise(ok => { const i = new Image(); i.onerror = () => ok('stopped'); i.onload = () => ok('loaded'); i.src = 'http://127.0.0.1:9/x.png' })`), 'stopped'); assert.equal((await p.evalJs('__broke')).length, 1, 'the policy is on this page'); await p.evalJs('__broke.length = 0; 0')
    const use = async () => { await p.waitFor(`document.querySelector('#pic-use')`); await p.press('#pic-use', 0, .5, .5); await p.waitFor('!setupPage'); await p.waitFor(CARD + ` === '192x192'`); await settled(); const n = s.json().owner.photo; assert.equal(readFileSync(s.at(n)).toString('latin1', 8, 12), 'WEBP'); return n }
    await settings()
    // The browser's own dialog, opened by a real press.
    await p.send('Page.setInterceptFileChooserDialog', { enabled: true }); let opened: any = null; p.on('Page.fileChooserOpened', (e: any) => { opened = e })
    await p.press('#b-photo', 0, .5, .5); await p.press('#pic-choose', 0, .5, .5); for (let i = 0; i < 50 && !opened; i++) await sleep(40); assert.ok(opened, 'the dialog opens'); await p.send('DOM.setFileInputFiles', { files: [file('a.svg', '#0a7ea4')], backendNodeId: opened.backendNodeId }); const one = await use()
    // The browser's own drag of a file.
    await p.press('#b-photo', 0, .5, .5); const [x, y] = await p.at('#pic-in', .5, .5), data = { items: [], files: [file('b.svg', '#a34a00')], dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await p.send('Input.dispatchDragEvent', { type, x, y, data }); const two = await use(); assert.notEqual(two, one)
    await p.press('#b-photo', 0, .5, .5); await p.evalJs(`{ const d = new DataTransfer(); d.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" width="9" height="9"><rect width="9" height="9" fill="pink"/></svg>'], 'x.svg', { type: 'image/svg+xml' })); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) } 0`); assert.notEqual(await use(), two)
    await p.press('#p-harbor', 0, .5, .5); await p.press('#sw-other', 0, .5, .5); assert.equal(await p.evalJs(`document.querySelector('#c-any').type`), 'color'); await p.evalJs(`{ const c = document.querySelector('#c-any'); c.value = '#f5b800'; c.dispatchEvent(new Event('change', { bubbles: true })) } 0`); await settled(); assert.equal(s.json().projects[0].color.dark, '#f5b800')
    assert.deepEqual(await p.evalJs('__broke'), [], 'nothing of the page is stopped')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}))
