import { importPKCS8, SignJWT } from 'jose';

// Acting on GitHub as the double-barreled-kobold GitHub App rather than a person:
// what it opens is authored by the bot, so the repository's owner is
// notified of it like anyone else's (GitHub never notifies you of your own
// actions, which is what a personal token made every data report).
//
// An App authenticates in two steps. A JWT signed with its private key (good
// for at most ten minutes) identifies the App itself; that buys a token for
// one installation, good for an hour, which is what the REST API takes. Both
// are minted per call: reports are rare, and Cloudflare doesn't promise an
// isolate lives long enough for a cache to pay off.

const GITHUB_API = 'https://api.github.com';

/** A refusal from GitHub: its message names the step and status, never a key or token, so it is safe to log. */
export class GitHubAppError extends Error {
  override name = 'GitHubAppError';
}

export interface GitHubAppCredentials {
  appId: string;
  privateKey: string;
}

export function githubHeaders(token: string): Record<string, string> {
  return {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'ddo-gear-planner-api',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

/**
 * A short-lived installation token for `owner/repo`, narrowed to that one
 * repository and to issue writes whatever else the App may be granted later.
 * Throws on any refusal; the message carries the step and status, never a key
 * or token.
 */
export async function getInstallationToken(credentials: GitHubAppCredentials, owner: string, repo: string): Promise<string> {
  const jwt = await createAppJwt(credentials);

  const installation = await fetch(`${GITHUB_API}/repos/${owner}/${repo}/installation`, { headers: githubHeaders(jwt) });
  if (!installation.ok) {
    throw new GitHubAppError(`looking up the App's installation failed with status ${installation.status}`);
  }
  const { id } = await installation.json() as { id?: unknown };
  if (typeof id !== 'number') {
    throw new GitHubAppError('GitHub\'s installation response had no id');
  }

  const response = await fetch(`${GITHUB_API}/app/installations/${id}/access_tokens`, {
    method: 'POST',
    headers: { ...githubHeaders(jwt), 'Content-Type': 'application/json' },
    body: JSON.stringify({ repositories: [repo], permissions: { issues: 'write' } })
  });
  if (!response.ok) {
    throw new GitHubAppError(`minting an installation token failed with status ${response.status}`);
  }
  const { token } = await response.json() as { token?: unknown };
  if (typeof token !== 'string') {
    throw new GitHubAppError('GitHub\'s access token response had no token');
  }
  return token;
}

export async function createAppJwt({ appId, privateKey }: GitHubAppCredentials, now = Date.now()): Promise<string> {
  const key = await importPKCS8(toPkcs8Pem(privateKey), 'RS256');
  const seconds = Math.floor(now / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256' })
    // Backdated a minute against clock drift, as GitHub's docs advise; nine
    // minutes on, inside GitHub's ten-minute cap.
    .setIssuedAt(seconds - 60)
    .setExpirationTime(seconds + 540)
    .setIssuer(appId.trim())
    .sign(key);
}

/**
 * GitHub hands out an App's key as PKCS#1 ("BEGIN RSA PRIVATE KEY"), and
 * WebCrypto - so jose - imports only PKCS#8. Rather than make whoever sets up
 * the secret convert it with openssl, wrap a PKCS#1 key in the PKCS#8
 * envelope here; a key already in PKCS#8 passes through. Also tolerates the
 * key pasted with literal "\n"s, as a single-line secret often is.
 */
export function toPkcs8Pem(pem: string): string {
  const normalized = pem.replace(/\\n/g, '\n').trim();
  const pkcs1 = /-----BEGIN RSA PRIVATE KEY-----([\s\S]+?)-----END RSA PRIVATE KEY-----/.exec(normalized);
  if (!pkcs1) {
    return normalized;
  }
  const inner = base64ToBytes(pkcs1[1].replace(/\s+/g, ''));
  // PrivateKeyInfo ::= SEQUENCE { version 0, AlgorithmIdentifier rsaEncryption, OCTET STRING <PKCS#1 key> }
  const version = [0x02, 0x01, 0x00];
  const rsaEncryption = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octetString = [0x04, ...derLength(inner.length), ...inner];
  const body = [...version, ...rsaEncryption, ...octetString];
  const der = new Uint8Array([0x30, ...derLength(body.length), ...body]);
  const lines = bytesToBase64(der).match(/.{1,64}/g) ?? [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----`;
}

function derLength(length: number): number[] {
  if (length < 0x80) {
    return [length];
  }
  const bytes: number[] = [];
  for (let rest = length; rest > 0; rest >>= 8) {
    bytes.unshift(rest & 0xff);
  }
  return [0x80 | bytes.length, ...bytes];
}

function base64ToBytes(base64: string): number[] {
  return [...atob(base64)].map(char => char.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
