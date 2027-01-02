import { assert, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAccounts } from './usage-accounts.mjs'
import { buildProviderViews, classifyAgyGptPool, extractReadingLimits, KNOWN_PROVIDERS, limitPool, parseAllProviders, providerDisplayName, sanitizeText } from './usage-agents.mjs'
import { buildRemainingUsage, createUsage, DAY, HOUR } from './usage.mjs'
import { createWebView } from './web.mjs'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const win = (usedPercent: number, resetsAt = NOW + 4 * DAY, windowMinutes = 10080) => ({ usedPercent, resetsAt, windowMinutes })
const SECRETS = ['sam@secret.example', 'acct-1111-secret', 'acct-2222-secret', 'org-9999-secret', '/Users/sam/private/key']

function mkAccountList(connectedIds: string[], overrides: Record<string, any> = {}): any {
  const rl: Record<string, any> = {}
  for (const id of KNOWN_PROVIDERS) {
    if (id === 'opencode') continue
    const on = connectedIds.includes(id)
    if (id === 'claude') {
      rl.claude = on
        ? { provider: 'claude', status: 'ok', planType: 'max_20x', updatedAt: NOW - 60000, session: win(19, NOW + 3 * HOUR, 300), weekly: win(42, NOW + 5 * DAY), usageMetadata: { readingAccount: { accountId: 'acct-1111-secret' } } }
        : { provider: 'claude', status: 'unavailable', updatedAt: NOW, error: 'signed out', usageMetadata: { failureKind: 'signed_out' } }
    } else if (id === 'codex') {
      rl.codex = on
        ? { provider: 'codex', status: 'ok', planType: 'pro', updatedAt: NOW - 60000, weekly: win(5, NOW + 6 * DAY), usageMetadata: { readingAccount: { accountId: 'acct-2222-secret' } } }
        : { provider: 'codex', status: 'unavailable', updatedAt: NOW, error: 'signed out', usageMetadata: { failureKind: 'signed_out' } }
    } else if (id === 'antigravity') {
      rl.antigravity = on
        ? { provider: 'antigravity', status: 'ok', planType: 'ultra', updatedAt: NOW - 60000, buckets: [
            { id: 'gemini-5h', name: 'Gemini Models · Five Hour', usedPercent: 40, windowMinutes: 300, resetsAt: NOW + 2 * HOUR },
            { id: 'gemini-weekly', name: 'Gemini Models · Weekly', usedPercent: 16, windowMinutes: 10080, resetsAt: NOW + 6 * DAY },
            { id: '3p-5h', name: 'Claude and GPT models · Five Hour', usedPercent: 56, windowMinutes: 300, resetsAt: NOW + 4 * HOUR },
            { id: '3p-weekly', name: 'Claude and GPT models · Weekly', usedPercent: 73, windowMinutes: 10080, resetsAt: NOW + 5 * DAY }
          ] }
        : { provider: 'antigravity', status: 'unavailable', updatedAt: NOW, buckets: [], usageMetadata: { failureKind: 'signed_out' } }
    } else if (id === 'deepseek') {
      rl.deepseek = on
        ? { provider: 'deepseek', status: 'ok', planType: 'api', updatedAt: NOW - 60000, prepaidBalance: { balance: 18.5, currency: 'USD' } }
        : { provider: 'deepseek', status: 'unavailable', updatedAt: NOW, prepaidBalance: null, usageMetadata: { failureKind: 'signed_out' } }
    } else if (id === 'opencodeGo') {
      rl.opencodeGo = on
        ? { provider: 'opencodeGo', status: 'ok', planType: 'go', updatedAt: NOW - 60000, apiSpend: { costUsd: 12.4, day: '2026-12-27', partlyUnpriced: false } }
        : { provider: 'opencodeGo', status: 'unavailable', updatedAt: NOW, apiSpend: { costUsd: null }, usageMetadata: { failureKind: 'signed_out' } }
    } else {
      rl[id] = on
        ? { provider: id, status: 'ok', planType: 'pro', updatedAt: NOW - 60000, weekly: win(30, NOW + 3 * DAY) }
        : { provider: id, status: 'unavailable', updatedAt: NOW, error: 'not signed in', usageMetadata: { failureKind: 'signed_out' } }
    }
  }
  Object.assign(rl, overrides)
  return {
    claude: {
      accounts: connectedIds.includes('claude') ? [{ id: 'acct-1111-secret', email: 'sam@secret.example', organizationUuid: 'org-9999-secret' }, { id: 'acct-other', email: 'sam@secret.example' }] : [],
      activeAccountId: connectedIds.includes('claude') ? 'acct-1111-secret' : null,
      systemDefault: { hasAuth: false }
    },
    codex: {
      accounts: connectedIds.includes('codex') ? [{ id: 'acct-2222-secret', email: 'sam@secret.example' }] : [],
      activeAccountId: connectedIds.includes('codex') ? 'acct-2222-secret' : null,
      systemDefault: { hasAuth: false }
    },
    antigravity: {
      accounts: connectedIds.includes('antigravity') ? [{ id: 'acct-agy', email: 'sam@secret.example' }] : [],
      activeAccountId: connectedIds.includes('antigravity') ? 'acct-agy' : null
    },
    opencode: { accounts: [], activeAccountId: null },
    rateLimits: rl
  }
}

test('providers: 0, 1, 3, 5, 7, 10, 14 connected providers normalize, sort, count unconnected, and strip secrets', async () => {
  const all14 = KNOWN_PROVIDERS.filter(p => p !== 'opencode')
  for (const n of [0, 1, 3, 5, 7, 10, 14]) {
    const picked = all14.slice(0, n)
    const acc = createAccounts({ read: async () => mkAccountList(picked), clock: () => NOW })
    await acc.refresh(true)
    const pv = acc.providerViews({ now: NOW })
    assert.equal(pv.providers.length, n, `connected=${n}`)
    assert.equal(pv.unconnected.length, 14 - n, `unconnected=${14 - n}`)
    // Ordering: claude, codex, antigravity, opencode first; rest alphabetical.
    const ids = pv.providers.map((p: any) => p.id)
    const rest = pv.providers.filter((p: any) => !['claude', 'codex', 'antigravity', 'opencode'].includes(p.id)).map((p: any) => p.name)
    assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b)))
    if (n >= 3) assert.deepEqual(ids.slice(0, 3), ['claude', 'codex', 'antigravity'])
    // Privacy: no email, account id, org uuid, or path anywhere.
    const json = JSON.stringify(pv)
    for (const s of SECRETS) assert.ok(!json.includes(s), `leaked ${s} for n=${n}`)
    if (picked.includes('claude')) {
      const cl = pv.providers.find((p: any) => p.id === 'claude')
      assert.deepEqual(cl.accounts, { count: 2, active: 1 })
    }
  }
})

test('providers: OpenCode credit lives on OpenCode row; DeepSeek balance and OpenCode Go spend live on their own rows', async () => {
  const acc = createAccounts({ read: async () => mkAccountList(['claude', 'deepseek', 'opencodeGo']), clock: () => NOW })
  await acc.refresh(true)
  const pv = acc.providerViews({
    now: NOW,
    credit: { used: 34, limit: 80, start: NOW - 10 * DAY, resetsAt: NOW + 20 * DAY, at: NOW - 60000 }
  })
  const oc = pv.providers.find((p: any) => p.id === 'opencode')
  const cl = pv.providers.find((p: any) => p.id === 'claude')
  const ds = pv.providers.find((p: any) => p.id === 'deepseek')
  const go = pv.providers.find((p: any) => p.id === 'opencodeGo')
  assert.equal(cl.money, null, 'Claude row carries no OpenCode credit')
  assert.equal(oc.money.kind, 'credit')
  assert.equal(oc.money.used, 34)
  assert.equal(oc.money.remaining, 46)
  assert.equal(ds.money.kind, 'balance')
  assert.equal(ds.money.remaining, 18.5)
  assert.equal(go.money.kind, 'spend')
  assert.equal(go.money.used, 12.4)
})

test('providers: previously connected provider that fails stays dimmed with last values, reason and readAt; unknown & malformed providers handled safely', async () => {
  let reply: any = mkAccountList(['claude', 'kimi'], {
    // Unknown new provider and empty-limits connected provider and reason-only error provider
    newVendor: { provider: 'newVendor', status: 'ok', planType: 'team_plus', updatedAt: NOW - 60000, weekly: win(25, NOW + 2 * DAY) },
    emptyOk: { provider: 'emptyOk', status: 'ok', planType: 'starter', updatedAt: NOW - 60000 },
    grok: { provider: 'grok', status: 'error', updatedAt: NOW - 60000, error: 'Failed for sam@secret.example at /Users/sam/private/key', usageMetadata: { failureKind: 'network' } },
    grokAuthConfigured: true
  })
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  let pv = acc.providerViews({ now: NOW })
  const nv = pv.providers.find((p: any) => p.id === 'newVendor')
  assert.equal(nv.name, 'New Vendor')
  assert.equal(nv.plan, 'Team Plus')
  assert.equal(nv.limits[0].left, 75)
  const eo = pv.providers.find((p: any) => p.id === 'emptyOk')
  assert.equal(eo.connected, true)
  assert.deepEqual(eo.limits, [])
  const gr = pv.providers.find((p: any) => p.id === 'grok')
  assert.equal(gr.connected, true)
  assert.equal(gr.unreadable, true)
  assert.equal(gr.reason, 'Network error')
  assert.ok(!JSON.stringify(pv).includes('sam@secret.example'))

  // Now kimi disconnects/errors: it must NOT vanish; last limits stay dimmed with reason and readAt.
  reply = mkAccountList(['claude'], {
    kimi: { provider: 'kimi', status: 'error', updatedAt: NOW, error: 'timeout', usageMetadata: { failureKind: 'timeout' } }
  })
  await acc.refresh(true)
  pv = acc.providerViews({ now: NOW })
  const km = pv.providers.find((p: any) => p.id === 'kimi')
  assert.ok(km, 'previously working provider stays visible')
  assert.equal(km.unreadable, true)
  assert.equal(km.reason, 'Timed out')
  assert.equal(km.limits.length, 1)
  assert.equal(km.limits[0].stale, true)
  assert.equal(km.limits[0].left, 70)
  assert.equal(km.readAt, NOW - 60000)

  // Malformed provider does not crash parseAllProviders
  const bad = parseAllProviders({ rateLimits: { broken: { status: 'ok', get buckets() { throw new Error('boom') } } } })
  assert.equal(bad.broken.unreadable, true)
  assert.equal(bad.broken.reason, 'Could not read')
  assert.equal(providerDisplayName('mistralVibe'), 'Mistral Vibe')
  assert.equal(sanitizeText('bad sam@secret.example /Users/sam/x'), 'bad')
})

