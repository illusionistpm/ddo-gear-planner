import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';

import sharedConstants from '../../../../shared/constants.json';
import { environment } from '../../environments/environment';
import { Affix } from '../affixes/affix';
import { isCraftingSlotAvailable } from '../gear/augment-slots';
import { CraftableOption } from '../gear/craftable-option';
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

/** What POST /api/reports answers: issueUrl once the report's GitHub issue opened in time. */
export interface DataReportResponse {
  id: number;
  issueUrl?: string;
}

/** Only a link to one of the project's own issues is shown. */
const ISSUE_URL_PATTERN = /^https:\/\/github\.com\/illusionistpm\/ddo-gear-planner\/issues\/\d+$/;

type Status = 'editing' | 'sending' | 'sent' | 'error';

/** One entry of "Which stat?": what it reads as, and what a report sends for it. */
export interface StatChoice {
  /** The select's value: unique across the groups. */
  id: string;
  label: string;
}

/** A crafting slot of the item, and the options it offers, for a report about one of them. */
export interface CraftingSlotChoice extends StatChoice {
  options: string[];
}

/** The choices "Which stat?" offers for an item, grouped as the select shows them. */
export interface StatChoices {
  /** Its own (permanent) affixes. */
  own: StatChoice[];
  /** What's chosen in its crafting slots: the build's choices, for an equipped item. */
  slotted: StatChoice[];
  /** Its crafting slots, each with the options it offers. */
  slots: CraftingSlotChoice[];
}

const NO_CHOICES: StatChoices = { own: [], slotted: [], slots: [] };

/** A slot as a report names it: an item's data is the same in either ring slot, so Ring1 and Ring2 are just Ring. */
export function reportSlotName(slot: string): string {
  return slot.replace(/^Ring\d$/, 'Ring');
}

/**
 * "Report a data problem": which item (one of the build's, any item by
 * search, or none), optionally which of its stats, what's wrong, and an
 * optional private contact. The page's URL goes along, so the build can be
 * opened as the reporter saw it. Sent to the Worker, which files it as a
 * GitHub issue - everything but the contact is public there - and links the
 * issue once it's sent, for the reporter to follow.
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
  /** The StatChoice id chosen in "Which stat?", or '' for none. */
  stat = '';
  /** For a crafting slot chosen there, which of its options, or '' for the slot as a whole. */
  craftOption = '';
  /** "Which stat?"'s choices for the chosen item, worked out when it's chosen. */
  statChoices: StatChoices = NO_CHOICES;
  message = '';
  contact = '';

  status: Status = 'editing';
  errorMessage = '';
  /** The sent report's GitHub issue, to follow it by, when the Worker opened one in time. */
  issueUrl: string | null = null;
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

  get hasStatChoices(): boolean {
    const { own, slotted, slots } = this.statChoices;
    return own.length + slotted.length + slots.length > 0;
  }

  /** The crafting slot chosen in "Which stat?", whose options can narrow the report further. */
  get chosenCraftingSlot(): CraftingSlotChoice | undefined {
    return this.statChoices.slots.find(choice => choice.id === this.stat);
  }

  /** What the report says the stat is: an affix, a slotted option, or a crafting slot and maybe one of its options. */
  get affix(): string {
    const slot = this.chosenCraftingSlot;
    if (slot) {
      return this.craftOption ? `${slot.label}: ${this.craftOption}` : slot.label;
    }
    const { own, slotted } = this.statChoices;
    return [...own, ...slotted].find(choice => choice.id === this.stat)?.label ?? '';
  }

  setStat(id: string): void {
    this.stat = id;
    this.craftOption = '';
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
    this.statChoices = statChoicesFor(item);
    this.setStat('');
    this.cdr.markForCheck();
  }

  clearItem(): void {
    this.item = null;
    this.statChoices = NO_CHOICES;
    this.setStat('');
  }

  setNotAboutItem(on: boolean): void {
    this.notAboutItem = on;
    if (on) {
      this.clearItem();
    }
  }

  onSearchSelected = (result: TypeaheadResult): void => {
    const name = result instanceof Item ? result.name : 'original' in result ? result.original : result.name;
    // The build's own copy, when it has one, carries what's slotted in it.
    const item = this.equippedItems.find(candidate => candidate.name === name)
      ?? (result instanceof Item ? result : this.allItems.find(candidate => candidate.name === name));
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
      const affix = this.affix;
      if (affix) {
        body.affix = affix.slice(0, MAX_REPORT_FIELD_LENGTH);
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
    this.request = this.http.post<DataReportResponse>(`${environment.apiBaseUrl}/api/reports`, body).subscribe({
      next: response => {
        this.status = 'sent';
        this.issueUrl = typeof response?.issueUrl === 'string' && ISSUE_URL_PATTERN.test(response.issueUrl) ? response.issueUrl : null;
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

/** A crafting slot's options as a report names them: each once, without the empty one. */
function describeOptions(options: ReadonlyArray<CraftableOption>): string[] {
  return [...new Set(options.filter(option => option.getParamDescription()).map(option => option.describe()))];
}

/** The item's own stats, what's slotted in its crafting, and the crafting slots it has as built. */
export function statChoicesFor(item: Item): StatChoices {
  const own = [...new Set(item.affixes.map(affix => describeAffix(affix)))]
    .map((label, i) => ({ id: `own:${i}`, label }));

  const slotted: StatChoice[] = [];
  const slots: CraftingSlotChoice[] = [];
  for (const craft of item.crafting ?? []) {
    // Only the slots the planner shows: not one a crafting choice adds (an alchemical tier's augment slot) while nothing chosen adds it.
    if (!isCraftingSlotAvailable(item, craft)) {
      continue;
    }
    if (craft.selected?.getParamDescription()) {
      const system = craft.selectedCraftingSystemName ? ` (${craft.selectedCraftingSystemName})` : '';
      slotted.push({ id: `slotted:${slotted.length}`, label: `${craft.name}${system}: ${craft.selected.describe()}` });
    }
    if (craft.hasCraftingSystemOptions()) {
      // A slot that takes a system first (Augment Slot 1): each system is a slot of its own here.
      for (const [system, options] of craft.getOptionsByCraftingSystem()) {
        slots.push({ id: `slot:${slots.length}`, label: `${craft.name} (${system})`, options: describeOptions(options) });
      }
    } else {
      slots.push({ id: `slot:${slots.length}`, label: craft.name, options: describeOptions(craft.options) });
    }
  }
  return { own, slotted, slots };
}

function describeAffix(affix: Affix): string {
  const value = affix.hasRealType() ? `${affix.value > 0 ? '+' : ''}${affix.value} ${affix.type}` : '';
  return `${affix.name} ${value}`.trim();
}
