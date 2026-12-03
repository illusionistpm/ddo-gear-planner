import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { GoalsBarService } from './goals-bar.service';
import { EquippedService, PlannerTab } from './equipped.service';
import { AnalyticsService } from '../shared/analytics.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { PlannerOnboardingService } from './planner-onboarding.service';

describe('GoalsBarService', () => {
  let service: GoalsBarService;
  let tab: BehaviorSubject<PlannerTab>;
  let oneViewAtATime: boolean;
  let onboardingOn: boolean;
  let onboardingState: BehaviorSubject<unknown>;
  let needsStart: BehaviorSubject<boolean>;

  beforeEach(() => {
    tab = new BehaviorSubject<PlannerTab>('affixes');
    oneViewAtATime = false;
    onboardingOn = true;
    onboardingState = new BehaviorSubject<unknown>({});
    needsStart = new BehaviorSubject<boolean>(true);
    // jsdom has no matchMedia: stand one in that answers the breakpoint as told.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: oneViewAtATime }) as MediaQueryList
    });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EquippedService,
          useValue: {
            getActiveMainTab: () => tab.asObservable(),
            setActiveMainTab: (next: PlannerTab) => tab.next(next)
          }
        },
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        {
          provide: PlannerOnboardingService,
          useValue: {
            getOnboardingState: () => onboardingState.asObservable(),
            shouldShowOnboarding: () => onboardingOn
          }
        },
        { provide: AffixPackagesService, useValue: { needsStart$: () => needsStart.asObservable() } }
      ]
    });
    service = TestBed.inject(GoalsBarService);
  });

  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('starts with the intro step hidden', () => {
    expect(service.introOpen).toBe(false);
  });

  it('shows and hides the intro step, emitting only real changes', () => {
    const seen: boolean[] = [];
    const sub = service.introOpen$.subscribe(value => seen.push(value));

    service.showIntro();
    service.showIntro();
    service.hideIntro();
    service.hideIntro();

    expect(seen).toEqual([false, true, false]);
    sub.unsubscribe();
  });

  it('takes the hotkey to the bar on the Goals view, without bringing the intro back', () => {
    tab.next('equipment');
    const reveals: string[] = [];
    const sub = service.revealRequests$.subscribe(source => reveals.push(source));

    service.reveal('hotkey');

    expect(tab.value).toBe('affixes');
    expect(service.introOpen).toBe(false);
    expect(reveals).toEqual(['hotkey']);
    sub.unsubscribe();
  });

  it('takes the gear view\'s start banner to the intro step', () => {
    tab.next('equipment');
    const reveals: string[] = [];
    const sub = service.revealRequests$.subscribe(source => reveals.push(source));

    service.reveal('start_banner');

    expect(tab.value).toBe('affixes');
    expect(service.introOpen).toBe(true);
    expect(reveals).toEqual(['start_banner']);
    sub.unsubscribe();
  });

  it('finishes in place side by side, where the gear is already on screen', () => {
    service.showIntro();

    service.finish();

    expect(service.introOpen).toBe(false);
    expect(tab.value).toBe('affixes');
  });

  it('finishes on the gear one view at a time', () => {
    oneViewAtATime = true;
    service.showIntro();

    service.finish();

    expect(service.introOpen).toBe(false);
    expect(tab.value).toBe('equipment');
  });

  it('ends the intro step when the Goals view is left one view at a time, but not side by side', () => {
    service.showIntro();
    tab.next('equipment');
    expect(service.introOpen).toBe(true);

    tab.next('affixes');
    oneViewAtATime = true;
    tab.next('equipment');
    expect(service.introOpen).toBe(false);
  });

  it('marks the intro\'s goals step active only while shown, the intro is on and no focus is chosen', () => {
    const seen: boolean[] = [];
    const subscription = service.introStepActive$.subscribe(active => seen.push(active));

    service.showIntro();
    needsStart.next(false);
    needsStart.next(true);
    onboardingOn = false;
    onboardingState.next({});
    onboardingOn = true;
    onboardingState.next({});
    service.hideIntro();
    subscription.unsubscribe();

    expect(seen).toEqual([false, true, false, true, false, true, false]);
  });
});
