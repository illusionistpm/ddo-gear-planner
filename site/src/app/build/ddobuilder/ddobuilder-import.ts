import type { AffixService } from '../../affixes/affix.service';
import { affixTotal, AffixTotalRules } from '../../affixes/build-totals';
import type { ExternalAffixEntry } from '../../affixes/external-affix';
import type { FiligreeDbService } from '../../gear/filigree-db.service';
import type { GearDbService } from '../../gear/gear-db.service';
import type { Item } from '../../gear/item';
import { abilityModifier, baselineOf, CharacterBaseline, reportedStats } from '../../planner/character-totals';
import { buildModelOf } from '../../planner/build-snapshot';
import type { DdoBuilderExport, DdoBuilderStatLabel } from './ddobuilder-forum-parse';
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
  /** An enhancement's tree. */
  tree?: string;
  /**
   * `value` for a feat, spell or buff; `values` by rank for an enhancement; `halfAbilityMod` for a
   * trance, worth half that ability's modifier. `stance` is the stance it needs: assumed on, as
   * trances always are on the builds that have them.
   */
  effects: Array<{ affix: string; type: string; value?: number; values?: number[]; halfAbilityMod?: string; stance?: string }>;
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
      ...(parsed.sections.includes('feats') ? [] : ['Level and Feat Selections']),
      ...(parsed.sections.includes('enhancements') ? [] : ['Enhancement Trees']),
      ...(parsed.sections.includes('destinies') ? [] : ['Destiny Trees']),
      ...(parsed.sections.includes('buffs') ? [] : ['Self and Party Buffs']),
    ],
  };
}

/**
 * The bonuses competing with gear the export shows the character has: feats from its feat
 * sections, enhancements and destinies at the ranks taken, spells and buffs from Self and Party
 * Buffs or the active stances. One entry per affix and bonus type, at the best value a source gives.
 */
export function competingEntries(parsed: DdoBuilderExport, effects: ReadonlyArray<EffectSource>): Array<Omit<ExternalAffixEntry, 'id'>> {
  const feats = new Set(parsed.feats.map(name => name.toLowerCase()));
  const buffs = new Set([...parsed.buffs, ...parsed.stances.map(stance => stance.replace(/^[^:]*:\s*/, ''))]
    .map(name => name.toLowerCase()));
  const ranks = new Map(parsed.enhancements.map(taken => [`${taken.tree}\u0000${taken.name}`.toLowerCase(), taken.ranks]));
  const best = new Map<string, Omit<ExternalAffixEntry, 'id'>>();
  for (const source of effects) {
    const taken = source.kind === 'enhancement' ? ranks.get(`${source.tree}\u0000${source.name}`.toLowerCase()) : undefined;
    const has = source.kind === 'feat' ? feats.has(source.name.toLowerCase())
      : source.kind === 'enhancement' ? taken !== undefined
      : buffs.has(source.name.toLowerCase());
    if (!has) {
      continue;
    }
    for (const effect of source.effects) {
      const value = effect.halfAbilityMod ? halfAbilityModifier(parsed, effect.halfAbilityMod)
        : effect.values ? effect.values[Math.min(taken!, effect.values.length) - 1] ?? 0
        : effect.value ?? 0;
      const key = `${effect.affix}\u0000${effect.type}`;
      if (value > 0 && (best.get(key)?.value ?? -Infinity) < value) {
        best.set(key, { affixName: effect.affix, bonusType: effect.type, kind: 'value', value, label: source.name });
      }
    }
  }
  return [...best.values()];
}

const ABILITY_LABELS: Readonly<Record<string, DdoBuilderStatLabel>> = {
  Strength: 'Str', Dexterity: 'Dex', Constitution: 'Con', Intelligence: 'Int', Wisdom: 'Wis', Charisma: 'Cha',
};

/**
 * Half an ability's modifier, rounded down: a trance's bonus (Divine Might's Insight attack and
 * damage from Charisma). From the score DDOBuilder reported, its gear included, as the game
 * snapshots it when the trance starts.
 */
function halfAbilityModifier(parsed: DdoBuilderExport, ability: string): number {
  const label = ABILITY_LABELS[ability];
  const score = label ? parsed.stats[label] : undefined;
  return score === undefined ? 0 : Math.floor(abilityModifier(score) / 2);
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
