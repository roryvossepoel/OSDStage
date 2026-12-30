const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '../dist/site');
const base = new URL('https://docs.test/preview/');
const reference = base + 'commands.html';
const update = '#Add-OSDStageWindowsUpdate';
const parameter = '.command-parameter[data-parameter="ExcludeDriverClass"]';

async function openSite(t, options = {}) {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:900}, ...options});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  // Use only the built files and require links to work below a project subpath.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return route.abort();
    const file = path.resolve(root, decodeURIComponent(url.pathname.slice(base.pathname.length)),
      url.pathname.endsWith('/') ? 'index.html' : '');
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({path:file});
  });
  return page;
}

test('Documentation opens the local reference and browser history restores a command', async t => {
  const page = await openSite(t);
  await page.goto(base + 'index.html');
  await page.locator('.documentation-toggle').click();
  await page.locator('#documentation-menu').getByRole('link', {name:/Command reference/}).click();
  await page.waitForURL(reference);
  const second = '#Add-OSDStageRegistryValue';
  await page.locator(update + ' > summary').press('Enter');
  await page.waitForURL(reference + update);
  await page.locator(second + ' > summary').click();
  await page.waitForURL(reference + second);
  await page.goBack();
  await page.locator(update + '[open]').waitFor();
  await page.goForward();
  await page.locator(second + '[open]').waitFor();
});

test('Task filters combine with cmdlet and parameter searches and can be reset', async t => {
  const page = await openSite(t);
  await page.goto(reference);
  const search = page.locator('#command-search');
  const visible = page.locator('details.command:visible');
  const total = await visible.count();
  await page.locator('button[data-category="Settings"]').click();
  assert((await visible.count()) < total);
  await search.fill('aDD-osdstagewindowsupdate');
  assert(await page.locator(update).isVisible());
  assert(!(await page.locator('#Add-OSDStageRegistryValue').isVisible()));
  await search.fill('-eXcluDeDriverCLASS');
  await page.locator(update + ' > summary').click();
  await page.locator(update + ' ' + parameter).waitFor();
  const active = page.locator(update + ' .command-parameter.match');
  assert.equal(await active.getAttribute('data-parameter'), 'ExcludeDriverClass');
  await search.fill('Windows Update -DriverClass');
  assert.equal(await active.getAttribute('data-parameter'), 'DriverClass');
  await page.getByRole('tab', {name:'Parameters'}).press('ArrowRight');
  assert.equal(await page.getByRole('tab', {name:'Examples'}).getAttribute('aria-selected'), 'true');
  await page.getByRole('tab', {name:'Examples'}).press('Home');
  assert.equal(await page.getByRole('tab', {name:'Overview'}).getAttribute('aria-selected'), 'true');
  await page.locator('.docs-search-clear').click();
  assert.equal(await search.inputValue(), '');
  assert(await page.locator('#Add-OSDStageRegistryValue').isVisible());
  await search.fill('Add-OSDStage7Zip');
  await page.locator('#command-reset').waitFor();
  assert.equal(await visible.count(), 0);
  await page.locator('#command-reset').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await visible.count(), total);
});

test('Mobile deep links, parameter and example tabs and clipboard preserve the command', async t => {
  const page = await openSite(t, {viewport:{width:320,height:740}, colorScheme:'dark'});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text => {window.copied = text;}}});
  });
  await page.goto(reference + update);
  const card = page.locator(update + '[open]');
  await card.locator('.command-copy-link').click();
  assert.equal(await page.evaluate(() => window.copied), reference + update);
  await card.getByRole('tab', {name:/Parameters/}).press('Enter');
  await card.locator(parameter).waitFor();
  await card.getByRole('tab', {name:/Examples/}).click();
  const block = card.locator('.code-block:visible').first();
  await block.locator('.copy-code').click();
  const example = await block.locator('pre code').textContent();
  assert.match(example, /Add-OSDStageWindowsUpdate/);
  assert.equal(await page.evaluate(() => window.copied), example);
  await page.evaluate(() => document.fonts.ready);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const select = page.locator('#command-category');
  await select.selectOption(await select.locator('option').filter({hasText:/^Apps\b/}).getAttribute('value'));
  assert(await page.locator('#Add-OSDStage7Zip').isVisible());
  assert(!(await page.locator(update).isVisible()));
});

test('With JavaScript disabled, the reference still exposes parameters and examples', async t => {
  const page = await openSite(t, {javaScriptEnabled:false});
  await page.goto(reference);
  const card = page.locator(update);
  await card.locator('summary').first().click();
  await card.locator(parameter).waitFor();
  await card.locator('.code-block pre code').first().waitFor();
});
