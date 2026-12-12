const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['site/builders/apps.js','site/builders/core.js','site/builders/scopes.js','site/builders/components.js','site/builders/project-model.js','site/workspace-preview/workspace-code.js'];
const context=vm.createContext({console,URL,TextEncoder,TextDecoder,Date});
for(const f of files)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const evaluate=s=>vm.runInContext(s,context);
const result=evaluate("WorkspaceCode.build({base:{},parts:{apps:BuilderScopes.appState({selected:['7Zip','Microsoft365Apps']}),updates:{scanOnly:true}}})");
test('readable script has one foundation, structured Office XML and one final check',()=>{
 assert.deepEqual(Array.from(result.issues),[]);
 assert(result.code.includes('    # Configure OSDStage\r\n    Set-OSDStageConfiguration -EnableRepository:$false'));
 assert(result.code.includes("    $officeXml = @'\r\n<Configuration>"));
 assert(result.code.includes("\r\n'@\r\n    [IO.File]::WriteAllText"));
 assert(result.code.includes('    Add-OSDStage7Zip'));
 assert(!result.code.includes('\r\n\r\n'), 'No unnecessary structural blank lines');
 assert.equal((result.code.match(/Test-OSDStageDeployment/g)||[]).length,1);
 assert(result.code.indexOf('Add-OSDStageWindowsUpdate')<result.code.indexOf('Test-OSDStageDeployment'));
});
const mixed=evaluate("WorkspaceCode.build({base:{source:'both',catalog:'https://example.test/catalog.json',final:'Reboot',windowsPath:'D:\\\\'},parts:{apps:BuilderScopes.appState({source:'both',catalog:'https://example.test/catalog.json',selected:['7Zip'],repoSelected:['ExampleApp'],repoItems:[{id:'ExampleApp',name:'ExampleApp',architecture:'x64',version:'1',type:'App',status:'ready',blocked:false}]}),fonts:{repositoryIds:'ExampleFont'},filesystem:{files:[{action:'Content',path:'C:\\\\Example\\\\Notes.txt',content:'Line 1\\r\\n#requires is literal file content',encoding:'UTF8',force:false}]},updates:{scanOnly:true}}},[{id:'ExampleApp',type:'App',status:'ready',aliases:[]},{id:'ExampleFont',type:'Font',status:'ready',aliases:[]}])");
test('one repository preflight precedes all workloads and literal file content is unchanged',()=>{
 assert.deepEqual(Array.from(mixed.issues),[]);
 assert.equal((mixed.code.match(/Test-OSDStageRepositoryAvailability/g)||[]).length,1);
 assert(mixed.code.indexOf('Test-OSDStageRepositoryAvailability')<mixed.code.indexOf('Add-OSDStage7Zip'));
 assert(mixed.code.includes('ExampleApp'));assert(mixed.code.includes('ExampleFont'));
 assert(mixed.code.includes("'Line 1\r\n#requires is literal file content'"));
 assert(mixed.code.includes("-FinalAction 'Reboot'"));
});
const long=evaluate("WorkspaceCode.formatCommand({name:'Add-OSDStage',params:{Name:Array.from({length:12},(_,i)=>'ExamplePackage'+i)},dest:true},'D:\\\\',true)");
test('long command uses safe parameter and array boundaries',()=>{
 assert(long.includes('Name @(\r\n'));
 assert(long.includes("'ExamplePackage11'\r\n"));
 assert(long.includes("-WindowsPath 'D:\\'"));
});
const out=path.join(root,'dist','workspace-code-tests');
fs.mkdirSync(out,{recursive:true});
for(const [name,code] of [['office.ps1',result.code],['mixed.ps1',mixed.code],['long.ps1',long]])if(code)fs.writeFileSync(path.join(out,name),'\ufeff'+code);
