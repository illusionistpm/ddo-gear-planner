import { TestBed } from '@angular/core/testing';

import { AffixPackagesService } from '../affixes/affix-packages.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { EquippedService } from './equipped.service';
import { FiltersService } from './filters.service';
import { groupSuggestions, isVariant, levelBaseName, variantDifference } from './suggestion-groups';

describe('groupSuggestions', () => {
  let gearDB: GearDbService;
  let equipped: EquippedService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    // GearDbService first: creating it sets the filters' max level, which resets the range.
    gearDB = TestBed.inject(GearDbService);
    equipped = TestBed.inject(EquippedService);
    TestBed.inject(FiltersService).setLevelRange(28, 34);
    const packages = TestBed.inject(AffixPackagesService).packages;
    equipped.setImportantAffixes([...packages.get('Basic')!, ...packages.get('Melee')!]);
  });

  function rowsFor(slot: string, keepApart?: (item: Item) => boolean) {
    const scorer = equipped.getSuggestionScorer(slot);
    const candidates = equipped.getCompatibleGearForSlot(slot, gearDB.getFilteredGearBySlot(slot) ?? []).filter(item => !item.artifact);
    const scores = new Map(candidates.map(item => [item, scorer(item)]));
    const sorted = candidates.sort((a, b) => scores.get(b)! - scores.get(a)!);
    return { sorted, scores, rows: groupSuggestions(sorted, keepApart) };
  }

  const names = (row: { item: Item; similar: Item[] }) => [row.item.name, ...row.similar.map(item => item.name)];

  // The legendary cloaks of the forum report: the same five crafting slots, filled the same way.
  const ALIKE = ['Elegant', 'Heavy', 'Mystic', 'Nimble', 'Stoic'].flatMap(kind =>
    ['Downcast', "Gravekeeper's", 'Lamordian'].map(family => `Legendary ${family} ${kind} Cloak`));

  function wearFlameguardLenses() {
    equipped.set(gearDB.findGearBySlot('Goggles', "Legendary Eternal Flameguard's Lenses")!);
  }

  it('folds items with the same crafting into one row, where the best of them ranked', () => {
    wearFlameguardLenses();
    const { sorted, rows } = rowsFor('Cloak');

    const group = rows.find(row => names(row).includes(ALIKE[0]))!;
    expect(names(group).sort()).toEqual([...ALIKE].sort());
    const ranked = sorted.filter(item => ALIKE.includes(item.name));
    expect(names(group)).toEqual(ranked.map(item => item.name));
    // Every item is in exactly one row, and the rows keep their first items' order.
    expect(rows.flatMap(names).length).toBe(sorted.length);
    expect(new Set(rows.flatMap(names)).size).toBe(sorted.length);
    expect(rows.map(row => sorted.indexOf(row.item))).toEqual(rows.map(row => sorted.indexOf(row.item)).sort((a, b) => a - b));
  });

  it('folds them however far apart they ranked, and whatever ranked between', () => {
    wearFlameguardLenses();
    const { sorted, scores, rows } = rowsFor('Cloak');
    const group = rows.find(row => names(row).includes(ALIKE[0]))!;
    const first = sorted.indexOf(group.item);
    const last = sorted.indexOf(group.similar[group.similar.length - 1]);

    expect(scores.get(sorted[last])).toBeLessThan(scores.get(sorted[first])!);
    expect(sorted.slice(first, last + 1).some(item => !ALIKE.includes(item.name))).toBe(true);
  });

  it('gives the items kept apart (the drawer\'s equipped one) a row of their own', () => {
    wearFlameguardLenses();
    const apart = 'Legendary Lamordian Stoic Cloak';
    const { rows } = rowsFor('Cloak', item => item.name === apart);

    expect(rows.find(row => row.item.name === apart)?.similar).toEqual([]);
    const group = rows.find(row => names(row).includes(ALIKE[0]))!;
    expect(names(group)).not.toContain(apart);
    expect(names(group).length).toBe(ALIKE.length - 1);
  });

  const item = (slot: string, name: string) => gearDB.findGearBySlot(slot, name)!;

  it('folds weapons that differ only in type: a family, found from the data', () => {
    const { rows } = rowsFor('Weapon');
    const undying = rows.find(row => names(row).includes('Falchion of the Undying Age'))!;
    expect(names(undying)).toEqual(expect.arrayContaining(['Greataxe of the Undying Age', 'Maul of the Undying Age',
      'Quarterstaff of the Undying Age']));
    expect(new Set([undying.item, ...undying.similar].map(weapon => weapon.type)).size).toBeGreaterThan(3);
    expect(isVariant(item('Weapon', 'Legendary Cataclysmic Falchion'), item('Weapon', 'Legendary Cataclysmic Greataxe'))).toBe(true);
  });

  it('keeps apart named items that only share their augment slots', () => {
    // Sun, Green and Colorless each, at ML 33, and no affix in common.
    expect(isVariant(item('Cloak', 'Legendary Cloak of the Ambassador'), item('Cloak', 'Legendary Cloak of the Warblade'))).toBe(false);
    // Orange and Purple each; the +16 enhancement every weapon has doesn't count.
    expect(isVariant(item('Weapon', "The Deep Father's Fang"), item('Weapon', 'Legendary Duergarcraft Dagger'))).toBe(false);
    // The same Sealed in Fire slot, but Omen has its own effects.
    expect(isVariant(item('Weapon', 'Falchion of the Undying Age'), item('Weapon', 'Omen, Herald of the Fall'))).toBe(false);
  });

  it('keeps a Legendary item apart from its heroic version', () => {
    expect(isVariant(item('Cloak', 'Legendary Lamordian Heavy Cloak'), item('Cloak', 'Lamordian Heavy Cloak'))).toBe(false);
  });

  it('folds an item\'s level versions into one row, behind the best', () => {
    const crowns = [36, 20, 12].map(level => item('Helm', `Malicia's Crown (level ${level})`));
    const other = gearDB.getGearBySlot('Helm').find(helm => !levelBaseName(helm))!;
    expect(groupSuggestions([crowns[0], other, crowns[1], crowns[2]]))
      .toEqual([{ item: crowns[0], similar: [crowns[1], crowns[2]] }, { item: other, similar: [] }]);
    expect(variantDifference(crowns[0], crowns[2])).toEqual({ label: '12', level: true });
  });

  it('says what a variant has that the item it\'s folded behind doesn\'t', () => {
    expect(variantDifference(item('Cloak', "Legendary Gravekeeper's Heavy Cloak"), item('Cloak', 'Legendary Lamordian Heavy Cloak')))
      .toEqual({ label: 'Doublestrike', affix: 'Doublestrike' });
    expect(variantDifference(item('Weapon', 'Falchion of the Undying Age'), item('Weapon', 'Maul of the Undying Age')))
      .toEqual({ label: 'Mauls' });
  });
});
