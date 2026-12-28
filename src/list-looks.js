// List markup. A name always has the same space, even while a badge changes.
const listLooks = (() => {
  const words=T.list
  const numbers={format:I18.number}
  const units=['minute','hour','day'].map(unit=>({format:n=>I18.number(n,{style:'unit',unit,unitDisplay:'narrow'})}))
  const age = at => {
    if (!at) return ''
    const m = Math.max(1, Math.round((Date.now() - at) / 60000))
    return m < 60 ? units[0].format(m) : m < 1440 ? units[1].format(Math.floor(m/60)) : units[2].format(Math.floor(m/1440))
  }
  const counts = c => '<span class="bl-count">'+(c.answer ? '<span class="bl-answer">◆ '+numbers.format(c.answer)+'</span>' : '')+
    (c.stuck ? '<span class="bl-stuck">◔ '+numbers.format(c.stuck)+'</span>' : '')+(c.working ? '<span class="bl-on">● '+numbers.format(c.working)+'</span>' : '')+'</span>'
  function children(r) {
    const f = r.facts
    const worker = w => '<button '+(f.readOnly ? 'disabled' : pkBtnAttrs(w.btn,w.tip))+'><span>'+safe(w.title)+'</span><small>'+safe(w.stateLabel)+'</small></button>'
    return '<div class="bl-sub">'+[...f.activeChats,...f.idleChats].map(c =>
      '<button '+pkBtnAttrs({act:'chat',token:c.token,who:r.id,disabled:!canChat(c.token)})+'><span>'+safe(c.name)+'</span><small>'+age(c.at)+'</small></button>'+
      '<div>'+c.workers.map(worker).join('')+'</div>').join('')+f.unlinked.map(worker).join('')+'</div>'
  }
  function line(r,s,priority=false) {
    const project=priority?pageTitle(botMeta(r.id)?.project||'shared'):''
    const id=safe(r.id), name=safe(project?r.name+' · '+project:r.name), expanded=s.expanded.has(r.id)
    const responding=priority?!s.closed.has(r.id):s.respond.has(r.id)
    const home=r.facts.home || r.facts.chats.find(c=>c.home)?.token
    const tone=r.answer?'bl-answer':r.failed?'bl-fail':r.stuck?'bl-stuck':''
    const title=r.title||(!orca.web&&prefsNow.prompts==='on'&&prefsNow.listLook==='detailed'&&!data.promptsOff&&Object.hasOwn(data.lastSaid||{},r.id)&&data.lastSaid[r.id])||''
    const fact=n=>'<span>'+(n?numbers.format(n):'')+'</span>'
    const facts=prefsNow.listLook==='detailed'?'<span class="bl-facts">'+fact(r.facts.chats.length)+fact(r.facts.bot.active?.workers)+fact(r.decisions.length+r.facts.waits.length)+'</span>':''
    const extra=(r.answer && responding && !r.finished?'<div class="bl-response">'+r.decisions.map(t=>r.facts.readOnly?'<p>'+safe(ask(t).text)+'</p>':decisionBlock(t)).join('')+'</div>':'')+
      (expanded?children(r):'')
    const badge=r.finished?'':r.answer?'◆':r.failed?'✕':r.stuck?'◔':''
    return '<div class="bl-entry'+(r.finished?' bl-finished':'')+'" data-state="'+safe(r.facts.bot.state)+'" data-row="'+id+'"><div class="bl-line '+tone+(r.rank===3?' bl-idle':'')+'">'+
      '<button class="bl-home" '+pkBtnAttrs({act:'chat',token:home,who:r.id,disabled:!canChat(home)},fill(words.open,{a:project?r.name+' · '+project:r.name}))+'>'+
      '<i class="bl-dot'+(r.working?' bl-on':'')+'"></i><span class="bl-icon">'+avatar(r.id)+'</span>'+
      '<b class="bl-name">'+name+'</b><span class="bl-task" title="'+safe(title)+'">'+safe(title)+'</span>'+
      '<small class="bl-extra">'+(r.extra?'+'+numbers.format(r.extra):'')+'</small>'+facts+'<time>'+age(r.at)+'</time></button>'+
      (r.answer&&!r.finished?'<button class="bl-mark" data-answer-toggle aria-label="'+fill(words.reply,{a:name})+'" aria-expanded="'+responding+'">'+(r.decisions.length>1?numbers.format(r.decisions.length):'◆')+'</button>':'<span class="bl-mark">'+badge+'</span>')+
      '<div class="bl-actions"><button data-expand aria-label="'+fill(words.expand,{a:name})+'" aria-expanded="'+expanded+'">'+(expanded?'⌄':'›')+'</button>'+
      '<button data-act="bot" data-bot="'+id+'" aria-label="'+fill(words.details,{a:name})+'">•••</button></div></div>'+
      (extra?'<div class="bl-more">'+extra+'</div>':'')+'</div>'
  }
  function roster(model,s) {
    const heading=prefsNow.listLook==='detailed'?'<div class="bl-head">'+words.headings.map(h=>'<span>'+safe(h)+'</span>').join('')+'</div>':''
    const projects=model.projects.map(p=>{
      const side=PLACE_NAMES[layoutNow.projects.find(x=>x.id===p.id)?.side]
      const color=side?'var(--'+side+'-comet)':'var(--mut)'
      return '<section class="bl-project" data-list-project="'+safe(p.id)+'"><h3 style="--stripe:'+safe(color)+'">'+safe(p.title)+counts(p.counts)+'</h3><div class="bl-groups">'+
        p.groups.map(g=>{
          const finding=!!(s.query.trim()||s.filter)
          const open=finding||!prefsNow.listFolded.includes(g.key)
          return '<section class="bl-group"><button class="bl-fold" '+(finding?'disabled ':'')+'data-group="'+safe(g.key)+'" aria-expanded="'+open+'">'+
            (open?'▾ ':'▸ ')+safe(g.title)+(open?'':counts(g.counts))+'</button>'+
            (open?'<div class="bl-members">'+g.rows.map(r=>line(r,s)).join('')+'</div>':'')+'</section>'
        }).join('')+'</div></section>'
    }).join('')
    return projects?heading+projects:'<p class="bl-empty">'+safe(data.macOnly?T.macOnly:!data.bots.length?T.noBots:words.empty)+'</p>'
  }
  function now(rows,s){
    return '<h3>'+safe(words.now)+'</h3>'+(rows.map(r=>line(r,s,true)).join('')||'<p class="bl-empty">'+safe(words.quiet)+'</p>')
  }
  // Always measure bold names and reserve the mark, including while idle.
  function fitNames(roster){
    const first=roster.querySelector('.bl-name')
    if(!first)return
    const ink=document.createElement('canvas').getContext('2d'),style=getComputedStyle(first)
    ink.font='700 '+style.fontSize+' '+style.fontFamily
    const touch=matchMedia('(pointer:coarse)').matches
    const fits=[...roster.querySelectorAll('.bl-members')].map(group=>[group,group.clientWidth])
    for(const [group,width] of fits){
      let right=false
      for(const e of group.children){
        const w=ink.measureText(e.querySelector('.bl-name').textContent).width
        const long=w+60+(touch?42:0)>(width-8)/2
        e.classList.toggle('bl-long',long)
        e.classList.toggle('bl-right',!long&&right)
        right=!long&&!right
      }
    }
  }
  return { roster, now, fitNames }
})()
