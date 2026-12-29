/* Shared read-only catalog and manifest validation. No archive requests. */
const WorkspaceRepository = (() => {
  'use strict';
  const ARCH = ['x64','arm64','any'];
  const TYPES = ['App','Script','Font','Certificate','Driver','Wallpaper','LockScreen'];
  const MAX_JSON = 5 * 1024 * 1024;
  const validId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) && !x.includes('..') && x.length <= 180;
  // The same version label is compared and saved verbatim in deployment projects.
  // Never truncate an accepted version or treat a URL as a version.
  const validVersion = x => typeof x === 'string' && x.length <= 180 && x.trim() === x &&
    /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._+()\-]*$/u.test(x);
  const str = x => typeof x === 'string' ? x : '';
  const safeName = x => str(x).slice(0,200);
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  function url(value, base) {
    if(typeof value !== 'string' || !value.trim()) throw Error('A URL is required.');
    let u; try {u = new URL(value.replaceAll('\\','/'),base);} catch {throw Error('Invalid URL.');}
    if(u.protocol !== 'https:' || u.username || u.password || u.hash) throw Error('Use HTTPS without embedded credentials or fragments.');
    return u.href;
  }
  function abort(signal) {if(signal?.aborted) throw new DOMException('Scan cancelled','AbortError');}
  function bounded(signal,ms=20000) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal?.addEventListener('abort',stop,{once:true});
    if(signal?.aborted)stop();
    const timer=setTimeout(stop,ms);
    return {signal:controller.signal,close(){clearTimeout(timer);signal?.removeEventListener('abort',stop);}};
  }
  async function bytes(response,limit,signal,onProgress) {
    const size = Number(response.headers.get('Content-Length'));
    if(size>limit) {await response.body?.cancel();throw Object.assign(Error('File exceeds the browser scan limit.'),{limited:true});}
    if(!response.body)throw Error('Response body unavailable.');
    const reader=response.body.getReader(), chunks=[];
    let n=0;
    try {
      while(true) {
        abort(signal);const {done,value}=await reader.read();if(done)break;
        n+=value.byteLength;if(n>limit)throw Object.assign(Error('File exceeds the browser scan limit.'),{limited:true});
        chunks.push(value);onProgress?.(n,size||null);
      }
    } finally {try {await reader.cancel();} catch {} reader.releaseLock();}
    const result=new Uint8Array(n);let off=0;
    for(const c of chunks){result.set(c,off);off+=c.byteLength;}
    return result;
  }
  async function json(address,signal,fetcher=fetch) {
    const scope=bounded(signal);
    try {
      const response=await fetcher(address,{signal:scope.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
      if(!response.ok)throw Object.assign(Error('HTTP '+response.status),{http:response.status});
      const data=await bytes(response,MAX_JSON,scope.signal);
      try {return JSON.parse(new TextDecoder().decode(data));}catch{throw Object.assign(Error('Invalid JSON.'),{invalid:true});}
    } catch(e) {
      abort(signal);
      if(e.http||e.invalid||e.limited)throw e;
      throw Object.assign(Error('Browser could not read this URL (network, CORS or timeout).'),{unverified:true});
    } finally{scope.close();}
  }
  const finding=(code,message,severity='error')=>({code,message,severity});
  function index(data,base,reserved=[]) {
    if(!object(data)||String(data.SchemaVersion)!=='2'||!Array.isArray(data.Packages))throw Object.assign(Error('Expected schema 2 with a Packages array.'),{invalid:true});
    if(data.Packages.length>500)throw Object.assign(Error('The Builder supports up to 500 catalog IDs.'),{limited:true});
    const rows=[],owners=new Map(), reservedIds=new Set(reserved.map(x=>x.toLowerCase()));
    const record=(id,entry)=>{const k=id.toLowerCase();if(!owners.has(k))owners.set(k,[]);owners.get(k).push(entry);};
    for(const [i,p] of data.Packages.entries()){
      const id=safeName(p?.Id)||'(missing ID)', aliases=Array.isArray(p?.Aliases)?p.Aliases:[], errs=[];
      if(!validId(p?.Id))errs.push(finding('ID','Invalid package ID.'));
      else {record(p.Id,{i,kind:'id'});if(reservedIds.has(p.Id.toLowerCase()))errs.push(finding('RESERVED','ID conflicts with a built-in component.'));}
      if(p?.Aliases!==undefined && (!Array.isArray(p.Aliases)||p.Aliases.some(a=>!validId(a))))errs.push(finding('ALIAS','Invalid alias list.'));
      for(const a of aliases)if(validId(a)){record(a,{i,kind:'alias'});if(reservedIds.has(a.toLowerCase()))errs.push(finding('RESERVED_ALIAS','Alias conflicts with a built-in component.'));}
      const variants=Array.isArray(p?.Architectures)&&p.Architectures.length?p.Architectures:[null];
      if(!Array.isArray(p?.Architectures)||!p.Architectures.length)errs.push(finding('VARIANTS','A non-empty Architectures array is required.'));
      const counts=new Map();
      for(const v of variants){const a=str(v?.Architecture).toLowerCase();counts.set(a,(counts.get(a)||0)+1);}
      for(const [j,v] of variants.entries()){
        const a=str(v?.Architecture).toLowerCase(), f=errs.slice();
        if(!ARCH.includes(a))f.push(finding('ARCH','Repository variants must be x64, arm64 or any.'));
        if(counts.get(a)>1)f.push(finding('DUP_VARIANT','Duplicate architecture variant.'));
        let manifestUrl='';
        try{manifestUrl=url(v?.Manifest,base);}catch{f.push(finding('MANIFEST_URL','Invalid or missing HTTPS manifest reference.'));}
        rows.push({key:i+':'+j,owner:i,id,name:id,architecture:a||'—',aliases:aliases.filter(validId),manifestUrl,version:'',type:'Unknown',vendor:'',sha256:'',packageUrl:'',findings:f,metadata:'unchecked',reachability:'unchecked',payload:'unchecked'});
        if(rows.length>1000)throw Object.assign(Error('The Builder supports up to 1,000 architecture variants.'),{limited:true});
      }
    }
    const conflicts=new Set();
    for(const entries of owners.values())if(entries.length>1)for(const e of entries)conflicts.add(e.i);
    const references=new Map();
    for(const r of rows){
      if(conflicts.has(r.owner))r.findings.push(finding('IDENTITY_COLLISION','Duplicate canonical ID or alias.'));
      if(r.manifestUrl){if(!references.has(r.manifestUrl))references.set(r.manifestUrl,[]);references.get(r.manifestUrl).push(r);}
    }
    for(const group of references.values())if(group.length>1)for(const r of group)r.findings.push(finding('DUP_REFERENCE','Manifest URL is referenced more than once.'));
    return rows;
  }
  function manifest(row,m) {
    const errors=[];
    if(!object(m)||String(m.SchemaVersion)!=='2')errors.push(finding('SCHEMA','Manifest must use schema 2.'));
    if(!validId(m?.Id)||m.Id.toLowerCase()!==row.id.toLowerCase())errors.push(finding('MANIFEST_ID','Manifest ID does not match the catalog.'));
    if(str(m?.Architecture).toLowerCase()!==row.architecture)errors.push(finding('MANIFEST_ARCH','Manifest architecture does not match the catalog.'));
    if(!validVersion(m?.Version))errors.push(finding('VERSION',
      'Use a version of up to 180 characters starting with a letter or digit. Spaces, dots, underscores, plus signs, hyphens and parentheses are allowed.'));
    const type=TYPES.find(t=>t.toLowerCase()===(str(m?.PackageType).trim()||'App').toLowerCase());
    if(!type||(m?.PackageType!=null&&typeof m.PackageType!=='string'))errors.push(finding('PACKAGE_TYPE','Unsupported package type.'));
    if(type==='Certificate'&&!['root','ca'].includes(str(m.CertificateStore).toLowerCase()))errors.push(finding('CERT_STORE','CertificateStore must be Root or CA.'));
    const codes=m?.SuccessCodes;
    if(!Array.isArray(codes)||!codes.length||codes.some(c=>!Number.isInteger(c)||c < -2147483648||c > 2147483647))errors.push(finding('SUCCESS_CODES','SuccessCodes must contain integer exit codes.'));
    if(m?.Payload?.FileName!=='Package.zip'||!/^[a-f0-9]{64}$/i.test(str(m?.Payload?.Sha256)))errors.push(finding('PAYLOAD','Payload must reference Package.zip with a SHA-256 hash.'));
    return {...row,name:safeName(m?.DisplayName)||row.id,vendor:safeName(m?.Vendor),version:safeName(m?.Version),type:type||'Unknown',sha256:str(m?.Payload?.Sha256).toLowerCase(),packageUrl:row.manifestUrl?url('Package.zip',row.manifestUrl):'',metadata:errors.length?'failed':'passed',findings:[...row.findings,...errors]};
  }
  const hasError=r=>r.findings.some(f=>f.severity==='error');
  async function scan(base,signal,notify=()=>{},reserved=[],fetcher=fetch) {
    const source=url(base);
    const rows=index(await json(source,signal,fetcher),source,reserved);
    notify(0,rows.length,{phase:'catalog',rows});
    let next=0,done=0;
    async function worker(){
      while(next<rows.length){
        abort(signal);const i=next++;let r=rows[i];
        if(hasError(r)){r={...r,metadata:'failed'};}
        else {
          try{r=manifest(r,await json(r.manifestUrl,signal,fetcher));}
          catch(e){abort(signal);const unverified=e.unverified||e.limited||[401,403,429].includes(e.http);r={...r,metadata:unverified?'unchecked':'failed',findings:[...r.findings,finding('MANIFEST_READ',e.message,unverified?'unchecked':'error')]};}
        }
        rows[i]=r;notify(++done,rows.length,{phase:'manifests',rows});
      }
    }
    await Promise.all(Array.from({length:Math.min(4,rows.length)},worker));
    abort(signal);
    abort(signal);return rows;
  }
  function builderRows(rows) {
    const groups=new Map();
    for(const r of rows){const key=r.id.toLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
    return Array.from(groups.values(),g=>{
      const r=g.find(x=>x.architecture==='x64')||g.find(x=>x.architecture==='any');
      // OSDStage reads all manifests for an ID before choosing the target architecture.
      const failed=g.filter(x=>hasError(x)||x.metadata==='failed');
      const unchecked=g.filter(x=>x.metadata!=='passed'&&x.metadata!=='failed'&&!hasError(x));
      const problems=[
        ...failed.map(x=>x.architecture.toUpperCase()+' manifest failed validation'),
        ...unchecked.map(x=>x.architecture.toUpperCase()+' manifest could not be verified in the browser')
      ];
      const status=failed.length?'error':unchecked.length?'unchecked':r?'ready':'incompatible';
      if(!r&&!problems.length)problems.push('No x64 or any variant');
      const image=g.find(x=>['Wallpaper','LockScreen'].includes(x.type));
      return {id:g[0].id,name:(r||g[0]).name,aliases:g[0].aliases,architecture:r?.architecture||'',version:r?.version||'',type:r?.type||g[0].type,
        sha256:status==='ready'?r.sha256:'',
        hasImage:!!image,status,error:problems.join('. '),blocked:status!=='ready',verified:status==='ready'};
    });
  }
  // Only validator-controlled codes and enum values may cross the export boundary.
  // Catalog and manifest text can contain signed URLs, credentials or other private data.
  const findingCodes=new Set(['ID','RESERVED','ALIAS','RESERVED_ALIAS','VARIANTS','ARCH','DUP_VARIANT',
    'MANIFEST_URL','IDENTITY_COLLISION','DUP_REFERENCE','SCHEMA','MANIFEST_ID','MANIFEST_ARCH',
    'VERSION','PACKAGE_TYPE','CERT_STORE','SUCCESS_CODES','PAYLOAD','MANIFEST_READ']);
  function exportRows(rows){
    // The scan preserves catalog order, including failed entries. Number from one.
    const entries=new Map();
    return rows.map(row=>{
      if(!entries.has(row.owner))entries.set(row.owner,{entry:entries.size+1,variant:0});
      const position=entries.get(row.owner);
      return {
        entry:position.entry,variant:++position.variant,
        architecture:ARCH.includes(row.architecture)?row.architecture:'unknown',
        type:TYPES.includes(row.type)?row.type:'Unknown',
        metadata:hasError(row)||row.metadata==='failed'?'failed':row.metadata==='passed'?'passed':'unchecked',
        findings:row.findings.map(f=>({
          code:findingCodes.has(f.code)?f.code:'UNKNOWN',
          severity:f.severity==='error'?'error':'unchecked'
        }))
      };
    });
  }
  function validationReport(rows){
    const variants=exportRows(rows);
    const counts={entries:new Set(variants.map(r=>r.entry)).size,variants:variants.length,passed:0,failed:0,unchecked:0};
    for(const row of variants)counts[row.metadata]++;
    return {scope:'metadata-only',scannedAtUtc:new Date().toISOString(),zipChecked:false,sha256Checked:false,counts,variants};
  }
  function reportSummary(report){
    const c=report.counts;
    return ['OSDStage catalog validation · Metadata only · '+report.scannedAtUtc,
      c.entries+' catalog '+(c.entries===1?'entry':'entries')+' · '+c.variants+' '+(c.variants===1?'variant':'variants'),
      c.passed+' passed · '+c.failed+' failed · '+c.unchecked+' unverified',
      'ZIP files and SHA-256 hashes were not checked.'].join('\n');
  }
  return {url,index,manifest,scan,validVersion,builderRows,exportRows,validationReport,reportSummary,hasError};
})();
if(typeof module!=='undefined')module.exports=WorkspaceRepository;
