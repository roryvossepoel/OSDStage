const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const site = path.resolve(__dirname, '../dist/site');
const origin = 'https://builder.test';

// Serve the actual Pages artifact to Chromium without opening an HTTP port.
async function openBuilder(t) {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:900}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const file = path.resolve(site, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + path.sep)) return route.abort();
    await route.fulfill({path:file});
  });
  await page.goto(origin + '/builder/#/start');
  await page.locator('#base-final').waitFor();
  return {page,errors};
}

async function addComponents(page) {
  const search = page.locator('#workspace-search');
  await page.locator('[data-workspace-category="apps"]').click();
  await search.fill('7-Zip');
  await page.locator('#workspace-items article [data-action="add"]').click();
  await page.locator('#app-dialog[open] #app-save').click();
  await page.locator('#selection-list').getByText('7-Zip',{exact:true}).waitFor();

  const editor = page.locator('#inline-editor[open]');
  for (const [category,key,term,option] of [
    ['presets','AutoAcceptSsoPermission','SSO','input[name="preset-value"][value="1"]'],
    ['settings','WindowsUpdate','Windows Update','[data-field="drivers"]'],
  ]) {
    await page.locator('[data-workspace-category="'+category+'"]').click();
    await search.fill(term);
    await page.locator(`article[data-component-key="Built-in:${key}"] [data-action="add"]`).click();
    await editor.locator(option).check();
    await editor.locator('#commit').click();
    await editor.waitFor({state:'detached'});
  }
}

async function review(page) {
  await page.locator('#review-step').click();
  await page.locator('#review-output').waitFor();
  return page.locator('#review-code').textContent();
}

async function selectProject(page,buffer) {
  const choice = page.waitForEvent('filechooser');
  await page.locator('#open-project').click();
  const picker = await choice;
  assert.equal(await picker.element().getAttribute('id'),'project-file');
  await picker.setFiles({name:'Test.osdstage.json',mimeType:'application/json',buffer});
  await page.locator('#project-dialog[open]').waitFor();
}

test('Deployment Builder downloads editable choices and restores the same script after a reload',async t => {
  const {page,errors} = await openBuilder(t);
  await page.locator('#base-final').selectOption('Reboot');
  await page.locator('#foundation-continue').click();
  await page.locator('#repository-continue').click();
  await addComponents(page);
  const code = await review(page);
  assert.match(code,/-FinalAction 'Reboot'/);
  assert.match(code,/Add-OSDStage7Zip/);
  assert.match(code,/AutoAcceptSsoPermission/);
  assert.match(code,/Add-OSDStageWindowsUpdate -IncludeDrivers/);

  await page.locator('#save-project').click();
  assert.match(await page.locator('#project-dialog').innerText(),/5 MiB/);
  await page.locator('#project-name').fill('Lab deployment');
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#project-confirm').click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(),'Lab-deployment.osdstage.json');
  const bytes = await fs.readFile(await download.path());
  const data = JSON.parse(bytes.toString('utf8'));
  assert.equal(data.format,'OSDStageProject');
  assert.equal(data.schemaVersion,2);
  assert.equal(data.name,'Lab deployment');
  assert.equal(data.foundation.final,'Reboot');
  assert.deepEqual(data.components.map(c=>c.id).sort(),['apps','updates','windows-sso']);
  assert.doesNotMatch(bytes.toString('utf8'),/Add-OSDStage|Install-Module/);

  await page.reload();
  await page.locator('#open-project').waitFor();
  assert.equal(await page.locator('#review-code').textContent(),'');
  await selectProject(page,bytes);
  assert.match(await page.locator('#project-description').textContent(),/Lab deployment/);
  await page.locator('#project-confirm').click();
  await page.locator('#foundation-view').waitFor();
  assert.equal(await page.textContent('#cart-foundation'),'Changes pending');
  assert.equal(await page.locator('#base-final').inputValue(),'Reboot');
  await page.locator('#foundation-continue').click();
  await page.locator('#repository-continue').click();
  assert.equal(await review(page),code);

  // Cancelling a different, valid project must leave the current choices intact.
  const replacement = {...data,name:'Replacement',foundation:{...data.foundation,final:'Shutdown'}};
  await selectProject(page,Buffer.from(JSON.stringify(replacement)));
  assert.match(await page.locator('#project-description').textContent(),/Shutdown/);
  await page.locator('#project-cancel').click();
  for (const [contents,message] of [
    ['{',/valid .*project/i],
    [JSON.stringify({...data,schemaVersion:100}),/newer Builder/i],
  ]) {
    await selectProject(page,Buffer.from(contents));
    assert.match(await page.locator('#project-file-error').textContent(),message);
    assert(await page.locator('#project-confirm').isHidden());
    await page.locator('#project-cancel').click();
  }
  // Re-render the review to catch stale output masking unintended state changes.
  await page.locator('#choose-step').click();
  await page.locator('#workspace-items').waitFor();
  assert.equal(await review(page),code);

  await page.setViewportSize({width:320,height:740});
  await page.locator('#save-project').click();
  assert.equal(await page.locator('#project-name').inputValue(),'Lab deployment');
  for (const selector of ['html','#project-dialog','#project-dialog .dialog-body']) {
    assert(await page.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector+' fits on mobile');
  }
  await page.locator('#project-cancel').click();
  assert.deepEqual(errors,[]);
});

