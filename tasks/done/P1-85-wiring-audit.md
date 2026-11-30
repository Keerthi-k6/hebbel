---
id: P1-85
title: Wiring audit: the whole run from title to recap, every copy state reachable, no dead ends
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-73, P1-74, P1-76, P1-78, P1-79, P1-82, P1-83, P1-84]
turn_budget: 80
---

Agent: `builder-ui`. Schedule: tonight, wave D (last). From the owner's request that the frontend is fully wired end to end. This task adds tests only. Anything it finds broken is written up in its final message as a list of follow-up tasks; it does not fix product code (the allowed files below contain no product file).

## Goal

One test suite drives the real play view and the real session controller through the whole solo run, from the title screen to the recap, using the demo stand-in client (P1-84) and the fake renderer, and proves that every copy state in the v9 spec is reachable, that no screen is a dead end, and that the keyboard-open layout rules exist.

## Read first

- `docs/design/v9-spec.md` (section 7: screens and states; section 8: deviations), `ops/design-brief-v9.md` (the copy tables)
- `app/web/src/play/PlayView.tsx`, `PlayIsland.tsx`, `director.ts`, `PlayView.test.tsx`, `share.test.tsx`
- `app/web/src/game/session/controller.ts`, `controller.test.ts`, `types.ts`
- `app/web/src/game/api/static-demo.ts` (P1-84), `app/web/src/lab/fakeRenderer.ts`
- `app/web/src/components/TitleScreen.tsx` (P1-74), `Controls.tsx`, `Hud.tsx`, `ResultCard.tsx`, `components/game-css.test.ts`
- `app/packages/contracts/src/content.ts` (the tiers), `content/fixtures/` (the sample prompts)

## Allowed files

- new files: `app/web/src/play/wiring.test.tsx`, `app/web/src/play/wiring-helpers.ts` (the harness: stand-in client, fake renderer, fake clock, in-memory storage)
- new file: `app/web/src/play/wiring-copy.test.tsx` (the copy-state table)
- new file: `app/web/src/play/wiring-css.test.ts` (static CSS and layout rules)

## Acceptance criteria

- Full run: a test starts at the title screen, presses Begin training, passes the readying countdown, answers all seven fixture prompts through the stand-in (a mix of tiers, one timeout driven by the fake clock, one no-signal answer then a retry, one typo answer), advances with Next round, reaches See recap on the seventh, and lands on the recap with "Training complete", the score as "{score} / 700", the pixel charge, seven tiles in play order, Copy result and Challenge a friend. The score and charge shown equal the sum of `TIERS[*].points` over the seven results (computed in the test from the contracts, never typed).
- Same result watched or skipped: the run is repeated with Skip animation pressed on every batch and with Reduce effects on; the final score, tiles and recap copy are identical to the watched run.
- Copy states reachable: a table-driven test lists every brief string the live game is meant to show (HUD labels, readying, hint on round one only, field label and placeholder, Send, Checking answer…, Type an answer first., the connection-failure line, the locked "no signal. try again", Skip animation, the seven result lines, +{points} pts, Next round, See recap, recap strings, share text, challenge strings, personal best lines, Result copied. and the fallback line) and for each key drives the game to the state that shows it and asserts the exact text. A key with no reachable state fails the test by name. Deviations in spec section 8 are asserted as such: no "Train again", no "Restart run", no "Leave this run? Your current run will be lost." in live play.
- No dead ends: for every session phase (`loading`, `error`, `intro`, `prompt`, `judging`, `no_signal`, `scored` animating, `scored` card, `timeout`, `voided`, `epoch_end`) the test renders the view and asserts at least one enabled control or a documented automatic exit exists (Retry, Begin training, Send, Skip animation, Next round, See recap, Try this prompt again). A judge-down hold and a rate-limit hold each keep an editable field and a way forward. The menu opens from the title and from a live round, closes with Escape, and Back to title from a live round returns to a title that offers Resume.
- Title and board: the board element exists only on the title layer and is gone during a round and on the recap (the P1-74 rule re-asserted end to end).
- Challenge round trip: finishing a run builds a challenge link; opening it (hash set before mount) shows the recipient intro; finishing a second run shows one of the three comparison lines; a malformed hash shows the invalid-link line and a way back. No answer text appears in the link or the share text (scan against the seven answers typed).
- Privacy: no accepted answer from the fixture day appears in any request the stand-in receives or in the DOM before it is typed (the prompt, the hint, the examples).
- Keyboard-open layout (static): `wiring-css.test.ts` asserts the compact rules exist and apply to the dock, prompt card and HUD at the short-viewport media query (max-height 660 px, max-width 760 px as in the page), that the answer field and Send stay in the first screen area in the CSS (no fixed height above the keyboard), and that every button used in the run has a 44 px minimum target in the CSS. A real on-screen-keyboard check is a manual step for the owner's phone and needs a real browser; with Playwright approved (D-067b) it belongs to P1-60, not here.
- The suite runs without a network, a Worker or a browser, in under a stated time (estimate: 60 seconds), and fails if any step uses real timers for more than 50 ms. `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's phone: type into the answer field with the on-screen keyboard open at 360 and 412 wide and confirm the prompt, field and Send stay visible.

## Out of scope

- Fixing anything it finds (follow-up tasks), product files, the renderer, the Worker, the contracts, Playwright and its package, visual comparison with the design page (the corp session's check).
