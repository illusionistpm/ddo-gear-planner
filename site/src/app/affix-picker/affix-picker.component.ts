import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';

import { EquippedService } from '../planner/equipped.service';
import { GearDbService } from '../gear/gear-db.service';
import { AffixService } from '../affixes/affix.service';
import { buildAffixTypeaheadEntries } from '../affixes/affix-typeahead';
import { AffixDescriptionService } from '../affixes/affix-description.service';
import { AnalyticsService } from '../shared/analytics.service';
import { PlannerOnboardingService } from '../planner/planner-onboarding.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { AffixEditorService } from '../planner/affix-editor.service';
import { NewBuildService } from '../start/new-build.service';

import { TypeaheadEntry, TypeaheadResult } from '../typeahead/typeahead.component';

/**
 * The build goals editor: the guided setup (on this build, as it stands) for
 * the build's role, stats, trance and the rest, and a search for any single
 * affix beyond those. Removing a goal is done where it's listed, below.
 */
@Component({
    selector: 'app-affix-picker',
    templateUrl: './affix-picker.component.html',
    styleUrls: ['./affix-picker.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AffixPickerComponent implements OnInit, OnDestroy {
  savedSet: Set<string>;

  public allAffixes: TypeaheadEntry[];

  onboardingActive = true;
  /** No focus chosen yet (only Basic, or nothing): the intro points at the guided setup. */
  needsStart = true;
  /** What the last search pick did, shown under the search until the next one. */
  lastSearchResult: { name: string; added: boolean } | null = null;
  /** Clear build goals was pressed: it's asking "Clear all? Yes / No". */
  confirmingClear = false;

  @ViewChild('clearNo') private clearNo?: ElementRef<HTMLButtonElement>;
  @ViewChild('clearStart') private clearStart?: ElementRef<HTMLButtonElement>;

  private importantAffixesSubscription?: Subscription;
  private onboardingSubscription?: Subscription;

  constructor(
    public equipped: EquippedService,
    public gearDB: GearDbService,
    private affixSvc: AffixService,
    private analytics: AnalyticsService,
    private onboarding: PlannerOnboardingService,
    private affixPackages: AffixPackagesService,
    private editor: AffixEditorService,
    private newBuild: NewBuildService,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
    private affixDescriptions: AffixDescriptionService
  ) {
    this.savedSet = new Set<string>();
    this.allAffixes = buildAffixTypeaheadEntries(this.gearDB.getAllAffixes(), this.affixSvc);
  }

  ngOnInit() {
    // Search results describe themselves; fetched now so they can by the time anyone types.
    void this.affixDescriptions.load();
    this.importantAffixesSubscription = this.equipped.getImportantAffixesObservable()
      .subscribe(affixes => this.syncFromImportantAffixes(affixes));
    this.onboardingActive = this.onboarding.shouldShowOnboarding();
    this.onboardingSubscription = this.onboarding.getOnboardingState().subscribe(() => {
      this.onboardingActive = this.onboarding.shouldShowOnboarding();
    });
  }

  ngOnDestroy() {
    this.importantAffixesSubscription?.unsubscribe();
    this.onboardingSubscription?.unsubscribe();
  }

  /** The guided setup, on this build: its answers read from the build, its changes made to it. */
  changeSetup() {
    this.analytics.track('open_build_setup', { source: this.needsStart ? 'goals_editor_intro' : 'goals_editor' });
    void this.newBuild.editBuild();
  }

  dismissIntro() {
    this.onboarding.dismissIntro();
    this.onboardingActive = this.onboarding.shouldShowOnboarding();
  }

  add(affix: string, source: string = 'manual_search', track: boolean = true) {
    const addedAffixes = this.equipped.addImportantAffix(affix);
    if (track && addedAffixes.length) {
      this.analytics.track('select_affix', {
        selection_source: source,
        added_affix_count: addedAffixes.length
      });
    }
    for (const addedAffix of addedAffixes) {
      this.savedSet.add(addedAffix);
    }
    if (!addedAffixes.length && this.equipped.isImportantAffix(affix)) {
      this.savedSet.add(affix);
    }
  }

  private syncFromImportantAffixes(affixes: Set<string>) {
    this.savedSet = new Set(affixes);
    this.needsStart = this.affixPackages.needsStart(affixes);
    // The question was about the goals as they were.
    this.confirmingClear = false;
  }

  remove(affix: string) {
    const removedAffixes = this.equipped.removeImportantAffix(affix);
    for (const removedAffix of removedAffixes) {
      this.savedSet.delete(removedAffix);
    }
  }

  startClear() {
    this.confirmingClear = true;
    this.cdr.detectChanges();
    this.clearNo?.nativeElement.focus();
  }

  cancelClear() {
    this.confirmingClear = false;
    this.cdr.detectChanges();
    this.clearStart?.nativeElement.focus();
  }

  confirmClear() {
    this.clearAll();
    this.confirmingClear = false;
    this.cdr.detectChanges();
    // The control is gone with the goals: keep focus in the editor.
    this.host.nativeElement.querySelector<HTMLElement>('#affixEditorHeading')?.focus();
  }

  clearAll() {
    for (const affix of Array.from(this.savedSet)) {
      this.remove(affix);
    }
  }

  /** What a search result does, under its name, so a search tells apart affixes the player hasn't met. */
  readonly describeResult = (result: TypeaheadResult) =>
    this.affixDescriptions.describe({ name: 'original' in result ? result.original : result.name });

  onChange() {
    return (affix: TypeaheadResult) => {
      const name = 'original' in affix ? affix.original : affix.name;
      const alreadyTracked = this.equipped.isImportantAffix(name);
      this.add(name, 'manual_search');
      this.lastSearchResult = { name, added: !alreadyTracked };
    };
  }

  /** The intro's Choose gear: close, and one view at a time, on to the gear. */
  done() {
    this.editor.finish();
  }

  /** The close in the corner, or Done: fold back to the goals bar, staying on this view. */
  close() {
    this.editor.close();
  }
}
