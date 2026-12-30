function mountComponent(type,draft){
'use strict';
const $=id=>document.getElementById(id),escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const definition=Object.hasOwn(BuilderComponents.definitions,type)?BuilderComponents.definitions[type]:null;
let state={...BuilderCore.defaults(),repositoryIds:'',repositorySkipRefresh:false,...clone(project.parts[type] || {}),...clone(draft||{})},associationMode=state.associationInlineXml?'inline':state.associationXml?'xml':'rules';
if(definition?.imageCommand){
 state.allowRegistryFallback=project.parts[type]?.allowRegistryFallback===true&&state.repositoryIds===project.parts[type].repositoryIds;
}
if(type==='wifi'){
 state.wifi=true;
 if(!BuilderCore.hasInlineWifiPassword(state))state.wifiPassword='';
}
if(type==='inbox'){
 const previous={...(project.parts[type]||{}),...(draft||{})};
 // A new component never selects removal targets implicitly. Existing Tested13
 // deployments open as their original, fixed selection.
 if(!Object.hasOwn(previous,'inboxMode')&&Object.hasOwn(previous,'inboxRemove'))state.inboxMode='custom';
 state.inboxRemove=(project.parts[type]||Object.hasOwn(previous,'inboxMode')||Object.hasOwn(previous,'inboxRemove'))?BuilderComponents.inboxPackages(state).join('\n'):'';
 state.inboxMode='custom';
 state.inboxEnabled=true;
}
function get(p){return p.split('.').reduce((o,k)=>o[k],state)}
function set(p,v){let a=p.split('.'),k=a.pop(),o=a.reduce((o,k)=>o[k],state);o[k]=v;}
function field(label,path,hint='',placeholder='',multiline=false){const attrs=`data-field="${path}" aria-label="${escapeHTML(label)}" placeholder="${escapeHTML(placeholder)}"`;return `<label class="field">${label}${multiline?`<textarea ${attrs}>${escapeHTML(get(path))}</textarea>`:`<input type="text" ${attrs} value="${escapeHTML(get(path))}">`}${hint?`<small>${hint}</small>`:''}</label>`}
function select(label,path,choices){return `<label class="field">${label}<select data-field="${path}" aria-label="${label}">${choices.map(x=>{const [v,t]=Array.isArray(x)?x:[x,x];return `<option value="${v}" ${get(path)===v?'selected':''}>${t}</option>`}).join('')}</select></label>`}
function check(label,path){return `<label class="inlinecheck"><input data-field="${path}" type="checkbox" ${get(path)?'checked':''}>${label}</label>`}
function notice(text){return `<div class="notice">${text}</div>`}
const newRows={registry:()=>({path:'',name:'',type:'DWord',value:'',view:'Registry64'}),variables:()=>({name:'',value:'',action:'Set',expand:false}),fileOperations:()=>({action:'Copy',path:'',source:'',content:'',encoding:'UTF8',force:false,recurse:false}),services:()=>({name:'',startup:'',state:'',timeout:30}),files:()=>({action:'Copy',path:'',source:'',content:'',encoding:'UTF8',force:false}),directories:()=>({action:'Create',path:'',recurse:false,force:false}),associations:()=>({identifiers:'',progId:'',appName:''}),startPins:()=>({kind:'desktopAppId',value:''}),taskbarPins:()=>({kind:'desktopAppId',value:''})};
if(type==='registry'&&!state.registry.length)state.registry.push(newRows.registry());
if(type==='variables'&&!state.variables.length)state.variables.push(newRows.variables());
if(type==='services'&&!state.services.length)state.services.push(newRows.services());
if(type==='associations'&&associationMode==='rules'&&!state.associations.length)state.associations.push(newRows.associations());
if(type==='folders')newRows.fileOperations=()=>({action:'CreateFolder',path:'',source:'',content:'',encoding:'UTF8',force:false,recurse:false});
if(['filesystem','files','folders'].includes(type)){
 state.fileOperations=BuilderCore.orderedFileOperations(state).map(r=>({...newRows.fileOperations(),...r}));
 state.files=[];state.directories=[];
 if(!state.fileOperations.length)state.fileOperations.push(newRows.fileOperations());
}
if(type==='startmenu'&&!state.startEnabled){state.startEnabled=true;state.startMode='pins';state.startPins=[newRows.startPins()];}
if(type==='taskbar'&&!state.taskbarEnabled){state.taskbarEnabled=true;state.taskbarPins=[newRows.taskbarPins()];}
const desktopModes={
 start:!state.startEnabled?'none':state.startMode==='pins'&&!state.startPins.length?'empty':state.startMode,
 taskbar:!state.taskbarEnabled?'none':state.taskbarPins.length?'pins':'empty'
};
const knownClasses=BuilderCore.knownDriverClasses;
const savedClasses=BuilderCore.driverClassList(state.driverClasses);
let selectedClasses=knownClasses.filter(c=>savedClasses.some(x=>x.toLowerCase()===c.toLowerCase()));
let customClasses=savedClasses.filter(c=>!knownClasses.some(x=>x.toLowerCase()===c.toLowerCase())).join('\n');
if(type==='updates')state.driverClassMode=BuilderCore.driverClassMode(state);
function syncDriverClasses(){state.driverClasses=BuilderCore.driverClassList([...selectedClasses,customClasses].join('\n')).join('\n');}
function clearDriverClasses(){selectedClasses=[];customClasses='';state.driverClasses='';}
function draftForCommit(){
 // PATH-only configurations do not require a dummy variable.
 if(type==='variables'&&state.variables.length===1){
  const r=state.variables[0];
  if(!r.name&&!r.value&&r.action==='Set'&&!r.expand)return {...state,variables:[]};
 }
 return state;
}
function rows(key,title,singular,body){return `<div class="rowhead"><h2>${title}</h2><button class="btn" data-add="${key}">+ Add ${singular}</button></div>`+(state[key].length?state[key].map((r,i)=>`<div class="editrow"><div class="rowhead"><strong>${singular} ${i+1}</strong><button class="remove" data-remove="${key}.${i}" aria-label="Remove ${singular} ${i+1}">Remove</button></div>${body(r,`${key}.${i}`,i)}</div>`).join(''):`<p class="empty-hint">No ${title.toLowerCase()} added.</p>`);}
function repositoryForm(){const packageType=definition.repositoryType;return notice(`Enable <strong>Repository</strong> in Deployment settings and enter your catalog URL. These IDs must refer to <strong>${packageType}</strong> packages already published in that catalog. The generated availability check runs before staging.`)+field('Package IDs','repositoryIds','One package ID per line. Use IDs, not display names or local file paths.','',true);}
function pinRows(key,title){return rows(key,title,'pin',(r,p)=>select('Pin type',p+'.kind',[['desktopAppId','Desktop app ID'],['packagedAppId','Packaged app ID'],['desktopAppLink','Shortcut path (.lnk)']])+field(r.kind==='desktopAppLink'?'Shortcut path':'App ID',p+'.value',r.kind==='desktopAppLink'?'The shortcut must exist on the deployed Windows installation.':'Use the application ID, not its display name.'));}

function nameListField(label,path,id,helpKey,hint,sample,rows,feedbackId){
 return '<div class="field component-list-field"><div class="component-list-label"><label for="'+id+'">'+escapeHTML(label)+'</label>'+
  FoundationHelp.control(label,helpKey,hint)+'</div>'+
  '<textarea class="component-list-input" id="'+id+'" data-field="'+path+'" rows="'+rows+'" aria-describedby="help-body-'+helpKey+' '+feedbackId+'" placeholder="'+escapeHTML(sample)+'" spellcheck="false" autocapitalize="off" autocomplete="off">'+escapeHTML(state[path])+'</textarea></div>';
}
function listFeedback(id){return '<div class="component-list-feedback" id="'+id+'" aria-live="polite"></div>';}
function inboxForm(){
 return nameListField('Packages to remove','inboxRemove','inbox-input','inbox-packages','Enter exact Windows inbox package names, one per line. The displayed names are samples only.','Microsoft.BingNews\nMicrosoft.BingWeather\nMicrosoft.GamingApp',5,'inbox-input-message')+
  listFeedback('inbox-input-message')+
  '<div class="inbox-diagnose">'+check('Diagnose only','inboxDiagnose')+
  FoundationHelp.control('Diagnose only','inbox-diagnose','Checks and logs which selected apps would be removed during SetupComplete. No apps are removed.')+'</div>';
}
function featuresForm(){
 return nameListField('Features to enable','featuresEnable','features-enable','features-enable','Enter exact Windows feature names, one per line. Enabling features may require Windows servicing content. The displayed names are samples only.','TelnetClient\nNetFx3',4,'features-input-message')+
  nameListField('Features to disable','featuresDisable','features-disable','features-disable','Enter exact Windows feature names, one per line. The displayed names are samples only.','WorkFolders-Client\nSMB1Protocol',4,'features-input-message')+
  listFeedback('features-input-message');
}
function capabilitiesForm(){
 return nameListField('Capabilities to add','capabilitiesAdd','capabilities-add','capabilities-add','Enter full Windows capability names from Get-WindowsCapability, one per line. Leave empty when no capabilities need to be added. Adding capabilities may require Windows servicing content. The displayed names are samples only.','XPS.Viewer~~~~0.0.1.0\nOpenSSH.Server~~~~0.0.1.0',3,'capabilities-input-message')+
  nameListField('Capabilities to remove','capabilitiesRemove','capabilities-remove','capabilities-remove','Enter full Windows capability names from Get-WindowsCapability, one per line. Leave empty when no capabilities need to be removed. The displayed name is a sample only.','OpenSSH.Client~~~~0.0.1.0',3,'capabilities-input-message')+
  listFeedback('capabilities-input-message');
}
function mountNameLists(){
 const B=BuilderComponents,form=$('component-form'),valid=type==='inbox'?B.validInboxPackage:type==='capabilities'?B.validCapabilityName:B.validFeatureName;
 FoundationHelp.mount(form);
 // Keep native text editing. Normalize pasted or completed lists without
 // discarding invalid tokens or modifying the user's chosen feature state.
 function normalize(value){
  const names=B.parseNameList(value);
  return names.every(valid)?names.join('\n'):value;
 }
 form.querySelectorAll('.component-list-input').forEach(input=>{
  const path=input.dataset.field;
  const sync=()=>{state[path]=input.value;updateOutput();};
  input.value=normalize(input.value);
  state[path]=input.value;
  input.onpaste=event=>{
   const value=event.clipboardData?.getData('text/plain');
   if(!value)return;
   event.preventDefault();
   const next=input.value.slice(0,input.selectionStart)+value+input.value.slice(input.selectionEnd);
   input.value=normalize(next);
   input.setSelectionRange(input.value.length,input.value.length);
   sync();
  };
  input.onblur=()=>{
   const normalized=normalize(input.value);
   if(normalized!==input.value)input.value=normalized;
   sync();
  };
 });
 updateOutput();
}
function helpField(label,id,control,hint,note=''){
 return '<div class="field component-help-field"><div class="component-list-label"><label for="'+id+'">'+escapeHTML(label)+'</label>'+FoundationHelp.control(label,id,hint)+'</div>'+control+(note?'<small>'+escapeHTML(note)+'</small>':'')+'</div>';
}
function wifiText(path,placeholder=''){
 return '<input type="text" id="'+path+'" data-field="'+path+'" value="'+escapeHTML(state[path])+'" placeholder="'+escapeHTML(placeholder)+'">';
}
function wifiForm(){
 const warning='<div class="wifi-credential-warning"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.3 3.9 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg><div><strong>Security warning</strong><p>Wi-Fi passwords may be stored in plain text in XML files or the generated PowerShell script. Use with caution and keep these files secure.</p></div></div>';
 const source=warning+helpField('Profile source','wifiMode','<select id="wifiMode" data-field="wifiMode">'+[['xml','XML file'],['settings','Network settings']].map(([value,label])=>'<option value="'+value+'"'+(state.wifiMode===value?' selected':'')+'>'+label+'</option>').join('')+'</select>','Use an exported Windows WLAN XML profile or generate the profile from network settings.');
 if(state.wifiMode==='xml')return source+
  helpField('XML file path','wifiPath',wifiText('wifiPath','Files\\WiFi.xml'),'Use an exported Windows WLAN profile. The XML may contain a clear-text password; keep it secure.','Supply the XML file separately at this path. Relative paths start in the generated WinPE script folder.')+
  listFeedback('wifi-input-message');
 const personal=state.wifiSecurity!=='Open',inline=state.wifiPasswordMode==='inline';
 const password=personal?'<fieldset class="wifi-password-options"><legend>Password</legend>'+
  '<label><input type="radio" name="wifiPasswordMode" value="prompt"'+(inline?'':' checked')+'> Prompt in WinPE</label>'+
  '<label><input type="radio" name="wifiPasswordMode" value="inline"'+(inline?' checked':'')+'> Include in generated script</label></fieldset>'+
  (inline?'<label class="field" for="wifiPassword">Wi-Fi password<input type="password" id="wifiPassword" data-field="wifiPassword" autocomplete="new-password" spellcheck="false" autocapitalize="off" aria-describedby="wifi-password-note wifi-input-message" placeholder="Wi-Fi password"></label><p class="wifi-password-note" id="wifi-password-note">The password is included in the generated script, not in browser storage or exported Builder settings.</p>':'<p class="wifi-password-note">The Wi-Fi password is requested securely in WinPE.</p>'):'';
 return source+field('Network name (SSID)','wifiSSID','','CorporateWiFi')+
  helpField('Profile name (optional)','wifiProfileName',wifiText('wifiProfileName'),'Defaults to the network name when left empty.')+
  '<div class="fields">'+select('Security','wifiSecurity',[['WPA2Personal','WPA2-Personal'],['WPA3Personal','WPA3-Personal'],['Open','Open']])+select('Connection mode','wifiConnection',[['Auto','Automatic'],['Manual','Manual']])+'</div>'+
  check('Hidden network','wifiHidden')+password+listFeedback('wifi-input-message');
}
function registrySelect(id,path,choices){
 return '<select id="'+id+'" data-field="'+path+'">'+choices.map(([value,label])=>'<option value="'+value+'"'+(get(path)===value?' selected':'')+'>'+label+'</option>').join('')+'</select>';
}
function registryText(id,path,placeholder=''){
 return '<input type="text" id="'+id+'" data-field="'+path+'" value="'+escapeHTML(get(path))+'" placeholder="'+escapeHTML(placeholder)+'" spellcheck="false" autocapitalize="off" autocomplete="off">';
}
function registrySettingForm(preset){
 const {id,title,question,choices,row,note}=preset;
 const value=state.registry[0]?.value;
 const details='<code class="preset-key">'+escapeHTML(row.path)+'</code><code class="preset-key">'+escapeHTML(row.name)+' (DWORD, 64-bit view)</code><p>Yes writes 1. No writes 0.</p>'+
  (preset.detail?'<p>'+escapeHTML(preset.detail)+'</p>':'');
 const options=['1','0'].map(v=>'<label class="preset-choice">'+
  '<input type="radio" name="preset-value" value="'+v+'" aria-labelledby="preset-label-'+v+'" aria-describedby="preset-detail-'+v+'"'+(value===v?' checked':'')+'>'+
  '<span><strong id="preset-label-'+v+'">'+(v==='1'?'Yes':'No')+'</strong><span id="preset-detail-'+v+'">'+escapeHTML(choices[v])+'</span></span></label>');
 return '<div class="component-help-field component-list-label"><strong id="preset-question">'+escapeHTML(question)+'</strong>'+
  FoundationHelp.control(title,'preset-'+id,details)+'</div><div class="preset-choices" role="radiogroup" aria-labelledby="preset-question">'+options.join('')+'</div>'+
  (note?'<p class="component-caption">'+escapeHTML(note)+'</p>':'')+listFeedback('preset-message');
}
function registryForm(){
 const pathHelp='Enter a full path using HKLM (HKEY_LOCAL_MACHINE), HKCR (HKEY_CLASSES_ROOT) or HKU (HKEY_USERS). HKCR targets machine-wide Classes. Changes run as SYSTEM during SetupComplete; HKU requires an explicit, already loaded hive. No user profiles are loaded. Recognized WOW6432Node paths are translated to the logical key and automatically select the 32-bit view.';
 const viewHelp='64-bit targets the native registry view. 32-bit (WOW64) targets the redirected view for keys such as HKLM\\SOFTWARE\\WOW6432Node. Windows default uses the executing host view. Some keys are shared by both views.';
 const types=[['Key','Key only'],['String','REG_SZ (String)'],['ExpandString','REG_EXPAND_SZ'],['MultiString','REG_MULTI_SZ'],['Binary','REG_BINARY'],['DWord','REG_DWORD'],['QWord','REG_QWORD']];
 const views=[['Registry64','64-bit'],['Registry32','32-bit (WOW64)'],['Default','Windows default']];
 return state.registry.map((r,i)=>{
  const p='registry.'+i,id='registry-'+i;
  const header='<div class="registry-entry-heading"><strong>Entry '+(i+1)+'</strong>'+(state.registry.length>1?'<button type="button" class="registry-remove" data-remove="'+p+'" aria-label="Remove entry '+(i+1)+'">Remove</button>':'')+'</div>';
  const path=helpField('Registry key',id+'-path',registryText(id+'-path',p+'.path','HKEY_LOCAL_MACHINE\\SOFTWARE\\Example'),pathHelp);
  const typeField=plainField('Type',id+'-type',registrySelect(id+'-type',p+'.type',types));
  const view=helpField('Registry view',id+'-view',registrySelect(id+'-view',p+'.view',views),viewHelp);
  let data='';
  if(r.type!=='Key'){
   const name=helpField('Value name',id+'-name',registryText(id+'-name',p+'.name','Enabled'),'Leave empty to configure the unnamed (Default) value.');
   const hint=r.type==='MultiString'?'Enter one string per line. Empty lines are not allowed.':r.type==='Binary'?'Enter hexadecimal byte pairs, for example 01 FF 2A.':r.type==='DWord'||r.type==='QWord'?'Enter a non-negative integer in decimal or hexadecimal (for example 0x1).':'';
   const sample=r.type==='MultiString'?'First value\nSecond value':r.type==='Binary'?'01 FF 2A':r.type==='DWord'||r.type==='QWord'?'1':r.type==='ExpandString'?'%ProgramData%\\Example':'Example';
   const value=r.type==='MultiString'?'<textarea id="'+id+'-value" data-field="'+p+'.value" rows="3" placeholder="'+escapeHTML(sample)+'">'+escapeHTML(r.value)+'</textarea>':registryText(id+'-value',p+'.value',sample);
   data=name+helpField('Value data',id+'-value',value,hint);
  }
  return '<section class="registry-entry">'+header+path+'<div class="fields">'+typeField+view+'</div>'+data+'</section>';
 }).join('')+'<button type="button" class="project-action registry-add" data-add="registry">+ Add entry</button>'+listFeedback('registry-input-message');
}
function syncRegistryPath(input,normalize=false){
 const index=Number(input.dataset.field.split('.')[1]),row=state.registry[index];
 try{
  const target=BuilderCore.resolveRegistryTarget(row.path,row.view);
  if(target.converted){
   row.view=target.view;
   const view=$('registry-'+index+'-view');
   view.value=target.view;
   view.disabled=!normalize;
   if(normalize){row.path=target.path;input.value=target.path;}
  }else $('registry-'+index+'-view').disabled=false;
 }catch{
  $('registry-'+index+'-view').disabled=false;
 }
}
// Shared flat editor layout for the remaining Windows settings.
function plainField(label,id,control){
 return '<div class="field component-help-field"><div class="component-list-label"><label for="'+id+'">'+escapeHTML(label)+'</label></div>'+control+'</div>';
}
function simpleSelect(label,id,path,choices,hint=''){
 const control=registrySelect(id,path,choices);
 return hint?helpField(label,id,control,hint):plainField(label,id,control);
}
function simpleText(label,id,path,placeholder='',hint=''){
 const control=registryText(id,path,placeholder);
 return hint?helpField(label,id,control,hint):plainField(label,id,control);
}
function simpleTextarea(label,id,path,placeholder='',hint='',lines=3){
 const control='<textarea id="'+id+'" data-field="'+path+'" rows="'+lines+'" spellcheck="false" autocapitalize="off" placeholder="'+escapeHTML(placeholder)+'">'+escapeHTML(get(path))+'</textarea>';
 return hint?helpField(label,id,control,hint):plainField(label,id,control);
}
function simpleNumber(label,id,path,min,max,hint){
 return helpField(label,id,'<input type="number" id="'+id+'" data-field="'+path+'" min="'+min+'" max="'+max+'" step="1" value="'+escapeHTML(get(path))+'">',hint);
}
function helpCheck(label,path,id,hint){
 return '<div class="component-help-field component-check-help">'+check(label,path)+FoundationHelp.control(label,id,hint)+'</div>';
}
function flatRows(key,heading,addLabel,body,{allowEmpty=false,reorder=false}={}){
 return state[key].map((r,i)=>{
  const p=key+'.'+i,id=key+'-'+i;
  const move=reorder?'<button type="button" class="component-move" data-move="'+p+':-1" aria-label="Move '+heading.toLowerCase()+' '+(i+1)+' up" '+(i===0?'disabled':'')+'>↑</button><button type="button" class="component-move" data-move="'+p+':1" aria-label="Move '+heading.toLowerCase()+' '+(i+1)+' down" '+(i===state[key].length-1?'disabled':'')+'>↓</button>':'';
  return '<section class="registry-entry"><div class="registry-entry-heading"><strong>'+heading+' '+(i+1)+'</strong><div class="component-row-actions">'+move+
   (allowEmpty||state[key].length>1?'<button type="button" class="registry-remove" data-remove="'+p+'" aria-label="Remove '+heading.toLowerCase()+' '+(i+1)+'">Remove</button>':'')+'</div></div>'+body(r,p,id,i)+'</section>';
 }).join('')+'<button type="button" class="project-action registry-add" data-add="'+key+'">+ '+addLabel+'</button>';
}
const sourcePathHelp='Supply the source file separately. It must be accessible in WinPE. Use a relative path such as Files\\settings.json (relative to the generated script) or an absolute path such as E:\\Files\\settings.json.';
const destinationPathHelp='Use an absolute local path or a path starting with %SystemDrive%, %SystemRoot%, %windir%, %ProgramData%, %ProgramFiles% or %ProgramFiles(x86)%. These variables are resolved in installed Windows during SetupComplete, not WinPE. UNC paths, wildcards, protected system/deployment locations and reparse points are not supported.';
function variablesForm(){
 return flatRows('variables','Variable','Add variable',(r,p,id)=>
  '<div class="fields component-name-action">'+simpleText('Variable name',id+'-name',p+'.name','ToolsRoot','Machine-wide environment variable name. Use the separate Extend PATH component for PATH additions.')+
  simpleSelect('Action',id+'-action',p+'.action',[['Set','Set'],['Remove','Remove']])+'</div>'+
  (r.action==='Remove'?'':simpleText('Value',id+'-value',p+'.value','%ProgramData%\\Tools')+
  helpCheck('Expand variable references',p+'.expand',id+'-expand','Allow Windows to expand references such as %ProgramData% or %SystemRoot% when constructing a process environment. The reference itself is stored as REG_EXPAND_SZ; disabled stores literal text.')));
}
function pathForm(){
 return simpleTextarea('Directories to append','appendPath','appendPath','C:\\Tools\n%ProgramData%\\Tools\\bin','Enter one absolute drive/UNC directory or percent-variable reference per line. Existing machine PATH entries and registry type are preserved; duplicate directories are skipped. Existing processes are not refreshed.',4);
}
function filesystemForm(){
 const choices=[...(type!=='folders'?[['Copy','Copy file'],['Content','Create file'],['RemoveFile','Remove file']]:[]),...(type!=='files'?[['CreateFolder','Create folder'],['RemoveFolder','Remove folder']]:[])];
 return flatRows('fileOperations','Operation','Add operation',(r,p,id)=>{
  const folder=r.action.endsWith('Folder'),remove=r.action.startsWith('Remove');
  let body=simpleSelect('Action',id+'-action',p+'.action',choices);
  if(r.action==='Copy')body+=simpleText('Source file',id+'-source',p+'.source','Files\\settings.json',sourcePathHelp);
  body+=simpleText(folder?'Folder path':remove?'File path':'Destination file path',id+'-path',p+'.path',folder?'%ProgramData%\\Example':'%SystemDrive%\\Tools\\settings.json',destinationPathHelp);
  if(r.action==='Content')body+=simpleTextarea('File content',id+'-content',p+'.content','Enter file content...','Leave empty to create an empty UTF-8 (no BOM) file. Do not include passwords or secrets. Content is limited to 16 MiB per operation.',5)+
   simpleSelect('Encoding',id+'-encoding',p+'.encoding',[['UTF8','UTF-8 (no BOM)'],['UTF8BOM','UTF-8 with BOM'],['Unicode','UTF-16 LE (with BOM)'],['ASCII','ASCII']]);
  if(r.action==='RemoveFolder')body+=helpCheck('Remove folder contents recursively',p+'.recurse',id+'-recurse','Also removes files and subfolders. Without this option, nonempty folders cannot be removed.');
  const forceLabel=remove?'Force removal of read-only items':folder?'Force':'Overwrite existing file';
  return body+helpCheck(forceLabel,p+'.force',id+'-force','Uses the Force parameter to permit replacement of differing file content or handling of read-only items where supported. Does not bypass permissions. Existing matching content is unchanged.');
 },{reorder:true});
}
function servicesForm(){
 return flatRows('services','Service','Add service configuration',(r,p,id)=>
  simpleText('Service name',id+'-name',p+'.name','Spooler','Enter the exact Windows service name, not its display name. The service must exist when SetupComplete executes this operation.')+
  '<div class="fields">'+simpleSelect('Startup type',id+'-startup',p+'.startup',[['','Keep existing'],['Automatic','Automatic'],['AutomaticDelayedStart','Automatic (delayed start)'],['Manual','Manual'],['Disabled','Disabled']],'Changes the startup mode. Disabled does not stop a running service by itself.')+
  simpleSelect('Service state',id+'-state',p+'.state',[['','Keep existing'],...(r.startup!=='Disabled'||r.state==='Running'?[['Running','Running']]:[]),['Stopped','Stopped']],'Requests Running or Stopped independently of startup mode. A disabled service cannot be started.')+'</div>'+
  '<div class="component-short-number">'+simpleNumber('Timeout (seconds)',id+'-timeout',p+'.timeout',1,300,'Maximum wait per service control command and requested state transition. Range: 1–300 seconds. Default: 30 seconds.')+'</div>');
}
function desktopForm(){
 const help='Use an exact Windows application ID, not an OSDStage package ID or display name, or an existing absolute .lnk shortcut path. The referenced application must be installed before sign-in. Pins do not install applications.';
 return (type==='startmenu'?['start']:type==='taskbar'?['taskbar']:['start','taskbar']).map(area=>{
  const start=area==='start',mode=desktopModes[area],key=start?'startPins':'taskbarPins';
  const label=type==='desktop'?(start?'Start menu':'Taskbar'):start?'Configuration source':'Pin list';
  const info=start?'Apply pins once per user or reapply them at every sign-in. Requires Windows 11 Pro, Enterprise, Education or IoT Enterprise, build 26100.4770 or later.':'Set the initial taskbar pins. Users can change them later. Requires Windows 11 business editions, build 26100.4770 or later.';
  const modes=[...(type==='desktop'?[['none','Not configured']]:[]),['pins','Configure pins'],...(start?[['json','Use JSON file'],['inline','Enter JSON']]:[]),['empty','Empty pin list']];
  let body=helpField(label,area+'-mode','<select id="'+area+'-mode" data-desktop-area="'+area+'">'+modes.map(([v,t])=>'<option value="'+v+'"'+(mode===v?' selected':'')+'>'+t+'</option>').join('')+'</select>',info);
  if(start&&mode!=='none'){
   const usesJson=['json','inline'].includes(mode);
   body+=simpleSelect('Application mode','startApplyMode','startApplyMode',[
    ['auto',usesJson?'Use JSON setting (once if omitted)':'Apply once (default)'],
    ...(usesJson?[['once','Apply once']]:[]),
    ['recurring','Reapply at every sign-in']
   ],'Apply pins once or at every sign-in. If the JSON sets applyOnce, it must match the selected mode. Omit Start pins when Intune or Group Policy manages the layout.');
  }
  if(mode==='pins')body+=flatRows(key,'Pin','Add pin',(r,p,id)=>
   '<div class="fields component-pin-fields">'+simpleSelect('Pin type',id+'-kind',p+'.kind',[['desktopAppId','Desktop app ID'],['packagedAppId','Packaged app ID'],['desktopAppLink','Shortcut path (.lnk)']])+
   simpleText(r.kind==='desktopAppLink'?'Shortcut path':'Application ID',id+'-value',p+'.value',r.kind==='desktopAppLink'?'%ProgramData%\\...\\App.lnk':r.kind==='packagedAppId'?'PackageFamilyName!App':'MSEdge',help)+'</div>',{reorder:true});
  if(start&&mode==='json')body+=simpleText('JSON file path','startJson','startJson','Files\\Start.json',sourcePathHelp+' The JSON must contain pinnedList. If applyOnce is omitted, the selected mode applies.');
  if(start&&mode==='json'&&BuilderCore.isLegacyGallery(project.base))body+='<p class="component-caption" id="start-json-compatibility">For the selected module version, omit <code>applyOnce</code> or set it to <code>true</code>. To use <code>applyOnce: false</code>, choose Current in Foundation.</p>';
  if(start&&mode==='inline')body+=simpleTextarea('Start layout JSON','startInlineJson','startInlineJson','{\n  "pinnedList": [\n    { "desktopAppId": "MSEdge" }\n  ],\n  "applyOnce": true\n}','Paste the Windows Start layout JSON. The Builder validates supported pin types, duplicates and the Boolean applyOnce property, then converts the list and mode to native module parameters.',9);
  return '<section class="component-desktop-section">'+body+'</section>';
 }).join('');
}
function associationsForm(){
 const choices=[['rules','Individual associations'],['xml','Use XML file'],['inline','Enter XML']];
 let body=helpField('Configuration source','association-mode','<select id="association-mode">'+choices.map(([v,t])=>'<option value="'+v+'"'+(associationMode===v?' selected':'')+'>'+t+'</option>').join('')+'</select>','Initial default applications for new users. Other associations are retained. Users can change their defaults later.');
 if(associationMode==='xml')return body+simpleText('XML file path','associationXml','associationXml','Files\\DefaultAssociations.xml',sourcePathHelp+' Supply a valid DISM DefaultAssociations export.');
 if(associationMode==='inline')return body+simpleTextarea('Default associations XML','associationInlineXml','associationInlineXml','<DefaultAssociations>\n  <Association Identifier=".pdf"\n    ProgId="Acrobat.Document.DC"\n    ApplicationName="Adobe Acrobat" />\n</DefaultAssociations>','Paste a valid DISM DefaultAssociations XML. Policy attributes, DTDs, duplicate identifiers and unsupported elements are rejected. The Builder converts the XML to module commands; no separate file is required.',9);
 return body+flatRows('associations','Association','Add association',(r,p,id)=>
  simpleTextarea('Extensions or protocols',id+'-identifiers',p+'.identifiers','.htm, .html, http, https','Enter file extensions including the leading dot, or protocol names without a colon. Separate identifiers by commas or new lines.',2)+
  simpleText('ProgId',id+'-progid',p+'.progId','ChromeHTML','Enter the exact registered Windows handler ID. Verify it against the installed application version. Apps must be installed before this configuration runs.')+
  simpleText('Application name',id+'-appname',p+'.appName','Google Chrome'));
}
function updatesForm(){
 const mode=state.driverClassMode;
 let body=helpField('Action','updates-action','<select id="updates-action"><option value="install"'+(!state.scanOnly?' selected':'')+'>Install updates</option><option value="scan"'+(state.scanOnly?' selected':'')+'>Scan only</option></select>','Install eligible quality, security and definition updates, or scan without downloading/installing updates. Feature upgrades and previews are excluded by the selection policy. Windows Update runs last during SetupComplete and requires network access. No restart is requested.');
 body+='<p class="component-caption">This step runs at the end of SetupComplete. To allow critical updates later during OOBE, also set <strong>OOBE updates</strong> to <strong>Yes</strong>.</p>';
 body+=helpCheck('Include drivers and firmware','drivers','updates-drivers','Include eligible driver and firmware offers from the configured Windows Update source. Driver opt-in can include optional drivers; class filtering cannot guarantee that other drivers contain no embedded firmware logic.');
 if(state.drivers){
  body+=simpleSelect('Driver selection','driverClassMode','driverClassMode',[['all','All driver classes'],['include','Include selected classes'],['exclude','Exclude selected classes']],'Include limits drivers to the selected classes. Exclude allows all other eligible classes, including future ones. Select at least one class for either filter.');
  if(['include','exclude'].includes(mode)){
   body+='<div class="component-driver-classes">'+knownClasses.map(c=>'<label class="inlinecheck"><input type="checkbox" data-driver-class="'+c+'"'+(selectedClasses.includes(c)?' checked':'')+'>'+c+'</label>').join('')+'</div>'+
    helpField('Additional driver classes (optional)','driver-custom','<textarea id="driver-custom" rows="2" spellcheck="false" placeholder="Enter additional class names">'+escapeHTML(customClasses)+'</textarea>','Enter additional exact WUA driver class names, one per line. Windows Update metadata may differ from Device Manager setup classes; the listed classes are not exhaustive.');
  }
 }
 return body+'<div class="component-short-number">'+simpleNumber('Timeout (minutes)','updateTimeout','updateTimeout',5,180,'Timeout per scan, download batch or individual update installation. Range: 5–180 minutes. Servicing may need longer to cancel safely. Default: 30 minutes.')+'</div>';
}
function form(){
 if(definition.imageCommand){
  const packages=(appPicker?.catalogRows||[]).filter(r=>r.type===definition.repositoryType&&r.status==='ready'&&r.verified===true&&!r.blocked);
  return '<label class="field">Package ID<select data-field="repositoryIds" aria-label="Package ID"><option value="">Choose a package</option>'+
   packages.map(r=>'<option value="'+escapeHTML(r.id)+'"'+(state.repositoryIds===r.id?' selected':'')+'>'+escapeHTML(r.id)+'</option>').join('')+
   '</select><small>Use a '+definition.repositoryType+' package with one PNG or JPEG image.</small></label>'+
   '<div class="field"><label class="inlinecheck"><input type="checkbox" autocomplete="off" data-field="allowRegistryFallback" aria-describedby="fallback-help"'+(state.allowRegistryFallback===true?' checked':'')+'>Allow registry fallback</label>'+
   '<small id="fallback-help">Only if the Personalization CSP does not apply and your license permits it.</small></div>';
 }
 if(definition.preset)return registrySettingForm(definition.preset);
 switch(type){
 case 'wifi':return wifiForm();
 case 'registry':return registryForm();
 case 'variables':return variablesForm();
 case 'path':return pathForm();
 case 'filesystem':case 'files':case 'folders':return filesystemForm();
 case 'services':return servicesForm();
 case 'desktop':case 'startmenu':case 'taskbar':return desktopForm();
 case 'associations':return associationsForm();
 case 'features':return featuresForm();
 case 'capabilities':return capabilitiesForm();
 case 'inbox':return inboxForm();
 case 'updates':return updatesForm();
 case 'certificates':case 'fonts':case 'drivers':case 'scripts':return repositoryForm();
 default:return '';
}}
function render(){
 if(!definition){$('component-title').textContent='Builder not found';$('component-form').textContent='Choose a component from All builders.';$('component-copy').disabled=true;$('component-download').disabled=true;return;}
 $('component-title').textContent=definition.title;$('component-description').textContent=definition.description;document.title=(document.title.startsWith('Preview | ')?'Preview | ':'')+definition.title+' Builder · OSDStage';
 $('component-icon').src=BuilderComponents.iconUrl(type);$('component-icon').hidden=false;
 const documentation=$('component-documentation');
 if(documentation){documentation.href=BuilderComponents.documentationUrl(type);documentation.hidden=false;}
 FoundationHelp.close();
 $('component-form').innerHTML=form()+(['variables','path','filesystem','files','folders','services','desktop','startmenu','taskbar','associations','updates'].includes(type)?listFeedback('settings-input-message'):'');
 if(['desktop','startmenu','updates'].includes(type)&&BuilderCore.isLegacyGallery(project.base)){
  $('component-form').insertAdjacentHTML('beforeend','<p id="component-module-note" class="component-caption" hidden>The selected module version does not support this option. Choose Current in Foundation or select a compatible version.</p>');
 }
 if(type==='wifi'){
  if($('wifiPassword'))$('wifiPassword').value=state.wifiPassword||'';
  $('component-form').querySelectorAll('input[name="wifiPasswordMode"]').forEach(input=>input.onchange=()=>{
   if(!input.checked)return;
   state.wifiPasswordMode=input.value;
   if(!BuilderCore.hasInlineWifiPassword(state))state.wifiPassword='';
   render();
   $('component-form').querySelector('input[name="wifiPasswordMode"]:checked')?.focus({preventScroll:true});
  });
  FoundationHelp.mount($('component-form'));
 }
 if(definition.preset||['registry','variables','path','filesystem','files','folders','services','desktop','startmenu','taskbar','associations','updates'].includes(type))FoundationHelp.mount($('component-form'));
 if(definition.preset){
  for(const input of $('component-form').querySelectorAll('input[name="preset-value"]'))input.onchange=()=>{
   if(!input.checked)return;
   state.registry=[{...definition.preset.row,value:input.value}];
   updateOutput();
  };
 }
 $('component-form').querySelectorAll('[data-field]').forEach(el=>{const change=el.tagName==='SELECT'||el.type==='checkbox';el[change?'onchange':'oninput']=()=>{
  const p=el.dataset.field;set(p,el.type==='checkbox'?el.checked:(p.endsWith('.timeout')||p==='updateTimeout')?Number(el.value):el.value);
  if(definition.imageCommand&&p==='repositoryIds'){
   state.allowRegistryFallback=false;
   $('component-form').querySelector('[data-field="allowRegistryFallback"]').checked=false;
  }
  if(type==='registry'&&p.endsWith('.path'))syncRegistryPath(el);
  if(['filesystem','files','folders'].includes(type)&&p.endsWith('.action')){
   const row=state.fileOperations[Number(p.split('.')[1])];row.force=false;row.recurse=false;
  }
  if(type==='services'&&p.endsWith('.startup')){
   const row=state.services[Number(p.split('.')[1])];if(row.startup==='Disabled'&&row.state==='Running')row.state='';
  }
  if(p==='drivers'&&!state.drivers){state.driverClassMode='all';clearDriverClasses();}
  if(p==='driverClassMode')clearDriverClasses();
  if(type==='wifi'&&!BuilderCore.hasInlineWifiPassword(state))state.wifiPassword='';
  if(change&&p!=='inboxDiagnose'&&p!=='allowRegistryFallback')render();else updateOutput();
 }});
 if(type==='registry')$('component-form').querySelectorAll('[data-field$=".path"]').forEach(input=>{
  syncRegistryPath(input,true);
  input.onblur=()=>{syncRegistryPath(input,true);updateOutput();};
 });
 $('component-form').querySelectorAll('[data-add]').forEach(el=>el.onclick=()=>{const key=el.dataset.add;state[key].push(newRows[key]());render()});
 $('component-form').querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{const [key,i]=el.dataset.remove.split('.');state[key].splice(+i,1);render()});
 if($('association-mode'))$('association-mode').onchange=e=>{
  associationMode=e.target.value;state.associationXml='';state.associationInlineXml='';state.associations=associationMode==='rules'?[newRows.associations()]:[];render();
 };
 $('component-form').querySelectorAll('[data-move]').forEach(el=>el.onclick=()=>{
  const [p,d]=el.dataset.move.split(':'),[key,i]=p.split('.'),from=Number(i),to=from+Number(d),arr=state[key];
  if(to<0||to>=arr.length)return;[arr[from],arr[to]]=[arr[to],arr[from]];render();
 });
 $('component-form').querySelectorAll('[data-desktop-area]').forEach(el=>el.onchange=()=>{
  const area=el.dataset.desktopArea,mode=el.value;
  desktopModes[area]=mode;
  if(area==='start'){
   state.startEnabled=mode!=='none';state.startMode=['json','inline'].includes(mode)?mode:'pins';state.startApplyMode='auto';
   if(mode==='pins'){if(!state.startPins.length)state.startPins.push(newRows.startPins());}
   else state.startPins=[];
   if(mode!=='json')state.startJson='';
   if(mode!=='inline')state.startInlineJson='';
  }else{
   state.taskbarEnabled=mode!=='none';
   if(mode==='pins'){if(!state.taskbarPins.length)state.taskbarPins.push(newRows.taskbarPins());}
   else {state.taskbarPins=[];state.taskbarPinMode='Initial';}
  }
  render();
 });
 if($('updates-action'))$('updates-action').onchange=e=>{state.scanOnly=e.target.value==='scan';updateOutput();};
 $('component-form').querySelectorAll('[data-driver-class]').forEach(el=>el.onchange=()=>{
  const c=el.dataset.driverClass;selectedClasses=el.checked?[...selectedClasses,c]:selectedClasses.filter(x=>x!==c);
  syncDriverClasses();updateOutput();
 });
 if($('driver-custom'))$('driver-custom').oninput=e=>{customClasses=e.target.value;syncDriverClasses();updateOutput();};
 if(['inbox','features','capabilities'].includes(type))mountNameLists();else updateOutput();
}

