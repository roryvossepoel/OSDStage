const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const {registryPresets} = require('../site/builders/core.js');

const root = path.resolve(__dirname, '../dist/site');
const base = new URL('https://docs.test/preview/');
const browse = base + 'builder/#/browse';
const commands = base + 'commands.html';
const cards = '#workspace-items .workspace-card';
const presets = new Map(registryPresets.map(preset => [preset.row.name, preset.id]));
const cardCount = 34 + presets.size;
const guideCount = 27 + presets.size;
const presetKeys = [...presets.keys()].map(id => 'Built-in:' + id).sort();
const repositoryKeys = new Map([
  ['certificates','Certificate'], ['fonts','Font'], ['drivers','Driver'],
  ['scripts','Script'], ['wallpaper','Wallpaper'], ['lockscreen','LockScreen']
]);

function routeKey(card) {
  const [source,id] = card.split(':');
  if (source === 'Built-in') return id;
  assert.equal(source, 'Repository type', card);
  assert(repositoryKeys.has(id), card);
  return repositoryKeys.get(id);
}

async function cardKeys(page) {
  return page.locator(cards).evaluateAll(all => all.map(card => card.dataset.componentKey));
}

async function openSite(t, options = {}) {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width:390,height:844}, reducedMotion:'reduce', ...options});
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  t.after(() => assert.deepEqual(errors, []));
  // Route the entire context so a guide opened in a new tab uses the same local build.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return route.abort();
    const file = path.resolve(root, decodeURIComponent(url.pathname.slice(base.pathname.length)),
      url.pathname.endsWith('/') ? 'index.html' : '');
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({path:file});
  });
  return context;
}

test('Every read-only card links to its guide, related commands and exact Builder component', async t => {
  const context = await openSite(t);
  const catalog = await context.newPage();
  await catalog.goto(browse);
  await catalog.locator(cards).first().waitFor();
  const links = await catalog.locator(cards).evaluateAll(all => all.map(card => ({
    key:card.dataset.componentKey,
    guide:card.querySelector('a.workspace-guide-link[target="_blank"]')?.getAttribute('href'),
    help:card.querySelector('.field-help-popover a[target="_blank"]')?.getAttribute('href')
  })));
  assert.equal(presets.size, 7);
  assert.equal(links.length, cardCount);
  assert.equal(new Set(links.map(link => link.key)).size, cardCount);
  assert.equal(await catalog.locator('#workspace-items [data-component]').count(), 0);
  const groups = new Map();
  for (const {key,guide,help} of links) {
    assert.match(guide, /^\.\.\/components\/[a-z0-9-]+\.html(?:\?component=[a-zA-Z0-9]+)?$/, key);
    assert.equal(help, guide, key);
    const url = new URL(guide, catalog.url());
    if (!groups.has(url.pathname)) groups.set(url.pathname, []);
    groups.get(url.pathname).push({key, id:routeKey(key), url});
  }
  assert.equal(groups.size, guideCount);
  for (const [id,slug] of presets) {
    const entries = groups.get(base.pathname + 'components/' + slug + '.html');
    assert.deepEqual(entries?.map(entry => entry.key), ['Built-in:' + id], slug);
  }
  const page = await context.newPage();
  await page.goto(commands);
  const backlinks = await page.locator('.command-tools a[href^="components/"]').evaluateAll(all =>
    all.map(a => [a.pathname, location.origin + location.pathname + '#' + a.closest('details.command').id]));
  const expected = new Map();
  for (const [guide,command] of backlinks) {
    assert(groups.has(guide), command + ' links to unknown guide ' + guide);
    if (!expected.has(guide)) expected.set(guide, new Set());
    expected.get(guide).add(command);
  }
  // The registry command links back to the full registry guide. Its presets
  // each have their own focused article and a forward link to the same cmdlet.
  assert.equal(expected.size, 27);
  for (const [guide,entries] of groups) {
    const ids = entries.map(entry => entry.id);
    for (const {key,id,url} of entries) {
      if (ids.length > 1) assert.equal(url.searchParams.get('component'), id, key);
      await page.goto(url.href);
      const references = await page.locator('.component-commands a').evaluateAll(all => all.map(a => a.href));
      assert(references.length, 'No command links on ' + guide);
      if (presets.has(id)) assert.deepEqual(references, [commands + '#Add-OSDStageRegistryValue'], key);
      else assert.deepEqual(new Set(references), expected.get(guide), guide);

      const open = page.locator('.guide-catalog a').filter({hasText:'Open in Builder'});
      const back = page.locator('.guide-catalog a').filter({hasText:'Back to catalog'});
      const start = '../builder/#/start/';
      assert.equal(await open.getAttribute('href'), start + id, key);
      assert.equal(await back.getAttribute('href'), '../builder/#/browse' + (presets.has(id) ? '/presets' : ''), key);
      if (ids.length > 1) {
        const choice = page.locator('select.guide-choice');
        assert.equal(await choice.inputValue(), id, key);
        const values = await choice.locator('option').evaluateAll(all => all.map(option => option.value));
        assert.deepEqual(values.sort(), [...ids].sort(), guide);
        const other = ids.find(value => value !== id);
        await choice.selectOption(other);
        assert.equal(await open.getAttribute('href'), start + other, key);
        assert.equal(new URL(page.url()).searchParams.get('component'), other, key);
        await choice.selectOption(id);
        assert.equal(await open.getAttribute('href'), start + id, key);
      }

      // Start from the guide every time. Even a package name matching multiple
      // cards (EnvironmentVariables) must pick one card without adding anything.
      await open.click();
      await page.locator('#foundation-continue').click();
      await page.locator('#repository-continue').click();
      await page.locator(cards + '[data-component-key="' + key + '"]').waitFor();
      assert.deepEqual(await cardKeys(page), [key], key);
      assert.equal(await page.locator('#selection-count').textContent(), '0 items', key);
    }
  }
});

