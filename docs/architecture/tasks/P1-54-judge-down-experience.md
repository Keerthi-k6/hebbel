---
id: P1-54
title: Judge-down experience with no dead end, and a voided prompt
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-14, P1-44, P1-46, P1-56, P1-62]
turn_budget: 80
---

Agent: `builder-ui`. From the owner's finding (screenshot `ops/screenshots/game-play5-judge-waiting-412x915.jpeg`): after an answer the judge cannot score, the page says "The judge is resting. Try again in a minute", shows only Retry, and stays there. The countdown is frozen and the player cannot change the answer or leave. The owner's answer (D-048, Q4): if the judge is down for the whole 25 seconds, the prompt is voided with no penalty and can be replayed. This task uses the `VOID` and `REPLAY` events and the `outageVoid` helper from P1-62. It must land before P1-55, P1-56 and P1-58, which edit the same play files.

## Goal

A judge outage never traps the player and never costs them anything. The clock keeps running, the answer box stays editable, "Try a different answer" and "Retry" are offered at once, and if the timer runs out while the outage is unresolved the prompt is voided (no timeout stored, nothing trained) and can be replayed with a fresh timer.

## Read first

- `ops/decisions.md` (D-011 item 2, D-043, D-045, D-048)
- `app/web/src/game/session/controller.ts` (`send`, `submit`, `retry`, `leaveHoldIfOver`, `timeoutNow`, the `judge_resting` hold; the cause of the dead end: `send` calls `timer.pause()` and the `judge_resting` branch never resumes it, and `submit` refuses while a non-network hold is set), `types.ts`, `controller.test.ts`
- `app/packages/game-core/src/round/machine.ts` (`VOID`, `REPLAY`, `outageVoid`, from P1-62)
- `app/web/src/play/PlayView.tsx` (`PromptDock`: `busy`, `retryable`, `holdText`; the `Center` panels), `app/web/src/components/InputBar.tsx` (read only)

## Allowed files

- `app/web/src/game/session/**`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`, `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts` (only to pass the new snapshot phase through)
- `app/web/src/play/play.css` (only for the new buttons and the voided panel)

If `components/InputBar.tsx` must change to keep the field editable, stop and say so in the final message (P1-56 owns that folder).

## Acceptance criteria

Outage reply (`judge_unavailable` or `budget_exhausted`):

- No attempt is used (unchanged). The timer is not paused: it resumes the moment the reply arrives and keeps counting down the 25 seconds. (The timer still pauses while a request is in flight, as today.)
- The panel says "The judge is resting." and offers two actions at once, "Try a different answer" (focuses and selects the field) and "Retry" (resends the same text at the same attempt number). Both are at least 44 pixels tall. The answer box stays editable and enabled the whole time. Typing a different answer and sending it, or pressing Enter, starts a fresh send at the same attempt number.
- A second outage reply keeps the same panel. The player is never left with a frozen timer or without an action.

Void:

- When the timer reaches zero, the controller asks `outageVoid` (last reply for this prompt was an outage reply and nothing counted came after it). If true it sends `VOID` and shows the voided panel instead of the Signal lost card. If false the existing timeout path runs unchanged.
- Voiding stores nothing: no `timedOut` result, no call to the timeout endpoint (so the Worker's prompt stays unlocked), no network change, no points, no streak change, and no mascot growth or hit. The mascot shows the `dim` mood.
- The voided panel reads, in the copy style: kicker "Prompt voided", text "The judge was down the whole time, so this one does not count.", and a single button "Try this prompt again". The button sends `REPLAY`: same prompt, a fresh 25 seconds, full attempts. Reloading the page on the voided panel resumes the same prompt with a fresh timer (state is unchanged, see P1-62).
- If the judge is back on the replay, the answer is scored as usual. If it is down again for the whole 25 seconds the prompt is voided again, with no limit and no penalty.
- A timeout after any counted `no_signal` (the judge answered "unclear"), or with nothing sent, is a normal timeout, as before.

Other holds:

- Network errors and rate limits behave as they do now (network keeps the timer running with Retry, rate limit waits its seconds), and the field is editable in both. A new test covers each.
- The text follows the copy style: sentence case, short and dry. The judge still says "no signal. try again" for an unsure answer, never an unfair zero.

Tests (Vitest, fake API, fake clock):

- An API that always answers `judge_unavailable`: 10 submits in a row (same and different text) never leave the controller without an action; the attempt number never advances; `attemptsLeft` never drops; the timer is running after every reply.
- With the same API the timer reaches zero and the controller ends in the voided state, not the timeout state. The timeout endpoint is never called, the saved state is byte-identical to the state before the prompt, and `REPLAY` starts the same prompt with 25 seconds and full attempts.
- Outage, then a counted `no_signal`, then the timer reaches zero: a timeout, not a void. Nothing sent: a timeout.
- Typing during the outage keeps the draft; sending a different answer sends that text.
- A late response from an abandoned send does not overwrite a newer one (generation check).
- `PlayView` shows both buttons on an outage, and the voided panel with its button; the field is not disabled.
- Existing session and play tests keep passing, with the old "Retry only, timer stopped" expectations updated where they now differ.

## Checks

- `cd app && npm run test -- web/src/game/session web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): start the Worker without the dev stub flag (P1-53 not active), type an unlisted answer on a phone-size browser, and confirm the box stays editable, the countdown keeps moving, both buttons show, and after the 25 seconds the voided panel appears and "Try this prompt again" gives a fresh prompt. Reload on the panel and see the same prompt.

## Out of scope

- The dev stub judge (P1-53) and any API change.
- The game-core machine and the sound default (P1-62), a stored count of voided prompts (a contract change the owner has not asked for).
- Layout of the dock and the result card (P1-56), sound (P1-58).
