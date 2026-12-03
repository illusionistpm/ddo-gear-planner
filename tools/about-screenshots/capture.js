#!/usr/bin/env node
/**
 * Captures the screenshots on the About page (site/src/about.html) and in the README into
 * site/src/screenshots/, in dark mode: WebP for the site, plus PNG copies in screenshots/forum/
 * for forum posts, whose image proxies don't all take WebP.
 *
 * Against a local production build, served with a fallback to index.html (the app's routes,
 * such as /start, are not files):
 *
 *   cd site && npm run build
 *   python3 ../tools/about-screenshots/spa_server.py dist/site/browser 8766 &
 *   node ../tools/about-screenshots/capture.js [base URL, default http://localhost:8766]
 *
 * Needs Playwright (require('playwright')), `npm install` in this folder (for the Roboto font),
 * and Python 3 with Pillow for the WebP conversion.
 *
 * Nothing here signs in or talks to the real API. The pictures show a signed-in player by seeding
 * the Auth0 SDK's localStorage cache with a made-up session, and every api.ddo-gear-planner.com
 * call - saved builds, shopping progress, a group list's WebSocket - is answered from fixtures
 * below. That keeps the pictures the same from run to run, writes nothing to production and needs
 * no password. The names in the fixtures are made up; keep them that way.
 *
 * The showcase build is made by the app itself, the way a player would: guided setup for an
 * endgame melee build, the top suggestion in every slot, Mythic and Reaper bonuses and filigrees
 * on the weapon, then Auto fill for the crafting slots still empty. So it follows the game data,
 * and a data change can change the pictures.
 *
 * The page gets Roboto, which the app's font stack names, rather than whatever sans-serif the
 * machine falls back to: on a machine without Segoe UI, San Francisco or Roboto that can be a font
 * whose small caps come out mixed-size ("OffHAnd") in the slot labels, which players never see.
 * Look at every image before committing: a change to the planner's layout can leave a picker or
 * drawer out of frame.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:8766';
const DEST = path.join(__dirname, '..', '..', 'site', 'src', 'screenshots');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'about-screenshots-'));
const FONT_DIR = path.join(path.dirname(require.resolve('@fontsource/roboto/package.json')), 'files');
// The app's stack starts with -apple-system and BlinkMacSystemFont, which Chromium resolves to the machine's own
// UI font before any font the page defines - so the page is given Roboto outright, ahead of that stack.
const FONT_FACES = [400, 500, 600, 700, 800].flatMap(weight => ['normal', 'italic'].map(style =>
  `@font-face { font-family: 'About Screenshots Roboto'; font-weight: ${weight}; font-style: ${style};`
  + ` src: url(/__about-screenshots-fonts/roboto-latin-${weight}-${style}.woff2) format('woff2'); }`)).join('\n')
  + "\nbody { font-family: 'About Screenshots Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial,"
  + ' sans-serif !important; }\n';

// site/src/environments/environment.prod.ts
const API = 'https://api.ddo-gear-planner.com';
const AUTH0_DOMAIN = 'login.ddo-gear-planner.com';
const AUTH0_CLIENT_ID = 'z8gndwHy0oBD2PUYI8I8ZzNukq7xUFTO';

const PLAYER = 'Aelric';
const SAVED = { id: 'b1', shortId: 'aB3xY9', name: 'Kensei Fighter', slug: 'kensei-fighter' };
const FRIEND = { id: 'b7', shortId: 'eF5gH7', name: 'Raid Bard', character: 'Bryn' };
const GROUP = { shortId: 'g1Kx8P', token: 'demo-token', name: 'Saturday raid night' };
// Newest first, as /start lists them.
const OTHER_BUILDS = [
  { id: 'b2', shortId: 'cD4zW1', name: 'Reaper Wizard', summary: { weapon: 'Legendary Kinesis', minLevel: 32, maxLevel: 34 } },
  { id: 'b3', shortId: 'hJ6kL2', name: 'Healer Cleric', summary: { weapon: 'Legendary Tome of the Heavens', minLevel: 30, maxLevel: 34 } },
  { id: 'b4', shortId: 'mN7pQ3', name: 'Leveling Paladin 1-20', summary: { minLevel: 1, maxLevel: 20 } },
  { id: 'b5', shortId: 'rS8tU4', name: 'Raid Bard', summary: { weapon: 'Legendary Rapier of the Light', minLevel: 32, maxLevel: 34 } },
  { id: 'b6', shortId: 'vW9xY5', name: 'Trapping Rogue', summary: { minLevel: 20, maxLevel: 30 } }
];

/** Per-context setup: storage, fonts, and the API and Auth0 stand-ins. */
async function newContext(browser, { signedIn = false, mobile = false, viewport, storage = {}, fixtures = null } = {}) {
  const ctx = await browser.newContext({
    viewport: viewport || (mobile ? { width: 390, height: 844 } : { width: 1600, height: 1000 }),
    ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    colorScheme: 'dark'
  });
  if (signedIn) {
    for (const name of [`auth0.${AUTH0_CLIENT_ID}.is.authenticated`, `_legacy_auth0.${AUTH0_CLIENT_ID}.is.authenticated`]) {
      await ctx.addCookies([{ name, value: 'true', url: BASE }]);
    }
  }
  await ctx.addInitScript(({ fontFaces, storage, signedIn, clientId, audience, player }) => {
    // Once per tab, so a reload or the app's own navigation keeps what the scene changed.
    if (!sessionStorage.getItem('about-screenshots')) {
      sessionStorage.setItem('about-screenshots', '1');
      localStorage.clear();
      localStorage.setItem('ddo-gear-planner-theme', 'dark');
      localStorage.setItem('ddo-planner-onboarding-state-v1', JSON.stringify({ completed: true, dismissed: true }));
      localStorage.setItem('ddo-gear-planner-open-planner-directly', '1');
      // Mythic, Reaper and Masterworks curse rows on gear, and their goals.
      localStorage.setItem('ddo-gear-planner-item-bonus-kinds', 'mythic,reaper,curse');
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
      if (signedIn) {
        // @auth0/auth0-spa-js's localstorage cache: an ID token for the user, an access token for the API.
        // The SDK reads both from here and never checks the signature, so nothing goes to Auth0.
        const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
        const now = Math.floor(Date.now() / 1000);
        const header = { alg: 'RS256', typ: 'JWT' };
        const claims = { iss: `https://${'login.ddo-gear-planner.com'}/`, aud: clientId, sub: 'auth0|screenshots', name: player,
          nickname: player.toLowerCase(), email: 'player@example.com', email_verified: true, iat: now, exp: now + 86400 };
        const idToken = `${b64(header)}.${b64(claims)}.sig`;
        const user = { sub: claims.sub, name: claims.name, nickname: claims.nickname, email: claims.email, email_verified: true };
        const decodedToken = { encoded: { header: b64(header), payload: b64(claims), signature: 'sig' }, header,
          claims: { ...claims, __raw: idToken }, user };
        localStorage.setItem(`@@auth0spajs@@::${clientId}::@@user@@`, JSON.stringify({ id_token: idToken, decodedToken }));
        for (const scope of ['openid profile email offline_access', 'openid profile email']) {
          localStorage.setItem(`@@auth0spajs@@::${clientId}::${audience}::${scope}`, JSON.stringify({
            body: { client_id: clientId, access_token: 'screenshots', refresh_token: 'screenshots', scope, audience,
              expires_in: 86400, token_type: 'Bearer', id_token: idToken, decodedToken },
            expiresAt: now + 86400
          }));
        }
      }
    }
    const kill = document.createElement('style');
    kill.textContent = fontFaces
      + '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(kill));
  }, { fontFaces: FONT_FACES, storage, signedIn, clientId: AUTH0_CLIENT_ID, audience: API, player: PLAYER });
  await ctx.route('**/__about-screenshots-fonts/*', route => route.fulfill({
    path: path.join(FONT_DIR, path.basename(new URL(route.request().url()).pathname)),
    contentType: 'font/woff2'
  }));
  // No news card in the pictures, and no analytics.
  await ctx.route('**/whats-new.html', r => r.abort());
  await ctx.route(/googletagmanager|google-analytics/, r => r.abort());
  await ctx.route(`https://${AUTH0_DOMAIN}/**`, r => r.abort());
  await ctx.route(`${API}/**`, route => answerApi(route, fixtures));
  if (fixtures) {
    await ctx.routeWebSocket(new RegExp(`/api/groups/${GROUP.shortId}/live`), ws => {
      ws.onMessage(message => { if (message === 'ping') ws.send('pong'); });
      ws.send(JSON.stringify({ kind: 'group', ...groupList(fixtures) }));
    });
  }
  return ctx;
}

