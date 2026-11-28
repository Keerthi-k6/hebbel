# Gameplay and scoring

## Core loop

1. Player opens the site and starts today's round. No account needed.
2. Seven prompts are shown one at a time, the same seven for everyone that day.
3. Each prompt has a short timer (working value: 25 seconds). The player types one answer.
4. The answer is matched and scored into a rarity tier.
5. Right after each answer, the player sees a rarity reveal: the tier, how common the answer was and the top three answers (see "Rarity reveal" below).
6. After all seven, the player sees a results screen with the total, a per-prompt breakdown, a short explanation and a source link for each, and a shareable result card with a challenge link.

## Prompt design rules

A good prompt:

- Has many valid answers, not one.
- Has a clear spread from obvious to obscure.
- Is checkable against a source.
- Does not go stale within days (except deliberate "this month" prompts, used sparingly).

Every round must include at least two accessible prompts that a newcomer or student can answer without specialist knowledge (for example "name a programming language"). Hard prompts (for example "name a GPU programming framework") are welcome, but a round made only of hard prompts makes casual players feel they failed, and they will not return.

Illustrative examples (not final):

- Name a programming language.
- Name a company that has released a large language model.
- Name an open-weight model family.
- Name a vector database.
- Name an AI benchmark.
- Name a company that makes AI accelerator chips.
- Name a developer tool that uses AI.

Daily mix target: a few evergreen prompts plus one or two tied to recent news.

## Answer handling

1. Normalize: lowercase, trim, strip punctuation, collapse spaces.
2. Exact and alias match against the day's accepted-answer list (for example "gpt4o", "GPT-4o" and "4o" map to one entry).
3. Fuzzy match for small typos, with a conservative threshold.
4. Unknown answer: check the score cache, then fall back to the LLM judge.
5. Anything invalid or off-topic scores zero.

## Rarity tiers

Six tiers, named after AI jargon and running from slop to frontier. Working point values:

| Tier | Meaning | Points per prompt |
|---|---|---|
| Hallucination | Invalid or off-topic | 0 |
| Slop | Obvious, most players say it | 5 |
| Baseline | Common | 20 |
| Fine-tuned | Less common | 45 |
| Emergent | Uncommon | 70 |
| Frontier | Very rare but valid | 100 |

Share card idea: show each prompt as its tier name, for example "Slop, Slop, Frontier, Baseline".

Seven prompts gives a maximum of 700. Point values are placeholders and should be tuned with real data.

## How answers train the network

Each answer is also a training step in the player's network (full spec in `10-locked-theme.md`). The tier sets the weight of the answer's route and how far it moves the training loss. Working values:

| Tier | Weight | Loss factor |
|---|---|---|
| Hallucination | lost (weights decay) | 1.12 (loss goes up) |
| Slop | 0.05 | 0.98 |
| Baseline | 0.20 | 0.92 |
| Fine-tuned | 0.45 | 0.82 |
| Emergent | 0.70 | 0.72 |
| Frontier | 1.00 | 0.60 |

One round is one epoch. The network keeps its learned weights from day to day, so loss keeps falling over a streak without reaching zero. Point values stay the score. Weights and loss are presentation values that never change the score.

## Where rarity comes from

- Phase 1 (cold start): pre-scored lists built offline by an LLM, reviewed by a human, with a source per entry.
- Phase 2: blend in real player answer frequencies as data accumulates. Say clearly in the UI that early tiers are estimates.
- Over time, the curated list and player data are reconciled in a regular review.

## Rarity reveal

The core thrill of this genre is "only 2% of players said that". The reveal after each answer must show it.

- Show the tier, the share of players who gave the same answer, and the three most common answers for that prompt.
- Until there is enough real traffic, the percentages come from the pre-scored lists and are only estimates. Label them clearly as "estimated" and never present them as real player data. Switch each prompt to real percentages once it has enough answers (threshold to be set in the deep plan).
- The reveal is short and skippable so a seven-prompt round still fits in about three minutes.

## Results and sharing

- Shareable text and image card with the total and a per-prompt tier strip.
- Spoiler-free format so friends can compare without revealing answers.
- Challenge link, no account needed. The link carries the day and the sender's tier strip and total, never their answers. A friend who opens it plays the same day's round and sees both results side by side at the end.

## Validate before building the backend

Before any backend work, build a playable prototype: real typing and timer, scoring from a small hand-made answer list, and the rarity reveal. Test it with about 10 people from the target audience and track completion, share rate and whether they say they would return tomorrow. The existing demo is a scripted animation and does not test whether the game is fun to play.

## Anti-abuse

- Short timers, since answers can be looked up.
- Rate limits per IP and per session.
- Free-text input is untrusted. It must never be able to change scoring rules or prompts.

## Later modes (not version one)

- Unlimited practice rounds
- Archive of past days
- Friends or team leaderboards
- Themed packs
