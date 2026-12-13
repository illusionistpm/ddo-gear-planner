// GET /api/admin/stats's answer - mirrors worker/src/routes/admin.ts and
// worker/src/google.ts, which own the shape.

export interface SiteDailyRow {
  day: string;
  signups: number;
  signedIn: number;
  buildsCreated: number;
  shortLinks: number;
  groupsCreated: number;
  groupBuildsAdded: number;
  reports: number;
}

export interface SiteStats {
  totals: {
    users: number;
    usersWithBuilds: number;
    builds: number;
    shortLinks: number;
    groups: number;
    buildsWithProgress: number;
    reports: number;
  };
  recent: {
    signedIn7d: number;
    signedIn30d: number;
    buildsUpdated7d: number;
    shoppingListsTicked7d: number;
  };
  loginsTrackedSince: string | null;
  daily: SiteDailyRow[];
}

export interface GaDay {
  day: string;
  activeUsers: number;
  newUsers: number;
  sessions: number;
  pageViews: number;
}

export interface GaCount {
  name: string;
  current: number;
  previous: number;
}

export interface GaReport {
  daily: GaDay[];
  events: GaCount[];
  channels: GaCount[];
}

export interface SearchMetrics {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscReport {
  daily: (SearchMetrics & { day: string })[];
  topQueries: (SearchMetrics & { query: string })[];
  topPages: (SearchMetrics & { page: string })[];
}

export type SourceResult<T> =
  | { status: 'ok'; fetchedAt: string; data: T }
  | { status: 'not-configured'; missing: string[] }
  | { status: 'error'; message: string };

export interface StatsResponse {
  generatedAt: string;
  days: number;
  site: SiteStats;
  googleAnalytics: SourceResult<GaReport>;
  searchConsole: SourceResult<GscReport>;
}

/** One point of a daily chart. */
export interface DailyPoint {
  day: string;
  value: number;
}