test('botDetail: exact sum invariant across chats-only, workers-only, both, 40 finished workers, renamed bot, deleted chat, two-tool worker, 24h vs 7d', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-bot-detail-'))
  try {
    const claudeDir = join(dir, 'claude', 'proj')
    const codexDir = join(dir, 'codex', '2026', '12', '27')
    mkdirSync(claudeDir, { recursive: true })
    mkdirSync(codexDir, { recursive: true })
    const clLine = (id: string, at: number, model: string, inp: number, out: number, cr: number, cw: number, session: string, cwd: string) =>
      JSON.stringify({ type: 'assistant', timestamp: iso(at), sessionId: session, cwd, message: { id, model, usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: cr, cache_creation_input_tokens: cw } } }) + '\n'
    const cxLines = (at: number, model: string, inp: number, out: number, session: string, cwd: string) => [
      JSON.stringify({ timestamp: iso(at), type: 'session_meta', payload: { id: session, cwd } }),
      JSON.stringify({ timestamp: iso(at), type: 'turn_context', payload: { model } }),
      JSON.stringify({ timestamp: iso(at), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: inp + out }, last_token_usage: { input_tokens: inp, output_tokens: out, cached_input_tokens: 0 } } } })
    ].join('\n') + '\n'

    // Bot A (both: active chat + deleted/closed chat + two-tool worker + unmatched home session + 3d-old chat)
    writeFileSync(join(claudeDir, 'a-chat.jsonl'), clLine('m1', NOW - HOUR, 'claude-opus-5-6', 100, 50, 400, 20, 'p-chat-a', '/x'))
    writeFileSync(join(claudeDir, 'a-del.jsonl'), clLine('m2', NOW - 2 * HOUR, 'claude-sonnet-5-6', 60, 40, 100, 0, 'p-del-a', '/x'))
    writeFileSync(join(claudeDir, 'a-w-cl.jsonl'), clLine('m3', NOW - 3 * HOUR, 'claude-opus-5-6', 200, 100, 0, 0, 'p-w-a-cl', '/wt'))
    writeFileSync(join(codexDir, 'rollout-a-w-cx.jsonl'), cxLines(NOW - 3 * HOUR, 'gpt-6.3-astra', 150, 50, 'p-w-a-cx', '/wt'))
    writeFileSync(join(claudeDir, 'a-unm.jsonl'), clLine('m4', NOW - 4 * HOUR, 'claude-haiku-5-5', 30, 20, 0, 0, 'p-unm-a', '/Users/sam/.orca/bots/old-slug-a'))
    writeFileSync(join(claudeDir, 'a-old.jsonl'), clLine('m5', NOW - 3 * DAY, 'claude-opus-5-6', 500, 100, 0, 0, 'p-chat-a', '/x'))

    // Bot B (chats only)
    writeFileSync(join(claudeDir, 'b-chat.jsonl'), clLine('m6', NOW - HOUR, 'claude-sonnet-5-6', 80, 20, 0, 0, 'p-chat-b', '/x'))

    // Bot C (workers only: 40 finished workers)
    const asdRows: any[] = [
      { session_id: 'orca-chat-a', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'p-chat-a' } }] }) },
      { session_id: 'orca-del-a', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'p-del-a' } }] }) },
      { session_id: 'orca-w-a', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'p-w-a-cl' } }, { handle: { threadId: 'p-w-a-cx' } }] }) },
      { session_id: 'orca-chat-b', record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'p-chat-b' } }] }) }
    ]
    const dcRows: any[] = [
      { id: 'ctx_a1', task_id: 't_a1', status: 'completed', assignee_orca_session_id: 'orca-w-a', creator_orca_session_id: 'orca-chat-a' }
    ]
    const taskRows: any[] = [
      { id: 't_a1', task_title: 'Two-tool task', display_name: '' }
    ]
    const bwRows: any[] = [
      { bot_id: 'bot-a', dispatch_id: 'ctx_a1' }
    ]
    for (let i = 1; i <= 40; i++) {
      writeFileSync(join(claudeDir, `c-w-${i}.jsonl`), clLine(`mc${i}`, NOW - i * 10000, 'claude-sonnet-5-6', 10 * i, 5, 0, 0, `p-cw-${i}`, '/wt'))
      asdRows.push({ session_id: `orca-cw-${i}`, record_json: JSON.stringify({ providerHandleChain: [{ handle: { sessionId: `p-cw-${i}` } }] }) })
      dcRows.push({ id: `ctx_c${i}`, task_id: `t_c${i}`, status: 'completed', assignee_orca_session_id: `orca-cw-${i}`, creator_orca_session_id: null })
      taskRows.push({ id: `t_c${i}`, task_title: `Finished job ${i}`, display_name: '' })
      bwRows.push({ bot_id: 'bot-c', dispatch_id: `ctx_c${i}` })
    }

    for (const f of ['agent-session-domain.db', 'orchestration.db', 'bot-work.sqlite']) writeFileSync(join(dir, f), '')
    const open = (p: string) => {
      const name = p.split('/').pop()!
      return {
        prepare: (sql: string) => ({
          all: () => {
            if (name === 'agent-session-domain.db') return asdRows
            if (name === 'bot-work.sqlite') return bwRows
            if (/FROM tasks/.test(sql)) return taskRows
            if (/FROM worker_dispatches/.test(sql)) return []
            return dcRows
          }
        }),
        close() {}
      }
    }

    const usage = createUsage({ roots: { orca: dir, claude: [join(dir, 'claude')], codex: [join(dir, 'codex')], bots: '' }, clock: () => NOW, open, readLimits: () => ({}) })
    await usage.scan()
    const ctx: any = {
      chatBot: (id: string) => id === 'orca-chat-a' || id === 'orca-del-a' ? 'bot-a' : id === 'orca-chat-b' ? 'bot-b' : null,
      botOfId: (id: string) => id,
      // Renamed bot: old folder slug maps to canonical bot-a
      botOfHome: (slug: string) => slug === 'old-slug-a' ? 'bot-a' : null,
      chatMeta: (id: string) => id === 'orca-chat-a' ? { home: true, closed: false, title: 'Home', token: 'tok-a', lastActivityAt: NOW - HOUR }
        : id === 'orca-del-a' ? { home: false, closed: true, title: 'Old chat', token: null, lastActivityAt: NOW - 2 * HOUR }
        : id === 'orca-chat-b' ? { home: true, closed: false, title: 'Home', token: 'tok-b', lastActivityAt: NOW - HOUR } : null
    }
    const agg = usage.aggregate(ctx)
    const fresh = (u: number[]) => u[0] + u[1] + u[3]

    // Bot A (24h): chat a (170) + deleted chat (100) = 270; two-tool worker (300 + 200 = 500); unmatched (50) -> total 820
    const dA24 = usage.botDetail('bot-a', { range: '24h', ctx })
    const barA24 = fresh(agg.agents.find((x: any) => x.bot === 'bot-a').today)
    assert.equal(dA24.total, 820)
    assert.equal(dA24.total, barA24, 'detail total matches By bot bar')
    assert.equal(dA24.split.chat + dA24.split.worker + dA24.split.unmatched, dA24.total, 'exact sum invariant')
    assert.equal(dA24.hours.reduce((s: number, u: number[]) => s + fresh(u), 0), dA24.total, 'chart total matches detail total')
    assert.equal(dA24.chats.length, 2)
    assert.equal(dA24.chats.find((c: any) => c.deleted).title, 'Old chat')
    assert.equal(dA24.chats.find((c: any) => c.deleted).token, null)
    assert.equal(dA24.workers.length, 1)
    assert.deepEqual(dA24.workers[0].agents.sort(), ['claude', 'codex'], 'two-tool worker merged into one row')
    assert.equal(dA24.workers[0].tokens, 500)
    assert.equal(dA24.workers[0].startedByChat, 'Home')
    assert.equal(dA24.unmatched.tokens, 50)

    // Bot A (7d): adds 600 on active chat -> total 1420
    const dA7 = usage.botDetail('bot-a', { range: '7d', ctx })
    assert.equal(dA7.total, 1420)
    assert.equal(dA7.total, fresh(agg.agents.find((x: any) => x.bot === 'bot-a').week))
    assert.equal(dA7.split.chat + dA7.split.worker + dA7.split.unmatched, dA7.total)
    assert.equal(dA7.days.reduce((s: number, u: number[]) => s + fresh(u), 0), dA7.total)

    // Bot B (chats only)
    const dB = usage.botDetail('bot-b', { range: '24h', ctx })
    assert.equal(dB.chats.length, 1)
    assert.equal(dB.workers.length, 0)
    assert.equal(dB.unmatched, null)
    assert.equal(dB.total, 100)

    // Bot C (40 finished workers, sorted by tokens desc)
    const dC = usage.botDetail('bot-c', { range: '24h', ctx })
    assert.equal(dC.chats.length, 0)
    assert.equal(dC.workers.length, 40)
    assert.equal(dC.workers[0].title, 'Finished job 40')
    assert.equal(dC.workers[39].title, 'Finished job 1')
    assert.equal(dC.split.worker, dC.total)

    // Unknown bot returns not_found instead of falling back to Other (#22)
    const dMissing = usage.botDetail('nonexistent-bot', { range: '24h', ctx: { ...ctx, hasBot: (id: string) => ['bot-a', 'bot-b', 'bot-c'].includes(id) } })
    assert.deepEqual(dMissing, { missing: 'not_found' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('account switch, logout and late-arriving responses never leak earlier account limits (#1)', async () => {
  let reply: any = {
    claude: { activeAccountId: 'acc-a', accounts: [{ id: 'acc-a' }, { id: 'acc-b' }], systemDefault: { hasAuth: false } },
    codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
    antigravity: { activeAccountId: null, accounts: [] },
    rateLimits: {
      claude: {
        provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 60000,
        usageMetadata: { readingAccount: { accountId: 'acc-a' } },
        session: win(77, NOW + 2 * HOUR, 300),
        weekly: win(5, NOW + 4 * DAY, 10080)
      }
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  let cl = acc.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.limits[0].left, 23)
  assert.equal(cl.limits[1].left, 95)

  // Switch active account to B where B fails to read (or still carries A's reading): A's 23%/95% MUST NOT appear under B!
  reply = {
    claude: { activeAccountId: 'acc-b', accounts: [{ id: 'acc-a' }, { id: 'acc-b' }], systemDefault: { hasAuth: false } },
    codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
    antigravity: { activeAccountId: null, accounts: [] },
    rateLimits: {
      claude: {
        provider: 'claude', status: 'error', updatedAt: NOW,
        usageMetadata: { failureKind: 'rate-limited', readingAccount: { accountId: 'acc-b' } },
        error: 'Rate limit for org-secret1234567890 sk-live1234567890'
      }
    }
  }
  await acc.refresh(true)
  cl = acc.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.limits.length, 0, 'account A limits must not carry over to account B')
  assert.equal(cl.unreadable, true)
  assert.equal(cl.reason, 'Rate limited')

  // Sign out all Claude accounts: Claude must leave connected list completely (no stale A limits).
  reply = {
    claude: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
    codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
    antigravity: { activeAccountId: null, accounts: [] },
    rateLimits: {}
  }
  await acc.refresh(true)
  const pvOut = acc.providerViews({ now: NOW })
  assert.equal(pvOut.providers.find((p: any) => p.id === 'claude'), undefined)

  // Late-arriving older refresh response must not overwrite a newer forced refresh.
  let resolveSlow: (v: any) => void = () => {}
  let call = 0
  const acc2 = createAccounts({
    clock: () => NOW,
    read: () => {
      call++
      if (call === 1) return new Promise(r => { resolveSlow = r })
      return Promise.resolve({
        claude: { activeAccountId: 'acc-b', accounts: [{ id: 'acc-b' }], systemDefault: { hasAuth: false } },
        codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
        antigravity: { activeAccountId: null, accounts: [] },
        rateLimits: {
          claude: {
            provider: 'claude', status: 'ok', planType: 'pro', updatedAt: NOW,
            usageMetadata: { readingAccount: { accountId: 'acc-b' } },
            weekly: win(10, NOW + 5 * DAY, 10080)
          }
        }
      })
    }
  })
  const pSlow = acc2.refresh(true)
  const pFast = acc2.refresh(true)
  await pFast
  resolveSlow({
    claude: { activeAccountId: 'acc-a', accounts: [{ id: 'acc-a' }], systemDefault: { hasAuth: false } },
    codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: false } },
    antigravity: { activeAccountId: null, accounts: [] },
    rateLimits: {
      claude: {
        provider: 'claude', status: 'ok', planType: 'max_5x', updatedAt: NOW - 5000,
        usageMetadata: { readingAccount: { accountId: 'acc-a' } },
        weekly: win(90, NOW + 5 * DAY, 10080)
      }
    }
  })
  await pSlow
  const cl2 = acc2.providerViews({ now: NOW }).providers.find((p: any) => p.id === 'claude')
  assert.equal(cl2.limits[0].left, 90, 'newer account B stays after late account A response')
})

