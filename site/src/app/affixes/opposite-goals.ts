/**
 * Goals that pull a build opposite ways: tracking one drops the other, so the planner never
 * chases gear that cancels out. A melee build wants less threat (Diversion), a tank more (Incite).
 */
export const OPPOSITE_GOALS: ReadonlyMap<string, string> = new Map([
  ['Incite', 'Diversion'],
  ['Diversion', 'Incite'],
]);

/**
 * Which side wins when a build's roles want both: a tank who also fights in melee is a tank. So a
 * Melee package tracked with Incite in place of Diversion is still the Melee package.
 */
export const YIELDS_TO: ReadonlyMap<string, string> = new Map([['Diversion', 'Incite']]);

const NONE: ReadonlySet<string> = new Set();

/**
 * Whether a goal is tracked, stood in for by the goal it yields to, or banned: a player who
 * bans one of a package's goals has left it out on purpose, not given up the package.
 */
export function isGoalCovered(goal: string, tracked: ReadonlySet<string>, banned: ReadonlySet<string> = NONE): boolean {
  const winner = YIELDS_TO.get(goal);
  return tracked.has(goal) || (!!winner && tracked.has(winner)) || banned.has(goal);
}

/**
 * Whether a package is on: every goal covered (tracked, yielded to its opposite, or banned),
 * and at least one actually tracked. The goals bar, the start card and the setup's roles all
 * decide it here, so they never disagree.
 */
export function isPackageTracked(goals: Iterable<string> | undefined, tracked: ReadonlySet<string>,
  banned: ReadonlySet<string> = NONE): boolean {
  const list = Array.from(goals ?? []);
  return list.some(goal => tracked.has(goal)) && list.every(goal => isGoalCovered(goal, tracked, banned));
}

/** `goals` without any that yield to another of them: Diversion goes when Incite is there. */
export function withoutYieldedGoals(goals: string[]): string[] {
  return goals.filter(goal => {
    const winner = YIELDS_TO.get(goal);
    return !winner || !goals.includes(winner);
  });
}
