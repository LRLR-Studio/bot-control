// Pure projections of the same facts used by the map's hover card.
const listRows = (() => {
  const words=globalThis.BotState.STRINGS.list
  function row(f, meta, question) {
    const { id, bot, tasks, chats, now } = f
    const workers = [...[...f.activeChats,...f.idleChats || []].flatMap(c => c.workers), ...f.unlinked]
    const running = workers.filter(w => ['running', 'held', 'quiet'].includes(w.state))
    const decisions = tasks.filter(t => t.needsYou)
    const failed = workers.find(w => w.state === 'failed')
    const blocked = tasks.find(t => t.state === 'blocked')
    const late = f.waits.find(t => t.since && now - t.since >= 86400000 && t.state !== 'scheduled')
    const stalled = running.find(w => w.state !== 'running')
    const reason = failed?.stateLabel || (blocked && words.blocked) || stalled?.stateLabel || (late && words.waiting) || (f.replies?.some(r=>r.since && now-r.since>=86400000) && words.silent) || ''
    const name = meta?.display || meta?.name || id
    const chat = chats.find(c => c.working)
    const task = tasks.find(t => t.state === 'running' || t.status === 'in_progress')
    const work = failed || blocked || stalled || late || running[0] || task
    const answer = decisions.length > 0, working = !!bot.active, stuck = !!reason
    const title = answer ? question(decisions[0]) : [reason, work?.title || (chat && (chat.home ? words.home : chat.title))].filter(Boolean).join(' · ')
    const latest = Math.max(0, ...chats.map(c => c.at || 0), ...workers.map(w => w.at || 0), ...tasks.map(t => t.lastAt || 0))
    const at = answer ? decisions[0].since || decisions[0].lastAt : working ? running[0]?.at || chat?.at : latest
    const search = [name, meta?.name, ...meta?.aliases || [], ...chats.map(c => c.title), ...running.map(w => w.title)].join('\n').toLowerCase()
    return { id, name, search, decisions, answer, working, stuck, reason, failed, title, at, facts: f,
      extra: Math.max(0, running.length - (work === running[0] && !answer ? 1 : 0)), rank: answer ? 0 : stuck ? 1 : working ? 2 : 3 }
  }
  const counts = rows => Object.fromEntries(['answer', 'working', 'stuck'].map(k => [k, rows.filter(r => r[k]).length]))
  function group(rows, table, meta, query, filter, sort='layout') {
    const found = rows.filter(r => r.search.includes(query.trim().toLowerCase()))
    const shown = found.filter(r => !filter || r[filter])
    const projects = []
    for (const p of table) {
      const here = shown.filter(r => {
        const project = meta[r.id]?.project
        return (table.some(x => x.id === project) ? project : 'shared') === p.id
      })
      if (!here.length) continue
      const groups = []
      for (const g of p.groups) {
        const members = here.filter(r => {
          const group = meta[r.id]?.group
          return (p.groups.some(x => x.id === group) ? group : 'ungrouped') === g.id
        })
        members.sort((a, b) => sort==='name'?a.name.localeCompare(b.name):sort==='recent'?(b.at||0)-(a.at||0):(meta[a.id]?.order ?? 99) - (meta[b.id]?.order ?? 99))
        if (members.length) groups.push({ key: JSON.stringify([p.id, g.id]), title: g.id === 'ungrouped' ? words.ungrouped : g.title, rows: members, counts: counts(members) })
      }
      projects.push({ id: p.id, title: p.title, groups, counts: counts(here) })
    }
    return { projects, counts: counts(found), shown: projects.flatMap(p => p.groups.flatMap(g => g.rows)) }
  }
  function urgent(rows, held) {
    const fresh = rows.filter(r => r.rank < 3).sort((a, b) => a.rank - b.rank || a.at - b.at)
    if (!held) return fresh
    const left = new Map(fresh.map(r => [r.id, r]))
    const old = held.map(r => {
      const current = left.get(r.id)
      left.delete(r.id)
      return current || { ...r, finished: true, decisions: [] }
    })
    return old.concat([...left.values()])
  }
  return { row, group, urgent }
})()