function savedBuilds(fixtures) {
  const at = i => new Date(Date.UTC(2026, 11, 2, 12) - i * 86400000 * 3).toISOString();
  const mine = { ...SAVED, summary: fixtures ? fixtures.summary : null };
  return [mine, ...OTHER_BUILDS].map(({ id, shortId, name, summary }, i) =>
    ({ id, shortId, name, summary: summary || null, createdAt: '2026-09-15T12:00:00Z', updatedAt: at(i) }));
}

function groupList(f) {
  const version = '2026-12-02T20:00:00Z';
  return {
    name: GROUP.name, picks: {}, order: null, version,
    members: [
      { buildId: SAVED.id, characterName: PLAYER,
        list: { name: SAVED.name, blob: f.blob, needed: f.keys.filter((_, i) => i % 3 !== 0), route: {}, order: null, version } },
      { buildId: FRIEND.id, characterName: FRIEND.character,
        list: { name: FRIEND.name, blob: f.friendBlob, needed: f.friendKeys.filter((_, i) => i % 2 === 0), route: {}, order: null, version } }
    ]
  };
}

function answerApi(route, f) {
  const req = route.request();
  const { pathname } = new URL(req.url());
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body),
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (req.method() === 'OPTIONS') return json({});
  if (pathname === '/api/users/me') return json({ id: 'u1', email: 'player@example.com', displayName: PLAYER, buildCount: 6 });
  if (pathname === '/api/builds/mine') return json(savedBuilds(f));
  if (pathname === '/api/groups/mine') {
    return json(f ? [{ shortId: GROUP.shortId, name: GROUP.name, inviteToken: GROUP.token, isHost: true, buildCount: 2,
      yourBuildIds: [SAVED.id], characterNames: [PLAYER, FRIEND.character], updatedAt: '2026-12-02T20:00:00Z' }] : []);
  }
  if (f && pathname === `/api/build/${SAVED.shortId}`) return json({ name: SAVED.name, blob: f.blob });
  if (f && pathname === `/api/build/${FRIEND.shortId}`) return json({ name: FRIEND.name, blob: f.friendBlob });
  if (f && pathname === `/api/builds/${SAVED.id}/progress`) {
    // About a third ticked off: what a player partway through farming sees. A save gets the same back,
    // as the worker answers a PUT with the progress it now holds.
    return json({ entries: Object.fromEntries(f.keys.filter((_, i) => i % 3 === 0).map(k => [k, 1])),
      picks: {}, needed: null, route: {}, order: null, updatedAt: '2026-12-02T20:00:00Z' });
  }
  if (f && pathname === `/api/groups/${GROUP.shortId}/me`) return json({ isHost: true, yourBuildIds: [SAVED.id] });
  if (pathname === '/api/shortlinks') return json({ shortId: 'Zz12ab' });
  return json({ error: 'not in the screenshot fixtures' }, 404);
}

