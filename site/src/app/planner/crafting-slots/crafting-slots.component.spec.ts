import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';

import { CraftingOptionPickerComponent } from '../../crafting-option-picker/crafting-option-picker.component';
import { CraftingSlotControlComponent } from '../../crafting-slot-control/crafting-slot-control.component';
import { Craftable } from '../../gear/craftable';
import { CraftableOption } from '../../gear/craftable-option';
import { Item } from '../../gear/item';
import { MAX_FILIGREE_SLOTS_AFFIX } from '../../affixes/filigree-affix';
import { UserItemLocationTooltipPipe } from '../../shared/user-item-location-tooltip.pipe';
import { TapTooltipComponent, TapTooltipPanelComponent } from '../../tap-tooltip/tap-tooltip.component';
import { AffixNameComponent } from '../../affix-name/affix-name.component';
import { AffixDetailsComponent } from '../../affix-details/affix-details.component';
import { SlotIconComponent } from '../../slot-icon/slot-icon.component';
import { FiligreeSlotsComponent } from '../../filigree-slots/filigree-slots.component';
import { GearDbService } from '../../gear/gear-db.service';
import { SuggestionDrawerService } from '../../suggestion-drawer/suggestion-drawer.service';
import { EquippedService } from '../equipped.service';
import { FiligreeLoadoutService } from '../filigree-loadout.service';
import { FiltersService } from '../filters.service';
import { CraftingSlotsComponent } from './crafting-slots.component';

