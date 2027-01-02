import { Component, OnInit, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BuildingFor, TroveImportInfo, UserGearService } from '../planner/user-gear.service';
import { characterKey } from '../planner/trove-import.service';
import { loadedAgo } from '../trove-load/trove-load.component';
import { TroveCharacter } from '../planner/trove-json';

import { FiltersService } from '../planner/filters.service';
import { AnalyticsService } from '../shared/analytics.service';

import { Output, EventEmitter } from '@angular/core';
import { GameDataService } from '../gear/game-data.service';
import { CouponOption, FREE_QUESTS_PACK_LABEL, PackChecklistModel, PackGroup, PackOption } from './pack-checklist-model';
import { ITEM_BONUS_KINDS, ItemBonusKind } from '../gear/item-bonus';
import { ITEM_BONUS_SYSTEM_NAMES, ItemBonusSettingsService } from '../planner/item-bonus-settings.service';

/** 'all' shows gear from every pack; 'owned' opens the checklist to pick the packs you have. */
export type PackMode = 'all' | 'owned';

/** A Mythic / Reaper / Curse system as the Advanced bonuses panel lists it. */
interface BonusSystemOption {
  kind: ItemBonusKind;
  name: string;
}

/** The sheet's sections, which fold away on a phone. */
export type FilterPanelKey = 'content' | 'types' | 'owned' | 'bonuses';

/** The "Building for" value for a character the Trove data doesn't have: no characterKey looks like it. */
const UNMATCHED_KEY = '__build';

/** Below this the sheet is one column: its sections fold, and only Content starts open. */
const NARROW_QUERY = '(max-width: 767.98px)';

