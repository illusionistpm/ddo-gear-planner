import { CraftableOption } from '../../gear/craftable-option';
import { isCraftingSlotAvailable } from '../../gear/augment-slots';
import { Item } from '../../gear/item';

/**
 * The gear as text for DDOBuilder V2's "Import from clipboard" (its Equipment
 * pane), which reads one line per item and one per augment under it:
 *
 *   Weapon: Handwraps of the Hound
 *    - Red Augment Slot: +9 Enhancement Acid Damage (ML 32)
 *
 * It finds an item by its exact name, so items come across whole. It never
 * compares an augment line with augment names: it takes the first augment for
 * the slot whose description contains every word of the line, a number
 * matching the value of an augment chosen by level. It drops the line's last
 * word (expecting the ML), and then a trailing "Enhancement".
 *
 * So an option is written as its first real affix - value, bonus type, then
 * name - with the ML last. By name, DDOBuilder recognises none of the
 * planner's coloured augments; this way, about 45% (382 of 844, and 160 of the
 * 415 in DDOBuilder's example builds). The bonus type goes before the name so
 * DDOBuilder can't drop it: written after, "Charisma +3 Enhancement" lost its
 * "Enhancement" and matched the set augment Alluring Elocution ("+3 ... to
 * Charisma") instead of Diamond of Charisma - a wrong augment, where a line
 * DDOBuilder can't place just leaves the slot empty. Its importer would place
 * most of the rest only if it also matched names.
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

/** "+14 Enhancement Constitution (ML 32)": an option as DDOBuilder's clipboard import can match it. */
export function ddoBuilderAugmentText(option: CraftableOption): string {
  const affix = option.affixes.find(candidate => candidate.type !== 'Bool');
  if (!affix) {
    return option.describe(true, false);
  }
  return `+${affix.value} ${affix.type} ${affix.name}` + (option.ml ? ` (ML ${option.ml})` : '');
}
