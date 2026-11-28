---
id: P1-31
title: Gallery shows a running animation (Play batch fix)
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-28]
turn_budget: 40
---

From the first frontend review (D-027, `ops/frontend-review-1.md`). In a real browser, after "canvas is mounted", pressing Play batch three times (and waiting 7 seconds) left the "Hook calls" readout at "None yet", with no console error. Either the batch does not run, or the readout is not wired to the hooks.

## Goal

Find out which, and make Play batch visibly run one batch with the hook calls listed in order.

## Read first

- `ops/frontend-review-1.md`
- `app/web/src/components/dev/RendererGallery.tsx`, `fixtures.ts`, `variants.ts`
- `app/packages/renderers/canvas/` (`playBatch` and its hooks), `docs/architecture/contracts/renderer.ts`

## Allowed files

- `app/web/src/components/dev/**`

## Acceptance criteria

- (owner feedback) The gallery must show the animation without any clicking. The canvas renderer mounts automatically on page load, inside a framed stage (a bordered box with margins, as in `docs/demo/hebbel-v7-network.html`), and a demo batch loops by itself: route lights up, the signal travels, the backward pass runs, a short pause, then again. A Pause button stops the loop and Play batch runs one batch.
- A line under the stage says what is running (for example "batch 2 of 7: route, then signal, then backward"), and says so when reduced motion is on.
- Opening `/dev/renderers` and doing nothing shows the route, the travelling pulse and the answer label within a few seconds. Say in the final message that the owner and the assistant check this in a real browser.
- Write in the final message what the cause was: the gallery never called `playBatch`, the plan fixture was rejected or empty, the hooks were not passed in, or the renderer never fired them.
- After pressing Play batch, the readout lists `onRouteLaid`, `onSignalArrived` and `onBackwardDone` in that order, and says whether the order is right. The route is drawn before the signal, and the signal before the backward pass, never together.
- A component test with a fake renderer proves the readout fills in and flags a wrong order. A failure path is covered: a renderer that throws shows the error in the status line.
- If the cause is inside a renderer package, which is outside this task's files, do not change it: write a decision entry with the evidence and stop.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to a renderer package or the contracts.
