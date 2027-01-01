/* Unified, in-memory website preview. No project uploads or persistent credentials. */
const Workspace = (() => {
  'use strict';
  const R=WorkspaceRepository, $=id=>document.getElementById(id);
  const repositoryDetail=$('foundation-repository-detail');
  const repositoryInstructions=[...repositoryDetail.childNodes];
  const integrityCopy=$('workspace-integrity-copy');
  const integrityInstructions=integrityCopy.textContent;
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const reserved=['Microsoft365Apps','MicrosoftTeams','Teams','AdobeAcrobatUnified','GoogleChromeEnterprise','MozillaFirefoxEnterprise','CiscoWebex','VisualCRedist','DotNetRuntime','VisualStudioCode','7Zip','ZoomWorkplace','WindowsInboxCleanup'];
  const repoTypes={Script:'scripts',Font:'fonts',Certificate:'certificates',Driver:'drivers',Wallpaper:'wallpaper',LockScreen:'lockscreen'};
  const architectureLabels=new Map([...$('workspace-architecture-filter').options]
    .filter(option=>option.value).map(option=>[option.value,option.label]));
  const architectureLabel=value=>architectureLabels.get(value)??value;
  const syncPhaseLabels=new Map([
    ['FullWindowsPreInstall','PreInstall (SetupComplete)'],
    ['None','Not required']
  ]);
  const acquisitionLabels=new Map([
    ['OfficeDeploymentTool','Office Deployment Tool'],
    ['MicrosoftTeamsBootstrapper','Microsoft Teams Bootstrapper'],
    ['VendorZip','Vendor ZIP download'],
    ['VendorMsi','Vendor MSI installer'],
    ['7ZipExe','7-Zip EXE installer'],
    ['VisualStudioCodeExe','Visual Studio Code EXE installer'],
    ['PrerequisiteExe','Prerequisite installer (EXE)'],
    ['BundledScript','Built-in PowerShell script'],
    ['MicrosoftPreinstallKit','Microsoft Preinstall Kit'],
    ['GitHubReleaseMsi','GitHub release (MSI)']
  ]);
  let source='', rows=[], metadata=[], candidate=null, controller=null, busy=false, trigger=null, disconnectTrigger=null;
  const guideIndex=JSON.parse($('guide-index')?.textContent || '{}');
  // Keep the entire default catalog visible. Paginate larger connected repositories.
  const pageSize=Math.max(40,Object.keys(guideIndex).length);
  let catalogCategory='all', catalogSource='all', catalogArchitecture='', limit=pageSize, displayed=[];
  let linkedComponent='', exactLink=false;
  const normalizeSearch=value=>value.toLowerCase().replace(/[^a-z0-9+]/g,'');
  const categoryTypes={apps:'App',settings:'Configuration',drivers:'Driver',fonts:'Font',certificates:'Certificate',scripts:'Script'};
  let scanState={catalog:'pending',manifests:'pending',connection:'pending'};
  const descriptions={
    "Microsoft365Apps": "Microsoft 365 productivity apps",
    "MicrosoftTeams": "Chat, meetings and collaboration",
    "AdobeAcrobatUnified": "PDF viewing and licensed editing",
    "GoogleChromeEnterprise": "Enterprise web browser",
    "MozillaFirefoxEnterprise": "Enterprise web browser",
    "CiscoWebex": "Online meetings and messaging",
    "ZoomWorkplace": "Video meetings and collaboration",
    "7Zip": "File compression and extraction",
    "VisualStudioCode": "Code editing and development tools",
    "VisualCRedist": "Runtime libraries for Visual C++ apps",
    "DotNetStandaloneRuntime": "Runtime for console applications and services",
    "DotNetDesktopRuntime": "Runtime for Windows desktop applications",
    "MicrosoftCompanyPortal": "Access company apps and resources",
    "CMTraceOpen": "View deployment and CMTrace-format logs",
    "WindowsInboxCleanup": "Remove selected inbox apps or inspect the cleanup plan",
    "WindowsFeatures": "Enable or disable optional Windows features",
    "WindowsCapabilities": "Add or remove Features on Demand",
    "WiFiProfiles": "Configure Wi-Fi network profiles",
    "Certificates": "Stage public CA certificates from your catalog",
    "EnvironmentVariables": "Set machine variables and extend PATH",
    "FileSystem": "Copy, create or remove files and folders",
    "Services": "Configure service startup and running states",
    "DesktopSettings": "Configure Start menu and taskbar pins",
    "DefaultAssociations": "Set default apps for files and protocols",
    "RegistrySettings": "Configure machine registry keys and values",
    "WindowsUpdate": "Scan or install updates during SetupComplete, with optional drivers and firmware"
  };
  function host(value){try{return new URL(value).host;}catch{return '';}}
  function status(text){$('workspace-status').textContent=text;}
  function summary(data){
    const count=new Set(data.map(r=>r.owner)).size;
    return {count,variants:data.length,valid:data.filter(r=>r.metadata==='passed'&&!R.hasError(r)).length,errors:data.filter(R.hasError).length,unverified:data.filter(r=>r.metadata!=='passed'&&!R.hasError(r)).length};
  }
  function setReport(prefix,report){
    const download=$(prefix+'download-report'),copy=$(prefix+'copy-summary'),feedback=$(prefix+'report-status');
    $(prefix+'report-actions').hidden=!report;
    feedback.textContent='';
    download.onclick=copy.onclick=null;
    if(!report)return;
    download.onclick=()=>{
      const file=new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'});
      const link=document.createElement('a');
      link.href=URL.createObjectURL(file);
      link.download='OSDStage-catalog-validation.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1200);
    };
    copy.onclick=async function copySummary(){
      const text=R.reportSummary(report);
      let message='Summary copied.';
      try{await navigator.clipboard.writeText(text);}
      catch{message='Copy the summary manually.\n'+text;}
      // Discard late clipboard feedback if this snapshot was cleared or replaced.
      if(copy.onclick===copySummary)feedback.textContent=message;
    };
  }
  function setSource(value){
    const next=value?R.url(value):'';
    if(next===source)return;
    source=next;
    catalogSource='all';limit=pageSize;
    const snapshot=candidate?.url===next&&candidate.ready?candidate:null;
    rows=snapshot?.rows||[];
    setReport('workspace-catalog-',snapshot?.report);
    setFindings('workspace-catalog-',rows);
    render();
  }
  async function builderLoad(catalog,signal,_read,index,_force){
    if(signal?.aborted)throw new DOMException('Scan cancelled','AbortError');
    if(index)throw Error('Use the catalog connection dialog.');
    if(R.url(catalog)!==source)throw Error('Connect and validate your catalog first.');
    return R.builderRows(rows);
  }
  function configured(value){
    const base=BuilderScopes.baseState(project.base||{});
    if(!value)base.repositoryArchitectureMismatchAction='Fail';
    return {...base,enableBuiltIns:true,source:value?'both':'builtin',catalog:value};
  }
  function removals(value){return sourceRemovals(configured(value));}
  const catalogIcons={"ok":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/>","error":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m9 9 6 6m0-6-6 6\"/>","unknown":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5m0 4h.01\"/>","pending":"<circle cx=\"12\" cy=\"12\" r=\"9\" stroke-dasharray=\"3 3\"/>","running":"<circle cx=\"12\" cy=\"12\" r=\"9\" opacity=\".25\"/><path d=\"M12 3a9 9 0 0 1 9 9\"/>","catalog":"<ellipse cx=\"12\" cy=\"5\" rx=\"8\" ry=\"3\"/><path d=\"M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7\"/>"};
  function catalogIcon(name){
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+catalogIcons[name]+'</svg>';
  }
  function manifestSummary({valid,variants}){
    if(!variants)return 'No manifests to validate';
    if(variants===1)return valid?'1 manifest validated':'No manifests validated';
    return (valid===variants?'All '+variants:valid+' of '+variants)+' manifests validated';
  }
  function validationIssues({errors,unverified}){
    return [errors&&errors+' failed',unverified&&unverified+' not verified'].filter(Boolean).join(' · ');
  }
  function stateFor(stats){
    const state=stats.errors?'error':stats.valid===stats.variants?'ok':'unknown';
    return {state,detail:[manifestSummary(stats),validationIssues(stats)].filter(Boolean).join(' · ')};
  }
  function drawChecks(){
    const items=[['catalog','Catalog structure'],['manifests','Package manifests'],['connection','Catalog connection']];
    $('workspace-checks').innerHTML=items.map(([key,label])=>{
      const v=scanState[key],state=typeof v==='string'?v:v.state,detail=typeof v==='string'?'':v.detail;
      const cls={ok:'workspace-ok',error:'workspace-error',unknown:'workspace-unknown',running:'workspace-muted',pending:'workspace-muted'}[state]||'';
      const accessible={ok:'Passed',error:'Failed',unknown:'Not fully verified',running:'Checking',pending:'Pending'}[state];
      return '<li><span class="workspace-check-icon '+cls+'" data-check-state="'+state+'">'+catalogIcon(state)+'</span><div><strong>'+esc(label)+'</strong><span class="sr-only">: '+accessible+'</span>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div></li>';
    }).join('');
  }
  function setFindings(prefix,data){
    const findings=data.filter(r=>r.findings.length);
    const details=$(prefix+'findings');
    details.open=false;
    details.hidden=!findings.length;
    $(prefix+'findings-title').textContent='Validation details'+(findings.length?' ('+findings.length+' variant'+(findings.length===1?'':'s')+')':'');
    $(prefix+'findings-list').innerHTML=findings.map(r=>'<p><strong>'+esc(r.id)+' · '+esc(r.architecture)+'</strong><br>'+r.findings.map(f=>esc(f.severity==='error'?'Error: ':'Not verified: ')+esc(f.message)).join('<br>')+'</p>').join('');
  }
  function resetCandidate(){
    candidate=null;
    $('workspace-package-review').hidden=true;
    $('package-review-list').replaceChildren();
    $('package-review-summary').textContent='';
    setReport('workspace-',null);
    scanState={catalog:'pending',manifests:'pending',connection:'pending'};
    $('workspace-use').disabled=true;
    $('workspace-use').textContent='Done';
    $('workspace-cancel').hidden=false;
    $('workspace-load').hidden=false;
    $('workspace-url').readOnly=false;
    setFindings('workspace-',[]);
    integrityCopy.textContent=integrityInstructions;
    drawChecks();
  }
  function catalogSummary(stats){
    if(!stats.variants)return 'No packages in this catalog';
    return stats.count+(stats.count===1?' package':' packages')+' · '+manifestSummary(stats);
  }
  function catalogNotice(){
    const warning=D.imageCatalogWarning(BuilderScopes.baseState(project.base||{}),rows);
    return warning?' '+warning:'';
  }
  function renderCatalogValidation(stats){
    const issues=$('catalog-validation-issues');
    issues.textContent=validationIssues(stats);
    issues.hidden=!issues.textContent;
    $('catalog-validation-result').textContent=catalogSummary(stats);
    $('catalog-validation-notice').textContent=catalogNotice().trim();
  }
  const catalogRows=()=>R.builderRows(rows);
  const approved=()=>candidate?.ready&&candidate.approvals.every(input=>input.checked);
  function approvedCatalog(url){
    return !source&&approved()&&url===candidate.url?candidate.packages:null;
  }
  function versionLabel(before,after){
    // Versions can be arbitrary labels. Only infer direction for numeric builds.
    if(![before,after].every(v=>/^\d+(?:\.\d+)*$/.test(v)))return 'Version changed';
    const saved=before.split('.'),current=after.split('.');
    for(let i=0;i<Math.max(saved.length,current.length);i++){
      const a=BigInt(saved[i]||0),b=BigInt(current[i]||0);
      if(a!==b)return a<b?'New version':'Older version';
    }
    return 'Version changed';
  }
  function displayComparison(items){
    if(!items.length)return;
    const list=$('package-review-list'),blocked=items.some(item=>item.blocked);
    const changes=items.filter(item=>item.needsApproval).length;
    const labels={missing:'Not found',invalid:'Unavailable',hash:'Package changed',
      unchanged:'Unchanged',unknown:'No comparison'};
    const add=(parent,tag,text)=>{
      const element=document.createElement(tag);
      element.textContent=text;
      parent.append(element);
      return element;
    };
    $('workspace-package-review').hidden=false;
    $('package-review-summary').textContent=blocked?
      'Cancel and remove the unavailable selections or try a different catalog. No changes have been applied.':
      changes?'Review each change before connecting. SHA-256 values come from the manifests.':
      items.some(item=>item.status==='unknown')?'This project has no saved versions or hashes. Save it again after connecting to enable comparison.':
      'All selected versions and SHA-256 hashes match the saved project.';
    // Keep unavailable and changed packages above unchanged rows in long lists.
    const priority=item=>item.blocked?0:item.needsApproval?1:2;
    for(const item of items.slice().sort((a,b)=>priority(a)-priority(b))){
      const {id,status,previous,current}=item;
      const row=document.createElement('li');
      row.dataset.comparison=status;
      const heading=add(row,'div','');
      add(heading,'strong',id);
      add(heading,'span',status==='version'?versionLabel(previous.version,current.version):labels[status]);
      if(item.blocked){
        add(row,'p',(previous?'Saved version '+previous.version+'. ':'')+
          (status==='missing'?'This ID is missing from the catalog.':'Check the package type, x64 compatibility, version and manifest.'));
      }else if(item.needsApproval){
        const sameHash=previous.sha256===current.sha256;
        add(row,'p',status==='hash'?'Version '+current.version+' is unchanged, but the SHA-256 is different. Verify the source before accepting.':
          'Saved '+previous.version+' → Current '+current.version+' · SHA-256 '+(sameHash?'unchanged':'changed'));
        const details=add(row,'details','');
        add(details,'summary','Compare SHA-256');
        for(const [name,value] of [['Saved',previous.sha256],['Current',current.sha256]]){
          add(details,'strong',name);
          add(details,'code',value);
        }
        if(!blocked){
          const label=add(row,'label','');
          const input=document.createElement('input');
          input.type='checkbox';
          input.onchange=()=>{$('workspace-use').disabled=!approved();};
          candidate.approvals.push(input);
          label.append(input,document.createTextNode(status==='hash'?'Accept the changed package for '+id:'Use '+id+' '+current.version));
        }
      }else add(row,'p','Version '+current.version);
      list.append(row);
    }
  }
  function applyCandidate(){
    if(!approved()||source)return;
    const snapshot=candidate;
    // Install the validated snapshot before the app picker is remounted.
    commit('base',configured(snapshot.url));
    if(source!==snapshot.url)return;
    candidate.applied=true;
    if(snapshot.approvals.length){
      for(const input of snapshot.approvals)input.disabled=true;
      $('package-review-summary').textContent='Changes accepted. Save the project again to keep the current versions and hashes.';
    }
    scanState.connection={state:'ok',detail:'Connected · '+host(source)};
    drawChecks();
    const stats=summary(rows);
    status('Catalog connected · '+catalogSummary(stats)+(stats.errors||stats.unverified?' · Some variants are unavailable':'')+'.');
    const availability=stats.valid===stats.variants?'':'Only packages with all manifests verified are available. ';
    integrityCopy.textContent=availability+integrityInstructions+catalogNotice();
    $('workspace-use').textContent='Done';
    $('workspace-use').disabled=false;
    $('workspace-cancel').hidden=true;
    $('workspace-load').hidden=true;
    $('workspace-url').readOnly=true;
    render();sidebar();if(page==='review')renderReview();
  }
  function showCandidate(value,data){
    const stats=summary(data),packages=R.builderRows(data);
    candidate={url:value,rows:data,packages,approvals:[],report:R.validationReport(data),ready:data.length===0||packages.some(r=>r.status==='ready'||r.status==='incompatible'),applied:false};
    setReport('workspace-',candidate.report);
    scanState={catalog:{state:'ok',detail:'Schema 2 catalog loaded · '+stats.count+(stats.count===1?' package ID':' package IDs')},manifests:stateFor(stats),connection:'pending'};
    drawChecks();setFindings('workspace-',data);
    if(project.reconnectCatalog){
      const comparison=DeploymentProject.comparePackages(project,packages);
      displayComparison(comparison);
      const unavailable=comparison.filter(item=>item.blocked).map(item=>item.id);
      if(unavailable.length){
        candidate.ready=false;
        scanState.connection={state:'error',detail:'Imported packages unavailable'};
        drawChecks();
        status('Catalog not connected. Unavailable packages include '+unavailable.slice(0,5).join(', ')+'. Review the list below.');
        return;
      }
      if(candidate.approvals.length){
        const n=candidate.approvals.length;
        scanState.connection={state:'unknown',detail:n+(n===1?' change requires approval':' changes require approval')};
        drawChecks();
        status('Review the package changes below.'+(stats.valid===stats.variants?'':' Only verified packages can be used.'));
        $('workspace-use').textContent='Connect';
        return;
      }
    }
    if(!candidate.ready){status('No package has a complete set of verified manifests. The catalog was not connected.');return;}
    if(stats.valid===stats.variants){applyCandidate();return;}
    status(manifestSummary(stats)+'. Review the findings before connecting.');
    $('workspace-use').textContent='Connect valid packages';
    $('workspace-use').disabled=false;
  }
  function openRepo(button){
    if(source||busy)return;
    trigger=button;
    const dialog=$('workspace-repo-dialog');
    resetCandidate();
    $('workspace-url').value='';
    status('');
    dialog.showModal();
    $('workspace-url').focus();
  }
  function setBusy(value){
    busy=value;
    $('workspace-url').disabled=value;
    $('workspace-load').disabled=value;
    if(value)$('workspace-use').disabled=true;
  }
  async function loadRepo(){
    if(busy||source)return;
    let value;
    try{value=R.url($('workspace-url').value.trim());}catch(e){resetCandidate();status(e.message);return;}
    resetCandidate();setBusy(true);
    scanState.catalog='running';drawChecks();status('Loading catalog…');
    const request=new AbortController();controller=request;
    try{
      const data=await R.scan(value,request.signal,(done,total,p)=>{
        if(controller!==request)return;
        if(p.phase==='catalog'){scanState.catalog={state:'ok',detail:'Schema 2 catalog loaded'};scanState.manifests={state:'running',detail:'0 of '+total+' checked'};}
        else if(p.phase==='manifests')scanState.manifests=done===total?stateFor(summary(p.rows)):{state:'running',detail:done+' of '+total+' checked'};
        drawChecks();
      },reserved);
      if(controller===request&&!request.signal.aborted){
        showCandidate(value,data);
        if(!$('workspace-package-review').hidden){
          const heading=$('package-review-heading');
          heading.focus({preventScroll:true});
          heading.scrollIntoView({block:'start',behavior:'instant'});
        }
      }
    }catch(e){
      if(controller===request&&!request.signal.aborted){scanState.catalog={state:'error',detail:e.message};drawChecks();status('Catalog not loaded. '+e.message+' The current selection is unchanged.');}
    }finally{
      if(controller===request){controller=null;setBusy(false);$('workspace-use').disabled=!approved();}
    }
  }
  function closeRepo(){
    FoundationHelp.close();
    if(controller){const request=controller;controller=null;request.abort();setBusy(false);}
    $('workspace-repo-dialog').close();
  }
  function useRepo(){
    if(busy||!approved())return;
    if(candidate.applied){closeRepo();return;}
    let value;
    try{value=R.url($('workspace-url').value.trim());}catch{return;}
    if(value!==candidate.url)return;
    applyCandidate();
  }
  function disconnectNow(){
    if(!source||busy)return;
    candidate=null;
    commit('base',configured(''));
    say('Catalog disconnected.');
  }
  function disconnect(button){
    if(busy||!source)return;
    const count=removals('').length;
    if(!count){disconnectNow();return;}
    disconnectTrigger=button;
    $('workspace-disconnect-copy').textContent='Disconnecting removes '+count+' selected catalog '+(count===1?'package':'packages')+' from your deployment.';
    $('workspace-disconnect-confirm').showModal();
    $('workspace-disconnect-cancel').focus();
  }
  function builtInItems(){
    const definitions=Object.entries(BuilderComponents.definitions);
    const fromMetadata=metadata.length?metadata:[...APPS,...definitions.filter(([,d])=>d.catalogId).map(([,d])=>({Id:d.catalogId,DisplayName:d.title,Architectures:['any'],PackageType:'Script'}))];
    const items=fromMetadata.flatMap(m=>m.Id==='DotNetRuntime'?APPS.filter(a=>a.CatalogId===m.Id).map(a=>({...m,...a})):[m]).flatMap(m=>{
      const app=APPS.find(a=>a.Id===m.Id),route=definitions.find(([,d])=>d.catalogId===m.Id);
      if(route?.[1].repositoryType)return [];
      if(route?.[1].splitInto)return route[1].splitInto.map(key=>{
        const d=BuilderComponents.definitions[key];
        const cmd={path:'Add-OSDStageEnvironmentVariable -AppendPath',files:'Add-OSDStageFile',folders:'Add-OSDStageDirectory',startmenu:'Add-OSDStageStartPins',taskbar:'Add-OSDStageTaskbarPins'}[key]||m.AddCommand||'';
        return {id:d.builderId||d.catalogId,packageId:m.Id,name:d.title,source:'Built-in',type:'Configuration',arch:m.Architectures||[],vendor:m.Vendor||'OSDStage',icon:'../metadata/icons/'+d.icon+'.svg',command:cmd,docs:BuilderComponents.documentationUrl(key),description:d.description,route:key,app:false};
      });
      const icon=m.IconUrl?('../metadata/icons/'+m.IconUrl.split('/').pop()):app?.IconData||(route?'../metadata/icons/'+route[1].icon+'.svg':'');
      return [{id:m.Id,packageId:m.CatalogId||m.Id,name:m.Id==='WindowsUpdate'?'Windows Update':(m.DisplayName||m.Id),source:'Built-in',type:app?'App':'Configuration',arch:m.Architectures||[],vendor:m.Vendor||'OSDStage',icon,command:m.RuntimeType?m.AddCommand+' -RuntimeType '+m.RuntimeType:m.AddCommand||'',docs:route?BuilderComponents.documentationUrl(route[0]):BuilderCore.appDocumentationUrl(m.Id),description:descriptions[m.Id]||route?.[1].description||'Windows configuration',route:route?.[0],app:!!app,acquisition:m.Acquisition,cachePath:m.CachePath,syncPhase:m.SyncPhase,syncCommand:m.SyncCommand}];
    });
    // Presets use the registry package and its supported architectures.
    const registry=items.findIndex(i=>i.route==='registry');
    const settings=definitions.filter(([,d])=>d.preset).map(([route,d])=>({
      id:d.builderId,name:d.title,source:'Built-in',type:'Configuration',route,preset:true,
      icon:'../metadata/icons/'+d.icon+'.svg',vendor:'OSDStage',arch:items[registry]?.arch||['any'],
      keywords:[d.preset.question,...d.preset.choices].join(' '),
      command:'Add-OSDStageRegistryValue',docs:BuilderComponents.documentationUrl(route),
      description:d.description,packageId:'RegistrySettings'
    }));
    items.splice(registry<0?items.length:registry,0,...settings);
    return items;
  }
  function repositoryPlaceholders(){
    if(source)return [];
    return ['certificates','fonts','drivers','scripts','wallpaper','lockscreen'].map(route=>{
      const d=BuilderComponents.definitions[route];
      return {id:'',name:d.title,source:'Repository',type:d.repositoryType,arch:[],vendor:'',icon:'../metadata/icons/'+d.icon+'.svg',command:'',docs:BuilderComponents.documentationUrl(route),description:d.description,route,app:false,ready:false,placeholder:true};
    });
  }
  function repositoryItems(){
    const group=new Map(), resolved=new Map(R.builderRows(rows).map(r=>[r.id.toLowerCase(),r]));
    for(const r of rows){const key=r.id.toLowerCase();if(!group.has(key))group.set(key,[]);group.get(key).push(r);}
    return Array.from(group.values(),g=>{
      const pick=resolved.get(g[0].id.toLowerCase()), variant=g.find(x=>x.architecture===pick.architecture)||g.find(x=>x.metadata==='passed')||g[0],type=variant.type;
      const ready=pick.status==='ready'&&!pick.blocked;
      const cmd={Certificate:'Add-OSDStageCertificate -Id',Font:'Add-OSDStageFont -Id',Driver:'Add-OSDStageDriver -Id',Wallpaper:'Add-OSDStageWallpaper -PackageId',LockScreen:'Add-OSDStageLockScreen -PackageId'}[type]||'Add-OSDStage -Name';
      return {id:variant.id,name:variant.name,source:'Repository',type,keywords:pick.aliases.join(' '),
        arch:[...new Set(g.map(r=>r.architecture))],vendor:variant.vendor||'Your repository',icon:repoTypes[type]?'../metadata/icons/'+BuilderComponents.definitions[repoTypes[type]].icon+'.svg':'',version:variant.version,description:pick.error||[type,variant.version].filter(Boolean).join(' · '),command:ready?cmd+" '"+variant.id+"'":'',docs:repoTypes[type]?BuilderComponents.documentationUrl(repoTypes[type]):BuilderCore.appDocumentationUrl(variant.id,true),app:type==='App',route:repoTypes[type],ready,variant,variants:g};
    });
  }
  function selected(item,selection){
    if(item.placeholder)return false;
    if(item.source==='Built-in')return selection.some(s=>item.app?s.type==='builtin'&&s.id===item.id:s.type===item.route);
    return selection.some(s=>s.id?.toLowerCase()===item.id.toLowerCase()&&(s.type==='repo'||s.type===item.route));
  }
  const componentKey=item=>item.placeholder?'Repository type:'+item.route:item.source+':'+item.id;
  function componentIcon(item){return item.icon?'<img src="'+esc(item.icon)+'" alt="">':'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 5v8l9 5 9-5V8M12 13v8M7.5 5.5l9 5"/></svg>';}
  function presentSelections(items){
    const builtin=builtInItems(), own=repositoryItems();
    return items.map(item=>{
      const match=item.type==='builtin'?builtin.find(c=>c.id===item.id):
        item.type==='repo'||BuilderComponents.isRepository(item.type)?own.find(c=>c.id.toLowerCase()===item.id?.toLowerCase()&&(item.type==='repo'?c.app:c.route===item.type)):
        builtin.find(c=>c.route===item.type);
      return {...item,name:BuilderComponents.definitions[item.type]?.imageCommand?item.name:(match?.name||item.name),icon:match?.icon||''};
    });
  }
  const commandFeedbackTimers=new WeakMap();
  async function copyComponentCommand(button){
    const block=button.closest('.workspace-component-command');
    const code=block.querySelector('code'),feedback=block.querySelector('[role="status"]');
    if(button.hasAttribute('aria-busy'))return;
    button.setAttribute('aria-busy','true');
    clearTimeout(commandFeedbackTimers.get(button));
    button.textContent='Copy';
    feedback.textContent='';
    try{
      await navigator.clipboard.writeText(code.textContent);
      button.innerHTML=catalogIcon('ok');
      feedback.className='sr-only';
      feedback.textContent='PowerShell command copied.';
    }catch{
      if(!block.closest(':popover-open'))return;
      window.getSelection().selectAllChildren(code);
      feedback.className='workspace-copy-hint';
      feedback.textContent='Command selected. Copy it manually.';
    }finally{
      button.removeAttribute('aria-busy');
    }
    commandFeedbackTimers.set(button,setTimeout(()=>{
      button.textContent='Copy';
      feedback.textContent='';
    },2500));
  }
  function publishedVariant(row){
    const status=R.hasError(row)||row.metadata==='failed'?'Validation failed':
      row.metadata==='passed'?'Manifest validated':'Not verified';
    const details=[architectureLabel(row.architecture),row.version,status,row.findings.map(f=>f.message).join(' ')];
    return '<li>'+esc(details.filter(Boolean).join(' · '))+'</li>';
  }
  // Shared articles should open the same choice the visitor just viewed.
  function guideKey(item){
    return item.source==='Built-in'?item.id:item.type;
  }
  function guideUrl(item){
    const key=guideKey(item);
    return guideIndex[key]?.shared?item.docs+'?component='+encodeURIComponent(key):item.docs;
  }
  function componentHelp(item,i){
    const id='help-component-'+i;
    const title='<strong id="'+id+'-title">'+esc(item.name)+'</strong>';
    const rows=[
      ['Source',item.source],
      ['Type',item.preset?'Windows preset':item.type==='Configuration'?'Windows configuration':item.type],
      ['Value name',item.preset?item.id:''],
      ['Publisher',item.vendor],
      ['Architecture',item.arch.map(architectureLabel).join(', ')],
      ['Package ID',item.packageId||item.id],
      ['Version',item.version],
      ['Acquisition',acquisitionLabels.get(item.acquisition)??item.acquisition],
      ['Cache path',item.cachePath],
      ['Sync phase',syncPhaseLabels.get(item.syncPhase)??item.syncPhase],
      ['Sync command',item.syncCommand]
    ].filter(([,v])=>v);
    const metadata='<dl class="workspace-component-meta">'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>';
    const copy='<button type="button" class="workspace-copy-command" aria-label="Copy PowerShell command">Copy</button>';
    const command=item.command?'<div class="workspace-component-command"><span>PowerShell command'+copy+'</span><code>'+esc(item.command)+'</code><div role="status"></div></div>':'';
    const variants=item.variants?'<div class="workspace-component-variants"><span>Published variants</span><ul>'+item.variants.map(publishedVariant).join('')+'</ul></div>':'';
    const docs='<a href="'+esc(page==='browse'?guideUrl(item):item.docs)+'" target="_blank" rel="noopener noreferrer">Documentation</a>';
    const connect='<button type="button" class="project-action primary" data-connect-catalog aria-haspopup="dialog" aria-controls="workspace-repo-dialog">Connect catalog</button>';
    const heading=item.placeholder
      ? title+'<div class="component-links">'+connect+docs+'</div>'
      : '<div class="component-links component-heading">'+title+docs+'</div>';
    const content=command+metadata+variants;
    return '<button type="button" class="field-help-toggle" aria-label="Help: '+esc(item.name)+'" aria-expanded="false" aria-controls="'+id+'" popovertarget="'+id+'"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg></button><div class="field-help-popover" id="'+id+'" popover="auto" role="group" tabindex="-1" aria-labelledby="'+id+'-title"><div class="field-help-body">'+heading+'<div class="field-help-copy">'+content+'</div></div></div>';
  }
  function card(item,i,selection,base,browsing){
    const chosen=selected(item,selection);
    const available=item.source==='Built-in'?base.enableBuiltIns&&(item.app||item.route)&&(!BuilderComponents.isRepository(item.route)||!!source):item.ready&&(item.app||item.route);
    const reason=item.placeholder?'Repository required':'Unavailable';
    const hint=item.placeholder&&!browsing
      ? 'Connect your catalog in <a href="#/repository">Content sources</a>.'
      : esc(reason);
    const label=available?(chosen?'Edit':'Add'):reason;
    const icon=componentIcon(item)+(chosen&&!browsing?'<span class="workspace-card-check workspace-ok">'+catalogIcon('ok')+'</span>':'');
    const action=browsing?'':'<button type="button" class="workspace-component-action" data-component="'+i+'" data-action="'+(available?(chosen?'edit':'add'):'unavailable')+'" aria-label="'+esc(label+' '+item.name)+'" aria-describedby="component-description-'+i+'"'+(chosen?' aria-description="Selected for deployment"':'')+(available?' aria-haspopup="dialog"':item.placeholder?' disabled':' disabled title="'+esc(reason)+'"')+'></button>';
    const guide=browsing?'<a class="workspace-guide-link text-link" href="'+esc(guideUrl(item))+'" target="_blank" rel="noopener noreferrer" aria-label="Read guide for '+esc(item.name)+' (opens in a new tab)">Read guide</a>':'';
    return '<article class="workspace-card'+(chosen&&!browsing?' selected':'')+(browsing?' is-browse':available?' is-interactive':' is-unavailable')+'" data-component-key="'+esc(componentKey(item))+'">'+action+'<div class="workspace-card-head"><span class="workspace-card-icon" aria-hidden="true">'+icon+'</span><div class="workspace-card-name"><h3>'+esc(item.name)+'</h3><p id="component-description-'+i+'">'+esc(item.description)+'</p>'+(!browsing&&!available||item.placeholder?'<small class="workspace-card-unavailable">'+hint+'</small>':'')+guide+'</div></div>'+componentHelp(item,i)+'</article>';
  }
  // A command may represent a whole package. A guide targets one exact card.
  // Both paths retain the normal Builder steps and never select an item.
  function browseComponent(key,exact=false){
    if(!key&&!linkedComponent&&catalogCategory!=='presets')return;
    const builtin=builtInItems().filter(item=>item.id===key||(!exact&&!item.preset&&item.packageId===key));
    linkedComponent=(builtin.length||Object.hasOwn(repoTypes,key))?key:'';
    exactLink=exact&&!!linkedComponent;
    $('workspace-search').value=builtin.length===1?builtin[0].name:linkedComponent;
    catalogSource='all';
    catalogArchitecture='';
    selectCategory(!exact&&key==='presets'?'presets':'all',false);
  }
  function clearComponentLink(){
    if(!linkedComponent)return;
    linkedComponent='';
    exactLink=false;
    if(page==='browse')history.replaceState(null,'',link('browse'));
  }
  function catalogIntro(browsing){
    const target=$('component-target');
    target.hidden=!linkedComponent||!['start','repository'].includes(page);
    if(!target.hidden){
      const name=$('workspace-search').value;
      target.textContent=Object.hasOwn(repoTypes,linkedComponent)
        ? 'To configure '+BuilderComponents.definitions[repoTypes[linkedComponent]].title+', connect your repository in step 2. Step 3 will show matching packages.'
        : 'Step 3 will show '+name+'. Review its settings there before adding it to your deployment.';
    }
    if(!browsing)return;
    const intro=$('workspace-intro');
    if(linkedComponent){
      intro.textContent='Select a card to view its details. Open the Builder to configure it in step 3 (Components) with this filter applied.';
    }else if(catalogCategory==='presets'){
      intro.textContent='Choose a Windows preset to review its options, registry value and PowerShell example.';
    }else{
      const presets=document.createElement('a');
      presets.href=link('browse/presets');
      presets.textContent='Windows presets';
      intro.replaceChildren('Explore apps, settings and updates. Find SSO consent, Fast Startup and more under ',presets,'.');
    }
  }
  function drawCatalog(){
    const browsing=page==='browse', q=$('workspace-search').value.toLowerCase().trim(),selection=D.selections(project),base=BuilderScopes.baseState(project.base||{});
    catalogIntro(browsing);
    const title=$('workspace-catalog-title');
    title.textContent=browsing?(catalogCategory==='all'?'All components':$('browse-category').selectedOptions[0].label):'Choose components';
    $('browse-create').hidden=!browsing;
    $('catalog-repo-line').hidden=!browsing;
    const sourceFilter=$('workspace-source-filter');
    sourceFilter.hidden=!source;
    sourceFilter.value=catalogSource;
    const architectureFilter=$('workspace-architecture-filter');
    architectureFilter.hidden=!browsing;
    architectureFilter.value=catalogArchitecture;
    $('catalog-validation-summary').hidden=!browsing||!source;
    $('workspace-arch-note').hidden=browsing;
    $('workspace-arch-catalog').hidden=!source;
    $('browse-repo-guide').hidden=!!source||!browsing;
    const candidates=[...builtInItems(),...repositoryPlaceholders(),...repositoryItems()];
    const words=q.split(/\s+/).map(normalizeSearch).filter(Boolean);
    const query=normalizeSearch(q);
    const filtered=candidates.filter(item=>{
      const inSource=catalogSource==='all'||catalogSource==='builtin'&&item.source==='Built-in'||catalogSource==='repository'&&item.source==='Repository';
      if(!inSource||(browsing&&catalogArchitecture&&!item.arch.includes(catalogArchitecture)))return false;
      if(linkedComponent){
        if(item.source==='Repository')return item.type===linkedComponent;
        return item.id===linkedComponent||(!exactLink&&!item.preset&&item.packageId===linkedComponent);
      }
      // A component's editor title is a searchable alias for its public catalog name.
      const editorTitle=item.source==='Built-in'&&item.route?BuilderComponents.definitions[item.route]?.title:'';
      const repositoryCategory=item.source==='Repository'?repoTypes[item.type]:'';
      if(!q)return true;
      const fields=[item.id,item.packageId,item.name,editorTitle,item.vendor,item.type,item.command,item.description,item.keywords,repositoryCategory,...item.arch];
      if(browsing)fields.push(guideIndex[guideKey(item)]?.terms,item.syncCommand);
      const text=fields.join(' ').toLowerCase();
      // Match short abbreviations as words so SSO does not match associations.
      if(/^[a-z]{2,3}$/.test(q))return text.split(/[^a-z0-9+]+/).some(token=>token.startsWith(q));
      if(text.includes(q))return true;
      if(!browsing&&!item.preset)return false;
      const terms=normalizeSearch(text);
      return words.length>0&&words.every(word=>terms.includes(word));
    });
    const inCategory=(item,key)=>key==='all'||(item.preset?key==='presets':
      item.type===categoryTypes[key]||(key==='settings'&&['Wallpaper','LockScreen'].includes(item.type)));
    // A shared article may mention other components. Prefer exact names.
    const exact=browsing&&!linkedComponent&&query?filtered.filter(item=>normalizeSearch(item.name)===query):[];
    const results=exact.length?exact:filtered;
    for(const button of document.querySelectorAll('[data-workspace-category]')){
      const count=results.filter(item=>inCategory(item,button.dataset.workspaceCategory)).length;
      button.querySelector('.category-count').textContent=String(count);
    }
    const matches=results.filter(item=>inCategory(item,catalogCategory));
    displayed=matches.slice(0,limit);
    const count=$('workspace-catalog-count');
    count.textContent=matches.length+(matches.length===1?' component':' components');
    const root=$('workspace-items');
    if(root.querySelector(':popover-open'))FoundationHelp.close();
    // Replacing a long list can move the selected card behind the mobile review bar.
    const previousTop=window.scrollY;
    const empty='<div class="workspace-empty"><p>No components found.</p><button type="button" class="project-action" id="workspace-clear-filters">Clear search and filters</button></div>';
    root.innerHTML=displayed.map((item,i)=>card(item,i,selection,base,browsing)).join('')||empty;
    if(browsing)root.querySelectorAll('.workspace-guide-link').forEach(addLinkIndicator);
    FoundationHelp.mount(root);
    if(!browsing&&window.scrollY!==previousTop)window.scrollTo({top:previousTop,behavior:'instant'});
    $('workspace-more').hidden=matches.length<=limit;
    $('workspace-more').textContent='Show '+Math.min(pageSize,Math.max(0,matches.length-limit))+' more';
  }
  function connectionLabel(){
    if(project.reconnectCatalog)return 'Reconnect required';
    if(!source)return 'Built-in only';
    const available=R.builderRows(rows).filter(r=>r.status==='ready'&&!r.blocked).length;
    return available+' '+(available===1?'package':'packages')+' available';
  }
  function render(){
    const stats=summary(rows),connected=!!source,problems=stats.errors+stats.unverified;
    if(connected)renderCatalogValidation(stats);
    $('workspace-connection').textContent=connected?'Connected to '+new URL(source).hostname:'Connect your repository to explore your own packages alongside the built-in components.';
    $('foundation-catalog').textContent=connected?'Catalog connected':'Connect your own catalog';
    $('foundation-catalog').classList.toggle('workspace-ok',connected);
    $('foundation-repository-state').classList.toggle('is-connected',connected);
    $('foundation-catalog-icon').innerHTML=catalogIcon(connected?'ok':'catalog');
    $('foundation-catalog-icon').classList.toggle('workspace-ok',connected);
    if(connected)repositoryDetail.textContent=host(source)+' · '+catalogSummary(stats)+(problems?' · '+problems+' unavailable':'')+catalogNotice();
    else if(!repositoryDetail.contains(repositoryInstructions[0]))repositoryDetail.replaceChildren(...repositoryInstructions);
    $('catalog-primary-title').textContent=connected?'Use built-in and custom content':'Use built-in content';
    $('catalog-primary-detail').textContent=connected?'In the next step, you can combine built-in components with packages from your catalog. Select “Your catalog” in the source filter to see only your packages.':'In the next step, you can select apps such as Microsoft 365 Apps and Company Portal, configure Windows SSO consent and include Windows Update.';
    $('catalog-optional').hidden=connected||!!project.reconnectCatalog;
    $('repository-architecture').hidden=!connected;
    const action=project.base?.repositoryArchitectureMismatchAction||'Fail';
    $('repository-architecture-action').value=action;
    $('repository-architecture-preview').hidden=action!=='Skip'||project.base?.moduleSource==='local';
    for(const id of ['foundation-connect','catalog-connect']){
      const button=$(id);
      button.textContent=connected?'Disconnect catalog':'Connect catalog';
      if(connected){button.removeAttribute('aria-haspopup');}
      else button.setAttribute('aria-haspopup','dialog');
    }
    document.querySelectorAll('[data-repo-guide]').forEach(el=>{el.hidden=connected;});
    drawCatalog();
  }
  function reviewIssues(p){
    const issues=[];
    if(!foundationConfirmed)issues.push('Confirm deployment settings before exporting.');
    const chosen=D.selections(p).filter(s=>s.type==='repo'||BuilderComponents.isRepository(s.type));
    if(!chosen.length)return issues;
    if(!source){issues.push('Connect a validated catalog before exporting your own packages.');return issues;}
    const available=R.builderRows(rows);
    for(const item of chosen){
      const r=available.find(v=>[v.id,...v.aliases].some(id=>id.toLowerCase()===item.id.toLowerCase()));
      const expected=item.type==='repo'?'App':BuilderComponents.definitions[item.type].repositoryType;
      if(!r||r.status!=='ready'||r.blocked||r.type!==expected)issues.push('Repository package unavailable or invalid for the x64 deployment: '+item.id);
    }
    return issues;
  }
  function selectCategory(key,redraw=true){
    if(redraw&&linkedComponent){
      clearComponentLink();
      $('workspace-search').value='';
    }
    if(redraw&&page==='browse'&&(key==='presets'||catalogCategory==='presets')){
      history.replaceState(null,'',link(key==='presets'?'browse/presets':'browse'));
    }
    $('browse-category').value=catalogCategory=key;
    limit=pageSize;
    document.querySelectorAll('[data-workspace-category]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.workspaceCategory===key)));
    if(redraw)drawCatalog();
  }
  function init(){
    document.querySelectorAll('[data-repo-open]').forEach(b=>b.onclick=()=>source?disconnect(b):openRepo(b));
    FoundationHelp.mount($('workspace-repo-dialog'));
    $('workspace-connect-form').onsubmit=e=>{e.preventDefault();loadRepo();};
    $('workspace-url').oninput=()=>{resetCandidate();status('');};
    $('workspace-repo-close').onclick=closeRepo;
    $('workspace-cancel').onclick=closeRepo;
    $('workspace-repo-dialog').oncancel=e=>{e.preventDefault();closeRepo();};
    $('workspace-repo-dialog').onclose=()=>{
      resetCandidate();$('workspace-url').value='';status('');
      // Connecting replaces the placeholder cards, including their focus targets.
      if(trigger?.isConnected)trigger.focus({preventScroll:true});
      else if(page==='browse'||page==='home')$('workspace-search').focus();
      trigger=null;
    };
    $('workspace-use').onclick=useRepo;
    const confirmDialog=$('workspace-disconnect-confirm');
    $('workspace-disconnect-close').onclick=()=>confirmDialog.close();
    $('workspace-disconnect-cancel').onclick=()=>confirmDialog.close();
    $('workspace-disconnect-accept').onclick=()=>{disconnectNow();confirmDialog.close();};
    confirmDialog.onclose=()=>{disconnectTrigger?.focus({preventScroll:true});disconnectTrigger=null;};
    $('repository-architecture-action').onchange=e=>{
      if(source)commit('base',{...project.base,repositoryArchitectureMismatchAction:e.target.value});
    };
    $('repository-continue').onclick=()=>{
      repositoryConfirmed=true;
      location.hash=link('home');
    };
    $('workspace-search').oninput=()=>{clearComponentLink();limit=pageSize;drawCatalog();};
    $('workspace-source-filter').onchange=e=>{catalogSource=e.target.value;limit=pageSize;drawCatalog();};
    $('workspace-architecture-filter').onchange=e=>{catalogArchitecture=e.target.value;limit=pageSize;drawCatalog();};
    const categories=[...document.querySelectorAll('[data-workspace-category]')];
    const picker=$('browse-category');
    for(const button of categories){
      const key=button.dataset.workspaceCategory;
      picker.add(new Option(key==='all'?'All components':button.textContent,key));
      button.onclick=()=>selectCategory(key);
    }
    picker.onchange=()=>selectCategory(picker.value);
    $('workspace-more').onclick=()=>{limit+=pageSize;drawCatalog();};
    $('workspace-items').onclick=e=>{
      if(e.target.closest('#workspace-clear-filters')){
        clearComponentLink();
        $('workspace-search').value='';
        catalogSource='all';
        if(page==='browse')catalogArchitecture='';
        selectCategory('all');
        $('workspace-search').focus();
        return;
      }
      const connect=e.target.closest('[data-connect-catalog]');
      if(connect){
        const toggle=connect.closest('.workspace-card').querySelector('.field-help-toggle');
        FoundationHelp.close();
        return openRepo(toggle);
      }
      const copy=e.target.closest('.workspace-copy-command');
      if(copy)return copyComponentCommand(copy);
      const b=e.target.closest('[data-component]');if(!b||b.disabled||page!=='home')return;
      const item=displayed[Number(b.dataset.component)];if(!item)return;
      if(item.app){appPicker?.open(item.source==='Built-in'?'builtin':'repo',item.id,b);return;}
      if(item.source==='Repository'&&item.route){
        if(BuilderComponents.definitions[item.route]?.imageCommand){
          openWorkspaceComponent(item.route,b,{repositoryIds:item.id});
          return;
        }
        const prev=project.parts[item.route]||{};
        const ids=BuilderCore.list(prev.repositoryIds||'');
        const draft=ids.some(id=>id.toLowerCase()===item.id.toLowerCase())?{}:{repositoryIds:[...ids,item.id].join('\n'),repositorySkipRefresh:false};
        openWorkspaceComponent(item.route,b,draft);
      }else if(item.route)openWorkspaceComponent(item.route,b);
    };
    fetch('../metadata/builtins.json',{credentials:'omit',cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Metadata unavailable');return r.json();}).then(data=>{if(Array.isArray(data.Packages)){metadata=data.Packages;sidebar();}}).catch(()=>{});
    render();
  }
  return {init,render,browseComponent,setSource,builderLoad,catalogRows,approvedCatalog,reviewIssues,connectionLabel,presentSelections,componentIcon};
})();
const AppCatalog={
  load:(...args)=>Workspace.builderLoad(...args),
  selectable:item=>!item.blocked&&item.status==='ready'&&item.type==='App'
};
