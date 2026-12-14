/* Website-only component definitions and generation. No deployment runtime code. */
const BuilderComponents=(()=>{
 const C=typeof BuilderCore!=='undefined'?BuilderCore:require('./core.js');
 // Keep the original module preset frozen for previously saved deployments.
 const tested13=Object.freeze(["Microsoft.MicrosoftSolitaireCollection","Microsoft.BingWeather","Microsoft.BingNews","Microsoft.BingSearch","Microsoft.Xbox.TCUI","Microsoft.XboxGamingOverlay","Microsoft.XboxIdentityProvider","Microsoft.XboxSpeechToTextOverlay","Microsoft.MicrosoftOfficeHub","Microsoft.OutlookForWindows","Microsoft.WindowsAlarms","Microsoft.WindowsTerminal","Microsoft.GamingApp"]);
 const validInboxPackage=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)&&!value.includes('..');
 const validFeatureName=value=>typeof value==='string'&&value.length<=256&&/^[A-Za-z0-9_.~:-]+$/.test(value);
 const validCapabilityName=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._~-]{0,255}$/.test(value)&&value.includes('~');
 function parseNameList(value){
  const seen=new Set(),result=[];
  for(const name of String(value??'').split(/[\s,;]+/).filter(Boolean)){
   const key=name.toLowerCase();
   if(!seen.has(key)){seen.add(key);result.push(name);}
  }
  return result;
 }
 const parseInboxPackages=parseNameList;
 function inboxPackages(input){
  return input.inboxMode==='preset'||input.inboxMode===undefined?[...tested13]:parseInboxPackages(input.inboxRemove);
 }
 const definitions={
  wifi:{documentation:'wifi-staging.md',title:'Wi-Fi profiles',icon:'wifi',catalogId:'WiFiProfiles',description:'Configure Wi-Fi profiles before OOBE.',keys:['wifi','wifiMode','wifiPath','wifiSSID','wifiSecurity','wifiConnection','wifiHidden','wifiProfileName','wifiPasswordMode','wifiPassword']},
  registry:{documentation:'registry-staging.md',title:'Registry',icon:'registry',catalogId:'RegistrySettings',description:'Create registry keys and configure registry values.',keys:['registry']},
  certificates:{documentation:'certificate-staging.md',title:'Certificates',icon:'certificates',catalogId:'Certificates',repositoryType:'Certificate',description:'Stage certificate packages from your own catalog.',keys:['repositoryIds','repositorySkipRefresh']},
  variables:{documentation:'environment-variables.md',title:'Environment variables',icon:'variables',catalogId:'EnvironmentVariables',description:'Set machine variables or append directories to PATH.',keys:['variables','appendPath']},
  filesystem:{documentation:'file-system.md',title:'Files & folders',icon:'filesystem',catalogId:'FileSystem',description:'Copy or write files. Create or remove folders.',keys:['files','directories']},
  services:{documentation:'services.md',title:'Services',icon:'services',catalogId:'Services',description:'Choose service startup types and running states.',keys:['services']},
  desktop:{documentation:'desktop-settings.md',title:'Start & taskbar',icon:'desktop',catalogId:'DesktopSettings',description:'Set your Start menu and taskbar pins.',keys:['startEnabled','startMode','startJson','startPins','taskbarEnabled','taskbarPins']},
  associations:{documentation:'default-associations.md',title:'Default associations',icon:'associations',catalogId:'DefaultAssociations',description:'Associate file types and protocols with your apps.',keys:['associations','associationXml']},
  features:{documentation:'windows-features.md',title:'Windows Optional Features',icon:'windowsfeatures',catalogId:'WindowsFeatures',description:'Enable or disable optional Windows features.',keys:['featuresEnable','featuresDisable']},
  capabilities:{documentation:'windows-capabilities.md',title:'Windows Capabilities',icon:'capabilities',catalogId:'WindowsCapabilities',description:'Add or remove Windows capabilities (Features on Demand).',keys:['capabilitiesAdd','capabilitiesRemove']},
  inbox:{documentation:'windows-inbox-cleanup.md',title:'Windows Inbox App Cleanup',icon:'inboxcleanup',catalogId:'WindowsInboxCleanup',description:'Remove selected inbox apps before OOBE.',keys:['inboxEnabled','inboxMode','inboxRemove','inboxDiagnose']},
  updates:{documentation:'windows-update.md',title:'Windows Update',icon:'windowsupdate',catalogId:'WindowsUpdate',description:'Install updates, include drivers or run a scan only.',keys:['updates','drivers','driverClasses','scanOnly','updateTimeout']},
  fonts:{documentation:'repository.md',title:'Fonts',icon:'fonts',repositoryType:'Font',description:'Stage font packages from your own catalog.',keys:['repositoryIds','repositorySkipRefresh']},
  drivers:{documentation:'driver-packages.md',title:'Driver packages',icon:'drivers',repositoryType:'Driver',description:'Stage driver packages from your own catalog.',keys:['repositoryIds','repositorySkipRefresh']},
  scripts:{documentation:'repository.md',title:'Scripts',icon:'script',repositoryType:'Script',description:'Stage script packages from your own catalog.',keys:['repositoryIds','repositorySkipRefresh']}
 };
 function state(type,input){
  if(!Object.hasOwn(definitions,type))throw Error('Unknown configuration builder.');
  const s={...C.defaults(),repositoryIds:'',repositorySkipRefresh:false};
  for(const k of definitions[type].keys)if(Object.hasOwn(input,k))s[k]=input[k];
  if(type==='wifi'){s.wifi=true;if(!C.hasInlineWifiPassword(s))delete s.wifiPassword;}if(type==='updates')s.updates=true;if(type==='inbox'){s.inboxEnabled=true;if(s.inboxMode==='custom')s.inboxRemove=parseInboxPackages(s.inboxRemove).join('\n');}
  if(type==='features'||type==='capabilities')for(const key of definitions[type].keys)s[key]=parseNameList(s[key]).join('\n');
  if(isRepository(type,s)){s.baseOnly=true;s.certificates=[];}
  return s;
 }
 function documentationUrl(type){return Object.hasOwn(definitions,type)?'https://github.com/roryvossepoel/OSDStage/blob/main/docs/'+definitions[type].documentation:'';}
 function isRepository(type,s){return !!definitions[type]?.repositoryType;}
 function validate(type,input){
  const s=state(type,input),e=C.validate(s,[]).map(x=>x.message==='Select at least one app, update or setting.'?{step:3,message:'Add at least one configuration item.'}:x);
  const add=message=>e.push({step:3,message});
  if(isRepository(type,s)){
   const ids=C.list(s.repositoryIds);
   if(!ids.length||ids.some(id=>!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)))add('Enter package IDs from your catalog, one per line (letters, numbers, dots, underscores and hyphens).');
   if(new Set(ids.map(id=>id.toLowerCase())).size!==ids.length)add('Each repository package ID must be unique.');
  }
  if(s.variables.some(r=>!['Set','Remove'].includes(r.action)))add('Choose Set or Remove for each variable.');
  if(s.startEnabled&&!['pins','json'].includes(s.startMode))add('Choose a Start JSON file or individual pins.');
  if(s.startEnabled&&s.startMode==='json'&&!s.startJson.toLowerCase().endsWith('.json'))add('Supply a Start layout .json file.');
  if(s.associationXml&&!s.associationXml.toLowerCase().endsWith('.xml'))add('Supply a default-associations .xml file.');
  if(type==='features'){
   const names=[...parseNameList(s.featuresEnable),...parseNameList(s.featuresDisable)];
   if(names.some(name=>name.length>256))add('Windows feature names must not exceed 256 characters.');
  }
  if(type==='capabilities'){
   const names=[...parseNameList(s.capabilitiesAdd),...parseNameList(s.capabilitiesRemove)];
   if(names.some(name=>!validCapabilityName(name)))add('Use exact Windows capability names from Get-WindowsCapability, one per line.');
   if(names.length>2048)add('Specify at most 2048 Windows capability operations.');
  }
  if(s.inboxEnabled){
   if(!['preset','custom'].includes(s.inboxMode))add('Invalid cleanup selection.');
   if(s.inboxMode==='custom'){
    const invalid=inboxPackages(s).filter(name=>!validInboxPackage(name));
    if(invalid.length)add('Invalid package names: '+invalid.join(', '));
   }
  }
  return e;
 }
 function commands(type,input){
  const s=state(type,input);
  if(!isRepository(type,s))return C.commands(s,[],'stage');
  const ids=C.list(s.repositoryIds),names={fonts:'Add-OSDStageFont',drivers:'Add-OSDStageDriver',certificates:'Add-OSDStageCertificate'};
  return [{name:'Test-OSDStageRepositoryAvailability',params:{Name:ids,ThrowOnFailure:true}},
   ...(type==='scripts'?[{name:'Add-OSDStage',params:{Name:ids,SkipCacheRefresh:s.repositorySkipRefresh}}]:ids.map(Id=>({name:names[type],params:{Id,SkipCacheRefresh:s.repositorySkipRefresh}})))].map(command=>({...command,dest:true}));
 }
 function generate(type,input,{compact=false,windowsPath=''}={}){
  const s=state(type,input),errors=validate(type,input);if(errors.length)throw Error(errors.map(x=>x.message).join('\n'));const a=[];
  if(type==='wifi'&&C.wifiPasswordPrompt(s))a.push("$wifiPassword = Read-Host 'Wi-Fi password' -AsSecureString");
  a.push(...commands(type,input).map(c=>C.line(c,windowsPath,compact)));return a.join('\r\n')+'\r\n';
 }
 return {definitions,state,validate,generate,commands,isRepository,documentationUrl,parseNameList,validFeatureName,validCapabilityName,parseInboxPackages,validInboxPackage,inboxPackages};
})();if(typeof module!=='undefined'&&module.exports)module.exports=BuilderComponents;
