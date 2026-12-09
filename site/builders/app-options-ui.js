// Edits belong to the dialog until the user applies them.
function editAppOptions(app, saved, validate) {
 const C=BuilderCore, $=byId, esc=h;
 const s=clone(saved);
 const root=$('appsettings');
 let officeLanguageMode=s.officeMode==='matchos'?'matchos':'manual';
 let specificOfficeVersion=s.officeVersion||'';
 let officeVersionMode=specificOfficeVersion?'specific':'latest';
 let languageSearch='';
function get(path){return path.split('.').reduce((o,k)=>o[k],s)}function set(path,value){let p=path.split('.'),k=p.pop(),o=p.reduce((o,k)=>o[k],s);o[k]=value}
function field(label,path,type='text',hint='',placeholder=''){const id='f-'+path.replaceAll('.','-');return `<label class="field" for="${id}">${label}<input id="${id}" data-field="${path}" type="${type}" value="${esc(get(path))}" placeholder="${esc(placeholder)}" ${type==='number'?'min="1" max="120"':''}>${hint?`<small>${hint}</small>`:''}</label>`}
function area(label,path,hint=''){const id='f-'+path.replaceAll('.','-');return `<label class="field" for="${id}">${label}<textarea id="${id}" data-field="${path}" rows="2">${esc(get(path))}</textarea>${hint?`<small>${hint}</small>`:''}</label>`}
function select(label,path,options){return `<label class="field">${label}<select data-field="${path}" aria-label="${label}">${options.map(x=>{const [v,t]=Array.isArray(x)?x:[x,x];return `<option value="${esc(v)}" ${String(get(path))===String(v)?'selected':''}>${esc(t)}</option>`}).join('')}</select></label>`}
function toggle(path,title,text='',disabled=false){return `<label class="option ${disabled?'disabled':''}"><input type="checkbox" data-field="${path}" ${get(path)?'checked':''} ${disabled?'disabled':''}><div><strong>${title}</strong>${text?`<p>${text}</p>`:''}</div></label>`}

 function bind(root) {
   for (const el of root.querySelectorAll('[data-field]')) {
     const change = el.tagName === 'SELECT' || el.type === 'checkbox';
     el[change ? 'onchange' : 'oninput'] = () => {
       const key = el.dataset.field;
       set(key, el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value);
       if(key==='officeMode'){
         officeLanguageMode=s.officeMode;
         languageSearch='';
       }
       if(['officeMode','officeVisio','officeProject'].includes(key))renderOfficeField('[data-field="'+key+'"]');
       validate();
     };
   }
 }
 function officeSelect(label,id,current,options){
   return `<label class="field" for="${id}">${label}<select id="${id}">${optionList(current,options)}</select></label>`;
 }
 function optionList(current,options){
   return options.map(([value,label])=>`<option value="${esc(value)}" ${current===value?'selected':''}>${esc(label)}</option>`).join('');
 }
 function officeGroup(title,body){
   return `<fieldset class="office-group"><legend>${title}</legend>${body}</fieldset>`;
 }
 function officeToggle(key,label,hint=''){
   return `<label class="office-option"><input type="checkbox" data-field="${key}" ${s[key]?'checked':''}><span>${label}${hint?`<small>${hint}</small>`:''}</span></label>`;
 }
 function officeAppChoices(apps){
   const choices=apps.map(([id,label])=>{
     const included=!officeAppIds(id).some(value=>s.officeExclude.includes(value));
     return `<label class="office-option"><input type="checkbox" data-office-app="${id}" ${included?'checked':''}><span>${label}</span></label>`;
   });
   return `<div class="office-choice-grid">${choices.join('')}</div>`;
 }
 function officeAppIds(id){
   return id==='OneDrive'?['OneDrive','Groove']:[id];
 }
 function selectedOfficeLanguages(){
   return s.officeMode==='matchos'?s.officeExtraLanguages:s.officeLanguages;
 }
 function languageChoices(query){
   const selected=selectedOfficeLanguages();
   const matches=C.LANGUAGES.filter(([id,label])=>`${label} ${id}`.toLowerCase().includes(query.trim().toLowerCase()));
   return matches.map(([id,label])=>`<label class="office-option"><input type="checkbox" data-lang="${esc(id)}" ${selected.includes(id)?'checked':''}><span>${esc(label)}<small>${esc(id)}</small></span></label>`).join('')||'<p class="small muted">No matching languages.</p>';
 }
 function primaryLanguageOptions(){
   return s.officeLanguages.map(id=>[id,C.LANGUAGES.find(([code])=>code===id)?.[1]||id]);
 }
 function officeLanguages(){
   const matchOS=s.officeMode==='matchos';
   return `${select('Language source','officeMode',[['manual','Choose Office languages'],['matchos','Match the target Windows language']])}
     ${matchOS?`<p class="small muted">Office uses the supported Windows language on the target device. This requires internet access during SetupComplete.</p>${select('Fallback language','officeFallback',C.LANGUAGES)}`:''}
     <div class="office-language-picker">
       <div class="office-language-heading"><strong>${matchOS?'Additional Office languages':'Office languages'}</strong><span class="small muted" id="office-language-count" aria-live="polite">${selectedOfficeLanguages().length} selected</span></div>
       <input type="search" id="office-language-search" aria-label="Search Office languages" placeholder="Search by language or code" value="${esc(languageSearch)}">
       <div class="office-language-list" id="office-language-list">${languageChoices(languageSearch)}</div>
     </div>
     ${matchOS?'':officeSelect('Primary language','office-primary-language',s.officeLanguages[0],primaryLanguageOptions())}`;
 }
 function officeSettings(){
   const customXml=s.officeMode==='xml';
   const format=officeSelect('Configuration settings format','office-format',customXml?'xml':'designer',[['designer','Configuration designer'],['xml','Use an Office XML file']]);
   const architecture=select('Architecture','officeArchitecture',[['x64','64-bit'],['x86','32-bit']]);
   if(customXml)return `<div class="office-configuration">${format}${officeGroup('Office XML',`${field('Office configuration XML path','officeXmlPath','text','Use a file relative to the generated WinPE script or specify its full path.','Files\\Office.xml')}${architecture}<p class="small muted">Select the architecture used in your XML.</p>`)}</div>`;

   const standardApps=[['Word','Word'],['Excel','Excel'],['PowerPoint','PowerPoint'],['Outlook','Classic Outlook'],['OneNote','OneNote'],['Access','Access'],['Teams','Microsoft Teams']];
   const otherApps=[['OutlookForWindows','New Outlook'],['OneDrive','OneDrive'],['Lync','Skype for Business']];
   if(s.officeExclude.includes('Publisher'))otherApps.push(['Publisher','Publisher (legacy selection)']);
   const channels=[['Current','Current Channel'],['MonthlyEnterprise','Monthly Enterprise Channel'],['CurrentPreview','Current Channel (Preview)'],['BetaChannel','Beta Channel (testing)']];
   if(s.officeChannel==='SemiAnnual')channels.push(['SemiAnnual','Semi-Annual Enterprise Channel (legacy)']);
   if(s.officeChannel==='SemiAnnualPreview')channels.push(['SemiAnnualPreview','Semi-Annual Enterprise Channel (retired preview)']);
   const formats=[['default','Office default'],['officeOpenXml','Office Open XML (.docx, .xlsx, .pptx)'],['openDocument','OpenDocument (.odt, .ods, .odp)']];
   const addonLanguages=C.OFFICE_ADDON_LANGUAGES.some(([id])=>id===s.officeAddonLanguage)?C.OFFICE_ADDON_LANGUAGES:
     [[s.officeAddonLanguage,s.officeAddonLanguage+' (unavailable)'],...C.OFFICE_ADDON_LANGUAGES];
   return `<div class="office-configuration">${format}
     ${officeGroup('Office apps',`${select('Microsoft 365 Apps edition','officeProduct',[['O365ProPlusRetail','Microsoft 365 Apps for enterprise'],['O365BusinessRetail','Microsoft 365 Apps for business']])}
       ${officeAppChoices(standardApps)}
       <details class="office-advanced"><summary>Additional suite components</summary>${officeAppChoices(otherApps)}</details>`)}
     ${officeGroup('Licensed add-ons',`<div class="office-choice-grid">
       ${officeToggle('officeVisio','Visio desktop app')}${officeToggle('officeProject','Project desktop app')}</div>
       ${s.officeVisio||s.officeProject?select('Visio and Project language','officeAddonLanguage',addonLanguages):''}`)}
     ${officeGroup('Installation and updates',`<div class="fields">${architecture}${select('Default file format','officeFileFormat',formats)}
       ${select('Update channel','officeChannel',channels)}
       ${officeSelect('Version to install','office-version-mode',officeVersionMode,[['latest','Latest'],['specific','Specific build']])}</div>
       ${officeVersionMode==='specific'?`${field('Specific Office build','officeVersion','text','Use a build available in the selected channel. Office updates stay on this build when enabled.','16.0.xxxxx.xxxxx')}<p class="small"><a href="https://learn.microsoft.com/en-us/officeupdates/update-history-microsoft365-apps-by-date" target="_blank" rel="noopener">Office release history</a></p>`:''}
       <div class="office-switches">${officeToggle('officeRemoveMsi','Remove other versions (MSI)','Removes existing MSI-based releases of Office, Visio and Project.')}
       ${officeToggle('officeUpdates','Enable Office updates')}</div>`)}
     ${officeGroup('Languages',officeLanguages())}
     ${officeGroup('Activation and licence',`<div class="office-switches">
       ${officeToggle('officeShared','Use shared computer activation')}
       ${officeToggle('officeDevice','Use device-based licensing')}
       ${officeToggle('officeAcceptEula','Automatically accept the Office licence terms','Office cannot prompt for acceptance during unattended installation.')}</div>`)}
   </div>`;
 }
 function renderOfficeField(selector){
   renderAppSettings();
   root.querySelector(selector)?.focus({preventScroll:true});
 }
 function bindOffice(){
   if(app.Id!=='Microsoft365Apps')return;
   $('office-format').onchange=event=>{
     s.officeMode=event.target.value==='xml'?'xml':officeLanguageMode;
     renderOfficeField('#office-format');
     validate();
   };
   if(s.officeMode==='xml')return;

   $('office-version-mode').onchange=event=>{
     if(officeVersionMode==='specific')specificOfficeVersion=s.officeVersion;
     officeVersionMode=event.target.value;
     s.officeVersion=officeVersionMode==='specific'?specificOfficeVersion:'';
     renderOfficeField('#office-version-mode');
     validate();
   };
   for(const input of root.querySelectorAll('[data-office-app]')){
     input.onchange=()=>{
       const ids=officeAppIds(input.dataset.officeApp);
       s.officeExclude=s.officeExclude.filter(value=>!ids.includes(value));
       if(!input.checked)s.officeExclude.push(...ids);
       validate();
     };
   }
   const primary=$('office-primary-language');
   if(primary)primary.onchange=()=>{
     s.officeLanguages=[primary.value,...s.officeLanguages.filter(id=>id!==primary.value)];
     validate();
   };
   const list=$('office-language-list');
   list.onchange=event=>{
     const input=event.target.closest('[data-lang]');
     if(!input)return;
     const key=s.officeMode==='matchos'?'officeExtraLanguages':'officeLanguages';
     const id=input.dataset.lang;
     s[key]=input.checked?[...s[key],id]:s[key].filter(value=>value!==id);
     $('office-language-count').textContent=s[key].length+' selected';
     if(primary)primary.innerHTML=optionList(s.officeLanguages[0],primaryLanguageOptions());
     validate();
   };
   $('office-language-search').oninput=event=>{
     languageSearch=event.target.value;
     list.innerHTML=languageChoices(languageSearch);
   };
 }
function renderAppSettings(){let h='';
 if(app.Id==='Microsoft365Apps')h+=officeSettings();
 if(app.Id==='MozillaFirefoxEnterprise')h+=`<section class="app-preferences"><div class="fields">${select('Firefox channel','firefoxChannel',[['ESR','Extended Support Release'],['Rapid','Rapid release']])}${field('Firefox language','firefoxLanguage')}</div></section>`;
 if (app.Id === 'DotNetRuntime') {
   const channels = C.supportedDotNetChannels(app).reverse();
   const options = channels.includes(s.dotnetChannel) ? channels : [[s.dotnetChannel, s.dotnetChannel+' (unavailable)'], ...channels];
   h+=`<section class="app-preferences"><p class="small muted">Select either runtime or both. Each variant uses its own module cache and package ID.</p><div class="twocol">${toggle('dotnetRuntime','.NET Runtime')}${toggle('dotnetDesktop','.NET Desktop Runtime')}</div>${select('.NET channel','dotnetChannel',options)}</section>`;
 }
 h+=appAdvanced(app, Boolean(h));
 root.innerHTML=h;
 bind(root);
 bindOffice();
}
function appAdvanced(app, hasPreferences){const defs=C.APP_OPTIONS[app.Id]||[];if(!defs.length)return '';return `${hasPreferences ? '<details class="appdetail"><summary>Advanced settings</summary>' : '<section>'}<p class="small muted">Optional installation settings. Blank custom URLs use the module source. Target: x64 Windows.</p><div class="fields">${defs.map(d=>{const path='appOptions.'+app.Id+'.'+d.key;return d.kind==='boolean'?toggle(path,d.label):d.values?select(d.label,path,d.values.map(v=>[v,v||'Module default'])):['json','lines'].includes(d.kind)?area(d.label,path):field(d.label,path,d.kind==='number'?'number':d.kind==='url'?'url':'text')}).join('')}</div>${hasPreferences ? '</details>' : '</section>'}`}


 renderAppSettings();
 return {
   errors() {
     const errors=BuilderScopes.validateApps({...s, source:'builtin', selected:[app.Id], repoSelected:[], repoItems:[]}, APPS);
     if(app.Id==='Microsoft365Apps'&&s.officeMode!=='xml'&&officeVersionMode==='specific'&&!s.officeVersion.trim()){
       errors.push({step:1,message:'Enter the specific Office build to install.'});
     }
     return errors;
   },
   apply(target) {
     const group={Microsoft365Apps:'office', MozillaFirefoxEnterprise:'firefox', DotNetRuntime:'dotnet'}[app.Id];
     if (group) {
       for (const key of Object.keys(s)) if (key.startsWith(group)) target[key]=s[key];
     }
     target.appOptions[app.Id]=s.appOptions[app.Id];
   }
 };
}
