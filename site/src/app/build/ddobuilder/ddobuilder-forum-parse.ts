/**
 * Reads DDOBuilder V2's Forum Export (ForumExportDlg.cpp) into labels and numbers.
 *
 * A paste can be the BBCode the exporter writes (format 0), its plain-text tables (format
 * 1, ConvertToPlainText), or either one after a trip through the forum: wrapped in a
 * spoiler or quote, or copied off the rendered page as tab-separated rows. The exporter
 * also turns every other space of a run into U+00A0 so the forum keeps its layout.
 *
 * Every section but the header is optional, and the player orders them, so each is
 * found by its own labels rather than its position. What isn't recognized is skipped;
 * `warnings` says what was expected and missing.
 *
 * Pure: no Angular, no game data. Mapping the labels onto the planner's affixes is
 * ddobuilder-stats.ts's job.
 */

/** The elements of DDOBuilder's spell power table, as it labels them. */
export const DDOBUILDER_SPELL_ELEMENTS = [
  'Acid', 'Light/Alignment', 'Chaos', 'Cold', 'Electric', 'Evil', 'Fire', 'Force/Untyped', 'Negative', 'Physical',
  'Poison', 'Positive', 'Repair', 'Rust', 'Sonic', 'Untyped',
] as const;
export type DdoBuilderSpellElement = typeof DDOBUILDER_SPELL_ELEMENTS[number];

export interface DdoBuilderSpellPower {
  /** The table's "Base" column, which is the element's whole spell power (Total()). */
  power: number;
  /** Critical chance, in percent. */
  critChance: number;
  /** The "Critical Multiplier" column: DDOBuilder's spell critical damage breakdown. */
  critMultiplier: number;
}

/** One augment, filigree or other line under an item in the gear table. */
export interface DdoBuilderGearLine {
  /** For "Blue: Sapphire of Dodge +12", "Blue"; null for a line with no "label: " (a set bonus, say). */
  label: string | null;
  /** The rest: "Sapphire of Dodge +12". */
  text: string;
}

export interface DdoBuilderFiligree {
  /** 1-based, as DDOBuilder numbers them. */
  index: number;
  /** In the artifact (listed under the minor artifact), not the weapon. */
  artifact: boolean;
  /** "Angelic Wings: +1 Charisma". */
  name: string;
  rare: boolean;
}

export interface DdoBuilderGearItem {
  /** DDOBuilder's slot name: Helmet, Weapon1, Ring2, ... */
  slot: string;
  item: string;
  lines: DdoBuilderGearLine[];
}

export interface DdoBuilderGear {
  /** The gear set's name in DDOBuilder. */
  setName: string;
  items: DdoBuilderGearItem[];
  filigrees: DdoBuilderFiligree[];
}

export type DdoBuilderSection = 'header' | 'saves' | 'weaponDamage' | 'spellPowers' | 'gear' | 'feats' | 'buffs' | 'stances'
  | 'enhancements' | 'destinies';

/** An enhancement, destiny or reaper ability the character took, as the export names it. */
export interface DdoBuilderEnhancement {
  tree: string;
  /** Its name after the first colon, as DDOBuilder prints it: "Cover of Darkness". */
  name: string;
  ranks: number;
}

/** Stats a header, saves or weapon damage line gives, by DDOBuilder's own label. */
export const DDOBUILDER_STAT_LABELS = [
  'Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha',
  'HP', 'PRR', 'MRR', 'AC', 'Dodge', 'Fort', 'SR', 'BAB', '+Healing Amp', '-Healing Amp', 'Repair Amp',
  'Unc Rng', 'Incorp', 'Displacement',
  'Fortitude', 'Will', 'Reflex',
  'Melee Power', 'Ranged Power', 'Doublestrike', 'Doubleshot Chance', 'Strikethrough', 'Fortification Bypass',
] as const;
export type DdoBuilderStatLabel = typeof DDOBUILDER_STAT_LABELS[number];

