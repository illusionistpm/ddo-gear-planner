import { ChangeDetectorRef, Component, Input, OnDestroy, OnInit, Type, inject } from '@angular/core';
import { NgbDropdown } from '@ng-bootstrap/ng-bootstrap';
import { Subscription, merge } from 'rxjs';

import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { isFiligreeHostShown } from '../planner/filigree-loadout';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { CountedFiligree, FILIGREE_HOST_TEXT, FiligreeChoice, FiligreeHost } from '../gear/filigree';
import { GearDbService } from '../gear/gear-db.service';
import { AnalyticsService } from '../shared/analytics.service';
import { AppUpdateService } from '../shared/app-update.service';
import { TapShieldRelease, TapShieldService } from '../shared/tap-shield.service';
import { describeFiligreeAffixes } from '../gear/filigree-text';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';

export interface FiligreeSlotRow {
  index: number;
  /** Null for the empty slot after the last filigree. */
  choice: FiligreeChoice | null;
  /** A second copy in this host: a set piece whose bonuses don't count. */
  duplicate: boolean;
  affixText: string;
  setText: string;
}

/** A set this host has pieces of, with its pieces over both hosts. */
export interface FiligreeStartedSet {
  name: string;
  pieces: number;
}

/** Which hosts the player has expanded, kept while the page is open (cards are re-created on a slot change). */
const expandedHosts = new Set<FiligreeHost>();

/**
 * The filigrees slotted in the main-hand weapon or the minor artifact, under that item's card.
 * Collapsed by default to one line with a count, as ten rows would swamp the card. Expanded, it
 * lists the filigrees and one empty slot after them while the item has room; removing one slides
 * the rest up. Each slot opens the picker in a popup, as an augment slot does; it is loaded on first use.
 *
 * Under the slots, each set the host has pieces of links to its bonuses and pieces in the drawer,
 * written as an item's set row is ("Set: Dreadbringer (3)"), to add more or move them; then
 * Browse filigree sets opens every set.
 *
 * `embedded`, in the crafting slots view, drops the collapsible header: the rows are always out,
 * under a heading the view gives them. The view lists the sets in progress itself.
 */
@Component({
  selector: 'app-filigree-slots',
  templateUrl: './filigree-slots.component.html',
  styleUrls: ['./filigree-slots.component.css'],
  standalone: false
})
export class FiligreeSlotsComponent implements OnInit, OnDestroy {
  @Input() host: FiligreeHost = 'weapon';
  /** Always expanded, with no header of its own. */
  @Input() embedded = false;
  /** Only the empty slot, as the crafting view's "Only empty slots" shows. */
  @Input() onlyEmpty = false;

  visible = false;
  expanded = false;
  rows: FiligreeSlotRow[] = [];
  capacity = 0;
  filledCount = 0;
  /** "Slots 5-10 not unlocked yet", when the player has said the item isn't fully upgraded; else ''. */
  lockedText = '';
  /** The sets this host has pieces of, in the order their first pieces sit. */
  startedSets: FiligreeStartedSet[] = [];

  pickerIndex: number | null = null;
  pickerComponent: Type<unknown> | null = null;

  private openDropdown: NgbDropdown | null = null;
  private readonly tapShield = inject(TapShieldService);
  /** While a picker is open, a tap outside closes it without reaching the page under it. */
  private releaseShield?: TapShieldRelease;
  private subscription?: Subscription;
  private cachedPickerInputs?: {
    host: FiligreeHost;
    index: number;
    current: FiligreeChoice | null;
    pick: (choice: FiligreeChoice | null) => void;
    lockRest: (() => void) | null;
  };

  constructor(
    private equipped: EquippedService,
    private filigree: FiligreeLoadoutService,
    private filigreeDb: FiligreeDbService,
    private gearDb: GearDbService,
    private analytics: AnalyticsService,
    private drawer: SuggestionDrawerService,
    private changeDetector: ChangeDetectorRef,
    private updates: AppUpdateService
  ) { }

  ngOnInit() {
    this.expanded = this.embedded || expandedHosts.has(this.host);
    this.subscription = merge(
      this.filigree.getLoadoutObservable(),
      this.equipped.getVisibleSetBonusesObservable(),
      this.gearDb.filters.getItemFilters()
    ).subscribe(() => this.refresh());
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
    this.releaseShield?.();
  }

  get visibleRows(): FiligreeSlotRow[] {
    return this.onlyEmpty ? this.rows.filter(row => !row.choice) : this.rows;
  }

  get title(): string {
    return FILIGREE_HOST_TEXT[this.host].title;
  }

  toggleExpanded() {
    this.expanded = !this.expanded;
    if (this.expanded) {
      expandedHosts.add(this.host);
    } else {
      expandedHosts.delete(this.host);
      this.closePicker();
    }
  }

