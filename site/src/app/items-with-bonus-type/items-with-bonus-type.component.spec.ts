import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AffixNameComponent } from '../affix-name/affix-name.component';
import { FormsModule } from '@angular/forms';

import { ItemsWithBonusTypeComponent } from './items-with-bonus-type.component';
import { Item } from '../gear/item';
import { Craftable } from '../gear/craftable';
import { CraftableOption } from '../gear/craftable-option';
import { AppModule } from '../app.module';
import { ItemPreviewComponent } from '../item-preview/item-preview.component';
import { ExternalAffixFormComponent } from '../external-affix-form/external-affix-form.component';
import { ExternalAffixValueComponent } from '../external-affix-value/external-affix-value.component';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';
import { AutofocusDirective } from '../shared/autofocus.directive';
import { FiligreeSetPreviewComponent } from '../filigree-set-preview/filigree-set-preview.component';
import { FiligreeSetDetailsComponent } from '../filigree-set-details/filigree-set-details.component';
import { FiligreeFillMenuComponent } from '../filigree-fill-menu/filigree-fill-menu.component';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import { SlotIconComponent } from '../slot-icon/slot-icon.component';
import { SetBonusSummaryComponent } from '../set-bonus-summary/set-bonus-summary.component';
import { TapTooltipComponent, TapTooltipPanelComponent } from '../tap-tooltip/tap-tooltip.component';
import { ItemBonusService } from '../gear/item-bonus.service';
import { FiltersService } from '../planner/filters.service';
import { ItemBonusSettingsService } from '../planner/item-bonus-settings.service';
import { DrawerEquipService } from '../suggestion-drawer/drawer-equip.service';

