// The person's picture, chosen in the settings: from a file, dropped or pasted, cut in the round, and stored small. Real Chrome, real pictures, and
// the worker's own writing behind it (setup-helper.ts), in a throwaway folder.
import { assert, test } from 'orca/testing'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup } from './setup-helper.ts'

const skip = { skip: !hasChrome && 'no Chrome' }
// A picture made in the page: noise in two colours, so it does not get small by itself. Its left half is red, its right half blue.
const MADE = `async (w, h, type) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#d01010'; x.fillRect(0, 0, w / 2, h); x.fillStyle = '#1010d0'; x.fillRect(w / 2, 0, w / 2, h); for (let i = 0; i < 9000; i++) { x.fillStyle = 'rgb(' + [Math.random(), Math.random(), Math.random()].map(v => v * 255 | 0) + ')'; x.fillRect(Math.random() * w, Math.random() * h, w / 160, h / 160) }
  const b = new Uint8Array(await (await c.convertToBlob({ type })).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 9000) t += String.fromCharCode(...b.subarray(i, i + 9000)); return btoa(t) }`
const made = async (p: any, w: number, h: number, type = 'image/png') => Buffer.from(await p.evalJs(`(${MADE})(${w}, ${h}, '${type}')`), 'base64')
const choose = async (p: any, file: string) => { const { root } = await p.send('DOM.getDocument'), { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#pic-file' }); await p.send('DOM.setFileInputFiles', { files: [file], nodeId }); await sleep(100) }
const CARD = `(() => { const i = document.querySelector('.me .av img'); return i && i.naturalWidth && i.offsetWidth ? i.naturalWidth + 'x' + i.naturalHeight : document.querySelector('.me .av em').offsetWidth ? 'letter' : 'nothing' })()`
const SAYS = `document.querySelector('#e-pic').hidden ? '' : document.querySelector('#e-pic').textContent`
const inFolder = async (f: (dir: string) => Promise<void>) => { const d = mkdtempSync(join(tmpdir(), 'bc-pics-')); try { await f(d) } finally { rmSync(d, { recursive: true, force: true }) } }

test('a chosen PNG stands in the purple card after one press, small, and after a restart; Remove brings the letter back', skip, () => inFolder(dir => withSetup('bc-pic-', {}, async ({ p, s, settings, settled, start }) => {
  const file = join(dir, 'me.png'); writeFileSync(file, await made(p, 1200, 800)); assert.equal(await p.evalJs(CARD), 'letter')
  await settings(); await p.press('#b-photo', 0, .5, .5); await choose(p, file); await p.waitFor(`document.querySelector('#pic-use')`); assert.equal(s.has(), false, 'nothing is stored before it is used')
  await p.press('#pic-use', 0, .5, .5); await p.waitFor(CARD + ` === '192x192'`); await settled()
  const name = s.json().owner.photo, bytes = readFileSync(s.at(name)); assert.match(name, /^screen-[0-9a-f]{12}\.webp$/); assert.ok(bytes.length <= 13312 && bytes.toString('latin1', 8, 12) === 'WEBP', bytes.length + ' bytes')
  assert.deepEqual(await p.evalJs(`[setupPage, document.activeElement.id, document.querySelector('#b-photo').textContent, document.querySelector('.s-round img').naturalWidth]`), [null, 'b-photo', 'Change picture…', 192])
  await start(); await p.waitFor(CARD + ` === '192x192'`); await settings(); await p.press('#b-nophoto', 0, .5, .5); await p.waitFor(CARD + ` === 'letter'`); assert.equal(s.json().owner, undefined); assert.ok(s.has(name), 'the file itself stays')
  await settled(); await p.press('#s-undo', 0, .5, .5); await p.waitFor(CARD + ` === '192x192'`)
})))

test('dropped and pasted work without the file button; the picture goes with the hand, the arrows and the zoom, and never leaves the round', skip, () => withSetup('bc-pic-drop-', {}, async ({ p, s, settings, settled }) => {
  const give = (kind: string) => p.evalJs(`(async () => { const t = await (${MADE})(400, 200, 'image/png'), f = new File([Uint8Array.from(atob(t), c => c.charCodeAt(0))], 'x.png', { type: 'image/png' }), d = new DataTransfer(); d.items.add(f)
    ${kind === 'drop' ? `for (const n of ['dragover', 'drop']) document.querySelector('#pic-in').dispatchEvent(new DragEvent(n, { dataTransfer: d, bubbles: true, cancelable: true }))` : `document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))`} })()`)
  const at = () => p.evalJs(`[setupPage.pic.x, setupPage.pic.y, setupPage.pic.zoom].map(v => +v.toFixed(3))`)
  await settings()
  for (const kind of ['drop', 'paste']) {
    await p.press('#b-photo', 0, .5, .5); await give(kind); await p.waitFor(`document.querySelector('#pic-stage')`); assert.deepEqual(await at(), [0, 0, 1])
    await p.drag(...(await p.at('#pic-stage', .5, .5)), 60, 40); assert.deepEqual(await at(), [.25, 0, 1], 'with the hand, and up and down there is nothing more of it')
    await p.drag(...(await p.at('#pic-stage', .5, .5)), 200, 0); await sleep(30); assert.deepEqual(await at(), [.5, 0, 1], 'to its edge at the most')
    await p.press('#pic-cancel', 0, .5, .5); assert.equal(s.has(), false); assert.equal(await p.evalJs('document.activeElement.id'), 'b-photo')
  }
  await p.press('#b-photo', 0, .5, .5); await give('paste'); await p.waitFor(`document.activeElement?.id === 'pic-stage'`); for (let i = 0; i < 40; i++) await p.key('ArrowRight'); assert.deepEqual(await at(), [.5, 0, 1])
  // Let go of the slider, the picture is still there.
  const ink = `(() => { const c = document.querySelector('#pic-stage canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n / (d.length / 4) })()`, full = await p.evalJs(ink); assert.ok(full > .5)
  await p.drag(...(await p.at('#pic-zoom', .05, .5)), 60, 0); await sleep(60); assert.ok((await at())[2] > 1.2, 'the slider was drawn along'); assert.ok(await p.evalJs(ink) >= full - .01, 'nothing went blank');
  for (const z of [1, 2]) await p.evalJs(`{ const z = document.querySelector('#pic-zoom'); z.value = ${z}; z.dispatchEvent(new Event('input', { bubbles: true })) } 0`); await p.press('#pic-stage', 0, .5, .5); await p.key('ArrowDown'); assert.deepEqual(await at(), [1, .02, 2])
  await p.press('#pic-use', 0, .5, .5); await p.waitFor(CARD + ` === '192x192'`)
  assert.equal(await p.evalJs(`(() => { const i = document.querySelector('.me .av img'), c = new OffscreenCanvas(192, 192), x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, 192, 192).data; let r = 0, b = 0; for (let j = 0; j < d.length; j += 4) { r += d[j]; b += d[j + 2] } return r > b * 1.5 })()`), true, 'its left half was moved into the round')
  await settled()
}))

