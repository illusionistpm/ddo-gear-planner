import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subject, Subscription, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';

import { AnalyticsService } from '../shared/analytics.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { EquippedService } from './equipped.service';
import { PlannerOnboardingService } from './planner-onboarding.service';

/** What asked to be taken to the goals bar, for analytics. */
export type GoalsBarRevealSource = 'start_banner' | 'hotkey';

/** Below this the planner shows one view at a time (the layout breakpoints in styles.css). */
const ONE_VIEW_AT_A_TIME = '(max-width: 994.98px)';

function isOneViewAtATime(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(ONE_VIEW_AT_A_TIME)?.matches;
}

/**
 * The Build Goals bar at the top of the Goals panel (GoalsBarComponent):
 * whether the intro's "What is this build for?" step is showing above it, and
 * requests to take the user to it. Session state only: never stored, never in
 * the URL (it's how you're looking at a build, not part of it).
 */
@Injectable({
  providedIn: 'root'
})
export class GoalsBarService implements OnDestroy {
  private introSubject = new BehaviorSubject<boolean>(false);
  private revealSubject = new Subject<GoalsBarRevealSource>();
  private tabSubscription: Subscription;

  readonly introOpen$ = this.introSubject.asObservable();
  /** Fires when the bar should be scrolled to and focused - see reveal(). */
  readonly revealRequests$: Observable<GoalsBarRevealSource> = this.revealSubject.asObservable();
  /**
   * The intro's goals step is what the user should be looking at: the intro
   * is on, no focus is chosen yet, and its callout is showing. The gear area
   * dims meanwhile. It ends with a focus (the gear's own first step takes
   * over), Choose gear or Skip intro - and never starts for a followed build
   * link, which bypasses the intro.
   */
  readonly introStepActive$: Observable<boolean>;

  constructor(
    private equipped: EquippedService,
    private analytics: AnalyticsService,
    onboarding: PlannerOnboardingService,
    affixPackages: AffixPackagesService
  ) {
    this.introStepActive$ = combineLatest([
      onboarding.getOnboardingState(),
      affixPackages.needsStart$(),
      this.introOpen$
    ]).pipe(
      map(([, needsStart, open]) => open && needsStart && onboarding.shouldShowOnboarding()),
      distinctUntilChanged()
    );
    // One view at a time, the intro step is only open where it can be seen:
    // leaving the Goals view moves on from it, so the gear never sits dimmed
    // behind a step that's off screen.
    this.tabSubscription = equipped.getActiveMainTab().subscribe(tab => {
      if (tab !== 'affixes' && isOneViewAtATime()) {
        this.hideIntro();
      }
    });
  }

  ngOnDestroy() {
    this.tabSubscription.unsubscribe();
  }

  get introOpen(): boolean {
    return this.introSubject.value;
  }

  /** The intro's goals step, above the bar - for a fresh build's first view. Shown only while onboarding is on. */
  showIntro() {
    if (!this.introSubject.value) {
      this.introSubject.next(true);
    }
  }

  hideIntro() {
    if (this.introSubject.value) {
      this.introSubject.next(false);
    }
  }

  /**
   * Take the user to the bar: the Goals view (a no-op side by side, where
   * it's already on screen), scrolled into view and focused. From the hotkey
   * that's the goal search; from the gear view's "pick a focus" banner it's
   * the intro step, which offers the guided setup first.
   */
  reveal(source: GoalsBarRevealSource) {
    this.analytics.track('open_goals_bar', { source });
    this.equipped.setActiveMainTab('affixes');
    if (source === 'start_banner') {
      this.showIntro();
    }
    this.revealSubject.next(source);
  }

  /**
   * The intro's Choose gear: the step is over, and one view at a time, on to
   * the gear - the point of finishing. Side by side the gear is already on screen.
   */
  finish() {
    this.hideIntro();
    if (isOneViewAtATime()) {
      this.equipped.setActiveMainTab('equipment');
    }
  }
}
