// Edits belong to the dialog until the user applies them.
function editAppOptions(app, saved, validate, targetArchitecture) {
 const C=BuilderCore, $=byId, esc=h;
 const s=clone(saved);
 const root=$('appsettings');
 let officeLanguageMode=s.officeMode==='matchos'?'matchos':'manual';
 // Clear an inactive legacy add-on language, not an actual saved configuration.
 if(app.Id==='Microsoft365Apps'&&s.officeMode!=='xml'&&!C.officeLegacyOptions(s).includes('Separate Visio / Project language'))s.officeAddonLanguage='';
 let languageSearch='';
function get(path){return path.split('.').reduce((o,k)=>o[k],s)}function set(path,value){let p=path.split('.'),k=p.pop(),o=p.reduce((o,k)=>o[k],s);o[k]=value}
function field(label,path,type='text',hint='',placeholder=''){const id='f-'+path.replaceAll('.','-');return `<label class="field" for="${id}">${label}<input id="${id}" data-field="${path}" type="${type}" value="${esc(get(path))}" placeholder="${esc(placeholder)}" ${type==='number'?'min="1" max="120"':''}>${hint?`<small>${hint}</small>`:''}</label>`}
function area(label,path,hint=''){const id='f-'+path.replaceAll('.','-');return `<label class="field" for="${id}">${label}<textarea id="${id}" data-field="${path}" rows="2">${esc(get(path))}</textarea>${hint?`<small>${hint}</small>`:''}</label>`}
function select(label,path,options){return `<label class="field">${label}<select data-field="${path}" aria-label="${label}">${options.map(x=>{const [v,t,disabled]=Array.isArray(x)?x:[x,x];return `<option value="${esc(v)}" ${String(get(path))===String(v)?'selected':''} ${disabled?'disabled':''}>${esc(t)}</option>`}).join('')}</select></label>`}
function toggle(path,title,text='',disabled=false){return `<label class="option ${disabled?'disabled':''}"><input type="checkbox" data-field="${path}" ${get(path)?'checked':''} ${disabled?'disabled':''}><div><strong>${title}</strong>${text?`<p>${text}</p>`:''}</div></label>`}

 function bind(root) {
   for (const el of root.querySelectorAll('[data-field]')) {
     const change = el.tagName === 'SELECT' || el.type === 'checkbox';
     el[change ? 'onchange' : 'oninput'] = () => {
       const key = el.dataset.field;
       if(el.hasAttribute('data-architecture-choice')){
         set(key,Array.from(root.querySelectorAll('[data-architecture-choice]:checked'),check=>check.value).join('+'));
         // Keep an old incompatible selection editable so it can be removed, never re-selected.
         if(!el.checked&&!BuilderScopes.architectureCompatible(el.value,targetArchitecture))el.disabled=true;
       }else set(key, el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value);
       if(app.Id==='Microsoft365Apps'&&['officeVisio','officeProject'].includes(key)&&s.officeAddonLanguage)renderOfficeField('[data-field="'+key+'"]');
       updateModuleNote();
       validateConferenceFields();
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
   return [id];
 }
 function selectedOfficeLanguages(){
   return s.officeLanguages;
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
   return `<div class="office-language-picker">
       <div class="office-language-heading"><strong>Office languages</strong><span class="small muted" id="office-language-count" aria-live="polite">${selectedOfficeLanguages().length} selected</span></div>
       <input type="search" id="office-language-search" aria-label="Search Office languages" placeholder="Search by language or code" value="${esc(languageSearch)}">
       <div class="office-language-list" id="office-language-list">${languageChoices(languageSearch)}</div>
     </div>
     ${officeSelect('Primary language','office-primary-language',s.officeLanguages[0],primaryLanguageOptions())}
     <p class="small muted">These languages also apply to any included Visio or Project products.</p>`;
 }
 function officeSettings(){
   const customXml=s.officeMode==='xml';
   const format=officeSelect('Configuration settings format','office-format',customXml?'xml':'designer',[['designer','Configuration designer'],['xml','Use an Office XML file']]);
   const architecture=select('Architecture','officeArchitecture',[['x64','64-bit'],['x86','32-bit']]);
   if(customXml)return `<div class="office-configuration">${format}${officeGroup('Office XML',`${field('Office configuration XML path','officeXmlPath','text','Use a file relative to the generated WinPE script or specify its full path.','Files\\Office.xml')}<p class="small muted">Your XML defines the architecture, products, languages and other Office settings. OSDStage uses it without modification.</p>`)}</div>`;

   const standardApps=[['Word','Word'],['Excel','Excel'],['PowerPoint','PowerPoint'],['Outlook','Classic Outlook'],['OneNote','OneNote'],['Access','Access'],['Teams','Microsoft Teams']];
   const otherApps=[['OutlookForWindows','New Outlook'],['OneDrive','OneDrive'],['Groove','OneDrive for Business (legacy)'],['Lync','Skype for Business'],['Publisher','Publisher (legacy)']];
   const channels=[['Current','Current Channel'],['MonthlyEnterprise','Monthly Enterprise Channel'],['CurrentPreview','Current Channel (Preview)'],['BetaChannel','Beta Channel (testing)']];
   channels.push(['SemiAnnual','Semi-Annual Enterprise Channel (legacy)']);
   channels.push(['SemiAnnualPreview','Semi-Annual Enterprise Channel (retired preview)']);
   const legacy=C.officeLegacyOptions(s);
   const legacyNotice=legacy.length?`<div class="office-legacy-notice"><p>Saved settings require an Office XML file: ${esc(legacy.join(', '))}. Supply your own XML or reset these unsupported settings before using the designer.</p><button type="button" class="project-action" id="office-reset-legacy">Reset unsupported settings</button></div>`:'';
   return `<div class="office-configuration">${format}
     ${legacyNotice}
     <p class="small muted">The designer uses the parameters of Add-OSDStageMicrosoft365Apps. Use an Office XML file for additional settings.</p>
     ${officeGroup('Office apps',`${select('Microsoft 365 Apps edition','officeProduct',[['O365ProPlusRetail','Microsoft 365 Apps for enterprise'],['O365BusinessRetail','Microsoft 365 Apps for business']])}
       ${officeAppChoices(standardApps)}
       <details class="office-advanced"><summary>Additional suite components</summary>${officeAppChoices(otherApps)}</details>`)}
     ${officeGroup('Licensed add-ons',`<div class="office-choice-grid">
       ${officeToggle('officeVisio','Visio desktop app')}${officeToggle('officeProject','Project desktop app')}</div>
       `)}
     ${officeGroup('Installation and updates',`<div class="fields">${architecture}${select('Update channel','officeChannel',channels)}</div>
       <div class="office-switches">${officeToggle('officeUpdates','Enable Office updates')}</div>`)}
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

   const reset=$('office-reset-legacy');
   if(reset)reset.onclick=()=>{
     s.officeMode='manual';officeLanguageMode='manual';
     s.officeVersion='';s.officeRemoveMsi=false;s.officeFileFormat='default';
     s.officeFallback='en-us';s.officeExtraLanguages=[];s.officeAddonLanguage='';
     renderOfficeField('#office-format');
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
     const key='officeLanguages';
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
function firefoxHelpField(label,path,control,hint){
   const id='firefox-help-'+path;
   return `<div class="field component-help-field"><div class="component-list-label"><label for="${id}">${esc(label)}</label>${FoundationHelp.control(label,path,hint)}</div>${control}</div>`;
 }
 function firefoxSettings(){
   const options=[['ESR','Extended Support Release'],['Rapid','Rapid release']];
   const channel=`<select id="firefox-help-firefoxChannel" data-field="firefoxChannel" aria-label="Firefox channel">${options.map(([value,label])=>`<option value="${value}" ${s.firefoxChannel===value?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
   const language=`<input id="firefox-help-firefoxLanguage" data-field="firefoxLanguage" type="text" value="${esc(s.firefoxLanguage)}" aria-label="Firefox language">`;
   return firefoxHelpField('Firefox channel','firefoxChannel',channel,'<strong>ESR:</strong> Longer support cycle with security and stability updates. Recommended when feature changes need more testing.<br><br><strong>Rapid:</strong> Regular release channel with new features and security updates.')+
     firefoxHelpField('Firefox language','firefoxLanguage',language,'Enter a Mozilla installer locale. Examples: <code>en-US</code> (English, US), <code>en-GB</code> (English, UK), <code>nl</code> (Dutch), <code>de</code> (German), <code>fr</code> (French). The locale determines the language of the downloaded installer.');
 }
 function teamsSettings(){
   return `<section class="app-preferences app-stacked-fields teams-fields">${appArchitecture()}${plainCheck('appOptions.MicrosoftTeams.addin','Outlook meeting add-in')}</section>`;
 }
 const archLabels={x64:'64-bit (x64)',x86:'32-bit (x86)',arm64:'ARM64','x86+x64':'x86 + x64'};
 function architectureOption(value){
   const compatible=BuilderScopes.architectureCompatible(value,targetArchitecture);
   return [value,(archLabels[value]||value)+(compatible?'':' — not compatible with '+targetArchitecture),!compatible];
 }
 function appArchitecture(){
   const path='appOptions.'+app.Id+'.architecture';
   if(!C.isPrerequisiteApp(app.Id))return select('Architecture',path,C.APP_OPTIONS[app.Id].find(d=>d.key==='architecture').values.map(architectureOption));
   const selected=String(get(path)||'').split('+');
   return '<fieldset class="app-architecture-choices"><legend>Architecture</legend>'+['x86','x64','arm64'].filter(value=>app.Architectures.includes(value)).map(value=>{
     const [,label,incompatible]=architectureOption(value);
     return `<label class="teams-addin app-plain-check"><input type="checkbox" data-field="${path}" data-architecture-choice value="${value}" ${selected.includes(value)?'checked':''} ${incompatible&&!selected.includes(value)?'disabled':''}><span>${esc(label)}</span></label>`;
   }).join('')+'</fieldset>';
 }
 function plainCheck(path,label,hint=''){return `<div class="component-help-field app-check-row"><label class="teams-addin app-plain-check"><input type="checkbox" data-field="${path}" ${get(path)?'checked':''}><span>${esc(label)}</span></label>${FoundationHelp.control(label,path.replaceAll('.','-'),hint)}</div>`;}
 function appHelpField(key,label,hint,{options=null,editor=false,example='',error=false}={}){
   const path='appOptions.'+app.Id+'.'+key,id='app-'+key,attr=`id="${id}" data-field="${path}" ${error?`aria-describedby="${id}-error"`:''}`;
   const value=esc(get(path));
   const control=options?`<select ${attr}>${options.map(([v,t])=>`<option value="${esc(v)}" ${String(get(path))===v?'selected':''}>${esc(t)}</option>`).join('')}</select>`:editor?`<textarea ${attr} rows="4" spellcheck="false" placeholder="${esc(example)}">${value}</textarea>`:`<input ${attr} type="text" spellcheck="false" placeholder="${esc(example)}" value="${value}">`;
   return `<div class="field component-help-field"><div class="component-list-label"><label for="${id}">${esc(label)}</label>${FoundationHelp.control(label,id,hint)}</div>${control}${error?`<small class="app-field-error" id="${id}-error" aria-live="polite"></small>`:''}</div>`;
 }
 function zoomSettings(){const path='appOptions.ZoomWorkplace.';
   const sso=appHelpField('sso','SSO host (optional)','Enter your Zoom vanity host without a scheme or path, for example <code>example.zoom.us</code>. Leave blank for vendor defaults.',{example:'example.zoom.us',error:true});
   const config=appHelpField('config','ZConfig (JSON object)','Enforced settings users cannot change. Use a JSON object with string, Boolean or integer values. Leave blank for vendor defaults. Do not enter credentials or tokens.',{example:'{"DisableZoomOnboarding": true}',editor:true,error:true});
   const recommend=appHelpField('recommend','ZRecommend (JSON object)','Recommended initial settings users can change. If the same setting is in ZConfig, the enforced value takes precedence. Do not enter credentials or tokens.',{example:'{"AudioAutoAdjust": true}',editor:true,error:true});
   return `<section class="app-preferences app-stacked-fields">${appArchitecture()}${plainCheck(path+'shortcut','No desktop shortcut')}${sso}${config}${recommend}</section>`;
 }
 function webexSettings(){const path='appOptions.CiscoWebex.';
   const outlook=appHelpField('outlook','Outlook integration','Choose vendor defaults or explicitly enable or disable integration. Disabling also disables the related Webex preference.',{options:[['','Vendor default'],['Enabled','Enabled'],['Disabled','Disabled']]});
   const theme=appHelpField('theme','Default theme','Choose the initial Webex appearance or leave the vendor default.',{options:[['','Vendor default'],['Light','Light'],['Dark','Dark']]});
   const email=appHelpField('email','Email hint (optional)','Use a Cisco sign-in placeholder instead of a fixed user address. The selected identity cannot be changed by the user in Webex.',{options:[['','Vendor default'],['$userPrincipalName','User principal name'],['$mail','Email address'],['$SAMAccountName','SAM account name']],error:true});
   const msi=appHelpField('msi','Additional MSI properties','Enter one NAME=VALUE pair per line, for example <code>INSTALLWV2=1</code>. Use the dedicated settings for managed properties.',{example:'INSTALLWV2=1',editor:true,error:true});
   return `<section class="app-preferences app-stacked-fields">${appArchitecture()}${plainCheck(path+'autoStart','Start with Windows')}${outlook}${plainCheck(path+'eula','Accept licence terms','The organization must have approved Cisco’s licence terms before accepting on behalf of users.')}${plainCheck(path+'preventUpdates','Prevent pre-login updates','Suppress updates before sign-in. Updates after sign-in remain managed by Webex or Control Hub.')}${theme}${email}${msi}</section>`;
 }
 function validateConferenceFields(){const zoom=app.Id==='ZoomWorkplace';if(!zoom&&app.Id!=='CiscoWebex')return;for(const key of (zoom?['sso','config','recommend']:['email','msi'])){const control=root.querySelector('#app-'+key),message=root.querySelector('#app-'+key+'-error');if(!control||!message)continue;const error=(zoom?C.zoomOptionError:C.webexOptionError)(key,get('appOptions.'+app.Id+'.'+key));control.setAttribute('aria-invalid',error?'true':'false');message.textContent=error;}}
function updateModuleNote(){
 const note=root.querySelector('[data-app-module-note]');
 if(!note)return;
 const options=s.appOptions[app.Id]||{};
 const arch=String(options.architecture||'').toLowerCase().split('+');
 const dotnet=C.isRuntimeApp(app.Id);
 const needsPreview=(arch.includes('arm64')&&(dotnet||['GoogleChromeEnterprise','VisualCRedist'].includes(app.Id)))||
   (app.Id==='ZoomWorkplace'&&arch.includes('x86'))||
   (dotnet&&String(options.channel).split('+').includes('11.0'));
 note.hidden=!needsPreview;
}
function renderAppSettings(){let h='';
 if(app.Id==='Microsoft365Apps')h+=officeSettings();
 if(app.Id==='MicrosoftTeams')h+=teamsSettings();
 if(app.Id==='CiscoWebex')h+=webexSettings();
 if(app.Id==='ZoomWorkplace')h+=zoomSettings();
 if(['7Zip','VisualStudioCode','VisualCRedist','MicrosoftCompanyPortal','CMTraceOpen'].includes(app.Id))h+=`<section class="app-preferences app-stacked-fields">${appArchitecture()}${app.Id==='CMTraceOpen'?plainCheck('appOptions.CMTraceOpen.updates','Disable application update checks','Prevent built-in application update checks when deployment updates are managed centrally.'):''}</section>`;
 if(['AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise'].includes(app.Id)){
   const architecture=appArchitecture();
   const preferences=app.Id==='MozillaFirefoxEnterprise'?firefoxSettings():'';
   h+=`<section class="app-preferences app-stacked-fields browser-fields">${architecture}${preferences}</section>`;
 }
 if(C.isRuntimeApp(app.Id)){
   const channels=C.supportedDotNetChannels(app).reverse();
   const labels={'10.0':'10.0 (LTS)','11.0':'11.0 (STS)'};
   const choices=[...channels,...(channels.includes('10.0')&&channels.includes('11.0')?['10.0+11.0']:[])];
   const current=get('appOptions.'+app.Id+'.channel');
   const options=choices.map(v=>[v,v==='10.0+11.0'?'10.0 + 11.0':labels[v]||v]);
   if(!choices.includes(current))options.unshift([current,current+' (unavailable)']);
   h+=`<section class="app-preferences app-stacked-fields">${appArchitecture()}${select('.NET version','appOptions.'+app.Id+'.channel',options)}</section>`;
 }
 if(!['MicrosoftTeams','AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','ZoomWorkplace','7Zip','VisualStudioCode','VisualCRedist','MicrosoftCompanyPortal','CMTraceOpen','DotNetStandaloneRuntime','DotNetDesktopRuntime'].includes(app.Id))h+=appAdvanced(app, Boolean(h));
 if(C.isRuntimeApp(app.Id)||['GoogleChromeEnterprise','VisualCRedist','ZoomWorkplace'].includes(app.Id)){
   h+='<p class="component-caption" data-app-module-note role="status" hidden>This option is planned for 1.1.0. To test it, choose Local module in Foundation and use OSDStage 1.0.1-preview6.</p>';
 }
 root.innerHTML=h;
 updateModuleNote();
 bind(root);
 FoundationHelp.mount(root);
 validateConferenceFields();
 bindOffice();
}
function appAdvanced(app, hasPreferences){const defs=C.APP_OPTIONS[app.Id]||[];if(!defs.length)return '';return `${hasPreferences ? '<details class="appdetail"><summary>Advanced settings</summary>' : '<section>'}<div class="app-stacked-fields">${defs.map(d=>{const path='appOptions.'+app.Id+'.'+d.key;return d.kind==='boolean'?plainCheck(path,d.label):d.values?select(d.label,path,d.values.map(v=>d.key==='architecture'?architectureOption(v):[v,v||'Module default'])):['json','lines'].includes(d.kind)?area(d.label,path):field(d.label,path,d.kind==='number'?'number':d.kind==='url'?'url':'text')}).join('')}</div>${hasPreferences ? '</details>' : '</section>'}`}


 renderAppSettings();
 return {
   errors() {
     return BuilderScopes.validateApps({...s, source:'builtin', selected:[app.Id], repoSelected:[], repoItems:[]}, APPS, targetArchitecture);
   },
   apply(target) {
     const group={Microsoft365Apps:'office', MozillaFirefoxEnterprise:'firefox'}[app.Id];
     if (group) {
       for (const key of Object.keys(s)) if (key.startsWith(group)) target[key]=s[key];
     }
     target.appOptions[app.Id]=BuilderScopes.appState(s).appOptions[app.Id];
   }
 };
}
