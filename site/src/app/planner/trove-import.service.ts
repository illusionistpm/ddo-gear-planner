import { Injectable } from '@angular/core';

import { GearDbService } from '../gear/gear-db.service';
import { AnalyticsService } from '../shared/analytics.service';
import { TroveJsonError, TroveJsonFile, isTroveSnapshotName, parseTroveJson } from './trove-json';
import { TroveImportCounts, UserGearService, troveNameKey } from './user-gear.service';

/** Where Dungeon Helper 5 keeps Trove's files: a folder per server inside. Windows' file dialogs accept it pasted. */
export const TROVE_FOLDER_PATH = '%LOCALAPPDATA%\\DungeonHelperData\\plugins\\Trove';

/** A character's value in a list of them ("Building for", the start page's). */
export function characterKey(character: { name: string, account?: string }): string {
  return `${character.account ?? ''}/${character.name}`;
}

/** Why an import loaded nothing, in words for the player. The gear loaded before is kept. */
export class TroveImportError extends Error { }

/**
 * Loads what Dungeon Helper's Trove plugin knows of the gear a player's characters own into
 * UserGearService, from every place that offers it: the Owned Gear panel, the planner's
 * wrap-up and the shopping list. It reads either Trove's own folder of JSON files, which it
 * keeps up to date and which say what each character is wearing (preferred), or the CSV it
 * exports on request.
 */
@Injectable({
  providedIn: 'root'
})
export class TroveImportService {
  constructor(
    private readonly userGear: UserGearService,
    private readonly gearDb: GearDbService,
    private readonly analytics: AnalyticsService
  ) { }

  /** Whether the file is named as the plugin names its export: a .csv. */
  isTroveFileName(name: string): boolean {
    return name.toLowerCase().endsWith('.csv');
  }

  /**
   * Loads what the player chose: Trove's folder (or files from it), or a CSV export. A folder
   * may hold both - Dungeon Helper 5 exports the CSV next to the account folders - and then the
   * JSON wins, as it says more. Throws a TroveImportError when there's nothing to load.
   */
  async importFiles(files: readonly File[]): Promise<TroveImportCounts> {
    const snapshots = files.filter(file => isTroveSnapshotName(file.name));
    if (snapshots.length) {
      return this.importJsonFiles(snapshots);
    }
    const csv = files.find(file => this.isTroveFileName(file.name));
    if (csv) {
      return this.importFile(csv);
    }
    throw new TroveImportError(files.length === 1
      ? `${files[0].name} isn't a Trove file: choose your server's folder inside Trove's folder, or the CSV it exported.`
      : 'No Trove files found there: choose your server\'s folder inside Trove\'s folder.');
  }

  private async importJsonFiles(files: readonly File[]): Promise<TroveImportCounts> {
    // One at a time: a character's inventory alone can be a few megabytes.
    const read: TroveJsonFile[] = [];
    for (const file of files) {
      read.push({ name: file.name, path: file.webkitRelativePath ?? '', text: await readFileText(file) });
    }
    return this.importJson(read);
  }

  importJson(files: readonly TroveJsonFile[]): TroveImportCounts {
    let parsed;
    try {
      parsed = parseTroveJson(files);
    } catch (error) {
      throw error instanceof TroveJsonError ? new TroveImportError(error.message) : error;
    }
    const itemNames = new Set(this.gearDb.getAllItemNames().map(troveNameKey));
    const optionNames = new Set(this.gearDb.getTroveTrackableCraftingOptionNames().map(troveNameKey));
    const counts = this.userGear.importRows(parsed.rows, itemNames, optionNames, parsed.characters, parsed.worn);
    this.userGear.recordImport(parsed.server ?? 'your Trove folder', counts, new Date(), 'folder');
    this.analytics.track('import_trove_folder', {
      imported_item_count_bucket: countBucket(counts.items),
      imported_augment_count_bucket: countBucket(counts.augments),
      character_count_bucket: countBucket(parsed.characters.length)
    });
    return counts;
  }

  /** Reads the file and keeps the rows naming gear or augments the planner knows. */
  async importFile(file: File): Promise<TroveImportCounts> {
    return this.importText(await readFileText(file), file.name);
  }

  importText(text: string, fileName: string): TroveImportCounts {
    const itemNames = new Set(this.gearDb.getAllItemNames().map(troveNameKey));
    const optionNames = new Set(this.gearDb.getTroveTrackableCraftingOptionNames().map(troveNameKey));
    const counts = this.userGear.importFromTroveCsv(text, itemNames, optionNames);
    this.userGear.recordImport(fileName, counts);
    this.analytics.track('import_trove_csv', {
      imported_item_count_bucket: countBucket(counts.items),
      imported_augment_count_bucket: countBucket(counts.augments)
    });
    return counts;
  }
}

/** The file's text. FileReader rather than Blob.text(), which jsdom's specs lack. */
export function readFileText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    // readAsText always yields a string.
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Analytics' coarse count: 0, 1-10, 11-50, 51-100 or 101+. */
export function countBucket(count: number): string {
  if (count === 0) {
    return '0';
  }
  if (count <= 10) {
    return '1-10';
  }
  if (count <= 50) {
    return '11-50';
  }
  if (count <= 100) {
    return '51-100';
  }
  return '101+';
}
