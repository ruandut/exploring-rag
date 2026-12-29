# Architecture — what is used for what

> Kept in sync with the in-app **System Design** page (`frontend/src/features/system-design/content.ts`).
> Last updated: 2026-12-24 (specs 0001–0017; the refresh token in an HttpOnly cookie and revocable sessions, spec 0017).
> Status: ✅ live · 🧪 demo (wired with fake data) · 📝 planned (spec drafted)

## The picture

```
                    ┌──────────────┐  ORM   ┌────────────────────────┐        ┌──────────────┐
          REST+JWT  │  Django API  │───────▶│ Postgres + pgvector    │◀───────│ LLM provider │ 📝
   ┌───────────────▶│  DRF         │        │ db "rag" + db "hatchet"│ vectors│ OpenAI-compat│
   │                └──────┬───────┘        └───────────▲────────────┘   ┌────┴──────▲───────┘
   │                       │ start run                   │ state         │           │ HTTPS
┌──┴──────┐                ▼                             │               │           │
│ Browser │         ┌─────────────────────────────────────┴─┐   gRPC   ┌──┴───────────┴─┐
│ React   │         │ Hatchet engine (hatchet-lite)          │◀────────▶│ Hatchet worker │
│ (Vite+) │         │ queue · retries · concurrency · cron   │          │ (Django tasks) │
└──┬──────┘         │ streams · dashboard :8888              │          └───────┬────────┘
   │                └─────────────────────▲─────────────────┘                  │ progress
   │ WebSocket      ┌──────────────┐      │ run + subscribe to stream          │ events
   └───────────────▶│  Channels    │──────┘                                    ▼
                    │  /ws/events/ │◀──────────── group_send ───────── ┌──────────────┐
                    └──────────────┘                                   │ Redis        │
                                                                       │ channel layer│
                                                                       └──────────────┘
```

## Technology → responsibility

### Frontend (`frontend/`)
| Tech | Used for | Where |
|---|---|---|
| **Vite+** (`vp`) | Dev server, build, lint (Oxlint), format (Oxfmt), type-check, tests, dependency management | `vite.config.ts`, `package.json` scripts |
| **React 19** | UI | `src/` |
| **TanStack Router** | File-based routes, auth guard (`beforeLoad`), code-splitting | `src/routes/` — `_app.tsx` is the authenticated layout |
| **React Query** | All server state (`/api/*`): caching, refetching, mutations | `useQuery` / `useMutation` in routes; client in `main.tsx` |
| **shadcn/ui** | Components (sidebar/nav drawer, cards, tabs, forms…), vendored into the repo | `src/components/ui/` |
| **Tailwind v4** | Styling, theme tokens, dark mode | `src/index.css` |
| **next-themes** | Light/dark/system theme toggle | `main.tsx`, user menu |
| **sonner** | Toast notifications | `components/ui/sonner.tsx` |
| Native **WebSocket** | Single live connection per tab; auto-reconnect; JWT as first message, and again before it expires | `src/lib/socket.ts` |
| **altcha** (web component) | Proof-of-work captcha on the sign-in form (spec 0015) | `src/components/altcha.tsx` |
| **WebAuthn** (`navigator.credentials`) | Security keys and passkeys for two-factor sign-in | `src/lib/webauthn.ts`, `src/features/settings/security.tsx` |

