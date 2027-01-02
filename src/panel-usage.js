// Usage view (1.2.0): all connected Orca agents in a switchable Table (U1) or Timeline (U2) view,
// monochrome agent logos in colored circles, pace estimates, agent -> model token chart, and
// interactive By bot filtering with on-demand bot breakdown (Chats, Workers, Not matched, By model).
// Classic script loaded after panel.js and usage-logos.js — no build step, no extra window globals.
// Reads from panel-projects.js: layoutNow, picture; from panel-settings.js: prefsNow, prefsView, choosePref, openSettings;
// from panel.js: $, data, ui, usageAgents, botMeta, nameOf, avatar, safe, dateLabel, span, ago, paneHidden, saveUi, orca,
// ownerName, ownerText, timeZone, tzLabel, tzParts, formatTz, formatMd, formatMdShort, formatHm, formatMdHm, openChat, openWorker.
// Provides to panel.js: loadUsage, drawUsage, usageData, usageTimer, usageNames, namesSig; to panel-projects.js: usageMarks;
// to panel-settings.js: usageChanged.

const U_STR = I18.bind({
    "title": "usage.title",
    "refresh": "usage.refresh",
    "refreshing": "usage.refreshing",
    "refreshAt": "usage.refreshAt",
    "refreshFailed": "usage.refreshFailed",
    "reading": "usage.reading",
    "readingTip": "usage.readingTip",
    "readAgo": "usage.readAgo",
    "readJustNow": "usage.readJustNow",
    "viewLabel": "usage.viewLabel",
    "viewTable": "usage.viewTable",
    "viewTimeline": "usage.viewTimeline",
    "modeLabel": "usage.modeLabel",
    "modeLeft": "usage.modeLeft",
    "modeUsed": "usage.modeUsed",
    "rangeLabel": "usage.rangeLabel",
    "range24h": "usage.range24h",
    "range7d": "usage.range7d",
    "runsOutFirst": "usage.runsOutFirst",
    "mostRoomNow": "usage.mostRoomNow",
    "limitReached": "usage.limitReached",
    "limitReachedSub": "usage.limitReachedSub",
    "limitReachedSubUsed": "usage.limitReachedSubUsed",
    "limitReachedNoReset": "usage.limitReachedNoReset",
    "limitReachedNoResetUsed": "usage.limitReachedNoResetUsed",
    "paceUnknownTitle": "usage.paceUnknownTitle",
    "paceUnknownNoneSub": "usage.paceUnknownNoneSub",
    "paceUnknownMixedSub": "usage.paceUnknownMixedSub",
    "paceUnknownStaleSub": "usage.paceUnknownStaleSub",
    "mostRoomStaleSub": "usage.mostRoomStaleSub",
    "staleReading": "usage.staleReading",
    "nothingRunsOut": "usage.nothingRunsOut",
    "nothingRunsOutSub": "usage.nothingRunsOutSub",
    "runsOutSub": "usage.runsOutSub",
    "runsOutSubUsed": "usage.runsOutSubUsed",
    "runsOutRecentSub": "usage.runsOutRecentSub",
    "runsOutRecentSubUsed": "usage.runsOutRecentSubUsed",
    "risingFast": "usage.risingFast",
    "risingFastSub": "usage.risingFastSub",
    "risingFastSubUsed": "usage.risingFastSubUsed",
    "risingFastDetail": "usage.risingFastDetail",
    "mostRoomSub": "usage.mostRoomSub",
    "mostRoomSubUsed": "usage.mostRoomSubUsed",
    "mostRoomNoReset": "usage.mostRoomNoReset",
    "mostRoomNoResetUsed": "usage.mostRoomNoResetUsed",
    "colAgent": "usage.colAgent",
    "colLimits": "usage.colLimits",
    "colTightest": "usage.colTightest",
    "colPace": "usage.colPace",
    "colOther": "usage.colOther",
    "colRunning": "usage.colRunning",
    "col24h": "usage.range24h",
    "col7d": "usage.col7d",
    "pctLeft": "usage.pctLeft",
    "pctUsed": "usage.pctUsed",
    "outInAbout": "usage.outInAbout",
    "beforeResetEst": "usage.beforeResetEst",
    "beforeResetRecentEst": "usage.beforeResetRecentEst",
    "lastsUntilReset": "usage.lastsUntilReset",
    "resetsIn": "usage.resetsIn",
    "resetsInShort": "usage.resetsInShort",
    "resetsAt": "usage.resetsAt",
    "notStarted": "usage.notStarted",
    "loadingLimits": "usage.loadingLimits",
    "creditUsedEst": "usage.creditUsedEst",
    "creditLeftEst": "usage.creditLeftEst",
    "moneyLeft": "usage.moneyLeft",
    "moneyUsed": "usage.moneyUsed",
    "moneyOfLeft": "usage.moneyOfLeft",
    "moneyOfUsed": "usage.moneyOfUsed",
    "creditNotPlan": "usage.creditNotPlan",
    "balanceLeft": "usage.balanceLeft",
    "spendUsed": "usage.spendUsed",
    "moneyNoPace": "usage.moneyNoPace",
    "noLimitsReported": "usage.noLimitsReported",
    "primaryLimitMissing": "usage.primaryLimitMissing",
    "couldNotRead": "usage.couldNotRead",
    "asOfAgo": "usage.asOfAgo",
    "idle": "usage.idle",
    "runningBoth": "usage.runningBoth",
    "noTokensTip": "usage.noTokensTip",
    "noTokensShort": "usage.noTokensShort",
    "tokensCount": "usage.tokensCount",
    "evenMarkNote": "usage.evenMarkNote",
    "evenMarkNoteUsed": "usage.evenMarkNoteUsed",
    "timelineNote": "usage.timelineNote",
    "moreAgentsOne": "usage.moreAgentsOne",
    "moreAgentsMany": "usage.moreAgentsMany",
    "whichOnes": "usage.whichOnes",
    "hideList": "usage.hideList",
    "zeroConnected": "usage.zeroConnected",
    "detailAccount": "usage.detailAccount",
    "detailPlan": "usage.detailPlan",
    "detailLimitsRead": "usage.detailLimitsRead",
    "detailTokensRead": "usage.detailTokensRead",
    "detailModelsUsed": "usage.detailModelsUsed",
    "detailStatus": "usage.detailStatus",
    "planCustomTag": "usage.planCustomTag",
    "planVerifiedOrca": "usage.planVerifiedOrca",
    "planVerifiedAgy": "usage.planVerifiedAgy",
    "planVerifiedClaudeConfig": "usage.planVerifiedClaudeConfig",
    "planVerifiedGrokCli": "usage.planVerifiedGrokCli",
    "planConfiguredLayout": "usage.planConfiguredLayout",
    "planCustomDetail": "usage.planCustomDetail",
    "planCustomLocalOnly": "usage.planCustomLocalOnly",
    "planCustomLocalDetail": "usage.planCustomLocalDetail",
    "planNoAccountCueNote": "usage.planNoAccountCueNote",
    "planSet": "usage.planSet",
    "planEdit": "usage.planEdit",
    "planClear": "usage.planClear",
    "planSave": "usage.planSave",
    "planCancel": "usage.planCancel",
    "planInputLabel": "usage.planInputLabel",
    "planInputPlaceholder": "usage.planInputPlaceholder",
    "planErrEmpty": "usage.planErrEmpty",
    "planErrLong": "usage.planErrLong",
    "planErrSecret": "usage.planErrSecret",
    "planErrBad": "usage.planErrBad",
    "planErrMany": "usage.planErrMany",
    "planErrSwitched": "usage.planErrSwitched",
    "planErrUnscoped": "usage.planErrUnscoped",
    "planErrStorage": "usage.planErrStorage",
    "planErrAuto": "usage.planErrAuto",
    "planUnverifiedDetail": "usage.planUnverifiedDetail",
    "planUnverifiedShort": "usage.planUnverifiedShort",
    "planCheckOffShort": "usage.planCheckOffShort",
    "planNoTierShort": "usage.planNoTierShort",
    "planSwitchedShort": "usage.planSwitchedShort",
    "planAuthFailedShort": "usage.planAuthFailedShort",
    "planReadFailedShort": "usage.planReadFailedShort",
    "planStaleShort": "usage.planStaleShort",
    "planLoadingShort": "usage.planLoadingShort",
    "extraPools": "usage.extraPools",
    "internalGpt": "usage.internalGpt",
    "internalGptShared": "usage.internalGptShared",
    "internalGptSection": "usage.internalGptSection",
    "internalGptNone": "usage.internalGptNone",
    "win3p5hGeneric": "limit.3p-5h-generic",
    "win3pWeeklyGeneric": "limit.3p-weekly-generic",
    "evenGuideLine": "usage.evenGuideLine",
    "evenGuideLineUsed": "usage.evenGuideLineUsed",
    "oneAccount": "usage.oneAccount",
    "manyAccounts": "usage.manyAccounts",
    "manyAccountsUnk": "usage.manyAccountsUnk",
    "readByOrca": "usage.readByOrca",
    "readByAgy": "usage.readByAgy",
    "readByBoth": "usage.readByBoth",
    "readByOpencode": "usage.readByOpencode",
    "tokensFromFiles": "usage.tokensFromFiles",
    "tokensNotCounted": "usage.tokensNotCounted",
    "timelineLimitCol": "usage.timelineLimitCol",
    "timelineNow": "usage.timelineNow",
    "timelineDay1": "usage.timelineDay1",
    "timelineDayN": "usage.timelineDayN",
    "timelineDay6": "usage.timelineDay6",
    "timelineDayShort": "usage.timelineDayShort",
    "timelineOutNow": "usage.timelineOutNow",
    "timelineOutNowUsed": "usage.timelineOutNowUsed",
    "timelineOutShort": "usage.timelineOutShort",
    "timelineOutShortUsed": "usage.timelineOutShortUsed",
    "timelineRisingFast": "usage.timelineRisingFast",
    "timelineRisingFastUsed": "usage.timelineRisingFastUsed",
    "timelineLastsShort": "usage.timelineLastsShort",
    "timelineLastsShortUsed": "usage.timelineLastsShortUsed",
    "timelinePctReset": "usage.timelinePctReset",
    "timelinePctResetUsed": "usage.timelinePctResetUsed",
    "timelinePctOnly": "usage.pctLeft",
    "timelinePctOnlyUsed": "usage.pctUsed",
    "chartTitle": "usage.chartTitle",
    "chartTitleBot": "usage.chartTitleBot",
    "chartTotal24h": "usage.chartTotal24h",
    "chartTotal7d": "usage.chartTotal7d",
    "showAllBots": "usage.showAllBots",
    "byBotTitle": "usage.byBotTitle",
    "byBotHint": "usage.byBotHint",
    "otherNotBot": "usage.otherNotBot",
    "otherAgents": "usage.otherAgents",
    "shareOfTotal": "usage.shareOfTotal",
    "moreCount": "work.askMore",
    "showLess": "work.contextLess",
    "botDetailClose": "usage.botDetailClose",
    "botDetailLoading": "usage.botDetailLoading",
    "botDetailFailed": "usage.botDetailFailed",
    "botDetailWebOff": "usage.botDetailWebOff",
    "botDetailChats": "work.list.headings.2",
    "botDetailWorkers": "work.list.headings.3",
    "botDetailNotMatched": "usage.botDetailNotMatched",
    "botDetailModels": "usage.botDetailModels",
    "botDetailSplitChats": "usage.botDetailSplitChats",
    "botDetailSplitWorkers": "usage.botDetailSplitWorkers",
    "botDetailSplitUnmatched": "usage.botDetailSplitUnmatched",
    "botDetailFromChat": "usage.botDetailFromChat",
    "botDetailDeleted": "usage.botDetailDeleted",
    "botDetailClosedTag": "usage.botDetailClosedTag",
    "botDetailEstimated": "usage.botDetailEstimated",
    "kindInput": "usage.kindInput",
    "kindOutput": "usage.kindOutput",
    "kindCacheWrite": "usage.kindCacheWrite",
    "kindCacheRead": "usage.kindCacheRead",
    "kindTotal": "usage.kindTotal",
    "noTokens24h": "usage.noTokens24h",
    "noTokens7d": "usage.noTokens7d",
    "noLimitsYet": "usage.noLimitsYet",
    "unavailable": "usage.unavailable",
    "unsure": "usage.unsure",
    "readingUsage": "usage.readingUsage",
    "introText": "usage.introText",
    "introChange": "usage.introChange",
    "introOk": "usage.introOk",
    "durHours": "usage.durHours",
    "durDays": "usage.durDays",
    "durDayOne": "usage.timelineDay1",
    "durMin": "usage.durMin",
    "agoMinLong": "usage.agoMinLong",
    "agoMinShort": "usage.agoMinShort",
    "agoHourLong": "usage.durHours",
    "agoDayLong": "usage.timelineDayShort"
  });

const uFill = (tpl, vars = {}) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => vars[k] !== undefined ? String(vars[k]) : '');
const U_NF_INT = ({format:n=>I18.number(n,{maximumFractionDigits:0})});
const U_NF_DEC = ({format:n=>I18.number(n,{maximumFractionDigits:1})});
const uFmtMoney = (val, cur = 'USD') => {
  const n = Number(val) || 0;
  try {
    return new Intl.NumberFormat(I18.lang, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: n >= 100 ? 0 : 2, minimumFractionDigits: n >= 100 ? 0 : 2 }).format(n);
  } catch {
    return '$' + (n >= 100 ? U_NF_INT.format(Math.round(n)) : n.toFixed(2));
  }
};

let usageData = null, usageTimer = 0, usageSoon = 0, usageLoading = false, usageRefreshing = false, usageError = false;
let usageAgain = false;
let uExpandedAgents = new Set(), uShowUnconnected = false;
let uPlanEdit = null, uPlanBusy = '';
// Keep an error key so an open detail uses the current language at render time.
let uSelectedBot = null, uBotDetail = null, uBotDetailLoading = false, uBotDetailError = '', uBotDetailSeq = 0;
let uBotExpanded = { chats: false, workers: false }, uChartBaseH = 0, uChartBaseW = 0, uLastClosedBot = null;
const usageEl = $('#usage');

const U_AGENT_PALETTE = ['claude', 'antigravity', 'codex', 'opencode', 'kimi', 'copilot', 'grok'];
const U_AGENT_NAMES = {
  claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode',
  opencodeGo: 'OpenCode Go', gemini: 'Gemini', kimi: 'Kimi', minimax: 'MiniMax',
  grok: 'Grok', cursor: 'Cursor', copilot: 'Copilot', zcode: 'ZCode',
  muse: 'Muse', deepseek: 'DeepSeek', mistralVibe: 'Mistral Vibe', get other(){return U_STR.otherAgents}
};
const U_MARK_LEGACY = { claude: 'claude', codex: 'codex', antigravity: 'gemini', gemini: 'gemini' };
const U_TOKEN_AGENTS = new Set(['claude', 'codex', 'antigravity', 'opencode']);
const U_PRIMARY_ORDER = ['claude', 'codex', 'antigravity', 'opencode'];
const U_WIN_NAME = I18.bind({
    "session": "limit.session",
    "weekly": "limit.weekly",
    "fableWeekly": "limit.fableWeekly",
    "monthly": "limit.monthly",
    "gemini-5h": "limit.gemini-5h",
    "gemini-weekly": "limit.gemini-weekly",
    "3p-5h": "limit.3p-5h",
    "3p-weekly": "limit.3p-weekly",
    "gpt-5h": "limit.gpt-5h",
    "gpt-weekly": "limit.gpt-weekly"
  });
const U_WIN_MINUTES = { session: 300, weekly: 10080, fableWeekly: 10080, monthly: 43200, 'gemini-5h': 300, 'gemini-weekly': 10080, '3p-5h': 300, '3p-weekly': 10080, 'gpt-5h': 300, 'gpt-weekly': 10080 };
const U_FIXED_WIN_MINUTES = { session: 300, weekly: 10080, fableWeekly: 10080, 'gemini-5h': 300, 'gemini-weekly': 10080, '3p-5h': 300, '3p-weekly': 10080, 'gpt-5h': 300, 'gpt-weekly': 10080 };
const REFRESH_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.5v2.7h-2.7"/></svg>';

function uAgentColor(id) {
  if (!id || id === 'other') return 'var(--m6)';
  if (U_AGENT_PALETTE.includes(id)) return 'var(--a-' + id + ')';
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return 'var(--a-' + U_AGENT_PALETTE[h % U_AGENT_PALETTE.length] + ')';
}
function uAgentShade(id, idx) {
  const base = uAgentColor(id);
  if (!idx) return base;
  const pct = idx === 1 ? 62 : idx === 2 ? 38 : 24;
  return 'color-mix(in srgb,' + base + ' ' + pct + '%,var(--bg))';
}
function uAgentDisplayName(id, fallback = '') {
  if (fallback) return fallback;
  if (Object.hasOwn(U_AGENT_NAMES, id)) return U_AGENT_NAMES[id];
  return String(id || I18.t('usage.colAgent')).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
}

// Renders an 18px (or 16px .sm) circular monochrome logo badge with a colored ring tied to the agent's color.
// Honors user custom usage.marks from layout.json when set. Always aria-hidden="true" since the agent name is beside it.
function uAgentMark(id, name = '', small = false) {
  const c = uAgentColor(id);
  const legacyKey = U_MARK_LEGACY[id] || '';
  const own = legacyKey ? layoutNow.marks?.[legacyKey] : null;
  const url = own && picture('mark-' + legacyKey);
  if (url && own.style === 'tint') {
    return '<span class="u-mark' + (small ? ' sm' : '') + '" style="--c:' + c + '" aria-hidden="true"><span class="ai-mark tint" data-art="mark-' + legacyKey + '" style="-webkit-mask-image:url(&quot;' + url + '&quot;);mask-image:url(&quot;' + url + '&quot;)"></span></span>';
  }
  if (url) {
    return '<span class="u-mark' + (small ? ' sm' : '') + '" style="--c:' + c + '" aria-hidden="true"><img class="ai-mark' + (own.style === 'plate' ? ' plate' : '') + '" alt="" src="' + url + '" decoding="async" draggable="false" data-art="mark-' + legacyKey + '"></span>';
  }
  const logos = window.BotUsageLogos;
  const svg = logos?.logoSvg ? logos.logoSvg(id) : '';
  if (svg) return '<span class="u-mark' + (small ? ' sm' : '') + '" style="--c:' + c + '" data-agent-logo="' + safe(id) + '" aria-hidden="true">' + svg.replace('<svg ', '<svg class="ai-mark" ') + '</span>';
  const init = logos?.initialOf ? logos.initialOf(name || uAgentDisplayName(id), id) : String(name || id || '?').slice(0, 1).toUpperCase();
  return '<span class="u-mark' + (small ? ' sm' : '') + '" style="--c:' + c + '" data-agent-logo="' + safe(id) + '" data-fallback="1" aria-hidden="true"><span class="u-init">' + safe(init) + '</span></span>';
}

