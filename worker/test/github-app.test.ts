import { decodeProtectedHeader, importSPKI, jwtVerify } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppJwt, getInstallationToken, GitHubAppError, toPkcs8Pem } from '../src/github-app';
import { TEST_APP_KEY_PKCS1, TEST_APP_KEY_PKCS8 as PKCS8, TEST_APP_PUBLIC_KEY as SPKI } from './github-app-key';

describe('toPkcs8Pem', () => {
  it('wraps a PKCS#1 key into the PKCS#8 encoding of the same key', () => {
    expect(toPkcs8Pem(TEST_APP_KEY_PKCS1)).toBe(PKCS8.trim());
  });

  it('passes a PKCS#8 key through', () => {
    expect(toPkcs8Pem(PKCS8)).toBe(PKCS8.trim());
  });

  it('accepts a key pasted on one line with literal \\n escapes', () => {
    expect(toPkcs8Pem(TEST_APP_KEY_PKCS1.trim().replace(/\n/g, '\\n'))).toBe(PKCS8.trim());
  });
});

describe('createAppJwt', () => {
  it('signs an RS256 JWT for the App, backdated a minute and expiring inside ten', async () => {
    const now = Date.UTC(2026, 11, 2, 12, 0, 0);
    const jwt = await createAppJwt({ appId: ' 123456 ', privateKey: TEST_APP_KEY_PKCS1 }, now);

    expect(decodeProtectedHeader(jwt).alg).toBe('RS256');
    const { payload } = await jwtVerify(jwt, await importSPKI(SPKI, 'RS256'), { currentDate: new Date(now) });
    expect(payload.iss).toBe('123456');
    expect(payload.iat).toBe(now / 1000 - 60);
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(600);
    expect(payload.exp).toBeGreaterThan(now / 1000);
  });
});

describe('getInstallationToken', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the repository\'s installation and mints a token narrowed to it and to issue writes', async () => {
    const fetchMock = vi.fn(async (url: string) => url.endsWith('/installation')
      ? new Response(JSON.stringify({ id: 42 }))
      : new Response(JSON.stringify({ token: 'ghs_installation' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const token = await getInstallationToken({ appId: '1', privateKey: TEST_APP_KEY_PKCS1 }, 'owner', 'repo');

    expect(token).toBe('ghs_installation');
    const [lookupUrl, lookup] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(lookupUrl).toBe('https://api.github.com/repos/owner/repo/installation');
    const jwt = (lookup.headers as Record<string, string>)['Authorization'].replace('Bearer ', '');
    await expect(jwtVerify(jwt, await importSPKI(SPKI, 'RS256'))).resolves.toBeTruthy();
    const [mintUrl, mint] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(mintUrl).toBe('https://api.github.com/app/installations/42/access_tokens');
    expect(mint.method).toBe('POST');
    expect(JSON.parse(mint.body as string)).toEqual({ repositories: ['repo'], permissions: { issues: 'write' } });
  });

  it('says which step GitHub refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));

    await expect(getInstallationToken({ appId: '1', privateKey: TEST_APP_KEY_PKCS1 }, 'owner', 'repo'))
      .rejects.toThrow(new GitHubAppError('looking up the App\'s installation failed with status 404'));
  });
});
