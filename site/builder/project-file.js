// A project describes editable choices only. Never accept scripts, catalog snapshots,
// credentials or a grant to use the registry fallback from a project file.
const DeploymentProject = (() => {
  'use strict';
  const C=BuilderCore, S=BuilderScopes, B=BuilderComponents, D=Deployment;
  const format='OSDStageProject', maxBytes=5*1024*1024;
  // Formats 2 and 3 share one fixed set of fields. Only format 3 records
  // package versions and hashes. Keep these contracts independent of the UI.
  const formats=new Map([[1,upgradeV1],[2,readV2],[3,readV3]]);
  const baseFields=['moduleSource','moduleVersion','modulePath','cache','windowsPath','final','cleanup',
    'preventSleep','logDirectory','resultDirectory','logPath','resultPath'];
  // Older projects have no action. Keep the original file shape for the default.
  const actionField='repositoryArchitectureMismatchAction';
  const officeFields=['officeMode','officeFallback','officeXmlPath','officeVersion','officeRemoveMsi','officeAcceptEula',
    'officeFileFormat','officeExtraLanguages','officeDevice','officeUpdates','officeArchitecture','officeAddonLanguage',
    'officeChannel','officeProduct','officeLanguages','officeShared','officeVisio','officeProject','officeExclude'];
  const appFields=selected=>['selected','repoSelected','appOptions',
    ...(selected.includes('Microsoft365Apps')?officeFields:[]),
    ...(selected.includes('MozillaFirefoxEnterprise')?['firefoxChannel','firefoxLanguage']:[])];
  // A new control must not silently change the meaning of an existing file.
  // Keep the reader for each released format and migrate new options explicitly.
  const componentFields={
    wifi:['wifi','wifiMode','wifiPath','wifiSSID','wifiSecurity','wifiConnection','wifiHidden','wifiProfileName','wifiPasswordMode'],
    'fast-startup':['registry'],'windows-sso':['registry'],'first-sign-in':['registry'],
    'verbose-status':['registry'],'long-paths':['registry'],
    'oobe-updates':['registry'],'start-recommendations':['registry'],registry:['registry'],
    variables:['variables','appendPath'],path:['appendPath'],services:['services'],
    files:['fileOperations'],folders:['fileOperations'],
    startmenu:['startEnabled','startMode','startApplyMode','startJson','startInlineJson','startPins'],
    taskbar:['taskbarEnabled','taskbarPinMode','taskbarPins'],
    associations:['associations','associationXml','associationInlineXml'],
    features:['featuresEnable','featuresDisable'],capabilities:['capabilitiesAdd','capabilitiesRemove'],
    inbox:['inboxEnabled','inboxMode','inboxRemove','inboxDiagnose'],
    updates:['updates','drivers','driverClasses','driverClassMode','scanOnly','updateTimeout'],
    certificates:['repositoryIds'],wallpaper:['repositoryIds'],lockscreen:['repositoryIds'],
    fonts:['repositoryIds'],drivers:['repositoryIds'],scripts:['repositoryIds']
  };
  const optionFields={
    Microsoft365Apps:[],MicrosoftTeams:['architecture','addin'],
    AdobeAcrobatUnified:['architecture'],GoogleChromeEnterprise:['architecture'],MozillaFirefoxEnterprise:['architecture'],
    CiscoWebex:['architecture','autoStart','eula','preventUpdates','outlook','theme','email','msi'],
    ZoomWorkplace:['architecture','shortcut','sso','config','recommend'],
    '7Zip':['architecture'],VisualStudioCode:['architecture'],VisualCRedist:['architecture'],
    DotNetStandaloneRuntime:['architecture','channel'],DotNetDesktopRuntime:['architecture','channel'],
    MicrosoftCompanyPortal:['architecture'],CMTraceOpen:['architecture','updates']
  };
  const pick=(data,keys)=>Object.fromEntries(keys.map(k=>[k,data[k]]));
  const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const same=(a,b)=>a.length===b.length&&a.every(key=>b.includes(key));
  const defaults=C.defaults();
  const validID=id=>typeof id==='string'&&/^[a-z0-9][a-z0-9._-]{0,179}$/i.test(id)&&!id.includes('..');
  const validName=name=>typeof name==='string'&&name.length<=80&&name.trim()===name&&!!name&&
    !/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name)&&!/[. ]$/.test(name);
  function requireValue(value,message='Invalid project data. No changes were applied.'){
    if(!value)throw Error(message);
  }
  function shape(data,names,where){
    requireValue(object(data)&&same(Object.keys(data),names),'Missing or unsupported fields in '+where+'.');
  }
  function parse(text){
    requireValue(typeof text==='string'&&new TextEncoder().encode(text).length<=maxBytes,'Choose a project file up to 5 MiB.');
    let data;
    try{data=JSON.parse(text.replace(/^\uFEFF/,''));}
    catch{throw Error('Choose a valid .osdstage.json project. PowerShell scripts cannot be opened as projects.');}
    // Detect duplicates before JSON.parse's last-value rule can affect the deployment.
    const levels=[];
    for(const token of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}\[\]]/gs)){
      const t=token[0];
      if(t==='{'||t==='['){
        requireValue(levels.length<16,'Too many nested objects in this project.');
        levels.push(t==='{'?new Set():null);
      }else if(t==='}'||t===']')levels.pop();
      else if(t.endsWith(':')){
        const key=JSON.parse(t.slice(0,-1)),keys=levels.at(-1);
        requireValue(keys&&!keys.has(key)&&!['__proto__','constructor','prototype'].includes(key),'Duplicate or reserved project field.');
        keys.add(key);
      }
    }
    requireValue(object(data)&&data.format===format,'Choose an OSDStage deployment project, not a catalog or manifest.');
    requireValue(formats.has(data.schemaVersion),
      data.schemaVersion>3?'This project needs a newer Builder. Your current project is unchanged.':'Unsupported project format.');
    requireValue(validName(data.name),'Use a project name of 1 to 80 characters without file path symbols.');
    if(Object.hasOwn(data,'exportedAt')){
      requireValue(typeof data.exportedAt==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(data.exportedAt)&&Number.isFinite(Date.parse(data.exportedAt)));
      delete data.exportedAt;
    }
    return data;
  }

  function appSettings(input){
    const s=S.appState(input);
    return {...pick(s,appFields(s.selected)),
      appOptions:Object.fromEntries(s.selected.map(id=>[id,s.appOptions[id]]))};
  }
  function singleApp(input,id){
    return S.appState({...input,selected:[id],source:'builtin',repoSelected:[],repoItems:[]});
  }
  function validateApps(data){
    requireValue(object(data)&&Array.isArray(data.selected)&&Array.isArray(data.repoSelected));
    shape(data,appFields(data.selected),'application settings');
    const {selected,repoSelected,appOptions}=data;
    requireValue(selected.length+repoSelected.length>0&&repoSelected.length<=500&&selected.length<=Object.keys(defaults.appOptions).length);
    for(const ids of [selected,repoSelected]){
      requireValue(ids.every(validID)&&new Set(ids.map(id=>id.toLowerCase())).size===ids.length,'Duplicate or invalid application IDs.');
    }
    shape(appOptions,selected,'application options');
    for(const id of selected){
      // Only accept IDs with a known option schema. The old combined .NET
      // selector was never a project component and would expand implicitly.
      requireValue(Object.hasOwn(optionFields,id)&&Object.hasOwn(defaults.appOptions,id),'Unrecognized application in this project.');
      shape(appOptions[id],optionFields[id],id);
    }
    const s=S.appState(C.importSettings({schemaVersion:2,...data},APPS));
    // Keep retired choices editable without letting one recoverable error
    // mask a malformed option on the same app or another selection.
    for(const id of selected){
      // A retired app with a known option schema still needs full input
      // validation. Never pass this validation-only record to the generator.
      const contract=APPS.find(a=>a.Id===id)||
        {Id:id,DisplayName:id,Architectures:['x64'],Channels:[],ChannelSupportEndDates:{}};
      const errors=S.validateApps(singleApp(s,id),[contract],'x64');
      requireValue(errors.every(e=>['runtime','office','architecture'].includes(e.compatibility)),
        'Invalid application settings for '+id+'. Check the source project.');
    }
    s.source=repoSelected.length?(selected.length?'both':'repository'):'builtin';
    return s;
  }
  const rowFields={
    registry:['path','type','view','name','value'],variables:['name','action','expand','value'],
    services:['name','startup','state','timeout']
  };
  function validateComponent(id,data,orders){
    requireValue(Object.hasOwn(componentFields,id)&&Object.hasOwn(B.definitions,id)&&!B.definitions[id].legacy,'This Builder cannot restore one of the components. Nothing was removed.');
    const title=D.title(id);
    shape(data,componentFields[id],title);
    // Validate the pin list independently of the retired policy. Preserve the
    // original mode until the user explicitly opts into initial pins.
    const enforced=id==='taskbar'&&data.taskbarPinMode==='Enforced';
    const checked=enforced?{...data,taskbarPinMode:'Initial'}:data;
    if(B.isRepository(id)){
      requireValue(typeof data.repositoryIds==='string'&&C.list(data.repositoryIds).length<=500&&C.list(data.repositoryIds).every(validID));
    }else{
      const input={schemaVersion:2,...checked};
      for(const [field,keys] of Object.entries(rowFields))if(Object.hasOwn(data,field)){
        requireValue(Array.isArray(data[field]));
        for(const row of data[field])shape(row,keys,title);
      }
      if(data.fileOperations){
        requireValue(Array.isArray(data.fileOperations));
        input.fileOperations=data.fileOperations.map(({order,...op})=>{
          requireValue(Number.isSafeInteger(order)&&order>=0&&order<10000000&&!orders.has(order),'Duplicate or invalid file operation order.');
          orders.add(order);
          return op;
        });
      }
      // Project text already passed the UTF-8 byte limit. Keep per-row checks,
      // including row types, duplicate registry targets and file operation order.
      C.importSettings(input,APPS,{boundedProject:true});
      if(data.fileOperations)data.fileOperations=data.fileOperations.map(({order,...op})=>({...op,_order:order}));
    }
    const normalized=B.state(id,checked);
    for(const field of ['startEnabled','taskbarEnabled','inboxEnabled','wifi','updates']){
      if(Object.hasOwn(data,field))requireValue(data[field]===true,'Invalid component state.');
    }
    if(id==='variables')requireValue(!data.appendPath,'Use the Extend PATH component for directory additions.');
    const errors=B.validate(id,normalized).filter(e=>!(id==='wifi'&&C.hasInlineWifiPassword(normalized)&&e.message.startsWith('Enter a Wi-Fi password')));
    requireValue(!errors.length,title+' has invalid or unsupported settings. Check the source project.');
    if(enforced)normalized.taskbarPinMode=data.taskbarPinMode;
    return pick(normalized,B.definitions[id].keys);
  }
  // Derive the review from the current choices and support dates. Never
  // persist a readiness flag or trust one from a file.
  function review(project){
    const {parts,base}=project;
    const saved=new Map(project.packages?.map(p=>[p.id.toLowerCase(),p.version]));
    return D.selections(project).map(item=>{
      const {id,type}=item;
      const builtin=type==='builtin';
      const state=builtin?singleApp(parts.apps,id):parts[type];
      if(project.reconnectCatalog&&(type==='repo'||B.isRepository(type))){
        return {...item,version:saved.get(id.toLowerCase()),pending:'Reconnect catalog'};
      }
      if(type==='wifi'&&C.hasInlineWifiPassword(state)&&!state.wifiPassword){
        return {...item,pending:'Re-enter password'};
      }
      if(type==='taskbar'&&state.taskbarPinMode==='Enforced'){
        return {...item,problem:'Enforced pins are no longer supported. Initial pins keep your list and allow later changes.',fix:'pins'};
      }
      if(builtin){
        if(!item.editable)return {...item,problem:'This app is no longer in the built-in collection.',fix:'remove'};
        const errors=S.validateApps(state,APPS,'x64');
        if(errors.length){
          const version=C.isRuntimeApp(id)?state.appOptions[id].channel:'';
          const problem=errors.map(e=>e.compatibility==='runtime'?
            'No longer supported. Choose a supported .NET version.':e.message).join(' ');
          return {...item,version,problem,fix:'edit'};
        }
      }
      if(C.isLegacyGallery(base)&&type!=='repo'&&(builtin||!B.validate(type,state).length)){
        const commands=builtin?C.commands(state,APPS,'stage'):B.commands(type,state);
        const reason=C.moduleCompatibilityIssue(base,C.requiredModuleParameters(commands));
        if(reason)return {...item,problem:reason,fix:'foundation'};
      }
      return item;
    });
  }
  function toData(project,name){
    requireValue(validName(name),'Use a project name of 1 to 80 characters without file path symbols.');
    const base=S.baseState(project.base||{}),parts=D.normalizeParts(project.parts);
    const components=Object.entries(parts).map(([id,item])=>{
      if(id==='apps')return {id,settings:appSettings(item)};
      requireValue(Object.hasOwn(componentFields,id)&&Object.hasOwn(B.definitions,id)&&!B.definitions[id].legacy,'Resolve legacy settings before saving.');
      const settings=pick(B.state(id,item),componentFields[id]);
      if(settings.fileOperations)settings.fileOperations=settings.fileOperations.map(({_order,...row})=>({...row,order:_order}));
      return {id,settings};
    });
    const catalogRequired=!!project.reconnectCatalog||base.source!=='builtin'||hasPackages(parts);
    const foundation=pick(base,baseFields);
    if(catalogRequired&&base[actionField]==='Skip')foundation[actionField]='Skip';
    return {format,schemaVersion:2,name,foundation,catalogRequired,components};
  }
  function hasPackages(parts){
    return !!parts.apps?.repoSelected?.length||Object.keys(parts).some(id=>B.isRepository(id));
  }
  function selectedPackages(project){
    return D.selections(project).filter(item=>item.type==='repo'||B.isRepository(item.type));
  }
  const {validVersion}=WorkspaceRepository;
  const validHash=h=>typeof h==='string'&&/^[a-f0-9]{64}$/i.test(h);
  function readPackages(project,records){
    const selected=selectedPackages(project);
    requireValue(Array.isArray(records)&&records.length>0&&records.length<=500&&records.length===selected.length,
      'Expected one saved version and SHA-256 per selected package.');
    const ids=new Set(selected.map(item=>item.id.toLowerCase())),seen=new Set();
    return records.map(p=>{
      shape(p,['id','version','sha256'],'a saved package');
      requireValue(validID(p.id)&&ids.has(p.id.toLowerCase())&&!seen.has(p.id.toLowerCase())&&validVersion(p.version)&&validHash(p.sha256),
        'Invalid, duplicate or unselected package in this project.');
      seen.add(p.id.toLowerCase());
      return {id:p.id,version:p.version,sha256:p.sha256.toLowerCase()};
    });
  }
  // Only compare the manifest selected for this deployment. Never use an
  // imported record to authorize a package or to resolve a catalog URL.
  function comparePackages(project,rows){
    const saved=new Map(project.packages?.map(p=>[p.id.toLowerCase(),p]));
    const available=new Map(rows.map(row=>[row.id.toLowerCase(),row]));
    return selectedPackages(project).map(item=>{
      const {id}=item,previous=saved.get(id.toLowerCase());
      const type=item.type==='repo'?'App':B.definitions[item.type].repositoryType;
      const row=available.get(id.toLowerCase());
      if(!row)return {id,previous,status:'missing',blocked:true};
      if(row.status!=='ready'||!row.verified||row.blocked||row.type!==type||
         !validVersion(row.version)||!validHash(row.sha256)){
        return {id,previous,status:'invalid',blocked:true};
      }
      const current={id,version:row.version,sha256:row.sha256.toLowerCase()};
      const status=!previous?'unknown':previous.version!==current.version?'version':
        previous.sha256!==current.sha256?'hash':'unchanged';
      return {id,previous,current,status,needsApproval:status==='version'||status==='hash'};
    });
  }
  function serialize(project,name,rows){
    const data=toData(project,name);
    // Keep format 2 for projects without package records. While disconnected
    // preserve the saved references, filtered to selections still in the project.
    if(hasPackages(project.parts)){
      let packages;
      if(project.reconnectCatalog&&project.packages){
        const keep=new Map(selectedPackages(project).map(item=>[item.id.toLowerCase(),item.id]));
        packages=project.packages.filter(p=>keep.has(p.id.toLowerCase())).map(p=>({...p,id:keep.get(p.id.toLowerCase())}));
        requireValue(packages.length===keep.size,'Reconnect the catalog to check newly added package IDs before saving.');
      }else if(!project.reconnectCatalog&&rows){
        packages=comparePackages(project,rows).map(item=>{
          requireValue(!item.blocked,'Check the package ID, version and manifest for '+item.id+' before saving.');
          return item.current;
        });
      }
      if(packages){
        data.schemaVersion=3;
        data.packages=readPackages(project,packages);
      }
    }
    data.exportedAt=new Date().toISOString();
    let output=JSON.stringify(data,null,2)+'\n';
    const encoder=new TextEncoder();
    if(encoder.encode(output).length>maxBytes){
      // A compact project can fit even when formatting it would exceed the limit.
      output=JSON.stringify(data);
      requireValue(encoder.encode(output).length<=maxBytes,
        'This project exceeds 5 MiB. Reduce embedded file contents or split the deployment before saving. Your selections are unchanged.');
    }
    // Refuse to hand out a file that this version could not read back.
    open(output);
    return output;
  }
  function readV2(file){
    shape(file,['format','schemaVersion','name','foundation','catalogRequired','components'],'the project');
    return file;
  }
  function readV3(file){
    shape(file,['format','schemaVersion','name','foundation','catalogRequired','components','packages'],'the project');
    return file;
  }
  function open(text){
    const data=parse(text),file=formats.get(data.schemaVersion)(data);
    const migrated=data.schemaVersion!==file.schemaVersion,recorded=Object.hasOwn(file,'packages');
    const hasAction=file.catalogRequired&&Object.hasOwn(file.foundation||{},actionField);
    shape(file.foundation,hasAction?[...baseFields,actionField]:baseFields,'Foundation');
    const base=S.baseState(C.importSettings({schemaVersion:2,...file.foundation},APPS));
    // Known legacy paths can be repaired in Foundation. Keep all other import
    // checks strict and reject characters that single-line inputs would lose.
    const pathKeys=['windowsPath',...C.outputFolders.flatMap(({key,path})=>[key,path])];
    const errors=S.validateBase(base);
    requireValue(pathKeys.every(key=>typeof file.foundation[key]==='string'&&!/[\x00-\x1f\x7f]/.test(file.foundation[key]))&&
      errors.every(error=>pathKeys.includes(error.field)),'Invalid Foundation settings.');
    requireValue(typeof file.catalogRequired==='boolean'&&Array.isArray(file.components)&&file.components.length<=D.types.length+1);
    const parts={},orders=new Set();
    for(const c of file.components){
      shape(c,['id','settings'],'a component');
      requireValue(typeof c.id==='string'&&!Object.hasOwn(parts,c.id),'Duplicate or invalid component.');
      parts[c.id]=c.id==='apps'?validateApps(c.settings):validateComponent(c.id,c.settings,orders);
    }
    requireValue(file.catalogRequired||!hasPackages(parts),'A repository selection needs a catalog.');
    requireValue(!parts.registry||!B.validate('registry',parts.registry,parts).length,'A registry setting conflicts with a selected Windows setting.');
    const project={base,parts,reconnectCatalog:file.catalogRequired};
    if(recorded)project.packages=readPackages(project,file.packages);
    const notes=[];
    if(migrated)notes.push('Converted the earlier project format to format 2. Save a new copy to keep it.');
    for(const {key,path,label} of C.outputFolders){
      if(file.foundation[key].trim()&&file.foundation[path])notes.push(label+' '+file.foundation[key]+' takes precedence. Opening this project discards the inactive file path '+file.foundation[path]+'.');
    }
    if(errors.length)notes.push('Correct the paths in Foundation → Advanced settings before generating PowerShell.');
    if(file.catalogRequired)notes.push(recorded?
      'Reconnect your catalog in Content sources to compare the saved versions and SHA-256 hashes with the current manifests.':
      'Reconnect your catalog in Content sources to validate package IDs. No versions or hashes were saved for comparison.');
    if(parts.wifi&&C.hasInlineWifiPassword(parts.wifi))notes.push('Enter your Wi-Fi password again in Components before downloading the script.');
    if(parts.wallpaper||parts.lockscreen)notes.push('Images use CSP only. Review registry fallback again if needed.');
    return {project,name:file.name,notes};
  }

  // The standalone design sample used a smaller public format. Retain its
  // exact choices and historical defaults independently of future UI defaults.
  function upgradeV1(old){
    shape(old,['format','schemaVersion','name','foundation','components'],'the earlier project');
    shape(old.foundation,['moduleVersion','finalAction'],'the earlier Foundation');
    const {moduleVersion,finalAction}=old.foundation;
    requireValue(['current','1.1.0'].includes(moduleVersion)&&['None','Reboot','Shutdown'].includes(finalAction));
    const parts={},seen=new Set(),presets={WindowsSSO:'windows-sso',FastStartup:'fast-startup',FirstSignIn:'first-sign-in'};
    requireValue(Array.isArray(old.components)&&old.components.length<=9);
    for(const c of old.components){
      shape(c,['id','settings'],'the earlier component');
      const {id,settings:s}=c;
      requireValue(typeof id==='string'&&!seen.has(id),'Duplicate components in the original project.');
      seen.add(id);
      if(['7Zip','GoogleChromeEnterprise','MicrosoftTeams','MicrosoftCompanyPortal','RepositoryApp'].includes(id)){
        const apps=parts.apps??={selected:[],repoSelected:[],appOptions:{}};
        if(id==='RepositoryApp'){
          shape(s,['packageId'],id);
          requireValue(validID(s.packageId));
          apps.repoSelected.push(s.packageId);
        }else{
          shape(s,id==='MicrosoftTeams'?['architecture','meetingAddin']:['architecture'],id);
          requireValue(s.architecture==='x64');
          apps.selected.push(id);
          apps.appOptions[id]={architecture:'x64'};
          if(id==='MicrosoftTeams'){
            requireValue(typeof s.meetingAddin==='boolean');
            apps.appOptions[id].addin=s.meetingAddin;
          }
        }
      }else if(Object.hasOwn(presets,id)){
        shape(s,['enabled'],id);
        requireValue(typeof s.enabled==='boolean');
        const key=presets[id],preset=C.registryPresets.find(p=>p.id===key);
        parts[key]={registry:[{...preset.row,value:s.enabled?'1':'0'}]};
      }else if(id==='WindowsUpdate'){
        shape(s,['includeDrivers','scanOnly','timeoutMinutes'],id);
        requireValue(typeof s.includeDrivers==='boolean'&&s.scanOnly===false&&s.timeoutMinutes===30);
        parts.updates={updates:true,drivers:s.includeDrivers,scanOnly:false,updateTimeout:30,driverClassMode:'',driverClasses:''};
      }else throw Error('Unsupported component in the earlier project. Your current project has not changed.');
    }
    // V1 stored no paths and always used the Gallery. Do not pick up a
    // different cache, sleep or cleanup policy from today's form defaults.
    const foundation={moduleSource:'gallery',moduleVersion,modulePath:'',cache:'OSDCloud',windowsPath:'',
      final:finalAction,cleanup:'OnSuccess',preventSleep:true,logDirectory:'',resultDirectory:'',logPath:'',resultPath:''};
    return readV2({format,schemaVersion:2,name:old.name,foundation,catalogRequired:hasPackages(parts),
      components:Object.entries(parts).map(([id,settings])=>({id,settings}))});
  }
  // Expose copies for the compatibility check without exposing mutable schemas.
  function projectFields(){
    return structuredClone({components:componentFields,options:optionFields});
  }
  return {serialize,open,review,comparePackages,hasPackages,maxBytes,validName,projectFields};
})();
