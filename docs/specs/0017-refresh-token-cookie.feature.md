# 0017 — django-foundation 0.7.1: sign-in tokens in an HttpOnly cookie, and sessions that really end

- **Status:** In progress
- **Depends on:** 0001 (JWT sign-in, websocket), 0015 (django-foundation's sign-in views); django-foundation 0.7.1
- **Django apps:** accounts, realtime
- **Touches:** frontend / backend / infra

## What
RAG Lab moves from django-foundation 0.4.1 to 0.7.1. The long-lived refresh token leaves
`localStorage` for a `Secure`, `HttpOnly`, `SameSite=Strict` cookie that page scripts can't read,
and the short-lived access token is kept only in memory. Signing out ends the session on the server
and in every tab, a stolen refresh token gives itself away when it's reused, and a live websocket
no longer outlasts the sign-in that opened it.

## Why
Today a sign-in can't be ended, and its tokens are easy to copy:

1. **Nothing is revoked.** Refresh tokens rotate, but SimpleJWT's blacklist isn't installed, so
   the old ones keep working for 7 days. **Sign out** only clears the browser's storage. A stolen
   refresh token can be renewed forever, and even a password change doesn't stop it.
2. **Both tokens are in `localStorage`** (`rag.access`, `rag.refresh`), where any script on the
   page can read them. One compromised npm package would be enough.
3. **A websocket is checked once.** It stays open for as long as the connection lasts, even after
   its access token expires or its account is deactivated.

foundation 0.7 fixes 1 and the server half of 2 for all of the owner's projects. This spec adopts
it, does the browser half, and closes 3, which foundation leaves to each project.

What there is to learn: token revocation and reuse detection, what each cookie attribute defends
against, CSRF on routes that read a cookie, and coordinating browser tabs.

## Spec

### Scope
- In:
  - django-foundation 0.4.1 → 0.7.1, with every version's Upgrade steps.
  - The refresh token in foundation's cookie; the access token in memory; one refresh on page load.
  - Sign-out that revokes the session and reaches every tab.
  - Sessions ended by refresh-token reuse and by a password change (foundation does both).
  - Refreshes that don't collide between tabs, or trip the sign-in rate limit.
  - A websocket that closes when its token expires, unless the app renews it.
  - The dev proxy, the deploy docs and the learning pages brought into line.
- Out (later specs):
  - A fixed upper limit on a session's length. It belongs in foundation (its spec 0018 lists it).
  - A list of signed-in devices, and "sign out everywhere".
  - Refusing an access token the moment its session ends. It lives out its 15 minutes.
  - The Django admin's own session cookie, which is already `HttpOnly` and follows `HTTPS`.

### Decisions
1. **Only the refresh token goes in a cookie; the access token stays in memory. Please confirm.**
   This is foundation's design. The browser adds cookies to requests by itself, so an access
   token in a cookie would open every API route and the websocket to CSRF, and each would need its
   own defence. As a header, only two routes (refresh and sign-out) need one. Neither place
   stops a malicious script from making requests while the page is open. What the cookie prevents
   is a script carrying off a credential that lasts for days. An access token lasts 15 minutes.
2. **Use foundation's views and settings; write no token code here.** An earlier draft of this
   spec planned a `RefreshSession` table. foundation uses SimpleJWT's `token_blacklist`
   instead, so that plan is dropped.
3. **Reuse ends every session of the account**, not just the one that was copied (foundation). A
   token that comes back within 10 seconds of being replaced is treated as two tabs racing, and
   only told to try again.
4. **Refresh tokens keep lasting 7 days**, not foundation's default of 14: pass
   `refresh=timedelta(days=7)`. Each refresh starts the 7 days again, as now, so an open tab keeps
   its session alive.
5. **Refresh and sign-out have their own rate limit, foundation's default of 60 a minute per IP.**
   Every page load now refreshes once. In 0.7.0 that counted against signing in's 10 a minute, so a
   few quick reloads could lock out everyone behind one router. 0.7.1 gives the two routes a limit
   of their own (`THROTTLE_REFRESH`), so upgrade straight to it and mount foundation's views as they
   are. Signing in and the second step keep the strict limit, which slows password guessing.
6. **The Vite proxy keeps the browser's `Host`.** Its short form
   (`"/api": "http://localhost:8000"`) sets `changeOrigin: true`, so Django sees
   `localhost:8000` while `Origin` says `localhost:5173`, and foundation answers 403. The long form
   with `changeOrigin: false` makes development match production, with no trusted origin to add.
7. **Tabs take turns with the Web Locks API, and don't share access tokens.** Every refresh and
   sign-out runs inside `navigator.locks.request("rag-auth")`, so each tab sends the newest cookie.
   Browsers offer locks only on https and localhost. Over plain http on the LAN, foundation's
   10-second grace and one retry cover the race. A `BroadcastChannel("rag-auth")` carries only the
   message "signed out", never a token.
8. **Only a 401 means signed out.** No connection, a 5xx, 403 or 429 while refreshing says nothing
   about the session, so the app offers **Try again** instead of the sign-in page.
9. **A sign-out that didn't reach the server isn't a sign-out.** Page scripts can't delete an
   `HttpOnly` cookie, so pretending would sign the person back in on the next load. The app says it
   failed and stays where it is.
10. **A websocket lasts as long as its access token. Please confirm: this goes beyond foundation's
    upgrade.** The server closes it (4401) when the token expires. The app sends a fresh token about
    a minute before that, on the same socket, so an answer being streamed isn't cut off. A session
    that has ended can't get a fresh token, so its sockets close within 15 minutes.
11. **With a public https hostname, sign-in works only over https. Please confirm.** `make compose`
    then sets `HTTPS=true`, which makes the cookie `Secure`, and browsers won't store that from
    `http://<nas>:8020`. Signing in there would last only until the first reload. An install with no
    public hostname has `HTTPS=false` and keeps working over http, with the token unencrypted on
    the LAN as it is today. The alternative, a cookie that isn't `Secure`, would weaken the public
    site to suit the LAN address.
12. **Everyone signs in again once** after the deploy. Older refresh tokens were never recorded,
    so foundation refuses them.

### User experience
- The sign-in page and the second step look and work as they do today.
- Reloading, or opening a link in a new tab, keeps you signed in, with no flash of the sign-in page.
- **Sign out** in the user menu takes this tab and every other open RAG Lab tab to the sign-in page.
- If signing out fails, a toast says "Couldn't sign out. Check your connection and try again." and
  you stay on the page.
- If a page loads but the session can't be checked, it shows the heading "Couldn't open RAG Lab",
  the reason, and a **Try again** button.
- If your session was ended (a password change, or a reused token), the next page load or refresh
  takes you to the sign-in page.

### Design notes
- **Settings** (`config/settings.py`): `rest_framework_simplejwt.token_blacklist` in
  `INSTALLED_APPS`; the `SIMPLE_JWT` block replaced by
  `globals().update(foundation.tokens(env, debug=DEBUG, refresh=timedelta(days=7)))`, after
  `foundation.security(...)`. It turns on rotation with blacklisting and defines the cookie:
  `refresh_token`, `Path=/api/auth/token/`, `HttpOnly`, `SameSite=Strict`, and `Secure` whenever
  `HTTPS` is on (the default unless `DEBUG`).
- **CSRF**: foundation's refresh and sign-out need an `X-Requested-With` header, and an `Origin`,
  when sent, that is this site or in `CSRF_TRUSTED_ORIGINS`. `make compose` already lists the
  deployed addresses there.
- **Data**: SimpleJWT's two tables (outstanding and blacklisted tokens), from its own migrations.
  foundation's marks for revoked tokens go in the existing Postgres cache. Redis is untouched.
- **Hatchet**: foundation's `flush-expired-tokens` (daily, 03:17 UTC) is found by the worker on its
  own, because `foundation.security` is an installed app. The worker needs a restart.
- **Websocket**: in the consumer, `_user_from_token` also returns the token's expiry. The deadline
  task that closes a socket nobody authenticated is replaced, after `auth`, by one that sleeps until
  the expiry. A second `auth` checks the token the same way, must be for the same user, and moves
  the deadline. Closing cancels the socket's relays, as any disconnect does.
- **Known limit**: if the server rotates the token but the answer is lost (a reload at that exact
  moment), the browser is left with the replaced token, and using it after 10 seconds counts as
  reuse. The cost is signing in again on every device.
- **Upgrade steps**: 0.4.2, 0.5.0, 0.6.0 and 0.7.1 have none that apply here (RAG Lab
  already merges `foundation.rest_framework(...)`, which brings the new rate). 0.7.0's are all covered here, except
  `CHECK_REVOKE_TOKEN`, which RAG Lab never set.
- **Deploy step** (README, `### Unreleased`): migrations run by themselves; no new variables;
  everyone signs in again once; with a public hostname, use the https address, because sign-in over
  `http://<nas>:8020` no longer lasts.

### API contract
Every route that hands out tokens now answers with `access` only and sets the cookie.

| Method + path | Request | Response |
|---|---|---|
| `POST /api/auth/token/` | unchanged: `{username, password, altcha}` | `200 {access}` + `Set-Cookie`; or `200 {mfa_required, mfa_token, methods}`, no cookie. Errors unchanged. |
| `POST /api/auth/mfa/login/` | unchanged: `{mfa_token, code}` or `{mfa_token, credential}` | `200 {access}` + `Set-Cookie`. Errors unchanged. |
| `POST /api/auth/token/refresh/` | the cookie, `X-Requested-With`; no body (a token in one is ignored) | `200 {access}` + a new cookie. `401 {detail, code}`: `token_rotated` (retry once; cookie kept), or `token_reused`, `token_not_valid`, `no_active_account` (sign in again; cookie cleared). `403` on a missing header or foreign `Origin`. `429` past 60 a minute per IP, shared with sign-out. |
| `POST /api/auth/token/logout/` (new) | the cookie, `X-Requested-With`; no body | `204` + cookie cleared, whatever the cookie held. `403` and `429` as above. |

Websocket `/ws/events/`, with no new message types:
- Client `{type: "auth", token}` may be sent again on an open socket. The answer is `auth.ok` with
  the same shape, and the deadline moves to the new token's expiry. For a bad token, or another
  user's: `auth.error`, then close 4401.
- Server: closes with 4401 when the last accepted token expires.

### Backend tasks
1. **Upgrade and wiring.** `backend/pyproject.toml` (the v0.7.1 tarball) and `uv lock`;
   `config/settings.py` as in Design notes; `accounts/urls.py` mounts `token/refresh/` and
   `token/logout/`; both are foundation's own views, with no subclasses. Run
   `manage.py migrate` and `manage.py check`, which must report none of `E009`, `E010`, `W011`,
   `E012` or `E013`. pytest: `test_auth.py`, `test_mfa.py` and `test_captcha.py` stop expecting `refresh` in
   answers and refresh with the cookie. New in `test_auth.py`: the cookie's attributes and 7-day
   `Max-Age`; `REFRESH_COOKIE["secure"]` equals `SESSION_COOKIE_SECURE`; sign-out revokes; 11
   refreshes in a minute leave signing in available, while an 11th sign-in is limited. foundation tests rotation, reuse
   and CSRF itself, so don't repeat those. CI runs with `DEBUG` off and local `.env` with it on, so
   no test may assume either value of `Secure`.
2. **Websocket expiry.** `apps/realtime/consumers.py` as in Design notes. pytest in
   `test_consumer.py`: closes at expiry; a fresh token keeps it open past the first expiry and
   leaves background work running; another user's token, a bad one and a deactivated user's close it.
3. **Test users.** `create_test_user` still prints `refresh`, for the specs to put in a cookie.
   Fix its help text and check the token it mints is recorded (`OutstandingToken`).

### Frontend tasks
1. **`vite.config.ts`**: the `/api` proxy in long form with `changeOrigin: false`, and a comment
   saying why.
2. **`lib/auth.ts`**: the access token in a module variable. `refreshAccessToken()` posts with
   `credentials: "same-origin"`, `X-Requested-With` and a 10-second timeout, inside the lock when
   `navigator.locks` exists; after `token_rotated` it waits briefly and retries once; it resolves to
   `null` on a 401 and throws on anything else. Concurrent calls in one tab still share a request.
   `ensureSession()` uses the token in memory, else refreshes. `signOut()` posts to `token/logout/`
   inside the lock, then forgets the token and broadcasts; it throws if the request failed. Refresh
   about a minute before expiry, timed from the token's lifetime (`exp - iat`) rather than the
   computer's clock, and let `socket.ts` subscribe to new tokens. On load, delete `rag.access` and
   `rag.refresh`. Remove `isLoggedIn`, `clearTokens` and `storeTokens`.
3. **Routes**: `_app.tsx`'s `beforeLoad` awaits `ensureSession()`, redirects to `/login` when there's
   no session, and has an `errorComponent` for "Couldn't open RAG Lab". `login.tsx` goes to `/chat`
   when there's a session, and shows the form if that can't be checked. Link previews
   (`defaultPreload: "intent"`) run `beforeLoad` too, so a token in memory must cost no request.
4. **`components/app-sidebar.tsx`**: **Sign out** awaits `signOut()`, and shows the toast if it
   fails. On success, here and in tabs that hear the broadcast: stop the socket, clear React Query's
   cache, go to `/login`.
5. **`lib/api.ts` and `lib/socket.ts`**: a refresh that throws surfaces as an ordinary error, not a
   redirect. The socket sends `auth` again when a new token arrives. After a 4401 it goes to
   `/login` if there's no session, and keeps retrying with its usual delay if the refresh threw.
   Update the contract comments.
6. **`features/benchmarks/api.ts`**: `exportCases` builds its own `Authorization` header with a raw
   `fetch`. Share `api.ts`'s sending code, so it also refreshes on a 401.
7. **System Design page** (`content.ts`): the "Tokens live in localStorage" note, the API and
   `accounts` entries, the websocket note, foundation's version, `LAST_UPDATED`.

### Acceptance tasks
1. `support/app.ts`: `ApiClient` keeps the refresh cookie from `Set-Cookie`, or from
   `create_test_user`, and sends it with `X-Requested-With` on refresh and sign-out.
   `support/hooks.ts` also resets rate limits for 0017.
2. `pages/login-page.ts`: `useTokens` puts the refresh token in the browser's cookie jar
   (`context.addCookies`: `/api/auth/token/`, HttpOnly, Strict) instead of `localStorage`. Every
   spec's "I am signed in" depends on it.
3. `steps/foundation.steps.ts`: "I exchange my refresh token" (AT-0001-03) sends the cookie. No
   wording changes in any existing spec.
4. New `steps/sessions.steps.ts` for the new wording below. Second tabs share the scenario's browser
   context. Time passes in tabs with Playwright's `page.clock`. "Can't be reached" aborts `/api/`
   requests. `runDjango` changes the password, backdates a blacklist row past the 10-second grace,
   and mints an access token that lasts a few seconds.

## What done looks like
- [x] After signing in, `localStorage` and `sessionStorage` hold no token, and no answer contains a
      refresh token
- [x] `manage.py check` reports no foundation errors or warnings in development
- [ ] On the deployed https address, the browser's dev tools show `refresh_token` as `HttpOnly`,
      `Secure` and `SameSite=Strict`
- [x] A chat answer that is streaming when the access token is renewed arrives whole
- [x] `make worker` connects, and Hatchet lists `flush-expired-tokens`
- [x] The README has the `### Unreleased` deploy step, and "Deploying to the NAS" and the comment in
      `scripts/generate_compose.sh` say which address to sign in on
- [x] CLAUDE.md's Auth and websocket conventions describe the cookie, the in-memory access token and
      the socket's expiry
- [x] Every acceptance test below passes (`make acceptance`), and so do `make test` and `make check`
- [x] System Design page and ARCHITECTURE.md match what was built
- [x] `docs/CHANGELOG.md` has an entry and the index in `docs/README.md` is up to date
- [x] Implementation notes are filled in

<!-- Acceptance tests start here. -->

# Feature: Sign-in tokens stay out of page scripts, and ending a session really ends it

## Scenario: AT-0017-01 — Signing in keeps no token where page scripts can read it
* Given I go to the sign-in page
* When I sign in with my username and password
* Then I am on the "Chat" page
* And my browser's storage holds no token
* And my refresh token is in a cookie page scripts can't read

## Scenario: AT-0017-02 — The sign-in answer carries no refresh token
* When I ask for tokens with my username, password and a solved captcha
* Then the answer has an access token and no refresh token

## Scenario: AT-0017-03 — Tokens stored by the older version are deleted
* Given my browser still holds tokens from the older version
* When I go to the sign-in page
* Then my browser's storage holds no token

## Scenario: AT-0017-04 — Two-factor sign-in lasts across a reload
* Given I have an authenticator app
* And I go to the sign-in page
* When I sign in with my username and password
* And I enter a code from my authenticator app
* Then I am on the "Chat" page
* When I reload the page
* Then I am on the "Chat" page

## Scenario: AT-0017-05 — Reloading many times in a minute keeps me signed in
* Given I am signed in
* When I reload the page 12 times
* Then I am on the "Chat" page

## Scenario: AT-0017-06 — Signing out ends the session on the server
* Given I am signed in
* When I sign out, keeping a copy of my refresh token
* Then I am on the sign-in page
* When the copy of my refresh token is used
* Then I'm refused

## Scenario: AT-0017-07 — Signing out in one tab signs out every tab
* Given I am signed in
* And I have RAG Lab open in a second tab
* When I sign out
* Then the second tab is on the sign-in page

## Scenario: AT-0017-08 — A sign-out that fails says so
* Given I am signed in
* When RAG Lab can't be reached
* And I try to sign out
* Then I see "Couldn't sign out. Check your connection and try again."
* And I am on the "Chat" page

## Scenario: AT-0017-09 — A lost connection doesn't sign me out
* Given I am signed in
* When RAG Lab can't be reached
* And I reload the page
* Then I see "Couldn't open RAG Lab"
* When RAG Lab can be reached again
* And I press "Try again"
* Then I am on the "Chat" page

## Scenario: AT-0017-10 — Reusing a replaced refresh token ends the session
* Given I am signed in
* And my first refresh token was replaced a minute ago
* When a copy of my first refresh token is used
* Then I'm refused
* When I reload the page
* Then I am on the sign-in page

## Scenario: AT-0017-11 — Changing my password ends my session
* Given I am signed in
* When an admin changes my password
* And I reload the page
* Then I am on the sign-in page

## Scenario: AT-0017-12 — Two tabs renewing at once both stay signed in
* Given I am signed in
* And I have RAG Lab open in a second tab
* When 15 minutes pass in both tabs
* And I reload both tabs at the same time
* Then both tabs are on the "Chat" page

## Scenario: AT-0017-13 — Another site can't use my refresh cookie
* When another site asks for a new access token with my refresh cookie
* Then I'm refused with status 403

## Scenario: AT-0017-14 — A refresh without the app's header is refused
* When I exchange my refresh token without the app's header
* Then I'm refused with status 403

## Scenario: AT-0017-15 — A websocket closes when its token expires
* Given my websocket is connected with a token that lasts 3 seconds
* Then my websocket is closed with code 4401 when the token expires

## Scenario: AT-0017-16 — A fresh token keeps the websocket open
* Given my websocket is connected with a token that lasts 3 seconds
* When I send my websocket a fresh token
* Then my websocket is still open after the first token expires

## Scenario: AT-0017-17 — Expired tokens are cleaned up every day
* Then Hatchet has the cron "17 3 * * *" for "flush-expired-tokens"

## Implementation notes
Built 2026-12-24. Waiting on one check before Done: the cookie's attributes on the deployed https
address. Locally, starting with `HTTPS=true` does produce `HttpOnly; SameSite=Strict; Secure`.

- **Key files**: `config/settings.py` (`foundation.tokens`), `apps/accounts/urls.py`,
  `apps/realtime/consumers.py` (one deadline at a time), `frontend/src/lib/auth.ts` (tokens, renewal,
  tabs, sign-out), `lib/api.ts` (`apiFetch`), `lib/socket.ts`, `routes/_app.tsx`,
  `acceptance/steps/sessions.steps.ts`.
- **Seen failing first**: 16 of 17 scenarios. AT-0017-04 passed already: it guards existing
  behaviour.
- **Refresh and sign-out requests use `keepalive`** (not in the spec). They finish even if the page
  is reloaded meanwhile, so the browser gets the new cookie. That narrows the "known limit" in
  Design notes to a connection that really drops.
- **The end of a session is handled in one place**, `_app.tsx`, for signing out here, in another tab
  or by the server, instead of partly in `app-sidebar.tsx`.
- **Streaming across a renewal** was checked once in a real browser with a temporary scenario: same
  socket, whole answer. pytest covers the server's side (`test_at_0017_16`).
- **Running the specs in parallel** trips foundation's limit of 60 refreshes a minute per IP, since
  every scenario comes from one address. `make acceptance` runs one at a time and stays under it; for
  `--parallel`, start the API with a higher `THROTTLE_REFRESH`.
