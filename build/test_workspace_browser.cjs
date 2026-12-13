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
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    const errors=[],archiveRequests=[];
    page.on('pageerror',e=>errors.push(e.message));
    const hash='a'.repeat(64), origin='https://workspace-fixture.test';
    const catalog={SchemaVersion:2,Packages:[{Id:'FixtureApp',Architectures:[{Architecture:'x64',Manifest:'x64/manifest.json'},{Architecture:'arm64',Manifest:'arm64/manifest.json'}]},{Id:'FixtureFont',Architectures:[{Architecture:'any',Manifest:'font/manifest.json'}]}]};
    await page.route(origin+'/**',async route=>{
      const url=route.request().url(),head=route.request().method()==='HEAD';
      const headers={'access-control-allow-origin':'*'};
      if(url.endsWith('.zip')||head){archiveRequests.push(url);return route.abort();}
      const body=url.endsWith('catalog.json')?catalog:{SchemaVersion:2,Id:url.includes('/font/')?'FixtureFont':'FixtureApp',Architecture:url.includes('/arm64/')?'arm64':url.includes('/font/')?'any':'x64',Version:'1.0',PackageType:url.includes('/font/')?'Font':'App',SuccessCodes:[0],Payload:{FileName:'Package.zip',Sha256:hash}};
      await route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(body)});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/workspace-preview/');
    await page.locator('#workspace-landing').waitFor({state:'visible'});
    assert.equal(await page.locator('#workspace-url').isVisible(),false);
    // The landing page uses the actual Guides page shell, not approximated font sizes.
    const guides=await browser.newPage({viewport:{width:1366,height:900}});
    await guides.goto('http://127.0.0.1:'+server.address().port+'/guides.html');
    const pageStyle=async p=>p.evaluate(()=>{
      const measure=selector=>{
        const el=document.querySelector(selector),s=getComputedStyle(el),b=el.getBoundingClientRect();
        return {x:b.x,width:b.width,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,letterSpacing:s.letterSpacing,lineHeight:s.lineHeight,padding:s.padding,margin:s.margin,color:s.color};
      };
      return {main:measure('main'),intro:measure('.page-intro'),eyebrow:measure('.page-intro .eyebrow:not([hidden])'),title:measure('.page-intro h1'),lead:measure('.page-intro .lead'),callout:measure('.report-callout'),calloutTitle:measure('.report-callout h2')};
    });
    const [landingStyle,guideStyle]=await Promise.all([pageStyle(page),pageStyle(guides)]);
    for(const key of ['main','intro','eyebrow','title','lead','callout','calloutTitle']){
      for(const field of ['x','width','font','size','weight','letterSpacing','lineHeight','padding','color']){
        assert.equal(landingStyle[key][field],guideStyle[key][field],key+' '+field);
      }
    }
    // The preview must use the same light and dark background as Guides,
    // with an explicit theme preference overriding the system preference.
    const themePage=await browser.newPage({viewport:{width:1366,height:900}});
    await themePage.goto('http://127.0.0.1:'+server.address().port+'/workspace-preview/#/start');
    await themePage.locator('#foundation-view').waitFor({state:'visible'});
    const background=p=>p.evaluate(()=>{
      const body=getComputedStyle(document.body),main=getComputedStyle(document.querySelector('main'));
      return {image:body.backgroundImage,color:body.backgroundColor,mainColor:main.backgroundColor,mainImage:main.backgroundImage};
    });
    for(const [preference,scheme] of [['light','dark'],['dark','light'],['system','light'],['system','dark']]){
      await Promise.all([themePage,guides].map(async p=>{
        await p.emulateMedia({colorScheme:scheme});
        await p.locator('[data-theme-mode="'+preference+'"]').evaluate(el=>el.click());
      }));
      const expected=await background(guides),actual=await background(themePage);
      const effective=preference==='system'?scheme:preference;
      assert.equal(actual.image,expected.image,preference+'/'+scheme+' background gradient');
      assert.equal(actual.color,expected.color,preference+'/'+scheme+' background color');
      assert.equal(actual.color,effective==='dark'?'rgb(16, 27, 32)':'rgb(255, 255, 255)');
      assert.equal((actual.image.match(/radial-gradient/g)||[]).length,2);
      assert.equal(actual.mainColor,'rgba(0, 0, 0, 0)','Main must not cover the background');
      assert.equal(actual.mainImage,'none');
      const fieldColor=await themePage.locator('#base-moduleSource').evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(fieldColor,actual.color,'Form controls retain a solid theme surface');
    }
    await themePage.close();
    await guides.close();
    // All public content shells use the homepage's exact horizontal geometry.
    const reference=await browser.newPage();
    const compare=await browser.newPage();
    const baseAddress='http://127.0.0.1:'+server.address().port+'/';
    const bounds=async p=>p.evaluate(()=>{
      const inset=selector=>{
        const el=document.querySelector(selector),s=getComputedStyle(el),b=el.getBoundingClientRect();
        return [b.left+parseFloat(s.paddingLeft),b.right-parseFloat(s.paddingRight)];
      };
      return {main:inset('main'),nav:inset('.nav-wrap'),footer:inset('.footer-main'),width:innerWidth,scrollWidth:document.documentElement.scrollWidth};
    });
    for(const width of [1366,768,390]){
      await reference.setViewportSize({width,height:900});
      await compare.setViewportSize({width,height:900});
      await reference.goto(baseAddress+'index.html');
      const expected=await bounds(reference);
      for(const path of ['get-started.html','guides.html','faq.html','report.html','catalog/index.html','workspace-preview/']){
        await compare.goto(baseAddress+path);
        const actual=await bounds(compare);
        for(const section of ['main','nav','footer']){
          for(let side=0;side<2;side++)assert(Math.abs(actual[section][side]-expected.main[side])<1,path+' '+width+' '+section+' '+JSON.stringify({expected,actual}));
        }
        // Verify expanded page panels use the content width, not the retired 960px cap.
        const panel=await compare.evaluate(()=>{
          const el=document.querySelector('.workspace-landing,.guide-list,.faq-list,.steps,.report-showcase,.catalog-page .toolbar');
          if(!el)return null;
          const b=el.getBoundingClientRect(),m=document.querySelector('main').getBoundingClientRect(),s=getComputedStyle(document.querySelector('main'));
          return {left:b.left,right:b.right,expectedLeft:m.left+parseFloat(s.paddingLeft),expectedRight:m.right-parseFloat(s.paddingRight)};
        });
        if(panel)assert(Math.abs(panel.left-panel.expectedLeft)<1&&Math.abs(panel.right-panel.expectedRight)<1,path+' '+width+' panel '+JSON.stringify(panel));
        assert(actual.scrollWidth<=actual.width+1,path+' '+width+' horizontal overflow');
      }
    }
    await reference.close();await compare.close();
    const cardLayout=await page.locator('.workspace-choice').evaluateAll(nodes=>nodes.map(el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};}));
    assert.equal(cardLayout.length,2);
    // Keep the full card clickable and its icon aligned with the top of the title.
    const spacing=await page.locator('.workspace-choice').evaluateAll(nodes=>nodes.map(el=>{
      const card=el.getBoundingClientRect(),icon=el.querySelector('.choice-icon').getBoundingClientRect();
      const title=el.querySelector('h3').getBoundingClientRect(),copy=el.querySelector('.choice-copy').getBoundingClientRect();
      const s=getComputedStyle(el);
      return {iconTop:icon.top,titleTop:title.top,iconLeft:icon.left,cardLeft:card.left,titleLeft:title.left,iconRight:icon.right,padding:parseFloat(s.paddingTop),bottom:card.bottom-Math.max(copy.bottom,icon.bottom),minHeight:s.minHeight,lineHeight:parseFloat(getComputedStyle(el.querySelector('p')).lineHeight)};
    }));
    for(const s of spacing){
      assert(Math.abs(s.iconTop-s.titleTop)<1,'Icon not top-aligned '+JSON.stringify(s));
      assert(Math.abs(s.iconLeft-s.cardLeft-29)<1,'Left padding changed '+JSON.stringify(s));
      assert(s.titleLeft>s.iconRight,'Text must be beside the icon');
      assert.equal(s.padding,28);
      assert.equal(s.minHeight,'auto');
      assert(s.bottom<=s.padding+s.lineHeight+2,'Excess bottom space '+JSON.stringify(s));
    }
    const calloutSpacing=await page.locator('#workspace-landing .report-callout').evaluate(el=>{
      const p=el.lastElementChild,s=getComputedStyle(el);
      return {bottom:el.getBoundingClientRect().bottom-p.getBoundingClientRect().bottom,padding:parseFloat(s.paddingBottom),margin:parseFloat(getComputedStyle(p).marginBottom)};
    });
    assert.equal(calloutSpacing.margin,0);
    assert(Math.abs(calloutSpacing.bottom-calloutSpacing.padding-1)<1.1);
    assert.equal(await page.locator('#workspace-landing .report-callout .eyebrow').textContent(),'Your deployment. Your choices.');
    assert.equal(await page.locator('#landing-title').textContent(),'Ready before OOBE.');
    assert.equal(await page.locator('#workspace-landing').getByText('What would you like to do?',{exact:true}).count(),0);
    const calloutBounds=await page.locator('#workspace-landing .report-callout').boundingBox();
    assert(Math.abs(cardLayout[0].x-calloutBounds.x)<1);
    assert(Math.abs(cardLayout[1].x+cardLayout[1].width-calloutBounds.x-calloutBounds.width)<1);
    assert.equal(cardLayout[0].y,cardLayout[1].y);assert.equal(cardLayout[0].width,cardLayout[1].width);assert.equal(cardLayout[0].height,cardLayout[1].height);
    assert(cardLayout[0].x+cardLayout[0].width<cardLayout[1].x);
    assert.equal(await page.locator('.workspace-choice .choice-arrow,.workspace-choice .link-indicator').count(),0);
    await page.setViewportSize({width:1366,height:1450});
    const footer=await page.locator('.site-footer').evaluate(el=>({bottom:el.getBoundingClientRect().bottom,height:innerHeight}));
    assert(Math.abs(footer.bottom-footer.height)<2,JSON.stringify(footer));
    await page.setViewportSize({width:390,height:844});
    const mobile=await page.locator('.workspace-choice').evaluateAll(nodes=>nodes.map(el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};}));
    assert.equal(mobile[0].x,mobile[1].x);assert(mobile[1].y>=mobile[0].y+mobile[0].height);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile landing overflows horizontally');
    await page.setViewportSize({width:1366,height:900});
    await page.locator('#workspace-landing a[href="#/browse"]').click();
    await page.locator('#workspace-items .workspace-card').first().waitFor();
    assert.equal(await page.locator('#project-aside').isVisible(),false);
    assert.equal(await page.locator('#workspace-items button[data-component]').count(),0);
    await page.locator('#browse-create').focus();
    await page.keyboard.press('Enter');
    await page.locator('#foundation-view').waitFor({state:'visible'});
    assert.equal(await page.locator('#foundation-title').evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('#foundation-title').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    assert.equal(await page.locator('#foundation-view').evaluate(el=>document.activeElement===el),false);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#base-moduleSource').evaluate(el=>document.activeElement===el),true);
    assert.notEqual(await page.locator('#base-moduleSource').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    assert.equal(await page.locator('#base-version-choice option[value="current"]').textContent(),'Current');
    assert.equal(await page.locator('#base-final option[value="None"]').textContent(),'None');
    assert.match(await page.locator('#help-version-choice').textContent(),/latest stable Gallery release/);
    assert.match(await page.locator('#help-final').textContent(),/None \(default\) leaves the session running/);
    assert.equal(await page.locator('#project-aside').isVisible(),true);
    assert.equal(await page.locator('#base-moduleSource').isVisible(),true);
    assert.equal(await page.locator('#base-enableBuiltIns').count(),0);
    assert.equal(await page.locator('#base-advanced').getAttribute('open'),null);
    const advancedBorders=()=>page.locator('#base-advanced').evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderBottomWidth];});
    assert.deepEqual(await advancedBorders(),['0px','0px']);
    await page.locator('#base-advanced summary').click();
    assert.equal(await page.locator('#base-advanced').getAttribute('open'),'');
    assert.deepEqual(await advancedBorders(),['0px','0px']);
    await page.locator('#base-advanced summary').click();
    assert.equal(await page.locator('#base-advanced').getAttribute('open'),null);
    assert.equal(await page.locator('#workspace-page-title').textContent(),'Create a deployment');
    assert.equal(await page.locator('#workspace-deployment-eyebrow').isVisible(),true);
    assert.equal(await page.locator('#cart-foundation').textContent(),'Default settings');
    const wizardStyle=await pageStyle(page);
    for(const key of ['main','intro','eyebrow','title']){
      for(const field of ['x','width','font','size','weight','letterSpacing','lineHeight','padding','color']){
        assert.equal(wizardStyle[key][field],landingStyle[key][field],'Wizard typography '+key+' '+field);
      }
    }
    const stepNumbers=await page.locator('#workspace-steps a > span').evaluateAll(nodes=>nodes.map(el=>{
      const s=getComputedStyle(el),b=el.getBoundingClientRect();
      return {number:el.textContent.trim(),width:b.width,height:b.height,lineHeight:parseFloat(s.lineHeight),fontSize:parseFloat(s.fontSize),align:s.alignItems,justify:s.justifyItems,padding:s.padding};
    }));
    assert.deepEqual(stepNumbers.map(n=>n.number),['1','2','3','4']);
    assert(stepNumbers.every(n=>Math.abs(n.width-n.height)<0.5&&n.lineHeight===n.fontSize&&n.align==='center'&&n.justify==='center'&&n.padding==='0px'),JSON.stringify(stepNumbers));
    await page.locator('#repository-step').hover();
    assert.equal(await page.locator('#repository-step').evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
    const overview=await page.locator('.workspace-overview-link').boundingBox(),steps=await page.locator('#workspace-steps').boundingBox();
    assert(overview.x>=steps.x+steps.width,'Overview link must be separate from steps');
    assert.equal(await page.locator('#project-summary').evaluate(el=>getComputedStyle(el).backgroundImage.startsWith('linear-gradient')),true);
    assert.equal(await page.locator('#foundation-view .workspace-next').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
    const source=await page.locator('#base-moduleSource').boundingBox(),version=await page.locator('#base-version-choice').boundingBox(),final=await page.locator('#base-final').boundingBox();
    assert(Math.abs(source.y-version.y)<1);
    assert(source.x+source.width<version.x);
    assert(Math.abs(final.width-(version.x+version.width-source.x))<1);
    const helpVersion=page.getByRole('button',{name:'Help: Module version',exact:true});
    const helpFinal=page.getByRole('button',{name:'Help: Final action',exact:true});
    const versionPopup=page.locator('#help-version-choice'),finalPopup=page.locator('#help-final');
    const beforeHelp=await page.locator('#base-final').boundingBox();
    const opened=id=>page.locator(id+'[data-positioned="true"]:popover-open').waitFor({state:'visible'});
    await helpVersion.click();
    await opened('#help-version-choice');
    assert.equal(await helpVersion.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await page.locator('#base-final').boundingBox(),beforeHelp,'Opening help shifts the form');
    await helpFinal.click();
    await opened('#help-final');
    assert.equal(await versionPopup.isVisible(),false);
    assert.equal(await helpVersion.getAttribute('aria-expanded'),'false');
    await page.keyboard.press('Escape');
    assert.equal(await finalPopup.isVisible(),false);
    assert.equal(await helpFinal.getAttribute('aria-expanded'),'false');
    assert.equal(await helpFinal.evaluate(el=>document.activeElement===el),true);
    await helpVersion.focus();
    await page.keyboard.press('Enter');
    await opened('#help-version-choice');
    // Click a field below the overlay to exercise native light dismissal.
    await page.locator('#base-final').click();
    assert.equal(await versionPopup.isVisible(),false);
    await page.keyboard.press('Escape');
    await helpVersion.click();
    await opened('#help-version-choice');
    await helpVersion.click();
    assert.equal(await versionPopup.isVisible(),false);
    // Keep the summary clean; the recommendation is visible only after expanding.
    const advanced=page.locator('#base-advanced'),intro=page.locator('#advanced-intro');
    assert.equal(await advanced.locator('summary').textContent(),'Advanced settings');
    assert.equal(await intro.isVisible(),false);
    await advanced.locator('summary').click();
    assert.equal(await intro.isVisible(),true);
    assert.equal(await intro.textContent(),'The default settings are recommended for most deployments. Only change these values if your deployment requires it.');
    assert.equal(await advanced.locator('.default-tag,#advanced-status').count(),0);
    assert.equal(await page.locator('#base-cleanup option[value="OnSuccess"]').textContent(),'Clean up');
    assert.equal(await page.locator('#base-cleanup').inputValue(),'OnSuccess');
    const awake=page.locator('#base-preventSleep');
    assert.equal(await awake.isChecked(),true);
    assert.equal(await advanced.locator('label[for="base-preventSleep"]').evaluate(el=>getComputedStyle(el).fontSize),'16px');
    await awake.uncheck();
    assert.equal(await awake.isChecked(),false);
    await awake.check();
    const cleanupHelp=page.getByRole('button',{name:'Help: Staged files after success',exact:true});
    await cleanupHelp.click();
    await opened('#help-cleanup');
    assert((await page.locator('#help-cleanup').textContent()).includes('%SystemRoot%\\Temp\\OSDStage'));
    assert.equal(await page.locator('#help-cleanup').getByRole('link',{name:/View cleanup policy/}).getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#cleanup-policy');
    assert.equal(await cleanupHelp.locator('svg').evaluate(el=>getComputedStyle(el).width),'22px');
    assert.equal(await page.locator('#help-cleanup').evaluate(el=>Math.round(el.getBoundingClientRect().width)),360);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Help: Keep the device awake',exact:true}).click();
    await opened('#help-preventSleep');
    assert.equal(await awake.isChecked(),true,'Opening help must not change the checkbox');
    assert.match(await page.locator('#help-preventSleep').textContent(),/automatic idle sleep/);
    assert.equal(await page.locator('#help-preventSleep').getByRole('link',{name:/View sleep prevention/}).getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/blob/main/docs/runtime.md#automatic-sleep-prevention');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#help-preventSleep').isVisible(),false);
    await page.getByRole('button',{name:'Help: USB cache volume label',exact:true}).click();
    const cacheHelp=page.locator('#help-cache');
    await opened('#help-cache');
    const cacheLink=cacheHelp.getByRole('link',{name:/How caching works/});
    assert.equal(await cacheLink.getAttribute('href'),'../guides.html#cache');
    await page.keyboard.press('Tab');
    assert.equal(await cacheLink.evaluate(el=>document.activeElement===el),true);
    await page.keyboard.press('Escape');
    assert.equal(await cacheHelp.isVisible(),false);
    await page.locator('#base-advanced summary').click();
    assert.equal(await intro.isVisible(),false);
    await page.locator('#base-version-choice').selectOption('specific');
    const exact=page.locator('#base-moduleVersion');
    assert.equal(await exact.isVisible(),true);
    await exact.fill('not-a-version');
    assert.equal(await page.locator('#foundation-continue').isDisabled(),true);
    await exact.fill('1.0.0');
    assert.equal(await page.locator('#foundation-continue').isEnabled(),true);
    // Opening advanced help and focusing the version input can scroll the page.
    // Compare current positions in the same frame, not earlier viewport coordinates.
    const versionFields=await page.evaluate(()=>{
      const rect=id=>{const b=document.getElementById(id).getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      return {choice:rect('base-version-choice'),exact:rect('base-moduleVersion')};
    });
    const {choice:currentVersion,exact:exactBounds}=versionFields;
    assert(Math.abs(exactBounds.x-currentVersion.x)<1&&Math.abs(exactBounds.width-currentVersion.width)<1&&exactBounds.y>currentVersion.y+currentVersion.height,JSON.stringify(versionFields));
    await page.setViewportSize({width:390,height:844});
    // Measure the related fields in a single frame: a focused input can cause
    // asynchronous viewport scrolling after resize.
    await page.waitForFunction(()=>matchMedia('(max-width:680px)').matches&&getComputedStyle(document.querySelector('.base-source-grid')).display==='block');
    const mobileFields=await page.evaluate(()=>{
      const rect=id=>{const b=document.getElementById(id).getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      return {source:rect('base-moduleSource'),version:rect('base-version-choice'),exact:rect('base-moduleVersion')};
    });
    const {source:mobileSource,version:mobileVersion,exact:mobileExact}=mobileFields;
    assert(Math.abs(mobileSource.x-mobileVersion.x)<1&&mobileVersion.y>=mobileSource.y+mobileSource.height,JSON.stringify(mobileFields));
    assert(Math.abs(mobileExact.width-mobileVersion.width)<1,JSON.stringify(mobileFields));
    await helpVersion.click();
    await opened('#help-version-choice');
    const helpBounds=await versionPopup.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,viewportWidth:document.documentElement.clientWidth,viewportHeight:document.documentElement.clientHeight};});
    assert(helpBounds.left>=0&&helpBounds.right<=helpBounds.viewportWidth&&helpBounds.top>=0&&helpBounds.bottom<=helpBounds.viewportHeight&&helpBounds.width<=360,JSON.stringify(helpBounds));
    await page.keyboard.press('Escape');
    assert.equal(await versionPopup.isVisible(),false);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Foundation overflows horizontally on mobile');
    await page.setViewportSize({width:1366,height:900});
    await page.locator('#base-version-choice').selectOption('current');
    assert.equal(await exact.count(),0);
    await page.locator('#base-moduleSource').selectOption('local');
    assert.equal(await page.locator('#base-modulePath').isVisible(),true);
    await page.locator('#base-moduleSource').selectOption('gallery');
    await page.locator('#base-final').selectOption('Reboot');
    await page.locator('#foundation-continue').click();
    await page.locator('#workspace-repository').waitFor({state:'visible'});
    assert.equal(await page.locator('#cart-foundation').textContent(),'Configured');
    assert.equal(await page.locator('#project-aside').isVisible(),true);
    assert.equal(await page.locator('#workspace-url').isVisible(),false);
    assert.equal(await page.locator('#repository-step').textContent(),'2 Your catalog');
    assert.equal(await page.locator('#repository-continue').textContent(),'Next: Components');
    assert.equal(await page.locator('#catalog-intro').textContent(),'A custom catalog is entirely optional. You can use all built-in applications and Windows settings without connecting your own catalog. Simply continue to the next step.');
    assert.equal(await page.locator('#workspace-repository').getByText('No catalog required',{exact:true}).count(),0);
    const guide=page.locator('#catalog-build-guide');
    assert.equal(await guide.isVisible(),true);
    assert.equal(await guide.getByRole('link',{name:'Build your own repository',exact:true}).getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/blob/main/Examples/Build-Repository-Package.md');
    const order=await page.locator('#workspace-repository').evaluate(el=>{
      const intro=el.querySelector('#catalog-intro').getBoundingClientRect(),guide=el.querySelector('#catalog-build-guide').getBoundingClientRect(),connect=el.querySelector('.workspace-catalog-options').getBoundingClientRect(),next=el.querySelector('.workspace-next').getBoundingClientRect();
      return {introBottom:intro.bottom,guideTop:guide.top,guideBottom:guide.bottom,connectTop:connect.top,connectBottom:connect.bottom,nextTop:next.top};
    });
    assert(order.introBottom<order.guideTop&&order.guideBottom<order.connectTop&&order.connectBottom<order.nextTop,JSON.stringify(order));
    assert.equal(await page.locator('#workspace-repository .workspace-next').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
    assert.equal(await page.locator('#foundation-catalog').textContent(),'Connect your own catalog');
    const headingStyle=sel=>page.locator(sel).evaluate(el=>{const s=getComputedStyle(el);return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing];});
    assert.deepEqual(await headingStyle('#workspace-repository-title'),await headingStyle('#foundation-title'));
    // One responsive card layout; help and selection do not resize a card.
    await page.locator('#repository-continue').click();
    const items=page.locator('#workspace-items'),cards=items.locator('.workspace-card');
    await cards.first().waitFor();
    assert.equal(await page.locator('[data-workspace-view]').count(),0);
    const descriptions=await cards.locator('.workspace-card-name p').allTextContents();
    assert.equal(descriptions.length,25);
    assert(descriptions.every(s=>s.length>0&&s.length<=85&&!['Windows configuration','Office applications'].includes(s)),JSON.stringify(descriptions));
    assert.equal(await cards.filter({has:page.getByRole('heading',{name:'Microsoft 365 Apps',exact:true})}).locator('.workspace-card-name p').textContent(),'Microsoft 365 productivity apps');
    assert.equal(await cards.getByRole('heading',{name:'Windows Update',exact:true}).count(),1);
    assert.equal(await cards.getByRole('heading',{name:'Windows Update (experimental)',exact:true}).count(),0);
    assert.equal(await items.locator('details,.workspace-selected').count(),0);
    assert.deepEqual(await headingStyle('#workspace-catalog-title'),await headingStyle('#foundation-title'));
    const layout=()=>cards.evaluateAll(nodes=>nodes.slice(0,2).map(el=>{
      const b=el.getBoundingClientRect(),s=getComputedStyle(el),action=el.querySelector('[data-component]').getBoundingClientRect(),info=el.querySelector('.field-help-toggle').getBoundingClientRect();
      return {x:b.x,y:b.y,width:b.width,height:b.height,background:s.backgroundColor,border:s.borderColor,actionX:action.x-b.x,actionY:action.y-b.y,actionWidth:action.width,actionHeight:action.height,infoRight:b.right-info.right,infoTop:info.top-b.top,infoWidth:info.width};
    }));
    const tileLayout=await layout();
    assert.equal(tileLayout[0].y,tileLayout[1].y,JSON.stringify(tileLayout));
    assert(Math.abs(tileLayout[0].width-tileLayout[1].width)<1);
    assert(tileLayout[0].x+tileLayout[0].width<tileLayout[1].x);
    assert(tileLayout.every(x=>x.height<=150&&x.background==='rgb(243, 248, 245)'&&Math.abs(x.actionWidth-x.width+2)<1&&Math.abs(x.actionHeight-x.height+2)<1&&x.infoWidth===28&&x.infoRight===19&&x.infoTop===19),JSON.stringify(tileLayout));
    assert.equal(await items.locator('[data-component] svg,[data-component] .icon').count(),0);
    assert.equal(await items.locator('[data-component]').first().textContent(),'');
    assert.equal(await items.locator('.workspace-selected').count(),0);
    const categoryStyle=await page.locator('.workspace-categories button[aria-pressed=true]').evaluate(el=>({border:getComputedStyle(el).borderBottomWidth,decoration:getComputedStyle(el).textDecorationLine,background:getComputedStyle(el).backgroundColor}));
    assert.equal(categoryStyle.border,'0px');
    assert.equal(categoryStyle.decoration,'none');
    assert.notEqual(categoryStyle.background,'rgba(0, 0, 0, 0)');
    const firstHelp=cards.first().locator('.field-help-toggle');
    await firstHelp.click();
    await opened('#help-component-0');
    assert.equal(await page.locator('#app-dialog').isVisible(),false);
    assert.equal(await page.locator('#inline-editor[open]').count(),0);
    assert.equal(await page.locator('#selection-count').textContent(),'0 items');
    const cardHelp=page.locator('#help-component-0');
    assert.equal(await cardHelp.getByRole('link',{name:'Documentation'}).isVisible(),true);
    assert.match(await cardHelp.textContent(),/Source.*Built-in.*Architecture.*PowerShell command/);
    assert.equal(await firstHelp.locator('svg').evaluate(el=>getComputedStyle(el).width),'22px');
    // Move off the card so its intentional hover border does not affect the measurement.
    await page.mouse.move(0,0);
    assert.deepEqual(await layout(),tileLayout,'Help must not resize or recolor the cards');
    await page.keyboard.press('Escape');
    assert.equal(await cardHelp.isVisible(),false);
    assert.equal(await firstHelp.evaluate(el=>document.activeElement===el),true);
    await page.setViewportSize({width:390,height:844});
    const mobileTiles=await layout();
    assert(mobileTiles[1].y>=mobileTiles[0].y+mobileTiles[0].height&&Math.abs(mobileTiles[0].x-mobileTiles[1].x)<1,JSON.stringify(mobileTiles));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Component cards overflow on mobile');
    await firstHelp.click();
    await opened('#help-component-0');
    const mobileHelp=await cardHelp.boundingBox();
    assert(mobileHelp.x>=0&&mobileHelp.x+mobileHelp.width<=390&&mobileHelp.y>=0&&mobileHelp.y+mobileHelp.height<=844,JSON.stringify(mobileHelp));
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1366,height:900});
    await page.locator('[data-workspace-category="settings"]').click();
    await page.locator('#workspace-search').fill('Windows Inbox App Cleanup');
    const inboxCard=cards.first();
    await inboxCard.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    assert.equal(await inboxCard.locator('[data-action="add"]').count(),1);
    await inboxCard.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    await page.locator('#inline-editor [data-field="inboxDiagnose"]').check();
    await page.locator('#inline-editor #commit').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    await inboxCard.locator('[data-action="edit"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await page.locator('#inline-editor [data-field="inboxDiagnose"]').isChecked(),true);
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    const cart=page.locator('#selection-list'),removeDialog=page.locator('#selection-remove-confirm');
    const inboxRow=cart.locator('li').filter({has:page.getByText('Windows Inbox App Cleanup',{exact:true})});
    assert.equal(await inboxRow.locator('.selection-label strong').textContent(),'Windows Inbox App Cleanup');
    assert.equal(await inboxRow.locator('.selection-component-icon img').getAttribute('src'),await inboxCard.locator('.workspace-card-icon img').getAttribute('src'));
    assert.equal(await inboxRow.locator('button').count(),2);
    assert.equal(await inboxRow.locator('button svg').count(),2);
    const cartLayout=await inboxRow.evaluate(el=>{
      const icon=el.querySelector('.selection-component-icon img').getBoundingClientRect(),title=el.querySelector('.selection-label strong').getBoundingClientRect(),actions=el.querySelector('.selection-item-actions').getBoundingClientRect();
      return {iconWidth:icon.width,iconTop:icon.top,titleTop:title.top,actionsTop:actions.top,underlined:getComputedStyle(el.querySelector('strong')).textDecorationLine};
    });
    assert.equal(cartLayout.iconWidth,24);
    assert(Math.abs(cartLayout.iconTop-cartLayout.titleTop)<2&&Math.abs(cartLayout.actionsTop-cartLayout.titleTop)<2,JSON.stringify(cartLayout));
    assert.equal(cartLayout.underlined,'none');
    await inboxRow.getByRole('button',{name:'Edit Windows Inbox App Cleanup',exact:true}).click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await page.locator('#inline-editor [data-field="inboxDiagnose"]').isChecked(),true);
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    const removeInbox=inboxRow.getByRole('button',{name:'Remove Windows Inbox App Cleanup',exact:true});
    assert.equal(await removeInbox.textContent(),'');
    await removeInbox.click();
    await removeDialog.waitFor({state:'visible'});
    assert.equal(await page.locator('#selection-remove-name').textContent(),'Windows Inbox App Cleanup');
    assert.equal(await page.locator('#selection-remove-cancel').evaluate(el=>el===document.activeElement),true);
    assert.equal(await inboxCard.locator('[data-action="edit"]').count(),1);
    await page.locator('#selection-remove-cancel').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await inboxCard.locator('[data-action="edit"]').count(),1);
    await removeInbox.click();
    await page.keyboard.press('Escape');
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await inboxCard.locator('[data-action="edit"]').count(),1);
    await removeInbox.click();
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await inboxCard.locator('[data-action="add"]').count(),1);
    assert.equal(await inboxRow.count(),0);
    await page.locator('[data-workspace-category="apps"]').click();
    await page.locator('#workspace-search').fill('7-Zip');
    assert.equal(await items.locator('article').count(),1);
    const beforeSelect=(await layout())[0];
    // Activate the card at its icon edge, not at a separate visible action button.
    await cards.first().locator('[data-action="add"]').click({position:{x:24,y:24}});
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-cancel').click();
    assert.equal(await cards.first().locator('[data-action="add"]').count(),1);
    await cards.first().locator('[data-action="add"]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-save').click();
    await page.locator('#selection-list').getByText('7-Zip').waitFor();
    const afterSelect=(await layout())[0];
    assert.equal(afterSelect.height,beforeSelect.height);
    assert.equal(afterSelect.width,beforeSelect.width);
    assert.equal(afterSelect.background,'rgb(224, 240, 231)');
    assert.notEqual(afterSelect.border,beforeSelect.border);
    const editCard=cards.first().getByRole('button',{name:'Edit 7-Zip',exact:true});
    assert.equal(await editCard.getAttribute('aria-description'),'Selected for deployment');
    await editCard.focus();
    await page.keyboard.press('Enter');
    await page.locator('#app-dialog[open]').waitFor();
    assert.equal(await page.locator('#app-save').textContent(),'Save changes');
    await page.locator('#app-cancel').click();
    const zipRow=cart.locator('li').filter({has:page.getByText('7-Zip',{exact:true})});
    assert.equal(await zipRow.locator('.selection-component-icon img').getAttribute('src'),await cards.first().locator('.workspace-card-icon img').getAttribute('src'));
    await zipRow.getByRole('button',{name:'Edit 7-Zip',exact:true}).click();
    await page.locator('#app-dialog[open]').waitFor();
    assert.equal(await page.locator('#app-save').textContent(),'Save changes');
    await page.locator('#app-cancel').click();
    await zipRow.getByRole('button',{name:'Remove 7-Zip',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await zipRow.count(),0);
    await cards.first().locator('[data-action="add"]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-save').click();
    await zipRow.waitFor({state:'visible'});
    assert.equal(await page.locator('#workspace-search').inputValue(),'7-Zip');
    await page.locator('[data-workspace-category="all"]').click();
    await page.locator('#repository-step').click();
    const connect=page.locator('#foundation-connect'),connectDialog=page.locator('#workspace-repo-dialog');
    const catalogUrl=origin+'/catalog.json';
    const connectCatalog=async()=>{
      assert.equal(await connect.textContent(),'Connect catalog');
      await connect.click();
      await page.locator('#workspace-repo-dialog[open]').waitFor();
      assert.equal(await page.locator('#workspace-url').inputValue(),'');
      const connectionLayout=await page.locator('.workspace-connect-row').evaluate(el=>{
        const a=el.querySelector('input').getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect();
        const status=document.getElementById('workspace-status');
        return {inputTop:a.top,buttonTop:b.top,inputBottom:a.bottom,buttonBottom:b.bottom,inputRight:a.right,buttonLeft:b.left,statusText:status.textContent,statusHeight:status.getBoundingClientRect().height};
      });
      assert(Math.abs(connectionLayout.inputTop-connectionLayout.buttonTop)<1&&Math.abs(connectionLayout.inputBottom-connectionLayout.buttonBottom)<1&&connectionLayout.buttonLeft>connectionLayout.inputRight,JSON.stringify(connectionLayout));
      assert.equal(connectionLayout.statusText,'');
      assert.equal(connectionLayout.statusHeight,0);
      assert.equal(await connectDialog.getByRole('button',{name:'Disconnect catalog',exact:true}).count(),0);
      assert.match(await connectDialog.textContent(),/does not collect, track or store your input/);
      await page.locator('#workspace-url').fill(catalogUrl);
      assert.equal(await page.locator('#workspace-status').textContent(),'');
      await page.locator('#workspace-load').click();
      await page.waitForFunction(()=>!document.querySelector('#workspace-use').disabled);
      assert.equal(await page.locator('#workspace-checks .workspace-ok').count(),3);
      assert.equal(await page.locator('#workspace-checks .workspace-ok svg').count(),3);
      assert.match(await page.locator('#workspace-status').textContent(),/Catalog connected/);
      assert.equal(await page.locator('#workspace-integrity-copy').textContent(),'Catalog metadata has been validated. Package integrity is checked separately by OSDStage during staging.');
      assert.equal(await page.locator('#workspace-url').getAttribute('readonly'),'');
      assert.equal(await page.locator('#workspace-load').isVisible(),false);
      await page.locator('#workspace-use').click();
      await connectDialog.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.getElementById('workspace-url').value==='');
      assert.equal(await page.locator('#foundation-catalog').textContent(),'Catalog connected');
      assert.equal(await guide.isVisible(),false);
      assert.equal(await page.locator('#cart-repository').textContent(),'2 packages available');
      assert.equal(await connect.textContent(),'Disconnect catalog');
      assert.equal(await page.locator('#workspace-url').isVisible(),false);
      assert.equal(await page.locator('#repository-continue').textContent(),'Next: Components');
    };
    // Technical help uses the Foundation popover, including inside the dialog.
    await page.setViewportSize({width:390,height:844});
    await connect.click();
    await connectDialog.waitFor({state:'visible'});
    const modalBounds=await connectDialog.evaluate(el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:innerWidth,scrollWidth:document.documentElement.scrollWidth};});
    assert(modalBounds.left>=0&&modalBounds.right<=modalBounds.width&&modalBounds.scrollWidth<=modalBounds.width+1,JSON.stringify(modalBounds));
    const mobileConnect=await page.locator('.workspace-connect-row').evaluate(el=>{const a=el.querySelector('input').getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect();return {inputBottom:a.bottom,buttonTop:b.top,inputRight:a.right,buttonRight:b.right};});
    assert(mobileConnect.buttonTop>mobileConnect.inputBottom&&Math.abs(mobileConnect.inputRight-mobileConnect.buttonRight)<1,JSON.stringify(mobileConnect));
    await connectDialog.getByRole('button',{name:'Help: Catalog validation',exact:true}).click();
    await opened('#help-catalog-validation');
    assert.match(await page.locator('#help-catalog-validation').textContent(),/HTTPS and CORS are required/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#help-catalog-validation').isVisible(),false);
    assert.equal(await connectDialog.isVisible(),true);
    await page.locator('#workspace-cancel').click();
    await connectDialog.waitFor({state:'hidden'});
    await page.setViewportSize({width:1366,height:900});
    // Closing before connecting must not retain an entered URL.
    await connect.click();
    await page.locator('#workspace-url').fill(catalogUrl);
    await page.locator('#workspace-cancel').click();
    await connectDialog.waitFor({state:'hidden'});
    await connectCatalog();
    // With no own packages selected, disconnect immediately, without a modal.
    await connect.click();
    assert.equal(await guide.isVisible(),true);
    assert.equal(await connect.textContent(),'Connect catalog');
    assert.equal(await page.locator('#workspace-disconnect-confirm').isVisible(),false);
    assert.equal(await page.locator('#cart-repository').textContent(),'Built-in only');
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
    await connectCatalog();
    await page.locator('#repository-continue').click();
    await page.locator('#workspace-items .workspace-card').first().waitFor();
    await page.locator('[data-workspace-category="repository"]').click();
    await page.locator('#workspace-search').fill('FixtureFont');
    await items.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await page.locator('#inline-editor [data-field="repositoryIds"]').inputValue(),'FixtureFont');
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    assert.equal(await page.locator('#selection-list').getByText('FixtureFont',{exact:true}).count(),0);
    await items.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    await page.locator('#inline-editor #commit').click();
    await page.locator('#selection-list').getByText('FixtureFont',{exact:true}).waitFor();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    await items.locator('[data-action="edit"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await page.locator('#inline-editor [data-field="repositoryIds"]').inputValue(),'FixtureFont');
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    await page.locator('#workspace-search').fill('FixtureApp');
    assert.equal(await page.locator('[data-workspace-category="repository"]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#workspace-search').inputValue(),'FixtureApp');
    await page.locator('#workspace-items button[data-component]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-save').click();
    await page.locator('#selection-list').getByText('FixtureApp',{exact:true}).waitFor();
    await cart.getByRole('button',{name:'Edit FixtureFont',exact:true}).click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await page.locator('#inline-editor [data-field="repositoryIds"]').inputValue(),'FixtureFont');
    await page.locator('#inline-editor [data-cancel]').click();
    await page.locator('#inline-editor').waitFor({state:'detached'});
    await cart.getByRole('button',{name:'Remove FixtureFont',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-cancel').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await cart.getByText('FixtureFont',{exact:true}).count(),1);
    assert.equal(await cart.locator('li').filter({has:page.getByText('FixtureFont',{exact:true})}).locator('.selection-component-icon svg').count(),1);
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    const code=await page.locator('#review-code').textContent();
    assert(code.includes('    Add-OSDStage7Zip'));assert(code.includes('Add-OSDStageFont'));assert(code.includes('FixtureApp'));assert(code.includes('Test-OSDStageDeployment'));
    assert.equal((code.match(/Test-OSDStageRepositoryAvailability/g)||[]).length,1);
    assert(code.indexOf('Test-OSDStageRepositoryAvailability')<code.indexOf('Add-OSDStage7Zip'));
    assert(code.includes("-FinalAction 'Reboot'"));
    const metrics=await page.locator('#review-code').evaluate(el=>({whiteSpace:getComputedStyle(el).whiteSpace,heights:[...el.querySelectorAll('.ps-line')].slice(0,5).map(x=>x.getBoundingClientRect().height),gap:el.querySelectorAll('.ps-line')[1].getBoundingClientRect().top-el.querySelectorAll('.ps-line')[0].getBoundingClientRect().top}));
    assert.equal(metrics.whiteSpace,'normal');assert(metrics.gap<30,JSON.stringify(metrics));
    // Disconnecting selected catalog packages needs confirmation; preserve built-in
    // selections and Foundation. Reconnect starts a fresh, empty catalog dialog.
    await page.locator('#repository-step').click();
    await connect.click();
    const confirmation=page.locator('#workspace-disconnect-confirm');
    await confirmation.waitFor({state:'visible'});
    assert.match(await confirmation.textContent(),/removes 2 selected catalog packages/);
    await page.locator('#workspace-disconnect-cancel').click();
    await confirmation.waitFor({state:'hidden'});
    assert.equal(await connect.textContent(),'Disconnect catalog');
    assert.equal(await page.locator('#selection-list').getByText('FixtureApp',{exact:true}).count(),1);
    await connect.click();
    await page.locator('#workspace-disconnect-accept').click();
    await confirmation.waitFor({state:'hidden'});
    assert.equal(await connect.textContent(),'Connect catalog');
    assert.equal(await page.locator('#selection-list').getByText('FixtureApp',{exact:true}).count(),0);
    assert.equal(await page.locator('#selection-list').getByText('FixtureFont',{exact:true}).count(),0);
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
    assert.equal(await page.locator('#cart-foundation').textContent(),'Configured');
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    const disconnectedCode=await page.locator('#review-code').textContent();
    assert(disconnectedCode.includes('Add-OSDStage7Zip')&&disconnectedCode.includes("-FinalAction 'Reboot'"));
    assert(!disconnectedCode.includes('FixtureApp')&&!disconnectedCode.includes('FixtureFont')&&!disconnectedCode.includes(catalogUrl));
    await page.locator('#repository-step').click();
    await connectCatalog();
    assert.equal(await page.locator('#selection-list').getByText('FixtureApp',{exact:true}).count(),0);
    // Verify the catalog and project are kept in memory, not browser storage.
    const storage=await page.evaluate(()=>({local:Object.keys(localStorage),session:Object.keys(sessionStorage)}));
    assert.deepEqual(storage.local.filter(k=>k!=='osdstage.theme'),[]);
    assert.deepEqual(storage.session,[]);
    await page.reload();
    await page.locator('#foundation-view').waitFor({state:'visible'});
    assert.equal(await page.locator('#cart-repository').textContent(),'Built-in only');
    assert.equal(await page.locator('#selection-count').textContent(),'0 items');
    assert.equal(await page.locator('#workspace-url').inputValue(),'');
    assert.equal(archiveRequests.length,0);
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('Unified workspace browser smoke test passed.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
