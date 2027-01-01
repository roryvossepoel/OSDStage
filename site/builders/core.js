/* OSDStage builder: pure validation and PowerShell generation. */
const BuilderCore = (() => {
 const APP_OPTIONS={"Microsoft365Apps": [], "MicrosoftTeams": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86", "arm64"], "stage": "Architecture", "prepare": "Architecture"}, {"key": "addin", "label": "Outlook meeting add-in", "kind": "boolean", "default": true, "stage": "InstallMeetingAddin"}], "AdobeAcrobatUnified": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86"], "stage": "Architecture", "prepare": "Architecture"}], "GoogleChromeEnterprise": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86", "arm64"], "stage": "Architecture", "prepare": "Architecture"}], "MozillaFirefoxEnterprise": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86"], "stage": "Architecture", "prepare": "Architecture"}], "CiscoWebex": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "arm64"], "stage": "Architecture", "prepare": "Architecture"}, {"key": "autoStart", "label": "Start with Windows", "kind": "boolean", "default": false, "stage": "AutoStartWithWindows"}, {"key": "eula", "label": "Accept licence terms", "kind": "boolean", "default": false, "stage": "AcceptEula"}, {"key": "preventUpdates", "label": "Prevent pre-login updates", "kind": "boolean", "default": false, "stage": "PreventPreLoginUpdates"}, {"key": "outlook", "label": "Outlook integration", "kind": "select", "default": "", "values": ["", "Enabled", "Disabled"], "stage": "EnableOutlookIntegration"}, {"key": "theme", "label": "Default theme", "kind": "select", "default": "", "values": ["", "Light", "Dark"], "stage": "DefaultTheme"}, {"key": "email", "label": "Email hint (optional)", "kind": "text", "default": "", "stage": "EmailHint"}, {"key": "msi", "label": "Additional MSI properties (one per line)", "kind": "lines", "default": "", "stage": "AdditionalMsiProperties"}], "ZoomWorkplace": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86", "arm64"], "stage": "Architecture", "prepare": "Architecture"}, {"key": "shortcut", "label": "No desktop shortcut", "kind": "boolean", "default": false, "stage": "NoDesktopShortcut"}, {"key": "sso", "label": "SSO host (optional)", "kind": "text", "default": "", "stage": "SsoHost"}, {"key": "config", "label": "ZConfig (JSON object)", "kind": "json", "default": "", "stage": "ZConfig"}, {"key": "recommend", "label": "ZRecommend (JSON object)", "kind": "json", "default": "", "stage": "ZRecommend"}], "7Zip": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "x86", "arm64"], "stage": "Architecture", "prepare": "Architecture"}], "VisualStudioCode": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "arm64"], "stage": "Architecture", "prepare": "Architecture"}], "VisualCRedist":[{"key":"architecture","label":"Architecture","kind":"select","default":"x64","values":["x86","x64","arm64","x86+x64","x86+arm64","x64+arm64","x86+x64+arm64"],"stage":"Architecture","prepare":"Architecture"}],"DotNetRuntime":[{"key":"architecture","label":"Architecture","kind":"select","default":"x64","values":["x86","x64","arm64","x86+x64"],"stage":"Architecture","prepare":"Architecture"}],"DotNetStandaloneRuntime":[{"key":"architecture","label":"Architecture","kind":"select","default":"x64","values":["x86","x64","arm64","x86+x64","x86+arm64","x64+arm64","x86+x64+arm64"],"stage":"Architecture","prepare":"Architecture"},{"key":"channel","label":".NET version","kind":"text","default":"10.0","stage":"Channel","prepare":"Channel"}],"DotNetDesktopRuntime":[{"key":"architecture","label":"Architecture","kind":"select","default":"x64","values":["x86","x64","arm64","x86+x64","x86+arm64","x64+arm64","x86+x64+arm64"],"stage":"Architecture","prepare":"Architecture"},{"key":"channel","label":".NET version","kind":"text","default":"10.0","stage":"Channel","prepare":"Channel"}], "MicrosoftCompanyPortal": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "arm64"], "stage": "Architecture", "prepare": "Architecture"}], "CMTraceOpen": [{"key": "architecture", "label": "Architecture", "kind": "select", "default": "x64", "values": ["x64", "arm64"], "stage": "Architecture", "prepare": "Architecture"}, {"key": "updates", "label": "Disable application update checks", "kind": "boolean", "default": true, "stage": "DisableUpdateChecks"}]};
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const ps=v=>"'"+String(v).replace(/['\u2018\u2019\u201A\u201B]/g,c=>c+c)+"'";
 const list=v=>String(v).split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
 const arr=v=>'@('+v.map(ps).join(', ')+')';
 const okid=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v)&&!v.includes('..');
 const reserved=['Microsoft365Apps','MicrosoftTeams','Teams','AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','VisualCRedist','DotNetRuntime','VisualStudioCode','7Zip','ZoomWorkplace','WindowsInboxCleanup'].map(x=>x.toLowerCase());
 const enums={mode:['online','offline'],officeMode:['manual','matchos','xml'],officeArchitecture:['x64','x86'],officeFileFormat:['default','officeOpenXml','openDocument'],source:['builtin','both','repository'],repositoryArchitectureMismatchAction:['Fail','Skip'],moduleSource:['gallery','local'],final:['None','Reboot','Shutdown'],cleanup:['OnSuccess','Never'],officeChannel:['Current','MonthlyEnterprise','SemiAnnual','CurrentPreview','SemiAnnualPreview','BetaChannel'],officeProduct:['O365ProPlusRetail','O365BusinessRetail'],firefoxChannel:['Rapid','ESR'],dotnetType:['Runtime','Desktop'],wifiMode:['xml','settings'],wifiSecurity:['WPA2Personal','WPA3Personal','Open'],wifiConnection:['Auto','Manual'],wifiPasswordMode:['prompt','inline']};
 const defaults=()=>({schemaVersion:2,baseOnly:false,enableBuiltIns:true,appOptions:Object.fromEntries(Object.entries(APP_OPTIONS).map(([id,defs])=>[id,Object.fromEntries(defs.map(d=>[d.key,d.default]))])),mode:'online',officeMode:'manual',officeFallback:'en-us',officeXmlPath:'',officeVersion:'',officeRemoveMsi:false,officeAcceptEula:true,officeFileFormat:'default',officeExtraLanguages:[],officeDevice:false,officeUpdates:true,officeArchitecture:'x64',officeAddonLanguage:'',dotnetRuntime:false,dotnetDesktop:true,driverClasses:'',driverClassMode:'',wifiProfileName:'',files:[],directories:[],fileOperations:[],associations:[],associationXml:'',associationInlineXml:'',startEnabled:false,startMode:'pins',startApplyMode:'auto',startJson:'',startInlineJson:'',startPins:[],taskbarEnabled:false,taskbarPinMode:'Initial',taskbarPins:[],inboxEnabled:false,inboxMode:'preset',inboxRemove:'',inboxDiagnose:false,appendPath:'',logDirectory:'',resultDirectory:'',logPath:'',resultPath:'',source:'builtin',repositoryArchitectureMismatchAction:'Fail',selected:[],moduleSource:'gallery',moduleVersion:'current',modulePath:'',cache:'OSDCloud',windowsPath:'',catalog:'',repoSelected:[],repoItems:[],skipRefresh:false,officeChannel:'MonthlyEnterprise',officeProduct:'O365ProPlusRetail',officeLanguages:['nl-nl','en-us'],officeShared:false,officeVisio:false,officeProject:false,officeExclude:[],firefoxChannel:'ESR',firefoxLanguage:'en-US',dotnetType:'Desktop',dotnetChannel:'10.0',updates:false,drivers:false,scanOnly:false,updateTimeout:30,final:'None',cleanup:'OnSuccess',preventSleep:true,wifi:false,wifiMode:'xml',wifiPath:'',wifiSSID:'',wifiSecurity:'WPA2Personal',wifiConnection:'Auto',wifiHidden:false,wifiPasswordMode:'prompt',registry:[],certificates:[],variables:[],services:[],featuresEnable:'',featuresDisable:'',capabilitiesAdd:'',capabilitiesRemove:''});
 function url(v,base){let u;try{u=new URL(v,base)}catch{throw Error('Enter a valid HTTP(S) catalog or manifest URL.')}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Only HTTP(S) URLs without embedded usernames or passwords are supported.');return u.href}
 function parseCatalog(data){if(!data||String(data.SchemaVersion)!=='2'||!Array.isArray(data.Packages))throw Error('Expected an OSDStage schema 2 catalog with a Packages array.');const seen=new Set(),aliases=new Set();let result=data.Packages.map(p=>{if(!p||!okid(p.Id))throw Error('The catalog contains an invalid package ID.');const k=p.Id.toLowerCase();if(seen.has(k))throw Error('Duplicate package ID: '+p.Id);seen.add(k);if(!Array.isArray(p.Architectures)||!p.Architectures.length)throw Error('Missing architecture variants for '+p.Id);let arches=new Set();const variants=p.Architectures.map(v=>{if(!v||!['x64','x86','arm64','any'].includes(v.Architecture)||arches.has(v.Architecture)||typeof v.Manifest!=='string'||!v.Manifest.trim())throw Error('Invalid or duplicate architecture variant for '+p.Id);arches.add(v.Architecture);return {Architecture:v.Architecture,Manifest:v.Manifest}});const variant=variants.find(v=>v.Architecture==='x64')||variants.find(v=>v.Architecture==='any');if(p.Aliases!==undefined&&(!Array.isArray(p.Aliases)||!p.Aliases.every(okid)))throw Error('Invalid aliases for '+p.Id);return {id:p.Id,name:p.Id,aliases:p.Aliases||[],architecture:variant?.Architecture||'',manifest:variant?.Manifest||'',version:'',type:'Package',status:variant?'index':'incompatible',error:variant?'':'No x64 or any variant',blocked:reserved.includes(k),verified:false}});for(const p of result)for(const a of p.aliases){let k=a.toLowerCase();if(seen.has(k)||aliases.has(k))throw Error('Conflicting alias: '+a);aliases.add(k)}return result}
 function manifest(item,m){if(!m||String(m.SchemaVersion)!=='2'||typeof m.Id!=='string'||m.Id.toLowerCase()!==item.id.toLowerCase())throw Error('Manifest ID or schema does not match the catalog.');if(m.Architecture!==item.architecture)throw Error('Manifest architecture does not match the catalog.');if(typeof m.Version!=='string'||!m.Version.trim())throw Error('Manifest version is missing.');const types=['App','Script','Font','Certificate','Driver','Wallpaper','LockScreen'];const type=m.PackageType||'App';if(!types.includes(type))throw Error('Unsupported package type.');if(!m.Payload||(m.Payload.FileName||'Package.zip')!=='Package.zip'||!/^[a-f\d]{64}$/i.test(m.Payload.Sha256||''))throw Error('Manifest must reference Package.zip with a SHA-256.');if(type==='Certificate'&&!['Root','CA'].includes(m.CertificateStore))throw Error('CertificateStore must be Root or CA.');return {...item,name:typeof m.DisplayName==='string'&&m.DisplayName.trim()?m.DisplayName:item.id,version:m.Version,type,status:'ready',verified:true,error:''}}
 const runtimeAppIds=['DotNetStandaloneRuntime','DotNetDesktopRuntime'];
 const isRuntimeApp=id=>runtimeAppIds.includes(id);
 const isPrerequisiteApp=id=>id==='VisualCRedist'||isRuntimeApp(id);
 // The original combined Builder item is import-only. The module catalog ID is unchanged.
 function normalizeRuntimeSelection(s){
  if(!s.selected?.includes('DotNetRuntime'))return s;
  const variants=[];
  if(s.dotnetRuntime??s.dotnetType==='Runtime')variants.push(runtimeAppIds[0]);
  if(s.dotnetDesktop??s.dotnetType!=='Runtime')variants.push(runtimeAppIds[1]);
  if(!variants.length)return s; // Preserve invalid legacy selections for validation.
  const options={...s.appOptions},old=options.DotNetRuntime||{};
  for(const id of variants)if(!s.selected.includes(id))options[id]={architecture:old.architecture??'x64',channel:s.dotnetChannel??'10.0'};
  return {...s,selected:[...new Set(s.selected.flatMap(id=>id==='DotNetRuntime'?variants:[id]))],appOptions:options};
 }
 function selected(s,apps){s=normalizeRuntimeSelection(s);return s.source==='repository'?[]:apps.filter(a=>s.selected.includes(a.Id))}
 function repos(s){return s.source==='builtin'?[]:s.repoItems.filter(p=>s.repoSelected.includes(p.id))}
 function supportedDotNetChannels(app, date = new Date()) {
  const today = date.toISOString().slice(0, 10);
  return app.Channels.filter(channel => app.ChannelSupportEndDates[channel] >= today);
 }
 // Passwords are transient inputs, deliberately excluded from settings defaults/import.
 const hasInlineWifiPassword=s=>s.wifi&&s.wifiMode==='settings'&&s.wifiSecurity!=='Open'&&s.wifiPasswordMode==='inline';
 const wifiPasswordPrompt=s=>s.wifi&&s.wifiMode==='settings'&&s.wifiSecurity!=='Open'&&!hasInlineWifiPassword(s);
 const validWifiPassword=value=>typeof value==='string'&&value.length>=8&&value.length<=63&&!/[^\x20-\x7E]/.test(value);
 function withoutWifiPassword(s){const {wifiPassword,...settings}=s;return settings;}
 // Use the module's logical registry targets. Only translate known physical
 // WOW64 locations; never remove a redirection node at an arbitrary position.
 const registryViews=['Registry64','Registry32','Default'];
 const registryRoots={HKLM:'HKLM',HKEY_LOCAL_MACHINE:'HKLM',HKCR:'HKCR',HKEY_CLASSES_ROOT:'HKCR',HKU:'HKU',HKEY_USERS:'HKU'};
 const redirectedClasses=new Set(['clsid','directshow','interface','media type','mediafoundation']);
 const linkedMachineClasses=new Set(['appid','protocols','typelib']);
 // Windows 7+ shared exceptions beneath HKLM\SOFTWARE:
 // https://learn.microsoft.com/windows/win32/winprog64/shared-registry-keys
 const sharedSoftware=['clients','policies','registeredapplications',
  ...['COM3','Cryptography\\Calais\\Current','Cryptography\\Calais\\Readers','Cryptography\\Services','CTF\\SystemShared','CTF\\TIP','DFS','Driver Signing','EnterpriseCertificates','EventSystem','MSMQ','Non-Driver Signing','Notepad\\DefaultFonts','OLE','RAS','RPC','SOFTWARE\\Microsoft\\Shared Tools\\MSInfo','Shared Tools\\MSInfo','SystemCertificates','TermServLicensing','TransactionServer'].map(p=>'Microsoft\\'+p),
  ...['App Paths','Control Panel\\Cursors\\Schemes','Explorer\\AutoplayHandlers','Explorer\\DriveIcons','Explorer\\KindMap','Group Policy','Policies','PreviewHandlers','Setup','Telephony\\Locations'].map(p=>'Microsoft\\Windows\\CurrentVersion\\'+p),
  ...['Console','FontDpi','FontLink','FontMapper','Fonts','FontSubstitutes','Gre_Initialize','Image File Execution Options','Language Pack','NetworkCards','Perflib','Ports','Print','ProfileList','Time Zones'].map(p=>'Microsoft\\Windows NT\\CurrentVersion\\'+p)
 ].map(p=>p.toLowerCase());
 function resolveRegistryTarget(path,view='Registry64'){
  if(!registryViews.includes(view))throw Error('Choose a supported registry view.');
  if(typeof path!=='string'||/[\x00-\x1f]/.test(path))throw Error('Enter a valid absolute registry path.');
  const text=path.replace(/^(?:Microsoft\.PowerShell\.Core\\)?Registry::/i,'');
  const match=/^(HKLM|HKEY_LOCAL_MACHINE|HKCR|HKEY_CLASSES_ROOT|HKU|HKEY_USERS):?\\(.+)$/i.exec(text);
  if(!match)throw Error('Enter a full HKLM, HKCR or HKU path. HKCU and HKCC are not supported.');
  const root=registryRoots[match[1].toUpperCase()],subKey=match[2].replace(/\\+$/,'');
  let parts=subKey.split('\\');
  if(!subKey||subKey.length>32767||/[\x00-\x1f/:*?]/.test(subKey)||parts.some(p=>!p||p==='.'||p==='..'||p.length>255||p!==p.trim())||own(registryRoots,parts[0].toUpperCase()))throw Error('Invalid registry key path.');
  if(root==='HKU'&&(parts.length<2||!/^(?:\.DEFAULT|S-1-\d+(?:-\d+)+(?:_Classes)?)$/i.test(parts[0])))throw Error('HKU requires an explicit loaded hive (.DEFAULT or a SID) and a child key.');
  const lower=parts.map(p=>p.toLowerCase()),nodes=lower.reduce((all,p,i)=>p==='wow6432node'?[...all,i]:all,[]);
  const unsupportedWow=()=>{throw Error('Unsupported WOW6432Node location. Enter the logical registry key and select 32-bit (WOW64).');};
  if(lower.includes('wowaa32node'))throw Error('Use a logical registry key, not an architecture-specific redirection node.');
  let converted=false;
  if(nodes.length){
   if(nodes.length!==1)unsupportedWow();
   const n=nodes[0],classChild=lower[n+1],machineClass=redirectedClasses.has(classChild)||linkedMachineClasses.has(classChild);
   if(root==='HKLM'&&lower[0]==='software'&&n===1){
    const tail=lower.slice(2).join('\\');
    if(lower[2]==='classes'){
     if(!redirectedClasses.has(lower[3])&&!linkedMachineClasses.has(lower[3]))unsupportedWow();
    }else if(sharedSoftware.some(p=>tail===p||tail.startsWith(p+'\\')))unsupportedWow();
   }else if(root==='HKLM'&&lower[0]==='software'&&lower[1]==='classes'&&n===2&&machineClass){
    // Native machine Classes redirection location.
   }else if(root==='HKCR'&&n===0&&machineClass){
    // OSDStage explicitly maps HKCR to machine-wide Classes.
   }else if(root==='HKU'&&redirectedClasses.has(classChild)&&((n===1&&/_classes$/i.test(parts[0]))||(n===3&&lower[1]==='software'&&lower[2]==='classes'))){
    // Explicit, already-loaded user Classes hive.
   }else unsupportedWow();
   parts=parts.filter((p,i)=>i!==n);
   view='Registry32';converted=true;
  }
  const logical=parts.join('\\');
  const identity=root==='HKCR'?'HKLM\\SOFTWARE\\Classes\\'+logical:root+'\\'+logical;
  if(identity.length>32772)throw Error('Registry key path is too long.');
  return {path:converted?root+':\\'+logical:text,view,identity,converted};
 }
 // Presets are ordinary registry rows. Derive their labels again after any
 // edit or import, and never take PowerShell comments from project input.
 const registryPresets=Object.freeze([
  {
   id:'fast-startup',title:'Fast Startup',
   description:'Save the kernel session at shutdown to start Windows faster.',
   question:'Enable Fast Startup?',choices:['Use a full shutdown','Use Fast Startup when available'],
   comments:['Disable Fast Startup - Use a full shutdown.','Enable Fast Startup - Save the kernel session at shutdown.'],
   row:{path:'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power',name:'HiberbootEnabled',value:'0'}
  },
  {
   id:'windows-sso',title:'Windows SSO consent',
   description:'Manage automatic single sign-on consent for Microsoft Entra accounts.',
   question:'Accept Windows SSO prompts automatically?',choices:['Turn off automatic consent','Accept prompts automatically'],
   comments:['Windows SSO - Turn off automatic consent for Entra accounts.','Windows SSO - Auto-accept consent for Microsoft Entra accounts.'],
   note:'For managed Windows 11 devices with Microsoft Entra accounts. Requires the July 2026 security update or later on 24H2 and 25H2.',
   row:{path:'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AAD',name:'AutoAcceptSsoPermission',value:'1'}
  },
  {
   id:'first-sign-in',title:'First sign-in animation',
   description:'Control the welcome animation when a user first signs in.',
   question:'Show the first sign-in animation?',choices:['Skip the animation','Play the animation'],
   comments:['First sign-in - Skip the Windows welcome animation.','First sign-in - Show the Windows welcome animation.'],
   row:{path:'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System',name:'EnableFirstLogonAnimation',value:'0'}
  },
  {
   id:'verbose-status',title:'Detailed status messages',
   description:'Control the detail shown at startup, shutdown, sign-in and sign-out.',
   question:'Show detailed status messages?',choices:['Use standard messages','Show detailed progress'],
   comments:['Detailed status - Use standard startup and sign-in messages.','Detailed status - Show startup, shutdown and sign-in progress.'],
   row:{path:'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System',name:'VerboseStatus',value:'1'}
  },
  {
   id:'long-paths',title:'Win32 long paths',
   description:'Allow compatible apps to use file paths longer than 260 characters.',
   question:'Enable Win32 long paths?',choices:['Keep the standard path limit','Allow long paths in supported apps'],
   comments:['Win32 long paths - Keep the standard path limit for apps.','Win32 long paths - Allow longer paths in supported apps.'],
   row:{path:'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem',name:'LongPathsEnabled',value:'1'}
  },
  {
   id:'oobe-updates',title:'OOBE updates',
   description:'Set the Windows policy for critical updates during OOBE.',
   question:'Allow critical updates during OOBE?',
   choices:['Block these updates (Windows default)','Allow Windows to install approved critical updates'],
   comments:['OOBE updates - Block approved critical updates during OOBE.','OOBE updates - Allow approved critical updates during OOBE.'],
   note:'You can set this policy with or without Autopilot. Add Windows Update for a separate scan or installation during SetupComplete. Intune can change this policy during enrollment.',
   detail:'Leave this preset out to keep the current policy. Windows defaults to 0. Update pauses still apply. This setting leaves the zero-day patch (ZDP) page unchanged.',
   support:'The policy is available on Windows 11 Pro, Enterprise, Education and IoT Enterprise from 24H2, and on 22H2 or 23H2 with KB5040527 or later.',
   policyUrl:'https://learn.microsoft.com/en-us/windows/client-management/mdm/policy-csp-system#allowoobeupdates',
   row:{path:'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE',name:'AllowOOBEUpdates',value:'1'}
  },
  {
   id:'start-recommendations',title:'Start menu recommendations',
   description:'Control the Recommended section for apps and files in Start.',
   question:'Hide the Recommended section in Start?',
   choices:['Show the Recommended section','Hide the Recommended section'],
   comments:['Start menu recommendations - Show the Recommended section.','Start menu recommendations - Hide the Recommended section.'],
   note:'This device policy applies to all users. It leaves the pinned apps and their order unchanged.',
   support:'Windows 11 Pro, Enterprise, Education and IoT Enterprise, version 22H2 or later.',
   policyUrl:'https://learn.microsoft.com/en-us/windows/client-management/mdm/policy-csp-start#hiderecommendedsection',
   row:{path:'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer',name:'HideRecommendedSection',value:'1'}
  }
 ].map(p=>Object.freeze({...p,choices:Object.freeze(p.choices),comments:Object.freeze(p.comments),
  row:Object.freeze({type:'DWord',view:'Registry64',...p.row})})));
 // These paths are shared across WOW64 views. Block conflicting writes even
 // when a custom row uses a different view, hive alias or letter case.
 function registryPresetTarget(row){
  if(row?.type==='Key'||typeof row?.name!=='string')return;
  let target;
  try{target=resolveRegistryTarget(row.path,row.view);}catch{return;}
  return registryPresets.find(p=>p.row.name.toLowerCase()===row.name.toLowerCase()&&
   resolveRegistryTarget(p.row.path).identity.toLowerCase()===target.identity.toLowerCase());
 }
 function registryPresetFor(row){
  const preset=registryPresetTarget(row);
  if(preset&&row.view===preset.row.view&&row.type===preset.row.type&&['0','1'].includes(row.value))return preset;
 }
 function commandComment(command,indent=''){
  const preset=command.name==='Add-OSDStageRegistryValue'&&registryPresets.find(p=>p.id===command.registryPresetId);
  return preset?indent+'# '+preset.comments[command.registryPresetValue]+'\r\n':'';
 }
 // Ordered file operations preserve the module's append order. Old projects
 // keep their original files-first / directories-second behavior.
 function orderedFileOperations(s){
  if(s.fileOperations?.length)return s.fileOperations;
  return [...(s.files||[]).map(r=>({...r,action:['Copy','Content','Remove'].includes(r.action)?(r.action==='Remove'?'RemoveFile':r.action):'Invalid'})),
   ...(s.directories||[]).map(r=>({...r,action:r.action==='Create'?'CreateFolder':r.action==='Remove'?'RemoveFolder':'Invalid'}))];
 }
 const validEnvironmentPath=p=>typeof p==='string'&&p.length<=32766&&p===p.trim()&&!/[;"\x00-\x1f]/.test(p)&&/^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+|%[^%=\\/]+%(?:[\\/]|$))/.test(p);
 const validDriverClass=p=>typeof p==='string'&&!!p.trim()&&p.length<=256&&p===p.trim()&&!/[\x00-\x1f*?\[\],;]/.test(p);
 function driverClassList(value){
  const seen=new Set(),result=[];
  for(const name of list(value)){const key=name.toLowerCase();if(!seen.has(key)){seen.add(key);result.push(name);}}
  return result;
 }
 const driverClassMode=s=>s.driverClassMode||(driverClassList(s.driverClasses||'').length?'include':'all');
 const knownDriverClasses=Object.freeze(['Extension','Firmware','Networking','OtherHardware','Printers','Sound','Storage','System','Video']);
 const malformedUnicode=/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
 function validateTaskbarMode(s){
  if(own(s,'taskbarPinMode')&&s.taskbarPinMode!=='Initial')throw Error('Only initial taskbar pins are supported.');
 }
 function validatePins(rows){
  if(!Array.isArray(rows))throw Error('Pins must be an array.');
  const seen=new Set();
  for(const r of rows){
   if(!r||!['desktopAppId','packagedAppId','desktopAppLink'].includes(r.kind)||typeof r.value!=='string'||!r.value.trim()||r.value!==r.value.trim()||r.value.length>2048||/[\x00-\x1f]/.test(r.value)||malformedUnicode.test(r.value))throw Error('Pins require a supported type and a nonempty literal ID or shortcut path (maximum 2048 characters).');
   if(r.kind==='desktopAppLink'?(!targetPath(r.value,true)||!r.value.toLowerCase().endsWith('.lnk')):/[\\/"<>|*?\s]/.test(r.value))throw Error('Use an exact application ID or an absolute .lnk shortcut path.');
   const key=r.kind+':'+r.value.toLowerCase();if(seen.has(key))throw Error('Duplicate desktop pin.');seen.add(key);
  }
  return rows;
 }
 function readStartJson(text){
  if(typeof text!=='string'||!text.trim())throw Error('Enter a Start layout JSON.');
  let json;
  try{json=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('Invalid Start layout JSON.');}
  // JSON.parse alone silently keeps the last duplicate property. Refuse ambiguous
  // objects before converting them to a PowerShell command.
  const scopes=[];
  for(const token of text.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/gs)){
   const t=token[0];
   if(t==='{')scopes.push(new Set());
   else if(t==='[')scopes.push(null);
   else if(t==='}'||t===']')scopes.pop();
   else if(scopes[scopes.length-1]&&/^\s*:/.test(text.slice(token.index+t.length))){
    const key=JSON.parse(t),scope=scopes[scopes.length-1];
    if(scope.has(key))throw Error('Duplicate JSON property: '+key);
    scope.add(key);
   }
  }
  if(!json||typeof json!=='object'||Array.isArray(json)||!Array.isArray(json.pinnedList)||Object.keys(json).some(k=>!['pinnedList','applyOnce'].includes(k)))throw Error('Start JSON must contain a pinnedList array and may contain a Boolean applyOnce.');
  if(own(json,'applyOnce')&&typeof json.applyOnce!=='boolean')throw Error('applyOnce must be Boolean.');
  const rows=json.pinnedList.map(pin=>{
   if(!pin||typeof pin!=='object'||Array.isArray(pin)||Object.keys(pin).length!==1)throw Error('Each pin must have exactly one desktopAppId, packagedAppId or desktopAppLink.');
   const [kind,value]=Object.entries(pin)[0];return {kind,value};
  });
  return {rows:validatePins(rows),applyOnce:own(json,'applyOnce')?json.applyOnce:undefined};
 }
 const parseStartJson=text=>readStartJson(text).rows;
 const startPinRows=s=>s.startMode==='inline'?parseStartJson(s.startInlineJson):s.startPins;
 function startApplyOnce(s){
  const mode=own(s,'startApplyMode')?s.startApplyMode:'auto';
  if(!['auto','once','recurring'].includes(mode))throw Error('Choose a supported Start pin application mode.');
  const explicit=mode==='auto'?undefined:mode==='once';
  if(s.startMode==='json')return explicit; // The external file is validated by the module.
  const fromJson=s.startMode==='inline'?readStartJson(s.startInlineJson).applyOnce:undefined;
  if(explicit!==undefined&&fromJson!==undefined&&explicit!==fromJson)throw Error('Start application mode conflicts with the explicit applyOnce value in JSON.');
  return explicit??fromJson??true;
 }
 const associationIdentifier=/^(?:\.[\p{L}\p{N}][\p{L}\p{N}._+-]{0,253}|[A-Za-z][A-Za-z0-9+.-]{0,254})$/u;
 const validXmlText=s=>typeof s==='string'&&!/[\x00-\x1f\uFFFE\uFFFF]/.test(s)&&!malformedUnicode.test(s);
 function validateAssociationRows(rows){
  if(!Array.isArray(rows))throw Error('Invalid association list.');
  const seen=new Set();
  for(const r of rows){
   if(!r||typeof r.identifiers!=='string')throw Error('Enter valid extensions or protocols.');
   const ids=list(r.identifiers);
   if(!ids.length||ids.some(id=>!associationIdentifier.test(id)))throw Error('Use a file extension with its leading dot or a protocol without a colon.');
   if(!validXmlText(r.progId)||!r.progId.trim()||r.progId!==r.progId.trim()||r.progId.length>512||/["<>|:/*?]/.test(r.progId)||r.progId.split('\\').some(x=>!x||x==='.'||x==='..'))throw Error('Enter an exact registered ProgId, not a path or command.');
   if(!validXmlText(r.appName)||!r.appName.trim()||r.appName!==r.appName.trim()||r.appName.length>512)throw Error('Enter an application name of 1–512 characters without control characters.');
   for(const id of ids){const key=id.toLowerCase();if(seen.has(key))throw Error('Duplicate association identifier: '+id);seen.add(key);}
  }
  if(!seen.size||seen.size>2048)throw Error('Specify 1 to 2048 default associations.');
  return rows;
 }
 // Only the browser's inert XML parser is used. DTDs/entities, namespaces,
 // unexpected nodes/attributes and policy XML are deliberately refused.
 function parseAssociationXml(text){
  if(typeof text!=='string'||!text.trim())throw Error('Enter a DefaultAssociations XML.');
  if(new TextEncoder().encode(text).length>1024*1024)throw Error('Default associations XML must not exceed 1 MiB.');
  if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text))throw Error('DTDs and custom XML entities are not supported.');
  if(typeof DOMParser==='undefined')throw Error('XML validation requires the browser Builder.');
  const doc=new DOMParser().parseFromString(text,'application/xml'),root=doc.documentElement;
  if(!root||doc.getElementsByTagName('parsererror').length)throw Error('Invalid DefaultAssociations XML.');
  if(root.nodeName!=='DefaultAssociations'||root.namespaceURI||root.attributes.length)throw Error('Expected DefaultAssociations without namespaces or policy attributes.');
  const rows=[];
  for(const node of root.childNodes){
   if(node.nodeType===8||(node.nodeType===3&&!node.nodeValue.trim()))continue;
   if(node.nodeType!==1||node.nodeName!=='Association'||node.namespaceURI||node.childNodes.length||node.attributes.length!==3||!['Identifier','ProgId','ApplicationName'].every(k=>node.hasAttribute(k)))throw Error('Only empty Association elements with Identifier, ProgId and ApplicationName are supported.');
   rows.push({identifiers:node.getAttribute('Identifier'),progId:node.getAttribute('ProgId'),appName:node.getAttribute('ApplicationName')});
   // XML has exactly one identifier per element; do not treat commas as lists.
   if(!associationIdentifier.test(rows[rows.length-1].identifiers))throw Error('Invalid XML association identifier.');
  }
  return validateAssociationRows(rows);
 }
 const associationRows=s=>s.associationInlineXml?parseAssociationXml(s.associationInlineXml):s.associations;
 function configCount(s){return orderedFileOperations(s).length+s.associations.length+Number(!!s.associationXml)+Number(!!s.associationInlineXml)+Number(s.startEnabled)+Number(s.taskbarEnabled)+Number(s.inboxEnabled)+Number(!!s.appendPath)+Number(s.wifi)+s.registry.length+s.certificates.length+s.variables.length+s.services.length+['featuresEnable','featuresDisable','capabilitiesAdd','capabilitiesRemove'].reduce((n,k)=>n+list(s[k]).length,0)}
 function validate(s,apps){s=normalizeRuntimeSelection(s);let e=[];const add=(step,msg)=>e.push({step,message:msg});for(const [k,values]of Object.entries(enums))if(!values.includes(s[k]))add(k==='final'||k==='cleanup'?4:0,'Invalid setting: '+k);if(!s.cache.trim()||/[\x00-\x1f]/.test(s.cache))add(0,'Enter a USB cache volume label.');if(s.moduleSource==='gallery'&&s.moduleVersion!=='current'&&!/^\d+\.\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$/.test(s.moduleVersion))add(0,'Enter an exact version from PowerShell Gallery.');if(s.moduleSource==='local'&&(!inputPath(s.modulePath)||!s.modulePath.toLowerCase().endsWith('.psd1')))add(0,'Enter the full local path to OSDStage.psd1.');if(s.windowsPath&&!/^[A-Za-z]:\\$/.test(s.windowsPath))e.push({step:0,field:'windowsPath',message:'Windows path must be a drive root in WinPE, such as D:\\.'});if(s.source!=='builtin'){try{url(s.catalog)}catch{add(0,'Enter the catalog URL used by OSDStage at deployment time.')}for(const id of s.repoSelected){const p=s.repoItems.find(x=>x.id===id);if(!p||!['ready','index'].includes(p.status)||p.blocked||['wallpaper','lockscreen'].includes(String(p.type).toLowerCase()))add(1,'Repository package unavailable or reserved: '+id)}if(!s.repoItems.length)add(0,'Load a catalog URL or import a catalog JSON file.');if(!s.repoSelected.length)add(1,'Select at least one repository package, or choose Built-in collection.');}
 const chosen=selected(s,apps);if(chosen.some(a=>!a.Architectures.includes('x64')))add(1,'One selected app does not support x64.');if(s.selected.includes('DotNetRuntime'))add(1,'Select .NET Runtime or .NET Desktop Runtime.');if(s.selected.some(id=>id!=='DotNetRuntime'&&!apps.some(a=>a.Id===id)))add(1,'Unknown built-in app in selection.');if(chosen.some(a=>a.Id==='MozillaFirefoxEnterprise')&&!/^[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(s.firefoxLanguage))add(1,'Enter a Firefox locale such as en-US.');if(s.drivers&&!s.updates)add(2,'Drivers require Windows Update.');if(!Number.isInteger(s.updateTimeout)||s.updateTimeout<5||s.updateTimeout>180)add(2,'Update timeout must be between 5 and 180 minutes.');
 if(s.wifi){if(s.wifiMode==='xml'){if(!inputPath(s.wifiPath)||!s.wifiPath.toLowerCase().endsWith('.xml'))add(3,'Enter a Wi-Fi XML path, for example Files\\WiFi.xml.')}else if(!s.wifiSSID||new TextEncoder().encode(s.wifiSSID).length>32||/[\x00-\x1f]/.test(s.wifiSSID))add(3,'Wi-Fi SSID must contain 1–32 UTF-8 bytes.');if(hasInlineWifiPassword(s)&&!validWifiPassword(s.wifiPassword))add(3,'Enter a Wi-Fi password with 8–63 printable ASCII characters.');}
 const registrySeen=new Set();
 s.registry.forEach((r,i)=>{
  const prefix='Registry entry '+(i+1)+': ';
  try{
   const target=resolveRegistryTarget(r.path,r.view);
   const identity=JSON.stringify([r.type==='Key'?'Key':'Value',target.identity.toLowerCase(),registryPresetTarget(r)?'Shared':target.view,r.type==='Key'?'':String(r.name).toLowerCase()]);
   if(registrySeen.has(identity))add(3,prefix+'Duplicate registry operation; keep one definition.');
   registrySeen.add(identity);
  }catch(error){add(3,prefix+error.message);}
  if(!['String','ExpandString','DWord','QWord','MultiString','Binary','Key'].includes(r.type))add(3,prefix+'Unsupported type.');
  if(r.type==='Key')return;
  if(typeof r.name!=='string'||r.name.length>16383||r.name.includes('\0'))add(3,prefix+'Invalid value name.');
  if(typeof r.value!=='string'||r.value.includes('\0')){add(3,prefix+'Invalid value data.');return;}
  if(['DWord','QWord'].includes(r.type)){
   const max=r.type==='DWord'?4294967295n:18446744073709551615n;
   try{if(!/^(?:\d+|0x[0-9a-f]+)$/i.test(r.value)||BigInt(r.value)>max)throw 0;}catch{add(3,prefix+'Enter a non-negative '+r.type+' integer in decimal or hexadecimal within range.');}
  }
  if(r.type==='MultiString'&&r.value!==''&&r.value.split(/\r?\n/).some(x=>!x.length))add(3,prefix+'Multi-string values must not contain empty lines.');
  if(r.type==='Binary'&&r.value!==''&&!/^[a-f\d]{2}(?:[ ,\t\r\n]+[a-f\d]{2})*$/i.test(r.value.trim()))add(3,prefix+'Enter hexadecimal byte pairs, for example 01 FF 2A.');
 });
 s.certificates.forEach((r,i)=>{if(!inputPath(r.path)||!/\.(cer|crt|der)$/i.test(r.path)||!['Root','CA'].includes(r.store))add(3,`Certificate ${i+1}: select Root or CA and a public certificate path.`)});
 s.variables.forEach((r,i)=>{
  const prefix='Environment variable '+(i+1)+': ';
  if(typeof r.name!=='string'||!r.name.trim()||r.name!==r.name.trim()||r.name.length>255||/[=\x00-\x1f]/.test(r.name)||r.name.toLowerCase()==='path')add(3,prefix+'Enter a name other than PATH, without equals signs or control characters (maximum 255 characters).');
  if(!['Set','Remove'].includes(r.action??'Set'))add(3,prefix+'Choose Set or Remove.');
  if(r.action!=='Remove'&&(typeof r.value!=='string'||r.value.length>32766||r.value.includes('\0')))add(3,prefix+'Enter literal value text of at most 32766 characters without NUL.');
  if(r.action!=='Remove'&&r.expand!==undefined&&typeof r.expand!=='boolean')add(3,prefix+'Invalid expand option.');
 });
 s.services.forEach((r,i)=>{if(typeof r.name!=='string'||!r.name.trim()||r.name!==r.name.trim()||r.name.length>256||/["/\\*?\[\]\x00-\x1f]/.test(r.name)||!['','Automatic','AutomaticDelayedStart','Manual','Disabled'].includes(r.startup??''))add(3,'Service '+(i+1)+': use an exact service name and valid startup type.');});
 const duplicate=(rows,key,label)=>{let seen=new Set;for(const r of rows){let k=key(r).toLowerCase();if(seen.has(k))add(3,'Duplicate '+label+'; keep one definition.');seen.add(k)}};
 duplicate(s.variables,r=>r.name,'environment variable');duplicate(s.services,r=>r.name,'service');
 for(const k of ['featuresEnable','featuresDisable','capabilitiesAdd','capabilitiesRemove'])if(list(s[k]).some(x=>!/^[A-Za-z0-9_.~:-]+$/.test(x)))add(3,'Use valid feature/capability names (one per line).');
 for(const [a,b]of [['featuresEnable','featuresDisable'],['capabilitiesAdd','capabilitiesRemove']])if(list(s[a]).some(x=>list(s[b]).some(y=>y.toLowerCase()===x.toLowerCase())))add(3,'The same feature/capability cannot be enabled and disabled.');
 e.push(...validateOptions(s,apps),...validateExtra(s,apps));if(!s.baseOnly&&!chosen.length&&!repos(s).length&&!s.updates&&!configCount(s))add(1,'Select at least one app, update or setting.');return e;}
 function appParams(s,a){const p={Architecture:'x64'};if(a.Id==='Microsoft365Apps'){
  if(s.officeMode==='xml')return {ConfigurationXml:inputRef(s.officeXmlPath)};
  const legacy=officeLegacyOptions(s);
  if(legacy.length)throw Error(officeLegacyMessage(legacy));
  // Pass the actual cmdlet parameters, including explicit values that override a cached configuration.
  return {ProductId:s.officeProduct,Architecture:s.officeArchitecture,Channel:s.officeChannel,Language:s.officeLanguages,
   ...(s.officeExclude.length?{ExcludeApp:s.officeExclude}:{}),IncludeVisio:s.officeVisio,IncludeProject:s.officeProject,
   SharedComputerLicensing:s.officeShared,DeviceBasedLicensing:s.officeDevice,UpdatesEnabled:s.officeUpdates,AcceptEula:s.officeAcceptEula};
 }if(a.Id==='MozillaFirefoxEnterprise')Object.assign(p,{Channel:s.firefoxChannel,Language:s.firefoxLanguage});return p;}
 function commands(s,apps,phase){s=normalizeRuntimeSelection(s);let prep=phase==='prepare',q=[];const push=(name,params={},dest=!prep)=>q.push({name,params,dest});for(const a of selected(s,apps)){const options=optionParams(s,a.Id,phase),name=prep?a.SyncCommand:a.AddCommand;
  if(isPrerequisiteApp(a.Id)){
   const architectures=(options.Architecture||'').split('+').filter(Boolean);
   if(!architectures.length)throw Error('Select at least one architecture.');
   for(const architecture of architectures){
    if(isRuntimeApp(a.Id))for(const channel of options.Channel.split('+'))push(name,{...options,Architecture:architecture,Channel:channel,RuntimeType:a.Id==='DotNetDesktopRuntime'?'Desktop':'Runtime'});
    else push(name,{...options,Architecture:architecture});
   }
  }else push(name,{...appParams(s,a),...options});
 }
 if(repos(s).some(p=>['wallpaper','lockscreen'].includes(String(p.type).toLowerCase())))throw Error('Use the dedicated Wallpaper or Lock screen component for an image package.');
 if(repos(s).length)push(prep?'Sync-OSDStageRepository':'Add-OSDStage',{Name:repos(s).map(p=>p.id),...(prep?{Architecture:'x64'}:{SkipCacheRefresh:s.skipRefresh||s.mode==='offline'})});if(prep)return q;
 if(s.wifi)push('Add-OSDStageWiFiProfile',s.wifiMode==='xml'?{Path:inputRef(s.wifiPath)}:{SSID:s.wifiSSID,Security:s.wifiSecurity,ConnectionMode:s.wifiConnection,Hidden:s.wifiHidden,...(s.wifiProfileName?{ProfileName:s.wifiProfileName}:{}),...(s.wifiSecurity!=='Open'?{Password:hasInlineWifiPassword(s)?s.wifiPassword:{raw:'$wifiPassword'}}:{})});
 for(const r of s.registry){
  const target=resolveRegistryTarget(r.path,r.view),view=target.view==='Default'?{}:{[target.view]:true};
  if(r.type==='Key'){push('Add-OSDStageRegistryKey',{Path:target.path,...view});continue;}
  const data=r.type==='Binary'?{raw:'([byte[]]@('+(r.value.trim()?r.value.trim().split(/[ ,\t\r\n]+/).map(x=>'0x'+x).join(', '):'')+'))'}:r.type==='MultiString'?(r.value===''?[]:r.value.split(/\r?\n/)):['DWord','QWord'].includes(r.type)?{raw:'(['+(r.type==='DWord'?'uint32':'uint64')+']'+BigInt(r.value).toString()+')'}:r.value;
  const preset=registryPresetFor(r);
  q.push({name:'Add-OSDStageRegistryValue',params:{Path:target.path,Name:r.name,Type:r.type,Value:data,...view},dest:true,...(preset?{registryPresetId:preset.id,registryPresetValue:r.value}:{})});
 }
 for(const r of s.certificates)push('Add-OSDStageCertificate',{Path:inputRef(r.path),Store:r.store});for(const r of s.variables)push('Add-OSDStageEnvironmentVariable',r.action==='Remove'?{Name:r.name,Remove:true}:{Name:r.name,Value:r.value,ExpandString:r.expand});for(const r of s.services)push('Add-OSDStageService',{Name:r.name,...(r.startup?{StartupType:r.startup}:{}),...(r.state?{State:r.state}:{}),TimeoutSeconds:r.timeout??30});
 if(list(s.featuresEnable).length||list(s.featuresDisable).length)push('Add-OSDStageWindowsFeature',{...(list(s.featuresEnable).length?{Enable:list(s.featuresEnable)}:{}),...(list(s.featuresDisable).length?{Disable:list(s.featuresDisable)}:{})});
 for(const [k,action]of [['capabilitiesAdd','Add'],['capabilitiesRemove','Remove']])if(list(s[k]).length)push('Add-OSDStageWindowsCapability',{Name:list(s[k]),Action:action});
 extraCommands(s,push);
 if(s.updates){
  const mode=driverClassMode(s), filter={};
  if(s.drivers&&mode==='include')filter.DriverClass=driverClassList(s.driverClasses);
  if(s.drivers&&mode==='exclude')filter.ExcludeDriverClass=driverClassList(s.driverClasses);
  push('Add-OSDStageWindowsUpdate',{IncludeDrivers:s.drivers,...filter,ScanOnly:s.scanOnly,TimeoutMinutes:s.updateTimeout});
 }
 return q;}
 const value=v=>Array.isArray(v)?arr(v):v&&typeof v==='object'&&own(v,'raw')?v.raw:typeof v==='number'?String(v):ps(v);
 // Only switch parameters use the short -Name syntax; Boolean parameters keep their value.
 const switches=new Set(['AllowRegistryFallback','Registry32','Registry64','SkipCacheRefresh','IncludeDrivers','ScanOnly','Hidden','Remove','Force','Recurse','ExpandString','DiagnoseOnly','NoDesktopShortcut','IncludeVisio','IncludeProject','ThrowOnFailure','RequireOfflineReady']);
 const x64 = {Architecture:'x64'};
 const x64WithTimeout = {...x64,InstallTimeoutMinutes:10};
 const deploymentDefaults = {
  'Add-OSDStage7Zip':x64WithTimeout,
  'Add-OSDStageAdobeAcrobatUnified':{...x64,InstallTimeoutMinutes:15},
  'Add-OSDStageCiscoWebex':{...x64WithTimeout,AutoStartWithWindows:false,AcceptEula:true,PreventPreLoginUpdates:false},
  'Add-OSDStageCMTraceOpen':x64WithTimeout,
  'Add-OSDStageDotNetRuntime':{Channel:'10.0',RuntimeType:'Desktop',InstallTimeoutMinutes:10},
  'Add-OSDStageGoogleChromeEnterprise':x64WithTimeout,
  'Add-OSDStageMicrosoftCompanyPortal':x64,
  'Add-OSDStageMicrosoftTeams':{...x64,InstallMeetingAddin:false},
  'Add-OSDStageMozillaFirefoxEnterprise':{...x64WithTimeout,Channel:'Rapid',Language:'en-US'},
  'Add-OSDStageVisualCRedist':{InstallTimeoutMinutes:10},
  'Add-OSDStageVisualStudioCode':x64WithTimeout,
  'Add-OSDStageZoomWorkplace':x64WithTimeout,
  'Add-OSDStageService':{TimeoutSeconds:30},
  'Add-OSDStageWiFiProfile':{ConnectionMode:'Auto'},
  'Add-OSDStageWindowsUpdate':{TimeoutMinutes:30}
 };
 function line(c,windowsPath='',compact=false){
  const defaults = compact && deploymentDefaults[c.name];
  const params = Object.entries(c.params).filter(([key, val]) => !defaults || !own(defaults, key) || defaults[key] !== val);
  return commandComment(c)+c.name+params.map(([k,v])=>typeof v==='boolean'?(switches.has(k)?(v?` -${k}`:''):` -${k}:$${v?'true':'false'}`):` -${k} ${value(v)}`).join('')+(c.dest&&windowsPath?` -WindowsPath ${ps(windowsPath)}`:'');
 }
 function generate(s,apps,phase){const errors=validate(s,apps);if(errors.length)throw Error(errors.map(x=>x.message).join('\n'));return renderScript(s,apps,phase);}
 function importModule(s,phase) {
  if (s.moduleSource === 'local') return [`Import-Module ${value(inputRef(s.modulePath))} -Force -ErrorAction Stop`];
  const [version, ...label] = s.moduleVersion.split('-');
  const required = version === 'current' ? '' : ` -RequiredVersion ${ps(s.moduleVersion)}`;
  // WinPE can reject the unsigned manifest. Keep publisher checks for full Windows preparation.
  const winpeOption = phase === 'stage' ? ' -SkipPublisherCheck' : '';
  const install = `Install-Module OSDStage -Repository PSGallery${required} -Scope CurrentUser -Force${winpeOption}`;
  if (!label.length) return [
   install + ' -ErrorAction Stop',
   `Import-Module OSDStage${required} -Force -ErrorAction Stop`
  ];
  return [
   install + ' -AllowPrerelease -ErrorAction Stop',
   `$module = Get-Module -ListAvailable OSDStage | Where-Object { $_.Version -eq [version]${ps(version)} -and [string]$_.PrivateData.PSData.Prerelease -eq ${ps(label.join('-'))} } | Select-Object -First 1`,
   'Import-Module $module.Path -Force -ErrorAction Stop'
  ];
 }
 const outputFolders=[
  {key:'logDirectory',path:'logPath',param:'LogDirectory',legacy:'LogPath',label:'Log folder',folder:'%ProgramData%\\OSDStage\\Logs',file:'Runtime.log'},
  {key:'resultDirectory',path:'resultPath',param:'ResultDirectory',legacy:'ResultPath',label:'Results folder',folder:'%ProgramData%\\OSDStage\\Results',file:'Latest.json'}
 ];
 function folderPath(value){
  const folder=value.trim().replaceAll('/','\\');
  return /^[a-z]:\\+$/i.test(folder)?folder.slice(0,3):folder.replace(/\\+$/,'');
 }
 function isLegacyGallery(base){
  if(base?.moduleSource!=='gallery'||base.moduleVersion==='current')return false;
  const [major,minor]=String(base.moduleVersion).split('.').map(Number);
  return major===0||major===1&&minor===0;
 }
 function compactDefaults(base){
  return base.moduleSource==='gallery'&&['current','1.0.0','1.1.0'].includes(base.moduleVersion);
 }
 function outputPaths(s){
  const paths={};
  // Pinned Gallery releases before 1.1.0 accept complete file names only.
  const legacyGallery=isLegacyGallery(s);
  for(const {key,path,param,legacy,folder,file} of outputFolders){
   const directory=s[key]&&folderPath(s[key]);
   if(!directory){
    if(s[path])paths[legacy]=s[path];
   }else if(directory.toLowerCase()!==folder.toLowerCase()){
    if(legacyGallery)paths[legacy]=directory.replace(/\\$/,'')+'\\'+file;
    else paths[param]=directory;
   }
  }
  return paths;
 }
 function moduleConfiguration(s, prep = false) {
  return {
   CacheVolumeLabel:s.cache, EnableBuiltIns:s.enableBuiltIns, EnableRepository:s.source!=='builtin',
   ...(s.source!=='builtin' ? {CatalogUri:s.catalog} : {}),
   ...(!prep && s.source!=='builtin' && s.repositoryArchitectureMismatchAction==='Skip' ? {RepositoryArchitectureMismatchAction:'Skip'} : {}),
   ...(!prep ? {CleanupMode:s.cleanup,PreventSleep:s.preventSleep,FinalAction:s.final,
    ...outputPaths(s)} : {})
  };
 }
 function deploymentSetup(s) {
  return s.moduleSource === 'gallery' ? [
   'Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope Process -Force',
   '[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12',
   '$null = Install-PackageProvider -Name NuGet -Scope CurrentUser -Force',
   'Set-PSRepository -Name PSGallery -InstallationPolicy Trusted',
   ''
  ] : [];
 }
 function deploymentConfiguration(s, compact) {
  const config = moduleConfiguration(s);
  const defaults = {
   CacheVolumeLabel:'OSDCloud', EnableBuiltIns:true, CleanupMode:'OnSuccess', PreventSleep:true, FinalAction:'None',
   LogPath:'%ProgramData%\\OSDStage\\Logs\\Runtime.log', ResultPath:'%ProgramData%\\OSDStage\\Results\\Latest.json'
  };
  if (compact) for (const [key, val] of Object.entries(defaults)) if (config[key] === val) delete config[key];
  return config;
 }
 // Feature-specific requirements come from typed command descriptors, not
 // from searching generated script text (which may contain literal file content).
 function appVersionParameters(id,architecture,channel){
  const architectures=String(architecture||'').toLowerCase().split('+');
  const runtime=id==='DotNetRuntime'||isRuntimeApp(id),params=[];
  if((architectures.includes('arm64')&&(runtime||['GoogleChromeEnterprise','VisualCRedist'].includes(id)))||
     (id==='ZoomWorkplace'&&architectures.includes('x86')))params.push('Architecture');
  if(runtime&&String(channel).split('+').includes('11.0'))params.push('Channel');
  return params;
 }
 function requiredModuleParameters(commands) {
  const minimum={'Set-OSDStageConfiguration':['RepositoryArchitectureMismatchAction'],'Add-OSDStageWallpaper':['PackageId','AllowRegistryFallback'],'Add-OSDStageLockScreen':['PackageId','AllowRegistryFallback'],'Add-OSDStageStartPins':['ApplyOnce'],'Add-OSDStageWindowsUpdate':['ExcludeDriverClass']};
  const requirements=[];
  for(const command of commands){
   const appId=command.name.replace(/^(?:Add|Sync)-OSDStage/,'');
   const required=minimum[command.name]||appVersionParameters(appId,command.params.Architecture,command.params.Channel);
   for(const parameter of required){
    if(own(command.params,parameter))requirements.push({command:command.name,parameter});
   }
  }
  return requirements.filter((item,index)=>requirements.findIndex(x=>x.command===item.command&&x.parameter===item.parameter)===index);
 }
 function moduleCompatibilityIssue(base,requirements) {
  if(base.moduleSource==='gallery'&&requirements.some(r=>r.parameter==='RepositoryArchitectureMismatchAction')){
   return 'Skip requires a preview module with RepositoryArchitectureMismatchAction. Choose Local module in Foundation or select Fail in Content sources.';
  }
  if(!requirements.length||!isLegacyGallery(base))return '';
  return 'The selected module version does not support these options. Choose Current in Foundation or select a compatible version.';
 }
 function moduleCompatibilityChecks(requirements) {
  if(!requirements.length)return [];
  const checks=["if ((Get-Module -Name OSDStage).Version -lt [version]'1.1.0') { throw 'The loaded OSDStage module does not support these options. Import a compatible version before staging.' }"];
  for(const {command,parameter} of requirements){
   const qualified='OSDStage\\'+command;
   checks.push("if (-not (Get-Command -Name "+ps(qualified)+" -ErrorAction Stop).Parameters.ContainsKey("+ps(parameter)+")) { throw "+ps(command+' -'+parameter+' is unavailable in the loaded module. Import a compatible version of OSDStage before staging.')+" }");
   // Earlier lab builds used script packages with the same image cmdlet names.
   if(parameter==='PackageId'){
    const type=command.slice('Add-OSDStage'.length);
    checks.push("if ((Get-Command -Name 'OSDStage\\New-OSDStagePackage' -ErrorAction Stop).Parameters['PackageType'].Attributes.ValidValues -notcontains "+ps(type)+") { throw "+ps('Import an OSDStage module with native '+type+' package support.')+" }");
   }
  }
  return checks;
 }
 function renderDeployment(s, blocks, compact, requirements=[]) {
  const config = deploymentConfiguration(s, compact);
  return [
   ...deploymentSetup(s), ...importModule(s,'stage'), ...moduleCompatibilityChecks(requirements), '',
   line({name:'Set-OSDStageConfiguration',params:config}), '',
   blocks.join('\r\n\r\n'), '',
   line({name:'Test-OSDStageDeployment',params:{ThrowOnFailure:true},dest:true}, s.windowsPath)
  ].join('\r\n');
 }
 function renderScript(s,apps,phase){const prep=phase==='prepare',q=commands(s,apps,phase);
 const conf=moduleConfiguration(s,prep);
 const requirements=requiredModuleParameters([{name:'Set-OSDStageConfiguration',params:conf},...q]);
 const compatibilityIssue=moduleCompatibilityIssue(s,requirements);
 if(compatibilityIssue)throw Error(compatibilityIssue);
 const a=s.baseOnly&&s.moduleSource!=='local'?["# === BEGIN SESSION PREPARATION ===", "# Remove this section if your session is already prepared.", "Write-Host \"Setting the session execution policy to RemoteSigned.\"", "Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope Process -Force", "", "Write-Host \"Enabling TLS 1.2.\"", "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12", "", "Write-Host \"Installing NuGet provider.\"", "Install-PackageProvider -Name NuGet -Scope CurrentUser -Force -ErrorAction Stop |", "    ForEach-Object { Write-Host \"NuGet version: $($_.Version)\" }", "", "Write-Host \"Trusting PSGallery for the current user.\"", "Set-PSRepository -Name PSGallery -InstallationPolicy Trusted -ErrorAction Stop", "# === END SESSION PREPARATION ===", "", "# Install and import OSDStage."]:['#requires -Version 5.1','#requires -RunAsAdministrator',`# ${prep?'Prepare the USB cache on a full Windows PC.':'Run in WinPE after OSDCloud, before the first Windows boot.'}`,"$ErrorActionPreference = 'Stop'",''];
 if(!s.baseOnly&&s.moduleSource!=='local')a.push("Install-PackageProvider -Name NuGet -Scope CurrentUser -Force -ErrorAction Stop | ForEach-Object { Write-Host \"NuGet provider installed. Version: $($_.Version).\" }");
 if(s.moduleSource!=='local')a.push("Write-Host \"Installing OSDStage from PSGallery.\"");
 const moduleLines = importModule(s,phase);
 if (moduleLines.length === 2) moduleLines.splice(1, 0, '', 'Write-Host "Importing OSDStage."');
 a.push(...moduleLines);
 a.push(...moduleCompatibilityChecks(requirements));
 a.push("Get-Module -Name OSDStage | ForEach-Object { Write-Host \"OSDStage version: $($_.Version)\" }");
 a.push('','# Configure OSDStage.',s.baseOnly?['Set-OSDStageConfiguration',...Object.entries(conf).map(([k,v])=>'   '+line({name:'',params:{[k]:v}}))].join(' `\r\n'):line({name:'Set-OSDStageConfiguration',params:conf}));
 if(!prep&&repos(s).length)a.push('','# Check all selected repository packages before staging.',line({name:'Test-OSDStageRepositoryAvailability',params:{Name:repos(s).map(p=>p.id),SkipCacheRefresh:s.skipRefresh||s.mode==='offline',ThrowOnFailure:true},dest:true},s.windowsPath));
 if(!prep&&wifiPasswordPrompt(s))a.push('',"$wifiPassword = Read-Host 'Wi-Fi password' -AsSecureString");
 if(!prep)a.push('','# === BEGIN CONFIGURATION COMPONENTS ===','','# Paste your apps, Windows Updates and configuration components here.');
 if(q.length)a.push(...q.map(c=>line(c,s.windowsPath)));else if(prep)a.push('','# === ADD YOUR CACHE PREPARATION COMPONENTS HERE ===');
 if(!prep)a.push('','# === END CONFIGURATION COMPONENTS ===','',line({name:'Test-OSDStageDeployment',params:{RequireOfflineReady:s.mode==='offline',ThrowOnFailure:true},dest:true},s.windowsPath));
 return a.join('\r\n')+'\r\n';}
 function importSettings(raw,apps,{boundedProject=false}={}){if(!raw||![1,2].includes(raw.schemaVersion))throw Error('Unsupported builder configuration.');const d=defaults();const unknown=Object.keys(raw).filter(k=>!own(d,k));if(unknown.length)throw Error('Unsupported settings retained in your source file: '+unknown.join(', '));for(const k of Object.keys(d)){if(!own(raw,k))continue;let v=raw[k];if(Array.isArray(d[k])){if(!Array.isArray(v)||(!boundedProject&&!['repoItems','repoSelected'].includes(k)&&v.length>250))throw Error('Invalid list: '+k);d[k]=v;}else if(typeof v!==typeof d[k])throw Error('Invalid setting: '+k);else d[k]=v}for(const k of ['selected','repoSelected','officeLanguages','officeExtraLanguages','officeExclude'])if(d[k].some(x=>typeof x!=='string'||x.length>500))throw Error('Invalid values: '+k);const shapes={registry:{path:'string',name:'string',type:'string',value:'string',view:'string'},certificates:{path:'string',store:'string'},variables:{name:'string',value:'string',expand:'boolean'},services:{name:'string',startup:'string'},repoItems:{id:'string',name:'string',architecture:'string',status:'string',blocked:'boolean'}};for(const [k,shape]of Object.entries(shapes))for(const v of d[k]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.entries(shape).some(([f,t])=>typeof v[f]!==t))throw Error('Malformed '+k+' entry.');}for(const [k,values]of Object.entries(enums))if(!values.includes(d[k]))throw Error('Unsupported '+k);for(const row of d.registry)resolveRegistryTarget(row.path,row.view);validateImportExtra(d,raw);if(!d.appOptions||Array.isArray(d.appOptions)||typeof d.appOptions!=='object')throw Error('Invalid application options.');for(const id of Object.keys(d.appOptions))if(!own(APP_OPTIONS,id))throw Error('Unknown application options: '+id);for(const [id,defs]of Object.entries(APP_OPTIONS)){const source={...(d.appOptions[id]||{})};if(id==='Microsoft365Apps')delete source.odtUri; // Removed Builder option; the module supplies the ODT source.
  if(id==='MicrosoftTeams')delete source.bootstrapper; // The module supplies the Teams bootstrapper source.
  delete source.timeout; // Retired Builder option: respect each module's installer timeout.
  if(['AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','ZoomWorkplace'].includes(id))delete source.packageUri; // The module supplies these vendor package sources.
  if(Object.keys(source).some(k=>!defs.some(d=>d.key===k)))throw Error('Unsupported application option: '+id);d.appOptions[id]=Object.fromEntries(defs.map(def=>{const v=own(source,def.key)?source[def.key]:def.default;if(typeof v!==typeof def.default)throw Error('Malformed application option: '+id);return [def.key,v]}));}d.schemaVersion=2;d.repoItems=d.repoItems.map(p=>{if(!okid(p.id)||!['x64','any',''].includes(p.architecture))throw Error('Invalid repository entry.');return {id:p.id,name:p.name.slice(0,300),architecture:p.architecture,status:p.architecture?'index':'incompatible',blocked:reserved.includes(p.id.toLowerCase()),type:'Package',version:'',verified:false,manifest:'',error:''}});return normalizeRuntimeSelection(d)}
 const LANGUAGES = `af-za|Afrikaans;sq-al|Albanian;ar-sa|Arabic;hy-am|Armenian;as-in|Assamese;az-latn-az|Azerbaijani (Latin);bn-bd|Bangla (Bangladesh);bn-in|Bangla (India);eu-es|Basque;bs-latn-ba|Bosnian (Latin);bg-bg|Bulgarian;ca-es|Catalan;ca-es-valencia|Catalan (Valencia);zh-cn|Chinese (Simplified);zh-tw|Chinese (Traditional);hr-hr|Croatian;cs-cz|Czech;da-dk|Danish;nl-nl|Dutch;en-us|English (US);en-gb|English (UK);et-ee|Estonian;fi-fi|Finnish;fr-fr|French;fr-ca|French (Canada);gl-es|Galician;ka-ge|Georgian;de-de|German;el-gr|Greek;gu-in|Gujarati;ha-latn-ng|Hausa;he-il|Hebrew;hi-in|Hindi;hu-hu|Hungarian;is-is|Icelandic;ig-ng|Igbo;id-id|Indonesian;ga-ie|Irish;xh-za|isiXhosa;zu-za|isiZulu;it-it|Italian;ja-jp|Japanese;kn-in|Kannada;kk-kz|Kazakh;rw-rw|Kinyarwanda;sw-ke|Kiswahili;kok-in|Konkani;ko-kr|Korean;ky-kg|Kyrgyz;lv-lv|Latvian;lt-lt|Lithuanian;lb-lu|Luxembourgish;mk-mk|Macedonian;ms-my|Malay (Latin);ml-in|Malayalam;mt-mt|Maltese;mi-nz|Maori;mr-in|Marathi;ne-np|Nepali;nb-no|Norwegian Bokmål;nn-no|Norwegian Nynorsk;or-in|Odia;ps-af|Pashto;fa-ir|Persian;pl-pl|Polish;pt-pt|Portuguese (Portugal);pt-br|Portuguese (Brazil);pa-in|Punjabi;ro-ro|Romanian;rm-ch|Romansh;ru-ru|Russian;gd-gb|Scottish Gaelic;sr-cyrl-rs|Serbian (Cyrillic, Serbia);sr-latn-rs|Serbian (Latin, Serbia);sr-cyrl-ba|Serbian (Cyrillic, Bosnia & Herzegovina);nso-za|Sesotho sa Leboa;tn-za|Setswana;si-lk|Sinhala;sk-sk|Slovak;sl-si|Slovenian;es-es|Spanish;es-mx|Spanish (Mexico);sv-se|Swedish;ta-in|Tamil;tt-ru|Tatar;te-in|Telugu;th-th|Thai;tr-tr|Turkish;uk-ua|Ukrainian;ur-pk|Urdu;uz-latn-uz|Uzbek (Latin);vi-vn|Vietnamese;cy-gb|Welsh;wo-sn|Wolof;yo-ng|Yoruba`.split(';').map(x=>x.split('|'));
 const officeLanguageIds = new Set(LANGUAGES.map(([id]) => id));
 const OFFICE_EXCLUDED_APPS = ['Access','Excel','Groove','Lync','OneDrive','OneNote','Outlook','OutlookForWindows','PowerPoint','Publisher','Teams','Word'];
 // Retain legacy project fields for import, but never silently discard active XML-only choices.
 function officeLegacyOptions(s){
  if(s.officeMode==='xml')return [];
  const options=[];
  if(s.officeMode==='matchos')options.push('Match the target Windows language');
  if(s.officeVersion.trim())options.push('Specific Office build');
  if(s.officeRemoveMsi)options.push('Remove other versions (MSI)');
  if(s.officeFileFormat!=='default')options.push('Default file format');
  if((s.officeVisio||s.officeProject)&&s.officeAddonLanguage&&!(s.officeLanguages.length===1&&s.officeLanguages[0]===s.officeAddonLanguage))options.push('Separate Visio / Project language');
  return options;
 }
 function officeLegacyMessage(options){return 'Office: '+options.join(', ')+' require a supplied Office XML file. Use an Office XML file or reset the unsupported legacy settings.';}
 function inputPath(p){if(typeof p!=='string'||!(/^[a-z]:\\[^\\]/i.test(p)||/^Files\\[^\\]/i.test(p))||/[\x00-\x1f<>"|*?]/.test(p)||p!==p.trim()||p.includes('/'))return false;const tail=p.replace(/^[a-z]:\\/i,'');return !tail.includes(':')&&tail.split('\\').every(x=>x&&!/[. ]$/.test(x)&&!x.includes('%')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x));}
 let filesRoot = '$PSScriptRoot';
 function withDeploymentFiles(generate) {
  const prior = filesRoot;
  filesRoot = '$stageFilesRoot';
  try { return generate(); } finally { filesRoot = prior; }
 }
 function inputRef(p){return /^[a-z]:\\/i.test(p)?p:{raw:`(Join-Path ${filesRoot} ${ps(p)})`}}
 function requiredFiles(s,apps){let a=[];const add=(path,purpose)=>a.push({path,purpose});if(s.moduleSource==='local')add(s.modulePath,'Local module');if(selected(s,apps).some(x=>x.Id==='Microsoft365Apps')&&s.officeMode==='xml')add(s.officeXmlPath,'Office configuration');if(s.wifi&&s.wifiMode==='xml')add(s.wifiPath,'Wi-Fi profile');s.certificates.forEach(x=>add(x.path,'Public certificate'));orderedFileOperations(s).filter(x=>x.action==='Copy').forEach(x=>add(x.source,'File to copy'));if(s.associationXml)add(s.associationXml,'Default associations XML');if(s.startEnabled&&s.startMode==='json')add(s.startJson,'Start pins JSON');return a;}
 function pinValue(rows){return {raw:'@('+rows.map(r=>'@{ '+r.kind+' = '+ps(r.value)+' }').join(', ')+')'}}
 function validateExtra(s,apps){const e=[],add=(step,message,compatibility)=>e.push(compatibility?{step,message,compatibility}:{step,message}),chosen=selected(s,apps),office=chosen.some(app=>app.Id==='Microsoft365Apps');
  for(const dotnet of chosen.filter(app=>isRuntimeApp(app.Id))){
   const channels=supportedDotNetChannels(dotnet),value=s.appOptions[dotnet.Id]?.channel;
   const requested=typeof value==='string'?value.split('+'):[];
   const unique=requested.length>0&&requested.length===new Set(requested).size;
   // Known channels may expire between saving and opening a project. A
   // retired channel can be edited but still blocks script generation.
   const known=unique&&requested.every(channel=>dotnet.Channels.includes(channel)||['8.0','9.0','10.0','11.0'].includes(channel));
   if(!unique||!requested.every(channel=>channels.includes(channel)))add(1,channels.length
    ? dotnet.DisplayName+': .NET '+value+' is unavailable. Choose a supported channel ('+channels.join(', ')+').'
    : 'No .NET channel in this version of OSDStage is still supported.',known?'runtime':null);
  }
  if(office&&s.officeMode!=='xml'){
   const legacy=officeLegacyOptions(s);
   if(legacy.length)add(1,officeLegacyMessage(legacy),'office');
   if(s.officeShared&&s.officeDevice)add(1,'Office: shared computer and device-based licensing cannot be combined.');
   if(!s.officeLanguages.length||s.officeLanguages.some(id=>!officeLanguageIds.has(id)))add(1,'Choose at least one valid Office language.');
   if(s.officeExclude.some(id=>!OFFICE_EXCLUDED_APPS.includes(id)))add(1,'Choose supported Office apps.');
  }
  if(s.mode==='offline'){
   if(s.moduleSource!=='local')add(0,'Offline target: choose a local module and supply the entire module folder.');
   if(s.updates||list(s.capabilitiesAdd).length)add(2,'Offline target: turn off Windows Update and capability downloads.');
   if(office&&s.officeMode==='manual'&&s.officeLanguages.some(l=>!/^[a-z]{2,3}-[a-z0-9]{2,4}$/.test(l)))add(1,'OSDStage cannot verify offline cache compatibility for three-part Office language codes. Use an online target for these languages.');
  }
  for(const f of requiredFiles(s,apps))if(!inputPath(f.path))add(3,f.purpose+': use Files\\filename or an absolute local drive path, without traversal.');
  s.services.forEach((r,i)=>{if(!r.startup&&!r.state)add(3,`Service ${i+1}: choose startup type or state.`);if(r.state&&!['Running','Stopped'].includes(r.state))add(3,'Invalid service state.');if(r.timeout!==undefined&&(!Number.isInteger(r.timeout)||r.timeout<1||r.timeout>300))add(3,'Service timeout must be 1–300 seconds.');if(r.startup==='Disabled'&&r.state==='Running')add(3,'A disabled service cannot be requested to run.');});
  if(s.fileOperations.length&&(s.files.length||s.directories.length))add(3,'Use either ordered file operations or legacy files/folders, not both.');
  for(const [i,r] of orderedFileOperations(s).entries()){
   const prefix='File operation '+(i+1)+': ',folder=String(r.action).endsWith('Folder');
   if(!['Copy','Content','RemoveFile','CreateFolder','RemoveFolder'].includes(r.action)||!targetPath(r.path)||(!folder&&typeof r.path==='string'&&/[\\/]$/.test(r.path)))add(3,prefix+'Choose an action and a valid absolute destination path.');
   if(r.action==='Copy'&&!inputPath(r.source))add(3,prefix+'Supply a valid source file path.');
   if(r.force!==undefined&&typeof r.force!=='boolean'||r.recurse!==undefined&&typeof r.recurse!=='boolean')add(3,prefix+'Invalid file operation options.');
   if(r.action==='Content'){
    if(!['UTF8','UTF8BOM','Unicode','ASCII'].includes(r.encoding)||typeof r.content!=='string'||malformedUnicode.test(r.content))add(3,prefix+'Choose a supported encoding and valid text content.');
    else if(r.encoding==='ASCII'&&/[^\x00-\x7F]/.test(r.content))add(3,prefix+'ASCII content must contain only ASCII characters.');
    else {const bytes=r.encoding==='Unicode'?2*r.content.length+2:r.encoding==='ASCII'?r.content.length:new TextEncoder().encode(r.content).length+(r.encoding==='UTF8BOM'?3:0);if(bytes>16*1024*1024)add(3,prefix+'File content exceeds 16 MiB.');}
   }
  }
  if(Number(!!s.associationXml)+Number(!!s.associationInlineXml)+Number(!!s.associations.length)>1)add(3,'Choose only one default associations source.');
  if(s.associationXml&&!/\.xml$/i.test(s.associationXml))add(3,'Supply a default-associations .xml file.');
  if(s.associationInlineXml||s.associations.length)try{validateAssociationRows(associationRows(s));}catch(error){add(3,error.message);}
  if(s.startEnabled){
   if(!['pins','json','inline'].includes(s.startMode))add(3,'Choose a supported Start layout source.');
   else {
    if(s.startMode==='json'&&!/\.json$/i.test(s.startJson))add(3,'Supply a Start layout .json file.');
    try{if(s.startMode!=='json')validatePins(startPinRows(s));startApplyOnce(s);}catch(error){add(3,'Start menu: '+error.message);}
   }
  }
  if(s.taskbarEnabled)try{validateTaskbarMode(s);validatePins(s.taskbarPins);}catch(error){add(3,'Taskbar: '+error.message);}
  if(s.inboxEnabled&&s.inboxMode==='custom'&&!list(s.inboxRemove).length)add(2,'Enter at least one inbox app package name to remove.');
  if(!['','all','include','exclude'].includes(s.driverClassMode))add(2,'Choose a supported driver selection.');
  if(driverClassList(s.driverClasses).some(x=>!validDriverClass(x)))add(2,'Enter exact WUA driver class names, one per line, without wildcards.');
  if(s.drivers&&['include','exclude'].includes(driverClassMode(s))&&!driverClassList(s.driverClasses).length)add(2,'Select at least one driver class.');
  if(s.driverClassMode==='all'&&driverClassList(s.driverClasses).length)add(2,'All driver classes must not have a class filter.');
  if(!s.drivers&&['include','exclude'].includes(s.driverClassMode))add(2,'Driver class filtering requires Include drivers.');
  if(s.drivers===false&&s.driverClasses.trim())add(2,'Driver class filtering requires Include drivers.');
  for(const {key,path,label,file} of outputFolders){
   const raw=s[key]??'';
   if(typeof raw!=='string'){add(4,label+': enter a folder path.');continue;}
   const directory=!!raw.trim(),folder=directory?folderPath(raw):'';
   const output=directory?folder.replace(/\\$/,'')+'\\'+file:s[path];
   const issue=message=>e.push({step:4,field:directory?key:path,message});
   if(!directory){
    if(output&&(!targetPath(output)||output.endsWith('\\')))issue((key==='logDirectory'?'Log file':'Result file')+': enter an absolute path including a file name.');
   }else if(!folder||/^[a-z]:$/i.test(folder)||!targetPath(output)){
    issue(label+': enter an absolute folder on the deployed PC, such as %ProgramData%\\Deployment.');
   }else if(/\.(?:log|json|html?)$/i.test(folder)){
    issue(label+': enter a folder without a file name. OSDStage uses '+file+'.');
   }
   if(s.cleanup==='OnSuccess'&&/^(?:(?:[a-z]:|%SystemDrive%)\\Windows|%SystemRoot%|%windir%)\\Temp\\OSDStage(?:\\|$)/i.test(output)){
    issue(label+': choose a persistent location outside the OSDStage cleanup folder.');
   }
  }
  if(list(s.appendPath).some(x=>!validEnvironmentPath(x)))add(3,'PATH entries must be absolute drive/UNC paths or percent-variable references, without quotes or semicolons.');
  return e;
 }
 function targetPath(p,pin=false){if(typeof p!=='string'||p!==p.trim()||/[\x00-\x1f<>"|*?]/.test(p))return false;const match=p.match(pin?/^(?:[a-z]:\\|%(?:ProgramData|ProgramFiles|ProgramFiles\(x86\)|SystemRoot|windir|ALLUSERSPROFILE|APPDATA|LOCALAPPDATA)%\\)(.+)$/i:/^(?:[a-z]:\\|%(?:SystemDrive|ProgramData|ProgramFiles|ProgramFiles\(x86\)|SystemRoot|windir)%\\)(.+)$/i);if(!match)return false;return !/[:%]/.test(match[1])&&match[1].replace(/\\$/,'').split('\\').every(x=>x&&!/[. ]$/.test(x)&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x));}
 function extraCommands(s,push){
  if(list(s.appendPath).length)push('Add-OSDStageEnvironmentVariable',{AppendPath:list(s.appendPath)});
  for(const r of orderedFileOperations(s)){
   if(r.action==='CreateFolder'||r.action==='RemoveFolder')push('Add-OSDStageDirectory',{Path:[r.path],...(r.action==='RemoveFolder'?{Remove:true,Recurse:!!r.recurse}:{}),Force:!!r.force});
   else push('Add-OSDStageFile',{...(r.action==='Copy'?{SourcePath:inputRef(r.source),DestinationPath:r.path}:r.action==='RemoveFile'?{Path:r.path,Remove:true}:{Path:r.path,Content:r.content,Encoding:r.encoding}),Force:!!r.force});
  }
  if(s.associationXml)push('Add-OSDStageDefaultAssociation',{XmlPath:inputRef(s.associationXml)});else associationRows(s).forEach(r=>push('Add-OSDStageDefaultAssociation',{Identifier:list(r.identifiers),ProgId:r.progId,AppName:r.appName}));
  if(s.startEnabled){
   const applyOnce=startApplyOnce(s), external=s.startMode==='json';
   push('Add-OSDStageStartPins',{...(external?{JsonPath:inputRef(s.startJson)}:{Pins:pinValue(startPinRows(s))}),...(applyOnce===false||(external&&applyOnce===true)?{ApplyOnce:applyOnce}:{})});
  }
  if(s.taskbarEnabled){
   validateTaskbarMode(s);
   push('Add-OSDStageTaskbarPins',{Pins:pinValue(s.taskbarPins)});
  }
  if(s.inboxEnabled)push('Add-OSDStageWindowsInboxCleanup',{...(s.inboxMode==='custom'?{Remove:list(s.inboxRemove)}:{Preset:'Tested13'}),DiagnoseOnly:s.inboxDiagnose});
 }
 function validateImportExtra(d,raw){
  validateTaskbarMode(d);
  if(raw.schemaVersion===1){d.dotnetRuntime=d.dotnetType==='Runtime';d.dotnetDesktop=d.dotnetType==='Desktop';}
  const shapes={files:{action:'string',path:'string',source:'string',content:'string',encoding:'string',force:'boolean'},directories:{action:'string',path:'string',recurse:'boolean',force:'boolean'},fileOperations:{action:'string',path:'string',source:'string',content:'string',encoding:'string',force:'boolean',recurse:'boolean'},associations:{identifiers:'string',progId:'string',appName:'string'},startPins:{kind:'string',value:'string'},taskbarPins:{kind:'string',value:'string'}};
  for(const [k,shape]of Object.entries(shapes))for(const row of d[k])if(!row||Object.entries(shape).some(([f,t])=>typeof row[f]!==t)||Object.keys(row).some(f=>!own(shape,f)))throw Error('Malformed '+k+' entry.');
  for(const r of d.variables){if(r.action===undefined)r.action='Set';if(!['Set','Remove'].includes(r.action))throw Error('Invalid variable action.');}
  for(const r of d.services){if(r.state===undefined)r.state='';if(r.timeout===undefined)r.timeout=30;if(typeof r.state!=='string'||typeof r.timeout!=='number')throw Error('Invalid service options.');}
  for(const k of ['officeLanguages','officeExtraLanguages'])d[k]=d[k].map(x=>x.toLowerCase());
  if(!['preset','custom'].includes(d.inboxMode)||!['pins','json','inline'].includes(d.startMode)||!['auto','once','recurring'].includes(d.startApplyMode)||!['','all','include','exclude'].includes(d.driverClassMode))throw Error('Unsupported settings mode.');
 }
 function review(s,apps){try{return commands(s,apps,'stage').map(c=>({title:c.name.replace(/^Add-OSDStage/,'')||'Repository packages',details:Object.entries(c.params).map(([k,v])=>`${k}: ${k==='Password'?'Not displayed':v&&typeof v==='object'&&!Array.isArray(v)?(k==='ConfigurationXml'?officeDescription(s):value(v)):Array.isArray(v)?v.join(', '):v}`).join(' · ')}));}catch{return [{title:'Incomplete selections',details:'Resolve the validation messages before generating code.'}]}}
 function officeDescription(s){return s.officeXmlPath;}
 function packageFiles(s,apps){const files={
  'Prepare-OSDStage.ps1':'\uFEFF'+generate(s,apps,'prepare'),
  'Stage-OSDStage.ps1':'\uFEFF'+generate(s,apps,'stage'),
  'OSDStage-builder-settings.json':JSON.stringify(withoutWifiPassword(s),null,2),
  'Files/README.txt':'Place your own referenced files here. They are NOT included in this download.\r\nA local OSDStage module must include its full folder, not only the .psd1 manifest.\r\n',
  'README.txt':`OSDStage deployment scripts\r\n\r\n1. Extract this ZIP. Add your required files listed below.\r\n2. Prepare-OSDStage.ps1 runs on full Windows with the cache USB attached. ${s.mode==='online'?'Preparation is optional; apps can be acquired during deployment.':'Preparation is required for an offline target.'}\r\n3. Keep Scripts and Files together. Run Stage-OSDStage.ps1 from WinPE after OSDCloud, before first boot.\r\n4. The script returns to your launcher; FinalAction ${s.final} is handled after deployment.\r\n\r\nUser-supplied files (NOT included):\r\n${requiredFiles(s,apps).map(f=>f.path+' — '+f.purpose).join('\r\n')||'None.'}\r\n\r\nOffice designer selections use the native OSDStage cmdlet parameters. Supply your own XML file for advanced Office configuration.\r\nOffline readiness is validated by OSDStage; custom installers can still have their own network dependencies.\r\nThe preview targets x64 Windows. Test the chosen options on one device first.\r\n`};return files;}

 const zoomDeprecated=new Set(['enablesilentautoupdate','alwayschecklatestversion','zoomautoupdate','setupdatingchannel']);
 function parseZoomSettings(raw){
  if(typeof raw!=='string')throw Error('Enter a JSON object.');
  if(!raw.trim())return {};
  let obj;
  try{obj=JSON.parse(raw);}catch{throw Error('Invalid JSON. Use double quotes around setting names and string values.');}
  if(!obj||Array.isArray(obj)||typeof obj!=='object')throw Error('Enter a JSON object, not an array or a single value.');
  const seen=new Set();
  for(const match of raw.matchAll(/"(?:\\.|[^"\\])*"/g)){
   if(!/^\s*:/.test(raw.slice(match.index+match[0].length)))continue;
   const key=JSON.parse(match[0]).toLowerCase();
   if(seen.has(key))throw Error('Duplicate setting names are not allowed.');
   seen.add(key);
  }
  for(const [key,value] of Object.entries(obj)){
   if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(key))throw Error('Setting names must start with a letter and contain only letters, digits or underscores.');
   if(zoomDeprecated.has(key.toLowerCase()))throw Error('Obsolete Zoom update setting: '+key+'.');
   if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('Numeric values must be safe integers.');
   if(!['string','number','boolean'].includes(typeof value))throw Error('Values must be strings, Booleans or integers.');
   if(typeof value==='string'&&(!value.trim()||/[\x00-\x1f\x7f";]/.test(value)||value.endsWith('\\')))throw Error('String values must not be empty or contain quotes, semicolons, control characters or a trailing backslash.');
  }
  return obj;
 }
 function zoomOptionError(key,value){
  try{
   if(key==='sso'){
    if(typeof value!=='string'||value&&!/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value))throw Error('Enter a Zoom vanity host without a scheme, path, spaces or quotes.');
   }else if(key==='config'||key==='recommend')parseZoomSettings(value);
   return '';
  }catch(error){return error.message;}
 }
 const webexManagedMsi=new Set(['ALLUSERS','ACCEPT_EULA','AUTOSTART_WITH_WINDOWS','PREVENT_PRELOGIN_UPDATES','ENABLEOUTLOOKINTEGRATION','DEFAULT_THEME','EMAIL']);
 function webexOptionError(key,value){
  if(typeof value!=='string')return 'Enter a text value.';
  if(key==='email'&&value&&!['$userprincipalname','$mail','$samaccountname'].includes(value.toLowerCase()))return 'Use a Cisco sign-in placeholder instead of a fixed email address.';
  if(key==='msi'){
   const seen=new Set();
   for(const line of value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
    const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(line);
    if(!match)return 'Enter one non-empty NAME=VALUE pair per line.';
    const name=match[1].toUpperCase();
    if(webexManagedMsi.has(name))return 'Use the dedicated Webex setting for '+name+'.';
    if(seen.has(name))return 'Duplicate MSI property: '+name+'.';
    if(/[\x00-\x1f"']/.test(match[2])||match[2].includes(String.fromCharCode(96)))return 'MSI values must not contain quotes, backticks or control characters.';
    seen.add(name);
   }
  }
  return '';
 }
 function optionParams(s,id,phase){const out={};for(const d of APP_OPTIONS[id]||[]){const name=d[phase];let v=s.appOptions[id][d.key];if(!name||v==='')continue;if(d.key==='outlook')v=v==='Enabled';if(d.kind==='lines')v=v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(d.kind==='json'){const obj=id==='ZoomWorkplace'?parseZoomSettings(v):JSON.parse(v);if(id==='ZoomWorkplace'&&!Object.keys(obj).length)continue;v={raw:'@{ '+Object.entries(obj).map(([k,v])=>ps(k)+' = '+(typeof v==='boolean'?'$'+v:typeof v==='number'?v:ps(v))).join('; ')+' }'};}out[name]=v;}return out;}
 function validateOptions(s,apps){const errors=[];for(const a of selected(s,apps))for(const d of APP_OPTIONS[a.Id]||[]){const v=s.appOptions[a.Id]?.[d.key];if((a.Id==='ZoomWorkplace'&&['sso','config','recommend'].includes(d.key))||(a.Id==='CiscoWebex'&&['email','msi'].includes(d.key))){const message=a.Id==='ZoomWorkplace'?zoomOptionError(d.key,v):webexOptionError(d.key,v);if(message)errors.push({step:1,message:a.DisplayName+': '+d.label+' — '+message});continue;}let bad=typeof v!==typeof d.default;if(d.values&&!d.values.includes(v))bad=true;if(d.kind==='number'&&(!Number.isInteger(v)||v<1||v>120))bad=true;if(d.kind==='url'&&v){try{url(v)}catch{bad=true}}if(d.kind==='json'&&v){try{const obj=JSON.parse(v);if(!obj||Array.isArray(obj)||typeof obj!=='object'||Object.entries(obj).some(([k,v])=>!k.trim()||!['string','number','boolean'].includes(typeof v)||typeof v==='number'&&!Number.isFinite(v)))bad=true}catch{bad=true}}if(bad)errors.push({step:1,message:a.DisplayName+': invalid '+d.label+'.'});}return errors;}
 const appDocumentation={"Microsoft365Apps":"microsoft-365-apps.md","MicrosoftTeams":"microsoft-teams.md","AdobeAcrobatUnified":"adobe-acrobat.md","GoogleChromeEnterprise":"google-chrome.md","MozillaFirefoxEnterprise":"mozilla-firefox.md","CiscoWebex":"cisco-webex.md","ZoomWorkplace":"zoom-workplace.md","7Zip":"7zip.md","VisualStudioCode":"visual-studio-code.md","VisualCRedist":"runtime-prerequisites.md","DotNetRuntime":"runtime-prerequisites.md","DotNetStandaloneRuntime":"runtime-prerequisites.md","DotNetDesktopRuntime":"runtime-prerequisites.md","MicrosoftCompanyPortal":"microsoft-company-portal.md","CMTraceOpen":"cmtrace-open.md"};
 function componentGuide(file){return '../components/'+file.replace(/\.md$/,'.html');}
 function appDocumentationUrl(id,repository=false){
  if(repository)return componentGuide('repository.md');
  return own(appDocumentation,id)?componentGuide(appDocumentation[id]):'../guides.html#apps';
 }
 return {outputFolders,isLegacyGallery,compactDefaults,appVersionParameters,requiredModuleParameters,moduleCompatibilityIssue,moduleCompatibilityChecks,normalizeRuntimeSelection,isRuntimeApp,isPrerequisiteApp,componentGuide,appDocumentationUrl,zoomOptionError,webexOptionError,orderedFileOperations,parseStartJson,validatePins,parseAssociationXml,validateAssociationRows,knownDriverClasses,driverClassList,driverClassMode,validDriverClass,validEnvironmentPath,resolveRegistryTarget,registryPresets,registryPresetTarget,registryPresetFor,commandComment,hasInlineWifiPassword,wifiPasswordPrompt,validWifiPassword,withoutWifiPassword,withDeploymentFiles,renderScript,renderDeployment,deploymentSetup,deploymentConfiguration,importModule,line,inputRef,APP_OPTIONS,LANGUAGES,officeLegacyOptions,requiredFiles,packageFiles,review,defaults,ps,list,url,parseCatalog,manifest,selected,repos,configCount,validate,generate,commands,importSettings,supportedDotNetChannels};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=BuilderCore;