### Backend (`backend/`)
| Tech | Used for | Where |
|---|---|---|
| **uv** | Python version, venv, dependencies, running commands | `pyproject.toml`, `uv.lock` |
| **Django 6** | Project, ORM, admin, migrations | `config/`, `apps/*` |
| **DRF** | REST endpoints, validation (serializers), permissions | `apps/*/views.py` |
| **SimpleJWT** | Access tokens (15 min, in the page's memory, sent as a header) and refresh tokens (7 days, renewed on use, in an `HttpOnly` cookie), with `token_blacklist` so a session can be ended; configured by `foundation.tokens()` | `config/settings.py`, `apps/accounts/`, `src/lib/auth.ts` |
| **django-foundation** 0.7.1 | Shared with the owner's other projects (release tarball from GitHub). `foundation.security`: ALTCHA captcha on sign-in and the admin login, DRF rate limits, security headers (CSP, Permissions-Policy, X-Frame-Options; https-only cookies and HSTS unless `DEBUG`), a Postgres cache table, the refresh token's cookie, refresh and sign-out with reuse detection, and the daily `flush-expired-tokens` task. `foundation.mfa`: two-factor sign-in on **django-allauth**'s `allauth.mfa` (TOTP app, WebAuthn keys, recovery codes; secrets Fernet-encrypted with `MFA_ENCRYPTION_KEY`). `foundation.jobs`: the Hatchet client, task discovery, `manage.py hatchet_worker` | `config/settings.py`, `apps/accounts/urls.py`, `config/urls.py` |
| **Channels + Daphne** | ASGI server; websocket consumer at `/ws/events/` | `config/asgi.py`, `apps/realtime/` |
| **channels-redis** | Channel layer so other processes (workers) can reach a user's sockets | `CHANNEL_LAYERS` in settings |
| **Hatchet SDK** 2 | Define tasks, start runs (`run(..., wait_for_result=False)`), stream, cancel, cron; the worker process | `foundation.jobs` (client + worker), tasks in each app's `tasks.py` |
| **pgvector** (Python) | `VectorField` + extension migration | `apps/core/migrations/0001_pgvector.py`, `apps/rag/models.py` |
| **pypdf**, **python-docx** | Extracting text from PDF and Word files | `apps/rag/parsing.py` |
| **django.contrib.postgres** | Generated `tsvector` + GIN index for keyword search | `apps/rag/models.py` |
| **openai** SDK | OpenAI-compatible endpoints (chat + embeddings) | `apps/providers/llm/openai_compat.py` |
| **anthropic** SDK | Claude via the Messages API: adaptive thinking, effort, refusal fallbacks, prompt caching | `apps/providers/llm/anthropic_adapter.py` |
| **google-genai** SDK | Gemini: thought summaries, function calling, embeddings | `apps/providers/llm/google_adapter.py` |
| **cryptography** (Fernet) | Encrypting LLM API keys at rest (`FIELD_ENCRYPTION_KEY`) | `apps/providers/crypto.py` |
| **django-environ** | Settings from `backend/.env` | `config/settings.py` |
| **pytest / pytest-django / ruff** | Tests and lint/format | `conftest.py`, `apps/*/test_*.py` |

### Backend Django apps (layered)

Lower layers never import higher ones — enforced by `apps/core/test_architecture.py`.

```
 Layer 5 │                     benchmarks
 Layer 4 │  chat
 Layer 3 │  agents            evals
 Layer 2 │  rag               scoring
 Layer 1 │  library           providers
 ────────┼──────────────────────────────────────  domain ▲  platform ▼
Platform │  jobs ─▶ realtime ─▶ core ◀─ accounts
```
An app may import only from lower layers, and only the ones listed for it in
`ALLOWED_DEPENDENCIES` (e.g. `chat` → agents, providers, rag; `evals` → library, providers, scoring; `scoring` → providers;
`benchmarks` → evals, scoring, agents, rag, library, providers).

| App | Layer | Owns | Status |
|---|---|---|---|
| `core` | platform | health, pgvector extension, shared base code | ✅ |
| `accounts` | platform | users, `/me`; mounts foundation's sign-in, refresh and sign-out (`token/…`), captcha (`captcha/`) and 2FA (`mfa/`) routes | ✅ 0001, 0015, 0017 |
| `realtime` | platform | websocket gateway, `send_to_user()`, ws message-handler registry | ✅ |
| `jobs` | platform | Hatchet event keys, the run-stream relay, demo tasks + demo ws handlers (client, worker, discovery: `foundation.jobs`) | ✅ |
| `providers` | domain | default provider + **connections**, each with a **kind** (OpenAI-compatible / Anthropic / Google); the **adapter layer** `llm/` (one neutral interface, one adapter per kind, the only place a provider SDK is imported); `adapter_for()`, `chat_target()`, model catalogue, Test connection | ✅ 0004–0005, 0008, 0010 |
| `library` | domain | folders, documents, uploads, statuses; emits `document.uploaded` / `document.moved` / `document.reindex_requested` | ✅ 0003, 0010 |
| `rag` | domain | **embeddings** (`EmbeddingIndex`: coverage, model, chunking), indexing per embedding (parse once, chunk + embed per index) + answering in one index (`retrieval.py`, `generation.py`) | ✅ 0003–0005, 0010 |
| `agents` | domain | agent config (system message + RAG options), agent loop (`runner.py`), `agent-run` task | ✅ 0005, 0010 |
| `chat` | domain | conversations (agent + embedding + model) + messages, delete (cancels the active run), `agent.ask`/`agent.cancel` websocket handlers | ✅ 0005, 0009, 0010 |
| `scoring` | domain | **how to score**: retrieval metrics, LLM-judge rubrics, aggregation, boundaries — no models | ✅ 0006 |
| `evals` | domain | **what to test**: suites, cases (relevant documents + evidence), metrics, boundaries, judge, JSONL | ✅ 0006 |
| `benchmarks` | domain | **running tests**: runs, case results, per-phase timings, Hatchet fan-out, live progress, comparisons, retries, model speed | ✅ 0006, 0011 |

How domain apps plug into the platform without the platform importing them:
- **Websocket**: `@ws_handler("agent.ask")` in the app, imported from `AppConfig.ready()`.
- **Background work**: `TASKS = [...]` in `<app>/tasks.py`, discovered by the worker.
- **Lower → higher triggers**: Hatchet events (`on_events=[...]`) or Django signals.

### Infrastructure (`docker-compose.yml`)
| Service | Used for | Port |
|---|---|---|
| **Postgres 18 + pgvector 1.0** | App data, documents, chunks + embeddings (HNSW), Hatchet's own DB | 5432 |
| **Redis 8** | Channels layer **only** | 6379 |
| **hatchet-lite** | Hatchet engine + API + dashboard; uses Postgres as its queue (no RabbitMQ) | 8888 UI, 7077 gRPC |
| **Ollama** (optional, on the host) | Local models for agents (e.g. `gemma4:e4b`), added as a connection | 11434 |

### Production (the NAS: `Dockerfile`, `deploy/compose.template.yml`)
One image, `ghcr.io/ruandut/exploring-rag`, built by `release.yml` for linux/amd64 and run as two
containers next to the same Postgres + pgvector, Redis and hatchet-lite as development. The
generated Compose file (`make compose` → `deploy/rag.compose.yml`, gitignored, holds the secrets)
is pasted into the UGOS Docker app. See the README's "Deploying to the NAS".

| Container | Runs | Port |
|---|---|---|
| **web** | Daphne `config.asgi:application`: API, `/ws/events/` and the built SPA through WhiteNoise, one origin like Vite's dev proxy; `migrate` + `bootstrap_admin` on start | 8020 on the NAS → 8000 |
| **worker** | `manage.py hatchet_worker --slots 20` | — |
| **postgres / redis / hatchet** | As in development; only reachable inside the project's network. hatchet mints the API token into a shared volume, which web and worker read on start | — |

Uploads live in the `rag-lab-media` volume, mounted by web (writes) and worker (parses).

## Who calls whom

| From → To | How | Why |
|---|---|---|
| Browser → API | `fetch /api/*` with `Authorization: Bearer` (Vite proxies in dev) | CRUD, login, start jobs |
| Browser → API, sign-in only | `POST /api/auth/token/refresh/` and `logout/` with the refresh token's cookie, `X-Requested-With` and our own `Origin` | A new access token on every page load and every 14 minutes; ending the session |
| Browser ↔ Channels | WebSocket `/ws/events/`, first message `{type:"auth"}`; closed (4401) when that token expires unless the same message brings a fresh one | Live progress + agent streams |
| API → Hatchet | `task.run_no_wait(input)` | Queue background work, return `run_id` immediately (202) |
| Channels (chat handler) → agents → Hatchet | `agents.services.astart_run` → `agent_run.aio_run_no_wait`; `runs.subscribe_to_stream`; `runs.aio_cancel` | Agent runs streamed to the socket that asked; reply saved by chat |
| Hatchet → Worker | gRPC assignment | Executes tasks with retries/concurrency/rate limits |
| Worker → Redis → Channels | `asend_to_user()` → `group_send("user.<id>")` | Job progress reaches every open tab |
| API (delete chat) → Hatchet + Redis → Channels | `runs.cancel(active_run_id)`; `send_to_user(..., cancel_background=run_id)` | A REST request stops a run and the relay task held by whichever socket started it |
| Worker → Postgres | Django ORM | Store chunks/vectors, read config |
| Worker → LLM | Through an adapter: OpenAI-compatible HTTP, Anthropic Messages, or Gemini (streaming) | ✅ embeddings via each embedding's endpoint + model; chat via the chat's chosen connection + model (default, Ollama, Claude or Gemini) |
| API → LLM | OpenAI-compatible HTTP (+ Ollama's `/api/version`, `/api/show`) | Test connection (chat), embedding Test (one embedding call), model picker catalogue |
| library → rag | Hatchet events `document.uploaded`, `document.moved`, `document.reindex_requested` | Lower layer triggers higher layer without importing it |
| rag → library | `library.services.set_status()` | Higher layer may call lower; also sends websocket `document.status` |

## Hatchet tasks

| Task | Trigger | Features | Status |
|---|---|---|---|
| `demo-index` | `POST /api/jobs/demo-index/` | retries=2, exponential backoff, max 2 concurrent per user, progress events | ✅ (fake work) |
| `demo-agent` | websocket `agent.ask` | streams `agent.*` events, cancellable | 🧪 |
| `flush-expired-tokens` (`foundation.security`) | cron `17 3 * * *` | deletes refresh tokens that have expired | ✅ |
| `nightly-housekeeping` | cron `0 3 * * *` | cron | ✅ (no-op) |
| `route-document` (rag) | events `document.uploaded`, `document.moved`, `document.reindex_requested` | finds the embeddings covering the document, drops it from ones that no longer do, queues `index-document` per embedding | ✅ |
| `sync-embedding` (rag) | create / edit / re-index an embedding | queues only the documents gained (all on a re-index); 1 at a time per embedding | ✅ |
| `index-document` (rag) | `route-document` / `sync-embedding` | parse (cached) → chunk → embed → store in one embedding; stale versions discarded; 3 per user; retries 2; user errors non-retryable | ✅ |
| `agent-run` (agents) | websocket `agent.ask` (via chat) | streamed tool-calling loop; no retries; 2 per user; checks `ctx.is_cancelled` per token; no-tools fallback | ✅ |
| `benchmark-run` → `benchmark-case` (benchmarks) | Benchmarks → Run / Retry failed cases / Stop run / Resume | child runs via `run_many`, 2 per user, children record failures instead of raising; parent aggregates + checks boundaries; Stop cancels the parent in Hatchet and flags the cases in Postgres (0012) | ✅ |
| `generate-testset` (evals) | Benchmarks → Generate | LLM writes Q/A/evidence + refusal cases from sampled chunks | 📝 0007 |

## RAG pipeline (where each step will live)

| Step | Implementation | Status |
|---|---|---|
| Upload & store | DRF multipart → `Document(queued)` → event `document.uploaded` on commit | ✅ |
| Parse | pypdf / python-docx / UTF-8 by extension; empty → failed with reason | ✅ |
| Chunk | Fixed / recursive / markdown / semantic / parent-document, approximate tokens | ✅ |
| Embed | User's embeddings endpoint, batches of 64, heading path prepended | ✅ (rate limits 📝) |
| Store | `Chunk.embedding vector` + `dimensions`, partial HNSW per size, generated `tsvector` + GIN | ✅ |
| Query transform | none / multi-query / HyDE / step-back (per agent) | ✅ |
| Retrieve | pgvector `<=>` cast to `vector(N)`, full-text (OR-ed lexemes), hybrid RRF, MMR, top-k, folder scope | ✅ |
| Rerank | LLM rerank ✅; cross-encoder 📝 (needs a local model) | ✅ |
| Augment | system message + RAG rules + last 20 messages + `[doc#chunk]`-tagged passages | ✅ |
| Generate | stuff / cited / map-reduce / refine / corrective, streamed | ✅ |
| Agent loop | `search_documents` tool, ≤4 rounds, retrieve-then-answer fallback for non-tool models | ✅ |
| Stream to UI | `ctx.aio_put_stream` → consumer → websocket → Chat | ✅ |

## Testing — executable specs

Specs are Markdown that Cucumber executes (Specification by Example / BDD).

```
docs/specs/NNNN-name.feature.md  ──▶  Cucumber.js  ──▶  acceptance/steps/*.steps.ts
 (prose + # Feature:             (Markdown with      (thin: read like the spec)
  ## Scenario: AT-… bullets)      Gherkin parser)             │
                                                              ▼
            acceptance/pages/* (Playwright page objects) · support/app.ts (ApiClient, test users)
            support/socket.ts (SocketClient) · support/fake-llm.ts (OpenAI-compatible fake)
                                                              │
                                                              ▼
                     running app: Vite :5173 → Django/Channels :8000 → Hatchet worker
```

| Layer | Tool | Proves | Command |
|---|---|---|---|
| Executable specs | Cucumber.js 13, Playwright (Chromium), `ws`, fetch | Behaviour promised in each spec, end to end | `make acceptance` |
| Unit / integration | pytest, pytest-django, Channels communicator | Services, serializers, permissions, consumer protocol | `make test` |
| Architecture guard | pytest + `ast` | Django app layering | `make test` |
| Static | ruff, Oxlint (type-aware), tsc | Style, lint, types | `make check` |
| CI | GitHub Actions (`.github/workflows/ci.yml`) | `make check` (job `lint`) and `make test` (job `test`, pgvector service) on every pull request and push to `main`; both required to merge | automatic |
| Release | GitHub Actions (`.github/workflows/release.yml`) | After CI passes on `main`: a new version in `backend/pyproject.toml` becomes a `vX.Y.Z` tag and GitHub Release (notes from the README) | automatic |

- Only specs with Status Approved / In progress / Done run (`acceptance/cucumber.mjs`); strict
  mode fails on undefined steps.
- Every scenario: fresh user (`manage.py create_test_user`, DEBUG only, which also mints the
  user's tokens so "I am signed in" skips the captcha), fresh browser context and sockets. Specs
  about signing in (0001, 0015) reset the rate-limit counters first and use the real form;
  `support/altcha.ts` solves captchas in Node, `support/totp.ts` makes authenticator codes, and
  Chromium's virtual authenticator stands in for a security key. Failures attach a screenshot to `acceptance/reports/acceptance.html`.
- No real LLM in specs — a local fake server; real-model quality is Benchmarks' job.
- The System Design page reads `docs/specs/*.md` at build time, and spec 0002 checks the page lists
  every spec and Django app on disk, so docs can't drift silently.

## Evaluation (spec 0006)

| Group | Metrics | Scored by |
|---|---|---|
| Retrieval | hit rate@k, recall@k, precision@k, MRR, nDCG@k | exact maths vs labelled relevant chunks |
| Generation | faithfulness, answer relevancy, context precision/recall, answer correctness, citation accuracy | LLM judge (temp 0, stored rubric + reasoning) |
| Behaviour | refusal rate ✅; injection resistance, format compliance 📝 0007 | judge / rules |
| Operational | TTFT, total latency (p50/p95), answer tokens (approx.), error rate ✅; cost 📝 0007 | measured |

A run passes only when every case passed (no error, every score ≥ the case threshold) and every
optional boundary (`metric · aggregate · comparator · value`) holds.

## Decisions log

| Date | Decision | Why |
|---|---|---|
| 2026-10-24 | Hatchet instead of Spark / Celery / RQ / django.tasks | Spark is a batch engine, not a task queue. Celery on Redis has no DLQ/requeue UI. Hatchet gives a run UI with replay/cancel, rate limits, per-user concurrency, cron and streaming, and stores state in Postgres. |
| 2026-10-24 | Agent runs are Hatchet tasks, streamed through Channels | Every agent run is observable, cancellable and replayable in the Hatchet UI. |
| 2026-10-24 | Postgres + pgvector for vectors | One database; SQL filtering by owner/folder alongside vector search. |
| 2026-10-24 | Redis only for the Channels layer | Hatchet uses Postgres for its queue, so Redis has one job. |
| 2026-10-24 | JWT as first websocket message | Browsers can't set headers on websockets; URLs leak into logs. |
| 2026-10-24 | Channels Redis `socket_timeout: 15` | redis-py 8's 5 s default equals channels-redis' 5 s BZPOPMIN, which randomly dropped sockets. |
| 2026-10-24 | One Django app per domain, layered, enforced by a test | Keeps features separable and the dependency graph acyclic; the test catches drift immediately. |
| 2026-10-24 | Websocket handler registry + task auto-discovery | Lets domain apps plug into platform apps (`realtime`, `jobs`) without the platform importing them. |
| 2026-10-24 | Benchmarks split into `scoring` / `evals` / `benchmarks` | One responsibility each (how to score / what to test / running tests). `scoring` stays pure and testable; suites don't depend on agents, so they're reusable; only `benchmarks` sees everything, and nothing depends on it. |
| 2026-10-24 | Eval relevance by document + evidence snippet, not chunk number | Chunk numbers change on every re-index or chunking change; documents and quoted evidence don't. |
| 2026-10-24 | Executable specs: Markdown with Gherkin run by Cucumber.js + Playwright | Specs stay readable documents *and* become the acceptance suite, so docs can't drift from behaviour. Cucumber reads `.feature.md` natively; TypeScript step defs run via Node type stripping. |
| 2026-10-24 | Fake OpenAI-compatible server for specs | Deterministic, free, offline; exercises the real HTTP path through the openai SDK. |
| 2026-10-24 | Fernet-encrypted, write-only API keys | A DB dump doesn't leak keys; the browser never receives them (only the last 4). |
| 2026-10-26 | Benchmark timings measured from the agent's existing events | The benchmark's `emit` callback timestamps `agent.*` events, so the agent loop and the websocket contract don't change; boundaries are rounded once so phases sum to the total exactly. Judge time is kept apart so it never counts as the target's speed. |
| 2026-10-26 | Stopping a benchmark: database flag first, Hatchet cancel second | Sync Hatchet tasks can't be killed mid-call, and cancel may arrive late; a `cancelled` status that every case checks (at start, and via `is_cancelled` while streaming) is reliable, and results are saved only while a case is still pending. |
| 2026-10-24 | Re-index needs explicit confirmation (409 `reindex_required`) | Embedding/chunking changes invalidate every vector; the user must opt in. |
| 2026-10-24 | Unsized `vector` column + partial HNSW index per common dimension | Each user brings their own embedding model; HNSW requires a fixed size, so one index per size (384/768/1024/1536) covers the common models and other sizes fall back to exact search. |
| 2026-10-24 | Approximate token counting | Avoids model-specific tokenizers and runtime vocabulary downloads; accurate enough for chunk sizing. |
| 2026-10-24 | Websocket `document.status` patches React Query caches | Live status without polling; the server stays the source of truth. |
| 2026-10-24 | Extra model connections (e.g. Ollama) per agent; embeddings stay on the default provider | You asked for local models. Answers can come from any model, but every stored vector must come from one embedder to be comparable. |
| 2026-10-24 | Agent loop falls back to retrieve-then-answer when a model rejects tools | Many local models lack tool calling; they should still answer from your documents. |
| 2026-10-24 | chat (top layer) owns `agent.ask`; agents owns the loop | Persistence needs the conversation; the loop must not depend on chat. Matches the app layering. |
| 2026-10-24 | Fake provider uses a toy 8-topic embedding | Deterministic semantic behaviour in specs — and, like real embedders, it ignores codes, so hybrid search's value is testable. |
| 2026-10-24 | An unreadable judge verdict fails the case | Found with real Gemma: reasoning models spend tokens thinking, so judges returned cut-off/empty JSON and runs passed with n/a scores. A broken evaluation must never look like a pass. |
| 2026-10-24 | `evals` may import `scoring` and `providers` | Suites validate metric ids against the scoring registry and pick a judge connection; neither app depends back, so no cycle. |
| 2026-10-25 | Embeddings are named indexes (spec 0010); one model per index; chat picks agent + embedding + model | Lets you compare models and chunking on the same documents. Retrieval filters by `embedding_index_id`, so indexes never mix; `provider.embedding_changed` is gone because the model lives inside `rag`; `chat → rag` added. |
| 2026-10-25 | Native provider adapters behind one neutral interface (spec 0008) | Claude and Gemini through their own SDKs so thinking, refusals and caching work properly; the agent loop, retrieval, judges and indexing stay single, provider-free code paths, and the UI's `agent.*` events don't change per provider. |
| 2026-10-25 | Deleting a chat cancels its run via `Conversation.active_run_id` + `cancel_background` on the user group | Replies are saved only when the stream ends, so the run had to be recorded to be findable from REST; the relay lives in the socket's process, so the platform group message (not a new event type) reaches it. |
| 2026-12-06 | Sign-in protection and 2FA from django-foundation, not written here (spec 0015) | The same package guards rent-tracker and Eden Tracker, so a fix there reaches every project. Its cache is a Postgres table, so Redis stays only the Channels layer. `foundation.jobs` replaced the identical client/registry/worker copy in `apps.jobs`; `apps.jobs` keeps RAG Lab's own events and demo tasks. `foundation.backups` is left out for now (it isn't in the NAS deploy either). |
| 2026-12-06 | Specs mint tokens instead of signing in, except specs about signing in | A real sign-in costs a 3 s captcha and counts against the 10/min per-IP limit; ~150 scenarios would be slow and throttled. |
| 2026-12-06 | django-foundation 0.3.0 → hatchet-sdk 2 | The package moved to SDK 2, so RAG Lab did too (one SDK per process). The agent stream stays on `ctx.put_stream` + `runs.aio_subscribe_to_stream`, deprecated in SDK 2 but working; SDK 2's durable topic streams would also replay chunks sent before the browser subscribed, worth a spec of its own. |
| 2026-12-06 | django-foundation 0.4.0: secure by default, `debug=DEBUG` passed in | With DEBUG off the package turns on https-only cookies and HSTS by itself; passing DEBUG keeps the local http dev setup signing in. A deploy behind a TLS proxy sets `NUM_PROXIES` (0.2.0's deploy steps). |
| 2026-12-06 | Trunk-based development: short branches, pull requests into a protected `main`, CI + Dependabot + CodeQL | Same flow as rent-tracker. `main` stays green because CI must pass and the branch be current before a merge. `make acceptance` stays local: it needs the whole app and a browser. Releases came later (0.2.0). |
| 2026-12-06 | Releases: a version bump merged into `main` is tagged `vX.Y.Z` by `release.yml`, first 0.2.0 | Deploys need a fixed thing to take. Same flow as django-foundation: the version in `backend/pyproject.toml` (mirrored in `frontend/package.json`), notes in the README with **Deploy steps** first, a tag only after CI passes on `main`. No image or wheel is built yet: a deploy takes the tag's source. |
| 2026-12-07 | Deployed to the UGREEN NAS as one GHCR image + a generated Compose file, like rent-tracker and the CV site | The NAS only pulls (`latest` = newest release), so it never needs the source or build tools. One image for web and worker keeps them on the same code. Django serves the SPA through WhiteNoise from Daphne, so the browser still sees one origin (as with Vite's proxy) and no nginx is needed. The Compose file is generated so every deploy gets its own secrets, and regenerating it keeps them (the database and encrypted API keys only open with the originals). `bootstrap_admin` makes the first login, since there's no sign-up page. |
| 2026-12-24 | Refresh token in an `HttpOnly` cookie, access token in memory, not both in cookies (spec 0017) | Scripts can't carry off a credential that lasts for days, and only two routes read a cookie, so only two need a CSRF defence. Signing out, a password change or a reused refresh token now ends sessions on the server (django-foundation 0.7.1). The websocket closes with its token, which foundation leaves to each project. With a public https hostname the cookie is `Secure`, so signing in over the LAN's http address doesn't last. |
