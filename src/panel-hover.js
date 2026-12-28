// Hover card (#peek) and map pointer/focus surface bindings (extracted verbatim from panel.js; 0.13.0).
// Classic script loaded last after panel.js, panel-usage.js, panel-map.js, panel-tabs.js — no build step, no extra window globals.
// Reads from panel.js: focusBack, $, map, botMap, ui, data, st, CLOSED, T, EASE_IN, EASE_OUT, still, clampN, safe, fill, ago, lasted, clockText, phrase, nameOf, fullBotName, family, avatar, botNamesFor, chatsOf, workersOf, activeChatCount, resolvedSummary, cardOf, faceOf, hoverBot, setHover, held, dropHold, peekDrawing.
// Provides to panel.js: peek, peekBot, peekEsc, pointerAt, hidePeek, closePeek, refreshPeek, showPeek, peekFacts, peekHtml, placePeek, drawPeekLines.
// Esc closes the hover card and leaves whatever lay under it at the pointer: that opens only once the pointer
// has moved (2 px from where Esc was pressed, so a hand at rest opens nothing), also within the same card.
let peekEsc=null,pointerAt=[0,0];
const escHolds=e=>peekEsc&&Math.hypot(e.clientX-peekEsc[0],e.clientY-peekEsc[1])<2;
addEventListener('pointermove',e=>{
 pointerAt=[e.clientX,e.clientY];
 if(!peekEsc||escHolds(e))return;
 peekEsc=null;
 const id=e.target.closest?.('#mapview .node')?.dataset.bot;
 if(id){setHover({bot:id});if(id!=='ME')peekSoon(id,PEEK_IN)}
},true);
function bindMapSurface(el){
 if(!el)return;
 el.addEventListener('pointerover',e=>{
  if(escHolds(e))return;
  peekEsc=null;
  const on=e.target.closest?.('.node,.peek'),id=on?.dataset.bot||null;
  if(id!==hoverBot)setHover({bot:id});
  if(on?.classList.contains('peek')){clearTimeout(peekHide);if(peekShut&&!peek.hidden)peekGrow()}else if(id&&id!=='ME')peekSoon(id,PEEK_IN);else peekAway();
 });
 el.addEventListener('pointerleave',e=>{
  if(e.relatedTarget&&(e.relatedTarget===peek||peek.contains(e.relatedTarget)))return;
  setHover({bot:null,edge:null});peekAway();
 });
 // A press on a part of a card that takes no focus gives it to the map: that card stays the one pointed at, for one that got small now would lose the click.
 el.addEventListener('focusin',e=>{if(focusBack)return;const press=e.target===el&&el.querySelector('.node:active');setHover({bot:(press||e.target.closest('.node'))?.dataset.bot||null});if(press)return;if(hoverBot&&hoverBot!=='ME'&&e.target.closest('.face'))peekSoon(hoverBot,120);else peekAway()});
 el.addEventListener('focusout',e=>{if(!$('#mapview').contains(e.relatedTarget)){setHover({bot:null});peekAway()}});
}
bindMapSurface(map);
// ---- 0.8.0 hover card ----
const PEEK_IN=320,PEEK_OUT=200,PEEK_ROWS=5;
const PEEK_OPEN=180,PEEK_CLOSE=150,PEEK_FAST=90;
const peek=document.createElement('div');peek.className='peek';peek.id='peek';peek.setAttribute('role','tooltip');peek.hidden=true;
peek.addEventListener('pointerover',()=>{
 const id=peek.dataset.bot||null;
 if(id&&id!==hoverBot)setHover({bot:id});
 clearTimeout(peekHide);
 if(peekShut&&!peek.hidden)peekGrow();
});
peek.addEventListener('pointerleave',e=>{
 const rt=e.relatedTarget;
 if(rt&&rt.closest?.('.node'))return;
 setHover({bot:null});peekAway();
});
peek.addEventListener('focusout',e=>{
 if(peekDrawing)return;
 if(!$('#mapview').contains(e.relatedTarget)){setHover({bot:null});peekAway()}
});
let peekBot=null,peekPending=null,peekTimer=0,peekHide=0,peekDone=0,peekAnim=null,peekShut=false,peekK=1;
function peekSoon(id,ms){
 clearTimeout(peekHide);
 if(peekBot===id&&!peek.hidden){if(peekShut)peekGrow();return}
 if(peekTimer&&peekPending===id)return;
 clearTimeout(peekTimer);peekTimer=0;peekPending=null;
 if(peekBot&&!peek.hidden&&!peekShut)peekHide=setTimeout(()=>closePeek(),PEEK_OUT);
 peekPending=id;
 peekTimer=setTimeout(()=>{peekTimer=0;peekPending=null;showPeek(id)},ms);
}
function peekAway(ms=PEEK_OUT){clearTimeout(peekTimer);peekTimer=0;peekPending=null;clearTimeout(peekHide);if(!peek.hidden&&!peekShut)peekHide=setTimeout(()=>closePeek(),ms)}
function hidePeek(keepNext=false){if(!keepNext){clearTimeout(peekTimer);peekTimer=0;peekPending=null}clearTimeout(peekHide);clearTimeout(peekDone);peekShut=false;peekAnim=null;foldHold=null;if(peek.hidden)return;peek.hidden=true;peekBot=null;dropHold(peek);peek.getAnimations().forEach(a=>a.cancel());
 $('#mapview').querySelectorAll('.face[aria-describedby=peek]').forEach(f=>f.removeAttribute('aria-describedby'))}
