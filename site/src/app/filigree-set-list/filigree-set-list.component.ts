import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { merge, Subscription } from 'rxjs';

import { AffixService } from '../affixes/affix.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { SetBonusThreshold } from '../gear/gear-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { describeFiligreeAffixes } from '../gear/filigree-text';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { filigreeSetBans, makeFiligreeSetNeedLookup, rankFiligreeSets } from '../planner/filigree-set-ranking';
import { AnalyticsService } from '../shared/analytics.service';

export interface FiligreeSetListEntry {
  name: string;
  /** Pieces slotted now, weapon and artifact together. */
  slotted: number;
  tiers: SetBonusThreshold[];
  pieceCount: number;
  /** The tracked affixes its pieces' own bonuses give, for the fold's header; not counting banned pieces. */
  trackedAffixes: string[];
  /** Banned affixes its bonuses give: what holds it back. */
  bannedBonuses: string[];
  /** Banned affixes some of its pieces give, for the fold's header. */
  bannedPieces: string[];
  searchText: string;
}

/**
 * Every filigree set, the ones worth most to the build's goals first (filigree-set-ranking.ts), each
 * with its bonuses and, folded, its pieces to slot. The worth only orders the list; it isn't shown.
 * Each card has the set's Auto fill menu (FiligreeFillMenuComponent).
 *
 * Bans work as in the item suggestions: a set whose bonuses give a banned affix (or that has no piece
 * without one) is held back, under "Show N sets hidden by your bans", where a badge says which. A
 * piece with a banned affix doesn't count toward its set's worth, and is marked in the fold.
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
  /** Sets held back by the bans, in the same order. */
  heldBackSets: FiligreeSetListEntry[] = [];
  visibleHeldBack: FiligreeSetListEntry[] = [];
  showHeldBack = false;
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
      this.equipped.getBannedAffixesObservable(),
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
    const bannedIn = (affixes: Parameters<EquippedService['bannedAffixesIn']>[0]) => this.equipped.bannedAffixesIn(affixes);
    const setPieces = this.filigree.getSetPieces();
    const order = rankFiligreeSets(this.filigreeDb, flatten, needFor, bannedIn);
    this.ranked = this.equipped.getImportantAffixes().size > 0;

    const shown: FiligreeSetListEntry[] = [];
    const heldBack: FiligreeSetListEntry[] = [];
    for (const name of order) {
      const slotted = setPieces.get(name) ?? 0;
      const tiers = this.filigreeDb.getSetTiers(name, slotted);
      const pieces = this.filigreeDb.getFiligreesInSet(name);
      const bans = filigreeSetBans(name, this.filigreeDb, bannedIn);
      const trackedAffixes = new Set<string>();
      const pieceTexts: string[] = [];
      for (const piece of pieces) {
        const affixes = this.filigreeDb.getAffixes({ name: piece, rare: false });
        pieceTexts.push(piece, describeFiligreeAffixes(affixes));
        if (bans.pieces.has(piece)) {
          continue;
        }
        // Named as the piece gives it: a Universal Spell Power piece helps a tracked Fire Spell
        // Power, but saying "Fire Spell Power" would name a bonus no piece has.
        for (const affix of affixes) {
          if (flatten([affix]).some(member => isTracked(member.name))) {
            trackedAffixes.add(affix.name);
          }
        }
      }
      const bonusText = tiers.flatMap(tier => tier.affixes.map(affix => affix.name)).join(' ');
      const entry: FiligreeSetListEntry = {
        name,
        slotted,
        tiers,
        pieceCount: pieces.length,
        trackedAffixes: [...trackedAffixes],
        bannedBonuses: bans.bonuses,
        bannedPieces: [...new Set([...bans.pieces.values()].flat())],
        searchText: [name, bonusText, ...pieceTexts].join(' ').toLowerCase(),
      };
      (bans.heldBack ? heldBack : shown).push(entry);
    }
    this.sets = shown;
    this.heldBackSets = heldBack;
    this.applySearch();
  }

  private applySearch() {
    const term = this.search.trim().toLowerCase();
    const matching = (sets: FiligreeSetListEntry[]) => term ? sets.filter(set => set.searchText.includes(term)) : sets;
    this.visibleSets = matching(this.sets);
    this.visibleHeldBack = matching(this.heldBackSets);
    this.changeDetector.markForCheck();
  }
}
