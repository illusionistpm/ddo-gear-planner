import { TestBed } from '@angular/core/testing';

import { EquippedService } from '../planner/equipped.service';
import { GearDbService } from '../gear/gear-db.service';
import { FiltersService } from '../planner/filters.service';
import { RawItem } from '../gear/game-data-types';
import itemsList from '@data/items.json';
import { CoveredBonusType, rowTotals, splitCoveredAffixes } from './tracked-affix-derivation';
import { TrackedAffixDerivationService } from './tracked-affix-derivation.service';

// Which bonus types a tracked affix shows, and with what values, against the
// real game data. The effects-table spec covers the same rules with mocks.
describe('TrackedAffixDerivationService', () => {
  let service: TrackedAffixDerivationService;
  let equipped: EquippedService;
  let gearDb: GearDbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TrackedAffixDerivationService);
    equipped = TestBed.inject(EquippedService);
    gearDb = TestBed.inject(GearDbService);
  });

  it('never shows a Penalty row, even one with a value', () => {
    const covered = new Map([['Strength', [
      { bonusType: 'Enhancement', value: 7 },
      { bonusType: 'Penalty', value: -2 },
    ]]]);

    const types = service.getVisibleTypes(covered, 'Strength');

    expect(types).toContainEqual(expect.objectContaining({ bonusType: 'Enhancement', value: 7 }));
    expect(types.some(type => type.bonusType === 'Penalty')).toBe(false);
  });

  it('adds every bonus type the data offers at any level, at zero, when nothing covers it', () => {
    const types = service.getVisibleTypes(new Map(), 'Strength');

    const offered = gearDb.getAllLevelTypesForAffix('Strength')
      .filter(type => type !== 'Penalty' && gearDb.getBestValueForAffixType('Strength', type) > 0);
    expect(types.map(type => type.bonusType).sort()).toEqual([...offered].sort());
    expect(types.every(type => type.value === 0)).toBe(true);
  });

  it('shows a universal spell power item\'s value under each element, as a Universal row', () => {
    equipped.addExternalAffixValue('Universal Spell Power', 'Implement', 30, 'Wand');

    const types = service.getVisibleTypes(new Map(), 'Fire Spell Power');

    expect(types).toContainEqual({
      bonusType: 'Implement', value: 30, label: 'Universal Implement',
      sourceAffixName: 'Universal Spell Power', sourceBonusType: 'Implement',
    });
  });

  it('shows percentage bonuses as rows of the affix they multiply, not as a goal of their own', () => {
    equipped.setImportantAffixes(['False Life']);
    equipped.addExternalAffixValue('False Life (%)', 'Legendary', 15, 'Enhancements');
    let covered = new Map<string, CoveredBonusType[]>();
    equipped.getCoveredAffixes().subscribe(map => covered = map).unsubscribe();

    expect(covered.has('False Life (%)')).toBe(true);
    expect(splitCoveredAffixes(covered).affixNames).toContain('False Life');
    expect(splitCoveredAffixes(covered).affixNames).not.toContain('False Life (%)');
    const rows = service.getVisibleTypes(covered, 'False Life');
    expect(rows).toContainEqual({
      bonusType: 'Legendary', value: 15, label: 'Legendary (%)',
      sourceAffixName: 'False Life (%)', sourceBonusType: 'Legendary',
    });
    expect(rowTotals(rows, row => row.value)).toEqual({ points: 0, percent: 15 });
  });

  // A filter that hides the Alchemical items, or (the raid filter) the Legendary ones' crafting,
  // whose source is a raid, takes Alchemical bonuses out of what gear in the filters can give.
  // An equipped Legendary Alchemical item's own crafting is still in play.
  const alchemicalTypes = new Set((itemsList as RawItem[])
    .filter(item => item.crafting?.some(system => system.includes('Alchemical')))
    .map(item => item.type ?? ''));
  const hidingFilters: Array<[string, (filters: FiltersService) => void]> = [
    ['raid items', filters => filters.setShowRaidItems(false)],
    ['the Alchemical item types', filters => filters.setHiddenTypes(new Set(alchemicalTypes))],
  ];
  describe.each(hidingFilters)('with %s hidden', (_, hide) => {
    beforeEach(() => {
      hide(TestBed.inject(FiltersService));
    });

    it('offers no Alchemical Dexterity while no equipped item can have it', () => {
      expect(gearDb.getBestValueForAffixType('Dexterity', 'Alchemical')).toBe(0);
      expect(service.getVisibleTypes(new Map(), 'Dexterity').map(type => type.bonusType)).not.toContain('Alchemical');
    });

    it('offers an equipped item\'s own crafting, before anything is slotted', () => {
      const dagger = gearDb.findGearBySlot('Weapon', 'Legendary Alchemical Dagger');
      expect(dagger).toBeTruthy();
      equipped.set(dagger!);

      expect(service.getVisibleTypes(new Map(), 'Dexterity'))
        .toContainEqual(expect.objectContaining({ bonusType: 'Alchemical', value: 0 }));
      expect(service.getBestValueForAffixType('Dexterity', 'Alchemical')).toBe(2);
      expect(equipped.getSlotsStillAbleToSupply('Dexterity', 'Alchemical')).toContain('Weapon');
    });
  });
});
