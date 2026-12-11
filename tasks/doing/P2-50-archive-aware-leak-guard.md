---
id: P2-50
title: The live-build leak guard is archive-aware: closed days' needles allowed under archive/, today and future still fail everywhere
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-49]
turn_budget: 50
---

From the corp session (2026-12-11): the deploy of main (3a77d7c) is blocked — npm run build:live fails in app/web/src/build/check-live-dist.ts with 12 leaks, all under dist/archive/*: rule bundled-content on every closed day 12-02..12-10, plus static-demo-client on archive/2026-12-04, -05, -09 (the demo markers "Name a programming language" / "2026-12-01-1" match archive answers or prompt text). P2-49 fixed the test files (seo-build.test.ts, demo-build.test.ts) but not this guard.

## Goal

The live-build guard knows the archive is legitimate: closed days' content is allowed under dist/archive/, today and future days' needles still fail everywhere, and no rule loosens anywhere else.

## Read first

- `app/web/src/build/check-live-dist.ts` (the rules: bundled-content, static-demo-client; the needle sets and how they are built)
- `app/web/src/layouts/seo-build.test.ts` and `demo-build.test.ts` (the P2-49 archive-aware semantic — the same shape this guard needs: openAnswers() reading the open day's needles, the closed days' strings subtracted, closed pages expected to exist)
- `content/days/*.json` (which days are closed — strictly before today UTC — and which are open; private data)
- `app/web/src/pages/archive/` and `_archive.ts` (what the archive legitimately publishes: the closed days' answers, prompt texts, explanations)

## Allowed files

- `app/web/src/build/check-live-dist.ts`, `check-live-dist.test.ts`

## Acceptance criteria

- Archive-aware needles: under dist/archive/ paths only, the bundled-content rule allows the CLOSED days' needles (their prompt ids, answers, explanations, source urls — the archive publishes them by design, ADR-014); the demo markers do not trip on legitimate archive text. The subtraction follows the P2-49 test shape: the closed days' strings are computed from the same day files and subtracted word-wise, so a marker that happens to match an archive answer ("Name a programming language" on 2026-12-04) is allowed under archive/ but still fails anywhere else.
- No loosening elsewhere: every rule stays fully on for all non-archive files; an open-day (today or later) needle fails EVERYWHERE it appears, archive paths included — a future day's answer planted in an archive page must fail the check. Tests cover: a closed day's answer allowed under archive/ but failing when planted in a non-archive file; an open/future day's answer planted in an archive page failing the check (the required failure path); a demo marker in a non-archive file still failing.
- The guard's error output names the rule, the file and the needle class (closed-day overlap vs open-day leak) so the next failure is diagnosable at a glance.
- No deploy: merge to dev, CI green.
- `npm run ci` passes, including the existing P2-49 build-guard tests.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- Changing the archive's published content, the test files P2-49 already fixed, any API change, the P2-18 id, any model calls, any deploy.
