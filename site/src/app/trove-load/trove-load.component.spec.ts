import { ApplicationRef, Component, ViewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { UserGearService } from '../planner/user-gear.service';
import { TroveDataDialogComponent, TroveLoadComponent, loadedAgo } from './trove-load.component';

@Component({
  standalone: true,
  imports: [TroveLoadComponent],
  template: `<app-trove-load #trove (loaded)="counts = $event" (cleared)="cleared = true">
    <button type="button" class="host-button" (click)="trove.open()">Load Trove folder…</button>
  </app-trove-load>`
})
class HostComponent {
  @ViewChild('trove') trove!: TroveLoadComponent;
  counts: unknown = null;
  cleared = false;
}

describe('TroveLoadComponent', () => {
  const el = () => fixture.nativeElement as HTMLElement;
  /** The dialog is in <body>, outside the fixture. */
  const doc = () => document.body;
  const render = () => {
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  };
  let fixture: ReturnType<typeof TestBed.createComponent<HostComponent>>;
  const csv = 'SubscriptionHash,Character,Location,Tab,Name\nx,Tester,Inventory,1,Key of Rhukaan Draal\n';

  beforeEach(() => {
    localStorage.removeItem('ddo-user-gear');
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    TroveDataDialogComponent.successMs = 1500;
    TestBed.inject(UserGearService).clear();
  });

  function open(): void {
    el().querySelector<HTMLButtonElement>('.host-button')!.click();
    render();
  }

  async function choose(selector: string, files: File[]): Promise<void> {
    const input = doc().querySelector<HTMLInputElement>(selector)!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    // Not whenStable: it would wait out the timer that closes the dialog after a load.
    await vi.waitFor(() => {
      render();
      expect(doc().querySelector('.trove-load-success, .trove-load-error')).not.toBeNull();
    });
  }

  it('opens from the host\'s button on the steps: where the folder is, with a copy button, then the picker', () => {
    expect(doc().querySelector('.trove-data-dialog')).toBeNull();
    open();

    expect(doc().querySelector('.trove-data-status')?.textContent).toContain('No Trove data loaded yet');
    expect(doc().querySelector('.trove-load-where')?.textContent).toContain('%LOCALAPPDATA%\\DungeonHelperData\\plugins\\Trove');
    expect(doc().querySelector('.trove-folder-copy')?.getAttribute('title')).toBe('Copy the path');
    const click = vi.spyOn(doc().querySelector<HTMLInputElement>('.trove-load-input')!, 'click').mockImplementation(() => {});
    doc().querySelector<HTMLButtonElement>('.trove-load-choose')!.click();
    expect(click).toHaveBeenCalled();
    expect(doc().querySelector('.trove-data-clear')).toBeNull();
  });

  it('loads what was chosen, tells the host how much, says so in green, then closes', async () => {
    TroveDataDialogComponent.successMs = 50;
    open();
    await choose('.trove-load-input', [new File([csv], 'TroveExport.csv')]);

    expect(fixture.componentInstance.counts).toEqual({ items: 1, augments: 0 });
    expect(doc().querySelector('.trove-load-success')?.textContent).toContain('Loaded 1 item and 0 augments');
    expect(doc().querySelector<HTMLButtonElement>('.trove-load-choose')!.disabled).toBe(true);

    await vi.waitFor(() => expect(doc().querySelector('app-trove-data-dialog')).toBeNull());
  });

  it('outlives its button while it says what loaded, as when the host swaps the button out', async () => {
    open();
    await choose('.trove-load-input', [new File([csv], 'TroveExport.csv')]);
    fixture.destroy();

    expect(doc().querySelector('.trove-load-success')).not.toBeNull();
  });

  it('goes with its button otherwise', () => {
    open();
    fixture.destroy();

    expect(doc().querySelector('app-trove-data-dialog')).toBeNull();
  });

  it('says why nothing loaded, and stays open', async () => {
    open();
    await choose('.trove-load-csv-input', [new File(['x'], 'notes.txt')]);

    expect(doc().querySelector('.trove-load-error')?.textContent).toContain('notes.txt isn\'t a Trove file');
    expect(doc().querySelector('.trove-data-dialog')).not.toBeNull();
    expect(fixture.componentInstance.counts).toBeNull();
  });

  it('says what is loaded, offers the latest, and clears it', async () => {
    TestBed.inject(UserGearService).importFromTroveCsv(csv, new Set(['key of rhukaan draal']));
    TestBed.inject(UserGearService).recordImport('TroveExport.csv', { items: 1, augments: 0 });
    open();

    expect(doc().querySelector('.trove-data-status')?.textContent?.replace(/\s+/g, ' '))
      .toContain('1 item and 0 augments from TroveExport.csv, loaded today');
    expect(doc().querySelector('.trove-load-choose')?.textContent).toContain('Load the latest');
    doc().querySelector<HTMLButtonElement>('.trove-data-clear')!.click();
    fixture.detectChanges();

    expect(TestBed.inject(UserGearService).size).toBe(0);
    expect(fixture.componentInstance.cleared).toBe(true);
    expect(doc().querySelector('.trove-data-status')?.textContent).toContain('No Trove data loaded yet');
  });

  it('describes when a file was loaded in plain words', () => {
    const now = new Date(2026, 10, 21, 12);
    expect(loadedAgo(new Date(2026, 10, 21, 8).toISOString(), now)).toBe('today');
    expect(loadedAgo(new Date(2026, 10, 20, 23).toISOString(), now)).toBe('yesterday');
    expect(loadedAgo(new Date(2026, 10, 16, 9).toISOString(), now)).toBe('5 days ago');
  });
});
