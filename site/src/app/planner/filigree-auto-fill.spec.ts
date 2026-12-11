import { FiligreeChoice, FiligreeHost } from '../gear/filigree';
import { describeFiligreeFill, FiligreeFillInputs, planFiligreeFill } from './filigree-auto-fill';

const choice = (name: string): FiligreeChoice => ({ name, rare: false });

/**
 * Dread: five pieces worth 5 down to 1, tiers at 2, 3 and 5. Other: two pieces, a tier at 2.
 * "Raid: Both" counts toward Dread and Other.
 */
function inputs(weapon: string[], artifact: string[], threshold: number,
    capacity: Partial<Record<FiligreeHost, number>> = {}): FiligreeFillInputs {
  const sets: Record<string, string[]> = {
    Dread: ['Dread: A', 'Dread: B', 'Dread: C', 'Dread: D', 'Dread: E'],
    Other: ['Other: A', 'Other: B', 'Raid: Both'],
    Lone: ['Lone: A'],
  };
  const worth: Record<string, number> = {
    'Dread: A': 5, 'Dread: B': 4, 'Dread: C': 3, 'Dread: D': 2, 'Dread: E': 1,
    'Other: A': 2, 'Other: B': 1, 'Lone: A': 0.5, 'Raid: Both': 6,
  };
  sets['Dread'].push('Raid: Both');
  const setsOf = (name: string) => Object.keys(sets).filter(set => sets[set].includes(name));
  const hosts = {
    weapon: { choices: weapon.map(choice), capacity: capacity.weapon ?? 3 },
    artifact: { choices: artifact.map(choice), capacity: capacity.artifact ?? 2 },
  };
  const setPieces = new Map<string, number>();
  for (const host of ['weapon', 'artifact'] as const) {
    for (const held of hosts[host].choices.slice(0, hosts[host].capacity)) {
      for (const set of setsOf(held.name)) {
        setPieces.set(set, (setPieces.get(set) ?? 0) + 1);
      }
    }
  }
  return {
    set: 'Dread', threshold, hosts, pieces: sets['Dread'],
    worth: ({ name }) => worth[name] ?? 0,
    setsOf, setPieces,
    thresholdsOf: set => set === 'Dread' ? [2, 3, 5] : set === 'Other' ? [2] : [1],
  };
}

const changes = (input: FiligreeFillInputs) => {
  const plan = planFiligreeFill(input);
  if (plan.kind !== 'fill') {
    throw new Error(`no fill: ${plan.kind}`);
  }
  return plan.changes.map(change => `${change.host} ${change.index}: ${change.from?.name ?? '-'} > ${change.to.name}`);
};

describe('planFiligreeFill', () => {
  it('puts the best piece in both hosts: one copy in each counts its own bonuses', () => {
    expect(changes(inputs([], [], 2))).toEqual([
      'weapon 0: - > Raid: Both',
      'artifact 0: - > Raid: Both',
    ]);
  });

  it('slots rare copies when asked, picking the pieces by what a rare copy gives', () => {
    // A rare Dread: E outdoes every other piece, though its normal copy is the least.
    const rare = { ...inputs([], [], 2), rare: true,
      worth: ({ name, rare: isRare }: FiligreeChoice) => isRare && name === 'Dread: E' ? 10 : 1 };
    const plan = planFiligreeFill(rare);

    expect(plan.kind === 'fill' && plan.changes.map(change => change.to)).toEqual([
      { name: 'Dread: E', rare: true },
      { name: 'Dread: E', rare: true },
    ]);
    expect(changes(inputs([], [], 2))).toEqual(['weapon 0: - > Raid: Both', 'artifact 0: - > Raid: Both']);
  });

  it('fills empty slots with the best pieces each host lacks, by worth across hosts', () => {
    // The artifact lacks Raid: Both (6), then Dread: A (5) goes in both, ahead of Dread: B (4).
    expect(changes(inputs(['Raid: Both'], [], 4))).toEqual([
      'weapon 1: - > Dread: A',
      'artifact 0: - > Raid: Both',
      'artifact 1: - > Dread: A',
    ]);
  });

  it('says a tier already reached is reached, and one past every open slot is out of reach', () => {
    expect(planFiligreeFill(inputs(['Dread: A', 'Dread: B'], [], 2))).toEqual({ kind: 'reached' });
    expect(planFiligreeFill(inputs([], [], 5, { weapon: 2, artifact: 2 }))).toEqual({ kind: 'out-of-reach', open: 4 });
  });

  it('makes way with filigrees of other sets that keep their tiers, the least worth first', () => {
    // Weapon full, and every piece holds a tier: Lone: A, worth least, goes first; then one of
    // Other's, after which the other costs nothing more.
    expect(changes(inputs(['Other: A', 'Other: B', 'Lone: A'], [], 3, { weapon: 3, artifact: 0 }))).toEqual([
      'weapon 0: Other: A > Raid: Both',
      'weapon 1: Other: B > Dread: A',
      'weapon 2: Lone: A > Dread: B',
    ]);
  });

  it('prefers a filigree whose set keeps its tier, and names a tier another set loses', () => {
    const input = inputs(['Other: A', 'Other: B', 'Lone: A', 'Dread: A'], [], 2, { weapon: 4, artifact: 0 });
    // Dread has 1 and needs 1 more. Each candidate costs a tier; Lone: A is worth least.
    const plan = planFiligreeFill(input);
    expect(plan.kind === 'fill' && plan.breaks).toEqual([{ set: 'Lone', from: 1, to: 0 }]);
    expect(changes(input)).toEqual(['weapon 2: Lone: A > Raid: Both']);
  });

  it("never replaces the set's own pieces, and takes a second copy only once a host has every piece", () => {
    const all = ['Dread: A', 'Dread: B', 'Dread: C', 'Dread: D', 'Dread: E', 'Raid: Both'];
    expect(changes(inputs(all, [], 7, { weapon: 7, artifact: 0 }))).toEqual(['weapon 6: - > Raid: Both']);
  });
});

describe('describeFiligreeFill', () => {
  it('says which slots it fills and what it replaces', () => {
    expect(describeFiligreeFill(planFiligreeFill(inputs([], [], 3)))).toBe('Fills 2 empty weapon slots and 1 artifact slot');
    expect(describeFiligreeFill(planFiligreeFill(inputs(['Other: A', 'Other: B', 'Lone: A', 'Dread: A'], [], 2,
      { weapon: 4, artifact: 0 })))).toBe('Replaces Lone: A; Lone drops to no bonus');
    expect(describeFiligreeFill({ kind: 'out-of-reach', open: 4 })).toBe('Needs more than the 4 open slots');
  });
});
