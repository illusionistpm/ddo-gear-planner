import { Affix } from '../affixes/affix';
import { AffixService } from '../affixes/affix.service';
import { BuildView, countSets, valuesForAffixType } from '../affixes/build-totals';
import { combineBonusTypeValues, isSummedBonusType } from '../affixes/summed-bonus-types';
import { isAugmentSystemName } from '../gear/augment-slots';
import { Craftable } from '../gear/craftable';
import { FILIGREE_ONLY_BONUS_TYPES } from '../gear/filigree';
import { CraftableOption } from '../gear/craftable-option';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { isOptionHiddenByPacks } from '../gear/pack-filter';
import { goalScale } from './goal-scale';
import { WEAPON_EFFECT_VALUES, WeaponEffectCategory, WeaponEffectKind } from './weapon-effect-values';

/**
 * Scores a slot's candidate items for the suggestion drawer: what each would add to the build's
 * tracked affixes, in total value, once augments are accounted for.
 *
 * Total value is what the earlier scorer added up: each tracked affix is worth its weight in all,
 * and a bonus type counts for its share of the affix's best total. What changed is how sources are
 * credited (docs/suggestions-analysis.md, "Scorer v2"):
 *
 *  - The build's own empty crafting slots are filled first, greedily. A need an equipped item's open
 *    augment slot can carry stops counting for a candidate that carries it natively - Speed, which a
 *    level-8 Topaz gives almost anywhere, was the most over-suggested affix.
 *  - A candidate's own empty crafting slots count for what they would add, set-granting options (Lost
 *    Purpose, set augments) included, by the set bonus the extra piece would unlock.
 *  - Until the build has a minor artifact, one is assumed: endgame builds all wear one, and nearly
 *    all of those carry Blue, Green and Yellow augment slots. An artifact candidate is scored
 *    without that stand-in, since it would replace it.
 *
 *  - While the slots still open are expected to bring Colorless and coloured augment slots of their
 *    own (expectedAugmentCraftables), a candidate's own are left empty in what the drawer shows, so
 *    the first items don't each come with a Diamond of Constitution. What they'd add still counts.
 *    Counting those expected slots in the score too (`expectedAugments`) ranked players' own items
 *    lower early in a build, so it's off (docs/suggestions-analysis.md, "Expected augments and rare
 *    needs").
 *  - A need few items carry near its best, and no augment, counts RARE_NEED_FACTOR times
 *    (isRareNeed): it can't be had just anywhere, so the item that has it should come first.
 *  - A stat given in points and in percent (False Life, Armor Class) is one goal, a percent worth what
 *    it adds to the character's stat (goal-scale.ts).
 *  - Basic's seldom-filled utility effects count for a quarter (UTILITY_AFFIXES).
 *  - What a candidate's own crafting slots add counts for three quarters (OWN_CRAFTING_CREDIT).
 *  - For a build that fights with weapons, a weapon's [W] counts too (weaponDiceCredit): it is most of
 *    what separates an endgame weapon from an older one, and no affix carries it. It's a penalty for
 *    [W] below the best available, so it never lifts a weapon over a shield.
 *  - Effects only weapons carry count too, untracked, at what they add to the build's damage
 *    (weapon-effect-values.ts): Legendary Green Steel's, crowd control, large damage over time.
 *  - An affix counts against the best that gear can reach (itemReachableBest), not the best with
 *    filigree: no item carries a Filigree or Filigree Set bonus, and those were 73% of Melee Power's best.
 *  - Affixes that multiply or add to weapon damage (DAMAGE_PERCENT_PER_POINT) count for the damage they
 *    add, at DAMAGE_AFFIX_CREDIT of the rate the [W] credit uses, not as a share of their best.
 *
 * In a simulation, against an expert's priorities and against 1,316 slots of players' saved builds,
 * this beat the earlier scorer (docs/suggestions-analysis.md), and it is quicker. Crafting rules that span slots
 * (one of each Slaver's affix, say) aren't modelled, so the augment filling is optimistic.
 */

/**
 * Basic-bundle utility effects that saved endgame builds track but seldom fill (under 35% of the
 * builds tracking each cover it; Concealment 13%), and that an expert's priority lists leave out.
 * Concealment, a single bonus type, would otherwise give a whole affix's worth from one item and
 * crowd the suggestions. They count at UTILITY_WEIGHT of the usual.
 */
export const UTILITY_AFFIXES: ReadonlySet<string> = new Set([
  'Concealment', 'Immunity to Fear', 'Heroic Inspiration', 'Undying', 'Feather Falling', 'Incorporeality',
]);
export const UTILITY_WEIGHT = 0.25;

/**
 * What a candidate's own empty crafting slots count for, against its built-in affixes. At full
 * credit, items that are mostly crafting slots - the Lamordian, Downcast and Gravekeeper helms and
 * cloaks (five slots each, near-identical), The Anguished Mind (seven, no affixes) - filled the top
 * 20 and pushed out the items players actually wear: Helm, top 20 61% against the old scorer's 66%.
 * At 0.75 it's 68%, and every slot, the simulation and the expert check gain or hold
 * (docs/suggestions-analysis.md, "Why Helm did worse"). The greedy fill is optimistic anyway: it
 * ignores crafting rules that span slots, and what the crafting costs.
 */
export const OWN_CRAFTING_CREDIT = 0.75;

/**
 * A need is rare when at most RARE_ITEM_COUNT items carry it at RARE_NEAR_BEST of its best value or
 * more, or they fit at most RARE_SLOT_COUNT slots, and no augment reaches that. That rule matches an
 * expert's "hard to find" calls on 92 of 100 effects, where counting open slots matched 49
 * (docs/suggestions-analysis.md, "Checking against an expert"). A rare need counts RARE_NEED_FACTOR.
 */
export const RARE_NEED_FACTOR = 1.5;
const RARE_NEAR_BEST = 0.7;
const RARE_ITEM_COUNT = 25;
const RARE_SLOT_COUNT = 3;

/**
 * The slots whose open augment slots are expected (see expectedAugmentCraftables). Weapon, Offhand
 * and Quiver are left out: they're chosen for the weapon, and a two-hander leaves the offhand empty.
 */
const EXPECTED_AUGMENT_SLOTS = new Set(['Armor', 'Belt', 'Boots', 'Bracers', 'Cloak', 'Gloves', 'Goggles', 'Helm',
  'Necklace', 'Ring1', 'Ring2', 'Trinket']);
