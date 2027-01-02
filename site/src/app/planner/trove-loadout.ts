import { craftKey, FILIGREE_KEY, mlKey } from '../build/build-param-keys';
import { AUGMENT_SLOT_1, AUGMENT_SLOT_2 } from '../gear/augment-slots';
import { Craftable } from '../gear/craftable';
import { CraftableOption } from '../gear/craftable-option';
import { FiligreeChoice, MAX_ARTIFACT_FILIGREE_SLOTS, MAX_WEAPON_FILIGREE_SLOTS } from '../gear/filigree';
import { Item } from '../gear/item';
import { serializeFiligreeLoadout } from './filigree-params';
import { TroveWornAugment, TroveWornItem } from './trove-json';

/**
 * Turns what a character is wearing, as Trove's files describe it, into a build: the readable
 * params a build URL carries (an item per slot, `craft_<n>_*` for what's slotted in each, and the
 * filigrees), for QueryParamsService to load. Trove names things as the game does, which isn't
 * always as the planner's data does; each translation is below, with what it can't place listed
 * for the player rather than dropped without a word.
 */

/** Trove's slot names, as the planner's. Cosmetics and ammo have none. */
export const TROVE_SLOT_NAMES: Readonly<Record<string, string>> = {
  'Head': 'Helm',
  'Eyes': 'Goggles',
  'Neck': 'Necklace',
  'Trinket': 'Trinket',
  'Armor': 'Armor',
  'Cloak': 'Cloak',
  'Wrists': 'Bracers',
  'Waist': 'Belt',
  'Hands': 'Gloves',
  'First Finger': 'Ring1',
  'Second Finger': 'Ring2',
  'Feet': 'Boots',
  'Main Hand': 'Weapon',
  'Off Hand': 'Offhand',
  'Rune Arm': 'Offhand',
  'Quiver': 'Quiver'
};

/** What the translation needs of the game data. */
export interface LoadoutData {
  /** A fresh copy of the item of that name in that planner slot. */
  findItem(slot: string, name: string): Item | undefined;
  /** Fresh copies of the slot's Essence Crafting items ("Essence Crafting Gloves"), at this ML. */
  essenceCraftedItems(slot: string, ml: number): Item[];
  /** An affix's name as the data spells it: synonyms resolved. */
  canonicalAffix(name: string): string;
  /** Whether a group affix ("Astute Skills Bonus") gives this one ("Search"). */
  isGroupMember(affix: string, group: string): boolean;
  /** Every filigree's name. */
  filigreeNames: readonly string[];
}

export interface LoadoutTranslation {
  /** The build's params, as a build URL's query would carry them. */
  params: Record<string, string>;
  /** How many items were placed. */
  items: number;
  /** How many augments, upgrades and filigrees were placed. */
  pieces: number;
  /** What couldn't be placed, in words for the player ("Gloves: Rapid 15 Gloves of Resistance 11"). */
  missed: string[];
}

