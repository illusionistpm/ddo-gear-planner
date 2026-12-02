import { Component, OnInit, OnDestroy, Input, ChangeDetectionStrategy } from '@angular/core';
import { merge, Subscription } from 'rxjs';

import { GearDbService, SetBonusThreshold } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { Item } from '../gear/item';
import { DrawerEquipService } from '../suggestion-drawer/drawer-equip.service';
import { ItemPreviewController } from '../item-preview/item-preview-controller';
import { FilterSheetService } from '../planner/filter-sheet.service';
import { Craftable } from '../gear/craftable';
import { CraftableOption } from '../gear/craftable-option';
import { isCraftingSlotAvailable } from '../gear/augment-slots';
import { slotLabel } from '../gear/slot-display';

/** An open crafting slot on an equipped item that the set's augment (or set option) can go into. */
export interface SetSlotChoice {
  item: Item;
  /** The slot's place in the item's crafting list: an item can have two slots of one name. */
  craftableIndex: number;
  craftable: Craftable;
  /** The augment colour to choose first, for a slot that takes one of several; '' otherwise. */
  systemName: string;
  option: CraftableOption;
  /** The item's own sets, which the set augment takes the place of. */
  replacesSets: string[];
}

const itemKey = (item: Item) => item.name + '|' + item.slot;

