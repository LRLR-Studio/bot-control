// Classic scripts for the frame and the worker. Each resource is local and contains text only.
// A message is interpolated once. Values (including questions and labels) never become templates.
;(root => {
  const catalogs = new Map(), formats = new Map()
  const load = (tag, messages) => catalogs.set(tag, Object.freeze(messages))
  function resolve(tag) {
    if (typeof tag !== 'string') return 'en'
    try {
      const locale = new Intl.Locale(tag)
      if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN'
      return catalogs.has(locale.language) ? locale.language : 'en'
    } catch { return 'en' }
  }
  function create() {
    let lang = 'en'
    function choose(choice, host) {
      const next = choice === 'auto' ? resolve(host) : catalogs.has(choice) ? choice : 'en'
      if (lang === next) return false
      lang = next
      return true
    }
    function format(Type, opts) {
      const key = lang + Type.name + JSON.stringify(opts)
      if (!formats.has(key)) formats.set(key, new Type(lang, opts))
      return formats.get(key)
    }
    const number = (n, opts) => format(Intl.NumberFormat, opts).format(n)
    const plural = n => format(Intl.PluralRules).select(n)
    function t(key, values = {}, quantity = values.n) {
      const table = catalogs.get(lang), fallback = catalogs.get('en')
      const entry = Object.hasOwn(table || {}, key) ? table[key] : Object.hasOwn(fallback || {}, key) ? fallback[key] : ''
      const tpl = typeof entry === 'string' ? entry : entry[plural(quantity)] || entry.other
      return tpl.replace(/\{(\w+)\}/g, (token, k) => Object.hasOwn(values, k) ? String(values[k] ?? '') : token)
    }
    const count = (key, n) => t('count.' + key, {n:number(n)}, n)
    const status = value => t('status.' + value) || value
    // Only the local panel receives a reason. The browser gets a generic notice.
    function warning(raw) {
      if (raw.key === 'remaining' && raw.code) return t('warning.remaining.' + raw.code) || t('warning.remaining')
      if (raw.key === 'write') {
        const file = raw.file === 'usage.remainingFile' ? 'layout.json: usage.remainingFile' : raw.file
        return t('warning.write', {file, code:t('warning.write.' + raw.code) || '—'})
      }
      return t('warning.' + raw.key, raw)
    }
    // Read labels when rendering, including after a change in an already open window.
    function bind(keys) {
      const target = Array.isArray(keys) ? [] : {}
      for (const [k, v] of Object.entries(keys))
        Object.defineProperty(target, k, typeof v === 'string' ? {enumerable:true, get:()=>t(v)} : {enumerable:true, value:bind(v)})
      return target
    }
    return { get lang() { return lang }, choose, t, count, status, warning, bind, number, plural, resolve, create, load }
  }
  root.BotState = { i18n: create() }
})(globalThis)
