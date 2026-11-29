---
id: P1-54
title: Judge-down experience with no dead end
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-14, P1-44, P1-46]
turn_budget: 70
---

Agent: `builder-ui`. From the owner's finding (screenshot `ops/screenshots/game-play5-judge-waiting-412x915.jpeg`): after an answer the judge cannot score, the page says "The judge is resting. Try again in a minute", shows only Retry, and stays there. The countdown is frozen and the player cannot change the answer or leave. Runs alongside P1-55 (disjoint files) but must land before P1-56 and P1-58, which edit the same play files.

## Goal

A judge outage, whatever its length, never traps the player. The clock is not frozen forever, the answer box stays editable, and "Try a different answer" and "Retry" are both offered. The player is still never zeroed by an outage (D-011 item 2, D-043).

## Read first

- `ops/decisions.md` (D-011 item 2, D-043, D-045)
- `app/web/src/game/session/controller.ts` (`send`, `submit`, `retry`, `leaveHoldIfOver`, the `judge_resting` hold; the cause: `send` calls `timer.pause()` and the `judge_resting` branch never resumes it, and `submit` refuses while a non-network hold is set), `app/web/src/game/session/types.ts`, `controller.test.ts`
- `app/web/src/play/PlayView.tsx` (`PromptDock`: `busy`, `retryable`, `holdText`), `app/web/src/components/InputBar.tsx` (read only)
- `app/packages/game-core/src/round/` (the machine, the timer)

## Allowed files

- `app/web/src/game/session/**`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/play.css` (only for the new buttons)

If `components/InputBar.tsx` must change to keep the field editable, stop and say so in the final message (P1-56 owns that folder).

## Acceptance criteria

Design (the owner's second option, recommended because the first option would let the timer run out during an outage and store a timeout, which trains as a hallucination: the unfair zero D-043 forbids; the owner can reverse this, question Q4):

- On `judge_unavailable` or `budget_exhausted`: no attempt is used (unchanged). The timer stays paused for a capped wait of about 20 seconds (estimate, a named constant), shown as "The judge is resting. Hang on." with the remaining wait. The answer box stays editable and enabled the whole time. Typing a different answer and sending it (or pressing Enter) starts a fresh send at the same attempt number at once, with no need to wait.
- When the cap ends, the hold clears by itself: the timer resumes with the time it had left, and the panel says "The judge is still resting." with two buttons, "Try a different answer" (focuses and selects the field) and "Retry" (resends the same text, same attempt number). Both are at least 44 pixels tall.
- A second outage reply starts the same capped wait again. The player is never left with a frozen timer and no action.
- If the timer reaches zero while the outage is unresolved, the existing timeout path runs (the Signal lost card). The task adds no new outcome. Whether an outage should void the prompt instead of storing a timeout needs game-core support and an owner decision (Q4); do not invent it, and note in the final message that this case exists.
- Network errors and rate limits behave as they do now (network keeps the timer running with Retry, rate limit waits its seconds), and the field is editable in both. A new test covers each.
- The text follows the copy style: sentence case, short and dry. The judge still says "no signal. try again" for an unsure answer, never an unfair zero.

Tests (Vitest, fake API, fake clock):

- An API that always answers `judge_unavailable` for 10 submits in a row (same and different text): the controller never reaches a state where `canType` is false and no action is offered; the attempt number never advances; `attemptsLeft` never drops; the snapshot after the cap has the timer running.
- With the same API, the timer reaches zero and the controller ends in the timeout state (not stuck).
- Typing during the hold keeps the draft; sending a different answer during the hold sends that text.
- A late response from an abandoned send does not overwrite a newer one (generation check).
- `PlayView` shows both buttons after the cap, and the field is not disabled during the wait.
- Existing session and play tests keep passing, with the old "Retry only, timer stopped" expectations updated where they now differ.

## Checks

- `cd app && npm run test -- web/src/game/session web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): start the Worker without the dev stub flag (P1-53 not active), type an unlisted answer on a phone-size browser, and confirm the box stays editable, the countdown is not stuck, and "Try a different answer" and "Retry" appear after about 20 seconds.

## Out of scope

- The dev stub judge (P1-53) and any API change.
- Voiding a prompt on an outage, and any `game-core` change (Q4).
- Layout of the dock and the result card (P1-56), sound (P1-58).
