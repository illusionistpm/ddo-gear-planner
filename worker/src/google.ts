import { importPKCS8, SignJWT } from 'jose';

// Read-only access to the site's Google Analytics 4 property and Search
// Console property, for the owner's stats page (routes/admin.ts). Both are
// read as a Google Cloud service account: its JSON key is the Worker secret
// `google-service-account-key`, and the account has to be added as a Viewer
// on the GA4 property and as a (restricted) user on the Search Console
// property - see SETUP.md. Nothing here writes anything.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly'
].join(' ');

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

export function parseServiceAccountKey(json: string | undefined): ServiceAccountKey | null {
  if (!json) {
    return null;
  }
  try {
    const parsed = JSON.parse(json) as Partial<ServiceAccountKey>;
    if (typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string') {
      return { client_email: parsed.client_email, private_key: parsed.private_key };
    }
  } catch {
    // Falls through: a key that isn't JSON is reported as not configured.
  }
  return null;
}

/** An OAuth access token for the service account (the JWT-bearer grant). */
export async function getGoogleAccessToken(key: ServiceAccountKey, fetcher: typeof fetch = fetch): Promise<string> {
  const signingKey = await importPKCS8(key.private_key, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPES })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(key.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(signingKey);

  const response = await fetcher(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString()
  });
  if (!response.ok) {
    throw new Error(`Google token exchange failed with status ${response.status}: ${await response.text()}`);
  }
  const body = await response.json() as { access_token?: string };
  if (!body.access_token) {
    throw new Error('Google token exchange returned no access token');
  }
  return body.access_token;
}

async function postJson<T>(url: string, token: string, body: unknown, fetcher: typeof fetch): Promise<T> {
  const response = await fetcher(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    // Google's error bodies say what's wrong (API not enabled, no access to
    // the property), which is exactly what the owner needs to see.
    const text = await response.text();
    throw new Error(`${new URL(url).hostname} answered ${response.status}: ${text.slice(0, 500)}`);
  }
  return await response.json() as T;
}

// --- Google Analytics 4 (Data API) ---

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
  /** Event counts, last 30 days against the 30 before. */
  events: GaCount[];
  /** Sessions by default channel group (Organic Search, Direct...), last 30 days against the 30 before. */
  channels: GaCount[];
}

interface GaRow {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
}

interface GaRunReportResponse {
  rows?: GaRow[];
}

const CURRENT_AND_PREVIOUS_30 = [
  { startDate: '29daysAgo', endDate: 'today', name: 'current' },
  { startDate: '59daysAgo', endDate: '30daysAgo', name: 'previous' }
];

/** GA4's date dimension is YYYYMMDD. */
function gaDate(value: string): string {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function num(row: GaRow, index: number): number {
  return Number(row.metricValues?.[index]?.value ?? 0);
}

function dim(row: GaRow, index: number): string {
  return row.dimensionValues?.[index]?.value ?? '';
}

/** With two date ranges, GA4 appends a dateRange dimension holding each range's name. */
function compareCounts(rows: GaRow[] | undefined): GaCount[] {
  const byName = new Map<string, GaCount>();
  for (const row of rows ?? []) {
    const name = dim(row, 0);
    const entry = byName.get(name) ?? { name, current: 0, previous: 0 };
    if (dim(row, 1) === 'previous') {
      entry.previous += num(row, 0);
    } else {
      entry.current += num(row, 0);
    }
    byName.set(name, entry);
  }
  return [...byName.values()].sort((a, b) => b.current - a.current || b.previous - a.previous);
}

export async function fetchGaReport(propertyId: string, days: number, token: string, fetcher: typeof fetch = fetch): Promise<GaReport> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:batchRunReports`;
  const body = await postJson<{ reports?: GaRunReportResponse[] }>(url, token, {
    requests: [
      {
        dateRanges: [{ startDate: `${days - 1}daysAgo`, endDate: 'today' }],
        dimensions: [{ name: 'date' }],
        metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }],
        orderBys: [{ dimension: { dimensionName: 'date' } }],
        limit: days + 1
      },
      {
        dateRanges: CURRENT_AND_PREVIOUS_30,
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
        limit: 500
      },
      {
        dateRanges: CURRENT_AND_PREVIOUS_30,
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [{ name: 'sessions' }],
        limit: 50
      }
    ]
  }, fetcher);
  const [dailyReport, eventsReport, channelsReport] = body.reports ?? [];
  return {
    daily: (dailyReport?.rows ?? []).map(row => ({
      day: gaDate(dim(row, 0)),
      activeUsers: num(row, 0),
      newUsers: num(row, 1),
      sessions: num(row, 2),
      pageViews: num(row, 3)
    })).sort((a, b) => a.day.localeCompare(b.day)),
    events: compareCounts(eventsReport?.rows),
    channels: compareCounts(channelsReport?.rows)
  };
}

// --- Search Console (Search Analytics) ---

export interface SearchMetrics {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscDay extends SearchMetrics {
  day: string;
}

export interface GscQuery extends SearchMetrics {
  query: string;
}

export interface GscReport {
  daily: GscDay[];
  /** The top queries by clicks over the last 28 days. */
  topQueries: GscQuery[];
  /** The top pages by clicks over the last 28 days. */
  topPages: (SearchMetrics & { page: string })[];
}

interface GscResponse {
  rows?: (SearchMetrics & { keys?: string[] })[];
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 86_400_000);
}

function metrics(row: SearchMetrics): SearchMetrics {
  return { clicks: row.clicks ?? 0, impressions: row.impressions ?? 0, ctr: row.ctr ?? 0, position: row.position ?? 0 };
}

export async function fetchGscReport(
  siteUrl: string,
  days: number,
  token: string,
  fetcher: typeof fetch = fetch,
  now: Date = new Date()
): Promise<GscReport> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const endDate = isoDay(now);
  const recentStart = isoDay(daysAgo(now, 27));
  const [daily, queries, pages] = await Promise.all([
    postJson<GscResponse>(url, token, { startDate: isoDay(daysAgo(now, days - 1)), endDate, dimensions: ['date'], rowLimit: days + 1 }, fetcher),
    postJson<GscResponse>(url, token, { startDate: recentStart, endDate, dimensions: ['query'], rowLimit: 25 }, fetcher),
    postJson<GscResponse>(url, token, { startDate: recentStart, endDate, dimensions: ['page'], rowLimit: 10 }, fetcher)
  ]);
  return {
    daily: (daily.rows ?? []).map(row => ({ day: row.keys?.[0] ?? '', ...metrics(row) })).sort((a, b) => a.day.localeCompare(b.day)),
    topQueries: (queries.rows ?? []).map(row => ({ query: row.keys?.[0] ?? '', ...metrics(row) })),
    topPages: (pages.rows ?? []).map(row => ({ page: row.keys?.[0] ?? '', ...metrics(row) }))
  };
}
