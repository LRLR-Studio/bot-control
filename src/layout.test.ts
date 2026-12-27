// Who belongs where, from the layout alone (layout.js): what a file may say, what a wrong one becomes, how a bot finds its
// entry, and who stands on which page. No browser, no files, no Orca.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import './layout.js'
import { madeBots, madeId, madeLayout, SETUPS, setupName } from './made-up.ts'

const L = (globalThis as any).BotLayout
const meta = (raw: any, bots: any[]) => L.classifyBots(bots, L.read(raw))
const put = (raw: any, bots: any[]) => { const l = L.read(raw), m = L.classifyBots(bots, l); return { ...L.arrange(L.view(l), bots.map(b => ({ id: b.id, meta: m[b.id] }))), meta: m } }
const names = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), name: 'Project ' + (i + 1) }))

test('no layout, an empty one or a senseless one: every bot in one bunch, no project, no title, nothing thrown', () => {
  const junk = [null, undefined, [], 'x', 7, {}, { projects: 'x', bots: 'y' }, { projects: [null, 7, {}, { id: '' }, { name: ' ' }, { id: 'all' }, { id: 'shared' }], bots: { a: null, b: 7 }, owner: [], shared: 'x', seats: {} }]
  for (const raw of junk) {
    const bots = madeBots(10), r = put(raw, bots)
    assert.deepEqual(r.pages, [{ id: 'shared', side: L.REST }], JSON.stringify(raw))
    assert.ok([...r.bots.values()].every((b: any) => b.side === L.REST && b.grp === 'all' && b.title === ''))
    assert.deepEqual(Object.values(r.meta).map((m: any) => m.display), bots.map(b => b.name), 'a name is shown as it is')
  }
})

test('every bot stands on exactly one page or on all of them, in every made-up setup; a bot with a project on its project\'s page', () => {
  for (const s of SETUPS) {
    const raw = madeLayout(s.bots, s.projects, s.groups), bots = [...madeBots(s.bots), { id: 'new', name: 'Late one' }], r = put(raw, bots), pages = new Map(r.pages.map((p: any) => [p.side, p.id]))
    assert.equal(r.bots.size, bots.length, setupName(s))
    for (const [id, b] of r.bots as Map<string, any>) { assert.ok(!b.side || pages.has(b.side), setupName(s) + ' ' + id); if (r.meta[id].project !== 'shared') assert.equal(pages.get(b.side), r.meta[id].project) }
    assert.equal(new Set(r.pages.map((p: any) => p.side)).size, r.pages.length)
  }
})

test('places: as written when free, else the next free one of left, right, top, bottom; one project stands left', () => {
  const sides = (p: any[]) => L.read({ projects: p }).projects.map((x: any) => L.NAMES[x.side])
  assert.deepEqual(sides(names(1)), ['left'])
  assert.deepEqual(sides(names(4)), ['left', 'right', 'top', 'bottom'])
  assert.deepEqual(sides([{ id: 'a' }, { id: 'b', side: 'left' }, { id: 'c', side: 'left' }, { id: 'd', side: 'toString' }]), ['right', 'left', 'top', 'bottom'])
})

test('five projects: the first four are shown, the bots of the fifth stand without a project, and the count of the rest is told', () => {
  const raw = { projects: names(6), bots: { x: { project: 'p5', role: 'manager', group: 'g' }, y: { project: 'p1' }, z: { project: 'nowhere' } } }, r = put(raw, [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }])
  assert.equal(L.view(L.read(raw)).more, 2)
  assert.deepEqual([r.meta.x.project, r.meta.x.group, r.meta.y.project, r.meta.z.project], ['shared', 'ungrouped', 'p1', 'shared'])
  assert.equal(r.bots.size, 3)
})

test('bots without a project beside projects: up to two on every page, more on a page of their own', () => {
  const raw = { projects: names(2), bots: { a: { project: 'p1' }, b: { project: 'p2' } } }, bots = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id }))
  assert.deepEqual(put(raw, bots.slice(0, 4)).pages.map((p: any) => p.id), ['p1', 'p2'])
  const r = put(raw, bots); assert.deepEqual(r.pages.at(-1), { id: 'shared', side: L.REST }); assert.ok(['c', 'd', 'e'].every(id => r.bots.get(id).side === L.REST))
})