test('Opening the Windows Update guide and command in a new tab preserves the Builder selection', async t => {
  const context = await openSite(t);
  const page = await context.newPage();
  await page.goto(browse + '/7Zip');
  await page.locator('#browse-create').click();
  await page.locator('#foundation-continue').click();
  await page.locator('#repository-continue').click();
  await page.locator('#workspace-items [data-component-key="Built-in:7Zip"] [data-action="add"]').click();
  await page.locator('#app-save').click();
  const selected = page.locator('#selection-list').getByText('7-Zip', {exact:true});
  await selected.waitFor({state:'attached'});
  const updates = browse + '/WindowsUpdate';
  const guide = base + 'components/windows-update.html';
  const command = '#Add-OSDStageWindowsUpdate';
  await page.goto(updates);
  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator('#workspace-items [data-component-key="Built-in:WindowsUpdate"] .workspace-guide-link').click()
  ]);
  await tab.waitForURL(guide);
  await tab.locator('.component-commands a[href="../commands.html' + command + '"]').click();
  await tab.waitForURL(commands + command);
  await tab.locator(command + '[open] .command-tools a[href="components/windows-update.html"]').click();
  await tab.waitForURL(guide);
  await tab.close();
  assert.equal(page.url(), updates);
  await page.locator('#browse-create').click();
  await page.locator('#workspace-items [data-action="add"]').waitFor();
  assert.equal(await page.locator('#selection-count').textContent(), '1 item');
  assert.equal(await selected.count(), 1);
});

