---
id: P1-111
title: Batch review of everything merged without review under D-074
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-110]
turn_budget: 60
---

From decisions D-074 and D-094 (the ship plan: the batch review runs before v1 ships). One reviewer pass over the whole D-074 range, the security reviewer included for the security-surface files. Its blocking findings become fix tasks.

## The range

The hand-merged tasks without a per-task review, from P1-88 to P1-110: P1-88, P1-75, P1-89, P1-90, P1-91, P1-79, P1-77, P1-81, P1-96, P1-97, P1-98, P1-93, P1-99, P1-100, P1-102, P1-104, P1-103, P1-82, P1-106, P1-107, P1-108, P1-85, P1-109, P1-110. Excluded (already reviewed with both parts): P1-101, P1-84, P1-105. The cumulative diff runs from the parent of the first hand-merge (7e1fe49^) to the current dev head; the three reviewed merges are noted as already covered.

## Goal

One pass that would have caught what the skipped per-task reviews might have missed, before v1 ships.

## Read first

- `ops/decisions.md` (D-074, D-094), `ops/orchestrator-log.md` (the merge entries and their audit notes)
- The merge commits listed in the log for each task in the range
- The audit entries in `ops/audit/` for the range (each records the merge, the CI result and the notes)

## Allowed files

- `ops/reviews/P1-111.reviewer.md` (the reviewer part)
- `ops/reviews/P1-111.security.md` (the security part)

## Acceptance criteria

- The reviewer pass covers every task in the range: for each, the diff it merged, checked against its task file's acceptance criteria where the task file exists, with the audit notes as the guide. Findings are tagged blocking or non-blocking with file and line.
- The security pass covers the security-surface files in the range (anything under app/api, the content tools, network access, dependencies, secrets handling, the gate tooling) plus a secrets/injection scan of the cumulative diff.
- Both parts follow the review part-file format (one ## heading, findings bullets or "- none", the verdict last).
- Blocking findings become fix tasks: the queue session writes them as task files immediately.

## Checks

- `test -f /Users/konkimk/oss/hebbel/game/hebbel/ops/reviews/P1-111.reviewer.md && test -f /Users/konkimk/oss/hebbel/game/hebbel/ops/reviews/P1-111.security.md`

## Out of scope

- Re-running CI, changing any product code, the three already-reviewed merges beyond cross-checks.
