---
id: P1-23
title: Player state fixes (sound default, per-version backup)
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-03]
turn_budget: 50
---

From decision D-011, items 1 and 3, found in the P1-03 review.

## Goal

Make the stored player state match the theme doc and keep a rollback from losing data.

## Read first

- `docs/09-theme-and-visuals.md` (the sound default, around lines 96 and 123)
- `docs/architecture/adr/008-player-state.md`
- `app/packages/game-core/src/state/player.ts`, `store.ts`, `migrate.ts`

## Allowed files

- `app/packages/game-core/src/state/player.ts`
- `app/packages/game-core/src/state/player.test.ts`
- `app/packages/game-core/src/state/store.ts`
- `app/packages/game-core/src/state/store.test.ts`
- `app/packages/game-core/src/state/storage.test.ts`

## Acceptance criteria

- A new player's `sound` setting defaults to `false`, as the theme doc says. A test covers it, and existing stored states that already have a value keep it.
- Stored state with a version newer than the app understands is backed up to a slot named for that version, so a different version never overwrites it, and the player gets the existing notice. Rolling the web app back and forth does not lose the newer data. A test covers a newer version being backed up, replaced, and then still readable from its own slot.
- The `hebbel.state.corrupt` slot still holds corrupt data, as before, and its behaviour does not change.
- Tests include a failure path for each change.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to the frozen contracts, the stored history encoding (D-010), or the web app.
