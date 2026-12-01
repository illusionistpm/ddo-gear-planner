import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Auth0ClientService, AuthHttpInterceptor, AuthModule } from '@auth0/auth0-angular';

import { environment } from '../../environments/environment';
import { authHttpInterceptorConfig } from './auth-http-config';

// Drives the real AuthHttpInterceptor with this app's allowedList against a
// fake Auth0Client, so what's pinned is which requests ask Auth0 for a token
// and what happens when that ask fails - not the SDK's internals.
describe('authHttpInterceptorConfig', () => {
  const api = `${environment.apiBaseUrl}/api`;
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let getTokenSilently: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    getTokenSilently = vi.fn().mockResolvedValue('access-token');
    TestBed.configureTestingModule({
      imports: [AuthModule.forRoot({ domain: 'example.auth0.com', clientId: 'client', httpInterceptor: authHttpInterceptorConfig })],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthHttpInterceptor, multi: true },
        {
          provide: Auth0ClientService,
          useValue: {
            checkSession: vi.fn().mockResolvedValue(undefined),
            getTokenSilently,
            isAuthenticated: vi.fn().mockResolvedValue(false),
            getUser: vi.fn().mockResolvedValue(undefined),
            getIdTokenClaims: vi.fn().mockResolvedValue(undefined)
          }
        }
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  // The interceptor waits for the SDK's startup session check (a promise)
  // and then the token fetch (another) before the request reaches the
  // backend - let both settle.
  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await new Promise(resolve => setTimeout(resolve));
    }
  }

  async function send(method: 'GET' | 'POST' | 'PUT', url: string): Promise<{ error?: unknown }> {
    const outcome: { error?: unknown } = {};
    http.request(method, url).subscribe({ error: error => outcome.error = error });
    await settle();
    return outcome;
  }

  it.each([
    ['GET', `${api}/users/me`],
    ['GET', `${api}/builds/mine`],
    ['POST', `${api}/builds`],
    ['POST', `${api}/shortlinks`],
    ['GET', `${api}/builds/build-1/progress`],
    ['PUT', `${api}/builds/build-1/progress`]
  ] as const)('attaches a Bearer token to %s %s', async (method, url) => {
    await send(method, url);

    const req = httpMock.expectOne(url);
    expect(req.request.headers.get('Authorization')).toBe('Bearer access-token');
    req.flush({});
  });

  it('asks for no token on a URL outside the API', async () => {
    await send('GET', 'https://example.com/other');

    const req = httpMock.expectOne('https://example.com/other');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(getTokenSilently).not.toHaveBeenCalled();
    req.flush({});
  });

  // The worker never reads a token on the public shared-build fetch, so
  // asking Auth0 for one only costs a refresh - or, with a dead refresh
  // token, fails the request outright.
  it.each([
    `${api}/build/abc123`,
    `${api}/build/abc123/progress`
  ])('asks for no token on the public %s, even when one is available', async url => {
    await send('GET', url);

    const req = httpMock.expectOne(url);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(getTokenSilently).not.toHaveBeenCalled();
    req.flush({});
  });

  it('still sends the public shared-build fetch when the refresh token is dead', async () => {
    getTokenSilently.mockRejectedValue({ error: 'invalid_grant' });

    const outcome = await send('GET', `${api}/build/abc123`);

    const req = httpMock.expectOne(`${api}/build/abc123`);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
    expect(outcome.error).toBeUndefined();
  });

  it('sends a data report with no token, even when signed out', async () => {
    getTokenSilently.mockRejectedValue({ error: 'login_required' });

    const outcome = await send('POST', `${api}/reports`);

    const req = httpMock.expectOne(`${api}/reports`);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(getTokenSilently).not.toHaveBeenCalled();
    req.flush({});
    expect(outcome.error).toBeUndefined();
  });

  it('fails an authenticated request when the refresh token is dead', async () => {
    getTokenSilently.mockRejectedValue({ error: 'invalid_grant' });

    const outcome = await send('GET', `${api}/builds/mine`);

    httpMock.expectNone(`${api}/builds/mine`);
    expect(outcome.error).toEqual({ error: 'invalid_grant' });
  });
});
