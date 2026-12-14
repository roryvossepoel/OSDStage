function mountComponent(type,draft){
'use strict';
const $=id=>document.getElementById(id),escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const definition=Object.hasOwn(BuilderComponents.definitions,type)?BuilderComponents.definitions[type]:null;
let state={...BuilderCore.defaults(),repositoryIds:'',repositorySkipRefresh:false,...clone(project.parts[type] || {}),...clone(draft||{})},associationMode=state.associationXml?'xml':'rules';
if(type==='inbox'){
 const previous={...(project.parts[type]||{}),...(draft||{})};
 // A new component never selects removal targets implicitly. Existing Tested13
 // deployments open as their original, fixed selection, not today's categories.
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
const newRows={registry:()=>({path:'HKEY_LOCAL_MACHINE\\SOFTWARE\\',name:'',type:'String',value:'',view:'Registry64'}),variables:()=>({name:'',value:'',action:'Set',expand:false}),services:()=>({name:'',startup:'',state:'',timeout:30}),files:()=>({action:'Copy',path:'',source:'',content:'',encoding:'UTF8',force:false}),directories:()=>({action:'Create',path:'',recurse:false,force:false}),associations:()=>({identifiers:'',progId:'',appName:''}),startPins:()=>({kind:'desktopAppId',value:''}),taskbarPins:()=>({kind:'desktopAppId',value:''})};
function rows(key,title,singular,body){return `<div class="rowhead"><h2>${title}</h2><button class="btn" data-add="${key}">+ Add ${singular}</button></div>`+(state[key].length?state[key].map((r,i)=>`<div class="editrow"><div class="rowhead"><strong>${singular} ${i+1}</strong><button class="remove" data-remove="${key}.${i}" aria-label="Remove ${singular} ${i+1}">Remove</button></div>${body(r,`${key}.${i}`,i)}</div>`).join(''):`<p class="empty-hint">No ${title.toLowerCase()} added.</p>`);}
function repositoryForm(){const packageType=definition.repositoryType;return notice(`Enable <strong>Repository</strong> in Deployment settings and enter your catalog URL. These IDs must refer to <strong>${packageType}</strong> packages already published in that catalog. The generated availability check runs before staging.`)+field('Package IDs','repositoryIds','One package ID per line. Use IDs, not display names or local file paths.','',true);}
function pinRows(key,title){return rows(key,title,'pin',(r,p)=>select('Pin type',p+'.kind',[['desktopAppId','Desktop app ID'],['packagedAppId','Packaged app ID'],['desktopAppLink','Shortcut path (.lnk)']])+field(r.kind==='desktopAppLink'?'Shortcut path':'App ID',p+'.value',r.kind==='desktopAppLink'?'The shortcut must exist on the deployed Windows installation.':'Use the application ID, not its display name.'));}

function inboxForm(){
 return '<div class="inbox-presets"><label for="inbox-preset">Add from preset</label>'+
  '<div class="inbox-preset-row"><select id="inbox-preset" disabled><option value="">Loading categories...</option></select><button type="button" class="btn" id="inbox-add-preset" disabled>Add</button></div></div>'+
  '<div class="inbox-heading"><label for="inbox-input" id="inbox-selection-label">Selected packages (<span id="inbox-count">0</span>)</label><div class="inbox-actions"><button type="button" id="inbox-copy" disabled>Copy</button><button type="button" id="inbox-clear" aria-label="Clear all selected packages" disabled>Clear all</button></div></div>'+
  '<div class="inbox-package-editor"><div class="inbox-pills" id="inbox-pills" role="list" aria-labelledby="inbox-selection-label"></div>'+
  '<div class="inbox-input-row"><textarea id="inbox-input" rows="2" aria-label="Package names to add" aria-describedby="inbox-hint inbox-input-message" placeholder="Type or paste package names..." spellcheck="false" autocapitalize="off" autocomplete="off"></textarea><button type="button" class="inbox-add" id="inbox-add-packages" disabled>Add packages</button></div></div>'+
  '<small class="inbox-hint" id="inbox-hint">Use exact package names. Paste a list or press Enter to add.</small>'+
  '<div class="inbox-feedback" id="inbox-input-message" aria-live="polite"></div><div class="inbox-feedback" id="inbox-status" role="status"></div>'+
  '<textarea id="inbox-copy-fallback" aria-label="Package names to copy" rows="4" readonly hidden></textarea>'+
  check('Diagnose only (no apps removed)','inboxDiagnose');
}
function mountInbox(){
 const B=BuilderComponents,host=$('component-form'),preset=$('inbox-preset'),addPreset=$('inbox-add-preset'),
  input=$('inbox-input'),pills=$('inbox-pills'),status=$('inbox-status'),fallback=$('inbox-copy-fallback'),
  add=$('inbox-add-packages'),copy=$('inbox-copy'),clear=$('inbox-clear');
 let categories=[];
 const selected=()=>B.inboxPackages(state);
 const active=()=>host.isConnected&&$('component-form')===host;
 function refresh(){
  const packages=selected();
  $('inbox-count').textContent=String(packages.length);
  pills.innerHTML=packages.map((name,i)=>'<div class="inbox-pill'+(B.validInboxPackage(name)?'':' inbox-pill-invalid')+'" role="listitem"><span class="inbox-pill-label">'+escapeHTML(name)+'</span><button type="button" data-inbox-remove="'+i+'" aria-label="Remove '+escapeHTML(name)+'"><span aria-hidden="true">×</span></button></div>').join('');
  pills.hidden=!packages.length;
  copy.disabled=clear.disabled=!packages.length;
  fallback.hidden=true;
  pills.querySelectorAll('[data-inbox-remove]').forEach(button=>button.onclick=()=>{
   const next=selected();next.splice(Number(button.dataset.inboxRemove),1);
   state.inboxRemove=next.join('\n');status.textContent='';refresh();input.focus();
  });
  updateOutput();
 }
 function addNames(names){
  const before=selected(),next=B.parseInboxPackages([...before,...names].join('\n'));
  state.inboxRemove=next.join('\n');
  const count=next.length-before.length;
  status.textContent=count?count+' '+(count===1?'package added.':'packages added.'):'No new packages to add.';
  refresh();
 }
 function addDraft(){
  const names=B.parseInboxPackages(input.value);
  if(names.some(name=>!B.validInboxPackage(name))){
   // Keep the entire pasted/typed list available for correction; never silently
   // discard an invalid token or partially apply a list.
   status.textContent='';updateOutput();input.focus();return;
  }
  input.value='';
  if(names.length)addNames(names);else updateOutput();
  input.focus();
 }
 add.onclick=addDraft;
 input.oninput=()=>{status.textContent='';fallback.hidden=true;updateOutput();};
 input.onkeydown=event=>{
  if(event.isComposing)return;
  if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();addDraft();}
  if(event.key==='Backspace'&&!input.value&&selected().length){
   event.preventDefault();const next=selected();next.pop();state.inboxRemove=next.join('\n');status.textContent='';refresh();
  }
 };
 input.onpaste=event=>{
  const value=event.clipboardData?.getData('text/plain');
  if(!value)return;
  event.preventDefault();
  input.value=input.value.slice(0,input.selectionStart)+value+input.value.slice(input.selectionEnd);
  addDraft();
 };
 clear.onclick=()=>{state.inboxRemove='';status.textContent='';refresh();input.focus();};
 preset.onchange=()=>{addPreset.disabled=!preset.value;};
 addPreset.onclick=()=>{
  const group=categories.find(item=>item.id===preset.value);
  if(!group)return;
  addNames(group.packages);preset.value='';addPreset.disabled=true;preset.focus();
 };
 copy.onclick=async()=>{
  const value=selected().join('\n');if(!value)return;
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(value);
   if(active()){fallback.hidden=true;status.textContent='Package names copied.';}
  }catch{
   if(!active())return;
   fallback.value=value;fallback.hidden=false;fallback.focus();fallback.select();
   status.textContent='Press Ctrl+C or Command+C to copy the selected package names.';
  }
 };
 refresh();
 // Presets are presentation data only. Custom input remains available if
 // fetching the local preset catalog fails.
 fetch(new URL('../builders/inbox-cleanup-presets.json',document.baseURI),{cache:'no-cache'})
  .then(response=>{if(!response.ok)throw Error('Preset catalog unavailable');return response.json();})
  .then(data=>{
   if(!active())return;
   categories=B.inboxPresetCategories(data);
   preset.replaceChildren(new Option('Select a category',''),...categories.map(group=>new Option(group.label+' ('+group.packages.length+')',group.id)));
   preset.disabled=!categories.length;addPreset.disabled=true;
  }).catch(()=>{
   if(!active())return;
   preset.replaceChildren(new Option('Presets unavailable',''));preset.disabled=true;addPreset.disabled=true;
   status.textContent='Presets unavailable. Enter or paste package names instead.';
  });
}
function form(){switch(type){
 case 'wifi':return select('Profile source','wifiMode',[['xml','My XML file'],['settings','Network settings']])+(state.wifiMode==='xml'?field('Wi-Fi XML path','wifiPath','You supply this file. Place the Files folder beside the saved WinPE script.','Files\\WiFi.xml'):`${field('Network name (SSID)','wifiSSID')}${field('Profile name (optional)','wifiProfileName')}<div class="fields">${select('Security','wifiSecurity',[['WPA2Personal','WPA2-Personal'],['WPA3Personal','WPA3-Personal'],['Open','Open network']])}${select('Connection mode','wifiConnection',[['Auto','Automatic'],['Manual','Manual']])}</div>${check('Hidden network','wifiHidden')}${state.wifiSecurity!=='Open'?notice('The script asks for the password locally in WinPE. No password is entered or saved on this website. Choose XML for unattended staging.'):''}`);
 case 'registry':return rows('registry','Registry entries','entry',(r,p,i)=>`<label class="field">Registry key<div class="fixed-prefix">HKEY_LOCAL_MACHINE</div><input type="text" aria-label="Registry subkey ${i+1}" data-subkey="${i}" value="${escapeHTML(r.path.replace(/^(HKLM:|HKEY_LOCAL_MACHINE)\\/i,''))}" placeholder="SOFTWARE\\Example"><small>Enter only the subkey. User hives are not supported.</small></label>`+select('Entry type',p+'.type',['String','ExpandString','DWord','QWord','MultiString','Binary','Key'])+(r.type==='Key'?'':field('Value name',p+'.name','Leave empty for the default value.')+field(r.type==='MultiString'?'Values · one per line':'Value',p+'.value',r.type==='Binary'?'Hexadecimal byte pairs, for example 01 FF 2A.':'','',r.type==='MultiString'))+select('Registry view',p+'.view',[['Registry64','64-bit'],['Registry32','32-bit'],['Default','Host default']]));
 case 'variables':return rows('variables','Machine variables','variable',(r,p)=>select('Action',p+'.action',['Set','Remove'])+field('Variable name',p+'.name')+(r.action==='Remove'?'':field('Value',p+'.value')+check('Expand environment references (REG_EXPAND_SZ)',p+'.expand')))+field('Append to machine PATH','appendPath','One absolute directory per line. Existing PATH entries are kept.','C:\\Tools',true);
 case 'filesystem':return rows('files','Files','file',(r,p)=>select('Action',p+'.action',[['Copy','Copy a file'],['Content','Write text content'],['Remove','Remove a file']])+(r.action==='Copy'?field('Source file',p+'.source','You supply this file.','Files\\settings.json'):'')+field('Target file path',p+'.path','Path on the deployed Windows installation.','C:\\ProgramData\\Example\\settings.json')+(r.action==='Content'?field('Text content',p+'.content','','',true)+select('Encoding',p+'.encoding',['UTF8','UTF8BOM','Unicode','ASCII']):'')+check('Force',p+'.force'))+rows('directories','Folders','folder',(r,p)=>select('Action',p+'.action',['Create','Remove'])+field('Target folder path',p+'.path','','C:\\Tools')+(r.action==='Remove'?check('Remove contents recursively',p+'.recurse'):'')+check('Force',p+'.force'));
 case 'services':return rows('services','Services','service',(r,p)=>field('Service name',p+'.name','Use the service name, not the display name.','Spooler')+select('Startup type',p+'.startup',[['','Keep existing'],['Automatic','Automatic'],['AutomaticDelayedStart','Automatic (delayed start)'],['Manual','Manual'],['Disabled','Disabled']])+select('Requested state',p+'.state',[['','Keep existing'],['Running','Running'],['Stopped','Stopped']])+field('Timeout (seconds)',p+'.timeout','1–300 seconds.'));
 case 'desktop':return notice('Choose the areas to configure. An enabled area with no pins explicitly clears its pins. Install the referenced apps before users sign in.')+check('Configure Start menu','startEnabled')+(state.startEnabled?select('Start layout source','startMode',[['pins','Individual pins'],['json','My JSON layout']])+(state.startMode==='json'?field('Start JSON path','startJson','You supply a valid Start layout JSON.','Files\\Start.json'):pinRows('startPins','Start pins')):'')+check('Configure taskbar','taskbarEnabled')+(state.taskbarEnabled?pinRows('taskbarPins','Taskbar pins'):'');
 case 'associations':return `<label class="field">Association source<select id="association-mode"><option value="rules" ${associationMode==='rules'?'selected':''}>Individual rules</option><option value="xml" ${associationMode==='xml'?'selected':''}>My XML file</option></select></label>`+(associationMode==='xml'?field('Associations XML path','associationXml','You supply an exported DefaultAssociations XML.','Files\\Associations.xml'):rows('associations','Association rules','rule',(r,p)=>field('Extensions or protocols',p+'.identifiers','Separate by commas or new lines.','.pdf, http, https',true)+field('ProgId',p+'.progId','Use the ProgId registered by the installed app.','AcroExch.Document.DC')+field('Application name',p+'.appName','','Adobe Acrobat')));
 case 'features':return field('Features to enable','featuresEnable','Use exact Windows feature names, one per line.','NetFx3',true)+field('Features to disable','featuresDisable','One feature name per line.','',true)+notice('Features with missing payloads may need a download source. The component configures the requested features; it does not include Windows payload files.');
 case 'capabilities':return field('Capabilities to add','capabilitiesAdd','Use full capability names, one per line.','OpenSSH.Client~~~~0.0.1.0',true)+field('Capabilities to remove','capabilitiesRemove','One full capability name per line.','',true)+notice('Adding capabilities requires access to Windows servicing download sources.');
 case 'inbox':return inboxForm();
 case 'updates':return check('Include drivers and firmware offered by Windows Update','drivers')+(state.drivers?field('Driver classes (optional)','driverClasses','Leave empty to allow all classes. Separate classes by commas or new lines.','Firmware, Extension',true):'')+check('Scan only — do not install updates','scanOnly')+field('Timeout (minutes)','updateTimeout','5–180 minutes.')+notice('Updates run in full Windows after staging. Choose the final action in Deployment settings.');
 case 'certificates':case 'fonts':case 'drivers':case 'scripts':return repositoryForm();
 default:return '';
}}
function render(){
 if(!definition){$('component-title').textContent='Builder not found';$('component-form').textContent='Choose a component from All builders.';$('component-copy').disabled=true;$('component-download').disabled=true;return;}
 $('component-title').textContent=definition.title;$('component-description').textContent=definition.description;document.title=definition.title+' Builder · OSDStage';
 $('component-icon').src='../metadata/icons/'+definition.icon+'.svg';$('component-icon').hidden=false;
 $('component-form').innerHTML=form();
 $('component-form').querySelectorAll('[data-field]').forEach(el=>{const change=el.tagName==='SELECT'||el.type==='checkbox';el[change?'onchange':'oninput']=()=>{
  const p=el.dataset.field;set(p,el.type==='checkbox'?el.checked:(p.endsWith('.timeout')||p==='updateTimeout')?Number(el.value):el.value);
  if(p==='drivers'&&!state.drivers)state.driverClasses='';
  if(change&&p!=='inboxDiagnose')render();else updateOutput();
 }});
 $('component-form').querySelectorAll('[data-subkey]').forEach(el=>el.oninput=()=>{state.registry[+el.dataset.subkey].path='HKEY_LOCAL_MACHINE\\'+el.value;updateOutput()});
 $('component-form').querySelectorAll('[data-add]').forEach(el=>el.onclick=()=>{const key=el.dataset.add;state[key].push(newRows[key]());render()});
 $('component-form').querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{const [key,i]=el.dataset.remove.split('.');state[key].splice(+i,1);render()});
 if($('association-mode'))$('association-mode').onchange=e=>{associationMode=e.target.value;state.associationXml='';state.associations=[];render()};
 if(type==='inbox')mountInbox();else updateOutput();
}

