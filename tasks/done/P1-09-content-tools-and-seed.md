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
- `app/package.json` (scripts only: the four `content:*` aliases) and `app/package-lock.json` (the two workspace dependencies only) (D-013)

## Acceptance criteria

- (D-013) `verify` drops an answer whose source fails and rejects a prompt only when fewer than 12 answers remain (ADR-007). The second-model recheck makes one call per prompt and backs off on a 429. Tests cover each.
- `content:generate`, `content:verify`, `content:bank`, `content:publish` as npm scripts. Every output validated against the content schema.
- `verify` fetches every source and checks it loads and mentions the answer; rejects duplicates and near-duplicates of the last 60 days, prompts with fewer than 12 answers, and sensitive topics.
- The step that reads web pages runs as the `content-reader` agent profile or an equivalent restricted script: no secrets except its own model key, writes only to `content/staging/`.
- (D-013) Drafting the 14 days moves to an owner-run follow-up once a key exists (Q4). This task proves the tools on the fixture provider and does not draft the days.
- Publishing to `content/days/` happens only after the owner's spot check (L0). The owner's approval is recorded in the audit entry.
- If Q4 is unanswered (no key), build and test the tools with the fixture provider and stop before generating.

## Checks

- `cd app && npm run ci`
- Manual, owner-run later (D-013): generate and verify the 14 days once a Groq key exists

## Out of scope

- Scheduling (Phase 3).
