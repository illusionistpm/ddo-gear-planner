import { Affix } from './affix';
import { AffixService } from './affix.service';

/**
 * The banned affixes among `affixes`, by name, in the order met. A ban is by name across every bonus
 * type, and reaches into affix groups: banning Diversion catches Occultation, which gives it.
 */
export function bannedAffixNamesIn(
  affixes: ReadonlyArray<Affix>,
  banned: ReadonlySet<string>,
  affixSvc: Pick<AffixService, 'flattenAffixGroups'>
): string[] {
  if (!banned.size || !affixes.length) {
    return [];
  }
  const found: string[] = [];
  for (const affix of affixSvc.flattenAffixGroups(affixes, true)) {
    if (banned.has(affix.name) && !found.includes(affix.name)) {
      found.push(affix.name);
    }
  }
  return found;
}
