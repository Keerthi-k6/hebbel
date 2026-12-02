# Locked theme: a network that trains on your answers

Status: locked on 28 November 2026. The base idea is fixed. Titles, art direction and animation details are open and will be reworked in later iterations (see "Open for iteration").

Revised after the v8 prototype (decisions D-030 to D-039): the setting is deep space, not a circuit board; one answer plays as a fly-through in a fixed order; the whole page is the scene; the v8 prototype is the visual base. Libraries are settled: plain canvas with one WebGL tunnel pass.

Where this file disagrees with `09-theme-and-visuals.md`, this file wins.

## The idea in one paragraph

The player is training a small neural network. Each of the seven daily prompts is one training batch. The player's answer is sent into the network, its route lights up through the layers, and a signal travels along it into a pixel mascot. The lesson then flows backward and the connections it used get stronger. The rarer the answer, the heavier the weight and the more the network learns. A hallucination is a dead neuron: the signal dies and the weights on that route decay. One day is one epoch, and the network and the mascot keep what they learned from day to day.

## Why this theme

- No other game in the genre looks like this. The ocean, space and map themes are taken (Krillion, space-themed clones, Farflung). Three world-with-a-character prototypes (v5a, v5b, v5c) were built and rejected for feeling like those games.
- The picture is the mechanic. Rarity is weight, and weight is thickness and brightness of a connection, so a stranger can read the result without a legend.
- The AI audience gets a joke they understand (slop, hallucination, emergent, frontier), and every card quietly teaches a term (weight, loss, epoch).
- It fits the name: Hebb's idea that connections used together get stronger.

## How the game maps onto the network

| Game element | Network element |
|---|---|
| Seven prompts | Seven training batches, one input neuron per prompt |
| The player's answer | A signal sent in at that prompt's input neuron |
| Rarity tier | The weight of the route: slop 0.05, baseline 0.20, fine-tuned 0.45, emergent 0.70, frontier 1.00 |
| Hallucination | A dead neuron: the signal dies, the weights on the route decay, loss goes up |
| Model size (B) | The parameter meter. One point is one billion parameters, as before. It drives the mascot's stage |
| Loss | Training loss. Each answer multiplies it by a factor (hallucination 1.12, slop 0.98, baseline 0.92, fine-tuned 0.82, emergent 0.72, frontier 0.60). It starts at 2.31 in the demo |
| One round | One epoch |
| Day after day | More epochs on the same network, which keeps its learned weights |
| The pixel mascot | The character at the output of the network. It grows, evolves and reacts |

All weights, factors and loss values are working numbers for the demo, to be tuned with real data.

## What happens after each answer

1. The player types an answer and sends it. Unrecognised input shows "no signal. try again" above the input, shakes the field and allows a retry until the timer ends. No tunnel plays for it.
2. Into the tunnel (D-032b). The view goes straight inside the input neuron, looking down a dark tunnel. There is no overview and no lit route beforehand. The tunnel is a polar warp-speed tunnel (D-034): bold wedges fanning out from a bright vanishing point, wall panels stretched into speed streaks, and a small traveller at the centre as the destination.
3. The route lights up ahead of the camera, layer by layer. Rarer answers light wider, brighter routes, with a faster rush and bigger flares.
4. Only after the route is lit do the signal and the camera rush down it. A tag with the answer rides along.
5. Arrive: the view reaches the pixel mascot and feeds it. The mascot reacts to the tier.
6. Pull-out: only now does the view pull out to the whole network, and the new connection is revealed. It draws itself in, thicker and brighter, with the backward wave running along it, and it keeps that look for good. Before this moment the overview does not show the new connection. Loss ticks down.
7. A result card appears: the mascot with a mood, the tier name, the answer in quotes, the points, the weight, the loss change, a dry one-liner, the estimated rarity and a Continue button.
8. Hallucination: it starts the same way, but the tunnel ends in a dead neuron. The signal breaks apart, the camera stalls and the mascot is dizzy (D-038). The pull-out shows the weakened connection: the weights on the route decay and the loss goes up. The card is dashed, glitching, with the answer struck through.
9. Timer runs out with no answer: a dim "Signal lost" card and a sad mascot. No tunnel plays (the planner's default, pending the owner's confirmation).

Rule that applies to every animation: the route is made first, then the signal moves. Never both at once. In the tunnel this means the lit route comes first, inside the tunnel, and only then the rush.

## The pixel mascot

- It is the player's character and lives at the output of the network.
- It has growth stages driven by total model size: init, tiny, small, large, frontier. It evolves at thresholds and keeps its form between days.
- It shows faces that follow the game (D-038): idle, listening (while the player types), thinking (in the tunnel), happy, smug (frontier), meh (slop and baseline), dizzy (hallucination), sad (signal lost), plus sleeping and a dimmed state. Each has a small animation: blink, wobble, droop, sway, sparkle. A clearer growth animation is still open.
- The signal arriving in the mascot is the feeding moment, and the tunnel exists to build up to it.

## Result cards and share card

