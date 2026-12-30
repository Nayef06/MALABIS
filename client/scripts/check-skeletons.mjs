// Hold the real production chunks and a synthetic session independently.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const routes = {
  '/login': '#username',
  '/signup': '#displayName',
  '/terms': '#legal-top',
  '/privacy': '#legal-top',
  '/cookies': '#legal-top',
  '/cookie-settings': '.cookie-choice input',
  '/dashboard': '.welcome-note a',
  '/account': '.settings-footer button',
  '/clothes': '.garment',
  '/outfits': '.look',
  '/generator': '.shuffle-button',
};
const inventory = [{ _id: '1', name: 'Shirt', type: 'shirt', color: 'blue', imageLink: '/favicon.svg' }];
const outfits = [{ _id: '2', name: 'First', clothingItems: inventory }];
const errors = [];
let browser;

async function checkRoute(path, ready) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  let releaseSession, releaseChunk;
  const session = new Promise(resolve => { releaseSession = resolve; });
  const chunk = new Promise(resolve => { releaseChunk = resolve; });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/status') {
      await session;
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true' },
        json: { _id: 'sample', username: 'sample', inventory, outfits },
      });
    }
    if (url.origin !== base) return route.abort();
    if (/Page-[^/]+\.js$/.test(url.pathname)) await chunk;
    return route.continue();
  });

  try {
    if (path === '/login') {
      // An unresolved session must not cover the prerendered home page.
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.landing__intro');
      assert.equal(await page.locator('.skeleton').count(), 0);
      await page.getByRole('link', { name: 'Log in' }).click();
    } else {
      await page.goto(base + path, { waitUntil: 'commit' });
    }
    const status = page.getByRole('status', { name: /^Loading/ });
    await status.waitFor();
    const label = await status.getAttribute('aria-label');
    if (await page.locator('.app-main').count()) {
      assert.equal(await page.locator('.app-main').getAttribute('aria-busy'), 'true', path);
      releaseSession();
      await page.waitForSelector('.wardrobe-tab .skeleton');
      assert.equal(await status.getAttribute('aria-label'), label, path);
    }
    assert.equal(await status.locator('button, input, a').count(), 0, path);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(w => innerWidth === w, width);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
      assert(await page.locator('.skeleton:visible').count() > 0, path);
    }
    assert.equal(await page.locator('.skeleton').first().evaluate(el => getComputedStyle(el).animationName), 'none', path);
    releaseChunk();
    await page.waitForSelector(ready);
    assert.equal(await page.locator('.skeleton').count(), 0, path);
  } finally {
    releaseSession();
    releaseChunk();
    await page.close();
  }
}

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  for (const [path, ready] of Object.entries(routes)) await checkRoute(path, ready);
  assert.deepEqual(errors, []);
  console.log('All page skeletons appeared and cleared. Verified responsive widths and reduced motion.');
} finally {
  await browser?.close();
  server.httpServer.close();
}
