const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['site/builders/apps.js','site/builders/core.js','site/builders/scopes.js','site/builders/components.js','site/builders/project-model.js','site/builder/workspace-code.js'];
const context=vm.createContext({console,URL,TextEncoder,TextDecoder,Date});
for(const f of files)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const evaluate=s=>vm.runInContext(s,context);
const result=evaluate("WorkspaceCode.build({base:{},parts:{apps:BuilderScopes.appState({selected:['7Zip','Microsoft365Apps']}),updates:{scanOnly:true}}})");
test('readable script has one foundation, native Office parameters and one final check',()=>{
 assert.deepEqual(Array.from(result.issues),[]);
 assert(result.code.includes('    # Configure OSDStage\r\n    Set-OSDStageConfiguration -EnableRepository:$false'));
 assert(result.code.includes('    Add-OSDStage7Zip'));
 assert.match(result.code,/Add-OSDStageMicrosoft365Apps/);
 assert.match(result.code,/-ProductId 'O365ProPlusRetail'/);
 assert.match(result.code,/-Channel 'MonthlyEnterprise'/);
 assert.match(result.code,/-Language @\('nl-nl',\s*'en-us'\)/);
 assert.match(result.code,/-UpdatesEnabled:\$true/);
 assert.doesNotMatch(result.code,/ConfigurationXml|\$officeXmlPath|WriteAllText|<Configuration>/);
 for(const title of ['Prepare PowerShell','Install and import OSDStage','Configure OSDStage','Built-in applications','Windows Update','Validate the staged deployment']){
  assert(result.code.includes('\r\n\r\n    # '+title+'\r\n'),title+' needs one real blank line');
 }
 assert(!result.code.includes('\r\n\r\n\r\n'),'Avoid consecutive structural blank lines');
 assert.match(result.code,/\r\n\r\n    Add-OSDStage(?:7Zip|Microsoft365Apps)\b/);
 assert.equal((result.code.match(/Test-OSDStageDeployment/g)||[]).length,1);
 assert(result.code.indexOf('Add-OSDStageWindowsUpdate')<result.code.indexOf('Test-OSDStageDeployment'));
});
test('only WinPE installations from PowerShell Gallery skip the publisher check',()=>{
 for(const moduleVersion of ['current','1.1.0','1.1.0-rc1','local']){
  const local=moduleVersion==='local';
  const base=local?{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}:{moduleSource:'gallery',moduleVersion};
  context.sourceProject={base,parts:{updates:{scanOnly:true}}};
  const scripts=['Deployment.build','WorkspaceCode.build'].map(build=>{
   const result=evaluate(build+'(sourceProject)');
   assert.deepEqual(Array.from(result.issues),[]);
   if(local)assert.doesNotMatch(result.code,/PSGallery/);
   return result.code;
  });
  scripts.push(evaluate("BuilderScopes.baseCode(sourceProject.base,'stage')"));
  const prepare=evaluate("BuilderScopes.baseCode(sourceProject.base,'prepare')");
  assert.doesNotMatch(prepare,/-SkipPublisherCheck/);
  if(!local)assert.match(prepare,/Install-Module OSDStage -Repository PSGallery/);
  for(const code of scripts){
   assert.match(code,/Import-Module /);
   if(local){
    assert.doesNotMatch(code,/Install-Module|-SkipPublisherCheck/);
    assert.match(code,/Import-Module .*OSDStage\.psd1/);
    continue;
   }
   const installs=code.split(/\r?\n/).filter(line=>line.trimStart().startsWith('Install-Module '));
   assert.equal(installs.length,1);
   const pin=moduleVersion==='current'?'':" -RequiredVersion '"+moduleVersion+"'";
   const prerelease=moduleVersion.includes('-')?' -AllowPrerelease':'';
   assert.equal(installs[0].trim(),'Install-Module OSDStage -Repository PSGallery'+pin+' -Scope CurrentUser -Force -SkipPublisherCheck'+prerelease+' -ErrorAction Stop');
   assert.equal(code.match(/-SkipPublisherCheck/g).length,1);
  }
 }
});
test('workspace supplied Office XML uses the external file without generated configuration',()=>{
 const custom=evaluate("WorkspaceCode.build({base:{},parts:{apps:BuilderScopes.appState({selected:['Microsoft365Apps'],officeMode:'xml',officeXmlPath:'Files\\\\Office.xml'})}})");
 assert.deepEqual(Array.from(custom.issues),[]);
 assert.match(custom.code,/-ConfigurationXml \(Join-Path \$stageFilesRoot 'Files\\Office.xml'\)/);
 assert.doesNotMatch(custom.code,/\$officeXmlPath|WriteAllText|<Configuration>|-Channel|-Language|-ProductId|-Architecture/);
 assert.deepEqual(Array.from(custom.files,f=>f.path),['Files\\Office.xml']);
});
const mixed=evaluate("WorkspaceCode.build({base:{source:'both',catalog:'https://example.test/catalog.json',final:'Reboot',windowsPath:'D:\\\\'},parts:{apps:BuilderScopes.appState({source:'both',catalog:'https://example.test/catalog.json',selected:['7Zip'],repoSelected:['ExampleApp'],repoItems:[{id:'ExampleApp',name:'ExampleApp',architecture:'x64',version:'1',type:'App',status:'ready',blocked:false}]}),fonts:{repositoryIds:'ExampleFont'},filesystem:{files:[{action:'Content',path:'C:\\\\Example\\\\Notes.txt',content:'Line 1\\r\\n#requires is literal file content',encoding:'UTF8',force:false}]},updates:{scanOnly:true}}},[{id:'ExampleApp',type:'App',status:'ready',aliases:[]},{id:'ExampleFont',type:'Font',status:'ready',aliases:[]}])");
test('one repository preflight precedes all workloads and literal file content is unchanged',()=>{
 assert.deepEqual(Array.from(mixed.issues),[]);
 assert.equal((mixed.code.match(/Test-OSDStageRepositoryAvailability/g)||[]).length,1);
 assert(mixed.code.indexOf('Test-OSDStageRepositoryAvailability')<mixed.code.indexOf('Add-OSDStage7Zip'));
 assert(mixed.code.includes('ExampleApp'));assert(mixed.code.includes('ExampleFont'));
 assert(mixed.code.includes("'Line 1\r\n#requires is literal file content'"));
 for(const title of ['Validate repository packages','Built-in applications','Repository applications','Fonts','Files & folders','Windows Update','Validate the staged deployment']){
  assert(mixed.code.includes('\r\n\r\n    # '+title+'\r\n'),title);
 }
 assert(mixed.code.includes("-FinalAction 'Reboot'"));
});
const long=evaluate("WorkspaceCode.formatCommand({name:'Add-OSDStage',params:{Name:Array.from({length:12},(_,i)=>'ExamplePackage'+i)},dest:true},'D:\\\\',true)");
test('long command uses safe parameter and array boundaries',()=>{
 assert(long.includes('Name @(\r\n'));
 assert(long.includes("'ExamplePackage11'\r\n"));
 assert(long.includes("-WindowsPath 'D:\\'"));
});
const wifiPassword="Example'123$!";
context.wifiFixture={base:{},parts:{wifi:{wifiMode:'settings',wifiSSID:'Fixture Wi-Fi',wifiSecurity:'WPA2Personal',wifiPasswordMode:'inline',wifiPassword}}};
const wifi=evaluate('WorkspaceCode.build(wifiFixture)');
test('both deployment generators include inline Wi-Fi credentials only in the stage script',()=>{
 assert.deepEqual(Array.from(wifi.issues),[]);
 for(const code of [wifi.code,evaluate('Deployment.build(wifiFixture)').code]){
  assert.match(code,/-Password 'Example''123\$!'/);
  assert.doesNotMatch(code,/Read-Host 'Wi-Fi password'/);
 }
 const stored=evaluate('Deployment.storageProject(wifiFixture)');
 assert.equal(JSON.stringify(stored).includes(wifiPassword),false);
 assert.equal(stored.parts.wifi.wifiPasswordMode,'inline');
 assert.equal(context.wifiFixture.parts.wifi.wifiPassword,wifiPassword);
 assert.equal(evaluate('WorkspaceCode.build(Deployment.storageProject(wifiFixture))').code,'');
 assert.match(evaluate('WorkspaceCode.build(Deployment.storageProject(wifiFixture))').issues.join(' '),/8–63 printable ASCII/);
 assert.equal(wifi.files.length,0);
});
test('complete x64 deployment rejects incompatible saved installer selections without changing them',()=>{
 for(const id of ['7Zip','MicrosoftTeams','VisualCRedist','DotNetStandaloneRuntime','DotNetDesktopRuntime']){
  context.archFixture={base:{},parts:{apps:evaluate('BuilderScopes.appState({selected:['+JSON.stringify(id)+']})')}};
  for(const arch of ['x64','x86','arm64']){
   context.archFixture.parts.apps.appOptions[id].architecture=arch;
   const built=evaluate('WorkspaceCode.build(archFixture)');
   if(arch==='arm64'){
    assert.equal(built.code,'',id);
    assert.match(built.issues.join(' '),/ARM64 is not compatible with this x64 deployment/);
    assert.equal(context.archFixture.parts.apps.appOptions[id].architecture,'arm64');
   }else{
    assert.deepEqual(Array.from(built.issues),[],id+' '+arch);
    assert(built.code.includes('Add-OSDStage'),id);
    if(arch==='x86')assert.match(built.code,/-Architecture 'x86'/);
   }
  }
 }
 context.archFixture={base:{},parts:{apps:evaluate("BuilderScopes.appState({selected:['VisualCRedist'],appOptions:{VisualCRedist:{architecture:'x86+x64+arm64'}}})")}};
 const mixed=evaluate('WorkspaceCode.build(archFixture)');
 assert.equal(mixed.code,'');
 assert.match(mixed.issues.join(' '),/ARM64 is not compatible/);
 context.archFixture.parts.apps.appOptions.VisualCRedist.architecture='x86+x64';
 const native=evaluate('WorkspaceCode.build(archFixture)');
 assert.deepEqual(Array.from(native.issues),[]);
 assert.match(native.code,/-Architecture 'x86'/);
 // The architecture contract of standalone cmdlet snippets remains unchanged.
 context.archFixture.parts.apps.appOptions.VisualCRedist.architecture='arm64';
 assert.match(evaluate("BuilderScopes.appCode(archFixture.parts.apps,APPS,'stage')"),/-Architecture 'arm64'/);
});
test('SetupComplete installation and the OOBE policy can be selected independently or together',()=>{
 const row=evaluate("BuilderComponents.definitions['oobe-updates'].preset.row");
 for(const [install,value] of [[true,'0'],[false,'1'],[true,'1'],[true,null]]){
  const parts={};
  if(install)parts.updates={scanOnly:false};
  if(value!==null)parts['oobe-updates']={registry:[{...row,value}]};
  context.updateProject={base:{},parts};
  const {code,issues}=evaluate('WorkspaceCode.build(updateProject)');
  assert.deepEqual(Array.from(issues),[]);
  assert.equal((code.match(/Add-OSDStageWindowsUpdate\b/g)||[]).length,Number(install));
  assert.doesNotMatch(code,/-ScanOnly/);
  if(value===null)assert.doesNotMatch(code,/AllowOOBEUpdates/);
  else {
   assert.match(code,/-Name 'AllowOOBEUpdates'/);
   assert(code.includes('-Value ([uint32]'+value+')'));
   if(install)assert(code.indexOf('AllowOOBEUpdates')<code.indexOf('Add-OSDStageWindowsUpdate'));
  }
 }
});
test('Windows settings appear as independent, editable selections with explicit on/off states',()=>{
 const presets=Array.from(evaluate('BuilderCore.registryPresets'));
 for(const value of ['0','1']){
  const parts=Object.fromEntries(presets.map(p=>[p.id,{registry:[{...p.row,value}]}]));
  context.settingCart={base:{},parts};
  const items=evaluate('Deployment.selections(settingCart)');
  assert.equal(items.length,presets.length);
  for(const p of presets){
   const item=items.find(i=>i.type===p.id);
   assert.equal(item.name,p.title);
   assert.equal(item.editable,true);
   const labels=({'windows-sso':['Auto-accept off','Auto-accept on'],
     'start-recommendations':['Shown','Hidden'],'oobe-updates':['Blocked','Allowed']})[p.id]||['Disabled','Enabled'];
   assert.equal(item.detail,labels[value]);
  }
  evaluate("Deployment.removeComponent(settingCart.parts,{type:'first-sign-in'})");
  const got=evaluate('WorkspaceCode.build(settingCart)');
  assert.deepEqual(Array.from(got.issues),[]);
  assert.doesNotMatch(got.code,/EnableFirstLogonAnimation/);
  assert.match(got.code,/VerboseStatus/);
 }
});
test('both deployment exporters keep each Windows setting comment above the selected value after reload',()=>{
 const presets=Array.from(evaluate('BuilderCore.registryPresets')).reverse();
 const custom={...presets[0].row,name:'CustomValue',value:'7',comment:'Untrusted\r\nWrite-Host injected'};
 const roundTrip='Deployment.onlineProject(JSON.parse(JSON.stringify(Deployment.storageProject(presetProject))))';
 for(const offset of [0,1])for(const build of ['Deployment.build','WorkspaceCode.build']){
  const settings=Object.fromEntries(presets.map((p,i)=>[p.id,{registry:[{...p.row,value:String((i+offset)%2)}]}]));
  context.presetProject={base:{windowsPath:'D:\\',moduleVersion:'1.0.0'},parts:{...settings,registry:{registry:[custom]}}};
  const got=evaluate(build+'('+roundTrip+')');
  assert.deepEqual(Array.from(got.issues),[]);
  assert.equal(got.code,evaluate(build+'(presetProject)').code);
  assert.doesNotMatch(got.code,/injected|Untrusted/);
  const lines=got.code.replace(/\x60\r\n\s*/g,'').split('\r\n').map(s=>s.trim());
  const commands=lines.filter(line=>line.startsWith('Add-OSDStageRegistryValue '));
  assert.equal(commands.length,presets.length+1);
  assert.ok(commands.some(line=>line.includes("-Name 'CustomValue'")));
  for(const line of commands)assert.ok(line.includes("-WindowsPath 'D:\\'"));
  for(const preset of presets){
   const value=settings[preset.id].registry[0].value;
   const comment='# '+preset.comments[value];
   assert.equal(lines.filter(line=>line===comment).length,1);
   assert.ok(!lines.includes('# '+preset.title),'Avoid a second heading for '+preset.title);
   const next=lines[lines.indexOf(comment)+1];
   assert.ok(commands.includes(next)&&next.includes("-Name '"+preset.row.name+"'"),comment);
   assert.ok(next.includes('-Value ([uint32]'+value+')'));
  }
 }
});
test('conflicts between presets and custom registry values block both deployment exports',()=>{
 const row=evaluate("BuilderCore.registryPresets.find(p=>p.id==='fast-startup').row");
 const other={...row,path:row.path.replace('HKLM:','HKEY_LOCAL_MACHINE'),name:row.name.toLowerCase(),view:'Registry32',value:'1'};
 context.presetConflict={base:{},parts:{'fast-startup':{registry:[row]},registry:{registry:[other]}}};
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const got=evaluate(build+'(presetConflict)');
  assert.equal(got.code,'');
  assert.match(got.issues.join(' '),/already configured in Fast Startup/i);
 }
});
test('unsupported taskbar enforcement blocks both exporters, including the local module',()=>{
 const taskbarPins=[{kind:'desktopAppId',value:'MSEdge'}];
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const render=(base,taskbarPinMode)=>{
   context.taskbarProject={base,parts:{taskbar:{taskbarPins,taskbarPinMode}}};
   return evaluate(build+'(taskbarProject)');
  };
  const initial=render({moduleVersion:'1.0.0'},'Initial');
  assert.deepEqual(Array.from(initial.issues),[]);
  assert.match(initial.code,/Add-OSDStageTaskbarPins -Pins /);
  assert.doesNotMatch(initial.code,/ContainsKey\('Mode'\)| -Mode /);
  for(const base of [{moduleVersion:'1.0.0'},{moduleVersion:'current'},{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}]){
   const blocked=render(base,'Enforced');
   assert.equal(blocked.code,'');
   assert.match(blocked.issues.join(' '),/initial taskbar/i);
  }
 }
});
const out=path.join(root,'dist','workspace-code-tests');
fs.mkdirSync(out,{recursive:true});
for(const [name,code] of [['office.ps1',result.code],['mixed.ps1',mixed.code],['long.ps1',long],['wifi.ps1',wifi.code]])if(code)fs.writeFileSync(path.join(out,name),'\ufeff'+code);
const featureParts={startmenu:{startMode:'pins',startPins:[],startApplyMode:'recurring'},updates:{drivers:true,driverClassMode:'exclude',driverClasses:'Firmware',scanOnly:true}};
context.featureProject={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:featureParts};
test('new module parameters cannot be exported with a pinned incompatible Gallery version',()=>{
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const incompatible=evaluate(build+'(featureProject)');
  assert.equal(incompatible.code,'');
  assert.match(incompatible.issues.join(' '),/selected module version does not support these options.*Current/);
 }
 // Existing defaults and inclusion filters continue to work with 1.0.0.
 context.legacyProject={base:context.featureProject.base,parts:{startmenu:{startMode:'pins',startPins:[]},updates:{drivers:true,driverClassMode:'include',driverClasses:'Sound'}}};
 assert.deepEqual(Array.from(evaluate('WorkspaceCode.build(legacyProject)').issues),[]);
 assert.doesNotMatch(evaluate('WorkspaceCode.build(legacyProject)').code,/Verify module compatibility|ContainsKey\('ApplyOnce'\)|ContainsKey\('ExcludeDriverClass'\)/);
});
test('both deployment exporters guard the imported module before staging features introduced in 1.1.0',()=>{
 for(const base of [{moduleSource:'gallery',moduleVersion:'current'},{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'},{moduleSource:'gallery',moduleVersion:'1.1.0'}]){
  context.compatibleProject={base,parts:context.featureProject.parts};
  for(const build of ['Deployment.build','WorkspaceCode.build']){
   const got=evaluate(build+'(compatibleProject)');
   assert.deepEqual(Array.from(got.issues),[]);
   if(base.moduleSource==='gallery'){
    assert.match(got.code,/Install-Module OSDStage -Repository PSGallery/);
    assert.doesNotMatch(got.code,/-AllowPrerelease|1\.1\.0-rc/);
    if(base.moduleVersion==='current')assert.doesNotMatch(got.code,/-RequiredVersion/);
    else assert.equal(got.code.split("-RequiredVersion '1.1.0'").length,3);
   }
   assert.doesNotMatch(got.code,/throw '[^']*OSDStage \d+\.\d+\.\d+/);
   const first=got.code.indexOf("ContainsKey('ApplyOnce')");
   const second=got.code.indexOf("ContainsKey('ExcludeDriverClass')");
   assert(first>got.code.indexOf('Import-Module'));
   assert(second>got.code.indexOf('Import-Module'));
   assert(first<got.code.indexOf('Set-OSDStageConfiguration'));
   assert(second<got.code.indexOf('Set-OSDStageConfiguration'));
   assert.match(got.code,/-ApplyOnce:\$false/);
   assert.match(got.code,/-ExcludeDriverClass @\('Firmware'\)/);
   assert.match(got.code,/Get-Command -Name 'OSDStage\\Add-OSDStageStartPins'/);
  }
  if(base.moduleVersion!=='1.1.0')continue;
  const fixture=evaluate('WorkspaceCode.build(compatibleProject)').code;
  fs.writeFileSync(path.join(out,'module-compatibility.ps1'),'\ufeff'+fixture);
 }
});
test('explicit external Start mode requires a compatible module even when applying once',()=>{
 context.externalStart={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:{startmenu:{startMode:'json',startJson:'Files\\Start.json',startApplyMode:'once'}}};
 assert.match(evaluate('WorkspaceCode.build(externalStart)').issues.join(' '),/selected module version does not support these options/);
 context.externalStart.parts.startmenu.startApplyMode='auto';
 assert.deepEqual(Array.from(evaluate('WorkspaceCode.build(externalStart)').issues),[]);
});
test('JSON project round-trip preserves all three modes, upgrades legacy desktop parts and guards both exporters',()=>{
 const pins=[{kind:'desktopAppId',value:'MSEdge'}];
 const startmenu={startEnabled:true,startMode:'pins',startPins:pins,startApplyMode:'recurring'};
 const taskbar={taskbarEnabled:true,taskbarPins:pins,taskbarPinMode:'Initial'};
 const updates={drivers:true,driverClasses:'Firmware\nfirmware\nVendor Audio',driverClassMode:'exclude'};
 const base={moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'};
 for(const parts of [{startmenu,taskbar,updates},{desktop:{...startmenu,...taskbar},updates}]){
  context.inputProject={base,parts};
  context.roundTrip=evaluate('Deployment.onlineProject(JSON.parse(JSON.stringify(Deployment.storageProject(inputProject))))');
  assert.equal(context.roundTrip.parts.startmenu.startApplyMode,'recurring');
  assert.equal(context.roundTrip.parts.taskbar.taskbarPinMode,'Initial');
  assert.equal(context.roundTrip.parts.updates.driverClassMode,'exclude');
  for(const build of ['Deployment.build','WorkspaceCode.build']){
   const result=evaluate(build+'(roundTrip)');
   assert.deepEqual(Array.from(result.issues),[]);
   assert.equal(result.code,evaluate(build+'(inputProject)').code);
   const script=result.code.replace(/\x60\r\n\s*/g,'');
   for(const param of ['ApplyOnce','ExcludeDriverClass']){
    const guard="ContainsKey('"+param+"')";
    assert.equal(script.split(guard).length,2);
    assert(script.indexOf(guard)>script.indexOf('Import-Module'));
    assert(script.indexOf(guard)<script.indexOf('Set-OSDStageConfiguration'));
   }
   assert.match(script,/Add-OSDStageStartPins -Pins .* -ApplyOnce:\$false/);
   assert.match(script,/Add-OSDStageTaskbarPins -Pins /);
   assert.doesNotMatch(script,/ -Mode /);
   assert.match(script,/Add-OSDStageWindowsUpdate -IncludeDrivers -ExcludeDriverClass @\('Firmware',\s*'Vendor Audio'\)/);
   assert.doesNotMatch(script,/ -DriverClass /);
   if(build==='WorkspaceCode.build')fs.writeFileSync(path.join(out,'combined-preview.ps1'),'\ufeff'+result.code);
  }
 }
});
test('saved projects without mode fields keep initial pins and the legacy inclusive driver filter on 1.0.0',()=>{
 const pins=[{kind:'desktopAppId',value:'MSEdge'}];
 context.oldProject={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:{
  desktop:{startEnabled:true,startPins:pins,taskbarEnabled:true,taskbarPins:pins},
  updates:{drivers:true,driverClasses:'Sound'}
 }};
 context.restoredProject=evaluate('Deployment.onlineProject(JSON.parse(JSON.stringify(Deployment.storageProject(oldProject))))');
 assert.equal(context.restoredProject.parts.startmenu.startApplyMode,'auto');
 assert.equal(context.restoredProject.parts.taskbar.taskbarPinMode,'Initial');
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const got=evaluate(build+'(restoredProject)');
  assert.deepEqual(Array.from(got.issues),[]);
  assert.match(got.code,/Add-OSDStageStartPins -Pins /);
  assert.match(got.code,/Add-OSDStageTaskbarPins -Pins /);
  assert.match(got.code,/ -DriverClass @\('Sound'\)/);
  assert.doesNotMatch(got.code,/ContainsKey\(| -ApplyOnce| -Mode | -ExcludeDriverClass/);
 }
});
test('one incompatible mode by itself blocks export, including inferred inline Start JSON',()=>{
 for(const parts of [{startmenu:featureParts.startmenu},{updates:featureParts.updates},
  {startmenu:{startMode:'inline',startInlineJson:'{"pinnedList":[],"applyOnce":false}'}}]){
  context.oldVersion={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts};
  for(const build of ['Deployment.build','WorkspaceCode.build']){
   const got=evaluate(build+'(oldVersion)');
   assert.equal(got.code,'');
   assert.match(got.issues.join(' '),/selected module version does not support these options/);
  }
 }
});
test('the full legacy script generator also checks feature compatibility before staging',()=>{
 const settings={...context.featureProject.parts.startmenu,...context.featureProject.parts.updates,startEnabled:true,updates:true,moduleVersion:'1.0.0'};
 context.legacySettings=settings;
 assert.throws(()=>evaluate('BuilderCore.generate({...BuilderCore.defaults(),...legacySettings},APPS,"stage")'),/selected module version does not support these options/);
 context.legacySettings.moduleSource='local';
 context.legacySettings.modulePath='Files\\OSDStage\\OSDStage.psd1';
 const script=evaluate('BuilderCore.generate({...BuilderCore.defaults(),...legacySettings},APPS,"stage")');
 assert(script.indexOf("ContainsKey('ApplyOnce')")<script.indexOf('Set-OSDStageConfiguration'));
 assert(script.indexOf("ContainsKey('ExcludeDriverClass')")<script.indexOf('Set-OSDStageConfiguration'));
});
test('cart exposes the actual exported Start mode and driver selection before download',()=>{
 const detail=(key,value)=>evaluate('Deployment.selections('+JSON.stringify({base:{},parts:{[key]:value}})+')[0].detail');
 const pins=[{kind:'desktopAppId',value:'MSEdge'}];
 assert.equal(detail('startmenu',{startMode:'pins',startPins:pins}),'1 pin · Apply once');
 assert.equal(detail('startmenu',{startMode:'pins',startPins:pins,startApplyMode:'recurring'}),'1 pin · Every sign-in');
 assert.equal(detail('startmenu',{startMode:'inline',startInlineJson:'{"pinnedList":[],"applyOnce":false}'}),'Empty pin list · Every sign-in');
 assert.equal(detail('startmenu',{startMode:'json',startJson:'Files\\Start.json'}),'JSON file · Use JSON setting');
 assert.equal(detail('updates',{drivers:true,driverClasses:'Firmware',driverClassMode:'exclude'}),'Install updates · Drivers except Firmware · 30 min');
 assert.equal(detail('updates',{drivers:true,driverClasses:'Networking',scanOnly:true}),'Scan only · Only Networking drivers · 30 min');
 assert.equal(detail('updates',{drivers:true}),'Install updates · Include drivers · 30 min');
});

const brandBase={source:'both',catalog:'https://example.test/catalog.json',moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1',windowsPath:'D:\\'};
const brandRows=[{id:'Org-Wall',type:'Wallpaper',aliases:['WallAlias']},{id:'Org-Lock',type:'LockScreen'}].map(row=>({...row,verified:true,status:'ready',architecture:'any'}));
const imageParts={wallpaper:{repositoryIds:'Org-Wall'},lockscreen:{repositoryIds:'Org-Lock'}};
function withImages(build,parts=imageParts,rows=brandRows,base=brandBase){
 context.brandProject={base,parts};
 context.brandRows=rows;
 return evaluate(build+'(brandProject,brandRows)');
}
test('image packages are independent and require a separate explicit opt-in on each selection',()=>{
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  for(const [wall,lock] of [[true,false],[false,true],[false,false],[true,true],[null,true],[false,null]]){
   const parts={};
   if(wall!==null)parts.wallpaper={...imageParts.wallpaper,allowRegistryFallback:wall};
   if(lock!==null)parts.lockscreen={...imageParts.lockscreen,allowRegistryFallback:lock};
   const result=withImages(build,parts);
   assert.deepEqual(Array.from(result.issues),[]);
   const script=result.code.replace(/\x60\r\n\s*/g,'');
   const commands=script.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith('Add-OSDStage'));
   assert.equal(commands.length,Object.keys(parts).length);
   for(const [name,id,enabled] of [['Wallpaper','Org-Wall',wall],['LockScreen','Org-Lock',lock]]){
    const command=commands.find(c=>c.startsWith('Add-OSDStage'+name+' '));
    if(enabled===null){assert.equal(command,undefined);continue;}
    assert(command.includes("-PackageId '"+id+"'"),command);
    assert(command.includes("-WindowsPath 'D:\\'"),command);
    assert.equal(command.includes(' -AllowRegistryFallback'),enabled);
    assert(script.includes(".Attributes.ValidValues -notcontains '"+name+"'"));
    assert(script.indexOf("ContainsKey('PackageId')")<script.indexOf('Set-OSDStageConfiguration'));
   }
   assert.doesNotMatch(script,/\bAdd-OSDStage -Name|Install\.ps1|Install-Module -Name OSDStage/);
   if(build==='WorkspaceCode.build'&&wall===true&&lock===false){
    fs.writeFileSync(path.join(out,'personalization.ps1'),'\ufeff'+result.code);
    assert.equal(script.split('Test-OSDStageRepositoryAvailability').length,2);
    assert(script.includes("-Name @('Org-Wall', 'Org-Lock')"));
   }
   const storage=evaluate('Deployment.storageProject(brandProject)');
   for(const k of Object.keys(parts)){
    assert.equal(storage.parts[k].allowRegistryFallback,false);
    assert.equal(parts[k].allowRegistryFallback,k==='wallpaper'?wall:lock);
   }
  }
  const defaultScript=withImages(build).code;
  assert(defaultScript.includes('Add-OSDStageWallpaper'));
  assert.doesNotMatch(defaultScript,/AllowRegistryFallback/);
 }
});
test('image packages reject incorrect catalogs, unverified states, ambiguous IDs and generic staging',()=>{
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const reject=(parts,rows,base)=>{
   const got=withImages(build,parts,rows,base);
   assert.equal(got.code,'',JSON.stringify({parts,rows}));
   assert(got.issues.length);
  };
  for(const moduleVersion of ['1.0.0','1.0.1','1.0.3-rc1','0.52.0'])reject(imageParts,brandRows,{...brandBase,moduleSource:'gallery',moduleVersion});
  for(const moduleVersion of ['current','1.1.0','1.1.1','1.10.0','2.0.0']){
   const got=withImages(build,imageParts,brandRows,{...brandBase,moduleSource:'gallery',moduleVersion});
   assert.deepEqual(Array.from(got.issues),[]);
   assert.match(got.code,/Add-OSDStageWallpaper/);
   assert.match(got.code,/Add-OSDStageLockScreen/);
   assert.doesNotMatch(got.code,/-AllowPrerelease/);
  }
  for(const row of [{type:'Script'},{type:'LockScreen'},{status:'index'},{blocked:true},{verified:false},{verified:undefined}]){
   reject(imageParts,[{...brandRows[0],...row},brandRows[1]]);
  }
  reject(imageParts,[]);
  reject(imageParts,[...brandRows,brandRows[0]]);
  for(const repositoryIds of ['Org-Wall','WallAlias'])reject({scripts:{repositoryIds}});
  for(const repositoryIds of ['Org-Lock','WallAlias','Org-Wall\nOrg-Lock','A..B',"id';Write-Warning 'x",'a'.repeat(181)]){
   reject({wallpaper:{repositoryIds}});
  }
  reject({wallpaper:{...imageParts.wallpaper,allowRegistryFallback:'true'}});
 }
});