test('Expired runtime stays editable and blocks PowerShell until explicitly replaced or removed',async t => {
  const {page,errors} = await openBuilder(t);
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'));
  const file = await fs.readFile(path.join(__dirname,'fixtures','legacy-runtime.osdstage.json'));
  const attention = page.locator('#project-attention');
  const channel = page.locator('#app-dialog[open] [data-field="appOptions.DotNetStandaloneRuntime.channel"]');
  const edit = attention.getByRole('button',{name:/^Edit\b/});
  const code = page.locator('#review-code');
  const checkOtherChoices = script => {
    assert.match(script,/Add-OSDStage7Zip/);
    assert.match(script,/Add-OSDStageMicrosoft365Apps/);
    assert.match(script,/AutoAcceptSsoPermission/);
    assert.match(script,/Add-OSDStageWindowsUpdate -IncludeDrivers/);
  };
  async function openAndReview() {
    await page.locator('#project-confirm').click();
    await attention.waitFor();
    assert.match(await attention.textContent(),/8\.0/);
    assert.equal(await code.textContent(),'');
    await page.locator('#foundation-continue').click();
    await page.locator('#repository-continue').click();
    await page.locator('#review-step').click();
    await page.locator('#review-view').waitFor();
    assert(await attention.isVisible());
    assert.equal(await code.textContent(),'');
    for (const id of ['copy-script','download-script']) {
      const action = page.locator('#'+id);
      assert(await action.isHidden());
      assert(await action.evaluate(el=>el.onclick===null));
    }
  }

  await page.locator('#base-final').selectOption('Shutdown');
  await page.setViewportSize({width:320,height:740});
  await selectProject(page,file);
  const summary = await page.locator('#project-description').textContent();
  assert.match(summary,/4 ready · 1 requires attention/);
  assert.match(summary,/\.NET Runtime.*8\.0/);
  for (const selector of ['#project-dialog','#project-dialog .dialog-body']) {
    assert(await page.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector+' fits on mobile');
  }
  await page.locator('#project-cancel').click();
  assert.equal(await page.locator('#base-final').inputValue(),'Shutdown');
  assert(await attention.isHidden());
  await selectProject(page,file);
  await page.locator('#project-confirm').click();
  await attention.waitFor();
  assert(await attention.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'attention panel fits on mobile');

  // Saving an unfinished project must retain the old choice, even after cancelling an edit.
  await page.setViewportSize({width:1366,height:900});
  await edit.click();
  assert.equal(await channel.inputValue(),'8.0');
  assert(await page.locator('#app-save').isDisabled());
  await channel.selectOption('10.0');
  await page.locator('#app-cancel').click();
  await page.locator('#save-project').click();
  const downloading = page.waitForEvent('download');
  await page.locator('#project-confirm').click();
  const saved = await fs.readFile(await (await downloading).path());
  const apps = JSON.parse(saved.toString('utf8')).components.find(c=>c.id==='apps').settings;
  assert.equal(apps.appOptions.DotNetStandaloneRuntime.channel,'8.0');

  await selectProject(page,saved);
  await openAndReview();
  await edit.click();
  assert.equal(await channel.inputValue(),'8.0');
  await channel.selectOption('10.0');
  await page.locator('#app-save').click();
  await page.locator('#review-output').waitFor();
  assert(await attention.isHidden());
  assert.match(await code.textContent(),/Add-OSDStageDotNetRuntime/);
  checkOtherChoices(await code.textContent());

  // Reopening the older file must invalidate the script that was just generated.
  await selectProject(page,file);
  await openAndReview();
  await attention.getByRole('button',{name:/^Remove\b/}).click();
  await page.locator('#selection-remove-accept').click();
  await page.locator('#review-output').waitFor();
  assert(await attention.isHidden());
  assert.doesNotMatch(await code.textContent(),/Add-OSDStageDotNetRuntime/);
  checkOtherChoices(await code.textContent());
  assert.deepEqual(errors,[]);
});

