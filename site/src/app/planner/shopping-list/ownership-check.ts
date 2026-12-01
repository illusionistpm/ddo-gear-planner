import { slotLabel } from '../../gear/slot-display';
import type { UserItemLocation } from '../user-gear.service';
import type { ShoppingEntry, ShoppingEntryKind, ShoppingProgress, ShoppingTroveLookup } from './shopping-list-types';
import { isEntryAcquired, troveCoveredKeys } from './shopping-list-view-model';

/**
 * The shopping list's "Check what you have": the same entries and ticks, but by
 * gear slot rather than by quest - going through what you own, you think item by
 * item, where farming you think quest by quest. One row per entry, so two of a
 * ring are two rows: the question is whether you have each, not how many.
 */

export interface OwnershipCheckRow {
  key: string;
  kind: ShoppingEntryKind;
  label: string;
  /** "Augment", "Crafting", ...; null for the item itself. */
  kindLabel: string | null;
  got: boolean;
  /** Where the trove has it, or null. */
  ownedLocations: readonly UserItemLocation[] | null;
}

export interface OwnershipCheckGroup {
  id: string;
  /** "Ring 2". */
  slot: string;
  rows: OwnershipCheckRow[];
}

export interface OwnershipCheck {
  groups: OwnershipCheckGroup[];
  got: number;
  total: number;
}

const KIND_LABELS: Record<ShoppingEntryKind, string | null> = {
  gear: null, augment: 'Augment', upgrade: 'Upgrade', step: 'Crafting', filigree: 'Filigree',
};

/** The slot in a gear entry's key, `g|<slot>|<item>`. */
function gearSlot(entry: ShoppingEntry): string {
  return entry.key.split('|')[1] ?? '';
}

export function buildOwnershipCheck(entries: readonly ShoppingEntry[], progress: ShoppingProgress,
    trove: ShoppingTroveLookup | null): OwnershipCheck {
  const covered = troveCoveredKeys(entries, trove);
  const row = (entry: ShoppingEntry): OwnershipCheckRow => {
    const locations = entry.troveName ? trove?.locationsFor(entry.troveName) : undefined;
    return {
      key: entry.key,
      kind: entry.kind,
      label: entry.label,
      kindLabel: KIND_LABELS[entry.kind],
      got: isEntryAcquired(entry.key, progress, covered),
      ownedLocations: locations?.length ? locations : null,
    };
  };

  const groups = new Map<string, OwnershipCheckGroup>();
  const orphans: OwnershipCheckRow[] = [];
  for (const entry of entries) {
    if (entry.kind === 'gear') {
      groups.set(entry.key, { id: entry.key, slot: slotLabel(gearSlot(entry)), rows: [row(entry)] });
    }
  }
  for (const entry of entries) {
    if (entry.kind === 'gear') {
      continue;
    }
    const parent = entry.parentKey ? groups.get(entry.parentKey) : undefined;
    (parent?.rows ?? orphans).push(row(entry));
  }
  const all = [...groups.values()];
  if (orphans.length) {
    all.push({ id: 'other', slot: 'Other', rows: orphans });
  }
  const got = all.reduce((sum, group) => sum + group.rows.filter(candidate => candidate.got).length, 0);
  return { groups: all, got, total: entries.length };
}
