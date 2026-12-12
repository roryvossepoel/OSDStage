/* Unified, in-memory website preview. No project uploads or persistent credentials. */
const Workspace = (() => {
  'use strict';
  const R=WorkspaceRepository, $=id=>document.getElementById(id);
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const reserved=['Microsoft365Apps','MicrosoftTeams','Teams','AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','VisualCRedist','DotNetRuntime','VisualStudioCode','7Zip','ZoomWorkplace','WindowsInboxCleanup'];
  const docFiles={Microsoft365Apps:'microsoft-365-apps.md',MicrosoftTeams:'microsoft-teams.md',AdobeAcrobatUnified:'adobe-acrobat.md',GoogleChromeEnterprise:'google-chrome.md',MozillaFirefoxEnterprise:'mozilla-firefox.md',CiscoWebex:'cisco-webex.md',ZoomWorkplace:'zoom-workplace.md','7Zip':'7zip.md',VisualStudioCode:'visual-studio-code.md',VisualCRedist:'runtime-prerequisites.md',DotNetRuntime:'runtime-prerequisites.md',MicrosoftCompanyPortal:'microsoft-company-portal.md',CMTraceOpen:'cmtrace-open.md',WindowsInboxCleanup:'windows-inbox-cleanup.md',WindowsFeatures:'windows-features.md',WindowsCapabilities:'windows-capabilities.md',WiFiProfiles:'wifi-staging.md',Certificates:'certificate-staging.md',EnvironmentVariables:'environment-variables.md',FileSystem:'file-system.md',Services:'services.md',DesktopSettings:'desktop-settings.md',DefaultAssociations:'default-associations.md',RegistrySettings:'registry-staging.md',WindowsUpdate:'windows-update.md'};
  const docRoot='https://github.com/roryvossepoel/OSDStage/blob/main/docs/';
  const repoTypes={Script:'scripts',Font:'fonts',Certificate:'certificates',Driver:'drivers'};
  let source='', rows=[], metadata=[], controller=null, active=null, busy='', completed=false, scannedAt=null, epoch=0, limit=24;
  let message='Ready to browse the built-in catalog.';
  let displayed=[], resultRows=[];
  function status(text){message=text;$('workspace-status').textContent=text;}
  function sourceHost(){try{return new URL(source).host;}catch{return '';}}
  function setSource(value){
    const next=value?R.url(value):'';
    if(next===source)return;
    ++epoch;controller?.abort();controller=null;active=null;busy='';source=next;rows=[];completed=false;scannedAt=null;
    $('workspace-url').value=source;
    status(source?'Repository connected. Loading metadata…':'Ready to browse the built-in catalog.');
    render();
  }
  function controls(){
    $('workspace-connection').textContent=source?(completed?'Connected · ':'Repository · ')+sourceHost():'No repository connected';
    $('workspace-refresh').disabled=!source||!!busy;
    $('workspace-disconnect').disabled=!source;
    $('workspace-cancel').hidden=!busy;
    $('workspace-quick').disabled=!source||!!busy;
    $('workspace-full').disabled=!completed||!!busy||!rows.some(r=>r.metadata==='passed'&&!R.hasError(r)&&r.payload!=='passed');
    $('workspace-export').disabled=!completed||!!busy;
    $('workspace-status').textContent=message;
  }
  async function ensureQuick(force=false){
    if(!source)return [];
    if(busy==='quick'&&active)return active;
    if(busy)throw Error('Finish or cancel the current scan first.');
    if(completed&&!force)return rows;
    const generation=++epoch, request=new AbortController(), url=source;
    controller=request;busy='quick';rows=[];completed=false;scannedAt=null;
    status('Loading catalog and manifests…');render();
    const promise=(async()=>{
      try{
        const data=await R.scan(url,request.signal,(done,total)=>{
          if(generation===epoch)status('Quick scan · '+done+' / '+total+' variants checked');
        },reserved);
        if(generation!==epoch||request.signal.aborted)throw new DOMException('Scan cancelled','AbortError');
        rows=data;completed=true;scannedAt=new Date().toISOString();
        status('Quick scan finished · '+new Set(rows.map(r=>r.owner)).size+' catalog entries, '+rows.length+' variants. Payload integrity has not been checked.');
        return rows;
      }catch(e){
        if(generation===epoch){rows=[];completed=false;status(request.signal.aborted?'Scan cancelled. Refresh to retry.':'Repository could not be verified: '+e.message);}
        throw e;
      }finally{
        if(generation===epoch){busy='';controller=null;active=null;render();}
      }
    })();
    active=promise;return promise;
  }
  async function builderLoad(catalog,signal,_read,index,force){
    if(index)throw Error('Local catalog import is not enabled in this preview.');
    setSource(catalog);
    const data=await ensureQuick(force);
    if(signal?.aborted)throw new DOMException('Scan cancelled','AbortError');
    return R.builderRows(data);
  }
  function changeSource(value){
    let next;
    try{next=value.trim()?R.url(value.trim()):'';}
    catch(e){status(e.message);return;}
    if(next===source){if(next)refresh();return;}
    const base=BuilderScopes.baseState(project.base||{});
    const config={...base,source:next?'both':'builtin',catalog:next};
    const removals=sourceRemovals(config);
    if(removals.length&&!window.confirm('Changing the repository will remove '+removals.length+' selected repository or app item(s). Continue?')){$('workspace-url').value=source;return;}
    commit('base',config);
  }
  function refresh(){if(source&&!busy){appPicker?.refresh();}}
  function builtInItems(){
    const definitions=Object.entries(BuilderComponents.definitions);
    const fromMetadata=metadata.length?metadata:[...APPS,...definitions.filter(([,d])=>d.catalogId).map(([,d])=>({Id:d.catalogId,DisplayName:d.title,Architectures:['any'],PackageType:'Script'}))];
    return fromMetadata.map(m=>{
      const app=APPS.find(a=>a.Id===m.Id), route=definitions.find(([,d])=>d.catalogId===m.Id);
      const icon=m.IconUrl?('../metadata/icons/'+m.IconUrl.split('/').pop()):app?.IconData||'';
      const name=m.DisplayName||m.Id;
      return {id:m.Id,name,source:'Built-in',type:app?'App':'Configuration',arch:m.Architectures||[],vendor:m.Vendor||'OSDStage',icon,command:m.AddCommand||'',docs:docRoot+(docFiles[m.Id]||'built-in-apps.md'),description:route?.[1].description||'Configure and stage this component for SetupComplete.',route:route?.[0],app:!!app};
    });
  }
  function repositoryItems(){
    const group=new Map(), resolved=new Map(R.builderRows(rows).map(r=>[r.id.toLowerCase(),r]));
    for(const r of rows){const key=r.id.toLowerCase();if(!group.has(key))group.set(key,[]);group.get(key).push(r);}
    return Array.from(group.values(),g=>{
      const pick=resolved.get(g[0].id.toLowerCase()), variant=g.find(x=>x.architecture===pick.architecture)||g[0], type=variant.type;
      const ready=pick.status==='ready'&&!pick.blocked;
      const cmd={Certificate:'Add-OSDStageCertificate -Id',Font:'Add-OSDStageFont -Id',Driver:'Add-OSDStageDriver -Id'}[type]||'Add-OSDStage -Name';
      return {id:variant.id,name:variant.name,source:'Repository',type,arch:[...new Set(g.map(r=>r.architecture))],vendor:variant.vendor||'Your repository',icon:'',version:variant.version,description:g.length+' architecture variant(s). '+(ready?'Compatible metadata loaded.':'Inspect validation findings before deployment.'),command:ready?cmd+" '"+variant.id+"'":'',docs:docRoot+'repository.md',app:type==='App',route:repoTypes[type],ready,variant,variants:g};
    });
  }
  function selected(item,selection){
    if(item.source==='Built-in')return selection.some(s=>item.app?s.type==='builtin'&&s.id===item.id:s.type===item.route);
    return selection.some(s=>s.id?.toLowerCase()===item.id.toLowerCase()&&(s.type==='repo'||s.type===item.route));
  }
  function card(item,i,selection,base){
    const chosen=selected(item,selection);
    const available=item.source==='Built-in'?base.enableBuiltIns&&(item.app||item.route)&&(!BuilderComponents.isRepository(item.route)||!!source):item.ready&&(item.app||item.route);
    const label=chosen?'Edit selection':item.app||item.source==='Repository'?'Add to deployment':'Configure';
    const icon=item.icon?'<img src="'+esc(item.icon)+'" alt="">':'▦';
    const arches=item.arch.map(a=>'<span class="workspace-chip">'+esc(a==='any'?'Any architecture':a)+'</span>').join('');
    const health=item.source==='Repository'?(item.ready?'<span class="workspace-chip">Metadata checked</span>':'<span class="workspace-chip workspace-unknown">Review validation</span>'):'';
    return '<article class="workspace-card'+(chosen?' selected':'')+'"><div class="workspace-card-head"><span class="workspace-card-icon" aria-hidden="true">'+icon+'</span><div class="workspace-card-name"><h3>'+esc(item.name)+'</h3><p>'+esc(item.source)+' · '+esc(item.type)+' · '+esc(item.vendor)+'</p></div></div><div class="workspace-card-meta">'+arches+health+(chosen?'<span class="workspace-chip workspace-ok">Selected</span>':'')+'</div><p class="workspace-description">'+esc(item.description)+'</p><div class="workspace-card-actions"><details><summary>Details &amp; command</summary><p>'+esc(item.id)+(item.version?' · '+esc(item.version):'')+'</p>'+(item.command?'<code>'+esc(item.command)+'</code>':'')+'<a href="'+esc(item.docs)+'" target="_blank" rel="noopener noreferrer">Documentation</a>'+(item.variants?'<p>'+item.variants.map(r=>esc(r.architecture)+': '+esc(r.metadata)).join(' · ')+'</p>':'')+'</details><button type="button" class="project-action '+(available?'primary':'')+'" data-component="'+i+'"'+(available?'':' disabled')+'>'+esc(available?label:'Not available for selection')+'</button></div></article>';
  }
  function drawCatalog(){
    const q=$('workspace-search').value.toLowerCase().trim(), src=$('workspace-source-filter').value,type=$('workspace-type-filter').value,arch=$('workspace-arch-filter').value;
    const selection=D.selections(project),base=BuilderScopes.baseState(project.base||{});
    const matches=[...builtInItems(),...repositoryItems()].filter(item=>(!src||item.source===src)&&(!type||item.type===type)&&(!arch||item.arch.includes(arch)||(arch!=='any'&&item.arch.includes('any')))&&(!q||[item.id,item.name,item.vendor,item.type,item.command,...item.arch].join(' ').toLowerCase().includes(q)));
    displayed=matches.slice(0,limit);
    $('workspace-catalog-count').textContent=matches.length+' components';
    $('workspace-items').classList.toggle('list',$('workspace-view').value==='list');
    $('workspace-items').innerHTML=displayed.map((item,i)=>card(item,i,selection,base)).join('')||'<p class="workspace-empty">No components match your filters.</p>';
    $('workspace-more').hidden=matches.length<=limit;
    $('workspace-more').textContent='Show '+Math.min(24,Math.max(0,matches.length-limit))+' more';
  }
  function resultState(r){
    if(R.hasError(r)||r.payload==='failed')return ['error','Failed'];
    if(r.payload==='passed'&&!r.findings.some(f=>f.severity==='unchecked'))return ['passed','Payload checked'];
    if(r.metadata==='passed'&&r.payload==='passed')return ['unchecked','Payload checked · native checks pending'];
    if(r.metadata==='passed'&&r.reachability==='passed')return ['unchecked','Metadata & accessibility passed'];
    if(r.metadata==='passed')return ['unchecked','Metadata passed · payload not verified'];
    return ['unchecked','Not verified'];
  }
  function drawValidation(){
    const variants=rows.length, errors=rows.filter(r=>resultState(r)[0]==='error').length, payloads=rows.filter(r=>r.payload==='passed').length;
    const stats=[['Catalog entries',new Set(rows.map(r=>r.owner)).size,''],['Variants',variants,''],['Payload checked',payloads,'workspace-ok'],['Failed',errors,'workspace-error']];
    $('workspace-metrics').innerHTML=stats.map(([label,count,cls])=>'<div class="workspace-metric"><strong class="'+cls+'">'+(completed||rows.length?count:'—')+'</strong><small>'+label+'</small></div>').join('');
    const filter=$('workspace-result-filter').value;
    resultRows=rows.filter(r=>!filter||resultState(r)[0]===filter);
    $('workspace-validation-results').innerHTML=resultRows.map((r,i)=>{
      const [state,label]=resultState(r),canScan=completed&&!busy&&r.metadata==='passed'&&!R.hasError(r)&&r.payload!=='passed';
      const details=r.findings.length?r.findings.map(f=>'<li>'+esc(f.severity.toUpperCase())+' · '+esc(f.message)+'</li>').join(''):'<li>No issues in the checked scope.</li>';
      return '<article class="workspace-result"><div class="workspace-result-head"><div><h3>'+esc(r.name)+'</h3><p>'+esc(r.id)+' · '+esc(r.architecture)+' · '+esc(r.type)+(r.version?' · '+esc(r.version):'')+'</p></div><div><strong class="'+(state==='error'?'workspace-error':state==='passed'?'workspace-ok':'workspace-unknown')+'">'+esc(label)+'</strong></div></div><details><summary>Checks and findings</summary><p>Metadata: '+esc(r.metadata)+' · ZIP access: '+esc(r.reachability)+' · SHA-256 / directory: '+esc(r.payload)+'</p><ul>'+details+'</ul></details><button class="project-action" type="button" data-scan="'+i+'"'+(canScan?'':' disabled')+'>Scan this payload</button></article>';
    }).join('')||'<p class="workspace-empty">'+(source?(completed?'No matching variants.':'Load a repository to see validation results.'):'Connect your repository above to start validation.')+'</p>';
  }
  function render(){controls();drawCatalog();drawValidation();}
  async function scanPayload(keys){
    if(busy||!completed)return;
    const candidates=rows.filter(r=>keys.includes(r.key)&&r.metadata==='passed'&&!R.hasError(r)&&r.payload!=='passed');
    if(!candidates.length)return;
    if(candidates.length>1&&!window.confirm('Download and inspect '+candidates.length+' archives? The preview limit is 128 MiB per archive.'))return;
    const request=new AbortController(),generation=++epoch;controller=request;busy='full';render();
    let done=0;
    try{
      for(const row of candidates){
        if(request.signal.aborted||generation!==epoch)break;
        status('Payload scan '+(done+1)+' / '+candidates.length+' · '+row.id+' ('+row.architecture+')');
        const result=await R.full(row,request.signal,n=>{if(generation===epoch)status('Payload scan '+(done+1)+' / '+candidates.length+' · '+row.id+' · '+(n/1048576).toFixed(1)+' MiB');});
        if(generation!==epoch||request.signal.aborted)break;
        rows=rows.map(r=>r.key===row.key?result:r);done++;scannedAt=new Date().toISOString();
        appPicker?.replaceRows(R.builderRows(rows));render();
      }
      if(generation===epoch)status(request.signal.aborted?'Payload scan cancelled. Completed results retained.':'Payload scan finished · '+done+' variant(s) inspected.');
    }catch(e){if(generation===epoch)status(request.signal.aborted?'Payload scan cancelled. Completed results retained.':'Payload scan stopped: '+e.message);}
    finally{if(generation===epoch){controller=null;busy='';render();if(page==='review')renderReview();}}
  }
  function reviewIssues(p){
    const issues=[];
    if(!p.base)issues.push('Confirm deployment settings before exporting.');
    const chosen=D.selections(p).filter(s=>s.type==='repo'||BuilderComponents.isRepository(s.type));
    if(!chosen.length)return issues;
    if(busy||!completed||!source){issues.push('Complete a repository quick scan before exporting selected repository packages.');return issues;}
    const available=R.builderRows(rows);
    for(const item of chosen){
      const r=available.find(v=>[v.id,...v.aliases].some(id=>id.toLowerCase()===item.id.toLowerCase()));
      const expected=item.type==='repo'?'App':BuilderComponents.definitions[item.type].repositoryType;
      if(!r||r.status!=='ready'||r.blocked||r.type!==expected)issues.push('Repository package unavailable or invalid for the x64 deployment: '+item.id);
    }
    return issues;
  }
  function exportResults(){
    if(!completed||busy)return;
    const data={schemaVersion:1,scope:'Browser preview: metadata, accessibility and requested payload checks; not native validation',scannedAt,results:R.exportRows(rows)};
    const address=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=address;a.download='OSDStage-repository-validation.json';a.click();setTimeout(()=>URL.revokeObjectURL(address),1200);
  }
  function init(){
    $('workspace-connect-form').onsubmit=e=>{e.preventDefault();changeSource($('workspace-url').value);};
    $('workspace-refresh').onclick=refresh;
    $('workspace-disconnect').onclick=()=>changeSource('');
    $('workspace-cancel').onclick=()=>controller?.abort();
    $('workspace-quick').onclick=refresh;
    $('workspace-full').onclick=()=>scanPayload(rows.map(r=>r.key));
    $('workspace-export').onclick=exportResults;
    $('workspace-result-filter').onchange=drawValidation;
    for(const id of ['workspace-search','workspace-source-filter','workspace-type-filter','workspace-arch-filter','workspace-view'])$(id).addEventListener(id==='workspace-search'?'input':'change',()=>{limit=24;drawCatalog();});
    $('workspace-more').onclick=()=>{limit+=24;drawCatalog();};
    $('workspace-validation-results').onclick=e=>{const b=e.target.closest('[data-scan]');if(b&&!b.disabled){const r=resultRows[Number(b.dataset.scan)];if(r)scanPayload([r.key]);}};
    $('workspace-items').onclick=e=>{
      const b=e.target.closest('[data-component]');if(!b||b.disabled)return;
      const item=displayed[Number(b.dataset.component)];if(!item)return;
      if(item.app){appPicker?.open(item.source==='Built-in'?'builtin':'repo',item.id,b);return;}
      if(item.source==='Repository'&&item.route){
        const prev=project.parts[item.route]||{};
        const ids=BuilderCore.list(prev.repositoryIds||'');
        if(!ids.some(id=>id.toLowerCase()===item.id.toLowerCase()))commit(item.route,{...prev,repositoryIds:[...ids,item.id].join('\n'),repositorySkipRefresh:false});
        else location.hash=link(item.route);
      }else if(item.route)location.hash=link(item.route);
    };
    fetch('../metadata/builtins.json',{credentials:'omit',cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Metadata unavailable');return r.json();}).then(data=>{if(Array.isArray(data.Packages)){metadata=data.Packages;drawCatalog();}}).catch(()=>{});
    render();
  }
  return {init,render,setSource,builderLoad,reviewIssues};
})();
const AppCatalog={
  load:(...args)=>Workspace.builderLoad(...args),
  selectable:item=>!item.blocked&&item.status==='ready'&&item.type==='App'
};
