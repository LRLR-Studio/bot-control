// The timeline under Work (look.timeline): one line per bot for the last 24 hours, drawn from what the panel already has. It asks for
// nothing and stores nothing. Classic script loaded after panel-later.js.
// Reads from panel.js: $, data, st, jobs, flows, ui, nowEl, safe, avatar, nameOf, scopedBotSet, held, holdPresses, answers, clockText, span, booted, paneHidden, drawNow, keep, saveUi, formatTz, tzParts;
// day-rows.js: BotDay; panel-later.js: lastedFor; panel-settings.js: prefsNow (when called).
// Provides: dayView { sync }.
const dayView=(()=>{
 const el=$('#day'),choice=$('#day-choice'),MIN=60000,opened=new Set();
 let drawn='',timer=0;
 holdPresses(el);
 const shown=()=>prefsNow.timeline==='on'&&ui.tab==='now'&&!!ui.day;
 function sync(){
  const on=prefsNow.timeline==='on'&&ui.tab==='now',show=shown();
  choice.hidden=!on;el.hidden=!show;nowEl.classList.toggle('day-on',show);
  for(const b of choice.children)b.setAttribute('aria-pressed',String((b.dataset.day==='timeline')===!!ui.day));
  clearTimeout(timer);
  if(show&&st&&data){draw();timer=setTimeout(()=>{if(booted&&!paneHidden())sync()},MIN)}
 }
 const hour=ms=>formatTz(ms,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 // Every third full hour where the reader is; in a narrow panel every sixth.
 function axis(since,at){
  let h='';
  for(let t=Math.ceil(since/(15*MIN))*15*MIN;t<at;t+=15*MIN){
   const p=tzParts(t),x=(t-since)/(at-since)*100;
   if(p.mi||p.h%3||x<3||x>90)continue;
   h+='<span'+(p.h%6?' class="dy-odd"':'')+' style="left:'+x.toFixed(2)+'%">'+safe(hour(t))+'</span>';
  }
  return '<div class="dy-axis" aria-hidden="true"><div class="dy-hours">'+h+'<span class="dy-now">'+safe(data.cached?hour(at):I18.t('usage.timelineNow'))+'</span></div><span class="dy-s">'+safe(I18.t('work.worker'))+'</span></div>';
 }
 function draw(){
  if(held(el,draw))return;
  // To the minute, so nothing is drawn again while nothing changed. A saved map ends where it was saved.
  const at=data.cached?data.at:Math.floor(Date.now()/MIN)*MIN+MIN,since=at-window.BotDay.DAY;
  const scope=scopedBotSet(),bots=data.bots.filter(id=>scope.has(id));
  const sent=new Map([...answers].filter(([,p])=>p.phase==='sent').map(([k,p])=>[k,p.at]));
  const rows=window.BotDay.rows({bots,st,jobs,flows,sent,at});
  const bar=(cls,from,to)=>{const a=Math.max(0,(from-since)/(at-since)*100),b=Math.min(100,(to-since)/(at-since)*100);return '<i class="'+cls+'" style="left:'+a.toFixed(2)+'%;width:'+Math.max(0,b-a).toFixed(2)+'%"></i>'};
  // Without a start or an end only the known moment is marked.
  const work=p=>p.noStart&&p.live?(p.held?bar('dy-w held',p.held,at):'<i class="dy-o"></i>'):p.noStart||p.noEnd?bar('dy-w est',p.from||p.to,p.from||p.to):
   bar('dy-w'+(p.est?' est':''),p.from,p.held||p.to)+(p.held?bar('dy-w held',p.held,p.to):'');
  const ask=a=>a.noStart?bar('dy-a est',at,at):bar('dy-a'+(a.known?'':' est'),a.from,a.to);
  const ticks=r=>[...new Set(r.messages.map(t=>((t-since)/(at-since)*100).toFixed(1)))].map(x=>'<i class="dy-m" style="left:'+x+'%"></i>').join('');
  const track=h=>'<span class="dy-t" aria-hidden="true">'+h+'</span>';
  const totalOf=r=>r.total?lastedFor(r.total):'';
  const total=r=>totalOf(r)?(r.about?I18.t('day.about',{t:totalOf(r)}):totalOf(r)):'';
  const note=r=>r.unread?I18.t('day.unread'):r.remote?I18.t('day.remote'):r.empty?I18.t('day.none'):'';
  const says=r=>[r.work.length&&I18.t('day.worked',{n:I18.number(r.work.length),t:total(r)||I18.t('ui.unknown')}),r.own&&I18.t('day.own'),
   r.asks.length&&I18.t('day.asks',{n:I18.number(r.asks.length)}),r.messages.length&&I18.t('day.messages',{n:I18.number(r.messages.length)}),note(r)].filter(Boolean).join(' · ');
  const times=p=>[p.noStart?I18.t('day.noStart'):clockText(p.earlier||p.from),p.live?I18.t('usage.timelineNow'):p.noEnd?I18.t('day.noEnd'):p.est?I18.t('day.about',{t:clockText(p.to)}):clockText(p.to)].join(' – ');
  const lane=(name,h,say)=>'<div class="dy-lane"><span title="'+safe(name)+'">'+safe(name)+'</span>'+track(h)+'<span class="dy-say">'+safe(say)+'</span></div>';
  const more=r=>'<div class="dy-more">'+r.work.map(p=>lane((p.number?'#'+p.number+' ':'')+(p.title||I18.t('work.worker')),work(p),(p.held?I18.t('day.held'):I18.status(p.status))+' · '+times(p))).join('')+
   r.asks.map(a=>lane('#'+a.number+' '+a.title,ask(a),I18.t(a.answered?'day.answered':a.putOff?'later.title':'day.ask')+' · '+(a.noStart?I18.t('day.noStart'):a.known?clockText(a.earlier||a.from):I18.t('day.before',{t:clockText(a.earlier||a.from)}))+(a.answered?' – '+clockText(a.to):''))).join('')+
   (r.messages.length?lane(I18.t('day.message'),ticks(r),I18.t('day.messages',{n:I18.number(r.messages.length)})):'')+
   (r.own||note(r)?'<p>'+safe([r.own&&I18.t('day.own'),note(r)].filter(Boolean).join(' · '))+'</p>':'')+
   '<button type="button" class="lnk" data-act="bot" data-bot="'+safe(r.bot)+'">'+safe(I18.t('day.details'))+'</button></div>';
  const row=r=>{const open=opened.has(r.bot),say=says(r);
   return '<li class="dy-row"><button type="button" class="dy-h" data-day-bot="'+safe(r.bot)+'" aria-expanded="'+open+'" aria-label="'+safe(nameOf(r.bot)+': '+say)+'" title="'+safe(say)+'"><span class="dy-n">'+avatar(r.bot)+'<span>'+safe(nameOf(r.bot))+'</span></span>'+
    track(r.work.map(work).join('')+(r.own?'<i class="dy-o"></i>':'')+r.asks.map(ask).join('')+ticks(r))+'<span class="dy-s">'+safe(total(r)||note(r))+'</span></button>'+(open?more(r):'')+'</li>'};
  const waits=rows.flatMap(r=>r.asks).filter(a=>!a.answered),off=waits.filter(a=>a.putOff).length,open=waits.length-off;
  const key=(cls,k)=>'<li><i class="'+cls+'"></i>'+safe(I18.t(k))+'</li>';
  const html='<div class="dy-top"><h2>'+safe(I18.t('day.title'))+'</h2>'+(open?'<b>'+safe(I18.t('day.asks',{n:I18.number(open)}))+'</b>':'')+(off?'<span>'+safe(I18.t('later.title')+' '+I18.number(off))+'</span>':'')+(data.cached?'<span>'+safe(I18.t('day.saved',{t:clockText(at)}))+'</span>':'')+'</div>'+
   '<ul class="dy-key">'+key('dy-w','day.work')+key('dy-w est','day.est')+key('dy-w held','day.held')+key('dy-o','day.live')+key('dy-a','day.ask')+key('dy-a est','day.askEst')+key('dy-m','day.message')+'</ul>'+
   axis(since,at)+'<ul class="dy-rows">'+rows.map(row).join('')+'</ul><p class="dy-foot">'+safe([I18.t('day.blank'),I18.t('day.limits'),data.part?I18.t('day.part'):''].filter(Boolean).join(' '))+'</p>';
  if(html===drawn&&el.firstChild)return;
  drawn=html;
  const a=el.contains(document.activeElement)&&document.activeElement,bot=a&&(a.dataset.dayBot||a.dataset.bot),inner=a&&!a.dataset.dayBot;
  el.innerHTML=html;
  if(bot)el.querySelector((inner?'[data-act=bot][data-bot="':'[data-day-bot="')+CSS.escape(bot)+'"]')?.focus({preventScroll:true});
 }
 choice.onclick=e=>{
  const b=e.target.closest('[data-day]');if(!b)return;
  ui.day=b.dataset.day==='timeline';sync();if(!ui.day)keep(()=>drawNow());saveUi();
 };
 el.addEventListener('click',e=>{
  const b=e.target.closest('[data-day-bot]');if(!b)return;
  const id=b.dataset.dayBot;if(!opened.delete(id))opened.add(id);
  sync();
 });
 return {sync};
})();