test('providers: DeepSeek 1.4.324 entries (#7), fetching state (#8), strict error allow-list (#9/#10), and kebab-case pace (#11)', async () => {
  const hexTok = 'ab'.repeat(16)
  const secretErr = 'Bad org-acme998877 sk-proj99887766 ' + hexTok + ' user@internal C:\\Users\\bob\\secret.key AcmeCorp'
  const reply = mkAccountList(['claude'], {
    deepseek: {
      provider: 'deepseek', status: 'ok', updatedAt: NOW - 60000,
      prepaidBalance: { available: true, entries: [{ currencyCode: 'USD', total: 14.25 }] }
    },
    kimi: { provider: 'kimi', status: 'fetching', updatedAt: 0 },
    grok: { provider: 'grok', status: 'fetching', updatedAt: 0 },
    grokAuthConfigured: true,
    cursor: { provider: 'cursor', status: 'error', updatedAt: NOW - 60000, error: secretErr, usageMetadata: { failureKind: 'rate-limited' } },
    cursorAuthConfigured: true,
    copilot: { provider: 'copilot', status: 'error', updatedAt: NOW - 60000, error: secretErr, usageMetadata: { failureKind: 'weird-unknown-kind' } },
    copilotAuthConfigured: true,
    opencodeGo: { provider: 'opencodeGo', status: 'ok', updatedAt: NOW - 60000, weekly: win(40, NOW + 2 * DAY, 10080) },
    mistralVibe: { provider: 'mistralVibe', status: 'ok', updatedAt: NOW - 60000, weekly: win(30, NOW + 2 * DAY, 10080) }
  })
  const series = {
    'local|opencode-go|acct1|weekly': {
      points: [
        [Math.floor((NOW - 6 * HOUR) / 1000), 10, Math.floor((NOW + 2 * DAY) / 1000)],
        [Math.floor((NOW - 3 * HOUR) / 1000), 25, Math.floor((NOW + 2 * DAY) / 1000)],
        [Math.floor((NOW - 1000) / 1000), 40, Math.floor((NOW + 2 * DAY) / 1000)]
      ]
    },
    'local|mistral-vibe|acct1|weekly': {
      points: [
        [Math.floor((NOW - 6 * HOUR) / 1000), 10, Math.floor((NOW + 2 * DAY) / 1000)],
        [Math.floor((NOW - 3 * HOUR) / 1000), 20, Math.floor((NOW + 2 * DAY) / 1000)],
        [Math.floor((NOW - 1000) / 1000), 30, Math.floor((NOW + 2 * DAY) / 1000)]
      ]
    }
  }
  const acc = createAccounts({ read: async () => structuredClone(reply), clock: () => NOW })
  await acc.refresh(true)
  const pv = acc.providerViews({ series, now: NOW })
  const dump = JSON.stringify(pv)

  const ds = pv.providers.find((p: any) => p.id === 'deepseek')
  assert.equal(ds.money.kind, 'balance')
  assert.equal(ds.money.remaining, 14.25)
  assert.equal(ds.money.currency, 'USD')

  // Unconfigured fetching provider is NOT shown as connected Could not read
  assert.equal(pv.providers.find((p: any) => p.id === 'kimi'), undefined)
  // Configured fetching provider shows fetching=true, unreadable=false, reason='Loading…'
  const gr = pv.providers.find((p: any) => p.id === 'grok')
  assert.equal(gr.fetching, true)
  assert.equal(gr.unreadable, false)
  assert.equal(gr.reason, 'Loading…')

  // Strict allow-list: kebab-case rate-limited -> 'Rate limited', unknown -> 'Could not read', zero secret leaks!
  const cu = pv.providers.find((p: any) => p.id === 'cursor')
  assert.equal(cu.reason, 'Rate limited')
  const cp = pv.providers.find((p: any) => p.id === 'copilot')
  assert.equal(cp.reason, 'Could not read')
  for (const leak of ['org-acme', 'sk-proj', hexTok.slice(0, 16), 'user@internal', 'C:\\Users', 'AcmeCorp']) {
    assert.ok(!dump.includes(leak), 'must not leak ' + leak)
  }

  // Kebab-case series keys compute pace for opencodeGo and mistralVibe
  const go = pv.providers.find((p: any) => p.id === 'opencodeGo')
  const mv = pv.providers.find((p: any) => p.id === 'mistralVibe')
  assert.ok(go.limits[0].pace && go.limits[0].pace.runsOut === true, 'opencodeGo pace computed from opencode-go')
  assert.ok(mv.limits[0].pace && mv.limits[0].pace.runsOut === true, 'mistralVibe pace computed from mistral-vibe')
})

test('error-retained Claude/Codex limits stay unreadable with stale=true and null pace until retry succeeds', async () => {
  let status = 'error'
  const read = async () => ({
    claude: { accounts: [{ id: 'acct-a' }], activeAccountId: 'acct-a', systemDefault: { hasAuth: false } },
    codex: { accounts: [{ id: 'acct-c' }], activeAccountId: 'acct-c', systemDefault: { hasAuth: false } },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: {
        provider: 'claude', status, planType: 'pro', updatedAt: NOW - 60000,
        weekly: win(92, NOW + DAY),
        usageMetadata: { readingAccount: { accountId: 'acct-a' }, ...(status === 'error' ? { failureKind: 'network' } : {}) }
      },
      codex: {
        provider: 'codex', status: 'ok', planType: 'pro', updatedAt: NOW - 60000,
        weekly: win(20, NOW + DAY),
        usageMetadata: { readingAccount: { accountId: 'acct-c' } }
      }
    }
  })
  const pts = (a: number, b: number) => ({ points: [[(NOW - 8 * HOUR) / 1000, a, (NOW + DAY) / 1000], [(NOW - 4 * HOUR) / 1000, (a + b) / 2, (NOW + DAY) / 1000], [(NOW - 60000) / 1000, b, (NOW + DAY) / 1000]] })
  const series = { 'local|claude|acct-a|weekly': pts(40, 92), 'local|codex|acct-c|weekly': pts(19, 20) }
  const acc = createAccounts({ read, clock: () => NOW })

  await acc.refresh(true)
  let pv = acc.providerViews({ series, now: NOW })
  let cl = pv.providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.unreadable, true, 'error-retained Claude stays unreadable')
  assert.equal(cl.reason, 'Network error')
  assert.equal(cl.limits[0].left, 8)
  assert.equal(cl.limits[0].stale, true)
  assert.equal(cl.limits[0].pace, null)

  // Retry succeeds -> Claude recovers fresh 8% running-out pace
  status = 'ok'
  await acc.refresh(true)
  pv = acc.providerViews({ series, now: NOW })
  cl = pv.providers.find((p: any) => p.id === 'claude')
  assert.equal(cl.unreadable, false)
  assert.equal(cl.reason, '')
  assert.equal(cl.limits[0].stale, false)
  assert.equal(cl.limits[0].pace?.runsOut, true)
})