test('an entry is found by id, then by name, then by an older name; two bots of one name share none; a rename keeps the place', () => {
  const raw = { projects: [{ id: 'p', groups: [{ id: 'g', name: 'G' }] }], bots: { 'id-1': { name: 'Alpha', project: 'p', group: 'g', label: 'The first', was: ['Old Alpha'] }, Beta: { project: 'p', order: 3 } } }
  const g = (bots: any[]) => Object.values(meta(raw, bots)).map((m: any) => [m.project, m.group, m.display])
  assert.deepEqual(g([{ id: 'id-1', name: 'Alpha' }]), [['p', 'g', 'The first']])
  assert.deepEqual(g([{ id: 'id-1', name: 'Renamed' }]), [['p', 'g', 'Renamed']], 'the new name is shown')
  assert.deepEqual(g([{ id: 'other', name: 'alpha' }]), [['p', 'g', 'The first']])
  assert.deepEqual(g([{ id: 'other', name: 'Old Alpha' }]), [['p', 'g', 'The first']], 'its label goes with its older names too')
  assert.deepEqual(g([{ id: 'other', name: 'Alpha' }, { id: 'id-1', name: 'Alpha' }]), [['shared', 'ungrouped', 'Alpha'], ['p', 'g', 'The first']], 'the id wins')
  assert.deepEqual(g([{ id: 'b1', name: 'Beta' }, { id: 'b2', name: 'Beta' }]).map(x => x[0]).sort(), ['p', 'p'].sort())
  const m: any = meta(raw, [{ id: 'id-1', name: 'Renamed' }])['id-1']; assert.deepEqual(m.aliases, ['Alpha', 'Old Alpha']); assert.equal(m.seat, 'Alpha')
})

test('match: only for a project that writes it, a plain beginning of the name, the longest first; an entry always wins', () => {
  const raw = { projects: [{ id: 'shop', match: ['SHOP-', 'SHOP-NEW-', 'a.c', ''] }, { id: 'zoo' }], bots: { 'SHOP-KEEPER': { project: 'zoo' } } }
  const m: any = meta(raw, ['SHOP-CART', 'shop-new-till', 'SHOP-KEEPER', 'ZOO-LION', 'abc', 'a.c-1', 'MY-SHOP-X'].map(name => ({ id: name, name })))
  assert.deepEqual(Object.values(m).map((x: any) => [x.project, x.display]), [['shop', 'Cart'], ['shop', 'Till'], ['zoo', 'SHOP-KEEPER'], ['shared', 'ZOO-LION'], ['shared', 'abc'], ['shop', '1'], ['shared', 'MY-SHOP-X']])
  assert.ok(madeBots(30).every(b => (meta(madeLayout(3, 2, true), [b]) as any)[b.id]), 'and nothing is grouped by name without it')
})

test('text of the file is one short line without control characters; a colour only as #rrggbb; ids are plain words', () => {
  const l = L.read({ projects: [{ id: 'p', name: 'A\n\u202eB' + 'x'.repeat(500), color: 'red;background:url(//x)', groups: [{ id: 'g"><b>', name: '<b>' }, { name: 'ok' }, { id: 'ungrouped' }] }, { id: 'q', color: { line: '#ABCDEF', head: 'url(x)' } }], bots: { b: { label: 'L'.repeat(500), icon: '<svg>', order: '1' } } })
  assert.match(l.projects[0].title, /^A Bx+$/); assert.equal(l.projects[0].title.length, 60); assert.equal(l.projects[0].color, null)
  assert.deepEqual(l.projects[0].groups.map((g: any) => g.title), ['<b>', 'ok']); assert.ok(l.projects[0].groups.every((g: any) => /^[a-z0-9-]+$/.test(g.id))); assert.deepEqual(l.projects[1].color.dark, { line: '#abcdef', head: '#abcdef', tint: '#abcdef' })
  assert.deepEqual([l.bots[0].label.length, l.bots[0].icon, l.bots[0].order], [64, '', 99])
})

test('a view that went over a wire is the same again; a broken one becomes a whole one', () => {
  const v = L.view(L.read(madeLayout(10, 3, true)), { rev: 'r1', art: { shared: 1, 'icon-harbor': 1, owner: 1 }, seats: L.cleanSeats({ spheres: { '-1:docks': [1, 2, 3, 4] }, seats: { a: ['top', 1, 2, 3] } }) })
  assert.deepEqual(L.cleanView(JSON.parse(JSON.stringify(v))), JSON.parse(JSON.stringify(v)))
  for (const bad of [null, 7, {}, { projects: [null, { id: 7 }, { id: 'x', logo: 5, icon: '<b>' }], shared: 7, owner: 'x', seats: { spheres: { a: ['x'] }, seats: { b: [1] } } }]) { const c = L.cleanView(bad); assert.ok(Array.isArray(c.projects) && c.shared.title && Array.isArray(c.owner.names)); assert.ok(L.table(c).length >= 1) }
})