describe('ItemsWithBonusTypeComponent', () => {
  let component: ItemsWithBonusTypeComponent;
  let fixture: ComponentFixture<ItemsWithBonusTypeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [
        ItemsWithBonusTypeComponent, ItemPreviewComponent, ExternalAffixFormComponent, ExternalAffixValueComponent,
        FiligreeSetPreviewComponent, FiligreeSetDetailsComponent, FiligreeFillMenuComponent, SetBonusSummaryComponent,
      ],
      imports: [FormsModule, NgbDropdownModule, AutofocusDirective, SlotIconComponent, TapTooltipComponent, TapTooltipPanelComponent, AffixNameComponent]
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ItemsWithBonusTypeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('Mythic Boosts, Reaper bonuses and Curses', () => {
    const item = (name: string, slot: string) => new Item({ name, slot, type: slot, ml: 30, affixes: [], crafting: [], quests: [] });
    const rows = (element: HTMLElement) => Array.from(element.querySelectorAll<HTMLElement>('.item-bonus-matches .item-result-row'));

    function show(affixName: string, bonusType: string) {
      fixture.componentRef.setInput('affixName', affixName);
      fixture.componentRef.setInput('bonusType', bonusType);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('has no such section for a bonus type game data\'s gear carries', () => {
      expect(show('Physical Sheltering', 'Enhancement').querySelector('.item-bonus-matches')).toBeNull();
    });

    it('says where the bonus goes when nothing equipped can carry it', () => {
      const element = show('Physical Sheltering', 'Mythic');

      expect(rows(element)).toEqual([]);
      expect(element.querySelector('.item-bonus-match-empty')!.textContent).toContain('Mythic bonus is set on a piece of gear you have equipped');
    });

    it('lists each equipped item whose slot offers it, with its best option, and sets it from there', () => {
      component.equipped.set(item('Test Helm', 'Helm'));
      component.equipped.set(item('Test Armor', 'Armor'));
      // A belt's Mythic Boost is Power, not PRR.
      component.equipped.set(item('Test Belt', 'Belt'));
      const element = show('Physical Sheltering', 'Mythic');

      expect(component.itemBonusMatches.map(match => [match.slot, match.option.name, match.value])).toEqual([
        ['Armor', 'Mythic +4: PRR/MRR', 4],
        ['Helm', 'Mythic +3: PRR/MRR', 3],
      ]);

      rows(element)[0].querySelector<HTMLButtonElement>('.equip-button')!.click();
      fixture.detectChanges();

      expect(component.equipped.getSlotsSnapshot().get('Armor')?.bonuses.mythic?.name).toBe('Mythic +4: PRR/MRR');
      expect(component.itemBonusMatches.map(match => match.slot)).toEqual(['Helm']);
      expect(component.lockedItemBonusMatches.map(match => match.slot)).toEqual(['Armor']);
    });

    it('lists an item that already carries a bonus of the kind as excluded by equipment, as a filled slot\'s items are', () => {
      component.equipped.set(item('Test Helm', 'Helm'));
      component.equipped.setItemBonus('Helm', 'reaper',
        TestBed.inject(ItemBonusService).find('reaper', 'Helm', 'Reaper Enchantment: Power'));

      const element = show('Physical Sheltering', 'Reaper');

      expect(component.itemBonusMatches).toEqual([]);
      const locked = element.querySelector<HTMLElement>('.item-bonus-locked-matches .item-result-row')!;
      expect(locked.querySelector('.equip-button')).toBeNull();
      expect(locked.querySelector('.exclusion-note')!.textContent).toBe('Has Reaper Enchantment: Power');
    });

    it('follows a change to the equipped gear it didn\'t make, as the back button restoring a build is', () => {
      component.equipped.set(item('Test Helm', 'Helm'));
      show('Physical Sheltering', 'Reaper');
      component.equipped.setItemBonus('Helm', 'reaper',
        TestBed.inject(ItemBonusService).find('reaper', 'Helm', 'Reaper Enchantment: PRR'));
      expect(component.lockedItemBonusMatches.map(match => match.slot)).toEqual(['Helm']);

      component.equipped.setItemBonus('Helm', 'reaper', undefined);
      fixture.detectChanges();

      expect(component.itemBonusMatches.map(match => match.slot)).toEqual(['Helm']);
      expect(component.lockedItemBonusMatches).toEqual([]);
    });
  });

  describe('filigree', () => {
    const weapon = () => new Item({ name: 'Test Longsword', slot: 'Weapon', type: 'Longswords', ml: 30, affixes: [], crafting: [], quests: [] });

    function show(affixName: string, bonusType: string) {
      fixture.componentRef.setInput('affixName', affixName);
      fixture.componentRef.setInput('bonusType', bonusType);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('lists the filigrees giving a Filigree bonus, best first, with a rare copy\'s value', () => {
      const element = show('Physical Sheltering', 'Filigree');

      expect(component.filigreeMatches.length).toBeGreaterThan(10);
      const values = component.filigreeMatches.map(match => match.rareValue);
      expect(values).toEqual([...values].sort((a, b) => b - a));
      // Celerity: Dexterity gives Physical Sheltering only as a rare copy.
      expect(component.filigreeMatches.find(match => match.name === 'Celerity: Dexterity'))
        .toEqual(expect.objectContaining({ value: 0, rareValue: 2 }));
      expect(element.querySelector('.filigree-matches')).not.toBeNull();
    });

    it('marks a filigree or set giving a banned affix, and lists the sets that do last', () => {
      component.equipped.banAffix('Assassinate');
      let element = show('Melee Power', 'Filigree Set');
      const setRows = () => Array.from(element.querySelectorAll<HTMLElement>('.filigree-set-match-row'), row => [
        row.querySelector('.item-preview-link')!.textContent!.trim(), row.querySelector('.banned-badge')?.textContent!.trim() ?? '',
      ]);

      expect(setRows().slice(-2).sort()).toEqual([['The Long Shadow', 'Banned: Assassinate'], ['Treachery', 'Banned: Assassinate']]);
      expect(setRows().slice(0, -2).every(([, badge]) => badge === '')).toBe(true);

      component.equipped.banAffix('Move Silently');
      element = show('Hide', 'Filigree');
      const badges = Array.from(element.querySelectorAll('.filigree-match-row'), row => row.querySelector('.banned-badge')?.textContent!.trim());
      expect(badges).toEqual(['Banned: Move Silently', 'Banned: Move Silently', 'Banned: Move Silently']);
    });

    it("marks nothing in a list about a banned affix, which the player asked to see", () => {
      component.equipped.banAffix('Assassinate');
      const element = show('Assassinate', 'Filigree Set');

      expect(element.querySelectorAll('.filigree-set-match-row').length).toBeGreaterThan(0);
      expect(element.querySelector('.filigree-matches .banned-badge')).toBeNull();
    });

    it('lists the filigree sets giving a Filigree Set bonus', () => {
      show('Strength', 'Filigree Set');

      expect(component.filigreeSetMatches).toContainEqual({ set: 'Ultimate Fury', threshold: 2, value: 5 });
    });

    it('opens a filigree set beside the drawer, stepping through the listed sets', () => {
      const element = show('Melee Power', 'Filigree Set');
      const sets = component.filigreeSetMatches.map(match => match.set);
      expect(sets.length).toBeGreaterThan(2);
      const panel = () => element.querySelector<HTMLElement>('.filigree-set-preview');
      const title = () => panel()!.querySelector('h3')!.textContent!.trim();

      element.querySelectorAll<HTMLButtonElement>('.filigree-set-match-row .item-preview-link')[1].click();
      fixture.detectChanges();
      expect(title()).toBe(sets[1]);
      expect(element.querySelector('.filigree-set-match-row.selected-preview-row')!.textContent).toContain(sets[1]);

      panel()!.querySelector<HTMLButtonElement>('[aria-label="Next set"]')!.click();
      fixture.detectChanges();
      expect(title()).toBe(sets[2]);
      panel()!.querySelector<HTMLButtonElement>('[aria-label="Previous set"]')!.click();
      panel()!.querySelector<HTMLButtonElement>('[aria-label="Previous set"]')!.click();
      fixture.detectChanges();
      expect(title()).toBe(sets[0]);
      expect(panel()!.querySelector<HTMLButtonElement>('[aria-label="Previous set"]')!.disabled).toBe(true);

      panel()!.querySelector<HTMLButtonElement>('[aria-label="Close set preview"]')!.click();
      fixture.detectChanges();
      expect(panel()).toBeNull();
    });

    it('opens a listed filigree\'s set beside the drawer, marking the filigree among its pieces', () => {
      const element = show('Dexterity', 'Filigree');
      const row = Array.from<HTMLElement>(element.querySelectorAll('.filigree-match-row'))
        .find(candidate => candidate.textContent!.includes('Celerity: Dexterity'))!;

      row.querySelector<HTMLButtonElement>('.item-preview-link')!.click();
      fixture.detectChanges();

      const panel = element.querySelector<HTMLElement>('.filigree-set-preview')!;
      expect(panel.querySelector('h3')!.textContent!.trim()).toBe('Celerity');
      expect(panel.querySelector('.highlighted-piece .filigree-set-piece-name')!.textContent).toContain('Dexterity');
      expect(row.classList.contains('selected-preview-row')).toBe(true);
      // Next goes on to the set of another listed filigree.
      expect(panel.querySelector<HTMLButtonElement>('[aria-label="Next set"]')!.disabled
        && panel.querySelector<HTMLButtonElement>('[aria-label="Previous set"]')!.disabled).toBe(false);
    });

    it('opens both sets of a raid filigree, marking only its own row, and steps a filigree at a time', () => {
      const element = show('Intelligence', 'Filigree');
      const RAID = 'Eye of the Beholder/The Inevitable Grave: Intelligence';
      const rowOf = (name: string) => Array.from<HTMLElement>(element.querySelectorAll('.filigree-match-row'))
        .find(candidate => candidate.querySelector('.item-preview-link')!.textContent!.trim() === name)!;

      rowOf(RAID).querySelector<HTMLButtonElement>('.item-preview-link')!.click();
      fixture.detectChanges();

      const panel = element.querySelector<HTMLElement>('.filigree-set-preview')!;
      expect(panel.querySelector('h3')!.textContent!.trim()).toBe('Eye of the Beholder / The Inevitable Grave');
      // Its set-mate in Eye of the Beholder isn't the one previewed.
      expect(Array.from(element.querySelectorAll('.filigree-match-row.selected-preview-row'))).toEqual([rowOf(RAID)]);

      const index = component.filigreeMatches.findIndex(match => match.name === RAID);
      panel.querySelector<HTMLButtonElement>('[aria-label="Next set"]')!.click();
      fixture.detectChanges();
      expect(Array.from(element.querySelectorAll('.filigree-match-row.selected-preview-row')))
        .toEqual([rowOf(component.filigreeMatches[index + 1].name)]);
    });

    it('shows one side window at a time: a set or an item', () => {
      const element = show('Melee Power', 'Filigree Set');
      element.querySelector<HTMLButtonElement>('.filigree-set-match-row .item-preview-link')!.click();
      fixture.detectChanges();
      expect(element.querySelector('.filigree-set-preview')).not.toBeNull();

      // Checked on the state alone: this spec doesn't declare what the item preview renders.
      component.showItemPreview(weapon(), [weapon()], 0);
      expect(component.filigreeSetPreview.current).toBeNull();
      expect(component.preview.item).not.toBeNull();

      component.showFiligreeSet(0);
      expect(component.preview.item).toBeNull();
    });

    it('shows no filigree for a gear bonus type', () => {
      const element = show('Strength', 'Enhancement');

      expect(component.filigreeMatches).toEqual([]);
      expect(element.querySelector('.filigree-matches')).toBeNull();
    });

    it("lists a filigree whose effect is an ordinary type with that type's items, after sets and before items", () => {
      // Snowpeak's Gifts' Movement Speed is the usual Enhancement bonus.
      const element = show('Speed', 'Enhancement');

      expect(component.filigreeMatches.map(match => match.name)).toEqual(["Snowpeak's Gifts: Movement Speed"]);
      const section = element.querySelector<HTMLElement>('.filigree-matches')!;
      // The note that filigree bonuses add up is only true of the filigree types.
      expect(section.querySelector('.drawer-note')).toBeNull();
      const titles = Array.from(element.querySelectorAll('.drawer-section-title'), title => title.textContent!.trim());
      expect(titles.findIndex(title => title.startsWith('Filigree'))).toBe(titles.length - 2);
      expect(titles[titles.length - 1]).toContain('Items');
    });

    it('slots a filigree into the first empty open slot, and takes it out again', () => {
      component.equipped.set(weapon());
      component.filigree.set('weapon', 0, { name: 'Celerity: Reflex', rare: false });
      const element = show('Dexterity', 'Filigree');
      const row = Array.from<HTMLElement>(element.querySelectorAll('.filigree-match-row'))
        .find(candidate => candidate.textContent!.includes('Celerity: Dexterity'))!;
      const [weaponButton, artifactButton] = Array.from(row.querySelectorAll<HTMLButtonElement>('.equip-button'));

      expect(artifactButton.disabled).toBe(true);
      expect(artifactButton.title).toBe('Equip a minor artifact first');
      weaponButton.click();
      fixture.detectChanges();

      expect(component.filigree.getLoadout().weapon[1]).toEqual({ name: 'Celerity: Dexterity', rare: false });
      expect(weaponButton.getAttribute('aria-pressed')).toBe('true');
      expect(weaponButton.title).toBe('Take it out of the weapon');

      weaponButton.click();
      fixture.detectChanges();

      expect(component.filigree.getLoadout().weapon).toEqual([{ name: 'Celerity: Reflex', rare: false }]);
    });
  });

  it('splits sets into reachable and out-of-reach by piece threshold', () => {
    component.affixName = 'Kinetic Lore';
    component.bonusType = 'Artifact';
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([
      ['Reachable Set', 2, 5],
      ['Out Of Reach Set', 3, 6],
    ] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set(['Cloak', 'Boots']));
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map());
    vi.spyOn((component as any).availability, 'isSetReachable').mockImplementation((setName: any) => setName === 'Reachable Set');

    (component as any).refreshMatches();

    expect(component.sets.map(entry => entry[0])).toEqual(['Reachable Set']);
    expect(component.unreachableSets.map(entry => entry[0])).toEqual(['Out Of Reach Set']);
  });

  it('lists items for an already-filled slot apart from the ones that could be equipped', () => {
    const makeItem = (name: string, slot: string) => new Item({
      name, slot, type: 'Test', ml: 1, affixes: [{ name: 'Kinetic Lore', type: 'Artifact', value: 5 }],
      sets: [], url: '/page/' + name.replace(/ /g, '_'), crafting: [], quests: [], artifact: false,
    });
    const worn = makeItem('Worn Boots', 'Boots');
    const otherBoots = makeItem('Other Boots', 'Boots');
    const gloves = makeItem('Some Gloves', 'Gloves');
    component.affixName = 'Kinetic Lore';
    component.bonusType = 'Artifact';
    component.equipped.set(worn);
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([otherBoots, gloves]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);

    fixture.detectChanges();
    (component as any).refreshMatches();
    fixture.detectChanges();

    expect(component.matches.map(item => item.name)).toEqual(['Some Gloves']);
    expect(component.lockedMatches.map(item => item.name)).toEqual(['Other Boots']);
    expect(fixture.nativeElement.textContent).toContain('Excluded by equipment');
  });

  it('lists a Minor Artifact under the equipment exclusions once another one is worn', () => {
    const makeArtifact = (name: string, slot: string) => new Item({
      name, slot, type: 'Test', ml: 30, affixes: [{ name: 'Kinetic Lore', type: 'Artifact', value: 5 }],
      sets: [], url: '/page/' + name.replace(/ /g, '_'), crafting: [], quests: [], artifact: true,
    });
    const boots = makeArtifact('Artifact Boots', 'Boots');
    component.affixName = 'Kinetic Lore';
    component.bonusType = 'Artifact';
    component.equipped.set(makeArtifact('Artifact Ring', 'Ring1'));
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([boots]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);

    fixture.detectChanges();
    (component as any).refreshMatches();
    fixture.detectChanges();

    expect(component.matches).toEqual([]);
    expect(component.lockedMatches.map(item => item.name)).toEqual(['Artifact Boots']);
    expect(fixture.nativeElement.textContent).toContain('Only one Minor Artifact');
  });

  describe('drawer header and non-gear panel', () => {
    function open(affixName: string, bonusType: string) {
      component.affixName = affixName;
      component.bonusType = bonusType;
      vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
      vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
      vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);
      fixture.detectChanges();
      (component as any).refreshMatches();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('titles an ordinary affix with its bonus type and offers non-gear sources', () => {
      const el = open('Kinetic Lore', 'Artifact');

      expect(el.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Kinetic Lore: Artifact');
      expect(el.querySelector('.external-affix-panel')).not.toBeNull();
    });

    // The eye used to sit inside the collapse button: a tap collapsed the section, and the
    // [title] it relied on never shows on touch.
    it('shows what Non-gear is from its eye without collapsing the section, and still collapses from the rest of the bar', () => {
      const el = open('Kinetic Lore', 'Artifact');
      const panel = el.querySelector<HTMLElement>('.external-affix-panel')!;
      const toggle = panel.querySelector<HTMLButtonElement>('.drawer-section-toggle')!;
      const eye = panel.querySelector<HTMLButtonElement>('.drawer-section-title .tap-tooltip-trigger')!;
      expect(toggle.contains(eye)).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');

      eye.click();
      fixture.detectChanges();
      const bubble = panel.querySelector<HTMLElement>('.tap-tooltip-bubble')!;
      expect(bubble.textContent).toContain('non-gear source');
      expect(panel.querySelector('.drawer-section-title .tap-tooltip-bubble')).toBeNull();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');

      toggle.click();
      fixture.detectChanges();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(panel.querySelector('.tap-tooltip-bubble')).toBeNull();
    });

    it('titles a count affix by name alone and offers no non-gear sources', () => {
      const el = open('Max Filigree Slots', 'Untyped');

      expect(el.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Max Filigree Slots');
      expect(el.querySelector('.external-affix-panel')).toBeNull();
    });

    describe('non-gear form', () => {
      function buttonNamed(el: HTMLElement, text: string) {
        return Array.from(el.querySelectorAll<HTMLButtonElement>('.external-affix-form button'))
          .find(button => button.textContent!.trim() === text)!;
      }

      async function type(input: HTMLInputElement, text: string) {
        input.value = text;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      }

      async function check(input: HTMLInputElement) {
        input.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      }

      it('needs a source and a value before Add is enabled', async () => {
        const el = open('Kinetic Lore', 'Artifact');
        expect(buttonNamed(el, 'Add').disabled).toBe(true);

        await type(el.querySelector('.external-affix-label-input')!, 'Trance');
        expect(buttonNamed(el, 'Add').disabled).toBe(true);

        await type(el.querySelector('.external-affix-value-input')!, '5');
        expect(buttonNamed(el, 'Add').disabled).toBe(false);
      });

      it('adds the value under the trimmed source, then lists it in place of the form', async () => {
        const el = open('Kinetic Lore', 'Artifact');
        await type(el.querySelector('.external-affix-label-input')!, '  Trance ');
        await type(el.querySelector('.external-affix-value-input')!, '5');

        buttonNamed(el, 'Add').click();
        fixture.detectChanges();

        expect(component.equipped.getExternalAffixesForType('Kinetic Lore', 'Artifact'))
          .toEqual([expect.objectContaining({ kind: 'value', value: 5, label: 'Trance' })]);
        expect(el.querySelector('.external-affix-form')).toBeNull();
        expect(el.querySelector('.external-affix-entry-row')?.textContent).toContain('+5 Artifact (Trance)');
      });

      it('offers a Covered checkbox instead of a value for a checklist type', async () => {
        const el = open('Feather Falling', 'Bool');
        expect(el.querySelector('.external-affix-value-input')).toBeNull();

        await type(el.querySelector('.external-affix-label-input')!, 'Ring');
        expect(buttonNamed(el, 'Add').disabled).toBe(true);

        await check(el.querySelector('.external-affix-checkbox-label input')!);
        buttonNamed(el, 'Add').click();

        expect(component.equipped.getExternalAffixesForType('Feather Falling', 'Bool'))
          .toEqual([expect.objectContaining({ kind: 'value', value: 1, label: 'Ring' })]);
      });

      it('ignores the type without a source, labelling it Ignored', () => {
        const el = open('Kinetic Lore', 'Artifact');

        buttonNamed(el, 'Ignore').click();
        fixture.detectChanges();

        expect(component.equipped.getExternalAffixesForType('Kinetic Lore', 'Artifact'))
          .toEqual([expect.objectContaining({ kind: 'ignored', label: 'Ignored' })]);
      });

      it('cannot ignore once a value has been started', async () => {
        const el = open('Kinetic Lore', 'Artifact');
        await type(el.querySelector('.external-affix-value-input')!, '5');

        expect(buttonNamed(el, 'Ignore').disabled).toBe(true);
      });
    });
  });

  describe('with Curses switched on', () => {
    afterEach(() => TestBed.inject(ItemBonusSettingsService).setEnabled('curse', false));

    // ML 32: Constitution +14 is on its curve, which reaches +15 at ML 34.
    function bandolier() {
      fixture.componentRef.setInput('affixName', 'Constitution');
      fixture.componentRef.setInput('bonusType', 'Enhancement');
      fixture.detectChanges();
      return [...component.matches, ...component.lockedMatches, ...component.hiddenMatches]
        .find(item => item.name === 'Legendary Bladesworn Bandolier')!;
    }

    it('values an item as a Major Masterworks curse would raise it, naming the curse as the source', () => {
      expect(component.findMatchingValue(bandolier())).toEqual(['', 14]);

      TestBed.inject(ItemBonusSettingsService).setEnabled('curse', true);
      fixture.componentRef.setInput('affixName', 'Strength');
      fixture.detectChanges();
      expect(component.findMatchingValue(bandolier())).toEqual([' (Curse of Major Masterworks)', 15]);
    });

    it('equips the item with the curse chosen', () => {
      TestBed.inject(ItemBonusSettingsService).setEnabled('curse', true);
      const belt = bandolier();
      const equip = vi.spyOn(TestBed.inject(DrawerEquipService), 'equip').mockReturnValue(undefined as never);

      component.equipItem(belt);

      const equipped = equip.mock.calls[0][0] as Item;
      expect(equipped.bonuses.curse?.name).toBe('Curse of Major Masterworks');
      expect(equipped.getActiveAffixes().find(affix => affix.name === 'Constitution')!.value).toBe(15);
      expect(belt.bonuses.curse).toBeUndefined();
    });
  });

  it('offers the items the level filter hides behind a button, valued at any crafting ML', () => {
    TestBed.inject(FiltersService).setLevelRange(1, 10);
    fixture.componentRef.setInput('affixName', 'Strength');
    fixture.componentRef.setInput('bonusType', 'Enhancement');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const shownBefore = element.querySelectorAll('.item-result-row').length;

    expect(component.hiddenMatches.length).toBeGreaterThan(0);
    const unfiltered = component.gearDB.findGearWithAffixAndType('Strength', 'Enhancement', { ignoreFilters: true });
    const listed = new Set([...component.matches, ...component.lockedMatches, ...component.hiddenMatches]
      .map(item => item.name + '|' + item.slot));
    expect(component.equipped.getCompatibleGear(unfiltered).filter(item => !listed.has(item.name + '|' + item.slot))).toEqual([]);
    const reveal = element.querySelector<HTMLButtonElement>('.show-hidden-by-filters')!;
    expect(reveal.textContent).toContain(`Show ${component.hiddenMatches.length} items hidden by your filters`);

    reveal.click();
    fixture.detectChanges();

    expect(element.textContent).toContain('Hidden by your filters');
    expect(element.querySelectorAll('.item-result-row').length).toBeGreaterThan(shownBefore);
    // Each one has the value it'd have with the filters off - none come up empty.
    expect(component.hiddenMatches.every(item => component.findMatchingValue(item)[1] !== '')).toBe(true);
  });

  describe('with a banned affix', () => {
    const CROWNBLADE = 'Legendary Cloak of the Crownblade';
    const listed = () => [...component.matches, ...component.lockedMatches].map(item => item.name);
    const open = (affixName: string, bonusType: string) => {
      fixture.componentRef.setInput('affixName', affixName);
      fixture.componentRef.setInput('bonusType', bonusType);
      fixture.detectChanges();
    };

    it('holds back an item with it when the list is about another affix, marked and still findable', () => {
      // The Crownblade cloak gives Natural Armor Class along with its Incite.
      component.equipped.banAffix('Incite');
      open('Armor Class', 'Natural');
      const element = fixture.nativeElement as HTMLElement;

      expect(listed()).not.toContain(CROWNBLADE);
      expect(component.hiddenMatches.map(item => item.name)).toContain(CROWNBLADE);
      const reveal = element.querySelector<HTMLButtonElement>('.show-hidden-by-filters')!;
      expect(reveal.textContent).toContain('hidden by your bans');
      reveal.click();
      fixture.detectChanges();

      const row = Array.from(element.querySelectorAll<HTMLElement>('.item-result-row')).find(r => r.textContent!.includes(CROWNBLADE))!;
      expect(row.querySelector('.banned-badge')?.textContent?.trim()).toBe('Banned: Incite');
    });

    it('lists everything when the list is about the banned affix itself', () => {
      component.equipped.banAffix('Incite');
      open('Incite', 'Enhancement');

      expect(listed()).toContain(CROWNBLADE);
      expect(component.hiddenMatches).toEqual([]);
    });

    it('offers no augment with it', () => {
      // The Threat Decrease gem gives every Diversion at once.
      const gem = 'Solar Gem of Threat Decrease (Legendary)';
      open('Diversion', 'Artifact');
      expect([...component.stringToOption.values()].some(option => option.name === gem)).toBe(true);

      component.equipped.banAffix('Mystic Diversion');
      open('Distant Diversion', 'Artifact');
      expect([...component.stringToOption.values()].some(option => option.name === gem)).toBe(false);
    });
  });

  it('offers no hidden items when the filters hide nothing', () => {
    fixture.componentRef.setInput('affixName', 'Strength');
    fixture.componentRef.setInput('bonusType', 'Enhancement');
    fixture.detectChanges();

    expect(component.hiddenMatches).toEqual([]);
    expect(fixture.nativeElement.querySelector('.show-hidden-by-filters')).toBeNull();
  });

  it('reports how many pieces of a set are already equipped', () => {
    component.affixName = 'Kinetic Lore';
    component.bonusType = 'Artifact';
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([['Owned Set', 3, 6]] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set(['Cloak', 'Boots', 'Gloves']));
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map([['Owned Set', 2]]));
    vi.spyOn((component as any).availability, 'isSetReachable').mockReturnValue(true);

    (component as any).refreshMatches();

    expect(component.equippedPiecesForSet('Owned Set')).toBe(2);
    expect(component.equippedPiecesForSet('Some Other Set')).toBe(0);
  });

  it('offers free non-augment crafting tiers on equipped items', () => {
    component.affixName = 'Disable Device';
    component.bonusType = 'Insight';

    const filledTier = new Craftable('T1 (Equipment)', [
      new CraftableOption({ affixes: [{ name: 'Disable Device', type: 'Competence', value: 22 }] }),
    ]);
    filledTier.selected = filledTier.options[1];
    const openTier = new Craftable('T2 (Equipment)', [
      new CraftableOption({ affixes: [{ name: 'Disable Device', type: 'Insight', value: 7 }] }),
    ]);

    const necklace = new Item(null);
    necklace.name = 'Legendary Green Steel Necklace';
    necklace.slot = 'Neck';
    necklace.crafting = [filledTier, openTier];

    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set());
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map());
    vi.spyOn(component.equipped, 'getSlotsSnapshot').mockReturnValue(new Map([['Neck', necklace]]));

    (component as any).refreshMatches();

    const keys = Array.from(component.craftIntoEquippedGear.keys());
    expect(keys.length).toBe(1);
    const gearMap = component.craftIntoEquippedGear.get(keys[0])!;
    const [equippedItem] = Array.from(gearMap.keys());
    expect(equippedItem.name).toBe('Legendary Green Steel Necklace');
    expect(gearMap.get(equippedItem)!.map(c => c.name)).toEqual(['T2 (Equipment)']);
    expect(component.craftOptionMatchValue(keys[0])).toBe(7);
  });

  it('says when the item list is cut short, and shows the rest on request', () => {
    component.affixName = 'Disable Device';
    component.bonusType = 'Insight';
    const items = Array.from({ length: 130 }, (_, index) => new Item({
      name: `Ring ${index}`, slot: 'Ring1', type: 'Ring', ml: 30, quests: [], crafting: [],
      affixes: [{ name: 'Disable Device', type: 'Insight', value: 7 }]
    }));

    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue(items);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue(items);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set(['Ring1']));
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map());
    vi.spyOn(component.equipped, 'getSlotsSnapshot').mockReturnValue(new Map());

    (component as any).refreshMatches();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const rows = () => element.querySelectorAll('.item-result-row').length;
    const more = element.querySelector<HTMLButtonElement>('.item-rows-more');
    expect(rows()).toBe(50);
    expect(more?.textContent).toContain('Showing 50 of 130');

    more!.click();
    fixture.detectChanges();

    expect(rows()).toBe(130);
    expect(element.querySelector('.item-rows-more')).toBeNull();
  });

  it('gives every craft row its own slot choice and a working Equip', () => {
    component.affixName = 'Disable Device';
    component.bonusType = 'Insight';

    const tier = (name: string, value: number) => new Craftable(name, [
      new CraftableOption({ affixes: [{ name: 'Disable Device', type: 'Insight', value }] }),
    ]);
    const necklace = new Item(null);
    necklace.name = 'Legendary Green Steel Necklace';
    necklace.slot = 'Neck';
    necklace.crafting = [tier('T1 (Equipment)', 5), tier('T2 (Equipment)', 7)];

    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set());
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map());
    vi.spyOn(component.equipped, 'getSlotsSnapshot').mockReturnValue(new Map([['Neck', necklace]]));

    (component as any).refreshMatches();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const selects = Array.from(element.querySelectorAll<HTMLSelectElement>('.augment-slot-select'));
    const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>('.slot-equip'));
    expect(selects.length).toBe(2);
    expect(selects.map(select => select.selectedOptions[0]?.textContent?.trim()).sort()).toEqual([
      'Neck: T1 (Equipment)',
      'Neck: T2 (Equipment)',
    ]);
    expect(buttons.map(button => button.disabled)).toEqual([false, false]);
  });

  it('offers crafting tiers up to the maximum level, however far below the minimum', () => {
    component.affixName = 'Disable Device';
    component.bonusType = 'Insight';

    const openTier = new Craftable('T2 (Equipment)', [
      new CraftableOption({ ml: 5, affixes: [{ name: 'Disable Device', type: 'Insight', value: 7 }] }),
      new CraftableOption({ ml: 30, affixes: [{ name: 'Disable Device', type: 'Insight', value: 9 }] }),
    ]);
    const necklace = new Item(null);
    necklace.name = 'Legendary Green Steel Necklace';
    necklace.slot = 'Neck';
    necklace.crafting = [openTier];

    vi.spyOn(component.gearDB, 'getMaxLevelFilter').mockReturnValue(20);
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([] as any);
    vi.spyOn(component.equipped, 'getCompatibleGear').mockReturnValue([]);
    vi.spyOn(component.equipped, 'getUnlockedSlots').mockReturnValue(new Set());
    vi.spyOn(component.equipped, 'getActiveSets').mockReturnValue(new Map());
    vi.spyOn(component.equipped, 'getSlotsSnapshot').mockReturnValue(new Map([['Neck', necklace]]));

    (component as any).refreshMatches();

    const keys = Array.from(component.craftIntoEquippedGear.keys());
    expect(keys.map(key => component.craftOptionMatchValue(key))).toEqual([7]);
  });
});

