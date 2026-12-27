import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

import { EssenceCraftingService } from './essence-crafting.service';
import { FiltersService } from '../planner/filters.service';
import { QuestService } from './quest.service';

import { Item } from './item';
import { ItemFilters } from './item-filters';
import { Affix } from '../affixes/affix';
import { Craftable } from './craftable';
import { CraftableOption } from './craftable-option';
import { isHiddenByPacks, isOptionHiddenByPacks, NO_PACK_KEY } from './pack-filter';
import { classifyCraftSelection } from './crafting-acquisition';

import { GameDataService } from './game-data.service';
import { FiligreeDbService } from './filigree-db.service';
import { ItemBonusService } from './item-bonus.service';
import { ItemBonusKind, MAJOR_MASTERWORKS, masterworksLevels } from './item-bonus';
import { masterworksScaling } from './masterworks-scaling';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { FILIGREE_TRACKING_MIN_LEVEL, getMaxFiligreeSlots } from '../affixes/filigree-affix';
import { AffixService, UNIVERSAL_COMPANION_AFFIXES } from '../affixes/affix.service';
import { perfMeasure, perfStart } from '../shared/perf-trace';
import { affixTypeKey } from '../affixes/affix-type-key';
import {
  AUGMENT_SLOT_1, AUGMENT_SLOT_2, augmentSystemName, isAugmentSystemName, isAugmentUpgradeSystemName, secondAugmentSlotColors
} from './augment-slots';

const groupBy = <T, K extends PropertyKey>(arr: T[], key: (i: T) => K) =>
  arr.reduce((groups, item) => {
    (groups[key(item)] ||= []).push(item);
    return groups;
  }, {} as Record<K, T[]>);

export type SetAffixMatch = [setName: string, threshold: number, value: number];

export interface SetBonusThreshold {
  threshold: number;
  eligible: boolean;
  affixes: Array<Affix>;
}

const UNIVERSAL_COMPANION_AFFIX_SET = new Set(UNIVERSAL_COMPANION_AFFIXES);

/**
 * While building an affix -> bonus type map, records which (affix, bonus type)
 * pairs were contributed by ungrouping a universal companion affix versus by any
 * literal affix, so companion-only pairs can be identified afterwards.
 */
interface UniversalCompanionContributionTracker {
  fromUniversalCompanion: Map<string, Set<string>>;
  fromLiteral: Map<string, Set<string>>;
}

type ItemAffixTypeIndex = Map<string, Set<Item>>;

const copyAffixTypes = (map: Map<string, Set<string>>): Map<string, Set<string>> =>
  new Map([...map].map(([affixName, bonusTypes]) => [affixName, new Set(bonusTypes)]));

const copyAffixToBonusTypes = (map: Map<string, Map<string, number>>): Map<string, Map<string, number>> =>
  new Map([...map].map(([affixName, bonusTypes]) => [affixName, new Map(bonusTypes)]));

const recordAffixType = (map: Map<string, Set<string>>, affixName: string, bonusType: string): void => {
  let types = map.get(affixName);
  if (!types) {
    types = new Set<string>();
    map.set(affixName, types);
  }
  types.add(bonusType);
};

export const canonicalizeCraftingSystemName = (name: string): string =>
  name.replace(/^Cannith: /, 'Essence Crafting: ');

export const canonicalizeGeneratedCraftedItemName = (name: string): string =>
  name.replace(/^Cannith (?=Armor|Belt|Boots|Bracers|Cloak|Gloves|Goggles|Helm|Melee|Necklace|Orb|Quiver|Ranged|Ring|Rune Arm|Shield|Trinket)/, 'Essence Crafting ');

const ESSENCE_CRAFTING_ACCESSORY_TYPES = new Set([
  'Belt',
  'Boots',
  'Bracers',
  'Cloak',
  'Gloves',
  'Goggles',
  'Helm',
  'Necklace',
  'Ring',
  'Trinket',
]);

/**
 * Slots the level filter's minimum doesn't apply to, only its maximum, as for augments: there are
 * about a dozen quivers in the game, and ones as low as ML 1 (Quiver of Alacrity) stay in use at any level.
 */
const SLOTS_WITHOUT_MIN_LEVEL: ReadonlySet<string> = new Set(['Quiver']);

@Injectable({
  providedIn: 'root'
})
export class GearDbService {
  private gear: Map<string, Array<Item>> = new Map<string, Array<Item>>();
  private filteredGearScope: object = {};
  private allGear: Map<string, Array<Item>> = new Map<string, Array<Item>>();
  private craftingList: Map<string, Map<string, Craftable>> = new Map<string, Map<string, Craftable>>();
  private essenceCraftingList: Map<string, (ml: number) => Craftable> = new Map<string, (ml: number) => Craftable>();
  private currentItemFilters: ItemFilters = new ItemFilters();
  private setLevels: Map<string, Set<number>> = new Map<string, Set<number>>();
  private allLevelAffixToBonusTypes: Map<string, Map<string, number>> = new Map<string, Map<string, number>>();
  // memberAffix -> bonus types it only ever receives by ungrouping a universal
  // companion affix (never from a literal affix). The effects table renders
  // these as a "Universal <type>" companion row, so the plain per-element row
  // for them is a duplicate and gets suppressed.
  private allLevelUniversalCompanionOnlyAffixTypes: Map<string, Set<string>> = new Map<string, Set<string>>();
  // What game data alone offers, before the Mythic / Reaper / Curse systems the player has switched on
  // are added (_applyItemBonusTypes): at every level, with the contributions the universal-companion
  // set above is collapsed from, and under the current filters. With no system on, the maps the rest
  // of the app reads are these very objects.
  private baseAllLevelAffixToBonusTypes: Map<string, Map<string, number>> = new Map<string, Map<string, number>>();
  private baseAllLevelUniversalTracker: UniversalCompanionContributionTracker = {
    fromUniversalCompanion: new Map<string, Set<string>>(),
    fromLiteral: new Map<string, Set<string>>(),
  };
  private baseAffixToBonusTypes: Map<string, Map<string, number>> = new Map<string, Map<string, number>>();
  private enabledItemBonusKinds: ReadonlySet<ItemBonusKind> = new Set<ItemBonusKind>();
  /** The gear and top level the filtered maps were last built from: what the Masterworks maxima raise. */
  private filteredMaximaGear?: Map<string, Array<Item>>;
  private filteredMaximaMaxLevel = 0;
  /** The all-level Masterworks maxima, kept while the gear they came from is. */
  private allLevelMasterworksMaxima?: { gear: Map<string, Array<Item>>; maxLevel: number; affixes: Affix[] };
  private bonusTypesChanged = new Subject<void>();
  private allGearMaxLevel = ItemFilters.MAX_LEVEL();

  // (affixName, bonusType) -> the items (across the currently filtered gear)
  // that can grant it. Lets findGearWithAffixAndType answer in O(1) instead of
  // rescanning every item (and every crafting option list) per query -
  // AffixAvailabilityService calls this once per tracked affix/bonusType pair,
  // and each item can carry thousands of augment-slot crafting options, so a
  // linear rescan per query was the actual cost behind the "first slot click
  // is slow" bug. Built lazily (not alongside affixToBonusTypes) so filter
  // changes stay cheap for players with no tracked affixes to warm; null means
  // "needs rebuild", reset to null in applyItemFilters whenever this.gear
  // changes.
  private itemAffixTypeIndex: ItemAffixTypeIndex | null = null;
  // The same index over every item, ignoring the filters, for the drawers' "hidden by
  // your filters" rows. Built on first use; allGear never changes once loaded.
  private allGearAffixTypeIndex: ItemAffixTypeIndex | null = null;
  // Craftable name -> hosting slots over the currently filtered gear, lazily
  // built the same way and for the same reason as itemAffixTypeIndex, backing
  // findSlotsForAugmentAffixAndType.
  private augmentHostSlotsIndex: Map<string, Set<string>> | null = null;
  // Set name -> slots holding a filtered item in (or craftable into) it, backing
  // findSlotsForSet. Built lazily and reset with the indexes above: the effects
  // table asks for every tracked set after each filter change, and a full gear
  // scan per set made any pack tick take most of a second.
  private setSlotsIndex: Map<string, string[]> | null = null;
  // An augment list -> its options by the bonus types their affixes carry. Lets
  // findAugmentsWithAffixAndType skip options that can't match before the costlier
  // affix-name check. Keyed by the list itself, which never changes once built.
  private augmentOptionsByType = new WeakMap<ReadonlyArray<CraftableOption>, Map<string, CraftableOption[]>>();