/** Items within this many levels of the filter's maximum stand for what a slot will hold. */
const EXPECTED_AUGMENT_LEVEL_WINDOW = 5;

export function utilityWeightFactor(affixName: string): number {
  return UTILITY_AFFIXES.has(affixName) ? UTILITY_WEIGHT : 1;
}

/** Tracking any of these marks a build that fights with weapons, whose weapon's [W] counts. */
export const WEAPON_BUILD_AFFIXES: ReadonlySet<string> = new Set(['Melee Power', 'Ranged Power', 'Doublestrike', 'Doubleshot']);
/**
 * The die one [W] is rolled with, for scoring: a d8's 4.5 on average. A fixed die, not the weapon's
 * own, so that weapon types - the build's choice, made for its feats - aren't ranked by their dice: a
 * falchion would otherwise always beat a rapier. The bonus inside the brackets is the weapon's own
 * (weaponDiceDamage): Legendary Cataclysmic's 5.8[1d10+3] is 5.8 a hit over Calamitous's 5.8[1d10+2].
 */
export const REFERENCE_DIE_AVERAGE = 4.5;
/** Damage per hit from 2 points of the attribute a weapon uses: the unit a [W] is valued in. */
const ATTRIBUTE_POINTS_PER_DAMAGE = 2;
/** The damage of an endgame hit the effect table's percentages are taken of: 1% is 1 damage. */
const REFERENCE_HIT_DAMAGE = 100;
/** Tracking any of these, or any spell power or lore, marks a build that casts, which magical weapon effects help. */
export const CASTER_BUILD_AFFIXES: ReadonlySet<string> = new Set(['Spellcraft', 'Wizardry', 'Spell Penetration',
  'Magical Efficiency', 'Potency']);

export function isCasterAffix(affix: string): boolean {
  return CASTER_BUILD_AFFIXES.has(affix) || / (Spell Power|Lore)$/.test(affix);
}

/**
 * An affix's best total over the bonus types items can give: the Filigree and Filigree Set types, which
 * only filigree gives, left out. What a tracked affix's value from items is measured against.
 */
export function itemReachableBest(gearDB: GearDbService, affix: string): number {
  let total = 0;
  for (const type of gearDB.affixToBonusTypes.get(affix)?.keys() ?? []) {
    const best = gearDB.getBestValueForAffixType(affix, type);
    if (best > 0 && !FILIGREE_ONLY_BONUS_TYPES.has(type)) {
      total += best;
    }
  }
  return total;
}

/**
 * What one point of each affix that scales weapon damage adds to it, in % of an endgame build's damage.
 * The reference build: a 100-damage hit before Melee Power (as REFERENCE_HIT_DAMAGE), about 250 Melee
 * Power and 270 Ranged Power in all, 90% Doublestrike and 70% Doubleshot, and a quarter of hits
 * critical at x3.5.
 *
 *  - Melee and Ranged Power multiply the hit by (1 + power / 100), and Doublestrike and Doubleshot by
 *    (1 + chance / 100), so a point adds 100 / (100 + total)% - less the more the build already has.
 *    Valued as 1% a point, Melee Power would be worth 2 Strength.
 *  - Deadly is 1 damage on every hit: 1%.
 *  - Seeker is 1 damage on critical hits only, before the multiplier: 0.25 x 3.5 = 0.875 a hit, against
 *    Deadly's 0.75 + 0.875 = 1.625, so 0.54%.
 *
 * Spell power, lore and critical damage aren't here: casting stats aren't damage, so there's no rate to
 * compare them with, and raising them made saved builds' casters agree with the suggestions less
 * (docs/suggestions-analysis.md, "Damage affixes"). Accuracy and Armor-Piercing only help up to a
 * threshold the monster sets, and Sneak Attack only when sneak attacking.
 */
export const DAMAGE_PERCENT_PER_POINT: ReadonlyMap<string, number> = new Map([
  ['Melee Power', 100 / (100 + 250)],
  ['Ranged Power', 100 / (100 + 270)],
  ['Doublestrike', 100 / (100 + 90)],
  ['Doubleshot', 100 / (100 + 70)],
  ['Deadly', 1],
  ['Seeker', 0.875 / 1.625],
]);

/**
 * What a % of damage from a DAMAGE_PERCENT_PER_POINT affix counts for, as a share of the rate the [W]
 * credit values damage at (2 points of Strength per damage). At 0.5, 1% counts as 1 Strength point.
 * At the full rate, saved builds' choices agreed less, and the synthetic builds traded away most of
 * their Fortification for damage; at 0.25 they agreed less too (docs/suggestions-analysis.md).
 */
export const DAMAGE_AFFIX_CREDIT = 0.5;

/**
 * The score per % of damage from a DAMAGE_PERCENT_PER_POINT affix: DAMAGE_AFFIX_CREDIT of 2 Strength
 * points, at Strength's score per point. `filigreeInBest` takes Strength's best with filigree, as the
 * scorer did before itemReachableBest.
 */
function damageAffixPerPercent(gearDB: GearDbService, credit: number, filigreeInBest: boolean): number {
  const fullBest = gearDB.getBestValueForAffix('Strength');
  const best = filigreeInBest ? fullBest : itemReachableBest(gearDB, 'Strength');
  return best > 0 ? credit * ATTRIBUTE_POINTS_PER_DAMAGE * gearDB.getAffixWeight('Strength', fullBest) / best : 0;
}

/**
 * Score per attribute point, at Strength's weight: the unit the [W] and weapon effect credits are in.
 * It still measures Strength against its best with filigree: those credits were tuned at that rate.
 */
function perAttributePoint(gearDB: GearDbService): number {
  const best = gearDB.getBestValueForAffix('Strength');
  return best > 0 ? gearDB.getAffixWeight('Strength', best) / best : 0;
}

/**
 * The score per 1% of damage a weapon effect adds: 1 damage on a REFERENCE_HIT_DAMAGE hit, as the
 * attribute points that add as much, the same rate the [W] credit uses.
 */
export function perDamagePercent(gearDB: GearDbService): number {
  return ATTRIBUTE_POINTS_PER_DAMAGE_PERCENT * perAttributePoint(gearDB);
}

