import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { FiligreeSlotsComponent } from './filigree-slots.component';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { FiltersService } from '../planner/filters.service';
import { Item } from '../gear/item';
import { MAX_FILIGREE_SLOTS_AFFIX } from '../affixes/filigree-affix';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';

const weapon = () => new Item({ name: 'Test Longsword', slot: 'Weapon', type: 'Longswords', ml: 30, affixes: [], crafting: [], quests: [] });
const artifact = (slots: number) => new Item({
  name: 'Test Artifact', slot: 'Trinket', type: 'Trinkets', ml: 30, crafting: [], quests: [], artifact: true,
  affixes: [{ name: MAX_FILIGREE_SLOTS_AFFIX, type: 'Untyped', value: slots }],
});

describe('FiligreeSlotsComponent', () => {
  let fixture: ComponentFixture<FiligreeSlotsComponent>;
  let equipped: EquippedService;
  let filigree: FiligreeLoadoutService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    equipped = TestBed.inject(EquippedService);
    filigree = TestBed.inject(FiligreeLoadoutService);
    TestBed.inject(FiltersService).setLevelRange(1, 34);
  });

  function render(host: 'weapon' | 'artifact'): HTMLElement {
    fixture = TestBed.createComponent(FiligreeSlotsComponent);
    fixture.componentRef.setInput('host', host);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  function expand(element: HTMLElement) {
    if (element.querySelector('.filigree-slots-toggle')!.getAttribute('aria-expanded') !== 'true') {
      element.querySelector<HTMLButtonElement>('.filigree-slots-toggle')!.click();
      fixture.detectChanges();
    }
  }

  /** Opens a slot's picker, which pops up in <body> and is loaded on first use. */
  async function openPicker(element: HTMLElement, slot = 0): Promise<HTMLElement> {
    element.querySelectorAll<HTMLButtonElement>('.filigree-slot-pick')[slot].click();
    for (let tries = 0; tries < 50 && !document.querySelector('.filigree-picker'); tries++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise(resolve => setTimeout(resolve, 20));
      fixture.detectChanges();
    }
    return document.querySelector<HTMLElement>('.filigree-picker')!;
  }

  const rowTexts = (element: HTMLElement) => Array.from(element.querySelectorAll('.filigree-slot-row'))
    .map(row => Array.from(row.querySelectorAll('.filigree-slot-number, .filigree-slot-name, .filigree-slot-affixes, .filigree-slot-note, .filigree-slot-empty'))
      .map(part => part.textContent!.trim()).join(' | '));

  it('shows nothing without a weapon to hold the filigree', () => {
    expect(render('weapon').querySelector('.filigree-slots')).toBeNull();
  });

  it('shows nothing below level 20 when nothing is slotted', () => {
    equipped.set(weapon());
    TestBed.inject(FiltersService).setLevelRange(1, 19);

    expect(render('weapon').querySelector('.filigree-slots')).toBeNull();
  });

  it('collapses to a count of slotted over what the item holds', () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });

    const element = render('weapon');

    expect(element.querySelector('.filigree-slots-count')!.textContent).toBe('1/10');
    expect(element.querySelector('.filigree-slot-row')).toBeNull();
  });

  it('lists the filigrees, with what each gives, and one empty slot after them', () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: true });

    const element = render('weapon');
    expand(element);

    // The checked Rare box marks the rare copy; the name doesn't repeat it.
    expect(element.querySelector<HTMLInputElement>('.filigree-slot-rare input')!.checked).toBe(true);
    expect(rowTexts(element)).toEqual([
      '1 | Celerity: Dexterity | Dexterity +1, Physical Sheltering +2',
      '2 | Empty slot',
    ]);
  });

  it('opens the list of every filigree set in the drawer', () => {
    equipped.set(weapon());
    const element = render('weapon');
    expand(element);

    element.querySelector<HTMLButtonElement>('.filigree-slots-browse')!.click();

    expect(TestBed.inject(SuggestionDrawerService).currentState).toEqual({ kind: 'filigreeSets' });
  });

  it('links each set the host has pieces of, with its pieces over both hosts, to that set in the drawer', () => {
    equipped.set(weapon());
    equipped.set(artifact(2));
    filigree.set('weapon', 0, { name: 'Ultimate Fury: Strength', rare: false });
    filigree.set('weapon', 1, { name: 'Celerity: Dexterity', rare: false });
    filigree.set('artifact', 0, { name: 'Ultimate Fury: Rage', rare: false });
    const element = render('weapon');
    expand(element);

    const rows = Array.from(element.querySelectorAll<HTMLElement>('.filigree-slots-set'));
    expect(rows.map(row => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Set: Ultimate Fury (2)', 'Set: Celerity (1)']);
    rows[0].querySelector<HTMLButtonElement>('.set-link')!.click();
    expect(TestBed.inject(SuggestionDrawerService).currentState).toEqual({ kind: 'filigreeSet', setName: 'Ultimate Fury' });
  });

  it('leaves the sets to the crafting view\'s own list when embedded there', () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
    fixture = TestBed.createComponent(FiligreeSlotsComponent);
    fixture.componentRef.setInput('host', 'weapon');
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.filigree-slots-set')).toBeNull();
    expect(fixture.nativeElement.querySelector('.filigree-slots-browse')).not.toBeNull();
  });

  it('strikes through a duplicate\'s bonuses but not its name', () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Reflex', rare: false });
    filigree.set('weapon', 1, { name: 'Celerity: Reflex', rare: false });

    const element = render('weapon');
    expand(element);
    const rows = element.querySelectorAll('.filigree-slot-row');

    expect(rows[0].querySelector('.filigree-struck')).toBeNull();
    expect(rows[1].querySelector('.filigree-slot-affixes')!.classList).toContain('filigree-struck');
    expect(rows[1].querySelector('.filigree-slot-name')!.classList).not.toContain('filigree-struck');
    expect(rows[1].textContent).toContain('Duplicate: set piece only');
  });

  it('has no empty slot once the item is full, and hides filigree past what it holds', () => {
    equipped.set(artifact(3));
    ['Celerity: Dexterity', 'Celerity: Reflex', 'Zephyr: Tumble'].forEach((name, index) =>
      filigree.set('artifact', index, { name, rare: false }));
    equipped.set(artifact(2));

    const element = render('artifact');
    expand(element);

    expect(rowTexts(element)).toEqual([
      '1 | Celerity: Dexterity | Dexterity +1',
      '2 | Celerity: Reflex | Reflex Save +2',
    ]);
    expect(element.querySelector('.filigree-slots-count')!.textContent).toBe('2/2');
    expect(element.querySelector('.filigree-slots-step')).toBeNull();
  });

  it('slides the rest up when one is removed from the middle', () => {
    equipped.set(weapon());
    ['Celerity: Dexterity', 'Celerity: Reflex', 'Zephyr: Tumble'].forEach((name, index) =>
      filigree.set('weapon', index, { name, rare: false }));
    const element = render('weapon');
    expand(element);

    element.querySelectorAll<HTMLButtonElement>('.filigree-slot-clear')[1].click();
    fixture.detectChanges();

    expect(rowTexts(element).map(text => text.split(' | ').slice(0, 2).join(' | '))).toEqual([
      '1 | Celerity: Dexterity', '2 | Zephyr: Tumble', '3 | Empty slot',
    ]);
  });

  it('marks a filigree rare, and removes one', () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Dexterity', rare: false });
    const element = render('weapon');
    expand(element);

    element.querySelector<HTMLInputElement>('.filigree-slot-rare input')!.click();
    expect(filigree.getLoadout().weapon[0]).toEqual({ name: 'Celerity: Dexterity', rare: true });

    element.querySelector<HTMLButtonElement>('.filigree-slot-clear')!.click();
    expect(filigree.getLoadout().weapon).toEqual([]);
  });

  it('opens the picker for a slot in a popup, not in the card, and puts the chosen filigree in it', async () => {
    equipped.set(weapon());
    equipped.setImportantAffixes(['Reflex Save']);
    const element = render('weapon');
    expand(element);

    // The one row is the empty slot.
    const picker = await openPicker(element);
    expect(picker.closest('.filigree-picker-menu')).not.toBeNull();
    expect(element.contains(picker)).toBe(false);

    const search = picker.querySelector<HTMLInputElement>('.filigree-picker-search')!;
    search.value = 'celerity: reflex';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    picker.querySelector<HTMLButtonElement>('.filigree-picker-entry')!.click();
    fixture.detectChanges();

    expect(filigree.getLoadout().weapon).toEqual([{ name: 'Celerity: Reflex', rare: false }]);
    expect(document.querySelector('.filigree-picker')).toBeNull();
  });

  it('holds back filigree with a banned affix behind a button that says why, and still slots it from there', async () => {
    equipped.set(weapon());
    equipped.banAffix('Reflex Save');
    const element = render('weapon');
    expand(element);
    const picker = await openPicker(element);
    const search = picker.querySelector<HTMLInputElement>('.filigree-picker-search')!;
    search.value = 'celerity';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const entryNames = (root: Element) => Array.from(root.querySelectorAll('.filigree-picker-entry-name'), name => name.textContent!.trim());

    const celerity = Array.from(picker.querySelectorAll('.filigree-picker-group'))
      .find(group => group.getAttribute('aria-label') === 'Celerity')!;
    expect(entryNames(celerity)).toContain('Dexterity');
    expect(entryNames(celerity)).not.toContain('Reflex');
    expect(picker.querySelector('.filigree-picker-banned')).toBeNull();

    const show = picker.querySelector<HTMLButtonElement>('.filigree-picker-show-banned')!;
    expect(show.textContent!.trim()).toBe('Show 1 filigree hidden by your bans');
    show.click();
    fixture.detectChanges();

    const banned = picker.querySelector('.filigree-picker-banned')!;
    expect(entryNames(banned)).toEqual(['Celerity: Reflex']);
    expect(banned.querySelector('.banned-badge')!.textContent!.trim()).toBe('Banned: Reflex Save');

    banned.querySelector<HTMLButtonElement>('.filigree-picker-entry')!.click();
    fixture.detectChanges();

    expect(filigree.getLoadout().weapon).toEqual([{ name: 'Celerity: Reflex', rare: false }]);
  });

  it('offers, in the empty slot, to say the item has no more slots unlocked, and opens them again', async () => {
    equipped.set(weapon());
    filigree.set('weapon', 0, { name: 'Celerity: Reflex', rare: false });
    const element = render('weapon');
    expand(element);

    // The first slot holds a filigree: it can be emptied, not locked.
    let picker = await openPicker(element, 0);
    expect(picker.querySelector('.filigree-picker-lock')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    picker = await openPicker(element, 1);
    const lock = picker.querySelector<HTMLButtonElement>('.filigree-picker-lock')!;
    expect(lock.textContent).toContain('This weapon has only 1 slot unlocked so far');
    lock.click();
    fixture.detectChanges();

    expect(filigree.getCapacity('weapon')).toBe(1);
    expect(rowTexts(element)).toEqual(['1 | Celerity: Reflex | Reflex Save +2']);
    expect(element.querySelector('.filigree-slots-count')!.textContent).toBe('1/1');
    expect(element.querySelector('.filigree-slot-locked-text')!.textContent).toBe('Slots 2\u201310 not unlocked yet');

    element.querySelector<HTMLButtonElement>('.filigree-slot-unlock')!.click();
    fixture.detectChanges();

    expect(filigree.getCapacity('weapon')).toBe(10);
    expect(element.querySelector('.filigree-slot-locked')).toBeNull();
    expect(rowTexts(element)).toEqual(['1 | Celerity: Reflex | Reflex Save +2', '2 | Empty slot']);
  });

  it('closes the picker on Escape, as the augment picker does, with no close button of its own', async () => {
    equipped.set(weapon());
    const element = render('weapon');
    expand(element);
    const picker = await openPicker(element);
    expect(picker.querySelector('.icon-x-button')).toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(document.querySelector('.filigree-picker')).toBeNull();
    expect(element.querySelector('.filigree-slot-pick')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the picker on a click elsewhere on the page', async () => {
    equipped.set(weapon());
    const element = render('weapon');
    expand(element);
    await openPicker(element);

    for (const type of ['mousedown', 'mouseup', 'click']) {
      document.body.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    }
    // ngbDropdown closes on the next tick after the mouseup.
    await new Promise(resolve => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(document.querySelector('.filigree-picker')).toBeNull();
  });

  it("keeps the picker's Rare copy box as ticked through change detection, showing rare bonuses", async () => {
    equipped.set(weapon());
    const element = render('weapon');
    expand(element);
    const picker = await openPicker(element);
    const search = picker.querySelector<HTMLInputElement>('.filigree-picker-search')!;
    search.value = 'celerity: dexterity';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(picker.querySelector('.filigree-picker-entry-rare')).toBeNull();

    const rareBox = Array.from(picker.querySelectorAll<HTMLLabelElement>('.filigree-picker-check'))
      .find(label => label.textContent!.includes('Rare copy'))!.querySelector('input')!;
    rareBox.click();
    fixture.detectChanges();
    fixture.detectChanges();

    expect(picker.querySelector('.filigree-picker-entry-rare')!.textContent).toContain('Physical Sheltering +2');
  });
});
