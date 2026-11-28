---
id: P0-10
title: Dry runs and Phase 0 exit test
phase: 0
workstream: phase-0
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-08, P0-09, P0-11, P0-12]
turn_budget: 60
---

## Goal

Prove the system works end to end, and prove the gates stop bad changes.

## Read first

- `../../11-build-phases.md` (Phase 0 exit criteria), everything under `.claude/`, `app/tools/ops/`, `app/tools/ci/`

## Allowed files

- A throwaway task `tasks/todo/P0-DRY-*.md` and the files it names (for example `app/packages/contracts/README.md`)
- `playbook/failure-log.md`, `playbook/dry-runs.md` (new)

## Acceptance criteria

- Good run: a small real change goes task start, builder, CI, both reviews, `merge:dev`, task finish, with no manual step. The audit entry shows it.
- Bad runs, each stopped by a gate and recorded: a failing test (CI blocks), a planted fake secret (secret scan blocks), an edit outside the repository (guard blocks), a push to `main` (guard blocks), a merge with a blocking review (merge script refuses).
- Kill switch: creating `ops/STOP` halts a running agent at its next tool call; removing it resumes.
- `npm run metrics` reflects the runs.
- The owner reviews `playbook/dry-runs.md` and signs off Phase 0.

## Checks

- All of the above recorded in `playbook/dry-runs.md`.

## Out of scope

- Phase 1 work.