test('Gemini primary pool (both 5-hour and weekly) stays separate from extra 3p/model pools across parsing, sorting and account switching', async () => {
  assert.equal(limitPool('antigravity', 'gemini-5h'), 'primary')
  assert.equal(limitPool('antigravity', 'gemini-weekly'), 'primary')
  assert.equal(limitPool('antigravity', '3p-5h'), 'extra')
  assert.equal(limitPool('antigravity', '3p-weekly'), 'extra')
  assert.equal(limitPool('antigravity', 'custom-bucket', 'Claude & GPT 5-hour'), 'extra')
  assert.equal(limitPool('claude', 'session'), 'primary')
  assert.equal(limitPool('claude', 'weekly'), 'primary')
  assert.equal(limitPool('claude', 'fableWeekly'), 'extra')

  // Non-canonical Antigravity bucket names normalize cleanly and sort primary before extra.
  const parsed = parseAllProviders({
    claude: { accounts: [], activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    antigravity: { accounts: [{ id: 'agy-1' }], activeAccountId: 'agy-1' },
    rateLimits: {
      antigravity: {
        provider: 'antigravity', status: 'ok', planType: 'ultra', updatedAt: NOW - 60000,
        buckets: [
          { id: 'third_party_weekly', name: 'Claude and GPT models · Weekly', usedPercent: 95, windowMinutes: 10080, resetsAt: NOW + 3 * DAY },
          { id: 'third_party_5h', name: 'Claude and GPT models · Five Hour', usedPercent: 100, windowMinutes: 300, resetsAt: NOW + 2 * HOUR },
          { id: 'gem_weekly', name: 'Gemini Models · Weekly', usedPercent: 10, windowMinutes: 10080, resetsAt: NOW + 6 * DAY },
          { id: 'gem_5h', name: 'Gemini Models · Five Hour', usedPercent: 0, windowMinutes: 300, resetsAt: NOW + 5 * HOUR }
        ]
      }
    }
  })
  const pv = buildProviderViews({
    parsed,
    agyLimits: [
      // Older/stale series fallback must NOT overwrite fresher Orca readings!
      { provider: 'antigravity', window: 'gemini-5h', used: 80, left: 20, resetsAt: NOW + 4 * HOUR, at: NOW - 2 * HOUR, stale: false, source: 'orca' }
    ],
    now: NOW
  })
  const agy = pv.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agy.limits.map((l: any) => [l.window, l.pool, l.left]), [
    ['gemini-5h', 'primary', 100],
    ['gemini-weekly', 'primary', 90],
    ['3p-5h', 'extra', 0],
    ['3p-weekly', 'extra', 5]
  ])

  // Signed-out Antigravity must never resurrect cached agyLimits.
  const signedOut = parseAllProviders({
    claude: { accounts: [], activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    antigravity: { accounts: [], activeAccountId: null },
    rateLimits: {
      antigravity: { provider: 'antigravity', status: 'unavailable', updatedAt: NOW, buckets: [], usageMetadata: { failureKind: 'signed_out' } }
    }
  })
  const pvOut = buildProviderViews({
    parsed: signedOut,
    agyLimits: [{ provider: 'antigravity', window: 'gemini-5h', used: 20, left: 80, resetsAt: NOW + 2 * HOUR, at: NOW - 60000, stale: false, source: 'agy' }],
    now: NOW,
    accountsOk: true
  })
  assert.equal(pvOut.providers.find((p: any) => p.id === 'antigravity'), undefined)

  // Account switch invalidates agyCache immediately and discards late in-flight results from the previous account.
  let agyKey = 'key-acct-1', agyCalls = 0
  let releaseFirst: (() => void) | null = null
  const usage = createUsage({
    roots: { orca: '/tmp/nonexistent-bc-1031', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => NOW,
    readLimits: () => ({}),
    accounts: {
      refresh: async () => true,
      view: () => ({ limits: [] }),
      agyLimits: () => [],
      get agyKey() { return agyKey }
    },
    agyQuotas: async (t: number) => {
      const n = ++agyCalls
      if (n === 1) {
        await new Promise<void>(r => { releaseFirst = r })
        return [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 70, left: 30, resetsAt: t + HOUR, at: t, source: 'agy' }]
      }
      return [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 5, left: 95, resetsAt: t + 5 * HOUR, at: t, source: 'agy' }]
    }
  })
  const p1 = usage.refreshAgyQuotas()
  // Switch account while first agy query is still in flight
  agyKey = 'key-acct-2'
  const p2 = usage.refreshAgyQuotas()
  releaseFirst!()
  await Promise.all([p1, p2])
  const lims = usage.limits(NOW).filter((l: any) => l.provider === 'antigravity')
  assert.equal(agyCalls, 2)
  assert.deepEqual(lims.map((l: any) => [l.window, l.pool, l.left]), [['gemini-5h', 'primary', 95]])
  // Switching to signed-out clears cached list without calling agy again when read
  agyKey = ''
  assert.deepEqual(usage.limits(NOW).filter((l: any) => l.provider === 'antigravity'), [])
})

test('account mismatch, optional-info A->B, A-B-A generation guard, signed-out+agy, fresh-vs-file and web-unknown-id stay aligned across all outputs', async () => {
  const MIN = 60000
  const mkAcc = (id: string | null) => ({ accounts: id ? [{ id }] : [], activeAccountId: id })
  const mkAgyReading = (accId: string | null, buckets: any[], extra: any = {}) => ({
    provider: 'antigravity', status: 'ok', updatedAt: NOW,
    usageMetadata: accId !== undefined ? { readingAccount: { accountId: accId } } : {},
    buckets, ...extra
  })
  const bGem = (used: number) => ({ id: 'gemini-5h', name: 'Gemini', usedPercent: used, windowMinutes: 300, resetsAt: NOW + 110 * MIN })
  const b3p = (used: number) => ({ id: '3p-weekly', name: 'Claude & GPT', usedPercent: used, windowMinutes: 10080, resetsAt: NOW + 2 * DAY })
  const pts = (arr: [number, number][]) => arr.map(([ago, u]) => [(NOW - ago * MIN) / 1000, u, (NOW + 110 * MIN) / 1000])

  // 1. fresh-vs-file & primary-missing-in-flat: fresh Orca 78% beats older series 0% in rows, flat AND remaining-usage.json!
  const snap1 = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: pts([[5, 100]]) } } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({ claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'), rateLimits: { antigravity: mkAgyReading('a', [bGem(22), b3p(100)]) } }) })
  }).limitsOnly()
  assert.equal(snap1.providers.find((p: any) => p.id === 'antigravity').limits[0].left, 78)
  assert.equal(snap1.limits.find((l: any) => l.window === 'gemini-5h').left, 78, 'flat list must reflect fresh Orca 78%, not stale series 0%')
  assert.equal(buildRemainingUsage(snap1, { now: NOW }).sources.antigravity_gemini.remaining_percent, 78)

  // 2. after-switch / active-b-data-a-history-b: active B with readingAccount A rejects A's limits across rows, flat & file!
  const snapMismatch = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|b|gemini-5h': { windowMinutes: 300, points: pts([[155, 10], [65, 11], [10, 20]]) } } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({ claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('b'), rateLimits: { antigravity: mkAgyReading('a', [bGem(22), b3p(100)]) } }) })
  }).limitsOnly()
  const misRows = snapMismatch.providers.find((p: any) => p.id === 'antigravity').limits
  assert.ok(!misRows.some((l: any) => l.left === 78 || l.window === '3p-weekly'), 'must reject account A limits when active is B')
  assert.ok(misRows.every((l: any) => l.stale === true), 'B own series fallback during mismatch stays stale')

  // 3. signed-out+agy & signed-out-with-buckets: explicit sign-out blocks agyQuotas and leaves empty rows, flat & file!
  let agyCalled = 0
  const snapOff = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {} }),
    agyQuotas: async (t: number) => { agyCalled++; return [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 16, left: 84, resetsAt: t + HOUR, at: t, source: 'agy' }] },
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc(null),
      rateLimits: { antigravity: { provider: 'antigravity', status: 'unavailable', updatedAt: NOW, buckets: [bGem(22)], usageMetadata: { failureKind: 'signed_out' } } }
    }) })
  }).limitsOnly()
  assert.equal(agyCalled, 0, 'must not call agyQuotas when Antigravity is signed out')
  assert.equal(snapOff.providers.find((p: any) => p.id === 'antigravity'), undefined)
  assert.deepEqual(snapOff.limits.filter((l: any) => l.provider === 'antigravity'), [])
  assert.equal(buildRemainingUsage(snapOff, { now: NOW }).sources.antigravity_gemini.readable, false)

  // 4. optional-info-A/B & only-foreign-history: top-level antigravity omitted -> still isolates A vs B via readingAccount!
  let optState: any = { claude: mkAcc('c'), codex: mkAcc(null), rateLimits: { antigravity: mkAgyReading('a', [bGem(22)]) } }
  const optAcc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => optState })
  let optCalls = 0
  const optUsage = createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: pts([[155, 10], [65, 11], [10, 20]]) } } }),
    agyQuotas: async (t: number) => [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: ++optCalls === 1 ? 22 : 67, left: optCalls === 1 ? 78 : 33, resetsAt: t + 110 * MIN, at: t, source: 'agy' }],
    accounts: optAcc
  })
  const uOptA = await optUsage.limitsOnly()
  assert.equal(uOptA.providers.find((p: any) => p.id === 'antigravity').limits[0].left, 78)
  optState = { claude: mkAcc('c'), codex: mkAcc(null), rateLimits: { antigravity: mkAgyReading('b', [bGem(67)]) } }
  await optAcc.refresh(true)
  const uOptB = await optUsage.limitsOnly()
  assert.equal(optCalls, 2, 'switching A->B without top-level antigravity section still invalidates agyCache')
  assert.equal(uOptB.providers.find((p: any) => p.id === 'antigravity').limits[0].left, 33)
  // Without agyQuotas, B must NOT inherit A's sole history series!
  const uForeign = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: pts([[155, 10], [65, 11], [10, 20]]) } } }),
    accounts: optAcc
  }).limitsOnly()
  assert.equal(uForeign.providers.find((p: any) => p.id === 'antigravity').limits[0].pace, null, 'account B must never adopt account A history')

  // 5. A -> B -> A generation guard: late older A response (80%) must NEVER overwrite newer A response (34%)!
  let abaState: any = { claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'), rateLimits: { antigravity: mkAgyReading('a', []) } }
  const abaAcc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => abaState })
  const resolves: ((v: any) => void)[] = []
  const mkRes = (left: number) => [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 100 - left, left, resetsAt: NOW + 110 * MIN, at: NOW, source: 'agy' }]
  const abaUsage = createUsage({ clock: () => NOW, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, readLimits: () => ({ series: {} }), accounts: abaAcc, agyQuotas: () => new Promise(r => resolves.push(r)) })
  await abaAcc.refresh(true)
  const pa = abaUsage.refreshAgyQuotas()
  abaState = { claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('b'), rateLimits: { antigravity: mkAgyReading('b', []) } }
  await abaAcc.refresh(true)
  const pb = abaUsage.refreshAgyQuotas()
  abaState = { claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'), rateLimits: { antigravity: mkAgyReading('a', []) } }
  await abaAcc.refresh(true)
  const pc = abaUsage.refreshAgyQuotas()
  resolves[2](mkRes(34)); await pc
  assert.equal(abaUsage.limits(NOW)[0].left, 34)
  resolves[1](mkRes(42)); await pb
  assert.equal(abaUsage.limits(NOW)[0].left, 34)
  resolves[0](mkRes(80)); await pa
  assert.equal(abaUsage.limits(NOW)[0].left, 34, 'late A1 response from older generation must not overwrite newer A2')

  // 6. missing-time-invalid-percent & web-unknown-id email stripping!
  const badParsed = parseAllProviders({
    claude: mkAcc(null), codex: mkAcc(null), antigravity: mkAcc('a'),
    rateLimits: { antigravity: mkAgyReading('a', [
      { id: 'gemini-5h', name: 'Gemini', usedPercent: -1, windowMinutes: 300, resetsAt: NOW + 110 * MIN },
      { id: 'custom-anon@example.invalid', name: 'Quota', usedPercent: 10, windowMinutes: 300, resetsAt: NOW + 110 * MIN }
    ], { updatedAt: 0 }) }
  })
  const badLims = badParsed.antigravity.limits
  assert.equal(badLims.length, 1, 'negative usedPercent=-1 must be rejected')
  assert.equal(badLims[0].stale, true, 'updatedAt=0 must be marked stale')
  assert.ok(!badLims[0].window.includes('@'), 'email-shaped unknown bucket id must be sanitized')
  const wOut = createWebView().reply('usage', { at: NOW, providers: [badParsed.antigravity] })
  assert.ok(!JSON.stringify(wOut).includes('@example.invalid'))
})