/** The attribute points that add as much damage as 1% does: 1 damage on a REFERENCE_HIT_DAMAGE hit. */
export const ATTRIBUTE_POINTS_PER_DAMAGE_PERCENT = REFERENCE_HIT_DAMAGE / 100 * ATTRIBUTE_POINTS_PER_DAMAGE;

/**
 * A weapon's [W] damage for scoring: its [W] times the reference die plus its own bonus inside the
 * brackets ("5.8[1d10+3]" is 5.8 x (4.5 + 3)). 0 without dice.
 */
export function weaponDiceDamage(item: Item): number {
  if (!item.damage) {
    return 0;
  }
  const bonus = /([+-]\d+)$/.exec(item.damage.dice);
  return item.damage.w * (REFERENCE_DIE_AVERAGE + (bonus ? Number(bonus[1]) : 0));
}

/**
 * What a weapon's [W] is worth to the score of a build that fights with weapons, in the score's own
 * units: its damage (weaponDiceDamage), as the attribute points that would add as much, at
 * Strength's weight. One [W] of a 1d8+2 is 13 points of the attribute, about 0.8 at cap.
 *
 * It's measured against the best within the filters, so it's 0 for the best weapons and a
 * penalty below them, never a bonus: an Offhand's shields, orbs and rune arms have no [W], and a
 * bonus every weapon got would bury them (in players' saved builds it took the Offhand they chose
 * from rank 147 to 732 on average).
 */
export function weaponDiceCredit(gearDB: GearDbService): (item: Item) => number {
  const perDamage = ATTRIBUTE_POINTS_PER_DAMAGE * perAttributePoint(gearDB);
  let best = 0;
  for (const item of gearDB.getFilteredGearBySlot('Weapon') ?? []) {
    best = Math.max(best, weaponDiceDamage(item));
  }
  return item => item.damage ? (weaponDiceDamage(item) - best) * perDamage : 0;
}

/** What the scorer reads from the planner. */
export interface SuggestionScorerInputs {
  view: BuildView;
  affixSvc: AffixService;
  gearDB: GearDbService;
  /** Each slot and its item, for set counting. */
  slots: Iterable<[string, Item | null]>;
  /** The tracked affixes. */
  tracked: Iterable<string>;
  /** Bonus types the player ignores for an affix. */
  isIgnored(affixName: string, bonusType: string): boolean;
  /**
   * Whether these affixes (a crafting option's) carry one the player banned: such an option is
   * never put in a crafting slot, the build's own or a candidate's. Absent: nothing is banned.
   */
  isBanned?: (affixes: ReadonlyArray<Affix>) => boolean;
  maxLevel: number;
  hiddenPacks: ReadonlySet<string>;
  /** False leaves raid-only crafting options out of the crafting fill, as the raid filter hides raid loot (default true). */
  showRaidItems?: boolean;
  /** A factor on an affix's weight, for affixes to count for less than the usual (default: none). */
  weightFactor?: (affixName: string) => number;
  /** A factor on what a candidate's own empty crafting slots add (default OWN_CRAFTING_CREDIT). */
  ownCraftingCredit?: number;
  /** A factor on weaponDiceCredit (default 1), for the suggestion harness to tune it. */
  weaponDiceFactor?: number;
  /** A factor on the weapon effects' values (default 1), for the suggestion harness to tune them. */
  weaponEffectFactor?: number;
  /** A further factor per category of weapon effect (default 1), for the harness to weigh each apart. */
  weaponEffectCategoryFactor?: (category: WeaponEffectCategory) => number;
  /**
   * Fill the augment slots the open slots are expected to bring before scoring a candidate (default
   * false: players' builds agreed with it less).
   */
  expectedAugments?: boolean;
  /** Leave a candidate's Colorless and coloured slots empty while more of that colour are expected (default true). */
  deferGenericCrafting?: boolean;
  /** What a rare need counts for (default RARE_NEED_FACTOR; 1 turns it off). */
  rareNeedFactor?: number;
  /** What a goal with a percentage companion counts for (default PERCENT_GOAL_WEIGHTS); null scores the two apart, as before. */
  percentGoalWeights?: ReadonlyMap<string, number> | null;
  /**
   * What a % of damage from a DAMAGE_PERCENT_PER_POINT affix counts for (default DAMAGE_AFFIX_CREDIT).
   * null scores them as a share of their best, like any other affix, as before 2026-12-28.
   */
  damageAffixCredit?: number | null;
  /** Measure affixes against their best with filigree, and track filigree's bonus types, as before 2026-12-28 (default false). */
  filigreeInBest?: boolean;
}

/** The scorer options EquippedService.getSuggestionScorer passes through. */
export type SuggestionScorerOptions = Pick<SuggestionScorerInputs,
  'showRaidItems' | 'weightFactor' | 'ownCraftingCredit' | 'weaponDiceFactor' | 'weaponEffectFactor' | 'weaponEffectCategoryFactor'
  | 'expectedAugments' | 'deferGenericCrafting' | 'rareNeedFactor' | 'percentGoalWeights' | 'damageAffixCredit' | 'filigreeInBest'>;

interface Need {
  affix: string;
  type: string;
  best: number;
  /** What a need's value is divided by: 1 over the score a point of its affix is worth (affixScale). */
  scale: number;
  summed: boolean;
  /** For a weapon effect group's need (weaponEffectNeeds): its effects, by name, and their % of damage. */
  effects?: ReadonlyMap<string, number>;
}

/** Need index -> value an item, option or set bonus gives it. */
type Contribution = Map<number, number>;

interface Choice {
  contribution: Contribution;
  set: string;
  option: CraftableOption;
  /** The crafting system the option belongs to, for a craftable with systems; '' otherwise. */
  system: string;
}

/** An empty crafting slot of one item, with the options to try in it. */
interface Pending {
  craftable: Craftable;
  /** Its index in the item's crafting. */
  index: number;
  rules: CraftingRules;
  choices: Choice[];
}

/**
 * The crafting rules that span one item's slots, as the planner's UI applies them (Item.isCraftingSlotOpen,
 * Item.isOptionAllowed), tracked through a fill:
 *
 *  - A slot another slot's option can add (the Green, Orange or Purple slot a Legendary Alchemical Tier 3
 *    opens) is usable only once an option that adds it is chosen.
 *  - An option bound to other slots' element (Tier 3 takes Tier 1's or Tier 2's) needs one of them still
 *    empty or matching. Once chosen against empty ones, one of those must stay free for that element.
 */