test('app compatibility checks match the Builder module notes for newly supported versions',()=>{
 for(const [id,options] of [['DotNetDesktopRuntime',{channel:'11.0'}],['ZoomWorkplace',{architecture:'x86'}]]){
  context.versionedApp={id,options};
  const apps=evaluate("BuilderScopes.appState({selected:[versionedApp.id],appOptions:{[versionedApp.id]:versionedApp.options}})");
  for(const build of ['Deployment.build','WorkspaceCode.build']){
   context.appProject={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:{apps}};
   assert.match(evaluate(build+'(appProject)').issues.join(' '),/selected module version does not support these options/);
   for(const base of [{},{moduleSource:'gallery',moduleVersion:'1.1.0'},{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}]){
    context.appProject.base=base;
    const result=evaluate(build+'(appProject)');
    assert.deepEqual(Array.from(result.issues),[]);
    assert.match(result.code,/Version -lt \[version\]'1\.1\.0'/);
   }
  }
 }
});
test('a typed image cannot be imported as a generic application',()=>{
 for(const image of brandRows){
  const selection={source:'repository',catalog:brandBase.catalog,repoSelected:[image.id],repoItems:[image]};
  context.injected=selection;
  assert.throws(()=>evaluate('BuilderCore.commands(BuilderScopes.appState(injected),APPS,"stage")'),/dedicated Wallpaper/);
  const apps=evaluate('BuilderScopes.appState(injected)');
  for(const build of ['Deployment.build','WorkspaceCode.build'])assert.equal(withImages(build,{apps},[]).code,'');
 }
});
test('Gallery 1.0.0 cannot look up fonts, certificates or drivers in a catalog containing image manifests',()=>{
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  for(const [key,type] of [['fonts','Font'],['certificates','Certificate'],['drivers','Driver']]){
   const parts={[key]:{repositoryIds:'MyPackage'}};
   const row={id:'MyPackage',type,status:'ready',architecture:'any',verified:true};
   for(const moduleVersion of ['1.0.0','1.0.1']){
    const gallery={...brandBase,moduleSource:'gallery',moduleVersion};
    assert(withImages(build,parts,[row],gallery).code);
    for(const image of brandRows){
     const rows=[row,image];
     const result=withImages(build,parts,rows,gallery);
     assert.equal(result.code,'');
     assert.match(result.issues.join(' '),/selected module version cannot stage.*separate catalog.*Current/);
     for(const version of ['current','1.1.0'])assert(withImages(build,parts,rows,{...gallery,moduleVersion:version}).code);
     assert(withImages(build,parts,rows,brandBase).code);
     assert(withImages(build,{startmenu:{startMode:'pins',startPins:[{kind:'desktopAppId',value:'MSEdge'}]}},rows,gallery).code);
    }
   }
  }
 }
});
test('a blocked package cannot be exported by ID or alias, including from a restored selection',()=>{
 const rows=[{id:'Broken',aliases:['OldName'],type:'Font',status:'error',blocked:true,error:'ARM64 manifest failed validation'},{id:'Valid',type:'Font',status:'ready'}];
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  for(const id of ['Broken','oldname']){
   const result=withImages(build,{fonts:{repositoryIds:id}},rows);
   assert.equal(result.code,'');
   assert.match(result.issues.join(' '),/ARM64/);
  }
  assert(withImages(build,{fonts:{repositoryIds:'Valid'}},rows).code);
 }
});

