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

export class MasterworksScaling {
  /** Affix name|bonus type -> its value at each ML, index ML - 1, through MASTERWORKS_MAX_ML. */
  private readonly curves = new Map<string, readonly number[]>();

  constructor(essence: RawEssenceCraftingData) {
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
      }
    }
  }

  /** The effect's value at `ml` on its curve, or null if it has none (or `ml` is off the end). */
  valueAt(name: string, type: string, ml: number): number | null {
    return this.curves.get(key(name, type))?.[ml - 1] ?? null;
  }

  /**
   * What a value on an ML `ml` item becomes as if the item were `levels` higher: its curve's
   * value there, when the value is on the curve at `ml` and that is higher. Null otherwise -
   * no curve, a value off it (a fixed one the curse can't magnify), or no change.
   */
  project(name: string, type: string, value: number, ml: number, levels: number): number | null {
    if (!levels || !ml || this.valueAt(name, type, ml) !== value) {
      return null;
    }
    const raised = this.valueAt(name, type, ml + levels);
    return raised !== null && raised > value ? raised : null;
  }
}

let source: RawEssenceCraftingData | null = null;
let scaling: MasterworksScaling | null = null;

/**
 * Gives the curves their data, once game data has loaded (GameDataService.load). Items read the
 * curves through masterworksScaling(), as they can't be handed a service.
 */
export function useMasterworksScalingData(essence: RawEssenceCraftingData) {
  if (essence !== source) {
    source = essence;
    scaling = null;
  }
}

/** The curves, or null before game data has loaded - when nothing is projected. */
export function masterworksScaling(): MasterworksScaling | null {
  if (!scaling && source) {
    scaling = new MasterworksScaling(source);
  }
  return scaling;
}
