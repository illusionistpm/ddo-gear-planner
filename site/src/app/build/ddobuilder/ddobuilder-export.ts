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
 * It finds an item by its exact name, so items come across whole. It never
 * compares an augment line with augment names: it takes the first augment for
 * the slot whose description contains every word of the line, a number
 * matching the value of an augment chosen by level. It drops the line's last
 * word (expecting the ML), and then a trailing "Enhancement".
 *
 * So an option is written as its first real affix - name, value, then bonus
 * type - with the ML last, the order of DDOBuilder's own examples ("Intimidate
 * +20 Enhancement (ML 32)"). DDOBuilder drops that trailing "Enhancement",
 * which few augment descriptions contain; written first, it stayed in the line
 * and failed the match ("+15 Enhancement Natural Armor" against "Natural Armor
 * bonus to AC"). Against DDOBuilder 2.0.0.87's data, this order places 588 of
 * the planner's 1069 coloured augments, where type-first placed 561. One
 * option goes wrong: "Doublestrike +15" places Quickblade rather than
 * Legendary Swordcrossed Topaz. A line DDOBuilder can't place leaves the slot
 * empty, which is safer than a wrong augment, so check the count of wrong
 * placements before changing the order again. Its importer would place most of
 * the rest only if it also matched names.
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
