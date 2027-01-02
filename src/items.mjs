// An item as the panel gets it: [bot, number, status, title, question, chat token, extra]. One set of functions for both ways an item
// comes in: from the command (`orca bot item list`) and from Orca's file (live.mjs mapItem, by way of fromFile).
// Reads from: words.mjs, mail.mjs, state.js (parseOptions). Provides to worker.mjs.
import { DAY, SHORT, text, timestamp } from './words.mjs'
import { requestFor } from './mail.mjs'
import './state.js'
const { parseOptions, normalizeEventId } = globalThis.BotState

// A decision as Orca keeps it (0.6.0): the item list gives `question.decisions`
// [{question, replies: [{label, recommended}], multi?}], an item's question event `question.ask`
// {context, questions: [{prompt, options, recommended, multi?}]}. Only when neither is there are the options
// parsed from the text. context is the text around the question, without the question and options.
export function askOf(q, status) {
  if (status !== 'needs_you' || !q || typeof q !== 'object') return {options: [], context: ''}
  const eventId = normalizeEventId(q.eventId)
  const partiallyAnswered = typeof q.partiallyAnswered === 'boolean' ? q.partiallyAnswered : undefined
  const outside = {outside:true, options:[], context:'', ...(eventId ? {eventId} : {})}
  if (q.outside || (q.ask?.context?.length || 0) > 4000 || (q.decisions?.length || q.ask?.questions?.length || 0) > 8) return outside
  const t = String(q.text || '')
  const label = o => o?.label ?? o
  let options
  if (Array.isArray(q.decisions) && q.decisions.length) options = q.decisions.slice(0, 8).map(d => {
    const rs = (Array.isArray(d?.replies) ? d.replies : []).slice(0, 8), r = rs.findIndex(x => x?.recommended === true)
    return {prompt: d?.question || '', options: rs.map(label), recommended: r >= 0 ? r : null, ...(d?.multi === true ? {multi: true} : {})}
  })
  else if (Array.isArray(q.ask?.questions) && q.ask.questions.length) options = q.ask.questions.slice(0, 8).map(x => ({prompt: x?.prompt || '',
    options: (Array.isArray(x?.options) ? x.options : []).slice(0, 8).map(label), recommended: Number.isInteger(x?.recommended) ? x.recommended : null, ...(x?.multi === true ? {multi: true} : {})}))
  else {
    // Read one past the display limit so omitted options cannot pass for a complete set.
    options = parseOptions(t, 9)
    if (options.length > 8 || options.some(q => q.options.length > 8)) return outside
  }
  if (q.decisions?.some?.(d => d?.replies?.length > 8) || q.ask?.questions?.some?.(x => x?.options?.length > 8) ||
      globalThis.BotState.unclearDecision(t, options, q.ask?.context)) return outside
  options = options.filter(o => o.prompt || o.options.length)
  const context = typeof q.ask?.context === 'string' ? text(q.ask.context) : contextOf(t, options)
  return {options, context: context.trim().slice(0, 4000), ...(eventId ? {eventId} : {}), ...(typeof partiallyAnswered === 'boolean' ? {partiallyAnswered} : {})}
}
// The text before the first question line, else the text without its question and option lines.
export function contextOf(t, options) {
  const first = options.find(o => o.prompt)?.prompt
  const at = first ? t.indexOf(first) : -1
  if (at > 0) return t.slice(0, at).trim()
  if (at === 0) return ''
  return t.split('\n').filter(l => !/^\s*(?:[-•]|\d+[.)])\s+/.test(l) && !/\?\s*$/.test(l)).join('\n').trim()
}
// A PR the item links (kind pr, ref owner/repo#n) as its GitHub address. Nothing else is turned into a URL.
export function prLinks(links) {
  return (Array.isArray(links) ? links : []).filter(l => l?.kind === 'pr' && typeof l.ref === 'string')
    .map(l => /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})#(\d{1,7})$/.exec(l.ref)).filter(Boolean)
    .map(m => ({ref: m[2] + '#' + m[3], url: `https://github.com/${m[1]}/${m[2]}/pull/${m[3]}`})).slice(-3)
}
// A row of Orca's file (live.mjs mapItem) in the words of the command. What only the command tells stays as it was: that a row has no
// `links` says it does not know them.
export const fromFile = i => ({
  uid: i.uid, number: Number(i.number), title: i.title, status: i.status,
  question: { text: i.question, outside:i.outside, ...(normalizeEventId(i.eventId) ? { eventId: normalizeEventId(i.eventId) } : {}), ...(typeof i.partiallyAnswered === 'boolean' ? { partiallyAnswered: i.partiallyAnswered } : {}), ...(i.askedAt ? { at: i.askedAt } : {}), ...(Array.isArray(i.options) && i.options.length ? { ask: { questions: i.options, context:i.context } } : {}) },
  ...(i.chatId ? { chat: { id: i.chatId } } : {}), wait: { text: i.wait, at: i.waitAt }, snoozedUntil: i.snoozedUntil, updatedAt: i.updatedAt, createdAt: i.createdAt, closedAt: i.closedAt
})
// A row of the saved map in the words of the command, for a bot whose list has not come since the worker started. unsure: it may be over by now.
export const fromSaved = ([, number, status, title, question, , x]) => ({
  unsure: true, uid: x?.uid, number: Number(number), title, status,
  question: { text: question, outside:x?.outside, ...(normalizeEventId(x?.eventId) ? { eventId: normalizeEventId(x.eventId) } : {}), ...(x?.partiallyAnswered ? { partiallyAnswered: true } : {}), ...(x?.askedAt ? { at: x.askedAt } : {}), ...(x?.options?.length ? { ask: { questions: x.options, context: x.context || '' } } : {}) },
  wait: { text: x?.note, at: x?.waitAt }, snoozedUntil: x?.snoozedUntil, updatedAt: x?.updatedAt, createdAt: x?.createdAt, closedAt: x?.closedAt,
  links: [...(x?.links || []).map(l => ({ kind: 'dispatch', ref: l.id, startedAt: l.startedAt, settledAt: l.settledAt, state: l.state, report: { subject: l.report } })),
    ...(x?.prs || []).map(p => ({ kind: 'pr', ref: String(p.url).replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/, '$1#$2') })),
    ...(x?.wakesAt ? [{ kind: 'automation', active: true, wakesAt: x.wakesAt }] : [])]
})
// The one place that makes an item's extra part: when and why it waits, snooze and scheduled wake, its request, its chat, the question's
// options, its links. prev: the extra part shown until now, for what i does not say.
export function itemExtra(i, status, chat, index, bot, prev = null) {
  const note = status==='waiting' ? text(i.wait?.text || i.wait?.note) : ''
  const known = Array.isArray(i.links) || !prev, links = known ? i.links || [] : []
  const wakes = links.filter(l=>l.kind==='automation'&&l.active).map(l=>timestamp(l.wakesAt)).filter(Boolean)
  const {options: asked, context, outside, eventId, partiallyAnswered} = askOf(i.question, status)
  const askedAt = status==='needs_you' ? timestamp(i.question?.at)||0 : 0
  const sameEvent = status==='needs_you' && !!eventId && eventId === normalizeEventId(prev?.eventId)
  const partial = status==='needs_you' && (partiallyAnswered === true || (partiallyAnswered === undefined && sameEvent && prev?.partiallyAnswered === true))
  return {
    uid: typeof i.uid==='string'?i.uid:null,
    waitAt: status==='waiting' ? timestamp(i.wait?.at)||prev?.waitAt||null : null,
    note,
    snoozedUntil: timestamp(i.snoozedUntil)||null,
    wakesAt: !known ? prev.wakesAt||null : wakes.length ? Math.max(...wakes) : null,
    request: status==='waiting' && index ? requestFor(bot, note, index) : null,
    chat: chat ? {name:text(chat.title||''),home:!!chat.home,closed:!!chat.closed} : prev?.chat||null,
    ...(outside ? {outside:true} : {}), ...(eventId ? {eventId} : {}), ...(partial ? {partiallyAnswered:true} : {}), ...(askedAt ? {askedAt} : {}), options: asked,
    context,
    prs: known ? prLinks(links) : prev.prs||[],
    updatedAt: timestamp(i.updatedAt)||null,
    createdAt: timestamp(i.createdAt)||prev?.createdAt||null,
    closedAt: timestamp(i.closedAt)||null,
    // The workers this task started: dispatch id, start, end, Orca's link state, report subject.
    links: !known ? prev.links||[] : links.filter(l=>l.kind==='dispatch'&&typeof l.ref==='string').slice(-12).map(l=>({id:l.ref,startedAt:timestamp(l.startedAt)||null,
      settledAt:timestamp(l.settledAt)||null,state:text(l.state).slice(0,20),report:text(l.report?.subject).slice(0,SHORT)})),
    ...(i.unsure ? {unsure:true} : {}), // from the saved map, not read since
    events: prev?.events||[] // from the mail: withRequests (mail.mjs)
  }
}
export const itemRow = (bot, i, status, token, extra) => [bot, i.number, status, text(i.title), extra.outside ? '' : text(i.question?.text), token || null, extra]
// Which item statuses the panel lists: open ones, and done or canceled ones closed in the last
// 24 h (a close time Orca does not give leaves the item out).
const CLOSED = ['done','canceled']
// Orca's word for a status, as every row here has it.
export const statusName = raw => { const s = String(raw || '').replaceAll('-', '_'); return s === 'cancelled' ? 'canceled' : s }
export const OPEN = ['waiting','needs_you','in_progress','planned']
// A status this version does not know counts as open, as long as Orca gives no close time: rather one too many than one nobody sees.
export const shown = (status, closedAt, now) => OPEN.includes(status) || !!status && (!CLOSED.includes(status) && !closedAt || closedAt >= now - DAY)
export const unknownStatus = status => !!status && !OPEN.includes(status) && !CLOSED.includes(status)

export function waitAlert(item,now) {
  const start=timestamp(item.wait?.at || item.updatedAt)
  return item.status==='waiting' && start>0 && now-start>=DAY &&
    !(item.snoozedUntil>now) && !(item.links||[]).some(l=>l.kind==='automation' && l.active && l.wakesAt>now)
}