describe('CraftingSlotsComponent', () => {
  let fixture: ComponentFixture<CraftingSlotsComponent>;
  let equipped: EquippedService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [
        CraftingSlotsComponent, CraftingSlotControlComponent, CraftingOptionPickerComponent, FiligreeSlotsComponent,
        UserItemLocationTooltipPipe
      ],
      imports: [FormsModule, NgbModule, SlotIconComponent, TapTooltipComponent, TapTooltipPanelComponent, AffixNameComponent, AffixDetailsComponent]
    }).compileComponents();
    equipped = TestBed.inject(EquippedService);
  });

  async function render() {
    fixture = TestBed.createComponent(CraftingSlotsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) => Array.from(el().querySelectorAll(selector)).map(node => node.textContent!.trim().replace(/\s+/g, ' '));
  const chips = () => Array.from(el().querySelectorAll('.crafting-summary-chip')).map(chip => chip.getAttribute('aria-label'));
  const group = (name: string) => Array.from(el().querySelectorAll<HTMLElement>('.crafting-group'))
    .find(section => section.querySelector('.crafting-group-name')!.textContent!.trim() === name)!;

  it('says there is nothing to show when no equipped gear has crafting slots', async () => {
    await render();

    expect(el().querySelector('.crafting-slots-none')).toBeTruthy();
    expect(el().querySelector('.crafting-group')).toBeNull();
  });

  it('groups the slots by type, naming the gear slot and item each is on, and counts the colours', async () => {
    equipped.set(item('Helm', 'Sunny Helm', 'Sun Augment Slot', 'Blue Augment Slot'));
    equipped.set(item('Belt', 'Sunny Belt', 'Sun Augment Slot'));
    await render();

    expect(chips()).toEqual(['Sun: 2 empty', 'Blue: 1 empty']);
    expect(text('.crafting-group-name')).toEqual(['Sun Augment Slot', 'Blue Augment Slot']);
    // Each row's gear is an icon, named on hover.
    const sunRows = Array.from(group('Sun Augment Slot').querySelectorAll<HTMLElement>('.crafting-slot-row .tap-tooltip-trigger'))
      .map(trigger => trigger.title);
    expect(sunRows).toEqual(['Helm: Sunny Helm', 'Belt: Sunny Belt']);
    expect(group('Sun Augment Slot').querySelector('.crafting-slot-row app-slot-icon svg')).toBeTruthy();
    // The group header names the slot, so the rows don't repeat it.
    expect(group('Sun Augment Slot').querySelector('.crafting-slot-row')!.textContent).not.toContain('Sun Augment Slot');
  });

  it('equips the item with an option chosen in a row, and counts the slot as filled', async () => {
    equipped.set(item('Helm', 'Sunny Helm', 'Sun Augment Slot'));
    equipped.set(item('Belt', 'Sunny Belt', 'Sun Augment Slot'));
    await render();

    const row = group('Sun Augment Slot').querySelectorAll<HTMLElement>('.crafting-slot-row')[1];
    (row.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))
      .find(entry => entry.textContent!.includes('Sun Augment Slot Gem'))!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(equipped.getSlotsSnapshot().get('Belt')!.getCraftingByName('Sun Augment Slot')!.selected.name).toBe('Sun Augment Slot Gem');
    expect(chips()).toEqual(['Sun: 1 empty']);
    expect(Array.from(group('Sun Augment Slot').querySelectorAll('.crafting-slot-row'))
      .map(row => row.classList.contains('is-empty'))).toEqual([true, false]);
  });

  it('colours the chosen option by how it ranks, as the gear cards do', async () => {
    equipped.addImportantAffix('Strength');
    const helm = item('Helm', 'Sunny Helm', 'Sun Augment Slot');
    helm.crafting[0].selected = helm.crafting[0].options[1];
    equipped.set(helm);
    await render();

    const label = el().querySelector<HTMLElement>('.crafting-slot-row .crafting-picker-toggle-label')!;
    // The colour itself is a global style, scoped in styles.css to the views that show rank colours.
    expect(label.classList).toContain('Best');
  });

  it('shows only the empty slots when asked, leaving out groups with none', async () => {
    const helm = item('Helm', 'Sunny Helm', 'Sun Augment Slot', 'Blue Augment Slot');
    helm.getCraftingByName('Blue Augment Slot')!.selected = helm.getCraftingByName('Blue Augment Slot')!.options[1];
    equipped.set(helm);
    equipped.set(item('Belt', 'Sunny Belt', 'Sun Augment Slot'));
    await render();

    (el().querySelector('.crafting-only-empty') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(text('.crafting-group-name')).toEqual(['Sun Augment Slot']);
    expect(el().querySelectorAll('.crafting-slot-row')).toHaveLength(2);
  });

  it('collapses and expands a group from its header', async () => {
    equipped.set(item('Helm', 'Sunny Helm', 'Sun Augment Slot'));
    await render();
    const header = el().querySelector<HTMLButtonElement>('.crafting-group-header')!;

    header.click();
    fixture.detectChanges();
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(el().querySelector('.crafting-slot-row')).toBeNull();

    header.click();
    fixture.detectChanges();
    expect(el().querySelector('.crafting-slot-row')).toBeTruthy();
  });

  describe('swapping augments', () => {
    const row = (groupName: string, index = 0) => group(groupName).querySelectorAll<HTMLElement>('.crafting-slot-row')[index];
    const chosen = (gearSlot: string, system: string) =>
      equipped.getSlotsSnapshot().get(gearSlot)!.getCraftingByName(system)!.selected.getParamDescription();
    const status = () => el().querySelector('.crafting-swap-status')!.textContent!.trim().replace(/\s+/g, ' ');
    const click = (button: Element | null) => {
      (button as HTMLButtonElement).click();
      fixture.detectChanges();
    };

    function equipWith(gearSlot: string, name: string, choices: Record<string, string>): void {
      const result = item(gearSlot, name, ...Object.keys(choices));
      for (const [system, choice] of Object.entries(choices)) {
        const craft = result.getCraftingByName(system)!;
        craft.selected = craft.options.find(option => option.name === choice) ?? craft.options[0];
      }
      equipped.set(result);
    }

    beforeEach(() => {
      equipWith('Helm', 'Helm', { 'Blue Augment Slot': 'Blue Augment Slot Gem' });
      equipWith('Belt', 'Belt', { 'Purple Augment Slot': 'Blue Augment Slot Stone', 'Red Augment Slot': 'Red Augment Slot Gem' });
      equipWith('Boots', 'Boots', { 'Blue Augment Slot': '' });
    });

    it('offers only the slots that take the picked augment', async () => {
      await render();

      click(row('Blue Augment Slot').querySelector('.crafting-swap-button'));

      expect(row('Blue Augment Slot').querySelector('.crafting-swap-button')!.getAttribute('aria-pressed')).toBe('true');
      expect(status()).toContain('Swapping the Helm Blue augment');
      // Another colour that takes it, and an empty slot of its own.
      expect(row('Purple Augment Slot').querySelector('.crafting-swap-here')!.textContent!.trim()).toBe('Swap here');
      expect(row('Blue Augment Slot', 1).querySelector('.crafting-swap-here')!.textContent!.trim()).toBe('Move here');
      expect(row('Red Augment Slot').querySelector('.crafting-swap-here')).toBeNull();
      expect(row('Red Augment Slot').classList).toContain('is-swap-unavailable');
    });

    it('swaps across colours, and undoes it', async () => {
      await render();

      click(row('Blue Augment Slot').querySelector('.crafting-swap-button'));
      click(row('Purple Augment Slot').querySelector('.crafting-swap-here'));

      expect(chosen('Helm', 'Blue Augment Slot')).toBe('Blue Augment Slot Stone');
      expect(chosen('Belt', 'Purple Augment Slot')).toBe('Blue Augment Slot Gem');
      expect(status()).toContain('Swapped the Helm Blue and Belt Purple augments.');
      expect(el().querySelector('.crafting-swap-here')).toBeNull();
      expect(el().querySelector('.is-swap-unavailable')).toBeNull();

      click(Array.from(el().querySelectorAll('.crafting-swap-action')).find(button => button.textContent!.trim() === 'Undo')!);

      expect(chosen('Helm', 'Blue Augment Slot')).toBe('Blue Augment Slot Gem');
      expect(chosen('Belt', 'Purple Augment Slot')).toBe('Blue Augment Slot Stone');
      expect(status()).toBe('');
    });

    it('moves an augment into an empty slot, and back on Undo', async () => {
      await render();

      click(row('Blue Augment Slot').querySelector('.crafting-swap-button'));
      click(row('Blue Augment Slot', 1).querySelector('.crafting-swap-here'));

      expect(chosen('Helm', 'Blue Augment Slot')).toBe('');
      expect(chosen('Boots', 'Blue Augment Slot')).toBe('Blue Augment Slot Gem');
      expect(status()).toContain('Moved the Helm Blue augment to the Boots Blue slot.');

      click(el().querySelector('.crafting-swap-action'));

      expect(chosen('Helm', 'Blue Augment Slot')).toBe('Blue Augment Slot Gem');
      expect(chosen('Boots', 'Blue Augment Slot')).toBe('');
    });

    it('cancels with the button, Escape, or the picked row\'s own swap button', async () => {
      await render();
      const pick = () => click(row('Blue Augment Slot').querySelector('.crafting-swap-button'));

      pick();
      click(el().querySelector('.crafting-swap-action'));
      expect(el().querySelector('.crafting-swap-here')).toBeNull();

      pick();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(el().querySelector('.crafting-swap-here')).toBeNull();

      pick();
      pick();
      expect(el().querySelector('.crafting-swap-here')).toBeNull();
      expect(status()).toBe('');
      expect(chosen('Helm', 'Blue Augment Slot')).toBe('Blue Augment Slot Gem');
    });

    it('opens a collapsed group that holds a slot to swap with', async () => {
      await render();
      click(group('Purple Augment Slot').querySelector('.crafting-group-header'));
      expect(row('Purple Augment Slot')).toBeUndefined();

      click(row('Blue Augment Slot').querySelector('.crafting-swap-button'));

      expect(row('Purple Augment Slot').querySelector('.crafting-swap-here')).toBeTruthy();
    });
  });

  describe('filigree', () => {
    let filigree: FiligreeLoadoutService;

    beforeEach(() => {
      filigree = TestBed.inject(FiligreeLoadoutService);
      // After GearDbService exists, which resets the range.
      TestBed.inject(GearDbService);
      TestBed.inject(FiltersService).setLevelRange(1, 34);
    });

    const click = (button: Element | null) => {
      (button as HTMLButtonElement).click();
      fixture.detectChanges();
    };
    const filigreeGroup = () => group('Filigree');
    const filigreeRows = () => Array.from(filigreeGroup().querySelectorAll('.filigree-slot-row'))
      .map(row => row.querySelector('.filigree-slot-name, .filigree-slot-empty')!.textContent!.trim());

    it('shows the weapon filigree slots, even with no crafting slots on the gear, and counts the empty ones', async () => {
      equipped.set(weapon());
      filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
      await render();

      expect(el().querySelector('.crafting-slots-none')).toBeNull();
      expect(chips()).toEqual(['Filigree: 9 empty']);
      expect(text('.crafting-filigree-host-title')).toEqual(['Sentient weapon filigree']);
      expect(text('.crafting-filigree-host-count')).toEqual(['1/10']);
      // Always expanded: no toggle of the card's own.
      expect(filigreeGroup().querySelector('.filigree-slots-toggle')).toBeNull();
      expect(filigreeRows()).toEqual(['Celerity: Dexterity', 'Empty slot']);
    });

    it('comes before the crafting groups', async () => {
      equipped.set(weapon('Sun Augment Slot'));
      await render();

      expect(text('.crafting-group-name')).toEqual(['Filigree', 'Sun Augment Slot']);
      expect(chips()).toEqual(['Filigree: 10 empty', 'Sun: 1 empty']);
    });

    it('leaves filigree out below level 20 while none is slotted', async () => {
      equipped.set(weapon());
      TestBed.inject(FiltersService).setLevelRange(1, 19);
      await render();

      expect(el().querySelector('.crafting-slots-none')).toBeTruthy();
    });

    it('shows each set\'s progress over both hosts, and opens the set from it', async () => {
      equipped.set(weapon());
      equipped.set(artifact(3));
      filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
      filigree.set('artifact', 0, { name: 'Celerity: Reflex', rare: false });
      await render();

      expect(text('.crafting-filigree-host-title')).toEqual(['Sentient weapon filigree', 'Minor artifact filigree']);
      // Two of Celerity counted together reach its first tier; the third adds Permanent Haste.
      expect(text('.filigree-set-progress-name')).toEqual(['Celerity']);
      expect(text('.filigree-set-progress-pieces')).toEqual(['2 slotted']);
      expect(text('.filigree-set-progress-next')).toEqual(['1 more for Permanent Haste']);
      // Nine left in the weapon, two in the artifact.
      expect(chips()).toEqual(['Filigree: 11 empty']);

      const drawer = TestBed.inject(SuggestionDrawerService);
      click(filigreeGroup().querySelector('.filigree-set-progress-button'));
      expect(drawer.currentState).toEqual({ kind: 'filigreeSet', setName: 'Celerity' });
    });

    it('warns of more pieces of a set than its last tier uses', async () => {
      equipped.set(weapon());
      ['Celerity: Dexterity', 'Celerity: Reflex', 'Celerity: Intelligence', 'Celerity: Dodge and Maximum Dodge']
        .forEach((name, index) => filigree.set('weapon', index, { name, rare: false }));
      await render();

      expect(text('.filigree-set-progress-next')).toEqual(['1 more than the set uses: that slot could hold something else']);
      expect(filigreeGroup().querySelector('.filigree-set-progress-button')!.classList).toContain('is-surplus');
    });

    it('counts only the slots unlocked as empty', async () => {
      equipped.set(weapon());
      filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
      filigree.setUnlocked('weapon', 3);
      await render();

      expect(chips()).toEqual(['Filigree: 2 empty']);
      expect(text('.crafting-filigree-host-count')).toEqual(['1/3']);
      expect(text('.filigree-slot-locked-text')).toEqual(['Slots 4\u201310 not unlocked yet']);
    });

    it('still shows a weapon with no slots unlocked, so they can be unlocked', async () => {
      equipped.set(weapon());
      filigree.setUnlocked('weapon', 0);
      await render();

      expect(filigreeRows()).toEqual([]);
      expect(text('.filigree-slot-locked-text')).toEqual(['Slots 1\u201310 not unlocked yet']);
      click(filigreeGroup().querySelector('.filigree-slot-unlock'));
      expect(filigreeRows()).toEqual(['Empty slot']);
      expect(chips()).toEqual(['Filigree: 10 empty']);
    });

    it('shows only the empty slot, and leaves out a full host, with only empty slots on', async () => {
      equipped.set(weapon());
      equipped.set(artifact(1));
      filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
      filigree.set('artifact', 0, { name: 'Celerity: Reflex', rare: false });
      await render();

      click(el().querySelector('.crafting-only-empty'));

      expect(text('.crafting-filigree-host-title')).toEqual(['Sentient weapon filigree']);
      expect(filigreeRows()).toEqual(['Empty slot']);
    });
  });

  describe('Auto fill', () => {
    const chosen = (gearSlot: string) => equipped.getSlotsSnapshot().get(gearSlot)!.crafting
      .map(craft => craft.selected.getParamDescription());
    const status = () => el().querySelector('.crafting-swap-status')!.textContent!.trim().replace(/\s+/g, ' ');
    const click = (selector: string) => {
      el().querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };

    it('fills the empty slots with what the goals need, as one edit, and undoes it', async () => {
      equipped.setImportantAffixes(['Strength', 'Dexterity']);
      equipped.set(item('Helm', 'Helm', 'Sun Augment Slot', 'Blue Augment Slot'));
      equipped.set(item('Belt', 'Belt', 'Red Augment Slot'));
      await render();
      const writes = vi.spyOn(equipped, '_updateRouterState');

      click('.crafting-auto-fill');

      // One Strength and one Dexterity: a third +1 Enhancement would add nothing, so that slot stays empty.
      const filled = [...chosen('Helm'), ...chosen('Belt')];
      expect(filled.filter(Boolean).map(name => name.split(' ').pop()).sort()).toEqual(['Gem', 'Stone']);
      expect(filled.filter(name => !name).length).toBe(1);
      expect(writes).toHaveBeenCalledTimes(1);
      expect(status()).toContain('Filled 2 slots with what does most for your build goals. 1 left empty');

      click('.crafting-fill-undo');

      expect([...chosen('Helm'), ...chosen('Belt')]).toEqual(['', '', '']);
      expect(status()).toBe('');
    });

    it('says so when nothing helps the goals, and is off with no empty slot', async () => {
      equipped.set(item('Helm', 'Helm', 'Sun Augment Slot'));
      await render();

      click('.crafting-auto-fill');
      expect(chosen('Helm')).toEqual(['']);
      expect(status()).toContain('Nothing left to add');

      const helm = item('Helm', 'Helm', 'Sun Augment Slot');
      helm.crafting[0].selected = helm.crafting[0].options[1];
      equipped.set(helm);
      fixture.detectChanges();
      expect(el().querySelector<HTMLButtonElement>('.crafting-auto-fill')!.disabled).toBe(true);
    });
  });
});

