const Deployment = (() => {
  const B = BuilderComponents, C = BuilderCore, S = BuilderScopes;
  const types = Object.keys(B.definitions);
  const title = key => key === 'apps' ? 'Apps' : B.definitions[key].title;
  const fileTypes=['files','folders'];
  const isFolder=r=>['CreateFolder','RemoveFolder'].includes(r.action);
  // Preserve interleaved file/folder operations when migrating a saved combined
  // editor. Sequence is project-only metadata; it never becomes a module parameter.
  function normalizeParts(input){
    const parts={};
    for(const [key,item] of Object.entries(input)){
      if(key==='variables'&&item.appendPath&&!input.path){
        if(item.variables?.length)parts.variables={...item,appendPath:''};
        parts.path={appendPath:item.appendPath};
      }else if(key==='filesystem'&&!input.files&&!input.folders){
        const operations=C.orderedFileOperations(item).map((r,i)=>({...r,_order:i}));
        for(const r of operations){
          const type=isFolder(r)?'folders':'files';
          (parts[type]??={fileOperations:[]}).fileOperations.push(r);
        }
        // Keep invalid/empty legacy configurations visible to validation.
        if(!operations.length)parts.filesystem=item;
      }else if(key==='desktop'&&!input.startmenu&&!input.taskbar){
        if(item.startEnabled)parts.startmenu={startEnabled:true,startMode:item.startMode||'pins',startApplyMode:Object.hasOwn(item,'startApplyMode')?item.startApplyMode:'auto',startJson:item.startJson||'',startInlineJson:item.startInlineJson||'',startPins:item.startPins||[]};
        if(item.taskbarEnabled)parts.taskbar={taskbarEnabled:true,taskbarPinMode:Object.hasOwn(item,'taskbarPinMode')?item.taskbarPinMode:'Initial',taskbarPins:item.taskbarPins||[]};
        if(!item.startEnabled&&!item.taskbarEnabled)parts.desktop=item;
      }else parts[key]=key==='apps'?C.normalizeRuntimeSelection(item):item;
    }
    const seen=new Set(),entries=Object.entries(parts).filter(([key])=>fileTypes.includes(key));
    let next=1+Math.max(-1,...entries.flatMap(([,item])=>(item.fileOperations||[]).map(r=>Number.isSafeInteger(r._order)&&r._order>=0?r._order:-1)));
    for(const [key,item] of entries){
      parts[key]={...item,fileOperations:(item.fileOperations||[]).map(r=>{
        let order=r._order;
        if(!Number.isSafeInteger(order)||order<0||seen.has(order))order=next++;
        seen.add(order);return {...r,_order:order};
      })};
    }
    return parts;
  }
  function savePart(input,key,item){
    const parts=normalizeParts(input);
    if(fileTypes.includes(key)){
      const previous=new Set((parts[key]?.fileOperations||[]).map(r=>r._order));
      const slots=[...new Set((item.fileOperations||[]).map(r=>r._order).filter(n=>previous.has(n)))].sort((a,b)=>a-b);
      let next=1+Math.max(-1,...fileTypes.flatMap(k=>(parts[k]?.fileOperations||[]).map(r=>r._order)));
      while(slots.length<item.fileOperations.length)slots.push(next++);
      item={...item,fileOperations:item.fileOperations.map((r,i)=>({...r,_order:slots[i]}))};
    }
    parts[key]=item;
    return normalizeParts(parts);
  }
  function route(key,project){
    if(key==='filesystem')return project.parts.folders&&!project.parts.files?'folders':'files';
    if(key==='desktop')return project.parts.taskbar&&!project.parts.startmenu?'taskbar':'startmenu';
    return key;
  }
  function onlineProject(project) {
    const parts = normalizeParts(project.parts);
    if (parts.apps) parts.apps = {...parts.apps, mode:'online', skipRefresh:false};
    for (const key of Object.keys(parts)) {
      if (B.isRepository(key)) parts[key] = {...parts[key], repositorySkipRefresh:false};
    }
    return {base:project.base ? {...project.base, mode:'online'} : null, parts};
  }
  // Legacy session storage must never serialize a Wi-Fi passphrase.
  function storageProject(project) {
    const parts={...project.parts};
    if(parts.wifi)parts.wifi=C.withoutWifiPassword(parts.wifi);
    // A saved session cannot grant permission for a future export.
    for(const key of Object.keys(parts)){
      if(B.definitions[key]?.imageCommand)parts[key]={...parts[key],allowRegistryFallback:false};
    }
    return {...project,parts};
  }
  function appsForBase(saved, base) {
    const apps = S.appState({...saved, mode:'online', skipRefresh:false});
    const catalog = base.source === 'builtin' ? '' : base.catalog.trim();
    if (!base.enableBuiltIns) apps.selected = [];
    if (!catalog || apps.catalog.trim() !== catalog) {
      apps.repoSelected = [];
      apps.repoItems = [];
    }
    apps.catalog = catalog;
    apps.source = apps.repoSelected.length ? (apps.selected.length ? 'both' : 'repository') : 'builtin';
    return apps;
  }
  function rows(project) {
    // Match the staging flow in the module's builder. Check updates after the other workloads.
    return Object.entries(project.parts).sort(([a],[b]) => Number(a === 'updates') - Number(b === 'updates'));
  }
  function executionRows(project){
    const items=rows(project),combined=items.filter(([key])=>fileTypes.includes(key)).flatMap(([,item])=>item.fileOperations||[]).sort((a,b)=>a._order-b._order);
    let emitted=false;
    return items.flatMap(([key,item])=>{
      if(!fileTypes.includes(key))return [[key,item]];
      if(emitted)return [];
      emitted=true;
      return [['filesystem',{fileOperations:combined}]];
    });
  }
  function detail(key, item) {
    if (key === 'updates' || key === 'startmenu') {
      // Read the same parameters as the export, including inline JSON and older projects.
      try {
        const {params} = B.commands(key,item)[0];
        if (key === 'updates') {
          const drivers = params.ExcludeDriverClass ? 'Drivers except ' + params.ExcludeDriverClass.join(', ')
            : params.DriverClass ? 'Only ' + params.DriverClass.join(', ') + ' drivers'
            : params.IncludeDrivers ? 'Include drivers' : '';
          return [params.ScanOnly ? 'Scan only' : 'Install updates',drivers,params.TimeoutMinutes + ' min'].filter(Boolean).join(' · ');
        }
        const mode = params.ApplyOnce === false ? 'Every sign-in'
          : params.JsonPath && params.ApplyOnce === undefined ? 'Use JSON setting' : 'Apply once';
        if (params.JsonPath) return 'JSON file · ' + mode;
        const count = item.startMode === 'inline' ? C.parseStartJson(item.startInlineJson).length : item.startPins.length;
        return (count ? count + (count===1?' pin':' pins') : 'Empty pin list') + ' · ' + mode;
      } catch { return 'Review configuration'; }
    }
    if (key === 'wifi') return item.wifiMode === 'xml' ? item.wifiPath : item.wifiSSID;
    if (B.definitions[key]?.imageCommand) return item.repositoryIds+' · '+(item.allowRegistryFallback===true?'Registry fallback allowed':'CSP only');
    if (B.isRepository(key)) return C.list(item.repositoryIds).join(', ');
    if (key === 'taskbar') {
      if (Object.hasOwn(item,'taskbarPinMode') && item.taskbarPinMode!=='Initial') return 'Remove and re-add Taskbar';
      const count=item.taskbarPins?.length||0;
      if (!count) return 'Empty pin list';
      return count+' '+(count===1?'pin':'pins')+' · Initial';
    }
    if (key === 'desktop') return [item.startEnabled && 'Start menu', item.taskbarEnabled && 'Taskbar'].filter(Boolean).join(' · ');
    if (key === 'inbox') {
      const count = B.inboxPackages(item).length;
      return `${count} ${count === 1 ? 'package' : 'packages'} · ${item.inboxDiagnose ? 'Inspect' : 'Remove'}`;
    }
    const preset=B.definitions[key]?.preset;
    if(preset){
      const row=item.registry?.[0];
      if(C.registryPresetFor(row)!==preset)return 'Review configuration';
      if(key==='windows-sso')return row.value==='1'?'Auto-accept on':'Auto-accept off';
      if(key==='oobe-updates')return row.value==='1'?'Allowed':'Blocked';
      if(key==='start-recommendations')return row.value==='1'?'Hidden':'Shown';
      return row.value==='1'?'Enabled':'Disabled';
    }
    if(key==='registry')return item.registry.length===1?'1 staging command':item.registry.length+' staging commands';
    if(key==='filesystem'||fileTypes.includes(key)){const count=C.orderedFileOperations(item).length;return count===1?'1 operation':count+' operations';}
    try{
      const commands = B.commands(key, item);
      return commands.length === 1 ? '1 staging command' : commands.length + ' staging commands';
    }catch{return 'Review configuration';}
  }
  function selections(project) {
    const result=[];
    for (const [type,state] of rows(project)) {
      if (type === 'apps') {
        for (const id of C.normalizeRuntimeSelection(state).selected) {
          const app=APPS.find(a=>a.Id===id);
          result.push({key:'builtin:'+id, type:'builtin', id, name:app?.DisplayName || id, detail:'Built-in app', editable:!!app});
        }
        for (const id of state.repoSelected) {
          const app=state.repoItems.find(p=>p.id===id);
          result.push({key:'repo:'+id, type:'repo', id, name:app?.name || id, detail:'Repository app', editable:!!app});
        }
      } else if (B.definitions[type]?.imageCommand) {
        result.push({key:type,type,id:state.repositoryIds,name:title(type),detail:detail(type,state),editable:true});
      } else if (B.isRepository(type)) {
        for (const id of C.list(state.repositoryIds)) {
          result.push({key:type+':'+id, type, id, name:id, detail:B.definitions[type].repositoryType+' package', editable:true});
        }
      } else {
        result.push({key:type, type, name:title(type), detail:detail(type,state), editable:true});
      }
    }
    return result;
  }

  function removeComponent(parts, item) {
    if (B.isRepository(item.type)) {
      const current=parts[item.type];
      const remaining=C.list(current.repositoryIds).filter(id=>id!==item.id);
      if (remaining.length) {
        parts[item.type]={...current,repositoryIds:remaining.join('\n')};
        return;
      }
    }
    delete parts[item.type];
  }
  function imageCatalogWarning(base,rows) {
    if (!C.isLegacyGallery(base)) return '';
    if (!rows.some(row=>row.hasImage||['Wallpaper','LockScreen'].includes(row.type))) return '';
    return 'The selected module version cannot stage fonts, certificates or drivers from a catalog containing wallpaper or lock screen packages. Use a separate catalog without these packages or choose Current in Foundation.';
  }
  function build(project, catalogRows, {targetArchitecture}={}) {
    const base = S.baseState(project.base || {}), apps = project.parts.apps;
    const items = executionRows(project), files = [], issues = [];
    for(const key of fileTypes)if(project.parts[key])issues.push(...B.validate(key,project.parts[key]).map(e=>title(key)+' · '+e.message));
    if(project.parts.filesystem&&fileTypes.some(key=>project.parts[key]))issues.push('Resolve overlapping legacy and split file operations before exporting.');
    if(project.parts.desktop&&(project.parts.startmenu||project.parts.taskbar))issues.push('Resolve overlapping legacy and split desktop settings before exporting.');
    const compact = C.compactDefaults(base);
    const scriptOptions = {compact, windowsPath:base.windowsPath};
    if (!items.length) issues.push('Add a component to your deployment.');
    issues.push(...S.validateBase(base).map(e => e.message));
    if (apps && C.selected(apps, APPS).length && !base.enableBuiltIns) issues.push('Enable built-in apps in Deployment settings.');
    if (!base.enableBuiltIns && items.some(([key]) => key !== 'apps' && !B.isRepository(key))) {
      issues.push('Enable built-in apps in Deployment settings to stage Windows configuration.');
    }
    if (items.some(([key]) => B.isRepository(key)) || (apps && C.repos(apps).length)) {
      if (base.source === 'builtin') issues.push('Enable your repository and set its catalog URL in Deployment settings.');
      else if (apps && C.repos(apps).length && apps.catalog.trim() !== base.catalog.trim()) issues.push('Choose the same catalog URL in Apps and Deployment settings.');
    }
    const blocks = [], commandDescriptors = [], repositoryGroups = new Map(), packageTypes = new Map();
    const unavailable = new Map();
    if (items.some(([key])=>['fonts','certificates','drivers'].includes(key))) {
      const warning = imageCatalogWarning(base,catalogRows);
      if (warning) issues.push(warning);
    }
    for (const row of catalogRows) {
      if (row.blocked || ['error','unchecked','incompatible'].includes(row.status)) {
        for (const id of [row.id, ...(row.aliases || [])]) unavailable.set(id.toLowerCase(), row);
      }
      if (row.status !== 'ready' && !['Wallpaper','LockScreen'].includes(row.type)) continue;
      for (const id of [row.id, ...(row.aliases || [])]) packageTypes.set(id.toLowerCase(), row.type);
    }
    files.push(...C.requiredFiles(base, []));
    for (const [key, state] of items) {
      // Check overlapping targets once, even for projects created without the editor.
      const errors = key === 'apps' ? S.validateApps(state, APPS, targetArchitecture) : B.validate(key, state, key==='registry'?project.parts:undefined);
      issues.push(...errors.map(e => title(key) + ' · ' + e.message));
      if (errors.length) continue;
      const cfg = key === 'apps' ? state : B.state(key, state);
      files.push(...C.requiredFiles(cfg, key === 'apps' ? APPS : []));
      const repositoryIds = key === 'apps' ? state.repoSelected : B.isRepository(key) ? C.list(state.repositoryIds) : [];
      const expectedType = key === 'apps' ? 'App' : B.definitions[key].repositoryType;
      const previousIssueCount = issues.length;
      for (const id of repositoryIds) {
        const blocked = unavailable.get(id.toLowerCase());
        if (blocked) {
          issues.push(title(key)+' · '+id+' is unavailable. '+(blocked.error||'Check the package manifests.'));
          continue;
        }
        if (B.definitions[key]?.imageCommand && !B.imagePackage(key,id,catalogRows)) {
          issues.push(title(key)+' · Select a verified '+expectedType+' package from the connected catalog using its package ID.');
        }
        const normalized = id.toLowerCase(), group = repositoryGroups.get(normalized), actualType = packageTypes.get(normalized);
        if (group && group !== key) issues.push(`${title(key)} · ${id} is also selected under ${title(group)}. Keep it in one category.`);
        repositoryGroups.set(normalized, key);
        if (actualType && actualType !== expectedType) {
          issues.push(`${title(key)} · ${id} has package type ${actualType}. Choose a package of type ${expectedType}.`);
        }
      }
      if (issues.length !== previousIssueCount) continue;
      commandDescriptors.push(...(key === 'apps' ? C.commands(S.appState(state), APPS, 'stage') : B.commands(key, state)));
      const block = key === 'apps' ? S.appCode(state, APPS, 'stage', scriptOptions) : B.generate(key, state, scriptOptions);
      blocks.push((B.definitions[key]?.preset?'':'# ' + title(key) + '\r\n') + block.trimEnd());
    }
    // Only repository apps and scripts can use the optional architecture policy.
    if (!apps?.repoSelected?.length && !project.parts.scripts) base.repositoryArchitectureMismatchAction = 'Fail';
    const configuration = C.deploymentConfiguration(base, compact);
    const requiredParameters = C.requiredModuleParameters([{name:'Set-OSDStageConfiguration',params:configuration}, ...commandDescriptors]);
    const compatibilityIssue = C.moduleCompatibilityIssue(base, requiredParameters);
    if (compatibilityIssue) issues.push(compatibilityIssue);
    if (issues.length) return {issues, files, code:''};
    const script = C.renderDeployment(base, blocks, compact, requiredParameters);
    const needsFilesRoot = files.some(f => !/^[a-z]:\\/i.test(f.path));
    const header = ['# WinPE · after Windows is applied, before the first reboot.', '& {', "$ErrorActionPreference = 'Stop'"];
    if (needsFilesRoot) header.push('$stageFilesRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }');
    return {issues, files, configuration, requiredParameters, code:header.join('\r\n')+'\r\n\r\n'+script+'\r\n}\r\n'};
  }
  return {imageCatalogWarning, types, title, rows, executionRows, normalizeParts, savePart, route, selections, removeComponent, onlineProject, storageProject, appsForBase,
    build: (project, catalogRows = [], options={}) => C.withDeploymentFiles(() => build(onlineProject(project), catalogRows, options))};
})();
