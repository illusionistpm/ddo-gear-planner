import questData from '@data/quests.json';

import { RawEssenceCraftingData } from './game-data-types';

/**
 * How the Masterworks curses' "as if the item were N levels higher" is estimated.
 *
 * Most level-scaled effects on named items follow one value-by-ML curve per effect, the same
 * one Essence Crafting uses (data/essence-crafting.json's `progression`). An item whose value
 * sits on its curve at its ML is taken to scale with the curse: its value at ML + N. A value
 * off the curve is left alone - Update 67's notes say some older items and effects can't be
 * magnified, and in item data those are the ones with fixed values. Players' reports of
 * cursed items match this, past ML 36 too (see the forum's "Level 37 and 38 Stat Sharing").
 */

/** Effects whose item data names them differently from Essence Crafting, or that it lacks: their curve. */
const ALIASES: ReadonlyArray<{ name: string; type: string; curve: string }> = [
  { name: 'Fortitude Save', type: 'Resistance', curve: 'Fortitude' },
  { name: 'Reflex Save', type: 'Resistance', curve: 'Fortitude' },
  { name: 'Will Save', type: 'Resistance', curve: 'Fortitude' },
  { name: 'Spell Save', type: 'Resistance', curve: 'Spell Saves' },
  { name: 'Armor Class', type: 'Natural', curve: 'Natural Armor' },
  { name: 'Armor Class', type: 'Deflection', curve: 'Resistance' },
  { name: 'Electric Absorption', type: 'Enhancement', curve: 'Electricity Absorption' },
  { name: 'Parrying', type: 'Insight', curve: 'Parrying' },
];

/** Universal Spell Power on implements is the item's ML; Essence Crafting has no curve for it. */
const ML_CURVE = { name: 'Universal Spell Power', type: 'Implement' };

/** The highest ML a curve is extended to: an ML 36 item with Major Masterworks, with room to spare. */
export const MASTERWORKS_MAX_ML = 40;

function key(name: string, type: string) {
  return `${name}|${type}`;
}

/** The affix an Essence Crafting option grants, as EssenceCraftingService builds it: name and bonus type. */
export function essenceAffixIdentity(
  optionName: string,
  affixName: string,
  bonusTypes: Readonly<Record<string, string>>
): { name: string; type: string } {
  if (optionName.startsWith('Insightful')) {
    return { name: affixName.replace('Insightful ', ''), type: 'Insight' };
  }
  return { name: affixName, type: bonusTypes[affixName] || 'Enhancement' };
}

/**
 * A curve carried past its last ML. The step from one ML to the next repeats in most curves
 * (+3 every 8 levels for ability scores, +1 every level for spell DCs from ML 30), so the
 * period whose steps repeat over the longest stretch of the curve's tail is carried on - the
 * shorter period on a tie, and only a stretch of at least twice the period and 6 steps. A
 * curve with no such tail (skills, which flatten out irregularly) stays at its last value: an
 * estimate that errs low rather than high.
 */
export function extendCurve(values: ReadonlyArray<number>, toMl: number): number[] {
  const extended = [...values];
  if (extended.length >= toMl || extended.length < 2) {
    return extended;
  }
  const steps = extended.slice(1).map((value, i) => value - extended[i]);
  let period = 0;
  let longest = 0;
  for (let p = 1; Math.max(2 * p, 6) <= steps.length; p++) {
    // The steps at the end that repeat the one p before, plus the p they repeat.
    let repeating = 0;
    while (repeating + p < steps.length
        && steps[steps.length - 1 - repeating] === steps[steps.length - 1 - repeating - p]) {
      repeating++;
    }
    const stretch = repeating + p;
    if (stretch >= Math.max(2 * p, 6) && stretch > longest) {
      period = p;
      longest = stretch;
    }
  }
  const rise = period ? steps.slice(-period).reduce((sum, step) => sum + step, 0) : 0;
  while (extended.length < toMl) {
    extended.push(period ? extended[extended.length - period] + rise : extended[extended.length - 1]);
  }
  return extended;
}

/** Where an item drops and whether it's an artifact: what says its values may run ahead of its ML. */
export interface LootKind {
  quests?: ReadonlyArray<string>;
  artifact?: boolean;
}

