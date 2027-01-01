import type { AffixService } from './affix.service';

/**
 * Percentage bonuses to a stat, by the affix that gives it in points: one goal, tracked together. Its
 * bonus types show as rows of that affix ("Legendary (%)"), as a universal companion's do.
 */
export const PERCENT_COMPANIONS: ReadonlyMap<string, string> = new Map([
  ['Armor Class', 'Armor Class (%)'],
  ['False Life', 'False Life (%)'],
]);

const PERCENT_BASES: ReadonlyMap<string, string> = new Map([...PERCENT_COMPANIONS].map(([base, percent]) => [percent, base]));

/** The affix a percentage companion is part of ("False Life" for "False Life (%)"), or undefined for any other affix. */
export function percentBaseOf(affixName: string): string | undefined {
  return PERCENT_BASES.get(affixName);
}

/** What tracking these affixes actually tracks: each one by its canonical name, along with its companion. */
export function expandTrackedAffixNames(affixes: Iterable<string>, affixSvc: Pick<AffixService, 'getCanonicalName'>): Set<string> {
  const expanded = new Set<string>();
  for (const affix of affixes) {
    const canonicalAffix = affixSvc.getCanonicalName(affix);
    expanded.add(canonicalAffix);
    const companion = PERCENT_COMPANIONS.get(canonicalAffix);
    if (companion) {
      expanded.add(companion);
    }
  }
  return expanded;
}
