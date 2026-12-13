import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Subscription } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from '../shared/auth.service';
import { DailyChartComponent, shortDay } from './daily-chart.component';
import { DailyPoint, GaCount, GaReport, GscReport, SearchMetrics, SiteDailyRow, SourceResult, StatsResponse } from './stats.model';

export const RANGE_OPTIONS = [30, 90, 180, 365] as const;
const DEFAULT_RANGE = 90;

type PageState = 'loading' | 'signed-out' | 'denied' | 'error' | 'ready';

export interface ChartCard {
  title: string;
  /** The figure under the title: the range's total, or its overall rate. */
  summary: string;
  unit: string;
  points: DailyPoint[];
  kind: 'bar' | 'line';
  format: (value: number) => string;
  maxValue?: number;
  note?: string;
}

export interface Kpi {
  label: string;
  value: string;
  detail: string;
}

export interface CountRow {
  name: string;
  current: string;
  previous: string;
  change: string;
}

export const formatCount = (value: number): string => Math.round(value).toLocaleString('en-US');
export const formatPercent = (value: number): string => `${(value * 100).toFixed(1)}%`;
export const formatDecimal = (value: number): string => value.toFixed(1);

/** "+12%", "−40%", "new" when there was nothing before. */
export function formatChange(current: number, previous: number): string {
  if (previous === 0) {
    return current === 0 ? '–' : 'new';
  }
  const change = Math.round(((current - previous) / previous) * 100);
  return change === 0 ? '0%' : `${change > 0 ? '+' : '−'}${Math.abs(change)}%`;
}

function sum(points: DailyPoint[]): number {
  return points.reduce((total, point) => total + point.value, 0);
}

function series<T extends { day: string }>(rows: T[], value: (row: T) => number): DailyPoint[] {
  return rows.map(row => ({ day: row.day, value: value(row) }));
}

/** CTR over a range is total clicks over total impressions, not the mean of each day's. */
export function overallSearchMetrics(rows: SearchMetrics[]): SearchMetrics {
  const clicks = rows.reduce((total, row) => total + row.clicks, 0);
  const impressions = rows.reduce((total, row) => total + row.impressions, 0);
  const weightedPosition = rows.reduce((total, row) => total + row.position * row.impressions, 0);
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    position: impressions > 0 ? weightedPosition / impressions : 0
  };
}

function countRows(counts: GaCount[]): CountRow[] {
  return counts.map(count => ({
    name: count.name || '(not set)',
    current: formatCount(count.current),
    previous: formatCount(count.previous),
    change: formatChange(count.current, count.previous)
  }));
}

/**
 * The site owner's usage dashboard, at /stats: sign-ups, sign-ins and what
 * players make, from the Worker's own database, and Google Analytics' and
 * Search Console's numbers, which the Worker fetches with a service account.
 * GET /api/admin/stats answers only the accounts listed in the Worker's
 * ADMIN_SUBS; everyone else sees a page that says so. Loaded on first visit
 * (StatsPageComponent), so it costs other pages nothing.
 */