function item(gearSlot: string, name: string, ...systems: string[]): Item {
  const result = new Item(null);
  result.name = name;
  result.slot = gearSlot;
  result.ml = 30;
  result.crafting = systems.map(system => new Craftable(system, optionsFor(system)));
  return result;
}

// Shared between items, as GearDbService's are, with Purple taking the Blue augments too.
const sharedOptions = new Map<string, CraftableOption[]>();
function optionsFor(system: string): CraftableOption[] {
  if (system === 'Purple Augment Slot') {
    return [...ownOptions(system), ...ownOptions('Blue Augment Slot')];
  }
  return ownOptions(system);
}

function ownOptions(system: string): CraftableOption[] {
  let options = sharedOptions.get(system);
  if (!options) {
    options = [
      new CraftableOption({ name: `${system} Gem`, ml: 1, affixes: [{ name: 'Strength', type: 'Enhancement', value: 1 }] }),
      new CraftableOption({ name: `${system} Stone`, ml: 1, affixes: [{ name: 'Dexterity', type: 'Enhancement', value: 1 }] }),
    ];
    sharedOptions.set(system, options);
  }
  return options;
}

function weapon(...systems: string[]): Item {
  return item('Weapon', 'Test Longsword', ...systems);
}

function artifact(slots: number): Item {
  return new Item({
    name: 'Test Artifact', slot: 'Trinket', type: 'Trinkets', ml: 30, crafting: [], quests: [], artifact: true,
    affixes: [{ name: MAX_FILIGREE_SLOTS_AFFIX, type: 'Untyped', value: slots }],
  });
}
