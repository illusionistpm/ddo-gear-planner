import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { ItemsInSetComponent } from './items-in-set.component';
import { Affix } from '../affixes/affix';
import { Item } from '../gear/item';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';
import { FiltersService } from '../planner/filters.service';
import { FilterSheetService } from '../planner/filter-sheet.service';

describe('ItemsInSetComponent', () => {
  let component: ItemsInSetComponent;
  let fixture: ComponentFixture<ItemsInSetComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule]
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ItemsInSetComponent);
    component = fixture.componentInstance;
  });

  it('loads the set bonus tiers for the set before the item list', () => {
    vi.spyOn(component.gearDB, 'getSetBonusThresholdDetails').mockReturnValue([
      { threshold: 3, eligible: false, affixes: [new Affix({ name: 'Dodge', type: 'Quality', value: '3' })] },
    ]);
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue([]);

    component.setName = 'Some Set';
    component.ngOnInit();

    expect(component.setBonusTiers.length).toBe(1);
    expect(component.gearDB.getSetBonusThresholdDetails).toHaveBeenCalledWith('Some Set', component.equippedPieces);
  });

  it('lists set items for an already-filled slot apart from the ones that could be equipped', () => {
    const makeItem = (name: string, slot: string) => new Item({
      name, slot, type: 'Test', ml: 1, affixes: [], sets: ['Some Set'],
      url: '/page/' + name.replace(/ /g, '_'), crafting: [], quests: [], artifact: false,
    });
    component.equipped.set(makeItem('Worn Boots', 'Boots'));
    vi.spyOn(component.gearDB, 'findGearInSet')
      .mockReturnValue([makeItem('Other Boots', 'Boots'), makeItem('Some Gloves', 'Gloves')]);

    component.setName = 'Some Set';
    component.ngOnInit();

    expect(component.matches.map(item => item.name)).toEqual(['Some Gloves']);
    expect(component.lockedMatches.map(item => item.name)).toEqual(['Other Boots']);
  });

  it('lists a set Minor Artifact under the equipment exclusions once another one is worn', () => {
    const makeArtifact = (name: string, slot: string) => new Item({
      name, slot, type: 'Test', ml: 30, affixes: [], sets: ['Some Set'],
      url: '/page/' + name.replace(/ /g, '_'), crafting: [], quests: [], artifact: true,
    });
    component.equipped.set(makeArtifact('Artifact Ring', 'Ring1'));
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue([makeArtifact('Artifact Boots', 'Boots')]);

    component.setName = 'Some Set';
    component.ngOnInit();

    expect(component.matches).toEqual([]);
    expect(component.lockedMatches.map(item => item.name)).toEqual(['Artifact Boots']);
    expect(component.artifactLimited.size).toBe(1);
  });

  it('dims the tiers not yet reached, and explains each with the shared set-bonus wording', () => {
    vi.spyOn(component.gearDB, 'getSetBonusThresholdDetails').mockReturnValue([
      { threshold: 1, eligible: true, affixes: [new Affix({ name: 'Dodge', type: 'Quality', value: '1' })] },
      { threshold: 3, eligible: false, affixes: [new Affix({ name: 'Dodge', type: 'Quality', value: '3' })] },
    ]);
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map([['Some Set', 1]]));
    component.setName = 'Some Set';
    fixture.detectChanges();

    const rows = [...fixture.nativeElement.querySelectorAll('.set-bonus-summary-row')] as HTMLElement[];
    expect(rows.map(row => row.title)).toEqual(['Active — 1 of Some Set equipped', 'Needs 3 set items (currently have 1)']);
    expect(rows.map(row => row.classList.contains('disabled-set-tier'))).toEqual([false, true]);
    expect(rows[1].querySelector('.set-bonus-summary-value')!.classList).toContain('DisabledSetBonus');
  });

  it('ranks an unreached bonus the build tracks, greys one it does not, and rules off the reached tiers', () => {
    vi.spyOn(component.gearDB, 'getSetBonusThresholdDetails').mockReturnValue([
      { threshold: 1, eligible: true, affixes: [new Affix({ name: 'Wisdom', type: 'Quality', value: '1' })] },
      { threshold: 3, eligible: false, affixes: [
        new Affix({ name: 'Dodge', type: 'Quality', value: '3' }),
        new Affix({ name: 'Wisdom', type: 'Quality', value: '3' }),
      ] },
    ]);
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map([['Some Set', 1]]));
    component.equipped.addImportantAffix('Dodge');
    component.setName = 'Some Set';
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const list = [...el.querySelector('.set-bonus-summary-list')!.children] as HTMLElement[];
    expect(list.map(child => child.classList.contains('set-bonus-summary-divider'))).toEqual([false, true, false, false]);
    expect(list[1].textContent!.trim()).toBe('Active above');
    const value = (row: HTMLElement) => row.querySelector('.set-bonus-summary-value')!.classList;
    // Reached but not tracked: plain. Unreached and tracked: ranked, as it would rank once reached.
    expect(value(list[0])).toContain('Irrelevant');
    expect(value(list[2])).toContain('BetterThanBest');
    expect(list[2].classList).toContain('is-wanted');
    expect(value(list[3])).toContain('DisabledSetBonus');
    expect(list[3].classList).not.toContain('is-wanted');
  });

  it('draws no rule while no tier is reached', () => {
    vi.spyOn(component.gearDB, 'getSetBonusThresholdDetails').mockReturnValue([
      { threshold: 2, eligible: false, affixes: [new Affix({ name: 'Dodge', type: 'Quality', value: '3' })] },
    ]);
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue([]);
    component.setName = 'Some Set';
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.set-bonus-summary-divider')).toBeNull();
  });

  // An ML 8 set, joined through the Slaver's Set Bonus craftable, with an endgame level range: every
  // piece is filtered out, and the drawer used to open empty from an equipped piece's set link.
  it('offers the set items the item filters hide, crafted members included, behind a button', () => {
    TestBed.inject(FiltersService).setLevelRange(20, 36);
    component.setName = "Slave Lord's Sorcery";
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(component.matches).toEqual([]);
    expect(el.querySelectorAll('.item-preview-link').length).toBe(0);
    const reveal = el.querySelector<HTMLButtonElement>('.show-hidden-by-filters')!;
    expect(reveal.textContent).toContain(`Show ${component.filteredMatches.length} items hidden by your filters`);

    reveal.click();
    fixture.detectChanges();

    expect(el.querySelector('.show-hidden-by-filters')).toBeNull();
    expect(el.textContent).toContain('Hidden by your filters');
    expect([...el.querySelectorAll('.item-preview-link')].map(link => link.textContent!.trim())).toContain("Slave Master's Cloak");

    const open = vi.spyOn(TestBed.inject(FilterSheetService), 'open').mockReturnValue(undefined);
    el.querySelector<HTMLButtonElement>('.filters-link')!.click();
    expect(open).toHaveBeenCalled();
  });

  describe('for a set a set augment gives', () => {
    const makeRing = (name: string, slot: string, sets: string[], augment: object | null) => new Item({
      name, slot, type: 'Test', ml: 30, affixes: [], sets,
      url: '/page/' + name.replace(/ /g, '_'),
      crafting: [{
        name: 'Colorless Augment Slot',
        options: [{ name: 'Set Augment: Quickblade', set: 'Quickblade', ml: 30 }, { name: 'Set Augment: Dusk Raider', set: 'Dusk Raider', ml: 30 }],
        ...(augment ? { selected: augment } : {}),
      }],
      quests: [], artifact: false,
    });
    const slotRows = () => [...fixture.nativeElement.querySelectorAll('.set-slot-row')] as HTMLElement[];
    const slotOptions = () => slotRows().map(row => row.querySelector('.set-slot-label')!.textContent!.trim());

    // Every item with an augment slot used to be listed as a piece of the set.
    it('lists only the set\'s own items, not every item with an augment slot', () => {
      component.setName = 'Quickblade';
      fixture.detectChanges();

      expect(component.isAugmentSet).toBe(true);
      for (const item of [...component.matches, ...component.lockedMatches, ...component.filteredMatches]) {
        expect(item.getOwnSets()).toContain('Quickblade');
      }
    });

    it('lists each open augment slot with its own Equip, and stays open for the next piece', () => {
      const drawer = TestBed.inject(SuggestionDrawerService);
      drawer.openSet('Quickblade');
      component.equipped.set(makeRing('Plain Ring', 'Ring1', [], null));
      component.equipped.set(makeRing('Second Ring', 'Ring2', [], null));
      component.setName = 'Quickblade';
      fixture.detectChanges();

      expect(slotOptions()).toEqual(['Ring 1: Colorless Augment Slot', 'Ring 2: Colorless Augment Slot']);

      slotRows()[1].querySelector<HTMLButtonElement>('.slot-equip')!.click();
      fixture.detectChanges();

      expect(component.equipped.getSlotsSnapshot().get('Ring2')!.getSets()).toEqual(['Quickblade']);
      expect(drawer.currentState).toEqual({ kind: 'set', setName: 'Quickblade' });
      expect(component.equippedPieces).toBe(1);
      expect(slotOptions()).toEqual(['Ring 1: Colorless Augment Slot']);

      slotRows()[0].querySelector<HTMLButtonElement>('.slot-equip')!.click();
      fixture.detectChanges();

      expect(component.equippedPieces).toBe(2);
      expect(slotOptions()).toEqual([]);
      expect(fixture.nativeElement.querySelector('.set-slot-section').textContent).toContain('No free augment slot');
    });

    // A set augment takes the place of the item's own set: the item stops counting toward it.
    it('says when the augment replaces the item\'s own set, and the item leaves that set once it\'s in', () => {
      component.equipped.set(makeRing('Set Ring', 'Ring1', ['Other Set'], null));
      component.setName = 'Quickblade';
      fixture.detectChanges();

      expect(slotOptions()).toEqual(['Ring 1: Colorless Augment Slot (replaces Other Set)']);
      expect(component.equipped.getActiveSets().get('Other Set')).toBe(1);

      slotRows()[0].querySelector<HTMLButtonElement>('.slot-equip')!.click();

      expect(component.equipped.getSlotsSnapshot().get('Ring1')!.getSets()).toEqual(['Quickblade']);
      expect(component.equipped.getActiveSets().get('Other Set')).toBeUndefined();
      expect(component.equipped.getActiveSets().get('Quickblade')).toBe(1);
    });

    it('leaves out an item already in the set and a filled slot, and says when no slot is free', () => {
      component.equipped.set(makeRing('Quickblade Ring', 'Ring1', [], null));
      component.equipped.getSlotsSnapshot().get('Ring1')!.crafting[0].selected =
        component.equipped.getSlotsSnapshot().get('Ring1')!.crafting[0].options.find(option => option.set === 'Quickblade')!;
      component.equipped.set(makeRing('Dusk Ring', 'Ring2', [], null));
      component.equipped.getSlotsSnapshot().get('Ring2')!.crafting[0].selected =
        component.equipped.getSlotsSnapshot().get('Ring2')!.crafting[0].options.find(option => option.set === 'Dusk Raider')!;
      component.setName = 'Quickblade';
      fixture.detectChanges();

      expect(slotOptions()).toEqual([]);
      expect(fixture.nativeElement.querySelector('.set-slot-section').textContent).toContain('No free augment slot for it on your equipped gear');
    });
  });

  it('shows no set augment section for a set only items give', () => {
    component.setName = "Slave Lord's Sorcery";
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.set-slot-section')).toBeNull();
  });

  it('shows no filtered section when the filters hide nothing in the set', () => {
    component.setName = "Slave Lord's Sorcery";
    fixture.detectChanges();

    expect(component.matches.map(item => item.name)).toContain("Slave Master's Cloak");
    expect(component.filteredMatches).toEqual([]);
    expect(fixture.nativeElement.querySelector('.show-hidden-by-filters')).toBeNull();
  });
});

