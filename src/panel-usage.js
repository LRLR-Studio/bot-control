// Usage card (extracted verbatim from panel.js; 0.13.0).
// Classic script loaded after panel.js — no build step, no extra window globals.
// Reads from panel-projects.js: layoutNow, picture; from panel.js: $, data, ui, usageAgents, botMeta, nameOf, avatar, safe, dateLabel, span, paneHidden, saveUi, orca, ownerName, ownerText, timeZone, tzLabel, tzParts, formatTz, formatMd, formatMdShort, formatHm, formatMdHm.
// Provides to panel.js: loadUsage, drawUsage, usageData, usageTimer, usageNames, namesSig; to panel-projects.js: usageMarks.
// ---- 0.8.0: usage, under the map ----
// Tokens by model over time (0.9.7: rolling last 24h by hour, last 7 days by 24h slice), by bot,
// and what is left of each rate limit, as the worker reads them on the Orca that runs the bots
// (src/usage.mjs). The bars count input + output + cache write; cache reads are listed apart (most
// of the volume, about a tenth of the price). Colors: each AI its own (aiMark/modelColors
// below), none a state color.
let usageData=null,usageTimer=0,usageSoon=0,usageLoading=false,usageRefreshing=false,usageError='';
const usageEl=$('#usage');
// Each AI has a colour of its own (--ai-* in panel.html), checked in both themes for contrast and colour-blind separation, and
// a mark: a ring in that colour, drawn here, no company's logo. Who wants another picture names it in the layout file
// (usage.marks); it comes the way of all pictures (panel-projects.js) and is used only as a picture.
const AI_COLOR={claude:'var(--ai-claude)',openai:'var(--ai-openai)',gemini:'var(--ai-gemini)'},MARK_KEY={claude:'claude',openai:'codex',gemini:'gemini'};
function aiMark(p){
 if(p==='generic')return '<svg class="ai-mark ai-generic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3ZM4 7.5 12 12l8-4.5M12 12v9"/></svg>';
 if(!AI_COLOR[p])return '';
 const k='mark-'+MARK_KEY[p],own=layoutNow.marks?.[MARK_KEY[p]],url=own&&picture(k);
 if(url&&own.style==='tint')return '<span class="ai-mark ai-'+p+' tint" data-art="'+k+'" style="-webkit-mask-image:url(&quot;'+url+'&quot;);mask-image:url(&quot;'+url+'&quot;)" aria-hidden="true"></span>';
 if(url)return '<img class="ai-mark ai-'+p+(own.style==='plate'?' plate':'')+'" alt="" src="'+url+'" decoding="async" draggable="false" data-art="'+k+'">';
 return '<svg class="ai-mark ai-'+p+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7" fill="none" stroke="'+AI_COLOR[p]+'" stroke-width="5"/></svg>';
}
// The pictures came, changed or went: Usage is drawn again when that changes a mark.
let marksSeen='';
const marksSig=()=>JSON.stringify(Object.entries(layoutNow.marks||{}).filter(([k])=>picture('mark-'+k)));
function usageMarks(){if(usageData&&marksSeen!==marksSig())drawUsage()}
// 0.9.4: Gemini-plan allocated 3p models carry the "@gemini-plan" suffix so they stay under
// Gemini's allocation without merging into Claude or Codex totals.
const GEMINI_PLAN_SUFFIX='@gemini-plan';
const GEMINI_PLAN_MAX=40;
const cleanPlan=v=>typeof v==='string'?v.replace(/[\r\n\t\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,GEMINI_PLAN_MAX).trim():'';
const isGeminiAlloc=id=>typeof id==='string'&&id.endsWith(GEMINI_PLAN_SUFFIX);
const baseModelId=id=>isGeminiAlloc(id)?id.slice(0,-GEMINI_PLAN_SUFFIX.length):String(id||'');
const GEMINI_4_CODENAME=/^(neon|hydrogen|helium|carbon)$/i;
const capWord=w=>/^[a-z]/.test(w)?w[0].toUpperCase()+w.slice(1):w;
const titleWords=s=>String(s||'').split(/[-_\s]+/).filter(Boolean).map(capWord).join(' ');
function canonicalModelId(id){
 const s=String(id||'').trim();
 if(!s)return s;
 const hadSuffix=isGeminiAlloc(s);
 const core=hadSuffix?s.slice(0,-GEMINI_PLAN_SUFFIX.length).trim():s;
 const orchDisp=/^orchestrator\s*\(([^)]+)\)$/i.exec(core);
 if(orchDisp){const inner=titleWords(orchDisp[1].replace(/\s*\((?:low|medium|high|xhigh|minimal|thinking)\)\s*$/i,'').trim());return inner?'Gemini Orchestrator ('+inner+')':'Gemini Orchestrator'}
 if(/^orchestrator$/i.test(core))return 'Gemini Orchestrator';
 if(/^gemini[-_]/i.test(core)){
  const clean=core.replace(/-(?:tiered-)?(?:low|medium|high|xhigh|minimal|thinking)$/i,'');
  const genOrch=/^gemini-(\d+(?:\.\d+)?)-orchestrator-(.+)$/i.exec(clean);
  if(genOrch)return 'Gemini '+genOrch[1]+' Orchestrator ('+titleWords(genOrch[2])+')';
  const proOrch=/^gemini-(?:pro-)?orchestrator-(.+)$/i.exec(clean);
  if(proOrch)return 'Gemini Orchestrator ('+titleWords(proOrch[1])+')';
  const words=clean.split(/[-_]+/).filter(Boolean).map(capWord);
  if(words.length===2&&GEMINI_4_CODENAME.test(words[1]))return 'Gemini 4 '+words[1];
  return words.join(' ');
 }
 const gemOrch=/^gemini\s+(neon|hydrogen|helium|carbon)\s*\(([^)]+)\)$/i.exec(core);
 if(gemOrch){const rest=gemOrch[2].trim();const c=capWord(gemOrch[1].toLowerCase());return /^(?:low|medium|high|xhigh|minimal|thinking)$/i.test(rest)?'Gemini 4 '+c:'Gemini 4 '+c+' ('+rest+')'}
 const gemBare=/^gemini\s+(neon|hydrogen|helium|carbon)$/i.exec(core);
 if(gemBare)return 'Gemini 4 '+capWord(gemBare[1].toLowerCase());
 if(hadSuffix&&/^gemini\b/i.test(core))return core;
 return s;
}
function normalizeUsageData(d){
 if(!d||typeof d!=='object'||!Array.isArray(d.models))return d;
 const add4=(a,b)=>[a[0]+(b?.[0]||0),a[1]+(b?.[1]||0),a[2]+(b?.[2]||0),a[3]+(b?.[3]||0)];
 let changed=false;
 const byId=new Map();
 for(const m of d.models){
  if(!m||typeof m!=='object')continue;
  const cid=canonicalModelId(m.id);
  if(cid!==m.id)changed=true;
  const prev=byId.get(cid);
  if(!prev){
   byId.set(cid,{...m,id:cid,provider:/^gemini\b/i.test(cid)?'antigravity':m.provider,
    hours:(m.hours||[]).map(u=>[u?.[0]||0,u?.[1]||0,u?.[2]||0,u?.[3]||0]),
    days:(m.days||[]).map(u=>[u?.[0]||0,u?.[1]||0,u?.[2]||0,u?.[3]||0])});
  }else{
   changed=true;
   prev.hours=prev.hours.map((u,i)=>add4(u,m.hours?.[i]));
   prev.days=prev.days.map((u,i)=>add4(u,m.days?.[i]));
  }
 }
 if(!changed)return d;
 const models=[...byId.values()].sort((a,b)=>fresh(sum4(b.days))-fresh(sum4(a.days)));
 const agents=(d.agents||[]).map(a=>{
  if(!a||typeof a!=='object'||!a.models)return a;
  const nm={};
  for(const [mid,mv] of Object.entries(a.models)){
   const cid=canonicalModelId(mid);
   if(!nm[cid])nm[cid]={today:[...(mv?.today||[0,0,0,0])],week:[...(mv?.week||[0,0,0,0])]};
   else nm[cid]={today:add4(nm[cid].today,mv?.today),week:add4(nm[cid].week,mv?.week)};
  }
  return {...a,models:nm};
 });
 return {...d,models,agents};
}
// Which AI a model id or a rate limit belongs to.
const providerOf=id=>{const s=baseModelId(id);return /^claude-|opus|sonnet|fable|haiku/i.test(s)?'claude':/gpt|codex|^o\d/i.test(s)?'openai':/gemini|^orchestrator\b/i.test(s)?'gemini':''};
const LIMIT_PROVIDER={claude:'claude',codex:'openai',antigravity:'gemini'};
function baseModelLabel(id){
 const s=baseModelId(id);
 if(/^claude-/.test(s)){const [,fam,...v]=s.split('-');return fam.charAt(0).toUpperCase()+fam.slice(1)+(v.length?' '+v.filter(x=>/^\d+$/.test(x)).join('.'):'')}
 return s.replace(/^gpt-/i,'GPT-').replace(/-([a-z])/g,(m,c)=>' '+c.toUpperCase());
}
function modelLabel(id){
 const lbl=baseModelLabel(id);
 return isGeminiAlloc(id)?lbl+' via Gemini plan':lbl;
}
// A model's colour follows its billing route and model: Claude clay/deeper clay for Claude route,
// OpenAI green for Codex/OpenAI route, Gemini blue for native Gemini models and Gemini violet for
// third-party models used through the Gemini plan allocation; unknown providers neutral gray.
const CLAUDE_SHADE=[[/opus/i,'var(--ai-claude)'],[/sonnet/i,'var(--ai-claude-2)'],[/fable/i,'color-mix(in srgb,var(--ai-claude) 55%,var(--bg))'],[/haiku/i,'color-mix(in srgb,var(--ai-claude-2) 55%,var(--bg))']];
// 0.10.4: a Gemini 4 model keeps its own blue whatever its rank; its Orchestrator is that blue in stripes.
const GEMINI_BLUE={neon:'gemini',hydrogen:'hydrogen',helium:'helium'};
const stripeLo=v=>'color-mix(in srgb,var(--ai-'+v+') 30%,var(--bg))';
function geminiBlue(id){
 const v=GEMINI_BLUE[(/\b(neon|hydrogen|helium)\b/i.exec(id)||[])[1]?.toLowerCase()];
 return !v?'':/orchestrator/i.test(id)?'repeating-linear-gradient(135deg,var(--ai-'+v+') 0 2px,'+stripeLo(v)+' 2px 4px)':'var(--ai-'+v+')';
}
// An SVG bar cannot be filled with a CSS gradient: the same stripes as a pattern.
const STRIPE_DEFS='<defs>'+Object.values(GEMINI_BLUE).map(v=>'<pattern id="u-st-'+v+'" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" style="fill:'+stripeLo(v)+'"/><rect width="2" height="4" style="fill:var(--ai-'+v+')"/></pattern>').join('')+'</defs>';
const svgFill=c=>{const m=/^repeating-linear-gradient\(135deg,var\(--ai-([a-z]+)\)/.exec(c);return m?'url(#u-st-'+m[1]+')':c};
function modelColors(models){
 const out={},seen={openai:0,gemini:models.some(m=>geminiBlue(m.id)==='var(--ai-gemini)')?1:0,geminiAlloc:0,other:0};
 for(const m of models){
  if(isGeminiAlloc(m.id)){
   const n=seen.geminiAlloc++;
   out[m.id]=n?'color-mix(in srgb,var(--ai-gemini-2) '+(n===1?60:40)+'%,var(--bg))':'var(--ai-gemini-2)';
   continue;
  }
  const raw=String(m.provider||'').toLowerCase();
  const route=raw==='antigravity'||raw==='gemini'?'gemini':raw==='claude'?'claude':raw==='codex'||raw==='openai'?'openai':'';
  const p=route||providerOf(m.id);
  if(p==='claude')out[m.id]=(CLAUDE_SHADE.find(([r])=>r.test(m.id))||[null,'color-mix(in srgb,var(--ai-claude) 35%,var(--bg))'])[1];
  else if(p==='gemini'&&geminiBlue(m.id))out[m.id]=geminiBlue(m.id);
  else if(p==='openai'||p==='gemini'){const n=seen[p]++;out[m.id]=n?'color-mix(in srgb,var(--ai-'+p+') '+(n===1?55:35)+'%,var(--bg))':'var(--ai-'+p+')'}
  else{const n=seen.other++;out[m.id]=n?'color-mix(in srgb,var(--m6) '+(n===1?65:45)+'%,var(--bg))':'var(--m6)'}
 }
 return out;
}
const fresh=u=>u?u[0]+u[1]+u[3]:0;
const sum4=l=>l.reduce((a,u)=>[a[0]+u[0],a[1]+u[1],a[2]+u[2],a[3]+u[3]],[0,0,0,0]);
function tok(n){n=Math.round(n||0);return n<1000?String(n):n<1e6?(n/1e3).toFixed(n<1e4?1:0).replace(/\.0$/,'')+'K':n<1e9?(n/1e6).toFixed(n<1e7?1:0).replace(/\.0$/,'')+'M':(n/1e9).toFixed(n<1e10?1:0).replace(/\.0$/,'')+'B'}
function niceMax(v){if(v<=0)return 1;const e=Math.pow(10,Math.floor(Math.log10(v))),f=v/e;return (f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*e}
const usageRange=r=>r==='7d'?'7d':'24h';
const REFRESH_SVG='<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.5v2.7h-2.7"/></svg>';
// Another choice of what is read: what was read goes at once, and an answer already on its way counts no more.
let usageAgain=false;
function usageChanged(){usageData=null;usageError='';drawUsage();if(usageLoading)usageAgain=true;else loadUsage()}
async function loadUsage(force=false){
 if(usageLoading||(!force&&paneHidden()))return;
 usageLoading=true;
 if(force){usageRefreshing=true;usageError='';drawUsage()}
 try{
  const r=await orca.plugin.request('usage',force?{force:true}:{},{timeoutMs:30000});
  if(usageAgain){}
  else if(r&&typeof r==='object'&&(r.missing==='off'||r.missing==='unsure'))usageData=r;
  else if(r&&typeof r==='object'&&Array.isArray(r.models)){
   usageData=r;usageError='';
   if(r.partial){clearTimeout(usageSoon);usageSoon=setTimeout(()=>loadUsage(),8000)}
  }else if(force){
   if(!usageData||!Array.isArray(usageData.models))usageData=r&&typeof r==='object'?r:null;
   usageError='Refresh failed';
  }else if(r&&typeof r==='object'){
   usageData=r;
  }
 }catch{
  if(force){usageError='Refresh failed'}
 }finally{
  usageLoading=false;usageRefreshing=false;drawUsage();
  if(usageAgain){usageAgain=false;loadUsage()}
 }
}
const LIMIT_NAME={claude:'Claude',codex:'Codex',antigravity:'Gemini'};
const WINDOW_NAME={session:'5-hour',weekly:'Weekly',fableWeekly:'Weekly, Fable',monthly:'Monthly','gemini-5h':'5-hour','gemini-weekly':'Weekly','3p-5h':'5-hour, Claude & GPT','3p-weekly':'Weekly, Claude & GPT'};
// 0.8.5: the monthly API credit (workers that go through OpenCode), one more bar in Claude's card, as
// BotState.creditView words it. Filled by what is used; none without OpenCode on the Orca that read it.
function creditHtml(c){
 const v=window.BotState.creditView(c);
 if(!v)return '';
 return '<div class="u-lim u-credit'+(v.cls?' '+v.cls:'')+'" data-p="claude" role="listitem" title="'+safe(v.tip)+'">'+
  '<div class="ul-t"><span class="ul-k"><span class="mut">'+safe(v.name)+'</span></span><span class="ul-n">'+(v.word?'<span class="ul-w">'+v.word+'</span> ':'')+safe(v.amount)+'</span></div>'+
  '<div class="ul-bar" aria-hidden="true"><i style="width:'+v.fill.toFixed(1)+'%"></i></div>'+
  '<div class="ul-r">'+safe(v.reset||' ')+'</div></div>';
}
// 0.8.7: one bordered card per provider (Claude, Codex, Gemini) with its mark, name and plan in the
// header and its bars top to bottom; the API credit is Claude's last. A provider with no bar has no
// card; narrow widths stack the cards.
const LIMIT_ORDER=['claude','codex','antigravity'];
function limitHtml(l){
 const left=Math.max(0,Math.min(100,Math.round(l.left))),cls=left<=5?' out':left<=20?' low':'';
 const reset=l.resetsAt?'resets '+formatTz(l.resetsAt,{weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):l.notStarted?'not started':'';
 const age=Date.now()-l.at,asOf=age>=3600000?'as of '+span(Math.round(age/60000))+' ago':'';
 const win=WINDOW_NAME[l.window]||l.window;
 const full=(LIMIT_NAME[l.provider]||l.provider)+' · '+win;
 const pv=LIMIT_PROVIDER[l.provider]||'';
 const reader=l.source==='agy'?'agy usage':'Orca';
 return '<div class="u-lim'+cls+(l.stale?' stale':'')+'"'+(pv?' data-p="'+pv+'"':'')+' role="listitem" title="'+safe(full+': '+left+'% left ('+Math.round(l.used)+'% used), '+reader+' read it '+dateLabel(l.at)+' '+tzLabel(l.at)+(l.stale?l.resetsAt&&l.resetsAt<Date.now()?'; the window has reset since, so this reading is old':'; an old reading':''))+'">'+
  '<div class="ul-t"><span class="ul-k"><span class="mut">'+safe(win)+'</span></span><span class="ul-n">'+(cls?'<span class="ul-w">'+(left<=5?'Out':'Low')+'</span> ':'')+left+'% left</span></div>'+
  '<div class="ul-bar" aria-hidden="true"><i style="width:'+left+'%"></i></div>'+
  '<div class="ul-r">'+safe([reset,asOf].filter(Boolean).join(' · ')||' ')+'</div></div>';
}
const PLAN_SOURCE={claude:'the account active in Orca',codex:'the account active in Orca',antigravity:'read from the Antigravity CLI'};
// 0.9.4: Claude/GPT models used through the Gemini plan (Antigravity or OpenCode google-ai-plan),
// listed inside the Gemini card so they never blend into your Claude plan or API credit.
function geminiAllocHtml(models,range,colors,has3pQuota,hasAgyQuota){
 const alloc=(models||[]).filter(m=>isGeminiAlloc(m?.id));
 if(!alloc.length)return '';
 const pick=r=>alloc.map(m=>({m,u:sum4(r==='24h'?m.hours:m.days)})).filter(x=>fresh(x.u)>0);
 let rows=pick(range),label=range==='24h'?'last 24h':'last 7 days';
 if(!rows.length&&range==='24h'){rows=pick('7d');label='last 7 days'}
 if(!rows.length)return '';
 rows.sort((a,b)=>fresh(b.u)-fresh(a.u)||a.m.id.localeCompare(b.m.id));
 const tip=has3pQuota
  ?'Claude/GPT models used through the Gemini plan (Antigravity / OpenCode google-ai-plan), counted under the Gemini plan\u2019s allocation, not your Claude plan or API credit. Quota and reset time come from '+(hasAgyQuota?'agy usage':'Orca\u2019s readings')+' above.'
  :'Claude/GPT models used through the Gemini plan (Antigravity / OpenCode google-ai-plan), counted under the Gemini plan\u2019s allocation, not your Claude plan or API credit. Tokens only: no current quota or reset-time reading is available from Orca.';
 return '<div class="u-alloc" title="'+safe(tip)+'">'+
  '<div class="u-alloc-h"><b>Included models</b><span>'+label+'</span></div>'+
  '<div class="u-alloc-rows" role="list" aria-label="Gemini plan included models">'+rows.map(({m,u})=>{
   const name=baseModelLabel(m.id);
   const rtip=modelLabel(m.id)+': '+tok(fresh(u))+' ('+label+'; input '+tok(u[0])+', output '+tok(u[1])+', cache write '+tok(u[3])+'; cache read '+tok(u[2])+'). Counted under Gemini plan, not Claude or Codex.';
   return '<div class="u-alloc-row" role="listitem" title="'+safe(rtip)+'"><i class="u-leg-sw" style="background:'+(colors?.[m.id]||'var(--ai-gemini-2)')+'" aria-hidden="true"></i><span class="u-alloc-n">'+safe(name)+'</span><span class="u-alloc-v">'+tok(fresh(u))+'</span></div>';
  }).join('')+'</div></div>';
}
// 0.15.6: an unused bar goes only when its window is over (or never began) and nothing has read it for 12 h:
// a window the account no longer has. One that could not be read just now, or that reset a moment ago,
// stays, dimmed, so nothing below it moves.
const goneLimit=l=>l.stale&&!l.used&&!(l.resetsAt>Date.now())&&Date.now()-l.at>12*3600000;
function limitsHtml(list,credit,plans,models,range,colors){
 const shown=(list||[]).filter(l=>!(goneLimit(l)&&plans?.[l.provider]!=='')),cr=creditHtml(credit);
 const hasAgyQuota=shown.some(l=>l.provider==='antigravity'&&l.source==='agy');
 const has3pQuota=shown.some(l=>l.provider==='antigravity'&&/^3p-/i.test(l.window||''));
 const gAlloc=geminiAllocHtml(models,range,colors,has3pQuota,hasAgyQuota);
 const by=new Map();
 for(const l of shown){const k=l.provider||'';(by.get(k)||by.set(k,[]).get(k)).push(limitHtml(l))}
 if(cr)(by.get('claude')||by.set('claude',[]).get('claude')).push(cr);
 // An account that could not be read (its plan is there, empty) keeps its card, and above, its unused bars.
 for(const k of ['claude','codex'])if(typeof plans?.[k]==='string'&&!by.has(k))by.set(k,['<p class="u-none">Not readable now</p>']);
 if(gAlloc&&!by.has('antigravity'))by.set('antigravity',[]);
 if(!by.size)return '';
 const rank=k=>{const i=LIMIT_ORDER.indexOf(k);return i<0?LIMIT_ORDER.length:i};
 const cols=[...by.entries()].sort((a,b)=>rank(a[0])-rank(b[0])||a[0].localeCompare(b[0]));
 const hasClaude5h=(list||[]).some(l=>l.provider==='claude'&&l.window==='session');
 return '<div class="u-limits" aria-label="Rate limits left">'+cols.map(([k,bars])=>{
  const pv=LIMIT_PROVIDER[k]||'',name=LIMIT_NAME[k]||k;
  const plan=plans&&typeof plans==='object'?cleanPlan(plans[k]):'';
  const planTip=plan?(PLAN_SOURCE[k]?plan+' · '+PLAN_SOURCE[k]:plan):'';
  const headTip=k==='claude'&&!hasClaude5h?'Orca’s own rate-limit readings. No 5-hour reading for Claude here.':k==='antigravity'&&hasAgyQuota?'Gemini plan quotas from agy usage.':'Orca’s own rate-limit readings.';
  const head='<div class="u-prov-h" title="'+safe(headTip)+'">'+aiMark(pv)+'<span class="u-prov-n">'+safe(name)+'</span>'+(plan?'<span class="u-prov-sep" aria-hidden="true"> · </span><span class="u-prov-plan" title="'+safe(planTip)+'">'+safe(plan)+'</span>':'')+'</div>';
  const barsHtml=bars.length?'<div class="u-prov-bars" role="list" aria-label="'+safe(name+' limits left')+'">'+bars.join('')+'</div>':'';
  return '<section class="u-prov"'+(pv?' data-p="'+pv+'"':'')+' aria-label="'+safe(name+' limits left')+'">'+head+barsHtml+(k==='antigravity'?gAlloc:'')+'</section>'}).join('')+'</div>';
}
function chartSvg(d,range,colors,W){
 const h24=range==='24h',n=h24?24:7,H=168,L=40,R=h24?10:4,T=8,B=22,pw=Math.max(60,W-L-R),ph=H-T-B,slot=pw/n,bw=Math.max(2,Math.min(h24?18:44,slot*(h24?.72:.56)));
 const now=Number.isFinite(d.at)?d.at:Date.now();
 const from24h=Number.isFinite(d.from24h)?d.from24h:now-86400000;
 const hour0=Number.isFinite(d.hour0)?d.hour0:Math.floor(now/3600000)*3600000-23*3600000;
 const from7d=Number.isFinite(d.from7d)?d.from7d:now-7*86400000;
 const todayDay=tzParts(now).day;
 const col=i=>d.models.map(m=>[m,(h24?m.hours:m.days)[i]]);
 const tot=Array.from({length:n},(_,i)=>col(i).reduce((a,[,u])=>a+fresh(u),0)),max=niceMax(Math.max(...tot));
 const y=v=>T+ph-v/max*ph;
 let g=STRIPE_DEFS;
 for(const v of [0,max/2,max])g+='<line class="'+(v?'gl':'bl')+'" x1="'+L+'" x2="'+(L+pw)+'" y1="'+Math.round(y(v))+'.5" y2="'+Math.round(y(v))+'.5"/><text class="ax" x="'+(L-6)+'" y="'+(y(v)+4)+'" text-anchor="end">'+tok(v)+'</text>';
 for(let i=0;i<n;i++){
  const x=L+slot*i+(slot-bw)/2;let acc=0;
  let when='';
  if(h24){
   const bStart=hour0+i*3600000,bEnd=bStart+3600000;
   const sStart=i===0&&from24h<bStart?from24h:bStart;
   const sEnd=i===n-1&&now>bStart?now:bEnd;
   const sp=tzParts(sStart),ep=tzParts(sEnd);
   const endIsMidnight=i<n-1&&ep.h===0&&ep.mi===0;
   const endHm=endIsMidnight&&prefsNow.clock!=='12h'?'24:00':formatHm(sEnd);
   const crossDay=!endIsMidnight&&sp.day!==ep.day;
   const z1=tzLabel(sStart),z2=tzLabel(sEnd);
   when=crossDay?(formatMdHm(sStart)+(z1!==z2?' '+z1:'')+'–'+formatMdHm(sEnd)+' '+z2):((sp.day<todayDay?formatMd(sStart)+' ':'')+formatHm(sStart)+(z1!==z2?' '+z1:'')+'–'+endHm+' '+z2);
  }else{
   const sStart=from7d+i*86400000,sEnd=i===n-1?now:from7d+(i+1)*86400000;
   const z1=tzLabel(sStart),z2=tzLabel(sEnd);
   when=formatMdHm(sStart)+(z1!==z2?' '+z1:'')+' to '+formatMdHm(sEnd)+' '+z2;
  }
  for(const [m,u] of col(i)){const v=fresh(u);if(!v)continue;const h=v/max*ph;
   g+='<rect class="b" x="'+x.toFixed(1)+'" y="'+(y(acc)-h).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(.5,h).toFixed(1)+'" fill="'+svgFill(colors[m.id])+'"><title>'+safe(when+' · '+modelLabel(m.id)+': '+tok(v)+' (input '+tok(u[0])+', output '+tok(u[1])+', cache write '+tok(u[3])+'; cache read '+tok(u[2])+')')+'</title></rect>';acc+=v}
  if(h24){
   if(i%6===0){g+='<text class="ax" x="'+(L+slot*i+slot/2).toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle">'+window.BotState.formatHour(hour0+i*3600000)+'</text>';}
   else if(i===n-1)g+='<text class="ax now" x="'+(L+slot*i+slot/2).toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle">now</text>';
  }else{
   const isLast=i===n-1,endMs=from7d+(i+1)*86400000,lbl=isLast?'Now':slot<44?formatMdShort(endMs):formatMd(endMs);
   g+='<text class="ax'+(isLast?' now':'')+'" x="'+(L+slot*i+slot/2).toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle">'+lbl+'</text>';
  }
 }
 return '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+safe((h24?'Tokens in last 24h by hour':'Tokens in last 7 days by 24h slice')+', by model; peak '+tok(Math.max(...tot)))+'">'+g+'</svg>';
}
function agentsHtml(d,range,colors){
 const h24=range==='24h',key=h24?'today':'week';
 const rows=usageAgents(d.agents,data?.meta).map(a=>({a,v:fresh(a[key])})).filter(r=>r.v>0).sort((p,q)=>(!p.a.bot)-(!q.a.bot)||q.v-p.v);
 if(!rows.length)return '<p class="u-empty">No tokens in '+(h24?'last 24h':'last 7 days')+'.</p>';
 const botRows=rows.filter(r=>r.a.bot);
 const botMax=Math.max(1,...botRows.map(r=>r.v));
 const totalAll=Math.max(1,rows.reduce((s,r)=>s+r.v,0));
 const otherLabel='Other (not a bot)';
 return '<div class="u-ags" role="list">'+rows.map(({a,v})=>{
  const segs=d.models.map(m=>[m.id,fresh(a.models[m.id]?.[key])]).filter(([,x])=>x>0);
  const m=a.bot?botMeta(a.bot):null;
  const name=a.bot?(m?m.name:nameOf(a.bot)):otherLabel;
  const split=a.chat+a.worker>0&&!h24?' · own chat '+tok(a.chat)+', workers '+tok(a.worker):'';
  const sharePct=Math.round(v/totalAll*100);
  const ownChats=ownerText('ownChats',ownerName());
  const tip=name+': '+tok(v)+' tokens in '+(h24?'last 24h':'last 7 days')+split+' · '+segs.map(([id,x])=>modelLabel(id)+' '+tok(x)).join(', ')+(a.bot?'':' ('+ownChats+' · '+sharePct+'% of total)');
  const pct=a.bot?Math.max(2,v/botMax*100):0;
  const w=pct.toFixed(1)+'%';
  const mid=a.bot
   ?'<span class="u-bar" aria-hidden="true" style="width:'+w+'">'+segs.map(([id,x])=>'<i style="width:'+(x/v*100).toFixed(2)+'%;background:'+colors[id]+'"></i>').join('')+'</span>'
   :'<span class="u-other-share">'+sharePct+'% of total</span>';
  return '<div class="u-ag'+(a.bot?'':' other')+'" role="listitem" title="'+safe(tip)+'" aria-label="'+safe(tip)+'"><span class="who">'+(a.bot?avatar(a.bot,'bav'):'')+'<span>'+safe(name)+'</span></span>'+mid+
   '<span class="v">'+tok(v)+(a.worker>0&&!h24?' <small>'+Math.round(a.worker/(a.chat+a.worker)*100)+'% workers</small>':'')+'</span>'+
   (a.bot?'':'<span class="u-other-sub">'+safe(ownChats)+'</span>')+'</div>'}).join('')+'</div>';
}
// 0.9.1 / 0.9.4: By model legend grouped by billing route/provider (Claude, Codex, Gemini,
// OpenCode, then any unknown OpenCode provider id with a generic icon, then Other).
const LEGEND_ORDER=['claude','codex','gemini','opencode'];
const LEGEND_META={claude:{label:'Claude',mark:'claude'},codex:{label:'Codex',mark:'openai'},gemini:{label:'Gemini',mark:'gemini'},opencode:{label:'OpenCode',mark:'generic'},other:{label:'Other',mark:'generic'}};
function legendProvider(m){
 if(isGeminiAlloc(m?.id))return 'gemini';
 const raw=String(m?.provider||'').trim().toLowerCase();
 if(raw==='antigravity'||raw==='gemini')return 'gemini';
 if(raw==='claude')return 'claude';
 if(raw==='codex'||raw==='openai')return 'codex';
 if(raw==='opencode')return 'opencode';
 const p=providerOf(m?.id);
 if(p==='claude')return 'claude';
 if(p==='openai')return 'codex';
 if(p==='gemini')return 'gemini';
 return raw||'other';
}
function legendHtml(per,colors){
 if(!per.length)return '';
 const groups=new Map();
 for(const item of per){
  const k=legendProvider(item.m);
  (groups.get(k)||groups.set(k,[]).get(k)).push(item);
 }
 const known=LEGEND_ORDER.filter(k=>groups.has(k));
 const extra=[...groups.keys()].filter(k=>!LEGEND_ORDER.includes(k)&&k!=='other').sort();
 const ordered=[...known,...extra,...(groups.has('other')?['other']:[])];
 const cols=ordered.map(k=>{
  const rows=groups.get(k).slice().sort((a,b)=>fresh(b.u)-fresh(a.u)||a.m.id.localeCompare(b.m.id));
  const meta=LEGEND_META[k]||{label:k,mark:'generic'};
  return '<div class="u-leg-col" data-prov="'+safe(k)+'"><div class="u-leg-h">'+(meta.mark?aiMark(meta.mark):'')+'<span>'+safe(meta.label)+'</span></div><div class="u-leg-rows" role="list">'+
   rows.map(({m,u})=>'<div class="u-leg-row" role="listitem" title="'+safe(modelLabel(m.id)+': input '+tok(u[0])+', output '+tok(u[1])+', cache write '+tok(u[3])+', cache read '+tok(u[2]))+'">'+
    '<i class="u-leg-sw" style="background:'+colors[m.id]+'" aria-hidden="true"></i><span class="u-leg-n">'+safe(modelLabel(m.id))+'</span><span class="u-leg-v">'+tok(fresh(u))+'</span></div>').join('')+
   '</div></div>';
 });
 const n=cols.length;
 return '<div class="u-legend-grid" style="--lcols:'+Math.min(n,4)+';--lcols-2:'+Math.min(n,2)+'">'+cols.join('')+'</div>';
}
function splitHtml(t){
 const items=[
  ['Input',t[0],false,'Input tokens (counted in the bars)'],
  ['Output',t[1],false,'Output tokens (counted in the bars)'],
  ['Cache write',t[3],false,'Cache creation tokens (counted in the bars)'],
  ['Cache read',t[2],true,'Cache read: not counted in the bars (most of the volume, about a tenth of the price)']
 ];
 return '<div class="u-split" role="list" aria-label="Tokens by kind">'+items.map(([l,v,mut,tip])=>
  '<div class="u-sk'+(mut?' u-sk-mut':'')+'" role="listitem" title="'+safe(tip)+'"><span class="u-sk-l">'+l+'</span><b class="u-sk-v">'+tok(v)+'</b></div>').join('')+'</div>';
}
// Only on a new install, until it is read or a choice is made (prefs.mjs intro).
const introHtml=()=>!prefsView.intro||orca.web?'':'<div class="u-intro"><p>Counted from the Claude Code, Codex, Gemini and OpenCode sessions on this computer. The files stay on this computer. Limits come from Orca and, if installed, Google’s agy, which asks Google with your sign-in.</p><span><button type="button" data-uintro="set">Change what is read</button><button type="button" data-uintro="ok">OK</button></span></div>';
// Who the bots are, as Usage names its rows by.
let usageNames='';
const namesSig=()=>JSON.stringify([ownerName(),Object.values(data?.meta||{}).map(m=>[m.id,m.name,m.display,m.project,m.aliases])]);
// Drawn anew the card keeps the keyboard: on the same button, or on its title when that is gone (OK of the first note).
function drawUsage(){
 if(!usageEl)return;
 const a=usageEl.contains(document.activeElement)?document.activeElement:null,same=a&&(a.id?'#'+a.id:a.dataset.urange?'[data-urange="'+a.dataset.urange+'"]':a.dataset.uintro?'[data-uintro="'+a.dataset.uintro+'"]':'#u-title');
 paintUsage();
 if(a&&!usageEl.hidden&&!usageEl.contains(document.activeElement)){const e=usageEl.querySelector(same);(e&&!e.disabled?e:usageEl.querySelector('#u-title'))?.focus({preventScroll:true})}
}
function paintUsage(){
 usageNames=namesSig();marksSeen=marksSig();
 const isOff=usageData?.missing==='off'||prefsNow.usage==='off';usageEl.hidden=isOff;if(isOff){usageEl.innerHTML='';return}
 const d=normalizeUsageData(usageData),only=d?.only==='limits',range=usageRange(ui.usage?.range),h24=range==='24h';
 const readAt=d?.at?formatTz(d.at,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})+' '+tzLabel(d.at):'';
 const refTip=usageRefreshing?'Refreshing usage…':readAt?'Refresh usage (last read '+readAt+')':'Refresh usage';
 const head='<div class="u-head"><div class="u-title-w"><h3 id="u-title" tabindex="-1">Usage</h3>'+
  '<button type="button" class="u-ref'+(usageRefreshing?' spin':'')+'" id="usage-refresh" data-urefresh="1" aria-label="Refresh usage" aria-busy="'+usageRefreshing+'" title="'+safe(refTip)+'"'+(usageRefreshing?' disabled':'')+'>'+REFRESH_SVG+'</button>'+
  (usageError?'<span class="u-ref-err" role="status">'+safe(usageError)+'</span>':d?.partial?'<span class="u-ref-note" title="Still reading transcripts for the first time: numbers will grow for a minute.">Reading…</span>':'')+
  '</div>'+(only||prefsNow.usage==='limits'?'':'<div class="seg" role="radiogroup" aria-label="Usage range"><button role="radio" data-urange="24h" aria-checked="'+h24+'">Last 24h</button><button role="radio" data-urange="7d" aria-checked="'+(!h24)+'">Last 7 days</button></div>')+'</div>'+introHtml();
 if(!d||d.missing||!Array.isArray(d.models)){
  const why={unavailable:'Usage could not be read on this Orca.',failed:'Usage could not be read on this Orca.',unsure:'Usage is not read: the choice in settings could not be read. Choose again there.'}[d?.missing]||'Reading usage…';
  usageEl.innerHTML=head+'<p class="u-empty">'+why+'</p>';return;
 }
 if(only){usageEl.innerHTML=head+(limitsHtml(d.limits,null,d.plans,[],range,{})||'<p class="u-empty">No limits to show yet.</p>');return}
 const colors=modelColors(d.models),key=h24?'today':'week';
 const per=d.models.map(m=>({m,u:sum4(h24?m.hours:m.days)})).filter(x=>fresh(x.u)>0);
 const t=d.totals[key];
 const W=Math.max(240,(usageEl.querySelector('.u-chart')?.clientWidth)||Math.round(usageEl.clientWidth*(usageEl.clientWidth>=860?.6:1))||600);
 const srcParts=[];
 if(d.sources){
  if(d.sources.claude)srcParts.push('Claude Code ('+d.sources.claude+' files)');
  if(d.sources.codex)srcParts.push('Codex ('+d.sources.codex+' files)');
  if(d.sources.antigravity)srcParts.push('Gemini ('+d.sources.antigravity+' files)');
  if(d.sources.opencode)srcParts.push('OpenCode ('+d.sources.opencode+' sessions)');
 }
 const tzText=tzLabel(d.at||Date.now());
 const modelTip='Counted from the agents’ own transcripts on this Orca ('+tzText+')'+(srcParts.length?': '+srcParts.join(', '):'')+'. Bars and totals count input + output + cache write; cache reads are listed apart.';
 const otherLbl='Other (not a bot)';
 const agentTip='A bot’s own chats and its workers by the dispatch that started them. Sessions of no bot ('+ownerText('ownChats',ownerName())+') are under “'+otherLbl+'”. Older workers Orca no longer lists are matched by folder and start time (estimated).';
 usageEl.innerHTML=head+limitsHtml(d.limits,d.credit,d.plans,d.models,range,colors)+
  '<div class="u-grid"><figure class="u-chart" style="margin:0"><div class="u-h4" title="'+safe(modelTip)+'"><span>By model</span><span class="mut">'+tok(fresh(t))+' '+(h24?'last 24h':'last 7 days')+'</span></div>'+
  (per.length?chartSvg(d,range,colors,W):'<p class="u-empty">No tokens in '+(h24?'last 24h':'last 7 days')+'.</p>')+
  legendHtml(per,colors)+splitHtml(t)+'</figure>'+
  '<div class="u-by"><div class="u-h4" title="'+safe(agentTip)+'"><span>By bot</span><span class="mut">workers count for their bot</span></div>'+agentsHtml(d,range,colors)+'</div></div>';
 // The chart is drawn at its column's width: draw again once that is known.
 const c=usageEl.querySelector('.u-chart');if(c&&per.length&&Math.abs(c.clientWidth-W)>8){const svg=c.querySelector('svg');if(svg)svg.outerHTML=chartSvg(d,range,colors,c.clientWidth)}
}
usageEl?.addEventListener('click',e=>{
 const intro=e.target.closest('[data-uintro]');if(intro){if(intro.dataset.uintro==='set'){e.stopPropagation();openSettings('usage')}else choosePref({seen:true});return}
 const ref=e.target.closest('[data-urefresh]');if(ref){loadUsage(true);return}
 const b=e.target.closest('[data-urange]');if(!b)return;ui.usage={...(ui.usage||{}),range:b.dataset.urange};drawUsage();saveUi();
});
{let w=0,t=0;try{new ResizeObserver(()=>{const n=usageEl.clientWidth;if(!n||Math.abs(n-w)<8)return;w=n;clearTimeout(t);t=setTimeout(drawUsage,120)}).observe(usageEl)}catch{}}

