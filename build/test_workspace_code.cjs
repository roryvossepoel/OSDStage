const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['site/builders/apps.js','site/builders/core.js','site/builders/scopes.js','site/builders/components.js','site/builders/project-model.js','site/workspace-preview/workspace-code.js'];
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
const out=path.join(root,'dist','workspace-code-tests');
fs.mkdirSync(out,{recursive:true});
for(const [name,code] of [['office.ps1',result.code],['mixed.ps1',mixed.code],['long.ps1',long],['wifi.ps1',wifi.code]])if(code)fs.writeFileSync(path.join(out,name),'\ufeff'+code);
const featureParts={startmenu:{startMode:'pins',startPins:[],startApplyMode:'recurring'},updates:{drivers:true,driverClassMode:'exclude',driverClasses:'Firmware',scanOnly:true}};
context.featureProject={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:featureParts};
test('new module parameters cannot be exported with a pinned incompatible Gallery version',()=>{
 for(const build of ['Deployment.build','WorkspaceCode.build']){
  const incompatible=evaluate(build+'(featureProject)');
  assert.equal(incompatible.code,'');
  assert.match(incompatible.issues.join(' '),/require OSDStage 1\.0\.1 or later/);
 }
 // Existing defaults and inclusion filters continue to work with 1.0.0.
 context.legacyProject={base:context.featureProject.base,parts:{startmenu:{startMode:'pins',startPins:[]},updates:{drivers:true,driverClassMode:'include',driverClasses:'Sound'}}};
 assert.deepEqual(Array.from(evaluate('WorkspaceCode.build(legacyProject)').issues),[]);
 assert.doesNotMatch(evaluate('WorkspaceCode.build(legacyProject)').code,/Verify module compatibility|ContainsKey\('ApplyOnce'\)|ContainsKey\('ExcludeDriverClass'\)/);
});
test('both deployment exporters guard the actual imported module before staging preview-only features',()=>{
 for(const base of [{moduleSource:'gallery',moduleVersion:'current'},{moduleSource:'gallery',moduleVersion:'1.0.1-preview1'},{moduleSource:'gallery',moduleVersion:'1.0.1'},{moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'}]){
  context.compatibleProject={base,parts:context.featureProject.parts};
  for(const build of ['Deployment.build','WorkspaceCode.build']){
   const got=evaluate(build+'(compatibleProject)');
   assert.deepEqual(Array.from(got.issues),[]);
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
  const fixture=evaluate('WorkspaceCode.build(compatibleProject)').code;
  fs.writeFileSync(path.join(out,'module-compatibility.ps1'),'\ufeff'+fixture);
 }
});
test('explicit external Start mode requires a compatible module even when applying once',()=>{
 context.externalStart={base:{moduleSource:'gallery',moduleVersion:'1.0.0'},parts:{startmenu:{startMode:'json',startJson:'Files\\Start.json',startApplyMode:'once'}}};
 assert.match(evaluate('WorkspaceCode.build(externalStart)').issues.join(' '),/require OSDStage 1\.0\.1/);
 context.externalStart.parts.startmenu.startApplyMode='auto';
 assert.deepEqual(Array.from(evaluate('WorkspaceCode.build(externalStart)').issues),[]);
});
test('the full legacy script generator also checks feature compatibility before staging',()=>{
 const settings={...context.featureProject.parts.startmenu,...context.featureProject.parts.updates,startEnabled:true,updates:true,moduleVersion:'1.0.0'};
 context.legacySettings=settings;
 assert.throws(()=>evaluate('BuilderCore.generate({...BuilderCore.defaults(),...legacySettings},APPS,"stage")'),/require OSDStage 1\.0\.1/);
 context.legacySettings.moduleVersion='1.0.1';
 const script=evaluate('BuilderCore.generate({...BuilderCore.defaults(),...legacySettings},APPS,"stage")');
 assert(script.indexOf("ContainsKey('ApplyOnce')")<script.indexOf('Set-OSDStageConfiguration'));
 assert(script.indexOf("ContainsKey('ExcludeDriverClass')")<script.indexOf('Set-OSDStageConfiguration'));
});