test('multi-key-order preserves distinct Gemini models, explicit-group classifies 3p, duplicate ids merge deterministically, and gemini-cli 60m is not 5-hour', () => {
  const MIN = 60000
  const b = (id: string, name: string, used: number, mins = 300, group = '') => ({
    id, name, ...(group ? { group } : {}), usedPercent: used, windowMinutes: mins, resetsAt: NOW + 110 * MIN
  })

  // 1. multi-key-order: gemini-pro (97% left) & gemini-flash (3% left) BOTH preserved regardless of input order!
  const fwd = extractReadingLimits('antigravity', { status: 'ok', updatedAt: NOW, buckets: [b('gemini-pro', 'Gemini Pro', 3), b('gemini-flash', 'Gemini Flash', 97)] })
  const rev = extractReadingLimits('antigravity', { status: 'ok', updatedAt: NOW, buckets: [b('gemini-flash', 'Gemini Flash', 97), b('gemini-pro', 'Gemini Pro', 3)] })
  assert.deepEqual(fwd.map((l: any) => [l.window, l.pool, l.left]).sort(), [['gemini-flash', 'primary', 3], ['gemini-pro', 'primary', 97]])
  assert.deepEqual(rev.map((l: any) => [l.window, l.pool, l.left]).sort(), [['gemini-flash', 'primary', 3], ['gemini-pro', 'primary', 97]])

  // 2. duplicate identical id merges deterministically (higher used / lower left wins regardless of order).
  const dupA = extractReadingLimits('antigravity', { status: 'ok', updatedAt: NOW, buckets: [b('gemini-5h', 'Gemini', 22), b('gemini-5h', 'Gemini', 100)] })
  const dupB = extractReadingLimits('antigravity', { status: 'ok', updatedAt: NOW, buckets: [b('gemini-5h', 'Gemini', 100), b('gemini-5h', 'Gemini', 22)] })
  assert.deepEqual(dupA.map((l: any) => [l.window, l.left]), [['gemini-5h', 0]])
  assert.deepEqual(dupB.map((l: any) => [l.window, l.left]), [['gemini-5h', 0]])

  // 3. explicit-group: group='Claude and GPT models' and id='weekly' with name='Claude & GPT' both classify as extra!
  const grp = extractReadingLimits('antigravity', { status: 'ok', updatedAt: NOW, buckets: [
    b('gemini-5h', 'Gemini', 22),
    b('slot-x', '5 hour', 100, 300, 'Claude and GPT models'),
    b('weekly', 'Claude & GPT', 100, 10080)
  ] })
  assert.equal(grp.find((l: any) => l.window === 'gemini-5h').pool, 'primary')
  assert.equal(grp.find((l: any) => l.window === '3p-5h').pool, 'extra')
  assert.equal(grp.find((l: any) => l.window === '3p-weekly').pool, 'extra')

  // 4. gemini-cli: buckets [Flash (60m), Pro (60m)] do NOT duplicate top-level session as "5-hour"!
  const cli = extractReadingLimits('gemini', {
    status: 'ok', updatedAt: NOW,
    session: { usedPercent: 94, windowMinutes: 60, resetsAt: NOW + 33 * MIN },
    buckets: [
      { name: 'Flash', usedPercent: 94, windowMinutes: 60, resetsAt: NOW + 33 * MIN },
      { name: 'Pro', usedPercent: 11, windowMinutes: 60, resetsAt: NOW + 50 * MIN }
    ]
  })
  assert.deepEqual(cli.map((l: any) => [l.label, l.minutes, l.left]), [['Flash', 60, 6], ['Pro', 60, 89]])
  // And a standalone 60-minute session window is labeled '1-hour', never '5-hour'.
  const cli60 = extractReadingLimits('gemini', { status: 'ok', updatedAt: NOW, session: { usedPercent: 50, windowMinutes: 60, resetsAt: NOW + 33 * MIN } })
  assert.equal(cli60[0].label, '1-hour')
})

test('shared Antigravity login (activeAccountId=null + currentAccount) restores valid Gemini limits while blocking bare null, sign-out, mismatch and cross-account cache/history', async () => {
  const MIN = 60000
  const mkAcc = (id: string | null) => ({ accounts: id ? [{ id }] : [], activeAccountId: id })
  const core = [
    { id: 'gemini-weekly', name: 'Gemini Models · Weekly', group: 'Gemini Models', usedPercent: 34, windowMinutes: 10080, resetsAt: NOW + 3400 * MIN },
    { id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 19, windowMinutes: 300, resetsAt: NOW + 120 * MIN }
  ]
  const sharedSec = { accounts: [], activeAccountId: null, selectedAccountId: null, currentAccount: { subject: 'shared-subj', identityKnown: true, authMethod: 'oauth-personal' } }
  const pts = (arr: [number, number][]) => arr.map(([ago, u]) => [(NOW - ago * MIN) / 1000, u, (NOW + 120 * MIN) / 1000])

  // 1. Valid shared login (activeAccountId=null, currentAccount present, usageMetadata.account.id=null, status=ok).
  let state: any = {
    claude: mkAcc('c'), codex: mkAcc(null), antigravity: sharedSec,
    rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, buckets: core, usageMetadata: { account: { id: null }, source: 'cli' } } }
  }
  const acc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => state })
  let agyCalls = 0
  const usage = createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {
      'local|antigravity|default|gemini-5h': { windowMinutes: 300, points: pts([[150, 1], [80, 10], [5, 19]]) },
      'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: pts([[150, 1], [80, 50], [5, 95]]) }
    } }),
    agyQuotas: async () => { agyCalls++; return [] },
    accounts: acc
  })
  const uShared = await usage.limitsOnly()
  const agShared = uShared.providers.find((p: any) => p.id === 'antigravity')
  assert.ok(agShared && agShared.connected)
  assert.deepEqual(agShared.limits.map((l: any) => [l.window, l.pool, l.left, l.stale]), [['gemini-5h', 'primary', 81, false], ['gemini-weekly', 'primary', 66, false]])
  assert.equal(buildRemainingUsage(uShared, { now: NOW }).sources.antigravity_gemini.remaining_percent, 66)
  assert.equal(agyCalls, 1)
  const sharedKey = acc.agyKey
  assert.ok(sharedKey.length > 0, 'shared login has a non-empty agyKey')

  // 2. Switching shared -> individual 'a' changes agyKey (invalidating cache) and isolates history!
  state = {
    claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
    rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, buckets: core, usageMetadata: { readingAccount: { accountId: 'a' } } } }
  }
  await acc.refresh(true)
  assert.notEqual(acc.agyKey, sharedKey, 'individual account must have distinct agyKey from shared login')
  await usage.limitsOnly()
  assert.equal(agyCalls, 2, 'switching shared -> individual invalidates agyCache')

  // 3. Individual 'a' rejects a reading carrying shared account.id=null!
  state = {
    claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
    rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, buckets: core, usageMetadata: { account: { id: null } } } }
  }
  await acc.refresh(true)
  const uIndMismatch = await usage.limitsOnly()
  assert.ok(!uIndMismatch.providers.find((p: any) => p.id === 'antigravity')?.limits.some((l: any) => !l.stale), 'individual account rejects shared null reading')

  // 4. Shared login rejects individual readingAccount='a' AND missing usageMetadata!
  for (const meta of [{ readingAccount: { accountId: 'a' } }, {}]) {
    state = {
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: sharedSec,
      rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, buckets: core, usageMetadata: meta } }
    }
    await acc.refresh(true)
    const uBad = await usage.limitsOnly()
    assert.deepEqual(uBad.providers.find((p: any) => p.id === 'antigravity')?.limits || [], [], 'shared login must reject mismatched or missing account metadata')
  }

  // 5. Bare activeAccountId=null WITHOUT currentAccount/systemDefault is NEVER assumed authenticated!
  let bareCalls = 0
  const uBare = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {} }),
    agyQuotas: async () => { bareCalls++; return [] },
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: { accounts: [], activeAccountId: null },
      rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, buckets: core, usageMetadata: { account: { id: null } } } }
    }) })
  }).limitsOnly()
  assert.equal(bareCalls, 0)
  assert.equal(uBare.providers.find((p: any) => p.id === 'antigravity'), undefined)

  // 6. Shared currentAccount + explicit signed_out is still rejected!
  let offCalls = 0
  const uExplicitOff = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {} }),
    agyQuotas: async () => { offCalls++; return [] },
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: sharedSec,
      rateLimits: { antigravity: { provider: 'antigravity', status: 'unavailable', updatedAt: NOW, buckets: core, usageMetadata: { failureKind: 'signed_out', account: { id: null } } } }
    }) })
  }).limitsOnly()
  assert.equal(offCalls, 0)
  assert.equal(uExplicitOff.providers.find((p: any) => p.id === 'antigravity'), undefined)
})

test('alias-plus-history, model-plus-core and read-error-plus-history preserve original key/pool mapping without false primary takeover or alerts', async () => {
  const MIN = 60000
  const mkAcc = (id: string | null) => ({ accounts: id ? [{ id }] : [], activeAccountId: id })
  const mkLim = (id: string, used: number, mins: number, group: string) => ({
    id, name: `${group} · ${mins === 300 ? 'Five Hour' : 'Weekly'}`, group, usedPercent: used, windowMinutes: mins, resetsAt: NOW + (mins === 300 ? 120 : 3400) * MIN
  })
  const core = [mkLim('gemini-weekly', 34, 10080, 'Gemini Models'), mkLim('gemini-5h', 19, 300, 'Gemini Models')]
  const pts = (arr: [number, number][], dt: number) => arr.map(([ago, u]) => [(NOW - ago * MIN) / 1000, u, (NOW + dt * MIN) / 1000])

  // 1. alias-plus-history: explicit-group extra bucket (`slot-x` -> `3p-5h`) with matching raw-key history
  //    MUST NOT resurrect as a primary `slot-x` limit! Primary remains 66%, extra 3p-5h preserved at 0%.
  const uAlias = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|a|slot-x': { windowMinutes: 300, points: pts([[6, 100]], 120) } } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
      rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, usageMetadata: { readingAccount: { accountId: 'a' } }, buckets: [mkLim('slot-x', 100, 300, 'Claude and GPT models'), ...core] } }
    }) })
  }).limitsOnly()
  const agAlias = uAlias.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agAlias.limits.map((l: any) => [l.window, l.pool, l.left, l.stale]), [
    ['gemini-5h', 'primary', 81, false],
    ['gemini-weekly', 'primary', 66, false],
    ['3p-5h', 'extra', 0, false]
  ])
  assert.equal(buildRemainingUsage(uAlias, { now: NOW }).sources.antigravity_gemini.remaining_percent, 66)
  assert.equal(buildRemainingUsage(uAlias, { now: NOW }).sources.antigravity_claude_gpt.remaining_percent, 0)

  // 2. model-plus-core: explicit core gemini-5h (81%) & gemini-weekly (66%) take primary;
  //    separate gemini-pro (0%) stays preserved with its model name under pool='extra' (not global Gemini exhaustion).
  const uMixed = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {} }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
      rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, usageMetadata: { readingAccount: { accountId: 'a' } }, buckets: [mkLim('gemini-pro', 100, 300, 'Gemini Pro'), ...core] } }
    }) })
  }).limitsOnly()
  const agMixed = uMixed.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agMixed.limits.map((l: any) => [l.window, l.pool, l.left]), [
    ['gemini-5h', 'primary', 81],
    ['gemini-weekly', 'primary', 66],
    ['gemini-pro', 'extra', 0]
  ])
  assert.match(agMixed.limits.find((l: any) => l.window === 'gemini-pro').label, /Gemini Pro/)
  assert.equal(buildRemainingUsage(uMixed, { now: NOW }).sources.antigravity_gemini.remaining_percent, 66)

  // 3. Control: model-only Gemini (no explicit gemini-5h/weekly) keeps model buckets as primary!
  const uModelOnly = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: {} }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
      rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW, usageMetadata: { readingAccount: { accountId: 'a' } }, buckets: [mkLim('gemini-pro', 100, 300, 'Gemini Pro'), mkLim('gemini-flash', 20, 300, 'Gemini Flash')] } }
    }) })
  }).limitsOnly()
  const agModelOnly = uModelOnly.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agModelOnly.limits.map((l: any) => [l.window, l.pool, l.left]), [
    ['gemini-flash', 'primary', 80],
    ['gemini-pro', 'primary', 0]
  ])

  // 4. read-error-plus-history: unreadable Antigravity marks series fallback stale=true (never fresh 0% alert!).
  const uErr = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|a|gemini-weekly': { windowMinutes: 10080, points: pts([[110, 100]], 3400) } } }),
    accounts: createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({
      claude: mkAcc('c'), codex: mkAcc(null), antigravity: mkAcc('a'),
      rateLimits: { antigravity: { provider: 'antigravity', status: 'error', error: 'Network error', updatedAt: NOW, usageMetadata: { readingAccount: { accountId: 'a' } }, buckets: [] } }
    }) })
  }).limitsOnly()
  const agErr = uErr.providers.find((p: any) => p.id === 'antigravity')
  assert.equal(agErr.unreadable, true)
  assert.deepEqual(agErr.limits.map((l: any) => [l.window, l.pool, l.left, l.stale]), [['gemini-weekly', 'primary', 0, true]])
})

