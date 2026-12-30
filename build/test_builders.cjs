'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../site/builders/core.js'),B=require('../site/builders/components.js'),Z=require('../site/builders/zip.js');
const ctx={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../site/builders/apps.js'),'utf8')+';this.apps=APPS;',ctx);const apps=JSON.parse(JSON.stringify(ctx.apps));let tests=0;
function test(name,fn){fn();console.log('PASS '+name);tests++;}
const base=()=>({...C.defaults(),baseOnly:true});
test('base has no unsolicited apps and generates an explicit component insertion point',()=>{const s=base();assert.deepEqual(s.selected,[]);assert.equal(s.updates,false);const code=C.generate(s,apps,'stage');assert.ok(code.indexOf('Import-Module')<code.indexOf('# === BEGIN CONFIGURATION COMPONENTS ==='));assert.doesNotMatch(code,/@destination|\$destination|Out-Host|Get-Command|\$requirements|function Resolve-/);assert.ok(code.indexOf('# === BEGIN CONFIGURATION COMPONENTS ===')<code.indexOf('\r\nTest-OSDStageDeployment '));});
test('component state never carries apps, final action or other components',()=>{const input={...base(),selected:['7Zip'],final:'Shutdown',wifi:true,wifiPath:'Files\\WiFi.xml',registry:[{path:'HKLM:\\SOFTWARE\\X',name:'A',type:'String',view:'Registry64',value:'1'}]};const s=B.state('wifi',input);assert.deepEqual(s.selected,[]);assert.equal(s.final,'None');assert.deepEqual(s.registry,[]);const code=B.generate('wifi',input);assert.ok(!code.includes('Install-Module'));assert.ok(!code.includes('FinalAction'));assert.ok(!code.includes('Add-OSDStage7Zip'));});
test('file components use one cmdlet with a script-relative or absolute path',()=>{const code=B.generate('wifi',{wifiMode:'xml',wifiPath:'Files\\WiFi.xml'});assert.equal(code,"Add-OSDStageWiFiProfile -Path (Join-Path $PSScriptRoot 'Files\\WiFi.xml')\r\n");});
test('registry output is only the requested cmdlet with a short switch',()=>{assert.equal(B.generate('registry',{registry:[{path:'HKEY_LOCAL_MACHINE\\SOFTWARE\\Example',name:'Setting',type:'String',value:'Text',view:'Registry64'}]}),"Add-OSDStageRegistryValue -Path 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Example' -Name 'Setting' -Type 'String' -Value 'Text' -Registry64\r\n");});
test('Boolean parameters keep explicit values while false switches are omitted',()=>{assert.equal(C.line({name:'Set-OSDStageConfiguration',params:{EnableBuiltIns:true,EnableRepository:false}}),'Set-OSDStageConfiguration -EnableBuiltIns:$true -EnableRepository:$false');assert.equal(C.line({name:'Add-OSDStageWindowsUpdate',params:{IncludeDrivers:true,ScanOnly:false}}),'Add-OSDStageWindowsUpdate -IncludeDrivers');});
test('custom Windows target is explicit on every staging and validation command',()=>{const s={...base(),selected:['7Zip'],windowsPath:'D:\\'};const code=C.generate(s,apps,'stage');assert.match(code,/Add-OSDStage7Zip[^\r\n]+-WindowsPath 'D:\\'/);assert.match(code,/Test-OSDStageDeployment -ThrowOnFailure -WindowsPath 'D:\\'/);assert.doesNotMatch(code,/@destination|Out-Host/);});
test('repository preflight is retained before staging',()=>{const s={...base(),source:'both',catalog:'https://example.com/catalog.json',repoSelected:['ExampleApp'],repoItems:[{id:'ExampleApp',name:'Example app',architecture:'x64',status:'index',blocked:false}]};const code=C.generate(s,apps,'stage');assert.ok(code.indexOf('Test-OSDStageRepositoryAvailability')<code.indexOf('\r\nAdd-OSDStage -Name'));assert.match(code,/Test-OSDStageRepositoryAvailability -Name @\('ExampleApp'\) -ThrowOnFailure/);});
test('Wi-Fi password stays local and is not needed for an open network',()=>{let s={wifiMode:'settings',wifiSSID:"Rory's network",wifiSecurity:'WPA2Personal'};assert.match(B.generate('wifi',s),/Read-Host 'Wi-Fi password' -AsSecureString/);assert.match(B.generate('wifi',s),/-SSID 'Rory''s network'/);s.wifiSecurity='Open';assert.ok(!B.generate('wifi',s).includes('Read-Host'));});
test('HKCU and data injection are rejected or quoted',()=>{const s={registry:[{path:'HKCU:\\Software\\X',name:'X',type:'String',view:'Registry64',value:'1'}]};assert.throws(()=>B.generate('registry',s));s.registry[0].path='HKEY_LOCAL_MACHINE\\SOFTWARE\\X';s.registry[0].value="'; Stop-Computer; '";assert.match(B.generate('registry',s),/-Value '''; Stop-Computer; '''/);});
test('empty components cannot be downloaded',()=>{assert.throws(()=>B.generate('registry',{}));assert.throws(()=>B.generate('certificates',{}));assert.throws(()=>B.generate('wifi',{}));});
test('certificate builder accepts repository IDs only, including when old file settings remain',()=>{const old={certificateSource:'files',certificates:[{path:'Files\\root.cer',store:'Root'}]};assert.throws(()=>B.generate('certificates',old),/Enter package IDs/);const input={...old,repositoryIds:'RootCA\nIntermediateCA',repositorySkipRefresh:true};const code=B.generate('certificates',input);assert.match(code,/Add-OSDStageCertificate -Id 'RootCA' -SkipCacheRefresh/);assert.match(code,/Add-OSDStageCertificate -Id 'IntermediateCA' -SkipCacheRefresh/);assert.doesNotMatch(code,/-Path|-Store/);assert.deepEqual(C.requiredFiles(B.state('certificates',input),[]),[]);for(const id of ['C:\\root.cer','Files/root.cer','https://example.org/root.cer'])assert.throws(()=>B.generate('certificates',{repositoryIds:id}));});
test('both .NET runtime variants remain distinct',()=>{const s={...base(),selected:['DotNetRuntime'],dotnetRuntime:true,dotnetDesktop:true};assert.deepEqual(C.commands(s,apps,'stage').map(c=>c.params.RuntimeType),['Runtime','Desktop']);});
test('Legacy MatchOS Office must explicitly use XML or reset the unsupported setting',()=>{const s={...base(),selected:['Microsoft365Apps'],officeMode:'matchos'};for(const phase of ['stage','prepare'])assert.throws(()=>C.generate(s,apps,phase),/require a supplied Office XML file/);});
test('unknown imported selections remain visible and block generation',()=>{const s={...base(),selected:['FutureApp']};const restored=C.importSettings(JSON.parse(JSON.stringify(s)),apps);assert.ok(restored.selected.includes('FutureApp'));assert.throws(()=>C.generate(restored,apps,'stage'));});
test('deployment export retains the two-script layout',()=>{const files=C.packageFiles(base(),apps);assert.ok(files['Stage-OSDStage.ps1'].includes('BEGIN CONFIGURATION COMPONENTS'));assert.ok(files['Prepare-OSDStage.ps1']);assert.ok(files['Files/README.txt']);assert.ok(Z.create(files).length>100);});
test('component command and parameter contracts exist in module',()=>{const examples=[['wifi',{wifiMode:'settings',wifiSSID:'Example'}],['registry',{registry:[{path:'HKLM:\\SOFTWARE\\X',name:'A',type:'DWord',value:'1',view:'Registry64'}]}],['certificates',{repositoryIds:'IntermediateCA'}]];for(const [type,input]of examples)for(const c of B.commands(type,input)){const src=fs.readFileSync(path.join(__dirname,'../Public',c.name+'.ps1'),'utf8');for(const k of Object.keys(c.params))assert.ok(src.includes('$'+k),c.name+' -'+k);}});

test('inbox cleanup parses pasted package names and keeps the first case-insensitive occurrence',()=>{
 const text='Microsoft.BingWeather, Microsoft.BingNews;\r\nMicrosoft.Xbox.TCUI Microsoft.GamingApp\tmicrosoft.bingweather';
 const expected=['Microsoft.BingWeather','Microsoft.BingNews','Microsoft.Xbox.TCUI','Microsoft.GamingApp'];
 assert.deepEqual(B.parseInboxPackages(text),expected);
 const input={inboxMode:'custom',inboxRemove:text,inboxDiagnose:true};
 assert.deepEqual(B.validate('inbox',input),[]);
 assert.deepEqual(B.commands('inbox',input)[0].params,{Remove:expected,DiagnoseOnly:true});
 assert.match(B.generate('inbox',input),/-Remove /);
 assert.match(B.generate('inbox',input),/-DiagnoseOnly\b/);
 for(const invalid of ['Bad..Name','Microsoft.*','/Microsoft.Name',"Microsoft.Name'"]){
  assert.equal(B.validInboxPackage(invalid),false);
  assert.throws(()=>B.generate('inbox',{inboxMode:'custom',inboxRemove:'Microsoft.BingWeather;'+invalid}),/Invalid package names/);
 }
 assert.throws(()=>B.generate('inbox',{inboxMode:'custom',inboxRemove:' ;,\n\t '}),/at least one/i);
});
test('inbox cleanup legacy preset remains fixed and editable without changing the module contract',()=>{
 const native=fs.readFileSync(path.join(__dirname,'../Public/Add-OSDStageWindowsInboxCleanup.ps1'),'utf8');
 const block=native.match(/\$selected = if \(\$PSCmdlet\.ParameterSetName -eq 'Preset'\) \{\s*@\(([\s\S]*?)\)\s*\}/);
 assert.ok(block,'Expected the original native Tested13 list');
 const names=Array.from(block[1].matchAll(/'([^']+)'/g),m=>m[1]);
 assert.equal(names.length,13);
 assert.deepEqual(B.inboxPackages({inboxMode:'preset'}),names);
 assert.deepEqual(B.commands('inbox',{inboxMode:'preset',inboxDiagnose:true})[0].params,{Preset:'Tested13',DiagnoseOnly:true});
 const explicit={inboxMode:'custom',inboxRemove:names.slice(1).join('\n'),inboxDiagnose:false};
 assert.deepEqual(B.commands('inbox',explicit)[0].params.Remove,names.slice(1));
 assert.equal(B.commands('inbox',explicit)[0].params.Preset,undefined);
});
test('optional features normalize pasted lists without changing the command contract',()=>{
 const input={featuresEnable:'TelnetClient, NetFx3;\r\ntelnetclient',featuresDisable:'WorkFolders-Client SMB1Protocol\tworkfolders-client'};
 assert.deepEqual(B.validate('features',input),[]);
 const command=B.commands('features',input);
 assert.equal(command.length,1);
 assert.equal(command[0].name,'Add-OSDStageWindowsFeature');
 assert.deepEqual(command[0].params,{Enable:['TelnetClient','NetFx3'],Disable:['WorkFolders-Client','SMB1Protocol']});
 assert.deepEqual(B.commands('features',{featuresEnable:'',featuresDisable:'SMB1Protocol'})[0].params,{Disable:['SMB1Protocol']});
 assert.deepEqual(B.commands('features',{featuresEnable:'NetFx3',featuresDisable:''})[0].params,{Enable:['NetFx3']});
 assert.throws(()=>B.generate('features',{}));
 assert.throws(()=>B.generate('features',{featuresEnable:'NetFx3;TelnetClient',featuresDisable:'NETFX3'}),/enabled and disabled/);
 assert.throws(()=>B.generate('features',{featuresEnable:'Bad*Name'}),/valid feature/);
 assert.throws(()=>B.generate('features',{featuresEnable:'x'.repeat(257)}),/256 characters/);
});

test('capabilities accept literal identities and normalize separate action lists',()=>{
 const input={capabilitiesAdd:'XPS.Viewer~~~~0.0.1.0,Language.Basic~~~nl-NL~0.0.1.0;\r\nxps.viewer~~~~0.0.1.0',capabilitiesRemove:'OpenSSH.Client~~~~0.0.1.0 VBSCRIPT~~~~\tVBSCRIPT~~~~'};
 assert.deepEqual(B.validate('capabilities',input),[]);
 assert.deepEqual(B.commands('capabilities',input).map(c=>[c.name,c.params]),[
  ['Add-OSDStageWindowsCapability',{Name:['XPS.Viewer~~~~0.0.1.0','Language.Basic~~~nl-NL~0.0.1.0'],Action:'Add'}],
  ['Add-OSDStageWindowsCapability',{Name:['OpenSSH.Client~~~~0.0.1.0','VBSCRIPT~~~~'],Action:'Remove'}]
 ]);
 assert.throws(()=>B.generate('capabilities',{}));
 assert.throws(()=>B.generate('capabilities',{capabilitiesAdd:'XPS.Viewer~~~~0.0.1.0',capabilitiesRemove:'xps.viewer~~~~0.0.1.0'}),/enabled and disabled/);
 for(const name of ['XPS.Viewer','Bad*Name~~~~','Bad:Name~~~~','~MissingName','a'.repeat(256)+'~'])assert.throws(()=>B.generate('capabilities',{capabilitiesAdd:name}),/exact Windows capability names/);
 for(const [input,action,name] of [
  [{capabilitiesAdd:'XPS.Viewer~~~~0.0.1.0',capabilitiesRemove:''},'Add','XPS.Viewer~~~~0.0.1.0'],
  [{capabilitiesAdd:'',capabilitiesRemove:'VBSCRIPT~~~~'},'Remove','VBSCRIPT~~~~'],
  [{capabilitiesAdd:'OpenSSH.Server~~~~0.0.1.0'},'Add','OpenSSH.Server~~~~0.0.1.0'],
  [{capabilitiesRemove:'OpenSSH.Client~~~~0.0.1.0'},'Remove','OpenSSH.Client~~~~0.0.1.0']
 ]){
  assert.deepEqual(B.validate('capabilities',input),[]);
  assert.deepEqual(B.commands('capabilities',input).map(c=>[c.name,c.params]),[['Add-OSDStageWindowsCapability',{Name:[name],Action:action}]]);
  assert.match(B.generate('capabilities',input),new RegExp("-Action '"+action+"'(?:\\s|$)"));
 }
 assert.throws(()=>B.generate('capabilities',{capabilitiesAdd:'hbjhjhj',capabilitiesRemove:''}),/exact Windows capability names/);
});

test('Wi-Fi inline password is validated and escaped, never exported as settings',()=>{
 const password="Example'123$!";
 const input={wifiMode:'settings',wifiSSID:'Test Wi-Fi',wifiSecurity:'WPA3Personal',wifiPasswordMode:'inline',wifiPassword:password};
 assert.deepEqual(B.validate('wifi',input),[]);
 assert.deepEqual(B.commands('wifi',input)[0].params.Password,password);
 const script=B.generate('wifi',input);
 assert.match(script,/-Password 'Example''123\$!'/);
 assert.doesNotMatch(script,/Read-Host/);
 const state=B.state('wifi',input);
 assert.equal(JSON.stringify(C.withoutWifiPassword(state)).includes(password),false);
 assert.equal(JSON.stringify(C.review(state,[])).includes(password),false);
 const exported=C.packageFiles(state,[]);
 assert.equal(exported['OSDStage-builder-settings.json'].includes(password),false);
 assert.equal(exported['Prepare-OSDStage.ps1'].includes(password),false);
 assert.match(exported['Stage-OSDStage.ps1'],/-Password 'Example''123\$!'/);
 assert.throws(()=>C.importSettings({...JSON.parse(exported['OSDStage-builder-settings.json']),wifiPassword:password},[]),/Unsupported settings/);
 for(const invalid of ['', 'short', 'é12345678', 'x'.repeat(64), 'Example123\n'])assert.throws(()=>B.generate('wifi',{...input,wifiPassword:invalid}),/8–63 printable ASCII/);
 assert.equal(B.state('wifi',{...input,wifiPasswordMode:'prompt'}).wifiPassword,undefined);
 assert.match(B.generate('wifi',{...input,wifiPasswordMode:'prompt'}),/Read-Host 'Wi-Fi password' -AsSecureString/);
 assert.doesNotMatch(B.generate('wifi',{...input,wifiSecurity:'Open'}),/-Password|Read-Host|Example/);
 assert.doesNotMatch(B.generate('wifi',{...input,wifiMode:'xml',wifiPath:'Files\\WiFi.xml'}),/-Password|Read-Host|Example/);
});

test('registry targets accept module-supported roots, full paths and explicit views',()=>{
 const examples=[
  ['HKLM\\SOFTWARE\\Example','Registry64','HKLM\\SOFTWARE\\Example'],
  ['hkey_local_machine\\SOFTWARE\\Example','Registry32','HKLM\\SOFTWARE\\Example'],
  ['Registry::HKLM:\\SOFTWARE\\Example','Default','HKLM\\SOFTWARE\\Example'],
  ['Microsoft.PowerShell.Core\\Registry::HKEY_CLASSES_ROOT\\Example','Registry64','HKLM\\SOFTWARE\\Classes\\Example'],
  ['HKCR:\\CLSID\\{Example}','Registry32','HKLM\\SOFTWARE\\Classes\\CLSID\\{Example}'],
  ['HKEY_USERS\\.DEFAULT\\Software\\Example','Registry64','HKU\\.DEFAULT\\Software\\Example'],
  ['HKU:\\S-1-5-18\\Software\\Example','Default','HKU\\S-1-5-18\\Software\\Example']
 ];
 for(const [path,view,identity] of examples){
  const target=C.resolveRegistryTarget(path,view);
  assert.equal(target.view,view);
  assert.equal(target.identity,identity);
  assert.equal(target.converted,false);
  const registry=[{path,view,type:'Key',name:'',value:''}];
  const command=B.commands('registry',{registry})[0];
  assert.equal(command.name,'Add-OSDStageRegistryKey');
  assert.equal(command.params.Path,target.path);
  assert.equal(Object.hasOwn(command.params,'Registry32'),view==='Registry32');
  assert.equal(Object.hasOwn(command.params,'Registry64'),view==='Registry64');
  assert.deepEqual(B.validate('registry',{registry}),[]);
  assert.equal(C.importSettings({...C.defaults(),registry},apps).registry[0].view,view);
 }
});
test('Windows setting tiles require an explicit choice and export one named DWORD and comment',()=>{
 assert.deepEqual(C.defaults().registry,[]);
 assert.equal(B.definitions.presets,undefined);
 const systemPolicy='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
 for(const [id,path,name,topic] of [
  ['fast-startup','HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power','HiberbootEnabled',/Fast Startup/i],
  ['windows-sso','HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AAD','AutoAcceptSsoPermission',/SSO/i],
  ['oobe-updates','HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE','AllowOOBEUpdates',/OOBE/i],
  ['start-recommendations','HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer','HideRecommendedSection',/recommend/i],
  ['first-sign-in',systemPolicy,'EnableFirstLogonAnimation',/first sign-in/i],
  ['verbose-status',systemPolicy,'VerboseStatus',/status/i],
  ['long-paths','HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem','LongPathsEnabled',/long paths/i]
 ]){
  const preset=C.registryPresets.find(p=>p.id===id);
  assert.ok(preset,id);
  assert.equal(B.definitions[id].title,preset.title);
  assert.deepEqual(B.state(id,{}).registry,[]);
  assert.throws(()=>B.generate(id,{}));
  const comments=new Set();
  for(const value of ['0','1']){
   const row={path,name,type:'DWord',value,view:'Registry64'};
   const input={registry:[row]};
   assert.equal(C.registryPresetFor(row)?.id,id);
   const comment=C.commandComment(B.commands(id,input)[0]);
   assert.match(comment,/^# [^\r\n]+\r\n$/);
   assert.match(comment,topic);
   assert.ok(('    '+comment.trimEnd()).length<=80,id+' comment must fit on one 80-column line');
   assert.equal(comment,'# '+preset.comments[value]+'\r\n');
   comments.add(comment);
   const snippet=comment+"Add-OSDStageRegistryValue -Path '"+path+"' -Name '"+name+"' -Type 'DWord' -Value ([uint32]"+value+") -Registry64\r\n";
   assert.equal(B.generate(id,input),snippet);
   assert.equal(B.generate('registry',input),snippet);
   const files=C.packageFiles({...C.defaults(),...input},apps);
   assert.ok(files['Stage-OSDStage.ps1'].includes(snippet));
   assert.ok(!files['Prepare-OSDStage.ps1'].includes(comment));
   const restored=C.importSettings(JSON.parse(files['OSDStage-builder-settings.json']),apps);
   assert.deepEqual(restored.registry,[row]);
   assert.equal(B.generate(id,restored),snippet);
  }
  assert.equal(comments.size,2,id+' needs a distinct comment for each choice');
 }
});
test('Windows setup and Start policy labels reflect the direction of their DWORDs',()=>{
 for(const [id,off,on] of [['oobe-updates',/\bblock\b/i,/\ballow\b/i],['start-recommendations',/\bshow\b/i,/\bhide\b/i]]){
  const {question,choices,comments}=B.definitions[id].preset;
  assert.match(question,on);
  for(const labels of [choices,comments]){
   assert.match(labels[0],off);
   assert.match(labels[1],on);
  }
 }
});
test('registry aliases match presets but conflicting or edited rows cannot claim their comments',()=>{
 for(const preset of C.registryPresets){
  const row=preset.row, alias={...row,path:row.path.replace('HKLM:','HKEY_LOCAL_MACHINE').toLowerCase(),name:row.name.toLowerCase()};
  assert.equal(C.registryPresetFor(alias)?.id,preset.id);
  const changed={...alias,value:row.value==='0'?'1':'0'};
  assert.equal(C.registryPresetFor(changed)?.id,preset.id);
  const other=C.registryPresets.find(p=>p.id!==preset.id).row;
  assert.throws(()=>B.generate(preset.id,{registry:[other]}),/supported Windows setting/i);
  assert.throws(()=>B.generate(preset.id,{registry:[row,other]}));
  for(const view of ['Registry64','Registry32','Default']){
   assert.equal(C.registryPresetTarget({...changed,view})?.id,preset.id);
   assert.throws(()=>B.generate('registry',{registry:[row,{...changed,view}]}),/Duplicate registry operation/);
  }
  assert.throws(()=>B.generate('registry',{registry:[{...row,value:'invalid'}]}),/integer/);
  assert.ok(!C.registryPresetTarget({...row,type:'Key'}));
  for(const custom of [{...row,value:'2'},{...row,view:'Registry32'},{...row,type:'String'},{...row,type:'Key'},{...row,name:row.name+'Other'},{...row,path:row.path+'\\Other'}]){
   assert.ok(!C.registryPresetFor(custom));
   assert.throws(()=>B.generate(preset.id,{registry:[custom]}));
   const code=B.generate('registry',{registry:[{...custom,registryPresetId:preset.id,comment:'fake\r\nWrite-Host injected'}]});
   assert.doesNotMatch(code,/^#|injected/m);
  }
 }
});
test('recognized WOW6432Node paths are translated before commands reach the module',()=>{
 const examples=[
  ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Example','HKLM:\\SOFTWARE\\Example'],
  ['HKLM:\\Software\\wow6432node\\Example','HKLM:\\Software\\Example'],
  ['HKLM:\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\Example','HKLM:\\SOFTWARE\\Classes\\CLSID\\Example'],
  ['HKLM:\\SOFTWARE\\WOW6432Node\\Classes\\Interface\\Example','HKLM:\\SOFTWARE\\Classes\\Interface\\Example'],
  ['HKCR:\\WOW6432Node\\CLSID\\Example','HKCR:\\CLSID\\Example'],
  ['HKU:\\S-1-5-21-1-2-3-1001_Classes\\WOW6432Node\\CLSID\\Example','HKU:\\S-1-5-21-1-2-3-1001_Classes\\CLSID\\Example']
 ];
 for(const [path,logical] of examples){
  const target=C.resolveRegistryTarget(path,'Registry64');
  assert.equal(target.path,logical);
  assert.equal(target.view,'Registry32');
  assert.equal(target.converted,true);
  const registry=[{path,view:'Registry64',name:'Enabled',type:'DWord',value:'1'}];
  assert.deepEqual(B.validate('registry',{registry}),[]);
  assert.deepEqual(B.commands('registry',{registry})[0].params,{Path:logical,Name:'Enabled',Type:'DWord',Value:{raw:'([uint32]1)'},Registry32:true});
  assert.doesNotMatch(B.generate('registry',{registry}),/WOW6432Node|-Registry64/i);
 }
});
test('registry validation rejects unsupported, malformed and ambiguous locations',()=>{
 for(const path of ['HKCU:\\Software\\Example','HKEY_CURRENT_CONFIG\\Software\\Example','HKLM','HKLM:\\','HKLM:\\SOFTWARE\\\\Example','HKLM:\\SOFTWARE\\..\\Example','HKLM:\\SOFTWARE\\*','HKLM:\\SOFTWARE\\Key?','HKLM:\\SOFTWARE\\ Example','HKLM:\\SOFTWARE\\HKLM:\\Example','HKLM:\\SYSTEM\\WOW6432Node\\Example','HKLM:\\SOFTWARE\\Example\\WOW6432Node\\Child','HKLM:\\SOFTWARE\\WOW6432Node\\Policies\\Example','HKCR:\\WOW6432Node\\Unknown','HKLM:\\SOFTWARE\\WOW6432Node\\Classes\\Unknown','HKLM:\\SOFTWARE\\WOW6432Node\\Example\\WOW6432Node','HKU:\\MadeUpHive\\Software\\Example','HKU:\\S-1-5-18','HKU:\\S-1-5-18\\WOW6432Node\\Example','HKLM:\\SOFTWARE\\'+ 'X'.repeat(256)]){
  assert.throws(()=>C.resolveRegistryTarget(path,'Registry64'),undefined,path);
  assert.throws(()=>B.generate('registry',{registry:[{path,view:'Registry64',name:'',type:'Key',value:''}]}),undefined,path);
 }
 const row={path:'HKLM:\\SOFTWARE\\Example',view:'Registry64',name:'Enabled',type:'DWord',value:'1'};
 assert.throws(()=>B.generate('registry',{registry:[{...row,view:'Unknown'}]}),/registry view/);
 assert.throws(()=>B.generate('registry',{registry:[row,{...row,path:'HKEY_LOCAL_MACHINE\\software\\example',name:'enabled'}]}),/Duplicate registry operation/);
 assert.throws(()=>B.generate('registry',{registry:[{...row,path:'HKLM:\\SOFTWARE\\Classes\\Example'},{...row,path:'HKCR:\\Example'}]}),/Duplicate registry operation/);
 assert.throws(()=>B.generate('registry',{registry:[{...row,view:'Registry32'},{...row,path:'HKLM:\\SOFTWARE\\WOW6432Node\\Example'}]}),/Duplicate registry operation/);
 assert.equal(B.commands('registry',{registry:[row,{...row,view:'Registry32'},{...row,type:'Key'}]}).length,3);
 assert.throws(()=>B.generate('registry',{registry:[{...row,type:'MultiString',value:'first\n\nsecond'}]}),/empty lines/);
 assert.throws(()=>B.generate('registry',{registry:[{...row,type:'Binary',value:'01 XX'}]}),/hexadecimal byte pairs/);
 assert.throws(()=>B.generate('registry',{registry:[{...row,value:'0x100000000'}]}),/within range/);
 assert.equal(B.commands('registry',{registry:[{...row,value:'0xFF'}]})[0].params.Value.raw,'([uint32]255)');
});

test('environment settings retain machine-only commands and literal expandable values',()=>{
 const input={variables:[{name:'ToolsRoot',action:'Set',value:'%ProgramData%\\Tools',expand:true},{name:'Legacy',action:'Remove',value:'',expand:false}],appendPath:'C:\\Tools\n\\\\server\\share\\bin\n%VendorRoot%\\bin'};
 assert.deepEqual(B.validate('variables',input),[]);
 const commands=B.commands('variables',input);
 assert.deepEqual(commands.map(c=>c.params),[
  {Name:'ToolsRoot',Value:'%ProgramData%\\Tools',ExpandString:true},
  {Name:'Legacy',Remove:true},
  {AppendPath:['C:\\Tools','\\\\server\\share\\bin','%VendorRoot%\\bin']}
 ]);
 assert.match(B.generate('variables',input),/-Value '%ProgramData%\\Tools' -ExpandString/);
 assert.equal(B.commands('variables',{appendPath:'C:\\Tools'}).length,1);
 for(const name of ['PATH','Bad=Name',' leading','X'.repeat(256)])assert.throws(()=>B.generate('variables',{variables:[{name,action:'Set',value:'x',expand:false}]}));
 for(const appendPath of ['relative\\path','C:\\Tools;C:\\Other','"C:\\Tools"'])assert.throws(()=>B.generate('variables',{appendPath}));
});
test('ordered filesystem operations preserve mixed action order and external file requirements',()=>{
 const blank={source:'',content:'',encoding:'UTF8',force:false,recurse:false};
 const fileOperations=[
  {...blank,action:'CreateFolder',path:'%SystemDrive%\\Tools'},
  {...blank,action:'Copy',source:'Files\\config.ini',path:'%SystemDrive%\\Tools\\config.ini',force:true},
  {...blank,action:'RemoveFile',path:'%SystemDrive%\\Tools\\config.ini'},
  {...blank,action:'Content',path:'%SystemDrive%\\Tools\\notes.txt',content:'Test'},
  {...blank,action:'RemoveFolder',path:'%SystemDrive%\\Tools',recurse:true}
 ];
 const input={fileOperations},cfg=B.state('filesystem',input),commands=B.commands('filesystem',input);
 assert.deepEqual(B.validate('filesystem',input),[]);
 assert.deepEqual(commands.map(c=>c.name),['Add-OSDStageDirectory','Add-OSDStageFile','Add-OSDStageFile','Add-OSDStageFile','Add-OSDStageDirectory']);
 assert.deepEqual(commands[0].params.Path,['%SystemDrive%\\Tools']);
 assert.match(C.line(commands[1]),/-SourcePath \(Join-Path \$PSScriptRoot 'Files\\config.ini'\).* -Force/);
 assert.equal(commands[4].params.Recurse,true);
 assert.deepEqual(C.requiredFiles(cfg,[]),[{path:'Files\\config.ini',purpose:'File to copy'}]);
 assert.deepEqual(C.importSettings({...C.defaults(),fileOperations},apps).fileOperations,fileOperations);
 const legacy={files:[{...blank,action:'Remove',path:'C:\\Tools\\Old.txt'}],directories:[{...blank,action:'Remove',path:'C:\\Tools',recurse:true}]};
 assert.deepEqual(B.commands('filesystem',legacy).map(c=>c.name),['Add-OSDStageFile','Add-OSDStageDirectory']);
 assert.throws(()=>B.generate('filesystem',{...input,...legacy}),/not both/);
 for(const operation of [{...blank,action:'Copy',path:'C:\\Tools\\a.txt',source:'Files\\..\\secret.txt'},{...blank,action:'CreateFolder',path:'%SystemDrive%\\'},{...blank,action:'Content',path:'C:\\a.txt',content:'é',encoding:'ASCII'}])assert.throws(()=>B.generate('filesystem',{fileOperations:[operation]}));
});
test('service configuration validates exact names, state, timeout and independent modes',()=>{
 const input={services:[{name:'Spooler',startup:'Disabled',state:'Stopped',timeout:30},{name:'VendorService',startup:'',state:'Running',timeout:60}]};
 const commands=B.commands('services',input);
 assert.deepEqual(B.validate('services',input),[]);
 assert.deepEqual(commands[1].params,{Name:'VendorService',State:'Running',TimeoutSeconds:60});
 for(const row of [{name:'Spool*',startup:'Manual',timeout:30},{name:'Spooler',startup:'Disabled',state:'Running',timeout:30},{name:'Spooler',startup:'',state:'',timeout:30},{name:'Spooler',startup:'Manual',timeout:0}])assert.throws(()=>B.generate('services',{services:[row]}));
});
test('inline Start JSON is validated and converted to existing ordered Pins; empty is explicit',()=>{
 const input={startEnabled:true,startMode:'inline',startInlineJson:JSON.stringify({pinnedList:[{desktopAppId:'MSEdge'},{packagedAppId:'Example_123!App'},{desktopAppLink:'%ProgramData%\\Example.lnk'}],applyOnce:true}),taskbarEnabled:true,taskbarPins:[]};
 assert.deepEqual(B.validate('desktop',input),[]);
 const commands=B.commands('desktop',input);
 assert.equal(commands[0].params.Pins.raw,"@(@{ desktopAppId = 'MSEdge' }, @{ packagedAppId = 'Example_123!App' }, @{ desktopAppLink = '%ProgramData%\\Example.lnk' })");
 assert.deepEqual(commands[1].params.Pins,{raw:'@()'});
 assert.deepEqual(C.requiredFiles(B.state('desktop',input),[]),[]);
 assert.equal(B.generate('desktop',{startEnabled:true,startMode:'inline',startInlineJson:'{"pinnedList":[]}'}),"Add-OSDStageStartPins -Pins @()\r\n");
 for(const json of ['{','{"pinnedList":[],"applyOnce":"false"}','{"pinnedList":[],"applyOnce":false,"applyOnce":true}','{"pinnedList":[{"desktopAppId":"MSEdge","desktopAppId":"Other"}]}','{"pinnedList":[{"desktopAppId":"MSEdge"},{"desktopAppId":"msedge"}]}','{"pinnedList":[{"desktopAppId":"MSEdge","packagedAppId":"App"}]}','{"pinnedList":[{"unknown":"App"}]}','{"pinnedList":[{"desktopAppLink":"C:\\\\bad.txt"}]}','{"pinnedList":[],"unexpected":true}'])assert.throws(()=>B.generate('desktop',{startEnabled:true,startMode:'inline',startInlineJson:json}));
});
test('Start mode is explicit and round-trips manual, inline and external JSON',()=>{
 const pins=[{kind:'desktopAppId',value:'MSEdge'}];
 assert.match(B.generate('startmenu',{startPins:pins,startApplyMode:'recurring'}),/-ApplyOnce:\$false/);
 assert.equal(B.generate('startmenu',{startMode:'inline',startInlineJson:'{"pinnedList":[],"applyOnce":false}'}),"Add-OSDStageStartPins -Pins @() -ApplyOnce:$false\r\n");
 assert.match(B.generate('startmenu',{startMode:'json',startJson:'Files\\Start.json',startApplyMode:'recurring'}),/-ApplyOnce:\$false/);
 assert.match(B.generate('startmenu',{startMode:'json',startJson:'Files\\Start.json',startApplyMode:'once'}),/-ApplyOnce:\$true/);
 assert.doesNotMatch(B.generate('startmenu',{startMode:'json',startJson:'Files\\Start.json'}),/-ApplyOnce/);
 assert.throws(()=>B.generate('startmenu',{startMode:'inline',startInlineJson:'{"pinnedList":[],"applyOnce":false}',startApplyMode:'once'}),/conflicts/);
 assert.equal(C.importSettings({...C.defaults(),startApplyMode:'recurring'},apps).startApplyMode,'recurring');
});
test('settings exports retain preview choices without silently repairing unsupported modes',()=>{
 const pins=[{kind:'desktopAppId',value:'MSEdge'}];
 const settings={...C.defaults(),moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1',
  startEnabled:true,startPins:pins,startApplyMode:'recurring',
  taskbarEnabled:true,taskbarPins:pins,taskbarPinMode:'Initial',
  updates:true,drivers:true,driverClasses:'Firmware',driverClassMode:'exclude'};
 const exported=C.packageFiles(settings,apps);
 const imported=C.importSettings(JSON.parse(exported['OSDStage-builder-settings.json']),apps);
 assert.equal(imported.startApplyMode,'recurring');
 assert.equal(imported.taskbarPinMode,'Initial');
 assert.equal(imported.driverClassMode,'exclude');
 assert.equal(C.packageFiles(imported,apps)['Stage-OSDStage.ps1'],exported['Stage-OSDStage.ps1']);
 for(const startApplyMode of ['invalid','',false,null,['auto']]){
  assert.throws(()=>C.importSettings({...settings,startApplyMode},apps));
  assert.throws(()=>B.generate('startmenu',{startPins:pins,startApplyMode}));
 }
 for(const driverClassMode of ['invalid',false,null,['all']]){
  assert.throws(()=>C.importSettings({...settings,driverClassMode},apps));
  assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode,driverClasses:'Firmware'}));
 }
});
test('default association rules mirror module validation and preserve grouped identifiers',()=>{
 const associations=[{identifiers:'.htm,.html\nhttp\nhttps',progId:'ChromeHTML',appName:'Google Chrome'},{identifiers:'.pdf',progId:'Acrobat.Document.DC',appName:'Adobe Acrobat'}];
 assert.deepEqual(B.validate('associations',{associations}),[]);
 assert.deepEqual(B.commands('associations',{associations})[0].params.Identifier,['.htm','.html','http','https']);
 for(const rows of [[{identifiers:'https:',progId:'ChromeHTML',appName:'Chrome'}],[{identifiers:'.pdf',progId:'C:\\Handler',appName:'App'}],[{identifiers:'.pdf',progId:'Handler',appName:' App'}],[associations[1],{...associations[1],identifiers:'.PDF'}]])assert.throws(()=>B.generate('associations',{associations:rows}));
 assert.match(B.generate('associations',{associationXml:'E:\\Files\\DefaultAssociations.xml'}),/-XmlPath 'E:\\Files\\DefaultAssociations.xml'/);
});
test('Windows Update supports all, inclusion and exclusion without accidentally widening empty filters',()=>{
 const all=B.commands('updates',{drivers:true,driverClassMode:'all'})[0];
 assert.equal(all.params.IncludeDrivers,true);
 assert.equal(Object.hasOwn(all.params,'DriverClass'),false);
 const include={drivers:true,driverClassMode:'include',driverClasses:'Networking\nFirmware\nnetworking\nFuture Class',scanOnly:true};
 assert.deepEqual(B.validate('updates',include),[]);
 assert.deepEqual(B.commands('updates',include)[0].params.DriverClass,['Networking','Firmware','Future Class']);
 assert.deepEqual(B.commands('updates',{drivers:true,driverClasses:'Sound, Video'})[0].params.DriverClass,['Sound','Video']);
 assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode:'include'}),/Select at least one driver class/);
 assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode:'all',driverClasses:'Firmware'}));
 const excluded={drivers:true,driverClassMode:'exclude',driverClasses:'Firmware\nfirmware\nFuture Class',scanOnly:true};
 assert.deepEqual(B.commands('updates',excluded)[0].params.ExcludeDriverClass,['Firmware','Future Class']);
 assert.equal(Object.hasOwn(B.commands('updates',excluded)[0].params,'DriverClass'),false);
 assert.match(B.generate('updates',excluded),/-ExcludeDriverClass @\('Firmware', 'Future Class'\)/);
 assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode:'exclude'}),/Select at least one driver class/);
 assert.throws(()=>B.generate('updates',{drivers:false,driverClassMode:'exclude',driverClasses:'Firmware'}));
 assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode:'exclude',driverClasses:'Firm*'}));
 assert.throws(()=>B.generate('updates',{drivers:true,driverClassMode:'include',driverClasses:'Net*'}));
 assert.throws(()=>B.generate('updates',{drivers:false,driverClassMode:'include',driverClasses:'Firmware'}));
});

