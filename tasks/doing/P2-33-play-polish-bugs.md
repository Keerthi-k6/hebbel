---
id: P2-33
title: The polish pass: B-14 to B-19 from the corp session's play (verdict clipping, mascot over Controls, sound button, recap copy, laptop home, Hall of Fame wording)
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-32]
turn_budget: 70
---

From the corp session's play of the local build at 390x844, 360x640 and 1280x800 (ops/bugs-2026-12-02.md, B-14 to B-19; screenshots in ops/screenshots/play-*.png). It runs right after P2-32 so the two never collide on the same recap and home files.

## Goal

The six polish bugs close: no clipped verdict text, no mascot over the Controls bar, no straddling sound button, clean recap spacing and copy, aligned laptop home with the pixel-style links, and true wording on the live Hall of Fame.

## Read first

- `ops/bugs-2026-12-02.md` (B-14 to B-19)
- `ops/screenshots/play-*.png` (the corp session's screenshots, untracked — look, do not commit)
- `app/web/src/styles/**` (the verdict card, the Controls bar, the recap card, the header)
- `app/web/src/components/**` (the result card, the sound button, the recap components, the Hall of Fame panel)
- `app/web/src/play/**` (as P2-32 leaves it)

## Allowed files

- `app/web/src/styles/**` and the style tests
- `app/web/src/components/**` and their tests (the result card, the sound button, the recap components, the Hall of Fame panel)
- `app/web/src/play/**` and its tests (only what the recap spacing needs)
- `app/web/src/copy-parity.test.ts` (the one stale deviation-reason line only, granted by the queue session under the D-063/D-066 standing permission: the B-19 rewording changed the Hall of Fame line the reason documents, so the comment now names the old wording; refresh the reason text to the new line — the test's match key is the brief's own string and is unaffected)

## Acceptance criteria

- B-14: the verdict line never clips — no ellipsis on "Valid. A very short meeting was he…" style lines; the card sizes to its text. A style/component test covers the no-clip rule.
- B-15: at 360x640 the mascot no longer sits on the Controls bar (it stays fully visible above it). A test covers the clearance at the smallest width.
- B-16: the sound button no longer straddles the Controls pill edge on any screen (home, play, recap; phone and laptop). A test covers the containment.
- B-17: the recap card's "Personal best set." no longer touches the "Your signal" box border (spacing fixed), and the "No picture this time." copy is reworded to something true and plain.
- B-18: on laptop the three home buttons align on one row with the note contained, and the header links take the pixel style (no default blue underline).
- B-19: the Hall of Fame's "Public rankings are unavailable in this preview." wording is corrected for the live site (the B-05 class: it is not a preview; say what is true — the rankings are not available yet).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- B-10 to B-13 (P2-32), the shareable pixel card (parked), the P2-18 id, any deploy.
