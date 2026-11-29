/**
 * Reads the gear out of a DDOBuilder V2 save (.DDOBuild), Maetrim's desktop
 * character builder. The file is XML:
 *
 *   DDOBuilderCharacterData > Character > Life* > Build* > EquippedGear*
 *
 * A Life is a character (one reincarnation), a Build one of its level plans,
 * and each Build holds named gear sets, one of them active (ActiveGear). The
 * Character's ActiveLifeIndex and ActiveBuildIndex say which build was open.
 *
 * Each item in a gear set is saved whole - name, effects, augment slots - but
 * only the name and the chosen augments matter here: the planner has its own
 * copy of every item. An augment chosen by level ("Diamond of Constitution")
 * is saved as its name and an index into its level ladder, not a value; see
 * ddobuilder-augment-levels.json.
 */

/** DDOBuilder's element for each equipment slot, and the planner's slot. Cosmetics and arrows have no counterpart. */
export const DDOBUILDER_SLOTS: ReadonlyArray<readonly [string, string]> = [
  ['MainHand', 'Weapon'],
  ['OffHand', 'Offhand'],
  ['Helmet', 'Helm'],
  ['Goggles', 'Goggles'],
  ['Necklace', 'Necklace'],
  ['Trinket', 'Trinket'],
  ['Armor', 'Armor'],
  ['Cloak', 'Cloak'],
  ['Bracers', 'Bracers'],
  ['Belt', 'Belt'],
  ['Gloves', 'Gloves'],
  ['Ring1', 'Ring1'],
  ['Ring2', 'Ring2'],
  ['Boots', 'Boots'],
  ['Quiver', 'Quiver'],
];

export interface DdoBuilderAugment {
  /** DDOBuilder's name for the augment slot: "Blue", "IoD: Accessory: Claw Slot", "Mythic", "Reaper Ring"... */
  slotType: string;
  /** The augment chosen: "Diamond of Constitution", "Mythic Power Boost"... */
  name: string;
  /** For an augment chosen by level, which tier of its ladder; null otherwise. */
  levelIndex: number | null;
  /** For an augment whose value is typed in (a Mythic boost), the value; null otherwise. */
  value: number | null;
}

export interface DdoBuilderItem {
  /** The planner's slot name. */
  slot: string;
  name: string;
  augments: DdoBuilderAugment[];
}

export interface DdoBuilderFiligree {
  name: string;
  rare: boolean;
}

export interface DdoBuilderGearSet {
  /** "Maetrim Monk, level 30: Standard" - names the set where several are offered. */
  label: string;
  name: string;
  lifeName: string;
  buildLevel: number | null;
  items: DdoBuilderItem[];
  weaponFiligrees: DdoBuilderFiligree[];
  artifactFiligrees: DdoBuilderFiligree[];
}

export interface DdoBuilderFile {
  gearSets: DdoBuilderGearSet[];
  /** Index into gearSets of the set that was active in the build DDOBuilder had open; 0 if unknown. */
  activeIndex: number;
}

export class DdoBuilderFileError extends Error { }

/**
 * Parses a .DDOBuild file's text. Throws DdoBuilderFileError for text that
 * isn't one. Gear sets with nothing equipped are left out, as are sets saved
 * identically in several of a life's builds (DDOBuilder copies the gear into
 * each level plan), keeping the first.
 */
