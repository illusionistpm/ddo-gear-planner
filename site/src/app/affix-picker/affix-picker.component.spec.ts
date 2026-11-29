import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { AffixEditorService } from '../planner/affix-editor.service';
import { TypeaheadResult } from '../typeahead/typeahead.component';
import { AffixPickerComponent } from './affix-picker.component';
import { EquippedService } from '../planner/equipped.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';
import { NewBuildService } from '../start/new-build.service';

describe('AffixPickerComponent', () => {
  let component: AffixPickerComponent;
  let fixture: ComponentFixture<AffixPickerComponent>;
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
    fixture = TestBed.createComponent(AffixPickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  // State changes made straight on the component don't mark the fixture's view dirty on their own.
  function refreshView() {
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks what a build with no focus is for, pointing at the guided setup, with a way to skip', () => {
    const editBuild = vi.spyOn(TestBed.inject(NewBuildService), 'editBuild').mockResolvedValue(true);
    const root: HTMLElement = fixture.nativeElement;

    expect(root.textContent).toContain('What is this build for?');
    expect(root.querySelector('.affix-intro-panel .onboarding-dismiss-button')?.textContent).toContain('Skip intro');
    // No package chips: the setup asks those questions.
    expect(root.querySelector('.affix-chip')).toBeNull();

    root.querySelector<HTMLButtonElement>('.affix-intro-setup')!.click();

    expect(editBuild).toHaveBeenCalled();
  });

  it('offers the build setup, on this build, once the intro is done with', () => {
    const editBuild = vi.spyOn(TestBed.inject(NewBuildService), 'editBuild').mockResolvedValue(true);
    component.dismissIntro();
    refreshView();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('.affix-intro-panel')).toBeNull();
    root.querySelector<HTMLButtonElement>('.affix-setup-button')!.click();

    expect(editBuild).toHaveBeenCalled();
    expect(Array.from(root.querySelectorAll('.affix-panel h3')).map(heading => heading.textContent?.trim()))
      .toEqual(['Build setup', 'Find an affix']);
  });

  it('shows tracked companion affixes immediately when an affix is added', () => {
    component.add('Armor Class');

    expect(component.savedSet.has('Armor Class')).toBe(true);
    expect(component.savedSet.has('Armor Class (%)')).toBe(true);
  });

  it('says under the search what a pick did', () => {
    const status = () => (fixture.nativeElement as HTMLElement).querySelector('.affix-search-status')?.textContent?.trim();
    TestBed.inject(EquippedService).setImportantAffixes([]);
    refreshView();
    expect(status()).toContain('Adds a single goal');

    component.onChange()({ name: 'Doublestrike' } as TypeaheadResult);
    refreshView();
    expect(status()).toBe('Added Doublestrike');

    component.onChange()({ name: 'Doublestrike' } as TypeaheadResult);
    refreshView();
    expect(status()).toBe('Doublestrike is already tracked');
  });

  it('closes from the corner or from Done at the foot, staying on this view - not on to the gear', () => {
    const editor = TestBed.inject(AffixEditorService);
    const close = vi.spyOn(editor, 'close');
    const finish = vi.spyOn(editor, 'finish');
    const root = fixture.nativeElement as HTMLElement;

    const corner = root.querySelector<HTMLButtonElement>('.affix-editor-header .affix-editor-close')!;
    expect(corner.getAttribute('aria-label')).toBe('Close build goals editor');
    corner.click();
    root.querySelector<HTMLButtonElement>('.affix-editor-footer .affix-editor-done')!.click();

    expect(close).toHaveBeenCalledTimes(2);
    expect(finish).not.toHaveBeenCalled();
  });

  describe('finishing and clearing', () => {
    const root = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) => Array.from(root().querySelectorAll<HTMLButtonElement>('button'))
      .find(b => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(label));

    it('offers Choose gear through the intro, and it finishes the way Done did', () => {
      const editor = TestBed.inject(AffixEditorService);
      const finish = vi.spyOn(editor, 'finish');
      editor.open();
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      refreshView();
      expect(root().textContent).toContain('What is this build for?');
      expect(button('Choose gear')).toBeDefined();

      TestBed.inject(AffixPackagesService).addPackage('Melee');
      refreshView();
      expect(root().textContent).toContain('Your gear targets are ready');
      button('Choose gear')!.click();

      expect(finish).toHaveBeenCalled();
      expect(editor.isOpen).toBe(false);
    });

    it('keeps Clear build goals out of the intro', () => {
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      refreshView();
      expect(button('Clear build goals')).toBeUndefined();

      component.dismissIntro();
      refreshView();
      // At the foot, beside Done - never in the header's corner, where a close is looked for.
      expect(root().querySelector('.affix-editor-footer')?.textContent).toContain('Clear build goals');
      expect(root().querySelector('.affix-editor-header')?.textContent).not.toContain('Clear');
    });

    it('asks Clear all? Yes / No before clearing, in place, and No leaves the goals alone', () => {
      component.dismissIntro();
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      refreshView();
      const before = component.savedSet.size;

      button('Clear build goals')!.click();
      refreshView();
      expect(root().querySelector('.affix-editor-clear-question')?.textContent).toContain('Clear all?');
      expect(button('Clear build goals')).toBeUndefined();
      expect(document.activeElement).toBe(button('No'));

      button('No')!.click();
      refreshView();
      expect(component.savedSet.size).toBe(before);
      expect(document.activeElement).toBe(button('Clear build goals'));
    });

    it('clears every tracked affix on Yes', () => {
      component.dismissIntro();
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      component.add('Strength');
      refreshView();
      expect(component.savedSet.size).toBeGreaterThan(0);

      button('Clear build goals')!.click();
      refreshView();
      button('Yes')!.click();
      refreshView();

      expect(component.savedSet.size).toBe(0);
      expect(TestBed.inject(EquippedService).getImportantAffixes().size).toBe(0);
      expect(button('Clear')).toBeUndefined();
    });

    it('drops the question when the goals change under it', () => {
      component.dismissIntro();
      TestBed.inject(AffixPackagesService).addPackage('Basic');
      refreshView();
      button('Clear build goals')!.click();
      refreshView();

      component.add('Strength');
      refreshView();

      expect(component.confirmingClear).toBe(false);
      expect(button('Clear build goals')).toBeDefined();
    });
  });

  it('clears saved affixes when tracked URL state is cleared', () => {
    const equipped = TestBed.inject(EquippedService);

    component.add('Strength');
    expect(component.savedSet.has('Strength')).toBe(true);

    equipped.setImportantAffixes([]);

    expect(component.savedSet.size).toBe(0);
  });
});
