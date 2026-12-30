const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '../dist/site');
const base = new URL('https://docs.test/preview/');

test('Command reference links show the matching catalog cards without adding a component', async t => {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(6000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return route.abort();
    const file = path.resolve(root, decodeURIComponent(url.pathname.slice(base.pathname.length)),
      url.pathname.endsWith('/') ? 'index.html' : '');
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({path:file});
  });
  await page.goto(base + 'commands.html');
  const links = await page.locator('details.command a[href^="builder/#/browse/"]').evaluateAll(nodes =>
    nodes.map(a => [a.closest('details.command').id, a.href]));
  const targets = new Map(links);
  const updates = base + 'builder/#/browse/WindowsUpdate';
  assert.equal(await page.locator('#Set-OSDStageConfiguration a[href="builder/#/start"]').count(), 1);
  assert.equal(targets.get('Add-OSDStageWindowsUpdate'), updates);
  assert.equal(targets.get('Sync-OSDStage7Zip'), base + 'builder/#/browse/7Zip');
  assert.equal(targets.get('Add-OSDStageRegistryValue'), base + 'builder/#/browse/RegistrySettings');
  const cards = page.locator('#workspace-items .workspace-card');
  const search = page.locator('#workspace-search');
  const groups = {
    DotNetRuntime:['Built-in:DotNetStandaloneRuntime','Built-in:DotNetDesktopRuntime'],
    EnvironmentVariables:['Built-in:EnvironmentVariables','Built-in:ExtendPath'],
    Certificate:['Repository type:certificates'], Driver:['Repository type:drivers'],
    Font:['Repository type:fonts'], Wallpaper:['Repository type:wallpaper'], LockScreen:['Repository type:lockscreen']
  };
  for (const url of new Set(targets.values())) {
    const id = url.split('/').pop();
    await page.goto(url);
    const expected = groups[id] || ['Built-in:' + id];
    await page.locator('#workspace-items [data-component-key="' + expected[0] + '"]').waitFor();
    const keys = await cards.evaluateAll(all => all.map(card => card.dataset.componentKey));
    assert.deepEqual(keys.sort(), expected.sort(), id);
    assert.equal(await page.locator('#workspace-items [data-component]').count(), 0);
    assert.equal(await page.locator('#selection-count').textContent(), '0 items');
  }
  await page.goto(updates);
  await page.locator('#workspace-items [data-component-key="Built-in:WindowsUpdate"]').waitFor();
  await page.locator('#browse-create').click();
  await page.locator('#foundation-continue').click();
  await page.locator('#repository-continue').click();
  await page.locator('#workspace-items [data-component][data-action="add"]').waitFor();
  assert.equal(await cards.count(), 1);
  assert.equal(await cards.first().getAttribute('data-component-key'), 'Built-in:WindowsUpdate');
  assert.equal(await page.locator('#selection-count').textContent(), '0 items');
  await search.fill('');
  assert((await cards.count()) > 1);
  await search.fill('7-Zip');
  await cards.locator('[data-action="add"]').click();
  await page.locator('#app-save').click();
  await page.locator('#selection-list').getByText('7-Zip', {exact:true}).waitFor({state:'attached'});
  await page.goto(updates);
  await page.locator('#browse-create').click();
  await page.locator('#workspace-items [data-component-key="Built-in:WindowsUpdate"] [data-action="add"]').waitFor();
  assert.equal(await page.locator('#selection-count').textContent(), '1 item');
  assert.equal(await page.locator('#selection-list').getByText('7-Zip', {exact:true}).count(), 1);
  await page.goto(base + 'builder/#/browse/UnknownComponent');
  await page.locator('#browse-create').waitFor();
  assert.equal(await search.inputValue(), '');
  assert((await cards.count()) > 1);
  assert.deepEqual(errors, []);
});
