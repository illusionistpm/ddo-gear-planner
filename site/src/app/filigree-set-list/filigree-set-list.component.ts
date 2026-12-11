import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { merge, Subscription } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { SetBonusThreshold } from '../gear/gear-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { describeFiligreeAffixes } from '../gear/filigree-text';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { makeFiligreeSetNeedLookup, rankFiligreeSets } from '../planner/filigree-set-ranking';
import { AnalyticsService } from '../shared/analytics.service';

export interface FiligreeSetListEntry {
  name: string;
  /** Pieces slotted now, weapon and artifact together. */
  slotted: number;
  tiers: SetBonusThreshold[];
  pieceCount: number;
  /** The tracked affixes its pieces' own bonuses give, for the fold's header. */
  trackedAffixes: string[];
  searchText: string;
}

/**
 * Every filigree set, the ones worth most to the build's goals first (filigree-set-ranking.ts), each
 * with its bonuses and, folded, its pieces to slot. The worth only orders the list; it isn't shown.
 * Each card has the set's Auto fill menu (FiligreeFillMenuComponent).
 */
@Component({
  selector: 'app-filigree-set-list',
  templateUrl: './filigree-set-list.component.html',
  styleUrls: ['./filigree-set-list.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class FiligreeSetListComponent implements OnInit, OnDestroy {
  sets: FiligreeSetListEntry[] = [];
  visibleSets: FiligreeSetListEntry[] = [];
  /** Whether anything tracked orders the list; with nothing, it is A-Z. */
  ranked = false;
  search = '';
  readonly expanded = new Set<string>();

  private subscription?: Subscription;

  constructor(
    private filigreeDb: FiligreeDbService,
    private filigree: FiligreeLoadoutService,
    private equipped: EquippedService,
    private gearDb: GearDbService,
    private affixSvc: AffixService,
    private analytics: AnalyticsService,
    private changeDetector: ChangeDetectorRef
  ) { }

  ngOnInit() {
    this.subscription = merge(
      this.filigree.getLoadoutObservable(),
      this.equipped.getImportantAffixesObservable(),
      this.gearDb.filters.getItemFilters()
    ).subscribe(() => this.refresh());
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }

  onSearch(value: string) {
    this.search = value;
    this.applySearch();
  }

  toggle(name: string) {
    if (this.expanded.has(name)) {
      this.expanded.delete(name);
    } else {
      this.expanded.add(name);
      this.analytics.track('expand_filigree_set_pieces', { ranked: this.ranked });
    }
  }

  private readonly flatten = (affixes: Parameters<AffixService['flattenAffixGroups']>[0]) =>
    this.affixSvc.flattenAffixGroups(affixes, true);

  private refresh() {
    const flatten = this.flatten;
    const isTracked = (name: string) => this.equipped.isImportantAffix(name);
    const needFor = makeFiligreeSetNeedLookup(this.gearDb, isTracked,
      (name, type) => this.equipped.isAffixTypeIgnored(name, type),
      (name, type) => this.equipped.getCurrentValueForAffixType(name, type));
    const setPieces = this.filigree.getSetPieces();
    const order = rankFiligreeSets(this.filigreeDb, flatten, needFor);
    this.ranked = this.equipped.getImportantAffixes().size > 0;

    this.sets = order.map(name => {
      const slotted = setPieces.get(name) ?? 0;
      const tiers = this.filigreeDb.getSetTiers(name, slotted);
      const pieces = this.filigreeDb.getFiligreesInSet(name);
      const trackedAffixes = new Set<string>();
      const pieceTexts: string[] = [];
      for (const piece of pieces) {
        const affixes = this.filigreeDb.getAffixes({ name: piece, rare: false });
        pieceTexts.push(piece, describeFiligreeAffixes(affixes));
        // Named as the piece gives it: a Universal Spell Power piece helps a tracked Fire Spell
        // Power, but saying "Fire Spell Power" would name a bonus no piece has.
        for (const affix of affixes) {
          if (flatten([affix]).some(member => isTracked(member.name))) {
            trackedAffixes.add(affix.name);
          }
        }
      }
      const bonusText = tiers.flatMap(tier => tier.affixes.map(affix => affix.name)).join(' ');
      return {
        name,
        slotted,
        tiers,
        pieceCount: pieces.length,
        trackedAffixes: [...trackedAffixes],
        searchText: [name, bonusText, ...pieceTexts].join(' ').toLowerCase(),
      };
    });
    this.applySearch();
  }

  private applySearch() {
    const term = this.search.trim().toLowerCase();
    this.visibleSets = term ? this.sets.filter(set => set.searchText.includes(term)) : this.sets;
    this.changeDetector.markForCheck();
  }
}
