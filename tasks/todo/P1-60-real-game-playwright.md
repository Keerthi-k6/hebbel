---
id: P1-60
title: Playwright checks on the real game (sizes, sheet, mascot, sound log, judge down)
phase: 1
workstream: eval
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-48, P1-53, P1-54, P1-55, P1-56, P1-58, P1-59, P1-62]
turn_budget: 80
---

Agent: `builder-eval`. Puts the owner's findings on the real game under a command, so they do not come back. It needs the Playwright setup from P1-48 (not merged yet), so it runs last. Lockfile: no new dependency here.

## Goal

A set of real-browser checks on `http://localhost:4321` (the real game, with the Worker and the dev stub judge) that fail on the problems the owner found: no sound events, a faceless or detached mascot, a result card that covers the network, a stretched or off-centre network, a console error, and a dead end when the judge is down.

## Read first

- `ops/decisions.md` (D-039, D-040)
- `app/playwright.config.ts` and `app/e2e/smoke/` (from P1-48), `docs/architecture/02-test-plan.md`
- The acceptance criteria of P1-53, P1-54, P1-55, P1-56 and P1-58 (the dev handles `window.__hebbelPlay` and `window.__hebbelAudio`, and the numbers below)

## Allowed files

- `app/e2e/play/**` (new)
- `app/playwright.config.ts` (only to add a `webServer` entry that starts the Worker with the dev stub next to the Astro server, and a project for the real game; the existing smoke projects stay as they are)

## Acceptance criteria

- Sizes: 360 by 640, 390 by 844, 412 by 915 and 450 by 980 (touch, mobile) and 1024 by 768, 1280 by 720, 1440 by 900, 1920 by 1080, 1920 by 600 and 2576 by 801 (desktop). At each, on the intro and on the first prompt: no horizontal scroll, no console error, no failed request (the favicon exception goes after P1-57), and the geometry from `window.__hebbelPlay.geometry()` meets the P1-56 rules: the network and mascot box inside the free area and centred within 3 percent, at least 70 percent of the free height where the design aspect allows, layer gap within the stretch limit, nodes and mascot above their minimum size, the mascot within 1.15 layer gaps of the output layer.
- Keyboard open: emulate it at 412 wide by about 520 high (the viewport resize, a stated stand-in for the real keyboard). The input row and Send are visible and the network is still inside the free area.
- Sheet: answer prompt 1 with a listed answer (for example Haskell). At every phone size the result sheet is at most 30 percent of the viewport height (36 percent at 640, estimates from P1-56), is full width, never covers the status bar, and the network is visible above it. Continue is at least 44 px tall and inside the viewport.
- Mascot: the geometry handle reports a mascot size of at least 40 px on a phone at the overview and the sheet, and a screenshot comparison on a small region around the mascot shows more than one colour of cells (a face, not a lone square). A stage 0 new player is the case under test.
- Sound: a fresh browser profile has Sound on by default (D-048) and before any tap `window.__hebbelAudio.log()` has no event with `played: true`. After the first tap and an answer to a prompt, the log shows the neuron notes (one per lit layer, P1-59), then the cue order whoosh, boing, chord and a mood voice. Switching Sound off with the speaker button stops further cues, and a saved state with sound off stays off. The checks use the event names and order; `played` is asserted only where the browser's audio context is running.
- Judge down: route `/api/v1/answer` to always return `no_signal` with `judge_unavailable`. After the answer the field stays editable, "Try a different answer" and "Retry" show at once, the countdown keeps moving, and 10 attempts in a row never leave the page without an action. When the page clock passes the 25 seconds the voided panel appears ("Prompt voided"), no timeout is sent, the status bar and the network are unchanged, and "Try this prompt again" gives the same prompt with a fresh timer. A reload on the panel shows the same prompt.
- Growth during the day: seed the saved state a few points below the stage 2 threshold (500 B), answer with a rare listed answer, and see the mascot grow once on that answer, before its card, and not again at the epoch end.
- Dev stub: with the stub on, an unlisted answer (`fortranish99`) gives a scored card with the dev-stub line and the word estimate, for all seven prompts in a full round.
- Each size and each test is independent, and the suite passes three times in a row. `test:e2e` stays out of `npm run ci` (local only until Q1 of the test plan).

## Checks

- `cd app && npm run test:e2e`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): open the report and look at the saved screenshots for each size.

## Out of scope

- Any change to app code. If a check finds a bug, report it in the final message and keep the check (mark it as a known failure only with the owner's go-ahead).
- Cross-browser runs (Chromium only), the full-round suite of P1-16, CI execution.
