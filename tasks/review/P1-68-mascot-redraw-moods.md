---
id: P1-68
title: Mascot redrawn to the v8 sprite, all moods visibly different, no tunnel disc
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-55, P1-56, P1-58]
turn_budget: 100
---

From decisions D-059b (findings 3 and 5), D-060 (item 1) and D-061 (item 2). The visual check found the mascot about 26 px on a phone and 40 px on a laptop, reading as three green bars rather than a face, with a dark disc around it at tunnel arrival. The owner confirms the face does not look good, and that the mascot does not change expression between answers.

## Goal

The mascot matches the v8 sprite (head, two eyes, mouth, antenna), is at least 56 CSS px with a readable face at every stage, shows a visibly different expression per mood on the overview, in the tunnel and on the card, has no dark disc at tunnel arrival, and its voices follow the same moods per the v8 Kalimba design.

## Read first

- `ops/decisions.md` (D-059b, D-060, D-061), `ops/reviews/P1-56.visual.md`
- `docs/demo/hebbel-v8-fly-through.html` (the mascot sprite grid, the moods, the `sfx` voice design) and `docs/demo/hebbel-v7-network.html`
- `app/packages/renderers/canvas/src/mascot.ts`, `mascot.test.ts` (the current sprite and its grid tests)
- `app/packages/renderers/canvas/src/tunnel-look.ts`, `tunnel-look.test.ts`, `app/packages/renderers/canvas/src/tunnel/` (the arrival disc)
- `app/packages/renderers/canvas/src/layout.ts` (`mascotCellSize`, `MASCOT_BOOST_*`), `layout.test.ts`
- `app/web/src/components/Mascot.tsx`, `Mascot.test.tsx` (the card mascot)
- `app/web/src/play/director.ts`, `director.test.ts`, `app/web/src/play/audio-cues.ts`, `audio-cues.test.ts`, `app/web/src/audio/` (the mood voices)

## Allowed files

- `app/packages/renderers/canvas/src/mascot.ts`, `app/packages/renderers/canvas/src/mascot.test.ts`
- `app/packages/renderers/canvas/src/tunnel-look.ts`, `app/packages/renderers/canvas/src/tunnel-look.test.ts`
- `app/packages/renderers/canvas/src/tunnel/` (every file in it)
- `app/packages/renderers/canvas/src/layout.ts`, `app/packages/renderers/canvas/src/layout.test.ts` (the mascot cell size and boost constants only; the network fit is P1-70)
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/audio/` (every file, the mood voices)
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts`, `app/web/src/play/audio-cues.ts`, `app/web/src/play/audio-cues.test.ts`
- `app/web/src/components/ResultCard.tsx` (one edit only, D-062: pass `strong={!lost && tierId === "emergent"}` to the card Mascot, with a comment)

## Acceptance criteria

- Sprite: the mascot grid matches the v8 sprite's shape (head outline, two eyes, mouth, antenna) at every stage including the one-pixel start; a grid test asserts the feature cells exist at each stage. At least 56 CSS px on the overview and on the card at every tested size (a geometry test at the P1-56 size list, phone sizes first).
- Moods: one visibly different expression per mood, mapped as the v8 demo maps them (slop and baseline meh, fine-tuned happy, emergent excited, frontier smug, hallucination dizzy, signal lost sad or dim). A test renders each mood's sprite grid and compares them pairwise: every pair differs in more than a threshold of cells (name the threshold, estimate: at least 4 cells or 10 percent of lit cells, whichever is larger). The same moods show on the overview, in the tunnel and on the card (the card mascot reuses the same grids).
- Tunnel disc: at arrival there is no dark disc around the mascot. A tunnel-look test renders the arrival frame and asserts the pixels around the mascot match the tunnel background (no opaque disc), or asserts the disc-drawing code path is gone; name which in the test.
- Voices: each mood's voice follows the v8 Kalimba design (note choice and tempo per mood); a table test pins the mapping (mood to notes/tempo) against the v8 constants, and the owner's complaint ("they do not sound right") is addressed by matching the demo's design, not inventing new ones. With sound off or no audio, no behaviour changes.
- No regression: the mascot stays attached to the output layer (the P1-56 distance rule), the link lines still show, the stage-growth behaviour from P1-55 is unchanged.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components web/src/play web/src/audio`
- `cd app && npm run ci`

## Out of scope

- The network fit and stretch (P1-70), the shine pass (P1-71), the result sheet (P1-67), the dev stub matcher (P1-69).
