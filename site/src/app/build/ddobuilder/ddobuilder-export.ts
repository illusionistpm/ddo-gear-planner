import { CraftableOption } from '../../gear/craftable-option';
import { isAugmentSystemName, isCraftingSlotAvailable } from '../../gear/augment-slots';
import { FiligreeChoice } from '../../gear/filigree';
import { Item } from '../../gear/item';
import { DdoBuilderNames } from './ddobuilder-names.service';

/** The filigrees that count in each host, in slot order (FiligreeLoadoutService.getShown). */
export interface DdoBuilderFiligrees {
  weapon: ReadonlyArray<FiligreeChoice>;
  artifact: ReadonlyArray<FiligreeChoice>;
}

const NO_FILIGREES: DdoBuilderFiligrees = { weapon: [], artifact: [] };

/**
 * The gear as text for DDOBuilder V2's "Import from clipboard" (its Equipment
 * pane), which reads one line per item and one per augment under it, then the
 * filigrees:
 *
 *   Weapon: Handwraps of the Hound
 *    - Blue Augment Slot: Sapphire of Dodge (ML 28)
 *   Filigree 1: Angelic Wings: +1 Charisma (Rare)
 *   Artifact Filigree 1: Celerity: +1 Dexterity
 *
 * It finds an item by its exact name, and an augment or filigree by
 * DDOBuilder's own name, which `names` gives for the planner's options
 * (generated from DDOBuilder's data by tools/ddobuilder-names). The "(ML n)"
 * picks the level of an augment chosen by level - DDOBuilder has one "Sapphire
 * of Dodge" where the planner has one per value.
 *
 * An option `names` doesn't cover (or every option, before the names have
 * loaded) is written as its first real affix, which DDOBuilder matches against
 * the words of augment names and descriptions (ddoBuilderAugmentText).
 * Filigrees go only by name, so without the names they're left out.
 *
 * Augment lookup by name, the slot named on the line, and the Quiver and
 * filigree lines need a DDOBuilder with the clipboard import from
 * github.com/Maetrim/DDOBuilderV2/issues/515. Earlier versions skip the lines
 * they don't read, and place no augment by name.
 *
 * DDOBuilder takes the slot label up to the line's first colon, so slot names
 * lose their colons. A blank line would end its import, so there are none.
 */
export function ddoBuilderGearText(
  slots: Iterable<readonly [string, Item | null]>,
  filigrees: DdoBuilderFiligrees = NO_FILIGREES,
  names: DdoBuilderNames | null = null
): string {
  const lines: string[] = [];
  for (const [slot, item] of slots) {
    if (!item) {
      continue;
    }
    lines.push(`${slot}: ${item.name}`);
    for (const craftable of item.crafting ?? []) {
      const option = craftable.selected;
      if (!option?.getParamDescription() || !isCraftingSlotAvailable(item, craftable)) {
        continue;
      }
      const system = craftable.selectedCraftingSystemName || craftable.name;
      const slotName = system.replace(/:/g, ' -');
      lines.push(` - ${slotName}: ${ddoBuilderAugmentName(system, option, names) ?? ddoBuilderAugmentText(option)}`);
    }
  }
  if (names) {
    filigreeLines('Filigree', filigrees.weapon, names, lines);
    filigreeLines('Artifact Filigree', filigrees.artifact, names, lines);
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

/** "Sapphire of Dodge (ML 28)": DDOBuilder's name for the option, or null if `names` has none. */
export function ddoBuilderAugmentName(system: string, option: CraftableOption, names: DdoBuilderNames | null): string | null {
  const table = names?.augments[isAugmentSystemName(system) ? 'coloured' : system];
  const entry = table?.[option.getParamDescription()];
  if (!entry) {
    return null;
  }
  const [name, ml] = typeof entry === 'string' ? [entry, option.ml] : entry;
  return name + (ml ? ` (ML ${ml})` : '');
}

/**
 * "Constitution +14 Enhancement (ML 32)": an option as DDOBuilder matches it by its words. The
 * bonus type goes last, as in DDOBuilder's own examples, because it drops a trailing "Enhancement",
 * which few augment descriptions contain. Against DDOBuilder 2.0.0.87 that places 588 of the 1069
 * coloured options rather than 561, at the cost of one wrong one ("Doublestrike +15" places
 * Quickblade); a wrong augment is worse than an empty slot, so count both before reordering.
 */
export function ddoBuilderAugmentText(option: CraftableOption): string {
  const affix = option.affixes.find(candidate => candidate.type !== 'Bool');
  if (!affix) {
    return option.describe(true, false);
  }
  return `${affix.name} +${affix.value} ${affix.type}` + (option.ml ? ` (ML ${option.ml})` : '');
}

/** "Filigree 3: Angelic Wings: +1 Charisma (Rare)", numbered by slot; one DDOBuilder has no name for is left out. */
function filigreeLines(label: string, choices: ReadonlyArray<FiligreeChoice>, names: DdoBuilderNames, lines: string[]) {
  choices.forEach((choice, index) => {
    const name = names.filigrees[choice.name];
    if (name) {
      lines.push(`${label} ${index + 1}: ${name}${choice.rare ? ' (Rare)' : ''}`);
    }
  });
}
