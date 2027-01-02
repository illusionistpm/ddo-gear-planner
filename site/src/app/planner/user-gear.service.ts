import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

import { CHARACTER_KEY, SERVER_KEY } from '../build/build-param-keys';
import { QueryParamRecord } from '../build/query-param-types';
import { ParamsAdapter, QueryParamsListener, QueryParamsService } from '../build/query-params.service';
import { CraftableOption } from '../gear/craftable-option';
import { classifyCraftSelection } from '../gear/crafting-acquisition';
import {
  EQUIPPED_LOCATION, SHARED_CHARACTER, TroveCharacter, TroveRow, TroveWornItem, normalizeTroveItemName, shortAccount
} from './trove-json';


export interface UserItemLocation {
  character: string;
  location: string;
  tab: string;
  /** Copies in this spot, when the export says (exports without the column don't). */
  quantity?: number;
  /** "BtA" or "BtC" when bound; absent when unbound or not exported. */
  binding?: string;
  /** The account (a short form of its subscription hash) the copy is on, when known. */
  account?: string;
  /** The slot a worn copy is in ("Head", "First Finger"), when `location` is "Equipped". */
  slot?: string;
}

/** Rows of each kind an import kept. */
export interface TroveImportCounts {
  items: number;
  augments: number;
}

/**
 * How names are matched: case- and spacing-insensitively, as the export
 * sometimes doubles a space ("Spines of the Manticore:  Reflex").
 */
export function troveNameKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** What the last Trove import was: shown in the Owned Gear panel. */
export interface TroveImportInfo extends TroveImportCounts {
  /** The CSV's name, or for a folder the server it covers ("Thrane"). */
  fileName: string;
  /** When it was loaded, as an ISO timestamp. */
  loadedAt: string;
  /** 'folder' for Trove's own JSON files; absent for a CSV export (and imports before folders). */
  source?: 'folder';
}

/** The character a build is for: what's bound to someone else, or worn by someone else, isn't theirs. */
export interface BuildingFor {
  name: string;
  /** Which of this browser's accounts they're on. Never part of the build (see CHARACTER_KEY). */
  account?: string;
  server?: string;
}

/** The build params that say who a build is for. */
export function buildingForParams(target: BuildingFor | null): Record<string, string> {
  return target ? { [CHARACTER_KEY]: target.name, ...(target.server ? { [SERVER_KEY]: target.server } : {}) } : {};
}

export interface UserGearEntry {
  itemName: string;
  locations: UserItemLocation[];
}

/**
 * The gear the last Trove import found, kept in this browser, and the character the build is for,
 * which is part of the build: it travels in its URL and saves with it. The two are matched by
 * name and server, so a build keeps its character where there's no Trove data for them. AppComponent
 * injects this, so it exists before the first build loads.
 */
@Injectable({
  providedIn: 'root'
})
export class UserGearService implements QueryParamsListener {
  // Map of troveNameKey(name) to UserGearEntry - items, and augments and other
  // crafting pieces that are things in their own right.
  private userItems: Map<string, UserGearEntry> = new Map();
  private storageKey = 'ddo-user-gear';
  private importInfoKey = 'ddo-user-gear-import';
  private charactersKey = 'ddo-user-gear-characters';
  private wornElsewhereKey = 'ddo-user-gear-count-worn-elsewhere';
  private wornKey = 'ddo-user-gear-worn';
  private worn: TroveWornItem[] = [];
  private importInfo: TroveImportInfo | null = null;
  private characters: TroveCharacter[] = [];
  private buildingFor: BuildingFor | null = null;
  /** buildingFor, as the Trove data knows them: null when it doesn't. */
  private buildingForCharacter: TroveCharacter | null = null;
  private readonly params = new BehaviorSubject<QueryParamRecord | null>(null);
  private countWornElsewhere = true;
  private userItemsChangedSubject = new Subject<void>();
  readonly userItemsChanged$ = this.userItemsChangedSubject.asObservable();

  constructor(queryParams: QueryParamsService) {
    queryParams.register(this, this.params);
    queryParams.subscribe(this);
  }

