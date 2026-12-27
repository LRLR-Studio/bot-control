// The owner's card on the map: the round picture or the first letter, the name, the line of waiting decisions, and the pencil that leads to
// both in the settings. Classic script loaded after panel.js.
// Reads from panel.js: $, data, st, orca, safe, meName; panel-projects.js: layoutNow, picture; panel-settings.js: openSettings.
// Provides to panel.js and panel-map.js: ownerCard, paintMe; to panel-setup.js: firstLetter.
const firstLetter=name=>[...name][0]||'B';
const PENCIL='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5l2 2L6 12l-2.6.6L4 10z"/></svg>';
// The owner's round photo and name, not a bot card, inside a rectangular outline border, with the pending-decision line shown below the
// bordered element only when decisions wait. The pencil is a sibling of the card's button: a press on the card itself opens Work.
function ownerCard(box){
 const b=document.createElement('button');b.type='button';b.className='face me-face';b.dataset.act='needs';
 b.innerHTML='<span class="me-box"><span class="av noimg"><em aria-hidden="true"></em></span><span class="me-t"><b></b></span></span><span class="me-d" hidden></span>';
 box.append(b);
 if(!orca.web&&!data?.macOnly){
  const e=document.createElement('button');e.type='button';e.className='me-edit';e.title='Edit your name and picture';e.setAttribute('aria-label',e.title);e.innerHTML=PENCIL;
  e.onclick=ev=>{ev.stopPropagation();openSettings('you')};box.append(e);
 }
 paintMe(box);return box;
}
// The picture, or the letter while there is none or it cannot be drawn.
function paintPhoto(av){
 let img=av.querySelector('img');
 if(!layoutNow.owner.photo){img?.remove();av.classList.add('noimg');return}
 const url=picture('owner');if(img){if(url&&av.dataset.bad!==url&&img.getAttribute('src')!==url)img.src=url;return}
 if(av.dataset.bad&&av.dataset.bad===url)return;
 img=document.createElement('img');Object.assign(img,{alt:'',width:64,height:64,decoding:'async',draggable:false});img.dataset.art='owner';if(url)img.src=url;
 img.onerror=()=>{av.dataset.bad=img.getAttribute('src')||'';av.classList.add('noimg');img.remove()};
 av.classList.remove('noimg');av.prepend(img);
}
// Shows the global pending-decision count below the bordered photo+name only when decisions wait; clicking opens Work.
// 0.10.3: the line's room under the owner is kept with or without decisions (.me-wrap), so nothing moves when it comes or goes.
function paintMe(box){
 const all=st?.totalDecisions??st?.taskCounts?.decisions??0,sent=Math.min(all,st?.totalHanded||0),n=all-sent,d=box.querySelector('.me-d');if(!d)return;
 // 0.10.4: "waiting" counts what still waits for the owner: an answer counts out when its bot has it (not at the
 // press: it may fail or be undone) and is named beside it, so it never reads as finished; one not handled in
 // 3 min counts in again. Work keeps listing every one of them until Orca says it changed.
 const me=meName(),nt=box.querySelector('.me-t b');paintPhoto(box.querySelector('.av'));
 if(nt&&nt.textContent!==me){nt.textContent=me;box.querySelector('.av em').textContent=firstLetter(me)}
 const truncated=!!(nt&&nt.scrollWidth>nt.clientWidth+0.5);
 if(nt){if(truncated)nt.title=me;else nt.removeAttribute('title')}
 const t=n?n+' decision'+(n>1?'s':'')+' waiting'+(sent?' · '+sent+' sent':'')+' ›':sent?sent+' answer'+(sent>1?'s':'')+' sent, not applied yet ›':'';
 if(d.textContent!==t)d.textContent=t;
 d.classList.toggle('on',!!n);d.classList.toggle('sent',!n&&!!sent);
 d.hidden=!t;
 box.classList.toggle('has-dec',!!n);
 const f=box.querySelector('.face');
 const actTip=n?'Show the '+n+' decision'+(n>1?'s':'')+' waiting for you in Work':sent?'Show the answers on their way in Work':'Press to see Work';
 const fTitle=truncated?me+' · '+actTip:actTip;
 if(f.title!==fTitle)f.title=fTitle;
 const aria=t?me+': '+t.replace(' ›',''):me;
 if(f.getAttribute('aria-label')!==aria)f.setAttribute('aria-label',aria);
}
