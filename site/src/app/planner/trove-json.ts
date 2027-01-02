import type { UserItemLocation } from './user-gear.service';

/**
 * Reads the JSON files Dungeon Helper's Trove plugin keeps up to date as you play:
 * one folder per server, holding a folder per account (named by a hash of the
 * subscription), which holds `<Character>-<id>-inventory.json` and `-bank.json`
 * for each character and one `account.json` for the shared banks.
 *
 * Dungeon Helper 5 writes them under %LOCALAPPDATA%\DungeonHelperData\plugins\Trove,
 * Dungeon Helper 4 under %APPDATA%\Dungeon Helper\plugins\Trove. Both layouts are read:
 * DH5's banks list their items once, at bank level, where DH4's nest them in tabs
 * and pages. Unlike the CSV export, these say which items a character is wearing.
 */

/** One file the player chose: its name, its path inside the chosen folder, its text. */
export interface TroveJsonFile {
  name: string;
  /** webkitRelativePath when picked as a folder; may be empty. */
  path: string;
  text: string;
}

export interface TroveRow {
  itemName: string;
  location: UserItemLocation;
}

/** A character the files cover, and when Trove last saw them. */
export interface TroveCharacter {
  name: string;
  /** A short form of the subscription hash: characters on other accounts can't trade. */
  account?: string;
  /** The server they're on, when the files say (a CSV export doesn't): another server can have the same name. */
  server?: string;
  /** ISO time of the character's newest file, when the files say. */
  lastUpdated?: string;
}

/** An augment (or other crafting piece) in one of a worn item's slots. */
export interface TroveWornAugment {
  /** Trove's name for the slot: "Green Augment Slot", "Isle of Dread: Fang Slot (Weapon)". */
  socket: string;
  name: string;
  /** What it does, as the game words it: Green Steel's bonuses are only here. */
  description?: string;
}

/** An item a character is wearing, with what's slotted in it. */
export interface TroveWornItem {
  character: string;
  account?: string;
  /** Trove's name for the slot it's in: "Head", "First Finger", "Rune Arm". */
  slot: string;
  name: string;
  minimumLevel?: number;
  minorArtifact?: boolean;
  augments: TroveWornAugment[];
  /** Every augment slot's name, in order, filled or not: an Essence Crafted item's colours. */
  sockets?: string[];
  /**
   * Its effects' names, as the game lists them: "Resistance +11", "Legendary Dust". What an
   * Essence Crafted item was made with, or what Sealed in Fire unsealed, is only here.
   */
  effects?: string[];
  /** The set an upgrade (Lost Purpose and the like) added, or the set the item comes with. */
  setBonus?: string;
  /** Its filigree slots in order: a filigree's name, or null for an empty slot. */
  filigrees: Array<string | null>;
}

export interface TroveJsonResult {
  rows: TroveRow[];
  /** What each character is wearing. */
  worn: TroveWornItem[];
  characters: TroveCharacter[];
  server?: string;
  /** How many snapshot files were read. */
  fileCount: number;
}

/** Shared banks belong to no one character; the CSV export writes "-" for them too. */
export const SHARED_CHARACTER = '-';

/** The location written for a worn item. Its slot goes in `slot`. */
export const EQUIPPED_LOCATION = 'Equipped';

const SNAPSHOT_FILE = /^(?:account|.+-(?:bank|inventory))\.json$/i;

/** Whether a file is one of Trove's snapshots, by its name. */
export function isTroveSnapshotName(name: string): boolean {
  return SNAPSHOT_FILE.test(name);
}

export class TroveJsonError extends Error { }

/** The subscription hash, shortened: enough to tell a player's accounts apart. */
export function shortAccount(hash: unknown): string | undefined {
  return typeof hash === 'string' && hash.trim() ? hash.trim().slice(0, 12) : undefined;
}

/** "BtA" / "BtC", as the CSV export writes them, or nothing for an unbound item. */
export function troveBinding(binding: unknown): string | undefined {
  if (binding === 'BoundToCharacter' || binding === 'BtC') {
    return 'BtC';
  }
  if (binding === 'BoundToAccount' || binding === 'BtA') {
    return 'BtA';
  }
  return undefined;
}

