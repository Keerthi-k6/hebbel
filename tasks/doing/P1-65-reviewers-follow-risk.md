---
id: P1-65
title: Required reviewers follow the task's risk and allowed files
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 30
---

From decision D-056 (owner said go). D-055 item 2 says one reviewer pass for low and medium risk tasks, the security reviewer only for high risk tasks and for anything touching the API, the content tools, network access, dependencies or secrets. But `app/tools/ops/review-lib.mjs` and `app/tools/ci/merge-dev-lib.mjs` hard-code `REVIEWERS = ["reviewer", "security-reviewer"]`, so prepare, combine, check and merge:dev all refuse a missing security part and a single-review merge is impossible.

## Goal

The required reviewer set is decided by the task's risk and allowed files, read from the task file in the queue checkout, so a branch cannot change its own gate.

## Read first

- `ops/decisions.md` (D-055, D-056)
- `app/tools/ops/review-lib.mjs`, `app/tools/ops/review.mjs`, `app/tools/ops/src/review.test.ts`
- `app/tools/ci/merge-dev-lib.mjs`, `app/tools/ci/merge-dev.mjs`, `app/tools/ci/src/merge-dev.test.ts`
- `tasks/done/P1-62-void-prompt-and-sound-default.md` (the task that hit the gate)

## Allowed files

- `app/tools/ops/review-lib.mjs`, `app/tools/ops/review.mjs`, `app/tools/ops/src/review.test.ts`
- `app/tools/ci/merge-dev-lib.mjs`, `app/tools/ci/merge-dev.mjs`, `app/tools/ci/src/merge-dev.test.ts`

## The rule

- Both reviewers are required when the task's `risk` is `high`, or when any of its allowed files touches the API (`app/api/`), the content tools (`app/tools/content/`, `content/`), network access, dependencies (`package.json` or a lockfile) or secrets handling (secret scanning, `.dev.vars`, hooks or settings).
- Otherwise the `reviewer` alone is required.
- The risk and allowed files come from the task file in the queue checkout (`tasks/review/` or `tasks/doing/`), the same place merge-dev reads risk today. A task file on the branch is never consulted for the gate.
- A part file from a non-required reviewer is still accepted if present (combine keeps it; check does not fail on it). A missing required part is an error, as today.

## Acceptance criteria

- `prepare` generates a prompt only for the required reviewers, and says in its output which set it chose and why (the rule arm that fired).
- `combine` and `check` pass with only the required parts present, and fail when a required part is missing. An extra security part is kept and reported, not an error.
- `merge:dev` enforces the same set: it refuses a missing required review and accepts the single reviewer for a plain low or medium risk task. High risk tasks still refuse to auto-merge (that rule is unchanged).
- Tests cover each arm: high risk requires both; allowed files touching `app/api/`, `app/tools/content/`, a lockfile or secret handling require both; a plain low or medium task requires only the reviewer; a missing required part fails; an extra security part passes. At least one failure path per arm.
- No behaviour changes beyond the reviewer set. The part-file format, the verdict rules and the CI gate are untouched.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/ops tools/ci`
- `cd app && npm run ci`

## Out of scope

- Any change to the part-file format, the review templates, the audit flow or the merge rule other than the reviewer set.
