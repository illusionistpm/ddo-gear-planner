import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { AffixEditorService } from '../planner/affix-editor.service';
import { TypeaheadResult } from '../typeahead/typeahead.component';
import { AffixPickerComponent } from './affix-picker.component';
import { EquippedService } from '../planner/equipped.service';
import { AffixPackagesService, DAMAGE_BOOSTS } from '../affixes/affix-packages.service';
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

  // What the packages hold: the setup and the goals bar both read them.
  const packages = () => TestBed.inject(AffixPackagesService);
  const isSelected = (name: string) => packages().isSelected(packages().packages.get(name), TestBed.inject(EquippedService).getImportantAffixes());

  it('offers canonical affix names in spellpower bundles', () => {
    expect(packages().spellpowerPackages.get('Healing')).toContain('Positive Spell Power');
    expect(packages().spellpowerPackages.get('Healing')).not.toContain('Devotion');
    expect(packages().spellpowerPackages.get('Cold')).toContain('Cold Lore');
    expect(packages().spellpowerPackages.get('Cold')).toContain('Ice Intensity');
    expect(packages().spellpowerPackages.get('Cold')).not.toContain('Ice Lore');
    expect(packages().spellpowerPackages.get('Cold')).not.toContain('Cold Intensity');

    expect(packages().spellpowerPackageKeys).toContain('Electric');
    expect(packages().spellpowerPackageKeys).not.toContain('Lightning');
    expect(packages().spellpowerPackages.get('Electric')).toContain('Electric Spell Power');
    expect(packages().spellpowerPackages.get('Electric')).toContain('Lightning Lore');
    expect(packages().spellpowerPackages.get('Electric')).toContain('Lightning Intensity');
    expect(packages().spellpowerPackages.get('Electric')).not.toContain('Magnetism');
    expect(packages().spellpowerPackages.get('Electric')).not.toContain('Electric Lore');
    expect(packages().spellpowerPackages.get('Electric')).not.toContain('Electric Intensity');

    expect(packages().spellpowerPackages.get('Light & Alignment')).toContain('Radiance');
    expect(packages().spellpowerPackages.get('Light & Alignment')).toContain('Radiance Lore');
    expect(packages().spellpowerPackages.get('Light & Alignment')).toContain('Radiance Intensity');
    expect(packages().spellpowerPackages.get('Light & Alignment')).not.toContain('Light Spell Power');
    expect(packages().spellpowerPackages.get('Light & Alignment')).not.toContain('Light Lore');
    expect(packages().spellpowerPackages.get('Light & Alignment')).not.toContain('Light Intensity');

    expect(packages().spellpowerPackages.get('Poison')).toContain('Poison Spell Power');
    expect(packages().spellpowerPackages.get('Poison')).toContain('Poison Lore');
    expect(packages().spellpowerPackages.get('Poison')).toContain('Poison Intensity');
    expect(packages().spellpowerPackages.get('Poison')).not.toContain('Void Intensity');

    expect(packages().spellpowerPackages.get('Repair')).toContain('Repair Spell Power');
    expect(packages().spellpowerPackages.get('Repair')).toContain('Rust Spell Power');
    expect(packages().spellpowerPackages.get('Repair')).toContain('Repair');
    expect(packages().spellpowerPackages.get('Repair')).not.toContain('Reconstruction');
  });

  it('uses individual saves and explicit sheltering affixes in the basic bundle', () => {
    expect(packages().packages.get('Basic')).toContain('Fortitude Save');
    expect(packages().packages.get('Basic')).toContain('Reflex Save');
    expect(packages().packages.get('Basic')).toContain('Will Save');
    expect(packages().packages.get('Basic')).toContain('Physical Sheltering');
    expect(packages().packages.get('Basic')).toContain('Magical Sheltering');
    expect(packages().packages.get('Basic')).toContain('Immunity to Fear');
    expect(packages().packages.get('Basic')).toContain('Undying');
    expect(packages().packages.get('Basic')).not.toContain('Resistance');
    expect(packages().packages.get('Basic')).not.toContain('Sheltering');
  });

  it('tracks each elemental absorption in the basic bundle rather than the group', () => {
    for (const element of ['Acid', 'Cold', 'Fire', 'Electric']) {
      expect(packages().packages.get('Basic')).toContain(`${element} Absorption`);
    }
    expect(packages().packages.get('Basic')).not.toContain('Elemental Absorption');
  });

  // Saved builds that track these rarely cover them: about 1% for Sonic Absorption and 8% for
  // Immunity to Blindness (docs/suggestions-analysis.md, "Bundles: what people drop, and what they add").
  it('leaves Sonic Absorption and Immunity to Blindness out of the basic bundle', () => {
    expect(packages().packages.get('Basic')).not.toContain('Sonic Absorption');
    expect(packages().packages.get('Basic')).not.toContain('Immunity to Blindness');
  });

  it('tracks Sneak Attack Dice and Greater Marksmanship in the ranged bundle', () => {
    expect(packages().packages.get('Ranged')).toContain('Sneak Attack Dice');
    expect(packages().packages.get('Ranged')).toContain('Greater Marksmanship');
  });

  it('offers Enhanced Bloodrage among the other damage boosts, not Blood Rage', () => {
    expect(DAMAGE_BOOSTS).toContain('Enhanced Bloodrage');
    expect(DAMAGE_BOOSTS).not.toContain('Blood Rage');
    expect(DAMAGE_BOOSTS).not.toContain('Bloodrage');
  });

  it('leaves what the basic bundle already tracks out of the melee and ranged bundles', () => {
    const basic = packages().packages.get('Basic')!;

    expect(packages().packages.get('Melee')!.filter(affix => basic.includes(affix))).toEqual([]);
    expect(packages().packages.get('Ranged')!.filter(affix => basic.includes(affix))).toEqual([]);
  });

  it('does not include universal spell affixes in the caster bundle', () => {
    expect(packages().packages.get('Caster')).not.toContain('Universal Spell Power');
    expect(packages().packages.get('Caster')).not.toContain('Universal Spell Lore');
    expect(packages().packages.get('Caster')).not.toContain('Universal Spell Critical Damage');
    expect(packages().packages.get('Caster')).toContain('Spellcraft');
    expect(packages().packages.get('Caster')).toContain('Concentration');
    expect(packages().packages.get('Caster')).toContain('Magical Efficiency');
  });

  it('includes Seeker in both the melee and ranged bundles', () => {
    expect(packages().packages.get('Melee')).toContain('Seeker');
    expect(packages().packages.get('Ranged')).toContain('Seeker');
  });

  it('adds a Trance insightful Deadly entry of 10 with the melee and ranged bundles', () => {
    const equipped = TestBed.inject(EquippedService);

    packages().addPackage('Melee');

    const entries = equipped.getExternalAffixesForType('Deadly', 'Insight');
    expect(entries.length).toBe(1);
    expect(entries[0].kind).toBe('value');
    expect(entries[0].value).toBe(10);
    expect(entries[0].label).toBe('Trance');
  });

  it('keeps a value the user already entered instead of the suggested Trance entry', () => {
    const equipped = TestBed.inject(EquippedService);
    equipped.addExternalAffixValue('Deadly', 'Insight', 20, 'Something else');

    packages().addPackage('Ranged');

    const entries = equipped.getExternalAffixesForType('Deadly', 'Insight');
    expect(entries.length).toBe(1);
    expect(entries[0].value).toBe(20);
    expect(entries[0].label).toBe('Something else');
  });

  it('keeps shared affixes and the Trance entry while another bundle still needs them', () => {
    const equipped = TestBed.inject(EquippedService);
    packages().addPackage('Melee');
    packages().addPackage('Ranged');

    packages().removePackage('Melee');

    expect(isSelected('Melee')).toBe(false);
    expect(isSelected('Ranged')).toBe(true);
    expect(equipped.getExternalAffixesForType('Deadly', 'Insight').length).toBe(1);

    packages().removePackage('Ranged');

    expect(component.savedSet.has('Deadly')).toBe(false);
    expect(equipped.getExternalAffixesForType('Deadly', 'Insight').length).toBe(0);
  });

  it('leaves a Trance entry the user changed when the bundle is removed', () => {
    const equipped = TestBed.inject(EquippedService);
    packages().addPackage('Melee');
    equipped.addExternalAffixValue('Deadly', 'Insight', 15, 'Trance');

    packages().removePackage('Melee');

    expect(equipped.getExternalAffixesForType('Deadly', 'Insight').length).toBe(1);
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
