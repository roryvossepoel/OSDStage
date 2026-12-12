/* Preview: one read-only repository model for catalog, validator and builder. */
const WorkspaceRepository = (() => {
  'use strict';
  const ARCH = ['x64','arm64','any'];
  const TYPES = ['App','Script','Font','Certificate','Driver'];
  const LIMIT = 128 * 1024 * 1024;
  const MAX_JSON = 5 * 1024 * 1024;
  const validId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) && !x.includes('..') && x.length <= 180;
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
    if(data.Packages.length>500)throw Object.assign(Error('Preview limit: 500 catalog IDs.'),{limited:true});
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
        if(rows.length>1000)throw Object.assign(Error('Preview limit: 1,000 architecture variants.'),{limited:true});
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
    if(!str(m?.Version).trim())errors.push(finding('VERSION','Manifest version is missing.'));
    const type=TYPES.find(t=>t.toLowerCase()===(str(m?.PackageType).trim()||'App').toLowerCase());
    if(!type||(m?.PackageType!=null&&typeof m.PackageType!=='string'))errors.push(finding('PACKAGE_TYPE','Unsupported package type.'));
    if(type==='Certificate'&&!['root','ca'].includes(str(m.CertificateStore).toLowerCase()))errors.push(finding('CERT_STORE','CertificateStore must be Root or CA.'));
    const codes=m?.SuccessCodes;
    if(!Array.isArray(codes)||!codes.length||codes.some(c=>!Number.isInteger(c)||c < -2147483648||c > 2147483647))errors.push(finding('SUCCESS_CODES','SuccessCodes must contain integer exit codes.'));
    if(m?.Payload?.FileName!=='Package.zip'||!/^[a-f0-9]{64}$/i.test(str(m?.Payload?.Sha256)))errors.push(finding('PAYLOAD','Payload must reference Package.zip with a SHA-256 hash.'));
    return {...row,name:safeName(m?.DisplayName)||row.id,vendor:safeName(m?.Vendor),version:safeName(m?.Version),type:type||'Unknown',sha256:str(m?.Payload?.Sha256).toLowerCase(),packageUrl:row.manifestUrl?url('Package.zip',row.manifestUrl):'',metadata:errors.length?'failed':'passed',findings:[...row.findings,...errors]};
  }
  const hasError=r=>r.findings.some(f=>f.severity==='error');
  async function head(row,signal,fetcher) {
    const scope=bounded(signal,12000);
    try {
      const r=await fetcher(row.packageUrl,{method:'HEAD',signal:scope.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
      if(r.ok)return {...row,reachability:'passed',size:Number(r.headers.get('Content-Length'))||null};
      if(r.status===404||r.status===410)return {...row,reachability:'failed',findings:[...row.findings,finding('ZIP_MISSING','Package.zip returned HTTP '+r.status+'.')]};
      return {...row,reachability:'unchecked',findings:[...row.findings,finding('ZIP_HEAD','ZIP accessibility not verified (HTTP '+r.status+').','unchecked')]};
    } catch {abort(signal);return {...row,findings:[...row.findings,finding('ZIP_ACCESS','ZIP accessibility not verified (network, CORS or timeout).','unchecked')]};}
    finally{scope.close();}
  }
  async function scan(base,signal,notify=()=>{},reserved=[],fetcher=fetch) {
    const source=url(base);
    const rows=index(await json(source,signal,fetcher),source,reserved);
    let next=0,done=0;
    notify(0,rows.length);
    async function worker(){
      while(next<rows.length){
        abort(signal);const i=next++;let r=rows[i];
        if(hasError(r)){r={...r,metadata:'failed'};}
        else {
          try{r=manifest(r,await json(r.manifestUrl,signal,fetcher));}
          catch(e){abort(signal);const unverified=e.unverified||e.limited||[401,403,429].includes(e.http);r={...r,metadata:unverified?'unchecked':'failed',findings:[...r.findings,finding('MANIFEST_READ',e.message,unverified?'unchecked':'error')]};}
          if(r.metadata==='passed')r=await head(r,signal,fetcher);
        }
        rows[i]=r;notify(++done,rows.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(4,rows.length)},worker));
    abort(signal);return rows;
  }
  function builderRows(rows) {
    const groups=new Map();
    for(const r of rows){const key=r.id.toLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
    return Array.from(groups.values(),g=>{
      const r=g.find(x=>x.architecture==='x64')||g.find(x=>x.architecture==='any');
      if(!r)return {id:g[0].id,name:g[0].name,aliases:g[0].aliases,architecture:'',version:'',type:'Package',status:'incompatible',error:'No x64 or any variant',blocked:true,verified:false};
      const ready=r.metadata==='passed'&&!hasError(r);
      return {id:r.id,name:r.name,aliases:r.aliases,architecture:r.architecture,version:r.version,type:r.type,status:ready?'ready':'error',error:r.findings.map(f=>f.message).join(' '),blocked:!ready,verified:ready};
    });
  }
  function inspectZip(data,type) {
    const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
    if(v.byteLength<22)throw Error('ZIP end record is missing.');
    let end=-1;
    for(let i=v.byteLength-22;i>=Math.max(0,v.byteLength-65557);i--)if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===v.byteLength){end=i;break;}
    if(end<0)throw Error('ZIP end record is missing.');
    const count=v.getUint16(end+10,true),size=v.getUint32(end+12,true),offset=v.getUint32(end+16,true);
    if(v.getUint16(end+4,true)||v.getUint16(end+6,true)||v.getUint16(end+8,true)!==count||count===65535||size===0xffffffff||offset===0xffffffff)throw Object.assign(Error('Multi-volume or ZIP64 directory requires native validation.'),{limited:true});
    if(offset+size>end||count===0)throw Error('Invalid or empty ZIP directory.');
    let pos=offset,total=0;const names=new Set(), files=[];
    for(let i=0;i<count;i++){
      if(pos+46>offset+size||v.getUint32(pos,true)!==0x02014b50)throw Error('Invalid ZIP central directory.');
      const flags=v.getUint16(pos+8,true),method=v.getUint16(pos+10,true),packed=v.getUint32(pos+20,true),unpacked=v.getUint32(pos+24,true);
      const n=v.getUint16(pos+28,true),extra=v.getUint16(pos+30,true),comment=v.getUint16(pos+32,true),local=v.getUint32(pos+42,true);
      const next=pos+46+n+extra+comment;
      if(!n||next>offset+size||local+30>offset||v.getUint32(local,true)!==0x04034b50)throw Error('Invalid ZIP entry offsets.');
      if(flags&1)throw Error('Encrypted ZIP entries cannot be validated.');
      if(![0,8].includes(method))throw Object.assign(Error('ZIP compression method requires native validation.'),{limited:true});
      if(packed===0xffffffff||unpacked===0xffffffff)throw Object.assign(Error('ZIP64 entries require native validation.'),{limited:true});
      const raw=data.subarray(pos+46,pos+46+n);
      if(!(flags&2048)&&raw.some(b=>b>=128))throw Object.assign(Error('Legacy filename encoding requires native validation.'),{limited:true});
      const name=new TextDecoder('utf-8',{fatal:true}).decode(raw);
      const segments=name.replace(/\/$/,'').split('/');
      if(name.includes('\\')||name.startsWith('/')||segments.some(x=>!x||x==='.'||x==='..'||/[:\x00-\x1f]/.test(x)||/[. ]$/.test(x)))throw Error('Unsafe or ambiguous ZIP path.');
      const mode=v.getUint32(pos+38,true)>>>16;
      if((mode&0xf000)===0xa000)throw Error('Symbolic link in ZIP.');
      const key=segments.join('/').toLowerCase();if(names.has(key))throw Error('Duplicate ZIP path (case-insensitive).');names.add(key);
      const localName=v.getUint16(local+26,true),localExtra=v.getUint16(local+28,true),localStart=local+30+localName+localExtra;
      if(localName!==n||localStart+packed>offset||v.getUint16(local+8,true)!==method||data.subarray(local+30,local+30+n).some((b,j)=>b!==raw[j]))throw Error('ZIP local header disagrees with central directory.');
      total+=unpacked;if(total>2*1024*1024*1024)throw Object.assign(Error('Expanded ZIP size requires native validation.'),{limited:true});
      if(!name.endsWith('/'))files.push(key);
      pos=next;
    }
    if(pos!==offset+size)throw Object.assign(Error('Additional ZIP directory records require native validation.'),{limited:true});
    if(['App','Script'].includes(type)&&!files.includes('package/install.ps1'))throw Error('Package/Install.ps1 is missing.');
    if(type==='Font'&&!files.some(n=>n.startsWith('package/')&&/\.(ttf|otf)$/.test(n)))throw Error('No supported font files under Package/.');
    if(type==='Driver'&&!files.some(n=>n.startsWith('package/')&&n.endsWith('.inf')))throw Error('No INF files under Package/.');
    if(type==='Certificate'&&!files.some(n=>n.startsWith('package/')&&/\.(cer|crt|der)$/.test(n)))throw Error('No public certificate files under Package/.');
    return {entries:count,uncompressedBytes:total,nativeRequired:['Driver','Certificate'].includes(type)};
  }
  async function full(row,signal,onProgress,fetcher=fetch) {
    if(row.metadata!=='passed'||hasError(row))return {...row,payload:'unchecked'};
    const scope=bounded(signal,180000);
    const clean=row.findings.filter(f=>!f.code.startsWith('FULL_'));
    let hashPassed=false;
    try{
      const response=await fetcher(row.packageUrl,{signal:scope.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
      if(!response.ok)throw Object.assign(Error('Package.zip HTTP '+response.status+'.'),{http:response.status});
      const data=await bytes(response,LIMIT,scope.signal,onProgress);
      abort(signal);
      if(!globalThis.crypto?.subtle)throw Object.assign(Error('Web Crypto unavailable. Use HTTPS or native validation.'),{limited:true});
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
      abort(signal);
      if(hash!==row.sha256)return {...row,reachability:'passed',payload:'failed',findings:[...clean,finding('FULL_HASH','SHA-256 does not match the manifest.')]};
      hashPassed=true;
      const zip=inspectZip(data,row.type);
      return {...row,reachability:'passed',payload:'passed',hash:'passed',size:data.length,entries:zip.entries,findings:[...clean.filter(f=>!['ZIP_HEAD','ZIP_ACCESS'].includes(f.code)),...(zip.nativeRequired?[finding('FULL_NATIVE','Windows-specific certificate or driver validation not checked.','unchecked')]:[])]};
    }catch(e){
      abort(signal);const unverified=e.limited||(!hashPassed&&!e.http)||[401,403,429].includes(e.http);
      return {...row,hash:hashPassed?'passed':undefined,payload:unverified?'unchecked':'failed',findings:[...clean,finding('FULL_READ',e.limited||hashPassed||e.http?e.message:'Download could not be verified (network, CORS or timeout).',unverified?'unchecked':'error')]};
    }finally{scope.close();}
  }
  function exportRows(rows){return rows.map(({id,name,architecture,version,type,metadata,reachability,payload,hash,entries,findings})=>({id,name,architecture,version,type,metadata,reachability,payload,hash,entries,findings}));}
  return {url,index,manifest,scan,builderRows,full,inspectZip,exportRows,hasError,limit:LIMIT};
})();
if(typeof module!=='undefined')module.exports=WorkspaceRepository;