const catalogOrigin='https://project-fixture.test';
async function mockCatalog(page){
  const manifest=(Id,PackageType,Architecture,digit)=>({
    SchemaVersion:2,Id,PackageType,Architecture,Version:'1.0',SuccessCodes:[0],
    Payload:{FileName:'Package.zip',Sha256:digit.repeat(64)}
  });
  const packages={
    SampleApp:manifest('SampleApp','App','x64','a'),
    SampleFont:manifest('SampleFont','Font','any','b')
  };
  const requests=[];
  await page.route(catalogOrigin+'/**',route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname);
    const json=url.pathname==='/catalog.json'?{
      SchemaVersion:2,Packages:Object.values(packages).map(({Id,Architecture})=>({
        Id,Architectures:[{Architecture,Manifest:Id+'/manifest.json'}]
      }))
    }:packages[url.pathname.split('/')[1]];
    if(!json||url.pathname.endsWith('.zip'))return route.abort();
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json});
  });
  return {packages,requests};
}

async function loadProjectCatalog(page,bytes){
  if(bytes){
    await selectProject(page,bytes);
    await page.locator('#project-confirm').click();
  }
  await page.locator('#foundation-continue').click();
  await page.locator('#foundation-connect').click();
  await page.locator('#workspace-url').fill(catalogOrigin+'/catalog.json?sig=PRIVATE');
  await page.locator('#workspace-load').click();
}

async function connectCatalog(page,bytes){
  await loadProjectCatalog(page,bytes);
  await page.locator('#workspace-use').click();
  await page.locator('#repository-continue').click();
  await page.locator('#workspace-items').waitFor();
}

async function chooseCatalogItems(page){
  const add=async(category,id,button)=>{
    await page.locator(`[data-workspace-category="${category}"]`).click();
    await page.locator(`[data-component-key="Repository:${id}"] [data-action="add"]`).click();
    await page.locator(button).click();
    await page.locator('#selection-list').getByText(id,{exact:true}).waitFor();
  };
  await add('apps','SampleApp','#app-dialog[open] #app-save');
  await add('fonts','SampleFont','#inline-editor[open] #commit');
  await page.locator('#inline-editor').waitFor({state:'detached'});
}

async function downloadProject(page){
  await page.locator('#save-project').click();
  const downloading=page.waitForEvent('download');
  await page.locator('#project-confirm').click();
  return fs.readFile(await (await downloading).path());
}

test('a project with 251 registry values reopens with all values in order',async t=>{
  const {page,errors}=await openBuilder(t);
  const file=JSON.parse(await fs.readFile(path.join(__dirname,'fixtures','imported-paths.osdstage.json')));
  const registry=Array.from({length:251},(_,i)=>({
    path:'HKLM:\\SOFTWARE\\Example',name:'Value'+i,type:'DWord',view:'Registry64',value:String(i)
  }));
  file.components=[{id:'registry',settings:{registry}}];
  await selectProject(page,Buffer.from(JSON.stringify(file)));
  assert.equal(await page.locator('#project-file-error').textContent(),'');
  await page.locator('#project-confirm').click();
  const saved=await downloadProject(page);
  assert.deepEqual(JSON.parse(saved).components,file.components);
  await page.reload();
  await selectProject(page,saved);
  await page.locator('#project-confirm').click();
  await page.locator('#foundation-continue').click();
  await page.locator('#repository-continue').click();
  const code=await review(page);
  assert.equal(code.match(/\bAdd-OSDStageRegistryValue\b/g)?.length,registry.length);
  assert.match(code,/Value250/);
  assert.deepEqual(errors,[]);
});

