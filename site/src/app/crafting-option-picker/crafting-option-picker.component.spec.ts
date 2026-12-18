import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AffixDetailsComponent } from '../affix-details/affix-details.component';
import { FormsModule } from '@angular/forms';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';

import { AffixDescriptionService } from '../affixes/affix-description.service';
import { CraftingOptionPickerComponent } from './crafting-option-picker.component';
import { CraftableOption } from '../gear/craftable-option';
import { AffixChange, AffixUiService } from '../affixes/affix-ui.service';
import { Craftable } from '../gear/craftable';
import { Item } from '../gear/item';
import { UserGearService } from '../planner/user-gear.service';

const HIDE_KEY = 'ddo-gear-planner-hide-irrelevant-crafting-options';

describe('CraftingOptionPickerComponent', () => {
  let fixture: ComponentFixture<CraftingOptionPickerComponent>;
  let component: CraftingOptionPickerComponent;
  let emitted: CraftableOption[];
  let rankOf: (option: CraftableOption) => string;
  let changesOf: (option: CraftableOption) => AffixChange[];

  const empty = new CraftableOption(null);
  const charisma = [1, 3, 5, 7].map((value, i) =>
    new CraftableOption({ name: `Diamond of Charisma +${value}`, ml: 1 + i * 4, affixes: [{ name: 'Charisma', type: 'Enhancement', value }] }));
  const bluff = [5, 10].map((value, i) =>
    new CraftableOption({ name: `Diamond of Bluff +${value}`, ml: 4 + i * 4, affixes: [{ name: 'Bluff', type: 'Competence', value }] }));
  const acid = new CraftableOption({ name: 'Topaz of Acid Absorption', ml: 10, affixes: [{ name: 'Acid Absorption', type: 'Enhancement', value: 10 }] });
  const helpfulSet = new CraftableOption({ name: 'Set Augment: Helpful', ml: 30, set: 'Helpful' });
  const unhelpfulSet = new CraftableOption({ name: 'Set Augment: Unhelpful', ml: 30, set: 'Unhelpful' });
  const options = [empty, ...charisma, ...bluff, acid, helpfulSet, unhelpfulSet];

  // Charisma is tracked; +5 and +7 both rank Best, so a family pick lands on +7.
  const rankClass = new Map<CraftableOption, string>([
    [charisma[0], 'Outranked'], [charisma[1], 'BestTied'], [charisma[2], 'Best'], [charisma[3], 'Best'],
    [bluff[0], 'Irrelevant'], [bluff[1], 'Irrelevant'], [acid, 'Irrelevant'], [empty, 'Irrelevant'],
    [helpfulSet, 'Best'], [unhelpfulSet, 'Irrelevant'],
  ]);

  beforeEach(async () => {
    localStorage.removeItem(HIDE_KEY);
    await TestBed.configureTestingModule({
      declarations: [CraftingOptionPickerComponent],
      imports: [FormsModule, NgbModule, AffixDetailsComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(CraftingOptionPickerComponent);
    component = fixture.componentInstance;
    emitted = [];
    rankOf = option => rankClass.get(option)!;
    changesOf = () => [];
    // The picker ranks its list through the service each time it opens.
    vi.spyOn(TestBed.inject(AffixUiService), 'rankCraftingOption').mockImplementation(option => ({
      className: rankOf(option),
      note: option === helpfulSet ? '1 of 3 set pieces' : '',
      completeSetPieces: null,
      changes: changesOf(option)
    }));
    component.selectedChange.subscribe(option => emitted.push(option));
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('selected', empty);
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.removeItem(HIDE_KEY);
  });

  async function open() {
    (fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const familyLabels = () => Array.from(document.body.querySelectorAll('.crafting-picker-family-name'))
    .map(label => label.textContent?.trim());
  const familyButton = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))
    .find(button => button.querySelector('.crafting-picker-family-name')?.textContent?.trim() === label)!;
  const tierButtons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-tier'));
  const tierLabels = () => tierButtons().map(button => button.querySelector('.crafting-picker-tier-value')!.textContent?.trim());
  const activeEntry = () => document.body.querySelector('.crafting-picker-entry.active')!;
  const searchBox = () => document.body.querySelector('.crafting-picker-search') as HTMLInputElement;
  const hideCheckbox = () => document.body.querySelector('.crafting-picker-hide input') as HTMLInputElement;

  function type(text: string) {
    searchBox().value = text;
    searchBox().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function press(key: string) {
    searchBox().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    fixture.detectChanges();
  }

  it('adds the highlighted option\'s wiki description under what it would change', async () => {
    TestBed.inject(AffixDescriptionService).use({ Charisma: { '*': 'Your force of personality: +{v} {type} bonus.' } });
    await open();
    const detail = () => document.body.querySelector('.crafting-picker-detail')!;
    // Some option listed has a description, so the band keeps room for one throughout.
    expect(detail().classList).toContain('crafting-picker-detail-tall');

    // A collapsed family speaks for its best tier, +7.
    familyButton('Charisma').dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    expect(detail().querySelector('.crafting-picker-detail-description')!.textContent)
      .toBe('Your force of personality: +7 Enhancement bonus.');
  });

  it('shows the selected option itself on the toggle, and nothing when there is none', () => {
    const toggleText = () => fixture.nativeElement.querySelector('.crafting-picker-toggle').textContent.trim();
    expect(toggleText()).toBe('');

    fixture.componentRef.setInput('selected', charisma[1]);
    fixture.detectChanges();
    expect(toggleText()).toBe('Diamond of Charisma +3');
  });

  it('is the only control, with no separate value select - beside it only the x that clears it', () => {
    fixture.componentRef.setInput('selected', charisma[1]);
    fixture.detectChanges();

    expect(Array.from(fixture.nativeElement.querySelectorAll('select, button') as NodeListOf<HTMLElement>)
      .map(control => control.className.includes('crafting-picker-toggle') ? 'toggle' : control.getAttribute('aria-label')))
      .toEqual(['toggle', 'Clear Diamond of Charisma +3']);
  });

  describe('clearing the slot', () => {
    const clearX = () => fixture.nativeElement.querySelector('.crafting-picker-clear-x') as HTMLButtonElement | null;
    const clearLink = () => document.body.querySelector('.crafting-picker-clear') as HTMLButtonElement | null;

    it('chooses the empty option from the x on the control, without opening the list', () => {
      fixture.componentRef.setInput('selected', charisma[1]);
      fixture.detectChanges();

      clearX()!.click();
      fixture.detectChanges();

      expect(emitted).toEqual([empty]);
      expect(document.body.querySelector('.crafting-picker-menu.show')).toBeNull();
    });

    it('chooses the empty option from Clear slot above the list, which a search can\'t hide, and closes the list', async () => {
      fixture.componentRef.setInput('selected', charisma[1]);
      fixture.detectChanges();
      await open();

      type('no such option');
      expect(clearLink()!.textContent!.trim()).toBe('Clear slot');
      clearLink()!.click();
      fixture.detectChanges();

      expect(emitted).toEqual([empty]);
      expect(document.body.querySelector('.crafting-picker-menu.show')).toBeNull();
    });

    it('offers neither on an empty slot, and never lists the empty option as an entry', async () => {
      await open();

      expect(clearX()).toBeNull();
      expect(clearLink()).toBeNull();
      hideCheckbox().click();
      fixture.detectChanges();
      expect(familyLabels()).not.toContain('Empty');
      expect(familyLabels()).not.toContain('');
    });

    it('offers neither where the empty option names a choice of its own (an Upgrade Tier\'s Tier 1)', async () => {
      const tier1 = new CraftableOption(null, 'Tier 1');
      const tier2 = new CraftableOption({ name: 'Tier 2', ml: 10, affixes: [{ name: 'Charisma', type: 'Enhancement', value: 1 }] });
      rankOf = () => 'Irrelevant';
      fixture.componentRef.setInput('options', [tier1, tier2]);
      fixture.componentRef.setInput('selected', tier2);
      fixture.componentRef.setInput('compact', true);
      fixture.detectChanges();
      await open();

      expect(clearX()).toBeNull();
      expect(clearLink()).toBeNull();
      expect(familyLabels()).toEqual(['Tier 1', 'Charisma']);
    });
  });

  it('caps the menu to the room beside the toggle, so it never runs past the viewport', async () => {
    const toggle = fixture.nativeElement.querySelector('.crafting-picker-toggle') as HTMLElement;
    vi.spyOn(toggle, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 200, 100, 30));
    await open();

    const menu = document.body.querySelector('.crafting-picker-menu.show') as HTMLElement;
    // The larger side is below: the viewport's height less the toggle's bottom, less a margin each end.
    expect(menu.style.getPropertyValue('--crafting-picker-max-height')).toBe(`${window.innerHeight - 230 - 16}px`);
  });

  it('opens with an empty search box', async () => {
    await open();
    await fixture.whenStable();

    expect(searchBox().value).toBe('');
  });

  it('lists one entry per family, coloured by its best tier, with irrelevant ones hidden by default', async () => {
    await open();

    expect(familyLabels()).toEqual(['Charisma', 'Helpful set']);
    expect(familyButton('Charisma').querySelector('.crafting-picker-family-name')!.classList).toContain('Best');
    expect(Array.from(familyButton('Charisma').querySelectorAll('.crafting-picker-entry-detail')).map(part => part.textContent!.trim()))
      .toEqual(['Enhancement', '+1 to +7']);
    expect(tierButtons()).toEqual([]);
    expect(hideCheckbox().checked).toBe(true);
    expect(document.body.querySelector('.crafting-picker-hide')!.textContent).toContain('(3)');
  });

  it('marks the augments the trove has, on the tier and its family', async () => {
    const userGear = TestBed.inject(UserGearService);
    userGear.importFromTroveCsv('SubscriptionHash,Character,Location,Tab,Name,Quantity,Binding' + String.fromCharCode(10)
      + 'HASH,Khalarim,Inventory,6,Diamond of Charisma +3,1,None', new Set(), new Set(['diamond of charisma +3']));
    fixture.componentRef.setInput('context', { item: new Item(null), craft: new Craftable('Colorless Augment Slot', []) });
    await open();

    const owned = (element: Element) => !!element.querySelector('.crafting-picker-owned');
    expect(owned(familyButton('Charisma'))).toBe(true);
    expect(owned(familyButton('Helpful set'))).toBe(false);

    familyButton('Charisma').click();
    fixture.detectChanges();
    expect(tierButtons().map(owned)).toEqual([false, true, false, false]);
    userGear.clear();
  });

  it('names every entry for its affix, with the bonus type and range beside it and the augment on the right', async () => {
    await open();
    hideCheckbox().click();
    fixture.detectChanges();

    const detail = (label: string) => Array.from(familyButton(label).querySelectorAll('.crafting-picker-entry-detail'))
      .map(part => part.textContent!.trim()).join(' / ');
    const hint = (label: string) => familyButton(label).querySelector('.crafting-picker-entry-aside')?.textContent?.trim();
    expect(detail('Charisma')).toBe('Enhancement / +1 to +7');
    expect(hint('Charisma')).toBeUndefined();
    expect(detail('Acid Absorption')).toBe('+10 Enhancement');
    expect(hint('Acid Absorption')).toBe('Topaz of Acid Absorption');
  });

  it('shows a set augment\'s piece count beside it', async () => {
    await open();

    expect(familyButton('Helpful set').querySelector('.crafting-picker-entry-note')!.textContent!.trim())
      .toBe('1 of 3 set pieces');
  });

  it('shows irrelevant families once the toggle is unchecked, and remembers that', async () => {
    await open();

    hideCheckbox().click();
    fixture.detectChanges();

    expect(familyLabels()).toEqual(['Acid Absorption', 'Bluff', 'Charisma', 'Helpful set', 'Unhelpful set']);
    expect(localStorage.getItem(HIDE_KEY)).toBe('off');
  });

  it('does not hide anything when nothing in the list helps the build', async () => {
    rankOf = () => 'Irrelevant';
    await open();

    expect(familyLabels()).toEqual(['Acid Absorption', 'Bluff', 'Charisma', 'Helpful set', 'Unhelpful set']);
  });

  it('filters by family label and by option name', async () => {
    await open();
    hideCheckbox().click();
    fixture.detectChanges();

    type('topaz');
    expect(familyLabels()).toEqual(['Acid Absorption']);

    type('diamond of');
    expect(familyLabels()).toEqual(['Bluff', 'Charisma']);

    type('competence');
    expect(familyLabels()).toEqual(['Bluff']);
  });

  it('offers to show matches the toggle is hiding', async () => {
    await open();

    type('bluff');
    expect(familyLabels()).toEqual([]);
    const showHidden = document.body.querySelector('.crafting-picker-show-hidden') as HTMLButtonElement;
    expect(showHidden.textContent!.trim()).toBe('1 hidden match - show them');

    showHidden.click();
    fixture.detectChanges();
    expect(familyLabels()).toEqual(['Bluff']);
  });

  it('expands a family in place to list its tiers, each in its own rank colour', async () => {
    await open();

    familyButton('Charisma').click();
    fixture.detectChanges();

    expect(tierLabels()).toEqual(['+1 (ML 1)', '+3 (ML 5)', '+5 (ML 9)', '+7 (ML 13)']);
    expect(tierButtons().map(button => button.querySelector('.crafting-picker-tier-value')!.classList[1]))
      .toEqual(['Outranked', 'BestTied', 'Best', 'Best']);
    expect(tierButtons()[0].querySelector('.crafting-picker-entry-aside')!.textContent!.trim()).toBe('Diamond of Charisma +1');
    expect(emitted).toEqual([]);
  });

  it('highlights the best-ranked tier of an expanded family, highest value among ties', async () => {
    await open();

    familyButton('Charisma').click();
    fixture.detectChanges();

    expect(activeEntry().textContent).toContain('+7 (ML 13)');
  });

  it('picks a tier and closes', async () => {
    await open();
    familyButton('Charisma').click();
    fixture.detectChanges();

    tierButtons()[0].click();
    fixture.detectChanges();

    expect(emitted).toEqual([charisma[0]]);
    expect(document.body.querySelector('.crafting-picker-menu.show')).toBeNull();
  });

  it('picks a family with a single option outright', async () => {
    await open();
    hideCheckbox().click();
    fixture.detectChanges();

    familyButton('Acid Absorption').click();

    expect(emitted).toEqual([acid]);
  });

  it('opens with the family of the selected tier expanded and that tier highlighted', async () => {
    fixture.componentRef.setInput('selected', charisma[1]);
    fixture.detectChanges();
    await open();

    expect(tierLabels().length).toBe(4);
    expect(activeEntry().textContent).toContain('+3 (ML 5)');
  });

  it('picks with the keyboard: Enter expands a family, Enter again picks the highlighted tier', async () => {
    await open();

    type('char');
    press('Enter');
    expect(emitted).toEqual([]);
    press('Enter');
    expect(emitted).toEqual([charisma[3]]);
  });

  it('tells assistive tech which entry the arrow keys have reached', async () => {
    await open();

    press('ArrowDown');

    const active = document.body.querySelector('.crafting-picker-entry.active')!;
    expect(searchBox().getAttribute('aria-activedescendant')).toBe(active.id);
    expect(searchBox().getAttribute('aria-controls')).toBe(document.body.querySelector('.crafting-picker-list')!.id);
  });

  it('moves through the list with the arrow keys', async () => {
    await open();
    hideCheckbox().click();
    fixture.detectChanges();

    // Acid Absorption, Bluff, Charisma, Helpful set, Unhelpful set: the empty option isn't an entry.
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowUp');
    press('ArrowUp');
    press('ArrowUp');
    press('Enter');

    expect(emitted).toEqual([acid]);
  });

  describe('what each option adds', () => {
    // The build has +3 Charisma from a hat, and +5 and +7 rank Best already.
    beforeEach(() => {
      changesOf = option => charisma.includes(option)
        ? [{ name: 'Charisma', type: 'Enhancement', before: 3, after: Math.max(3, option.affixes[0].value), beforeSources: ['Hat (Head)'] }]
        : [];
    });

    const gainOf = (button: Element) => button.querySelector('.crafting-picker-gain')?.textContent?.trim();
    const detail = () => Array.from(document.body.querySelectorAll('.crafting-picker-detail > div'))
      .map(line => line.textContent?.trim());

    it('ends a family\'s row with its best tier\'s gain, and each tier\'s row with its own', async () => {
      await open();
      component.onHideIrrelevantChange(false);
      fixture.detectChanges();
      expect(gainOf(familyButton('Charisma'))).toBe('+4');
      expect(gainOf(familyButton('Bluff'))).toBeUndefined();

      familyButton('Charisma').click();
      fixture.detectChanges();

      expect(tierButtons().map(gainOf)).toEqual(['\u2014', '\u2014', '+2', '+4']);
    });

    it('spells out the highlighted entry under the list', async () => {
      await open();
      component.onHideIrrelevantChange(false);
      fixture.detectChanges();

      familyButton('Charisma').dispatchEvent(new Event('mouseenter'));
      fixture.detectChanges();
      // It ranks Best, but adds to the build: purple, and said so.
      expect(detail()).toEqual(['Best tier, +7 (ML 13)', 'Charisma: +3 \u2192 +7 Enhancement \u00B7 beats Hat (Head)']);
      expect(familyButton('Charisma').querySelector('.crafting-picker-family-name')!.classList).toContain('BetterThanBest');

      familyButton('Charisma').click();
      fixture.detectChanges();
      tierButtons()[0].dispatchEvent(new Event('mouseenter'));
      fixture.detectChanges();
      expect(detail()).toEqual(['Charisma: stays +3 Enhancement \u00B7 from Hat (Head)']);

      familyButton('Bluff').dispatchEvent(new Event('mouseenter'));
      fixture.detectChanges();
      expect(detail()).toEqual(['Does nothing for the tracked affixes']);
    });
  });

  describe('compact, for a short list', () => {
    beforeEach(() => {
      localStorage.setItem(HIDE_KEY, 'true');
      fixture.componentRef.setInput('compact', true);
      // Out of order, the empty option last: the list leaves it out (it's Clear slot) and keeps the rest as given.
      fixture.componentRef.setInput('options', [charisma[2], charisma[3], acid, empty]);
      fixture.detectChanges();
    });

    it('lists every option but the empty one as its own entry, with no search box or hide toggle', async () => {
      await open();

      expect(searchBox()).toBeNull();
      expect(hideCheckbox()).toBeNull();
      expect(familyLabels()).toEqual(['Charisma', 'Charisma', 'Acid Absorption']);
    });

    it('picks an option in one click, where a full list would expand its family first', async () => {
      await open();

      Array.from(document.body.querySelectorAll<HTMLButtonElement>('.crafting-picker-family'))[1].click();

      expect(emitted).toEqual([charisma[3]]);
    });

    it('moves through the entries with the arrow keys', async () => {
      await open();
      const list = document.body.querySelector('.crafting-picker-list')!;

      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(emitted).toEqual([charisma[3]]);
    });
  });
});
