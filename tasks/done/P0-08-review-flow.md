---
id: P0-08
title: Review flow
phase: 0
workstream: phase-0
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-05, P0-06, P0-07]
turn_budget: 40
---

## Goal

Make reviews a repeatable step: a review file format, a command to run both reviewers on a task, and instructions for the owner's own `/code-review` sessions.

## Read first

- `../adr/010-phase-0-workflow.md`, `.claude/agents/reviewer.md`, `.claude/agents/security-reviewer.md`

## Allowed files

- `ops/reviews/TEMPLATE.md` (new)
- `app/tools/ops/review*.mjs` (new)
- `playbook/review-flow.md` (new)
- `CLAUDE.md` (add a short "Reviews" section)

## Acceptance criteria

- Review file format: task id, reviewer, model, commit reviewed, findings (each marked blocking or not, with file and line), and a final `verdict: pass | block`.
- A documented way to run the reviewer and security reviewer on a task branch in fresh contexts, writing to `ops/reviews/<id>.md`.
- Verified and recorded: whether subagents can run slash skills such as `/code-review`. If not, the reviewer follows its checklist, and the playbook tells the owner when to run `/code-review` directly.
- The merge script (P0-07) reads this format.

## Checks

- One real review of a trivial branch produces a valid file that the merge script accepts, and one with a planted blocking finding that it refuses.

## Out of scope

- AI review in CI.
