import { TestBed } from '@angular/core/testing';

import { Affix } from '../affixes/affix';
import { FiligreeDbService } from '../gear/filigree-db.service';
import {
  filigreeSetBans, filigreeSetValue, FiligreeSetNeedLookup, GEAR_TYPE_FACTOR, makeFiligreeSetNeedLookup, PIECE_BONUS_FACTOR, rankFiligreeSets
} from './filigree-set-ranking';

const noGroups = (affixes: Affix[]) => affixes;
const affix = (name: string, value: number, type = 'Filigree') => new Affix({ name, type, value });

/** A filigree db of made-up sets: set -> tiers (threshold -> bonuses) and pieces (name -> own bonuses). */
function fakeDb(sets: Record<string, { tiers: Record<number, Affix[]>; pieces: Record<string, Affix[]> }>) {
  return {
    getSetNames: () => Object.keys(sets).sort(),
    getFiligreesInSet: (set: string) => Object.keys(sets[set].pieces),
    getAffixes: ({ name }: { name: string }) => Object.values(sets).find(set => name in set.pieces)!.pieces[name],
    getAllSetTiers: (set: string) => Object.entries(sets[set].tiers)
      .map(([threshold, affixes]) => ({ threshold: Number(threshold), eligible: true, affixes })),
  };
}

/** Tracks `affixes` at one point of worth per point of value, up to `best`, as filigree's own types stack. */
const tracking = (affixes: string[], best = 1000): FiligreeSetNeedLookup =>
  name => affixes.includes(name) ? { best, scale: 1, current: 0, summed: true } : null;

/** Bans by name, as EquippedService.bannedAffixesIn does without affix groups. */
const banning = (names: string[]) => (affixes: ReadonlyArray<Affix>) =>
  [...new Set(affixes.map(a => a.name).filter(name => names.includes(name)))];

