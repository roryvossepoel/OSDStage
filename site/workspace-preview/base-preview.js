/* Non-modal Foundation help, positioned in the browser's top layer. */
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
   root.querySelectorAll('.field-help-toggle').forEach(button=>{
     const panel=document.getElementById(button.getAttribute('aria-controls'));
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
 return {mount,close};
})();

function mountBase(connectRepository){
'use strict';
const C=BuilderCore,S=BuilderScopes,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let s={...S.baseState(project.base || {}),enableBuiltIns:true},advancedOpen=false;
// Repository source is controlled exclusively by the validated connection dialog.
function helpLink(url,label){return `<a href="${url}" target="_blank" rel="noopener">${label} →</a>`;}
function helpControl(label,key,hint){return hint?`<button type="button" class="field-help-toggle" aria-label="Help: ${label}" aria-expanded="false" aria-controls="help-${key}" popovertarget="help-${key}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg></button><div class="field-help-popover" id="help-${key}" popover="auto" role="group" tabindex="-1" aria-labelledby="help-title-${key}" aria-describedby="help-body-${key}"><div class="field-help-body"><strong id="help-title-${key}">${esc(label)}</strong><div id="help-body-${key}" class="field-help-copy">${hint}</div></div></div>`:'';}
function fieldShell(label,key,control,hint=''){return `<div class="base-field"><div class="field-heading"><label for="base-${key}">${label}</label>${helpControl(label,key,hint)}</div>${control}</div>`;}
function field(label,key,hint='',placeholder=''){return fieldShell(label,key,`<input id="base-${key}" type="text" data-key="${key}" value="${esc(s[key])}" placeholder="${esc(placeholder)}">`,hint);}
function select(label,key,options,hint=''){return fieldShell(label,key,`<select id="base-${key}" data-key="${key}">${options.map(([v,l])=>`<option value="${v}" ${String(s[key])===v?'selected':''}>${l}</option>`).join('')}</select>`,hint);}
function versionField(){return fieldShell('Module version','version-choice',`<select id="base-version-choice"><option value="current" ${s.moduleVersion==='current'?'selected':''}>Current</option><option value="specific" ${s.moduleVersion!=='current'?'selected':''}>Specific version</option></select>`,'Current (default) installs the latest stable Gallery release when the script runs.')+(s.moduleVersion==='current'?'':field('Exact module version','moduleVersion','Use a published version.','1.0.0'));}
function render(){
 FoundationHelp.close();
 $('base-form').innerHTML='<div class="base-source-grid"><div class="base-source-column">'+select('Module source','moduleSource',[['gallery','PowerShell Gallery'],['local','Local module']])+'</div><div class="base-source-column">'+(s.moduleSource==='gallery'?versionField():field('Module manifest','modulePath','Enter the path to the OSDStage.psd1 module manifest.','Files\\OSDStage\\OSDStage.psd1'))+
 '</div></div>'+select('Final action','final',[['None','None'],['Reboot','Reboot'],['Shutdown','Shutdown']],'None (default) leaves the session running. Reboot and Shutdown run after successful completion and finalization. Required restarts can still be needed to activate Windows or firmware updates.')+
 `<details id="base-advanced" class="base-advanced" ${advancedOpen?'open':''}><summary>Advanced settings</summary><div class="advanced-fields"><p class="advanced-intro" id="advanced-intro">The default settings are recommended for most deployments. Only change these values if your deployment requires it.</p>`+

 field('USB cache volume label','cache','Used only when a matching USB drive is connected. Default: <code>OSDCloud</code>. '+helpLink('../guides.html#cache','How caching works'))+
 select('Staged files after success','cleanup',[['OnSuccess','Clean up'],['Never','Keep for inspection']],'Temporary deployment files are stored in <code>%SystemRoot%\\Temp\\OSDStage</code> on the target Windows installation. Clean up removes them after a successful deployment. Keep for inspection retains them for troubleshooting. Files are retained automatically if deployment fails. The USB cache is not deleted.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#cleanup-policy','View cleanup policy'))+
 field('Log file path','logPath','Default: <code>%ProgramData%\\OSDStage\\Logs\\Runtime.log</code>. Path on the deployed Windows installation. Leave empty to keep the module setting. '+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#logging','Log locations and troubleshooting'))+
 field('Result file path','resultPath','Default: <code>%ProgramData%\\OSDStage\\Results\\Latest.json</code>. JSON result on the deployed Windows installation. Leave empty to keep the module setting. The HTML report (<code>DeliveryReport.html</code>) is saved in the same folder. '+helpLink('../report.html#open-report','Report location')+' · '+helpLink('../examples/DeliveryReport.html','View example HTML report'))+
 `<div class="base-awake"><label class="inlinecheck" for="base-preventSleep"><input id="base-preventSleep" type="checkbox" data-key="preventSleep" ${s.preventSleep?'checked':''}>Keep the device awake</label>${helpControl('Keep the device awake','preventSleep','Prevents automatic idle sleep during the Windows acquisition and installation phases of OSDStage. The display can still turn off. No power-plan settings are changed. Keep AC power connected.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#automatic-sleep-prevention','View sleep prevention'))}</div>`+
 '</div></details>';
 $('base-advanced').addEventListener('toggle',e=>{advancedOpen=e.target.open;if(!advancedOpen)FoundationHelp.close();});
 $('base-form').querySelectorAll('[data-key]').forEach(el=>{el[el.tagName==='SELECT'||el.type==='checkbox'?'onchange':'oninput']=()=>{foundationConfirmed=false;$('cart-foundation').textContent='Changes pending';s[el.dataset.key]=el.type==='checkbox'?el.checked:el.value;if(['source','moduleSource'].includes(el.dataset.key))render();else output();};});
 FoundationHelp.mount($('base-form'));
 $('base-version-choice')?.addEventListener('change',e=>{foundationConfirmed=false;$('cart-foundation').textContent='Changes pending';s.moduleVersion=e.target.value==='current'?'current':'1.0.0';render();$(s.moduleVersion==='current'?'base-version-choice':'base-moduleVersion')?.focus();});
 output();
}

function output(){
 const errors=S.validateBase(s);
 $('base-errors').innerHTML=errors.map(e=>'<p class="validation">'+esc(e.message)+'</p>').join('');
 const next=$('foundation-continue');
 next.disabled=!!errors.length;
 next.onclick=()=>{
   if(S.validateBase(s).length)return;
   foundationConfirmed=true;
   commit('base',s);
   location.hash=link('repository');
 };
}
render();

}
