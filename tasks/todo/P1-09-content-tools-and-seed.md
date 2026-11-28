---
id: P1-09
title: Content tools version 0 and 14 seed days
phase: 1
workstream: content
model: sonnet
risk: high
autonomy: L0 for publishing, L1 for the tools
depends_on: [P1-01]
turn_budget: 100
---

## Goal

Build version 0 of the content pipeline and produce 14 days of content for the owner to spot-check.

## Read first

- `../contracts/content.ts`, `../adr/007-content-pipeline.md`, `../../02-gameplay-and-scoring.md` (prompt design rules), `../../11-build-phases.md` (content automation), `../04-threat-model.md` (T2, T4, T11)

## Allowed files

- `app/tools/content/**`
- `content/staging/**` (gitignored drafts), `content/days/**`, `content/bank/**`

## Acceptance criteria

- `content:generate`, `content:verify`, `content:bank`, `content:publish` as npm scripts. Every output validated against the content schema.
- `verify` fetches every source and checks it loads and mentions the answer; rejects duplicates and near-duplicates of the last 60 days, prompts with fewer than 12 answers, and sensitive topics.
- The step that reads web pages runs as the `content-reader` agent profile or an equivalent restricted script: no secrets except its own model key, writes only to `content/staging/`.
- 14 days drafted (AI and the whole software industry, at least two accessible prompts per day, a mix of evergreen and recent). Each answer has a source.
- Publishing to `content/days/` happens only after the owner's spot check (L0). The owner's approval is recorded in the audit entry.
- If Q4 is unanswered (no key), build and test the tools with the fixture provider and stop before generating.

## Checks

- `cd app && npm run ci`, `npm run content:verify` on all 14 days passes.

## Out of scope

- Scheduling (Phase 3).
