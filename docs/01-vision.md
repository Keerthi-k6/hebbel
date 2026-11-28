# Vision

## One-liner

Seven prompts a day about AI and software. The rarer your correct answer, the higher you score.

## Name (working)

**Hebbel**, from Hebb plus pixel. This replaces the earlier working name Hebble.

- **Origin:** Donald Hebb's idea that neurons that fire together wire together, the basis of how artificial networks strengthen connections. The game builds a pixel network that grows as you answer, so the story fits in one line.
- **Sound:** short, two syllables, and it echoes Hebb. The idea of one small lit pixel growing into a network still fits.
- **Tagline ideas:** "Cells that fire together wire together." and "Wire your model, one answer at a time."
- **Conflict check (28 November 2026):** no game called Hebbel turned up, but two overlaps are worth knowing. Hebbia is an AI platform for finance and law with a very similar name. HAU Hebbel am Ufer is a Berlin theater whose digital stage, HAU4, produces online games and apps. As far as I know, the name also comes from the German writer Friedrich Hebbel, which is from memory and unverified.
- **Caveats:** it may be confused with Hebbia, an AI company, in search or in speech. Hebbel also spells out the pixel link less than Hebxel would. Fallback variants: Hebble or Hebxel.
- **Still to do:** check domains, social handles and trademarks, and confirm the name feels right when said aloud.

## Why this exists

- The rare-answer daily format has proven it spreads. Variants already exist for other topics (games, regions, sports).
- No rare-answer game focused on AI or software news turned up in a search on 28 November 2026. A search cannot prove absence, so re-check shortly before launch.
- Each daily round doubles as a small lesson: the reveal screen explains why an answer was common or rare, with a source link.
- It is a practical vehicle for learning the full LLM product lifecycle.

## Learning goals

1. Design a real system around an LLM, not just call one.
2. Build an evaluation harness and use it to make model and prompt decisions.
3. Control cost, latency and abuse risk in production.
4. Deploy and operate a public service with monitoring.
5. Document and share the process publicly (for example on LinkedIn).

## Success criteria

- A stranger can open the site, play a full round in under three minutes and share a result.
- The scorer agrees with a hand-labeled test set above a target accuracy (target to be set in the deep plan).
- Monthly running cost stays under a cap set before launch.
- At least one write-up per lifecycle phase is published.

## Audience

People who follow AI and software news and like showing what they know: engineers, product people, students and AI-curious readers.

## Landscape (checked 28 November 2026)

- The rare-answer daily format is crowded, with many Krillion clones and look-alikes (for example Rarest, Seldom, Outlier Duel, OpenKrillion).
- Niche versions are appearing quickly: football, Minecraft, Irish trivia, space and med school. The window for an AI and software version is probably short.
- Name conflicts to avoid or double-check: Outlier, Rarest, Seldom, Noillirk, and anything built around "rare answer".
- Differentiators to lean on: fresh AI-news prompts every week, a learn-as-you-play reveal with source links, and an AI-jargon tier ladder (slop to frontier).
- Avoid copying another game's theme. Krillion uses an ocean, and space-themed versions already exist, so choose a visual world of our own (see `07-open-questions.md`).

## Principles

- Original identity: own name, tiers, wording and visuals.
- Accuracy over cleverness: every accepted answer has a source.
- Cheap by default: pre-compute, cache, and only call a model when needed.
- Simple first: no accounts, no ads and no multiplayer in version one.

## Non-goals (version one)

- User accounts and login
- Multiplayer or live rooms
- Native mobile apps
- Monetization
- Covering topics beyond AI and software