/** An item as game data or an Item carries it: enough to place its values on curves. */
interface RawItemLike extends LootKind {
  ml?: number | string;
  affixes?: ReadonlyArray<AffixLike>;
}

const RAIDS: ReadonlySet<string> = new Set(questData.raids);

/** Whether an item is an artifact, or drops only in raids. */
function runsAhead(loot: LootKind): boolean {
  return !!loot.artifact || (!!loot.quests?.length && loot.quests.every(quest => RAIDS.has(quest)));
}

/** An affix as a raw item or Item carries it: enough to look it up on a curve. */
interface AffixLike {
  name: string;
  type?: string;
  value?: number | string;
}

/**
 * Effects whose values step up with content rather than with level (an item's enhancement bonus is
 * +15 across most legendary levels, its filigree slots and rune arm charge tiers are counts), though
 * item data can fit a line through them. No curve is derived for these.
 */
const NOT_LEVEL_SCALED: ReadonlySet<string> = new Set([
  'Enhancement Bonus (Weapon)', 'Enhancement Bonus (Armor)', 'Max Filigree Slots', 'Maximum Charge Tier', 'Orb Bonus',
  // Displacement-style tiers: 10, 20, 25 and 40%.
  'Concealment',
]);

/** Items from this effective level on are what curves are derived from: modern items, whose values follow the scale. */
const DERIVE_FROM_LEVEL = 20;
/** What a derived curve needs: items, distinct levels, and the share of them it gives exactly. */
const DERIVE_MIN_POINTS = 15;
const DERIVE_MIN_LEVELS = 5;
const DERIVE_MIN_FIT = 0.65;
/**
 * When items follow their own curve for an effect Essence Crafting also has: no more than this share of
 * modern items on Essence Crafting's, and at least this share on a line of their own, from enough items.
 * Force and Light Absorption on items rise half as fast as Essence Crafting's.
 */
const OWN_CURVE_MAX_ON_PUBLISHED = 0.2;
const OWN_CURVE_MIN_FIT = 0.8;
const OWN_CURVE_MIN_POINTS = 10;
const OWN_CURVE_MIN_LEVELS = 4;
/** Items from this level on are what show items following their own curve: the latest content. */
const OWN_CURVE_FROM_LEVEL = 28;
/** How far ahead of its ML an item's values may run - raid items and artifacts run a level or three ahead. */
const MAX_LEVEL_AHEAD = 3;

/** Where a value comes from: an item's own affixes, or an Essence Crafting option. They can follow different curves. */
export type MasterworksSource = 'item' | 'essence';

/** How a Masterworks curse treats one value on an item (MasterworksScaling.classify). */
export type MasterworksEstimate =
  /** On its curve at the item's effective level, and higher where the curse puts it: `value`. */
  | { kind: 'raised'; value: number; level: number; raisedLevel: number }
  /** On its curve, which is no higher where the curse puts it. */
  | { kind: 'unchanged'; level: number; raisedLevel: number }
  /** Off its curve at the item's level, but the curve's value a few levels higher: the item is already ahead. */
  | { kind: 'ahead'; level: number; aheadLevels: readonly number[] }
  /** Off its curve: a fixed value, likely, which the curse can't magnify. */
  | { kind: 'off'; level: number }
  /** An effect that doesn't scale with level: it steps with content, or modern items all give one value. */
  | { kind: 'fixed' }
  /** No curve is known for the effect. */
  | { kind: 'unknown' };

