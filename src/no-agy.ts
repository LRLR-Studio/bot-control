// Import this first in a test that starts the worker: no test runs the real `agy`. It would use the
// account of whoever runs the tests, and `agy acp` leaves an empty conversation there.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.AGY_CLI_COMMAND = '/nonexistent/agy'
// Nor does it take this computer's remaining-usage.json for one that is in use: no scan on its own, nothing written there.
const { usageDeps, layoutDeps }: any = await import('./worker.mjs')
usageDeps.exists = () => false
// Nor this computer's layout file, which may turn the browser view on: the worker's is in a folder of the test's own.
const dir = layoutDeps.dir = mkdtempSync(join(tmpdir(), 'bc-layout-')), FILE = join(dir, 'layout.json')
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
// The file's text, or its content; null: no file.
export const putLayout = (v: any) => v === null ? rmSync(FILE, { force: true }) : writeFileSync(FILE, typeof v === 'string' ? v : JSON.stringify(v))
// The browser view turned on for these devices ('a, b'); anything but a text is put into the file as it is.
export const webFor = (devices: any = '') => putLayout({ v: 1, web: { on: true, devices: typeof devices === 'string' ? devices.split(',').map(d => d.trim()).filter(Boolean) : devices } })
