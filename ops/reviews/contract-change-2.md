# Contract change 2: a skipped prompt in player state

- proposed by: the planner, to satisfy D-011 item 2 (an unfair zero is never stored)
- contracts touched: `player-state` (`docs/architecture/contracts/player-state.ts`, `app/packages/contracts/src/player-state.ts`)
- decision: **open**. The owner decides. Task P1-39 applies it and does not start until the owner has written "approved" here. P1-39 is high risk, so the owner merges it. The owner may also choose the cheaper option below.

## The gap

D-011 item 2 says: when the server marks a `no_signal` as `judge_unavailable` or `budget_exhausted`, the player can skip that prompt with no training and no streak loss. The API already carries the reason. Player state cannot hold a skip: a round slot is a scored result, `{ timedOut: true }` or `null`, and `null` means "not answered yet", so the prompt would come back. A stored timeout trains as a hallucination, which is the unfair zero CLAUDE.md rules out.

## Proposed change

1. `RoundInProgress.results[i]` gains a fourth shape: `{ skipped: true }`. A skipped slot counts as done for progression and the round moves on.
2. `DayRecord.tiers` items become `TierId | null`, where `null` means skipped. `DayRecord.timedOut` stays as it is (`false` for a skipped prompt). Old stored data never holds `null`, so it still validates. The stored `version` stays 1.
3. Game core: a skipped prompt trains nothing (`applyDay` and `applyBatch` ignore `null`), adds no points, and never counts as a miss for the streak. Share text draws a skipped square as `–`. The challenge encoding writes `-` for a skipped square, and `decodeChallenge` accepts it and compares it as "no result".
4. UI: the strip draws a skipped square empty. The result is a dim card with the line "Skipped. The judge was unavailable." (copy to be confirmed in P1-45).

## Cheaper option, no contract change

Do not add a skip. When the reason is `judge_unavailable` or `budget_exhausted` the controller stops the timer, shows "The judge is resting. Try again in a minute", and offers Retry only. The prompt stays open until the judge answers, and a reload resumes it. This keeps the unfair zero out, but the player cannot move on past a prompt while the judge is down. Locally, with the fixture judge, the reasons do not occur in normal play, so the owner loses little for the phone test.

## Recommendation

Take the cheaper option for the first phone test (drop P1-39 from P1-14's `depends_on`), and schedule the skip before the soft launch, when a live judge can really be down. If the owner wants D-011 item 2 met as written now, approve this change.

## Workstreams affected

core (state, round, share, challenge), ui (strip, card), api (none), eval (none).

## Migration

Additive for readers. Old state validates unchanged. `loadState` needs no new notice. A test loads a state written before this change.
