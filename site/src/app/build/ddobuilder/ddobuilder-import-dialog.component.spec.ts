// "Import from DDOBuilder", driven through the rendered planner: opened from the Non-gear
// card, a synthesized Forum Export pasted, and the character imported - gear, the bonuses that
// compete with gear, the baseline and the level range - with its totals on the Build Goals tab.

import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { AppModule } from '../../app.module';
import { MainComponent } from '../../main/main.component';
import { CharacterTotalsService } from '../../planner/character-totals.service';
import { EquippedService } from '../../planner/equipped.service';
import { FiltersService } from '../../planner/filters.service';
import { AuthService } from '../../shared/auth.service';
import { QueryParamsService } from '../query-params.service';
import { forumExportBbcode } from './ddobuilder-forum-fixture';
import { DdoBuilderImportDialogService } from './ddobuilder-import-dialog.service';
import { DdoBuilderNamesService } from './ddobuilder-names.service';

describe('Import from DDOBuilder', () => {
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';

  const paste = forumExportBbcode({
    gear: { setName: 'Endgame', items: [
      { slot: 'Necklace', item: 'Key of Rhukaan Draal', augments: ['Blue: Diamond of Constitution +14'] },
      { slot: 'Cloak', item: 'Sailcloth Cloak' },
      { slot: 'Trinket', item: 'Nothing The Planner Has' },
    ] },
    feats: [[34, 'Epic(10)', 'Titan\'s Blood']],
    buffs: [],
  });

  beforeEach(async () => {
    localStorage.setItem(onboardingStateKey, JSON.stringify({ completed: true, dismissed: true }));
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    TestBed.overrideProvider(AuthService, {
      useValue: {
        isAuthenticated$: of(false), user$: of(null), isLoading$: of(false),
        signIn: () => { }, signOut: () => { }
      }
    });
  });

  beforeEach(() => {
    TestBed.inject(QueryParamsService).updateFromParams(convertToParamMap({}));
  });

  afterEach(() => {
    localStorage.removeItem(onboardingStateKey);
  });

  function createMain(): ComponentFixture<MainComponent> {
    // The empty-URL default adds a whole bundle, which would otherwise queue
    // idle-time availability warmup that outlives this TestBed.
    vi.spyOn(TestBed.inject(EquippedService) as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve));
      fixture.detectChanges();
      await TestBed.inject(ApplicationRef).whenStable();
    }
    fixture.detectChanges();
  }

  function query<T extends Element = HTMLElement>(fixture: ComponentFixture<unknown>, selector: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  }

  /** The dialog and what it loads are their own chunks: wait until it's ready for a paste. */
  async function openImport(fixture: ComponentFixture<MainComponent>): Promise<HTMLElement> {
    query(fixture, 'app-external-affix-slot-card .external-import-button')!.click();
    for (let i = 0; i < 100 && !query<HTMLTextAreaElement>(fixture, '.ddob-paste:not([disabled])'); i++) {
      await settle(fixture);
    }
    const dialog = query(fixture, 'app-ddobuilder-import-dialog');
    expect(dialog).not.toBeNull();
    return dialog!;
  }

  async function pasteInto(fixture: ComponentFixture<MainComponent>, text: string): Promise<void> {
    const textarea = query<HTMLTextAreaElement>(fixture, '.ddob-paste')!;
    textarea.value = text;
    textarea.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  it('says what it found in the paste, before anything changes', async () => {
    const fixture = createMain();
    const dialog = await openImport(fixture);
    await pasteInto(fixture, paste);

    expect(dialog.querySelector('.ddob-found')!.textContent).toContain('Level 34');
    expect(dialog.querySelector('.ddob-found')!.textContent).toContain('gear (2 of 3 items recognized)');
    const rows = [...dialog.querySelectorAll('.ddob-gear-row')].map(row =>
      ['.ddob-gear-slot', '.ddob-gear-item', '.ddob-gear-status'].map(cell => row.querySelector(cell)!.textContent!.trim()));
    expect(rows).toContainEqual(['Necklace', 'Key of Rhukaan Draal', 'Found']);
    expect(rows).toContainEqual(['Trinket', 'Nothing The Planner Has', 'Not found']);
    expect(dialog.textContent).toContain('Titan\'s Blood');
    expect(dialog.textContent).toContain('Sets the item levels to');
    expect(TestBed.inject(CharacterTotalsService).getBaseline()).toBeNull();
  });

  it('turns away a paste that isn\'t a DDOBuilder export', async () => {
    const fixture = createMain();
    const dialog = await openImport(fixture);
    await pasteInto(fixture, '[B]My build[/B]\nSome notes');

    expect(dialog.querySelector('.ddob-not-export')).not.toBeNull();
    expect(query<HTMLButtonElement>(fixture, '.ddob-import')!.disabled).toBe(true);
  });

  it('imports the gear, the competing bonuses, the baseline and the level range, and shows the totals', async () => {
    const equipped = TestBed.inject(EquippedService);
    equipped.addExternalAffixValue('Deadly', 'Competence', 10, 'Trance');
    const fixture = createMain();
    const dialog = await openImport(fixture);
    await pasteInto(fixture, paste);
    expect(dialog.textContent).toContain('Clears your 1 Non-gear entry');
    const equip = query<HTMLInputElement>(fixture, '.ddob-equip')!;
    if (!equip.checked) {
      equip.click();
    }

    query<HTMLButtonElement>(fixture, '.ddob-import')!.click();
    await settle(fixture);

    expect(query(fixture, 'app-ddobuilder-import-dialog')).toBeNull();
    expect(equipped.getSlotsSnapshot().get('Necklace')?.name).toBe('Key of Rhukaan Draal');
    expect(equipped.getSlotsSnapshot().get('Cloak')?.name).toBe('Sailcloth Cloak');
    expect(equipped.getSlotsSnapshot().get('Trinket')).toBeNull();
    expect(equipped.getExternalAffixesSnapshot().map(entry => entry.label)).toEqual(['Titan\'s Blood']);
    expect(TestBed.inject(FiltersService).getLevelRange()[1]).toBe(34);

    const totals = TestBed.inject(CharacterTotalsService);
    expect(totals.getBaseline()!.level).toBe(34);
    // DDOBuilder's gear is the planner's now, so each total is what DDOBuilder reported.
    expect(totals.getTotals()!.get('Con')).toMatchObject({ total: 46, change: 0 });

    let tab: string | undefined;
    equipped.getActiveMainTab().subscribe(active => tab = active).unsubscribe();
    expect(tab).toBe('affixes');
    const line = query(fixture, '.character-totals-line')!;
    expect(line.textContent).toContain('Level 34');
    expect(line.textContent).toContain('Armor Class');
    // PRR is a tracked goal (Basic), so its row shows it rather than the line.
    expect(line.textContent).not.toContain('PRR');
    const rowTotals = [...fixture.nativeElement.querySelectorAll('.tracked-affix-character')] as HTMLElement[];
    expect(rowTotals.some(total => total.textContent!.includes('With character'))).toBe(true);
    expect(query(fixture, 'app-external-affix-slot-card .external-baseline-row')!.textContent).toContain('Level 34');
  });

  it('leaves the gear alone when told to, and its totals follow the planner\'s gear', async () => {
    const equipped = TestBed.inject(EquippedService);
    const fixture = createMain();
    await openImport(fixture);
    await pasteInto(fixture, paste);
    const equip = query<HTMLInputElement>(fixture, '.ddob-equip')!;
    if (equip.checked) {
      equip.click();
    }

    query<HTMLButtonElement>(fixture, '.ddob-import')!.click();
    await settle(fixture);

    expect(equipped.getSlotsSnapshot().get('Necklace')).toBeNull();
    // Without the necklace's Diamond of Constitution +14, Constitution is lower than DDOBuilder's.
    expect(TestBed.inject(CharacterTotalsService).getTotals()!.get('Con')!.change).toBeLessThanOrEqual(-14);
  });

  it('removes the character from the Non-gear card', async () => {
    const fixture = createMain();
    await openImport(fixture);
    await pasteInto(fixture, paste);
    query<HTMLButtonElement>(fixture, '.ddob-import')!.click();
    await settle(fixture);

    query(fixture, '.external-baseline-row .external-affix-remove')!.click();
    await settle(fixture);

    expect(TestBed.inject(CharacterTotalsService).getBaseline()).toBeNull();
    expect(query(fixture, '.external-baseline-row')).toBeNull();
    expect(query(fixture, '.character-totals-line')).toBeNull();
  });

  it('backs out when a deploy has removed what the dialog needs', async () => {
    const fixture = createMain();
    vi.spyOn(TestBed.inject(DdoBuilderNamesService), 'load').mockResolvedValue(null);

    query(fixture, 'app-external-affix-slot-card .external-import-button')!.click();
    const open = vi.fn();
    const subscription = TestBed.inject(DdoBuilderImportDialogService).open$.subscribe(state => open(!!state));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(open.mock.calls.map(([isOpen]) => isOpen)).toEqual([false, true, false]);
    }, { timeout: 5000 });
    fixture.detectChanges();
    subscription.unsubscribe();

    expect(query(fixture, 'app-ddobuilder-import-dialog')).toBeNull();
  });
});