/** The export's names, as the planner's data spells them. Shared with the CSV import. */
export function normalizeTroveItemName(name: string): string {
  // '+6Drow Scimitar' and the like are the Drow items.
  return name.replace(/^\+\d+Drow/, 'Drow');
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * The slot a worn item is in. EquipsTo lists every slot it can go in - both fingers, for a
 * ring - and Tab says which one it's in, oddly encoded: floor(slot flag / 20) + 1, where the
 * flags are EquipsToFlags' bits, in EquipsTo's order.
 */
export function equippedSlot(row: Json): string | undefined {
  const slots = Array.isArray(row['EquipsTo']) ? row['EquipsTo'].filter((s): s is string => typeof s === 'string') : [];
  if (slots.length <= 1) {
    return slots[0];
  }
  const flags = typeof row['EquipsToFlags'] === 'number' ? row['EquipsToFlags'] : 0;
  const tab = row['Tab'];
  const bits: number[] = [];
  for (let bit = 1; bit > 0 && bit <= flags; bit *= 2) {
    if (flags & bit) {
      bits.push(bit);
    }
  }
  if (bits.length === slots.length && typeof tab === 'number') {
    const index = bits.findIndex(bit => Math.floor(bit / 20) + 1 === tab);
    if (index >= 0) {
      return slots[index];
    }
  }
  return slots.join(' or ');
}

function itemRows(items: unknown, base: Omit<UserItemLocation, 'tab'>, tabOf: (row: Json) => string): TroveRow[] {
  if (!Array.isArray(items)) {
    return [];
  }
  const rows: TroveRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) {
      continue;
    }
    const name = text(item['Name']);
    const quantity = typeof item['Quantity'] === 'number' ? item['Quantity'] : 1;
    if (!name || quantity <= 0) {
      continue;
    }
    const location: UserItemLocation = { ...base, tab: tabOf(item) };
    if (quantity > 1) {
      location.quantity = quantity;
    }
    const binding = troveBinding(item['Binding']);
    if (binding) {
      location.binding = binding;
    }
    if (base.location === 'Inventory' && item['Container'] === 'Equipped') {
      location.location = EQUIPPED_LOCATION;
      location.tab = '';
      const slot = equippedSlot(item);
      if (slot) {
        location.slot = slot;
      }
    }
    rows.push({ itemName: normalizeTroveItemName(name), location });
  }
  return rows;
}

function bankRows(bank: unknown, base: Omit<UserItemLocation, 'tab'>): TroveRow[] {
  if (!isRecord(bank)) {
    return [];
  }
  const tabs = isRecord(bank['Tabs']) ? bank['Tabs'] : {};
  const tabName = (id: unknown) => {
    const tab = (typeof id === 'string' || typeof id === 'number') ? tabs[String(id)] : undefined;
    return isRecord(tab) ? text(tab['Name']) ?? '' : '';
  };
  if (bank['Items'] !== undefined) {
    // Dungeon Helper 5: every item once, at bank level, naming its tab.
    const items = Array.isArray(bank['Items']) ? bank['Items'] : isRecord(bank['Items']) ? Object.values(bank['Items']) : [];
    return itemRows(items, base, row => text(row['TabName']) ?? tabName(row['TabIId']));
  }
  // Dungeon Helper 4: tabs, each with numbered pages of items.
  const rows: TroveRow[] = [];
  for (const tab of Object.values(tabs)) {
    if (!isRecord(tab) || !isRecord(tab['Pages'])) {
      continue;
    }
    const name = text(tab['Name']) ?? '';
    for (const page of Object.values(tab['Pages'])) {
      if (isRecord(page)) {
        rows.push(...itemRows(page['Items'], base, () => name));
      }
    }
  }
  return rows;
}

function wornItems(items: unknown, character: string, account: string | undefined): TroveWornItem[] {
  if (!Array.isArray(items)) {
    return [];
  }
  const worn: TroveWornItem[] = [];
  for (const item of items) {
    if (!isRecord(item) || item['Container'] !== 'Equipped') {
      continue;
    }
    const name = text(item['Name']);
    const slot = equippedSlot(item);
    if (!name || !slot) {
      continue;
    }
    const augments: TroveWornAugment[] = [];
    const sockets: string[] = [];
    for (const socket of Array.isArray(item['AugmentSlots']) ? item['AugmentSlots'] : []) {
      const effect = isRecord(socket) && isRecord(socket['Effect']) ? socket['Effect'] : null;
      const socketName = isRecord(socket) ? text(socket['Name']) : undefined;
      const augment = effect ? text(effect['Name']) : undefined;
      // Dungeon Helper 4 could list a slot twice.
      if (!socketName || augment && augments.some(a => a.socket === socketName && a.name === augment)) {
        continue;
      }
      sockets.push(socketName);
      if (!augment) {
        continue;
      }
      const description = text(effect!['Description']);
      augments.push({ socket: socketName, name: augment, ...(description ? { description } : {}) });
    }
    const effects = (Array.isArray(item['Effects']) ? item['Effects'] : [])
      .map(effect => isRecord(effect) ? text(effect['Name']) : undefined)
      .filter((effect): effect is string => !!effect);
    const filigrees = (Array.isArray(item['Filigrees']) ? item['Filigrees'] : [])
      .map(filigree => isRecord(filigree) ? text(filigree['Name']) ?? null : null);
    const minimumLevel = typeof item['MinimumLevel'] === 'number' ? item['MinimumLevel'] : undefined;
    const setBonus = text(item['SetBonus1Name']);
    worn.push({
      character,
      ...(account ? { account } : {}),
      slot,
      name: normalizeTroveItemName(name),
      ...(minimumLevel ? { minimumLevel } : {}),
      ...(item['MinorArtifact'] === true ? { minorArtifact: true } : {}),
      augments,
      ...(sockets.length ? { sockets } : {}),
      ...(effects.length ? { effects } : {}),
      ...(setBonus ? { setBonus } : {}),
      filigrees
    });
  }
  return worn;
}

