import { FILIGREE_HOST_TEXT, FILIGREE_HOSTS, FiligreeHost } from '../../gear/filigree';
import { describeFiligreeAffixes } from '../../gear/filigree-text';
import type { VisibleSetBonus } from '../equipped.service';
import { isFiligreeHostShown } from '../filigree-loadout';
import type { FiligreeLoadoutService } from '../filigree-loadout.service';

/** The crafting view's group for the weapon's and artifact's filigree, before every crafting system. */
export const FILIGREE_GROUP = 'Filigree';

/** One host's filigree, as the group's sub-heading shows it. */
export interface FiligreeHostSummary {
  host: FiligreeHost;
  /** "Sentient weapon filigree". */
  title: string;
  /** The gear slot holding it, for its icon. */
  gearSlot: string;
  /** The slots open: what the item holds, or what the player has unlocked of them. */
  capacity: number;
  slotted: number;
  empty: number;
}

/** A filigree set with pieces slotted: how far along it is, and what the next tier adds. */
export interface FiligreeSetProgress {
  name: string;
  pieces: number;
  /** The pieces the next tier needs, or null when every tier is reached. */
  nextThreshold: number | null;
  /** What that tier adds: "Dexterity +2, Doublestrike +3". */
  nextText: string;
  /** Pieces past the set's last tier, which add nothing to it: slots that could hold something else. */
  surplus: number;
}

export interface FiligreeOverview {
  hosts: FiligreeHostSummary[];
  sets: FiligreeSetProgress[];
  /** Open slots over both hosts. */
  empty: number;
}

/**
 * The Filigree group: each host the gear-list card would show filigree for (see isFiligreeHostShown),
 * and the filigree sets that have pieces, counted over both hosts as the game counts them.
 */
export function deriveFiligreeOverview(
  filigree: Pick<FiligreeLoadoutService, 'getHost' | 'getCapacity' | 'getItemCapacity' | 'getLoadout' | 'getShown'>,
  maxLevel: number,
  setBonuses: ReadonlyArray<VisibleSetBonus>
): FiligreeOverview {
  const hosts: FiligreeHostSummary[] = [];
  for (const host of FILIGREE_HOSTS) {
    const held = filigree.getHost(host);
    const capacity = filigree.getCapacity(host);
    // Shown by what the item holds, so one with no slots unlocked yet can still be unlocked here.
    if (!held || !isFiligreeHostShown(filigree.getItemCapacity(host), filigree.getLoadout()[host].length, maxLevel)) {
      continue;
    }
    const slotted = filigree.getShown(host).length;
    hosts.push({
      host,
      title: FILIGREE_HOST_TEXT[host].title,
      gearSlot: held.slot,
      capacity,
      slotted,
      empty: Math.max(0, capacity - slotted),
    });
  }
  const sets = hosts.length ? setBonuses.filter(set => set.filigree && set.pieces > 0).map(set => {
    const next = set.tiers.find(tier => !tier.eligible);
    const lastThreshold = Math.max(0, ...set.tiers.map(tier => tier.threshold));
    return {
      name: set.setName,
      pieces: set.pieces,
      nextThreshold: next?.threshold ?? null,
      nextText: next ? describeFiligreeAffixes(next.affixes) : '',
      surplus: set.tiers.length ? Math.max(0, set.pieces - lastThreshold) : 0,
    };
  }) : [];
  return { hosts, sets, empty: hosts.reduce((sum, host) => sum + host.empty, 0) };
}
