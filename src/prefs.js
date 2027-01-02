// The choices a person makes in the settings menu: which there are, their values, what holds without one, and what a stored
// value means. Classic script, no DOM: the panel loads it with <script>, the worker imports it. Who stores and tells: prefs.mjs.
// Provides: window.BotPrefs { KEY, LIST, DEFAULTS, LOOK, READS, check, valid, reads, withoutPrompts, hasPrompts }.
// group: 'look' and 'map' change only what is shown; 'read' says what the worker may open. An odd look choice is its default.
// A reading choice that is not understood is null, and null reads nothing (reads()).
;(root => {
'use strict'
const KEY = 'prefs:v1'
const choice = (key,path,values,label,description,show='file',kind='enum') => ({
  key,path,group:path.split('.')[0],values,label,description,show,kind
})
const localChoice = (...args) => ({...choice(...args),local:true})
const LIST = [
  localChoice('statusBar','outside.enabled',['on','off'],'Status bar','Show local activity in the right status bar.','menu'),
  localChoice('statusFields','outside.fields',[Object.freeze(['decisions','working'])],'Status fields','Choose decisions, working, stuck or limit.','file','array'),
  localChoice('statusZero','outside.hideZero',['off','on'],'Hide zero','Hide the status item when all chosen counts are zero.'),
  localChoice('statusProject','outside.project',[''],'Project','Restrict counts to a project id. Empty means all projects.','file','name'),
  localChoice('notifications','notifications.enabled',['off','on'],'Desktop notifications','Alert on newly observed events. Off until enabled.','menu'),
  localChoice('notifyEvents','notifications.events',[Object.freeze(['decision','failure'])],'Notification events','Choose decision, failure, stopped, finished or limit.','file','array'),
  localChoice('notifyBelow','notifications.below',[10,5,15,20,25,30,50],'Low limit alert','Notify at or below this percentage of remaining usage.'),
  localChoice('notifyQuiet','notifications.quiet',[''],'Quiet hours','Local time HH:MM-HH:MM. Empty disables quiet hours.','file','hours'),
  localChoice('mutedBots','notifications.mutedBots',[Object.freeze([])],'Muted bots','Local bot IDs to exclude from alerts.','file','array'),
  localChoice('mutedProjects','notifications.mutedProjects',[Object.freeze([])],'Muted projects','Project IDs to exclude from alerts.','file','array'),
  localChoice('notifyTitles','notifications.titles',['off','on'],'Show titles','Include sanitised task titles in system alerts.'),

  {...choice('displayName','owner.name',[''],'Your name','Override the display name from Orca. Up to 40 characters.','menu','name'),local:true},
  choice('language', 'look.language', ['auto', 'en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ru', 'tr'], 'Language', 'Follow Orca in the panel and the browser language on the web, or choose a language. Unsupported languages use English.', 'menu'),
  choice('theme', 'look.theme', ['orca', 'light', 'dark'], 'Theme', 'Follow Orca or select a theme.', 'menu', 'enum'),
  choice('motion', 'look.motion', ['on', 'calm', 'off'], 'Motion', 'Reduce or stop animation.', 'menu', 'enum'),
  choice('clock', 'look.clock', ['24h', '12h'], 'Clock', 'Choose the clock format.', 'menu', 'enum'),
  choice('open', 'look.open', ['last', 'bots', 'work'], 'Open on', 'Restore the last tab or start on Bots or Work.', 'menu', 'enum'),
  choice('listLook', 'list.look', ['compact', 'first', 'detailed'], 'List look', 'Use one line, put current work first or add details.', 'menu', 'enum'),
  choice('botView', 'look.botView', ['map', 'list'], 'Bots view', 'The default above 639 pixels.', 'Bots', 'enum'),
  choice('listFolded', 'list.folded', [Object.freeze([])], 'Folded groups', 'Group keys saved when folding a list.', 'Bots', 'array'),
  choice('botDetails', 'look.botDetails', ['chats', 'tasks'], 'Bot details', 'Group workers by chat or start with Now.', 'menu', 'enum'),
  choice('completedPreview', 'look.completedPreview', ['10', '5', '20'], 'Completed workers', 'Preview the latest completed workers per bot in the last 24 hours. Show more reveals the rest.', 'menu', 'enum'),
  choice('usageView', 'usage.view', ['table', 'timeline'], 'Usage view', 'Compare providers or show reset times.', 'menu', 'enum'),
  choice('usageDisplay', 'usage.display', ['left', 'used'], 'Usage percentages', 'Show rate limits as percentage left or percentage used.', 'menu', 'enum'),
  choice('paceGuide', 'usage.paceGuide', ['off', 'on'], 'Even pace guide', 'In agent details, show how much is left versus an even pace and the average rate allowed until reset.', 'menu', 'enum'),
  choice('timeline', 'look.timeline', ['off', 'on'], 'Work timeline', 'Add a List and Timeline switch to Work: when each bot’s workers ran and what waited for you in the last 24 hours.', 'menu', 'enum'),
  choice('putOff', 'look.putOff', ['off', 'on'], 'Put off decisions', 'Leave a waiting decision out for an hour or until tomorrow, also from the status bar and alerts. In this Orca only. Nothing is sent.', 'menu', 'enum'),
  choice('answerTimes', 'look.answerTimes', ['off', 'on'], 'Waiting times', 'Show how long each decision has waited, and how long your answer took.', 'menu', 'enum'),
  choice('otherReply', 'look.otherReply', ['on', 'off'], 'Other answer box', 'Show an inline Other field on question cards to draft, review, copy, and finish in the original Orca item.', 'menu', 'enum'),
  choice('layout', 'map.layout', ['scatter', 'orbit'], 'Map layout', 'Arrange ungrouped bots.', 'menu', 'enum'),
  choice('groupCircles', 'map.groupCircles', ['on', 'off'], 'Group circles', 'Outline groups.', 'menu', 'enum'),
  choice('projectAreas', 'map.projectAreas', ['off', 'on'], 'Project areas', 'Colour project areas on All.', 'menu', 'enum'),
  choice('allTab', 'map.allTab', ['on', 'first', 'off'], 'All projects tab', 'Show All or open it first.', 'menu', 'enum'),
  choice('traces', 'map.traces', ['10h', '3h', 'day'], 'Lines stay', 'Fade single messages after about this long.', 'menu', 'enum'),
  choice('places', 'map.places', ['file', 'auto'], 'Places', 'Use the seats file or automatic placement.', 'menu', 'enum'),
  choice('usage', 'read.usage', ['full', 'limits', 'off'], 'Usage', 'Full also reads session token records. Off stops the remaining file.', 'menu', 'enum'),
  choice('prompts', 'read.prompts', ['on', 'off'], 'Your prompts', 'Show prompt lines and allow Detailed previews.', 'menu', 'enum'),
  choice('fontSize', 'look.fontSize', ['normal', 'large', 'small'], 'Text size', 'Scale text outside the fixed map cards.', 'menu', 'enum'),
  choice('density', 'look.density', ['normal', 'compact', 'roomy'], 'Row spacing', 'Change list and detail spacing.', 'menu', 'enum'),
  choice('tabOrder', 'look.tabOrder', ['default', 'workFirst', 'usageFirst'], 'Tab order', 'Place Work first in the tabs, or place Usage above Bots and Work.', 'file', 'enum'),
  choice('hideWork', 'look.hideWork', ['off', 'on'], 'Hide Work', 'Hide the Work tab.', 'file', 'enum'),
  choice('hideUsage', 'look.hideUsage', ['off', 'on'], 'Hide Usage', 'Hide the Usage footer on Bots and Work without changing background export. Use read.usage to stop reading.', 'file', 'enum'),
  choice('hiddenBots', 'look.hiddenBots', [Object.freeze([])], 'Hidden bots', 'Bot IDs to omit from Bots. Work and decisions remain available.', 'file', 'array'),
  choice('accent', 'look.accent', [''], 'Accent', 'Highlight controls with a six-digit hex colour.', 'file', 'color'),
  choice('needsColor', 'look.needsColor', [''], 'Decisions', 'Colour for waiting decisions.', 'file', 'color'),
  choice('workingColor', 'look.workingColor', [''], 'Working', 'Colour for running work.', 'file', 'color'),
  choice('quietColor', 'look.quietColor', [''], 'Stuck', 'Colour for waits.', 'file', 'color'),
  choice('failedColor', 'look.failedColor', [''], 'Failure', 'Colour for failures.', 'file', 'color'),
  choice('pictures', 'map.pictures', ['on', 'off'], 'Bot pictures', 'Show pictures on map cards.', 'file', 'enum'),
  choice('cardTask', 'map.task', ['on', 'off'], 'Task text', 'Show current tasks on the map.', 'file', 'enum'),
  choice('cardTime', 'map.time', ['on', 'off'], 'Map times', 'Show elapsed time on cards.', 'file', 'enum'),
  choice('cardWorkers', 'map.workers', ['on', 'off'], 'Worker counts', 'Show worker counts on cards.', 'file', 'enum'),
  choice('cardSize', 'map.cardSize', ['normal', 'small'], 'Card size', 'Scale the contents of bot cards.', 'file', 'enum'),
  choice('tilt', 'map.tilt', ['default', 'flat', 'tilted'], 'Camera tilt', 'Initial map angle.', 'file', 'enum'),
  choice('zoom', 'map.zoom', ['normal', 'near', 'far'], 'Camera zoom', 'Initial map zoom.', 'file', 'enum'),
  choice('lineWidth', 'map.lineWidth', ['normal', 'thin', 'bold'], 'Line width', 'Change message line weight.', 'file', 'enum'),
  choice('lineMotion', 'map.lineMotion', ['on', 'calm', 'off'], 'Moving messages', 'On flies along the line. Calm highlights only the destination. Off suppresses both effects.', 'file', 'enum'),
  choice('workerCards', 'map.workerCards', ['default', 'on', 'off'], 'Worker cards', 'Follow the last choice or force worker cards on or off.', 'file', 'enum'),
  choice('quietMinutes', 'map.quietMinutes', [30, 10, 15, 45, 60, 90, 120], 'Quiet time', 'Minutes without worker activity before a quiet warning. This does not stop a worker or change command waits.', 'file', 'enum'),
  choice('listSort', 'list.sort', ['layout', 'name', 'recent'], 'List order', 'Sort within groups.', 'menu', 'enum'),
  choice('hideIdle', 'list.hideIdle', ['off', 'on'], 'Hide idle bots', 'Exclude idle bots until searching.', 'menu', 'enum'),
  choice('listColumns', 'list.hideColumns', [Object.freeze([])], 'Hidden columns', 'Hide task, counts or time in list rows.', 'file', 'array'),
  choice('listFilters', 'list.filters', ['on', 'off'], 'Quick filters', 'Show activity filters above the list.', 'file', 'enum'),
  choice('agentOrder', 'usage.order', [Object.freeze([])], 'Agent order', 'Provider IDs to place first.', 'file', 'array'),
  choice('hiddenAgents', 'usage.hidden', [Object.freeze([])], 'Hidden agents', 'Omit these provider IDs from the limits comparison.', 'file', 'array'),
  choice('usageRange', 'usage.range', ['last', '24h', '7d'], 'Usage range', 'Start with this period or restore the last.', 'file', 'enum'),
  choice('warningPercent', 'usage.warningPercent', [0, 5, 10, 15, 20, 25, 30, 50], 'Low limit', 'Highlight limits at this percentage left. Zero disables this warning.', 'file', 'enum'),
]
const DEFAULTS = Object.freeze(Object.fromEntries(LIST.map(p => [p.key, p.values[0]])))
const READS = LIST.filter(p => p.group === 'read').map(p => p.key), LOOK = LIST.filter(p => p.group !== 'read' && !p.local).map(p => p.key)
function valid(key, value) {
  const p = LIST.find(p => p.key === key)
  if (p?.kind === 'hours') return typeof value === 'string' && (!value || /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
  if (p?.kind === 'name') return typeof value === 'string' && Array.from(value).length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(value)
  if (p?.kind === 'array') return Array.isArray(value) && value.length <= 200 && value.every(k => typeof k === 'string' && k.length <= 512 &&
    (key !== 'statusFields' || ['decisions','working','stuck','limit'].includes(k)) &&
    (key !== 'notifyEvents' || ['decision','failure','stopped','finished','limit'].includes(k)) &&
    (key !== 'listColumns' || ['task','counts','time'].includes(k)))
  if (p?.kind === 'color') return typeof value === 'string' && (!value || /^#[0-9a-f]{6}$/i.test(value))
  return !!p?.values.includes(value)
}
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
// What was stored -> { every key: a value }. Nothing stored: the defaults. Anything else without a reading choice in it, or
// with one this version does not know: that choice is null.
function check(raw) {
  if (raw === null || raw === undefined) return { ...DEFAULTS }
  const o = isObj(raw) ? raw : {}
  return Object.fromEntries(LIST.map(({ key, group }) => [key, Object.hasOwn(o, key) && valid(key, o[key]) ? o[key] : group === 'read' ? null : key === 'language' && Object.hasOwn(o,key) ? 'en' : DEFAULTS[key]]))
}
// What may be read now. p: a check() result, or null while it is not known.
const reads = p => ({ usage: p?.usage === 'full' || p?.usage === 'limits' ? p.usage : 'off', prompts: p?.prompts === 'on' })
// ---- Prompts out of a snapshot, a saved map or a live post ----
// A prompt line is made by the worker only: its id begins with "p:" (a message's is Orca's own, msg_...).
const isPrompt = f => typeof f?.id === 'string' && f.id.startsWith('p:')
const hasPrompts = s => isObj(s) && Array.isArray(s.flows) && s.flows.some(isPrompt)
const withoutPrompts = s => {
  if (!isObj(s)) return s
  const { lastSaid, ...rest } = s
  return { ...rest, ...(Array.isArray(s.flows) ? { flows: s.flows.filter(f => !isPrompt(f)) } : {}), ...('promptsAvailable' in s ? { promptsAvailable: false, promptsOff: true } : {}) }
}
root.BotPrefs = { KEY, LIST, DEFAULTS, LOOK, READS, check, valid, reads, hasPrompts, withoutPrompts }
})(globalThis)