  affixToBonusTypes: Map<string, Map<string, number>> = new Map<string, Map<string, number>>();

  constructor(
    public essenceCrafting: EssenceCraftingService,
    public filters: FiltersService,
    public quests: QuestService,
    private affixSvc: AffixService,
    private gameData: GameDataService,
    private filigreeDb: FiligreeDbService,
    private itemBonuses: ItemBonusService,
    private itemBonusSettings: ItemBonusSettingsService
  ) {
    this._buildAugmentOptions();
    this._buildEssenceCraftingOptions();
    this.gear = new Map<string, Array<Item>>();
    this.enabledItemBonusKinds = this.itemBonusSettings.getEnabledKindsSnapshot();
    this.allGear = this._loadAllItems();

    this.filters.getItemFilters().subscribe(itemFilters => {
      this.currentItemFilters = itemFilters;
      this.gear = this.applyItemFilters(itemFilters);
      this.filteredGearScope = {};
    });

    // Emits the current set at once, which the two calls above have already applied.
    this.itemBonusSettings.getEnabledKinds().subscribe(kinds => {
      if (kinds === this.enabledItemBonusKinds) {
        return;
      }
      this.enabledItemBonusKinds = kinds;
      this._applyItemBonusTypes();
      this.filteredGearScope = {};
      this.bonusTypesChanged.next();
    });
  }

  /**
   * Fires when the bonus types on offer change without the filters changing: the player switched a
   * Mythic / Reaper / Curse system on or off. A filter change is announced by FiltersService.
   */
  getBonusTypesChanged(): Observable<void> {
    return this.bonusTypesChanged.asObservable();
  }

  _mergeAugmentLists(left: string, right: string) {
    left = augmentSystemName(left);
    right = augmentSystemName(right);

    // Remove the empty item from the RHS so we don't end up with 2 of them
    const rightCraftable = this.craftingList.get(right);
    const rightWildcard = rightCraftable?.get('*');
    const leftCraftable = this.craftingList.get(left);
    const leftWildcard = leftCraftable?.get('*');
    
    if (rightWildcard && leftWildcard) {
      const rhsOptions = rightWildcard.options.slice(1);
      leftWildcard.options = leftWildcard.options.concat(rhsOptions);
    }
  }

  private _sortAugmentList(name: string) {
    name = augmentSystemName(name);
    const craftable = this.craftingList.get(name);
    if (!craftable) return;
    const wildcard = craftable.get('*');
    if (!wildcard) return;
    
    wildcard.options = wildcard.options.sort((a, b) => {
      const aStr = a.name ? a.name : a.affixes[0] ? a.affixes[0].name : '';
      const bStr = b.name ? b.name : b.affixes[0] ? b.affixes[0].name : '';

      // regex instruction to grab the beginning of a string up to and including the first plus
      const regexBeforePlus = /(.*\+)/

      // regex instruction to grab all digits in string found immediately after the first plus
      const regexNumberAfterPlus = /.*\+([0-9]+)/

      // if a plus is found in the string, insert some zeros at the beginning of the number for sorting purposes
      const aMatch = aStr.match(regexBeforePlus);
      const aNumberMatch = aStr.match(regexNumberAfterPlus);
      const aStrPadded = aMatch && aNumberMatch ? aMatch[1] + aNumberMatch[1].padStart(4, '0') : aStr;
      
      const bMatch = bStr.match(regexBeforePlus);
      const bNumberMatch = bStr.match(regexNumberAfterPlus);
      const bStrPadded = bMatch && bNumberMatch ? bMatch[1] + bNumberMatch[1].padStart(4, '0') : bStr;

      return aStrPadded.localeCompare(bStrPadded);
    });
  }

  private _buildAugmentOptions() {
    // The craftables come in as raw JSON, but we'd really like them as their proper types. Build that now.
    this.craftingList = new Map<string, Map<string, Craftable>>();

    const rawData = this.gameData.crafting;
    Object.keys(rawData).forEach((key) => {
      const innerMap = new Map<string, Craftable>();
      const keyData = rawData[key];
      Object.keys(keyData).forEach((innerKey) => {
        const options = keyData[innerKey].map(option => new CraftableOption(option));
        const craftable = new Craftable(key, options);
        innerMap.set(innerKey, craftable);
      });
      this.craftingList.set(key, innerMap);
    });

    this._mergeAugmentLists('Purple', 'Blue');
    this._mergeAugmentLists('Purple', 'Red');
    this._mergeAugmentLists('Purple', 'Colorless');

    this._mergeAugmentLists('Orange', 'Yellow');
    this._mergeAugmentLists('Orange', 'Red');
    this._mergeAugmentLists('Orange', 'Colorless');

    this._mergeAugmentLists('Green', 'Yellow');
    this._mergeAugmentLists('Green', 'Blue');
    this._mergeAugmentLists('Green', 'Colorless');

    this._mergeAugmentLists('Blue', 'Colorless');
    this._mergeAugmentLists('Red', 'Colorless');
    this._mergeAugmentLists('Yellow', 'Colorless');

    ['Blue', 'Yellow', 'Red', 'Green', 'Purple', 'Orange', 'Colorless'].map(e => this._sortAugmentList(e));
  }

  private _buildEssenceCraftingOptions() {
    this.essenceCraftingList = new Map<string, (ml: number) => Craftable>();

    const itemTypesEntries = Object.entries(this.gameData.essenceCrafting['itemTypes']) as Array<[string, { [slot: string]: string[] }]>;
    itemTypesEntries.forEach( ([essenceCraftingItemType, essenceCraftingItemSlots]) => {
      Object.keys(essenceCraftingItemSlots).forEach( (essenceCraftingItemSlot) => {
        const getOptions = (ml: number) => this.essenceCrafting.getValuesForSlotML(essenceCraftingItemType, essenceCraftingItemSlot, ml);
        this.essenceCraftingList.set(`Essence Crafting: ${essenceCraftingItemType} - ${essenceCraftingItemSlot}`, getOptions);
      });
    });
  }

