import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Item } from '../gear/item';
import { EquippedService } from '../planner/equipped.service';
import { UpgradeSwapsService } from '../planner/upgrade-swaps.service';
import { UndoService } from '../undo/undo.service';
import { UpgradesComponent } from './upgrades.component';

function ring(affixes: Array<{ name: string; type: string; value: number }>) {
  return new Item({ name: 'Plain Test Ring', slot: 'Ring1', type: 'Ring', ml: 1, affixes, sets: [], crafting: [], quests: [], artifact: false });
}

describe('UpgradesComponent', () => {
  let fixture: ComponentFixture<UpgradesComponent>;
  let equipped: EquippedService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [UpgradesComponent] }).compileComponents();
    equipped = TestBed.inject(EquippedService);
  });

  /** Renders the view and waits for its search, and any the edits before it set off, to finish. */
  async function render() {
    fixture = TestBed.createComponent(UpgradesComponent);
    fixture.detectChanges();
    await settle();
  }

  async function settle() {
    // The search re-runs RESEARCH_DELAY_MS after an edit, then yields between slots.
    await new Promise(resolve => setTimeout(resolve, 400));
    for (let i = 0; i < 200 && fixture.componentInstance.searching; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string, root: ParentNode = el()) =>
    Array.from(root.querySelectorAll(selector)).map(node => node.textContent!.trim().replace(/\s+/g, ' '));

  it('asks for tracked affixes first', async () => {
    equipped.setImportantAffixes([]);
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }]));
    await render();

    expect(text('.upgrades-none')[0]).toContain('Track some affixes');
    expect(el().querySelector('.upgrade')).toBeNull();
  });

  it('asks for gear first', async () => {
    equipped.setImportantAffixes(['Constitution']);
    await render();

    expect(text('.upgrades-none')[0]).toContain('Equip some gear');
  });

  it('lists swaps that raise a tracked affix and lower none, with what each raises and its crafting', async () => {
    equipped.setImportantAffixes(['Constitution']);
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }]));
    await render();

    const swaps = Array.from(el().querySelectorAll<HTMLElement>('.upgrade'));
    expect(swaps.length).toBeGreaterThan(0);
    expect(swaps.length).toBeLessThanOrEqual(10);
    for (const swap of swaps) {
      expect(text('.upgrade-slot', swap)[0]).toBe('Ring 1');
      expect(text('.upgrade-from', swap)[0]).toBe('Plain Test Ring');
      expect(text('.upgrade-change.up', swap).some(change => change.startsWith('Constitution +'))).toBe(true);
      expect(swap.querySelector('.upgrade-change.down')).toBeNull();
    }
  });

  it('shows a swap\'s two items and its details as the compare page would', async () => {
    equipped.setImportantAffixes(['Constitution']);
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }]));
    await render();

    el().querySelector<HTMLButtonElement>('.upgrade-details-toggle')!.click();
    fixture.detectChanges();

    const details = el().querySelector('.upgrade app-comparison-results')!;
    expect(details).toBeTruthy();
    expect(text('.compare-count.down', details)[0]).toContain('0 lower');
    expect(text('.compare-gear-items', details)[0]).toContain('Plain Test Ring');
    const cards = Array.from(el().querySelectorAll<HTMLElement>('.upgrade-card'));
    expect(text('.upgrade-card-title', cards[0])[0]).toBe('Now Plain Test Ring');
    expect(text('.upgrade-card-title', cards[1])[0]).toBe(`Swap in ${text('.upgrade-to')[0]}`);
    expect(cards.every(card => card.querySelector('app-gear-description'))).toBe(true);
    expect(cards[0].textContent).toContain('Constitution');
  });

  it('equips a swap, with Undo, and looks again for the build it makes', async () => {
    equipped.setImportantAffixes(['Constitution']);
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }]));
    await render();
    const chosen = text('.upgrade-to')[0];

    el().querySelector<HTMLButtonElement>('.upgrade-equip')!.click();
    await settle();

    expect(equipped.getSlotsSnapshot().get('Ring1')?.name).toBe(chosen);
    expect(text('.upgrade-from').every(name => name !== 'Plain Test Ring')).toBe(true);
    let offered = false;
    TestBed.inject(UndoService).offer$.subscribe(entry => offered = !!entry).unsubscribe();
    expect(offered).toBe(true);
  });

  it('lists swaps that lower one tracked affix, saying what they lower', async () => {
    equipped.setImportantAffixes(['Constitution', 'Strength']);
    // More Strength than any ring gives: every swap loses some.
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }, { name: 'Strength', type: 'Enhancement', value: 99 }]));
    await render();

    const swaps = Array.from(el().querySelectorAll<HTMLElement>('.upgrade'));
    expect(swaps.length).toBeGreaterThan(0);
    for (const swap of swaps) {
      expect(swap.classList).toContain('trade');
      expect(text('.upgrade-change.down', swap)).toEqual([expect.stringMatching(/^Strength −\d+/)]);
    }
  });

  it('lists every swap that lowers nothing ahead of those that lower one', async () => {
    equipped.setImportantAffixes(['Constitution', 'Strength']);
    equipped.set(ring([{ name: 'Constitution', type: 'Enhancement', value: 1 }, { name: 'Strength', type: 'Enhancement', value: 1 }]));
    const current = equipped.getSlotsSnapshot().get('Ring1')!;
    const change = (name: string, before: number, after: number) => ({ name, before, after, checklist: false });
    const swap = (name: string, lowered: boolean, scoreGain: number) => ({
      slot: 'Ring1', current, item: Object.assign(new Item(current), { name }), emptySlots: name === 'Upgrade B' ? ['Yellow Augment Slot'] : [],
      raised: [change('Constitution', 1, 2)], lowered: lowered ? [change('Strength', 1, 0)] : [], scoreGain, after: null!,
    });
    // Out of order, as no search returns them, to see the view put them in order.
    vi.spyOn(TestBed.inject(UpgradeSwapsService), 'find').mockResolvedValue({
      before: null!, swaps: [swap('Trade', true, 50), swap('Upgrade A', false, 10), swap('Upgrade B', false, 5)],
    });
    await render();

    expect(text('.upgrade-to')).toEqual(['Upgrade A', 'Upgrade B', 'Trade']);
    expect(text('.upgrade-empty-slots')).toEqual(['Plus an empty Yellow augment slot']);
  });
});
