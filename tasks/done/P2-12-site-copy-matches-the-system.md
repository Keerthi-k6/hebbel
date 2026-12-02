---
id: P2-12
title: Site copy matches what the system stores and sends
phase: 2
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 40
---

## Goal

Fix the statements the privacy check found false or incomplete (ops/security/go-live-privacy-check.md, findings S1, S3, S4, S5, S9, S10; fix F2). The typed-text wording on the privacy page depends on the owner's F1 decision recorded in that file; do not guess it.

## Read first

- `ops/security/go-live-privacy-check.md` (the findings and the owner's F1 decision)
- `CLAUDE.md` (copy style), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`
- `app/web/src/pages/privacy.astro`, `about.astro`, `app/web/src/layouts/site.ts` (the how-to-play FAQ copy)
- `app/web/src/components/TitleScreen.tsx` (Training Party is an unavailable entry, D-065 item 6)
- `app/web/src/play/ShareSection.tsx` (what the recap actually shows)

## Allowed files

- `app/web/src/pages/privacy.astro`, `app/web/src/pages/about.astro`
- `app/web/src/layouts/site.ts` and the tests that assert its copy (`app/web/src/copy-parity.test.ts`, co-located copy tests)
- `app/web/src/layouts/demo-build.test.ts`, `app/web/src/layouts/seo-build.test.ts` (exact-string allowlist entries only, ratified by the queue session under the D-063/D-066 standing permission: the new privacy page names Groq as the judge processor, and the two built-page leak scans flag "Groq" case-insensitively because it is also a fixture answer; the builder read them as the task's "co-located copy tests", which the queue session confirms — the entries follow the D-071 exact-string pattern and a bare "Groq" elsewhere still fails)

## Acceptance criteria

1. The privacy page no longer claims a human review that does not exist: the typed-text line matches the owner's F1 decision (either in-game sharing acknowledged, or the code change tracked separately).
2. The privacy page names the third-party judge: typed answers are sent to Groq for scoring, with the 60-character limit; it mentions the report note and, while the site is Access-gated, the Access sign-in.
3. The no-accounts/no-login lines on the privacy and about pages hold for the phase they describe (an Access-gated private phase is a login).
4. The how-to-play FAQ no longer presents Training Party as available, and the recap line says the recap shows matched answers and tiers.
5. Copy style holds: sentence case, no spaces around dashes or slashes, short sentences.

## Checks

- `cd app && npm run ci`

(Amendment note by the queue session: the original line carried trailing prose, which the finish script's parser rejects; the check itself is unchanged.)

## Out of scope

- The final privacy policy text (a later task once the owner settles F1 and F4).
- Any code change to the `shown` flag or the top-list threshold (a separate task if the owner picks that F1 option).
