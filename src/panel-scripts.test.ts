// The panel's scripts are classic ones: they share one space of names. Two of them with the same name at the top either stop the whole
// panel (const, let, class) or quietly take each other's place (function, var).
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('.', import.meta.url)), html = readFileSync(SRC + 'panel.html', 'utf8')
const files = [...html.matchAll(/<script src="\.\/([\w-]+\.js)">/g)].map(m => m[1])
// What stands at the top of each: the engine itself takes the names in before the first line runs, and that line stops it there.
function clashes(sources: [string, string][]) {
  const out: string[] = [], all = vm.createContext({}), taken = new Map<string, string>(), stop = {}
  for (const [name, code] of sources) {
    const enter = (ctx: vm.Context) => { try { vm.runInContext('throw __stop;' + code, ctx, { filename: name }) } catch (e: any) { if (e !== stop) return String(e.message); } return '' }
    const alone = vm.createContext({ __stop: stop }), before = new Set(Object.getOwnPropertyNames(alone)); assert.equal(enter(alone), '', name)
    ;(all as any).__stop = stop; const says = enter(all); if (says) out.push(`${name}: ${says}`)
    for (const n of Object.getOwnPropertyNames(alone)) if (!before.has(n)) { if (taken.has(n)) out.push(`${name}: ${n} is also in ${taken.get(n)}`); else taken.set(n, name) }
  }
  return out
}

test('no two of the panel’s scripts have the same name at the top', () => {
  assert.ok(files.length > 15 && files.includes('panel.js') && files.at(-1) === 'panel-hover.js', files.join())
  assert.deepEqual(clashes(files.map(f => [f, readFileSync(SRC + f, 'utf8')])), [])
  // It would be seen: two consts, a const beside a function, two functions, a name in a list, and not one inside a function.
  const seen = (a: string, b: string) => clashes([['a.js', a], ['b.js', b]]).length
  assert.deepEqual([seen('const x=1', 'const x=2'), seen('const x=1,y=2', 'function y(){}'), seen('function f(){}', 'function f(){}'), seen('const {p,q:[r]}=z', 'let r'), seen('const x=1', 'function f(){const x=2}')], [1, 1, 1, 1, 0])
})

test('the shown project changes in one place only', () => {
  const places = files.flatMap(f => [...readFileSync(SRC + f, 'utf8').matchAll(/ui\.project\s*=(?!=)/g)].map(() => f))
  assert.deepEqual([...new Set(places)], ['panel-tabs.js']); assert.equal(places.length, 2, 'both in projectTo')
})
