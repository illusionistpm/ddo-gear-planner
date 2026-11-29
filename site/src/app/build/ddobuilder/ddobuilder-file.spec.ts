import { DdoBuilderFileError, parseDdoBuilderFile } from './ddobuilder-file';
import { DDOBUILDER_FIXTURE } from './ddobuilder-fixture';

describe('parseDdoBuilderFile', () => {
  it('lists each gear set once, labelled by character, level and name', () => {
    const file = parseDdoBuilderFile(DDOBUILDER_FIXTURE);
    // The level-32 plan's Standard set is the level-20 one's, copied.
    expect(file.gearSets.map(set => set.label)).toEqual([
      'Tester Monk, level 20: Standard',
      'Tester Monk, level 32: Tank',
    ]);
  });

  it('starts on the set that was active in the build DDOBuilder had open', () => {
    expect(parseDdoBuilderFile(DDOBUILDER_FIXTURE).activeIndex).toBe(1);
  });

  it("reads each item's name and chosen augments, in the planner's slot names, skipping cosmetics", () => {
    const tank = parseDdoBuilderFile(DDOBUILDER_FIXTURE).gearSets[1];
    expect(tank.items.map(item => [item.slot, item.name])).toEqual([
      ['Helm', 'Helm of the Final Watcher'],
      ['Goggles', 'Cannith Crafted Goggles'],
      ['Necklace', 'Key of Rhukaan Draal'],
    ]);
    const necklace = tank.items.find(item => item.slot === 'Necklace')!;
    expect(necklace.augments).toEqual([
      { slotType: 'Green', name: 'Sapphire of Negative Healing Amplification', levelIndex: 8, value: null },
      { slotType: 'Yellow', name: '+2 Festive Dexterity', levelIndex: null, value: null },
      { slotType: 'Mythic', name: 'Mythic Shield Boost', levelIndex: null, value: 1 },
      { slotType: 'Deck Curse', name: 'Curse of Major Strength', levelIndex: null, value: null },
    ]);
    // -1 is DDOBuilder's "no level chosen".
    expect(tank.items[1].augments[0].levelIndex).toBeNull();
  });

  it('reads the filigrees that are slotted, and whether each is rare', () => {
    const tank = parseDdoBuilderFile(DDOBUILDER_FIXTURE).gearSets[1];
    expect(tank.weaponFiligrees).toEqual([]);
    expect(tank.artifactFiligrees[0]).toEqual({ name: "Snake Bite/Grandfather's Shield +2 Constitution", rare: true });
    expect(tank.artifactFiligrees[1].rare).toBe(false);
  });

  it('refuses text that is not a DDOBuilder V2 save', () => {
    expect(() => parseDdoBuilderFile('Weapon: Handwraps of the Hound')).toThrowError(DdoBuilderFileError);
    expect(() => parseDdoBuilderFile('<Character/>')).toThrowError(DdoBuilderFileError);
    expect(() => parseDdoBuilderFile('<DDOBuilderCharacterData><Character><Life><Build/></Life></Character></DDOBuilderCharacterData>'))
      .toThrowError(/no gear sets/);
  });
});
