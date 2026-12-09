import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AppModule } from '../app.module';
import { AffixDetails } from '../affixes/affix-ui.service';
import { EquippedService } from '../planner/equipped.service';
import { AffixDetailsComponent } from './affix-details.component';

describe('AffixDetailsComponent', () => {
  let fixture: ComponentFixture<AffixDetailsComponent>;
  const root = () => fixture.nativeElement as HTMLElement;
  const equipped = () => TestBed.inject(EquippedService);
  const button = (label: string) => root().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const refresh = () => {
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  };

  const kineticLore: AffixDetails = {
    name: 'Kinetic Lore', description: '', wikiName: '', affix: 'Kinetic Lore',
    sections: [{
      label: 'Counts toward', parts: [
        { name: 'Force Lore', value: '+20 Equipment', affix: 'Force Lore' },
        { name: 'Physical Lore', value: '+20 Equipment', affix: 'Physical Lore' },
        { name: 'All abilities', value: '+2 Insight' },
      ]
    }],
  };

  function show(details: AffixDetails, actions = true, heading = true) {
    fixture = TestBed.createComponent(AffixDetailsComponent);
    fixture.componentRef.setInput('details', details);
    fixture.componentRef.setInput('actions', actions);
    fixture.componentRef.setInput('heading', heading);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppModule] }).compileComponents();
    vi.spyOn(equipped() as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    equipped().setImportantAffixes([]);
    equipped().setBannedAffixes([]);
  });

  it('tracks and bans the affix from its heading, one or the other', () => {
    show(kineticLore);

    button('Track Kinetic Lore')!.click();
    refresh();
    expect(equipped().isImportantAffix('Kinetic Lore')).toBe(true);
    expect(button('Stop tracking Kinetic Lore')?.getAttribute('aria-pressed')).toBe('true');

    button('Ban Kinetic Lore')!.click();
    refresh();
    expect(equipped().isBannedAffix('Kinetic Lore')).toBe(true);
    expect(equipped().isImportantAffix('Kinetic Lore')).toBe(false);
    expect(button('Track Kinetic Lore')).not.toBeNull();

    button('Unban Kinetic Lore')!.click();
    refresh();
    expect(equipped().isBannedAffix('Kinetic Lore')).toBe(false);
  });

  it('colors each part by its own rank, the banned color over it, and acts on a part alone', () => {
    show({
      ...kineticLore,
      sections: [{ ...kineticLore.sections[0], parts: kineticLore.sections[0].parts.map(part =>
        part.affix === 'Force Lore' ? { ...part, className: 'Best' } : part.affix ? { ...part, className: 'Irrelevant' } : part) }],
    });
    const part = (name: string) => Array.from(root().querySelectorAll('.affix-details-parts li'))
      .find(li => li.querySelector('.affix-details-part-name')?.textContent === name)!;

    expect(part('Force Lore').classList).toContain('Best');
    expect(part('Physical Lore').classList).toContain('Irrelevant');
    expect(part('All abilities').classList).not.toContain('affix-details-part-ranked');

    button('Ban Physical Lore')!.click();
    refresh();
    expect(equipped().isBannedAffix('Physical Lore')).toBe(true);
    expect(equipped().isBannedAffix('Kinetic Lore')).toBe(false);
    expect(part('Physical Lore').classList).toContain('affix-details-part-banned');
  });

  it('offers nothing on a family row, which is many affixes', () => {
    show(kineticLore);
    const family = Array.from(root().querySelectorAll('.affix-details-parts li'))
      .find(li => li.textContent?.includes('All abilities'))!;
    expect(family.querySelector('button')).toBeNull();
  });

  it('puts the actions at the right under a row that already names the affix', () => {
    show(kineticLore, true, false);
    expect(root().querySelector('.affix-details-heading')).toBeNull();
    expect(root().querySelector('.affix-details-unheaded-actions button[aria-label="Track Kinetic Lore"]')).not.toBeNull();
  });

  it('offers no actions where it is not asked to, or for an option granting several affixes', () => {
    show(kineticLore, false);
    expect(root().querySelector('button')).toBeNull();

    show({ ...kineticLore, affix: undefined });
    expect(button('Track Kinetic Lore')).toBeNull();
    expect(button('Track Force Lore')).not.toBeNull();
  });
});
