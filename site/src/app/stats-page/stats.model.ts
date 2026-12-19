// GET /api/admin/stats's answer - mirrors worker/src/routes/admin.ts, which
// owns the shape.

export interface SiteDailyRow {
  day: string;
  signups: number;
  signedIn: number;
  buildsCreated: number;
  shortLinks: number;
  groupsCreated: number;
  groupBuildsAdded: number;
  reports: number;
  /** Saved builds whose shopping list had progress saved that day, and the players they belong to. */
  shoppingBuilds: number;
  shoppingPlayers: number;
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
  shoppingTrackedSince: string | null;
  daily: SiteDailyRow[];
}

export interface StatsResponse {
  generatedAt: string;
  days: number;
  site: SiteStats;
}

/** One point of a daily chart. */
export interface DailyPoint {
  day: string;
  value: number;
}

/** A day marked on every chart: a short label over the plot, and a detail in that day's tooltip. */
export interface ChartEvent {
  /** A UTC day, YYYY-MM-DD. */
  day: string;
  label: string;
  detail: string;
}
