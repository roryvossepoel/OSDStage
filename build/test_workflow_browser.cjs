const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

const site = path.resolve(__dirname, '../dist/site');
const origin = 'https://workflow.test';
const workflow = origin + '/deployment-workflow.html';
const steps = ['windows', 'staging', 'validation', 'first-boot', 'preinstall',
  'installation', 'windows-update', 'results', 'oobe'];

async function openSite(t, options = {}) {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:900}, ...options});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const file = path.resolve(site, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + path.sep)) return route.abort();
    await route.fulfill({path:file});
  });
  return page;
}

async function checkSteps(page, expected) {
  const ids = await page.locator('article.flow-step:visible').evaluateAll(nodes => nodes.map(node => node.id));
  assert.deepEqual(ids, expected);
}

async function checkActive(page, id) {
  await page.locator('article.flow-step#' + id).waitFor();
  await checkSteps(page, [id]);
  assert.equal(await page.locator('nav.flow-nav a[aria-current="step"]').getAttribute('href'), '#' + id);
}

async function checkWidth(page) {
  await page.evaluate(() => document.fonts.ready);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    page.url() + ' fits at ' + page.viewportSize().width + 'px');
}

test('Documentation opens the local workflow with ordered, shareable steps and browser history', async t => {
  const page = await openSite(t);
  await page.goto(origin + '/index.html');
  await page.locator('.documentation-toggle').click();
  await page.locator('#documentation-menu').getByRole('link', {name:/Deployment workflow/}).click();
  await page.waitForURL(workflow);
  await checkActive(page, 'windows');
  const links = page.locator('nav.flow-nav a[href^="#"]');
  assert.deepEqual(await links.evaluateAll(nodes => nodes.map(node => node.hash.slice(1))), steps);

  await page.locator('[data-flow-next]:visible').click();
  await checkActive(page, 'staging');
  await page.locator('[data-flow-prev]:visible').click();
  await checkActive(page, 'windows');
  await page.locator('nav.flow-nav a[href="#validation"]').press('Enter');
  await checkActive(page, 'validation');
  await page.locator('nav.flow-nav a[href="#oobe"]').click();
  await checkActive(page, 'oobe');
  await page.waitForURL(workflow + '#oobe');
  await page.goBack();
  await checkActive(page, 'validation');
  await page.waitForURL(workflow + '#validation');

  await page.locator('[data-flow-mode="all"]').click();
  await checkSteps(page, steps);
  await page.locator('[data-flow-mode="single"]').click();
  assert.equal(await page.locator('article.flow-step:visible').count(), 1);
});

test('Direct links and the step picker work on narrow screens in dark mode', async t => {
  const page = await openSite(t, {viewport:{width:320,height:740}, colorScheme:'dark'});
  await page.goto(workflow + '#windows-update');
  await checkActive(page, 'windows-update');
  await checkWidth(page);
  await page.locator('#flow-picker').click();
  const validation = page.locator('nav.flow-nav a[href="#validation"]');
  await validation.waitFor();
  await checkWidth(page);
  await validation.click();
  await checkActive(page, 'validation');
  await checkWidth(page);
  await page.reload();
  await checkActive(page, 'validation');
  await page.locator('[data-flow-mode="all"]').click();
  await checkSteps(page, steps);
  for (const width of [320, 390, 850, 1024]) {
    await page.setViewportSize({width,height:844});
    await checkWidth(page);
  }
});

test('All workflow steps remain readable without JavaScript', async t => {
  const page = await openSite(t, {javaScriptEnabled:false});
  await page.goto(workflow + '#preinstall');
  await checkSteps(page, steps);
  for (const id of steps) assert((await page.locator('#' + id).innerText()).trim(), id);
});

test('PowerShell examples fit small screens and Copy keeps the documented text', async t => {
  const page = await openSite(t, {viewport:{width:375,height:812}});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text => {window.copied = text;}}});
  });
  await page.goto(workflow + '#validation');
  await page.locator('[data-flow-mode="all"]').click();
  const examples = page.locator('.flow-example');
  assert.equal(await examples.count(), 3);
  for (const example of await examples.all()) {
    await example.locator('summary').click();
    const code = await example.locator('pre code').textContent();
    assert(code.includes('\n'));
    await example.getByRole('button', {name:'Copy', exact:true}).click();
    assert.equal(await page.evaluate(() => window.copied), code);
    await checkWidth(page);
    assert(await example.locator('pre').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await page.locator('[data-flow-mode="single"]').click();
  await page.emulateMedia({media:'print'});
  await checkSteps(page, steps);
});