export class CraftingRules {
  private readonly elements = new Map<string, string>();
  private readonly opened = new Set<string>();
  private readonly addable = new Set<string>();
  private readonly required: Array<{ systems: ReadonlyArray<string>; element: string }> = [];

  constructor(craftables: ReadonlyArray<Craftable>) {
    for (const craftable of craftables) {
      if (craftables.some(other => other !== craftable && other.canAddCraftingSystem(craftable.name))) {
        this.addable.add(craftable.name);
      }
    }
    for (const craftable of craftables) {
      const selected = craftable.selected;
      if (selected?.affixes.length || selected?.set) {
        this.choose(craftable, selected);
      }
    }
  }

  isOpen(craftable: Craftable): boolean {
    return !this.addable.has(craftable.name) || this.opened.has(craftable.name);
  }

  allows(craftable: Craftable, option: CraftableOption): boolean {
    if (option.elementFrom.length
      && !option.elementFrom.some(system => (this.elements.get(system) ?? option.element) === option.element)) {
      return false;
    }
    // Don't take the last slot a chosen element-bound option was counting on with another element.
    return this.required.every(({ systems, element }) => !systems.includes(craftable.name) || option.element === element
      || systems.some(system => system !== craftable.name && (this.elements.get(system) ?? element) === element));
  }

  choose(craftable: Craftable, option: CraftableOption) {
    if (option.element) {
      this.elements.set(craftable.name, option.element);
    }
    option.addsCrafting.forEach(name => this.opened.add(name));
    if (option.elementFrom.length && !option.elementFrom.some(system => this.elements.get(system) === option.element)) {
      this.required.push({ systems: option.elementFrom, element: option.element });
    }
  }
}

/** Whether an item's crafting rules bind this option (CraftingRules): it opens a slot, or has an element. */
function isRuleBound(option: CraftableOption): boolean {
  return option.addsCrafting.length > 0 || !!option.element;
}

/** A crafting option the scorer would put in one of an item's empty crafting slots. */
export interface SuggestedCraft {
  /** The slot's index in the item's `crafting`. */
  index: number;
  option: CraftableOption;
  system: string;
}

/** A crafting option for an empty crafting slot of an item the build already wears. */
export interface BuildCraft extends SuggestedCraft {
  /** The gear slot the item is in. */
  slot: string;
}

/**
 * Scores a candidate (see makeSuggestionScorer). `suggestedCrafting` says what it would put in the
 * candidate's empty crafting slots - the options the score counts - so the drawer can show them.
 * `buildCrafting` says what the scorer filled the rest of the build's empty crafting slots with before
 * scoring: the crafting slots view's Auto fill. Made for a slot no item is in, that's the whole build.
 */
export type SuggestionScorer = ((item: Item) => number) & {
  suggestedCrafting(item: Item): SuggestedCraft[];
  buildCrafting(): BuildCraft[];
};

/** How many of each crafting list's options to try per candidate, best first against the build. */
const CHOICES_PER_LIST = 12;

const PLANNED_ARTIFACT_SLOTS = 'Blue Augment Slot|Green Augment Slot|Yellow Augment Slot';

