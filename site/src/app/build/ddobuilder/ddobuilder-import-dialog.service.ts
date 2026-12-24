import { Injectable, Type, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

import { AppUpdateService } from '../../shared/app-update.service';

/** Where the import dialog was opened from, for analytics. */
export type DdoBuilderImportSource = 'non_gear_card' | 'start';

/** The open dialog: its (lazily loaded) component and where it was opened from. */
export interface OpenDdoBuilderImport {
  component: Type<unknown>;
  source: DdoBuilderImportSource;
}

/**
 * Opens and closes "Import from DDOBuilder", which the planner and the start page render with
 * ngComponentOutlet. The dialog - the parser, the gear matching and DDOBuilder's names - is
 * loaded on first use, so it adds nothing to the initial bundle.
 */
@Injectable({ providedIn: 'root' })
export class DdoBuilderImportDialogService {
  private readonly updates = inject(AppUpdateService);
  private readonly openSubject = new BehaviorSubject<OpenDdoBuilderImport | null>(null);
  /** Counts opens and closes, so a close while the component loads wins over the open. */
  private generation = 0;

  readonly open$: Observable<OpenDdoBuilderImport | null> = this.openSubject.asObservable();

  async open(source: DdoBuilderImportSource): Promise<void> {
    const generation = ++this.generation;
    const loaded = await this.updates.loadOnDemand('ddobuilder_import', () => import('./ddobuilder-import-dialog.component'));
    if (loaded && generation === this.generation) {
      this.openSubject.next({ component: loaded.DdoBuilderImportDialogComponent, source });
    }
  }

  close(): void {
    this.generation++;
    this.openSubject.next(null);
  }
}
