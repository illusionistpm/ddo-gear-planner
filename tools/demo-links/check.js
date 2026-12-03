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

const ROOT = path.resolve(__dirname, '../..');
const readRepoFile = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

/**
 * The app's own rules for which query keys are build data, read from build/build-param-keys.ts (and the
 * item-bonus kinds from gear/item-bonus.ts) rather than copied here, so a new key there is known here too.
 * Each read must find something: a refactor that moves them fails loudly instead of letting keys through.
 */
function appKeyRules() {
  const keysFile = 'site/src/app/build/build-param-keys.ts';
  const keysSource = readRepoFile(keysFile);
  const fixed = [...keysSource.matchAll(/^export const \w+_KEY = '([^']+)';/gm)].map(match => match[1]);
  const prefixes = [...keysSource.matchAll(/^export const \w+_KEY_PREFIX = '([^']+)';/gm)].map(match => match[1]);
  const bonusFile = 'site/src/app/gear/item-bonus.ts';
  const kindsMatch = /export const ITEM_BONUS_KINDS = \[([^\]]*)\]/.exec(readRepoFile(bonusFile));
  const bonusKinds = kindsMatch ? [...kindsMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]) : [];
  for (const [what, found, file] of [['fixed keys', fixed, keysFile], ['key prefixes', prefixes, keysFile],
    ['item bonus kinds', bonusKinds, bonusFile]]) {
    if (!found.length) {
      throw new Error(`check.js found no ${what} in ${file}; update appKeyRules() to match it`);
    }
  }
  // The slots, as GearDbService builds them: data's 'Ring' is Ring1, Ring2 copies it, Offhand adds the weapons.
  const slots = new Set(JSON.parse(readRepoFile('data/items.json')).map(item => item.slot === 'Ring' ? 'Ring1' : item.slot));
  slots.add('Ring2').add('Offhand');
  return {
    slots,
    // 'b' is the encoded build itself, which the codec reads before any of these.
    isOtherBuildKey: key => key === 'b' || fixed.includes(key) || prefixes.some(prefix => key.startsWith(prefix))
      || bonusKinds.some(kind => key.startsWith(`${kind}_`)),
  };
}

const KEY_RULES = appKeyRules();
const FILIGREES = new Set(Object.keys(JSON.parse(readRepoFile('data/filigree.json')).filigrees));

/**
 * What a link's legacy build params ask for: the item names in its slot keys, the problems it carries
 * that the app would drop without a word (a key the app doesn't know, a filigree not in data/), and the
 * names to look for on the page.
 */
function inspectLink(link) {
  const query = new URL(link, 'http://x').searchParams;
  const items = [];
  const problems = [];
  for (const [key, value] of query) {
    if (KEY_RULES.slots.has(key)) {
      items.push(value);
    } else if (key === 'filigree') {
      problems.push(...filigreeProblems(value));
    } else if (!KEY_RULES.isOtherBuildKey(key)) {
      problems.push(`unknown query key '${key}' (not a slot or a key in build/build-param-keys.ts)`);
    }
  }
  return { items, problems };
}

/** A `filigree` param's problems: not the JSON planner/filigree-params.ts reads, or names not in data/filigree.json. */
function filigreeProblems(raw) {
  let param;
  try {
    param = JSON.parse(raw);
  } catch {
    return ['filigree is not JSON'];
  }
  if (!param || typeof param !== 'object' || Array.isArray(param)) {
    return ['filigree is not a JSON object'];
  }
  const names = ['w', 'a'].flatMap(host => Array.isArray(param[host]) ? param[host] : [])
    .map(slot => Array.isArray(slot) ? slot[0] : undefined);
  return names.filter(name => !FILIGREES.has(name)).map(name => `filigree ${JSON.stringify(name)} not in data/filigree.json`);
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
    const { items, problems } = inspectLink(link);
    const missing = items.filter(name => !html.includes(name.replace(/&/g, '&amp;').replace(/'/g, '&#39;'))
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
    for (const problem of problems) {
      failed = true;
      console.log(`   DROPPED BY THE APP: ${problem}`);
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
