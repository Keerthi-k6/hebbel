# Future scope

Ideas parked on purpose. Nothing here is planned or built. Brainstorm first.

## Shareable end-of-run card (owner idea, 2026-12-01)

At the end of a run the player gets a striking, randomly generated pixel image that looks good enough to share. Think of a unique trading card (Pokémon-style): the nostalgia of collecting cards.

Open questions for the brainstorm:
- What makes a card unique: the day, the score, the rarest answer, the mascot expression, a seed from the run?
- Rarity tiers for the card itself, and whether a card can be "collected" across days (a binder on the device, no login).
- How it is drawn: the renderer packages already draw pixel art; one canvas export is likely enough.
- Privacy: nothing about the player on the card, no accepted answers beyond what the player typed.
- Share path: save image, native share sheet, and the existing share text.

## Contributor starter tasks (post-beta, logged 2026-12-23)

Once the beta is out with testers we collect feedback, then build the next features with contributors. These nine starter tasks are the on-ramp for that: each is small, self-contained and testable without knowing the whole system. They are logged here on purpose. They are not in `tasks/todo/`, nothing picks them up, and the owner moves them into the queue one at a time when a contributor is ready.

Each entry notes what already exists, so contributors get real gaps instead of rebuilt wheels. Before handing any of these out, check the queue is not already building adjacent work.

**Starter**

1. **Answer normalization.** Lowercase, trim, strip punctuation, map variants such as "win 11"/"windows 11"/"Windows". Done when 30+ unit tests pass, including misspellings, emoji and empty input. Already exists: `app/packages/scoring/src/normalise/` with its tests, used by every submission. The contributor work is hardening — more variant mappings and the missing test cases — not a rebuild.
2. **Badge definitions as data.** JSON or a table with id, name, rule type, threshold, plus a validating loader. Adding a badge needs no code change; bad definitions are rejected with clear errors. New: no badge code exists today.
3. **Streak calculator.** A pure function returning the current and longest streak. 20+ edge cases (skipped day, two plays on one day, month/year rollover, time zones). The reset rule (UTC or local midnight) is decided in a short ADR. Mostly exists: `effectiveStreak` in `app/packages/game-core/src/state/player.ts` already counts streaks on UTC day boundaries (the day rolls at 00:00 UTC). The contributor work is the edge-case suite, the longest-streak sweep over history, and a short ADR recording the UTC rule.
4. **Badge award engine.** Newly earned badges from player stats, idempotent. Tests for streak, score and rarity badges plus a duplicate-award test. New, and it depends on 2 and on the player stats already kept in game-core.

**Core**

5. **Submission rate limiting.** Per player or IP, rejecting duplicate submissions for the same prompt and day. A script showing normal play passes and a spammer is blocked. Exists in part: `app/api/src/ratelimit.ts` and its tests already guard the API. The contributor work is per-prompt duplicate rejection and the demonstrable script.
6. **Invite codes for friend leagues.** Short, collision-safe, expiring codes with join/leave rules (full league, already a member, expired). A simulation of 10,000 codes shows zero collisions. Drafted, not built: contract change 7 (`ops/reviews/contract-change-7.md`) defines the league routes including invite codes, and D1 migration 0002 defines `leagues` and `league_members`. Phase 4 (accounts, ADR-016) is paused, so this lands after it resumes.
7. **Seeded load test.** 10,000 fake players and 50,000 answers, timing the leaderboard, stats and submit endpoints. A baseline p50/p95 table, then one measured improvement with before and after numbers. Partially available: the day stats endpoint (P2-61) and the D1 tables exist; there is no load-test script yet.

**Stretch**

8. **Judge evaluation set.** 100–150 labelled answers including near-misses and nonsense. Measure tier accuracy and how often the judge correctly says "no signal. try again". Try one improvement and report the change. Exists in v0: `content/golden/v0.jsonl` holds 61 entries and `app/tools/eval/` runs them (`npm run eval`). The contributor work is growing the set toward 100–150 with near-misses, plus the accuracy report.
9. **Daily stats aggregation.** Answer shares and rarity tiers from stored answers, tested at simulated scale and across day boundaries. Partially exists: the day stats endpoint serves most-common answers and `daily_results` is defined in D1 migration 0002. Aggregation of shares and tiers per day is new.
