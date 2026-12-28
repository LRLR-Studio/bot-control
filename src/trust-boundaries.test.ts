// Who a message is from, words that look like others, long runs of spaces, what an error tells, the folder agy is started in, and the
// browser view when Tailscale's identity cannot be read. All made up: no real Orca, agy or Tailscale; one server on 127.0.0.1, any free port.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DIR = realpathSync(mkdtempSync(join(tmpdir(), 'bc-trust-')))
process.on('exit', () => rmSync(DIR, { recursive: true, force: true }))
const orca = join(DIR, 'orca'); process.env.ORCA_CLI_COMMAND = orca
const says = (body: string) => { writeFileSync(orca, '#!/bin/sh\n' + body + '\n'); chmodSync(orca, 0o755) }
says('exit 0')
await import('./no-agy.ts')
const main: any = await import('./worker.mjs')
const { addRemoteOwners, conversations, senderOf, settleOf }: any = await import('./mail.mjs')
const { askOf }: any = await import('./items.mjs')
const { stripOrcaBlocks }: any = await import('./prompts.mjs')
const { createLayoutFile }: any = await import('./layout-file.mjs')
const { readAgyTier }: any = await import('./usage-agy-plan.mjs')
const { cachedIdentity, createWebServer, identityFrom }: any = await import('./web.mjs')
const { BotState, BotLayout }: any = globalThis

const NOW = Date.parse('2026-12-28T03:00:00Z'), iso = (ms: number) => new Date(ms).toISOString()
const known = new Set(['b1', 'b2', 'b3']), resolve = (n: any) => known.has(n) ? n : null
const owners = () => new Map([['bot:b2', 'b2'], ['orca_session_id:c1', 'b1'], ['orca_session_id:c2', 'b2'], ['orca_session_id:c3', 'b3']])
const mail = (id: string, from: string, claim: any, x = {}) => ({ id, type: 'question', from_handle: from, to_handle: 'orca_session_id:c2', subject: 'Paint the boat', body: 'b', created_at: iso(NOW - 60000), payload: JSON.stringify(claim), ...x })
const lines = (list: any[]) => conversations(list, known, owners(), [], NOW).map((f: any) => f.a + '>' + f.b)

test('a message is from the bot its handle belongs to, whatever it says of itself', () => {
  assert.deepEqual(lines([mail('m', 'orca_session_id:c3', { botRequest: { from: 'b1' } })]), ['b3>b2'])
  assert.deepEqual(lines([mail('m', 'orca_session_id:c1 on Den Desktop', { botRequest: { from: 'b1' } })]), ['b1>b2'])
  assert.deepEqual(lines([mail('m', 'run:elsewhere', { botRequest: { from: 'b1' } })]), ['b1>b2'], 'a handle nobody knows: its own word, as before')
  assert.deepEqual(lines([mail('m', 'orca_session_id:c2', { botRequest: { from: 'b1' } })]), [], 'to itself')
  const asked = mail('q', 'orca_session_id:c1', { botRequest: { from: 'b1' } })
  const reply = mail('r', 'orca_session_id:c3', { requestId: 'q', botAnswer: { from: 'b2' } }, { type: 'status', to_handle: 'orca_session_id:c1' })
  assert.deepEqual(lines([asked, reply]), [], 'an answer of a third bot does not stand as the asked one’s')
  assert.equal(settleOf({ id: 'q', a: 'b1', b: 'b2', time: NOW - 90000, title: 'Paint the boat' }, [], [{ ...reply, id: 's' }], known, owners(), resolve), null)
  assert.equal(senderOf({}, undefined, owners(), resolve), null)
})
test('a claim never takes a handle away from its bot', () => {
  const map = owners(), remote = new Set(['b3'])
  addRemoteOwners(map, [mail('m', 'orca_session_id:c1', { botRequest: { from: 'b3' } }), mail('n', 'orca_session_id:far on Laptop', { botRequest: { from: 'b3' } })], remote, resolve)
  assert.equal(map.get('orca_session_id:c1'), 'b1')
  assert.equal(map.get('orca_session_id:far'), 'b3')
})

