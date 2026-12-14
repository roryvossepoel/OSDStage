function mountComponent(type,draft){
'use strict';
const $=id=>document.getElementById(id),escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const definition=Object.hasOwn(BuilderComponents.definitions,type)?BuilderComponents.definitions[type]:null;
let state={...BuilderCore.defaults(),repositoryIds:'',repositorySkipRefresh:false,...clone(project.parts[type] || {}),...clone(draft||{})},associationMode=state.associationXml?'xml':'rules';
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
const newRows={registry:()=>({path:'',name:'',type:'DWord',value:'',view:'Registry64'}),variables:()=>({name:'',value:'',action:'Set',expand:false}),services:()=>({name:'',startup:'',state:'',timeout:30}),files:()=>({action:'Copy',path:'',source:'',content:'',encoding:'UTF8',force:false}),directories:()=>({action:'Create',path:'',recurse:false,force:false}),associations:()=>({identifiers:'',progId:'',appName:''}),startPins:()=>({kind:'desktopAppId',value:''}),taskbarPins:()=>({kind:'desktopAppId',value:''})};
if(type==='registry'&&!state.registry.length)state.registry.push(newRows.registry());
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
 return nameListField('Capabilities to add','capabilitiesAdd','capabilities-add','capabilities-add','Enter full Windows capability names, one per line. Adding capabilities may require access to Windows servicing content. The displayed names are samples only.','XPS.Viewer~~~~0.0.1.0\nOpenSSH.Server~~~~0.0.1.0',3,'capabilities-input-message')+
  nameListField('Capabilities to remove','capabilitiesRemove','capabilities-remove','capabilities-remove','Enter full Windows capability names, one per line. The displayed name is a sample only.','OpenSSH.Client~~~~0.0.1.0',3,'capabilities-input-message')+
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
function registryForm(){
 const pathHelp='Enter a full path using HKLM (HKEY_LOCAL_MACHINE), HKCR (HKEY_CLASSES_ROOT) or HKU (HKEY_USERS). HKCR targets machine-wide Classes. Changes run as SYSTEM during SetupComplete; HKU requires an explicit, already loaded hive. No user profiles are loaded. Recognized WOW6432Node paths are translated to the logical key and automatically select the 32-bit view.';
 const viewHelp='64-bit targets the native registry view. 32-bit (WOW64) targets the redirected view for keys such as HKLM\\SOFTWARE\\WOW6432Node. Windows default uses the executing host view. Some keys are shared by both views.';
 const types=[['Key','Key only'],['String','REG_SZ (String)'],['ExpandString','REG_EXPAND_SZ'],['MultiString','REG_MULTI_SZ'],['Binary','REG_BINARY'],['DWord','REG_DWORD'],['QWord','REG_QWORD']];
 const views=[['Registry64','64-bit'],['Registry32','32-bit (WOW64)'],['Default','Windows default']];
 return state.registry.map((r,i)=>{
  const p='registry.'+i,id='registry-'+i;
  const header='<div class="registry-entry-heading"><strong>Entry '+(i+1)+'</strong>'+(state.registry.length>1?'<button type="button" class="registry-remove" data-remove="'+p+'" aria-label="Remove entry '+(i+1)+'">Remove</button>':'')+'</div>';
  const path=helpField('Registry key',id+'-path',registryText(id+'-path',p+'.path','HKEY_LOCAL_MACHINE\\SOFTWARE\\Example'),pathHelp);
  const typeField='<label class="field" for="'+id+'-type">Type'+registrySelect(id+'-type',p+'.type',types)+'</label>';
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
function form(){switch(type){
 case 'wifi':return wifiForm();
 case 'registry':return registryForm();
 case 'variables':return rows('variables','Machine variables','variable',(r,p)=>select('Action',p+'.action',['Set','Remove'])+field('Variable name',p+'.name')+(r.action==='Remove'?'':field('Value',p+'.value')+check('Expand environment references (REG_EXPAND_SZ)',p+'.expand')))+field('Append to machine PATH','appendPath','One absolute directory per line. Existing PATH entries are kept.','C:\\Tools',true);
 case 'filesystem':return rows('files','Files','file',(r,p)=>select('Action',p+'.action',[['Copy','Copy a file'],['Content','Write text content'],['Remove','Remove a file']])+(r.action==='Copy'?field('Source file',p+'.source','You supply this file.','Files\\settings.json'):'')+field('Target file path',p+'.path','Path on the deployed Windows installation.','C:\\ProgramData\\Example\\settings.json')+(r.action==='Content'?field('Text content',p+'.content','','',true)+select('Encoding',p+'.encoding',['UTF8','UTF8BOM','Unicode','ASCII']):'')+check('Force',p+'.force'))+rows('directories','Folders','folder',(r,p)=>select('Action',p+'.action',['Create','Remove'])+field('Target folder path',p+'.path','','C:\\Tools')+(r.action==='Remove'?check('Remove contents recursively',p+'.recurse'):'')+check('Force',p+'.force'));
 case 'services':return rows('services','Services','service',(r,p)=>field('Service name',p+'.name','Use the service name, not the display name.','Spooler')+select('Startup type',p+'.startup',[['','Keep existing'],['Automatic','Automatic'],['AutomaticDelayedStart','Automatic (delayed start)'],['Manual','Manual'],['Disabled','Disabled']])+select('Requested state',p+'.state',[['','Keep existing'],['Running','Running'],['Stopped','Stopped']])+field('Timeout (seconds)',p+'.timeout','1–300 seconds.'));
 case 'desktop':return notice('Choose the areas to configure. An enabled area with no pins explicitly clears its pins. Install the referenced apps before users sign in.')+check('Configure Start menu','startEnabled')+(state.startEnabled?select('Start layout source','startMode',[['pins','Individual pins'],['json','My JSON layout']])+(state.startMode==='json'?field('Start JSON path','startJson','You supply a valid Start layout JSON.','Files\\Start.json'):pinRows('startPins','Start pins')):'')+check('Configure taskbar','taskbarEnabled')+(state.taskbarEnabled?pinRows('taskbarPins','Taskbar pins'):'');
 case 'associations':return `<label class="field">Association source<select id="association-mode"><option value="rules" ${associationMode==='rules'?'selected':''}>Individual rules</option><option value="xml" ${associationMode==='xml'?'selected':''}>My XML file</option></select></label>`+(associationMode==='xml'?field('Associations XML path','associationXml','You supply an exported DefaultAssociations XML.','Files\\Associations.xml'):rows('associations','Association rules','rule',(r,p)=>field('Extensions or protocols',p+'.identifiers','Separate by commas or new lines.','.pdf, http, https',true)+field('ProgId',p+'.progId','Use the ProgId registered by the installed app.','AcroExch.Document.DC')+field('Application name',p+'.appName','','Adobe Acrobat')));
 case 'features':return featuresForm();
 case 'capabilities':return capabilitiesForm();
 case 'inbox':return inboxForm();
 case 'updates':return check('Include drivers and firmware offered by Windows Update','drivers')+(state.drivers?field('Driver classes (optional)','driverClasses','Leave empty to allow all classes. Separate classes by commas or new lines.','Firmware, Extension',true):'')+check('Scan only — do not install updates','scanOnly')+field('Timeout (minutes)','updateTimeout','5–180 minutes.')+notice('Updates run in full Windows after staging. Choose the final action in Deployment settings.');
 case 'certificates':case 'fonts':case 'drivers':case 'scripts':return repositoryForm();
 default:return '';
}}
function render(){
 if(!definition){$('component-title').textContent='Builder not found';$('component-form').textContent='Choose a component from All builders.';$('component-copy').disabled=true;$('component-download').disabled=true;return;}
 $('component-title').textContent=definition.title;$('component-description').textContent=definition.description;document.title=definition.title+' Builder · OSDStage';
 $('component-icon').src='../metadata/icons/'+definition.icon+'.svg';$('component-icon').hidden=false;
 const documentation=$('component-documentation');
 if(documentation){documentation.href=BuilderComponents.documentationUrl(type);documentation.hidden=false;}
 FoundationHelp.close();
 $('component-form').innerHTML=form();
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
 if(type==='registry')FoundationHelp.mount($('component-form'));
 $('component-form').querySelectorAll('[data-field]').forEach(el=>{const change=el.tagName==='SELECT'||el.type==='checkbox';el[change?'onchange':'oninput']=()=>{
  const p=el.dataset.field;set(p,el.type==='checkbox'?el.checked:(p.endsWith('.timeout')||p==='updateTimeout')?Number(el.value):el.value);
  if(type==='registry'&&p.endsWith('.path'))syncRegistryPath(el);
  if(p==='drivers'&&!state.drivers)state.driverClasses='';
  if(type==='wifi'&&!BuilderCore.hasInlineWifiPassword(state))state.wifiPassword='';
  if(change&&p!=='inboxDiagnose')render();else updateOutput();
 }});
 if(type==='registry')$('component-form').querySelectorAll('[data-field$=".path"]').forEach(input=>{
  syncRegistryPath(input,true);
  input.onblur=()=>{syncRegistryPath(input,true);updateOutput();};
 });
 $('component-form').querySelectorAll('[data-add]').forEach(el=>el.onclick=()=>{const key=el.dataset.add;state[key].push(newRows[key]());render()});
 $('component-form').querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{const [key,i]=el.dataset.remove.split('.');state[key].splice(+i,1);render()});
 if($('association-mode'))$('association-mode').onchange=e=>{associationMode=e.target.value;state.associationXml='';state.associations=[];render()};
 if(['inbox','features','capabilities'].includes(type))mountNameLists();else updateOutput();
}

function updateOutput(){
 const errors=BuilderComponents.validate(type,state);
 if(type==='inbox'){
  const message=$('inbox-input-message'),visibleErrors=errors.filter(e=>e.message!=='Enter at least one inbox app package name to remove.');
  message.textContent=visibleErrors.map(e=>e.message).join(' ');
  $('inbox-input').setAttribute('aria-invalid',String(!!visibleErrors.length));
  $('component-errors').textContent='';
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
  const visibleErrors=errors.filter(e=>!['Add at least one configuration item.','Use valid feature/capability names (one per line).'].includes(e.message)).map(e=>e.message==='The same feature/capability cannot be enabled and disabled.'?'The same capability cannot be added and removed.':e.message);
  $('capabilities-input-message').textContent=[...new Set(visibleErrors)].join(' ');
  $('capabilities-add').setAttribute('aria-invalid',String(conflict||add.some(name=>!B.validCapabilityName(name))));
  $('capabilities-remove').setAttribute('aria-invalid',String(conflict||remove.some(name=>!B.validCapabilityName(name))));
  $('component-errors').textContent='';
 }else $('component-errors').innerHTML=errors.length?'<div class="validation">'+errors.map(e=>'<p>'+escapeHTML(e.message)+'</p>').join('')+'</div>':'';
 $('commit').textContent=project.parts[type]?'Save changes':'Add to deployment';
 $('commit').disabled=!!errors.length;
 $('commit').onclick=()=>{
  if(BuilderComponents.validate(type,state).length)return;
  if(type==='registry')state.registry=state.registry.map(row=>{
   const target=BuilderCore.resolveRegistryTarget(row.path,row.view);
   return {...row,path:target.path,view:target.view,...(row.type==='Key'?{name:'',value:''}:{})};
  });
  if(['inbox','features','capabilities'].includes(type)){
   for(const input of $('component-form').querySelectorAll('.component-list-input'))state[input.dataset.field]=BuilderComponents.parseNameList(state[input.dataset.field]).join('\n');
  }
  commit(type,Object.fromEntries(definition.keys.map(k=>[k,state[k]])));
 };
}
render();

}
