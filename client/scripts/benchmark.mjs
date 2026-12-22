// Cold browser contexts, real production bundles, local synthetic sessions.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { defaultClothingItems } from '../src/starterClothing.mjs';

const samples = Number(process.env.SAMPLES || 5);
const latency = Number(process.env.API_DELAY_MS ?? 200);
const mbps = Number(process.env.DOWNLOAD_MBPS || 0);
const profile = { _id: 'sample', username: 'sample', displayName: 'Sample' };
const types = { Shirts: 'shirt', Jackets: 'jacket', Pants: 'pants', Shoes: 'shoes', Accessories: 'accessory' };
const items = Object.entries(defaultClothingItems).flatMap(([category, clothes]) =>
  clothes.map(({ name, image, color }) => ({ _id: name, name, imageLink: image, type: types[category], color })));
const outDir = process.argv[2] || 'dist';
const server = await preview({
  configFile: existsSync(join(outDir, 'app.html')) ? undefined : false,
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0, open: false },
});
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
let browser;

async function run(path, signedIn) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  if (mbps) {
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 40, downloadThroughput: mbps * 125000, uploadThroughput: 125000,
    });
  }
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('401')) errors.push(message.text());
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) {
      return url.origin === base ? route.continue() : route.abort();
    }
    requests.push(url.pathname);
    await delay(latency);
    const status = url.pathname === '/api/auth/status';
    await route.fulfill({
      status: signedIn ? 200 : 401,
      headers: {
        'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true',
        'Cache-Control': 'private, no-store',
      },
      json: !signedIn ? {} : status
        ? { ...profile, ...(url.searchParams.get('include') === 'inventory' && { inventory: items }) }
        : { items },
    });
  });
  try {
    await page.addInitScript(selector => {
      new PerformanceObserver(entries => {
        window.lastPaint = entries.getEntries().at(-1).startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      const observer = new MutationObserver(() => {
        if (document.querySelector(selector)) {
          observer.disconnect();
          requestAnimationFrame(() => performance.mark('content'));
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    }, signedIn ? '.garment' : '.landing__intro h1');
    await page.goto(base + path, { waitUntil: 'commit' });
    await page.waitForFunction(() => performance.getEntriesByName('content').length, null, { timeout: 8000 });
    // A signed-in visitor might see a public headline first. Measure when
    // their actual first screen, including the visible clothing, is ready.
    await page.waitForFunction(() => {
      const visible = [...document.images].filter(img => {
        const box = img.getBoundingClientRect();
        return box.top < innerHeight && box.left < innerWidth && box.bottom > 0 && box.right > 0;
      });
      if (!visible.every(img => img.complete && img.naturalWidth > 0)) return false;
      performance.mark('visible-images');
      return true;
    });
    // Allow the paint observer and other in-flight previews to settle. A
    // preloaded anonymous 401 can leave Playwright's networkidle pending.
    await delay(1000);
    const result = await page.evaluate(() => {
      const resources = performance.getEntriesByType('resource');
      const bytes = ext => resources.filter(r => new URL(r.name).pathname.endsWith(ext))
        .reduce((sum, r) => sum + r.encodedBodySize, 0);
      return {
        paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        lcp: window.lastPaint,
        document: performance.getEntriesByType('navigation')[0].encodedBodySize,
        content: performance.getEntriesByName('content')[0].startTime,
        visible: performance.getEntriesByName('visible-images')[0].startTime,
        images: bytes('.png') + bytes('.webp'),
        code: bytes('.js') + bytes('.css'),
      };
    });
    assert.deepEqual(errors, []);
    assert.equal(new URL(page.url()).pathname, signedIn ? '/clothes' : '/');
    assert.ok(result.images > 0);
    return { ...result, calls: requests.length };
  } finally {
    await page.close();
  }
}

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  console.log(`Chrome ${browser.version()}, ${samples} cold loads, 390x844, ${latency}ms per simulated API request, ${mbps ? mbps + ' Mbps' : 'localhost'}`);
  for (const [path, signedIn] of [['/', false], ['/', true], ['/clothes', true]]) {
    const rows = [];
    for (let i = 0; i < samples; i++) rows.push(await run(path, signedIn));
    const median = name => Math.round(rows.map(row => row[name]).sort((a, b) => a - b)[Math.floor(samples / 2)]);
    console.log(path, signedIn ? 'member' : 'guest', {
      firstContentfulPaintMs: median('paint'), largestContentfulPaintMs: median('lcp'),
      contentFrameMs: median('content'), visibleImagesReadyMs: median('visible'), apiCalls: median('calls'),
      imageBytes: median('images'), documentAndCodeBytes: median('code') + median('document'),
    });
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
