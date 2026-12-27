// Where Orca keeps its files, and the programs this plugin starts, are known for macOS only. On another computer the worker answers the
// panel from here: it starts no program and opens no file, and the panel says why it is empty.
import './layout.js'
import './state.js'

// For tests: the kind of computer.
export const host = { platform: process.platform }

export function standAside(orca, version) {
  const { view, EMPTY } = globalThis.BotLayout, { SCHEMA, STRINGS } = globalThis.BotState
  const info = () => ({ source: { name: 'this Orca', origin: 'local', note: '' }, lastError: '', version, ownerName: '' })
  const empty = () => ({ schema: SCHEMA, at: Date.now(), bots: [], meta: {}, layout: view(EMPTY), icons: {}, home: {}, chats: {}, relations: [], items: [], workers: [], unlinked: [], busy: [], panes: [], flows: [], asks: [], warnings: [STRINGS.macOnly], macOnly: true, ...info() })
  const no = { ok: false }
  const answers = { status: info(), messages: { changed: false }, usage: { missing: 'off' }, prefs: null, setPrefs: no, art: { rev: '', art: {} }, plans: { plans: {} }, keepPlan: no, answers: { rev: 0, list: [] },
    openChat: no, openItem: no, openWorker: no, answer: no, answerUndo: no, webState: null, webOpen: no, layoutForm: no, setLayout: no, setPicture: no, undoLayout: no, setOwnerName: no }
  orca.panels.handle('snapshot', async () => empty())
  for (const [name, said] of Object.entries(answers)) orca.panels.handle(name, async () => said)
}