- Tier names and dry one-liners are in the demo files. Copy is sentence case, with the retro look done in CSS.
- The share card is the first version: a strip of seven squares with a tier glyph on each, plus text such as `HEBBEL #1  310B  ■ ▨ × ◆ □ ◆ ✚`, a mascot line, an epoch and loss line, and a snapshot picture of the network. It never shows the answers.
- The seven tier glyphs: × hallucination, ■ slop, □ baseline, ▨ fine-tuned, ◆ emergent, ✚ frontier. Tier colours: red, brown, green, blue, purple, gold on the strip. A heat-ramp alternative and bar formats were tried in `hebbel-v2-shapes-and-mascot.html` and set aside.

## Platform rules

- Mobile first. It must work at 390 by 844 and at desktop sizes, with touch targets of at least 44 pixels and vertical page scroll working over the picture. The game is mostly played on phones (D-039).
- Full-bleed (D-036). One fixed full-viewport scene sits behind everything: the overview, the star and nebula backdrop, the warp tunnel and the pull-out all fill the screen, with no bordered stage. The interface floats over it as compact, translucent glass panels: the status bar docks to the top and the prompt and input dock to the bottom on a phone, result cards are opaque or frosted so the network never shows through text, and the middle of the screen stays free for the scene. The deep-space backdrop continues behind the sections below the first screen.
- The world evolves with the model size in five stages, tiny to frontier (D-036): backdrop tint, dust density, nebula depth, how many nodes and filaments are alive, ambient glow motes, and the mascot growing, with a visible change when a threshold is crossed. Working rule: the world stage follows the mascot stage, so there is one set of thresholds (open question for the owner).
- On phones the network grows top to bottom. On wide screens it grows left to right.
- Respect reduced motion. Offer a reduce-effects switch and fall back automatically when frames are slow.
- Offer skip and fast modes so a daily player is not made to watch the long animation every time.

## Open for iteration

These are deliberately not decided. Expect several rounds.

- **Setting (settled, D-035).** Deep space, as in the v7 demo: a near-black blue-green void with soft nebula glow, star dust at several depths, thin glowing filaments like synapses (soft links, not right-angled traces) and soft glowing nodes in teal, cyan and green. No circuit board, chips, pads or traces anywhere. This reverses the earlier "inside a computer" idea.
- **Weight-travel animation (settled in shape, polish open).** The tunnel fly-through above. Further tunnel motion polish waits until v1 runs locally (D-039). Sound and trails are still open.
- **Mascot growth.** A real growth animation. The expression set is in place (see "The pixel mascot").
- **Titles and typography.**
- **Libraries (settled, D-030).** Three.js is discarded. One renderer: plain canvas 2D plus one WebGL fragment-shader pass for the tunnel, with a 2D fallback inside it. Pixi is dropped in favour of this once the owner confirms (task P1-37). See ADR-003.
- **Sound and haptics.**
- **Epoch meaning in the real game.** The demo plays three epochs back to back. In the real game one epoch is one day.
- **Collective network.** Decided 28 November 2026: networks stay personal; a shared "community network of the day" visual stays a later idea (ADR-013).

## Demo history

All demos are single HTML files. Open them in a browser. The current ones are in `docs/demo/`. Superseded demos (v3, v4, v5a, v5c and v6) were moved to `docs/demo/archive/` on 28 November 2026 and are kept only for reference.

| File | What it was | Outcome |
|---|---|---|
| `hebbel-how-it-plays.html` | Original scripted round with a pixel network and mascot | Starting point |
| `hebbel-v2-shapes-and-mascot.html` | Tier shapes, persistent mascot over days, skip and fast modes, share formats | Mascot and skip kept |
| `hebbel-v3-neurons.html` | Neurons in space, drag to rotate, mobile layout | Look liked |
| `hebbel-v4-pixel-path.html` | Pixel follows a connection, result cards, sad hallucination card, retry | Cards kept, animation rejected |
| `hebbel-v5a-stack.html`, `hebbel-v5b-map.html`, `hebbel-v5c-landscape.html` | Three character-in-a-world ideas (down the computer stack, an embedding map, a loss landscape) | Rejected: felt like Krillion, Minecraft and road games. v5a and v5c were stopped before they were finished and were never checked |
| `hebbel-v6-neuron.html` | One artificial neuron with an activation plot | Rejected: too basic, looks like a textbook |
| `hebbel-v7-network.html` | Multi-layer network that trains over several epochs | Locked as the base idea |
| `hebbel-v8-fly-through.html` | Standalone prototype: WebGL warp tunnel plus canvas 2D overview and fallback, full-bleed scene with floating interface, world stages by model size, mascot expressions, tiers, a dead end, two cameras, Reduce effects | Owner-approved visual base (D-039). Next: integrate with the real backend and game logic, test on a phone |

Reference for the locked idea: `docs/demo/hebbel-v7-network.html`. Reference for the look, layout and answer animation: `docs/demo/hebbel-v8-fly-through.html` (committed by P1-35).

## What this means for the build

- The network and the mascot are per-player state that must persist between days. With no accounts in version one, the state lives on the player's device (weights, loss, epoch, total size), so it needs a compact serialisable form.
- Rendering is a client-side concern with its own performance budget. The scoring backend only needs to return a tier, points, an explanation and rarity data, not any visual state.
- The server never needs to know the network's weights. They are derived from the sequence of tiers, which keeps the share card and the challenge link simple.
