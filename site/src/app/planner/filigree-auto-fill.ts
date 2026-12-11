import { FILIGREE_HOSTS, FiligreeChoice, FiligreeHost } from '../gear/filigree';

/** A host's filigree as the fill sees it: what it holds in order, and how many slots are open. */
export interface FiligreeFillHost {
  /** Every filigree kept for the host, as the loadout holds them: only the first `capacity` count. */
  choices: ReadonlyArray<FiligreeChoice>;
  capacity: number;
}

export interface FiligreeFillInputs {
  set: string;
  /** The tier to reach: its piece count. */
  threshold: number;
  hosts: Readonly<Record<FiligreeHost, FiligreeFillHost>>;
  /** The set's filigrees. */
  pieces: ReadonlyArray<string>;
  /** Slot rare copies, and pick the pieces by what a rare copy gives. */
  rare?: boolean;
  /** What a filigree's own bonuses, as `choice` (rare or not), are worth to the build. */
  worth: (choice: FiligreeChoice) => number;
  /** The sets a filigree counts toward: a raid filigree's two. */
  setsOf: (name: string) => ReadonlyArray<string>;
  /** Every set's pieces now, both hosts. */
  setPieces: ReadonlyMap<string, number>;
  /** A set's tier thresholds, lowest first. */
  thresholdsOf: (set: string) => ReadonlyArray<number>;
}

/** One slot the fill changes. `from` is null for an empty slot; `index` past the host's last filigree appends. */
export interface FiligreeFillChange {
  host: FiligreeHost;
  index: number;
  from: FiligreeChoice | null;
  to: FiligreeChoice;
}

/** A tier another set falls below when one of its pieces makes way. */
export interface FiligreeFillBreak {
  set: string;
  /** The highest tier it has now, and the one it keeps. 0: none. */
  from: number;
  to: number;
}

export type FiligreeFillPlan =
  | { kind: 'reached' }
  /** More pieces than both hosts' open slots together. */
  | { kind: 'out-of-reach'; open: number }
  | { kind: 'fill'; changes: FiligreeFillChange[]; breaks: FiligreeFillBreak[] };

interface Slot {
  host: FiligreeHost;
  index: number;
  from: FiligreeChoice | null;
}

/**
 * How to reach a filigree set's tier: which slots take which of its filigrees, in normal copies or,
 * with `rare`, rare ones, whose extra bonus can change which pieces are best.
 *
 * A host gives a filigree's own bonuses once, so its pieces are kept distinct within a host; the same
 * filigree in the weapon and the artifact counts in both, so the best pieces go in each. A second
 * copy in one host still counts toward the set, and goes in only once the host has every piece.
 *
 * Empty open slots are used first, each going to whichever host's next piece is worth most. Then
 * filigrees of other sets make way: first those whose sets keep every tier they have, the least
 * worth first, then those that cost a tier (the plan says which). The set's own pieces stay.
 */
