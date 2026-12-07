import { DOCENT_TYPE, MELEE_WEAPON_TYPES, OFFHAND_TYPES, RANGED_WEAPON_TYPES } from '../gear/item-type-groups';
import {
  ATTRIBUTES, LEVELLING_RANGE, NewBuildAnswers, PlanContext, bannedFromAnswers, emptyAnswers, greenSteelChoices, planFromAnswers,
  tranceDeadlyFor, withRoles
} from './new-build-plan';

const context: PlanContext = {
  packages: new Map([
    ['Basic', ['Constitution', 'Dodge']],
    ['Melee', ['Melee Power', 'Deadly', 'Diversion']],
    ['Ranged', ['Ranged Power', 'Deadly']],
    ['Tank', ['Incite', 'Intimidate']],
    ['Caster', ['Spellcraft']],
    ['Trapping', ['Disable Device']]
  ]),
  spellpowerPackages: new Map([['Healing', ['Devotion']], ['Fire', ['Combustion']]]),
  maxLevel: 36,
  bestCompetenceDeadly: 12
};

const answers = (overrides: Partial<NewBuildAnswers> = {}): NewBuildAnswers => ({ ...emptyAnswers(), ...overrides });

describe('planFromAnswers', () => {
  it('gives a tank its package and asks what melee asks: melee weapons, tactics and a trance', () => {
    const tank = withRoles(answers(), ['tank']);
    const plan = planFromAnswers({ ...tank, tactics: ['Stunning'] }, context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge', 'Incite', 'Intimidate', 'Stunning', 'Legendary Dust']);
    expect(tank.trance).toBe('universal');
    for (const type of RANGED_WEAPON_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(true);
    }
    for (const type of MELEE_WEAPON_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(false);
    }
  });

  it("drops Melee's threat reduction when the build is a tank too: the tank's threat increase wins", () => {
    const plan = planFromAnswers(withRoles(answers(), ['melee', 'tank']), context);

    expect(plan.tracked).toContain('Incite');
    expect(plan.tracked).toContain('Melee Power');
    expect(plan.tracked).not.toContain('Diversion');
  });

  it('always tracks Basic, even with no role chosen, and filters nothing', () => {
    const plan = planFromAnswers(answers(), context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge']);
    expect(plan.hiddenTypes.size).toBe(0);
    expect(plan.externals).toEqual([]);
  });

  it('carries the gear sources: raid and rare items, and the packs hidden', () => {
    const plan = planFromAnswers(answers({ showRaid: false, showRare: false, hiddenPacks: ['Tomb of Annihilation'] }), context);

    expect(plan.showRaid).toBe(false);
    expect(plan.showRare).toBe(false);
    expect(Array.from(plan.hiddenPacks)).toEqual(['Tomb of Annihilation']);
    expect(planFromAnswers(answers(), context).showRaid).toBe(true);
    expect(planFromAnswers(answers(), context).hiddenPacks.size).toBe(0);
  });

  it('runs endgame from 30 to the cap', () => {
    expect(planFromAnswers(answers(), context).levelRange).toEqual([30, 36]);
    // New gear raises the cap; endgame still starts at 30.
    expect(planFromAnswers(answers(), { ...context, maxLevel: 37 }).levelRange).toEqual([30, 37]);
    expect(LEVELLING_RANGE).toEqual([1, 20]);
    expect(planFromAnswers(answers({ level: [12, 20] }), context).levelRange).toEqual([12, 20]);
  });

  it('gives a melee build its package, Dust and a universal trance, and hides ranged weapons', () => {
    const plan = planFromAnswers(withRoles(answers(), ['melee']), context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge', 'Melee Power', 'Deadly', 'Diversion', 'Legendary Dust']);
    expect(plan.externals).toEqual([{ affixName: 'Deadly', bonusType: 'Insight', value: 18 }]);
    for (const type of RANGED_WEAPON_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(true);
    }
    for (const type of MELEE_WEAPON_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(false);
    }
  });

  it('narrows a ranged build to the weapon types picked', () => {
    const plan = planFromAnswers({ ...withRoles(answers(), ['ranged']), weaponTypes: ['Long Bows'] }, context);

    // Roles bring no abilities: builds use too many to guess.
    expect(plan.tracked).not.toContain('Dexterity');
    expect(plan.hiddenTypes.has('Long Bows')).toBe(false);
    expect(plan.hiddenTypes.has('Short Bows')).toBe(true);
    expect(plan.hiddenTypes.has('Long Swords')).toBe(true);
  });

  it('never filters a caster\'s weapons, only the offhand picked', () => {
    const plan = planFromAnswers({ ...withRoles(answers(), ['caster']), offhandTypes: ['Orbs'], weaponTypes: ['Long Bows'] }, context);

    expect(plan.hiddenTypes.has('Long Swords')).toBe(false);
    expect(plan.hiddenTypes.has('Orbs')).toBe(false);
    expect(Array.from(plan.hiddenTypes).sort()).toEqual(OFFHAND_TYPES.filter(type => type !== 'Orbs').sort());
    expect(plan.externals).toEqual([]);
  });

  it('leaves the offhand alone for a build of two-handers only, whose off hand is empty anyway', () => {
    const plan = planFromAnswers({ ...withRoles(answers(), ['melee']), weaponTypes: ['Great Swords'], offhandTypes: ['Orbs'] }, context);

    for (const type of OFFHAND_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(false);
    }
  });

  it('hides every shield, orb and rune arm for a second weapon', () => {
    const plan = planFromAnswers({ ...withRoles(answers(), ['melee']), offhandTypes: [] }, context);

    for (const type of OFFHAND_TYPES) {
      expect(plan.hiddenTypes.has(type)).toBe(true);
    }
  });

  it('hides all armor but Docents for a Warforged, and Docents for anyone else', () => {
    const docent = planFromAnswers(answers({ armorTypes: [DOCENT_TYPE] }), context);
    expect(docent.hiddenTypes.has(DOCENT_TYPE)).toBe(false);
    expect(docent.hiddenTypes.has('Heavy armor')).toBe(true);

    const heavy = planFromAnswers(answers({ armorTypes: ['Heavy armor'] }), context);
    expect(heavy.hiddenTypes.has(DOCENT_TYPE)).toBe(true);
    expect(heavy.hiddenTypes.has('Heavy armor')).toBe(false);
  });

  it('tracks a caster\'s spell powers and schools, and a healer starts on Healing and Wisdom', () => {
    const healer = withRoles(answers(), ['healer']);
    const plan = planFromAnswers({ ...healer, schools: ['Necromancy'] }, context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge', 'Spellcraft', 'Devotion', 'Necromancy Focus', 'Legendary Ash']);
  });

  it('tracks the Green Steel effect, damage boosts and tactics picked', () => {
    const plan = planFromAnswers({
      ...withRoles(answers(), ['melee']),
      greenSteel: 'Dust',
      damageBoosts: ['Dripping with Magma'],
      tactics: ['Stunning']
    }, context);

    expect(plan.tracked).toEqual(expect.arrayContaining(['Legendary Dust', 'Dripping with Magma', 'Stunning']));
  });

  it('drops what belongs to another role', () => {
    const wasMelee = { ...withRoles(answers(), ['melee']), tactics: ['Stunning'], damageBoosts: ['Relentless Fury'] };
    const plan = planFromAnswers({ ...wasMelee, roles: ['caster'] }, context);

    expect(plan.tracked).not.toContain('Stunning');
    expect(plan.tracked).not.toContain('Relentless Fury');
    expect(plan.externals).toEqual([]);
  });

  it('marks the tactics as covered for any trance, and Insight Accuracy too for a class trance', () => {
    const universal = planFromAnswers({ ...withRoles(answers(), ['melee']), tactics: ['Stunning'] }, context);
    expect(universal.externals).toEqual([
      { affixName: 'Deadly', bonusType: 'Insight', value: 18 },
      { affixName: 'Stunning', bonusType: 'Insight', value: null }
    ]);

    const plan = planFromAnswers({
      ...withRoles(answers(), ['melee']), trance: 'class', tactics: ['Stunning', 'Vertigo']
    }, context);

    expect(plan.externals).toEqual([
      { affixName: 'Deadly', bonusType: 'Insight', value: 18 },
      { affixName: 'Accuracy', bonusType: 'Insight', value: null },
      { affixName: 'Stunning', bonusType: 'Insight', value: null },
      { affixName: 'Vertigo', bonusType: 'Insight', value: null }
    ]);
  });

  it('adds no trance entry for "none"', () => {
    expect(planFromAnswers({ ...withRoles(answers(), ['ranged']), trance: 'none' }, context).externals).toEqual([]);
  });
});

describe('new build choices', () => {
  it('never offers Constitution, which Basic tracks for everyone', () => {
    expect(ATTRIBUTES).not.toContain('Constitution');
  });

  it('offers Ash instead of Dust to casters', () => {
    expect(greenSteelChoices(['melee'])).toEqual(['Dust', 'Ooze', 'Vacuum']);
    expect(greenSteelChoices(['caster'])).toEqual(['Ash', 'Ooze', 'Vacuum']);
    expect(greenSteelChoices(['melee', 'caster'])).toEqual(['Dust', 'Ash', 'Ooze', 'Vacuum']);
  });

  it('estimates a trance\'s Insight Deadly as half again the best Competence Deadly, or 10 with none', () => {
    expect(tranceDeadlyFor(12)).toBe(18);
    expect(tranceDeadlyFor(0)).toBe(10);
  });

  it('starts melee and ranged on Dust, casters on Ash', () => {
    expect(withRoles(answers(), ['melee']).greenSteel).toBe('Dust');
    expect(withRoles(answers(), ['ranged']).greenSteel).toBe('Dust');
    expect(withRoles(answers(), ['caster']).greenSteel).toBe('Ash');
    expect(withRoles(answers(), ['healer']).greenSteel).toBe('Ash');
  });

  it('keeps the level, armor, trapping and a Green Steel effect still on offer on a change of role, and resets the rest', () => {
    const before = {
      ...withRoles(answers({ trapping: true, armorTypes: ['Light armor'], level: [10, 20], showRaid: false, hiddenPacks: ['Tomb of Annihilation'] }), ['melee']),
      greenSteel: 'Ooze', abilities: ['Strength', 'Charisma'], offhandTypes: ['Small shields']
    };
    const after = withRoles(before, ['ranged']);

    expect(after.trapping).toBe(true);
    expect(after.armorTypes).toEqual(['Light armor']);
    expect(after.level).toEqual([10, 20]);
    expect(after.showRaid).toBe(false);
    expect(after.hiddenPacks).toEqual(['Tomb of Annihilation']);
    // Still on offer, so the choice stays; abilities and the offhand are the player's, whatever the role.
    expect(after.greenSteel).toBe('Ooze');
    expect(after.abilities).toEqual(['Strength', 'Charisma']);
    expect(after.offhandTypes).toEqual(['Small shields']);
  });

  it('gives a build with no role ticked no package and every question: spell power, tactics, trance, any weapon', () => {
    const answers = {
      ...withRoles(emptyAnswers(), []), spellpowers: ['Fire'], schools: ['Evocation'], tactics: ['Stunning'],
      damageBoosts: ['Relentless Fury'], trance: 'universal' as const
    };
    const plan = planFromAnswers(answers, context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge', 'Combustion', 'Evocation Focus', 'Stunning', 'Relentless Fury']);
    expect(plan.hiddenTypes.size).toBe(0);
    expect(plan.externals.map(external => external.affixName)).toEqual(['Deadly', 'Stunning']);
    expect(withRoles(emptyAnswers(), []).greenSteel).toBeNull();
    expect(greenSteelChoices([])).toEqual(['Dust', 'Ash', 'Ooze', 'Vacuum']);

    const swords = planFromAnswers({ ...answers, weaponTypes: ['Long Swords'] }, context);
    expect(swords.hiddenTypes.has('Long Bows')).toBe(true);
    expect(swords.hiddenTypes.has('Long Swords')).toBe(false);
  });

  it('combines the roles a hybrid ticks: their packages, weapons and questions', () => {
    const hybrid = withRoles(withRoles(answers(), ['melee']), ['melee', 'caster']);
    const plan = planFromAnswers({ ...hybrid, spellpowers: ['Fire'], tactics: ['Stunning'] }, context);

    expect(plan.tracked).toEqual(['Constitution', 'Dodge', 'Melee Power', 'Deadly', 'Diversion', 'Spellcraft', 'Combustion', 'Stunning',
      'Legendary Dust']);
    expect(plan.hiddenTypes.has('Long Bows')).toBe(true);
    expect(plan.hiddenTypes.has('Long Swords')).toBe(false);
    expect(hybrid.trance).toBe('universal');

    const archerHealer = withRoles(answers(), ['ranged', 'healer']);
    expect(archerHealer.abilities).toEqual([]);
    expect(archerHealer.spellpowers).toEqual(['Healing']);
    for (const type of [...MELEE_WEAPON_TYPES, ...RANGED_WEAPON_TYPES]) {
      expect(planFromAnswers(withRoles(answers(), ['melee', 'ranged']), context).hiddenTypes.has(type)).toBe(false);
    }
  });

  it('takes back only what an unticked role brought, never the abilities picked', () => {
    const both = { ...withRoles(answers(), ['melee', 'healer']), abilities: ['Strength', 'Wisdom', 'Charisma'], tactics: ['Stunning'] };

    const healerOnly = withRoles(both, ['healer']);
    expect(healerOnly.abilities).toEqual(['Strength', 'Wisdom', 'Charisma']);
    expect(healerOnly.tactics).toEqual([]);
    expect(healerOnly.trance).toBe('none');
    expect(healerOnly.greenSteel).toBe('Ash');

    const meleeOnly = withRoles(both, ['melee']);
    expect(meleeOnly.spellpowers).toEqual([]);
    expect(meleeOnly.abilities).toEqual(['Strength', 'Wisdom', 'Charisma']);
  });

  it('drops a second weapon once no role uses weapons, and keeps any other offhand', () => {
    const twoWeapons = { ...withRoles(answers(), ['melee']), offhandTypes: [] };
    expect(withRoles(twoWeapons, ['caster']).offhandTypes).toBeNull();
    expect(withRoles(twoWeapons, ['melee', 'caster']).offhandTypes).toEqual([]);

    const orb = { ...withRoles(answers(), ['melee']), offhandTypes: ['Orbs'] };
    expect(withRoles(orb, ['caster']).offhandTypes).toEqual(['Orbs']);
  });
});

describe('bannedFromAnswers: the threat bans each role starts with', () => {
  const bans = (overrides: Partial<NewBuildAnswers>) => bannedFromAnswers(answers(overrides));

  it('bans the threat each damage role makes: Incite, Distant Incite, Mystic Incite', () => {
    expect(bans({ roles: ['melee'] })).toEqual(['Incite']);
    expect(bans({ roles: ['ranged'] })).toEqual(['Distant Incite']);
    expect(bans({ roles: ['caster'] })).toEqual(['Mystic Incite']);
    expect(bans({ roles: ['healer'] })).toEqual(['Mystic Incite']);
    expect(bans({ roles: ['melee', 'ranged', 'caster', 'healer'] })).toEqual(['Incite', 'Distant Incite', 'Mystic Incite']);
  });

  it('bans nothing with no role ticked: the player\'s own mix', () => {
    expect(bans({})).toEqual([]);
    expect(bans({ trapping: true })).toEqual([]);
  });

  it('bans Diversion for a tank, and no Incite', () => {
    expect(bans({ roles: ['tank'] })).toEqual(['Diversion']);
  });

  it('lets the tank rule win for a melee tank: Diversion banned, Incite not', () => {
    const melee = bans({ roles: ['melee', 'tank'] });

    expect(melee).toEqual(['Diversion']);
    expect(melee).not.toContain('Incite');
  });

  it('does the same for a ranged or casting tank, banning their own Diversion and never their Incite', () => {
    expect(bans({ roles: ['ranged', 'tank'] })).toEqual(['Diversion', 'Distant Diversion']);
    expect(bans({ roles: ['caster', 'tank'] })).toEqual(['Diversion', 'Mystic Diversion']);
    const hybrid = bans({ roles: ['melee', 'ranged', 'caster', 'tank'] });
    expect(hybrid).toEqual(['Diversion', 'Distant Diversion', 'Mystic Diversion']);
    expect(hybrid.some(affix => affix.endsWith('Incite'))).toBe(false);
  });

  it('puts the bans in the plan, never banning a goal the plan tracks', () => {
    expect(planFromAnswers(answers({ roles: ['melee'] }), context).banned).toEqual(['Incite']);
    // Melee tracks Diversion; a melee tank tracks the Tank bundle's Incite in its place, and bans Diversion.
    const meleeTank = planFromAnswers(answers({ roles: ['melee', 'tank'] }), context);
    expect(meleeTank.banned).toEqual(['Diversion']);
    expect(meleeTank.tracked).not.toContain('Diversion');
    // Tracking wins: an ability called Incite isn't real, but a plan's goal is never banned with it.
    const tracking = { ...context, packages: new Map([...context.packages, ['Melee', ['Melee Power', 'Incite']]]) };
    expect(planFromAnswers(answers({ roles: ['melee'] }), tracking).banned).toEqual([]);
  });
});

