import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { EquippedService } from '../planner/equipped.service';
import { BannedAffixesComponent } from './banned-affixes.component';

describe('BannedAffixesComponent', () => {
  let fixture: ComponentFixture<BannedAffixesComponent>;
  const root = () => fixture.nativeElement as HTMLElement;
  const equipped = () => TestBed.inject(EquippedService);
  const chips = () => Array.from(root().querySelectorAll('.banned-affix-chip .banned-affix-name')).map(chip => chip.textContent?.trim());
  const refresh = () => {
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    vi.spyOn(equipped() as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    equipped().setBannedAffixes([]);
    fixture = TestBed.createComponent(BannedAffixesComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  it('offers only Ban an affix while nothing is banned, and nothing where the list does not offer it', () => {
    expect(root().querySelector('.banned-affixes-label')).toBeNull();
    expect(root().querySelector('.banned-affixes-add')?.textContent).toContain('Ban an affix');

    fixture.componentRef.setInput('offerBan', false);
    refresh();
    expect(root().querySelector('.banned-affixes')).toBeNull();
  });

  it('bans from its own search, untracking a goal, and closes back to its link', () => {
    equipped().setImportantAffixes(['Incite', 'Doublestrike']);
    root().querySelector<HTMLButtonElement>('.banned-affixes-add')!.click();
    refresh();
    const input = root().querySelector<HTMLInputElement>('.banned-affixes-search input');
    expect(input).not.toBeNull();
    expect(fixture.componentInstance.describeResult({ name: 'Incite' })).toMatch(/^Tracked: banning it stops tracking it/);

    fixture.componentInstance.onPick({ name: 'Incite' });
    refresh();
    expect(equipped().isBannedAffix('Incite')).toBe(true);
    expect(equipped().isImportantAffix('Incite')).toBe(false);
    expect(chips()).toEqual(['Incite']);
    expect(root().querySelector('.banned-affixes-search')).toBeNull();
    expect(document.activeElement?.classList).toContain('banned-affixes-add');
  });

  it('closes the search on Escape when it is empty', () => {
    root().querySelector<HTMLButtonElement>('.banned-affixes-add')!.click();
    refresh();
    root().querySelector('.banned-affixes-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    refresh();
    expect(root().querySelector('.banned-affixes-search')).toBeNull();
  });

  it('lists the bans in the order made', () => {
    equipped().banAffix('Incite');
    equipped().banAffix('Mystic Incite');
    refresh();
    expect(chips()).toEqual(['Incite', 'Mystic Incite']);
  });

  it('lifts a ban from its chip, moving focus to the next one', () => {
    equipped().banAffix('Incite');
    equipped().banAffix('Mystic Incite');
    refresh();

    root().querySelector<HTMLButtonElement>('.banned-affix-unban[aria-label="Unban Incite"]')!.click();
    refresh();
    expect(equipped().isBannedAffix('Incite')).toBe(false);
    expect(chips()).toEqual(['Mystic Incite']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Unban Mystic Incite');

    root().querySelector<HTMLButtonElement>('.banned-affix-unban')!.click();
    refresh();
    expect(chips()).toEqual([]);
    expect(document.activeElement?.classList).toContain('banned-affixes-add');
  });
});
