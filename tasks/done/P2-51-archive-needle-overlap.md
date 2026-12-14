---
id: P2-51
title: The archive guard's open-day needles stop false-hitting closed pages: the word-match subtraction and a diagnosable needle class
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-50]
turn_budget: 50
---

From the corp session (2026-12-12): the deploy of main (d460ef2) is blocked — predeploy:check passes but build:live fails in check-live-dist.ts with 3 leaks: archive/2026-12-04, 2026-12-06 and 2026-12-07 index.html: bundled-content (open-day leak). Today is 12-12 UTC, so the open-day needles are 12-12's and later; some needle that no closed day's own corpus carries as a whole string still matches inside those closed pages — probably a short or generic answer string, a source URL, or a substring of closed-day prose (12-12's "Neural Network" answer already tripped the site-copy scan once).

## Goal

The guard's archive subtraction is word-match-correct: a closed page's own text never produces an open-day leak hit, a real open-day leak still fails everywhere, and the failure output names the needle class and the day id so the next hit is diagnosable at a glance.

## Read first

- `app/web/src/build/check-live-dist.ts` (closedDayCorpus, the archive-path subtraction, the needle derivation from the bundled days, LeakFailure and formatFailures)
- `app/web/src/build/check-live-dist.test.ts` (the P2-50 tests, the planted-leak failure path)
- `app/web/src/layouts/seo-build.test.ts` (the P2-49 openAnswers subtraction — word-match with lookaround, the same shape this guard needs)
- `content/days/2026-12-12.json` and the closed days 12-04/12-06/12-07 (the real overlap; private data, never publish outside the repo)

## Allowed files

- `app/web/src/build/check-live-dist.ts`, `check-live-dist.test.ts`

## Acceptance criteria

- Reproduce first: run `npm run build:live -w @hebbel/web` in the worktree and capture the 3 leaks; identify the exact needle (which open-day string, which day id) and the matching closed-page text. Decide and report: real leak or harmless overlap (the expectation is a harmless overlap — a closed page legitimately carrying a word an open day also uses).
- The fix, in the needle derivation or the subtraction (not a rule loosening): the archive-path subtraction becomes word-match-based exactly like the P2-49 openAnswers subtraction (a needle the closed corpus carries as words is subtracted under archive/ paths), so a closed page's own text cannot produce an open-day leak hit; OR the needle derivation drops needles too short to be meaningful (a named minimum length, an estimate) — pick the shape that keeps the strongest guard and say which in the final message.
- No loosening: every rule stays fully on for non-archive files; today's and future days' own answers still fail everywhere they appear, archive paths included; the planted-leak failure path test stays (a future-day answer planted in an archive page must still fail).
- The diagnosable output: LeakFailure carries the needle's day id (which open day the needle came from) alongside the needle class; formatFailures prints file, rule, class and day id — never the matched text beyond what the guard already prints.
- Tests: the real overlap shape as a fixture (a closed page carrying a word an open day uses — no hit), the planted future-day answer in an archive page (still fails), a short-needle case per the chosen fix, and the existing P2-50 tests unchanged.
- `npm run ci` passes, and a real `build:live` run in the worktree passes with the 3 leaks gone.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- Changing the archive's published content, the site copy, any API change, the P2-18 id, any model calls, any deploy.
