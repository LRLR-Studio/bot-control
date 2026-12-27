// OpenCode SQLite usage reader tests: model normalization, deduplication, no double-count of claude-agent.
import { assert, test } from 'orca/testing'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inferProviderFamily, normalizeOpenCodeModel, openCodeProvider, openCodeRouteModel, opencodeSig, readOpenCodeUsage } from './usage-opencode.mjs'
import { defaultOpen } from './live.mjs'
import { hourStart } from './usage.mjs'

test('0.9.4 data-driven normalizeOpenCodeModel, openCodeRouteModel and openCodeProvider handle any provider automatically', () => {
  assert.equal(normalizeOpenCodeModel('anthropic', 'claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(normalizeOpenCodeModel('anthropic', 'anthropic/claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(normalizeOpenCodeModel('anthropic', 'haiku-5-5'), 'claude-haiku-5-5')
  assert.equal(normalizeOpenCodeModel('openai', 'openai/gpt-6.3-astra'), 'gpt-6.3-astra')
  assert.equal(normalizeOpenCodeModel('google', 'google/gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'google-ai-plan/gemini-4-carbon'), 'Gemini 4 Carbon')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-4-hydrogen'), 'Gemini 4 Hydrogen')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-3.5-flash-lite'), 'Gemini 3.5 Flash Lite')
  assert.equal(normalizeOpenCodeModel('google-ai-plan', 'gemini-flash-lite-latest'), 'Gemini Flash Lite Latest')
  assert.equal(normalizeOpenCodeModel('google-vertex', 'gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(normalizeOpenCodeModel('openrouter', 'google/gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(normalizeOpenCodeModel('openrouter', 'anthropic/claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(normalizeOpenCodeModel('deepseek', 'deepseek/deepseek-r1'), 'deepseek-r1')
  assert.equal(normalizeOpenCodeModel('acme-ai', 'acme-70b'), 'acme-70b')
  assert.equal(normalizeOpenCodeModel('anthropic', ''), null)

  // Family inference from provider id (not a hardcoded allowlist).
  assert.equal(inferProviderFamily('google-ai-plan'), 'gemini')
  assert.equal(inferProviderFamily('google-vertex'), 'gemini')
  assert.equal(inferProviderFamily('anthropic-vertex'), 'claude')
  assert.equal(inferProviderFamily('azure-openai'), 'openai')
  assert.equal(inferProviderFamily('openrouter'), null)
  assert.equal(inferProviderFamily('deepseek'), null)

  // Provider resolution: known provider family wins (route-based), else model family, else unknown provider id verbatim.
  assert.equal(openCodeProvider('anthropic', 'claude-opus-5-5'), 'claude')
  assert.equal(openCodeProvider('openai', 'gpt-6.3-astra'), 'codex')
  assert.equal(openCodeProvider('google', 'Gemini 4 Neon'), 'antigravity')
  assert.equal(openCodeProvider('google-ai-plan', 'Gemini 4 Neon'), 'antigravity')
  assert.equal(openCodeProvider('google-vertex', 'Gemini 4 Neon'), 'antigravity')
  assert.equal(openCodeProvider('openrouter', 'Gemini 4 Neon'), 'antigravity')
  assert.equal(openCodeProvider('openrouter', 'google/gemini-4-neon'), 'antigravity')
  // Route beats model family: Claude/GPT via google-ai-plan belongs to Gemini plan (antigravity).
  assert.equal(openCodeProvider('google-ai-plan', 'claude-opus-5-5'), 'antigravity')
  assert.equal(openCodeProvider('google-ai-plan', 'gpt-6.3-astra'), 'antigravity')
  assert.equal(openCodeRouteModel('google-ai-plan', 'gemini-4-neon'), 'Gemini 4 Neon')
  assert.equal(openCodeRouteModel('google-ai-plan', 'claude-opus-5-5'), 'claude-opus-5-5@gemini-plan')
  assert.equal(openCodeRouteModel('google-ai-plan', 'gpt-6.3-astra'), 'gpt-6.3-astra@gemini-plan')
  // Unknown providers are preserved, never dropped or forced to claude.
  assert.equal(openCodeProvider('deepseek', 'deepseek-r1'), 'deepseek')
  assert.equal(openCodeProvider('acme-ai', 'acme-70b'), 'acme-ai')
  assert.equal(openCodeProvider('openrouter', 'deepseek/deepseek-r1'), 'openrouter')
})

test('readOpenCodeUsage reads session_v2 and legacy session DBs read-only, sums output+reasoning, dedupes across DBs, and skips claude-agent', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const dir = mkdtempSync(join(tmpdir(), 'bc-oc-usage-'))
  try {
    const db1Path = join(dir, 'managed.db')
    const db2Path = join(dir, 'system.db')
    const t1 = Date.parse('2026-12-15T18:10:00Z')
    const t2 = Date.parse('2026-12-15T18:20:00Z')
    const tOld = Date.parse('2026-12-01T00:00:00Z')

    // DB 1: modern schema (session_v2, model.id)
    const db1 = new DatabaseSync(db1Path)
    db1.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
    `)
    db1.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_1', '/Users/sam/Projects/harbor-notes')
    db1.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_ca', '/private/tmp/demo')
    const ins1 = db1.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    ins1.run('m1', 'ses_1', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'anthropic', id: 'claude-opus-5-5' },
      tokens: { input: 10, output: 100, reasoning: 50, cache: { read: 5000, write: 300 } },
      cost: 0.05
    }))
    // claude-agent row: already in Claude transcripts, must be skipped.
    ins1.run('m_ca', 'ses_ca', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'claude-agent', id: 'haiku' },
      tokens: { input: 2, output: 147, reasoning: 62, cache: { read: 15000, write: 300 } },
      cost: 0
    }))
    // Too old: filtered out by `since`.
    ins1.run('m_old', 'ses_1', 'assistant', tOld, tOld, JSON.stringify({
      model: { providerID: 'anthropic', id: 'claude-opus-5-5' },
      tokens: { input: 999, output: 999, reasoning: 0, cache: { read: 0, write: 0 } }
    }))
    db1.close()

    // DB 2: legacy schema (session, model.modelID with provider prefix) + duplicate of (ses_1, m1).
    const db2 = new DatabaseSync(db2Path)
    db2.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
    `)
    db2.prepare('INSERT INTO session VALUES (?, ?)').run('ses_2', '/Users/sam/.orca/bots/harbor-helper')
    const ins2 = db2.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    // Duplicate of m1 from db1: must count once.
    ins2.run('m1', 'ses_1', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'anthropic', modelID: 'anthropic/claude-opus-5-5' },
      tokens: { input: 10, output: 100, reasoning: 50, cache: { read: 5000, write: 300 } }
    }))
    // Distinct message with modelID + provider prefix.
    ins2.run('m2', 'ses_2', 'assistant', t2, t2, JSON.stringify({
      model: { providerID: 'anthropic', modelID: 'anthropic/claude-haiku-5-5' },
      tokens: { input: 5, output: 40, reasoning: 10, cache: { read: 1000, write: 200 } }
    }))
    db2.close()

    const open = await defaultOpen()
    const res = readOpenCodeUsage({ paths: [db1Path, join(dir, 'missing.db'), db2Path], open, since: Date.parse('2026-12-15T00:00:00Z'), hourStart })
    assert.equal(res.dbs, 2)
    assert.equal(res.calls, 2)
    assert.equal(res.skipped, 1)
    const byId = Object.fromEntries(res.sessions.map(s => [s.session!, s]))
    assert.deepEqual(Object.keys(byId).sort(), ['ses_1', 'ses_2'])
    assert.equal(byId.ses_1.cwd, '/Users/sam/Projects/harbor-notes')
    assert.deepEqual(byId.ses_1.h[hourStart(t1)]['claude-opus-5-5'], [10, 150, 5000, 300])
    assert.equal(byId.ses_1.providers['claude-opus-5-5'], 'claude')
    assert.equal(byId.ses_2.cwd, '/Users/sam/.orca/bots/harbor-helper')
    assert.deepEqual(byId.ses_2.h[hourStart(t2)]['claude-haiku-5-5'], [5, 50, 1000, 200])

    assert.ok(opencodeSig([db1Path, db2Path]).length > 0)
    assert.equal(opencodeSig([join(dir, 'missing.db')]), '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('0.9.4 readOpenCodeUsage counts google-ai-plan, openrouter, unknown providers, and routes google-ai-plan gpt/claude to Gemini plan allocation', async () => {
  let DatabaseSync: any
  try { ({ DatabaseSync } = await import('node:sqlite')) } catch { return }
  const dir = mkdtempSync(join(tmpdir(), 'bc-oc-094-'))
  try {
    const dbPath = join(dir, 'opencode.db')
    const t1 = Date.parse('2026-12-15T18:10:00Z')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session_v2 VALUES (?, ?)').run('ses_g', '/Users/sam')
    const ins = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, 1, ?, ?, ?)')
    ins.run('m_gem', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'gemini-4-neon' },
      tokens: { input: 8000, output: 5, reasoning: 20, cache: { read: 0, write: 0 } },
      cost: 0
    }))
    ins.run('m_or', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'openrouter', id: 'google/gemini-4-neon' },
      tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 0.01
    }))
    ins.run('m_gpt', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'gpt-6.3-astra' },
      tokens: { input: 500, output: 80, reasoning: 20, cache: { read: 0, write: 0 } },
      cost: 0
    }))
    ins.run('m_cl', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'google-ai-plan', id: 'claude-opus-5-5' },
      tokens: { input: 600, output: 100, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 0
    }))
    ins.run('m_unk', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'deepseek', id: 'deepseek/deepseek-r1' },
      tokens: { input: 300, output: 50, reasoning: 10, cache: { read: 0, write: 0 } },
      cost: 0.002
    }))
    ins.run('m_ca', 'ses_g', 'assistant', t1, t1, JSON.stringify({
      model: { providerID: 'claude-agent', id: 'opus' },
      tokens: { input: 999, output: 999, reasoning: 0, cache: { read: 0, write: 0 } },
      cost: 0
    }))
    db.close()

    const open = await defaultOpen()
    const res = readOpenCodeUsage({ paths: [dbPath], open, since: Date.parse('2026-12-15T00:00:00Z'), hourStart })
    assert.equal(res.calls, 5)
    assert.equal(res.skipped, 1)
    const s = res.sessions[0]
    const bucket = s.h[hourStart(t1)]
    // google-ai-plan/gemini-4-neon and openrouter google/gemini-4-neon normalize and merge as "Gemini 4 Neon".
    assert.deepEqual(bucket['Gemini 4 Neon'], [8100, 45, 0, 0])
    assert.equal(s.providers['Gemini 4 Neon'], 'antigravity')
    // google-ai-plan gpt and claude calls are scoped to @gemini-plan under antigravity.
    assert.deepEqual(bucket['gpt-6.3-astra@gemini-plan'], [500, 100, 0, 0])
    assert.equal(s.providers['gpt-6.3-astra@gemini-plan'], 'antigravity')
    assert.deepEqual(bucket['claude-opus-5-5@gemini-plan'], [600, 100, 0, 0])
    assert.equal(s.providers['claude-opus-5-5@gemini-plan'], 'antigravity')
    // Unknown provider is counted and keeps its provider id verbatim.
    assert.deepEqual(bucket['deepseek-r1'], [300, 60, 0, 0])
    assert.equal(s.providers['deepseek-r1'], 'deepseek')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
