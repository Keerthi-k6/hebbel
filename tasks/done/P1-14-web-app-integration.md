---
id: P1-14
title: Web app integration (play island)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-03, P1-04, P1-08, P1-10, P1-21, P1-23, P1-25, P1-38, P1-42, P1-43, P1-44, P1-45]
turn_budget: 100
---

Agent: `builder-ui`.

## Reshaped for the v8 design (D-030 to D-039)

What changed from the first version of this task: the gate on D-019 is replaced by D-039 (the prototype is the base; the owner asked to play the whole flow on a phone). The owner has to close D-019 in `ops/decisions.md`, since the planner cannot edit that file. The renderer choice is gone (one canvas renderer with an internal 2D fallback, no `?renderer=` switch, no saved renderer setting). The API client, session id and dev proxy (D-029) moved to P1-43. The round logic moved to P1-44, the floating layout to P1-45, and share and challenge to P1-46. This task is now the wiring: one island that connects the controller, the renderer and the components. P1-39 (skipped prompts) is not in `depends_on`. If the owner approves `ops/reviews/contract-change-2.md`, the owner adds P1-39 to `depends_on` before this task starts; if not, this task uses the cheaper option in that file.

## Goal

A playable page at `/` on port 4321: the full-bleed scene behind floating interface panels, driven by the session controller and the canvas renderer, playing a whole day against the local API and the fixture judge (or Groq when a key is set).

## Read first

- `ops/decisions.md` (D-011, D-030, D-032b, D-036, D-038, D-039)
- `docs/architecture/00-overview.md` (what happens on one answer), `docs/architecture/adr/003-rendering-abstraction.md`, `docs/architecture/adr/008-player-state.md`
- `docs/10-locked-theme.md`
- `app/web/src/game/api/`, `app/web/src/game/session/`, `app/web/src/components/`, `app/packages/renderers/canvas/src/index.ts`

## Allowed files

- `app/web/src/play/**` (new: the island, the renderer host, hooks, frame budget)
- `app/web/src/pages/index.astro` (mount the island with `client:only="react"`; the SEO page content belongs to P1-19)
- `app/web/src/components/dev/build.test.ts` (one edit only, D-046: remove the markers `"renderer-canvas"`, `"CanvasRenderer"` and `"onRouteLaid"`, keep the gallery and preview markers, rename the test to "ships no gallery code")

## Acceptance criteria

- The island mounts a fixed full-viewport scene host behind the interface, imports the canvas renderer dynamically, and sets `height: 100dvh`, the viewport meta `interactive-widget=resizes-content` and `touch-action: pan-y` so a phone keyboard and scrolling behave.
- One round, driven only by the session controller's snapshots: intro, seven prompts with the 25 second timer from `timerSeconds`, judging, `no_signal`, scored, timeout and epoch end.
- Order for a scored answer (D-032b): `setNetwork(before)`, `playBatch(plan, hooks)`, and only after `onBackwardDone` `setNetwork(after)`, then the result card, then Continue. The result card is never shown before the pull-out reveal ends. A test with a fake renderer checks the order and that the "after" state is never passed early.
- Dead end means a scored `hall` result: the same path, with the renderer's dead-end version of the tunnel.
- `no_signal`: no tunnel, the field shakes, the message reads exactly `no signal. try again`, and the player retries until the timer ends.
- (D-011) When the server marks a `no_signal` as `judge_unavailable` or `budget_exhausted`, the player can skip that prompt with no training and no streak loss, instead of waiting for the timer to store a timeout and an unfair zero. A test covers both reasons, for whichever variant applies. If P1-39 has not merged, the player sees "The judge is resting. Try again in a minute" and can retry, as the controller does.
- Timeout: a dim signal-lost card with no tunnel and a sad mascot. This is the planner's default, pending the owner's answer (see the planning message).
- The mascot mood and the world stage follow the controller: listening during a prompt, the tier's mood after arrival, the stage from the saved totals.
- Fast mode, skip, reduce effects (`setQuality("low")`), wait for continue and reduced motion all work, and persist in player state. Sustained slow frames (the threshold lives in `app/web/src/play/frame-budget.ts`, an estimate until P1-17 tunes it) switch to low quality once and show a short notice.
- If the scene cannot start (2D canvas unavailable, or the import fails), the game still plays as text and cards, with the hooks treated as done at once, and says so in one quiet line. No crash, no blank page.
- API errors show the friendly messages from the client with Retry. `rate_limited` shows the wait.
- The renderer is told the interface heights through `--hb-inset-top` and `--hb-inset-bottom`.
- There is no renderer picker and no `?renderer=`.
- Reload mid-round resumes at the next unanswered prompt with no animation. The page is usable at 390 wide with no horizontal scroll and every control at least 44 pixels.
- Accepted answers are never sent to the browser, and the island logs no answer text.
- `npm run dev` from `app/` gives a full playable round locally against the local API and the fixture judge.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): a full round at 390 by 844 with touch emulation and at 1440 by 900, recorded in the audit entry.

## Out of scope

- Share and challenge (P1-46), end-to-end automation (P1-16), performance tuning (P1-17), the SEO page content (P1-19).
- Phone setup over Wi-Fi (P1-49).
- Further tunnel motion polish (D-039).
