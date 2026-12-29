import { Injectable } from '@angular/core';

import { AffixService } from '../../affixes/affix.service';
import { AffixTotalRules } from '../../affixes/build-totals';
import { visibleTypeRulesOf } from '../../affixes/tracked-affix-derivation';
import { FiligreeDbService } from '../../gear/filigree-db.service';
import { GearDbService } from '../../gear/gear-db.service';
import { CharacterTotalsService } from '../../planner/character-totals.service';
import { EquippedService } from '../../planner/equipped.service';
import { FiligreeLoadoutService } from '../../planner/filigree-loadout.service';
import { FiltersService } from '../../planner/filters.service';
import { AppUpdateService } from '../../shared/app-update.service';
import { QueryParamsService } from '../query-params.service';
import { parseDdoBuilderExport } from './ddobuilder-forum-parse';
import { DdoBuilderImportPlan, EffectSource, planDdoBuilderImport } from './ddobuilder-import';
import { DdoBuilderNamesService } from './ddobuilder-names.service';

/**
 * Imports a character from DDOBuilder's Forum Export: its gear, the bonuses it has that compete
 * with gear (as Non-gear entries), its stat baseline and its level range.
 *
 * Only the import dialog uses this, and the dialog is its own chunk, so the parser, the names
 * and the effects table stay out of the initial bundle.
 */
@Injectable({ providedIn: 'root' })
export class DdoBuilderImportService {
  private readonly rules: AffixTotalRules;
  private effects: ReadonlyArray<EffectSource> | null = null;

  constructor(
    private readonly gearDb: GearDbService,
    private readonly filigreeDb: FiligreeDbService,
    private readonly affixSvc: AffixService,
    private readonly names: DdoBuilderNamesService,
    private readonly equipped: EquippedService,
    private readonly filigree: FiligreeLoadoutService,
    private readonly filters: FiltersService,
    private readonly characterTotals: CharacterTotalsService,
    private readonly queryParams: QueryParamsService,
    private readonly updates: AppUpdateService,
  ) {
    this.rules = visibleTypeRulesOf(gearDb, affixSvc);
  }

  /** Loads what planning needs (the names and the effects table); call before plan(). False when it couldn't. */
  async load(): Promise<boolean> {
    const names = await this.names.load();
    if (!this.effects) {
      const loaded = await this.updates.loadOnDemand('ddobuilder_effects', () => import('./ddobuilder-effects.json'));
      this.effects = loaded ? (loaded.default as { sources: EffectSource[] }).sources : null;
    }
    return !!names && !!this.effects;
  }

  /** What importing `text` would do; null when it isn't a DDOBuilder Forum Export. */
  plan(text: string, today: Date = new Date()): DdoBuilderImportPlan | null {
    const parsed = parseDdoBuilderExport(text);
    if (!parsed) {
      return null;
    }
    return planDdoBuilderImport(parsed, isoDay(today), {
      gearDb: this.gearDb,
      filigreeDb: this.filigreeDb,
      affixSvc: this.affixSvc,
      rules: this.rules,
      names: this.names.get(),
      effects: this.effects ?? [],
      levelRange: this.filters.getLevelRange(),
      maxLevel: this.filters.getMaxLevel(),
    });
  }

  /**
   * Carries out a plan as one edit, so one step of undo: clears the Non-gear entries and writes
   * the competing bonuses, sets the baseline and the level range, and - with `equipGear` -
   * replaces the gear with DDOBuilder's, emptying the slots it had nothing in or that didn't match.
   */
  apply(plan: DdoBuilderImportPlan, { equipGear }: { equipGear: boolean }): void {
    this.queryParams.asOneEdit(() => {
      if (equipGear && plan.gear) {
        for (const slot of this.gearDb.getSlots()) {
          const item = plan.gear.slots.get(slot);
          if (item) {
            this.equipped.set(item);
          } else if (this.equipped.hasItem(slot)) {
            this.equipped.clearSlot(slot);
          }
        }
        this.filigree.replace(plan.gear.filigree);
      }
      this.equipped.replaceExternalAffixes(plan.entries);
      if (plan.levelRange) {
        this.filters.setLevelRange(...plan.levelRange);
      }
      this.characterTotals.setBaseline(plan.baseline);
    });
  }

  /** Removes the baseline (the Non-gear card's ✕), leaving the entries and gear as they are. */
  removeBaseline(): void {
    this.characterTotals.setBaseline(null);
  }
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