test('what draws nothing or turns the text is taken out of words and shown in bot names; ordinary scripts stay', () => {
  assert.equal(BotState.maskWords('Do\u202e not\u200b se\u2060nd\ufeff'), 'Do not send')
  for (const s of ['👩‍💻 팀', 'می‌خواهم', 'क्‍ष', '日本語 🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'Zoë ❤️']) assert.equal(BotState.maskWords(s), s)
  const shown = (name: string) => BotLayout.classifyBots([{ id: 'x', name }]).x
  for (const c of ['\u200b', '\u200d', '\u202e', '\u2060', '\u3164', '\u00ad']) { const m = shown('Ot' + c + 'ter'); assert.equal(m.display, 'Ot\ufffdter'); assert.equal(m.name, 'Ot' + c + 'ter', 'commands keep Orca’s name') }
  for (const s of ['Otter', '수달 봇', '👩‍💻 Dev', 'می‌خواهم', '日本語']) assert.equal(shown(s).display, s)
  assert.equal(askOf({ text: 'Which?\n- Ke\u2061ep\n- Drop' }, 'needs_you').outside, true)
})

test('long runs of spaces cost time by their length, not by its square', () => {
  // Doubling ten times over tells a line from a square; the limit is wide enough for a busy computer (the old ones took seconds).
  const quick = (what: string, f: () => any) => { const t = performance.now(), r = f(); assert.ok(performance.now() - t < 1000, what + ' ' + Math.round(performance.now() - t)); return r }
  const sp = ' '.repeat(200000)
  const o = quick('option', () => askOf({ text: 'Which?\n- a' + sp + '(recommended)' + sp + '\n- c' }, 'needs_you'))
  assert.deepEqual(o.options, [{ prompt: 'Which?', options: ['a', 'c'], recommended: 0 }])
  assert.equal(quick('inside', () => askOf({ text: 'Which?\n- a' + sp + 'b\n- c' }, 'needs_you')).outside, true)
  quick('line end', () => askOf({ text: 'Which?\n- ' + sp + 'a\rb\n- c' }, 'needs_you'))
  assert.ok(quick('prompt', () => stripOrcaBlocks('hi' + '\n'.repeat(200000) + 'x')).startsWith('hi'))
  assert.ok(quick('events', () => stripOrcaBlocks('hi' + '\n[Orca event: Slack · '.repeat(10000))))
  assert.equal(stripOrcaBlocks('hi\n\n \n  [Orca: it is 2026-12-28T03:00:00Z, the time you were asked to act at. This is the only run.]'), '')
  assert.equal(stripOrcaBlocks('hi\n[Orca event: Slack · new]\n[Orca event: Slack · '), '')
  const dir = mkdtempSync(join(DIR, 'l-')), svg = (s: string) => { writeFileSync(join(dir, 'a.svg'), s); writeFileSync(join(dir, 'layout.json'), JSON.stringify({ owner: { photo: 'a.svg' } })); return createLayoutFile({ dir }).read() }
  assert.match(quick('svg', () => svg('<svg '.repeat(26000))).problem, /xmlns/)
  assert.equal(svg('<!-- <svg > --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"></svg>').problem, '')
  assert.match(svg('<svg xmlns="http://www.w3.org/2000/svg">').problem, /cut off/)
})

test('an error tells which command and how it failed, never an answer’s or a command’s own words', async () => {
  const fail = async () => { try { await main.createService().snapshot() } catch (e) { return main.describe(e) } return '' }
  says("echo 'Dear Sam, the plum cake is in the shed'")
  const odd = await fail(); assert.match(odd, /Not JSON \(\d+ characters\)/); assert.ok(!/plum|Sam/.test(odd), odd)
  says('exit 3')
  const none = await fail(); assert.match(none, /exit=3/); assert.ok(!/Command failed|--/.test(none), none)
  const d = main.failure(['orchestration', 'send'], { code: null, killed: true, message: 'Command failed: orca orchestration send --body plum cake', stdout: '', stderr: '' })
  assert.deepEqual(d, { command: 'orchestration send', exit: null, code: 'TIMEOUT', stderr: '' })
})

test('agy is started only in a folder that is this user’s own', async () => {
  const base = mkdtempSync(join(DIR, 'a-')), bin = join(base, 'agy'), log = join(base, 'ran'), cwd = join(base, 'home')
  writeFileSync(bin, `#!/bin/sh\npwd -P > '${log}'\n`); chmodSync(bin, 0o755)
  const ran = async (at = cwd) => { rmSync(log, { force: true }); const r = await readAgyTier({ bin, cwd: at, timeout: 3000 }); assert.equal(r.name, ''); return existsSync(log) }
  const mode = () => (statSync(cwd).mode & 0o777).toString(8), clear = () => rmSync(cwd, { recursive: true, force: true })
  assert.equal(await ran(), true); assert.equal(mode(), '700')
  chmodSync(cwd, 0o755); assert.equal(await ran(), true); assert.equal(mode(), '700', 'one of an older version is closed')
  chmodSync(cwd, 0o777); assert.equal(await ran(), false, 'others could write in it')
  clear(); mkdirSync(join(base, 'planted'), { mode: 0o700 }); symlinkSync(join(base, 'planted'), cwd); assert.equal(await ran(), false, 'a link')
  clear(); writeFileSync(cwd, ''); assert.equal(await ran(), false, 'a file')
  const open = join(base, 'open'); mkdirSync(open); chmodSync(open, 0o777); assert.equal(await ran(join(open, 'home')), false, 'a parent anybody can change')
  chmodSync(open, 0o1777); assert.equal(await ran(join(open, 'home')), true, 'as /tmp is')
})

test('browser view: an identity that fails, is empty or is late lets nobody in, at the start and while it runs', async () => {
  const DNS = 'den-desktop.example.ts.net', node = (n: string, ip: string) => ({ UserID: 1, DNSName: n + '.example.ts.net.', TailscaleIPs: [ip] })
  const ID = identityFrom({ Self: node('den-desktop', '100.64.0.1'), User: { 1: { LoginName: 'sam@example.com' } }, Peer: { p: node('phone7', '100.64.0.2') } })
  let answer: () => any = () => { throw Error('x') }, devices: any = ['phone7'], t = 0, asked = 0
  const identity = cachedIdentity(async () => answer(), { now: () => t })
  const srv = createWebServer({ port: 0, identity, peer: async () => 'other', devices: () => { if (devices === 'throws') throw Error('x'); return devices }, handlers: { status: () => { asked++; return {} } }, info: () => ({}), beatMs: 30 })
  const { port } = await srv.listen()
  const get = (path = '/api/session', headers = {}): Promise<any> => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path, agent: false, headers: { host: DNS, 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': 'sam@example.com', ...headers } },
    res => { if (res.headers['content-type']?.startsWith('text/event-stream')) return ok({ code: 200, ended: new Promise(r => { res.on('end', () => r(true)); res.on('close', () => r(true)) }), res: res.resume() }); res.resume(); res.on('end', () => ok({ code: res.statusCode, cookie: res.headers['set-cookie']?.[0].split(';')[0] })) }).on('error', no))
  const code = async () => (await get()).code, later = () => { t += 60001 }
  try {
    assert.equal(await code(), 503, 'fails from the start')
    answer = () => null; assert.equal(await code(), 503, 'empty from the start')
    answer = () => ID; const s = await get(); assert.equal(s.code, 200)
    for (const [list, want] of [[[], 403], [null, 403], [{ names: ['phone7'], problem: 'invalid' }, 403], ['throws', 500], [['phone7'], 200]] as any) { devices = list; assert.equal(await code(), want, JSON.stringify(list)) }
    for (const bad of [() => { throw Error('x') }, () => null, () => undefined]) {
      const page = await get('/api/events', { cookie: s.cookie }); assert.equal(page.code, 200)
      answer = bad; later()
      assert.equal(await code(), 503, 'the identity before it counts no more')
      assert.equal(await page.ended, true, 'an open page ends')
      answer = () => ID; assert.equal(await code(), 200, 'and comes back with the identity')
    }
    assert.equal(asked, 0)
  } finally { await srv.close() }
})