test('a catalog version with an architecture label survives save and reconnect unchanged',async t=>{
  const {page,errors}=await openBuilder(t);
  const {packages}=await mockCatalog(page);
  packages.SampleApp.Version='1.0 (x64)';
  await connectCatalog(page);
  await chooseCatalogItems(page);
  const saved=await downloadProject(page);
  assert.equal(JSON.parse(saved).packages.find(p=>p.id==='SampleApp').version,'1.0 (x64)');
  await loadProjectCatalog(page,saved);
  const list=page.locator('#package-review-list');
  await list.locator('[data-comparison="unchanged"]').nth(1).waitFor();
  assert.match(await list.innerText(),/1\.0 \(x64\)/);
  assert.equal(await list.locator('input').count(),0);
  assert.equal(await page.locator('#workspace-use').textContent(),'Done');
  assert.deepEqual(errors,[]);
});

test('reconnecting requires explicit approval for each version or hash change and resets approval on rescan',async t=>{
  const {page,errors}=await openBuilder(t);
  const {packages,requests}=await mockCatalog(page);
  await connectCatalog(page);
  await chooseCatalogItems(page);
  const script=await review(page),bytes=await downloadProject(page);
  const original=JSON.parse(bytes);
  assert.equal(original.schemaVersion,3);
  assert.equal(original.packages.length,2);
  assert.doesNotMatch(bytes.toString(),/PRIVATE|catalog\.json|Package\.zip|manifest\.json/);
  packages.SampleApp.Version='2.0';
  packages.SampleApp.Payload.Sha256='c'.repeat(64);
  packages.SampleFont.Payload.Sha256='d'.repeat(64);
  const list=page.locator('#package-review-list'),use=page.locator('#workspace-use');
  const app=list.locator('[data-comparison="version"]'),font=list.locator('[data-comparison="hash"]');
  await loadProjectCatalog(page,bytes);
  await font.waitFor();
  assert.match(await app.textContent(),/New version.*1\.0.*2\.0/);
  assert.match(await font.textContent(),/Package changed.*unchanged/);
  assert.equal(await page.locator('#review-code').textContent(),'');
  assert(await use.isDisabled());
  await page.setViewportSize({width:320,height:680});
  await font.locator('summary').click();
  assert.deepEqual(await font.locator('code').allTextContents(),['b'.repeat(64),'d'.repeat(64)]);
  for(const selector of ['#workspace-repo-dialog','#workspace-repo-dialog .dialog-body','#package-review-list']){
    assert(await page.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector);
  }
  await app.getByRole('checkbox').check();
  assert(await use.isDisabled());
  await page.locator('#workspace-load').click();
  await page.locator('#package-review-list input:not(:checked)').nth(1).waitFor();
  assert(await use.isDisabled());
  await page.locator('#workspace-cancel').click();
  await page.setViewportSize({width:1366,height:900});
  assert.deepEqual(JSON.parse(await downloadProject(page)).packages,original.packages);
  await page.locator('#repository-continue').click();
  await page.locator('#review-step').click();
  await page.locator('#review-view').waitFor();
  assert(await page.locator('#review-output').isHidden());
  assert.equal(await page.locator('#review-code').textContent(),'');
  await loadProjectCatalog(page,bytes);
  await app.getByRole('checkbox').check();
  await font.getByRole('checkbox').check();
  await use.click();
  await page.locator('#workspace-use:text-is("Done")').click();
  await page.locator('#repository-continue').click();
  await page.locator('#workspace-items').waitFor();
  assert.equal(await review(page),script);
  const updated=await downloadProject(page);
  assert.deepEqual(JSON.parse(updated).packages,[
    {id:'SampleApp',version:'2.0',sha256:'c'.repeat(64)},
    {id:'SampleFont',version:'1.0',sha256:'d'.repeat(64)}
  ]);
  await loadProjectCatalog(page,updated);
  await list.locator('[data-comparison="unchanged"]').nth(1).waitFor();
  assert.equal(await list.locator('input').count(),0);
  assert.equal(await use.textContent(),'Done');
  assert(!requests.some(r=>r.endsWith('.zip')));
  assert.deepEqual(errors,[]);
});

