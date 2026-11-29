import { ExternalAffixEntry } from '../affixes/external-affix';
import { BuildState, answersFromBuild } from './answers-from-build';
import { NewBuildAnswers, PlanContext, emptyAnswers, planFromAnswers, withRole } from './new-build-plan';

const context: PlanContext = {
  packages: new Map([
    ['Basic', ['Constitution', 'Dodge']],
    ['Melee', ['Melee Power', 'Deadly']],
    ['Ranged', ['Ranged Power', 'Deadly']],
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
    levelRange: plan.levelRange,
    showRaid: plan.showRaid,
    showRare: plan.showRare,
    hiddenPacks: plan.hiddenPacks,
    hiddenTypes: plan.hiddenTypes,
    externals,
    artifact: answers.artifact,
    hasFocus: plan.tracked.some(affix => !context.packages.get('Basic')!.includes(affix)),
    ...extra
  };
}

/** What the answers are about, leaving out what only the setup's own state needs. */
const essentials = (answers: NewBuildAnswers) => ({ ...answers, visitedSteps: [], tranceDeadly: null });

describe('answersFromBuild', () => {
  const cases: Array<[string, NewBuildAnswers]> = [
    ['a melee build with a class trance, two-handers, heavy armor and Dust', {
      ...withRole(emptyAnswers(), 'melee'), trance: 'class', tactics: ['Stunning'], weaponTypes: ['Great Swords', 'Mauls'],
      armorTypes: ['Heavy armor'], abilities: ['Strength', 'Dexterity'], damageBoosts: ['Dripping with Magma']
    }],
    ['a ranged trapper levelling, with raids hidden, a second weapon and some packs hidden', {
      ...withRole(emptyAnswers(), 'ranged'), trapping: true, level: [12, 20], showRaid: false, offhandTypes: [],
      hiddenPacks: ['Demon Sands']
    }],
    ['a healer in docents with an orb, Ash and no trance', {
      ...withRole(emptyAnswers(), 'caster', true), armorTypes: ['Docents'], offhandTypes: ['Orbs'], schools: ['Necromancy']
    }],
    ['a hybrid, as "something else"', {
      ...withRole(emptyAnswers(), 'other'), abilities: ['Strength', 'Charisma'], spellpowers: ['Fire'], tactics: ['Stunning'],
      greenSteel: 'Ash', weaponTypes: ['Long Swords'], damageBoosts: ['Relentless Fury'], trance: 'universal'
    }]
  ];

  for (const [name, answers] of cases) {
    it(`reads back ${name}`, () => {
      expect(essentials(answersFromBuild(buildOf(answers), context))).toEqual(essentials(answers));
    });
  }

  it('keeps the trance\'s own value, and marks every step seen', () => {
    const answers = withRole(emptyAnswers(), 'melee');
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

  it('reads a build that tracks only part of a package as "something else"', () => {
    const build = buildOf(emptyAnswers(), { tracked: new Set(['Constitution', 'Dodge', 'Melee Power']), hasFocus: true });

    expect(answersFromBuild(build, context).role).toBe('other');
  });

  it('gives no role to a build with nothing beyond Basic, for the setup to ask', () => {
    expect(answersFromBuild(buildOf(emptyAnswers()), context).role).toBeNull();
  });
});
