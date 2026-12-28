// 0.16.0: the browser view and the Tailscale address: absent at start, comes, goes, comes back; and what is still refused.
import { putLayout, webFor } from './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import * as main from './worker.mjs'
import { identityFrom } from './web.mjs'

const HOST = 'den-desktop.home.example.ts.net'
const ID: any = identityFrom({ BackendState: 'Running', User: { 1: { LoginName: 'owner@example.com' } }, Self: { UserID: 1, DNSName: HOST + '.', TailscaleIPs: ['100.64.0.1'] },
  Peer: { a: { UserID: 1, DNSName: 'phone.home.example.ts.net.', TailscaleIPs: ['100.64.0.9'] } } })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const get = (port: number, headers: any = {}): Promise<number> => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path: '/', headers, agent: false }, r => { r.resume(); ok(r.statusCode!) }).on('error', no))

// web: the devices, or null for a file that does not turn it on.
async function boot(web: any, address: () => boolean, more: any = {}) {
  const prev = { ...main.webDeps }, looks: any[] = [], keeps: any[] = [], servers: any[] = []
  let event: any = () => {}, reads = 0
  web === null ? putLayout(null) : webFor(web)
  const list = (l: any[]) => (fn: any) => { l.push(fn); return () => { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1) } }
  Object.assign(main.webDeps, { port: 0, identity: async () => null, peer: async () => 'other', here: address, watch: list(looks), every: list(keeps), onServer: (s: any) => servers.push(s), ...more.deps })
  main.default({ panels: { handle() {}, post() {} }, events: { on: (_: string, f: any) => { event = f } }, storage: { get: async () => null, set: async () => {}, keys: async () => ['answers'] },
    settings: { get: async () => { reads++; return null }, onDidChange() {} } })
  await wait(60)
  return { looks, keeps, servers, get reads() { return reads }, up: () => servers.filter(s => s.server.listening).length,
    look: async () => { for (const f of [...looks]) await f(); await wait(60) }, put: async (v: any) => { putLayout(v); event({}); await wait(60) },
    stop: async () => { await main.deactivate(); Object.assign(main.webDeps, prev); putLayout(null) } }
}

test('reboot: no address at start, then it comes, goes and comes back: the view follows, and a short drop closes nothing', async () => {
  let here = false
  const w = await boot('phone', () => here)
  try {
    assert.equal(w.up(), 0); assert.equal(w.looks.length, 1, 'it looks for the address')
    assert.equal(w.keeps.length, 1, 'and is kept alive meanwhile')
    const reads = w.reads
    await w.look(); await w.look()
    assert.equal(w.reads, reads, 'a look with nothing new asks Orca nothing'); assert.equal(w.up(), 0)
    here = true; await w.look()
    assert.equal(w.up(), 1, 'on at the first look after the address came')
    await w.look(); assert.equal(w.servers.length, 1, 'not started twice')
    here = false; await w.look(); here = true; await w.look()
    assert.equal(w.servers.length, 1); assert.equal(w.up(), 1, 'one missed look keeps it')
    here = false; await w.look(); await w.look()
    assert.equal(w.up(), 0, 'gone for two looks: off'); assert.equal(w.looks.length, 1, 'still looking')
    here = true; await w.look()
    assert.equal(w.up(), 1); assert.equal(w.servers.length, 2, 'back')
    await w.put(null)
    assert.equal(w.up(), 0); assert.equal(w.looks.length + w.keeps.length, 0, 'off: nothing looks, nothing is kept alive')
    await w.put({ web: { on: true, devices: ['phone'] } }); assert.equal(w.up(), 1)
  } finally { await w.stop() }
  assert.equal(w.up(), 0); assert.equal(w.looks.length + w.keeps.length, 0)
})

