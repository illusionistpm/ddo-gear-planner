import {
  afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Injector, Input,
  inject, OnChanges, OnDestroy, Output, ViewChild
} from '@angular/core';
import { NgbDropdown, NgbPopover } from '@ng-bootstrap/ng-bootstrap';

import { CraftableOption } from '../gear/craftable-option';
import { CraftingOptionFamily, groupCraftingOptions, ungroupedCraftingOptions } from '../gear/crafting-option-families';
import { AffixDetails, AffixUiService, contextCraftable, CraftingOptionContext } from '../affixes/affix-ui.service';
import { canHover, HoverPopover } from '../affix-details/hover-popover';
import { getStoredHideIrrelevantCraftingOptions, storeHideIrrelevantCraftingOptions } from '../planner/planner-view-state-storage';
import { buildFamilyRows, defaultTier, FamilyRow, TierRow } from './crafting-option-rows';
import { craftSystemName } from '../gear/crafting-acquisition';
import { UserGearService } from '../planner/user-gear.service';
import { masterworksLevels } from '../gear/item-bonus';
import { hasFinePointer } from '../shared/fine-pointer';
import { TapShieldRelease, TapShieldService } from '../shared/tap-shield.service';

/** Lists shorter than this get the compact picker: every option its own entry, with no search box. */
export const CRAFTING_PICKER_MIN_OPTIONS = 16;

/** One line of the popup list: a family, or one of the tiers of the family expanded under it. */
interface ListEntry {
  family: FamilyRow;
  tier?: TierRow;
}

/** What the highlighted entry would do to the build, spelled out under the list. */
interface EntryDetail {
  /** Which tier the rest is about, for a family standing in for its best one. */
  heading: string;
  changeLines: string[];
  why: string;
  /** What the option does, in DDO Wiki's words, where it grants one affix the wiki explains. */
  description: string;
}

let nextPickerId = 0;

/**
 * Picks an option from a long crafting list. The control shows the chosen
 * option; its popup lists one searchable entry per family of tiers (see
 * `groupCraftingOptions` and `buildFamilyRows`), coloured by its best tier,
 * and a family expands in place to list its tiers.
 *
 * The list is ranked against the build each time it opens, so it is only as
 * current as that - nothing it shows can change while it is open.
 *
 * Where the device can hover, the closed control opens what the chosen option
 * grants (AffixUiService.getCraftingOptionDetails) in a popover, as an affix's
 * underlined name does - nothing is added to the control itself, of which a
 * gear card has many.
 *
 * A slot with something in it clears two ways: an x on the control (shown on
 * hover where the device can hover) and a Clear slot link pinned above the
 * open list, which no search or filter hides. The empty option is left out of
 * the list itself, where it read as one more option rather than a way out.
 * An empty option that names something (Upgrade Tier's "Tier 1") is a real
 * choice, not a clear, so it stays listed and gets neither.
 */