test('missing packages block reconnect and older projects without hashes remain usable',async t=>{
  const {page,errors}=await openBuilder(t);
  const {packages}=await mockCatalog(page);
  const file=JSON.parse(await fs.readFile(path.join(__dirname,'fixtures','package-review','package-review.osdstage.json')));
  const list=page.locator('#package-review-list'),use=page.locator('#workspace-use');
  await loadProjectCatalog(page,Buffer.from(JSON.stringify(file)));
  await list.locator('[data-comparison="missing"]').waitFor();
  assert.match(await list.textContent(),/SampleToolsNot found/);
  assert(await use.isDisabled());
  await page.locator('#workspace-cancel').click();
  assert.deepEqual(JSON.parse(await downloadProject(page)).packages,file.packages);
  await page.locator('[data-selection-key="repo:SampleTools"] [data-remove-item]').click();
  await page.locator('#selection-remove-accept').click();
  const older=JSON.parse(await downloadProject(page));
  assert.equal(older.packages.length,2);
  older.schemaVersion=2;
  delete older.packages;
  packages.SampleFont.Payload.Sha256='d'.repeat(64);
  await loadProjectCatalog(page,Buffer.from(JSON.stringify(older)));
  await list.locator('[data-comparison="unknown"]').nth(1).waitFor();
  assert.equal(await list.locator('input').count(),0);
  await use.click();
  await page.locator('#repository-continue').click();
  await page.locator('#workspace-items').waitFor();
  assert.match(await review(page),/Add-OSDStageFont/);
  assert.equal(JSON.parse(await downloadProject(page)).packages[1].sha256,'d'.repeat(64));
  assert.deepEqual(errors,[]);
});

