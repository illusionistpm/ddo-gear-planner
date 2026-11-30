import { Injectable } from '@angular/core';

import { GearDbService } from '../gear/gear-db.service';
import { AnalyticsService } from '../shared/analytics.service';
import { TroveImportCounts, UserGearService, troveNameKey } from './user-gear.service';

/**
 * Loads a TroveExport.csv - Dungeon Helper's Trove plugin's list of the gear a
 * player's characters own - into UserGearService, from either place that
 * offers it: the planner's Owned Gear panel and the start page.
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

  /** Whether the file is named as the plugin names it: a .csv. */
  isTroveFileName(name: string): boolean {
    return name.toLowerCase().endsWith('.csv');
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
