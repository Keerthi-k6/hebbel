---
id: P1-56
title: Layout fixes (bottom sheet, network fit with demo proportions, full-width panels)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-45, P1-47, P1-55]
turn_budget: 100
---

Agent: `builder-ui`. From the owner's findings on the real game (screenshots `ops/screenshots/game-play1-412x915.jpeg` to `game-play4-result-412x915.jpeg`, `game-play6-laptop-1440x900.jpeg`, and the owner's own capture at about 2576 by 801), D-039, D-040 and the P1-45 owner note. Runs after P1-54 (play files) and P1-55 (renderer), because it edits the same files.

## What the assistant found

- Result card: it sits in `.hb-center`, a centred panel about 52 percent of the screen height that hides the network, and the layout does not measure it, so `--hb-inset-bottom` ignores it and the renderer cannot make room.
- Portrait: the network is width-bound and leaves a large empty band below. `computeFrame` in `renderers/canvas/src/layout.ts` fits the box over the whole drag range (`MAX_YAW` 0.78), which shrinks it, and the idle sway adds more. The mascot sits one layer gap past the output layer.
- Laptop and ultrawide: the along-axis length is set from the free width (`along: (portrait ? fh : fw) / U_SPAN`), so on a wide window the layers are about 450 px apart and the network is a long flat band hugging the left, with tiny faint nodes and the mascot far at the right, not like the v7 and v8 overview. The status bar and dock panels use `min(920px, 100%)` and `min(520px, 100%)` centred columns where v8 spans the full width.

## Goal

The network keeps the demo's proportions and fills the free area like v7 and v8, on every phone and desktop size, with bold glowing nodes. The mascot is attached at the output. The result card is a compact bottom sheet over the full-bleed network. The status bar and panels span the full width.

## Read first

- `ops/decisions.md` (D-036, D-037, D-039, D-040)
- `docs/demo/hebbel-v8-fly-through.html` (the overview layout: `SIZES`, `LAYER_U`, `LAYER_R`, `MASCOT_U`, the CSS for `.hudTop`, `.dock`, `.reveal`) and `docs/demo/hebbel-v7-network.html` (edge alpha and width, node glow, node size)
- `app/packages/renderers/canvas/src/layout.ts`, `layout.test.ts`, `renderer.ts` (`refit`, `readInsets`, `pollInsets`, `updateView`, `draw`)
- `app/web/src/components/FloatingLayout.tsx`, `layout.ts`, `ResultCard.tsx`, `Hud.tsx`, `InputBar.tsx`, `PromptCard.tsx`, `app/web/src/styles/game.css`, `app/web/src/play/play.css`, `PlayView.tsx`, `PlayIsland.tsx`, `scene.ts`
- `docs/10-locked-theme.md` (platform rules)

## Allowed files

- `app/packages/renderers/canvas/src/layout.ts`, `app/packages/renderers/canvas/src/layout.test.ts`, `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`, `app/packages/renderers/canvas/src/world.ts`, `app/packages/renderers/canvas/src/tiers.ts` (nodes, lines, glow and fit only; mascot faces and links are P1-55)
- `app/web/src/components/FloatingLayout.tsx`, `app/web/src/components/layout.ts`, `app/web/src/components/ResultCard.tsx`, `app/web/src/components/Hud.tsx`, `app/web/src/components/InputBar.tsx`, `app/web/src/components/PromptCard.tsx`, `app/web/src/components/components.test.tsx`, `app/web/src/components/FloatingLayout.test.tsx`, `app/web/src/components/layout.test.ts`, `app/web/src/components/game-css.test.ts`
- `app/web/src/styles/game.css`
- `app/web/src/play/play.css`, `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`, `app/web/src/play/PlayIsland.tsx`, `app/web/src/play/scene.ts`
- `app/web/src/lab/build.test.ts` (one edit only, D-058: add `"__hebbelPlay"` to `LAB_MARKERS`)

## Acceptance criteria

Network fit (the rule, in the owner's words: keep the demo's proportions, never stretch to the window):