export interface DdoBuilderExport {
  /** Sum of the class levels on the Classes line; null if it didn't read. */
  level: number | null;
  /** Class and level, as listed: ["Sorcerer", 12], ["Epic", 10]. */
  classes: Array<[string, number]>;
  stats: Partial<Record<DdoBuilderStatLabel, number>>;
  /** The caps printed after a slash: MRR's (when capped) and Dodge's. */
  caps: Partial<Record<'MRR' | 'Dodge', number>>;
  spellPowers: Partial<Record<DdoBuilderSpellElement, DdoBuilderSpellPower>>;
  /** The first gear set in the paste; null without a Gear section. */
  gear: DdoBuilderGear | null;
  /** How many gear sets the paste has (Alternate Gear Layouts adds the others). */
  gearSetCount: number;
  /** Every feat name the feat sections list. */
  feats: string[];
  /** The Self and Party Buffs section's buffs. */
  buffs: string[];
  /** Active stances, as "Group: Stance". */
  stances: string[];
  /** Enhancements, destinies and reaper abilities taken, tree by tree. */
  enhancements: DdoBuilderEnhancement[];
  sections: DdoBuilderSection[];
  warnings: string[];
}

/** A line of the normalized paste: a table row's cells, or a plain line as one cell. */
interface Line {
  cells: string[];
  /** It came from a table row. */
  row: boolean;
  /** A table ended before this line. */
  afterTable: boolean;
  /** A blank line came before this one. */
  afterBlank?: boolean;
}

const ROW_START = '\u0001';
const CELL_END = '\u0002';
const TABLE_END = '\u0003';

/** The paste, or null when it isn't a DDOBuilder Forum Export (no Classes line and ability rows). */
export function parseDdoBuilderExport(text: string): DdoBuilderExport | null {
  const lines = normalize(text);
  const header = parseHeader(lines);
  if (!header) {
    return null;
  }
  const result: DdoBuilderExport = {
    level: header.level,
    classes: header.classes,
    stats: header.stats,
    caps: header.caps,
    spellPowers: {},
    gear: null,
    gearSetCount: 0,
    feats: [],
    buffs: [],
    stances: [],
    enhancements: [],
    sections: ['header'],
    warnings: header.warnings,
  };
  if (parseSaves(lines, result.stats)) {
    result.sections.push('saves');
  }
  if (parseWeaponDamage(lines, result.stats)) {
    result.sections.push('weaponDamage');
  }
  if (parseSpellPowers(lines, result.spellPowers)) {
    result.sections.push('spellPowers');
  }
  const gear = parseGear(lines);
  if (gear.first) {
    result.gear = gear.first;
    result.gearSetCount = gear.count;
    result.sections.push('gear');
  }
  result.feats = parseFeats(lines);
  if (result.feats.length) {
    result.sections.push('feats');
  }
  const buffs = listAfterHeading(lines, 'Self and Party Buffs');
  if (buffs) {
    result.buffs = buffs;
    result.sections.push('buffs');
  }
  const trees = parseTrees(lines);
  result.enhancements = trees.enhancements;
  result.sections.push(...trees.sections);
  const stances = listAfterHeading(lines, 'Active Stances');
  if (stances) {
    result.stances = stances;
    result.sections.push('stances');
  }
  return result;
}

// --- Normalization ---------------------------------------------------------------------------

function normalize(text: string): Line[] {
  let source = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  if (/<(td|tr|br|p|div|table|span)\b/i.test(source)) {
    source = htmlToText(source);
  }
  // BBCode tables: rows and cells get markers, every other tag goes. [*] is a list item.
  source = source
    .replace(/\[tr\]/gi, '\n' + ROW_START)
    .replace(/\[\/tr\]/gi, '\n')
    .replace(/\[td\]/gi, '')
    .replace(/\[\/td\]/gi, CELL_END)
    .replace(/\[\/table\]/gi, '\n' + TABLE_END + '\n')
    .replace(/\[\*\]/g, '\n')
    .replace(/\[\/?[a-z]+(=[^\]\n]*)?\]/gi, '');

  const lines: Line[] = [];
  let afterTable = false;
  // A plain-text table has no end marker: the first line that isn't one of its rows ends it.
  let inPipeTable = false;
  let afterBlank = false;
  for (const raw of source.split('\n')) {
    if (raw.includes(TABLE_END)) {
      afterTable = true;
      continue;
    }
    let line: Line;
    if (raw.startsWith(ROW_START)) {
      const cells = raw.slice(1).split(CELL_END);
      if (cells.length > 1 && cells[cells.length - 1].trim() === '') {
        cells.pop();
      }
      line = { cells: cells.map(clean), row: true, afterTable };
    } else if (/^\s*\+-[-+]*\+\s*$/.test(raw)) {
      // A plain-text table's rule. Its rows are the "|...|" lines.
      continue;
    } else if (/^\s*\|.*\|\s*$/.test(raw)) {
      line = { cells: raw.trim().slice(1, -1).split('|').map(clean), row: true, afterTable };
      inPipeTable = true;
      lines.push(line);
      afterTable = false;
      afterBlank = false;
      continue;
    } else if (raw.includes('\t')) {
      line = { cells: raw.split('\t').map(clean), row: true, afterTable };
    } else {
      const cell = clean(raw.split(CELL_END).join(' '));
      if (!cell) {
        afterBlank = true;
        continue;
      }
      line = { cells: [cell], row: false, afterTable };
    }
    if (inPipeTable) {
      line.afterTable = true;
      inPipeTable = false;
    }
    line.afterBlank = afterBlank;
    lines.push(line);
    afterTable = false;
    afterBlank = false;
  }
  return lines;
}