  _loadAllItems() {
    const gear = new Map<string, Array<Item>>();

    let maxLevel = 0;

    for (const item of this.gameData.items) {
      if (item.slot === 'Ring') {
        item.slot = 'Ring1';
      }

      if (item.ml > maxLevel) {
        maxLevel = item.ml;
      }

      if (!gear.has(item.slot)) {
        gear.set(item.slot, new Array<Item>());
      }

      const newItem = new Item(item);
      if (newItem.rawCrafting) {
        const craftingOptions = new Array<Craftable>();
        for (const craftingSystem of newItem.rawCrafting) {
          const canonicalCraftingSystem = craftingSystem ? canonicalizeCraftingSystemName(craftingSystem) : craftingSystem;
          if (canonicalCraftingSystem && canonicalCraftingSystem.startsWith('Essence Crafting: ')) {
            const craftingFn = this.essenceCraftingList.get(canonicalCraftingSystem);
            if (craftingFn) {
              craftingOptions.push(craftingFn(newItem.ml));
            }
          } else if (canonicalCraftingSystem && isAugmentUpgradeSystemName(canonicalCraftingSystem)) {
            const colors = item.augmentUpgrades?.[canonicalCraftingSystem] ?? [];
            craftingOptions.push(this._buildEssenceCraftingAugmentSlot(canonicalCraftingSystem, colors));
          } else if (canonicalCraftingSystem && this.craftingList.get(canonicalCraftingSystem)) {
            const baseName = item.name.replace(' [Crafted]', '');
            const systemCraftables = this.craftingList.get(canonicalCraftingSystem);
            if (systemCraftables) {
              const craftable = systemCraftables.get(baseName) ?? systemCraftables.get('*');
              if (craftable) {
                craftingOptions.push(new Craftable(craftable.name, craftable.options, false));
              }
            }
          } else {
            // Not-yet-implemented crafting systems
            craftingOptions.push(new Craftable(canonicalCraftingSystem, []));
          }
        }
        newItem.crafting = craftingOptions;
      }

      const gearSlot = gear.get(item.slot);
      if (gearSlot) {
        gearSlot.push(newItem);
      }
    }

    maxLevel = Math.max(maxLevel, this.essenceCrafting.maxLevel);
    this.allGearMaxLevel = maxLevel;

    const ring1Items = gear.get('Ring1');
    if (ring1Items) {
      const ring2 = [];
      for (const item of ring1Items) {
        const newItem = new Item(item);
        newItem.slot = 'Ring2';
        ring2.push(newItem);
      }
      gear.set('Ring2', ring2);
    }

    const offhand = [];
    const weaponItems = gear.get('Weapon');
    if (weaponItems) {
      for (const item of weaponItems) {
        const newItem = new Item(item);
        newItem.slot = 'Offhand';
        offhand.push(newItem);
      }
    }
    const offhandItems = gear.get('Offhand');
    if (offhandItems) {
      gear.set('Offhand', offhandItems.concat(offhand));
    }

    this.filters.setMaxLevel(maxLevel);
    this.setLevels = this._buildSetLevels(gear);
    this.baseAllLevelAffixToBonusTypes = perfMeasure('GearDbService.loadAllItems.buildAllLevelAffixToBonusTypes', () =>
      this._buildAffixToBonusTypes(gear, ItemFilters.MIN_LEVEL(), maxLevel, new Set<string>(), this.baseAllLevelUniversalTracker)
    );
    this.baseAffixToBonusTypes = this.baseAllLevelAffixToBonusTypes;
    this.allGear = gear;
    this.filteredMaximaGear = gear;
    this.filteredMaximaMaxLevel = maxLevel;
    this._applyItemBonusTypes();

    return gear;
  }

  private _buildSetLevels(gear: Map<string, Array<Item>>) {
    const setLevels = new Map<string, Set<number>>();
    const addSetLevel = (setName: string, ml: number) => {
      if (!setLevels.has(setName)) {
        setLevels.set(setName, new Set<number>());
      }

      const levels = setLevels.get(setName);
      if (levels) {
        levels.add(ml);
      }
    };

    for (const items of gear.values()) {
      for (const item of items) {
        const sets = item.getSets();
        if (sets) {
          for (const setName of sets) {
            addSetLevel(setName, item.ml);
          }
        }

        if (item.crafting) {
          for (const craftable of item.crafting) {
            for (const option of craftable.options) {
              if (option.set) {
                // The lowest level it can be had at: the item's own, unless the option needs more.
                // An option below the level filter's minimum still counts, as it slots in just the same.
                addSetLevel(option.set, Math.max(option.ml, item.ml));
              }
            }
          }
        }
      }
    }

    return setLevels;
  }

  private _isLevelInRange(ml: number, minLevel: number, maxLevel: number) {
    return ml >= minLevel && ml <= maxLevel;
  }

  private _isSetInLevelRange(setName: string, minLevel: number, maxLevel: number) {
    const levels = this.setLevels.get(setName);
    if (!levels || levels.size === 0) {
      return false;
    }

    return Array.from(levels).some(level => this._isLevelInRange(level, minLevel, maxLevel));
  }

  /**
   * Whether the item filters let every item and crafting option through, so an
   * `ignoreFilters` search would find nothing more: lets the drawers skip one.
   */
  itemFiltersHideNothing(): boolean {
    const filters = this.currentItemFilters;
    return filters.levelRange[0] <= ItemFilters.MIN_LEVEL()
      && filters.levelRange[1] >= this.allGearMaxLevel
      && filters.showRaidItems
      && filters.showRareItems
      && filters.hiddenItemTypes.size === 0
      && filters.hiddenPacks.size === 0;
  }

  /**
   * A new object whenever the filtered gear or its bonus types change: a key (in a WeakMap) for
   * caches of what the filtered gear holds.
   */
  getFilteredGearScope(): object {
    return this.filteredGearScope;
  }

  /** The top of the current level filter range. */
  getMaxLevelFilter() {
    return this.currentItemFilters.levelRange[1];
  }

  /** Whether the filters show raid loot; when not, raid-only crafting options are left out too. */
  getShowRaidItems(): boolean {
    return this.currentItemFilters.showRaidItems;
  }

  /** A crafting option only raids give (Wicked Viktranium), while the filters hide raid items. */
  isOptionHiddenByRaidFilter(option: { readonly quests: ReadonlyArray<string> }): boolean {
    return !this.currentItemFilters.showRaidItems && this.quests.isRaidOnly(option.quests);
  }

  /** The packs the current filter hides (see pack-filter.ts). */
  getHiddenPacks(): ReadonlySet<string> {
    return this.currentItemFilters.hiddenPacks;
  }

  applyItemFilters(filters: ItemFilters) {
    return perfMeasure('GearDbService.applyItemFilters', () => {
      const minLevel = filters.levelRange[0];
      const maxLevel = filters.levelRange[1];
      const showRaidItems = filters.showRaidItems;
      const showRareItems = filters.showRareItems;
      const hiddenItemTypes = filters.hiddenItemTypes;
      const hiddenPacks = filters.hiddenPacks;

      const gear = new Map<string, Array<Item>>();

      this.itemAffixTypeIndex = null;
      this.augmentHostSlotsIndex = null;
      this.setSlotsIndex = null;

      perfMeasure('GearDbService.applyItemFilters.filterItems', () => {
        for (const [slot, items] of this.allGear.entries()) {
          const myItems = items.filter(i =>
            (i.ml >= minLevel || SLOTS_WITHOUT_MIN_LEVEL.has(slot)) &&
            i.ml <= maxLevel &&
            (showRaidItems || !this.quests.isRaidLoot(i)) &&
            (showRareItems || !i.rare) &&
            !hiddenItemTypes.has(i.type) &&
            !isHiddenByPacks(i.packKeys, hiddenPacks)
          );
          gear.set(slot, myItems);
        }
      });

      perfMeasure('GearDbService.applyItemFilters.buildEssenceCraftingItems', () => {
        if (!hiddenPacks.has(NO_PACK_KEY)) {
          this._buildEssenceCraftingItems(gear, maxLevel);
        }
      });

      this.baseAffixToBonusTypes = perfMeasure('GearDbService.applyItemFilters.buildAffixToBonusTypes', () => {
        if (this.canReuseAllLevelAffixToBonusTypes(minLevel, maxLevel, showRaidItems, showRareItems, hiddenItemTypes, hiddenPacks)) {
          return this.baseAllLevelAffixToBonusTypes;
        }

        return this._buildAffixToBonusTypes(gear, minLevel, maxLevel, hiddenPacks, undefined, showRaidItems);
      });
      this.filteredMaximaGear = gear;
      this.filteredMaximaMaxLevel = maxLevel;
      this._applyItemBonusTypes();

      return gear;
    });
  }

