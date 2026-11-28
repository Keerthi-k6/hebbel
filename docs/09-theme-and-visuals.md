# Theme and visuals

Status: settled direction, details still adjustable. Working name: Hebbel (see `01-vision.md`).

**Update 28 November 2026:** the theme is now locked in `10-locked-theme.md`, and that file wins wherever the two disagree. In particular, the pixel mascot is now the player's character and shows faces and growth stages (the "no creature" rule below is dropped), and the network is a multi-layer network that trains on the answers and persists across days, not a one-off picture per round.

## The theme in one line

You are building a model, and every answer is training data. Obvious answers are slop that barely feeds it. Rare answers are rich data that make it grow.

## Decided

- **World:** a model that grows, not an ocean or space (those belong to other games in this genre).
- **Meter:** parameter count. Your daily score is how big your model got.
- **Tiers:** Hallucination (invalid), Slop, Baseline, Fine-tuned, Emergent, Frontier.
- **Visual vibe:** retro terminal, hacker and pixel style.
- **Visual centerpiece (updated, see `10-locked-theme.md`):** a multi-layer neural network that trains on the player's answers and persists across days, with a pixel mascot that grows and shows expressions. The earlier "no creature" rule is dropped.

## Daily round as a training run

- The seven prompts are seven batches of data.
- A streak is days of training in a row.
- The results screen is the model card (see below).

## Pixel system (proposed)

Status: proposed, to be confirmed. Details to tune. Superseded in part by `10-locked-theme.md` (network structure, mascot, round flow). The tier rendering rules and palette ideas below can still be used as starting points.

### Core idea: the model is a pixel neural network, built layer by layer

- Each of the seven answers adds one layer to the network.
- The tier of the answer decides how that layer looks: how many nodes it has, how fine the pixels are, how bright it is, and how dense its connections are.
- The finished picture is the model you trained today. A day of strong answers gives a wide, dense, glowing network. A day of slop gives a thin, dull, coarse one.
- Seeing the network grow one layer at a time gives instant feedback after every answer.

### Tier rendering rules (per layer)

| Tier | Nodes | Pixel resolution | Palette | Extras |
|---|---|---|---|---|
| Hallucination | Broken, some dead or missing | Noise and glitch | Magenta and static | Flicker, broken connections |
| Slop | Very few, large | Coarsest blocks | Murky grey and brown | None |
| Baseline | A modest number | Coarse | Dim green | Simple connections |
| Fine-tuned | More nodes | Medium | Bright green | Clear connections |
| Emergent | Dense | Fine | Cyan accents | Soft glow, some nodes pulse |
| Frontier | Very dense | Finest | White and gold | Glow and animated signals |

### Opening: one lit pixel

- Each round starts with a dark terminal and a single lit pixel, the seed of the day's model.
- Each answer adds a layer, and the one pixel multiplies into the full network by the end of the round.

### Hebbian wiring (ties to the name)

- Connections between two strong layers (Emergent or Frontier) are drawn brighter and thicker, a nod to "neurons that fire together wire together."
- Connections that touch slop layers stay thin and dim.
- This is visual only. It does not change the score.

### Parameters you can see

- Connections between layers are drawn as pixel lines. Wider layers have more connections, so visual density tracks parameter count.
- The number shown on the results screen is the total across all seven layers (working rule: 1 point equals 1 billion parameters, maximum 700B).

### The forward pass reveal

- After the last answer, a pixel pulse of light travels through the network from the first layer to the last, like a forward pass.
- It shines through strong layers and dims or stalls at slop layers. Hallucination layers flicker and break the signal.
- The pulse ends at the output layer, then the model card appears.

### Emergent abilities

- Rare answers in a category (for example open models, databases, languages, tools) light up a labeled node in the output layer.
- Lit nodes show what the model is good at, and make two players with the same total look different.

### Optional: a tiny core

