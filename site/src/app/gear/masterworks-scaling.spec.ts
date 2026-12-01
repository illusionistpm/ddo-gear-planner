import essenceCraftingData from '@data/essence-crafting.json';
import itemsData from '@data/items.json';

import { RawEssenceCraftingData, RawItem } from './game-data-types';
import { extendCurve, fitLine, MasterworksScaling } from './masterworks-scaling';

const items = itemsData as RawItem[];
const scaling = new MasterworksScaling(essenceCraftingData as RawEssenceCraftingData, items);
const essenceOnly = new MasterworksScaling(essenceCraftingData as RawEssenceCraftingData);

describe('extendCurve', () => {
  it('carries on the shortest period whose steps repeat over the tail', () => {
    // +3 every 8 levels, as ability scores rise.
    const abilities = [1, 2, 2, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 11, 11, 11, 12, 12, 12, 13, 13, 14, 14, 14, 15, 15, 15];
    expect(extendCurve(abilities, 40).slice(36)).toEqual([16, 16, 17, 17]);
    expect(extendCurve([5, 6, 7, 8, 9, 10, 11, 12], 10).slice(8)).toEqual([13, 14]);
  });

  it('holds a curve with no repeating tail at its last value, and leaves a long enough one alone', () => {
    expect(extendCurve([1, 2, 4, 5, 9, 10, 10, 11, 13], 11).slice(9)).toEqual([13, 13]);
    expect(extendCurve([1, 2, 3], 2)).toEqual([1, 2, 3]);
  });
});

describe('MasterworksScaling', () => {
  // Players' reports of items a Masterworks curse takes past ML 36 (forums: "Level 37 and 38 Stat Sharing #s").
  it('matches the values reported for effective ML 37 and 38', () => {
    expect(scaling.valueAt('Constitution', 'Enhancement', 36)).toBe(15);
    expect(scaling.valueAt('Constitution', 'Enhancement', 37)).toBe(16);
    expect(scaling.valueAt('Constitution', 'Enhancement', 38)).toBe(16);
    expect(scaling.valueAt('Constitution', 'Insight', 37)).toBe(7);
    expect(scaling.valueAt('Constitution', 'Insight', 38)).toBe(7);
    expect(scaling.valueAt('Evocation Focus', 'Equipment', 37)).toBe(15);
    expect(scaling.valueAt('Evocation Focus', 'Equipment', 38)).toBe(16);
    expect(scaling.valueAt('Physical Sheltering', 'Insight', 38)).toBe(20);
    expect(scaling.valueAt('Healing Amplification', 'Competence', 38)).toBe(67);
    expect(scaling.valueAt('Spot', 'Competence', 37)).toBe(22);
  });

  // Isle of Dread crafting gives a minor artifact the values of an item 3 levels higher (data/crafting.json).
  it('raises values as the game raises Isle of Dread crafting on an artifact, ML 31 to 34', () => {
    expect(scaling.project('Healing Amplification', 'Competence', 56, 31, 3)).toBe(61);
    expect(scaling.project('Accuracy', 'Competence', 21, 31, 3)).toBe(23);
    expect(scaling.project('Constitution', 'Enhancement', 14, 31, 3)).toBe(15);
    expect(scaling.project('Spell Penetration', 'Equipment', 9, 31, 3)).toBe(10);
  });

  it('raises only a value on its curve, and only when that changes it', () => {
    expect(scaling.project('Constitution', 'Enhancement', 14, 32, 2)).toBe(15);
    // Off the curve: a fixed value the curse can't magnify.
    expect(scaling.project('Constitution', 'Enhancement', 6, 32, 2)).toBeNull();
    // On it, but ML 31 and 33 are both +14.
    expect(scaling.project('Constitution', 'Enhancement', 14, 31, 2)).toBeNull();
    expect(scaling.project('Ghost Touch', 'Bool', 1, 30, 2)).toBeNull();
    expect(scaling.project('Constitution', 'Enhancement', 14, 32, 0)).toBeNull();
  });

  it('knows the effects item data names differently, and Universal Spell Power on implements', () => {
    expect(scaling.valueAt('Fortitude Save', 'Resistance', 30)).toBe(scaling.valueAt('Will Save', 'Resistance', 30));
    expect(scaling.valueAt('Fortitude Save', 'Resistance', 30)).toBe(12);
    expect(scaling.valueAt('Armor Class', 'Natural', 30)).toBe(scaling.valueAt('Constitution', 'Enhancement', 30));
    expect(scaling.project('Universal Spell Power', 'Implement', 30, 30, 2)).toBe(32);
  });

  it('tells a value the curse leaves alone on its scale from one off it, one ahead of it, and one with no scale', () => {
    expect(scaling.classify('Constitution', 'Enhancement', 14, 31, 2)).toEqual({ kind: 'unchanged', level: 31, raisedLevel: 33 });
    expect(scaling.classify('Constitution', 'Enhancement', 15, 33, 2)).toEqual({ kind: 'ahead', level: 33, aheadLevels: [34, 35, 36] });
    expect(scaling.classify('Constitution', 'Enhancement', 6, 32, 2)).toEqual({ kind: 'off', level: 32 });
    expect(scaling.classify('Armor Class', 'Shield', 20, 32, 2)).toEqual({ kind: 'unknown' });
    // Modern items all give Speed +30, and enhancement bonuses step with content.
    expect(scaling.classify('Speed', 'Enhancement', 30, 32, 2)).toEqual({ kind: 'fixed' });
    expect(scaling.classify('Enhancement Bonus (Weapon)', 'Enhancement', 15, 32, 2)).toEqual({ kind: 'fixed' });
  });
});

