import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Subscription } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from '../shared/auth.service';
import { DailyChartComponent, shortDay, TREND_WINDOWS } from './daily-chart.component';
import { STATS_EVENTS } from './stats-events';
import { DailyPoint, SiteDailyRow, StatsResponse } from './stats.model';

export const RANGE_OPTIONS = [30, 90, 180, 365] as const;
const DEFAULT_RANGE = 90;
/** The most days the API answers with (MAX_DAYS in worker/src/routes/admin.ts). */
const MAX_DAYS = 365;
/** Days fetched from before the range, so the longest average is there from its first day on. */
const LEAD_DAYS = Math.max(...TREND_WINDOWS) - 1;

type PageState = 'loading' | 'signed-out' | 'denied' | 'error' | 'ready';

export interface ChartCard {
  title: string;
  /** The figure under the title: the range's total, or its busiest day. */
  summary: string;
  unit: string;
  points: DailyPoint[];
  /** The days before the range, for the averages only. */
  lead: DailyPoint[];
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

export const formatCount = (value: number): string => Math.round(value).toLocaleString('en-US');

function sum(points: DailyPoint[]): number {
  return points.reduce((total, point) => total + point.value, 0);
}

function busiest(points: DailyPoint[]): number {
  return Math.max(0, ...points.map(point => point.value));
}

function series<T extends { day: string }>(rows: T[], value: (row: T) => number): DailyPoint[] {
  return rows.map(row => ({ day: row.day, value: value(row) }));
}

/** A series counted only from the day its log starts: none of it before, when that day is null. */
function since(points: DailyPoint[], first: string | null): DailyPoint[] {
  return first === null ? [] : points.filter(point => point.day >= first);
}

/**
 * The site owner's usage dashboard, at /stats: sign-ups, sign-ins, what
 * players make and how much the shopping list is used, all from the Worker's
 * own database. GET /api/admin/stats answers only the accounts listed in the
 * Worker's ADMIN_SUBS; everyone else sees a page that says so. Loaded on
 * first visit (StatsPageComponent), so it costs other pages nothing.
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
  readonly events = STATS_EVENTS;

  state: PageState = 'loading';
  days = DEFAULT_RANGE;
  refreshing = false;
  errorMessage = '';
  /** The signed-in account's Auth0 id, shown when it isn't allowed in, to paste into ADMIN_SUBS. */
  accountId: string | null = null;

  response: StatsResponse | null = null;
  kpis: Kpi[] = [];
  siteCharts: ChartCard[] = [];
  shoppingCharts: ChartCard[] = [];
  siteDaily: SiteDailyRow[] = [];
  /** The UTC day the answer was made in, still being counted. */
  today: string | null = null;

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
        this.load();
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
      this.load();
    }
  }

  load(): void {
    this.request?.unsubscribe();
    if (this.state === 'ready') {
      this.refreshing = true;
    } else {
      this.state = 'loading';
    }
    this.cdr.markForCheck();
    const days = this.days;
    const fetched = Math.min(MAX_DAYS, days + LEAD_DAYS);
    this.request = this.http.get<StatsResponse>(`${environment.apiBaseUrl}/api/admin/stats?days=${fetched}`).subscribe({
      next: response => {
        this.show(response, days);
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

  get updatedAt(): string {
    return this.response
      ? new Date(this.response.generatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : '';
  }

  private show(response: StatsResponse, days: number): void {
    this.response = response;
    this.today = response.generatedAt.slice(0, 10);
    const { site } = response;
    const inRange = `in ${days} days`;
    this.siteDaily = site.daily.slice(-days);
    const rangeStart = this.siteDaily[0]?.day ?? '';

    this.kpis = [
      { label: 'Accounts', value: formatCount(site.totals.users), detail: `${formatCount(site.totals.usersWithBuilds)} with a saved build` },
      { label: 'Signed in, last 7 days', value: formatCount(site.recent.signedIn7d), detail: `${formatCount(site.recent.signedIn30d)} in the last 30` },
      { label: 'Saved builds', value: formatCount(site.totals.builds), detail: `${formatCount(site.recent.buildsUpdated7d)} saved this week` },
      { label: 'Shopping progress', value: formatCount(site.totals.buildsWithProgress), detail: `builds ticked off; ${formatCount(site.recent.shoppingListsTicked7d)} this week` },
      { label: 'Group lists', value: formatCount(site.totals.groups), detail: 'shopping lists of several builds' },
      { label: 'Share links', value: formatCount(site.totals.shortLinks), detail: `${formatCount(site.totals.reports)} data reports` }
    ];

    const countCard = (title: string, unit: string, all: DailyPoint[], note?: string): ChartCard => {
      const points = all.filter(point => point.day >= rangeStart);
      const lead = all.filter(point => point.day < rangeStart);
      return { title, unit, points, lead, kind: 'bar', format: formatCount, summary: `${formatCount(sum(points))} ${inRange}`, note };
    };
    // For a count of who, which doesn't add up across days: the same player shops on many.
    const peopleCard = (title: string, unit: string, all: DailyPoint[], note: string, notYet: string): ChartCard => {
      const card = countCard(title, unit, all, note);
      return { ...card, summary: card.points.length > 0 ? `${formatCount(busiest(card.points))} on the busiest day` : notYet };
    };

    const loginsSince = site.loginsTrackedSince;
    this.siteCharts = [
      countCard('New sign-ups', 'sign-ups', series(site.daily, row => row.signups)),
      {
        ...countCard('Signed-in players', 'signed in', since(series(site.daily, row => row.signedIn), loginsSince),
          loginsSince ? `Counted since ${shortDay(loginsSince)}. Each player once a day.` : 'Counted from the first sign-in after this deploy.'),
        summary: loginsSince ? `${formatCount(site.recent.signedIn30d)} in the last 30 days` : 'Not counted yet'
      },
      countCard('Builds saved', 'new builds', series(site.daily, row => row.buildsCreated), 'New saves only; a deleted build drops out.'),
      countCard('Share links made', 'links', series(site.daily, row => row.shortLinks)),
      countCard('Data reports', 'reports', series(site.daily, row => row.reports))
    ];

    const shoppingSince = site.shoppingTrackedSince;
    const counted = shoppingSince ? `Counted since ${shortDay(shoppingSince)}.` : 'Counted from the first list saved after this deploy.';
    this.shoppingCharts = [
      peopleCard('Players shopping', 'players', since(series(site.daily, row => row.shoppingPlayers), shoppingSince),
        `${counted} Players who saved progress on a list that day.`, 'Not counted yet'),
      peopleCard('Lists in use', 'lists', since(series(site.daily, row => row.shoppingBuilds), shoppingSince),
        `${counted} Saved builds whose list had progress saved that day.`, 'Not counted yet'),
      countCard('Group lists started', 'lists', series(site.daily, row => row.groupsCreated)),
      countCard('Builds added to group lists', 'builds', series(site.daily, row => row.groupBuildsAdded))
    ];
  }
}
