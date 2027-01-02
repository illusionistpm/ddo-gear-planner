import { withoutYieldedGoals } from '../affixes/opposite-goals';
import {
  ALL_WEAPON_TYPES, ARMOR_TYPES, MELEE_WEAPON_TYPES, OFFHAND_TYPES, RANGED_WEAPON_TYPES, TWO_HANDED_WEAPON_TYPES
} from '../gear/item-type-groups';

/**
 * The guided setup's answers, and the build they make. Pure: the start page
 * applies a plan to the planner's services, and the specs check it here.
 */

/**
 * What a build does. A build can tick several (a hybrid), each adding its package and its
 * questions; a healer is a caster with Healing spell power. None ticked is the player's own mix:
 * no role package, and every later question open. A tank holds aggro in melee, so it asks what
 * melee asks; ticked with melee, its threat increase wins over Melee's threat reduction.
 */
export type BuildRole = 'melee' | 'ranged' | 'caster' | 'healer' | 'tank';
export const BUILD_ROLES: ReadonlyArray<BuildRole> = ['melee', 'ranged', 'caster', 'healer', 'tank'];

type Roles = ReadonlyArray<BuildRole>;
/** Melee, or a tank, which fights in melee. */
export const fightsInMelee = (roles: Roles) => roles.includes('melee') || roles.includes('tank');
const ticksMartial = (roles: Roles) => fightsInMelee(roles) || roles.includes('ranged');
const ticksCasting = (roles: Roles) => roles.includes('caster') || roles.includes('healer');

/** Whether the setup asks about weapons, trance and damage boosts: a melee or ranged role, or none ticked. */
export function fights(roles: Roles): boolean {
  return roles.length === 0 || ticksMartial(roles);
}

/** Whether it asks about spell power and schools: a caster or healer, or none ticked. */
export function casts(roles: Roles): boolean {
  return roles.length === 0 || ticksCasting(roles);
}

/** Whether it asks about tactics: melee or tank, or none ticked. */
export function usesTactics(roles: Roles): boolean {
  return roles.length === 0 || fightsInMelee(roles);
}
/**
 * A battle trance: 'universal' (from a universal enhancement tree: Insight Deadly and tactics DCs)
 * or 'class' (from a class tree: those and Insight Accuracy).
 */
export type TranceChoice = 'none' | 'universal' | 'class';

export interface NewBuildAnswers {
  roles: BuildRole[];
  trapping: boolean;
  /** 'endgame' is the last levels before the cap; a range is the player's own. */
  level: 'endgame' | [number, number];
  /** Whether gear from raids, and rare gear, is shown. */
  showRaid: boolean;
  showRare: boolean;
  /** Packs whose gear is hidden, as the item filter keys them; [] shows every pack. */
  hiddenPacks: string[];
  /** Weapon types allowed; null keeps the role's default (every melee, or every ranged and thrown, type). */
  weaponTypes: string[] | null;
  /** Offhand types allowed; null allows them all. [] is "a second weapon": no shields, orbs or rune arms. */
  offhandTypes: string[] | null;
  /** Armor types allowed, Docents included; null allows them all. */
  armorTypes: string[] | null;
  /** The ability scores the build wants. Constitution isn't among the choices: Basic tracks it. */
  abilities: string[];
  spellpowers: string[];
  schools: string[];
  tactics: string[];
  trance: TranceChoice;
  /** The trance's Insight Deadly as the build already had it (editing a build); null to estimate it. */
  tranceDeadly: number | null;
  /** The setup's steps the player has been to, so the step dots can show them. */
  visitedSteps: string[];
  /** A Legendary Green Steel effect, by its element ("Dust"), or null for none. */
  greenSteel: string | null;
  /** Opt-in procs (DAMAGE_BOOSTS), for melee and ranged. */
  damageBoosts: string[];
  /** The minor artifact chosen, to equip again after a reload; null to decide in the planner. */
  artifact: { name: string; slot: string } | null;
  /**
   * The character whose worn gear the build starts from (the Trove import's), or null for
   * none. Optional, as a tab's answers from before it have none.
   */
  startingGear?: { name: string; account?: string; server?: string } | null;
  /** Editing a build: its own gear taken off, for Empty in the Starting gear list. */
  emptyGear?: boolean;
}

