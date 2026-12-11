import { Injectable } from '@angular/core';

/**
 * DDOBuilder's names for the planner's crafting options and filigrees, generated from
 * DDOBuilder's data files by tools/ddobuilder-names (see its README).
 */
export interface DdoBuilderNames {
  /**
   * Crafting system -> option key (CraftableOption.getParamDescription) -> augment, or [augment, ML
   * to write]. The coloured systems share `coloured`: a Blue slot takes Colorless augments too.
   */
  augments: Record<string, Record<string, string | [string, number]>>;
  /** Planner filigree name -> DDOBuilder's. */
  filigrees: Record<string, string>;
}

/**
 * Loads the names, which are their own chunk: only Copy for DDOBuilder needs them. The copy
 * itself has to be synchronous (Clipboard.copy), so the Share menu starts the load when it
 * opens and the copy uses whatever has arrived by the click.
 */
@Injectable({ providedIn: 'root' })
export class DdoBuilderNamesService {
  private names: DdoBuilderNames | null = null;
  private loading: Promise<DdoBuilderNames | null> | null = null;

  load(): Promise<DdoBuilderNames | null> {
    this.loading ??= import('./ddobuilder-names.json').then(
      module => this.names = module.default as unknown as DdoBuilderNames,
      () => {
        this.loading = null;  // a later open tries again
        return null;
      });
    return this.loading;
  }

  /** The names, or null if they haven't loaded (yet). */
  get(): DdoBuilderNames | null {
    return this.names;
  }
}
