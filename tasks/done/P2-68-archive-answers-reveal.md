---
id: P2-68
title: Archive answers reveal: a closed day's answers show only to a device that played that day
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-67]
turn_budget: 40
---

A web-only change on one page and two islands. No server work, no contract change.

## Goal

An archive day page shows the prompts and explanations to everyone, and the answers — the per-prompt answer list and the stats block's most-common section — only to a device that played that day. Unplayed visitors get one calm line instead. The passphrase gate is off and the beta is open, so casual spoilers on archive pages now reach first-time visitors.

## Origin

The owner reported on 2026-12-17: "I cant play todays game anymore, i see that in yesterdays archive we already show the answers do nt so that, show answers if they play the archive only." The decision is the owner's and is settled; this task encodes it, it does not re-open it.

## What the planner found in the code

- `app/web/src/pages/archive/[day].astro` renders every closed day's full answer list as static HTML for every visitor: `<ol class="hb-answers">` with the display text, the "(rare gem)" flag, the estimated share line and the source link, under each prompt heading and its explanation.
- P2-67's `ArchiveDayStats` island on the same page fetches `GET /api/v1/stats/:dayId` and renders a closed day's `mostCommon` answers to everyone. A second spoiler vector.
- The played check exists: `findSavedDay`/`readSavedDay` in `app/web/src/archive/SavedAnswers.tsx` read the `hebbel.state` history for a day id through `readState(browserStorage())`. A history record exists only after the seventh answer of a day (`finishDay` in `app/packages/game-core/src/state/player.ts`), so "played" means a finished run on this device.
- `ArchiveAnswer` and `safeSourceUrl` are exported from `app/web/src/pages/_archive.ts`; the page needs no change to that module.
- The real day files' explanations are generic prose and do not quote answer text (spot-check of `content/days/*.json`). `ArchiveAnswer.explanation` is unused by the page.
- Astro islands carry their props as JSON inside the served page, so props are visible in page source. That is the accepted v1 level (decision e).

## Decisions (made here, so the builder does not guess)

**(a) What stays static.** The h1, the prompt headings and the explanations stay static HTML for everyone — the owner's complaint was the answers. The answer list (display, gem flag, share line, source link) moves out of the static HTML. One small choice the builder confirms while building: if any real day file's explanation quotes an answer's display text, that prompt's explanation gates with the answers; the planner found none that do. The page's meta description ("top answers, rare gems and sources") no longer promises what an unplayed visitor cannot see: rewrite it around the prompts and explanations, keep the title as is.

