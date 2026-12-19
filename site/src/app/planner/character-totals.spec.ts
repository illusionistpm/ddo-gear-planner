import { TestBed } from '@angular/core/testing';

import { GearDbService } from '../gear/gear-db.service';
import { parseDdoBuilderExport } from '../build/ddobuilder/ddobuilder-forum-parse';
import { forumExportBbcode } from '../build/ddobuilder/ddobuilder-forum-fixture';
import {
  abilityModifier, baselineOf, CHARACTER_STATS, characterTotalsOf, decodeBaseline, encodeBaseline, reportedStats
} from './character-totals';

describe('character totals', () => {
  const parsed = parseDdoBuilderExport(forumExportBbcode({ mrr: 120, mrrCap: 100 }))!;
  const reported = reportedStats(parsed);

  it('reads every stat DDOBuilder printed, caps included', () => {
    expect(reported.get('Con')).toEqual({ total: 46 });
    expect(reported.get('MRR')).toEqual({ total: 120, cap: 100 });
    expect(reported.get('Dodge')).toEqual({ total: 17, cap: 25 });
    expect(reported.get('sp.Fire')).toEqual({ total: 1148 });
    expect(reported.get('lo.Fire')).toEqual({ total: 41 });
    expect(reported.get('cr.Cold')).toEqual({ total: 80 });
    expect(reported.get('MP')).toEqual({ total: 180 });
  });

  it('takes DDOBuilder\'s gear out, and adds the planner\'s back', () => {
    const ddoGear: Record<string, number> = { 'Fire Spell Power': 216, 'Physical Sheltering': 40 };
    const baseline = baselineOf(reported, 34, '2026-12-19', affix => ddoGear[affix] ?? 0);
    expect(baseline.stats.get('sp.Fire')).toEqual({ base: 932, reported: 1148 });
    expect(baseline.stats.get('PRR')).toEqual({ base: 72, reported: 112 });

    const plannerGear: Record<string, number> = { 'Fire Spell Power': 282, 'Physical Sheltering': 59 };
    const totals = characterTotalsOf(baseline, affix => plannerGear[affix] ?? 0);
    expect(totals.get('sp.Fire')).toMatchObject({ total: 1214, reported: 1148, change: 66 });
    expect(totals.get('PRR')).toMatchObject({ total: 131, change: 19 });
  });

  it('moves hit points, saves and AC with the ability modifiers gear changes', () => {
    // DDOBuilder's gear gave 14 Constitution; the planner's gives none.
    const baseline = baselineOf(reported, 34, '2026-12-19', affix => affix === 'Constitution' ? 14 : 0);
    const totals = characterTotalsOf(baseline, () => 0);
    expect(totals.get('Con')!.total).toBe(32);
    const modifierChange = abilityModifier(32) - abilityModifier(46);
    expect(modifierChange).toBe(-7);
    expect(totals.get('HP')!.change).toBe(-7 * 34);
    expect(totals.get('FortSave')!.change).toBe(-7);
    expect(totals.get('RefSave')!.change).toBe(0);
  });

  it('has no totals with the planner\'s gear when the paste had no gear list', () => {
    const baseline = baselineOf(reported, 34, '2026-12-19', null);
    expect(baseline.separated).toBe(false);
    expect(baseline.stats.get('sp.Fire')).toEqual({ base: 1148, reported: 1148 });
    expect(characterTotalsOf(baseline, () => 100).get('sp.Fire')).toMatchObject({ total: null, change: null, reported: 1148 });
  });

  it('round-trips the baseline through its param, numbers only', () => {
    const baseline = baselineOf(reported, 34, '2026-12-19', affix => affix === 'Charisma' ? 20 : 0);
    const encoded = encodeBaseline(baseline);
    expect(encoded).toMatch(/^1~l34~d2026-12-19~s1~/);
    expect(encoded).not.toContain('Testchar');
    expect(decodeBaseline(encoded)).toEqual(baseline);
  });

  it('reads no baseline from a param it doesn\'t understand, and skips unknown stats', () => {
    expect(decodeBaseline('')).toBeNull();
    expect(decodeBaseline('2~l34~d2026-12-19~s1')).toBeNull();
    expect(decodeBaseline('1~l~d2026-12-19~s0~Str:1:2~Nope:1:2~Dex:x:2')).toEqual({
      level: null, date: '2026-12-19', separated: false, stats: new Map([['Str', { base: 1, reported: 2 }]]),
    });
  });

  it('names affixes the planner\'s gear gives', () => {
    TestBed.configureTestingModule({});
    const known = new Set(TestBed.inject(GearDbService).getAllAffixes());
    const missing = CHARACTER_STATS.filter(def => def.affix && !known.has(def.affix)).map(def => def.affix);
    expect(missing).toEqual([]);
  });
});