export const ATTRIBUTES = ['Strength', 'Dexterity', 'Intelligence', 'Wisdom', 'Charisma'];
export const SPELL_SCHOOLS = ['Evocation', 'Transmutation', 'Abjuration', 'Conjuration', 'Enchantment', 'Illusion', 'Necromancy'];
export const TACTICS = ['Stunning', 'Sundering', 'Vertigo'];

/** The Legendary Green Steel effects endgame builds usually pick from: Dust for weapon users, Ash for casters. */
export function greenSteelChoices(roles: Roles): string[] {
  const martial = ticksMartial(roles);
  const casting = ticksCasting(roles);
  return martial === casting ? ['Dust', 'Ash', 'Ooze', 'Vacuum'] : martial ? ['Dust', 'Ooze', 'Vacuum'] : ['Ash', 'Ooze', 'Vacuum'];
}

export const greenSteelAffix = (element: string) => `Legendary ${element}`;

/**
 * Where "endgame" starts. Its top is the cap, the highest item level in the data, so new
 * gear moves it; the bottom stays here.
 */
export const ENDGAME_MIN_LEVEL = 30;
/** Where a levelling range starts when first chosen. */
export const LEVELLING_RANGE: [number, number] = [1, 20];

export const TRANCE_LABEL = 'Trance';
/** What the Melee and Ranged packages have always assumed for a trance, when the level gives nothing better. */
const FALLBACK_TRANCE_DEADLY = 10;

/**
 * A trance's Insight Deadly, estimated: half again the best Competence Deadly on gear. A trance
 * almost always beats what gear gives, so the exact value hardly matters.
 */
export function tranceDeadlyFor(bestCompetenceDeadly: number): number {
  return bestCompetenceDeadly > 0 ? Math.round(bestCompetenceDeadly * 1.5) : FALLBACK_TRANCE_DEADLY;
}

/** The Green Steel effect roles start on: Dust with a melee or ranged role, else Ash for a caster. */
export function defaultGreenSteel(roles: Roles): string | null {
  return ticksMartial(roles) ? 'Dust' : ticksCasting(roles) ? 'Ash' : null;
}

export function emptyAnswers(): NewBuildAnswers {
  return {
    roles: [],
    trapping: false,
    level: 'endgame',
    showRaid: true,
    showRare: true,
    hiddenPacks: [],
    weaponTypes: null,
    offhandTypes: null,
    armorTypes: null,
    abilities: [],
    spellpowers: [],
    schools: [],
    tactics: [],
    trance: 'none',
    tranceDeadly: null,
    visitedSteps: [],
    greenSteel: null,
    damageBoosts: [],
    artifact: null,
    startingGear: null
  };
}

/**
 * Answers for a new set of roles. A role ticked brings its defaults (Healing spell power, a
 * trance, a Green Steel effect); one unticked takes back what only it brought, and the questions
 * no role asks any more are cleared. Abilities are the player's own: builds use too many to
 * guess. Weapon types start over, since which weapons there are to pick follows the roles; the
 * offhand chosen stays, unless it was a second weapon and no role uses weapons any more. The
 * rest (levels, gear sources, armor, trapping) stays.
 */
export function withRoles(answers: NewBuildAnswers, roles: ReadonlyArray<BuildRole>): NewBuildAnswers {
  const next = BUILD_ROLES.filter(role => roles.includes(role));
  const added = next.filter(role => !answers.roles.includes(role));
  const removed = answers.roles.filter(role => !next.includes(role));
  let spellpowers = casts(next) ? answers.spellpowers : [];
  if (added.includes('healer') && !spellpowers.includes('Healing')) {
    spellpowers = [...spellpowers, 'Healing'];
  }
  if (removed.includes('healer')) {
    spellpowers = spellpowers.filter(power => power !== 'Healing');
  }

  // An effect still on offer stays (None included, unless a role was just ticked); else the new default.
  const kept = answers.greenSteel === null ? !added.length : greenSteelChoices(next).includes(answers.greenSteel);
  const greenSteel = kept ? answers.greenSteel : defaultGreenSteel(next);

  const trance: TranceChoice = !fights(next) ? 'none'
    : answers.trance === 'none' && ticksMartial(next) && !ticksMartial(answers.roles) ? 'universal' : answers.trance;

  return {
    ...answers,
    roles: next,
    weaponTypes: null,
    offhandTypes: answers.offhandTypes?.length === 0 && !fights(next) ? null : answers.offhandTypes,
    spellpowers,
    schools: casts(next) ? answers.schools : [],
    tactics: usesTactics(next) ? answers.tactics : [],
    trance,
    greenSteel,
    damageBoosts: fights(next) ? answers.damageBoosts : []
  };
}

