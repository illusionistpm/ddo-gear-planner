import essenceCraftingData from '@data/essence-crafting.json';

import { RawEssenceCraftingData } from './game-data-types';
import { extendCurve, MasterworksScaling } from './masterworks-scaling';

const scaling = new MasterworksScaling(essenceCraftingData as RawEssenceCraftingData);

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
});