// Drives the item-preview carousel through the rendered DOM, so these tests
// pin behaviour independent of how the preview is implemented.
describe('ItemsWithBonusTypeComponent item preview', () => {
  let component: ItemsWithBonusTypeComponent;
  let fixture: ComponentFixture<ItemsWithBonusTypeComponent>;
  let el: HTMLElement;

  function makeItem(name: string, slot: string, value: number): Item {
    return new Item({
      name,
      slot,
      type: 'Test',
      ml: 1,
      affixes: [{ name: 'Kinetic Lore', type: 'Artifact', value }],
      sets: [],
      url: '/page/' + name.replace(/ /g, '_'),
      crafting: [],
      quests: [],
      artifact: false,
    });
  }

  function render(items: Item[]) {
    component.affixName = 'Kinetic Lore';
    component.bonusType = 'Artifact';
    vi.spyOn(component.gearDB, 'findGearWithAffixAndType').mockReturnValue(items);
    vi.spyOn(component.gearDB, 'findAugmentsWithAffixAndType').mockReturnValue([]);
    vi.spyOn(component.gearDB, 'findSetsWithAffixAndType').mockReturnValue([]);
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
    fixture = TestBed.createComponent(ItemsWithBonusTypeComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
  });

  it('opens on the clicked row and highlights it', () => {
    render([makeItem('Alpha', 'Neck', 3), makeItem('Beta', 'Belt', 2), makeItem('Gamma', 'Boots', 1)]);
    expect(panel()).toBeNull();

    click(rowLinks()[1]);

    expect(panelTitle()).toBe('Beta');
    expect(selectedRows().length).toBe(1);
    expect(selectedRows()[0].textContent).toContain('Beta');
  });

  it('steps through the rendered list and clamps at both ends', () => {
    render([makeItem('Alpha', 'Neck', 3), makeItem('Beta', 'Belt', 2), makeItem('Gamma', 'Boots', 1)]);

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

  it('only carries the carousel across the 50 rows it renders', () => {
    const items = Array.from({ length: 51 }, (_, i) => makeItem('Item ' + (51 - i), 'Neck', 51 - i));
    render(items);
    expect(rowLinks().length).toBe(50);

    click(rowLinks()[49]);

    expect(panelTitle()).toBe('Item 2');
    expect(button('Next item').disabled).toBe(true);
  });

  it('equips the previewed item and closes the drawer', () => {
    render([makeItem('Alpha', 'Neck', 3), makeItem('Beta', 'Belt', 2)]);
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
    render([makeItem('Alpha', 'Neck', 3)]);
    const set = vi.spyOn(component.equipped, 'set').mockReturnValue(undefined);

    click(rowLinks()[0]);
    click(button('Close item preview'));

    expect(panel()).toBeNull();
    expect(selectedRows().length).toBe(0);
    expect(set).not.toHaveBeenCalled();
  });
});