export function planFiligreeFill(inputs: FiligreeFillInputs): FiligreeFillPlan {
  const have = inputs.setPieces.get(inputs.set) ?? 0;
  const need = inputs.threshold - have;
  if (need <= 0) {
    return { kind: 'reached' };
  }
  const open = FILIGREE_HOSTS.reduce((total, host) => total + inputs.hosts[host].capacity, 0);
  if (open < inputs.threshold) {
    return { kind: 'out-of-reach', open };
  }

  const shown = (host: FiligreeHost) => inputs.hosts[host].choices.slice(0, inputs.hosts[host].capacity);
  const rare = inputs.rare ?? false;
  const ranked = [...inputs.pieces]
    .map(name => ({ name, worth: inputs.worth({ name, rare }) }))
    .sort((a, b) => b.worth - a.worth || a.name.localeCompare(b.name));
  // The pieces each host has, and takes as the plan goes.
  const held = new Map(FILIGREE_HOSTS.map(host => [host, new Set(shown(host).map(choice => choice.name))]));
  const nextPiece = (host: FiligreeHost) => ranked.find(piece => !held.get(host)!.has(piece.name));

  const chosen: Slot[] = [];
  // Empty slots: each to the host whose next piece is worth most, the weapon on a tie.
  const empty = new Map(FILIGREE_HOSTS.map(host => [host,
    Math.max(0, inputs.hosts[host].capacity - inputs.hosts[host].choices.length)]));
  const appended = new Map(FILIGREE_HOSTS.map(host => [host, 0]));
  const claimed = new Map(FILIGREE_HOSTS.map(host => [host, new Set<string>()]));
  const nextUnclaimed = (host: FiligreeHost) =>
    ranked.find(piece => !held.get(host)!.has(piece.name) && !claimed.get(host)!.has(piece.name));
  while (chosen.length < need) {
    const hosts = FILIGREE_HOSTS.filter(host => appended.get(host)! < empty.get(host)!);
    if (!hosts.length) {
      break;
    }
    const host = hosts.reduce((best, candidate) =>
      (nextUnclaimed(candidate)?.worth ?? -1) > (nextUnclaimed(best)?.worth ?? -1) ? candidate : best);
    const piece = nextUnclaimed(host);
    if (piece) {
      claimed.get(host)!.add(piece.name);
    }
    chosen.push({ host, index: inputs.hosts[host].choices.length + appended.get(host)!, from: null });
    appended.set(host, appended.get(host)! + 1);
  }

  // Then filigrees of other sets make way.
  const breaks = new Map<string, FiligreeFillBreak>();
  if (chosen.length < need) {
    const counts = new Map(inputs.setPieces);
    const tierAt = (set: string, pieces: number) =>
      Math.max(0, ...inputs.thresholdsOf(set).filter(threshold => threshold <= pieces));
    const candidates = FILIGREE_HOSTS.flatMap(host => shown(host).map((from, index) => ({ host, index, from })))
      .filter(slot => !inputs.setsOf(slot.from.name).includes(inputs.set));
    const costsTier = (slot: Slot) => inputs.setsOf(slot.from!.name)
      .some(set => tierAt(set, counts.get(set)! - 1) < tierAt(set, counts.get(set)!));
    while (chosen.length < need && candidates.length) {
      candidates.sort((a, b) => Number(costsTier(a)) - Number(costsTier(b)) || inputs.worth(a.from) - inputs.worth(b.from));
      const slot = candidates.shift()!;
      for (const set of inputs.setsOf(slot.from.name)) {
        const before = counts.get(set)!;
        counts.set(set, before - 1);
        const from = breaks.get(set)?.from ?? tierAt(set, before);
        const to = tierAt(set, before - 1);
        if (to < from) {
          breaks.set(set, { set, from, to });
        }
      }
      held.get(slot.host)!.delete(slot.from.name);
      chosen.push(slot);
    }
  }

  // Each chosen slot takes its host's best piece not there yet; a second copy once it has them all.
  const changes = chosen
    .sort((a, b) => FILIGREE_HOSTS.indexOf(a.host) - FILIGREE_HOSTS.indexOf(b.host) || a.index - b.index)
    .map(slot => {
      const piece = nextPiece(slot.host) ?? ranked[0];
      held.get(slot.host)!.add(piece.name);
      return { ...slot, to: { name: piece.name, rare } };
    });
  return { kind: 'fill', changes, breaks: [...breaks.values()] };
}

/** What a plan does, in a line for its menu row: "Fills 2 empty weapon slots; replaces Celerity: Dexterity". */
export function describeFiligreeFill(plan: FiligreeFillPlan): string {
  if (plan.kind === 'reached') {
    return 'Reached';
  }
  if (plan.kind === 'out-of-reach') {
    return `Needs more than the ${plan.open} open slot${plan.open === 1 ? '' : 's'}`;
  }
  const parts: string[] = [];
  const filled = FILIGREE_HOSTS
    .map(host => ({ host, count: plan.changes.filter(change => change.host === host && !change.from).length }))
    .filter(({ count }) => count > 0);
  if (filled.length) {
    const noun = (host: FiligreeHost, count: number) => `${host} slot${count === 1 ? '' : 's'}`;
    parts.push(`Fills ${filled.map(({ host, count }, i) =>
      `${count} ${i === 0 ? 'empty ' : ''}${noun(host, count)}`).join(' and ')}`);
  }
  const replaced = plan.changes.filter(change => change.from).map(change => change.from!.name);
  if (replaced.length) {
    parts.push(`${parts.length ? 'replaces' : 'Replaces'} ${replaced.join(', ')}`);
  }
  for (const lost of plan.breaks) {
    parts.push(`${lost.set} drops to ${lost.to ? `${lost.to} pc` : 'no bonus'}`);
  }
  return parts.join('; ');
}
