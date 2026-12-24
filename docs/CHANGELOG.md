# Changelog

## 2026-10-24
- **0001 Foundation — Done.** JWT login, navigation drawer, authenticated websocket,
  Hatchet worker with `demo-index` (progress), `demo-agent` (streamed, cancellable) and
  `nightly-housekeeping` (cron). Fixed websocket drops caused by redis-py 8's 5 s socket timeout,
  and pinned the layout to the viewport so the chat composer never scrolls away.
- **0002 System Design page — Done.** Architecture diagram, live health, RAG step-by-step,
  realtime/job flows, Hatchet features, gotchas, glossary, spec index.
- Drafted 0003 (Library), 0004 (Settings), 0005 (Agents + chat) for review.
- **Architecture:** split the backend into layered Django apps (platform: core, accounts,
  realtime, jobs; domain skeletons: providers, library, rag, agents, chat, evals) with a test
  enforcing the import rules. Added a websocket handler registry and Hatchet task auto-discovery
  so domain apps plug into the platform without the platform importing them.
- Drafted **0006 Benchmarks**: eval suites, industry-standard metrics, boundaries, runs on Hatchet.
  Added Benchmarks nav item (preview) and an Evaluation tab on the System Design page.
- **0004 Settings — Done.** `apps/providers` (encrypted, write-only API key; Test connection with
  the provider's own error messages; `client_for(user)`) and `apps/rag` indexing settings with a
  confirmed re-index (Hatchet event `provider.embedding_changed` → `reindex-user-documents`).
  Settings UI with presets and a confirmation dialog.
- **Executable specs.** Specs are now `*.feature.md` (Markdown with Gherkin) run by Cucumber.js +
  Playwright from `acceptance/` (`make acceptance`). 0001, 0002 and 0004 are executable and pass
  (24 scenarios); drafts 0003/0005/0006 were rewritten as scenarios. System Design gained a
  Testing tab and reads the spec list from the files.
- **0003 Library — Done.** Nested folders, multi-file upload (PDF/DOCX/MD/TXT), live per-document
  status over the websocket, re-index, move, delete; full indexing pipeline in `rag` (parse →
  five chunking strategies → batched embeddings → pgvector + tsvector) on Hatchet, triggered by
  `document.*` events. Chunk inspector in the UI. The demo job moved to System Design.
- **0005 Agents + RAG chat — Done.** Agents (system message, model, folders, RAG pipeline:
  query transforms, dense/keyword/hybrid/MMR retrieval, LLM rerank, five generation
  strategies), a streamed tool-calling agent loop on Hatchet, conversations saved with their
  thinking/tool calls/chunks, citations. **Local models:** model connections (Ollama) chosen per
  agent, and a retrieve-then-answer fallback for models without tool calling. Verified with
  Ollama `gemma4:e4b`. Spec 0001's drawer scenario now lists Agents.
- **0006 reviewed and rewritten** (still Draft): decisions recorded (reusable suites, own
  documents only, no cost yet, relevance by document + evidence, n/a for bare models, in-app
  retry), missing preconditions added, 12 scenarios. Split into three Django apps — `scoring`,
  `evals`, `benchmarks` (skeletons created, layering enforced). Deferred features drafted as
  **0007 Benchmarks II**.
- **0006 Benchmarks — Done.** Suites (cases with relevant documents + evidence, metrics, judge,
  boundaries, JSONL), runs against an agent or a bare model on any connection, Hatchet fan-out
  with live progress, per-case drill-down showing the maths or the judge's reasoning, retry,
  and side-by-side comparison. Three apps: `scoring`, `evals`, `benchmarks`. Verified with a
  local Gemma judge, which exposed (and led to fixing) cut-off judge replies from reasoning models.
  Public datasets dropped from 0007 (your call).

## 2026-10-25
- **0008 Providers: Anthropic and Google — Done.** Provider adapter layer in
  `apps/providers/llm` (OpenAI-compatible, Anthropic, Google) behind one neutral interface;
  provider kinds on the chat provider and connections; Claude adaptive thinking, effort,
  refusals, prompt caching; Gemini thought summaries, function calling and embeddings. Agents
  gained "Reasoning effort". The UI's streaming events are unchanged.
- **0007 reviewed and rewritten** (still Draft): repeats default to 1; tokens only — no dollar
  costs or price table; unreported usage is estimated and labelled; direct *and* indirect
  (planted-document) prompt injection with canaries; generated evidence must appear verbatim;
  CSV import + export. Scenarios now test both the passing and failing side. 9 scenarios.
- **Chat composer redesigned** after Claude's text bar: one rounded card with an auto-growing
  text area, the agent picker and send/stop inside it, and a centred greeting + composer for
  empty chats. The message box now has the accessible name "Message".
- **Drafted 0008 Providers: Anthropic and Google** (your request): native adapters (official
  `anthropic` and `google-genai` SDKs) behind one interface in `providers`, a separate
  Embeddings setting (Anthropic has no embeddings API). Revised after review: append-only
  history that resends Claude's raw content (signed thinking) unchanged, explicit effort,
  refusal fallbacks per model incl. mid-stream refusals, `embeddings.changed` event and the
  CLAUDE.md conventions it changes, fake servers only in acceptance; 12 scenarios.
- **Drafted 0009 Delete a chat** (your request): delete from the chat list behind a confirmation
  dialog, messages cascade, owner-only (another user's id → 404), deleting the open chat returns
  to an empty chat, and a reply still streaming is cancelled first (new
  `Conversation.active_run_id`); 5 scenarios.
- **0009 Delete a chat — Done.** Trash button per chat behind a confirmation dialog;
  `DELETE /api/chat/conversations/<id>/` goes through `chat.services.delete_conversation`
  (owner-only → 404, messages cascade). A reply still streaming is cancelled first: the run is
  now recorded on the conversation (`active_run_id`), and `send_to_user(cancel_background=…)`
  stops the relay on whichever socket owns it. Deleting the open chat returns to an empty chat.
- **Drafted 0010 Embeddings** (your request; it started as a model picker): a new
  **Embeddings** menu section where you create named embeddings (folders and/or files +
  endpoint + model + chunking). Each one is indexed on its own, can be edited (only the
  difference is indexed) or re-indexed, and shows live status. Chat picks **agent + embedding +
  model** and shows them in a header. Each answer records what produced it, and Benchmarks
  compare two embeddings on the same suite. Agents keep only the system message and retrieval
  strategy. A searchable model picker (Embedding / Chat / Unknown, dimensions, "No tools",
  custom ids, `ollama pull` hints) replaces the free-text model fields. Text only (your call).
  Today's data migrates into one embedding, "My documents", with no re-index. Proposes
  CLAUDE.md changes (one model per *index*, `provider.embedding_changed` removed, new
  `document.moved` event, `chat → rag` dependency, `embedding.status` ws event). 18 scenarios.
- **0008 revised** to match: its single Embeddings setting, migration and `embeddings.changed`
  event are gone (0010 owns embeddings); it now depends on 0010 and adds Google as an
  embeddings endpoint; chats pick agent + embedding + model; 10 scenarios.
- **0010 Embeddings — Done.** Named embeddings (folders / files / all documents + endpoint +
  model + chunking) on a new Embeddings page, each indexed on its own with live
  `embedding.status`; Chat picks agent + embedding + model and shows them; answers record what
  produced them; Benchmarks compare embeddings; a searchable model picker (kinds, dimensions,
  "No tools", custom ids, hints) everywhere a model is chosen. Today's data migrated into
  "My documents" with no re-index. Choices made while building: an "All documents" option, a
  "Not indexed" document status. Specs 0003–0006 and 0009 reworded to match.

## 2026-10-26
- **0011 Benchmark timings — Done** (your request: "how fast certain models operate"). Each case
  now records where its time went — waiting, searching, reasoning, writing (adding up to the
  total exactly) — plus tokens per second and the judge's time, kept apart. Runs show these as
  metrics (usable in boundaries), how long the run took, and a timing bar; the Benchmarks page
  gains a **Model speed** table across all runs. Fixed the side-by-side colouring, which
  showed the slower model's bigger latency as green. Measured from the agent's existing
  events — no change to the agent loop or the websocket contract.
- **Fix (0006): run verdict now matches the cases.** A run with no boundaries showed "Passed"
  and "0 failed cases" while its case list had "Failed" chips — only *errored* cases counted.
  Now any case below the pass threshold fails the run, "failed cases" counts the same cases the
  chips do (errored ones noted separately), "Retry failed cases" re-asks all of them, and
  existing runs were re-judged by a migration.
- **0012 Stop a benchmark run — Done.** A running run has **Stop run**: cases in flight stop
  calling the model, queued ones never start, finished ones keep their results, and the run is
  marked **Stopped** (never passed — its metrics are labelled partial and its boundaries
  aren't checked). **Resume** re-runs only what didn't finish. The database flag is the
  source of truth; cancelling the parent in Hatchet is the fast path.
- **0013 Chat setup card — Done.** A new chat opens on a **Set up this chat** card (agent,
  embedding, model — pre-filled with the last chat's) and **Start chat** swaps it for the
  message bar. The bar is one row again: its pickers moved behind an info button (**Chat
  options**). Existing conversations open straight on the bar. Frontend only.
- **0014 Delete a suite — Done.** **Delete suite** in the suite editor, with a confirmation.
  The suite's runs are kept (your call) — each carries a snapshot of the suite it tested —
  and listed under **Runs of deleted suites** on the Benchmarks page; a run page whose suite
  is gone says so. A run still going finishes normally. The fake LLM's `stuck` answers now
  speed up as soon as `stuck` is switched off.

## 2026-12-06
- **0015 django-foundation: captcha, rate limits and two-factor sign-in — Done** (your
  request). RAG Lab now runs on django-foundation (0.3.0), like rent-tracker and Eden Tracker.
  Signing in needs a proof-of-work captcha (solved in the background while you type; each works
  once) and is limited per IP; the Django admin's login gets the same captcha. **Settings →
  Security** adds an authenticator app (QR code or typed key), security keys / passkeys and
  recovery codes (shown once); with any of them, signing in asks for a code or key after the
  password, in the app and in the admin. Django's responses carry a Content Security Policy and
  the other security headers. `foundation.jobs` replaces the copy of the Hatchet client and
  worker in `apps.jobs`. New `.env` value: `MFA_ENCRYPTION_KEY` (`make setup` makes one).
- **0016 Login walkthrough — Done.** The sign-in page shows eight real screens beside the form
  (chat, chat setup, library, embeddings, agents, benchmarks, a run, System Design), light or
  dark with the theme, with captions and a link to the source. Retake them with
  `cd acceptance && vp run screenshots`.
- **django-foundation 0.3.0.** Moves the backend to hatchet-sdk 2 (the package requires it).
  Every Hatchet call that changed in SDK 2 was migrated (starting runs, concurrency limits,
  timeouts, events, the stream relay, crons); nothing visible changes, and all 121 scenarios
  pass on it.
- **django-foundation 0.3.1.** Fixes "That was too quick" on the Django admin's login when you
  click Log in as soon as the captcha says Verified. Nothing changes in RAG Lab's code; the
  acceptance test's wait for the old bug is removed.
- **django-foundation 0.4.0.** Secure by default: with `DEBUG` off the session and CSRF cookies
  are https-only and browsers get HSTS (`includeSubDomains`) without setting `HTTPS=true`;
  `HTTPS` now only overrides. `config/settings.py` passes `debug=DEBUG` so the local dev setup
  (plain http) keeps working, and drops its own `XFrameOptionsMiddleware` (now part of
  `SECURITY_MIDDLEWARE`). New `manage.py check` checks (`foundation.E004`, `E005`, `W006`,
  `W007`); W007 shows only with `DEBUG` off and no `NUM_PROXIES` (a deploy behind a TLS proxy sets it).
  Django 6.1.2 → 6.1.4 came with the lock update.
- **django-foundation 0.4.1.** No upgrade steps; adds the `foundation.W008` check, which warns
  when DEBUG is on but cookies are https-only (`debug=DEBUG` not passed). CLAUDE.md now says how
  to move foundation to a new tag: do each newer version's **Upgrade steps**, oldest first,
  then `manage.py check`.
- **Releases, and RAG Lab 0.2.0.** `.github/workflows/release.yml` (adapted from
  django-foundation's) tags `vX.Y.Z` and publishes a GitHub Release once CI passes on a `main`
  commit whose `backend/pyproject.toml` version is new; `frontend/package.json` must match. Notes
  come from the README's new "Release notes" section via `scripts/release_notes.py`, which
  refuses a version without **Deploy steps**. First release: 0.2.0.

## 2026-12-07
- **Deployed to the UGREEN NAS** (part of 0.2.0, the first release). A production `Dockerfile`:
  the SPA built with Vite+, served by Django through WhiteNoise from Daphne (one origin, as with
  Vite's dev proxy), and the same image runs the Hatchet worker. `release.yml` now pushes it to
  `ghcr.io/ruandut/exploring-rag` on every green `main` (`main`, `sha-…`; `X.Y.Z` and `latest`
  on a release). `make compose` writes the NAS's Compose file from `deploy/compose.template.yml`
  with fresh secrets (kept on rerun); `manage.py bootstrap_admin` creates the first login.
  CI lints the Dockerfile; Dependabot watches its base images.

## 2026-12-13
- **Specs moved to `docs/specs/`** (your call; they were in `specs/`), with the README, changelog
  and template in `docs/`. Same files, same numbering. Everything that reads them moved along:
  the Cucumber config, the System Design page's spec list, Vite's file watcher and the Dockerfile.
- **New spec template.** Every change or feature is one spec: What, Why, Spec, What done looks
  like, then the acceptance tests. Specs 0001–0016 keep their original headings.
- **Agents work from the spec** (`.claude/agents/`): `planner` drafts it, `builder` (or
  `acceptance`, `backend` and `frontend`) sees the acceptance tests fail before building, and
  `reviewer` checks each scenario. A Claude Code hook protects the scenarios of approved specs.

## 2026-12-24
- **0017 Sign-in tokens in an HttpOnly cookie** (built; Done once checked on the deployed https
  address). django-foundation 0.4.1 → 0.7.1. The refresh token moved from `localStorage` to an
  `HttpOnly`, `SameSite=Strict` cookie (`Secure` over https) and the access token to memory. Signing
  out ends the session on the server and in every tab; a password change or a reused refresh token
  ends every session of the account. A websocket closes when its token expires, and the app renews it
  on the same socket. A failed connection no longer signs you out: the app offers **Try again**.
