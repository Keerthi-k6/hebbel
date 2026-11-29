---
id: P1-51
title: Apply contract change 3 (attemptsLeft up to 3)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: []
turn_budget: 30
---

Agent: `builder-core`. Gate: `ops/reviews/contract-change-3.md` says "approved" in its decision line (D-045). The owner merges this task (high risk, frozen contracts). P1-50 resumes after it and goes ahead of P1-14.

## Goal

Make the frozen api contract match `ops/reviews/contract-change-3.md`, and nothing more.

## Read first

- `ops/reviews/contract-change-3.md` (the whole file; it is the spec, including "Checks the P1-51 builder must do")
- `app/packages/contracts/src/api.ts` (the `no_signal` branch of `AnswerResponseSchema`, `attemptsLeft: z.number().int().min(0).max(2)`)
- `app/packages/contracts/src/api.test.ts`
- `docs/architecture/contracts/api.ts`
- `docs/architecture/contracts/README.md`

## Allowed files

- `app/packages/contracts/src/api.ts`
- `app/packages/contracts/src/api.test.ts`
- `docs/architecture/contracts/api.ts` (only if it has a limit to change)
- `docs/architecture/contracts/README.md` (one change-log line, after the contract change 1 line; no other edit)

## Acceptance criteria

- `attemptsLeft` on a `no_signal` reply accepts 0 to 3 and rejects 4, -1 and 1.5 in the runtime schema, and in the draft if the draft has a limit.
- A test for each edge: `attemptsLeft: 3` is accepted, `attemptsLeft: 4` is rejected (failure path).
- No other contract change. Nothing else in the api schema is loosened. No file outside the allowed files changes.
- The change log in `docs/architecture/contracts/README.md` has one new line naming this change and `ops/reviews/contract-change-3.md`.
- The final message reports, without editing them, every place in game-core (`app/packages/game-core/src/round/`) and web (`app/web/src/game/session/`) that assumes a maximum of 2, with file, line and whether it breaks, misleads or is fine.

## Checks

- `cd app && npm run ci`

## Out of scope

- The Worker's outage replies (P1-50).
- Any change to game-core or the web session controller, even if the check finds an assumption of 2. The planner writes a follow-up task.
- The `NO_SIGNAL_ATTEMPTS` config value and its limits.