- If the game needs a little personality, the output node can have a simple pixel eye. It stays closed for slop, opens wider as the model improves, and glows at the top tier.
- This is optional. The network can carry the visuals alone.

### Cheap asset pipeline

- No hand-drawn sprites are needed. Nodes and lines are drawn procedurally on an HTML canvas with nearest-neighbor scaling, so pixels stay crisp.
- Layer width, pixel size, palette and glow come from the tier.
- Layout is seeded from the date and the answers, so each day and each player looks different.

### Palette and fonts

- Limit the whole game to a 16-color palette so it feels cohesive.
- Use an open-licensed pixel or monospace font and check the license before shipping.
- Tiers must differ by pattern or shape as well as color, so the game works for color-blind players.

### Motion and sound

- A short build animation as each layer appears after an answer.
- A terminal boot sequence at the start of each round, with block-character loading bars.
- The forward pass pulse at the end of the round.
- Optional chiptune blips, one per tier, off by default.

### Terminal touches

- Typed commands in the prompt, for example `help`, `share` and `history`.
- Playful easter eggs, such as a `sudo` response.
- Boot messages written in a dry, self-aware tone.

### Later ideas (not version one)

- A gallery of past models, saved in the browser, one per day (no accounts needed).
- A calendar view of the streak made of each day's network.
- Alternate network styles or palettes unlocked at streak milestones.

## Parameter meter

- Working rule: 1 point equals 1 billion parameters, so the maximum is 700B.
- Alternative to consider: a nonlinear scale so that frontier answers feel much bigger than slop.
- Show the number prominently on the results screen, for example "Your model: 310B parameters."

## Look and feel

- **Palette:** phosphor green on black by default, amber as an alternate. Tier colors shift along that range.
- **Interface:** a command prompt such as `> name a vector database_` with a blinking cursor.
- **Timer:** a bar of block characters that drains over the 25 seconds.
- **Typography:** a monospace font throughout.
- **Effects:** optional scanlines and flicker, with a reduce-motion setting and a high-contrast option.
- **Sound:** optional, minimal terminal-style beeps, off by default.

## Model card (results screen)

A text card drawn in ASCII, showing the network, the parameter count, the tier strip and any unlocked abilities. Illustrative layout only:

```
+--------------------------------------+
|  MODEL CARD                          |
|  params: 310B      streak: 4 days    |
|                                      |
|  L1  L2  L3  L4  L5  L6  L7          |
|  .   o   O   .   O   o   O           |
|  .   o   O   o   O   .   O  -> (o)   |
|  .   .   O   o   O   o   O           |
|                                      |
|  tiers: Slop | Slop | Frontier |     |
|         Baseline | Emergent | ...    |
|                                      |
|  abilities: open-models, databases   |
+--------------------------------------+
```

## Share card

- A spoiler-free row of seven colored squares, one per answer. Working color map: red for Hallucination, brown for Slop, green for Baseline, blue for Fine-tuned, purple for Emergent, gold for Frontier.
- The same card as monospace text, so it pastes cleanly into LinkedIn, Slack or a terminal.
- An optional PNG of the network for platforms that prefer pictures.
- Never shows the answers.

## Slop feedback

- Slop layers look grey and stalled, and the forward pass dims there. This is a playful nod to mode collapse.
- This is visual only. It does not change the score.

## Tone of writing

- Dry, friendly, a little self-aware, like a terminal that has a sense of humor.
- Short messages. Avoid jargon walls. Explain terms in the reveal screen.
- Example lines: "That answer is pure slop." and "Emergent ability unlocked."

## Out of scope for now

- Animated cutscenes
- Custom network editors
- Account-based collections of past models

## Open items

- Confirm the working name Hebbel: domains, social handles and trademarks (see `07-open-questions.md`).
- Exact parameter scale.
- Whether to include the optional core eye.
- Layout style of the network (left to right layers, or a vertical stack).
- Font choice and license.
