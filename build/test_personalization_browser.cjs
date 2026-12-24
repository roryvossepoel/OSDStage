const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'../dist/site');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const server=http.createServer(async(req,res)=>{
  try{
    let name=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!name.startsWith(root+path.sep)&&name!==root)throw Error('Bad path');
    if((await fs.stat(name)).isDirectory())name=path.join(name,'index.html');
    res.setHeader('Content-Type',mime[path.extname(name)]||'application/octet-stream');
    res.end(await fs.readFile(name));
  }catch{res.statusCode=404;res.end('Not found');}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.OSDSTAGE_CHROMIUM||undefined});
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    const errors=[],archiveRequests=[];
    page.on('pageerror',e=>errors.push(e.message));
    const hash='a'.repeat(64), origin='https://workspace-fixture.test';
    page.setDefaultTimeout(5000);
    const images={BrandA:'Wallpaper',BrandB:'Wallpaper',BlueLock:'LockScreen'};
    const catalog={SchemaVersion:2,Packages:Object.keys(images).map(Id=>({Id,Architectures:[{Architecture:'any',Manifest:Id+'/manifest.json'}]}))};
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname==='127.0.0.1')return route.continue();
      if(url.origin!==origin)return route.abort();
      if(url.pathname.endsWith('.zip')){archiveRequests.push(url.href);return route.abort();}
      const Id=url.pathname.split('/')[1];
      if(['/mixed.json','/Broken/x64','/Broken/arm64','/ValidFont/any'].includes(url.pathname)){
        const architecture=url.pathname.split('/')[2];
        const fixture=url.pathname==='/mixed.json'?{SchemaVersion:2,Packages:[
          catalog.Packages[0],
          {Id:'Broken',Architectures:['x64','arm64'].map(Architecture=>({Architecture,Manifest:'Broken/'+Architecture}))},
          {Id:'ValidFont',Architectures:[{Architecture:'any',Manifest:'ValidFont/any'}]}
        ]}:{SchemaVersion:2,Id:architecture==='arm64'?'Mismatch':Id,Architecture:architecture,Version:'1.0',PackageType:'Font',SuccessCodes:[0],Payload:{FileName:'Package.zip',Sha256:hash}};
        return route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(fixture)});
      }
      const body=url.pathname==='/catalog.json'?catalog:{SchemaVersion:2,Id,Architecture:'any',Version:'1.0',PackageType:images[Id],SuccessCodes:[0],Payload:{FileName:'Package.zip',Sha256:hash}};
      await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(body)});
    });
    const field=s=>page.locator(s);
    const card=id=>field('[data-component-key="Repository:'+id+'"] [data-component]');
    const editor=field('#inline-editor[open]'), fallback=editor.locator('[data-field="allowRegistryFallback"]');
    const choose=editor.locator('[data-field="repositoryIds"]');
    const save=async()=>{
      await editor.locator('#commit').click();
      await editor.waitFor({state:'hidden'});
    };
    const connect=async()=>{
      await field('#foundation-connect').click();
      await field('#workspace-url').fill(origin+'/catalog.json');
      await field('#workspace-load').click();
      await field('#workspace-use').click();
      await field('#repository-continue').click();
      await field('[data-workspace-category="settings"]').click();
    };
    await page.goto('http://127.0.0.1:'+server.address().port+'/workspace-preview/#/browse');
    const packageIds={StartMenu:'DesktopSettings',Taskbar:'DesktopSettings',Files:'FileSystem',Folders:'FileSystem',ExtendPath:'EnvironmentVariables',DotNetStandaloneRuntime:'DotNetRuntime',DotNetDesktopRuntime:'DotNetRuntime'};
    for(const [id,expected] of Object.entries(packageIds)){
      const meta=field('[data-component-key="Built-in:'+id+'"] .workspace-component-meta');
      assert.equal(await meta.getByText('Package ID',{exact:true}).evaluate(el=>el.nextElementSibling.textContent),expected,id);
    }
    await page.goto('http://127.0.0.1:'+server.address().port+'/workspace-preview/#/start');
    await field('#base-version-choice').selectOption('specific');
    await field('#base-moduleVersion').fill('1.0.0');
    await field('#foundation-continue').click();
    await field('#foundation-connect').click();
    await field('#workspace-url').fill(origin+'/mixed.json');
    await field('#workspace-load').click();
    await field('#workspace-use').click();
    assert.match(await field('#workspace-integrity-copy').textContent(),/selected module version cannot stage.*separate catalog/);
    await field('#workspace-use').click();
    assert.match(await field('#foundation-repository-detail').textContent(),/selected module version cannot stage/);
    await field('#repository-continue').click();
    await field('[data-workspace-category="fonts"]').click();
    assert(await card('Broken').isDisabled());
    assert.match(await field('[data-component-key="Repository:Broken"] p').first().textContent(),/ARM64/);
    assert(await card('ValidFont').isEnabled());
    await card('ValidFont').click();
    await save();
    await field('#review-step').click();
    await field('#review-help li').first().waitFor({state:'visible'});
    assert.match(await field('#review-help').textContent(),/selected module version cannot stage.*separate catalog/);
    assert(await field('#review-output').isHidden());
    await field('#start-step').click();
    await field('#base-version-choice').selectOption('current');
    await field('#foundation-continue').click();
    await field('#foundation-repository-detail').waitFor({state:'visible'});
    assert.doesNotMatch(await field('#foundation-repository-detail').textContent(),/selected module version cannot stage/);
    await field('#review-step').click();
    await field('#review-output').waitFor({state:'visible'});
    assert.match(await field('#review-code').textContent(),/Add-OSDStageFont[\s\S]*ValidFont/);
    await page.reload();
    await field('#start-step').click();
    await field('#base-version-choice').selectOption('specific');
    const quickStart=await fs.readFile(path.resolve(__dirname,'../dist/site/get-started.html'),'utf8');
    const releaseVersion=quickStart.match(/<span>OSDStage (\d+(?:\.\d+){2,3})<\/span>/)[1];
    assert.equal(await field('#base-moduleVersion').inputValue(),releaseVersion);
    assert.equal(await field('#base-moduleVersion').getAttribute('placeholder'),releaseVersion);
    await field('#foundation-continue').click();
    await connect();
    await card('BrandA').click();
    assert.equal(await choose.inputValue(),'BrandA');
    assert.deepEqual(await choose.locator('option').allTextContents(),['Choose a package','BrandA','BrandB']);
    assert.equal(await fallback.isChecked(),false);
    await fallback.check();
    await choose.selectOption('BrandB');
    assert.equal(await fallback.isChecked(),false);
    await fallback.check();
    await save();
    await card('BlueLock').click();
    assert.equal(await choose.inputValue(),'BlueLock');
    assert.equal(await fallback.isChecked(),false);
    await save();
    await field('#review-step').click();
    await field('#review-output').waitFor({state:'visible'});
    const code=(await field('#review-code').textContent()).replace(/\x60\r?\n\s*/g,'');
    assert(code.includes(`Install-Module OSDStage -Repository PSGallery -RequiredVersion '${releaseVersion}'`));
    assert.doesNotMatch(code,/-AllowPrerelease/);
    assert.match(code,/Add-OSDStageWallpaper -PackageId 'BrandB' -AllowRegistryFallback/);
    assert.match(code,/Add-OSDStageLockScreen -PackageId 'BlueLock'/);
    assert.doesNotMatch(code,/Add-OSDStageLockScreen -PackageId 'BlueLock' -AllowRegistryFallback/);
    await field('#choose-step').click();
    await card('BrandA').click();
    assert.equal(await fallback.isChecked(),false);
    await editor.locator('[data-cancel]').click();
    await field('#repository-step').click();
    await field('#foundation-connect').click();
    await field('#workspace-disconnect-accept').click();
    await connect();
    await card('BrandB').click();
    assert.equal(await fallback.isChecked(),false);
    assert.deepEqual(archiveRequests,[]);
    assert.deepEqual(errors,[]);
    console.log('Image package selection, separate consent and reset checks passed.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
