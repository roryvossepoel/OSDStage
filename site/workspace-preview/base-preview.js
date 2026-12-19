let foundationDraft=null;
function mountBase(connectRepository){
'use strict';
const C=BuilderCore,S=BuilderScopes,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base=S.baseState(project.base||{});
let s={...base,...foundationDraft,source:base.source,catalog:base.catalog,enableBuiltIns:true},advancedOpen=false;
function markChanged(){
 foundationConfirmed=false;
 foundationDraft=s;
 $('cart-foundation').textContent='Changes pending';
}
// Repository source is controlled exclusively by the validated connection dialog.
function helpLink(url,label){return `<a href="${url}" target="_blank" rel="noopener">${label} →</a>`;}
const helpControl=FoundationHelp.control;
function fieldShell(label,key,control,hint=''){return `<div class="base-field"><div class="field-heading"><label for="base-${key}">${label}</label>${helpControl(label,key,hint)}</div>${control}</div>`;}
function field(label,key,hint='',placeholder=''){return fieldShell(label,key,`<input id="base-${key}" type="text" data-key="${key}" value="${esc(s[key])}" placeholder="${esc(placeholder)}">`,hint);}
function select(label,key,options,hint=''){return fieldShell(label,key,`<select id="base-${key}" data-key="${key}">${options.map(([v,l])=>`<option value="${v}" ${String(s[key])===v?'selected':''}>${l}</option>`).join('')}</select>`,hint);}
function versionField(){return fieldShell('Module version','version-choice',`<select id="base-version-choice"><option value="current" ${s.moduleVersion==='current'?'selected':''}>Current</option><option value="specific" ${s.moduleVersion!=='current'?'selected':''}>Specific version</option></select>`,'Current (default) installs the latest stable Gallery release when the script runs. For options planned for 1.1.0, select Local module and point to the validation build.')+(s.moduleVersion==='current'?'':field('Exact module version','moduleVersion','Use a published version.','1.0.0'));}
function render(){
 FoundationHelp.close();
 $('base-form').innerHTML='<div class="base-source-grid"><div class="base-source-column">'+select('Module source','moduleSource',[['gallery','PowerShell Gallery'],['local','Local module']])+'</div><div class="base-source-column">'+(s.moduleSource==='gallery'?versionField():field('Module manifest','modulePath','Point to OSDStage.psd1 in the complete local module folder. Use the local 1.0.1-preview6 build to test upcoming 1.1.0 options.','Files\\OSDStage\\OSDStage.psd1'))+
 '</div></div>'+select('Final action','final',[['None','None'],['Reboot','Reboot'],['Shutdown','Shutdown']],'None (default) leaves the session running. Reboot and Shutdown run after successful completion and finalization. Required restarts can still be needed to activate Windows or firmware updates.')+
 `<details id="base-advanced" class="base-advanced" ${advancedOpen?'open':''}><summary>Advanced settings</summary><div class="advanced-fields"><p class="advanced-intro" id="advanced-intro">The default settings are recommended for most deployments. Only change these values if your deployment requires it.</p>`+

 field('USB cache volume label','cache','Used only when a matching USB drive is connected. Default: <code>OSDCloud</code>. '+helpLink('../guides.html#cache','How caching works'))+
 select('Staged files after success','cleanup',[['OnSuccess','Clean up'],['Never','Keep for inspection']],'Temporary deployment files are stored in <code>%SystemRoot%\\Temp\\OSDStage</code> on the target Windows installation. Clean up removes them after a successful deployment. Keep for inspection retains them for troubleshooting. Files are retained automatically if deployment fails. The USB cache is not deleted.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#cleanup-policy','View cleanup policy'))+
 field('Log file path','logPath','Default: <code>%ProgramData%\\OSDStage\\Logs\\Runtime.log</code>. Path on the deployed Windows installation. Leave empty to keep the module setting. '+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#logging','Log locations and troubleshooting'))+
 field('Result file path','resultPath','Default: <code>%ProgramData%\\OSDStage\\Results\\Latest.json</code>. JSON result on the deployed Windows installation. Leave empty to keep the module setting. The HTML report (<code>DeliveryReport.html</code>) is saved in the same folder. '+helpLink('../report.html#open-report','Report location')+' · '+helpLink('../examples/DeliveryReport.html','View example HTML report'))+
 `<div class="base-awake"><label class="inlinecheck" for="base-preventSleep"><input id="base-preventSleep" type="checkbox" data-key="preventSleep" ${s.preventSleep?'checked':''}>Keep the device awake</label>${helpControl('Keep the device awake','preventSleep','Prevents automatic idle sleep during the Windows acquisition and installation phases of OSDStage. The display can still turn off. No power-plan settings are changed. Keep AC power connected.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#automatic-sleep-prevention','View sleep prevention'))}</div>`+
 '</div></details>';
 $('base-advanced').addEventListener('toggle',e=>{advancedOpen=e.target.open;if(!advancedOpen)FoundationHelp.close();});
 $('base-form').querySelectorAll('[data-key]').forEach(el=>{el[el.tagName==='SELECT'||el.type==='checkbox'?'onchange':'oninput']=()=>{markChanged();s[el.dataset.key]=el.type==='checkbox'?el.checked:el.value;if(['source','moduleSource'].includes(el.dataset.key))render();else output();};});
 FoundationHelp.mount($('base-form'));
 $('base-version-choice')?.addEventListener('change',e=>{markChanged();s.moduleVersion=e.target.value==='current'?'current':'1.0.0';render();$(s.moduleVersion==='current'?'base-version-choice':'base-moduleVersion')?.focus();});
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
   foundationDraft=null;
   commit('base',s);
   location.hash=link('repository');
 };
}
render();

}
