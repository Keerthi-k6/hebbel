# Frontend review 1

Date: 29 November 2026. Done by the assistant in a real browser (Chrome, through the DevTools tools) against the dev server on port 4321, at 1440 by 900 and 390 by 844. The owner looks at the same pages. This is the evidence for decision D-019 (the owner marks the frontend right).

Screenshots are in `ops/screenshots/`: `gallery-1440x900.png` (the broken gallery before P1-28), `gallery-fixed-1440x900.png`, `home-1440x900.png`, `ui-1440x900-full.png` and `ui-390x844-full.jpeg`.

## What works

- `/` is still the Phase 0 placeholder (a heading, a sentence and a counter button). The React island hydrates with no console errors.
- `/dev/renderers` renders after P1-28, with a clean console. The canvas renderer mounts ("canvas is mounted") and draws a network of glowing nodes and links over a circuit-board background with the pixel mascot, at 120 frames a second on desktop.
- `/dev/ui` renders the whole interface with fake data at both widths, with no console errors and no horizontal scroll at 390: the status bar (model size, loss, epoch and batch), the prompt card with a running timer, the input and send button, the no-signal state, a scored result, signal lost, the share card, and every result card.

## Problems found (each is queued as a task, D-027)

1. **pixi and three cannot be picked in the gallery** (P1-30). Both packages have merged, but the gallery has `load: null` for them, so the buttons say "not built yet" and are disabled.
2. **Play batch shows no hook calls** (P1-31). After mounting canvas and pressing Play batch three times, then waiting 7 seconds, the "Hook calls" readout stayed at "None yet", with no console error. Either the batch does not run or the readout is not wired. This also means the route, signal and backward order has not been seen in a browser.
3. **HALLUCINATION overflows its card** (P1-32). At 1440 wide in the four-column result card grid, the word is wider than its card and spills over the next card. It fits at 390.

## Comparison with the v7 demo (the owner said the demo looks better)

Side by side in the same browser at 1440 by 900 (`ops/screenshots/v7-demo-1440x900.jpeg` against the gallery). The canvas renderer is meant to be a port of that demo (P1-11). What the demo has that the gallery does not show:

1. **An active run.** The demo shows the lit route (a cream line from the input square through the layers to the answer), a bright pulse travelling along it and the answer label ("PYTHON"). The gallery never shows this, because Play batch produces nothing (problem 2, P1-31). This is probably the biggest reason the gallery looks flat next to the demo.
2. **The status bar inside the stage.** Model size, the tier squares, epoch and batch, and loss sit over the scene in the demo. The gallery shows the network alone.
3. **A framed scene.** The demo keeps the network inside a bordered stage with margins. The gallery canvas fills the whole window, and the network ran off the left edge in one capture.
4. **Drag to turn.** The demo and v3 let you drag the picture to rotate it. The canvas renderer has no pointer handling at all.
5. **Depth.** In the demo the nodes vary in size and glow with depth and the layers are labelled (input, hidden). The canvas version looks flatter, with many lines of the same brightness. This is my reading of the screenshots, so treat it as less certain.

Not a defect: the starfield became a circuit board on purpose. The locked theme says the starfield in the demos is a placeholder and the setting is "inside a computer", and P1-11 asked for a subtle first pass. Whether the circuit board suits the network is a matter of taste.

## For the owner's eye (a judgement, not a bug I can call)

- The canvas network changes shape between captures. In one it had stretched past the left edge of the canvas. If the drift is the intended "breathing" or camera motion, fine. If not, say so and it becomes a task.
- On desktop, `/dev/ui` is a narrow centred column with the page heading at the far left and wide empty margins.
- The Astro dev toolbar shows at the bottom of every dev page and overlaps content in screenshots. It is part of the dev server only and is not in the product.

## Not checked

- The real game flow (P1-14 has not started), real prompts, sound, and the reduced-motion behaviour on the cards.
- How pixi and three look, and any performance on a phone. Both depend on P1-30.
- That the dev server refuses a secret file (a 403). The guard hook blocks a command that names a secret file, so it is still to be checked by hand.