function peekMove(open,ms){
 const cs=getComputedStyle(peek),tf=cs.transform,o=+cs.opacity;
 const m=/^matrix\(([^,]+)/.exec(tf),sc=m?+m[1]:1,k=peekK;
 const left=1-k>0.02?(open?(1-sc)/(1-k):(sc-k)/(1-k)):(open?(1-o)/0.6:o);
 const dur=Math.round(ms*clampN(left,0,1));
 peek.getAnimations().forEach(a=>a.cancel());
 const a=peek.animate([{transform:tf==='none'?'none':tf,opacity:o},open?{transform:'none',opacity:1}:{transform:'scale('+k.toFixed(3)+')',opacity:0}],
  {duration:Math.max(1,dur),easing:open?EASE_OUT:EASE_IN,fill:'forwards'});
 peekAnim=a;return {a,dur};
}
function peekGrow(){
 clearTimeout(peekDone);peekShut=false;
 if(still()){peek.getAnimations().forEach(a=>a.cancel());peekAnim=null;return}
 const {a}=peekMove(true,PEEK_OPEN);a.onfinish=()=>{if(peekAnim===a){a.cancel();peekAnim=null}};
}
function closePeek(fast=false,then=null){
 clearTimeout(peekHide);clearTimeout(peekDone);
 if(peek.hidden){then?.();return}
 if(still()){hidePeek(true);then?.();return}
 peekShut=true;
 const {a,dur}=peekMove(false,fast?PEEK_FAST:PEEK_CLOSE);
 const end=()=>{if(peekAnim!==a||!peekShut)return;hidePeek(true);then?.()};
 a.onfinish=end;peekDone=setTimeout(end,dur+60);
}
// Hover card layout widths (measured against #mapview width, not monitor size):
// Wide relationship diagram (2 columns: Chats -> Workers, no Bot column) needs 496 px;
// switching at #mapview >= 960 px keeps it <= 51.7% of the map (43% at 1200 px, 36% at 1600/2128 px).
const PEEK_GRAPH_MIN=960,PEEK_GRAPH_W=496,PEEK_TREE_W=360,PEEK_MAX_H=600;
const peekReadOnly=()=>!!window.orca?.web?.readOnly||document.documentElement.classList.contains('bc-web');
function peekModeFor(mv,hasGraph){
 if(!hasGraph)return 'tree';
 const w=(mv||$('#mapview'))?.getBoundingClientRect?.().width||innerWidth;
 return w>=PEEK_GRAPH_MIN?'graph':'tree';
}
const PEEK_STATUS_STROKE={running:'var(--mint)',held:'color-mix(in srgb,var(--mint) 55%,var(--mut))',quiet:'var(--gold)',failed:'var(--red)',done:'var(--violet)',answering:'var(--mint)'};
function drawPeekLines(){
 const graph=peek.querySelector('.pk-rel-graph'),relSvg=peek.querySelector('svg.pk-rel-svg');
 if(!graph||!relSvg)return;
 const gr=graph.getBoundingClientRect();
 const gw=Math.ceil(graph.scrollWidth),gh=Math.ceil(graph.scrollHeight);
 if(!gw||!gh)return;
 relSvg.setAttribute('viewBox','0 0 '+gw+' '+gh);
 relSvg.style.width=gw+'px';relSvg.style.height=gh+'px';
 const ns='http://www.w3.org/2000/svg';
 relSvg.innerHTML='';
 const chatAnchors=new Map();
 for(const cEl of graph.querySelectorAll('[data-rel-chat]')){
  const cr=cEl.getBoundingClientRect();
  chatAnchors.set(cEl.dataset.relChat,{x:cr.right-gr.left,y:cr.top-gr.top+cr.height/2,dashed:cEl.dataset.relDashed==='1'});
 }
 for(const wEl of graph.querySelectorAll('[data-rel-worker]')){
  const parent=chatAnchors.get(wEl.dataset.relParent);
  if(!parent)continue;
  const wr=(wEl.querySelector(':scope>summary')||wEl).getBoundingClientRect(); // a fold: its line, open or not
  const x1=parent.x,y1=parent.y,x2=wr.left-gr.left,y2=wr.top-gr.top+wr.height/2;
  const mx=(x1+x2)/2;
  const st=wEl.dataset.relStatus||'';
  const dashed=parent.dashed||st==='answering';
  const stroke=PEEK_STATUS_STROKE[st]||'var(--mut)';
  const p=document.createElementNS(ns,'path');
  p.setAttribute('d','M '+x1.toFixed(1)+' '+y1.toFixed(1)+' C '+mx.toFixed(1)+' '+y1.toFixed(1)+', '+mx.toFixed(1)+' '+y2.toFixed(1)+', '+x2.toFixed(1)+' '+y2.toFixed(1));
  p.setAttribute('fill','none');p.setAttribute('stroke',stroke);
  p.setAttribute('stroke-opacity',st==='answering'?'0.55':'0.72');
  p.setAttribute('stroke-width','1.4');
  if(dashed)p.setAttribute('stroke-dasharray','3 3');
  relSvg.appendChild(p);
 }
}
// While the card is open its side stays, and with the pointer in it it only grows: a worker that starts or ends
// must not take it from under the pointer, which would close it. Another window or map size, or too little room
// left on that side, places it anew.
let peekHeld=null;
const PEEK_KEEP_H=300;
function placePeek(node,mode,hasGraph){
 const mv=$('#mapview');
 if(peek.parentNode!==mv)mv.append(peek);
 const mr=mv.getBoundingClientRect(),cr=node.getBoundingClientRect();
 const pad=8;
 const minL=Math.max(4,-mr.left+pad),maxR=Math.min(mr.width-4,innerWidth-mr.left-pad);
 const availW=Math.max(180,Math.floor(maxR-minL));
 const minT=Math.max(4,-mr.top+pad),maxB=innerHeight-mr.top-pad;
 const spaceBelow=Math.floor(maxB-(cr.bottom-mr.top));
 const spaceAbove=Math.floor((cr.top-mr.top)-minT);
 const spaceLeft=Math.floor(cr.left-mr.left-minL),spaceRight=Math.floor(maxR-(cr.right-mr.left)),flank=side=>side==='left'||side==='right';
 const room=side=>side==='above'?spaceAbove:side==='below'?spaceBelow:flank(side)&&(side==='left'?spaceLeft:spaceRight)<peekHeld.w?0:PEEK_MAX_H;
 const held=peekHeld&&!peek.hidden&&peekHeld.map===mr.width&&peekHeld.view===innerHeight&&room(peekHeld.side)>=peekHeld.h-1?peekHeld:null;
 const least=held&&peek.matches(':hover')?held:null;
 const targetW=Math.max(least?.w||0,mode==='graph'&&hasGraph?PEEK_GRAPH_W:Math.max(node.offsetWidth,PEEK_TREE_W));
 const w=Math.round(Math.min(availW,targetW));
 peek.style.width=w+'px';
 const maxCap=Math.max(180,Math.min(PEEK_MAX_H,Math.floor(innerHeight-pad*2)));
 peek.style.maxHeight=maxCap+'px';peek.style.minHeight=(least?.h||0)+'px';
 peek.hidden=false;
 const natH=peek.offsetHeight;
 let side='below',top;
 const upright=to=>{
  side=to;
  peek.style.maxHeight=Math.min(PEEK_MAX_H,room(to),held?.cap||PEEK_MAX_H)+'px';
  top=to==='above'?Math.ceil(cr.top-mr.top-peek.offsetHeight):Math.floor(cr.bottom-mr.top);
 };
 // Next to the card: its middle at the card's; open, its top stays while it grows.
 const flat=to=>{side=to;const h=peek.offsetHeight;top=clampN(held?.side===to?held.top:Math.round(cr.top-mr.top+cr.height/2-h/2),minT,Math.max(minT,maxB-h))};
 if(flank(held?.side))flat(held.side);
 else if(held?.side)upright(held.side);
 else if(natH<=spaceBelow)top=Math.floor(cr.bottom-mr.top);
 else if(natH<=spaceAbove){side='above';top=Math.ceil(cr.top-mr.top-natH)}
 else if(Math.max(spaceLeft,spaceRight)>=w)flat(spaceRight>=spaceLeft?'right':'left'); // more of it shows than over or under
 else if(Math.max(spaceBelow,spaceAbove)>=180)upright(spaceAbove>spaceBelow?'above':'below');
 else{side=null;top=clampN(Math.floor(cr.bottom-mr.top),minT,Math.max(minT,maxB-natH))}
 const h=peek.offsetHeight;
 peekHeld={map:mr.width,view:innerHeight,w,h,top,side,cap:held?.cap};
 const left=side==='right'?Math.floor(cr.right-mr.left):side==='left'?Math.ceil(cr.left-mr.left-w):clampN(Math.round(cr.left-mr.left+cr.width/2-w/2),minL,Math.max(minL,maxR-w));
 peek.style.left=Math.round(left)+'px';
 peek.style.top=Math.round(top)+'px';
 return {w,h,left,top,mr,cr,side};
}
let peekSig='',peekSize='';
// ---- Drawing an open hover card again must not take a press or the focus from the reader ----
// (The press: holdPresses, above.)
let peekDrawing=false;
holdPresses(peek);
// The focus stays on the same chat, worker or item (data-k), wherever it now stands. A chat that went idle is in the
// closed fold: its line. Gone: Details, which is always there and opens nothing else.
const peekKeys=k=>[...peek.querySelectorAll('[data-k]')].filter(e=>e.dataset.k===k);
function peekFocus(){
 const a=document.activeElement;if(!a||!peek.contains(a))return null;
 const k=a.closest('[data-k]')?.dataset.k||'';
 return {k,n:peekKeys(k).indexOf(a)};
}
function peekRefocus(f){
 const same=peekKeys(f.k).filter(e=>!e.disabled),to=same[Math.min(f.n,same.length-1)];
 // In a closed fold: the line of the outermost closed one, the one that shows.
 let at=to;
 for(let d=to?.closest('details');d;d=d.parentElement.closest('details'))if(!d.open&&to!==d.firstElementChild)at=d.firstElementChild;
 (at||peek.querySelector('.pk-det'))?.focus({preventScroll:true});
}
// What the reader opened (idle chats, a chat's "+N done") stays open, where it was scrolled, while the card is open.
const peekFolds=new Map();
const foldsOf=()=>peek.querySelectorAll('details[data-fold]');
function keepFolds(){for(const d of foldsOf())peekFolds.set(d.dataset.fold,{open:d.open,top:d.querySelector(':scope>.pk-done-list')?.scrollTop||0})}
function putFolds(){for(const d of foldsOf()){const was=peekFolds.get(d.dataset.fold);if(!was?.open)continue;d.open=true;const l=d.querySelector(':scope>.pk-done-list');if(l)l.scrollTop=was.top}}
// A press on a fold's line: the card keeps its place. Above its bot it would grow over the bot, or away from under the
// pointer: a tall one keeps its height there and scrolls. The lines follow what moved.
// When expanding a fold scrolls the hover card, a follow-up press before the mouse moves or scrolls
// (or a quick second tap at the same spot on touch) closes that fold instead of opening the worker row
// that moved under the pointer. Keyboard Enter/Space keeps activating the focused control.
const FOLD_TOUCH_MS=450,FOLD_TOUCH_R=24;
let foldHold=null,foldPtr=null;
peek.addEventListener('pointerdown',e=>{foldPtr={type:e.pointerType||'mouse',x:e.clientX,y:e.clientY}},true);
peek.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')foldPtr=null;if(e.key==='Enter'||e.key===' '||e.key==='Tab'||e.key==='Escape')foldHold=null},true);
peek.addEventListener('pointermove',e=>{if(foldHold&&!foldHold.touch&&e.pointerType==='mouse'&&Math.hypot(e.clientX-foldHold.x,e.clientY-foldHold.y)>=2)foldHold=null},true);
peek.addEventListener('wheel',()=>{foldHold=null},{passive:true,capture:true});
peek.addEventListener('touchmove',()=>{foldHold=null},{passive:true,capture:true});
function toggleFold(d,fromEvent=null){
 const h=peek.offsetHeight;
 if(peekHeld?.side==='above'&&h>=PEEK_KEEP_H){peekHeld.cap=h;peek.style.maxHeight=h+'px'}
 // A row about to fold away hands the focus to its fold line: left on it, the card would take the pointer for gone.
 if(d.open&&d.contains(document.activeElement))d.firstElementChild.focus({preventScroll:true});
 d.open=!d.open;
 let scrolled=false;
 if(d.open){
  const sc=peek.querySelector('.pk-scroll'),list=d.querySelector(':scope>.pk-done-list,:scope>.pk-idle-list');
  if(sc&&list&&list.children.length){
   const sr=sc.getBoundingClientRect(),sum=d.querySelector(':scope>summary');
   const firstTop=(sum||d).getBoundingClientRect().top;
   const targetBottom=list.children[Math.min(2,list.children.length-1)].getBoundingClientRect().bottom+6;
   if(targetBottom>sr.bottom){
    const prevTop=sc.scrollTop;
    sc.scrollTop+=Math.min(targetBottom-sr.bottom,Math.max(0,firstTop-sr.top));
    scrolled=sc.scrollTop>prevTop;
   }
  }
 }
 if(scrolled&&fromEvent&&fromEvent.detail>0&&foldPtr&&d.dataset.fold){
  foldHold={key:d.dataset.fold,x:foldPtr.x,y:foldPtr.y,touch:foldPtr.type==='touch',at:performance.now()};
 }else{
  foldHold=null;
 }
 if(peek.dataset.layout==='graph')drawPeekLines();
}
// A chat stays in sight beside its workers while they scroll (sticky): its lines go with it.
let peekScroll=0;
peek.addEventListener('scroll',e=>{
 if(peekScroll||peek.dataset.layout!=='graph'||!e.target.classList?.contains('pk-scroll'))return;
 peekScroll=requestAnimationFrame(()=>{peekScroll=0;if(!peek.hidden)drawPeekLines()});
},true);
// 0.15.7: while the pointer is on the card no row moves: a worker that starts or ends just before a press must not put
// another one under it. What stands there is brought up to date where it stands (its words, state, time, button); rows that
// came, went or changed places wait until the pointer leaves, and the heading says how many workers are new.
let peekLate=false;
const peekShape=()=>[...peek.querySelectorAll('[data-k]')].map(e=>e.dataset.k+'|'+e.className).join('\n');
const pkHead=root=>root.querySelector('.pk-rel-heads>span:last-child,.pk-sec-lbl>span:last-child');
// The names Orca's chats have in this read. After a restart of the plugin all are new: then nothing held here could be opened.
const chatNames=()=>new Set([...(data?.chats?.[peekBot]||[]).map(c=>c[0]),data?.home?.[peekBot]].filter(Boolean));
const namesGone=()=>{const now=chatNames(),had=[...peek.querySelectorAll('[data-act="chat"][data-token]')];return had.length>0&&now.size>0&&!had.some(e=>now.has(e.dataset.token))};
// A chat that is no longer among the chats at work: idle now, or not there any more (then there is nothing to press).
function settleChat(e,to){
 const s=e.querySelector('.pk-rel-cst,.pk-tc-badge'),here=chatNames().has(e.dataset.token);
 if(s){s.classList.remove('working','answering');s.classList.add('idle');s.lastChild.data=here?I18.t('ui.idle'):I18.t('ui.unavailable')}
 const ago=e.querySelector('.pk-rel-cago,.pk-tc-ago,.d'),t=to?.querySelector('.pk-rel-cago,.pk-tc-ago,.d');if(ago&&t)ago.textContent=t.textContent;
 e.disabled=!here;e.title=here?I18.t('ui.openChatInOrca'):T.chatNone;
}
const setHtml=(el,html)=>{if(el.innerHTML!==html)el.innerHTML=html};
function patchPeek(next){
 const byKey=new Map(),nth=(m,k)=>{const n=m.get(k)||0;m.set(k,n+1);return n},seen=new Map();
 for(const e of next.querySelectorAll('[data-k]')){const k=e.dataset.k+'|'+e.tagName+'|'+e.className;(byKey.get(k)||byKey.set(k,[]).get(k)).push(e)}
 const had=new Set();
 for(const e of peek.querySelectorAll('[data-k]')){
  had.add(e.dataset.k);
  const k=e.dataset.k+'|'+e.tagName+'|'+e.className,to=byKey.get(k)?.[nth(seen,k)];
  if(e.dataset.k==='details')continue;
  if(!to&&e.dataset.act==='chat'){settleChat(e,next.querySelector('[data-k="'+CSS.escape(e.dataset.k)+'"]'));continue}
  if(!to){ // it left the lists: its work here is over
   const s=e.querySelector('.pk-wk-st');if(s&&!/st-(done|failed)/.test(s.className)){s.className='pk-wk-st st-done';s.textContent=I18.t('ui.ended2');e.querySelector('.pk-wdot').className='pk-wdot st-done';if(e.dataset.relStatus)e.dataset.relStatus='done'}
   continue;
  }
  setHtml(e,to.innerHTML);
  for(const a of ['data-id','data-token','data-number','data-act','data-who','title','data-rel-status','disabled'])if(to.hasAttribute(a)){if(e.getAttribute(a)!==to.getAttribute(a))e.setAttribute(a,to.getAttribute(a))}else e.removeAttribute(a);
 }
 const was=peek.querySelector('.pk-h'),h=next.querySelector('.pk-h');if(was&&h)setHtml(was,h.innerHTML);
 const fresh=new Set([...next.querySelectorAll('[data-k^="worker "]')].map(e=>e.dataset.k).filter(k=>!had.has(k))).size;
 const a=pkHead(peek),b=pkHead(next);if(a&&b)a.textContent=b.textContent+(fresh?' · '+fresh+' new':'');
}
peek.addEventListener('pointerleave',()=>{if(peekLate&&!peek.hidden)refreshPeek(true)});
function refreshPeek(force=false){
 if(peek.hidden||!peekBot||ui.tab!=='map'||!st)return;
 if(held(peek,refreshPeek,force))return;
 const node=cardOf(peekBot);if(!node)return;
 const mv=$('#mapview');
 const facts=peekFacts(peekBot);
 const hasGraph=facts.activeChats.length>0||facts.unlinked.length>0;
 const mode=peekModeFor(mv,hasGraph);
 const html=peekHtml(facts,mode);
 const sig=mode+'|'+html;
 if(!force&&!(peekLate&&!peek.matches(':hover'))&&sig===peekSig&&peek.dataset.layout===mode)return;
 const size=mv.getBoundingClientRect().width+'x'+innerHeight,resized=size!==peekSize;peekSize=size; // another size places it anew
 if(peek.matches(':hover')&&!peekShut&&peek.dataset.layout===mode&&!resized&&!namesGone()){
  const t=document.createElement('template');t.innerHTML=html;
  const shape=[...t.content.querySelectorAll('[data-k]')].map(e=>e.dataset.k+'|'+e.className).join('\n');
  if(shape!==peekShape()){peekSig=sig;peekLate=true;patchPeek(t.content);if(mode==='graph'&&hasGraph)drawPeekLines();return}
 }
 peekLate=false;
 const prevScroll=peek.querySelector('.pk-scroll')?.scrollTop||0;
 keepFolds();
 peekSig=sig;
 peek.dataset.layout=mode;
 const focus=peekFocus();
 peekDrawing=true;peek.innerHTML=html;peekDrawing=false;
 putFolds();
 const sc=peek.querySelector('.pk-scroll');if(sc)sc.scrollTop=prevScroll;
 placePeek(node,mode,hasGraph);
 if(mode==='graph'&&hasGraph)drawPeekLines();
 if(focus)peekRefocus(focus);
}
function showPeek(id){
 if(ui.tab!=='map'||!st)return;
 if(botMap?.turning())return;
 const node=cardOf(id);if(!node)return;
 const holder=node.closest('.c3');
 if(holder&&(getComputedStyle(holder).visibility==='hidden'))return;
 if(!peek.hidden&&peekBot===id){if(peekShut)peekGrow();return}
 if(!peek.hidden&&!still()){closePeek(true,()=>{if(hoverBot===id)showPeek(id)});return}
 hidePeek();
 const mv=$('#mapview');
 const facts=peekFacts(id);
 const hasGraph=facts.activeChats.length>0||facts.unlinked.length>0;
 const mode=peekModeFor(mv,hasGraph);
 const html=peekHtml(facts,mode);
 peekSig=mode+'|'+html;peekLate=false;peekSize=mv.getBoundingClientRect().width+'x'+innerHeight;peekFolds.clear();
 peek.innerHTML=html;peek.dataset.bot=id;peek.dataset.layout=mode;peek.title='';
 const {w,h,left,top,mr,cr,side}=placePeek(node,mode,hasGraph);
 // Draw relationship SVG curves at 1:1 unscaled geometry before any open animation scales #peek.
 if(mode==='graph'&&hasGraph)drawPeekLines();
 peekBot=id;node.querySelector('.face')?.setAttribute('aria-describedby','peek');
 peekK=Math.min(1,cr.width/w);peek.style.transformOrigin=(side==='right'?0:side==='left'?w:cr.left-mr.left-left+cr.width/2)+'px '+(side==='above'?h:side==='left'||side==='right'?cr.top-mr.top-top+cr.height/2:0)+'px';
 if(!still()){const a=peek.animate([{transform:'scale('+peekK.toFixed(3)+')',opacity:.4},{transform:'none',opacity:1}],{duration:PEEK_OPEN,easing:EASE_OUT,fill:'forwards'});
  peekAnim=a;a.onfinish=()=>{if(peekAnim===a){a.cancel();peekAnim=null}}}
}
// Clickable rows and footer buttons inside .peek open Orca directly; <details> toggles in place;
// clicking the header (.pk-h) clicks the card face to open Details.
peek.addEventListener('click',e=>{
 if(foldHold&&e.detail>0){
  const h=foldHold,d=peek.querySelector('details[data-fold="'+CSS.escape(h.key)+'"]');
  const now=performance.now();
  const sameSpot=h.touch?Math.hypot(e.clientX-h.x,e.clientY-h.y)<=FOLD_TOUCH_R:Math.hypot(e.clientX-h.x,e.clientY-h.y)<2;
  const inWindow=!h.touch||now-h.at<=FOLD_TOUCH_MS;
  foldHold=null;
  if(d?.open&&sameSpot&&inWindow){e.preventDefault();e.stopPropagation();toggleFold(d,null);return}
 }
 if(e.target.closest?.('details')&&!e.target.closest('[data-act]')){
  const s=e.target.closest('summary');if(s){e.preventDefault();toggleFold(s.parentElement,e)}
  e.stopPropagation();return;
 }
 if(e.target.closest?.('[data-act]')){queueMicrotask(()=>hidePeek());return}
 e.stopPropagation();
 if(e.target.closest?.('.pk-h')){const f=peekBot&&faceOf(peekBot);hidePeek();f?.click()}
});
// ---- What the hover card says ----
// peekFacts gathers it (no HTML), peekHtml writes it; showPeek above only places and moves the card, so what
// the card shows can change without touching how it opens and closes.
function quietItemNumsFor(id){
 const out=new Set();
 const names=new Set([id,data?.meta?.[id]?.name,...botNamesFor(id)].filter(Boolean).map(s=>String(s).toUpperCase()));
 for(const raw of data?.warnings||[]){
  if(raw&&typeof raw==='object'){
   if(['held','quiet'].includes(raw.key)&&names.has(String(raw.bot).toUpperCase()))out.add(Number(raw.id));
   continue;
  }
  const m=/^(.+?)\s+#(\d+)\s*·\s*Worker quiet for \d+m\+/i.exec(String(raw));
  if(m&&names.has(m[1].toUpperCase()))out.add(Number(m[2]));
 }
 return out;
}
// At most this many workers show in one hover card (all its chats and Unlinked together); beyond it the ended ones
// (Done, Stopped) fold, the longest ended first, into one "+N done" line under their chat. Running, Quiet and failed
// ones never fold: more of them than this scroll.
const PEEK_WORKERS=10;
function foldDone(groups){
 const all=groups.flat(),done=all.filter(w=>w.state==='done').sort((a,b)=>b.at-a.at);
 const over=Math.max(0,all.length-PEEK_WORKERS);
 for(const w of over?done.slice(Math.max(0,done.length-over)):[])w.folded=true;
}
const liveNow=w=>w.state==='running'||w.state==='held'||w.state==='quiet',hasLiveWorker=ws=>ws.some(liveNow);
function peekFacts(id){
 const now=Date.now();
 const tasks=st.tasks.filter(t=>t.bot===id);
 const waits=tasks.filter(t=>['waiting','reply','blocked','scheduled'].includes(t.state)&&!CLOSED.includes(t.status));
 const open=tasks.filter(t=>!CLOSED.includes(t.status)&&!waits.includes(t));
 const chats=chatsOf(id),workers=workersOf(id);
 const loose=(st.loose?.workers||[]).filter(u=>u.bot===id);
 const resolved=(st.resolved||[]).filter(w=>w.bot===id);
 const saved=!!data?.cached,readOnly=peekReadOnly();
 // 0.15.5: each row says itself whether it is quiet; a snapshot from before names only the item in its warnings.
 const quietNums=workers.some(w=>w.quiet)?new Set():quietItemNumsFor(id);
 const taskByKey=new Map(tasks.map(t=>[t.item,t]));
 const taskByNum=new Map(tasks.map(t=>[t.number,t]));
 const chatByToken=new Map();
 const titleCounts=new Map();
 for(const c of chats){
  if(c.token)chatByToken.set(c.token,c);
  if(!c.home&&c.title)titleCounts.set(c.title,(titleCounts.get(c.title)||0)+1);
 }
 const homeChat=chats.find(c=>c.home)||null;
 const chatByUniqueTitle=new Map();
 for(const c of chats)if(!c.home&&c.title&&titleCounts.get(c.title)===1)chatByUniqueTitle.set(c.title,c);
 const stepOf=w=>{const t=tasks.find(x=>x.item===w.items?.[0]?.key),x=t?.story?.at(-1);return x?phrase(x,nameOf)+(x.at?' · '+clockText(x.at):''):''};
 const byChat=new Map(chats.map(c=>[c,[]]));
 const unlinked=[];
 const matchChatFor=w=>{
  const ownItems=Array.isArray(w.items)&&w.items.length?w.items:[];
  let t=null;
  for(const it of ownItems){if(it.bot===id&&taskByKey.has(it.key)){t=taskByKey.get(it.key);break}}
  if(!t&&w.number&&taskByNum.has(w.number))t=taskByNum.get(w.number);
  if(!t)return null;
  if(t.token)return chatByToken.get(t.token)||null;
  if(t.chat&&!t.chat.closed){
   if(t.chat.home&&homeChat)return homeChat;
   if(!t.chat.home&&t.chat.name&&chatByUniqueTitle.has(t.chat.name))return chatByUniqueTitle.get(t.chat.name);
  }
  return null;
 };
 const statusRank={running:0,held:0,quiet:1,failed:2,done:3}; // running and waiting are one: a row does not move when its worker goes from one to the other
 for(const w of workers){
  const run=w.k==='run',fail=w.k==='fail';
  const isQuiet=run&&(!!w.quiet||(w.number&&quietNums.has(w.number))||(w.items||[]).some(it=>quietNums.has(it.number)));
  const state=isQuiet?'quiet':w.wait?'held':run?'running':fail?'failed':'done';
  const stateLabel=w.noReport?I18.status(w.status)+' · '+I18.t('ui.noReport'):w.wait?waitWords(w.wait):isQuiet?detailChats.quietWords(w):run?I18.t('work.sections.running'):fail?I18.status(w.status||'Failed'):(w.status==='Stopped'?I18.status('Stopped'):I18.t('state.done'));
  const ownItems=Array.isArray(w.items)&&w.items.length?w.items:[];
  const itemsBadge=ownItems.length?'#'+ownItems[0].number+(ownItems.length>1?' +'+(ownItems.length-1):''):(w.number?'#'+w.number:'');
  const model=typeof w.model==='string'&&w.model.trim()?w.model.trim():'';
  const elapsed=w.wait?'':run?(w.start?lasted(w.start):''):(w.at?ago(w.at,w.estimated):'');
  const subNote=run?stepOf(w):(w.subject!==w.task&&w.subject||'');
  const key='worker '+(w.id||w.number);const btn=run||w.id?{key,act:'worker',id:w.id||'',bot:id,number:w.number||0,disabled:!(w.id||w.number)||saved}:{key,act:'item',bot:id,number:w.number||0,disabled:!w.number||saved};
  const tip=(w.task?w.title+'\n':'')+(run||w.id?T.openWorkerTip+(w.id?' ('+I18.t('work.workerTitle',{i:w.id})+')':''):I18.t('ui.openNInOrca',{n:w.number}));
  const rec={key:w.key,id:w.id||'',title:w.task||w.title||I18.t('work.agentRunning'),state,stateLabel,wait:w.wait||null,itemsBadge,model,elapsed,subNote,at:run?(w.start||now):(w.at||0),btn,tip};
  const chat=matchChatFor(w);
  if(chat)byChat.get(chat).push(rec);else unlinked.push(rec);
 }
 for(const u of loose){
  unlinked.push({key:u.key,id:u.id||'',title:fill(T.workerTitle,{i:u.id}),state:u.wait?'held':'running',stateLabel:u.wait?waitWords(u.wait):I18.t('work.sections.running'),wait:u.wait,itemsBadge:I18.t('ui.unlinked'),
   model:typeof u.model==='string'&&u.model.trim()?u.model.trim():'',elapsed:u.at&&!u.wait?lasted(u.at):'',subNote:'',at:u.at||now,
   btn:{key:'worker '+u.id,act:'worker',id:u.id,bot:id,number:0,disabled:saved},tip:T.openWorkerTip});
 }
 const sortWorkers=arr=>arr.sort((a,b)=>(statusRank[a.state]-statusRank[b.state])||(b.at-a.at));
 sortWorkers(unlinked);
 foldDone([...byChat.values(),unlinked]);
 const activeChats=[],idleChats=[];
 for(const c of chats){
  const ws=sortWorkers(byChat.get(c)||[]);
  const name=c.home?(T.homeChat||I18.t('work.homeChat')):(c.title||I18.t('ui.chat'));
  const hasLive=hasLiveWorker(ws);
  if(c.working||ws.some(w=>!w.folded)){
   const chatState=c.working?(ws.length?'working':'answering'):(hasLive?'working':'idle');
   const chatStateLabel=chatState==='answering'?I18.t('ui.answering'):chatState==='working'?I18.t('ui.chatWorking'):I18.t('ui.idle');
   const latestAt=Math.max(c.at||0,...ws.map(w=>w.at||0));
   activeChats.push({chat:c,name,token:c.token||'',working:!!c.working,live:!!c.working||hasLive,chatState,chatStateLabel,at:c.at||0,latestAt,workers:ws});
  }else{
   idleChats.push({chat:c,name,token:c.token||'',at:c.at||0,workers:ws});
  }
 }
 activeChats.sort((a,b)=>Number(b.live)-Number(a.live)||Number(b.working)-Number(a.working)||(b.at-a.at)||(b.latestAt-a.latestAt));
 idleChats.sort((a,b)=>Number(!!b.workers.length)-Number(!!a.workers.length)||(b.at-a.at)||Number(b.chat.home)-Number(a.chat.home));
 return {id,now,bot:st.byBot[id]||{},tasks,waits,open,chats,activeChats,idleChats,workers,loose,unlinked,resolved,home:data?.home?.[id]||'',saved,readOnly};
}
const pkBtnAttrs=(btn,tip='')=>'data-act="'+btn.act+'"'+(btn.token?' data-token="'+safe(btn.token)+'"':'')+(btn.who?' data-who="'+safe(btn.who)+'"':'')+(btn.bot?' data-bot="'+safe(btn.bot)+'"':'')+(btn.number?' data-number="'+btn.number+'"':'')+(btn.id?' data-id="'+safe(btn.id)+'"':'')+(btn.target?' data-target="'+safe(btn.target)+'"':'')+' data-k="'+safe(btn.key||(btn.act==='chat'?'chat '+btn.token:'item '+btn.number))+'"'+(btn.disabled?' disabled':'')+(tip?' title="'+safe(tip)+'"':'');
const pkRow=(dot,t,d,sub,tip='',btn=null,readOnly=false)=>{
 const interactive=btn&&!readOnly;
 const arr=interactive&&!btn.disabled?'<span class="pk-arr" aria-hidden="true">↗</span>':'';
 const inner='<i class="dot '+dot+'" aria-hidden="true"></i><span class="t">'+t+'</span><span class="d">'+(d||'')+'</span>'+arr+(sub?'<span class="s">'+sub+'</span>':'');
 if(interactive){
  return '<li><button type="button" class="pk-r pk-btn" '+pkBtnAttrs(btn,tip)+'>'+inner+'</button></li>';
 }
 return '<li class="pk-r">'+inner+'</li>';
};
const pkMore=n=>n>0?'<li class="pk-more">'+fill(T.askMore,{n})+'</li>':'';
function peekHeaderState(a,id){
 return sessWords(activeChatCount(a,id),a)||I18.t('ui.working');
}
function peekWorkerInner(w,readOnly){
 const interactive=!readOnly;
 return '<div class="pk-wk-l1">'+
  '<i class="pk-wdot st-'+w.state+'" aria-hidden="true"></i>'+
  '<span class="t pk-wk-t">'+safe(w.title)+'</span>'+
  (w.itemsBadge?'<span class="pk-wk-item">'+safe(w.itemsBadge)+'</span>':'')+
  (interactive?'<span class="pk-arr" aria-hidden="true">'+(w.btn.disabled?'':'↗')+'</span>':'')+
  '</div>'+
  '<div class="pk-wk-l2">'+
  '<span class="pk-wk-st st-'+w.state+'">'+safe(w.stateLabel)+'</span>'+
  (w.model?'<span>·</span><span class="pk-wk-model">'+safe(w.model)+'</span>':'')+
  (w.subNote?'<span class="pk-wk-sub">· '+safe(w.subNote)+'</span>':'')+
  (w.elapsed?'<span class="pk-wk-time">'+w.elapsed+'</span>':'')+
  '</div>';
}
// One worker's row, for every list of the hover card; and a chat's folded ones: one line that opens the rest in a box
// of its own height (it scrolls), so what stands around it, running workers and other chats, is not pushed away.
function peekWorkerRow(w,cls,attrs,readOnly){
 const inner=peekWorkerInner(w,readOnly);
 return readOnly?'<div class="'+cls+'"'+attrs+'>'+inner+'</div>':'<button type="button" class="'+cls+' pk-btn"'+attrs+' '+pkBtnAttrs(w.btn,w.tip)+'>'+inner+'</button>';
}
const chatFoldKey=c=>'done '+(c.token||c.name);
function peekDoneFold(workers,key,cls,readOnly,li='',attrs=''){
 const more=workers.filter(w=>w.folded);if(!more.length)return '';
 const word=more.some(w=>w.stateLabel===I18.status('Stopped'))?I18.t('ui.ended'):I18.t('ui.done');
 return '<li'+(li?' class="'+li+'"':'')+'><details class="pk-done-fold" data-fold="'+safe(key)+'"'+attrs+'><summary data-k="'+safe(key)+'"><span class="arr" aria-hidden="true">▶</span><span>+'+more.length+' '+word+'</span></summary>'+
  '<ul class="pk-done-list">'+more.map(w=>'<li>'+peekWorkerRow(w,cls,'',readOnly)+'</li>').join('')+'</ul></details></li>';
}
const peekChatTime=c=>c.at?ago(c.at):c.working?safe(I18.t('time.now')):'';
function peekGraphBody(activeChats,unlinked,id,saved,readOnly){
 let rowsHtml='';
 const relWorkers=(ws,cid,key)=>{
  const rel=(n,s)=>' data-rel-worker="'+cid+'-'+n+'" data-rel-parent="'+cid+'" data-rel-status="'+s+'"';
  return ws.map((w,wi)=>w.folded?'':'<li>'+peekWorkerRow(w,'pk-rel-wk',rel('w'+wi,w.state),readOnly)+'</li>').join('')+peekDoneFold(ws,key,'pk-rel-wk',readOnly,'',rel('done','done'));
 };
 const unlinkedHtml=unlinked.length?'<div class="pk-rel-row"><div class="pk-rel-unlinked" data-rel-chat="unlinked" data-rel-dashed="1"><b>'+I18.t('ui.unlinked')+'</b><span>'+I18.t('ui.noLinkedChat')+'</span></div><ul class="pk-rel-workers">'+relWorkers(unlinked,'unlinked','done unlinked')+'</ul></div>':'';
 const unlinkedLive=unlinked.length>0&&hasLiveWorker(unlinked);
 let placedUnlinked=!unlinkedHtml;
 activeChats.forEach((c,ci)=>{
  if(!placedUnlinked&&unlinkedLive&&!c.live){rowsHtml+=unlinkedHtml;placedUnlinked=true}
  const cid='c'+ci;
  const chatTime=peekChatTime(c);
  const chatInner='<div class="pk-rel-ctop"><span class="t pk-rel-cname">'+safe(c.name)+'</span>'+(!readOnly&&c.token?'<span class="pk-arr" aria-hidden="true">↗</span>':'')+'</div>'+
   '<div class="pk-rel-csub"><span class="pk-rel-cst '+c.chatState+'"><i class="sdot" aria-hidden="true"></i>'+safe(c.chatStateLabel)+'</span>'+(chatTime?'<span class="pk-rel-cago">'+chatTime+'</span>':'')+'</div>';
  const chatBtn=c.token?{act:'chat',token:c.token,who:id}:{act:'chat',token:'',who:id,disabled:true};
  const chatTip=c.token?I18.t('ui.openChatInOrca'):(saved?T.chatSaved:T.chatNone);
  const chatEl=!readOnly
   ?'<button type="button" class="pk-rel-chat pk-btn" data-rel-chat="'+cid+'" '+pkBtnAttrs(chatBtn,chatTip)+'>'+chatInner+'</button>'
   :'<div class="pk-rel-chat" data-rel-chat="'+cid+'">'+chatInner+'</div>';
  const workersHtml=c.workers.length
   ?relWorkers(c.workers,cid,chatFoldKey(c))
   :'<li><div class="pk-rel-direct" data-rel-worker="'+cid+'-direct" data-rel-parent="'+cid+'" data-rel-status="answering"><b>'+I18.t('ui.answeringDirectly')+'</b> <span>'+I18.t('ui.noWorker')+'</span></div></li>';
  rowsHtml+='<div class="pk-rel-row">'+chatEl+'<ul class="pk-rel-workers">'+workersHtml+'</ul></div>';
 });
 if(!placedUnlinked)rowsHtml+=unlinkedHtml;
 return '<div class="pk-rel-heads"><span>'+I18.t('work.list.headings.2')+'</span><span>'+I18.t('work.list.headings.3')+'</span></div>'+
  '<div class="pk-rel-graph"><svg class="pk-rel-svg" aria-hidden="true"></svg><div class="pk-rel-rows">'+rowsHtml+'</div></div>';
}
function peekTreeBody(activeChats,unlinked,id,saved,readOnly){
 const chatSvg='<span class="pk-chat-ico" aria-hidden="true"><svg viewBox="0 0 14 14"><path d="M2 3h10v6.5H6L3 12V9.5H2z"/></svg></span>';
 const countLbl=activeChats.length?(I18.count('chatLow',activeChats.length)):(I18.t('ui.nUnlinked',{n:unlinked.length}));
 const branch=(ws,key)=>ws.map(w=>w.folded?'':'<li class="pk-tree-branch">'+peekWorkerRow(w,'pk-tree-wbtn','',readOnly)+'</li>').join('')+peekDoneFold(ws,key,'pk-tree-wbtn',readOnly,'pk-tree-branch');
 const unlinkedHtml=unlinked.length?'<div class="pk-tree-chat unlinked"><div class="pk-tree-unlinked-h"><span>'+I18.t('ui.unlinked')+'</span><span class="sub">'+I18.t('ui.noLinkedChat')+'</span></div><ul class="pk-tree-branches">'+branch(unlinked,'done unlinked')+'</ul></div>':'';
 const unlinkedLive=unlinked.length>0&&hasLiveWorker(unlinked);
 let placedUnlinked=!unlinkedHtml;
 let html='<div class="pk-sec-lbl"><span>'+I18.t('ui.activeChatsWorkers')+'</span><span>'+countLbl+'</span></div><div class="pk-tree-list">';
 for(const c of activeChats){
  if(!placedUnlinked&&unlinkedLive&&!c.live){html+=unlinkedHtml;placedUnlinked=true}
  const chatTime=peekChatTime(c);
  const chatInner=chatSvg+'<span class="t pk-tc-name">'+safe(c.name)+'</span>'+
   '<span class="pk-tc-badge '+c.chatState+'"><i class="sdot" aria-hidden="true"></i>'+safe(c.chatStateLabel)+'</span>'+
   (chatTime?'<span class="pk-tc-ago">'+chatTime+'</span>':'')+
   (!readOnly&&c.token?'<span class="pk-arr" aria-hidden="true">↗</span>':'');
  const chatBtn=c.token?{act:'chat',token:c.token,who:id}:{act:'chat',token:'',who:id,disabled:true};
  const chatTip=c.token?I18.t('ui.openChatInOrca'):(saved?T.chatSaved:T.chatNone);
  const chatEl=!readOnly
   ?'<button type="button" class="pk-tree-cbtn pk-btn" '+pkBtnAttrs(chatBtn,chatTip)+'>'+chatInner+'</button>'
   :'<div class="pk-tree-cbtn">'+chatInner+'</div>';
  const branches=c.workers.length
   ?branch(c.workers,chatFoldKey(c))
   :'<li class="pk-tree-branch"><div class="pk-tree-direct"><b>'+I18.t('ui.answeringDirectly')+'</b> <span>'+I18.t('ui.noWorker')+'</span></div></li>';
  html+='<div class="pk-tree-chat">'+chatEl+'<ul class="pk-tree-branches">'+branches+'</ul></div>';
 }
 if(!placedUnlinked)html+=unlinkedHtml;
 return html+'</div>';
}
function peekHtml({id,bot:b,waits,open,activeChats,idleChats,unlinked,resolved,home,saved,readOnly},mode='tree'){
 const waitWho=t=>{const c=t.chip;if(!c)return t.note?safe(t.note):safe(t.label);const who=c.bot?nameOf(c.bot):'';return safe([who,c.when].filter(Boolean).join(' · '))};
 const state=b.active?peekHeaderState(b.active,id):b.remote?safe(lastSeenText(b.remote)):b.unread?T.notRead:I18.t('ui.idle');
 const fn=fullBotName(id);
 const fnLine=fn&&fn!==nameOf(id)?'<span class="pk-fn" title="'+safe(fn)+'">'+safe(fn)+'</span>':'';
 const hasGraph=activeChats.length>0||unlinked.length>0;
 let h='<div class="pk-h">'+avatar(id)+'<div class="pk-n"><b>'+safe(nameOf(id))+'</b>'+fnLine+'<span class="pk-st"><span class="pk-fam">'+safe(family(id))+'</span><span class="pk-sep" aria-hidden="true">·</span><span class="pk-val '+(b.active?'w-run':'')+'">'+state+'</span></span></div></div>';
 let body='';
 if(b.remote&&!hasGraph&&!idleChats.length&&!home){
  body+='<p class="pk-k">'+I18.t('ui.location')+'</p><p class="pk-e">'+safe(I18.t('remote.help',{a:whereText(b.remote.where)}))+'</p>';
 }else{
  if(!hasGraph){
   if(!b.unread)body+='<p class="pk-e">'+I18.t('ui.noActiveChatsOrWorkersRightNow')+'</p>';
  }else if(mode==='graph'){
   body+=peekGraphBody(activeChats,unlinked,id,saved,readOnly);
  }else{
   body+=peekTreeBody(activeChats,unlinked,id,saved,readOnly);
  }
  if(idleChats.length){
   const idleLbl=I18.count('idleChat',idleChats.length);
   // Chats whose ended workers are folded come first and are all listed.
   const shown=Math.max(5,idleChats.filter(c=>c.workers.length).length);
   const idleRows=idleChats.slice(0,shown).map(c=>{
    const d=c.at?ago(c.at):'',done=peekDoneFold(c.workers,chatFoldKey(c),'pk-tree-wbtn',readOnly,'pk-idle-done');
    if(!readOnly&&c.token){
     return '<li><button type="button" class="pk-idle-row pk-btn" '+pkBtnAttrs({act:'chat',token:c.token,who:id},I18.t('ui.openChatInOrca'))+'><span class="t">'+safe(c.name)+'</span>'+(d?'<span class="d">'+d+'</span>':'')+'<span class="pk-arr" aria-hidden="true">↗</span></button></li>'+done;
    }
    return '<li class="pk-idle-row"><span class="t">'+safe(c.name)+'</span>'+(d?'<span class="d">'+d+'</span>':'')+'</li>'+done;
   }).join('')+(idleChats.length>shown?'<li class="pk-more">'+fill(T.askMore,{n:idleChats.length-shown})+'</li>':'');
   body+='<details class="pk-idle-fold" data-fold="idle"><summary data-k="idle"><span class="arr" aria-hidden="true">▶</span><span>'+idleLbl+'</span></summary><ul class="pk-idle-list">'+idleRows+'</ul></details>';
  }
 }
 if(resolved.length){
  body+='<p class="pk-k">'+T.peekResolved+'</p><ul>'+resolved.slice(0,3).map(w=>{
   const sum=resolvedSummary([w]),rep=w.report||w.subject||'';
   const sub='<span class="w-res">'+safe(rep||w.title)+'</span>';
   const tip=[sum,rep,w.id?T.openWorkerTip+' ('+I18.t('work.workerTitle',{i:w.id})+')':w.number?I18.t('ui.openNInOrca',{n:w.number}):''].filter(Boolean).join(' · ');
   return pkRow('',safe(sum),ago(w.at,w.estimated),sub,tip,{key:'worker '+(w.id||w.number),act:w.id?'worker':'item',id:w.id||'',bot:id,number:w.number||0,disabled:!(w.id||w.number)||saved},readOnly);
  }).join('')+pkMore(resolved.length-3)+'</ul>';
 }
 if(waits.length)body+='<p class="pk-k">'+T.peekWaits+'</p><ul>'+waits.slice(0,3).map(t=>pkRow('s-'+t.state,'#'+t.number+' '+safe(t.title),t.since||t.lastAt?lasted(t.since||t.lastAt):'','<span class="st-'+t.state+'">'+safe(t.label)+'</span> · '+waitWho(t),(t.note?t.note+'\n':'')+I18.t('ui.openNInOrca',{n:t.number}),{act:'item',bot:id,number:t.number,disabled:saved},readOnly)).join('')+pkMore(waits.length-3)+'</ul>';
 if(!b.remote||open.length)body+='<p class="pk-k">'+T.peekOpen+' <span class="n">'+open.length+'</span></p>'+(open.length?'<ul>'+open.slice(0,4).map(t=>pkRow('s-'+t.state,'#'+t.number+' '+safe(t.title),t.lastAt?ago(t.lastAt):'','<span class="st-'+t.state+'">'+safe(t.label)+'</span>',I18.t('ui.openNInOrca',{n:t.number}),{act:'item',bot:id,number:t.number,disabled:saved},readOnly)).join('')+pkMore(open.length-4)+'</ul>':'<p class="pk-e">'+(b.unreadItems?T.notReadLine:T.peekNoOpen)+'</p>');
 h+='<div class="pk-scroll">'+body+'</div>';
 const footLeft=readOnly&&!canChat(home)?(b.remote?'<span>'+safe(I18.t('runs.on',{a:b.remote.where}))+'</span>':''):(home?'<button type="button" class="pk-chat" data-k="home" data-act="chat" data-token="'+safe(home)+'" data-who="'+safe(id)+'">'+I18.t('ui.openHomeChat')+'</button>':b.remote?'<span>'+safe(I18.t('runs.on',{a:b.remote.where}))+'</span>':'<button type="button" class="pk-chat" disabled>'+safe(saved?I18.t('ui.updating'):I18.t('ui.noOpenChat'))+'</button>');
 h+='<div class="pk-foot">'+footLeft+'<button type="button" class="pk-det" data-k="details" data-act="bot" data-bot="'+safe(id)+'">'+I18.t('work.details')+'</button></div>';
 return h;
}

// Boot runs from the last panel script so every section is loaded first.
bootPanel();
