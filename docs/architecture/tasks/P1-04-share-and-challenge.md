---
id: P1-04
title: Share text and challenge link
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-02]
turn_budget: 40
---

## Goal

Generate the first-version share text and encode and decode the challenge link.

## Read first

- `../contracts/player-state.ts` (ChallengePayload), `../../10-locked-theme.md` (result cards and share card), `docs/demo/hebbel-v7-network.html` (`fillShare`)

## Allowed files

- `app/packages/game-core/src/share/**`, its tests

## Acceptance criteria

- Share text: `HEBBEL #<number>  <points>B  <seven glyphs>` then a mascot line, then an epoch and loss line. Never includes answers.
- Challenge link fragment `#c=` plus base64url JSON; decode validates with the contract schema and rejects tampered or oversized input.
- Round trip tests, including Unicode glyphs and a hallucination-only day.

## Checks

- `cd app && npm run ci`

## Out of scope

- The share image (renderer `snapshot()`), clipboard handling (web app).
