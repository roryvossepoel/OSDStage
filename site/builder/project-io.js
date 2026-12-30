// Explicit local file actions for the existing four-step deployment workspace.
(() => {
  'use strict';
  const F=DeploymentProject, dialog=byId('project-dialog'), file=byId('project-file');
  const description=byId('project-description'), name=byId('project-name'), confirm=byId('project-confirm');
  const error=byId('project-file-error'), status=byId('project-import-status');
  let projectName='OSDStage deployment',readId=0;
  function message(text){
    error.textContent=text;
    error.hidden=!text;
  }
  function paragraph(text){
    const p=document.createElement('p');
    p.textContent=text;
    description.append(p);
  }
  function setup(title,action,saving=false){
    byId('project-dialog-heading').textContent=title;
    byId('project-name-field').hidden=!saving;
    byId('project-cancel').textContent=action?'Cancel':'Close';
    description.replaceChildren();
    message('');
    confirm.hidden=!action;
    confirm.textContent=action;
    confirm.onclick=null;
  }
  function close(){dialog.close();}
  byId('project-close').onclick=byId('project-cancel').onclick=close;
  dialog.addEventListener('close',()=>{
    description.replaceChildren();
    confirm.onclick=null;
    message('');
  });
  function announce(text){
    status.textContent=text;
    status.hidden=false;
  }
  function summary(input,opening=false){
    const selections=F.review(input),base=BuilderScopes.baseState(input.base);
    const version=base.moduleSource==='local'?'Local module':base.moduleVersion==='current'?'Current from PowerShell Gallery':'Version '+base.moduleVersion;
    paragraph(version+' · Final action: '+base.final);
    const paths=BuilderScopes.importedPaths(base);
    if(paths.length)paragraph('Imported settings · '+paths.map(({label,key})=>label+' — '+base[key]).join(' · '));
    if(selections.length){
      const details=document.createElement('details'),label=document.createElement('summary'),list=document.createElement('ul');
      const count=selections.filter(item=>item.problem||item.pending).length;
      label.textContent=(selections.length-count)+' ready'+(count?' · '+count+(count===1?' requires':' require')+' attention':'');
      details.open=opening||count>0;
      list.className='project-checklist';
      for(const item of selections){
        const line=document.createElement('li'),title=document.createElement('span'),state=document.createElement('strong');
        title.textContent=item.name+(item.version?' '+item.version:'');
        state.textContent=item.pending||(item.problem?'Needs attention':'Ready');
        if(item.problem||item.pending)line.className='needs-attention';
        line.append(title,state);
        if(item.problem||item.type!=='builtin'){
          const reason=document.createElement('small');
          reason.textContent=item.problem||item.detail;
          line.append(reason);
        }
        list.append(line);
      }
      details.append(label,list);
      description.append(details);
      if(count)paragraph('You can keep editing and saving this project. Resolve the items above before generating PowerShell.');
    }else paragraph('Foundation settings only.');
  }
  byId('save-project').onclick=()=>{
    readId++;
    setup('Save deployment project','Save project',true);
    const snapshot={...project,base:foundationDraft||project.base||{}};
    name.value=projectName;
    summary(snapshot);
    paragraph('Save an editable .osdstage.json file on this device (up to 5 MiB). The PowerShell script and external files are separate.');
    if(F.hasPackages(snapshot.parts))paragraph(snapshot.reconnectCatalog&&!snapshot.packages?
      'Reconnect your catalog before saving to include package versions and hashes. Otherwise only the IDs will be saved.':
      'The project includes the ID, version and manifest SHA-256 for each selected catalog package. These values are for comparison and do not pin a version during deployment.');
    paragraph('Wi-Fi passwords, catalog URLs and registry fallback consent are omitted. Review file contents, registry data and other text for sensitive values before sharing.');
    confirm.onclick=()=>{
      try{
        const value=name.value.trim(),text=F.serialize(snapshot,value,Workspace.catalogRows());
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
        link.download=value.replace(/\s+/g,'-')+'.osdstage.json';
        document.body.appendChild(link);
        link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        projectName=value;
        close();
        announce('Project download requested · '+link.download);
      }catch(e){message(e.message);}
    };
    dialog.showModal();
    name.focus();name.select();
  };
  name.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)confirm.click();});
  function restore(incoming){
    appPicker?.close();
    project=incoming.project;
    projectName=incoming.name;
    foundationDraft=project.base;
    foundationConfirmed=false;
    repositoryConfirmed=false;
    pendingComponentDraft=null;
    pendingRemoval=null;
    lastSelections='';
    page='start';
    category='home';
    Workspace.setSource('');
    appPicker=mountApps();
    close();
    history.replaceState(null,'',link('start'));
    show();
    announce('Opened '+projectName+'. Review the Foundation settings to continue. '+incoming.notes.join(' '));
  }
  byId('open-project').onclick=()=>{file.value='';file.click();};
  file.onchange=async()=>{
    const selected=file.files[0],id=++readId;
    if(!selected)return;
    try{
      if(selected.size>F.maxBytes)throw Error('Choose a project file up to 5 MiB.');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer());
      if(id!==readId||dialog.open)return;
      const incoming=F.open(text);
      setup('Review project','Open project');
      paragraph(incoming.name);
      summary(incoming.project,true);
      for(const note of incoming.notes)paragraph(note);
      paragraph('Opening replaces the current deployment, including unsaved changes. Review all settings and the generated script before using it.');
      confirm.onclick=()=>restore(incoming);
    }catch(e){
      if(id!==readId||dialog.open)return;
      setup('Unable to open project','');
      message(e instanceof TypeError?'The project is unreadable or contains invalid settings.':e.message);
      paragraph('Your current deployment has not changed.');
    }
    dialog.showModal();
    byId('project-cancel').focus();
  };
  byId('project-builtin-only').onclick=()=>{
    if(F.hasPackages(project.parts))return;
    project.reconnectCatalog=false;
    project.base.repositoryArchitectureMismatchAction='Fail';
    sidebar();
    if(page==='review')renderReview();
    announce('Using built-in content only.');
  };
  window.addEventListener('hashchange',()=>{
    readId++;
    status.hidden=true;
    if(dialog.open)close();
  });
})();
