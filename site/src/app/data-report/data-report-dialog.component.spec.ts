// "Report a data problem", driven through the rendered planner: opened from
// its entry points (the toolbar, the account menu, an item preview, a slot's
// suggestions), filled in, and sent to the Worker, whose answer is faked.

import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { environment } from '../../environments/environment';
import { AppModule } from '../app.module';
import { QueryParamsService } from '../build/query-params.service';
import { GearDbService } from '../gear/gear-db.service';
import { Item } from '../gear/item';
import { ItemPreviewComponent } from '../item-preview/item-preview.component';
import { ItemPreviewController } from '../item-preview/item-preview-controller';
import { MainComponent } from '../main/main.component';
import { EquippedService } from '../planner/equipped.service';
import { AuthService } from '../shared/auth.service';
import { SuggestionDrawerService } from '../suggestion-drawer/suggestion-drawer.service';
import { DataReportService } from './data-report.service';

describe('Report a data problem', () => {
  const onboardingStateKey = 'ddo-planner-onboarding-state-v1';
  const reportsUrl = `${environment.apiBaseUrl}/api/reports`;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    localStorage.setItem(onboardingStateKey, JSON.stringify({ completed: true, dismissed: true }));
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [provideHttpClientTesting()]
    }).compileComponents();
    // The real (Auth0) AuthService never resolves isLoading$ synchronously, which keeps the planner unrendered.
    TestBed.overrideProvider(AuthService, {
      useValue: {
        isAuthenticated$: of(false), user$: of(null), isLoading$: of(false),
        signIn: () => { }, signOut: () => { }
      }
    });
  });

  beforeEach(() => {
    TestBed.inject(QueryParamsService).updateFromParams(convertToParamMap({}));
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.removeItem(onboardingStateKey);
    httpMock.verify();
  });

  function createMain(): ComponentFixture<MainComponent> {
    // The empty-URL default adds a whole bundle, which would otherwise queue
    // idle-time availability warmup that outlives this TestBed.
    vi.spyOn(TestBed.inject(EquippedService) as any, '_scheduleAvailabilityWarmup').mockReturnValue(undefined);
    const fixture = TestBed.createComponent(MainComponent);
    fixture.detectChanges();
    return fixture;
  }

  function firstItemForSlot(slot: string): Item {
    return TestBed.inject(GearDbService).getGearBySlot(slot)[0];
  }

  /** The dialog is loaded on demand: wait for the import, then render. */
  async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve));
      fixture.detectChanges();
      await TestBed.inject(ApplicationRef).whenStable();
    }
    fixture.detectChanges();
  }

  /** The first open imports the dialog's chunk, which takes a while: wait for it to render. */
  async function waitForDialog(fixture: ComponentFixture<MainComponent>): Promise<HTMLElement> {
    for (let i = 0; i < 100 && !dialog(fixture); i++) {
      await settle(fixture);
    }
    const opened = dialog(fixture);
    expect(opened).not.toBeNull();
    return opened!;
  }

  function query<T extends Element = HTMLElement>(fixture: ComponentFixture<unknown>, selector: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  }

  function dialog(fixture: ComponentFixture<unknown>): HTMLElement | null {
    return query(fixture, 'app-data-report-dialog');
  }

  function type(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    element.value = value;
    element.dispatchEvent(new Event('input'));
  }

  async function openFromToolbar(fixture: ComponentFixture<MainComponent>): Promise<HTMLElement> {
    query(fixture, 'app-planner-toolbar .data-report-open')!.click();
    return waitForDialog(fixture);
  }

  async function submit(fixture: ComponentFixture<MainComponent>): Promise<void> {
    query<HTMLButtonElement>(fixture, '.data-report-send')!.click();
    await settle(fixture);
  }

  it('opens from the toolbar, offering the build\'s equipped items first', async () => {
    const item = firstItemForSlot('Goggles');
    TestBed.inject(EquippedService).set(item);
    const fixture = createMain();

    const opened = await openFromToolbar(fixture);

    expect(opened.textContent).toContain('Report a data problem');
    const equipped = [...opened.querySelectorAll('.data-report-equipped-item')].map(button => button.textContent!.trim());
    expect(equipped).toContain(item.name);
    expect(opened.querySelector('.data-report-search input')).not.toBeNull();
  });

  it('opens from the account menu', async () => {
    const fixture = createMain();

    query(fixture, '.menu-row-data-report')!.click();

    await waitForDialog(fixture);
  });

  it('sends the chosen item, its stat, the message, the page and the private contact', async () => {
    const item = TestBed.inject(GearDbService).getGearBySlot('Goggles').find(candidate => candidate.affixes.length)!;
    TestBed.inject(EquippedService).set(item);
    const fixture = createMain();
    const opened = await openFromToolbar(fixture);

    const choice = [...opened.querySelectorAll<HTMLButtonElement>('.data-report-equipped-item')]
      .find(button => button.textContent!.trim() === item.name)!;
    choice.click();
    // NgForm registers the stat's newly rendered ngModel a microtask later.
    await settle(fixture);
    expect(query(fixture, '.data-report-chosen-name')!.textContent).toBe(item.name);

    const affix = query<HTMLSelectElement>(fixture, '.data-report-affix')!;
    affix.value = affix.options[1].value;
    affix.dispatchEvent(new Event('change'));
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, '  Wrong value on the wiki.  ');
    type(query<HTMLInputElement>(fixture, '.data-report-contact')!, 'me@example.com');
    fixture.detectChanges();
    await submit(fixture);

    const req = httpMock.expectOne(reportsUrl);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.body).toEqual({
      itemName: item.name,
      slot: 'Goggles',
      affix: affix.options[1].textContent!.trim(),
      message: 'Wrong value on the wiki.',
      pageUrl: document.location.href,
      contact: 'me@example.com'
    });
    req.flush({ id: 1, issueUrl: 'https://github.com/illusionistpm/ddo-gear-planner/issues/329' }, { status: 201, statusText: 'Created' });
    await settle(fixture);

    expect(query(fixture, '.data-report-sent')!.textContent).toContain('Thanks');
    const link = query<HTMLAnchorElement>(fixture, '.data-report-issue-link')!;
    expect(link.href).toBe('https://github.com/illusionistpm/ddo-gear-planner/issues/329');
    expect(link.target).toBe('_blank');
    query(fixture, '.data-report-done')!.click();
    fixture.detectChanges();
    expect(dialog(fixture)).toBeNull();
  });

  it('offers what\'s slotted in the build\'s copy, and its crafting slots with their options', async () => {
    const item = TestBed.inject(GearDbService).getGearBySlot('Weapon').find(candidate => candidate.name === 'Legendary Alchemical Dagger')!;
    const tier1 = item.getCraftingByName('Legendary Alchemical Tier 1')!;
    tier1.selected = tier1.options.find(option => option.getParamDescription())!;
    const tier3 = item.getCraftingByName('Legendary Alchemical Tier 3')!;
    tier3.selected = tier3.options.find(option => option.element === tier1.selected.element && option.addsCrafting.includes('Orange Augment Slot'))!;
    TestBed.inject(EquippedService).set(item);
    const fixture = createMain();
    const opened = await openFromToolbar(fixture);

    [...opened.querySelectorAll<HTMLButtonElement>('.data-report-equipped-item')]
      .find(button => button.textContent!.trim() === item.name)!.click();
    await settle(fixture);

    const stat = query<HTMLSelectElement>(fixture, '.data-report-affix')!;
    const groups = new Map([...stat.querySelectorAll('optgroup')].map(group =>
      [group.label, [...group.querySelectorAll('option')].map(option => option.textContent!.trim())]));
    expect(groups.get('Its own stats')).toEqual(['Enhancement Bonus (Weapon) +15 Enhancement']);
    expect(groups.get('Slotted in its crafting')).toEqual([
      `Legendary Alchemical Tier 1: ${tier1.selected.describe()}`, `Legendary Alchemical Tier 3: ${tier3.selected.describe()}`
    ]);
    // Red is the dagger's own; Tier 3's choice adds Orange, and Green and Purple aren't there.
    expect(groups.get('A crafting slot')).toEqual([
      'Legendary Alchemical Tier 1', 'Legendary Alchemical Tier 2', 'Legendary Alchemical Tier 3', 'Orange Augment Slot', 'Red Augment Slot'
    ]);
    expect(query(fixture, '.data-report-craft-option')).toBeNull();

    const tier2 = [...stat.options].find(option => option.textContent!.trim() === 'Legendary Alchemical Tier 2')!;
    stat.value = tier2.value;
    stat.dispatchEvent(new Event('change'));
    await settle(fixture);
    const craftOption = query<HTMLSelectElement>(fixture, '.data-report-craft-option')!;
    expect(craftOption.options.length).toBeGreaterThan(2);
    craftOption.value = craftOption.options[1].value;
    craftOption.dispatchEvent(new Event('change'));
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, 'Wrong value.');
    fixture.detectChanges();
    await submit(fixture);

    const req = httpMock.expectOne(reportsUrl);
    expect(req.request.body.affix).toBe(`Legendary Alchemical Tier 2: ${craftOption.options[1].textContent!.trim()}`);
    req.flush({ id: 1 }, { status: 201, statusText: 'Created' });
    await settle(fixture);
  });

  it('needs a message before it sends anything', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);

    await submit(fixture);

    httpMock.expectNone(reportsUrl);
    expect(query(fixture, '.list-dialog-error')!.textContent).toContain('Say what\'s wrong');
  });

  it('sends a report about no item at all', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);

    query<HTMLInputElement>(fixture, '.data-report-not-item')!.click();
    fixture.detectChanges();
    expect(query(fixture, '.data-report-search')).toBeNull();
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, 'A quest is missing.');
    await submit(fixture);

    const req = httpMock.expectOne(reportsUrl);
    expect(req.request.body).toEqual({ message: 'A quest is missing.', pageUrl: document.location.href });
    req.flush({ id: 2 }, { status: 201, statusText: 'Created' });
    await settle(fixture);

    // No issue opened in time: thanks, with nothing to follow.
    expect(query(fixture, '.data-report-sent')!.textContent).toContain('Thanks');
    expect(query(fixture, '.data-report-issue-link')).toBeNull();
  });

  it('links only to one of the project\'s own issues', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, 'Something is off.');
    await submit(fixture);

    httpMock.expectOne(reportsUrl).flush({ id: 4, issueUrl: 'https://evil.test/issues/1' }, { status: 201, statusText: 'Created' });
    await settle(fixture);

    expect(query(fixture, '.data-report-sent')).not.toBeNull();
    expect(query(fixture, '.data-report-issue-link')).toBeNull();
  });

  it('says so when the report fails, keeps what was typed, and sends it again', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, 'Something is off.');
    await submit(fixture);

    httpMock.expectOne(reportsUrl).flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    await settle(fixture);

    expect(query(fixture, '.data-report-error')!.textContent).toContain('couldn\'t be sent');
    expect(query<HTMLTextAreaElement>(fixture, '.data-report-message')!.value).toBe('Something is off.');
    expect(query(fixture, '.data-report-send')!.textContent!.trim()).toBe('Try again');

    await submit(fixture);
    httpMock.expectOne(reportsUrl).flush({ id: 3 }, { status: 201, statusText: 'Created' });
    await settle(fixture);
    expect(query(fixture, '.data-report-sent')).not.toBeNull();
  });

  it('explains the hourly limit when the Worker refuses with 429', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);
    type(query<HTMLTextAreaElement>(fixture, '.data-report-message')!, 'Another one.');
    await submit(fixture);

    httpMock.expectOne(reportsUrl).flush({ error: 'Too many' }, { status: 429, statusText: 'Too Many Requests' });
    await settle(fixture);

    expect(query(fixture, '.data-report-error')!.textContent).toContain('last hour');
  });

  it('closes on Cancel', async () => {
    const fixture = createMain();
    await openFromToolbar(fixture);

    query(fixture, '.data-report-cancel')!.click();
    fixture.detectChanges();

    expect(dialog(fixture)).toBeNull();
  });

  it('starts with the item an item preview shows', async () => {
    const fixture = createMain();
    const item = firstItemForSlot('Cloak');
    const preview = TestBed.createComponent(ItemPreviewComponent);
    const controller = new ItemPreviewController();
    controller.show(item, [item], 0);
    preview.componentRef.setInput('preview', controller);
    preview.detectChanges();

    query(preview, '.preview-report')!.click();
    await waitForDialog(fixture);

    expect(query(fixture, '.data-report-chosen-name')!.textContent).toBe(item.name);
    expect(query(fixture, '.data-report-chosen-slot')!.textContent).toBe('Cloak');
    preview.destroy();
  });

  it('starts with the slot of the suggestions it was opened from', async () => {
    const fixture = createMain();
    TestBed.inject(SuggestionDrawerService).openSlot('Ring2');
    fixture.detectChanges();

    query(fixture, '.suggestion-drawer .drawer-report')!.click();
    await waitForDialog(fixture);

    expect(query(fixture, '.data-report-chosen-name')).toBeNull();
    expect(query<HTMLSelectElement>(fixture, '.data-report-slot')!.value).toBe('Ring');
  });

  it('stays closed when closed while it loads', async () => {
    const fixture = createMain();
    const reports = TestBed.inject(DataReportService);

    const opening = reports.open({}, 'toolbar');
    reports.close();
    await opening;
    await settle(fixture);

    expect(dialog(fixture)).toBeNull();
  });
});