  /** A build loaded, or a step through its history: it says who it's for, or no one. */
  updateFromParams(params: ParamsAdapter): void {
    const name = params.get(CHARACTER_KEY);
    const server = params.get(SERVER_KEY);
    this.setBuildingFor(name ? { name, ...(server ? { server } : {}) } : null);
  }

  setUserItems(items: { itemName: string, location: UserItemLocation }[], validNames: Set<string>,
      characters: TroveCharacter[] = charactersOf(items)) {
    this.userItems.clear();
    this.setCharacters(characters);
    for (const entry of items) {
      const key = troveNameKey(entry.itemName);
      if (!validNames.has(key)) continue;
      if (!this.userItems.has(key)) {
        this.userItems.set(key, { itemName: entry.itemName, locations: [] });
      }
      this.userItems.get(key)!.locations.push(entry.location);
    }
    this.saveToStorage();
    this.userItemsChangedSubject.next();
  }

  /**
   * Import user gear from a TroveExport.csv file.
   * Parses, normalizes, deduplicates, aggregates, and persists user gear.
   * Keeps rows naming one of `itemNames` or `craftingOptionNames` (both as
   * troveNameKey gives them) and returns how many of each it kept.
   */
  importFromTroveCsv(csvText: string, itemNames: ReadonlySet<string>,
      craftingOptionNames: ReadonlySet<string> = new Set()): TroveImportCounts {
    const lines = csvText.split(/\r?\n/).filter(l => l.trim().length > 0);
    const userItems: TroveRow[] = [];
    let quantityIndex = -1;
    let bindingIndex = -1;

    for (const line of lines) {
      // Parse CSV line (handles quoted fields)
      const match = line.match(/(?:"([^"]*)"|([^,]*))(,|$)/g);
      if (!match || match.length < 5) continue;
      const fields = match.map(f => f.replace(/^,|,$|"/g, '').trim());
      if (fields.length < 5) continue;
      if (fields[0] === 'SubscriptionHash') {
        // Newer exports add Quantity and Binding columns, named in the header.
        quantityIndex = fields.indexOf('Quantity');
        bindingIndex = fields.indexOf('Binding');
        continue;
      }
      const itemName = normalizeTroveItemName(fields[4]);
      const location: UserItemLocation = {
        character: fields[1],
        location: fields[2],
        tab: fields[3]
      };
      const account = shortAccount(fields[0]);
      if (account) {
        location.account = account;
      }
      const quantity = quantityIndex >= 0 ? Number.parseInt(fields[quantityIndex], 10) : NaN;
      if (quantity > 0) {
        location.quantity = quantity;
      }
      const binding = bindingIndex >= 0 ? fields[bindingIndex] : '';
      if (binding && binding !== 'None') {
        location.binding = binding;
      }
      userItems.push({ itemName, location });
    }
    return this.importRows(userItems, itemNames, craftingOptionNames);
  }

  /**
   * Replaces the gear with `rows` naming one of `itemNames` or `craftingOptionNames` (both as
   * troveNameKey gives them), and returns how many of each it kept. `characters` defaults to
   * those the rows name.
   */
  importRows(rows: readonly TroveRow[], itemNames: ReadonlySet<string>,
      craftingOptionNames: ReadonlySet<string> = new Set(), characters?: TroveCharacter[],
      worn: TroveWornItem[] = []): TroveImportCounts {
    // Only Trove's folder says what's worn: a CSV import forgets what an earlier folder said.
    this.worn = worn;
    this.writeStorage(this.wornKey, worn.length ? worn : null);
    const counts: TroveImportCounts = { items: 0, augments: 0 };
    const kept: TroveRow[] = [];
    for (const row of rows) {
      // Only equipment, augments and the like.
      const key = troveNameKey(row.itemName);
      const isItem = itemNames.has(key);
      if (!isItem && !craftingOptionNames.has(key)) continue;
      counts[isItem ? 'items' : 'augments']++;
      kept.push(row);
    }
    this.setUserItems(kept, new Set([...itemNames, ...craftingOptionNames]), characters ?? charactersOf(rows));
    return counts;
  }

  /**
   * Where the copies the character being built for can use are: every copy when none is chosen.
   * Undefined when there are none.
   */
  getItemLocations(itemName: string): UserItemLocation[] | undefined {
    const locations = this.userItems.get(troveNameKey(itemName))?.locations;
    if (!locations || !this.buildingForCharacter) {
      return locations;
    }
    const usable = locations.filter(location => this.isUsable(location));
    return usable.length ? usable : undefined;
  }

  /**
   * Whether the character being built for can use a copy. Not when it's on another account; not
   * when it's bound to another character; and, if the player says so, not when another
   * character is wearing it. Every copy counts when the Trove data doesn't have the character.
   */
  isUsable(location: UserItemLocation): boolean {
    const target = this.buildingForCharacter;
    if (!target) {
      return true;
    }
    if (target.account && location.account && target.account !== location.account) {
      return false;
    }
    if (location.character === SHARED_CHARACTER || location.character.toLowerCase() === target.name.toLowerCase()) {
      return true;
    }
    if (location.binding === 'BtC') {
      return false;
    }
    return this.countWornElsewhere || location.location !== EQUIPPED_LOCATION;
  }

  /** What a character is wearing, as the last folder import saw it: none after a CSV import. */
  getWornItems(character: { name: string, account?: string }): TroveWornItem[] {
    return this.worn.filter(item => sameCharacter(item.account ? { name: item.character, account: item.account } : { name: item.character },
      character));
  }

  /** The characters the last folder import saw wearing something. */
  getCharactersWithWornGear(): TroveCharacter[] {
    return this.characters.filter(character => this.getWornItems(character).length);
  }

  /** The characters the gear was imported from, by name. */
  getCharacters(): readonly TroveCharacter[] {
    return this.characters;
  }

  /** Every copy of an item, whoever the build in the planner is for. */
  getAllItemLocations(itemName: string): UserItemLocation[] | undefined {
    return this.userItems.get(troveNameKey(itemName))?.locations;
  }

  /** The character the build is for, whether or not the Trove data has them. */
  getBuildingFor(): BuildingFor | null {
    return this.buildingFor;
  }

  /** The character the build is for as the Trove data knows them, or null when it doesn't. */
  getBuildingForCharacter(): TroveCharacter | null {
    return this.buildingForCharacter;
  }

  /** Chooses the character the build is for, or none (null): every copy counts. An edit of the build, like any other. */
  setBuildingFor(target: BuildingFor | null): void {
    const current = this.buildingFor;
    if (current?.name === target?.name && current?.server === target?.server
      && (!target?.account || current?.account === target.account)) {
      return;
    }
    this.buildingFor = target ? {
      name: target.name,
      ...(target.account ? { account: target.account } : {}),
      ...(target.server ? { server: target.server } : {})
    } : null;
    this.matchBuildingFor();
    // The build first: what follows the gear asks whether the build has unsaved changes.
    this.params.next(buildingForParams(this.buildingFor));
    this.userItemsChangedSubject.next();
  }

  /** Whether gear another character is wearing counts as owned, when a character is chosen. */
  getCountWornElsewhere(): boolean {
    return this.countWornElsewhere;
  }

  setCountWornElsewhere(count: boolean): void {
    this.countWornElsewhere = count;
    this.writeStorage(this.wornElsewhereKey, count);
    this.userItemsChangedSubject.next();
  }

  /** Whether any copy is being worn: only Trove's folder says. */
  get knowsWornGear(): boolean {
    for (const entry of this.userItems.values()) {
      if (entry.locations.some(location => location.location === EQUIPPED_LOCATION)) {
        return true;
      }
    }
    return false;
  }

  private setCharacters(characters: TroveCharacter[]): void {
    this.characters = characters;
    this.writeStorage(this.charactersKey, characters);
    this.matchBuildingFor();
  }

  private matchBuildingFor(): void {
    const target = this.buildingFor;
    this.buildingForCharacter = target && (this.characters.find(character => sameCharacter(character, target)) ?? null);
  }

  private writeStorage(key: string, value: unknown): void {
    try {
      if (value === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(value));
      }
    } catch {
      // Storage full or unavailable: the choice lasts for this visit.
    }
  }

  /**
   * Where the trove has a crafting option chosen in `system`, when it is a thing
   * in its own right (an augment or named upgrade) rather than crafting done to
   * an item - whose name could otherwise match something else.
   */
  getCraftingOptionLocations(system: string, option: CraftableOption | null | undefined): UserItemLocation[] | undefined {
    const kind = classifyCraftSelection(system, option);
    return option?.name && (kind === 'augment' || kind === 'upgrade') ? this.getItemLocations(option.name) : undefined;
  }

  /** Whether the character being built for has a copy they can use (any copy, when none is chosen). */
  hasItem(itemName: string): boolean {
    return !!this.getItemLocations(itemName);
  }

  clear() {
    this.userItems.clear();
    this.importInfo = null;
    this.setCharacters([]);
    this.worn = [];
    localStorage.removeItem(this.wornKey);
    localStorage.removeItem(this.storageKey);
    localStorage.removeItem(this.importInfoKey);
    localStorage.removeItem(this.charactersKey);
    this.userItemsChangedSubject.next();
  }

  /** How many entries are loaded: items and augments together. */
  get size(): number {
    return this.userItems.size;
  }

  /** The last import, or null if none is recorded (or gear was loaded before this was kept). */
  getImportInfo(): TroveImportInfo | null {
    return this.importInfo;
  }

  /** Records where the gear just imported came from, and when. */
  recordImport(fileName: string, counts: TroveImportCounts, loadedAt = new Date(), source?: 'folder'): void {
    this.importInfo = { fileName, ...counts, loadedAt: loadedAt.toISOString(), ...(source ? { source } : {}) };
    try {
      localStorage.setItem(this.importInfoKey, JSON.stringify(this.importInfo));
    } catch {
      // Storage full or unavailable: the panel just won't say where it came from next visit.
    }
    this.userItemsChangedSubject.next();
  }

  saveToStorage() {
    const arr = Array.from(this.userItems.values());
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(arr));
    } catch {
      // Storage full or unavailable: keep what was imported for this visit.
    }
  }

  loadFromStorage() {
    try {
      const info = localStorage.getItem(this.importInfoKey);
      this.importInfo = info ? JSON.parse(info) as TroveImportInfo : null;
    } catch {
      this.importInfo = null;
    }
    this.characters = readJson<TroveCharacter[]>(this.charactersKey, Array.isArray) ?? [];
    this.matchBuildingFor();
    this.worn = readJson<TroveWornItem[]>(this.wornKey, Array.isArray) ?? [];
    this.countWornElsewhere = readJson<boolean>(this.wornElsewhereKey, v => typeof v === 'boolean') ?? true;
    const data = localStorage.getItem(this.storageKey);
    if (!data) return;
    try {
      const arr: UserGearEntry[] = JSON.parse(data);
      this.userItems.clear();
      for (const entry of arr) {
        this.userItems.set(troveNameKey(entry.itemName), entry);
      }
    } catch {
      // Corrupt or foreign data in storage: keep the empty collection.
    }
  }
}

function sameCharacter(a: BuildingFor, b: BuildingFor): boolean {
  return a.name.toLowerCase() === b.name.toLowerCase() && (!a.account || !b.account || a.account === b.account)
    && (!a.server || !b.server || a.server.toLowerCase() === b.server.toLowerCase());
}

/** The characters rows name, for a CSV export, which doesn't list them. Shared banks name none. */
export function charactersOf(rows: readonly TroveRow[]): TroveCharacter[] {
  const characters = new Map<string, TroveCharacter>();
  for (const { location } of rows) {
    if (!location.character || location.character === SHARED_CHARACTER) continue;
    const key = `${location.account ?? ''}/${location.character.toLowerCase()}`;
    if (!characters.has(key)) {
      characters.set(key, { name: location.character, ...(location.account ? { account: location.account } : {}) });
    }
  }
  return [...characters.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function readJson<T>(key: string, isValid: (value: unknown) => boolean): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    return isValid(value) ? value as T : null;
  } catch {
    return null;
  }
}