test('Foundation shows only imported overrides and keeps edits, resets and folder replacements across downloads',async t=>{
  const {page,errors}=await openBuilder(t);
  const panel=page.locator('#imported-settings'),advanced=page.locator('#base-advanced');
  const next=page.locator('#foundation-continue');
  const demo=await fs.readFile(path.join(__dirname,'fixtures','imported-paths.osdstage.json'));
  assert.equal(await advanced.evaluate(el=>el.open),false);
  assert.equal(await panel.isVisible(),false);
  await selectProject(page,demo);
  assert.match(await page.locator('#project-description').innerText(),/Custom\.log/);
  await page.locator('#project-confirm').click();
  assert.equal(await advanced.evaluate(el=>el.open),true);
  assert.equal(await panel.locator('.imported-row').count(),3);
  assert.equal(await next.isEnabled(),true);
  assert.deepEqual(JSON.parse(await downloadProject(page)).foundation,JSON.parse(demo).foundation);

  await panel.locator('[data-edit-path="windowsPath"]').click();
  const drive=page.locator('#base-windowsPath');
  await drive.fill('D:\\Windows');
  assert.equal(await next.isDisabled(),true);
  assert.match(await page.locator('#base-errors').innerText(),/drive root/);
  assert.match(await panel.locator('#issue-windowsPath').innerText(),/drive root/);
  assert.equal(await drive.getAttribute('aria-invalid'),'true');
  await drive.fill('E:\\');
  await drive.press('Enter');
  assert.equal(await next.isEnabled(),true);
  await panel.locator('[data-edit-path="resultPath"]').click();
  await page.locator('#base-resultPath').fill('C:\\Results\\New.json');
  await panel.locator('[data-edit-path="resultPath"]').click();
  await page.locator('#base-logDirectory').fill('C:\\Logs');
  await page.locator('#base-logDirectory').fill('');
  assert.equal(await panel.locator('.imported-row').count(),2);
  const saved=await downloadProject(page),{foundation}=JSON.parse(saved);
  assert.equal(foundation.windowsPath,'E:\\');
  assert.equal(foundation.resultPath,'C:\\Results\\New.json');
  assert.equal(foundation.logPath,'');
  assert.equal(foundation.logDirectory,'');
  await selectProject(page,saved);
  await page.locator('#project-confirm').click();
  await next.click();
  await page.locator('#repository-continue').click();
  const code=await review(page);
  assert(code.includes("-WindowsPath 'E:\\'"));
  assert(code.includes("-ResultPath 'C:\\Results\\New.json'"));
  assert.doesNotMatch(code,/-LogPath|Custom\.log/);

  await selectProject(page,demo);
  await page.locator('#project-confirm').click();
  await page.setViewportSize({width:320,height:680});
  await panel.locator('[data-edit-path="logPath"]').click();
  await page.locator('#base-logPath').fill('C:\\Lab\\Runtime.log');
  await panel.locator('[data-edit-path="windowsPath"]').click();
  assert.equal(await page.locator('#base-logDirectory').inputValue(),'C:\\Lab');
  await page.locator('#base-logDirectory').fill('');
  await panel.locator('[data-reset-path="windowsPath"]').click();
  await panel.locator('[data-edit-path="resultPath"]').click();
  assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.locator('#base-resultPath').fill('C:\\Results\\Latest.json');
  await panel.locator('[data-edit-path="resultPath"]').click();
  assert.equal(await panel.isVisible(),false);
  assert.equal(await page.locator('#base-resultDirectory').inputValue(),'C:\\Results');
  await page.locator('#base-resultDirectory').fill('');
  const cleared=await downloadProject(page);
  for(const key of ['windowsPath','logPath','resultPath','logDirectory','resultDirectory']){
    assert.equal(JSON.parse(cleared).foundation[key],'');
  }
  await selectProject(page,cleared);
  await page.locator('#project-confirm').click();
  assert.equal(await advanced.evaluate(el=>el.open),false);
  assert.equal(await panel.isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('invalid imported paths remain visible for repair, with text displayed literally',async t=>{
  const {page,errors}=await openBuilder(t);
  const file=JSON.parse(await fs.readFile(path.join(__dirname,'fixtures','imported-paths.osdstage.json')));
  file.foundation.windowsPath='D:\\Windows';
  file.foundation.logPath='C:\\Logs\\<b>invalid</b>.log';
  file.foundation.resultPath='C:\\Data\\Latest.json';
  await selectProject(page,Buffer.from(JSON.stringify(file)));
  assert.match(await page.locator('#project-description').innerText(),/Correct the paths/);
  await page.locator('#project-confirm').click();
  const panel=page.locator('#imported-settings');
  assert.match(await panel.innerText(),/<b>invalid<\/b>/);
  assert.equal(await panel.locator('b').count(),0);
  assert.equal(await page.locator('#base-resultDirectory').inputValue(),'C:\\Data');
  const next=page.locator('#foundation-continue');
  assert.equal(await next.isDisabled(),true);
  for(const key of ['logPath','windowsPath'])await panel.locator('[data-reset-path="'+key+'"]').click();
  assert.equal(await next.isEnabled(),true);
  assert.equal(await panel.isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('Content sources saves the architecture choice and configures it before repository preflight',async t=>{
  const {page,errors}=await openBuilder(t);
  await mockCatalog(page);
  const action=page.locator('#repository-architecture-action');
  await loadProjectCatalog(page);
  assert.equal(await action.isVisible(),false);
  await page.locator('#workspace-use').click();
  assert.equal(await action.inputValue(),'Fail');
  await action.selectOption('Skip');
  const hint=page.locator('#repository-architecture-preview');
  assert.equal(await hint.isVisible(),true);
  await hint.getByRole('link',{name:'Foundation'}).click();
  await page.locator('#base-moduleSource').selectOption('local');
  await page.locator('#base-modulePath').fill('Files\\OSDStage\\OSDStage.psd1');
  await page.locator('#foundation-continue').click();
  await action.waitFor();
  assert.equal(await action.inputValue(),'Skip');
  assert.equal(await hint.isVisible(),false);
  await page.locator('#repository-continue').click();
  await chooseCatalogItems(page);
  const saved=await downloadProject(page);
  assert.equal(JSON.parse(saved).foundation.repositoryArchitectureMismatchAction,'Skip');
  await loadProjectCatalog(page,saved);
  await page.locator('#workspace-use').click();
  assert.equal(await action.inputValue(),'Skip');
  await page.locator('#repository-continue').click();
  const code=await review(page);
  const setting=code.indexOf("-RepositoryArchitectureMismatchAction 'Skip'");
  assert(setting>=0&&setting<code.indexOf('Test-OSDStageRepositoryAvailability'));
  assert.match(code,/SampleApp/);
  assert.match(code,/SampleFont/);
  assert.doesNotMatch(code,/Install-Module/);
  assert.deepEqual(errors,[]);
});
