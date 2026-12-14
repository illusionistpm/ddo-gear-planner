import { MELEE_WEAPONS, MELEE_WEAPON_TYPES, RANGED_WEAPONS, RANGED_WEAPON_TYPES, meleeTypesDealing } from './item-type-groups';

describe('item type groups', () => {
  // A melee weapon type the data gains and the damage table lacks would drop out of every damage chip.
  it('gives every melee weapon type one damage type', () => {
    const dealt = ['Slashing', 'Piercing', 'Bludgeoning'].flatMap(meleeTypesDealing);
    expect([...dealt].sort()).toEqual([...MELEE_WEAPON_TYPES].sort());
  });

  it('puts every weapon type in exactly one family of each of its group\'s facets', () => {
    for (const group of [MELEE_WEAPONS, RANGED_WEAPONS]) {
      for (const facet of group.facets) {
        expect([...facet.families.flatMap(family => family.types)].sort(), `${group.label} ${facet.label}`)
          .toEqual([...group.types].sort());
      }
    }
    expect(MELEE_WEAPONS.types).toBe(MELEE_WEAPON_TYPES);
    expect(RANGED_WEAPONS.types).toBe(RANGED_WEAPON_TYPES);
  });

  it('sorts morningstars and handwraps as bludgeoning, and picks as piercing', () => {
    expect(meleeTypesDealing('Bludgeoning')).toEqual(expect.arrayContaining(['Morningstars', 'Handwraps', 'Quarterstaffs']));
    expect(meleeTypesDealing('Piercing')).toEqual(expect.arrayContaining(['Heavy Picks', 'Light Picks', 'Rapiers']));
  });
});