  /** Phones get the popup across the viewport, as the augment picker does. */
  get useStaticMenu(): boolean {
    return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 575.98px)').matches;
  }

  async onPickerOpenChange(index: number, open: boolean, dropdown: NgbDropdown) {
    if (!open) {
      if (this.pickerIndex === index) {
        this.pickerIndex = null;
        this.openDropdown = null;
        this.releaseShield?.();
        this.releaseShield = undefined;
      }
      this.changeDetector.markForCheck();
      return;
    }
    this.pickerIndex = index;
    this.openDropdown = dropdown;
    this.releaseShield?.();
    this.releaseShield = this.tapShield.raise(() => dropdown.close(), { dimOnPhone: true });
    if (!this.pickerComponent) {
      // The picker's list and logic are only needed once a slot is opened.
      const loaded = await this.updates.loadOnDemand('filigree_picker', () => import('../filigree-picker/filigree-picker.component'));
      if (!loaded) {
        // Nothing to show in it: close it rather than leave an empty popup.
        if (this.openDropdown === dropdown) {
          dropdown.close();
        }
        this.changeDetector.markForCheck();
        return;
      }
      this.pickerComponent = loaded.FiligreePickerComponent;
    }
    this.changeDetector.markForCheck();
  }

  private closePicker() {
    this.openDropdown?.close();
    this.pickerIndex = null;
    this.openDropdown = null;
  }

  /**
   * The open picker's inputs, kept until what they say changes: ngComponentOutlet sets inputs again
   * whenever the object differs, and the picker starts over from them each time.
   */
  pickerInputs(row: FiligreeSlotRow) {
    const cached = this.cachedPickerInputs;
    if (cached && cached.index === row.index && cached.current === row.choice) {
      return cached;
    }
    const index = row.index;
    this.cachedPickerInputs = {
      host: this.host,
      index,
      current: row.choice,
      pick: (choice: FiligreeChoice | null) => this.choose(index, choice),
      // Only the empty slot after the last filigree can close the rest.
      lockRest: row.choice ? null : () => this.lockFrom(index),
    };
    return this.cachedPickerInputs;
  }

  choose(index: number, choice: FiligreeChoice | null) {
    this.filigree.set(this.host, index, choice);
    this.analytics.track('choose_filigree', { host: this.host, cleared: !choice, rare: !!choice?.rare });
    this.closePicker();
  }

  setRare(row: FiligreeSlotRow, rare: boolean) {
    if (row.choice) {
      this.filigree.set(this.host, row.index, { ...row.choice, rare });
    }
  }

  clear(row: FiligreeSlotRow) {
    this.choose(row.index, null);
  }

  /** One set's bonuses and pieces in the drawer, to add more of it or move them. */
  openSet(name: string) {
    this.closePicker();
    this.analytics.track('open_filigree_set', { source: 'filigree_slots' });
    this.drawer.openFiligreeSet(name);
  }

  /** Every filigree set with its bonuses and pieces, the best for the build first, in the drawer. */
  browseSets() {
    this.closePicker();
    this.analytics.track('open_filigree_sets', { host: this.host, embedded: this.embedded });
    this.drawer.openFiligreeSets();
  }

  /** The item has only `unlocked` slots open so far. */
  lockFrom(unlocked: number) {
    this.filigree.setUnlocked(this.host, unlocked);
    this.analytics.track('lock_filigree_slots', { host: this.host, unlocked });
    this.closePicker();
  }

  /** Opens every slot the item holds again. */
  unlock() {
    this.filigree.setUnlocked(this.host, null);
    this.analytics.track('unlock_filigree_slots', { host: this.host });
  }

  private refresh() {
    this.capacity = this.filigree.getCapacity(this.host);
    const itemCapacity = this.filigree.getItemCapacity(this.host);
    // Below level 20 there's no filigree to slot; one already slotted still shows. The item's own
    // capacity decides, so a host with no slots unlocked yet still shows, to unlock them from.
    this.visible = isFiligreeHostShown(itemCapacity, this.filigree.getLoadout()[this.host].length, this.gearDb.getMaxLevelFilter());
    this.lockedText = lockedSlotsText(this.capacity, itemCapacity);

    const shown = this.filigree.getShown(this.host);
    const counted = new Map<number, CountedFiligree>(this.filigree.getCounted()
      .filter(entry => entry.host === this.host)
      .map(entry => [entry.index, entry]));
    this.rows = shown.map((choice, index) => ({
      index,
      choice,
      duplicate: !counted.get(index)?.contributes,
      affixText: describeFiligreeAffixes(this.filigreeDb.getAffixes(choice)),
      setText: this.filigreeDb.getSets(choice.name).join(' / '),
    }));
    if (this.filigree.getNextSlot(this.host) !== null) {
      this.rows.push({ index: shown.length, choice: null, duplicate: false, affixText: '', setText: '' });
    }
    this.filledCount = shown.length;
    const setPieces = this.filigree.getSetPieces();
    const names = [...new Set(shown.flatMap(choice => this.filigreeDb.getSets(choice.name)))];
    this.startedSets = this.embedded ? [] : names.map(name => ({
      name,
      pieces: setPieces.get(name) ?? 0,
    }));
    if (this.pickerIndex !== null && this.pickerIndex >= this.rows.length) {
      this.closePicker();
    }
    this.changeDetector.markForCheck();
  }
}

/** "Slots 5-10 not unlocked yet", "Slot 10 not unlocked yet", or '' with every slot open. */
export function lockedSlotsText(open: number, itemCapacity: number): string {
  if (open >= itemCapacity) {
    return '';
  }
  return open + 1 === itemCapacity
    ? `Slot ${itemCapacity} not unlocked yet`
    : `Slots ${open + 1}\u2013${itemCapacity} not unlocked yet`;
}
