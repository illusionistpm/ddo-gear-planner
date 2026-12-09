import { Item } from '../gear/item';
import { Affix } from '../affixes/affix';

/** A row of the suggestion drawer: an item, and the ones it stands for that the drawer folds behind it. */
export interface SuggestionGroup {
  item: Item;
  /** Variants of `item` (isVariant), folded behind it: in the order they ranked. */
  similar: Item[];
}

/** Affixes every weapon or armor has, which say nothing about which family an item belongs to. */
function isGenericAffix(affix: Affix): boolean {
  return affix.name === 'Enhancement Bonus (Weapon)' || affix.name === 'Enhancement Bonus (Armor)'
    || (affix.name === 'Armor Class' && affix.type === 'Armor');
}

const affixKey = (affix: Affix) => `${affix.name}|${affix.type}|${affix.value}`;

function ownAffixes(item: Item): Map<string, Affix> {
  return new Map(item.affixes.filter(affix => !isGenericAffix(affix)).map(affix => [affixKey(affix), affix]));
}

/**
 * Whether `other` is a variant of `item`: the same ML and crafting slots, and the same affixes but for
 * at most one on each side, with at least one in common - or exactly the same affixes. That finds a
 * family from the data, with no list of families: the Lamordian, Gravekeeper and Downcast helms and
 * cloaks share Magical Sheltering and differ in one affix; the weapons of the Undying Age, or the
 * Legendary Cataclysmic ones, differ only in weapon type. Named items with the same augment slots
 * (Legendary Cloak of the Ambassador and of the Warblade, both Sun, Green and Colorless) share no
 * affix, and stay apart.
 */
export function isVariant(item: Item, other: Item): boolean {
  if (item.ml !== other.ml || craftingSlots(item) !== craftingSlots(other)) {
    return false;
  }
  const mine = ownAffixes(item);
  const theirs = ownAffixes(other);
  const shared = [...mine.keys()].filter(key => theirs.has(key)).length;
  if (shared === mine.size && shared === theirs.size) {
    return true;
  }
  return shared >= 1 && mine.size - shared <= 1 && theirs.size - shared <= 1;
}

const LEVEL_SUFFIX = /\s*\((level \d+|historic)\)\s*$/i;

/**
 * The name an item's level versions share: Malicia's Crown (level 36) and (level 4) are one item
 * found at nine levels. Undefined for an item with no level suffix.
 */
export function levelBaseName(item: Item): string | undefined {
  return LEVEL_SUFFIX.test(item.name) ? item.name.replace(LEVEL_SUFFIX, '') : undefined;
}

/**
 * What a variant has that the item it's folded behind doesn't: its own affix, or for a weapon that
 * differs in nothing else, its weapon type; for a level version, its level. For the "+N similar" button, so a player can tell whether
 * a favourite is in the group without opening it.
 */
export function variantDifference(item: Item, variant: Item): { label: string; affix?: string; level?: boolean } {
  const base = levelBaseName(variant);
  if (base !== undefined && base === levelBaseName(item)) {
    const level = /^level (\d+)$/i.exec(variant.name.match(LEVEL_SUFFIX)![1]);
    return level ? { label: level[1], level: true } : { label: 'historic' };
  }
  const mine = ownAffixes(item);
  const extra = [...ownAffixes(variant)].find(([key]) => !mine.has(key));
  if (extra) {
    return { label: extra[1].name, affix: extra[1].name };
  }
  return { label: variant.type !== item.type ? variant.type : variant.name };
}

function craftingSlots(item: Item): string {
  return (item.crafting ?? []).map(craftable => craftable.name).join('|');
}

/**
 * Folds each family of variants (isVariant) into one row, where its best item ranked; the rest are
 * listed behind it in the order they ranked, however far below. The Lamordian, Gravekeeper and
 * Downcast helms and cloaks, fifteen per slot, filled ranks 8 to 24 of a drawer: what they're chosen
 * for is their crafting, and a player who wants it can open the group to pick a favourite; one who
 * doesn't has one row in the way.
 *
 * An item's level versions (levelBaseName) fold the same way, whatever their ML and affixes: nine
 * Malicia's Crowns took nine of a Helm drawer's first fourteen rows.
 *
 * `sorted` is best first. Items `keepApart` picks (the drawer's: the equipped item) keep a row of
 * their own and aren't counted in any group.
 */
export function groupSuggestions(sorted: ReadonlyArray<Item>, keepApart: (item: Item) => boolean = () => false): SuggestionGroup[] {
  const groups: SuggestionGroup[] = [];
  // Only items with the same ML and crafting slots can be variants: compare within those.
  const byShape = new Map<string, SuggestionGroup[]>();
  const byBaseName = new Map<string, SuggestionGroup>();
  for (const item of sorted) {
    if (keepApart(item)) {
      groups.push({ item, similar: [] });
      continue;
    }
    const base = levelBaseName(item);
    const shape = `${item.ml}/${craftingSlots(item)}`;
    const candidates = byShape.get(shape) ?? [];
    const group = (base !== undefined ? byBaseName.get(base) : undefined)
      ?? candidates.find(candidate => isVariant(candidate.item, item));
    if (group) {
      group.similar.push(item);
    } else {
      const fresh: SuggestionGroup = { item, similar: [] };
      groups.push(fresh);
      byShape.set(shape, [...candidates, fresh]);
      if (base !== undefined) {
        byBaseName.set(base, fresh);
      }
    }
  }
  return groups;
}