let marksSeen = '';
const marksSig = () => JSON.stringify(Object.entries(layoutNow.marks || {}).filter(([k]) => picture('mark-' + k)));
function usageMarks() { if (usageData && marksSeen !== marksSig()) drawUsage() }

const GEMINI_PLAN_SUFFIX = '@gemini-plan';
const GEMINI_PLAN_MAX = 40;
const cleanPlan = v => typeof v === 'string' ? v.replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, GEMINI_PLAN_MAX).trim() : '';
const isGeminiAlloc = id => typeof id === 'string' && id.endsWith(GEMINI_PLAN_SUFFIX);
const baseModelId = id => isGeminiAlloc(id) ? id.slice(0, -GEMINI_PLAN_SUFFIX.length) : String(id || '');
const GEMINI_4_CODENAME = /^(neon|hydrogen|helium|carbon)$/i;
const capWord = w => /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w;
const titleWords = s => String(s || '').split(/[-_\s]+/).filter(Boolean).map(capWord).join(' ');

function canonicalModelId(id) {
  const s = String(id || '').trim();
  if (!s) return s;
  const hadSuffix = isGeminiAlloc(s);
  const core = hadSuffix ? s.slice(0, -GEMINI_PLAN_SUFFIX.length).trim() : s;
  const orchDisp = /^orchestrator\s*\(([^)]+)\)$/i.exec(core);
  if (orchDisp) { const inner = titleWords(orchDisp[1].replace(/\s*\((?:low|medium|high|xhigh|minimal|thinking)\)\s*$/i, '').trim()); return inner ? 'Gemini Orchestrator (' + inner + ')' : 'Gemini Orchestrator' }
  if (/^orchestrator$/i.test(core)) return 'Gemini Orchestrator';
  if (/^gemini[-_]/i.test(core)) {
    const clean = core.replace(/-(?:tiered-)?(?:low|medium|high|xhigh|minimal|thinking)$/i, '');
    const genOrch = /^gemini-(\d+(?:\.\d+)?)-orchestrator-(.+)$/i.exec(clean);
    if (genOrch) return 'Gemini ' + genOrch[1] + ' Orchestrator (' + titleWords(genOrch[2]) + ')';
    const proOrch = /^gemini-(?:pro-)?orchestrator-(.+)$/i.exec(clean);
    if (proOrch) return 'Gemini Orchestrator (' + titleWords(proOrch[1]) + ')';
    const words = clean.split(/[-_]+/).filter(Boolean).map(capWord);
    if (words.length === 2 && GEMINI_4_CODENAME.test(words[1])) return 'Gemini 4 ' + words[1];
    return words.join(' ');
  }
  const gemOrch = /^gemini\s+(neon|hydrogen|helium|carbon)\s*\(([^)]+)\)$/i.exec(core);
  if (gemOrch) { const rest = gemOrch[2].trim(), c = capWord(gemOrch[1].toLowerCase()); return /^(?:low|medium|high|xhigh|minimal|thinking)$/i.test(rest) ? 'Gemini 4 ' + c : 'Gemini 4 ' + c + ' (' + rest + ')' }
  const gemBare = /^gemini\s+(neon|hydrogen|helium|carbon)$/i.exec(core);
  if (gemBare) return 'Gemini 4 ' + capWord(gemBare[1].toLowerCase());
  if (hadSuffix && /^gemini\b/i.test(core)) return core;
  return s;
}

const fresh = u => u ? (u[0] || 0) + (u[1] || 0) + (u[3] || 0) : 0;
const sum4 = l => (l || []).reduce((a, u) => [a[0] + (u?.[0] || 0), a[1] + (u?.[1] || 0), a[2] + (u?.[2] || 0), a[3] + (u?.[3] || 0)], [0, 0, 0, 0]);
const uKinds=u=>I18.t('usage.kinds',{i:tok(u[0]),o:tok(u[1]),w:tok(u[3]),r:tok(u[2])});
function tok(n) {
  n = Math.round(n || 0);
  if (I18.lang !== 'en' && n >= 1000) return I18.number(n,{notation:'compact',maximumFractionDigits:1});
  if (n < 1000) return U_NF_INT.format(n);
  if (n < 1e6) return (n < 1e4 ? U_NF_DEC.format(n / 1e3) : U_NF_INT.format(Math.round(n / 1e3))) + 'K';
  if (n < 1e9) return (n < 1e7 ? U_NF_DEC.format(n / 1e6) : U_NF_INT.format(Math.round(n / 1e6))) + 'M';
  return (n < 1e10 ? U_NF_DEC.format(n / 1e9) : U_NF_INT.format(Math.round(n / 1e9))) + 'B';
}
function niceMax(v) { if (v <= 0) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e }
const usageRange = r => r === '7d' ? '7d' : '24h';
const usageViewNow = () => prefsNow.usageView === 'timeline' ? 'timeline' : 'table';
const usageDisplayNow = () => prefsNow.usageDisplay === 'used' ? 'used' : 'left';
const uUsedMode = () => usageDisplayNow() === 'used';

function baseModelLabel(id) {
  const s = baseModelId(id);
  if (/^claude-/.test(s)) { const [, fam, ...v] = s.split('-'); return fam.charAt(0).toUpperCase() + fam.slice(1) + (v.length ? ' ' + v.filter(x => /^\d+$/.test(x)).join('.') : '') }
  return s.replace(/^gpt-/i, 'GPT-').replace(/-([a-z])/g, (_, c) => ' ' + c.toUpperCase());
}
function modelLabel(id) { return baseModelLabel(id) }

function uDur(hours) {
  if (!Number.isFinite(hours) || hours < 0) return '';
  if (hours < 1) return uFill(U_STR.durMin, { n: U_NF_INT.format(Math.max(1, Math.round(hours * 60))) });
  if (hours < 48) return uFill(U_STR.durHours, { n: U_NF_INT.format(Math.round(hours)) });
  const days = Math.round(hours / 24);
  return days === 1 ? U_STR.durDayOne : uFill(U_STR.durDays, { n: U_NF_INT.format(days) });
}
function uReadAge(ms, narrow) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60000) return U_STR.readJustNow;
  const mins = Math.round(diff / 60000);
  if (mins < 60) return uFill(U_STR.readAgo, { ago: uFill(narrow ? U_STR.agoMinShort : U_STR.agoMinLong, { n: U_NF_INT.format(mins) }) });
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return uFill(U_STR.readAgo, { ago: uFill(U_STR.agoHourLong, { n: U_NF_INT.format(hrs) }) });
  return uFill(U_STR.readAgo, { ago: uFill(U_STR.agoDayLong, { n: U_NF_INT.format(Math.round(hrs / 24)) }) });
}
function uSpanShort(ms) {
  const mins = Math.max(1, Math.round(Math.max(0, Date.now() - ms) / 60000));
  if (mins < 60) return uFill(U_STR.agoMinLong, { n: U_NF_INT.format(mins) });
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return uFill(U_STR.agoHourLong, { n: U_NF_INT.format(hrs) });
  return uFill(U_STR.agoDayLong, { n: U_NF_INT.format(Math.round(hrs / 24)) });
}

function normalizeUsageData(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.models)) return d;
  const add4 = (a, b) => [a[0] + (b?.[0] || 0), a[1] + (b?.[1] || 0), a[2] + (b?.[2] || 0), a[3] + (b?.[3] || 0)];
  let changed = false;
  const byId = new Map();
  for (const m of d.models) {
    if (!m || typeof m !== 'object') continue;
    const cid = canonicalModelId(m.id);
    if (cid !== m.id) changed = true;
    const prev = byId.get(cid);
    if (!prev) {
      byId.set(cid, {
        ...m, id: cid, provider: /^gemini\b/i.test(cid) ? 'antigravity' : m.provider,
        hours: (m.hours || []).map(u => [u?.[0] || 0, u?.[1] || 0, u?.[2] || 0, u?.[3] || 0]),
        days: (m.days || []).map(u => [u?.[0] || 0, u?.[1] || 0, u?.[2] || 0, u?.[3] || 0])
      });
    } else {
      changed = true;
      prev.hours = prev.hours.map((u, i) => add4(u, m.hours?.[i]));
      prev.days = prev.days.map((u, i) => add4(u, m.days?.[i]));
    }
  }
  if (!changed) return d;
  const models = [...byId.values()].sort((a, b) => fresh(sum4(b.days)) - fresh(sum4(a.days)));
  const agents = (d.agents || []).map(a => {
    if (!a || typeof a !== 'object' || !a.models) return a;
    const nm = {};
    for (const [mid, mv] of Object.entries(a.models)) {
      const cid = canonicalModelId(mid);
      if (!nm[cid]) nm[cid] = { today: [...(mv?.today || [0, 0, 0, 0])], week: [...(mv?.week || [0, 0, 0, 0])] };
      else nm[cid] = { today: add4(nm[cid].today, mv?.today), week: add4(nm[cid].week, mv?.week) };
    }
    return { ...a, models: nm };
  });
  return { ...d, models, agents };
}

function uModelAgent(m) {
  if (isGeminiAlloc(m?.id)) return 'antigravity';
  const raw = String(m?.provider || '').trim().toLowerCase();
  if (raw === 'antigravity' || raw === 'gemini') return 'antigravity';
  if (raw === 'claude') return 'claude';
  if (raw === 'codex' || raw === 'openai') return 'codex';
  if (raw) return raw;
  const s = baseModelId(m?.id);
  if (/^claude-|opus|sonnet|fable|haiku/i.test(s)) return 'claude';
  if (/gpt|codex|^o\d/i.test(s)) return 'codex';
  if (/gemini|^orchestrator\b/i.test(s)) return 'antigravity';
  return 'other';
}

// Builds agent->model series for the chart & legend (from d.byAgent, or derived from legacy d.models).
// Caps distinct colored agents at 7; 8th+ agents by volume roll into gray "Other agents".
function uBuildAgentSeries(d, range, botDetail) {
  const h24 = range === '24h', n = h24 ? 24 : 7, zero = () => [0, 0, 0, 0];
  const add4 = (a, b) => [a[0] + (b?.[0] || 0), a[1] + (b?.[1] || 0), a[2] + (b?.[2] || 0), a[3] + (b?.[3] || 0)];
  let raw = [];
  if (botDetail && Array.isArray(botDetail.byAgent)) {
    raw = botDetail.byAgent.map(a => ({
      id: a.id,
      slots: (h24 ? a.hours : a.days) || Array.from({ length: n }, zero),
      totalU: a.u || sum4(h24 ? a.hours : a.days),
      models: (a.models || []).map(m => ({
        id: m.id,
        slots: (h24 ? m.hours : m.days) || Array.from({ length: n }, zero),
        u: m.u || sum4(h24 ? m.hours : m.days)
      })).filter(m => fresh(m.u) > 0).sort((x, y) => fresh(y.u) - fresh(x.u))
    })).filter(a => fresh(a.totalU) > 0);
  } else if (Array.isArray(d.byAgent) && d.byAgent.length) {
    raw = d.byAgent.map(a => {
      const models = (a.models || []).map(m => {
        const slots = (h24 ? m.hours : m.days) || Array.from({ length: n }, zero);
        const u = (h24 ? m.today : m.week) || sum4(slots);
        return { id: m.id, slots, u };
      }).filter(m => fresh(m.u) > 0).sort((x, y) => fresh(y.u) - fresh(x.u));
      let slots = (h24 ? a.hours : a.days) || null;
      if (!slots) {
        slots = Array.from({ length: n }, zero);
        for (const m of models) for (let i = 0; i < n; i++) slots[i] = add4(slots[i], m.slots[i]);
      }
      const totalU = (h24 ? a.today : a.week) || sum4(slots);
      return { id: a.id, slots, totalU, models };
    }).filter(a => fresh(a.totalU) > 0);
  } else {
    const by = new Map();
    for (const m of d.models || []) {
      const ag = uModelAgent(m);
      const slots = (h24 ? m.hours : m.days) || Array.from({ length: n }, zero);
      const u = sum4(slots);
      if (fresh(u) <= 0) continue;
      let entry = by.get(ag);
      if (!entry) { entry = { id: ag, slots: Array.from({ length: n }, zero), totalU: zero(), models: [] }; by.set(ag, entry) }
      entry.totalU = add4(entry.totalU, u);
      for (let i = 0; i < n; i++) entry.slots[i] = add4(entry.slots[i], slots[i]);
      entry.models.push({ id: m.id, slots, u });
    }
    raw = [...by.values()].map(a => ({ ...a, models: a.models.sort((x, y) => fresh(y.u) - fresh(x.u)) }));
  }

  raw.sort((a, b) => fresh(b.totalU) - fresh(a.totalU));
  if (raw.length <= 7) return raw;
  const kept = raw.slice(0, 7);
  const rest = raw.slice(7);
  const other = { id: 'other', slots: Array.from({ length: n }, zero), totalU: zero(), models: [] };
  for (const a of rest) {
    other.totalU = add4(other.totalU, a.totalU);
    for (let i = 0; i < n; i++) other.slots[i] = add4(other.slots[i], a.slots[i]);
    for (const m of a.models) other.models.push(m);
  }
  other.models.sort((x, y) => fresh(y.u) - fresh(x.u));
  kept.push(other);
  return kept;
}

const U_PLAN_SOURCES = new Set(['auto', 'custom', 'configured', 'none']);
const U_PLAN_BY = new Set(['orca', 'agy', 'claudeConfig', 'grokCli', 'layout']);
const U_PLAN_REASONS = new Set(['notReported', 'askGeminiOff', 'noPlanTier', 'accountSwitched', 'authFailed', 'readFailed', 'stale', 'loading']);