async function settle(page) {
  await page.waitForTimeout(800);
  await page.evaluate(() => document.fonts.ready);
}

async function dismissCallouts(page) {
  for (const label of ['Got it', 'Not now']) {
    const button = page.locator(`button:text-is("${label}")`);
    if (await button.count()) await button.first().click();
  }
}

/** The build every planner picture shows, made in the app as a player would make it. */
async function makeShowcase(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(BASE + '/start');
  await page.click('.start-guided');
  await page.click('.start-role-melee');
  while (await page.locator('.start-next').count()) {
    const heading = await page.locator('.start-step h2').first().textContent();
    if (/trance/i.test(heading)) await page.click('.start-trance-universal');
    await page.click('.start-next');
    await page.waitForTimeout(300);
  }
  await page.click('.start-plan');
  await page.waitForSelector('app-equipment-slot-card');
  await page.waitForTimeout(2500);
  await dismissCallouts(page);

  const cards = page.locator('app-equipment-slot-card');
  for (let i = 0; i < await cards.count(); i++) {
    const label = (await cards.nth(i).locator('.slot-select-button').first().textContent()).trim();
    if (/offhand|quiver/i.test(label)) continue;
    await cards.nth(i).locator('.slot-select-button').first().click();
    await page.waitForSelector('.suggestion-drawer');
    await page.waitForTimeout(1000);
    await page.locator('.suggestion-drawer button:text-is("Equip")').first().click();
    await page.waitForTimeout(600);
    if (await page.locator('.suggestion-drawer').count()) await page.keyboard.press('Escape');
  }
  await dismissCallouts(page);

  const weapon = cards.first();
  await pickCraftingOption(page, weapon, 'Mythic', { highest: true });
  await pickCraftingOption(page, weapon, 'Reaper');
  await pickFiligrees(page, weapon, 4);

  await page.click('.equipment-view-switch button:text-is("Crafting slots")');
  await page.waitForTimeout(1000);
  if (await page.locator('.crafting-auto-fill').isEnabled()) {
    await page.click('.crafting-auto-fill');
    await page.waitForTimeout(1500);
  }
  await page.click('.equipment-view-switch button:text-is("Items")');
  await page.waitForTimeout(800);

  const blob = new URL(page.url()).searchParams.get('b');
  if (!blob) throw new Error('the showcase build has no ?b= in its URL');
  const items = await page.locator('app-equipment-slot-card .slot-item-name, app-equipment-slot-card .item-name').allTextContents();
  const keys = await shoppingKeys(page);
  const weaponName = keys.find(k => k.startsWith('g|Weapon|'))?.split('|')[2];
  await ctx.close();
  return { blob, keys, items, summary: { weapon: weaponName, minLevel: 32, maxLevel: 34 } };
}

