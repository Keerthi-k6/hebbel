---
id: P1-35
title: Commit the v8 prototype
phase: 1
workstream: phase-0
model: haiku
risk: low
autonomy: L2
depends_on: []
turn_budget: 15
---

Agent: `chore`. From D-039. Gate: do not start until the owner says the D-039 tweak round (mascot wobble, dimmed frontier connections, mobile testing) is finished. The file on disk at that moment is the version that gets committed.

## Goal

Track `docs/demo/hebbel-v8-fly-through.html` as the owner-approved visual base, and remove the temporary ignore rule that kept it out of `merge:dev` (D-033).

## Read first

- `ops/decisions.md` (D-033, D-039)
- `.gitignore` (the last three lines)

## Allowed files

- `docs/demo/hebbel-v8-fly-through.html`
- `.gitignore`

## Acceptance criteria

- The two comment lines and the `docs/demo/hebbel-v8-fly-through.html` line at the end of `.gitignore` are gone, and nothing else in `.gitignore` changes.
- `docs/demo/hebbel-v8-fly-through.html` is tracked (`git ls-files` lists it) and its content is unchanged from the working copy.
- No other file is touched. The file is not edited, reformatted or minified.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to the prototype itself. Further tunnel motion polish waits until v1 runs locally (D-039).
- Archiving older demos.
