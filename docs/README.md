# Hebbel (working title)

A daily rare-answer trivia game about AI and software news. Players get seven open-ended prompts a day and score more for correct answers that fewer people think of.

This is a personal learning project: build the whole lifecycle of an LLM-powered product end to end (design, build, evaluate, deploy, operate, iterate) and write about it publicly.

## Status

Baseline draft. Nothing here is final. Decisions that still need to be made are listed in `07-open-questions.md`.

Working name: Hebbel (Hebb plus pixel). Origin and caveats are in `01-vision.md`. Domain, social handle and trademark checks are still to do.

## How to use these docs

1. Read files 01 to 07 and settle the open questions.
2. Hand the folder to a planning model (Fable or Opus) to produce the deep technical architecture plan.
3. Use `08-workstreams.md` to split the build across parallel subagents.

## Files

| File | Purpose |
|---|---|
| `01-vision.md` | What the game is, why, goals and non-goals |
| `02-gameplay-and-scoring.md` | Rules, prompt design, rarity tiers, scoring |
| `03-architecture-baseline.md` | High-level components, data model, scoring pipeline |
| `04-llm-lifecycle-plan.md` | Lifecycle stages, evaluation, monitoring |
| `05-risks-and-caveats.md` | Policy, IP, accuracy, security, privacy, sustainability |
| `06-roadmap-and-estimates.md` | Phases, dev hours, running costs |
| `07-open-questions.md` | Decisions to make before the deep plan |
| `08-workstreams.md` | Parallel workstreams and interface contracts for subagents |
| `09-theme-and-visuals.md` | Earlier theme and visuals notes (partly superseded by file 10) |
| `10-locked-theme.md` | The locked theme: a neural network that trains on your answers, the pixel mascot, round flow, demo history, what is open for iteration |
| `11-build-phases.md` | Phase 0 (hands-off development system), Phase 1 (local prototype), Phase 2 (infrastructure), proposed later phases, provisional defaults, content automation, model providers |
| `12-architecture-brief.md` | Brief for the planning model (Opus): locked decisions, what to read, what to produce, rules |
| `architecture/` | The architecture plan: overview, decision records, draft contracts, dependency graph, test plan, cost and threat models, questions for the owner, and task files for Phases 0 and 1. Start at `architecture/00-overview.md` |

## Conventions

- Estimates (hours, costs) are rough planning numbers, not quotes. Re-check current pricing before committing.
- Keep this project on personal accounts, devices and API keys.
- Keep any employer-confidential information out of prompts, data and docs.