test('Catalog searches names, commands and tasks, including shared guides and presets', async t => {
  const context = await openSite(t, {viewport:{width:1366,height:900}});
  const page = await context.newPage();
  await page.goto(base + 'guides.html');
  await page.locator('.documentation-links a[href="builder/#/browse"]').click();
  await page.waitForURL(browse);
  const search = page.locator('#workspace-search');
  await page.locator(cards).first().waitFor();
  assert.equal(await page.locator(cards).count(), cardCount);
  for (const [term, target] of [
    ['WiFi', 'WiFiProfiles'], ['NET Desktop Runtime', 'DotNetDesktopRuntime'],
    ['Sync-OSDStageMicrosoft365Apps', 'Microsoft365Apps'], ['Start taskbar', 'Taskbar'],
    ['update drivers', 'WindowsUpdate'], ['SSO', 'AutoAcceptSsoPermission'], ['faststartup', 'HiberbootEnabled'],
    ['OOBE updates', 'AllowOOBEUpdates'], ['HideRecommendedSection', 'HideRecommendedSection'],
    ['Start menu recommendations', 'HideRecommendedSection'], ['AllowOOBEUpdates', 'AllowOOBEUpdates']
  ]) {
    await search.fill(term);
    const matches = await cardKeys(page);
    if (term === 'Start taskbar') assert.deepEqual(matches.sort(), ['Built-in:StartMenu', 'Built-in:Taskbar']);
    else assert.deepEqual(matches, ['Built-in:' + target], term);
  }
  await search.fill('definitely-missing');
  assert.equal(await page.locator(cards).count(), 0);
  await page.locator('#workspace-clear-filters').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await page.locator(cards).count(), cardCount);
  await page.locator('[data-workspace-category="presets"]').click();
  assert.deepEqual((await cardKeys(page)).sort(), presetKeys);
  await page.locator('[data-workspace-category="all"]').click();
  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator(cards + '[data-component-key="Built-in:WindowsUpdate"] .workspace-guide-link').click()
  ]);
  await tab.locator('.component-toc a[href="#stage-in-winpe"]').click();
  await tab.waitForURL(base + 'components/windows-update.html#stage-in-winpe');
  await tab.locator('.documentation-toggle').click();
  await tab.locator('#documentation-menu a[href$="/commands.html"]').click();
  await tab.waitForURL(commands);
});

test('Mobile catalog replaces the old directory and restores the presets category from a guide', async t => {
  const context = await openSite(t);
  const page = await context.newPage();
  await page.goto(base + 'guides.html');
  await page.goto(base + 'components/', {waitUntil:'commit'});
  await page.waitForURL(browse);
  await page.goBack();
  await page.waitForURL(base + 'guides.html');
  await page.goto(browse);
  const picker = page.locator('#browse-category');
  await picker.selectOption('presets');
  assert.deepEqual((await cardKeys(page)).sort(), presetKeys);
  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator(cards + '[data-component-key="Built-in:HiberbootEnabled"] .workspace-guide-link').click()
  ]);
  await tab.waitForURL(base + 'components/fast-startup.html');
  await tab.locator('.guide-catalog a').filter({hasText:'Back to catalog'}).click();
  await tab.waitForURL(browse + '/presets');
  await tab.locator(cards).first().waitFor();
  assert.equal(await tab.locator('#browse-category').inputValue(), 'presets');
  assert.deepEqual((await cardKeys(tab)).sort(), presetKeys);
  await tab.locator('#browse-category').selectOption('all');
  assert.equal(await tab.locator(cards).count(), cardCount);
});

