import { decodeJwt, importSPKI, jwtVerify } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { AuthenticatedUser, Env } from '../src/auth';
import { handleGetStats, parseDays, readGoogleStats, readSiteStats, StatsResponse } from '../src/routes/admin';
import { createFakeKv } from './fakes';
import { TEST_APP_KEY_PKCS8, TEST_APP_PUBLIC_KEY } from './github-app-key';
import { SqliteD1 } from './sqlite-d1';

const NOW = new Date('2026-12-13T15:00:00Z');
const OWNER: AuthenticatedUser = { sub: 'google-oauth2|owner' };
const SERVICE_ACCOUNT = JSON.stringify({ client_email: 'stats@project.iam.gserviceaccount.com', private_key: TEST_APP_KEY_PKCS8 });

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
    expect(byDay['2026-12-07']).toEqual({
      day: '2026-12-07', signups: 0, signedIn: 0, buildsCreated: 0, shortLinks: 0, groupsCreated: 0, groupBuildsAdded: 0, reports: 0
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
  });

  it('works on an empty database', async () => {
    const stats = await readSiteStats(new SqliteD1().asD1(), 7, NOW);

    expect(stats.totals.users).toBe(0);
    expect(stats.loginsTrackedSince).toBeNull();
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

function googleFetch() {
  return vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'ya29.token' }));
    }
    if (url.includes('analyticsdata.googleapis.com')) {
      return new Response(JSON.stringify({
        reports: [
          { rows: [
            { dimensionValues: [{ value: '20261213' }], metricValues: [{ value: '5' }, { value: '2' }, { value: '7' }, { value: '30' }] },
            { dimensionValues: [{ value: '20261212' }], metricValues: [{ value: '4' }, { value: '1' }, { value: '6' }, { value: '20' }] }
          ] },
          { rows: [
            { dimensionValues: [{ value: 'shopping_list_open' }, { value: 'current' }], metricValues: [{ value: '12' }] },
            { dimensionValues: [{ value: 'shopping_list_open' }, { value: 'previous' }], metricValues: [{ value: '8' }] },
            { dimensionValues: [{ value: 'page_view' }, { value: 'current' }], metricValues: [{ value: '300' }] }
          ] },
          { rows: [
            { dimensionValues: [{ value: 'Organic Search' }, { value: 'current' }], metricValues: [{ value: '40' }] }
          ] }
        ]
      }));
    }
    if (url.includes('searchAnalytics/query')) {
      const body = JSON.parse(String(init?.body)) as { dimensions: string[] };
      const key = body.dimensions[0] === 'date' ? '2026-12-10' : body.dimensions[0] === 'query' ? 'ddo gear planner' : 'https://ddo-gear-planner.com/';
      return new Response(JSON.stringify({ rows: [{ keys: [key], clicks: 3, impressions: 60, ctr: 0.05, position: 4.2 }] }));
    }
    return new Response('unexpected', { status: 500 });
  });
}

describe('readGoogleStats', () => {
  it('says what is missing when nothing is configured, without calling Google', async () => {
    const fetcher = googleFetch();

    const stats = await readGoogleStats({} as Env, 30, fetcher as unknown as typeof fetch, NOW);

    expect(stats.googleAnalytics).toEqual({ status: 'not-configured', missing: ['google-service-account-key (secret)', 'GA4_PROPERTY_ID'] });
    expect(stats.searchConsole).toEqual({ status: 'not-configured', missing: ['google-service-account-key (secret)', 'GSC_SITE_URL'] });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('signs a read-only token request as the service account and shapes both reports', async () => {
    const fetcher = googleFetch();
    const env = { 'google-service-account-key': SERVICE_ACCOUNT, GA4_PROPERTY_ID: '123456', GSC_SITE_URL: 'sc-domain:ddo-gear-planner.com' } as Env;

    const stats = await readGoogleStats(env, 30, fetcher as unknown as typeof fetch, NOW);

    const tokenBody = new URLSearchParams(String(fetcher.mock.calls[0][1]?.body));
    const assertion = tokenBody.get('assertion')!;
    await jwtVerify(assertion, await importSPKI(TEST_APP_PUBLIC_KEY, 'RS256'), { audience: 'https://oauth2.googleapis.com/token' });
    expect(decodeJwt(assertion)).toMatchObject({
      iss: 'stats@project.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly'
    });

    expect(stats.googleAnalytics.status).toBe('ok');
    if (stats.googleAnalytics.status === 'ok') {
      expect(stats.googleAnalytics.data.daily).toEqual([
        { day: '2026-12-12', activeUsers: 4, newUsers: 1, sessions: 6, pageViews: 20 },
        { day: '2026-12-13', activeUsers: 5, newUsers: 2, sessions: 7, pageViews: 30 }
      ]);
      expect(stats.googleAnalytics.data.events).toEqual([
        { name: 'page_view', current: 300, previous: 0 },
        { name: 'shopping_list_open', current: 12, previous: 8 }
      ]);
      expect(stats.googleAnalytics.data.channels).toEqual([{ name: 'Organic Search', current: 40, previous: 0 }]);
    }
    expect(stats.searchConsole.status).toBe('ok');
    if (stats.searchConsole.status === 'ok') {
      expect(stats.searchConsole.data.daily).toEqual([{ day: '2026-12-10', clicks: 3, impressions: 60, ctr: 0.05, position: 4.2 }]);
      expect(stats.searchConsole.data.topQueries[0].query).toBe('ddo gear planner');
    }
    const gscUrl = fetcher.mock.calls.map(call => String(call[0])).find(url => url.includes('searchAnalytics'));
    expect(gscUrl).toContain('/sites/sc-domain%3Addo-gear-planner.com/');
  });

  it('reports one source failing without losing the other', async () => {
    const base = googleFetch();
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => String(input).includes('analyticsdata')
      ? new Response('{"error":{"message":"Google Analytics Data API has not been used"}}', { status: 403 })
      : base(input, init));
    const env = { 'google-service-account-key': SERVICE_ACCOUNT, GA4_PROPERTY_ID: '123456', GSC_SITE_URL: 'sc-domain:ddo-gear-planner.com' } as Env;

    const stats = await readGoogleStats(env, 30, fetcher as unknown as typeof fetch, NOW);

    expect(stats.googleAnalytics.status).toBe('error');
    expect(stats.googleAnalytics.status === 'error' && stats.googleAnalytics.message).toContain('has not been used');
    expect(stats.searchConsole.status).toBe('ok');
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
    expect(body.googleAnalytics.status).toBe('not-configured');
  });

  it('caches Google\'s numbers for an hour, and refetches on ?refresh=1', async () => {
    const fetcher = googleFetch();
    const env = makeEnv({ 'google-service-account-key': SERVICE_ACCOUNT, GA4_PROPERTY_ID: '123456', GSC_SITE_URL: 'sc-domain:x.test' });
    const call = (query = '') => handleGetStats(new Request(`https://api.test/api/admin/stats${query}`), OWNER, env, fetcher as unknown as typeof fetch);

    await call();
    const callsAfterFirst = fetcher.mock.calls.length;
    await call();
    expect(fetcher.mock.calls.length).toBe(callsAfterFirst);

    await call('?refresh=1');
    expect(fetcher.mock.calls.length).toBe(callsAfterFirst * 2);
  });
});
