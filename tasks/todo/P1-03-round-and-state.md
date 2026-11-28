---
id: P1-03
title: Round state machine, timer and persistence
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-02]
turn_budget: 80
---

## Goal

Build the round flow and player-state persistence in `app/packages/game-core/`.

## Read first

- `../contracts/player-state.ts`, `../contracts/api.ts`, `../adr/008-player-state.md`, `../../02-gameplay-and-scoring.md`, `../../10-locked-theme.md` (what happens after each answer)

## Allowed files

- `app/packages/game-core/src/round/**`, `app/packages/game-core/src/state/**`, their tests

## Acceptance criteria

- A state machine with explicit states (idle, prompt, submitting, no-signal, animating, card, epoch-end, finished) and events; illegal transitions throw in development.
- Timer logic independent of real time (injected clock): 25 seconds, timeout event, pause rules while animating and while a card is open.
- Up to 3 `no_signal` retries per prompt; a `locked` response restores the stored result.
- Storage behind an interface with a localStorage adapter and an in-memory adapter for tests. Key `hebbel.state`, versioned, with `migrate`, corrupt-state backup and fresh start.
- Saved after every answer; reload resumes at the right prompt.
- Streak across UTC days, including a missed day and a round finished after midnight inside the grace window.
- Stored size after 365 simulated days measured and recorded (target under 20 KB, estimate).

## Checks

- `cd app && npm run ci`

## Out of scope

- Network calls (the web app wires them), drawing.
