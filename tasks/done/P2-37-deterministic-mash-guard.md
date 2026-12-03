---
id: P2-37
title: A deterministic keyboard-mash guard routes unassessable input to no_signal before the judge (B-24 live follow-up 2)
phase: 2
workstream: scoring
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-36]
turn_budget: 50
---

From the corp session's live retest after the P2-36 deploy (Worker b80f3d4d): live "asdfgh" on a fresh 12-03 run still returns "Hallucination, +0 points". The live model ignores the prompt line — it answers valid:false with high confidence, and policy.ts correctly maps that to hallucination. Prompt wording is not a reliable fix on this model.

## Goal

A deterministic pre-judge guard: input that is provably keyboard mash never reaches the judge — it routes straight to no_signal with the same retry and attempt semantics, so the player always gets "no signal. try again" for gibberish, whatever the model does.

## Read first

- `ops/bugs-2026-12-02.md` (B-24 and its notes — this is the second live follow-up)
- `app/packages/scoring/src/policy/**` (the no_signal path, attempts, what a no_signal result consumes)
- `app/api/src/judge.ts` (buildJudge, withNoSignalRetry — where the guard wires in before the chain)
- `app/packages/scoring/src/match/**` (the bank match that runs first — the guard only sees input that already failed it)
- `app/api/src/app.ts` (the answer flow: match, then judge)
- the golden set (`npm run eval`)

## Allowed files

- `app/packages/scoring/src/**` and its tests (the guard module — pure, no I/O)
- `app/api/src/judge.ts`, `app/api/src/judge.test.ts` (the wiring)
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (only if the guard needs route-level placement)
- `app/tools/eval/src/fixture-script.ts` (the one dead `asdfgh: unsure(),` script entry only, granted by the queue session under the D-063/D-066 standing permission: with the guard, the golden asdfgh case is never judged so its script entry is unused, and golden.test.ts's every-entry-used assertion fails; the golden case itself stays — it now exercises the guard)

## Acceptance criteria

- The guard's signal set, deliberately conservative (a "no vowels" rule is NOT in it — npm, LLVM, btrfs, gdb and ssh are real vowel-less answers, and the guard must never catch a real answer shape): (a) every letter from a single keyboard row (qwertyuiop / asdfghjkl / zxcvbnm) with length 5 or more, case-insensitive; (b) a single character repeated 3 or more times. Nothing else triggers the guard.
- Placement: the guard runs only AFTER the bank match fails — a listed or aliased answer is never guarded (so "QWERTY" answering a keyboard-layout prompt whose bank lists it scores normally). The guarded result follows the exact no_signal policy path: the attempt is consumed per the no-signal rules, attemptsLeft decrements, the player gets the retry UX — identical to a judge no_signal. The guard is deterministic, so it makes zero judge calls and consumes zero judge budget.
- Tests: asdfgh, qwerty, zzzz, qqqqq and a long single-row run all route to no_signal with the attempt semantics asserted; the real answers that must NOT be caught: npm, LLVM, btrfs, gdb, ssh, awk, sed, Go, R, C, Cypher, a normal sentence answer, and a listed single-row answer (bank-matched first). Failure paths: a near-mash string with one off-row letter does not trigger the guard.
- The known edge, recorded in the final message and the tests as a documented residual (not an L0 stop — see the rationale): a valid but UNLISTED answer whose text is a single-row run of 5+ letters (the only real English collision is "qwerty" itself) routes to no_signal instead of the judge. no_signal is the design's kind outcome for anything unclear, and the cure for such a case is the bank listing the answer (the B-22 data-gap class), not the judge.
- The golden set still passes (`npm run eval` offline); the judge-v2 prompt and the P2-35 retry stay exactly as they are.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/scoring api`
- `cd app && npm run eval`
- `cd app && npm run ci`

## Out of scope

- B-23's rarity rule (an owner decision), app/web (the corp session's UI lane), the P2-18 id, publishing or deploying anything.
