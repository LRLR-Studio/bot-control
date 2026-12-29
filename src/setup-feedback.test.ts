import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
import { hasChrome, sleep } from './chrome-helper.ts'
import { withSetup, side } from './setup-helper.ts'

const layout = { v: 1, projects: [{ id: 'harbor', name: 'Harbor' }, { id: 'meadow', name: 'Meadow' }],
  bots: { 'id-harbor-gift': { project: 'harbor', role: 'remote' } } }
const files = { 'layout.json': layout }
const skip = { skip: !hasChrome && 'no Chrome' }

test('the folder must allow the temporary file even if layout.json is writable', async () => {
  const s = side(files)
  try {
    chmodSync(s.dir, 0o555)
    assert.equal((await s.form()).state, 'locked')
    chmodSync(s.dir, 0o755)
    assert.equal((await s.form()).state, 'ready')
  } finally { chmodSync(s.dir, 0o700); s.remove() }
})

test('a second change made by the same press cannot dismiss a new conflict', skip, () =>
  withSetup('rem1031-conflict-', { files, slow: 60 }, async ({ p, s, settings, type, settled }) => {
    await settings()
    await p.press('#p-harbor')
    await type('#f-p-name', 'Pier', false)
    writeFileSync(s.at(), JSON.stringify({ ...layout, note: 1 }))
    await p.press('#side-top', 0, .5, .5)
    await settled()
    await p.waitFor('setupForm.projects[0].side==="top"')
    assert.equal(s.json().projects[0].name, 'Harbor')
    const why = 'document.querySelector("#e-p-name").textContent'
    assert.match(await p.evalJs(why), /changed elsewhere/)
    await p.press('#side-left')
    await settled()
    assert.equal(await p.evalJs(why), '')
  }))

test('a rejected name stays with its error after another setting is saved', skip, () =>
  withSetup('rem1031-name-', { files }, async ({ p, settings, type, settled }) => {
    await settings()
    await p.press('#p-harbor')
    await type('#f-p-name', 'Meadow', false)
    await p.press('#side-top')
    await settled()
    assert.match(await p.evalJs('document.querySelector("#e-p-name").textContent'), /already/)
    assert.equal(await p.evalJs('document.querySelector("#f-p-name").value'), 'Meadow')
    await p.press('#f-p-name')
    await p.key('Escape')
    assert.equal(await p.evalJs('document.querySelector("#e-p-name").hidden'), true)
  }))

test('repairing JSON also clears the field warning after a trip to another page', skip, () =>
  withSetup('rem1031-json-', { files }, async ({ p, s, settings, type, settled, tell }) => {
    await settings()
    writeFileSync(s.at(), '{')
    await type('#f-names', 'Alex')
    await settled()
    await p.waitFor('setupForm.state==="broken"')
    await p.press('#p-harbor')
    await p.press('#s-back')
    writeFileSync(s.at(), JSON.stringify(layout))
    await tell({ reload: true })
    await p.waitFor('setupForm.state==="ready"')
    assert.deepEqual(await p.evalJs('[document.querySelector("#e-names").hidden,document.querySelector("#f-names").getAttribute("aria-invalid")]'), [true, 'false'])
  }))

test('a project with only remote bots explains why none can join a new group', skip, () =>
  withSetup('rem1031-away-', { files }, async ({ p, settings }) => {
    await settings()
    await p.press('#p-harbor')
    await p.press('#b-group')
    assert.match(await p.evalJs('document.querySelector("#s-page").innerText'), /another computer/)
  }))

test('a second press at Done cannot open the picture behind it', skip, () =>
  withSetup('rem1031-twice-', { files }, async ({ p, s, settings, type }) => {
    await settings()
    await p.press('#p-harbor')
    await p.press('#b-group')
    await type('#f-g-new', 'Crew', false)
    await p.press('#b-done', 0, .5, .5)
    await p.waitFor('setupPage?.kind==="project"')
    // Reproduce the second hit regardless of the system font and button coordinates.
    const pic = 'document.querySelector("#b-logo-harbor")'
    await p.evalJs(pic+'.dispatchEvent(new MouseEvent("click",{bubbles:true,detail:2}))')
    assert.equal(await p.evalJs('setupPage.kind'), 'project')
    assert.equal(s.json().projects[0].groups.length, 1)
    await sleep(450)
    await p.press('#b-logo-harbor')
    assert.equal(await p.evalJs('setupPage.kind'), 'picture')
  }))

test('a cut-off PNG never becomes a blank picture to save', skip, () =>
  withSetup('rem1031-cut-', { files }, async ({ p, settings }) => {
    await settings()
    await p.press('#b-photo')
    const tryFile = (cut: number) => p.evalJs(`(async () => {
      const c = new OffscreenCanvas(90, 90)
      c.getContext('2d').fillRect(0,0,90,90)
      const png = await c.convertToBlob({type:'image/png'})
      await setupPage.take(new File([png.slice(0,png.size-${cut})], 'icon.png'))
      return [!!document.querySelector('#pic-use'), document.querySelector('#e-pic').hidden]
    })()`)
    assert.deepEqual(await tryFile(12), [false, false])
    assert.deepEqual(await tryFile(0), [true, true])
  }))
