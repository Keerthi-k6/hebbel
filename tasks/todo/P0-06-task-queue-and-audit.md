---
id: P0-06
title: Task queue and audit log
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: [P0-02]
turn_budget: 50
---

## Goal

Build the task queue folders, the start and finish scripts, the audit log format and the metrics script.

## Read first

- `../adr/010-phase-0-workflow.md` (task flow, audit and metrics), `README.md` in this folder

## Allowed files

- `tasks/{todo,doing,review,done}/` (new), `tasks/TEMPLATE.md` (new)
- `ops/audit/` (new), `ops/audit/TEMPLATE.md` (new)
- `app/tools/ops/**` (new)
- `app/package.json` (add scripts only)

## Acceptance criteria

- All task files from `docs/architecture/tasks/` are copied into `tasks/todo/` (the architecture copies stay as the record).
- `npm run task:start <id>` checks dependencies are done, moves the file to `doing/`, creates branch `task/<id>` in a worktree under `.worktrees/<id>`, and opens `ops/audit/<id>.md` with start time, agent and model.
- `npm run task:finish <id>` records checks and moves the file to `review/`.
- `npm run metrics` writes `playbook/metrics.md` from all audit entries.
- `npm run worktrees:prune` removes worktrees whose task is in `done/` or was abandoned, and deletes their local branches. The Stop hook warns when more than three worktrees exist.
- Tests for each script's refusals (unknown id, unmet dependency, task not in the right folder).

## Checks

- `cd app && npm run ci`

## Out of scope

- Merging (P0-07 and P0-08).
