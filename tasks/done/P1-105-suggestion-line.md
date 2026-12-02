---
id: P1-105
title: The suggestion line "Did you mean {suggestion}?" (apply contract change 6)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-93]
turn_budget: 60
---

Agent: `builder-core`. Gate: `ops/reviews/contract-change-6.md` says "approved" in its decision line (planner, D-082 point 4 and D-087). High risk (a frozen contract), so both reviews run before the merge and the owner merges it (the D-088 pattern; the D-074 review skip never covers a frozen-contract task). Schedule: start only after P1-84 has merged (the D-087 order puts the static demo build first, and the demo stand-in files below are P1-84's); if P1-84 is not in `tasks/done/`, stop and report instead of starting.

## Goal

A counted `no_signal` reply may carry a suggested answer, and the input area offers it: "Did you mean {suggestion}?" with the actions "Send {suggestion}" and "Keep editing" (the brief's row, D-082 point 4). The production judge path is untouched: only the dev-stub-enabled Worker path and the flagged static demo set the field.

## Read first

- `ops/reviews/contract-change-6.md` (the whole file; it is the spec, including the semantics and the migration)
- `ops/decisions.md`: D-082 (point 4 for this line, point 3 for the miss line it sits beside), D-060 (item 3, the loose typo match and its constants), D-087 (the order), D-088 (the frozen-contract review rule)
- `app/packages/contracts/src/api.ts`, `api.test.ts`; `docs/architecture/contracts/api.ts`; `docs/architecture/contracts/README.md` (the change-log lines)
- `app/api/src/devstub.ts` (`matchTypoLoose`, `DEV_STUB_TYPO_MIN_LENGTH`, `DEV_STUB_TYPO_MAX_DISTANCE`, `devStubEnabled`), `devstub.test.ts`; `app/api/src/app.ts` (the three `no_signal` replies: the lock-exhausted one, the outage one, the counted one), `app.test.ts`
- `app/packages/scoring/src/score/score-answer.ts` (read only: the matcher order, which does not change)
- `app/web/src/game/session/controller.ts`, `types.ts`, `controller.test.ts`; `app/web/src/components/InputBar.tsx`; `app/web/src/play/PlayView.tsx`, `PlayView.test.tsx`; `app/web/src/components/components.test.tsx` (the InputBar tests)
- `app/web/src/copy-parity.test.ts` (the two deviation entries that carry `SUGGESTION_REASON`)
- `tasks/done/P1-101-apply-contract-change-5.md` (the model for a frozen-contract apply task)
- `app/web/src/game/api/static-demo.ts`, `static-demo.test.ts` (the demo stand-in, once P1-84 has merged)

## Allowed files

- `app/packages/contracts/src/api.ts`
- `app/packages/contracts/src/api.test.ts`
- `docs/architecture/contracts/api.ts` (the same member and comment in the draft)
- `docs/architecture/contracts/README.md` (one change-log line after the contract change 5 line; no other edit)
- `app/api/src/devstub.ts`, `app/api/src/devstub.test.ts`
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (the counted `no_signal` reply only)
- `app/web/src/game/session/types.ts`, `app/web/src/game/session/controller.ts`, `app/web/src/game/session/controller.test.ts`
- `app/web/src/components/InputBar.tsx`, `app/web/src/components/components.test.tsx`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/styles/game.css` (the suggestion line and its two actions only)
- `app/web/src/copy-parity.test.ts` (removing the two deviation entries that carry `SUGGESTION_REASON`; no other edit)
- `app/web/src/game/api/static-demo.ts`, `app/web/src/game/api/static-demo.test.ts`
- `app/web/src/play/PlayIsland.tsx` (one line only, under the D-063/D-066 standing permission: dismissSuggestion: () => controller.dismissSuggestion(), in the PlayActions literal, so Keep editing routes through the controller) (the stand-in's `no_signal` replies only; these files exist once P1-84 has merged)

## Acceptance criteria

The contract (additive and optional):

- The `no_signal` member of `AnswerResponseSchema` gains `suggestion: z.string().min(1).max(MAX_ANSWER_LENGTH).optional()` with a doc comment stating the semantics of `ops/reviews/contract-change-6.md`. Nothing else in the api contract changes. The draft `docs/architecture/contracts/api.ts` gains the same member, and `docs/architecture/contracts/README.md` gains one change-log line naming contract change 6.
- Schema tests in `api.test.ts`: a `no_signal` reply without the field and one with it both parse; an empty suggestion, one over 60 characters and a non-string suggestion are rejected; a suggestion on a `scored` reply is rejected (the strict-object leak-guard style of the existing "rejects a scored response that leaks accepted answers" test).
- A type-level test in the P1-101 style: a `no_signal` value without the field and one with a string field both satisfy `AnswerResponse`; `// @ts-expect-error` lines prove that a non-string suggestion and a suggestion on a `scored` reply do not compile.

The server (the dev stub and the flagged demo only; the production judge path untouched):

- A closest-answer helper sits beside `matchTypoLoose` in `app/api/src/devstub.ts` and reuses its rules and constants (Damerau-Levenshtein up to `DEV_STUB_TYPO_MAX_DISTANCE` for normalised answers of `DEV_STUB_TYPO_MIN_LENGTH` or more, the D-007 digit guard, the closest wins, a tie between two different answers returns nothing, distance 0 never appears). It takes the normalised answer and the prompt's accepted answers, and returns one display string or null. It reads no judge output and no player text beyond the normalised answer.
- In `app.ts`, the counted `no_signal` reply (the one built after `recordNoSignal`) carries `suggestion` only when `devStubEnabled` is true and the helper finds exactly one closest answer. The outage replies (`judge_unavailable`, `budget_exhausted`) and the `attemptsLeft: 0` reply never carry it. Tests pin: a scripted no-signal answer with no close listed answer (the fixture `asdfgh`) gets no suggestion; a `no_signal` bank entry with a close listed answer gets it; a tie gets nothing; a digit-guard case gets nothing; the outage replies never get it; and the suggestion is computed only under the dev-stub flag.
- `score-answer.ts`, the policy layer, the providers and the matcher thresholds are unchanged: the production judge path is untouched, and the final message confirms it (the contract change's builder checks list).
- The static demo stand-in sets the field by the same rules, and a parity test in the P1-84 pattern asserts the stand-in's suggestion equals the Worker helper's for a named list of at least 8 answers (a close typo that scores, a no-signal answer with no close answer, a tie, a digit-guard case, a short answer, a bank `no_signal` entry with a close answer, an exact match, an outage-shaped reply).

The client:

- The controller carries `suggestion` from a counted `no_signal` reply onto the no_signal snapshot (`types.ts`), and drops it on every new send, on "Keep editing" and on any phase change, so a stale suggestion never renders.
- When the snapshot's no_signal carries a suggestion and the player can still type, the input area shows the line "Did you mean {suggestion}?" with two actions, exactly "Send {suggestion}" and "Keep editing" (the brief's row; sentence case; the copy parity test checks the literal chunks "Did you mean", "Send" and "Keep editing" in `app/web/src`). The suggestion renders as inert text: a suggestion containing markup such as `<img src=x>` appears as text, never as HTML.
- "Send {suggestion}" submits the suggestion string through the normal submit path: it consumes an attempt, the server scores it as usual (it may even come back `no_signal`), and the field shows the suggestion while sending. "Keep editing" dismisses the line and leaves the field exactly as the player left it, with focus in the field.
- Without the field, nothing changes: the miss line (D-082 point 3) stands alone, and a test proves the suggestion line never renders for a reply without the field (the failure path: the pre-task behaviour must fail the new tests, and removing the new copy fails the copy parity test).
- The two deviation entries that carry `SUGGESTION_REASON` ("Did you mean", "Keep editing") are removed from `app/web/src/copy-parity.test.ts`, and the parity test passes with the copy in the app.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/contracts/src/api.test.ts api/src web/src`
- `cd app && npm run ci`
- A grep of `git diff --stat` shows only the allowed files, and `git diff` shows `app/packages/scoring/src/score/score-answer.ts` unchanged.

## Out of scope

- Wiring the production judge path to set the suggestion (a follow-up to settle with the golden-set evaluation, D-060 item 3b; the contract already allows it, so it needs no further contract change).
- A wider suggestion-only distance (contract change 6, alternative 1: an owner call, a policy change in the helper only).
- Changing the dev stub's scoring behaviour (D-060 stands: the loose match still scores close answers in local play), the miss line copy, the matcher thresholds, the outage rules (D-043), Training Party, the sample run.
