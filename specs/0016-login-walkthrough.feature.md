# 0016 — A walkthrough of the app beside the sign-in form

- **Status:** Done
- **Depends on:** 0001–0015 (it shows their screens; 0015's sign-in form sits beside it)
- **Django apps:** none
- **Touches:** frontend / acceptance

## Why
Sign-in is private, so someone opening RAG Lab sees a lonely form and no idea what's behind
it. rent-tracker's sign-in page shows a walkthrough of real screens beside the form; RAG Lab
gets the same, which also doubles as a tour of what the project teaches (RAG strategies,
live agent streams, benchmarks, the System Design page).

## Scope
- In: a slider of eight real screens on the sign-in page, light and dark, each with a title
  and a caption, plus a link to the source code (the repo is public).
- Out (later specs): a public demo account; a video.

## Design notes
- Eight screens, taken from a made-up account with Playwright
  (`acceptance/screenshots/walkthrough.feature.md`, run with `cd acceptance && vp run
  screenshots`), saved as `.webp` in `frontend/src/features/showcase/screens/`, light and dark:
  1. **Chat** — an agent answering, its thinking, tool calls, retrieved chunks and token counts
     streaming live.
  2. **Chat setup** — picking the agent, the embedding to search and the model.
  3. **Library** — folders of documents with their indexing status.
  4. **Embeddings** — the same documents indexed by different embedding models and chunkers.
  5. **Agents** — system message and RAG options (top-k, hybrid search, rerank, query rewrite).
  6. **Benchmarks** — a suite of questions with expected answers and judge rubrics.
  7. **A benchmark run** — scores per case and metric, timings and cost.
  8. **System Design** — the live architecture diagram and the RAG pipeline steps.
- It moves on every 6 seconds, pauses on hover or focus, and doesn't move by itself for
  reduced motion. Arrows, dots (tabs), arrow keys and swipes move it. Only the current and
  next screens are loaded.
- On a phone the sign-in card comes first, with a link down to the walkthrough; nothing scrolls
  sideways.
- No API: static files in the SPA (`src/features/showcase/`). Screens contain no real
  documents, keys or names.

# Feature: Visitors see what RAG Lab does before signing in

## Scenario: AT-0016-01 — The walkthrough sits beside the sign-in form
* When I visit "/login" without signing in
* Then I see the walkthrough "A look inside RAG Lab"
* And it shows the screen "Chat" with its caption
* And the walkthrough has 8 screens

## Scenario: AT-0016-02 — I can move it myself
* When I visit "/login" without signing in
* And I press "Next screen"
* Then it shows the screen "Chat setup" with its caption
* When I press "Previous screen"
* Then it shows the screen "Chat" with its caption
* When I pick the screen "Benchmarks"
* Then it shows the screen "Benchmarks" with its caption
* When I press the right arrow key in the walkthrough
* Then it shows the screen "A benchmark run" with its caption

## Scenario: AT-0016-03 — It moves on by itself, but not while I'm looking
* When I visit "/login" without signing in
* Then after 7 seconds it shows the screen "Chat setup"
* When I hover over the walkthrough for 7 seconds
* Then it still shows the screen "Chat setup"

## Scenario: AT-0016-04 — It stays put for reduced motion
* Given my browser asks for reduced motion
* When I visit "/login" without signing in
* Then after 7 seconds it still shows the screen "Chat"

## Scenario: AT-0016-05 — It follows the theme
* Given my browser prefers a dark theme
* When I visit "/login" without signing in
* Then the screenshot shown is the dark one

## Scenario: AT-0016-06 — It loads only what it shows
* When I visit "/login" without signing in
* Then only 2 screenshots have been loaded

## Scenario: AT-0016-07 — Sign-in comes first on a phone
* Given a phone-width screen
* When I visit "/login" without signing in
* Then the sign-in form comes before the walkthrough
* And there's a link down to the walkthrough
* And the page doesn't scroll sideways

## Implementation notes
- **Code** — `frontend/src/features/showcase/walkthrough.tsx` (rent-tracker's slider with RAG
  Lab's eight screens and captions), `screens/*.webp`, `routes/login.tsx` (two columns, sign-in
  first on a phone, theme toggle), the progress keyframes in `index.css`.
- **Screenshots** — `acceptance/screenshots/walkthrough.feature.md` seeds a fresh account through
  the specs' own steps and the fake LLM (handbook, FAQ and error-code documents, the agent "Docs
  helper", the suite "Basics" and a finished run), captures 1600 × 1000 PNGs in light and dark,
  and `screenshots/to_webp.py` converts them (16 files, ~550 KB in all). `vp run screenshots`
  does both.
- **Tests** — `steps/walkthrough.steps.ts`, `pages/walkthrough.ts`. AT-06 counts image loads
  only: the dev server also serves each image import as a small JS module.