export interface PlanContext {
  packages: ReadonlyMap<string, ReadonlyArray<string>>;
  spellpowerPackages: ReadonlyMap<string, ReadonlyArray<string>>;
  /** The highest item level in the data: the cap. */
  maxLevel: number;
  /** The best Competence Deadly an item gives at the build's levels, for the trance's estimate. */
  bestCompetenceDeadly: number;
}

export interface PlannedExternal {
  affixName: string;
  bonusType: string;
  /** null: covered elsewhere - the scorer stops chasing this bonus type. */
  value: number | null;
}

export interface NewBuildPlan {
  tracked: string[];
  /** Affixes banned from the suggestions: the roles' threat defaults (bannedFromAnswers). */
  banned: string[];
  levelRange: [number, number];
  showRaid: boolean;
  showRare: boolean;
  hiddenPacks: Set<string>;
  hiddenTypes: Set<string>;
  /** Non-gear entries, all labelled TRANCE_LABEL. */
  externals: PlannedExternal[];
}

export function levelRangeOf(answers: NewBuildAnswers, maxLevel: number): [number, number] {
  if (answers.level === 'endgame') {
    return [Math.min(ENDGAME_MIN_LEVEL, maxLevel), maxLevel];
  }
  return answers.level;
}

export function planFromAnswers(answers: NewBuildAnswers, context: PlanContext): NewBuildPlan {
  const tracked: string[] = [];
  const add = (affixes: Iterable<string> | undefined) => {
    for (const affix of affixes ?? []) {
      if (!tracked.includes(affix)) {
        tracked.push(affix);
      }
    }
  };

  add(context.packages.get('Basic'));
  const roles = answers.roles;
  if (roles.includes('melee')) {
    add(context.packages.get('Melee'));
  }
  if (roles.includes('ranged')) {
    add(context.packages.get('Ranged'));
  }
  if (roles.includes('tank')) {
    add(context.packages.get('Tank'));
  }
  if (ticksCasting(roles)) {
    add(context.packages.get('Caster'));
  }
  if (answers.trapping) {
    add(context.packages.get('Trapping'));
  }
  if (casts(roles)) {
    for (const spellpower of answers.spellpowers) {
      add(context.spellpowerPackages.get(spellpower));
    }
    add(answers.schools.map(school => `${school} Focus`));
  }
  if (usesTactics(roles)) {
    add(answers.tactics);
  }
  add(answers.abilities);
  if (answers.greenSteel) {
    add([greenSteelAffix(answers.greenSteel)]);
  }
  if (fights(roles)) {
    add(answers.damageBoosts);
  }

  const goals = withoutYieldedGoals(tracked);
  return {
    tracked: goals,
    banned: bannedFromAnswers(answers).filter(affix => !goals.includes(affix)),
    levelRange: levelRangeOf(answers, context.maxLevel),
    showRaid: answers.showRaid,
    showRare: answers.showRare,
    hiddenPacks: new Set(answers.hiddenPacks),
    hiddenTypes: hiddenTypesOf(answers),
    externals: tranceExternals(answers, context)
  };
}

/** The threat affixes of each way of attacking: Incite raises the threat it makes, Diversion lowers it. */
export const THREAT_AFFIXES = {
  melee: { incite: 'Incite', diversion: 'Diversion' },
  ranged: { incite: 'Distant Incite', diversion: 'Distant Diversion' },
  spell: { incite: 'Mystic Incite', diversion: 'Mystic Diversion' }
} as const;

/** Every Diversion: the bans that say a build tanks (answersFromBuild reads it back from Diversion). */
export const TANK_BANS: ReadonlyArray<string> = Object.values(THREAT_AFFIXES).map(threat => threat.diversion);