  private canReuseAllLevelAffixToBonusTypes(
    minLevel: number,
    maxLevel: number,
    showRaidItems: boolean,
    showRareItems: boolean,
    hiddenItemTypes: Set<string>,
    hiddenPacks: Set<string>
  ) {
    return minLevel === ItemFilters.MIN_LEVEL()
      && maxLevel === this.allGearMaxLevel
      && showRaidItems
      && showRareItems
      && hiddenItemTypes.size === 0
      && hiddenPacks.size === 0;
  }

  private _buildAffixToBonusTypes(
    gear: Map<string, Array<Item>>,
    minLevel: number,
    maxLevel: number,
    hiddenPacks: ReadonlySet<string>,
    universalTracker?: UniversalCompanionContributionTracker,
    showRaidItems = true
  ) {
    const affixToBonusTypes = new Map<string, Map<string, number>>();

    const itemsDone = perfStart('GearDbService.buildAffixToBonusTypes.items');
    let itemCount = 0;
    let itemAffixCount = 0;
    let craftingSystemCount = 0;
    let craftingOptionCount = 0;
    const processedCraftingOptionLists = new Set<Array<CraftableOption>>();
    for (const items of gear.values()) {
      for (const item of items) {
        itemCount++;
        itemAffixCount += item.affixes?.length || 0;
        craftingSystemCount += item.crafting?.length || 0;
        craftingOptionCount += item.crafting
          ?.reduce((count, craftable) => count + craftable.options.length, 0) || 0;
        this._addAffixesToMap(affixToBonusTypes, item.affixes, universalTracker);
        this._addCraftingAffixesToMap(affixToBonusTypes, item.crafting, maxLevel, hiddenPacks, showRaidItems, processedCraftingOptionLists, universalTracker);
      }
    }
    itemsDone({
      itemCount,
      itemAffixCount,
      craftingSystemCount,
      craftingOptionCount,
      uniqueCraftingOptionListCount: processedCraftingOptionLists.size,
      skippedDuplicateCraftingOptionListCount: craftingSystemCount - processedCraftingOptionLists.size
    });

    const rawSetList = this.gameData.sets;
    const setsDone = perfStart('GearDbService.buildAffixToBonusTypes.sets');
    let setCount = 0;
    let setThresholdCount = 0;
    let setAffixCount = 0;
    for (const setName of Object.getOwnPropertyNames(rawSetList)) {
      if (!this._isSetInLevelRange(setName, minLevel, maxLevel)) {
        continue;
      }

      setCount++;
      for (const threshold of rawSetList[setName]) {
        setThresholdCount++;
        setAffixCount += threshold.affixes?.length || 0;
        this._addAffixesToMap(affixToBonusTypes, threshold.affixes.map(affix => new Affix(affix)), universalTracker);
      }
    }
    setsDone({ setCount, setThresholdCount, setAffixCount });

    const essenceDone = perfStart('GearDbService.buildAffixToBonusTypes.essenceCraftingAffixes');
    const essenceCraftingAffixes = this.essenceCrafting.getAllAffixesForML(maxLevel);
    this._addAffixesToMap(affixToBonusTypes, essenceCraftingAffixes, universalTracker);
    essenceDone({ affixCount: essenceCraftingAffixes.length });

    if (maxLevel >= FILIGREE_TRACKING_MIN_LEVEL) {
      perfMeasure('GearDbService.buildAffixToBonusTypes.filigree', () => {
        const maxima = this.filigreeDb.getMaxima(
          this._getMaxArtifactFiligreeSlots(gear),
          affixes => this.affixSvc.flattenAffixGroups(affixes, true)
        );
        for (const [name, types] of maxima.byAffix) {
          for (const [type, value] of types) {
            this._addAffixToMap(affixToBonusTypes, new Affix({ name, type, value }));
          }
        }
      });
    }

    return affixToBonusTypes;
  }

  /** The most filigree slots any artifact in `gear` holds: the artifact half of the filigree maxima. */
  /**
   * Rebuilds the maps the app reads from game data's own (the base maps) plus the Mythic / Reaper /
   * Curse systems the player has switched on. Any named item can carry those bonuses at any level,
   * so they don't depend on the filters: the best option in every slot, combined as the type combines.
   * A system that is off adds nothing, so its bonus type isn't offered for any affix.
   *
   * With Curses on, a Major Masterworks curse also raises existing bonus types: each item's values on
   * their usual scale, and Essence Crafting's, as if two levels higher (masterworks-scaling.ts). Those
   * do depend on the filters, as the items do.
   */
  private _applyItemBonusTypes() {
    perfMeasure('GearDbService.applyItemBonusTypes', () => {
      const maxima = this.enabledItemBonusKinds.size
        ? this.itemBonuses.getMaxima(this.allGear.keys(), this.enabledItemBonusKinds)
        : [];
      const withMasterworks = this.enabledItemBonusKinds.has('curse');
      const allLevelMaxima = withMasterworks ? [...maxima, ...this._allLevelMasterworksMaxima()] : maxima;
      if (!allLevelMaxima.length) {
        this.allLevelAffixToBonusTypes = this.baseAllLevelAffixToBonusTypes;
        this.allLevelUniversalCompanionOnlyAffixTypes = this._buildUniversalCompanionOnlyAffixTypes(this.baseAllLevelUniversalTracker);
        this.affixToBonusTypes = this.baseAffixToBonusTypes;
        return;
      }

      const tracker: UniversalCompanionContributionTracker = {
        fromUniversalCompanion: copyAffixTypes(this.baseAllLevelUniversalTracker.fromUniversalCompanion),
        fromLiteral: copyAffixTypes(this.baseAllLevelUniversalTracker.fromLiteral),
      };
      this.allLevelAffixToBonusTypes = copyAffixToBonusTypes(this.baseAllLevelAffixToBonusTypes);
      this._addAffixesToMap(this.allLevelAffixToBonusTypes, allLevelMaxima, tracker);
      this.allLevelUniversalCompanionOnlyAffixTypes = this._buildUniversalCompanionOnlyAffixTypes(tracker);

      if (this.baseAffixToBonusTypes === this.baseAllLevelAffixToBonusTypes) {
        this.affixToBonusTypes = this.allLevelAffixToBonusTypes;
      } else {
        this.affixToBonusTypes = copyAffixToBonusTypes(this.baseAffixToBonusTypes);
        const filteredMasterworks = withMasterworks && this.filteredMaximaGear
          ? this._masterworksMaxima(this.filteredMaximaGear, this.filteredMaximaMaxLevel)
          : [];
        this._addAffixesToMap(this.affixToBonusTypes, [...maxima, ...filteredMasterworks]);
      }
    });
  }

  private _allLevelMasterworksMaxima(): Affix[] {
    const cached = this.allLevelMasterworksMaxima;
    if (cached?.gear === this.allGear && cached.maxLevel === this.allGearMaxLevel) {
      return cached.affixes;
    }
    const affixes = this._masterworksMaxima(this.allGear, this.allGearMaxLevel);
    this.allLevelMasterworksMaxima = { gear: this.allGear, maxLevel: this.allGearMaxLevel, affixes };
    return affixes;
  }

