import { assert, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAccounts } from './usage-accounts.mjs'
import { buildProviderViews, KNOWN_PROVIDERS, parseAllProviders, providerDisplayName, sanitizeText } from './usage-agents.mjs'
import { createUsage, DAY, HOUR } from './usage.mjs'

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
