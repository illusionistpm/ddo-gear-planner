import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';

import { AffixDescriptionService } from '../affixes/affix-description.service';
import { AffixService } from '../affixes/affix.service';
import { buildAffixTypeaheadEntries } from '../affixes/affix-typeahead';
import { GearDbService } from '../gear/gear-db.service';
import { EquippedService } from '../planner/equipped.service';
import { AnalyticsService } from '../shared/analytics.service';
import { TypeaheadEntry, TypeaheadResult } from '../typeahead/typeahead.component';

/**
 * The banned affixes, at the foot of the goals list: where bans are seen, lifted and made. Ban an
 * affix opens a search of its own, so the goal search above only ever tracks. With nothing banned
 * the row is just that link, and only where the list offers it (`offerBan`).
 */
@Component({
  selector: 'app-banned-affixes',
  templateUrl: './banned-affixes.component.html',
  styleUrls: ['./banned-affixes.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class BannedAffixesComponent implements OnInit, OnDestroy {
  /** Whether to offer Ban an affix with nothing banned yet: not in the intro, nor an empty list. */
  @Input() offerBan = true;

  /** The banned affixes, in the order banned. */
  banned: string[] = [];
  /** The ban search is open in place of its link. */
  searching = false;
  /** What the last ban did, for screen readers: the chip lands in a list they may not be reading. */
  announcement = '';
  private allAffixes?: TypeaheadEntry[];
  private subscription?: Subscription;

  constructor(
    private equipped: EquippedService,
    private analytics: AnalyticsService,
    private gearDB: GearDbService,
    private affixSvc: AffixService,
    private affixDescriptions: AffixDescriptionService,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>
  ) { }

  ngOnInit() {
    this.subscription = this.equipped.getBannedAffixesObservable().subscribe(banned => {
      this.banned = Array.from(banned);
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }

  /** Every affix, built the first time the search opens: most visits never ban anything. */
  get affixSource(): TypeaheadEntry[] {
    return this.allAffixes ??= buildAffixTypeaheadEntries(this.gearDB.getAllAffixes(), this.affixSvc);
  }

  openSearch() {
    void this.affixDescriptions.load();
    this.searching = true;
    this.announcement = '';
  }

  /** Closes the search, back to its link. */
  closeSearch() {
    this.searching = false;
    this.cdr.detectChanges();
    this.focus('.banned-affixes-add');
  }

  /** Escape out of an empty search closes it; with text in it, the typeahead's own Escape comes first. */
  onSearchKeydown(event: KeyboardEvent) {
    const input = this.host.nativeElement.querySelector<HTMLInputElement>('.banned-affixes-search input');
    if (event.key === 'Escape' && !input?.value) {
      event.preventDefault();
      this.closeSearch();
    }
  }

  /** What a pick would do, under its name: banning a goal stops tracking it. */
  readonly describeResult = (result: TypeaheadResult) => {
    const name = resultName(result);
    const description = this.affixDescriptions.describe({ name });
    const note = this.equipped.isBannedAffix(name) ? 'Already banned.'
      : this.equipped.isImportantAffix(name) ? 'Tracked: banning it stops tracking it.' : '';
    return [note, description].filter(Boolean).join(' ');
  };

  readonly onPick = (result: TypeaheadResult) => {
    const name = resultName(result);
    if (this.equipped.banAffix(name)) {
      this.analytics.track('ban_affix', { source: 'banned_list' });
    }
    this.announcement = `Banned ${name}`;
    this.closeSearch();
  };

  unban(name: string) {
    const index = this.banned.indexOf(name);
    if (this.equipped.unbanAffix(name)) {
      this.analytics.track('unban_affix', { source: 'banned_list' });
    }
    this.announcement = `Unbanned ${name}`;
    // The chip is gone: focus moves to the next one, the one before, or Ban an affix.
    this.cdr.detectChanges();
    const buttons = this.host.nativeElement.querySelectorAll<HTMLElement>('.banned-affix-unban');
    if (buttons.length) {
      buttons[Math.min(index, buttons.length - 1)].focus({ preventScroll: true });
    } else {
      this.focus('.banned-affixes-add');
    }
  }

  private focus(selector: string) {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }
}

function resultName(result: TypeaheadResult): string {
  return 'original' in result ? result.original : result.name;
}