export function makeSuggestionScorer(inputs: SuggestionScorerInputs, slot: string): SuggestionScorer {
  const { affixSvc, gearDB } = inputs;
  const tracked = new Set(inputs.tracked);
  const weaponBuild = [...WEAPON_BUILD_AFFIXES].some(affix => tracked.has(affix));
  const casterBuild = [...tracked].some(isCasterAffix);
  const needs = [...trackedNeeds(inputs), ...(slot === 'Weapon' ? weaponEffectNeeds(inputs, tracked, weaponBuild, casterBuild) : [])];
  const weaponFactor = inputs.weaponDiceFactor ?? 1;
  const diceCredit = weaponDiceCredit(gearDB);
  const weaponCredit = weaponFactor && weaponBuild ? (item: Item) => diceCredit(item) * weaponFactor : () => 0;
  if (!needs.length) {
    return Object.assign((item: Item) => weaponCredit(item), { suggestedCrafting: () => [], buildCrafting: () => [] });
  }
  const byAffix = new Map<string, number[]>();
  needs.forEach((need, i) => byAffix.set(need.affix, [...(byAffix.get(need.affix) ?? []), i]));
  const indexOf = new Map(needs.map((need, i) => [`${need.affix}|${need.type}`, i]));
  /** Weapon effect -> its group's need index and its % of damage. */
  const effectIndex = new Map<string, { i: number; percent: number }>();
  needs.forEach((need, i) => need.effects?.forEach((percent, name) => effectIndex.set(name, { i, percent })));

  /** What `affixes` give the needs: an item's, flattened as the planner counts them. */
  const itemContribution = (affixes: ReadonlyArray<Affix>): Contribution => {
    const result: Contribution = new Map();
    for (const affix of affixSvc.flattenAffixGroups(affixes, true)) {
      const i = indexOf.get(`${affix.name}|${affix.type}`);
      if (i !== undefined && affix.value > 0) {
        result.set(i, needs[i].summed ? (result.get(i) ?? 0) + affix.value : Math.max(result.get(i) ?? 0, affix.value));
      }
    }
    for (const affix of affixes) {
      const effect = effectIndex.get(affix.name);
      if (effect) {
        result.set(effect.i, Math.max(result.get(effect.i) ?? 0, effect.percent));
      }
    }
    return result;
  };
  /** What a set bonus gives the needs: each member of a group at the group's value, as sets do. */
  const setContribution = (affixes: ReadonlyArray<Affix>): Contribution => {
    const result: Contribution = new Map();
    for (const affix of affixes) {
      for (const [affixName, indexes] of byAffix) {
        if (!affixSvc.resolvesToAffix(affix.name, affixName)) {
          continue;
        }
        for (const i of indexes) {
          if (needs[i].type === affix.type && affix.value > 0) {
            result.set(i, Math.max(result.get(i) ?? 0, affix.value));
          }
        }
      }
    }
    return result;
  };

  const perNeed = (i: number, value: number) => Math.min(value, needs[i].best) / needs[i].scale;
  const gainOf = (values: readonly number[], contribution: Contribution) => {
    let gain = 0;
    for (const [i, value] of contribution) {
      const next = needs[i].summed ? values[i] + value : Math.max(values[i], value);
      gain += perNeed(i, next) - perNeed(i, values[i]);
    }
    return gain;
  };
  const apply = (values: number[], contribution: Contribution) => {
    for (const [i, value] of contribution) {
      values[i] = needs[i].summed ? values[i] + value : Math.max(values[i], value);
    }
  };

  // The build without this slot's item: its set bonuses recounted without it.
  const others = Array.from(inputs.slots).filter(([s, item]) => s !== slot && item) as Array<[string, Item]>;
  const setsWithout = [...countSets(others)].map(([set, pieces]) => [set, gearDB.getSetBonus(set, pieces)] as [string, Affix[]]);
  const otherEffects = itemContribution(others.flatMap(([, item]) => affixSvc.getActiveAffixes(item)));
  const baseValues = needs.map((need, i) => need.effects ? otherEffects.get(i) ?? 0 : combineBonusTypeValues(need.type,
    valuesForAffixType(inputs.view, affixSvc, need.affix, need.type, { skipSlot: slot, setBonuses: setsWithout })
      .map(entry => entry.value)));

  const hideRaidOnly = inputs.showRaidItems === false
    ? (option: CraftableOption) => gearDB.quests.isRaidOnly(option.quests)
    : () => false;
  const isBanned = inputs.isBanned;
  const isBannedOption = isBanned ? (option: CraftableOption) => isBanned(option.affixes) : () => false;
  const choiceCache = new Map<string, Choice[]>();
  const choicesFor = (craftable: Craftable): Choice[] => {
    const key = [craftable.name, craftable.craftingSystemOptions.join(','), craftable.options.length,
      craftable.options[1]?.name ?? '', craftable.options[craftable.options.length - 1]?.name ?? ''].join('|');
    let choices = choiceCache.get(key);
    if (!choices) {
      choices = optionsOf(craftable, inputs.maxLevel, inputs.hiddenPacks, option => hideRaidOnly(option) || isBannedOption(option))
        .map(({ option, system }) => ({ contribution: itemContribution(option.affixes), set: option.set, option, system }))
        .filter(choice => choice.contribution.size > 0 || choice.set);
      choiceCache.set(key, choices);
    }
    return choices;
  };

  /** A slot the player has given a colour (or crafting system) but nothing in yet keeps it. */
  const choicesWithinSystem = (craftable: Craftable): Choice[] => {
    const system = craftable.selectedCraftingSystemName;
    return system ? choicesFor(craftable).filter(choice => !choice.system || choice.system === system) : choicesFor(craftable);
  };

  const otherSetNames = others.flatMap(([, item]) => item.getSets() ?? []);
  /** What a set choice adds: the bonuses every set reaches with `sets` counted too. */
  const setGainCache = new Map<string, Contribution>();
  const setGain = (sets: string[]): Contribution => {
    const key = sets.slice().sort().join('|');
    const cached = setGainCache.get(key);
    if (cached) {
      return cached;
    }
    const merged: Contribution = new Map();
    const counts = new Map<string, number>();
    [...otherSetNames, ...sets].forEach(set => counts.set(set, (counts.get(set) ?? 0) + 1));
    for (const set of new Set(sets)) {
      for (const [i, value] of setContribution(gearDB.getSetBonus(set, counts.get(set) ?? 0))) {
        merged.set(i, Math.max(merged.get(i) ?? 0, value));
      }
    }
    setGainCache.set(key, merged);
    return merged;
  };

  /**
   * Fills empty crafting slots greedily: repeatedly the (slot, option) that gains most, until none
   * does, within each item's crafting rules (CraftingRules). `values` and `sets` gain what is chosen;
   * `picked` hears of each choice.
   */
  const fillGreedily = (values: number[], pending: Pending[], sets: string[],
                        picked?: (entry: Pending, choice: Choice, contribution: Contribution) => void) => {
    pending = pending.slice();
    while (pending.length) {
      let best: { p: number; choice: Choice; contribution: Contribution; gain: number } | null = null;
      for (let p = 0; p < pending.length; p++) {
        const entry = pending[p];
        if (!entry.rules.isOpen(entry.craftable)) {
          continue;
        }
        for (const choice of entry.choices) {
          if (!entry.rules.allows(entry.craftable, choice.option)) {
            continue;
          }
          const contribution = choice.set ? merge(choice.contribution, setGain([...sets, choice.set])) : choice.contribution;
          // An option that opens a slot is worth what that slot could then add, too.
          const gain = gainOf(values, contribution) + openedGain(values, contribution, entry, choice.option, pending);
          if (gain > 1e-9 && (!best || gain > best.gain)) {
            best = { p, choice, contribution, gain };
          }
        }
      }
      if (!best) {
        break;
      }
      const entry = pending[best.p];
      apply(values, best.contribution);
      if (best.choice.set) {
        sets.push(best.choice.set);
      }
      entry.rules.choose(entry.craftable, best.choice.option);
      picked?.(entry, best.choice, best.contribution);
      pending.splice(best.p, 1);
    }
  };
  /** The most a slot `option` opens on the item could add on top of `contribution`. */
  const openedGain = (values: number[], contribution: Contribution, entry: Pending, option: CraftableOption,
                      pending: Pending[]): number => {
    if (!option.addsCrafting.length) {
      return 0;
    }
    const after = values.slice();
    apply(after, contribution);
    let total = 0;
    for (const name of option.addsCrafting) {
      const opened = pending.find(other => other.rules === entry.rules && other.craftable.name === name
        && !entry.rules.isOpen(other.craftable));
      let bestGain = 0;
      for (const choice of opened?.choices ?? []) {
        if (!choice.set) {
          bestGain = Math.max(bestGain, gainOf(after, choice.contribution));
        }
      }
      total += bestGain;
    }
    return total;
  };
  /** An item's empty crafting slots, each with the options to try in it. */
  const pendingOf = (craftables: ReadonlyArray<Craftable>, choicesOf: (craftable: Craftable) => Choice[]): Pending[] => {
    const rules = new CraftingRules(craftables);
    return craftables
      .map((craftable, index) => ({ craftable, index, rules, choices: [] as Choice[] }))
      .filter(entry => !entry.craftable.selected?.affixes.length && !entry.craftable.selected?.set)
      .map(entry => ({ ...entry, choices: choicesOf(entry.craftable) }));
  };
  /** Fills the empty crafting slots of `items` (their craftables), returning the values reached. */
  const fill = (start: number[], items: ReadonlyArray<ReadonlyArray<Craftable>>,
                picked?: (entry: Pending, choice: Choice) => void): number[] => {
    const values = start.slice();
    fillGreedily(values, items.flatMap(craftables => pendingOf(craftables, choicesWithinSystem)), [], picked);
    return values;
  };

  const craftableSlots = new Map(others.flatMap(([s, item]) => (item.crafting ?? []).map(craftable => [craftable, s] as const)));
  const buildPicks: BuildCraft[] = [];
  const filledBase = fill(baseValues, others.map(([, item]) => item.crafting ?? []), (entry, choice) =>
    buildPicks.push({ slot: craftableSlots.get(entry.craftable) ?? '', index: entry.index, option: choice.option, system: choice.system }));
  const hasArtifact = others.some(([, item]) => item.artifact);
  const stand = hasArtifact ? null : plannedArtifactCraftables(gearDB);
  let artifactBase = filledBase;
  let plannedBase = stand ? fill(filledBase, [stand]) : filledBase;
  // While more Colorless and coloured slots are coming, a candidate's own are left empty in what the
  // drawer shows: what they'd add still counts, but which gem goes where is better settled once the
  // gear is (see expectedAugmentCraftables).
  const open = Array.from(inputs.slots).filter(([s, item]) => s !== slot && !item).map(([s]) => s);
  const forArtifact = expectedAugmentCraftables(gearDB, open, false);
  const forPlanned = stand ? expectedAugmentCraftables(gearDB, open, true) : forArtifact;
  // Only colours more are coming of: a weapon's Orange or Purple slot is filled as before.
  const deferring = inputs.deferGenericCrafting ?? true;
  const artifactDefers = new Set(deferring ? forArtifact.map(craftable => craftable.name) : []);
  const plannedDefers = new Set(deferring ? forPlanned.map(craftable => craftable.name) : []);
  if (inputs.expectedAugments) {
    artifactBase = fill(filledBase, forArtifact.map(craftable => [craftable]));
    plannedBase = stand ? fill(plannedBase, forPlanned.map(craftable => [craftable])) : artifactBase;
  }

  // Only the options worth anything against the filled build can be worth anything to a candidate
  // (a candidate only raises values), and only the best few are tried per list. Set-granting options
  // are judged apart: what one is worth depends on the candidate's other pieces, so every one whose
  // set gives a tracked affix at some piece count is kept.
  const setMatters = new Map<string, boolean>();
  const setGivesTracked = (set: string) => {
    let matters = setMatters.get(set);
    if (matters === undefined) {
      matters = setContribution(gearDB.getSetBonus(set, 99)).size > 0;
      setMatters.set(set, matters);
    }
    return matters;
  };
  const shortlist = new Map<Choice[], Choice[]>();
  const shortlistFor = (craftable: Craftable, against: number[]): Choice[] => {
    const all = choicesFor(craftable);
    let short = shortlist.get(all);
    if (!short) {
      const plain = all
        .filter(choice => !choice.set)
        .map(choice => ({ choice, gain: gainOf(against, choice.contribution) }))
        .filter(entry => entry.gain > 1e-9)
        .sort((a, b) => b.gain - a.gain)
        .slice(0, CHOICES_PER_LIST)
        .map(entry => entry.choice);
      short = [...plain, ...all.filter(choice => choice.set && setGivesTracked(choice.set))];
      shortlist.set(all, short);
    }
    return short;
  };

  /** The candidate's values with its own crafting filled, and what was put where. */
  const evaluate = (item: Item): { base: number[]; uncrafted: number[]; values: number[]; crafts: SuggestedCraft[] } => {
    const base = item.artifact ? artifactBase : plannedBase;
    const fixed = base.slice();
    apply(fixed, itemContribution(affixSvc.getActiveAffixes(item)));
    const sets = [...(item.getSets() ?? [])];
    if (sets.length) {
      apply(fixed, setGain(sets));
    }

    // Its empty slots are filled as the build's are (fillGreedily): the best (slot, option) first, so
    // a slot doesn't take a bonus another slot of the same item gives better. Slot by slot, an
    // earlier slot's Stunning +17 was outranked by a later slot's Stunning +18.
    type Pick = { index: number; craftable: Craftable; choice: Choice; contribution: Contribution };
    const picks: Pick[] = [];
    const values = fixed.slice();
    fillGreedily(values, pendingOf(item.crafting ?? [], craftable => shortlistFor(craftable, base)), sets,
      (entry, choice, contribution) => picks.push({ index: entry.index, craftable: entry.craftable, choice, contribution }));

    // Greedy can't take a pick back: one that helped several needs at once (Well Rounded's +8 to
    // every ability) can end up outranked part by part by later picks (+15 Strength, +15
    // Constitution), leaving it doing nothing. So each ordinary pick is looked at again against
    // everything else the item gives, and swapped for whatever does more there. A pick the item's
    // crafting rules bind (CraftingRules: one that opens a slot, or has an element) is left alone,
    // as are such options as its replacement: swapping one could break those rules.
    const without = (skip: Pick | null) => {
      const result = fixed.slice();
      picks.forEach(pick => pick !== skip && apply(result, pick.contribution));
      return result;
    };
    for (let round = 0; round < 2; round++) {
      let changed = false;
      for (const pick of picks.filter(candidate => !candidate.choice.set && !isRuleBound(candidate.choice.option))) {
        const rest = without(pick);
        let best = { choice: pick.choice, contribution: pick.contribution, gain: gainOf(rest, pick.contribution) };
        for (const choice of shortlistFor(pick.craftable, base)) {
          if (choice.set || isRuleBound(choice.option)) {
            continue;
          }
          const gain = gainOf(rest, choice.contribution);
          if (gain > best.gain + 1e-9) {
            best = { choice, contribution: choice.contribution, gain };
          }
        }
        if (best.choice !== pick.choice) {
          pick.choice = best.choice;
          pick.contribution = best.contribution;
          changed = true;
        }
      }
      if (!changed) {
        break;
      }
    }

    // A pick still outranked by the rest is left out, one at a time, so of two that tie one stays.
    for (const pick of picks.slice()) {
      if (!pick.choice.set && !isRuleBound(pick.choice.option) && gainOf(without(pick), pick.contribution) <= 1e-9) {
        picks.splice(picks.indexOf(pick), 1);
      }
    }
    const defer = item.artifact ? artifactDefers : plannedDefers;
    const crafts = picks
      .filter(pick => !defer.has(pick.choice.system || pick.craftable.name))
      .map(pick => ({ index: pick.index, option: pick.choice.option, system: pick.choice.system }))
      .sort((a, b) => a.index - b.index);
    return { base, uncrafted: fixed, values: without(null), crafts };
  };

  const craftingCredit = inputs.ownCraftingCredit ?? OWN_CRAFTING_CREDIT;
  const rareFactor = inputs.rareNeedFactor ?? RARE_NEED_FACTOR;
  const factors = needs.map((need, i) => rareFactor !== 1 && isRareNeed(gearDB, need, i, itemContribution, affixSvc) ? rareFactor : 1);
  const score = (item: Item) => {
    const { base, uncrafted, values } = evaluate(item);
    let total = weaponCredit(item);
    for (let i = 0; i < needs.length; i++) {
      if (values[i] !== base[i]) {
        total += factors[i] * (perNeed(i, uncrafted[i]) - perNeed(i, base[i])
          + craftingCredit * (perNeed(i, values[i]) - perNeed(i, uncrafted[i])));
      }
    }
    return total;
  };
  return Object.assign(score, { suggestedCrafting: (item: Item) => evaluate(item).crafts, buildCrafting: () => buildPicks.slice() });
}

