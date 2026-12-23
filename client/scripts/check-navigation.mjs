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
let releaseOutfits;
const outfitsReady = new Promise(resolve => { releaseOutfits = resolve; });
let browser;

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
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
      if (url.pathname === '/api/outfits') await outfitsReady;
      await delay(450);
      const json = url.pathname === '/api/auth/status'
        ? { _id: 'owner', username: 'sample', inventory }
        : { outfits: [{ _id: 'first', name: 'First', clothingItems: inventory }] };
      return route.fulfill({ headers, json });
    }
    if (route.request().method() === 'PATCH' && url.pathname === '/api/clothing/0/name') {
      const { name } = route.request().postDataJSON();
      return route.fulfill({ headers, json: { item: { ...inventory[0], name } } });
    }
    const body = route.request().postDataJSON();
    const json = url.pathname === '/api/generator/generate'
      ? { success: true, outfit: inventory }
      : { outfit: { _id: `saved-${body.name}`, ...body } };
    return route.fulfill({ headers, json });
  });

  const visit = async (path, selector) => {
    await page.locator(`nav a[href="/${path}"]`).click();
    await page.locator(selector).first().waitFor({ state: 'visible' });
  };
  await page.goto(base + '/clothes');
  await page.waitForSelector('.garment');
  await page.locator('.closet-tabs').getByText('Favorites').click();
  // Start a read that will return the old name after the rename succeeds.
  await visit('outfits', '.skeleton-look');
  await visit('clothes', '.garment');
  await page.getByRole('button', { name: 'Actions for shirt' }).click();
  assert(await page.getByRole('button', { name: 'Delete item' }).isDisabled());
  await page.getByRole('button', { name: 'Rename' }).click();
  const itemName = page.getByRole('textbox', { name: 'Item name' });
  assert.equal(await itemName.inputValue(), 'shirt');
  await itemName.fill('  Weekend tee  ');
  await itemName.press('Enter');
  await page.getByRole('heading', { name: 'Weekend tee' }).waitFor();
  releaseOutfits();
  await visit('outfits', '.look img[alt="Weekend tee"]');
  await visit('generator', '.shuffle-button');
  await page.locator('.shuffle-button').click();
  await page.waitForSelector('.piece-ribbon__exclude');
  // Exclusions are accessible directly from a generated outfit, even with Options closed.
  const exclusions = page.getByRole('dialog', { name: 'Excluded items' });
  const reviewExcluded = count => page.getByRole('button', { name: `Excluded ${count}`, exact: true }).tap();
  await page.getByRole('button', { name: 'Exclude Weekend tee from generated outfits' }).tap();
  await page.getByRole('button', { name: 'Exclude pants from generated outfits' }).tap();
  await reviewExcluded(2);
  await exclusions.waitFor();
  assert.equal(await exclusions.getByRole('button', { name: /^Include / }).count(), 2);
  await exclusions.getByRole('button', { name: 'Include pants in future outfits' }).tap();
  await exclusions.getByRole('button', { name: 'Done' }).tap();
  assert.equal(await page.locator('.exclusion-notice').count(), 0);
  const nextOutfit = page.waitForRequest('**/api/generator/generate');
  await page.locator('.shuffle-button').tap();
  assert.deepEqual((await nextOutfit).postDataJSON().excludedItems, ['0']);
  await reviewExcluded(1);
  await exclusions.getByRole('button', { name: 'Include Weekend tee in future outfits' }).tap();
  await exclusions.getByText('No excluded items').waitFor();
  await exclusions.getByRole('button', { name: 'Browse all items' }).tap();
  await page.getByRole('checkbox', { name: 'Exclude Weekend tee' }).check();
  await page.getByRole('checkbox', { name: 'Exclude pants' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await reviewExcluded(2);
  await exclusions.getByRole('button', { name: 'Clear all exclusions' }).tap();
  await exclusions.getByRole('button', { name: 'Done' }).tap();
  await page.getByRole('button', { name: 'Excluded 0', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Options', exact: true }).tap();
  await page.locator('.type-list').getByText('Top', { exact: true }).waitFor();
  // A sticky save bar must not cover the reroll action.
  await page.locator('.shuffle-button').tap();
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
  await visit('outfits', '.look');
  await page.locator('.lookbook-heading button').tap();
  const builder = page.getByRole('dialog', { name: 'Create an outfit' });
  const tap = label => builder.getByRole('button', { name: label, exact: true }).tap();
  const save = builder.getByRole('button', { name: 'Save outfit', exact: true });
  assert(await save.isDisabled());
  await tap('Search closet');
  await builder.getByRole('searchbox').fill('weekend');
  await tap('Add Weekend tee to outfit');
  await tap('Close search');
  await tap('Bottoms');
  await tap('Add pants to outfit');
  await tap('Selected (2)');
  await tap('Remove Weekend tee from outfit');
  await tap('Expand outfit preview');
  await tap('Show closet');
  for (const [width, height] of [[320, 568], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => {
      const sheet = document.querySelector('.builder-sheet');
      return sheet.clientWidth === w && sheet.clientHeight === h;
    }, [width, height]);
    const preview = await builder.locator('.creator-preview').boundingBox();
    const grid = await builder.locator('.builder-garments').boundingBox();
    const button = await save.boundingBox();
    assert(preview.height > 100 && grid.height > 100);
    assert(button.y >= grid.y + grid.height - 1 && button.y + button.height <= height);
  }
  await builder.getByRole('textbox', { name: 'Outfit name' }).fill('  Monday  ');
  await save.tap();
  await page.getByRole('heading', { name: 'Monday' }).waitFor();
  const saved = page.locator('.look').filter({ hasText: 'Monday' });
  assert.deepEqual(await saved.locator('.canvas-piece img').evaluateAll(images => images.map(img => img.alt)), ['pants']);
  assert.deepEqual(reads, ['/api/auth/status?include=inventory', '/api/outfits']);
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'malabis:auth-change' })));
  await page.waitForURL(base + '/login');
  await page.waitForSelector('#username');
  assert.equal(await page.locator('.wardrobe-tab').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Nine warm switches, no extra reads or loading flashes. Mobile creation, filters, saves and logout verified.');
} finally {
  await browser?.close();
  server.httpServer.close();
}
