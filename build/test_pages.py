from html import unescape
from html.parser import HTMLParser
import hashlib
import json
import re
import os
from pathlib import Path
import struct
import unittest
from urllib.parse import urlsplit, unquote
from build_pages import ROOT, OUT, build, preview_title

class Document(HTMLParser):
    def __init__(self, text):
        super().__init__(); self.ids=[]; self.links=[]; self.h1=0; self.main=0; self.current=0; self.lang=None
        self.main_nav=False
        self.nav_links=[]
        self.in_footer=False
        self.footer_links=[]
        self.in_head=False
        self.metadata=[]
        self.canonical=[]
        self.feed(text)
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if tag=='head': self.in_head=True
        if self.in_head and tag=='link' and a.get('rel')=='canonical':
            self.canonical.append(a.get('href'))
        if self.in_head and tag=='meta':
            for kind in ('name','property'):
                if kind in a: self.metadata.append((kind,a[kind],a.get('content')))
        if 'id' in a: self.ids.append(a['id'])
        if tag=='html': self.lang=a.get('lang')
        if tag=='h1': self.h1+=1
        if tag=='main': self.main+=1
        if tag=='nav': self.main_nav='site-nav' in a.get('class','').split()
        if tag=='footer': self.in_footer=True
        if self.in_footer and tag=='a': self.footer_links.append(a.get('href'))
        if self.main_nav and tag=='a':
            self.nav_links.append(a.get('href'))
            if a.get('aria-current')=='page': self.current+=1
        for key in ('href','src'):
            if key in a: self.links.append(a[key])
    def handle_endtag(self, tag):
        if tag=='head': self.in_head=False
        if tag=='nav': self.main_nav=False
        if tag=='footer': self.in_footer=False

class PagesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build()
        cls.docs={p:Document(p.read_text()) for p in OUT.rglob('*.html')}
    def test_preview_tab_titles(self):
        self.assertEqual(preview_title('<title>OSDStage</title>'), '<title>Preview | OSDStage</title>')
        self.assertEqual(preview_title('<title>Preview | OSDStage</title>'), '<title>Preview | OSDStage</title>')
        prefix = 'Preview | ' if os.environ.get('OSDSTAGE_DOCS_REF', 'main') != 'main' else ''
        for page in self.docs:
            source = (ROOT / 'site' / page.relative_to(OUT)).read_text(encoding='utf-8')
            original = re.search(r'<title>(.*?)</title>', source, re.I | re.S).group(1)
            generated = re.search(r'<title>(.*?)</title>', page.read_text(encoding='utf-8'), re.I | re.S).group(1)
            self.assertEqual(generated, prefix + original, page.name)

    def test_share_image_is_a_bundled_rgb_png(self):
        image = 'assets/osdstage-share.png'
        data = (OUT / image).read_bytes()
        self.assertEqual(data, (ROOT / 'site' / image).read_bytes())
        self.assertEqual(data[:16], b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
        self.assertEqual(struct.unpack('>IIBB', data[16:26]), (1200, 630, 8, 2))

    def test_social_cards_use_public_urls_and_original_page_copy(self):
        for page, doc in self.docs.items():
            route = page.relative_to(OUT).as_posix()
            with self.subTest(page=route):
                cards = [(kind, key, value) for kind, key, value in doc.metadata
                         if key.startswith(('og:', 'twitter:'))]
                if route == 'examples/DeliveryReport.html':
                    self.assertEqual(cards, [])
                    self.assertEqual(doc.canonical, [])
                    continue
                if route == 'workspace-preview/index.html':
                    route = 'builder/index.html'
                elif page.parent.name == 'builders' and page.name != 'index.html':
                    self.assertIn("location.replace('./#/", page.read_text())
                    route = 'builders/index.html'
                url = 'https://osdstage.com/' + re.sub(r'index\.html$', '', route)
                self.assertEqual(doc.canonical, [url])
                source = (ROOT / 'site' / route).read_text(encoding='utf-8')
                title = unescape(re.search(r'<title>(.*?)</title>', source, re.I | re.S)[1])
                description, = [v for kind, key, v in self.docs[OUT / route].metadata
                                if (kind, key) == ('name', 'description')]
                self.assertTrue(description)
                self.assertNotRegex(title + ' ' + description, r'Preview \||\b\d+\.\d+\.\d+\b')
                expected = [
                    ('property', 'og:type', 'website'), ('property', 'og:site_name', 'OSDStage'),
                    ('property', 'og:url', url), ('property', 'og:image:type', 'image/png'),
                    ('property', 'og:image:width', '1200'), ('property', 'og:image:height', '630'),
                    ('name', 'twitter:card', 'summary_large_image'),
                ]
                for kind, prefix in [('property', 'og:'), ('name', 'twitter:')]:
                    expected.extend([
                        (kind, prefix + 'title', title), (kind, prefix + 'description', description),
                        (kind, prefix + 'image', 'https://osdstage.com/assets/osdstage-share.png'),
                        (kind, prefix + 'image:alt', 'OSDStage — Software and settings, ready before OOBE.'),
                    ])
                self.assertCountEqual(cards, expected)

    def test_navigation_and_local_links_under_project_subpath(self):
        self.assertEqual(len(self.docs),14)
        for p,d in self.docs.items():
            with self.subTest(page=p.name):
                self.assertEqual(d.lang,'en');self.assertEqual(d.h1,1);self.assertEqual(d.main,1)
                self.assertEqual(d.current,0 if p==OUT/'index.html' or p.parent.name in ('examples', 'workspace-preview') or (p.parent.name == 'builders' and p.name != 'index.html') else 1)
                self.assertEqual(len(d.ids),len(set(d.ids)))
                for link in d.links:
                    u=urlsplit(link)
                    if u.scheme:
                        self.assertIn(u.scheme,['https','http']);continue
                    self.assertFalse(link.startswith('/'),f'Root-relative URL breaks project Pages: {link}')
                    target=(p.parent/unquote(u.path)).resolve() if u.path else p
                    if target.is_dir() and u.path.endswith('/'):
                        target = target / 'index.html'
                    self.assertTrue(target.is_relative_to(OUT),link)
                    self.assertTrue(target.is_file(),f'{p.name}: {link}')
                    if target.parent.name == 'builder' and u.fragment.startswith('/') or target==p and p.parent.name == 'builders' and u.fragment.startswith('/'):
                        self.assertIn(u.fragment, {'/start','/home','/windows','/repository','/review','/landing','/browse'})
                    elif u.fragment and target in self.docs:
                        self.assertIn(unquote(u.fragment),self.docs[target].ids)
    def test_shared_navigation_assets_are_content_versioned(self):
        names = ('site.css', 'site.js', 'home.css', 'report.css')
        versions = {name: 'v=' + hashlib.sha256((OUT / 'assets' / name).read_bytes()).hexdigest()[:16]
                    for name in names}
        seen = set()
        for page, doc in self.docs.items():
            present = set()
            for link in doc.links:
                url = urlsplit(link)
                name = Path(url.path).name
                if not url.scheme and name in names and (page.parent / url.path).resolve() == OUT / 'assets' / name:
                    self.assertEqual(url.query, versions[name], f'{page.name}: {link}')
                    present.add(name)
                    seen.add(name)
            if doc.nav_links:
                expected = set(names[:2])
                if page == OUT / 'index.html':
                    expected.add('home.css')
                if 'assets/report.css' in (ROOT / 'site' / page.relative_to(OUT)).read_text(encoding='utf-8'):
                    expected.add('report.css')
                self.assertEqual(present, expected, f'Content-versioned assets missing in {page}')
        self.assertEqual(seen, set(names))

    def test_three_primary_links_and_catalog_in_footer(self):
        for p,d in self.docs.items():
            if not d.nav_links: continue
            with self.subTest(page=p):
                prefix = '' if p.parent == OUT else '../'
                workspace = '' if p.parent.name == 'builder' else prefix+'builder/'
                self.assertEqual(d.nav_links,[prefix+'get-started.html',workspace or '#/start',prefix+'guides.html'])
                self.assertIn(workspace+'#/browse',d.footer_links)
                self.assertIn('data-documentation-link',p.read_text())
                self.assertIn(prefix+'release-notes.html',d.links)
        self.assertIn('release-list',self.docs[OUT/'release-notes.html'].ids)

    def test_documentation_menu_matches_get_started_and_the_example_report(self):
        start=(OUT/'get-started.html').read_text()
        release=start.split('class="quickstart-release">',1)[1].split('</div>',1)[0]
        self.assertIn('href="https://www.powershellgallery.com/packages/OSDStage"',release)
        versions=re.findall(r'<span>OSDStage (\d+(?:\.\d+){2,3})</span>',release)
        changelog=(ROOT/'CHANGELOG.md').read_text(encoding='utf-8-sig')
        stable=re.search(r'^## (\d+(?:\.\d+){2,3})\s*$',changelog,re.M)[1]
        self.assertEqual(versions,[stable])
        for path in ('builders/base-ui.js','builder/base-preview.js'):
            source=(OUT/path).read_text()
            self.assertNotIn('OSDSTAGE_RELEASE_VERSION',source)
            self.assertIn(f"'{stable}'",source)
        script=(OUT/'assets/site.js').read_text()
        self.assertIn(f"const stableVersion = '{versions[0]}';",script)
        report=json.loads((OUT/'examples/DeliveryReport.json').read_text())
        example_version=report['Module']['Version']
        html=(OUT/'examples/DeliveryReport.html').read_text()
        self.assertIn(f"Fictional example &middot; {example_version}</span>",html)

    def test_builder_is_linked_from_homepage(self):
        for name in ['index.html','deployment.html','apps-builder.html','component.html']:
            html=(OUT/'builders'/name).read_text()
            self.assertIn('noindex,nofollow', html)
        for name in ['index.html','get-started.html','guides.html','faq.html','report.html','catalog/index.html']:
            links=self.docs[OUT/name].links
            prefix='../' if name.startswith('catalog/') else ''
            self.assertIn(prefix+'builder/',links)
        builder = (OUT/'builders/index.html').read_text()
        self.assertIn('<h1>Deployment Builder</h1>', builder)
        self.assertIn('aria-label="Deployment steps"', builder)
        self.assertIn('id="review-view"', builder)

    def test_previous_workspace_url_forwards_to_the_builder(self):
        old = OUT/'workspace-preview/index.html'
        self.assertIn("location.replace('../builder/' + location.search + view)", old.read_text())
        self.assertEqual(self.docs[old].links, ['https://osdstage.com/builder/', '../builder/', '../builder/#/browse'])
        for page, doc in self.docs.items():
            for href in doc.links:
                self.assertNotIn('workspace-preview/', href, page)

    def test_builder_entry_point(self):
        page=OUT/'builder/index.html'
        self.assertIn('noindex,nofollow',page.read_text())
        self.assertIn('workspace-repo-dialog',self.docs[page].ids)
        self.assertIn('workspace-landing',self.docs[page].ids)
        self.assertIn('workspace-landing-eyebrow',self.docs[page].ids)
        self.assertIn('../assets/report.css',[urlsplit(link).path for link in self.docs[page].links])
        self.assertNotIn('choice-arrow',page.read_text())
        self.assertNotIn('validation-step',self.docs[page].ids)
        self.assertNotIn('workspace-full',self.docs[page].ids)
        self.assertIn('workspace-items',self.docs[page].ids)
        self.assertIn('workspace-architecture-filter',self.docs[page].ids)
        self.assertIn('catalog-validation-summary',self.docs[page].ids)
        self.assertIn('data-workspace-nav="builder"',page.read_text())
        self.assertIn('workspace-explore',self.docs[page].ids)
        assets={url.path:url.query for url in map(urlsplit,self.docs[page].links)}
        for asset in ('workspace.js','workspace.css','project-preview.js','project-file.js','project-io.js'):
            digest=hashlib.sha256((page.parent/asset).read_bytes()).hexdigest()[:16]
            self.assertEqual(assets.get(asset), 'v='+digest, asset)
        for control in ('open-project','save-project','project-dialog'):
            self.assertIn(control,self.docs[page].ids)

    def test_projects_are_documented_and_only_the_deployment_builder_is_linked(self):
        for name in ('get-started.html','faq.html'):
            self.assertIn('.osdstage.json',(OUT/name).read_text())
        self.assertIn('faq.html#faq-projects',self.docs[OUT/'get-started.html'].links)
        for standalone in ('catalog-builder','package-builder'):
            self.assertFalse((OUT/standalone).exists())
            for page,doc in self.docs.items():
                self.assertFalse(any(standalone+'/' in link for link in doc.links),page)
            self.assertNotIn(standalone+'/',(OUT/'assets/site.js').read_text())

    def test_homepage_features_office_and_windows_update(self):
        html=(OUT/'index.html').read_text()
        self.assertIn('Add-OSDStageMicrosoft365Apps',html)
        self.assertIn('Add-OSDStageWindowsUpdate',html)
        self.assertNotIn('Add-OSDStageAdobeAcrobatUnified',html)
        self.assertIn('Windows deployed.<br>',html)
        self.assertIn('Make it yours.<br>Before OOBE.',html)
        hero=html.split('<section class="home-hero product-hero"',1)[1].split('</section>',1)[0]
        self.assertIn('<p class="home-kicker"><span aria-hidden="true"></span>Beyond Windows deployment</p>',hero)
        self.assertEqual(hero.count('class="button primary"'),1)
        self.assertIn('Open Builder',hero)
        self.assertIn('href="get-started.html"',hero)
        self.assertLess(hero.index('class="button primary"'),hero.index('class="button secondary"'))
        self.assertNotIn('product-action-caption',hero)
        self.assertNotIn('aria-describedby="hero-',hero)
        self.assertNotIn('product-hero-facts',hero)
        lead=hero.split('class="home-lead">',1)[1].split('</div>',1)[0]
        self.assertIn('PowerShell module',lead)
        self.assertIn('WinPE',lead)
        self.assertIn('after the Windows image is applied in WinPE.',lead)
        self.assertIn('SetupComplete takes care of the installation and configuration before OOBE.',lead)
        self.assertIn('The Builder helps you generate the deployment script.',lead)
        self.assertEqual(hero.count('#/browse'),1)
        visual=hero.split('<figure class="product-hero-preview"',1)[1].split('</figure>',1)[0]
        heading=visual.split('class="product-preview-heading">',1)[1].split('</div>',1)[0]
        self.assertIn('href="builder/#/browse"',heading)
        self.assertIn('Explore catalog',heading)
        self.assertEqual(visual.count('class="product-preview-option"')+visual.count('class="product-preview-option selected"'),6)
        self.assertEqual(visual.count('class="product-preview-option selected"'),3)
        self.assertNotIn('product-preview-check',visual)
        self.assertIn('MonthlyEnterprise',visual)
        self.assertIn('-IncludeDrivers',visual)
        self.assertIn('Add-OSDStageMicrosoftCompanyPortal',visual)
        for icon in ('microsoft365','companyportal','acrobatunified','windowsupdate','startmenu','associations'):
            self.assertIn(f'metadata/icons/{icon}.svg',visual)
        self.assertEqual(visual.count('class="product-code-line"'),3)
        self.assertNotIn('Test-OSDStageDeployment',visual)
        self.assertNotIn('PowerShell for WinPE',visual)

    def test_homepage_workflow_distinguishes_staging_from_execution(self):
        html=(OUT/'index.html').read_text()
        workflow=html.split('<section class="home-section workflow-panel"',1)[1].split('</section>',1)[0]
        self.assertIn('OSDStage · WinPE',workflow)
        self.assertIn('Before the first restart, OSDStage prepares the scripts for your selected apps, updates and settings.',workflow)
        self.assertIn('Windows 11 · SetupComplete',workflow)
        self.assertIn('After the restart, SetupComplete runs the prepared scripts. OSDStage records the results in the delivery report.',workflow)
        self.assertNotIn('OSDStage · SetupComplete',workflow)
        self.assertNotIn('USB',workflow)
        self.assertNotIn('let OSDStage apply them',html)
        self.assertEqual(workflow.count('class="workflow-number"'),4)

    def test_report_example_is_fictional_offline_and_linked(self):
        example=OUT/'examples/DeliveryReport.html'
        html=example.read_text()
        data=json.loads((OUT/'examples/DeliveryReport.json').read_text())
        self.assertIs(data['SampleData'],True)
        self.assertEqual(data['Device']['ComputerName'],'EXAMPLE-PC')
        self.assertIn('Fictional example',html)
        from datetime import datetime
        started, completed, generated = [datetime.fromisoformat(data[field].replace('Z','+00:00')) for field in ('StartedAtUtc','CompletedAtUtc','GeneratedAtUtc')]
        self.assertEqual((completed - started).total_seconds(), data['DurationSeconds'])
        self.assertGreaterEqual(generated, completed)
        self.assertIn(completed.strftime('%Y-%m-%d %H:%M:%S UTC'),html)
        runtime=(ROOT/'Runtime/OSDStageDeliveryReport.ps1').read_text(encoding='utf-8-sig')
        def styles(text):
            return text.split('<style>',1)[1].split('</style>',1)[0].strip()
        self.assertEqual(styles(runtime),styles(html), 'Example and runtime must share exactly the same offline CSS')
        self.assertIn('prefers-color-scheme:dark',html)
        self.assertIn('class="status good">Succeeded',html)
        self.assertIn('class="status warn">Yes',html)
        self.assertNotIn('<script',html)
        self.assertNotIn('<link',html)
        self.assertIn(data['ReportId'],html)
        self.assertIn('Built-in apps',html)
        self.assertIn('Repository apps',html)
        self.assertEqual(data['Counts']['Expected'],len(data['Packages']))
        self.assertEqual(data['WindowsUpdate']['InstalledCount'],len(data['WindowsUpdate']['Items']))
        for name in ['index.html','get-started.html','guides.html','faq.html','catalog/index.html']:
            self.assertIn('report.html', (OUT/name).read_text())

    def test_report_example_matches_component_evidence_schema(self):
        data=json.loads((OUT/'examples/DeliveryReport.json').read_text())
        html=(OUT/'examples/DeliveryReport.html').read_text()
        details={p['Id']:p['Details'] for p in data['Packages'] if 'Details' in p}
        checks={c['Name'] for c in data['Checks'] if c['Name'].startswith('ComponentEvidence')}
        self.assertEqual(checks,{'ComponentEvidence:'+key for key in details})
        self.assertTrue(all(c['Passed'] is True for c in data['Checks']))
        for key, fields in {
            'ExampleCertificate':['Subject','Thumbprint','Store','Status','Outcome'],
            'FileSystem':['Kind','Action','Path','Status','Outcome'],
            'ExampleFonts':['FileName','RegistrationName','Status','Outcome'],
        }.items():
            item=details[key]
            self.assertEqual(item['Evidence'],'Matched')
            self.assertEqual(item['Fields'],fields)
            self.assertTrue(item['Items'])
            for row in item['Items']:
                self.assertEqual(set(row),set(fields))
            self.assertIn('ComponentEvidence:'+key,html)
        cert=details['ExampleCertificate']['Items'][0]
        self.assertEqual((cert['Store'],cert['Status'],cert['Outcome']),(r'LocalMachine\Root','Succeeded','Imported'))
        self.assertEqual({row['Kind'] for row in details['FileSystem']['Items']},{'File','Directory'})
        for row in details['FileSystem']['Items']:
            self.assertEqual((row['Action'],row['Status'],row['Outcome']),('Create','Succeeded','Created'))
        for heading in ('Files','Folders'):
            self.assertIn(f'<h2>{heading}</h2>',html)

    def test_documentation_matches_current_deployment_contract(self):
        start=(OUT/'get-started.html').read_text()
        guide=(OUT/'guides.html').read_text()
        faq=(OUT/'faq.html').read_text()
        prerequisites=start.split('id="prerequisites"',1)[1].split('</section>',1)[0]
        self.assertIn('Windows 11 is deployed from WinPE',prerequisites)
        self.assertIn('connected to the internet throughout the deployment',prerequisites)
        self.assertEqual(prerequisites.count('<p>'),1)
        self.assertNotIn('Copy all 3 steps',start)
        self.assertIn('<h1>Stage apps and settings in three steps</h1>',start)
        stage=start.split('id="stage">',1)[1].split('</section>',1)[0]
        snippet=stage.split('<pre><code>',1)[1].split('</code></pre>',1)[0]
        self.assertEqual(re.findall(r'^Add-OSDStage\w+',snippet,re.M),[
            'Add-OSDStageMicrosoft365Apps','Add-OSDStageMicrosoftCompanyPortal','Add-OSDStageRegistryValue'])
        self.assertIn(r'HKLM:\SOFTWARE\Policies\Microsoft\Windows\AAD',snippet)
        self.assertIn('AutoAcceptSsoPermission',snippet)
        for option in ('-Type DWord','-Value 1','-Registry64'):
            self.assertIn(option,snippet)
        self.assertIn('https://learn.microsoft.com/en-us/entra/identity/devices/sso-admin-control',stage)
        validation=start.split('id="validate">',1)[1].split('</section>',1)[0]
        self.assertIn('without a USB cache',validation)
        fields=validation.split('Format-List ',1)[1].split('</code>',1)[0].strip().split(', ')
        results=re.findall(r'<dt>(\w+)</dt><dd>(\w+)</dd>',validation)
        self.assertEqual([name for name,value in results],fields)
        self.assertEqual(results,[('Valid','True'),('OfflineReady','False'),
                                  ('NetworkRequired','True'),('PackageCount','3')])
        self.assertIn('Registry settings',start.split('id="results">',1)[1])
        self.assertIn('Registry-Result.json',start)
        self.assertNotIn('Step 4',start)
        self.assertNotIn('Step 5',start)
        self.assertIn('module is not installed or imported',start)
        self.assertEqual(snippet.count('-Architecture x64'),2)
        self.assertEqual(start.count('class="instruction"'),3)
        self.assertIn('id="results"',start)
        self.assertIn('DeliveryReport.html',start)
        repo=guide.split('id="repository"',1)[1].split('</details>',1)[0]
        self.assertLess(repo.index('Test-OSDStageRepositoryAvailability'),repo.index('Add-OSDStage -Name'))
        for target in ('files','updates','final-action','cache','features','cleanup'):
            self.assertIn('id="'+target+'"',guide)
        self.assertIn('Add-OSDStageWindowsUpdate',guide)
        self.assertIn('FinalAction Shutdown',guide)
        self.assertIn('FinalAction Reboot',faq)
        arm64=next(item for item in faq.split('</details>') if 'Windows 11 ARM64?' in item)
        self.assertIn('7-Zip supports ARM64, x64 and x86',arm64)
        self.assertIn('Visual Studio Code supports ARM64 and x64',arm64)
        self.assertNotIn('No. Staging and SetupComplete do not force',faq)
        ref=os.environ.get('OSDSTAGE_DOCS_REF','main')
        prefix=f'https://github.com/roryvossepoel/OSDStage/blob/{ref}/'
        for name in ['get-started.html','guides.html','faq.html','release-notes.html']:
            for link in self.docs[OUT/name].links:
                if not link.startswith(prefix):
                    continue
                parsed=urlsplit(link[len(prefix):])
                path=ROOT/unquote(parsed.path)
                if parsed.fragment and path.suffix=='.md':
                    text=path.read_text(encoding='utf-8-sig')
                    # The site uses ordinary GitHub headings and explicit IDs.
                    anchors={re.sub(r'[^\w -]','',line.lower()).replace(' ','-')
                             for line in re.findall(r'^#{1,6}\s+(.+)$',text,re.M)}
                    anchors.update(re.findall(r'<a\s+id="([^"]+)"',text))
                    self.assertIn(unquote(parsed.fragment),anchors,link)

    def test_release_history_uses_the_feed_and_links_to_the_changelog(self):
        ref=os.environ.get('OSDSTAGE_DOCS_REF','main')
        releases=(OUT/'release-notes.html').read_text()
        self.assertNotIn('upcoming',releases.lower())
        self.assertNotIn('In development',releases)
        self.assertNotIn('class="release-card"',releases)
        for page in ('guides.html','faq.html','release-notes.html','index.html'):
            self.assertNotRegex((OUT/page).read_text(),r'(?i)\b(?:OSDStage|since version)\s+v?\d+\.\d+\.\d+')
        self.assertIn(f'/blob/{ref}/CHANGELOG.md"',releases)
        self.assertNotIn('110-unreleased',releases)
        self.assertNotIn('#upcoming',(OUT/'guides.html').read_text())
        self.assertIn("docs+'commands.md'",(OUT/'assets/site.js').read_text())
        self.assertTrue((ROOT/'docs/commands.md').is_file())

    def test_manual_recovery_explains_oobe_and_previews_the_plan(self):
        faq=(OUT/'faq.html').read_text()
        entry=faq.split('<details id="manual-recovery">',1)[1].split('</details>',1)[0]
        self.assertIn('automatically prepares a recovery script',entry)
        self.assertIn('during Windows OOBE, before the first user signs in',entry)
        steps=re.findall(r'<li>(.*?)</li>',entry,re.S)
        self.assertEqual(len(steps),4)
        for step, instruction in zip(steps,('SetupComplete','Shift + F10','powershell.exe -NoProfile','review the recovery plan')):
            self.assertIn(instruction,step)
        self.assertIn('Retry-OSDStage.ps1" -PlanOnly',entry)
        self.assertLess(entry.index('</ol>'),entry.index('-PlanOnly'))
        self.assertLess(entry.index('-PlanOnly'),entry.index('RETRY'))
        ref=os.environ.get('OSDSTAGE_DOCS_REF','main')
        self.assertIn(f'/blob/{ref}/docs/manual-recovery.md',entry)
        self.assertTrue((ROOT/'docs/manual-recovery.md').is_file())
        self.assertNotIn('Retry-OSDStage',(OUT/'index.html').read_text())

    def test_site_typeface_is_local_and_licensed(self):
        font=OUT/'assets/fonts/inter-latin-wght.woff2'
        self.assertIn('url("fonts/'+font.name+'")',(OUT/'assets/site.css').read_text())
        self.assertEqual(font.read_bytes()[:4],b'wOF2')
        self.assertIn('SIL OPEN FONT LICENSE',(font.parent/'Inter-OFL.txt').read_text())

    def test_metadata_and_icons_are_bundled_from_current_revision(self):
        original=json.loads((ROOT/'metadata/builtins.json').read_text(encoding='utf-8-sig'))
        bundled=json.loads((OUT/'metadata/builtins.json').read_text())
        self.assertEqual(bundled['SchemaVersion'],2)
        self.assertEqual([x['Id'] for x in original['Packages']],[x['Id'] for x in bundled['Packages']])
        for item in bundled['Packages']:
            if item.get('IconUrl'):
                icon=OUT/'metadata'/item['IconUrl'];self.assertTrue(icon.is_file())
                self.assertEqual(icon.read_bytes(),(ROOT/'metadata/icons'/icon.name).read_bytes())
    def test_no_private_default_or_old_product_links(self):
        for p in OUT.rglob('*'):
            if p.suffix in ('.html','.js','.css','.json'):
                s=p.read_text()
                self.assertNotIn('msintune.blob.core.windows.net',s,str(p))
                self.assertNotIn('roryvossepoel/OSDApps',s,str(p))
                self.assertNotIn('571e6899e2596d6c59d54b8e2447223dba25481d',s,str(p))
        self.assertTrue((OUT/'.nojekyll').exists())
    def test_github_reference_paths_exist(self):
        ref=os.environ.get('OSDSTAGE_DOCS_REF','main')
        prefixes=('https://github.com/roryvossepoel/OSDStage/blob/main/',f'https://github.com/roryvossepoel/OSDStage/blob/{ref}/')
        for d in self.docs.values():
            for link in d.links:
                for prefix in set(prefixes):
                    if link.startswith(prefix):
                        self.assertTrue((ROOT/unquote(urlsplit(link[len(prefix):]).path)).is_file(),link)
        if ref!='main':
            for name in ['get-started.html','guides.html','faq.html','assets/site.js']:
                text=(OUT/name).read_text()
                self.assertNotRegex(text,r'https://github\.com/roryvossepoel/OSDStage/(?:blob|tree)/main/(?:docs|Examples)(?:/|["\'])')
                self.assertIn(f'/blob/{ref}/docs/',text)

if __name__=='__main__':unittest.main()