/** A second build for the group list: a fixed one, so the group has two different lists. */
async function makeFriendBuild(browser) {
  const p = new URLSearchParams();
  for (const [k, v] of [
    ['Weapon', 'Acera, the Dissolution of All'],
    ['Ring1', 'Black Pearl Ring'], ['Helm', 'Explorer of the Depths'], ['Goggles', 'Legendary Amethyst Loupe'],
    ['Bracers', 'Adamantine Bracers'], ['Armor', 'Chainmail of the First Snow'], ['Belt', 'Direwolf Belt'],
    ['tracked', 'Constitution'], ['tracked', 'Physical Sheltering'], ['tracked', 'Armor Class'],
    ['craft_0_slot', 'Ring1'], ['craft_0_system', 'Blue Augment Slot'], ['craft_0_selected', 'Sapphire of Healing Amplification +50'],
    ['craft_1_slot', 'Ring1'], ['craft_1_system', 'Yellow Augment Slot'], ['craft_1_selected', 'Crystallized Drop of Tea']
  ]) p.append(k, v);
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(BASE + '/?' + p.toString());
  await page.waitForSelector('app-equipment-slot-card');
  await page.waitForFunction(() => new URL(location.href).searchParams.has('b'));
  const blob = new URL(page.url()).searchParams.get('b');
  const keys = await shoppingKeys(page);
  await ctx.close();
  return { friendBlob: blob, friendKeys: keys };
}

/** Every shopping-list entry key of the build on screen, read back by ticking them all. */
async function shoppingKeys(page) {
  await page.locator('.shopping-list-open').first().click();
  await page.waitForSelector('.shopping-section, .shopping-ownership-dismiss');
  const dismiss = page.locator('.shopping-ownership-dismiss');
  if (await dismiss.count()) await dismiss.first().click();
  await page.waitForSelector('.shopping-section');
  const checks = page.locator('.shopping-check[aria-checked="false"]');
  for (let guard = 0; guard < 200 && await checks.count(); guard++) {
    await checks.first().click();
  }
  const stored = await page.evaluate(() => localStorage.getItem('ddo-gear-planner-shopping-progress'));
  const scopes = JSON.parse(stored || '{}').scopes || {};
  const keys = Object.values(scopes).flatMap(scope => Object.keys(scope.entries || {}));
  if (!keys.length) throw new Error('read no shopping-list keys');
  return keys;
}

