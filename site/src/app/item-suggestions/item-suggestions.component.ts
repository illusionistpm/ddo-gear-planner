import { Component, OnInit, OnDestroy, Input, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { Observable, Subscription } from 'rxjs';

import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { Item } from '../gear/item';
import { UserGearService, UserItemLocation } from '../planner/user-gear.service';
import { AnalyticsService } from '../shared/analytics.service';
import { perfAfterFrames, perfMeasure, perfStart } from '../shared/perf-trace';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';
import { DrawerEquipService } from '../suggestion-drawer/drawer-equip.service';
import { slotLabel } from '../gear/slot-display';
import { SlotUndoService } from '../undo/slot-undo.service';
import { FilterSheetService } from '../planner/filter-sheet.service';
import { DataReportService } from '../data-report/data-report.service';
import { SuggestionScorer, withSuggestedCrafting } from '../planner/suggestion-scorer';
import { groupSuggestions, SuggestionGroup, variantDifference } from '../planner/suggestion-groups';
import { hasFinePointer } from '../shared/fine-pointer';

/** How many rows the list shows at first, and adds with each "Show more": a group of similar items is one. */
const PAGE_SIZE = 20;

/** How many of what a group's variants differ in its button names, before "and N more". */
const SIMILAR_SUMMARY_SIZE = 6;

/** What a collapsed group's button says its other items differ by: "with <goals>, <others> and <more> more". */
interface SimilarSummary { lead: string; goals: string[]; others: string[]; more: number }

/** How many minor artifacts the drawer suggests at first, apart from the rest. */
const ARTIFACT_SUGGESTIONS = 3;

@Component({
    selector: 'app-item-suggestions',
    templateUrl: './item-suggestions.component.html',
    styleUrls: ['./item-suggestions.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ItemSuggestionsComponent implements OnInit, OnDestroy {
  @Input() slot!: string;

  current: Observable<Item | null> | null = null;
  gear: Array<Item> = [];
  filteredGear: Array<Item> = [];
  essenceCrafting: Array<Item> = [];
  searchQuery = '';
  /** Touch screens leave the search box unfocused, so the keyboard doesn't cover the list. */
  readonly focusSearchOnOpen = hasFinePointer();
  /** What's in the slot now, shown above the list with a way to clear it. */
  currentItem: Item | null = null;
  /** Rows the list could still show: `gear` is the first of `matches`. */
  remaining = 0;
  /** How many items matching the search the filters are holding back. */
  hiddenByFilters = 0;
  /** How many more, within the filters, carry a banned affix: held back as the filtered ones are. */
  hiddenByBans = 0;
  /** Whether those are listed, below the suggestions: they wait behind a button. */
  showingHidden = false;
  /** The hidden items listed so far, paged like `gear`. */
  hiddenGear: Array<Item> = [];
  hiddenRemaining = 0;
  private hiddenMatches: Array<Item> = [];
  /** `hiddenMatches` once sorted and grouped. */
  private hiddenRows: Array<SuggestionGroup> = [];
  private hiddenSorted = false;
  private hiddenVisibleCount = PAGE_SIZE;
  /** The minor artifacts shown, apart from the rest: a build wears one, in whichever slot suits it. */
  artifacts: Array<Item> = [];
  private rankedArtifacts: Array<Item> = [];
  private scorer: SuggestionScorer | null = null;
  /** Each shown item with its suggested crafting selected, made once per item. */
  private previews = new Map<Item, Item>();
  /** Each preview's gear database item. */
  private originals = new Map<Item, Item>();
  /** Items within the filters that carry a banned affix, with the banned affixes' names. */
  private banned = new Map<Item, string[]>();
  private suggestedGear: Array<SuggestionGroup> = [];
  private matches: Array<SuggestionGroup> = [];
  /**
   * The items folded behind each shown row's item (groupSuggestions), by the shown copy, and the rows
   * the player has opened.
   */
  private similar = new Map<Item, Item[]>();
  private summaries = new Map<Item, SimilarSummary>();
  private expanded = new Set<Item>();
  private visibleCount = PAGE_SIZE;
  private userItemsChangedSubscription?: Subscription;
  private currentItemSubscription?: Subscription;

  constructor(
    public gearDB: GearDbService,
    public equipped: EquippedService,
    public userGear: UserGearService,
    private analytics: AnalyticsService,
    private suggestionDrawer: SuggestionDrawerService,
    private drawerEquip: DrawerEquipService,
    private slotUndo: SlotUndoService,
    private filterSheet: FilterSheetService,
    private changeDetector: ChangeDetectorRef,
    private dataReport: DataReportService
  ) { }

  reportProblem() {
    void this.dataReport.open({ slot: this.slot }, 'suggestion_drawer');
  }

  ngOnDestroy() {
    this.userItemsChangedSubscription?.unsubscribe();
    this.currentItemSubscription?.unsubscribe();
  }

  get slotName(): string {
    return slotLabel(this.slot);
  }

  get nextPageSize(): number {
    return Math.min(PAGE_SIZE, this.remaining);
  }

  get nextHiddenPageSize(): number {
    return Math.min(PAGE_SIZE, this.hiddenRemaining);
  }

  /** Everything held back: by the filters, and by bans. */
  get hiddenCount(): number {
    return this.hiddenByFilters + this.hiddenByBans;
  }

  /** What holds the hidden items back, for "hidden by your ...". */
  get hiddenBy(): string {
    return this.hiddenByFilters && this.hiddenByBans ? 'your filters and bans' : this.hiddenByBans ? 'your bans' : 'your filters';
  }

  /** The banned affixes a listed item carries, by name; [] for none. */
  bannedAffixesOf(item: Item): string[] {
    return this.banned.get(this.originals.get(item) ?? item) ?? [];
  }

  isCurrent(item: Item): boolean {
    return !!this.currentItem && item.name === this.currentItem.name;
  }

  openFilters() {
    this.filterSheet.open();
  }

  /** How many more artifacts "Show more" would add. */
  get hiddenArtifactCount(): number {
    return this.rankedArtifacts.length - this.artifacts.length;
  }

  showAllArtifacts() {
    this.artifacts = this.rankedArtifacts.map(item => this.preview(item));
  }

  /** How many items are folded behind this shown item. */
  similarCount(item: Item): number {
    return this.similar.get(item)?.length ?? 0;
  }

  /** How many of the items folded behind this one the player owns (a Trove import). */
  similarOwnedCount(item: Item): number {
    return (this.similar.get(item) ?? []).filter(other => this.userOwnsItem(other)).length;
  }

  /**
   * What the items folded behind `item` have that it doesn't - an affix each, or a weapon type - for
   * its button: tracked goals first, then the rest in the order they ranked, the first
   * SIMILAR_SUMMARY_SIZE of them.
   */
  similarSummary(item: Item): SimilarSummary {
    let summary = this.summaries.get(item);
    if (!summary) {
      const goals: string[] = [];
      const others: string[] = [];
      const differences = (this.similar.get(item) ?? []).map(other => variantDifference(item, other));
      // An item's level versions read best as levels, highest first: "at level 32, 28, 24".
      const levels = differences.length > 0 && differences.every(difference => difference.level);
      if (levels) {
        differences.sort((a, b) => Number(b.label) - Number(a.label) || a.label.localeCompare(b.label));
      }
      for (const { label, affix } of differences) {
        const list = affix && this.equipped.isImportantAffix(affix) ? goals : others;
        if (!goals.includes(label) && !others.includes(label)) {
          list.push(label);
        }
      }
      const shownGoals = goals.slice(0, SIMILAR_SUMMARY_SIZE);
      const shownOthers = others.slice(0, SIMILAR_SUMMARY_SIZE - shownGoals.length);
      summary = {
        lead: levels ? 'at level' : 'with', goals: shownGoals, others: shownOthers,
        more: goals.length + others.length - shownGoals.length - shownOthers.length,
      };
      this.summaries.set(item, summary);
    }
    return summary;
  }

  similarNames(item: Item): string {
    return (this.similar.get(item) ?? []).map(other => other.name).join(', ');
  }

  isExpanded(item: Item): boolean {
    return this.expanded.has(item);
  }

  /** The items folded behind `item`, as shown once its row is opened. */
  similarShown(item: Item): Item[] {
    return this.expanded.has(item) ? (this.similar.get(item) ?? []).map(other => this.preview(other)) : [];
  }

  toggleSimilar(item: Item) {
    if (this.expanded.delete(item)) {
      return;
    }
    this.expanded.add(item);
    this.analytics.track('planner_suggestion_group_expand', {
      slot: this.slot,
      group_size: this.similarCount(item) + 1
    });
  }

  showMore() {
    this.visibleCount += PAGE_SIZE;
    this.showMatches();
  }

  showHidden() {
    this.showingHidden = true;
    this.showHiddenMatches();
  }

  showMoreHidden() {
    this.hiddenVisibleCount += PAGE_SIZE;
    this.showHiddenMatches();
  }

  userOwnsItem(item: Item): boolean {
    return !!item?.name && this.userGear.hasItem(item.name);
  }

  getUserItemLocations(item: Item): UserItemLocation[] | undefined {
    return item?.name ? this.userGear.getItemLocations(item.name) : undefined;
  }

  ngOnInit() {
    const done = perfStart('ItemSuggestionsComponent.ngOnInit');
    this.userItemsChangedSubscription = this.userGear.userItemsChanged$.subscribe(() => {
      this.changeDetector.markForCheck();
    });
    this.current = this.equipped.getSlot(this.slot);
    this.currentItemSubscription?.unsubscribe();
    this.currentItemSubscription = this.current?.subscribe(item => {
      this.currentItem = item;
      this.changeDetector.markForCheck();
    });

    const shortlist: Array<Item> = [];
    this.filteredGear = this.equipped.getCompatibleGearForSlot(this.slot, this.gearDB.getFilteredGearBySlot(this.slot) || []);
    this.banned.clear();
    // Groups and what their buttons say follow the build's goals: work them out afresh.
    this.summaries.clear();
    for (const gear of this.filteredGear) {
      // An item with a banned affix is held back like one the filters hide: found by search or Show hidden.
      const bannedAffixes = this.equipped.bannedAffixesOf(gear);
      if (bannedAffixes.length) {
        this.banned.set(gear, bannedAffixes);
      } else {
        shortlist.push(gear);
      }
    }

    const score = this.equipped.getSuggestionScorer(this.slot);
    this.scorer = score;
    const scores = perfMeasure('ItemSuggestionsComponent.scoreItems', () => {
      const scoreMap = new Map<Item, number>();
      for (const item of shortlist) {
        scoreMap.set(item, score(item));
      }
      return scoreMap;
    });

    perfMeasure('ItemSuggestionsComponent.sortItems', () => {
      shortlist.sort((a, b) => (scores.get(b) || 0) - (scores.get(a) || 0));
    });

    this.rankedArtifacts = shortlist.filter(item => item.artifact);
    this.artifacts = this.rankedArtifacts.slice(0, ARTIFACT_SUGGESTIONS).map(item => this.preview(item));
    this.suggestedGear = perfMeasure('ItemSuggestionsComponent.groupItems', () =>
      groupSuggestions(shortlist.filter(item => !item.artifact), this.keepApart));
    this.updateDisplayedGear();

    this.essenceCrafting = this.filteredGear.filter(item => item.isGeneratedEssenceCraftingBlank());
    done({
      slot: this.slot,
      filtered: this.filteredGear.length,
      suggested: this.gear.length,
      artifacts: this.artifacts.length,
      essenceCrafting: this.essenceCrafting.length
    });
    perfAfterFrames('paint after item suggestions init');
  }

  clearSlot() {
    const before = this.slotUndo.before();
    this.equipped.clearSlot(this.slot);
    this.slotUndo.offerUndo(before);
    this.analytics.track('planner_clear_slot', {
      slot: this.slot,
      clear_source: 'slot_suggestions'
    });
    this.suggestionDrawer.close();
  }

  equipItem(item: Item, fromGroup = false) {
    this.drawerEquip.equip(item, 'slot_suggestions', { fromGroup });
  }

  onChange(slot: string) {
    return (newVal: Item | string) => {
      if (newVal instanceof Item) {
        this.gear = [this.preview(newVal)];
      } else {
        const found = this.filteredGear.find(item => item.name === newVal);
        if (found) {
          this.gear = [this.preview(found)];
        } else {
          this.gear = [];
        }
      }
    };
  }

  onSearchQueryChanged() {
    this.updateDisplayedGear();
  }

  private updateDisplayedGear() {
    const query = this.searchQuery.trim().toLowerCase();
    this.visibleCount = PAGE_SIZE;
    // A search is for an item by name: nothing is folded away.
    this.matches = query
      ? this.filteredGear
        .filter(item => !this.banned.has(item) && this.itemMatchesSearch(item, query))
        .sort(this.sortSearchResults(query))
        .map(item => ({ item, similar: [] }))
      : this.suggestedGear;
    const byFilters = this.findHiddenByFilters(query);
    const byBans = [...this.banned.keys()].filter(item => !query || this.itemMatchesSearch(item, query));
    this.hiddenMatches = [...byFilters, ...byBans];
    this.hiddenSorted = false;
    this.hiddenByFilters = byFilters.length;
    this.hiddenByBans = byBans.length;
    this.hiddenVisibleCount = PAGE_SIZE;
    this.showMatches();
    if (this.showingHidden) {
      this.showHiddenMatches();
    }
  }

  private showHiddenMatches() {
    // Sorted only once shown: scoring is the costly part, and most drawers never show them.
    if (!this.hiddenSorted) {
      const query = this.searchQuery.trim().toLowerCase();
      if (query) {
        this.hiddenRows = this.hiddenMatches.sort(this.sortSearchResults(query)).map(item => ({ item, similar: [] }));
      } else {
        const scorer = this.scorer ?? this.equipped.getSuggestionScorer(this.slot);
        const scores = new Map(this.hiddenMatches.map(item => [item, scorer(item)]));
        this.hiddenMatches.sort((a, b) => (scores.get(b) || 0) - (scores.get(a) || 0));
        this.hiddenRows = groupSuggestions(this.hiddenMatches, this.keepApart);
      }
      this.hiddenSorted = true;
    }
    this.hiddenGear = this.showRows(this.hiddenRows.slice(0, this.hiddenVisibleCount));
    this.hiddenRemaining = this.hiddenRows.length - this.hiddenGear.length;
  }

  private showMatches() {
    this.gear = this.showRows(this.matches.slice(0, this.visibleCount));
    this.remaining = this.matches.length - this.gear.length;
  }

  /** The rows' items as shown, noting what each folds behind it. */
  private showRows(rows: ReadonlyArray<SuggestionGroup>): Item[] {
    return rows.map(row => {
      const shown = this.preview(row.item);
      if (row.similar.length) {
        this.similar.set(shown, row.similar);
      } else {
        this.similar.delete(shown);
      }
      return shown;
    });
  }

  /**
   * What the slot holds keeps a row of its own rather than fold behind a similar one, so it's marked
   * Equipped where it ranks. Owned items fold like any other - a player may own many of a group -
   * and the "+N similar" button says how many are theirs.
   */
  private readonly keepApart = (item: Item): boolean => this.isCurrent(item);

  /**
   * A copy of the item with the crafting the scorer would give it already selected, so the drawer
   * shows (and equips) what it's scored for rather than empty slots. The player can change those
   * choices in the drawer before equipping; they edit this copy, never the gear database's item.
   * Worked out only for items shown.
   */
  private preview(item: Item): Item {
    let shown = this.previews.get(item);
    if (!shown) {
      shown = withSuggestedCrafting(item, this.scorer ? this.scorer.suggestedCrafting(item) : []);
      this.previews.set(item, shown);
      this.originals.set(shown, item);
    }
    return shown;
  }

  /** Items matching the search that would be listed with every filter off, unsorted. */
  private findHiddenByFilters(query: string) {
    if (this.gearDB.itemFiltersHideNothing()) {
      return [];
    }
    const unfiltered = this.equipped.getCompatibleGearForSlot(this.slot, this.gearDB.getGearBySlot(this.slot) || []);
    const shown = new Set(this.filteredGear);
    return unfiltered.filter(item => !shown.has(item) && (!query || this.itemMatchesSearch(item, query)));
  }

  private itemMatchesSearch(item: Item, query: string) {
    return this.getSearchTerms(item).some(term => term.includes(query));
  }

  private getSearchTerms(item: Item) {
    return [(item.name || '').toLowerCase()];
  }

  private sortSearchResults(query: string) {
    return (a: Item, b: Item) => {
      const aIndex = this.getSortIndex(query, a);
      const bIndex = this.getSortIndex(query, b);

      if (aIndex !== bIndex) {
        return aIndex - bIndex;
      }

      return a.name.localeCompare(b.name);
    };
  }

  private getSortIndex(query: string, item: Item) {
    for (const term of this.getSearchTerms(item)) {
      const words = term.split(' ');
      const wordIndex = words.findIndex(word => word.startsWith(query));
      if (wordIndex >= 0) {
        return wordIndex;
      }
    }

    return 999;
  }

  close() {
    this.suggestionDrawer.close();
  }
}
