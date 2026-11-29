import { CraftableOption } from '../../gear/craftable-option';
import { isCraftingSlotAvailable } from '../../gear/augment-slots';
import { Item } from '../../gear/item';

/**
 * The gear as text for DDOBuilder V2's "Import from clipboard" (its Equipment
 * pane), which reads one line per item and one per augment under it:
 *
 *   Weapon: Handwraps of the Hound
 *    - Red Augment Slot: Acid Damage +9 Enhancement (ML 32)
 *
 * It finds an item by its exact name, so items come across whole. It finds an
 * augment by matching the line's words against its augments' descriptions -
 * never their names - and takes a number as the value of an augment chosen by
 * level. So an option is written as its first real affix, value and bonus type,
 * with the ML last (DDOBuilder drops the last word, expecting it). Written that
 * way, DDOBuilder recognises about half the planner's coloured augments; by
 * name, none.
 *
 * DDOBuilder's reader has no Quiver line, and takes everything after a line's
 * first colon as the augment, so the Quiver is left out and slot names lose
 * their colons. A blank line would end its import, so there are none.
 */
export function ddoBuilderGearText(slots: Iterable<readonly [string, Item | null]>): string {
  const lines: string[] = [];
  for (const [slot, item] of slots) {
    if (!item || slot === 'Quiver') {
      continue;
    }
    lines.push(`${slot}: ${item.name}`);
    for (const craftable of item.crafting ?? []) {
      const option = craftable.selected;
      if (!option?.getParamDescription() || !isCraftingSlotAvailable(item, craftable)) {
        continue;
      }
      const slotName = (craftable.selectedCraftingSystemName || craftable.name).replace(/:/g, ' -');
      lines.push(` - ${slotName}: ${ddoBuilderAugmentText(option)}`);
    }
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

/** "Constitution +14 Enhancement (ML 32)": an option as DDOBuilder's clipboard import can match it. */
export function ddoBuilderAugmentText(option: CraftableOption): string {
  const affix = option.affixes.find(candidate => candidate.type !== 'Bool');
  if (!affix) {
    return option.describe(true, false);
  }
  return `${affix.name} +${affix.value} ${affix.type}` + (option.ml ? ` (ML ${option.ml})` : '');
}