interface ParsedSnapshot {
  file: TroveJsonFile;
  data: Json;
  server?: string;
  account?: string;
  /** The character's name; absent for account.json. */
  character?: string;
  lastUpdated?: string;
}

function parseSnapshot(file: TroveJsonFile): ParsedSnapshot {
  let data: unknown;
  try {
    data = JSON.parse(file.text.replace(/^\uFEFF/, ''));
  } catch {
    throw new TroveJsonError(`${file.name} isn't a Trove file the planner can read.`);
  }
  if (!isRecord(data)) {
    throw new TroveJsonError(`${file.name} isn't a Trove file the planner can read.`);
  }
  const isAccount = file.name.toLowerCase() === 'account.json';
  return {
    file,
    data,
    server: text(data['Server']),
    account: shortAccount(data['SubscriptionKeyHash']),
    character: isAccount ? undefined : text(data['Name']),
    lastUpdated: text(data['LastUpdated'])
  };
}

/** Of two copies of one snapshot (from Dungeon Helper 4's folder and 5's, say), the newer. */
function newer(a: ParsedSnapshot, b: ParsedSnapshot): ParsedSnapshot {
  if (!a.lastUpdated) {
    return b;
  }
  if (!b.lastUpdated) {
    return a;
  }
  return Date.parse(b.lastUpdated) > Date.parse(a.lastUpdated) ? b : a;
}

/**
 * Every item in the chosen files, with where it is. Files that aren't Trove snapshots are
 * skipped. Throws a TroveJsonError, with a message for the player, when there are none, when
 * one can't be read, or when they come from more than one server.
 */
export function parseTroveJson(files: readonly TroveJsonFile[]): TroveJsonResult {
  const snapshots = files.filter(file => isTroveSnapshotName(file.name)).map(parseSnapshot);
  if (!snapshots.length) {
    throw new TroveJsonError('No Trove files found there. Choose your server\'s folder inside Trove\'s folder.');
  }
  const servers = new Set(snapshots.map(s => s.server).filter((s): s is string => !!s));
  if (servers.size > 1) {
    throw new TroveJsonError(`Those files come from ${servers.size} servers (${[...servers].sort().join(', ')}). Choose one server's folder.`);
  }

  // One copy of each file per account, the newest.
  const byKey = new Map<string, ParsedSnapshot>();
  for (const snapshot of snapshots) {
    const key = `${snapshot.account ?? ''}/${snapshot.file.name.toLowerCase()}`;
    const seen = byKey.get(key);
    byKey.set(key, seen ? newer(seen, snapshot) : snapshot);
  }

  const rows: TroveRow[] = [];
  const worn: TroveWornItem[] = [];
  const characters = new Map<string, TroveCharacter>();
  for (const snapshot of byKey.values()) {
    const { data, account } = snapshot;
    const accountField = account ? { account } : {};
    if (!snapshot.character) {
      const base = { character: SHARED_CHARACTER, ...accountField };
      rows.push(...bankRows(data['SharedBank'], { ...base, location: 'SharedBank' }));
      rows.push(...bankRows(data['CraftingBank'], { ...base, location: 'SharedCrafting' }));
      continue;
    }
    const base = { character: snapshot.character, ...accountField };
    if (/-inventory\.json$/i.test(snapshot.file.name)) {
      rows.push(...itemRows(data['Inventory'], { ...base, location: 'Inventory' }, row =>
        typeof row['Tab'] === 'number' ? String(row['Tab']) : ''));
      worn.push(...wornItems(data['Inventory'], snapshot.character, account));
    } else {
      rows.push(...bankRows(data['PersonalBank'], { ...base, location: 'Bank' }));
      rows.push(...bankRows(data['ReincarnationBank'], { ...base, location: 'Reincarnation Cache' }));
    }
    const characterKey = `${account ?? ''}/${snapshot.character.toLowerCase()}`;
    const known = characters.get(characterKey);
    const lastUpdated = [known?.lastUpdated, snapshot.lastUpdated]
      .filter((t): t is string => !!t)
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    characters.set(characterKey, {
      name: snapshot.character,
      ...accountField,
      ...(snapshot.server ? { server: snapshot.server } : {}),
      ...(lastUpdated ? { lastUpdated } : {})
    });
  }

  return {
    rows,
    worn,
    characters: [...characters.values()].sort((a, b) => a.name.localeCompare(b.name)),
    server: [...servers][0],
    fileCount: byKey.size
  };
}
