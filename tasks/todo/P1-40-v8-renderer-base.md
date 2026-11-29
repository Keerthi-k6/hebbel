---
id: P1-40
title: v8 renderer base (deep-space world, network, mascot)
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-38]
turn_budget: 100
---

Agent: `builder-renderer`. From D-035, D-036, D-038, D-039. The three renderer tasks (P1-40, P1-41, P1-42) all edit the canvas package, so run them in that order, one at a time.

## Goal

Rebuild the `canvas` renderer package as the v8 scene without the answer animation: a full-bleed deep-space world that evolves with model size, the network drawn from game-core's visual state, and the pixel mascot with its expressions. It implements every `SceneRenderer` method except the new tunnel sequence, which P1-41 and P1-42 add.

## Read first

- `ops/decisions.md` (D-030, D-032b, D-035, D-036, D-038, D-039)
- `docs/demo/hebbel-v8-fly-through.html` (world: `drawWorld`, `drawStars`, `drawDust`, `drawEdges`, `drawNeuronGlows`; mascot: `mascotCells`, `mascotAnim`, `paintMascot`). Read the drawing code only. Do not copy its demo data.
- `docs/architecture/contracts/renderer.ts`, `app/packages/contracts/src/renderer.ts` (as changed by P1-38), `docs/architecture/adr/003-rendering-abstraction.md`
- `docs/10-locked-theme.md`
- `app/packages/renderers/canvas/src/` (the existing v7 port: layout, timeline, mascot) and `app/packages/renderers/conformance/src/`

## Allowed files

- `app/packages/renderers/canvas/**` (the circuit-board code, `src/background.ts` and its test, is deleted and replaced)
- `app/packages/renderers/conformance/**`

## Acceptance criteria

- The scene fills its host. The host is the full-viewport element, `resize(width, height, dpr)` sizes the canvases to it, and the device pixel ratio is capped by `devicePixelRatioCap` (2). There is no framed stage.
- Deep-space look only: a near-black blue-green void, a soft nebula glow, star dust at several depths, thin glowing filaments as soft links (no right angles) and soft glowing nodes in teal, cyan and green (D-035). No circuit board, chips, pads or traces anywhere. A test fails if the package source contains "circuit". The route and signal are the brightest things on screen, so keep the idle scene calm and low in contrast (D-038), with frontier connections dimmed to v7 brightness (D-039).
- World stage follows `MascotVisual.stage` (0 to 4, tiny to frontier): backdrop tint, dust density, nebula depth, how many nodes and filaments are alive, ambient glow motes and the mascot's size change per stage, with a visible, cross-faded change when the stage rises (D-036). The stage is read from the mascot visual, not computed from the demo's size thresholds. Showing a message when the world grows is the interface's job, not the renderer's.
- The network is drawn only from `NetworkVisualState` (topology, edge weights, neuron levels and tints, dead neurons, input tiers). Portrait grows top to bottom, landscape left to right. Never read the demo's own topology, planner, tier points, loss factors or round scripts.
- Clear zone for floating UI: the renderer reads optional CSS custom properties `--hb-inset-top` and `--hb-inset-bottom` (pixels) from the host and keeps the network and mascot clear of them, so a top status bar and a bottom dock never cover the picture at 390 by 844. This is a convention inside the package. It adds nothing to the contract.
- Mascot: five growth stages and the expressions listen, think, happy, smug, meh, dizzy, sad, dim, sleep and awake, each with its small animation (blink, wobble, droop, sway, sparkle), driven by `setMascot`. A dev-only function on the concrete renderer shows every expression for review.
- A finger drag turns the overview, and vertical page scroll over the picture still works (`touch-action: pan-y`).
- `setSpeed`, `setQuality` ("low" drops nebula, dust and glow cost), reduced motion, `snapshot()` (PNG of the current frame) and `dispose()` (stops the loop and releases listeners) work. `onFrameStats` reports fps and frame time about once a second.
- `mount` succeeds without WebGL. Nothing in this task needs WebGL; P1-41 adds the tunnel pass.
- The conformance kit still passes, and its fake host covers the new moods and the host insets.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): screenshots of every world stage and every mascot expression at 390 by 844 and at 1440 by 900, with a short note on frame rate on a phone (D-009, D-019).

## Out of scope

- The tunnel, the fly-through and the pull-out reveal (P1-41, P1-42).
- Any interface component, and wiring into the game (P1-14).
- Tunnel motion polish (D-039: waits until v1 runs locally).


## Owner feedback from a real phone (2026-11-30, D-040)

The owner played the demo on a vivo X300 Pro (tall, about 20:9 portrait, about 410 to 450 CSS px wide, device pixel ratio about 3). The network diagram looked small and did not fill the space, and the cards and info text looked small. Size everything from the visual viewport (width and height), use the full free area between the status bar and the bottom panels, scale nodes, lines and glow with it, use the full width for cards with at least 15 px body text, and check at 360x640, 390x844, 412x915 and 430x932 in portrait, with and without the keyboard.
