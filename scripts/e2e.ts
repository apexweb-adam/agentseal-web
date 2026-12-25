/**
 * Drives the page in headless Chromium at 1280 and 375 px and fails on any console or page error.
 *
 *   npm run e2e                 tests dist/ under its real address, answered from disk
 *   npm run e2e -- --live       tests the published site
 *   npm run e2e -- --record     also saves the timings for BENCHMARKS.md
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { record } from '../bench/record.ts';
import { auditSite, createIssuer, issuePassport } from '../packages/validator/src/index.ts';

const SITE = 'https://apexweb-adam.github.io/agentseal-web/';
const live = process.argv.includes('--live');
const dist = resolve(import.meta.dirname, '../dist');
const shots = resolve(import.meta.dirname, '../.shots');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jwt': 'text/plain' };
mkdirSync(shots, { recursive: true });

const open = async (browser: Browser, width: number, path = '') => {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : 800 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const problems: string[] = [];
  const outside: string[] = [];
  context.on('request', (request) => {
    if (!request.url().startsWith(SITE) && !request.url().startsWith('blob:')) outside.push(request.url());
  });
  if (!live) {
    await context.route(`${SITE}**`, (route) => {
      const url = new URL(route.request().url());
      const file = join(dist, decodeURIComponent(url.pathname.slice('/agentseal-web/'.length)) || 'index.html');
      return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } }) : route.fulfill({ status: 404, body: '' });
    });
  }
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console ${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  await page.goto(SITE + path);
  return { page, problems, outside, close: () => context.close() };
};

const verdict = (page: Page, text: string) => page.locator('#verdict .verdict', { hasText: text }).waitFor();
const text = async (page: Page, selector: string) => (await page.locator(selector).innerText()).trim();
const noSideways = async (page: Page) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'the page scrolls sideways');

const journey = async (browser: Browser, width: number): Promise<void> => {
  const { page, problems, outside, close } = await open(browser, width);

  // First visit: the conformant sample goes from fetch to a verified passport with no click.
  await verdict(page, 'Valid');
  assert.equal(await text(page, '#seal-score'), '100');
  await page.locator('agentseal-badge[data-state="valid"]').waitFor();
  await noSideways(page);
  await page.screenshot({ path: join(shots, `${width}-meridian.png`) });
  await page.screenshot({ path: join(shots, `${width}-full.png`), fullPage: true });
  if (width > 500 && process.argv.includes('--record')) {
    const stages = (await page.locator('#stages li').all()).map(async (li) => [await li.locator('.stage-name').innerText(), await li.locator('.stage-ms').innerText()]);
    record({ browser: { version: browser.version(), stages: (await Promise.all(stages)).filter(([, ms]) => ms), verify: (await text(page, '.timing')).match(/Verified in (.+)\./)![1] } });
  }

  await page.click('#edit');
  await verdict(page, 'Invalid');
  assert.match(await text(page, '#verdict'), /do(?:es)? not match the contents/);
  await page.screenshot({ path: join(shots, `${width}-edited.png`) });
  await page.click('#restore');
  await verdict(page, 'Valid');
  await page.click('#forge');
  await verdict(page, 'Invalid');
  assert.match(await text(page, '#verdict'), /claims 100\/100, but these files earn/);
  await page.locator('#passport-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, `${width}-forged.png`) });

  // A forgery still being signed must not land on the site the visitor opens next.
  await page.click('[data-sample="meridian"]');
  await verdict(page, 'Valid');
  await page.evaluate(() => {
    document.getElementById('forge')!.click();
    document.querySelector<HTMLButtonElement>('[data-sample="northwind"]')!.click();
  });
  await page.locator('#seal-level', { hasText: 'provisional' }).waitFor();
  await verdict(page, 'Valid');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#verdict .preface').count(), 0, 'a forgery replaced the passport of another site');
  await verdict(page, 'Valid');
  await page.click('#tab-repair');
  await page.locator('.diff .add').first().waitFor();
  await page.locator('#studio').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, `${width}-repair.png`) });

  await page.click('[data-sample="relay"]');
  await page.locator('#passport-card[data-state="refused"]').waitFor();
  assert.equal(await page.locator('#passport-actions').isVisible(), false, 'a refused site must not offer a passport');
  for (const tab of ['handshake', 'files', 'findings']) await page.click(`#tab-${tab}`);
  await page.locator('.evidence q').first().waitFor();
  const covered = await page.evaluate(() => [...document.querySelectorAll('#evidence-panel li')].filter((li) => getComputedStyle(li).position !== 'static').length);
  assert.equal(covered, 0, 'a finding left the list');
  await page.screenshot({ path: join(shots, `${width}-relay.png`) });

  // An address inside a private network is refused without a request.
  await page.fill('#site-input', 'https://169.254.169.254/');
  await page.click('#audit');
  await page.locator('.failure', { hasText: 'link-local' }).waitFor();

  // The desk runs the published agents, and asks before the one action that writes.
  await page.click('[data-ask^="Audit the Meridian"]');
  await page.locator('dialog.ask').waitFor();
  await page.screenshot({ path: join(shots, `${width}-confirm.png`) });
  await page.click('dialog.ask button[value="no"]');
  await page.locator('.answer', { hasText: 'declined' }).waitFor();
  await page.click('[data-ask^="Audit the Meridian"]');
  await page.click('dialog.ask button[value="yes"]');
  await page.locator('.answer', { hasText: 'signed the passport and verified it' }).waitFor();
  assert.ok((await page.locator('.trace .agent').allInnerTexts()).includes('passport_issuer'));
  await page.locator('#desk').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, `${width}-desk.png`) });

  // Contacting another origin needs consent, and declining sends nothing.
  await page.fill('#desk-input', 'audit https://example.org/');
  await page.press('#desk-input', 'Enter');
  await page.click('dialog.ask button[value="no"]');
  await page.locator('.answer', { hasText: 'Nothing was requested' }).waitFor();

  await page.click('#bench');
  await page.locator('#bench-out', { hasText: 'Medians here' }).waitFor({ timeout: 60_000 });
  await noSideways(page);
  assert.deepEqual(outside, [], 'the page contacted another origin on its own');
  assert.deepEqual(problems, []);
  await close();
  console.log(`${width}px: passed, 0 console or page errors, 0 requests to other origins`);
};

const deepLink = async (browser: Browser): Promise<void> => {
  const { page, problems, close } = await open(browser, 1280, `?site=${encodeURIComponent(SITE)}`);
  await verdict(page, 'Valid');
  assert.equal(await text(page, '#site-name'), 'AgentSeal');
  assert.equal(await text(page, '#seal-score'), '100');
  assert.deepEqual(problems, []);
  await close();
  console.log('?site= link: AgentSeal audits itself at 100');
};

/** The badge as other sites embed it: on a page deeper than the passport, and with a folder written without its last slash. */
const badge = async (browser: Browser): Promise<void> => {
  const context = await browser.newContext();
  const shop = 'https://shop.example/';
  const files = new Map<string, string>();
  const page = `<!doctype html><title>Shop</title><script type="module" src="${SITE}badge.js"></script>`;
  files.set(`${shop}about/team/`, `${page}<agentseal-badge></agentseal-badge>`).set(`${shop}partners`, `${page}<agentseal-badge site="${SITE.slice(0, -1)}"></agentseal-badge><agentseal-badge site="/" passport="${SITE}.well-known/agent-passport.jwt"></agentseal-badge>`);
  for (const name of ['agent-manifest.json', 'links.json', 'meridian_shop.network.json']) files.set(shop + name, readFileSync(join(dist, 'samples/meridian', name), 'utf8'));
  const { report } = await auditSite(shop, { fetch: async (url) => (files.has(url) ? new Response(files.get(url)!, { headers: { 'access-control-allow-origin': '*' } }) : new Response('', { status: 404 })) });
  files.set(`${shop}.well-known/agent-passport.jwt`, (await issuePassport(report, await createIssuer())).jwt);
  // Like many servers, this one sends the cross-origin header only to other origins, so its own page never sees it.
  await context.route(`${shop}**`, (route) => {
    const body = files.get(route.request().url());
    return body === undefined ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ body, contentType: route.request().url().endsWith('json') ? 'application/json' : 'text/html' });
  });
  if (!live) await context.route(`${SITE}**`, (route) => route.fulfill({ body: readFileSync(join(dist, decodeURIComponent(new URL(route.request().url()).pathname.slice('/agentseal-web/'.length)))), contentType: TYPES[extname(new URL(route.request().url()).pathname)] ?? 'text/plain', headers: { 'access-control-allow-origin': '*' } }));
  const tab = await context.newPage();
  await tab.goto(`${shop}about/team/`);
  await tab.locator('agentseal-badge[data-state="valid"]', { hasText: 'Sealed, 100/100' }).waitFor();
  await tab.goto(`${shop}partners`);
  await tab.locator('agentseal-badge[data-state="valid"]').waitFor();
  await tab.locator('agentseal-badge[data-state="invalid"]').waitFor();
  await context.close();
  console.log('badge: finds a passport above its page, reads another site, refuses a borrowed passport');
};