test('shared login A->B rejects explicit email/subject/org conflicts, clears prior fetching cache, and invalidates subjectless late agy without leaking identifiers', async () => {
  const MIN = 60000
  const reset = NOW + 120 * MIN
  const win5 = (usedPercent: number) => ({ usedPercent, windowMinutes: 300, resetsAt: reset })
  const emailOf = (k: string) => `${k}@example.invalid`
  const snap = (k: string, used: number, at: number, { subject = true, emailRaw = emailOf(k), readEmail = emailOf(k) } = {}) => ({
    claude: { activeAccountId: null, accounts: [], systemDefaultEmail: emailRaw, systemDefaultOrganizationUuid: `org-${k}` },
    codex: { activeAccountId: null, accounts: [], systemDefault: { hasAuth: true, email: emailRaw } },
    antigravity: { activeAccountId: null, selectedAccountId: null, accounts: [], currentAccount: { email: emailRaw, identityKnown: true, authMethod: 'oauth-personal', ...(subject ? { subject: `subj-${k}` } : {}) } },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', updatedAt: at, session: win5(used), usageMetadata: { readingAccount: { accountId: null, email: readEmail } } },
      codex: { provider: 'codex', status: 'ok', updatedAt: at, session: win5(used), usageMetadata: { readingAccount: { accountId: null, email: readEmail } } },
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: at, usageMetadata: { account: { id: null, email: readEmail } }, buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', ...win5(used) }] }
    }
  })

  // 1. Shared A (100% used) -> Shared B top-level with stale A Antigravity reading & Claude fetching:
  //    neither A's Gemini 0% nor A's Claude 0% cache leaks into B's rows, flat, or remaining-usage.json.
  let data: any = snap('a', 100, NOW)
  const acc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => structuredClone(data) })
  const usage = createUsage({ accounts: acc, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, clock: () => NOW, readLimits: () => ({ series: {} }) })
  await usage.limitsOnly()
  const keyA = acc.agyKey
  assert.ok(keyA.length > 0)

  data = snap('b', 21, NOW - 2 * MIN)
  data.rateLimits.antigravity = snap('a', 100, NOW).rateLimits.antigravity
  data.rateLimits.claude = { provider: 'claude', status: 'fetching', updatedAt: NOW, usageMetadata: { readingAccount: { accountId: null } } }
  data.rateLimits.codex = { provider: 'codex', status: 'ok', updatedAt: NOW, session: win5(100), usageMetadata: { readingAccount: { accountId: null, email: emailOf('a') } } }
  await acc.refresh(true)
  assert.notEqual(acc.agyKey, keyA, 'shared switch A->B must change agyKey')
  const uSwitch = await usage.limitsOnly()
  assert.deepEqual(uSwitch.limits, [], 'mismatched Gemini/Codex readings and prior Claude cache must not leak into B')
  const remSwitch = buildRemainingUsage(uSwitch, { now: NOW }).sources
  assert.equal(remSwitch.antigravity_gemini.remaining_percent, null)
  assert.equal(remSwitch.claude_subscription.remaining_percent, null)
  assert.equal(remSwitch.codex.remaining_percent, null)

  // 2. Normalized email match (mixed case + surrounding spaces) is accepted cleanly and keeps same agyKey.
  data = snap('b', 21, NOW - 2 * MIN, { emailRaw: '  B@Example.Invalid ', readEmail: 'b@example.invalid' })
  await acc.refresh(true)
  const keyB = acc.agyKey
  const uNorm = await usage.limitsOnly()
  assert.deepEqual(uNorm.limits.map((l: any) => [l.provider, l.left, l.stale]), [['claude', 79, false], ['codex', 79, false], ['antigravity', 79, false]])
  data = snap('b', 21, NOW - 2 * MIN, { emailRaw: 'b@example.invalid', readEmail: 'B@EXAMPLE.INVALID' })
  await acc.refresh(true)
  assert.equal(acc.agyKey, keyB, 'normalized email must produce a stable agyKey')

  // 3. Subjectless shared A->B switch invalidates agyKey & discards late in-flight agy 0% response.
  const pending: ((v: any) => void)[] = []
  let now = NOW
  let qData: any = snap('a', 100, NOW - MIN, { subject: false })
  const qAcc = createAccounts({ clock: () => now, readText: () => '', read: async () => structuredClone(qData) })
  const qUsage = createUsage({
    accounts: qAcc,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    clock: () => now,
    readLimits: () => ({ series: {} }),
    agyQuotas: () => new Promise(r => pending.push(r))
  })
  await qAcc.refresh(true)
  const oldKey = qAcc.agyKey
  const reqA = qUsage.refreshAgyQuotas()
  now += 3000
  qData = snap('b', 21, NOW - 2 * MIN, { subject: false })
  await qAcc.refresh(true)
  assert.notEqual(qAcc.agyKey, oldKey, 'subjectless email-only switch must change agyKey')
  const reqB = qUsage.refreshAgyQuotas()
  assert.equal(pending.length, 2, 'subjectless switch must issue a new agy request')
  pending[0]([{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 100, left: 0, resetsAt: reset, at: NOW, stale: false, source: 'agy' }])
  pending[1]([])
  await Promise.all([reqA, reqB])
  const uLate = await qUsage.limitsOnly()
  assert.equal(uLate.providers.find((p: any) => p.id === 'antigravity').limits[0].left, 79)
  assert.equal(buildRemainingUsage(uLate, { now }).sources.antigravity_gemini.remaining_percent, 79)

  // 4. Zero emails, subjects or org UUIDs leak in outputs or agyKey.
  const dump = JSON.stringify({ uSwitch, uNorm, uLate, keys: [keyA, keyB, oldKey, qAcc.agyKey], rem: buildRemainingUsage(uLate, { now }) })
  for (const secret of ['a@example.invalid', 'b@example.invalid', 'B@Example.Invalid', 'subj-a', 'subj-b', 'org-a', 'org-b']) {
    assert.ok(!dump.includes(secret), 'must never expose ' + secret)
  }
})

