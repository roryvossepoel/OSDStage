function mountBase(connectRepository){
'use strict';
const C=BuilderCore,S=BuilderScopes,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initial=S.baseState({});
let s={...S.baseState(project.base || {}),enableBuiltIns:true},advancedOpen=false;
// Repository source is controlled exclusively by the validated connection dialog.
const advancedKeys=['cache','cleanup','preventSleep','logPath','resultPath'];
function helpLink(url,label){return `<a href="${url}" target="_blank" rel="noopener">${label} →</a>`;}
function fieldShell(label,key,control,hint='',badge=false){return `<div class="base-field"><div class="field-heading"><label for="base-${key}">${label}</label>${hint?`<button type="button" class="field-help-toggle" aria-label="Help: ${label}" aria-expanded="false" aria-controls="help-${key}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg></button>`:''}${badge?`<span class="default-tag" data-default-state="${key}">${s[key]===initial[key]?'Default':'Custom'}</span>`:''}</div>${control}${hint?`<div class="field-explanation" id="help-${key}" hidden>${hint}</div>`:''}</div>`;}
function field(label,key,hint='',placeholder='',badge=false){return fieldShell(label,key,`<input id="base-${key}" type="text" data-key="${key}" value="${esc(s[key])}" placeholder="${esc(placeholder)}">`,hint,badge);}
function select(label,key,options,hint=''){return fieldShell(label,key,`<select id="base-${key}" data-key="${key}">${options.map(([v,l])=>`<option value="${v}" ${String(s[key])===v?'selected':''}>${l}</option>`).join('')}</select>`,hint);}
function versionField(){return fieldShell('Module version','version-choice',`<select id="base-version-choice"><option value="current" ${s.moduleVersion==='current'?'selected':''}>Current — latest stable (default)</option><option value="specific" ${s.moduleVersion!=='current'?'selected':''}>Specific version</option></select>`,'Current installs the latest stable Gallery release when the script runs.')+(s.moduleVersion==='current'?'':field('Exact module version','moduleVersion','Use a published version.','1.0.0'));}
function render(){
 const openHelp=new Set([...$('base-form').querySelectorAll('.field-help-toggle[aria-expanded="true"]')].map(el=>el.getAttribute('aria-controls')));
 $('base-form').innerHTML='<div class="base-source-grid"><div class="base-source-column">'+select('Module source','moduleSource',[['gallery','PowerShell Gallery'],['local','Local module']])+'</div><div class="base-source-column">'+(s.moduleSource==='gallery'?versionField():field('Module manifest','modulePath','Enter the path to the OSDStage.psd1 module manifest.','Files\\OSDStage\\OSDStage.psd1'))+
 '</div></div>'+select('Final action','final',[['None','None — leave running (default)'],['Reboot','Reboot'],['Shutdown','Shutdown']],'Runs after successful completion and finalization. Required restarts can still be needed to activate Windows or firmware updates.')+
 `<details id="base-advanced" class="base-advanced" ${advancedOpen?'open':''}><summary><span>Advanced settings</span><span id="advanced-status" class="default-tag"></span></summary><div class="advanced-fields">`+

 field('USB cache volume label','cache','Used only when a matching USB drive is connected. Default: <code>OSDCloud</code>. '+helpLink('../guides.html#cache','How caching works'),'',true)+
 select('Staged files after success','cleanup',[['OnSuccess','Clean up (default)'],['Never','Keep for inspection']])+
 field('Log file path','logPath','Default: <code>%ProgramData%\\OSDStage\\Logs\\Runtime.log</code>. Path on the deployed Windows installation. Leave empty to keep the module setting. '+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#logging','Log locations and troubleshooting'),'',true)+
 field('Result file path','resultPath','Default: <code>%ProgramData%\\OSDStage\\Results\\Latest.json</code>. JSON result on the deployed Windows installation. Leave empty to keep the module setting. The HTML report (<code>DeliveryReport.html</code>) is saved in the same folder. '+helpLink('../report.html#open-report','Report location')+' · '+helpLink('../examples/DeliveryReport.html','View example HTML report'),'',true)+
 `<label class="inlinecheck"><input type="checkbox" data-key="preventSleep" ${s.preventSleep?'checked':''}>Keep the device awake <span class="default-tag">Default: on</span></label>`+
 '</div></details>';
 $('base-advanced').addEventListener('toggle',e=>{advancedOpen=e.target.open;});
 $('base-form').querySelectorAll('[data-key]').forEach(el=>{el[el.tagName==='SELECT'||el.type==='checkbox'?'onchange':'oninput']=()=>{foundationConfirmed=false;$('cart-foundation').textContent='Changes pending';s[el.dataset.key]=el.type==='checkbox'?el.checked:el.value;if(['source','moduleSource'].includes(el.dataset.key))render();else{$('base-form').querySelectorAll('[data-default-state]').forEach(tag=>{const key=tag.dataset.defaultState;tag.textContent=s[key]===initial[key]?'Default':s[key]===''?'Module setting':'Custom';});output();}};});
 $('base-form').querySelectorAll('.field-help-toggle').forEach(button=>{const detail=$(button.getAttribute('aria-controls'));if(openHelp.has(detail.id)){detail.hidden=false;button.setAttribute('aria-expanded','true');}button.onclick=()=>{detail.hidden=!detail.hidden;button.setAttribute('aria-expanded',String(!detail.hidden));};});
 $('base-version-choice')?.addEventListener('change',e=>{foundationConfirmed=false;$('cart-foundation').textContent='Changes pending';s.moduleVersion=e.target.value==='current'?'current':'1.0.0';render();$(s.moduleVersion==='current'?'base-version-choice':'base-moduleVersion')?.focus();});
 output();
}

function output(){
 const changed=advancedKeys.filter(k=>s[k]!==initial[k]).length;
 $('advanced-status').textContent=changed?changed+' changed':'Defaults';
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
