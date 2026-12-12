import { GearDbService } from '../gear/gear-db.service';
import { utilityWeightFactor } from '../planner/suggestion-scorer';
import type { NeedIndex } from './build-model';

/**
 * Stats whose value per point falls as a build's total rises: +1 Melee Power is +1/(100+T) of damage
 * at a total of T, and likewise spell power, doublestrike, doubleshot, healing amplification, PRR and
 * MRR (effective HP), and spell crit chance (an effective total of 100/(multiplier-1) plus the chance).
 * Weighting such an affix by best/(100+T) makes it worth its value at its best in relative output.
 *
 * The totals are measured: DDOBuilder forum exports of level 30+ characters with gear equipped, from
 * forums.ddo.com's build subforums (2026-12; 66 with a full gear list, 131 with 2000+ HP). Each entry
 * is [p10, p50, p90] for that role. Ranged power and doubleshot rest on 6 builds; treat them as rough.
 */
export type TotalsRole = 'melee' | 'ranged' | 'caster';
export type TotalsLevel = 'p10' | 'p50' | 'p90';
const LEVELS: TotalsLevel[] = ['p10', 'p50', 'p90'];

type Bracket = [number, number, number];
interface TotalsEntry { label: string; test: (affix: string) => boolean; t: Record<TotalsRole, Bracket> }

const MELEE_PRR: Bracket = [107, 207, 336];
const CASTER_PRR: Bracket = [116, 170, 224];
const MELEE_MRR: Bracket = [38, 100, 188];
const CASTER_MRR: Bracket = [62, 96, 122];
const mean = (a: Bracket, b: Bracket): Bracket => [0, 1, 2].map(i => Math.round((a[i] + b[i]) / 2)) as Bracket;

export const MEASURED_TOTALS: TotalsEntry[] = [
  { label: 'Melee Power', test: a => a === 'Melee Power', t: { melee: [134, 277, 370], ranged: [134, 277, 370], caster: [134, 277, 370] } },
  { label: 'Ranged Power', test: a => a === 'Ranged Power', t: { melee: [311, 333, 488], ranged: [311, 333, 488], caster: [311, 333, 488] } },
  { label: 'Spell Power', test: a => /Spell Power$/.test(a) || a === 'Potency',
    t: { melee: [500, 900, 1200], ranged: [500, 900, 1200], caster: [500, 900, 1200] } },
  { label: 'Doublestrike', test: a => a === 'Doublestrike', t: { melee: [18, 83, 102], ranged: [18, 83, 102], caster: [18, 83, 102] } },
  { label: 'Doubleshot', test: a => a === 'Doubleshot', t: { melee: [76, 125, 192], ranged: [76, 125, 192], caster: [76, 125, 192] } },
  { label: 'Healing Amp', test: a => a === 'Healing Amplification', t: { melee: [56, 121, 223], ranged: [56, 121, 223], caster: [56, 121, 223] } },
  // Crit chance 28/44/58% at about a x2.5 multiplier: 100/(2.5-1) + chance.
  { label: 'Lore (effective)', test: a => / Lore$/.test(a), t: { melee: [95, 111, 125], ranged: [95, 111, 125], caster: [95, 111, 125] } },
  { label: 'PRR', test: a => a === 'Physical Sheltering', t: { melee: MELEE_PRR, ranged: MELEE_PRR, caster: CASTER_PRR } },
  { label: 'MRR', test: a => a === 'Magical Sheltering', t: { melee: MELEE_MRR, ranged: MELEE_MRR, caster: CASTER_MRR } },
  { label: 'PRR+MRR', test: a => a === 'Sheltering',
    t: { melee: mean(MELEE_PRR, MELEE_MRR), ranged: mean(MELEE_PRR, MELEE_MRR), caster: mean(CASTER_PRR, CASTER_MRR) } },
];

export function totalFor(affix: string, role: TotalsRole, level: TotalsLevel): number | null {
  const entry = MEASURED_TOTALS.find(e => e.test(affix));
  return entry ? entry.t[role][LEVELS.indexOf(level)] : null;
}

/** A build's role, from what it tracks: melee or ranged power first, then spell power. */
export function roleOf(tracked: Iterable<string>): TotalsRole {
  const set = new Set(tracked);
  if (set.has('Melee Power')) {
    return 'melee';
  }
  if (set.has('Ranged Power')) {
    return 'ranged';
  }
  return [...set].some(a => /Spell Power$/.test(a) || a === 'Potency') ? 'caster' : 'melee';
}

/**
 * The weight factor per affix name at a level of totals, times the planner's utility weight. The
 * family's mean factor is 1 at `anchor` ('abs': one scale for every level, so low totals also raise
 * the family against every other affix) or at `level` itself ('rel': only the ratios inside move).
 */
export function totalsWeightFactor(gearDB: GearDbService, tracked: Iterable<string>, level: TotalsLevel,
                                   mode: 'abs' | 'rel' = 'abs', anchor: TotalsLevel = 'p50'): (affix: string) => number {
  const role = roleOf(tracked);
  const family = [...tracked].filter(affix => totalFor(affix, role, 'p50') !== null && gearDB.getBestValueForAffix(affix) > 1);
  const raw = (affix: string, l: TotalsLevel) => gearDB.getBestValueForAffix(affix) / (100 + totalFor(affix, role, l)!);
  const meanAt = (l: TotalsLevel) => family.reduce((sum, affix) => sum + raw(affix, l), 0) / Math.max(1, family.length);
  const scale = meanAt(mode === 'abs' ? anchor : level);
  const factors = new Map(family.map(affix => [affix, raw(affix, level) / scale]));
  return affix => utilityWeightFactor(affix) * (factors.get(affix) ?? 1);
}

export function trackedOf(index: NeedIndex): string[] {
  return Array.from(new Set(index.needs.map(need => need.affix)));
}
