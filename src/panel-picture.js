// The page of the settings on which a picture is chosen: by a file, dropped, or pasted; each works without the others. It is cut to what the stage
// shows by dragging, the arrow keys and the zoom, and drawn again as a small WebP, which also leaves out where it was taken. A logo is taken whole.
// Classic script loaded after panel-setup.js.
// Reads from panel.js: $, safe; panel-setup.js: showPage, leavePage, setupPage, askLayout, whySays, saysUnder, WHY_SAYS, setupHelp, setupButton.
// Provides to panel-setup.js: openPicture.
const PIC_BYTES=13312,PIC_STAGE=240,PIC_ZOOM=4,PIC_SIDE=192;
// What a picture is for: the largest it is stored, whether it is cut (to a round or a square) or taken whole, and whether it begins whole, with
// nothing around it, as a mark of an AI mostly is a logo.
const PIC_FOR={owner:{w:PIC_SIDE,h:PIC_SIDE,cut:'round'},icon:{w:PIC_SIDE,h:PIC_SIDE,cut:'square'},shared:{w:PIC_SIDE,h:PIC_SIDE,cut:'square'},logo:{w:384,h:128,cut:''},mark:{w:96,h:96,cut:'square',whole:true}};
// The kind goes by the first bytes, not by the name.
async function pictureKind(file){
 const b=new Uint8Array(await file.slice(0,4096).arrayBuffer()),t=String.fromCharCode(...b.slice(0,16));
 return b[0]===0x89&&t.slice(1,4)==='PNG'?'image/png':b[0]===0xff&&b[1]===0xd8&&b[2]===0xff?'image/jpeg':t.startsWith('RIFF')&&t.slice(8,12)==='WEBP'?'image/webp':/<svg[\s>]/.test(new TextDecoder().decode(b))?'image/svg+xml':'';
}
async function readPicture(file){
 const type=file&&await pictureKind(file);if(!type)return null;
 // Some decoders accept a partial PNG. Require the complete IEND chunk
 // before offering the preview for saving, without reading the whole file.
 if(type==='image/png'){
  const end=new Uint8Array(await file.slice(-12).arrayBuffer());
  if(end.length!==12||[0,0,0,0,73,69,78,68,174,66,96,130].some((v,i)=>end[i]!==v))return null;
 }
 const url=URL.createObjectURL(new Blob([file],{type})),img=new Image();
 try{img.src=url;await img.decode();return {img,w:img.naturalWidth||PIC_SIDE,h:img.naturalHeight||PIC_SIDE}}catch{return null}finally{URL.revokeObjectURL(url)}
}
// Where the picture is drawn on a square of this side: x, y are the middle's way from the picture's own, in parts of the square.
function pictureBox({w,h,x,y,zoom},side){const k=side/Math.min(w,h)*zoom;return [side/2-w*k/2+x*side,side/2-h*k/2+y*side,w*k,h*k]}
// Zoomed out to here all of it is seen; from 1 on it fills the square.
const picLeast=p=>p.cut==='round'?1:Math.min(p.w,p.h)/Math.max(p.w,p.h);
// The picture never leaves the square further than it must.
function keepIn(p){const [,,w,h]=pictureBox(p,1),lx=Math.max(0,(w-1)/2),ly=Math.max(0,(h-1)/2);p.x=Math.max(-lx,Math.min(lx,p.x));p.y=Math.max(-ly,Math.min(ly,p.y))}
function drawPicture(canvas,p){const c=canvas.getContext('2d');c.imageSmoothingQuality='high';c.clearRect(0,0,canvas.width,canvas.height);c.drawImage(p.img,...(p.cut?pictureBox(p,canvas.width):[0,0,canvas.width,canvas.height]))}
// The size of a picture in a box, whole.
const picWithin=(p,w,h)=>{const k=Math.min(w/p.w,h/p.h);return [Math.max(1,Math.round(p.w*k)),Math.max(1,Math.round(p.h*k))]};
// As good as fits in PIC_BYTES: base64, or '' when this picture cannot be read out again.
async function encodePicture(p){
 const canvas=document.createElement('canvas');[canvas.width,canvas.height]=p.cut?[p.for.w,p.for.h]:picWithin(p,p.for.w,p.for.h);drawPicture(canvas,p);
 try{for(let q=.9;q>0;q-=.1){const blob=await new Promise(ok=>canvas.toBlob(ok,'image/webp',q));if(blob&&(blob.size<=PIC_BYTES||q<.15)){const b=new Uint8Array(await blob.arrayBuffer());let t='';for(const x of b)t+=String.fromCharCode(x);return btoa(t)}}}catch{}
 return '';
}
// key: whose picture it is, as setPicture knows it; then: what gets the focus when it is done.
function openPicture({key,title,then}){
 const what=PIC_FOR[key.split('-')[0]],page={kind:'picture',key,title:()=>title,then,pic:null,
  draw:()=>'<div class="set-row pic-in" id="pic-in"'+(page.pic?' hidden':'')+'><p>'+I18.t('ui.dropAPictureHerePasteOneOr')+'</p><button type="button" class="btn" id="pic-choose" data-first>'+I18.t('ui.chooseAFile')+'</button><input type="file" id="pic-file" accept="image/png,image/jpeg,image/webp,image/svg+xml" tabindex="-1" aria-label="'+I18.t('ui.pictureFile')+'" hidden></div>'+
   (page.pic?'<div class="set-row pic-on">'+(what.cut?'<div class="pic-stage '+what.cut+'" id="pic-stage" tabindex="0" role="group" aria-label="'+I18.t('ui.thePictureDragItOrMoveIt')+'"><canvas width="'+PIC_STAGE*2+'" height="'+PIC_STAGE*2+'"></canvas></div><label class="pic-zoom"><span>'+I18.t('ui.zoom')+'</span><input type="range" id="pic-zoom" min="'+picLeast(page.pic)+'" max="'+PIC_ZOOM+'" step="any"></label>'
    :'<div class="pic-stage" id="pic-stage" tabindex="0" role="group" aria-label="'+I18.t('ui.theLogoWhole')+'"><canvas></canvas></div>')+'</div>':'')+
   '<div class="s-foot"><button type="button" class="btn" id="pic-cancel">'+I18.t('work.cancel')+'</button>'+(page.pic?'<button type="button" class="btn" id="pic-again">'+I18.t('ui.anotherPicture')+'</button><button type="button" class="btn main" id="pic-use">'+I18.t('ui.usePicture')+'</button>':'')+setupHelp('pic')+'</div>',
  left(){for(const [n,f] of page.on)removeEventListener(n,f,true)}};
 const paint=()=>{const c=$('#pic-stage canvas');if(c&&page.pic){if(what.cut)keepIn(page.pic);drawPicture(c,page.pic)}};
 const take=async file=>{
  const got=await readPicture(file);if(setupPage!==page)return;if(!got){saysUnder('pic',WHY_SAYS.type);return}
  page.pic={...got,for:what,cut:what.cut,x:0,y:0,zoom:1};if(what.whole)page.pic.zoom=picLeast(page.pic);drawSetup();const z=$('#pic-zoom'),c=$('#pic-stage canvas');if(z){z.min=picLeast(page.pic);z.value=page.pic.zoom}else[c.width,c.height]=picWithin(page.pic,PIC_STAGE*2,PIC_STAGE*2);saysUnder('pic','');paint();$('#pic-stage').focus({preventScroll:true});
 };
 const first=list=>[...list||[]].find(f=>f instanceof File);
 // While the page is open a picture dropped beside it opens nothing in its place.
 const over=e=>{if([...e.dataTransfer?.types||[]].includes('Files')){e.preventDefault();$('#pic-in')?.classList.toggle('over',e.type==='dragover')}};
 page.on=[['dragover',over],['dragleave',over],['drop',e=>{over(e);$('#pic-in')?.classList.remove('over');const f=first(e.dataTransfer?.files);if(f)take(f)}],['paste',e=>{const f=first(e.clipboardData?.files);if(f){e.preventDefault();take(f)}}]];
 for(const [n,f] of page.on)addEventListener(n,f,true);
 page.press=async id=>{
  if(id==='pic-choose'||id==='pic-again')$('#pic-file').click();else if(id==='pic-cancel')leavePage();
  else if(id==='pic-use'&&!page.busy){
   page.busy=true;const data=await encodePicture(page.pic),r=data?await askLayout('setPicture',{key,data}):{ok:false,why:'type'};page.busy=false;if(setupPage!==page)return;
   if(r.ok)leavePage(then);else saysUnder('pic',whySays(r));
  }
 };
 page.take=take;page.paint=paint;showPage(page);
}
setEl.addEventListener('click',e=>{const b=e.target.closest('button');if(setupPage?.kind==='picture'&&b)setupPage.press(b.id)});
setEl.addEventListener('change',e=>{if(e.target.id==='pic-file'){const f=e.target.files[0];e.target.value='';if(f)setupPage?.take?.(f)}});
setEl.addEventListener('input',e=>{const p=setupPage?.pic;if(e.target.id!=='pic-zoom'||!p)return;const z=+e.target.value;p.x*=z/p.zoom;p.y*=z/p.zoom;p.zoom=z;setupPage.paint()});
// The middle of the round stays where it is under the zoom; a drag goes with the hand.
let picFrom=null;
setEl.addEventListener('pointerdown',e=>{const s=e.target.closest('#pic-stage');if(!s||e.button||!setupPage?.pic?.cut)return;s.setPointerCapture(e.pointerId);picFrom={x:e.clientX,y:e.clientY,at:{...setupPage.pic}}});
setEl.addEventListener('pointermove',e=>{const p=setupPage?.pic;if(!picFrom||!p)return;const side=$('#pic-stage').clientWidth;p.x=picFrom.at.x+(e.clientX-picFrom.x)/side;p.y=picFrom.at.y+(e.clientY-picFrom.y)/side;setupPage.paint()});
for(const n of ['pointerup','pointercancel'])setEl.addEventListener(n,()=>{picFrom=null});
setEl.addEventListener('keydown',e=>{
 const p=setupPage?.pic,d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(e.target.id!=='pic-stage'||!d||!p?.cut||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();p.x+=d[0]*.02;p.y+=d[1]*.02;setupPage.paint();
});
