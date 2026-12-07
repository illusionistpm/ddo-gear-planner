import { DAMAGE_BOOSTS } from '../affixes/affix-packages.service';
import { isPackageTracked } from '../affixes/opposite-goals';
import { ExternalAffixEntry } from '../affixes/external-affix';
import { ALL_WEAPON_TYPES, ARMOR_TYPES, OFFHAND_TYPES } from '../gear/item-type-groups';
import {
  ATTRIBUTES, BuildRole, NewBuildAnswers, PlanContext, SPELL_SCHOOLS, TACTICS, casts, defaultWeapons, emptyAnswers, fights,
  greenSteelAffix, usesTactics,
  greenSteelChoices, levelRangeOf
} from './new-build-plan';

/** What a build already says, for the setup to start from when it edits one. */
export interface BuildState {
  /** The tracked goals, as EquippedService holds them (families expanded). */
  tracked: ReadonlySet<string>;
  /** The banned affixes. */
  banned: ReadonlySet<string>;
  levelRange: [number, number];
  showRaid: boolean;
  showRare: boolean;
  hiddenPacks: ReadonlySet<string>;
  hiddenTypes: ReadonlySet<string>;
  externals: ReadonlyArray<ExternalAffixEntry>;
  /** The minor artifact equipped, if any. */
  artifact: { name: string; slot: string } | null;
}

/** The steps a build being edited has, in effect, been through: all of them. */
const ALL_STEPS = ['role', 'sources', 'weapons', 'armor', 'stats', 'trance', 'extras', 'artifact', 'summary'];

/**
 * The setup's answers for a build as it stands: what it would have to have answered to get
 * here, as near as the answers can say. What they can't say (a goal added by hand, a package
 * only partly tracked) is left to extraGoals, which an edit keeps.
 */
export function answersFromBuild(build: BuildState, context: PlanContext): NewBuildAnswers {
  const has = (affixes: Iterable<string> | undefined) => isPackageTracked(affixes, build.tracked, build.banned);
  // Each package fully tracked is a role ticked; a caster tracking Healing spell power is a
  // healer (and a caster too, with other spell power). No package fits: no role ticked, the
  // player's own mix, where every question is open.
  const healing = has(context.spellpowerPackages.get('Healing'));
  const otherPowers = Array.from(context.spellpowerPackages.keys())
    .some(power => power !== 'Healing' && has(context.spellpowerPackages.get(power)));
  const caster = has(context.packages.get('Caster'));
  const roles: BuildRole[] = [];
  if (has(context.packages.get('Melee'))) {
    roles.push('melee');
  }
  if (has(context.packages.get('Ranged'))) {
    roles.push('ranged');
  }
  if (caster && (!healing || otherPowers)) {
    roles.push('caster');
  }
  if (caster && healing) {
    roles.push('healer');
  }
  if (has(context.packages.get('Tank'))) {
    roles.push('tank');
  }

  const answers = emptyAnswers();
  answers.roles = roles;
  answers.trapping = has(context.packages.get('Trapping'));
  const endgame = levelRangeOf({ ...answers, level: 'endgame' }, context.maxLevel);
  answers.level = build.levelRange[0] === endgame[0] && build.levelRange[1] === endgame[1] ? 'endgame' : [...build.levelRange];
  answers.showRaid = build.showRaid;
  answers.showRare = build.showRare;
  answers.hiddenPacks = Array.from(build.hiddenPacks);

  const shown = (types: ReadonlyArray<string>) => types.filter(type => !build.hiddenTypes.has(type));
  if (fights(roles)) {
    const roleWeapons = defaultWeapons(roles) ?? ALL_WEAPON_TYPES;
    const allowed = shown(ALL_WEAPON_TYPES);
    const isRoleDefault = allowed.length === roleWeapons.length && roleWeapons.every(type => allowed.includes(type));
    answers.weaponTypes = isRoleDefault ? null : allowed;
  }
  const offhands = shown(OFFHAND_TYPES);
  answers.offhandTypes = offhands.length === OFFHAND_TYPES.length ? null : offhands;
  const armor = shown(ARMOR_TYPES);
  answers.armorTypes = armor.length === ARMOR_TYPES.length ? null : armor;

  answers.abilities = ATTRIBUTES.filter(ability => build.tracked.has(ability));
  if (casts(roles)) {
    answers.spellpowers = Array.from(context.spellpowerPackages.keys())
      .filter(power => has(context.spellpowerPackages.get(power)));
    answers.schools = SPELL_SCHOOLS.filter(school => build.tracked.has(`${school} Focus`));
  }
  if (usesTactics(roles)) {
    answers.tactics = TACTICS.filter(tactic => build.tracked.has(tactic));
  }
  if (fights(roles)) {
    answers.damageBoosts = DAMAGE_BOOSTS.filter(boost => build.tracked.has(boost));
  }
  const elements = greenSteelChoices([]);
  answers.greenSteel = elements.find(element => build.tracked.has(greenSteelAffix(element))) ?? null;

  // A trance is an Insight Deadly from outside gear, whatever it was called; a class trance
  // also covers Insight Accuracy.
  const deadly = build.externals.find(entry => entry.affixName === 'Deadly' && entry.bonusType === 'Insight' && entry.kind === 'value');
  if (fights(roles) && deadly) {
    const accuracy = build.externals.some(entry => entry.affixName === 'Accuracy' && entry.bonusType === 'Insight');
    answers.trance = accuracy ? 'class' : 'universal';
    answers.tranceDeadly = deadly.value;
  } else {
    answers.trance = 'none';
  }

  answers.artifact = build.artifact;
  answers.visitedSteps = [...ALL_STEPS];
  return answers;
}
