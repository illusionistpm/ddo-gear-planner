import type { Affix } from '../affixes/affix';
import type { FiligreeDbService, FlattenAffixGroups } from '../gear/filigree-db.service';
import type { GearDbService } from '../gear/gear-db.service';
import { utilityWeightFactor } from './suggestion-scorer';

/** What one tracked affix of one bonus type is worth: the most it can reach, and what divides a value into worth. */
export interface FiligreeSetNeed {
  best: number;
  /** As the suggestion scorer's: the affix's best total over its bonus types, over its weight. */
  scale: number;
}

/** The need for an affix of a bonus type, or null when the build doesn't track it (or ignores that type). */
export type FiligreeSetNeedLookup = (affixName: string, bonusType: string) => FiligreeSetNeed | null;

type RankingDb = Pick<FiligreeDbService, 'getSetNames' | 'getFiligreesInSet' | 'getAffixes' | 'getFullSetBonus' | 'getAllSetTiers'>;

/**
 * Needs as the suggestion scorer weighs them (trackedNeeds): an affix's best total over all its
 * bonus types, scaled by its weight, so one point of a rare affix counts for more than one of a common one.
 */
export function makeFiligreeSetNeedLookup(
  gearDb: Pick<GearDbService, 'getBestValueForAffix' | 'getBestValueForAffixType' | 'getAffixWeight'>,
  isTracked: (affixName: string) => boolean,
  isIgnored: (affixName: string, bonusType: string) => boolean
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
        need = { best, scale: affixBest / weight };
      }
    }
    cache.set(key, need);
    return need;
  };
}

/** What `affixes` add to each need, by "affix|type", once groups are expanded. */
function addTo(totals: Map<string, number>, affixes: Affix[], flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup) {
  for (const affix of flatten(affixes)) {
    if (affix.value > 0 && needFor(affix.name, affix.type)) {
      const key = `${affix.name}|${affix.type}`;
      totals.set(key, (totals.get(key) ?? 0) + affix.value);
    }
  }
}

function worthOf(totals: Map<string, number>, needFor: FiligreeSetNeedLookup): number {
  let worth = 0;
  for (const [key, value] of totals) {
    const split = key.lastIndexOf('|');
    const need = needFor(key.slice(0, split), key.slice(split + 1));
    if (need) {
      worth += Math.min(value, need.best) / need.scale;
    }
  }
  return worth;
}

/**
 * What a full set is worth to the build: every tier's bonuses, plus the own bonuses of the best
 * pieces to fill it (as many distinct, normal copies as its top tier needs). On/off text effects
 * count only when the build tracks them, like any other affix. Independent of what's slotted, so
 * the order holds still while the player adds pieces.
 */
export function filigreeSetValue(set: string, filigreeDb: RankingDb, flatten: FlattenAffixGroups,
    needFor: FiligreeSetNeedLookup): number {
  const tiers = filigreeDb.getAllSetTiers(set);
  const slots = tiers.length ? tiers[tiers.length - 1].threshold : 0;
  const pieceWorth = (name: string) => {
    const own = new Map<string, number>();
    addTo(own, filigreeDb.getAffixes({ name, rare: false }), flatten, needFor);
    return worthOf(own, needFor);
  };
  const best = filigreeDb.getFiligreesInSet(set)
    .map(name => ({ name, worth: pieceWorth(name) }))
    .filter(piece => piece.worth > 0)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, slots);

  const totals = new Map<string, number>();
  addTo(totals, filigreeDb.getFullSetBonus(set), flatten, needFor);
  for (const piece of best) {
    addTo(totals, filigreeDb.getAffixes({ name: piece.name, rare: false }), flatten, needFor);
  }
  return worthOf(totals, needFor);
}

/** Every filigree set, most worth to the build first; ties (all of them, with nothing tracked) by name. */
export function rankFiligreeSets(filigreeDb: RankingDb, flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup): string[] {
  const worth = new Map(filigreeDb.getSetNames().map(set => [set, filigreeSetValue(set, filigreeDb, flatten, needFor)]));
  return [...worth.keys()].sort((a, b) => worth.get(b)! - worth.get(a)! || a.localeCompare(b));
}
