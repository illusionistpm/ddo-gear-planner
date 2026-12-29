import type { Craftable } from '../../gear/craftable';
import type { CraftableOption } from '../../gear/craftable-option';
import { emptyFiligreeLoadout, FiligreeLoadout } from '../../gear/filigree';
import type { GearDbService } from '../../gear/gear-db.service';
import type { Item } from '../../gear/item';
import type { DdoBuilderGear, DdoBuilderGearItem } from './ddobuilder-forum-parse';
import type { DdoBuilderNames } from './ddobuilder-names.service';

/**
 * Matches the gear in a DDOBuilder Forum Export to the planner's items, crafting options and
 * filigrees: the reverse of Copy for DDOBuilder (ddobuilder-export.ts).
 *
 * Items go by name. DDOBuilder and the planner share almost every item name (96% of ML 28+
 * items exactly), and most of the rest differ in case or punctuation or in a "(level N)"
 * suffix the planner gives level variants. Augments go through ddobuilder-names.json inverted,
 * then by their words; DDOBuilder prints the value an augment chosen by level has, which picks
 * the planner's option of that value. Filigrees go through the same names file.
 *
 * What doesn't match is reported, never guessed at: a wrong augment is worse than an empty slot.
 */

/** DDOBuilder's slot names that differ from the planner's. Arrows and cosmetic slots have no planner slot. */
const SLOT_NAMES: Readonly<Record<string, string>> = {
  Helmet: 'Helm',
  Weapon1: 'Weapon',
  Weapon2: 'Offhand',
};

export type GearMatchStatus = 'matched' | 'partial' | 'notFound';

export interface GearMatchResult {
  /** DDOBuilder's slot and item. */
  ddoSlot: string;
  ddoItem: string;
  /** The planner's slot; null for a slot the planner doesn't have (Arrows). */
  slot: string | null;
  /** The planner's item name when found. */
  item: string | null;
  status: GearMatchStatus;
  /** Augment lines that didn't match, as DDOBuilder printed them. */
  unmatched: string[];
}

export interface GearMatch {
  /** The matched items with their crafting chosen, by planner slot. Slots DDOBuilder left empty aren't here. */
  slots: Map<string, Item>;
  filigree: FiligreeLoadout;
  /** One per DDOBuilder item, in its order. */
  results: GearMatchResult[];
  /** Filigrees that didn't match, as DDOBuilder printed them. */
  unmatchedFiligrees: string[];
}

export interface GearMatchDeps {
  gearDb: Pick<GearDbService, 'getSlots' | 'findGearBySlot' | 'getGearBySlot'>;
  names: DdoBuilderNames | null;
}

/** Matches `gear`; `level` (the character's) picks among an item's level variants. */
export function matchDdoBuilderGear(gear: DdoBuilderGear, level: number | null, deps: GearMatchDeps): GearMatch {
  const slots = new Map<string, Item>();
  const results: GearMatchResult[] = [];
  const plannerSlots = new Set(deps.gearDb.getSlots());
  for (const entry of gear.items) {
    const slot = plannerSlotOf(entry.slot);
    if (!slot || !plannerSlots.has(slot)) {
      results.push({ ddoSlot: entry.slot, ddoItem: entry.item, slot: null, item: null, status: 'notFound', unmatched: [] });
      continue;
    }
    const item = findItem(slot, entry.item, level, deps.gearDb);
    if (!item) {
      results.push({ ddoSlot: entry.slot, ddoItem: entry.item, slot, item: null, status: 'notFound', unmatched: [] });
      continue;
    }
    const unmatched = chooseCrafting(item, entry, deps.names);
    slots.set(slot, item);
    results.push({
      ddoSlot: entry.slot, ddoItem: entry.item, slot, item: item.name, status: unmatched.length ? 'partial' : 'matched', unmatched,
    });
  }
  const { filigree, unmatched: unmatchedFiligrees } = matchFiligree(gear, deps.names);
  return { slots, filigree, results, unmatchedFiligrees };
}

export function plannerSlotOf(ddoSlot: string): string | null {
  if (ddoSlot === 'Arrows' || ddoSlot.startsWith('Cosmetic')) {
    return null;
  }
  return SLOT_NAMES[ddoSlot] ?? ddoSlot;
}

/** Lower case, letters and digits only. */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

const LEVEL_SUFFIX = /\s*\(level (\d+)\)$/i;

function findItem(slot: string, name: string, level: number | null,
    gearDb: Pick<GearDbService, 'findGearBySlot' | 'getGearBySlot'>): Item | null {
  const exact = gearDb.findGearBySlot(slot, name);
  if (exact) {
    return exact;
  }
  const items = gearDb.getGearBySlot(slot) ?? [];
  const wanted = normalizeName(name);
  const loose = items.find(item => normalizeName(item.name) === wanted);
  if (loose) {
    return gearDb.findGearBySlot(slot, loose.name) ?? null;
  }
  // Level variants: the planner's "Spectral Great Axe (level 36)" for DDOBuilder's "Spectral Great Axe".
  const variants = items
    .map(item => ({ item, match: LEVEL_SUFFIX.exec(item.name) }))
    .filter(({ item, match }) => match && normalizeName(item.name.replace(LEVEL_SUFFIX, '')) === normalizeName(name.replace(LEVEL_SUFFIX, '')))
    .map(({ item, match }) => ({ item, level: Number(match![1]) }))
    .sort((a, b) => a.level - b.level);
  if (!variants.length) {
    return null;
  }
  const fitting = variants.filter(variant => level === null || variant.level <= level);
  const chosen = fitting.length ? fitting[fitting.length - 1] : variants[0];
  return gearDb.findGearBySlot(slot, chosen.item.name) ?? null;
}

