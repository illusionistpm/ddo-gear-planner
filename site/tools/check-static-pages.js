#!/usr/bin/env node
/**
 * Checks the static pages beside the app (src/about.html, src/whats-new.html)
 * for the two things that can silently go wrong in them, and all player-facing
 * copy for one more:
 *
 * - about.html carries the icon credits the licences require. Every author in
 *   src/app/slot-icon/slot-icon-paths.ts must be named there, so a new icon
 *   can't ship uncredited.
 * - whats-new.html's dated entries feed the planner's "New since your last
 *   visit" card (WhatsNewService). A data-date it can't read is an entry
 *   nobody is ever shown.
 * - Player-facing copy is in American spelling (color, gray, leveling,
 *   labeled, -ize). The code's comments and names are largely British, and copy
 *   written beside them picked it up. This reads the text players see - in the
 *   static pages and every component template, with alt, title, aria-label and
 *   placeholder values - and not markup, bindings or code.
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

// British spelling -> the American one, as whole words, any case.
const AMERICAN = {
  colour: 'color', coloured: 'colored', colours: 'colors', colourless: 'colorless', colouring: 'coloring',
  favour: 'favor', favourite: 'favorite', favourites: 'favorites', behaviour: 'behavior', armour: 'armor',
  grey: 'gray', greyed: 'grayed', centre: 'center', catalogue: 'catalog', licence: 'license', defence: 'defense',
  whilst: 'while', amongst: 'among',
  cancelled: 'canceled', cancelling: 'canceling', labelled: 'labeled', labelling: 'labeling',
  levelled: 'leveled', levelling: 'leveling', travelled: 'traveled', travelling: 'traveling', modelled: 'modeled'
};
for (const stem of ['organis', 'customis', 'recognis', 'optimis', 'prioritis', 'summaris', 'minimis', 'maximis',
  'realis', 'categoris', 'personalis', 'visualis']) {
  for (const ending of ['e', 'ed', 'es', 'ing', 'ation']) {
    AMERICAN[stem + ending] = stem.slice(0, -1) + 'z' + ending;
  }
}
const BRITISH = new RegExp(`\\b(${Object.keys(AMERICAN).join('|')})\\b`, 'gi');

/** The text a player reads in a page or template, blanked elsewhere so line numbers still match. */
function playerText(html) {
  const blank = text => text.replace(/[^\n]/g, ' ');
  // Attribute values players read (or hear); a bound [attr.x] or [title] is code, not copy.
  const read = [];
  html.replace(/\s(?:alt|title|aria-label|placeholder)="([^"]*)"/g, (match, value, offset) => {
    read.push({ offset, value });
    return match;
  });
  let text = html
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, blank)
    .replace(/<[^>]*>/g, blank)
    .replace(/\{\{[\s\S]*?\}\}/g, blank)
    // Angular control flow: @if (...), @for (...; track ...), @case (...).
    .replace(/@\w+\s*\((?:[^()]|\([^()]*\))*\)/g, blank);
  for (const { offset, value } of read) {
    text = text.slice(0, offset) + ' ' + value + text.slice(offset + 1 + value.length);
  }
  return text;
}

const copyFiles = [
  ...fs.readdirSync(SRC).filter(file => file.endsWith('.html')),
  ...fs.readdirSync(path.join(SRC, 'app'), { recursive: true })
    .filter(file => file.endsWith('.html'))
    .map(file => path.join('app', file))
];
for (const file of copyFiles) {
  playerText(read(file)).split('\n').forEach((line, i) => {
    for (const [word] of line.matchAll(BRITISH)) {
      const american = AMERICAN[word.toLowerCase()];
      const asWritten = word[0] === word[0].toUpperCase() ? american[0].toUpperCase() + american.slice(1) : american;
      problems.push(`${file}:${i + 1}: "${word}" - player-facing copy is American: "${asWritten}"`);
    }
  });
}

if (problems.length) {
  problems.forEach(problem => console.error('  ' + problem));
  process.exit(1);
}
console.log('Static pages: icon credits, What\'s new dates and American spelling check out.');
