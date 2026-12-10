import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, QueryList, ViewChild, ViewChildren
} from '@angular/core';
import { combineLatest, merge, Subscription, tap } from 'rxjs';

import { CraftingSlotControlComponent } from '../../crafting-slot-control/crafting-slot-control.component';
import { isAugmentSystemName } from '../../gear/augment-slots';
import { CraftableOption } from '../../gear/craftable-option';
import { GearDbService } from '../../gear/gear-db.service';
import { Item } from '../../gear/item';
import { slotLabel, slotNumber } from '../../gear/slot-display';
import { AnalyticsService } from '../../shared/analytics.service';
import { SuggestionDrawerService } from '../../suggestion-drawer/suggestion-drawer.service';
import { EquippedService, VisibleSetBonus } from '../equipped.service';
import { FiligreeLoadoutService } from '../filigree-loadout.service';
import { GearCompleteHintService } from '../gear-complete-hint.service';
import {
  CraftingSlotGroup, CraftingSlotOverview, CraftingSlotRow, CraftingSlotSummary, deriveCraftingSlotOverview, isCraftingSlotEmpty
} from './crafting-slot-groups';
import { splitIntoColumns } from './crafting-columns';
import { canStartCraftingSlotSwap, canSwapCraftingSlots, swapCraftingSlots } from './crafting-slot-swap';
import { deriveFiligreeOverview, FILIGREE_GROUP, FiligreeOverview } from './filigree-overview';

/** A card in the view: an augment or upgrade group, or (group null) the filigree. */
interface CraftingCard {
  name: string;
  group: CraftingSlotGroup | null;
}

/** A card's heading, in rows: what a card costs a column before its first slot. */
const CARD_HEADER_ROWS = 1.5;
/** Room for the filigree sets' progress above the hosts, which grows as filigree goes in. */
const FILIGREE_SETS_ROWS = 2;
/** A slotted filigree, in augment rows: its name over its bonuses, 50-70px to an augment row's ~37. */
const FILIGREE_SLOT_ROWS = 1.5;

/** How long a swap's Undo stays on offer. */
const UNDO_SWAP_MS = 10_000;

/**
 * The last swap, for Undo: the two rows by key, as rows are derived afresh
 * after every change, and what each held after it, so Undo can tell that
 * nothing has changed since.
 */
interface LastSwap {
  keys: [string, string];
  after: [CraftableOption, CraftableOption];
  message: string;
}

/** The last Auto fill, for Undo: the items as they were, and their crafting as the fill left it. */
interface LastFill {
  before: Item[];
  after: Map<string, string>;
  message: string;
}

/**
 * Every crafting slot on the equipped gear, grouped by type - so you can see
 * you have four Sun slots, say, and fill them together. In the Equipment
 * panel in place of the gear cards (CraftingSlotsViewService), with the
 * same controls as a card's crafting rows.
 *
 * An augment can trade places with one in another slot that takes it (see
 * canSwapCraftingSlots): tap its row's swap button, then "Swap here" on one of
 * the rows that light up - the same two taps with a mouse, a finger or the
 * keyboard. A short Undo follows, since a stray tap is easy on a phone.
 *
 * The weapon's and artifact's filigree come first, in a group of their own: both hosts' slots
 * together, under the sets they're building toward, as sets count over both. A set opens its
 * details in the drawer, as its card under the gear does.
 *
 * Auto fill puts the best option for the build goals in every empty crafting slot at
 * once (EquippedService.fillEmptyCrafting): the suggestion scorer's own fill
 * of the build. One edit, with the same short Undo. It leaves filigree alone.
 *
 * The cards sit in the Items view's columns, filled one column after another (layoutColumns).
 */