/** Picks an option for the labelled row: the first real one, or with highest set, the last (the strongest). */
async function pickCraftingOption(page, card, rowLabel, { highest = false } = {}) {
  // The picker in the row whose label is exactly rowLabel, found in the page as the row has no class of its own.
  const marked = await card.evaluate((el, label) => {
    const labelCell = [...el.querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent.trim() === label);
    let row = labelCell;
    while (row && row !== el && !row.querySelector('.crafting-picker-toggle')) row = row.parentElement;
    const toggle = row && row !== el ? row.querySelector('.crafting-picker-toggle') : null;
    if (toggle) toggle.setAttribute('data-screenshot-pick', label);
    return !!toggle;
  }, rowLabel);
  if (!marked) throw new Error(`no ${rowLabel} picker on the weapon`);
  await page.locator(`[data-screenshot-pick="${rowLabel}"]`).click();
  await page.waitForSelector('.crafting-picker-container .crafting-picker-entry');
  const entries = page.locator('.crafting-picker-container .crafting-picker-entry');
  const options = entries.filter({ hasNotText: /^\s*(Empty|None)\b/ });
  await (highest ? options.last() : options.first()).click();
  await page.waitForTimeout(400);
  if (await page.locator('.crafting-picker-container').count()) await page.keyboard.press('Escape');
}