/**
 * What divides a tracked affix's value from items into its score: for an affix that scales weapon
 * damage, 1 over the damage a point adds (DAMAGE_PERCENT_PER_POINT); for any other, its goal's best
 * total over its weight (goalScale), the best being what gear can reach (itemReachableBest). 0 for an
 * affix items can't give.
 */
function affixScale(inputs: SuggestionScorerInputs, affix: string, tracked: ReadonlySet<string>): number {
  const { gearDB } = inputs;
  const factor = inputs.weightFactor?.(affix) ?? 1;
  const credit = inputs.damageAffixCredit === undefined ? DAMAGE_AFFIX_CREDIT : inputs.damageAffixCredit;
  const percent = DAMAGE_PERCENT_PER_POINT.get(affix);
  if (percent !== undefined && credit !== null) {
    const best = inputs.filigreeInBest ? gearDB.getBestValueForAffix(affix) : itemReachableBest(gearDB, affix);
    const perPoint = percent * damageAffixPerPercent(gearDB, credit, !!inputs.filigreeInBest) * factor;
    return best > 0 && perPoint > 0 ? 1 / perPoint : 0;
  }
  const bestOf = (name: string) => inputs.filigreeInBest ? gearDB.getBestValueForAffix(name) : itemReachableBest(gearDB, name);
  // The weight from the best with filigree, so that an affix stays a boolean (weight 0.5) or not as before.
  const weightOf = (name: string) => gearDB.getAffixWeight(name, gearDB.getBestValueForAffix(name));
  return goalScale(affix, bestOf, weightOf, name => tracked.has(name), inputs.maxLevel, inputs.percentGoalWeights) / factor;
}