test('Foundation only supplies changed output folders in both deployment scripts',()=>{
 const modules=[{}, {moduleSource:'gallery',moduleVersion:'1.1.0'}, {moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}];
 for(const source of modules){
  for(const name of ['Deployment','WorkspaceCode']){
   const build=folders=>{
    const project={base:{...source,...folders},parts:{updates:{scanOnly:true}}};
    const result=evaluate(name+'.build('+JSON.stringify(project)+')');
    assert.deepEqual(Array.from(result.issues),[]);
    return result.code;
   };
   for(const defaults of [{},{logDirectory:' ',resultDirectory:''},{logDirectory:'%ProgramData%\\OSDStage\\Logs\\',resultDirectory:'%ProgramData%\\OSDStage\\Results'}]){
    assert.doesNotMatch(build(defaults),/-(?:Log|Result)(?:Directory|Path)\b/);
   }
   const log=build({logDirectory:"%ProgramData%/Team's Logs/"});
   assert(log.includes("-LogDirectory '%ProgramData%\\Team''s Logs'"));
   assert.doesNotMatch(log,/-ResultDirectory|-LogPath|-ResultPath|Runtime\.log/);
   const results=build({resultDirectory:'D:\\'});
   assert(results.includes("-ResultDirectory 'D:\\'"));
   assert.doesNotMatch(results,/-LogDirectory|-LogPath|-ResultPath|Latest\.json/);
   const both=build({logDirectory:'C:\\Deployment.v1\\Logs\\',resultDirectory:'%ProgramData%\\Deployment\\Results'});
   assert(both.includes("-LogDirectory 'C:\\Deployment.v1\\Logs'"));
   assert(both.includes("-ResultDirectory '%ProgramData%\\Deployment\\Results'"));
   assert.equal((both.match(/Set-OSDStageConfiguration/g)||[]).length,1);
   const legacy=build({logPath:'C:\\Logs\\custom.log',resultPath:'C:\\Shared\\Latest.json'});
   assert(legacy.includes("-LogPath 'C:\\Logs\\custom.log'"));
   assert(legacy.includes("-ResultDirectory 'C:\\Shared'"));
  }
 }
 const folders={logDirectory:'C:\\Logs',resultDirectory:'D:\\Results'};
 assert.doesNotMatch(evaluate('BuilderScopes.baseCode('+JSON.stringify(folders)+',"prepare")'),/-(?:Log|Result)(?:Directory|Path)\b/);
});
test('pinned older Gallery releases receive equivalent file paths',()=>{
 for(const name of ['Deployment','WorkspaceCode']){
  const base={moduleSource:'gallery',moduleVersion:'1.0.0',logDirectory:'D:\\',resultDirectory:'%ProgramData%\\Deployment\\Results\\'};
  const result=evaluate(name+'.build('+JSON.stringify({base,parts:{updates:{scanOnly:true}}})+')');
  assert.deepEqual(Array.from(result.issues),[]);
  assert(result.code.includes("-LogPath 'D:\\Runtime.log'"));
  assert(result.code.includes("-ResultPath '%ProgramData%\\Deployment\\Results\\Latest.json'"));
  assert.doesNotMatch(result.code,/-(?:Log|Result)Directory\b/);
 }
});
test('Foundation rejects file names and invalid output folders before script generation',()=>{
 for(const key of ['logDirectory','resultDirectory']){
  for(const value of ['C:\\Logs\\Runtime.log','C:\\Results\\Latest.json','C:\\DeliveryReport.html','relative','C:','C:\\..\\Logs','%ProgramData%\\Bad*Name','D:\\NUL','C:\\Logs\nBad']){
   const project={base:{[key]:value},parts:{updates:{scanOnly:true}}};
   const result=evaluate('WorkspaceCode.build('+JSON.stringify(project)+')');
   assert.equal(result.code,'',value);
   assert(result.issues.some(error=>error.startsWith(key==='logDirectory'?'Log folder:':'Results folder:')),value);
  }
 }
});

