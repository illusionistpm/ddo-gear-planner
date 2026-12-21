import { TestBed } from '@angular/core/testing';

import { AffixService } from '../affixes/affix.service';
import { affixTotal, affixTotalValue } from '../affixes/build-totals';
import { visibleTypeRulesOf } from '../affixes/tracked-affix-derivation';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { BuildModel, buildModelOf } from './build-snapshot';
import { evaluateSwap, SwapDeps, TotalsCache, withCachedActiveAffixes } from './upgrade-swaps';

function item(name: string, slot: string, affixes: Array<{ name: string; type: string; value: number }>, sets: string[] = []) {
  return new Item({ name, slot, type: slot, ml: 30, affixes, sets, crafting: [], quests: [], artifact: false });
}

describe('Judging one item swap by its tracked affixes', () => {
  let gearDb: GearDbService;
  let deps: SwapDeps;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    gearDb = TestBed.inject(GearDbService);
    const affixSvc = TestBed.inject(AffixService);
    deps = { gearDb, filigreeDb: TestBed.inject(FiligreeDbService), affixSvc, rules: visibleTypeRulesOf(gearDb, affixSvc) };
  });

  function model(slots: Record<string, Item | null>, tracked: string[]): BuildModel {
    const all = new Map<string, Item | null>(gearDb.getSlots().map(slot => [slot, slots[slot] ?? null]));
    return buildModelOf({
      slots: all, filigreeLoadout: { weapon: [], artifact: [] }, externalEntries: [], tracked: new Set(tracked), unknownItems: [],
    }, deps);
  }

  const swap = (before: BuildModel, slot: string, candidate: Item) =>
    evaluateSwap(before, new TotalsCache(before, deps), slot, candidate, deps);

  it('is an upgrade when it raises a tracked affix and lowers none', () => {
    const before = model({
      Ring1: item('Old Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 5 }]),
    }, ['Constitution', 'Strength']);
    const outcome = swap(before, 'Ring1', item('New Ring', 'Ring1', [
      { name: 'Constitution', type: 'Enhancement', value: 6 }, { name: 'Strength', type: 'Insight', value: 3 },
    ]));

    expect(outcome.lowered).toEqual([]);
    expect(outcome.raised).toEqual([
      { name: 'Strength', before: 0, after: 3, checklist: false },
      { name: 'Constitution', before: 5, after: 6, checklist: false },
    ]);
    expect(outcome.after.snapshot.slots.get('Ring1')?.name).toBe('New Ring');
    expect(before.snapshot.slots.get('Ring1')?.name).toBe('Old Ring');
  });

  it('counts only what the build tracks: losing an untracked affix is no loss', () => {
    const before = model({
      Ring1: item('Old Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 5 }, { name: 'Wisdom', type: 'Enhancement', value: 7 }]),
    }, ['Constitution']);
    const outcome = swap(before, 'Ring1', item('New Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 6 }]));

    expect(outcome.lowered).toEqual([]);
    expect(outcome.raised.map(change => change.name)).toEqual(['Constitution']);
  });

  it('lists what a trade lowers', () => {
    const before = model({
      Ring1: item('Old Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 5 }]),
    }, ['Constitution', 'Strength']);
    const outcome = swap(before, 'Ring1', item('New Ring', 'Ring1', [{ name: 'Strength', type: 'Enhancement', value: 6 }]));

    expect(outcome.raised).toEqual([{ name: 'Strength', before: 0, after: 6, checklist: false }]);
    expect(outcome.lowered).toEqual([{ name: 'Constitution', before: 5, after: 0, checklist: false }]);
  });

  it('judges an affix by its total, so moving a value between bonus types is neither', () => {
    const before = model({
      Ring1: item('Old Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 5 }]),
      Ring2: item('Other Ring', 'Ring2', [{ name: 'Constitution', type: 'Insight', value: 2 }]),
    }, ['Constitution', 'Strength']);
    const outcome = swap(before, 'Ring2', item('New Ring', 'Ring2', [
      { name: 'Constitution', type: 'Quality', value: 2 }, { name: 'Strength', type: 'Enhancement', value: 4 },
    ]));

    expect(outcome.lowered).toEqual([]);
    expect(outcome.raised.map(change => change.name)).toEqual(['Strength']);
  });

  it('counts a set bonus the swap breaks', () => {
    const [setName, bonus] = setWithTwoPieceBonus(gearDb);
    const before = model({
      Ring1: item('Set Ring', 'Ring1', [], [setName]),
      Ring2: item('Other Set Ring', 'Ring2', [], [setName]),
    }, [bonus.name]);
    const outcome = swap(before, 'Ring2', item('Plain Ring', 'Ring2', []));

    expect(outcome.lowered.map(change => change.name)).toContain(bonus.name);
  });

  it('works out totals as affixTotal does, without the sources', () => {
    const affixSvc = TestBed.inject(AffixService);
    const built = model({
      Ring1: item('Ring', 'Ring1', [
        { name: 'Constitution', type: 'Enhancement', value: 5 }, { name: 'Strength', type: 'Insight', value: 3 },
        { name: 'Freedom of Movement', type: 'Bool', value: 1 },
      ]),
    }, []);
    for (const name of ['Constitution', 'Strength', 'Freedom of Movement', 'Dexterity']) {
      const full = affixTotal(built, affixSvc, deps.rules, name);
      expect(affixTotalValue(built, affixSvc, deps.rules, name)).toEqual({ checklist: full.checklist, total: full.total });
    }
  });

  it('works out each item\'s active affixes once with the cached affix service', () => {
    const affixSvc = TestBed.inject(AffixService);
    const spy = vi.spyOn(affixSvc, 'getActiveAffixes');
    const cached = withCachedActiveAffixes(affixSvc);
    const ring = item('Ring', 'Ring1', [{ name: 'Constitution', type: 'Enhancement', value: 5 }]);

    expect(cached.getActiveAffixes(ring)).toBe(cached.getActiveAffixes(ring));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(cached.getCanonicalName('Constitution')).toBe(affixSvc.getCanonicalName('Constitution'));
  });
});

/** A gear set from the game data whose two-piece bonus includes a numeric affix, and that affix. */
function setWithTwoPieceBonus(gearDb: GearDbService): [string, { name: string; type: string; value: number }] {
  for (const slot of gearDb.getSlots()) {
    for (const gear of gearDb.getGearBySlot(slot)) {
      for (const set of gear.getOwnSets()) {
        const bonus = gearDb.getSetBonus(set, 2).find(affix => affix.type !== 'Bool' && Number(affix.value) > 0);
        if (bonus && !gearDb.getSetBonus(set, 1).length) {
          return [set, { name: bonus.name, type: bonus.type, value: Number(bonus.value) }];
        }
      }
    }
  }
  throw new Error('No set with a two-piece bonus in the game data');
}
