import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, filter, merge, Observable, Subject, Subscription } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { affixTotal, AffixTotalRules } from '../affixes/build-totals';
import { visibleTypeRulesOf } from '../affixes/tracked-affix-derivation';
import { CHAR_TOTALS_KEY } from '../build/build-param-keys';
import { ParamsAdapter, QueryParamsListener, QueryParamsService } from '../build/query-params.service';
import { QueryParamRecord } from '../build/query-param-types';
import { GearDbService } from '../gear/gear-db.service';
import {
  CharacterBaseline, CharacterTotal, characterTotalsOf, decodeBaseline, encodeBaseline
} from './character-totals';
import { EquippedService } from './equipped.service';
import { FiligreeLoadoutService } from './filigree-loadout.service';

/**
 * The character's stat totals with the planner's gear, from the baseline a DDOBuilder import
 * left in the build (the `chartotals` param; character-totals.ts has the arithmetic).
 *
 * Worked out when read, after any change to the gear, the Non-gear entries, the filigree or
 * the baseline - no timers, so nothing outlives a spec's TestBed.
 */
@Injectable({ providedIn: 'root' })
export class CharacterTotalsService implements QueryParamsListener, OnDestroy {
  private baseline: CharacterBaseline | null = null;
  private readonly params = new BehaviorSubject<QueryParamRecord | null>(null);
  private readonly changes = new Subject<void>();
  private readonly rules: AffixTotalRules;
  private cached: Map<string, CharacterTotal> | null = null;
  private readonly subscription: Subscription;

  constructor(
    private readonly queryParams: QueryParamsService,
    private readonly equipped: EquippedService,
    private readonly filigree: FiligreeLoadoutService,
    private readonly affixSvc: AffixService,
    gearDb: GearDbService,
  ) {
    this.rules = visibleTypeRulesOf(gearDb, affixSvc);
    // Not the initial null: created after the first URL (a spec's lazy injection), its replay would
    // count as an edit and end a bare URL's hold (QueryParamsService.holdUntilFirstEdit).
    this.queryParams.register(this, this.params.pipe(filter(record => record !== null)));
    this.queryParams.subscribe(this);
    this.subscription = merge(
      this.equipped.getEquippedItemEvents(),
      this.equipped.getExternalAffixesObservable(),
      this.equipped.getActiveSetBonusesObservable(),
      this.filigree.getLoadoutObservable(),
    ).subscribe(() => this.invalidate());
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  updateFromParams(params: ParamsAdapter): void {
    this.baseline = decodeBaseline(params.get(CHAR_TOTALS_KEY));
    this.params.next(this.record());
    this.invalidate();
  }

  getBaseline(): CharacterBaseline | null {
    return this.baseline;
  }

  setBaseline(baseline: CharacterBaseline | null): void {
    this.baseline = baseline;
    this.params.next(this.record());
    this.invalidate();
  }

  /** Emits after anything the totals depend on changes. */
  getChanges(): Observable<void> {
    return this.changes.asObservable();
  }

  /** Each stat's total with the planner's gear, by stat key; null without a baseline. */
  getTotals(): ReadonlyMap<string, CharacterTotal> | null {
    if (!this.baseline) {
      return null;
    }
    this.cached ??= characterTotalsOf(this.baseline,
      affix => affixTotal(this.equipped.getBuildView(), this.affixSvc, this.rules, affix).total);
    return this.cached;
  }

  /** The total of the stat whose gear part is `affixName`'s (the row of a tracked affix), if there is one. */
  getTotalForAffix(affixName: string): CharacterTotal | null {
    for (const total of this.getTotals()?.values() ?? []) {
      if (total.def.affix === affixName) {
        return total;
      }
    }
    return null;
  }

  private record(): QueryParamRecord {
    return this.baseline ? { [CHAR_TOTALS_KEY]: encodeBaseline(this.baseline) } : {};
  }

  private invalidate(): void {
    this.cached = null;
    this.changes.next();
  }
}