/**
 * The affixes a build's roles ban by default. A damage dealer doesn't want threat: Melee bans
 * Incite, Ranged Distant Incite, a caster or healer Mystic Incite. A tank wants it (its bundle
 * tracks Incite), and bans Diversion instead - plain Diversion always, with Distant or Mystic
 * Diversion too for a ranged or casting tank - and no Incite at all, whatever other role is
 * ticked: a melee tank is a tank, as the threat goals already say (opposite-goals.ts).
 */
export function bannedFromAnswers(answers: Pick<NewBuildAnswers, 'roles'>): string[] {
  const roles = answers.roles;
  const styles: Array<keyof typeof THREAT_AFFIXES> = [
    ...(roles.includes('melee') ? ['melee' as const] : []),
    ...(roles.includes('ranged') ? ['ranged' as const] : []),
    ...(ticksCasting(roles) ? ['spell' as const] : [])
  ];
  if (roles.includes('tank')) {
    const banned: string[] = [THREAT_AFFIXES.melee.diversion];
    for (const style of styles) {
      if (!banned.includes(THREAT_AFFIXES[style].diversion)) {
        banned.push(THREAT_AFFIXES[style].diversion);
      }
    }
    return banned;
  }
  return styles.map(style => THREAT_AFFIXES[style].incite);
}

/**
 * The weapon types a build's melee (or tank) and ranged roles default to, together; null (no filter) for
 * casters and healers, and for a build with no role ticked.
 */
export function defaultWeapons(roles: ReadonlyArray<BuildRole>): string[] | null {
  if (!ticksMartial(roles)) {
    return null;
  }
  return [...(fightsInMelee(roles) ? MELEE_WEAPON_TYPES : []), ...(roles.includes('ranged') ? RANGED_WEAPON_TYPES : [])];
}

/** The weapon types a build allows; null when weapons aren't filtered. */
function allowedWeapons(answers: NewBuildAnswers): ReadonlyArray<string> | null {
  if (!fights(answers.roles)) {
    return null;
  }
  return answers.weaponTypes ?? defaultWeapons(answers.roles);
}

/** Every weapon allowed is two-handed (a greatsword, a bow): the off hand is empty, so it isn't filtered. */
export function isTwoHandedOnly(answers: NewBuildAnswers): boolean {
  const allowed = allowedWeapons(answers);
  return !!allowed && allowed.length > 0 && allowed.every(type => TWO_HANDED_WEAPON_TYPES.includes(type));
}

function hiddenTypesOf(answers: NewBuildAnswers): Set<string> {
  const hidden = new Set<string>();
  const allowWeapons = allowedWeapons(answers);
  const hideAllBut = (all: ReadonlyArray<string>, allowed: ReadonlyArray<string> | null) => {
    if (allowed) {
      all.filter(type => !allowed.includes(type)).forEach(type => hidden.add(type));
    }
  };
  // A caster's weapon is whatever carries their stats: no weapon filter for them.
  hideAllBut(ALL_WEAPON_TYPES, allowWeapons);
  hideAllBut(OFFHAND_TYPES, isTwoHandedOnly(answers) ? null : answers.offhandTypes);
  hideAllBut(ARMOR_TYPES, answers.armorTypes);
  return hidden;
}

function tranceExternals(answers: NewBuildAnswers, context: PlanContext): PlannedExternal[] {
  if (!fights(answers.roles) || answers.trance === 'none') {
    return [];
  }
  // Every trance gives Insight Deadly and tactics DCs; a class trance Insight Accuracy too. Only
  // Deadly gets a value: the others vary too much to guess, so they're marked as covered, which
  // is what matters to the suggestions.
  const externals: PlannedExternal[] = [
    { affixName: 'Deadly', bonusType: 'Insight', value: answers.tranceDeadly ?? tranceDeadlyFor(context.bestCompetenceDeadly) }
  ];
  if (answers.trance === 'class') {
    externals.push({ affixName: 'Accuracy', bonusType: 'Insight', value: null });
  }
  for (const tactic of usesTactics(answers.roles) ? answers.tactics : []) {
    externals.push({ affixName: tactic, bonusType: 'Insight', value: null });
  }
  return externals;
}
