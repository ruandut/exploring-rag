# Security policy

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately through
**[Security → Report a vulnerability](https://github.com/ruandut/exploring-rag/security/advisories/new)**
on this repository. You'll get a reply within a few days, and credit in the advisory once it's
fixed, if you'd like it.

Useful things to include: what an attacker could do, the steps to reproduce it, and the commit you
tested.

## Supported versions

This is a learning project with no releases: only `main` gets fixes.

## Scope

In scope: the Django API and websocket, the React app, and the Hatchet tasks. Out of scope: the
local-only Docker Compose infrastructure (Postgres, Redis and hatchet-lite with default
credentials, meant for a developer's machine), and denial of service by volume.

## How the app protects data

- Every row with user data has an `owner`, and every query filters by it.
- Sign-in uses short-lived JWTs, a proof-of-work captcha, rate limits and optional two-factor
  (authenticator app, recovery codes or security key), from django-foundation.
- Websockets authenticate with their first message, never with a token in the URL.
- LLM API keys and two-factor secrets are encrypted at rest and never returned by the API.
