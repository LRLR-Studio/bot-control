// Made-up bots and projects for the tests (test-only; never loaded by the plugin): somebody else's Orca, with
// 0, 3, 10, 30 or 45 bots, 0 to 4 projects, and groups inside the projects or none.
export const PROJECTS = [
  { id: 'harbor', name: 'Harbor', color: '#2f81f7', groups: ['Docks', 'Tides', 'Crew'] },
  { id: 'meadow', name: 'Meadow', color: '#3fb950', groups: ['Seeds', 'Bees', 'Paths'] },
  { id: 'quarry', name: 'Quarry', color: '#db6d28', groups: ['Stone', 'Carts', 'Maps'] },
  { id: 'orchard', name: 'Orchard', color: '#a371f7', groups: ['Pears', 'Plums', 'Press'] }
]
// The first three are names Orca takes and Bot Control once dropped: a space, Hangul, a dot.
const NAMES = ['Rex Helper', '개발봇', 'web.dev', 'Otter', 'Lantern', 'web-app', 'web-api', 'Pip & Co', 'Morning notes', 'Juniper',
  'Kestrel', 'Ferry', 'Oak', 'Tally', 'Sparrow', '번역 도우미', 'Bramble', 'Quill', 'Harbor lights', 'Moss',
  'Ember', 'Finch', 'Cobalt', 'Willow', 'Pepper', 'on-call handoff', 'Sage', 'Drift', 'Marble', 'Clover',
  'Beacon', 'Heron', 'Saffron', '문서 정리', 'Thistle', 'Comet', 'Anchor', 'nightly.build', 'Poppy', 'Lark', 'Basil', 'Tundra', 'Release notes', 'Fennel', 'Wren']
export const madeId = (i: number) => 'bot-' + String(i + 1).padStart(3, '0')
export const madeBots = (n: number) => NAMES.slice(0, n).map((name, i) => ({ id: madeId(i), name }))
// The layout file of that Orca, or null for none. Bots go round the projects, and round each project's groups.
export function madeLayout(n: number, projects: number, groups: boolean): any {
  if (!projects) return null
  const list = PROJECTS.slice(0, projects), seen = new Map<string, number>()
  return {
    v: 1,
    projects: list.map(p => ({ id: p.id, name: p.name, color: p.color, ...(groups ? { groups: p.groups.map(name => ({ id: name.toLowerCase(), name })) } : {}) })),
    bots: Object.fromEntries(madeBots(n).map((b, i) => {
      const p = list[i % projects], k = seen.get(p.id) || 0; seen.set(p.id, k + 1)
      return [b.id, { name: b.name, project: p.id, ...(k === 0 && n > 3 ? { role: 'manager' } : groups ? { group: p.groups[k % 3].toLowerCase() } : {}) }]
    }))
  }
}
// Every setup the tests go through.
export const SETUPS = [0, 3, 10, 30].flatMap(bots => [0, 1, 2, 3].flatMap(projects => (projects ? [false, true] : [false]).map(groups => ({ bots, projects, groups }))))
export const setupName = (s: typeof SETUPS[number]) => `${s.bots} bots, ${s.projects} projects${s.groups ? ' with groups' : ''}`
// A snapshot as the worker sends it. meta and layout: what src/layout.js makes of the bots and the file.
export function madeSnap(bots: { id: string, name: string }[], meta: any, layout: any, now = Date.now()) {
  const H = 3600000, ids = bots.map(b => b.id), busy = ids.filter((_, i) => i % 4 === 1)
  const worker = (bot: string, k: number) => [bot, 400 + k, 'Worker ' + k, 'In progress', now - 60000 * (k + 1), '', null, '', 'w-' + bot + k]
  return {
    schema: 2, at: now, bots: ids, meta, ...(layout ? { layout } : {}),
    icons: Object.fromEntries(ids.map(id => [id, meta[id]?.icon || 'bot'])),
    items: ids.slice(0, 2).map((id, i) => [id, 7 + i, i ? 'waiting' : 'needs_you', 'Item ' + (7 + i), i ? '' : 'Which one?', null, { events: [], links: [], prs: [], options: [], updatedAt: now - H, createdAt: now - 2 * H }]),
    workers: ids.flatMap((id, i) => i % 5 === 2 ? [worker(id, 0), worker(id, 1)] : []), unlinked: [], home: {}, chats: Object.fromEntries(ids.map(id => [id, [['tok-' + id, 'Home', true, now - H]]])),
    warnings: [], panes: [], flows: ids.slice(1, 6).map((id, i) => ({ id: 'f' + i, a: ids[0], b: id, time: now - 300000 * (i + 1), title: 'Message ' + i, kind: 2, waiting: false, answered: 0, body: '' })),
    asks: [], answer: 'send', busy, busyChats: {}, inbox: {}, ownerName: ''
  }
}

// The worker names a bot in a command by its id. For a fake Orca that keeps its bots by name: the same command with the name.
export function byName(run: (args: string[], ...more: any[]) => Promise<any>) {
  const names = new Map<string, string>()
  return async (args: string[], ...more: any[]) => {
    const i = args.indexOf('--bot'), name = i > 0 && names.get(args[i + 1])
    const r = await run(name ? args.with(i + 1, name) : args, ...more)
    if (args[0] === 'bot' && args[1] === 'list') for (const b of [...r?.bots || []].reverse()) if (b.id && !b.server) names.set(b.id, b.name)
    return r
  }
}