  /**
   * The values a Major Masterworks curse would raise among `gear`'s items and Essence Crafting at
   * `maxLevel`, as raised. Curses don't change an item's minimum level, so an ML 34 item still
   * counts at 34 - with ML 36 values.
   */
  private _masterworksMaxima(gear: Map<string, Array<Item>>, maxLevel: number): Affix[] {
    const scaling = masterworksScaling();
    const levels = masterworksLevels(this.itemBonuses.getOptions('curse', 'Neck')
      .find(option => option.name === MAJOR_MASTERWORKS));
    if (!scaling || !levels) {
      return [];
    }
    const raised: Affix[] = [];
    for (const items of gear.values()) {
      for (const item of items) {
        for (const affix of item.affixes) {
          const value = item.masterworksValue(affix.name, affix.type, affix.value, levels);
          if (value !== null) {
            raised.push(new Affix({ name: affix.name, type: affix.type, value }));
          }
        }
      }
    }
    const essenceMl = Math.min(maxLevel, this.essenceCrafting.maxLevel);
    for (const affix of this.essenceCrafting.getAllAffixesForML(maxLevel)) {
      const value = scaling.project(affix.name, affix.type, affix.value, essenceMl, levels, 'essence');
      if (value !== null) {
        raised.push(new Affix({ name: affix.name, type: affix.type, value }));
      }
    }
    return raised;
  }

  private _getMaxArtifactFiligreeSlots(gear: Map<string, Array<Item>>): number {
    let most = 0;
    for (const items of gear.values()) {
      for (const item of items) {
        if (item.artifact) {
          most = Math.max(most, getMaxFiligreeSlots(item));
        }
      }
    }
    return most;
  }

  private _buildEssenceCraftingItems(gear: Map<string, Array<Item>>, maxLevel: number) {
    for (const slot of gear.keys()) {
      let essenceCraftingSlots: string[];
      switch (slot) {
        case 'Ring1':
        case 'Ring2':
          essenceCraftingSlots = ['Ring'];
          break;
        case 'Weapon':
          essenceCraftingSlots = ['Melee', 'Ranged'];
          break;
        case 'Offhand':
          essenceCraftingSlots = ['Melee', 'Ranged', 'Shield', 'Rune Arm', 'Orb'];
          break;
        default:
          essenceCraftingSlots = [slot];
      }

      for (const essenceCraftingSlot of essenceCraftingSlots) {
        const locations = this.gameData.essenceCrafting.itemTypes[essenceCraftingSlot];
        if (locations) {
          const ml = maxLevel;
          const craftingOptions = this.essenceCrafting.getValuesForML(essenceCraftingSlot, ml);

          const essenceCraftingBlank = new Item(null);
          essenceCraftingBlank.ml = ml;
          essenceCraftingBlank.slot = slot;
          essenceCraftingBlank.name = 'Essence Crafting ' + essenceCraftingSlot;
          essenceCraftingBlank.crafting = craftingOptions.concat(this._getEssenceCraftingAugmentSlotOptions(essenceCraftingSlot));
          const slotItems = gear.get(essenceCraftingBlank.slot);
          if (slotItems) {
            slotItems.push(essenceCraftingBlank);
          }
        }
      }
    }
  }

  private _getEssenceCraftingAugmentSlotOptions(essenceCraftingSlot: string) {
    const colors = this._getEssenceCraftingAugmentSlotColors(essenceCraftingSlot);
    if (colors.length === 0) {
      return [];
    }

    return [
      this._buildEssenceCraftingAugmentSlot(AUGMENT_SLOT_1, colors),
      this._buildEssenceCraftingAugmentSlot(AUGMENT_SLOT_2, secondAugmentSlotColors(colors)),
    ];
  }

  private _getEssenceCraftingAugmentSlotColors(essenceCraftingSlot: string) {
    const colors = ['Colorless'];

    if (essenceCraftingSlot === 'Melee' || essenceCraftingSlot === 'Ranged') {
      colors.push('Red');
    } else if (essenceCraftingSlot === 'Shield') {
      colors.push('Red', 'Blue');
    } else if (essenceCraftingSlot === 'Orb') {
      colors.push('Red', 'Blue');
    } else if (essenceCraftingSlot === 'Rune Arm') {
      colors.push('Blue');
    } else if (essenceCraftingSlot === 'Armor') {
      colors.push('Blue');
    } else if (ESSENCE_CRAFTING_ACCESSORY_TYPES.has(essenceCraftingSlot)) {
      colors.push('Blue', 'Yellow', 'Green');
    }

    return colors;
  }

  private _buildEssenceCraftingAugmentSlot(name: string, colors: string[]) {
    const optionsByCraftingSystem = new Map<string, CraftableOption[]>();

    for (const color of colors) {
      optionsByCraftingSystem.set(augmentSystemName(color), this._getAugmentOptionsForColor(color));
    }

    const craftable = new Craftable(name, []);
    craftable.setCraftingSystemOptions(optionsByCraftingSystem);
    return craftable;
  }

  private _getAugmentOptionsForColor(color: string) {
    const craftable = this.craftingList.get(augmentSystemName(color))?.get('*');
    if (!craftable) {
      return [];
    }

    return craftable.options.filter(option => option.describe(false, false));
  }

  private _addAffixesToMap(
    affixToBonusTypes: Map<string, Map<string, number>>,
    affixes: ReadonlyArray<Affix>,
    universalTracker?: UniversalCompanionContributionTracker
  ) {
    for (const affix of affixes) {
      if (!this._addAffixToMap(affixToBonusTypes, affix)) {
        continue;
      }

      const isUniversalCompanionAffix = UNIVERSAL_COMPANION_AFFIX_SET.has(affix.name);
      if (universalTracker && !isUniversalCompanionAffix) {
        recordAffixType(universalTracker.fromLiteral, affix.name, affix.type);
      }

      if (this.affixSvc.isAffixGroup(affix)) {
        const ungroupedAffixes = this.affixSvc.ungroupAffix(affix);
        for (const ungroupedAffix of ungroupedAffixes) {
          this._addAffixToMap(affixToBonusTypes, ungroupedAffix);
          if (universalTracker) {
            recordAffixType(
              isUniversalCompanionAffix ? universalTracker.fromUniversalCompanion : universalTracker.fromLiteral,
              ungroupedAffix.name,
              ungroupedAffix.type
            );
          }
        }
      }
    }
  }

  /**
   * Lazily-built (affixName, bonusType) -> items index over the currently
   * filtered gear, backing findGearWithAffixAndType. Built on first access
   * after a filter change rather than alongside affixToBonusTypes, so players
   * with no tracked affixes (nothing ever calls findGearWithAffixAndType)
   * never pay for it.
   */
  private _getItemAffixTypeIndex(): ItemAffixTypeIndex {
    if (!this.itemAffixTypeIndex) {
      this.itemAffixTypeIndex = perfMeasure('GearDbService.buildItemAffixTypeIndex', () =>
        this._buildItemAffixTypeIndex(this.gear, this.getMaxLevelFilter(), this.currentItemFilters.showRaidItems));
    }
    return this.itemAffixTypeIndex;
  }

  private _getAllGearAffixTypeIndex(): ItemAffixTypeIndex {
    if (!this.allGearAffixTypeIndex) {
      this.allGearAffixTypeIndex = perfMeasure('GearDbService.buildAllGearAffixTypeIndex', () =>
        this._buildItemAffixTypeIndex(this.allGear, Infinity, true));
    }
    return this.allGearAffixTypeIndex;
  }

  private _buildItemAffixTypeIndex(gear: Map<string, Array<Item>>, maxLevel: number, showRaidItems: boolean): ItemAffixTypeIndex {
    const index: ItemAffixTypeIndex = new Map();
    const craftingOptionListPairsCache = new Map<Array<CraftableOption>, Array<[string, string]>>();
    for (const items of gear.values()) {
      for (const item of items) {
        this._recordItemAffixSources(index, item, item.affixes);
        this._recordItemCraftingSources(index, item, item.crafting, maxLevel, showRaidItems, craftingOptionListPairsCache);
      }
    }
    return index;
  }

