import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit } from '@angular/core';
import { combineLatest, Subscription } from 'rxjs';

import { EquippedService } from '../planner/equipped.service';
import { GearDbService } from '../gear/gear-db.service';
import { AffixService } from '../affixes/affix.service';
import { buildAffixTypeaheadEntries } from '../affixes/affix-typeahead';
import { AffixDescriptionService } from '../affixes/affix-description.service';
import { AnalyticsService } from '../shared/analytics.service';
import { PlannerOnboardingService } from '../planner/planner-onboarding.service';
import { AffixPackagesService, BuildGoalsSummary } from '../affixes/affix-packages.service';
import { GoalsBarRevealSource, GoalsBarService } from '../planner/goals-bar.service';
import { NewBuildService } from '../start/new-build.service';

import { TypeaheadEntry, TypeaheadResult } from '../typeahead/typeahead.component';

/** How long "Added Doublestrike" stays under the bar after a pick. */
const SEARCH_STATUS_MS = 4000;

/**
 * The Build Goals bar, one row at the top of the Goals panel: what's tracked,
 * the guided setup on this build as it stands (role, stats, trance and the
 * rest), and a search for any single affix beyond those. Removing a goal is
 * done where it's listed, below; so is banning (BannedAffixesComponent), which this search
 * leaves alone: a pick here always tracks. On a phone the search folds behind an icon,
 * so the row stays one line until it's wanted (see the CSS).
 *
 * Above it, on a fresh build, sits the intro's "What is this build for?" step.
 */
