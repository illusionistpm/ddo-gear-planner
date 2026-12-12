import { Affix } from '../affixes/affix';
import { AffixRank } from '../affixes/affix-rank.enum';
import { describeFiligreeAffixes, filigreeShortName } from '../gear/filigree-text';
import { FiligreeGroupMode } from '../planner/planner-view-state-storage';

/** What the picker needs to know about one filigree. */
export interface FiligreeFacts {
  name: string;
  sets: ReadonlyArray<string>;
  affixes: ReadonlyArray<Affix>;
  rareAffixes: ReadonlyArray<Affix>;
  /** Every affix name a normal copy's bonuses give, affix groups expanded. */
  ownBonusNames: ReadonlyArray<string>;
  /** Every affix name the rare bonus adds, affix groups expanded. */
  rareBonusNames: ReadonlyArray<string>;
  /** Every affix name its sets' bonuses give, at any tier. */
  setBonusNames: ReadonlyArray<string>;
}

export interface FiligreeEntry {
  name: string;
  /** The name without the set, when the group already names it. */
  label: string;
  affixText: string;
  /** The rare bonus, when the picker is choosing a rare copy; else ''. */
  rareText: string;
  /** Already in this host: slotting it again adds a set piece, not its bonuses. */
  duplicate: boolean;
  /** Its bonuses or its sets' give a tracked affix. */
  relevant: boolean;
  /** The banned affixes its own bonuses give (the rare one's too, choosing a rare copy), by name. */
  banned: string[];
  className: string;
  searchText: string;
}

export interface FiligreeGroup {
  key: string;
  title: string;
  entries: FiligreeEntry[];
  /** By set: the banned affixes the set's bonuses give, by name; [] for none, and always by bonus. */
  banned: string[];
}

/**
 * The picker's list: every filigree, grouped by set (a raid filigree under both) or by each bonus it
 * gives, groups that help the tracked affixes first. Search matches names and bonuses. The rare
 * bonus only shows, matches and counts toward helping when `rare` is set: the picker is choosing
 * a rare copy.
 *
 * Bans work as in the bonus-type drawer's item list: a filigree whose own bonuses give a banned affix
 * is held back, listed apart in `banned` with which, unless it's the slot's current choice. By set, a
 * set whose bonuses give one is marked and goes after the others.
 */
export function buildFiligreeGroups(
  filigrees: ReadonlyArray<FiligreeFacts>,
  options: {
    mode: FiligreeGroupMode;
    isTracked: (affixName: string) => boolean;
    inHost: ReadonlySet<string>;
    search: string;
    hideIrrelevant: boolean;
    rare: boolean;
    /** Kept in the list even when hidden, so the current choice is never missing. */
    current?: string;
    /** The banned affixes, by name. */
    banned?: ReadonlySet<string>;
    /** By set: the banned affixes each set's bonuses give. */
    bannedSetBonuses?: ReadonlyMap<string, ReadonlyArray<string>>;
  }
): { groups: FiligreeGroup[]; hiddenCount: number; banned: FiligreeEntry[] } {
  const term = options.search.trim().toLowerCase();
  const groups = new Map<string, FiligreeGroup>();
  let hiddenCount = 0;
  const heldBack: FiligreeEntry[] = [];
  // Hiding only makes sense once something would be left: with nothing tracked, nothing helps.
  const anyRelevant = filigrees.some(filigree => isRelevant(filigree, options));

  for (const filigree of filigrees) {
    const entry = toEntry(filigree, options);
    if (term && !entry.searchText.includes(term)) {
      continue;
    }
    if (entry.banned.length && filigree.name !== options.current) {
      heldBack.push(entry);
      continue;
    }
    if (options.hideIrrelevant && anyRelevant && !entry.relevant && filigree.name !== options.current) {
      hiddenCount++;
      continue;
    }
    const keys = options.mode === 'set'
      ? filigree.sets
      : [...new Set(filigree.affixes.map(affix => affix.name))];
    for (const key of keys) {
      let group = groups.get(key);
      if (!group) {
        const banned = options.mode === 'set' ? [...options.bannedSetBonuses?.get(key) ?? []] : [];
        group = { key, title: key, entries: [], banned };
        groups.set(key, group);
      }
      group.entries.push(options.mode === 'set' ? { ...entry, label: filigreeShortName(filigree.name) } : entry);
    }
  }

  const helps = (group: FiligreeGroup) => group.entries.some(entry => entry.relevant && !entry.duplicate);
  const sorted = [...groups.values()].sort((a, b) => Number(a.banned.length > 0) - Number(b.banned.length > 0)
    || Number(helps(b)) - Number(helps(a)) || a.title.localeCompare(b.title));
  const byHelp = (a: FiligreeEntry, b: FiligreeEntry) => Number(b.relevant) - Number(a.relevant) || a.label.localeCompare(b.label);
  for (const group of sorted) {
    group.entries.sort(byHelp);
  }
  return { groups: sorted, hiddenCount, banned: heldBack.sort(byHelp) };
}

function ownBonusNames(filigree: FiligreeFacts, rare: boolean): ReadonlyArray<string> {
  return rare ? [...filigree.ownBonusNames, ...filigree.rareBonusNames] : filigree.ownBonusNames;
}

function isRelevant(filigree: FiligreeFacts, options: { isTracked: (affixName: string) => boolean; rare: boolean }): boolean {
  return ownBonusNames(filigree, options.rare).some(options.isTracked) || filigree.setBonusNames.some(options.isTracked);
}

function toEntry(
  filigree: FiligreeFacts,
  options: { isTracked: (affixName: string) => boolean; inHost: ReadonlySet<string>; rare: boolean; banned?: ReadonlySet<string> }
): FiligreeEntry {
  const banned = options.banned?.size
    ? [...new Set(ownBonusNames(filigree, options.rare).filter(name => options.banned!.has(name)))]
    : [];
  const ownHelps = ownBonusNames(filigree, options.rare).some(options.isTracked);
  const setHelps = filigree.setBonusNames.some(options.isTracked);
  const duplicate = options.inHost.has(filigree.name);
  let rank = AffixRank.Irrelevant;
  if (ownHelps && !duplicate) {
    rank = AffixRank.Best;
  } else if (ownHelps || setHelps) {
    // Only as a set piece: a duplicate's bonuses don't count, and a set bonus needs its other pieces.
    rank = AffixRank.Outranked;
  }
  const affixText = describeFiligreeAffixes(filigree.affixes);
  const rareText = options.rare ? describeFiligreeAffixes(filigree.rareAffixes) : '';
  return {
    name: filigree.name,
    label: filigree.name,
    affixText,
    rareText,
    duplicate,
    relevant: ownHelps || setHelps,
    banned,
    className: AffixRank[rank],
    searchText: [filigree.name, affixText, rareText].join(' ').toLowerCase(),
  };
}
