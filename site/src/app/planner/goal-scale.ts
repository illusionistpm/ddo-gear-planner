import { PERCENT_COMPANIONS, percentBaseOf } from '../affixes/tracked-affix-family';

/**
 * A build that tracks threat increase tanks. Its Melee Power isn't weighed at the damage rate
 * (filigree-set-ranking.ts), and its hit points and Armor Class are a tank's (STAT_TOTALS).
 */
export const TANK_AFFIX = 'Incite';

/** What an endgame character has of a stat its percentage bonuses multiply, to turn 1% into points. */
const STAT_TOTALS: ReadonlyMap<string, { tank: number; other: number; levelPower: number }> = new Map([
  // Hit points grow faster than level does: about 250 at level 11, against 2,500 at cap.
  ['False Life', { tank: 4000, other: 2500, levelPower: 2 }],
  ['Armor Class', { tank: 400, other: 150, levelPower: 1 }],
]);

/** The level STAT_TOTALS are for. */
export const STAT_TOTALS_LEVEL = 34;

/**
 * What a goal given in points and in percent counts for, against 1 for most affixes. Hit points are
 * priced off Constitution, which counts 4: its best +15 is about 250 hit points at cap, against 375
 * for 15% of 2,500. At 1 it was worth a third less. Since suggestions measure goals against the best
 * gear can reach, without filigree, +15 Constitution counts half again as much, and +15% hit points
 * scores a little below it (0.95x); at 3 it would lead again, but saved builds' choices agreed with
 * the suggestions less (docs/suggestions-analysis.md, "Damage affixes").
 */
export const PERCENT_GOAL_WEIGHTS: ReadonlyMap<string, number> = new Map([['False Life', 2], ['Armor Class', 1]]);

/** Points of `base` ("False Life") that 1% of it adds, for a build at `maxLevel`. */
export function pointsPerPercent(base: string, isTank: boolean, maxLevel: number): number {
  const total = STAT_TOTALS.get(base);
  if (!total) {
    return 0;
  }
  const level = Math.min(1, maxLevel / STAT_TOTALS_LEVEL) ** total.levelPower;
  return (isTank ? total.tank : total.other) * level / 100;
}

/**
 * What divides a value of `affix` into its share of the goal: the goal's best total over its weight.
 * An affix with a percentage companion is one goal with it, measured in points: `bestOf` both add up,
 * and a percent is worth what it adds to the character's stat. Before, each was measured against its
 * own best, so 1% counted as about 16 points whatever the stat: a little too few hit points, and many
 * times too much Armor Class. 0 when nothing gives the affix.
 */
export function goalScale(
  affix: string,
  bestOf: (affix: string) => number,
  weightOf: (affix: string, best: number) => number,
  isTracked: (affix: string) => boolean,
  maxLevel: number,
  percentGoalWeights: ReadonlyMap<string, number> | null = PERCENT_GOAL_WEIGHTS
): number {
  const own = bestOf(affix);
  const base = percentBaseOf(affix) ?? affix;
  const percent = PERCENT_COMPANIONS.get(base);
  if (percentGoalWeights === null || !percent || !isTracked(base) || !isTracked(percent)) {
    const weight = weightOf(affix, own);
    return own > 0 && weight > 0 ? own / weight : 0;
  }
  const points = pointsPerPercent(base, isTracked(TANK_AFFIX), maxLevel);
  const scale = (Math.max(0, bestOf(base)) + Math.max(0, bestOf(percent)) * points) / (percentGoalWeights.get(base) ?? 1);
  return own > 0 ? (affix === percent ? scale / points : scale) : 0;
}