describe('fitLine', () => {
  it('finds the line that gives the most points exactly, ignoring the odd one out', () => {
    // floor(level / 4) + 1, plus one outlier.
    const points = [20, 21, 24, 25, 28, 30, 32, 33].map(level => [level, Math.floor(level / 4) + 1] as const);
    const { slope, offset, matches } = fitLine([...points, [26, 40]]);
    expect(matches).toBe(points.length);
    expect([20, 24, 29, 33, 36, 38].map(level => Math.floor(slope * level + offset + 1e-9))).toEqual([6, 7, 8, 9, 10, 10]);
  });
});

describe('MasterworksScaling curves from item data', () => {
  it('derives curves for effects Essence Crafting lacks, from modern items', () => {
    expect(essenceOnly.hasCurve('Constitution', 'Quality')).toBe(false);
    expect(scaling.valueAt('Constitution', 'Quality', 33)).toBe(3);
    expect(scaling.valueAt('Constitution', 'Quality', 35)).toBe(4);
    expect(scaling.valueAt('False Life', 'Profane', 30)).toBe(45);
    expect(scaling.valueAt('Physical Sheltering', 'Quality', 34)).toBe(9);
  });

  it('applies a derived curve only from the lowest level its fit was seen at', () => {
    expect(scaling.valueAt('Constitution', 'Quality', 5)).toBeNull();
  });

  it("derives none for effects that step with content, or that don't change with level", () => {
    expect(scaling.hasCurve('Enhancement Bonus (Weapon)', 'Enhancement')).toBe(false);
    expect(scaling.hasCurve('Max Filigree Slots', 'Untyped')).toBe(false);
    expect(scaling.hasCurve('Speed', 'Enhancement')).toBe(false);
  });

  it("leaves legacy items out of a fit: old epic items' fixed Vitality False Life +20 doesn't hide modern items' curve", () => {
    expect(scaling.valueAt('False Life', 'Vitality', 29)).toBe(44);
    expect(scaling.classify('False Life', 'Vitality', 44, 29, 2)).toEqual({ kind: 'raised', value: 47, level: 29, raisedLevel: 31 });
    expect(scaling.classify('False Life', 'Vitality', 20, 23, 2)).toEqual({ kind: 'off', level: 23 });
  });

  it("knows nothing of an effect too few items have, rather than calling it fixed", () => {
    expect(scaling.classify('Doublestrike', 'Quality', 3, 30, 2)).toEqual({ kind: 'unknown' });
  });

  it('treats stepped effects as fixed', () => {
    expect(scaling.classify('Concealment', 'Enhancement', 25, 30, 2)).toEqual({ kind: 'fixed' });
  });

  it("follows items' own curve where they keep off Essence Crafting's, which its options still follow", () => {
    // Force Absorption on items rises a point every few levels (Cloak of Winter's End: 15, 16, 17 at ML 28, 32, 36).
    expect(scaling.valueAt('Force Absorption', 'Enhancement', 36, 'item')).toBe(17);
    expect(scaling.valueAt('Force Absorption', 'Enhancement', 36)).toBe(39);
    expect(scaling.classify('Force Absorption', 'Enhancement', 16, 32, 2).kind).toBe('raised');
    expect(scaling.classify('Force Absorption', 'Enhancement', 16, 32, 2, 'essence').kind).toBe('off');
    expect(scaling.classify('Force Absorption', 'Enhancement', 36, 32, 2, 'essence').kind).toBe('raised');
    // Bows' Ranged Alacrity is +20 throughout; Essence Crafting's tops out at +15.
    expect(scaling.classify('Ranged Alacrity', 'Enhancement', 20, 30, 2)).toEqual({ kind: 'fixed' });
    expect(scaling.classify('Ranged Alacrity', 'Enhancement', 15, 30, 2, 'essence').kind).toBe('unchanged');
  });

  it('fits effects too few items have alone together with those sharing their Essence Crafting curve', () => {
    // No one element's Quality spell power has enough items; all of them together rise steadily.
    expect(scaling.valueAt('Fire Spell Power', 'Quality', 30)).toBe(36);
    expect(scaling.valueAt('Fire Spell Power', 'Quality', 36)).toBe(41);
    expect(scaling.valueAt('Negative Spell Power', 'Quality', 36)).toBe(41);
    // Quality skills are +5 throughout.
    expect(scaling.classify('Spellcraft', 'Quality', 5, 33, 2)).toEqual({ kind: 'fixed' });
  });

  it("takes no pooled curve that rests on one step: Quality saves are +2 then +3, and that's all items show", () => {
    expect(scaling.classify('Will Save', 'Quality', 3, 34, 2)).toEqual({ kind: 'unknown' });
    expect(scaling.classify('Doublestrike', 'Quality', 3, 32, 2)).toEqual({ kind: 'unknown' });
  });

  it('leaves the curves Essence Crafting gives alone', () => {
    for (let ml = 1; ml <= 40; ml++) {
      expect(scaling.valueAt('Constitution', 'Enhancement', ml)).toBe(essenceOnly.valueAt('Constitution', 'Enhancement', ml));
    }
  });
});

