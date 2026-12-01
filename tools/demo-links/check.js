#!/usr/bin/env node
/*
 * Checks the demo links for a PR description before they're posted: opens each
 * in a fresh browser context (empty localStorage, as a reviewer arrives), waits
 * for the app, and reports where it landed, which build items made it into the
 * build, and any page errors, with a screenshot of each. See README.md.
 *
 *   node tools/demo-links/check.js --serve site/dist/site/browser [--out dir] 'path?query#fragment' ...
 *   node tools/demo-links/check.js --base https://example.test 'path?query#fragment' ...
 *
 * Each link is a path relative to the site root ('/?Helm=...#crafting'); a full
 * URL is checked as given. Exits non-zero when a link drops an item or errors.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const option = name => {
  const i = args.indexOf(name);
  return i === -1 ? null : args.splice(i, 2)[1];
};
const serveDir = option('--serve');
let base = option('--base');
const out = option('--out') ?? path.join(process.cwd(), 'demo-link-shots');
const links = args;
if (!links.length || (!serveDir && !base)) {
  console.error('usage: check.js (--serve <built site dir> | --base <url>) [--out <dir>] <link>...');
  process.exit(2);
}

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

/** The built site with netlify.toml's SPA fallback; /api/ answers 404, as nothing behind it runs here. */
function serve(root) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath.startsWith('/api/')) {
      res.writeHead(404);
      res.end('{}');
      return;
    }
    let file = path.join(root, urlPath);
    if (!file.startsWith(path.resolve(root)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(root, 'index.html');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, () => resolve(server)));
}

/** The item names a link's legacy build params ask for: every key but the non-slot ones. */
function requestedItems(link) {
  const query = new URL(link, 'http://x').searchParams;
  const notItems = new Set(['tracked', 'nongear', 'b']);
  return [...query].filter(([key]) => !notItems.has(key) && !/^(craft_|ml_)/.test(key)).map(([, value]) => value);
}

(async () => {
  const server = serveDir ? await serve(path.resolve(serveDir)) : null;
  base ??= `http://localhost:${server.address().port}`;
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let failed = false;
  for (const [i, link] of links.entries()) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = new URL(link, base).toString();
    await page.goto(url);
    await page.waitForSelector('app-equipment-slot-card, app-shopping-list, app-start-flow', { timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    const html = await page.content();
    const missing = requestedItems(link).filter(name => !html.includes(name.replace(/&/g, '&amp;').replace(/'/g, '&#39;'))
      && !html.includes(name));
    const shot = path.join(out, `${String(i + 1).padStart(2, '0')}.png`);
    await page.screenshot({ path: shot });
    const landed = new URL(page.url());
    console.log(`${i + 1}. ${link.slice(0, 100)}${link.length > 100 ? '…' : ''}`);
    console.log(`   landed on ${landed.pathname}${landed.hash}  screenshot ${shot}`);
    if (missing.length) {
      failed = true;
      console.log(`   NOT IN THE BUILD (misspelled, or not in data/?): ${missing.join(', ')}`);
    }
    for (const error of errors) {
      failed = true;
      console.log(`   page error: ${error}`);
    }
    await context.close();
  }
  await browser.close();
  server?.close();
  process.exit(failed ? 1 : 0);
})();
