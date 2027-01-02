// The Bots tab owns the view. A narrow window never overwrites the wider choice.
const botList = (() => {
  const box=$('#bot-list'), tools=$('#bot-tools'), choice=$('#view-choice')
  const roster=$('#bot-roster'),now=$('#bot-now')
  const find=$('#bot-find')
  const number={format:I18.number}
  const toggle=$('#look-toggle'),options=$('#look-options'),glyph={compact:'☰',first:'▤',detailed:'☷'}
  function labels(){
  find.placeholder=T.list.find
  find.setAttribute('aria-label',T.list.search)
  choice.setAttribute('aria-label',T.list.view)
  choice.firstElementChild.textContent=T.list.map
  choice.lastElementChild.textContent=T.list.list
  options.replaceChildren()
  options.setAttribute('aria-label',T.list.look)
  for(const look of Object.keys(glyph)){
    const b=document.createElement('button')
    b.dataset.look=look
    b.textContent=T.list[look]
    const help=document.createElement('small')
    help.textContent=T.list[look+'Help']
    b.append(help);options.append(b)
    b.onclick=()=>{menu(false);choosePref({listLook:look});if(toggle.offsetWidth)toggle.focus({preventScroll:true})}
  }
  }
  labels()
  function menu(open){
    toggle.setAttribute('aria-expanded',open)
    if(open)options.querySelector('[aria-pressed=true]')?.focus()
  }
  toggle.onclick=()=>menu(toggle.getAttribute('aria-expanded')!=='true')
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#look-choice'))menu(false)})
  $('#look-choice').onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();menu(false);toggle.focus()}}
  function changed(){
    if(!data?.lastSaid){roster.replaceChildren();previous=''}
    drawMap()
    if(!box.hidden)mark(true)
  }
  const state={selected:'',closed:new Set(),respond:new Set(),expanded:new Set(), query:'', filter:''}
  let previous='',lastNow='',priorityPage='',priority=[],pointed=false,redrawing=false
  now.onpointerenter=()=>pointed=true
  now.onpointerleave=()=>{pointed=false;draw()}
  now.addEventListener('focusout',()=>{if(!redrawing)queueMicrotask(draw)})
  function priorityHtml(model){
    now.hidden=prefsNow.listLook!=='first'
    if(priorityPage!==ui.project){
      priorityPage=ui.project
      priority=[]
      now.scrollTop=0
      choiceLayout.forget(now)
    }
    const freeze=pointed||now.contains(document.activeElement)||priority.some(r=>r.decisions.some(t=>heldPick(answers.get(aKey(t)))))
    priority=now.hidden?[]:listRows.urgent(model.shown,freeze?priority:null)
    return now.hidden?'':listLooks.now(priority,state)
  }
  // The option panes stay attached so the browser keeps their scroll, focus
  // and column breaks. Refresh the header and worker information by bot id.
  function updateLines(region,html){
    const next=document.createElement('template')
    next.innerHTML=html
    const entries=root=>[...root.querySelectorAll('.bl-entry')]
    const fresh=new Map(entries(next.content).map(e=>[e.dataset.row,e]))
    const projects=new Map([...next.content.querySelectorAll('.bl-project')].map(e=>[e.dataset.listProject,e]))
    for(const section of region.querySelectorAll('.bl-project')){
      const head=projects.get(section.dataset.listProject)?.querySelector('h3')
      if(head)section.querySelector('h3').replaceWith(head)
    }
    for(const e of entries(region)){
      const line=fresh.get(e.dataset.row)
      if(!line){
        e.style.height=e.getBoundingClientRect().height+'px'
        e.replaceChildren()
        continue
      }
      fresh.delete(e.dataset.row)
      e.dataset.state=line.dataset.state
      e.classList.toggle('bl-finished',line.classList.contains('bl-finished'))
      e.querySelector('.bl-line')?.replaceWith(line.querySelector('.bl-line'))
      const pane=e.querySelector('.bl-response')
      if(pane){
        const seen=new Set([...pane.querySelectorAll('.dq')].map(q=>q.dataset.task))
        const added=[...line.querySelectorAll('.bl-response .dq')].filter(q=>!seen.has(q.dataset.task))
        if(added.length){
          // More questions for this same bot remain reachable by wheel and
          // keyboard without changing the column balance or the next row.
          pane.style.height=pane.getBoundingClientRect().height+'px'
          pane.append(...added)
        }
      }
      const sub=line.querySelector('.bl-sub')
      if(sub)e.querySelector('.bl-sub')?.replaceWith(sub)
    }
    if(region===now)for(const line of fresh.values())now.append(line)
  }
  function draw(interactive=false){
    if(interactive)dropHold(box)
    if(box.hidden||ui.tab!=='map'||held(box,draw))return
    if(interactive){choiceLayout.forget(roster);choiceLayout.forget(now)}
    if(prefsNow.listFilters==='off')state.filter=''
    const rows=data.bots.filter(id=>onPage(id)&&!prefsNow.hiddenBots?.includes(id)).map(id=>listRows.row({...peekFacts(id),replies:st.replies.filter(r=>r.bot===id)},botMeta(id),t=>ask(t).text||t.title))
    const visible=prefsNow.hideIdle==='on'&&!state.query?rows.filter(r=>r.rank!==3):rows
    const model=listRows.group(visible,layoutTable(layoutNow),data.meta||{},state.query,state.filter,prefsNow.listSort)
    for(const b of tools.querySelectorAll('[data-only]')){
      const k=b.dataset.only,n=model.counts[k]
      const label=fill(T.list[k],{n:number.format(n)})
      b.querySelector('b').textContent=number.format(n)
      b.querySelector('span').textContent=label
      b.title=label
      b.setAttribute('aria-pressed',state.filter===k)
      b.setAttribute('aria-label',label)
    }
    const html=listLooks.roster(model,state),urgent=priorityHtml(model)
    const keepRows=!interactive&&previous!==html&&choiceLayout.hold(roster,draw)
    const keepNow=!interactive&&lastNow!==urgent&&choiceLayout.hold(now,draw)
    if(previous===html&&urgent===lastNow){
      if(!now.hidden)listLooks.fitNames(roster)
      return mark()
    }
    const active=document.activeElement
    const region=now.contains(active)?now:roster
    const entry=active.closest('[data-row]'), group=active.dataset.group
    const action=active.dataset.k?'[data-k="'+CSS.escape(active.dataset.k)+'"]':
      active.closest('.dq')?'[data-task="'+CSS.escape(active.closest('.dq').dataset.task)+'"] [data-act="'+CSS.escape(active.dataset.act||'')+'"]'+(active.dataset.i?'[data-i="'+CSS.escape(active.dataset.i)+'"]':''):null
    const focus=entry?'[data-row="'+CSS.escape(entry.dataset.row)+'"] '+(action|| (active.hasAttribute('data-answer-toggle')?'[data-answer-toggle]':active.hasAttribute('data-expand')?'[data-expand]':active.dataset.act==='bot'?'[data-act=bot]':'.bl-home')):
      group?'[data-group="'+CSS.escape(group)+'"]':null
    // A bot may occur twice and the order can change between snapshots.
    const panes=()=>[...box.querySelectorAll('.bl-sub,.bl-response')]
    const paneKey=e=>JSON.stringify([now.contains(e),e.closest('[data-row]').dataset.row,e.className])
    const scroll=new Map(panes().map(e=>[paneKey(e),e.scrollTop]))
    redrawing=true
    if(keepRows){previous=null;updateLines(roster,html)}
    else if(previous!==html){previous=html;roster.innerHTML=html}
    if(keepNow){lastNow=null;updateLines(now,urgent)}
    else if(lastNow!==urgent){
      const top=now.scrollTop
      const heights=new Map([...now.querySelectorAll('.bl-entry')].map(e=>[e.dataset.row,e.offsetHeight]))
      lastNow=urgent;now.innerHTML=urgent
      for(const e of now.querySelectorAll('.bl-finished'))e.style.minHeight=(heights.get(e.dataset.row)||0)+'px'
      now.scrollTop=top
    }
    if(!keepRows&&!now.hidden)listLooks.fitNames(roster)
    for(const e of panes())e.scrollTop=scroll.get(paneKey(e))||0
    mark()
    if(focus&&!active.matches('.opt,[data-reselect],.opt-other-in')&&!active.closest('.dq'))region.querySelector(focus)?.focus({preventScroll:true})
    redrawing=false
  }
  function show(){
    const list=mapListOn()
    box.dataset.look=prefsNow.listLook
    toggle.textContent=glyph[prefsNow.listLook]
    toggle.setAttribute('aria-label',T.list.look)
    toggle.title=T.list[prefsNow.listLook]
    for(const b of options.children)b.setAttribute('aria-pressed',b.dataset.look===prefsNow.listLook)
    tools.hidden=false
    choice.hidden=innerWidth<640
    choice.firstElementChild.setAttribute('aria-pressed',!list)
    choice.lastElementChild.setAttribute('aria-pressed',list)
    if(!list){priority=[];pointed=false}
    const entering=list&&!map.hidden
    if(entering){hidePeek();botMap?.suspend();setHover({bot:null,edge:null,work:null})}
    map.hidden=list
    box.hidden=!list
    $('#mapview').classList.toggle('listed',list)
    if(list){if(entering)linesGone();draw()}
    return list
  }
  const entries=()=>[...roster.querySelectorAll('.bl-entry')]
  function mark(scroll=false){
    const list=entries()
    const current=list.find(e=>e.dataset.row===state.selected)
    for(const e of list)e.classList.toggle('bl-selected',e===current)
    if(scroll)current?.firstElementChild.scrollIntoView({block:'nearest'})
    return current
  }
  function search(){
    priority=[]
    state.query=find.value
    draw(true)
    state.selected=entries()[0]?.dataset.row||''
    mark(true)
  }
  find.oninput=search
  for(const b of tools.querySelectorAll('[data-only]'))b.onclick=()=>{
    state.filter=state.filter===b.dataset.only?'':b.dataset.only
    search()
  }
  let composing=false
  find.oncompositionstart=()=>composing=true
  find.oncompositionend=()=>composing=false
  document.addEventListener('keydown',e=>{
    if(box.hidden||ui.tab!=='map'||!box.offsetWidth||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||composing||e.keyCode===229)return
    if(e.key==='/'&&!typing(e.target)){e.preventDefault();find.focus();find.select();return}
    if(e.target!==find&&!e.target.matches('.bl-home'))return
    const list=entries(),i=list.findIndex(el=>el.dataset.row===state.selected)
    if(e.key==='Escape'){
      const back=ui.findList&&!find.value&&!asideOn()
      find.value='';search()
      if(back){ui.findList=false;drawMap();choice.firstElementChild.focus()}
      else find.focus()
    }
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      state.selected=list[clampN(i+(e.key==='ArrowDown'?1:-1),0,list.length-1)]?.dataset.row||''
      const current=mark(true)
      if(e.target!==find)current?.querySelector('.bl-home').focus()
    }else if(e.key==='Enter'&&e.target===find){
      const b=list[i]?.querySelector('.bl-home')
      if(b&&!b.disabled&&trusted(e))openChat(b,b.dataset.token,b.dataset.who)
    }else if(i>=0&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){
      if(e.key==='ArrowRight')state.expanded.add(state.selected)
      else state.expanded.delete(state.selected)
      draw(true)
    }else return
    e.preventDefault();e.stopPropagation()
  },true)
  box.addEventListener('focusin',e=>{
    const id=e.target.closest('[data-row]')?.dataset.row
    if(id){state.selected=id;mark()}
  })
  holdPresses(box)
  choice.onclick=e=>{
    if(!e.target.matches('button'))return
    const botView=e.target===choice.lastElementChild?'list':'map'
    if(ui.findList){
      ui.findList=false
      if(botView===prefsNow.botView){drawMap();return}
    }
    choosePref({botView})
  }
  box.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.dataset.group){
      dropHold(box)
      const folded=new Set(prefsNow.listFolded),key=b.dataset.group
      if(folded.has(key))folded.delete(key)
      else folded.add(key)
      choosePref({listFolded:[...folded].slice(-200)})
    }else if(b.hasAttribute('data-answer-toggle')){
      const id=b.closest('[data-row]').dataset.row
      const toggled=now.contains(b)?state.closed:state.respond
      if(toggled.has(id))toggled.delete(id)
      else toggled.add(id)
    }else if(b.hasAttribute('data-expand')){
      const id=b.closest('[data-row]').dataset.row
      if(state.expanded.has(id))state.expanded.delete(id)
      else state.expanded.add(id)
    }else return
    dropHold(box);draw(true)
  })
  return {show,changed,labels,draw}
})()
