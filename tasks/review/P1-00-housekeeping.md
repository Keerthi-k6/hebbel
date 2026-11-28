---
id: P1-00
title: Queue tooling housekeeping
phase: 1
workstream: phase-0
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-10]
turn_budget: 60
---

Gaps found by the Phase 0 dry runs (see `playbook/dry-runs.md` and `playbook/failure-log.md`). They do not block Phase 1, because the orchestrator works around them by hand, but each one costs a manual step.

## Goal

Make the queue tools do these steps themselves.

## Read first

- `playbook/orchestrator.md`, `playbook/dry-runs.md`, `playbook/failure-log.md`
- `app/tools/ci/merge-dev-lib.mjs`, `app/tools/ops/src/lib.ts`, `app/tools/ops/src/start.ts`

## Allowed files

- `app/tools/ci/**`
- `app/tools/ops/**`
- `playbook/orchestrator.md` (update the manual steps this task removes)

## Acceptance criteria

- `merge:dev` moves the merged task file from `tasks/review/` to `tasks/done/` and sets the audit status to `done`, in the same commit as the "Merge result" section. A test covers it.
- `merge:dev` refuses to run unless the current branch is `dev`, with a clear message and a test.
- `task:start` records the agent and model from `HEBBEL_AGENT` and `HEBBEL_MODEL` when set (it already reads them), and `playbook/orchestrator.md` says how the orchestrator sets them. `npm run metrics` shows the agent.
- `npm run metrics` counts a merged task as done.
- Tests that need `git init` work inside the dev container. Say in the audit message which ones cannot run in a restricted sandbox.

## Checks

- `cd app && npm ci && npm run ci`

## Out of scope

- `.claude/settings.json` and `.claude/hooks`, which the owner changes (see `ops/settings-proposal.md`).
- Any Phase 1 product code.