function numericValue(value: number | string | undefined): number | null {
  if (value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The line floor(slope * level + offset) that gives the most of `points` exactly, over slopes through
 * pairs of levels' most common values. What item data says an effect's curve is, where Essence
 * Crafting has none.
 */
export function fitLine(points: ReadonlyArray<readonly [number, number]>): { slope: number; offset: number; matches: number } {
  const byLevel = new Map<number, Map<number, number>>();
  for (const [level, value] of points) {
    const counts = byLevel.get(level) ?? new Map<number, number>();
    counts.set(value, (counts.get(value) ?? 0) + 1);
    byLevel.set(level, counts);
  }
  const modes = [...byLevel].sort(([a], [b]) => a - b)
    .map(([level, counts]) => [level, [...counts].sort((a, b) => b[1] - a[1])[0][0]] as const);
  const slopes = new Set<number>([0]);
  for (let i = 0; i < modes.length; i++) {
    for (let j = i + 1; j < modes.length; j++) {
      for (const nudge of [-1, 0, 1]) {
        const slope = (modes[j][1] - modes[i][1] + nudge) / (modes[j][0] - modes[i][0]);
        if (slope >= 0) {
          slopes.add(Math.round(slope * 1e9) / 1e9);
        }
      }
    }
  }
  let best = { slope: 0, offset: 0, matches: 0 };
  for (const slope of slopes) {
    // Each point is given exactly by offsets in [value - slope * level, + 1): find where most overlap.
    const events: Array<[number, number]> = [];
    for (const [level, value] of points) {
      const low = value - slope * level;
      events.push([low, 1], [low + 1, -1]);
    }
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let open = 0;
    for (let i = 0; i < events.length; i++) {
      open += events[i][1];
      if (open > best.matches) {
        const next = events[i + 1]?.[0] ?? events[i][0] + 1;
        best = { slope, offset: (events[i][0] + next) / 2, matches: open };
      }
    }
  }
  return best;
}

export class MasterworksScaling {
  /** Affix name|bonus type -> its value at each ML, index ML - 1, through MASTERWORKS_MAX_ML; null where unknown. */
  private readonly curves = new Map<string, ReadonlyArray<number | null>>();
  /** The curves from Essence Crafting (and aliases), which an item's effective level is judged by. */
  private readonly publishedCurves = new Set<string>();
  /** Effects modern items give one value of at every level: nothing for a curse to raise. */
  private readonly flatEffects = new Set<string>();
  /**
   * Effects whose values on items follow a curve of their own rather than Essence Crafting's, which
   * Essence Crafting's options still follow: that curve, or null where items give one value throughout.
   */
  private readonly itemCurves = new Map<string, ReadonlyArray<number | null> | null>();

  constructor(essence: RawEssenceCraftingData, items: ReadonlyArray<RawItemLike> = []) {
    const found = new Map<string, number[] | null>();
    const add = (name: string, type: string, values: ReadonlyArray<number> | undefined) => {
      // A curve that never changes has nothing to scale (and can't tell a scaled value from a fixed one).
      if (!values?.length || values.every(value => value === values[0])) {
        return;
      }
      const k = key(name, type);
      const existing = found.get(k);
      if (existing === undefined) {
        found.set(k, [...values]);
      } else if (existing && existing.some((value, i) => value !== values[i])) {
        // Two curves for one effect: no telling which an item follows.
        found.set(k, null);
      }
    };

    for (const slots of Object.values(essence.itemTypes)) {
      for (const options of Object.values(slots)) {
        for (const optionName of options) {
          const compound = essence.compounds?.[optionName];
          if (compound) {
            for (const [affixName, values] of Object.entries(compound.affixes)) {
              const { name, type } = essenceAffixIdentity(optionName, affixName, essence.bonusTypes);
              add(name, type, values);
            }
            continue;
          }
          const mapped = essence.affixes?.[optionName] ?? optionName;
          for (const affixName of Array.isArray(mapped) ? mapped : [mapped]) {
            const { name, type } = essenceAffixIdentity(optionName, affixName, essence.bonusTypes);
            add(name, type, essence.progression[optionName]);
          }
        }
      }
    }
    for (const alias of ALIASES) {
      if (!found.has(key(alias.name, alias.type))) {
        add(alias.name, alias.type, essence.progression[alias.curve]);
      }
    }
    add(ML_CURVE.name, ML_CURVE.type, Array.from({ length: MASTERWORKS_MAX_ML }, (_, i) => i + 1));

    for (const [k, values] of found) {
      if (values) {
        this.curves.set(k, extendCurve(values, MASTERWORKS_MAX_ML));
        this.publishedCurves.add(k);
      }
    }
    this.deriveCurvesFromItems(items);
  }

  /**
   * Curves for effects Essence Crafting doesn't have (Quality and Profane bonuses, Vitality False
   * Life...), from modern items' values: each item at its effective level, so a raid item a level
   * ahead counts where its values belong. Only a line that gives most of them exactly is kept, from
   * the lowest level it was seen to give one - a check that reproduces Essence Crafting's own curves
   * at ML 20-36 for nearly every effect that has one.
   *
   * Legacy items - every value of theirs with an Essence Crafting curve off it, as old epic content's
   * fixed values are - are left out of the fit, unless too few items are left without them. And an
   * effect Essence Crafting has, but whose values on the latest items are nearly all off its curve
   * and on one of their own, gets that curve for items (itemCurves).
   */
  private deriveCurvesFromItems(items: ReadonlyArray<RawItemLike>) {
    const all = new Map<string, Array<readonly [number, number]>>();
    const modern = new Map<string, Array<readonly [number, number]>>();
    const latest = new Map<string, Array<readonly [number, number]>>();
    const push = (map: Map<string, Array<readonly [number, number]>>, k: string, point: readonly [number, number]) =>
      map.set(k, [...(map.get(k) ?? []), point]);
    for (const item of items) {
      const ml = Number(item.ml ?? 0);
      const affixes = item.affixes ?? [];
      if (!ml || ml > 36) {
        continue;
      }
      const level = ml + this.levelsAhead(ml, affixes, item, 'published');
      if (level < DERIVE_FROM_LEVEL) {
        continue;
      }
      const legacy = this.isLegacy(level, affixes);
      for (const affix of affixes) {
        const value = numericValue(affix.value);
        const k = key(affix.name, affix.type ?? '');
        if (affix.type === 'Bool' || value === null || NOT_LEVEL_SCALED.has(affix.name)) {
          continue;
        }
        if (this.publishedCurves.has(k)) {
          if (level >= OWN_CURVE_FROM_LEVEL) {
            push(latest, k, [level, value]);
          }
          continue;
        }
        push(all, k, [level, value]);
        if (!legacy) {
          push(modern, k, [level, value]);
        }
      }
    }

    const supported = (points: ReadonlyArray<readonly [number, number]> | undefined, minPoints: number, minLevels: number) =>
      !!points && points.length >= minPoints && new Set(points.map(([level]) => level)).size >= minLevels;
    for (const [k, allPoints] of all) {
      const modernPoints = modern.get(k);
      const points = supported(modernPoints, DERIVE_MIN_POINTS, DERIVE_MIN_LEVELS) ? modernPoints!
        : supported(allPoints, DERIVE_MIN_POINTS, DERIVE_MIN_LEVELS) ? allPoints : null;
      if (!points) {
        continue;
      }
      const curve = this.curveThrough(points, DERIVE_MIN_FIT);
      if (curve === null) {
        this.flatEffects.add(k);
      } else if (curve) {
        this.curves.set(k, curve);
      }
    }
    this.derivePooledCurves(all, modern, supported);

    for (const [k, points] of latest) {
      if (!supported(points, OWN_CURVE_MIN_POINTS, OWN_CURVE_MIN_LEVELS)) {
        continue;
      }
      const published = this.curves.get(k)!;
      const onPublished = points.filter(([level, value]) => published[level - 1] === value).length;
      if (onPublished / points.length > OWN_CURVE_MAX_ON_PUBLISHED) {
        continue;
      }
      const curve = this.curveThrough(points, OWN_CURVE_MIN_FIT);
      if (curve !== undefined) {
        this.itemCurves.set(k, curve);
      }
    }
  }

  /**
   * Curves for effects too few items have to fit alone (Quality saves: 6 to 11 items each), from the
   * items of every effect of the same bonus type whose plain version follows the same Essence Crafting
   * curve - Fortitude, Reflex and Will Save share one, so their Quality versions are fitted together.
   * Only a pooled curve whose items show it rising at least twice is kept, so a curve isn't taken from
   * a single step; one flat throughout is fixed. Each effect takes it only if its own items agree.
   */
  private derivePooledCurves(
    all: ReadonlyMap<string, ReadonlyArray<readonly [number, number]>>,
    modern: ReadonlyMap<string, ReadonlyArray<readonly [number, number]>>,
    supported: (points: ReadonlyArray<readonly [number, number]> | undefined, minPoints: number, minLevels: number) => boolean
  ) {
    const families = new Map<string, Array<{ k: string; points: ReadonlyArray<readonly [number, number]> }>>();
    for (const [k, allPoints] of all) {
      if (this.curves.has(k) || this.flatEffects.has(k)) {
        continue;
      }
      const split = k.lastIndexOf('|');
      const family = this.publishedFamily(k.slice(0, split));
      if (!family) {
        continue;
      }
      const modernPoints = modern.get(k);
      const familyKey = `${k.slice(split + 1)}|${family}`;
      families.set(familyKey, [...(families.get(familyKey) ?? []), { k, points: modernPoints?.length ? modernPoints : allPoints }]);
    }
    for (const members of families.values()) {
      const pooled = members.flatMap(member => member.points);
      if (members.length < 2 || !supported(pooled, DERIVE_MIN_POINTS, DERIVE_MIN_LEVELS)) {
        continue;
      }
      const curve = this.curveThrough(pooled, DERIVE_MIN_FIT);
      if (curve === undefined) {
        continue;
      }
      if (curve && new Set(pooled.filter(([level, value]) => curve[level - 1] === value).map(([, value]) => value)).size < 3) {
        continue;
      }
      const counts = new Map<number, number>();
      pooled.forEach(([, value]) => counts.set(value, (counts.get(value) ?? 0) + 1));
      const flatValue = curve === null ? [...counts].sort((a, b) => b[1] - a[1])[0][0] : null;
      for (const { k, points } of members) {
        const agree = points.filter(([level, value]) => curve ? curve[level - 1] === value : value === flatValue).length;
        if (agree / points.length < DERIVE_MIN_FIT) {
          continue;
        }
        if (curve) {
          this.curves.set(k, curve);
        } else {
          this.flatEffects.add(k);
        }
      }
    }
  }

  /** The Essence Crafting curve an effect's plain version follows, as a key: what effects that share it share. */
  private publishedFamily(name: string): string | null {
    for (const type of ['Enhancement', 'Resistance', 'Competence', 'Equipment', 'Insight']) {
      const k = key(name, type);
      if (this.publishedCurves.has(k)) {
        return this.curves.get(k)!.slice(0, 36).join(',');
      }
    }
    return null;
  }

  /**
   * The curve through `points` that gives at least `minFit` of them exactly, from the lowest level it
   * gives one: undefined if none does, null if it's flat - one value throughout, nothing to raise.
   */
  private curveThrough(points: ReadonlyArray<readonly [number, number]>, minFit: number): Array<number | null> | null | undefined {
    const { slope, offset, matches } = fitLine(points);
    if (matches / points.length < minFit) {
      return undefined;
    }
    if (slope <= 0) {
      return null;
    }
    const at = (level: number) => Math.floor(slope * level + offset + 1e-9);
    const from = Math.min(...points.filter(([level, value]) => at(level) === value).map(([level]) => level));
    return Array.from({ length: MASTERWORKS_MAX_ML }, (_, i) => i + 1 >= from ? at(i + 1) : null);
  }

  /** Whether an item at `level` has values with Essence Crafting curves and all of them are off, as old content's are. */
  private isLegacy(level: number, affixes: ReadonlyArray<AffixLike>): boolean {
    let curved = 0;
    for (const affix of affixes) {
      const value = numericValue(affix.value);
      const k = key(affix.name, affix.type ?? '');
      if (affix.type === 'Bool' || value === null || !this.publishedCurves.has(k)) {
        continue;
      }
      curved++;
      const curve = this.curves.get(k)!;
      for (let ahead = 0; ahead <= MAX_LEVEL_AHEAD; ahead++) {
        if (curve[level + ahead - 1] === value) {
          return false;
        }
      }
    }
    return curved > 0;
  }

  /**
   * How many levels ahead of its ML an item's values run (0-3): the shift that puts the most of its
   * values on their curves, if it beats none and at least two values agree on it - or one, for raid
   * loot and artifacts, which run ahead far more often (at ML 28-36: 60% of raid-only items and 74%
   * of artifacts, against 9% of other items). The nearer shift wins a tie. A curse raises an item
   * from where its values are.
   *
   * `curves` 'published' judges by Essence Crafting's curves alone, as deriving curves from items
   * must; otherwise every known curve counts, items' own included.
   */
  levelsAhead(ml: number, affixes: ReadonlyArray<AffixLike>, loot: LootKind = {},
    curves: 'published' | 'all' = 'all'): number {
    const counts = new Array<number>(MAX_LEVEL_AHEAD + 1).fill(0);
    for (const affix of affixes) {
      const value = numericValue(affix.value);
      const k = key(affix.name, affix.type ?? '');
      const curve = curves === 'published'
        ? (this.publishedCurves.has(k) ? this.curves.get(k) : undefined)
        : (this.itemCurves.has(k) ? this.itemCurves.get(k) ?? undefined : this.curves.get(k));
      if (affix.type === 'Bool' || value === null || !curve) {
        continue;
      }
      for (let ahead = 0; ahead <= MAX_LEVEL_AHEAD; ahead++) {
        if (curve[ml + ahead - 1] === value) {
          counts[ahead]++;
        }
      }
    }
    let best = 0;
    for (let ahead = 1; ahead <= MAX_LEVEL_AHEAD; ahead++) {
      if (counts[ahead] > counts[best]) {
        best = ahead;
      }
    }
    return best && counts[best] >= (runsAhead(loot) ? 1 : 2) ? best : 0;
  }

  /** The effect's value at `ml` on its curve, or null if it has none there (or `ml` is off the end). */
  valueAt(name: string, type: string, ml: number, source: MasterworksSource = 'essence'): number | null {
    const k = key(name, type);
    const curve = source === 'item' && this.itemCurves.has(k) ? this.itemCurves.get(k) : this.curves.get(k);
    return curve?.[ml - 1] ?? null;
  }

  /** Whether any curve is known for the effect. */
  hasCurve(name: string, type: string): boolean {
    return this.curves.has(key(name, type));
  }

  /**
   * How a curse `levels` higher treats a value on an item whose values are those of `level`: one of
   * its own affixes, or (`source` 'essence') an Essence Crafting option's.
   */
  classify(name: string, type: string, value: number, level: number, levels: number,
    source: MasterworksSource = 'item'): MasterworksEstimate {
    const k = key(name, type);
    const itemCurve = source === 'item' ? this.itemCurves.get(k) : undefined;
    if (NOT_LEVEL_SCALED.has(name) || this.flatEffects.has(k) || itemCurve === null) {
      return { kind: 'fixed' };
    }
    const curve = itemCurve ?? this.curves.get(k);
    if (!curve || !level) {
      return { kind: 'unknown' };
    }
    const here = curve[level - 1] ?? null;
    if (here === null) {
      return { kind: 'unknown' };
    }
    if (here === value) {
      const raisedLevel = level + levels;
      const raised = curve[raisedLevel - 1] ?? null;
      return raised !== null && raised > value
        ? { kind: 'raised', value: raised, level, raisedLevel }
        : { kind: 'unchanged', level, raisedLevel };
    }
    const aheadLevels = [];
    for (let ahead = 1; ahead <= MAX_LEVEL_AHEAD && level + ahead <= MASTERWORKS_MAX_ML; ahead++) {
      if (curve[level + ahead - 1] === value) {
        aheadLevels.push(level + ahead);
      }
    }
    return aheadLevels.length ? { kind: 'ahead', level, aheadLevels } : { kind: 'off', level };
  }

  /**
   * What a value on an item whose values are those of `level` becomes as if `levels` higher: its
   * curve's value there, when the value is on the curve at `level` and that is higher. Null
   * otherwise - no curve, a value off it (a fixed one the curse can't magnify), or no change.
   */
  project(name: string, type: string, value: number, level: number, levels: number,
    source: MasterworksSource = 'item'): number | null {
    if (!levels) {
      return null;
    }
    const estimate = this.classify(name, type, value, level, levels, source);
    return estimate.kind === 'raised' ? estimate.value : null;
  }
}

type ItemSource = ReadonlyArray<RawItemLike>;
let source: { essence: RawEssenceCraftingData; items: ItemSource } | null = null;
let scaling: MasterworksScaling | null = null;

/**
 * Gives the curves their data, once game data has loaded (GameDataService.load). Items read the
 * curves through masterworksScaling(), as they can't be handed a service.
 */
export function useMasterworksScalingData(essence: RawEssenceCraftingData, items: ItemSource = []) {
  if (essence !== source?.essence || items !== source.items) {
    source = { essence, items };
    scaling = null;
  }
}

/** The curves, or null before game data has loaded - when nothing is projected. */
export function masterworksScaling(): MasterworksScaling | null {
  if (!scaling && source) {
    scaling = new MasterworksScaling(source.essence, source.items);
  }
  return scaling;
}
