import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { FiltersService } from '../planner/filters.service';
import { GearDbService } from '../gear/gear-db.service';
import { ItemSuggestionsComponent } from './item-suggestions.component';
import { EquippedService } from '../planner/equipped.service';
import { UndoService } from '../undo/undo.service';
import { AffixPackagesService } from '../affixes/affix-packages.service';

describe('ItemSuggestionsComponent', () => {
  let component: ItemSuggestionsComponent;
  let fixture: ComponentFixture<ItemSuggestionsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule]
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ItemSuggestionsComponent);
    component = fixture.componentInstance;
    component.slot = 'Trinket';
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('puts keyboard focus in the name search when it opens', () => {
    const search = (fixture.nativeElement as HTMLElement).querySelector('input[placeholder="Enter an item name"]');
    expect(search).not.toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it('leaves the name search unfocused on a touch screen, so the keyboard does not cover the list', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query }) as MediaQueryList);
    try {
      (document.activeElement as HTMLElement | null)?.blur();
      const touchFixture = TestBed.createComponent(ItemSuggestionsComponent);
      touchFixture.componentInstance.slot = 'Trinket';
      touchFixture.detectChanges();
      const search = (touchFixture.nativeElement as HTMLElement).querySelector('#slotItemSearch');
      expect(search).not.toBeNull();
      expect(document.activeElement).not.toBe(search);
    } finally {
      window.matchMedia = original;
    }
  });

  it('does not select items excluded by item type filters', () => {
    const filters = TestBed.inject(FiltersService);
    const gearDB = TestBed.inject(GearDbService);
    const hiddenItem = gearDB.getGearBySlot('Weapon').find(item => item.type === 'War Hammers');

    expect(hiddenItem).toBeTruthy();

    component.slot = 'Weapon';
    filters.setHiddenTypes(new Set(['War Hammers']));
    component.ngOnInit();

    component.onChange('Weapon')(hiddenItem!.name);

    expect(component.filteredGear.some(item => item.name === hiddenItem?.name)).toBe(false);
    expect(component.gear).toEqual([]);
  });

  it('filters the displayed items by the search query', () => {
    const gearDB = TestBed.inject(GearDbService);
    const item = gearDB.getGearBySlot('Trinket').find(gear => !gear.isGeneratedEssenceCraftingBlank());

    expect(item).toBeTruthy();

    component.searchQuery = item?.name || '';
    component.onSearchQueryChanged();

    expect(component.gear.length).toBeGreaterThan(0);
    expect(component.gear.every(gear => gear.name.toLowerCase().includes(component.searchQuery.toLowerCase()))).toBe(true);
    expect(component.gear.some(gear => gear.name === item?.name)).toBe(true);
  });

  it('returns to suggested items when the search query is cleared', () => {
    const suggestedItems = component.gear;

    component.searchQuery = 'zzzz-no-real-item';
    component.onSearchQueryChanged();
    expect(component.gear).toEqual([]);

    component.searchQuery = '';
    component.onSearchQueryChanged();

    expect(component.gear).toEqual(suggestedItems);
  });

  describe('as rendered', () => {
    const element = () => fixture.nativeElement as HTMLElement;
    // The main list's: minor artifacts are listed apart, above it.
    const equipButtons = () => Array.from(element().querySelectorAll<HTMLButtonElement>('.suggested-items .suggestion-equip-button'));

    function search(text: string) {
      const input = element().querySelector<HTMLInputElement>('#slotItemSearch')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('says so when a search matches nothing, rather than showing a blank list', () => {
      search('zzzz-no-real-item');

      expect(equipButtons()).toEqual([]);
      expect(element().querySelector('.slot-suggestions-empty')?.textContent).toContain('No Trinket items match "zzzz-no-real-item"');
    });

    it('says how many matches the filters are hiding', () => {
      const gearDB = TestBed.inject(GearDbService);
      const hidden = gearDB.getGearBySlot('Weapon').find(item => item.type === 'War Hammers')!;
      TestBed.inject(FiltersService).setHiddenTypes(new Set(['War Hammers']));
      component.slot = 'Weapon';
      component.ngOnInit();
      fixture.detectChanges();

      search(hidden.name);

      expect(element().querySelector('.slot-suggestions-hidden')?.textContent).toContain('hidden by your filters');
    });

    it('lists the items the filters hide only on request, and equips one from there', () => {
      const gearDB = TestBed.inject(GearDbService);
      const hammers = gearDB.getGearBySlot('Weapon').filter(item => item.type === 'War Hammers');
      TestBed.inject(FiltersService).setHiddenTypes(new Set(['War Hammers']));
      component.slot = 'Weapon';
      component.ngOnInit();
      fixture.detectChanges();

      const reveal = element().querySelector<HTMLButtonElement>('.slot-suggestions-show-hidden')!;
      expect(reveal.textContent).toContain(`Show ${hammers.length} items hidden by your filters`);
      expect(element().querySelector('.slot-suggestions-hidden-section')).toBeNull();

      reveal.click();
      fixture.detectChanges();

      const section = element().querySelector<HTMLElement>('.slot-suggestions-hidden-section')!;
      expect(element().querySelector('.slot-suggestions-show-hidden')).toBeNull();
      const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-drawer-row]'));
      expect(rows.length).toBe(Math.min(20, hammers.length));
      const names = rows.map(row => row.querySelector('.col')!.textContent!.trim());
      expect(names.every(name => hammers.some(hammer => hammer.name === name))).toBe(true);

      rows[0].querySelector<HTMLButtonElement>('.suggestion-equip-button')!.click();
      let equipped: string | undefined;
      TestBed.inject(EquippedService).getSlot('Weapon')!.subscribe(item => equipped = item?.name);
      expect(equipped).toBe(names[0]);
    });

    describe('with a banned affix', () => {
      const CROWNBLADE = 'Legendary Cloak of the Crownblade';
      const suggestedNames = () => component.gear.map(item => item.name);

      function openCloaks() {
        component.slot = 'Cloak';
        component.ngOnInit();
        fixture.detectChanges();
      }

      beforeEach(() => {
        // The forum's case: a Basic and Melee build at 28-34, where this Incite cloak ranked third.
        const packages = TestBed.inject(AffixPackagesService);
        TestBed.inject(EquippedService).setImportantAffixes([]);
        packages.addPackage('Basic');
        packages.addPackage('Melee');
        TestBed.inject(FiltersService).setLevelRange(28, 34);
      });

      it('leaves an item with it out of the suggestions, which it otherwise tops', () => {
        openCloaks();
        expect(suggestedNames().slice(0, 5)).toContain(CROWNBLADE);

        TestBed.inject(EquippedService).banAffix('Incite');
        openCloaks();
        expect(suggestedNames()).not.toContain(CROWNBLADE);
        expect(component.hiddenByBans).toBeGreaterThan(0);
      });

      it('shows it as hidden by bans, findable by search, marked with the ban, and still equippable', () => {
        TestBed.inject(EquippedService).banAffix('Incite');
        openCloaks();
        search('Crownblade');
        expect(suggestedNames()).not.toContain(CROWNBLADE);

        const reveal = element().querySelector<HTMLButtonElement>('.slot-suggestions-show-hidden')!;
        // The level range hides the heroic Crownblade cloak; the ban, the legendary one.
        expect(reveal.textContent).toMatch(/hidden by your filters and bans/);
        reveal.click();
        fixture.detectChanges();

        const section = element().querySelector<HTMLElement>('.slot-suggestions-hidden-section')!;
        expect(section.textContent).toContain('Hidden by your filters and bans');
        const row = Array.from(section.querySelectorAll<HTMLElement>('[data-drawer-row]'))
          .find(candidate => candidate.querySelector('.col')!.textContent!.includes(CROWNBLADE))!;
        expect(row.querySelector('.banned-badge')?.textContent?.trim()).toBe('Banned: Incite');

        row.querySelector<HTMLButtonElement>('.suggestion-equip-button')!.click();
        let worn: string | undefined;
        TestBed.inject(EquippedService).getSlot('Cloak')!.subscribe(item => worn = item?.name);
        expect(worn).toBe(CROWNBLADE);
      });

      it('never crafts a banned affix onto a suggestion', () => {
        TestBed.inject(EquippedService).banAffix('Incite');
        openCloaks();
        const crafted = component.gear.flatMap(item => (item.crafting ?? []).flatMap(craftable => craftable.selected?.affixes ?? []));
        expect(crafted.some(affix => affix.name === 'Incite')).toBe(false);
      });
    });

    it('offers no hidden items when the filters hide nothing', () => {
      expect(element().querySelector('.slot-suggestions-show-hidden')).toBeNull();
    });

    it('shows the first items and adds more on request', () => {
      const first = equipButtons().length;
      const more = element().querySelector<HTMLButtonElement>('.suggested-items .slot-suggestions-more');
      expect(first).toBe(20);
      expect(more?.textContent).toContain('Show 20 more');

      more!.click();
      fixture.detectChanges();

      expect(equipButtons().length).toBe(40);
    });

    it('marks the equipped item, and clears the slot with an Undo on offer', () => {
      const equipped = TestBed.inject(EquippedService);
      expect(element().querySelector('.slot-current')).toBeNull();

      const item = component.gear[0];
      equipped.set(item);
      fixture.detectChanges();

      expect(element().querySelector('.slot-current-name')?.textContent).toBe(item.name);
      expect(equipButtons()[0].disabled).toBe(true);
      expect(equipButtons()[0].textContent).toContain('Equipped');

      let message: string | undefined;
      TestBed.inject(UndoService).offer$.subscribe(offer => message = offer?.message);
      element().querySelector<HTMLButtonElement>('.slot-current-clear')!.click();

      expect(equipped.hasItem('Trinket')).toBe(false);
      expect(message).toContain(item.name);
    });
  });
});
