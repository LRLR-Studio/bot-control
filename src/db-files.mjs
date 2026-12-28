// 0.16.0: whether Orca's four files are still the ones that were opened. Orca may put a new file in a file's place (a repair, a
// restore), and an open connection goes on reading the old one with no error. This is the one place that notices: live.mjs
// (the watch) and changes.mjs (the marks) both ask it, open their files again when its number moved, and everything kept from
// the old file is read once more (reads.mjs). A look is four fstat-like calls: some 20 microseconds.
// Provides to worker.mjs, live.mjs, changes.mjs: createDbFiles, FILES.
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { ORCA_DIR } from './paths.mjs'

export const FILES = ['orchestration.db', 'bot-items.sqlite', 'bot-work.sqlite', 'agent-session-domain.db']
// The number of a file is not given to another one on APFS; its birth time tells them apart where it could be.
const idOf = path => { try { const s = statSync(path); return s.ino + '|' + s.birthtimeMs } catch { return null } }
export function createDbFiles({ dir = ORCA_DIR, id = idOf, names = FILES } = {}) {
  let ids = names.map(f => id(join(dir, f))), turn = 0, why = ''
  return {
    // Looks now. The number moves when a file was replaced, went away or came back.
    turn() {
      const now = names.map(f => id(join(dir, f))), at = now.findIndex((x, i) => x !== ids[i])
      if (at >= 0) { why = names[at] + (now[at] === null ? ' is gone' : ' was replaced'); ids = now; turn++ }
      return turn
    },
    // What moved it last.
    get why() { return why }
  }
}
