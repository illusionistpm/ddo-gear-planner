import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../../gear/gear-db.service';
import { Item } from '../../gear/item';
import { ddoBuilderGearText } from './ddobuilder-export';
import { DdoBuilderNames } from './ddobuilder-names.service';

describe('ddoBuilderGearText', () => {
  let gearDb: GearDbService;
  const item = (slot: string, name: string, choices: Record<string, string> = {}) => {
    const found = gearDb.findGearBySlot(slot, name)!;
    for (const [system, choice] of Object.entries(choices)) {
      expect(found.getCraftingByName(system)!.selectByParamDescription(choice)).toBe(true);
    }
    return found;
  };
  const names: DdoBuilderNames = {
    augments: { coloured: { 'Diamond of Constitution +14': 'Diamond of Constitution' } },
    filigrees: { 'Angelic Wings: Charisma': 'Angelic Wings: +1 Charisma', 'Celerity: Dexterity': 'Celerity: +1 Dexterity' },
  };
  const necklace = () => item('Necklace', 'Key of Rhukaan Draal', { 'Blue Augment Slot': 'Diamond of Constitution +14' });

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
  });

  it("writes items, then each chosen augment by DDOBuilder's name, the ML choosing its level", () => {
    const slots: Array<[string, Item | null]> = [
      ['Weapon', null],
      ['Necklace', necklace()],
      ['Cloak', item('Cloak', 'Sailcloth Cloak')],
    ];
    expect(ddoBuilderGearText(slots, undefined, names)).toBe(
      'Necklace: Key of Rhukaan Draal\n'
      + ' - Blue Augment Slot: Diamond of Constitution (ML 32)\n'
      + 'Cloak: Sailcloth Cloak\n');
  });

  it("writes an augment it has no name for as its affix, value, bonus type and ML - what DDOBuilder matches by its words", () => {
    expect(ddoBuilderGearText([['Necklace', necklace()]], undefined, { augments: {}, filigrees: {} })).toBe(
      'Necklace: Key of Rhukaan Draal\n'
      + ' - Blue Augment Slot: Constitution +14 Enhancement (ML 32)\n');
  });

  it('writes the ML the names give, where DDOBuilder has the value at another level', () => {
    const atAnotherLevel: DdoBuilderNames = { augments: { coloured: { 'Diamond of Constitution +14': ['Diamond of Constitution', 30] } }, filigrees: {} };
    expect(ddoBuilderGearText([['Necklace', necklace()]], undefined, atAnotherLevel)).toContain(
      ' - Blue Augment Slot: Diamond of Constitution (ML 30)\n');
  });

  it('writes the Quiver', () => {
    const quiver = gearDb.getGearBySlot('Quiver')[0];
    expect(ddoBuilderGearText([['Quiver', new Item(quiver)]])).toBe(`Quiver: ${quiver.name}\n`);
  });

  it("writes the filigrees by DDOBuilder's names and slot numbers, leaving out one it has no name for", () => {
    const filigrees = {
      weapon: [{ name: 'Angelic Wings: Charisma', rare: true }, { name: 'Not In DDOBuilder', rare: false }, { name: 'Celerity: Dexterity', rare: false }],
      artifact: [{ name: 'Celerity: Dexterity', rare: false }],
    };
    expect(ddoBuilderGearText([], filigrees, names)).toBe(
      'Filigree 1: Angelic Wings: +1 Charisma (Rare)\n'
      + 'Filigree 3: Celerity: +1 Dexterity\n'
      + 'Artifact Filigree 1: Celerity: +1 Dexterity\n');
  });

  it("leaves the filigrees out until the names load: DDOBuilder places them only by its own names", () => {
    expect(ddoBuilderGearText([], { weapon: [{ name: 'Angelic Wings: Charisma', rare: false }], artifact: [] }, null)).toBe('');
  });

  it("finds the generated names for the planner's own options", async () => {
    const generated = (await import('./ddobuilder-names.json')).default as unknown as DdoBuilderNames;
    expect(ddoBuilderGearText([['Necklace', necklace()]], undefined, generated)).toBe(
      'Necklace: Key of Rhukaan Draal\n'
      + ' - Blue Augment Slot: Diamond of Constitution (ML 32)\n');
    expect(generated.filigrees['Angelic Wings: Charisma']).toBe('Angelic Wings: +1 Charisma');
  });
});
