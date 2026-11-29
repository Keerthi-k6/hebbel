---
id: P1-80
title: Landing sections reworked to the v9 page
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-79]
turn_budget: 60
---

From decision D-065 (item 5: the landing sections as in the page). Source: the `<main class="wrap">` of `docs/demo/hebbel-v9-design.html` — the `#how-it-works` guide layout, the "What your signal can do" gallery, the `#recap` section, the `#hall-of-fame` section and the `#faq` list — with the copy tables in `ops/design-brief-v9.md`. This task replaces the P1-72 landing structure with the v9 one.

Agent: `builder-ui`. Schedule: later.

## Goal

Below the game, the page shows the v9 sections in order — How to play with the two-routes example, What your signal can do, Run recap, Hall of Fame (the shell; the personal best wires up in P1-81), FAQ — on the same deep-space backdrop, with the crawlable text kept and the copy pinned to the brief.

## Read first

- `ops/decisions.md` (D-065), `docs/10-locked-theme.md` (platform rules, copy style)
- `docs/demo/hebbel-v9-design.html` (the wrap sections named above, `.guide-layout`, `.example`, `.gallery`, `.rec-frame`, `.personal-line`, the faq details)
- `ops/design-brief-v9.md` (How to play, the result-cards table, the run-recap table, Hall of Fame, FAQ)
- `app/web/src/components/Landing.tsx`, `Landing.test.tsx` (the P1-72 landing being reworked)
- `app/web/src/pages/index.astro`, `app/web/src/layouts/SiteCopy.astro`, `app/web/src/layouts/site.ts`, `site.test.ts` (SEO)
- `app/web/src/components/CardGallery.tsx`, `ResultCard.tsx` (read only: import, do not edit), `app/web/src/play/personal-best.ts` (P1-79's helper, read only: import)
- `app/web/src/styles/global.css`, `app/web/src/styles/theme.css`

## Allowed files

- `app/web/src/components/Landing.tsx`, `app/web/src/components/Landing.test.tsx`
- new files: `app/web/src/components/LandingRecap.tsx`, `app/web/src/components/LandingRecap.test.tsx` (the hydrated last-run recap)
- `app/web/src/pages/index.astro`
- `app/web/src/layouts/SiteCopy.astro`
- `app/web/src/styles/global.css`, `app/web/src/styles/theme.css`

## Acceptance criteria

- Sections, in the v9 order: How to play (the intro line, the three numbered steps, the "One prompt, two routes" example panel with the Pinecone +5 pts and Qdrant +45 pts rows and the closing line, all verbatim from the brief); "What your signal can do" with the lede "From a faint connection to a full-network reaction. Each tier has its own mascot expression and signal." and the seven card types rendered by the real card components (import only); Run recap; Hall of Fame (the shell: heading, lede, the Rank · Player · Score table with the unavailable row, and the personal line placeholder); FAQ with the eight questions verbatim. A static-render test asserts each heading, the section order and the exact example strings.
- Run recap section: hydrated like the existing share section, it shows the last finished run from the stored history — "Training complete", "{score} / 700", "Pixel charge · {charge}%" and the seven tiles — or the empty state "Finish a run to see your score and all seven rounds." when there is none. It shows tiers and points only: answers are not stored, so no View answers here (that stays in the in-game recap). Tests cover both states and the failure path (a corrupt state reads as no run, never throws).
- Hall of Fame shell: the heading "Hall of Fame", the lede "Best finished runs on this set of seven prompts.", the table columns Rank · Player · Score, and the row "Public rankings are unavailable in this preview." exactly as the design page has it. The personal line is a placeholder P1-81 wires ("Personal best on this device" with the value pending). No post-score flow, no display names, no board data.
- Crawlable and SEO: every section's copy is real server-rendered text; the site description and the seven card types still appear in the served HTML; the existing SEO and site tests keep passing. Failure path: a test fails if any section's copy is client-only.
- The game above is untouched: no change to the play island's files; the deep-space backdrop continues behind the sections with no colour seam. The monospace is used everywhere, including every numeral (no pixel numerals).
- Copy style: sentence case headings, no spaces around dashes or slashes, no answers, no day content, no player data in the landing copy. `npm run ci` passes, including the production build test.

## Checks

- `cd app && npm run test -- web/src/components web/src/layouts`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the personal-best wiring (P1-81), the in-game recap (P1-79), the card components themselves (P1-78's copy is imported as is), the guide page (P1-75), sound (P1-82).
