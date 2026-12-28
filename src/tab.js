// Bot Control in an editor tab: the page of the side panel (panel.html) in a file of its own, because Orca treats the entry of a custom
// editor as an editor wherever it shows it. Somebody opens a .botcontrol file to get here. The file is only the way in: nothing here or in
// the panel's scripts asks Orca for its content or changes it (orca.document is not used).
// data-surface="tab" is what panel.js and panel-settings.js look at.
(async()=>{
 document.documentElement.dataset.surface='tab';
 try{
  const got=await fetch('./panel.html');
  if(!got.ok)throw Error('panel.html: '+got.status);
  const page=new DOMParser().parseFromString(await got.text(),'text/html');
  // Only what panel.html itself says: Orca may have put a style and scripts of its own into the page it served.
  const files=[...page.querySelectorAll('body script[src]')].map(s=>s.getAttribute('src')).filter(s=>/^\.\/[\w-]+\.js$/.test(s));
  for(const s of page.querySelectorAll('script'))s.remove();
  document.head.append(page.getElementById('panel-style'));
  document.body.replaceChildren(...page.body.childNodes);
  await Promise.all(files.map(src=>new Promise((done,fail)=>{
   const s=document.createElement('script');s.async=false; // in their order
   s.onload=done;s.onerror=()=>fail(Error('not loaded: '+src));s.src=src;document.body.append(s);
  })));
 }catch(err){
  console.error('Bot Control tab: '+(err?.message||err));
  document.body.textContent='Bot Control could not load in this tab. Close the tab and open the file again, or use Bot Control in the right sidebar.';
 }
})();