@Component({
  selector: 'app-stats-dashboard',
  standalone: true,
  imports: [DailyChartComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stats-dashboard.component.html',
  styleUrl: './stats-dashboard.component.css'
})
export class StatsDashboardComponent implements OnInit, OnDestroy {
  readonly rangeOptions = RANGE_OPTIONS;
  readonly formatCount = formatCount;
  readonly formatPercent = formatPercent;
  readonly formatDecimal = formatDecimal;

  state: PageState = 'loading';
  days = DEFAULT_RANGE;
  refreshing = false;
  errorMessage = '';
  /** The signed-in account's Auth0 id, shown when it isn't allowed in, to paste into ADMIN_SUBS. */
  accountId: string | null = null;

  response: StatsResponse | null = null;
  kpis: Kpi[] = [];
  siteCharts: ChartCard[] = [];
  siteDaily: SiteDailyRow[] = [];
  ga: SourceResult<GaReport> | null = null;
  gaCharts: ChartCard[] = [];
  gaEvents: CountRow[] = [];
  gaChannels: CountRow[] = [];
  gsc: SourceResult<GscReport> | null = null;
  gscCharts: ChartCard[] = [];

  private readonly subscriptions = new Subscription();
  private request?: Subscription;

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.subscriptions.add(this.auth.user$.subscribe(user => {
      this.accountId = user?.sub ?? null;
      this.cdr.markForCheck();
    }));
    this.subscriptions.add(this.auth.isAuthenticated$.subscribe(isAuthenticated => {
      if (isAuthenticated) {
        this.load(false);
      } else {
        this.request?.unsubscribe();
        this.state = 'signed-out';
        this.cdr.markForCheck();
      }
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.request?.unsubscribe();
  }

  signIn(): void {
    this.auth.signIn();
  }

  setRange(days: number): void {
    if (days !== this.days) {
      this.days = days;
      this.load(false);
    }
  }

  refresh(): void {
    this.load(true);
  }

  load(refresh: boolean): void {
    this.request?.unsubscribe();
    if (this.state === 'ready') {
      this.refreshing = true;
    } else {
      this.state = 'loading';
    }
    this.cdr.markForCheck();
    const query = `days=${this.days}${refresh ? '&refresh=1' : ''}`;
    this.request = this.http.get<StatsResponse>(`${environment.apiBaseUrl}/api/admin/stats?${query}`).subscribe({
      next: response => {
        this.show(response);
        this.state = 'ready';
        this.refreshing = false;
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.refreshing = false;
        if (error.status === 404) {
          this.state = 'denied';
        } else if (error.status === 401) {
          this.state = 'signed-out';
        } else {
          this.state = 'error';
          this.errorMessage = error.status ? `The API answered ${error.status}.` : 'The API could not be reached.';
        }
        this.cdr.markForCheck();
      }
    });
  }

  fetchedAt(source: SourceResult<unknown> | null): string {
    return source?.status === 'ok' ? StatsDashboardComponent.time(source.fetchedAt) : '';
  }

  get updatedAt(): string {
    return this.response ? StatsDashboardComponent.time(this.response.generatedAt) : '';
  }

  private static time(iso: string): string {
    return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  missing(source: SourceResult<unknown> | null): string {
    return source?.status === 'not-configured' ? source.missing.join(', ') : '';
  }

  errorOf(source: SourceResult<unknown> | null): string {
    return source?.status === 'error' ? source.message : '';
  }

  gscQueries(): GscReport['topQueries'] {
    return this.gsc?.status === 'ok' ? this.gsc.data.topQueries : [];
  }

  gscPages(): GscReport['topPages'] {
    return this.gsc?.status === 'ok' ? this.gsc.data.topPages : [];
  }

  pagePath(page: string): string {
    try {
      const url = new URL(page);
      return url.pathname + url.search || '/';
    } catch {
      return page;
    }
  }

  private show(response: StatsResponse): void {
    this.response = response;
    const { site } = response;
    const inRange = `in ${response.days} days`;

    this.kpis = [
      { label: 'Accounts', value: formatCount(site.totals.users), detail: `${formatCount(site.totals.usersWithBuilds)} with a saved build` },
      { label: 'Signed in, last 7 days', value: formatCount(site.recent.signedIn7d), detail: `${formatCount(site.recent.signedIn30d)} in the last 30` },
      { label: 'Saved builds', value: formatCount(site.totals.builds), detail: `${formatCount(site.recent.buildsUpdated7d)} saved this week` },
      { label: 'Shopping progress', value: formatCount(site.totals.buildsWithProgress), detail: `builds ticked off; ${formatCount(site.recent.shoppingListsTicked7d)} this week` },
      { label: 'Group lists', value: formatCount(site.totals.groups), detail: 'shopping lists of several builds' },
      { label: 'Share links', value: formatCount(site.totals.shortLinks), detail: `${formatCount(site.totals.reports)} data reports` }
    ];

    const countCard = (title: string, unit: string, points: DailyPoint[], note?: string): ChartCard =>
      ({ title, unit, points, kind: 'bar', format: formatCount, summary: `${formatCount(sum(points))} ${inRange}`, note });

    const loginsSince = site.loginsTrackedSince;
    const signedInPoints = series(site.daily, row => row.signedIn).filter(point => loginsSince !== null && point.day >= loginsSince);
    this.siteDaily = site.daily;
    this.siteCharts = [
      countCard('New sign-ups', 'sign-ups', series(site.daily, row => row.signups)),
      {
        ...countCard('Signed-in players', 'signed in', signedInPoints,
          loginsSince ? `Counted since ${shortDay(loginsSince)}. Each player once a day.` : 'Counted from the first sign-in after this deploy.'),
        summary: loginsSince ? `${formatCount(site.recent.signedIn30d)} in the last 30 days` : 'Not counted yet'
      },
      countCard('Builds saved', 'new builds', series(site.daily, row => row.buildsCreated), 'New saves only; a deleted build drops out.'),
      countCard('Share links made', 'links', series(site.daily, row => row.shortLinks)),
      countCard('Group lists started', 'lists', series(site.daily, row => row.groupsCreated)),
      countCard('Builds added to group lists', 'builds', series(site.daily, row => row.groupBuildsAdded)),
      countCard('Data reports', 'reports', series(site.daily, row => row.reports))
    ];

    this.ga = response.googleAnalytics;
    if (this.ga.status === 'ok') {
      const daily = this.ga.data.daily;
      this.gaCharts = [
        countCard('Active users', 'active users', series(daily, row => row.activeUsers)),
        countCard('New users', 'new users', series(daily, row => row.newUsers)),
        countCard('Sessions', 'sessions', series(daily, row => row.sessions)),
        countCard('Page views', 'page views', series(daily, row => row.pageViews))
      ];
      // A day's active users don't add up across days; say so rather than print a misleading total.
      this.gaCharts[0].summary = `${formatCount(Math.max(0, ...daily.map(row => row.activeUsers)))} on the busiest day`;
      this.gaEvents = countRows(this.ga.data.events);
      this.gaChannels = countRows(this.ga.data.channels);
    } else {
      this.gaCharts = [];
      this.gaEvents = [];
      this.gaChannels = [];
    }

    this.gsc = response.searchConsole;
    if (this.gsc.status === 'ok') {
      const daily = this.gsc.data.daily;
      const overall = overallSearchMetrics(daily);
      this.gscCharts = [
        countCard('Search clicks', 'clicks', series(daily, row => row.clicks)),
        countCard('Search impressions', 'impressions', series(daily, row => row.impressions)),
        {
          title: 'Click-through rate', unit: 'CTR', kind: 'line', format: formatPercent,
          points: series(daily, row => row.ctr), summary: `${formatPercent(overall.ctr)} overall`
        },
        {
          title: 'Average position', unit: 'average position', kind: 'line', format: formatDecimal,
          points: series(daily, row => row.position), summary: `${formatDecimal(overall.position)} overall`,
          note: 'Lower is better: 1 is the top result.'
        }
      ];
    } else {
      this.gscCharts = [];
    }
  }
}
