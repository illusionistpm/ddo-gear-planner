import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { GoalsBarService } from '../planner/goals-bar.service';
import { TypeaheadResult } from '../typeahead/typeahead.component';
import { GoalsBarComponent } from './goals-bar.component';
import { EquippedService } from '../planner/equipped.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { NewBuildService } from '../start/new-build.service';

describe('GoalsBarComponent', () => {
  let component: GoalsBarComponent;
  let fixture: ComponentFixture<GoalsBarComponent>;
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';
  const legacyOnboardingKey = 'ddo-planner-onboarding-affix-type-opened';

  beforeEach(async () => {
    localStorage.removeItem(onboardingStateKey);
    localStorage.removeItem(legacyOnboardingKey);
    await TestBed.configureTestingModule({
      imports: [AppModule]
    })
      .compileComponents();
  });

  afterEach(() => {
    localStorage.removeItem(onboardingStateKey);
    localStorage.removeItem(legacyOnboardingKey);
  });

  beforeEach(() => {
    // Adding whole bundles would otherwise queue a lot of idle-time availability warmup that outlives the test.
    vi.spyOn(TestBed.inject(EquippedService) as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    fixture = TestBed.createComponent(GoalsBarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  // Specs that fake timers fake only setTimeout: spec files can share one jsdom
  // window, and faking requestAnimationFrame or Date here can stall another
  // file's animation-frame waits (panel-swipe's timed out in CI).
  afterEach(() => {
    vi.useRealTimers();
  });

  // State changes made straight on the component don't mark the fixture's view dirty on their own.
  function refreshView() {
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  }

  const root = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) => Array.from(root().querySelectorAll<HTMLButtonElement>('button'))
    .find(b => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(label));

  it('is one row: what is tracked, the setup, and a search - no open or close', () => {
    TestBed.inject(EquippedService).setImportantAffixes([]);
    TestBed.inject(AffixPackagesService).addPackage('Basic');
    TestBed.inject(AffixPackagesService).addPackage('Melee');
    TestBed.inject(EquippedService).addImportantAffix('Stunning');
    refreshView();
    const bar = root().querySelector('.goals-bar')!;

    expect(bar.querySelector('.goals-bar-packages')?.textContent).toBe('Basic · Melee');
    expect(bar.querySelector('.goals-bar-other')?.textContent?.trim()).toBe('+1 goal');
    expect(bar.querySelector('.goals-bar-summary')?.getAttribute('title')).toBe('Build goals: Basic, Melee, 1 other goal');
    expect(bar.querySelector('.goals-bar-setup')?.getAttribute('aria-label')).toBe('Change build setup');
    expect(bar.querySelector('.goals-bar-search input')?.getAttribute('aria-label')).toBe('Add a build goal');
    expect(root().querySelector('.affix-editor, .affix-editor-close, .affix-editor-done')).toBeNull();
  });

  it('says None yet with nothing tracked', () => {
    TestBed.inject(EquippedService).setImportantAffixes([]);
    refreshView();

    expect(root().querySelector('.goals-bar-empty')?.textContent).toContain('None yet');
  });

  it('opens the guided setup on this build from the bar', () => {
    const editBuild = vi.spyOn(TestBed.inject(NewBuildService), 'editBuild').mockResolvedValue(true);

    root().querySelector<HTMLButtonElement>('.goals-bar-setup')!.click();

    expect(editBuild).toHaveBeenCalled();
  });

  it('points the setup button at the start while no focus is chosen and the intro isn\'t saying so', () => {
    const setup = () => root().querySelector('.goals-bar-setup')!;
    TestBed.inject(EquippedService).setImportantAffixes([]);
    TestBed.inject(AffixPackagesService).addPackage('Basic');
    refreshView();
    expect(setup().classList).toContain('needs-attention');

    TestBed.inject(GoalsBarService).showIntro();
    refreshView();
    expect(setup().classList).not.toContain('needs-attention');

    TestBed.inject(GoalsBarService).hideIntro();
    TestBed.inject(AffixPackagesService).addPackage('Melee');
    refreshView();
    expect(setup().classList).not.toContain('needs-attention');
  });

  describe('the intro step', () => {
    beforeEach(() => {
      TestBed.inject(GoalsBarService).showIntro();
      TestBed.inject(EquippedService).setImportantAffixes([]);
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      refreshView();
    });

    it('asks what a build with no focus is for, above the bar, pointing at the guided setup, with a way to skip', () => {
      const editBuild = vi.spyOn(TestBed.inject(NewBuildService), 'editBuild').mockResolvedValue(true);

      expect(root().querySelector('.goals-intro')?.textContent).toContain('What is this build for?');
      expect(root().querySelector('.goals-intro + .goals-bar')).not.toBeNull();
      expect(root().querySelector('.goals-intro .onboarding-dismiss-button')?.textContent).toContain('Skip intro');

      root().querySelector<HTMLButtonElement>('.goals-intro-setup')!.click();

      expect(editBuild).toHaveBeenCalled();
    });

    it('offers Choose gear, which ends the step', () => {
      const goalsBar = TestBed.inject(GoalsBarService);
      const finish = vi.spyOn(goalsBar, 'finish');

      TestBed.inject(AffixPackagesService).addPackage('Melee');
      refreshView();
      expect(root().textContent).toContain('Your gear targets are ready');
      button('Choose gear')!.click();
      refreshView();

      expect(finish).toHaveBeenCalled();
      expect(goalsBar.introOpen).toBe(false);
      expect(root().querySelector('.goals-intro')).toBeNull();
    });

    it('goes with Skip intro, leaving the bar', () => {
      button('Skip intro')!.click();
      refreshView();

      expect(root().querySelector('.goals-intro')).toBeNull();
      expect(root().querySelector('.goals-bar')).not.toBeNull();
    });
  });

  it('says under the bar what a pick did, for a moment', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const status = () => root().querySelector('.goals-bar-status')?.textContent?.trim();
    TestBed.inject(EquippedService).setImportantAffixes([]);
    refreshView();
    expect(status()).toBe('');

    component.onChange()({ name: 'Doublestrike' } as TypeaheadResult);
    refreshView();
    expect(status()).toBe('Added Doublestrike');
    expect(TestBed.inject(EquippedService).isImportantAffix('Doublestrike')).toBe(true);

    component.onChange()({ name: 'Doublestrike' } as TypeaheadResult);
    refreshView();
    expect(status()).toBe('Doublestrike is already tracked');

    vi.advanceTimersByTime(4000);
    refreshView();
    expect(status()).toBe('');
  });

  describe('bans', () => {
    const equipped = () => TestBed.inject(EquippedService);
    const banned = () => Array.from(equipped().getBannedAffixes());

    it('offers no way to ban: a pick always tracks', () => {
      expect(root().textContent).not.toMatch(/\bBan\b/);
      expect(root().querySelector('.banned-affixes')).toBeNull();
    });

    it('tracks a banned affix picked from the search, which unbans it', () => {
      equipped().banAffix('Incite');
      refreshView();
      expect(component.describeResult({ name: 'Incite' })).toMatch(/^Banned/);

      component.onChange()({ name: 'Incite' } as TypeaheadResult);
      refreshView();
      expect(equipped().isImportantAffix('Incite')).toBe(true);
      expect(banned()).toEqual([]);
    });
  });

  it('adds tracked companion affixes along with a pick', () => {
    component.onChange()({ name: 'Armor Class' } as TypeaheadResult);

    const tracked = TestBed.inject(EquippedService).getImportantAffixes();
    expect(tracked.has('Armor Class')).toBe(true);
    expect(tracked.has('Armor Class (%)')).toBe(true);
  });

  it('unfolds the search over the row and folds it back, keeping focus on the row (the phone layout)', () => {
    const bar = root().querySelector('.goals-bar')!;
    const toggle = root().querySelector<HTMLButtonElement>('.goals-bar-search-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    refreshView();
    expect(bar.classList).toContain('searching');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(root().querySelector('.goals-bar-search input'));

    // jsdom has no container queries, so the toggle's wide-layout display: none
    // applies here and it can't take focus: check it was asked to.
    const focus = vi.spyOn(toggle, 'focus');
    root().querySelector<HTMLButtonElement>('.goals-bar-search-close')!.click();
    refreshView();
    expect(bar.classList).not.toContain('searching');
    expect(focus).toHaveBeenCalled();
  });

  it('folds an empty search on Escape', () => {
    component.openSearch();
    const input = root().querySelector<HTMLInputElement>('.goals-bar-search input')!;

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    refreshView();

    expect(component.searchOpen).toBe(false);
  });

  it('puts the hotkey in the search, unfolded', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    TestBed.inject(GoalsBarService).reveal('hotkey');
    vi.runOnlyPendingTimers();

    expect(component.searchOpen).toBe(true);
    expect(document.activeElement).toBe(root().querySelector('.goals-bar-search input'));
  });

  it('takes the start banner to the intro step\'s heading', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    TestBed.inject(EquippedService).setImportantAffixes([]);
    TestBed.inject(AffixPackagesService).addPackage('Basic');
    TestBed.inject(GoalsBarService).reveal('start_banner');
    refreshView();
    vi.runOnlyPendingTimers();

    expect(document.activeElement).toBe(root().querySelector('.goals-intro h2'));
  });
});
