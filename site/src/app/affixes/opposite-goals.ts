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

/** Whether a goal is tracked, or stood in for by the goal it yields to. */
export function isGoalCovered(goal: string, tracked: ReadonlySet<string>): boolean {
  const winner = YIELDS_TO.get(goal);
  return tracked.has(goal) || (!!winner && tracked.has(winner));
}

/** Whether every goal of a package is covered: tracked, or yielded to its opposite. */
export function isPackageTracked(goals: Iterable<string> | undefined, tracked: ReadonlySet<string>): boolean {
  const list = Array.from(goals ?? []);
  return list.length > 0 && list.every(goal => isGoalCovered(goal, tracked));
}

/** `goals` without any that yield to another of them: Diversion goes when Incite is there. */
export function withoutYieldedGoals(goals: string[]): string[] {
  return goals.filter(goal => {
    const winner = YIELDS_TO.get(goal);
    return !winner || !goals.includes(winner);
  });
}
