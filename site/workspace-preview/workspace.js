/* Unified, in-memory website preview. No project uploads or persistent credentials. */
const Workspace = (() => {
  'use strict';
  const R=WorkspaceRepository, $=id=>document.getElementById(id);
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const reserved=['Microsoft365Apps','MicrosoftTeams','Teams','AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','VisualCRedist','DotNetRuntime','VisualStudioCode','7Zip','ZoomWorkplace','WindowsInboxCleanup'];
  const docFiles={Microsoft365Apps:'microsoft-365-apps.md',MicrosoftTeams:'microsoft-teams.md',AdobeAcrobatUnified:'adobe-acrobat.md',GoogleChromeEnterprise:'google-chrome.md',MozillaFirefoxEnterprise:'mozilla-firefox.md',CiscoWebex:'cisco-webex.md',ZoomWorkplace:'zoom-workplace.md','7Zip':'7zip.md',VisualStudioCode:'visual-studio-code.md',VisualCRedist:'runtime-prerequisites.md',DotNetRuntime:'runtime-prerequisites.md',MicrosoftCompanyPortal:'microsoft-company-portal.md',CMTraceOpen:'cmtrace-open.md',WindowsInboxCleanup:'windows-inbox-cleanup.md',WindowsFeatures:'windows-features.md',WindowsCapabilities:'windows-capabilities.md',WiFiProfiles:'wifi-staging.md',Certificates:'certificate-staging.md',EnvironmentVariables:'environment-variables.md',FileSystem:'file-system.md',Services:'services.md',DesktopSettings:'desktop-settings.md',DefaultAssociations:'default-associations.md',RegistrySettings:'registry-staging.md',WindowsUpdate:'windows-update.md'};
  const docRoot='https://github.com/roryvossepoel/OSDStage/blob/main/docs/';
  const repoTypes={Script:'scripts',Font:'fonts',Certificate:'certificates',Driver:'drivers'};
  let source='', rows=[], metadata=[], candidate=null, controller=null, busy=false, trigger=null;
  let catalogCategory='all', limit=30, displayed=[];
  let scanState={catalog:'pending',manifests:'pending',connection:'pending'};
  const descriptions={Microsoft365Apps:'Office applications',MicrosoftTeams:'Work and school collaboration',AdobeAcrobatUnified:'PDF reader and Acrobat',GoogleChromeEnterprise:'Enterprise browser',MozillaFirefoxEnterprise:'Enterprise browser',CiscoWebex:'Meetings and collaboration',ZoomWorkplace:'Meetings and collaboration',MicrosoftCompanyPortal:'Intune Company Portal',VisualStudioCode:'Code editor',CMTraceOpen:'Deployment log viewer','7Zip':'File compression',VisualCRedist:'Visual C++ runtime',DotNetRuntime:'.NET runtimes'};
  function host(value){try{return new URL(value).host;}catch{return '';}}
  function status(text){$('workspace-status').textContent=text;}
  function summary(data){
    const count=new Set(data.map(r=>r.owner)).size;
    return {count,variants:data.length,valid:data.filter(r=>r.metadata==='passed'&&!R.hasError(r)).length,errors:data.filter(R.hasError).length,unverified:data.filter(r=>r.metadata!=='passed'&&!R.hasError(r)).length};
  }
  function setSource(value){
    const next=value?R.url(value):'';
    if(next===source)return;
    source=next;
    rows=candidate?.url===next&&candidate.ready?candidate.rows:[];
    render();
  }
  async function builderLoad(catalog,signal,_read,index,_force){
    if(signal?.aborted)throw new DOMException('Scan cancelled','AbortError');
    if(index)throw Error('Use the repository connection dialog.');
    if(R.url(catalog)!==source)throw Error('Connect and validate the repository first.');
    return R.builderRows(rows);
  }
  function configured(value){
    const base=BuilderScopes.baseState(project.base||{});
    return {...base,enableBuiltIns:true,source:value?'both':'builtin',catalog:value};
  }
  function removals(value){return sourceRemovals(configured(value));}
  function showRemovalNotice(value){
    const count=removals(value).length, el=$('workspace-removals');
    el.hidden=!count;
    el.textContent=count?'Changing the repository will remove '+count+' selected item(s) from your deployment.':'';
    return count;
  }
  function stateFor(data){
    const pass=data.filter(r=>r.metadata==='passed'&&!R.hasError(r)).length;
    const fail=data.filter(R.hasError).length;
    return {state:fail?'error':pass===data.length?'ok':'unknown',detail:pass+' / '+data.length+' variants have valid metadata'+(fail?' · '+fail+' failed':'')+(data.length>pass+fail?' · '+(data.length-pass-fail)+' not verified':'')};
  }
  function drawChecks(){
    const items=[['catalog','Catalog structure'],['manifests','Package manifests'],['connection','Repository connection']];
    $('workspace-checks').innerHTML=items.map(([key,label])=>{
      const v=scanState[key], state=typeof v==='string'?v:v.state,detail=typeof v==='string'?'':v.detail;
      const icon={ok:'✓',error:'×',unknown:'!',pending:'·',running:'…'}[state]||'·';
      const cls={ok:'workspace-ok',error:'workspace-error',unknown:'workspace-unknown',running:'workspace-muted',pending:'workspace-muted'}[state]||'';
      return '<li><span class="workspace-check-icon '+cls+'" aria-hidden="true">'+icon+'</span><div><strong>'+esc(label)+'</strong>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div></li>';
    }).join('');
  }
  function showFindings(data){
    const findings=data.filter(r=>r.findings.length);
    $('workspace-findings').hidden=!findings.length;
    $('workspace-findings-title').textContent='Validation details ('+findings.length+' variant'+(findings.length===1?'':'s')+')';
    $('workspace-findings-list').innerHTML=findings.map(r=>'<p><strong>'+esc(r.id)+' · '+esc(r.architecture)+'</strong><br>'+r.findings.map(f=>esc(f.severity==='error'?'Error: ':'Not verified: ')+esc(f.message)).join('<br>')+'</p>').join('');
  }
  function resetCandidate(){
    candidate=null;
    scanState={catalog:'pending',manifests:'pending',connection:'pending'};
    $('workspace-use').disabled=true;
    $('workspace-use').textContent='Done';
    $('workspace-cancel').hidden=false;
    $('workspace-cancel').textContent='Cancel';
    $('workspace-removals').hidden=true;
    $('workspace-findings').hidden=true;
    drawChecks();
  }
  function applyCandidate(){
    if(!candidate?.ready)return;
    const snapshot=candidate;
    if(source===snapshot.url){
      rows=snapshot.rows;
      appPicker?.replaceRows(R.builderRows(rows));
    }else{
      // Install the validated snapshot before the app picker is remounted.
      commit('base',configured(snapshot.url));
    }
    candidate.applied=true;
    scanState.connection={state:'ok',detail:'Connected · '+host(source)};
    drawChecks();
    const stats=summary(rows);
    status('Repository connected · '+stats.count+' packages · '+stats.valid+' / '+stats.variants+' variants validated'+(stats.errors||stats.unverified?' · Some variants are unavailable':'')+'.');
    $('workspace-use').textContent='Done';
    $('workspace-use').disabled=false;
    $('workspace-cancel').hidden=true;
    $('workspace-disconnect').hidden=false;
    $('workspace-removals').hidden=true;
    $('workspace-load').textContent='Reload & validate';
    $('workspace-repo-title').textContent='Manage your repository';
    render();sidebar();if(page==='review')renderReview();
  }
  function showCandidate(value,data,alreadyConnected=false){
    const stats=summary(data);
    candidate={url:value,rows:data,ready:data.length===0||stats.valid>0,applied:alreadyConnected};
    scanState={catalog:{state:'ok',detail:'Schema 2 catalog loaded · '+stats.count+' package IDs'},manifests:stateFor(data),connection:alreadyConnected?{state:'ok',detail:'Connected · '+host(value)}:'pending'};
    drawChecks();showFindings(data);
    if(alreadyConnected){
      status('Repository connected · '+stats.count+' packages · '+stats.valid+' / '+stats.variants+' variants validated.');
      $('workspace-use').textContent='Done';$('workspace-use').disabled=false;$('workspace-cancel').hidden=true;
      return;
    }
    if(!candidate.ready){status('No valid package metadata was found. The current repository is unchanged.');return;}
    const n=showRemovalNotice(value);
    if(!n&&stats.valid===stats.variants){applyCandidate();return;}
    status(stats.valid+' / '+stats.variants+' variants have valid metadata. Review the findings before connecting.');
    $('workspace-use').textContent=n?'Connect and remove '+n+' selection(s)':'Connect valid packages';
    $('workspace-use').disabled=false;
  }
  function openRepo(button){
    trigger=button;
    const dialog=$('workspace-repo-dialog');
    resetCandidate();
    $('workspace-url').value=source;
    $('workspace-repo-title').textContent=source?'Manage your repository':'Connect your repository';
    $('workspace-disconnect').hidden=!source;
    $('workspace-load').textContent=source?'Reload & validate':'Connect & validate';
    if(source)showCandidate(source,rows,true);
    else status('Enter a catalog URL to begin.');
    dialog.showModal();
    $('workspace-url').focus();
  }
  function setBusy(value){
    busy=value;
    $('workspace-url').disabled=value;
    $('workspace-load').disabled=value;
    $('workspace-disconnect').disabled=value;
    if(value)$('workspace-use').disabled=true;
  }
  async function loadRepo(){
    if(busy)return;
    let value;
    try{value=R.url($('workspace-url').value.trim());}catch(e){resetCandidate();status(e.message);return;}
    resetCandidate();setBusy(true);
    scanState.catalog='running';drawChecks();status('Loading catalog…');
    const request=new AbortController();controller=request;
    try{
      const data=await R.scan(value,request.signal,(done,total,p)=>{
        if(controller!==request)return;
        if(p.phase==='catalog'){scanState.catalog={state:'ok',detail:'Schema 2 catalog loaded'};scanState.manifests={state:'running',detail:'0 / '+total+' checked'};}
        else if(p.phase==='manifests')scanState.manifests=done===total?stateFor(p.rows):{state:'running',detail:done+' / '+total+' checked'};
        drawChecks();
      },reserved);
      if(controller===request&&!request.signal.aborted)showCandidate(value,data);
    }catch(e){
      if(controller===request&&!request.signal.aborted){scanState.catalog={state:'error',detail:e.message};drawChecks();status('Repository not loaded. '+e.message+' The current selection is unchanged.');}
    }finally{
      if(controller===request){controller=null;setBusy(false);if(candidate)$('workspace-use').disabled=!candidate.ready;}
    }
  }
  function closeRepo(){
    if(controller){const request=controller;controller=null;request.abort();setBusy(false);}
    $('workspace-repo-dialog').close();
  }
  function useRepo(){
    if(busy||!candidate?.ready)return;
    if(candidate.applied){closeRepo();return;}
    let value;
    try{value=R.url($('workspace-url').value.trim());}catch{return;}
    if(value!==candidate.url)return;
    applyCandidate();
  }
  function disconnect(){
    if(busy||!source)return;
    const count=removals('').length;
    if(count&&$('workspace-disconnect').dataset.confirm!=='yes'){
      showRemovalNotice('');$('workspace-disconnect').dataset.confirm='yes';
      $('workspace-disconnect').textContent='Disconnect and remove '+count+' selection(s)';return;
    }
    if(!configured('').enableBuiltIns){status('Enable built-in components in deployment settings before disconnecting.');return;}
    commit('base',configured(''));closeRepo();
  }
  function builtInItems(){
    const definitions=Object.entries(BuilderComponents.definitions);
    const fromMetadata=metadata.length?metadata:[...APPS,...definitions.filter(([,d])=>d.catalogId).map(([,d])=>({Id:d.catalogId,DisplayName:d.title,Architectures:['any'],PackageType:'Script'}))];
    return fromMetadata.map(m=>{
      const app=APPS.find(a=>a.Id===m.Id),route=definitions.find(([,d])=>d.catalogId===m.Id);
      const icon=m.IconUrl?('../metadata/icons/'+m.IconUrl.split('/').pop()):app?.IconData||'';
      return {id:m.Id,name:m.DisplayName||m.Id,source:'Built-in',type:app?'App':'Configuration',arch:m.Architectures||[],vendor:m.Vendor||'OSDStage',icon,command:m.AddCommand||'',docs:docRoot+(docFiles[m.Id]||'built-in-apps.md'),description:descriptions[m.Id]||route?.[1].description||'Windows configuration',route:route?.[0],app:!!app};
    });
  }
  function repositoryItems(){
    const group=new Map(), resolved=new Map(R.builderRows(rows).map(r=>[r.id.toLowerCase(),r]));
    for(const r of rows){const key=r.id.toLowerCase();if(!group.has(key))group.set(key,[]);group.get(key).push(r);}
    return Array.from(group.values(),g=>{
      const pick=resolved.get(g[0].id.toLowerCase()), variant=g.find(x=>x.architecture===pick.architecture)||g.find(x=>x.metadata==='passed')||g[0],type=variant.type;
      const ready=pick.status==='ready'&&!pick.blocked;
      const cmd={Certificate:'Add-OSDStageCertificate -Id',Font:'Add-OSDStageFont -Id',Driver:'Add-OSDStageDriver -Id'}[type]||'Add-OSDStage -Name';
      return {id:variant.id,name:variant.name,source:'Repository',type,arch:[...new Set(g.map(r=>r.architecture))],vendor:variant.vendor||'Your repository',icon:'',version:variant.version,description:[type,variant.version].filter(Boolean).join(' · '),command:ready?cmd+" '"+variant.id+"'":'',docs:docRoot+'repository.md',app:type==='App',route:repoTypes[type],ready,variant,variants:g};
    });
  }
  function selected(item,selection){
    if(item.source==='Built-in')return selection.some(s=>item.app?s.type==='builtin'&&s.id===item.id:s.type===item.route);
    return selection.some(s=>s.id?.toLowerCase()===item.id.toLowerCase()&&(s.type==='repo'||s.type===item.route));
  }
  function card(item,i,selection,base,browsing){
    const chosen=selected(item,selection);
    const available=item.source==='Built-in'?base.enableBuiltIns&&(item.app||item.route)&&(!BuilderComponents.isRepository(item.route)||!!source):item.ready&&(item.app||item.route);
    const label=chosen?'Edit':item.app||item.source==='Repository'?'Add':'Configure';
    const icon=item.icon?'<img src="'+esc(item.icon)+'" alt="">':'▦';
    const summary=item.source==='Repository'?item.description:item.description;
    const detail='<details><summary>Details &amp; command</summary><p>'+esc(item.id)+' · '+esc(item.vendor)+' · '+esc(item.arch.map(a=>a==='any'?'Any architecture':a).join(', '))+'</p>'+(item.command?'<code>'+esc(item.command)+'</code>':'')+'<a href="'+esc(item.docs)+'" target="_blank" rel="noopener noreferrer">Documentation</a>'+(item.variants?'<p>'+item.variants.map(r=>esc(r.architecture)+': '+esc(r.metadata)+(R.hasError(r)?' · '+esc(r.findings.filter(f=>f.severity==='error').map(f=>f.message).join(' ')):'')).join('<br>')+'</p>':'')+'</details>';
    const action=browsing?'':(chosen?'<span class="workspace-ok workspace-muted">✓ Selected</span>':'')+'<button type="button" class="project-action '+(available?'primary':'')+'" data-component="'+i+'"'+(available?'':' disabled')+'>'+esc(available?label:'Unavailable')+'</button>';
    return '<article class="workspace-card'+(chosen&&!browsing?' selected':'')+'"><div class="workspace-card-head"><span class="workspace-card-icon" aria-hidden="true">'+icon+'</span><div class="workspace-card-name"><h3>'+esc(item.name)+'</h3><p>'+esc(summary)+'</p></div></div><div class="workspace-card-actions">'+action+'</div>'+detail+'</article>';
  }
  function drawCatalog(){
    const browsing=page==='browse', q=$('workspace-search').value.toLowerCase().trim(),selection=D.selections(project),base=BuilderScopes.baseState(project.base||{});
    $('workspace-catalog-title').textContent=browsing?'Explore the catalog':'Choose components';
    $('workspace-catalog-description').textContent=browsing?'Find components and their PowerShell commands.':'Add the apps and settings for your deployment.';
    $('browse-create').hidden=!browsing;
    $('catalog-repo-line').hidden=!browsing;
    const repoTab=document.querySelector('[data-workspace-category="repository"]');
    repoTab.hidden=!source&&!browsing;
    if(repoTab.hidden&&catalogCategory==='repository'){catalogCategory='all';document.querySelectorAll('[data-workspace-category]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.workspaceCategory==='all')));}
    $('workspace-arch-note').hidden=browsing;
    $('browse-repo-guide').hidden=!!source||!browsing;
    const matches=[...builtInItems(),...repositoryItems()].filter(item=>{
      const inCategory=catalogCategory==='all'||catalogCategory==='apps'&&item.source==='Built-in'&&item.type==='App'||catalogCategory==='settings'&&item.source==='Built-in'&&item.type==='Configuration'||catalogCategory==='repository'&&item.source==='Repository';
      return inCategory&&(!q||[item.id,item.name,item.vendor,item.type,item.command,item.description,...item.arch].join(' ').toLowerCase().includes(q));
    });
    displayed=matches.slice(0,limit);
    $('workspace-catalog-count').textContent=matches.length+' components';
    $('workspace-items').innerHTML=displayed.map((item,i)=>card(item,i,selection,base,browsing)).join('')||'<p class="workspace-empty">'+(!source&&catalogCategory==='repository'?'Connect your repository to browse your own packages.':'No components match your search.')+'</p>';
    $('workspace-more').hidden=matches.length<=limit;
    $('workspace-more').textContent='Show '+Math.min(30,Math.max(0,matches.length-limit))+' more';
  }
  function connectionLabel(){return source?'Connected · '+summary(rows).count+' packages':'Built-in only';}
  function render(){
    const stats=summary(rows), connected=!!source, problems=stats.errors+stats.unverified;
    $('workspace-connection').textContent=connected?'Repository connected · '+stats.count+' packages'+(problems?' · '+problems+' issues':''):'Built-in components';
    $('catalog-connect').textContent=connected?'Manage repository':'Connect repository';
    $('foundation-catalog').textContent=connected?'✓ Repository connected':'No repository connected';
    $('foundation-catalog').classList.toggle('workspace-ok',connected);
    $('foundation-repository-detail').textContent=connected?host(source)+' · '+stats.count+' packages · '+stats.valid+' / '+stats.variants+' variants validated'+(problems?' · '+problems+' unavailable':''):'You can continue with the built-in catalog.';
    $('foundation-connect').textContent=connected?'Manage repository':'Connect repository';
    $('repository-continue').textContent=connected?'Choose components →':'Continue without a repository →';
    document.querySelectorAll('[data-repo-guide]').forEach(el=>{el.hidden=connected;});
    drawCatalog();
  }
  function reviewIssues(p){
    const issues=[];
    if(!foundationConfirmed)issues.push('Confirm deployment settings before exporting.');
    const chosen=D.selections(p).filter(s=>s.type==='repo'||BuilderComponents.isRepository(s.type));
    if(!chosen.length)return issues;
    if(!source){issues.push('Connect a validated repository before exporting repository packages.');return issues;}
    const available=R.builderRows(rows);
    for(const item of chosen){
      const r=available.find(v=>[v.id,...v.aliases].some(id=>id.toLowerCase()===item.id.toLowerCase()));
      const expected=item.type==='repo'?'App':BuilderComponents.definitions[item.type].repositoryType;
      if(!r||r.status!=='ready'||r.blocked||r.type!==expected)issues.push('Repository package unavailable or invalid for the x64 deployment: '+item.id);
    }
    return issues;
  }
  function init(){
    document.querySelectorAll('[data-repo-open]').forEach(b=>b.onclick=()=>openRepo(b));
    $('workspace-connect-form').onsubmit=e=>{e.preventDefault();loadRepo();};
    $('workspace-url').oninput=()=>{resetCandidate();status('Load and validate this catalog before connecting.');};
    $('workspace-repo-close').onclick=closeRepo;
    $('workspace-cancel').onclick=closeRepo;
    $('workspace-repo-dialog').oncancel=e=>{e.preventDefault();closeRepo();};
    $('workspace-repo-dialog').onclose=()=>{const b=$('workspace-disconnect');delete b.dataset.confirm;b.textContent='Disconnect';trigger?.focus();trigger=null;};
    $('workspace-use').onclick=useRepo;
    $('workspace-disconnect').onclick=disconnect;
    $('repository-continue').onclick=()=>{
      repositoryConfirmed=true;
      location.hash=link('home');
    };
    $('workspace-search').oninput=()=>{limit=30;drawCatalog();};
    document.querySelectorAll('[data-workspace-category]').forEach(b=>b.onclick=()=>{
      catalogCategory=b.dataset.workspaceCategory;limit=30;
      document.querySelectorAll('[data-workspace-category]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
      drawCatalog();
    });
    $('workspace-more').onclick=()=>{limit+=30;drawCatalog();};
    $('workspace-items').onclick=e=>{
      const b=e.target.closest('[data-component]');if(!b||b.disabled||page!=='home')return;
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
  return {init,render,setSource,builderLoad,reviewIssues,connectionLabel};
})();
const AppCatalog={
  load:(...args)=>Workspace.builderLoad(...args),
  selectable:item=>!item.blocked&&item.status==='ready'&&item.type==='App'
};
