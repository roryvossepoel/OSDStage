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
const manifestExample='Files\\OSDStage\\OSDStage.psd1';
function fieldShell(label,key,control,hint=''){return `<div class="base-field"><div class="field-heading"><label for="base-${key}">${label}</label>${helpControl(label,key,hint)}</div>${control}</div>`;}
function field(label,key,hint='',placeholder=''){return fieldShell(label,key,`<input id="base-${key}" type="text" data-key="${key}" value="${esc(s[key])}" placeholder="${esc(placeholder)}">`,hint);}
function select(label,key,options,hint=''){return fieldShell(label,key,`<select id="base-${key}" data-key="${key}">${options.map(([v,l])=>`<option value="${v}" ${String(s[key])===v?'selected':''}>${l}</option>`).join('')}</select>`,hint);}
function versionField(){return fieldShell('Module version','version-choice',`<select id="base-version-choice"><option value="current" ${s.moduleVersion==='current'?'selected':''}>Current</option><option value="specific" ${s.moduleVersion!=='current'?'selected':''}>Specific version</option></select>`,'<b>Current</b> installs the latest stable version of OSDStage from PowerShell Gallery when the script runs.<br><br>'+
   '<b>Specific version</b> installs the exact version you specify, even when a newer version is available.')+(s.moduleVersion==='current'?'':field('Exact module version','moduleVersion','Use a published version.','1.0.0'));}
function render(){
 FoundationHelp.close();
 $('base-form').innerHTML='<div class="base-source-grid"><div class="base-source-column">'+select('Module source','moduleSource',[['gallery','PowerShell Gallery'],['local','Local module']],
   '<b>PowerShell Gallery</b> downloads OSDStage during Windows deployment in WinPE.<br><br>'+
   '<b>Local module</b> loads OSDStage from a module folder you provide. This is useful for offline deployments or testing preview versions.')+'</div><div class="base-source-column">'+(s.moduleSource==='gallery'?versionField():field('Module manifest','modulePath',
   'Enter the path to <code>OSDStage.psd1</code> and include the entire module folder. Relative paths are resolved from the folder containing your deployment script.<br><br>'+
   'Example: <code>'+manifestExample+'</code>',manifestExample))+
 '</div></div>'+select('Final action','final',[['None','None'],['Reboot','Reboot'],['Shutdown','Shutdown']],
   '<b>None (default)</b> leaves the device running, even if an update requires a restart.<br><br>'+
   '<b>Reboot</b> restarts the device after a successful deployment.<br><br>'+
   '<b>Shutdown</b> turns off the device after a successful deployment.<br><br>'+
   'If deployment fails, OSDStage skips the selected action.')+
 `<details id="base-advanced" class="base-advanced" ${advancedOpen?'open':''}><summary>Advanced settings</summary><div class="advanced-fields"><p class="advanced-intro" id="advanced-intro">The default settings are recommended for most deployments.</p>`+

 field('USB cache volume label','cache','OSDStage automatically detects the USB cache by its volume label. Keep <code>OSDCloud</code> unless your USB drive uses a different label.<br>'+helpLink('../guides.html#cache','How caching works'))+
 select('Staged files after success','cleanup',[['OnSuccess','Clean up'],['Never','Keep for inspection']],
   '<b>Clean up (default)</b> removes temporary deployment files from <code>%SystemRoot%\\Temp\\OSDStage</code> after a successful deployment.<br><br>'+
   '<b>Keep for inspection</b> retains these files for troubleshooting.<br><br>'+
   'The staging folder is retained after a failed deployment or manual recovery. The USB cache remains unaffected.<br>'+
   helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#cleanup-policy','View cleanup policy'))+
 field('Log file path','logPath',
   'Specify where OSDStage saves the deployment log on the Windows device.<br><br>'+
   '<b>Default location</b><br><code>%ProgramData%\\OSDStage\\Logs\\<wbr>Runtime.log</code><br><br>'+
   'Leave this field empty to use the module’s configured log path.<br>'+
   helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#logging','Log locations and troubleshooting'))+
 field('Result file path','resultPath',
   'Specify where OSDStage saves the deployment results on the Windows device.<br><br>'+
   '<b>Default location</b><br><code>%ProgramData%\\OSDStage\\Results\\<wbr>Latest.json</code><br><br>'+
   'The delivery report (<code>DeliveryReport.html</code> and <code>DeliveryReport.json</code>) is saved in the same folder.<br><br>'+
   'Leave this field empty to use the module’s configured result path.<br>'+
   helpLink('../report.html#open-report','Report location')+' · '+helpLink('../examples/DeliveryReport.html','View example HTML report'))+
 `<div class="base-awake"><label class="inlinecheck" for="base-preventSleep"><input id="base-preventSleep" type="checkbox" data-key="preventSleep" ${s.preventSleep?'checked':''}>Keep the device awake</label>${helpControl('Keep the device awake','preventSleep','Prevents Windows from automatically going to sleep while SetupComplete installs apps, runs scripts and applies settings.<br><br>The screen can still turn off. Your power plan remains unchanged.<br><br>Keep the device connected to AC power during deployment.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#automatic-sleep-prevention','View sleep prevention'))}</div>`+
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