test('without projects a manager stands beside the owner and the rest in one bunch; the same bots give the same picture in any order of the file', () => {
  const raw = { bots: { [madeId(4)]: { role: 'manager' } } }, r = put(raw, madeBots(10))
  assert.deepEqual([...r.bots].filter(([, b]: any) => b.hub).map(([id]) => id), [madeId(4)])
  const f = madeLayout(30, 3, true), turned = { ...f, bots: Object.fromEntries(Object.entries(f.bots).reverse()) }
  assert.deepEqual([...put(turned, madeBots(30)).bots], [...put(f, madeBots(30)).bots])
})

test('arrange: a style nobody knows and any shown page give the usual places; without a third argument too', () => {
  const l = L.read({ projects: [{ id: 'a' }, { id: 'b' }], bots: { x: { project: 'a' }, y: { project: 'b', role: 'manager' } } }), m = L.classifyBots([{ id: 'x' }, { id: 'y' }], l), bots = ['x', 'y'].map(id => ({ id, meta: m[id] })), at = (o?: any) => { const r = L.arrange(L.view(l), bots, o); return [r.pages, [...r.bots]] }
  for (const o of [{}, { style: 'space', shown: 'b' }, { style: 'nobody-knows' }, { style: 'constructor' }, { shown: 'gone' }]) assert.deepEqual(at(o), at())
})

test('no id, or one that is no plain word: made from the name, the same in any order of the file; bots name the project by what is written', () => {
  const rows = [{ name: 'Web shop', groups: [{ name: 'Front end' }] }, { id: '웹 상점' }, { id: 'a.b', name: 'Dotted' }, { name: '게임', match: ['GAME-'] }]
  const ids = (p: any[]) => Object.fromEntries(L.read({ projects: p }).projects.map((x: any) => [x.title, x.id])), a = ids(rows)
  assert.deepEqual(Object.keys(a), ['Web shop', '웹 상점', 'Dotted', '게임']); assert.equal(new Set(Object.values(a)).size, 4); assert.ok(Object.values(a).every(id => /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id as string)))
  assert.deepEqual(ids([...rows].reverse()), a)
  const m: any = meta({ projects: rows, bots: { a: { project: 'Web shop', group: 'Front end' }, b: { project: '웹 상점' }, c: { project: 'a.b' }, d: { project: 'Dotted' } } }, ['a', 'b', 'c', 'd', 'GAME-1'].map(id => ({ id })))
  assert.deepEqual(Object.values(m).map((x: any) => x.project), [a['Web shop'], a['웹 상점'], a.Dotted, a.Dotted, a['게임']]); assert.notEqual(m.a.group, 'ungrouped')
  const l = L.read({ projects: rows }), v = L.view(l); assert.deepEqual(L.cleanView(JSON.parse(JSON.stringify(v))), v, 'and the same again on the page'); assert.deepEqual(l.skipped, [])
})

test('a project or group that cannot be used is told: no name, an id of our own, two of one id', () => {
  const l = L.read({ projects: [{}, { id: 'shared' }, { id: 'a', name: 'A', groups: [{ id: 'g' }, { id: 'g' }] }, { id: 'a', name: 'B' }] })
  assert.deepEqual(l.projects.map((p: any) => p.title), ['A'])
  assert.deepEqual(l.skipped, ['project 1 has no id and no name', 'project 2 may not have the id shared', 'two groups have the id g: only the first is used', 'two projects have the id a: only the first is used'])
})