@Component({
    selector: 'app-items-in-set',
    templateUrl: './items-in-set.component.html',
    styleUrls: ['./items-in-set.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ItemsInSetComponent implements OnInit, OnDestroy {
  @Input() setName!: string;

  matches!: Array<Item>;
  lockedMatches!: Array<Item>;
  /**
   * Set items the item filters hide - a level range above an ML 8 set, say. Offered behind a
   * button rather than dropped, so the drawer for a set an equipped item belongs to is never
   * inexplicably empty.
   */
  filteredMatches: Array<Item> = [];
  showFilteredMatches = false;
  /** Locked items whose slot is free: only the one-Minor-Artifact limit rules them out. */
  artifactLimited = new Set<Item>();
  setBonusTiers: Array<SetBonusThreshold> = [];
  equippedPieces = 0;
  /** Whether a set augment puts an item in this set, so any augment slot can add a piece. */
  isAugmentSet = false;
  /** Open slots on equipped gear, outside the set, that can take it. */
  slotChoices: SetSlotChoice[] = [];
  private equippedSubscription?: Subscription;
  readonly preview = new ItemPreviewController();

  constructor(
    public gearDB: GearDbService,
    public equipped: EquippedService,
    private drawerEquip: DrawerEquipService,
    private filterSheet: FilterSheetService
  ) { }

  ngOnInit() {
    this.refresh();
    // Follows every change to the equipped gear - an augment equipped from here (the drawer stays
    // open for the next piece), the undo strip, the card - so the counts and slots stay true.
    let subscribing = true;
    this.equippedSubscription = merge(...this.equipped.getSlots().values()).subscribe(() => {
      if (!subscribing) {
        this.refresh();
      }
    });
    subscribing = false;
  }

  ngOnDestroy() {
    this.equippedSubscription?.unsubscribe();
  }

  private refresh() {
    this.matches = [];
    this.lockedMatches = [];

    this.equippedPieces = this.equipped.getActiveSets().get(this.setName) || 0;
    this.setBonusTiers = this.gearDB.getSetBonusThresholdDetails(this.setName, this.equippedPieces);
    this.isAugmentSet = this.gearDB.isAugmentSet(this.setName);
    this.slotChoices = this.findSlotChoices();

    const matchingGear = this.equipped.getCompatibleGear(this.gearDB.findGearInSet(this.setName));
    const unlockedSlots = this.equipped.getUnlockedSlots();
    this.artifactLimited = new Set<Item>();
    for (const item of matchingGear) {
      if (!unlockedSlots.has(item.slot)) {
        this.lockedMatches.push(item);
      } else if (this.equipped.isBlockedByArtifactLimit(item)) {
        // Its slot is free, so the artifact limit is the only thing keeping it out.
        this.artifactLimited.add(item);
        this.lockedMatches.push(item);
      } else {
        this.matches.push(item);
      }
    }

    this.matches = this._sortBySlot(this.matches);
    this.lockedMatches = this._sortBySlot(this.lockedMatches);

    this.filteredMatches = [];
    if (!this.gearDB.itemFiltersHideNothing()) {
      const shown = new Set(matchingGear.map(itemKey));
      this.filteredMatches = this._sortBySlot(
        this.equipped.getCompatibleGear(this.gearDB.findGearInSet(this.setName, { ignoreFilters: true }))
          .filter(item => !shown.has(itemKey(item))));
    }
  }

  /**
   * The empty crafting slots on equipped gear that offer this set: a set augment's
   * augment slots, chiefly. An item already in the set is left out, as another piece
   * of it there would add nothing.
   */
  private findSlotChoices(): SetSlotChoice[] {
    const choices: SetSlotChoice[] = [];
    for (const item of this.equipped.getSlotsSnapshot().values()) {
      if (!item?.crafting || item.getSets().includes(this.setName)) {
        continue;
      }
      const hasCraftedSet = item.crafting.some(craftable => !!craftable.selected?.set);
      const replacesSets = hasCraftedSet ? [] : item.getOwnSets();

      item.crafting.forEach((craftable, craftableIndex) => {
        const selected = craftable.selected;
        if ((selected && (selected.affixes.length || selected.set)) || !isCraftingSlotAvailable(item, craftable)) {
          return;
        }
        const found = this.findSetOption(craftable);
        if (found) {
          choices.push({ item, craftableIndex, craftable, ...found, replacesSets });
        }
      });
    }
    return choices;
  }

  /** The slot's option for this set, and the colour to choose for it in a slot that takes several. */
  private findSetOption(craftable: Craftable): { systemName: string, option: CraftableOption } | null {
    if (!craftable.hasCraftingSystemOptions()) {
      const option = craftable.options.find(candidate => candidate.set === this.setName);
      return option ? { systemName: '', option } : null;
    }
    // A slot whose colour is already chosen keeps it, as the bonus-type drawer's augments do.
    const systems = craftable.selectedCraftingSystemName
      ? [craftable.selectedCraftingSystemName]
      : craftable.craftingSystemOptions;
    const optionsBySystem = craftable.getOptionsByCraftingSystem();
    for (const systemName of systems) {
      const option = optionsBySystem.get(systemName)?.find(candidate => candidate.set === this.setName);
      if (option) {
        return { systemName, option };
      }
    }
    return null;
  }

  /** "Ring 1: Colorless Augment Slot" - the slot, and the crafting slot on it. */
  slotChoiceLabel(choice: SetSlotChoice): string {
    const label = `${slotLabel(choice.item.slot)}: ${choice.craftable.name}`;
    return choice.replacesSets.length ? `${label} (replaces ${choice.replacesSets.join(', ')})` : label;
  }

  slotChoiceTitle(choice: SetSlotChoice): string {
    return `${choice.item.name} - ${choice.craftable.name}`;
  }

  /** Equips the set into the slot and leaves the drawer open, as a set wants several pieces. */
  equipSetOption(pick: SetSlotChoice) {
    const item = new Item(pick.item);
    const craftable = item.crafting[pick.craftableIndex];
    if (!craftable || craftable.name !== pick.craftable.name) {
      console.error('Unable to find ' + pick.craftable.name + ' on ' + item.name);
      return;
    }
    if (pick.systemName) {
      craftable.selectCraftingSystem(pick.systemName);
    }
    const option = craftable.options.find(candidate => candidate.set === this.setName);
    if (!option) {
      console.error('Unable to find ' + this.setName + ' in ' + item.name + ' ' + craftable.name);
      return;
    }
    craftable.selected = option;
    this.drawerEquip.equip(item, 'set_augment', { keepOpen: true });
  }

  openFilters() {
    this.filterSheet.open();
  }

  _sortBySlot(array: Array<Item>) {
    return array.sort((a, b) =>
      a.slot.localeCompare(b.slot));
  }

  equipItem(item: Item) {
    if (!this.equipped.canEquip(item)) {
      return;
    }

    this.drawerEquip.equip(item, 'set_modal');
  }

  equipPreviewItem(item: Item) {
    if (!this.equipped.canEquip(item)) {
      return;
    }

    const itemToEquip = new Item(item);
    this.drawerEquip.equip(itemToEquip, 'set_preview');
  }
}
