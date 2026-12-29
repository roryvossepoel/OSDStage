const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../site/builder/repository-engine.js');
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
test('validation export keeps failed and unverified variants in catalog order without making more requests',async()=>{
 const entries={...catalog,Packages:[...catalog.Packages,{Id:'Broken',Architectures:[]}]};
 const calls=[];
 const fetcher=async u=>{
  calls.push(u);
  if(u===base)return new Response(JSON.stringify(entries));
  if(u.includes('/arm/'))return new Response('',{status:404});
  if(u.includes('/neutral/'))throw Error('Network unavailable');
  return new Response(JSON.stringify(manifest('x64')));
 };
 const rows=await R.scan(base,new AbortController().signal,()=>{},[],fetcher);
 const report=R.validationReport(rows);
 assert.equal(report.scope,'metadata-only');
 assert.equal(report.zipChecked,false);
 assert.equal(report.sha256Checked,false);
 assert.equal(new Date(report.scannedAtUtc).toISOString(),report.scannedAtUtc);
 assert.deepEqual(report.counts,{entries:2,variants:4,passed:1,failed:2,unchecked:1});
 assert.deepEqual(report.variants.map(r=>[r.entry,r.variant,r.metadata,r.findings[0]?.code]),[
  [1,1,'failed','MANIFEST_READ'],[1,2,'unchecked','MANIFEST_READ'],[1,3,'passed',undefined],[2,1,'failed','VARIANTS']
 ]);
 const summary=R.reportSummary(report);
 assert(summary.includes(report.scannedAtUtc));
 assert.match(summary,/1 passed · 2 failed · 1 unverified/);
 assert.match(summary,/ZIP files and SHA-256 hashes were not checked/);
 assert.equal(calls.length,4);
 assert(calls.every(u=>u.endsWith('.json')));
});
test('reports and summaries exclude private identifiers, URLs, hashes and untrusted manifest or error text',()=>{
 const privateText='https://private.example/file?sig=secret';
 const row=R.index(catalog,base)[0];
 const first=R.manifest(row,{...manifest('arm64'),DisplayName:privateText,Vendor:privateText,Version:privateText});
 const bad={...first,id:'secret',aliases:['secret'],architecture:privateText,owner:privateText,key:privateText,
  type:privateText,metadata:privateText,findings:[{code:privateText,severity:privateText,message:privateText}]};
 const report=R.validationReport([first,bad]);
 assert.deepEqual(report.variants,[
  {entry:1,variant:1,architecture:'arm64',type:'App',metadata:'failed',findings:[{code:'VERSION',severity:'error'}]},
  {entry:2,variant:1,architecture:'unknown',type:'Unknown',metadata:'unchecked',findings:[{code:'UNKNOWN',severity:'unchecked'}]}
 ]);
 for(const output of [JSON.stringify(report),R.reportSummary(report)]){
  for(const field of ['https:',hash,'secret','Editor','example','sig='])assert(!output.includes(field));
 }
});
test('all-failed and empty catalog results can be reported without a connected repository',()=>{
 const invalid=R.index({SchemaVersion:2,Packages:[{}]},base);
 assert.deepEqual(R.validationReport(invalid).counts,{entries:1,variants:1,passed:0,failed:1,unchecked:0});
 assert.deepEqual(R.validationReport([]).counts,{entries:0,variants:0,passed:0,failed:0,unchecked:0});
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
test('a bad or unreadable sibling manifest blocks just its package ID before x64 selection',async()=>{
 const entries={...catalog,Packages:[...catalog.Packages,{Id:'Other',Architectures:[{Architecture:'any',Manifest:'other.json'}]}]};
 for(const unreadable of [false,true]){
  const fetcher=async u=>{
   if(u===base)return Response.json(entries);
   if(u.endsWith('/other.json'))return Response.json({...manifest('any'),Id:'Other'});
   if(u.includes('/arm/')){
    if(unreadable)throw Error('Network unavailable');
    return Response.json({...manifest('arm64'),Id:'Wrong'});
   }
   return Response.json(manifest(u.includes('/neutral/')?'any':'x64'));
  };
  const rows=await R.scan(base,new AbortController().signal,()=>{},[],fetcher);
  const [blocked,valid]=R.builderRows(rows);
  assert.equal(blocked.status,unreadable?'unchecked':'error');
  assert.equal(blocked.blocked,true);
  assert.equal(blocked.verified,false);
  assert.match(blocked.error,unreadable?/ARM64.*could not be verified/:/ARM64.*failed validation/);
  assert.equal(valid.status,'ready');
  assert.equal(valid.id,'Other');
  assert.equal(rows.find(r=>r.architecture==='x64').metadata,'passed');
 }
});

test('the project hash belongs to the selected variant and is withheld if any sibling fails',()=>{
 const data=R.index(catalog,base).map(r=>R.manifest(r,{...manifest(r.architecture),
   Payload:{FileName:'Package.zip',Sha256:(r.architecture==='x64'?'A':'b').repeat(64)}}));
 assert.equal(R.builderRows(data)[0].sha256,'a'.repeat(64));
 assert.equal(R.builderRows(data.filter(r=>r.architecture!=='x64'))[0].sha256,'b'.repeat(64));
 data[0].metadata='failed';
 assert.equal(R.builderRows(data)[0].sha256,'');
});

test('validate manifest versions before selection and preserve version labels exactly',()=>{
 const row=R.index(catalog,base)[2];
 for(const Version of ['1.0 (x64)','1.1.0-rc1+build.27','Preview 2','v'.repeat(180)]){
  const entry=R.manifest(row,{...manifest('x64'),Version});
  assert.equal(entry.metadata,'passed');
  assert.equal(R.builderRows([entry])[0].version,Version);
 }
 for(const Version of ['','1.0 ','\n1.0','1.0\n','v'.repeat(181),'https://private.test/?sig=secret',null,42]){
  const entry=R.manifest(row,{...manifest('x64'),Version});
  assert(entry.findings.some(f=>f.code==='VERSION'));
  assert.equal(R.builderRows([entry])[0].status,'error');
 }
});