- The network and its mascot have a fixed design aspect taken from v8 (about 1.2 wide to 1 tall in landscape, the same box turned in portrait). It is scaled uniformly to fit the free area (between the status bar and the bottom panels, including the sheet when it is open) and centred in it. Extra width on a wide window is left as space. A small stretch along the growth axis is allowed to use a tall phone: at most 1.35 times the design spacing in portrait and 1.15 times in landscape (estimates, named constants). The layer gap is never more than that.
- Fit at rest plus the idle sway only (lower the idle sway to about 0.12 rad, estimate), not over the full drag range. A finger drag may move nodes off the free area while it is held, and they ease back. The old fit over `MAX_YAW` is removed.
- Nodes keep a minimum on-screen size (about 3.5 px radius for a hidden-layer node, about 5 px for an input node, estimates), also at 2576 by 801 and 1920 by 600. Lines and glow scale with the picture. Edge and node brightness are brought to the v7 level: read the v7 alpha, width and glow constants and match them within about 10 percent (a test asserts the constants). Learned routes read in their tier colour at rest, and the input neurons show their tier glyph on the left once answered (the gold route lines of the demo).
- The mascot sits attached to the output layer: its distance to the nearest output neuron is at most 1.15 times the layer gap, at every size (v8 uses the same proportion). The link lines come from P1-55 and must show.
- A change of insets (the dock grows, the sheet opens, the keyboard opens) refits with an ease of about 250 ms instead of jumping on the 500 ms poll. A test covers the easing function.

Geometry checks (Vitest, using the renderer's test aids `getNeuronAt`, `getMascotAt`, `getLayoutInfo` with insets from realistic dock heights, about 230 px for the prompt phase and about 100 px for the intro, estimates). At each of 360 by 640, 390 by 844, 412 by 915, 450 by 980, 1024 by 768, 1280 by 720, 1440 by 900, 1920 by 1080, 1920 by 600 and 2576 by 801:

- The bounding box of all neurons and the mascot is inside the free area and centred in it within 3 percent of the free width and height.
- It covers at least 70 percent of the free height where the design aspect allows (every size above except where the width is the limit, where it covers at least 90 percent of the free width). On 1440 by 900, 1920 by 600 and 2576 by 801 the height coverage is at least 70 percent.
- The layer gap is at most the stretch limit times the design gap, so 2576 by 801 is not a band, and the mascot-to-output distance rule holds.
- Node radius and mascot cell are at least the minimums above.
- With the keyboard open (visual viewport 412 by about 520) the dock holds only the input row and the network is still inside the free area and at least 40 percent of the height.

Result card as a bottom sheet:

- The card lives in the dock, so it is counted in `--hb-inset-bottom`, and the network refits above it (the network stays visible, full-bleed behind the sheet). It is full width minus the safe-area padding, with `env(safe-area-inset-bottom)`.
- Height at most about 30 percent of the visible viewport at heights of 800 and more, and at most about 36 percent at 640 (estimate), checked by CSS assertions in `game-css.test.ts` style (`max-height` in `dvh`) and by a rendered-height test in the component test where the environment allows. To fit, the mascot sits at the left of a row with the tier and answer, points, weight and loss share one row, the dry line is one line, the explanation is clamped to two lines with the rarity under it, and Continue stays at least 44 px tall and always visible. Nothing is clipped, and the card never covers the status bar.
- One short slide-up (about 250 ms, estimate), no sway, wobble or repeat. Reduce effects and `prefers-reduced-motion` remove the slide.
- Hallucination keeps its dashed glitch look and signal lost its dotted dim look inside the sheet.

Full-width panels (like v8): the status bar and the dock panels span the viewport width minus the safe-area padding at every size (no centred column of 920 or 520 px). Long text lines inside panels stay readable (inner text may keep a sensible measure). The scene host and the hero use the same height variable, so the keyboard does not make them disagree (`.hb-scene` uses `100dvh`, `.hb-hero` uses `--hb-vh`).

Other:

- Dev only: `PlayIsland` exposes `window.__hebbelPlay` with `geometry()` (the numbers the checks above use: free area, bounding box, node radius, mascot position, sheet height) so Playwright (P1-60) can assert them in a real browser. It is absent from the production build, with a build test, like the lab handle in P1-47.
- No new dependency, no contract change, `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): screenshots of the intro, the prompt, the tunnel, a result sheet and the keyboard-open state at 360 by 640, 390 by 844, 412 by 915 and 450 by 980, and of the overview at 1440 by 900, 1920 by 1080 and 2576 by 801. The network must look like the v7 and v8 demos, not a band, and the sheet must never hide it.

## Out of scope

- Faces, moods and the mascot link lines (P1-55), sound (P1-58), the judge-down panel (P1-54), the share view (P1-46).
- The page below the first screen (P1-19), changes to the frozen contracts.
