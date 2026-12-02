---
id: P1-44
title: Play session controller (round flow without UI)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-03, P1-04, P1-21, P1-23, P1-43]
turn_budget: 80
---

Agent: `builder-ui`. From D-011, D-032b and D-039.

## Goal

A framework-free controller in `app/web/src/game/session/` that runs one day's round from the API and game core, and tells the interface and the renderer what to show next. React and the renderer come later (P1-14). Keeping it free of both makes it testable without a browser.

## Read first

- `ops/decisions.md` (D-011, D-032b)
- `docs/architecture/00-overview.md` (what happens on one answer), `docs/architecture/adr/008-player-state.md`
- `app/packages/game-core/src/round/round.ts`, `machine.ts`, `timer.ts`, `app/packages/game-core/src/state/player.ts`, `store.ts`, `app/packages/game-core/src/network/plan.ts`, `state.ts`
- `app/web/src/game/api/` (from P1-43)

## Allowed files

- `app/web/src/game/session/**` (new)

## Acceptance criteria

- The controller exposes `subscribe` and `getSnapshot` (so React's `useSyncExternalStore` can use it later) and commands: `start`, `submit(text)`, `continue`, `skipAnimation`, `setSettings`.
- It loads and saves player state with game core (`loadState`, `saveState`, the local storage adapter, and `makeSessionId` from P1-43), shows load notices from `loadState`, fetches today's day, and uses `timerSeconds` from the response, not a constant.
- Snapshot phases: `loading`, `intro`, `prompt` (with the remaining time), `judging`, `no_signal` (with `attemptsLeft`), `scored`, `timeout`, `epoch_end`, `error`. Each carries what the UI needs and nothing else.
- Submit: trims and checks 1 to 60 characters before any call. A `scored` answer (and a `locked` one, which carries the earlier scored result) is recorded with `recordAnswer`, and the snapshot holds the `BatchPlan` from `planBatch`, the network visual state before and after the batch, and the card data. The controller never lets the UI see the "after" state before the renderer has finished: it hands over `before`, the plan and `after` as separate fields.
- A dead end is a scored `hall` result and nothing else.
- `no_signal` never produces a plan or a tunnel. The message text is exactly `no signal. try again`, with `attemptsLeft`. After the last attempt only the timer can end the prompt.
- When the reason is `judge_unavailable` or `budget_exhausted` the snapshot says the prompt can be skipped. If P1-39 has merged, `skip` uses `Round.skip` (no training, no streak loss). If it has not, the controller stops the timer, shows "The judge is resting. Try again in a minute" and offers Retry only, as `ops/reviews/contract-change-2.md` describes under the cheaper option. A test covers both reasons.
- Timeout: at zero the controller calls the timeout endpoint, records the timeout, and moves to a `timeout` phase (no plan, no tunnel). If the call fails the timeout is still recorded locally and the failure is shown quietly.
- `rate_limited` shows the wait and re-enables the field when it is over. A network error keeps the typed text, shows a Retry, and does not use up an attempt.
- Reload mid-round: the controller resumes at the next unanswered prompt with a full timer and shows the overview state with no animation. A test reloads after prompt 3.
- The epoch ends after the seventh prompt: `epoch_end` carries the summary for `playEpochEnd` and for the share card.
- Settings changes are saved to player state (fast mode, reduce effects, wait for continue, sound).
- Time comes from an injected clock, so tests use a fake. Every phase and every failure above has a test. No test or log prints answer text.

## Checks

- `cd app && npm run ci`

## Out of scope

- React, components, the renderer, share and challenge (P1-14, P1-46).
- Changing game core or the contracts.
