import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { claudePromptLine, createPrompts, extractPromptRow, isOwnerChat, stripOrcaBlocks } from './prompts.mjs'

const T0 = Date.parse('2026-12-16T01:00:00Z')
const iso = (min: number) => new Date(T0 + min * 60000).toISOString()

function userRow(content: unknown, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    type: 'user',
    userType: 'external',
    uuid: extra.uuid || 'u-' + Math.random().toString(36).slice(2, 10),
    sessionId: extra.sessionId || 'sess-ops-1',
    timestamp: extra.timestamp || iso(0),
    message: { role: 'user', content },
    ...extra
  })
}

test('0.9.1 prompt extraction: real-looking fixture rows (plain, Orca blocks, <<< >>>, SOUL/memory/rules, mail, notifications)', () => {
  const fixture = [
    // 1. Plain owner prompt (string)
    {
      row: userRow('Check the list of ropes', { uuid: 'u1', timestamp: iso(1) }),
      want: 'Check the list of ropes'
    },
    // 2. Plain owner prompt (array text + image)
    {
      row: userRow([{ type: 'image', source: { type: 'base64', data: 'abc' } }, { type: 'text', text: '[Image #1] Align the header row' }], { uuid: 'u2', timestamp: iso(2) }),
      want: '[Image #1] Align the header row'
    },
    // 3. Prompt following a single [Orca: ...] paragraph
    {
      row: userRow(
        '[Orca: if you asked your owner a question in this chat that is still unanswered, put it on an item as Needs you.]\n\nPaint the boat shed and go ahead',
        { uuid: 'u3', timestamp: iso(3) }
      ),
      want: 'Paint the boat shed and go ahead'
    },
    // 4. Prompt following multiple [Orca: ...] paragraphs including <<< ... >>> bodies
    {
      row: userRow(
        '[Orca: your other chats active in the last 48 h, newest first:\n<<<\nchat:abc  "Home"  1h ago\n>>>]\n\n' +
        '[Orca: your live work now, from your Items:\n<<<\n#12 in progress: "Dashboard polish"\n>>>]\n\n' +
        'Add the harbour bell too',
        { uuid: 'u4', timestamp: iso(4) }
      ),
      want: 'Add the harbour bell too'
    },
    // 5. Prompt following [Orca: ...] where <<< ... >>> comes immediately after ]
    {
      row: userRow(
        '[Orca: your other chats active in the last 48 h]\n<<<\nchat:xyz "Harbor" 4h ago\n>>>\n\nDrop the last line of the poem',
        { uuid: 'u5', timestamp: iso(5) }
      ),
      want: 'Drop the last line of the poem'
    },
    // 6. Prompt following [Your SOUL.md was updated; ...] and an [Orca: ...] block
    {
      row: userRow(
        '[Your SOUL.md was updated; this replaces your earlier standing instructions.]\n\n# HARBOR-HELPER\n\n- Keep changes scoped.\n\n[Orca: your live work now:\n<<<\n#42 in progress\n>>>]\n\nShow the tide times in blue',
        { uuid: 'u6', timestamp: iso(6) }
      ),
      want: 'Show the tide times in blue'
    },
    // 7. Prompt following [Your SOUL.md was updated; ...] with NO later [Orca: ...] block
    {
      row: userRow(
        '[Your SOUL.md was updated; this replaces your earlier standing instructions.]\n\n# HARBOR-HELPER\n\n## Rules\n\n- Never push without approval.\n\nWhat do you think of this layout?',
        { uuid: 'u7', timestamp: iso(7) }
      ),
      want: 'What do you think of this layout?'
    },
    // 8. Prompt following [Since your last message: ...] containing nested [markdown](link)
    {
      row: userRow(
        '[Since your last message: 1 automation finished: updated [daily check](item:21).]\n\nCan we run that on Laptop too?',
        { uuid: 'u8', timestamp: iso(8) }
      ),
      want: 'Can we run that on Laptop too?'
    },
    // 9. Prompt following [Your MEMORY.md changed ...] with <<< ... >>>
    {
      row: userRow(
        '[Your MEMORY.md changed outside this chat.\n<<<\n- Keep notes short.\n>>>]\n\nKeep one boat | one flag',
        { uuid: 'u9', timestamp: iso(9) }
      ),
      want: 'Keep one boat | one flag'
    },
    // 10. Agent mail -> dropped
    {
      row: userRow('──── From: HARBOR-LEAD (handoff) ────\nSubject: Check usage\nPlease inspect usage.', { uuid: 'u10', timestamp: iso(10) }),
      want: null
    },
    // 11. Agent mail preceded by [Orca: ...] and [Your SOUL.md was updated; ...] -> dropped
    {
      row: userRow(
        '[Your SOUL.md was updated; this replaces your earlier standing instructions.]\n\n# HARBOR-HELPER\n\n[Orca: your live work now:\n<<<\n#12\n>>>]\n\n──── From: ORCA_SESSION_ID:AAA (handoff) ────\nSubject: Update\nBody',
        { uuid: 'u11', timestamp: iso(11) }
      ),
      want: null
    },
    // 12. <task-notification> -> dropped
    {
      row: userRow('<task-notification>\n<task-id>abc</task-id>\n<status>completed</status>\n</task-notification>', { uuid: 'u12', timestamp: iso(12) }),
      want: null
    },
    // 13. [SYSTEM NOTIFICATION -> dropped
    {
      row: userRow('[SYSTEM NOTIFICATION] Worker finished.', { uuid: 'u13', timestamp: iso(13) }),
      want: null
    },
    // 14. Orca-only row -> dropped
    {
      row: userRow('[Orca: if you asked your owner a question in this chat that is still unanswered, put it on an item.]', { uuid: 'u14', timestamp: iso(14) }),
      want: null
    },
    // 15. tool_result row -> dropped
    {
      row: userRow([{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }], { uuid: 'u15', timestamp: iso(15) }),
      want: null
    },
    // 16. Local command / compact summary / meta -> dropped
    {
      row: userRow('<command-name>/compact</command-name>', { uuid: 'u16', timestamp: iso(16) }),
      want: null
    },
    {
      row: userRow('Summary of conversation', { uuid: 'u17', timestamp: iso(17), isCompactSummary: true }),
      want: null
    },
    {
      row: userRow('[Your memory/ topic files changed outside this chat.]\nChanged: memory/daily.md\nAdded:\n<<<\n- 12-16 note\n>>>\n\n──── From: HARBOR-LEAD ────\nHi', { uuid: 'u18', timestamp: iso(18) }),
      want: null
    }
  ]

  for (const tc of fixture) {
    const got = claudePromptLine(tc.row)
    assert.equal(got ? got.text : null, tc.want, 'row: ' + tc.row.slice(0, 80))
  }
  assert.equal(stripOrcaBlocks('[Orca: unclosed block without closing bracket'), '')
  assert.equal(extractPromptRow({ type: 'assistant', timestamp: iso(0), message: { content: 'hi' } }), null)
})

