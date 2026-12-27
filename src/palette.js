// The colours a project can have: six ready ones, a light and a dark colour from any one, and whether a colour comes close to one that means
// something. A colour is always a pair { light, dark }, the first for the light page, the second for the dark one.
// Classic script, no page: the settings use it (panel-setup.js), and the tests import it.
// Provides: window.BotPalette { SWATCHES, MEANS, PAGE, pairOf, near, contrast, apart, asHex }.
;(root => {
'use strict'
const PAGE = { light: '#ffffff', dark: '#161b22' }
const SWATCHES = [['Teal', '#00595a', '#2fd6cf'], ['Sky', '#00699b', '#7cc4f0'], ['Yellow', '#7a6200', '#ecd04f'], ['Orange', '#a34a00', '#ffa36b'], ['Pink', '#8f1f58', '#ff9cc4'], ['Stone', '#57534e', '#b8aea3']].map(([name, light, dark]) => ({ name, light, dark }))
// What means something on the map: purple waits for a decision, green works (panel.html --owner, --mint).
const MEANS = { purple: { light: '#7c3aed', dark: '#a970ff' }, green: { light: '#1a7f37', dark: '#3fb950' } }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), lin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4, unlin = c => c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055
const light = h => { const [r, g, b] = rgb(h).map(lin); return .2126 * r + .7152 * g + .0722 * b }
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }
function lab(h) {
  const [r, g, b] = rgb(h).map(lin), [l, m, s] = [.4122214708 * r + .5363325363 * g + .0514459929 * b, .2119034982 * r + .6806995451 * g + .1073969566 * b, .0883024619 * r + .2817188376 * g + .6299787005 * b].map(Math.cbrt)
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]
}
function fromLab([L, a, b]) {
  const [l, m, s] = [L + .3963377774 * a + .2158037573 * b, L - .1055613458 * a - .0638541728 * b, L - .0894841775 * a - 1.291485548 * b].map(v => v ** 3)
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]
}
// The colour of this lightness and hue with as much of its strength as a screen can show.
function shown(L, a, b) {
  const fits = k => fromLab([L, a * k, b * k]).every(c => c >= -.0005 && c <= 1.0005); let lo = 0, hi = 1
  if (fits(1)) lo = 1; else for (let i = 0; i < 20; i++) { const k = (lo + hi) / 2; if (fits(k)) lo = k; else hi = k }
  return '#' + fromLab([L, a * lo, b * lo]).map(c => Math.round(Math.max(0, Math.min(1, unlin(Math.max(0, c)))) * 255).toString(16).padStart(2, '0')).join('')
}
// Darker for the light page, lighter for the dark one, until it can be read there (4.5 to 1); one that can be read stays as it is.
function readable(h, page) {
  if (contrast(h, page) >= 4.5) return h
  const [L, a, b] = lab(h), step = light(page) > .5 ? -.01 : .01; let out = h
  for (let l = L; l >= 0 && l <= 1 && contrast(out, page) < 4.5; l += step) out = shown(l, a, b)
  return out
}
const pairOf = h => ({ light: readable(h, PAGE.light), dark: readable(h, PAGE.dark) })
const apart = (a, b) => { const x = lab(a), y = lab(b); return 100 * Math.hypot(...x.map((v, i) => v - y[i])) }
// 'purple' or 'green' when the pair comes close to it on either page, else ''.
const near = pair => Object.keys(MEANS).find(k => ['light', 'dark'].some(t => apart(pair[t], MEANS[k][t]) < 10)) || ''
// What a person types: "#2F9E8F", "2f9e8f" or "#2ba"; '' when it is no colour.
const asHex = t => { const h = String(t).trim().replace(/^#/, '').toLowerCase(); return /^[0-9a-f]{6}$/.test(h) ? '#' + h : /^[0-9a-f]{3}$/.test(h) ? '#' + [...h].map(c => c + c).join('') : '' }
root.BotPalette = { SWATCHES, MEANS, PAGE, pairOf, near, contrast, apart, asHex }
})(globalThis)
