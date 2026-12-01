import { isCraftingSlotAvailable } from '../gear/augment-slots';
import { Item } from '../gear/item';

/** One of an item's crafting slots, as the shared gear texts describe it. */
export interface CraftingLine {
  /** The crafting slot ("Blue Augment Slot"). */
  name: string;
  /** What's chosen in it ("Diamond of Constitution +14"), or '' with nothing chosen. */
  choice: string;
  /** False for a slot the item doesn't open (isCraftingSlotAvailable). */
  available: boolean;
}

/** Each of the item's crafting slots, in order, chosen or not. */
export function craftingLinesOf(item: Item): CraftingLine[] {
  return (item.crafting ?? []).map(craftable => ({
    name: craftable.name,
    choice: craftable.selected ? craftable.selected.describe() : '',
    available: isCraftingSlotAvailable(item, craftable),
  }));
}

/**
 * The gear as "Copy text only" writes it: every slot, "empty" for an empty
 * one, and every crafting slot under its item, chosen or not.
 */
export function plainGearText(slots: Iterable<readonly [string, Item | null]>): string {
  let msg = '';
  for (const [slot, item] of slots) {
    msg += slot + ': ' + (item ? item.name : 'empty') + '\n';
    if (item) {
      for (const line of craftingLinesOf(item)) {
        msg += ' - ' + line.name + ': ' + line.choice + '\n';
      }
    }
  }
  return msg;
}
