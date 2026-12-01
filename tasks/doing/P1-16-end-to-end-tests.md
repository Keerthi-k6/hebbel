---
id: P1-16
title: End-to-end tests
phase: 1
workstream: eval
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-14, P1-46, P1-48]
turn_budget: 60
---

Agent: `builder-eval`.

Changed for the v8 design (D-039): the Playwright setup and the mobile projects now come from P1-48, so this task only adds the full-round scenarios. The renderer-fallback scenario is now "WebGL disabled, the 2D tunnel plays", since there is no second renderer.

## Goal

Automate full-round tests with Playwright against the local app and API with the fixture judge, on a phone-sized touch screen and on a desktop.

## Read first

- `docs/architecture/02-test-plan.md` (integration and end-to-end row), `docs/architecture/adr/011-tooling-and-tests.md`
- `app/playwright.config.ts`, `app/e2e/smoke/` (from P1-48)
- `ops/decisions.md` (D-011, D-032b, D-039)

## Allowed files

- `app/e2e/**`
- `app/playwright.config.ts`
- `app/package.json` (scripts only)
- `app/web/src/styles/game.css` (the .hb-btn pointer-events rule only — one declaration, granted by the queue session under the D-063/D-066 standing permission: the new e2e checks found that .hb-dock sets pointer-events: none and only .hb-glass re-enables it, so the dock's bare buttons ("Try a different answer", "Retry") render but a tap or click passes through to the scene canvas — a real player-facing input bug on touch and mouse, verified with elementFromPoint; the fix is the one declaration that restores pointer events on .hb-btn)

## Acceptance criteria

- Browsers come from the install path settled in P1-48 (inside the repository). If that is not possible, stop and say so.
- Scenarios against `/`: a full round of seven prompts; a hallucination (the dead end, then the result card only after the pull-out); a `no_signal` retry (the exact text `no signal. try again`, no tunnel plays, the player retries and scores); a timeout (signal lost card, no tunnel); reload mid-round resumes at the next prompt; a challenge link shows the challenger's strip and compares at the end; WebGL disabled, so the 2D tunnel plays and the round completes; `judge_unavailable` offers the way forward the controller defines (skip or retry), using a fixture that forces the reason. If the fixture judge cannot force it without a change outside this task's files, skip that scenario and say so in the final message.
- The result card never appears before the pull-out reveal ends (checked through the hook log or the DOM order).
- Each scenario runs in the `mobile` project (390 by 844, touch) and in the `desktop` project (1440 by 900). Typing and tapping use touch input in the mobile project.
- On the mobile project the input and the Send button stay in view when the viewport height shrinks to 500 pixels, which stands in for an open on-screen keyboard.
- Basic accessibility smoke checks (labels, focus order, no text clipped) in the same run.
- Passes three times in a row locally.

## Checks

- `cd app && npm run test:e2e`

## Out of scope

- CI execution (local until Q1), the smoke setup (P1-48), performance numbers (P1-17).
