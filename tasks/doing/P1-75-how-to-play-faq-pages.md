---
id: P1-75
title: How to play and FAQ copy on the guide page
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 40
---

From decision D-065 (item 5: How to play and FAQ are in Phase A). Source: the `#how-it-works` and `#faq` sections of `docs/demo/hebbel-v9-design.html` and the "How to play" and "FAQ" sections of `ops/design-brief-v9.md`. This task owns the guide page and the site FAQ data; the landing's own sections are P1-80's.

## Goal

The /how-to-play/ page carries the brief's How to play copy (the three steps and the one-prompt-two-routes example) and all eight FAQ questions verbatim, and the FAQ JSON-LD feeds from the same list, so the crawlable text and the structured data agree.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style)
- `ops/design-brief-v9.md` (the "How to play" section and the eight FAQ questions)
- `docs/demo/hebbel-v9-design.html` (the `#how-it-works` guide layout with the `.example` panel, and the `#faq` details list)
- `app/web/src/pages/how-to-play.astro`, `app/web/src/layouts/site.ts` (`HOW_TO_PLAY_FAQ`, `faqLd`), `app/web/src/layouts/site.test.ts`
- `app/web/src/pages/_pages.ts` (the page title and description), `app/web/src/layouts/SiteCopy.astro` (read only)

## Allowed files

- `app/web/src/pages/how-to-play.astro`
- `app/web/src/layouts/site.ts`
- `app/web/src/layouts/site.test.ts`
- `app/web/src/layouts/seo-build.test.ts` (the leak-guard allowlist only, under the D-063/D-066 standing permission per D-071 option (a): allowlist the exact example-panel strings "Pinecone — Slop — +5 pts" and "Qdrant — Fine-tuned — +45 pts" as owner-brief site copy, with a comment naming the collision risk)
- `app/web/src/pages/_pages.ts` (the /how-to-play/ title and description only)

## Acceptance criteria

- How to play copy, pinned to the brief: the intro line "Find a right answer. Then think of a rarer one."; the three numbered steps verbatim ("Read an open-ended prompt about AI or computing. You have 25 seconds.", "Type one answer that fits. A common answer still scores. A good deep cut scores more.", "Follow your signal. The pixel gets brighter and the route it learned stays lit."); the example panel "One prompt, two routes" with "Name a vector database.", the rows "Pinecone — Slop — +5 pts" and "Qdrant — Fine-tuned — +45 pts", and the closing line "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion." A static-render or unit test asserts each exact string.
- FAQ: all eight questions from the brief appear verbatim, question and answer, in the brief's order. `HOW_TO_PLAY_FAQ` (or its replacement export) holds exactly these eight, and `faqLd` serialises the same list; a test asserts the page and the JSON-LD derive from one list and asserts each question string. Failure path: the test fails if the page and the JSON-LD disagree.
- The rarity explanation matches the score model: "Slop earns 5, Baseline 20, Fine-tuned 45, Emergent 70, and Frontier 100." appears in the rarity answer, and no page copy shows the old "B" (billions) framing.
- Copy style: sentence case headings, no spaces around dashes or slashes, no answers or day content in the copy. The "Watch the fly-through" action from the brief is not linked yet (the sample run is deferred; see the task report) — the page omits the action rather than linking a dead button.
- SEO keeps working: the existing site tests keep passing, the page stays crawlable server-rendered text, and `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/layouts web/src/pages`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the landing sections (P1-80), the in-game play copy (P1-76), the sample fly-through run (deferred, needs its own decision), any new page or route.
