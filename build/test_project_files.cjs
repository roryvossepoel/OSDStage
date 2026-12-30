const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['site/builders/apps.js','site/builders/core.js','site/builders/scopes.js','site/builders/components.js','site/builders/project-model.js','site/builder/workspace-code.js','site/builder/repository-engine.js'];
const context=vm.createContext({console,URL,TextEncoder,TextDecoder,Date,structuredClone});
for(const f of files)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const evaluate=s=>vm.runInContext(s,context);
vm.runInContext(fs.readFileSync(path.join(root,'site/builder/project-file.js'),'utf8'),context)
const {C,D,B,S,W,P,APPS}=evaluate('({C:BuilderCore,D:Deployment,B:BuilderComponents,S:BuilderScopes,W:WorkspaceCode,P:DeploymentProject,APPS})');
const save=p=>P.serialize(p,'Test deployment'),load=p=>P.open(save(p)).project;
function roundTrip(p){
 const before=W.build(p),after=W.build(load(p));
 assert.equal(before.issues.length,0,JSON.stringify(before.issues));
 assert.equal(after.issues.length,0,JSON.stringify(after.issues));
 assert(before.code&&after.code);
 assert.equal(after.code,before.code);
}
test('restores the module, applications and their options, Windows settings and updates in script order',()=>{
 const parts={updates:{drivers:true,driverClassMode:'exclude',driverClasses:'Firmware',scanOnly:true},
  apps:S.appState({selected:['Microsoft365Apps','7Zip','MicrosoftTeams','GoogleChromeEnterprise','MozillaFirefoxEnterprise'],
    officeLanguages:['en-us','nl-nl'],officeChannel:'MonthlyEnterprise',appOptions:{MicrosoftTeams:{addin:false}}}),
  services:{services:[{name:'W32Time',startup:'AutomaticDelayedStart',state:'',timeout:30}]},
  variables:{variables:[{action:'Set',name:'DEPLOYMENT',value:'Example',expand:false}],appendPath:''},
  path:{appendPath:'C:\\Tools'},
  registry:{registry:[{path:'HKLM:\\SOFTWARE\\Example',name:'Region',type:'String',value:'NL',view:'Registry64'}]}};
 for(const preset of C.registryPresets)parts[preset.id]={registry:[{...preset.row,value:'1'}]};
 for(const base of [{final:'Reboot',logDirectory:'C:\\Deployment\\Logs',windowsPath:'D:\\'},{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}]){
  roundTrip({base,parts});
  const code=W.build(load({base,parts})).code;
  assert.match(code.split('\r\n').filter(line=>/^    Add-OSDStage/.test(line)).at(-1),/^    Add-OSDStageWindowsUpdate\b/);
 }
});
test('OOBE updates and Start recommendations retain explicit choices independently of Windows Update and Start pins',()=>{
 for(const [id,name] of [['oobe-updates','AllowOOBEUpdates'],['start-recommendations','HideRecommendedSection']]){
  for(const value of ['0','1']){
   const row={...B.definitions[id].preset.row,value};
   const project={base:{},parts:{[id]:{registry:[row]}}};
   roundTrip(project);
   const restored=load(project),code=W.build(restored).code;
   assert.deepEqual(Object.keys(restored.parts),[id]);
   assert.equal(restored.parts[id].registry[0].value,value);
   assert.equal(code.match(/Add-OSDStageRegistryValue\b/g)?.length,1);
   assert.ok(code.includes("-Name '"+name+"'"));
   assert.doesNotMatch(code,/Add-OSDStage(?:WindowsUpdate|StartPins)\b/);
  }
 }
});
function openWithPaths(paths){
 const data=JSON.parse(save({base:{},parts:{updates:{scanOnly:true}}}));
 Object.assign(data.foundation,paths);
 return P.open(JSON.stringify(data));
}
test('imported custom files and target drive survive save and reopen and reach PowerShell',()=>{
 const values={windowsPath:'D:\\',logPath:'C:\\Logs\\Custom.log',resultPath:'%ProgramData%\\Reports\\Custom.json'};
 const {project}=openWithPaths(values);
 roundTrip(project);
 const restored=load(project),code=W.build(restored).code;
 for(const [key,value] of Object.entries(values))assert.equal(restored.base[key],value);
 assert.equal(S.importedPaths(restored.base).length,3);
 assert(code.includes("-LogPath 'C:\\Logs\\Custom.log'"));
 assert(code.includes("-ResultPath '%ProgramData%\\Reports\\Custom.json'"));
 assert.equal(code.split("-WindowsPath 'D:\\'").length-1,2);
});
test('standard file names reopen as folders, including drive roots and default locations',()=>{
 const {project}=openWithPaths({logPath:'F:\\runtime.LOG',resultPath:'%ProgramData%\\Reports\\LATEST.json'});
 const {foundation}=JSON.parse(save(project));
 assert.equal(foundation.logPath,'');
 assert.equal(foundation.resultPath,'');
 assert.equal(foundation.logDirectory,'F:\\');
 assert.equal(foundation.resultDirectory,'%ProgramData%\\Reports');
 assert.equal(S.importedPaths(project.base).length,0);
 const code=W.build(load(project)).code;
 assert(code.includes("-LogDirectory 'F:\\'"));
 assert(code.includes("-ResultDirectory '%ProgramData%\\Reports'"));
 const defaults=openWithPaths({logPath:'%programdata%\\OSDStage\\Logs\\Runtime.log',resultPath:'%ProgramData%\\OSDStage\\Results\\Latest.json'}).project;
 for(const key of ['logPath','resultPath','logDirectory','resultDirectory'])assert.equal(defaults.base[key],'');
});
test('a configured folder supersedes a saved file even after clearing the folder',()=>{
 const {project,notes}=openWithPaths({logPath:'C:\\Old.log',logDirectory:'C:\\Logs',resultPath:'C:\\Old.json',resultDirectory:'C:\\Results'});
 assert(notes.length);
 const code=W.build(project).code;
 assert(code.includes("-LogDirectory 'C:\\Logs'"));
 assert(code.includes("-ResultDirectory 'C:\\Results'"));
 project.base.logDirectory=project.base.resultDirectory='';
 const restored=load(project);
 assert.equal(restored.base.logPath,'');
 assert.equal(restored.base.resultPath,'');
 assert.doesNotMatch(W.build(restored).code,/-(?:Log|Result)(?:Directory|Path)\b/);
});
test('invalid path text can be repaired before generating PowerShell, invalid types are rejected',()=>{
 for(const [field,value] of Object.entries({windowsPath:'D:\\Windows',logPath:'C:\\Logs\\',resultPath:'relative.json'})){
  const {project}=openWithPaths({[field]:value});
  assert.equal(project.base[field],value);
  assert(S.validateBase(project.base).some(e=>e.field===field));
  assert.equal(W.build(project).code,'');
  project.base[field]='';
  roundTrip(project);
  for(const invalid of [false,value+'\n'])assert.throws(()=>openWithPaths({[field]:invalid}));
 }
 const temporary=openWithPaths({resultPath:'%SystemRoot%\\Temp\\OSDStage\\Custom.json'}).project;
 assert.equal(W.build(temporary).code,'');
 temporary.base.cleanup='Never';
 roundTrip(temporary);
});
test('all supported built-in apps can reopen with their defaults',()=>{
 for(const {Id} of APPS){
  const apps=S.appState({selected:[Id]});
  if(!S.validateApps(apps,APPS,'x64').length)roundTrip({base:{},parts:{apps}});
 }
});
test('interleaved folder and file operations retain their relative order',()=>{
 const op=(action,path,content='')=>({action,path,source:'',content,encoding:'UTF8',force:false,recurse:false});
 const parts=D.normalizeParts({filesystem:{fileOperations:[
  op('CreateFolder','C:\\Test'),op('Content','C:\\Test\\Note.txt','Local file'),op('CreateFolder','C:\\Test\\More')]}});
 roundTrip({base:{},parts});
 const data=JSON.parse(save({base:{},parts}));
 for(const c of data.components)c.settings.fileOperations[0].order=0;
 assert.throws(()=>P.open(JSON.stringify(data)),/operation order/);
});
test('Wi-Fi passphrase, catalog credentials and data, unselected app options and consent never travel with the project',()=>{
 const catalog='https://example.test/catalog.json?sig=PRIVATE',base={catalog,source:'both'},
 parts={wifi:{wifiMode:'settings',wifiSSID:'Fixture',wifiSecurity:'WPA2Personal',wifiPasswordMode:'inline',wifiPassword:'PRIVATE-123'},
  apps:S.appState({catalog,source:'both',selected:['7Zip'],appOptions:{CiscoWebex:{email:'PRIVATE'}},
   repoSelected:['MyApp'],repoItems:[{id:'MyApp',type:'App',name:'PRIVATE',status:'ready'}]}),
  wallpaper:{repositoryIds:'NewImage',allowRegistryFallback:true},fonts:{repositoryIds:'SomeFont'}};
 const text=save({base,parts});
 assert.doesNotMatch(text,/PRIVATE|wifiPassword"|allowRegistryFallback|https:|repoItems|CiscoWebex/);
 const {project,notes}=P.open(text);
 assert(project.reconnectCatalog);
 assert.equal(project.base.catalog,'');
 assert.equal(project.parts.apps.repoSelected[0],'MyApp');
 assert.equal(project.parts.wallpaper.allowRegistryFallback,false);
 assert(!project.parts.wifi.wifiPassword);
 assert.equal(notes.length,3);
 assert(B.validate('wifi',project.parts.wifi).length);
 assert(P.open(save(project)).project.reconnectCatalog);
});
test('upgrades the earlier project schema and preserves explicit choices',()=>{
 const data={format:'OSDStageProject',schemaVersion:1,name:'Earlier',foundation:{moduleVersion:'1.1.0',finalAction:'Shutdown'},components:[
  {id:'7Zip',settings:{architecture:'x64'}},{id:'MicrosoftTeams',settings:{architecture:'x64',meetingAddin:false}},
  {id:'WindowsSSO',settings:{enabled:false}},{id:'FastStartup',settings:{enabled:true}},
  {id:'WindowsUpdate',settings:{includeDrivers:true,scanOnly:false,timeoutMinutes:30}}]};
 const {project,notes}=P.open(JSON.stringify(data));
 assert(notes[0].includes('format 2'));
 assert.equal(project.base.final,'Shutdown');
 assert.equal(project.parts['windows-sso'].registry[0].value,'0');
 assert.equal(project.parts.apps.appOptions.MicrosoftTeams.addin,false);
 assert.equal(project.parts.updates.drivers,true);
 assert.doesNotMatch(W.build(load(project)).code,/AllowOOBEUpdates|HideRecommendedSection/);
 assert.equal(JSON.parse(save(project)).schemaVersion,2);
 roundTrip(project);
});
test('refuses wrong formats, duplicate fields, invalid types and unknown settings rather than discarding them',()=>{
 const snapshot=save({base:{},parts:{apps:S.appState({selected:['7Zip']}),updates:{scanOnly:true}}});
 for(const input of ['& { Get-Date }','{}','{"Packages":[]}',snapshot.replace('"name":','"na\\u006de":"dup","name":'),
   snapshot.replace('"name":','"__proto__":{},"name":'),' '.repeat(P.maxBytes+1)])assert.throws(()=>P.open(input));
 for(const change of [
  data=>data.schemaVersion=3,data=>data.foundation.moduleSource='unrecognized',data=>data.foundation.catalog='https://example.test/',
  data=>data.components[1].settings.updates=false,data=>data.components[1].settings.scanOnly='no',
  data=>data.components[0].settings.appOptions['7Zip'].architecture='typo',data=>data.components.push(data.components[0]),
  data=>data.components[0].settings.selected=['Missing'],data=>data.components[0].settings.script='Get-Date',
  data=>data.components[1].id='toString',data=>data.components[0].settings.repoSelected=['NewApp']
 ]){
  const data=JSON.parse(snapshot);change(data);
  assert.throws(()=>P.open(JSON.stringify(data)),undefined,String(change));
 }
});

const earlierProject=fs.readFileSync(path.join(__dirname,'fixtures','legacy-runtime.osdstage.json'),'utf8');
const runtime='DotNetStandaloneRuntime';
function setDate(iso){
 context.Date=class extends Date { constructor(...args){super(...(args.length?args:[iso]));} };
}
test('support dates are rechecked on open and only an explicit edit changes the saved channel',t=>{
 t.after(()=>{context.Date=Date;});
 setDate('2026-10-10T12:00:00Z');
 const {project}=P.open(earlierProject);
 assert.equal(W.build(project).issues.length,0);
 assert.equal(P.review(project).filter(item=>item.problem).length,0);
 const file=save(project);
 setDate('2026-12-27T12:00:00Z');
 const reopened=P.open(file).project;
 assert.equal(P.review(reopened).length,5);
 assert.equal(P.review(reopened).filter(item=>item.problem).length,1);
 assert.equal(P.review(reopened).find(item=>item.problem).version,'8.0');
 assert.equal(W.build(reopened).code,'');
 assert.deepEqual(JSON.parse(save(reopened)).components,JSON.parse(file).components);
 reopened.parts.apps.appOptions[runtime].channel='10.0';
 assert.equal(P.review(reopened).filter(item=>item.problem).length,0);
 roundTrip(reopened);
});
test('multiple recoverable choices stay blocked until the last conflict is resolved',t=>{
 t.after(()=>{context.Date=Date;});
 setDate('2026-12-27T12:00:00Z');
 const data=JSON.parse(earlierProject),settings=data.components[0].settings;
 settings.appOptions[runtime].channel='8.0+10.0';
 settings.officeRemoveMsi=true;
 settings.appOptions['7Zip'].architecture='arm64';
 const project=load(P.open(JSON.stringify(data)).project),apps=project.parts.apps;
 assert.equal(apps.appOptions[runtime].channel,'8.0+10.0');
 assert.equal(apps.officeRemoveMsi,true);
 assert.equal(apps.appOptions['7Zip'].architecture,'arm64');
 for(const [left,edit] of [
   [3,()=>apps.appOptions[runtime].channel='10.0'],
   [2,()=>apps.officeRemoveMsi=false],
   [1,()=>apps.appOptions['7Zip'].architecture='x64']
 ]){
   assert.equal(P.review(project).filter(item=>item.problem).length,left);
   assert.equal(W.build(project).code,'');
   edit();
 }
 roundTrip(project);
});
test('a known retired built-in remains removable and its options still require validation',t=>{
 const index=APPS.findIndex(app=>app.Id==='7Zip'),[app]=APPS.splice(index,1);
 t.after(()=>APPS.splice(index,0,app));
 const data=JSON.parse(earlierProject),apps=data.components[0].settings;
 apps.appOptions[runtime].channel='10.0';
 const project=load(P.open(JSON.stringify(data)).project);
 assert.equal(P.review(project).find(item=>item.id==='7Zip').fix,'remove');
 assert.equal(W.build(project).code,'');
 apps.appOptions['7Zip'].architecture='bad';
 assert.throws(()=>P.open(JSON.stringify(data)));
});
test('unsupported taskbar policy preserves validated pins and explicit module pins stay unchanged',()=>{
 const taskbar={taskbarPinMode:'Enforced',taskbarPins:[{kind:'desktopAppId',value:'Example'}]};
 const project=load({parts:{taskbar,updates:{drivers:true,driverClasses:'Firmware',driverClassMode:'exclude'}},
   base:{moduleVersion:'1.0.0'}});
 assert.equal(P.review(project).find(item=>item.type==='taskbar').fix,'pins');
 assert.equal(P.review(project).find(item=>item.type==='updates').fix,'foundation');
 assert.equal(project.base.moduleVersion,'1.0.0');
 assert.equal(project.parts.taskbar.taskbarPinMode,'Enforced');
 assert.equal(W.build(project).code,'');
 project.base.moduleVersion='current';
 assert.equal(W.build(project).code,'');
 project.parts.taskbar.taskbarPinMode='Initial';
 assert.match(W.build(project).code,/desktopAppId = 'Example'/);
 roundTrip(project);
 assert.throws(()=>save({parts:{taskbar:{...taskbar,taskbarPinMode:'Invalid'}}}));
 assert.throws(()=>save({parts:{taskbar:{...taskbar,taskbarPins:[{kind:'bad',value:'Example'}]}}}));
});
test('a recognized conflict cannot conceal malformed settings or unrecognized components',()=>{
 for(const change of [
  ...['','8','99.0','8.0+8.0','8.0+99.0','8.0+',8,null].map(value=>s=>s.appOptions[runtime].channel=value),
  s=>s.appOptions[runtime].architecture='invalid',s=>s.appOptions['7Zip'].architecture='invalid',
  s=>s.officeLanguages=['not-a-language'],s=>s.officeRemoveMsi='true',
  s=>s.appOptions[runtime].extra=true,s=>{s.selected.push('NotAnApp');s.appOptions.NotAnApp={};},
  s=>{s.selected.push('DotNetRuntime');s.appOptions.DotNetRuntime={architecture:'x64'};}
 ]){
  const data=JSON.parse(earlierProject);
  change(data.components[0].settings);
  assert.throws(()=>P.open(JSON.stringify(data)),undefined,String(change));
 }
});

const packageFixture=path.join(__dirname,'fixtures','package-review');
const savedProject=fs.readFileSync(path.join(packageFixture,'package-review.osdstage.json'),'utf8');
const packageData=()=>JSON.parse(savedProject);
const packageRows=()=>packageData().packages.map(p=>({...p,verified:true,blocked:false,status:'ready',
 type:p.id==='SampleFont'?'Font':'App',name:'Private name',manifestUrl:'https://example.test/?sig=PRIVATE'}));

test('compare saved versions and hashes with verified manifests only, including the preview demo',async()=>{
 const R=require('../site/builder/repository-engine.js');
 const rows=await R.scan('https://catalog.test/catalog.json',new AbortController().signal,()=>{},[],async url=>{
   const filename=path.basename(new URL(url).pathname);
   assert.match(filename,/\.json$/);
   return Response.json(JSON.parse(fs.readFileSync(path.join(packageFixture,filename),'utf8')));
 });
 const {project}=P.open(savedProject);
 const result=P.comparePackages(project,R.builderRows(rows));
 assert.deepEqual(Array.from(result,item=>item.status),['version','unchanged','hash']);
 assert.deepEqual(Array.from(result,item=>item.needsApproval),[true,false,true]);
 assert.equal(W.build(project,R.builderRows(rows)).code,'');
 assert.deepEqual(JSON.parse(P.serialize(project,'Pending',R.builderRows(rows))).packages,packageData().packages);
 project.parts.fonts.repositoryIds='samplefont';
 assert.equal(P.comparePackages(load(project),R.builderRows(rows)).find(p=>p.id==='samplefont').status,'hash');
 project.parts.fonts.repositoryIds='AnotherFont';
 assert.throws(()=>save(project),/Reconnect/);
 // A removed selection should never reappear via stale package records.
 delete project.parts.fonts;
 assert.deepEqual(JSON.parse(save(project)).packages.map(p=>p.id),['SampleApp','SampleTools']);
});

test('record only selected package IDs, versions and hashes across all package types',()=>{
 const parts={apps:S.appState({selected:['7Zip'],repoSelected:['SampleApp']})},rows=packageRows();
 for(const type of ['fonts','scripts','drivers','certificates','wallpaper','lockscreen']){
  const id='Demo-'+type;
  parts[type]={repositoryIds:id};
  rows.push({...rows[0],id,type:B.definitions[type].repositoryType});
 }
 const text=P.serialize({parts},'Example',rows);
 assert.doesNotMatch(text,/Private name|PRIVATE|manifestUrl|SampleFont|SampleTools|verified|approved/);
 const file=JSON.parse(text);
 assert.equal(file.schemaVersion,3);
 assert.equal(file.packages.length,7);
 for(const p of file.packages)assert.deepEqual(Object.keys(p).sort(),['id','sha256','version']);
 const {project}=P.open(text);
 assert(P.comparePackages(project,rows).every(p=>p.status==='unchanged'));
 assert.equal(P.comparePackages(project,[]).filter(p=>p.blocked).length,7);
 for(const change of [{type:'Font'},{status:'unchecked'},{blocked:true},{verified:false},{sha256:''},{version:'https://secret.test/'}]){
  const other=[{...rows[0],...change},...rows.slice(1)];
  assert.equal(P.comparePackages(project,other)[0].status,'invalid');
  assert.throws(()=>P.serialize({parts},'Example',other));
 }
});

test('legacy imports keep working without a comparison, and newer records fail closed on invalid data',()=>{
 const older=packageData();
 older.schemaVersion=2;
 delete older.packages;
 const {project}=P.open(JSON.stringify(older));
 assert(P.comparePackages(project,packageRows()).every(p=>p.status==='unknown'&&!p.needsApproval));
 assert.equal(JSON.parse(save(project)).schemaVersion,2);
 assert.equal(P.comparePackages(project,[])[0].status,'missing');
 const uppercase=packageData();
 uppercase.packages[0].sha256='A'.repeat(64);
 assert.equal(P.comparePackages(P.open(JSON.stringify(uppercase)).project,packageRows())[0].status,'unchanged');
 for(const change of [
  f=>f.schemaVersion=4,f=>f.schemaVersion=2,f=>delete f.packages,f=>f.packages=null,f=>f.packages.pop(),
  f=>f.packages[0].id='Extra',f=>f.packages[0].id=f.packages[1].id,f=>f.packages[0].version=1,
  f=>f.packages[0].version='1.0\n',f=>f.packages[0].version='1.0?sig=private',
  f=>f.packages[0].sha256='g'.repeat(64),f=>f.packages[0].sha256='f'.repeat(63),f=>f.packages[0].approved=true
 ]){
  const file=packageData(); change(file);
  assert.throws(()=>P.open(JSON.stringify(file)),undefined,String(change));
 }
});

// Before changing a stored field, add an explicit migration. The old format
// and its expected scripts are historical inputs, not generated test data.
const historyFile=name=>fs.readFileSync(path.join(__dirname,'fixtures','project-history',name),'utf8');
for(const v of [1,2,3])test('format '+v+' retains its PowerShell before and after saving a new copy',()=>{
 const original=historyFile('v'+v+'.osdstage.json');
 const expected=historyFile('v'+v+'.powershell.txt').replaceAll('\r\n','\n');
 const {project}=P.open(original);
 const saved=save(project),copy=P.open(saved).project;
 assert.equal(JSON.parse(saved).schemaVersion,v===1?2:v);
 for(const current of [project,copy]){
  const rows=v===3?packageRows():[];
  if(v===3){
   assert(current.reconnectCatalog);
   assert.equal(W.build(current,rows).code,'');
   assert.deepEqual(JSON.parse(JSON.stringify(current.packages)),JSON.parse(original).packages);
   assert(P.comparePackages(current,rows).every(p=>p.status==='unchanged'));
   current.reconnectCatalog=false;
   current.base.source='both';
   current.base.catalog=current.parts.apps.catalog='https://catalog.test/catalog.json';
   current.parts.apps.repoItems=rows.filter(p=>p.type==='App');
  }
  const result=W.build(current,rows);
  assert.equal(result.issues.length,0,JSON.stringify(result.issues));
  assert.equal(result.code.replaceAll('\r\n','\n'),expected);
 }
});

test('each new component and app option requires an explicit project format decision',()=>{
 const schema=P.projectFields(),excluded=['wifiPassword','allowRegistryFallback','repositorySkipRefresh'];
 const components=Object.fromEntries(Object.entries(B.definitions).filter(([,d])=>!d.legacy)
  .map(([id,d])=>[id,Array.from(d.keys).filter(k=>!excluded.includes(k)).sort()]));
 const options=Object.fromEntries(Object.entries(C.defaults().appOptions)
  .filter(([id])=>id!=='DotNetRuntime').map(([id,o])=>[id,Object.keys(o).sort()]));
 for(const [kind,actual] of Object.entries({components,options})){
  const declared=Object.fromEntries(Object.entries(schema[kind]).map(([id,keys])=>[id,keys.sort()]));
  assert.deepEqual(declared,actual,'Classify new '+kind+' as transient or add a format migration with historical defaults.');
 }
});

test('older files use their recorded settings even if the form gains an optional field',t=>{
 const old=B.definitions.updates.keys;
 B.definitions.updates.keys=[...old,'futureChoice'];
 t.after(()=>{B.definitions.updates.keys=old;});
 const text=historyFile('v2.osdstage.json'),project=P.open(text).project;
 assert.equal(W.build(project).code.replaceAll('\r\n','\n'),historyFile('v2.powershell.txt').replaceAll('\r\n','\n'));
 const altered=JSON.parse(text);
 altered.components.find(c=>c.id==='updates').settings.futureChoice=true;
 assert.throws(()=>P.open(JSON.stringify(altered)),/unsupported fields/i);
 assert.throws(()=>P.open(JSON.stringify({...altered,schemaVersion:4})),/needs a newer Builder/);
});

test('the byte limit replaces the standalone list cap only for validated project data',()=>{
 const registry=Array.from({length:251},(_,i)=>({path:'HKLM:\\SOFTWARE\\Example',name:'Value'+i,
  type:'DWord',view:'Registry64',value:String(i)}));
 const project={parts:{registry:{registry}}};
 assert.throws(()=>C.importSettings({schemaVersion:2,registry},APPS),/Invalid list/);
 roundTrip(project);
 const text=save(project);
 for(const change of [r=>r.value=false,r=>r.script='invalid',r=>r.name='Value0']){
  const data=JSON.parse(text);
  change(data.components[0].settings.registry[250]);
  assert.throws(()=>P.open(JSON.stringify(data)));
 }
});

test('5 MiB limit counts UTF-8 bytes and allows a compact file that just fits',()=>{
 const row={path:'HKLM:\\SOFTWARE\\Example',name:'Text',type:'String',view:'Registry64',value:''};
 const project={parts:{registry:{registry:[row]}}};
 const overhead=Buffer.byteLength(JSON.stringify(JSON.parse(save(project))));
 row.value='é'.repeat(Math.floor((P.maxBytes-overhead)/2))+'x'.repeat((P.maxBytes-overhead)%2);
 const text=save(project);
 assert.equal(Buffer.byteLength(text),P.maxBytes);
 assert.equal(P.open(text).project.parts.registry.registry[0].value,row.value);
 assert.throws(()=>P.open(text+' '),/5 MiB/);
 row.value+='x';
 assert.throws(()=>save(project),/exceeds 5 MiB/);
});

test('repository architecture action defaults to Fail and survives project save and reconnect',()=>{
 const project=P.open(savedProject).project;
 assert.equal(project.base.repositoryArchitectureMismatchAction,'Fail');
 assert(!Object.hasOwn(JSON.parse(save(project)).foundation,'repositoryArchitectureMismatchAction'));
 project.base.repositoryArchitectureMismatchAction='Skip';
 const saved=JSON.parse(save(project));
 assert.equal(saved.foundation.repositoryArchitectureMismatchAction,'Skip');
 assert.equal(load(project).base.repositoryArchitectureMismatchAction,'Skip');
 for(const value of ['Ignore',true,'Skip\n',null]){
  saved.foundation.repositoryArchitectureMismatchAction=value;
  assert.throws(()=>P.open(JSON.stringify(saved)),/repositoryArchitectureMismatchAction/);
 }
});
