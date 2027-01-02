// 0.11.0: the bridge that lets panel.html/panel.js run in a browser (src/web.mjs serves it before
// the panel's own scripts). It stands in for the `orca` object Orca gives the panel: requests go to
// the worker over HTTPS (same origin, session cookie and CSRF header), the worker's live posts come
// over Server-Sent Events. The view is read-only: action requests never leave the page, their buttons
// are hidden (web.css) or a press says so. One exception (0.15.4): on a Mac a bot's Home chat opens in that Mac's
// own Orca, by a link; nothing is sent for it. A bar at the bottom says when the page is not live and why.
(() => {
  'use strict'
  const I18 = window.BotState.i18n
  I18.choose('auto',navigator.language)
  const root = document.documentElement
  root.classList.add('bc-web')
  try { if (localStorage.getItem('bc-web.chats')) root.classList.add('bc-chats') } catch {}
  // Read-only is "only these": any other request stays on the page (the server refuses it too).
  const READS = new Set(['status', 'snapshot', 'messages', 'usage', 'usageBot', 'saved', 'art', 'plans'])
  // The server beats every 15 s; this long without one (or anything else) and the line is dead.
  const QUIET_MS = 35000, OPEN_MS = 15000, ASK_MS = 10000, BUSY_MS = 10000
  const READ_ONLY = () => I18.t('ui.viewOnlyOnTheWebOpenIt')
  const HOME_ONLY = () => I18.t('ui.onlyABotSHomeChatOpens')
  // 0.15.4: on a Mac a bot's Home chat opens in that Mac's own Orca, by a link the system hands to it. The server
  // sends the bots' ids to a Mac only (web.mjs) and opens nothing itself. The chat's name on the page -> the bot's id,
  // from the last two reads (a button may be a moment older than the read).
  const BOT_ID = /^[A-Za-z0-9_-]{1,128}$/, AGAIN_MS = 1500
  let chatNow = new Map(), chatWas = new Map(), lastOpen = { id: '', at: 0 }
  const chatId = token => chatNow.get(token) || chatWas.get(token) || ''
  function learnChats(snap) {
    const ids = snap.chatIds; delete snap.chatIds
    chatWas = chatNow; chatNow = new Map()
    for (const [bot, id] of Object.entries(ids || {})) if (typeof snap.home?.[bot] === 'string' && BOT_ID.test(id)) chatNow.set(snap.home[bot], id)
    if (!ids) chatWas = new Map()
    setChats(!!ids)
  }
  // Remembered, so the buttons have their place from the first picture on (off until the first read).
  let chats = false
  function setChats(on) { chats = on; root.classList.toggle('bc-chats', on); try { on ? localStorage.setItem(UI_PREFIX + 'chats', '1') : localStorage.removeItem(UI_PREFIX + 'chats') } catch {} }
  function openHere(token) {
    const id = chatId(token)
    if (!id || Date.now() - pressAt > 1500) return { ok: false, reason: 'read_only' }
    // Pressed twice: one link.
    if (lastOpen.id !== id || Date.now() - lastOpen.at > AGAIN_MS) { lastOpen = { id, at: Date.now() }; location.href = 'orca://bot/' + id }
    return { ok: true, where: 'browser', home: true }
  }
  const UI_PREFIX = 'bc-web.'
  const liveFns = new Set(), events = new Map()
  let csrf = '', boot = '', session = null, es = null, state = 'connecting', why = '', retryT = 0, attempt = 0
  let hiddenAt = 0, dataAt = 0, actionAt = 0, shownState = '', flashT = 0, connectedOnce = false
  let heardAt = 0, helloed = false, turn = 0, pressAt = 0, usageDetails = false, usageDetailsGen = 0
  const usageBotInFlight = new Set()
  function applyUsageDetails(nextOn, nextGen) {
    const on = !!nextOn, hasGen = Number.isFinite(nextGen)
    const changed = on !== usageDetails || (hasGen && nextGen !== usageDetailsGen)
    if (!changed) return
    usageDetails = on
    usageDetailsGen = hasGen ? nextGen : usageDetailsGen + 1
    for (const ac of [...usageBotInFlight]) { try { ac.abort() } catch {} }
    usageBotInFlight.clear()
    emitLive({ usageDetails, usageDetailsGen })
  }
  // Paused: a newer page of this device took the place. Only a press on Retry now or coming back to this page
  // ends it (connect); no late or failed request does, or the two would push each other out.
  let paused = false
  const call = (fns, p) => { for (const f of [...fns]) { try { f(p) } catch {} } }
  const emitLive = p => call(liveFns, p)
  const emit = (name, p) => call(events.get(name) || [], p)
  // The server names the owner's prompts ("p:…") anew each time it starts. The page keeps the name a prompt had
  // first, so after a restart the same prompt is not a new line (and one that came meanwhile still is).
  const promptNames = new Map()
  const keepNames = o => {
    if (!o || !Array.isArray(o.flows)) return o
    const nth = new Map(), first = new Map()
    for (const f of o.flows) if (typeof f?.id === 'string' && f.id.startsWith('p:')) {
      const what = JSON.stringify([f.a, f.b, f.time, f.title]), n = nth.get(what) || 0, k = what + n
      nth.set(what, n + 1)
      if (!promptNames.has(k)) promptNames.set(k, f.id)
      first.set(f.id, promptNames.get(k))
    }
    if (promptNames.size > 5000) for (const k of [...promptNames.keys()].slice(0, 2500)) promptNames.delete(k)
    return first.size ? { ...o, flows: o.flows.map(f => first.has(f?.id) || first.has(f?.re) ? { ...f, ...(first.has(f.id) ? { id: first.get(f.id) } : {}), ...(first.has(f.re) ? { re: first.get(f.re) } : {}) } : f) } : o
  }
  const hm = ms => {
    if (!ms) return ''
    if (window.BotState?.formatTime) return window.BotState.formatTime(ms)
    return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  }
  const tz = ms => {
    if (window.BotState?.tzLabel) return window.BotState.tzLabel(ms)
    return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date(ms || Date.now())).find(p => p.type === 'timeZoneName')?.value || 'UTC'
  }

  // ---- Session: a SameSite=Strict cookie and the CSRF value that goes with it ----
  async function getSession() {
    let r
    try { r = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(ASK_MS) }) }
    catch (e) { down('unreachable'); throw e }
    if (!r.ok) { await failed(r); throw Error('http ' + r.status) }
    const j = await r.json()
    csrf = String(j.csrf || '')
    applyUsageDetails(j.usageDetails === true, j.usageDetailsGen)
    return j
  }
  const ensureSession = () => (session ??= getSession().catch(e => { session = null; throw e }))

  // A failed answer: Tailscale Serve itself says 502/503/504 when nothing listens on the Mac (Orca is
  // closed, or the plugin restarts); the worker's own refusals are JSON {error}.
  async function failed(r) {
    let body = null
    try { body = await r.clone().json() } catch {}
    const reason = body && typeof body.error === 'string' ? body.error : ''
    if (r.status === 401 || reason === 'session' || reason === 'csrf') { session = null; return 'session' }
    if (reason === 'usage_details_off') { applyUsageDetails(false); return 'usage_details_off' }
    if (r.status === 429 && reason === 'rate_limited') return 'other'
    if (r.status === 403 || r.status === 421 || reason === 'no_identity') { down('refused', reason || 'http ' + r.status); return 'refused' }
    if (r.status >= 500) { down('stopped', reason); return 'stopped' }
    return 'other'
  }

  // Which bot stands where on the map (plans.mjs, with its checks and limits). The worker's are taken as they are; what this page
  // makes of them, or for a window shape no Orca panel ever had, this browser keeps itself, or one new bot would move everyone at the next load.
  // With each it keeps a mark of what the worker had then: its own go first while that is so, the worker's as soon as they are others. Nothing is sent.
  const MARKS = UI_PREFIX + 'mapPlans.from:v1', markOf = p => { if (!p) return ''; const s = JSON.stringify(p); let h = 0; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return s.length + '.' + h }
  let keeping = null, marks = null, hosts = {} // hosts: the worker's plans as last read
  const marked = () => { if (!marks) { try { marks = JSON.parse(localStorage.getItem(MARKS)) } catch {} if (!marks || typeof marks !== 'object') marks = {} } return marks }
  const ownPlans = () => keeping ||= import('./plans.mjs').then(m => m.createPlans({ storage: {
    get: async k => { try { return JSON.parse(localStorage.getItem(UI_PREFIX + k) || 'null') } catch { return null } },
    keys: async () => ['here'], set: async (k, v) => localStorage.setItem(UI_PREFIX + k, JSON.stringify(v))
  } }))
  async function plansHere(told) {
    let own; try { own = (await (await ownPlans()).list()).plans } catch {}
    if (!told?.plans) return told
    hosts = told.plans; if (!own) return told
    const from = marked(), plans = { ...own }; for (const [sig, p] of Object.entries(hosts)) if (!own[sig] || from[sig] !== markOf(p)) plans[sig] = p
    return { ...told, plans }
  }
  async function keepHere(input) {
    const p = await ownPlans(), r = await p.keep(input); if (!r.ok) return r
    const { plans } = await p.list(), from = { ...marked(), [input.sig]: markOf(hosts[input.sig]) }; marks = Object.fromEntries(Object.entries(from).filter(([sig]) => plans?.[sig]))
    try { localStorage.setItem(MARKS, JSON.stringify(marks)) } catch {} return r
  }

  async function request(name, input, opts = {}) {
    if (name === 'openChat' && chatId(input?.token)) return openHere(input.token)
    if (name === 'keepPlan') return keepHere(input).catch(() => ({ ok: false, refused: true })) // a browser that keeps nothing: the map is drawn all the same
    if (name === 'usageBot' && !usageDetails) return { missing: 'disabled' }
    // A note only right after a press: the panel may ask for something by itself.
    if (!READS.has(name)) { if (Date.now() - pressAt < 1500) { actionAt = Date.now(); readOnlyToast() } return { ok: false, reason: 'read_only' } }
    for (let i = 0; i < 2; i++) {
      await ensureSession()
      if (name === 'usageBot' && !usageDetails) return { missing: 'disabled' }
      const myUsageGen = usageDetailsGen
      const ac = new AbortController()
      let late = false
      const t = setTimeout(() => { late = true; ac.abort() }, opts.timeoutMs || 30000)
      const stop = () => ac.abort()
      opts.signal?.addEventListener?.('abort', stop)
      if (name === 'usageBot') usageBotInFlight.add(ac)
      let r, j
      try {
        r = await fetch('/api/request', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: ac.signal,
          headers: { 'content-type': 'application/json', 'x-bot-control-csrf': csrf },
          body: JSON.stringify({ name, input: input ?? {} })
        })
        // The answer's body can stop halfway too: it is read inside the time limit.
        if (r.ok) j = await r.json()
      } catch (e) {
        // Usage details turned off or toggled mid-flight: discard silently without marking the connection lost.
        if (name === 'usageBot' && (!usageDetails || usageDetailsGen !== myUsageGen)) return { missing: 'disabled' }
        // No answer, or none in time, counts as cut off: say so and connect again. A request the panel itself gave up does not.
        if (late || !ac.signal.aborted) lost()
        throw e
      } finally { clearTimeout(t); opts.signal?.removeEventListener?.('abort', stop); if (name === 'usageBot') usageBotInFlight.delete(ac) }
      if (r.ok) {
        if (name === 'usageBot' && (!usageDetails || usageDetailsGen !== myUsageGen)) return { missing: 'disabled' }
        if (name === 'snapshot' && j && !j.error) { dataAt = Date.now(); learnChats(j) }
        // Requests still work without a live line: the header must not call this Live.
        if (state === 'busy' && j && j.live && j.live.mode) { j.live = { mode: 'polling', label: I18.t('ui.offline'), reason: OFF_WHY().busy }; setTimeout(offlineWord) }
        return name === 'plans' ? plansHere(j) : keepNames(j)
      }
      if (name === 'usageBot' && (!usageDetails || usageDetailsGen !== myUsageGen)) return { missing: 'disabled' }
      const kind = await failed(r)
      if (kind === 'usage_details_off') return { missing: 'disabled' }
      if (kind === 'session' && i === 0) continue
      throw Error('http ' + r.status)
    }
  }

  // ---- Live: the worker's posts over SSE, with our own reconnect so a stop can be told from a drop ----
  function connect() {
    clearTimeout(retryT); retryT = 0; paused = false
    if (es) { es.close(); es = null }
    const mine = ++turn
    // Always refresh session state on reconnect so toggled settings (like web.usageDetails) apply at once.
    if (connectedOnce || state !== 'connecting') session = null
    ensureSession().then(s => {
      if (mine !== turn) return
      // Every place for a live line is taken by other devices: no use in knocking, look again in a while.
      if (s.busy) { session = null; busy(); return }
      const src = new EventSource('/api/events')
      es = src; heardAt = Date.now(); helloed = false
      const heard = () => { if (es === src) heardAt = Date.now() }
      for (const n of ['hello', 'live', 'orca', 'ping', 'usageDetails']) src.addEventListener(n, heard)
      src.addEventListener('usageDetails', e => {
        if (es !== src) return
        let d = {}; try { d = JSON.parse(e.data) } catch { return }
        if (typeof d.on === 'boolean') applyUsageDetails(d.on, d.gen)
      })
      src.addEventListener('hello', e => {
        let d = {}; try { d = JSON.parse(e.data) } catch {}
        if (es !== src) return
        helloed = true
        const restarted = !!boot && d.boot && d.boot !== boot
        boot = d.boot || boot
        if (typeof d.usageDetails === 'boolean') applyUsageDetails(d.usageDetails, d.usageDetailsGen)
        attempt = 0
        const was = state
        up()
        if (d.live && d.live.mode) emitLive({ mode: d.live.mode, label: d.live.label, reason: d.live.reason || '' })
        // Back after a drop or a restart: read everything again (what came meanwhile was missed).
        if (restarted || was === 'busy' || (connectedOnce && was !== 'live')) { emitLive({ reload: true }); flash(restarted ? I18.t('ui.botControlRestartedOnTheHostData') : I18.t('ui.reconnectedDataReloaded')) }
        connectedOnce = true
      })
      src.addEventListener('live', e => { let d; try { d = JSON.parse(e.data) } catch { return } if (d && typeof d === 'object' && (d.items || d.flows || d.workers || d.busy)) dataAt = Date.now(); emitLive(keepNames(d)) })
      src.addEventListener('orca', e => { let d; try { d = JSON.parse(e.data) } catch { return } if (d && typeof d.event === 'string') emit(d.event, d.payload) })
      src.addEventListener('bye', e => {
        let d = {}; try { d = JSON.parse(e.data) } catch {}
        src.close(); if (es !== src) return
        es = null
        // A newer page of this device took the place: this one waits for a press or for coming back to the front
        // (asking again by itself, the two would push each other out for ever).
        if (d.reason === 'replaced') { clearTimeout(retryT); down('busy', 'replaced'); paused = true; return }
        // Access changed: ask again at once, the answer says whether this device may still read.
        if (d.reason === 'access' || d.reason === 'devices changed') { session = null; connect(); return }
        down('stopped', d.reason || '')
        retry(1500)
      })
      src.onerror = () => {
        if (es !== src) return
        src.close(); es = null
        const opened = helloed
        // Ask why: a probe tells Tailscale's "nothing listens" (stopped) from no network (unreachable).
        probe(opened)
      }
    }).catch(() => { if (mine === turn) retry(refusedWait()) })
  }
  // The line is dead though nothing closed it (the Mac sleeps, the phone changed networks).
  function lost() {
    if (paused) return
    if (es) { es.close(); es = null }
    turn++
    down('unreachable'); retry()
  }
  setInterval(() => { if (es && Date.now() - heardAt > (helloed ? QUIET_MS : OPEN_MS)) lost() }, 2500)
  function busy() { down('busy', 'full'); retry(BUSY_MS) }
  async function probe(opened) {
    const mine = turn
    try {
      const r = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(ASK_MS) })
      if (mine !== turn) return
      if (r.ok) {
        session = null
        const j = await r.json().catch(() => ({}))
        if (typeof j.usageDetails === 'boolean') applyUsageDetails(j.usageDetails, j.usageDetailsGen)
        if (j.busy) { if (mine === turn) busy(); return }
        // The line never opened though the server answers: not at once again and again.
        if (mine === turn) retry(opened ? 300 : undefined)
        return
      }
      const kind = await failed(r)
      retry(kind === 'refused' ? refusedWait() : undefined)
    } catch { if (mine === turn) { down('unreachable'); retry() } }
  }
  const refusedWait = () => state !== 'refused' ? undefined : why === 'no_identity' ? 15000 : 60000
  function retry(ms) {
    clearTimeout(retryT)
    const wait = ms ?? Math.min(15000, 1000 * 2 ** Math.min(attempt++, 4))
    retryT = setTimeout(connect, wait)
  }
  function up() { state = 'live'; why = ''; paint() }
  const OFF_WHY = () => ({ stopped: I18.t('ui.botControlIsNotRunningOnThe'), refused: I18.t('ui.accessRefused'), busy: I18.t('ui.tooManyPagesAreOpen'), unreachable: I18.t('ui.theHostIsNotReachable') })
  function offlineWord() { const lv = document.querySelector('#live .lv'); if (lv && state !== 'live') lv.textContent = I18.t('ui.offline') }
  function down(next, reason = '') {
    if (paused && next !== 'refused') return
    if (state === 'refused' && next !== 'refused' && next !== 'busy') return
    const changed = state !== next
    state = next; why = reason
    if (changed) {
      // The header goes from Live to Polling (with the reason in its tooltip) and its word to Offline.
      emitLive({ mode: 'polling', label: I18.t('ui.offline'), reason: OFF_WHY()[next] })
      requestAnimationFrame(offlineWord)
    }
    paint()
  }

  // ---- The connection bar (fixed at the bottom; it never moves the page) ----
  let bar = null
  function ensureBar() {
    if (bar || !document.body) return bar
    bar = document.createElement('div')
    bar.id = 'web-conn'; bar.className = 'web-conn'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite'); bar.hidden = true
    bar.innerHTML = '<i class="wc-dot" aria-hidden="true"></i><span class="wc-t"></span><button type="button" class="wc-retry"></button>'
    bar.querySelector('.wc-retry').onclick = () => { attempt = 0; session = null; if (state !== 'refused') state = 'connecting'; paint(); connect() }
    document.body.appendChild(bar)
    return bar
  }
  function text() {
    const since = dataAt ? ' '+I18.t('web.last',{t:hm(dataAt)+' '+tz(dataAt)}) : ''
    if (state === 'connecting') return I18.t('ui.connectingToTheHost')
    if (state === 'unreachable') return (navigator.onLine === false ? I18.t('ui.thisDeviceIsOffline') : I18.t('ui.canTReachTheHostCheckTailscale')) + since + I18.t('ui.retrying')
    if (state === 'stopped') return I18.t('ui.botControlIsnTRunningOnThe') + since + I18.t('ui.retrying')
    if (state === 'busy' && why === 'replaced') return I18.t('ui.pausedBotControlWasOpenedInAnother') + since + I18.t('ui.pressRetryNowToGoOnHere')
    if (state === 'busy') return I18.t('ui.tooManyBotControlPagesAreOpen') + since + I18.t('ui.tryingAgainEvery10Seconds')
    if (state === 'refused' && why === 'no_devices') return I18.t('ui.noDeviceIsAllowedYetAddThis')
    if (state === 'refused') return I18.t('web.refused',{why:why?' ('+why+')':''})
    return ''
  }
  function paint() {
    const b = ensureBar(); if (!b) return
    root.dataset.webConn = state
    if (state === 'live') { if (!flashT) b.hidden = true; return }
    clearTimeout(flashT); flashT = 0
    b.className = 'web-conn wc-' + (state === 'busy' ? 'stopped' : state)
    b.querySelector('.wc-t').textContent = text()
    b.querySelector('.wc-retry').textContent = I18.t('ui.retryNow')
    b.querySelector('.wc-retry').hidden = state === 'connecting'
    // "Connecting" shows only if it takes a while (no flash on every load).
    if (state === 'connecting' && shownState !== 'connecting') { shownState = state; setTimeout(() => { if (state === 'connecting') b.hidden = false }, 1500); return }
    shownState = state
    b.hidden = false
    root.style.setProperty('--web-conn-h', b.offsetHeight + 'px')
  }
  function flash(msg) {
    const b = ensureBar(); if (!b) return
    clearTimeout(flashT)
    b.className = 'web-conn wc-ok'; b.querySelector('.wc-t').textContent = msg; b.querySelector('.wc-retry').hidden = true; b.hidden = false
    flashT = setTimeout(() => { flashT = 0; if (state === 'live') b.hidden = true }, 3500)
  }
  setInterval(() => { if (state === 'unreachable' || state === 'stopped') paint() }, 30000)

  // ---- Read-only: presses on actions say so instead of doing anything ----
  let toastT = 0
  let note = READ_ONLY()
  function readOnlyToast(text = READ_ONLY()) {
    note = text
    const el = document.getElementById('toast'); if (!el) return
    el.textContent = note; el.hidden = false
    clearTimeout(toastT); toastT = setTimeout(() => { if (el.textContent === note) el.hidden = true }, 3500)
  }
  const ACTION_SEL = '[data-act="chat"],[data-act="worker"],[data-act="item"],[data-act="pick"],[data-act="undo"],[data-act="again"],[data-act="toggle-opt"],[data-act="pick-bundle"],[data-act="draft-copy"],[data-act="draft-open"],[data-act="draft-cancel"],[data-act="stale-copy"],[data-act="stale-dismiss"],.d-open,.d-head .chat,.pk-chat'
  const CHAT_SEL = '[data-act="chat"],.d-open,.d-head .chat,.pk-chat'
  for (const n of ['pointerdown', 'keydown', 'click']) window.addEventListener(n, () => { pressAt = Date.now() }, true)
  window.addEventListener('click', e => {
    const el = e.target?.closest?.(ACTION_SEL)
    if (!el) return
    const chat = el.matches(CHAT_SEL), token = !chat ? '' : (el.matches('.d-open') ? document.querySelector('#detail .d-head .chat') : el)?.dataset.token
    if (chat && chatId(token)) return // the panel asks for it, and request() above makes the link
    e.preventDefault(); e.stopImmediatePropagation()
    actionAt = Date.now(); readOnlyToast(chat && chats && token ? HOME_ONLY() : READ_ONLY())
  }, true)
  // A path not caught above (an attention mark that opens an item, a key): the panel's own "could not
  // open" toast right after an action request becomes the read-only note.
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('toast')
    if (el) new MutationObserver(() => { if (Date.now() - actionAt < 1500 && el.textContent !== note && !el.hidden) { el.textContent = note } }).observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
    paint()
  })

  // ---- Touch: a tap opens details (no hover cards, they would stay open over the page); a sideways
  // swipe on the Work list, the bot list or the project bar switches projects, as a trackpad swipe does in Orca
  // (same 12 % of the width, or a quick flick). On the map in space a sideways drag turns it, as in Orca; the grouped list swipes too.
  addEventListener('pointerdown', e => root.classList.toggle('bc-touch', e.pointerType === 'touch' || e.pointerType === 'pen'), true)
  let sw = null
  addEventListener('touchstart', e => {
    sw = null
    if (e.touches.length !== 1) return
    const zone = e.target?.closest?.('#now:not([hidden]), .proj-bar, #bot-list:not([hidden])')
    if (!zone || e.target.closest('input, textarea, [contenteditable], .nt-list')) return
    for (let el = e.target; el && el !== zone; el = el.parentElement)
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return
    sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now(), dx: 0, axis: null, w: zone.clientWidth || innerWidth }
  }, { passive: true, capture: true })
  addEventListener('touchmove', e => {
    if (!sw || e.touches.length !== 1) { sw = null; return }
    const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y
    if (!sw.axis && Math.abs(dx) + Math.abs(dy) >= 10) sw.axis = Math.abs(dx) >= Math.abs(dy) * 1.4 ? 'x' : 'y'
    sw.dx = dx
  }, { passive: true, capture: true })
  addEventListener('touchend', () => {
    const s = sw; sw = null
    if (!s || s.axis !== 'x') return
    const ms = Math.max(1, performance.now() - s.t)
    if (Math.abs(s.dx) < s.w * 0.12 && !(Math.abs(s.dx) >= 40 && Math.abs(s.dx) / ms >= 0.6)) return
    const tabs = [...document.querySelectorAll('.proj-tab')], cur = tabs.findIndex(b => b.getAttribute('aria-selected') === 'true')
    tabs[cur + (s.dx < 0 ? 1 : -1)]?.click()
  }, { passive: true, capture: true })
  addEventListener('touchcancel', () => { sw = null }, { passive: true, capture: true })

  // ---- Back to the page after a while (a phone locks, a tab sleeps): reconnect and read again ----
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    if (es && Date.now() - heardAt > QUIET_MS) lost()
    if (state !== 'live' || !es) { attempt = 0; connect() }
    else if (hiddenAt && Date.now() - hiddenAt > 60000) emitLive({ reload: true })
    hiddenAt = 0
  })
  addEventListener('online', () => { if (paused) return; attempt = 0; connect() })
  addEventListener('offline', () => down('unreachable'))

  const store = {
    async get(key) {
      // The worker's saved map (it saves it itself); the rest is this browser's own (view state).
      if (key === 'lastSnapshot') { try { return await request('saved', {}, { timeoutMs: 15000 }) } catch { return null } }
      try { return JSON.parse(localStorage.getItem(UI_PREFIX + key) || 'null') } catch { return null }
    },
    async set(key, value) {
      if (key === 'lastSnapshot') return
      try { localStorage.setItem(UI_PREFIX + key, JSON.stringify(value)) } catch {}
    }
  }
  window.orca = {
    api: { major: 1, minor: 10 },
    get locale() { return navigator.language || 'en-US' },
    web: { labels:paint, readOnly: true, opensChat: token => !!chatId(token), get usageDetails() { return usageDetails }, get state() { return state } },
    on(name, fn) {
      if (!events.has(name)) events.set(name, new Set())
      events.get(name).add(fn)
      return { dispose() { events.get(name)?.delete(fn) } }
    },
    plugin: {
      request,
      on(name, fn) { if (name === 'live') liveFns.add(fn); return { dispose() { liveFns.delete(fn) } } }
    },
    storage: store,
    settings: { async get() { return null } },
    shell: {
      async openExternal(url) {
        if (!/^https:\/\/github\.com\//.test(String(url || ''))) return { opened: false, reason: 'not_allowed' }
        window.open(url, '_blank', 'noopener,noreferrer')
        return { opened: true }
      }
    }
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => emit('theme', {}))
  connect()
})()