export function parseDdoBuilderFile(text: string): DdoBuilderFile {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.nodeName !== 'DDOBuilderCharacterData' || doc.getElementsByTagName('parsererror').length) {
    throw new DdoBuilderFileError("This isn't a DDOBuilder V2 build file (.DDOBuild).");
  }
  const character = child(root, 'Character');
  if (!character) {
    throw new DdoBuilderFileError('This DDOBuilder file has no character in it.');
  }
  const activeLife = intOf(childText(character, 'ActiveLifeIndex'));
  const activeBuild = intOf(childText(character, 'ActiveBuildIndex'));

  const gearSets: DdoBuilderGearSet[] = [];
  const seen = new Set<string>();
  let activeIndex = -1;
  children(character, 'Life').forEach((life, lifeIndex) => {
    const lifeName = childText(life, 'Name') || 'Unnamed character';
    children(life, 'Build').forEach((build, buildIndex) => {
      const buildLevel = intOf(childText(build, 'Level'));
      const activeGear = childText(build, 'ActiveGear');
      const isActiveBuild = lifeIndex === (activeLife ?? 0) && buildIndex === (activeBuild ?? 0);
      for (const gear of children(build, 'EquippedGear')) {
        const set = readGearSet(gear, lifeName, buildLevel);
        if (!set.items.length) {
          continue;
        }
        const key = JSON.stringify([lifeName, set.name, set.items, set.weaponFiligrees, set.artifactFiligrees]);
        const existing = seen.has(key);
        if (!existing) {
          seen.add(key);
          gearSets.push(set);
        }
        if (isActiveBuild && set.name === activeGear && activeIndex === -1) {
          activeIndex = existing ? gearSets.findIndex(other => sameSet(other, set)) : gearSets.length - 1;
        }
      }
    });
  });
  if (!gearSets.length) {
    throw new DdoBuilderFileError('This DDOBuilder file has no gear sets with items in them.');
  }
  return { gearSets, activeIndex: Math.max(0, activeIndex) };
}

function readGearSet(gear: Element, lifeName: string, buildLevel: number | null): DdoBuilderGearSet {
  const name = childText(gear, 'Name') || 'Gear';
  const items: DdoBuilderItem[] = [];
  for (const [tag, slot] of DDOBUILDER_SLOTS) {
    const element = child(gear, tag);
    const itemName = element ? childText(element, 'Name') : '';
    if (element && itemName) {
      items.push({ slot, name: itemName, augments: readAugments(element) });
    }
  }
  return {
    label: buildLevel === null ? `${lifeName}: ${name}` : `${lifeName}, level ${buildLevel}: ${name}`,
    name,
    lifeName,
    buildLevel,
    items,
    weaponFiligrees: readFiligrees(gear, 'Filigree'),
    artifactFiligrees: readFiligrees(gear, 'ArtifactFiligree'),
  };
}

function readAugments(item: Element): DdoBuilderAugment[] {
  const augments: DdoBuilderAugment[] = [];
  for (const augment of children(item, 'ItemAugment')) {
    const name = childText(augment, 'SelectedAugment');
    if (!name) {
      continue;
    }
    const levelIndex = intOf(childText(augment, 'SelectedLevelIndex'));
    const value = Number.parseFloat(childText(augment, 'Value'));
    augments.push({
      slotType: childText(augment, 'Type'),
      name,
      levelIndex: levelIndex !== null && levelIndex >= 0 ? levelIndex : null,
      value: Number.isFinite(value) ? value : null,
    });
  }
  return augments;
}

function readFiligrees(gear: Element, tag: string): DdoBuilderFiligree[] {
  return children(gear, tag)
    .map(filigree => ({ name: childText(filigree, 'Name'), rare: !!child(filigree, 'Rare') }))
    .filter(filigree => filigree.name);
}

function sameSet(a: DdoBuilderGearSet, b: DdoBuilderGearSet): boolean {
  return JSON.stringify([a.lifeName, a.name, a.items, a.weaponFiligrees, a.artifactFiligrees])
    === JSON.stringify([b.lifeName, b.name, b.items, b.weaponFiligrees, b.artifactFiligrees]);
}

// Direct children only: an item's augments carry <Name>s of their own.
function children(parent: Element, tag: string): Element[] {
  return Array.from(parent.children).filter(element => element.nodeName === tag);
}

function child(parent: Element, tag: string): Element | undefined {
  return children(parent, tag)[0];
}

function childText(parent: Element, tag: string): string {
  return child(parent, tag)?.textContent?.trim() ?? '';
}

function intOf(text: string): number | null {
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) ? value : null;
}
