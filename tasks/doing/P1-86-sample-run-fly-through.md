---
id: P1-86
title: Watch the fly-through: a sample run with no score entry
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L0
depends_on: [P1-74, P1-79, P1-83, P1-85]
turn_budget: 70
---

Agent: `builder-ui`. Schedule: later. Autonomy is L0 until the owner answers D-067 ("Watch the fly-through" in Phase A: in, later or drop); the builder proposes and stops. From the brief ("Put Watch the fly-through in How to play as a sample run with no score entry") and the page's `#btnWatch`, `mode === "watch"`.

## Goal

A "Watch the fly-through" action plays seven scripted batches (the brief's sample answers and tiers) through the real renderer and the real result cards, with no controller, no storage, no API call, no points, no streak and no Hall of Fame entry, then returns to the title. The player's own network is restored afterwards.

## Read first

- `ops/decisions.md` (D-065, D-067), `ops/design-brief-v9.md` (How to play, the first playable set, Settings and help: Sample run)
- `docs/demo/hebbel-v9-design.html` (`start("watch")`, the sample recap, `mode`)
- `app/packages/game-core/src/network/plan.ts` (`planBatch`), `app/web/src/play/director.ts`, `scene.ts`, `app/web/src/lab/fixtures.ts` (read only: the lab is dev-only and must not be imported by production code; copy the shape)
- `app/web/src/components/TitleScreen.tsx`, `ResultCard.tsx`

## Allowed files

- new files: `app/web/src/play/sample-run.ts`, `app/web/src/play/sample-run.test.ts`, `app/web/src/play/SampleRun.tsx`, `app/web/src/play/SampleRun.test.tsx`
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx` (the action only)
- `app/web/src/layouts/demo-build.test.ts`, `app/web/src/layouts/seo-build.test.ts` (allowlist entries only, granted by the queue session under the D-063/D-066 standing permission: the sample run's public example answers — Elm, Qdrant, GPQA, Cerebras, Qwen, Zed, Triton and their seven prompts — trip the demo-marker and seo build guards exactly as the guide panel's Pinecone/Qdrant did under D-071; the entries carry the D-067 reason and the same shape as the D-071 allowlist)

## Acceptance criteria

- Production code only: nothing imports from `app/web/src/lab/`; the production build test passes.
- The sample uses `planBatch` from game-core on a fixture network, tiers from the brief's example set (Elm, Qdrant, GPQA, Cerebras, Qwen, Zed, Triton as sample answers shown only in this mode), and the renderer's `setNetwork` and `playBatch`; a test with the fake renderer asserts seven batches play in order and the hook order is the usual one.
- No score entry: a test asserts no `localStorage` write, no controller call, no `fetch`, and that the Hall of Fame personal best is unchanged after a sample run.
- Restores state: the real network and mascot are set back afterwards (a test compares `setNetwork` and `setMascot` calls). Skip animation and Reduce effects work. Copy: "Watch the fly-through", "See how a quiet board learns to light up.", "Back to title" exactly as in the brief. `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play web/src/components`
- `cd app && npm run ci`

## Out of scope

- The controller, storage, the contracts, the How to play page link (P1-75 owns the page), Playwright, the Training Party.
