---
id: P1-118
title: The fixture day is never served as today in production
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 40
---

## Goal

Per D-029 (the P1-08 security review, on the Phase 1 exit list as a fix before the first deploy): today the Worker serves the fixture day as today whenever no published day exists (`app/api/src/content/days.ts`, `openDays`). In production that would publish a fake day with fixture answers under the owner's name. This task makes the fixture fallback local-play-only, so a day that fails to publish yields the empty-day path in production instead.

## Read first

- `ops/decisions.md`: D-029 (the pre-deploy item and the update that names it), D-047 (why the fixture day exists: local play without a key), D-096
- `app/api/src/content/days.ts` (`loadContent`, `openDays`), `app/api/src/content/days.test.ts`
- `app/api/src/devstub.ts` (`devStubEnabled`: the exact flag, a fixture chain and no Groq key — the local-play signal)
- `app/api/src/app.ts` (where `openDays` is called and what happens when today is null), `app/api/src/app.test.ts`
- `app/packages/contracts/src/config.ts` (the frozen config schema, read only)

## Acceptance criteria

- `openDays` serves the fixture day as today only behind the local-play signal: the dev stub being enabled (`devStubEnabled`, which requires `JUDGE_MODE=dev-stub`, a fixture chain and no Groq key). In production (no `JUDGE_MODE`) a missing day for today yields the existing empty-day path, and the fixture day's answers never appear in any response.
- Local play keeps working: with the dev stub on and no published days, the fixture day still stands in (D-047); with published days bundled, they are served as today in every mode.
- The grace window and yesterday's behaviour are unchanged.
- No new environment variable is added (the config schema is frozen and is not in the allowed files). If one is truly needed, write `ops/reviews/contract-change-<n>.md` and stop at L0.
- Failure paths, each planted once and shown to fail a test:
  - with a production-shaped env (no `JUDGE_MODE`) and no published day for today, the response carries no fixture answer and no fixture day id;
  - with the dev stub on and no published days, the fixture day is still served (so the guard cannot break local play);
  - a published day for today is served in both modes.
- If the dev-stub gate turns out to break local play in a case the tests miss (for example a local `.dev.vars` with a key and no published days yet), stop and write the question in `ops/decisions.md` instead of widening the gate.

## Checks

- `cd app && npm run test -- api/src/content api/src/app.test.ts`
- `cd app && npm run ci`

## Out of scope

- The quarantine and safe-day-replay behaviour (ADR-007, Phase 3), D1 content loading, the content pipeline (P1-115).
- Contract changes, the dev stub's scoring behaviour, the owner's deploy steps.
