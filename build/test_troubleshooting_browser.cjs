const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '../dist/site');
const base = new URL('https://docs.test/preview/');
const guide = base + 'troubleshooting.html';
const workflow = base + 'deployment-workflow.html';

async function openSite(t, options = {}) {
  const browser = await chromium.launch({executablePath:process.env.OSDSTAGE_CHROMIUM || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:900}, ...options});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  // Serve only the built artifact under a project subpath, including on deep links.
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

test('Documentation opens troubleshooting and every deployment step links to a symptom', async t => {
  const page = await openSite(t);
  await page.goto(base + 'index.html');
  await page.locator('.documentation-toggle').click();
  await page.locator('#documentation-menu').getByRole('link', {name:/Troubleshooting/}).click();
  await page.waitForURL(guide);
  const targets = await page.locator('details.issue:visible').evaluateAll(nodes => nodes.map(n => location.href + '#' + n.id));
  assert.equal(targets.length, 12);
  await page.locator('#package-validation > summary').press('Enter');
  await page.waitForURL(guide + '#package-validation');
  await page.locator('#package-validation .issue-workflow').click();
  await page.waitForURL(workflow + '#validation');
  const links = await page.locator('article.flow-step').evaluateAll(nodes =>
    nodes.map(n => n.querySelector('a.flow-troubleshoot')?.href));
  assert.equal(links.length, 9);
  for (const link of links) assert(targets.includes(link), 'Unknown symptom link ' + link);
  await page.locator('#validation a.flow-troubleshoot').click();
  await page.waitForURL(guide + '#package-validation');
  await page.locator('#package-validation[open] .issue-workflow').waitFor();
});

test('Search combines with phase filters and an empty result can be reset', async t => {
  const page = await openSite(t);
  await page.goto(guide);
  const search = page.locator('#symptom-search');
  const visible = page.locator('details.issue:visible');
  const phase = name => page.locator('[data-phase-filter="' + name + '"]');
  await phase('WinPE').click();
  assert.equal(await phase('WinPE').getAttribute('aria-pressed'), 'true');
  assert((await visible.count()) < 12);
  await search.fill('iNsTaLl.CmD');
  assert.deepEqual(await visible.evaluateAll(nodes => nodes.map(n => n.id)), ['package-validation']);
  await search.fill('OSDStage deployment validation failed: RunHiddenConsole: Repository archive is missing Package\\Install.ps1.');
  assert.deepEqual(await visible.evaluateAll(nodes => nodes.map(n => n.id)), ['package-validation']);
  await search.fill('Multiple Windows installations were found: C:\\, D:\\.');
  assert.deepEqual(await visible.evaluateAll(nodes => nodes.map(n => n.id)), ['windows-target']);
  assert.equal(page.url(), guide);
  await page.locator('.docs-search-clear').click();
  assert.equal(await search.inputValue(), '');
  await phase('SetupComplete').click();
  assert.equal(await phase('SetupComplete').getAttribute('aria-pressed'), 'true');
  assert(await page.locator('#windows-update').isVisible());
  await search.fill('no-matching-symptoms');
  await page.locator('#no-symptoms').waitFor();
  assert.equal(await visible.count(), 0);
  await page.locator('#reset-search').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await phase('all').getAttribute('aria-pressed'), 'true');
  assert.equal(await visible.count(), 12);
});

test('Deep links, copying and plan-only recovery work on mobile in dark mode', async t => {
  const page = await openSite(t, {viewport:{width:320,height:740}, colorScheme:'dark'});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text => {window.copied = text;}}});
  });
  await page.goto(guide + '#package-validation');
  const check = page.locator('#package-validation[open] details.check-command');
  await check.waitFor();
  if (!(await check.evaluate(node => node.open))) await check.locator('summary').click();
  const code = await check.locator('pre code').textContent();
  assert.match(code, /Test-OSDStageDeployment/);
  await check.locator('.copy-code').click();
  assert.equal(await page.evaluate(() => window.copied), code);
  assert(await check.locator('pre').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  for (const id of ['package-validation', 'windows-update', 'manual-recovery']) {
    await page.goto(guide + '#' + id);
    await page.locator('#' + id + '[open]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), id);
  }
  const commands = await page.locator('#manual-recovery pre code').allTextContents();
  await page.locator('#manual-recovery .issue-copy').click();
  assert.equal(await page.evaluate(() => window.copied), guide + '#manual-recovery');
  assert.equal(commands.length, 1);
  assert.match(commands[0].trim(), /^& "\$env:windir\\Temp\\OSDStage\\Retry-OSDStage\.ps1" -PlanOnly$/i);
});

test('PowerShell chevrons point right when collapsed and down when expanded across the docs', async t => {
  const page = await openSite(t);
  for (const [url, selector] of [
    [base + 'get-started.html', '.quickstart-details'],
    [workflow + '#validation', '.flow-example'],
    [guide + '#windows-target', '.check-command']
  ]) {
    await page.goto(url);
    const example = page.locator(selector + ':visible').first();
    const summary = example.locator('summary');
    const direction = () => summary.evaluate(node => {
      // The unrotated bottom and right borders form the bottom-right corner.
      const style = getComputedStyle(node, '::after');
      const matrix = new DOMMatrixReadOnly(style.transform);
      return Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI) + 45;
    });
    await summary.waitFor();
    assert.equal(await direction(), 0, url);
    await summary.press('Enter');
    assert(await example.locator('pre').isVisible());
    assert.equal(await direction(), 90, url);
    await summary.click();
    assert(await example.locator('pre').isHidden());
    assert.equal(await direction(), 0, url);
  }
});

test('Without JavaScript the full symptom list and PowerShell checks remain accessible', async t => {
  const page = await openSite(t, {javaScriptEnabled:false});
  await page.goto(guide);
  assert.equal(await page.locator('details.issue:visible').count(), 12);
  await page.locator('#package-validation > summary').click();
  await page.locator('#package-validation details.check-command > summary').click();
  await page.locator('#package-validation pre code').waitFor();
});
