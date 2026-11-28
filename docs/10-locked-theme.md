# Locked theme: a network that trains on your answers

Status: locked on 28 November 2026. The base idea is fixed. Titles, art direction, animations and libraries are open and will be reworked in later iterations (see "Open for iteration").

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

1. The player types an answer and sends it. Unrecognised input shows "no signal. try again" above the input, shakes the field and allows a retry until the timer ends.
2. The answer lights its input neuron and a tag with the answer follows the signal.
3. Forward pass, step one: the route lights up layer by layer through the network. Rarer answers light wider routes.
4. Forward pass, step two: only after the route is lit does the signal (the pixel) travel along it into the mascot.
5. Backward pass: a wave runs back along the route. The connections it used get thicker and brighter and keep that look for good. Loss ticks down.
6. A result card appears: the mascot with a mood, the tier name, the answer in quotes, the points, the weight, the loss change, a dry one-liner, the estimated rarity and a Continue button.
7. Hallucination: the route lights up but ends at a dead neuron. The signal breaks apart, the mascot gets sad, the weights on the route decay and the loss goes up. The card is dashed, glitching, with the answer struck through.
8. Timer runs out with no answer: a dim "Signal lost" card.

Rule that applies to every animation: the route is made first, then the signal moves. Never both at once.

## The pixel mascot

- It is the player's character and lives at the output of the network.
- It has growth stages driven by total model size: init, tiny, small, large, frontier. It evolves at thresholds and keeps its form between days.
- It shows faces. Current set: awake, meh (slop), sad with a tear (hallucination), sleeping. Later iterations should add more expressions and a clearer growth animation.
- The signal arriving in the mascot should feel like feeding it. This is the moment to make cooler.

## Result cards and share card

- Tier names and dry one-liners are in the demo files. Copy is sentence case, with the retro look done in CSS.
- The share card is the first version: a strip of seven squares with a tier glyph on each, plus text such as `HEBBEL #1  310B  ■ ▨ × ◆ □ ◆ ✚`, a mascot line, an epoch and loss line, and a snapshot picture of the network. It never shows the answers.
- The seven tier glyphs: × hallucination, ■ slop, □ baseline, ▨ fine-tuned, ◆ emergent, ✚ frontier. Tier colours: red, brown, green, blue, purple, gold on the strip. A heat-ramp alternative and bar formats were tried in `hebbel-v2-shapes-and-mascot.html` and set aside.

## Platform rules

- Mobile first. It must work at 390 by 844 and at desktop sizes, with touch targets of at least 44 pixels and vertical page scroll working over the picture.
- On phones the network grows top to bottom. On wide screens it grows left to right.
- Respect reduced motion. Offer a reduce-effects switch and fall back automatically when frames are slow.
- Offer skip and fast modes so a daily player is not made to watch the long animation every time.

## Open for iteration

These are deliberately not decided. Expect several rounds.

- **Setting.** Change from deep space to inside a computer: circuit board, motherboard traces, chip, terminal chassis. The starfield in the v3 to v7 demos is a placeholder, not the locked look.
- **Weight-travel animation.** Make the weights and signals travelling in towards the mascot much cooler (richer motion, trails, sound, camera moves).
- **Mascot growth and expressions.** A real growth animation and a bigger set of faces.
- **Titles and typography.**
- **Libraries.** Rework the animation with stronger libraries (for example a GPU 2D renderer, a 3D renderer, a timeline library). Pick by a short comparison spike on this exact scene, measured on a mid-range phone.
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

Reference for the locked idea: `docs/demo/hebbel-v7-network.html`.

## What this means for the build

- The network and the mascot are per-player state that must persist between days. With no accounts in version one, the state lives on the player's device (weights, loss, epoch, total size), so it needs a compact serialisable form.
- Rendering is a client-side concern with its own performance budget. The scoring backend only needs to return a tier, points, an explanation and rarity data, not any visual state.
- The server never needs to know the network's weights. They are derived from the sequence of tiers, which keeps the share card and the challenge link simple.
