import { AuthenticatedUser, Env } from '../auth';
import { errorResponse, jsonResponse } from '../http';

// GET /api/admin/stats: the site owner's usage dashboard (the site's /stats
// page). Only accounts whose Auth0 `sub` is listed in the ADMIN_SUBS secret
// may read it; anyone else, signed in or not, gets the same 404 as a path
// that doesn't exist. Counts only - no emails, names or ids leave here.
//
// Every number is read live from D1 on each request: a handful of indexed
// COUNTs. (It also read Google Analytics and Search Console once; that
// never got working credentials and was taken out.)

export const DEFAULT_DAYS = 90;
export const MIN_DAYS = 7;
export const MAX_DAYS = 365;

export function isAdmin(user: AuthenticatedUser, env: Env): boolean {
  const admins = (env.ADMIN_SUBS ?? '').split(',').map(sub => sub.trim()).filter(sub => sub.length > 0);
  return admins.includes(user.sub);
}

export interface DailyRow {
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
    /** By users.last_login_at: accurate for "within the last N days", unlike a per-day count of it. */
    signedIn7d: number;
    signedIn30d: number;
    buildsUpdated7d: number;
    shoppingListsTicked7d: number;
  };
  /** The first day user_logins has a row for, or null - the signed-in series starts there. */
  loginsTrackedSince: string | null;
  /** The first day shopping_days has a row for, or null - the shopping series start there. */
  shoppingTrackedSince: string | null;
  daily: DailyRow[];
}

export interface StatsResponse {
  generatedAt: string;
  days: number;
  site: SiteStats;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Every UTC day from `start` through `end`, inclusive. */
function dayRange(start: string, end: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86_400_000) {
    days.push(isoDay(new Date(t)));
  }
  return days;
}

async function countByDay(db: D1Database, sql: string, since: string): Promise<Map<string, number>> {
  const { results } = await db.prepare(sql).bind(since).all<{ day: string; n: number }>();
  return new Map((results ?? []).map(row => [row.day, Number(row.n)]));
}

async function count(db: D1Database, sql: string, ...args: unknown[]): Promise<number> {
  const row = await db.prepare(sql).bind(...args).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function readSiteStats(db: D1Database, days: number, now: Date = new Date()): Promise<SiteStats> {
  const today = isoDay(now);
  const since = isoDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const since7 = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString();

  // Timestamps are ISO strings, so their first ten characters are the UTC day.
  const [
    signups, signedIn, buildsCreated, shortLinks, groupsCreated, groupBuildsAdded, reports,
    users, usersWithBuilds, builds, shortLinkTotal, groups, buildsWithProgress, reportTotal,
    signedIn7d, signedIn30d, buildsUpdated7d, shoppingListsTicked7d, firstLogin,
    shoppingBuilds, shoppingPlayers, firstShoppingDay
  ] = await Promise.all([
    countByDay(db, 'SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY day', since),
    countByDay(db, 'SELECT day, COUNT(*) AS n FROM user_logins WHERE day >= ? GROUP BY day', since),
    countByDay(db, 'SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM builds WHERE created_at >= ? GROUP BY day', since),
    countByDay(db, 'SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM shortlinks WHERE created_at >= ? GROUP BY day', since),
    countByDay(db, 'SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM groups WHERE created_at >= ? GROUP BY day', since),
    countByDay(db, 'SELECT substr(added_at, 1, 10) AS day, COUNT(*) AS n FROM group_builds WHERE added_at >= ? GROUP BY day', since),
    countByDay(db, 'SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM data_reports WHERE created_at >= ? GROUP BY day', since),
    count(db, 'SELECT COUNT(*) AS n FROM users'),
    count(db, 'SELECT COUNT(DISTINCT owner_user_id) AS n FROM builds'),
    count(db, 'SELECT COUNT(*) AS n FROM builds'),
    count(db, 'SELECT COUNT(*) AS n FROM shortlinks'),
    count(db, 'SELECT COUNT(*) AS n FROM groups'),
    count(db, 'SELECT COUNT(*) AS n FROM build_progress'),
    count(db, 'SELECT COUNT(*) AS n FROM data_reports'),
    count(db, 'SELECT COUNT(*) AS n FROM users WHERE last_login_at >= ?', since7),
    count(db, 'SELECT COUNT(*) AS n FROM users WHERE last_login_at >= ?', since30),
    count(db, 'SELECT COUNT(*) AS n FROM builds WHERE updated_at >= ?', since7),
    count(db, 'SELECT COUNT(*) AS n FROM build_progress WHERE updated_at >= ?', since7),
    db.prepare('SELECT MIN(day) AS day FROM user_logins').first<{ day: string | null }>(),
    countByDay(db, 'SELECT day, COUNT(*) AS n FROM shopping_days WHERE day >= ? GROUP BY day', since),
    countByDay(db, 'SELECT day, COUNT(DISTINCT user_id) AS n FROM shopping_days WHERE day >= ? GROUP BY day', since),
    db.prepare('SELECT MIN(day) AS day FROM shopping_days').first<{ day: string | null }>()
  ]);

  return {
    totals: { users, usersWithBuilds, builds, shortLinks: shortLinkTotal, groups, buildsWithProgress, reports: reportTotal },
    recent: { signedIn7d, signedIn30d, buildsUpdated7d, shoppingListsTicked7d },
    loginsTrackedSince: firstLogin?.day ?? null,
    shoppingTrackedSince: firstShoppingDay?.day ?? null,
    daily: dayRange(since, today).map(day => ({
      day,
      signups: signups.get(day) ?? 0,
      signedIn: signedIn.get(day) ?? 0,
      buildsCreated: buildsCreated.get(day) ?? 0,
      shortLinks: shortLinks.get(day) ?? 0,
      groupsCreated: groupsCreated.get(day) ?? 0,
      groupBuildsAdded: groupBuildsAdded.get(day) ?? 0,
      reports: reports.get(day) ?? 0,
      shoppingBuilds: shoppingBuilds.get(day) ?? 0,
      shoppingPlayers: shoppingPlayers.get(day) ?? 0
    }))
  };
}

export function parseDays(value: string | null): number {
  const days = Number(value);
  if (!value || !Number.isInteger(days)) {
    return DEFAULT_DAYS;
  }
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, days));
}

export async function handleGetStats(request: Request, user: AuthenticatedUser, env: Env): Promise<Response> {
  if (!isAdmin(user, env)) {
    return errorResponse(404, 'Not found.');
  }
  const url = new URL(request.url);
  const days = parseDays(url.searchParams.get('days'));
  const body: StatsResponse = { generatedAt: new Date().toISOString(), days, site: await readSiteStats(env.DB, days) };
  return jsonResponse(body, { headers: { 'Cache-Control': 'no-store' } });
}