test('usage.marks: a picture for each AI, written as a logo is; what cannot be used is told; the page gets the style of those that are there', () => {
  const l = L.read({ usage: { marks: { claude: 'c.svg', codex: { file: 'o.svg', style: 'tint' }, gemini: { file: 'g.svg', style: 'plain' } } } })
  assert.deepEqual([l.marks, l.skipped, l.odd], [{ claude: { file: 'c.svg', style: 'plain' }, codex: { file: 'o.svg', style: 'tint' }, gemini: { file: 'g.svg', style: 'plain' } }, [], []])
  const v = L.view(l, { art: { 'mark-codex': 1, 'mark-gemini': 1 } }); assert.deepEqual(v.marks, { codex: { style: 'tint' }, gemini: { style: 'plain' } }); assert.deepEqual(L.cleanView(JSON.parse(JSON.stringify(v))), v)
  assert.deepEqual(L.cleanView({ marks: { claude: { style: '"><b>' }, codex: 1, other: { style: 'tint' } } }).marks, { claude: { style: 'plain' } })
  for (const none of [L.EMPTY, L.read({ usage: { marks: {} } }), l]) assert.ok(!('marks' in L.view(none)), 'nothing without a picture')
  const told = (marks: any) => { const r = L.read({ usage: { marks } }); return [r.marks, r.skipped, r.usage.askGemini] }
  assert.deepEqual(told({ openai: 'o.svg', codex: {}, claude: null }), [{}, ['usage.marks knows claude, codex and gemini, not openai', 'usage.marks.codex names no picture', 'usage.marks.claude names no picture'], 'limits'])
  assert.deepEqual(told(['c.svg']), [{}, ['usage.marks is not understood'], 'limits']); assert.deepEqual(told(JSON.parse('{"__proto__":"c.svg"}'))[0], {})
})

test('an entry under a bot\'s id without a name: its label goes with the bot, whatever it is called now, and the id is no older name', () => {
  const m: any = meta({ projects: [{ id: 'p' }], bots: { 'id-1': { project: 'p', label: 'Cart' } } }, [{ id: 'id-1', name: 'SHOP-CART' }])['id-1']
  assert.deepEqual([m.display, m.project, m.aliases, m.seat], ['Cart', 'p', undefined, 'id-1'])
})

test('beginnings of names that overlap: the longest one tells the project, whatever the order', () => {
  const p = [{ id: 'web', match: ['WEB-'] }, { id: 'shop', match: ['WEB-SHOP-'] }]
  for (const projects of [p, [...p].reverse()]) assert.deepEqual(Object.values(meta({ projects }, [{ id: 'a', name: 'WEB-SHOP-1' }, { id: 'b', name: 'WEB-NEWS' }])).map((m: any) => [m.project, m.display]), [['shop', '1'], ['web', 'News']])
})

test('a long name without a short one is cut between words with a sign, the same on both sides of the wire', () => {
  const v = L.view(L.read({ projects: [{ id: 's', name: 'Customer support platform team' }, { id: 't', name: 'x'.repeat(40) }] }))
  assert.deepEqual(v.projects.map((p: any) => p.short), ['Customer support…', 'x'.repeat(23) + '…']); assert.deepEqual(L.cleanView(v).projects.map((p: any) => p.short), v.projects.map((p: any) => p.short))
})

test('seats that no map can have are dropped, the rest stays', () => {
  const s = L.cleanSeats({ spheres: { '-1:g': [0, 0, 0, 1e10], '-1:h': [0, 0, 0, 0], '-1:k': [1, 2, 3, 90] }, seats: { a: ['top', 1e9, 0, 0], b: ['top', 1, 2, 3] }, tall: { '-1:g': [0, 0, 0, 10], '-1:k': [0, 0, 1, 10] }, turn: { 1: Array(16).fill([0, 0, 0, 0]) } })
  assert.deepEqual([Object.keys(s.spheres), Object.keys(s.seats), Object.keys(s.tall), s.turn], [['-1:k'], ['b'], ['-1:k'], {}])
})

test('the manager of the shared ones stands above the owner and the one who runs things below', () => {
  const r = put({ projects: [{ id: 'p' }], bots: { m: { project: 'shared', role: 'manager' }, o: { project: 'shared', role: 'ops' }, x: { project: 'p' } } }, ['x', 'o', 'm'].map(id => ({ id, name: id })))
  assert.deepEqual(['m', 'o'].map(id => { const b = r.bots.get(id); return [b.side, b.top, b.low] }), [[0, true, false], [0, false, true]])
})

