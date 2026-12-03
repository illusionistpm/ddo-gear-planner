import { Env } from '../auth';
import { getInstallationToken, GitHubAppError, githubHeaders } from '../github-app';
import { errorResponse, jsonResponse, readJsonBody } from '../http';
import { Waiter } from '../live';
import { getClientIp, isRateLimited, RateLimitOptions } from '../rateLimit';
import sharedConstants from '../../../shared/constants.json';

// Players' reports of wrong item data: POST /api/reports. Anyone can send
// one, no sign-in needed, so it's rate-limited per IP well below the build
// endpoints. Each report is stored in D1 (migrations/0010_data_reports.sql)
// and then, best effort, opened as an issue on the repository, which the
// response links to when it opens in time. Issues are public: the contact field stays in D1, and
// everything else the reporter typed is escaped so it can't mention anyone,
// link an issue or show an image.

export const MAX_REPORT_MESSAGE_LENGTH = sharedConstants.maxReportMessageLength;
export const MAX_REPORT_FIELD_LENGTH = sharedConstants.maxReportFieldLength;
export const MAX_REPORT_CONTACT_LENGTH = sharedConstants.maxReportContactLength;
export const MAX_REPORT_URL_LENGTH = sharedConstants.maxReportUrlLength;
export const MAX_REPORT_BYTES = sharedConstants.maxReportBytes;

/** Five an hour per IP: a player reporting a handful of items in one sitting, not a script. */
export const REPORT_RATE_LIMIT: RateLimitOptions = { limit: 5, windowSeconds: 3600 };

export const GITHUB_OWNER = 'illusionistpm';
export const GITHUB_REPO_NAME = 'ddo-gear-planner';
export const GITHUB_REPO = `${GITHUB_OWNER}/${GITHUB_REPO_NAME}`;
export const GITHUB_LABEL = 'data-report';
/**
 * How long the response waits for the report's issue, so it can link to it.
 * Opening one takes three calls to GitHub, typically a second all told; past
 * this the report is answered without a link, and the issue still opens.
 */
export const ISSUE_WAIT_MS = 5000;
const MAX_TITLE_LENGTH = 120;

export interface DataReport {
  itemName: string | null;
  slot: string | null;
  affix: string | null;
  message: string;
  pageUrl: string;
  contact: string | null;
}

/** A field absent, null or blank is null; a string within maxLength is trimmed; anything else is invalid. */
function optionalString(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return undefined;
  }
  return trimmed || null;
}

/** An http(s) URL, normalised; null for anything else. */
function validPageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > MAX_REPORT_URL_LENGTH) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The report a request body describes, or the reason it doesn't describe one. */
export function validateReport(body: unknown): DataReport | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'A JSON object is required.';
  }
  const raw = body as Record<string, unknown>;

  const message = optionalString(raw.message, MAX_REPORT_MESSAGE_LENGTH);
  if (!message) {
    return `A message is required (up to ${MAX_REPORT_MESSAGE_LENGTH} characters).`;
  }
  const pageUrl = validPageUrl(raw.pageUrl);
  if (!pageUrl) {
    return 'pageUrl must be an http(s) URL.';
  }
  const itemName = optionalString(raw.itemName, MAX_REPORT_FIELD_LENGTH);
  const slot = optionalString(raw.slot, MAX_REPORT_FIELD_LENGTH);
  const affix = optionalString(raw.affix, MAX_REPORT_FIELD_LENGTH);
  if (itemName === undefined || slot === undefined || affix === undefined) {
    return `itemName, slot and affix must be strings of up to ${MAX_REPORT_FIELD_LENGTH} characters.`;
  }
  const contact = optionalString(raw.contact, MAX_REPORT_CONTACT_LENGTH);
  if (contact === undefined) {
    return `contact must be a string of up to ${MAX_REPORT_CONTACT_LENGTH} characters.`;
  }
  return { itemName, slot, affix, message, pageUrl, contact };
}

// Zero-width space: breaks an @mention or #123 reference without changing how the text reads.
const ZWSP = '​';

/**
 * Text a reporter typed, made inert for GitHub Markdown: no HTML, no
 * mentions or issue references (which would notify people or cross-link),
 * no images, links or emphasis. Control characters other than newlines and
 * tabs are dropped.
 */
export function escapeMarkdown(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()!|~+\-.=]/g, char => `\\${char}`)
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#/g, `#${ZWSP}`);
}

/** As escapeMarkdown, on one line. */
function escapeInline(text: string): string {
  return escapeMarkdown(text.replace(/\s+/g, ' '));
}

export function composeIssueTitle(report: DataReport): string {
  const subject = report.itemName ?? (report.slot ? `${report.slot} slot` : 'General');
  // eslint-disable-next-line no-control-regex
  const title = `Data report: ${subject.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ')}`;
  return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title;
}