@Component({
    selector: 'app-filters',
    templateUrl: './filters.component.html',
    styleUrls: ['./filters.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class FiltersComponent implements OnInit {
  readonly freeQuestsPackLabel = FREE_QUESTS_PACK_LABEL;
  minLevel: number = 1;
  maxLevel: number = 30;
  showRaidItems: boolean = false;
  showRareItems: boolean = true;
  /** The "packs I own" checklist's state (PackChecklistComponent shows it). */
  readonly packs: PackChecklistModel;
  packMode: PackMode = 'all';
  /** The packs ticked when 'owned' was last left for 'all', so going back doesn't lose them. */
  private ownedPacks: Set<string> | null = null;

  sortOwnedToTop: boolean = true;

  @Output() sortOwnedToTopChanged = new EventEmitter<boolean>();
  readonly bonusSystems: BonusSystemOption[] = ITEM_BONUS_KINDS.map(kind => ({ kind, name: ITEM_BONUS_SYSTEM_NAMES[kind] }));
  userGearCount: number = 0;
  importInfo: TroveImportInfo | null = null;
  /** The characters the gear came from, for "Building for". */
  troveCharacters: readonly TroveCharacter[] = [];
  /** The chosen character's characterKey, '' for any character, or unmatchedKey. */
  buildingForKey = '';
  /** The character the build is for, when the Trove data doesn't have them (or none is loaded). */
  unmatchedCharacter: BuildingFor | null = null;
  readonly unmatchedKey = UNMATCHED_KEY;
  /** Whether the gear says what's worn: only Trove's folder does. */
  troveKnowsWorn = false;
  countWornElsewhere = true;
  readonly characterKey = characterKey;
  readonly loadedAgo = loadedAgo;

  /** One column, on a phone: the sections fold, and only Content starts open. */
  narrow = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;
  private openPanels = new Set<FilterPanelKey>(['content']);
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    public filters: FiltersService,
    private userGear: UserGearService,
    private analytics: AnalyticsService,
    private gameData: GameDataService,
    public itemBonusSettings: ItemBonusSettingsService
  ) {
    this.packs = new PackChecklistModel(this.gameData);
    filters.getEditedFilters().pipe(takeUntilDestroyed()).subscribe(itemFilters => {
      this.minLevel = itemFilters.levelRange[0];
      this.maxLevel = itemFilters.levelRange[1];
      this.showRaidItems = itemFilters.showRaidItems;
      this.showRareItems = itemFilters.showRareItems;
      this.packs.syncFromHidden(itemFilters.hiddenPacks);
      // A build that hides packs opens on the checklist. With nothing hidden the mode is
      // the user's: they may be in 'owned' with every pack ticked.
      if (this.packOptions.some(option => !option.value)) {
        this.packMode = 'owned';
      }
    });
    this.updateUserGearCount();
  }
  ngOnInit() {
    this.updateUserGearCount();
    // A load (here or by dropping a file) or a Clear: the panel's count follows.
    this.userGear.userItemsChanged$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.updateUserGearCount());
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const query = window.matchMedia(NARROW_QUERY);
      const onChange = (event: MediaQueryListEvent) => this.narrow = event.matches;
      query.addEventListener?.('change', onChange);
      this.destroyRef.onDestroy(() => query.removeEventListener?.('change', onChange));
    }
  }

  updateUserGearCount() {
    this.userGearCount = this.userGear.size;
    this.importInfo = this.userGear.getImportInfo();
    this.troveCharacters = this.userGear.getCharacters();
    const target = this.userGear.getBuildingForCharacter();
    this.unmatchedCharacter = target ? null : this.userGear.getBuildingFor();
    this.buildingForKey = target ? characterKey(target) : this.unmatchedCharacter ? UNMATCHED_KEY : '';
    this.troveKnowsWorn = this.userGear.knowsWornGear;
    this.countWornElsewhere = this.userGear.getCountWornElsewhere();
  }

  onBuildingForChanged(key: string) {
    if (key === UNMATCHED_KEY) {
      return;
    }
    const character = this.troveCharacters.find(c => characterKey(c) === key) ?? null;
    this.userGear.setBuildingFor(character);
    this.analytics.track('trove_building_for', { chosen: !!character, character_count_bucket: String(this.troveCharacters.length) });
  }

  onCountWornElsewhereChanged(count: boolean) {
    this.userGear.setCountWornElsewhere(count);
    this.analytics.track('trove_count_worn_elsewhere', { enabled: count });
  }

  /** Whether a section shows: always, unless the sheet is narrow and it is folded. */
  isPanelOpen(key: FilterPanelKey): boolean {
    return !this.narrow || this.openPanels.has(key);
  }

  togglePanel(key: FilterPanelKey): void {
    if (this.openPanels.has(key)) {
      this.openPanels.delete(key);
    } else {
      this.openPanels.add(key);
    }
  }

  // The checklist's state, by the names the sheet has always used.
  get packOptions(): PackOption[] {
    return this.packs.options;
  }

  get packGroups(): PackGroup[] {
    return this.packs.groups;
  }

  get questingCoupons(): CouponOption[] {
    return this.packs.questingCoupons;
  }

  get packQuery(): string {
    return this.packs.query;
  }

  set packQuery(query: string) {
    this.packs.query = query;
  }



  onToggleBonusSystem(kind: ItemBonusKind, enabled: boolean) {
    this.itemBonusSettings.setEnabled(kind, enabled);
    this.analytics.track('toggle_item_bonus_system', { kind, enabled });
  }

  onChangeLevelRange() {
    this.filters.setLevelRange(this.minLevel, this.maxLevel);
    this.analytics.track('change_level_range', {
      min_level: this.minLevel,
      max_level: this.maxLevel,
      level_span: this.maxLevel - this.minLevel + 1
    });
  }
  
  onChangeShowRaidItems() {
    this.filters.setShowRaidItems(this.showRaidItems);
    this.analytics.track('toggle_raid_items', {
      enabled: this.showRaidItems
    });
  }

  onChangeShowRareItems() {
    this.filters.setShowRareItems(this.showRareItems);
    this.analytics.track('toggle_rare_items', {
      enabled: this.showRareItems
    });
  }

  /**
   * Stores the checklist's ticks as the hidden packs. Takes the options for the specs'
   * sake, which tick them by hand: they are always the checklist's own.
   */
  onChangePacks(itemsOrSource: ReadonlyArray<PackOption> | string, changeSource?: string): void {
    const source = typeof itemsOrSource === 'string' ? itemsOrSource : changeSource!;
    const hiddenPacks = this.packs.hiddenPacks();

    this.filters.setHiddenPacks(hiddenPacks);
    this.analytics.track('change_pack_filters', {
      interaction_level: source,
      hidden_pack_count: hiddenPacks.size
    });
  }

  /**
   * 'all' ticks every pack. 'owned' starts from the packs ticked the last time it was
   * open. The first time, it starts from what everyone could have for free: the free
   * content, the newest yearly coupon and the expansions coupons.
   */
  setPackMode(mode: PackMode): void {
    if (mode === this.packMode) {
      return;
    }

    if (mode === 'all') {
      this.ownedPacks = new Set(this.packs.options.filter(option => option.value).map(option => option.name));
      this.packs.tickAll();
    } else {
      const owned = this.ownedPacks;
      if (owned) {
        this.packs.options.forEach(option => option.value = owned.has(option.name));
      } else {
        this.packs.tickFreeStart();
      }
    }
    this.onChangePacks(mode === 'all' ? 'mode_all' : 'mode_owned');
    this.packMode = mode;
  }

  /** The folder picker's or the CSV picker's choice. */
  /** A CSV export, chosen from "How do I get this?": loaded as the folder would be. */


  onSortOwnedToTopChanged() {
    this.sortOwnedToTopChanged.emit(this.sortOwnedToTop);
  }
}
