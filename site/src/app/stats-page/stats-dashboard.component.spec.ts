import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from '../shared/auth.service';
import { formatChange, overallSearchMetrics, StatsDashboardComponent } from './stats-dashboard.component';
import { SiteDailyRow, StatsResponse } from './stats.model';

const STATS_URL = `${environment.apiBaseUrl}/api/admin/stats`;

function day(dayString: string, overrides: Partial<SiteDailyRow> = {}): SiteDailyRow {
  return { day: dayString, signups: 0, signedIn: 0, buildsCreated: 0, shortLinks: 0, groupsCreated: 0, groupBuildsAdded: 0, reports: 0, ...overrides };
}

function response(overrides: Partial<StatsResponse> = {}): StatsResponse {
  return {
    generatedAt: '2026-12-13T15:00:00.000Z',
    days: 90,
    site: {
      totals: { users: 1234, usersWithBuilds: 400, builds: 900, shortLinks: 300, groups: 12, buildsWithProgress: 50, reports: 7 },
      recent: { signedIn7d: 80, signedIn30d: 210, buildsUpdated7d: 33, shoppingListsTicked7d: 9 },
      loginsTrackedSince: '2026-12-12',
      daily: [day('2026-12-11', { signups: 2 }), day('2026-12-12', { signups: 3, signedIn: 5 }), day('2026-12-13', { signups: 1, signedIn: 6 })]
    },
    googleAnalytics: { status: 'not-configured', missing: ['google-service-account-key (secret)', 'GA4_PROPERTY_ID'] },
    searchConsole: {
      status: 'ok',
      fetchedAt: '2026-12-13T14:30:00.000Z',
      data: {
        daily: [
          { day: '2026-12-10', clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
          { day: '2026-12-11', clicks: 0, impressions: 300, ctr: 0, position: 9 }
        ],
        topQueries: [{ query: 'ddo gear planner', clicks: 8, impressions: 40, ctr: 0.2, position: 1.1 }],
        topPages: [{ page: 'https://ddo-gear-planner.com/about.html', clicks: 2, impressions: 30, ctr: 0.0667, position: 7 }]
      }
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

    http.expectOne(`${STATS_URL}?days=90`).flush({ error: 'Not found.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('only for the site\'s owner');
    expect(fixture.nativeElement.querySelector('.stats-account-id').textContent).toBe('google-oauth2|42');
  });

  it('shows the headline numbers, a chart per series, and what Google still needs set up', () => {
    const fixture = render();

    http.expectOne(`${STATS_URL}?days=90`).flush(response());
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

    expect(text(fixture)).toContain('the Worker is missing google-service-account-key (secret), GA4_PROPERTY_ID');
    const ctr = cards.find(card => card.querySelector('h3')?.textContent === 'Click-through rate')!;
    expect(ctr.querySelector('.chart-card-summary')?.textContent).toBe('2.5% overall');
    expect(text(fixture)).toContain('ddo gear planner');
    expect(text(fixture)).toContain('/about.html');
  });

  it('refetches for the range picked, and bypasses the cache on Refresh', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=90`).flush(response());
    fixture.detectChanges();

    const buttons = [...fixture.nativeElement.querySelectorAll('.stats-controls button')] as HTMLButtonElement[];
    buttons.find(button => button.textContent?.trim() === '30 days')!.click();
    http.expectOne(`${STATS_URL}?days=30`).flush(response({ days: 30 }));
    fixture.detectChanges();

    buttons.find(button => button.textContent?.trim() === 'Refresh')!.click();
    http.expectOne(`${STATS_URL}?days=30&refresh=1`).flush(response({ days: 30 }));
    fixture.detectChanges();
    expect(text(fixture)).toContain('in 30 days');
  });

  it('offers a retry when the API fails', () => {
    const fixture = render();
    http.expectOne(`${STATS_URL}?days=90`).flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(text(fixture)).toContain('The API answered 500.');
    (fixture.nativeElement.querySelector('.stats-message button') as HTMLButtonElement).click();
    http.expectOne(`${STATS_URL}?days=90`).flush(response());
  });
});

describe('stats formatting', () => {
  it('describes a change from the 30 days before', () => {
    expect(formatChange(12, 8)).toBe('+50%');
    expect(formatChange(6, 8)).toBe('−25%');
    expect(formatChange(5, 0)).toBe('new');
    expect(formatChange(0, 0)).toBe('–');
  });

  it('takes a range\'s CTR from its totals and its position weighted by impressions', () => {
    expect(overallSearchMetrics([
      { clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
      { clicks: 0, impressions: 300, ctr: 0, position: 9 }
    ])).toEqual({ clicks: 10, impressions: 400, ctr: 0.025, position: 8 });
  });
});
