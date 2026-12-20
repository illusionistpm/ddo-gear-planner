import { Injectable, Type, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

import { Item } from '../gear/item';
import { AnalyticsService } from '../shared/analytics.service';
import { AppUpdateService } from '../shared/app-update.service';

/** What the "Report a data problem" dialog starts with: the item, or the slot, it was opened from. */
export interface DataReportPrefill {
  item?: Item | null;
  slot?: string | null;
}

/** Where the dialog was opened from, for analytics. */
export type DataReportSource = 'toolbar' | 'account_menu' | 'item_preview' | 'suggestion_drawer';

/** The open dialog: its (lazily loaded) component and what it starts with. */
export interface OpenDataReport {
  component: Type<unknown>;
  prefill: DataReportPrefill;
}

/**
 * Opens and closes the "Report a data problem" dialog, which MainComponent
 * renders with ngComponentOutlet. The dialog - its form, and the request it
 * sends - is loaded on first use, so it adds nothing to the initial bundle.
 */
@Injectable({ providedIn: 'root' })
export class DataReportService {
  private readonly analytics = inject(AnalyticsService);
  private readonly updates = inject(AppUpdateService);
  private readonly openSubject = new BehaviorSubject<OpenDataReport | null>(null);
  /** Counts opens and closes, so a close while the component loads wins over the open. */
  private generation = 0;

  readonly open$: Observable<OpenDataReport | null> = this.openSubject.asObservable();

  async open(prefill: DataReportPrefill, source: DataReportSource): Promise<void> {
    const generation = ++this.generation;
    this.analytics.track('open_data_report', { source, prefilled: prefill.item ? 'item' : prefill.slot ? 'slot' : 'none' });
    const loaded = await this.updates.loadOnDemand('data_report', () => import('./data-report-dialog.component'));
    if (loaded && generation === this.generation) {
      this.openSubject.next({ component: loaded.DataReportDialogComponent, prefill });
    }
  }

  close(): void {
    this.generation++;
    this.openSubject.next(null);
  }
}
