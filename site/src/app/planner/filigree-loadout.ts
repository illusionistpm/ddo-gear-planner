import type { Affix } from '../affixes/affix';
import type { AffixService } from '../affixes/affix.service';
import { FILIGREE_TRACKING_MIN_LEVEL, getMaxFiligreeSlots } from '../affixes/filigree-affix';
import {
  countFiligreeSetPieces, CountedFiligree, countHostFiligree, FILIGREE_HOSTS, FiligreeHost, FiligreeLoadout,
  MAX_ARTIFACT_FILIGREE_SLOTS, MAX_WEAPON_FILIGREE_SLOTS
} from '../gear/filigree';
import type { FiligreeDbService } from '../gear/filigree-db.service';
import type { Item } from '../gear/item';

/** Where filigree sources are reported (AffixSource.slot, as shown in tooltips). */
export const FILIGREE_SOURCE_SLOTS: Readonly<Record<FiligreeHost | 'set', string>> = {
  weapon: 'Weapon filigree',
  artifact: 'Artifact filigree',
  set: 'Filigree set',
};

/** One affix a slotted filigree, or an active filigree set, gives the build. */
export interface FiligreeContribution {
  /** The host the filigree is slotted in; null for a set bonus. */
  host: FiligreeHost | null;
  /** FILIGREE_SOURCE_SLOTS' entry for it. */
  slot: string;
  /** The filigree ("Celerity: Dexterity (Rare)") or set name. */
  itemName: string;
  affix: Affix;
  /** For a member's share of an affix group the filigree gives, the group ("Universal Spell Power"). */
  group?: string;
}

/** The items holding filigrees, with their slots: the main-hand weapon, and whichever minor artifact is equipped. */
export type FiligreeHosts = Record<FiligreeHost, { slot: string; item: Item } | null>;

export function findFiligreeHosts(slots: ReadonlyMap<string, Item | null>): FiligreeHosts {
  const weapon = slots.get('Weapon') ?? null;
  let artifact: { slot: string; item: Item } | null = null;
  for (const [slot, item] of slots) {
    if (item?.artifact) {
      artifact = { slot, item };
      break;
    }
  }
  return { weapon: weapon ? { slot: 'Weapon', item: weapon } : null, artifact };
}

/** The most slots the item can open: 10 for any weapon, an artifact's Max Filigree Slots, 0 with none equipped. */
export function filigreeItemCapacity(host: FiligreeHost, hosts: FiligreeHosts): number {
  const held = hosts[host];
  if (!held) {
    return 0;
  }
  return host === 'weapon' ? MAX_WEAPON_FILIGREE_SLOTS : Math.min(getMaxFiligreeSlots(held.item), MAX_ARTIFACT_FILIGREE_SLOTS);
}

/** The slots open in the host: what the item holds, or fewer when the player has only unlocked so many. */
export function filigreeCapacity(host: FiligreeHost, hosts: FiligreeHosts, loadout: FiligreeLoadout): number {
  const itemCapacity = filigreeItemCapacity(host, hosts);
  const unlocked = loadout.unlocked?.[host];
  return unlocked === undefined ? itemCapacity : Math.min(itemCapacity, unlocked);
}

/** Every filigree that counts, both hosts: as many of each host's as it has open. */
export function countLoadoutFiligree(loadout: FiligreeLoadout, hosts: FiligreeHosts): CountedFiligree[] {
  return FILIGREE_HOSTS.flatMap(host => countHostFiligree(host, loadout[host], filigreeCapacity(host, hosts, loadout)));
}

/** Filigree set -> pieces, over counted filigrees. */
export function filigreeSetPiecesOf(counted: ReadonlyArray<CountedFiligree>,
    filigreeDb: Pick<FiligreeDbService, 'getSets'>): Map<string, number> {
  return countFiligreeSetPieces(counted, name => filigreeDb.getSets(name));
}

/** What the counted filigrees and their active sets give the build, affix groups flattened (keeping the group). */
export function filigreeContributionsOf(counted: ReadonlyArray<CountedFiligree>,
    filigreeDb: Pick<FiligreeDbService, 'getAffixes' | 'getSets' | 'getSetBonus'>,
    affixSvc: Pick<AffixService, 'flattenAffixGroups'>): FiligreeContribution[] {
  const contributions: FiligreeContribution[] = [];
  const add = (host: FiligreeHost | null, itemName: string, affixes: Affix[]) => {
    const slot = FILIGREE_SOURCE_SLOTS[host ?? 'set'];
    for (const given of affixes) {
      for (const affix of affixSvc.flattenAffixGroups([given], true)) {
        contributions.push({ host, slot, itemName, affix, ...(affix === given ? {} : { group: given.name }) });
      }
    }
  };
  for (const entry of counted) {
    if (entry.contributes) {
      add(entry.host, entry.choice.name + (entry.choice.rare ? ' (Rare)' : ''), filigreeDb.getAffixes(entry.choice));
    }
  }
  for (const [set, pieces] of filigreeSetPiecesOf(counted, filigreeDb)) {
    add(null, set, filigreeDb.getSetBonus(set, pieces));
  }
  return contributions;
}

/** The contributions to `affixName` (of `bonusType`, when given). */
export function filigreeContributionsFor(contributions: ReadonlyArray<FiligreeContribution>, affixName: string,
    bonusType?: string): FiligreeContribution[] {
  return contributions.filter(entry => entry.affix.name === affixName
    && (bonusType === undefined || entry.affix.type === bonusType));
}

/**
 * Whether a host's filigree shows at all: the item holds some, and either the level range reaches
 * filigree or some is already slotted.
 */
export function isFiligreeHostShown(capacity: number, slotted: number, maxLevel: number): boolean {
  return capacity > 0 && (maxLevel >= FILIGREE_TRACKING_MIN_LEVEL || slotted > 0);
}
