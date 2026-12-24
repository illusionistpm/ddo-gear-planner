import {
  AUGMENT_SLOT_1, AUGMENT_SLOT_2, isAugmentSystemName, isAugmentUpgradeSystemName, normalizeAugmentSlots,
} from '../gear/augment-slots';
import type { Craftable } from '../gear/craftable';
import type { Item } from '../gear/item';

/**
 * An item swap keeps the player's augments: the incoming item's augment slots take what the outgoing
 * item's slots of the same colour hold, an empty slot staying empty, and a slot the outgoing item has
 * no counterpart for is left empty. So a swap is judged on the item, not on augments the player could
 * have slotted already (or chose not to). Crafting other than augment slots is the item's own and is
 * left as it is.
 */

/** A slot that takes augments: a coloured one, or one whose colour is chosen (essence crafting, upgrades). */
export function isAugmentCraftable(craftable: Craftable): boolean {
  return isAugmentSystemName(craftable.name) || isFlexible(craftable);
}

function isFlexible(craftable: Craftable): boolean {
  return craftable.name === AUGMENT_SLOT_1 || craftable.name === AUGMENT_SLOT_2 || isAugmentUpgradeSystemName(craftable.name);
}

/** The colour system a slot is: its own, or the one chosen for it; '' for a flexible slot with none chosen. */
function colorOf(craftable: Craftable): string {
  return isAugmentSystemName(craftable.name) ? craftable.name : craftable.selectedCraftingSystemName;
}

function accepts(craftable: Craftable, color: string): boolean {
  return isFlexible(craftable) ? craftable.craftingSystemOptions.includes(color) : craftable.name === color;
}

function clear(craftable: Craftable): void {
  if (craftable.hasCraftingSystemOptions()) {
    craftable.selectCraftingSystem('');
  } else {
    craftable.selected = craftable.options[0];
  }
}

/**
 * Puts `current`'s augments into `incoming`, slot by slot by colour, and empties the rest of
 * `incoming`'s augment slots. Mutates `incoming`, which must be a copy. Returns the colours of the
 * slots `incoming` has that `current` doesn't ("Yellow Augment Slot"), left empty.
 */
export function carryAugments(incoming: Item, current: Item): string[] {
  const slots = (incoming.crafting ?? []).filter(isAugmentCraftable);
  const unpaired = (current.crafting ?? []).filter(isAugmentCraftable);
  slots.forEach(clear);

  const pair = (slot: Craftable, from: Craftable): void => {
    unpaired.splice(unpaired.indexOf(from), 1);
    const color = colorOf(from);
    const description = from.selected?.getParamDescription();
    if (!color || !description) {
      return;
    }
    if (isFlexible(slot)) {
      slot.selectCraftingSystem(color);
    }
    const option = slot.options.find(candidate => candidate.matchesParamDescription(description));
    if (option) {
      slot.selected = option;
    }
  };

  // Fixed colours first, so a flexible slot never takes the one partner a fixed slot could have had.
  const extra: Craftable[] = [];
  for (const slot of slots.filter(slot => !isFlexible(slot))) {
    const from = unpaired.find(candidate => colorOf(candidate) === slot.name)
      ?? unpaired.find(candidate => isFlexible(candidate) && !colorOf(candidate));
    if (from) {
      pair(slot, from);
    } else {
      extra.push(slot);
    }
  }
  for (const slot of slots.filter(isFlexible)) {
    const from = unpaired.find(candidate => !!colorOf(candidate) && accepts(slot, colorOf(candidate)))
      ?? unpaired.find(candidate => !colorOf(candidate));
    if (from) {
      pair(slot, from);
    } else {
      extra.push(slot);
    }
  }
  normalizeAugmentSlots(incoming);
  return extra
    .filter(slot => incoming.isCraftingSlotOpen(slot))
    .map(slot => isFlexible(slot) ? 'Augment Slot' : slot.name);
}
