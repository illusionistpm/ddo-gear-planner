import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../../gear/gear-db.service';
import { Item } from '../../gear/item';
import { ddoBuilderGearText } from './ddobuilder-export';

describe('ddoBuilderGearText', () => {
  let gearDb: GearDbService;
  const item = (slot: string, name: string, choices: Record<string, string> = {}) => {
    const found = gearDb.findGearBySlot(slot, name)!;
    for (const [system, choice] of Object.entries(choices)) {
      expect(found.getCraftingByName(system)!.selectByParamDescription(choice)).toBe(true);
    }
    return found;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
  });

  it("writes items, then each chosen augment as its affix, value, bonus type and ML - what DDOBuilder's clipboard import matches", () => {
    const slots: Array<[string, Item | null]> = [
      ['Weapon', null],
      ['Necklace', item('Necklace', 'Key of Rhukaan Draal', { 'Blue Augment Slot': 'Diamond of Constitution +14' })],
      ['Cloak', item('Cloak', 'Sailcloth Cloak')],
    ];
    expect(ddoBuilderGearText(slots)).toBe(
      'Necklace: Key of Rhukaan Draal\n'
      + ' - Blue Augment Slot: Constitution +14 Enhancement (ML 32)\n'
      + 'Cloak: Sailcloth Cloak\n');
  });

  it('leaves out the Quiver, which DDOBuilder has no line for', () => {
    const quiver = gearDb.getGearBySlot('Quiver')[0];
    expect(ddoBuilderGearText([['Quiver', new Item(quiver)]])).toBe('');
  });
});
