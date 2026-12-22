import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server.js';
import { createServer } from 'vite';

// The only page rendered at build time is public. All deep links use the
// empty app shell, so an account page never flashes the marketing page.
export async function prerenderHome(dir, apiBase) {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { default: LandingPage } = await vite.ssrLoadModule('/src/LandingPage.jsx');
    const markup = renderToString(createElement(StaticRouter, { location: '/' },
      createElement(Suspense, null, createElement(LandingPage))));
    const index = join(dir, 'index.html');
    const shell = await readFile(index, 'utf8');
    await writeFile(join(dir, 'app.html'), shell);
    let home = shell.replace('<div id="root"></div>', () => `<div id="root">${markup}</div>`);
    const status = `${apiBase.replace(/\/$/, '')}/api/auth/status?include=inventory`;
    const preload = renderToString(createElement('link', {
      rel: 'preload', as: 'fetch', href: status, crossOrigin: 'use-credentials',
    }));
    home = home.replace('</title>', () => `</title>\n    ${preload}`);
    // Let the browser paint the landing page with the first HTML response.
    for (const [link, href] of shell.matchAll(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/g)) {
      const css = await readFile(join(dir, href), 'utf8');
      home = home.replace(link, () => `<style>${css}</style>`);
    }
    await writeFile(index, home);
  } finally {
    await vite.close();
  }
}