**(b) The answers island.** A new sibling of `SavedAnswers`, `app/web/src/archive/ArchiveAnswers.tsx`, mounted once per prompt section where the `<ol class="hb-answers">` sits today, with `client:visible`, receiving `{ dayId, answers }` (that prompt's answers) as props. Before hydration it renders nothing — no answers in the served HTML, ever, with or without JS. After hydration it reads the device once with the existing `readSavedDay` (reuse it; do not duplicate the helper) and renders the same list markup as today when the day was played, nothing per section when it was not. Every string renders as text, never as HTML, the same rule the stats block follows. The list appears under its prompt heading, so the post-hydration shift is small; do not animate it.

**(c) The calm line.** `SavedAnswers` gains the unplayed state: when the device has no record for the day it renders one line instead of nothing — "Answers reveal after you've played this day." — once per page, in its slot under the h1, no heading, after hydration only. Its "renders nothing when there is no run" contract changes on purpose; its tests change with it. The per-section answer islands stay silent when unplayed, so the line never repeats seven times. With JS off there is no line either; prompts and explanations still show, and that is acceptable.

**(d) The stats block.** `ArchiveDayStats` already reads the device; it computes played (a record for the day exists) and passes it down, and the most-common section renders only when the day is closed and the day was played. Players, the distribution and the percentile stay visible to everyone, exactly as today. The recap's path is unchanged: the new prop defaults so every existing `DayStats` and `EndScreens` test stays green, and the strict-parse rule (an open response never carries `mostCommon`) is untouched.

**(e) Honesty, the v1 level.** The answers still ship in the page — as island props JSON in the served HTML and the hydration payload — so this is casual-spoiler protection, not secrecy: anyone who reads source sees the same answers as today. That is accepted for v1. ADR-012's rule (the client never receives accepted answers) governs open days; closed-day answers are public by design (ADR-014). A future task could serve closed-day answers from an endpoint gated on the server's own "session answered every prompt" signal; out of scope here.

**(f) What the owner accepted with this.** The reveal condition is a finished run on this device, which can only happen while the day is live. A late-joining beta user never sees the answers of days they missed, and clearing storage or a new device hides revealed answers again. A partial run (fewer than seven answers) leaves no record, so it reveals nothing. These consequences are the owner's call, recorded here.

## Read first

- `app/web/src/pages/archive/[day].astro` and `app/web/src/pages/_archive.ts` (what the page renders today; `ArchiveAnswer`, `safeSourceUrl`, `loadClosedDays`)
- `app/web/src/archive/SavedAnswers.tsx` and `SavedAnswers.test.tsx` (the device-read pattern, the nothing-before-hydration contract, the spied-storage test pattern)
- `app/web/src/stats/DayStats.tsx` and `DayStats.test.tsx` (`ArchiveDayStats`, `MostCommon`, the page-order test that reads the .astro source)
- `app/web/src/play/saved.ts` (`readState`, `browserStorage`; nothing here writes state)
- `app/packages/contracts/src/player-state.ts` (`PLAYER_STATE_KEY`, `history`, `DayRecordSchema`)
- `app/packages/game-core/src/state/player.ts` (read only: `finishDay` — a record exists only for a finished day)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (the client-never-receives-answers rule governs open days; closed-day answers are public by design)
- `docs/architecture/adr/014-seo.md` (the archive exists to capture "Hebbel #N answers" searches — the trade this task accepts)
- `docs/10-locked-theme.md` and `tasks/done/P2-67-day-stats-screen.md` (copy style; what the stats island already promises)

## Allowed files

- `app/web/src/pages/archive/[day].astro`
- `app/web/src/archive/SavedAnswers.tsx`
- `app/web/src/archive/SavedAnswers.test.tsx`
- `app/web/src/archive/ArchiveAnswers.tsx` (new)
- `app/web/src/archive/ArchiveAnswers.test.tsx` (new)
- `app/web/src/stats/DayStats.tsx`
- `app/web/src/stats/DayStats.test.tsx`
- `app/web/src/styles/page-shell.css` (the reveal line and the answer-list rules)
- `tasks/todo/P2-68-archive-answers-reveal.md` (this file, as the queue moves it)

If the work needs `_archive.ts`, `EndScreens.tsx`, `PlayView.tsx`, a contract, anything under `app/api/`, or any other file, stop and say so. The assertions in `site.test.ts` and the DayStats page-order test are expected to stay green unchanged; if one must change, stop and report that too.

## Acceptance criteria

- **No answers in the served HTML.** A source test on `[day].astro` (the pattern `DayStats.test.tsx` and `site.test.ts` use) proves the page keeps the prompt headings and explanations static, mounts the answers island with `client:visible` and the prompt's answers as props, and renders no static `<ol class="hb-answers">`. Server-rendering the island returns "" (nothing before hydration), and the props carry the answers with no layout rendering them.
- **Unplayed device shows no answers (failure path).** With an empty or corrupt stored state, the reveal branch renders no answer text, no gem note, no share line and no source link, and the page shows exactly one calm line: "Answers reveal after you've played this day." Both reveal states are tested through an injected device read or exported frame components (the `SavedFrame`/`startStatsLoad` pattern), not only through copy constants.
- **Played device reveals.** With a stored history record for the day (the `SavedAnswers.test.tsx` storage pattern), the island renders the same list markup as today: display, "(rare gem)" where flagged, "about {n}% of players (estimate)", and the source link only through `safeSourceUrl`.
- **Stats gate.** A ready closed response with `mostCommon` renders no most-common section when the device is unplayed (failure path), and renders it when played; players, distribution and percentile render in both cases. The recap's behaviour is unchanged and every existing test in `DayStats.test.tsx`, `SavedAnswers.test.tsx`, `EndScreens.test.tsx` and `site.test.ts` stays green except the ones this task changes on purpose.
- **One played check.** The reveal decision reuses `findSavedDay`/`readSavedDay` (or one new tested pure helper) in both the answers island and `ArchiveDayStats`; no second way to read "played" is invented.
- **Nothing written, nothing fetched.** No test observes a `setItem`/`removeItem` on the player-state storage, and the answers island makes no network call (the existing spied-storage and stubbed-fetch patterns).
- **Copy is in house style.** Sentence case, no spaces around dashes or slashes, estimates labelled "(estimate)", no emoji. The meta description no longer promises answers to every visitor.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Stop condition

If the reveal needs `_archive.ts`, a contract, an API endpoint, a server change or any file outside the allowed list, stop and say so. The same if an assertion in `site.test.ts` or the DayStats page-order test must change, or if a real day file's explanation quotes answer text and gating it turns out to be more than the one flagged choice in decision (a).

## Out of scope

- Replaying archive days (playing a closed day). The reveal is "this device finished that day while it was live"; late joiners see no old answers (decision f).
- A closed-day answers endpoint, any server work, any contract change. The answers stay in the page bundle (decision e).
- The archive index page, the Hall of Fame, the recap, the result and title screens.
- Open-day answer secrecy (already the judge chain's rule, ADR-012; closed-day answers stay readable in source).
- An SEO redesign beyond the one description line; the ADR-014 "answers searches" trade is accepted, not solved here.