@Component({
    selector: 'app-goals-bar',
    templateUrl: './goals-bar.component.html',
    styleUrls: ['./goals-bar.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class GoalsBarComponent implements OnInit, OnDestroy {
  public allAffixes: TypeaheadEntry[];

  onboardingActive = true;
  /** The intro's goals step is asked for (GoalsBarService) - shown only while onboarding is on. */
  introOpen = false;
  /** No focus chosen yet (only Basic, or nothing): the intro and the setup button point at the guided setup. */
  needsStart = true;
  summary: BuildGoalsSummary = { packages: [], otherCount: 0 };
  /** On a phone, the search has been unfolded over the row. Wider, it's always there. */
  searchOpen = false;
  /** What the last search pick did, shown under the bar for a moment. */
  lastSearchResult: { name: string; added: boolean } | null = null;

  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private subscriptions = new Subscription();

  constructor(
    private equipped: EquippedService,
    gearDB: GearDbService,
    affixSvc: AffixService,
    private analytics: AnalyticsService,
    private onboarding: PlannerOnboardingService,
    private affixPackages: AffixPackagesService,
    private goalsBar: GoalsBarService,
    private newBuild: NewBuildService,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
    private affixDescriptions: AffixDescriptionService
  ) {
    this.allAffixes = buildAffixTypeaheadEntries(gearDB.getAllAffixes(), affixSvc);
  }

  get introShown(): boolean {
    return this.introOpen && this.onboardingActive;
  }

  ngOnInit() {
    // Search results describe themselves; fetched now so they can by the time anyone types.
    void this.affixDescriptions.load();
    this.subscriptions.add(combineLatest([
      this.equipped.getImportantAffixesObservable(), this.equipped.getBannedAffixesObservable()
    ]).subscribe(([affixes, banned]) => {
      this.needsStart = this.affixPackages.needsStart(affixes);
      this.summary = this.affixPackages.summarize(affixes, banned);
      this.cdr.markForCheck();
    }));
    this.onboardingActive = this.onboarding.shouldShowOnboarding();
    this.subscriptions.add(this.onboarding.getOnboardingState().subscribe(() => {
      this.onboardingActive = this.onboarding.shouldShowOnboarding();
      this.cdr.markForCheck();
    }));
    this.subscriptions.add(this.goalsBar.introOpen$.subscribe(open => {
      this.introOpen = open;
      this.cdr.markForCheck();
    }));
    this.subscriptions.add(this.goalsBar.revealRequests$.subscribe(source => this.reveal(source)));
  }

  ngOnDestroy() {
    this.subscriptions.unsubscribe();
    for (const timer of [this.statusTimer, this.revealTimer]) {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  /** The full summary, for the title: the visible line can be cut short. */
  summaryTitle(): string {
    const { packages, otherCount } = this.summary;
    const parts = [...packages];
    if (otherCount) {
      parts.push(otherCount + (otherCount === 1 ? ' other goal' : ' other goals'));
    }
    return parts.length ? 'Build goals: ' + parts.join(', ') : 'No build goals yet';
  }

  /** The guided setup, on this build: its answers read from the build, its changes made to it. */
  changeSetup(source: 'goals_bar' | 'goals_intro') {
    this.analytics.track('open_build_setup', { source });
    void this.newBuild.editBuild();
  }

  /** The intro's Choose gear: the step is over, and one view at a time, on to the gear. */
  chooseGear() {
    this.goalsBar.finish();
  }

  dismissIntro() {
    this.onboarding.dismissIntro();
    this.onboardingActive = this.onboarding.shouldShowOnboarding();
  }

  /** Phone only: unfold the search over the row, and put the cursor in it. */
  openSearch() {
    this.searchOpen = true;
    this.cdr.detectChanges();
    this.searchInput()?.focus();
  }

  /** Phone only: fold the search back behind its icon, keeping focus on the row. */
  closeSearch() {
    this.searchOpen = false;
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('.goals-bar-search-toggle')?.focus();
  }

  /** Escape out of an empty search folds it; with text in it, the typeahead's own Escape comes first. */
  onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && this.searchOpen && !this.searchInput()?.value) {
      event.preventDefault();
      this.closeSearch();
    }
  }

  /** What a search result does, under its name, so a search tells apart affixes the player hasn't met. */
  readonly describeResult = (result: TypeaheadResult) => {
    const name = 'original' in result ? result.original : result.name;
    const description = this.affixDescriptions.describe({ name });
    // Picking a banned affix tracks it, lifting the ban: said before the pick, not after.
    return this.equipped.isBannedAffix(name) ? (description ? `Banned. ${description}` : 'Banned') : description;
  };

  onChange() {
    return (affix: TypeaheadResult) => {
      const name = 'original' in affix ? affix.original : affix.name;
      const alreadyTracked = this.equipped.isImportantAffix(name);
      const added = this.equipped.addImportantAffix(name);
      if (added.length) {
        this.analytics.track('select_affix', {
          selection_source: 'manual_search',
          added_affix_count: added.length
        });
      }
      this.showStatus({ name, added: !alreadyTracked });
    };
  }

  private showStatus(result: { name: string; added: boolean }) {
    this.lastSearchResult = result;
    if (this.statusTimer) {
      clearTimeout(this.statusTimer);
    }
    this.statusTimer = setTimeout(() => {
      this.statusTimer = null;
      this.lastSearchResult = null;
      this.cdr.markForCheck();
    }, SEARCH_STATUS_MS);
    this.cdr.markForCheck();
  }

  private searchInput(): HTMLInputElement | null {
    return this.host.nativeElement.querySelector<HTMLInputElement>('.goals-bar-search input');
  }

  /**
   * Scroll the bar (and the intro above it, if any) into view and move focus
   * in, once it has rendered - the Goals view may have only just been shown.
   * The hotkey lands in the search; on a phone that unfolds it too.
   */
  private reveal(source: GoalsBarRevealSource) {
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
    }
    this.revealTimer = setTimeout(() => {
      this.revealTimer = null;
      const root = this.host.nativeElement;
      root.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      const introHeading = root.querySelector<HTMLElement>('.goals-intro h2');
      if (source === 'start_banner' && introHeading) {
        introHeading.focus({ preventScroll: true });
        return;
      }
      this.searchOpen = true;
      this.cdr.detectChanges();
      this.searchInput()?.focus({ preventScroll: true });
    });
  }
}
