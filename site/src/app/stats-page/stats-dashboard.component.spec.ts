import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from '../shared/auth.service';
import { StatsDashboardComponent } from './stats-dashboard.component';
import { SiteDailyRow, StatsResponse } from './stats.model';

const STATS_URL = `${environment.apiBaseUrl}/api/admin/stats`;

function day(dayString: string, overrides: Partial<SiteDailyRow> = {}): SiteDailyRow {
  return { day: dayString, signups: 0, signedIn: 0, buildsCreated: 0, shortLinks: 0, groupsCreated: 0, groupBuildsAdded: 0, reports: 0,
    shoppingBuilds: 0, shoppingPlayers: 0, ...overrides };
}

function response(overrides: Partial<StatsResponse> = {}): StatsResponse {
  return {
    generatedAt: '2026-12-13T15:00:00.000Z',
    days: 90,
    site: {
      totals: { users: 1234, usersWithBuilds: 400, builds: 900, shortLinks: 300, groups: 12, buildsWithProgress: 50, reports: 7 },
      recent: { signedIn7d: 80, signedIn30d: 210, buildsUpdated7d: 33, shoppingListsTicked7d: 9 },
      loginsTrackedSince: '2026-12-12',
      shoppingTrackedSince: '2026-12-12',
      daily: [
        day('2026-12-11', { signups: 2, groupsCreated: 1 }),
        day('2026-12-12', { signups: 3, signedIn: 5, shoppingBuilds: 4, shoppingPlayers: 3 }),
        day('2026-12-13', { signups: 1, signedIn: 6, shoppingBuilds: 2, shoppingPlayers: 2, groupBuildsAdded: 3 })
      ]
    },
    ...overrides
  };
}

