import type { MockedObject } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';

import { AppModule } from '../app.module';
import { AuthService } from '../shared/auth.service';
import { BuildUrlCodecService } from '../build/build-url-codec.service';
import { BuildsService } from '../build/builds.service';
import { CurrentBuildService } from '../build/current-build.service';
import { BuildUrlIdentity, QueryParamsService } from '../build/query-params.service';
import { MainComponent } from './main.component';
import buildInfo from '@data/build-info.json';
import { formatBuiltAt } from '../shared/format-built-at';
import { ThemeService } from '../shared/theme.service';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { GoalsBarService } from '../planner/goals-bar.service';
import { PlannerOnboardingService } from '../planner/planner-onboarding.service';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { CloseRequestService } from '../shared/close-request.service';
import { EditHistoryService } from '../build/edit-history.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { NewBuildService } from '../start/new-build.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { GearCompleteHintService } from '../planner/gear-complete-hint.service';
import { ShoppingListViewService } from '../planner/shopping-list/shopping-list-view.service';
import { CraftingSlotsViewService } from '../planner/crafting-slots/crafting-slots-view.service';
import { NEW_BUILD_URL } from '../build/build-route';

describe('MainComponent', () => {
  let component: MainComponent;
  let fixture: ComponentFixture<MainComponent>;
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';
  const legacyOnboardingKey = 'ddo-planner-onboarding-affix-type-opened';
  const viewStateKeys = [
    'ddo-planner-gear-complete-hint-shown',
    'ddo-planner-gear-complete-hint-learned',
    'ddo-user-gear',
    'ddo-user-gear-import',
    'ddo-gear-planner-active-tab',
    'ddo-gear-planner-tracked-affix-group-mode',
    'ddo-gear-planner-tracked-affix-collapsed'
  ];

  beforeEach(async () => {
    localStorage.removeItem(onboardingStateKey);
    localStorage.removeItem(legacyOnboardingKey);
    for (const key of viewStateKeys) {
      localStorage.removeItem(key);
    }
    await TestBed.configureTestingModule({
      imports: [AppModule]
    })
      .compileComponents();
    // Real AppModule pulls in the real (Auth0) AuthService, whose
    // isLoading$ doesn't resolve synchronously - contentReady would stay
    // false through this describe block's single synchronous
    // detectChanges() otherwise, hiding the whole header (including
    // app-admin-link) these tests check. Stub it the same way the
    // "loading a build by shortId" describe block below does.
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(false), user$: of(null), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });
  });

  // contentReady's other half - queryParams.initialParamsApplied$ - is
  // normally driven by AppComponent's NavigationEnd handler calling
  // updateFromParams(), but AppComponent isn't part of this component-only
  // test setup. Drive it directly with the real QueryParamsService instance
  // so contentReady can actually reach true, same as a real (non-shortId)
  // page load would.
  beforeEach(() => {
    TestBed.inject(QueryParamsService).updateFromParams(convertToParamMap({}));
  });

  afterEach(() => {
    localStorage.removeItem(onboardingStateKey);
    localStorage.removeItem(legacyOnboardingKey);
    for (const key of viewStateKeys) {
      localStorage.removeItem(key);
    }
  });

  beforeEach(() => {
    // The empty-URL default adds a whole bundle, which would otherwise queue idle-time availability warmup.
    vi.spyOn(TestBed.inject(EquippedService) as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    fixture = TestBed.createComponent(MainComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  const activeTab = () => {
    let tab: string | undefined;
    TestBed.inject(EquippedService).getActiveMainTab().subscribe(value => tab = value).unsubscribe();
    return tab;
  };

  it('opens an empty URL on the Basic package, on the Affixes view with the goals intro showing, with nothing to save', () => {
    const equipped = TestBed.inject(EquippedService);
    const el: HTMLElement = fixture.nativeElement;

    expect(equipped.getImportantAffixes().has('Dodge')).toBe(true);
    expect(equipped.getImportantAffixes().has('Melee Power')).toBe(false);
    expect(TestBed.inject(CurrentBuildService).value.isDirty).toBe(false);
    expect(activeTab()).toBe('affixes');
    expect(TestBed.inject(GoalsBarService).introOpen).toBe(true);
    // Inline at the top of the panel, above the goals bar, asking what the build is for - no overlay.
    expect(el.querySelector('#affixesPanel .tracked-affixes-content > app-goals-bar .goals-intro + .goals-bar')).not.toBeNull();
    expect(el.querySelector('#affixesPanel .goals-intro')?.textContent).toContain('What is this build for?');
    expect(el.querySelector('#affixesPanel .goals-intro .goals-intro-setup')?.textContent).toContain('Guided setup');
    // The intro is asking already, so the bar's setup button doesn't call for attention too.
    expect(el.querySelector('.goals-bar-setup.needs-attention')).toBeNull();
  });

  it('leaves a bare URL bare while on Basic, and writes Basic with the first edit as one entry', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const queryParams = TestBed.inject(QueryParamsService);

    expect(queryParams.isHoldingUrl()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    TestBed.inject(EquippedService).addImportantAffix('Strength');

    expect(navigate).toHaveBeenCalledTimes(1);
    const extras = navigate.mock.lastCall![1]!;
    expect(extras.replaceUrl).toBe(false);
    const decoded = TestBed.inject(BuildUrlCodecService).decode((extras.queryParams as any).b)!;
    expect(decoded['tracked']).toEqual(expect.arrayContaining(['Dodge', 'Strength']));
  });

  it('opens on the gear, no intro, for a build the start page hands over', () => {
    const goalsBar = TestBed.inject(GoalsBarService);
    const newBuild = TestBed.inject(NewBuildService);
    (newBuild as any).handedOff = true;

    (component as any).applyFreshBuildDefaults(false);

    expect(goalsBar.introOpen).toBe(false);
    expect(activeTab()).toBe('equipment');
    expect(newBuild.consumeHandOff()).toBe(false);
  });

  it('still counts the user\'s own first edit as an unsaved change', () => {
    TestBed.inject(EquippedService).setImportantAffixes(['Strength']);

    expect(TestBed.inject(CurrentBuildService).value.isDirty).toBe(true);
  });

  it('starts a new build (empty URL re-applied) on Basic, with the goals intro again', () => {
    const equipped = TestBed.inject(EquippedService);
    const goalsBar = TestBed.inject(GoalsBarService);

    // What's left over from the build being replaced.
    goalsBar.hideIntro();
    equipped.setActiveMainTab('equipment');
    equipped.setImportantAffixes(['Strength']);

    TestBed.inject(QueryParamsService).updateFromParams(convertToParamMap({}));

    expect(equipped.getImportantAffixes().has('Strength')).toBe(false);
    expect(equipped.getImportantAffixes().has('Dodge')).toBe(true);
    expect(goalsBar.introOpen).toBe(true);
    expect(activeTab()).toBe('affixes');
  });

  it('leaves the intro off when params re-apply to a build that keeps its affixes', () => {
    // A real navigation or browser back re-applying a build that still has
    // only Basic: they may be looking at the gear, so nothing jumps up.
    const goalsBar = TestBed.inject(GoalsBarService);
    goalsBar.hideIntro();
    TestBed.inject(EquippedService).setImportantAffixes(['Dodge']);

    (component as any).applyFreshBuildDefaults(false);

    expect(goalsBar.introOpen).toBe(false);
  });

  it('adds a focus on top of Basic; the tracked list below updates and the prompt goes', () => {
    const el: HTMLElement = fixture.nativeElement;
    const equipped = TestBed.inject(EquippedService);

    TestBed.inject(AffixPackagesService).addPackage('Melee');
    fixture.detectChanges();

    expect(equipped.getImportantAffixes().has('Dodge')).toBe(true);
    expect(equipped.getImportantAffixes().has('Melee Power')).toBe(true);
    expect(el.querySelector('#affixesPanel')?.textContent).toContain('Melee Power');
    expect(el.querySelector('.goals-bar-setup.needs-attention')).toBeNull();
  });

  it('opens the guided setup on this build from the goals intro', () => {
    const editBuild = vi.spyOn(TestBed.inject(NewBuildService), 'editBuild').mockResolvedValue(true);

    ((fixture.nativeElement as HTMLElement).querySelector('#affixesPanel .goals-intro-setup') as HTMLButtonElement).click();

    expect(editBuild).toHaveBeenCalled();
  });

  it('ends the goals intro from Choose gear, leaving the goals bar', () => {
    const el: HTMLElement = fixture.nativeElement;
    const goalsBar = TestBed.inject(GoalsBarService);

    (el.querySelector('.goals-intro .goals-intro-choose-gear') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(goalsBar.introOpen).toBe(false);
    expect(el.querySelector('.goals-intro')).toBeNull();
    expect(el.querySelector('#affixesPanel .goals-bar')?.textContent).toContain('Basic');
  });

  it('ends the intro on a wrap-up: sign in (while signed out), Trove, and Got it for good', async () => {
    const el: HTMLElement = fixture.nativeElement;
    const onboarding = TestBed.inject(PlannerOnboardingService);
    expect(el.querySelector('.planner-wrap-up')).toBeNull();

    onboarding.completeIntro();
    // The onboarding state publishes on a timer (see updateOnboardingSubject).
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();

    const wrapUp = el.querySelector('.planner-wrap-up');
    expect(wrapUp).not.toBeNull();
    expect(wrapUp?.textContent).toContain('Sign in to save this build');
    expect(wrapUp?.querySelector('.planner-wrap-up-trove')).not.toBeNull();
    // The list waits for gear: GearCompleteHintService points at it once the slots are full.
    expect(wrapUp?.textContent).not.toContain('Shopping list');

    // Signed in, there's nothing to suggest about saving.
    component.signedIn = true;
    fixture.detectChanges();
    expect(wrapUp?.textContent).not.toContain('Sign in to save this build');

    (wrapUp?.querySelector('.onboarding-action-button') as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();

    expect(el.querySelector('.planner-wrap-up')).toBeNull();
    expect(onboarding.shouldShowWrapUp()).toBe(false);
  });

  it("offers Trove in the wrap-up until gear is loaded, and confirms what its button loaded", async () => {
    const el: HTMLElement = fixture.nativeElement;
    TestBed.inject(PlannerOnboardingService).completeIntro();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('.planner-wrap-up-trove-button')!.click();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    // The Trove data dialog is in <body>, outside the fixture.
    const input = document.querySelector<HTMLInputElement>('app-trove-data-dialog .trove-load-input')!;
    const csv = 'SubscriptionHash,Character,Location,Tab,Name\nx,Tester,Inventory,1,Key of Rhukaan Draal\n';
    Object.defineProperty(input, 'files', { value: [new File([csv], 'TroveExport.csv')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.planner-wrap-up-trove-loaded')?.textContent).toContain('Loaded 1 item and 0 augments');
    });
    expect(el.querySelector('.planner-wrap-up-trove')).toBeNull();
    expect(el.querySelector('.planner-wrap-up-trove-button')).toBeNull();
  });

  it("starts the next build from a finished shopping list, asking first about the gear it clears", () => {
    const equipped = TestBed.inject(EquippedService);
    const gearDb = TestBed.inject(GearDbService);
    equipped.set(new Item(gearDb.getGearBySlot('Helm')[0]));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    component.signedIn = false;

    component.startNextBuild();
    expect(confirm).toHaveBeenCalledWith('Start a new build? The gear on this one will be cleared.');
    expect(navigate).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    component.startNextBuild();
    expect(navigate).toHaveBeenCalledWith(NEW_BUILD_URL);
  });

  describe('once the gear fills the build', () => {
    const fillSlots = () => {
      const equipped = TestBed.inject(EquippedService);
      const gearDb = TestBed.inject(GearDbService);
      for (const slot of equipped.getSlotNames().filter(name => name !== 'Quiver' && name !== 'Offhand')) {
        const item = gearDb.getGearBySlot(slot).find(candidate => !candidate.artifact)!;
        equipped.set(new Item(item));
      }
    };

    const hintText = () => (fixture.nativeElement as HTMLElement).querySelector('.planner-gear-complete')?.textContent ?? null;
    const clickHint = (selector: string) => {
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`.planner-gear-complete ${selector}`)!.click();
      fixture.detectChanges();
    };

    it('walks through the augments, sharing and the shopping list, once', () => {
      const el: HTMLElement = fixture.nativeElement;
      fillSlots();
      fixture.detectChanges();
      expect(TestBed.inject(GearCompleteHintService).craftingFilledShare()).toBeLessThan(0.75);

      expect(hintText()).toContain('Every slot filled');
      expect(hintText()).toContain('Crafting slots');
      expect(hintText()).toContain('DDOBuilder');
      expect(hintText()).toContain('Shopping list');
      expect(el.querySelector('.planner-gear-complete .onboarding-action-button')?.textContent).toContain('Fill augments');

      // Out of the way in the crafting slots view, back with the rest once Auto fill has been used.
      clickHint('.planner-gear-complete-crafting');
      expect(TestBed.inject(CraftingSlotsViewService).isOpen).toBe(true);
      expect(hintText()).toBeNull();
      el.querySelector<HTMLButtonElement>('.crafting-auto-fill')!.click();
      fixture.detectChanges();
      expect(hintText()).toContain('Next up');
      expect(hintText()).not.toContain('Crafting slots');
      expect(el.querySelector('.planner-gear-complete .onboarding-action-button')?.textContent).toContain('Share');

      clickHint('.planner-gear-complete-share');
      expect(el.querySelector('app-build-share-menu')).not.toBeNull();
      expect(hintText()).not.toContain('DDOBuilder');

      clickHint('.planner-gear-complete-open');
      expect(TestBed.inject(ShoppingListViewService).isOpen).toBe(true);
      TestBed.inject(ShoppingListViewService).close();
      fixture.detectChanges();
      expect(hintText()).toBeNull();
      fillSlots();
      fixture.detectChanges();
      expect(hintText()).toBeNull();
    });

    it('comes back from the crafting slots once three quarters of them are filled', () => {
      fillSlots();
      fixture.detectChanges();
      clickHint('.planner-gear-complete-crafting');
      expect(hintText()).toBeNull();

      const equipped = TestBed.inject(EquippedService);
      for (const item of equipped.getSlotsSnapshot().values()) {
        if (!item?.crafting?.length) {
          continue;
        }
        const edited = new Item(item);
        for (const craft of edited.crafting) {
          if (craft.hasCraftingSystemOptions() && !craft.selectedCraftingSystemName) {
            craft.selectCraftingSystem(craft.craftingSystemOptions[0]);
          }
          craft.selected = craft.options.find(option => option.getParamDescription()) ?? craft.selected;
        }
        equipped.set(edited);
      }
      fixture.detectChanges();

      expect(TestBed.inject(GearCompleteHintService).craftingFilledShare()).toBeGreaterThanOrEqual(0.75);
      expect(hintText()).toContain('Next up');
      expect(hintText()).toContain('Shopping list');
    });

    it('stays away for a "Not now", and for a build that arrives full', () => {
      const el: HTMLElement = fixture.nativeElement;
      const hint = TestBed.inject(GearCompleteHintService);
      fillSlots();
      const full = TestBed.inject(QueryParamsService).encodeCurrentBuild();
      fixture.detectChanges();
      (el.querySelector('.planner-gear-complete-dismiss') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el.querySelector('.planner-gear-complete')).toBeNull();

      localStorage.removeItem('ddo-planner-gear-complete-hint-shown');
      Object.assign(hint, { finished: false, active: false });
      TestBed.inject(QueryParamsService).updateFromParams(convertToParamMap({ b: full }));
      fixture.detectChanges();
      expect(hint.isGearComplete()).toBe(true);
      expect(el.querySelector('.planner-gear-complete')).toBeNull();
    });
  });

  it('renders non-production admin access inside the account menu, not the bar', () => {
    const compiled: HTMLElement = fixture.nativeElement;

    expect(compiled.querySelector('.planner-chrome .account-menu app-admin-link .admin-group')).not.toBeNull();
    expect(compiled.querySelectorAll('.planner-chrome app-admin-link').length).toBe(1);
  });

  it('closes the account menu when an admin row is used', () => {
    const compiled: HTMLElement = fixture.nativeElement;
    (compiled.querySelector('.account-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(compiled.querySelector('.account-menu.open')).not.toBeNull();

    const inspect = [...compiled.querySelectorAll<HTMLButtonElement>('.admin-panel-action')]
      .find(button => button.textContent?.includes('Inspect URL data'))!;
    inspect.click();
    fixture.detectChanges();

    expect(compiled.querySelector('.account-menu.open')).toBeNull();
    // On <body>, so the closed (display: none) menu doesn't hide it.
    const inspector = document.body.querySelector(':scope > .admin-inspector-layer .admin-url-inspector');
    expect(inspector).not.toBeNull();

    (inspector!.querySelector('.admin-close-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(document.body.querySelector('.admin-inspector-layer')).toBeNull();
  });

  it('switches views from the workspace toolbar', () => {
    const compiled: HTMLElement = fixture.nativeElement;
    const affixesTab: HTMLButtonElement = compiled.querySelector('.planner-chrome #affixesTab')!;
    expect(affixesTab).not.toBeNull();

    affixesTab.click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('affixes');
    expect(compiled.querySelector('#affixesPanel')!.hasAttribute('hidden')).toBe(false);
    expect(compiled.querySelector('#equipmentPanel')!.hasAttribute('hidden')).toBe(true);
  });

  it('closes the filter sheet when the toolbar switches view', () => {
    // The toolbar sets the tab on EquippedService rather than calling
    // selectTab(), so this housekeeping has to come off the tab subscription.
    // Filters sits right beside the switch now, so leaving its sheet open over
    // the view you just moved to would be obvious.
    component.toggleFilters();
    fixture.detectChanges();

    // A fresh build opens on Affixes; switching to the gear is the move here.
    (fixture.nativeElement.querySelector('#equipmentTab') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(component.filtersOpen).toBe(false);
  });

  it('starts a fresh build on the affixes tab, where the goals intro asks what it is for', () => {
    expect(component.activeTab).toBe('affixes');
    expect(component.filtersOpen).toBe(false);
  });

  it('toggles the filter sheet', () => {
    component.toggleFilters();

    expect(component.filtersOpen).toBe(true);

    component.closeFilters();

    expect(component.filtersOpen).toBe(false);
  });

  describe('keyboard shortcuts', () => {
    const press = (key: string, target: EventTarget = document, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };

    it('F opens and closes the filter sheet', () => {
      expect(press('f').defaultPrevented).toBe(true);
      expect(component.filtersOpen).toBe(true);

      press('F');
      expect(component.filtersOpen).toBe(false);
    });

    it('G takes you to the goals bar from the gear view, without bringing the intro back', () => {
      const goalsBar = TestBed.inject(GoalsBarService);
      const reveal = vi.spyOn(goalsBar, 'reveal');
      goalsBar.hideIntro();
      TestBed.inject(EquippedService).setActiveMainTab('equipment');

      press('g');

      expect(reveal).toHaveBeenCalledWith('hotkey');
      expect(activeTab()).toBe('affixes');
      expect(goalsBar.introOpen).toBe(false);
    });

    it('G from the filter sheet closes it on the way to the goals', () => {
      const reveal = vi.spyOn(TestBed.inject(GoalsBarService), 'reveal');
      press('f');

      press('g');

      expect(component.filtersOpen).toBe(false);
      expect(reveal).toHaveBeenCalledWith('hotkey');
    });

    it('1 and 2 switch between the gear and the goals', () => {
      press('1');
      expect(activeTab()).toBe('equipment');
      press('2');
      expect(activeTab()).toBe('affixes');
    });

    it('? opens the shortcuts sheet, as the account menu row does, and its close button shuts it', () => {
      const el: HTMLElement = fixture.nativeElement;
      press('?', document, { shiftKey: true });
      expect(el.querySelector('app-shortcuts-dialog')?.textContent).toContain('Add a build goal (jumps to the goal search)');

      (el.querySelector('app-shortcuts-dialog .list-dialog-close') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el.querySelector('app-shortcuts-dialog')).toBeNull();

      const row = Array.from(el.querySelectorAll<HTMLButtonElement>('.menu-row'))
        .find(button => button.textContent?.includes('Keyboard shortcuts'))!;
      row.click();
      fixture.detectChanges();
      expect(el.querySelector('app-shortcuts-dialog')).not.toBeNull();
    });

    it('Ctrl/Cmd+Z undoes, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z redoes, through edit history', () => {
      const editHistory = TestBed.inject(EditHistoryService);
      const undo = vi.spyOn(editHistory, 'undo').mockReturnValue(true);
      const redo = vi.spyOn(editHistory, 'redo').mockReturnValue(true);

      expect(press('z', document, { ctrlKey: true }).defaultPrevented).toBe(true);
      press('z', document, { metaKey: true });
      expect(undo).toHaveBeenCalledTimes(2);

      press('y', document, { ctrlKey: true });
      press('Z', document, { metaKey: true, shiftKey: true });
      expect(redo).toHaveBeenCalledTimes(2);

      // A field's own undo is its own.
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        expect(press('z', input, { ctrlKey: true }).defaultPrevented).toBe(false);
      } finally {
        input.remove();
      }
      expect(undo).toHaveBeenCalledTimes(2);
    });

    it('lets Ctrl/Cmd+Z through to the browser when there is nothing to undo', () => {
      vi.spyOn(TestBed.inject(EditHistoryService), 'undo').mockReturnValue(false);

      expect(press('z', document, { ctrlKey: true }).defaultPrevented).toBe(false);
    });

    it('leaves the keys alone while typing, with a modifier, or under another overlay', () => {
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        expect(press('f', input).defaultPrevented).toBe(false);
      } finally {
        input.remove();
      }
      press('f', document, { ctrlKey: true });
      expect(component.filtersOpen).toBe(false);

      const release = TestBed.inject(CloseRequestService).listen(() => { });
      try {
        expect(press('f').defaultPrevented).toBe(false);
        expect(component.filtersOpen).toBe(false);
      } finally {
        release();
      }
    });
  });

  it('switches tabs without forcing a scroll position', () => {
    vi.spyOn(window, 'scrollTo').mockReturnValue(undefined);

    component.selectTab('affixes');

    expect(component.activeTab).toBe('affixes');
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('dismisses filters when selecting a view tab', () => {
    component.toggleFilters();
    component.selectTab('affixes');

    expect(component.filtersOpen).toBe(false);
    expect(component.activeTab).toBe('affixes');
  });

  describe('narrow-screen chrome', () => {
    // The bar used to become flex-direction: column below 768px, one control
    // per row: 306px of chrome on a 375px-wide screen. These pin the pieces
    // that let it stay a single row. The widths themselves are CSS, so what is
    // testable here is that each piece exists and is wired up.

    it('hands the site\'s controls to the build actions: Ko-fi in the bar, the rest in its account menu', () => {
      // One menu for the site's settings rather than a row of boxed icons
      // beside Save and Share.
      const actions: HTMLElement = fixture.nativeElement.querySelector('app-build-actions');
      const menu = actions.querySelector('.account-menu')!;

      expect(actions.querySelector('app-support-link')).not.toBeNull();
      expect(menu.querySelector('.menu-theme')).not.toBeNull();
      // Each row's label, without the shortcut hint at its edge.
      const label = (row: Element) => [...row.childNodes]
        .filter(node => !(node instanceof HTMLElement && node.classList.contains('kbd-hint')))
        .map(node => node.textContent).join('').trim();
      expect([...menu.querySelectorAll('.menu-row')].map(label))
        .toEqual(['About and credits', "What's new", 'Keyboard shortcuts', 'Report a data problem', 'Buy me a coffee']);
      expect(menu.querySelector('app-admin-link')).not.toBeNull();
    });

    it('has exactly one menu for the account and the site', () => {
      // There were briefly two next to each other - an account menu and a
      // separate utility menu - which is how My Builds ended up somewhere
      // nobody looked.
      expect(fixture.nativeElement.querySelectorAll('.account-toggle').length).toBe(1);
      expect(fixture.nativeElement.querySelector('.build-overflow-toggle')).toBeNull();
    });

    it('offers light, dark, or the device\'s theme, marking the one in use', () => {
      const theme = TestBed.inject(ThemeService);
      const option = (label: string) =>
        fixture.nativeElement.querySelector(`.menu-theme-option[aria-label="${label}"]`) as HTMLButtonElement;

      option('Dark theme').click();
      fixture.detectChanges();
      expect(theme.mode).toBe('dark');
      expect(option('Dark theme').getAttribute('aria-pressed')).toBe('true');

      option('Match my device').click();
      fixture.detectChanges();
      expect(theme.mode).toBe('system');
      expect(option('Dark theme').getAttribute('aria-pressed')).toBe('false');
    });

    it('links the static About and What\'s new pages from the account menu, in a new tab', () => {
      const links = [...fixture.nativeElement.querySelectorAll('.account-menu a.menu-row')] as HTMLAnchorElement[];
      expect(links.map(a => [a.textContent?.trim(), a.getAttribute('href'), a.target]))
        .toEqual([['About and credits', '/about.html', '_blank'], ["What's new", '/whats-new.html', '_blank']]);
    });

    it('says when the game data was built, at the foot of the account menu', () => {
      const note = fixture.nativeElement.querySelector('.account-menu .menu-data-built') as HTMLElement;
      expect(note.textContent?.replace(/\s+/g, ' ').trim())
        .toBe(`Game data from DDO Wiki, built ${formatBuiltAt(buildInfo.builtAt)}`);
    });

    it('closes the account menu when an About link is followed', () => {
      (fixture.nativeElement.querySelector('.account-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      const about = fixture.nativeElement.querySelector('.account-menu a[href="/about.html"]') as HTMLAnchorElement;
      // The link opens a new tab; jsdom would try to navigate, so only the handler is under test.
      about.addEventListener('click', event => event.preventDefault());
      about.click();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.account-menu.open')).toBeNull();
    });

    it('shows the active filters in the peek, with no native tooltip on the Filters button to cover it', () => {
      const filters = TestBed.inject(FiltersService);
      filters.setShowRaidItems(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.planner-filter-toggle').hasAttribute('title')).toBe(false);
      expect(fixture.nativeElement.querySelector('.planner-filter-peek')).not.toBeNull();
    });

    it('lists the active filters, removable, both in the peek and at the top of the sheet', () => {
      const filters = TestBed.inject(FiltersService);
      filters.setShowRaidItems(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.planner-filter-peek button[aria-label="Show raid items"]')).not.toBeNull();

      component.toggleFilters();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.planner-filter-peek')).toBeNull();
      expect(fixture.nativeElement.querySelector('.planner-filter-active button[aria-label="Show raid items"]')).not.toBeNull();
    });

    it('keeps the sheet\'s chip row in place when the first filter is set', () => {
      component.toggleFilters();
      fixture.detectChanges();

      const row = fixture.nativeElement.querySelector('.planner-filter-active');
      expect(row.textContent).toContain('No filters');

      TestBed.inject(FiltersService).setShowRaidItems(false);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.planner-filter-active')).toBe(row);
      expect(row.querySelector('button[aria-label="Show raid items"]')).not.toBeNull();
      component.closeFilters();
    });

    it('holds filter changes while the sheet is open, and applies them once it closes', async () => {
      const filters = TestBed.inject(FiltersService);
      let showRaidItems = true;
      const subscription = filters.getItemFilters().subscribe(value => showRaidItems = value.showRaidItems);

      component.toggleFilters();
      filters.setShowRaidItems(false);
      fixture.detectChanges();

      // The sheet's own chip shows it; the planner behind isn't rebuilt yet.
      expect(fixture.nativeElement.querySelector('.planner-filter-active button[aria-label="Show raid items"]')).not.toBeNull();
      expect(showRaidItems).toBe(true);

      component.toggleFilters();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.planner-filter-sheet')).toBeNull();

      await new Promise(resolve => setTimeout(resolve, 50));
      expect(showRaidItems).toBe(false);
      subscription.unsubscribe();
    });

    it('gives the sheet a title and two ways out that both apply the held changes', async () => {
      const filters = TestBed.inject(FiltersService);
      let showRaidItems = true;
      const subscription = filters.getItemFilters().subscribe(value => showRaidItems = value.showRaidItems);

      for (const selector of ['.planner-filter-sheet-header .overlay-close', '.planner-filter-done']) {
        component.toggleFilters();
        fixture.detectChanges();
        const sheet: HTMLElement = fixture.nativeElement.querySelector('.planner-filter-sheet');
        expect(sheet.getAttribute('role')).toBe('dialog');
        expect(sheet.querySelector('#' + sheet.getAttribute('aria-labelledby'))?.textContent?.trim()).toBe('Filters');

        filters.setShowRaidItems(!showRaidItems);
        const expected = !showRaidItems;
        sheet.querySelector<HTMLButtonElement>(selector)!.click();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.planner-filter-sheet')).toBeNull();

        await new Promise(resolve => setTimeout(resolve, 50));
        expect(showRaidItems).toBe(expected);
      }
      subscription.unsubscribe();
    });

    it('has a wordmark that can be dropped for the icon alone', () => {
      expect(fixture.nativeElement.querySelector('.planner-brand-name')?.textContent)
        .toContain('DDO Gear Planner');
    });

    it('counts nothing when no filter is set', () => {
      expect(component.activeFilterCount()).toBe(0);
      expect(fixture.nativeElement.querySelector('.planner-filter-count')).toBeNull();
    });

    it('counts each active filter for the badge that replaces the chip strip', () => {
      const filters = TestBed.inject(FiltersService);
      filters.setLevelRange(1, 20);
      filters.setShowRaidItems(false);
      fixture.detectChanges();

      expect(component.activeFilterCount()).toBe(2);
      expect(fixture.nativeElement.querySelector('.planner-filter-count').textContent.trim()).toBe('2');
    });

    it('shows a chip in the filter sheet for each advanced bonus system switched on, apart from the filters, and switches it off from there', () => {
      const settings = TestBed.inject(ItemBonusSettingsService);
      const chips = () => Array.from(fixture.nativeElement.querySelectorAll('.planner-filter-active .planner-bonus-chip')) as HTMLElement[];
      component.toggleFilters();
      fixture.detectChanges();
      expect(chips()).toEqual([]);

      settings.setEnabled('reaper', true);
      settings.setEnabled('mythic', true);
      fixture.detectChanges();

      expect(chips().map(chip => chip.querySelector('.planner-filter-chip-label')!.textContent)).toEqual(['Mythic', 'Reaper']);
      expect(component.hasAnyActiveFilter()).toBe(false);

      chips()[0].querySelector('button')!.click();
      fixture.detectChanges();

      expect([...settings.getEnabledKindsSnapshot()]).toEqual(['reaper']);
      expect(chips().length).toBe(1);
      component.closeFilters();
    });

    it('still reports whether anything is filtered at all', () => {
      expect(component.hasAnyActiveFilter()).toBe(false);

      TestBed.inject(FiltersService).setShowRaidItems(false);

      expect(component.hasAnyActiveFilter()).toBe(true);
    });
  });

  it('pairs the tracked affixes tab tutorial cue with intro text and a skip action', () => {
    component.trackedAffixesHint = true;

    expect(component.shouldHighlightTrackedAffixes()).toBe(true);
  });

  it('switches to the tracked affixes view from the onboarding cue', () => {
    // The cue used to say "Open Tracked Affixes", meaning a button inside the
    // opposite view's compact rail - which no longer renders below 992px. It
    // performs the step itself now.
    component.trackedAffixesHint = true;
    fixture.detectChanges();

    const action: HTMLButtonElement = fixture.nativeElement
      .querySelector('.planner-onboarding-hint .onboarding-action-button');
    expect(action).not.toBeNull();
    action.click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('affixes');
  });

  it('hides the tracked affixes onboarding cue when dismissed', () => {
    component.trackedAffixesHint = true;

    component.dismissIntro();

    expect(component.shouldHighlightTrackedAffixes()).toBe(false);
  });
});

describe('MainComponent - loading a build by shortId', () => {
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';

  let buildsService: MockedObject<BuildsService>;
  let queryParams: MockedObject<QueryParamsService>;
  let currentBuild: MockedObject<CurrentBuildService>;
  let codec: MockedObject<BuildUrlCodecService>;
  let router: MockedObject<Router>;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let buildIdentity$: BehaviorSubject<BuildUrlIdentity | null>;

  function configure(initialShortId: string | null) {
    // Skip the onboarding/setup-drawer branch so it doesn't interfere with
    // asserting on build-loading behavior specifically.
    localStorage.setItem(onboardingStateKey, JSON.stringify({ completed: true, dismissed: true }));

    paramMap$ = new BehaviorSubject(convertToParamMap(initialShortId ? { shortId: initialShortId } : {}));
    buildIdentity$ = new BehaviorSubject<BuildUrlIdentity | null>(null);
    buildsService = {
      getByShortId: vi.fn().mockName('BuildsService.getByShortId'),
      listMine: vi.fn().mockName('BuildsService.listMine')
    } as unknown as MockedObject<BuildsService>;
    queryParams = {
      applyDecodedBuildParams: vi.fn().mockName('QueryParamsService.applyDecodedBuildParams'),
      getCombinedParams: vi.fn().mockName('QueryParamsService.getCombinedParams'),
      registerOwnedSlots: vi.fn().mockName('QueryParamsService.registerOwnedSlots'),
      register: vi.fn().mockName('QueryParamsService.register'),
      subscribe: vi.fn().mockName('QueryParamsService.subscribe'),
      initialParamsApplied$: of(undefined),
      buildIdentityFromUrl$: buildIdentity$
    } as unknown as MockedObject<QueryParamsService>;
    queryParams.getCombinedParams.mockReturnValue({});
    currentBuild = {
      markLoaded: vi.fn().mockName('CurrentBuildService.markLoaded'),
      confirmOwnership: vi.fn().mockName('CurrentBuildService.confirmOwnership'),
      reset: vi.fn().mockName('CurrentBuildService.reset'),
      restoreIdentity: vi.fn().mockName('CurrentBuildService.restoreIdentity'),
      getCanonicalParamsCache: vi.fn().mockName('CurrentBuildService.getCanonicalParamsCache'),
      acceptCurrentAsBaseline: vi.fn().mockName('CurrentBuildService.acceptCurrentAsBaseline'),
      value: { savedBuildId: null, shortId: null, name: null, isDirty: false, ownership: 'other' },
      // BuildActionsComponent (rendered inside MainComponent's template)
      // also injects CurrentBuildService and subscribes to state$.
      state$: of({ savedBuildId: null, shortId: null, name: null, isDirty: false, ownership: 'other' })
    } as unknown as MockedObject<CurrentBuildService>;
    currentBuild.getCanonicalParamsCache.mockReturnValue(null);
    codec = {
      decode: vi.fn().mockName('BuildUrlCodecService.decode'),
      encode: vi.fn().mockName('BuildUrlCodecService.encode')
    } as unknown as MockedObject<BuildUrlCodecService>;
    router = {
      navigateByUrl: vi.fn().mockName('Router.navigateByUrl'),
      parseUrl: vi.fn().mockName('Router.parseUrl'),
      url: '/',
      // ShoppingListViewService follows the URL's fragment through these.
      events: new Subject()
    } as unknown as MockedObject<Router>;
    // Real Router.parseUrl(url).queryParamMap is what isOnAuthRedirectCallbackUrl()
    // reads to detect Auth0's transient code/state callback URL - none of
    // these tests exercise that URL, so a plain empty map is enough here.
    router.parseUrl.mockReturnValue({ queryParamMap: convertToParamMap({}) } as any);

    TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$ } },
        { provide: BuildsService, useValue: buildsService },
        { provide: QueryParamsService, useValue: queryParams },
        { provide: CurrentBuildService, useValue: currentBuild },
        { provide: BuildUrlCodecService, useValue: codec },
        { provide: Router, useValue: router },
        {
          provide: AuthService,
          useValue: { isAuthenticated$: of(false), user$: of(null), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
        }
      ]
    });
  }

  afterEach(() => {
    localStorage.removeItem(onboardingStateKey);
  });

  it('fetches, decodes, and applies the build when the route has a shortId', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(buildsService.getByShortId).toHaveBeenCalledWith('abc123');
    expect(queryParams.applyDecodedBuildParams).toHaveBeenCalledWith({ Weapon: 'Calamitous Battle Axe' });
    expect(currentBuild.markLoaded).toHaveBeenCalledWith({
      shortId: 'abc123', name: 'My Build', canonicalParams: { Weapon: 'Calamitous Battle Axe' }
    });
  });

  it('opens a followed short link on the equipment tab, whatever tab was last open', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    const equipped = TestBed.inject(EquippedService);
    equipped.setActiveMainTab('affixes');

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.activeTab).toBe('equipment');
  });

  it('shows a followed short link with gear, and keeps the intro out of the way', () => {
    configure('abc123');
    // configure() marks the intro done; this spec is about it not being.
    localStorage.removeItem(onboardingStateKey);
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    // queryParams is a mock here, so the decoded gear never reaches
    // EquippedService - stand in for it having landed.
    vi.spyOn(TestBed.inject(EquippedService), 'isBuildEmpty').mockReturnValue(false);

    TestBed.createComponent(MainComponent).detectChanges();

    expect(TestBed.inject(GoalsBarService).introOpen).toBe(false);
    // Someone else's build, shown as it is: no Basic added to it.
    expect(TestBed.inject(EquippedService).getImportantAffixes().size).toBe(0);
    expect(TestBed.inject(PlannerOnboardingService).shouldShowOnboarding()).toBe(false);
  });

  it('shows an "outdated link" error, keeping the URL intact, if the blob fails to decode', () => {
    // Previously redirected to '/' on ANY failure, throwing the URL away
    // with no way back - a decode failure (the codec dictionary is
    // versioned data - see build-url-codec.service.ts) is a genuinely
    // different situation from a 404 and shouldn't read as one.
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'garbage' }));
    codec.decode.mockReturnValue(null);

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(queryParams.applyDecodedBuildParams).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.componentInstance.loadError).toBe('invalid-link');
    // Must actually flip true, or the error panel never replaces the boot
    // splash (see updateContentReady - isLoadingBuild has to go false on
    // every path out of the fetch, not just the success one).
    expect(fixture.componentInstance.contentReady).toBe(true);
  });

  it('shows a "not found" error, keeping the URL intact, for a 404', () => {
    configure('missing');
    buildsService.getByShortId.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.componentInstance.loadError).toBe('not-found');
  });

  it('shows a retryable "network" error, keeping the URL intact, for anything other than a 404', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.componentInstance.loadError).toBe('network');
  });

  it('retries the same shortId when retryLoad() is called after a network error', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.loadError).toBe('network');

    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    fixture.componentInstance.retryLoad();

    expect(fixture.componentInstance.loadError).toBeNull();
    expect(currentBuild.markLoaded).toHaveBeenCalledWith({
      shortId: 'abc123', name: 'My Build', canonicalParams: { Weapon: 'Calamitous Battle Axe' }
    });
  });

  it('resets CurrentBuildService when the route has no shortId', () => {
    configure(null);

    TestBed.createComponent(MainComponent).detectChanges();

    expect(currentBuild.reset).toHaveBeenCalled();
    expect(buildsService.getByShortId).not.toHaveBeenCalled();
  });

  it('reapplies the cached canonical build (no network fetch) when the URL returns to the bare shortId route after edits', () => {
    // Simulates browser back all the way through a dirty-edit session: once
    // dirty, the build's shortId is dropped from the URL entirely (see
    // QueryParamsService.navigateWithParams), so route.paramMap goes
    // shortId -> null -> shortId again once back navigation reaches the
    // pristine pre-edit history entry. Gear currently applied may still
    // reflect an abandoned edit at that point, so this reapplies the
    // locally cached canonical params (set via markLoaded/markSaved's
    // canonicalParams on the original fetch or a save - see
    // CurrentBuildService.getCanonicalParamsCache) instead of a network
    // re-fetch, which would otherwise flash the loading screen for
    // a build that's already on screen.
    configure('abc123');
    Object.defineProperty(currentBuild, 'value', {
      value: { savedBuildId: 'build-1', shortId: 'abc123', name: 'My Build', isDirty: true, ownership: 'owned' }
    });
    currentBuild.getCanonicalParamsCache.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    TestBed.createComponent(MainComponent).detectChanges();
    expect(buildsService.getByShortId).not.toHaveBeenCalled();

    paramMap$.next(convertToParamMap({})); // dirty edit dropped the shortId to root
    paramMap$.next(convertToParamMap({ shortId: 'abc123' })); // browser back to the bare canonical URL

    expect(currentBuild.getCanonicalParamsCache).toHaveBeenCalledWith('abc123');
    expect(queryParams.applyDecodedBuildParams).toHaveBeenCalledWith({ Weapon: 'Calamitous Battle Axe' });
    expect(buildsService.getByShortId).not.toHaveBeenCalled();
  });

  it('does not fetch or apply anything when returning to the bare shortId route with nothing cached', () => {
    configure('abc123');
    Object.defineProperty(currentBuild, 'value', {
      value: { savedBuildId: 'build-1', shortId: 'abc123', name: 'My Build', isDirty: true, ownership: 'owned' }
    });
    currentBuild.getCanonicalParamsCache.mockReturnValue(null);

    TestBed.createComponent(MainComponent).detectChanges();

    paramMap$.next(convertToParamMap({}));
    paramMap$.next(convertToParamMap({ shortId: 'abc123' }));

    expect(buildsService.getByShortId).not.toHaveBeenCalled();
    expect(queryParams.applyDecodedBuildParams).not.toHaveBeenCalled();
  });

  it('restores identity via restoreIdentity() when the URL carries one but the route has no shortId', () => {
    // Simulates browser back/forward through a mid-edit history entry: the
    // shortId is still dropped from the route, but the b= blob carries the
    // build's identity, which buildIdentityFromUrl$ (driven by
    // AppComponent's NavigationEnd -> updateFromParams) emits.
    configure(null);

    TestBed.createComponent(MainComponent).detectChanges();
    currentBuild.reset.mockClear();

    buildIdentity$.next({ shortId: 'abc123', name: 'My Build' });

    expect(currentBuild.restoreIdentity).toHaveBeenCalledWith({ shortId: 'abc123', name: 'My Build' });
    expect(currentBuild.reset).not.toHaveBeenCalled();
  });

  it('does not reset CurrentBuildService when the shortId was only dropped for a self-triggered live-edit URL rewrite', () => {
    // The very moment a loaded build's shortId is dropped from the URL (the
    // self-triggered write itself), buildIdentityFromUrl$ never fires at
    // all (AppComponent skips updateFromParams for that navigation) - route
    // paramMap going to null on its own must not wipe state in that gap.
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    TestBed.createComponent(MainComponent).detectChanges();
    currentBuild.reset.mockClear();

    paramMap$.next(convertToParamMap({}));

    expect(currentBuild.reset).not.toHaveBeenCalled();
  });

  it('re-fetches when the route reuses the component but the shortId changes', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    TestBed.createComponent(MainComponent).detectChanges();
    expect(buildsService.getByShortId).toHaveBeenCalledWith('abc123');

    paramMap$.next(convertToParamMap({ shortId: 'xyz789' }));

    expect(buildsService.getByShortId).toHaveBeenCalledWith('xyz789');
  });

  it('does not re-fetch the same shortId that is already loaded', () => {
    configure('abc123');
    Object.defineProperty(currentBuild, 'value', {
      value: { savedBuildId: 'build-1', shortId: 'abc123', name: 'My Build', isDirty: false, ownership: 'owned' }
    });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(buildsService.getByShortId).not.toHaveBeenCalled();
  });

  it('confirms ownership against listMine() when the viewer is signed in', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(of([
      { id: 'build-1', shortId: 'abc123', name: 'My Build', blob: 'z1.xxx' },
      { id: 'build-2', shortId: 'other', name: 'Other', blob: 'z1.yyy' }
    ]));

    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });
    TestBed.createComponent(MainComponent).detectChanges();

    expect(currentBuild.confirmOwnership).toHaveBeenCalledWith('abc123', 'build-1');
  });

  it('does not confirm ownership when signed out', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(buildsService.listMine).not.toHaveBeenCalled();
    expect(currentBuild.confirmOwnership).not.toHaveBeenCalled();
  });

  it('denies ownership (confirmOwnership with null) when signed in but listMine has no matching build', () => {
    // The negative case matters as much as the positive one: ownership must
    // not be left at 'unknown' forever just because no match turned up -
    // see CurrentBuildService.confirmOwnership's comment.
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(of([
      { id: 'build-2', shortId: 'other', name: 'Other', blob: 'z1.yyy' }
    ]));
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(currentBuild.confirmOwnership).toHaveBeenCalledWith('abc123', null);
  });

  it('degrades to not-owned if the ownership check itself fails, rather than leaving it unresolved forever', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(throwError(() => new Error('network down')));
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(currentBuild.confirmOwnership).toHaveBeenCalledWith('abc123', null);
  });

  it('does not re-check listMine after a failed check republishes the build identity', () => {
    // The real confirmOwnership() republishes the identity on
    // buildIdentityFromUrl$, which re-enters confirmOwnershipIfSignedIn. A
    // failure that wasn't memoized retried from there, forever - with a
    // dead Auth0 refresh token, each lap was a failed /oauth/token exchange,
    // and enough clients doing that exhausted the tenant's rate limit.
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(throwError(() => new Error('invalid refresh token')));
    let republished = 0;
    currentBuild.confirmOwnership.mockImplementation((shortId: string) => {
      // Bounded so a regression fails the assertion below rather than
      // recursing until the stack overflows.
      if (republished++ < 5) {
        buildIdentity$.next({ shortId, name: 'My Build' });
      }
    });
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();

    expect(vi.mocked(buildsService.listMine).mock.calls.length).toBe(1);
  });

  it('confirms ownership after a history restore too, not just the initial fetch', () => {
    // Ownership can't travel through the URL any more (see
    // BuildUrlIdentity's comment) - restoreIdentity alone can't resolve it,
    // so the buildIdentityFromUrl$ subscriber has to re-run the same check
    // loadBuildFromRoute uses on a fresh fetch.
    configure(null);
    buildsService.listMine.mockReturnValue(of([
      { id: 'build-1', shortId: 'abc123', name: 'My Build', blob: 'z1.xxx' }
    ]));
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();
    buildIdentity$.next({ shortId: 'abc123', name: 'My Build' });

    expect(currentBuild.confirmOwnership).toHaveBeenCalledWith('abc123', 'build-1');
  });

  it('does not re-check listMine for a shortId already confirmed this session', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(of([
      { id: 'build-1', shortId: 'abc123', name: 'My Build', blob: 'z1.xxx' }
    ]));
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$: of(true), user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();
    expect(vi.mocked(buildsService.listMine).mock.calls.length).toBe(1);

    // A later history restore lands back on the same build's identity -
    // already resolved this session, so bouncing through it again via
    // browser back/forward must not spam listMine().
    buildIdentity$.next({ shortId: 'abc123', name: 'My Build' });

    expect(vi.mocked(buildsService.listMine).mock.calls.length).toBe(1);
  });

  it('clears the ownership memo on an auth transition, so a re-check can happen', () => {
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    buildsService.listMine.mockReturnValue(of([
      { id: 'build-1', shortId: 'abc123', name: 'My Build', blob: 'z1.xxx' }
    ]));
    const isAuthenticated$ = new BehaviorSubject(true);
    TestBed.overrideProvider(AuthService, {
      useValue: { isAuthenticated$, user$: of({ sub: 'user-1' }), isLoading$: of(false), signIn: () => { }, signOut: () => { } }
    });

    TestBed.createComponent(MainComponent).detectChanges();
    expect(vi.mocked(buildsService.listMine).mock.calls.length).toBe(1);

    isAuthenticated$.next(false);
    isAuthenticated$.next(true);
    buildIdentity$.next({ shortId: 'abc123', name: 'My Build' });

    expect(vi.mocked(buildsService.listMine).mock.calls.length).toBe(2);
  });

  it('keeps contentReady false while the shortId fetch is in flight, then flips it true once loaded', () => {
    configure('abc123');
    const response = new Subject<{
      name: string;
      blob: string;
    }>();
    buildsService.getByShortId.mockReturnValue(response.asObservable());
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.contentReady).toBe(false);

    response.next({ name: 'My Build', blob: 'z1.xxx' });
    response.complete();

    expect(fixture.componentInstance.contentReady).toBe(true);
  });

  it('stays not-ready on the transient Auth0 redirect callback URL even once isLoading$ has cleared', () => {
    // Regression test for a real timing bug in auth0-angular: it fires
    // router.navigateByUrl(appState.target) and then, without awaiting that
    // navigation, immediately flips isLoading$ to false - so isLoading$ can
    // report false while the router is still sitting on the transient
    // callback URL (which carries code/state query params) and hasn't yet
    // landed on the real target. Trusting isLoading$ alone here previously
    // let this component briefly render as "no build loaded" before the
    // router's own navigation replaced it.
    configure('abc123');
    buildsService.getByShortId.mockReturnValue(of({ name: 'My Build', blob: 'z1.xxx' }));
    codec.decode.mockReturnValue({ Weapon: 'Calamitous Battle Axe' });
    router.parseUrl.mockReturnValue({ queryParamMap: convertToParamMap({ code: 'abc', state: 'xyz' }) } as any);

    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.contentReady).toBe(false);
  });
});
