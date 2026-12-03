import type { Affix } from '../affixes/affix';
import { isSummedBonusType } from '../affixes/summed-bonus-types';
import type { FiligreeDbService, FlattenAffixGroups } from '../gear/filigree-db.service';
import type { GearDbService } from '../gear/gear-db.service';
import { utilityWeightFactor } from './suggestion-scorer';

/** What one tracked affix of one bonus type is worth to the build. */
export interface FiligreeSetNeed {
  /** The most the build can reach of it. */
  best: number;
  /** As the suggestion scorer's: the affix's best total over its bonus types, over its weight. */
  scale: number;
  /**
   * What the build has of it already, for a bonus type that doesn't stack: a filigree's +30
   * Enhancement Speed adds nothing to gear that has it. 0 for a type that adds up, as filigree's own
   * do, so the order doesn't shift as the player slots pieces.
   */
  current: number;
  summed: boolean;
}

/** The need for an affix of a bonus type, or null when the build doesn't track it (or ignores that type). */
export type FiligreeSetNeedLookup = (affixName: string, bonusType: string) => FiligreeSetNeed | null;

type RankingDb = Pick<FiligreeDbService, 'getSetNames' | 'getFiligreesInSet' | 'getAffixes' | 'getAllSetTiers'>;

/**
 * Needs as the suggestion scorer weighs them (trackedNeeds): an affix's best total over all its
 * bonus types, scaled by its weight, so one point of a rare affix counts for more than one of a common one.
 */
export function makeFiligreeSetNeedLookup(
  gearDb: Pick<GearDbService, 'getBestValueForAffix' | 'getBestValueForAffixType' | 'getAffixWeight'>,
  isTracked: (affixName: string) => boolean,
  isIgnored: (affixName: string, bonusType: string) => boolean,
  currentValue: (affixName: string, bonusType: string) => number
): FiligreeSetNeedLookup {
  const cache = new Map<string, FiligreeSetNeed | null>();
  return (affixName, bonusType) => {
    const key = `${affixName}|${bonusType}`;
    if (cache.has(key)) {
      return cache.get(key)!;
    }
    let need: FiligreeSetNeed | null = null;
    if (isTracked(affixName) && !isIgnored(affixName, bonusType)) {
      const affixBest = gearDb.getBestValueForAffix(affixName);
      const weight = gearDb.getAffixWeight(affixName, affixBest) * utilityWeightFactor(affixName);
      const best = gearDb.getBestValueForAffixType(affixName, bonusType);
      if (affixBest > 0 && weight > 0 && best > 0) {
        const summed = isSummedBonusType(bonusType);
        need = { best, scale: affixBest / weight, current: summed ? 0 : currentValue(affixName, bonusType), summed };
      }
    }
    cache.set(key, need);
    return need;
  };
}

/** Adds what `affixes` give each need, by "affix|type", once groups are expanded: summed or the best, as the type stacks. */
function addTo(totals: Map<string, number>, affixes: Affix[], flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup) {
  for (const affix of flatten(affixes)) {
    const need = affix.value > 0 ? needFor(affix.name, affix.type) : null;
    if (need) {
      const key = `${affix.name}|${affix.type}`;
      const before = totals.get(key) ?? 0;
      totals.set(key, need.summed ? before + affix.value : Math.max(before, affix.value));
    }
  }
}

/** What the totals add to the build: each need from what it has to what it would have, up to its best. */
function gainOf(totals: Map<string, number>, needFor: FiligreeSetNeedLookup): number {
  let gain = 0;
  for (const [key, value] of totals) {
    const split = key.lastIndexOf('|');
    const need = needFor(key.slice(0, split), key.slice(split + 1))!;
    const reached = need.summed ? need.current + value : Math.max(need.current, value);
    gain += (Math.min(reached, need.best) - Math.min(need.current, need.best)) / need.scale;
  }
  return gain;
}

/**
 * What a set is worth to the build per slot it takes, at its best place to stop: for each tier, the
 * bonuses up to it plus the own bonuses of the best pieces to reach it (distinct, normal copies),
 * over the pieces that takes. So a set whose 2-piece bonus is what helps isn't buried under one
 * that helps a little more with five. On/off text effects count only when the build tracks them,
 * like any other affix.
 */
export function filigreeSetValue(set: string, filigreeDb: RankingDb, flatten: FlattenAffixGroups,
    needFor: FiligreeSetNeedLookup): number {
  const ownGain = (name: string) => {
    const own = new Map<string, number>();
    addTo(own, filigreeDb.getAffixes({ name, rare: false }), flatten, needFor);
    return gainOf(own, needFor);
  };
  const pieces = filigreeDb.getFiligreesInSet(set)
    .map(name => ({ name, gain: ownGain(name) }))
    .sort((a, b) => b.gain - a.gain);

  let best = 0;
  const tiers = filigreeDb.getAllSetTiers(set);
  for (const tier of tiers) {
    const totals = new Map<string, number>();
    for (const reached of tiers.filter(other => other.threshold <= tier.threshold)) {
      addTo(totals, reached.affixes, flatten, needFor);
    }
    for (const piece of pieces.slice(0, tier.threshold)) {
      addTo(totals, filigreeDb.getAffixes({ name: piece.name, rare: false }), flatten, needFor);
    }
    best = Math.max(best, gainOf(totals, needFor) / tier.threshold);
  }
  return best;
}

/** Every filigree set, most worth to the build first; ties (all of them, with nothing tracked) by name. */
export function rankFiligreeSets(filigreeDb: RankingDb, flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup): string[] {
  const worth = new Map(filigreeDb.getSetNames().map(set => [set, filigreeSetValue(set, filigreeDb, flatten, needFor)]));
  return [...worth.keys()].sort((a, b) => worth.get(b)! - worth.get(a)! || a.localeCompare(b));
}
