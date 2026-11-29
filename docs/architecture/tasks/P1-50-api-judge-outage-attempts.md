---
id: P1-50
title: API: a judge outage does not use up an attempt
phase: 1
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-08]
turn_budget: 50
---

Agent: `builder-api`. From D-043 and D-044, for D-011 item 2 (a player is never zeroed because the judge is down). It touches no lockfile and no `package.json`, so it can run in parallel with the renderer lane (P1-40 to P1-42). It lands before P1-14.

## Goal

When `scoreAnswer` returns `no_signal` with reason `judge_unavailable` or `budget_exhausted`, the Worker returns that public reason and the current `attemptsLeft`, and does not touch the lock's no-signal counter. Retry then works once the judge is back. `low_confidence` and `unrecognised` (including `empty` and `too_long`, which `publicReason` shows as `unrecognised`) still count as attempts, and the third one ends the prompt as before.

## Read first

- `ops/decisions.md` (D-011 item 2, D-043, D-044)
- `ops/reviews/P1-08.md`, `ops/reviews/P1-44.md` (the session controller resends the same attempt number on Retry after a judge-down reply)
- `app/api/src/app.ts` (`POST /answer`: the lock check `lock.noSignalCount >= cfg.NO_SIGNAL_ATTEMPTS`, the `no_signal` branch and `recordNoSignal`)
- `app/api/src/project.ts` (`publicReason`)
- `app/api/src/storage/sessions.ts` (`getLock`, `recordNoSignal`, `closeLock`)
- `app/api/src/app.test.ts` (the harness, the D-011 reason test and the no_signal retry test), `app/api/src/worker.smoke.test.ts`
- `docs/architecture/contracts/api.ts` (`AnswerResponse`), `docs/architecture/contracts/scoring.ts` (`NoSignalReason`), `app/packages/contracts/src/api.ts`
- `app/api/RUNBOOK.md`

## Allowed files

- `app/api/src/app.ts`
- `app/api/src/storage/**` (only if the counter code needs to change there)
- `app/api/src/*.test.ts`, `app/api/src/storage/*.test.ts`
- `app/api/RUNBOOK.md` (one note under "Notes for the weekly review and reviewers")

## Acceptance criteria

- An outage reply does not count. A test forces the fixture judge unavailable for one prompt and session, answers three times (each reply is `no_signal`, `judge_unavailable`, with the same `attemptsLeft`), then lets the judge recover: the fourth try scores. Forcing and recovering the judge happens in the test file (a test-local wrapper or toggle around the fixture provider); the judge and scoring code stay untouched.
- `budget_exhausted` does not count either. A test with the budget at zero answers more than three times and every reply carries the full `attemptsLeft`; with budget restored (for example a second harness on the same database and session), the next try scores.
- An outage reply writes nothing to the lock row: with no row yet, none is created; with a row, `no_signal_count` and `last_reason` are unchanged (a test reads the row). So the at-limit path still reports the last player reason, never an outage reason.
- An outage reply carries the unchanged remaining count, not a constant. A test runs `low_confidence` (2 left), then an outage (2 left), then `low_confidence` again (1 left).
- `low_confidence` and `unrecognised` still count, and the third ends the prompt as before: the existing retry test still passes, and after the third reply the judge is not called again.
- The existing D-011 reason test is updated: the `budget_exhausted` and `judge_unavailable` cases now expect `attemptsLeft: 3` (each runs on a fresh prompt, so nothing has counted yet); the `low_confidence` case stays at 2.
- The `locked` and `timeout` paths are unchanged, and their existing tests pass as they are.
- The judge budget is consumed per chain run as before. An outage that failed before spending budget (`budget_exhausted`) spends none; the existing budget test passes as it is.
- No contract change: the frozen `AnswerResponse` already carries the four reasons. Nothing under `app/packages/` changes.
- The workerd smoke test (`app/api/src/worker.smoke.test.ts`) still passes.
- `app/api/RUNBOOK.md` gets one note: `judge_unavailable` and `budget_exhausted` replies do not use up an attempt (D-043), so a player can retry once the judge is back.

## Checks

- `cd app && npm run ci`

## Out of scope

- Rate limiting changes. Uncounted outages mean a player can retry without limit during an outage; the existing rate limits and the daily judge budget bound this, and a `judge_unavailable` retry may still spend one budget unit per chain run. Changing that is a separate task.
- The client's `attempt` number stays ignored by the server. Rejecting replayed attempt numbers (the P1-44 security note) is not part of this task.
- The client session controller, the scoring package, the contracts, the lockfile and `package.json`.