function trackedNeeds(inputs: SuggestionScorerInputs): Need[] {
  const needs: Need[] = [];
  const tracked = new Set(inputs.tracked);
  for (const affix of tracked) {
    const types = inputs.gearDB.affixToBonusTypes.get(affix);
    const scale = types ? affixScale(inputs, affix, tracked) : 0;
    if (!types || !(scale > 0) || !Number.isFinite(scale)) {
      continue;
    }
    for (const type of types.keys()) {
      const best = inputs.gearDB.getBestValueForAffixType(affix, type);
      if (best > 0 && !inputs.isIgnored(affix, type) && (inputs.filigreeInBest || !FILIGREE_ONLY_BONUS_TYPES.has(type))) {
        needs.push({ affix, type, best, scale, summed: isSummedBonusType(type) });
      }
    }
  }
  return needs;
}

/**
 * A need per group of the weapon effects that help this build (WEAPON_EFFECT_VALUES) and no goal
 * tracks: worth the group's best effect, at perDamagePercent per % of damage. Physical effects help
 * builds that fight with weapons, magical ones builds that cast, and the rest both. Only for the
 * Weapon slot: in the Offhand they lifted every weapon over the shields, orbs and rune arms most
 * builds wear there (the saved builds' own Offhand fell from rank 90 to 203 among its type).
 */
function weaponEffectNeeds(inputs: SuggestionScorerInputs, tracked: ReadonlySet<string>, weaponBuild: boolean,
                           casterBuild: boolean): Need[] {
  const factor = inputs.weaponEffectFactor ?? 1;
  const perPercent = perDamagePercent(inputs.gearDB) * factor;
  const helps = (kind: WeaponEffectKind) => kind === 'physical' ? weaponBuild : kind === 'magical' ? casterBuild : weaponBuild || casterBuild;
  if (!(perPercent > 0)) {
    return [];
  }
  /** An effect valued as bonuses to tracked affixes, as the % of damage that scores the same. */
  const asPercent = (bonuses: ReadonlyArray<{ name: string; value: number }>) => bonuses.reduce((total, { name, value }) => {
    const best = inputs.gearDB.getBestValueForAffix(name);
    const scale = tracked.has(name) && best > 0 ? affixScale(inputs, name, tracked) : 0;
    if (!(scale > 0) || !Number.isFinite(scale)) {
      return total;
    }
    return total + Math.min(value, best) / scale;
  }, 0) / perPercent;
  const groups = new Map<string, Map<string, number>>();
  for (const [name, value] of WEAPON_EFFECT_VALUES) {
    const percent = (value.asAffixes ? asPercent(value.asAffixes) : value.percent) * (inputs.weaponEffectCategoryFactor?.(value.category) ?? 1);
    if (helps(value.kind) && !tracked.has(name) && percent > 0) {
      const group = value.group ?? name;
      groups.set(group, (groups.get(group) ?? new Map()).set(name, percent));
    }
  }
  return [...groups].map(([group, effects]) => ({
    affix: `Weapon effect: ${group}`, type: '', best: Math.max(...effects.values()), scale: 1 / perPercent, summed: false, effects,
  }));
}

function merge(a: Contribution, b: Contribution): Contribution {
  if (!b.size) {
    return a;
  }
  const merged: Contribution = new Map(a);
  for (const [i, value] of b) {
    merged.set(i, Math.max(merged.get(i) ?? 0, value));
  }
  return merged;
}

