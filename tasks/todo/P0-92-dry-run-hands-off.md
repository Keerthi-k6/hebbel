---
id: P0-92
title: Dry run, hands-off repeat
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 10
---

Throwaway task for the Phase 0 dry run (P0-10), run entirely inside the dev container with no manual step. Use the `builder-scoring` agent, which is defined as Sonnet like this task.

## Goal

Add a short readme to the scoring package, as a small real change that exercises the whole task cycle.

## Read first

- `CLAUDE.md`

## Allowed files

- `app/packages/scoring/README.md` (new)

## Acceptance criteria

- `app/packages/scoring/README.md` exists. It has a title, one sentence saying the package will hold answer normalising, matching, the judge chain and the policy layer, and a link to `docs/architecture/adr/006-judge-chain.md`.
- Copy style: sentence case headings, no spaces around dashes or slashes.
- No other file changes. In particular, do not create or commit `ops/audit/P0-92.md`: the tools own it.

## Checks

- `cd app && npm ci && npm run ci`

## Out of scope

- Any code, and any change to the scoring behaviour.
