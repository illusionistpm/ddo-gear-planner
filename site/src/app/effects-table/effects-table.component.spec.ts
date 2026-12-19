import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { EffectsTableComponent } from './effects-table.component';
import { FiltersService } from '../planner/filters.service';
import { EquippedService } from '../planner/equipped.service';
import { Item } from '../gear/item';
import { AffixSourceHighlightService } from '../planner/affix-source-highlight.service';

describe('EffectsTableComponent', () => {
  let component: EffectsTableComponent;
  let fixture: ComponentFixture<EffectsTableComponent>;
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';
  const legacyOnboardingKey = 'ddo-planner-onboarding-affix-type-opened';
  /** The chip cue waits for gear: before that, "Start by choosing one item" is the step. */
  const buildHasGear = () => vi.spyOn(component.equipped, 'isBuildEmpty').mockReturnValue(false);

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
    fixture = TestBed.createComponent(EffectsTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    // From level 20 the Max Filigree Slots affix is tracked automatically; keep it out of these specs' rows.
    // (After creation, because restoring the URL resets the level range.)
    TestBed.inject(FiltersService).setLevelRange(1, 19);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('groups regular affixes without filtering them', () => {
    component.boolAffixNames = ['Deathblock'];
    component.boolAffixMap.set('Deathblock', [{ bonusType: 'Bool', value: 1 }]);
    component.affixNames = ['Strength', 'Armor-Piercing', 'Cold Lore'];

    expect(component.getFilteredBoolAffixNames()).toEqual(['Deathblock']);
    expect(component.getAffixGroups()).toContainEqual({ name: 'Attributes', affixes: ['Strength'] });
    expect(component.getAffixGroups()).toContainEqual({ name: 'Offense', affixes: ['Armor-Piercing'] });
    expect(component.getAffixGroups()).toContainEqual({ name: 'Casting', affixes: ['Cold Lore'] });
  });

  it('alternates the category sections\' edges, lighter then darker', () => {
    TestBed.inject(EquippedService).setImportantAffixes(['Strength', 'Dodge', 'Melee Power', 'Spell Points']);
    fixture.detectChanges();

    const alt = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.tracked-affix-section.category-section'))
      .map(section => section.classList.contains('category-section-alt'));
    expect(alt.length).toBeGreaterThan(2);
    expect(alt).toEqual(alt.map((_, index) => index % 2 === 1));
  });

  it('combines checklist affixes with utility affixes in one display group', () => {
    component.boolAffixNames = ['Feather Falling'];
    component.boolAffixMap.set('Feather Falling', [{ bonusType: 'Bool', value: 1 }]);
    component.affixNames = ['Speed', 'Deadly'];

    expect(component.getTrackedAffixGroups()).toContainEqual({
      name: 'Utility & Checklist',
      affixes: ['Speed'],
      checklistAffixes: ['Feather Falling']
    });
  });

  it('holds the bonus-chip step back until the start card is answered', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = true;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [{ bonusType: 'Enhancement', value: 0 }]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.shouldShowAffixTypeHint()).toBe(false);
  });

  it('keeps the goals bar at the top of the panel, with no editor to open', () => {
    expect(fixture.nativeElement.querySelector('.tracked-affixes-content > app-goals-bar .goals-bar')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.affix-editor')).toBeNull();
  });

  it('lists bans below every goal group, not in the goals bar', () => {
    TestBed.inject(EquippedService).setImportantAffixes(['Strength', 'Dodge']);
    TestBed.inject(EquippedService).banAffix('Incite');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banned = el.querySelector('app-banned-affixes .banned-affixes')!;
    expect(banned?.textContent).toContain('Incite');
    expect(el.querySelector('app-goals-bar .banned-affixes')).toBeNull();
    const groups = el.querySelectorAll('.tracked-affixes-content .tracked-affix-row');
    expect(groups.length).toBeGreaterThan(0);
    expect(groups[groups.length - 1].compareDocumentPosition(banned) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('Clear build goals, at the foot of the list', () => {
    const el = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) => Array.from(el().querySelectorAll<HTMLButtonElement>('.tracked-affixes-clear button'))
      .find(b => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(label));

    beforeEach(() => {
      component.onboardingActive = false;
      TestBed.inject(EquippedService).setImportantAffixes(['Strength', 'Dodge']);
      fixture.detectChanges();
    });

    it('sits after the tracked list, not in the bar', () => {
      const clear = el().querySelector('.tracked-affixes-clear')!;
      expect(clear).not.toBeNull();
      expect(clear.nextElementSibling).toBeNull();
      expect(el().querySelector('app-goals-bar')?.textContent).not.toContain('Clear');
    });

    it('is kept out of the intro, and out of an empty list', () => {
      component.onboardingActive = true;
    buildHasGear();
      fixture.detectChanges();
      expect(button('Clear build goals')).toBeUndefined();

      component.onboardingActive = false;
      TestBed.inject(EquippedService).setImportantAffixes([]);
      fixture.detectChanges();
      expect(button('Clear build goals')).toBeUndefined();
    });

    it('asks first, in place, and No leaves the goals alone', () => {
      button('Clear build goals')!.click();
      fixture.detectChanges();
      expect(el().querySelector('.tracked-affixes-clear-question')?.textContent).toContain('Clear all build goals?');
      expect(document.activeElement).toBe(button('No'));

      button('No')!.click();
      fixture.detectChanges();
      expect(TestBed.inject(EquippedService).getImportantAffixes().size).toBe(2);
      expect(document.activeElement).toBe(button('Clear build goals'));
    });

    it('clears every tracked affix on Yes, and moves focus to the goal search', () => {
      button('Clear build goals')!.click();
      fixture.detectChanges();
      button('Yes')!.click();
      fixture.detectChanges();

      expect(TestBed.inject(EquippedService).getImportantAffixes().size).toBe(0);
      expect(button('Clear')).toBeUndefined();
      expect(document.activeElement).toBe(el().querySelector('app-goals-bar input'));
    });

    it('drops the question when the goals change under it', () => {
      button('Clear build goals')!.click();
      fixture.detectChanges();

      TestBed.inject(EquippedService).addImportantAffix('Wisdom');
      fixture.detectChanges();

      expect(component.confirmingClear).toBe(false);
      expect(button('Clear build goals')).toBeDefined();
    });
  });

  it('holds the bonus-chip step back while the intro\'s goals step is showing', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.introOpen = true;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [{ bonusType: 'Enhancement', value: 0 }]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.shouldShowAffixTypeHint()).toBe(false);
  });

  it('targets the first missing-value chip in the first non-utility onboarding group', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.affixNames = ['Speed', 'Strength'];
    component.affixMap.set('Speed', [
      { bonusType: 'Enhancement', value: 30 },
    ]);
    component.affixMap.set('Strength', [
      { bonusType: 'Enhancement', value: 0 },
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => affixName === 'Strength' ? ['Enhancement', 'Equipment'] : []);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => affixName === 'Strength' && bonusType === 'Enhancement' ? 8 : 0);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.isOnboardingTargetChip('Speed', 'Enhancement')).toBe(false);
    expect(component.isOnboardingTargetChip('Strength', 'Enhancement')).toBe(true);
    expect(component.isOnboardingTargetChip('Strength', 'Equipment')).toBe(false);
  });

  it('falls back to a covered chip when every onboarding chip already has value', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.isOnboardingTargetChip('Strength', 'Equipment')).toBe(true);
  });

  it('falls back to the first utility checklist chip when it is the only onboarding group', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.boolAffixNames = ['Feather Falling'];
    component.boolAffixMap.set('Feather Falling', [{ bonusType: 'Bool', value: 1 }]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.isOnboardingTargetChip('Feather Falling', 'Bool')).toBe(true);
  });

  it('leaves the chip cue to the gear\'s first step while the build is empty', () => {
    component.onboardingActive = true;
    component.needsStart = false;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.equipped, 'isBuildEmpty').mockReturnValue(true);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.shouldShowAffixTypeHint()).toBe(false);
  });

  it('pairs the tracked affix chip tutorial cue with intro text and a skip action', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    (component as any).refreshTrackedAffixDisplay();

    expect(component.shouldShowAffixTypeHint()).toBe(true);
    expect(component.isOnboardingTargetChip('Strength', 'Equipment')).toBe(true);
  });

  it('completes onboarding when a tracked affix chip opens item suggestions', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn((component as any).suggestionDrawer, 'openBonusType').mockReturnValue(undefined);
    (component as any).refreshTrackedAffixDisplay();

    component.showItemsWithBonusType('Strength', 'Equipment');

    expect(component.onboardingActive).toBe(false);
    expect((component as any).suggestionDrawer.openBonusType).toHaveBeenCalledWith('Strength', 'Equipment', true);
  });

  it('hides the tracked affix onboarding cue when dismissed', () => {
    component.onboardingActive = true;
    buildHasGear();
    component.needsStart = false;
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 13 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    (component as any).refreshTrackedAffixDisplay();

    component.dismissIntro();

    expect(component.shouldShowAffixTypeHint()).toBe(false);
    expect(component.isOnboardingTargetChip('Strength', 'Equipment')).toBe(false);
  });

  it('toggles category collapse state by group name', () => {
    expect(component.isAffixGroupCollapsed('Offense')).toBe(false);

    component.toggleAffixGroup('Offense');
    expect(component.isAffixGroupCollapsed('Offense')).toBe(true);

    component.toggleAffixGroup('Offense');
    expect(component.isAffixGroupCollapsed('Offense')).toBe(false);
  });

  it('lists all-level bonus types unavailable due to filtering', () => {
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 0 },
      { bonusType: 'Insight', value: 0 },
    ]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(0);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue(['Equipment', 'Insight', 'Quality']);

    expect(component.getVisibleTypes('Strength')).toEqual([]);
    expect(component.getUnavailableTypes('Strength').map(type => type.label)).toEqual(['Equipment', 'Insight', 'Quality']);
  });

  it('keeps zero-value bonus type buttons when filtered gear can provide that type', () => {
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 0 },
      { bonusType: 'Insight', value: 0 },
    ]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName, bonusType) => bonusType === 'Equipment' ? 12 : 0);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue(['Equipment', 'Insight']);

    expect(component.getVisibleTypes('Strength')).toEqual([
      {
        bonusType: 'Equipment',
        value: 0,
        label: 'Equipment',
        sourceAffixName: 'Strength',
        sourceBonusType: 'Equipment',
      },
    ]);
    expect(component.getUnavailableTypes('Strength').map(type => type.label)).toEqual(['Insight']);
    expect(component.isBonusTypeUnavailableAtCurrentLevelRange('Strength', { bonusType: 'Equipment', value: 0 })).toBe(false);
  });

  it('keeps equipped bonus type buttons even when the filtered max is zero', () => {
    component.affixMap.set('Strength', [
      { bonusType: 'Equipment', value: 12 },
    ]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(0);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue(['Equipment']);

    expect(component.getVisibleTypes('Strength')).toEqual([
      {
        bonusType: 'Equipment',
        value: 12,
        label: 'Equipment',
        sourceAffixName: 'Strength',
        sourceBonusType: 'Equipment',
      },
    ]);
  });

  it('shows universal spell power rows under specific spell power affixes', () => {
    component.affixMap.set('Light Spell Power', [
      { bonusType: 'Enhancement', value: 120 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => {
      if (affixName === 'Light Spell Power') {
        return ['Enhancement'];
      }
      if (affixName === 'Universal Spell Power') {
        return ['Implement', 'Profane'];
      }
      return [];
    });
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => {
      if (affixName === 'Light Spell Power' && bonusType === 'Enhancement') {
        return 150;
      }
      if (affixName === 'Universal Spell Power' && bonusType === 'Implement') {
        return 32;
      }
      if (affixName === 'Universal Spell Power' && bonusType === 'Profane') {
        return 25;
      }
      return 0;
    });
    vi.spyOn(component.equipped, 'getCurrentValueForAffixType').mockImplementation((affixName: string, bonusType: string) => affixName === 'Universal Spell Power' && bonusType === 'Implement' ? 30 : 0);

    const visibleTypes = component.getVisibleTypes('Light Spell Power');

    expect(visibleTypes).toContainEqual({
      bonusType: 'Enhancement',
      value: 120,
      label: 'Enhancement',
      sourceAffixName: 'Light Spell Power',
      sourceBonusType: 'Enhancement',
    });
    expect(visibleTypes).toContainEqual({
      bonusType: 'Implement',
      value: 30,
      label: 'Universal Implement',
      sourceAffixName: 'Universal Spell Power',
      sourceBonusType: 'Implement',
    });
    expect(visibleTypes).toContainEqual({
      bonusType: 'Profane',
      value: 0,
      label: 'Universal Profane',
      sourceAffixName: 'Universal Spell Power',
      sourceBonusType: 'Profane',
    });
  });

  it('does not also show a plain per-element row for a universal-companion-only bonus type', () => {
    // "Implement" spell power only ever comes from Universal Spell Power, so
    // ungrouping the companion affix leaks it onto Cold Spell Power's level types.
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => {
      if (affixName === 'Cold Spell Power') {
        return ['Equipment', 'Implement'];
      }
      if (affixName === 'Universal Spell Power') {
        return ['Implement'];
      }
      return [];
    });
    vi.spyOn(component.gearDB, 'isBonusTypeOnlyFromUniversalCompanion').mockImplementation((affixName: string, bonusType: string) => affixName === 'Cold Spell Power' && bonusType === 'Implement');
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => {
      if (affixName === 'Cold Spell Power' && bonusType === 'Equipment') {
        return 150;
      }
      if (affixName === 'Universal Spell Power' && bonusType === 'Implement') {
        return 32;
      }
      return 0;
    });
    vi.spyOn(component.equipped, 'getCurrentValueForAffixType').mockReturnValue(0);

    const visibleTypes = component.getVisibleTypes('Cold Spell Power');
    const implementRows = visibleTypes.filter(type => type.bonusType === 'Implement');

    expect(implementRows).toEqual([
      {
        bonusType: 'Implement',
        value: 0,
        label: 'Universal Implement',
        sourceAffixName: 'Universal Spell Power',
        sourceBonusType: 'Implement',
      },
    ]);
    expect(visibleTypes.some(type => type.label === 'Implement')).toBe(false);
  });

  it('routes universal spell power rows to the universal source affix', () => {
    const type = {
      bonusType: 'Implement',
      value: 30,
      label: 'Universal Implement',
      sourceAffixName: 'Universal Spell Power',
      sourceBonusType: 'Implement',
    };

    expect(component.getSourceAffixName('Light Spell Power', type)).toBe('Universal Spell Power');
    expect(component.getSourceBonusType(type)).toBe('Implement');
  });

  it('shows universal spell lore rows under specific lore affixes', () => {
    component.affixMap.set('Light Lore', [
      { bonusType: 'Equipment', value: 22 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => {
      if (affixName === 'Light Lore') {
        return ['Equipment'];
      }
      if (affixName === 'Universal Spell Lore') {
        return ['Artifact'];
      }
      return [];
    });
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => affixName === 'Universal Spell Lore' && bonusType === 'Artifact' ? 5 : 1);
    vi.spyOn(component.equipped, 'getCurrentValueForAffixType').mockReturnValue(0);

    expect(component.getVisibleTypes('Light Lore')).toContainEqual({
      bonusType: 'Artifact',
      value: 0,
      label: 'Universal Artifact',
      sourceAffixName: 'Universal Spell Lore',
      sourceBonusType: 'Artifact',
    });
  });

  it('shows universal spell critical damage rows under specific intensity affixes', () => {
    component.affixMap.set('Fire Intensity', [
      { bonusType: 'Equipment', value: 12 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => {
      if (affixName === 'Fire Intensity') {
        return ['Equipment'];
      }
      if (affixName === 'Universal Spell Critical Damage') {
        return ['Legendary'];
      }
      return [];
    });
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => affixName === 'Universal Spell Critical Damage' && bonusType === 'Legendary' ? 15 : 1);
    vi.spyOn(component.equipped, 'getCurrentValueForAffixType').mockReturnValue(0);

    expect(component.getVisibleTypes('Fire Intensity')).toContainEqual({
      bonusType: 'Legendary',
      value: 0,
      label: 'Universal Legendary',
      sourceAffixName: 'Universal Spell Critical Damage',
      sourceBonusType: 'Legendary',
    });
  });

  it('explains unavailable bonus types in the tooltip', () => {
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(0);

    expect(component.getBonusTypeTooltip('Strength', { bonusType: 'Equipment', value: 0 }))
      .toBe('No gear with this bonus type is available in the current level range.');
  });

  it('says a zero-value available bonus type is not covered yet, rather than calling it low', () => {
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(10);

    expect(component.getBonusTypeTooltip('Strength', { bonusType: 'Equipment', value: 0 }))
      .toBe('Not covered yet (best available: 10)');
  });

  it('does not show a numeric best-available value for an uncovered checklist affix', () => {
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(1);

    expect(component.getBonusTypeTooltip('Deathblock', { bonusType: 'Bool', value: 0 }))
      .toBe('Not covered yet');
  });

  it('names every slot and item tied for the counted value in a bonus type\'s tooltip', async () => {
    const equipped = TestBed.inject(EquippedService);
    const strength = (value: number) => [{ name: 'Strength', type: 'Enhancement', value }];
    const item = (name: string, slot: string, affixes: Array<{ name: string; type: string; value: number }>) =>
      new Item({ name, slot, type: slot, ml: 1, affixes, url: '', crafting: [], quests: [] });
    equipped.addImportantAffix('Strength');
    equipped.set(item('Mighty Belt', 'Belt', strength(10)));
    equipped.set(item('Mighty Gloves', 'Gloves', strength(10)));
    equipped.set(item('Weaker Boots', 'Boots', strength(8)));
    await fixture.whenStable();
    fixture.detectChanges();

    const chip = Array.from(fixture.nativeElement.querySelectorAll('.tracked-bonus-chip') as NodeListOf<HTMLElement>)
      .find(element => element.textContent?.includes('Enhancement:'));
    const title = chip?.getAttribute('title') ?? '';

    expect(title).toContain('Provided by:\n- Belt: Mighty Belt\n- Gloves: Mighty Gloves');
    expect(title).not.toContain('Weaker Boots');
  });

  it('points the gear list at the slots supplying a bonus type while its chip is hovered', async () => {
    const equipped = TestBed.inject(EquippedService);
    const strength = (value: number) => [{ name: 'Strength', type: 'Enhancement', value }];
    const item = (name: string, slot: string, affixes: Array<{ name: string; type: string; value: number }>) =>
      new Item({ name, slot, type: slot, ml: 1, affixes, url: '', crafting: [], quests: [] });
    equipped.addImportantAffix('Strength');
    equipped.set(item('Mighty Belt', 'Belt', strength(10)));
    equipped.set(item('Weaker Boots', 'Boots', strength(8)));
    await fixture.whenStable();
    fixture.detectChanges();
    let targets: ReadonlySet<string> = new Set();
    const subscription = TestBed.inject(AffixSourceHighlightService).targets$.subscribe(value => targets = value);

    const chip = Array.from(fixture.nativeElement.querySelectorAll('.tracked-bonus-chip') as NodeListOf<HTMLElement>)
      .find(element => element.textContent?.includes('Enhancement:'))!;
    chip.dispatchEvent(new MouseEvent('mouseenter'));

    expect([...targets]).toEqual(['Belt']);

    chip.dispatchEvent(new MouseEvent('mouseleave'));

    expect([...targets]).toEqual([]);
    subscription.unsubscribe();
  });

  it('tracks chips without depending on component method binding', () => {
    const trackChip = component.trackChip;

    expect(trackChip(0, {
      sourceAffixName: 'Universal Spell Power',
      bonusType: 'Implement',
      label: 'Universal Implement',
      currentValue: 0,
      maxValue: 32,
      valueClass: '',
      eliminated: false,
      ignored: false,
      unavailable: false,
      tooltip: '',
    })).toBe('Universal Spell Power\0Implement');
  });

  it('follows the tracked-affix grouping mode', () => {
    // The Group by control lives in the workspace toolbar now; this component
    // only renders whichever mode EquippedService reports.
    const equipped = TestBed.inject(EquippedService);

    expect(component.groupMode).toBe('category');
    equipped.setTrackedAffixGroupMode('slots');
    expect(component.groupMode).toBe('slots');
    equipped.setTrackedAffixGroupMode('category');
    expect(component.groupMode).toBe('category');
  });

  it('buckets uncovered types by remaining supply, set-only first then by slot count', () => {
    component.affixNames = ['Strength', 'Fire Intensity', 'Dexterity'];
    component.affixMap.set('Strength', [{ bonusType: 'Profane', value: 0 }]);
    component.affixMap.set('Fire Intensity', [{ bonusType: 'Legendary', value: 0 }]);
    component.affixMap.set('Dexterity', [{ bonusType: 'Insight', value: 0 }]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(5);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(5);
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockImplementation((_affixName: any, bonusType: any) => {
      if (bonusType === 'Legendary') {
        return { tier: 'set-only', slotCount: 0, eliminated: false, setSources: [] };
      }
      if (bonusType === 'Profane') {
        return { tier: 'scarce', slotCount: 1, eliminated: false, setSources: [] };
      }
      return { tier: 'common', slotCount: 7, eliminated: false, setSources: [] };
    });

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['set-only', '1', '5plus']);
    expect(groups[0].rows[0].affixName).toBe('Fire Intensity');
    expect(groups[1].rows[0].chips[0].bonusType).toBe('Profane');
  });

  it('puts Max Filigree Slots in its own Minor Artifact bucket above the set-only one', () => {
    component.affixNames = ['Strength', 'Fire Intensity', 'Max Filigree Slots'];
    component.affixMap.set('Strength', [{ bonusType: 'Profane', value: 0 }]);
    component.affixMap.set('Fire Intensity', [{ bonusType: 'Legendary', value: 0 }]);
    component.affixMap.set('Max Filigree Slots', [{ bonusType: 'Untyped', value: 0 }]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(5);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(5);
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockImplementation((_affixName: any, bonusType: any) => {
      if (bonusType === 'Legendary') {
        return { tier: 'set-only', slotCount: 0, eliminated: false, setSources: [] };
      }
      return { tier: 'scarce', slotCount: 2, eliminated: false, setSources: [] };
    });

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['minor-artifact', 'set-only', '2']);
    expect(groups[0].label).toBe('Minor Artifact');
    expect(groups[0].rows.map(row => row.affixName)).toEqual(['Max Filigree Slots']);
  });

  it('files filigree and Mythic/Reaper/Fortune chips in their own buckets, not by open gear slots', () => {
    component.affixNames = ['Physical Sheltering'];
    component.affixMap.set('Physical Sheltering', [
      { bonusType: 'Profane', value: 0 },
      { bonusType: 'Filigree', value: 0 },
      { bonusType: 'Mythic', value: 0 },
      { bonusType: 'Reaper', value: 0 },
      { bonusType: 'Fortune', value: 0 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(5);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(5);
    // No item in game data carries these types, so availability by gear slots finds none.
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockImplementation((_affixName: any, bonusType: any) =>
      bonusType === 'Profane'
        ? { tier: 'scarce', slotCount: 2, eliminated: false, setSources: [] }
        : { tier: 'unavailable', slotCount: 0, eliminated: false, setSources: [] });

    const groups = component.getSlotGroups();

    expect(groups.map(group => [group.key, group.label, group.rows.flatMap(row => row.chips.map(chip => chip.bonusType))]))
      .toEqual([
        ['filigree', 'Filigree', ['Filigree']],
        ['item-bonuses', 'Advanced bonuses', ['Fortune', 'Mythic', 'Reaper']],
        ['2', '2 open slots', ['Profane']],
      ]);
  });

  it('keeps every bonus type of one affix on a single row within a bucket', () => {
    component.affixNames = ['Fortitude Save'];
    component.affixMap.set('Fortitude Save', [
      { bonusType: 'Insight', value: 0 },
      { bonusType: 'Resistance', value: 0 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(5);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(5);
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockReturnValue({
      tier: 'scarce', slotCount: 2, eliminated: false, setSources: [],
    });

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['2']);
    expect(groups[0].rows.length).toBe(1);
    expect(groups[0].rows[0].affixName).toBe('Fortitude Save');
    expect(new Set(groups[0].rows[0].chips.map(chip => chip.bonusType)))
      .toEqual(new Set(['Insight', 'Resistance']));
  });

  it('puts sufficiently-covered types in the mostly-covered bucket instead of the slot buckets', () => {
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [
      { bonusType: 'Enhancement', value: 6 },
      { bonusType: 'Insight', value: 0 },
    ]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(8);
    const remaining = vi.spyOn((component as any).availability, 'getRemainingAvailability').mockReturnValue({
      tier: 'common', slotCount: 9, eliminated: false, setSources: [],
    });

    const groups = component.getSlotGroups();

    // Enhancement is sufficient (6 >= 3/4 of 8) and lands in "covered" without
    // querying availability; Insight is still grouped by remaining supply.
    expect(groups.map(group => group.key)).toEqual(['5plus', 'covered']);
    expect(groups[0].rows[0].chips[0].bonusType).toBe('Insight');
    expect(groups[1].rows[0].chips[0].bonusType).toBe('Enhancement');
    expect(remaining).toHaveBeenCalledTimes(1);
  });

  it('puts eliminated types in the ruled-out bucket at the bottom', () => {
    component.affixNames = ['Strength', 'Dexterity'];
    component.affixMap.set('Strength', [{ bonusType: 'Profane', value: 0 }]);
    component.affixMap.set('Dexterity', [{ bonusType: 'Insight', value: 0 }]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(6);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(6);
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockImplementation((_affixName: any, bonusType: any) => bonusType === 'Profane'
      ? { tier: 'unavailable', slotCount: 0, eliminated: true, setSources: [] }
      : { tier: 'scarce', slotCount: 2, eliminated: false, setSources: [] });

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['2', 'ruled-out']);
    expect(groups[1].rows[0].chips[0].eliminated).toBe(true);
  });

  it('puts the mostly-covered bucket after the ruled-out bucket', () => {
    component.affixNames = ['Strength', 'Dexterity', 'Wisdom'];
    component.affixMap.set('Strength', [{ bonusType: 'Profane', value: 0 }]);
    component.affixMap.set('Dexterity', [{ bonusType: 'Insight', value: 0 }]);
    component.affixMap.set('Wisdom', [{ bonusType: 'Enhancement', value: 6 }]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(6);
    vi.spyOn(component.gearDB, 'getBestValueForAffix').mockReturnValue(6);
    vi.spyOn((component as any).availability, 'getRemainingAvailability').mockImplementation((_affixName: any, bonusType: any) => bonusType === 'Profane'
      ? { tier: 'unavailable', slotCount: 0, eliminated: true, setSources: [] }
      : { tier: 'scarce', slotCount: 2, eliminated: false, setSources: [] });

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['2', 'ruled-out', 'covered']);
    expect(groups[2].rows[0].affixName).toBe('Wisdom');
  });

  it('collects checked checklist affixes into the mostly-covered bucket\'s checklist row', () => {
    component.boolAffixNames = ['Deathblock'];
    component.boolAffixMap.set('Deathblock', [{ bonusType: 'Bool', value: 1 }]);

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['covered']);
    expect(groups[0].rows).toEqual([]);
    expect(groups[0].checklistAffixes).toEqual(['Deathblock']);
  });

  it('routes a set-only need through the bonus-type drawer, which lists the sets', () => {
    vi.spyOn((component as any).suggestionDrawer, 'openBonusType').mockReturnValue(undefined);

    component.showItemsWithBonusType('Kinetic Lore', 'Artifact');

    expect((component as any).suggestionDrawer.openBonusType).toHaveBeenCalledWith('Kinetic Lore', 'Artifact', true);
  });

  it('treats a type at or above 3/4 of the best value as sufficient', () => {
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(8);

    expect(component.isBonusTypeSufficient('Strength', { bonusType: 'Profane', value: 6 })).toBe(true);
    expect(component.isBonusTypeSufficient('Strength', { bonusType: 'Profane', value: 5 })).toBe(false);
    expect(component.isBonusTypeSufficient('Strength', { bonusType: 'Profane', value: 0 })).toBe(false);
  });

  it('does not query availability for sufficiently-covered types when grouping by slots', () => {
    component.affixNames = ['Strength'];
    component.affixMap.set('Strength', [{ bonusType: 'Profane', value: 7 }]);
    vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(8);
    const remaining = vi.spyOn((component as any).availability, 'getRemainingAvailability').mockReturnValue(undefined);

    const groups = component.getSlotGroups();

    expect(groups.map(group => group.key)).toEqual(['covered']);
    expect(remaining).not.toHaveBeenCalled();
  });

  describe('getClassForValue', () => {
    beforeEach(() => {
      vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockImplementation((affixName: string, bonusType: string) => affixName === 'Strength' && bonusType === 'Insight' ? 8 : 0);
    });

    it('classifies penalties separately', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Penalty', value: -2 })).toBe('penalty-value');
    });

    it('treats zero as no value', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Insight', value: 0 })).toBe('no-value');
    });

    it('treats values below three quarters of the best as short', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Insight', value: 5 })).toBe('short-value');
    });

    it('treats values at three quarters of the best as mostly covered', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Insight', value: 6 })).toBe('covered-value');
    });

    it('treats the best available value as max', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Insight', value: 8 })).toBe('max-value');
    });

    it('treats zero with nothing available as no value, not best possible', () => {
      expect(component.getClassForValue('Strength', { bonusType: 'Quality', value: 0 })).toBe('no-value');
    });
  });

  describe('universal companion bonus types', () => {
    beforeEach(() => {
      vi.spyOn(component.gearDB, 'getAllLevelTypesForAffix').mockImplementation((affixName: string) => {
        if (affixName === 'Fire Spell Power') {
          return ['Equipment', 'Implement'];
        }
        if (affixName === 'Universal Spell Power') {
          return ['Implement'];
        }
        return [];
      });
      vi.spyOn(component.gearDB, 'getBestValueForAffixType').mockReturnValue(30);
      vi.spyOn(component.gearDB, 'isBonusTypeOnlyFromUniversalCompanion').mockImplementation((affixName: string, bonusType: string) => affixName === 'Fire Spell Power' && bonusType === 'Implement');
      vi.spyOn(component.equipped, 'getCurrentValueForAffixType').mockReturnValue(0);
    });

    it('shows a universal-only bonus type as a Universal row, not also as a plain row', () => {
      component.affixMap.set('Fire Spell Power', [{ bonusType: 'Equipment', value: 0 }]);

      expect(component.getVisibleTypes('Fire Spell Power').map(type => type.label))
        .toEqual(['Equipment', 'Universal Implement']);
    });
  });
});
