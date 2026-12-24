# NNNN — Title

- **Status:** Draft
- **Depends on:** 
- **Django apps:** 
- **Touches:** frontend / backend / jobs / infra

<!-- Copy to docs/specs/NNNN-short-name.feature.md. One file per change or feature.
     Everything above "# Feature:" is prose for humans. Everything under it is the acceptance
     tests: Cucumber runs them (make acceptance) once the status is Approved, In progress or
     Done. -->

## What
The change in two or three sentences, as the user will notice it.

## Why
The problem it solves, why now, and what you want to learn from building it.

## Spec

### Scope
- In:
- Out (later specs):

### Decisions
1. **The choice made** — and the reason for it.

### User experience
What is on screen, with the exact button names, labels and messages. The acceptance tests use
the same words.

### Design notes
Data model, Hatchet tasks, websocket events, RAG choices. Call out anything that changes
ARCHITECTURE.md or needs a deploy step.

### API contract
Each endpoint added or changed: method, path, request, response, status codes, and websocket
payloads. Or "No API changes".

### Backend tasks
1. What to do, the files it touches, and its pytest tests.

### Frontend tasks
1. What to do, and the files and components it touches.

### Acceptance tasks
1. New steps, page objects, fixtures or fake LLM behaviour, and the file each goes in.

## What done looks like
What must be true before the status becomes Done. Keep the standard lines, and add the ones
only this change needs.

- [ ] _Something specific to this change that a person can check_
- [ ] Every acceptance test below passes (`make acceptance`), and so do `make test` and `make check`
- [ ] System Design page and ARCHITECTURE.md match what was built
- [ ] `docs/CHANGELOG.md` has an entry and the index in `docs/README.md` is up to date
- [ ] Implementation notes are filled in

<!-- Acceptance tests start here. -->

# Feature: One line saying what the user gets

## Background:
* Given I am signed in

## Scenario: AT-NNNN-01 — Short name of the behaviour
* Given some starting state
* When I do something
* Then I see "the result"
* And another observable outcome

## Scenario: AT-NNNN-02 — A rule with a data table
* When I fill in:
  | Field | Value |
  | Name  | Alice |
* Then I see "Saved"

## Scenario Outline: AT-NNNN-03 — The same check for several inputs
* When I enter <input>
* Then I see <message>

### Examples:
  | input | message    |
  | 0     | "Too low"  |
  | 11    | "Too high" |

## Implementation notes
_Filled in when Done: what was built, key files, deviations from the spec and why._
