/* Shared non-modal Builder help, positioned in the browser's top layer. */
const FoundationHelp=(()=>{
 'use strict';
 let active=null, frame=0;
 function close(){
   if(active?.panel.matches(':popover-open'))active.panel.hidePopover();
   active=null;
 }
 function position(entry){
   const {button,panel}=entry;
   if(!panel.matches(':popover-open'))return;
   const anchor=button.getBoundingClientRect();
   const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
   const inset=12,gap=10;
   if(!anchor.width||!anchor.height||anchor.bottom<=0||anchor.top>=h||anchor.right<=0||anchor.left>=w){panel.hidePopover();return;}
   panel.style.removeProperty('--help-body-height');
   const natural=panel.getBoundingClientRect();
   const above=Math.max(0,anchor.top-gap-inset),below=Math.max(0,h-anchor.bottom-gap-inset);
   const side=above>=natural.height||above>=below?'above':'below';
   const space=side==='above'?above:below;
   const style=getComputedStyle(panel);
   const chrome=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
   panel.style.setProperty('--help-body-height',Math.max(1,space-chrome)+'px');
   const box=panel.getBoundingClientRect(),center=anchor.left+anchor.width/2;
   const left=Math.max(inset,Math.min(center-28,w-inset-box.width));
   const top=Math.max(inset,Math.min(side==='above'?anchor.top-gap-box.height:anchor.bottom+gap,h-inset-box.height));
   panel.style.left=left+'px';
   panel.style.top=top+'px';
   panel.style.setProperty('--help-arrow-x',Math.max(12,Math.min(center-left,box.width-12))+'px');
   panel.dataset.side=side;
   panel.dataset.positioned='true';
 }
 function schedule(){
   if(!active||frame)return;
   frame=requestAnimationFrame(()=>{frame=0;if(active)position(active);});
 }
 function mount(root){
   root.querySelectorAll('.field-help-toggle[popovertarget]').forEach(button=>{
     const panel=document.getElementById(button.getAttribute('aria-controls'));
     if(!panel||!panel.hasAttribute('popover'))return;
     const entry={button,panel};
     panel.addEventListener('beforetoggle',event=>{
       if(event.newState==='open'){
         active=entry;
         button.setAttribute('aria-expanded','true');
       }else{
         button.setAttribute('aria-expanded','false');
         delete panel.dataset.positioned;
         if(active===entry)active=null;
       }
     });
     panel.addEventListener('toggle',event=>{
       if(event.newState==='open'&&panel.matches(':popover-open')){
         position(entry);
         if(panel.matches(':popover-open'))panel.focus({preventScroll:true});
       }
     });
     panel.addEventListener('keydown',event=>{
       if(event.key==='Escape'){
         event.preventDefault();
         panel.hidePopover();
         button.focus({preventScroll:true});
       }
     });
   });
 }
 window.addEventListener('resize',schedule);
 document.addEventListener('scroll',event=>{if(active&&!active.panel.contains(event.target))schedule();},true);
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function control(label,key,hint){return hint?`<button type="button" class="field-help-toggle" aria-label="Help: ${esc(label)}" aria-expanded="false" aria-controls="help-${esc(key)}" popovertarget="help-${esc(key)}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg></button><div class="field-help-popover" id="help-${esc(key)}" popover="auto" role="group" tabindex="-1" aria-labelledby="help-title-${esc(key)}" aria-describedby="help-body-${esc(key)}"><div class="field-help-body"><strong id="help-title-${esc(key)}">${esc(label)}</strong><div id="help-body-${esc(key)}" class="field-help-copy">${hint}</div></div></div>`:'';}
 return {mount,close,control};
})();