describe('filigree set ranking', () => {
  it('weighs a set as worn without its banned pieces, as the scorer skips banned crafting options', () => {
    const db = fakeDb({
      Treachery: {
        tiers: { 2: [affix('Melee Power', 5, 'Filigree Set')] },
        pieces: {
          'Treachery: Threat Reduction': [affix('Melee Power', 9), affix('Diversion', 50)],
          'Treachery: Melee Power': [affix('Melee Power', 3)],
          'Treachery: Dexterity': [affix('Melee Power', 1)],
        },
      },
    });

    expect(filigreeSetValue('Treachery', db, noGroups, tracking(['Melee Power']))).toBe((5 + PIECE_BONUS_FACTOR * (9 + 3)) / 2);
    expect(filigreeSetValue('Treachery', db, noGroups, tracking(['Melee Power']), banning(['Diversion'])))
      .toBe((5 + PIECE_BONUS_FACTOR * (3 + 1)) / 2);
  });

  it('holds a set back when its bonuses give a banned affix, or every piece does; a banned piece alone only marks it', () => {
    const db = fakeDb({
      Bonus: { tiers: { 2: [affix('Diversion', 10, 'Filigree Set')] }, pieces: { 'Bonus: A': [affix('Wisdom', 1)] } },
      Piece: { tiers: { 2: [affix('Wisdom', 1, 'Filigree Set')] }, pieces: { 'Piece: A': [affix('Diversion', 50)], 'Piece: B': [affix('Wisdom', 1)] } },
      Every: { tiers: { 2: [affix('Wisdom', 1, 'Filigree Set')] }, pieces: { 'Every: A': [affix('Diversion', 50)] } },
      Clean: { tiers: { 2: [affix('Wisdom', 1, 'Filigree Set')] }, pieces: { 'Clean: A': [affix('Wisdom', 1)] } },
    });
    const bans = (set: string) => filigreeSetBans(set, db, banning(['Diversion']));

    expect(bans('Bonus')).toEqual({ bonuses: ['Diversion'], pieces: new Map(), heldBack: true });
    expect(bans('Piece')).toEqual({ bonuses: [], pieces: new Map([['Piece: A', ['Diversion']]]), heldBack: false });
    expect(bans('Every').heldBack).toBe(true);
    expect(bans('Clean')).toEqual({ bonuses: [], pieces: new Map(), heldBack: false });
  });

  it('counts the tiers reached and the best pieces to reach them, per slot, at the best place to stop', () => {
    const db = fakeDb({
      Lunar: {
        tiers: { 2: [affix('Wizardry', 100, 'Filigree Set')], 3: [affix('Spell Power', 20, 'Filigree Set')] },
        pieces: {
          'Lunar: Big': [affix('Spell Power', 6)],
          'Lunar: Small': [affix('Spell Power', 2)],
          'Lunar: Medium': [affix('Spell Power', 4)],
          'Lunar: Wisdom': [affix('Wisdom', 1)],
        },
      },
    });

    // 3 pieces: the set's 20 and its best three pieces (6 + 4 + 2, counting for less), over 3 slots;
    // 2 pieces give only 6 + 4 over 2. Wizardry and Wisdom aren't tracked.
    expect(filigreeSetValue('Lunar', db, noGroups, tracking(['Spell Power']))).toBeCloseTo((20 + PIECE_BONUS_FACTOR * 12) / 3);
  });

  it('fills only as many slots as the tier needs', () => {
    const db = fakeDb({
      Pair: {
        tiers: { 2: [affix('Spell Power', 10, 'Filigree Set')] },
        pieces: { 'Pair: A': [affix('Spell Power', 6)], 'Pair: B': [affix('Spell Power', 5)], 'Pair: C': [affix('Spell Power', 4)] },
      },
    });

    expect(filigreeSetValue('Pair', db, noGroups, tracking(['Spell Power']))).toBe((10 + PIECE_BONUS_FACTOR * (6 + 5)) / 2);
  });

  it('puts a small set that helps ahead of a big one that helps a little more in all', () => {
    const db = fakeDb({
      Big: { tiers: { 2: [], 3: [], 4: [], 5: [affix('Spell Power', 20, 'Filigree Set')] }, pieces: {} },
      Small: { tiers: { 2: [affix('Spell Power', 12, 'Filigree Set')] }, pieces: {} },
    });

    expect(rankFiligreeSets(db, noGroups, tracking(['Spell Power']))).toEqual(['Small', 'Big']);
  });

  it("ranks by the set's own bonuses over its pieces', which many sets share", () => {
    const db = fakeDb({
      Pieces: {
        tiers: { 2: [] },
        pieces: { 'Pieces: A': [affix('Spell Power', 10)], 'Pieces: B': [affix('Spell Power', 10)] },
      },
      Bonus: { tiers: { 2: [affix('Spell Power', 8, 'Filigree Set')] }, pieces: {} },
    });

    expect(rankFiligreeSets(db, noGroups, tracking(['Spell Power']))).toEqual(['Bonus', 'Pieces']);
  });

  it('counts an affix group toward each of its tracked members', () => {
    const db = fakeDb({ Avatar: { tiers: { 2: [affix('Universal Lore', 3, 'Filigree Set')] }, pieces: {} } });
    const lores = (affixes: Affix[]) => affixes.flatMap(given => given.name === 'Universal Lore'
      ? [given, ...['Force Lore', 'Physical Lore'].map(name => affix(name, given.value, given.type))]
      : [given]);
    const needFor: FiligreeSetNeedLookup = name => name === 'Force Lore' ? { best: 100, scale: 2, current: 0, summed: true }
      : name === 'Physical Lore' ? { best: 100, scale: 1, current: 0, summed: true } : null;

    // +3 to each lore the build tracks: 3 / 2 and 3 / 1, over 2 slots.
    expect(filigreeSetValue('Avatar', db, lores, needFor)).toBe((3 / 2 + 3) / 2);
  });

  it('counts a bonus only up to the most the build can reach of it', () => {
    const db = fakeDb({
      Lots: { tiers: { 2: [affix('Spell Power', 50, 'Filigree Set')] }, pieces: {} },
    });

    expect(filigreeSetValue('Lots', db, noGroups, tracking(['Spell Power'], 30))).toBe(30 / 2);
  });

  it("counts a bonus type that doesn't stack only for what it adds over the build's own", () => {
    const db = fakeDb({
      Gifts: {
        tiers: { 2: [] },
        pieces: { 'Gifts: Movement Speed': [affix('Speed', 30, 'Enhancement')], 'Gifts: Dodge': [affix('Dodge', 1)] },
      },
    });
    const speed = (current: number): FiligreeSetNeedLookup => name => name === 'Speed'
      ? { best: 30, scale: 1, current, summed: false } : null;

    expect(filigreeSetValue('Gifts', db, noGroups, speed(30))).toBe(0);
    // And less than a stacking one: gear and augments give it just as well.
    expect(filigreeSetValue('Gifts', db, noGroups, speed(10))).toBe(PIECE_BONUS_FACTOR * GEAR_TYPE_FACTOR * 20 / 2);
  });

  it('puts the sets worth most first, then the rest by name', () => {
    const db = fakeDb({
      Alpha: { tiers: { 2: [affix('Wisdom', 1, 'Filigree Set')] }, pieces: {} },
      Beta: { tiers: { 2: [affix('Spell Power', 5, 'Filigree Set')] }, pieces: {} },
      Gamma: { tiers: { 2: [affix('Spell Power', 9, 'Filigree Set')] }, pieces: {} },
      Delta: { tiers: { 2: [affix('Wisdom', 1, 'Filigree Set')] }, pieces: {} },
    });

    expect(rankFiligreeSets(db, noGroups, tracking(['Spell Power']))).toEqual(['Gamma', 'Beta', 'Alpha', 'Delta']);
    expect(rankFiligreeSets(db, noGroups, tracking([]))).toEqual(['Alpha', 'Beta', 'Delta', 'Gamma']);
  });

  it('orders the real sets by what they give: the most Universal Spell Power first', () => {
    TestBed.configureTestingModule({});
    const db = TestBed.inject(FiligreeDbService);
    const order = rankFiligreeSets(db, noGroups, tracking(['Universal Spell Power']));

    expect(order.length).toBe(db.getSetNames().length);
    // Coalesced Magic: +10 and +30 from the set over 5 slots. Lunar Magic: +20 over 4.
    expect(order[0]).toBe('Coalesced Magic');
    expect(order.indexOf('Coalesced Magic')).toBeLessThan(order.indexOf('Lunar Magic'));
    expect(order.indexOf('Lunar Magic')).toBeLessThan(order.indexOf('Bend Fate'));
  });

  describe('makeFiligreeSetNeedLookup', () => {
    const gearDb = {
      getBestValueForAffix: (name: string) => name === 'Spell Power' ? 200 : 0,
      getBestValueForAffixType: (name: string, type: string) =>
        name !== 'Spell Power' ? 0 : type === 'Filigree Set' ? 80 : type === 'Enhancement' ? 30 : 0,
      getMaxLevelFilter: () => 34,
      getAffixWeight: () => 4 as const,
      affixToBonusTypes: new Map([['Spell Power', new Map([['Enhancement', 30], ['Filigree', 60], ['Filigree Set', 80]])]]),
    };
    /** The build has 25 of every type: gear's Enhancement, and slotted filigree's. */
    const current = () => 25;

    it('weighs a tracked affix against the most gear can give of it, not filigree', () => {
      const needFor = makeFiligreeSetNeedLookup(gearDb, () => true, () => false, current);

      // Gear's 30 Enhancement, not filigree's 60 and 80, over a weight of 4; what the build has doesn't matter.
      expect(needFor('Spell Power', 'Filigree Set')).toEqual({ best: 80, scale: 30 / 4, current: 0, summed: true });
      expect(makeFiligreeSetNeedLookup(gearDb, () => true, () => false, () => 190)('Spell Power', 'Filigree Set')!.scale).toBe(30 / 4);
      // No source of this type, and an affix no gear gives.
      expect(needFor('Spell Power', 'Bogus')).toBeNull();
      expect(needFor('Wisdom', 'Filigree Set')).toBeNull();
    });

    it('weighs an affix only filigree gives against its whole best', () => {
      const filigreeOnly = { ...gearDb, affixToBonusTypes: new Map([['Spell Power', new Map([['Filigree Set', 80]])]]) };

      expect(makeFiligreeSetNeedLookup(filigreeOnly, () => true, () => false, current)('Spell Power', 'Filigree Set')!.scale).toBe(200 / 4);
    });

    it("takes what the build has of a type that doesn't stack, and nothing of one that adds up", () => {
      const needFor = makeFiligreeSetNeedLookup(gearDb, () => true, () => false, current);

      expect(needFor('Spell Power', 'Enhancement')).toEqual({ best: 30, scale: 30 / 4, current: 25, summed: false });
      expect(needFor('Spell Power', 'Filigree Set')!.current).toBe(0);
    });

    it('values a point of Melee or Ranged Power as the Strength that adds as much damage, 2 points', () => {
      const types = new Map<string, Map<string, number>>([
        ['Strength', new Map([['Enhancement', 15], ['Insight', 9], ['Filigree', 6]])],
        ['Melee Power', new Map([['Enhancement', 14], ['Filigree', 75]])],
      ]);
      const physical = {
        getBestValueForAffix: (name: string) => name === 'Strength' ? 30 : name === 'Melee Power' ? 89 : 0,
        getBestValueForAffixType: (name: string, type: string) => types.get(name)?.get(type) ?? 0,
        getMaxLevelFilter: () => 34,
        getAffixWeight: (name: string) => name === 'Strength' ? 4 : 1,
        affixToBonusTypes: types,
      };
      const tracks = (names: string[]) => (name: string) => names.includes(name);
      const needFor = makeFiligreeSetNeedLookup(physical, tracks(['Strength', 'Melee Power']), () => false, () => 0);

      // Strength: gear's 24 over its weight of 4. A point of Melee Power is worth two of those.
      expect(needFor('Strength', 'Filigree')!.scale).toBe(24 / 4);
      expect(needFor('Melee Power', 'Filigree')!.scale).toBe(24 / 4 / 2);
      // Without Strength to take the rate from, Melee Power is weighed as any other affix.
      const noStrength = { ...physical, getBestValueForAffix: (name: string) => name === 'Melee Power' ? 89 : 0 };
      expect(makeFiligreeSetNeedLookup(noStrength, tracks(['Melee Power']), () => false, () => 0)('Melee Power', 'Filigree')!.scale).toBe(14);
      // Nor for a tank: a build that tracks threat increase.
      expect(makeFiligreeSetNeedLookup(physical, tracks(['Strength', 'Melee Power', 'Incite']), () => false, () => 0)(
        'Melee Power', 'Filigree')!.scale).toBe(14);
    });

    it('leaves out what the build does not track, and bonus types it ignores', () => {
      expect(makeFiligreeSetNeedLookup(gearDb, () => false, () => false, current)('Spell Power', 'Filigree Set')).toBeNull();
      expect(makeFiligreeSetNeedLookup(gearDb, () => true, () => true, current)('Spell Power', 'Filigree Set')).toBeNull();
    });
  });
});
