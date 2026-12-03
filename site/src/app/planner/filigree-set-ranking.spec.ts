import { TestBed } from '@angular/core/testing';

import { Affix } from '../affixes/affix';
import { FiligreeDbService } from '../gear/filigree-db.service';
import {
  filigreeSetValue, FiligreeSetNeedLookup, makeFiligreeSetNeedLookup, rankFiligreeSets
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

describe('filigree set ranking', () => {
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

    // 3 pieces: the set's 20 and its best three pieces (6 + 4 + 2), over 3 slots; 2 pieces give
    // only 6 + 4 over 2. Wizardry and Wisdom aren't tracked.
    expect(filigreeSetValue('Lunar', db, noGroups, tracking(['Spell Power']))).toBeCloseTo(32 / 3);
  });

  it('fills only as many slots as the tier needs', () => {
    const db = fakeDb({
      Pair: {
        tiers: { 2: [affix('Spell Power', 10, 'Filigree Set')] },
        pieces: { 'Pair: A': [affix('Spell Power', 6)], 'Pair: B': [affix('Spell Power', 5)], 'Pair: C': [affix('Spell Power', 4)] },
      },
    });

    expect(filigreeSetValue('Pair', db, noGroups, tracking(['Spell Power']))).toBe((10 + 6 + 5) / 2);
  });

  it('puts a small set that helps ahead of a big one that helps a little more in all', () => {
    const db = fakeDb({
      Big: { tiers: { 2: [], 3: [], 4: [], 5: [affix('Spell Power', 20, 'Filigree Set')] }, pieces: {} },
      Small: { tiers: { 2: [affix('Spell Power', 12, 'Filigree Set')] }, pieces: {} },
    });

    expect(rankFiligreeSets(db, noGroups, tracking(['Spell Power']))).toEqual(['Small', 'Big']);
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
    expect(filigreeSetValue('Gifts', db, noGroups, speed(10))).toBe(20 / 2);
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
    // Coalesced Magic: +10 and +30 from the set, +6 from a piece, over 5 slots. Lunar Magic: +20 and +6 over 4.
    expect(order[0]).toBe('Coalesced Magic');
    expect(order.indexOf('Coalesced Magic')).toBeLessThan(order.indexOf('Lunar Magic'));
    expect(order.indexOf('Lunar Magic')).toBeLessThan(order.indexOf('Bend Fate'));
  });

  describe('makeFiligreeSetNeedLookup', () => {
    const gearDb = {
      getBestValueForAffix: (name: string) => name === 'Spell Power' ? 200 : 0,
      getBestValueForAffixType: (name: string, type: string) =>
        name !== 'Spell Power' ? 0 : type === 'Filigree Set' ? 80 : type === 'Enhancement' ? 30 : 0,
      getAffixWeight: () => 4 as const,
    };
    const current = () => 25;

    it('weighs a tracked affix as the suggestion scorer does, per bonus type', () => {
      const needFor = makeFiligreeSetNeedLookup(gearDb, () => true, () => false, current);

      expect(needFor('Spell Power', 'Filigree Set')).toEqual({ best: 80, scale: 50, current: 0, summed: true });
      // No source of this type, and an affix no gear gives.
      expect(needFor('Spell Power', 'Filigree')).toBeNull();
      expect(needFor('Wisdom', 'Filigree Set')).toBeNull();
    });

    it("takes what the build has of a type that doesn't stack, and nothing of one that adds up", () => {
      const needFor = makeFiligreeSetNeedLookup(gearDb, () => true, () => false, current);

      expect(needFor('Spell Power', 'Enhancement')).toEqual({ best: 30, scale: 50, current: 25, summed: false });
      expect(needFor('Spell Power', 'Filigree Set')!.current).toBe(0);
    });

    it('leaves out what the build does not track, and bonus types it ignores', () => {
      expect(makeFiligreeSetNeedLookup(gearDb, () => false, () => false, current)('Spell Power', 'Filigree Set')).toBeNull();
      expect(makeFiligreeSetNeedLookup(gearDb, () => true, () => true, current)('Spell Power', 'Filigree Set')).toBeNull();
    });
  });
});