/** A clean site with more tools than one passport can list is scored, and the page says why nothing was signed. */
const oversized = async (browser: Browser): Promise<void> => {
  const { page, problems, close } = await open(browser, 1280);
  await verdict(page, 'Valid');
  const shop = 'https://huge.example/';
  await page.context().route(`${shop}**`, (route) => {
    const name = route.request().url().slice(shop.length);
    if (!/^(?:agent-manifest|links|meridian_shop\.network)\.json$/.test(name)) return route.fulfill({ status: 404, body: '' });
    const json = JSON.parse(readFileSync(join(dist, 'samples/meridian', name), 'utf8'));
    if (name.startsWith('meridian')) json.tools[0].tools.push({ url: 'https://mcp.example.com/mcp', tools: Array.from({ length: 5000 }, (_, i) => `look_up_item_${i}`) });
    return route.fulfill({ body: JSON.stringify(json), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
  });
  await page.fill('#site-input', shop);
  await page.click('#audit');
  await page.locator('#verdict', { hasText: 'too many agents and tools' }).waitFor();
  assert.equal(await page.locator('#passport-actions').isVisible(), false, 'there is no passport to act on');
  await page.click('[data-sample="meridian"]');
  await verdict(page, 'Valid');
  assert.deepEqual(problems, []);
  await close();
  console.log('oversized site: scored, and the page says why it was not signed');
};

const browser = await chromium.launch();
try {
  // A recorded timing should measure the page, not the other scenarios beside it.
  const wide = journey(browser, 1280);
  if (process.argv.includes('--record')) await wide;
  await Promise.all([wide, journey(browser, 375), deepLink(browser), badge(browser), oversized(browser)]);
} finally {
  await browser.close();
}