describe('StatsDashboardComponent', () => {
  let signedIn: BehaviorSubject<boolean>;
  let user: BehaviorSubject<{ sub: string } | null>;
  let signIn: ReturnType<typeof vi.fn>;
  let http: HttpTestingController;

  beforeEach(() => {
    signedIn = new BehaviorSubject(true);
    user = new BehaviorSubject<{ sub: string } | null>({ sub: 'google-oauth2|42' });
    signIn = vi.fn();
    TestBed.configureTestingModule({
      imports: [StatsDashboardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated$: signedIn, user$: user, signIn } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(StatsDashboardComponent);
    fixture.detectChanges();
    return fixture;
  }

  function text(fixture: ReturnType<typeof render>): string {
    return (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  }

  it('asks a signed-out visitor to sign in, without calling the API', () => {
    signedIn.next(false);
    const fixture = render();

    expect(text(fixture)).toContain('Sign in with the site owner');
    (fixture.nativeElement.querySelector('.stats-message button') as HTMLButtonElement).click();
    expect(signIn).toHaveBeenCalled();
  });

  it('tells an account the API turns away that the page is the owner\'s, with its id to allow', () => {
    const fixture = render();

    http.expectOne(`${STATS_URL}?days=119`).flush({ error: 'Not found.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('only for the site\'s owner');
    expect(fixture.nativeElement.querySelector('.stats-account-id').textContent).toBe('google-oauth2|42');
  });

  it('shows the headline numbers and a chart per series', () => {
    const fixture = render();

    http.expectOne(`${STATS_URL}?days=119`).flush(response());
    fixture.detectChanges();

    const kpis = [...fixture.nativeElement.querySelectorAll('.kpi')].map((kpi: Element) =>
      [...kpi.children].map(part => part.textContent?.trim()));
    expect(kpis[0]).toEqual(['Accounts', '1,234', '400 with a saved build']);
    expect(kpis[1]).toEqual(['Signed in, last 7 days', '80', '210 in the last 30']);

    const cards = [...fixture.nativeElement.querySelectorAll('.chart-card')] as HTMLElement[];
    const signups = cards.find(card => card.querySelector('h3')?.textContent === 'New sign-ups')!;
    expect(signups.querySelector('.chart-card-summary')?.textContent).toBe('6 in 90 days');
    expect(signups.querySelectorAll('path.bar')).toHaveLength(3);
    // Sign-ins are only counted from the day the log starts.
    const signedInCard = cards.find(card => card.querySelector('h3')?.textContent === 'Signed-in players')!;
    expect(signedInCard.querySelectorAll('path.bar')).toHaveLength(2);
    expect(signedInCard.textContent).toContain('Counted since Dec 12');
  });

  it('charts the shopping list from the day its log starts, with group lists alongside', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=119`).flush(response());
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('section[aria-labelledby="stats-shopping"]') as HTMLElement;
    const cards = [...section.querySelectorAll('.chart-card')] as HTMLElement[];
    expect(Object.fromEntries(cards.map(card => [card.querySelector('h3')?.textContent, card.querySelector('.chart-card-summary')?.textContent])))
      .toEqual({
        'Players shopping': '3 on the busiest day',
        'Lists in use': '4 on the busiest day',
        'Group lists started': '1 in 90 days',
        'Builds added to group lists': '3 in 90 days'
      });
    expect(cards[0].querySelectorAll('path.bar')).toHaveLength(2);
    expect(cards[0].textContent).toContain('Counted since Dec 12');
  });

  it('puts the shopping list after accounts and features', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=119`).flush(response());
    fixture.detectChanges();

    const sections = [...fixture.nativeElement.querySelectorAll('section h2')].map((heading: Element) => heading.textContent);
    expect(sections).toEqual(['Overview', 'Accounts and features', 'Shopping list']);
  });

  it('says the shopping list isn\'t counted yet before its log has a day', () => {
    const fixture = render();
    const base = response();
    http.expectOne(`${STATS_URL}?days=119`).flush(response({ site: { ...base.site, shoppingTrackedSince: null } }));
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('section[aria-labelledby="stats-shopping"]') as HTMLElement;
    const players = section.querySelector('.chart-card') as HTMLElement;
    expect(players.querySelector('.chart-card-summary')?.textContent).toBe('Not counted yet');
    expect(players.textContent).toContain('No data for this range yet.');
  });

  it('refetches for the range picked, and again on Refresh', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=119`).flush(response());
    fixture.detectChanges();

    const buttons = [...fixture.nativeElement.querySelectorAll('.stats-controls button')] as HTMLButtonElement[];
    buttons.find(button => button.textContent?.trim() === '30 days')!.click();
    http.expectOne(`${STATS_URL}?days=59`).flush(response({ days: 30 }));
    fixture.detectChanges();

    buttons.find(button => button.textContent?.trim() === 'Refresh')!.click();
    http.expectOne(`${STATS_URL}?days=59`).flush(response({ days: 30 }));
    fixture.detectChanges();
    expect(text(fixture)).toContain('in 30 days');
  });

  it('averages the days fetched from before the range without drawing or totaling them', () => {
    const fixture = render();
    // 119 days ending Dec 13: 29 from before the range, each with 2 sign-ups, and then 1 a day.
    const daily = Array.from({ length: 119 }, (_, i) =>
      day(new Date(Date.UTC(2026, 11, 13 - 118 + i)).toISOString().slice(0, 10), { signups: i < 29 ? 2 : 1 }));
    http.expectOne(`${STATS_URL}?days=119`).flush(response({ days: 119, site: { ...response().site, daily } }));
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('.chart-card') as HTMLElement;
    expect(card.querySelector('.chart-card-summary')?.textContent).toBe('90 in 90 days');
    expect(card.querySelectorAll('path.bar')).toHaveLength(90);
    // Both lines start on the range's first day and stop short of today's partial count.
    const lines = [...card.querySelectorAll('path.trend')].map(line => line.getAttribute('d')!.match(/[ML]/g)!.length);
    expect(lines).toEqual([89, 89]);
    expect(fixture.nativeElement.querySelectorAll('.stats-table tbody tr')).toHaveLength(90);
  });

  it('offers a retry when the API fails', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=119`).flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('The API answered 500.');
    (fixture.nativeElement.querySelector('.stats-message button') as HTMLButtonElement).click();
    http.expectOne(`${STATS_URL}?days=119`).flush(response());
  });
});