const componentExamples={
 wallpaper:{repositoryIds:'CompanyWallpaper'},
 lockscreen:{repositoryIds:'CompanyLockScreen'},
 path:{appendPath:'C:\\Tools\n%ProgramData%\\Tools\\bin'},
 files:{fileOperations:[{action:'Copy',source:'Files\\config.ini',path:'C:\\Tools\\config.ini',force:true}]},
 folders:{fileOperations:[{action:'CreateFolder',path:'C:\\Tools',force:false,recurse:false}]},
 startmenu:{startMode:'inline',startInlineJson:'{"pinnedList":[{"desktopAppId":"MSEdge"}],"applyOnce":true}'},
 taskbar:{taskbarPins:[]},
 wifi:{wifiMode:'settings',wifiSSID:"Rory's Wi-Fi"},
 ...Object.fromEntries(C.registryPresets.map(p=>[p.id,{registry:[p.row]}])),
 registry:{registry:[{path:'HKLM:\\SOFTWARE\\Example',name:'Value',type:'QWord',value:'18446744073709551615',view:'Registry64'}]},
 certificates:{repositoryIds:'RootCA'},
 variables:{variables:[{name:'Example',value:'%ProgramData%\\Example',expand:true,action:'Set'},{name:'OldExample',action:'Remove'}],appendPath:'C:\\Tools'},
 filesystem:{files:[{action:'Copy',source:'Files\\settings.json',path:'C:\\ProgramData\\Example\\settings.json',force:true},{action:'Content',path:'C:\\Example.txt',content:"'; Stop-Computer; '",encoding:'UTF8',force:false},{action:'Remove',path:'C:\\Old.txt',force:false}],directories:[{path:'C:\\Tools',action:'Create',force:false},{path:'C:\\OldTools',action:'Remove',recurse:true,force:true}]},
 services:{services:[{name:'Spooler',startup:'Manual',state:'Stopped',timeout:30}]},
 desktop:{startEnabled:true,startPins:[{kind:'desktopAppId',value:'Microsoft.Windows.Explorer'}],taskbarEnabled:true,taskbarPins:[{kind:'desktopAppLink',value:'%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\Example.lnk'}]},
 associations:{associations:[{identifiers:'.pdf',progId:'AcroExch.Document.DC',appName:'Adobe Acrobat'}]},
 features:{featuresEnable:'NetFx3',featuresDisable:'SMB1Protocol'},
 capabilities:{capabilitiesAdd:'OpenSSH.Client~~~~0.0.1.0',capabilitiesRemove:'OpenSSH.Server~~~~0.0.1.0'},
 inbox:{inboxMode:'custom',inboxRemove:'Microsoft.BingWeather',inboxDiagnose:true},
 updates:{drivers:true,driverClasses:'Firmware, Extension',scanOnly:true,updateTimeout:45},
 fonts:{repositoryIds:'CorporateFonts',repositorySkipRefresh:true},
 drivers:{repositoryIds:'RealtekDrivers'},
 scripts:{repositoryIds:'ExampleScript\nSecondScript'}
};
test('every configuration editor links to its existing command documentation',()=>{
 const root='../components/';
 for(const [type,definition] of Object.entries(B.definitions)){
  assert.match(definition.documentation,/^[a-z0-9-]+\.md$/);
  const slug=definition.preset?.id||definition.documentation.replace(/\.md$/,'');
  assert.equal(B.documentationUrl(type),root+slug+'.html');
  const source=fs.readFileSync(path.join(__dirname,'../docs',definition.documentation),'utf8');
  const commands=B.commands(type,componentExamples[type]).filter(c=>c.name.startsWith('Add-OSDStage'));
  assert.ok(commands.some(c=>source.includes(c.name)),type+' must link to the corresponding command guide');
 }
 assert.equal(B.documentationUrl('unknown'),'');
 assert.equal(B.documentationUrl('__proto__'),'');
});
test('every built-in app links to the local guide for its source document',()=>{
 const root='../components/';
 const expected={Microsoft365Apps:'microsoft-365-apps.md',MicrosoftTeams:'microsoft-teams.md',AdobeAcrobatUnified:'adobe-acrobat.md',GoogleChromeEnterprise:'google-chrome.md',MozillaFirefoxEnterprise:'mozilla-firefox.md',CiscoWebex:'cisco-webex.md',ZoomWorkplace:'zoom-workplace.md','7Zip':'7zip.md',VisualStudioCode:'visual-studio-code.md',VisualCRedist:'runtime-prerequisites.md',DotNetRuntime:'runtime-prerequisites.md',DotNetStandaloneRuntime:'runtime-prerequisites.md',DotNetDesktopRuntime:'runtime-prerequisites.md',MicrosoftCompanyPortal:'microsoft-company-portal.md',CMTraceOpen:'cmtrace-open.md'};
 assert.deepEqual(Object.keys(expected).sort(),Object.keys(C.APP_OPTIONS).sort());
 for(const [id,file] of Object.entries(expected)){
  assert.equal(C.appDocumentationUrl(id),root+file.replace(/\.md$/,'.html'));
  assert(fs.existsSync(path.join(__dirname,'../docs',file)),file);
 }
 assert.equal(C.appDocumentationUrl('unknown'),'../guides.html#apps');
 assert.equal(C.appDocumentationUrl('__proto__'),'../guides.html#apps');
 assert.equal(C.appDocumentationUrl('MicrosoftTeams',true),root+'repository.html');
});
test('every catalog configuration item has a builder with the exact catalog icon',()=>{
 const metadata=JSON.parse(fs.readFileSync(path.join(__dirname,'../metadata/builtins.json'),'utf8'));
 const config=metadata.Packages.filter(p=>!apps.some(a=>(a.CatalogId||a.Id)===p.Id));
 const hub=fs.readFileSync(path.join(__dirname,'../site/builders/index.html'),'utf8');
 for(const item of config){
  const entry=Object.entries(B.definitions).find(([,d])=>d.catalogId===item.Id);assert.ok(entry,item.Id);
  const [type,d]=entry;
  assert.ok(item.IconUrl.endsWith('/'+d.icon+'.svg'),item.Id);
  for(const key of d.splitInto||[type]){
   const editor=B.definitions[key];
   assert.ok(hub.includes('component.html?type='+key),key);
   assert.ok(hub.includes('../metadata/icons/'+editor.icon+'.svg'),key);
  }
 }
 for(const [type,d] of Object.entries(B.definitions)){
  const siteIcon=['oobe-updates','start-recommendations'].includes(type);
  const icons=siteIcon?'../site/metadata/icons':'../metadata/icons';
  assert.ok(fs.existsSync(path.join(__dirname,icons,d.icon+'.svg')),type);
  if(d.preset){
   assert.ok(hub.includes('component.html?type='+type),type);
   assert.ok(hub.includes('../metadata/icons/'+d.icon+'.svg'),type);
  }
 }
 assert.equal(Object.keys(componentExamples).length,Object.keys(B.definitions).length);
});
test('all current and legacy builders emit only supported cmdlets and parameters',()=>{
 for(const [type,input]of Object.entries(componentExamples)){
  assert.deepEqual(B.validate(type,input),[],type);const code=B.generate(type,input);
  assert.doesNotMatch(code,/@destination|Out-Host|Get-Command|Install-Module|Set-OSDStageConfiguration/);
  for(const c of B.commands(type,input)){const src=fs.readFileSync(path.join(__dirname,'../Public',c.name+'.ps1'),'utf8');for(const k of Object.keys(c.params))assert.ok(new RegExp('\\$'+k+'\\b','i').test(src),type+': '+c.name+' -'+k);}
 }
});
test('every component ignores unrelated deployment settings',()=>{
 for(const [type,input]of Object.entries(componentExamples))assert.equal(B.generate(type,{...input,selected:['7Zip'],final:'Shutdown',modulePath:'X:\\invalid',windowsPath:'Z:\\',baseOnly:true}),B.generate(type,input),type);
 assert.throws(()=>B.generate('constructor',{}));assert.throws(()=>B.generate('__proto__',{}));
});
test('repository components preflight all IDs before staging and retain package-specific commands',()=>{
 for(const [type,command]of [['fonts','Add-OSDStageFont'],['drivers','Add-OSDStageDriver'],['scripts','Add-OSDStage'],['certificates','Add-OSDStageCertificate']]){
  const input={repositoryIds:'One\nTwo'},code=B.generate(type,input);
  assert.ok(code.startsWith("Test-OSDStageRepositoryAvailability -Name @('One', 'Two') -ThrowOnFailure"));assert.ok(code.indexOf('\r\n'+command+' ')>0);
  assert.throws(()=>B.generate(type,{...input,repositoryIds:''}));assert.throws(()=>B.generate(type,{...input,repositoryIds:'One\none'}));assert.throws(()=>B.generate(type,{...input,repositoryIds:"'; Stop-Computer; '"}));
 }
});
test('required source files are listed while generated text and repository packages need no local source',()=>{
 for(const [type,input,expected]of [
  ['filesystem',componentExamples.filesystem,['Files\\settings.json']],
  ['desktop',{startEnabled:true,startMode:'json',startJson:'Files\\Start.json'},['Files\\Start.json']],
  ['associations',{associationXml:'Files\\Defaults.xml'},['Files\\Defaults.xml']],
  ['certificates',{certificateSource:'repository',repositoryIds:'RootCA',certificates:[{path:'Files\\root.cer',store:'Root'}]},[]]
 ])assert.deepEqual(C.requiredFiles(B.state(type,input),[]).map(f=>f.path),expected);
});
test('desktop areas are explicit and empty pin arrays deliberately clear only enabled areas',()=>{
 assert.throws(()=>B.generate('desktop',{}));assert.equal(B.generate('desktop',{startEnabled:true}),"Add-OSDStageStartPins -Pins @()\r\n");
 assert.match(B.generate('desktop',{taskbarEnabled:true}),/^Add-OSDStageTaskbarPins -Pins @\(\)/);
 assert.throws(()=>B.generate('desktop',{startEnabled:true,startMode:'json',startJson:'Files\\Start.txt'}));
});
test('conflicting or invalid configuration values cannot generate executable output',()=>{
 for(const [type,input]of [
  ['features',{featuresEnable:'NetFx3',featuresDisable:'netfx3'}],
  ['services',{services:[{name:'Spooler',startup:'Disabled',state:'Running',timeout:30}]}],
  ['services',{services:[{name:'Spooler',startup:'Manual',timeout:0}]}],
  ['variables',{variables:[{name:'PATH',action:'Set',value:'C:\\Tools'}]}],
  ['variables',{variables:[{name:'Example',action:'Typo',value:'Text'}]}],
  ['associations',{associationXml:'Files\\Defaults.txt'}],
  ['inbox',{inboxMode:'custom',inboxRemove:''}],
  ['updates',{updateTimeout:1}],
  ['filesystem',{files:[{action:'Copy',source:'Files\\..\\secret.txt',path:'C:\\target.txt'}]}]
 ])assert.throws(()=>B.generate(type,input),type);
});

