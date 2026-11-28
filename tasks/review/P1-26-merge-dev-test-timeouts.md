---
id: P1-26
title: Stop the merge-dev tests timing out under load
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L1
depends_on: [P0-07]
turn_budget: 30
---

From decision D-020. Three git-based tests in `app/tools/ci/src/merge-dev.test.ts` time out at the default 5000 ms when several agents run at once, which blocked `npm run ci` and `task:finish` several times. They pass alone and on a quiet machine.

## Goal

Make those tests reliable under load without changing what they check or how `merge:dev` behaves.

## Read first

- `ops/decisions.md` (D-020)
- `app/tools/ci/src/merge-dev.test.ts`, `app/tools/ci/src/test-helpers.ts`

## Allowed files

- `app/tools/ci/src/merge-dev.test.ts`
- `app/tools/ci/src/test-helpers.ts`

## Acceptance criteria

- The git-based tests have a timeout of 30000 ms, set per test or per file, not for the whole repository.
- No test body, assertion or `merge:dev` behaviour changes. Only timeouts, or the shared setup cost, change.
- `npm run ci` passes with other builders running. Say in the final message how you checked.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to `merge-dev-lib.mjs` or other tools.