test('Mobile contents, section links and copy controls work in dark mode', async t => {
  const context = await openSite(t, {viewport:{width:320,height:740},colorScheme:'dark'});
  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text => { window.copied = text; }}});
  });
  const guide = base + 'components/windows-update.html';
  await page.goto(guide);
  const toggle = page.locator('.component-toc button');
  const section = page.locator('.component-toc a[href="#stage-in-winpe"]');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await section.isVisible(), false);
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await section.click();
  await page.waitForURL(guide + '#stage-in-winpe');
  assert.equal(await section.isVisible(), false);
  await page.waitForFunction(() => Math.abs(document.getElementById('stage-in-winpe').getBoundingClientRect().top) < 70);
  const block = page.locator('.component-prose .code-block').first();
  await block.locator('.copy-code').click();
  assert.equal(await page.evaluate(() => window.copied), 'Add-OSDStageWindowsUpdate -ScanOnly\nTest-OSDStageDeployment -ThrowOnFailure');
  await page.goto(base + 'components/repository.html');
  const json = page.locator('.code-block:has(code[data-language=json])').first();
  assert.equal(await json.locator('.ps-cmdlet,.numbered-code').count(), 0);
  await json.locator('.copy-code').click();
  assert.equal(await page.evaluate(() => window.copied), await json.locator('code').textContent());
  await page.setViewportSize({width:1280,height:800});
  await page.locator('.component-toc a[href="#repository-layout"]').waitFor();
});

test('Both update guides lead to the same three stage choices on mobile', async t => {
  const context = await openSite(t, {viewport:{width:320,height:760}});
  const page = await context.newPage();
  await page.goto(base + 'components/windows-update.html');
  await page.getByRole('link', {name:'Compare update stages'}).click();
  await page.waitForURL(base + 'components/oobe-updates.html#update-timing');
  const table = page.locator('.update-timing');
  await page.evaluate(() => document.fonts.ready);
  assert(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(await table.locator('tr').evaluateAll(rows =>
    rows.map(row => [...row.cells].map(cell => cell.textContent))), [
    ['Stage', 'Windows Update', 'OOBE updates'],
    ['SetupComplete only', 'Install updates', 'No'],
    ['OOBE only', 'Leave out', 'Yes'],
    ['Both stages', 'Install updates', 'Yes']
  ]);
  const body = page.locator('.component-prose');
  for (const term of ['Windows default', 'zero-day patch', 'without Autopilot', 'All Devices', 'Autopilot device preparation'])
    assert((await body.textContent()).includes(term), term);
  await body.locator('a[href="windows-update.html"]').click();
  await page.waitForURL(base + 'components/windows-update.html');
});

test('Every guide fits a narrow screen and has locally available icons and diagrams', async t => {
  const context = await openSite(t, {viewport:{width:320,height:760}});
  const page = await context.newPage();
  await page.goto(browse);
  await page.locator(cards).first().waitFor();
  const links = await page.locator(cards + ' .workspace-guide-link').evaluateAll(all =>
    [...new Set(all.map(a => a.origin + a.pathname))]);
  assert.equal(links.length, guideCount);
  for (const url of [page.url(), ...links]) {
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), url);
    // The Builder's closed app editor has an empty icon until an app is opened.
    await page.waitForFunction(() => [...document.querySelectorAll('main img:not([hidden])')]
      .every(img => img.complete && img.naturalWidth));
    assert.equal(await page.locator('.component-toc a:visible').count(), 0);
  }
});

test('Static component documentation remains readable without JavaScript', async t => {
  const context = await openSite(t, {javaScriptEnabled:false});
  const page = await context.newPage();
  await page.goto(base + 'components/');
  assert.equal(page.url(), base + 'components/');
  const links = await page.locator('main noscript li a:visible').evaluateAll(all => all.map(a => a.href));
  assert.equal(links.length, guideCount);
  assert.equal(new Set(links).size, guideCount);
  for (const slug of presets.values()) assert(links.includes(base + 'components/' + slug + '.html'), slug);
  await page.locator('a[href="desktop-settings.html"]').click();
  assert.equal(await page.locator('.guide-catalog a').count(), 2);
  assert.equal(await page.locator('.component-commands a').count(), 2);
  assert.equal(await page.locator('.copy-code:visible').count(), 0);
  await page.locator('.component-toc a[href="#taskbar-mode"]').click();
  await page.waitForURL(base + 'components/desktop-settings.html#taskbar-mode');
  assert(await page.locator('#taskbar-mode').isVisible());
});