  private _recordItemAffixSources(index: ItemAffixTypeIndex, item: Item, affixes: Array<Affix>) {
    for (const affix of affixes) {
      this._recordItemSource(index, item, affix.name, affix.type);
      if (this.affixSvc.isAffixGroup(affix)) {
        for (const ungrouped of this.affixSvc.ungroupAffix(affix)) {
          this._recordItemSource(index, item, ungrouped.name, ungrouped.type);
        }
      }
    }
  }

  private _recordItemCraftingSources(
    index: ItemAffixTypeIndex,
    item: Item,
    crafting: Array<Craftable> | undefined,
    maxLevel: number,
    showRaidItems: boolean,
    craftingOptionListPairsCache: Map<Array<CraftableOption>, Array<[string, string]>>
  ) {
    if (!crafting) {
      return;
    }
    for (const craftable of crafting) {
      // Matches Item.canHaveBonusType's default (allowColoredAugmentSystem =
      // false): the plain colored augment slots ("Blue Augment Slot" etc.) are
      // ubiquitous enough that counting them as a source would make nearly
      // every item in the game register as one for any commonly-augmentable
      // affix, flooding availability/scarcity results and the "which items
      // grant this" UI.
      if (craftable.isColoredAugmentSystem) {
        continue;
      }
      for (const [affixName, bonusType] of this._getCraftingOptionListPairs(craftable.options, maxLevel, showRaidItems, craftingOptionListPairsCache)) {
        this._recordItemSource(index, item, affixName, bonusType);
      }
    }
  }

  private _recordItemSource(index: ItemAffixTypeIndex, item: Item, affixName: string, bonusType: string) {
    if (!affixName) {
      return;
    }
    const key = affixTypeKey(affixName, bonusType);
    let entry = index.get(key);
    if (!entry) {
      entry = new Set<Item>();
      index.set(key, entry);
    }
    entry.add(item);
  }

  /**
   * The distinct (affixName, bonusType) pairs a shared crafting-option-list
   * reference can grant, memoised per array reference so scanning its
   * (potentially large) option list happens once no matter how many items
   * share it - mirroring the sharing _buildAffixToBonusTypes already exploits
   * via processedCraftingOptionLists. Options above the level filter's
   * maximum are left out; one below its minimum still counts, as it slots in
   * just the same, and options only from hidden packs are left out, as are
   * raid-only ones unless showRaidItems. The cache must not outlive one
   * `maxLevel`, hidden pack set and showRaidItems.
   */
  private _getCraftingOptionListPairs(
    options: Array<CraftableOption>,
    maxLevel: number,
    showRaidItems: boolean,
    cache: Map<Array<CraftableOption>, Array<[string, string]>>
  ): Array<[string, string]> {
    const cached = cache.get(options);
    if (cached) {
      return cached;
    }

    const seen = new Set<string>();
    const pairs: Array<[string, string]> = [];
    const collect = (name: string, type: string) => {
      if (!name) {
        return;
      }
      const key = affixTypeKey(name, type);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      pairs.push([name, type]);
    };

    const hiddenPacks = this.currentItemFilters.hiddenPacks;
    for (const option of options) {
      if (!option.isWithinMaxLevel(maxLevel) || isOptionHiddenByPacks(option, hiddenPacks)
        || (!showRaidItems && this.quests.isRaidOnly(option.quests))) {
        continue;
      }
      for (const affix of option.affixes) {
        collect(affix.name, affix.type);
        if (this.affixSvc.isAffixGroup(affix)) {
          for (const ungrouped of this.affixSvc.ungroupAffix(affix)) {
            collect(ungrouped.name, ungrouped.type);
          }
        }
      }
    }

    cache.set(options, pairs);
    return pairs;
  }

  /**
   * Collapse an {@link UniversalCompanionContributionTracker} into memberAffix -> bonus
   * types that are only ever supplied by ungrouping a universal companion affix.
   */
  private _buildUniversalCompanionOnlyAffixTypes(tracker: UniversalCompanionContributionTracker): Map<string, Set<string>> {
    const companionOnly = new Map<string, Set<string>>();
    for (const [affixName, bonusTypes] of tracker.fromUniversalCompanion) {
      const literalTypes = tracker.fromLiteral.get(affixName);
      for (const bonusType of bonusTypes) {
        if (!literalTypes || !literalTypes.has(bonusType)) {
          recordAffixType(companionOnly, affixName, bonusType);
        }
      }
    }
    return companionOnly;
  }

  /**
   * True when the only reason (affixName, bonusType) appears in the affix maps is
   * that a universal companion affix (Universal Spell Power / Lore / Critical
   * Damage) was ungrouped into it. Such a pair is shown as a "Universal <type>"
   * companion row, so callers should not also render a plain per-element row.
   */
  isBonusTypeOnlyFromUniversalCompanion(affixName: string, bonusType: string): boolean {
    return this.allLevelUniversalCompanionOnlyAffixTypes.get(affixName)?.has(bonusType) ?? false;
  }

  private _addCraftingAffixesToMap(
    affixToBonusTypes: Map<string, Map<string, number>>,
    crafting: Array<Craftable> | undefined,
    maxLevel: number,
    hiddenPacks: ReadonlySet<string>,
    showRaidItems: boolean,
    processedCraftingOptionLists?: Set<Array<CraftableOption>>,
    universalTracker?: UniversalCompanionContributionTracker
  ) {
    if (!crafting) {
      return;
    }

    for (const craftable of crafting) {
      if (processedCraftingOptionLists?.has(craftable.options)) {
        continue;
      }

      processedCraftingOptionLists?.add(craftable.options);
      for (const option of craftable.options) {
        if (!option.isWithinMaxLevel(maxLevel) || isOptionHiddenByPacks(option, hiddenPacks)
          || (!showRaidItems && this.quests.isRaidOnly(option.quests))) {
          continue;
        }

        this._addAffixesToMap(affixToBonusTypes, option.affixes, universalTracker);
      }
    }
  }

  private _addAffixToMap(
    affixToBonusTypes: Map<string, Map<string, number>>,
    affix: Affix
  ) {
    if (!affix.name) {
      return false;
    }

    if (!affixToBonusTypes.has(affix.name)) {
      affixToBonusTypes.set(affix.name, new Map<string, number>());
    }

    const typeMap = affixToBonusTypes.get(affix.name);
    if (!typeMap) {
      return false;
    }

    const bestVal = typeMap.get(affix.type);
    if (!bestVal || bestVal < affix.value) {
      typeMap.set(affix.type, Number(affix.value));
    }
    return true;
  }

  getGearList() {
    return this.gear;
  }

  getFilteredGearBySlot(type: string) {
    return this.gear.get(type);
  }

  getGearBySlot(type: string) {
    return this.allGear.get(type) || [];
  }

  /** Every item name in the game data, across all slots, before any filtering. */
  getAllItemNames(): string[] {
    const names: string[] = [];
    for (const items of this.allGear.values()) {
      for (const item of items) {
        names.push(item.name);
      }
    }
    return names;
  }

  /**
   * Names of crafting options that are things in their own right - augments and
   * named upgrades - so a trove import can tell which of them you own.
   */
  getTroveTrackableCraftingOptionNames(): string[] {
    const names = new Set<string>();
    for (const [system, byItem] of this.craftingList) {
      for (const craftable of byItem.values()) {
        for (const option of craftable.options) {
          const kind = classifyCraftSelection(system, option);
          if (option.name && (kind === 'augment' || kind === 'upgrade')) {
            names.add(option.name);
          }
        }
      }
    }
    return Array.from(names);
  }

  private getSortIndex(slot: string) {
    switch (slot) {
      case 'Weapon': return 1;
      case 'Offhand': return 2;
      case 'Quiver': return 4;
      default: return 3;
    }
  }

  getSlots() {
    return Array.from(this.gear.keys()).sort((a, b) => {
      const idxA = this.getSortIndex(a);
      const idxB = this.getSortIndex(b);

      if (idxA === idxB) {
        return a.localeCompare(b);
      } else {
        return idxA - idxB;
      }

    });
  }

