# Side-by-side check: reference page and real game, same answer (Haskell), 412 wide, 1 December 2026

Reference: docs/demo/hebbel-terminal.html (Play demo, answer Haskell, Send). Real game: http://localhost:4321 after P1-99 to P1-104 (Begin training, answer Haskell). Screenshots: ops/screenshots/cmp-ref-a-3s.jpeg, cmp-ref-b-arrival.jpeg, cmp-real-a-3s.jpeg, cmp-real-b-arrival.jpeg. The frames are 3 s after Send (the flight) and the end state; I could not capture the middle of the arrival and the connect-back with this tool, and I cannot hear the sounds.

## What the reference shows

- Flight (3 s): a dense green phosphor lattice tunnel, glowing rails, scanlines over the screen, an answer tag (HASKELL) flying along the route, the mascot waiting as a small face at the far end of the tunnel.
- End state: a green phosphor network (lit route and nodes green), the mascot at the output at the top, a result card with the mascot at about 66 px with an open-mouth happy face, three text lines all visible (tier, answer, +45B weight loss, caption) and CONTINUE.

## What the real game shows

- Flight (3 s): a sparse cyan wireframe tunnel with a white pixel and a trail; no answer tag; no scanlines; no mascot visible at the far end of the tunnel.
- End state: the lit route and nodes are cyan, the mascot sits at the bottom, with its eyes shut (a sleepy line face) although the answer is emergent (should be excited); the result card mascot is about 190 px wide with thick shut-eye bars; the explanation line is cut in half at the card bottom edge (the clipping is still there).

## Differences, measurable

1. Palette: lit route, tunnel rails and lit nodes are green phosphor in the reference (the page tunnel colours), cyan in the real game.
2. Tunnel density: ring and rail count, glow strength and the scanline layer are much lower in the real game.
3. The answer tag that follows the signal is missing.
4. The mascot is not visible at the far end of the tunnel (the reference draws it, blinking, at the tunnel end).
5. The mascot at the result: shut eyes instead of the mood face (emergent excited, fine-tuned happy); the card mascot is 190 px instead of about 66 px.
6. The result card text is still clipped.
7. Not captured: the exact timing of the arrival burst and the connect-back; sounds (nobody can hear them in this check).
