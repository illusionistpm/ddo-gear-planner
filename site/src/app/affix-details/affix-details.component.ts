import { NgClass, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, OnInit } from '@angular/core';
import { combineLatest, Subscription } from 'rxjs';

import { AffixDetails } from '../affixes/affix-ui.service';
import { EquippedService } from '../planner/equipped.service';
import { AnalyticsService } from '../shared/analytics.service';

/**
 * The body of an affix's or crafting option's details: what it does in DDO Wiki's words, then its
 * labelled lists (a compound's parts, what an option grants), then a link to the wiki. Shown in an
 * affix name's popover or tap panel (AffixNameComponent) and in the crafting picker.
 *
 * With `actions`, it's also where an affix is tracked and banned: a heart and a ban for the affix
 * it's about, and for each part that is one affix (not "All abilities", which is many). Parts that
 * are goals, or banned, are marked as the card's own rows are, so a compound says which of its
 * parts the build cares about.
 */
@Component({
    selector: 'app-affix-details',
    templateUrl: './affix-details.component.html',
    styleUrls: ['./affix-details.component.css'],
    imports: [NgClass, NgTemplateOutlet],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: block' }
})
export class AffixDetailsComponent implements OnInit, OnDestroy {
  @Input({ required: true }) details!: AffixDetails;
  /** Name what's described: on in a popover or the picker, off under the row that already names it. */
  @Input() heading = false;
  /** Offer Track and Ban. Off in the crafting picker's list, which is for choosing an option. */
  @Input() actions = false;

  private subscription?: Subscription;

  constructor(private equipped: EquippedService, private analytics: AnalyticsService, private cdr: ChangeDetectorRef) {
  }

  ngOnInit() {
    // Parts are marked whether or not the card offers actions; either way the marks follow the goals.
    this.subscription = combineLatest([
      this.equipped.getImportantAffixesObservable(), this.equipped.getBannedAffixesObservable()
    ]).subscribe(() => this.cdr.markForCheck());
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }

  get wikiUrl(): string {
    return 'https://ddowiki.com/index.php?search=' + encodeURIComponent(this.details.wikiName);
  }

  isTracked(affix: string | undefined): boolean {
    return !!affix && this.equipped.isImportantAffix(affix);
  }

  isBanned(affix: string | undefined): boolean {
    return !!affix && this.equipped.isBannedAffix(affix);
  }

  toggleTracked(affix: string, part: boolean) {
    const tracking = !this.isTracked(affix);
    this.equipped.toggleImportantAffix(affix);
    if (tracking) {
      this.analytics.track('select_affix', { selection_source: part ? 'affix_details_part' : 'affix_details', added_affix_count: 1 });
    }
  }

  toggleBanned(affix: string, part: boolean) {
    const source = part ? 'affix_details_part' : 'affix_details';
    if (this.isBanned(affix)) {
      if (this.equipped.unbanAffix(affix)) {
        this.analytics.track('unban_affix', { source });
      }
    } else if (this.equipped.banAffix(affix)) {
      this.analytics.track('ban_affix', { source });
    }
  }
}
