# Contract change 3: attemptsLeft can be 3 on a no_signal reply

- proposed by: builder-api, while building P1-50 (D-043)
- contracts touched: `api` (`docs/architecture/contracts/api.ts`, `app/packages/contracts/src/api.ts`)
- decision: **approved** by the owner on 2026-11-30 (D-045, relayed in the log). The proposed change is taken, not the alternative. Task P1-51 applies it; it is high risk, so the owner merges it. P1-50 then resumes and goes ahead of P1-14. The earlier wording follows: open. The planner decides. P1-50 is blocked on it.

## The gap

P1-50 makes `judge_unavailable` and `budget_exhausted` replies carry the current remaining count without counting an attempt. On a fresh prompt that count is 3 (`NO_SIGNAL_ATTEMPTS` default and maximum is 3). The frozen `AnswerResponse` has `attemptsLeft: z.number().int().min(0).max(2)` (`app/packages/contracts/src/api.ts:71`). `send()` parses every reply with that schema, so the Worker answers 500 `internal` for an outage reply on a fresh prompt. The task criteria ("`attemptsLeft: 3`", "every reply carries the full `attemptsLeft`") cannot be met without widening it. Until now the value was never above 2, because every no_signal reply had already counted one.

## Proposed change

`attemptsLeft` max goes from 2 to 3 (or follows the `NO_SIGNAL_ATTEMPTS` cap of 3). A widening change; nothing narrows.

## Affected

- contracts: `api.ts` schema (and its test), the draft in `docs/architecture/contracts/api.ts` (a plain `number` there, no change).
- API: P1-50 (this task) works as built once widened.
- Web and game-core read `attemptsLeft` (`app/web/src/game/session/*`, `app/packages/game-core/src/round/*`). They need a check that nothing assumes a maximum of 2 (for example a lookup table or a 0..2 type). I did not change them.

## Migration

Widening only. Client and Worker build from the same contracts package, so no deployed client sees an older schema. Old stored data does not hold `attemptsLeft`.

## Alternative

Clamp to `min(2, remaining)` in the Worker and amend the P1-50 criteria to expect 2 on a fresh prompt. Downside: the reply tells the client an attempt was used when none was, and a fresh-prompt outage looks identical to one low_confidence miss.

## Checks the P1-51 builder must do

Report these in the final message. Do not edit them; they are outside P1-51's allowed files.

- Game-core's round machine (`app/packages/game-core/src/round/machine.ts`). On `NO_SIGNAL` it keeps `min(event.attemptsLeft, m.attemptsLeft)`, and `SUBMIT` has already taken one attempt off the local count. Check whether a reply of 3 on a fresh prompt therefore still shows 2 on the client, and say whether that matters for P1-50's "no attempt counted" outage replies.
- The web session controller (`app/web/src/game/session/`, mainly `controller.ts` and `types.ts`). Look for anything that assumes `attemptsLeft` is at most 2: a lookup table, a `0 | 1 | 2` type, a cast such as the `1 | 2 | 3` attempt number, or copy that names a count.
- List each place with file and line, and whether it breaks, misleads or is fine. Any fix is a separate task the planner writes.
