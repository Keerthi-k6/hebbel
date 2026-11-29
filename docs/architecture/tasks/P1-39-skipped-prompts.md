---
id: P1-39
title: Skipped prompts in player state (D-011 item 2)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-38]
turn_budget: 70
---

Agent: `builder-core`. Gate: do not start until the owner has approved `ops/reviews/contract-change-2.md`. If the owner picks the cheaper option in that file, this task is dropped and P1-14 removes it from `depends_on` (it already says how). The owner merges this task (high risk, frozen contract).

## Goal

Let a prompt be skipped with no training, no points and no streak loss, when the judge was unavailable (D-011 item 2), as `ops/reviews/contract-change-2.md` describes.

## Read first

- `ops/reviews/contract-change-2.md` (the spec)
- `ops/decisions.md` (D-011)
- `app/packages/contracts/src/player-state.ts`, `app/packages/game-core/src/round/round.ts`, `app/packages/game-core/src/state/player.ts`, `app/packages/game-core/src/share/**`

## Allowed files

- `docs/architecture/contracts/player-state.ts`
- `docs/architecture/contracts/README.md` (change log line only)
- `app/packages/contracts/src/player-state.ts`
- `app/packages/contracts/src/player-state.test.ts`
- `app/packages/game-core/src/round/**`
- `app/packages/game-core/src/state/**`
- `app/packages/game-core/src/network/**`
- `app/packages/game-core/src/share/**`
- `app/web/src/components/share-text.ts`
- `app/web/src/components/share-text.test.ts`

## Acceptance criteria

- `RoundInProgress.results[i]` accepts `{ skipped: true }`, and `DayRecord.tiers` items accept `null` for a skipped prompt. A state written before this change still validates (fixture). `version` stays 1.
- `Round` has `skip(reason)` that is legal only from the no-signal state and only for the reasons `judge_unavailable` and `budget_exhausted`, whatever number of attempts is left. It moves to the next prompt, calls `onResult` with the skipped shape and stores nothing as a timeout. An illegal `skip()` throws in dev mode, with a test.
- A skipped prompt trains nothing (a test compares the network before and after), adds no points, and does not break or reset the streak (tests for a day with one skip and for a day with all seven skipped).
- Share text draws a skipped square as `–` and the challenge encoding writes `-`. `decodeChallenge` accepts it, and a round-trip test covers a mixed strip. A malformed character is still rejected.
- A day with skips records correctly into history and is rebuilt identically by `rebuild` (a deterministic test).
- Failure paths: a skip after a scored result, a skip on a timeout, and a skip for an `unrecognised` or other non-outage reason are all refused.

## Checks

- `cd app && npm run ci`

## Out of scope

- The API (the reasons already exist), the UI (P1-44, P1-45, P1-14), and any renderer work.
