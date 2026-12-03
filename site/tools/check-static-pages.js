#!/usr/bin/env node
/**
 * Checks the static pages beside the app (src/about.html, src/whats-new.html)
 * for the two things that can silently go wrong in them:
 *
 * - about.html carries the icon credits the licences require. Every author in
 *   src/app/slot-icon/slot-icon-paths.ts must be named there, so a new icon
 *   can't ship uncredited.
 * - whats-new.html's dated entries feed the planner's "New since your last
 *   visit" card (WhatsNewService). A data-date it can't read is an entry
 *   nobody is ever shown.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const read = file => fs.readFileSync(path.join(SRC, file), 'utf8');
// Comments may show an example of the markup; only the page's own content counts.
const readPage = file => read(file).replace(/<!--[\s\S]*?-->/g, '');
const problems = [];

const about = readPage('about.html');
const authors = new Set([...read('app/slot-icon/slot-icon-paths.ts').matchAll(/author:\s*'([^']+)'/g)].map(m => m[1]));
const credited = (about.match(/class="icon-authors">([^<]*)</) ?? [])[1] ?? '';
for (const author of authors) {
  if (!credited.includes(author)) {
    problems.push(`about.html: slot icon author "${author}" isn't credited in .icon-authors`);
  }
}

const whatsNew = readPage('whats-new.html');
for (const [, date] of whatsNew.matchAll(/data-date="([^"]*)"/g)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    problems.push(`whats-new.html: data-date="${date}" isn't a YYYY-MM-DD date`);
  }
}

if (problems.length) {
  problems.forEach(problem => console.error('  ' + problem));
  process.exit(1);
}
console.log('Static pages: icon credits and What\'s new dates check out.');
