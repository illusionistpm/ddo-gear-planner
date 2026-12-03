import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/auth';
import worker from '../src/index';
import {
  composeIssueBody,
  composeIssueTitle,
  DataReport,
  escapeMarkdown,
  ISSUE_WAIT_MS,
  MAX_REPORT_CONTACT_LENGTH,
  MAX_REPORT_FIELD_LENGTH,
  MAX_REPORT_MESSAGE_LENGTH,
  validateReport
} from '../src/routes/reports';
import { collectingWaiter, FakeD1, makeEnv } from './fakes';
import { TEST_APP_KEY_PKCS1 } from './github-app-key';

const TOKEN = 'ghs_installation-token-never-to-be-logged';

const validBody = {
  itemName: 'Celestial Topaz Ring',
  slot: 'Ring 1',
  affix: 'Wisdom +11 Enhancement',
  message: 'The wiki says +13 at ML 32.',
  pageUrl: 'https://ddo-gear-planner.com/?b=abc',
  contact: 'player@example.com'
};

function reportRequest(body: unknown, ip = '203.0.113.7'): Request {
  return new Request('https://example.test/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, Origin: 'https://ddo-gear-planner.com' },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

function envWithToken(): { env: Env; db: FakeD1 } {
  const { env, db } = makeEnv();
  env['github-app-id'] = '123456';
  env['github-app-private-key'] = TEST_APP_KEY_PKCS1;
  return { env, db };
}

/** GitHub's answers to the App's installation lookup and token mint; `issues` answers the issue POST. */
function githubFetch(issues: () => Promise<Response>) {
  return async (url: string): Promise<Response> => {
    if (url.endsWith('/installation')) {
      return new Response(JSON.stringify({ id: 42 }));
    }
    if (url.endsWith('/access_tokens')) {
      return new Response(JSON.stringify({ token: TOKEN }), { status: 201 });
    }
    return issues();
  };
}

function issueCalls(fetchMock: ReturnType<typeof vi.fn>): [string, RequestInit][] {
  return (fetchMock.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url.endsWith('/issues'));
}

function report(overrides: Partial<DataReport> = {}): DataReport {
  return { itemName: null, slot: null, affix: null, message: 'Wrong.', pageUrl: 'https://ddo-gear-planner.com/', contact: null, ...overrides };
}

describe('validateReport', () => {
  it('accepts a full report, trimming its fields', () => {
    expect(validateReport({ ...validBody, itemName: '  Celestial Topaz Ring ' })).toEqual({
      itemName: 'Celestial Topaz Ring',
      slot: 'Ring 1',
      affix: 'Wisdom +11 Enhancement',
      message: 'The wiki says +13 at ML 32.',
      pageUrl: 'https://ddo-gear-planner.com/?b=abc',
      contact: 'player@example.com'
    });
  });

  it('treats missing, null and blank optional fields as null', () => {
    expect(validateReport({ message: 'x', pageUrl: 'https://ddo-gear-planner.com/', itemName: '  ', slot: null })).toEqual(
      report({ message: 'x' })
    );
  });

  it.each([
    ['not an object', 'hello'],
    ['an array', []],
    ['no message', { pageUrl: 'https://a.test/' }],
    ['a blank message', { message: '   ', pageUrl: 'https://a.test/' }],
    ['a message too long', { message: 'x'.repeat(MAX_REPORT_MESSAGE_LENGTH + 1), pageUrl: 'https://a.test/' }],
    ['a non-string message', { message: 42, pageUrl: 'https://a.test/' }],
    ['no pageUrl', { message: 'x' }],
    ['a pageUrl that is no URL', { message: 'x', pageUrl: 'not a url' }],
    ['a javascript: pageUrl', { message: 'x', pageUrl: 'javascript:alert(1)' }],
    ['a non-string itemName', { message: 'x', pageUrl: 'https://a.test/', itemName: 5 }],
    ['an itemName too long', { message: 'x', pageUrl: 'https://a.test/', itemName: 'x'.repeat(MAX_REPORT_FIELD_LENGTH + 1) }],
    ['an affix too long', { message: 'x', pageUrl: 'https://a.test/', affix: 'x'.repeat(MAX_REPORT_FIELD_LENGTH + 1) }],
    ['a non-string slot', { message: 'x', pageUrl: 'https://a.test/', slot: ['Ring'] }],
    ['a contact too long', { message: 'x', pageUrl: 'https://a.test/', contact: 'x'.repeat(MAX_REPORT_CONTACT_LENGTH + 1) }]
  ])('refuses %s', (_label, body) => {
    expect(typeof validateReport(body)).toBe('string');
  });
});

describe('escapeMarkdown', () => {
  it('breaks mentions and issue references', () => {
    const escaped = escapeMarkdown('ping @illusionistpm about #12');
    expect(escaped).not.toMatch(/@[A-Za-z]/);
    expect(escaped).not.toMatch(/#\d/);
  });

  it('leaves no image, link or HTML syntax', () => {
    const escaped = escapeMarkdown('![x](https://evil.test/a.png) <img src=x> [link](https://evil.test)');
    expect(escaped).not.toContain('![');
    expect(escaped).not.toContain('<img');
    expect(escaped).not.toMatch(/[^\\]\[/);
    expect(escaped).toContain('&lt;img');
  });
});

describe('composeIssueBody', () => {
  it('carries the item, slot, stat, page and message', () => {
    const body = composeIssueBody(report({
      itemName: 'Celestial Topaz Ring', slot: 'Ring 1', affix: 'Wisdom', message: 'Line one\nLine two',
      pageUrl: 'https://ddo-gear-planner.com/?b=abc'
    }), 7);

    expect(body).toContain('Celestial Topaz Ring');
    expect(body).toContain('Ring 1');
    expect(body).toContain('Wisdom');
    expect(body).toContain('<https://ddo-gear-planner.com/?b=abc>');
    expect(body).toContain('> Line one\n> Line two');
  });

  it('never carries the contact, only a note that there is one', () => {
    const body = composeIssueBody(report({ contact: 'secret-contact@example.com' }), 7);

    expect(body).not.toContain('secret-contact');
    expect(body).not.toContain('example');
    expect(body).toContain('Reporter left contact info (see D1 report #​7)');
  });

  it('says nothing of contact info when there is none', () => {
    expect(composeIssueBody(report(), 7)).not.toContain('contact');
  });

  it('escapes what the reporter typed in every field', () => {
    const body = composeIssueBody(report({ itemName: '@someone', affix: '![a](b)', message: 'cc @someone' }), 1);

    expect(body).not.toMatch(/@[a-z]/);
    expect(body).not.toContain('![');
  });

  it('titles the issue for the item, else the slot, else as general', () => {
    expect(composeIssueTitle(report({ itemName: 'Celestial Topaz Ring', slot: 'Ring 1' }))).toBe('Data report: Celestial Topaz Ring');
    expect(composeIssueTitle(report({ slot: 'Ring 1' }))).toBe('Data report: Ring 1 slot');
    expect(composeIssueTitle(report())).toBe('Data report: General');
    expect(composeIssueTitle(report({ itemName: 'x'.repeat(200) })).length).toBeLessThanOrEqual(120);
  });
});

describe('POST /api/reports', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(githubFetch(async () => new Response(JSON.stringify({ number: 321 }), { status: 201 })));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stores the report, opens a labelled issue, and answers 201 with its id and the issue\'s link', async () => {
    const { env, db } = envWithToken();
    const waiter = collectingWaiter();

    const response = await worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 1, issueUrl: 'https://github.com/illusionistpm/ddo-gear-planner/issues/321' });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://ddo-gear-planner.com');
    expect(db.dataReports).toHaveLength(1);
    const row = db.dataReports[0];
    expect(row).toMatchObject({
      item_name: 'Celestial Topaz Ring', slot: 'Ring 1', affix: 'Wisdom +11 Enhancement', contact: 'player@example.com',
      page_url: 'https://ddo-gear-planner.com/?b=abc'
    });
    expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.ip_hash).not.toContain('203.0.113.7');

    await waiter.settle();

    expect(issueCalls(fetchMock)).toHaveLength(1);
    const [url, init] = issueCalls(fetchMock)[0];
    expect(url).toBe('https://api.github.com/repos/illusionistpm/ddo-gear-planner/issues');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);
    const sent = JSON.parse(init.body as string) as { title: string; body: string; labels: string[] };
    expect(sent.labels).toEqual(['data-report']);
    expect(sent.title).toBe('Data report: Celestial Topaz Ring');
    expect(sent.body).not.toContain('player@example.com');
    expect(db.dataReports[0].github_issue_number).toBe(321);
  });

  it('works without sign-in', async () => {
    const { env } = envWithToken();

    const response = await worker.fetch(reportRequest({ message: 'x', pageUrl: 'https://ddo-gear-planner.com/' }), env);

    expect(response.status).toBe(201);
  });

  it('400s an invalid report and stores nothing', async () => {
    const { env, db } = envWithToken();

    const response = await worker.fetch(reportRequest({ pageUrl: 'https://ddo-gear-planner.com/' }), env);

    expect(response.status).toBe(400);
    expect(db.dataReports).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('400s a body that is not JSON', async () => {
    const { env } = envWithToken();

    expect((await worker.fetch(reportRequest('{nope'), env)).status).toBe(400);
  });

  it('413s a body over the size cap', async () => {
    const { env } = envWithToken();

    const response = await worker.fetch(reportRequest({ ...validBody, message: 'x'.repeat(20000) }), env);

    expect(response.status).toBe(413);
  });

  it('allows five reports an hour from one IP, then 429s, while another IP still gets through', async () => {
    const { env, db } = envWithToken();

    for (let i = 0; i < 5; i++) {
      expect((await worker.fetch(reportRequest(validBody), env)).status).toBe(201);
    }
    const limited = await worker.fetch(reportRequest(validBody), env);

    expect(limited.status).toBe(429);
    expect(db.dataReports).toHaveLength(5);
    expect((await worker.fetch(reportRequest(validBody, '198.51.100.1'), env)).status).toBe(201);
  });

  it('keeps its count apart from the build endpoints\' limit', async () => {
    const { env } = envWithToken();
    // Twenty build writes from this IP use up the builds' budget for the minute...
    for (let i = 0; i < 20; i++) {
      await worker.fetch(new Request('https://example.test/api/builds', {
        method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.7' }, body: '{}'
      }), env);
    }

    // ...but not the reports'.
    expect((await worker.fetch(reportRequest(validBody), env)).status).toBe(201);
  });

  it('still answers 201 when GitHub refuses, leaving the issue number empty and the token out of the log', async () => {
    fetchMock.mockImplementation(githubFetch(async () => new Response('{"message":"Bad credentials"}', { status: 401 })));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { env, db } = envWithToken();
    const waiter = collectingWaiter();

    const response = await worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);
    await waiter.settle();

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 1 });
    expect(db.dataReports[0].github_issue_number).toBeNull();
    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN);
  });

  it('answers without a link when GitHub is slow, and still opens the issue afterwards', async () => {
    vi.useFakeTimers();
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation(githubFetch(() => new Promise<Response>(resolve => { answer = resolve; })));
    const { env, db } = envWithToken();
    const waiter = collectingWaiter();

    const pending = worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);
    await vi.waitFor(() => expect(issueCalls(fetchMock)).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(ISSUE_WAIT_MS);
    const response = await pending;
    vi.useRealTimers();

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 1 });
    answer(new Response(JSON.stringify({ number: 400 }), { status: 201 }));
    await waiter.settle();
    expect(db.dataReports[0].github_issue_number).toBe(400);
  });

  it('still answers 201 when the App isn\'t installed, logging the step without the key', async () => {
    fetchMock.mockImplementation(async () => new Response('{"message":"Not Found"}', { status: 404 }));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { env, db } = envWithToken();
    const waiter = collectingWaiter();

    const response = await worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);
    await waiter.settle();

    expect(response.status).toBe(201);
    expect(db.dataReports[0].github_issue_number).toBeNull();
    expect(issueCalls(fetchMock)).toHaveLength(0);
    expect(JSON.stringify(errors.mock.calls)).toContain('installation failed with status 404');
    expect(JSON.stringify(errors.mock.calls)).not.toContain('PRIVATE KEY');
  });

  it('still answers 201 when the request to GitHub throws', async () => {
    fetchMock.mockImplementation(githubFetch(async () => { throw new Error(`network down, token ${TOKEN}`); }));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { env, db } = envWithToken();
    const waiter = collectingWaiter();

    const response = await worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);
    await waiter.settle();

    expect(response.status).toBe(201);
    expect(db.dataReports[0].github_issue_number).toBeNull();
    expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN);
  });

  it('stores the report and skips GitHub when no App is configured', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { env, db } = makeEnv();
    const waiter = collectingWaiter();

    const response = await worker.fetch(reportRequest(validBody), env, waiter as unknown as ExecutionContext);
    await waiter.settle();

    expect(response.status).toBe(201);
    expect(db.dataReports).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