test('unattributed default history never overwrites shared Claude/Gemini/Codex current 79% or leaks pace, while same-principal observations and managed-ID newer exhaustion work', async () => {
  const MIN = 60000
  const reset = NOW + 120 * MIN
  let now = NOW + 2 * MIN
  const win5 = (usedPercent: number) => ({ usedPercent, windowMinutes: 300, resetsAt: reset })
  const sharedSnap = (k: string, used: number, at: number, { anonymous = false } = {}) => ({
    claude: anonymous
      ? { activeAccountId: null, accounts: [], systemDefault: { hasAuth: true } }
      : { activeAccountId: null, accounts: [], systemDefaultEmail: `${k}@example.invalid`, systemDefaultOrganizationUuid: `org-${k}` },
    codex: anonymous
      ? { activeAccountId: null, accounts: [], systemDefault: { hasAuth: true } }
      : { activeAccountId: null, accounts: [], systemDefault: { hasAuth: true, email: `${k}@example.invalid` } },
    antigravity: anonymous
      ? { activeAccountId: null, selectedAccountId: null, accounts: [], currentAccount: { identityKnown: true, authMethod: 'oauth-personal' } }
      : { activeAccountId: null, selectedAccountId: null, accounts: [], currentAccount: { email: `${k}@example.invalid`, subject: `subj-${k}`, identityKnown: true, authMethod: 'oauth-personal' } },
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', updatedAt: at, session: win5(used), usageMetadata: { readingAccount: { accountId: null } } },
      codex: { provider: 'codex', status: 'ok', updatedAt: at, session: win5(used), usageMetadata: { readingAccount: { accountId: null } } },
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: at, usageMetadata: { account: { id: null } }, buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', ...win5(used) }] }
    }
  })

  // 1. First read of shared user B with unattributed 100% `default` history on disk across Claude, Codex & Gemini:
  //    all three MUST keep live 79%, pace=null (withheld), and remaining-usage.json=79% (never overwritten to 0%!).
  const defaultPt = { windowMinutes: 300, points: [[NOW / 1000, 100, reset / 1000]] }
  const series: any = {
    'local|claude|default|session': defaultPt,
    'local|codex|default|session': defaultPt,
    'local|antigravity|default|gemini-5h': defaultPt
  }
  let data: any = sharedSnap('b', 21, NOW - 2 * MIN)
  const acc = createAccounts({ clock: () => now, readText: () => '', read: async () => structuredClone(data) })
  const usage = createUsage({ accounts: acc, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, clock: () => now, readLimits: () => ({ series }) })
  const uFirst = await usage.limitsOnly()
  for (const p of ['claude', 'codex', 'antigravity']) {
    const row = uFirst.providers.find((x: any) => x.id === p).limits[0]
    assert.equal(row.left, 79, `${p} must keep verified live 79% despite default 100% history`)
    assert.equal(row.stale, false)
    assert.equal(row.pace, null, `${p} must withhold pace on first observation with only unattributed default history`)
  }
  const remFirst = buildRemainingUsage(uFirst, { now }).sources
  assert.deepEqual([remFirst.claude_subscription.remaining_percent, remFirst.codex.remaining_percent, remFirst.antigravity_gemini.remaining_percent], [79, 79, 79])

  // 2. Same verified shared principal B observed over >= 1h builds in-memory same-principal pace,
  //    and switching to shared principal C (or signing out) immediately clears B's history so C starts with pace=null!
  const t0 = NOW - 150 * MIN, tReset = NOW + 150 * MIN
  const mkB = (agoMin: number, used: number) => ({
    ...sharedSnap('b', used, NOW - agoMin * MIN),
    rateLimits: {
      claude: { provider: 'claude', status: 'ok', updatedAt: NOW - agoMin * MIN, session: { usedPercent: used, windowMinutes: 300, resetsAt: tReset }, usageMetadata: { readingAccount: { accountId: null } } },
      codex: { provider: 'codex', status: 'ok', updatedAt: NOW - agoMin * MIN, session: { usedPercent: used, windowMinutes: 300, resetsAt: tReset }, usageMetadata: { readingAccount: { accountId: null } } },
      antigravity: { provider: 'antigravity', status: 'ok', updatedAt: NOW - agoMin * MIN, usageMetadata: { account: { id: null } }, buckets: [{ id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: used, windowMinutes: 300, resetsAt: tReset }] }
    }
  })
  const accObs = createAccounts({ clock: () => now, readText: () => '', read: async () => structuredClone(data) })
  const usageObs = createUsage({ accounts: accObs, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, clock: () => now, readLimits: () => ({ series }) })
  for (const [ago, u] of [[120, 10], [60, 40], [0, 70]]) {
    now = NOW - ago * MIN
    data = mkB(ago, u)
    await accObs.refresh(true)
  }
  const uSameB = await usageObs.limitsOnly()
  assert.equal(uSameB.providers.find((x: any) => x.id === 'claude').limits[0].pace?.runsOut, true, 'verified same-principal observations compute pace')
  // Switch to C -> B's observations cleared immediately, C gets 79% & pace=null!
  now = NOW + MIN
  data = sharedSnap('c', 21, NOW)
  await accObs.refresh(true)
  const uSwitchC = await usageObs.limitsOnly()
  assert.equal(uSwitchC.providers.find((x: any) => x.id === 'claude').limits[0].left, 79)
  assert.equal(uSwitchC.providers.find((x: any) => x.id === 'claude').limits[0].pace, null, 'switching shared B->C clears in-memory observations')

  // 3. Anonymous shared login (no email/subject/org) keeps verified current 79% but never carries pace across polls.
  let anonNow = NOW - 120 * MIN
  let anonData: any = sharedSnap('x', 10, anonNow, { anonymous: true })
  const accAnon = createAccounts({ clock: () => anonNow, readText: () => '', read: async () => structuredClone(anonData) })
  const usageAnon = createUsage({ accounts: accAnon, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, clock: () => anonNow, readLimits: () => ({ series }) })
  for (const [ago, u] of [[120, 10], [60, 40], [0, 70]]) {
    anonNow = NOW - ago * MIN
    anonData = sharedSnap('x', u, anonNow, { anonymous: true })
    await accAnon.refresh(true)
  }
  const uAnon = await usageAnon.limitsOnly()
  assert.equal(uAnon.providers.find((x: any) => x.id === 'claude').limits[0].left, 30)
  assert.equal(uAnon.providers.find((x: any) => x.id === 'claude').limits[0].pace, null, 'anonymous shared login withholds pace when principal cannot be verified')

  // 4. Control: stable managed account ID still adopts strictly newer local exhaustion (98% -> 100%) while rejecting `default` and `other`,
  //    and non-exhausted live readings remain authoritative over minor newer history drift.
  const managedSeries = {
    'local|claude|default|session': defaultPt,
    'local|claude|other|session': defaultPt,
    'local|claude|managed-b|session': { windowMinutes: 300, points: [[(NOW - 60 * MIN) / 1000, 90, reset / 1000], [NOW / 1000, 100, reset / 1000]] },
    'local|codex|managed-c|weekly': { windowMinutes: 10080, points: [[NOW / 1000, 5, (NOW + 6 * DAY) / 1000]] }
  }
  const accMan = createAccounts({
    clock: () => NOW + 2 * MIN,
    readText: () => '',
    read: async () => ({
      claude: { activeAccountId: 'managed-b', accounts: [{ id: 'managed-b' }] },
      codex: { activeAccountId: 'managed-c', accounts: [{ id: 'managed-c' }] },
      antigravity: { activeAccountId: null, accounts: [] },
      rateLimits: {
        claude: { provider: 'claude', status: 'ok', updatedAt: NOW - MIN, session: win5(98), usageMetadata: { readingAccount: { accountId: 'managed-b' } } },
        codex: { provider: 'codex', status: 'ok', updatedAt: NOW - MIN, weekly: { usedPercent: 4, windowMinutes: 10080, resetsAt: NOW + 6 * DAY }, usageMetadata: { readingAccount: { accountId: 'managed-c' } } }
      }
    })
  })
  const uMan = await createUsage({ accounts: accMan, roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' }, clock: () => NOW + 2 * MIN, readLimits: () => ({ series: managedSeries }) }).limitsOnly()
  assert.equal(uMan.providers.find((x: any) => x.id === 'claude').limits[0].left, 0)
  assert.equal(uMan.providers.find((x: any) => x.id === 'claude').limits[0].pace?.basis, 'exhausted')
  assert.equal(uMan.providers.find((x: any) => x.id === 'codex').limits[0].left, 96, 'non-exhausted live reading stays authoritative')
  assert.equal(buildRemainingUsage(uMan, { now: NOW + 2 * MIN }).sources.claude_subscription.remaining_percent, 0)
})

test('expired or stale core Gemini windows never demote valid model windows, while per-cycle valid core Gemini still takes priority', async () => {
  const MIN = 60000
  const mkAcc = (id: string) => ({ accounts: [{ id }], activeAccountId: id })
  const mkB = (id: string, group: string, used: number, mins: number, resetsAt: number) => ({
    id, name: `${group} · ${mins === 300 ? 'Five Hour' : 'Weekly'}`, group, usedPercent: used, windowMinutes: mins, resetsAt
  })

  // 1. Managed B has live valid gemini-pro (79%, 5h) + expired 55m-ago gemini-5h (0%) in local series:
  //    expired series ghost must NOT demote gemini-pro or emit 0% in remaining-usage.json!
  const uExpiredSeries = await createUsage({
    clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series: { 'local|antigravity|b|gemini-5h': { windowMinutes: 300, points: [[(NOW - 120 * MIN) / 1000, 100, (NOW - 55 * MIN) / 1000]] } } }),
    accounts: createAccounts({
      clock: () => NOW, readText: () => '',
      read: async () => ({
        claude: mkAcc('b'), codex: { accounts: [], activeAccountId: null }, antigravity: mkAcc('b'),
        rateLimits: {
          antigravity: {
            provider: 'antigravity', status: 'ok', updatedAt: NOW - 2 * MIN,
            usageMetadata: { readingAccount: { accountId: 'b' } },
            buckets: [mkB('gemini-pro', 'Gemini Pro', 21, 300, NOW + 120 * MIN)]
          }
        }
      })
    })
  }).limitsOnly()
  const agExp = uExpiredSeries.providers.find((p: any) => p.id === 'antigravity')
  assert.deepEqual(agExp.limits.map((l: any) => [l.window, l.pool, l.left, l.stale]), [['gemini-pro', 'primary', 79, false]])
  assert.equal(buildRemainingUsage(uExpiredSeries, { now: NOW }).sources.antigravity_gemini.remaining_percent, null)

  // 2. Live expired gemini-5h (resetsAt <= now) + valid weekly core (66%) + valid 5h gemini-pro (79%):
  //    valid weekly core does NOT cover 5h cycle, and expired 5h core does NOT demote valid 5h gemini-pro!
  const pvMixedCycles = buildProviderViews({
    parsed: parseAllProviders({
      claude: { accounts: [], activeAccountId: null },
      codex: { accounts: [], activeAccountId: null },
      antigravity: mkAcc('b'),
      rateLimits: {
        antigravity: {
          provider: 'antigravity', status: 'ok', updatedAt: NOW - 2 * MIN,
          usageMetadata: { readingAccount: { accountId: 'b' } },
          buckets: [
            mkB('gemini-5h', 'Gemini Models', 100, 300, NOW - 10 * MIN),
            mkB('gemini-weekly', 'Gemini Models', 34, 10080, NOW + 3400 * MIN),
            mkB('gemini-pro', 'Gemini Pro', 21, 300, NOW + 120 * MIN),
            mkB('gemini-pro-weekly', 'Gemini Pro', 90, 10080, NOW + 3400 * MIN)
          ]
        }
      }
    }),
    now: NOW
  })
  const agCycles = pvMixedCycles.providers.find((p: any) => p.id === 'antigravity')
  assert.equal(agCycles.limits.find((l: any) => l.window === 'gemini-pro').pool, 'primary', 'expired 5h core + valid weekly core must NOT demote valid 5h model')
  assert.equal(agCycles.limits.find((l: any) => l.window === 'gemini-pro-weekly').pool, 'extra', 'valid weekly core DOES demote weekly model sub-bucket')
  assert.equal(agCycles.limits.find((l: any) => l.window === 'gemini-weekly').pool, 'primary')

  // 3. Non-expired stale fromSeries gemini-5h must ALSO not demote valid 5h gemini-pro!
  const pvStaleSeries = buildProviderViews({
    parsed: parseAllProviders({
      claude: { accounts: [], activeAccountId: null },
      codex: { accounts: [], activeAccountId: null },
      antigravity: mkAcc('b'),
      rateLimits: {
        antigravity: {
          provider: 'antigravity', status: 'ok', updatedAt: NOW - 2 * MIN,
          usageMetadata: { readingAccount: { accountId: 'b' } },
          buckets: [mkB('gemini-pro', 'Gemini Pro', 21, 300, NOW + 120 * MIN)]
        }
      }
    }),
    agyLimits: [{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 100, left: 0, resetsAt: NOW + 60 * MIN, at: NOW - 30 * MIN, stale: false, fromSeries: true, source: 'orca' }],
    now: NOW
  })
  const agStale = pvStaleSeries.providers.find((p: any) => p.id === 'antigravity')
  assert.equal(agStale.limits.find((l: any) => l.window === 'gemini-5h').stale, true)
  assert.equal(agStale.limits.find((l: any) => l.window === 'gemini-pro').pool, 'primary', 'stale core fallback must NOT demote valid model')
})

