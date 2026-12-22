import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { merge, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { QueryParamsService } from '../build/query-params.service';
import { BuildCompareService } from '../compare/build-compare.service';
import { BuildComparison } from '../compare/build-comparison';
import { ComparisonResultsComponent } from '../comparison-results/comparison-results.component';
import { GearDescriptionComponent } from '../gear-description/gear-description.component';
import { Item } from '../gear/item';
import { slotLabel } from '../gear/slot-display';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { AffixChange } from '../planner/upgrade-swaps';
import { UpgradeSearch, UpgradeSwap, UpgradeSwapsService } from '../planner/upgrade-swaps.service';
import { AnalyticsService } from '../shared/analytics.service';
import { SlotIconComponent } from '../slot-icon/slot-icon.component';
import { SlotUndoService } from '../undo/slot-undo.service';

/** Swaps shown at first, and added by each Show more. */
export const UPGRADES_PAGE_SIZE = 10;
/** A slot's swaps beyond this many wait behind every other slot's best ones. */
const FIRST_PER_SLOT = 3;
/** How long the build must sit still after an edit before the search runs again. */
const RESEARCH_DELAY_MS = 300;

/**
 * The Upgrades view: single-item swaps that raise tracked affixes and lower none (UpgradeSwapsService),
 * best first, each with its details as the compare page shows two builds, and a button to equip it.
 * Swaps that lower one tracked affix follow them. The list follows the build: an
 * edit, here or anywhere, runs the search again.
 */
@Component({
  selector: 'app-upgrades',
  templateUrl: './upgrades.component.html',
  styleUrls: ['../shared/pill-button.css', './upgrades.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ComparisonResultsComponent, NgComponentOutlet, SlotIconComponent],
})
export class UpgradesComponent implements OnInit, OnDestroy {
  /** The last search's answer; kept on screen while a new one runs. */
  search: UpgradeSearch | null = null;
  searching = false;
  shownCount = UPGRADES_PAGE_SIZE;
  /** What the list shows, worked out when the search or the switch changes. */
  visible: UpgradeSwap[] = [];
  /** Swaps the list holds beyond those shown, for Show more. */
  remaining = 0;
  tracksAffixes = false;
  hasGear = false;

  /**
   * How the suggestion drawer's preview shows an item, for the two items of a swap. Declared in the
   * eager AppModule, so it's rendered with ngComponentOutlet rather than imported here.
   */
  readonly gearDescription = GearDescriptionComponent;

  private readonly open = new Set<UpgradeSwap>();
  private readonly cardInputs = new WeakMap<Item, Record<string, unknown>>();
  private readonly comparisons = new WeakMap<UpgradeSwap, BuildComparison>();
  private subscription = new Subscription();
  private run = 0;

  constructor(
    private readonly upgrades: UpgradeSwapsService,
    private readonly equipped: EquippedService,
    private readonly compare: BuildCompareService,
    private readonly queryParams: QueryParamsService,
    private readonly filters: FiltersService,
    private readonly slotUndo: SlotUndoService,
    private readonly analytics: AnalyticsService,
    private readonly cdr: ChangeDetectorRef
  ) { }

  ngOnInit(): void {
    this.refresh();
    this.subscription.add(merge(
      this.queryParams.combinedParamsChanges,
      this.equipped.getEquippedItemEvents(),
      this.equipped.getImportantAffixesObservable(),
      this.filters.getItemFilters()
    ).pipe(debounceTime(RESEARCH_DELAY_MS)).subscribe(() => this.refresh()));
  }

  ngOnDestroy(): void {
    this.run++;
    this.subscription.unsubscribe();
  }

  /** Runs the search for the build as it is now, dropping any search still running. */
  async refresh(): Promise<void> {
    const run = ++this.run;
    this.tracksAffixes = this.equipped.getImportantAffixes().size > 0;
    this.hasGear = [...this.equipped.getSlotsSnapshot().values()].some(Boolean);
    if (!this.tracksAffixes || !this.hasGear) {
      this.search = null;
      this.searching = false;
      this.refreshView();
      return;
    }
    this.searching = true;
    this.cdr.markForCheck();
    const search = await this.upgrades.find(() => run !== this.run);
    if (run !== this.run || !search) {
      return;
    }
    this.search = search;
    this.searching = false;
    this.open.clear();
    this.shownCount = UPGRADES_PAGE_SIZE;
    this.refreshView();
  }

  showMore(): void {
    this.shownCount += UPGRADES_PAGE_SIZE;
    this.refreshView();
  }

  isOpen(swap: UpgradeSwap): boolean {
    return this.open.has(swap);
  }

  toggleDetails(swap: UpgradeSwap): void {
    if (this.open.has(swap)) {
      this.open.delete(swap);
    } else {
      this.open.add(swap);
    }
  }

  /** The swap's build against the build as it is, as the compare page would show the two. */
  comparisonOf(swap: UpgradeSwap): BuildComparison | null {
    if (!this.search) {
      return null;
    }
    let comparison = this.comparisons.get(swap);
    if (!comparison) {
      comparison = this.compare.compare(this.search.before, swap.after);
      this.comparisons.set(swap, comparison);
    }
    return comparison;
  }

  equip(swap: UpgradeSwap): void {
    if (!this.equipped.canEquip(swap.item)) {
      return;
    }
    const before = this.slotUndo.before();
    this.equipped.set(swap.item);
    this.slotUndo.offerUndo(before);
    this.analytics.track('planner_equip_item', {
      equip_source: 'upgrades',
      slot: swap.slot,
      trade: swap.lowered.length > 0,
    });
  }

  /** The augment slots only the new item has: "an empty Yellow augment slot", "2 empty Blue augment slots". */
  emptySlotsText(swap: UpgradeSwap): string {
    const counts = new Map<string, number>();
    swap.emptySlots.forEach(slot => counts.set(slot, (counts.get(slot) ?? 0) + 1));
    return [...counts].map(([slot, count]) => {
      const color = slot.replace(/ ?Augment Slot$/, '');
      const noun = `${color ? color + ' ' : ''}augment slot${count > 1 ? 's' : ''}`;
      return count > 1 ? `${count} empty ${noun}` : `an empty ${noun}`;
    }).join(', ');
  }

  /** GearDescriptionComponent's inputs for one of a swap's items: read-only, as the list judged it. */
  cardInputsOf(item: Item): Record<string, unknown> {
    let inputs = this.cardInputs.get(item);
    if (!inputs) {
      inputs = { item, readonly: true, equipOnChange: false };
      this.cardInputs.set(item, inputs);
    }
    return inputs;
  }

  slotName(slot: string): string {
    return slotLabel(slot);
  }

  /** "Constitution +2", "Freedom of Movement gained". */
  changeText(change: AffixChange): string {
    if (change.checklist) {
      return `${change.name} ${change.after > change.before ? 'gained' : 'lost'}`;
    }
    const delta = change.after - change.before;
    return `${change.name} ${delta > 0 ? '+' : '−'}${+Math.abs(delta).toFixed(2)}`;
  }

  /** The crafting chosen for the swapped-in item, as its slots show it. */
  craftingOf(swap: UpgradeSwap): string[] {
    return (swap.item.crafting ?? [])
      .filter(craftable => craftable.selected?.affixes.length || craftable.selected?.set)
      .map(craftable => craftable.selected.describe(true, false));
  }

  swapKey(swap: UpgradeSwap): string {
    return `${swap.slot}|${swap.item.name}`;
  }

  /** Upgrades, then trades, each with every slot's best few first. */
  private listed(): UpgradeSwap[] {
    const swaps = this.search?.swaps ?? [];
    return [
      ...arrangeBySlot(swaps.filter(swap => !swap.lowered.length)),
      ...arrangeBySlot(swaps.filter(swap => swap.lowered.length)),
    ];
  }

  private refreshView(): void {
    const listed = this.listed();
    this.visible = listed.slice(0, this.shownCount);
    this.remaining = listed.length - this.visible.length;
    this.cdr.markForCheck();
  }
}

/** Swaps in their order, but each slot's first FIRST_PER_SLOT ahead of any slot's later ones. */
function arrangeBySlot(swaps: UpgradeSwap[]): UpgradeSwap[] {
  const perSlot = new Map<string, number>();
  const first: UpgradeSwap[] = [];
  const rest: UpgradeSwap[] = [];
  for (const swap of swaps) {
    const rank = perSlot.get(swap.slot) ?? 0;
    perSlot.set(swap.slot, rank + 1);
    (rank < FIRST_PER_SLOT ? first : rest).push(swap);
  }
  return [...first, ...rest];
}
