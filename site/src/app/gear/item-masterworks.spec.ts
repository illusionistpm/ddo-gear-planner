import { Affix } from '../affixes/affix';
import { Craftable } from './craftable';
import { CraftableOption } from './craftable-option';
import { Item } from './item';

const major = new CraftableOption({ name: 'Curse of Major Masterworks', affixes: [] });
const minor = new CraftableOption({ name: 'Curse of Minor Masterworks', affixes: [] });
const strength = new CraftableOption({ name: 'Curse of Minor Strength', affixes: [{ name: 'Strength', type: 'Fortune', value: 1 }] });

/** An ML 32 belt: Constitution +14 is on its curve (ML 34 gives +15); Strength +6 isn't. */
function belt(): Item {
  return new Item({
    name: 'Test Belt', slot: 'Belt', type: 'Belt', ml: 32, quests: [], url: '',
    affixes: [
      { name: 'Constitution', type: 'Enhancement', value: 14 },
      { name: 'Strength', type: 'Enhancement', value: 6 },
      { name: 'Ghost Touch', type: 'Bool', value: 1 },
    ],
  });
}

/** An ML 32 Essence Crafted belt with Constitution +14 chosen, and a colored augment slot holding +14 too. */
function essenceBelt(): Item {
  const item = new Item({ name: 'Essence Crafting Belt', slot: 'Belt', type: 'Belt', ml: 32, quests: [], url: '', affixes: [] });
  const prefix = new Craftable('Prefix', [new CraftableOption({ affixes: [{ name: 'Constitution', type: 'Enhancement', value: 14 }] })]);
  prefix.selected = prefix.options[1];
  const augment = new Craftable('Yellow Augment Slot', [new CraftableOption({ affixes: [{ name: 'Constitution', type: 'Enhancement', value: 14 }] })]);
  augment.selected = augment.options[1];
  item.crafting = [prefix, augment];
  return item;
}

const value = (affixes: Affix[], name: string) => affixes.filter(affix => affix.name === name).map(affix => affix.value);

describe('Item with a Masterworks curse', () => {
  it('raises its own values on their curve, as if the item were that much higher level', () => {
    const item = belt();
    expect(value(item.getActiveAffixes(), 'Constitution')).toEqual([14]);

    item.bonuses.curse = major;
    expect(value(item.getActiveAffixes(), 'Constitution')).toEqual([15]);
    expect(value(item.getActiveAffixes(), 'Strength')).toEqual([6]);

    // ML 33 is still +14.
    item.bonuses.curse = minor;
    expect(value(item.getActiveAffixes(), 'Constitution')).toEqual([14]);

    item.bonuses.curse = strength;
    expect(value(item.getActiveAffixes(), 'Constitution')).toEqual([14]);
  });

  it('shows a raised value with the value it replaced, and leaves the item data alone', () => {
    const item = belt();
    item.bonuses.curse = major;
    const rows = item.getUpgradedOwnAffixes();
    const con = rows.find(row => row.affix.name === 'Constitution')!;
    expect(con.affix.value).toBe(15);
    expect(con.raisedFrom?.value).toBe(14);
    expect(rows.find(row => row.affix.name === 'Strength')!.raisedFrom).toBeNull();
    expect(item.affixes[0].value).toBe(14);
  });

  it("raises an Essence Crafting option's values, but not an augment's", () => {
    const item = essenceBelt();
    item.bonuses.curse = major;
    expect(value(item.getActiveAffixes(), 'Constitution')).toEqual([15, 14]);
    expect(value(item.getRaisedOptionAffixes(item.crafting[0]), 'Constitution')).toEqual([15]);
    expect(item.crafting[0].selected.affixes[0].value).toBe(14);
  });

  it('counts the curse it carries when matching a bonus type', () => {
    const item = belt();
    item.bonuses.curse = major;
    expect(item.getMatchingBonusType('Constitution', 'Enhancement', undefined!)).toEqual([null, 15]);
  });

  it('offers a Masterworks curse as the source of a higher value, and takes it when chosen', () => {
    const item = belt();
    expect(item.getMatchingBonusType('Constitution', 'Enhancement', undefined!, false, undefined, major))
      .toEqual(['Curse of Major Masterworks', 15]);
    // Nothing to gain: no curse.
    expect(item.getMatchingBonusType('Strength', 'Enhancement', undefined!, false, undefined, major)).toEqual([null, 6]);

    item.selectMatchingBonusType('Constitution', 'Enhancement', undefined, undefined, major);
    expect(item.bonuses.curse).toBe(major);
  });

  it('offers it with the Essence Crafting option it raises', () => {
    const item = essenceBelt();
    // Nothing chosen yet: the match chooses it.
    item.crafting[0].selected = item.crafting[0].options[0];
    expect(item.getMatchingBonusType('Constitution', 'Enhancement', undefined!, false, undefined, major))
      .toEqual(['Prefix, Curse of Major Masterworks', 15]);
  });

  it("doesn't offer a curse in place of one the item already carries", () => {
    const item = belt();
    item.bonuses.curse = strength;
    expect(item.getMatchingBonusType('Constitution', 'Enhancement', undefined!, false, undefined, major)).toEqual([null, 14]);
    item.selectMatchingBonusType('Constitution', 'Enhancement', undefined, undefined, major);
    expect(item.bonuses.curse).toBe(strength);
  });
});
