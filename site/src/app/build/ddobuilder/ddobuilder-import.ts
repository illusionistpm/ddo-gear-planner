import type { AffixService } from '../../affixes/affix.service';
import { affixTotal, AffixTotalRules } from '../../affixes/build-totals';
import type { ExternalAffixEntry } from '../../affixes/external-affix';
import type { FiligreeDbService } from '../../gear/filigree-db.service';
import type { GearDbService } from '../../gear/gear-db.service';
import type { Item } from '../../gear/item';
import { baselineOf, CharacterBaseline, reportedStats } from '../../planner/character-totals';
import { buildModelOf } from '../../planner/build-snapshot';
import type { DdoBuilderExport } from './ddobuilder-forum-parse';
import { GearMatch, matchDdoBuilderGear } from './ddobuilder-gear-match';
import type { DdoBuilderNames } from './ddobuilder-names.service';

/**
 * What a DDOBuilder import will do, worked out from the paste before anything changes: the
 * dialog shows it, and DdoBuilderImportService.apply carries it out as one edit.
 */
export interface DdoBuilderImportPlan {
  parsed: DdoBuilderExport;
  /** DDOBuilder's gear matched to the planner's; null without a gear list. */
  gear: GearMatch | null;
  /** The bonuses competing with gear the character has (ddobuilder-effects.json), as Non-gear entries. */
  entries: Array<Omit<ExternalAffixEntry, 'id'>>;
  baseline: CharacterBaseline;
  /** The item level range the import sets; null when the level didn't read. */
  levelRange: [number, number] | null;
  /** Sections of the export that would have found competing bonuses, but weren't there. */
  missingForEffects: string[];
}

export interface EffectSource {
  name: string;
  kind: string;
  effects: Array<{ affix: string; type: string; value: number }>;
}

export interface PlanDeps {
  gearDb: Pick<GearDbService, 'getSlots' | 'findGearBySlot' | 'getGearBySlot' | 'getSetBonus' | 'getSetBonusThresholdDetails'>;
  filigreeDb: Pick<FiligreeDbService, 'getAffixes' | 'getSets' | 'getSetBonus' | 'getSetTiers'>;
  affixSvc: AffixService;
  rules: AffixTotalRules;
  names: DdoBuilderNames | null;
  effects: ReadonlyArray<EffectSource>;
  /** The planner's current item level range and the highest level in the data. */
  levelRange: [number, number];
  maxLevel: number;
}

/** Where "endgame" starts, as the setup wizard has it (start/new-build-plan.ts). */
const ENDGAME_MIN_LEVEL = 30;

export function planDdoBuilderImport(parsed: DdoBuilderExport, date: string, deps: PlanDeps): DdoBuilderImportPlan {
  const gear = parsed.gear ? matchDdoBuilderGear(parsed.gear, parsed.level, deps) : null;
  const entries = competingEntries(parsed, deps.effects);
  const reported = reportedStats(parsed);
  const gearTotal = gear ? ddoBuilderGearTotal(gear, entries, deps) : null;
  return {
    parsed,
    gear,
    entries,
    baseline: baselineOf(reported, parsed.level, date, gearTotal),
    levelRange: parsed.level === null ? null : levelRangeFor(parsed.level, deps.levelRange, deps.maxLevel),
    missingForEffects: [
      ...(parsed.sections.includes('feats') ? [] : ['Class and Feat Selection']),
      ...(parsed.sections.includes('buffs') ? [] : ['Self and Party Buffs']),
    ],
  };
}

/**
 * The bonuses competing with gear the export shows the character has: feats from its feat
 * sections, spells and buffs from Self and Party Buffs or the active stances. One entry per
 * affix and bonus type, at the best value a source gives.
 */
export function competingEntries(parsed: DdoBuilderExport, effects: ReadonlyArray<EffectSource>): Array<Omit<ExternalAffixEntry, 'id'>> {
  const feats = new Set(parsed.feats.map(name => name.toLowerCase()));
  const buffs = new Set([...parsed.buffs, ...parsed.stances.map(stance => stance.replace(/^[^:]*:\s*/, ''))]
    .map(name => name.toLowerCase()));
  const best = new Map<string, Omit<ExternalAffixEntry, 'id'>>();
  for (const source of effects) {
    const has = source.kind === 'feat' ? feats.has(source.name.toLowerCase()) : buffs.has(source.name.toLowerCase());
    if (!has) {
      continue;
    }
    for (const effect of source.effects) {
      const key = `${effect.affix}\u0000${effect.type}`;
      if ((best.get(key)?.value ?? -Infinity) < effect.value) {
        best.set(key, { affixName: effect.affix, bonusType: effect.type, kind: 'value', value: effect.value, label: source.name });
      }
    }
  }
  return [...best.values()];
}

/** The planner's total for an affix over DDOBuilder's gear and the competing bonuses: its gear's share of a stat. */
function ddoBuilderGearTotal(gear: GearMatch, entries: Array<Omit<ExternalAffixEntry, 'id'>>, deps: PlanDeps): (affix: string) => number {
  const slots = new Map<string, Item | null>(deps.gearDb.getSlots().map(slot => [slot, gear.slots.get(slot) ?? null]));
  const model = buildModelOf({
    slots,
    filigreeLoadout: gear.filigree,
    externalEntries: entries.map((entry, index) => ({ ...entry, id: String(index + 1) })),
    tracked: new Set(),
    unknownItems: [],
  }, deps);
  const cache = new Map<string, number>();
  return affix => {
    let total = cache.get(affix);
    if (total === undefined) {
      total = affixTotal(model, deps.affixSvc, deps.rules, affix).total;
      cache.set(affix, total);
    }
    return total;
  };
}

/**
 * The item level range for a character of `level`: its top is the level (the character can't
 * wear more), its bottom stays where it was unless that's above the top - then the wizard's
 * Endgame bottom for level 30 and up, 1 below.
 */
export function levelRangeFor(level: number, [min]: [number, number], maxLevel: number): [number, number] {
  const top = Math.min(level, maxLevel);
  const bottom = min <= top ? min : (top >= ENDGAME_MIN_LEVEL ? ENDGAME_MIN_LEVEL : 1);
  return [bottom, top];
}