  findGearBySlot(type: string, name: string) {
    const canonicalName = canonicalizeGeneratedCraftedItemName(name);
    const slotItems = this.getGearBySlot(type);
    // Failing an exact match, ignore case: the wiki recapitalizes items ("Devotion
    // (Handwraps)" became "(handwraps)"), and links and saved builds hold the old name.
    const item = slotItems?.find(e => e.name === canonicalName)
      ?? slotItems?.find(e => e.name.toLowerCase() === canonicalName.toLowerCase());
    if (item) {
      return new Item(item);
    }

    const filteredSlotItems = this.getFilteredGearBySlot(type);
    const filteredItem = filteredSlotItems ? filteredSlotItems.find(e => e.name === canonicalName) : undefined;
    return filteredItem ? new Item(filteredItem) : undefined;
  }

  /**
   * `ignoreFilters` searches every item, and crafting options of any ML, rather than what
   * the item filters let through; like findGearInSet's, it can't see Essence Crafting items.
   */
  findGearWithAffixAndType(affixName: string, bonusType: string, { ignoreFilters = false } = {}) {
    const index = ignoreFilters ? this._getAllGearAffixTypeIndex() : this._getItemAffixTypeIndex();
    const entry = index.get(affixTypeKey(affixName, bonusType));
    return entry ? Array.from(entry) : [];
  }

  /**
   * Forces the (otherwise build-on-first-query) item/augment availability
   * indexes to exist now. Their build cost is fixed regardless of how many
   * (affixName, bonusType) pairs get queried afterwards, so callers that are
   * about to warm many pairs (see EquippedService's availability warmup)
   * should pay it once up front rather than have it land inside whichever
   * pair happens to be queried first - which, split across idle callbacks,
   * can end up eating an entire idle slice by itself and leave every other
   * pair to be computed synchronously if the player acts before the next one.
   */
  warmAvailabilityIndexes(): void {
    this._getItemAffixTypeIndex();
    this._getAugmentHostSlotsIndex();
  }

  /**
   * The items in the named set, or craftable into it (copied with that set chosen).
   * `ignoreFilters` searches every item rather than those the item filters let through,
   * and takes crafting options of any ML; it can't see Essence Crafting items, which
   * only exist in the filtered gear.
   *
   * An augment slot doesn't make an item part of a set: a set augment fits nearly every
   * Colorless-taking slot, so counting those listed most of the game's gear for it. The
   * set drawer offers the open augment slots on equipped gear instead.
   */
  findGearInSet(setName: string, { ignoreFilters = false } = {}): Item[] {
    const results: Item[] = [];
    const maxLevel = ignoreFilters ? Infinity : this.currentItemFilters.levelRange[1];

    if (!setName) {
      return results;
    }

    for (const items of (ignoreFilters ? this.allGear : this.gear).values()) {
      for (const item of items) {
        if (item.getSets() && item.getSets().includes(setName)) {
          results.push(item);
          continue;
        }

        if (!item.crafting) {
          continue;
        }

        for (const craftable of item.crafting) {
          if (craftable.isColoredAugmentSystem) {
            continue;
          }
          const matchingOption = craftable.options.find(option =>
            option.set === setName &&
            option.isWithinMaxLevel(maxLevel)
          );

          if (matchingOption) {
            const itemWithSetSelected = new Item(item);
            const matchingCraftable = itemWithSetSelected.getCraftingByName(craftable.name);
            if (matchingCraftable) {
              matchingCraftable.selected = matchingCraftable.options.find(option => option.set === setName) || matchingCraftable.selected;
            }
            results.push(itemWithSetSelected);
            break;
          }
        }
      }
    }

    return results;
  }

