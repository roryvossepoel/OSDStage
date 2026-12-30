const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'../dist/site');
const docsBase='https://github.com/roryvossepoel/OSDStage/blob/'+(process.env.OSDSTAGE_DOCS_REF||'main')+'/';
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
    // Measure the real scrollbar gutter when comparing short and long pages.
    browser=await chromium.launch({headless:true,executablePath:process.env.OSDSTAGE_CHROMIUM||undefined,ignoreDefaultArgs:['--hide-scrollbars']});
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    const errors=[],archiveRequests=[];
    page.on('pageerror',e=>errors.push(e.message));
    const hash='a'.repeat(64), origin='https://workspace-fixture.test';
    const catalog={SchemaVersion:2,Packages:[{Id:'FixtureApp',Aliases:['OldClient','LegacyAgent'],Architectures:[{Architecture:'x64',Manifest:'x64/manifest.json'},{Architecture:'arm64',Manifest:'arm64/manifest.json'}]},{Id:'FixtureFont',Architectures:[{Architecture:'any',Manifest:'font/manifest.json'}]}]};
    await page.route(origin+'/**',async route=>{
      const url=route.request().url(),head=route.request().method()==='HEAD';
      const headers={'access-control-allow-origin':'*'};
      if(url.endsWith('.zip')||head){archiveRequests.push(url);return route.abort();}
      const body=url.endsWith('catalog.json')?catalog:{SchemaVersion:2,Id:url.includes('/font/')?'FixtureFont':'FixtureApp',Architecture:url.includes('/arm64/')?'arm64':url.includes('/font/')?'any':'x64',Version:'1.0',PackageType:url.includes('/font/')?'Font':'App',SuccessCodes:[0],Payload:{FileName:'Package.zip',Sha256:hash}};
      await route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(body)});
    });
    async function checkCopyButtons(p,expected){
      const samples=await p.locator('.code-heading .copy-code').evaluateAll(buttons=>buttons.map(button=>{
        const head=button.parentElement.getBoundingClientRect(),rect=button.getBoundingClientRect();
        const edge=getComputedStyle(button);
        const gaps=[rect.top-head.top+parseFloat(edge.borderTopWidth),head.bottom-rect.bottom+parseFloat(edge.borderBottomWidth),
          head.right-rect.right+parseFloat(edge.borderRightWidth)];
        return {height:rect.height,gaps,overflow:button.scrollWidth>button.clientWidth+1};
      }));
      assert.equal(samples.length,expected);
      assert(samples.every(s=>s.height>=44&&!s.overflow&&s.gaps.every(g=>Math.abs(g-10)<.5)),p.url()+' Copy button alignment '+JSON.stringify(samples));
    }
    const homeUrl='http://127.0.0.1:'+server.address().port+'/index.html';
    const entry=await browser.newPage({viewport:{width:1366,height:900}});
    await entry.goto(homeUrl);
    // Keep the three primary destinations. The Catalog belongs in Reference
    // and must resolve to the same workspace as the footer on nested pages.
    const referenceCatalog=p=>p.locator('#documentation-menu [aria-label="Reference"] a[href$="#/browse"]');
    const checkSiteLinks=async p=>{
      assert.deepEqual(await p.locator('.site-nav > a .nav-label, .site-nav .documentation-toggle .nav-label').allTextContents(),['Get started','Builder','Documentation'],p.url());
      assert.equal(await p.locator('.site-nav > a[href$="#/browse"]').count(),0,p.url());
      const catalogLink=p.locator('.site-footer').getByRole('link',{name:'Component catalog',exact:true});
      assert(await catalogLink.isVisible(),p.url()+' has a Catalog footer link');
      assert.equal(await referenceCatalog(p).evaluate(a=>a.href),await catalogLink.evaluate(a=>a.href),p.url());
      const guides=p.locator('#documentation-menu [aria-label="Reference"] a[href$="/components/"]');
      assert.equal(await guides.count(),0,'The component catalog is the only menu entry for component guides on '+p.url());
      assert.equal(await p.locator('.site-footer').getByRole('link',{name:'Builder',exact:true}).count(),1);
      const release=await p.locator('.documentation-version small').textContent();
      const version=release.match(/v([\d.]+)$/)[1];
      const badge=p.locator('.site-footer .footer-version');
      assert.equal(await badge.textContent(),'Module v'+version);
      assert.equal(await badge.locator('.link-indicator-external').count(),1);
      assert.equal(await badge.getAttribute('href'),'https://www.powershellgallery.com/packages/OSDStage');
      assert.equal(await catalogLink.evaluate(a=>a.pathname+a.hash),'/builder/#/browse',p.url());
    };
    await checkSiteLinks(entry);
    const navigation=entry.locator('.site-nav');
    const utilities=entry.locator('.header-actions');
    const gallery=utilities.getByRole('link',{name:'OSDStage on PowerShell Gallery'});
    assert.equal(await gallery.getAttribute('href'),'https://www.powershellgallery.com/packages/OSDStage');
    assert.equal(await gallery.getAttribute('title'),'OSDStage on PowerShell Gallery');
    assert.equal(await gallery.locator('svg').count(),1);
    assert.deepEqual(await utilities.locator(':scope > .header-icon').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['Share this page','OSDStage on PowerShell Gallery','OSDStage on GitHub']);
    const docsToggle=entry.getByRole('button',{name:'Documentation',exact:true});
    const docsMenu=entry.locator('#documentation-menu');
    const stableVersion=docsMenu.locator('a.documentation-version');
    assert.equal(await docsToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await docsMenu.isVisible(),false);
    await docsToggle.click();
    assert.equal(await docsToggle.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await docsMenu.locator('.documentation-menu-group h2').allTextContents(),['Guides','Reference','Support & Updates']);
    assert.equal(await docsMenu.locator('.documentation-menu-item').count(),9);
    assert.deepEqual(await docsMenu.locator('[aria-label="Reference"] strong').allTextContents(),['Component catalog','Command reference','Delivery Report']);
    assert.equal(await docsMenu.getByRole('link',{name:/Command reference/}).getAttribute('href'),new URL('commands.html',homeUrl).href);
    assert.equal(await docsMenu.locator('a[href^="https://github.com/"], .link-indicator').count(),0,'All documentation menu destinations are local');
    assert.equal(await docsMenu.locator('.documentation-menu-feature h2').textContent(),'Documentation');
    assert.equal(await docsMenu.getByRole('link',{name:'Explore documentation'}).getAttribute('href'),new URL('guides.html',homeUrl).href);
    assert.equal(await docsMenu.locator('a.documentation-menu-feature').count(),1,'The entire documentation card is one native link');
    assert.equal(await docsMenu.locator('.documentation-menu-feature a').count(),0,'No nested links');
    assert.match(await stableVersion.locator('small').innerText(),/^Module\s+v?\d+\.\d+\.\d+$/i);
    assert.equal(await stableVersion.evaluate(a=>a.href),new URL('release-notes.html',homeUrl).href);
    await docsMenu.locator('.documentation-menu-feature').focus();
    assert.equal(await docsMenu.locator('.documentation-menu-feature').evaluate(el=>el===document.activeElement),true);
    await docsMenu.getByRole('link',{name:/Release notes/}).focus();
    await entry.keyboard.press('Escape');
    assert.equal(await docsMenu.isVisible(),false);
    assert.equal(await docsToggle.evaluate(el=>document.activeElement===el),true);
    await docsToggle.click();
    await entry.locator('.share-button').click();
    assert.equal(await docsMenu.isVisible(),false);
    await entry.locator('.share-button').click();
    // Verify wide and narrow layouts, including dark mode.
    let gapAt1100;
    for(const viewport of [{width:1366,height:900},{width:1100,height:850},{width:1099,height:850},{width:851,height:850},{width:390,height:844}]){
      await entry.setViewportSize(viewport);
      if(viewport.width<=850) await entry.getByRole('button',{name:'Open menu'}).click();
      const utilityBounds=await utilities.evaluate(n=>({width:n.getBoundingClientRect().width,items:Array.from(n.querySelectorAll(':scope > .header-icon'),el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height};}),navRight:n.parentElement.querySelector('.site-nav').getBoundingClientRect().right}));
      assert.equal(utilityBounds.items.length,3);
      assert(utilityBounds.items.every(i=>i.width===40&&i.height===40&&i.left>=0&&i.right<=viewport.width+1),'Header utilities are evenly sized and fit the viewport');
      if(viewport.width>850){
        assert(utilityBounds.navRight<=utilityBounds.items[0].left+1,'Primary navigation does not overlap utilities');
        const bar=await entry.locator('.nav-wrap').boundingBox();
        assert(Math.abs(bar.height-78)<1,'Compact desktop header retains its 78px navigation height');
        const centers=await entry.locator('.nav-wrap > .brand, .nav-wrap .site-nav, .nav-wrap .header-actions').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return r.y+r.height/2;}));
        assert(centers.length===3&&Math.max(...centers)-Math.min(...centers)<1,'Brand, navigation and utilities remain vertically aligned');
        const [left,middle,right]=await navigation.locator('.nav-label').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
        const gap=middle.left-left.right;
        assert(Math.abs(gap-(right.left-middle.right))<1,'Equal gaps between the three menu labels');
        assert(Math.abs((left.left+right.right)/2-(bar.x+bar.width/2))<4,'Menu text is centered independently of the trailing chevron');
        if(viewport.width===1100)gapAt1100=gap;
        if(viewport.width===1099)assert(Math.abs(gap-gapAt1100)<1,'No jump at the narrow desktop breakpoint');
      }
      await docsToggle.click();
      // Compare the actual rendered text boxes, not only the surrounding controls.
      const metrics=await navigation.locator(':scope > a, .documentation-toggle').evaluateAll(nodes=>nodes.map(el=>{
        const label=el.querySelector('.nav-label');
        const rect=el.getBoundingClientRect(),line=label.getBoundingClientRect(),range=document.createRange();
        range.selectNodeContents(label);
        const text=range.getBoundingClientRect(),style=getComputedStyle(el);
        return {height:rect.height,center:rect.y+rect.height/2,lineCenter:line.y+line.height/2,
          textOffset:text.y+text.height/2-(rect.y+rect.height/2),lineHeight:style.lineHeight,font:style.fontFamily};
      }));
      assert.equal(metrics.length,3);
      assert(metrics.every(m=>m.height===(viewport.width<=850?48:44)&&m.lineHeight==='24px'&&m.font===metrics[0].font),'Identical primary menu control metrics');
      assert(metrics.every(m=>Math.abs(m.lineCenter-m.center)<.5&&Math.abs(m.textOffset-metrics[0].textOffset)<.5),'All labels are vertically centered with identical text baselines');
      if(viewport.width>850) assert(metrics.every(m=>Math.abs(m.center-metrics[0].center)<.5),'Desktop controls share the same centerline');
      if(viewport.width===1366||viewport.width===390){
        const errors=await navigation.locator(':scope > a, .documentation-toggle').evaluateAll(nodes=>{
          const offsets=[];
          for(const el of nodes){
            const label=el.querySelector('.nav-label');
            for(const z of [1,1.25,1.5,2]){
              el.style.zoom=String(z);
              const outer=el.getBoundingClientRect(),inner=label.getBoundingClientRect();
              offsets.push(Math.abs(inner.top-outer.top-(outer.bottom-inner.bottom))/2);
            }
            el.style.removeProperty('zoom');
          }
          return offsets;
        });
        assert(errors.every(offset=>offset<.5),'Menu label centering at 100–200% zoom: '+JSON.stringify(errors));
      }
      const bounds=await docsMenu.boundingBox();
      assert(bounds.x>=0&&bounds.x+bounds.width<=viewport.width+1,'Documentation fits viewport');
      assert(await stableVersion.isVisible(),'The module version is visible in Documentation');
      assert(await stableVersion.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1),'Module version fits the menu');
      // Desktop mega menu is attached to the full-width header, without a
      // rounded floating card or a layout shift in the page beneath it.
      const header=entry.locator('.site-header');
      assert.equal(await header.evaluate(el=>el.classList.contains('documentation-open')),true);
      if(viewport.width>850){
        const headerBounds=await header.boundingBox();
        assert(Math.abs(bounds.x-headerBounds.x)<=1&&Math.abs(bounds.width-headerBounds.width)<=1,'Menu is full header width');
        assert(Math.abs(bounds.y-(headerBounds.y+headerBounds.height))<=3,'Menu is seamlessly attached to the header');
        assert.equal(await docsMenu.evaluate(el=>getComputedStyle(el).borderRadius),'0px');
        assert.equal(await docsToggle.evaluate(el=>getComputedStyle(el).fontWeight),'700');
      }
      if(viewport.width>850){
        const rowTops=await docsMenu.locator('.documentation-menu-group').evaluateAll(groups=>
          groups.map(group=>[...group.querySelectorAll('strong')].map(title=>title.getBoundingClientRect().top)));
        const referenceRows=rowTops[1];
        assert(rowTops.every(column=>column.every((top,i)=>Math.abs(top-referenceRows[i])<1)),'Documentation links in each row line up: '+JSON.stringify(rowTops));
        assert.deepEqual(rowTops.map(column=>column.length),[3,3,3],'All columns have three links');
        assert(referenceRows[2]-referenceRows[1]>=64,'Delivery Report has its own row under Command reference');
      }
      const iconSizes=await docsMenu.locator('.documentation-menu-icon svg').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width));
      assert.equal(iconSizes.length,9);
      assert(iconSizes.every(size=>size>=22),'Documentation glyphs are consistently legible');
      assert.equal(await docsToggle.locator('.documentation-chevron').count(),1);
      assert.equal(await docsMenu.locator('.documentation-menu-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),viewport.width<=850?1:viewport.width<1100?3:4);
      const feature=docsMenu.locator('.documentation-menu-feature');
      assert.equal(await feature.locator('p').evaluate(el=>getComputedStyle(el).fontWeight),'400','Documentation card description remains regular weight');
      if(viewport.width>=1100){
        assert(await docsMenu.locator('.documentation-menu-item').evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().height>=64)),'Airier desktop menu rows');
        assert.equal(await docsMenu.evaluate(el=>getComputedStyle(el).paddingBottom),'32px');
      }
      const featureBounds=await feature.boundingBox(), groupBounds=await docsMenu.locator('.documentation-menu-group').first().boundingBox();
      if(viewport.width>=1100){
        assert(featureBounds.x+featureBounds.width<=groupBounds.x,'Hub sits to the left of the guides');
      }else{
        assert(featureBounds.y+featureBounds.height<=groupBounds.y,'Hub sits above the groups on narrower screens');
      }
      assert.equal(await docsMenu.locator('.documentation-menu-icon').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      assert(await docsMenu.locator('.documentation-menu-icon svg').evaluateAll(nodes=>nodes.every(el=>getComputedStyle(el).strokeWidth==='1.9px')),'Consistent stronger icon strokes');
      assert(await docsMenu.locator('.documentation-menu-item').evaluateAll(nodes=>nodes.every(el=>{
        const icon=el.querySelector('.documentation-menu-icon').getBoundingClientRect();
        const title=el.querySelector('strong').getBoundingClientRect();
        return Math.abs(icon.y+icon.height/2-(title.y+22/2))<.5;
      })),'Icons aligned with first title line');
      assert.notEqual(await docsToggle.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      assert.equal(await entry.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No page overflow with navigation open');
      await entry.evaluate(()=>document.documentElement.dataset.theme='dark');
      assert.equal(await docsMenu.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 27, 32)');
      assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundColor),await docsMenu.evaluate(el=>getComputedStyle(el).backgroundColor),'Header and menu share the same dark surface');
      await entry.evaluate(()=>delete document.documentElement.dataset.theme);
      await entry.keyboard.press('Escape');
      assert.equal(await docsMenu.isVisible(),false);
      assert.equal(await header.evaluate(el=>el.classList.contains('documentation-open')),false);
      if(viewport.width<=850){
        assert.equal(await entry.locator('.nav-toggle').getAttribute('aria-expanded'),'true');
        await entry.keyboard.press('Escape');
        assert.equal(await entry.locator('.nav-toggle').getAttribute('aria-expanded'),'false');
      }
    }
    await entry.setViewportSize({width:1366,height:900});
    // Current page, open disclosure and hover all use the same tint without underlines.
    await docsToggle.click();
    await docsMenu.locator('.documentation-menu-feature').click({position:{x:12,y:12}});
    await entry.waitForURL(new URL('guides.html',homeUrl).href);
    await docsToggle.waitFor();
    assert.equal(await docsMenu.isVisible(),false,'Clicking the overview card outside the CTA navigates');
    await entry.mouse.move(0,0);
    assert.equal(await docsToggle.getAttribute('aria-current'),'page');
    const activeStyle=async control=>control.evaluate(el=>({
      bg:getComputedStyle(el).backgroundColor,
      underline:getComputedStyle(el.querySelector('.nav-label'),'::after').content,
      textDecoration:getComputedStyle(el).textDecorationLine,
      shadow:getComputedStyle(el).boxShadow
    }));
    const activeTint={bg:'rgb(228, 241, 235)',underline:'none',textDecoration:'none',shadow:'none'};
    const inactiveTint={...activeTint,bg:'rgba(0, 0, 0, 0)'};
    assert.deepEqual(await activeStyle(docsToggle),activeTint);
    await docsToggle.click();
    assert.deepEqual(await activeStyle(docsToggle),activeTint);
    await entry.keyboard.press('Escape');
    await entry.goto(new URL('get-started.html',homeUrl).href);
    const getStarted=navigation.getByRole('link',{name:'Get started',exact:true});
    await entry.mouse.move(0,0);
    assert.deepEqual(await activeStyle(getStarted),activeTint);
    assert.deepEqual(await activeStyle(docsToggle),inactiveTint);
    await docsToggle.click();
    assert.deepEqual(await activeStyle(getStarted),activeTint);
    assert.deepEqual(await activeStyle(docsToggle),activeTint);
    await entry.evaluate(()=>document.documentElement.dataset.theme='dark');
    const darkTint={...activeTint,bg:'rgb(26, 48, 47)'};
    assert.deepEqual(await activeStyle(getStarted),darkTint);
    assert.deepEqual(await activeStyle(docsToggle),darkTint);
    await entry.evaluate(()=>delete document.documentElement.dataset.theme);
    await entry.keyboard.press('Escape');
    await entry.goto(homeUrl);
    // Release notes are sourced from GitHub without treating its text as HTML.
    const releaseApi='https://api.github.com/repos/roryvossepoel/OSDStage/releases?per_page=20';
    await entry.route(releaseApi,route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([
      {tag_name:'v1.1.0',name:'OSDStage 1.1.0',published_at:'2026-01-01T00:00:00Z',prerelease:false,body:'- <img src=x onerror=alert(1)>\n- [Guide](docs/README.md)\n- [Unsafe](javascript:alert(1))\n```powershell\nGet-Item -Path C:\\Test\nWrite-Output \'example\'\n```\n```json\n{"name": "Test"}\n```'},
      {tag_name:'v0.9.0',name:'OSDStage v0.9.0',published_at:'2025-12-31T23:59:59Z',prerelease:false,body:'Cache validation'},
      {tag_name:'v0.9.0-rc',name:'RC fixture',published_at:'2025-12-01T00:00:00Z',prerelease:true,body:'Earlier release'},
      {tag_name:'draft',draft:true}
    ])}));
    await docsToggle.click();
    await docsMenu.getByRole('link',{name:/Release notes/}).click();
    const releaseList=entry.locator('#release-list.docs-list');
    const releaseCards=releaseList.locator('details.release-card');
    const releaseTopics=entry.locator('.docs-layout .docs-sidebar .docs-topics');
    const releaseSearch=entry.getByRole('searchbox',{name:'Search release notes'});
    const releaseMonths=releaseList.locator('.docs-group');
    const allReleases=entry.getByRole('link',{name:'All releases on GitHub',exact:true});
    await releaseCards.first().waitFor();
    const changelog=entry.getByRole('link',{name:'Changelog',exact:true});
    assert.equal(await changelog.getAttribute('href'),docsBase+'CHANGELOG.md');
    assert.equal(await releaseList.locator('#upcoming').count(),0);
    await releaseSearch.fill('1.1.0');
    assert.equal(await releaseCards.locator('summary:visible').count(),1);
    assert(await releaseCards.first().locator('.release-body').isVisible());
    await entry.locator('.docs-search-clear').click();
    assert.equal(await releaseCards.count(),3,'Draft releases are excluded');
    assert.deepEqual(await releaseMonths.locator('.docs-group-heading h2').allTextContents(),['January 2026','December 2025']);
    assert.deepEqual(await releaseTopics.locator('a .docs-topic-count').allTextContents(),['1','2']);
    assert(await releaseTopics.locator('a').evaluateAll(nodes=>nodes.every(a=>document.getElementById(a.hash.slice(1)))),'Every month links to its section');
    assert.equal(await releaseMonths.first().locator('.docs-group-toggle').isVisible(),false);
    assert(await allReleases.isVisible());
    assert.equal(await releaseCards.locator('.release-kind').first().textContent(),'Stable release');
    assert.equal(await entry.locator('.release-kind').last().textContent(),'Pre-release');
    assert.equal(await releaseCards.locator('.release-card-title strong').first().textContent(),'OSDStage 1.1.0');
    assert.equal(await entry.locator('.release-card-title strong').last().textContent(),'RC fixture · v0.9.0-rc');
    assert.equal(await entry.locator('.release-version').first().textContent(),'1 January 2026');
    assert(await entry.locator('.release-card-header').evaluateAll(nodes=>nodes.every(el=>el.querySelector('.release-kind').getBoundingClientRect().right<=el.getBoundingClientRect().right+1&&el.querySelector('.release-card-title').getBoundingClientRect().right<=el.querySelector('.release-kind').getBoundingClientRect().left)),'Release status stays to the right of the title');
    assert.equal(await entry.locator('.release-card img').count(),0);
    assert.equal(await entry.locator('.release-powershell .code-line').count(),2);
    assert.equal(await entry.locator('.release-powershell .ps-param').count(),1);
    assert.equal(await entry.locator('.release-body pre:not(.release-powershell) .code-line').count(),0);
    assert.equal(await entry.locator('.release-card a[href^="javascript:"]').count(),0);
    assert.equal(await releaseCards.first().getByRole('link',{name:'Guide'}).getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/blob/v1.1.0/docs/README.md');
    assert.equal(await releaseCards.first().getAttribute('open'),'');
    assert.equal(await releaseCards.last().getAttribute('open'),null);
    assert.equal(await releaseCards.first().locator('a[href="https://github.com/roryvossepoel/OSDStage/releases/tag/v1.1.0"]').count(),1);
    // Compare the actual card surfaces across all four documentation pages in light mode.
    const readingCardStyles=nodes=>nodes.map(el=>{
      const {backgroundColor,borderWidth,borderStyle,borderColor,borderRadius,boxShadow}=getComputedStyle(el);
      return {backgroundColor,borderWidth,borderStyle,borderColor,borderRadius,boxShadow};
    });
    await entry.mouse.move(0,0);
    const [readingCard,...closedReleases]=await releaseCards.evaluateAll(readingCardStyles);
    assert.equal(readingCard.backgroundColor,'rgb(255, 255, 255)');
    assert.equal(readingCard.borderWidth,'1px');
    assert.equal(readingCard.borderStyle,'solid');
    assert.equal(readingCard.borderRadius,'12px');
    for(const style of closedReleases)assert.deepEqual(style,readingCard,'Opening a release keeps the same card surface');
    for(const width of [320,390,1366]){
      await entry.setViewportSize({width,height:900});
      // Capture both boxes together after the responsive layout and fonts settle.
      await entry.waitForFunction(w=>innerWidth===w,width);
      const bounds=await entry.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const nav=document.querySelector('.docs-sidebar .docs-topics').getBoundingClientRect();
        const list=document.querySelector('#release-list').getBoundingClientRect();
        return {navRight:nav.right,navBottom:nav.bottom,listLeft:list.left,listTop:list.top};
      });
      assert(width===1366 ? bounds.navRight<=bounds.listLeft+1 : bounds.navBottom<=bounds.listTop+1,'Release navigation fits at '+width+' '+JSON.stringify(bounds));
      assert(await releaseCards.evaluateAll(nodes=>nodes.every(card=>card.scrollWidth<=card.clientWidth+1&&getComputedStyle(card).borderRadius==='12px')),'Rounded open and closed releases fit at '+width);
      assert(await entry.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Release page fits at '+width);
    }
    const monthToggle=releaseMonths.last().locator('.docs-group-toggle');
    await monthToggle.filter({hasText:'Expand all'}).click();
    assert.equal(await releaseList.locator('details[open]').count(),3);
    await monthToggle.filter({hasText:'Collapse all'}).click();
    assert.equal(await releaseList.locator('details[open]').count(),1);
    assert.equal(await releaseCards.first().getAttribute('open'),'','Collapse affects only the selected month');
    await releaseSearch.fill('cache validation');
    assert.equal(await releaseList.locator('details:visible').count(),1);
    assert.equal(await releaseList.locator('details[open]:visible .release-card-title strong').textContent(),'OSDStage v0.9.0');
    assert.equal(await entry.locator('.docs-search-status').textContent(),'1 matching release');
    assert.deepEqual(await releaseTopics.locator('a:visible .docs-topic-count').allTextContents(),['1']);
    await releaseSearch.fill('v0.9.0-rc');
    assert.equal(await releaseList.locator('details[open]:visible .release-kind').textContent(),'Pre-release');
    await releaseSearch.fill('nomatchingversion');
    assert(await entry.locator('.docs-empty').isVisible());
    const emptyReleaseLink=releaseList.locator('.docs-empty').getByRole('link',{name:'browse all releases on GitHub',exact:true});
    assert.equal(await emptyReleaseLink.getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/releases');
    assert(await emptyReleaseLink.locator('.link-indicator-external').isVisible());
    assert.equal(await releaseCards.locator('summary:visible').count(),0);
    await entry.locator('.docs-search-clear').click();
    assert(await releaseList.locator('.docs-empty').isHidden());
    assert.equal(await releaseList.locator('details:visible').count(),3);
    assert.deepEqual(await releaseCards.evaluateAll(nodes=>nodes.map(el=>el.open)),[true,false,false],'Clear search restores the previous release selection');
    const releaseStatus=entry.locator('#release-status');
    const releaseFallback=releaseStatus.getByRole('link',{name:'View all releases on GitHub',exact:true});
    for (const [status,message] of [[200,'No published releases to display.'],[403,'We couldn’t load the published releases.']]) {
      await entry.unroute(releaseApi);
      await entry.route(releaseApi,route=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:status===200?'[]':'{}'}));
      await entry.reload();
      await releaseFallback.waitFor();
      assert.equal(await releaseStatus.textContent(),message+' View all releases on GitHub');
      assert.equal(await releaseFallback.getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/releases');
      assert(await releaseFallback.locator('.link-indicator-external').isVisible());
      assert(await allReleases.isVisible());
      assert.equal(await releaseSearch.isVisible(),false);
      assert(await changelog.isVisible(),'The changelog remains available without the GitHub feed');
      assert.equal(await releaseCards.count(),0);
    }
    assert.equal(await releaseTopics.isVisible(),false);
    const noScriptReleases=await browser.newPage({javaScriptEnabled:false,viewport:{width:320,height:844}});
    await noScriptReleases.goto(new URL('release-notes.html',homeUrl).href);
    const noScriptStatus=noScriptReleases.locator('#release-status');
    const noScriptLink=noScriptStatus.getByRole('link',{name:'View all releases on GitHub',exact:true});
    assert(await noScriptLink.isVisible());
    assert.equal(await noScriptLink.getAttribute('href'),'https://github.com/roryvossepoel/OSDStage/releases');
    const staticChangelog=noScriptStatus.getByRole('link',{name:'View the full changelog on GitHub',exact:true});
    assert(await staticChangelog.isVisible());
    assert.equal(await staticChangelog.getAttribute('href'),docsBase+'CHANGELOG.md');
    await noScriptReleases.close();
    await entry.goto(homeUrl);
    const hero=entry.locator('.product-hero');
    const kicker=hero.locator('.home-kicker');
    assert.equal(await kicker.textContent(),'Beyond Windows deployment');
    assert.equal(await kicker.evaluate(n=>getComputedStyle(n).textTransform),'uppercase');
    // Keep the original public homepage's distinctive title colors and gradient.
    const titleStyles=await hero.locator('h1').evaluate(n=>{
      const root=document.documentElement, previous=root.getAttribute('data-theme');
      const styles=theme=>{
        root.dataset.theme=theme;
        const heading=getComputedStyle(n), accent=getComputedStyle(n.querySelector('span'));
        return {color:heading.color,gradient:accent.backgroundImage,clip:accent.backgroundClip,fill:accent.webkitTextFillColor,weight:heading.fontWeight};
      };
      try{return {light:styles('light'),dark:styles('dark')};}
      finally{if(previous===null)root.removeAttribute('data-theme');else root.setAttribute('data-theme',previous);}
    });
    assert.equal(titleStyles.light.color,'rgb(19, 47, 44)');
    assert.equal(titleStyles.dark.color,'rgb(220, 233, 231)');
    assert.equal(titleStyles.light.gradient,'linear-gradient(110deg, rgb(22, 112, 78), rgb(19, 157, 136))');
    assert.equal(titleStyles.dark.gradient,'linear-gradient(110deg, rgb(117, 205, 181), rgb(70, 215, 189))');
    for(const style of Object.values(titleStyles)){
      assert.equal(style.clip,'text');
      assert.equal(style.fill,'rgba(0, 0, 0, 0)');
      assert.equal(style.weight,'800');
    }
    assert.equal(await hero.locator('.button.primary').count(),1,'One primary homepage starting point');
    assert.equal(await hero.getByRole('link',{name:'Open Builder'}).getAttribute('href'),'builder/');
    assert.equal(await hero.getByRole('link',{name:'Get started'}).getAttribute('href'),'get-started.html');
    const heroActions=hero.locator('.actions .button');
    assert.deepEqual((await heroActions.locator('.product-action-title').allTextContents()).map(s=>s.trim()),['Open Builder','Get started']);
    assert.equal(await heroActions.locator('.product-action-caption').count(),0);
    assert.equal(await heroActions.first().getAttribute('aria-describedby'),null);
    assert.equal(await heroActions.last().getAttribute('aria-describedby'),null);
    assert.equal(await hero.locator('.product-hero-facts').count(),0);
    assert.equal(await heroActions.locator('svg').count(),0,'Hero actions contain only centered text');
    assert.equal(await hero.locator('.product-preview-code').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(34, 49, 47)');
    assert.match(await hero.locator('.home-lead').textContent(),/PowerShell module/i);
    assert.match(await hero.locator('.home-lead').textContent(),/WinPE/i);
    const heroCatalog=hero.locator('.product-preview-heading').getByRole('link',{name:'Explore catalog',exact:true});
    assert.equal(await heroCatalog.getAttribute('href'),'builder/#/browse');
    assert.equal(await hero.locator('a[href$="#/browse"]').count(),1,'One Catalog link in the Builder example');
    const workflow=entry.locator('.workflow-panel');
    assert.deepEqual(await workflow.locator('h3').allTextContents(),['Deploy Windows','Stage components','Execute staged commands','Continue setup']);
    assert.equal(await workflow.locator('.workflow-phase').nth(1).textContent(),'OSDStage · WinPE');
    assert.equal(await workflow.locator('.workflow-phase').nth(2).textContent(),'Windows 11 · SetupComplete');
    const workflowColors=await workflow.locator('.workflow-number').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));
    assert.equal(workflowColors[0],workflowColors[3],'Outer phases have equal neutral styling');
    assert.notEqual(workflowColors[0],workflowColors[1],'WinPE staging is highlighted');
    assert.notEqual(workflowColors[1],workflowColors[2],'Windows execution visually differs from module staging');
    assert.notEqual(workflowColors[0],workflowColors[2],'Staged command execution receives a lighter accent');
    const heroVisual=hero.locator('.product-hero-preview');
    const panelStyles=await heroVisual.locator('.product-preview-window').evaluate(n=>{
      const root=document.documentElement,previous=root.getAttribute('data-theme');
      const read=theme=>{
        root.dataset.theme=theme;
        const style=getComputedStyle(n);
        return {gradient:style.backgroundImage,border:style.borderStyle,shadow:style.boxShadow};
      };
      try{return {light:read('light'),dark:read('dark')};}
      finally{if(previous===null)root.removeAttribute('data-theme');else root.setAttribute('data-theme',previous);}
    });
    for(const style of Object.values(panelStyles)){
      assert(style.gradient.startsWith('linear-gradient(155deg,'),'Builder preview retains a subtle background gradient');
      assert.equal(style.border,'solid');
      assert.notEqual(style.shadow,'none');
    }
    assert.notEqual(panelStyles.light.gradient,panelStyles.dark.gradient,'Builder preview gradient adapts to both themes');
    assert.deepEqual(await heroVisual.locator('.product-preview-option > span:first-of-type').allTextContents(),['Microsoft 365 Apps','Company Portal','Adobe Acrobat Unified','Windows Update','Start menu','File type associations']);
    assert.deepEqual(await heroVisual.locator('.product-preview-option.selected > span:first-of-type').allTextContents(),['Microsoft 365 Apps','Company Portal','Windows Update']);
    assert.equal(await heroVisual.locator('.product-preview-check').count(),0);
    assert(await heroVisual.locator('.product-code-line').evaluateAll(nodes=>getComputedStyle(nodes[0]).backgroundColor!==getComputedStyle(nodes[1]).backgroundColor));
    assert.deepEqual(await heroVisual.locator('.product-code-line code').allTextContents(),['Add-OSDStageMicrosoft365Apps -Channel MonthlyEnterprise','Add-OSDStageMicrosoftCompanyPortal','Add-OSDStageWindowsUpdate -IncludeDrivers']);
    assert.deepEqual(await heroVisual.locator('.product-code-number').allTextContents(),['1','2','3']);
    const repositoryPills=entry.locator('.home-capabilities .capability').filter({hasText:'Your repository'}).locator('.capability-pills > span');
    assert.deepEqual(await repositoryPills.allTextContents(),['Apps','Scripts','Fonts','Certificates','Drivers','Wallpaper','Lock screen']);
    for(const [label,icon] of [['Wallpaper','wallpaper'],['Lock screen','lockscreen']]){
      assert.equal(await repositoryPills.filter({hasText:label}).locator('img').getAttribute('src'),'metadata/icons/'+icon+'.svg');
    }
    for(const viewport of [{width:1920,height:1080},{width:1366,height:900},{width:1024,height:768},{width:768,height:900},{width:390,height:844},{width:320,height:680}]){
      await entry.setViewportSize(viewport);
      // Wait for the resized viewport to settle, then capture all related bounds
      // from one layout, rather than sequential measurements across reflows.
      await entry.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const layout=await hero.evaluate(el=>{
        const rect=selector=>{const r=el.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
        const visual=el.querySelector('.product-hero-preview');
        return {innerWidth:window.innerWidth,copy:rect('.product-hero-copy'),visual:rect('.product-hero-preview'),tiles:rect('.product-preview-options'),window:rect('.product-preview-window'),terminal:rect('.product-preview-code'),lastTileBottom:Math.max(...Array.from(el.querySelectorAll('.product-preview-option'),node=>node.getBoundingClientRect().bottom)),manual:rect('.actions .button.secondary'),builder:rect('.actions .button.primary'),columns:getComputedStyle(el.querySelector('.product-preview-options')).gridTemplateColumns.split(' ').length,visualFits:visual.scrollWidth<=visual.clientWidth+1,codeFits:el.querySelector('.product-preview-code').scrollWidth<=el.querySelector('.product-preview-code').clientWidth+1,tilesFit:Array.from(el.querySelectorAll('.product-preview-option'),n=>n.scrollWidth<=n.clientWidth+1).every(Boolean),actionsFit:Array.from(el.querySelectorAll('.actions .button'),n=>n.scrollWidth<=n.clientWidth+1).every(Boolean)};
      });
      const {copy,visual,manual,builder,terminal}=layout;
      assert.equal(layout.innerWidth,viewport.width,'Resize applied');
      if(viewport.width>850) assert(copy.right<=visual.x+1,'Desktop hero has two columns');
      else assert(copy.bottom<=visual.y+1,'Narrow hero stacks the illustration below the copy');
      assert(visual.x>=0&&visual.right<=viewport.width+1,'Hero illustration fits viewport');
      assert(layout.visualFits&&layout.codeFits&&layout.tilesFit,'Hero tiles and code do not overflow');
      assert(await heroCatalog.isVisible()&&await heroCatalog.evaluate(link=>{
        const bounds=link.getBoundingClientRect(),heading=link.closest('.product-preview-heading').getBoundingClientRect();
        return bounds.left>=heading.left-1&&bounds.right<=heading.right+1&&bounds.bottom<=heading.bottom+1;
      }),'Explore catalog fits the example at '+viewport.width);
      if(viewport.width>=1366){
        assert(await heroVisual.locator('.product-code-line code').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height<=parseFloat(getComputedStyle(n).lineHeight)+1)),'PowerShell commands remain single-line on wide desktop');
        const heading=await hero.locator('h1').evaluate(n=>({width:n.clientWidth,scrollWidth:n.scrollWidth,height:n.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(n).lineHeight),fontWeight:getComputedStyle(n).fontWeight,fontSize:parseFloat(getComputedStyle(n).fontSize),letterSpacing:parseFloat(getComputedStyle(n).letterSpacing)}));
        assert.equal(heading.fontWeight,'800','Preserve the bold display typography');
        assert(Math.abs(heading.letterSpacing+heading.fontSize*.055)<.02,'Preserve the original compact letter spacing');
        assert(Math.abs(heading.lineHeight-heading.fontSize*1.06)<.02,'Preserve the original title line height');
        // The large editorial headline may intentionally wrap the opening phrase.
        assert(heading.height<=4*heading.lineHeight+1&&heading.scrollWidth<=heading.width+1,'Hero headline fits up to four lines on wide desktop: '+JSON.stringify({viewport:viewport.width,...heading}));
      }
      assert.equal(layout.columns,2,'Illustration retains a two-column tile grid');
      assert(layout.lastTileBottom<=terminal.y+1&&terminal.y<layout.window.bottom,'Code panel overlaps the window without obscuring any tile');
      if(viewport.width>350){
        assert(builder.right<=manual.x+1,'Builder is left of Get started');
        assert(Math.abs(manual.height-builder.height)<1,'Hero actions match height');
      }else assert(builder.bottom<=manual.y+1,'Builder is first when hero actions stack on very narrow screens');
      assert(layout.actionsFit,'Hero actions fit without overflow');
      const workflowLayout=await workflow.evaluate(panel=>{
        const grid=panel.querySelector('.workflow-steps'),hero=document.querySelector('.product-hero'),visual=hero.querySelector('.product-hero-preview'),step=grid.firstElementChild,next=step.nextElementSibling;
        const badge=step.querySelector('.workflow-number'),nextBadge=next.querySelector('.workflow-number'),a=badge.getBoundingClientRect(),b=nextBadge.getBoundingClientRect(),s=step.getBoundingClientRect(),arrow=getComputedStyle(step,'::after');
        const center=s.left+parseFloat(arrow.left)+parseFloat(arrow.width)/2,arrowY=s.top+parseFloat(arrow.top)+parseFloat(arrow.height)/2;
        return {columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,room:panel.getBoundingClientRect().top-visual.getBoundingClientRect().bottom,stepsFit:grid.scrollWidth<=grid.clientWidth+1&&Array.from(grid.children).every(step=>Array.from(step.children).every(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=step.getBoundingClientRect().right+1)),connector:arrow.content,markerSize:a.width,phaseFont:parseFloat(getComputedStyle(step.querySelector('.workflow-phase')).fontSize),bodyFont:parseFloat(getComputedStyle(step.querySelector('p:last-child')).fontSize),arrowCenterError:Math.abs(center-(a.right+b.left)/2),arrowVerticalError:Math.abs(arrowY-(a.top+a.height/2)),arrowWidth:parseFloat(arrow.width)};
      });
      assert.equal(workflowLayout.columns,viewport.width>1180?4:viewport.width>600?2:1,'Workflow columns adapt to the viewport');
      assert(workflowLayout.stepsFit,'Workflow content fits without overflow at '+viewport.width+'px: '+JSON.stringify(workflowLayout));
      assert(workflowLayout.room>=(viewport.width>850?103:55),'Workflow remains separated from the hero illustration');
      assert(workflowLayout.markerSize>=46&&workflowLayout.phaseFont>=13.5&&workflowLayout.bodyFont>=15,'Workflow uses readable markers and supporting typography');
      if(viewport.width>1180){
        assert.equal(workflowLayout.connector,'""','Desktop steps are connected by a decorative arrow');
        assert(workflowLayout.arrowCenterError<1.5&&workflowLayout.arrowVerticalError<1.5&&workflowLayout.arrowWidth>=40,'Arrows are centered between step markers: '+JSON.stringify(workflowLayout));
      }else assert.equal(workflowLayout.connector,'none','Desktop connectors do not wrap across rows');
      const sectionLabels=await entry.locator('.home-section .eyebrow').evaluateAll(nodes=>nodes.map(node=>{
        const style=getComputedStyle(node);return {size:style.fontSize,weight:style.fontWeight,spacing:style.letterSpacing};
      }));
      assert(sectionLabels.length===3&&sectionLabels.every(label=>JSON.stringify(label)===JSON.stringify(sectionLabels[0]))&&parseFloat(sectionLabels[0].size)>=13,'All homepage section labels share the same readable typography: '+JSON.stringify(sectionLabels));
      const featureLayout=await entry.locator('.home-capabilities').evaluate(section=>{
        const cards=Array.from(section.querySelectorAll('.capability'));
        const bounds=cards.map(card=>card.getBoundingClientRect());
        const rowTops=cards.map(card=>Array.from(card.children).map(n=>n.getBoundingClientRect().top));
        const fits=cards.every((card,i)=>Array.from(card.querySelectorAll('h3,p,.capability-sample,.capability-pills,.cache-example,.cache-source-row')).every(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=bounds[i].right+1));
        const icons=Array.from(section.querySelectorAll('.capability-pills img'));
        const font=selector=>Math.min(...Array.from(section.querySelectorAll(selector),n=>parseFloat(getComputedStyle(n).fontSize)));
        const pills=Array.from(section.querySelectorAll('.capability-pills>span'));
        const balanced=pills.every(n=>{const style=getComputedStyle(n),height=n.getBoundingClientRect().height,size=parseFloat(style.fontSize);return size>=13.3&&size<=14&&height>=30&&height<=34;});
        const readable=balanced&&font('.cache-source-row small')>=13.5&&font('.cache-state')>=12.4&&font('.capability > a')>=15.8&&icons.every(img=>img.getBoundingClientRect().width>=18&&img.getBoundingClientRect().width<=19);
        return {readable,fits,iconCount:icons.length,iconsReady:icons.every(img=>img.complete&&img.naturalWidth>0),rowsAligned:rowTops[0].every((top,i)=>rowTops.every(row=>Math.abs(row[i]-top)<1.5))};
      });
      assert(featureLayout.fits&&featureLayout.readable,'Capability cards are readable and fit without overflow: '+JSON.stringify(featureLayout));
      assert(featureLayout.iconCount===15&&featureLayout.iconsReady,'Capability cards use the bundled icons');
      if(viewport.width>850) assert(featureLayout.rowsAligned,'Capability card rows align: '+JSON.stringify(featureLayout));
      assert.equal(await entry.locator('.platform-command').count(),0,'The redundant staging example is absent from the homepage');
      assert.equal(await entry.locator('.home-start').count(),0,'The redundant installation section is absent from the homepage');
      assert.equal(await entry.locator('main > section:last-of-type').getAttribute('aria-labelledby'),'report-title','The delivery report is the final homepage section');
      const reportLayout=await entry.locator('.report-showcase').evaluate(section=>{
        const preview=section.querySelector('.report-preview'),metrics=preview.querySelector('.report-preview-metrics');
        const font=selector=>Math.min(...Array.from(section.querySelectorAll(selector),node=>parseFloat(getComputedStyle(node).fontSize)));
        const readable=font('.report-preview-row')>=15.8&&font('.report-preview-row small')>=14.3&&font('.report-preview-metrics span')>=14.3&&font('.report-pill')>=13.2&&font('.report-preview-link')>=15.6;
        return {readable,fits:section.scrollWidth<=section.clientWidth+1&&preview.scrollWidth<=preview.clientWidth+1&&metrics.scrollWidth<=metrics.clientWidth+1,rows:Array.from(preview.querySelectorAll('.report-preview-row')).every(row=>row.scrollWidth<=row.clientWidth+1),benefits:section.querySelectorAll('.report-benefits li').length};
      });
      assert(reportLayout.readable&&reportLayout.fits&&reportLayout.rows&&reportLayout.benefits===3,'Homepage delivery report remains compact and readable: '+JSON.stringify(reportLayout));
      const badge=await kicker.evaluate(n=>({visible:n.getBoundingClientRect().height>0,fits:n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=n.closest('.product-hero-copy').getBoundingClientRect().right+1,above:n.getBoundingClientRect().bottom<=n.nextElementSibling.getBoundingClientRect().top}));
      assert(badge.visible&&badge.fits&&badge.above,'Homepage badge is visible, fits, and stays above the headline');
      assert(manual.height>=44&&builder.height>=44&&manual.height<=60&&builder.height<=60,'Compact, accessible hero action heights');
      assert(await hero.locator('img').evaluateAll(imgs=>imgs.every(img=>img.complete&&img.naturalWidth>0)),'Hero uses bundled component icons');
    }
    await entry.setViewportSize({width:1366,height:900});
    await heroCatalog.click();
    await entry.locator('#workspace-items .workspace-card').first().waitFor();
    assert.equal(await entry.locator('#workspace-page-title').textContent(),'Component catalog');
    assert.equal(await entry.locator('#browse-create').textContent(),'Open Builder');
    const browseButton=entry.locator('#browse-create');
    const browseBounds=await browseButton.boundingBox();
    for(const part of ['#browse-create-label','svg[aria-hidden="true"]']){
      const bounds=await browseButton.locator(part).boundingBox();
      assert(Math.abs(bounds.y+bounds.height/2-browseBounds.y-browseBounds.height/2)<1,part+' should be centered in Open Builder');
    }
    assert.equal(await entry.locator('#browse-create').getAttribute('href'),'#/start');
    await checkSiteLinks(entry);
    const builderNav=navigation.locator('[data-workspace-nav="builder"]');
    assert.equal(await builderNav.getAttribute('aria-current'),null);
    assert.equal(await docsToggle.getAttribute('aria-current'),'page');
    assert.equal(await entry.locator('#workspace-explore').isVisible(),false);
    await entry.mouse.move(0,0);
    assert.deepEqual(await activeStyle(builderNav),inactiveTint);
    assert.deepEqual(await activeStyle(docsToggle),activeTint);
    await docsToggle.click();
    assert.deepEqual(await activeStyle(builderNav),inactiveTint);
    assert.deepEqual(await activeStyle(docsToggle),activeTint);
    await entry.keyboard.press('Escape');
    assert.equal(await docsMenu.isVisible(),false);
    await builderNav.hover();
    assert.deepEqual(await activeStyle(builderNav),activeTint);
    // Regression: a full-width select must never consume the search field's grid column.
    const checkCatalogToolbar=async(p,width,expectedControls)=>{
      await p.setViewportSize({width,height:900});
      const geometry=await p.locator('.workspace-catalog-toolbar').evaluate(toolbar=>{
        const area=toolbar.getBoundingClientRect();
        const controls=[...toolbar.querySelectorAll('input,select')].filter(el=>!el.hidden&&el.getBoundingClientRect().width>0);
        const rects=controls.map(el=>{const b=el.getBoundingClientRect();return {id:el.id,left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};});
        const inside=rects.every(r=>r.left>=area.left-1&&r.right<=area.right+1&&r.height>=47);
        const overlap=rects.some((a,i)=>rects.slice(i+1).some(b=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1));
        return {areaWidth:area.width,rects,inside,overlap,scrollWidth:document.documentElement.scrollWidth,viewport:innerWidth};
      });
      assert.equal(geometry.rects.length,expectedControls,JSON.stringify(geometry));
      assert(geometry.inside&&!geometry.overlap&&geometry.scrollWidth<=geometry.viewport+1,JSON.stringify(geometry));
      const [search,...filters]=geometry.rects;
      assert(search.id==='workspace-search'&&search.width>=Math.min(220,geometry.areaWidth-1),'Search must be usable: '+JSON.stringify(geometry));
      if(geometry.areaWidth>680){
        assert(filters.every(f=>Math.abs(f.top-search.top)<1),'Desktop search and filters align: '+JSON.stringify(geometry));
      }else{
        assert(Math.abs(search.width-geometry.areaWidth)<1&&filters.every(f=>f.top>=search.bottom+8),'Narrow search is full-width above filters: '+JSON.stringify(geometry));
      }
    };
    for(const width of [1920,1366,1024,768,390,320])await checkCatalogToolbar(entry,width,2);
    await entry.setViewportSize({width:1366,height:900});
    const catalogSidebar=entry.locator('.catalog-sidebar');
    assert.equal(await entry.locator('#components-intro').isVisible(),false);
    assert.equal(await entry.locator('#workspace-arch-note').isVisible(),false);
    const listBox=await entry.locator('.catalog-results').boundingBox();
    const sidebarBox=await catalogSidebar.boundingBox();
    assert(sidebarBox.x+sidebarBox.width<listBox.x,'Categories sit beside the catalog on desktop');
    assert.equal(await entry.locator('[data-workspace-category="all"] .category-count').textContent(),'41');
    assert.equal(await entry.locator('.workspace-card.is-browse').first().evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
    const filterBox=await entry.locator('#workspace-search').boundingBox();
    const categoryBox=await entry.locator('[data-workspace-category="all"]').boundingBox();
    assert(Math.abs(filterBox.y-categoryBox.y)<1,'First category and search align');
    const browseOfficeCard=entry.locator('.workspace-card.is-browse[data-component-key="Built-in:Microsoft365Apps"]');
    await browseOfficeCard.click();
    await browseOfficeCard.locator('[data-positioned="true"]:popover-open').waitFor();
    const checkComponentDetails=async (card,stacked)=>{
      const panel=card.locator('[data-positioned="true"]:popover-open');
      assert(await panel.evaluate(el=>Math.abs(el.getBoundingClientRect().width-Math.min(420,innerWidth-24))<1));
      assert.equal(await panel.locator('.component-heading + .field-help-copy > .workspace-component-command + .workspace-component-meta').count(),1,
        'The command precedes the technical details in both views');
      assert(await panel.getByRole('link',{name:'Documentation',exact:true}).evaluate(link=>{
        const area=link.closest('.field-help-body').getBoundingClientRect(),b=link.getBoundingClientRect();
        return b.top>=area.top-1&&b.bottom<=area.bottom+1&&b.bottom<=innerHeight;
      }),'Documentation is visible without scrolling through metadata');
      const fits=await panel.locator('.workspace-component-meta').evaluate((list,stacked)=>{
        const bounds=list.getBoundingClientRect();
        return [...list.querySelectorAll('dt')].every(label=>{
          const value=label.nextElementSibling;
          const a=label.getBoundingClientRect(),b=value.getBoundingClientRect();
          return b.right<=bounds.right+1 && value.scrollWidth<=value.clientWidth+1 &&
            (stacked ? b.top>=a.bottom-1 && Math.abs(b.width-bounds.width)<1 : b.left>=a.right && Math.abs(b.top-a.top)<1);
        });
      },stacked);
      assert(fits,stacked?'Values use the full width below their labels':'Desktop details keep two columns');
    };
    const checkCommandCopy=async (p,card,expected)=>{
      await p.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(p.url()).origin});
      await p.bringToFront();
      const copyCommand=card.getByRole('button',{name:'Copy PowerShell command',exact:true});
      await copyCommand.click();
      await copyCommand.locator('svg').waitFor();
      assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),expected);
      assert.equal(await card.locator('.workspace-component-command [role="status"]').textContent(),'PowerShell command copied.');
      assert.equal(await card.locator(':popover-open').count(),1);
    };
    await checkComponentDetails(browseOfficeCard,false);
    assert.equal(await browseOfficeCard.locator('dt:text-is("Sync phase") + dd').textContent(),'PreInstall (SetupComplete)');
    assert.equal(await browseOfficeCard.locator('dt:text-is("Acquisition") + dd').textContent(),'Office Deployment Tool');
    assert.equal(await entry.locator('#workspace-items [data-open-builder]').count(),0);
    await checkCommandCopy(entry,browseOfficeCard,'Add-OSDStageMicrosoft365Apps');
    await entry.keyboard.press('Escape');
    await entry.setViewportSize({width:390,height:844});
    await browseOfficeCard.click();
    await browseOfficeCard.locator('[data-positioned="true"]:popover-open').waitFor();
    await checkComponentDetails(browseOfficeCard,true);
    await entry.keyboard.press('Escape');
    await entry.locator('#browse-category').selectOption('drivers');
    await entry.locator('#workspace-search').fill('Drivers');
    assert.equal(await entry.locator('#workspace-catalog-title').textContent(),'Drivers');
    assert.equal(await entry.locator('#workspace-items .workspace-card').count(),1);
    assert.equal(await entry.locator('#workspace-items .workspace-card-unavailable').textContent(),'Repository required');
    assert.equal(await entry.locator('#workspace-items .workspace-card-unavailable a').count(),0);
    assert.equal(await entry.locator('#workspace-items [data-open-builder]').count(),0,'Repository placeholders are never added');
    assert.equal(await entry.locator('#workspace-items .workspace-copy-command').count(),0,'No copy button without a command');
    const driverToggle=entry.locator('#workspace-items .field-help-toggle');
    await driverToggle.press('Enter');
    const driverDetails=entry.locator('#workspace-items [data-positioned="true"]:popover-open');
    await driverDetails.waitFor();
    assert(await driverDetails.getByRole('link',{name:'Documentation'}).isVisible());
    await driverDetails.getByRole('button',{name:'Connect catalog',exact:true}).click();
    assert.equal(await driverDetails.count(),0);
    assert(await entry.locator('#workspace-url').evaluate(el=>el===document.activeElement));
    await entry.keyboard.press('Escape');
    await entry.waitForFunction(()=>document.activeElement.matches('#workspace-items .field-help-toggle'));
    assert.equal(await entry.locator('#browse-category').inputValue(),'drivers');
    assert.equal(await entry.locator('#workspace-search').inputValue(),'Drivers');
    await entry.locator('#workspace-search').fill('');
    await entry.locator('#browse-category').selectOption('all');
    await entry.locator('#workspace-architecture-filter').selectOption({label:'Architecture-neutral'});
    assert.equal(await entry.locator('#workspace-architecture-filter').inputValue(),'any');
    assert.equal(await entry.locator('[data-component-key="Built-in:WindowsUpdate"]').count(),1);
    assert.equal(await entry.locator('[data-component-key="Built-in:WindowsUpdate"] dt:text-is("Architecture") + dd').textContent(),'Architecture-neutral');
    assert.equal(await entry.locator('[data-component-key="Built-in:WindowsUpdate"] dt:text-is("Sync phase") + dd').textContent(),'Not required');
    assert.equal(await entry.locator('[data-component-key="Built-in:WindowsUpdate"] dt:text-is("Acquisition") + dd').textContent(),'Built-in PowerShell script');
    assert.equal(await entry.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),0);
    await entry.locator('#workspace-architecture-filter').selectOption('');
    await entry.setViewportSize({width:1366,height:900});
    await entry.locator('#workspace-search').fill('7-Zip');
    assert.equal(await entry.locator('#workspace-items .workspace-card').count(),1);
    await entry.locator('#workspace-search').fill('');
    await entry.locator('#workspace-architecture-filter').selectOption('x86');
    assert.equal(await entry.locator('[data-component-key="Built-in:DotNetDesktopRuntime"]').count(),1);
    assert.equal(await entry.locator('[data-component-key="Built-in:MicrosoftCompanyPortal"]').count(),0);
    await builderNav.click();
    await entry.locator('#foundation-view').waitFor({state:'visible'});
    assert.equal(await builderNav.getAttribute('aria-current'),'page');
    assert.equal(await docsToggle.getAttribute('aria-current'),null);
    await entry.mouse.move(0,0);
    assert.deepEqual(await activeStyle(builderNav),activeTint);
    assert.deepEqual(await activeStyle(docsToggle),inactiveTint);
    const exploreCatalog=p=>p.locator('#workspace-navigation').getByRole('link',{name:'Explore catalog',exact:true});
    assert.equal(await exploreCatalog(entry).getAttribute('href'),'#/browse');
    await exploreCatalog(entry).click();
    await entry.locator('#browse-create').waitFor();
    assert.match(await entry.locator('#browse-create').textContent(),/Return to Builder/);
    assert.equal(await entry.locator('#browse-create').getAttribute('href'),'#/start');
    await entry.locator('#browse-create').click();
    await entry.locator('#foundation-view').waitFor({state:'visible'});
    assert.equal(await entry.locator('#workspace-architecture-filter').isVisible(),false);
    // Visiting the Catalog never queues an editor or bypasses Foundation.
    await entry.locator('#base-final').selectOption('Reboot');
    await exploreCatalog(entry).click();
    await entry.locator('#workspace-architecture-filter').selectOption('');
    const inspectComponent=async(p,key)=>{
      const card=p.locator('[data-component-key="'+key+'"].is-browse');
      await card.locator('.field-help-toggle').click();
      const panel=card.locator('[data-positioned="true"]:popover-open');
      await panel.waitFor();
      assert.equal(await panel.getByRole('button',{name:/Open in Builder/i}).count(),0);
      assert.equal(await panel.locator('.component-links button').count(),0);
      assert(await panel.getByRole('link',{name:'Documentation',exact:true}).isVisible());
      assert(await panel.getByRole('button',{name:'Copy PowerShell command',exact:true}).isVisible());
      await p.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
    };
    await inspectComponent(entry,'Built-in:ZoomWorkplace');
    await entry.locator('#browse-create').click();
    await entry.locator('#foundation-view').waitFor();
    assert.equal(await entry.locator('#base-final').inputValue(),'Reboot');
    await entry.locator('#foundation-continue').click();
    await entry.locator('#repository-continue').click();
    await entry.locator('#choose-view').waitFor();
    assert.equal(await entry.locator('#app-dialog[open], #inline-editor[open]').count(),0);
    assert.equal(await entry.locator('#selection-count').textContent(),'0 items');
    await exploreCatalog(entry).click();
    await entry.locator('#workspace-search').fill('Taskbar');
    await inspectComponent(entry,'Built-in:Taskbar');
    await entry.locator('#browse-create').click();
    await entry.locator('#choose-view').waitFor();
    assert.equal(await entry.locator('#app-dialog[open], #inline-editor[open]').count(),0);
    assert.equal(await entry.locator('#selection-count').textContent(),'0 items');
    await entry.goto(homeUrl);
    await entry.locator('.product-hero').getByRole('link',{name:'Open Builder'}).click();
    await entry.locator('#foundation-view').waitFor({state:'visible'});
    const builderUrl=new URL('builder/',homeUrl).href;
    assert.equal(entry.url(),builderUrl);
    assert.equal(await entry.locator('#workspace-landing').isVisible(),false);
    assert.equal(await entry.locator('#start-step').getAttribute('aria-current'),'step');
    // Back to the clean Builder URL should keep unsaved Foundation choices.
    await entry.locator('#base-final').selectOption('Reboot');
    await exploreCatalog(entry).click();
    await entry.locator('#browse-create').waitFor();
    assert.equal(entry.url(),builderUrl+'#/browse');
    await entry.goBack();
    await entry.locator('#foundation-view').waitFor();
    assert.equal(entry.url(),builderUrl);
    assert.equal(await entry.locator('#base-final').inputValue(),'Reboot');
    await entry.goForward();
    await entry.locator('#browse-create').waitFor();
    assert.equal(entry.url(),builderUrl+'#/browse');
    // Both old entry points must preserve queries and deep links, normalizing Start.
    for(const [path,target,visible] of [
      ['workspace-preview/','','#foundation-view'],
      ['workspace-preview/index.html#/start','','#foundation-view'],
      ['workspace-preview/?from=old#/browse','?from=old#/browse','#browse-create'],
      ['workspace-preview/index.html#/landing','#/landing','#workspace-landing'],
    ]){
      await entry.goto(new URL(path,homeUrl).href,{waitUntil:'commit'});
      await entry.waitForURL(builderUrl+target);
      await entry.locator(visible).waitFor({state:'visible'});
      assert.equal(entry.url(),builderUrl+target,path);
    }
    await entry.close();
    await page.goto(builderUrl+'#/landing');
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
      return {main:measure('main'),intro:measure('.page-intro'),eyebrow:measure('.page-intro .eyebrow:not([hidden])'),title:measure('.page-intro h1'),lead:measure('.page-intro .lead')};
    });
    const [landingStyle,guideStyle]=await Promise.all([pageStyle(page),pageStyle(guides)]);
    // The title shares the Guides intro row with search. Compare the full row to Builder.
    assert.equal((await guides.locator('.docs-intro').boundingBox()).width,landingStyle.intro.width,'Guides intro width');
    for(const key of ['main','intro','eyebrow','title','lead']){
      for(const field of ['x','width','font','size','weight','letterSpacing','lineHeight','padding','color']){
        if(field==='width'&&['intro','eyebrow','title','lead'].includes(key))continue;
        if(key==='lead'&&field==='color'){
          assert.equal(guideStyle.lead.color,'rgb(79, 98, 105)','Darker lead on the mint reading surface');
          continue;
        }
        assert.equal(landingStyle[key][field],guideStyle[key][field],key+' '+field);
      }
    }
    // Builder and Guides share the light surface while keeping their own dark backgrounds.
    const themePage=await browser.newPage({viewport:{width:1366,height:900}});
    await themePage.goto('http://127.0.0.1:'+server.address().port+'/builder/');
    await themePage.locator('#foundation-view').waitFor({state:'visible'});
    const background=p=>p.evaluate(()=>{
      const body=getComputedStyle(document.body),main=getComputedStyle(document.querySelector('main'));
      const dots=getComputedStyle(document.body,'::before');
      const pattern=dots.content==='none'?'none':dots.backgroundImage;
      return {image:body.backgroundImage,color:body.backgroundColor,pattern,mainColor:main.backgroundColor,mainImage:main.backgroundImage};
    });
    for(const [preference,scheme] of [['light','dark'],['dark','light'],['system','light'],['system','dark']]){
      await Promise.all([themePage,guides].map(async p=>{
        await p.emulateMedia({colorScheme:scheme});
        await p.locator('[data-theme-mode="'+preference+'"]').evaluate(el=>el.click());
        const footer=p.locator('.site-footer');
        assert.equal(await footer.locator('[aria-pressed="true"]').getAttribute('data-theme-mode'),preference);
        assert(await footer.evaluate(el=>getComputedStyle(el.querySelector('.footer-brand p')).color===getComputedStyle(el).color),'Footer description uses footer contrast in every theme');
      }));
      const expected=await background(guides),actual=await background(themePage);
      const effective=preference==='system'?scheme:preference;
      if(effective==='dark'){
        assert(expected.image.startsWith('linear-gradient(135deg, rgb(17, 43, 37)'),preference+'/'+scheme+' Guides gradient');
        assert.equal((actual.image.match(/radial-gradient/g)||[]).length,2);
        assert.equal(actual.color,'rgb(16, 27, 32)');
        assert.equal(actual.pattern,'none');
      }else{
        assert.equal(actual.image,expected.image,'Builder shares the Guides background');
        assert.equal((actual.image.match(/radial-gradient/g)||[]).length,3);
        assert(actual.image.includes('linear-gradient'));
        assert.equal(actual.color,'rgb(245, 250, 247)');
        assert(actual.pattern.includes('radial-gradient'));
      }
      assert.equal(actual.color,expected.color);
      assert.equal(actual.pattern,expected.pattern);
      assert.equal(actual.mainColor,'rgba(0, 0, 0, 0)','Main must not cover the background');
      assert.equal(actual.mainImage,'none');
      const fieldColor=await themePage.locator('#base-moduleSource').evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(fieldColor,effective==='dark'?'rgb(16, 27, 32)':'rgb(255, 255, 255)','Form controls retain a solid theme surface');
    }
    const builderRoute=themePage.url();
    await themePage.getByRole('button',{name:'Back to top',exact:true}).click();
    assert.equal(themePage.url(),builderRoute);
    assert(await themePage.evaluate(()=>scrollY===0&&document.activeElement.matches('.nav-wrap > .brand')),'Back to top restores focus without changing Builder route');
    await themePage.close();
    await guides.close();
    // All public content shells use the homepage's exact horizontal geometry.
    const reference=await browser.newPage();
    const compare=await browser.newPage();
    await compare.route(releaseApi,route=>route.fulfill({status:403,headers:{'access-control-allow-origin':'*'}}));
    const baseAddress='http://127.0.0.1:'+server.address().port+'/';
    const bounds=async p=>p.evaluate(()=>{
      const inset=selector=>{
        const el=document.querySelector(selector),s=getComputedStyle(el),b=el.getBoundingClientRect();
        return [b.left+parseFloat(s.paddingLeft),b.right-parseFloat(s.paddingRight)];
      };
      return {main:inset('main'),nav:inset('.nav-wrap'),footer:inset('.footer-main'),utility:inset('.footer-utility'),width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth};
    });
    for(const width of [1920,1366,1024,768,390,320]){
      await reference.setViewportSize({width,height:900});
      await compare.setViewportSize({width,height:900});
      await reference.goto(baseAddress+'index.html');
      const expected=await bounds(reference);
      const surface=await background(reference);
      assert.equal(surface.pattern!=='none',width>=1024,'Wide screens only show the edge pattern');
      const gutter=width<=600?16:width<=850?24:32;
      const inset=Math.max(gutter,(expected.width-1400)/2);
      for(const section of ['main','nav','footer','utility']){
        assert(Math.abs(expected[section][0]-inset)<1&&Math.abs(expected[section][1]-(expected.width-inset))<1,'Shared 1400px content shell and responsive gutters: '+JSON.stringify({width,inset,expected,section}));
      }
      const band=await reference.evaluate(()=>{
        const section=document.querySelector('.home-capabilities').getBoundingClientRect();
        const grid=document.querySelector('.home-capabilities .capability-grid').getBoundingClientRect();
        return {left:section.left,right:section.right,gridLeft:grid.left,gridRight:grid.right};
      });
      assert(Math.abs(band.left)<1&&Math.abs(band.right-expected.width)<1&&Math.abs(band.gridLeft-inset)<1&&Math.abs(band.gridRight-(expected.width-inset))<1,'Full-bleed chapter aligned to the shared content: '+JSON.stringify({width,band,inset}));
      const homeSeparation=await reference.evaluate(()=>({gap:document.querySelector('.site-footer').getBoundingClientRect().top-document.querySelector('.home-main').getBoundingClientRect().bottom,bottomSpace:parseFloat(getComputedStyle(document.querySelector('.home-page .report-showcase')).paddingBottom),labels:[...document.querySelectorAll('.home-section .eyebrow')].map(e=>getComputedStyle(e).fontSize)}));
      assert(homeSeparation.gap>=-1&&homeSeparation.gap<=1&&homeSeparation.bottomSpace>=40,'Delivery report closes the homepage with comfortable space before the footer: '+JSON.stringify(homeSeparation));
      assert.equal(new Set(homeSeparation.labels).size,1,'Homepage section labels use the same scale');
      assert(expected.scrollWidth<=expected.width+1,'Homepage horizontal overflow');
      const footerLayout=await reference.locator('.site-footer').evaluate(footer=>{
        const main=footer.querySelector('.footer-main'),columns=Array.from(main.querySelectorAll('nav')),brand=main.querySelector('.footer-brand');
        const b=brand.getBoundingClientRect(),r=columns.map(n=>n.getBoundingClientRect());
        const center=n=>{const box=n.getBoundingClientRect();return box.top+box.height/2;};
        const aligned=columns.every(n=>Math.abs(center(brand.querySelector('.brand'))-center(n.querySelector('.footer-heading')))<1);
        const links=Array.from(main.querySelectorAll('nav a'));
        return {links:links.length,aligned,columnsAligned:Math.abs(r[0].top-r[1].top)<1.5,columnsDistinct:r[0].right<=r[1].left+1,brandStacked:b.bottom<=r[0].top+1,fit:main.scrollWidth<=main.clientWidth+1&&links.every(n=>n.scrollWidth<=n.clientWidth+1),externalIndicators:main.querySelectorAll('nav .link-indicator-external').length};
      });
      assert(footerLayout.links===11&&footerLayout.columnsAligned&&footerLayout.columnsDistinct&&footerLayout.fit&&footerLayout.externalIndicators===4,'Footer preserves every link in balanced columns: '+JSON.stringify(footerLayout));
      if(width>850) assert(footerLayout.aligned,'Footer wordmark and both column headings share a centerline');
      if(width<=850) assert(footerLayout.brandStacked,'Mobile and tablet footer show the brand above both navigation groups');
      for(const path of ['get-started.html','guides.html','faq.html','report.html','release-notes.html','catalog/index.html','builder/#/landing']){
        await compare.goto(baseAddress+path);
        if(width===1366)await checkSiteLinks(compare);
        const pageSurface=await background(compare);
        for(const key of ['image','color','pattern'])assert.equal(pageSurface[key],surface[key],path+' shared light surface '+key+' at '+width);
        const actual=await bounds(compare);
        if(path==='report.html'){
          const report=await compare.evaluate(()=>{
            const minFont=selector=>Math.min(...[...document.querySelectorAll(selector)].map(e=>parseFloat(getComputedStyle(e).fontSize)));
            return {rows:document.querySelectorAll('.report-preview-row').length,detail:minFont('.report-preview-row small'),metric:minFont('.report-preview-metrics span'),badge:minFont('.report-pill'),copy:minFont('.report-content article p:not(.eyebrow),.report-status-grid article p'),code:minFont('.report-access-item pre code'),cards:document.querySelectorAll('.report-content article').length,states:document.querySelectorAll('.report-status-grid article').length,access:document.querySelectorAll('.report-access-item').length,examples:document.querySelectorAll('.report-access-item .text-link').length,icons:[...document.querySelectorAll('.report-card-category img')].every(e=>e.complete&&e.naturalWidth>0)};
          });
          assert(report.rows===4&&report.cards===3&&report.states===3&&report.access===2&&report.examples===2&&report.icons,JSON.stringify(report));
          assert(report.detail>=13.9&&report.metric>=13.9&&report.badge>=12.9&&report.copy>=15.9&&report.code>=14.9,JSON.stringify(report));
        }
        for(const section of ['main','nav','footer','utility']){
          for(let side=0;side<2;side++)assert(Math.abs(actual[section][side]-expected.main[side])<1,path+' '+width+' '+section+' '+JSON.stringify({expected,actual}));
        }
        // Verify expanded page panels use the content width, not the retired 960px cap.
        const panel=await compare.evaluate(()=>{
          const el=document.querySelector('.workspace-landing,.docs-layout,.quickstart-layout,.steps,.report-showcase,.catalog-page .toolbar');
          if(!el)return null;
          const b=el.getBoundingClientRect(),m=document.querySelector('main').getBoundingClientRect(),s=getComputedStyle(document.querySelector('main'));
          return {left:b.left,right:b.right,expectedLeft:m.left+parseFloat(s.paddingLeft),expectedRight:m.right-parseFloat(s.paddingRight)};
        });
        if(['guides.html','faq.html','release-notes.html'].includes(path))assert(panel,path+' must have a documentation layout');
        if(panel)assert(Math.abs(panel.left-panel.expectedLeft)<1&&Math.abs(panel.right-panel.expectedRight)<1,path+' '+width+' panel '+JSON.stringify(panel));
        assert(actual.scrollWidth<=actual.width+1,path+' '+width+' horizontal overflow');
      }
    }
    await reference.close();await compare.close();
    // The report page has its own accessible palette, including syntax tokens.
    const reportPage=await browser.newPage({viewport:{width:1366,height:900}});
    await reportPage.goto(baseAddress+'report.html');
    assert.equal(await reportPage.locator('.report-access-item pre[tabindex="0"]').count(),2);
    assert.equal(await reportPage.locator('#open-report > .report-access-copy code').filter({hasText:'ReportId'}).count(),1);
    const formatLinks=await reportPage.locator('.report-access-item .report-access-copy .text-link').evaluateAll(nodes=>
      nodes.map(a=>[a.closest('.report-access-copy').querySelector('h3').id,a.getAttribute('href'),a.hasAttribute('download')]));
    assert.deepEqual(formatLinks,[
      ['report-html-title','examples/DeliveryReport.html',false],
      ['report-json-title','examples/DeliveryReport.json',true]
    ]);
    const reportLinks=await reportPage.locator('.report-page main p a').evaluateAll(nodes=>nodes.map(a=>getComputedStyle(a).textDecorationLine));
    assert(reportLinks.length && reportLinks.every(line=>line.includes('underline')));
    for(const [preference,scheme] of [['light','dark'],['dark','light'],['system','light'],['system','dark']]){
      await reportPage.emulateMedia({colorScheme:scheme});
      await reportPage.locator('[data-theme-mode="'+preference+'"]').evaluate(el=>el.click());
      const palette=await reportPage.evaluate(()=>{
        const rgb=value=>(value.match(/[\d.]+/g)||[]).map(Number);
        const luminance=color=>color.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
        const background=el=>{
          for(let node=el;node;node=node.parentElement){
            if(node.matches('.report-status-section,.report-access'))return rgb(getComputedStyle(node,'::before').backgroundColor);
            const c=rgb(getComputedStyle(node).backgroundColor);
            if(c.length===3||(c.length===4&&c[3]>=.99))return c;
          }
          return [255,255,255];
        };
        const selectors=['.report-showcase-copy h1 span','.report-showcase-copy>p','.report-preview-heading>span','.report-preview-body .preview-label','.report-preview h2','.report-preview-note','.report-preview-metrics strong','.report-preview-metrics span','.report-preview-row>span','.report-preview-row small','.report-preview-link','.report-status-section>h2','.report-status-section>p','.report-status-grid h3','.report-status-grid p','.report-pill','.report-content h3','.report-content article p','.report-access-copy h3','.report-access-copy p','.report-access-item .code-heading span','.report-access-item .copy-code','.report-access-item pre code','.report-access-item pre code [class^="ps-"]','.report-context>p','.report-access-item .text-link'];
        const nodes=[...new Set(selectors.flatMap(q=>[...document.querySelectorAll(q)]))];
        return {count:nodes.length,failures:nodes.map(el=>{const fg=rgb(getComputedStyle(el).color),bg=background(el),a=luminance(fg),b=luminance(bg);return {text:el.textContent.trim().slice(0,85),fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};}).filter(x=>!(x.ratio>=4.5)),codeTokens:document.querySelectorAll('.report-access-item pre code [class^="ps-"]').length};
      });
      assert(palette.count>40&&palette.codeTokens>10&&palette.failures.length===0,preference+'/'+scheme+' contrast: '+JSON.stringify(palette));
    }
    for(const width of [1920,1366,1024,768,390,320]){
      await reportPage.setViewportSize({width,height:900});
      await checkCopyButtons(reportPage,2);
      const layout=await reportPage.evaluate(()=>{
        const elements=[...document.querySelectorAll('.report-preview,.report-preview-row,.report-preview-metrics,.report-preview-metrics>div,.report-features article,.report-status-grid article,.report-access-item,.report-access-item .code-block,.report-context')];
        return {fits:document.documentElement.scrollWidth<=innerWidth+1,clipped:elements.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName),copyButtons:[...document.querySelectorAll('.report-access-item .copy-code')].map(e=>e.getBoundingClientRect().height),metrics:[...document.querySelectorAll('.report-preview-metrics>div')].map(e=>e.getBoundingClientRect().width),heading:getComputedStyle(document.querySelector('.report-preview h2')).fontSize};
      });
      assert(layout.fits&&layout.clipped.length===0&&layout.copyButtons.every(h=>h>=44),width+' report layout: '+JSON.stringify(layout));
    }
    assert(await reportPage.locator('.report-access-item pre code').evaluateAll(nodes=>nodes.every(code=>code.classList.contains('numbered-code')&&code.querySelectorAll('.code-line').length===code.textContent.split('\n').length&&getComputedStyle(code.querySelector('.code-line:nth-child(2)')).backgroundColor!==getComputedStyle(code.querySelector('.code-line')).backgroundColor)));
    await reportPage.close();
    // Validate the actual standalone report, not only the website preview card.
    const offline=await browser.newPage({viewport:{width:1366,height:900}});
    const exampleUrl=baseAddress+'examples/DeliveryReport.html';
    const requests=[];
    offline.on('request',req=>requests.push(req.url()));
    await offline.goto(exampleUrl);
    const exampleTables=await offline.locator('table').allTextContents();
    const approvedMark=await fs.readFile(path.join(root,'assets/mark.svg'),'utf8');
    const checkReportMarks=async()=>{
      const checks=await offline.evaluate(svg=>{
        const template=document.createElement('template');
        template.innerHTML=svg.trim();
        const reference=template.content.querySelector('svg');
        const normalized=el=>el.innerHTML.replace(/>\s+</g,'><').trim();
        return ['header','overview','footer'].map((section,i)=>{
          const container=document.querySelector(['.site-header','.execution-card','.site-footer'][i]);
          const marks=container.querySelectorAll('svg.brand-mark');
          if(marks.length!==1)return false;
          const logo=marks[0],box=logo.getBoundingClientRect();
          return box.width>=24 && box.width===box.height && getComputedStyle(logo).visibility==='visible' &&
            logo.getAttribute('aria-hidden')==='true' && logo.getAttribute('focusable')==='false' &&
            logo.getAttribute('viewBox')===reference.getAttribute('viewBox') &&
            normalized(logo).replaceAll('report-'+section+'-','')===normalized(reference);
        });
      },approvedMark);
      assert.deepEqual(checks,[true,true,true],'The report must embed the approved mark in all three locations');
    };
    const reportTargets=[exampleUrl];
    // Preview CI renders a fictional JSON report with the runtime generator.
    if(process.env.OSDSTAGE_REPORT_GENERATED)reportTargets.push(require('node:url').pathToFileURL(process.env.OSDSTAGE_REPORT_GENERATED).href);
    for(const target of reportTargets){
      requests.length=0;
      await offline.goto(target);
      assert.deepEqual(await offline.locator('table').allTextContents(),exampleTables,'Runtime and sample table values must match');
      for(const scheme of ['light','dark']){
        await offline.emulateMedia({colorScheme:scheme});
        for(const width of [1920,1366,1024,768,390,320]){
          await offline.setViewportSize({width,height:900});
          await checkReportMarks();
          const result=await offline.evaluate(()=>{
            const rgb=s=>(s.match(/[\d.]+/g)||[]).map(Number);
            const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
            const bg=e=>{for(let n=e;n;n=n.parentElement){let c=rgb(getComputedStyle(n).backgroundColor);if(c.length===3||c[3]>=.99)return c}return [255,255,255]};
            const selectors='h1,h1 span,h2,h3,p,.eyebrow,.brand,.header-label,.badge,.status,th,td,summary,.metric,.metric strong,dt,dd,.footer-links a';
            const failures=[];const textNodes=[...document.querySelectorAll(selectors)].filter(e=>e.getClientRects().length);
            for(const e of textNodes){const a=lum(rgb(getComputedStyle(e).color)),b=lum(bg(e)),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(ratio<4.5)failures.push([e.textContent,ratio])}
            const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);
            return {fits:document.documentElement.scrollWidth<=innerWidth+1,failures,count:textNodes.length,uniqueIds:new Set(ids).size===ids.length,tableMin:Math.min(...[...document.querySelectorAll('td')].map(e=>parseFloat(getComputedStyle(e).fontSize))),summaryMin:Math.min(...[...document.querySelectorAll('summary')].map(e=>e.getBoundingClientRect().height)),clipped:[...document.querySelectorAll('.metric,.execution-card,section.panel,details')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)};
          });
          assert(result.fits&&result.uniqueIds&&result.count>50&&result.failures.length===0&&result.tableMin>=16&&result.summaryMin>=44&&result.clipped.length===0,JSON.stringify({target,scheme,width,result}));
        }
      }
      const disclosure=offline.locator('details.component-details').first();
      await disclosure.locator('summary').click();
      assert(await disclosure.getAttribute('open')!==null,'Component evidence must be expandable without scripts');
      assert(requests.every(url=>url===target),'Standalone report must not load other resources: '+JSON.stringify(requests));
      await offline.emulateMedia({colorScheme:'dark',media:'print'});
      await checkReportMarks();
      assert.equal(await offline.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)','Print stays light');
      await offline.emulateMedia({media:'screen'});
    }
    await offline.close();
    // Check fully expanded documentation as well as the collapsed navigation.
    const docsPage=await browser.newPage({viewport:{width:1366,height:900}});
    for(const docPath of ['get-started.html','guides.html','faq.html']){
      const expectedCodeBlocks={'get-started.html':5,'guides.html':23,'faq.html':1}[docPath];
      await docsPage.emulateMedia({colorScheme:'light'});
      await docsPage.goto(baseAddress+docPath);
      if(docPath==='get-started.html'){
        const cards=docsPage.locator('.quickstart-content :is(#prerequisites.quickstart-context,.instruction,.quickstart-next,.quickstart-report)');
        assert.equal(await cards.count(),6);
        for(const style of await cards.evaluateAll(readingCardStyles))assert.deepEqual(style,readingCard,'Get started uses the shared card surface');
        const layout=await cards.evaluateAll(cards=>{
          const rail=document.querySelector('.quickstart-sidebar'), content=document.querySelector('.quickstart-content');
          const links=[...document.querySelectorAll('.quickstart-toc a')];
          const current=getComputedStyle(links.find(a=>a.hasAttribute('aria-current')));
          const steps=cards.filter(card=>card.matches('.instruction'));
          const aligned=steps.every(section=>{
            const p=section.querySelector('p').getBoundingClientRect(),code=section.querySelector('.code-block').getBoundingClientRect();
            return Math.abs(p.x-code.x)<=1&&p.right<=code.right+1&&p.width<=800;
          });
          const bounds=cards.map(card=>card.getBoundingClientRect());
          return {rail:getComputedStyle(rail).position,railRight:rail.getBoundingClientRect().right,contentLeft:content.getBoundingClientRect().left,
            activeText:current.color,activeFill:current.backgroundColor,stepCount:steps.length,aligned,
            minGap:Math.min(...bounds.slice(1).map((b,i)=>b.top-bounds[i].bottom)),
            minPadding:Math.min(...cards.flatMap(card=>['Top','Right','Bottom','Left'].map(side=>parseFloat(getComputedStyle(card)['padding'+side])))),
            codeGap:parseFloat(getComputedStyle(document.querySelector('.code-block')).marginTop),links:links.length,
            linked:links.every(a=>document.getElementById(a.hash.slice(1))),targets:links.every(a=>a.getBoundingClientRect().height>=44)};
        });
        assert(layout.rail==='sticky'&&layout.railRight<layout.contentLeft&&layout.links===6&&layout.linked&&layout.targets,JSON.stringify(layout));
        assert.equal(layout.activeText,'rgb(255, 255, 255)');
        assert.equal(layout.activeFill,'rgb(20, 100, 81)');
        assert(layout.aligned&&layout.minGap>=16&&layout.minPadding>=20&&layout.stepCount===3&&layout.codeGap>=18,JSON.stringify(layout));
        await docsPage.setViewportSize({width:1536,height:1440});
        for(const target of ['#first-boot','#results','#first-boot','#install']){
          await docsPage.locator('.quickstart-toc a[href="'+target+'"]').click();
          await docsPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          assert.equal(await docsPage.locator('.quickstart-toc a[aria-current]').getAttribute('href'),target);
        }
        await docsPage.setViewportSize({width:1366,height:900});
      }
      if(docPath==='get-started.html'||docPath==='guides.html'){
        const code=await docsPage.evaluate(async()=>{
          const raw=new DOMParser().parseFromString(await (await fetch(location.href)).text(),'text/html');
          const originals=[...raw.querySelectorAll('.code-block pre code')].map(e=>e.textContent);
          return [...document.querySelectorAll('.code-block pre code')].map((e,i)=>({
            unchanged:e.textContent===originals[i],lines:e.querySelectorAll('.code-line').length,
            expected:originals[i].split('\n').length,
            numbered:getComputedStyle(e.querySelector('.code-line'),'::before').content!=='none',
            striped:!e.querySelector('.code-line:nth-child(2)')||getComputedStyle(e.querySelector('.code-line:nth-child(2)')).backgroundColor!==getComputedStyle(e.querySelector('.code-line')).backgroundColor,
            highlighted:e.querySelectorAll('[class^="ps-"]').length>0
          }));
        });
        assert(code.length===expectedCodeBlocks&&code.every(x=>x.unchanged&&x.lines===x.expected&&x.numbered&&x.striped&&x.highlighted),JSON.stringify(code));
      }
      if(docPath==='get-started.html'){
        await docsPage.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(docsPage.url()).origin});
        const blocks=docsPage.locator('.code-block pre code');
        const scripts=await blocks.allTextContents();
        assert.equal(scripts.length,5);
        assert.match(scripts[0],/^Install-Module OSDStage -Repository PSGallery -Scope CurrentUser -Force -SkipPublisherCheck -ErrorAction Stop$/m);
        assert.equal(await docsPage.locator('.copy-code').count(),scripts.length);
        const labels=docsPage.locator('#prerequisites li');
        assert.deepEqual(await labels.allTextContents(),['Windows 11','Windows PE','Internet access']);
        assert.equal(await labels.locator('svg[aria-hidden="true"]').count(),3);
        await docsPage.locator('#results details').evaluate(el=>el.open=true);
        // Each Copy button must still write just its own snippet, including the two report examples.
        for(const [index,snippet] of scripts.entries()){
          await docsPage.locator('.copy-code').nth(index).click();
          await docsPage.waitForFunction(async value=>(await navigator.clipboard.readText())===value,snippet);
        }
      }
      if(docPath==='faq.html'||docPath==='guides.html'){
        const topics=docsPage.locator('.docs-layout .docs-sidebar .docs-topics');
        const list=docsPage.locator('.docs-layout .docs-list');
        const first=list.locator('details').first();
        assert(await docsPage.locator('.docs-intro .page-intro').isVisible(),docPath+' introduction');
        assert(await docsPage.locator('.docs-intro .docs-search').isVisible(),docPath+' search');
        for(const width of [390,1366]){
          await docsPage.setViewportSize({width,height:900});
          await docsPage.evaluate(()=>document.fonts.ready);
          const nav=await topics.boundingBox(),content=await list.boundingBox();
          if(width===390)assert(nav.y+nav.height<=content.y+1,docPath+' topics sit above the list on phones');
          else assert(nav.x+nav.width<=content.x+1&&nav.y<content.y+content.height&&content.y<nav.y+nav.height,docPath+' topics sit beside the list on desktop');
          for(const open of [false,true]){
            assert.equal(await first.evaluate(el=>el.open),open,docPath+' initial and expanded states');
            await docsPage.mouse.move(0,0);
            assert.deepEqual((await first.evaluateAll(readingCardStyles))[0],readingCard,docPath+' '+width+' shared card surface, open='+open);
            await first.locator('summary').click();
          }
        }
      }
      if(docPath==='faq.html'){
        const search=docsPage.getByRole('searchbox',{name:'Search FAQ'});
        await search.waitFor();
        const all=await docsPage.locator('.faq-list details').count();
        const first=docsPage.locator('.faq-list details').first();
        const topics=docsPage.locator('.docs-topics');
        const groups=docsPage.locator('.faq-list .docs-group');
        await topics.locator('a').nth(1).click();
        await docsPage.waitForFunction(()=>document.querySelectorAll('.docs-topics a')[1].getAttribute('aria-current')==='location');
        assert.equal(await topics.locator('a[aria-current="location"]').count(),1);
        const group=groups.first(),toggle=group.locator('button.docs-group-toggle');
        const other=groups.nth(1).locator('details').first();
        await other.locator('summary').click();
        await first.locator('summary').click();
        await group.locator('details summary').nth(1).click();
        assert.equal(await group.locator('details[open]').count(),2,'Allow multiple answers to stay open');
        await toggle.filter({hasText:'Expand all'}).click();
        assert.equal(await group.locator('details[open]').count(),await group.locator('details').count());
        assert.equal(await groups.nth(1).locator('details[open]').count(),1);
        await toggle.filter({hasText:'Collapse all'}).click();
        assert.equal(await group.locator('details[open]').count(),0);
        assert.equal(await other.getAttribute('open'),'','Collapse only the selected topic');
        await first.locator('summary').click();
        await search.fill('cache');
        const cacheAnswers=await docsPage.locator('.faq-list details:visible').allTextContents();
        assert(cacheAnswers.length>0&&cacheAnswers.every(text=>/cache/i.test(text)),'Prefer matching answers over an entire topic');
        const totals=await topics.locator('a:visible .docs-topic-count').allTextContents();
        assert.equal(totals.reduce((sum,n)=>sum+Number(n),0),cacheAnswers.length);
        await search.fill('configured Windows Update source');
        assert.equal(await docsPage.locator('.faq-list details:visible').count(),1);
        assert.equal(await docsPage.locator('.faq-list details[open]:visible summary').textContent(),'What network access does OSDStage need?');
        assert.equal(await docsPage.locator('.docs-search-status').textContent(),'1 matching question');
        assert.equal(await docsPage.locator('.docs-topics a:visible').count(),1);
        await search.fill('recovery script');
        const recovery=docsPage.locator('#manual-recovery');
        assert(await recovery.getByText('Shift + F10',{exact:true}).isVisible());
        assert(await recovery.locator('pre').isVisible());
        const faqViewport=docsPage.viewportSize();
        await docsPage.setViewportSize({width:320,height:844});
        assert(await recovery.locator('pre').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Keep -PlanOnly visible on phones');
        await docsPage.setViewportSize(faqViewport);
        const plan=await recovery.locator('pre code').textContent();
        assert.equal(plan,String.raw`& "$env:windir\Temp\OSDStage\Retry-OSDStage.ps1" -PlanOnly`);
        await recovery.locator('.copy-code').click();
        await docsPage.waitForFunction(async value=>(await navigator.clipboard.readText())===value,plan);
        await search.fill('doesnotexistabcdef');
        assert.equal(await docsPage.locator('.faq-list details:visible').count(),0);
        assert(await docsPage.locator('.docs-empty').isVisible());
        await docsPage.getByRole('button',{name:'Clear search'}).click();
        assert.equal(await docsPage.locator('.faq-list details:visible').count(),all);
        assert.equal(await first.getAttribute('open'),'');
        assert.equal(await other.getAttribute('open'),'');
        assert.equal(await docsPage.locator('.faq-list details[open]').count(),2,'Clearing search restores the prior answers');
        await other.locator('summary').click();
        const topic=docsPage.locator('.docs-topics a').first();
        await topic.hover();
        assert.equal(await topic.evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
        await first.locator('summary').click();
      }
      if(docPath==='guides.html'){
        const search=docsPage.getByRole('searchbox',{name:'Search documentation'}),list=docsPage.locator('.guide-list');
        assert.equal(await docsPage.locator('.documentation-links a').count(),9);
        const all=await list.locator('details').count();
        assert.equal(await docsPage.locator('main > .reference-note, main > .report-callout').count(),0);
        const results=list.locator('.docs-group[aria-labelledby="deployment-completion"] > #deployment-results');
        assert(await results.isVisible());
        assert.equal(await results.getAttribute('open'),null);
        await search.fill('DeliveryReport.json');
        assert.equal(await list.locator('details:visible').count(),1);
        assert(await results.locator('a[href="report.html"]').isVisible());
        assert(await results.locator('a[href="troubleshooting.html"]').isVisible());
        await docsPage.getByRole('button',{name:'Clear search'}).click();
        await search.fill('Get-Help');
        assert(await list.locator('#apps[open]').isVisible());
        await docsPage.getByRole('button',{name:'Clear search'}).click();
        await search.fill('Add-OSDStageWiFiProfile');
        assert.equal(await list.locator('details:visible').count(),1);
        assert(await list.locator('#wifi[open]').isVisible(),'Search includes the Wi-Fi command in guide code');
        const wifi=list.locator('#wifi[open]');
        const wifiWarning=wifi.locator('[role="note"]');
        assert(await wifiWarning.isVisible());
        assert.match(await wifiWarning.locator('strong').innerText(),/Not recommended for production/);
        assert.match(await wifiWarning.innerText(),/plain text during staging/);
        const wifiExamples=wifi.locator('[role="note"] ~ .code-block');
        assert.equal(await wifiExamples.count(),2,'Warn before both Wi-Fi examples');
        await docsPage.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(docsPage.url()).origin});
        for(const [index,parameter] of ['-Password $WiFiPassword','-Path "$PSScriptRoot\\Files\\WiFi.xml"'].entries()){
          const block=wifiExamples.nth(index);
          const snippet=await block.locator('pre code').textContent();
          assert(snippet.includes(parameter));
          await block.locator('.copy-code').click();
          await docsPage.waitForFunction(async value=>(await navigator.clipboard.readText())===value,snippet);
        }
        await docsPage.getByRole('button',{name:'Clear search'}).click();
        assert.equal(await list.locator('details:visible').count(),all);
        assert.equal(await list.locator('details[open]').count(),0,'Clearing search restores collapsed guides');
        const group=list.locator('.docs-group').first(),toggle=group.locator('button.docs-group-toggle');
        await toggle.filter({hasText:'Expand all'}).click();
        assert.equal(await group.locator('details[open]').count(),await group.locator('details').count());
        assert.equal(await list.locator('details[open]').count(),await group.locator('details').count(),'Only the selected guide topic expands');
        await toggle.filter({hasText:'Collapse all'}).click();
        assert.equal(await list.locator('details[open]').count(),0,'Collapse guides before testing the repository link');
        await docsPage.locator('.documentation-links a[href="#repository"]').click();
        await docsPage.locator('#repository[open]').waitFor({state:'visible',timeout:5000});
        await search.fill('Add-OSDStageWiFiProfile');
        assert.equal(await docsPage.locator('.docs-search-status').textContent(),'1 matching guide');
        await docsPage.locator('.documentation-links a[href="#repository"]').click();
        assert.equal(await search.inputValue(),'','A direct guide link clears a conflicting search');
        assert(await list.locator('#repository[open]').isVisible());
        for (const [term,id] of [['Intune','cache'],['CompanyFonts','repository']]) {
          await search.fill(term);
          await list.locator('a[href="#'+id+'"]:visible').click();
          await list.locator('#'+id+'[open]').waitFor({state:'visible',timeout:5000});
          assert.equal(await search.inputValue(),'');
          // Clearing the filter can reveal the guide before hashchange moves focus.
          await list.locator('#'+id+'[open] > summary:focus').waitFor({state:'visible',timeout:5000});
        }
      }
      await docsPage.locator('main details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
      // A section can still be translating after the anchor/clipboard interactions.
      // Measure the final 44px targets, not a fractional animation frame.
      await docsPage.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await Promise.allSettled(document.getAnimations().filter(a=>a.animationName==='section-enter').map(a=>a.finished));
      });
      for(const width of [1366,390,320]){
        await docsPage.setViewportSize({width,height:900});
        await checkCopyButtons(docsPage,expectedCodeBlocks);
        if(docPath==='get-started.html'){
          const icons=await docsPage.locator('#prerequisites li svg').evaluateAll(nodes=>nodes.map(el=>{
            const {x,y,width,height}=el.getBoundingClientRect();
            return {x,y,width,height};
          }));
          assert(icons.length===3&&icons.every((icon,i)=>icon.width>0&&icon.height>0&&
            Math.abs(icon.y-icons[0].y)<1&&(!i||icon.x>icons[i-1].x)),JSON.stringify({width,icons}));
        }
      }
      for(const [preference,scheme] of [['light','dark'],['dark','light'],['system','light'],['system','dark']]){
        await docsPage.emulateMedia({colorScheme:scheme});
        await docsPage.locator('[data-theme-mode="'+preference+'"]').evaluate(el=>el.click());
        for(const width of [1920,1366,1024,768,390,320]){
          await docsPage.setViewportSize({width,height:900});
          const result=await docsPage.evaluate(()=>{
            const rgb=s=>(s.match(/[\d.]+/g)||[]).map(Number);
            const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
            const bg=e=>{for(let n=e;n;n=n.parentElement){let c=rgb(getComputedStyle(n).backgroundColor);if(c.length===3||c[3]>=.99)return c}return [255,255,255]};
            const selectors='.page-intro .eyebrow,.instruction p,.instruction .where,.guide-body p,.guide-body li,.guide-body .where,.guide summary strong,.guide summary small,.faq-list summary,.faq-list details>p,.docs-topics a,.documentation-links a,.docs-group-toggle,.docs-search-label,.quickstart-context li,.quickstart-context p,.quickstart-toc a,.quickstart-resources a,.quickstart-note,.quickstart-section-label>span:first-child,.quickstart-section-label .where,.quickstart-results dt,.quickstart-results dd,.quickstart-results small,.quickstart-report p,.quickstart-next p,.code-heading span,.copy-code,.code-block pre code,.code-block pre code [class^="ps-"]';
            const nodes=[...document.querySelectorAll(selectors)].filter(e=>e.getClientRects().length);
            const failures=nodes.map(e=>{const a=lum(rgb(getComputedStyle(e).color)),b=lum(bg(e));return {text:e.textContent.trim().slice(0,100),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};}).filter(x=>x.ratio<4.5);
            const minFont=q=>Math.min(...[...document.querySelectorAll(q)].filter(e=>e.getClientRects().length).map(e=>parseFloat(getComputedStyle(e).fontSize)));
            const targets=[...document.querySelectorAll('main .copy-code,main .docs-topics a,main .documentation-links a,main .docs-group-toggle:not([hidden]),main summary')];
            const panels=[...document.querySelectorAll('.instruction,.quickstart-context,.quickstart-next,.quickstart-report,.guide,.faq-list details,.documentation-links a,.docs-list .code-block pre')];
            return {fits:document.documentElement.scrollWidth<=innerWidth+1,clipped:panels.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.className),failures,count:nodes.length,copy:minFont('.instruction p,.guide-body p,.faq-list details>p'),code:minFont('.code-block pre code'),shortTargets:targets.filter(e=>e.getBoundingClientRect().height<44).map(e=>[e.className,e.textContent.trim().slice(0,40),e.getBoundingClientRect().height])};
          });
          assert(result.fits&&result.clipped.length===0&&result.failures.length===0&&result.count>10&&result.copy>=15.9&&result.code>=(docPath==='get-started.html'?13.9:14.9)&&result.shortTargets.length===0,docPath+' '+preference+'/'+scheme+' '+width+' '+JSON.stringify(result));
        }
      }
    }
    await docsPage.goto(baseAddress+'builder/');
    await docsPage.locator('#workspace-steps').waitFor();
    for(const width of [320,390,500,680]){
      await docsPage.setViewportSize({width,height:844});
      const labels=await docsPage.evaluate(async()=>{
        const faces=await document.fonts.load('650 14px Inter');
        const steps=[...document.querySelectorAll('#workspace-steps a')];
        return {loaded:faces.length>0,whole:steps.every(step=>{
          const text=step.lastChild,range=document.createRange();
          for(const match of text.textContent.matchAll(/\S+/g)){
            range.setStart(text,match.index);
            range.setEnd(text,match.index+match[0].length);
            if(range.getClientRects().length!==1)return false;
          }
          return step.scrollWidth<=step.clientWidth+1;
        })};
      });
      assert(labels.loaded&&labels.whole,'Load the local font and keep Builder step names intact at '+width+'px');
      if(width>=500){
        const tops=await docsPage.locator('#workspace-steps a').evaluateAll(steps=>steps.map(step=>{
          const label=document.createRange();
          label.selectNodeContents(step.lastChild);
          return [step.firstElementChild.getBoundingClientRect().top,label.getBoundingClientRect().top];
        }));
        for(const top of tops)assert.deepEqual(top,tops[0],'Align badges and first lines at '+width+'px');
      }
    }
    // On desktops some steps scroll and others fit. Neither the active step
    // nor the scrollbar should change the layout of the navigation.
    assert.equal(await docsPage.evaluate(()=>getComputedStyle(document.documentElement).scrollbarGutter),'stable');
    const stepPositions=new Map();
    for(const [step,action] of [['start'],['repository','#foundation-continue'],['choose','#repository-continue'],['review','#review-step']]){
      if(action)await docsPage.locator(action).click();
      await docsPage.locator('#'+step+'-step[aria-current="step"]').waitFor();
      for(const width of [1092,1552]){
        await docsPage.setViewportSize({width,height:1450});
        const layout=await docsPage.locator('#workspace-steps a').evaluateAll(steps=>steps.map(step=>{
          const box=step.getBoundingClientRect(),badge=step.firstElementChild.getBoundingClientRect();
          const range=document.createRange();
          range.selectNodeContents(step.lastChild);
          const text=range.getBoundingClientRect(),center=box.top+box.height/2;
          return {x:box.x,y:box.y+scrollY,width:box.width,height:box.height,
            centered:[badge,text].every(b=>Math.abs(b.top+b.height/2-center)<0.6)};
        }));
        assert.equal(layout.length,4);
        assert(layout.every(b=>b.centered&&b.y===layout[0].y),'Center all step labels in one row at '+width+'px '+step);
        if(step==='start')stepPositions.set(width,layout);
        else assert.deepEqual(layout,stepPositions.get(width),'Stable step positions at '+width+'px '+step);
      }
    }
    await docsPage.close();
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
    // Keep the accepted catalog's findings independent of the closed connection dialog.
    const partialUrl=origin+'/partial/catalog.json';
    const partialHeaders={'access-control-allow-origin':'*'};
    await page.route(partialUrl,route=>route.fulfill({headers:partialHeaders,json:{
      SchemaVersion:2,Packages:[catalog.Packages[1],
        {Id:'WrongId',Architectures:[{Architecture:'x64',Manifest:'x64/manifest.json'}]},
        {Id:'Restricted',Architectures:[{Architecture:'arm64',Manifest:'restricted/manifest.json'}]}]
    }}),{times:1});
    await page.route(origin+'/partial/restricted/manifest.json',route=>route.fulfill({status:403,headers:partialHeaders,body:''}),{times:1});
    const catalogFindings=page.locator('#workspace-catalog-findings');
    const findingsList=page.locator('#workspace-catalog-findings-list');
    await page.locator('[data-workspace-category="fonts"]').click();
    const fontPlaceholder=page.locator('[data-component-key="Repository type:fonts"]');
    await fontPlaceholder.locator('.field-help-toggle').click();
    await fontPlaceholder.locator('[data-positioned="true"]:popover-open').waitFor();
    await fontPlaceholder.getByRole('button',{name:'Connect catalog',exact:true}).press('Enter');
    await page.locator('#workspace-url').fill(partialUrl);
    await page.locator('#workspace-load').click();
    await page.locator('#workspace-findings-title').click();
    const originalFindings=await page.locator('#workspace-findings-list p').allInnerTexts();
    assert.deepEqual(originalFindings,['WrongId · x64\nError: Manifest ID does not match the catalog.','Restricted · arm64\nNot verified: HTTP 403']);
    await page.getByRole('button',{name:'Connect valid packages',exact:true}).click();
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await page.waitForFunction(()=>!document.getElementById('workspace-findings-list').childElementCount);
    assert.equal(await page.locator('#project-notice').textContent(),'');
    assert(await page.locator('#workspace-search').evaluate(el=>el===document.activeElement));
    assert.equal(await page.locator('#browse-category').inputValue(),'fonts');
    assert.equal(await page.locator('#workspace-items [data-connect-catalog]').count(),0);
    assert.equal(await page.locator('#workspace-items .workspace-card h3').innerText(),'FixtureFont');
    assert.equal(await catalogFindings.locator('summary').innerText(),'Validation details (2 variants)');
    assert(await findingsList.isHidden());
    await catalogFindings.locator('summary').press('Enter');
    await findingsList.waitFor();
    assert.deepEqual(await findingsList.locator('p').allInnerTexts(),originalFindings);
    await page.locator('#catalog-connect').click();
    assert.equal(await page.locator('#project-notice').textContent(),'Catalog disconnected.');
    assert(await catalogFindings.isHidden());
    assert.equal(await findingsList.textContent(),'');
    await page.locator('[data-workspace-category="all"]').click();
    await page.locator('#browse-create').focus();
    await page.keyboard.press('Enter');
    await page.locator('#foundation-view').waitFor({state:'visible'});
    assert.equal(await page.locator('#foundation-title').evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('#foundation-title').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    assert.equal(await page.locator('#foundation-view').evaluate(el=>document.activeElement===el),false);
    await page.keyboard.press('Tab');
    const helpModuleSource=page.getByRole('button',{name:'Help: Module source',exact:true});
    assert(await helpModuleSource.evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Enter');
    const moduleSourcePopup=page.locator('#help-moduleSource');
    await page.locator('#help-moduleSource[data-positioned="true"]:popover-open').waitFor();
    assert.match(await moduleSourcePopup.textContent(),/PowerShell Gallery downloads OSDStage during Windows deployment in WinPE/);
    assert.match(await moduleSourcePopup.textContent(),/-SkipPublisherCheck/);
    assert.match(await moduleSourcePopup.textContent(),/Local module loads OSDStage from a module folder you provide/);
    await page.keyboard.press('Escape');
    assert(await moduleSourcePopup.isHidden());
    assert(await helpModuleSource.evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#base-moduleSource').evaluate(el=>document.activeElement===el),true);
    assert.notEqual(await page.locator('#base-moduleSource').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    assert.equal(await page.locator('#base-version-choice option[value="current"]').textContent(),'Current');
    assert.equal(await page.locator('#base-final option[value="None"]').textContent(),'None');
    const moduleVersionHelp=await page.locator('#help-version-choice').textContent();
    assert.match(moduleVersionHelp,/Current installs the latest stable version of OSDStage from PowerShell Gallery when the script runs/);
    assert.match(moduleVersionHelp,/Specific version installs the exact version you specify/);
    const finalActionHelp=await page.locator('#help-final').textContent();
    assert.match(finalActionHelp,/None \(default\) leaves the device running, even if an update requires a restart/);
    assert.match(finalActionHelp,/Reboot restarts the device after a successful deployment/);
    assert.match(finalActionHelp,/Shutdown turns off the device after a successful deployment/);
    assert.match(finalActionHelp,/If deployment fails, OSDStage skips the selected action/);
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
    const emptySelection=page.locator('#selection-empty');
    assert.equal(await emptySelection.innerText(),'Components you add in step 3 will appear here.');
    assert.ok(await emptySelection.isVisible());
    const wizardStyle=await pageStyle(page);
    for(const key of ['main','intro','eyebrow','title']){
      for(const field of ['x','width','font','size','weight','letterSpacing','lineHeight','padding','color']){
        assert.equal(wizardStyle[key][field],landingStyle[key][field],'Wizard typography '+key+' '+field);
      }
    }
    const stepNumbers=await page.locator('#workspace-steps a > span').evaluateAll(nodes=>nodes.map(el=>{
      const s=getComputedStyle(el),b=el.getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(el);
      const adjusted=range.getBoundingClientRect();
      const originalPadding=el.style.padding;
      el.style.padding='0';
      const neutral=range.getBoundingClientRect(), neutralBadge=el.getBoundingClientRect();
      el.style.padding=originalPadding;
      return {number:el.textContent.trim(),width:b.width,height:b.height,lineHeight:parseFloat(s.lineHeight),fontSize:parseFloat(s.fontSize),align:s.alignItems,justify:s.justifyItems,padding:s.padding,boxSizing:s.boxSizing,lift:neutral.top-adjusted.top,badgeUnchanged:Math.abs(neutralBadge.top-b.top)<0.1&&Math.abs(neutralBadge.left-b.left)<0.1&&Math.abs(neutralBadge.width-b.width)<0.1&&Math.abs(neutralBadge.height-b.height)<0.1};
    }));
    assert.deepEqual(stepNumbers.map(n=>n.number),['1','2','3','4']);
    assert(stepNumbers.every(n=>Math.abs(n.width-n.height)<0.5&&n.lineHeight===n.fontSize&&n.align==='center'&&n.justify==='center'&&n.padding==='0px 0px 2px'&&n.boxSizing==='border-box'&&Math.abs(n.lift-1)<0.1&&n.badgeUnchanged),JSON.stringify(stepNumbers));
    await page.locator('#repository-step').hover();
    assert.equal(await page.locator('#repository-step').evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
    const overview=await page.locator('.workspace-overview-link').boundingBox(),steps=await page.locator('#workspace-steps').boundingBox();
    assert(overview.x>=steps.x+steps.width,'Overview link must be separate from steps');
    const surfaces=await page.evaluate(()=>{
      const cart=document.getElementById('project-summary'), result=[];
      const theme=document.documentElement.dataset.theme||'system';
      const switchTheme=mode=>document.querySelector('[data-theme-mode="'+mode+'"]').click();
      for(const mode of ['light','dark']){
        switchTheme(mode);
        const steps=[...document.querySelectorAll('#workspace-steps a')];
        const active=steps.find(s=>s.hasAttribute('aria-current'));
        const rest=steps.filter(s=>s!==active);
        result.push({cart:getComputedStyle(cart).backgroundColor,active:getComputedStyle(active).backgroundColor,
          others:rest.map(x=>getComputedStyle(x).backgroundColor)});
      }
      switchTheme(theme);
      return result;
    });
    assert.equal(surfaces[0].cart,'rgb(255, 255, 255)');
    assert.notEqual(surfaces[0].cart,surfaces[1].cart);
    assert(surfaces.every(s=>s.others.length===3&&s.others.every(c=>c!==s.active&&c!=='rgba(0, 0, 0, 0)')),JSON.stringify(surfaces));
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
    assert.equal(await intro.textContent(),'The default settings are recommended for most deployments.');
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
    const cleanupCopy=await page.locator('#help-cleanup').textContent();
    assert(cleanupCopy.includes('%SystemRoot%\\Temp\\OSDStage'));
    assert.match(cleanupCopy,/Clean up \(default\) removes temporary deployment files/);
    assert.match(cleanupCopy,/Keep for inspection retains these files for troubleshooting/);
    assert.match(cleanupCopy,/The staging folder is retained after a failed deployment or manual recovery/);
    assert.match(cleanupCopy,/The USB cache remains unaffected/);
    assert.equal(await page.locator('#help-cleanup').getByRole('link',{name:/View cleanup policy/}).getAttribute('href'),docsBase+'docs/runtime.md#cleanup-policy');
    assert.equal(await cleanupHelp.locator('svg').evaluate(el=>getComputedStyle(el).width),'22px');
    assert.equal(await page.locator('#help-cleanup').evaluate(el=>Math.round(el.getBoundingClientRect().width)),360);
    await page.keyboard.press('Escape');
    const logFolder=page.locator('#base-logDirectory'),resultsFolder=page.locator('#base-resultDirectory');
    assert.equal(await logFolder.inputValue(),'');
    assert.equal(await resultsFolder.inputValue(),'');
    assert.equal(await logFolder.getAttribute('placeholder'),'%ProgramData%\\OSDStage\\Logs');
    assert.equal(await resultsFolder.getAttribute('placeholder'),'%ProgramData%\\OSDStage\\Results');
    await page.getByRole('button',{name:'Help: Log folder',exact:true}).click();
    await opened('#help-logDirectory');
    const logHelp=page.locator('#help-logDirectory');
    assert.deepEqual(await logHelp.locator('code').allTextContents(),[await logFolder.getAttribute('placeholder'),'Runtime.log']);
    assert.match(await logHelp.textContent(),/Leave it empty to keep the default location/);
    assert.equal(await logHelp.getByRole('link',{name:/Log locations and troubleshooting/}).getAttribute('href'),docsBase+'docs/runtime.md#logging');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Help: Results folder',exact:true}).click();
    await opened('#help-resultDirectory');
    const resultsHelp=page.locator('#help-resultDirectory');
    assert.deepEqual(await resultsHelp.locator('code').allTextContents(),[
      await resultsFolder.getAttribute('placeholder'),'Latest.json','DeliveryReport.html','DeliveryReport.json'
    ]);
    assert.match(await resultsHelp.textContent(),/Leave it empty to keep the default location/);
    assert.equal(await resultsHelp.getByRole('link',{name:/Report location/}).getAttribute('href'),'../report.html#open-report');
    assert.equal(await resultsHelp.getByRole('link',{name:/View example HTML report/}).getAttribute('href'),'../examples/DeliveryReport.html');
    await page.keyboard.press('Escape');
    await logFolder.fill('C:\\Logs\\Runtime.log');
    assert(await page.locator('#foundation-continue').isDisabled());
    assert.match(await page.locator('#base-errors').textContent(),/Log folder: enter a folder without a file name/);
    await logFolder.fill('C:\\Logs\\');
    assert(await page.locator('#foundation-continue').isEnabled());
    await resultsFolder.fill('relative\\Results');
    assert(await page.locator('#foundation-continue').isDisabled());
    await resultsFolder.fill('%ProgramData%\\Deployment\\Results');
    assert(await page.locator('#foundation-continue').isEnabled());
    await logFolder.clear();
    await resultsFolder.clear();
    await page.getByRole('button',{name:'Help: Keep the device awake',exact:true}).click();
    await opened('#help-preventSleep');
    assert.equal(await awake.isChecked(),true,'Opening help must not change the checkbox');
    const sleepHelpCopy=await page.locator('#help-preventSleep').textContent();
    assert.match(sleepHelpCopy,/Prevents Windows from automatically going to sleep while SetupComplete installs apps, runs scripts and applies settings/);
    assert.match(sleepHelpCopy,/The screen can still turn off\. Your power plan remains unchanged/);
    assert.match(sleepHelpCopy,/Keep the device connected to AC power during deployment/);
    assert.equal(await page.locator('#help-preventSleep').getByRole('link',{name:/View sleep prevention/}).getAttribute('href'),docsBase+'docs/runtime.md#automatic-sleep-prevention');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#help-preventSleep').isVisible(),false);
    await page.getByRole('button',{name:'Help: USB cache volume label',exact:true}).click();
    const cacheHelp=page.locator('#help-cache');
    await opened('#help-cache');
    assert.match(await cacheHelp.textContent(),/OSDStage automatically detects the USB cache by its volume label/);
    assert.equal(await cacheHelp.locator('code').textContent(),await page.locator('#base-cache').inputValue());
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
    const quickStart=await fs.readFile(path.join(root,'get-started.html'),'utf8');
    const releaseVersion=quickStart.match(/<span>OSDStage (\d+(?:\.\d+){2,3})<\/span>/)[1];
    assert.equal(await exact.inputValue(),releaseVersion);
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
    const dropdowns=page.locator('#base-moduleSource, #base-version-choice, #base-final');
    const chevrons=await dropdowns.evaluateAll(fields=>fields.map(field=>{
      const s=getComputedStyle(field);
      return s.appearance==='none'&&s.backgroundImage.includes('image/svg+xml')&&
        s.backgroundPositionX==='calc(100% - 12px)'&&s.backgroundPositionY==='50%'&&
        parseFloat(s.paddingRight)>=12+parseFloat(s.backgroundSize);
    }));
    assert.deepEqual(chevrons,[true,true,true],'Center each dropdown chevron with room for its label');
    await page.emulateMedia({forcedColors:'active'});
    assert(await dropdowns.evaluateAll(fields=>fields.every(field=>getComputedStyle(field).appearance!=='none')),'Use native arrows in high contrast');
    await page.emulateMedia({forcedColors:'none'});
    const finalPosition=()=>page.locator('#base-final').evaluate(el=>el.getBoundingClientRect().top+scrollY);
    const galleryFinal=await finalPosition();
    await page.locator('#base-moduleSource').selectOption('local');
    assert.equal(await page.locator('#base-modulePath').isVisible(),true);
    assert.equal(await finalPosition(),galleryFinal,'Changing the module source must not move Final action');
    await page.getByRole('button',{name:'Help: Module manifest',exact:true}).click();
    await opened('#help-modulePath');
    const manifestHelp=page.locator('#help-modulePath');
    assert.match(await manifestHelp.textContent(),/Relative paths are resolved from the folder containing your deployment script/);
    const manifestExample=await page.locator('#base-modulePath').getAttribute('placeholder');
    assert.equal(manifestExample,'Files\\OSDStage\\OSDStage.psd1');
    assert.equal(await manifestHelp.locator('code').last().textContent(),manifestExample);
    await page.keyboard.press('Escape');
    await page.locator('#base-moduleSource').selectOption('gallery');
    await page.locator('#base-final').selectOption('Reboot');
    await page.locator('#foundation-continue').click();
    assert.equal(await page.locator('#foundation-notice').textContent(),'Deployment settings saved.');
    await page.locator('#workspace-repository').waitFor({state:'visible'});
    assert.equal(await page.locator('#cart-foundation').textContent(),'Configured');
    assert.equal(await page.locator('#project-aside').isVisible(),true);
    assert.equal(await page.locator('#workspace-url').isVisible(),false);
    assert.equal(await page.locator('#repository-step').textContent(),'2 Content sources');
    assert.equal(await page.locator('#repository-continue').textContent(),'Continue to Components');
    assert.equal(await page.locator('#catalog-intro').textContent(),'Built-in apps, Windows updates and settings are available by default. Connect your own catalog to include additional content from your repository.');
    assert.equal(await page.locator('#catalog-primary-title').textContent(),'Use built-in content');
    const builtInExamples='In the next step, you can select apps such as Microsoft 365 Apps and Company Portal, configure Windows SSO consent and include Windows Update.';
    assert.equal(await page.locator('#catalog-primary-detail').textContent(),builtInExamples);
    assert.equal(await page.locator('#catalog-optional').isVisible(),true);
    assert.equal(await page.locator('#workspace-repository').getByText('No catalog required',{exact:true}).count(),0);
    const guide=page.locator('#catalog-build-guide');
    assert.equal(await guide.isVisible(),true);
    assert.equal(await guide.getByRole('link',{name:'Build your own repository',exact:true}).getAttribute('href'),docsBase+'Examples/Build-Repository-Package.md');
    const order=await page.locator('#workspace-repository').evaluate(el=>{
      const intro=el.querySelector('#catalog-intro').getBoundingClientRect(),primary=el.querySelector('#catalog-primary-card').getBoundingClientRect(),cta=el.querySelector('#repository-continue').getBoundingClientRect(),connect=el.querySelector('.workspace-catalog-options').getBoundingClientRect(),next=el.querySelector('.workspace-next').getBoundingClientRect();
      return {introBottom:intro.bottom,primaryTop:primary.top,primaryBottom:primary.bottom,ctaTop:cta.top,ctaBottom:cta.bottom,connectTop:connect.top,connectBottom:connect.bottom,nextTop:next.top};
    });
    assert(order.introBottom<order.primaryTop&&order.ctaTop>order.primaryTop&&order.ctaBottom<order.primaryBottom&&order.primaryBottom<order.connectTop&&order.connectBottom<order.nextTop,JSON.stringify(order));
    assert.equal(await page.locator('#workspace-repository .workspace-next').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
    assert.equal(await page.locator('#foundation-catalog').textContent(),'Connect your own catalog');
    const repositoryDetail=page.locator('#foundation-repository-detail');
    const repositoryInstructions=await repositoryDetail.innerText();
    assert.match(repositoryInstructions,/URL of your catalog\.json file/);
    assert.match(repositoryInstructions,/wallpapers and lock screen images/);
    assert.equal(await repositoryDetail.locator('code').textContent(),'catalog.json');
    const headingStyle=sel=>page.locator(sel).evaluate(el=>{const s=getComputedStyle(el);return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing];});
    assert.deepEqual(await headingStyle('#workspace-repository-title'),await headingStyle('#foundation-title'));
    // Modal footer actions must use the same style as the Builder navigation.
    const actionStyle=el=>{
      const s=getComputedStyle(el);
      return Object.fromEntries(['fontFamily','fontSize','fontWeight','lineHeight','padding','minHeight','borderRadius','borderWidth','borderStyle','borderColor','backgroundColor','color','display','alignItems','justifyContent','gap'].map(key=>[key,s[key]]));
    };
    const primaryActionStyle=await page.locator('#repository-continue').evaluate(actionStyle);
    const secondaryActionStyle=await page.locator('#workspace-cancel').evaluate(actionStyle);
    assert.equal(primaryActionStyle.fontWeight,'650');
    assert.equal(primaryActionStyle.minHeight,'44px');
    assert.equal(primaryActionStyle.borderRadius,'8px');
    const checkDocumentationAlignment=async(link)=>{
      const result=await link.evaluate(el=>{
        const footer=el.parentElement,button=footer.querySelector('.project-action.primary');
        const a=el.getBoundingClientRect(),b=button.getBoundingClientRect();
        const textCenter=node=>{const range=document.createRange();range.selectNodeContents(node);const r=range.getBoundingClientRect();return (r.top+r.bottom)/2;};
        const sameRow=a.top<b.bottom&&b.top<a.bottom;
        return {sameRow,boxDelta:Math.abs((a.top+a.bottom-b.top-b.bottom)/2),textDelta:Math.abs(textCenter(el)-textCenter(button)),fontMatch:getComputedStyle(el).fontSize===getComputedStyle(button).fontSize,centered:getComputedStyle(el).alignItems==='center',selfCentered:getComputedStyle(el).alignSelf==='center'};
      });
      assert(result.fontMatch&&result.centered&&result.selfCentered,JSON.stringify(result));
      if(result.sameRow)assert(result.boxDelta<1&&result.textDelta<2,JSON.stringify(result));
      else assert((await page.viewportSize()).width<=480,'Unexpected wrapped documentation footer');
    };
    const checkModalActions=async(cancel,save)=>{
      assert.deepEqual(await cancel.evaluate(actionStyle),secondaryActionStyle);
      assert.deepEqual(await save.evaluate(actionStyle),primaryActionStyle);
      for(const button of [cancel,save])assert(Math.abs((await button.boundingBox()).height-44)<1,'Expected a 44px modal action');
      const documentation=cancel.locator('..').locator('.dialog-documentation');
      if(await documentation.isVisible())await checkDocumentationAlignment(documentation);
    };
    const componentGuide=file=>'../components/'+file.replace(/\.md$/,'.html');
    const checkAppDocumentation=async(dialog,file)=>{
      const link=dialog.locator('#app-documentation');
      assert.equal(await link.isVisible(),true);
      assert.equal(await link.textContent(),'Documentation');
      assert.equal(await link.getAttribute('href'),componentGuide(file));
      assert.equal(await link.getAttribute('target'),'_blank');
      assert((await link.getAttribute('rel')).includes('noopener'));
      const position=await link.evaluate(el=>{const footer=el.parentElement;const r=footer.getBoundingClientRect(),a=el.getBoundingClientRect(),b=footer.querySelector('#app-save').getBoundingClientRect();return {left:Math.abs(a.left-r.left-parseFloat(getComputedStyle(footer).paddingLeft))<2,beforeSave:a.right<=b.left};});
      assert.deepEqual(position,{left:true,beforeSave:true});
      await checkDocumentationAlignment(link);
    };
    const checkFullWidthAppFields=async(dialog)=>{
      const fields=await dialog.locator('#appsettings').evaluate(root=>{
        const area=root.getBoundingClientRect();
        const primary=root.querySelector('.app-preferences.app-stacked-fields');
        const p=primary?.getBoundingClientRect();
        return {primary:p?{left:p.left-area.left,right:p.right-area.right}:null,controls:Array.from(root.querySelectorAll('.app-stacked-fields select,.app-stacked-fields input:not([type=checkbox]),.app-stacked-fields textarea')).filter(el=>el.getBoundingClientRect().width>0).map(el=>{
          const rect=el.getBoundingClientRect(),stack=el.closest('.app-stacked-fields').getBoundingClientRect();
          return {key:el.dataset.field,left:rect.left-stack.left,right:rect.right-stack.right};
        })};
      });
      assert(fields.primary&&Math.abs(fields.primary.left)<2&&Math.abs(fields.primary.right)<2,JSON.stringify(fields));
      assert(fields.controls.length>0||(await dialog.locator('[data-architecture-choice]').count())>0,JSON.stringify(fields));
      for(const field of fields.controls)assert(Math.abs(field.left)<2&&Math.abs(field.right)<2,JSON.stringify(field));
      assert(!(await dialog.locator('#appsettings').textContent()).includes('Blank custom URLs'));
    };
    // One responsive card layout; help and selection do not resize a card.
    await page.locator('#repository-continue').click();
    const items=page.locator('#workspace-items'),cards=items.locator('.workspace-card');
    await cards.first().waitFor();
    const checkEmptyReview=async()=>{
      const help=page.locator('#review-help');
      await help.locator('.project-empty p').waitFor();
      assert.equal(await help.locator('.project-empty p').innerText(),'Add at least one component to generate your PowerShell script.');
      assert.equal(await page.locator('#review-intro').isVisible(),false);
      assert.equal(await page.locator('#review-output').isVisible(),false);
      assert.equal(await page.locator('#review-code').textContent(),'');
      const choose=help.getByRole('link',{name:'Choose components',exact:true});
      assert.equal(await choose.getAttribute('href'),'#/home');
      await choose.click();
      await page.locator('#choose-view').waitFor();
    };
    await page.locator('#review-step').click();
    await checkEmptyReview();
    assert(await exploreCatalog(page).isVisible(),'Components includes a local Catalog link');
    assert.equal(await page.locator('[data-workspace-view]').count(),0);
    const descriptions=await cards.locator('.workspace-card-name p').allTextContents();
    assert.equal(descriptions.length,41);
    assert.equal(await items.locator('[data-component-key="Built-in:Certificates"]').count(),0);
    for(const [type,icon] of [['certificates','certificates'],['fonts','fonts'],['drivers','drivers'],['scripts','script'],['wallpaper','wallpaper'],['lockscreen','lockscreen']]){
      const placeholder=items.locator('article[data-component-key="Repository type:'+type+'"]');
      assert.equal(await placeholder.locator('[data-component]').isDisabled(),true);
      assert.equal(await placeholder.locator('.workspace-card-unavailable').textContent(),'Connect your catalog in Content sources.');
      assert.equal(await placeholder.getByRole('link',{name:'Content sources',exact:true}).getAttribute('href'),'#/repository');
      assert.equal(await placeholder.locator('.workspace-card-icon img').getAttribute('src'),'../metadata/icons/'+icon+'.svg');
      assert.equal(await placeholder.locator('.field-help-toggle').isEnabled(),true);
    }
    const sourceFilter=page.locator('#workspace-source-filter');
    const chooseCategory=key=>page.locator('[data-workspace-category="'+key+'"]').click();
    assert.equal(await sourceFilter.isVisible(),false);
    assert.deepEqual(await page.locator('[data-workspace-category] > span:first-of-type').allTextContents(),['All','Apps','Windows settings','Windows presets','Drivers','Fonts','Certificates','Scripts']);
    for(const type of ['drivers','fonts','certificates','scripts']){
      await chooseCategory(type);
      assert.equal(await cards.count(),1);
      assert.equal(await cards.first().getAttribute('data-component-key'),'Repository type:'+type);
      assert.equal(await cards.first().locator('[data-component]').isDisabled(),true);
    }
    await chooseCategory('apps');
    assert.equal(await items.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Built-in:RegistrySettings"]').count(),0);
    await chooseCategory('settings');
    assert.equal(await items.locator('[data-component-key="Built-in:RegistrySettings"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),0);
    await chooseCategory('all');
    assert.equal(await cards.count(),41);
    assert(descriptions.every(s=>s.length>0&&s.length<=85&&!['Windows configuration','Office applications'].includes(s)),JSON.stringify(descriptions));
    assert.equal(await cards.filter({has:page.getByRole('heading',{name:'Microsoft 365 Apps',exact:true})}).locator('.workspace-card-name p').textContent(),'Microsoft 365 productivity apps');
    assert.equal(await cards.getByRole('heading',{name:'Windows Update',exact:true}).count(),1);
    assert.equal(await cards.getByRole('heading',{name:'Windows Update (experimental)',exact:true}).count(),0);
    assert.equal(await items.locator('details,.workspace-selected').count(),0);
    assert.deepEqual(await headingStyle('#workspace-catalog-title'),await headingStyle('#foundation-title'));
    const componentsIntro=page.locator('#components-intro');
    assert.equal(await componentsIntro.innerText(),'Select a component to review its settings before adding it to your deployment.');
    assert.ok(await componentsIntro.isVisible());
    const architectureNote=page.locator('#workspace-arch-note');
    const architectureText='The Builder generates scripts for Windows 11 x64. Some built-in apps also offer a 32-bit (x86) version.';
    assert.equal(await architectureNote.innerText(),architectureText);
    const layout=()=>cards.evaluateAll(nodes=>nodes.slice(0,2).map(el=>{
      const b=el.getBoundingClientRect(),s=getComputedStyle(el),action=el.querySelector('[data-component]').getBoundingClientRect(),info=el.querySelector('.field-help-toggle').getBoundingClientRect();
      return {x:b.x,y:b.y,width:b.width,height:b.height,background:s.backgroundColor,border:s.borderColor,actionX:action.x-b.x,actionY:action.y-b.y,actionWidth:action.width,actionHeight:action.height,infoRight:b.right-info.right,infoTop:info.top-b.top,infoWidth:info.width};
    }));
    assert.deepEqual(await page.locator('[data-workspace-category] .category-count').allTextContents(),['41','14','16','7','1','1','1','1']);
    // Measure the usable area next to the cart. Keep the two columns of tiles.
    for(const width of [1536,1280,1366]){
      await page.setViewportSize({width,height:900});
      const boxes=await page.evaluate(()=>{
        const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
        return {rail:rect('.catalog-sidebar'),list:rect('#workspace-items'),search:rect('#workspace-search'),
          first:rect('[data-workspace-category="all"]'),cart:rect('#workspace-columns > .project-aside'),
          overflow:document.documentElement.scrollWidth>innerWidth+1};
      });
      const tiles=await layout(),details=JSON.stringify({width,boxes,tiles});
      assert(!boxes.overflow&&boxes.cart.width>=300&&boxes.list.right<boxes.cart.left,details);
      assert(tiles[0].y===tiles[1].y&&tiles[0].width>=330,details);
      if(width===1280)assert(boxes.rail.bottom<=boxes.search.top&&Math.abs(boxes.rail.left-boxes.list.left)<1,details);
      else assert(boxes.rail.right<boxes.list.left&&Math.abs(boxes.first.top-boxes.search.top)<1,details);
    }
    const tileLayout=await layout();
    assert.equal(tileLayout[0].y,tileLayout[1].y,JSON.stringify(tileLayout));
    assert(Math.abs(tileLayout[0].width-tileLayout[1].width)<1);
    assert(tileLayout[0].x+tileLayout[0].width<tileLayout[1].x);
    assert(tileLayout.every(x=>x.height<=150&&x.background==='rgb(255, 255, 255)'&&Math.abs(x.actionWidth-x.width+2)<1&&Math.abs(x.actionHeight-x.height+2)<1&&x.infoWidth===28&&x.infoRight===19&&x.infoTop===19),JSON.stringify(tileLayout));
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
    await checkComponentDetails(cards.first(),false);
    assert.match(await cardHelp.textContent(),/Documentation.*PowerShell command.*Source.*Built-in.*Architecture/);
    await checkCommandCopy(page,cards.first(),'Add-OSDStageMicrosoft365Apps');
    assert.equal(await page.locator('#app-dialog[open], #inline-editor[open]').count(),0);
    assert.equal(await page.locator('#selection-count').textContent(),'0 items');
    assert.equal(await firstHelp.locator('svg').evaluate(el=>getComputedStyle(el).width),'22px');
    // Move off the card so its intentional hover border does not affect the measurement.
    await page.mouse.move(0,0);
    assert.deepEqual(await layout(),tileLayout,'Help must not resize or recolor the cards');
    await page.keyboard.press('Escape');
    assert.equal(await cardHelp.isVisible(),false);
    assert.equal(await firstHelp.evaluate(el=>document.activeElement===el),true);
    await page.setViewportSize({width:390,height:844});
    assert(await page.locator('#browse-category').isVisible());
    assert.ok(await componentsIntro.isVisible());
    assert(!await page.locator('.workspace-categories').isVisible());
    await page.locator('#browse-category').selectOption('drivers');
    assert.equal(await cards.count(),1);
    await cards.locator('.field-help-toggle').click();
    await opened('#help-component-0');
    assert.equal(await cardHelp.locator('.workspace-copy-command').count(),0);
    assert(await cardHelp.getByRole('link',{name:'Documentation'}).isVisible());
    await cardHelp.getByRole('button',{name:'Connect catalog',exact:true}).click();
    await page.locator('#workspace-url').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('#workspace-items .field-help-toggle'));
    assert.equal(await page.locator('#browse-category').inputValue(),'drivers');
    await cards.getByRole('link',{name:'Content sources',exact:true}).click();
    await page.locator('#workspace-repository').waitFor();
    assert.equal(await page.locator('#repository-step').getAttribute('aria-current'),'step');
    await page.locator('#repository-continue').click();
    await page.locator('#choose-view').waitFor();
    await page.locator('#browse-category').selectOption('all');
    assert.equal(await cards.count(),41);
    const mobileTiles=await layout();
    assert(mobileTiles[1].y>=mobileTiles[0].y+mobileTiles[0].height&&Math.abs(mobileTiles[0].x-mobileTiles[1].x)<1,JSON.stringify(mobileTiles));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Component cards overflow on mobile');
    await firstHelp.click();
    await opened('#help-component-0');
    await checkComponentDetails(cards.first(),true);
    const mobileHelp=await cardHelp.boundingBox();
    assert(mobileHelp.x>=0&&mobileHelp.x+mobileHelp.width<=390&&mobileHelp.y>=0&&mobileHelp.y+mobileHelp.height<=844,JSON.stringify(mobileHelp));
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1366,height:900});
    await page.locator('[data-workspace-category="settings"]').click();
    await page.locator('#workspace-search').fill('Windows Inbox App Cleanup');
    const inboxCard=cards.first(),inboxEditor=page.locator('#inline-editor');
    const inboxInput=inboxEditor.locator('#inbox-input');
    const inboxNames=async()=> (await inboxInput.inputValue()).split('\n').filter(Boolean);
    const pastePackages=async text=>inboxInput.evaluate((el,value)=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain',value);
      el.focus();el.select();
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },text);
    await inboxCard.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await inboxEditor.locator('#component-title').textContent(),'Windows Inbox App Cleanup');
    await checkModalActions(inboxEditor.locator('[data-cancel]'),inboxEditor.locator('#commit'));
    const docsLink=inboxEditor.getByRole('link',{name:'Documentation',exact:true});
    assert.equal(await docsLink.isVisible(),true);
    assert.equal(await docsLink.getAttribute('href'),'../components/windows-inbox-cleanup.html');
    assert.equal(await docsLink.getAttribute('target'),'_blank');
    assert.equal(await docsLink.getAttribute('rel'),'noopener noreferrer');
    const docsBox=await docsLink.boundingBox(),cancelBox=await inboxEditor.locator('[data-cancel]').boundingBox();
    assert(docsBox.x+docsBox.width<=cancelBox.x&&Math.abs(docsBox.y-cancelBox.y)<1,'Documentation link must sit to the left of the modal actions');
    assert.equal(await inboxCard.locator('.field-help-popover a').getAttribute('href'),await docsLink.getAttribute('href'));
    assert.equal(await inboxInput.inputValue(),'');
    assert.equal(await inboxInput.getAttribute('placeholder'),'Microsoft.BingNews\nMicrosoft.BingWeather\nMicrosoft.GamingApp');
    assert.equal(await inboxEditor.locator('#commit').isDisabled(),true);
    assert.equal(await inboxEditor.locator('#inbox-input-message').textContent(),'');
    assert.equal(await inboxEditor.locator('textarea').count(),1);
    assert.equal(await inboxEditor.locator('select,.inbox-pill,#inbox-copy,#inbox-clear,#inbox-add-packages').count(),0);
    const inboxHelp=inboxEditor.getByRole('button',{name:'Help: Packages to remove',exact:true});
    const diagnoseHelp=inboxEditor.getByRole('button',{name:'Help: Diagnose only',exact:true});
    const iconStyle=el=>{
      const s=getComputedStyle(el),svg=el.querySelector('svg'),v=getComputedStyle(svg);
      return [s.width,s.height,s.padding,s.borderRadius,v.width,v.height,v.strokeWidth];
    };
    const standardHelpStyle=await inboxCard.locator('.field-help-toggle').evaluate(iconStyle);
    assert.deepEqual(await inboxHelp.evaluate(iconStyle),standardHelpStyle);
    assert.deepEqual(await diagnoseHelp.evaluate(iconStyle),standardHelpStyle);
    const inputBeforeHelp=await inboxInput.boundingBox();
    assert.equal(await inboxEditor.locator('#help-inbox-packages').isVisible(),false);
    await inboxHelp.click();
    await opened('#help-inbox-packages');
    assert.equal(await inboxHelp.getAttribute('aria-expanded'),'true');
    assert.equal(await inboxEditor.locator('#help-body-inbox-packages').textContent(),'Enter exact Windows inbox package names, one per line. The displayed names are samples only.');
    const inputWithHelp=await inboxInput.boundingBox();
    assert(Math.abs(inputWithHelp.y-inputBeforeHelp.y)<0.1&&Math.abs(inputWithHelp.height-inputBeforeHelp.height)<0.1,'Help must not shift the package field');
    await page.keyboard.press('Escape');
    await inboxEditor.locator('#help-inbox-packages').waitFor({state:'hidden'});
    assert.equal(await inboxEditor.isVisible(),true);
    assert.equal(await inboxHelp.getAttribute('aria-expanded'),'false');
    const diagnoseCheck=inboxEditor.locator('[data-field="inboxDiagnose"]');
    assert.equal(await diagnoseCheck.isChecked(),false);
    assert.equal((await diagnoseCheck.locator('..').textContent()).trim(),'Diagnose only');
    await diagnoseHelp.click();
    await opened('#help-inbox-diagnose');
    assert.equal(await inboxEditor.locator('#help-body-inbox-diagnose').textContent(),'Checks and logs which selected apps would be removed during SetupComplete. No apps are removed.');
    assert.equal(await diagnoseCheck.isChecked(),false);
    await page.keyboard.press('Escape');
    await inboxEditor.locator('#help-inbox-diagnose').waitFor({state:'hidden'});
    assert.equal(await inboxEditor.isVisible(),true);
    await inboxInput.fill('Contoso.Cancelled');
    await inboxEditor.locator('[data-cancel]').click();
    await inboxEditor.waitFor({state:'detached'});
    assert.equal(await inboxCard.locator('[data-action="add"]').count(),1);
    await inboxCard.locator('[data-action="add"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await inboxInput.inputValue(),'');
    await pastePackages('Microsoft.Xbox.TCUI,Microsoft.BingWeather;microsoft.bingweather\r\nMicrosoft.BingSearch Microsoft.WindowsAlarms\tContoso.Example');
    const selectedNames=['Microsoft.Xbox.TCUI','Microsoft.BingWeather','Microsoft.BingSearch','Microsoft.WindowsAlarms','Contoso.Example'];
    assert.deepEqual(await inboxNames(),selectedNames);
    assert.equal(await inboxEditor.locator('#commit').isDisabled(),false);
    await inboxInput.press('Control+End');
    await inboxInput.press('Enter');
    await page.keyboard.insertText('Contoso.Added');
    assert.deepEqual(await inboxNames(),[...selectedNames,'Contoso.Added']);
    await inboxInput.press('Home');
    await inboxInput.press('Shift+End');
    await inboxInput.press('Backspace');
    await inboxInput.press('Backspace');
    assert.deepEqual(await inboxNames(),selectedNames);
    await pastePackages('Contoso.Valid;Bad..Name');
    assert.equal(await inboxInput.inputValue(),'Contoso.Valid;Bad..Name');
    assert.match(await inboxEditor.locator('#inbox-input-message').textContent(),/Invalid package names: Bad\.\.Name/);
    assert.equal(await inboxInput.getAttribute('aria-invalid'),'true');
    assert.equal(await inboxEditor.locator('#commit').isDisabled(),true);
    await pastePackages(selectedNames.join('\n'));
    assert.equal(await inboxInput.getAttribute('aria-invalid'),'false');
    assert.equal(await inboxEditor.locator('#inbox-input-message').textContent(),'');
    await inboxInput.fill(selectedNames.join(';')+';MICROSOFT.BINGWEATHER');
    await inboxEditor.locator('[data-field="inboxDiagnose"]').check();
    assert.equal(await inboxInput.inputValue(),selectedNames.join('\n'));
    await inboxInput.press('Control+a');
    await inboxInput.press('Control+c');
    await page.waitForFunction(async expected=>(await navigator.clipboard.readText())===expected,selectedNames.join('\n'));
    await page.setViewportSize({width:390,height:844});
    assert.equal(await inboxInput.evaluate(el=>{
      const r=el.getBoundingClientRect(),dialog=el.closest('dialog').getBoundingClientRect();
      return r.left>=dialog.left&&r.right<=dialog.right;
    }),true);
    await page.setViewportSize({width:1366,height:900});
    assert.deepEqual(await inboxNames(),selectedNames);
    await inboxEditor.locator('#commit').click();
    await inboxEditor.waitFor({state:'detached'});
    const savedInbox=await page.evaluate(()=>({state:project.parts.inbox,command:BuilderComponents.commands('inbox',project.parts.inbox)[0]}));
    assert.equal(savedInbox.state.inboxMode,'custom');
    assert.deepEqual(savedInbox.command.params,{Remove:selectedNames,DiagnoseOnly:true});
    await inboxCard.locator('[data-action="edit"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.equal(await inboxEditor.locator('[data-field="inboxDiagnose"]').isChecked(),true);
    assert.deepEqual(await inboxNames(),selectedNames);
    await inboxInput.fill(selectedNames.filter(name=>name!=='Microsoft.BingWeather').join('\n'));
    await inboxEditor.locator('[data-cancel]').click();
    await inboxEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.inboxPackages(project.parts.inbox)),selectedNames);
    // Existing saved module presets must open as their original fixed selection.
    await page.evaluate(()=>{project.parts.inbox={...project.parts.inbox,inboxMode:'preset',inboxRemove:''};});
    await inboxCard.locator('[data-action="edit"]').click();
    await page.locator('#inline-editor[open]').waitFor();
    assert.deepEqual(await inboxNames(),await page.evaluate(()=>BuilderComponents.inboxPackages({inboxMode:'preset'})));
    assert.equal((await inboxNames()).length,13);
    await inboxEditor.locator('[data-cancel]').click();
    await inboxEditor.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>project.parts.inbox.inboxMode),'preset');
    await page.evaluate(value=>{project.parts.inbox=value;},savedInbox.state);
    const cart=page.locator('#selection-list'),removeDialog=page.locator('#selection-remove-confirm');
    const inboxRow=cart.locator('li').filter({has:page.getByText('Windows Inbox App Cleanup',{exact:true})});
    assert.equal(await emptySelection.isVisible(),false);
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
    const summarySizes=await page.locator('#project-summary').evaluate(el=>{
      const root=parseFloat(getComputedStyle(document.documentElement).fontSize);
      const size=selector=>parseFloat(getComputedStyle(el.querySelector(selector)).fontSize)/root;
      return {foundation:size('.workspace-cart-base dt'),value:size('.workspace-cart-base dd'),detail:size('.selection-label small'),title:size('.selection-label strong')};
    });
    for(const size of [summarySizes.foundation,summarySizes.value,summarySizes.detail])assert(Math.abs(size-.875)<.01,JSON.stringify(summarySizes));
    assert(Math.abs(summarySizes.title-.95)<.01,JSON.stringify(summarySizes));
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
    assert.ok(await emptySelection.isVisible());
    // Optional Features reuses the Inbox Cleanup list inputs and help controls.
    await page.locator('#workspace-search').fill('Windows optional features');
    const featureCard=cards.filter({has:page.getByRole('heading',{name:'Windows optional features',exact:true})});
    await featureCard.locator('[data-action="add"]').click();
    const featuresEditor=page.locator('#inline-editor[open]');
    await featuresEditor.waitFor();
    assert.equal(await featuresEditor.locator('#component-title').textContent(),'Windows Optional Features');
    const enableInput=featuresEditor.locator('#features-enable'),disableInput=featuresEditor.locator('#features-disable');
    assert.equal(await featuresEditor.locator('textarea').count(),2);
    assert.equal(await featuresEditor.locator('.notice,select,.inbox-pill').count(),0);
    assert.equal(await enableInput.inputValue(),'');
    assert.equal(await disableInput.inputValue(),'');
    assert.equal(await enableInput.getAttribute('placeholder'),'TelnetClient\nNetFx3');
    assert.equal(await disableInput.getAttribute('placeholder'),'WorkFolders-Client\nSMB1Protocol');
    assert.equal(await featuresEditor.locator('#commit').isDisabled(),true);
    assert.equal(await featuresEditor.locator('#features-input-message').textContent(),'');
    assert.equal(await featuresEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),'../components/windows-features.html');
    await checkModalActions(featuresEditor.locator('[data-cancel]'),featuresEditor.locator('#commit'));
    for(const action of ['enable','disable']){
      const help=featuresEditor.getByRole('button',{name:'Help: Features to '+action,exact:true});
      assert.deepEqual(await help.evaluate(iconStyle),standardHelpStyle);
      const before=await enableInput.boundingBox();
      await help.click();
      await opened('#help-features-'+action);
      assert.match(await featuresEditor.locator('#help-body-features-'+action).textContent(),/one per line/);
      const after=await enableInput.boundingBox();
      assert(Math.abs(before.y-after.y)<0.1,'Help must not shift the feature fields');
      await page.keyboard.press('Escape');
      await featuresEditor.locator('#help-features-'+action).waitFor({state:'hidden'});
      assert.equal(await featuresEditor.isVisible(),true);
    }
    const pasteFeatureList=async(input,value)=>input.evaluate((el,text)=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain',text);el.focus();el.select();
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },value);
    await pasteFeatureList(enableInput,'TelnetClient,NetFx3;\r\ntelnetclient');
    assert.equal(await enableInput.inputValue(),'TelnetClient\nNetFx3');
    assert.equal(await featuresEditor.locator('#commit').isDisabled(),false);
    await pasteFeatureList(disableInput,'SMB1Protocol NETFX3');
    assert.equal(await featuresEditor.locator('#commit').isDisabled(),true);
    assert.match(await featuresEditor.locator('#features-input-message').textContent(),/enabled and disabled/);
    await disableInput.fill('Bad*Name');
    assert.equal(await featuresEditor.locator('#commit').isDisabled(),true);
    assert.equal(await disableInput.getAttribute('aria-invalid'),'true');
    await pasteFeatureList(disableInput,'WorkFolders-Client;SMB1Protocol\tworkfolders-client');
    assert.equal(await disableInput.inputValue(),'WorkFolders-Client\nSMB1Protocol');
    assert.equal(await featuresEditor.locator('#features-input-message').textContent(),'');
    await page.setViewportSize({width:390,height:844});
    for(const input of [enableInput,disableInput])assert.equal(await input.evaluate(el=>{
      const r=el.getBoundingClientRect(),dialog=el.closest('dialog').getBoundingClientRect();
      return r.left>=dialog.left&&r.right<=dialog.right;
    }),true);
    await page.setViewportSize({width:1366,height:900});
    await featuresEditor.locator('#commit').click();
    await featuresEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.commands('features',project.parts.features)[0].params),{Enable:['TelnetClient','NetFx3'],Disable:['WorkFolders-Client','SMB1Protocol']});
    await featureCard.locator('[data-action="edit"]').click();
    await featuresEditor.waitFor();
    assert.equal(await enableInput.inputValue(),'TelnetClient\nNetFx3');
    assert.equal(await disableInput.inputValue(),'WorkFolders-Client\nSMB1Protocol');
    assert.equal(await featuresEditor.locator('#commit').textContent(),'Save changes');
    await enableInput.fill('');
    await featuresEditor.locator('[data-cancel]').click();
    await featuresEditor.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>project.parts.features.featuresEnable),'TelnetClient\nNetFx3');
    const featureRow=cart.locator('li').filter({has:page.getByText('Windows optional features',{exact:true})});
    await featureRow.getByRole('button',{name:'Remove Windows optional features',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await featureRow.count(),0);
    // Capabilities follows the same reference modal, with native Add/Remove terminology.
    await page.locator('#workspace-search').fill('Windows capabilities');
    const capabilityCard=items.locator('article[data-component-key="Built-in:WindowsCapabilities"]');
    await capabilityCard.locator('[data-action="add"]').click();
    const capabilityEditor=page.locator('#inline-editor[open]');
    await capabilityEditor.waitFor();
    assert.equal(await capabilityEditor.locator('#component-title').textContent(),'Windows Capabilities');
    const capAdd=capabilityEditor.locator('#capabilities-add'),capRemove=capabilityEditor.locator('#capabilities-remove');
    assert.equal(await capabilityEditor.locator('textarea').count(),2);
    assert.equal(await capabilityEditor.locator('.notice,select').count(),0);
    assert.equal(await capAdd.inputValue(),'');
    assert.equal(await capRemove.inputValue(),'');
    assert.equal(await capAdd.getAttribute('placeholder'),'XPS.Viewer~~~~0.0.1.0\nOpenSSH.Server~~~~0.0.1.0');
    assert.equal(await capRemove.getAttribute('placeholder'),'OpenSSH.Client~~~~0.0.1.0');
    assert.equal(await capabilityEditor.locator('#commit').isDisabled(),true);
    assert.equal(await capabilityEditor.locator('#capabilities-input-message').textContent(),'');
    assert.equal(await capabilityEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),'../components/windows-capabilities.html');
    await checkModalActions(capabilityEditor.locator('[data-cancel]'),capabilityEditor.locator('#commit'));
    for(const action of ['add','remove']){
      const help=capabilityEditor.getByRole('button',{name:'Help: Capabilities to '+action,exact:true});
      assert.deepEqual(await help.evaluate(iconStyle),standardHelpStyle);
      await help.click();
      await opened('#help-capabilities-'+action);
      assert.match(await capabilityEditor.locator('#help-body-capabilities-'+action).textContent(),/one per line/);
      await page.keyboard.press('Escape');
      await capabilityEditor.locator('#help-capabilities-'+action).waitFor({state:'hidden'});
      assert.equal(await capabilityEditor.isVisible(),true);
    }
    // Sample text is not an input value, and disappears only in the focused field.
    const placeholderOpacity=locator=>locator.evaluate(el=>getComputedStyle(el,'::placeholder').opacity);
    await capAdd.focus();
    assert.equal(await placeholderOpacity(capAdd),'0');
    assert.notEqual(await placeholderOpacity(capRemove),'0');
    await capRemove.focus();
    assert.equal(await placeholderOpacity(capRemove),'0');
    assert.notEqual(await placeholderOpacity(capAdd),'0');
    assert.equal(await capAdd.inputValue(),'');
    assert.equal(await capRemove.inputValue(),'');
    await capAdd.fill('hbjhjhj');
    assert.equal(await capabilityEditor.locator('#commit').isDisabled(),true);
    assert.equal(await capAdd.getAttribute('aria-invalid'),'true');
    assert.equal(await capRemove.getAttribute('aria-invalid'),'false');
    assert.match(await capabilityEditor.locator('#capabilities-input-message').textContent(),/Capabilities to add: invalid capability name/);
    await capAdd.fill('XPS.Viewer~~~~0.0.1.0');
    assert.equal(await capRemove.inputValue(),'');
    assert.equal(await capabilityEditor.locator('#commit').isEnabled(),true);
    await capabilityEditor.locator('#commit').click();
    await capabilityEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.commands('capabilities',project.parts.capabilities).map(c=>c.params)),[{Name:['XPS.Viewer~~~~0.0.1.0'],Action:'Add'}]);
    await capabilityCard.locator('[data-action="edit"]').click();
    await capabilityEditor.waitFor();
    await capAdd.fill('');
    await capRemove.fill('VBSCRIPT~~~~');
    assert.equal(await capabilityEditor.locator('#commit').isEnabled(),true);
    await capabilityEditor.locator('#commit').click();
    await capabilityEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.commands('capabilities',project.parts.capabilities).map(c=>c.params)),[{Name:['VBSCRIPT~~~~'],Action:'Remove'}]);
    await capabilityCard.locator('[data-action="edit"]').click();
    await capabilityEditor.waitFor();
    await capRemove.fill('');
    await pasteFeatureList(capAdd,'XPS.Viewer~~~~0.0.1.0,OpenSSH.Server~~~~0.0.1.0;\r\nxps.viewer~~~~0.0.1.0');
    assert.equal(await capAdd.inputValue(),'XPS.Viewer~~~~0.0.1.0\nOpenSSH.Server~~~~0.0.1.0');
    await capRemove.fill('xps.viewer~~~~0.0.1.0');
    assert.equal(await capabilityEditor.locator('#commit').isDisabled(),true);
    assert.match(await capabilityEditor.locator('#capabilities-input-message').textContent(),/added and removed/);
    await capRemove.fill('OpenSSH.Client');
    assert.match(await capabilityEditor.locator('#capabilities-input-message').textContent(),/Capabilities to remove: invalid capability name/);
    assert.equal(await capRemove.getAttribute('aria-invalid'),'true');
    assert.equal(await capabilityEditor.locator('#commit').isDisabled(),true);
    await pasteFeatureList(capRemove,'OpenSSH.Client~~~~0.0.1.0;VBSCRIPT~~~~');
    assert.equal(await capabilityEditor.locator('#capabilities-input-message').textContent(),'');
    assert.equal(await capabilityEditor.locator('#commit').isDisabled(),false);
    await capabilityEditor.locator('#commit').click();
    await capabilityEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.commands('capabilities',project.parts.capabilities).map(c=>c.params)),[{Name:['XPS.Viewer~~~~0.0.1.0','OpenSSH.Server~~~~0.0.1.0'],Action:'Add'},{Name:['OpenSSH.Client~~~~0.0.1.0','VBSCRIPT~~~~'],Action:'Remove'}]);
    await capabilityCard.locator('[data-action="edit"]').click();
    await capabilityEditor.waitFor();
    assert.equal(await capRemove.inputValue(),'OpenSSH.Client~~~~0.0.1.0\nVBSCRIPT~~~~');
    await capabilityEditor.locator('[data-cancel]').click();
    await capabilityEditor.waitFor({state:'detached'});
    const capabilityRow=cart.locator('li').filter({has:page.getByText('Windows capabilities (Features on Demand)',{exact:true})});
    await capabilityRow.getByRole('button',{name:'Remove Windows capabilities (Features on Demand)',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await capabilityRow.count(),0);
    // Wi-Fi credentials are opt-in, masked and transient; XML remains the default.
    await page.locator('#workspace-search').fill('Wi-Fi');
    const wifiCard=items.locator('article[data-component-key="Built-in:WiFiProfiles"]');
    await wifiCard.locator('[data-action="add"]').click();
    const wifiEditor=page.locator('#inline-editor[open]');
    await wifiEditor.waitFor();
    assert.equal(await wifiEditor.locator('#component-title').textContent(),'Wi-Fi profiles');
    await checkModalActions(wifiEditor.locator('[data-cancel]'),wifiEditor.locator('#commit'));
    assert.equal(await wifiEditor.locator('#wifiMode').inputValue(),'xml');
    assert.match(await wifiEditor.locator('#component-form').textContent(),/Supply the XML file separately/);
    const credentialWarning=wifiEditor.locator('.wifi-credential-warning');
    assert.equal(await credentialWarning.isVisible(),true);
    assert.match(await credentialWarning.textContent(),/plain text in XML files or the generated PowerShell script/);
    assert.match(await credentialWarning.textContent(),/Use with caution/);
    assert.equal(await wifiEditor.locator('#component-form').evaluate(el=>el.firstElementChild.classList.contains('wifi-credential-warning')),true);
    assert.equal(await wifiEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),'../components/wifi-staging.html');
    assert.equal(await wifiEditor.locator('#commit').isDisabled(),true);
    const wifiHelp=wifiEditor.getByRole('button',{name:'Help: XML file path',exact:true});
    assert.deepEqual(await wifiHelp.evaluate(iconStyle),standardHelpStyle);
    await wifiHelp.click();
    await opened('#help-wifiPath');
    await page.keyboard.press('Escape');
    await wifiEditor.locator('#help-wifiPath').waitFor({state:'hidden'});
    await wifiEditor.locator('#wifiPath').fill('Files\\WiFi.xml');
    assert.equal(await wifiEditor.locator('#commit').isEnabled(),true);
    await wifiEditor.locator('#wifiMode').selectOption('settings');
    const password=wifiEditor.locator('#wifiPassword'),prompt=wifiEditor.getByRole('radio',{name:'Prompt in WinPE',exact:true}),inline=wifiEditor.getByRole('radio',{name:'Include in generated script',exact:true});
    assert.equal(await prompt.isChecked(),true);
    assert.equal(await credentialWarning.isVisible(),true);
    assert.equal(await password.count(),0);
    await wifiEditor.locator('[data-field="wifiSSID"]').fill('Fixture Wi-Fi');
    assert.equal(await wifiEditor.locator('#commit').isEnabled(),true);
    await inline.check();
    assert.equal(await password.getAttribute('type'),'password');
    assert.equal(await wifiEditor.locator('#commit').isDisabled(),true);
    await password.fill('short');
    assert.equal(await password.getAttribute('aria-invalid'),'true');
    const wifiSecret="Example'123$!";
    await password.fill(wifiSecret);
    assert.equal(await wifiEditor.locator('#commit').isEnabled(),true);
    assert.equal(await password.getAttribute('value'),null);
    assert.match(await wifiEditor.locator('#wifi-password-note').textContent(),/not in browser storage or exported Builder settings/);
    await wifiEditor.locator('[data-field="wifiSecurity"]').selectOption('Open');
    assert.equal(await password.count(),0);
    assert.equal(await inline.count(),0);
    await wifiEditor.locator('[data-field="wifiSecurity"]').selectOption('WPA3Personal');
    assert.equal(await password.inputValue(),'');
    await password.fill(wifiSecret);
    await prompt.check();
    assert.equal(await password.count(),0);
    await inline.check();
    assert.equal(await password.inputValue(),'');
    await password.fill(wifiSecret);
    await wifiEditor.locator('#commit').click();
    await wifiEditor.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>project.parts.wifi.wifiPassword),wifiSecret);
    assert.equal(await cart.textContent().then(t=>t.includes(wifiSecret)),false);
    assert.equal(await page.evaluate(secret=>JSON.stringify({...localStorage,...sessionStorage}).includes(secret),wifiSecret),false);
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-code').textContent(),/-Password 'Example''123\$!'/);
    const wifiWarning=page.locator('#review-help .wifi-credential-warning');
    assert.ok(await wifiWarning.isVisible());
    assert.equal(await wifiWarning.locator('strong').innerText(),'Wi-Fi password included');
    assert.equal(await wifiWarning.locator('p').innerText(),'This script contains your Wi-Fi password in plain text. Anyone with a copy can read it.');
    assert.ok(await wifiWarning.locator('svg').isVisible());
    assert.ok(await wifiWarning.evaluate(el=>el.getBoundingClientRect().bottom<=document.getElementById('copy-script').getBoundingClientRect().top));
    assert.equal((await wifiWarning.textContent()).includes(wifiSecret),false);
    await page.locator('#choose-step').click();
    await page.locator('#choose-view').waitFor({state:'visible'});
    assert.equal(await page.locator('#review-code').textContent(),'');
    const wifiRow=cart.locator('li').filter({has:page.getByText('Wi-Fi profiles',{exact:true})});
    await wifiRow.getByRole('button',{name:'Edit Wi-Fi profiles',exact:true}).click();
    await wifiEditor.waitFor();
    assert.equal(await password.inputValue(),wifiSecret);
    await password.fill('Changed123!');
    await wifiEditor.locator('[data-cancel]').click();
    await wifiEditor.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>project.parts.wifi.wifiPassword),wifiSecret);
    await wifiRow.getByRole('button',{name:'Remove Wi-Fi profiles',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await wifiRow.count(),0);
    assert.equal(await page.evaluate(()=>Object.hasOwn(project.parts,'wifi')),false);
    // Registry keeps explicit views while translating safe physical WOW64 paths.
    await page.locator('#workspace-search').fill('Registry');
    const registryCard=items.locator('article[data-component-key="Built-in:RegistrySettings"]');
    await registryCard.locator('[data-action="add"]').click();
    const registryEditor=page.locator('#inline-editor[open]');
    await registryEditor.waitFor();
    assert.equal(await registryEditor.locator('#component-title').textContent(),'Registry');
    assert.equal(await registryEditor.locator('.registry-entry').count(),1);
    assert.equal(await registryEditor.locator('#registry-0-path').inputValue(),'');
    assert.equal(await registryEditor.locator('#registry-0-view').inputValue(),'Registry64');
    assert.equal(await registryEditor.locator('#commit').isDisabled(),true);
    assert.equal(await registryEditor.locator('#registry-input-message').textContent(),'');
    assert.equal(await registryEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),'../components/registry-staging.html');
    await checkModalActions(registryEditor.locator('[data-cancel]'),registryEditor.locator('#commit'));
    const registryHelp=registryEditor.getByRole('button',{name:'Help: Registry key',exact:true});
    assert.deepEqual(await registryHelp.evaluate(iconStyle),standardHelpStyle);
    await registryHelp.click();
    await opened('#help-registry-0-path');
    assert.match(await registryEditor.locator('#help-body-registry-0-path').textContent(),/HKLM.*HKCR.*HKU.*SYSTEM.*WOW6432Node/);
    await page.keyboard.press('Escape');
    await registryEditor.locator('#help-registry-0-path').waitFor({state:'hidden'});
    const regPath=registryEditor.locator('#registry-0-path'),regView=registryEditor.locator('#registry-0-view');
    await regPath.fill('HKCU:\\Software\\Example');
    assert.equal(await regPath.getAttribute('aria-invalid'),'true');
    await regPath.fill('HKLM:\\SYSTEM\\WOW6432Node\\Example');
    assert.equal(await regPath.getAttribute('aria-invalid'),'true');
    await regPath.fill('HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Example');
    assert.equal(await regView.inputValue(),'Registry32');
    assert.equal(await regView.isDisabled(),true);
    await registryEditor.locator('#registry-0-name').fill('Enabled');
    assert.equal(await regPath.inputValue(),'HKLM:\\SOFTWARE\\Example');
    assert.equal(await regView.isEnabled(),true);
    assert.equal(await regView.inputValue(),'Registry32');
    await registryEditor.locator('#registry-0-value').fill('0x1');
    assert.equal(await registryEditor.locator('#commit').isEnabled(),true);
    await registryEditor.getByRole('button',{name:'+ Add entry',exact:true}).click();
    assert.equal(await registryEditor.locator('.registry-entry').count(),2);
    await registryEditor.locator('#registry-1-path').fill('HKCR:\\Example');
    await registryEditor.locator('#registry-1-type').selectOption('Key');
    assert.equal(await registryEditor.locator('#registry-1-name,#registry-1-value').count(),0);
    await registryEditor.locator('#registry-1-view').selectOption('Default');
    await registryEditor.getByRole('button',{name:'+ Add entry',exact:true}).click();
    await registryEditor.locator('#registry-2-path').fill('HKEY_USERS\\S-1-5-18\\Software\\Example');
    await registryEditor.locator('#registry-2-type').selectOption('String');
    await registryEditor.locator('#registry-2-name').fill('Sample');
    await registryEditor.locator('#registry-2-value').fill('Test');
    assert.equal(await registryEditor.locator('#commit').isEnabled(),true);
    await registryEditor.locator('#commit').click();
    await registryEditor.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>BuilderComponents.commands('registry',project.parts.registry).map(c=>c.params)),[
      {Path:'HKLM:\\SOFTWARE\\Example',Name:'Enabled',Type:'DWord',Value:{raw:'([uint32]1)'},Registry32:true},
      {Path:'HKCR:\\Example'},
      {Path:'HKEY_USERS\\S-1-5-18\\Software\\Example',Name:'Sample',Type:'String',Value:'Test',Registry64:true}
    ]);
    await registryCard.locator('[data-action="edit"]').click();
    await registryEditor.waitFor();
    assert.equal(await registryEditor.locator('#registry-0-view').inputValue(),'Registry32');
    assert.equal(await registryEditor.locator('#registry-1-view').inputValue(),'Default');
    await registryEditor.getByRole('button',{name:'Remove entry 3',exact:true}).click();
    assert.equal(await registryEditor.locator('.registry-entry').count(),2);
    await registryEditor.locator('[data-cancel]').click();
    await registryEditor.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>project.parts.registry.registry.length),3);
    const registryRow=cart.locator('li').filter({has:page.getByText('Registry settings',{exact:true})});
    await registryRow.getByRole('button',{name:'Remove Registry settings',exact:true}).click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await registryRow.count(),0);
    // Each setting is discoverable by its registry value name. No is an
    // explicit write, while removing the selection drops the write entirely.
    await chooseCategory('presets');
    for (const [id,name,value] of [
      ['fast-startup','HiberbootEnabled','0'],['windows-sso','AutoAcceptSsoPermission','1'],
      ['first-sign-in','EnableFirstLogonAnimation','0'],['verbose-status','VerboseStatus','1'],
      ['long-paths','LongPathsEnabled','1'],
      ['oobe-updates','AllowOOBEUpdates','0'],['start-recommendations','HideRecommendedSection','1']
    ]) {
      await page.locator('#workspace-search').fill(name);
      const tile=items.locator('article[data-component-key="Built-in:'+name+'"]');
      await tile.locator('[data-action="add"]').click();
      await registryEditor.waitFor();
      assert.equal(await registryEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),'../components/'+id+'.html');
      const radios=registryEditor.locator('input[name="preset-value"]');
      assert.equal(await radios.count(),2);
      assert.equal(await registryEditor.locator('input[name="preset-value"]:checked').count(),0);
      assert(await registryEditor.locator('#commit').isDisabled());
      if (id==='fast-startup') {
        await registryEditor.locator('.field-help-toggle').click();
        await opened('#help-preset-fast-startup');
        assert.match(await registryEditor.locator('#help-body-preset-fast-startup').textContent(),/HiberbootEnabled/);
        await page.keyboard.press('Escape');
        await registryEditor.locator('#help-preset-fast-startup').waitFor({state:'hidden'});
      }
      const radio=registryEditor.locator('input[name="preset-value"][value="'+value+'"]');
      await radio.check();
      await registryEditor.locator('#commit').click();
      await registryEditor.waitFor({state:'detached'});
      const row=cart.locator('li[data-selection-key="'+id+'"]');
      assert.equal(await page.evaluate(key=>project.parts[key].registry[0].value,id),value);
      await row.locator('[data-edit]').click();
      await registryEditor.waitFor();
      assert(await radio.isChecked());
      await registryEditor.locator('[data-cancel]').click();
      await registryEditor.waitFor({state:'detached'});
      await row.locator('[data-remove-item]').click();
      await removeDialog.waitFor({state:'visible'});
      await page.locator('#selection-remove-accept').click();
      await removeDialog.waitFor({state:'hidden'});
      assert.equal(await row.count(),0);
    }
    // The remaining Windows settings use the same modal, help and footer controls.
    await page.locator('#workspace-search').fill('');
    const settingsEditor=page.locator('#inline-editor[open]');
    const openSettings=async(id,title,doc)=>{
      // Reset the category and search explicitly so the card cannot be hidden
      // by the previous component's search or a catalog redraw.
      await page.locator('[data-workspace-category="settings"]').click();
      await page.locator('#workspace-search').fill(title);
      const target=items.locator('article[data-component-key="Built-in:'+id+'"]');
      await target.waitFor({state:'visible'});
      await target.locator('[data-action="add"]').click();
      await settingsEditor.waitFor();
      assert.equal(await settingsEditor.locator('#component-title').textContent(),title);
      assert.equal(await settingsEditor.getByRole('link',{name:'Documentation',exact:true}).getAttribute('href'),componentGuide(doc));
      await checkModalActions(settingsEditor.locator('[data-cancel]'),settingsEditor.locator('#commit'));
      for(const help of await settingsEditor.locator('.field-help-toggle').all())assert.deepEqual(await help.evaluate(iconStyle),standardHelpStyle);
      assert.equal(await settingsEditor.locator('.notice').count(),0);
    };
    const field=id=>settingsEditor.locator('#'+id);
    const saveSettings=async()=>{
      assert.equal(await field('commit').isEnabled(),true);
      await field('commit').click();
      await settingsEditor.waitFor({state:'detached'});
    };
    const commandsFor=type=>page.evaluate(type=>BuilderComponents.commands(type,project.parts[type]),type);
    const aligned=async(a,b)=>{
      const x=await field(a).boundingBox(),y=await field(b).boundingBox();
      assert(Math.abs(x.y-y.y)<0.5&&Math.abs(x.height-y.height)<0.5,JSON.stringify({a,b,x,y}));
    };
    await openSettings('EnvironmentVariables','Environment variables','environment-variables.md');
    assert.equal(await field('commit').isDisabled(),true);
    assert.equal(await field('appendPath').count(),0);
    assert((await field('variables-0-name').boundingBox()).width>(await field('variables-0-action').boundingBox()).width*1.5);
    await aligned('variables-0-name','variables-0-action');
    const checkEntryFocus=async(locator)=>{
      await locator.focus();
      const style=await locator.evaluate(el=>{const s=getComputedStyle(el);return {width:s.outlineWidth,offset:s.outlineOffset,color:s.outlineColor,style:s.outlineStyle,focused:document.activeElement===el,expected:s.getPropertyValue('--soft').trim()};});
      assert.equal(style.focused,true);
      assert.equal(style.width,'1px',JSON.stringify(style));
      assert.equal(style.offset,'-1px',JSON.stringify(style));
      assert.equal(style.style,'solid');
      const neutral=await locator.evaluate(el=>{const s=getComputedStyle(el);return s.outlineColor===s.borderTopColor;});
      assert.equal(neutral,true,'Entry focus should use the existing border, not a detached ring');
    };
    await checkEntryFocus(field('variables-0-name'));
    await checkEntryFocus(field('variables-0-action'));
    await field('variables-0-name').fill('ToolsRoot');
    await field('variables-0-action').selectOption('Remove');
    assert.equal(await field('variables-0-value').count(),0);
    await field('variables-0-action').selectOption('Set');
    await field('variables-0-value').fill('%ProgramData%\\Tools');
    await settingsEditor.locator('[data-field="variables.0.expand"]').check();
    await saveSettings();
    assert.deepEqual((await commandsFor('variables')).map(c=>c.params),[{Name:'ToolsRoot',Value:'%ProgramData%\\Tools',ExpandString:true}]);
    await openSettings('ExtendPath','Extend PATH','environment-variables.md');
    assert.equal(await field('appendPath').inputValue(),'');
    assert.equal(await field('commit').isDisabled(),true);
    await checkEntryFocus(field('appendPath'));
    await field('appendPath').fill('%ProgramData%\\Tools\\bin\nC:\\Tools');
    await saveSettings();
    assert.deepEqual((await commandsFor('path'))[0].params,{AppendPath:['%ProgramData%\\Tools\\bin','C:\\Tools']});
    await openSettings('Folders','Folders','file-system.md');
    assert.deepEqual(await field('fileOperations-0-action').locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['CreateFolder','RemoveFolder']);
    assert.equal(await field('fileOperations-0-action').inputValue(),'CreateFolder');
    await field('fileOperations-0-path').fill('%SystemDrive%\\Tools');
    await saveSettings();
    assert.equal((await commandsFor('folders'))[0].name,'Add-OSDStageDirectory');
    await openSettings('Files','Files','file-system.md');
    assert.deepEqual(await field('fileOperations-0-action').locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['Copy','Content','RemoveFile']);
    await field('fileOperations-0-source').fill('Files\\config.ini');
    await field('fileOperations-0-path').fill('%SystemDrive%\\Tools\\config.ini');
    const sourceHelp=settingsEditor.getByRole('button',{name:'Help: Source file',exact:true});
    await sourceHelp.click();
    await opened('#help-fileOperations-0-source');
    assert.match(await field('help-body-fileOperations-0-source').textContent(),/Supply the source file separately.*WinPE.*absolute path/);
    await page.keyboard.press('Escape');
    await settingsEditor.locator('[data-field="fileOperations.0.force"]').check();
    await settingsEditor.getByRole('button',{name:'+ Add operation',exact:true}).click();
    await field('fileOperations-1-action').selectOption('Content');
    await field('fileOperations-1-path').fill('%SystemDrive%\\Tools\\notes.txt');
    await field('fileOperations-1-content').fill('Fixture');
    await settingsEditor.getByRole('button',{name:'Move operation 2 up',exact:true}).click();
    assert.equal(await field('fileOperations-0-action').inputValue(),'Content');
    await settingsEditor.getByRole('button',{name:'Move operation 1 down',exact:true}).click();
    assert.equal(await field('fileOperations-0-action').inputValue(),'Copy');
    await saveSettings();
    assert.deepEqual((await commandsFor('files')).map(c=>c.name),['Add-OSDStageFile','Add-OSDStageFile']);
    assert.equal(await page.evaluate(()=>BuilderCore.requiredFiles(BuilderComponents.state('files',project.parts.files),[])[0].path),'Files\\config.ini');
    await openSettings('Services','Services','services.md');
    assert.equal(await settingsEditor.getByRole('button',{name:'+ Add service configuration',exact:true}).count(),1);
    await field('services-0-name').fill('Spooler');
    await field('services-0-state').selectOption('Running');
    await field('services-0-startup').selectOption('Disabled');
    assert.equal(await field('services-0-state').inputValue(),'');
    assert.equal(await field('services-0-state').locator('option[value="Running"]').count(),0);
    await field('services-0-state').selectOption('Stopped');
    await field('services-0-timeout').fill('301');
    assert.equal(await field('commit').isDisabled(),true);
    await field('services-0-timeout').fill('30');
    await saveSettings();
    assert.deepEqual((await commandsFor('services'))[0].params,{Name:'Spooler',StartupType:'Disabled',State:'Stopped',TimeoutSeconds:30});
    await openSettings('StartMenu','Start menu','desktop-settings.md');
    assert.equal(await field('start-mode').inputValue(),'pins');
    assert.equal(await field('taskbar-mode').count(),0);
    assert.equal(await field('start-mode').locator('option[value="none"]').count(),0);
    assert.equal(await field('commit').isDisabled(),true);
    await aligned('startPins-0-kind','startPins-0-value');
    await checkEntryFocus(field('start-mode'));
    await checkEntryFocus(field('startPins-0-value'));
    await field('startPins-0-value').fill('MSEdge');
    await settingsEditor.getByRole('button',{name:'+ Add pin',exact:true}).click();
    await field('startPins-1-value').fill('Microsoft.Windows.Explorer');
    await settingsEditor.getByRole('button',{name:'Move pin 2 up',exact:true}).click();
    assert.equal(await field('startPins-0-value').inputValue(),'Microsoft.Windows.Explorer');
    await field('start-mode').selectOption('json');
    assert.equal(await field('start-json-compatibility').count(),0,'Current supports both Start modes');
    await field('startJson').fill('Files\\Start.txt');
    assert.equal(await field('commit').isDisabled(),true);
    await field('startJson').fill('Files\\Start.json');
    assert.equal(await field('commit').isEnabled(),true);
    await field('start-mode').selectOption('inline');
    assert.equal(await field('start-json-compatibility').count(),0);
    await field('startInlineJson').fill('{"pinnedList":[],"applyOnce":false}');
    assert.equal(await field('commit').isEnabled(),true);
    await field('startApplyMode').selectOption('once');
    assert.match(await field('settings-input-message').textContent(),/conflicts/);
    assert.equal(await field('commit').isDisabled(),true);
    await field('startApplyMode').selectOption('auto');
    await field('startInlineJson').fill('{"pinnedList":[{"desktopAppId":"MSEdge"}],"applyOnce":true}');
    await saveSettings();
    assert.deepEqual((await commandsFor('startmenu')).map(c=>c.params),[{Pins:{raw:"@(@{ desktopAppId = 'MSEdge' })"}}]);
    // The apply-once default preserves compatibility with 1.0.0.
    const legacyStart=await page.evaluate(()=>WorkspaceCode.build(project,[]));
    assert.deepEqual(legacyStart.issues,[]);
    assert(!legacyStart.code.includes("ContainsKey('ApplyOnce')"));
    // Save the opt-in recurring mode before checking the combined deployment.
    await cart.locator('li[data-selection-key="startmenu"] [data-edit]').click();
    await settingsEditor.waitFor();
    await field('startApplyMode').selectOption('auto');
    await field('startInlineJson').fill('{"pinnedList":[{"desktopAppId":"MSEdge"}],"applyOnce":false}');
    assert.equal(await field('commit').isEnabled(),true);
    await saveSettings();
    assert.deepEqual((await commandsFor('startmenu')).map(c=>c.params),[{Pins:{raw:"@(@{ desktopAppId = 'MSEdge' })"},ApplyOnce:false}]);
    await openSettings('Taskbar','Taskbar','desktop-settings.md');
    assert.equal(await field('taskbar-mode').inputValue(),'pins');
    assert.equal(await field('start-mode').count(),0);
    assert.equal(await field('taskbar-mode').locator('option[value="none"]').count(),0);
    assert.equal(await field('commit').isDisabled(),true);
    await aligned('taskbarPins-0-kind','taskbarPins-0-value');
    assert.equal(await field('taskbarPinMode').count(),0);
    await field('taskbarPins-0-value').fill('MSEdge');
    await saveSettings();
    assert.deepEqual((await commandsFor('taskbar')).map(c=>c.params),[{Pins:{raw:"@(@{ desktopAppId = 'MSEdge' })"}}]);
    await cart.locator('li[data-selection-key="taskbar"] [data-edit]').click();
    await settingsEditor.waitFor();
    assert.equal(await field('taskbarPinMode').count(),0);
    assert.equal(await field('taskbarPins-0-value').inputValue(),'MSEdge');
    await field('taskbar-mode').selectOption('empty');
    assert.equal(await field('taskbarPinMode').isVisible(),false);
    await saveSettings();
    assert.deepEqual((await commandsFor('taskbar')).map(c=>c.params),[{Pins:{raw:'@()'}}]);
    await openSettings('DefaultAssociations','Default associations','default-associations.md');
    await field('associations-0-identifiers').fill('https');
    await field('associations-0-progid').fill('ChromeHTML');
    await field('associations-0-appname').fill('Google Chrome');
    assert.equal(await field('commit').isEnabled(),true);
    await field('association-mode').selectOption('xml');
    await field('associationXml').fill('Files\\Defaults.xml');
    assert.equal(await field('commit').isEnabled(),true);
    await field('association-mode').selectOption('inline');
    const inlineXML=field('associationInlineXml');
    for(const invalid of ['<broken>','<!DOCTYPE DefaultAssociations [<!ENTITY x "x">]><DefaultAssociations/>','<DefaultAssociations Version="1"><Association Identifier=".pdf" ProgId="PDF" ApplicationName="PDF"/></DefaultAssociations>','<DefaultAssociations><Association Identifier=".pdf" ProgId="PDF" ApplicationName="PDF"/><Association Identifier=".PDF" ProgId="Other" ApplicationName="Other"/></DefaultAssociations>','<DefaultAssociations><Association Identifier=".pdf,.txt" ProgId="PDF" ApplicationName="PDF"/></DefaultAssociations>']){
      await inlineXML.fill(invalid);assert.equal(await field('commit').isDisabled(),true,invalid);
    }
    const validXML='<?xml version="1.0"?><DefaultAssociations><Association Identifier=".pdf" ProgId="Acrobat.Document.DC" ApplicationName="Adobe &amp; Acrobat" /></DefaultAssociations>';
    await inlineXML.fill(validXML);
    await saveSettings();
    assert.deepEqual((await commandsFor('associations'))[0].params,{Identifier:['.pdf'],ProgId:'Acrobat.Document.DC',AppName:'Adobe & Acrobat'});
    await cart.locator('li[data-selection-key="associations"] [data-edit]').click();
    await settingsEditor.waitFor();
    assert.equal(await field('association-mode').inputValue(),'inline');
    assert.equal(await field('associationInlineXml').inputValue(),validXML);
    await settingsEditor.locator('[data-cancel]').click();
    await settingsEditor.waitFor({state:'detached'});
    await openSettings('WindowsUpdate','Windows Update','windows-update.md');
    assert.equal(await field('updates-action').inputValue(),'install');
    assert.equal(await settingsEditor.locator('[data-field="drivers"]').isChecked(),false);
    await settingsEditor.locator('[data-field="drivers"]').check();
    assert.equal(await field('driverClassMode').inputValue(),'all');
    await field('driverClassMode').selectOption('include');
    assert.equal(await field('commit').isDisabled(),true);
    await settingsEditor.locator('[data-driver-class="Networking"]').check();
    await field('driver-custom').fill('FutureClass');
    await field('updates-action').selectOption('scan');
    assert.equal(await field('commit').isEnabled(),true);
    await field('driverClassMode').selectOption('all');
    await field('driverClassMode').selectOption('include');
    assert.equal(await field('commit').isDisabled(),true);
    await settingsEditor.locator('[data-driver-class="Networking"]').check();
    await field('driver-custom').fill('FutureClass');
    await saveSettings();
    assert.deepEqual((await commandsFor('updates'))[0].params,{IncludeDrivers:true,DriverClass:['Networking','FutureClass'],ScanOnly:true,TimeoutMinutes:30});
    await cart.locator('li[data-selection-key="updates"] [data-edit]').click();
    await settingsEditor.waitFor();
    await field('driverClassMode').selectOption('exclude');
    assert.equal(await field('commit').isDisabled(),true);
    await settingsEditor.locator('[data-driver-class="Firmware"]').check();
    await saveSettings();
    assert.deepEqual((await commandsFor('updates'))[0].params,{IncludeDrivers:true,ExcludeDriverClass:['Firmware'],ScanOnly:true,TimeoutMinutes:30});
    // Validate the combined generated deployment, including required external files.
    const combinedSettings=await page.evaluate(()=>WorkspaceCode.build(project,[]));
    assert.match(combinedSettings.code,/Install-Module OSDStage -Repository PSGallery -Scope CurrentUser -Force -SkipPublisherCheck -ErrorAction Stop/);
    assert.doesNotMatch(combinedSettings.code,/-RequiredVersion|-AllowPrerelease/);
    assert.deepEqual(combinedSettings.issues,[]);
    assert(combinedSettings.files.some(f=>f.path==='Files\\config.ini'));
    // Match actual staged command lines, not cmdlet names in the compatibility guard.
    const stagedNames=Array.from(combinedSettings.code.matchAll(/^[ \t]*Add-OSDStage([A-Za-z]+)\b/gm),m=>m[1]);
    for(const name of ['EnvironmentVariable','Directory','File','Service','StartPins','TaskbarPins','DefaultAssociation','WindowsUpdate'])assert(stagedNames.includes(name),name);
    assert(stagedNames.indexOf('Directory')<stagedNames.indexOf('File'));
    assert(stagedNames.indexOf('DefaultAssociation')<stagedNames.indexOf('WindowsUpdate'));
    const configAt=combinedSettings.code.search(/^[ \t]*Set-OSDStageConfiguration\b/m);
    for(const parameter of ['ApplyOnce','ExcludeDriverClass']){
      const guardAt=combinedSettings.code.indexOf("ContainsKey('"+parameter+"')");
      assert(guardAt>=0&&guardAt<configAt,parameter+' compatibility guard must precede configuration');
    }
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-code').textContent(),/Add-OSDStageWindowsUpdate/);
    await page.locator('#choose-step').click();
    await page.locator('#choose-view').waitFor({state:'visible'});
    for(const key of ['variables','path','files','folders','services','startmenu','taskbar','associations','updates']){
      const row=cart.locator('li[data-selection-key="'+key+'"]');
      await row.locator('[data-remove-item]').click();
      await removeDialog.waitFor({state:'visible'});
      await page.locator('#selection-remove-accept').click();
      await removeDialog.waitFor({state:'hidden'});
      assert.equal(await row.count(),0);
    }
    await page.locator('[data-workspace-category="apps"]').click();
    await page.locator('#workspace-search').fill('Microsoft 365 Apps');
    const officeCard=items.locator('[data-component-key="Built-in:Microsoft365Apps"]');
    const officeDialog=page.locator('#app-dialog[open]'),officeField=key=>officeDialog.locator('[data-field="'+key+'"]');
    await officeCard.locator('[data-action="add"]').click();
    await officeDialog.waitFor();
    assert.equal(await officeDialog.locator('#office-format').inputValue(),'designer');
    await checkAppDocumentation(officeDialog,'microsoft-365-apps.md');
    assert.equal(await officeDialog.locator('.appdetail').count(),0);
    assert.equal(await officeField('appOptions.Microsoft365Apps.odtUri').count(),0);
    for(const key of ['officeVersion','officeRemoveMsi','officeFileFormat','officeAddonLanguage','officeMode','officeFallback'])assert.equal(await officeField(key).count(),0,key);
    assert.deepEqual(await officeField('officeChannel').locator('option').evaluateAll(nodes=>nodes.map(el=>el.value).sort()),['BetaChannel','Current','CurrentPreview','MonthlyEnterprise','SemiAnnual','SemiAnnualPreview']);
    await officeField('officeArchitecture').selectOption('x86');
    await officeField('officeChannel').selectOption('Current');
    await officeField('officeProduct').selectOption('O365BusinessRetail');
    await officeDialog.locator('[data-office-app="Access"]').uncheck();
    await officeDialog.locator('[data-office-app="Teams"]').uncheck();
    await officeField('officeVisio').check();
    await officeField('officeProject').check();
    await officeField('officeShared').check();
    await officeField('officeDevice').check();
    assert.equal(await officeDialog.locator('#app-save').isDisabled(),true);
    await officeField('officeDevice').uncheck();
    await officeField('officeUpdates').uncheck();
    await officeField('officeAcceptEula').uncheck();
    await officeDialog.locator('#office-primary-language').selectOption('en-us');
    assert.equal(await officeDialog.locator('#app-save').isEnabled(),true);
    await officeDialog.locator('#app-save').click();
    await officeDialog.waitFor({state:'hidden'});
    const officeParams=await page.evaluate(()=>BuilderCore.commands(BuilderScopes.appState(project.parts.apps),APPS,'stage').find(c=>c.name==='Add-OSDStageMicrosoft365Apps').params);
    assert.deepEqual(officeParams,{ProductId:'O365BusinessRetail',Architecture:'x86',Channel:'Current',Language:['en-us','nl-nl'],ExcludeApp:['Access','Teams'],IncludeVisio:true,IncludeProject:true,SharedComputerLicensing:true,DeviceBasedLicensing:false,UpdatesEnabled:false,AcceptEula:false});
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    const nativeOffice=await page.locator('#review-code').textContent();
    assert.equal(await wifiWarning.count(),0);
    assert.ok(await page.locator('#review-intro').isVisible());
    assert.equal(await page.locator('#review-help').getByText('Files to supply',{exact:true}).count(),0);
    assert.match(nativeOffice,/Add-OSDStageMicrosoft365Apps/);
    assert.match(nativeOffice,/-ExcludeApp @\('Access',\s*'Teams'\)/);
    assert.doesNotMatch(nativeOffice,/ConfigurationXml|\$officeXmlPath|WriteAllText|<Configuration>|OfficeDeploymentToolUri/);
    await page.locator('#choose-step').click();
    await officeCard.locator('[data-action="edit"]').click();
    await officeDialog.waitFor();
    await officeDialog.locator('#office-format').selectOption('xml');
    assert.equal(await officeDialog.locator('.appdetail').count(),0);
    assert.equal(await officeField('appOptions.Microsoft365Apps.odtUri').count(),0);
    assert.equal(await officeField('officeArchitecture').count(),0);
    assert.equal(await officeDialog.locator('#app-save').isDisabled(),true);
    await officeField('officeXmlPath').fill('Files\\Office.xml');
    await officeDialog.locator('#app-save').click();
    await officeDialog.waitFor({state:'hidden'});
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-help').textContent(),/Office configuration.*Files\\Office\.xml/);
    const filesNote=page.locator('#review-help .project-empty p');
    assert.equal(await filesNote.innerText(),'The download includes only the PowerShell script. Supply the listed files separately. For relative paths, place the Files folder next to your deployment script. Absolute paths must be accessible in WinPE.');
    assert.equal(await filesNote.locator('code').innerText(),'Files');
    const suppliedOffice=await page.locator('#review-code').textContent();
    assert.match(suppliedOffice,/-ConfigurationXml \(Join-Path \$stageFilesRoot 'Files\\Office\.xml'\)/);
    assert.doesNotMatch(suppliedOffice,/\$officeXmlPath|WriteAllText|<Configuration>|-IncludeVisio|-ProductId|-Language|OfficeDeploymentToolUri/);
    // Removing the final component in Review must also clear the script and file instructions.
    const officeRow=cart.locator('li[data-selection-key="builtin:Microsoft365Apps"]');
    await officeRow.locator('[data-remove-item]').click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await officeRow.count(),0);
    await checkEmptyReview();
    await page.locator('[data-workspace-category="apps"]').click();
    await page.locator('#workspace-search').fill('Microsoft Teams');
    const teamsCard=items.locator('[data-component-key="Built-in:MicrosoftTeams"]'),teamsDialog=page.locator('#app-dialog[open]');
    await teamsCard.locator('[data-action="add"]').click();
    await teamsDialog.waitFor();
    const teamsArchitecture=teamsDialog.locator('[data-field="appOptions.MicrosoftTeams.architecture"]'),teamsAddin=teamsDialog.locator('[data-field="appOptions.MicrosoftTeams.addin"]');
    assert.equal(await teamsArchitecture.inputValue(),'x64');
    assert.deepEqual(await teamsArchitecture.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['x64','x86','arm64']);
    assert.equal(await teamsArchitecture.locator('option[value="arm64"]').evaluate(el=>el.disabled),true);
    assert.match(await teamsArchitecture.locator('option[value="arm64"]').textContent(),/not compatible with x64/);
    assert.equal(await teamsArchitecture.locator('option[value="x86"]').evaluate(el=>el.disabled),false);
    assert.equal(await teamsAddin.isChecked(),true);
    assert.equal(await teamsDialog.locator('[data-field="appOptions.MicrosoftTeams.bootstrapper"],.appdetail,.option').count(),0);
    await checkAppDocumentation(teamsDialog,'microsoft-teams.md');
    await checkFullWidthAppFields(teamsDialog);
    const teamsLayout=await teamsDialog.locator('.teams-fields').evaluate(el=>{
      const a=el.querySelector('select').getBoundingClientRect(),b=el.querySelector('.teams-addin').getBoundingClientRect(),input=el.querySelector('input').getBoundingClientRect();
      return {height:a.height,stacked:b.top>a.bottom,centered:Math.abs((b.top+b.bottom)/2-(input.top+input.bottom)/2)<1,regular:getComputedStyle(el.querySelector('.teams-addin span')).fontWeight==='400'};
    });
    assert(Math.abs(teamsLayout.height-44)<1&&teamsLayout.stacked&&teamsLayout.centered&&teamsLayout.regular,JSON.stringify(teamsLayout));
    await teamsDialog.locator('#app-save').click();
    await teamsDialog.waitFor({state:'hidden'});
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-code').textContent(),/Add-OSDStageMicrosoftTeams -InstallMeetingAddin:\$true/);
    await page.locator('#choose-step').click();
    await teamsCard.locator('[data-action="edit"]').click();
    await teamsDialog.waitFor();
    assert.equal(await teamsAddin.isChecked(),true);
    await teamsArchitecture.selectOption('x86');
    await teamsAddin.uncheck();
    await teamsDialog.locator('#app-save').click();
    await teamsDialog.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>BuilderCore.commands(BuilderScopes.appState(project.parts.apps),APPS,'stage').find(c=>c.name==='Add-OSDStageMicrosoftTeams').params),{Architecture:'x86',InstallMeetingAddin:false});
    await teamsCard.locator('[data-action="edit"]').click();
    await teamsDialog.waitFor();
    await teamsArchitecture.selectOption('x64');
    await teamsAddin.check();
    await teamsDialog.locator('#app-save').click();
    await teamsDialog.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>BuilderCore.commands(BuilderScopes.appState(project.parts.apps),APPS,'stage').find(c=>c.name==='Add-OSDStageMicrosoftTeams').params),{Architecture:'x64',InstallMeetingAddin:true});
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-code').textContent(),/Add-OSDStageMicrosoftTeams -InstallMeetingAddin:\$true/);
    // Previously saved configurations must not silently export an incompatible script.
    await page.evaluate(()=>{project.parts.apps.appOptions.MicrosoftTeams.architecture='arm64';renderReview();});
    assert.equal(await page.locator('#review-output').isVisible(),false);
    assert.match(await page.locator('#review-help').textContent(),/Microsoft Teams: ARM64 is not compatible with this x64 deployment/);
    await page.evaluate(()=>{project.parts.apps.appOptions.MicrosoftTeams.architecture='x64';renderReview();});
    await page.locator('#review-output').waitFor({state:'visible'});
    await page.locator('#choose-step').click();
    const teamsRow=cart.locator('li[data-selection-key="builtin:MicrosoftTeams"]');
    await teamsRow.locator('[data-remove-item]').click();
    await removeDialog.waitFor({state:'visible'});
    await page.locator('#selection-remove-accept').click();
    await removeDialog.waitFor({state:'hidden'});
    assert.equal(await teamsRow.count(),0);
    await page.locator('[data-workspace-category="apps"]').click();
    await page.locator('#workspace-search').fill('Adobe Acrobat');
    const adobeCard=items.locator('[data-component-key="Built-in:AdobeAcrobatUnified"]');
    await adobeCard.locator('[data-action="add"]').click();
    const adobeDialog=page.locator('#app-dialog[open]');
    await adobeDialog.waitFor();
    assert.equal(await adobeDialog.locator('[data-field="appOptions.AdobeAcrobatUnified.architecture"]').inputValue(),'x64');
    assert.equal(await adobeDialog.locator('#appsettings [data-field]').count(),1);
    await checkAppDocumentation(adobeDialog,'adobe-acrobat.md');
    await checkFullWidthAppFields(adobeDialog);
    assert.equal(await adobeDialog.locator('[data-field$=".timeout"],[data-field$=".packageUri"]').count(),0);
    assert.match((await adobeDialog.locator('#app-save').textContent()).trim(),/^Add to deployment$/i);
    await adobeDialog.locator('#app-cancel').click();
    await adobeDialog.waitFor({state:'hidden'});
    for(const browser of [
      {id:'GoogleChromeEnterprise',search:'Google Chrome',architectures:['x64','x86','arm64'],fields:1},
      {id:'MozillaFirefoxEnterprise',search:'Mozilla Firefox',architectures:['x64','x86'],fields:3}
    ]){
      await page.locator('#workspace-search').fill(browser.search);
      const card=items.locator('[data-component-key="Built-in:'+browser.id+'"]');
      await card.locator('[data-action="add"]').click();
      const dialog=page.locator('#app-dialog[open]');
      await dialog.waitFor();
      const architecture=dialog.locator('[data-field="appOptions.'+browser.id+'.architecture"]');
      assert.equal(await architecture.inputValue(),'x64');
      assert.deepEqual(await architecture.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),browser.architectures);
      if(browser.architectures.includes('arm64'))assert.equal(await architecture.locator('option[value="arm64"]').evaluate(el=>el.disabled),true);
      assert.equal(await dialog.locator('#appsettings [data-field]').count(),browser.fields);
      await checkAppDocumentation(dialog,browser.id==='GoogleChromeEnterprise'?'google-chrome.md':'mozilla-firefox.md');
      await checkFullWidthAppFields(dialog);
      if(browser.id==='MozillaFirefoxEnterprise'){
        const help=dialog.locator('.field-help-toggle');
        assert.equal(await help.count(),2);
        for(const toggle of await help.all())assert.deepEqual(await toggle.evaluate(iconStyle),standardHelpStyle);
        const channel=dialog.getByRole('button',{name:'Help: Firefox channel'});
        await channel.click();
        await opened('#help-firefoxChannel');
        assert.match(await dialog.locator('#help-body-firefoxChannel').textContent(),/ESR:.*Longer support cycle/);
        await page.keyboard.press('Escape');
        await dialog.locator('#help-firefoxChannel').waitFor({state:'hidden'});
        const language=dialog.getByRole('button',{name:'Help: Firefox language'});
        await language.click();
        await opened('#help-firefoxLanguage');
        assert.match(await dialog.locator('#help-body-firefoxLanguage').textContent(),/en-US.*nl.*de/);
        await page.keyboard.press('Escape');
        await dialog.locator('#help-firefoxLanguage').waitFor({state:'hidden'});
      }
      assert.equal(await dialog.locator('.appdetail,[data-field$=".timeout"],[data-field$=".packageUri"]').count(),0);
      assert.match((await dialog.locator('#app-save').textContent()).trim(),/^Add to deployment$/i);
      await dialog.locator('#app-cancel').click();
      await dialog.waitFor({state:'hidden'});
    }
    for(const app of [{id:'ZoomWorkplace',name:'Zoom Workplace'},{id:'CiscoWebex',name:'Cisco Webex'}]){
      await page.locator('#workspace-search').fill(app.name);
      const card=items.locator('[data-component-key="Built-in:'+app.id+'"]');
      await card.locator('[data-action="add"]').click();
      const dialog=page.locator('#app-dialog[open]');
      await dialog.waitFor();
      const save=dialog.locator('#app-save');
      assert.equal(await dialog.locator('[data-field$=".packageUri"],[data-field$=".timeout"]').count(),0);
      assert.equal(await dialog.locator('.app-plain-check span').first().evaluate(el=>getComputedStyle(el).fontWeight),'400');
      assert.equal(await save.isEnabled(),true);
      await checkAppDocumentation(dialog,app.id==='ZoomWorkplace'?'zoom-workplace.md':'cisco-webex.md');
      assert.equal(await dialog.locator('.appdetail,details,summary').count(),0);
      for(const check of await dialog.locator('#appsettings input[type=checkbox]').all())assert.equal(await check.isChecked(),false);
      await checkFullWidthAppFields(dialog);
      if(app.id==='ZoomWorkplace'){
        const config=dialog.locator('#app-config'),recommend=dialog.locator('#app-recommend'),sso=dialog.locator('#app-sso');
        assert.equal(await dialog.locator('.field-help-toggle').count(),3);
        assert.equal(await config.isVisible(),true);
        assert.equal(await recommend.isVisible(),true);
        const geometry=await dialog.locator('.app-preferences.app-stacked-fields').evaluate(el=>{const a=el.querySelector('#app-config').getBoundingClientRect(),b=el.querySelector('#app-recommend').getBoundingClientRect();return {stacked:b.top>a.bottom,equal:Math.abs(a.width-b.width)<1};});
        assert.deepEqual(geometry,{stacked:true,equal:true});
        await config.fill('{"Bad":}');
        assert.equal(await save.isDisabled(),true);
        assert.equal(await config.getAttribute('aria-invalid'),'true');
        await config.fill('{"DisableZoomOnboarding":true}');
        await recommend.fill('[]');
        assert.equal(await save.isDisabled(),true);
        await recommend.fill('{"AudioAutoAdjust":true}');
        await sso.fill('https://example.zoom.us');
        assert.equal(await save.isDisabled(),true);
        await sso.fill('example.zoom.us');
        assert.equal(await save.isEnabled(),true);
      }else{
        assert.equal(await dialog.locator('[data-field="appOptions.CiscoWebex.eula"]').isChecked(),false);
        assert.equal(await dialog.locator('#app-msi').isVisible(),true);
        await dialog.locator('#app-msi').fill('ALLUSERS=2');
        assert.equal(await save.isDisabled(),true);
        await dialog.locator('#app-msi').fill('INSTALLWV2=1');
        assert.equal(await save.isEnabled(),true);
      }
      await dialog.locator('#app-cancel').click();
      await dialog.waitFor({state:'hidden'});
    }
    for(const app of [
      {id:'VisualStudioCode',name:'Visual Studio Code',doc:'visual-studio-code.md'},
      {id:'VisualCRedist',name:'Visual C++',doc:'runtime-prerequisites.md'},
      {id:'DotNetStandaloneRuntime',name:'.NET Runtime',doc:'runtime-prerequisites.md'},
      {id:'DotNetDesktopRuntime',name:'.NET Desktop Runtime',doc:'runtime-prerequisites.md'},
      {id:'MicrosoftCompanyPortal',name:'Microsoft Company Portal',doc:'microsoft-company-portal.md'},
      {id:'CMTraceOpen',name:'CMTrace Open',doc:'cmtrace-open.md'}
    ]){
      await page.locator('#workspace-search').fill(app.name);
      const card=items.locator('[data-component-key="Built-in:'+app.id+'"]');
      await card.locator('[data-action="add"],[data-action="edit"]').click();
      const dialog=page.locator('#app-dialog[open]');
      await dialog.waitFor();
      await checkAppDocumentation(dialog,app.doc);
      await checkFullWidthAppFields(dialog);
      await dialog.locator('#app-cancel').click();
      await dialog.waitFor({state:'hidden'});
    }
    for(const entry of [{id:'VisualCRedist',name:'Visual C++'},{id:'DotNetStandaloneRuntime',name:'.NET Runtime'},{id:'DotNetDesktopRuntime',name:'.NET Desktop Runtime'}]){
      await page.locator('#workspace-search').fill(entry.name);
      const card=items.locator('[data-component-key="Built-in:'+entry.id+'"]');
      await card.locator('[data-action="add"],[data-action="edit"]').click();
      const dialog=page.locator('#app-dialog[open]');
      await dialog.waitFor();
      const choices=dialog.locator('[data-architecture-choice]');
      assert.deepEqual(await choices.evaluateAll(nodes=>nodes.map(el=>el.value)),['x86','x64','arm64']);
      assert.equal(await dialog.locator('[data-architecture-choice][value="arm64"]').isDisabled(),true);
      assert.equal(await dialog.locator('[data-architecture-choice][value="x86"]').isEnabled(),true);
      assert.deepEqual(await choices.evaluateAll(nodes=>nodes.filter(el=>el.checked).map(el=>el.value)),['x64']);
      await dialog.locator('[data-architecture-choice][value="x64"]').uncheck();
      assert.equal(await dialog.locator('#app-save').isDisabled(),true);
      await dialog.locator('[data-architecture-choice][value="x86"]').check();
      await dialog.locator('[data-architecture-choice][value="x64"]').check();
      assert.equal(await dialog.locator('#app-save').isEnabled(),true);
      if(entry.id!=='VisualCRedist'){
        assert.equal(await dialog.locator('[data-field="dotnetRuntime"],[data-field="dotnetDesktop"]').count(),0);
        const versions=dialog.locator('[data-field="appOptions.'+entry.id+'.channel"]');
        assert.equal(await versions.inputValue(),'10.0');
        const requirement=dialog.locator('[data-app-module-note]');
        assert.equal(await requirement.isVisible(),false);
        await versions.selectOption('10.0+11.0');
        assert.equal(await requirement.isVisible(),false,'Current supports .NET 11 without switching to a local module');
        assert.equal(await dialog.locator('#app-save').isEnabled(),true);
        await versions.selectOption('10.0');
        assert.equal(await requirement.isVisible(),false);
        assert.equal(await dialog.locator('#app-save').isEnabled(),true);
      }
      await dialog.locator('#app-cancel').click();
      await dialog.waitFor({state:'hidden'});
    }
    await page.locator('#workspace-search').fill('7-Zip');
    assert.equal(await items.locator('article').count(),1);
    const beforeSelect=(await layout())[0];
    const selectionCheck=cards.first().locator('.workspace-card-icon .workspace-card-check');
    assert.equal(await selectionCheck.count(),0);
    // Activate the card at its icon edge, not at a separate visible action button.
    await cards.first().locator('[data-action="add"]').click({position:{x:24,y:24}});
    await page.locator('#app-dialog[open]').waitFor();
    await checkModalActions(page.locator('#app-cancel'),page.locator('#app-save'));
    await checkAppDocumentation(page.locator('#app-dialog[open]'),'7zip.md');
    await checkFullWidthAppFields(page.locator('#app-dialog[open]'));
    assert.equal(await page.locator('#app-dialog[open] [data-field$=".timeout"]').count(),0);
    await page.locator('#app-cancel').click();
    assert.equal(await cards.first().locator('[data-action="add"]').count(),1);
    await cards.first().locator('[data-action="add"]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-save').click();
    await page.locator('#selection-list').getByText('7-Zip').waitFor();
    const afterSelect=(await layout())[0];
    assert.equal(afterSelect.height,beforeSelect.height);
    assert.equal(afterSelect.width,beforeSelect.width);
    assert.ok(await selectionCheck.isVisible());
    assert.ok(await selectionCheck.evaluate(check=>{
      const icon=check.parentElement.getBoundingClientRect(),mark=check.getBoundingClientRect();
      return mark.left>icon.left && mark.left<icon.right && mark.right>=icon.right &&
        mark.top>icon.top && mark.top<icon.bottom && mark.bottom>=icon.bottom &&
        check.closest('[aria-hidden="true"]')!==null;
    }));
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
    assert.equal(await selectionCheck.count(),0);
    await cards.first().locator('[data-action="add"]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await page.locator('#app-save').click();
    await zipRow.waitFor({state:'visible'});
    assert.equal(await page.locator('#workspace-search').inputValue(),'7-Zip');
    await page.locator('[data-workspace-category="all"]').click();
    await page.locator('#repository-step').click();
    const connect=page.locator('#foundation-connect'),connectDialog=page.locator('#workspace-repo-dialog');
    const integrityInstructions='The Builder does not download packages. In WinPE, OSDStage verifies each selected package against the SHA-256 hash in its manifest.';
    const catalogUrl=origin+'/catalog.json';
    const downloadMetadata=async button=>{
      assert.equal(await page.locator(button).innerText(),'Download report (JSON)');
      const [download]=await Promise.all([page.waitForEvent('download'),page.locator(button).click()]);
      assert.equal(download.suggestedFilename(),'OSDStage-catalog-validation.json');
      const data=await fs.readFile(await download.path(),'utf8');
      assert.doesNotMatch(data,/https?:|workspace-fixture|FixtureApp|FixtureFont|manifest\.json/i);
      const report=JSON.parse(data);
      assert.equal(report.scope,'metadata-only');
      assert.equal(report.zipChecked,false);
      assert.equal(report.sha256Checked,false);
      assert.deepEqual(report.counts,{entries:2,variants:3,passed:3,failed:0,unchecked:0});
      assert.equal(report.variants.length,3);
      return report;
    };
    let connectedReport;
    const connectCatalog=async()=>{
      assert.equal(await connect.textContent(),'Connect catalog');
      await connect.click();
      await page.locator('#workspace-repo-dialog[open]').waitFor();
      assert.match(await connectDialog.evaluate(el=>getComputedStyle(el,'::backdrop').backdropFilter),/^blur\([1-9]\d*px\)$/);
      assert.equal(await connectDialog.evaluate(el=>getComputedStyle(el).filter),'none');
      assert.equal(await connectDialog.locator('.dialog-body > p').first().textContent(),'Enter the HTTPS URL of your catalog.json file. The Builder validates the catalog and package manifests before connecting.');
      assert.equal(await page.locator('#workspace-integrity-copy').textContent(),integrityInstructions);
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
      assert.equal(await connectDialog.getByText('Your data stays yours',{exact:true}).locator('..').locator('p').textContent(),'Your deployment settings and selections stay in this browser tab. Reloading or closing the tab clears your workspace. Your browser requests the catalog and package manifests directly from their hosts, which may log these requests.');
      assert.equal(await page.locator('#workspace-download-report').isVisible(),false);
      await page.locator('#workspace-url').fill(catalogUrl);
      assert.equal(await page.locator('#workspace-status').textContent(),'');
      await page.locator('#workspace-load').click();
      await page.waitForFunction(()=>!document.querySelector('#workspace-use').disabled);
      assert.equal(await page.locator('#workspace-checks .workspace-ok').count(),3);
      assert.equal(await page.locator('#workspace-checks .workspace-ok svg').count(),3);
      assert.equal(await page.locator('#workspace-status').textContent(),'Catalog connected · 2 packages · All 3 manifests validated.');
      assert.equal(await page.locator('#workspace-checks li:nth-child(2) small').innerText(),'All 3 manifests validated');
      assert.equal(await page.locator('#workspace-integrity-copy').textContent(),integrityInstructions);
      assert.equal(await page.locator('#workspace-url').getAttribute('readonly'),'');
      assert.equal(await page.locator('#workspace-load').isVisible(),false);
      connectedReport=await downloadMetadata('#workspace-download-report');
      assert.equal(await page.locator('#workspace-copy-summary').isVisible(),true);
      await page.locator('#workspace-use').click();
      await connectDialog.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.getElementById('workspace-url').value==='');
      assert.equal(await page.locator('#project-notice').textContent(),'');
      assert.equal(await page.locator('#foundation-catalog').textContent(),'Catalog connected');
      assert.equal(await repositoryDetail.innerText(),'workspace-fixture.test · 2 packages · All 3 manifests validated');
      assert.equal(await guide.isVisible(),false);
      assert.equal(await page.locator('#cart-repository').textContent(),'2 packages available');
      assert.equal(await connect.textContent(),'Disconnect catalog');
      assert.equal(await page.locator('#workspace-url').isVisible(),false);
      assert.equal(await page.locator('#repository-continue').textContent(),'Continue to Components');
      assert.equal(await page.locator('#catalog-primary-title').textContent(),'Use built-in and custom content');
      assert.equal(await page.locator('#catalog-primary-detail').textContent(),'In the next step, you can combine built-in components with packages from your catalog. Select “Your catalog” in the source filter to see only your packages.');
      assert.equal(await page.locator('#catalog-optional').isVisible(),false);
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
    // A single package can have just one manifest.
    const singleCatalogUrl=origin+'/single/catalog.json';
    await page.route(singleCatalogUrl,route=>route.fulfill({
      headers:{'access-control-allow-origin':'*'},json:{SchemaVersion:2,Packages:[catalog.Packages[1]]}
    }),{times:1});
    await connect.click();
    await page.locator('#workspace-url').fill(singleCatalogUrl);
    await page.locator('#workspace-load').click();
    await page.waitForFunction(()=>!document.getElementById('workspace-use').disabled);
    assert.equal(await page.locator('#workspace-status').textContent(),'Catalog connected · 1 package · 1 manifest validated.');
    assert.equal(await page.locator('#workspace-checks li:first-child small').innerText(),'Schema 2 catalog loaded · 1 package ID');
    assert.equal(await page.locator('#workspace-checks li:nth-child(2) small').innerText(),'1 manifest validated');
    await page.locator('#workspace-use').click();
    assert.equal(await repositoryDetail.innerText(),'workspace-fixture.test · 1 package · 1 manifest validated');
    await connect.click();
    await connectCatalog();
    // With no own packages selected, disconnect immediately, without a modal.
    await connect.click();
    assert.equal(await guide.isVisible(),true);
    assert.equal(await page.locator('#catalog-primary-detail').textContent(),builtInExamples);
    assert.equal(await repositoryDetail.innerText(),repositoryInstructions);
    assert.equal(await repositoryDetail.locator('code').textContent(),'catalog.json');
    assert.equal(await page.locator('#repository-continue').textContent(),'Continue to Components');
    assert.equal(await page.locator('#catalog-optional').isVisible(),true);
    assert.equal(await connect.textContent(),'Connect catalog');
    assert.equal(await page.locator('#workspace-disconnect-confirm').isVisible(),false);
    assert.equal(await page.locator('#cart-repository').textContent(),'Built-in only');
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
    await connectCatalog();
    await page.locator('#repository-continue').click();
    await page.locator('#workspace-items .workspace-card').first().waitFor();
    assert.equal(await sourceFilter.isVisible(),true);
    assert.equal(await architectureNote.innerText(),architectureText+' Packages from your catalog must include an x64 or any variant.');
    assert.deepEqual(await architectureNote.locator('code').allInnerTexts(),['x64','any']);
    assert.equal(await sourceFilter.inputValue(),'all');
    await page.locator('#workspace-search').fill('');
    await chooseCategory('apps');
    assert.equal(await items.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Repository:FixtureApp"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Repository:FixtureFont"]').count(),0);
    await sourceFilter.selectOption('builtin');
    assert.equal(await items.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Repository:FixtureApp"]').count(),0);
    await sourceFilter.selectOption('repository');
    assert.equal(await cards.count(),1);
    assert.equal(await cards.first().getAttribute('data-component-key'),'Repository:FixtureApp');
    await chooseCategory('fonts');
    assert.equal(await cards.count(),1);
    assert.equal(await cards.first().getAttribute('data-component-key'),'Repository:FixtureFont');
    await chooseCategory('settings');
    assert.equal(await cards.count(),0);
    assert.equal(await items.locator('.workspace-empty p').textContent(),'No components found.');
    await page.locator('#workspace-search').fill('FixtureFont');
    const clearFilters=items.getByRole('button',{name:'Clear search and filters',exact:true});
    await clearFilters.click();
    assert.equal(await clearFilters.count(),0);
    assert.equal(await page.locator('#workspace-search').inputValue(),'');
    assert.equal(await page.locator('#workspace-search').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('#browse-category').inputValue(),'all');
    assert.equal(await page.locator('[data-workspace-category="all"]').getAttribute('aria-pressed'),'true');
    assert.equal(await sourceFilter.inputValue(),'all');
    assert.equal(await cards.count(),37);
    assert.equal(await page.locator('#cart-repository').textContent(),'2 packages available');
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
    await sourceFilter.selectOption('repository');
    await chooseCategory('all');
    assert.equal(await cards.count(),2);
    await sourceFilter.selectOption('all');
    assert.equal(await cards.count(),37);
    assert.equal(await items.locator('[data-component-key^="Repository type:"]').count(),0);
    await page.setViewportSize({width:390,height:844});
    const filterLayout=await sourceFilter.evaluate(el=>{
      const a=el.getBoundingClientRect(),b=document.getElementById('workspace-search').getBoundingClientRect();
      return {stacked:a.top>=b.bottom,inside:a.right<=innerWidth&&a.left>=0,overflow:document.documentElement.scrollWidth>innerWidth+1};
    });
    assert(filterLayout.stacked&&filterLayout.inside&&!filterLayout.overflow,JSON.stringify(filterLayout));
    await page.setViewportSize({width:1366,height:900});
    await chooseCategory('fonts');
    await page.locator('#workspace-search').fill('FixtureFont');
    assert.equal(await items.locator('.workspace-card-icon img').getAttribute('src'),'../metadata/icons/fonts.svg');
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
    await chooseCategory('apps');
    await sourceFilter.selectOption('repository');
    await page.locator('#workspace-search').fill('FixtureApp');
    assert.equal(await page.locator('[data-workspace-category="apps"]').getAttribute('aria-pressed'),'true');
    assert.equal(await sourceFilter.inputValue(),'repository');
    assert.equal(await page.locator('#workspace-search').inputValue(),'FixtureApp');
    await page.locator('#workspace-search').fill('oldclient');
    assert.equal(await cards.count(),1);
    assert.equal(await cards.first().getAttribute('data-component-key'),'Repository:FixtureApp');
    await page.locator('#workspace-items button[data-component]').click();
    await page.locator('#app-dialog[open]').waitFor();
    await checkAppDocumentation(page.locator('#app-dialog[open]'),'repository.md');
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
    assert.equal(await cart.locator('li').filter({has:page.getByText('FixtureFont',{exact:true})}).locator('.selection-component-icon img').getAttribute('src'),'../metadata/icons/fonts.svg');
    await page.locator('#review-step').click();
    await page.locator('#review-output').waitFor({state:'visible'});
    assert.match(await page.locator('#review-step').textContent(),/Review & Download/);
    assert.equal(await page.locator('#review-title').textContent(),'Review & Download');
    assert.equal(await page.locator('#review-view .review-intro').count(),1);
    assert.equal(await page.locator('#review-view .review-intro').textContent(),'Configure your Windows deployment to run the generated PowerShell script in WinPE after the Windows image is applied and before the first reboot.');
    assert.equal(await page.locator('#review-view details').count(),0);
    assert.equal(await page.locator('#review-code').isVisible(),true);
    assert.equal(await page.locator('#copy-script').innerText(),'Copy script');
    assert.equal(await page.locator('#download-script').innerText(),'Download script');
    const reviewLayout=await page.locator('#review-output').evaluate(el=>{
      const actions=el.querySelector('.review-actions'),download=el.querySelector('#download-script'),copy=el.querySelector('#copy-script'),codebox=el.querySelector('.codebox');
      const a=actions.getBoundingClientRect(),d=download.getBoundingClientRect(),c=copy.getBoundingClientRect(),b=codebox.getBoundingClientRect();
      return {alignment:getComputedStyle(actions).justifyContent,rightAligned:Math.abs(d.right-b.right)<1,copyBeforeDownload:c.right<=d.left+1,buttonsAbove:a.bottom<b.top,actionsBorder:getComputedStyle(actions).borderBottomWidth,boxTopBorder:getComputedStyle(codebox).borderTopWidth,boxBottomBorder:getComputedStyle(codebox).borderBottomWidth};
    });
    assert.equal(reviewLayout.alignment,'flex-end');
    assert(reviewLayout.rightAligned&&reviewLayout.copyBeforeDownload&&reviewLayout.buttonsAbove,JSON.stringify(reviewLayout));
    assert.equal(reviewLayout.actionsBorder,'0px');
    assert.equal(reviewLayout.boxTopBorder,'0px');
    assert.equal(reviewLayout.boxBottomBorder,'0px');
    const reviewViewport=page.viewportSize();
    await page.setViewportSize({width:320,height:780});
    const [copyBox,downloadBox]=await Promise.all(['#copy-script','#download-script'].map(id=>page.locator(id).boundingBox()));
    assert(Math.abs(copyBox.y-downloadBox.y)<1&&copyBox.x>=0&&copyBox.x+copyBox.width<=downloadBox.x&&downloadBox.x+downloadBox.width<=320,'Both script actions fit on one row at 320px');
    await page.setViewportSize(reviewViewport);
    const code=await page.locator('#review-code').textContent();
    assert(code.includes('    Add-OSDStage7Zip'));assert(code.includes('Add-OSDStageFont'));assert(code.includes('FixtureApp'));assert(code.includes('Test-OSDStageDeployment'));
    assert.doesNotMatch(code,/OldClient|LegacyAgent/i);
    assert.equal((code.match(/Test-OSDStageRepositoryAvailability/g)||[]).length,1);
    assert(code.indexOf('Test-OSDStageRepositoryAvailability')<code.indexOf('Add-OSDStage7Zip'));
    assert(code.includes("-FinalAction 'Reboot'"));
    const metrics=await page.locator('#review-code').evaluate(el=>({whiteSpace:getComputedStyle(el).whiteSpace,heights:[...el.querySelectorAll('.ps-line')].slice(0,5).map(x=>x.getBoundingClientRect().height),gap:el.querySelectorAll('.ps-line')[1].getBoundingClientRect().top-el.querySelectorAll('.ps-line')[0].getBoundingClientRect().top}));
    assert.equal(metrics.whiteSpace,'normal');assert(metrics.gap<30,JSON.stringify(metrics));
    // The preview has one numbered row for every physical script line, including empty lines.
    assert(await page.locator('#review-code .ps-line').evaluateAll(nodes=>getComputedStyle(nodes[0]).backgroundColor!==getComputedStyle(nodes[1]).backgroundColor));
    const numbered=await page.locator('#review-code').evaluate(el=>[...el.querySelectorAll('.ps-line')].map(row=>({number:Number(row.dataset.line),text:row.querySelector('.ps-text').textContent,height:row.getBoundingClientRect().height,marker:getComputedStyle(row,'::before').content})));
    const generated=await page.evaluate(()=>WorkspaceCode.build(project,appPicker?.catalogRows).code);
    const scriptLines=generated.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
    assert.deepEqual(numbered.map(r=>r.text),scriptLines);
    assert.deepEqual(numbered.map(r=>r.number),scriptLines.map((_,i)=>i+1));
    const emptyRows=numbered.filter(r=>r.text==='');
    assert(emptyRows.length>=5,'Expected numbered blank lines between sections');
    for(const row of emptyRows){
      assert(row.height>0,'Blank script lines must occupy a real preview row');
      assert.equal(row.marker,'"'+row.number+'"');
    }
    assert.equal(code,scriptLines.join('\n'));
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
    await page.locator('#choose-step').click();
    await page.locator('#choose-view').waitFor({state:'visible'});
    assert.equal(await architectureNote.innerText(),architectureText);
    assert.equal(await sourceFilter.isVisible(),false);
    assert.equal(await sourceFilter.inputValue(),'all');
    await page.locator('#workspace-search').fill('');
    await chooseCategory('all');
    assert.equal(await cards.count(),41);
    await page.locator('#repository-step').click();
    await connectCatalog();
    assert.equal(await page.locator('#selection-list').getByText('FixtureApp',{exact:true}).count(),0);
    // Browsing from the Reference menu preserves the step, repository and selected packages.
    await page.setViewportSize({width:1366,height:900});
    await page.locator('.documentation-toggle').click();
    await referenceCatalog(page).click();
    await page.locator('#catalog-validation-summary').waitFor({state:'visible'});
    assert.equal(await page.locator('#documentation-menu').isVisible(),false);
    assert.equal(await page.locator('.documentation-toggle').getAttribute('aria-current'),'page');
    assert.equal(await exploreCatalog(page).isVisible(),false);
    assert.match(await page.locator('#browse-create').textContent(),/Return to Builder/);
    assert.equal(await page.locator('#browse-create').getAttribute('href'),'#/repository');
    assert.equal(await page.locator('#workspace-connection').innerText(),'Connected to workspace-fixture.test');
    assert.equal(await page.locator('#catalog-validation-result').innerText(),'2 packages · All 3 manifests validated');
    assert(await page.locator('#catalog-validation-issues').isHidden());
    assert(await catalogFindings.isHidden());
    assert.equal(await page.locator('#catalog-validation-text').innerText(),
      '2 packages · All 3 manifests validated\nPackage archives are not verified in the browser.');
    assert.deepEqual(await downloadMetadata('#workspace-catalog-download-report'),connectedReport);
    await page.bringToFront();
    await page.locator('#workspace-catalog-copy-summary').click();
    await page.waitForFunction(async()=>/metadata only/i.test(await navigator.clipboard.readText()));
    const publicSummary=await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(publicSummary,/ZIP.*SHA-256.*not checked/i);
    assert.doesNotMatch(publicSummary,/https?:|workspace-fixture|FixtureApp|FixtureFont/i);
    for(const width of [1366,768,390,320])await checkCatalogToolbar(page,width,3);
    await page.setViewportSize({width:1366,height:900});
    // Retired IDs are search terms only. Multiple aliases and architectures share one card.
    for(const query of ['FixtureApp','OldClient','LEGACYagent','gacya']){
      await page.locator('#workspace-search').fill(query);
      assert.equal(await cards.count(),1,query);
      assert.equal(await cards.locator('h3').innerText(),'FixtureApp');
      assert.equal(await cards.locator('.workspace-component-command code').textContent(),"Add-OSDStage -Name 'FixtureApp'");
    }
    await sourceFilter.selectOption('builtin');
    assert.equal(await cards.count(),0);
    await sourceFilter.selectOption('repository');
    await page.locator('#workspace-search').fill('Fonts');
    assert.equal(await cards.locator('h3').innerText(),'FixtureFont');
    await page.locator('#workspace-search').fill('');
    // Reset all Catalog filters without disconnecting the repository or losing the Builder draft.
    await chooseCategory('apps');
    await sourceFilter.selectOption('repository');
    await page.locator('#workspace-architecture-filter').selectOption('x86');
    await page.locator('#workspace-search').fill('FixtureApp');
    assert.equal(await items.locator('.workspace-empty p').textContent(),'No components found.');
    await clearFilters.click();
    assert.equal(await page.locator('#workspace-search').inputValue(),'');
    assert.equal(await page.locator('#workspace-search').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('#workspace-architecture-filter').inputValue(),'');
    assert.equal(await page.locator('#browse-category').inputValue(),'all');
    assert.equal(await page.locator('[data-workspace-category="all"]').getAttribute('aria-pressed'),'true');
    assert.equal(await sourceFilter.inputValue(),'all');
    assert.equal(await items.locator('[data-component-key="Built-in:Microsoft365Apps"]').count(),1);
    assert.equal(await items.locator('[data-component-key="Repository:FixtureFont"]').count(),1);
    await page.locator('#workspace-source-filter').selectOption('repository');
    assert.equal(await page.locator('[data-component-key="Repository:FixtureApp"]').count(),1);
    for(const [id,label] of [['FixtureApp','ARM64'],['FixtureFont','Architecture-neutral']]){
      const card=items.locator('[data-component-key="Repository:'+id+'"]');
      assert.equal(await card.locator('.component-heading + .field-help-copy > .workspace-component-command + .workspace-component-meta + .workspace-component-variants').count(),1);
      const architectures=await card.locator('dt:text-is("Architecture") + dd').textContent();
      assert(architectures.split(', ').includes(label));
      const variants=await card.locator('.workspace-component-variants li').allTextContents();
      assert(variants.includes(label+' · 1.0 · Manifest validated'));
    }
    await page.locator('#browse-create').click();
    await page.locator('#workspace-repository').waitFor({state:'visible'});
    assert.match(await page.locator('#cart-repository').textContent(),/available/);
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
    await exploreCatalog(page).click();
    await inspectComponent(page,'Repository:FixtureApp');
    await page.locator('#browse-create').click();
    await page.locator('#workspace-repository').waitFor();
    assert.equal(await page.locator('#app-dialog[open], #inline-editor[open]').count(),0);
    assert.equal(await page.locator('#selection-list').getByText('7-Zip',{exact:true}).count(),1);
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
    // The older Builder persists its project in sessionStorage but never the password.
    const legacy=await browser.newPage({viewport:{width:1366,height:900}});
    try{
      await legacy.goto(baseAddress+'builders/#/wifi');
      await legacy.locator('#inline-editor[open]').waitFor();
      await legacy.locator('#wifiMode').selectOption('settings');
      await legacy.locator('[data-field="wifiSSID"]').fill('Legacy fixture');
      await legacy.getByRole('radio',{name:'Include in generated script',exact:true}).check();
      await legacy.locator('#wifiPassword').fill(wifiSecret);
      await legacy.locator('#commit').click();
      await legacy.locator('#inline-editor').waitFor({state:'detached'});
      const saved=await legacy.evaluate(()=>JSON.parse(sessionStorage.getItem('osdstage.deployment.preview.1')));
      assert.equal(saved.parts.wifi.wifiPasswordMode,'inline');
      assert.equal(Object.hasOwn(saved.parts.wifi,'wifiPassword'),false);
      await legacy.goto(baseAddress+'builders/#/wifi');
      await legacy.reload();
      await legacy.locator('#inline-editor[open]').waitFor();
      assert.equal(await legacy.locator('#wifiPassword').inputValue(),'');
      assert.equal(await legacy.locator('#commit').isDisabled(),true);
    }finally{await legacy.close();}
    console.log('Unified workspace browser smoke test passed.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