const S=require('../site/builders/scopes.js');
const deploymentModel=()=>vm.runInNewContext(
 fs.readFileSync(path.join(__dirname,'../site/builders/project-model.js'),'utf8')+';Deployment',
 {BuilderCore:C,BuilderComponents:B,BuilderScopes:S,APPS:apps}
);
test('split editors emit their own existing module command only',()=>{
 assert.deepEqual(B.commands('path',{appendPath:'C:\\Tools'}).map(c=>c.params),[{AppendPath:['C:\\Tools']}]);
 assert.equal(B.commands('startmenu',{startPins:[],taskbarEnabled:true,taskbarPins:[]}).length,1);
 assert.equal(B.commands('startmenu',{startPins:[]})[0].name,'Add-OSDStageStartPins');
 assert.equal(B.commands('taskbar',{taskbarPins:[],startEnabled:true,startPins:[]})[0].name,'Add-OSDStageTaskbarPins');
 assert.throws(()=>B.generate('files',{fileOperations:[{action:'CreateFolder',path:'C:\\Tools'}]}),/Files accepts file operations only/);
 assert.throws(()=>B.generate('folders',{fileOperations:[{action:'RemoveFile',path:'C:\\Tools\\a.txt'}]}),/Folders accepts folder operations only/);
});
test('taskbar defaults preserve previous commands and reject unsupported modes',()=>{
 const taskbarPins=[{kind:'desktopAppId',value:'MSEdge'}];
 const cmd="Add-OSDStageTaskbarPins -Pins @(@{ desktopAppId = 'MSEdge' })";
 assert.equal(B.state('taskbar',{taskbarPins}).taskbarPinMode,'Initial');
 assert.equal(B.generate('taskbar',{taskbarPins}),cmd+'\r\n');
 assert.equal(B.generate('taskbar',{taskbarPins,taskbarPinMode:'Initial'}),cmd+'\r\n');
 assert.throws(()=>B.generate('taskbar',{taskbarPins,taskbarPinMode:'Enforced'}),/initial taskbar/i);
 assert.equal(B.generate('startmenu',{startPins:[],taskbarPinMode:'Enforced'}),'Add-OSDStageStartPins -Pins @()\r\n');
 assert.equal(B.generate('taskbar',{taskbarPins:[],taskbarPinMode:'Initial'}),'Add-OSDStageTaskbarPins -Pins @()\r\n');
 assert.throws(()=>B.generate('taskbar',{taskbarPins:[],taskbarPinMode:'Enforced'}));
 for(const taskbarPinMode of ['Forced','',false,null,['Initial']])assert.throws(()=>B.generate('taskbar',{taskbarPins,taskbarPinMode}));
});
test('legacy Enforced taskbar settings block import and generation',()=>{
 const settings={...C.defaults(),taskbarEnabled:true,taskbarPins:[{kind:'desktopAppId',value:'MSEdge'}],taskbarPinMode:'Enforced'};
 assert.throws(()=>C.importSettings(JSON.parse(JSON.stringify(settings)),apps),/taskbar/i);
 assert.throws(()=>C.importSettings({...settings,taskbarPinMode:'Invalid'},apps));
 assert.throws(()=>C.generate(settings,apps,'stage'),/taskbar/i);
});
test('taskbar mode survives saved projects and migration of legacy desktop settings',()=>{
 const model=deploymentModel(),taskbarPins=[{kind:'desktopAppId',value:'MSEdge'}];
 for(const mode of [undefined,'Initial','Enforced']){
  const item={taskbarEnabled:true,taskbarPins,...(mode?{taskbarPinMode:mode}:{})};
  for(const parts of [{taskbar:item},{desktop:{...item,startEnabled:true,startPins:[]}}]){
   const project=model.onlineProject(JSON.parse(JSON.stringify(model.storageProject({base:{},parts}))));
   const saved=B.state('taskbar',project.parts.taskbar);
   assert.equal(saved.taskbarPinMode,mode||'Initial');
   assert.deepEqual(saved.taskbarPins,taskbarPins);
   if(mode==='Enforced'){
    assert.throws(()=>B.commands('taskbar',saved),/initial taskbar/i);
    assert.equal(model.build(project).code,'');
   }else assert.equal(B.commands('taskbar',saved)[0].params.Mode,undefined);
  }
 }
});
test('legacy combined settings migrate without losing intent or interleaved file order',()=>{
 const model=deploymentModel(),legacy={
  variables:{variables:[{name:'Example',value:'text',expand:false,action:'Set'}],appendPath:'C:\\Tools'},
  filesystem:{fileOperations:[
   {action:'RemoveFolder',path:'C:\\Tools',recurse:true,force:true},
   {action:'Content',path:'C:\\Tools\\Example.txt',content:'hello',encoding:'UTF8',force:false},
   {action:'CreateFolder',path:'C:\\Other',force:false},
   {action:'Copy',source:'Files\\Example.txt',path:'C:\\Other\\Example.txt',force:true}
  ]},
  desktop:{startEnabled:true,startMode:'inline',startInlineJson:'{"pinnedList":[{"desktopAppId":"MSEdge"}]}',taskbarEnabled:true,taskbarPins:[]}
 };
 const project=model.onlineProject({base:{},parts:legacy});
 assert.deepEqual(Object.keys(project.parts),['variables','path','folders','files','startmenu','taskbar']);
 assert.equal(project.parts.variables.appendPath,'');
 assert.equal(project.parts.path.appendPath,'C:\\Tools');
 assert.equal(project.parts.startmenu.startInlineJson,legacy.desktop.startInlineJson);
 assert.equal(project.parts.taskbar.taskbarEnabled,true);
 assert.equal(project.parts.taskbar.taskbarPins.length,0);
 const commands=model.executionRows(project).find(([key])=>key==='filesystem')[1].fileOperations;
 assert.equal(JSON.stringify(commands.map(r=>r.action)),JSON.stringify(legacy.filesystem.fileOperations.map(r=>r.action)));
 const reordered=model.savePart(project.parts,'files',{fileOperations:[...project.parts.files.fileOperations].reverse()});
 const reorderedOps=model.executionRows({parts:reordered}).find(([key])=>key==='filesystem')[1].fileOperations;
 assert.equal(JSON.stringify(reorderedOps.map(r=>r.action)),JSON.stringify(['RemoveFolder','Copy','CreateFolder','Content']));
 const added=model.savePart(reordered,'folders',{fileOperations:[...reordered.folders.fileOperations,{action:'RemoveFolder',path:'C:\\Other',recurse:true,force:false}]});
 assert.equal(model.executionRows({parts:added}).find(([key])=>key==='filesystem')[1].fileOperations.at(-1).action,'RemoveFolder');
 const result=model.build(project,[]);
 assert.equal(result.issues.length,0,JSON.stringify(result.issues));
 assert.match(result.code,/Add-OSDStageEnvironmentVariable[^\r\n]*-AppendPath/);
 assert.match(result.code,/Add-OSDStageTaskbarPins -Pins @\(\)/);
 assert.equal(result.files.some(f=>f.path==='Files\\Example.txt'),true);
 assert(result.code.indexOf("Add-OSDStageDirectory")<result.code.indexOf("Add-OSDStageFile"));
 assert(Object.hasOwn(legacy,'filesystem'),'Migration must not mutate the source project');
});
test('foundation configures module and repository without requiring or emitting workloads',()=>{
 const input={...C.defaults(),source:'both',catalog:'https://example.org/catalog.json',selected:['Microsoft365Apps'],updates:true,final:'Reboot'};
 assert.deepEqual(S.validateBase(input),[]);assert.match(S.baseCode({}),/-FinalAction 'None'/);
 const code=S.baseCode(input);assert.match(code,/Install-Module/);assert.match(code,/-CatalogUri 'https:\/\/example.org\/catalog.json'/);assert.match(code,/-FinalAction 'Reboot'/);
 assert.doesNotMatch(code,/Add-OSDStage|Sync-OSDStage|Test-OSDStageRepositoryAvailability|AllowPrerelease/);
 assert.ok(code.indexOf('BEGIN CONFIGURATION COMPONENTS')<code.indexOf('Test-OSDStageDeployment'));
});
test('an updates-only deployment needs no app selection',()=>{
 const input={final:'Reboot'};const code=S.baseCode(input).replace('# === BEGIN CONFIGURATION COMPONENTS ===',B.generate('updates',{}));
 assert.match(code,/Add-OSDStageWindowsUpdate/);assert.doesNotMatch(code,/Add-OSDStageMicrosoft|Office/);
 assert.ok(code.indexOf('Add-OSDStageWindowsUpdate')<code.indexOf('Test-OSDStageDeployment'));
});
test('offline base loads the supplied module and provides an independent preparation marker',()=>{
 assert.throws(()=>S.baseCode({mode:'offline'}));const input={mode:'offline',moduleSource:'local',modulePath:'Files\\OSDStage\\OSDStage.psd1'};
 assert.match(S.baseCode(input),/Import-Module \(Join-Path \$PSScriptRoot 'Files\\OSDStage\\OSDStage.psd1'\)/);
 assert.match(S.baseCode(input),/-RequireOfflineReady/);
 assert.match(S.baseCode(input,'prepare'),/ADD YOUR CACHE PREPARATION COMPONENTS HERE/);
 assert.doesNotMatch(S.baseCode(input,'prepare'),/Test-OSDStageDeployment|FinalAction|Add-OSDStage/);
});
test('apps output is a component with independent preparation and no module settings or updates',()=>{
 const input={selected:['7Zip'],final:'Shutdown',updates:true,cache:'Other',moduleVersion:'invalid'};
 assert.match(S.appCode(input,apps),/^Add-OSDStage7Zip/);
 for(const phase of ['stage','prepare'])assert.doesNotMatch(S.appCode(input,apps,phase),/Import-Module|Install-Module|Set-OSDStageConfiguration|FinalAction|WindowsUpdate|Test-OSDStageDeployment/);
 assert.match(S.appCode(input,apps,'prepare'),/^Sync-OSDStage7Zip/);assert.throws(()=>S.appCode({},apps));
});
test('Office designer maps all supported options to native Add and Sync parameters',()=>{
 const state=S.appState({selected:['Microsoft365Apps'],officeArchitecture:'x86',officeProduct:'O365BusinessRetail',
  officeChannel:'CurrentPreview',officeLanguages:['de-de','nl-nl'],officeShared:true,officeDevice:false,
  officeAcceptEula:false,officeUpdates:false,officeVisio:true,officeProject:true,officeExclude:['Teams','Access','Groove']});
 const restored=S.appState(C.importSettings(JSON.parse(JSON.stringify(state)),apps));
 const expected={ProductId:'O365BusinessRetail',Architecture:'x86',Channel:'CurrentPreview',Language:['de-de','nl-nl'],
  ExcludeApp:['Teams','Access','Groove'],IncludeVisio:true,IncludeProject:true,SharedComputerLicensing:true,
  DeviceBasedLicensing:false,UpdatesEnabled:false,AcceptEula:false};
 for(const phase of ['stage','prepare']){
  const name=(phase==='stage'?'Add':'Sync')+'-OSDStageMicrosoft365Apps';
  const command=C.commands(restored,apps,phase)[0];
  assert.equal(command.name,name);
  assert.deepEqual(command.params,expected);
  const moduleSource=fs.readFileSync(path.join(__dirname,'../Public',name+'.ps1'),'utf8').split('Assert-OSDStageSourceEnabled')[0].split('if (Test-OSDStageWinPE)')[0];
  for(const key of Object.keys(expected))assert.ok(moduleSource.includes('$'+key),name+' -'+key);
  for(const code of [S.appCode(restored,apps,phase),C.generate(restored,apps,phase)]){
   assert(code.includes(C.line(command)));
   assert.doesNotMatch(code,/ConfigurationXml|\$officeXmlPath|WriteAllText|<Configuration>/);
   assert.match(code,/-Language @\('de-de', 'nl-nl'\)|-Language @\('de-de','nl-nl'\)/);
   assert.match(code,/-IncludeVisio -IncludeProject/);
   assert.match(code,/-UpdatesEnabled:\$false -AcceptEula:\$false/);
  }
 }
 assert.deepEqual(S.appFiles(restored,apps),[]);
 assert.throws(()=>S.appCode({...restored,officeDevice:true},apps),/cannot be combined/);
 assert.throws(()=>S.appCode({...restored,officeLanguages:[]},apps),/Choose at least one valid Office language/);
 assert.throws(()=>S.appCode({...restored,officeExclude:['Invalid']},apps),/Choose supported Office apps/);
});
test('Removed Office Deployment Tool URL is never emitted and older settings remain usable',()=>{
 const state=S.appState({selected:['Microsoft365Apps']});
 assert.deepEqual(C.APP_OPTIONS.Microsoft365Apps,[]);
 assert.deepEqual(state.appOptions.Microsoft365Apps,{});
 for(const value of ['', 'https://example.org/legacy-setup.exe']){
  const legacy={...state,appOptions:{...state.appOptions,Microsoft365Apps:{odtUri:value}}};
  const imported=C.importSettings(JSON.parse(JSON.stringify(legacy)),apps);
  assert.deepEqual(imported.appOptions.Microsoft365Apps,{});
  assert.deepEqual(S.appState(legacy).appOptions.Microsoft365Apps,{});
  for(const phase of ['stage','prepare']){
   assert.doesNotMatch(C.generate(legacy,apps,phase),/-OfficeDeploymentToolUri|legacy-setup\.exe/);
   assert.doesNotMatch(S.appCode(imported,apps,phase),/-OfficeDeploymentToolUri|legacy-setup\.exe/);
  }
  const xml={...legacy,officeMode:'xml',officeXmlPath:'Files\\Office.xml'};
  assert.match(S.appCode(xml,apps),/-ConfigurationXml/);
  assert.doesNotMatch(S.appCode(xml,apps),/-OfficeDeploymentToolUri/);
 }
});
test('Office designer retains current Builder defaults and rejects unsupported legacy selections',()=>{
 const old={schemaVersion:2,selected:['Microsoft365Apps'],officeLanguages:['nl-nl','en-us']};
 const restored=S.appState(C.importSettings(old,apps));
 const code=S.appCode(restored,apps);
 assert.match(code,/-ProductId 'O365ProPlusRetail' -Architecture 'x64' -Channel 'MonthlyEnterprise'/);
 assert.match(code,/-UpdatesEnabled:\$true -AcceptEula:\$true/);
 assert.doesNotMatch(code,/ConfigurationXml|WriteAllText|-IncludeVisio|-IncludeProject|-ExcludeApp/);
 for(const unsupported of [{officeMode:'matchos'},{officeVersion:'16.0.19127.20082'},{officeRemoveMsi:true},
  {officeFileFormat:'openDocument'},{officeVisio:true,officeAddonLanguage:'en-us'}]){
  const legacy={...restored,...unsupported};
  assert.throws(()=>S.appCode(legacy,apps),/require a supplied Office XML file/);
  const imported=S.appState(C.importSettings(JSON.parse(JSON.stringify(legacy)),apps));
  assert.deepEqual(C.officeLegacyOptions(imported),C.officeLegacyOptions(legacy));
 }
 const withDevice={...restored,officeDevice:true};
 assert.match(S.appCode(withDevice,apps),/-DeviceBasedLicensing:\$true/);
});
test('Supplied Office XML takes precedence without generating or rewriting configuration',()=>{
 const custom=S.appState({selected:['Microsoft365Apps'],officeMode:'xml',officeXmlPath:'Files\\MyOffice.xml',
  officeVersion:'16.0.19127.20082',officeRemoveMsi:true,officeFileFormat:'openDocument',officeVisio:true,
  officeShared:true,officeDevice:true,officeLanguages:[],officeArchitecture:'x86'});
 assert.deepEqual(S.appFiles(custom,apps).map(f=>f.path),['Files\\MyOffice.xml']);
 for(const phase of ['stage','prepare']){
  const command=C.commands(custom,apps,phase)[0];
  assert.deepEqual(command.params,{ConfigurationXml:{raw:"(Join-Path $PSScriptRoot 'Files\\MyOffice.xml')"}});
  const code=S.appCode(custom,apps,phase);
  assert.match(code,/-ConfigurationXml \(Join-Path \$PSScriptRoot 'Files\\MyOffice.xml'\)/);
  assert.doesNotMatch(code,/WriteAllText|\$officeXmlPath|-Channel|-Architecture|-Language|-IncludeVisio|-SharedComputerLicensing/);
 }
 assert.throws(()=>S.appCode({...custom,officeXmlPath:''},apps),/Office configuration/);
});
test('Teams defaults to the meeting add-in and retains the native architecture contract',()=>{
 const state=S.appState({selected:['MicrosoftTeams']});
 assert.deepEqual(state.appOptions.MicrosoftTeams,{architecture:'x64',addin:true});
 assert.deepEqual(C.APP_OPTIONS.MicrosoftTeams.map(d=>d.key),['architecture','addin']);
 assert.deepEqual(C.APP_OPTIONS.MicrosoftTeams.find(d=>d.key==='architecture').values,['x64','x86','arm64']);
 const command=C.commands(state,apps,'stage')[0];
 assert.equal(command.name,'Add-OSDStageMicrosoftTeams');
 assert.deepEqual(command.params,{Architecture:'x64',InstallMeetingAddin:true});
 assert.equal(C.line(command,'',true),'Add-OSDStageMicrosoftTeams -InstallMeetingAddin:$true');
 assert.deepEqual(C.commands(state,apps,'prepare')[0].params,{Architecture:'x64'});
 assert.match(S.appCode(state,apps,'stage'),/-InstallMeetingAddin:\$true/);
 const legacy={...state,appOptions:{...state.appOptions,MicrosoftTeams:{architecture:'x86',addin:false,bootstrapper:'https://example.org/legacy.exe'}}};
 const imported=C.importSettings(JSON.parse(JSON.stringify(legacy)),apps);
 assert.deepEqual(imported.appOptions.MicrosoftTeams,{architecture:'x86',addin:false});
 assert.deepEqual(S.appState(legacy).appOptions.MicrosoftTeams,{architecture:'x86',addin:false});
 assert.deepEqual(C.commands(imported,apps,'stage')[0].params,{Architecture:'x86',InstallMeetingAddin:false});
 assert.deepEqual(C.commands(imported,apps,'prepare')[0].params,{Architecture:'x86'});
 for(const phase of ['stage','prepare']){
  for(const code of [C.generate(legacy,apps,phase),S.appCode(imported,apps,phase)])assert.doesNotMatch(code,/BootstrapperUri|legacy\.exe/);
  const name=(phase==='stage'?'Add':'Sync')+'-OSDStageMicrosoftTeams';
  const moduleSource=fs.readFileSync(path.join(__dirname,'../Public',name+'.ps1'),'utf8');
  for(const key of Object.keys(C.commands(state,apps,phase)[0].params))assert(moduleSource.includes('$'+key),name+' -'+key);
 }
 for(const architecture of ['x64','x86','arm64']){
  const configured=S.appState({...state,appOptions:{...state.appOptions,MicrosoftTeams:{architecture,addin:true}}});
  const restored=S.appState(C.importSettings(JSON.parse(JSON.stringify(configured)),apps));
  assert.deepEqual(S.validateApps(restored,apps),[]);
  assert.deepEqual(C.commands(restored,apps,'stage')[0].params,{Architecture:architecture,InstallMeetingAddin:true});
  assert.deepEqual(C.commands(restored,apps,'prepare')[0].params,{Architecture:architecture});
  for(const phase of ['stage','prepare'])assert(S.appCode(restored,apps,phase).includes("-Architecture '"+architecture+"'"));
 }
});
test('Built-in apps always use module installer timeouts and legacy values are ignored',()=>{
 const ids=["AdobeAcrobatUnified","GoogleChromeEnterprise","MozillaFirefoxEnterprise","CiscoWebex","ZoomWorkplace","7Zip","VisualStudioCode","VisualCRedist","DotNetStandaloneRuntime","DotNetDesktopRuntime","CMTraceOpen"];
 assert(Object.values(C.APP_OPTIONS).every(defs=>defs.every(d=>d.key!=='timeout')));
 for(const id of ids){
  const state=S.appState({selected:[id]});
  const legacy=JSON.parse(JSON.stringify(state));
  legacy.appOptions[id].timeout=25;
  if(['AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','ZoomWorkplace'].includes(id))legacy.appOptions[id].packageUri='https://example.org/legacy.zip';
  const restored=C.importSettings(legacy,apps);
  assert.deepEqual(restored.appOptions[id],state.appOptions[id]);
  assert.deepEqual(S.appState(legacy).appOptions[id],state.appOptions[id]);
  for(const phase of ['stage','prepare']){
   const commands=C.commands(legacy,apps,phase);
   assert.ok(commands.length,id);
   assert(commands.every(command=>!Object.hasOwn(command.params,'InstallTimeoutMinutes')),id);
    for(const code of [C.generate(legacy,apps,phase),S.appCode(legacy,apps,phase)]){assert(!code.includes('-InstallTimeoutMinutes'),id);assert(!code.includes('legacy.zip'),id);}
  }
 }
 assert.deepEqual(C.APP_OPTIONS.AdobeAcrobatUnified.map(d=>d.key),['architecture']);
 const adobe=S.appState({selected:['AdobeAcrobatUnified']});
 assert.deepEqual(adobe.appOptions.AdobeAcrobatUnified,{architecture:'x64'});
 adobe.appOptions.AdobeAcrobatUnified.architecture='x86';
 for(const phase of ['stage','prepare'])assert.deepEqual(C.commands(adobe,apps,phase)[0].params,{Architecture:'x86'});
});
test('Browser options are native and keep the module package sources',()=>{
 for(const id of ['GoogleChromeEnterprise','MozillaFirefoxEnterprise']){
  const state=S.appState({selected:[id]});
  assert.deepEqual(C.APP_OPTIONS[id].map(d=>d.key),['architecture']);
  assert.equal(state.appOptions[id].architecture,'x64');
  const architectures=id==='GoogleChromeEnterprise'?['x64','x86','arm64']:['x64','x86'];
  assert.deepEqual(C.APP_OPTIONS[id][0].values,architectures);
  assert.deepEqual(apps.find(a=>a.Id===id).Architectures,architectures);
  for(const architecture of architectures){
   const configured={...state,firefoxChannel:'ESR',firefoxLanguage:'nl',appOptions:{...state.appOptions,[id]:{architecture,timeout:25,packageUri:'https://example.org/legacy.msi'}}};
   const restored=C.importSettings(configured,apps);
   assert.deepEqual(restored.appOptions[id],{architecture});
   for(const phase of ['stage','prepare']){
    const command=C.commands(restored,apps,phase)[0];
    assert.deepEqual(command.params,id==='GoogleChromeEnterprise'?{Architecture:architecture}:{Channel:'ESR',Language:'nl',Architecture:architecture});
    assert.doesNotMatch(S.appCode(configured,apps,phase),/PackageUri|InstallTimeoutMinutes/);
    const moduleSource=fs.readFileSync(path.join(__dirname,'../Public',command.name+'.ps1'),'utf8');
    if(architecture==='arm64')assert(moduleSource.includes('googlechromestandaloneenterprise_arm64.msi'));
   }
  }
 }
});
test('Builder exposes every module-supported built-in app architecture',()=>{
 const ids=['MicrosoftTeams','GoogleChromeEnterprise','CiscoWebex','ZoomWorkplace','7Zip','VisualStudioCode','MicrosoftCompanyPortal','CMTraceOpen','VisualCRedist','DotNetStandaloneRuntime','DotNetDesktopRuntime'];
 const metadata=JSON.parse(fs.readFileSync(path.join(__dirname,'../metadata/builtins.json'),'utf8')).Packages;
 for(const app of apps){
  const definition=C.APP_OPTIONS[app.Id]?.find(d=>d.key==='architecture');
  if(!definition)continue;
  const catalog=metadata.find(p=>p.Id===(app.CatalogId||app.Id));
  assert.deepEqual(definition.values.filter(v=>!v.includes('+')).sort(),[...catalog.Architectures].sort(),app.Id);
 }
 for(const id of ids){
  const state=S.appState({selected:[id]});
  state.appOptions[id].architecture='arm64';
  assert.deepEqual(S.validateApps(state,apps),[],id);
  const restored=C.importSettings(state,apps);
  assert.equal(restored.appOptions[id].architecture,'arm64');
  for(const phase of ['stage','prepare']){
   const command=C.commands(restored,apps,phase)[0];
   assert.equal(command.params.Architecture,'arm64',id);
   assert.match(S.appCode(restored,apps,phase),/-Architecture 'arm64'/);
   const source=fs.readFileSync(path.join(__dirname,'../Public',command.name+'.ps1'),'utf8');
    assert.match(source,/ValidateSet[(][^)]*['"]arm64['"]/i,id);
  }
 }
});
test('Combined architecture and version choices generate individual native prerequisite commands',()=>{
 const vc=S.appState({selected:['VisualCRedist']});
 vc.appOptions.VisualCRedist.architecture='x86+x64';
 for(const phase of ['stage','prepare']){
  assert.deepEqual(C.commands(vc,apps,phase).map(c=>c.params.Architecture),['x86','x64']);
  assert.deepEqual(S.validateApps(vc,apps),[]);
 }
 const dotnet=S.appState({selected:['DotNetRuntime'],dotnetChannel:'10.0+11.0',dotnetRuntime:true,dotnetDesktop:true,appOptions:{DotNetRuntime:{architecture:'x86+x64'}}});
 assert.deepEqual(dotnet.selected,['DotNetStandaloneRuntime','DotNetDesktopRuntime']);
 for(const phase of ['stage','prepare']){
  const commands=C.commands(dotnet,apps,phase);
  assert.equal(commands.length,8);
  assert.equal(new Set(commands.map(c=>[c.params.Channel,c.params.RuntimeType,c.params.Architecture].join('/'))).size,8);
  assert.deepEqual(S.validateApps(dotnet,apps),[]);
  assert(!S.appCode(dotnet,apps,phase).includes('x86+x64'));
  assert(!S.appCode(dotnet,apps,phase).includes('10.0+11.0'));
 }
 assert.equal(C.importSettings(dotnet,apps).appOptions.DotNetDesktopRuntime.channel,'10.0+11.0');
 assert.equal(C.importSettings(dotnet,apps).appOptions.DotNetStandaloneRuntime.channel,'10.0+11.0');
 assert.equal(C.defaults().dotnetDesktop,true);
 assert.equal(C.defaults().appOptions.CMTraceOpen.updates,true);
 assert.equal(C.defaults().appOptions.CiscoWebex.eula,false);
 assert.equal(C.defaults().appOptions.MicrosoftTeams.addin,true);
});
test('Runtime cards have independent selections, parameters and cache preparation without new module commands',()=>{
 const ids=['DotNetStandaloneRuntime','DotNetDesktopRuntime'];
 const cards=apps.filter(a=>a.CatalogId==='DotNetRuntime');
 assert.deepEqual(cards.map(a=>[a.Id,a.DisplayName,a.RuntimeType]),[
  [ids[0],'.NET Runtime','Runtime'],[ids[1],'.NET Desktop Runtime','Desktop']
 ]);
 assert(cards.every(a=>a.AddCommand==='Add-OSDStageDotNetRuntime'&&a.SyncCommand==='Sync-OSDStageDotNetRuntime'));
 const state=S.appState({selected:ids,appOptions:{
  [ids[0]]:{architecture:'arm64',channel:'11.0'},
  [ids[1]]:{architecture:'x86+x64',channel:'10.0'}
 }});
 for(const phase of ['stage','prepare']){
  assert.deepEqual(S.validateApps(state,apps),[]);
  assert.deepEqual(C.commands(state,apps,phase).map(c=>c.params),[
   {Architecture:'arm64',Channel:'11.0',RuntimeType:'Runtime'},
   {Architecture:'x86',Channel:'10.0',RuntimeType:'Desktop'},
   {Architecture:'x64',Channel:'10.0',RuntimeType:'Desktop'}
  ]);
  assert(C.commands(state,apps,phase).every(c=>c.name===(phase==='stage'?'Add':'Sync')+'-OSDStageDotNetRuntime'));
 }
 const restored=C.importSettings(state,apps);
 assert.deepEqual(restored.selected,ids);
 assert.deepEqual(restored.appOptions[ids[0]],state.appOptions[ids[0]]);
 assert.deepEqual(restored.appOptions[ids[1]],state.appOptions[ids[1]]);
 const old={...C.defaults(),selected:['DotNetRuntime'],dotnetRuntime:true,dotnetDesktop:true,dotnetChannel:'11.0',appOptions:{DotNetRuntime:{architecture:'arm64'}}};
 for(const migrated of [C.importSettings(old,apps),S.appState(old)]){
  assert.deepEqual(migrated.selected,ids);
  for(const id of ids)assert.deepEqual(migrated.appOptions[id],{architecture:'arm64',channel:'11.0'});
 }
 assert.deepEqual(S.appState({...old,dotnetRuntime:false}).selected,[ids[1]]);
 assert.deepEqual(S.appState({...old,dotnetDesktop:false}).selected,[ids[0]]);
 assert(S.validateApps({...old,dotnetRuntime:false,dotnetDesktop:false},apps).length);
 const vc=S.appState({selected:['VisualCRedist'],appOptions:{VisualCRedist:{architecture:'x86+x64+arm64'}}});
 for(const phase of ['stage','prepare']){
  assert.deepEqual(S.validateApps(vc,apps),[]);
  assert.deepEqual(C.commands(vc,apps,phase).map(c=>c.params.Architecture),['x86','x64','arm64']);
 }
 vc.appOptions.VisualCRedist.architecture='';
 assert(S.validateApps(vc,apps).length);
 assert.throws(()=>S.appCode(vc,apps,'stage'));
 state.appOptions[ids[0]].architecture='';
 assert(S.validateApps(state,apps).length);
 assert.throws(()=>S.appCode(state,apps,'stage'));
});
test('Conferencing checkboxes require an explicit choice and Webex does not silently accept the EULA',()=>{
 const state=S.appState({selected:['CiscoWebex']});
 for(const key of ['autoStart','eula','preventUpdates'])assert.equal(state.appOptions.CiscoWebex[key],false,key);
 assert.equal(C.defaults().appOptions.ZoomWorkplace.shortcut,false);
 assert.equal(C.commands(state,apps,'stage')[0].params.AcceptEula,false);
 assert.deepEqual(C.commands(state,apps,'prepare')[0].params,{Architecture:'x64'});
 for(const compact of [false,true])assert(S.appCode(state,apps,'stage',{compact}).includes('-AcceptEula:$false'));
 state.appOptions.CiscoWebex.eula=true;
 assert.equal(C.importSettings(state,apps).appOptions.CiscoWebex.eula,true);
 assert.equal(C.commands(state,apps,'stage')[0].params.AcceptEula,true);
 assert(S.appCode(state,apps,'stage').includes('-AcceptEula:$true'));
});
test('Zoom validates JSON and Webex validates additional MSI properties before generating code',()=>{
 const zoom=S.appState({selected:['ZoomWorkplace']});
 assert.deepEqual(C.APP_OPTIONS.ZoomWorkplace.map(d=>d.key),['architecture','shortcut','sso','config','recommend']);
 assert.equal(S.appCode(zoom,apps,'stage',{compact:true}).trim(),'Add-OSDStageZoomWorkplace');
 for(const key of ['config','recommend']){
  for(const invalid of ['{','[]','null','"value"','{"Bad":null}','{"Bad":[]}','{"Bad":{}}','{"bad key":true}','{"Setting":1.5}','{"Setting":"a;b"}','{"Setting":""}','{"ZoomAutoUpdate":1}','{"Setting":true,"setting":false}','{"Setting":1,"Setting":2}']){
   const state=S.appState(zoom);state.appOptions.ZoomWorkplace[key]=invalid;
   assert(C.zoomOptionError(key,invalid),invalid);
   assert(S.validateApps(state,apps).length,invalid);
   assert.throws(()=>S.appCode(state,apps,'stage'));
  }
  for(const valid of ['', '  ', '{}','{"DisableZoomOnboarding":true,"AudioAutoAdjust":1,"Setting":"example"}'])assert.equal(C.zoomOptionError(key,valid),'',valid);
 }
 const draft=S.appState(zoom);
 draft.appOptions.ZoomWorkplace={architecture:'arm64',shortcut:true,sso:'example.zoom.us',config:'{"DisableZoomOnboarding":true}',recommend:'{"AudioAutoAdjust":false}'};
 assert.deepEqual(S.validateApps(draft,apps),[]);
 const command=S.appCode(draft,apps,'stage',{compact:true});
 assert(command.includes("-Architecture 'arm64'"));
 assert(command.includes('-NoDesktopShortcut'));
 assert(command.includes("-SsoHost 'example.zoom.us'"));
 assert(command.includes("-ZConfig @{ 'DisableZoomOnboarding' = $true }"));
 assert(command.includes("-ZRecommend @{ 'AudioAutoAdjust' = $false }"));
 assert.deepEqual(C.commands(draft,apps,'prepare')[0].params,{Architecture:'arm64'});
 draft.appOptions.ZoomWorkplace.config='{}';draft.appOptions.ZoomWorkplace.recommend=' ';
 assert(!S.appCode(draft,apps,'stage').includes('-ZConfig'));
 assert(!S.appCode(draft,apps,'stage').includes('-ZRecommend'));
 assert(C.zoomOptionError('sso','https://example.zoom.us'));
 assert(C.webexOptionError('email','user@example.org'));
 assert.equal(C.webexOptionError('email','$userPrincipalName'),'');
 for(const invalid of ['ALLUSERS=2','BAD','INSTALLWV2=1\ninstallwv2=2','SETTING="test"'])assert(C.webexOptionError('msi',invalid),invalid);
 assert.equal(C.webexOptionError('msi','INSTALLWV2=1'),'');
});
test('repository app components retain availability checks before staging',()=>{
 const input={source:'repository',catalog:'https://example.org/catalog.json',repoSelected:['App'],repoItems:[{id:'App',name:'App',architecture:'x64',status:'index',blocked:false}]};
 const code=S.appCode(input,apps);assert.ok(code.indexOf('Test-OSDStageRepositoryAvailability')<code.indexOf('\r\nAdd-OSDStage -Name'));
 assert.doesNotMatch(code,/CatalogUri|Set-OSDStageConfiguration/);assert.match(S.appCode(input,apps,'prepare'),/^Sync-OSDStageRepository/);
});
test('application export has component filenames and instructions, not duplicate base scripts',()=>{
 const files=S.appPackage({selected:['7Zip']},apps);assert.deepEqual(Object.keys(files),['Apps-Stage.ps1','Apps-Prepare.ps1','README.txt']);assert.match(files['README.txt'],/not standalone scripts/);
});
test('one deployment combines the chosen apps and components before a single final check',()=>{
 const model=deploymentModel();
 const wifi={wifiMode:'xml',wifiPath:'Files\\OfficeWiFi.xml'};
 const result=model.build({base:{final:'Reboot'},parts:{updates:{scanOnly:true},apps:S.appState({selected:['7Zip']}),wifi}});
 assert.equal(result.issues.length,0);
 assert.equal((result.code.match(/^Set-OSDStageConfiguration/gm)||[]).length,1);
 assert.equal((result.code.match(/^Test-OSDStageDeployment/gm)||[]).length,1);
 const actions=result.code.match(/^(?:Add|Test)-OSDStage\w+/gm);
 assert.deepEqual(actions,['Add-OSDStage7Zip','Add-OSDStageWiFiProfile','Add-OSDStageWindowsUpdate','Test-OSDStageDeployment']);
 assert.match(result.code,/Join-Path \$stageFilesRoot/);
 assert.match(B.generate('wifi',wifi),/Join-Path \$PSScriptRoot/);
 assert.equal(model.build({base:{},parts:{certificates:{repositoryIds:'ExampleCA'}}}).code,'');
});
test('default online deployment keeps normal WinPE setup and concise staging commands',()=>{
 const model=deploymentModel();
 const result=model.build({base:{},parts:{apps:S.appState({selected:['7Zip']}),updates:{scanOnly:true}}});
 assert.equal(result.issues.length,0);
 assert.match(result.code,/Install-PackageProvider -Name NuGet/);
 assert.match(result.code,/Install-Module OSDStage -Repository PSGallery/);
 assert.match(result.code,/^Set-OSDStageConfiguration -EnableRepository:\$false$/m);
 assert.match(result.code,/^Add-OSDStage7Zip$/m);
 assert.match(result.code,/^Add-OSDStageWindowsUpdate -ScanOnly$/m);
 assert.doesNotMatch(result.code,/Write-Host|Get-Module|stageFilesRoot/);
});
test('a configured deployment retains custom settings, file text and the Windows target',()=>{
 const base={source:'both',catalog:'https://example.org/catalog.json',final:'Shutdown',cache:'DeploymentUSB',windowsPath:'D:\\'};
 const appState=S.appState({selected:['7Zip']});
 appState.appOptions['7Zip'].timeout=25;
 const result=deploymentModel().build({base,parts:{apps:appState,fonts:{repositoryIds:'ExampleFont'},filesystem:{files:[{
  action:'Content',path:'C:\\Example\\Notes.txt',content:'Line 1\r\n#requires is literal file content',encoding:'UTF8',force:false
 }]}}});
 assert.equal(result.issues.length,0);
 assert.match(result.code,/-CacheVolumeLabel 'DeploymentUSB'.*-FinalAction 'Shutdown'/);
 assert.match(result.code,/^Add-OSDStage7Zip -WindowsPath 'D:\\'$/m);
 assert.match(result.code,/^Add-OSDStageFont -Id 'ExampleFont' -WindowsPath 'D:\\'$/m);
 assert.match(result.code,/^Test-OSDStageRepositoryAvailability .* -WindowsPath 'D:\\'$/m);
 assert.match(result.code,/^Test-OSDStageDeployment -ThrowOnFailure -WindowsPath 'D:\\'$/m);
 assert.match(result.code,/-Content 'Line 1\r\n#requires is literal file content'/);
});
test('duplicate repository categories and disabled configuration are blocked before download',()=>{
 const base={source:'both',catalog:'https://example.org/catalog.json',enableBuiltIns:false};
 const parts={fonts:{repositoryIds:'ExampleFont'},scripts:{repositoryIds:'examplefont'},updates:{scanOnly:true}};
 const {code,issues}=deploymentModel().build({base,parts});
 assert.equal(code,'');
 assert.match(issues.join('\n'),/Scripts · examplefont is also selected under Fonts/);
 assert.match(issues.join('\n'),/Enable built-in apps in Deployment settings to stage Windows configuration/);
});
test('known repository types are checked while manual IDs work without their manifests',()=>{
 const model=deploymentModel(), base={source:'both',catalog:'https://example.org/catalog.json'};
 const project={base,parts:{scripts:{repositoryIds:'FontAlias'}}};
 const row={id:'ExampleFont',aliases:['fontalias'],status:'ready',type:'Font'};
 const rejected=model.build(project,[row]);
 assert.equal(rejected.code,'');
 assert.match(rejected.issues.join('\n'),/Scripts · FontAlias has package type Font. Choose a package of type Script./);
 assert.match(model.build(project,[{...row,status:'index'}]).code,/Add-OSDStage -Name @\('FontAlias'\)/);
 assert.match(model.build({base,parts:{fonts:{repositoryIds:row.id}}},[row]).code,/Add-OSDStageFont -Id 'ExampleFont'/);
});
test('.NET channels follow the UTC deadline in the bundled metadata',()=>{
 const runtime=apps.find(app=>app.Id==='DotNetDesktopRuntime');
 assert.deepEqual(C.supportedDotNetChannels(runtime,new Date('2026-11-10T23:59:59Z')),['8.0','9.0','10.0','11.0']);
 assert.deepEqual(C.supportedDotNetChannels(runtime,new Date('2026-11-11T00:00:00Z')),['10.0','11.0']);
 const unsupported={...runtime,ChannelSupportEndDates:{...runtime.ChannelSupportEndDates,'8.0':'2000-01-01'}};
 const state=S.appState({selected:['DotNetRuntime'],dotnetChannel:'8.0'});
 assert.throws(()=>S.appCode(state,[unsupported]),/\.NET 8\.0 is unavailable/);
});
test('changing app sources keeps only selections from enabled matching sources',()=>{
 const model=deploymentModel();
 const base=S.baseState({source:'both',catalog:'https://example.org/catalog.json'});
 const saved={catalog:base.catalog,selected:['7Zip'],repoSelected:['Editor'],repoItems:[{id:'Editor',name:'Editor',status:'ready',type:'App',architecture:'x64'}]};
 const onlyRepo=model.appsForBase(saved,{...base,enableBuiltIns:false});
 assert.equal(onlyRepo.selected.length,0);
 assert.equal(onlyRepo.source,'repository');
 assert.ok(model.build({base:{...base,enableBuiltIns:false},parts:{apps:onlyRepo}}).code.includes("Add-OSDStage -Name @('Editor')"));
 for (const changed of [{...base,source:'builtin'},{...base,catalog:'https://other.example/catalog.json'}]) {
  const builtIn=model.appsForBase(saved,changed);
  assert.equal(builtIn.repoSelected.length,0);
  assert.equal(builtIn.repoItems.length,0);
  const result=model.build({base:changed,parts:{apps:builtIn}});
  assert.equal(result.issues.length,0); assert.match(result.code,/Add-OSDStage7Zip/); assert.doesNotMatch(result.code,/Editor/);
 }
});

test('online builder preserves old selections and removes packages independently',()=>{
 const model=deploymentModel();
 const base=S.baseState({source:'both',catalog:'https://example.org/catalog.json',mode:'offline',final:'Reboot'});
 const saved=S.appState({mode:'offline',skipRefresh:true,source:'both',catalog:base.catalog,selected:['7Zip','MicrosoftTeams'],repoSelected:['Editor'],repoItems:[{id:'Editor',name:'Example editor',status:'ready',architecture:'x64',type:'App'}]});
 const old={base,parts:{apps:saved,fonts:{repositoryIds:'OfficeFont, SignageFont',repositorySkipRefresh:true},updates:{scanOnly:true}}};
 const current=model.onlineProject(old);
 assert.equal(current.base.final,'Reboot');
 assert.equal(current.base.mode,'online');
 assert.equal(model.appsForBase(saved,base).mode,'online');
 assert.equal(current.parts.apps.skipRefresh,false);
 assert.equal(old.parts.apps.mode,'offline');
 const items=model.selections(current);
 assert.deepEqual(Array.from(items,i=>i.key),['builtin:7Zip','builtin:MicrosoftTeams','repo:Editor','fonts:OfficeFont','fonts:SignageFont','updates']);
 model.removeComponent(current.parts,items[3]);
 const output=model.build(current);
 assert.equal(output.issues.length,0);
 assert.match(output.code,/Add-OSDStageFont -Id 'SignageFont'/);
 assert.match(output.code,/Add-OSDStage7Zip/);
 assert.match(output.code,/Add-OSDStageWindowsUpdate/);
 assert.doesNotMatch(output.code,/OfficeFont|-SkipCacheRefresh|-RequireOfflineReady/);
 model.removeComponent(current.parts,items[4]);
 model.removeComponent(current.parts,items[5]);
 assert.equal(model.selections(current).length,3);
 assert.equal(Object.hasOwn(current.parts,'fonts'),false);
});

async function testCatalogLoading() {
 const api=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../site/builders/app-catalog.js'),'utf8')+';AppCatalog',{BuilderCore:C});
 const catalog='https://example.org/packages/catalog.json', ids=['Editor','Fonts','BadApp','SevenOther','ReservedArm'];
 const index={SchemaVersion:2,Packages:ids.map(id=>({Id:id,Architectures:[{Architecture:id==='ReservedArm'?'arm64':'x64',Manifest:id+'/package.json'}]}))};
 const read=async url=>{
  if(url===catalog)return index;
  const id=new URL(url).pathname.split('/')[2];
  assert.ok(ids.includes(id)); assert.equal(url,'https://example.org/packages/'+id+'/package.json');
  if(id==='BadApp')throw Error('Missing manifest');
  return {SchemaVersion:2,Id:id,Architecture:'x64',PackageType:id==='Fonts'?'Font':'App',DisplayName:id+' display name',Version:'1.0',Payload:{Sha256:'f'.repeat(64)}};
 };
 const signal=new AbortController().signal;
 const rows=await api.load(catalog,signal,read);
 assert.deepEqual(Array.from(rows.filter(api.selectable),p=>p.name),['Editor display name','SevenOther display name']);
 assert.equal(rows.find(p=>p.id==='BadApp').status,'error');
 const controller=new AbortController();
 controller.abort();
 await assert.rejects(api.load(catalog,controller.signal,read));
 console.log('PASS repository loads relative manifests and exposes compatible apps');
 tests++;
}

if(process.env.BUILDER_FIXTURE_DIR){const dir=process.env.BUILDER_FIXTURE_DIR;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'base-only.ps1'),S.baseCode({source:'both',catalog:'https://example.org/catalog.json'}));fs.writeFileSync(path.join(dir,'updates-only.ps1'),S.baseCode({}).replace('# === BEGIN CONFIGURATION COMPONENTS ===',B.generate('updates',{})));for(const phase of ['stage','prepare'])fs.writeFileSync(path.join(dir,'apps-'+phase+'.ps1'),S.appCode({selected:['Microsoft365Apps','7Zip','DotNetRuntime'],dotnetRuntime:true,dotnetDesktop:true},apps,phase));for(const [type,input]of Object.entries(componentExamples))fs.writeFileSync(path.join(dir,'component-'+type+'.ps1'),B.generate(type,input));fs.writeFileSync(path.join(dir,'commands.json'),JSON.stringify(Object.entries(componentExamples).flatMap(([type,input])=>B.commands(type,input))));let code=C.generate(base(),apps,'stage');const blocks=[B.generate('wifi',{wifiMode:'xml',wifiPath:'Files\\WiFi.xml'}),B.generate('registry',{registry:[{path:'HKLM:\\SOFTWARE\\X',name:'A',type:'DWord',value:'1',view:'Registry64'}]}),B.generate('certificates',{repositoryIds:'RootCA'})];code=code.replace('# === BEGIN CONFIGURATION COMPONENTS ===',blocks.join('\r\n'));fs.writeFileSync(path.join(dir,'combined-stage.ps1'),code);fs.writeFileSync(path.join(dir,'prepare.ps1'),C.generate(base(),apps,'prepare'));}
testCatalogLoading().then(()=>console.log(tests+' builder checks passed.')).catch(error=>{console.error(error);process.exitCode=1;});
