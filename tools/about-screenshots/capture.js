#!/usr/bin/env node
/**
 * Captures the screenshots on the About page (site/src/about.html) into
 * site/src/screenshots/, as WebP, in dark mode at 1600x1000.
 *
 * Against a local production build:
 *
 *   cd site && npm run build
 *   (cd dist/site/browser && python3 -m http.server 8766) &
 *   node ../tools/about-screenshots/capture.js [base URL, default http://localhost:8766]
 *
 * Needs Playwright (require('playwright')), `npm install` in this folder (for
 * the Roboto font), and Python 3 with Pillow for the WebP conversion.
 *
 * The page gets Roboto, which the app's font stack names, rather than whatever
 * sans-serif the machine falls back to: on a machine without Segoe UI, San
 * Francisco or Roboto that can be a font whose small caps come out mixed-size
 * ("OffHAnd") in the slot labels, which players never see. Look at every image before committing: a change to the
 * planner's layout can leave a picker or drawer out of frame.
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
// tools/visual-diff/capture.py's SHOPPING_BUILD, with a weapon so there are filigree slots.
const p = new URLSearchParams();
for (const [k, v] of [
  ['Weapon', 'Acera, the Dissolution of All'],
  ['Ring1', 'Black Pearl Ring'], ['Helm', 'Explorer of the Depths'], ['Goggles', 'Legendary Amethyst Loupe'],
  ['Bracers', 'Adamantine Bracers'], ['Armor', 'Chainmail of the First Snow'], ['Belt', 'Direwolf Belt'],
  ['tracked', 'Constitution'], ['tracked', 'Physical Sheltering'], ['tracked', 'Armor Class'], ['tracked', 'Fortification'],
  ['tracked', 'Wisdom'], ['tracked', 'Doublestrike'], ['tracked', 'Eversight'],
  ['craft_0_slot', 'Ring1'], ['craft_0_system', 'Blue Augment Slot'], ['craft_0_selected', 'Sapphire of Healing Amplification +50'],
  ['craft_1_slot', 'Ring1'], ['craft_1_system', 'Yellow Augment Slot'], ['craft_1_selected', 'Crystallized Drop of Tea'],
  ['craft_2_slot', 'Belt'], ['craft_2_system', 'Green Augment Slot'], ['craft_2_selected', 'Emerald of Arcane Empowerment'],
  ['craft_3_slot', 'Bracers'], ['craft_3_system', 'Green Augment Slot'], ['craft_3_selected', 'Emerald of Arcane Empowerment'],
]) p.append(k, v);
const BUILD = '/?' + p.toString();

async function scene(browser, name, steps) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, colorScheme: 'dark' });
  await ctx.addInitScript(fontFaces => {
    localStorage.clear();
    localStorage.setItem('ddo-gear-planner-theme', 'dark');
    localStorage.setItem('ddo-planner-onboarding-state-v1', JSON.stringify({ completed: true, dismissed: true }));
    localStorage.setItem('ddo-gear-planner-open-planner-directly', '1');
    const kill = document.createElement('style');
    kill.textContent = fontFaces
      + '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(kill));
  }, FONT_FACES);
  await ctx.route('**/__about-screenshots-fonts/*', route => route.fulfill({
    path: path.join(FONT_DIR, path.basename(new URL(route.request().url()).pathname)),
    contentType: 'font/woff2'
  }));
  // No news card in the pictures.
  await ctx.route('**/whats-new.html', r => r.abort());
  const page = await ctx.newPage();
  await page.goto(BASE + BUILD);
  await page.waitForSelector('app-equipment-slot-card');
  await page.waitForTimeout(2500);
  await steps(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => document.fonts.ready);
  // Fail rather than ship pictures in the wrong font.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'app-root h1, app-root h2, app-root h3, app-root strong, .slot-name' });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  const used = fonts.map(f => f.familyName).join(', ');
  if (!/Roboto/.test(used)) {
    throw new Error(`${name}: the page renders in ${used || 'nothing'}, not Roboto`);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  await scene(browser, 'planner', async () => {});
  await scene(browser, 'suggestions', async page => {
    await page.locator('app-equipment-slot-card').filter({ hasText: 'Cloak' }).locator('.slot-select-button').first().click();
    await page.waitForTimeout(1500);
  });
  await scene(browser, 'filigree', async page => {
    const card = page.locator('app-equipment-slot-card').filter({ hasText: 'Acera' }).first();
    await card.locator('.filigree-slots-toggle').click();
    // Three different filigrees, from the picker's "By bonus" list.
    for (const [slot, pick] of [[0, 1], [1, 4], [2, 5]]) {
      await card.locator('.filigree-slot-pick').nth(slot).click();
      await page.waitForSelector('.filigree-picker');
      await page.waitForTimeout(300);
      await page.locator('.filigree-picker-group .filigree-picker-entry').nth(pick).click();
      await page.waitForTimeout(300);
    }
    // Slot 4 near the top of its panel, so the picker opens downward under the filled slots.
    await card.locator('.filigree-slot-pick').nth(3).evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => document.querySelectorAll('*').forEach(el => {
      if (el.scrollTop > 0) el.scrollTop -= 330;
    }));
    await page.waitForTimeout(300);
    await card.locator('.filigree-slot-pick').nth(3).click();
    await page.waitForSelector('.filigree-picker');
  });
  await scene(browser, 'shopping-list', async page => {
    await page.locator('.shopping-list-open').first().click();
    await page.waitForSelector('.shopping-section');
    const dismiss = page.locator('.shopping-ownership-dismiss');
    if (await dismiss.count()) await dismiss.first().click();
  });
  await browser.close();
  // PNG from Playwright, then WebP at about a third of the size, text still sharp.
  execFileSync('python3', ['-I', '-c', `
import os, sys
from PIL import Image
src, dest = sys.argv[1], sys.argv[2]
for name in sorted(os.listdir(src)):
    Image.open(os.path.join(src, name)).save(os.path.join(dest, name[:-4] + '.webp'), 'WEBP', quality=88, method=6)
    print('wrote', name[:-4] + '.webp')
`, out, DEST], { stdio: 'inherit' });
})();
