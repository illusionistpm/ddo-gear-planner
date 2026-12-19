import { describe, expect, it } from 'vitest';
import { AuthenticatedUser, Env } from '../src/auth';
import { handleGetStats, parseDays, readSiteStats, StatsResponse } from '../src/routes/admin';
import { createFakeKv } from './fakes';
import { SqliteD1 } from './sqlite-d1';

const NOW = new Date('2026-12-13T15:00:00Z');
const OWNER: AuthenticatedUser = { sub: 'google-oauth2|owner' };

function seed(d1: SqliteD1): void {
  const user = (id: string, createdAt: string, lastLoginAt: string) =>
    d1.exec('INSERT INTO users (id, auth0_sub, created_at, last_login_at) VALUES (?, ?, ?, ?)', id, `sub|${id}`, createdAt, lastLoginAt);
  user('u1', '2026-12-11T10:00:00.000Z', '2026-12-13T09:00:00.000Z');
  user('u2', '2026-12-11T23:59:59.000Z', '2026-12-11T23:59:59.000Z');
  user('u3', '2026-12-13T01:00:00.000Z', '2026-12-13T01:00:00.000Z');
  // Signed up long before the window, last seen 20 days ago.
  user('u4', '2025-01-01T00:00:00.000Z', '2026-11-23T12:00:00.000Z');

  d1.exec('INSERT INTO user_logins (day, user_id) VALUES (?, ?), (?, ?), (?, ?)',
    '2026-12-12', 'u1', '2026-12-13', 'u1', '2026-12-13', 'u3');

  const build = (id: string, owner: string, createdAt: string) =>
    d1.exec('INSERT INTO builds (id, short_id, owner_user_id, name, blob, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, `s${id}`, owner, id, 'blob', createdAt, createdAt);
  build('b1', 'u1', '2026-12-12T10:00:00.000Z');
  build('b2', 'u1', '2026-12-13T10:00:00.000Z');
  build('b3', 'u4', '2025-02-01T10:00:00.000Z');

  d1.exec('INSERT INTO shortlinks (short_id, blob, created_at) VALUES (?, ?, ?)', 'l1', 'x', '2026-12-13T05:00:00.000Z');
  d1.exec('INSERT INTO build_progress (build_id, owner_user_id, updated_at, write_day) VALUES (?, ?, ?, ?)',
    'b1', 'u1', '2026-12-13T05:00:00.000Z', '2026-12-13');
  // u1 shopped two builds on the 13th, one on the 12th; b3 is a deleted build's day, kept.
  d1.exec('INSERT INTO shopping_days (day, build_id, user_id) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?)',
    '2026-12-12', 'b1', 'u1', '2026-12-13', 'b1', 'u1', '2026-12-13', 'b2', 'u1', '2026-12-13', 'gone', 'u3');
}

describe('readSiteStats', () => {
  it('counts each series per UTC day, with a zero for every quiet day in the window', async () => {
    const d1 = new SqliteD1();
    seed(d1);

    const stats = await readSiteStats(d1.asD1(), 7, NOW);

    expect(stats.daily.map(row => row.day)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'
    ]);
    const byDay = Object.fromEntries(stats.daily.map(row => [row.day, row]));
    expect(byDay['2026-12-11']).toMatchObject({ signups: 2, signedIn: 0, buildsCreated: 0 });
    expect(byDay['2026-12-12']).toMatchObject({ signups: 0, signedIn: 1, buildsCreated: 1 });
    expect(byDay['2026-12-13']).toMatchObject({ signups: 1, signedIn: 2, buildsCreated: 1, shortLinks: 1 });
    expect(byDay['2026-12-12']).toMatchObject({ shoppingBuilds: 1, shoppingPlayers: 1 });
    expect(byDay['2026-12-13']).toMatchObject({ shoppingBuilds: 3, shoppingPlayers: 2 });
    expect(byDay['2026-12-07']).toEqual({
      day: '2026-12-07', signups: 0, signedIn: 0, buildsCreated: 0, shortLinks: 0, groupsCreated: 0, groupBuildsAdded: 0, reports: 0,
      shoppingBuilds: 0, shoppingPlayers: 0
    });
  });

  it('reports totals, recent activity from last_login_at, and when login days start', async () => {
    const d1 = new SqliteD1();
    seed(d1);

    const stats = await readSiteStats(d1.asD1(), 7, NOW);

    expect(stats.totals).toEqual({
      users: 4, usersWithBuilds: 2, builds: 3, shortLinks: 1, groups: 0, buildsWithProgress: 1, reports: 0
    });
    expect(stats.recent).toEqual({ signedIn7d: 3, signedIn30d: 4, buildsUpdated7d: 2, shoppingListsTicked7d: 1 });
    expect(stats.loginsTrackedSince).toBe('2026-12-12');
    expect(stats.shoppingTrackedSince).toBe('2026-12-12');
  });

  it('works on an empty database', async () => {
    const stats = await readSiteStats(new SqliteD1().asD1(), 7, NOW);

    expect(stats.totals.users).toBe(0);
    expect(stats.loginsTrackedSince).toBeNull();
    expect(stats.shoppingTrackedSince).toBeNull();
    expect(stats.daily).toHaveLength(7);
  });
});

describe('parseDays', () => {
  it('defaults, and clamps to a week through a year', () => {
    expect(parseDays(null)).toBe(90);
    expect(parseDays('abc')).toBe(90);
    expect(parseDays('1')).toBe(7);
    expect(parseDays('30')).toBe(30);
    expect(parseDays('5000')).toBe(365);
  });
});

describe('handleGetStats', () => {
  function makeEnv(extra: Partial<Env> = {}): Env {
    const d1 = new SqliteD1();
    seed(d1);
    return { DB: d1.asD1(), BUILD_CACHE: createFakeKv(), ADMIN_SUBS: ' auth0|other , google-oauth2|owner', ...extra } as Env;
  }

  it('404s for a signed-in account that is not listed, and when nobody is', async () => {
    const request = new Request('https://api.test/api/admin/stats');

    expect((await handleGetStats(request, { sub: 'google-oauth2|player' }, makeEnv())).status).toBe(404);
    expect((await handleGetStats(request, OWNER, makeEnv({ ADMIN_SUBS: undefined }))).status).toBe(404);
  });

  it('answers a listed account with the site numbers and the window asked for', async () => {
    const response = await handleGetStats(new Request('https://api.test/api/admin/stats?days=14'), OWNER, makeEnv());

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json() as StatsResponse;
    expect(body.days).toBe(14);
    expect(body.site.daily).toHaveLength(14);
    expect(body.site.totals.users).toBe(4);
    expect(Object.keys(body).sort()).toEqual(['days', 'generatedAt', 'site']);
  });

});
