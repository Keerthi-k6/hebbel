---
id: P2-48
title: A calm empty state when no day is published for today
phase: 2
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 40
---

From the owner (relayed by the corp session, 2026-12-10). The live game currently shows "We couldn't find that one." and a Retry button that cannot work (the day endpoint returns 404 when no day is published for today). Frontend copy only.

## Goal

When there is no puzzle for today, the game says so calmly: no puzzle yet, when to come back (the reset is 00:00 UTC), no dead Retry loop — same look, honest words.

## Read first

- `app/web/src/game/session/**` and `app/web/src/play/**` (where the day-load failure lands and the "We couldn't find that one." copy with its Retry action live)
- `app/web/src/components/TitleScreen.tsx` (the home screen the empty state shows on)
- `ops/decisions.md` (D-019 — the frontend sign-off; note in the final message whether this copy change needs the owner's sign-off under it)
- `app/web/src/copy-parity.test.ts` (the copy parity test — new copy may need a deviation entry or the brief may already cover it)

## Allowed files

- `app/web/src/game/session/**` and its tests (the failure state routing)
- `app/web/src/play/**` and its tests (the empty-state screen)
- `app/web/src/components/TitleScreen.tsx`, `TitleScreen.test.tsx` (the home presentation)
- `app/web/src/copy-parity.test.ts` (a deviation entry with its reason, if the parity test needs it)

## Acceptance criteria

- The empty state: when the day endpoint 404s (no day published for today), the game shows a calm empty state — copy saying there is no puzzle yet today and when to come back (the reset is 00:00 UTC; phrase it plainly, for example "A new puzzle appears each day at 00:00 UTC."). No Retry button on this state (the retry cannot work); the rest of the home screen keeps its look.
- Copy style: sentence case; no spaces around dashes or slashes; dry, friendly; no blame ("We couldn't find that one." goes).
- The 404 is distinguished from a network failure: a network failure keeps its retry (that retry can work); only the no-day-today 404 gets the calm empty state. A test covers both paths.
- Tests: the 404 path shows the empty state with the new copy and no retry; the network-failure path keeps its retry; the copy pins.
- Note in the final message whether the D-019 sign-off applies (the recommendation: this is a small copy fix in the spirit of the shipped design, but the note goes to the owner either way).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- Any API change (the 404 shape stays), the content tools, the P2-18 id, any model calls, any deploy.
