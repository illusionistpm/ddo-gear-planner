import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { FiligreeSetListComponent } from './filigree-set-list.component';
import { EquippedService } from '../planner/equipped.service';
import { FiligreeLoadoutService } from '../planner/filigree-loadout.service';
import { FiligreeDbService } from '../gear/filigree-db.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';

const weapon = () => new Item({ name: 'Test Longsword', slot: 'Weapon', type: 'Longswords', ml: 30, affixes: [], crafting: [], quests: [] });

describe('FiligreeSetListComponent', () => {
  let fixture: ComponentFixture<FiligreeSetListComponent>;
  let equipped: EquippedService;
  let filigree: FiligreeLoadoutService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    // Constructed before anything reads its best values, which reach filigree from level 20.
    TestBed.inject(GearDbService);
    equipped = TestBed.inject(EquippedService);
    filigree = TestBed.inject(FiligreeLoadoutService);
  });

  function render(): HTMLElement {
    fixture = TestBed.createComponent(FiligreeSetListComponent);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  const titles = (element: HTMLElement) => Array.from(element.querySelectorAll('.filigree-set-card-title'),
    title => title.firstChild!.textContent!.trim());
  const card = (element: HTMLElement, name: string) => Array.from(element.querySelectorAll<HTMLElement>('.filigree-set-card'))
    .find(candidate => candidate.getAttribute('aria-label') === name)!;
  const fold = (cardElement: HTMLElement) => cardElement.querySelector<HTMLButtonElement>('.filigree-set-card-fold')!;
  const intro = (element: HTMLElement) => element.querySelector('.filigree-set-list-intro')!.textContent!.trim();

  it('lists every set A-Z while nothing is tracked, and says how to get them ordered', () => {
    const element = render();
    const names = TestBed.inject(FiligreeDbService).getSetNames();

    expect(titles(element)).toEqual(names);
    expect(intro(element)).toContain('Track some bonuses');
  });

  it('puts the sets that give most of the tracked affixes first', () => {
    equipped.addImportantAffix('Universal Spell Power');
    const element = render();

    expect(titles(element)[0]).toBe('Coalesced Magic');
    expect(intro(element)).toContain('do most for your build goals');
  });

  it('shows each set\'s bonuses, and folds its pieces behind a header naming the tracked affixes they give', () => {
    equipped.addImportantAffix('Universal Spell Power');
    const element = render();
    const coalesced = card(element, 'Coalesced Magic');

    expect(coalesced.querySelectorAll('.set-bonus-summary-row').length).toBe(4);
    expect(fold(coalesced).getAttribute('aria-expanded')).toBe('false');
    expect(fold(coalesced).textContent).toContain('Filigrees (8)');
    expect(Array.from(fold(coalesced).querySelectorAll('.filigree-set-card-tracked'), chip => chip.textContent!.trim()))
      .toEqual(['Universal Spell Power']);
    expect(coalesced.querySelector('.filigree-set-piece')).toBeNull();

    fold(coalesced).click();
    fixture.detectChanges();

    expect(fold(coalesced).getAttribute('aria-expanded')).toBe('true');
    const pieces = Array.from(coalesced.querySelectorAll('.filigree-set-piece-name'), name => name.firstChild!.textContent!.trim());
    expect(pieces.length).toBe(8);
    expect(pieces[0]).toBe('Universal Spell Power');
    // The bonuses aren't repeated inside the fold.
    expect(coalesced.querySelectorAll('.set-bonus-summary-row').length).toBe(4);
  });

  it('names the bonus a piece gives, not the tracked element it counts toward', () => {
    equipped.addImportantAffix('Fire Spell Power');
    const element = render();
    const chips = Array.from(fold(card(element, 'Lunar Magic')).querySelectorAll('.filigree-set-card-tracked'),
      chip => chip.textContent!.trim());

    expect(chips).toEqual(['Universal Spell Power']);
  });

  it('slots a piece from the fold and counts it toward the set', () => {
    equipped.set(weapon());
    const element = render();
    fold(card(element, 'Lunar Magic')).click();
    fixture.detectChanges();

    const row = Array.from(card(element, 'Lunar Magic').querySelectorAll<HTMLElement>('.filigree-set-piece'))
      .find(piece => piece.querySelector('.filigree-set-piece-name')!.firstChild!.textContent!.trim() === 'Wisdom')!;
    Array.from(row.querySelectorAll<HTMLButtonElement>('.equip-button')).find(button => button.textContent!.trim() === 'Weapon')!.click();
    fixture.detectChanges();

    expect(filigree.getLoadout().weapon).toEqual([{ name: 'Lunar Magic: Wisdom', rare: false }]);
    expect(card(element, 'Lunar Magic').querySelector('.filigree-set-card-slotted')!.textContent!.trim()).toBe('1 slotted');
  });

  it('searches sets by name, bonus and piece', () => {
    const element = render();
    const search = element.querySelector<HTMLInputElement>('.filigree-set-list-search')!;
    const type = (text: string) => {
      search.value = text;
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    type('lunar');
    expect(titles(element)).toEqual(['Lunar Magic', 'The Serpent']);
    type('arcane caster levels');
    expect(titles(element)).toContain('Coalesced Magic');
    type('nothing like this');
    expect(titles(element)).toEqual([]);
    expect(element.querySelector('.filigree-set-list-none')).toBeTruthy();
  });

  describe('with bans', () => {
    const showBanned = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('.filigree-set-list-show-banned');
    const banned = (element: HTMLElement) => element.querySelector<HTMLElement>('.filigree-set-list-banned');

    it('holds back a set whose bonuses give a banned affix, as the suggestions hold back items, behind a button', () => {
      equipped.banAffix('Assassinate');
      const element = render();

      // The three sets with an Assassinate bonus.
      expect(titles(element).filter(name => ['Shadowstrike', 'The Long Shadow', 'Treachery'].includes(name))).toEqual([]);
      expect(banned(element)).toBeNull();
      expect(showBanned(element)!.textContent!.trim()).toBe('Show 3 sets hidden by your bans');

      showBanned(element)!.click();
      fixture.detectChanges();

      const section = banned(element)!;
      expect(section.querySelector('.filigree-set-list-banned-note')!.textContent).toContain('Unban it under Build goals');
      const treachery = card(section, 'Treachery');
      expect(treachery.querySelector('.filigree-set-card-title .banned-badge')!.textContent!.trim()).toBe('Banned: Assassinate');
      // The bonus itself is marked too.
      const rows = Array.from(treachery.querySelectorAll('.set-bonus-summary-row'));
      expect(rows.map(row => row.querySelector('.banned-badge')?.textContent!.trim() ?? ''))
        .toEqual(['', '', '', 'Banned: Assassinate']);
    });

    it('marks a set with a banned piece, in its fold, and lists that piece last; the set stays in the list', () => {
      equipped.banAffix('Diversion');
      const element = render();
      const treachery = card(element, 'Treachery');

      expect(titles(element)).toContain('Treachery');
      expect(showBanned(element)).toBeNull();
      expect(treachery.querySelector('.filigree-set-card-title .banned-badge')).toBeNull();
      expect(fold(treachery).querySelector('.banned-badge')!.textContent!.trim()).toBe('Banned: Diversion');

      fold(treachery).click();
      fixture.detectChanges();

      const pieces = Array.from(treachery.querySelectorAll<HTMLElement>('.filigree-set-piece'));
      const last = pieces[pieces.length - 1];
      expect(last.querySelector('.filigree-set-piece-name')!.firstChild!.textContent!.trim()).toBe('Threat Reduction');
      expect(last.querySelector('.banned-badge')!.textContent!.trim()).toBe('Banned: Diversion');
      expect(pieces.filter(piece => piece.querySelector('.banned-badge')).length).toBe(1);
    });

    it("doesn't name a banned piece's tracked affix in the fold's header", () => {
      equipped.addImportantAffix('Diversion');
      expect(Array.from(fold(card(render(), 'Treachery')).querySelectorAll('.filigree-set-card-tracked'), chip => chip.textContent!.trim()))
        .toEqual(['Diversion']);

      equipped.banAffix('Diversion');
      fixture.detectChanges();

      expect(fold(card(fixture.nativeElement, 'Treachery')).querySelector('.filigree-set-card-tracked')).toBeNull();
    });

    it('searches the held-back sets too, and says nothing matches only when none does', () => {
      equipped.banAffix('Assassinate');
      const element = render();
      const search = element.querySelector<HTMLInputElement>('.filigree-set-list-search')!;
      const type = (text: string) => {
        search.value = text;
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };

      // Treachery is held back; Twilight's Cloak shares a raid piece with it.
      type('treachery');
      expect(titles(element)).toEqual(["Twilight's Cloak"]);
      expect(showBanned(element)!.textContent!.trim()).toBe('Show 1 set hidden by your bans');

      type('nothing like this');
      expect(showBanned(element)).toBeNull();
      expect(element.querySelector('.filigree-set-list-none')).toBeTruthy();
    });
  });
});