function clean(cell: string): string {
  return cell.replace(/[ \t]+/g, ' ').trim();
}

function htmlToText(html: string): string {
  return html
    .replace(/<\/t[dh]\s*>/gi, '\t')
    .replace(/<(br|\/tr|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, '\'')
    .replace(/&amp;/g, '&');
}

/** A line's text, cells joined by a space. */
function textOf(line: Line): string {
  return line.cells.filter(cell => cell !== '').join(' ');
}

/** A number in DDOBuilder's output: an integer or a decimal (Total() is a double), maybe with dot padding before it. */
const NUM = '(-?\\d+(?:\\.\\d+)?)';
const PAD = '[ .]*';

function toNumber(value: string): number {
  return Math.round(Number(value));
}

// --- Header ----------------------------------------------------------------------------------

const ABILITIES = ['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'] as const;
const HEADER_LABELS = ['HP', 'Displacement', 'Unc Rng', 'Incorp', 'PRR', 'AC', 'MRR', '+Healing Amp', 'Dodge',
  '-Healing Amp', 'Fort', 'Repair Amp', 'SR', 'BAB'] as const;

interface Header {
  level: number | null;
  classes: Array<[string, number]>;
  stats: Partial<Record<DdoBuilderStatLabel, number>>;
  caps: Partial<Record<'MRR' | 'Dodge', number>>;
  warnings: string[];
}

function parseHeader(lines: Line[]): Header | null {
  const classesAt = lines.findIndex(line => /^Classes:/.test(textOf(line)));
  if (classesAt < 0) {
    return null;
  }
  const stats: Header['stats'] = {};
  const caps: Header['caps'] = {};
  const warnings: string[] = [];
  // The ability rows and the stats beside them sit in the lines after "Start Tome Final".
  const block = lines.slice(classesAt, classesAt + 14).map(textOf);
  for (const text of block) {
    for (const ability of ABILITIES) {
      const match = new RegExp(`(?:^|\\s)${ability}:${PAD}${NUM}[ .]+${NUM}[ .]+${NUM}`).exec(text);
      if (match) {
        stats[ability] = toNumber(match[3]);
      }
    }
    for (const label of HEADER_LABELS) {
      const match = new RegExp(`(?:^|\\s)${escape(label)}:${PAD}${NUM}(?:\\s*/\\s*${NUM})?`).exec(text);
      if (match && stats[label] === undefined) {
        stats[label] = toNumber(match[1]);
        if (match[2] !== undefined && (label === 'MRR' || label === 'Dodge')) {
          caps[label] = toNumber(match[2]);
        }
      }
    }
  }
  if (ABILITIES.filter(ability => stats[ability] !== undefined).length < 3) {
    return null;
  }
  for (const label of ['HP', 'PRR', 'MRR', 'AC', 'Dodge', 'Fort'] as const) {
    if (stats[label] === undefined) {
      warnings.push(`The header has no ${label}.`);
    }
  }
  const { classes, level } = parseClasses(textOf(lines[classesAt]).replace(/^Classes:\s*/, ''));
  if (level === null) {
    warnings.push('The Classes line didn\'t read, so the character\'s level is unknown.');
  }
  return { level, classes, stats, caps, warnings };
}

/** "12 Sorcerer, 8 Wizard, E10, L4" (older versions: "10 Epic"). */
export function parseClasses(text: string): { classes: Array<[string, number]>; level: number | null } {
  const classes: Array<[string, number]> = [];
  for (const part of text.split(',').map(entry => entry.trim()).filter(Boolean)) {
    const named = /^(\d+)\s+(.+)$/.exec(part);
    const short = /^([EL])\s*(\d+)$/.exec(part);
    if (named) {
      classes.push([named[2].trim(), Number(named[1])]);
    } else if (short) {
      classes.push([short[1] === 'E' ? 'Epic' : 'Legendary', Number(short[2])]);
    }
  }
  const level = classes.reduce((sum, [, levels]) => sum + levels, 0);
  return { classes, level: level > 0 ? level : null };
}

function escape(label: string): string {
  return label.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

// --- Saves -----------------------------------------------------------------------------------

function parseSaves(lines: Line[], stats: Header['stats']): boolean {
  const at = lines.findIndex(line => textOf(line) === 'Saves:');
  if (at < 0) {
    return false;
  }
  let found = false;
  for (const line of lines.slice(at + 1, at + 16)) {
    const [name] = line.cells;
    if (name === 'Fortitude' || name === 'Will' || name === 'Reflex') {
      const value = [...line.cells].reverse().map(cell => /^(-?\d+)\*?$/.exec(cell)).find(Boolean);
      if (value) {
        stats[name] = Number(value[1]);
        found = true;
      }
    }
  }
  return found;
}

// --- Weapon damage ---------------------------------------------------------------------------

const WEAPON_LABELS = ['Melee Power', 'Ranged Power', 'Doublestrike', 'Doubleshot Chance', 'Strikethrough',
  'Fortification Bypass'] as const;

function parseWeaponDamage(lines: Line[], stats: Header['stats']): boolean {
  let found = false;
  for (const line of lines) {
    const text = textOf(line);
    for (const label of WEAPON_LABELS) {
      const match = new RegExp(`^${label}:${PAD}${NUM}`).exec(text);
      if (match && stats[label] === undefined) {
        stats[label] = toNumber(match[1]);
        found = true;
      }
    }
  }
  return found;
}

// --- Spell powers ----------------------------------------------------------------------------

function parseSpellPowers(lines: Line[], into: DdoBuilderExport['spellPowers']): boolean {
  const at = lines.findIndex(line => line.cells[0] === 'Spell Power' && line.cells.includes('Critical Chance'));
  if (at < 0) {
    return false;
  }
  let found = false;
  for (const line of lines.slice(at + 1, at + 1 + DDOBUILDER_SPELL_ELEMENTS.length)) {
    const element = DDOBUILDER_SPELL_ELEMENTS.find(name => name === line.cells[0]);
    const numbers = line.cells.slice(1).map(cell => /^(-?\d+(?:\.\d+)?)%?$/.exec(cell)?.[1]);
    if (!element || numbers.length < 3 || numbers.slice(0, 3).some(value => value === undefined)) {
      break;
    }
    into[element] = { power: toNumber(numbers[0]!), critChance: toNumber(numbers[1]!), critMultiplier: toNumber(numbers[2]!) };
    found = true;
  }
  return found;
}

// --- Gear ------------------------------------------------------------------------------------

const RESTRICTED = 'Restricted by another item in this gear set';

function parseGear(lines: Line[]): { first: DdoBuilderGear | null; count: number } {
  const starts = lines
    .map((line, index) => ({ index, match: /^Equipped Gear Set:\s*(.*)$/.exec(textOf(line)) }))
    .filter(entry => entry.match);
  if (!starts.length) {
    return { first: null, count: 0 };
  }
  const start = starts[0];
  const gear: DdoBuilderGear = { setName: start.match![1].trim(), items: [], filigrees: [] };
  let current: DdoBuilderGearItem | null = null;
  for (let index = start.index + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.row || (line.afterTable && index > start.index + 1)) {
      break;
    }
    const [first, second = ''] = line.cells;
    if (first) {
      current = null;
      if (second && second !== RESTRICTED) {
        current = { slot: first, item: second, lines: [] };
        gear.items.push(current);
      }
      continue;
    }
    if (!current || !second) {
      continue;
    }
    const filigree = /^Filigree (\d+):\s*(.*?)\s*(\(Rare\))?$/.exec(second);
    if (filigree) {
      gear.filigrees.push({
        index: Number(filigree[1]),
        artifact: current.slot !== 'Weapon1',
        name: filigree[2],
        rare: !!filigree[3],
      });
      continue;
    }
    const labelled = /^([^:]+):\s*(.*)$/.exec(second);
    current.lines.push(labelled ? { label: labelled[1].trim(), text: labelled[2].trim() } : { label: null, text: second });
  }
  return { first: gear, count: starts.length };
}

// --- Enhancement, destiny and reaper trees ---------------------------------------------------

const TREE_HEADING = /^(.+?) - Points spent: \d+$/;
const TREE_ITEM = /^(?:Core\d+|Tier\d+) (.+?)(?: - (\d+) Ranks)?$/;

/**
 * "Enhancements: 80 APs", then per tree "Kensei - Points spent: 21" and a line per ability:
 * "Tier2 Cover of Darkness - 3 Ranks" (no " - n Ranks" for a single-rank one).
 */
function parseTrees(lines: Line[]): { enhancements: DdoBuilderEnhancement[]; sections: DdoBuilderSection[] } {
  const enhancements: DdoBuilderEnhancement[] = [];
  const sections = new Set<DdoBuilderSection>();
  let block: DdoBuilderSection | null = null;
  let tree: string | null = null;
  for (const line of lines) {
    const text = textOf(line);
    if (/^Enhancements: \d+ APs/.test(text) || /^Reaper trees:/.test(text)) {
      block = 'enhancements';
      tree = null;
      continue;
    }
    if (/^Epic Destinies: /.test(text)) {
      block = 'destinies';
      tree = null;
      continue;
    }
    if (!block || line.row) {
      block = line.row ? null : block;
      continue;
    }
    const heading = TREE_HEADING.exec(text);
    if (heading) {
      tree = heading[1].trim();
      continue;
    }
    const item = tree ? TREE_ITEM.exec(text) : null;
    if (item) {
      enhancements.push({ tree: tree!, name: item[1].trim(), ranks: item[2] ? Number(item[2]) : 1 });
      sections.add(block);
    } else if (isHeading(text)) {
      block = null;
      tree = null;
    }
  }
  return { enhancements, sections: [...sections] };
}

// --- Feats, buffs, stances -------------------------------------------------------------------

const FEAT_TABLE_HEADINGS = ['Class and Feat Selection', 'Class and Feat Selection (Consolidated)', 'Automatic Feats'];
const FEAT_LIST_HEADINGS = ['Special Feats', 'Favor Feats', 'Granted Feats'];

function parseFeats(lines: Line[]): string[] {
  const feats = new Set<string>();
  for (let index = 0; index < lines.length; index++) {
    const heading = textOf(lines[index]);
    if (FEAT_TABLE_HEADINGS.includes(heading)) {
      for (let row = index + 1; row < lines.length && lines[row].row; row++) {
        const cell = lines[row].cells[2];
        if (cell && cell !== 'Feats') {
          feats.add(cell.replace(/^Automatic:\s*/, '').replace(/^[^:]+ Feat:\s*/, '').replace(/\(\d+\)$/, '').trim());
        }
      }
    } else if (FEAT_LIST_HEADINGS.includes(heading)) {
      for (const name of listAfterHeading(lines, heading, index) ?? []) {
        feats.add(name.replace(/\(\d+\)$/, '').trim());
      }
    }
  }
  return [...feats];
}

/** The plain lines under a heading, up to the next blank line or table; null if the heading isn't there. */
function listAfterHeading(lines: Line[], heading: string, from = 0): string[] | null {
  const at = lines.findIndex((line, index) => index >= from && textOf(line) === heading);
  if (at < 0) {
    return null;
  }
  const items: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.row || ((line.afterTable || line.afterBlank) && items.length)) {
      break;
    }
    const text = textOf(line);
    if (isHeading(text)) {
      break;
    }
    items.push(text);
  }
  return items;
}

const KNOWN_HEADINGS = new Set([
  ...FEAT_TABLE_HEADINGS, ...FEAT_LIST_HEADINGS, 'Self and Party Buffs', 'Active Stances', 'Saves:', 'Weapon Damage',
  'Skills', 'Enhancements', 'Epic Destinies', 'Reaper Trees', 'Spells', 'SLAs', 'Tactical DC',
]);

function isHeading(text: string): boolean {
  return KNOWN_HEADINGS.has(text) || /^(Character name|Classes|Equipped Gear Set):/.test(text);
}