async function pickFiligrees(page, card, count) {
  const toggle = card.locator('.filigree-slots-toggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const chosen = new Set();
  for (let slot = 0; slot < count; slot++) {
    await card.locator('.filigree-slot-pick').nth(slot).click();
    await page.waitForSelector('.filigree-picker');
    await page.locator('.filigree-picker button:text-is("By bonus")').click();
    await page.waitForTimeout(300);
    // The first filigree not already picked that raises one of the build's goals, as a player would pick;
    // once those run out, the first other one the picker offers (it hides the ones that don't help).
    let picked = false;
    for (const entries of [
      page.locator('.filigree-picker-group .filigree-picker-entry').filter({ has: page.locator('.filigree-picker-entry-name.BetterThanBest') }),
      page.locator('.filigree-picker-group .filigree-picker-entry').filter({ hasNot: page.locator('.filigree-picker-entry-note') })
    ]) {
      const names = (await entries.locator('.filigree-picker-entry-name').allTextContents()).map(t => t.trim());
      const index = names.findIndex(name => !chosen.has(name));
      if (index < 0) continue;
      chosen.add(names[index]);
      await entries.nth(index).click();
      picked = true;
      break;
    }
    if (!picked) throw new Error('no filigree left to pick');
    await page.waitForTimeout(300);
  }
}

async function shoot(page, name) {
  await settle(page);
  // Fail rather than ship pictures in the wrong font.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'app-root h1, app-root h2, app-root h3, app-root strong, .slot-name' });
  if (nodeId) {
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    const used = fonts.map(f => f.familyName).join(', ');
    // No fonts at all is an element with no text drawn (hidden in this view), not a wrong font.
    if (used && !/Roboto/.test(used)) throw new Error(`${name}: the page renders in ${used}, not Roboto`);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log('shot', name);
}

/** A scene on the saved showcase build, signed in, with some of its gear owned. */
async function plannerScene(browser, f, name, steps, options = {}) {
  const owned = f.keys.filter(k => k.startsWith('g|')).slice(0, 3).map(k => k.split('|')[2]);
  const storage = {
    'ddo-user-gear': JSON.stringify(owned.map(itemName =>
      ({ itemName, locations: [{ character: PLAYER, location: 'Inventory', tab: '1' }] }))),
    'ddo-user-gear-import': JSON.stringify({ fileName: 'TroveExport.csv', items: 214, augments: 37, loadedAt: '2026-12-02T19:00:00Z' }),
    ...options.storage
  };
  const ctx = await newContext(browser, { signedIn: true, fixtures: f, storage, mobile: options.mobile, viewport: options.viewport });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/build/${SAVED.shortId}/${SAVED.slug}${options.hash || ''}`);
  await page.waitForSelector('app-equipment-slot-card');
  await page.waitForTimeout(2500);
  await dismissCallouts(page);
  await steps(page);
  await shoot(page, name);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const f = { ...await makeShowcase(browser), ...await makeFriendBuild(browser) };

  await plannerScene(browser, f, 'planner', async () => {});
  await plannerScene(browser, f, 'suggestions', async page => {
    await page.locator('app-equipment-slot-card').filter({ hasText: 'Cloak' }).locator('.slot-select-button').first().click();
    await page.waitForSelector('.suggestion-drawer');
    await page.waitForTimeout(1500);
  });
  await plannerScene(browser, f, 'filigree', async page => {
    // The weapon's four unlocked slots are filled: the last one's picker open, to show what else fits.
    await pickFiligreesOpenOnly(page);
  });
  await plannerScene(browser, f, 'crafting-slots', async page => {
    await page.click('.equipment-view-switch button:text-is("Crafting slots")');
    await page.waitForTimeout(1000);
  });
  await plannerScene(browser, f, 'shopping-list', async page => {
    await page.locator('.shopping-list-open').first().click();
    // In a group, the button asks which list first: this build's.
    const thisBuild = page.locator('.shopping-list-menu-item:has-text("This build")');
    await page.waitForTimeout(500);
    if (await thisBuild.count()) await thisBuild.first().click();
    await page.waitForSelector('.shopping-section, .shopping-ownership-dismiss');
    const dismiss = page.locator('.shopping-ownership-dismiss');
    if (await dismiss.count()) await dismiss.first().click();
    await page.waitForSelector('.shopping-section');
  });
  await plannerScene(browser, f, 'mobile', async () => {}, { mobile: true });

  // /start, signed in: the saved builds. Shorter, as the page is.
  {
    const ctx = await newContext(browser, { signedIn: true, fixtures: f, viewport: { width: 1600, height: 640 } });
    const page = await ctx.newPage();
    await page.goto(BASE + '/start');
    await page.waitForSelector('.start-build-list');
    await shoot(page, 'start');
    await ctx.close();
  }

  // A group's shared list: two players' builds, live.
  {
    const ctx = await newContext(browser, { signedIn: true, fixtures: f });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/list/${GROUP.shortId}#t=${GROUP.token}`);
    await page.waitForSelector('.shopping-section');
    await page.waitForTimeout(1500);
    await shoot(page, 'group-list');
    await ctx.close();
  }

  await browser.close();
  // PNG from Playwright, then WebP at about a third of the size, text still sharp. The PNGs are
  // kept as well, for forums whose image proxy won't take WebP.
  execFileSync('python3', ['-I', '-c', `
import os, shutil, sys
from PIL import Image
src, dest = sys.argv[1], sys.argv[2]
os.makedirs(os.path.join(dest, 'forum'), exist_ok=True)
for name in sorted(os.listdir(src)):
    Image.open(os.path.join(src, name)).save(os.path.join(dest, name[:-4] + '.webp'), 'WEBP', quality=88, method=6)
    Image.open(os.path.join(src, name)).convert('RGB').save(os.path.join(dest, 'forum', name), 'PNG', optimize=True)
    print('wrote', name[:-4] + '.webp and forum/' + name)
`, out, DEST], { stdio: 'inherit' });
})().catch(error => {
  console.error(error);
  process.exit(1);
});

/** On the showcase build, which already has its filigrees: open the picker on the weapon's last filled slot. */
async function pickFiligreesOpenOnly(page) {
  const card = page.locator('app-equipment-slot-card').first();
  const toggle = card.locator('.filigree-slots-toggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.waitForTimeout(300);
  const slots = card.locator('.filigree-slot-pick');
  const next = 3;
  await slots.nth(next).evaluate(el => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => document.querySelectorAll('*').forEach(el => {
    if (el.scrollTop > 0) el.scrollTop -= 330;
  }));
  await page.waitForTimeout(300);
  await slots.nth(next).click();
  await page.waitForSelector('.filigree-picker');
  await page.locator('.filigree-picker button:text-is("By bonus")').click();
}
