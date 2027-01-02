// Keep the path between decisions open, including the gaps between buttons.
// Only decision rows keep their places. All other sections draw on every update.
const choiceLayout=(()=>{
 const pending=new Map();
 let pointer=null,spot=null,track=null;
 // A small tremor cannot select an answer that arrived under a resting hand.
 // Measure from the original point, not from each small step.
 const slop=4;
 const near=(x,y)=>spot&&Math.max(Math.abs(x-spot.x),Math.abs(y-spot.y))<=slop;
 const atSpot=()=>document.elementFromPoint(spot.x,spot.y)?.closest('.opt');
 const changed=b=>(b||spot.button)&&!same(spot.button,b);
 // A decision without choices has no option row to pin. Its original-item
 // button can be replaced in place when the same UID changes owners.
 function original(target){
  const b=target?.closest?.('.dq [data-act=item]');
  return b&&JSON.stringify([b.dataset.bot,b.dataset.number,b.closest('.dq').dataset.task]);
 }
 const DQ_CTL='.opt,[data-reselect],.dq [data-act=undo],.dq .opt-other-in,.dq [data-act=draft-copy],.dq [data-act=draft-open],.dq [data-act=draft-cancel],.dq [data-act=stale-copy],.dq [data-act=stale-dismiss]';
 const focused=area=>area.contains(document.activeElement)&&document.activeElement.matches(DQ_CTL);
 const inside=(r,x,y)=>r.left<=x&&x<r.right&&r.top<=y&&y<r.bottom;
 const box=el=>el.getBoundingClientRect();
 function release(){
  for(const [area,{draw}] of [...pending]){
   if(focused(area)||pointer&&area.contains(pointer.block))continue;
   pending.delete(area);
   if(area.offsetWidth)draw();
  }
 }
 function aim(e){
  if(e.buttons||e.pointerType!=='mouse')return;
  const block=e.target.closest?.('.dq');
  // A heading or a gap can become an answer while the mouse is still.
  // Keep that hit separately from the decision area held during movement.
  const button=e.target.closest?.('.opt');
  const item=original(e.target);
  if(near(e.clientX,e.clientY)&&spot.item&&spot.item!==item)return;
  if(spot&&(spot.blocked||changed(button))){
   // Crossing onto another control is different from sliding along the
   // answer that displaced the original target, even on a wide button.
   const under=atSpot();
   if(near(e.clientX,e.clientY)&&(spot.blocked||changed(under)))return;
   if(button&&changed(button)&&same(button,under)){
    spot={button:spot.button,blocked:true,x:e.clientX,y:e.clientY};
    return;
   }
  }
  spot={button,item,x:e.clientX,y:e.clientY};
  if(track?.target!==e.target)watch(e.target);
  if(block)pointer={block};
  else if(pointer){
   // Crossing a title, a row gap, or a column gutter is still one movement.
   const held=[...pending].find(([a])=>a.contains(pointer.block));
   const region=pointer.block.closest('.g-needs,.s-attention,#bot-roster,#bot-now');
   if(!held&&region?.contains(e.target)&&!pointer.path){
    // A live update may arrive while the pointer is already in a gap.
    pointer.path=bounds(region);
   }
   const path=held?.[1].bounds||pointer.path;
   if(path&&inside(path,e.clientX,e.clientY))return;
   pointer=null;
  }
  release();
 }
 document.addEventListener('pointermove',aim,true);
 document.addEventListener('pointerleave',()=>{pointer=spot=track=null;release()});
 document.addEventListener('focusout',e=>{
  // Native Tab can move directly to a neighbour before focusin fires.
  if(pending.size&&!e.relatedTarget?.matches?.(DQ_CTL))setTimeout(release,0);
 },true);
 document.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse')spot=track=null},true);
 // Follow content that actually travelled past the pointer, whether by
 // keyboard, scrollbar or wheel. A new button arriving in a redraw is not
 // such a scroll. Keep its identity separate from the user's last selection.
 function watch(target){
  track=null;
  // Document scrolling can carry a decision all the way up to a tab,
  // summary or title. The starting point need not be in a decision pane.
  if(!target)return;
  const panes=new Map();
  for(let el=target;el;el=el.parentElement){
   if(el===document.scrollingElement||el.scrollHeight>el.clientHeight||el.scrollWidth>el.clientWidth)
    panes.set(el,[el.scrollLeft,el.scrollTop]);
  }
  // An empty part of a scroll pane does not move with its contents.
  const anchor=target===document.documentElement?document.body:
   panes.has(target)?[...target.children].find(el=>el.getClientRects().length):target;
  const panel=target.closest('#detail,#bot-now');
  if(anchor)track={target,anchor,rect:box(anchor),panes,button:target.closest('.opt'),
   panel,position:panel&&box(panel)};
 }
 function resetTrack(){
  track=null;
  const before=spot;
  if(before){
   before.scrolling=false;
   queueMicrotask(()=>{
    if(spot===before&&!track)watch(document.elementFromPoint(spot.x,spot.y));
   });
  }
 }
 function beforeDraw(){
  // A status-only refresh must not interrupt a slow wheel gesture. Compare
  // the actual hit, geometry and offsets on both sides of this draw, after
  // scroll restoration and sticky header alignment have run.
  const prior=track;
  if(!prior?.anchor.isConnected){resetTrack();return}
  const hit=atSpot(),r=box(prior.anchor);
  const offsets=[...prior.panes.keys()].map(el=>[el,el.scrollLeft,el.scrollTop]);
  queueMicrotask(()=>{
   if(track!==prior||!spot)return;
   const next=atSpot(),after=box(prior.anchor);
   if(prior.anchor.isConnected&&(!hit&&!next||same(hit,next))&&
      r.left===after.left&&r.top===after.top&&r.width===after.width&&r.height===after.height&&
      offsets.every(([el,x,y])=>el.scrollLeft===x&&el.scrollTop===y))return;
   spot.scrolling=false;
   watch(document.elementFromPoint(spot.x,spot.y));
  });
 }
 const within=(d,travel)=>d>=Math.min(0,travel)-1&&d<=Math.max(0,travel)+1;
 document.addEventListener('scroll',e=>{
  const pane=e.target===document?document.scrollingElement:e.target;
  // A keyboard selection (including Undo) can keep original rows attached
  // while the mouse is elsewhere. Update their clipping independently of
  // whether this scroll establishes a new mouse target.
  for(const [area,p] of pending)if(pane.contains(area)||area.contains(pane))measure(area,p);
  if(!spot||!track?.panes.has(pane)||!track.anchor.isConnected)return;
  // One scrollIntoView may scroll a pane AND the document in one frame.
  // The first event already sees both offsets. A sticky panel travels
  // only as far as its edge, so count its travel within the page delta.
  let dx=0,dy=0;
  for(const [el,[left,top]] of track.panes){
   let x=el.scrollLeft-left,y=el.scrollTop-top;
   if(el===document.scrollingElement&&track.panel){
    const now=box(track.panel),px=track.position.left-now.left,py=track.position.top-now.top;
    if(!within(px,x)||!within(py,y)){resetTrack();return}
    x=px;y=py;
   }
   dx+=x;dy+=y;
  }
  if(!dx&&!dy)return;
  const r=box(track.anchor);
  // If the old content did not translate by the same amount, the pane
  // was reflowed or compensated. Keep the old target and start over.
  if(Math.abs(track.rect.left-r.left-dx)>1||Math.abs(track.rect.top-r.top-dy)>1){
   resetTrack();return;
  }
  const distance=Math.max(Math.abs(dx),Math.abs(dy));
  // Once the user has scrolled past the tolerance, follow the last pixel
  // too. Otherwise the last tick can leave a gap and reach a real choice
  // while the remembered position is still the gap.
  if(!spot.scrolling&&distance<=slop)return;
  const target=document.elementFromPoint(spot.x,spot.y),button=target?.closest('.opt');
  if(spot.blocked||changed(track.button)){
   // A redraw can put the edge of one choice here. Crossing the narrow
   // gutter to its neighbour is still ambiguous. Require travel of at
   // least half a button, or an explicit pointer move to another control.
   const size=track.button||button;
   if(same(button,track.button)||distance<Math.max(slop,size?box(size).height/2:slop))return;
  }
  const heading=target?.closest('#detail .s-attention .mine [data-act=dexpand]');
  spot={button,item:original(target),x:spot.x,y:spot.y,scrolling:true,heading,key:heading?.closest('[data-key]')?.dataset.key};
  const block=target?.closest('.dq');
  if(block)pointer={block};
  watch(target);
 },true);
 function bounds(area){
  const blocks=[...area.querySelectorAll('.dq')].map(box).filter(r=>r.width);
  return {left:Math.min(...blocks.map(r=>r.left)),right:Math.max(...blocks.map(r=>r.right)),
   top:Math.min(...blocks.map(r=>r.top)),bottom:Math.max(...blocks.map(r=>r.bottom))};
 }
 function measure(area,p){
  p.bounds=bounds(area);
  // Long option lists overlap other rows in layout coordinates only. An
  // option clipped by a scroll pane must not block the visible row below.
  p.buttons=[...area.querySelectorAll('.opt')].map(button=>{
   const {left,right,top,bottom}=box(button),r={left,right,top,bottom};
   for(let el=button.parentElement;el;el=el.parentElement){
    if(el.matches('.bl-response,#bot-now,.d-body')){
     const clip=box(el);
     r.top=Math.max(r.top,clip.top);r.bottom=Math.min(r.bottom,clip.bottom);
     r.left=Math.max(r.left,clip.left);r.right=Math.min(r.right,clip.right);
    }
    if(el===area)break;
   }
   return {button,r};
  });
 }
 function hold(area,draw){
  if(spot)beforeDraw();
  const q=focused(area)?document.activeElement.closest('.dq'):pointer?.block;
  if(!q||!area.contains(q)||!area.offsetWidth||q.dataset.view!==choiceView()||
     !q.querySelector('.opt:not(:disabled),[data-reselect],[data-act=undo]:focus,.opt-other-in:not(:disabled)')){
   pending.delete(area);return false;
  }
  if(!pending.has(area)){
   const p={draw};measure(area,p);pending.set(area,p);
  }
  // A closed or replaced decision leaves an inert space of exactly its old size.
  // Remove its text too, including when it became unsafe during the interaction.
  for(const block of area.querySelectorAll('.dq[data-owner]')){
   const t=choiceTask(block),pick=answers.get(block.dataset.owner);
   const changed=!t||[...block.querySelectorAll('.opt')].some(b=>!offered(t,b));
   const copiedTag=pick?.phase==='opened'?String(pick?.copied!==false):'';
   if(!changed&&block.dataset.answer===(pick?.id||'')&&block.dataset.phase===(pick?.phase||'')&&(block.dataset.copied||'')===copiedTag)continue;
   const activeEl=document.activeElement,focus=block.contains(activeEl),wasTyping=focus&&activeEl.matches('.opt-other-in'),h=box(block).height;
   const oldTask=block.dataset.task,oldOwner=block.dataset.owner;
   if(changed){
    if(wasTyping)composingInputs.delete(activeEl);
    const staleHtml=staleForTask(oldTask);
    const liveTask=wasTyping&&oldTask?taskByKey(oldTask):null;
    if(wasTyping&&liveTask?.needsYou&&!liveTask.outside&&aKey(liveTask)===oldOwner){
     // Sequential next question on the same item while user was typing in Other:
     // show preserved stale draft + clean fresh question immediately, and move focus safely off the new input.
     const tmp=document.createElement('template');tmp.innerHTML=decisionBlock(liveTask);
     const next=tmp.content.firstElementChild;
     for(const key of Object.keys(block.dataset))delete block.dataset[key];
     Object.assign(block.dataset,next.dataset);
     block.replaceChildren(...next.childNodes);
     block.style.removeProperty('height');block.style.removeProperty('overflow');
     measure(area,pending.get(area));
     (block.querySelector('[data-act="stale-copy"]')||block.querySelector('[data-act="stale-dismiss"]'))?.focus({preventScroll:true});
     if(staleHtml)toast(T.ansNotNow);
     continue;
    }
    block.innerHTML=(staleHtml||'')+'<button type="button" data-reselect>'+safe(T.ansNotNow)+'</button>';
    for(const key of ['owner','q','event','prompt','task','answer','phase','copied','multi','bundle'])delete block.dataset[key];
    if(focus)(block.querySelector('[data-act="stale-copy"]')||block.querySelector('[data-reselect]'))?.focus({preventScroll:true});
   }else if(wasTyping){
    // Keep the active Other textarea node, focus, selection, and Korean IME composition intact
    // when another window posts an opened/answer notice on the same question.
    if(block===q&&pick&&!mineIds.has(pick.id)&&heldPick(pick))toast(T.ansAlready);
    const tmp=document.createElement('template');tmp.innerHTML=decisionBlock(t);
    const next=tmp.content.firstElementChild;
    block.dataset.answer=next.dataset.answer||'';
    block.dataset.phase=next.dataset.phase||'';
    block.dataset.copied=next.dataset.copied||'';
    const curFoot=block.querySelector('.dq-foot'),nextFoot=next.querySelector('.dq-foot');
    if(curFoot&&nextFoot)curFoot.replaceWith(nextFoot);
    const disabledAll=!!(data?.cached||heldPick(pick)||!answersReady);
    for(const opt of block.querySelectorAll('.opt'))opt.disabled=disabledAll;
    const draftBox=block.querySelector('.dq-draft');
    if(draftBox){
     if(heldPick(pick))draftBox.hidden=true;
     else syncDraftDom(t,activeEl);
    }
    continue;
   }else{
    if(block===q&&pick&&!mineIds.has(pick.id)&&heldPick(pick))toast(T.ansAlready);
    // Other windows, Undo and the countdown must remain current here too.
    const tmp=document.createElement('template');tmp.innerHTML=decisionBlock(t);
    const next=tmp.content.firstElementChild;
    // Undo rebuilds the same choices. Keep their original rectangles and
    // match only the same task, question and label before detaching the nodes.
    const buttons=[...next.querySelectorAll('.opt')];
    for(const ref of pending.get(area).buttons){
     if(!block.contains(ref.button))continue;
     const replacement=buttons.find(b=>same(ref.button,b));
     if(!replacement)continue;
     if(spot?.button===ref.button)spot.button=replacement;
     ref.button=replacement;
    }
    Object.assign(block.dataset,next.dataset);
    block.replaceChildren(...next.childNodes);
   }
   block.style.height=h+'px';block.style.overflow='auto';
  }
  return true;
 }
 function same(a,b){
  if(!a||!b)return false;
  if(a===b)return true;
  const x=a.closest('.dq')?.dataset,y=b.closest('.dq')?.dataset;
  return x&&y&&x.owner===y.owner&&x.task===y.task&&x.q===y.q&&(x.event||'')===(y.event||'')&&x.prompt===y.prompt&&(a.dataset.qIndex||'')===(b.dataset.qIndex||'')&&a.dataset.choice===b.dataset.choice;
 }
 function moved(e){
  if(!e.detail)return false;
  if(e.target.closest?.('[data-act="stale-copy"],[data-act="stale-dismiss"]'))return false;
  const x=e.clientX,y=e.clientY,b=e.target.closest?.('.opt');
  if(near(x,y)&&spot.item&&spot.item!==original(e.target))return true;
  if(near(x,y)&&(spot.blocked&&b||changed(b)))return true;
  for(const [area,p] of pending){
   if(!area.contains(e.target))continue;
   const old=p.buttons.find(s=>inside(s.r,x,y));
   if(old&&!same(old.button,b))return true;
   if(b&&p.buttons.some(s=>s.button===b&&!inside(s.r,x,y)))return true;
  }
  return false;
 }
 // Check before any delegated action, including a chat link replacing a choice.
 document.addEventListener('click',e=>{
  if(!e.target.closest?.('[data-reselect]')&&!moved(e)){
   // Expanding, folding or navigating is an explicit change of layout.
   if(pending.size&&e.target.closest?.('button,[data-act]')&&!e.target.closest('.dq')){
    pointer=null;setTimeout(release,0);
   }
   return;
  }
  e.preventDefault();e.stopImmediatePropagation();
  // Releasing the old rows may itself uncover a different answer. Reject
  // repeated presses here until the user points elsewhere or scrolls it away.
  if(e.detail)spot={button:spot?.button,item:spot?.item,x:e.clientX,y:e.clientY,blocked:true};
  pointer=null;resetTrack();
  if(document.activeElement.matches('.opt,[data-reselect]'))document.activeElement.blur();
  release();toast(T.ansNotNow);say(T.ansNotNow);
 },true);
 function draw(area,html,retry){
  const work=area===nowEl,sel=work?'.g-needs':'.s-attention',group=area.querySelector(sel);
  if(!group||!hold(area,retry)){pending.delete(area);area.innerHTML=html;return}
  const tmp=document.createElement('template');tmp.innerHTML=html;
  const next=tmp.content.querySelector(sel);
  // Keep the original controls attached (including keyboard focus). Insert new
  // decisions below the original ones. Restore normal order when leaving.
  const list=work?'.tasks':'.drows.mine',rows=group.querySelector(list);
  const fresh=new Map([...next?.querySelector(list)?.children||[]].map(el=>[el.dataset.key,el]));
  for(const row of [...rows.children]){
   const key=row.dataset.key,updated=fresh.get(key);
   fresh.delete(key);
   if(row.querySelector('.dq'))continue;
   if(updated)row.replaceWith(updated);
   else if(key){
    // A collapsed older question may also have been above an open one.
    row.style.height=box(row).height+'px';row.replaceChildren();row.removeAttribute('data-key');
   }
  }
  for(const row of fresh.values())rows.append(row);
  if(!work){
   while(rows.nextSibling)rows.nextSibling.remove();
   const other=next?.querySelector('.drows:not(.mine)');
   if(other)rows.after(other);
  }
  const count=group.querySelector('.cnt');
  if(count)count.textContent=next?.querySelector('.cnt')?.textContent||'0';
  if(work)area.querySelector('.summary').replaceWith(tmp.content.querySelector('.summary'));
  const staleNext=tmp.content.querySelector('.dq-stale-wrap'),staleNow=area.querySelector('.dq-stale-wrap');
  if(staleNow&&staleNow!==group.nextSibling)staleNow.remove();
  while(group.nextSibling)group.nextSibling.remove();
  if(staleNext)group.after(staleNext);
  next?.remove();
  for(const el of [...tmp.content.children])if(!el.matches('.scope-bar,.dq-stale-wrap'))area.append(el);
 }
 function scrolledTo(e){
  if(!spot?.scrolling||spot.blocked||!near(e.clientX,e.clientY))return false;
  if(spot.button)return spot.button===e.target.closest?.('.opt')&&spot.button===atSpot();
  // Only a decision disclosure in the same row. Never authorize a chat,
  // worker, external link or a replacement disclosure at these coordinates.
  const b=spot.heading;
  return !!b&&!!spot.key&&b===e.target.closest?.('button')&&
   b===document.elementFromPoint(spot.x,spot.y)?.closest('button')&&
   b.matches('#detail .s-attention .mine [data-act=dexpand]')&&b.closest('[data-key]')?.dataset.key===spot.key;
 }
 // A decision put away with its own button leaves at once. What moves up under a resting pointer is not pressed by it.
 function leave(e){
  pointer=null;pending.clear();resetTrack();
  spot=e?.detail?{button:null,x:e.clientX,y:e.clientY,blocked:true}:null;
 }
 return {draw,hold,leave,scrolledTo,forget:area=>pending.delete(area)};
})();