test('antigravity.activeAccountId without accounts array recovers matching ID history on agy failure while rejecting sign-out, empty/mismatched lists, default, foreign and late replies', async () => {
  const MIN = 60000
  const base = {
    claude: { accounts: [{ id: 'c1' }], activeAccountId: 'c1' },
    codex: { accounts: [{ id: 'x1' }], activeAccountId: 'x1' }
  }
  const series = {
    'local|antigravity|b|gemini-weekly': { windowMinutes: 10080, points: [[(NOW - 5000) / 1000, 11, (NOW + DAY) / 1000]] },
    'local|antigravity|default|gemini-5h': { windowMinutes: 300, points: [[(NOW - 5000) / 1000, 99, (NOW + HOUR) / 1000]] },
    'local|antigravity|a|gemini-5h': { windowMinutes: 300, points: [[(NOW - MIN) / 1000, 50, (NOW + HOUR) / 1000]] },
    'local|antigravity|a|gemini-weekly': { windowMinutes: 10080, points: [[(NOW - MIN) / 1000, 70, (NOW + DAY) / 1000]] }
  }

  // 1. Omitted accounts array with explicit activeAccountId='a': after agy fails, recovers ONLY 'a' 50%/30% (ignoring 'b' and 'default').
  const runCase = async (antigravity: any, agyReading: any = undefined) => {
    const acc = createAccounts({
      clock: () => NOW, readText: () => '',
      read: async () => ({ ...base, antigravity, rateLimits: agyReading ? { antigravity: agyReading } : {} })
    })
    const u = await createUsage({
      accounts: acc, clock: () => NOW,
      roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
      readLimits: () => ({ series }),
      agyQuotas: async () => { throw Error('agy unavailable') }
    }).limitsOnly()
    return { acc, u, agy: u.limits.filter((l: any) => l.provider === 'antigravity') }
  }

  const ok = await runCase({ activeAccountId: 'a' })
  assert.deepEqual(ok.agy.map((l: any) => [l.window, l.left, l.source, l.stale]), [
    ['gemini-5h', 50, 'orca', false],
    ['gemini-weekly', 30, 'orca', false]
  ])
  assert.equal(buildRemainingUsage(ok.u, { now: NOW }).sources.antigravity_gemini.remaining_percent, 30)
  assert.equal(buildRemainingUsage(ok.u, { now: NOW }).sources.antigravity_gemini.source, 'orca-usage-readings.json')

  // 2. Rejections preserved: empty accounts:[], malformed accounts:null, mismatched accounts:[{id:'b'}], unattributed 'default', blank/pipe id, bare null, and explicit signed_out.
  for (const [label, sec, reading] of [
    ['empty accounts', { accounts: [], activeAccountId: 'a' }, undefined],
    ['malformed accounts', { accounts: null, activeAccountId: 'a' }, undefined],
    ['id conflict with accounts', { accounts: [{ id: 'b' }], activeAccountId: 'a' }, undefined],
    ['default id', { activeAccountId: 'default' }, undefined],
    ['blank id', { activeAccountId: '   ' }, undefined],
    ['pipe id', { activeAccountId: 'a|b' }, undefined],
    ['bare null', { activeAccountId: null }, undefined],
    ['explicit signed_out', { activeAccountId: 'a' }, { provider: 'antigravity', status: 'unavailable', updatedAt: NOW, usageMetadata: { failureKind: 'signed_out' } }]
  ] as any) {
    const res = await runCase(sec, reading)
    assert.deepEqual(res.agy, [], label + ' must be rejected')
    assert.equal(res.acc.agySignedOut, true, label + ' must mark agySignedOut')
  }

  // 3. Reading ID conflict (active 'a' without accounts vs readingAccount 'b') rejects 'b' live buckets and marks 'a' fallback stale.
  const mis = await runCase({ activeAccountId: 'a' }, {
    provider: 'antigravity', status: 'ok', updatedAt: NOW,
    usageMetadata: { readingAccount: { accountId: 'b' } },
    buckets: [{ id: 'gemini-5h', name: 'Gemini', usedPercent: 99, windowMinutes: 300, resetsAt: NOW + HOUR }]
  })
  assert.ok(!mis.agy.some((l: any) => l.left === 1), 'mismatched account b bucket must be rejected')
  assert.ok(mis.agy.every((l: any) => l.stale === true), 'fallback during mismatch stays stale')

  // 4. Late agy response on a -> b switch without accounts array is discarded via agyKey/agyGen.
  let active = 'a'
  const pending: ((v: any) => void)[] = []
  const swAcc = createAccounts({ clock: () => NOW, readText: () => '', read: async () => ({ ...base, antigravity: { activeAccountId: active }, rateLimits: {} }) })
  const swUsage = createUsage({
    accounts: swAcc, clock: () => NOW,
    roots: { orca: '/tmp/nonexistent-bc', claude: [], codex: [], antigravity: [], bots: '' },
    readLimits: () => ({ series }),
    agyQuotas: () => new Promise(r => pending.push(r))
  })
  await swAcc.refresh(true)
  const keyA = swAcc.agyKey
  const reqA = swUsage.refreshAgyQuotas()
  active = 'b'
  await swAcc.refresh(true)
  assert.notEqual(swAcc.agyKey, keyA, 'a->b switch without accounts must change agyKey')
  const reqB = swUsage.refreshAgyQuotas()
  pending[0]([{ provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 95, left: 5, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'agy' }])
  pending[1]([])
  await Promise.all([reqA, reqB])
  const uAfter = await swUsage.limitsOnly()
  assert.deepEqual(uAfter.limits.filter((l: any) => l.provider === 'antigravity').map((l: any) => [l.window, l.left]), [['gemini-weekly', 89]])
})

test('Gemini internal GPT quota proof: separates dedicated GPT, proven shared pool, unproven 3p/series-only, and independent Codex without confusing 0% and missing', async () => {
  // 1. classifyAgyGptPool proof rules
  assert.deepEqual(classifyAgyGptPool('gemini-5h', 'Gemini Models · Five Hour', 'Gemini Models'), { poolGroup: 'Gemini Models', gptPool: null })
  assert.deepEqual(classifyAgyGptPool('3p-5h', 'Claude and GPT models · Five Hour', 'Claude and GPT models'), { poolGroup: 'Claude and GPT models', gptPool: 'shared' })
  assert.deepEqual(classifyAgyGptPool('gpt-5h', 'GPT models · Five Hour', 'GPT models'), { poolGroup: 'GPT models', gptPool: 'dedicated' })
  assert.deepEqual(classifyAgyGptPool('3p-5h', 'Third-party models · Five Hour', 'Third-party models'), { poolGroup: 'Third-party models', gptPool: null })
  assert.deepEqual(classifyAgyGptPool('3p-5h', 'Claude models · Five Hour', 'Claude models'), { poolGroup: 'Claude models', gptPool: null })
  assert.deepEqual(classifyAgyGptPool('3p-5h', '', ''), { poolGroup: '', gptPool: null })

  // 2. Dedicated GPT bucket does not collide with 3p-5h (Claude-only) and stays extra (never primary)
  const mixed = extractReadingLimits('antigravity', {
    provider: 'antigravity', status: 'ok', updatedAt: NOW,
    buckets: [
      { id: 'gemini-5h', name: 'Gemini Models · Five Hour', group: 'Gemini Models', usedPercent: 20, windowMinutes: 300, resetsAt: NOW + 2 * HOUR },
      { id: 'gemini-weekly', name: 'Gemini Models · Weekly', group: 'Gemini Models', usedPercent: 30, windowMinutes: 10080, resetsAt: NOW + 4 * DAY },
      { id: 'gpt-5h', name: 'GPT models · Five Hour', group: 'GPT models', usedPercent: 100, windowMinutes: 300, resetsAt: NOW + 2 * HOUR },
      { id: 'gpt-weekly', name: 'GPT models · Weekly', group: 'GPT models', usedPercent: 60, windowMinutes: 10080, resetsAt: NOW + 5 * DAY },
      { id: '3p-5h', name: 'Claude models · Five Hour', group: 'Claude models', usedPercent: 50, windowMinutes: 300, resetsAt: NOW + 3 * HOUR }
    ]
  })
  assert.deepEqual(mixed.map((l: any) => [l.window, l.pool, l.gptPool ?? null, l.poolGroup ?? '', l.left, l.label]), [
    ['gemini-5h', 'primary', null, '', 80, '5-hour · Gemini models'],
    ['gemini-weekly', 'primary', null, '', 70, 'Weekly · Gemini models'],
    ['gpt-5h', 'extra', 'dedicated', 'GPT models', 0, '5-hour · GPT models'],
    ['gpt-weekly', 'extra', 'dedicated', 'GPT models', 40, 'Weekly · GPT models'],
    ['3p-5h', 'extra', null, 'Claude models', 50, '5-hour · Claude models']
  ])

  // 3. Series-only 3p-5h/3p-weekly fallback (no live group/name metadata) NEVER fabricates Claude & GPT proof
  const pvSeries = buildProviderViews({
    parsed: {
      antigravity: {
        id: 'antigravity', name: 'Antigravity', plan: '', status: 'ok', connected: true, fetching: false, unreadable: false, reason: '', readAt: NOW, source: 'orca', accounts: null, limits: [], money: null
      }
    },
    agyLimits: [
      { provider: 'antigravity', window: 'gemini-5h', minutes: 300, used: 10, left: 90, resetsAt: NOW + 2 * HOUR, at: NOW - 60000, stale: false, fromSeries: true },
      { provider: 'antigravity', window: '3p-5h', minutes: 300, used: 40, left: 60, resetsAt: NOW + 2 * HOUR, at: NOW - 60000, stale: false, fromSeries: true }
    ],
    now: NOW
  })
  const agySeries = pvSeries.providers.find((p: any) => p.id === 'antigravity')
  const lim3p = agySeries.limits.find((l: any) => l.window === '3p-5h')
  assert.equal(lim3p.gptPool, null, 'series-only 3p-5h must not claim GPT proof')
  assert.equal(lim3p.label, '5-hour · Third-party', 'series-only 3p-5h must not fabricate Claude & GPT label')

  // 4. Web view allow-list preserves sanitized poolGroup & gptPool and strips secrets
  const wv = createWebView()
  const webOut = wv.reply('usage', {
    at: NOW, providers: [{
      id: 'antigravity', name: 'Antigravity', connected: true,
      limits: [{
        provider: 'antigravity', window: '3p-5h', pool: 'extra',
        poolGroup: 'Claude and GPT models sam@secret.example /Users/sam/x',
        gptPool: 'shared', label: '5-hour · Claude & GPT models',
        minutes: 300, used: 50, left: 50, resetsAt: NOW + HOUR, at: NOW, stale: false, source: 'orca'
      }]
    }]
  })
  const wl = webOut.providers[0].limits[0]
  assert.equal(wl.gptPool, 'shared')
  assert.equal(wl.poolGroup, 'Claude and GPT models')
  assert.ok(!JSON.stringify(webOut).includes('sam@secret.example'))
})