test('repository architecture Skip is explicit, guarded before preflight and limited to apps and scripts',()=>{
 const skip={...brandBase,repositoryArchitectureMismatchAction:'Skip'};
 const rows=[{id:'ExampleScript',type:'Script',architecture:'x64',status:'ready',verified:true}];
 const parts={scripts:{repositoryIds:'ExampleScript'}};
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const strict=withImages(build,parts,rows);
  assert.deepEqual(Array.from(strict.issues),[]);
  assert.doesNotMatch(strict.code,/RepositoryArchitectureMismatchAction/);
  const opted=withImages(build,parts,rows,skip);
  assert.deepEqual(Array.from(opted.issues),[]);
  const script=opted.code;
  const guard=script.indexOf(".Parameters.ContainsKey('RepositoryArchitectureMismatchAction')");
  const setting=script.indexOf("-RepositoryArchitectureMismatchAction 'Skip'");
  assert(guard>script.indexOf('Import-Module ')&&guard<setting);
  assert(setting<script.indexOf('Test-OSDStageRepositoryAvailability'));
  assert.match(script,/ExampleScript/);
  assert.equal((script.match(/-RepositoryArchitectureMismatchAction 'Skip'/g)||[]).length,1);
  const gallery=withImages(build,parts,rows,{...skip,moduleSource:'gallery'});
  assert.equal(gallery.code,'');
  assert.match(gallery.issues.join(' '),/Local module/);
  const broken=withImages(build,parts,[{...rows[0],status:'error'}],skip);
  assert.equal(broken.code,'');
  const typed=withImages(build,{wallpaper:{...imageParts.wallpaper,allowRegistryFallback:false}},brandRows,skip);
  assert.deepEqual(Array.from(typed.issues),[]);
  assert.doesNotMatch(typed.code,/RepositoryArchitectureMismatchAction/);
 }
 context.skipBase=skip;
 const stage=evaluate("BuilderScopes.baseCode(skipBase,'stage')");
 assert.match(stage,/-RepositoryArchitectureMismatchAction 'Skip'/);
 assert.doesNotMatch(stage,/PSGallery|Install-Module|Install-PackageProvider/);
 assert.doesNotMatch(evaluate("BuilderScopes.baseCode(skipBase,'prepare')"),/RepositoryArchitectureMismatchAction/);
});
