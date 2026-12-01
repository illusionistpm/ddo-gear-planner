import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';

import sharedConstants from '../../../../shared/constants.json';
import { environment } from '../../environments/environment';
import { Affix } from '../affixes/affix';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { sortSlotsForDisplay } from '../gear/slot-display';
import { EquippedService } from '../planner/equipped.service';
import { AnalyticsService } from '../shared/analytics.service';
import { ListDialogComponent } from '../shopping-list/list-dialog.component';
import { TypeaheadComponent, TypeaheadResult } from '../typeahead/typeahead.component';
import { DataReportPrefill, DataReportService } from './data-report.service';

// From shared/constants.json (see its README): the Worker refuses anything longer.
export const MAX_REPORT_MESSAGE_LENGTH = sharedConstants.maxReportMessageLength;
export const MAX_REPORT_CONTACT_LENGTH = sharedConstants.maxReportContactLength;
const MAX_REPORT_FIELD_LENGTH = sharedConstants.maxReportFieldLength;

/** What POST /api/reports takes (worker/src/routes/reports.ts). */
export interface DataReportRequest {
  itemName?: string;
  slot?: string;
  affix?: string;
  message: string;
  pageUrl: string;
  contact?: string;
}

type Status = 'editing' | 'sending' | 'sent' | 'error';

/** A slot as a report names it: an item's data is the same in either ring slot, so Ring1 and Ring2 are just Ring. */
export function reportSlotName(slot: string): string {
  return slot.replace(/^Ring\d$/, 'Ring');
}

/**
 * "Report a data problem": which item (one of the build's, any item by
 * search, or none), optionally which of its stats, what's wrong, and an
 * optional private contact. The page's URL goes along, so the build can be
 * opened as the reporter saw it. Sent to the Worker, which files it as a
 * GitHub issue - everything but the contact is public there.
 *
 * Loaded lazily, by DataReportService, which MainComponent renders.
 */
@Component({
  selector: 'app-data-report-dialog',
  templateUrl: './data-report-dialog.component.html',
  styleUrls: ['../shared/list-dialog-parts.css', '../shared/pill-button.css', './data-report-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ListDialogComponent, TypeaheadComponent]
})
export class DataReportDialogComponent implements OnInit, OnDestroy {
  @Input() prefill: DataReportPrefill = {};

  private readonly reports = inject(DataReportService);
  private readonly http = inject(HttpClient);
  private readonly gearDb = inject(GearDbService);
  private readonly equipped = inject(EquippedService);
  private readonly analytics = inject(AnalyticsService);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private request?: Subscription;

  readonly maxMessageLength = MAX_REPORT_MESSAGE_LENGTH;
  readonly maxContactLength = MAX_REPORT_CONTACT_LENGTH;

  /** The build's equipped items, offered ahead of the search. */
  equippedItems: Item[] = [];
  /** Every item, for the search. */
  allItems: Item[] = [];
  slots: string[] = [];

  item: Item | null = null;
  notAboutItem = false;
  slot = '';
  affix = '';
  message = '';
  contact = '';

  status: Status = 'editing';
  errorMessage = '';
  /** Set once Send is pressed with no message, to say so. */
  triedEmpty = false;

  ngOnInit(): void {
    const slots = sortSlotsForDisplay(this.gearDb.getSlots());
    this.slots = [...new Set(slots.map(reportSlotName))];
    // Ring2's items are copies of Ring1's: one of each is enough to search.
    const names = new Set<string>();
    this.allItems = slots.flatMap(slot => this.gearDb.getGearBySlot(slot)).filter(item => !names.has(item.name) && !!names.add(item.name));

    const seen = new Set<string>();
    const snapshot = this.equipped.getSlotsSnapshot();
    for (const slot of sortSlotsForDisplay([...snapshot.keys()])) {
      const item = snapshot.get(slot);
      if (item && !seen.has(item.name)) {
        seen.add(item.name);
        this.equippedItems.push(item);
      }
    }

    if (this.prefill.item) {
      this.chooseItem(this.prefill.item);
    } else if (this.prefill.slot) {
      this.slot = reportSlotName(this.prefill.slot);
    }
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  get sending(): boolean {
    return this.status === 'sending';
  }

  /** The chosen item's own stats, to narrow the report to one. */
  get affixOptions(): string[] {
    return [...new Set((this.item?.affixes ?? []).map(affix => this.describeAffix(affix)))];
  }

  describeAffix(affix: Affix): string {
    const value = affix.hasRealType() ? `${affix.value > 0 ? '+' : ''}${affix.value} ${affix.type}` : '';
    return `${affix.name} ${value}`.trim();
  }

  itemSlotLabel(item: Item): string {
    return reportSlotName(item.slot);
  }

  isChosen(item: Item): boolean {
    return this.item?.name === item.name;
  }

  chooseItem(item: Item): void {
    this.item = item;
    this.notAboutItem = false;
    this.slot = reportSlotName(item.slot);
    this.affix = '';
    this.cdr.markForCheck();
  }

  clearItem(): void {
    this.item = null;
    this.affix = '';
  }

  setNotAboutItem(on: boolean): void {
    this.notAboutItem = on;
    if (on) {
      this.clearItem();
    }
  }

  onSearchSelected = (result: TypeaheadResult): void => {
    const item = result instanceof Item
      ? result
      : this.allItems.find(candidate => candidate.name === ('original' in result ? result.original : result.name));
    if (item) {
      this.chooseItem(item);
    }
  };

  searchResultFormatter = (result: TypeaheadResult): string =>
    result instanceof Item ? `${result.name} (${reportSlotName(result.slot)})` : result.name;

  send(): void {
    if (this.sending) {
      return;
    }
    const message = this.message.trim();
    if (!message) {
      this.triedEmpty = true;
      return;
    }
    const body: DataReportRequest = { message, pageUrl: this.document.location.href };
    if (this.item && !this.notAboutItem) {
      body.itemName = this.item.name.slice(0, MAX_REPORT_FIELD_LENGTH);
      if (this.affix) {
        body.affix = this.affix.slice(0, MAX_REPORT_FIELD_LENGTH);
      }
    }
    if (this.slot) {
      body.slot = this.slot;
    }
    if (this.contact.trim()) {
      body.contact = this.contact.trim();
    }

    this.status = 'sending';
    this.errorMessage = '';
    this.request = this.http.post<{ id: number }>(`${environment.apiBaseUrl}/api/reports`, body).subscribe({
      next: () => {
        this.status = 'sent';
        this.track('sent', body);
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        this.status = 'error';
        this.errorMessage = error instanceof HttpErrorResponse && error.status === 429
          ? 'You\'ve sent several reports in the last hour. Please try again later.'
          : 'The report couldn\'t be sent. Check your connection and try again.';
        this.track('failed', body);
        this.cdr.markForCheck();
      }
    });
  }

  close(): void {
    this.reports.close();
  }

  private track(outcome: string, body: DataReportRequest): void {
    this.analytics.track('send_data_report', {
      outcome, has_item: !!body.itemName, has_affix: !!body.affix, has_slot: !!body.slot, has_contact: !!body.contact
    });
  }
}
