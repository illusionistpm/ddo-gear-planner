import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { carryAugments } from './carried-augments';

describe('Carrying the current item\'s augments into the one that replaces it', () => {
  let gearDb: GearDbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
  });

  /** A copy of a game item, as the swap search makes one. */
  function copyOf(name: string): Item {
    for (const slot of gearDb.getSlots()) {
      const found = gearDb.getGearBySlot(slot).find(item => item.name === name);
      if (found) {
        return new Item(found);
      }
    }
    throw new Error(`No item ${name}`);
  }

  const slot = (item: Item, name: string) => item.getCraftingByName(name)!;
  const fill = (item: Item, name: string) => {
    const craftable = slot(item, name);
    craftable.selected = craftable.options.find(option => option.affixes.length)!;
    return craftable.selected.getParamDescription();
  };

  it('moves each augment to the slot of its colour, leaves an empty slot empty, and drops a suggested fill', () => {
    const current = copyOf('Legendary Ring of the Unlocked Mind');
    const colorless = fill(current, 'Colorless Augment Slot');
    const incoming = copyOf('Legendary Ring of the Altered Soul');
    fill(incoming, 'Green Augment Slot');

    expect(carryAugments(incoming, current)).toEqual([]);
    expect(slot(incoming, 'Colorless Augment Slot').selected.getParamDescription()).toBe(colorless);
    expect(slot(incoming, 'Green Augment Slot').selected.getParamDescription()).toBe('');
    expect(slot(current, 'Colorless Augment Slot').selected.getParamDescription()).toBe(colorless);
  });

  it('leaves the slots the current item has no match for empty, and names them', () => {
    const current = new Item({ name: 'Plain Ring', slot: 'Ring1', type: 'Ring', ml: 1, affixes: [], sets: [], crafting: [], quests: [], artifact: false });
    const incoming = copyOf('Legendary Ring of the Altered Soul');
    fill(incoming, 'Green Augment Slot');
    fill(incoming, 'Colorless Augment Slot');

    expect(carryAugments(incoming, current).sort()).toEqual(['Colorless Augment Slot', 'Green Augment Slot']);
    expect(slot(incoming, 'Green Augment Slot').selected.getParamDescription()).toBe('');
    expect(slot(incoming, 'Colorless Augment Slot').selected.getParamDescription()).toBe('');
  });

  it('puts an augment in a slot whose colour is chosen, when that slot can take its colour', () => {
    const current = copyOf('Legendary Ring of the Altered Soul');
    const green = fill(current, 'Green Augment Slot');
    const incoming = copyOf('Circle of Malevolence');

    carryAugments(incoming, current);

    const secondary = slot(incoming, 'Upgradeable - Secondary Augment');
    expect(secondary.selectedCraftingSystemName).toBe('Green Augment Slot');
    expect(secondary.selected.getParamDescription()).toBe(green);
  });
});
