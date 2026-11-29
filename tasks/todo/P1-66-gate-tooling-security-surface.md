---
id: P1-66
title: The review and merge gate tooling is a security surface
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-65]
turn_budget: 20
---

From decision D-059 (owner answered "surface"). P1-65 made the required reviewer set follow the task's risk and allowed files, but SECURITY_SURFACE omits the gate tooling itself, so a medium-risk task that edits the merge or review gate would get the reviewer alone.

## Goal

Any task whose allowed files touch the review or merge gate tooling always requires both reviewers, whatever its risk label.

## Read first

- `ops/decisions.md` (D-055, D-056, D-059)
- `app/tools/ci/merge-dev-lib.mjs` (SECURITY_SURFACE, surfaceHit, requiredReviewers)
- `app/tools/ci/src/merge-dev.test.ts`

## Allowed files

- `app/tools/ci/merge-dev-lib.mjs`
- `app/tools/ci/src/merge-dev.test.ts`

## Acceptance criteria

- SECURITY_SURFACE gains the gate tooling: `app/tools/ops/**` and `app/tools/ci/merge-dev*` (both the lib and the entry script). A task whose allowed files match those paths requires both reviewers at any risk.
- Tests: a low-risk task touching `app/tools/ops/review-lib.mjs` requires both (failure path: reviewer part alone refuses); a low-risk task touching `app/tools/ci/merge-dev-lib.mjs` requires both; a plain low-risk task still requires the reviewer alone (no regression).
- No other arm, gate or behaviour changes.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/ci`
- `cd app && npm run ci`

## Out of scope

- Any change to the reviewer-set rule beyond the new surface entries.
