import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../../gear/gear-db.service';
import { DdoBuilderGear } from './ddobuilder-forum-parse';
import { matchDdoBuilderGear, parseAugmentText, plannerSlotOf } from './ddobuilder-gear-match';
import { DdoBuilderNames } from './ddobuilder-names.service';

describe('matchDdoBuilderGear', () => {
  let gearDb: GearDbService;
  let names: DdoBuilderNames;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
    names = (await import('./ddobuilder-names.json')).default as unknown as DdoBuilderNames;
  });

  const gear = (items: DdoBuilderGear['items'], filigrees: DdoBuilderGear['filigrees'] = []): DdoBuilderGear =>
    ({ setName: 'Test', items, filigrees });

  it('finds items by name in the planner slot, and chooses an augment by DDOBuilder\'s name and value', () => {
    const match = matchDdoBuilderGear(gear([
      { slot: 'Necklace', item: 'Key of Rhukaan Draal', lines: [
        { label: null, text: 'Some Set Bonus' },
        { label: 'Blue', text: 'Diamond of Constitution +14' },
      ] },
      { slot: 'Cloak', item: 'Sailcloth Cloak', lines: [] },
    ]), 34, { gearDb, names });

    expect(match.results.map(result => [result.slot, result.item, result.status])).toEqual([
      ['Necklace', 'Key of Rhukaan Draal', 'matched'],
      ['Cloak', 'Sailcloth Cloak', 'matched'],
    ]);
    const necklace = match.slots.get('Necklace')!;
    expect(necklace.getCraftingByName('Blue Augment Slot')!.getSelectedParamDescription()).toContain('Diamond of Constitution +14');
  });

  it('reports an augment it can\'t place, and leaves that slot empty', () => {
    const match = matchDdoBuilderGear(gear([
      { slot: 'Necklace', item: 'Key of Rhukaan Draal', lines: [{ label: 'Blue', text: 'Diamond of Constitution +999' }] },
    ]), 34, { gearDb, names });
    expect(match.results[0].status).toBe('partial');
    expect(match.results[0].unmatched).toEqual(['Blue: Diamond of Constitution +999']);
    expect(match.slots.get('Necklace')!.getCraftingByName('Blue Augment Slot')!.getSelectedParamDescription()).toBe('');
  });

  it('reports items the planner doesn\'t have, and slots it has no place for', () => {
    const match = matchDdoBuilderGear(gear([
      { slot: 'Helmet', item: 'Not A Real Hat', lines: [] },
      { slot: 'Arrows', item: 'Some Arrows', lines: [] },
    ]), 34, { gearDb, names });
    expect(match.results.map(result => [result.slot, result.status])).toEqual([['Helm', 'notFound'], [null, 'notFound']]);
    expect(match.slots.size).toBe(0);
  });

  it('finds a level variant at the highest level the character can wear', () => {
    const at = (level: number) => matchDdoBuilderGear(gear([{ slot: 'Weapon1', item: 'Spectral Great Axe', lines: [] }]),
      level, { gearDb, names }).results[0].item;
    expect(at(34)).toBe('Spectral Great Axe (level 32)');
    expect(at(36)).toBe('Spectral Great Axe (level 36)');
    expect(at(1)).toBe('Spectral Great Axe (level 4)');
  });

  it('ignores case and punctuation differences in item names', () => {
    const match = matchDdoBuilderGear(gear([{ slot: 'Cloak', item: 'sailcloth  cloak', lines: [] }]), 34, { gearDb, names });
    expect(match.results[0].item).toBe('Sailcloth Cloak');
  });

  it('matches filigrees by DDOBuilder\'s names, into the weapon or the artifact', () => {
    const match = matchDdoBuilderGear(gear([], [
      { index: 2, artifact: false, name: 'Celerity: +1 Dexterity', rare: false },
      { index: 1, artifact: false, name: 'Angelic Wings: +1 Charisma', rare: true },
      { index: 1, artifact: true, name: 'Celerity: +1 Dexterity', rare: false },
      { index: 3, artifact: false, name: 'Nothing Like It', rare: false },
    ]), 34, { gearDb, names });
    expect(match.filigree.weapon).toEqual([{ name: 'Angelic Wings: Charisma', rare: true }, { name: 'Celerity: Dexterity', rare: false }]);
    expect(match.filigree.artifact).toEqual([{ name: 'Celerity: Dexterity', rare: false }]);
    expect(match.unmatchedFiligrees).toEqual(['Nothing Like It']);
  });
});

describe('ddobuilder gear helpers', () => {
  it('maps DDOBuilder\'s slot names', () => {
    expect(plannerSlotOf('Helmet')).toBe('Helm');
    expect(plannerSlotOf('Weapon2')).toBe('Offhand');
    expect(plannerSlotOf('Ring1')).toBe('Ring1');
    expect(plannerSlotOf('CosmeticHelm')).toBeNull();
  });

  it('reads an augment line\'s value before or after its name', () => {
    expect(parseAugmentText('Sapphire of Dodge +12')).toEqual({ name: 'Sapphire of Dodge', value: 12 });
    expect(parseAugmentText('+5 Diamond of Constitution')).toEqual({ name: 'Diamond of Constitution', value: 5 });
    expect(parseAugmentText('Lost Purpose')).toEqual({ name: 'Lost Purpose', value: null });
  });
});