// Drives the item-preview carousel through the rendered DOM, so these tests
// pin behaviour independent of how the preview is implemented.
describe('ItemsInSetComponent item preview', () => {
  let component: ItemsInSetComponent;
  let fixture: ComponentFixture<ItemsInSetComponent>;
  let el: HTMLElement;

  function makeItem(name: string, slot: string): Item {
    return new Item({
      name,
      slot,
      type: 'Test',
      ml: 1,
      affixes: [],
      sets: ['Some Set'],
      url: '/page/' + name.replace(/ /g, '_'),
      crafting: [],
      quests: [],
      artifact: false,
    });
  }

  // _sortBySlot orders these Alpha (Belt), Beta (Boots), Gamma (Neck).
  function render(items: Item[] = [makeItem('Gamma', 'Neck'), makeItem('Alpha', 'Belt'), makeItem('Beta', 'Boots')]) {
    component.setName = 'Some Set';
    vi.spyOn(component.gearDB, 'findGearInSet').mockReturnValue(items);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockImplementation(gear => gear);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set(items.map(item => item.slot)));
    fixture.detectChanges();
  }

  const rowLinks = () => Array.from(el.querySelectorAll<HTMLElement>('.item-preview-link'));
  const panel = () => el.querySelector<HTMLElement>('.item-preview-panel');
  const panelTitle = () => panel()?.querySelector('h3')?.textContent?.trim();
  const button = (label: string) => el.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  const selectedRows = () => Array.from(el.querySelectorAll('.selected-preview-row'));

  function click(target: HTMLElement) {
    target.click();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ItemsInSetComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
  });

  it('opens on the clicked row and highlights it', () => {
    render();
    expect(panel()).toBeNull();

    click(rowLinks()[1]);

    expect(panelTitle()).toBe('Beta');
    expect(selectedRows().length).toBe(1);
    expect(selectedRows()[0].textContent).toContain('Beta');
  });

  it('steps through the list and clamps at both ends', () => {
    render();

    click(rowLinks()[0]);
    expect(button('Previous item').disabled).toBe(true);
    expect(button('Next item').disabled).toBe(false);

    click(button('Next item'));
    expect(panelTitle()).toBe('Beta');
    click(button('Next item'));
    expect(panelTitle()).toBe('Gamma');
    expect(button('Next item').disabled).toBe(true);

    click(button('Next item'));
    expect(panelTitle()).toBe('Gamma');

    click(button('Previous item'));
    expect(panelTitle()).toBe('Beta');
    expect(selectedRows()[0].textContent).toContain('Beta');
  });

  it('carries the carousel across every row, with no cap', () => {
    const items = Array.from({ length: 101 }, (_, i) => makeItem('Item ' + String(i).padStart(3, '0'), 'Slot' + String(i).padStart(3, '0')));
    render(items);
    expect(rowLinks().length).toBe(101);

    click(rowLinks()[99]);
    expect(button('Next item').disabled).toBe(false);
    click(button('Next item'));
    expect(panelTitle()).toBe('Item 100');
  });

  it('equips the previewed item and closes the drawer', () => {
    render();
    const set = vi.spyOn(component.equipped, 'set').mockReturnValue(undefined);
    const close = vi.spyOn(TestBed.inject(SuggestionDrawerService), 'close').mockReturnValue(undefined);

    click(rowLinks()[0]);
    click(button('Next item'));
    click(el.querySelector<HTMLElement>('.preview-equip-button')!);

    expect(set).toHaveBeenCalledTimes(1);
    expect(vi.mocked(set).mock.lastCall![0].name).toBe('Beta');
    expect(close).toHaveBeenCalled();
  });

  it('closes without equipping and clears the row highlight', () => {
    render();
    const set = vi.spyOn(component.equipped, 'set').mockReturnValue(undefined);

    click(rowLinks()[0]);
    click(button('Close item preview'));

    expect(panel()).toBeNull();
    expect(selectedRows().length).toBe(0);
    expect(set).not.toHaveBeenCalled();
  });
});