function updateOutput(){
 const errors=BuilderComponents.validate(type,state);
 const pending=type==='inbox'?BuilderComponents.parseInboxPackages($('inbox-input').value):[];
 if(type==='inbox'){
  const invalid=pending.filter(name=>!BuilderComponents.validInboxPackage(name));
  const otherErrors=errors.filter(e=>e.message!=='Enter at least one inbox app package name to remove.');
  const message=$('inbox-input-message');
  message.textContent=invalid.length?'Invalid package names: '+invalid.join(', '):pending.length?'Press Enter or Add packages to include these names.':otherErrors.map(e=>e.message).join(' ');
  message.classList.toggle('inbox-error',!!invalid.length||!!otherErrors.length);
  $('inbox-input').setAttribute('aria-invalid',String(!!invalid.length));
  $('inbox-add-packages').disabled=!pending.length;
  $('component-errors').textContent='';
 }else $('component-errors').innerHTML=errors.length?'<div class="validation">'+errors.map(e=>'<p>'+escapeHTML(e.message)+'</p>').join('')+'</div>':'';
 $('commit').textContent=project.parts[type]?'Save changes':'Add to deployment';
 $('commit').disabled=!!errors.length||!!pending.length;
 $('commit').onclick=()=>{if(!BuilderComponents.validate(type,state).length&&(type!=='inbox'||!BuilderComponents.parseInboxPackages($('inbox-input').value).length))commit(type,Object.fromEntries(definition.keys.map(k=>[k,state[k]])))};
}
render();

}
