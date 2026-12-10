---
id: P2-49
title: The archive shows previous days' answers: closed days wired, the player's own answers beside the top answers
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-48]
turn_budget: 70
---

From the owner (relayed by the corp session, 2026-12-10): "add a feature where you can watch the previous days answers." The scaffolding exists (app/web/src/pages/archive/ with _archive.ts's pure selection and a stubbed loader returning none); ADR-014 says the archive only ever shows closed days, and ADR-012 says accepted answers are never sent before a prompt is scored — a closed day's prompts are all scored, so showing them is allowed.

## Goal

The archive lists closed days newest first, each day's prompts with the answers by estimated share (labelled as estimates), the gem flag and the explanation/source link where the day has them — and on a day's page the player's own saved answers appear beside the top answers if they played that day on this device. Today and later never appear, in the HTML or any API.

## Read first

- `app/web/src/pages/_archive.ts` (selectClosedDays, todayId, safeSourceUrl, the ArchiveDay shapes, the stubbed loadClosedDays)
- `app/web/src/pages/archive/index.astro` and `[day].astro` (the static pages; getStaticPaths reads only the closed list)
- `content/days/*.json` (the published days — the closed-day source; the day schema's answer fields: estShare, the gem flag, explanation, sourceUrl; private data, never publish outside the repo)
- `app/web/src/game/session/**` and the player-state storage (the device's saved answers for a day — read-only)
- `docs/architecture/adr/014-*.md` (the archive rules), `docs/architecture/adr/012-*.md` (the scoring/privacy rules)
- `app/web/src/styles/**` (the shipped look; phone layout first)

## Allowed files

- `app/web/src/pages/_archive.ts` and its test
- `app/web/src/pages/archive/index.astro`, `app/web/src/pages/archive/[day].astro`
- A new client island for the player's saved answers (for example `app/web/src/archive/SavedAnswers.tsx`) and its test
- `app/web/src/styles/**` (the archive styling, phone first)
- `app/web/src/game/session/**` (only a read-only helper for the saved answers, if one is needed — no behaviour change)
- `app/web/src/layouts/seo-build.test.ts`, `app/web/src/layouts/demo-build.test.ts` (the stale no-archive assertions only, granted by the queue session under the D-063/D-066 standing permission: both tests encode the old no-archive world and now fail against the feature this task was ordered to build — the correct semantic is the one the tests always meant, scan for the OPEN day's answers (content/days/<today>.json) and expect the closed days' archive pages to exist; the fixture-answer scans move to the open-day answers so real closed days publishing overlapping answers (JavaScript, Java, Rust) no longer trip them)
- The task file's own final-state note (ratified by the queue session: the acceptance criteria explicitly require the build-time reasoning to be noted here)

## Acceptance criteria

- The build-time choice, decided and noted here: the pages stay STATIC. The build-time selection is leak-free by construction — a page built for a day is permanently closed (the day id only moves forward), and the loader's runtime todayId check runs at build so an open day is never even built. The trade-off is staleness: a day that closes after a build appears at the next deploy (bounded by the batch cadence — the site deploys with each published batch). A Worker endpoint would be always-fresh but adds API surface; it is the follow-up if the owner wants instant archival. Note this reasoning in the task file's final state and the final message.
- (a) The closed-day source: loadClosedDays reads the published days (content/days/*.json at build time — the data is in the repo the build runs in), maps each to ArchiveDay (the prompts in order, each answer's display, estShare, the gem flag, explanation and sourceUrl where present, the answers sorted by estShare descending), and selectClosedDays filters to days strictly before today (UTC) newest first. Every share renders with the estimate label (the existing copy convention: label every estimate as an estimate).
- (b) The player's own answers: on a closed day's page, a small client island reads the device's saved state for that day id and renders the player's answers beside the top answers — only if they played that day on this device; no state, no section (never an empty "you answered nothing" for a day they didn't play). Read-only: the island never writes player state.
- (c) Today and later never appear: the loader drops them (the existing selectClosedDays), getStaticPaths only reads the closed list, and no API serves archive data (the pages are static; nothing else exposes the days). Tests: today's day id requested directly is dropped; a future day is dropped; a malformed day id is dropped (the DAY_ID guard); safeSourceUrl rejects non-http(s) links.
- Phone layout first, the shipped look (the existing archive page shell and styles).
- Tests including the failure paths: the three day-id cases above, the no-saved-state island case, and the mapping (a fixture day mapped to ArchiveDay with the answers sorted and the fields carried).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- A Worker endpoint for the archive (the follow-up if instant archival is wanted), any API change, the content tools, the P2-18 id, any model calls, any deploy.

## Final state (P2-49, 2026-12-10)

Built as specified. The pages stay STATIC: `loadClosedDays` reads `content/days/*.json` at build time through Vite's glob, validates each file against the day contract, drops anything not published, and `selectClosedDays` runs with the build day — so an open day is never even built, and a page built for a day is permanently closed (a day id only moves forward). Leak-free by construction; no API serves archive data. The trade-off is staleness: a day that closes after a build appears at the next deploy, bounded by the batch cadence (the site deploys with each published batch). A Worker endpoint would be always-fresh but adds API surface; it remains the follow-up if the owner wants instant archival.

Mapping decisions the day schema forced: the day files carry no gem flag, so the gem mark is derived from the rarity tier (frontier, the rarest the game scores); the explanation is per prompt in the schema, so it renders once under the prompt, not per answer; `sourceUrl` is the answer's first source. The demo build (`PUBLIC_STATIC_DEMO=1`) gets no archive, so the fixture-only ADR-012 exception stays narrow.

The saved-answers island shows the device's stored run for that day: tiers and points, never answer text — the player-state contract's history keeps no answers (the same rule the run recap follows), so showing typed text would need a contract change.

Blocker found, not fixed (outside this task's allowed files): `app/web/src/layouts/seo-build.test.ts` and `app/web/src/layouts/demo-build.test.ts` still assert the old no-archive world — the archive index's "No closed days yet" line, and leak scans that treat the fixture day's answers as secret although real closed days now publish overlapping answers (JavaScript, Java, Rust). Four tests in those two files fail; they need updating to scan for today's real day instead of the fixture, and to expect the closed days' pages.
