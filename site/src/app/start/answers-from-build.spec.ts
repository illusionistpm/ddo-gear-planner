import { ExternalAffixEntry } from '../affixes/external-affix';
import { BuildState, answersFromBuild } from './answers-from-build';
import { NewBuildAnswers, PlanContext, emptyAnswers, planFromAnswers, withRoles } from './new-build-plan';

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

/** The build a set of answers makes, as the planner would hold it. */
function buildOf(answers: NewBuildAnswers, extra: Partial<BuildState> = {}): BuildState {
  const plan = planFromAnswers(answers, context);
  const externals: ExternalAffixEntry[] = plan.externals.map((external, i) => ({
    id: String(i), affixName: external.affixName, bonusType: external.bonusType,
    kind: external.value === null ? 'ignored' : 'value', value: external.value ?? 0, label: 'Trance'
  }));
  return {
    tracked: new Set(plan.tracked),
    banned: new Set(plan.banned),
    levelRange: plan.levelRange,
    showRaid: plan.showRaid,
    showRare: plan.showRare,
    hiddenPacks: plan.hiddenPacks,
    hiddenTypes: plan.hiddenTypes,
    externals,
    artifact: answers.artifact,
    ...extra
  };
}

/** What the answers are about, leaving out what only the setup's own state needs. */
const essentials = (answers: NewBuildAnswers) => ({ ...answers, visitedSteps: [], tranceDeadly: null });

describe('answersFromBuild', () => {
  const cases: Array<[string, NewBuildAnswers]> = [
    ['a melee build with a class trance, two-handers, heavy armor and Dust', {
      ...withRoles(emptyAnswers(), ['melee']), trance: 'class', tactics: ['Stunning'], weaponTypes: ['Great Swords', 'Mauls'],
      armorTypes: ['Heavy armor'], abilities: ['Strength', 'Dexterity'], damageBoosts: ['Dripping with Magma']
    }],
    ['a ranged trapper levelling, with raids hidden, a second weapon and some packs hidden', {
      ...withRoles(emptyAnswers(), ['ranged']), trapping: true, level: [12, 20], showRaid: false, offhandTypes: [],
      hiddenPacks: ['Demon Sands']
    }],
    ['a healer in docents with an orb, Ash and no trance', {
      ...withRoles(emptyAnswers(), ['healer']), armorTypes: ['Docents'], offhandTypes: ['Orbs'], schools: ['Necromancy']
    }],
    ['a melee caster with Fire and Healing', {
      ...withRoles(emptyAnswers(), ['melee', 'caster', 'healer']), spellpowers: ['Healing', 'Fire'], tactics: ['Stunning'],
      abilities: ['Strength', 'Wisdom', 'Charisma']
    }],
    ['a tank', { ...withRoles(emptyAnswers(), ['tank']), tactics: ['Stunning'], abilities: ['Strength'] }],
    ['a tank who also fights in melee, so tracks no threat reduction', {
      ...withRoles(emptyAnswers(), ['melee', 'tank']), abilities: ['Strength']
    }],
    ['a build with no role ticked', {
      ...withRoles(emptyAnswers(), []), abilities: ['Strength', 'Charisma'], spellpowers: ['Fire'], tactics: ['Stunning'],
      greenSteel: 'Ash', weaponTypes: ['Long Swords'], damageBoosts: ['Relentless Fury'], trance: 'universal'
    }]
  ];

  for (const [name, answers] of cases) {
    it(`reads back ${name}`, () => {
      expect(essentials(answersFromBuild(buildOf(answers), context))).toEqual(essentials(answers));
    });
  }

  it('keeps the trance\'s own value, and marks every step seen', () => {
    const answers = withRoles(emptyAnswers(), ['melee']);
    const build = buildOf(answers, {
      externals: [{ id: '1', affixName: 'Deadly', bonusType: 'Insight', kind: 'value', value: 21, label: 'My trance' }]
    });

    const read = answersFromBuild(build, context);

    expect(read.trance).toBe('universal');
    expect(read.tranceDeadly).toBe(21);
    expect(read.visitedSteps).toContain('summary');
  });

  it('reads the equipped minor artifact', () => {
    const build = buildOf(emptyAnswers(), { artifact: { name: 'The Hydra\'s Heart', slot: 'Trinket' } });

    expect(answersFromBuild(build, context).artifact).toEqual({ name: 'The Hydra\'s Heart', slot: 'Trinket' });
  });

  it('ticks no role for a build that tracks only part of a package', () => {
    const build = buildOf(emptyAnswers(), { tracked: new Set(['Constitution', 'Dodge', 'Melee Power']) });

    expect(answersFromBuild(build, context).roles).toEqual([]);
  });

  it('still ticks a role whose package has a goal banned', () => {
    const build = buildOf(withRoles(emptyAnswers(), ['melee']));
    const tracked = new Set(build.tracked);
    tracked.delete('Melee Power');

    expect(answersFromBuild({ ...build, tracked, banned: new Set(['Melee Power']) }, context).roles).toEqual(['melee']);
    expect(answersFromBuild({ ...build, tracked }, context).roles).toEqual([]);
  });
});
