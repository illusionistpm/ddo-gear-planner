import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { FiltersComponent } from './filters.component';
import { TroveDataDialogComponent } from '../trove-load/trove-load.component';
import { UserGearService } from '../planner/user-gear.service';
import { NO_PACK_KEY } from '../gear/pack-filter';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';

describe('FiltersComponent', () => {
  let component: FiltersComponent;
  let fixture: ComponentFixture<FiltersComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule]
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(FiltersComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('starts with all pack options checked', () => {
    expect(component.packOptions.length).toBeGreaterThan(0);
    expect(component.packOptions.every(option => option.value)).toBe(true);
  });

  /** The checkbox whose label starts with this text, within the pack panel. */
  function checkbox(labelStart: string): HTMLInputElement {
    const labels = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLLabelElement>('#packFilters label')
    );
    const label = labels.find(candidate => candidate.textContent!.trim().startsWith(labelStart));
    if (!label) {
      throw new Error(`No pack panel checkbox labelled "${labelStart}"`);
    }
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(`#${label.htmlFor}`)!;
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.filters-shell button'))
      .find(candidate => candidate.textContent!.trim() === text);
    if (!found) {
      throw new Error(`No pack panel button "${text}"`);
    }
    return found;
  }

  /** Awaited: checkboxes the press reveals take their ngModel value a microtask later. */
  async function press(text: string): Promise<void> {
    button(text).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function click(labelStart: string): void {
    checkbox(labelStart).click();
    fixture.detectChanges();
  }

  /** Pack names under a group heading, in the order shown. */
  function groupPacks(title: string): string[] {
    const group = component.packGroups.find(candidate => candidate.title === title)!;
    return group.options.map(option => option.name);
  }

  function hiddenPacks(): Set<string> {
    let hidden = new Set<string>();
    component.filters.getItemFilters().subscribe(filters => hidden = filters.hiddenPacks).unsubscribe();
    return hidden;
  }

  it('lists free quests, the DDO Store and events first', () => {
    const names = component.packOptions.map(option => option.name);

    expect(names.slice(0, 3)).toEqual(['Free Quests', 'DDO Store', 'Events']);
    expect(groupPacks('Free and other')).toEqual(['Free Quests', 'DDO Store', 'Events']);
  });

  it('lists expansions apart from adventure packs, each oldest first', () => {
    const expansions = groupPacks('Expansions');
    const packs = groupPacks('Adventure packs');

    expect(expansions.slice(0, 3)).toEqual(['Menace of the Underdark', 'Shadowfell Conspiracy', 'Mists of Ravenloft']);
    expect(packs).not.toContain('Mists of Ravenloft');
    // Sold only inside Shadowfell Conspiracy, so not packs of their own.
    expect(component.packOptions.map(option => option.name)).not.toContain('Shadow Over Wheloon');
    expect(packs.indexOf("Delera's Tomb")).toBeLessThan(packs.indexOf('Attack on Stormreach'));
    expect(packs.indexOf('Attack on Stormreach')).toBeLessThan(packs.indexOf('Keep on the Borderlands'));
    // Every listed pack is in exactly one group.
    expect(component.packGroups.flatMap(group => group.options).length).toBe(component.packOptions.length);
  });

  it('sorts the packs by name on request', async () => {
    await press('Only packs I own');
    await press('Name');

    const packs = groupPacks('Adventure packs');
    expect(packs).toEqual([...packs].sort((left, right) => left.localeCompare(right)));
    expect(button('Name').getAttribute('aria-pressed')).toBe('true');
  });

  it('starts on every pack, with the checklist put away', () => {
    expect(button('Every pack').getAttribute('aria-pressed')).toBe('true');
    expect((fixture.nativeElement as HTMLElement).querySelector('#packFilters')).toBeNull();
    expect(hiddenPacks().size).toBe(0);
  });

  function couponSelect(): HTMLSelectElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#questingCoupon')!;
  }

  /** Picks the yearly coupon whose option starts with this text ("None", "2020"). */
  function pickCoupon(optionStart: string): void {
    const select = couponSelect();
    const option = Array.from(select.options).find(candidate => candidate.textContent!.trim().startsWith(optionStart))!;
    select.value = option.value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('starts "Only packs I own" from the free content, the newest coupon and the expansions coupon', async () => {
    await press('Only packs I own');

    const hidden = hiddenPacks();
    expect(hidden.has(NO_PACK_KEY)).toBe(false);
    expect(hidden.has('DDO Store')).toBe(false);
    // On the 2026 coupon, and on the expansions coupon.
    expect(hidden.has("Delera's Tomb")).toBe(false);
    expect(hidden.has('Mists of Ravenloft')).toBe(false);
    // On neither.
    expect(hidden.has('Tavern Tales')).toBe(true);
    expect(hidden.has('Vecna Unleashed')).toBe(true);
    expect(couponSelect().selectedOptions[0].textContent).toContain('NATURAL20');
    expect(checkbox('2026 free expansions coupon').checked).toBe(true);
  });

  it('lists the yearly coupons newest first', async () => {
    await press('Only packs I own');

    const years = Array.from(couponSelect().options).map(option => option.textContent!.trim().slice(0, 4));
    expect(years).toEqual(['None', '2026', '2025', '2024', '2023', '2021', '2020']);
  });

  it('ticks the packs the chosen yearly coupon granted, and only those', async () => {
    await press('Only packs I own');
    pickCoupon('2020');

    const hidden = hiddenPacks();
    // On the 2020 coupon.
    expect(hidden.has("Delera's Tomb")).toBe(false);
    expect(hidden.has('The Lost Gatekeepers')).toBe(false);
    // Added by the 2021 coupon, and never on any coupon.
    expect(hidden.has('Peril of the Planar Eyes')).toBe(true);
    expect(hidden.has('Tavern Tales')).toBe(true);
    expect(couponSelect().selectedOptions[0].textContent).toContain('DDOFREEQUESTS');
  });

  it('swaps one yearly coupon for another, keeping packs ticked by hand', async () => {
    await press('Only packs I own');
    pickCoupon('2021');
    click('Tavern Tales');
    pickCoupon('2024');

    const hidden = hiddenPacks();
    expect(hidden.has("Delera's Tomb")).toBe(false);
    expect(hidden.has('Hunter and Hunted')).toBe(false);
    // On the 2021 coupon but not the 2024 one.
    expect(hidden.has('Vaults of the Artificers')).toBe(true);
    expect(hidden.has('Tavern Tales')).toBe(false);
    expect(couponSelect().selectedOptions[0].textContent).toContain('2024');

    pickCoupon('None');

    expect(hiddenPacks().has("Delera's Tomb")).toBe(true);
    expect(hiddenPacks().has('Tavern Tales')).toBe(false);
  });

  it('shows the coupon a build\'s packs amount to', async () => {
    const coupon2025 = component.questingCoupons.find(coupon => coupon.year === '2025')!;
    const owned = new Set(coupon2025.options.map(option => option.name));
    component.filters.setHiddenPacks(new Set(
      component.packOptions.filter(option => option.year && !owned.has(option.name)).map(option => option.name)
    ));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // 2025 and 2026 granted the same packs; the newer one is shown.
    expect(couponSelect().selectedOptions[0].textContent).toContain('2026');
  });

  it('offers the free expansions coupon as its own tick', async () => {
    await press('Only packs I own');
    click('2026 free expansions coupon');

    expect(checkbox('2026 free expansions coupon').parentElement!.textContent).toContain('BIGBYISBETTER');
    expect(hiddenPacks().has('Mists of Ravenloft')).toBe(true);
    expect(hiddenPacks().has('Shadowfell Conspiracy')).toBe(true);
    expect(hiddenPacks().has("Delera's Tomb")).toBe(false);

    click('2026 free expansions coupon');

    expect(hiddenPacks().has('Mists of Ravenloft')).toBe(false);
    expect(hiddenPacks().has('Vecna Unleashed')).toBe(true);
  });

  it('shows every pack again, and remembers the owned ones for next time', async () => {
    await press('Only packs I own');
    pickCoupon('2020');
    await press('Every pack');

    expect(hiddenPacks().size).toBe(0);

    await press('Only packs I own');

    expect(hiddenPacks().has("Delera's Tomb")).toBe(false);
    expect(hiddenPacks().has('Tavern Tales')).toBe(true);
  });

  it('opens on the checklist when the build already hides packs', async () => {
    component.filters.setHiddenPacks(new Set(['Tavern Tales']));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(button('Only packs I own').getAttribute('aria-pressed')).toBe('true');
    expect(checkbox('Tavern Tales').checked).toBe(false);
    expect(checkbox("Delera's Tomb").checked).toBe(true);
  });

  it('shows each pack\'s release year', async () => {
    await press('Only packs I own');
    const label = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('#packFilters label'))
      .find(candidate => candidate.textContent!.includes('Keep on the Borderlands'))!;

    expect(label.querySelector('.pack-year')!.textContent).toBe('2019');
  });

  it('ticks and unticks a whole group from its heading', async () => {
    await press('Only packs I own');
    click('Expansions');

    expect(hiddenPacks().has('Mists of Ravenloft')).toBe(false);
    expect(hiddenPacks().has('Vecna Unleashed')).toBe(false);
    expect(hiddenPacks().has('Tavern Tales')).toBe(true);

    click('Expansions');

    expect(hiddenPacks().has('Mists of Ravenloft')).toBe(true);
    expect(hiddenPacks().has("Delera's Tomb")).toBe(false);
  });

  it('stores unchecked pack options as hidden packs', () => {
    const firstPack = component.packOptions[0];
    firstPack.value = false;

    component.onChangePacks(component.packOptions, 'subgroup');

    component.filters.getItemFilters().subscribe(filters => {
      expect(filters.hiddenPacks.has(firstPack.name === 'Free Quests' ? NO_PACK_KEY : firstPack.name)).toBe(true);
    });
  });

  describe('Advanced bonuses', () => {
    const panel = () => fixture.nativeElement.querySelector('.bonus-systems-panel') as HTMLElement;
    const toggle = (kind: string) => panel().querySelector(`[data-bonus-kind="${kind}"] input`) as HTMLInputElement;

    it('lists the three systems, all off', () => {
      expect(Array.from(panel().querySelectorAll('label')).map(label => label.textContent!.trim()))
        .toEqual(['Mythic Boosts', 'Reaper Bonuses', 'Curses']);
      expect(Array.from(panel().querySelectorAll('input')).map(input => input.checked)).toEqual([false, false, false]);
    });

    it('switches one system on without the others', () => {
      toggle('reaper').click();
      fixture.detectChanges();

      const settings = TestBed.inject(ItemBonusSettingsService);
      expect([...settings.getEnabledKindsSnapshot()]).toEqual(['reaper']);
      expect(toggle('reaper').checked).toBe(true);
      expect(toggle('mythic').checked).toBe(false);
    });
  });

  it('narrows the pack checklist to the packs whose names match', async () => {
    await press('Only packs I own');
    component.packQuery = 'ravenloft';
    fixture.detectChanges();

    const labels = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.pack-filter-option label'))
      .map(label => label.textContent!.trim());
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every(label => label.toLowerCase().includes('ravenloft'))).toBe(true);
  });

  /** Renders the component and the Trove data dialog, which is in <body>, outside the fixture. */
  function render(): void {
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  }

  // A load closes the dialog at once (whenStable would otherwise wait out the pause that shows what loaded).
  beforeEach(() => TroveDataDialogComponent.successMs = 0);
  afterEach(() => TroveDataDialogComponent.successMs = 1500);

  /** Opens the Trove data dialog from Owned Gear (Load, or Manage once something is loaded). */
  function openTroveDialog(): void {
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('.owned-gear-load-button, .owned-gear-manage')!.click();
    render();
  }

  /** Chooses files in the Trove data dialog's folder (or CSV) picker. */
  async function choose(inputSelector: string, files: File[]): Promise<void> {
    openTroveDialog();
    const input = document.querySelector<HTMLInputElement>(inputSelector)!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    render();
  }

  function troveFile(name: string, data: unknown): File {
    return new File([JSON.stringify(data)], name, { type: 'application/json' });
  }

  it('says why a file that isn\'t Trove\'s wasn\'t loaded', async () => {
    await choose('.trove-load-csv-input', [new File(['x'], 'notes.txt')]);

    expect(document.querySelector('.trove-load-error')?.textContent).toContain("notes.txt isn't a Trove file");
    expect(TestBed.inject(UserGearService).size).toBe(0);
  });

  it('loads Trove\'s folder, then asks which character the build is for', async () => {
    const userGear = TestBed.inject(UserGearService);
    await choose('.trove-load-input', [
      troveFile('Khalarim-1494-inventory.json', {
        Name: 'Khalarim', Server: 'Thrane', SubscriptionKeyHash: 'HASH', LastUpdated: new Date().toISOString(),
        Inventory: [{ Container: 'Equipped', Tab: 13, Name: 'Legendary Heartshard', EquipsTo: ['Trinket'], Binding: 'BoundToAccount' }]
      }),
      troveFile('Gargret-1495-inventory.json', {
        Name: 'Gargret', Server: 'Thrane', SubscriptionKeyHash: 'HASH',
        Inventory: [{ Container: 'Inventory', Tab: 1, Name: 'Legendary Cranium Sphere', Binding: 'BoundToCharacter' }]
      }),
      new File(['ignored'], 'notes.txt'),
    ]);
    const element = fixture.nativeElement as HTMLElement;

    expect(document.querySelector('.trove-data-dialog')).toBeNull();
    expect(element.querySelector('.owned-gear-status')?.textContent?.replace(/\s+/g, ' ')).toContain('Trove data loaded today');
    const select = element.querySelector<HTMLSelectElement>('#trove-building-for')!;
    expect(Array.from(select.options).map(option => option.textContent!.trim()))
      .toEqual(['Any character', 'Gargret', 'Khalarim (seen today)']);
    expect(userGear.hasItem('Legendary Cranium Sphere')).toBe(true);

    select.value = select.options[2].value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(userGear.getBuildingFor()).toEqual({ name: 'Khalarim', account: 'HASH', server: 'Thrane' });
    expect(userGear.hasItem('Legendary Cranium Sphere')).toBe(false);
    expect(userGear.hasItem('Legendary Heartshard')).toBe(true);
    const worn = element.querySelector<HTMLInputElement>('#countWornElsewhere')!;
    expect(worn.checked).toBe(true);

    worn.click();
    fixture.detectChanges();
    expect(userGear.getCountWornElsewhere()).toBe(false);
    userGear.clear();
  });

  it('names a build\'s character the Trove data doesn\'t have, and lets the player clear them', () => {
    const userGear = TestBed.inject(UserGearService);
    userGear.setBuildingFor({ name: 'Khalarim', server: 'Thrane' });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const select = element.querySelector<HTMLSelectElement>('#trove-building-for')!;
    expect(select.selectedOptions[0].textContent!.trim()).toBe('Khalarim (Thrane)');
    expect(element.textContent).toContain('Khalarim isn\'t in the Trove data on this device.');
    expect(element.querySelector('.owned-gear-load-button')).not.toBeNull();

    select.value = '';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(userGear.getBuildingFor()).toBeNull();
    expect(element.querySelector('#trove-building-for')).toBeNull();
  });

  it('keeps the gear it had when the folder can\'t be read', async () => {
    const userGear = TestBed.inject(UserGearService);
    userGear.importFromTroveCsv('HASH,A,Bank,Main,Drow Scimitar,1', new Set(['drow scimitar']));
    await choose('.trove-load-input', [
      troveFile('A-1-inventory.json', { Name: 'A', Server: 'Thrane', Inventory: [] }),
      troveFile('B-2-inventory.json', { Name: 'B', Server: 'Cormyr', Inventory: [] }),
    ]);

    expect(document.querySelector('.trove-load-error')?.textContent)
      .toContain('come from 2 servers');
    expect(userGear.hasItem('Drow Scimitar')).toBe(true);
    userGear.clear();
  });

  it('says when the owned gear was loaded, and where from and how much under Manage, with Clear', () => {
    const userGear = TestBed.inject(UserGearService);
    userGear.importFromTroveCsv('HASH,A,Bank,Main,Drow Scimitar,1', new Set(['drow scimitar']));
    userGear.recordImport('TroveExport.csv', { items: 1, augments: 0 });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('.owned-gear-status')?.textContent?.replace(/\s+/g, ' ')).toContain('Trove data loaded today');
    openTroveDialog();
    expect(document.querySelector('.trove-data-status')?.textContent?.replace(/\s+/g, ' '))
      .toContain('1 item and 0 augments from TroveExport.csv, loaded today');

    document.querySelector<HTMLButtonElement>('.trove-data-clear')!.click();
    render();
    expect(userGear.size).toBe(0);
    expect(element.querySelector('.owned-gear-load-button')).not.toBeNull();
  });

  it('folds every section but Content on a phone', () => {
    component.narrow = true;
    fixture.detectChanges();
    const toggles = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.filter-panel-toggle'));

    expect(toggles.map(toggle => [toggle.textContent!.trim(), toggle.getAttribute('aria-expanded')])).toEqual([
      ['Content', 'true'], ['Allowed Item Types', 'false'], ['Owned Gear', 'false'], ['Advanced bonuses', 'false'],
    ]);

    toggles[2].click();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.owned-gear-load-button')).not.toBeNull();
  });
});