/** The issue's body: what was reported, never the reporter's contact. */
export function composeIssueBody(report: DataReport, reportId: number): string {
  const lines: string[] = [];
  lines.push(`**Item:** ${report.itemName ? escapeInline(report.itemName) : '_Not about an item_'}`);
  if (report.slot) {
    lines.push(`**Slot:** ${escapeInline(report.slot)}`);
  }
  if (report.affix) {
    lines.push(`**Stat:** ${escapeInline(report.affix)}`);
  }
  // Normalised by new URL(), so it has no spaces or angle brackets to end the autolink early.
  lines.push(`**Page:** <${report.pageUrl}>`);
  lines.push('');
  lines.push('**Message:**');
  lines.push('');
  for (const line of escapeMarkdown(report.message).split(/\r?\n/)) {
    lines.push(`> ${line}`);
  }
  lines.push('');
  // The zero-width space keeps "#12" from linking issue 12.
  const reportRef = `D1 report #${ZWSP}${reportId}`;
  lines.push(report.contact ? `_Reporter left contact info (see ${reportRef})._` : `_${reportRef}._`);
  return lines.join('\n');
}

async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ddo-gear-planner-report:${ip}`));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Opens the report's GitHub issue, as the double-barreled-kobold App, and records
 * its number. Never throws: a failure is logged (step and status only - never
 * a key or token) and the report stays in D1 with no issue number, to be
 * picked up by hand.
 */
export async function createIssueForReport(env: Env, report: DataReport, reportId: number): Promise<number | null> {
  const appId = env['github-app-id'];
  const privateKey = env['github-app-private-key'];
  if (!appId || !privateKey) {
    console.warn(`Data report ${reportId}: no GitHub App configured, issue not created.`);
    return null;
  }
  try {
    const token = await getInstallationToken({ appId, privateKey }, GITHUB_OWNER, GITHUB_REPO_NAME);
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: composeIssueTitle(report),
        body: composeIssueBody(report, reportId),
        labels: [GITHUB_LABEL]
      })
    });
    if (!response.ok) {
      console.error(`Data report ${reportId}: GitHub issue creation failed with status ${response.status}.`);
      return null;
    }
    const issue = await response.json() as { number?: unknown };
    if (typeof issue.number !== 'number') {
      console.error(`Data report ${reportId}: GitHub's response had no issue number.`);
      return null;
    }
    await env.DB.prepare('UPDATE data_reports SET github_issue_number = ? WHERE id = ?').bind(issue.number, reportId).run();
    return issue.number;
  } catch (err) {
    // A GitHubAppError says which step GitHub refused, safely; anything else
    // (a network error, a malformed key) is logged by name only.
    const detail = err instanceof GitHubAppError ? err.message : err instanceof Error ? err.name : 'error';
    console.error(`Data report ${reportId}: GitHub issue creation failed: ${detail}.`);
    return null;
  }
}

export async function handleCreateReport(request: Request, env: Env, waiter: Waiter): Promise<Response> {
  const clientIp = getClientIp(request);
  // Its own key prefix, so reports and build saves don't share a count.
  if (await isRateLimited(env.BUILD_CACHE, `report:${clientIp}`, REPORT_RATE_LIMIT)) {
    return errorResponse(429, 'Too many reports from here. Please try again in an hour.');
  }

  const body = await readJsonBody(request, MAX_REPORT_BYTES, 'Report too large.');
  if (body instanceof Response) {
    return body;
  }
  const report = validateReport(body);
  if (typeof report === 'string') {
    return errorResponse(400, report);
  }

  const row = await env.DB.prepare(
    'INSERT INTO data_reports (item_name, slot, affix, message, page_url, contact, ip_hash, created_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id'
  ).bind(
    report.itemName, report.slot, report.affix, report.message, report.pageUrl, report.contact,
    await hashIp(clientIp), new Date().toISOString()
  ).first<{ id: number }>();
  if (!row) {
    return errorResponse(500, 'Could not store the report.');
  }

  // Opened before answering, so the reporter gets a link to follow it by;
  // waitUntil keeps it going if it outlasts the wait.
  const issue = createIssueForReport(env, report, row.id);
  waiter.waitUntil(issue);
  const issueNumber = await withinMs(issue, ISSUE_WAIT_MS);
  return jsonResponse(issueNumber === null ? { id: row.id } : { id: row.id, issueUrl: issueUrl(issueNumber) }, { status: 201 });
}

export function issueUrl(issueNumber: number): string {
  return `https://github.com/${GITHUB_REPO}/issues/${issueNumber}`;
}

/** The promise's value if it settles within `ms`, else null. */
async function withinMs<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
