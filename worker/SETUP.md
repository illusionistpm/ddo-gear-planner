# Backend setup (one-time, manual)

Everything in `worker/` is written and tested locally (`npm test`, and
`wrangler dev --local` against local D1/KV). These are the steps that need
your actual Cloudflare and Auth0 accounts, which I can't act on myself.

## 1. Cloudflare

1. `cd worker && npx wrangler login` - opens a browser to authorize the CLI
   against your Cloudflare account.
2. `npx wrangler d1 create ddo-gear-planner` - prints a `database_id`. Paste
   it into `wrangler.toml`'s `[[d1_databases]]` block (replacing
   `REPLACE_WITH_D1_DATABASE_ID`).
3. `npx wrangler kv namespace create ddo-gear-planner-build-cache` - prints
   an `id`. Paste it into `wrangler.toml`'s `[[kv_namespaces]]` block
   (replacing `REPLACE_WITH_KV_NAMESPACE_ID`). The name here is just how the
   namespace is labeled in the dashboard, kebab-case like the D1 database's
   name above it - unrelated to the `binding = "BUILD_CACHE"` that the code
   actually references as `env.BUILD_CACHE`.
4. `npx wrangler d1 migrations apply DB --remote` - runs every pending file
   under `migrations/` (currently `0001_init.sql` through
   `0011_user_logins.sql`) against the real (not local) database, in
   order, skipping any already applied. Safe to re-run.