@Component({
  selector: 'app-crafting-slots',
  templateUrl: './crafting-slots.component.html',
  styleUrls: ['./crafting-slots.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class CraftingSlotsComponent implements OnInit, OnDestroy {
  @ViewChildren(CraftingSlotControlComponent) private controls?: QueryList<CraftingSlotControlComponent>;

  readonly slotNumber = slotNumber;
  overview: CraftingSlotOverview = { groups: [], summary: [] };
  readonly filigreeGroup = FILIGREE_GROUP;
  filigreeOverview: FiligreeOverview = { hosts: [], sets: [], empty: 0 };
  /** Filigree's chip while a host holds filigree, then the augment colours', in the cards' order. */
  summaryChips: CraftingSlotSummary[] = [];
  /** The cards, column by column. */
  columns: CraftingCard[][] = [];
  private columnCount = 1;
  private resizeObserver?: ResizeObserver;
  private visibleSetBonuses: ReadonlyArray<VisibleSetBonus> = [];
  onlyEmpty = false;
  /** The row whose augment is being swapped, by key. */
  swapSourceKey: string | null = null;
  lastSwap: LastSwap | null = null;
  lastFill: LastFill | null = null;
  /** Said after an Auto fill that found nothing to add. */
  fillMessage = '';
  private swapTargetKeys = new Set<string>();
  private undoTimer?: ReturnType<typeof setTimeout>;
  private readonly collapsed = new Set<string>();
  private subscription?: Subscription;
  private filigreeSubscription?: Subscription;

  constructor(
    private readonly equipped: EquippedService,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly host: ElementRef<HTMLElement>,
    private readonly analytics: AnalyticsService,
    private readonly filigree: FiligreeLoadoutService,
    private readonly gearDb: GearDbService,
    private readonly drawer: SuggestionDrawerService,
    private readonly gearCompleteHint: GearCompleteHintService
  ) {}

  ngOnInit(): void {
    this.subscription = combineLatest(Array.from(this.equipped.getSlots().values())).subscribe(() => this.rederive());
    this.filigreeSubscription = merge(
      this.equipped.getVisibleSetBonusesObservable().pipe(tap(sets => this.visibleSetBonuses = sets)),
      this.filigree.getLoadoutObservable(),
      this.gearDb.filters.getItemFilters()
    ).subscribe(() => {
      this.rederiveFiligree();
      this.changeDetector.markForCheck();
    });
  }

  private rederiveFiligree(): void {
    this.filigreeOverview = deriveFiligreeOverview(this.filigree, this.gearDb.getMaxLevelFilter(), this.visibleSetBonuses);
    const { hosts, empty } = this.filigreeOverview;
    this.summaryChips = hosts.length
      ? [{ label: FILIGREE_GROUP, groupName: FILIGREE_GROUP, total: hosts.reduce((sum, host) => sum + host.capacity, 0), empty },
        ...this.overview.summary]
      : this.overview.summary;
    this.layoutColumns();
  }

  /**
   * The grid is the Items view's (--gear-card-min), so the two views have the same columns;
   * how many it has is read back from it, and the cards are split into that many.
   */
  @ViewChild('columnGrid') set columnGrid(ref: ElementRef<HTMLElement> | undefined) {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    if (!ref) {
      return;
    }
    const grid = ref.nativeElement;
    this.resizeObserver = new ResizeObserver(() => {
      // Resolved tracks, "455px 455px 455px"; anything else (no layout, as under jsdom) is one column.
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(track => track.endsWith('px')).length;
      const count = Math.max(1, tracks);
      if (count !== this.columnCount) {
        this.columnCount = count;
        this.layoutColumns();
        this.changeDetector.detectChanges();
      }
    });
    this.resizeObserver.observe(grid);
  }

  /**
   * Fills the columns in order, Filigree first, each card weighed by the rows it can hold
   * rather than its height on screen (see splitIntoColumns): filling a slot doesn't change
   * that, so cards stay in their columns while you work. Filigree counts every slot its hosts
   * open, filled or not, so its column has room for it from the start and nothing moves as
   * filigree goes in. A collapsed card keeps its place, for the same reason.
   */
  private layoutColumns(): void {
    const cards: CraftingCard[] = [];
    const weights: number[] = [];
    if (this.isFiligreeShown) {
      cards.push({ name: FILIGREE_GROUP, group: null });
      const hosts = this.filigreeOverview.hosts.filter(host => !this.onlyEmpty || host.empty);
      weights.push(CARD_HEADER_ROWS + FILIGREE_SETS_ROWS
        + hosts.reduce((sum, host) => sum + 1 + FILIGREE_SLOT_ROWS * (this.onlyEmpty ? host.empty : host.capacity), 0));
    }
    for (const group of this.overview.groups) {
      if (this.isShown(group)) {
        cards.push({ name: group.name, group });
        weights.push(CARD_HEADER_ROWS + this.visibleRows(group).length);
      }
    }
    this.columns = splitIntoColumns(weights, this.columnCount).map(column => column.map(index => cards[index]));
  }

  private rederive(): void {
    this.overview = deriveCraftingSlotOverview(this.equipped.getSlotsSnapshot());
    // A host comes and goes with the weapon or artifact.
    this.rederiveFiligree();
    this.updateSwapTargets();
    // A change in one slot changes how options rank in the others, which keep their inputs.
    this.controls?.forEach(control => control.refresh());
    this.changeDetector.markForCheck();
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    this.filigreeSubscription?.unsubscribe();
    this.resizeObserver?.disconnect();
    clearTimeout(this.undoTimer);
  }

  /** An empty augment or crafting slot, which Auto fill fills; filigree isn't one. */
  get hasEmptyCraftingSlots(): boolean {
    return this.overview.groups.some(group => group.empty > 0);
  }

  get hasEmptySlots(): boolean {
    return this.overview.groups.some(group => group.empty > 0) || this.filigreeOverview.empty > 0;
  }

  /** Nothing to show at all: no crafting slots, and no weapon or artifact holding filigree. */
  get isEmpty(): boolean {
    return !this.overview.groups.length && !this.filigreeOverview.hosts.length;
  }

  get isFiligreeShown(): boolean {
    return this.filigreeOverview.hosts.length > 0 && (!this.onlyEmpty || this.filigreeOverview.empty > 0);
  }

  /** A set's details, in the drawer, as its card under the gear opens them. */
  openFiligreeSet(setName: string): void {
    this.analytics.track('open_filigree_set', { source: 'crafting_slots' });
    this.drawer.openFiligreeSet(setName);
  }

  visibleRows(group: CraftingSlotGroup): CraftingSlotRow[] {
    return this.onlyEmpty ? group.rows.filter(row => row.empty) : group.rows;
  }

  isShown(group: CraftingSlotGroup): boolean {
    return !this.onlyEmpty || group.empty > 0;
  }

  isCollapsed(groupName: string): boolean {
    return this.collapsed.has(groupName);
  }

  toggle(groupName: string): void {
    if (!this.collapsed.delete(groupName)) {
      this.collapsed.add(groupName);
    }
  }

  setOnlyEmpty(onlyEmpty: boolean): void {
    this.onlyEmpty = onlyEmpty;
    this.layoutColumns();
    // Only empty slots means no augment to pick up.
    if (onlyEmpty) {
      this.swapSourceKey = null;
      this.updateSwapTargets();
    }
  }

  groupId(groupName: string): string {
    return 'crafting-group-' + groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }

  /** The gear slot and item a row's slot is on: "Ring 1: Black Pearl Ring". */
  sourceLabel(row: CraftingSlotRow): string {
    return `${slotLabel(row.gearSlot)}: ${row.item.name}`;
  }

  /** Opens the summary chip's group and scrolls it into view. */
  jumpTo(chip: CraftingSlotSummary): void {
    this.collapsed.delete(chip.groupName);
    if (this.onlyEmpty && !chip.empty) {
      this.onlyEmpty = false;
      this.layoutColumns();
    }
    this.changeDetector.detectChanges();
    const section = this.host.nativeElement.querySelector<HTMLElement>('#' + this.groupId(chip.groupName));
    section?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    section?.querySelector<HTMLElement>('.crafting-group-header')?.focus({ preventScroll: true });
  }

  /**
   * The control changed the item's slot in place; equipping it again saves that.
   * Counted again here too: set() emits nothing for an item it won't equip (one
   * of two minor artifacts a loaded build already wears, say), though the
   * change stands on the item, as it does on the gear card.
   */
  onChanged(row: CraftingSlotRow): void {
    this.equipped.set(row.item);
    this.rederive();
  }

  /** Fills every empty slot with what does most for the build goals. */
  autoFill(): void {
    this.swapSourceKey = null;
    this.clearLastSwap();
    const { before, filled } = this.equipped.fillEmptyCrafting();
    const empty = this.overview.groups.reduce((total, group) => total + group.empty, 0);
    this.analytics.track('auto_fill_crafting', { filled, left_empty: empty });
    this.gearCompleteHint.craftingAutoFilled();
    if (!filled) {
      this.fillMessage = 'Nothing left to add: no option helps your build goals in the slots still empty.';
      this.offerUndo(null);
      return;
    }
    const message = `Filled ${filled} slot${filled === 1 ? '' : 's'} with what does most for your build goals.`
      + (empty ? ` ${empty} left empty: nothing helps there.` : '');
    this.offerUndo(null, { before, after: this.craftingBySlot(before.map(item => item.slot)), message });
  }

  /** Puts the items back as they were before the Auto fill - if none has changed since. */
  undoFill(): void {
    const last = this.lastFill;
    this.clearLastSwap();
    if (!last) {
      return;
    }
    const now = this.craftingBySlot(Array.from(last.after.keys()));
    if (Array.from(last.after).every(([slot, crafting]) => now.get(slot) === crafting)) {
      this.equipped.setEdited(last.before);
      this.rederive();
    }
  }

  /** Each slot's item's crafting selections, as one string: what an undo compares. */
  private craftingBySlot(slots: string[]): Map<string, string> {
    const snapshot = this.equipped.getSlotsSnapshot();
    return new Map(slots.map(slot => [slot,
      `${snapshot.get(slot)?.name}|${(snapshot.get(slot)?.crafting ?? []).map(craft => craft.getSelectedParamDescription()).join('|')}`]));
  }

  canStartSwap(row: CraftingSlotRow): boolean {
    return canStartCraftingSlotSwap(row.craft);
  }

  get swapSource(): CraftingSlotRow | null {
    return this.swapSourceKey ? this.rowByKey(this.swapSourceKey) : null;
  }

  get hasSwapTargets(): boolean {
    return this.swapTargetKeys.size > 0;
  }

  isSwapSource(row: CraftingSlotRow): boolean {
    return row.key === this.swapSourceKey;
  }

  isSwapTarget(row: CraftingSlotRow): boolean {
    return this.swapTargetKeys.has(row.key);
  }

  /** Picks a row's augment up to swap, or puts it back down if it's the one already picked. */
  toggleSwap(row: CraftingSlotRow): void {
    if (this.isSwapSource(row)) {
      this.cancelSwap();
      return;
    }
    this.clearLastSwap();
    this.swapSourceKey = row.key;
    this.updateSwapTargets();
    // A target in a collapsed group would otherwise be out of reach.
    for (const group of this.overview.groups) {
      if (group.rows.some(candidate => this.isSwapTarget(candidate))) {
        this.collapsed.delete(group.name);
      }
    }
  }

  cancelSwap(): void {
    const source = this.swapSourceKey;
    this.swapSourceKey = null;
    this.updateSwapTargets();
    if (source) {
      this.focusSwapButton(source);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.swapSourceKey) {
      this.cancelSwap();
    }
  }

  /** Swaps the picked augment with the target row's, or moves it there if the target is empty. */
  swapWith(target: CraftingSlotRow): void {
    const source = this.swapSource;
    if (!source || !canSwapCraftingSlots(source.craft, target.craft)) {
      return;
    }
    const move = target.empty;
    const message = move
      ? `Moved the ${this.slotPhrase(source)} augment to the ${this.slotPhrase(target)} slot.`
      : `Swapped the ${this.slotPhrase(source)} and ${this.slotPhrase(target)} augments.`;
    this.analytics.track('swap_crafting_slots', {
      move,
      across_colours: swapColour(source) !== swapColour(target)
    });
    swapCraftingSlots(source.craft, target.craft);
    this.swapSourceKey = null;
    this.save(source.item, target.item);
    this.offerUndo({ keys: [source.key, target.key], after: [source.craft.selected, target.craft.selected], message });
    this.focusSwapButton(target.key);
  }

  /** Swaps the last pair back, as a swap is its own inverse - if neither slot has changed since. */
  undoSwap(): void {
    const last = this.lastSwap;
    this.clearLastSwap();
    const [first, second] = last ? last.keys.map(key => this.rowByKey(key)) : [];
    if (!last || !first || !second || first.craft.selected !== last.after[0] || second.craft.selected !== last.after[1]) {
      return;
    }
    // After a move, the first slot is the empty one: the augment goes back from the second.
    const [from, to] = isCraftingSlotEmpty(first.craft) ? [second, first] : [first, second];
    if (!canSwapCraftingSlots(from.craft, to.craft)) {
      return;
    }
    swapCraftingSlots(from.craft, to.craft);
    this.save(from.item, to.item);
    this.focusSwapButton(first.key);
  }

  /** "Ring 1 Blue": where a slot is, and its colour. */
  slotPhrase(row: CraftingSlotRow): string {
    return `${slotLabel(row.gearSlot)} ${swapColour(row)}`;
  }

  private save(...items: Item[]): void {
    for (const item of new Set(items)) {
      this.equipped.set(item);
    }
    this.rederive();
  }

  private offerUndo(swap: LastSwap | null, fill: LastFill | null = null): void {
    clearTimeout(this.undoTimer);
    this.lastSwap = swap;
    this.lastFill = fill;
    if (swap || fill) {
      this.fillMessage = '';
    }
    this.undoTimer = setTimeout(() => {
      this.clearLastSwap();
      this.changeDetector.markForCheck();
    }, UNDO_SWAP_MS);
  }

  private clearLastSwap(): void {
    clearTimeout(this.undoTimer);
    this.lastSwap = null;
    this.lastFill = null;
    this.fillMessage = '';
  }

  private rowByKey(key: string): CraftingSlotRow | null {
    for (const group of this.overview.groups) {
      const row = group.rows.find(candidate => candidate.key === key);
      if (row) {
        return row;
      }
    }
    return null;
  }

  /** Which rows take the picked augment - dropping the pick if its slot has since emptied or gone. */
  private updateSwapTargets(): void {
    const source = this.swapSource;
    if (!source || !canStartCraftingSlotSwap(source.craft)) {
      this.swapSourceKey = null;
      this.swapTargetKeys = new Set();
      return;
    }
    this.swapTargetKeys = new Set(this.overview.groups
      .flatMap(group => group.rows)
      .filter(row => canSwapCraftingSlots(source.craft, row.craft))
      .map(row => row.key));
  }

  /** Keeps keyboard focus on the row it was working with once the buttons change under it. */
  private focusSwapButton(key: string): void {
    this.changeDetector.detectChanges();
    const row = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[data-row-key]'))
      .find(candidate => candidate.dataset['rowKey'] === key);
    row?.querySelector<HTMLElement>('.crafting-swap-button')?.focus({ preventScroll: true });
  }
}

/** "Blue", or the colour a flexible slot has been given. */
function swapColour(row: CraftingSlotRow): string {
  const system = isAugmentSystemName(row.craft.name) ? row.craft.name : row.craft.selectedCraftingSystemName;
  return system.replace(/ Augment Slot$/, '');
}