test('a value that names nothing is told once, with its place, and how many more; unknown fields and empty ones are not', async () => {
  const say = (o: any) => L.read({ v: 1, ...o }).skipped, H = { name: 'Harbor', groups: [{ id: 'docks', name: 'Docks' }] }
  for (const [o, want] of [
    [{ projects: [{ ...H, side: 'lft' }] }, 'projects.Harbor.side "lft" is not known'], [{ projects: [{ ...H, color: '#12' }] }, 'projects.Harbor.color "#12" is not known'],
    [{ projects: [{ ...H, color: { light: '#111111', dark: { line: 'red' } } }] }, 'projects.Harbor.color.dark.line "red" is not known'],
    [{ bots: { Otter: { role: 'manger' } } }, 'bots.Otter.role "manger" is not known'], [{ bots: { Otter: { icon: 'boat' } } }, 'bots.Otter.icon "boat" is not known'], [{ bots: { Otter: { icon: 5 } } }, 'bots.Otter.icon "5" is not known'],
    [{ projects: [H], bots: { Otter: { project: 'Harbour' } } }, 'bots.Otter.project "Harbour" names no project'], [{ projects: [H], bots: { Otter: { project: 'Harbor', group: 'Dock' } } }, 'bots.Otter.group "Dock" names no group of its project'],
    [{ projects: [H], bots: { Otter: { group: 'Docks' } } }, 'bots.Otter.group "Docks" needs a project that has it'],
    [{ projects: [{ ...H, logo: { file: 'a.svg', style: 'tinted' } }] }, 'projects.Harbor.logo.style "tinted" is not known'], [{ usage: { marks: { claude: { file: 'c.svg', style: 'tnt' } } } }, 'usage.marks.claude.style "tnt" is not known'],
    [{ projects: [{ ...H, side: 'lft' }], bots: { Otter: { role: 'x' }, Finch: { icon: 'y' } } }, 'projects.Harbor.side "lft" is not known (and 2 more like it)']
  ] as any) assert.deepEqual(say(o), [want])
  const five = ['A', 'B', 'C', 'D', 'E'].map(name => ({ name }))
  for (const o of [{ projects: [{ ...H, side: 'top', color: { light: '#111111', dark: { line: '#222222' } }, colour: 'x', later: { side: 'x' } }], bots: { Otter: { project: 'Harbor', group: 'docks', role: 'ops', icon: 'code', mood: 'fine' }, Finch: { project: 'Harbor', group: 'ungrouped' }, Lark: { project: '', role: null, icon: '' }, Wren: { project: 'shared' } }, later: 1 },
    { projects: five, bots: { Otter: { project: 'E' } } }, JSON.parse(readFileSync(new URL('../example/layout.json', import.meta.url), 'utf8'))]) assert.deepEqual(say(o), [])
  // The symbols are drawn by panel.js; the names are here, where the file is read.
  const drawn = /const ICONS=\{\n([^]*?)\n\};/.exec(readFileSync(new URL('./panel.js', import.meta.url), 'utf8'))![1]; assert.deepEqual([...drawn.matchAll(/^ (\w+):'/gm)].map(m => m[1]), L.GLYPHS)
})

test('usage.notes: up to five lines of one\'s own for remaining-usage.json; a name the file uses itself and what cannot be used are told', async () => {
  const say = (notes: any) => { const r = L.read({ usage: { notes, askGemini: 'limits' } }); return [r.usage.notes, r.skipped, r.odd, r.usage.askGemini] }, H = { ends: '2027-03-01', note: 'ends then' }
  assert.deepEqual(say({ harbor_trial: H, dock: { note: 'by the gate' }, pier: { ends: '2027-04-01' } }), [{ harbor_trial: H, dock: { ends: '', note: 'by the gate' }, pier: { ends: '2027-04-01', note: '' } }, [], [], 'limits'])
  for (const [notes, want] of [[[H], 'usage.notes is not understood'], [{ codex: H }, 'usage.notes.codex is a name Bot Control uses itself'], [{ 'Harbor trial': H }, 'usage.notes.Harbor trial may have only a-z, 0-9 and _ in its name, 40 at most'],
    [{ ['a'.repeat(41)]: H }, 'usage.notes.' + 'a'.repeat(39) + '… may have only a-z, 0-9 and _ in its name, 40 at most'], [{ dock: {} }, 'usage.notes.dock says nothing'], [{ dock: { ends: 'soon' } }, 'usage.notes.dock needs a day such as 2026-12-31 as ends'], [{ dock: { ends: '2026-02-31' } }, 'usage.notes.dock needs a day such as 2026-12-31 as ends'], [{ dock: { note: 'x'.repeat(81) } }, 'usage.notes.dock needs a note of 80 letters at most']] as any) assert.deepEqual(say(notes), [{}, [want], [], 'limits'])
  assert.deepEqual(say(JSON.parse('{"__proto__":{"note":"x"}}'))[0], {})
  const six = say(Object.fromEntries('abcdef'.split('').map(k => [k, H]))); assert.deepEqual([Object.keys(six[0]).join(''), six[1]], ['abcde', ['usage.notes.f is one too many: 5 at most']])
  // The names that are taken are those the file has without notes.
  const { buildRemainingUsage } = await import('./usage.mjs'); for (const k of Object.keys(buildRemainingUsage({ at: 1 }).sources)) assert.deepEqual(say({ [k]: H })[0], {}, k)
})
