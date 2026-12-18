import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';

import { GearDescriptionComponent } from './gear-description.component';
import { Craftable } from '../gear/craftable';
import { CraftableOption } from '../gear/craftable-option';
import { Item } from '../gear/item';
import { Affix } from '../affixes/affix';
import { AffixDescriptionService } from '../affixes/affix-description.service';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { TapTooltipComponent, TapTooltipPanelComponent } from '../tap-tooltip/tap-tooltip.component';
import { AffixNameComponent } from '../affix-name/affix-name.component';
import { AffixDetailsComponent } from '../affix-details/affix-details.component';
import { CraftingOptionPickerComponent } from '../crafting-option-picker/crafting-option-picker.component';
import { NO_PACK_KEY } from '../gear/pack-filter';
import { UserGearService } from '../planner/user-gear.service';
import { UserItemLocationTooltipPipe } from '../shared/user-item-location-tooltip.pipe';
import { GearDbService } from '../gear/gear-db.service';
import { ItemBonusService } from '../gear/item-bonus.service';
import { AffixUiService } from '../affixes/affix-ui.service';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { CraftingSlotControlComponent, craftingSystemEmptyLabel } from '../crafting-slot-control/crafting-slot-control.component';

describe('GearDescriptionComponent', () => {
  let component: GearDescriptionComponent;
  let fixture: ComponentFixture<GearDescriptionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ GearDescriptionComponent, CraftingSlotControlComponent, CraftingOptionPickerComponent, UserItemLocationTooltipPipe ],
      imports: [ FormsModule, NgbModule, TapTooltipComponent, TapTooltipPanelComponent, AffixNameComponent, AffixDetailsComponent ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(GearDescriptionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows a weapon\'s damage and its critical profile, its own over its type\'s', () => {
    const weapon = (critical?: string) => new Item({
      name: 'Test Longsword', slot: 'Weapon', type: 'Long Swords', ml: 34, url: '/page/Test',
      damage: { w: 5.8, dice: '1d8+2' }, ...(critical ? { critical } : {}),
    });
    const statsText = () => (fixture.nativeElement.querySelector('.weapon-stats')?.textContent ?? '').replace(/\s+/g, ' ').trim();

    fixture.componentRef.setInput('item', weapon());
    fixture.detectChanges();
    expect(statsText()).toBe('Damage: 5.8[1d8+2]·Critical: 19-20/x2');

    fixture.componentRef.setInput('item', weapon('17-20/x2'));
    fixture.detectChanges();
    expect(statsText()).toBe('Damage: 5.8[1d8+2]·Critical: 17-20/x2');
  });

  it('shows no weapon stats for an item without damage', () => {
    fixture.componentRef.setInput('item', new Item({ name: 'Test Ring', slot: 'Ring', type: 'Finger items', ml: 34, url: '/page/Ring' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.weapon-stats')).toBeNull();
  });

  it('hides and clears augment slot 2 when augment slot 1 is empty', () => {
    const item = makeItemWithAugmentSlots();
    item.getCraftingByName('Augment Slot 2')?.selectCraftingSystem('Colorless Augment Slot');
    component.curItem = item;

    component['refreshDisplayRows']();

    expect(item.getCraftingByName('Augment Slot 2')?.selectedCraftingSystemName).toBe('');
    expect(component.craftingRows.map(row => row.craft.name)).toEqual(['Augment Slot 1']);
  });

  it('shows augment slot 2 after augment slot 1 is selected', () => {
    const item = makeItemWithAugmentSlots();
    item.getCraftingByName('Augment Slot 1')?.selectCraftingSystem('Blue Augment Slot');
    component.curItem = item;

    component['refreshDisplayRows']();

    expect(component.craftingRows.map(row => row.craft.name)).toEqual(['Augment Slot 1', 'Augment Slot 2']);
    expect(craftingSystemEmptyLabel(item.getCraftingByName('Augment Slot 1') as Craftable)).toBe('No augment slot');
    expect(item.getCraftingByName('Augment Slot 2')?.craftingSystemOptions).toEqual(['Colorless Augment Slot']);
  });

  it('allows the primary color in augment slot 2 after selecting green in slot 1', () => {
    const item = makeItemWithAugmentSlots();
    item.getCraftingByName('Augment Slot 1')?.selectCraftingSystem('Green Augment Slot');
    component.curItem = item;

    component['refreshDisplayRows']();

    expect(item.getCraftingByName('Augment Slot 2')?.craftingSystemOptions).toEqual([
      'Colorless Augment Slot',
      'Blue Augment Slot',
    ]);
  });

  it('hides and clears augment slot 2 when augment slot 1 is colorless', () => {
    const item = makeItemWithAugmentSlots();
    item.getCraftingByName('Augment Slot 1')?.selectCraftingSystem('Colorless Augment Slot');
    item.getCraftingByName('Augment Slot 2')?.selectCraftingSystem('Colorless Augment Slot');
    component.curItem = item;

    component['refreshDisplayRows']();

    expect(item.getCraftingByName('Augment Slot 2')?.selectedCraftingSystemName).toBe('');
    expect(component.craftingRows.map(row => row.craft.name)).toEqual(['Augment Slot 1']);
  });

  it('names an upgrade-tier item\'s unupgraded state Tier 1 rather than leaving it blank', async () => {
    const ring = TestBed.inject(GearDbService).findGearBySlot('Ring1', 'Epic Ring of the Stalker')!;
    fixture.componentRef.setInput('item', ring);
    fixture.detectChanges();

    const row = Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
      .find(element => element.textContent?.includes('Upgrade Tier'))!;
    expect(row.querySelector('.crafting-picker-toggle-label')!.textContent!.trim()).toBe('Tier 1');

    expect(await pickerOptionNames(fixture, row)).toEqual(['Tier 1', 'Tier 2', 'Tier 3']);
  });

  it('shows the values an upgrade tier changes in place, and opens the slots it adds', async () => {
    const ring = new Item(TestBed.inject(GearDbService).findGearBySlot('Ring1', 'Epic Ring of the Stalker')!);
    fixture.componentRef.setInput('item', ring);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();
    const rows = () => Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>);
    const affixRow = (name: string) => rows().find(element => element.querySelector('.col.row-lead')?.firstChild?.textContent?.trim() === name);
    const slotRows = () => rows().filter(element => element.textContent?.includes('Augment Slot')).length;

    expect(affixRow('Seeker')!.textContent).toContain('9');
    expect(affixRow('Ethereal')).toBeTruthy();
    expect(slotRows()).toBe(0);

    const tierRow = rows().find(element => element.textContent?.includes('Upgrade Tier'))!;
    await choosePickerOption(fixture, tierRow, 'Tier 3');

    expect(affixRow('Seeker')!.textContent).toContain('11');
    expect(affixRow('Seeker')!.querySelector('.upgraded-affix-icon')).toBeTruthy();
    expect(affixRow('Ethereal')).toBeUndefined();
    expect(affixRow('Ghostly')!.querySelector('.upgraded-affix-icon')).toBeTruthy();
    expect(component.affixRows.find(row => row.affix.name === 'Ghostly')!.upgradeNote).toBe('Tier 3 - was Ethereal');
    expect(slotRows()).toBe(2);
  });

  it('raises the values a Masterworks curse scales, noting what they were, and marks the rest but not Bool effects', () => {
    const curses = TestBed.inject(ItemBonusService).getOptions('curse', 'Ring');
    // ML 20: Seeker +9 is on its curve, which reaches +10 at ML 22.
    const ring = new Item(TestBed.inject(GearDbService).findGearBySlot('Ring1', 'Epic Ring of the Stalker')!);
    fixture.componentRef.setInput('item', ring);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();
    const affixRow = (name: string) => Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
      .find(element => element.querySelector('.col.row-lead')?.firstChild?.textContent?.trim() === name);

    expect(fixture.nativeElement.querySelector('.masterworks-affix-icon, .masterworks-raised-icon')).toBeNull();
    expect(affixRow('Seeker')!.textContent).toContain('9');

    ring.bonuses.curse = curses.find(curse => curse.name === 'Curse of Major Masterworks');
    component.updateItem();
    fixture.detectChanges();

    expect(affixRow('Seeker')!.querySelector('.masterworks-raised-icon')).toBeTruthy();
    expect(affixRow('Seeker')!.textContent).toContain('10');
    const seekerNote = component.affixRows.find(row => row.affix.name === 'Seeker')!.masterworksNote;
    expect(seekerNote).toBe(`Raised from +9 by Curse of Major Masterworks. An estimate: it's what an ML ${ring.ml + 2} item usually has.`);
    expect(affixRow('Ethereal')!.querySelector('.masterworks-affix-icon, .masterworks-raised-icon')).toBeNull();
    expect(ring.affixes.find(affix => affix.name === 'Seeker')!.value).toBe(9);

    ring.bonuses.curse = curses.find(curse => curse.name === 'Curse of Minor Strength');
    component.updateItem();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.masterworks-affix-icon, .masterworks-raised-icon')).toBeNull();
    expect(affixRow('Seeker')!.textContent).toContain('9');
  });

  it('marks a value off its usual scale as probably fixed, leaving it as it is', () => {
    const curses = TestBed.inject(ItemBonusService).getOptions('curse', 'Belt');
    const belt = new Item({ name: 'Test Belt', slot: 'Belt', type: 'Belt', ml: 32, quests: [], url: '',
      affixes: [{ name: 'Strength', type: 'Enhancement', value: 6 }] });
    belt.bonuses.curse = curses.find(curse => curse.name === 'Curse of Major Masterworks');
    fixture.componentRef.setInput('item', belt);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();

    const row = component.affixRows.find(each => each.affix.name === 'Strength')!;
    expect(row.affix.value).toBe(6);
    expect(row.masterworksNote).toBe('Curse of Major Masterworks probably doesn\'t raise this: it isn\'t the usual value for an item of'
      + ' this level, which suggests it\'s fixed. Counted as +6 Enhancement.');
  });

  it('says, for each value on Legendary Cranium Sphere, how its Masterworks curse treats it', () => {
    const curses = TestBed.inject(ItemBonusService).getOptions('curse', 'Necklace');
    const sphere = new Item(TestBed.inject(GearDbService).findGearBySlot('Necklace', 'Legendary Cranium Sphere')!);
    sphere.bonuses.curse = curses.find(curse => curse.name === 'Curse of Major Masterworks');
    fixture.componentRef.setInput('item', sphere);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();
    const row = (name: string, type: string) => component.affixRows.find(each => each.affix.name === name && each.affix.type === type)!;

    // ML 33: Fortification +156 is on its scale, which reaches +163 at ML 35.
    expect(row('Fortification', 'Enhancement').affix.value).toBe(163);
    expect(row('Fortification', 'Enhancement').masterworksNote).toContain('Raised from +156');
    expect(row('Fortification', 'Enhancement').masterworksNote).toContain('what an ML 35 item usually has');
    // +15 is the usual value only from ML 34.
    expect(row('Constitution', 'Enhancement').affix.value).toBe(15);
    expect(row('Constitution', 'Enhancement').masterworksNote).toBe('Already higher than usual for this item\'s level - it\'s what an'
      + ' ML 34-36 item has - so Curse of Major Masterworks may not raise it further. Counted as +15 Enhancement.');
    // Quality bonuses' scale comes from item data: +3 at ML 33, +4 at 35.
    expect(row('Constitution', 'Quality').affix.value).toBe(4);
    // Raised values are marked like upgrades; a note on one left alone has the single chevron.
    expect(row('Fortification', 'Enhancement').masterworksRaised).toBe(true);
    expect(row('Constitution', 'Enhancement').masterworksRaised).toBe(false);
    expect(row('Nightshield clicky', 'Bool').masterworksNote).toBe('');
  });

  it("compares a raid item's raised value with raid items at its own ML plus the curse's levels", () => {
    const curses = TestBed.inject(ItemBonusService).getOptions('curse', 'Goggles');
    // ML 29, from a raid: Diversion +21 is a regular ML 30 item's, so the item is raised from there, to +22.
    const goggles = new Item(TestBed.inject(GearDbService).findGearBySlot('Goggles', 'Legendary Tharne\'s Goggles')!);
    goggles.bonuses.curse = curses.find(curse => curse.name === 'Curse of Major Masterworks');
    fixture.componentRef.setInput('item', goggles);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();

    const diversion = component.affixRows.find(each => each.affix.name === 'Diversion')!;
    expect(diversion.affix.value).toBe(22);
    expect(diversion.masterworksNote).toBe(
      'Raised from +21 by Curse of Major Masterworks. An estimate: it\'s what an ML 31 raid item usually has.');
  });

  it('says nothing of a value the curse leaves as it is, on its scale or fixed, and says when it cannot tell', () => {
    const curses = TestBed.inject(ItemBonusService).getOptions('curse', 'Belt');
    const belt = new Item({ name: 'Test Belt', slot: 'Belt', type: 'Belt', ml: 31, quests: [], url: '',
      affixes: [{ name: 'Constitution', type: 'Enhancement', value: 14 }, { name: 'Speed', type: 'Enhancement', value: 30 },
        { name: 'Armor Class', type: 'Shield', value: 20 }] });
    belt.bonuses.curse = curses.find(curse => curse.name === 'Curse of Major Masterworks');
    fixture.componentRef.setInput('item', belt);
    fixture.componentRef.setInput('equipOnChange', false);
    fixture.detectChanges();

    expect(component.affixRows.find(each => each.affix.name === 'Constitution')!.masterworksNote).toBe('');
    // Speed is +30 on every modern item: nothing to say.
    expect(component.affixRows.find(each => each.affix.name === 'Speed')!.masterworksNote).toBe('');
    expect(component.affixRows.find(each => each.affix.name === 'Armor Class')!.masterworksNote).toBe(
      'Curse of Major Masterworks may raise this, but too few items have it to tell by how much. Counted as +20 Shield.');
  });

  it('always offers the Masterworks curses in the curse picker, with a note saying what they do', async () => {
    localStorage.removeItem('ddo-gear-planner-hide-irrelevant-crafting-options');
    TestBed.inject(ItemBonusSettingsService).setEnabled('curse', true);
    // Strength is tracked, so "hide options that don't help" hides the curses that don't touch it.
    TestBed.inject(EquippedService).setImportantAffixes(['Strength']);
    const ring = new Item(TestBed.inject(GearDbService).findGearBySlot('Ring1', 'Epic Ring of the Stalker')!);
    vi.spyOn(TestBed.inject(EquippedService), 'set').mockReturnValue(undefined);
    fixture.componentRef.setInput('item', ring);
    fixture.detectChanges();
    const curseRow = Array.from(fixture.nativeElement.querySelectorAll('.item-bonus-row') as NodeListOf<HTMLElement>)
      .find(element => element.textContent?.includes('Curse'))!;

    await openPicker(fixture, curseRow);
    const entry = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))
      .find(button => button.querySelector('.crafting-picker-family-name')!.textContent!.trim() === label);
    expect(document.body.querySelector<HTMLInputElement>('.crafting-picker-hide input')!.checked).toBe(true);
    expect(entry('Curse of the Pact')).toBeUndefined();
    expect(entry('Strength')).toBeTruthy();
    const major = entry('Curse of Major Masterworks')!;
    expect(major.querySelector('.crafting-picker-entry-note')!.textContent!.trim()).toBe('Boosts some values (+2 ML)');
    major.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    const detail = document.body.querySelector('.crafting-picker-detail')!;
    expect(detail.querySelector('.crafting-picker-detail-description')!.textContent).toContain('as strong as on an item 2 levels higher');
    expect(detail.textContent).not.toContain('Does nothing for the tracked affixes');
    expect(entry('Curse of Minor Masterworks')!.querySelector('.crafting-picker-entry-note')!.textContent!.trim())
      .toBe('Boosts some values (+1 ML)');
    major.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(ring.bonuses.curse?.name).toBe('Curse of Major Masterworks');
    expect(curseRow.querySelector('.crafting-picker-toggle')!.classList).toContain('crafting-picker-toggle-explained');
    expect(TestBed.inject(AffixUiService).getCraftingOptionDetails(ring.bonuses.curse)!.description).toContain('as strong as on an item 2 levels higher');
  });

  it('leaves the label blank for Empty only, to show muted: an option that grants just a set bonus is a choice', () => {
    const slot = new Craftable('Legendary Lost Purpose', [
      new CraftableOption({ name: 'Legendary Delight of the Devourer', set: 'Legendary Devourer', affixes: [] }),
    ]);
    const helm = new Item({ name: 'Test Helm', slot: 'Helm', type: 'Helm', ml: 30, affixes: [], crafting: [], quests: [] });
    helm.crafting = [slot];
    // Blank, the toggle reads "Empty" in the placeholder colour, from its CSS.
    const label = () => Array.from(fixture.nativeElement.querySelectorAll('.crafting-picker-toggle-label') as NodeListOf<HTMLElement>)
      .find(element => element.closest('.row')?.textContent?.includes('Legendary Lost Purpose'))!.textContent!.trim();

    fixture.componentRef.setInput('item', helm);
    fixture.detectChanges();
    expect(label()).toBe('');

    slot.selected = slot.options[1];
    fixture.componentRef.setInput('item', new Item(helm));
    fixture.detectChanges();
    expect(label()).toBe('Legendary Delight of the Devourer');
  });

  describe('affix details', () => {
    function showAffixes(affixes: Affix[]) {
      const item = new Item(null);
      item.name = 'Test Gloves';
      item.slot = 'Gloves';
      item.ml = 20;
      item.affixes = affixes;
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
    }

    function affixRow(name: string): HTMLElement {
      return Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
        .find(row => row.textContent?.trim().startsWith(name))!;
    }

    it('underlines every affix name, and opens what it does under the row', () => {
      TestBed.inject(AffixDescriptionService).use({ Deadly: { '*': '+{v} {type} bonus to weapon damage.' } });
      showAffixes([
        new Affix({ name: 'Deadly', type: 'Competence', value: 7 }),
        new Affix({ name: 'Strength', type: 'Enhancement', value: 7 }),
      ]);

      // Nothing to say about Strength, but it opens all the same: that's where it's tracked or banned.
      expect(affixRow('Strength').querySelector('.affix-name-trigger')).not.toBeNull();
      const trigger = affixRow('Deadly').querySelector<HTMLButtonElement>('.affix-name-trigger')!;
      expect(trigger.textContent).toBe('Deadly');
      // Not the row's rank tooltip over the details.
      expect(trigger.getAttribute('title')).toBe('');

      trigger.click();
      fixture.detectChanges();
      const bubble = affixRow('Deadly').querySelector<HTMLElement>('.tap-tooltip-bubble')!;
      expect(bubble.querySelector('.affix-details-description')!.textContent).toBe('+7 Competence bonus to weapon damage.');
      expect(bubble.querySelector<HTMLAnchorElement>('.affix-details-source')!.href)
        .toBe('https://ddowiki.com/index.php?search=Deadly');
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });

    // Under zone.js every document listener is a change detection pass of its own: one per name,
    // a tap in the filigree set list checked the page 258 times over.
    it('listens for a click outside only while a name\'s details are open, and closes them on one', () => {
      const listen = vi.spyOn(document, 'addEventListener');
      const clickListeners = () => listen.mock.calls.filter(([type]) => type === 'click').length;
      showAffixes([
        new Affix({ name: 'Deadly', type: 'Competence', value: 7 }),
        new Affix({ name: 'Strength', type: 'Enhancement', value: 7 }),
      ]);
      expect(clickListeners()).toBe(0);

      const trigger = affixRow('Deadly').querySelector<HTMLButtonElement>('.affix-name-trigger')!;
      trigger.click();
      fixture.detectChanges();
      expect(clickListeners()).toBe(1);
      expect(affixRow('Deadly').querySelector('.tap-tooltip-bubble')).not.toBeNull();

      document.body.click();
      fixture.detectChanges();
      expect(affixRow('Deadly').querySelector('.tap-tooltip-bubble')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });

    it('tracks and bans from the details, with no heart on the row', () => {
      const equipped = TestBed.inject(EquippedService);
      equipped.setImportantAffixes([]);
      showAffixes([new Affix({ name: 'Strength', type: 'Enhancement', value: 7 })]);
      expect(affixRow('Strength').querySelector('.fa-heart')).toBeNull();

      affixRow('Strength').querySelector<HTMLButtonElement>('.affix-name-trigger')!.click();
      fixture.detectChanges();
      affixRow('Strength').querySelector<HTMLButtonElement>('button[aria-label="Track Strength"]')!.click();
      expect(equipped.isImportantAffix('Strength')).toBe(true);

      fixture.detectChanges();
      affixRow('Strength').querySelector<HTMLButtonElement>('button[aria-label="Ban Strength"]')!.click();
      expect(equipped.isBannedAffix('Strength')).toBe(true);
      expect(equipped.isImportantAffix('Strength')).toBe(false);
    });

    it('opens a compound affix on the parts it counts toward, with no eye beside it', () => {
      showAffixes([new Affix({ name: 'Riposte', type: 'Insight', value: 2 })]);

      const row = affixRow('Riposte');
      expect(row.querySelector('.fa-eye')).toBeNull();
      row.querySelector<HTMLButtonElement>('.affix-name-trigger')!.click();
      fixture.detectChanges();

      const parts = Array.from(row.querySelectorAll('.affix-details-parts li')).map(li => li.textContent);
      expect(parts).toContain('Armor Class+1 Insight');
      // No wiki text, so nothing to credit.
      expect(row.querySelector('.affix-details-source')).toBeNull();
    });
  });

  describe('crafting options with minimum levels', () => {
    let filters: FiltersService;

    beforeEach(() => {
      filters = TestBed.inject(FiltersService);
      filters.setLevelRange(15, 20);
    });

    function showItem(item: Item) {
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
    }

    /** The option names the item's crafting picker offers, once opened as a user would. */
    async function offeredOptions(): Promise<string[]> {
      const row = Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
        .find(element => element.querySelector('.crafting-picker-toggle') && element.textContent?.includes('Colorless Augment Slot'));
      expect(row).toBeTruthy();
      return (await pickerOptionNames(fixture, row!)).filter(label => label !== 'Empty');
    }

    it('offers options up to the maximum level, however far below the minimum', async () => {
      showItem(makeItemWithLeveledOptions());

      expect(await offeredOptions()).toEqual(['Low Augment', 'Mid Augment']);
    });

    it('still offers the chosen option when it is above the maximum level', async () => {
      const item = makeItemWithLeveledOptions();
      const craft = item.crafting[0];
      craft.selected = craft.options.find(option => option.name === 'High Augment')!;
      showItem(item);

      expect(await offeredOptions()).toEqual(['Low Augment', 'Mid Augment', 'High Augment']);
    });

    it('lists options up to the maximum level in the picker, however far below the minimum', async () => {
      showItem(makeItemWithLongCraftingList());
      (fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const familyNames = Array.from(document.body.querySelectorAll('.crafting-picker-family'))
        .map(button => button.textContent ?? '');
      expect(familyNames.some(name => name.includes('Quickblade set'))).toBe(false);

      Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))
        .find(button => button.querySelector('.crafting-picker-family-name')?.textContent?.trim() === 'Charisma')!
        .click();
      fixture.detectChanges();
      const tierLabels = Array.from(document.body.querySelectorAll('.crafting-picker-tier .crafting-picker-entry-label'))
        .map(label => label.textContent?.trim());
      expect(tierLabels).toEqual(['+1 (ML 1)', '+3 (ML 5)', '+5 (ML 9)', '+7 (ML 13)', '+9 (ML 17)']);
    });

    it('offers the options again when the maximum level is raised', async () => {
      showItem(makeItemWithLeveledOptions());
      expect(await offeredOptions()).toEqual(['Low Augment', 'Mid Augment']);

      filters.setLevelRange(15, 30);
      fixture.detectChanges();

      expect(await offeredOptions()).toEqual(['Low Augment', 'Mid Augment', 'High Augment']);
    });
  });

  describe('loot sources', () => {
    function showSources(quests: string[]) {
      const item = new Item({ name: 'Test Trinket', slot: 'Trinket', ml: 5, quests });
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.item-source') as HTMLElement;
    }

    it('shows a single source with no badge', () => {
      const source = showSources(['Book Burning']);

      expect(source.textContent?.trim()).toBe('Book Burning');
      expect(source.querySelector('.more-sources-badge')).toBeNull();
    });

    it('shows the first source and a +N badge listing every source', () => {
      const source = showSources(['Book Burning', 'Toil and Trouble', 'Thrall of Duty']);
      const trigger = source.querySelector('.tap-tooltip-trigger') as HTMLButtonElement;

      expect(source.querySelector('i')?.textContent?.trim()).toBe('Book Burning');
      expect(source.querySelector('.more-sources-badge')?.textContent?.trim()).toBe('+2');
      expect(trigger.title).toBe('Book Burning\nToil and Trouble\nThrall of Duty');
      expect(trigger.getAttribute('aria-label')).toBe('Show all 3 sources');
    });

    it('marks an item as raid loot only when every source is a raid', () => {
      showSources(['Too Hot to Handle']);
      expect(fixture.nativeElement.querySelector('.raid-loot-badge')).not.toBeNull();

      showSources(['Too Hot to Handle', 'Book Burning']);
      expect(fixture.nativeElement.querySelector('.raid-loot-badge')).toBeNull();
    });

    it('lists every source in a full-width bubble under the ML row when the badge is tapped', () => {
      const source = showSources(['Book Burning', 'Toil and Trouble']);
      (source.querySelector('.tap-tooltip-trigger') as HTMLButtonElement).click();
      fixture.detectChanges();

      const bubble = fixture.nativeElement.querySelector('.tap-tooltip-bubble') as HTMLElement;
      expect(bubble.textContent).toBe('Book Burning\nToil and Trouble');
      expect(source.contains(bubble)).toBe(false);
      expect(bubble.closest('.row')?.contains(source)).toBe(true);
    });
  });

  describe('crafting options from hidden packs', () => {
    let filters: FiltersService;

    beforeEach(() => {
      filters = TestBed.inject(FiltersService);
    });

    function showItem(item: Item) {
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
    }

    async function offeredOptions(): Promise<string[]> {
      const row = Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
        .find(element => element.querySelector('.crafting-picker-toggle') && element.textContent?.includes('Colorless Augment Slot'));
      expect(row).toBeTruthy();
      return (await pickerOptionNames(fixture, row!)).filter(label => label !== 'Empty');
    }

    it('leaves out an augment only from hidden packs, keeping sourceless and partly-shown ones', async () => {
      showItem(makeItemWithSourcedOptions());
      expect(await offeredOptions()).toEqual(['Myth Drannor Augment', 'Two Pack Augment', 'Sourceless Augment']);

      filters.setHiddenPacks(new Set(['Magic of Myth Drannor', NO_PACK_KEY]));
      fixture.detectChanges();

      expect(await offeredOptions()).toEqual(['Two Pack Augment', 'Sourceless Augment']);
    });

    it('still offers the slotted augment when its packs are hidden', async () => {
      const item = makeItemWithSourcedOptions();
      const craft = item.crafting[0];
      craft.selected = craft.options.find(option => option.name === 'Myth Drannor Augment')!;
      filters.setHiddenPacks(new Set(['Magic of Myth Drannor']));
      showItem(item);

      expect(await offeredOptions()).toEqual(['Myth Drannor Augment', 'Two Pack Augment', 'Sourceless Augment']);
    });
  });

  describe('choosing an option from a long crafting list', () => {
    it('equips the item with the chosen option', async () => {
      const item = makeItemWithLongCraftingList();
      const equipped = TestBed.inject(EquippedService);
      const setSpy = vi.spyOn(equipped, 'set').mockReturnValue(undefined);

      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
      await chooseCraftingOption(fixture, 'Charisma', '+7 (ML 13)');

      const equippedItem = setSpy.mock.calls[setSpy.mock.calls.length - 1][0] as Item;
      expect(equippedItem.getCraftingByName('Colorless Augment Slot')?.selected.name).toBe('Diamond of Charisma +7');
      expect(fixture.nativeElement.querySelector('.crafting-picker-toggle').textContent.trim()).toBe('Diamond of Charisma +7');
    });

    it('shows how many pieces of its set a set augment would make', async () => {
      const item = makeItemWithLongCraftingList();
      TestBed.inject(EquippedService).addImportantAffix('Doublestrike');

      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
      (fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const quickblade = Array.from(document.body.querySelectorAll('.crafting-picker-family'))
        .find(button => button.textContent?.includes('Quickblade set'));
      // Nothing of the set is equipped, so this augment would be its first of three pieces.
      expect(quickblade?.querySelector('.crafting-picker-entry-note')?.textContent?.trim()).toBe('1 of 3 set pieces');
    });
  });

  // Pinned through the DOM before the crafting controls move into a component of their own.
  describe('editing crafting slots through the rows', () => {
    let setSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      setSpy = vi.spyOn(TestBed.inject(EquippedService), 'set').mockReturnValue(undefined);
    });

    async function show(item: Item, readonly = false) {
      fixture.componentRef.setInput('readonly', readonly);
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    function craftingRows(): HTMLElement[] {
      return Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
        .filter(row => row.querySelector('select, .crafting-picker-toggle, .readonly-crafting-option'));
    }

    async function choose(select: HTMLSelectElement, label: string) {
      select.dispatchEvent(new Event('focus'));
      fixture.detectChanges();
      const index = Array.from(select.options).findIndex(option => option.textContent!.trim() === label);
      expect(index).toBeGreaterThanOrEqual(0);
      select.selectedIndex = index;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    const lastEquipped = () => setSpy.mock.calls[setSpy.mock.calls.length - 1][0] as Item;

    it('equips the item with an option chosen from a short list', async () => {
      await show(makeItemWithLeveledOptions());

      await choosePickerOption(fixture, craftingRows()[0], 'Low Augment');

      expect(lastEquipped().getCraftingByName('Colorless Augment Slot')?.selected.name).toBe('Low Augment');
    });

    it('opens augment slot 2 when a colour is chosen for slot 1, and equips the item', async () => {
      await show(makeItemWithAugmentSlots());
      expect(craftingRows()).toHaveLength(1);
      const systemSelect = craftingRows()[0].querySelector('select')!;
      expect(systemSelect.selectedOptions[0].textContent!.trim()).toBe('No augment slot');

      await choose(systemSelect, 'Blue Augment Slot');

      expect(lastEquipped().getCraftingByName('Augment Slot 1')?.selectedCraftingSystemName).toBe('Blue Augment Slot');
      expect(craftingRows()).toHaveLength(2);
      const slotTwoSystems = Array.from(craftingRows()[1].querySelector('select')!.options).map(option => option.textContent!.trim());
      expect(slotTwoSystems).toEqual(['No augment slot', 'Colorless Augment Slot']);
    });

    it('closes and clears augment slot 2 when slot 1 is changed to Colorless', async () => {
      const item = makeItemWithAugmentSlots();
      item.getCraftingByName('Augment Slot 1')?.selectCraftingSystem('Blue Augment Slot');
      item.getCraftingByName('Augment Slot 2')?.selectCraftingSystem('Colorless Augment Slot');
      await show(item);
      expect(craftingRows()).toHaveLength(2);

      await choose(craftingRows()[0].querySelector('select')!, 'Colorless Augment Slot');

      expect(lastEquipped().getCraftingByName('Augment Slot 2')?.selectedCraftingSystemName).toBe('');
      expect(craftingRows()).toHaveLength(1);
    });

    it('offers a Legendary Alchemical Tier 3 only of Tier 1\'s or Tier 2\'s element, and clears one they move off', async () => {
      const item = makeLegendaryAlchemicalItem();
      item.getCraftingByName('Legendary Alchemical Tier 1')!.selectByParamDescription('Air: One');
      item.getCraftingByName('Legendary Alchemical Tier 2')!.selectByParamDescription('Earth: Two');
      item.getCraftingByName('Legendary Alchemical Tier 3')!.selectByParamDescription('Air: Three');
      await show(item);
      const row = (system: string) => craftingRows().find(candidate => candidate.textContent!.includes(system))!;

      expect(await pickerOptionNames(fixture, row('Legendary Alchemical Tier 3'))).toEqual(['Empty', 'Air: Three', 'Earth: Three']);

      await choosePickerOption(fixture, row('Legendary Alchemical Tier 1'), 'Fire: One');

      expect(lastEquipped().getCraftingByName('Legendary Alchemical Tier 3')!.selected.name).toBe('');
      expect(await pickerOptionNames(fixture, row('Legendary Alchemical Tier 3'))).toEqual(['Empty', 'Earth: Three', 'Fire: Three']);
    });

    it('uses the full picker for a long list and the compact one, with no search, for a short list', async () => {
      await show(makeItemWithLongCraftingList());
      await openPicker(fixture, craftingRows()[0]);
      expect(document.body.querySelector('.crafting-picker-search')).toBeTruthy();
      await openPicker(fixture, craftingRows()[0]);

      await show(makeItemWithLeveledOptions());
      await openPicker(fixture, craftingRows()[0]);
      expect(document.body.querySelector('.crafting-picker-family')).toBeTruthy();
      expect(document.body.querySelector('.crafting-picker-search')).toBeNull();
    });

    it('shows the chosen option as text when read-only, and Empty when there is none', async () => {
      const item = makeItemWithLeveledOptions();
      await show(item, true);
      expect(fixture.nativeElement.querySelector('.readonly-crafting-option').textContent.trim()).toBe('Empty');

      const chosen = makeItemWithLeveledOptions();
      chosen.crafting[0].selectByParamDescription('Mid Augment');
      await show(chosen, true);
      expect(fixture.nativeElement.querySelector('.readonly-crafting-option').textContent.trim()).toContain('Mid Augment');
      expect(fixture.nativeElement.querySelector('select, .crafting-picker-toggle')).toBeNull();
      // A named augment says what it grants from its underlined name, not an eye beside it.
      expect(fixture.nativeElement.querySelector('.readonly-crafting-option .affix-name-trigger').textContent).toBe('Mid Augment');
      expect(fixture.nativeElement.querySelector('.readonly-crafting-option .fa-eye')).toBeNull();
    });
  });

  describe('owned augments', () => {
    const importTrove = (...names: string[]) => TestBed.inject(UserGearService).importFromTroveCsv(
      ['SubscriptionHash,Character,Location,Tab,Name,Quantity,Binding',
        ...names.map(name => `HASH,Khalarim,Inventory,6,${name},2,None`)].join('\n'),
      new Set(), new Set(names.map(name => name.toLowerCase())));

    afterEach(() => TestBed.inject(UserGearService).clear());

    function showRing(selection: string, readonly: boolean) {
      const item = makeItemWithLeveledOptions();
      item.crafting[0].selectByParamDescription(selection);
      fixture.componentRef.setInput('readonly', readonly);
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.crafting-owned-badge') as HTMLElement | null;
    }

    it('marks a chosen augment the trove has, saying where', () => {
      importTrove('Mid Augment');

      for (const readonly of [false, true]) {
        const badge = showRing('Mid Augment', readonly);
        expect(badge?.textContent?.trim()).toBe('Owned');
        expect(badge?.title).toBe('Khalarim: Inventory (Tab: 6) ×2');
      }
    });

    it('marks nothing when the chosen augment is not in the trove', () => {
      importTrove('Low Augment');

      expect(showRing('Mid Augment', false)).toBeNull();
    });
  });

  describe('rank colours on an equipped item', () => {
    let equipped: EquippedService;

    beforeEach(() => {
      equipped = TestBed.inject(EquippedService);
      equipped.addImportantAffix('Strength');
    });

    function showEquipped(item: Item) {
      equipped.set(item);
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
    }

    it('shows the unique best value as Best', () => {
      equipped.set(makeGear('Weak Belt', 'Belt', 3));
      showEquipped(makeGear('Strong Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('Best');
    });

    it('shows a value tied with another slot as BestTied', () => {
      equipped.set(makeGear('Tied Belt', 'Belt', 5));
      showEquipped(makeGear('Strong Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('BestTied');
    });

    it('shows a value beaten by another slot as Outranked', () => {
      equipped.set(makeGear('Strong Belt', 'Belt', 7));
      showEquipped(makeGear('Weak Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('Outranked');
    });

    it('colours the selected crafting option like the rest of the item', async () => {
      const item = makeItemWithLongCraftingList();
      item.slot = 'Ring1';
      item.crafting[0].options.push(new CraftableOption({ name: 'Diamond of Strength +5', ml: 1, affixes: [{ name: 'Strength', type: 'Enhancement', value: 5 }] }));
      item.crafting[0].selected = item.crafting[0].options[item.crafting[0].options.length - 1];
      showEquipped(item);

      expect(fixture.nativeElement.querySelector('.crafting-picker-toggle-label').classList).toContain('Best');
    });
  });

  // A preview is ranked as if it were equipped in its slot, replacing what is there now.
  describe('rank colours on a previewed item', () => {
    let equipped: EquippedService;

    beforeEach(() => {
      equipped = TestBed.inject(EquippedService);
      equipped.addImportantAffix('Strength');
    });

    function showPreview(item: Item) {
      fixture.componentRef.setInput('item', item);
      fixture.detectChanges();
    }

    function affixRowTooltip(): string {
      return (fixture.nativeElement.querySelector('.row.Outranked, .row.Best, .row.BestTied, .row.BetterThanBest') as HTMLElement).title;
    }

    it('shows a value another slot already provides as BestTied, since equipping it would tie', () => {
      equipped.set(makeGear('Belt', 'Belt', 5));
      showPreview(makeGear('Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('BestTied');
    });

    it('shows an upgrade over the build as BetterThanBest', () => {
      equipped.set(makeGear('Belt', 'Belt', 5));
      showPreview(makeGear('Gloves', 'Gloves', 7));

      expect(affixRowClasses(fixture)).toContain('BetterThanBest');
    });

    it('shows the same value as the item it replaces as Best', () => {
      equipped.set(makeGear('Old Gloves', 'Gloves', 5));
      showPreview(makeGear('New Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('Best');
    });

    it('shows a downgrade of the item it replaces as Outranked, naming what it would lose', () => {
      equipped.set(makeGear('Old Gloves', 'Gloves', 7));
      showPreview(makeGear('New Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('Outranked');
      expect(affixRowTooltip()).toBe('Lower than current +7 from Old Gloves (Gloves)');
    });

    it('shows a value beaten by another slot as Outranked', () => {
      equipped.set(makeGear('Belt', 'Belt', 7));
      showPreview(makeGear('Gloves', 'Gloves', 5));

      expect(affixRowClasses(fixture)).toContain('Outranked');
      expect(affixRowTooltip()).toBe('Overpowered by Belt (Belt)');
    });

    it('replaces only the ring slot the preview is for', () => {
      equipped.set(makeGear('Left Ring', 'Ring1', 5));
      showPreview(makeGear('New Ring', 'Ring2', 5));

      expect(affixRowClasses(fixture)).toContain('BestTied');
    });

    it('ranks crafting options as if chosen in place of the current one', async () => {
      equipped.set(makeGear('Belt', 'Belt', 5));
      const item = makeItemWithLongCraftingList();
      item.slot = 'Ring1';
      const strength = [5, 7].map(value => new CraftableOption({ name: `Diamond of Strength +${value}`, ml: 1, affixes: [{ name: 'Strength', type: 'Enhancement', value }] }));
      item.crafting[0].options.push(...strength);
      item.crafting[0].selected = strength[1];
      showPreview(item);

      (fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      // The selected +7 matches its row. The +5 would tie the belt, but in place of the +7 it would lower
      // the build's Strength, so the picker colours it by that net loss.
      expect(fixture.nativeElement.querySelector('.crafting-picker-toggle-label').classList).toContain('BetterThanBest');
      const tierClass = (label: string) => Array.from(document.body.querySelectorAll('.crafting-picker-tier .crafting-picker-tier-value'))
        .find(element => element.textContent?.trim().startsWith(label))?.classList;
      expect(tierClass('+7')).toContain('BetterThanBest');
      expect(tierClass('+5')).toContain('Outranked');
    });
  });
});

function makeGear(name: string, slot: string, strength: number) {
  const item = new Item(null);
  item.name = name;
  item.slot = slot;
  item.ml = 1;
  item.affixes = [new Affix({ name: 'Strength', type: 'Enhancement', value: strength })];
  item.crafting = [];
  return item;
}

function affixRowClasses(fixture: ComponentFixture<GearDescriptionComponent>): string[] {
  const row = Array.from(fixture.nativeElement.querySelectorAll('.row') as NodeListOf<HTMLElement>)
    .find(element => element.textContent?.includes('Strength') && element.textContent?.includes('Enhancement'));
  expect(row).toBeTruthy();
  return Array.from(row!.classList);
}

/** Picks an option in the item's only crafting row the way a user would: expand its family in the picker, pick the tier. */
async function chooseCraftingOption(fixture: ComponentFixture<GearDescriptionComponent>, familyLabel: string, tierLabel: string) {
  (fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  const family = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))
    .find(button => button.querySelector('.crafting-picker-family-name')?.textContent?.trim() === familyLabel);
  expect(family).toBeTruthy();
  family!.click();
  fixture.detectChanges();

  const tier = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-tier'))
    .find(button => button.querySelector('.crafting-picker-entry-label')?.textContent?.trim() === tierLabel);
  expect(tier).toBeTruthy();
  tier!.click();
  fixture.detectChanges();
}

/** An item with a short list of augments, one below the level range, one inside it and one above it. */
/** Opens the crafting picker in `row`, as a user would. Its menu goes to <body>. */
async function openPicker(fixture: ComponentFixture<GearDescriptionComponent>, row: HTMLElement) {
  (row.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

/** An open picker's entries, each by its option's name (or, where it has none to show, its label). */
function pickerEntries(): Array<{ name: string; button: HTMLButtonElement }> {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family')).map(button => ({
    button,
    name: (button.querySelector('.crafting-picker-entry-aside')?.textContent?.trim()
      || button.querySelector('.crafting-picker-family-name')!.textContent!.trim())
  }));
}

/** The names of the options the crafting picker in `row` offers, in order; closes it again. */
async function pickerOptionNames(fixture: ComponentFixture<GearDescriptionComponent>, row: HTMLElement): Promise<string[]> {
  await openPicker(fixture, row);
  const names = pickerEntries().map(entry => entry.name);
  await openPicker(fixture, row);
  return names;
}

async function choosePickerOption(fixture: ComponentFixture<GearDescriptionComponent>, row: HTMLElement, name: string) {
  await openPicker(fixture, row);
  const entry = pickerEntries().find(candidate => candidate.name === name);
  expect(entry).toBeTruthy();
  entry!.button.click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function makeItemWithLeveledOptions() {
  const options = [
    new CraftableOption({ name: 'Low Augment', ml: 5, affixes: [{ name: 'Charisma', type: 'Enhancement', value: 1 }] }),
    new CraftableOption({ name: 'Mid Augment', ml: 20, affixes: [{ name: 'Charisma', type: 'Enhancement', value: 5 }] }),
    new CraftableOption({ name: 'High Augment', ml: 30, affixes: [{ name: 'Charisma', type: 'Enhancement', value: 9 }] }),
  ];
  const item = new Item(null);
  item.name = 'Test Ring';
  item.slot = 'Ring';
  item.ml = 18;
  item.crafting = [new Craftable('Colorless Augment Slot', options)];
  return item;
}

/** An item with a short list of augments: one from a single pack, one from two, and one with no source. */
function makeItemWithSourcedOptions() {
  const options = [
    new CraftableOption({ name: 'Myth Drannor Augment', ml: 1, quests: ['Book Burning'], affixes: [{ name: 'Charisma', type: 'Enhancement', value: 1 }] }),
    new CraftableOption({ name: 'Two Pack Augment', ml: 1, quests: ['Book Burning', 'Toil and Trouble'], affixes: [{ name: 'Charisma', type: 'Enhancement', value: 2 }] }),
    new CraftableOption({ name: 'Sourceless Augment', ml: 1, affixes: [{ name: 'Charisma', type: 'Enhancement', value: 3 }] }),
  ];
  const item = new Item(null);
  item.name = 'Test Ring';
  item.slot = 'Ring';
  item.ml = 18;
  item.crafting = [new Craftable('Colorless Augment Slot', options)];
  return item;
}

/** An item with one augment slot offering more than a screenful of options, several of them tiers of one augment. */
function makeItemWithLongCraftingList() {
  const options = [
    ...[1, 3, 5, 7, 9, 11].map((value, i) =>
      new CraftableOption({ name: `Diamond of Charisma +${value}`, ml: 1 + i * 4, affixes: [{ name: 'Charisma', type: 'Enhancement', value }] })),
    ...[5, 10, 13, 15].map((value, i) =>
      new CraftableOption({ name: `Diamond of Bluff +${value}`, ml: 4 + i * 4, affixes: [{ name: 'Bluff', type: 'Competence', value }] })),
    ...['Acid', 'Cold', 'Fire', 'Electric', 'Sonic', 'Force', 'Light', 'Negative'].map(element =>
      new CraftableOption({ name: `Diamond of ${element} Absorption`, ml: 10, affixes: [{ name: `${element} Absorption`, type: 'Enhancement', value: 10 }] })),
    new CraftableOption({ name: 'Set Augment: Quickblade', ml: 30, set: 'Quickblade' }),
  ];
  const item = new Item(null);
  item.name = 'Test Ring';
  item.slot = 'Ring';
  item.ml = 30;
  item.crafting = [new Craftable('Colorless Augment Slot', options)];
  return item;
}

function makeLegendaryAlchemicalItem() {
  const tier = (n: number, elementFrom?: string[]) => ({
    name: `Legendary Alchemical Tier ${n}`,
    options: ['Air', 'Earth', 'Fire'].map(element => ({
      name: `${element}: ${['One', 'Two', 'Three'][n - 1]}`, element, elementFrom,
      affixes: [{ name: `${element} Effect ${n}`, type: 'Bool', value: 1 }],
    })),
  });
  return new Item({
    name: 'Legendary Alchemical Longsword', slot: 'Weapon', ml: 29,
    crafting: [tier(1), tier(2), tier(3, ['Legendary Alchemical Tier 1', 'Legendary Alchemical Tier 2'])],
  });
}

function makeItemWithAugmentSlots() {
  const item = new Item(null);
  item.name = 'Essence Crafting Armor';
  item.slot = 'Armor';
  item.ml = 36;
  item.crafting = [
    makeAugmentSlot('Augment Slot 1', ['Colorless Augment Slot', 'Blue Augment Slot', 'Green Augment Slot']),
    makeAugmentSlot('Augment Slot 2', ['Colorless Augment Slot', 'Blue Augment Slot']),
  ];
  return item;
}

function makeAugmentSlot(name: string, systemNames: string[]) {
  const craftable = new Craftable(name, []);
  const optionsByCraftingSystem = new Map<string, CraftableOption[]>();
  for (const systemName of systemNames) {
    optionsByCraftingSystem.set(systemName, [new CraftableOption({ name: systemName + ' Test' })]);
  }
  craftable.setCraftingSystemOptions(optionsByCraftingSystem);
  return craftable;
}
