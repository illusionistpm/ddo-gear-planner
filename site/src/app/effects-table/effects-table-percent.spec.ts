import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { EquippedService } from '../planner/equipped.service';
import { EffectsTableComponent } from './effects-table.component';

// False Life and False Life (%) are one goal: one row, with the percentage types among its chips.
describe('Tracked affix with a percentage companion', () => {
  let fixture: ComponentFixture<EffectsTableComponent>;
  let equipped: EquippedService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    equipped = TestBed.inject(EquippedService);
    equipped.addImportantAffix('False Life');
    equipped.addExternalAffixValue('False Life', 'Enhancement', 40, 'Enhancements');
    equipped.addExternalAffixValue('False Life (%)', 'Legendary', 10, 'Enhancements');
    fixture = TestBed.createComponent(EffectsTableComponent);
    fixture.detectChanges();
  });

  const text = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, '');
  const rows = () => (Array.from(fixture.nativeElement.querySelectorAll('.tracked-affix-row')) as HTMLElement[])
    .filter(row => text(row.querySelector('.tracked-affix-name')).startsWith('FalseLife'));

  it('shows both on one row, the percent apart from the points', () => {
    expect(rows().length).toBe(1);
    const chips = Array.from(rows()[0].querySelectorAll('.tracked-bonus-label')).map(text);
    expect(chips).toEqual(expect.arrayContaining(['Enhancement:', 'Legendary(%):']));
    const totals = Array.from(rows()[0].querySelectorAll('.tracked-affix-total-value')).map(text);
    expect(totals[0]).toMatch(/^40\/\d+$/);
    expect(totals[1]).toMatch(/^\+10%\/\d+%$/);
  });

  it('stops tracking both when the row is removed', () => {
    (rows()[0].querySelector('.tracked-affix-remove') as HTMLElement).click();
    expect(equipped.getImportantAffixes().size).toBe(0);
  });
});