5. In the Cloudflare dashboard, since `ddo-gear-planner.com`'s DNS is already
   on Cloudflare, deploying the Worker (step 7 below) with the
   `custom_domain = true` route in `wrangler.toml` will offer to provision
   `api.ddo-gear-planner.com` as a Custom Domain automatically - accept that
   prompt (or configure it manually under Workers & Pages -> your worker ->
   Settings -> Domains & Routes if it doesn't).
6. Rate limiting on the mutating build endpoints is handled in-Worker
   (`src/rateLimit.ts`, ~20 requests/minute per IP via KV) rather than
   Cloudflare's dashboard Rate Limiting Rules, which require a paid add-on
   outside Business/Enterprise plans - nothing to configure here.
7. `npx wrangler deploy` - ships the Worker. The first deploy with the
   `ProgressRoom` Durable Object (friends' live shopping lists, see
   `src/live.ts`) also creates its class, from the `[[migrations]]` entry in
   `wrangler.toml` - nothing to set up by hand. It's SQLite-backed, the only
   kind the Workers Free plan allows, though it stores nothing. The
   `GroupRoom` Durable Object (group runs' live lists, `src/group-room.ts`)
   is created the same way, by the `v2` entry. Apply `0008_groups.sql`
   (step 4) before deploying the Worker that reads it.
8. Data reports (`POST /api/reports`, `src/routes/reports.ts`) open a GitHub
   issue labelled `data-report` for each report, as the
   `double-barreled-kobold` GitHub App (`src/github-app.ts`). It's an App
   rather than a personal token so the issues are the bot's, and so you're
   notified of them: GitHub never notifies you of your own actions. Without
   the App, reports are still stored in D1 (`data_reports`), just not opened
   as issues. Apply `0010_data_reports.sql` (step 4) before deploying the
   Worker that writes it - nothing applies migrations automatically.
   - **GitHub -> Settings -> Developer settings -> GitHub Apps -> New GitHub
     App.** Name `double-barreled-kobold`; homepage URL
     `https://ddo-gear-planner.com` (required, but only shown on the App's
     public page); uncheck **Webhook -> Active**. Repository permissions:
     **Issues: Read and write** (Metadata: Read-only comes with it). "Only
     on this account". Create it.
   - On the App's page, note the **App ID**, then **Generate a private key**,
     which downloads a `.pem`. Then **Install App** -> your account -> **Only
     select repositories** -> `ddo-gear-planner`. Creating the App doesn't
     install it: until it's installed here, `wrangler tail` shows each
     report's "looking up the App's installation failed with status 404".
   - Upload both, then deploy:
     `npx wrangler secret put github-app-id` (paste the App ID) and
     `npx wrangler secret put github-app-private-key < path/to/key.pem`.
     The key goes in as downloaded (PKCS#1); the Worker converts it.
   - You're notified of the bot's issues while you watch the repository with
     "All Activity" or "Custom -> Issues" (the repository's **Watch** menu).
   - Moving from the personal token this used before: once the App works,
     `npx wrangler secret delete github-data-report-issue-write-token` and
     revoke the token on GitHub.

## 2. Auth0

1. Create a free Auth0 account/tenant at https://auth0.com if you don't have
   one.
2. **Applications -> Create Application -> Single Page Application.** Note
   its Client ID and Domain (e.g. `your-tenant.us.auth0.com`) - Phase 3's
   Angular `auth.service.ts` needs both.
   - Allowed Callback URLs / Allowed Logout URLs / Allowed Web Origins:
     `https://ddo-gear-planner.com` (and `http://localhost:4200` for local
     dev).
3. **Applications -> APIs -> Create API.** Identifier:
   `https://api.ddo-gear-planner.com` (this must exactly match
   `AUTH0_AUDIENCE` in `wrangler.toml` - it's what makes Auth0 issue a
   verifiable JWT access token instead of an opaque one). Creating the API
   isn't enough by itself - under this API's **Applications** tab, toggle
   **Authorized** on for the SPA application from step 2. Without this,
   `/authorize` fails with `invalid_request: Client "..." is not authorized
   to access resource server "https://api.ddo-gear-planner.com"`, which the
   SDK's default error handling turns into a bounce back to `/` (the same
   symptom as the missing-API case). Under this API's
   **Settings -> Access Settings**, turn on **Allow Offline Access** - the
   Angular app is configured with `useRefreshTokens: true` (see
   `app.module.ts`'s comment for why: without it, token renewal falls back
   to a hidden iframe that modern browsers' third-party-cookie blocking
   breaks, which loses whatever the user was doing when a renewal is
   silently triggered mid-action). Without this toggle, Auth0 won't issue
   the refresh token the SDK needs, and auth silently reverts to the
   iframe-based renewal this is meant to avoid.
4. On the SPA application from step 2, under **Settings -> Advanced
   Settings -> Grant Types**, confirm **Refresh Token** is checked (on by
   default for SPA apps created through Auth0's current dashboard, but
   worth confirming). Under **Settings -> Refresh Token Rotation**, set
   **Reuse Interval** to about 30 seconds. The SDK serializes refreshes
   across tabs with a lock that gives up after 5s; on a slow network a
   second tab can then present the refresh token the first tab just
   rotated, and with an interval of 0 Auth0's reuse detection revokes the
   whole token family, signing the user out in every tab.
5. **Authentication -> Social:** enable Google and Discord connections (both
   free). Under each connection's "Applications" tab, make sure the SPA
   application from step 2 is enabled for it.
6. Update `worker/wrangler.toml`'s `AUTH0_DOMAIN` to your tenant domain from
   step 2, and redeploy (`npx wrangler deploy`).
7. **Actions -> Library -> Build Custom -> Create Action** ("Login /
   Post Login" trigger). Access tokens issued for a custom API audience only
   carry registered claims (`sub`/`iss`/`aud`/`scope`/...) by default -
   `email`/`name` live on the ID token, which this backend never sees (the
   Angular SDK's interceptor sends the access token). Getting them onto the
   access token needs this Action, and Auth0 silently drops any custom claim
   that isn't namespaced under a URL, which is why `auth.ts` reads
   `${AUTH0_AUDIENCE}/email` rather than a bare `email` claim:
   ```js
   exports.onExecutePostLogin = async (event, api) => {
     const namespace = 'https://api.ddo-gear-planner.com';
     if (event.user.email) {
       api.accessToken.setCustomClaim(`${namespace}/email`, event.user.email);
       api.accessToken.setCustomClaim(`${namespace}/email_verified`, !!event.user.email_verified);
     }
     if (event.user.name) {
       api.accessToken.setCustomClaim(`${namespace}/name`, event.user.name);
     }
   };
   ```
   Deploy the Action, then drag it into the **Login** flow under
   **Actions -> Flows -> Login** and apply. Without this step, `/api/users/me`
   still works but creates/updates D1 `users` rows with `email`/`display_name`
   left `NULL`.

   `email_verified` is what lets the backend recognize the same person
   signing in through a different connection (e.g. Google, then Discord)
   with the same address as their existing account instead of silently
   creating a second, empty one - see `auth.ts` and `db.ts`'s
   `getUserByVerifiedEmail`. Without it, every social connection's emails
   are treated as unverified and cross-provider login always creates a
   separate account.

## 3. Verifying it's live

- `curl https://api.ddo-gear-planner.com/api/build/doesnotexist` should
  return a 404 JSON error (not a connection error / not HTML from Netlify).
- From the Auth0 dashboard, use "Test" on the API (step 2.3) to get a real
  access token, then:
  `curl -H "Authorization: Bearer <token>" https://api.ddo-gear-planner.com/api/users/me`
  should return `{"id":...,"buildCount":0}` and create a row in the `users`
  table (`npx wrangler d1 execute DB --remote --command "SELECT * FROM users"`).
- Open a saved build's still-needed link (`/still-needed/<shortId>`) in a
  browser: its header should say "Live". `curl` can't open the WebSocket,
  and the Worker refuses one from an origin not in `ALLOWED_ORIGINS`.
- Open the app in an actual browser (not curl) and confirm a cross-origin
  call with an `Authorization` header succeeds - the CORS preflight path is
  the one thing curl can't validate for you (see `src/index.ts`'s comment on
  why).

## 4. Site stats (`/stats`)

The owner's usage dashboard at `https://ddo-gear-planner.com/stats`, served
by `GET /api/admin/stats` (`src/routes/admin.ts`). Anyone else, signed in or
not, gets a 404 from the API and a page saying it isn't theirs; the page is
also kept out of search (`noindex`, and `robots.txt`).

1. **Apply `0011_user_logins.sql`** (section 1, step 4) and deploy. It starts
   the per-day sign-in count; `users.last_login_at` keeps only each player's
   latest sign-in, so days before this deploy can't be filled in. Sign-ups
   per day come from `users.created_at` and go back to the start.
2. **Let yourself in.** Sign in on the site and open `/stats`: it shows your
   account's id (like `google-oauth2|1234...`). Then
   `npx wrangler secret put ADMIN_SUBS` and paste it. Several accounts
   (another sign-in provider of yours) go comma-separated. Takes effect
   at once; no deploy needed.

That's enough for the accounts and features half. The Google half is
optional: until it's set up, its sections say what's missing.

3. **A service account** the Worker reads Google as, read-only:
   - In the [Google Cloud console](https://console.cloud.google.com/), pick
     or create a project, then **APIs & Services -> Library** and enable
     both the **Google Analytics Data API** and the **Google Search Console
     API**.
   - **IAM & Admin -> Service accounts -> Create service account.** Any
     name (`site-stats`); grant it no roles - its access comes from the two
     properties below. Open it, **Keys -> Add key -> Create new key -> JSON**,
     which downloads the key.
   - `npx wrangler secret put google-service-account-key < path/to/key.json`,
     then delete the downloaded file.
4. **Google Analytics:** in GA, **Admin -> Property access management -> +**,
   add the service account's email (`...@....iam.gserviceaccount.com`) as a
   **Viewer**. **Admin -> Property details** shows the numeric **Property
   ID** (not the `G-...` measurement ID): put it in `wrangler.toml` as
   `GA4_PROPERTY_ID`.
5. **Search Console:** **Settings -> Users and permissions -> Add user**,
   the same email, **Restricted**. Put the property in `wrangler.toml` as
   `GSC_SITE_URL`, exactly as Search Console names it:
   `sc-domain:ddo-gear-planner.com` for a Domain property,
   `https://ddo-gear-planner.com/` (with the slash) for a URL-prefix one.
6. `npx wrangler deploy`. Google's numbers are cached in KV for an hour;
   the page's **Refresh** fetches them again. When Google refuses (an API
   not enabled, the account not added to a property), the section shows
   Google's own message.

None of this is needed for Phase 1 (URL compression) to keep working - it's
only required before Phase 3 (save/My Builds) can call this backend for
real.