test('a photo of 4000 px ends at 13 KB or less; a drawing (SVG) becomes a picture; a text named .png is said not to be one', skip, () => inFolder(dir => withSetup('bc-pic-big-', {}, async ({ p, s, settings, settled }) => {
  const put = (n: string, b: any) => { writeFileSync(join(dir, n), b); return join(dir, n) }, size = () => readFileSync(s.at(s.json().owner.photo)).length
  await settings(); await p.press('#b-photo', 0, .5, .5); await choose(p, put('note.png', 'only a text')); await p.waitFor(SAYS); assert.equal(await p.evalJs(SAYS), 'This is not a PNG, JPEG, WebP or SVG picture.')
  await choose(p, put('big.jpg', await made(p, 4000, 3000, 'image/jpeg'))); await p.waitFor(`document.querySelector('#pic-use')`); assert.equal(await p.evalJs(SAYS), ''); await p.press('#pic-use', 0, .5, .5); await p.waitFor(CARD + ` === '192x192'`); assert.ok(size() <= 13312, size() + ' bytes'); await settled()
  await p.press('#b-photo', 0, .5, .5); await choose(p, put('d.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="teal"/></svg>')); await p.waitFor(`document.querySelector('#pic-use')`); const was = s.json().owner.photo; await p.press('#pic-use', 0, .5, .5); await p.waitFor('!setupPage'); await settled(); assert.notEqual(s.json().owner.photo, was); assert.ok(size() < 2000)
})))

test('other names are kept as a list, and a changed picture leaves a turned map as it is', skip, () => inFolder(dir => withSetup('bc-pic-names-', {}, async ({ p, s, settings, type, settled }) => {
  await settings(); await type('#f-names', ' Sam,  the boss ,Sam'); await settled(); assert.deepEqual(s.json().owner.names, ['Sam', 'the boss']); assert.equal(await p.evalJs(`document.querySelector('#f-names').value`), 'Sam, the boss')
  await type('#f-names', Array.from({ length: 11 }, (_, i) => 'n' + i).join()); await settled(); assert.equal(await p.evalJs(`document.querySelector('#e-names').textContent`), 'Ten names are the most.'); assert.equal(s.json().owner.names.length, 2); await p.key('Escape')
  await p.drag(...(await p.blank()), 160, 0); await p.rest(); const was = await p.map(); assert.equal(was.front, false, 'turned')
  await p.press('#b-photo', 0, .5, .5); const f = join(dir, 'a.png'); writeFileSync(f, await made(p, 300, 300)); await choose(p, f); await p.waitFor(`document.querySelector('#pic-use')`); await p.press('#pic-use', 0, .5, .5); await p.waitFor(CARD + ` === '192x192'`); await settled(); assert.deepEqual((await p.map()).cam, was.cam)
})))