  /** Whether a set augment puts an item in the named set, e.g. "Set Augment: Quickblade". */
  isAugmentSet(setName: string): boolean {
    if (!setName) {
      return false;
    }
    for (const [systemName, craftables] of this.craftingList) {
      if (!isAugmentSystemName(systemName)) {
        continue;
      }
      for (const craftable of craftables.values()) {
        if (craftable.options.some(option => option.set === setName)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Distinct equipment slots that hold at least one filtered item belonging to
   * (or craftable into) the named set. Used to tell whether a set can still
   * reach a piece-count threshold given which slots are still open.
   */
  findSlotsForSet(setName: string): string[] {
    if (!setName) {
      return [];
    }
    return this._getSetSlotsIndex().get(setName) ?? [];
  }

  private _getSetSlotsIndex(): Map<string, string[]> {
    if (!this.setSlotsIndex) {
      this.setSlotsIndex = perfMeasure('GearDbService.buildSetSlotsIndex', () => {
        const maxLevel = this.currentItemFilters.levelRange[1];
        const index = new Map<string, string[]>();
        // Slots in this.gear's order, each once per set.
        for (const [slot, items] of this.gear) {
          const setsInSlot = new Set<string>();
          for (const item of items) {
            item.getSets()?.forEach(set => setsInSlot.add(set));
            for (const craftable of item.crafting ?? []) {
              for (const option of craftable.options) {
                if (option.set && option.isWithinMaxLevel(maxLevel)) {
                  setsInSlot.add(option.set);
                }
              }
            }
          }
          for (const set of setsInSlot) {
            let slots = index.get(set);
            if (!slots) {
              slots = [];
              index.set(set, slots);
            }
            slots.push(slot);
          }
        }
        return index;
      });
    }
    return this.setSlotsIndex;
  }

  /** Sets granting the affix + bonus type. */
  findSetsWithAffixAndType(affixName: string, bonusType: string): SetAffixMatch[] {
    const results: SetAffixMatch[] = [];
    const minLevel = this.currentItemFilters.levelRange[0];
    const maxLevel = this.currentItemFilters.levelRange[1];

    const rawSetList = this.gameData.sets;
    for (const setName of Object.getOwnPropertyNames(rawSetList)) {
      if (!this._isSetInLevelRange(setName, minLevel, maxLevel)) {
        continue;
      }

      for (const threshold of rawSetList[setName]) {
        for (const affix of threshold.affixes) {
          // Group-aware, matching findAugmentsWithAffixAndType: a set that grants
          // an umbrella affix (e.g. "Universal Spell Lore") also supplies each
          // affix that umbrella resolves to (e.g. "Kinetic Lore").
          if (this.affixSvc.resolvesToAffix(affix.name, affixName) && affix.type === bonusType) {
            results.push([setName, threshold.threshold, Number(affix.value)]);
          }
        }
      }
    }

    return results;
  }

  private _augmentOptionsByType(options: ReadonlyArray<CraftableOption>): Map<string, CraftableOption[]> {
    let byType = this.augmentOptionsByType.get(options);
    if (!byType) {
      byType = new Map<string, CraftableOption[]>();
      for (const option of options) {
        for (const type of new Set(option.affixes.map(affix => affix.type))) {
          let typed = byType.get(type);
          if (!typed) {
            typed = [];
            byType.set(type, typed);
          }
          typed.push(option);
        }
      }
      this.augmentOptionsByType.set(options, byType);
    }
    return byType;
  }

  /**
   * `isExcluded` leaves options out before they are cut down to this affix, so it sees every affix an
   * option has (a ban on one of the others).
   */
  findAugmentsWithAffixAndType(affixName: string, bonusType: string,
                               isExcluded: (option: CraftableOption) => boolean = () => false): Array<Craftable> {
    let results: Craftable[] = [];
    const maxLevel = this.currentItemFilters.levelRange[1];
    const hiddenPacks = this.currentItemFilters.hiddenPacks;
    const augmentTypes = Array.from(this.craftingList.keys()).filter(isAugmentSystemName);
    for (const augmentType of augmentTypes) {
      const craftable = this.craftingList.get(augmentType);
      if (!craftable) continue;
      const wildcard = craftable.get('*');
      if (!wildcard) continue;
      const augments = this._augmentOptionsByType(wildcard.options).get(bonusType) ?? [];

      // Filter the augments to only those that have the affix and type we are looking for
      let filteredAugments = augments.filter(aug =>
        aug.isWithinMaxLevel(maxLevel) &&
        !isOptionHiddenByPacks(aug, hiddenPacks) &&
        !this.isOptionHiddenByRaidFilter(aug) &&
        !isExcluded(aug) &&
        aug.affixes.some(aff => this.affixSvc.resolvesToAffix(aff.name, affixName) && aff.type === bonusType)
      ) as CraftableOption[];

      // Simplify the remaining augments to only the affix name and type
      filteredAugments = filteredAugments.map(aug => new CraftableOption({
        name: aug.name,
        set: aug.set,
        ml: aug.ml,
        quests: aug.quests,
        affixes: aug.affixes.filter(aff => this.affixSvc.resolvesToAffix(aff.name, affixName) && aff.type === bonusType),
      }));

      //
      const groupsRecord = groupBy(filteredAugments, (aug => aug.affixes.map(aff => aff.name + aff.type).join(' ')));

      // We want to prune the options to include only the best of each type - we don't need Str +1, Str +2, etc.
      // It's trickier now because they all have names, so attempt to detect the less interesting ones and prune out all but the best.
      const trivialNamePrefixes = ['Diamond of ', 'Sapphire of ', 'Ruby of ', 'Topaz of '];

      // Go through the groups and keep all named entries, plus the unnamed one with the highest value
      const bestResults = [];
      for (const key in groupsRecord) {
        const group = groupsRecord[key];
        let best = null;

        for (const aug of group) {
          // Keep the augment if it has a name, unless it starts with one of the trivial prefixes
          if (aug.name && !trivialNamePrefixes.some(p => aug.name.startsWith(p))) {
            bestResults.push(aug);
          } else {
            if (!best || best.affixes[0].value < aug.affixes[0].value) {
              best = aug;
            }
          }
        }

        if (best) {
          bestResults.push(best);
        }
      }

      results = results.concat(new Craftable(augmentType, bestResults, false));
    }

    return results;
  }

  /**
   * Distinct equipment slots whose filtered items carry an augment slot that
   * could host an augment granting (affixName, bonusType). Lets callers tell a
   * genuinely reachable augment from one there is nowhere to put.
   */
  findSlotsForAugmentAffixAndType(affixName: string, bonusType: string): string[] {
    const augmentNames = new Set<string>();
    for (const craftable of this.findAugmentsWithAffixAndType(affixName, bonusType)) {
      if (craftable.options && craftable.options.length) {
        augmentNames.add(craftable.name);
      }
    }
    if (!augmentNames.size) {
      return [];
    }

    const index = this._getAugmentHostSlotsIndex();
    const slots = new Set<string>();
    for (const name of augmentNames) {
      const hostSlots = index.get(name);
      if (hostSlots) {
        for (const slot of hostSlots) {
          slots.add(slot);
        }
      }
    }
    return Array.from(slots);
  }

  /**
   * Lazily-built craftable name -> hosting slots index over the currently
   * filtered gear, backing findSlotsForAugmentAffixAndType. Replaces an
   * O(items) rescan per queried (affixName, bonusType) pair with a single
   * O(items) build, memoised until the next filter change - the same fix
   * applied to findGearWithAffixAndType via _getItemAffixTypeIndex.
   */
  private _getAugmentHostSlotsIndex(): Map<string, Set<string>> {
    if (!this.augmentHostSlotsIndex) {
      this.augmentHostSlotsIndex = perfMeasure('GearDbService.buildAugmentHostSlotsIndex', () => {
        const index = new Map<string, Set<string>>();
        const addHost = (name: string, slot: string) => {
          let hostSlots = index.get(name);
          if (!hostSlots) {
            hostSlots = new Set<string>();
            index.set(name, hostSlots);
          }
          hostSlots.add(slot);
        };
        for (const [slot, items] of this.gear) {
          for (const item of items) {
            if (!item.crafting) {
              continue;
            }
            for (const craftable of item.crafting) {
              addHost(craftable.name, slot);
              if (craftable.hasCraftingSystemOptions()) {
                for (const name of craftable.craftingSystemOptions) {
                  addHost(name, slot);
                }
              }
            }
          }
        }
        return index;
      });
    }
    return this.augmentHostSlotsIndex;
  }

  getAllAffixes() {
    return Array.from(this.affixToBonusTypes.keys());
  }

  getTypesForAffix(affixName: string) {
    const outermap = this.affixToBonusTypes.get(affixName);
    return outermap ? Array.from(outermap.keys()) : [];
  }

  getAllLevelTypesForAffix(affixName: string) {
    const outermap = this.allLevelAffixToBonusTypes.get(affixName);
    return outermap ? Array.from(outermap.keys()) : [];
  }

  getBestValueForAffixType(affixName: string, affixType: string) {
    const outermap = this.affixToBonusTypes.get(affixName);
    if (!outermap) {
      return 0;
    }
    return outermap.get(affixType) || 0;
  }

  getBestValueForAffix(affixName: string) {
    const outermap = this.affixToBonusTypes.get(affixName);
    if (!outermap) {
      return 0;
    }

    let totalVal = 0;
    for (const type of outermap.keys()) {
      const val = this.getBestValueForAffixType(affixName, type);
      if (val > 0) {
        totalVal += val;
      }
    }

    return totalVal;
  }

  getAffixWeight(affixName: string, bestVal: number) {
    const attributes = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];
    const tacticalDCs = ['Stunning', 'Vertigo', 'Sundering'];
    const spellDCs = ['Evocation Focus', 'Transmutation Focus', 'Abjuration Focus', 'Conjuration Focus',
                      'Enchantment Focus', 'Illusion Focus', 'Necromancy Focus'];

    // Boolean affixes are overrepresented and are typically pretty easy to slot
    if (bestVal == 1) {
      return .5;
    } else if (attributes.includes(affixName)) {
      return 4;
    } else if (tacticalDCs.includes(affixName)) {
      return 3;
    } else if (spellDCs.includes(affixName)) {
      return 3;
    }

    return 1;
  }

  getSetBonus(set: string, numPieces: number) {
    const bonuses = new Array<Affix>();
    for (const tier of this.getSetBonusThresholdDetails(set, numPieces)) {
      if (tier.eligible) {
        bonuses.push(...tier.affixes);
      }
    }
    return bonuses;
  }

  getSetBonusThresholds(set: string) {
    const thresholds = new Array<number>();
    const setData = (this.gameData.sets as unknown as Record<string, Array<{ affixes: Array<{ name: string; type: string; value: string | number }>; threshold: number }>>)[set];
    if (setData) {
      for (const data of setData) {
        thresholds.push(data.threshold);
      }
      thresholds.sort((a, b) => a - b);
    }
    return thresholds;
  }

  getSetBonusThresholdDetails(set: string, numPieces: number): Array<SetBonusThreshold> {
    const thresholds = new Array<SetBonusThreshold>();
    const setData = (this.gameData.sets as unknown as Record<string, Array<{ affixes: Array<{ name: string; type: string; value: string | number }>; threshold: number }>>)[set];
    if (setData) {
      for (const data of setData) {
        const threshold = Number(data.threshold);
        thresholds.push({
          threshold,
          eligible: threshold <= numPieces,
          affixes: data.affixes.map(affix => new Affix(affix))
        });
      }
      thresholds.sort((a, b) => a.threshold - b.threshold);
    }
    return thresholds;
  }
}
