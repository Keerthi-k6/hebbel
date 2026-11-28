---
id: P0-01
title: Owner decisions for Phase 0
phase: 0
workstream: phase-0
model: none (owner)
risk: high
autonomy: L0
depends_on: []
turn_budget: 0
---

Status: done on 28 November 2026. Q1 to Q3 and Q11 to Q14 answered; see `../05-questions-for-owner.md`.

## Goal

The owner answers Q1, Q2 and Q3 in `../05-questions-for-owner.md`, and ideally Q4 to Q10 too.

## Read first

- `../05-questions-for-owner.md`
- `../adr/001-everything-in-game-folder.md`, `../adr/010-phase-0-workflow.md`

## Allowed files

- `docs/architecture/05-questions-for-owner.md` (record the answers and the date)

## Acceptance criteria

- Q1, Q2 and Q3 have recorded answers.
- If Q1 is yes, a separate owner-run step re-roots the repository. Agents do not do this, because it changes things outside `game/`.

## Checks

- None.

## Out of scope

- Any change outside `game/`.
