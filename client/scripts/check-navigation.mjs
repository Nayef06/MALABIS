// Exercise a built client without reaching a real API or saving private data.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const inventory = ['shirt', 'pants', 'shoes'].map((type, i) => ({
  _id: String(i), name: type, type, color: 'blue', imageLink: '/favicon.svg', isFavorited: i === 0,
}));
const reads = [];
const errors = [];
let browser;

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) {
      return url.origin === base ? route.continue() : route.abort();
    }
    const headers = { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true' };
    if (route.request().method() === 'GET') {
      reads.push(url.pathname + url.search);
      await delay(450);
      const json = url.pathname === '/api/auth/status'
        ? { _id: 'owner', username: 'sample', inventory }
        : { outfits: [{ _id: 'first', name: 'First', clothingItems: inventory }] };
      return route.fulfill({ headers, json });
    }
    const json = url.pathname === '/api/generator/generate'
      ? { success: true, outfit: inventory }
      : { outfit: { _id: 'new', name: 'Weekend', clothingItems: inventory.map(item => item._id) } };
    return route.fulfill({ headers, json });
  });

  const visit = async (path, selector) => {
    await page.locator(`nav a[href="/${path}"]`).click();
    await page.locator(selector).first().waitFor({ state: 'visible' });
  };
  await page.goto(base + '/clothes');
  await page.waitForSelector('.garment');
  await page.locator('.closet-tabs').getByText('Favorites').click();
  await visit('outfits', '.look');
  await visit('generator', '.shuffle-button');
  await page.locator('.shuffle-button').click();
  await page.waitForSelector('.piece-ribbon__exclude');
  const name = page.locator('.outfit-creator input');
  await name.fill('Weekend');
  await page.getByRole('button', { name: 'Save outfit', exact: true }).click();
  await page.waitForSelector('.look:nth-of-type(2)', { state: 'attached' });

  await page.evaluate(() => {
    window.flashes = [];
    new MutationObserver(() => {
      const main = document.querySelector('main');
      if (!main || main.matches('[aria-busy=true]') || main.innerText.includes('Checking your session')
        || main.querySelector('.wardrobe-tab:not([hidden]) .skeleton')) window.flashes.push(location.pathname);
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  for (let i = 0; i < 3; i++) {
    await visit('clothes', '.garment');
    assert.equal(await page.locator('.garment').count(), 1);
    await visit('outfits', '.look');
    assert.equal(await page.locator('.look').count(), 2);
    await visit('generator', '.piece-ribbon__exclude');
    assert.equal(await name.inputValue(), 'Weekend');
  }
  assert.deepEqual(await page.evaluate(() => window.flashes), []);
  assert.deepEqual(reads, ['/api/auth/status?include=inventory', '/api/outfits']);
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'malabis:auth-change' })));
  await page.waitForURL(base + '/login');
  await page.waitForSelector('#username');
  assert.equal(await page.locator('.wardrobe-tab').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Nine warm switches, no extra reads or loading flashes. Draft, filters, saves and logout verified.');
} finally {
  await browser?.close();
  server.httpServer.close();
}
