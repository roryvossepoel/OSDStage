/* Readable script layout, built from the existing typed command model.
 * Keep argument values/escaping and module defaults shared with the original generator. */
const WorkspaceCode=(()=>{
  'use strict';
  const C=BuilderCore,S=BuilderScopes,B=BuilderComponents,D=Deployment;
  const NL='\r\n', indent='    ', tick=String.fromCharCode(96);
  function formatCommand(command,windowsPath='',compact=false){
    // Keep annotations outside parameter wrapping and PowerShell continuations.
    const {name,params,dest}=command;
    return C.commandComment(command,indent)+formatInvocation({name,params,dest},windowsPath,compact);
  }
  function formatInvocation(command,windowsPath,compact){
    const original=C.line(command,windowsPath,compact);
    if(!original.includes('\n')&&original.length<=104)return indent+original;
    const fragments=[];
    for(const [key,value] of Object.entries(command.params)){
      const rendered=C.line({name:command.name,params:{[key]:value}},'',compact).slice(command.name.length).trimStart();
      if(!rendered)continue;
      if(Array.isArray(value)&&value.length>1&&rendered.length>78){
        fragments.push('-'+key+' @('+NL+value.map(v=>indent+indent+indent+C.ps(v)).join(','+NL)+NL+indent+indent+')');
      }else fragments.push(rendered);
    }
    const destination=C.line({name:command.name,params:{},dest:command.dest},windowsPath,compact).slice(command.name.length).trimStart();
    if(destination)fragments.push(destination);
    if(!fragments.length)return indent+command.name;
    return indent+command.name+' '+tick+NL+fragments.map((p,i)=>indent+indent+p+(i===fragments.length-1?'':' '+tick)).join(NL);
  }
  function section(output,title,lines){
    if(!lines.length)return;
    // Real empty script lines, not visual spacing. Never modify multiline literal values.
    if(output.length&&output[output.length-1]!=='')output.push('');
    output.push(indent+'# '+title,...lines);
  }
  function build(project,catalogRows=[]){
    if(project.reconnectCatalog)return {issues:['Reconnect your catalog to validate the imported selections.'],code:'',files:[]};
    const result=D.build(project,catalogRows,{targetArchitecture:'x64'});
    if(result.issues.length)return result;
    return C.withDeploymentFiles(()=>{
      const online=D.onlineProject(project), base=S.baseState(online.base||{});
      const compact=C.compactDefaults(base);
      const format=c=>formatCommand(c,base.windowsPath,compact);
      const code=['# OSDStage deployment','# Run in WinPE after Windows has been applied and before the first reboot.','& {',indent+"$ErrorActionPreference = 'Stop'"];
      if(result.files.some(f=>! /^[a-z]:\\/i.test(f.path)))code.push(indent+'$stageFilesRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }');
      const setup=C.deploymentSetup(base).filter(Boolean).map(s=>indent+s);
      section(code,'Prepare PowerShell',setup);
      section(code,'Install and import OSDStage',C.importModule(base,'stage').map(s=>indent+s));
      section(code,'Verify module compatibility',C.moduleCompatibilityChecks(result.requiredParameters).map(s=>indent+s));
      section(code,'Configure OSDStage',[formatCommand({name:'Set-OSDStageConfiguration',params:C.deploymentConfiguration(base,compact)})]);

      // Validate every selected repository package once, before ANY staging command.
      const ids=[],seen=new Set();
      for(const [key,state] of D.rows(online)){
        const names=key==='apps'?state.repoSelected:B.isRepository(key)?C.list(state.repositoryIds):[];
        for(const id of names){const normalized=id.toLowerCase();if(!seen.has(normalized)){seen.add(normalized);ids.push(id);}}
      }
      if(ids.length)section(code,'Validate repository packages',[format({name:'Test-OSDStageRepositoryAvailability',params:{Name:ids,ThrowOnFailure:true},dest:true})]);

      for(const [key,state] of D.executionRows(online)){
        if(key==='apps'){
          const apps=S.appState(state);
          const commands=C.commands(apps,APPS,'stage');
          const builtin=commands.filter(c=>c.name!=='Add-OSDStage');
          const repository=commands.filter(c=>c.name==='Add-OSDStage');
          const lines=[];
          for(const command of builtin){
            if(lines.length)lines.push('');
            lines.push(format(command));
          }
          section(code,'Built-in applications',lines);
          section(code,'Repository applications',repository.map(format));
        }else{
          const cfg=B.state(key,state),lines=[];
          if(key==='wifi'&&C.wifiPasswordPrompt(cfg))lines.push(indent+"$wifiPassword = Read-Host 'Wi-Fi password' -AsSecureString");
          lines.push(...B.commands(key,state).filter(c=>c.name!=='Test-OSDStageRepositoryAvailability').map(format));
          // Each registry shortcut already carries its own single-line heading.
          if(B.definitions[key].preset)code.push('',...lines);
          else section(code,D.title(key),lines);
        }
      }
      section(code,'Validate the staged deployment',[format({name:'Test-OSDStageDeployment',params:{ThrowOnFailure:true},dest:true})]);
      return {...result,code:code.concat('}','').join(NL)};
    });
  }
  return {build,formatCommand};
})();