// --- Crafting --------------------------------------------------------------------------------

const SLOT_NOISE = new Set(['augment', 'slot', 'iod']);

/** A crafting slot's name as a set of words, so "Melancholic Slot (Weapon)" finds "Melancholic (Weapon)". */
function slotWords(name: string): string {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter(word => word && !SLOT_NOISE.has(word)).sort().join(' ');
}

interface AugmentText {
  name: string;
  value: number | null;
}

/** "Sapphire of Dodge +12", "+5 Diamond of Constitution" (a configurable augment's value comes first). */
export function parseAugmentText(text: string): AugmentText {
  const leading = /^([+-]\d+)\s+(.*)$/.exec(text);
  if (leading) {
    return { name: leading[2].trim(), value: Number(leading[1]) };
  }
  const trailing = /^(.*?)\s+\+(\d+)$/.exec(text);
  if (trailing) {
    return { name: trailing[1].trim(), value: Number(trailing[2]) };
  }
  return { name: text.trim(), value: null };
}

/** Chooses the item's crafting from the augment lines; returns the lines it couldn't place. */
function chooseCrafting(item: Item, entry: DdoBuilderGearItem, names: DdoBuilderNames | null): string[] {
  const unmatched: string[] = [];
  const used = new Set<Craftable>();
  for (const line of entry.lines) {
    if (!line.label || /^Sentient Weapon Personality$/i.test(line.label)) {
      continue;  // a set bonus, an effect description or the sentient gem: nothing to choose
    }
    const words = slotWords(line.label);
    const craftable = (item.crafting ?? []).find(candidate => !used.has(candidate) && slotWords(candidate.name) === words);
    if (!craftable) {
      // A colon in an effect description ("Fire Spell Power: ...") also lands here; only count
      // a line as missed when it looks like an augment slot DDOBuilder prints.
      if (looksLikeAugmentSlot(line.label)) {
        unmatched.push(`${line.label}: ${line.text}`);
      }
      continue;
    }
    if (selectOption(craftable, parseAugmentText(line.text), names)) {
      used.add(craftable);
    } else {
      unmatched.push(`${line.label}: ${line.text}`);
    }
  }
  return unmatched;
}

function looksLikeAugmentSlot(label: string): boolean {
  return /^(Red|Blue|Yellow|Green|Purple|Orange|Colorless|Sun|Moon)$/i.test(label) || /slot|tier|augment/i.test(label);
}

function selectOption(craftable: Craftable, augment: AugmentText, names: DdoBuilderNames | null): boolean {
  const table = names?.augments[craftable.isColoredAugmentSystem ? 'coloured' : craftable.name];
  const wanted = normalizeName(augment.name);
  const candidates: Array<{ system: string; option: CraftableOption }> = [];
  if (craftable.hasCraftingSystemOptions()) {
    for (const [system, options] of craftable.getOptionsByCraftingSystem()) {
      options.forEach(option => candidates.push({ system, option }));
    }
  } else {
    craftable.options.forEach(option => candidates.push({ system: '', option }));
  }
  const valueFits = (option: CraftableOption) => augment.value === null
    || option.affixes.some(affix => affix.type !== 'Bool' && affix.value === augment.value);
  const byDdoName = (option: CraftableOption) => {
    const entry = table?.[option.getParamDescription()];
    const ddoName = typeof entry === 'string' ? entry : entry?.[0];
    return !!ddoName && normalizeName(ddoName) === wanted;
  };
  const byOwnName = (option: CraftableOption) => {
    const own = option.name || option.describe(false, false);
    return !!own && normalizeName(own.replace(/\s*\+\d+$/, '')) === wanted;
  };
  const match = candidates.find(({ option }) => option.getParamDescription() && byDdoName(option) && valueFits(option))
    ?? candidates.find(({ option }) => option.getParamDescription() && byOwnName(option) && valueFits(option));
  if (!match) {
    return false;
  }
  const desc = match.option.getParamDescription();
  return craftable.selectByParamDescription(match.system ? `${match.system}: ${desc}` : desc);
}

// --- Filigree --------------------------------------------------------------------------------

function matchFiligree(gear: DdoBuilderGear, names: DdoBuilderNames | null): { filigree: FiligreeLoadout; unmatched: string[] } {
  const filigree = emptyFiligreeLoadout();
  const unmatched: string[] = [];
  const byDdoName = new Map<string, string>();
  for (const [plannerName, ddoName] of Object.entries(names?.filigrees ?? {})) {
    byDdoName.set(normalizeName(ddoName), plannerName);
  }
  for (const entry of [...gear.filigrees].sort((a, b) => a.index - b.index)) {
    const name = byDdoName.get(normalizeName(entry.name));
    if (name) {
      filigree[entry.artifact ? 'artifact' : 'weapon'].push({ name, rare: entry.rare });
    } else {
      unmatched.push(entry.name);
    }
  }
  return { filigree, unmatched };
}