describe('MasterworksScaling.levelsAhead', () => {
  const affix = (name: string, type: string, value: number) => ({ name, type, value });

  it('finds the shift that puts most of an item\'s values on their curves', () => {
    // ML 30 values for an ML 28 item: Constitution +13, Fortification +146, Dodge +13.
    expect(scaling.levelsAhead(28, [
      affix('Constitution', 'Enhancement', 13), affix('Fortification', 'Enhancement', 146), affix('Dodge', 'Enhancement', 13),
    ])).toBe(2);
  });

  it('needs two values to agree, and more of them than at the item\'s own ML', () => {
    expect(scaling.levelsAhead(28, [affix('Fortification', 'Enhancement', 146)])).toBe(0);
    // Legendary Cranium Sphere: Constitution +15 is ahead, Fortification +156 is ML 33's own.
    expect(scaling.levelsAhead(33, [affix('Constitution', 'Enhancement', 15), affix('Fortification', 'Enhancement', 156)])).toBe(0);
  });

  it('takes one value for raid loot and artifacts, which usually run ahead, and goes no further than it must', () => {
    const insightfulSeeker = [affix('Seeker', 'Insight', 7)];
    expect(scaling.levelsAhead(33, insightfulSeeker)).toBe(0);
    expect(scaling.levelsAhead(33, insightfulSeeker, { artifact: true })).toBe(1);
    expect(scaling.levelsAhead(33, insightfulSeeker, { quests: ['Den of Vipers'] })).toBe(1);
    // A quest that isn't a raid, or a raid item that also drops elsewhere, isn't enough.
    expect(scaling.levelsAhead(33, insightfulSeeker, { quests: ['The Wizard\'s Labyrinth'] })).toBe(0);
    expect(scaling.levelsAhead(33, insightfulSeeker, { quests: ['Den of Vipers', 'The Wizard\'s Labyrinth'] })).toBe(0);
  });

  it("places Rocard, Champion's Cuffs - a raid artifact - where its values belong, judged by item data's curves too", () => {
    const rocard = items.find(item => item.name === 'Rocard, Champion\'s Cuffs')!;
    const level = 33 + scaling.levelsAhead(33, rocard.affixes!, rocard);
    expect(level).toBe(34);
    // Insightful Seeker +7 is ML 34's; Insightful Armor-Piercing +11 is on item data's curve there too.
    expect(scaling.classify('Seeker', 'Insight', 7, level, 2).kind).toBe('unchanged');
    expect(scaling.classify('Armor-Piercing', 'Insight', 11, level, 2)).toEqual({ kind: 'raised', value: 12, level: 34, raisedLevel: 36 });
  });
});

