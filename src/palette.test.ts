// The colours a project can have (palette.js): each can be read on its page and stands apart from the two that mean something.
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import './palette.js'
const { SWATCHES, MEANS, PAGE, pairOf, near, contrast, apart, asHex } = (globalThis as any).BotPalette

test('the six ready ones: contrast, far from purple and green, and each its own; the two that mean something are the page’s', () => {
  assert.equal(SWATCHES.length, 6)
  for (const s of SWATCHES) { assert.ok(contrast(s.light, PAGE.light) >= 5.8 && contrast(s.dark, PAGE.dark) >= 7.9, s.name); assert.equal(near(s), ''); for (const t of ['light', 'dark']) { assert.ok(apart(s[t], MEANS.purple[t]) >= 20 && apart(s[t], MEANS.green[t]) >= 11.9, s.name + ' ' + t); for (const o of SWATCHES) if (o !== s) assert.ok(apart(s[t], o[t]) > 6, s.name + ' ' + o.name + ' ' + t + ' ' + apart(s[t], o[t])) } }
  const page = readFileSync(new URL('./panel.html', import.meta.url), 'utf8'); for (const [name, k] of [['--owner', 'purple'], ['--mint', 'green']]) for (const t of ['light', 'dark']) assert.ok(page.includes(name + ':' + MEANS[k][t] + ';'), name + ' ' + t)
})
test('a pair from any one colour can be read on both pages and keeps the colour where it can', () => {
  for (const h of ['#f5b800', '#1b2a6b', '#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#808080', '#2f9e8f']) { const p = pairOf(h); assert.ok(contrast(p.light, PAGE.light) >= 4.5 && contrast(p.dark, PAGE.dark) >= 4.5, h + JSON.stringify(p)); if (contrast(h, PAGE.light) >= 4.5) assert.equal(p.light, h); if (contrast(h, PAGE.dark) >= 4.5) assert.equal(p.dark, h) }
  assert.equal(pairOf('#f5b800').dark, '#f5b800'); assert.equal(pairOf('#1b2a6b').light, '#1b2a6b')
})
test('close to purple or green is said; what is typed is read as people write it', () => {
  assert.equal(near(pairOf('#8250df')), 'purple'); assert.equal(near(pairOf('#22863a')), 'green'); assert.equal(near(pairOf('#a34a00')), '')
  for (const [t, h] of [['#2F9E8F', '#2f9e8f'], [' 2f9e8f', '#2f9e8f'], ['#2ba', '#22bbaa'], ['teal', ''], ['#12345', ''], ['', ''], ['#gg0000', '']]) assert.equal(asHex(t), h)
})
