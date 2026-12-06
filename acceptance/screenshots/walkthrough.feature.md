# Walkthrough screenshots (spec 0016)

Not a spec: a script, in the specs' own language, that fills a fresh account with made-up data
through the fake LLM and captures the eight screens the sign-in page's walkthrough shows, light
and dark. Run it with `vp run screenshots` (needs make up / api / worker / web, like the specs);
it writes `frontend/src/features/showcase/screens/*.webp`. Retake after a screen changes.

# Feature: Walkthrough screenshots

## Scenario: Capture every screen
* Given the window is 1600 by 1000
* And I am signed in
* And my provider is the fake LLM provider
* And "handbook.md" is indexed in "Handbooks" and "faq.md" in "Support"
* And "error-codes.md" is indexed
* And the agent "Docs helper" exists
* And the suite "Basics" exists
* And a finished run of "Basics" against "Docs helper"
* When I open a new chat
* Then I capture the walkthrough screen "chat-setup"
* When I ask "Docs helper" "How do I reset a customer's password?"
* And the answer has finished
* Then I capture the walkthrough screen "chat"
* And I capture the walkthrough screen "library" at "/library"
* And I capture the walkthrough screen "embeddings" at "/embeddings"
* And I capture the walkthrough screen "agents" at "/agents"
* And I capture the walkthrough screen "benchmarks" at the suite "Basics"
* And I capture the walkthrough screen "benchmark-run" at the run
* And I capture the walkthrough screen "system-design" at "/system-design"