test('reboot: the layout file cannot be read and there is no address yet: off, and on once both are there', async () => {
  let here = false
  const w = await boot(null, () => here)
  try {
    await w.put('{ "web": { "on": true, "devices": ["phone"] '); assert.equal(w.looks.length, 0, 'nothing waits for an address')
    await w.put({ web: { on: true, devices: ['phone'] } })
    assert.equal(w.up(), 0); here = true; await w.look(); assert.equal(w.up(), 1)
  } finally { await w.stop() }
})

test('a view that came up by itself still refuses: no Tailscale answer, an odd one, no list', async () => {
  const good = { host: HOST, 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'owner@example.com' }
  let here = false
  for (const [name, web, more] of [
    ['identity unreadable', 'phone', {}],
    ['identity empty', 'phone', { deps: { identity: async () => identityFrom({ BackendState: 'Running', Self: {} }) } }],
    ['no list', '', { deps: { identity: async () => ID } }],
    ['list is no device name', '*', { deps: { identity: async () => ID } }]
  ] as [string, any, any][]) {
    here = false
    const w = await boot(web, () => here, more)
    try {
      here = true; await w.look()
      const port = w.servers.at(-1).server.address().port
      for (const h of [good, {}]) { const c = await get(port, h); assert.ok([403, 421, 503].includes(c), name + ' ' + c) }
    } finally { await w.stop() }
  }
  // The same request with everything right, so that the refusals above are not refusals of a bad request.
  here = false
  const w = await boot('phone', () => here, { deps: { identity: async () => ID } })
  try { here = true; await w.look(); assert.equal(await get(w.servers.at(-1).server.address().port, good), 200) } finally { await w.stop() }
})

test('without web in the layout file nothing of the view starts: no port, no look for an address, no tailscale, no lsof; a file that comes later turns it on', async () => {
  const asked: string[] = [], spy = (what: string, v: any) => async () => { asked.push(what); return v }
  const w = await boot(null, () => { asked.push('here'); return true }, { deps: { identity: spy('tailscale status', ID), peer: spy('lsof', 'other'), address: spy('tailscale serve', '') } })
  try {
    for (const v of [{ v: 1 }, { otherComputers: false }, { web: { on: false, devices: ['phone'] } }]) await w.put(v)
    assert.deepEqual([asked, w.servers.length, w.looks.length, w.keeps.length], [[], 0, 0, 0])
    await w.put({ web: { on: true, devices: ['phone'] } }); assert.equal(w.up(), 1); assert.ok(asked.includes('tailscale status'))
  } finally { await w.stop() }
})

test('what the file may say of the view: an odd value turns it off and is named on the screen; what the panel gets says nothing of it', () => {
  const { read, view }: any = (globalThis as any).BotLayout, web = (v: any) => { const l = read({ web: v }); return [l.web.on, l.web.devices, l.web.usageDetails, l.odd] }
  assert.deepEqual(read({}).web, { on: false, devices: '', usageDetails: false }); assert.deepEqual(read({}).odd, [])
  assert.deepEqual(web({ on: true, devices: ['phone', ' host-a ', 'my phone', '', 'a,b'] }), [true, 'phone,host-a,my?phone,?,a?b', false, []])
  assert.deepEqual(web({ on: true, usageDetails: true }), [true, '', true, []])
  assert.deepEqual(web({ on: true }), [true, '', false, []]); assert.deepEqual(web({ on: false, devices: ['phone'], usageDetails: true }), [false, '', false, []])
  for (const [v, odd] of [[null, ['web']], [true, ['web']], [{}, ['web.on']], [{ on: 'yes', devices: ['phone'] }, ['web.on']], [{ on: true, devices: 'phone' }, ['web.devices']], [{ on: true, devices: null }, ['web.devices']], [{ on: true, devices: ['phone', {}] }, ['web.devices']], [{ on: true, usageDetails: 'yes' }, ['web.usageDetails']]] as any) assert.deepEqual(web(v), [false, '', false, odd], JSON.stringify(v))
  assert.ok(!JSON.stringify(view(read({ web: { on: true, devices: ['phone'], usageDetails: true } }))).includes('phone'))
})
