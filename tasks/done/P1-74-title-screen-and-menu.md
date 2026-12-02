---
id: P1-74
title: Title screen with circuit board, wordmark and menu dialog
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-76]
turn_budget: 80
---

From decision D-065 (items 2, 3, 5 and 6). Source: the title-screen section of `docs/demo/hebbel-v9-design.html` (`.title-board`, `.board-art`, `.playIntro`, `.wordmark`, `.pixel-station`, `.title-pulse`, the `#mainMenu` dialog, `titleScreen()` and `beginFromTitle()`) and the title-screen table in `ops/design-brief-v9.md`.

Agent: `builder-ui`. Schedule: tonight, wave 3 (after P1-76, which the queue started first: both edit `PlayView.tsx` and the play styles). The full title spec is `docs/design/v9-spec.md` sections 1 to 3: tokens, desktop and phone layout numbers, the pulse and the 420 ms start transition into the existing network, the two board PNGs (230 by 128 and 90 by 142, a test decodes the headers). Reference the board images and every public asset through `import.meta.env.BASE_URL` so the static demo under `/fly-through-demo/` (P1-84) loads them. Training Party is an unavailable entry only: no lobby, no mock room code.

## Goal

Before a run starts, the game shows the v9 title screen: the HEBBEL wordmark in the existing monospace, the headline and body copy from the brief, Begin training and a Training Party entry that renders as unavailable, the mascot on its terminal pad, the pixel circuit board background on this screen only, and a menu dialog reachable from the title and during play. No contract changes.

## Read first

- `ops/decisions.md` (D-065, and D-035 for the background rule it supersedes on this screen), `docs/10-locked-theme.md` (platform rules)
- `docs/demo/hebbel-v9-design.html` (the title-screen markup and styles named above, plus the `@media` blocks at 680 and below)
- `ops/design-brief-v9.md` (the title-screen table; item 2: monospace everywhere; item 6: Training Party renders as unavailable)
- `app/web/src/play/PlayView.tsx` (the `intro` phase panel this replaces), `PlayView.test.tsx`
- `app/web/src/play/PlayIsland.tsx` (mount and start flow), `app/web/src/game/session/types.ts` (the snapshot phases)
- `app/web/src/components/Mascot.tsx` (read only: import for the title mascot), `app/web/src/play/play.css`, `app/web/src/styles/game.css`, `app/web/src/styles/theme.css`
- `app/web/src/pages/index.astro`, `app/web/src/pages/how-to-play.astro` (the link targets)

## Allowed files

- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- new files: `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx` (the title screen and the menu dialog)
- new files: `app/web/src/play/title.css`, `app/web/public/title-board.png`, `app/web/public/title-board-mobile.png` (the two base64 PNGs from the design page's `.board-art` rules, extracted as is)
- `app/web/src/components/index.ts` (export lines only)
- `app/web/src/play/share.test.tsx` (two one-line updates only, under the D-063/D-066 standing permission: lines 475 and 489, expect(out).toContain("Start") becomes expect(out).toContain("Begin training"))
- `app/web/src/play/play.css`, `app/web/src/styles/game.css`, `app/web/src/styles/theme.css`

## Acceptance criteria

- Title copy, pinned to the brief: wordmark "HEBBEL" as text in the system monospace (never an image, never a pixel wordmark); headline "Think of a better answer."; body "Name a vector database. The obvious one works. The one you almost forgot might light up half the network."; primary button "Begin training"; the line "7 prompts / 25 seconds each" (no spaces around the slash); small links "How to play" and "Hall of Fame". A component test asserts each exact string. When the stored run is unfinished, the primary action reads "Resume" and resumes it.
- Training Party renders as unavailable (D-065 item 6): the entry is visible but marked unavailable with a short note; it opens no room, no code, no lobby. A test asserts no room-code or lobby markup exists.
- Circuit board on the title only (D-065 item 3): the board art and its scanline overlay sit on the title layer; during play the deep-space network stays and no board element renders. A test asserts the board class is on the title layer only, and its failure path fails if the board is mounted during the prompt phase.
- Title mascot: the mascot renders on its pad at the player's current stage with the awake face and a slow blink (no blink when Reduce effects is on), at least 56 CSS px (P1-73's grids). A component test asserts the stage and the size floor.
- Menu dialog: items in order — Resume (only when a run is active), Begin training, Training Party (unavailable), How to play, Hall of Fame, Settings, FAQ, Back to title — plus the note "The round clock keeps running while the menu is open." while a round is live. It is a proper dialog with focus management and Escape to close, reachable from the title and during play. A test asserts the item order, that Resume is absent without an active run, and the exact clock note.
- Flow: Begin training starts the round through the existing actions; Back to title during a run is blocked by the leave confirmation (its copy is P1-77's; until then the existing behaviour stands and this task wires only the hook). The challenge intro keeps rendering on the title screen; its copy is P1-79's.
- Phones: at 360 and 412 wide the wordmark, headline, body and both actions sit in the first view above the mascot, with 44 px targets and no horizontal scroll (component and CSS tests). The wordmark and every numeral on this screen use the existing monospace (D-065 item 2).
- `npm run ci` passes, including the production build test (the board PNGs ship as static assets).

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the mascot sprites (P1-73), the play-state and readying copy (P1-76), the settings and confirmation copy (P1-77), the recap and challenge copy (P1-79), the landing sections (P1-80), sound (P1-82).
