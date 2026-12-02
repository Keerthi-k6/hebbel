---
id: P1-63
title: Stop the git-based tests timing out under load
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-26]
turn_budget: 30
---

From decision D-047b (answered "go"). Git-based and scratch-repo tests in `app/tools/ci/src/secret-scan.test.ts` and `app/tools/ops/src/ops.test.ts` time out at the default 5000 ms when several agents run at once, which blocked `task:finish` and `npm run ci`. Same class as P1-26.

## Goal

Make those tests reliable under load without changing what they check.

## Read first

- `ops/decisions.md` (D-020, D-047b)
- `tasks/done/P1-26-merge-dev-test-timeouts.md`
- `app/tools/ci/src/secret-scan.test.ts`, `app/tools/ops/src/ops.test.ts`

## Allowed files

- `app/tools/ci/src/secret-scan.test.ts`
- `app/tools/ops/src/ops.test.ts`
- `app/tools/ci/src/test-helpers.ts`

## Acceptance criteria

- Every git-based or scratch-repo test in those files has a timeout of 30000 ms, set per describe or per file, not for the whole repository.
- No test body, assertion or tool behaviour changes. Only timeouts, or the shared setup cost, change.
- `npm run ci` passes with other builders running. Say in the final message how you checked.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to the tools themselves.
