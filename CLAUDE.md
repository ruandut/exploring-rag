# CLAUDE.md — RAG Lab

A learning project: users log in, upload documents into folders, configure an OpenAI-compatible
LLM, choose RAG strategies, configure agents, and chat with them while watching the agent's
thinking / tool calls / retrieval / tokens stream live.

The owner is learning this stack. Explain *why* in code comments where a choice isn't obvious,
and keep the **System Design page** and **ARCHITECTURE.md** accurate — they are the learning material.

## Architecture (do not drift without discussing first)

| Concern | Use | Never use instead |
|---|---|---|
| Frontend build/tooling | **Vite+ (`vp`)** | raw `pnpm add` / `npm i`, separate eslint/prettier |
| Routing | TanStack Router (file routes in `frontend/src/routes`) | react-router |
| Server state | React Query | global stores for API data |
| UI | shadcn (`frontend/src/components/ui`, vendored) + Tailwind v4 | other component libs |
| API | Django 6 + DRF + SimpleJWT | |
| Python tooling | **uv** (`uv add`, `uv run`) | pip, poetry, venv by hand |
| Realtime | Django Channels, single socket `/ws/events/` | SSE, polling, extra socket endpoints |
| Background work, agents, cron | **Hatchet** (client + worker from `foundation.jobs`; tasks in each app's `tasks.py`) | Celery, RQ, django.tasks, threads |
| Sign-in protection, 2FA, security headers | **django-foundation** (`foundation.security`, `foundation.mfa`), shared with the owner's other projects | hand-rolled captcha / rate limits / TOTP in this repo |
| Database + vectors | Postgres + pgvector | separate vector DBs |
| Redis | **Only** the Channels layer | queues, caching, sessions |
| LLM | `providers` adapters only (`apps/providers/llm/`): OpenAI-compatible, Anthropic (`anthropic` SDK), Google (`google-genai` SDK) — one neutral interface | importing a provider SDK anywhere else (enforced by `test_architecture.py`) |

Full map of what is used for what: [ARCHITECTURE.md](ARCHITECTURE.md).

## Repo layout

```
backend/                 Django project (uv)
  config/                settings, urls, asgi (HTTP → Django, WS → Channels)
  apps/                  one Django app per concern — see "Django apps" below
frontend/                React app (Vite+)
  src/routes/            TanStack file routes; _app.tsx = authenticated layout with nav drawer
  src/features/<area>/   feature code (chat, system-design, …)
  src/lib/               api.ts (fetch + JWT refresh), auth.ts, socket.ts (event contract types)
  src/features/system-design/content.ts   ← System Design page content (keep in sync!)
docs/                    README (how specs work + index), CHANGELOG, _TEMPLATE
  specs/                 one executable spec per change or feature (*.feature.md, Markdown with Gherkin)
acceptance/              Cucumber.js step definitions, page objects, API/socket clients, fake LLM
.github/                 CI workflow, Dependabot, CODEOWNERS, pull request template (see CI/CD)
infra/                   docker init scripts
docker-compose.yml       Postgres+pgvector, Redis, hatchet-lite (infra only, development)
Dockerfile               production image: SPA build + Django (web = Daphne, worker = Hatchet worker)
deploy/compose.template.yml  the NAS's Compose file; `make compose` (scripts/generate_compose.sh)
                         fills it in as deploy/rag.compose.yml (gitignored: it holds the secrets)
```

## Commands

```bash
make up            # postgres, redis, hatchet-lite
make api           # Django + Channels on :8000
make worker        # Hatchet worker
make web           # Vite+ dev server on :5173
make test          # backend pytest
make check         # ruff + vp check
make compose       # generate the NAS's Compose file (keeps existing secrets)
```

Frontend: always `vp` (`vp add <pkg>`, `vp check --fix`, `vp build`). The local binary is
`frontend/node_modules/.bin/vp` if `vp` isn't installed globally. shadcn components:
`vpx shadcn@latest add <name>`.
Backend: always `uv` (`uv add <pkg>`, `uv run python manage.py …`, `uv run pytest`).

## Django apps (layered — enforced by `apps/core/test_architecture.py`)

| App | Layer | Owns | May import |
|---|---|---|---|
| `core` | platform | health, pgvector extension, shared base code | — |
| `accounts` | platform | users, JWT endpoints; mounts foundation's captcha + 2FA routes (0015) | core |
| `realtime` | platform | websocket gateway, `send_to_user`, ws handler registry | core |
| `jobs` | platform | Hatchet event keys, run-stream relay, demo tasks (client/worker: `foundation.jobs`) | core, realtime |
| `providers` | domain | LLM provider config + connections (with a kind), the adapter layer `llm/`, model catalogue (0004, 0008, 0010) | platform |
| `library` | domain | folders, documents, uploads; emits document events (0003, 0010) | platform |
| `rag` | domain | embeddings (`EmbeddingIndex`), parse/chunk/embed per embedding, `Chunk` + vectors, retrieval, rerank, generation (0003–0005, 0010) | providers, library |
| `agents` | domain | agent config (system message + RAG options), agent loop (`runner.py`), `agent-run` task (0005, 0010) | providers, library, rag |
| `chat` | domain | conversations (agent + embedding + model), messages, `agent.ask`/`agent.cancel` ws handlers (0005, 0009, 0010) | providers, agents, rag |
| `scoring` | domain | metric maths, LLM-judge rubrics, aggregation, boundary checks — no models (0006) | providers |
| `evals` | domain | suites, cases, boundaries, judge settings, JSONL import/export (0006) | library, providers, scoring |
| `benchmarks` | domain | runs, case results, `benchmark-run`/`-case` tasks, progress, comparisons (0006) | providers, library, rag, agents, evals, scoring |

Rules:
- **Never import upward.** If a lower app needs to trigger a higher one, emit a Hatchet event
  (e.g. library pushes `document.uploaded`; a rag task has `on_events=["document.uploaded"]`)
  or a Django signal. Adding a new app means adding it to `INSTALLED_APPS` *and*
  `ALLOWED_DEPENDENCIES`.
- Platform apps never import domain apps. Domain apps plug into the platform:
  websocket messages via `@ws_handler("type")` (registered in `AppConfig.ready()`),
  Hatchet tasks via `TASKS = [...]` in `<app>/tasks.py` (auto-discovered by the worker).
- Inside each app: `models.py`; `services.py` (writes + business logic, the only place that
  mutates models); `selectors.py` (read queries); `serializers.py`; thin `views.py`;
  `urls.py` (mounted at `/api/<app>/`); `tasks.py`; `admin.py`; tests next to the code
  (`test_*.py`).
- Other apps call `services` / `selectors`, never another app's models or views directly
  (FK relations to a lower app's models are fine).
- Every model with user data has `owner` and every queryset in selectors filters by it.

## Conventions

- **Hatchet tasks**: live in the owning app's `tasks.py` with `TASKS = [...]`; the worker
  auto-discovers them (`foundation.jobs.registry`); get the client with
  `from foundation.jobs.hatchet import get_hatchet`.
  Inputs are Pydantic models with IDs only (JSON-serialisable). Enqueue from views inside
  `transaction.on_commit(...)` once a task depends on rows written in the same request.
  Declare retries / concurrency / rate limits on the task, not in callers.
  hatchet-sdk 2 (via django-foundation): start a run without waiting with
  `task.run(input, wait_for_result=False)` / `await task.aio_run(…, wait_for_result=False)`;
  limits are `ConcurrencyStrategy(expression=…, max_runs=…, strategy="GROUP_ROUND_ROBIN")`,
  timeouts are `timedelta`s, a user error raises `NonRetryableError`.
- **Hatchet event keys** (lower app → higher app): `document.uploaded`, `document.moved`,
  `document.reindex_requested` (library → rag `route-document`, which queues `index-document`
  once per embedding that covers the document). Listed in `apps/jobs/events.py`.
- **Every vector in an embedding index comes from that index's one model**; retrieval searches
  one index at a time, embedding the query with that index's model. The chat picks agent +
  embedding (or None) + model; agents own no folders, connection or model. Agent runs must keep
  working for models without tool calling (pipeline fallback).
- **Provider-agnostic code**: callers use `providers.services.adapter_for()` / `chat_target()`
  and the neutral `Adapter` interface (`stream_chat` → Thinking/Text/ToolCall/Done, `complete`,
  `embed`, `list_models`). Provider specifics (Claude's signed thinking, effort, refusals,
  Gemini's thought signatures) stay inside the adapter; the `agent.*` websocket events never
  change shape per provider, and no shared function is duplicated per provider. Tests use
  `apps.providers.llm.testing.FakeAdapter`.
- **Benchmarks never let a missing score pass**: n/a only for metrics that don't apply (retrieval
  on a bare model); an unreadable judge verdict fails the case (retryable).
- **Sync Hatchet tasks** that use the ORM call `close_old_connections()` at start and end.
- **Pushing to the browser**: jobs use `apps.realtime.events.asend_to_user(user_id, payload)`.
  Agent runs publish JSON with `ctx.aio_put_stream()`; the consumer relays the run's stream.
- **Websocket messages from the client** are handled by `@ws_handler("<type>")` functions in
  the owning app; the consumer only does auth, ping and dispatch.
- **Websocket event contract**: every payload has a `type`. Defined in
  `frontend/src/lib/socket.ts` (`ServerEvent`, `ClientMessage`) — that file is the contract.
  Add a type there *and* in the backend emitter in the same change. Current types:
  `auth.ok|auth.error|pong|error`, `job.progress|job.completed`, `document.status`,
  `embedding.status{embedding_id,status,done,total,error}`,
  `agent.started{conversation_id}|thinking|tool_call|retrieval|token|done{model,mode}|cancelled|error`.
  Client `agent.ask` carries `embedding_id` (null = none), `connection_id`, `model`.
  `benchmark.progress|case|completed` (ids are BenchmarkRun ids; `completed.status` may be
  `cancelled` when the owner stopped the run).
  Citations in answers are `[document#chunk]`.
  Planned (0006): `eval.progress|eval.case_result|eval.completed`.
- **Auth** (0017): the refresh token is only in foundation's `HttpOnly` cookie and the access token
  only in memory (`frontend/src/lib/auth.ts`); never put either in web storage or a URL. REST uses
  `Authorization: Bearer`. Only `token/refresh/` and `token/logout/` read the cookie, and need
  `X-Requested-With` and our own `Origin`. Only a 401 from a refresh means signed out.
- **Websocket auth** is the first message `{type:"auth", token}`. The server closes the socket
  (4401) when that token expires; sending `auth` again with a fresh token keeps it open.
- **React Query** owns server state; websocket events update it via `invalidateQueries` /
  `setQueryData`, or feed local UI state for ephemeral streams (chat).
- Tests: see "Testing" below. pytest tests that back a specific acceptance test are named
  `test_at_<spec>_<nn>_<what>`.
- Ports: Postgres 5432, Redis 6379, Hatchet 8888 (UI) / 7077 (gRPC), API 8000, web 5173;
  deployed on the NAS: 8020 (the `web` container).
- **Deploying**: the NAS runs `latest` from GHCR via the generated Compose file (README
  "Deploying to the NAS"). A new setting the app needs in production goes into
  `deploy/compose.template.yml` (and `scripts/generate_compose.sh` if it's a secret), plus an
  `### Unreleased` deploy step. The Postgres, Redis and Hatchet versions are set only in
  `docker-compose.yml`: `make compose` copies them into the NAS's file, so dev and the NAS stay
  the same. Never write them in the template or the README; an image bump that asks something of
  the NAS gets an `### Unreleased` deploy step without version numbers.

## Testing (Specification by Example — mandatory)

Specs are executable. `docs/specs/NNNN-name.feature.md` is Markdown with Gherkin: prose for humans,
then `# Feature:` with `## Scenario: AT-NNNN-nn — …` and `* Given / When / Then` bullets that
Cucumber.js runs against the live app (`make acceptance`).

Layers:
1. **Executable specs** — `acceptance/`: `steps/*.steps.ts` (thin, read like the spec) →
   `pages/*` (Playwright page objects, accessible locators only), `support/app.ts` (ApiClient,
   test users), `support/socket.ts` (SocketClient), `support/fake-llm.ts` (OpenAI-compatible fake).
2. **pytest** — services, serializers, permissions, consumers; fakes for Hatchet and the LLM.
3. **Architecture guard** — `apps/core/test_architecture.py`.
4. **Static** — ruff, `vp check`, `tsc` for acceptance.

Rules:
- No feature without scenarios. Every acceptance test is a scenario; a spec is Done only when
  its scenarios pass, plus `make test` and `make check`.
- Steps are phrased from the user's point of view and reused across specs (check
  `steps/common.steps.ts` first). No selectors or HTTP in step files.
- Locate UI by role/label. If something can't be found accessibly, fix the UI (add a role or
  aria-label), don't add test ids.
- Never call a real LLM from specs; use the fake provider. Real-model quality = Benchmarks.
- Each scenario gets a fresh user, browser context and sockets — no shared state.
- Drafts aren't run by default (cucumber.mjs filters by Status); Approved specs are, and stay
  red until built.
- When a scenario turns out ambiguous while implementing, propose better wording to the
  user rather than bending the step definition.

## Spec-driven workflow

Every change or feature is one spec in `docs/specs/`, copied from `docs/_TEMPLATE.md` (see
`docs/README.md`): **What**, **Why**, **Spec** (scope, decisions, design, API contract, tasks),
**What done looks like**, then the acceptance tests under `# Feature:`. The user writes or edits a
spec, or the `planner` agent drafts one; we implement it. Specs 0001–0016 predate this layout.

**From spec to merge**, with the agents in `.claude/agents/`:
1. `planner` drafts the spec. The user reviews it and sets it to `Approved`; nobody else does.
2. Write the acceptance tests and **see them fail** because the feature is missing. A test never
   seen failing proves nothing when it passes.
3. Build until they pass. `builder` does steps 2 and 3 for most features; a big one can be split
   into `acceptance`, then `backend` and `frontend`.
4. `reviewer` checks the result against the spec, in a fresh context.

Once a spec is approved, its scenarios and "What done looks like" change only with the user's OK.
A hook (`.claude/hooks/protect_specs.py`, set up in `.claude/settings.json`) asks the user in the
main session and refuses subagents, which report the problem instead.

**Definition of done for a spec** — everything under its "What done looks like", plus all of
these, in the same change:
1. Every scenario in the spec passes (`make acceptance`), and `make test` + `make check` pass.
   Step definitions and page objects added for new wording.
2. Spec status → `Done`, "Implementation notes" filled in.
3. **System Design page** updated: `frontend/src/features/system-design/content.ts`
   (component / app / RAG step statuses, flows, `LAST_UPDATED`) and the diagram in
   `architecture-diagram.tsx` if boxes/arrows changed. The spec list updates itself.
4. **ARCHITECTURE.md** updated if any technology, component, data flow or port changed.
5. `docs/CHANGELOG.md` gets an entry; `docs/README.md` index updated.
6. **Commit to memory**: update the Claude memory file for this project with what changed and
   any decision made (and why), so future sessions keep the same architecture.
7. Offer a git commit on the spec's branch (`spec <id>: <title>`), then a pull request into
   `main` (see CI/CD).

If a spec conflicts with the architecture table above, stop and raise it before coding.

## CI/CD

We use **trunk-based development**: `main` is the only long-lived branch, every change reaches it
through a short-lived branch and a pull request, and `main` is always green. Merging releases nothing:
a release is a deliberate version bump (see "Releases" below), and deploys take its `vX.Y.Z`
tag. The README's "CI/CD" section is the contributor-facing version of this.

### The flow

1. Cut a branch from an up-to-date `main`: `spec/NNNN-short-name` for a feature (the spec file's
   name, with its spec, code, tests and docs), else `fix/…`, `docs/…`, `chore/…`. Keep it small
   and short-lived: hours or days, not weeks.
2. Run `make test`, `make check` and, for a spec, `make acceptance`; then push and open a pull
   request into `main`. Fill in the template's Spec, Docs and Tested lines.
3. **CI** runs on the pull request. It must pass, and the branch must be up to date with `main`
   ("Update branch" when it isn't).
4. Merge (merge commits only). GitHub deletes the branch; delete your local copy. CI runs again
   on `main`.

### Workflows and automation

| What | Where | Runs on | Does |
|---|---|---|---|
| CI | `.github/workflows/ci.yml` | every pull request; pushes to `main` | `lint`: ruff check and format (only the `lint` dependency group), the frontend's `vp build` and `vp check`, the acceptance steps' `tsc`, i.e. `make check`, plus `docker buildx build --check` (a Dockerfile lint). `test`: pytest against a pgvector Postgres 18 service with throwaway secrets and an unsigned placeholder Hatchet token, i.e. `make test`. A newer push to the same ref cancels the older run. |
| Dependabot | `.github/dependabot.yml` | weekly; security advisories as they land | Pull requests into `main`: grouped minor and patch updates per ecosystem (uv, npm for `frontend/` and `acceptance/`, Actions, Compose images), majors on their own. Vite+ and django-foundation are upgraded by hand. |
| Release | `.github/workflows/release.yml` | after CI passes on a push to `main`; by hand (Run workflow) | Builds the image (linux/amd64) and pushes it to `ghcr.io/ruandut/exploring-rag` as `main` + `sha-<commit>`. If `backend/pyproject.toml`'s version has no `v` tag yet, also as `X.Y.Z`, `X.Y`, `X`, `latest`, and: checks `frontend/package.json` says the same, takes the README's Release notes for it (`scripts/release_notes.py`, which needs **Deploy steps**), tags the commit and publishes a GitHub Release. Otherwise nothing. |
| CodeQL | GitHub's default setup (Settings → Code security) | pull requests into `main`; pushes to `main`; weekly | Code scanning. A finding is a review comment on the pull request, and unresolved comments block the merge. |

- **`make acceptance` is not in CI**: it needs the whole app (API, worker, Vite, Hatchet, Redis,
  Chromium). Run it locally before opening a spec's pull request, and say so under Tested.
- **Tests must not need Redis or a Hatchet server.** CI has neither: tests use the in-memory
  channel layer and fake Hatchet. A new setting that tests need goes into `ci.yml`'s `test` env
  as a throwaway value too, or CI fails while your local `.env` hides it.
- **Actions are pinned to commit SHAs**, with the version in a comment (`@<sha> # v7.0.1`).
  Add new ones the same way; Dependabot keeps them current.

### Releases

The version is `backend/pyproject.toml`'s, mirrored in `frontend/package.json`; semver, minor
for features or anything a deploy must change (pre-1.0, minor = breaking). Release on a
`release/X.Y.Z` branch: bump both files, `uv lock`, and add `### X.Y.Z` under the README's
"Release notes" starting with **Deploy steps** (new env vars, migrations needing care, or
"none"). Merging its pull request releases it. Never move or delete a `v*` tag.
When a change asks something of a deploy (a new setting, a data migration), write it down as an
`### Unreleased` deploy step in the same change, so the next release can't forget it.

### Rules on GitHub

Rulesets live on GitHub, not in the repo (Settings → Rules), with no one able to bypass them.
**Protect main** requires a pull request (all review threads resolved, merge commits only), the
`lint` and `test` checks, and the branch up to date; blocks force pushes and deletion. The job
names `lint` and `test` are its required checks: rename or add a required job only together with
it, or every pull request waits forever.

Repository settings that go with it (Settings → General → Pull Requests): merge commits only
(no squash or rebase), **Always suggest updating pull request branches** on (the "Update branch"
button), **Automatically delete head branches** on, and auto-merge off. Set all of these, and the
ruleset, in every repository that follows this flow: nothing in the repo enforces them.
A second ruleset, **Protect release tags** (target: tags `v*`, no bypass), blocks deleting,
updating and force-pushing them, so a deployed tag can't change under a deploy. It leaves
creation open: the Release workflow creates the tags.

### Working rules

- Never push to `main`. Never merge a pull request or turn on auto-merge unless Ruan asks.
- A Dependabot bump of `hatchet-lite` or `hatchet-sdk` isn't proven by CI (it never starts a
  worker): check `make worker` connects and a task runs before merging.
- When moving django-foundation to a new tag, read the **Upgrade steps** of every version after
  the current one in its README's Release notes, oldest first, do them, then run
  `manage.py check`.
