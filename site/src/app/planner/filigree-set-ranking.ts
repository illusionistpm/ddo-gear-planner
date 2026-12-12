import type { Affix } from '../affixes/affix';
import { isSummedBonusType } from '../affixes/summed-bonus-types';
import { FILIGREE_ONLY_BONUS_TYPES } from '../gear/filigree';
import type { FiligreeDbService, FlattenAffixGroups } from '../gear/filigree-db.service';
import type { GearDbService } from '../gear/gear-db.service';
import { ATTRIBUTE_POINTS_PER_DAMAGE_PERCENT, utilityWeightFactor } from './suggestion-scorer';

/** What one tracked affix of one bonus type is worth to the build. */
export interface FiligreeSetNeed {
  /** The most the build can reach of it. */
  best: number;
  /**
   * What divides a value into worth: the most gear can give of the affix (its best total over every
   * bonus type but filigree's own), over the affix's weight. Not the best total with filigree's:
   * filigree stacks its own types on gear's, and measured against that whole, a filigree bonus to an
   * affix filigree gives a lot of would count for little. A DAMAGE_PERCENT_AFFIXES affix is at the
   * damage rate instead.
   */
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

/**
 * What a piece's own bonuses count for against the set's: many sets share the same pieces (+1
 * Intelligence, +5 absorption, +2 to a save), so it's the set bonuses that tell sets apart.
 */
export const PIECE_BONUS_FACTOR = 0.25;

/**
 * What a bonus of a type that doesn't stack counts for against one of filigree's own stacking types.
 * Gear and augments give it just as well (Death Block, an Enhancement bonus), where only filigree adds
 * Filigree and Filigree Set bonuses on top of the build's gear.
 */
export const GEAR_TYPE_FACTOR = 0.25;

/**
 * Affixes whose point is 1% more damage, valued as the suggestion scorer values a weapon effect's
 * percent (perDamagePercent): as the Strength that adds as much, at Strength's scale here. Weighed as
 * any other affix, against its own best, +5 Melee Power counted for about a Strength point, where it
 * adds as much damage as 10: physical builds were offered sets of +1 Strength pieces over the Melee
 * Power sets they run.
 */
export const DAMAGE_PERCENT_AFFIXES: ReadonlySet<string> = new Set(['Melee Power', 'Ranged Power']);

/**
 * A build that tracks threat increase tanks: it tracks Melee Power for its hits, but picks its sets for
 * staying up. At the damage rate, the Melee Power sets pushed out the defensive sets tanks run, so its
 * Melee Power is weighed as any other affix.
 */
export const TANK_AFFIX = 'Incite';

type RankingDb = Pick<FiligreeDbService, 'getSetNames' | 'getFiligreesInSet' | 'getAffixes' | 'getAllSetTiers'>;

/** The banned affixes among some affixes, by name ([] for none): EquippedService.bannedAffixesIn. */
export type BannedAffixesIn = (affixes: ReadonlyArray<Affix>) => string[];

/** What a set gives that the player has banned, by affix name. */
export interface FiligreeSetBans {
  /** Banned affixes its set bonuses give, at any tier. */
  bonuses: string[];
  /** Each piece whose normal copy gives a banned affix, with those affixes. */
  pieces: Map<string, string[]>;
  /**
   * Whether the set is held back, as the item suggestions hold back an item with a banned affix:
   * its bonuses give one, or every piece does, so it can't be worn without one.
   */
  heldBack: boolean;
}

/** What `set` gives that's banned: its bonuses and, apart, each piece's own. */
export function filigreeSetBans(set: string, filigreeDb: RankingDb, bannedIn: BannedAffixesIn): FiligreeSetBans {
  const bonuses = bannedIn(filigreeDb.getAllSetTiers(set).flatMap(tier => tier.affixes));
  const pieces = new Map<string, string[]>();
  const names = filigreeDb.getFiligreesInSet(set);
  for (const name of names) {
    const banned = bannedIn(filigreeDb.getAffixes({ name, rare: false }));
    if (banned.length) {
      pieces.set(name, banned);
    }
  }
  return { bonuses, pieces, heldBack: bonuses.length > 0 || (names.length > 0 && pieces.size === names.length) };
}

/**
 * Needs weighed as the suggestion scorer weighs them (trackedNeeds), but against what gear can give
 * of each affix rather than its whole best total (FiligreeSetNeed.scale). What the gear has counts
 * only for a bonus type that doesn't stack; a filigree's +5 adds 5 however much the gear has.
 */
export function makeFiligreeSetNeedLookup(
  gearDb: Pick<GearDbService, 'getBestValueForAffix' | 'getBestValueForAffixType' | 'getAffixWeight' | 'affixToBonusTypes'>,
  isTracked: (affixName: string) => boolean,
  isIgnored: (affixName: string, bonusType: string) => boolean,
  currentValue: (affixName: string, bonusType: string) => number
): FiligreeSetNeedLookup {
  const cache = new Map<string, FiligreeSetNeed | null>();
  const gearBest = (affixName: string) => [...gearDb.affixToBonusTypes.get(affixName)?.keys() ?? []]
    .filter(type => !FILIGREE_ONLY_BONUS_TYPES.has(type))
    .reduce((total, type) => total + Math.max(0, gearDb.getBestValueForAffixType(affixName, type)), 0);
  const scaleOf = (affixName: string, affixBest: number, weight: number) =>
    // An affix only filigree gives is measured against its whole best.
    (gearBest(affixName) || affixBest) / weight;
  let strengthScale: number | undefined;
  const damagePercentScale = () => {
    if (isTracked(TANK_AFFIX)) {
      return 0;
    }
    if (strengthScale === undefined) {
      const best = gearDb.getBestValueForAffix('Strength');
      const weight = best > 0 ? gearDb.getAffixWeight('Strength', best) : 0;
      strengthScale = weight > 0 ? scaleOf('Strength', best, weight) : 0;
    }
    return strengthScale / ATTRIBUTE_POINTS_PER_DAMAGE_PERCENT;
  };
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
        const scale = (DAMAGE_PERCENT_AFFIXES.has(affixName) && damagePercentScale()) || scaleOf(affixName, affixBest, weight);
        need = { best, scale, current: summed ? 0 : currentValue(affixName, bonusType), summed };
      }
    }
    cache.set(key, need);
    return need;
  };
}