@Component({
  selector: 'app-crafting-option-picker',
  templateUrl: './crafting-option-picker.component.html',
  styleUrls: ['./crafting-option-picker.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class CraftingOptionPickerComponent implements OnChanges, OnDestroy {
  @Input() options: CraftableOption[] = [];
  @Input() selected: CraftableOption | null = null;
  /** Rank class of the selected option, kept current by the parent as the build changes. */
  @Input() className = '';
  /** The item's slot, which ranking tooltips leave out of the competing sources. */
  @Input() slot?: string;
  /** Whether the item is the equipped one, so its chosen set augment already counts as a set piece. */
  @Input() itemIsEquipped = false;
  /** The item and crafting slot the options are for, so each is ranked as if chosen in place of the current one. */
  @Input() context?: CraftingOptionContext;
  /**
   * For a short list (a Mythic Boost's few options): every option its own entry rather than grouped into
   * tiers, and no search box or "hide options that don't help", which only get in the way of a handful.
   */
  @Input() compact = false;
  @Output() selectedChange = new EventEmitter<CraftableOption>();

  @ViewChild(NgbDropdown) dropdown?: NgbDropdown;
  @ViewChild('list') list?: ElementRef<HTMLElement>;
  @ViewChild('searchBox') searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('toggle', { static: true }) toggleButton!: ElementRef<HTMLElement>;
  @ViewChild('menu', { static: true }) menu!: ElementRef<HTMLElement>;
  @ViewChild('selectedPopover') private selectedPopover?: NgbPopover;

  readonly id = `crafting-picker-${nextPickerId++}`;
  /** On touch screens the keyboard would cover half the list, so the search box waits to be tapped. */
  readonly focusSearchOnOpen = hasFinePointer();

  isOpen = false;
  search = '';
  hideIrrelevant = getStoredHideIrrelevantCraftingOptions();
  families: FamilyRow[] = [];
  selectedFamily: FamilyRow | null = null;
  expandedFamily: FamilyRow | null = null;
  entries: ListEntry[] = [];
  activeIndex = 0;
  hiddenCount = 0;
  /** Whether any option listed changes a tracked affix, so the list heads its gain column. */
  showsGains = false;
  /** Whether any option listed has a wiki description, so the detail band makes room for one throughout. */
  listHasDescriptions = false;
  /** What the chosen option grants, for the closed control's popover; null when it says no more than its label. */
  selectedDetails: AffixDetails | null = null;
  readonly hoverCapable = canHover();
  readonly hover = new HoverPopover(() => this.selectedPopover);
  private readonly descriptions = new WeakMap<CraftableOption, string>();
  private readonly tapShield = inject(TapShieldService);
  /** While open, a tap outside closes the picker without reaching the page under it. */
  private releaseShield?: TapShieldRelease;

  /** The option that leaves the slot empty, if the list has one; see `clear`. */
  clearOption: CraftableOption | null = null;

  private groupedOptions: CraftableOption[] | null = null;
  private groups: CraftingOptionFamily[] = [];
  private visibleFamilies: FamilyRow[] = [];

  constructor(
    private affixUi: AffixUiService,
    private userGear: UserGearService,
    private changeDetector: ChangeDetectorRef,
    private injector: Injector
  ) { }

  ngOnChanges() {
    this.clearOption = this.options.find(option => !option.describe()) ?? null;
    this.selectedDetails = this.affixUi.getCraftingOptionDetails(this.selected, this.context?.item.ml);
    if (this.isOpen) {
      this.loadList();
    }
  }

  ngOnDestroy() {
    this.hover.destroy();
    this.releaseShield?.();
  }

  onToggleEnter() {
    if (this.hoverCapable && this.selectedDetails && !this.isOpen) {
      this.hover.enter();
    }
  }

  get selectedLabel(): string {
    // '' when nothing is chosen: the toggle then shows "Empty", from its CSS.
    return this.selected?.describe() ?? '';
  }

  /** Whether the slot holds something the empty option would clear. */
  get canClear(): boolean {
    return !!this.clearOption && !!this.selected && this.selected !== this.clearOption;
  }

  /** Empties the slot, from the control's x or the open list's Clear slot. */
  clear() {
    this.dropdown?.close();
    this.hover.closeNow();
    if (this.clearOption && this.canClear) {
      this.selectedChange.emit(this.clearOption);
    }
  }

  get useStaticMenu(): boolean {
    return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 575.98px)').matches;
  }

  readonly gainTitle = 'What switching to it would do to the build';

  /**
   * The highlighted entry's effect in full, where the rows have room only for a figure. A folded
   * family speaks for its best tier. Only where a pointer or the keyboard can highlight without
   * choosing; the stylesheet hides it on phones, where a tap picks.
   */
  get activeDetail(): EntryDetail | null {
    const entry = this.entries[this.activeIndex];
    if (!entry) {
      return null;
    }
    const tier = entry.tier ?? entry.family.bestTier;
    const folded = !entry.tier && entry.family.tiers.length > 1;
    return {
      heading: folded && tier.changeLines.length ? `Best tier, ${tier.label}` : tier.changeCondition,
      changeLines: tier.changeLines,
      // Each change line names what it beats or loses, which is all the rank's own reason would say.
      // A Masterworks curse may well help; its description says why the planner can't count it.
      why: tier.changeLines.length || masterworksLevels(tier.option) ? '' : 'Does nothing for the tracked affixes',
      description: this.describe(tier.option)
    };
  }

  /** An option's wiki description, once per option: activeDetail is read on every check. */
  private describe(option: CraftableOption): string {
    let description = this.descriptions.get(option);
    if (description === undefined) {
      description = this.affixUi.getCraftingOptionDetails(option, this.context?.item.ml)?.description ?? '';
      this.descriptions.set(option, description);
    }
    return description;
  }

  entryId(index: number): string {
    return `${this.id}-entry-${index}`;
  }

  onOpenChange(open: boolean) {
    this.isOpen = open;
    this.releaseShield?.();
    this.releaseShield = open ? this.tapShield.raise(() => this.dropdown?.close(), { dimOnPhone: true }) : undefined;
    if (open) {
      this.hover.closeNow();
      this.fitMenuToViewport();
      this.search = '';
      this.loadList();
      this.afterOpenRender();
    }
    this.changeDetector.markForCheck();
  }

  onSearchChange(search: string) {
    this.search = search;
    this.applyFilter();
  }

  onHideIrrelevantChange(hide: boolean) {
    this.hideIrrelevant = hide;
    storeHideIrrelevantCraftingOptions(hide);
    this.applyFilter();
  }

  onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex = Math.min(Math.max(this.activeIndex + step, 0), this.entries.length - 1);
      this.scrollActiveIntoView();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = this.entries[this.activeIndex];
      if (entry?.tier) {
        this.pickTier(entry.tier);
      } else if (entry) {
        this.activateFamily(entry.family);
      }
    }
  }

  /** A single option is picked outright; a family with tiers expands, or collapses, in place. */
  activateFamily(family: FamilyRow) {
    if (family.tiers.length === 1) {
      this.pickTier(family.tiers[0]);
      return;
    }
    this.expandedFamily = this.expandedFamily === family ? null : family;
    this.buildEntries();
    const target = this.expandedFamily ? defaultTier(family, this.selected) : null;
    this.activeIndex = Math.max(0, this.entries.findIndex(entry =>
      entry.family === family && (target ? entry.tier === target : !entry.tier)));
    this.scrollActiveIntoView();
    this.changeDetector.markForCheck();
  }

  pickTier(tier: TierRow) {
    this.dropdown?.close();
    if (tier.option !== this.selected) {
      this.selectedChange.emit(tier.option);
    }
  }

  /** Ranks the list against the build as it is now, and opens it at the selected option. */
  private loadList() {
    if (this.options !== this.groupedOptions) {
      // The empty option is the Clear slot link above the list, not an entry in it.
      const listed = this.options.filter(option => option !== this.clearOption);
      this.groups = this.compact ? ungroupedCraftingOptions(listed) : groupCraftingOptions(listed);
      this.groupedOptions = this.options;
    }
    this.families = buildFamilyRows(this.groups,
      option => this.affixUi.rankCraftingOption(option, this.slot, this.itemIsEquipped && option === this.selected, this.context),
      this.affixUi,
      option => {
        // Only a crafting option is something the player can own; a bonus belongs to their copy of the item.
        const craft = contextCraftable(this.context);
        return !!craft && !!this.userGear.getCraftingOptionLocations(craftSystemName(craft), option);
      });
    this.listHasDescriptions = this.families.some(family => family.tiers.some(tier => !!this.describe(tier.option)));
    this.selectedFamily = this.families.find(family => family.tiers.some(tier => tier.option === this.selected)) ?? null;
    this.expandedFamily = this.selectedFamily && this.selectedFamily.tiers.length > 1 ? this.selectedFamily : null;
    this.applyFilter();
  }

  private applyFilter() {
    const term = this.search.trim().toLowerCase();
    const matching = term ? this.families.filter(family => family.searchText.includes(term)) : this.families;
    // With nothing in the list helping the build (say, no affixes tracked yet), hiding would leave it empty.
    const hide = !this.compact && this.hideIrrelevant && this.families.some(family => family.hideable && family.relevant);
    this.visibleFamilies = matching.filter(family => !hide || !family.hideable || family.relevant || family === this.selectedFamily);
    this.hiddenCount = matching.length - this.visibleFamilies.length;
    this.showsGains = this.visibleFamilies.some(family => family.tiers.some(tier => tier.gain));
    this.buildEntries();

    const selectedEntry = this.entries.findIndex(entry => entry.tier
      ? entry.tier.option === this.selected
      : entry.family === this.selectedFamily && entry.family !== this.expandedFamily);
    this.activeIndex = term ? 0 : Math.max(0, selectedEntry);
    this.changeDetector.markForCheck();
  }

  private buildEntries() {
    this.entries = this.visibleFamilies.flatMap(family => family === this.expandedFamily
      ? [{ family }, ...family.tiers.map(tier => ({ family, tier }))]
      : [{ family }]);
  }

  /**
   * Caps the menu to the room on whichever side of the toggle has more, so the dropdown's
   * placement can always find a side it fits on. Past the viewport it would lengthen the
   * page, and the page scrollbar that appears then shifts the whole layout.
   */
  private fitMenuToViewport() {
    const margin = 8;
    const minHeight = 160;
    const toggle = this.toggleButton.nativeElement.getBoundingClientRect();
    const room = Math.max(window.innerHeight - toggle.bottom, toggle.top) - 2 * margin;
    this.menu.nativeElement.style.setProperty('--crafting-picker-max-height', `${Math.max(room, minHeight)}px`);
  }

  private scrollActiveIntoView() {
    afterNextRender({
      read: () => {
        const active = this.list?.nativeElement.querySelector<HTMLElement>('.active');
        active?.scrollIntoView?.({ block: 'nearest' });
        // With no search box to type in, the keyboard moves through the entries themselves.
        if (this.compact && this.isOpen) {
          active?.focus();
        }
      }
    }, { injector: this.injector });
  }

  /**
   * The menu is created then moved into <body> by ngbDropdown, which blurs anything focused
   * on creation (so `appAutofocus` can't do this); focus once it has rendered in place.
   */
  private afterOpenRender() {
    this.scrollActiveIntoView();
    if (this.focusSearchOnOpen && !this.compact) {
      afterNextRender({ write: () => this.searchInput?.nativeElement.focus() }, { injector: this.injector });
    }
  }
}