function key(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The crafting system a Trove slot is: the same name for the coloured augment slots, and for
 * the rest the planner's shorter names - "Isle of Dread: Fang Slot (Weapon)" is Fang (Weapon),
 * "Lamordia: Melancholic Slot" is Melancholic (Accessory) on a trinket, and Green Steel's
 * "Insert a Tier 1 Green Steel Equipment Augment here!" is T1 (Equipment).
 */
export function craftingSystemFor(item: Item, socket: string): Craftable | undefined {
  const crafting = item.crafting ?? [];
  const exact = crafting.find(craftable => craftable.name === socket);
  if (exact) {
    return exact;
  }
  const startingWith = (prefix: string) => crafting.find(craftable => craftable.name.startsWith(prefix));
  const dinosaurBone = /^Isle of Dread: (\w+) Slot \((\w+)\)/.exec(socket);
  if (dinosaurBone) {
    return startingWith(`${dinosaurBone[1]} (${dinosaurBone[2]})`);
  }
  const lamordia = /^Lamordia: (\w+) Slot/.exec(socket);
  if (lamordia) {
    return startingWith(`${lamordia[1]} (`);
  }
  const greenSteel = /Tier (\d)/i.exec(socket);
  if (greenSteel && /Green Steel/i.test(socket)) {
    const kind = /\b(Equipment|Weapon)\b/i.exec(socket)?.[1];
    return startingWith(kind ? `T${greenSteel[1]} (${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()})` : `T${greenSteel[1]} (`);
  }
  return undefined;
}

/** One bonus a Green Steel augment's description lists: "Maximum Spell Points (151 Profane)". */
interface DescribedBonus {
  name: string;
  value: number;
  type: string;
}

/** The game's names the affix data doesn't know as synonyms. */
const DESCRIBED_AFFIX_NAMES: Readonly<Record<string, string>> = {
  'Maximum Spell Points': 'Wizardry'
};

/** A description's bonuses, or null when any line isn't one ("Your attacks deal Fire damage..."). */
export function describedBonuses(description: string, data: Pick<LoadoutData, 'canonicalAffix'>): DescribedBonus[] | null {
  const lines = description.split(/\\n|\n/).map(line => line.trim()).filter(Boolean);
  const bonuses: DescribedBonus[] = [];
  for (const line of lines) {
    const match = /^(.+?)\s*\((-?\d+(?:\.\d+)?)%?\s+([A-Za-z ]+)\)$/.exec(line);
    if (!match) {
      return null;
    }
    // "DisableDevice" is Disable Device.
    const name = match[1].replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    bonuses.push({ name: DESCRIBED_AFFIX_NAMES[name] ?? data.canonicalAffix(name), value: Number(match[2]), type: match[3].trim() });
  }
  return bonuses.length ? bonuses : null;
}

/**
 * The option whose bonuses are the ones described: every option bonus is one of the lines (a
 * group bonus, like Astute Skills Bonus, may stand for several), and every line is accounted for.
 * Green Steel's options have no names, so this is how they're told apart.
 */
export function optionByBonuses(options: readonly CraftableOption[], bonuses: readonly DescribedBonus[],
    data: Pick<LoadoutData, 'isGroupMember'>): CraftableOption | undefined {
  return options.find(option => {
    if (!option.affixes?.length || option.name) {
      return false;
    }
    const covered = new Set<number>();
    for (const affix of option.affixes) {
      const lines = bonuses
        .map((bonus, index) => ({ bonus, index }))
        .filter(({ bonus }) => bonus.value === Number(affix.value) && bonus.type === affix.type
          && (bonus.name === affix.name || data.isGroupMember(bonus.name, affix.name)));
      if (!lines.length) {
        return false;
      }
      lines.forEach(({ index }) => covered.add(index));
    }
    return covered.size === bonuses.length;
  });
}

/**
 * The option Trove's augment is. By name, as the data spells it; then Lamordia's, which Trove
 * names "Melancholic: Force Spell Crit Damage" for the data's "Melancholic Force Spell Crit Damage
 * (legendary)" - the heroic or legendary copy by the item's level; then by bonuses, for Green Steel.
 */
export function optionFor(craftable: Craftable, augment: TroveWornAugment, item: Item,
    data: Pick<LoadoutData, 'canonicalAffix' | 'isGroupMember'>): CraftableOption | undefined {
  const wanted = key(augment.name);
  const named = craftable.options.find(option => option.name && key(option.name) === wanted);
  if (named) {
    return named;
  }
  const stem = key(augment.name.replace(':', ''));
  const variants = craftable.options
    .filter(option => option.name && key(option.name).startsWith(stem + ' (') && (option.ml ?? 0) <= item.ml)
    .sort((a, b) => (b.ml ?? 0) - (a.ml ?? 0));
  if (variants.length) {
    return variants[0];
  }
  const bonuses = augment.description ? describedBonuses(augment.description, data) : null;
  return bonuses ? optionByBonuses(craftable.options, bonuses, data) : undefined;
}

/** A Lost Purpose or other set upgrade choosing this set, when the item has one; not a set it comes with. */
function setUpgradeFor(item: Item, set: string): { craftable: Craftable, option: CraftableOption } | undefined {
  for (const craftable of item.crafting ?? []) {
    if (craftable.isColoredAugmentSystem) {
      continue;
    }
    const option = craftable.options.find(candidate => candidate.set === set || candidate.name === set);
    if (option) {
      return { craftable, option };
    }
  }
  return undefined;
}

/**
 * A filigree's name as the data spells it. Trove appends " (Rare)" (which is the rare flag),
 * sometimes doubles a space, writes "Spellpower" for "Spell Power", and leaves out the "The" that
 * starts some sets' names ("Eye of the Beholder/Inevitable Grave: Intelligence").
 */
export function filigreeChoiceFor(troveName: string, index: ReadonlyMap<string, string>): FiligreeChoice | undefined {
  const rare = /\s*\(Rare\)\s*$/i.test(troveName);
  const name = index.get(filigreeKey(troveName.replace(/\s*\(Rare\)\s*$/i, '')));
  return name ? { name, rare } : undefined;
}

function filigreeKey(name: string): string {
  const [sets, ...rest] = name.split(':');
  const setPart = sets.split('/').map(set => set.trim().replace(/^The /i, '')).join('/');
  return key([setPart, ...rest].join(':').replace(/spellpower/gi, 'Spell Power'));
}

/** The filigree names keyed as filigreeChoiceFor looks them up. */
export function filigreeIndex(names: readonly string[]): Map<string, string> {
  return new Map(names.map(name => [filigreeKey(name), name]));
}

/** The build a character's worn gear makes, and what didn't come across. */
export function translateWornLoadout(worn: readonly TroveWornItem[], data: LoadoutData): LoadoutTranslation {
  const params: Record<string, string> = {};
  const missed: string[] = [];
  let items = 0;
  let pieces = 0;
  let craftIndex = 0;
  const weaponFiligree: FiligreeChoice[] = [];
  const artifactFiligree: FiligreeChoice[] = [];
  const unlocked: { weapon?: number, artifact?: number } = {};
  const index = filigreeIndex(data.filigreeNames);
  // Per item: augments an Essence Crafted item's slots took, and those slots' choices of colour.
  const usedAugments = new Set<TroveWornAugment>();
  const systemChoices = new Map<Craftable, string>();

  for (const wornItem of worn) {
    // "First Finger or Second Finger" when Trove's file doesn't say which: the first one free.
    const slot = wornItem.slot.split(' or ').map(name => TROVE_SLOT_NAMES[name]).find(name => name && !params[name]);
    if (!slot) {
      continue;
    }
    const named = data.findItem(slot, wornItem.name);
    const crafted = named ? undefined : essenceCraftedFor(slot, wornItem, data);
    const item = named ?? crafted?.item;
    if (!item) {
      missed.push(`${slotLabel(slot)}: ${wornItem.name} (not in the planner's item list)`);
      continue;
    }
    params[slot] = item.name;
    items++;
    if (item.isEssenceCrafted() && wornItem.minimumLevel) {
      params[mlKey(slot)] = String(wornItem.minimumLevel);
    }

    // Each system's choice, emitted in the item's own order, as the planner writes them.
    const chosen = new Map<Craftable, CraftableOption>();
    if (crafted) {
      crafted.chosen.forEach((option, craftable) => chosen.set(craftable, option));
      crafted.unplaced.forEach(effect => missed.push(`${item.name}: ${effect}`));
      // Its augment slots: the first two of Trove's, in order, each a colour and what's in it.
      for (const [index, socket] of (wornItem.sockets ?? []).slice(0, 2).entries()) {
        const craftable = item.getCraftingByName(index === 0 ? AUGMENT_SLOT_1 : AUGMENT_SLOT_2);
        if (!craftable?.craftingSystemOptions.includes(socket)) {
          continue;
        }
        craftable.selectCraftingSystem(socket);
        const augment = wornItem.augments.find(a => a.socket === socket && !usedAugments.has(a));
        if (augment) {
          usedAugments.add(augment);
          const option = optionFor(craftable, augment, item, data);
          if (option) {
            craftable.selected = option;
          } else {
            missed.push(`${item.name}: ${augment.name}`);
          }
        }
        systemChoices.set(craftable, craftable.getSelectedParamDescription());
        pieces += augment && craftable.selected.affixes?.length ? 1 : 0;
      }
    }
    for (const augment of wornItem.augments) {
      if (usedAugments.has(augment)) {
        continue;
      }
      const craftable = craftingSystemFor(item, augment.socket);
      const option = craftable ? optionFor(craftable, augment, item, data) : undefined;
      if (craftable && option) {
        chosen.set(craftable, option);
      } else {
        missed.push(`${item.name}: ${augment.name}`);
      }
    }
    const setUpgrade = wornItem.setBonus ? setUpgradeFor(item, wornItem.setBonus) : undefined;
    if (setUpgrade) {
      chosen.set(setUpgrade.craftable, setUpgrade.option);
    }
    if (!crafted) {
      effectChoices(item, wornItem.effects ?? [], chosen, data).forEach((option, craftable) => chosen.set(craftable, option));
    }
    for (const craftable of item.crafting ?? []) {
      const option = chosen.get(craftable);
      const selected = option ? option.getParamDescription() : systemChoices.get(craftable);
      if (!selected) {
        continue;
      }
      params[craftKey(craftIndex, 'slot')] = slot;
      params[craftKey(craftIndex, 'system')] = craftable.name;
      params[craftKey(craftIndex, 'selected')] = selected;
      craftIndex++;
      pieces += option ? 1 : 0;
    }
    usedAugments.clear();
    systemChoices.clear();

    const host = slot === 'Weapon' ? weaponFiligree : wornItem.minorArtifact ? artifactFiligree : null;
    if (host && wornItem.filigrees.length) {
      for (const filigree of wornItem.filigrees) {
        if (!filigree) {
          continue;
        }
        const choice = filigreeChoiceFor(filigree, index);
        if (choice) {
          host.push(choice);
          pieces++;
        } else {
          missed.push(`${item.name}: ${filigree}`);
        }
      }
      const max = host === weaponFiligree ? MAX_WEAPON_FILIGREE_SLOTS : MAX_ARTIFACT_FILIGREE_SLOTS;
      if (wornItem.filigrees.length < max) {
        unlocked[host === weaponFiligree ? 'weapon' : 'artifact'] = wornItem.filigrees.length;
      }
    }
  }

  const filigree = serializeFiligreeLoadout({
    weapon: weaponFiligree,
    artifact: artifactFiligree,
    ...(Object.keys(unlocked).length ? { unlocked } : {})
  });
  if (filigree) {
    params[FILIGREE_KEY] = filigree;
  }
  return { params, items, pieces, missed };
}

/** An effect as the game names it: "Melee Alacrity +15%" is Melee Alacrity, 15; "Legendary Dust" has no value. */
interface WornEffect {
  text: string;
  /** The affix it is, as the data names it, and the bonus type when the name says ("Insightful"). */
  name: string;
  type?: string;
  value?: number;
}

export function wornEffect(text: string, data: Pick<LoadoutData, 'canonicalAffix'>): WornEffect {
  const match = /^(.+?)\s*([+-]\d+(?:\.\d+)?)%?$/.exec(text.trim());
  const name = (match ? match[1] : text).trim();
  const insightful = /^Insightful (.+)$/.exec(name);
  return {
    text,
    name: data.canonicalAffix(insightful ? insightful[1] : name),
    ...(insightful ? { type: 'Insight' } : {}),
    ...(match ? { value: Number(match[2]) } : {})
  };
}

function effectGives(effect: WornEffect, affix: { name: string, type: string, value: number | string }): boolean {
  if (effect.name !== affix.name || (effect.type && effect.type !== affix.type)) {
    return false;
  }
  return affix.type === 'Bool' ? effect.value === undefined || effect.value === 1 : effect.value === Number(affix.value);
}

/**
 * The option of each slot that gives the most of the effects, each effect used once: how an
 * Essence Crafted item's Prefix, Suffix and Extra are read back from what it does.
 */
function optionsByEffects(craftables: readonly Craftable[], effects: readonly WornEffect[]): {
  chosen: Map<Craftable, CraftableOption>, used: Set<WornEffect>
} {
  const chosen = new Map<Craftable, CraftableOption>();
  const used = new Set<WornEffect>();
  for (const craftable of craftables) {
    let best: { option: CraftableOption, effects: WornEffect[] } | undefined;
    for (const option of craftable.options) {
      if (!option.affixes?.length) {
        continue;
      }
      const matched: WornEffect[] = [];
      for (const affix of option.affixes) {
        const effect = effects.find(e => !used.has(e) && !matched.includes(e) && effectGives(e, affix));
        if (!effect) {
          break;
        }
        matched.push(effect);
      }
      if (matched.length === option.affixes.length && matched.length > (best?.effects.length ?? 0)) {
        best = { option, effects: matched };
      }
    }
    if (best) {
      chosen.set(craftable, best.option);
      best.effects.forEach(effect => used.add(effect));
    }
  }
  return { chosen, used };
}

/**
 * A worn item the planner has no item of that name for, read as Essence Crafted: the game names
 * those for their Prefix and Suffix ("Rapid 15 Gloves of Resistance 11"), and Trove doesn't say
 * an item is crafted. The slot's Essence Crafting item, at the item's level, whose options give
 * the most of its effects; none when none gives any. What's left over is reported, but only
 * effects with a value: the rest ("Symphony of the Fey") are rarely bonuses.
 */
function essenceCraftedFor(slot: string, worn: TroveWornItem, data: LoadoutData): {
  item: Item, chosen: Map<Craftable, CraftableOption>, unplaced: string[]
} | undefined {
  if (!worn.minimumLevel || !worn.effects?.length) {
    return undefined;
  }
  const effects = worn.effects.map(text => wornEffect(text, data));
  let best: { item: Item, chosen: Map<Craftable, CraftableOption>, used: Set<WornEffect> } | undefined;
  for (const item of data.essenceCraftedItems(slot, worn.minimumLevel)) {
    const slots = (item.crafting ?? []).filter(craftable => ['Prefix', 'Suffix', 'Extra'].includes(craftable.name));
    const { chosen, used } = optionsByEffects(slots, effects);
    if (used.size > (best?.used.size ?? 0)) {
      best = { item, chosen, used };
    }
  }
  return best && {
    item: best.item,
    chosen: best.chosen,
    unplaced: effects.filter(effect => !best.used.has(effect) && effect.value !== undefined).map(effect => effect.text)
  };
}

/**
 * What a named item's crafting the game shows only as an effect holds: Sealed in Fire's power,
 * once unsealed, is "Legendary Dust" among the item's effects, not in a slot. For each system
 * nothing else chose, the option named as an effect is, or whose one bonus an effect gives; an
 * effect the item gives anyway (one of its own affixes) isn't taken for crafting.
 */
function effectChoices(item: Item, effectNames: readonly string[], chosen: ReadonlyMap<Craftable, CraftableOption>,
    data: LoadoutData): Map<Craftable, CraftableOption> {
  const choices = new Map<Craftable, CraftableOption>();
  const effects = effectNames.map(text => wornEffect(text, data))
    .filter(effect => !item.affixes.some(affix => effectGives(effect, affix)));
  const used = new Set<WornEffect>();
  for (const craftable of item.crafting ?? []) {
    if (chosen.has(craftable) || craftable.isColoredAugmentSystem || craftable.hasCraftingSystemOptions()) {
      continue;
    }
    for (const option of craftable.options) {
      const effect = effects.find(e => !used.has(e) && (
        option.name ? key(option.name) === key(e.text) : option.affixes?.length === 1 && effectGives(e, option.affixes[0])));
      if (effect) {
        choices.set(craftable, option);
        used.add(effect);
        break;
      }
    }
  }
  return choices;
}

function slotLabel(slot: string): string {
  return slot === 'Ring1' ? 'Ring 1' : slot === 'Ring2' ? 'Ring 2' : slot;
}
