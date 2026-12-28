// Lines on their way, and when a card shows that its bot works. Orca says "this chat works" before the message that woke it
// has been read, so a card used to light up first and its line flew in after. Here is the one place that puts them in
// order: the line leaves, and as it lands the card changes. Only what is shown waits, and only for the bot's own chat: data,
// workers and answers are never held back. working() and chatsOf() (panel.js) ask here, so the card, the hover card, the
// lists and the counts change in the same draw. Classic script loaded after panel.js.
// Reads from panel.js: data, ui, botMap, kind, paneHidden, markNew, mail, render.
// Provides to panel.js: absorb, showWorking, waitsForLine, askNews, settleLines, linesShown, lineLanded, linesGone.
//
// A bot begins to work:  its line is flying         -> the card changes as it lands
//                        its line has just landed   -> at once
//                        nothing known              -> the worker reads new messages once (askNews): a line comes, and the
//                                                      card changes as it lands; none comes, and it changes at once
//                        no line can fly now (list, motion off, hidden, Work tab) -> at once
// NEWS_MAX is the longest a card waits for that read. A message that turns out later to be what woke a bot already shown
// working does not fly any more: its label and a short glow appear on the card.
const NEWS_MAX=1200,NEWS_GRACE=80,LINE_LATE=200,PRIMED=30000;
const WOKE=500; // written up to this long after the start, it is still what started it (the owner's own prompt is noted some 40 ms after)
const LINE_STEP=60,LINE_HOP=650,LINE_FAR=1500; // between two lines sent together; between two hops of a chain; the longest a waiting card's line may be put off
const held4line=new Map();  // bot -> {wait: a read is on its way, asked, line: when its line lands, timer}
const lineLands=new Map();  // bot -> when the last line sent to it lands (performance.now)
const workSince=new Map();  // bot -> when its chat was seen to begin (Date.now)
let chatsOn=null,shownAt=0; // the bots whose chat works, as Orca says; null: the next look only takes note
const linesFly=()=>prefsNow.lineMotion==='on'&&ui.tab==='map'&&!!botMap?.flies;
const waitsForLine=id=>held4line.has(id);
function dropLineHold(id){const h=held4line.get(id);if(!h)return false;clearTimeout(h.timer);held4line.delete(id);return true}
function lineTimer(id,h,ms){clearTimeout(h.timer);h.timer=setTimeout(()=>{if(held4line.get(id)===h&&dropLineHold(id))render()},ms)}
// raw: whose chat works, as Orca says. Returns whose chat is shown working.
function showWorking(raw){
 const was=chatsOn,now=performance.now(),fly=linesFly()&&!data.cached;
 chatsOn=data.cached?null:new Set(raw);
 for(const id of [...workSince.keys()])if(!raw.has(id))workSince.delete(id);
 // Over before its line landed: the line flies on, the card stays as it is.
 for(const [id,h] of [...held4line])if(!fly||!raw.has(id)&&!h.line)dropLineHold(id);
 if(was)for(const id of raw)if(!was.has(id)){
  workSince.set(id,Date.now());
  if(!fly||held4line.has(id))continue;
  const lands=lineLands.get(id);
  if(lands!=null&&lands<=now){lineLands.delete(id);if(now-lands<PRIMED)continue}
  const h={wait:false,asked:false,line:lands>now?lands:0,timer:0};
  held4line.set(id,h);lineTimer(id,h,h.line?h.line-now+LINE_LATE:NEWS_MAX);
 }
 return new Set([...raw].filter(id=>!held4line.has(id)));
}
// After news was taken in: a card with no line and no read to wait for changes now.
function settleLines(){
 let any=false;
 for(const [id,h] of [...held4line])if(!h.line&&!h.wait)any=dropLineHold(id)||any;
 if(any)render();
}
// Orca said a chat works: read what was just written to it, now. One read at a time; bots that begin meanwhile share the next.
let newsBusy=false;
function askNews(){
 for(const h of held4line.values())if(!h.line&&!h.asked)h.wait=true;
 if(!newsBusy)readNews();
}
async function readNews(){
 newsBusy=true;
 for(let l;(l=[...held4line.values()].filter(h=>h.wait&&!h.asked)).length;){
  for(const h of l)h.asked=true;
  try{await mail(true)}catch{}
  // The worker posts what it found before it answers; a moment for that post to come in.
  setTimeout(()=>{for(const h of l)h.wait=false;settleLines()},NEWS_GRACE);
 }
 newsBusy=false;
}
// map3d.js, in the frame in which a line lands.
function lineLanded(id){if(dropLineHold(id)){lineLands.delete(id);render()}}
// A view without a map opens: no line flies there, so no card waits for one.
function linesGone(){if(held4line.size)render()}
// The panel shows again: what began or was written meanwhile is not played back.
function linesShown(){for(const id of [...held4line.keys()])dropLineHold(id);chatsOn=null;lineLands.clear();shownAt=Date.now()}

// Pulses. A reply follows its own request; a message from the bot that just received one follows
// that one (a cascade over hops); other bursts are staggered by time. Ids are seen once; nothing is
// invented: a pulse runs only along a pair that really exchanged that message.
const seen=new Set(),inFlight=new Map();
let newKeys=new Set();
function absorb(list,animate){
 const fresh=list.filter(f=>f.id&&!seen.has(f.id));
 for(const f of list)if(f.id)seen.add(f.id);
 if(animate){newKeys=new Set(fresh.map(f=>'m:'+f.id));markNew();if(prefsNow.lineMotion!=='off'&&fresh.length&&!paneHidden()&&ui.tab==='map'&&!map.hidden&&botMap)flyLines(fresh)}
 settleLines();
}
function flyLines(fresh){
 const now=performance.now(),since=Math.max(shownAt,Date.now()-60000);
 const batch=window.BotState.mapEdges(data.bots,fresh,[],Date.now(),0)
  .flatMap(p=>p.events).filter(f=>f.time>=since).sort((a,b)=>a.time-b.time);
 const arrived=new Map();let i=0;
 for(const f of batch){
  const h=held4line.get(f.b),meta={kind:kind[f.kind]||'',title:f.title||''};
  if(prefsNow.lineMotion==='calm'||!h&&f.time<=(workSince.get(f.b)||0)+WOKE){botMap.pulse(f.a,f.b,0,meta,true);continue}
  const after=f.re&&inFlight.get(f.re),prev=arrived.get(f.a),first=now+Math.min(i++,8)*LINE_STEP;
  let start=Math.max(first,after?after+LINE_HOP:0,prev?Math.min(now+4000,prev+LINE_HOP):0);
  if(h&&start>now+LINE_FAR)start=first;
  inFlight.set(f.id,start);arrived.set(f.b,start);
  const lands=botMap.pulse(f.a,f.b,start,meta);
  if(!lands||!botMap.flies)continue;
  if(!chatsOn?.has(f.b)||h)lineLands.set(f.b,Math.min(lands,lineLands.get(f.b)>now?lineLands.get(f.b):1/0));
  if(h&&!(h.line&&h.line<=lands)){h.line=lands;lineTimer(f.b,h,lands-now+LINE_LATE)}
 }
 for(const [id,t] of inFlight)if(t<now-10000)inFlight.delete(id);
}
