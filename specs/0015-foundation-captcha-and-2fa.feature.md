# 0015 — django-foundation: captcha, rate limits and two-factor sign-in

- **Status:** Done
- **Depends on:** 0001 (auth), 0004 (settings page)
- **Django apps:** `accounts` (sign-in views, test users), `jobs` (Hatchet client and worker now
  from foundation), `core` (architecture guard); third-party `foundation.security`,
  `foundation.mfa`, `foundation.jobs`, `allauth`
- **Touches:** frontend / backend / acceptance

## Why
RAG Lab stores LLM API keys and private documents, yet a password is the only thing between the
internet and them, and nothing slows a bot guessing at `/api/auth/token/`. The owner's other
projects (rent-tracker, Eden Tracker) already share
[django-foundation](https://github.com/ruandut/django-foundation) for exactly this, so fixes
made there reach every project. This brings RAG Lab onto it, and is a chance to learn how
proof-of-work captchas, rate limiting and TOTP / WebAuthn second factors work.

## Scope
- In:
  - django-foundation **v0.4.1** (release tarball, `uv add`), which brings hatchet-sdk 2.
  - `foundation.security`: the ALTCHA proof-of-work captcha on `POST /api/auth/token/` and on
    the Django admin's login; per-IP and per-account rate limits (DRF throttles); the Content
    Security Policy, Permissions-Policy and other security headers on Django's responses; a
    Postgres cache table for counters and used challenges (no new Redis use).
  - `foundation.mfa` (allauth.mfa underneath): an authenticator app (TOTP), security keys /
    passkeys (WebAuthn) and recovery codes, managed from **Settings → Security**, asked for
    after the password, also on the Django admin's login.
  - `foundation.jobs` provides the Hatchet client, task discovery and `hatchet_worker`;
    `apps.jobs` keeps what's RAG Lab's own (event keys, the run-stream relay, demo tasks).
- Out (later specs):
  - Requiring 2FA for everyone, or for admins.
  - `foundation.backups` (scheduled `pg_dump` and rollbacks) — RAG Lab isn't deployed yet.
  - Sign-up / password reset (there's still no self-service account creation).

## Design notes

### Backend
- `config/settings.py` calls foundation's helpers: `foundation.security(env, secret_key=…)`,
  `foundation.rest_framework(env, debug=DEBUG)` merged into `REST_FRAMEWORK`,
  `foundation.mfa(env, issuer="RAG Lab")`, `HATCHET_WORKER_NAME = "rag-worker"`.
  `MFA_ENCRYPTION_KEY` (a Fernet key) is new in `.env`; `make setup` generates it, and
  `ALTCHA_HMAC_KEY` is derived from `DJANGO_SECRET_KEY` when unset.
- `apps.accounts`: `token/` becomes foundation's `LoginView` (SimpleJWT behind the captcha and
  the `auth` throttle; someone with 2FA gets `{mfa_required, mfa_token, methods}` instead of
  tokens). `captcha/` and `mfa/…` are foundation's URL sets, mounted under `/api/auth/`.
  `token/refresh/` and `me/` are unchanged.
- `apps.jobs.hatchet` / `registry` and its `hatchet_worker` command go; callers import
  `foundation.jobs.hatchet.get_hatchet`. Worker slots stay 20 (`make worker` passes them).
- Throttles: `auth` 10/min per IP on sign-in, `captcha` 30/min, `mfa` 10/min per account on
  password-checked 2FA changes, and broad `anon` / `user` limits on everything else. The
  websocket isn't DRF, so it isn't throttled (it already needs a valid token first).
- **Architecture table**: Redis is still only the Channels layer; the new cache is a Postgres
  table (`django_cache`). No new socket events.

### Frontend
- `components/altcha.tsx`: the `altcha` v3 web component (`vp add altcha`), auto-solving on
  load with `minDuration` 3.5 s (the server refuses a challenge solved in under 3 s), themed
  from the shadcn tokens. A new challenge after every attempt: each one works once.
- `lib/auth.ts`: `login(username, password, altcha)` resolves to tokens or a second step;
  `finishLogin` and `loginKeyOptions` for the second step. `lib/webauthn.ts`: the
  `navigator.credentials` helpers.
- Login page: the captcha under the password, the **Sign in** button disabled until it's
  solved ("Checking you're human…"), then a second step asking for a code (app or recovery)
  or a security key.
- Settings gets a **Security** tab: two-factor status, add/remove the authenticator app (QR
  code or the secret to type in), add/rename/remove security keys and passkeys, and new
  recovery codes — each change that removes or replaces something asks for the password.
  Recovery codes are shown once, in a dialog, with Copy.

### Acceptance harness
- `create_test_user` also prints a token pair, so scenarios that only need to *be* signed in
  skip the captcha's 3-second wait and the `auth` rate limit; `I am signed in` stores those
  tokens in the browser. Scenarios about signing in go through the real form and captcha.
- `support/altcha.ts` solves a challenge in Node (SHA-256 brute force, like the browser) for
  API-level scenarios; `support/totp.ts` makes authenticator-app codes from the secret.
- Security keys use Chromium's virtual authenticator (WebAuthn over CDP).

# Feature: Sign-in protected by a captcha, rate limits and an optional second factor

## Scenario: AT-0015-01 — Signing in needs a solved captcha
* When I ask for tokens with my username and password but no captcha
* Then I'm refused with "Complete the captcha first."
* And the refusal doesn't say whether my password was right

## Scenario: AT-0015-02 — A captcha solution works once
* Given I asked for tokens with a solved captcha
* When I ask for tokens again with the same solution
* Then I'm refused

## Scenario: AT-0015-03 — The sign-in form solves the captcha, then signs me in
* Given I go to the sign-in page
* Then the "Sign in" button waits for the captcha
* When I sign in with my username and password
* Then I am on the "Chat" page

## Scenario: AT-0015-04 — A wrong password gets a fresh captcha
* Given I go to the sign-in page
* When I sign in with my username and the password "wrong-password"
* Then I see "Wrong username or password"
* When I sign in with my username and password
* Then I am on the "Chat" page

## Scenario: AT-0015-05 — I turn on an authenticator app
* Given I am signed in
* When I open the security settings
* And I add an authenticator app with a code from it and my password
* Then I'm shown 10 recovery codes once
* And two-factor sign-in is on

## Scenario: AT-0015-06 — With 2FA, my password alone isn't enough
* Given I have an authenticator app
* When I ask for tokens with my username, password and a solved captcha
* Then I get no tokens, only a second step
* When I go to the sign-in page
* And I sign in with my username and password
* Then I'm asked for an authentication code

## Scenario: AT-0015-07 — A code from the app finishes signing in
* Given I have an authenticator app
* And I go to the sign-in page
* When I sign in with my username and password
* And I enter a code from my authenticator app
* Then I am on the "Chat" page

## Scenario: AT-0015-08 — A recovery code works once
* Given I have an authenticator app
* When I finish signing in with one of my recovery codes
* Then I'm signed in
* When I finish signing in with the same recovery code again
* Then I'm refused

## Scenario: AT-0015-09 — Guessing codes locks the second step
* Given I have an authenticator app
* When I give 5 wrong codes at the second step
* Then my second step is locked
* And even a right code is refused while it's locked

## Scenario: AT-0015-10 — I add, rename and remove a security key, and sign in with it
* Given I am signed in
* And my browser has a security key
* When I open the security settings
* And I add a security key named "Laptop" with my password
* Then I'm shown 10 recovery codes once
* And my security keys are "Laptop"
* When I rename the security key "Laptop" to "Work laptop"
* Then my security keys are "Work laptop"
* When I sign out and sign in again with my username and password
* And I use my security key
* Then I am on the "Chat" page
* When I open the security settings
* And I remove the security key "Work laptop" with my password
* Then two-factor sign-in is off

## Scenario: AT-0015-11 — Removing the last factor turns 2FA off
* Given I have an authenticator app
* And I am signed in
* When I open the security settings
* And I remove the authenticator app with my password
* Then two-factor sign-in is off
* And signing in asks for no code

## Scenario: AT-0015-12 — Changes need my password
* Given I have an authenticator app
* And I am signed in
* When I open the security settings
* And I try to remove the authenticator app with the password "not-my-password"
* Then I see "That isn't your password."
* And two-factor sign-in is on

## Scenario: AT-0015-13 — Only my own security keys
* Given another user has a security key
* When I try to rename and remove their key by its id
* Then both answer 404
* And their key is unchanged

## Scenario: AT-0015-14 — New recovery codes replace the old ones
* Given I have an authenticator app
* And I am signed in
* When I open the security settings
* And I make new recovery codes with my password
* Then I'm shown 10 recovery codes once
* And my old recovery codes no longer work

## Scenario: AT-0015-15 — The sign-in route is rate limited
* When I ask for tokens 11 times in a minute without a captcha
* Then the last answer is 429

## Scenario: AT-0015-16 — Security headers on the API
* When I call "/api/health/"
* Then the response has a Content Security Policy, a Permissions-Policy and "X-Frame-Options: DENY"

## Scenario: AT-0015-17 — The Django admin's login asks for the captcha and the code
* Given I am a superuser with an authenticator app
* When I sign in to the Django admin with my password and no code
* Then the admin refuses me
* When I sign in to the Django admin with my password and a code from my authenticator app
* Then I'm in the Django admin

## Implementation notes
- **Backend** — `uv add` of the v0.2.0 tarball, then v0.3.0 the same day (see below). `config/settings.py` adds the apps
  (`django_altcha`, `foundation.jobs|security|mfa`, the three allauth apps), the middleware and
  `foundation.security / rest_framework / mfa` (issuer "RAG Lab"); `HATCHET_WORKER_NAME =
  "rag-worker"`. `apps/accounts/urls.py` mounts foundation's `captcha/`, `LoginView` as
  `token/` and `mfa/`; `config/urls.py` calls `protect_admin_login()`. `apps.jobs.hatchet`,
  `registry` and its `hatchet_worker` command are gone (every caller imports
  `foundation.jobs.hatchet.get_hatchet`); `make worker` passes `--slots 20` to keep RAG Lab's
  old default. The health check is never throttled. `create_test_user` prints a token pair and
  takes `--superuser`.
- **Frontend** — `components/altcha.tsx`, `lib/webauthn.ts` and `features/settings/use-mfa.ts`
  are rent-tracker's (same API, same package); `lib/auth.ts` gains the second step; the login
  page and `features/settings/security.tsx` (Settings → **Security**, `?tab=security`). `ApiError`
  now carries DRF's message, so "That isn't your password." shows as written.
- **Tests** — `apps/accounts/test_captcha.py` (AT-01, -02, -15, -16, admin captcha) and
  `test_mfa.py` (AT-05 … -14, -17; keys through `softkey.py`, copied from Eden Tracker). Acceptance:
  `steps/security.steps.ts`, `pages/security-settings.ts`, `pages/admin-login.ts`,
  `support/altcha.ts`, `support/totp.ts`; security keys through Chromium's virtual authenticator.
- **Spec changes while building** — none to the scenarios. Design notes say what the harness does.
- **Found: a django-foundation bug.** On the Django admin's login, the bundled altcha v2 widget
  reads `delay` as a wait before *fetching* the challenge, then solves it in ~2 s, so it shows
  "Verified" before the server's 3 s minimum and a quick click is refused with "That was too
  quick". `pages/admin-login.ts` waited out the difference until the fix landed upstream
  (the SPA's v3 widget uses `minDuration` and isn't affected). **Fixed in django-foundation
  0.3.1** (the admin widget now holds each challenge for the minimum after fetching it); the
  workaround is gone and AT-0015-17 clicks Log in as soon as the widget says Verified.
- **Moved to django-foundation 0.3.0 (2026-12-06)**, which requires hatchet-sdk 2 (`>=2.0.2,<3`;
  hatchet-lite v0.110.5 is above its v0.80 minimum). RAG Lab's own Hatchet code moved with it:
  `run_no_wait` / `aio_run_no_wait` → `run` / `aio_run(..., wait_for_result=False)`;
  `ConcurrencyExpression(limit_strategy=…)` → `ConcurrencyStrategy(strategy="GROUP_ROUND_ROBIN")`;
  `NonRetryableException` → `NonRetryableError`; duration strings ("10m") → `timedelta`;
  `hatchet.event` → `hatchet.events`; `runs.subscribe_to_stream` → `runs.aio_subscribe_to_stream`;
  `hatchet.cron.list().rows` → `hatchet.crons.list()` (a `CronTrigger`'s cron is `.expression`);
  `EmptyModel` is gone (the cron task has its own `NoInput`). `ctx.put_stream` and
  `runs.aio_subscribe_to_stream` still work but are deprecated in favour of durable topic
  streams (`hatchet.streams`); moving the agent stream onto those is left for later.
- **Moved to django-foundation 0.4.0 (2026-12-06)**: secure by default. `foundation.security`
  now takes `debug=DEBUG`; with DEBUG off, cookies are https-only and HSTS is sent unless
  `HTTPS=false`. RAG Lab passes its DEBUG (true in the dev `.env`), so sign-in over plain http
  on :5173 / :8000 is unchanged. `XFrameOptionsMiddleware` is now in `SECURITY_MIDDLEWARE`, so
  `MIDDLEWARE` no longer lists it a second time. Then **0.4.1** (no upgrade steps): adds the
  `foundation.W008` check (debug on but cookies https-only, i.e. `debug=DEBUG` forgotten).
