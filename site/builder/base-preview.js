let foundationDraft=null;
function mountBase(connectRepository){
'use strict';
const C=BuilderCore,S=BuilderScopes,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base=S.baseState(project.base||{});
let s=S.baseState({...base,...foundationDraft,source:base.source,catalog:base.catalog,repositoryArchitectureMismatchAction:base.repositoryArchitectureMismatchAction,enableBuiltIns:true});
let advancedOpen=!!S.importedPaths(s).length||C.outputFolders.some(({key})=>s[key]),editing='';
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
   '<b>Specific version</b> installs the exact version you specify, even when a newer version is available.')+(s.moduleVersion==='current'?'':field('Exact module version','moduleVersion','Use a published version.','OSDSTAGE_RELEASE_VERSION'));}
function updateEditor(key=''){
 // Standard file names move into the ordinary folder fields, even if the
 // user starts editing a different row without clicking Done first.
 s=S.baseState(s);
 if(foundationDraft)foundationDraft=s;
 for(const {key:folder} of C.outputFolders)$('base-'+folder).value=s[folder];
 editing=key;
 renderImportedPaths();
 output();
}
function renderImportedPaths(){
 const panel=$('imported-settings'),paths=S.importedPaths(s);
 panel.hidden=!paths.length;
 $('advanced-intro').hidden=!!paths.length;
 for(const {key,path,folder} of C.outputFolders){
   $('base-'+key).placeholder=s[path]?'Using the imported file above':folder;
 }
 if(!paths.length){panel.replaceChildren();return;}
 panel.innerHTML='<h3>Imported settings</h3>'+
   (paths.some(item=>item.folderKey)?'<p>Entering a folder below replaces the corresponding file path and restores the default file name.</p>':'')+
   paths.map(({key,label,hint})=>{
     const edit=editing===key,action=edit?'Done':'Edit';
     return `<div class="imported-row">
       <strong id="label-${key}">${label}</strong>
       ${edit?`<input id="base-${key}" type="text" spellcheck="false" aria-labelledby="label-${key}" aria-describedby="hint-${key} issue-${key}" value="${esc(s[key])}">`:`<code>${esc(s[key])}</code>`}
       <div class="imported-actions">
         <button type="button" class="project-action" data-edit-path="${key}" aria-label="${action} · ${label}">${action}</button>
         <button type="button" class="project-action" data-reset-path="${key}" aria-label="Reset ${label}">Reset</button>
       </div>
       ${edit?`<small id="hint-${key}">${esc(hint)}</small>`:''}
       <small id="issue-${key}" data-path-issue="${key}" class="imported-issue" hidden></small>
     </div>`;
   }).join('');
 for(const {key,folderKey} of paths){
   const edit=panel.querySelector('[data-edit-path="'+key+'"]'),input=$('base-'+key);
   function finish(reset){
     if(reset){s[key]='';markChanged();}
     updateEditor();
     const fallback=folderKey?$('base-'+folderKey):$('base-advanced').querySelector('summary');
     (panel.querySelector('[data-edit-path="'+key+'"]')||fallback).focus();
   }
   edit.onclick=()=>{
     if(input){finish(false);return;}
     updateEditor(key);
     $('base-'+key).focus();
     $('base-'+key).select();
   };
   panel.querySelector('[data-reset-path="'+key+'"]').onclick=()=>finish(true);
   if(input){
     input.oninput=()=>{s[key]=input.value;markChanged();output();};
     input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finish(false);}};
   }
 }
}
function render(){
 FoundationHelp.close();
 $('base-form').innerHTML='<div class="base-source-grid"><div class="base-source-column">'+select('Module source','moduleSource',[['gallery','PowerShell Gallery'],['local','Local module']],
   '<b>PowerShell Gallery</b> downloads OSDStage during Windows deployment in WinPE. The script uses <code>-SkipPublisherCheck</code> to skip publisher verification when installing the module because WinPE can reject its manifest.<br><br>'+
   '<b>Local module</b> loads OSDStage from a module folder you provide. This is useful for offline deployments or testing preview versions.')+'</div><div class="base-source-column">'+(s.moduleSource==='gallery'?versionField():field('Module manifest','modulePath',
   'Enter the path to <code>OSDStage.psd1</code> and include the entire module folder. Relative paths are resolved from the folder containing your deployment script.<br><br>'+
   'Example: <code>'+manifestExample+'</code>',manifestExample))+
 '</div></div>'+select('Final action','final',[['None','None'],['Reboot','Reboot'],['Shutdown','Shutdown']],
   '<b>None (default)</b> leaves the device running, even if an update requires a restart.<br><br>'+
   '<b>Reboot</b> restarts the device after a successful deployment.<br><br>'+
   '<b>Shutdown</b> turns off the device after a successful deployment.<br><br>'+
   'If deployment fails, OSDStage skips the selected action.')+
 `<details id="base-advanced" class="base-advanced" ${advancedOpen?'open':''}><summary>Advanced settings</summary><div class="advanced-fields"><p class="advanced-intro" id="advanced-intro">The default settings are recommended for most deployments.</p><section id="imported-settings" hidden></section>`+

 field('USB cache volume label','cache','OSDStage automatically detects the USB cache by its volume label. Keep <code>OSDCloud</code> unless your USB drive uses a different label.<br>'+helpLink('../guides.html#cache','How caching works'))+
 select('Staged files after success','cleanup',[['OnSuccess','Clean up'],['Never','Keep for inspection']],
   '<b>Clean up (default)</b> removes temporary deployment files from <code>%SystemRoot%\\Temp\\OSDStage</code> after a successful deployment.<br><br>'+
   '<b>Keep for inspection</b> retains these files for troubleshooting.<br><br>'+
   'The staging folder is retained after a failed deployment or manual recovery. The USB cache remains unaffected.<br>'+
   helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#cleanup-policy','View cleanup policy'))+
 C.outputFolders.map(({key,label,folder,file})=>field(label,key,
   'Enter a folder on the deployed PC. Leave it empty to keep the default location.<br><br>'+
   '<b>Default folder</b><br><code>'+folder+'</code><br><br>'+
   (key==='logDirectory'?
     'OSDStage saves <code>'+file+'</code> in this folder.<br>'+
     helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#logging','Log locations and troubleshooting'):
     'OSDStage saves <code>'+file+'</code> and both delivery report files (<code>DeliveryReport.html</code> and <code>DeliveryReport.json</code>) here.<br>'+
     helpLink('../report.html#open-report','Report location')+' · '+helpLink('../examples/DeliveryReport.html','View example HTML report')),
   folder)).join('')+
 `<div class="base-awake"><label class="inlinecheck" for="base-preventSleep"><input id="base-preventSleep" type="checkbox" data-key="preventSleep" ${s.preventSleep?'checked':''}>Keep the device awake</label>${helpControl('Keep the device awake','preventSleep','Prevents Windows from automatically going to sleep while SetupComplete installs apps, runs scripts and applies settings.<br><br>The screen can still turn off. Your power plan remains unchanged.<br><br>Keep the device connected to AC power during deployment.<br>'+helpLink('https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#automatic-sleep-prevention','View sleep prevention'))}</div>`+
 '</div></details>';
 $('base-advanced').addEventListener('toggle',e=>{advancedOpen=e.target.open;if(!advancedOpen)FoundationHelp.close();});
 $('base-form').querySelectorAll('[data-key]').forEach(el=>{
   const key=el.dataset.key;
   el[el.tagName==='SELECT'||el.type==='checkbox'?'onchange':'oninput']=()=>{
     markChanged();
     s[key]=el.type==='checkbox'?el.checked:el.value;
     const folder=C.outputFolders.find(item=>item.key===key);
     if(folder&&s[key].trim()&&(s[folder.path]||editing===folder.path)){
       s[folder.path]='';
       if(editing===folder.path)editing='';
       renderImportedPaths();
     }
     if(['source','moduleSource'].includes(key))render();else output();
   };
 });
 renderImportedPaths();
 FoundationHelp.mount($('base-form'));
 $('base-version-choice')?.addEventListener('change',e=>{markChanged();s.moduleVersion=e.target.value==='current'?'current':'OSDSTAGE_RELEASE_VERSION';render();$(s.moduleVersion==='current'?'base-version-choice':'base-moduleVersion')?.focus();});
 output();
}

function output(){
 const errors=S.validateBase(s);
 for(const el of $('imported-settings').querySelectorAll('.imported-issue')){
   const key=el.dataset.pathIssue,folder=C.outputFolders.find(item=>item.path===key);
   const issue=errors.find(e=>e.field===key||(folder&&e.field===folder.key));
   el.textContent=issue?.message||'';
   el.hidden=!issue;
   $('base-'+key)?.setAttribute('aria-invalid',String(!!issue));
 }
 $('base-errors').innerHTML=errors.map(e=>'<p class="validation">'+esc(e.message)+'</p>').join('');
 const next=$('foundation-continue');
 next.disabled=!!errors.length;
 next.onclick=()=>{
   if(S.validateBase(s).length)return;
   foundationConfirmed=true;
   foundationDraft=null;
   commit('base',S.baseState(s));
   location.hash=link('repository');
 };
}
render();

}
