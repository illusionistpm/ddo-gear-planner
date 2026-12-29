import { TestBed } from '@angular/core/testing';

import { AffixService } from '../../affixes/affix.service';
import { visibleTypeRulesOf } from '../../affixes/tracked-affix-derivation';
import { FiligreeDbService } from '../../gear/filigree-db.service';
import { GearDbService } from '../../gear/gear-db.service';
import { parseDdoBuilderExport } from './ddobuilder-forum-parse';
import { forumExportBbcode } from './ddobuilder-forum-fixture';
import { competingEntries, levelRangeFor, PlanDeps, planDdoBuilderImport } from './ddobuilder-import';
import { DdoBuilderNames } from './ddobuilder-names.service';
import effects from './ddobuilder-effects.json';

describe('planDdoBuilderImport', () => {
  let deps: PlanDeps;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    const gearDb = TestBed.inject(GearDbService);
    const affixSvc = TestBed.inject(AffixService);
    deps = {
      gearDb,
      filigreeDb: TestBed.inject(FiligreeDbService),
      affixSvc,
      rules: visibleTypeRulesOf(gearDb, affixSvc),
      names: (await import('./ddobuilder-names.json')).default as unknown as DdoBuilderNames,
      effects: effects.sources,
      levelRange: [1, 36],
      maxLevel: 36,
    };
  });

  const paste = forumExportBbcode({
    gear: { setName: 'Test', items: [
      { slot: 'Necklace', item: 'Key of Rhukaan Draal', augments: ['Blue: Diamond of Constitution +14'] },
      { slot: 'Cloak', item: 'Sailcloth Cloak' },
      { slot: 'Trinket', item: 'Nothing The Planner Has' },
    ] },
    feats: [[34, 'Epic(10)', 'Titan\'s Blood']],
    buffs: ['Bull\'s Strength'],
  });

  it('takes DDOBuilder\'s gear\'s share out of each stat', () => {
    const plan = planDdoBuilderImport(parseDdoBuilderExport(paste)!, '2026-12-19', deps);
    const constitution = plan.baseline.stats.get('Con')!;
    expect(constitution.reported).toBe(46);
    // The necklace's Diamond of Constitution +14 is DDOBuilder's gear: it comes off.
    expect(constitution.base).toBeLessThanOrEqual(46 - 14);
    expect(plan.baseline.separated).toBe(true);
    expect(plan.gear!.results.map(result => result.status)).toEqual(['matched', 'matched', 'notFound']);
  });

  it('records the bonuses competing with gear the character has as Non-gear entries', () => {
    const plan = planDdoBuilderImport(parseDdoBuilderExport(paste)!, '2026-12-19', deps);
    expect(plan.entries).toContainEqual({ affixName: 'False Life (%)', bonusType: 'Legendary', kind: 'value', value: 10, label: 'Titan\'s Blood' });
    expect(plan.entries).toContainEqual({ affixName: 'Strength', bonusType: 'Enhancement', kind: 'value', value: 4, label: 'Bull\'s Strength' });
    expect(plan.missingForEffects).toEqual(['Enhancement Trees', 'Destiny Trees']);
  });

  it('values an enhancement or destiny at the ranks the character took', () => {
    const parsed = parseDdoBuilderExport(forumExportBbcode({
      enhancements: [['Shadowdancer', [['Tier1', 'Cover of Darkness', 2]]], ['Shiradi Champion', [['Tier2', 'Good Luck', 3]]]],
      destinies: true,
    }))!;
    const entries = competingEntries(parsed, effects.sources);
    expect(entries).toContainEqual({ affixName: 'Resistance', bonusType: 'Luck', kind: 'value', value: 3, label: 'Good Luck' });
    // Cover of Darkness gives its Nightshield only at rank 3.
    expect(entries.some(entry => entry.label === 'Cover of Darkness')).toBe(false);
  });

  it('says which sections it needed to find competing bonuses', () => {
    const plan = planDdoBuilderImport(parseDdoBuilderExport(forumExportBbcode({ order: ['spellPowers'] }))!, '2026-12-19', deps);
    expect(plan.entries).toEqual([]);
    expect(plan.missingForEffects).toEqual(['Level and Feat Selections', 'Enhancement Trees', 'Destiny Trees', 'Self and Party Buffs']);
    expect(plan.gear).toBeNull();
    expect(plan.baseline.separated).toBe(false);
  });

  it('counts a trance as on, worth half its ability\'s modifier', () => {
    // Charisma 78: modifier 34, so Divine Might gives +17 Insight to attack and damage.
    const parsed = parseDdoBuilderExport(forumExportBbcode({
      enhancements: [['Warpriest', [['Core1', 'Divine Might: Divine Might', 1]]]],
    }))!;
    const entries = competingEntries(parsed, effects.sources);
    expect(entries).toContainEqual({ affixName: 'Deadly', bonusType: 'Insight', kind: 'value', value: 17, label: 'Divine Might: Divine Might' });
    expect(entries).toContainEqual({ affixName: 'Accuracy', bonusType: 'Insight', kind: 'value', value: 17, label: 'Divine Might: Divine Might' });
  });

  it('keeps one entry per affix and bonus type, at the best value', () => {
    const parsed = parseDdoBuilderExport(forumExportBbcode({ buffs: ['Bull\'s Strength', 'Bull\'s Strength, Mass'] }))!;
    const entries = competingEntries(parsed, [
      { name: 'Bull\'s Strength', kind: 'spell', effects: [{ affix: 'Strength', type: 'Enhancement', value: 4 }] },
      { name: 'Bull\'s Strength, Mass', kind: 'spell', effects: [{ affix: 'Strength', type: 'Enhancement', value: 6 }] },
    ]);
    expect(entries).toEqual([{ affixName: 'Strength', bonusType: 'Enhancement', kind: 'value', value: 6, label: 'Bull\'s Strength, Mass' }]);
  });
});

describe('levelRangeFor', () => {
  it('tops the range at the character\'s level and keeps a bottom that still fits', () => {
    expect(levelRangeFor(34, [30, 36], 36)).toEqual([30, 34]);
    expect(levelRangeFor(20, [1, 36], 36)).toEqual([1, 20]);
    expect(levelRangeFor(20, [25, 36], 36)).toEqual([1, 20]);
    expect(levelRangeFor(32, [33, 36], 36)).toEqual([30, 32]);
    expect(levelRangeFor(40, [1, 36], 36)).toEqual([1, 36]);
  });
});