function updateOutput(){
 const errors=BuilderComponents.validate(type,draftForCommit(),project.parts);
 if(definition.imageCommand&&state.repositoryIds&&!BuilderComponents.imagePackage(type,state.repositoryIds,appPicker?.catalogRows)){
  errors.push({message:'Choose a verified '+definition.repositoryType+' package from your connected catalog.'});
 }
 const moduleNote=$('component-module-note');
 if(moduleNote){
  // Use the same typed descriptors as the exporters, including modes inferred from inline JSON.
  moduleNote.hidden=!!errors.length||!BuilderCore.requiredModuleParameters(BuilderComponents.commands(type,draftForCommit())).length;
 }
 if(type==='inbox'){
  const message=$('inbox-input-message'),visibleErrors=errors.filter(e=>e.message!=='Enter at least one inbox app package name to remove.');
  message.textContent=visibleErrors.map(e=>e.message).join(' ');
  $('inbox-input').setAttribute('aria-invalid',String(!!visibleErrors.length));
  $('component-errors').textContent='';
 }else if(definition.preset){
  const visibleErrors=state.registry.length?errors:errors.filter(e=>e.message.includes('already configured'));
  $('preset-message').textContent=visibleErrors.map(e=>e.message).join(' ');
 }else if(type==='registry'){
  const visibleErrors=errors.filter(e=>{
   const match=/^Registry entry (\d+): (.*)$/.exec(e.message);
   if(!match)return e.message!=='Add at least one configuration item.';
   const row=state.registry[Number(match[1])-1];
   return !(match[2].startsWith('Enter a full HKLM')&&!row.path)&&!(match[2].startsWith('Enter a non-negative')&&!row.value);
  });
  $('registry-input-message').textContent=visibleErrors.map(e=>e.message).join(' ');
  for(let i=0;i<state.registry.length;i++){
   const row=state.registry[i],input=$('registry-'+i+'-path');
   let invalid=false;try{BuilderCore.resolveRegistryTarget(row.path,row.view);}catch{invalid=!!row.path;}
   input.setAttribute('aria-invalid',String(invalid));
  }
  $('component-errors').textContent='';
 }else if(type==='wifi'){
  const visibleErrors=errors.filter(e=>!(e.message.startsWith('Enter a Wi-Fi XML path')&&!state.wifiPath)&&!(e.message.startsWith('Wi-Fi SSID must')&&!state.wifiSSID)&&!(e.message.startsWith('Enter a Wi-Fi password')&&!state.wifiPassword));
  $('wifi-input-message').textContent=visibleErrors.map(e=>e.message).join(' ');
  for(const [path,prefix] of [['wifiPath','Enter a Wi-Fi XML path'],['wifiSSID','Wi-Fi SSID must'],['wifiPassword','Enter a Wi-Fi password']]){
   const input=$('component-form').querySelector('[data-field="'+path+'"]');
   if(input)input.setAttribute('aria-invalid',String(visibleErrors.some(e=>e.message.startsWith(prefix))));
  }
  $('component-errors').textContent='';
 }else if(type==='features'){
  const B=BuilderComponents,enable=B.parseNameList(state.featuresEnable),disable=B.parseNameList(state.featuresDisable);
  const conflict=enable.some(name=>disable.some(other=>other.toLowerCase()===name.toLowerCase()));
  const visibleErrors=errors.filter(e=>e.message!=='Add at least one configuration item.').map(e=>e.message==='The same feature/capability cannot be enabled and disabled.'?'The same feature cannot be enabled and disabled.':e.message==='Use valid feature/capability names (one per line).'?'Use exact Windows feature names, one per line.':e.message);
  $('features-input-message').textContent=[...new Set(visibleErrors)].join(' ');
  $('features-enable').setAttribute('aria-invalid',String(conflict||enable.some(name=>!B.validFeatureName(name))));
  $('features-disable').setAttribute('aria-invalid',String(conflict||disable.some(name=>!B.validFeatureName(name))));
  $('component-errors').textContent='';
 }else if(type==='capabilities'){
  const B=BuilderComponents,add=B.parseNameList(state.capabilitiesAdd),remove=B.parseNameList(state.capabilitiesRemove);
  const conflict=add.some(name=>remove.some(other=>other.toLowerCase()===name.toLowerCase()));
  const invalidAdd=add.filter(name=>!B.validCapabilityName(name)),invalidRemove=remove.filter(name=>!B.validCapabilityName(name));
  const visibleErrors=errors.filter(e=>!['Add at least one configuration item.','Use valid feature/capability names (one per line).','Use exact Windows capability names from Get-WindowsCapability, one per line.'].includes(e.message)).map(e=>e.message==='The same feature/capability cannot be enabled and disabled.'?'The same capability cannot be added and removed.':e.message);
  if(invalidAdd.length)visibleErrors.push('Capabilities to add: invalid capability name(s). Use full names from Get-WindowsCapability, e.g. XPS.Viewer~~~~0.0.1.0.');
  if(invalidRemove.length)visibleErrors.push('Capabilities to remove: invalid capability name(s). Use full names from Get-WindowsCapability, e.g. OpenSSH.Client~~~~0.0.1.0.');
  $('capabilities-input-message').textContent=[...new Set(visibleErrors)].join(' ');
  $('capabilities-add').setAttribute('aria-invalid',String(conflict||invalidAdd.length>0));
  $('capabilities-remove').setAttribute('aria-invalid',String(conflict||invalidRemove.length>0));
  $('component-errors').textContent='';
 }else if(['variables','path','filesystem','files','folders','services','desktop','startmenu','taskbar','associations','updates'].includes(type)){
  const untouched=(type==='variables'&&!state.appendPath&&state.variables.every(r=>!r.name&&!r.value&&r.action==='Set'&&!r.expand))||
   (type==='path'&&!state.appendPath)||
   (['filesystem','files','folders'].includes(type)&&state.fileOperations.every(r=>!r.path&&!r.source&&!r.content))||
   (type==='services'&&state.services.every(r=>!r.name&&!r.startup&&!r.state&&r.timeout===30))||
   (type==='desktop'&&!state.startEnabled&&!state.taskbarEnabled)||
   (type==='startmenu'&&desktopModes.start==='pins'&&state.startPins.every(r=>!r.value))||
   (type==='taskbar'&&desktopModes.taskbar==='pins'&&state.taskbarPins.every(r=>!r.value))||
   (type==='associations'&&!state.associationXml&&!state.associationInlineXml&&state.associations.every(r=>!r.identifiers&&!r.progId&&!r.appName));
  const visibleErrors=untouched?[]:errors.filter(e=>e.message!=='Add at least one configuration item.');
  $('settings-input-message').textContent=[...new Set(visibleErrors.map(e=>e.message))].join(' ');
  $('component-errors').textContent='';
 }else $('component-errors').innerHTML=errors.length?'<div class="validation">'+errors.map(e=>'<p>'+escapeHTML(e.message)+'</p>').join('')+'</div>':'';
 $('commit').textContent=project.parts[type]?'Save changes':'Add to deployment';
 $('commit').disabled=!!errors.length;
 $('commit').onclick=()=>{
  if(BuilderComponents.validate(type,draftForCommit(),project.parts).length)return;
  if(definition.imageCommand&&!BuilderComponents.imagePackage(type,state.repositoryIds,appPicker?.catalogRows))return;
  if(type==='registry')state.registry=state.registry.map(row=>{
   const target=BuilderCore.resolveRegistryTarget(row.path,row.view);
   return {...row,path:target.path,view:target.view,...(row.type==='Key'?{name:'',value:''}:{})};
  });
  if(['inbox','features','capabilities'].includes(type)){
   for(const input of $('component-form').querySelectorAll('.component-list-input'))state[input.dataset.field]=BuilderComponents.parseNameList(state[input.dataset.field]).join('\n');
  }
  const output=draftForCommit();
  commit(type,Object.fromEntries(definition.keys.map(k=>[k,output[k]])));
 };
}
render();

}
