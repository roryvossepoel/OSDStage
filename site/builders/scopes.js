/* Website-only separation between module setup and optional app components. */
const BuilderScopes=(()=>{
 const C=typeof BuilderCore!=='undefined'?BuilderCore:require('./core.js');
 const baseKeys=['mode','moduleSource','moduleVersion','modulePath','cache','windowsPath','source','catalog','repositoryArchitectureMismatchAction','final','cleanup','preventSleep','enableBuiltIns','logDirectory','resultDirectory','logPath','resultPath'];
 const appKeys=['mode','source','catalog','repoSelected','repoItems','selected','skipRefresh','appOptions','officeMode','officeFallback','officeXmlPath','officeVersion','officeRemoveMsi','officeAcceptEula','officeFileFormat','officeExtraLanguages','officeDevice','officeUpdates','officeArchitecture','officeAddonLanguage','officeChannel','officeProduct','officeLanguages','officeShared','officeVisio','officeProject','officeExclude','firefoxChannel','firefoxLanguage','dotnetType','dotnetChannel','dotnetRuntime','dotnetDesktop'];
 function pick(input,keys){const s=C.defaults();for(const k of keys)if(Object.hasOwn(input,k))s[k]=input[k];return s;}
 function baseState(input){
  const s={...pick({moduleVersion:'current',...input},baseKeys),baseOnly:true};
  // The folder already takes precedence in generated scripts. Never retain
  // a dormant file name that could take effect again after clearing a folder.
  for(const {key,path,folder,file} of C.outputFolders){
   const saved=s[path];
   if(!saved||typeof saved!=='string')continue;
   if(typeof s[key]==='string'&&s[key].trim()){s[path]='';continue;}
   if(!saved.toLowerCase().endsWith('\\'+file.toLowerCase()))continue;
   const parent=saved.slice(0,-file.length-1);
   if(!parent||parent!==parent.trim()||parent.endsWith('\\'))continue;
   s[key]=parent.toLowerCase()===folder.toLowerCase()?'':/^[a-z]:$/i.test(parent)?parent+'\\':parent;
   s[path]='';
  }
  return s;
 }
 const pathFields=[
  {key:'windowsPath',label:'Windows path',hint:'Enter the target drive root in WinPE, for example D:\\. Reset to detect Windows automatically.'},
  ...C.outputFolders.map(({key,path,file})=>({key:path,folderKey:key,label:path==='logPath'?'Log file':'Result file',
   hint:'Enter a full file path on the deployed PC. Reset to use '+file+' and the standard folder settings.'}))
 ];
 function importedPaths(s){return pathFields.filter(({key})=>s[key]);}
 function appState(input){
  const s=pick(input,appKeys),defaults=C.defaults().appOptions,options={...s.appOptions};
  for(const id of Object.keys(defaults)){
   const values={...defaults[id],...options[id]};
   delete values.timeout;
   if(['AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','ZoomWorkplace'].includes(id))delete values.packageUri;
   if(id==='MicrosoftTeams')delete values.bootstrapper;
   options[id]=id==='Microsoft365Apps'?{}:values;
  }
  s.appOptions=options;return C.normalizeRuntimeSelection(s);
 }
 function validateBase(input){const s=baseState(input),errors=C.validate({...s,source:'builtin'},[]);if(typeof s.enableBuiltIns!=='boolean')errors.push({step:0,message:'Choose whether built-in apps are enabled.'});if(!s.enableBuiltIns&&s.source==='builtin')errors.push({step:0,message:'Keep at least one app source enabled: built-in apps or your own repository.'});if(!['builtin','both','repository'].includes(s.source))errors.push({step:0,message:'Choose a supported repository setting.'});if(s.source!=='builtin')try{C.url(s.catalog)}catch{errors.push({step:0,message:'Enter the HTTPS catalog URL used by your repository components.'})}return errors;}
 // A target constraint belongs to a complete deployment, not a standalone cmdlet snippet.
 // The catalog/module still owns the supported installer variants for each app.
 function architectureCompatible(value,target){
  const allowed={x64:['x64','x86','any'],arm64:['arm64','x64','x86','any']}[target];
  return !target||!!allowed&&String(value).split('+').every(arch=>allowed.includes(arch));
 }
 function validateApps(input,apps,target){
  const s=appState(input),errors=C.validate(s.mode==='offline'?{...s,moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}:s,apps);
  if(target)for(const app of C.selected(s,apps)){
   const value=app.Id==='Microsoft365Apps'?(s.officeMode==='xml'?'':s.officeArchitecture):s.appOptions[app.Id]?.architecture;
   if(value&&!architectureCompatible(value,target)&&!errors.some(e=>e.message===app.DisplayName+': invalid Architecture.')){
    errors.push({step:1,compatibility:'architecture',message:app.DisplayName+': '+String(value).split('+').filter(arch=>!architectureCompatible(arch,target)).map(arch=>arch==='arm64'?'ARM64':arch).join(', ')+' is not compatible with this '+target+' deployment. Choose a compatible architecture.'});
   }
  }
  return errors;
 }
 function checked(errors){if(errors.length)throw Error(errors.map(e=>e.message).join('\n'));}
 function baseCode(input,phase='stage'){const s=baseState(input);checked(validateBase(s));return C.renderScript(s,[],phase);}
 function appCode(input,apps,phase='stage',{compact=false,windowsPath=''}={}){
  const s=appState(input);checked(validateApps(s,apps));const prep=phase==='prepare',a=[];
  if(!prep&&C.repos(s).length)a.push(C.line({name:'Test-OSDStageRepositoryAvailability',params:{Name:C.repos(s).map(p=>p.id),SkipCacheRefresh:s.skipRefresh||s.mode==='offline',ThrowOnFailure:true},dest:true},windowsPath));
  a.push(...C.commands(s,apps,phase).map(c=>C.line(c,windowsPath,compact)));
  return a.join('\r\n')+'\r\n';
 }
 function appFiles(input,apps){return C.requiredFiles(appState(input),apps);}
 function appPackage(input,apps){return {'Apps-Stage.ps1':appCode(input,apps,'stage'),'Apps-Prepare.ps1':appCode(input,apps,'prepare'),'README.txt':'These are components, not standalone scripts.\r\nPaste Apps-Stage.ps1 into your base staging script before Test-OSDStageDeployment.\r\nFor cache preparation, paste Apps-Prepare.ps1 after importing and configuring OSDStage in your own preparation script. Run preparation on full Windows.\r\nConfigure the same repository catalog and cache label in your base.\r\nFiles you supply yourself (not included):\r\n'+appFiles(input,apps).map(f=>f.path+' — '+f.purpose).join('\r\n')};}
 return {baseState,appState,importedPaths,validateBase,validateApps,architectureCompatible,baseCode,appCode,appFiles,appPackage};
})();if(typeof module!=='undefined'&&module.exports)module.exports=BuilderScopes;
