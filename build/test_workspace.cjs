const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../site/workspace-preview/repository-engine.js');
const base='https://example.test/repo/catalog.json', hash='a'.repeat(64);
const catalog={SchemaVersion:2,Packages:[{Id:'Editor',Aliases:['OldEditor'],Architectures:[{Architecture:'arm64',Manifest:'arm/manifest.json'},{Architecture:'any',Manifest:'neutral/manifest.json'},{Architecture:'x64',Manifest:'x64/manifest.json'}]}]};
function manifest(a){return {SchemaVersion:2,Id:'Editor',Architecture:a,Version:'1.0',PackageType:'App',SuccessCodes:[0,3010],Payload:{FileName:'Package.zip',Sha256:hash}};}
test('retains all variants and selects exact x64',()=>{
 const rows=R.index(catalog,base).map(r=>R.manifest(r,manifest(r.architecture)));
 assert.equal(rows.length,3);assert.equal(R.builderRows(rows)[0].architecture,'x64');
 assert.equal(R.builderRows(rows)[0].status,'ready');
});
test('does not silently fall back from an invalid exact variant',()=>{
 const rows=R.index(catalog,base).map(r=>R.manifest(r,manifest(r.architecture==='x64'?'arm64':r.architecture)));
 assert.equal(R.builderRows(rows)[0].status,'error');
});
test('identity collisions and invalid x86 repository variants are retained',()=>{
 const data={SchemaVersion:2,Packages:[...catalog.Packages,{Id:'OldEditor',Architectures:[{Architecture:'x86',Manifest:'old.json'}]}]};
 const rows=R.index(data,base);assert.equal(rows.length,4);assert(rows.every(R.hasError));
});
test('rejects credentials and insecure references',()=>{
 assert.throws(()=>R.url('http://example.test/'));assert.throws(()=>R.url('https://user@example.test/'));
});
test('invalid success codes and hash do not pass metadata',()=>{
 const r=R.index(catalog,base)[0];
 assert.equal(R.manifest(r,{...manifest('arm64'),SuccessCodes:[],Payload:{FileName:'Package.zip',Sha256:'x'}}).metadata,'failed');
});
test('metadata scan never requests package archives',async()=>{
 const calls=[];const fetcher=async(u,o)=>{calls.push([u,o.method||'GET']);if(u===base)return new Response(JSON.stringify(catalog));const a=u.includes('/arm/')?'arm64':u.includes('/neutral/')?'any':'x64';return new Response(JSON.stringify(manifest(a)));};
 const rows=await R.scan(base,new AbortController().signal,()=>{},[],fetcher);
 assert.equal(rows.length,3);assert(rows.every(r=>r.metadata==='passed'&&r.reachability==='unchecked'));assert(!calls.some(([u])=>u.endsWith('.zip')));
 assert(!JSON.stringify(R.exportRows(rows)).includes('example.test'));
});
test('browser API exposes metadata checks only, no archive download or ZIP inspection',()=>{
 assert.equal(R.full,undefined);assert.equal(R.inspectZip,undefined);
});
test('reports separate catalog and manifest stages',async()=>{
 const phases=[],calls=[];
 const fetcher=async(u,o)=>{calls.push([u,o.method||'GET']);if(u===base)return new Response(JSON.stringify(catalog));const a=u.includes('/arm/')?'arm64':u.includes('/neutral/')?'any':'x64';return new Response(JSON.stringify(manifest(a)));};
 const rows=await R.scan(base,new AbortController().signal,(_n,_total,p)=>phases.push(p.phase),[],fetcher);
 assert.equal(phases[0],'catalog');assert.equal(phases.at(-1),'manifests');assert(rows.every(r=>r.metadata==='passed'));
 assert(!calls.some(([u])=>u.endsWith('.zip')));
});

test('native image manifests remain typed, and failed metadata never authorizes a package',()=>{
 for(const PackageType of ['Wallpaper','LockScreen']){
  const rows=R.index(catalog,base).map(r=>R.manifest(r,{...manifest(r.architecture),PackageType}));
  const row=R.builderRows(rows)[0];
  assert.equal(row.type,PackageType);
  assert.equal(row.verified,true);
  const invalid=R.index(catalog,base).map(r=>R.manifest(r,{...manifest(r.architecture),PackageType,Payload:{FileName:'one.png'}}));
  assert.equal(R.builderRows(invalid)[0].verified,false);
 }
});