function uPlanReasonShort(reason) {
  switch (reason) {
    case 'askGeminiOff': return U_STR.planCheckOffShort;
    case 'noPlanTier': return U_STR.planNoTierShort;
    case 'accountSwitched': return U_STR.planSwitchedShort;
    case 'authFailed': return U_STR.planAuthFailedShort;
    case 'readFailed': return U_STR.planReadFailedShort;
    case 'stale': return U_STR.planStaleShort;
    case 'loading': return U_STR.planLoadingShort;
    case 'notReported': return U_STR.planUnverifiedShort;
    default: return '';
  }
}
function uPlanWhyText(reason) {
  return U_PLAN_REASONS.has(reason) ? I18.t('usage.planWhy.' + reason) : '';
}
function uPlanDetailText(p) {
  const src = U_PLAN_SOURCES.has(p.planSource) ? p.planSource : (p.plan ? 'auto' : '');
  const why = uPlanWhyText(p.planReason);
  if (src === 'custom' && p.plan) return uFill(U_STR.planCustomDetail, { plan: p.plan, why: why || uPlanWhyText('notReported') });
  if (src === 'custom') return uFill(U_STR.planCustomLocalDetail, { why: why || uPlanWhyText('notReported') });
  if (p.plan && src === 'configured') return uFill(U_STR.planConfiguredLayout, { plan: p.plan });
  if (p.plan) {
    const tpl = p.planBy === 'agy' ? U_STR.planVerifiedAgy : p.planBy === 'claudeConfig' ? U_STR.planVerifiedClaudeConfig : p.planBy === 'grokCli' ? U_STR.planVerifiedGrokCli : U_STR.planVerifiedOrca;
    return uFill(tpl, { plan: p.plan });
  }
  if (p.planReason === 'noPlanTier') return why || U_STR.planNoTierShort;
  if (p.planReason === 'loading') return U_STR.planLoadingShort;
  if (why) return uFill(U_STR.planUnverifiedDetail, { why });
  return '';
}
function uPlanSubHtml(p) {
  const src = U_PLAN_SOURCES.has(p.planSource) ? p.planSource : (p.plan ? 'auto' : '');
  const rsn = U_PLAN_REASONS.has(p.planReason) ? p.planReason : '';
  const tip = uPlanDetailText(p);
  if (src === 'custom' && p.plan) {
    return '<small class="u-plan-custom" data-plan-source="custom" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(p.plan) + '<em class="u-plan-tag">' + safe(U_STR.planCustomTag) + '</em></small>';
  }
  if (src === 'custom') {
    return '<small class="u-plan-custom u-plan-unv" data-plan-source="custom" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(U_STR.planCustomLocalOnly) + '</small>';
  }
  if (p.plan) {
    return '<small data-plan-source="' + safe(src) + '" title="' + safe(tip) + '">' + safe(p.plan) + '</small>';
  }
  if (rsn) {
    return '<small class="u-plan-unv" data-plan-source="none" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(uPlanReasonShort(rsn)) + '</small>';
  }
  return '<small> </small>';
}
function uPlanTileHtml(p) {
  const src = U_PLAN_SOURCES.has(p.planSource) ? p.planSource : (p.plan ? 'auto' : '');
  const rsn = U_PLAN_REASONS.has(p.planReason) ? p.planReason : '';
  const tip = uPlanDetailText(p);
  if (src === 'custom' && p.plan) {
    return '<div class="u-tile-s u-plan-custom" data-plan-source="custom" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(p.plan) + '<em class="u-plan-tag">' + safe(U_STR.planCustomTag) + '</em></div>';
  }
  if (src === 'custom') {
    return '<div class="u-tile-s u-plan-custom u-plan-unv" data-plan-source="custom" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(U_STR.planCustomLocalOnly) + '</div>';
  }
  if (p.plan) {
    return '<div class="u-tile-s" data-plan-source="' + safe(src) + '" title="' + safe(tip) + '">' + safe(p.plan) + '</div>';
  }
  if (p.unreadable) {
    return '<div class="u-tile-s" data-plan-source="none" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(p.reason || U_STR.couldNotRead) + '</div>';
  }
  if (rsn) {
    return '<div class="u-tile-s u-plan-unv" data-plan-source="none" data-plan-reason="' + safe(rsn) + '" title="' + safe(tip) + '">' + safe(uPlanReasonShort(rsn)) + '</div>';
  }
  return '<div class="u-tile-s"> </div>';
}
function uCanEditPlan(p) {
  if (orca.web || data?.macOnly || !p?.id) return false;
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(p.id)) return false;
  if (p.planSource === 'auto' || p.planSource === 'configured') return false;
  if (p.planSource === 'custom') return true;
  if (p.planSource === 'none') {
    if (p.planReason === 'accountSwitched') return p.planBy === 'layout';
    return ['notReported', 'askGeminiOff', 'noPlanTier'].includes(p.planReason);
  }
  return false;
}
function uPlanAccountSig(p) {
  return p?.accounts ? String(p.accounts.count || 0) + ':' + String(p.accounts.active || 0) : '';
}
function uHasSavedCustomPlan(p) {
  return !!(p && (p.planSource === 'custom' || (p.planSource === 'none' && p.planBy === 'layout')));
}
function uPlanEditorHtml(p) {
  if (!uCanEditPlan(p)) return '';
  const hasSaved = uHasSavedCustomPlan(p);
  const busy = uPlanBusy === p.id;
  if (p.planBindable === false) {
    return '<p class="u-plan-note" data-uplan-note="unscoped">' + safe(U_STR.planErrUnscoped) + '</p>' +
      (hasSaved ? '<span class="u-plan-acts"><button type="button" class="u-plan-lnk" data-uplan-act="clear" data-uplan-id="' + safe(p.id) + '"' + (busy ? ' disabled' : '') + '>' + safe(U_STR.planClear) + '</button></span>' : '');
  }
  if (uPlanEdit && uPlanEdit.id === p.id) {
    const edBusy = !!uPlanEdit.busy;
    const err = uPlanEdit.error || '';
    const noteHtml = p.planAccountScoped === false
      ? '<p class="u-plan-note" data-uplan-note="no-account-cue">' + safe(U_STR.planNoAccountCueNote) + '</p>'
      : '';
    return '<div class="u-plan-ed" data-uplan-ed="' + safe(p.id) + '">' +
      '<input type="text" class="u-plan-in" data-uplan-in="' + safe(p.id) + '" maxlength="40" value="' + safe(uPlanEdit.value) + '" placeholder="' + safe(U_STR.planInputPlaceholder) + '" autocomplete="off" spellcheck="false" aria-label="' + safe(U_STR.planInputLabel) + '"' + (edBusy ? ' disabled' : '') + (err ? ' aria-invalid="true"' : '') + '>' +
      '<button type="button" class="u-plan-btn primary" data-uplan-act="save" data-uplan-id="' + safe(p.id) + '"' + (edBusy ? ' disabled' : '') + '>' + safe(U_STR.planSave) + '</button>' +
      '<button type="button" class="u-plan-btn" data-uplan-act="cancel" data-uplan-id="' + safe(p.id) + '"' + (edBusy ? ' disabled' : '') + '>' + safe(U_STR.planCancel) + '</button>' +
      noteHtml +
      '<p class="u-plan-err" role="alert"' + (err ? '' : ' hidden') + '>' + safe(err) + '</p>' +
      '</div>';
  }
  const openLbl = p.planSource === 'custom' ? U_STR.planEdit : U_STR.planSet;
  return '<span class="u-plan-acts">' +
    '<button type="button" class="u-plan-lnk" data-uplan-act="open" data-uplan-id="' + safe(p.id) + '"' + (busy ? ' disabled' : '') + '>' + safe(openLbl) + '</button>' +
    (hasSaved ? '<button type="button" class="u-plan-lnk" data-uplan-act="clear" data-uplan-id="' + safe(p.id) + '"' + (busy ? ' disabled' : '') + '>' + safe(U_STR.planClear) + '</button>' : '') +
    '</span>';
}
function uPlanErrText(r) {
  if (r?.why === 'planLong') return U_STR.planErrLong;
  if (r?.why === 'planSecret') return U_STR.planErrSecret;
  if (r?.why === 'planBad') return U_STR.planErrBad;
  if (r?.why === 'planMany') return U_STR.planErrMany;
  if (r?.why === 'planSwitched') return U_STR.planErrSwitched;
  if (r?.why === 'planUnscoped') return U_STR.planErrUnscoped;
  if (r?.why === 'planStorage') return U_STR.planErrStorage;
  if (r?.why === 'planAuto') return U_STR.planErrAuto;
  if (typeof whySays === 'function') return whySays(r);
  return U_STR.refreshFailed;
}
async function uCommitPlan(id, rawValue, { clearing = false } = {}) {
  if (orca.web || data?.macOnly || !id) return;
  const d = normalizeUsageData(usageData);
  const p = d ? uProvidersOf(d).find(x => x.id === id) : null;
  if (!p || !uCanEditPlan(p) || (!clearing && p.planBindable === false)) { uPlanEdit = null; drawUsage(); return }
  const plan = clearing ? '' : String(rawValue ?? '').trim();
  if (!clearing && !plan && !uHasSavedCustomPlan(p)) {
    if (uPlanEdit && uPlanEdit.id === id) { uPlanEdit.error = U_STR.planErrEmpty; drawUsage(); usageEl?.querySelector('[data-uplan-in="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true }) }
    return;
  }
  const expectedTarget = uPlanEdit?.id === id ? (uPlanEdit.wasTarget || p.planTarget || '') : (p.planTarget || '');
  const expectedAccount = uPlanEdit?.id === id ? (uPlanEdit.wasAccount || uPlanAccountSig(p)) : uPlanAccountSig(p);
  if (uPlanEdit && uPlanEdit.id === id) { uPlanEdit.busy = true; uPlanEdit.error = ''; }
  uPlanBusy = id;
  drawUsage();
  let err = '', why = '';
  try {
    const f = typeof askLayout === 'function' ? await askLayout('layoutForm') : null;
    const latestD = normalizeUsageData(usageData);
    const latestP = latestD ? uProvidersOf(latestD).find(x => x.id === id) : null;
    const switchedNow = !latestP || !uCanEditPlan(latestP)
      || (expectedTarget && latestP.planTarget !== expectedTarget)
      || (expectedAccount && uPlanAccountSig(latestP) !== expectedAccount);
    if (switchedNow) { why = 'planSwitched'; err = U_STR.planErrSwitched; }
    else if (!f?.ok || !f.form) { why = f?.why || 'failed'; err = uPlanErrText(f); }
    else if (f.form.state && !['ready', 'none'].includes(f.form.state)) { why = f.form.state; err = uPlanErrText({ ok: false, why: f.form.state }); }
    else {
      const change = { op: 'plan', provider: id, plan, ...(expectedTarget ? { target: expectedTarget } : {}) };
      const r = await setLayout(change);
      if (!r?.ok) { why = r?.why || 'failed'; err = uPlanErrText(r); }
    }
  } catch { why = 'failed'; err = uPlanErrText({ ok: false, why: 'failed' }) }
  uPlanBusy = '';
  if (err) {
    const closeOnErr = why === 'planSwitched' || why === 'planAuto' || why === 'planUnscoped';
    if (uPlanEdit && uPlanEdit.id === id && !closeOnErr) {
      uPlanEdit.busy = false; uPlanEdit.error = err;
      drawUsage();
      usageEl?.querySelector('[data-uplan-in="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true });
    } else {
      if (closeOnErr && uPlanEdit?.id === id) uPlanEdit = null;
      drawUsage();
      if (typeof toast === 'function') toast(err);
      if (closeOnErr) {
        if (usageLoading) usageAgain = true;
        else loadUsage(false);
      }
    }
    return;
  }
  uPlanEdit = null;
  if (usageLoading) { usageAgain = true; drawUsage(); }
  else await loadUsage(false);
  const esc = String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const focusEl = usageEl?.querySelector('[data-uplan-act="open"][data-uplan-id="' + esc + '"]') || usageEl?.querySelector('[data-uexpand="' + esc + '"]');
  focusEl?.focus({ preventScroll: true });
}

// Synthesizes normalized providers from legacy fixture shape if d.providers is absent.
const goneLimit = l => l.stale && !l.used && !(l.resetsAt > Date.now()) && Date.now() - l.at > 12 * 3600000;
function uProvidersOf(d) {
  if (Array.isArray(d.providers)) {
    return d.providers.map(p => ({
      ...p,
      plan: cleanPlan(p.plan || ''),
      planSource: U_PLAN_SOURCES.has(p.planSource) ? p.planSource : (cleanPlan(p.plan || '') ? 'auto' : ''),
      planBy: U_PLAN_BY.has(p.planBy) ? p.planBy : '',
      planReason: U_PLAN_REASONS.has(p.planReason) ? p.planReason : '',
      planAccountScoped: typeof p.planAccountScoped === 'boolean' ? p.planAccountScoped : true,
      planBindable: typeof p.planBindable === 'boolean' ? p.planBindable : true,
      planTarget: typeof p.planTarget === 'string' ? p.planTarget : '',
      reason: p.reason ? I18.t('reason.'+p.reason)||U_STR.couldNotRead : '',
      limits: (p.limits || []).filter(l => !(goneLimit(l) && p.plan !== '' && !p.unreadable))
    }));
  }
  const by = new Map();
  const ensure = id => {
    if (!by.has(id)) by.set(id, { id, name: uAgentDisplayName(id), plan: cleanPlan(d.plans?.[id] || ''), connected: true, unreadable: false, reason: '', readAt: d.at || 0, source: 'orca', accounts: null, running: { chats: 0, workers: 0 }, limits: [], money: null });
    return by.get(id);
  };
  for (const l of d.limits || []) {
    if (goneLimit(l) && d.plans?.[l.provider] !== '') continue;
    const p = ensure(l.provider || 'other');
    p.limits.push({ ...l, label: l.label || U_WIN_NAME[l.window] || l.window });
    if (l.at > p.readAt) p.readAt = l.at;
  }
  for (const k of Object.keys(d.plans || {})) {
    if (typeof d.plans[k] === 'string' && !by.has(k)) {
      const p = ensure(k);
      p.unreadable = true;
      p.reason = U_STR.couldNotRead;
    }
  }
  if (d.credit && Number.isFinite(d.credit.used) && d.credit.limit > 0) {
    const oc = ensure('opencode');
    if (!oc.plan) oc.plan = I18.t('ui.claudeApiCredit');
    oc.source = 'opencode';
    oc.money = { kind: 'credit', used: Math.max(0, d.credit.used), limit: d.credit.limit, remaining: Math.max(0, d.credit.limit - d.credit.used), currency: 'USD', start: d.credit.start || null, resetsAt: d.credit.resetsAt || null, estimate: true, label: I18.t('ui.claudeApiCredit') };
  }
  const rank = id => { const i = U_PRIMARY_ORDER.indexOf(id); return i >= 0 ? i : U_PRIMARY_ORDER.length };
  return [...by.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
}

function uIsStale(l, now) {
  return !l || !!l.stale || (typeof l.resetsAt === 'number' && Number.isFinite(l.resetsAt) && l.resetsAt <= now);
}
function uIsExhausted(l, now = Date.now()) { return !!(l && !uIsStale(l, now) && (l.left <= 0 || l.pace?.exhausted)) }
function uIsSurging(l, now = Date.now()) { return !!(l && !uIsStale(l, now) && l.pace?.runsOut && l.pace?.basis === 'surge') }
function uLimitPool(p, l) {
  if (l?.pool === 'primary' || l?.pool === 'extra') return l.pool;
  const pid = String(p?.id || l?.provider || '').toLowerCase();
  const w = String(l?.window || '').trim(), lbl = String(l?.label || '').trim();
  if (pid === 'antigravity' || pid === 'gemini') {
    if (/^(?:3p(?:[-_]|$)|third[-_ ]?party|claude|gpt|codex|openai|extra[-_]|additional[-_])/i.test(w)) return 'extra';
    if (/(?:\b3p\b|third[- ]party|\bclaude\b|\bgpt\b|\bcodex\b|\bopenai\b)/i.test(lbl)) return 'extra';
    return 'primary';
  }
  if (pid === 'claude') return w === 'fableWeekly' || /^(?:fable|extra[-_]|additional[-_])/i.test(w) ? 'extra' : 'primary';
  return /^(?:3p[-_]|extra[-_]|additional[-_]|code[-_]?review)/i.test(w) ? 'extra' : 'primary';
}
function uPrimaryLimits(p) {
  return (p.limits || []).filter(l => uLimitPool(p, l) !== 'extra');
}
function uExtraLimits(p) {
  return (p.limits || []).filter(l => uLimitPool(p, l) === 'extra');
}
function uWinLabel(l) {
  if (l?.window === 'session' && Number(l.minutes) > 0 && Number(l.minutes) !== 300) {
    return l.label || uDur(l.minutes / 60);
  }
  if (l?.window === '3p-5h' || l?.window === '3p-weekly') {
    const winPart = l.window === '3p-5h' ? U_WIN_NAME.session : U_WIN_NAME.weekly;
    if (l.gptPool === null) {
      return l.poolGroup ? winPart + ' · ' + l.poolGroup : (l.window === '3p-5h' ? U_STR.win3p5hGeneric : U_STR.win3pWeeklyGeneric);
    }
    if (l.gptPool === 'shared' && l.poolGroup && !/claude.*gpt|gpt.*claude/i.test(l.poolGroup)) {
      return winPart + ' · ' + l.poolGroup;
    }
  }
  if (l?.window === 'gpt-5h' || l?.window === 'gpt-weekly') {
    const winPart = l.window === 'gpt-5h' ? U_WIN_NAME.session : U_WIN_NAME.weekly;
    if (l.poolGroup && !/^gpt(?:\s+models)?$/i.test(l.poolGroup)) return winPart + ' · ' + l.poolGroup;
    return U_WIN_NAME[l.window] || l.label || l.window;
  }
  return U_WIN_NAME[l?.window] || l?.label || l?.window || '';
}
function uIsFiveHour(l) {
  if (!l) return false;
  const w = String(l.window || '');
  if (w === 'session') return !l.minutes || Number(l.minutes) === 300;
  return w === 'gemini-5h' || w === '3p-5h' || w === 'gpt-5h' || Number(l.minutes) === 300 || /(?:^|[-_])5h$/i.test(w);
}
function uIsWeekly(l) {
  if (!l) return false;
  const w = String(l.window || '');
  return w === 'weekly' || w === 'gemini-weekly' || w === '3p-weekly' || w === 'gpt-weekly' || Number(l.minutes) === 10080 || /weekly$/i.test(w);
}
function uOrder5hWeekly(list) {
  const rank = l => uIsFiveHour(l) ? 0 : uIsWeekly(l) ? 1 : 2;
  return [...list].sort((a, b) => rank(a) - rank(b) || String(a.window || '').localeCompare(String(b.window || '')));
}
function uCollapsedPrimaryLimits(p, now = Date.now()) {
  const prim = uPrimaryLimits(p);
  if (!prim.length) return [];
  const l5 = prim.find(uIsFiveHour);
  const lW = prim.find(l => l !== l5 && uIsWeekly(l));
  if (l5 && lW) return [l5, lW];
  const t = uTightestLimit(p, now);
  return t ? [t] : [];
}
const U_GPT_RE = /(?:^|[^a-z0-9])gpt(?:[-_.\s]?(?:oss|\d+[a-z0-9.]*)?)?(?:[^a-z0-9]|$)/i;
const U_SHARED_RE = /\bclaude\b|\bgemini\b|\b3p\b|third[- ]?party|\bother\b|\banthropic\b|&|\band\b|\/|\+|,/i;
function uLegacyPoolName(l) {
  const raw = String(l?.poolGroup || '').trim();
  if (raw) return raw;
  const lbl = String(l?.label || '').trim();
  if (!lbl) return '';
  const parts = lbl.split(/\s*[·•]\s*/).map(s => s.trim()).filter(Boolean);
  const isWin = s => /^(?:five[-_ ]?hour|5[-_ ]?h(?:our)?|weekly|7[-_ ]?d(?:ay)?|monthly|session)$/i.test(s);
  const nonWin = parts.filter(s => !isWin(s));
  return nonWin.join(' · ').trim();
}
// Returns proven Gemini internal GPT quota info for Antigravity only (never Codex or Gemini primary).
// Shared pools appear ONLY when BOTH GPT inclusion and an actual pool name are proven.
function uInternalGptInfo(p) {
  if (!p || p.id !== 'antigravity') return null;
  const extra = uExtraLimits(p);
  const dedicated = [];
  const shared = [];
  for (const l of extra) {
    if (l.gptPool === 'dedicated') {
      dedicated.push(l);
    } else if (l.gptPool === 'shared') {
      if (l.poolGroup) shared.push(l);
    } else if (l.gptPool === undefined) {
      // Legacy fixture without explicit worker gptPool: require explicit GPT text in label/poolGroup or gpt-* window.
      const pg = uLegacyPoolName(l);
      const isGptWin = /^gpt(?:[-_]|$)/i.test(String(l.window || ''));
      if (isGptWin && !U_SHARED_RE.test(pg)) {
        dedicated.push(l);
      } else if (pg && U_GPT_RE.test(pg)) {
        if (U_SHARED_RE.test(pg)) shared.push({ ...l, poolGroup: pg, _orig: l });
        else dedicated.push({ ...l, poolGroup: pg, _orig: l });
      }
    }
  }
  if (dedicated.length) {
    const ordered = uOrder5hWeekly(dedicated);
    return { kind: 'dedicated', poolName: ordered[0].poolGroup || 'GPT', limits: ordered, rawSet: new Set(ordered.map(x => x._orig || x)) };
  }
  if (shared.length) {
    const ordered = uOrder5hWeekly(shared);
    return { kind: 'shared', poolName: ordered[0].poolGroup, limits: ordered, rawSet: new Set(ordered.map(x => x._orig || x)) };
  }
  return { kind: 'none', poolName: '', limits: [], rawSet: new Set() };
}
function uInternalGptHeading(gpt) {
  if (!gpt) return '';
  if (gpt.kind === 'shared') return uFill(U_STR.internalGptShared, { pool: gpt.poolName });
  if (gpt.kind === 'dedicated') return gpt.poolName && !/^gpt(?:\s+models)?$/i.test(gpt.poolName) ? U_STR.internalGpt + ' · ' + gpt.poolName : U_STR.internalGpt;
  return U_STR.internalGpt;
}
function uInternalGptBlockHtml(p, gpt, now) {
  if (!gpt) return '';
  const heading = uInternalGptHeading(gpt);
  if (gpt.kind === 'none' || !gpt.limits.length) {
    const emptyTxt = p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.internalGptNone;
    return '<div class="u-k-gpt" data-ugpt="none"><div class="u-gpt-hd"><span>' + safe(heading) + '</span><span class="u-gpt-none">' + safe(emptyTxt) + '</span></div></div>';
  }
  const bars = gpt.limits.map(l => {
    const winShort = uIsFiveHour(l) ? U_WIN_NAME.session : uIsWeekly(l) ? U_WIN_NAME.weekly : uWinLabel(l);
    return '<div class="u-gpt-item' + (uIsStale(l, now) ? ' stale' : '') + '" data-uwin="' + safe(l.window) + '">' + uLimitBarHtml(p, l, now, winShort) + '</div>';
  }).join('');
  return '<div class="u-k-gpt" data-ugpt="' + safe(gpt.kind) + '"><div class="u-gpt-hd"><span>' + safe(heading) + '</span></div><div class="u-gpt-bars">' + bars + '</div></div>';
}
function uTightestLimit(p, now = Date.now()) {
  // Always select from the provider's primary pool (both 5-hour and weekly) only; never promote extra/3p pools.
  const ls = uPrimaryLimits(p);
  if (!ls.length) return null;
  const early = l => !!(!uIsStale(l, now) && l.pace && l.pace.runsOut && Number.isFinite(l.pace.hoursLeft));
  const surge = l => uIsSurging(l, now);
  return [...ls].sort((a, b) => (Number(uIsExhausted(b, now)) - Number(uIsExhausted(a, now))) || (Number(early(b)) - Number(early(a))) || ((early(a) ? a.pace.hoursLeft : 9e9) - (early(b) ? b.pace.hoursLeft : 9e9)) || (Number(surge(b)) - Number(surge(a))) || (Number(uIsStale(a, now)) - Number(uIsStale(b, now))) || (a.left - b.left) || String(a.window || '').localeCompare(String(b.window || '')))[0];
}
function uEvenLeft(l, now) {
  const mins = l.minutes || U_WIN_MINUTES[l.window] || null;
  if (!mins || !Number.isFinite(l.resetsAt) || l.resetsAt <= now) return null;
  const total = mins * 60000, rem = l.resetsAt - now;
  if (rem <= 0 || rem > total) return null;
  return Math.max(0.5, Math.min(99.5, (rem / total) * 100));
}
// Pure reference calculation for agent details (never reuses uEvenLeft's clamped 0.5..99.5 marker coordinate).
function uEvenBudget(p, l, now) {
  if (!p || !l || p.unreadable || p.fetching || l.stale || l.notStarted) return null;
  if (typeof l.left !== 'number' || !Number.isFinite(l.left) || l.left < 0 || l.left > 100) return null;
  const mins = typeof l.minutes === 'number' && Number.isFinite(l.minutes) && l.minutes > 0 ? l.minutes : (U_FIXED_WIN_MINUTES[l.window] || 0);
  if (!mins || typeof l.resetsAt !== 'number' || !Number.isFinite(l.resetsAt) || l.resetsAt <= now) return null;
  const remH = (l.resetsAt - now) / 3600000, winH = mins / 60;
  if (remH <= 0 || remH > winH) return null;
  const evenLeft = (remH / winH) * 100;
  return { evenLeft, deltaPct: l.left - evenLeft, allowedPerHour: l.left / remH, remainingHours: remH, windowHours: winH };
}
function uFmtSignedPct(v) {
  const rounded = Math.round(v * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) return U_NF_DEC.format(0);
  const absTxt = U_NF_DEC.format(Math.abs(rounded));
  return (rounded < 0 ? '\u2212' : '+') + absTxt;
}
function uLimitGuideLineHtml(p, l, now) {
  if (prefsNow.paceGuide !== 'on') return '';
  const b = uEvenBudget(p, l, now);
  if (!b) return '';
  const rateTxt = b.allowedPerHour > 0 && b.allowedPerHour < 0.1
    ? '<' + U_NF_DEC.format(0.1)
    : U_NF_DEC.format(Math.round(b.allowedPerHour * 10) / 10);
  const usedMode = uUsedMode();
  const deltaVal = usedMode ? -b.deltaPct : b.deltaPct;
  const tpl = usedMode ? U_STR.evenGuideLineUsed : U_STR.evenGuideLine;
  return '<div class="u-dt-guide" data-uguide="1">' + safe(uFill(tpl, { delta: uFmtSignedPct(deltaVal), rate: rateTxt })) + '</div>';
}
function uLevelCls(left) { if (prefsNow.warningPercent && left <= prefsNow.warningPercent) return 'u-out'; return left <= 5 ? 'u-out' : left <= 20 ? 'u-low' : '' }

// Formats remaining and used percents symmetrically so left + used === 100 across the entire
// range without rounding tiny non-zero values (0.4%) to 0% or non-full values (99.6%) to 100%.
function uPctPair(left) {
  const n = Math.max(0, Math.min(100, Number(left) || 0));
  if (n <= 0) return [U_NF_INT.format(0), U_NF_INT.format(100)];
  if (n >= 100) return [U_NF_INT.format(100), U_NF_INT.format(0)];
  if (n < 1) {
    const d = Math.max(0.1, Math.round(n * 10) / 10);
    if (d >= 1) return [U_NF_INT.format(1), U_NF_INT.format(99)];
    return [U_NF_DEC.format(d), U_NF_DEC.format(Math.round((100 - d) * 10) / 10)];
  }
  if (n > 99) {
    const u = Math.max(0.1, Math.round((100 - n) * 10) / 10);
    if (u >= 1) return [U_NF_INT.format(99), U_NF_INT.format(1)];
    return [U_NF_DEC.format(Math.round((100 - u) * 10) / 10), U_NF_DEC.format(u)];
  }
  const l = Math.round(n);
  return [U_NF_INT.format(l), U_NF_INT.format(100 - l)];
}
const uFmtPct = left => uPctPair(left)[0];
const uFmtUsedPct = left => uPctPair(left)[1];
const uDispPctVal = left => uUsedMode() ? uFmtUsedPct(left) : uFmtPct(left);
const uDispPctLabel = left => uFill(uUsedMode() ? U_STR.pctUsed : U_STR.pctLeft, { pct: uDispPctVal(left) });
function uBarWidthPct(left) {
  const rawLeft = Math.max(0, Math.min(100, Number(left) || 0));
  const val = uUsedMode() ? Math.max(0, Math.min(100, 100 - rawLeft)) : rawLeft;
  if ((val > 0 && val < 1) || (val > 99 && val < 100)) return val.toFixed(1);
  return String(Math.round(val));
}
function uEvenMarkerPct(l, now) {
  const ev = uEvenLeft(l, now);
  if (ev == null) return null;
  return uUsedMode() ? Math.max(0.5, Math.min(99.5, 100 - ev)) : ev;
}
function uLimitBarHtml(p, l, now, labelOverride = '') {
  const rawLeft = Math.max(0, Math.min(100, Number(l.left) || 0));
  const cls = uLevelCls(rawLeft);
  const ev = uEvenMarkerPct(l, now);
  const c = uAgentColor(p.id);
  const lbl = labelOverride || uWinLabel(l);
  return '<div class="u-lt"><span>' + safe(lbl) + '</span><b class="' + cls + '">' + safe(uDispPctLabel(rawLeft)) + '</b></div>' +
    '<div class="u-pbar ' + cls + '" style="--c:' + c + '"><i style="width:' + uBarWidthPct(rawLeft) + '%"></i>' + (ev != null ? '<s style="left:' + ev.toFixed(1) + '%"></s>' : '') + '</div>';
}
function uMoneyBarHtml(p, m) {
  const c = uAgentColor(p.id);
  if (m.kind === 'credit' && m.limit > 0) {
    const pctLeft = Math.max(0, Math.min(100, (m.remaining / m.limit) * 100));
    const usedMode = uUsedMode();
    const pctBar = usedMode ? Math.max(0, Math.min(100, 100 - pctLeft)) : pctLeft;
    const cls = uLevelCls(Math.round(pctLeft));
    const leftTxt = usedMode
      ? uFill(U_STR.creditLeftEst, { left: uFmtMoney(m.remaining, m.currency), limit: uFmtMoney(m.limit, m.currency) })
      : uFill(U_STR.creditUsedEst, { used: uFmtMoney(m.used, m.currency), limit: uFmtMoney(m.limit, m.currency) });
    const rightTxt = usedMode
      ? uFill(U_STR.moneyUsed, { used: uFmtMoney(m.used, m.currency) })
      : uFill(U_STR.moneyLeft, { left: uFmtMoney(m.remaining, m.currency) });
    return '<div class="u-lt"><span>' + safe(leftTxt) + '</span><b class="' + cls + '">' + safe(rightTxt) + '</b></div>' +
      '<div class="u-pbar ' + cls + '" style="--c:' + c + '"><i style="width:' + pctBar.toFixed(1) + '%"></i></div>';
  }
  if (m.kind === 'balance') {
    const has = Number(m.remaining) > 0;
    const cls = has ? '' : 'u-out';
    return '<div class="u-lt"><span>' + safe(I18.t('ui.prepaidBalance')) + '</span><b class="' + cls + '">' + safe(uFill(U_STR.balanceLeft, { left: uFmtMoney(m.remaining, m.currency) })) + '</b></div>' +
      '<div class="u-pbar ' + cls + '" style="--c:' + c + '"><i style="width:' + (has ? '100%' : '0%') + '"></i></div>';
  }
  const used = Number(m.used) > 0;
  return '<div class="u-lt"><span>' + safe(I18.t('ui.apiSpend')) + (m.day ? ' · ' + safe(m.day) : '') + '</span><b>' + safe(uFill(U_STR.spendUsed, { used: uFmtMoney(m.used, m.currency) })) + '</b></div>' +
    '<div class="u-pbar" style="--c:' + c + '"><i style="width:' + (used ? '100%' : '0%') + '"></i></div>';
}

function uPaceCellHtml(p, t, now) {
  if (p.money && !t) {
    const reset = p.money.resetsAt ? uFill(U_STR.resetsAt, { when: formatMd(p.money.resetsAt) }) : '';
    const line1 = p.money.kind === 'credit' ? U_STR.creditNotPlan : U_STR.moneyNoPace;
    return '<span class="u-p1">' + safe(line1) + '</span>' + (reset ? '<span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(reset) + '</span>' : '');
  }
  if (!t) {
    if (p.fetching) return '<span class="u-p1 mut">' + safe(U_STR.loadingLimits) + '</span>';
    if (p.unreadable) {
      const asOf = p.readAt ? uFill(U_STR.asOfAgo, { ago: uSpanShort(p.readAt) }) : '';
      return '<span class="u-p1 mut">' + safe(p.reason || U_STR.couldNotRead) + '</span>' + (asOf ? '<span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(asOf) + '</span>' : '');
    }
    return '<span class="u-p1 mut"> </span>';
  }
  if (uIsStale(t, now) || p.unreadable) {
    const asOf = t.at ? uFill(U_STR.asOfAgo, { ago: uSpanShort(t.at) }) : '';
    const why = p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.staleReading;
    return '<span class="u-p1 mut">' + safe(why) + '</span>' + (asOf ? '<span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(asOf) + '</span>' : '');
  }
  if (uIsExhausted(t, now)) {
    const reset = Number.isFinite(t.resetsAt) && t.resetsAt > now ? uFill(U_STR.resetsIn, { dur: uDur((t.resetsAt - now) / 3600000) }) : '';
    return '<b class="u-p1 u-out">' + safe(U_STR.limitReached) + '</b>' + (reset ? '<span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(reset) + '</span>' : '');
  }
  if (uIsSurging(t, now)) {
    return '<b class="u-p1 u-low">' + safe(U_STR.risingFast) + '</b><span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(U_STR.risingFastDetail) + '</span>';
  }
  if (t.pace?.runsOut && Number.isFinite(t.pace.hoursLeft)) {
    const tpl = t.pace.basis === 'recent' ? U_STR.beforeResetRecentEst : U_STR.beforeResetEst;
    return '<b class="u-p1 u-low">' + safe(uFill(U_STR.outInAbout, { dur: uDur(t.pace.hoursLeft) })) + '</b><span class="u-p2 mut"><span class="u-nr"> · </span>' + safe(uFill(tpl, { dur: uDur(t.pace.beforeResetHours) })) + '</span>';
  }
  if (t.pace && !t.pace.runsOut && Number.isFinite(t.resetsAt) && t.resetsAt > now) {
    const hrs = (t.resetsAt - now) / 3600000;
    return '<span class="u-p1">' + safe(U_STR.lastsUntilReset) + '</span><span class="u-p2 mut"><span class="u-nr">, </span><span class="u-w">' + safe(uFill(U_STR.resetsIn, { dur: uDur(hrs) })) + '</span><span class="u-nr">' + safe(uFill(U_STR.resetsInShort, { dur: uDur(hrs) })) + '</span></span>';
  }
  if (t.notStarted) return '<span class="u-p1 mut">' + safe(U_STR.notStarted) + '</span>';
  if (Number.isFinite(t.resetsAt) && t.resetsAt > now) {
    return '<span class="u-p1 mut">' + safe(uFill(U_STR.resetsIn, { dur: uDur((t.resetsAt - now) / 3600000) })) + '</span>';
  }
  return '<span class="u-p1 mut"> </span>';
}

function uRunningText(run) {
  const c = run?.chats || 0, w = run?.workers || 0;
  if (!c && !w) return '';
  const cs = c > 0 ? I18.count('chatLow',c) : '';
  const ws = w > 0 ? I18.count('workerLow',w) : '';
  if (cs && ws) return uFill(U_STR.runningBoth, { chats: cs, workers: ws });
  return cs || ws;
}

function uAgentTokenTotal(p, agentMap, range) {
  const e = agentMap.get(p.id);
  if (e) return fresh(e.totalU);
  return U_TOKEN_AGENTS.has(p.id) ? 0 : null;
}

function uLimitPaceLineHtml(p, l, now) {
  if (uIsStale(l, now) || p.unreadable) {
    const why = p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.staleReading;
    return '<div class="u-dt-pace mut">' + safe(why) + '</div>';
  }
  if (uIsExhausted(l, now)) return '<div class="u-dt-pace u-out">' + safe(U_STR.limitReached) + '</div>';
  if (uIsSurging(l, now)) return '<div class="u-dt-pace u-low">' + safe(U_STR.risingFast + ' · ' + U_STR.risingFastDetail) + '</div>';
  if (l.pace?.runsOut && Number.isFinite(l.pace.hoursLeft)) {
    const tpl = l.pace.basis === 'recent' ? U_STR.beforeResetRecentEst : U_STR.beforeResetEst;
    return '<div class="u-dt-pace u-low">' + safe(uFill(U_STR.outInAbout, { dur: uDur(l.pace.hoursLeft) }) + ' · ' + uFill(tpl, { dur: uDur(l.pace.beforeResetHours) })) + '</div>';
  }
  if (l.pace && !l.pace.runsOut && Number.isFinite(l.resetsAt) && l.resetsAt > now) {
    return '<div class="u-dt-pace mut">' + safe(U_STR.lastsUntilReset) + '</div>';
  }
  return '';
}

function uAccountComparison(p, accounts) {
  if (!Array.isArray(accounts) || !accounts.length) return '';
  const now = Date.now();
  const stamp = at => formatTz(at, {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const row = l => {
    const observed = l.observed || !(l.expiresAt > now);
    const key = l.window;
    const name = U_WIN_NAME[key] || ((key === 'gemini-pro' ? 'Gemini Pro' : 'Gemini Flash') + ' · ' +
      (l.minutes === 300 ? U_WIN_NAME.session : U_WIN_NAME.weekly));
    const reset = l.resetsAt ? uFill(U_STR.resetsAt, {when:stamp(l.resetsAt)}) : '';
    const read = I18.t(observed ? 'usage.accountObserved' : 'usage.accountChecked', {when:stamp(l.at)});
    const pace = observed ? '' : uLimitPaceLineHtml({}, l, now);
    return '<div class="u-ac-limit' + (observed ? ' mut' : '') + '">' +
      '<div><span>' + safe(name) + '</span><b>' + safe(uDispPctLabel(l.left)) + '</b></div>' +
      '<small>' + safe([read, reset].filter(Boolean).join(' · ')) + '</small>' + pace + '</div>';
  };
  const card = a => '<section' + (a.active ? ' class="current"' : '') + '><strong>' +
    safe(a.number ? U_STR.detailAccount + ' #' + U_NF_INT.format(a.number) : I18.t('usage.accountDefault')) +
    (a.active ? ' · ' + safe(I18.t('usage.accountActive')) : '') + '</strong>' +
    (a.limits.length ? a.limits.map(row).join('') : '<p class="mut">' + safe(I18.t('usage.accountUnknown')) + '</p>') + '</section>';
  const id = 'u-compare-' + p.id;
  const open = document.getElementById(id)?.parentElement?.open !== false;
  return '<details class="u-compare"' + (open ? ' open' : '') + '><summary id="' + safe(id) + '">' +
    safe(I18.t('usage.accountCompare')) + '</summary><div>' + accounts.map(card).join('') + '</div></details>';
}

function uExpandDrawerHtml(p, agentMap, now, showHead = false) {
  const blocks = [];
  const renderLim = l => {
    const resetTxt = l.resetsAt && l.resetsAt > now
      ? uFill(U_STR.resetsIn, { dur: uDur((l.resetsAt - now) / 3600000) }) + ' (' + formatTz(l.resetsAt, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ')'
      : l.notStarted ? U_STR.notStarted : '';
    const lbl = uWinLabel(l) + (resetTxt ? ' · ' + resetTxt : '');
    return '<div class="u-dt-lim" data-upool="' + safe(uLimitPool(p, l)) + '">' + uLimitBarHtml(p, l, now, lbl) + uLimitPaceLineHtml(p, l, now) + uLimitGuideLineHtml(p, l, now) + '</div>';
  };
  if (p.limits.length) {
    const prim = uPrimaryLimits(p);
    const extra = uExtraLimits(p);
    const gpt = uInternalGptInfo(p);
    for (const l of prim) blocks.push(renderLim(l));
    if (gpt) {
      if (gpt.limits.length) {
        const subTitle = gpt.kind === 'shared' ? uFill(U_STR.internalGptShared, { pool: gpt.poolName }) : U_STR.internalGptSection;
        blocks.push('<div class="u-dt-sub" data-ugpt-sub="' + safe(gpt.kind) + '">' + safe(subTitle) + '</div>');
        for (const l of gpt.limits) blocks.push(renderLim(l._orig || l));
      } else {
        blocks.push('<div class="u-dt-note mut" data-ugpt="none">' + safe(U_STR.internalGpt + ' · ' + U_STR.internalGptNone) + '</div>');
      }
      const otherExtra = extra.filter(l => !gpt.rawSet.has(l));
      if (otherExtra.length) {
        blocks.push('<div class="u-dt-sub">' + safe(U_STR.extraPools) + '</div>');
        for (const l of otherExtra) blocks.push(renderLim(l));
      }
    } else if (extra.length) {
      blocks.push('<div class="u-dt-sub">' + safe(U_STR.extraPools) + '</div>');
      for (const l of extra) blocks.push(renderLim(l));
    }
  } else if (p.id === 'antigravity') {
    const emptyTxt = p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.internalGptNone;
    blocks.push('<div class="u-dt-note mut" data-ugpt="none">' + safe(U_STR.internalGpt + ' · ' + emptyTxt) + '</div>');
  }
  if (p.money) blocks.push('<div class="u-dt-lim">' + uMoneyBarHtml(p, p.money) + '</div>');
  const leftSide = blocks.length
    ? blocks.join('')
    : '<p class="mut">' + safe(p.fetching ? U_STR.loadingLimits : p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.noLimitsReported) + '</p>';

  const accounts = !orca.web && !usageRefreshing && !usageError && usageData?.comparisons?.[p.id];
  const accTxt = Array.isArray(accounts) ? uFill(U_STR.manyAccountsUnk, {count:U_NF_INT.format(accounts.length)})
    : !p.accounts ? U_STR.oneAccount
    : p.accounts.count <= 1 ? U_STR.oneAccount
    : p.accounts.active > 0 ? uFill(U_STR.manyAccounts, { count: U_NF_INT.format(p.accounts.count), active: U_NF_INT.format(p.accounts.active) })
    : uFill(U_STR.manyAccountsUnk, { count: U_NF_INT.format(p.accounts.count) });
  const ageTxt = p.readAt ? uSpanShort(p.readAt) : '';
  const srcTpl = p.source === 'agy' ? U_STR.readByAgy : p.source === 'orca+agy' ? U_STR.readByBoth : p.source === 'opencode' ? U_STR.readByOpencode : U_STR.readByOrca;
  const readTxt = ageTxt ? uFill(srcTpl, { ago: ageTxt }) : '–';
  const credits = p.id === 'codex' && !orca.web && !p.unreadable && !p.fetching &&
    !usageRefreshing && !usageError && usageData?.codexCredits;
  const value = credits && credits.expiresAt > Date.now()
    ? credits.unlimited === true ? I18.t('usage.codexUnlimited')
      : Number.isFinite(credits.balance) && credits.balance >= 0
        ? I18.number(credits.balance, { maximumSignificantDigits: 15 }) : ''
    : '';
  const agEntry = agentMap.get(p.id);
  const modelsUsed = agEntry?.models?.length ? agEntry.models.map(m => modelLabel(m.id)).join(', ') : '';
  const tokReadTxt = U_TOKEN_AGENTS.has(p.id) ? U_STR.tokensFromFiles : U_STR.tokensNotCounted;
  const planDetTxt = uPlanDetailText(p);
  const planEdHtml = uPlanEditorHtml(p);
  const headSub = p.plan
    ? '<span class="mut"> · ' + safe(p.plan) + (p.planSource === 'custom' ? '<em class="u-plan-tag">' + safe(U_STR.planCustomTag) + '</em>' : '') + '</span>'
    : p.planSource === 'custom' ? '<span class="mut"> · ' + safe(U_STR.planCustomLocalOnly) + '</span>'
    : p.planReason ? '<span class="mut"> · ' + safe(uPlanReasonShort(p.planReason)) + '</span>' : '';
  const headHtml = showHead
    ? '<div class="u-dt-hd">' + uAgentMark(p.id, p.name, true) + '<b>' + safe(p.name) + '</b>' + headSub + '</div>'
    : '';

  return '<div class="u-dt" data-uexp-body="' + safe(p.id) + '">' + headHtml + '<div>' + leftSide + '</div><dl>' +
    '<dt>' + safe(U_STR.detailAccount) + '</dt><dd>' + safe(accTxt) + '</dd>' +
    (planDetTxt || planEdHtml ? '<dt>' + safe(U_STR.detailPlan) + '</dt><dd class="u-plan-dd"><span data-uplan-detail="' + safe(p.planSource || 'none') + '">' + safe(planDetTxt) + '</span>' + planEdHtml + '</dd>' : '') +
    (value ? '<dt>' + safe(I18.t('usage.codexCredits')) + '</dt><dd>' + safe(value) + '</dd>' : '') +
    '<dt>' + safe(U_STR.detailLimitsRead) + '</dt><dd>' + safe(readTxt) + '</dd>' +
    '<dt>' + safe(U_STR.detailTokensRead) + '</dt><dd>' + safe(tokReadTxt) + '</dd>' +
    (modelsUsed ? '<dt>' + safe(U_STR.detailModelsUsed) + '</dt><dd>' + safe(modelsUsed) + '</dd>' : '') +
    (p.unreadable ? '<dt>' + safe(U_STR.detailStatus) + '</dt><dd class="u-low">' + safe(p.reason || U_STR.couldNotRead) + '</dd>' : '') +
    '</dl>' + (value ? '<p class="u-local-help mut">' + safe(I18.t('usage.codexCreditsDetail')) + '</p>' : '') +
    uAccountComparison(p, accounts) + '</div>';
}

function uSummaryHtml(providers, now) {
  if (providers.length < 2) return '';
  // Primary summary cards (Runs out first, Limit reached, Most room now) track primary-pool limits only;
  // separate extra/3p pools stay visible in Other limits, Drawer and Timeline without hijacking primary status.
  const primaryLimits = providers.flatMap(p => uPrimaryLimits(p).map(l => ({ p, l })));
  const freshLimits = primaryLimits.filter(x => !x.p.unreadable && !uIsStale(x.l, now));
  const hasExtraOnly = providers.some(p => !p.unreadable && !p.fetching && uPrimaryLimits(p).length === 0 && uExtraLimits(p).length > 0);
  const staleOrUnreadable = primaryLimits.some(x => uIsStale(x.l, now)) || providers.some(p => p.unreadable || p.fetching);
  const exhausted = freshLimits.filter(x => uIsExhausted(x.l, now)).sort((a, b) => (a.l.resetsAt || Infinity) - (b.l.resetsAt || Infinity))[0];
  const firstOut = freshLimits.filter(x => !uIsExhausted(x.l, now) && x.l.pace?.runsOut && Number.isFinite(x.l.pace.hoursLeft)).sort((a, b) => a.l.pace.hoursLeft - b.l.pace.hoursLeft)[0];
  const firstSurge = freshLimits.filter(x => !uIsExhausted(x.l, now) && uIsSurging(x.l, now)).sort((a, b) => a.l.left - b.l.left)[0];
  const hasKnownPace = freshLimits.some(x => x.l.pace && !x.l.pace.runsOut);
  const hasUnknownPace = staleOrUnreadable || hasExtraOnly || freshLimits.some(x => !x.l.pace);
  const allLastKnown = freshLimits.length > 0 && !hasUnknownPace && freshLimits.every(x => x.l.pace && !x.l.pace.runsOut);
  const roomLimitsOf = p => uPrimaryLimits(p).filter(l => !uIsStale(l, now));
  const withLimits = providers.filter(p => roomLimitsOf(p).length > 0 && !p.unreadable && !p.fetching);
  const room = withLimits.sort((a, b) => {
    const af = roomLimitsOf(a), bf = roomLimitsOf(b);
    return Math.min(...bf.map(l => l.left)) - Math.min(...af.map(l => l.left));
  })[0];

  const usedMode = uUsedMode();
  let leftCard;
  if (exhausted) {
    const hasReset = Number.isFinite(exhausted.l.resetsAt) && exhausted.l.resetsAt > now;
    leftCard = '<div class="u-say-card"><small>' + safe(U_STR.limitReached) + '</small><b class="u-out">' + safe(exhausted.p.name + ' · ' + uWinLabel(exhausted.l)) + '</b><p>' +
      safe(hasReset ? uFill(usedMode ? U_STR.limitReachedSubUsed : U_STR.limitReachedSub, { reset: uDur((exhausted.l.resetsAt - now) / 3600000) }) : (usedMode ? U_STR.limitReachedNoResetUsed : U_STR.limitReachedNoReset)) + '</p></div>';
  } else if (firstOut) {
    const tpl = firstOut.l.pace?.basis === 'recent'
      ? (usedMode ? U_STR.runsOutRecentSubUsed : U_STR.runsOutRecentSub)
      : (usedMode ? U_STR.runsOutSubUsed : U_STR.runsOutSub);
    leftCard = '<div class="u-say-card"><small>' + safe(U_STR.runsOutFirst) + '</small><b>' + safe(firstOut.p.name + ' · ' + uWinLabel(firstOut.l)) + '</b><p>' +
      safe(uFill(tpl, { pct: uDispPctVal(firstOut.l.left), left: uDur(firstOut.l.pace.hoursLeft), before: uDur(firstOut.l.pace.beforeResetHours) })) + '</p></div>';
  } else if (firstSurge) {
    const hasReset = Number.isFinite(firstSurge.l.resetsAt) && firstSurge.l.resetsAt > now;
    leftCard = '<div class="u-say-card"><small>' + safe(U_STR.risingFast) + '</small><b class="u-low">' + safe(firstSurge.p.name + ' · ' + uWinLabel(firstSurge.l)) + '</b><p>' +
      safe(hasReset ? uFill(usedMode ? U_STR.risingFastSubUsed : U_STR.risingFastSub, { pct: uDispPctVal(firstSurge.l.left), reset: uDur((firstSurge.l.resetsAt - now) / 3600000) }) : U_STR.risingFastDetail) + '</p></div>';
  } else if (allLastKnown) {
    leftCard = '<div class="u-say-card"><small>' + safe(U_STR.runsOutFirst) + '</small><b>' + safe(U_STR.nothingRunsOut) + '</b><p>' + safe(U_STR.nothingRunsOutSub) + '</p></div>';
  } else {
    const sub = staleOrUnreadable ? U_STR.paceUnknownStaleSub : (hasKnownPace ? U_STR.paceUnknownMixedSub : U_STR.paceUnknownNoneSub);
    leftCard = '<div class="u-say-card"><small>' + safe(U_STR.runsOutFirst) + '</small><b>' + safe(U_STR.paceUnknownTitle) + '</b><p>' + safe(sub) + '</p></div>';
  }

  let rightCard = '';
  if (room) {
    const freshRoom = roomLimitsOf(room);
    const minRaw = Math.min(...freshRoom.map(l => l.left));
    const tLim = freshRoom.find(l => l.left === minRaw) || freshRoom[0];
    const hasReset = Number.isFinite(tLim?.resetsAt) && tLim.resetsAt > now;
    rightCard = '<div class="u-say-card"><small>' + safe(U_STR.mostRoomNow) + '</small><b>' + safe(room.name) + '</b><p>' +
      safe(hasReset ? uFill(usedMode ? U_STR.mostRoomSubUsed : U_STR.mostRoomSub, { pct: uDispPctVal(minRaw), reset: uDur((tLim.resetsAt - now) / 3600000) }) : uFill(usedMode ? U_STR.mostRoomNoResetUsed : U_STR.mostRoomNoReset, { pct: uDispPctVal(minRaw) })) + '</p></div>';
  } else if (primaryLimits.length || hasExtraOnly) {
    rightCard = '<div class="u-say-card"><small>' + safe(U_STR.mostRoomNow) + '</small><b class="mut">' + safe(U_STR.couldNotRead) + '</b><p>' +
      safe(U_STR.mostRoomStaleSub) + '</p></div>';
  }
  return '<div class="u-say">' + leftCard + rightCard + '</div>';
}

function uUnconnectedHtml(unconnected) {
  if (!Array.isArray(unconnected) || !unconnected.length) return '';
  const line = unconnected.length === 1 ? U_STR.moreAgentsOne : uFill(U_STR.moreAgentsMany, { n: U_NF_INT.format(unconnected.length) });
  const pills = uShowUnconnected
    ? '<div class="u-unconn">' + unconnected.map(a => '<span>' + uAgentMark(a.id, a.name, true) + safe(a.name) + '</span>').join('') + '</div>'
    : '';
  return '<div class="u-ft">' + safe(line) + '<button type="button" data-uwhich="1" aria-expanded="' + uShowUnconnected + '">' + safe(uShowUnconnected ? U_STR.hideList : U_STR.whichOnes) + '</button>' + pills + '</div>';
}

function uRenderTable(providers, unconnected, agentMap, range, only, now) {
  if (!providers.length) {
    return '<p class="u-empty">' + safe(U_STR.zeroConnected) + '</p>' + uUnconnectedHtml(unconnected);
  }
  const h24 = range === '24h';
  const rows = providers.map(p => {
    const t = uTightestLimit(p, now);
    const shownPrimary = uCollapsedPrimaryLimits(p, now);
    const gpt = uInternalGptInfo(p);
    const shownSet = new Set(shownPrimary);
    if (gpt) for (const gl of gpt.rawSet) shownSet.add(gl);
    const others = (p.limits || []).filter(l => !shownSet.has(l));
    const runTxt = uRunningText(p.running);
    const tokVal = only ? null : uAgentTokenTotal(p, agentMap, range);
    const open = uExpandedAgents.has(p.id);
    const hasExtraOnly = !t && uExtraLimits(p).length > 0;
    const limHtml = shownPrimary.length
      ? shownPrimary.map(l => '<div class="u-lim-item' + (uIsStale(l, now) ? ' stale' : '') + '" data-uwin="' + safe(l.window) + '">' + uLimitBarHtml(p, l, now) + '</div>').join('')
      : p.money ? '<div class="u-lim-item">' + uMoneyBarHtml(p, p.money) + '</div>'
      : '<div class="u-lim-item"><div class="u-lt"><span>' + safe(p.fetching ? U_STR.loadingLimits : p.unreadable ? (p.reason || U_STR.couldNotRead) : hasExtraOnly ? U_STR.primaryLimitMissing : U_STR.noLimitsReported) + '</span></div><div class="u-pbar" style="--c:' + uAgentColor(p.id) + '"><i style="width:0%"></i></div></div>';
    const otherLines = others.map(l => {
      const lbl = uWinLabel(l).replace(/ models\b/i, '');
      const rawLeft = Math.max(0, Math.min(100, Number(l.left) || 0));
      const cls = uIsStale(l, now) ? '' : uLevelCls(rawLeft);
      return safe(lbl) + ' <b' + (cls ? ' class="' + cls + '"' : '') + '>' + safe(uDispPctVal(rawLeft)) + '%</b>';
    });
    if (t && p.money) {
      const m = p.money;
      const mVal = m.kind === 'credit' && m.limit > 0
        ? (uUsedMode() ? uFill(U_STR.moneyUsed, { used: uFmtMoney(m.used, m.currency) }) : uFill(U_STR.moneyLeft, { left: uFmtMoney(m.remaining, m.currency) }))
        : m.kind === 'balance' ? uFill(U_STR.balanceLeft, { left: uFmtMoney(m.remaining, m.currency) })
        : uFill(U_STR.spendUsed, { used: uFmtMoney(m.used, m.currency) });
      otherLines.push(safe(I18.t('ui.balance')) + ' <b>' + safe(mVal) + '</b>');
    }
    const otherHtml = otherLines.slice(0, 2).map((ln, idx) => {
      const extra = idx === 1 && otherLines.length > 2 ? ' · +' + U_NF_INT.format(otherLines.length - 2) : '';
      return '<div class="u-o-ln">' + ln + extra + '</div>';
    }).join('');
    const tokCell = only ? ''
      : tokVal === null ? '<span class="mut" title="' + safe(U_STR.noTokensTip) + '">–</span>'
      : safe(tok(tokVal));
    const gptHtml = uInternalGptBlockHtml(p, gpt, now);
    const rowStale = p.unreadable || (shownPrimary.length > 0 && shownPrimary.every(l => uIsStale(l, now))) || (!shownPrimary.length && !!t && uIsStale(t, now));
    return '<div class="u-r-wrap" data-uagent="' + safe(p.id) + '">' +
      '<button type="button" class="u-r' + (rowStale ? ' stale' : '') + '" data-uexpand="' + safe(p.id) + '" aria-expanded="' + open + '">' +
      '<div class="u-ag-cell">' + uAgentMark(p.id, p.name) + '<b>' + safe(p.name) + '</b>' + uPlanSubHtml(p) + '</div>' +
      '<div class="u-k-l">' + limHtml + '</div>' +
      '<div class="u-k-p">' + uPaceCellHtml(p, t, now) + '</div>' +
      '<div class="u-k-o mut">' + otherHtml + '</div>' +
      '<div class="u-k-r' + (runTxt ? '' : ' mut') + '">' + (runTxt ? '<i class="u-rdot" aria-hidden="true"></i>' + safe(runTxt) : safe(U_STR.idle)) + '</div>' +
      '<div class="u-k-v">' + tokCell + '</div>' +
      gptHtml +
      '</button>' + (open ? uExpandDrawerHtml(p, agentMap, now) : '') + '</div>';
  }).join('');

  return uSummaryHtml(providers, now) +
    '<div class="u-tb" data-uview-panel="table">' +
    '<div class="u-r th"><span>' + safe(U_STR.colAgent) + '</span><span>' + safe(U_STR.colLimits) + '</span><span>' + safe(U_STR.colPace) + '</span><span class="u-k-o">' + safe(U_STR.colOther) + '</span><span>' + safe(U_STR.colRunning) + '</span><span class="u-k-v">' + safe(only ? '' : h24 ? U_STR.col24h : U_STR.col7d) + '</span></div>' +
    rows + '</div>' +
    '<div class="u-ft">' + safe(uUsedMode() ? U_STR.evenMarkNoteUsed : U_STR.evenMarkNote) + '</div>' +
    uUnconnectedHtml(unconnected);
}

function uRenderTimeline(providers, unconnected, agentMap, range, only, now, narrow) {
  if (!providers.length) {
    return '<p class="u-empty">' + safe(U_STR.zeroConnected) + '</p>' + uUnconnectedHtml(unconnected);
  }
  const H = 168, xPct = h => Math.max(0, Math.min(100, (h / H) * 100));
  const tiles = '<div class="u-tiles">' + providers.map(p => {
    const runTxt = uRunningText(p.running);
    const tokVal = only ? null : uAgentTokenTotal(p, agentMap, range);
    const open = uExpandedAgents.has(p.id);
    const tokLine = only ? '' : (tokVal === null ? U_STR.noTokensShort : uFill(U_STR.tokensCount, { n: tok(tokVal) }));
    const tileStale = p.unreadable || (p.limits?.length > 0 && p.limits.every(l => uIsStale(l, now)));
    return '<button type="button" class="u-tile' + (tileStale ? ' stale' : '') + '" data-uexpand="' + safe(p.id) + '" aria-expanded="' + open + '">' +
      '<div class="u-tile-h">' + uAgentMark(p.id, p.name) + '<b>' + safe(p.name) + '</b></div>' +
      uPlanTileHtml(p) +
      '<div>' + safe(runTxt || U_STR.idle) + '</div>' +
      (tokLine ? '<div class="u-tile-s">' + safe(tokLine) + '</div>' : '') +
      '</button>';
  }).join('') + '</div>';

  const expandedDrawers = providers.filter(p => uExpandedAgents.has(p.id)).map(p =>
    '<div class="u-tb" style="margin-top:0;margin-bottom:10px">' + uExpandDrawerHtml(p, agentMap, now, true) + '</div>'
  ).join('');

  const allLanes = providers.flatMap(p => (p.limits || []).map(l => ({ p, l, extra: uLimitPool(p, l) === 'extra' })));
  const isFresh = (p, l) => !p.unreadable && !uIsStale(l, now);
  const early = (p, l) => isFresh(p, l) && !!(l.pace?.runsOut && Number.isFinite(l.pace.hoursLeft));
  const surging = (p, l) => isFresh(p, l) && uIsSurging(l, now);
  const laneTier = x => {
    const fresh = isFresh(x.p, x.l);
    const ex = fresh && uIsExhausted(x.l, now);
    const ea = early(x.p, x.l);
    const sg = surging(x.p, x.l);
    if (!x.extra) {
      if (ex) return 0;
      if (ea) return 1;
      if (sg) return 2;
      return fresh ? 6 : 8;
    }
    if (ex) return 3;
    if (ea) return 4;
    if (sg) return 5;
    return fresh ? 7 : 9;
  };
  allLanes.sort((a, b) => {
    const diff = laneTier(a) - laneTier(b);
    if (diff) return diff;
    const ea = early(a.p, a.l), eb = early(b.p, b.l);
    const ta = ea ? a.l.pace.hoursLeft : (a.l.resetsAt && a.l.resetsAt > now ? (a.l.resetsAt - now) / 3600000 : 9e9);
    const tb = eb ? b.l.pace.hoursLeft : (b.l.resetsAt && b.l.resetsAt > now ? (b.l.resetsAt - now) / 3600000 : 9e9);
    return ta - tb || a.l.left - b.l.left;
  });

  const ticks = narrow
    ? [U_STR.timelineNow, '', uFill(U_STR.timelineDayShort, { n: 2 }), '', uFill(U_STR.timelineDayShort, { n: 4 }), '', uFill(U_STR.timelineDayShort, { n: 6 })]
    : [U_STR.timelineNow, U_STR.timelineDay1, uFill(U_STR.timelineDayN, { n: 2 }), uFill(U_STR.timelineDayN, { n: 3 }), uFill(U_STR.timelineDayN, { n: 4 }), uFill(U_STR.timelineDayN, { n: 5 }), U_STR.timelineDay6];
  const axisHtml = '<div class="u-ln ax"><span>' + safe(narrow ? '' : U_STR.timelineLimitCol) + '</span><span class="u-lane">' +
    ticks.map((t, i) => t ? '<span style="left:' + (i * 100 / 7).toFixed(2) + '%">' + safe(t) + '</span>' : '').join('') +
    '</span><span></span></div>';

  const usedMode = uUsedMode();
  const laneRows = allLanes.map(({ p, l }) => {
    const c = uAgentColor(p.id);
    const rawLeft = Math.max(0, Math.min(100, Number(l.left) || 0));
    const dispTxt = uDispPctVal(rawLeft);
    const resetH = Number.isFinite(l.resetsAt) && l.resetsAt > now ? (l.resetsAt - now) / 3600000 : null;
    const stale = uIsStale(l, now) || p.unreadable;
    const isEx = !stale && uIsExhausted(l, now);
    const isSurge = !isEx && surging(p, l);
    const hasPace = !stale && !!l.pace && !isSurge;
    const isOut = !isEx && early(p, l);
    let track = '';
    if (isEx && resetH != null) {
      track += '<u style="left:0%;width:' + xPct(resetH).toFixed(2) + '%"></u>';
    } else if (hasPace && resetH != null) {
      const endH = isOut ? l.pace.hoursLeft : resetH;
      track += '<i style="width:' + xPct(endH).toFixed(2) + '%"></i>';
      if (isOut) track += '<u style="left:' + xPct(endH).toFixed(2) + '%;width:' + Math.max(0, xPct(resetH) - xPct(endH)).toFixed(2) + '%"></u>';
    }
    if (resetH != null && resetH <= H) track += '<s style="left:' + xPct(resetH).toFixed(2) + '%"></s>';
    // When stale, surging, or pace is unknown: never claim lasts or exact ETA; show surge or % + reset info only.
    const endTxt = stale
      ? '<span class="mut">' + safe(p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.staleReading) + ' · ' + safe(uFill(usedMode ? U_STR.timelinePctOnlyUsed : U_STR.timelinePctOnly, { pct: dispTxt })) + '</span>'
      : isEx
      ? '<b class="u-out">' + safe(usedMode ? U_STR.timelineOutNowUsed : U_STR.timelineOutNow) + '</b>'
      : isOut
      ? '<b class="u-low">' + safe(uFill(usedMode ? U_STR.timelineOutShortUsed : U_STR.timelineOutShort, { dur: uDur(l.pace.hoursLeft), pct: dispTxt })) + '</b>'
      : isSurge
      ? '<b class="u-low">' + safe(uFill(usedMode ? U_STR.timelineRisingFastUsed : U_STR.timelineRisingFast, { pct: dispTxt })) + '</b>'
      : hasPace
        ? '<span class="mut">' + safe(uFill(usedMode ? U_STR.timelineLastsShortUsed : U_STR.timelineLastsShort, { pct: dispTxt })) + '</span>'
        : resetH != null
          ? '<span class="' + uLevelCls(rawLeft) + '">' + safe(uFill(usedMode ? U_STR.timelinePctResetUsed : U_STR.timelinePctReset, { pct: dispTxt, reset: uDur(resetH) })) + '</span>'
          : '<span class="' + uLevelCls(rawLeft) + '">' + safe(uFill(usedMode ? U_STR.timelinePctOnlyUsed : U_STR.timelinePctOnly, { pct: dispTxt })) + '</span>';
    const winShort = uWinLabel(l).replace(/ models\b/i, '');
    return '<div class="u-ln' + (stale ? ' stale' : '') + '" data-ulane="' + safe(p.id + ':' + l.window) + '">' +
      '<span class="u-nm">' + uAgentMark(p.id, p.name, true) + '<b>' + safe(p.name) + '</b><span class="mut">' + safe(winShort) + '</span></span>' +
      '<span class="u-lane" style="--c:' + c + '">' + track + '</span>' +
      '<span class="u-ln-end">' + endTxt + '</span></div>';
  }).join('');

  const moneyRows = providers.filter(p => p.money).map(p => {
    const m = p.money;
    const endTxt = m.kind === 'credit' && m.limit > 0
      ? (usedMode ? uFill(U_STR.moneyOfUsed, { used: uFmtMoney(m.used, m.currency), limit: uFmtMoney(m.limit, m.currency) })
        : uFill(U_STR.moneyOfLeft, { left: uFmtMoney(m.remaining, m.currency), limit: uFmtMoney(m.limit, m.currency) }))
      : m.kind === 'balance' ? uFill(U_STR.balanceLeft, { left: uFmtMoney(m.remaining, m.currency) })
      : uFill(U_STR.spendUsed, { used: uFmtMoney(m.used, m.currency) });
    return '<div class="u-ln' + (p.unreadable ? ' stale' : '') + '" data-ulane="' + safe(p.id + ':money') + '">' +
      '<span class="u-nm">' + uAgentMark(p.id, p.name, true) + '<b>' + safe(p.name) + '</b><span class="mut">' + safe(I18.t('ui.apiCredit')) + '</span></span>' +
      '<span class="mut">' + safe(narrow ? '' : U_STR.moneyNoPace) + '</span>' +
      '<span class="u-ln-end">' + safe(endTxt) + '</span></div>';
  }).join('');

  const unreadableRows = providers.filter(p => !p.limits.length && !p.money).map(p =>
    '<div class="u-ln' + (p.fetching ? '' : ' stale') + '" data-ulane="' + safe(p.id + ':none') + '">' +
      '<span class="u-nm">' + uAgentMark(p.id, p.name, true) + '<b>' + safe(p.name) + '</b></span>' +
      '<span class="mut">' + safe(p.fetching ? U_STR.loadingLimits : p.unreadable ? (p.reason || U_STR.couldNotRead) : U_STR.noLimitsReported) + '</span>' +
      '<span class="u-ln-end mut">–</span></div>'
  ).join('');

  const missingGptRows = providers.filter(p => p.id === 'antigravity' && p.limits.length > 0 && uInternalGptInfo(p)?.kind === 'none').map(p =>
    '<div class="u-ln" data-ulane="antigravity:gpt-none" data-ugpt="none">' +
      '<span class="u-nm">' + uAgentMark(p.id, p.name, true) + '<b>' + safe(p.name) + '</b><span class="mut">' + safe(U_STR.internalGpt) + '</span></span>' +
      '<span class="mut">' + safe(U_STR.internalGptNone) + '</span>' +
      '<span class="u-ln-end mut">–</span></div>'
  ).join('');

  return tiles + expandedDrawers +
    '<div class="u-tb" data-uview-panel="timeline">' + axisHtml + laneRows + missingGptRows + moneyRows + unreadableRows + '</div>' +
    '<div class="u-ft">' + safe(U_STR.timelineNote) + '</div>' +
    uUnconnectedHtml(unconnected);
}

function chartSvg(d, range, agentSeries, W) {
  const h24 = range === '24h', n = h24 ? 24 : 7, H = 168, L = 40, R = h24 ? 10 : 4, T = 8, B = 22, pw = Math.max(60, W - L - R), ph = H - T - B, slot = pw / n, bw = Math.max(2, Math.min(h24 ? 18 : 44, slot * (h24 ? .72 : .56)));
  const now = Number.isFinite(d.at) ? d.at : Date.now();
  const from24h = Number.isFinite(d.from24h) ? d.from24h : now - 86400000;
  const hour0 = Number.isFinite(d.hour0) ? d.hour0 : Math.floor(now / 3600000) * 3600000 - 23 * 3600000;
  const from7d = Number.isFinite(d.from7d) ? d.from7d : now - 7 * 86400000;
  const todayDay = tzParts(now).day;
  const tot = Array.from({ length: n }, (_, i) => agentSeries.reduce((s, a) => s + fresh(a.slots[i]), 0));
  const peak = Math.max(0, ...tot), max = niceMax(peak);
  const y = v => T + ph - (v / max) * ph;
  let g = '';
  for (const v of [0, max / 2, max]) {
    g += '<line class="' + (v ? 'gl' : 'bl') + '" x1="' + L + '" x2="' + (L + pw) + '" y1="' + Math.round(y(v)) + '.5" y2="' + Math.round(y(v)) + '.5"/><text class="ax" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + tok(v) + '</text>';
  }
  for (let i = 0; i < n; i++) {
    const x = L + slot * i + (slot - bw) / 2;
    let acc = 0, when = '';
    if (h24) {
      const bStart = hour0 + i * 3600000, bEnd = bStart + 3600000;
      const sStart = i === 0 && from24h < bStart ? from24h : bStart;
      const sEnd = i === n - 1 && now > bStart ? now : bEnd;
      const sp = tzParts(sStart), ep = tzParts(sEnd);
      const endIsMidnight = i < n - 1 && ep.h === 0 && ep.mi === 0;
      const endHm = endIsMidnight && prefsNow.clock !== '12h' ? '24:00' : formatHm(sEnd);
      const crossDay = !endIsMidnight && sp.day !== ep.day;
      const z1 = tzLabel(sStart), z2 = tzLabel(sEnd);
      when = crossDay ? (formatMdHm(sStart) + (z1 !== z2 ? ' ' + z1 : '') + '–' + formatMdHm(sEnd) + ' ' + z2) : ((sp.day < todayDay ? formatMd(sStart) + ' ' : '') + formatHm(sStart) + (z1 !== z2 ? ' ' + z1 : '') + '–' + endHm + ' ' + z2);
    } else {
      const sStart = from7d + i * 86400000, sEnd = i === n - 1 ? now : from7d + (i + 1) * 86400000;
      const z1 = tzLabel(sStart), z2 = tzLabel(sEnd);
      when = formatMdHm(sStart) + (z1 !== z2 ? ' ' + z1 : '') + ' – ' + formatMdHm(sEnd) + ' ' + z2;
    }
    for (const a of agentSeries) {
      const agName = uAgentDisplayName(a.id);
      a.models.forEach((m, mi) => {
        const u = m.slots[i];
        const v = fresh(u);
        if (!v) return;
        const h = (v / max) * ph;
        g += '<rect class="b" x="' + x.toFixed(1) + '" y="' + (y(acc) - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(.5, h).toFixed(1) + '" style="fill:' + uAgentShade(a.id, mi) + '"><title>' + safe(when + ' · ' + agName + ' · ' + modelLabel(m.id) + ': ' + tok(v) + ' (' + uKinds(u) + ')') + '</title></rect>';
        acc += v;
      });
    }
    if (h24) {
      if (i % 6 === 0) g += '<text class="ax" x="' + (L + slot * i + slot / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + window.BotState.formatHour(hour0 + i * 3600000) + '</text>';
      else if (i === n - 1) g += '<text class="ax now" x="' + (L + slot * i + slot / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + safe(U_STR.timelineNow) + '</text>';
    } else {
      const isLast = i === n - 1, endMs = from7d + (i + 1) * 86400000, lbl = isLast ? I18.t('work.list.now') : slot < 44 ? formatMdShort(endMs) : formatMd(endMs);
      g += '<text class="ax' + (isLast ? ' now' : '') + '" x="' + (L + slot * i + slot / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + lbl + '</text>';
    }
  }
  return '<svg class="u-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + safe(I18.t(h24?'usage.hourly':'usage.daily',{n:tok(peak)})) + '">' + g + '</svg>';
}

function legendHtml(agentSeries) {
  if (!agentSeries.length) return '';
  const cols = agentSeries.map(a => {
    const name = uAgentDisplayName(a.id);
    const shown = a.models.slice(0, 3);
    const extra = a.models.length - shown.length;
    return '<div class="u-leg-col" data-prov="' + safe(a.id) + '">' +
      '<div class="u-leg-h">' + uAgentMark(a.id, name, true) + '<span>' + safe(name) + '</span><span class="u-leg-h-v">' + safe(tok(fresh(a.totalU))) + '</span></div>' +
      '<div class="u-leg-rows" role="list">' +
      shown.map((m, mi) => '<div class="u-leg-row" role="listitem" title="' + safe(name + ' · ' + modelLabel(m.id) + ': ' + uKinds(m.u)) + '">' +
        '<i class="u-leg-sw" style="background:' + uAgentShade(a.id, mi) + '" aria-hidden="true"></i><span class="u-leg-n">' + safe(modelLabel(m.id)) + '</span><span class="u-leg-v">' + safe(tok(fresh(m.u))) + '</span></div>').join('') +
      (extra > 0 ? '<div class="u-leg-more">' + safe(uFill(U_STR.moreCount, { n: U_NF_INT.format(extra) })) + '</div>' : '') +
      '</div></div>';
  });
  const n = cols.length;
  return '<div class="u-legend-grid" style="--lcols:' + Math.min(n, 3) + ';--lcols-2:' + Math.min(n, 2) + '">' + cols.join('') + '</div>';
}

function splitHtml(t) {
  const items = [
    [U_STR.kindInput, t[0], false, I18.t('ui.inputTokensCountedInTheBars')],
    [U_STR.kindOutput, t[1], false, I18.t('ui.outputTokensCountedInTheBars')],
    [U_STR.kindCacheWrite, t[3], false, I18.t('ui.cacheCreationTokensCountedInTheBars')],
    [U_STR.kindCacheRead, t[2], true, I18.t('ui.cacheReadNotCountedInTheBars')]
  ];
  return '<div class="u-split" role="list" aria-label="' + safe(I18.t('ui.tokensByKind')) + '">' + items.map(([l, v, mut, tip]) =>
    '<div class="u-sk' + (mut ? ' u-sk-mut' : '') + '" role="listitem" title="' + safe(tip) + '"><span class="u-sk-l">' + safe(l) + '</span><b class="u-sk-v">' + safe(tok(v)) + '</b></div>').join('') + '</div>';
}

function uBotDetailHtml(botId, botDisplayName) {
  if (uBotDetailLoading) {
    return '<div class="u-bdet" data-ubdet="' + safe(botId) + '"><div class="u-bd-hd"><b>' + safe(botDisplayName) + '</b><button type="button" class="u-bd-x" data-ubdet-close="1" aria-label="' + safe(U_STR.botDetailClose) + '">×</button></div><p class="mut" style="margin-top:8px">' + safe(U_STR.botDetailLoading) + '</p></div>';
  }
  if (uBotDetailError || !uBotDetail) {
    return '<div class="u-bdet" data-ubdet="' + safe(botId) + '"><div class="u-bd-hd"><b>' + safe(botDisplayName) + '</b><button type="button" class="u-bd-x" data-ubdet-close="1" aria-label="' + safe(U_STR.botDetailClose) + '">×</button></div><p class="mut" style="margin-top:8px">' + safe(U_STR[uBotDetailError || 'botDetailFailed']) + '</p></div>';
  }
  const bd = uBotDetail;
  const tot = Math.max(0, bd.total || 0);
  const sharePct = Math.round((bd.share || 0) * 100);
  const sp = bd.split || { chat: 0, worker: 0, unmatched: 0 };
  const denom = Math.max(1, tot);
  const splitBar = '<div class="u-bd-split"><div class="u-bd-sbar" aria-hidden="true">' +
    (sp.chat > 0 ? '<i class="s-chat" style="width:' + (sp.chat / denom * 100).toFixed(2) + '%"></i>' : '') +
    (sp.worker > 0 ? '<i class="s-worker" style="width:' + (sp.worker / denom * 100).toFixed(2) + '%"></i>' : '') +
    (sp.unmatched > 0 ? '<i class="s-unm" style="width:' + (sp.unmatched / denom * 100).toFixed(2) + '%"></i>' : '') +
    '</div><div class="u-bd-sleg">' +
    (sp.chat > 0 ? '<span><i class="s-chat" aria-hidden="true"></i>' + safe(uFill(U_STR.botDetailSplitChats, { n: tok(sp.chat) })) + '</span>' : '') +
    (sp.worker > 0 ? '<span><i class="s-worker" aria-hidden="true"></i>' + safe(uFill(U_STR.botDetailSplitWorkers, { n: tok(sp.worker) })) + '</span>' : '') +
    (sp.unmatched > 0 ? '<span><i class="s-unm" aria-hidden="true"></i>' + safe(uFill(U_STR.botDetailSplitUnmatched, { n: tok(sp.unmatched) })) + '</span>' : '') +
    '</div></div>';

  const fmtTools = (agents, models) => {
    const marks = (agents || []).map(a => uAgentMark(a, uAgentDisplayName(a), true)).join('');
    const agStr = (agents || []).map(a => uAgentDisplayName(a)).join(' + ');
    const mStr = (models || []).slice(0, 3).map(m => modelLabel(m.id)).join(', ') + ((models || []).length > 3 ? ' +' + ((models || []).length - 3) : '');
    return marks + '<span>' + safe(agStr + (mStr ? ' · ' + mStr : '')) + '</span>';
  };

  let chatsHtml = '';
  if (Array.isArray(bd.chats) && bd.chats.length) {
    const lim = uBotExpanded.chats ? bd.chats.length : 5;
    const vis = bd.chats.slice(0, lim);
    const rem = bd.chats.length - vis.length;
    chatsHtml = '<div class="u-bd-sec"><h5>' + safe(U_STR.botDetailChats) + ' (' + U_NF_INT.format(bd.chats.length) + ')</h5><div class="u-bd-list">' +
      vis.map(c => {
        const canOpen = canChat(c.token) && !c.deleted && !data?.cached && (!orca.web || c.home);
        const when = c.lastAt ? ago(c.lastAt) : '';
        const meta = fmtTools(c.agents, c.models) + (c.deleted ? '<span>· ' + safe(U_STR.botDetailClosedTag) + '</span>' : '') + (when ? '<span>· ' + when + '</span>' : '');
        const inner = '<span class="u-bd-ttl">' + safe(orca.web ? c.home ? I18.t('ui.home') : I18.t('usage.webChat',{n:c.title?.slice(5)}) : c.title || U_STR.botDetailDeleted) + '</span><span class="u-bd-val">' + safe(tok(c.tokens)) + '</span><span class="u-bd-meta">' + meta + '</span>';
        return canOpen
          ? '<button type="button" class="u-bd-row" data-ubopen="chat" data-token="' + safe(c.token) + '" data-bot="' + safe(botId) + '">' + inner + '</button>'
          : '<div class="u-bd-row' + (c.deleted ? ' muted' : '') + '">' + inner + '</div>';
      }).join('') +
      (rem > 0 ? '<button type="button" class="u-bd-more" data-ubmore="chats">' + safe(I18.t('work.moreButton',{n:U_NF_INT.format(rem)})) + '</button>'
        : bd.chats.length > 5 ? '<button type="button" class="u-bd-more" data-ubmore="chats">' + safe(U_STR.showLess) + '</button>' : '') +
      '</div></div>';
  }

  let workersHtml = '';
  if (Array.isArray(bd.workers) && bd.workers.length) {
    const lim = uBotExpanded.workers ? bd.workers.length : 5;
    const vis = bd.workers.slice(0, lim);
    const rem = bd.workers.length - vis.length;
    workersHtml = '<div class="u-bd-sec"><h5>' + safe(U_STR.botDetailWorkers) + ' (' + U_NF_INT.format(bd.workers.length) + ')</h5><div class="u-bd-list">' +
      vis.map(w => {
        const canOpen = !!w.dispatchId && !data?.cached && !orca.web;
        const stCls = w.status === 'In progress' ? ' st-run' : w.status === 'Failed' || w.status === 'Abandoned' ? ' st-fail' : '';
        const meta = fmtTools(w.agents, w.models) +
          (w.status ? '<span class="u-bd-st' + stCls + '">· ' + safe(I18.status(w.status)) + '</span>' : '') +
          (w.startedByChat ? '<span>· ' + safe(uFill(U_STR.botDetailFromChat, { chat: orca.web ? I18.t('ui.home') : w.startedByChat })) + '</span>' : '') +
          (w.estimated ? '<span>· ' + safe(U_STR.botDetailEstimated) + '</span>' : '');
        const inner = '<span class="u-bd-ttl">' + safe(orca.web ? I18.t('work.workerTitle',{i:w.title?.slice(7)}) : w.title) + '</span><span class="u-bd-val">' + safe(tok(w.tokens)) + '</span><span class="u-bd-meta">' + meta + '</span>';
        return canOpen
          ? '<button type="button" class="u-bd-row" data-ubopen="worker" data-id="' + safe(w.dispatchId) + '" data-bot="' + safe(w.bot || botId) + '" data-number="' + (w.number || 0) + '">' + inner + '</button>'
          : '<div class="u-bd-row">' + inner + '</div>';
      }).join('') +
      (rem > 0 ? '<button type="button" class="u-bd-more" data-ubmore="workers">' + safe(I18.t('work.moreButton',{n:U_NF_INT.format(rem)})) + '</button>'
        : bd.workers.length > 5 ? '<button type="button" class="u-bd-more" data-ubmore="workers">' + safe(U_STR.showLess) + '</button>' : '') +
      '</div></div>';
  }

  let unmatchedHtml = '';
  if (bd.unmatched && bd.unmatched.tokens > 0) {
    const u = bd.unmatched;
    const sessTxt = I18.count('session',u.sessions || 1);
    unmatchedHtml = '<div class="u-bd-sec"><h5>' + safe(U_STR.botDetailNotMatched) + '</h5><div class="u-bd-list"><div class="u-bd-row muted">' +
      '<span class="u-bd-ttl">' + safe(U_STR.botDetailNotMatched) + ' (' + safe(sessTxt) + ')</span><span class="u-bd-val">' + safe(tok(u.tokens)) + '</span>' +
      '<span class="u-bd-meta">' + fmtTools(u.agents, u.models) + '</span></div></div></div>';
  }

  let modelsHtml = '';
  if (Array.isArray(bd.models) && bd.models.length) {
    modelsHtml = '<div class="u-bd-sec"><h5>' + safe(U_STR.botDetailModels) + '</h5><div class="u-bd-mods">' +
      bd.models.map(m => {
        const agName = uAgentDisplayName(m.agent);
        const kinds = m.hasKinds !== false && Array.isArray(m.u)
          ? '<div class="u-bd-mod-k"><span>' + safe(U_STR.kindInput) + ' ' + safe(tok(m.u[0])) + '</span><span>' + safe(U_STR.kindOutput) + ' ' + safe(tok(m.u[1])) + '</span><span>' + safe(U_STR.kindCacheWrite) + ' ' + safe(tok(m.u[3])) + '</span><span>' + safe(U_STR.kindCacheRead) + ' ' + safe(tok(m.u[2])) + '</span></div>'
          : '';
        return '<div class="u-bd-mod"><div class="u-bd-mod-t">' + uAgentMark(m.agent, agName, true) + '<span>' + safe(agName + ' · ' + modelLabel(m.id)) + '</span><b>' + safe(tok(m.tokens)) + '</b></div>' + kinds + '</div>';
      }).join('') + '</div></div>';
  }

  return '<div class="u-bdet" data-ubdet="' + safe(botId) + '">' +
    '<div class="u-bd-hd"><b>' + safe(botDisplayName) + '</b><span class="u-bd-tot">' + safe(tok(tot)) + '</span><span class="u-bd-sh">' + safe(uFill(U_STR.shareOfTotal, { pct: U_NF_INT.format(sharePct) })) + '</span>' +
    '<button type="button" class="u-bd-x" data-ubdet-close="1" aria-label="' + safe(U_STR.botDetailClose) + '" title="' + safe(U_STR.botDetailClose) + ' (Esc)">×</button></div>' +
    splitBar + chatsHtml + workersHtml + unmatchedHtml + modelsHtml + '</div>';
}

function agentsHtml(d, range, narrow) {
  const h24 = range === '24h', key = h24 ? 'today' : 'week';
  const rows = usageAgents(d.agents, data?.meta).map(a => ({ a, v: fresh(a[key]) })).filter(r => r.v > 0).sort((p, q) => (!p.a.bot) - (!q.a.bot) || q.v - p.v);
  if (!rows.length) return '<p class="u-empty">' + safe(h24 ? U_STR.noTokens24h : U_STR.noTokens7d) + '</p>';
  const botRows = rows.filter(r => r.a.bot);
  const botMax = Math.max(1, ...botRows.map(r => r.v));
  const totalAll = Math.max(1, rows.reduce((s, r) => s + r.v, 0));
  const ownChats = ownerText('ownChats', ownerName());

  let pickedName = '';
  const listHtml = rows.map(({ a, v }) => {
    const botKey = a.bot || '__other__';
    const picked = uSelectedBot === botKey;
    const m = a.bot ? botMeta(a.bot) : null;
    const name = a.bot ? (m ? m.name : nameOf(a.bot)) : U_STR.otherNotBot;
    if (picked) pickedName = name;

    // Stacked bar segments by agent color (using a.byAgent when present, else grouped from a.models).
    let segs = [];
    if (a.byAgent && typeof a.byAgent === 'object' && Object.keys(a.byAgent).length) {
      segs = Object.entries(a.byAgent).map(([ag, uv]) => [ag, fresh(uv?.[key])]).filter(([, x]) => x > 0).sort((p, q) => q[1] - p[1]);
    } else {
      const byAg = new Map();
      for (const mod of d.models || []) {
        const x = fresh(a.models?.[mod.id]?.[key]);
        if (!x) continue;
        const ag = uModelAgent(mod);
        byAg.set(ag, (byAg.get(ag) || 0) + x);
      }
      segs = [...byAg.entries()].sort((p, q) => q[1] - p[1]);
    }

    const sharePct = Math.round((v / totalAll) * 100);
    const tip = name + ': ' + uFill(h24?U_STR.chartTotal24h:U_STR.chartTotal7d,{n:tok(v)}) + ' · ' + segs.map(([ag, x]) => uAgentDisplayName(ag) + ' ' + tok(x)).join(', ') + (a.bot ? '' : ' (' + ownChats + ' · ' + uFill(U_STR.shareOfTotal,{pct:sharePct})+')');
    const pct = a.bot ? Math.max(2, (v / botMax) * 100) : 0;
    const mid = a.bot
      ? '<span class="u-bar" aria-hidden="true" style="width:' + pct.toFixed(1) + '%">' + segs.map(([ag, x]) => '<i style="width:' + (x / v * 100).toFixed(2) + '%;background:' + uAgentColor(ag) + '"></i>').join('') + '</span>'
      : '<span class="u-other-share">' + safe(uFill(U_STR.shareOfTotal, { pct: U_NF_INT.format(sharePct) })) + '</span>';

    const rowBtn = '<button type="button" class="u-ag' + (a.bot ? '' : ' other') + (picked ? ' picked' : '') + '" data-ubot="' + safe(botKey) + '" aria-pressed="' + picked + '" aria-expanded="' + picked + '" title="' + safe(tip) + '" aria-label="' + safe(tip) + '">' +
      '<span class="who">' + (a.bot ? avatar(a.bot, 'bav') : '') + '<span>' + safe(name) + '</span></span>' + mid +
      '<span class="v">' + safe(tok(v)) + '</span>' +
      (a.bot ? '' : '<span class="u-other-sub">' + safe(ownChats) + '</span>') + '</button>';
    return rowBtn + (picked ? uBotDetailHtml(botKey, name) : '');
  }).join('');

  return '<div class="u-ags">' + listHtml + '</div>';
}

const introHtml = () => !prefsView.intro || orca.web ? ''
  : '<div class="u-intro"><p>' + safe(U_STR.introText) + '</p><span><button type="button" data-uintro="set">' + safe(U_STR.introChange) + '</button><button type="button" data-uintro="ok">' + safe(U_STR.introOk) + '</button></span></div>';

let usageNames = '';
const namesSig = () => JSON.stringify([ownerName(), Object.values(data?.meta || {}).map(m => [m.id, m.name, m.display, m.project, m.aliases])]);

function usageChanged() {
  uBotDetailSeq++;
  usageData = null; usageError = false;
  uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = ''; uChartBaseH = 0; uChartBaseW = 0;
  drawUsage();
  if (usageLoading) usageAgain = true; else loadUsage();
}

function uWebUsageDetailsChanged(on) {
  uBotDetailSeq++;
  uBotDetail = null;
  uBotDetailLoading = false;
  uBotDetailError = !on && uSelectedBot !== null ? 'botDetailWebOff' : '';
  if (uSelectedBot !== null) drawUsage();
}

async function uLoadBotDetail(botKey, range, { silent = false } = {}) {
  const seq = ++uBotDetailSeq;
  if (prefsNow.hideUsage === 'on') return;
  if (orca.web && !orca.web.usageDetails) {
    uBotDetail = null; uBotDetailLoading = false; uBotDetailError = 'botDetailWebOff';
    drawUsage();
    return;
  }
  const wantBot = botKey === '__other__' ? null : botKey;
  const keepOpen = silent && uBotDetail && uBotDetail.bot === wantBot && uBotDetail.range === range;
  if (!keepOpen) {
    uBotDetailLoading = true; uBotDetailError = '';
    drawUsage();
  }
  try {
    const r = await orca.plugin.request('usageBot', { bot: wantBot, range }, { timeoutMs: 15000 });
    if (seq !== uBotDetailSeq || uSelectedBot !== botKey) return;
    if (orca.web && !orca.web.usageDetails) {
      uBotDetail = null; uBotDetailError = 'botDetailWebOff';
    } else if (r && typeof r === 'object' && !r.missing && typeof r.total === 'number') {
      uBotDetail = r; uBotDetailError = '';
    } else if (r?.missing === 'disabled') {
      uBotDetail = null; uBotDetailError = 'botDetailWebOff';
    } else if (!keepOpen) {
      uBotDetail = null; uBotDetailError = 'botDetailFailed';
    }
  } catch {
    if (seq !== uBotDetailSeq || uSelectedBot !== botKey) return;
    if (orca.web && !orca.web.usageDetails) { uBotDetail = null; uBotDetailError = 'botDetailWebOff'; }
    else if (!keepOpen) { uBotDetail = null; uBotDetailError = 'botDetailFailed'; }
  } finally {
    if (seq === uBotDetailSeq) { uBotDetailLoading = false; drawUsage() }
  }
}

function uSelectBot(botKey) {
  if (uSelectedBot === botKey) {
    uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = ''; uBotDetailSeq++;
    uChartBaseH = 0; uChartBaseW = 0;
    drawUsage();
    return;
  }
  if (uSelectedBot === null) {
    const ch = usageEl?.querySelector('.u-chart');
    if (ch) { uChartBaseH = Math.ceil(ch.getBoundingClientRect().height); uChartBaseW = usageEl.clientWidth || 0 }
  }
  uSelectedBot = botKey;
  uBotDetail = null;
  uBotExpanded = { chats: false, workers: false };
  uLoadBotDetail(botKey, usageRange(ui.usage?.range));
}

async function loadUsage(force = false) {
  if (prefsNow.hideUsage==='on') return;
  if (usageLoading || (!force && paneHidden())) return;
  usageLoading = true;
  let received = false;
  if (force) { usageRefreshing = true; usageError = false; drawUsage() }
  try {
    const r = await orca.plugin.request('usage', force ? { force: true } : {}, { timeoutMs: 30000 });
    if (usageAgain) {}
    else if (r && typeof r === 'object' && (r.missing === 'off' || r.missing === 'unsure')) {
      usageData = r;
      uBotDetailSeq++; uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = '';
    } else if (r && typeof r === 'object' && Array.isArray(r.models)) {
      usageData = r.codexCredits || r.comparisons ? { ...r } : r; usageError = false; received = true;
      if (r.codexCredits || r.comparisons) {
        // Partial results never carry local details. Expiry only redraws, never reads.
        clearTimeout(usageSoon);
        const expire = () => {
          const now = Date.now();
          if (usageData?.codexCredits?.expiresAt <= now) delete usageData.codexCredits;
          let next = usageData?.codexCredits?.expiresAt ?? Infinity;
          for (const group of Object.values(usageData?.comparisons || {})) for (const a of group)
            for (const l of a.limits) if (l.expiresAt > now) next = Math.min(next, l.expiresAt);
          if (Number.isFinite(next)) usageSoon = setTimeout(() => { expire(); drawUsage() }, next - now);
        };
        expire();
      }
      if (r.only === 'limits') {
        uBotDetailSeq++; uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = '';
      } else {
        if (r.partial) { clearTimeout(usageSoon); usageSoon = setTimeout(() => loadUsage(), 8000) }
        if (uSelectedBot !== null) uLoadBotDetail(uSelectedBot, usageRange(ui.usage?.range), { silent: true });
      }
    } else if (force) {
      if (!usageData || !Array.isArray(usageData.models)) usageData = r && typeof r === 'object' ? r : null;
      usageError = true;
    } else if (r && typeof r === 'object') {
      usageData = r;
    }
  } catch {
    if (force) usageError = true;
  } finally {
    if (!received && usageData?.codexCredits) delete usageData.codexCredits;
    if (!received && usageData?.comparisons) delete usageData.comparisons;
    usageLoading = false; usageRefreshing = false; drawUsage();
    if (usageAgain) { usageAgain = false; loadUsage() }
  }
}

if (usageEl) holdPresses(usageEl);
function drawUsage() {
  if (!usageEl || held(usageEl, drawUsage)) return;
  const a = usageEl.contains(document.activeElement) ? document.activeElement : null;
  const escAttr = v => String(v || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const caret = a?.dataset.uplanIn ? [a.selectionStart, a.selectionEnd] : null;
  const same = a && (a.id ? '#' + a.id
    : a.dataset.uplanIn ? '[data-uplan-in="' + escAttr(a.dataset.uplanIn) + '"]'
    : a.dataset.uplanAct ? '[data-uplan-act="' + escAttr(a.dataset.uplanAct) + '"][data-uplan-id="' + escAttr(a.dataset.uplanId) + '"]'
    : a.dataset.uview ? '[data-uview="' + escAttr(a.dataset.uview) + '"]'
    : a.dataset.umode ? '[data-umode="' + escAttr(a.dataset.umode) + '"]'
    : a.dataset.urange ? '[data-urange="' + escAttr(a.dataset.urange) + '"]'
    : a.dataset.uexpand ? '[data-uexpand="' + escAttr(a.dataset.uexpand) + '"]'
    : a.dataset.ubot ? '[data-ubot="' + escAttr(a.dataset.ubot) + '"]'
    : a.dataset.ubmore ? '[data-ubmore="' + escAttr(a.dataset.ubmore) + '"]'
    : a.dataset.ubopen === 'chat' ? '[data-ubopen="chat"][data-token="' + escAttr(a.dataset.token) + '"]'
    : a.dataset.ubopen === 'worker' ? '[data-ubopen="worker"][data-id="' + escAttr(a.dataset.id) + '"]'
    : a.dataset.ubdetClose ? (uSelectedBot !== null ? '[data-ubdet-close="1"]' : uLastClosedBot ? '[data-ubot="' + escAttr(uLastClosedBot) + '"]' : '#u-title')
    : a.dataset.uwhich ? '[data-uwhich="1"]'
    : a.dataset.uintro ? '[data-uintro="' + escAttr(a.dataset.uintro) + '"]'
    : '#u-title');
  paintUsage();
  uLastClosedBot = null;
  if (a && !usageEl.hidden && !usageEl.contains(document.activeElement)) {
    const e = usageEl.querySelector(same);
    const target = e && !e.disabled ? e : usageEl.querySelector('#u-title');
    target?.focus({ preventScroll: true });
    if (caret && target === e && typeof target.setSelectionRange === 'function') {
      try { target.setSelectionRange(caret[0], caret[1]) } catch {}
    }
  }
}

function paintUsage() {
  if (usageData?.comparisons) {
    if (orca.web || !['full','limits'].includes(prefsNow.usage) || prefsNow.hideUsage === 'on') delete usageData.comparisons;
    else usageData.comparisons = Object.fromEntries(Object.entries(usageData.comparisons).filter(([id]) => !prefsNow.hiddenAgents.includes(id)));
  }
  if (usageData?.codexCredits && (orca.web || !['full','limits'].includes(prefsNow.usage) ||
      prefsNow.hideUsage === 'on' || prefsNow.hiddenAgents.includes('codex'))) delete usageData.codexCredits;
  usageNames = namesSig(); marksSeen = marksSig();
  const isOff = usageData?.missing === 'off' || prefsNow.usage === 'off' || prefsNow.hideUsage === 'on';
  usageEl.hidden = isOff;
  if (isOff) { usageEl.innerHTML = ''; return }
  const d = normalizeUsageData(usageData), only = d?.only === 'limits', range = usageRange(ui.usage?.range), h24 = range === '24h';
  const view = usageViewNow();
  const width = usageEl.clientWidth || innerWidth || 1200;
  const narrow = width <= 640;
  const now = Number.isFinite(d?.at) ? d.at : Date.now();
  const readAt = d?.at ? formatTz(d.at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) + ' ' + tzLabel(d.at) : '';
  const refTip = usageRefreshing ? U_STR.refreshing : readAt ? uFill(U_STR.refreshAt, { when: readAt }) : U_STR.refresh;
  const ageTxt = d?.at ? uReadAge(d.at, narrow) : '';

  const viewSeg = '<div class="seg" role="radiogroup" aria-label="' + safe(U_STR.viewLabel) + '">' +
    '<button type="button" role="radio" data-uview="table" aria-checked="' + (view === 'table') + '" tabindex="' + (view === 'table' ? '0' : '-1') + '">' + safe(U_STR.viewTable) + '</button>' +
    '<button type="button" role="radio" data-uview="timeline" aria-checked="' + (view === 'timeline') + '" tabindex="' + (view === 'timeline' ? '0' : '-1') + '">' + safe(U_STR.viewTimeline) + '</button></div>';
  const usedMode = uUsedMode();
  const modeSeg = '<div class="seg" role="radiogroup" aria-label="' + safe(U_STR.modeLabel) + '">' +
    '<button type="button" role="radio" data-umode="left" aria-checked="' + (!usedMode) + '" tabindex="' + (!usedMode ? '0' : '-1') + '">' + safe(U_STR.modeLeft) + '</button>' +
    '<button type="button" role="radio" data-umode="used" aria-checked="' + usedMode + '" tabindex="' + (usedMode ? '0' : '-1') + '">' + safe(U_STR.modeUsed) + '</button></div>';
  const rangeSeg = only || prefsNow.usage === 'limits' ? ''
    : '<div class="seg" role="radiogroup" aria-label="' + safe(U_STR.rangeLabel) + '">' +
      '<button type="button" role="radio" data-urange="24h" aria-checked="' + h24 + '" tabindex="' + (h24 ? '0' : '-1') + '">' + safe(U_STR.range24h) + '</button>' +
      '<button type="button" role="radio" data-urange="7d" aria-checked="' + (!h24) + '" tabindex="' + (!h24 ? '0' : '-1') + '">' + safe(U_STR.range7d) + '</button></div>';

  const head = '<div class="u-head"><div class="u-title-w"><h3 id="u-title" tabindex="-1">' + safe(U_STR.title) + '</h3>' +
    '<button type="button" class="u-ref' + (usageRefreshing ? ' spin' : '') + '" id="usage-refresh" data-urefresh="1" aria-label="' + safe(U_STR.refresh) + '" aria-busy="' + usageRefreshing + '" title="' + safe(refTip) + '"' + (usageRefreshing ? ' disabled' : '') + '>' + REFRESH_SVG + '</button>' +
    (ageTxt ? '<span class="u-read-age">' + safe(ageTxt) + '</span>' : '') +
    (usageError ? '<span class="u-ref-err" role="status">' + safe(U_STR.refreshFailed) + '</span>' : d?.partial ? '<span class="u-ref-note" title="' + safe(U_STR.readingTip) + '">' + safe(U_STR.reading) + '</span>' : '') +
    '</div><div class="u-ctls">' + viewSeg + modeSeg + rangeSeg + '</div></div>' + introHtml();

  if (!d || d.missing || !Array.isArray(d.models)) {
    const why = { unavailable: U_STR.unavailable, failed: U_STR.unavailable, unsure: U_STR.unsure }[d?.missing] || U_STR.readingUsage;
    usageEl.innerHTML = head + '<p class="u-empty">' + safe(why) + '</p>';
    return;
  }

  const order=new Map(prefsNow.agentOrder.map((id,i)=>[id,i]));
  const providers = uProvidersOf(d).filter(p=>!prefsNow.hiddenAgents.includes(p.id)).sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));
  if (uPlanEdit && !uPlanEdit.busy) {
    const curEdit = providers.find(p => p.id === uPlanEdit.id);
    const targetChanged = !!(curEdit && uPlanEdit.wasTarget && curEdit.planTarget !== uPlanEdit.wasTarget);
    const accountChanged = !!(curEdit && uPlanEdit.wasAccount && uPlanAccountSig(curEdit) !== uPlanEdit.wasAccount);
    const switchedWhileEditing = !!(curEdit && curEdit.planReason === 'accountSwitched' && uPlanEdit.wasReason !== 'accountSwitched');
    if (!curEdit || !uExpandedAgents.has(curEdit.id) || !uCanEditPlan(curEdit) || curEdit.planBindable === false || targetChanged || accountChanged || switchedWhileEditing) uPlanEdit = null;
  }
  const unconnected = Array.isArray(d.unconnected) ? d.unconnected : [];
  const allAgentSeries = only ? [] : uBuildAgentSeries(d, range, null);
  const agentMap = new Map(allAgentSeries.map(a => [a.id, a]));
  const compareHelp = !orca.web && !usageRefreshing && !usageError &&
    providers.some(p => usageData?.comparisons?.[p.id]?.length)
    ? '<p class="u-local-help mut">' + safe(I18.t('usage.accountHelp')) + '</p>' : '';
  const topHtml = compareHelp + (view === 'timeline'
    ? uRenderTimeline(providers, unconnected, agentMap, range, only, now, narrow)
    : uRenderTable(providers, unconnected, agentMap, range, only, now));

  if (only) {
    usageEl.innerHTML = head + (providers.length ? topHtml : '<p class="u-empty">' + safe(U_STR.noLimitsYet) + '</p>' + uUnconnectedHtml(unconnected));
    return;
  }

  const filteredDetail = uSelectedBot !== null && uBotDetail && uBotDetail.range === range ? uBotDetail : null;
  const chartSeries = filteredDetail ? uBuildAgentSeries(d, range, filteredDetail) : allAgentSeries;
  const chartTotals = filteredDetail ? (filteredDetail.totals || [0, 0, 0, 0]) : (d.totals?.[h24 ? 'today' : 'week'] || [0, 0, 0, 0]);
  const W = Math.max(240, (usageEl.querySelector('.u-chart')?.clientWidth) || Math.round(width * (width >= 860 ? .55 : 1)) || 600);
  const pickedBotLabel = uSelectedBot === null ? '' : (uSelectedBot === '__other__' ? U_STR.otherNotBot : (botMeta(uSelectedBot)?.name || nameOf(uSelectedBot)));
  const chartTitle = uSelectedBot !== null ? uFill(U_STR.chartTitleBot, { bot: pickedBotLabel }) : U_STR.chartTitle;
  const chartTotLbl = uFill(h24 ? U_STR.chartTotal24h : U_STR.chartTotal7d, { n: tok(fresh(chartTotals)) });

  const srcParts = [];
  if (d.sources) {
    if (d.sources.claude) srcParts.push('Claude Code (' + I18.t('usage.files',{n:d.sources.claude}) + ')');
    if (d.sources.codex) srcParts.push('Codex (' + I18.t('usage.files',{n:d.sources.codex}) + ')');
    if (d.sources.antigravity) srcParts.push('Antigravity (' + I18.t('usage.files',{n:d.sources.antigravity}) + ')');
    if (d.sources.opencode) srcParts.push('OpenCode (' + I18.t('usage.sessions',{n:d.sources.opencode}) + ')');
  }
  const tzText = tzLabel(now);
  const modelTip = I18.t('usage.modelTip',{source:tzText+(srcParts.length?' · '+srcParts.join(', '):'')});
  const botTip = I18.t('usage.botTip',{own:ownerText('ownChats',ownerName()),other:U_STR.otherNotBot});

  const lockChartH = uSelectedBot !== null && width < 860 && uChartBaseH > 0 && Math.abs(width - uChartBaseW) < 12;
  usageEl.innerHTML = head + topHtml +
    '<div class="u-grid"><figure class="u-chart" style="margin:0' + (lockChartH ? ';min-height:' + uChartBaseH + 'px' : '') + '"><div class="u-h4" title="' + safe(modelTip) + '"><span>' + safe(chartTitle) + '</span>' +
    (uSelectedBot !== null ? '<button type="button" class="u-clr" data-ubdet-close="1">' + safe(U_STR.showAllBots) + '</button>' : '') +
    '<span class="mut">' + safe(chartTotLbl) + '</span></div>' +
    (chartSeries.length ? chartSvg(d, range, chartSeries, W) : '<p class="u-empty">' + safe(h24 ? U_STR.noTokens24h : U_STR.noTokens7d) + '</p>') +
    legendHtml(chartSeries) + splitHtml(chartTotals) + '</figure>' +
    '<div class="u-by"><div class="u-h4" title="' + safe(botTip) + '"><span>' + safe(U_STR.byBotTitle) + '</span><span class="mut">' + safe(U_STR.byBotHint) + '</span></div>' +
    agentsHtml(d, range, narrow) + '</div></div>';

  const c = usageEl.querySelector('.u-chart');
  if (c && chartSeries.length && Math.abs(c.clientWidth - W) > 8) {
    const svg = c.querySelector('svg.u-svg');
    if (svg) svg.outerHTML = chartSvg(d, range, chartSeries, c.clientWidth);
  }
}

usageEl?.addEventListener('click', e => {
  const intro = e.target.closest('[data-uintro]');
  if (intro) { if (intro.dataset.uintro === 'set') { e.stopPropagation(); openSettings('usage') } else choosePref({ seen: true }); return }
  const ref = e.target.closest('[data-urefresh]');
  if (ref) { loadUsage(true); return }
  const v = e.target.closest('[data-uview]');
  if (v) { if (v.dataset.uview !== usageViewNow()) choosePref({ usageView: v.dataset.uview }); return }
  const m = e.target.closest('[data-umode]');
  if (m) { if (m.dataset.umode !== usageDisplayNow()) choosePref({ usageDisplay: m.dataset.umode }); return }
  const r = e.target.closest('[data-urange]');
  if (r) {
    ui.usage = { ...(ui.usage || {}), range: r.dataset.urange };
    saveUi();
    if (uSelectedBot !== null) uLoadBotDetail(uSelectedBot, usageRange(r.dataset.urange));
    else drawUsage();
    return;
  }
  const ex = e.target.closest('[data-uexpand]');
  if (ex) {
    const id = ex.dataset.uexpand;
    if (uExpandedAgents.has(id)) { uExpandedAgents.delete(id); if (uPlanEdit?.id === id) uPlanEdit = null; }
    else uExpandedAgents.add(id);
    drawUsage();
    return;
  }
  const pAct = e.target.closest('[data-uplan-act]');
  if (pAct) {
    const act = pAct.dataset.uplanAct, id = pAct.dataset.uplanId;
    if (!id || uPlanBusy) return;
    if (act === 'open') {
      const d = normalizeUsageData(usageData);
      const p = d ? uProvidersOf(d).find(x => x.id === id) : null;
      if (!p || !uCanEditPlan(p) || p.planBindable === false) return;
      uPlanEdit = { id, value: p.planSource === 'custom' ? (p.plan || '') : '', busy: false, error: '', wasReason: p.planReason || '', wasTarget: p.planTarget || '', wasAccount: uPlanAccountSig(p) };
      drawUsage();
      const inp = usageEl.querySelector('[data-uplan-in="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]');
      if (inp) { inp.focus({ preventScroll: true }); try { inp.select() } catch {} }
    } else if (act === 'cancel') {
      uPlanEdit = null;
      drawUsage();
      usageEl.querySelector('[data-uplan-act="open"][data-uplan-id="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true });
    } else if (act === 'save') {
      const inp = usageEl.querySelector('[data-uplan-in="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]');
      uCommitPlan(id, inp ? inp.value : (uPlanEdit?.value || ''));
    } else if (act === 'clear') {
      uCommitPlan(id, '', { clearing: true });
    }
    return;
  }
  const wh = e.target.closest('[data-uwhich]');
  if (wh) { uShowUnconnected = !uShowUnconnected; drawUsage(); return }
  const closeDet = e.target.closest('[data-ubdet-close]');
  if (closeDet) {
    uLastClosedBot = uSelectedBot;
    uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = ''; uBotDetailSeq++;
    uChartBaseH = 0; uChartBaseW = 0;
    drawUsage();
    return;
  }
  const more = e.target.closest('[data-ubmore]');
  if (more) {
    const k = more.dataset.ubmore;
    uBotExpanded[k] = !uBotExpanded[k];
    drawUsage();
    return;
  }
  const openBtn = e.target.closest('[data-ubopen]');
  if (openBtn) {
    if (!trusted(e) || data?.cached || (orca.web && !canChat(openBtn.dataset.token))) return;
    if (openBtn.dataset.ubopen === 'chat') openChat(openBtn, openBtn.dataset.token, openBtn.dataset.bot);
    else if (openBtn.dataset.ubopen === 'worker') openWorker(openBtn, openBtn.dataset.id, openBtn.dataset.bot, Number(openBtn.dataset.number) || 0);
    return;
  }
  const botBtn = e.target.closest('[data-ubot]');
  if (botBtn) { uSelectBot(botBtn.dataset.ubot); return }
});

usageEl?.addEventListener('input', e => {
  const inp = e.target.closest('[data-uplan-in]');
  if (!inp || !uPlanEdit || uPlanEdit.id !== inp.dataset.uplanIn) return;
  uPlanEdit.value = inp.value;
  if (uPlanEdit.error) {
    uPlanEdit.error = '';
    inp.removeAttribute('aria-invalid');
    const errEl = inp.parentElement?.querySelector('.u-plan-err');
    if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
  }
});

usageEl?.addEventListener('keydown', e => {
  const inp = e.target.closest('[data-uplan-in]');
  if (inp) {
    if (e.isComposing || e.keyCode === 229) return;
    const id = inp.dataset.uplanIn;
    if (e.key === 'Enter') { e.preventDefault(); uCommitPlan(id, inp.value); return; }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      uPlanEdit = null;
      drawUsage();
      usageEl.querySelector('[data-uplan-act="open"][data-uplan-id="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true });
      return;
    }
    return;
  }
  const b = e.target.closest('[role="radiogroup"] [role="radio"]');
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!b || !d || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  const bs = [...b.parentElement.querySelectorAll('[role="radio"]')];
  if (bs.length < 2) return;
  const next = bs[(bs.indexOf(b) + d + bs.length) % bs.length];
  for (const x of bs) x.tabIndex = x === next ? 0 : -1;
  next.focus({ preventScroll: true });
  next.click();
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  if (!usageEl || usageEl.hidden || prefsNow.hideUsage === 'on') return;
  if (ui.selected || ui.setup || (typeof peek !== 'undefined' && peek && !peek.hidden)) return;
  if (uPlanEdit && !uPlanEdit.busy) {
    if (typing(e.target) && !e.target?.matches?.('.u-plan-in')) return;
    e.preventDefault();
    const id = uPlanEdit.id;
    uPlanEdit = null;
    drawUsage();
    usageEl?.querySelector('[data-uplan-act="open"][data-uplan-id="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true });
    return;
  }
  if (typing(e.target) || uSelectedBot === null) return;
  e.preventDefault();
  const closed = uSelectedBot;
  uLastClosedBot = closed;
  uSelectedBot = null; uBotDetail = null; uBotDetailLoading = false; uBotDetailError = ''; uBotDetailSeq++;
  uChartBaseH = 0; uChartBaseW = 0;
  drawUsage();
  if (closed) usageEl?.querySelector('[data-ubot="' + String(closed).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]')?.focus({ preventScroll: true });
});

{ let w = 0, t = 0; try { new ResizeObserver(() => { const n = usageEl.clientWidth; if (!n || Math.abs(n - w) < 8) return; w = n; clearTimeout(t); t = setTimeout(drawUsage, 120) }).observe(usageEl) } catch {} }
