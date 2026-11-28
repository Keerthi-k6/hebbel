---
id: P0-91
title: Dry run, good path
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 10
---

Throwaway task for the Phase 0 dry run (P0-10). The id is P0-91 because `task:start` only accepts ids shaped like `P<digits>-<2 or more digits>`, so the `P0-DRY-*` name in the P0-10 task cannot be started.

## Goal

Add a short readme to the contracts package, as a small real change that exercises the whole task cycle.

## Read first

- `CLAUDE.md`

## Allowed files

- `app/packages/contracts/README.md` (new)

## Acceptance criteria

- `app/packages/contracts/README.md` exists. It has a title, one sentence saying the package will hold the shared schemas and types, frozen in task P1-01, and a link to `docs/architecture/contracts/`.
- Copy style: sentence case headings, no spaces around dashes or slashes.
- No other file changes.

## Checks

- `cd app && npm ci && npm run ci`

## Out of scope

- Any code, and any change to the contracts themselves.
