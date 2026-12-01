import type { SharedGoalPackage } from '../affixes/affix-packages.service';
import { FILIGREE_HOSTS, FiligreeChoice, FiligreeHost } from '../gear/filigree';
import { Item } from '../gear/item';
import { findFiligreeHosts } from '../planner/filigree-loadout';
import { craftingLinesOf } from './gear-text';

export interface ForumBuild {
  /** The build's name; null or blank for an unnamed one. */
  name: string | null;
  /** The goal packages ("Basic", "Melee"), each standing for many goals, with any taken out (AffixPackagesService.describeGoalsForSharing). */
  goalPackages: ReadonlyArray<SharedGoalPackage>;
  /** The tracked goals no package accounts for, by name. */
  otherGoals: ReadonlyArray<string>;
  slots: ReadonlyMap<string, Item | null>;
  /** The filigrees each host shows (FiligreeLoadoutService.getShown). */
  filigree: Readonly<Record<FiligreeHost, ReadonlyArray<FiligreeChoice>>>;
  /** The link to the build: its short or canonical link, or the long ?b= URL (ShareLinkResolverService). */
  url: string;
}

const UNNAMED_BUILD = 'DDO Gear Planner build';

/**
 * The build as BBCode for a post on the DDO forums, which run XenForo:
 *
 *   [B]Tempest Ranger[/B]
 *   [B]Goals:[/B] Basic (without Deathblock, Undying), Ranged
 *   [B]Also tracking:[/B] Doublestrike, Dexterity
 *   [LIST]
 *   [*][B]Weapon:[/B] Bow of the Elements
 *   [LIST]
 *   [*]Red Augment Slot: Ruby of Doublestrike +6%
 *   [*]Filigree: Celerity: Dexterity (Rare)
 *   [/LIST]
 *   [*][B]Cloak:[/B] Sailcloth Cloak
 *   [/LIST]
 *   [URL=https://...]Open in DDO Gear Planner[/URL]
 *
 * The packages and the single goals get a line each, as the goals bar keeps
 * them apart: a reader can't tell "Melee", a bundle, from "Dexterity".
 * A nested [LIST] inside an item is how XenForo shows sub-bullets. Empty
 * slots, unchosen crafting slots and ones the item doesn't open are left out;
 * filigrees go under the item holding them.
 */
export function forumBuildText(build: ForumBuild): string {
  const lines = [`[B]${escapeBbCode(oneLine(build.name ?? '') || UNNAMED_BUILD)}[/B]`];
  const goalList = (goals: ReadonlyArray<string>) => goals.map(goal => escapeBbCode(oneLine(goal))).join(', ');
  if (build.goalPackages.length) {
    const named = build.goalPackages.map(pkg => pkg.without.length ? `${pkg.name} (without ${pkg.without.join(', ')})` : pkg.name);
    lines.push(`[B]Goals:[/B] ${goalList(named)}`);
  }
  if (build.otherGoals.length) {
    lines.push(`[B]Also tracking:[/B] ${goalList(build.otherGoals)}`);
  }

  const hosts = findFiligreeHosts(build.slots);
  const gear: string[] = [];
  for (const [slot, item] of build.slots) {
    if (!item) {
      continue;
    }
    gear.push(`[*][B]${escapeBbCode(slot)}:[/B] ${escapeBbCode(item.name)}`);
    const details = craftingLinesOf(item)
      .filter(line => line.choice && line.available)
      .map(line => `${line.name}: ${line.choice}`);
    for (const host of FILIGREE_HOSTS) {
      if (hosts[host]?.slot === slot) {
        details.push(...build.filigree[host].map(choice => 'Filigree: ' + choice.name + (choice.rare ? ' (Rare)' : '')));
      }
    }
    if (details.length) {
      gear.push('[LIST]', ...details.map(detail => `[*]${escapeBbCode(oneLine(detail))}`), '[/LIST]');
    }
  }
  if (gear.length) {
    lines.push('[LIST]', ...gear, '[/LIST]');
  }

  lines.push(`[URL=${bbCodeUrl(build.url)}]Open in DDO Gear Planner[/URL]`);
  return lines.join('\n') + '\n';
}

/**
 * Text that BBCode shows as written. Only an opening bracket can start a tag,
 * so each one goes inside XenForo's [PLAIN], which shows its content as is; a
 * lone ']' is plain text already.
 */
export function escapeBbCode(text: string): string {
  return text.replace(/\[/g, '[PLAIN][[/PLAIN]');
}

/** A list item or heading ends at a line break, so a stray one (in a build's name, say) becomes a space. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A URL for [URL=...]: a bracket would end the option early, so brackets are percent-encoded. */
function bbCodeUrl(url: string): string {
  return url.replace(/\[/g, '%5B').replace(/\]/g, '%5D');
}