/**
 * Adds what `affixes` give each need, by "affix|type": summed or the best, as the type stacks. An
 * affix group counts toward each of its tracked members, as the suggestion scorer counts it:
 * Universal Spell Lore raises the critical chance of every school, so a build that tracks three
 * lores casts all three.
 */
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
    const factor = need.summed ? 1 : GEAR_TYPE_FACTOR;
    gain += factor * (Math.min(reached, need.best) - Math.min(need.current, need.best)) / need.scale;
  }
  return gain;
}

/**
 * What a set is worth to the build per slot it takes, at its best place to stop: for each tier, the
 * bonuses up to it plus the own bonuses of the best pieces to reach it (distinct, normal copies,
 * counting PIECE_BONUS_FACTOR of what they add), over the pieces that takes. So a set whose 2-piece
 * bonus is what helps isn't buried under one that helps a little more with five. On/off text effects
 * count only when the build tracks them, like any other affix.
 *
 * A piece with a banned affix isn't one of them, as the suggestion scorer never fills a crafting slot
 * with a banned option: the set is weighed as worn without it.
 */
export function filigreeSetValue(set: string, filigreeDb: RankingDb, flatten: FlattenAffixGroups,
    needFor: FiligreeSetNeedLookup, bannedIn?: BannedAffixesIn): number {
  const ownGain = (name: string) => filigreeWorth({ name, rare: false }, filigreeDb, flatten, needFor);
  const pieces = filigreeDb.getFiligreesInSet(set)
    .filter(name => !bannedIn?.(filigreeDb.getAffixes({ name, rare: false })).length)
    .map(name => ({ name, gain: ownGain(name) }))
    .sort((a, b) => b.gain - a.gain);

  let best = 0;
  const tiers = filigreeDb.getAllSetTiers(set);
  for (const tier of tiers) {
    const totals = new Map<string, number>();
    for (const reached of tiers.filter(other => other.threshold <= tier.threshold)) {
      addTo(totals, reached.affixes, flatten, needFor);
    }
    const setGain = gainOf(totals, needFor);
    for (const piece of pieces.slice(0, tier.threshold)) {
      addTo(totals, filigreeDb.getAffixes({ name: piece.name, rare: false }), flatten, needFor);
    }
    // The pieces count for what they add on top of the set's bonuses.
    const piecesGain = gainOf(totals, needFor) - setGain;
    best = Math.max(best, (setGain + PIECE_BONUS_FACTOR * piecesGain) / tier.threshold);
  }
  return best;
}

/** What a filigree's own bonuses, as `choice` (rare or not), are worth to the build: what Auto fill picks pieces by. */
export function filigreeWorth(choice: { name: string; rare: boolean }, filigreeDb: Pick<FiligreeDbService, 'getAffixes'>,
    flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup): number {
  const own = new Map<string, number>();
  addTo(own, filigreeDb.getAffixes(choice), flatten, needFor);
  return gainOf(own, needFor);
}

/**
 * Every filigree set, most worth to the build first; ties (all of them, with nothing tracked) by name.
 * Holding back the sets with banned bonuses is the caller's: filigreeSetBans.
 */
export function rankFiligreeSets(filigreeDb: RankingDb, flatten: FlattenAffixGroups, needFor: FiligreeSetNeedLookup,
    bannedIn?: BannedAffixesIn): string[] {
  const worth = new Map(filigreeDb.getSetNames().map(set => [set, filigreeSetValue(set, filigreeDb, flatten, needFor, bannedIn)]));
  return [...worth.keys()].sort((a, b) => worth.get(b)! - worth.get(a)! || a.localeCompare(b));
}