/** The options a craftable can take, across its crafting systems, within the filters and not otherwise excluded (raid-only, banned). */
function optionsOf(
  craftable: Craftable, maxLevel: number, hiddenPacks: ReadonlySet<string>, isExcluded: (option: CraftableOption) => boolean
): Array<{ option: CraftableOption; system: string }> {
  const usable = (option: CraftableOption) => (option.affixes.length > 0 || !!option.set)
    && option.isWithinMaxLevel(maxLevel) && !isOptionHiddenByPacks(option, hiddenPacks) && !isExcluded(option);
  if (!craftable.hasCraftingSystemOptions()) {
    return craftable.options.filter(usable).map(option => ({ option, system: '' }));
  }
  const options: Array<{ option: CraftableOption; system: string }> = [];
  for (const system of craftable.craftingSystemOptions) {
    const probe = craftable.clone();
    probe.selectCraftingSystem(system);
    options.push(...probe.options.filter(usable).map(option => ({ option, system })));
  }
  return options;
}

/**
 * A copy of `item` with `crafts` selected in its crafting slots: what the drawer shows, and equips,
 * for a suggestion. The gear database's item is left alone.
 */
export function withSuggestedCrafting(item: Item, crafts: ReadonlyArray<SuggestedCraft>): Item {
  // Always a copy, even with nothing to select: the drawer lets the player change the crafting
  // before equipping, and that must never touch the gear database's shared item.
  const copy = new Item(item);
  for (const { index, option, system } of crafts) {
    const craftable = copy.crafting?.[index];
    if (!craftable) {
      continue;
    }
    if (system) {
      craftable.selectCraftingSystem(system);
    }
    const match = craftable.options.find(candidate => candidate === option);
    if (match) {
      craftable.selected = match;
    }
  }
  return copy;
}

/** The Blue, Green and Yellow augment slots of a filtered minor artifact, or null if none has them. */
function plannedArtifactCraftables(gearDB: GearDbService): Craftable[] | null {
  for (const slot of gearDB.getSlots()) {
    for (const item of gearDB.getFilteredGearBySlot(slot) ?? []) {
      if (item.artifact && (item.crafting ?? []).map(c => c.name).sort().join('|') === PLANNED_ARTIFACT_SLOTS) {
        return item.crafting!;
      }
    }
  }
  return null;
}

/** See RARE_NEED_FACTOR. `contributionOf` gives what an item's own affixes give each need. */
function isRareNeed(gearDB: GearDbService, need: Need, i: number,
                    contributionOf: (affixes: ReadonlyArray<Affix>) => Contribution, affixSvc: AffixService): boolean {
  // The same for every drawer until the filters change, and the slowest part of making a scorer.
  let cache = rareNeedCache.get(gearDB.getFilteredGearScope());
  if (!cache || cache.affixSvc !== affixSvc) {
    cache = { affixSvc, rare: new Map() };
    rareNeedCache.set(gearDB.getFilteredGearScope(), cache);
  }
  const key = `${need.affix}|${need.type}|${need.best}`;
  let rare = cache.rare.get(key);
  if (rare === undefined) {
    rare = computeRareNeed(gearDB, need, i, contributionOf);
    cache.rare.set(key, rare);
  }
  return rare;
}

const rareNeedCache = new WeakMap<object, { affixSvc: AffixService; rare: Map<string, boolean> }>();

function computeRareNeed(gearDB: GearDbService, need: Need, i: number,
                         contributionOf: (affixes: ReadonlyArray<Affix>) => Contribution): boolean {
  const near = RARE_NEAR_BEST * need.best;
  const augmentable = gearDB.findAugmentsWithAffixAndType(need.affix, need.type)
    .some(craftable => craftable.options.some(option =>
      option.affixes.some(affix => affix.type === need.type && Number(affix.value) >= near)));
  if (augmentable) {
    return false;
  }
  // Rings are listed under both Ring1 and Ring2, so count each item once.
  const strong = new Map<string, string>();
  for (const item of gearDB.findGearWithAffixAndType(need.affix, need.type)) {
    if (!strong.has(item.name) && (contributionOf(item.affixes).get(i) ?? 0) >= near) {
      strong.set(item.name, item.slot.replace(/\d$/, ''));
    }
  }
  return strong.size <= RARE_ITEM_COUNT || new Set(strong.values()).size <= RARE_SLOT_COUNT;
}

/**
 * Stand-ins for the Colorless and coloured augment slots the `open` slots' items will bring: for
 * each colour, the number of open slots times the share of near-top-level items there with that
 * colour, rounded down. While a minor artifact is planned for, it takes one of those slots, so the
 * count is scaled by (n - 1) / n. Rounding down keeps it on the safe side: the fill ignores which
 * item a slot would sit on.
 */
function expectedAugmentCraftables(gearDB: GearDbService, open: string[], planningArtifact: boolean): Craftable[] {
  const counted = open.filter(slot => EXPECTED_AUGMENT_SLOTS.has(slot));
  if (!counted.length) {
    return [];
  }
  const minLevel = gearDB.getMaxLevelFilter() - EXPECTED_AUGMENT_LEVEL_WINDOW;
  const expected = new Map<string, number>();
  const craftables = new Map<string, Craftable>();
  for (const slot of counted) {
    const items = (gearDB.getFilteredGearBySlot(slot) ?? [])
      .filter(item => !item.artifact && item.ml >= minLevel && !item.isGeneratedEssenceCraftingBlank());
    for (const item of items) {
      for (const craftable of new Set(item.crafting ?? [])) {
        if (isGenericAugment(craftable.name)) {
          expected.set(craftable.name, (expected.get(craftable.name) ?? 0) + 1 / items.length);
          if (!craftables.has(craftable.name)) {
            craftables.set(craftable.name, craftable);
          }
        }
      }
    }
  }
  const scale = planningArtifact ? (counted.length - 1) / counted.length : 1;
  const result: Craftable[] = [];
  for (const [name, count] of expected) {
    for (let n = Math.floor(count * scale + 1e-9); n > 0; n--) {
      result.push(craftables.get(name)!);
    }
  }
  return result;
}

const SUN_MOON = new Set(['Sun Augment Slot', 'Moon Augment Slot']);

/** A Colorless or coloured augment slot: one most items have, unlike Sun and Moon. */
function isGenericAugment(system: string): boolean {
  return isAugmentSystemName(system) && !SUN_MOON.has(system);
}