test('0.9.1 chat ownership: Sam chats vs Slack, GitHub, automation, and group chats', () => {
  const excluded = new Set(['bg-1', 'slack-1', 'gh-1'])
  assert.equal(isOwnerChat({ id: 'home-1', home: true, homeOf: 'owner', title: 'Home' }, excluded), true)
  assert.equal(isOwnerChat({ id: 'home-2', home: true, title: 'Home' }, excluded), true)
  assert.equal(isOwnerChat({ id: 'home-other', home: true, homeOf: 'teammate', title: 'Home' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'direct-1', home: false, title: 'Plugin polish' }, excluded), true)
  assert.equal(isOwnerChat({ id: 'auto-1', home: false, title: 'PR watch (shop) run 41' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'bot-group-member-123', home: false, title: 'Harbor' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'bg-1', home: false, title: 'Background task' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'slack-1', home: false, title: '#dev-shop thread' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'gh-1', home: false, title: 'PR #101' }, excluded), false)
  assert.equal(isOwnerChat({ id: 'src-1', home: false, title: 'Thread', source: 'slack' }, excluded), false)
})

test('0.9.1 createPrompts: maps sessions, deduplicates symlinks, filters non-Sam chats, reads incrementally, and handles missing transcripts quietly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-prompts-'))
  try {
    const orcaDir = join(dir, 'orca')
    const claudeMain = join(dir, '.claude', 'projects')
    const profileHome = join(dir, 'orca', 'claude-profiles', 'p1', 'home')
    const opsDir = join(claudeMain, '-Users-sam--orca-bots-harbor-helper')
    const mgrDir = join(claudeMain, '-Users-sam--orca-bots-harbor-skipper')
    mkdirSync(opsDir, { recursive: true })
    mkdirSync(mgrDir, { recursive: true })
    mkdirSync(profileHome, { recursive: true })
    // Symlink profile projects -> main projects to verify zero double-counting.
    symlinkSync(claudeMain, join(profileHome, 'projects'))

    // Build minimal agent-session-domain.db
    const dbPath = join(orcaDir, 'agent-session-domain.db')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
      CREATE TABLE agent_session_background (session_id TEXT PRIMARY KEY);
      CREATE TABLE journal_connector_replies (session_id TEXT NOT NULL);
      CREATE TABLE pr_chat_actions (chat_id TEXT NOT NULL);
      CREATE TABLE pr_event_deliveries (chat_id TEXT NOT NULL);
    `)
    const ins = db.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)')
    ins.run('chat-ops-home', JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-ops' } }] }))
    ins.run('chat-mgr-home', JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-mgr' } }] }))
    ins.run('chat-mgr-auto', JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-auto' } }] }))
    ins.run('chat-ops-slack', JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-slack' } }] }))
    db.prepare('INSERT INTO agent_session_background (session_id) VALUES (?)').run('chat-mgr-auto')
    db.prepare('INSERT INTO journal_connector_replies (session_id) VALUES (?)').run('chat-ops-slack')
    db.close()

    const opsFile = join(opsDir, 'sess-ops.jsonl')
    writeFileSync(opsFile, [
      userRow('[Orca: live work:\n<<<\n#1\n>>>]\n\nPaint the boat shed', { uuid: 'p1', sessionId: 'sess-ops', timestamp: iso(10) }),
      userRow('──── From: HARBOR-LEAD (handoff) ────\nSubject: Hi', { uuid: 'p2', sessionId: 'sess-ops', timestamp: iso(12) }),
      userRow('And add a lantern by the door', { uuid: 'p3', sessionId: 'sess-ops', timestamp: iso(15) })
    ].join('\n') + '\n')

    writeFileSync(join(mgrDir, 'sess-mgr.jsonl'), [
      userRow('Check the PR queue', { uuid: 'm1', sessionId: 'sess-mgr', timestamp: iso(5) })
    ].join('\n') + '\n')

    // Automation and Slack transcripts must NOT be counted
    writeFileSync(join(mgrDir, 'sess-auto.jsonl'), userRow('PR watch run.', { uuid: 'a1', sessionId: 'sess-auto', timestamp: iso(16) }) + '\n')
    writeFileSync(join(opsDir, 'sess-slack.jsonl'), userRow('Someone replied in Slack thread', { uuid: 's1', sessionId: 'sess-slack', timestamp: iso(17) }) + '\n')

    const open = (p: string) => new DatabaseSync(p, { readOnly: true })
    const roots = { orca: orcaDir, claude: [claudeMain, join(profileHome, 'projects')] }
    const reader = createPrompts({ roots, open, clock: () => T0 + 20 * 60000 })

    const chats = new Map([
      ['chat-ops-home', { bot: 'HARBOR-HELPER', home: true, homeOf: 'owner', title: 'Home' }],
      ['chat-mgr-home', { bot: 'HARBOR-SKIPPER', home: true, homeOf: 'owner', title: 'Home' }],
      ['chat-mgr-auto', { bot: 'HARBOR-SKIPPER', home: false, title: 'PR watch run 1' }],
      ['chat-ops-slack', { bot: 'HARBOR-HELPER', home: false, title: 'Slack thread' }]
    ])

    const res1 = reader.read({ chats, names: new Set(['HARBOR-HELPER', 'HARBOR-SKIPPER']), now: T0 + 20 * 60000 })
    assert.equal(res1.available, true)
    assert.deepEqual(
      res1.prompts.map((p: any) => [p.id, p.bot, p.text]),
      [
        ['p:p3', 'HARBOR-HELPER', 'And add a lantern by the door'],
        ['p:p1', 'HARBOR-HELPER', 'Paint the boat shed'],
        ['p:m1', 'HARBOR-SKIPPER', 'Check the PR queue']
      ]
    )

    // Incremental append: a new owner prompt appears immediately on next read()
    appendFileSync(opsFile, userRow('Paint the small boat', { uuid: 'p4', sessionId: 'sess-ops', timestamp: iso(18) }) + '\n')
    const res2 = reader.read({ chats, names: new Set(['HARBOR-HELPER', 'HARBOR-SKIPPER']), now: T0 + 20 * 60000 })
    assert.equal(res2.prompts.length, 4)
    assert.equal(res2.prompts[0].id, 'p:p4')
    assert.equal(res2.prompts[0].text, 'Paint the small boat')

    // Laptop / missing transcripts: returns empty with available: false and no error
    const emptyReader = createPrompts({ roots: { orca: join(dir, 'nope'), claude: [join(dir, 'missing-claude')] }, open })
    const resEmpty = emptyReader.read({ chats, names: new Set(['HARBOR-HELPER']), now: T0 + 20 * 60000 })
    assert.deepEqual(resEmpty, { prompts: [], available: false })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.10 scheduled automations, reminders and waits in a Home Chat do not count as Sam prompts, while Sam messages (even reminder-like text) in the same chat do', () => {
  // 1. Transcript-level fallback (even without agent-session-domain.db):
  // Exact Orca wait/reminder/event markers drop, while user text resembling a reminder stays.
  assert.equal(
    claudePromptLine(userRow(
      '[Your SOUL.md was updated; this replaces your earlier standing instructions.]\n\n# HARBOR-BOAT-REPAIRS\n\n' +
      'Reminder for PR example/shop#102 (SHOP-101, item 31). Check CI.\n\n' +
      '[Orca: it is 2026-12-17T10:15:00.000Z, the time you were asked to act at. This is the only run.]',
      { uuid: 'rem-footer', timestamp: iso(1) }
    )),
    null
  )
  assert.equal(
    claudePromptLine(userRow(
      'Check whether PR #102 merged.\n\n[Orca: the deadline 2026-12-17T12:00:00.000Z came before the event you were waiting for. This is the wait\'s only run.]',
      { uuid: 'wait-deadline', timestamp: iso(2) }
    )),
    null
  )
  assert.equal(
    claudePromptLine(userRow(
      'Check PR #102.\n\n[Orca: nothing you were waiting for came within 7 days (expired 2026-12-24T12:00:00.000Z). This is the wait\'s only run — wait again, move the item, or close it.]',
      { uuid: 'wait-expired', timestamp: iso(3) }
    )),
    null
  )
  assert.equal(
    claudePromptLine(userRow(
      'Watch Slack mentions\n\n[Orca event: Slack · message · 2026-12-17T12:00:00.000Z]\nFrom: Alice',
      { uuid: 'evt-auto', timestamp: iso(4) }
    )),
    null
  )
  const ownerLikeReminder = claudePromptLine(userRow(
    'Reminder for PR example/shop#102: check if Alex approved it yet',
    { uuid: 'sam-rem-text', timestamp: iso(5) }
  ))
  assert.equal(ownerLikeReminder?.text, 'Reminder for PR example/shop#102: check if Alex approved it yet')

  // 2. Full journal_items + journal_item_aliases integration in a bot's Home Chat:
  const dir = mkdtempSync(join(tmpdir(), 'bc-prompts-auto-'))
  try {
    const orcaDir = join(dir, 'orca')
    const claudeMain = join(dir, '.claude', 'projects')
    const devDir = join(claudeMain, '-Users-sam--orca-bots-harbor-boat-repairs')
    mkdirSync(orcaDir, { recursive: true })
    mkdirSync(devDir, { recursive: true })

    const dbPath = join(orcaDir, 'agent-session-domain.db')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
      CREATE TABLE journal_items (
        session_id TEXT NOT NULL,
        epoch TEXT NOT NULL,
        item_id TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0,
        prompt INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (session_id, epoch, item_id)
      );
      CREATE TABLE journal_item_aliases (
        session_id TEXT NOT NULL,
        epoch TEXT NOT NULL,
        provider_item_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        PRIMARY KEY (session_id, epoch, provider_item_id)
      );
    `)
    db.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(
      'chat-dev-home',
      JSON.stringify({ providerHandleChain: [{ handle: { sessionId: 'sess-dev-home' } }] })
    )
    const insItem = db.prepare('INSERT INTO journal_items (session_id, epoch, item_id, hidden, prompt, payload_json) VALUES (?, ?, ?, 0, 1, ?)')
    const insAlias = db.prepare('INSERT INTO journal_item_aliases (session_id, epoch, provider_item_id, item_id) VALUES (?, ?, ?, ?)')

    // (a) Deleted one-time reminder in Home Chat (both journal origin=automation-run AND Orca footer)
    insItem.run('chat-dev-home', 'ep1', 'orca:1', JSON.stringify({
      observedAt: T0 + 10 * 60000,
      body: {
        kind: 'message', role: 'user', origin: 'automation-run',
        memorySource: 'Automation PR 102 Approve 확인',
        automationRun: { runId: 'r1', trigger: 'scheduled', automation: { id: 'deleted-once-1', name: 'PR 102 Approve 확인' } },
        blocks: [{ type: 'text', text: 'Reminder for PR example/shop#102 (SHOP-101, item 31). Check with gh now.' }]
      }
    }))
    insAlias.run('chat-dev-home', 'ep1', 'claude:sess-dev-home:u-auto-once', 'orca:1')

    // (b) Recurring scheduled automation in Home Chat (NO trailing [Orca: ...] footer; ONLY journal origin=automation-run)
    insItem.run('chat-dev-home', 'ep1', 'orca:2', JSON.stringify({
      observedAt: T0 + 12 * 60000,
      body: {
        kind: 'message', role: 'user', origin: 'automation-run',
        memorySource: 'Automation Morning briefing (Harbor)',
        automationRun: { runId: 'r2', trigger: 'scheduled', automation: { id: 'sched-1', name: 'Morning briefing (Harbor)' } },
        blocks: [{ type: 'text', text: 'Morning briefing (Harbor). Summarize open items for Sam.' }]
      }
    }))
    insAlias.run('chat-dev-home', 'ep1', 'claude:sess-dev-home:u-auto-recurring', 'orca:2')

    // (c) Brand-new automation-run in Home Chat before journal_item_aliases is populated (pending unaliased fallback)
    insItem.run('chat-dev-home', 'ep1', 'orca:3', JSON.stringify({
      observedAt: T0 + 14 * 60000,
      body: {
        kind: 'message', role: 'user', origin: 'automation-run',
        memorySource: 'Automation Hourly CI check',
        automationRun: { runId: 'r3', trigger: 'scheduled' },
        blocks: [{ type: 'text', text: 'Hourly scheduled CI status check for all open PRs in shop.' }]
      }
    }))

    // (d) Real owner message in the EXACT SAME Home Chat (normal prose)
    insItem.run('chat-dev-home', 'ep1', 'orca:4', JSON.stringify({
      observedAt: T0 + 16 * 60000,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'PR 102 리뷰 어떻게 돼가고 있어?' }] }
    }))
    insAlias.run('chat-dev-home', 'ep1', 'claude:sess-dev-home:u-sam-normal', 'orca:4')

    // (e) Real owner message in the EXACT SAME Home Chat whose text resembles a reminder!
    insItem.run('chat-dev-home', 'ep1', 'orca:5', JSON.stringify({
      observedAt: T0 + 18 * 60000,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Reminder for PR example/shop#102: merge once Alex approves' }] }
    }))
    insAlias.run('chat-dev-home', 'ep1', 'claude:sess-dev-home:u-sam-reminder-text', 'orca:5')
    db.close()

    writeFileSync(join(devDir, 'sess-dev-home.jsonl'), [
      userRow(
        'Reminder for PR example/shop#102 (SHOP-101, item 31). Check with gh now.\n\n[Orca: it is 2026-12-16T01:10:00.000Z, the time you were asked to act at. This is the only run.]',
        { uuid: 'u-auto-once', sessionId: 'sess-dev-home', timestamp: iso(10) }
      ),
      userRow(
        'Morning briefing (Harbor). Summarize open items for Sam.',
        { uuid: 'u-auto-recurring', sessionId: 'sess-dev-home', timestamp: iso(12) }
      ),
      userRow(
        'Hourly scheduled CI status check for all open PRs in shop.',
        { uuid: 'u-auto-pending', sessionId: 'sess-dev-home', timestamp: iso(14) }
      ),
      userRow(
        'PR 102 리뷰 어떻게 돼가고 있어?',
        { uuid: 'u-sam-normal', sessionId: 'sess-dev-home', timestamp: iso(16) }
      ),
      userRow(
        'Reminder for PR example/shop#102: merge once Alex approves',
        { uuid: 'u-sam-reminder-text', sessionId: 'sess-dev-home', timestamp: iso(18) }
      )
    ].join('\n') + '\n')

    const open = (p: string) => new DatabaseSync(p, { readOnly: true })
    const reader = createPrompts({ roots: { orca: orcaDir, claude: [claudeMain] }, open, clock: () => T0 + 20 * 60000 })
    const chats = new Map([
      ['chat-dev-home', { bot: 'HARBOR-BOAT-REPAIRS', home: true, homeOf: 'owner', title: 'Home' }]
    ])

    const res = reader.read({ chats, names: new Set(['HARBOR-BOAT-REPAIRS']), now: T0 + 20 * 60000 })
    assert.equal(res.available, true)
    assert.deepEqual(
      res.prompts.map((p: any) => [p.id, p.bot, p.text]),
      [
        ['p:u-sam-reminder-text', 'HARBOR-BOAT-REPAIRS', 'Reminder for PR example/shop#102: merge once Alex approves'],
        ['p:u-sam-normal', 'HARBOR-BOAT-REPAIRS', 'PR 102 리뷰 어떻게 돼가고 있어?']
      ]
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('prompts: non-Harbor & mismatched home folders (lead, harbor-skipper, old-sparrow, meadow-press, meadow-harvest, ops, harbor-helper, meadow-helper) resolve to exact bot.id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-prompts-homes-'))
  try {
    const claudeMain = join(dir, '.claude', 'projects')
    const homes: [string, string, string][] = [
      ['lead', 'id-lead', 'Ask LEAD directly'],
      ['ops', 'id-helper', 'Ask shared HELPER directly'],
      ['harbor-skipper', 'id-hmgr', 'Ask HARBOR-LEAD directly'],
      ['harbor-helper', 'id-hhelp', 'Ask HARBOR-HELPER directly'],
      ['meadow-helper', 'id-mhelp', 'Ask MEADOW-HELPER directly'],
      ['old-sparrow', 'id-sparrow', 'Ask MEADOW-SPARROW directly'],
      ['meadow-press', 'id-mpress', 'Ask MEADOW-APPLE-PRESS directly'],
      ['meadow-harvest', 'id-mharvest', 'Ask MEADOW-OLD-HARVEST directly']
    ]
    const slugToId = new Map(homes.map(([slug, id]) => [slug, id]))
    const chats = new Map<string, any>()
    for (let i = 0; i < homes.length; i++) {
      const [slug, id, msg] = homes[i]
      const d = join(claudeMain, '-Users-sam--orca-bots-' + slug)
      mkdirSync(d, { recursive: true })
      const sid = 'sess-' + slug
      writeFileSync(join(d, sid + '.jsonl'), userRow(msg, { uuid: 'u-' + slug, sessionId: sid, timestamp: iso(1 + i) }) + '\n')
      chats.set(sid, { bot: id, botId: id, home: true, homeOf: 'owner', title: 'Home' })
    }
    const reader = createPrompts({ roots: { orca: join(dir, 'no-db'), claude: [claudeMain] }, open: null, clock: () => T0 + 30 * 60000 })
    // With chats (botId): every bot resolves to its exact bot.id with zero HELPER collision
    const res1 = reader.read({ chats, names: new Set(slugToId.values()), now: T0 + 30 * 60000 })
    assert.equal(res1.available, true)
    assert.equal(res1.prompts.length, homes.length)
    for (const [, id, msg] of homes) {
      assert.ok(res1.prompts.some((p: any) => p.bot === id && p.text === msg), 'missing prompt for ' + id)
    }
    // Without chats, using botOfHome callback: resolves every mismatched folder slug cleanly
    const res2 = reader.read({ botOfHome: (s: string) => slugToId.get(s.toLowerCase()) || null, now: T0 + 30 * 60000 })
    assert.equal(res2.prompts.length, homes.length)
    for (const [, id, msg] of homes) {
      assert.ok(res2.prompts.some((p: any) => p.bot === id && p.text === msg), 'botOfHome missing prompt for ' + id)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
