# Tasks

Each file is one task an agent can finish from the file, the frozen contracts and `CLAUDE.md` alone. Task P0-06 moves these files into the queue at `tasks/todo/`.

## Fields

| Field | Meaning |
|---|---|
| `id` | `P0-nn` or `P1-nn` |
| `model` | The tier to run it on: `opus`, `sonnet` or `haiku` |
| `risk` | `low`, `medium` or `high`. Only low and medium may auto-merge into `dev` |
| `autonomy` | `L0` propose only, `L1` open a branch for review, `L2` may auto-merge into `dev` when the merge rule passes |
| `depends_on` | Tasks that must be in `done` first |
| `turn_budget` | Maximum agent turns before stopping and reporting |
| Allowed files | The only paths the task may create or change. Everything is inside the repository |
| Acceptance criteria | What must be true to finish |
| Checks | Commands that must pass |

## Rules

- Until P0-08 lands, every Phase 0 task is L1 and merges are done by the owner, or by the orchestrating session with the owner's go-ahead.
- If a task needs a decision that is not in the docs, stop at L0 and write the question into the task's audit entry.
- Never touch anything outside the repository. Never read or print secrets. Never push unless Q2 allows it.

## Template

```markdown
---
id: P1-xx
title: Short title
phase: 1
workstream: core | scoring | api | ui | renderer | content | eval | phase-0
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-01]
turn_budget: 60
---

## Goal
## Read first
## Allowed files
## Acceptance criteria
## Checks
## Out of scope
```
