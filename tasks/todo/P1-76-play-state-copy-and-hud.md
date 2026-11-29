---
id: P1-76
title: Play-state copy and HUD: round, score, pixel charge
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-74]
turn_budget: 70
---

From decision D-065 (item 5: the play-state copy). Source: the solo-run table in `ops/design-brief-v9.md` and the play markup of `docs/demo/hebbel-v9-design.html` (`.hudTop`, `.promptCard`, `.inputBar`, `.dock`, `promptStep()`). The result card's own copy is P1-78's; the settings and confirmation copy is P1-77's.

## Goal

Every state the player sees during a solo run uses the brief's copy: the HUD shows round, score and pixel charge instead of model size and loss, the prompt and input use the brief's labels, and the round-to-round buttons read Next round and See recap. No contract changes.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style; the judge's "no signal. try again" rule)
- `ops/design-brief-v9.md` (the solo-run table, and the line "Pixel charge is the run score as a percentage of 700")
- `docs/demo/hebbel-v9-design.html` (the HUD boxes, the prompt card, the input bar, the dock)
- `app/web/src/play/PlayView.tsx` (`NOTICE_TEXT`, `INPUT_ERRORS`, the loading, intro, voided and epoch-end panels, `hudData`), `PlayView.test.tsx`
- `app/web/src/components/Hud.tsx`, `PromptCard.tsx`, `InputBar.tsx`, `components.test.tsx` (their tests)
- `app/web/src/play/director.ts` (which notes and holds exist), `app/web/src/play/saved.ts` (`sumPoints`)
- `app/web/src/styles/game.css`, `app/web/src/play/play.css` (the HUD and dock styles)

## Allowed files

- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/components/Hud.tsx`, `app/web/src/components/PromptCard.tsx`, `app/web/src/components/InputBar.tsx`
- `app/web/src/components/components.test.tsx` (tests for the three components above)
- `app/web/src/play/play.css`, `app/web/src/styles/game.css`

## Acceptance criteria

- HUD, pinned to the brief: the status bar reads "Round {round} / 7 · Score {score} · Pixel charge {charge}%" across its boxes — the round counter "Round {round} / 7", the score box labelled Score showing the run score, and the pixel box showing the run score as a percentage of 700 (the brief's rule), with the strip of seven squares kept. The model-size and loss boxes are gone from the HUD; the loss stays in the engine and the pull-out. A component test asserts the three labels and the percentage math (0, 355 and 700 give 0%, 51%, 100%). Failure path: the test fails on the old "Model"/"Loss" boxes.
- Round language: "Batch" becomes "Round" everywhere the player sees it (prompt kicker "Round {round} of 7", HUD counter, announcer labels). A test asserts no "Batch" string remains in the rendered play UI.
- Readying: between Begin training and the first prompt the readying state shows "Training starts in {seconds}" with a short visible countdown (estimate: 3 seconds or less), skipped immediately when Reduce effects is on. A test pins the exact string and the skip.
- Prompt and input: the prompt card keeps the prompt text; the first round shows the hint "Rarer answers light up more of the network." (first round only; a test asserts it is absent on later rounds). The field label reads "Your answer" and the placeholder "Type one answer…". The submit button reads "Send".
- States: while the answer is being scored the status shows "Checking answer…"; an empty send shows "Type an answer first."; a temporary connection failure shows "Couldn't check that answer. Try sending again." (the existing hold kinds keep their specific copy where they are more precise, e.g. the rate-limit wait). The unrecognised-answer state keeps the locked "no signal. try again" — the brief's "That answer isn't on this round's list. Try another." describes the demo's local list and does not replace it. The spelling-suggestion line ("Did you mean {suggestion}?") is dormant: the game offers no suggestion yet, so no new feature is built for it.
- Round-to-round: the flight control stays "Skip animation". The result card's continue action becomes "Next round", and "See recap" on the seventh — that label lives in `ResultCard.tsx`, so it is P1-78's criterion, listed there.
- Loading and boot: the loading panel copy becomes "Booting…" with the line "Please provide one (1) thought." as the boot flavour, keeping the error and retry behaviour. A test asserts both strings and the retry path.
- Layout: the reworked HUD fits at 360, 412 and 1440 wide with 44 px targets and no overlap with the prompt card (the existing CSS test patterns). `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play web/src/components`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the result card copy and points (P1-78), the settings and confirmations (P1-77), the recap (P1-79), the mascot (P1-73), sound (P1-82).
