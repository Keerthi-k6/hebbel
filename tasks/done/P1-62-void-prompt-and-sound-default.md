---
id: P1-62
title: Game-core, void a prompt on a judge outage, and sound on by default
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-44]
turn_budget: 60
---

Agent: `builder-core`. From D-048 (Q4 and Q2). Q4: if the judge is down for the whole 25 seconds, the prompt is voided with no penalty and can be replayed. Q2: sound is on by default for new players, and a saved game keeps its saved value. This task is game-core only. The session controller and the panel that use it are P1-54, which depends on this task. No contract change: the planner checked, see "State shape".

## State shape (decision, no player-state contract change)

A voided prompt writes nothing. `today.results[position - 1]` stays `null` and `currentPosition` does not move, so a reload resumes the same prompt with a fresh timer and fresh attempts. That is why `RoundInProgressSchema` and every other frozen contract stay as they are, and no contract-change-5 is needed. A voided prompt can never become a hallucination in the history: `toRecord` still throws on an incomplete round, and the server never receives a timeout for it (the Worker already does not lock a prompt on an outage, D-043). If the owner later wants a voided count stored (for stats), that is a contract change and a separate decision.

## Goal

The round state machine can void the prompt on screen and replay it, with no change to the saved round, the network, the streak or the points. The settings default turns sound on.

## Read first

- `ops/decisions.md` (D-011 item 2, D-043, D-045, D-048)
- `app/packages/game-core/src/round/machine.ts` and its tests, `round.ts`, `timer.ts`
- `app/packages/game-core/src/state/player.ts` (`DEFAULT_SETTINGS`, `freshState`, `recordAnswer`, `toRecord`), `migrate.ts`, `store.ts`, `flow.test.ts`, `migrate.test.ts`, `player.test.ts`
- `app/web/src/game/session/controller.ts` (read only: how `TIMEOUT` is sent today)

## Allowed files

- `app/packages/game-core/src/round/**` (the machine, its exports and tests)
- `app/packages/game-core/src/state/player.ts`, `app/packages/game-core/src/state/player.test.ts`, `app/packages/game-core/src/state/flow.test.ts`, `app/packages/game-core/src/state/migrate.test.ts`, `app/packages/game-core/src/state/store.test.ts`
- `app/packages/game-core/src/index.ts`, `app/packages/game-core/src/index.test.ts` (exports only)
- Expectation lines only, in tests under `app/web/src/game/session/` and `app/web/src/play/` that assert the old default `sound: false` (no other edit there; P1-54 owns that code)

## Acceptance criteria

Void (machine):

- A new event `VOID` is legal in `prompt`, `submitting` and `no-signal`, and moves to a new state `voided`. It keeps `position` and sets `attemptsLeft` back to the maximum. A new event `REPLAY` is legal only in `voided` and moves to `prompt` at the same position, with the maximum attempts. `ROUND_STATES` lists `voided`.
- `VOID` and `REPLAY` are illegal everywhere else (`idle`, `animating`, `card`, `epoch-end`, `finished`), with the existing dev-throws and ignore-otherwise behaviour. A voided prompt can never reach `animating`, `card`, `epoch-end` or `finished` without a `REPLAY` and a real answer or timeout.
- A pure helper `outageVoid(input)` tells the controller whether the timer running out should void instead of time out: true only when the last reply for this prompt was an outage reply (`judge_unavailable` or `budget_exhausted`) and no reply after it was a counted `no_signal`, a score or a lock. It is false when nothing was sent at all (a plain timeout), false after any counted `no_signal` reply, and false after a scored reply. The inputs are plain data, so the helper has no clock and no network.
- Tests: the legal transitions; every illegal one (failure path); `REPLAY` resets attempts and keeps the position; a property-style test that any sequence of `VOID` and `REPLAY` never changes the position and never produces a result; `outageVoid` for each case in the list above, including outage then counted `no_signal` (timeout, not void), outage then outage (void), and no send (timeout).
- A state-layer test (`flow.test.ts` style): start a round, void prompt 3 and replay it, then answer all seven: the day record has no timed-out entry for prompt 3, the points and the network equal those of a round with no void, and the streak counts the day once. A round whose prompt 3 is voided and never replayed stays unfinished: `recordAnswer` for position 4 throws, and `toRecord` is never reached (no unfair zero). Saving and reloading the state at the void gives the same unfinished round at the same position.

Sound default (Q2):

- `DEFAULT_SETTINGS.sound` is `true`, so `freshState` and a corrupt-reset fresh state start with sound on. Sound still plays only after the first tap, which is the audio module's rule (P1-52), not a setting.
- Migration note, as a test and a comment: an existing saved state keeps its saved value. A stored state with `settings.sound: false` loads with `false`, and one with `true` loads with `true`. Only a state that is created new (no stored value) gets `true`. The owner's saved game has `false` and is switched on once in Controls.
- A stored state that lacks the `settings` object, if the loader accepts one, gets the defaults. If the loader rejects it as corrupt, nothing changes there.
- Existing tests that expect `sound: false` as the default are updated, and the final message lists every one that lives outside game-core.

No new dependency. `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/game-core`
- `cd app && npm run ci`

## Out of scope

- The session controller, the voided panel and the timer rules (P1-54).
- Any change to the contracts, to the API or to the Worker.
- The sound module and the Controls switch (P1-52, P1-58).
